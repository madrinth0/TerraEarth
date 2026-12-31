import * as THREE from 'three';
import { inView } from './instanceLod';

/** Chunks from the viewer to the far edge of the ring. */
const REACH = 9;
const SPAN = REACH * 2 + 1;
const QUADS = 8;
const SIDE = QUADS + 1;
const VERTS = SIDE * SIDE;
const INDICES = QUADS * QUADS * 6;

export interface DistantTerrainOptions {
  chunkSize: number;
  material: THREE.Material;
  sampleHeight: (x: number, z: number) => number;
  sampleColor: (x: number, z: number, y: number, slope: number, out: THREE.Color) => void;
}

/**
 * Low-detail land out to the horizon, in one draw call. Tiles live in a toroidal grid that is
 * refilled a few at a time as the viewer moves; a tile disappears once detailed ground covers it.
 * Only the tiles in view are listed in the index.
 */
export class DistantTerrain {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly index: THREE.BufferAttribute;
  /** The chunk each slot holds, as x and z. */
  private readonly built = new Int32Array(SPAN * SPAN * 2).fill(0x7fffffff);
  /** 0 out of view, 1 near enough to the view to be listed, 2 in view. */
  private readonly shown = new Uint8Array(SPAN * SPAN);
  private readonly listed = new Uint8Array(SPAN * SPAN);
  /** The index with every tile in it, for copying. */
  private readonly all = new Uint16Array(SPAN * SPAN * INDICES);
  private readonly middle = new Float32Array(SPAN * SPAN);
  private readonly radius = new Float32Array(SPAN * SPAN);
  private stale = true;
  private readonly heights = new Float32Array((SIDE + 2) * (SIDE + 2));
  private readonly tint = new THREE.Color();
  private readonly order: Array<[number, number]> = [];

  constructor(private readonly options: DistantTerrainOptions) {
    const slots = SPAN * SPAN;
    const make = (size: number) => new THREE.BufferAttribute(new Float32Array(slots * VERTS * size), size).setUsage(THREE.DynamicDrawUsage);
    this.position = make(3);
    this.normal = make(3);
    this.color = make(3);
    this.uv = make(2);
    this.index = new THREE.BufferAttribute(new Uint16Array(slots * INDICES), 1).setUsage(THREE.DynamicDrawUsage);
    for (let slot = 0, at = 0; slot < slots; slot++) for (let z = 0; z < QUADS; z++) for (let x = 0; x < QUADS; x++) {
      const a = slot * VERTS + z * SIDE + x, c = a + SIDE;
      this.all.set([a, c, a + 1, a + 1, c, c + 1], at);
      at += 6;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setAttribute('color', this.color);
    geometry.setAttribute('uv', this.uv);
    geometry.setIndex(this.index);
    this.mesh = new THREE.Mesh(geometry, options.material);
    this.mesh.name = 'DistantTerrain';
    this.mesh.frustumCulled = false;
    for (let x = -REACH; x <= REACH; x++) for (let z = -REACH; z <= REACH; z++) if (Math.hypot(x, z) <= REACH + 0.5) this.order.push([x, z]);
    this.order.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  }

  private slot(cx: number, cz: number): number {
    return ((cx % SPAN) + SPAN) % SPAN * SPAN + ((cz % SPAN) + SPAN) % SPAN;
  }

  update(pcx: number, pcz: number, isCovered: (cx: number, cz: number) => boolean, budgetMs: number): void {
    const deadline = performance.now() + budgetMs, { built, shown, listed, middle, radius } = this, { chunkSize } = this.options;
    let working = true;
    for (let i = 0; i < this.order.length; i++) {
      const cx = pcx + this.order[i][0], cz = pcz + this.order[i][1], slot = this.slot(cx, cz);
      const covered = isCovered(cx, cz);
      if ((built[slot * 2] !== cx || built[slot * 2 + 1] !== cz) && !covered && working) {
        this.fill(slot, cx, cz);
        built[slot * 2] = cx;
        built[slot * 2 + 1] = cz;
        working = performance.now() < deadline;
      }
      let now = 0;
      if (!covered && built[slot * 2] === cx && built[slot * 2 + 1] === cz) {
        const x = cx * chunkSize, z = cz * chunkSize;
        now = inView(x, middle[slot], z, radius[slot]) ? 2 : inView(x, middle[slot], z, radius[slot] + chunkSize * 1.5) ? 1 : 0;
      }
      shown[slot] = now;
      // A new list takes in what lies beside the view too, so that turning the head seldom calls for another.
      if (now === 2 ? !listed[slot] : covered && listed[slot]) this.stale = true;
    }
    if (this.stale) this.list();
  }

  private list(): void {
    this.stale = false;
    const array = this.index.array as Uint16Array;
    let at = 0;
    for (let slot = 0; slot < SPAN * SPAN; slot++) {
      this.listed[slot] = this.shown[slot];
      if (!this.shown[slot]) continue;
      array.set(this.all.subarray(slot * INDICES, (slot + 1) * INDICES), at);
      at += INDICES;
    }
    this.mesh.geometry.setDrawRange(0, at);
    if (!at) return;
    this.index.clearUpdateRanges();
    this.index.addUpdateRange(0, at);
    this.index.needsUpdate = true;
  }

  private fill(slot: number, cx: number, cz: number): void {
    const { chunkSize, sampleHeight, sampleColor } = this.options;
    const step = chunkSize / QUADS, wide = SIDE + 2;
    const x0 = cx * chunkSize - chunkSize / 2, z0 = cz * chunkSize - chunkSize / 2;
    for (let z = 0; z < wide; z++) for (let x = 0; x < wide; x++) this.heights[z * wide + x] = sampleHeight(x0 + (x - 1) * step, z0 + (z - 1) * step);
    for (let z = 0; z < SIDE; z++) {
      for (let x = 0; x < SIDE; x++) {
        const v = slot * VERTS + z * SIDE + x, h = (z + 1) * wide + x + 1;
        const wx = x0 + x * step, wz = z0 + z * step, y = this.heights[h];
        const nx = (this.heights[h - 1] - this.heights[h + 1]) / (2 * step);
        const nz = (this.heights[h - wide] - this.heights[h + wide]) / (2 * step);
        const ny = 1 / Math.hypot(nx, 1, nz);
        // A little low, so detailed ground always wins where the two meet.
        this.position.setXYZ(v, wx, y - 1, wz);
        this.normal.setXYZ(v, nx * ny, ny, nz * ny);
        this.uv.setXY(v, wx / 42, wz / 42);
        sampleColor(wx, wz, y, 1 - ny, this.tint);
        this.color.setXYZ(v, this.tint.r, this.tint.g, this.tint.b);
      }
    }
    let low = Infinity, high = -Infinity;
    for (const y of this.heights) { low = Math.min(low, y); high = Math.max(high, y); }
    this.middle[slot] = (low + high) / 2;
    this.radius[slot] = Math.hypot(chunkSize * 0.75, (high - low) / 2);
    for (const attribute of [this.position, this.normal, this.color, this.uv]) {
      attribute.addUpdateRange(slot * VERTS * attribute.itemSize, VERTS * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

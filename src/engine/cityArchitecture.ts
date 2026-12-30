import type { SkinPart } from './ruins';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { roofAdverts } from './adverts';
import { STREET, streetSignMaterial } from './signage';
import { detailBudget } from './qualityGovernor';
import { BAY_WIDTH, FACADE, STOREY_HEIGHT, type FacadeLayer } from './facadeAtlas';

/**
 * Procedural architecture.
 *
 * Every building is generated at metric scale from a footprint polygon and a storey count. Walls
 * always span whole bays and whole storeys, matching the facade library tiles, so windows line up
 * with corners, cornices and floors by construction. Buildings are written straight into batched
 * cell geometry; a whole city district costs a few dozen draw calls.
 */
export type ArchStyle =
  | 'prewar'
  | 'deco'
  | 'glass'
  | 'modern'
  | 'residential'
  | 'haussmann'
  | 'georgian'
  | 'mediterranean'
  | 'nordic'
  | 'tokyo'
  | 'warehouse'
  | 'house'
  | 'cabin'
  | 'adobe'
  | 'barn'
  | 'hut'
  | 'empire'
  | 'chrysler';

export interface BuildingSpec {
  x: number;
  y: number;
  z: number;
  /** Yaw in radians; the street front faces local +z. */
  rotation: number;
  width: number;
  depth: number;
  height: number;
  style: ArchStyle;
  seed: number;
  tint: THREE.Color;
  /** Party walls shared with neighbours: 1 = right (+x), 2 = back (-z), 4 = left (-x). */
  blank?: number;
  /** How far the walls continue below ground on sloping sites. */
  foundation?: number;
  shop?: boolean;
}

type Pt = [number, number];
type Rgb = readonly [number, number, number];

const byteTint = (c: THREE.Color, k = 1): Rgb => [
  Math.min(255, Math.sqrt(Math.max(0, c.r * k)) * 255),
  Math.min(255, Math.sqrt(Math.max(0, c.g * k)) * 255),
  Math.min(255, Math.sqrt(Math.max(0, c.b * k)) * 255),
];
const hexTint = (hex: string): Rgb => byteTint(new THREE.Color(hex));

const WHITE: Rgb = [255, 255, 255];
const STONE = hexTint('#d8cfbf');
const IRON = hexTint('#1c1f23');
const STEEL = hexTint('#9aa3ab');
const ROOF_TAR = hexTint('#8f8d88');
const ROOF_LIGHT = hexTint('#cfccc4');
const TIMBER = hexTint('#8a6242');
const SLATE = hexTint('#6d7681');
const ZINC = hexTint('#8d99a6');
const CLAY = hexTint('#b8603f');
const BRICK_FLUE = hexTint('#8f4f3c');
const AWNINGS = ['#8f2323', '#1f5a4c', '#22407a', '#a56a1c', '#2f3338', '#6b2f4f'].map(hexTint);
const NEON = ['#ff3b5c', '#22b8ff', '#ffb020', '#39e08a', '#b06bff', '#fff2d0'].map(hexTint);

/** Growable interleaving-free vertex writer shared by both LODs. */
class MeshWriter {
  private position = new Float32Array(3 * 8192);
  private normal = new Int8Array(4 * 8192);
  private uv = new Float32Array(2 * 8192);
  private facade = new Uint8Array(4 * 8192);
  private tint = new Uint8Array(4 * 8192);
  private index = new Uint32Array(3 * 8192);
  private vertexCount = 0;
  private indexCount = 0;
  private cos = 1;
  private sin = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  seed = 0;
  /** Which sign comes next: neighbours count on from each other, so no name repeats down a street. */
  signAt = 0;
  private readonly signs = { position: [] as number[], normal: [] as number[], uv: [] as number[] };

  place(spec: BuildingSpec): void {
    this.cos = Math.cos(spec.rotation);
    this.sin = Math.sin(spec.rotation);
    this.ox = spec.x;
    this.oy = spec.y;
    this.oz = spec.z;
    this.seed = spec.seed % 251;
  }

  private grow(vertices: number, indices: number): void {
    if (this.vertexCount + vertices > this.position.length / 3) {
      const n = Math.max(this.position.length / 3) * 2;
      const copy = <T extends Float32Array | Int8Array | Uint8Array>(next: T, old: T): T => {
        next.set(old as never);
        return next;
      };
      this.position = copy(new Float32Array(n * 3), this.position);
      this.normal = copy(new Int8Array(n * 4), this.normal);
      this.uv = copy(new Float32Array(n * 2), this.uv);
      this.facade = copy(new Uint8Array(n * 4), this.facade);
      this.tint = copy(new Uint8Array(n * 4), this.tint);
    }
    if (this.indexCount + indices > this.index.length) {
      const next = new Uint32Array(this.index.length * 2);
      next.set(this.index);
      this.index = next;
    }
  }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, layer: number, tint: Rgb, ao: number, glow: number): void {
    const i = this.vertexCount++;
    this.position[i * 3] = this.ox + x * this.cos + z * this.sin;
    this.position[i * 3 + 1] = this.oy + y;
    this.position[i * 3 + 2] = this.oz - x * this.sin + z * this.cos;
    this.normal[i * 4] = (nx * this.cos + nz * this.sin) * 127;
    this.normal[i * 4 + 1] = ny * 127;
    this.normal[i * 4 + 2] = (-nx * this.sin + nz * this.cos) * 127;
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = v;
    this.facade[i * 4] = layer;
    this.facade[i * 4 + 1] = this.seed;
    this.facade[i * 4 + 2] = glow;
    this.tint[i * 4] = tint[0];
    this.tint[i * 4 + 1] = tint[1];
    this.tint[i * 4 + 2] = tint[2];
    this.tint[i * 4 + 3] = ao * 255;
  }

  /** Convex polygon of up to n points, counter-clockwise seen from the normal side. */
  face(points: ReadonlyArray<readonly [number, number, number]>, uvs: ReadonlyArray<Pt>, layer: number, tint: Rgb, ao: number | readonly number[] = 1, glow = 0): void {
    this.grow(points.length, (points.length - 2) * 3);
    const [a, b, c] = points;
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-9) return;
    nx /= length;
    ny /= length;
    nz /= length;
    const base = this.vertexCount;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      this.vertex(p[0], p[1], p[2], nx, ny, nz, uvs[i][0], uvs[i][1], layer, tint, typeof ao === 'number' ? ao : ao[i], glow);
    }
    for (let i = 2; i < points.length; i++) {
      this.index[this.indexCount++] = base;
      this.index[this.indexCount++] = base + i - 1;
      this.index[this.indexCount++] = base + i;
    }
  }

  /** Vertical wall from a to b (left to right seen from outside). */
  wall(a: Pt, b: Pt, y0: number, y1: number, layer: number, u0: number, u1: number, v0: number, v1: number, tint: Rgb, aoLow = 1, aoHigh = 1, glow = 0): void {
    this.face(
      [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]],
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]],
      layer, tint, [aoLow, aoLow, aoHigh, aoHigh], glow
    );
  }

  /** Axis-aligned box in building space. `skipBottom` faces are never emitted. */
  box(cx: number, cz: number, y0: number, w: number, d: number, h: number, layer: number, tint: Rgb, topLayer: number = layer, bottom = false, glow = 0): void {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    const v = h / 4;
    this.wall([x0, z1], [x1, z1], y0, y1, layer, 0, w / 4, 0, v, tint, 0.8, 1, glow);
    this.wall([x1, z1], [x1, z0], y0, y1, layer, 0, d / 4, 0, v, tint, 0.8, 1, glow);
    this.wall([x1, z0], [x0, z0], y0, y1, layer, 0, w / 4, 0, v, tint, 0.8, 1, glow);
    this.wall([x0, z0], [x0, z1], y0, y1, layer, 0, d / 4, 0, v, tint, 0.8, 1, glow);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [[0, 0], [w / 4, 0], [w / 4, d / 4], [0, d / 4]], topLayer, tint, 1, glow);
    if (bottom) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[0, 0], [w / 4, 0], [w / 4, d / 4], [0, d / 4]], layer, tint, 0.45);
  }

  cylinder(cx: number, cz: number, y0: number, r0: number, r1: number, h: number, sides: number, layer: number, tint: Rgb, cone = 0): void {
    for (let i = 0; i < sides; i++) {
      const a0 = -(i / sides) * Math.PI * 2, a1 = -((i + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const k = (Math.PI * 2 * r0) / sides / 4;
      this.face(
        [[cx + c0 * r0, y0, cz + s0 * r0], [cx + c1 * r0, y0, cz + s1 * r0], [cx + c1 * r1, y0 + h, cz + s1 * r1], [cx + c0 * r1, y0 + h, cz + s0 * r1]],
        [[i * k, 0], [(i + 1) * k, 0], [(i + 1) * k, h / 4], [i * k, h / 4]], layer, tint, [0.8, 0.8, 1, 1]
      );
      if (cone > 0) this.face([[cx + c0 * r1 * 1.08, y0 + h, cz + s0 * r1 * 1.08], [cx + c1 * r1 * 1.08, y0 + h, cz + s1 * r1 * 1.08], [cx, y0 + h + cone, cz]], [[0, 0], [k, 0], [k / 2, cone / 4]], layer, tint);
    }
  }

  /** Printed panel from a to b, cut out of the sheet of street signs (pixels, from the top left). */
  sign(a: Pt, b: Pt, y0: number, y1: number, cell: readonly [x: number, y: number, w: number, h: number]): void {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / length, nz = (b[0] - a[0]) / length;
    const u0 = cell[0] / STREET.size, u1 = (cell[0] + cell[2]) / STREET.size, v1 = 1 - cell[1] / STREET.size, v0 = 1 - (cell[1] + cell[3]) / STREET.size;
    for (const [p, y, u, v] of [[a, y0, u0, v0], [b, y0, u1, v0], [b, y1, u1, v1], [a, y0, u0, v0], [b, y1, u1, v1], [a, y1, u0, v1]] as const) {
      this.signs.position.push(this.ox + p[0] * this.cos + p[1] * this.sin, this.oy + y, this.oz - p[0] * this.sin + p[1] * this.cos);
      this.signs.normal.push(nx * this.cos + nz * this.sin, 0, -nx * this.sin + nz * this.cos);
      this.signs.uv.push(u, v);
    }
  }

  /** Indices and sign vertices so far. */
  get written(): [number, number] {
    return [this.indexCount, this.signs.uv.length / 2];
  }

  get empty(): boolean {
    return this.indexCount === 0;
  }

  build(): THREE.BufferGeometry {
    const n = this.vertexCount;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position.slice(0, n * 3), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(this.normal.slice(0, n * 4), 4, true));
    geometry.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2));
    geometry.setAttribute('aFacade', new THREE.BufferAttribute(this.facade.slice(0, n * 4), 4));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tint.slice(0, n * 4), 4, true));
    const index = this.index.slice(0, this.indexCount);
    geometry.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(index) : index, 1));
    geometry.computeBoundingSphere();
    if (this.signs.uv.length) {
      const signs = (geometry.userData.signs = new THREE.BufferGeometry());
      signs.setAttribute('position', new THREE.Float32BufferAttribute(this.signs.position, 3));
      signs.setAttribute('normal', new THREE.Float32BufferAttribute(this.signs.normal, 3));
      signs.setAttribute('uv', new THREE.Float32BufferAttribute(this.signs.uv, 2));
      signs.boundingSphere = geometry.boundingSphere!.clone();
    }
    return geometry;
  }

  reset(): void {
    this.signs.position.length = this.signs.normal.length = this.signs.uv.length = 0;
    this.vertexCount = 0;
    this.indexCount = 0;
  }
}

// ---------------------------------------------------------------- footprint helpers

/** Front-left, front-right, back-right, back-left: edges run front, right, back, left. */
const rect = (w: number, d: number, cx = 0, cz = 0): Pt[] => [
  [cx - w / 2, cz + d / 2],
  [cx + w / 2, cz + d / 2],
  [cx + w / 2, cz - d / 2],
  [cx - w / 2, cz - d / 2],
];
const chamfered = (w: number, d: number, c: number): Pt[] => [
  [-w / 2 + c, d / 2],
  [w / 2 - c, d / 2],
  [w / 2, d / 2 - c],
  [w / 2, -d / 2 + c],
  [w / 2 - c, -d / 2],
  [-w / 2 + c, -d / 2],
  [-w / 2, -d / 2 + c],
  [-w / 2, d / 2 - c],
];
const ellipse = (w: number, d: number, sides: number): Pt[] =>
  Array.from({ length: sides }, (_, i) => {
    const a = Math.PI * 0.5 + Math.PI / sides - (i / sides) * Math.PI * 2;
    return [Math.cos(a + Math.PI / sides * 0) * w * 0.5, Math.sin(a) * d * 0.5] as Pt;
  });

const edgeLength = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Offsets each edge outward by its own distance and re-mitres the corners. */
function offsetFootprint(poly: Pt[], distance: (edge: number) => number): Pt[] {
  const n = poly.length;
  return poly.map((p, i) => {
    const prev = poly[(i + n - 1) % n];
    const next = poly[(i + 1) % n];
    const l0 = edgeLength(prev, p) || 1;
    const l1 = edgeLength(p, next) || 1;
    const n0: Pt = [-(p[1] - prev[1]) / l0, (p[0] - prev[0]) / l0];
    const n1: Pt = [-(next[1] - p[1]) / l1, (next[0] - p[0]) / l1];
    const d0 = distance((i + n - 1) % n);
    const d1 = distance(i);
    const det = n0[0] * n1[1] - n0[1] * n1[0];
    if (Math.abs(det) < 0.05) return [p[0] + n1[0] * d1, p[1] + n1[1] * d1];
    return [p[0] + (d0 * n1[1] - d1 * n0[1]) / det, p[1] + (n0[0] * d1 - n1[0] * d0) / det];
  });
}

function random(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- building grammar

class Builder {
  private rand: () => number;
  private readonly tint: Rgb;
  private readonly trim: Rgb;
  private readonly blank: number;
  /** Middle of the street door at the foot of the wall, in the building's own frame. */
  entrance: Pt | null = null;

  constructor(private readonly w: MeshWriter, private readonly spec: BuildingSpec, private readonly near: boolean) {
    this.rand = random(spec.seed + 1);
    this.tint = byteTint(spec.tint);
    this.trim = byteTint(new THREE.Color(spec.tint).lerp(new THREE.Color('#d8cfbf'), 0.6));
    this.blank = spec.blank ?? 0;
  }

  private isBlank(edge: number, edges: number): boolean {
    return edges === 4 && edge > 0 && ((this.blank >> (edge - 1)) & 1) === 1;
  }

  /** Storeys of windowed wall around a footprint. */
  private storeys(poly: Pt[], y0: number, count: number, layer: FacadeLayer, floor0: number, plain: FacadeLayer, tint = this.tint, storeyHeight = STOREY_HEIGHT): number {
    const y1 = y0 + count * storeyHeight;
    const n = poly.length;
    for (let e = 0; e < n; e++) {
      const a = poly[e], b = poly[(e + 1) % n];
      const length = edgeLength(a, b);
      if (length < 0.05) continue;
      const party = this.isBlank(e, n);
      if (party || length < 1.5) {
        const u = length / 4;
        this.w.wall(a, b, y0, y1, plain, 0, u, y0 / 4, y1 / 4, tint, 0.85, 1);
        continue;
      }
      const bays = Math.max(1, Math.round(length / BAY_WIDTH));
      const u0 = e * 23;
      this.w.wall(a, b, y0, y1, layer, u0, u0 + bays, floor0, floor0 + count, tint);
    }
    return y1;
  }

  /** Sweeps a moulding profile of [outset, y] points around the footprint. */
  private moulding(poly: Pt[], profile: ReadonlyArray<Pt>, layer: FacadeLayer, tint: Rgb): void {
    const n = poly.length;
    const rings = profile.map(([out]) => offsetFootprint(poly, (e) => (this.isBlank(e, n) ? 0 : out)));
    for (let k = 0; k + 1 < profile.length; k++) {
      const y0 = profile[k][1], y1 = profile[k + 1][1];
      const under = profile[k + 1][0] > profile[k][0] + 0.02;
      const run = Math.hypot(y1 - y0, profile[k + 1][0] - profile[k][0]) / 4;
      for (let e = 0; e < n; e++) {
        if (this.isBlank(e, n)) continue;
        const f = (e + 1) % n;
        const a = rings[k][e], b = rings[k][f], c = rings[k + 1][f], d = rings[k + 1][e];
        const u = edgeLength(a, b) / 4;
        this.w.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]], [[0, 0], [u, 0], [u, run], [0, run]], layer, tint, under ? 0.6 : 1);
      }
    }
  }

  private cap(poly: Pt[], y: number, layer: FacadeLayer, tint: Rgb, ao = 1): void {
    this.w.face(poly.map((p) => [p[0], y, p[1]] as const), poly.map((p) => [p[0] / 4, p[1] / 4] as Pt), layer, tint, ao);
  }

  /** Flat roof with a real parapet you can look over. */
  private flatRoof(poly: Pt[], y: number, parapet: number, tint = this.trim, layer: FacadeLayer = FACADE.PLAIN_RENDER): void {
    const roofTint = this.rand() < 0.5 ? ROOF_TAR : ROOF_LIGHT;
    if (!this.near) {
      this.cap(poly, y, FACADE.ROOF, roofTint, 0.95);
      return;
    }
    const inner = offsetFootprint(poly, () => -0.35);
    const n = poly.length;
    const top = y + parapet;
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n;
      const u = edgeLength(poly[e], poly[f]) / 4;
      this.w.wall(poly[e], poly[f], y, top, layer, 0, u, 0, parapet / 4, tint);
      this.w.face([[poly[e][0], top, poly[e][1]], [poly[f][0], top, poly[f][1]], [inner[f][0], top, inner[f][1]], [inner[e][0], top, inner[e][1]]], [[0, 0], [u, 0], [u, 0.09], [0, 0.09]], FACADE.TRIM, tint);
      this.w.wall(inner[f], inner[e], y, top, layer, 0, u, 0, parapet / 4, tint, 0.6, 0.9);
    }
    this.cap(inner, y + 0.05, FACADE.ROOF, roofTint, 0.92);
  }

  private cornice(poly: Pt[], y: number, size: number, tint = this.trim): void {
    if (this.near) {
      this.moulding(poly, [[0, y - size * 0.9], [size * 0.22, y - size * 0.8], [size * 0.22, y - size * 0.45], [size * 0.75, y - size * 0.25], [size * 0.85, y], [0, y + size * 0.05]], FACADE.TRIM, tint);
      // Modillion brackets under the projecting shelf.
      const n = poly.length;
      if (size > 0.8) {
        for (let e = 0; e < n; e++) {
          if (this.isBlank(e, n)) continue;
          const a = poly[e], b = poly[(e + 1) % n];
          const length = edgeLength(a, b);
          const count = Math.floor(length / 1.6);
          if (count < 2 || Math.abs(a[1] - b[1]) > 0.01 && Math.abs(a[0] - b[0]) > 0.01) continue;
          const nx = -(b[1] - a[1]) / length, nz = (b[0] - a[0]) / length;
          for (let i = 0; i < count; i++) {
            const t = (i + 0.5) / count;
            const deep = size * 0.55;
            this.w.box(a[0] + (b[0] - a[0]) * t + nx * deep * 0.5, a[1] + (b[1] - a[1]) * t + nz * deep * 0.5, y - size * 0.75, Math.abs(nx) > 0.5 ? deep : 0.28, Math.abs(nx) > 0.5 ? 0.28 : deep, size * 0.45, FACADE.TRIM, tint);
          }
        }
      }
    } else this.moulding(poly, [[0, y - size * 0.8], [size * 0.7, y - size * 0.3], [size * 0.7, y], [0, y]], FACADE.TRIM, tint);
  }

  private stringCourse(poly: Pt[], y: number, out = 0.14, height = 0.28, tint = this.trim): void {
    if (this.near) this.moulding(poly, [[0, y], [out, y + 0.03], [out, y + height], [0, y + height + 0.05]], FACADE.TRIM, tint);
  }

  /** Projecting vertical piers on bay lines. */
  private piers(poly: Pt[], y0: number, y1: number, every: number, width: number, out: number, layer: FacadeLayer, tint: Rgb): void {
    if (!this.near) return;
    const n = poly.length;
    for (let e = 0; e < n; e++) {
      if (this.isBlank(e, n)) continue;
      const a = poly[e], b = poly[(e + 1) % n];
      const length = edgeLength(a, b);
      const bays = Math.max(1, Math.round(length / BAY_WIDTH));
      if (length < 4) continue;
      const tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length, nx = -tz, nz = tx;
      for (let i = 0; i <= bays; i += every) {
        const c = Math.min(length - width / 2, Math.max(width / 2, (i / bays) * length));
        const l: Pt = [a[0] + tx * (c - width / 2), a[1] + tz * (c - width / 2)];
        const r: Pt = [a[0] + tx * (c + width / 2), a[1] + tz * (c + width / 2)];
        const lo: Pt = [l[0] + nx * out, l[1] + nz * out];
        const ro: Pt = [r[0] + nx * out, r[1] + nz * out];
        const h = (y1 - y0) / 4;
        this.w.wall(lo, ro, y0, y1, layer, 0, width / 4, 0, h, tint);
        this.w.wall(ro, r, y0, y1, layer, 0, out / 4, 0, h, tint, 0.75, 0.85);
        this.w.wall(l, lo, y0, y1, layer, 0, out / 4, 0, h, tint, 0.75, 0.85);
        this.w.face([[lo[0], y1, lo[1]], [ro[0], y1, ro[1]], [r[0], y1, r[1]], [l[0], y1, l[1]]], [[0, 0], [0.2, 0], [0.2, 0.1], [0, 0.1]], layer, tint);
      }
    }
  }

  /** Ground floor: plinth, shopfronts or lobby, fascia, awnings and a framed entrance. */
  private groundFloor(poly: Pt[], height: number, layer: FacadeLayer, plain: FacadeLayer, tint = this.tint): number {
    const foundation = this.spec.foundation ?? 0;
    const n = poly.length;
    for (let e = 0; e < n; e++) {
      const a = poly[e], b = poly[(e + 1) % n];
      const length = edgeLength(a, b);
      if (length < 0.05) continue;
      if (foundation > 0) this.w.wall(a, b, -foundation, 0, FACADE.PLAIN_RENDER, 0, length / 4, 0, foundation / 4, STONE, 0.6, 0.6);
      // Shops face the street; rear and party walls stay solid with service doors.
      if (this.isBlank(e, n) || length < 1.5) {
        this.w.wall(a, b, 0, height, plain, 0, length / 4, 0, height / 4, tint, 0.55, 0.95);
        continue;
      }
      const bays = Math.max(1, Math.round(length / (layer === FACADE.SHOPFRONT ? 4 : BAY_WIDTH)));
      const u0 = e * 23;
      const street = e === 0 && n === 4;
      const door = street ? Math.floor(bays / 2) : -1;
      if (door < 0) {
        this.w.wall(a, b, 0, height, layer, u0, u0 + bays, 0, 1, tint, 0.6, 1);
      } else {
        const at = (i: number): Pt => [a[0] + ((b[0] - a[0]) * i) / bays, a[1] + ((b[1] - a[1]) * i) / bays];
        if (door > 0) this.w.wall(a, at(door), 0, height, layer, u0, u0 + door, 0, 1, tint, 0.6, 1);
        if (door + 1 < bays) this.w.wall(at(door + 1), b, 0, height, layer, u0 + door + 1, u0 + bays, 0, 1, tint, 0.6, 1);
        const l = at(door), r = at(door + 1);
        this.entrance = [(l[0] + r[0]) / 2, l[1]];
        if (this.near) {
          // Entrance is physically recessed with side reveals and a soffit.
          const deep = 0.9;
          const li: Pt = [l[0], l[1] - deep], ri: Pt = [r[0], r[1] - deep];
          this.w.wall(li, ri, 0, height, FACADE.ENTRANCE, 0, 1, 0, 1, WHITE, 0.6, 0.7);
          this.w.wall(l, li, 0, height, FACADE.TRIM, 0, deep / 4, 0, height / 4, this.trim, 0.5, 0.7);
          this.w.wall(ri, r, 0, height, FACADE.TRIM, 0, deep / 4, 0, height / 4, this.trim, 0.5, 0.7);
          this.w.face([[li[0], height - 0.02, li[1]], [ri[0], height - 0.02, ri[1]], [r[0], height - 0.02, r[1]], [l[0], height - 0.02, l[1]]], [[0, 0], [1, 0], [1, 0.3], [0, 0.3]], FACADE.TRIM, this.trim, 0.5);
        } else this.w.wall(l, r, 0, height, FACADE.ENTRANCE, 0, 1, 0, 1, WHITE, 0.6, 0.9);
      }
      if (this.near && street && layer === FACADE.SHOPFRONT) this.shopTrim(a, b, bays, door, height);
    }
    return height;
  }

  private shopTrim(a: Pt, b: Pt, bays: number, door: number, height: number): void {
    const step = (b[0] - a[0]) / bays;
    const z = a[1];
    for (let i = 0; i < bays; i++) {
      const cx = a[0] + step * (i + 0.5);
      const pick = Math.floor(this.rand() * AWNINGS.length);
      if (i !== door && this.rand() < 0.45) {
        const w = step * 0.94, out = 1.25, y1 = height * 0.80, y0 = height * 0.64, x0 = cx - w / 2, x1 = cx + w / 2;
        const t = AWNINGS[pick];
        this.w.face([[x0, y0, z + out], [x1, y0, z + out], [x1, y1, z + 0.05], [x0, y1, z + 0.05]], [[0, 0], [1, 0], [1, 0.4], [0, 0.4]], FACADE.PLAIN_RENDER, t);
        this.w.face([[x0, y1, z + 0.05], [x1, y1, z + 0.05], [x1, y0, z + out], [x0, y0, z + out]], [[0, 0], [1, 0], [1, 0.4], [0, 0.4]], FACADE.PLAIN_RENDER, t, 0.4);
        this.w.wall([x0, z + out], [x1, z + out], y0 - 0.22, y0, FACADE.PLAIN_RENDER, 0, 1, 0, 0.1, t);
      }
    }
    // One name per shop, each two or three windows wide, and no two boards hung alike.
    const shops = Math.min(3, Math.max(1, Math.round(bays / 2.5)));
    const cw = STREET.size / STREET.columns;
    for (let s = 0; s < shops; s++) {
      const cell = (this.w.signAt + s) % (STREET.columns * STREET.rows);
      const h = height * (0.13 + this.rand() * 0.07), w = Math.min((h * cw) / STREET.rowHeight, ((b[0] - a[0]) / shops) * 0.92);
      const cx = a[0] + ((b[0] - a[0]) / shops) * (s + 0.5), y = height * 0.9 - h / 2, out = 0.1 + this.rand() * 0.14, tall = (w * STREET.rowHeight) / cw;
      this.w.box(cx, z + out / 2, y, w + 0.08, out, tall + 0.08, FACADE.METAL, IRON, FACADE.METAL, true);
      this.w.sign([cx - w / 2, z + out + 0.012], [cx + w / 2, z + out + 0.012], y + 0.04, y + 0.04 + tall, [(cell % STREET.columns) * cw, Math.floor(cell / STREET.columns) * STREET.rowHeight, cw, STREET.rowHeight]);
    }
  }

  private balcony(cx: number, z: number, y: number, w: number, out: number, glass: boolean): void {
    if (!this.near) return;
    this.w.box(cx, z + out / 2, y - 0.18, w, out, 0.18, FACADE.TRIM, this.trim, FACADE.TRIM, true);
    const x0 = cx - w / 2 + 0.04, x1 = cx + w / 2 - 0.04, z1 = z + out - 0.05, top = y + 1.05;
    const layer = glass ? FACADE.CURTAIN : FACADE.SHUTTER;
    const tint = glass ? STEEL : IRON;
    const v0 = glass ? 0.3 : 0, v1 = glass ? 0.9 : 0.8;
    for (const inside of [false, true]) {
      const e = inside ? 0.03 : 0;
      const quad = (p: Pt, q: Pt) => (inside ? this.w.wall(q, p, y, top, layer, 0.1, 0.4, v0, v1, tint, 0.8, 0.8) : this.w.wall(p, q, y, top, layer, 0.1, 0.4, v0, v1, tint));
      quad([x0 + e, z1 - e], [x1 - e, z1 - e]);
      quad([x1 - e, z1 - e], [x1 - e, z]);
      quad([x0 + e, z], [x0 + e, z1 - e]);
    }
    this.w.box(cx, z1, top, w, 0.07, 0.06, FACADE.METAL, tint);
  }

  /** Zig-zag cast-iron escape: platforms, rails, ladders. */
  private fireEscape(cx: number, z: number, y0: number, floors: number): void {
    if (!this.near) return;
    const w = 4.6, out = 1.15;
    for (let f = 0; f < floors; f++) {
      const y = y0 + f * STOREY_HEIGHT + 0.55;
      this.w.box(cx, z + out / 2, y - 0.07, w, out, 0.07, FACADE.SHUTTER, IRON, FACADE.SHUTTER, true);
      for (const h of [0.5, 0.95]) this.w.box(cx, z + out - 0.02, y + h, w, 0.04, 0.05, FACADE.METAL, IRON);
      for (let p = 0; p <= 6; p++) this.w.box(cx - w / 2 + (p / 6) * w, z + out - 0.02, y, 0.035, 0.035, 0.98, FACADE.METAL, IRON);
      if (f + 1 < floors) {
        const dir = f % 2 === 0 ? 1 : -1;
        const x0 = cx - dir * 1.5, x1 = cx + dir * 1.3;
        for (const dz of [0.3, 0.75]) {
          const zz = z + dz;
          const p0: [number, number, number] = [x0, y, zz], p1: [number, number, number] = [x1, y + STOREY_HEIGHT - 0.07, zz];
          const q1: [number, number, number] = [x1, p1[1] + 0.22, zz], q0: [number, number, number] = [x0, y + 0.22, zz];
          const uv: Pt[] = [[0, 0], [1, 0], [1, 0.05], [0, 0.05]];
          this.w.face([p0, p1, q1, q0], uv, FACADE.METAL, IRON);
          this.w.face([p1, p0, q0, q1], uv, FACADE.METAL, IRON);
        }
      }
    }
  }

  private roofPlant(poly: Pt[], y: number, options: { tank?: boolean; mast?: boolean }): void {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [px, pz] of poly) {
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      z0 = Math.min(z0, pz);
      z1 = Math.max(z1, pz);
    }
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const bw = Math.min(w * 0.4, 8), bd = Math.min(d * 0.35, 6), bx = cx + (this.rand() - 0.5) * w * 0.3, bz = cz - d * 0.12;
    this.w.box(bx, bz, y, bw, bd, 3.2, FACADE.PLAIN_BRICK, this.tint, FACADE.ROOF);
    if (options.mast) {
      const h = 9 + this.rand() * 16;
      this.w.cylinder(bx, bz, y + 3.2, 0.28, 0.08, h, this.near ? 6 : 3, FACADE.METAL, STEEL);
      this.w.box(bx, bz, y + 3.2 + h, 0.35, 0.35, 0.35, FACADE.TRIM, NEON[0], FACADE.TRIM, true, 200);
    }
    if (!this.near) return;
    const units = 1 + Math.floor(this.rand() * 4);
    for (let i = 0; i < units; i++) {
      const ux = x0 + 2 + this.rand() * Math.max(0.1, w - 4), uz = z0 + 2 + this.rand() * Math.max(0.1, d - 4);
      if (Math.abs(ux - bx) < bw / 2 + 1.4 && Math.abs(uz - bz) < bd / 2 + 1.4) continue;
      const uw = 1.4 + this.rand() * 1.4;
      this.w.box(ux, uz, y + 0.25, uw, 1.3, 1.1, FACADE.METAL, STEEL, FACADE.SHUTTER);
      this.w.cylinder(ux, uz, y + 1.35, 0.42, 0.42, 0.22, 8, FACADE.METAL, IRON);
    }
    if (options.tank && w > 8 && d > 8) {
      // Timber rooftop water tower.
      const tx = cx + w * 0.26 * (this.rand() < 0.5 ? -1 : 1), tz = cz + d * 0.2;
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.w.box(tx + lx, tz + lz, y, 0.16, 0.16, 2.6, FACADE.METAL, IRON);
      this.w.box(tx, tz, y + 2.5, 2.9, 2.9, 0.16, FACADE.METAL, IRON, FACADE.METAL, true);
      this.w.cylinder(tx, tz, y + 2.66, 1.6, 1.5, 3.1, 12, FACADE.METAL, TIMBER, 1.3);
    }
  }

  private hipRoof(poly: Pt[], y: number, rise: number, overhang: number, layer: FacadeLayer, tint: Rgb): void {
    const eave = offsetFootprint(poly, (e) => (this.isBlank(e, poly.length) ? 0 : overhang));
    const w = eave[1][0] - eave[0][0], d = eave[0][1] - eave[3][1];
    const inset = Math.min(w, d) / 2;
    const cx = (eave[0][0] + eave[1][0]) / 2, cz = (eave[0][1] + eave[3][1]) / 2;
    const rx = Math.max(0, w / 2 - inset), rz = Math.max(0, d / 2 - inset);
    const l: [number, number, number] = w >= d ? [cx - rx, y + rise, cz] : [cx, y + rise, cz + rz];
    const r: [number, number, number] = w >= d ? [cx + rx, y + rise, cz] : [cx, y + rise, cz - rz];
    const p = eave.map((q) => [q[0], y, q[1]] as [number, number, number]);
    const slope = Math.hypot(inset, rise) / 4;
    const wu = w / 4, du = d / 4, iu = inset / 4;
    if (w >= d) {
      this.w.face([p[0], p[1], r, l], [[0, 0], [wu, 0], [wu - iu, slope], [iu, slope]], layer, tint);
      this.w.face([p[1], p[2], r], [[0, 0], [du, 0], [du / 2, slope]], layer, tint);
      this.w.face([p[2], p[3], l, r], [[0, 0], [wu, 0], [wu - iu, slope], [iu, slope]], layer, tint);
      this.w.face([p[3], p[0], l], [[0, 0], [du, 0], [du / 2, slope]], layer, tint);
    } else {
      this.w.face([p[0], p[1], l], [[0, 0], [wu, 0], [wu / 2, slope]], layer, tint);
      this.w.face([p[1], p[2], r, l], [[0, 0], [du, 0], [du - iu, slope], [iu, slope]], layer, tint);
      this.w.face([p[2], p[3], r], [[0, 0], [wu, 0], [wu / 2, slope]], layer, tint);
      this.w.face([p[3], p[0], l, r], [[0, 0], [du, 0], [du - iu, slope], [iu, slope]], layer, tint);
    }
    this.w.face([p[3], p[2], p[1], p[0]], [[0, 0], [1, 0], [1, 1], [0, 1]], FACADE.TRIM, this.trim, 0.4);
  }

  /** Pitched roof with its gable toward the street or along it. */
  private gableRoof(poly: Pt[], y: number, rise: number, overhang: number, layer: FacadeLayer, tint: Rgb, gableToStreet: boolean, wall: FacadeLayer): void {
    const x0 = poly[0][0], x1 = poly[1][0], z1 = poly[0][1], z0 = poly[3][1];
    const o = overhang, t = 0.18;
    if (gableToStreet) {
      const cx = (x0 + x1) / 2, half = (x1 - x0) / 2, k = rise / half;
      const s = Math.hypot(half + o, rise + o * k) / 4, dl = (z1 - z0 + 2 * o) / 4;
      this.w.face([[x0, y, z1], [x1, y, z1], [cx, y + rise, z1]], [[0, 0], [half / 2, 0], [half / 4, rise / 4]], wall, this.tint);
      this.w.face([[x1, y, z0], [x0, y, z0], [cx, y + rise, z0]], [[0, 0], [half / 2, 0], [half / 4, rise / 4]], wall, this.tint);
      const ey = y - o * k;
      this.w.face([[x1 + o, ey + t, z1 + o], [x1 + o, ey + t, z0 - o], [cx, y + rise + t, z0 - o], [cx, y + rise + t, z1 + o]], [[0, 0], [dl, 0], [dl, s], [0, s]], layer, tint);
      this.w.face([[x0 - o, ey + t, z0 - o], [x0 - o, ey + t, z1 + o], [cx, y + rise + t, z1 + o], [cx, y + rise + t, z0 - o]], [[0, 0], [dl, 0], [dl, s], [0, s]], layer, tint);
      this.w.face([[x0 - o, ey, z1 + o], [cx, y + rise, z1 + o], [cx, y + rise + t, z1 + o], [x0 - o, ey + t, z1 + o]], [[0, 0], [1, 0], [1, 0.05], [0, 0.05]], FACADE.TRIM, WHITE);
      this.w.face([[cx, y + rise, z1 + o], [x1 + o, ey, z1 + o], [x1 + o, ey + t, z1 + o], [cx, y + rise + t, z1 + o]], [[0, 0], [1, 0], [1, 0.05], [0, 0.05]], FACADE.TRIM, WHITE);
    } else {
      const cz = (z0 + z1) / 2, half = (z1 - z0) / 2, k = rise / half;
      const s = Math.hypot(half + o, rise + o * k) / 4, wl = (x1 - x0 + 2 * o) / 4;
      this.w.face([[x1, y, z1], [x1, y, z0], [x1, y + rise, cz]], [[0, 0], [half / 2, 0], [half / 4, rise / 4]], wall, this.tint);
      this.w.face([[x0, y, z0], [x0, y, z1], [x0, y + rise, cz]], [[0, 0], [half / 2, 0], [half / 4, rise / 4]], wall, this.tint);
      const ey = y - o * k;
      this.w.face([[x0 - o, ey + t, z1 + o], [x1 + o, ey + t, z1 + o], [x1 + o, y + rise + t, cz], [x0 - o, y + rise + t, cz]], [[0, 0], [wl, 0], [wl, s], [0, s]], layer, tint);
      this.w.face([[x1 + o, ey + t, z0 - o], [x0 - o, ey + t, z0 - o], [x0 - o, y + rise + t, cz], [x1 + o, y + rise + t, cz]], [[0, 0], [wl, 0], [wl, s], [0, s]], layer, tint);
      this.w.wall([x0 - o, z1 + o], [x1 + o, z1 + o], ey, ey + t, FACADE.TRIM, 0, wl, 0, 0.05, WHITE);
    }
  }

  private chimney(cx: number, cz: number, y: number, h: number): void {
    this.w.box(cx, cz, y, 1.5, 0.75, h, FACADE.PLAIN_BRICK, BRICK_FLUE);
    if (!this.near) return;
    this.w.box(cx, cz, y + h, 1.7, 0.95, 0.16, FACADE.TRIM, STONE);
    for (let i = -1; i <= 1; i++) this.w.cylinder(cx + i * 0.45, cz, y + h + 0.16, 0.14, 0.11, 0.55, 6, FACADE.PLAIN_BRICK, CLAY);
  }

  build(): void {
    this.w.place(this.spec);
    this[this.spec.style]();
  }

  // ---------------------------------------------------------------- styles

  private prewar(): void {
    const { width: w, depth: d, height: h, shop } = this.spec;
    const r = this.rand();
    const wide = r < 0.4;
    const layer = wide ? FACADE.BRICK_WIDE : FACADE.BRICK_SINGLE;
    const ground = shop === false ? 4.2 : 4.6;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, ground, shop === false ? FACADE.STONE_ARCH : FACADE.SHOPFRONT, FACADE.PLAIN_BRICK);
    this.stringCourse(poly, y, 0.22, 0.4);
    let floors = Math.max(1, Math.round((h - ground) / STOREY_HEIGHT));
    if (floors > 14) {
      // Tripartite tower: stone base, brick shaft, setback crown.
      y = this.storeys(poly, y, 3, FACADE.LIMESTONE, 1, FACADE.PLAIN_RENDER, this.trim);
      this.cornice(poly, y + 0.3, 0.7);
      floors -= 3;
      const first = Math.round(floors * 0.6);
      y = this.storeys(poly, y, first, layer, 4, FACADE.PLAIN_BRICK);
      this.cornice(poly, y, 0.9);
      this.flatRoof(poly, y, 1.0, this.tint, FACADE.PLAIN_BRICK);
      let left = floors - first, k = 0.76, level = 4 + first, top = poly;
      while (left > 0 && k > 0.3) {
        const n = Math.max(2, Math.round(left * 0.62));
        top = rect(w * k, d * k);
        this.w.seed = (this.spec.seed + level) % 251;
        y = this.storeys(top, y, Math.min(n, left), layer, level, FACADE.PLAIN_BRICK);
        this.cornice(top, y, 0.7);
        this.flatRoof(top, y, 0.9, this.tint, FACADE.PLAIN_BRICK);
        level += n;
        left -= n;
        k -= 0.19;
      }
      this.roofPlant(top, y, { tank: true, mast: h > 110 });
      return;
    }
    y = this.storeys(poly, y, floors, layer, 1, FACADE.PLAIN_BRICK);
    for (let f = 1; f < floors; f += Math.max(2, Math.floor(floors / 3))) this.stringCourse(poly, ground + f * STOREY_HEIGHT - 0.1, 0.1, 0.2);
    this.cornice(poly, y + 0.4, 1.1);
    this.flatRoof(poly, y, 1.0, this.tint, FACADE.PLAIN_BRICK);
    if (floors >= 3 && floors <= 8 && w > 9 && this.rand() < 0.6) this.fireEscape((this.rand() - 0.5) * (w - 7), d / 2, ground, floors);
    this.roofPlant(poly, y, { tank: this.rand() < 0.6 });
  }

  private deco(): void {
    const { width: w, depth: d, height: h } = this.spec;
    let poly = rect(w, d);
    let y = this.groundFloor(poly, 6, FACADE.LOBBY, FACADE.PLAIN_RENDER);
    this.stringCourse(poly, y, 0.35, 0.7);
    let left = Math.max(3, Math.round((h - 6) / STOREY_HEIGHT));
    let level = 1, k = 1;
    const steps = h > 120 ? 4 : h > 60 ? 3 : 2;
    for (let s = 0; s < steps && left > 0; s++) {
      const n = s === steps - 1 ? left : Math.max(2, Math.round(left * (s === 0 ? 0.34 : 0.55)));
      poly = rect(w * k, d * (k * 0.94 + 0.06));
      this.w.seed = (this.spec.seed + s * 41) % 251;
      const base = y;
      y = this.storeys(poly, y, n, FACADE.DECO, level, FACADE.PLAIN_RENDER);
      this.piers(poly, base, y + 1.8, 2, 0.7, 0.3, FACADE.TRIM, this.trim);
      this.flatRoof(poly, y, 1.1, this.trim, FACADE.TRIM);
      this.stringCourse(poly, y - 0.25, 0.38, 0.5);
      left -= n;
      level += n;
      k *= 0.78;
    }
    if (h > 90) {
      // Stepped lantern and needle.
      let lw = w * k * 0.75;
      for (let i = 0; i < 3; i++) {
        this.w.box(0, 0, y, lw, lw, 3.4, FACADE.TRIM, this.trim);
        y += 3.4;
        lw *= 0.68;
      }
      this.w.cylinder(0, 0, y, lw * 0.4, 0.12, h * 0.16, this.near ? 8 : 4, FACADE.METAL, STEEL);
      this.w.box(0, 0, y + h * 0.16, 0.4, 0.4, 0.4, FACADE.TRIM, NEON[0], FACADE.TRIM, true, 200);
    } else this.roofPlant(poly, y, { tank: true });
  }

  /** Three-bay stone portal several storeys tall, glazed behind metal mullions, around the street door. */
  private grandPortal(z: number, width: number, height: number): void {
    if (!this.near) return;
    const side = 1.6;
    for (const s of [-1, 1]) {
      this.w.box(s * (width / 2 + side / 2), z + 0.5, 0, side, 1.0, height + 1.2, FACADE.TRIM, this.trim);
      this.w.box(s * (width / 2 + side / 2), z + 0.35, height + 1.2, side * 0.7, 0.7, 2.6, FACADE.TRIM, this.trim);
      this.w.box(s * (width / 2 + side / 2), z + 0.25, height + 3.8, side * 0.4, 0.5, 1.6, FACADE.TRIM, this.trim);
    }
    this.w.box(0, z + 0.45, height, width, 0.9, 1.2, FACADE.TRIM, this.trim, FACADE.TRIM, true);
    this.w.wall([-width / 2, z + 0.44], [width / 2, z + 0.44], 4.4, height, FACADE.CURTAIN, 0, Math.round(width / 1.6), 1, 1 + height / 3, STEEL, 0.75, 0.9);
    for (let i = 1; i < 6; i++) this.w.box(-width / 2 + (width * i) / 6, z + 0.5, 4.4, 0.22, 0.3, height - 4.4, FACADE.METAL, STEEL);
    this.w.box(0, z + 1, 4.0, width + 0.4, 2, 0.4, FACADE.METAL, STEEL, FACADE.METAL, true);
  }

  /** The 1931 tower: five-storey base, stepped shoulders, a long shaft with recessed centres, and the mooring mast. */
  private empire(): void {
    const { width: w, depth: d, height: h } = this.spec;
    let y = this.groundFloor(rect(w, d), 6, FACADE.LOBBY, FACADE.PLAIN_RENDER), level = 1;
    this.grandPortal(d / 2, 11, 17);
    const total = Math.round((h * 0.72 - 6) / STOREY_HEIGHT);
    // [share of the storeys, width, depth]; the last steps are the 72nd, 81st and 85th floors.
    const steps: Array<[number, number, number]> = [[0.055, 1, 1], [0.19, 0.8, 0.84], [0.05, 0.7, 0.76], [0.06, 0.62, 0.7], [0.5, 0.56, 0.62], [0.1, 0.48, 0.52], [0.045, 0.4, 0.44]];
    for (const [share, kw, kd] of steps) {
      const n = Math.max(2, Math.round(total * share)), poly = rect(w * kw, d * kd), base = y;
      this.w.seed = (this.spec.seed + level) % 251;
      y = this.storeys(poly, y, n, FACADE.DECO, level, FACADE.PLAIN_RENDER);
      this.piers(poly, base, y + 1.4, 2, 0.9, 0.35, FACADE.TRIM, this.trim);
      // Shoulders flank the long shaft, leaving its middle bays set back between them.
      if (share === 0.5) for (const s of [-1, 1]) {
        const wing: Pt[] = rect(w * 0.13, d * 0.5).map(([px, pz]) => [px + s * w * 0.3, pz]), top = this.storeys(wing, base, Math.round(n * 0.8), FACADE.DECO, level, FACADE.PLAIN_RENDER);
        this.flatRoof(wing, top, 1.2, this.trim, FACADE.TRIM);
      }
      this.flatRoof(poly, y, 1.2, this.trim, FACADE.TRIM);
      this.stringCourse(poly, y - 0.25, 0.4, 0.55);
      level += n;
    }
    const sides = this.near ? 16 : 8, mast = h - y, r = d * 0.13;
    this.w.cylinder(0, 0, y, r * 1.5, r * 1.4, mast * 0.08, sides, FACADE.TRIM, this.trim);
    this.w.cylinder(0, 0, y + mast * 0.08, r, r * 0.86, mast * 0.34, sides, FACADE.CURTAIN, STEEL);
    for (const turn of [0, 1]) for (const s of [-1, 1]) {
      const at = s * r * 1.05;
      this.w.box(turn ? 0 : at, turn ? at : 0, y + mast * 0.06, turn ? 1.3 : r * 0.7, turn ? r * 0.7 : 1.3, mast * 0.3, FACADE.METAL, STEEL);
      this.w.box(turn ? 0 : at * 0.92, turn ? at * 0.92 : 0, y + mast * 0.36, turn ? 1 : r * 0.42, turn ? r * 0.42 : 1, mast * 0.06, FACADE.METAL, STEEL);
    }
    this.w.cylinder(0, 0, y + mast * 0.42, r * 0.95, r * 0.8, mast * 0.05, sides, FACADE.TRIM, [255, 236, 196], 0);
    this.w.cylinder(0, 0, y + mast * 0.47, r * 0.66, r * 0.3, mast * 0.08, sides, FACADE.METAL, STEEL);
    this.w.cylinder(0, 0, y + mast * 0.55, r * 0.28, r * 0.16, mast * 0.22, 8, FACADE.METAL, STEEL);
    this.w.cylinder(0, 0, y + mast * 0.77, r * 0.12, 0.08, mast * 0.23, 6, FACADE.METAL, STEEL);
  }

  /** Steel sunburst crown of stacked arches over a slim brick shaft. */
  private chrysler(): void {
    const { width: w, depth: d, height: h } = this.spec, STAINLESS: Rgb = [206, 218, 230];
    let y = this.groundFloor(rect(w, d), 6, FACADE.LOBBY, FACADE.PLAIN_RENDER), level = 1;
    this.grandPortal(d / 2, 8, 13);
    const total = Math.round((h * 0.7 - 6) / STOREY_HEIGHT);
    for (const [share, k] of [[0.2, 1], [0.12, 0.82], [0.68, 0.62]]) {
      const n = Math.max(2, Math.round(total * share)), poly = rect(w * k, d * k), base = y;
      this.w.seed = (this.spec.seed + level) % 251;
      y = this.storeys(poly, y, n, FACADE.DECO, level, FACADE.PLAIN_RENDER);
      this.piers(poly, base, y + 1, 2, 0.8, 0.3, FACADE.TRIM, this.trim);
      this.flatRoof(poly, y, 1.2, this.trim, FACADE.TRIM);
      this.stringCourse(poly, y - 0.3, 0.4, 0.6);
      level += n;
    }
    // Eagles at the corners of the 61st floor.
    const half = w * 0.31;
    if (this.near) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.w.cylinder(sx * (half + 0.9), sz * (half + 0.9), y - 2.6, 0.5, 1, 1.4, 8, FACADE.TRIM, STAINLESS);
      this.w.cylinder(sx * (half + 1.5), sz * (half + 1.5), y - 1.2, 0.9, 0.25, 0.9, 8, FACADE.TRIM, STAINLESS);
    }
    const crown = h * 0.17, tiers = 7, segments = this.near ? 14 : 8;
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers, r = half * (1 - t * 0.82), foot = y + crown * t * 0.8, rise = crown * (0.42 - t * 0.12), deep = r * 0.98;
      const arc = Array.from({ length: segments + 1 }, (_, s) => {
        const a = (s / segments) * Math.PI;
        return [Math.cos(a) * r, foot + Math.pow(Math.sin(a), 0.72) * rise] as Pt;
      });
      for (const turn of [0, 1, 2, 3]) {
        const c = [1, 0, -1, 0][turn], s = [0, 1, 0, -1][turn];
        const at = (u: number, v: number, z: number): [number, number, number] => [u * c + z * s, v, -u * s + z * c];
        this.w.face([...arc].map(([u, v]) => at(u, v, deep)), arc.map(([u, v]) => [u / 4, (v - foot) / 4] as Pt), FACADE.TRIM, STAINLESS, 1);
        for (let k = 0; k < segments; k++) this.w.face([at(arc[k][0], arc[k][1], deep), at(arc[k][0], arc[k][1], 0), at(arc[k + 1][0], arc[k + 1][1], 0), at(arc[k + 1][0], arc[k + 1][1], deep)], [[0, 0], [1, 0], [1, 0.4], [0, 0.4]], FACADE.TRIM, STAINLESS, 0.8);
        // Triangular windows fan round each arch and glow after dark.
        const lights = this.near ? 7 : 0;
        for (let k = 1; k <= lights; k++) {
          const a = (k / (lights + 1)) * Math.PI, e = 0.13, ring = (b: number, f: number) => at(Math.cos(b) * r * f, foot + Math.pow(Math.sin(b), 0.72) * rise * f, deep + 0.06);
          this.w.face([ring(a - e, 0.7), ring(a, 0.95), ring(a + e, 0.7)], [[0.4, 0.3], [0.5, 0.7], [0.6, 0.3]], FACADE.CURTAIN, [255, 244, 214], 1, 160);
        }
      }
    }
    const tip = y + crown * 0.98;
    this.w.cylinder(0, 0, tip, half * 0.2, 0.1, h - tip, 8, FACADE.TRIM, STAINLESS);
  }

  private glass(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const r = this.rand();
    const layer = r < 0.45 ? FACADE.CURTAIN : r < 0.8 ? FACADE.FIN : FACADE.RIBBON;
    const shape = this.rand();
    const slim = 0.86;
    const outline: Pt[] =
      this.blank ? rect(w, d) : shape < 0.35 ? rect(w * slim, d * slim) : shape < 0.7 ? chamfered(w * slim, d * slim, Math.min(w, d) * 0.16) : ellipse(w * 0.92, d * 0.92, 20);
    const floors = Math.max(3, Math.round((h - 7) / STOREY_HEIGHT));
    let y = 0;
    let level = 1;
    if (floors > 12 && !this.blank) {
      const podium = rect(w, d);
      y = this.groundFloor(podium, 6, FACADE.LOBBY, FACADE.PLAIN_RENDER);
      const p = 1 + Math.floor(this.rand() * 3);
      y = this.storeys(podium, y, p, FACADE.RIBBON, 1, FACADE.PLAIN_RENDER);
      this.stringCourse(podium, y - 0.1, 0.25, 0.4, STEEL);
      this.flatRoof(podium, y, 1.1, STEEL, FACADE.METAL);
      level += p;
    } else y = this.groundFloor(outline, 6, FACADE.LOBBY, FACADE.PLAIN_RENDER);
    const count = Math.max(2, floors - level + 1);
    const split = count > 24 && this.rand() < 0.5 ? Math.round(count * 0.68) : count;
    const bodyBase = y;
    y = this.storeys(outline, y, split, layer, level, FACADE.PLAIN_RENDER);
    let top = outline;
    if (split < count) {
      this.flatRoof(outline, y, 1.2, STEEL, FACADE.METAL);
      top = offsetFootprint(outline, () => -Math.min(w, d) * 0.12);
      y = this.storeys(top, y, count - split, layer, level + split, FACADE.PLAIN_RENDER);
    } else if (this.near && layer === FACADE.CURTAIN && outline.length <= 8) this.piers(outline, bodyBase, y + 2.5, 3, 0.28, 0.22, FACADE.METAL, STEEL);
    // Recessed plant level behind a louvred screen, then a crisp crown.
    const plant = offsetFootprint(top, () => -0.6);
    for (let e = 0; e < plant.length; e++) {
      const a = plant[e], b = plant[(e + 1) % plant.length];
      this.w.wall(a, b, y, y + 3.2, FACADE.SHUTTER, 0, edgeLength(a, b) / 4, 0, 0.9, STEEL, 0.7, 0.8);
    }
    this.moulding(top, [[-0.6, y + 3.2], [0.05, y + 3.2], [0.05, y + 4.3], [-0.5, y + 4.3]], FACADE.METAL, STEEL);
    this.cap(top, y + 3.9, FACADE.ROOF, ROOF_LIGHT);
    this.roofPlant(top, y + 3.9, { mast: h > 120 });
  }

  private modern(): void {
    const { width: w, depth: d, height: h, shop } = this.spec;
    const r = this.rand();
    const layer = r < 0.4 ? FACADE.CONCRETE_GRID : r < 0.75 ? FACADE.RIBBON : FACADE.CURTAIN;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, 4.8, shop === false ? FACADE.LOBBY : FACADE.SHOPFRONT, FACADE.PLAIN_RENDER);
    const floors = Math.max(1, Math.round((h - 4.8) / STOREY_HEIGHT));
    const base = y;
    y = this.storeys(poly, y, floors, layer, 1, FACADE.PLAIN_RENDER);
    if (layer === FACADE.CONCRETE_GRID) this.piers(poly, base, y + 1, 1, 0.45, 0.35, FACADE.PLAIN_RENDER, this.tint);
    if (this.near && layer !== FACADE.CURTAIN) for (let f = 1; f <= floors; f++) this.moulding(poly, [[0, base + f * STOREY_HEIGHT - 0.32], [0.3, base + f * STOREY_HEIGHT - 0.3], [0.3, base + f * STOREY_HEIGHT - 0.06], [0, base + f * STOREY_HEIGHT - 0.04]], FACADE.TRIM, this.trim);
    this.flatRoof(poly, y, 1.1, this.trim);
    this.roofPlant(poly, y, { mast: h > 70 });
  }

  private residential(): void {
    const { width: w, depth: d, height: h, shop } = this.spec;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, 4.4, shop === false ? FACADE.LOBBY : FACADE.SHOPFRONT, FACADE.PLAIN_RENDER);
    const floors = Math.max(2, Math.round((h - 4.4) / STOREY_HEIGHT));
    const base = y;
    const layer = this.rand() < 0.5 ? FACADE.BRICK_WIDE : FACADE.RIBBON;
    y = this.storeys(poly, y, floors, layer, 1, FACADE.PLAIN_RENDER);
    const bays = Math.max(1, Math.round(w / BAY_WIDTH)), step = w / bays;
    const first = Math.floor(this.rand() * 2), glass = this.rand() < 0.5;
    for (let f = 1; f < Math.min(floors, 26); f++) for (let b = first; b < bays; b += 2) this.balcony(-w / 2 + step * (b + 0.5), d / 2, base + f * STOREY_HEIGHT + 0.2, step * 0.94, 1.5, glass);
    this.flatRoof(poly, y, 1.1, this.trim);
    this.roofPlant(poly, y, {});
  }

  private haussmann(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, 4.6, this.rand() < 0.75 ? FACADE.SHOPFRONT : FACADE.STONE_ARCH, FACADE.PLAIN_RENDER);
    this.stringCourse(poly, y, 0.3, 0.45);
    const floors = THREE.MathUtils.clamp(Math.round((h - 8) / STOREY_HEIGHT), 3, 7);
    const base = y;
    y = this.storeys(poly, y, floors, FACADE.HAUSSMANN, 1, FACADE.PLAIN_RENDER);
    // The continuous running balconies on the noble and top floors.
    for (const f of [1, floors - 1]) this.balcony(0, d / 2, base + f * STOREY_HEIGHT + 0.18, w - 0.3, 0.75, false);
    this.piers(poly, base, y, 4, 0.55, 0.12, FACADE.TRIM, this.trim);
    this.cornice(poly, y + 0.35, 0.85);
    this.mansard(poly, y + 0.35, ZINC);
  }

  private mansard(poly: Pt[], y: number, tint: Rgb): void {
    const n = poly.length;
    const lower = 3.1, upper = 1.3;
    const at = (inset: number) => offsetFootprint(poly, (e) => (this.isBlank(e, n) ? 0 : -inset));
    const rings = [at(0.15), at(1.25), at(3.4)];
    const ys = [y, y + lower, y + lower + upper];
    for (let k = 0; k < 2; k++) {
      for (let e = 0; e < n; e++) {
        const f = (e + 1) % n;
        const a = rings[k][e], b = rings[k][f], c = rings[k + 1][f], g = rings[k + 1][e];
        const u = edgeLength(a, b) / 4;
        this.w.face([[a[0], ys[k], a[1]], [b[0], ys[k], b[1]], [c[0], ys[k + 1], c[1]], [g[0], ys[k + 1], g[1]]], [[0, 0], [u, 0], [u, 0.85], [0, 0.85]], this.isBlank(e, n) ? FACADE.PLAIN_RENDER : FACADE.SLATE, tint);
      }
    }
    this.cap(rings[2], ys[2], FACADE.SLATE, tint);
    const w = poly[1][0] - poly[0][0], d = poly[0][1] - poly[3][1];
    const bays = Math.max(1, Math.round(w / BAY_WIDTH)), step = w / bays;
    if (this.near) {
      for (let b = 0; b < bays; b++) {
        const cx = poly[0][0] + step * (b + 0.5);
        for (const side of this.blank & 2 ? [1] : [1, -1]) {
          const zf = side * (d / 2 - 0.2), zb = side * (d / 2 - 1.3), hw = 0.72, y0 = y + 0.25, y1 = y + 2.45;
          const l: Pt = [cx - side * hw, zf], r: Pt = [cx + side * hw, zf];
          this.w.wall(l, r, y0, y1, FACADE.HAUSSMANN, 40 + b + 0.27, 40 + b + 0.73, 0.06, 0.92, this.trim);
          this.w.wall(r, [r[0], zb], y0, y1, FACADE.SLATE, 0, 0.3, 0, 0.5, tint);
          this.w.wall([l[0], zb], l, y0, y1, FACADE.SLATE, 0, 0.3, 0, 0.5, tint);
          this.w.box(cx, (zf + zb) / 2 + side * 0.08, y1, hw * 2 + 0.25, 1.35, 0.16, FACADE.TRIM, this.trim);
        }
      }
    }
    for (const side of [-1, 1]) this.chimney(side * (w / 2 - 0.9), 0, ys[1], 3.1);
  }

  private georgian(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d);
    const render = this.rand() < 0.3;
    let y = this.groundFloor(poly, 4.2, this.spec.shop ? FACADE.SHOPFRONT : FACADE.STONE_ARCH, FACADE.PLAIN_BRICK, render ? this.trim : this.tint);
    this.stringCourse(poly, y, 0.18, 0.35, STONE);
    const floors = THREE.MathUtils.clamp(Math.round((h - 6) / STOREY_HEIGHT), 2, 8);
    y = this.storeys(poly, y, floors, FACADE.SASH, 1, FACADE.PLAIN_BRICK);
    this.cornice(poly, y + 0.2, 0.55, STONE);
    if (floors > 5) {
      this.flatRoof(poly, y, 1.0, STONE);
      this.roofPlant(poly, y, {});
    } else {
      this.hipRoof(rect(w - 0.8, d - 0.8), y + 0.25, Math.min(3.4, d * 0.24), 0, FACADE.SLATE, SLATE);
      this.flatRoofParapetOnly(poly, y, 0.85);
    }
    for (const side of [-1, 1]) this.chimney(side * (w / 2 - 0.85), -d * 0.12, y, 4.4);
  }

  private flatRoofParapetOnly(poly: Pt[], y: number, height: number): void {
    const n = poly.length;
    const inner = offsetFootprint(poly, () => -0.3);
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n, u = edgeLength(poly[e], poly[f]) / 4, t = y + height;
      this.w.wall(poly[e], poly[f], y, t, FACADE.PLAIN_BRICK, 0, u, 0, height / 4, this.tint);
      this.w.wall(inner[f], inner[e], y, t, FACADE.PLAIN_BRICK, 0, u, 0, height / 4, this.tint, 0.5, 0.8);
      this.w.face([[poly[e][0], t, poly[e][1]], [poly[f][0], t, poly[f][1]], [inner[f][0], t, inner[f][1]], [inner[e][0], t, inner[e][1]]], [[0, 0], [u, 0], [u, 0.08], [0, 0.08]], FACADE.TRIM, STONE);
    }
  }

  private mediterranean(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, 4.2, this.rand() < 0.5 ? FACADE.STONE_ARCH : FACADE.SHOPFRONT, FACADE.PLAIN_RENDER);
    const floors = THREE.MathUtils.clamp(Math.round((h - 5) / STOREY_HEIGHT), 1, 8);
    const base = y;
    y = this.storeys(poly, y, floors, FACADE.STUCCO, 1, FACADE.PLAIN_RENDER);
    this.stringCourse(poly, base, 0.14, 0.28);
    const bays = Math.max(1, Math.round(w / BAY_WIDTH)), step = w / bays;
    for (let f = 1; f < floors; f++) for (let b = 0; b < bays; b++) if (this.rand() < 0.3) this.balcony(-w / 2 + step * (b + 0.5), d / 2, base + f * STOREY_HEIGHT + 0.3, step * 0.8, 0.95, false);
    this.cornice(poly, y + 0.1, 0.45);
    this.hipRoof(poly, y + 0.12, Math.min(3.2, Math.min(w, d) * 0.22), 0.6, FACADE.CLAY_TILE, CLAY);
    if (this.rand() < 0.7) this.chimney(w * 0.2, 0, y + 1, 2.4);
  }

  private nordic(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, 4.0, this.rand() < 0.6 ? FACADE.SHOPFRONT : FACADE.STONE_ARCH, FACADE.PLAIN_RENDER);
    const floors = THREE.MathUtils.clamp(Math.round((h - 8) / STOREY_HEIGHT), 2, 6);
    y = this.storeys(poly, y, floors, this.rand() < 0.5 ? FACADE.SASH : FACADE.STUCCO, 1, FACADE.PLAIN_RENDER);
    this.stringCourse(poly, y - 0.2, 0.2, 0.3, WHITE);
    const street = w < d * 1.1;
    this.gableRoof(poly, y, (street ? w : d) * 0.55, 0.25, this.rand() < 0.5 ? FACADE.CLAY_TILE : FACADE.SLATE, this.rand() < 0.5 ? CLAY : SLATE, street, FACADE.PLAIN_RENDER);
    this.chimney(w * 0.22, -d * 0.1, y + 1, (street ? w : d) * 0.5);
  }

  private tokyo(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d);
    let y = this.groundFloor(poly, 4.2, FACADE.SHOPFRONT, FACADE.PLAIN_RENDER);
    const floors = Math.max(2, Math.round((h - 4.2) / STOREY_HEIGHT));
    const base = y;
    const r = this.rand();
    y = this.storeys(poly, y, floors, r < 0.6 ? FACADE.TILE_PANEL : r < 0.8 ? FACADE.RIBBON : FACADE.CURTAIN, 1, FACADE.PLAIN_RENDER);
    // Projecting vertical signs stacked up the corner of the building.
    if (this.rand() < 0.65) {
      const side = this.rand() < 0.5 ? -1 : 1, signs = Math.min(floors, 2 + Math.floor(this.rand() * 4));
      for (let i = 0; i < signs; i++) {
        const sy = base + 0.4 + i * STOREY_HEIGHT, uw = STREET.size / STREET.uprights;
        const cx = side * (w / 2 - 0.6), sh = STOREY_HEIGHT - 0.25;
        const cell = [((this.w.signAt + i) % STREET.uprights) * uw, STREET.uprightTop, uw, STREET.uprightHeight] as const;
        this.w.sign([cx + 0.11, d / 2 + 1.3], [cx + 0.11, d / 2 + 0.55], sy, sy + sh, cell);
        this.w.sign([cx - 0.11, d / 2 + 0.55], [cx - 0.11, d / 2 + 1.3], sy, sy + sh, cell);
        this.w.box(cx, d / 2 + 0.28, sy + sh * 0.8, 0.08, 0.56, 0.08, FACADE.METAL, IRON);
        this.w.box(cx, d / 2 + 0.28, sy + sh * 0.2, 0.08, 0.56, 0.08, FACADE.METAL, IRON);
        this.w.wall([cx - 0.11, d / 2 + 1.3], [cx + 0.11, d / 2 + 1.3], sy, sy + sh, FACADE.METAL, 0, 0.1, 0, 1, STEEL);
      }
    }
    this.flatRoof(poly, y, 1.2, this.trim);
    this.roofPlant(poly, y, { mast: h > 60 });
    if (h > 18 && this.rand() < 0.3) {
      // Rooftop billboard on a steel frame.
      const bw = w * 0.85, by = y + 1.8, roof = STREET.uprightTop + STREET.uprightHeight, bh = Math.min(7, (bw * (STREET.size - roof)) / 512);
      const half = (bh * 256) / (STREET.size - roof);
      this.w.sign([-half, d / 2 - 0.4], [half, d / 2 - 0.4], by, by + bh, [(this.w.signAt % 4) * 512, roof, 512, STREET.size - roof]);
      this.w.wall([half, d / 2 - 0.7], [-half, d / 2 - 0.7], by, by + bh, FACADE.METAL, 0, bw / 4, 0, bh / 4, STEEL);
      for (const s of [-0.4, 0, 0.4]) this.w.box(half * 2 * s, d / 2 - 0.6, y, 0.2, 0.2, 1.9, FACADE.METAL, IRON);
    }
  }

  private warehouse(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d);
    const brick = this.rand() < 0.6;
    const foundation = this.spec.foundation ?? 0;
    if (foundation > 0) for (let e = 0; e < 4; e++) this.w.wall(poly[e], poly[(e + 1) % 4], -foundation, 0, FACADE.PLAIN_RENDER, 0, edgeLength(poly[e], poly[(e + 1) % 4]) / 4, 0, foundation / 4, STONE, 0.6, 0.6);
    const floors = Math.max(1, Math.round((h - 4.4) / STOREY_HEIGHT));
    const bays = Math.max(1, Math.round(w / 4));
    this.w.wall(poly[0], poly[1], 0, 4.4, FACADE.SHUTTER, 0, bays, 0, 1, STEEL, 0.6, 1);
    for (let e = 1; e < 4; e++) this.w.wall(poly[e], poly[(e + 1) % 4], 0, 4.4, brick ? FACADE.PLAIN_BRICK : FACADE.METAL, 0, edgeLength(poly[e], poly[(e + 1) % 4]) / 4, 0, 1.1, this.tint, 0.6, 1);
    const y = this.storeys(poly, 4.4, floors, brick ? FACADE.BRICK_WIDE : FACADE.RIBBON, 1, brick ? FACADE.PLAIN_BRICK : FACADE.METAL);
    this.piers(poly, 0, y + 0.5, 2, 0.5, 0.18, brick ? FACADE.PLAIN_BRICK : FACADE.METAL, this.tint);
    // Saw-tooth north-light roof.
    const teeth = Math.max(2, Math.round(w / 7)), step = w / teeth, rise = 2.4;
    for (let i = 0; i < teeth; i++) {
      const x0 = -w / 2 + i * step, x1 = x0 + step;
      this.w.wall([x0, -d / 2], [x0, d / 2], y, y + rise, FACADE.CURTAIN, 0, Math.round(d / 3.2), 0.24, 1, STEEL);
      this.w.face([[x0, y + rise, d / 2], [x1, y, d / 2], [x1, y, -d / 2], [x0, y + rise, -d / 2]], [[0, 0], [step / 4, 0], [step / 4, d / 4], [0, d / 4]], FACADE.METAL, STEEL);
      this.w.face([[x0, y, d / 2], [x1, y, d / 2], [x0, y + rise, d / 2]], [[0, 0], [step / 4, 0], [0, rise / 4]], FACADE.METAL, this.tint);
      this.w.face([[x1, y, -d / 2], [x0, y, -d / 2], [x0, y + rise, -d / 2]], [[0, 0], [step / 4, 0], [step / 4, rise / 4]], FACADE.METAL, this.tint);
    }
  }

  private house(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const floors = h > 7.5 ? 2 : 1;
    const layer = this.rand() < 0.45 ? FACADE.BRICK_SINGLE : FACADE.STUCCO;
    const plain = layer === FACADE.BRICK_SINGLE ? FACADE.PLAIN_BRICK : FACADE.PLAIN_RENDER;
    const poly = rect(w, d);
    const foundation = Math.max(0.3, this.spec.foundation ?? 0);
    for (let e = 0; e < 4; e++) this.w.wall(poly[e], poly[(e + 1) % 4], -foundation, 0.35, FACADE.TRIM, 0, edgeLength(poly[e], poly[(e + 1) % 4]) / 4, 0, 0.3, STONE, 0.6, 0.8);
    const base = 0.35, height = 3.1;
    const y = this.storeys(poly, base, floors, layer, 0, plain, this.tint, height);
    const street = this.rand() < 0.45;
    const roofTint = this.rand() < 0.5 ? SLATE : CLAY, roofLayer = roofTint === SLATE ? FACADE.SLATE : FACADE.CLAY_TILE;
    if (this.rand() < 0.7) this.gableRoof(poly, y, (street ? w : d) * 0.36, 0.5, roofLayer, roofTint, street, plain);
    else this.hipRoof(poly, y, Math.min(w, d) * 0.32, 0.55, roofLayer, roofTint);
    this.chimney(w * 0.28, -d * 0.1, y, Math.min(w, d) * 0.42);
    // Front door with a porch canopy on posts.
    const px = (this.rand() - 0.5) * w * 0.3;
    this.entrance = [px, d / 2];
    this.w.wall([px - 0.7, d / 2 + 0.06], [px + 0.7, d / 2 + 0.06], base, base + 2.35, FACADE.ENTRANCE, 0, 1, 0, 0.72, WHITE, 0.7, 0.9);
    this.w.box(px, d / 2 + 0.9, 0, 2.6, 1.8, 0.33, FACADE.TRIM, STONE);
    this.w.box(px, d / 2 + 0.9, 2.95, 2.8, 2.0, 0.16, FACADE.TRIM, WHITE, roofLayer, true);
    if (!this.near) return;
    for (const s of [-1, 1]) this.w.box(px + s * 1.2, d / 2 + 1.7, 0.33, 0.14, 0.14, 2.62, FACADE.TRIM, WHITE);
    if (w > 11) {
      const side = px > 0 ? -1 : 1;
      this.w.box(side * (w / 2 - 1.9), d / 2 + 1.2, -0.1, 3.4, 2.4, 2.75, plain, this.tint, FACADE.ROOF);
      this.w.wall([side * (w / 2 - 1.9) - 1.35, d / 2 + 2.43], [side * (w / 2 - 1.9) + 1.35, d / 2 + 2.43], 0, 2.25, FACADE.SHUTTER, 0.06, 0.94, 0, 0.9, WHITE);
    }
  }

  /** Framed window on side 0 front, 1 right, 2 back or 3 left, `along` metres from its middle. */
  private casement(side: number, along: number, y: number, wide: number, tall: number, frame: Rgb, inset = 0): void {
    const { width: w, depth: d } = this.spec;
    const facing = side % 2 === 0, out = (facing ? d : w) / 2 - inset, sign = side < 2 ? 1 : -1;
    const at = (t: number, z: number): Pt => (facing ? [sign * t, sign * z] : [sign * z, -sign * t]);
    this.w.wall(at(along - wide / 2, out + 0.03), at(along + wide / 2, out + 0.03), y, y + tall, FACADE.SASH, 0.32, 0.68, 0.22, 0.8, WHITE, 0.75, 1);
    if (!this.near) return;
    const strip = (t: number, y0: number, sw: number, sh: number, deep: number) => {
      const [cx, cz] = at(t, out + deep / 2);
      this.w.box(cx, cz, y0, facing ? sw : deep, facing ? deep : sw, sh, FACADE.TRIM, frame);
    };
    strip(along, y - 0.1, wide + 0.34, 0.1, 0.16);
    strip(along, y + tall, wide + 0.3, 0.14, 0.1);
    for (const s of [-1, 1]) strip(along + s * (wide / 2 + 0.06), y, 0.12, tall, 0.08);
  }

  /** Plank door in a timber frame, standing a hand's breadth proud of the wall. */
  private plankDoor(x: number, y: number, wide: number, tall: number, tint: Rgb): void {
    const z = this.spec.depth / 2;
    this.entrance = [x, z];
    this.w.box(x, z + 0.04, y, wide + 0.3, 0.12, tall + 0.16, FACADE.TRIM, TIMBER);
    this.w.wall([x - wide / 2, z + 0.11], [x + wide / 2, z + 0.11], y, y + tall, FACADE.METAL, 0, wide / 4, 0, tall / 4, tint, 0.7, 0.95);
    if (!this.near) return;
    for (const v of [0.18, 0.78]) this.w.box(x, z + 0.13, y + tall * v, wide * 0.96, 0.05, 0.13, FACADE.TRIM, IRON);
    this.w.box(x + wide * 0.36, z + 0.16, y + tall * 0.46, 0.05, 0.08, 0.2, FACADE.METAL, IRON);
  }

  private plinth(poly: Pt[], top: number, tint = STONE): void {
    const deep = Math.max(0.4, this.spec.foundation ?? 0);
    const wide = offsetFootprint(poly, () => 0.12);
    for (let e = 0; e < 4; e++) this.w.wall(wide[e], wide[(e + 1) % 4], -deep, top, FACADE.STONE_ARCH, 0, edgeLength(poly[e], poly[(e + 1) % 4]) / 4, 0, 0.04, tint, 0.55, 0.85);
    this.cap(wide, top, FACADE.TRIM, tint, 0.9);
  }

  /** Weatherboarded walls with corner posts. */
  private boarded(poly: Pt[], y0: number, y1: number, tint: Rgb, post: Rgb): void {
    for (let e = 0; e < 4; e++) {
      const a = poly[e], b = poly[(e + 1) % 4];
      // The shutter tile's middle strip reads as horizontal boards; its frame is kept out of the walls.
      this.w.wall(a, b, y0, y1, FACADE.SHUTTER, 0.1, 0.9, 0.05, 0.05 + (y1 - y0) * 0.22, tint, 0.65, 1);
      if (this.near) this.w.box(a[0], a[1], y0, 0.24, 0.24, y1 - y0, FACADE.TRIM, post);
    }
  }

  private cabin(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d), base = 0.45, y = Math.max(base + 2.7, h * 0.52), dark: Rgb = [TIMBER[0] * 0.7, TIMBER[1] * 0.7, TIMBER[2] * 0.7];
    this.plinth(poly, base);
    this.boarded(poly, base, y, this.tint, dark);
    const street = this.rand() < 0.5;
    this.gableRoof(poly, y, (street ? w : d) * 0.42, 0.8, FACADE.SLATE, this.rand() < 0.5 ? SLATE : TIMBER, street, FACADE.SHUTTER);
    this.chimney(-w * 0.3, -d * 0.12, y, Math.min(w, d) * 0.5);
    this.plankDoor(0, base, 1.05, 2.1, dark);
    for (const side of [0, 1, 2, 3]) {
      const span = side % 2 === 0 ? w : d;
      for (const s of side === 0 || span > 7 ? [-1, 1] : [0]) this.casement(side, s * span * 0.29, base + 0.95, 1.15, 1.25, WHITE);
    }
    // Porch deck, posts and a lean-to roof across the front.
    const deep = 2.1, z = d / 2 + deep / 2;
    this.w.box(0, z, -0.5, w * 0.86, deep, base + 0.42, FACADE.SHUTTER, TIMBER);
    this.w.face([[-w * 0.47, y - 0.5, d / 2 + deep + 0.3], [w * 0.47, y - 0.5, d / 2 + deep + 0.3], [w * 0.47, y + 0.05, d / 2], [-w * 0.47, y + 0.05, d / 2]], [[0, 0], [w / 4, 0], [w / 4, 0.6], [0, 0.6]], FACADE.SLATE, SLATE);
    this.w.face([[-w * 0.47, y - 0.02, d / 2], [w * 0.47, y - 0.02, d / 2], [w * 0.47, y - 0.58, d / 2 + deep + 0.3], [-w * 0.47, y - 0.58, d / 2 + deep + 0.3]], [[0, 0], [w / 4, 0], [w / 4, 0.6], [0, 0.6]], FACADE.SHUTTER, TIMBER, 0.55);
    for (const s of [-1, -0.42, 0.42, 1]) this.w.box(s * w * 0.4, d / 2 + deep - 0.15, base - 0.05, 0.16, 0.16, y - 0.5 - base, FACADE.TRIM, dark);
    if (this.near) for (const s of [-1, 1]) for (const rail of [0.45, 0.95]) this.w.box(s * w * 0.285, d / 2 + deep - 0.15, base + rail, w * 0.23, 0.07, 0.07, FACADE.TRIM, dark);
  }

  /** Thick battered mud-brick walls, roof beams poking through and a pole-and-reed shade. */
  private adobe(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const block = (cx: number, cz: number, bw: number, bd: number, y0: number, y1: number) => {
      const lean = Math.min(0.32, (y1 - y0) * 0.07);
      const at = (k: number): Pt[] => rect(bw - k * 2, bd - k * 2).map(([x, z]) => [x + cx, z + cz]);
      const low = at(0), high = at(lean), inner = at(lean + 0.4);
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) % 4, u = edgeLength(low[e], low[f]) / 4, v = (y1 - y0) / 4;
        this.w.face([[low[e][0], y0, low[e][1]], [low[f][0], y0, low[f][1]], [high[f][0], y1, high[f][1]], [high[e][0], y1, high[e][1]]], [[0, 0], [u, 0], [u, v], [0, v]], FACADE.PLAIN_RENDER, this.tint, [0.6, 0.6, 1, 1]);
        this.w.face([[high[e][0], y1, high[e][1]], [high[f][0], y1, high[f][1]], [inner[f][0], y1 + 0.06, inner[f][1]], [inner[e][0], y1 + 0.06, inner[e][1]]], [[0, 0], [u, 0], [u, 0.1], [0, 0.1]], FACADE.PLAIN_RENDER, this.tint);
        if (this.near) this.w.wall(inner[f], inner[e], y1 - 0.4, y1 + 0.06, FACADE.PLAIN_RENDER, 0, u, 0, 0.1, this.tint, 0.6, 0.9);
      }
      this.cap(inner, this.near ? y1 - 0.4 : y1 + 0.06, FACADE.PLAIN_RENDER, this.tint, 0.85);
    };
    const wall = Math.min(h * 0.72, 3.9), side = this.rand() < 0.5 ? -1 : 1;
    block(0, 0, w, d, -Math.max(0.5, this.spec.foundation ?? 0), wall);
    block(side * w * 0.2, -d * 0.18, w * 0.52, d * 0.56, wall - 0.4, Math.max(wall + 1.6, h));
    this.plankDoor(-side * w * 0.12, 0.05, 1.05, 2.05, TIMBER);
    this.casement(0, side * w * 0.27, 1.25, 0.75, 0.8, TIMBER, 0.1);
    for (const s of [1, 3]) this.casement(s, -d * 0.12, 1.35, 0.7, 0.75, TIMBER, 0.1);
    if (!this.near) return;
    const beams = Math.floor(w / 1.1);
    for (let i = 0; i < beams; i++) this.w.box((i - (beams - 1) / 2) * 1.1, d / 2 - 0.05, wall - 0.75, 0.17, 0.75, 0.17, FACADE.TRIM, TIMBER);
    const px = -side * w * 0.12, reach = 2.3;
    for (const s of [-1, 1]) this.w.box(px + s * 1.7, d / 2 + reach, -0.4, 0.13, 0.13, 2.9, FACADE.TRIM, TIMBER);
    this.w.box(px, d / 2 + reach / 2, 2.48, 3.9, reach + 0.5, 0.12, FACADE.SHUTTER, [196, 170, 120], FACADE.SHUTTER, true);
  }

  private barn(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w, d), base = 0.4, y = h * 0.52;
    this.plinth(poly, base);
    this.boarded(poly, base, y, this.tint, WHITE);
    this.gableRoof(poly, y, h * 0.44, 0.6, FACADE.METAL, STEEL, true, FACADE.SHUTTER);
    // Sliding doors with braces, and a hay loft hatch above them.
    const wide = Math.min(4.4, w * 0.34), tall = Math.min(3.8, y - base - 0.3), z = d / 2;
    this.entrance = [0, z];
    const braced = (x: number, y0: number, bw: number, bh: number) => {
      this.w.wall([x - bw / 2, z + 0.08], [x + bw / 2, z + 0.08], y0, y0 + bh, FACADE.METAL, 0, bw / 4, 0, bh / 4, this.tint, 0.6, 0.85);
      if (!this.near) return;
      for (const s of [-1, 1]) this.w.box(x + s * (bw / 2 - 0.09), z + 0.11, y0, 0.18, 0.1, bh, FACADE.TRIM, WHITE);
      for (const v of [0, 0.5, 1]) this.w.box(x, z + 0.11, y0 + v * (bh - 0.18), bw, 0.1, 0.18, FACADE.TRIM, WHITE);
      for (const s of [-1, 1]) {
        const a = x - s * (bw / 2 - 0.15), b = x + s * (bw / 2 - 0.15), t = 0.09;
        const strip = [[a, y0 + 0.12 - t, z + 0.14], [b, y0 + bh * 0.5 - t, z + 0.14], [b, y0 + bh * 0.5 + t, z + 0.14], [a, y0 + 0.12 + t, z + 0.14]] as [number, number, number][];
        this.w.face(s > 0 ? strip : strip.reverse(), [[0, 0], [1, 0], [1, 0.05], [0, 0.05]], FACADE.TRIM, WHITE);
      }
    };
    for (const s of [-1, 1]) braced(s * wide * 0.25, base, wide / 2 - 0.03, tall);
    braced(0, y + 0.35, 1.7, 1.7);
    this.w.box(0, z + 0.12, base + tall, wide * 1.5, 0.1, 0.14, FACADE.METAL, IRON);
    for (const s of [1, 3]) for (const t of [-0.3, 0, 0.3]) this.casement(s, t * d, base + 1.2, 0.95, 1.0, WHITE);
    this.w.cylinder(0, 0, y + h * 0.42, 0.55, 0.55, 0.9, 10, FACADE.METAL, STEEL, 0.4);
  }

  /** Stilted timber house under a deep thatched roof. */
  private hut(): void {
    const { width: w, depth: d, height: h } = this.spec;
    const poly = rect(w * 0.82, d * 0.82), base = 0.7, y = base + 2.35, straw: Rgb = [186, 160, 112];
    const deck = rect(w * 1.04, d * 1.04);
    this.cap(deck, base, FACADE.SHUTTER, TIMBER, 0.9);
    for (let e = 0; e < 4; e++) this.w.wall(deck[e], deck[(e + 1) % 4], base - 0.22, base, FACADE.TRIM, 0, 2, 0, 0.05, TIMBER, 0.7, 0.9);
    const deep = Math.max(0.6, this.spec.foundation ?? 0);
    for (const [x, z] of deck) for (const k of [0.94, 0.3]) this.w.box(x * k, z * 0.94, -deep, 0.2, 0.2, deep + base - 0.1, FACADE.TRIM, TIMBER);
    this.boarded(poly, base, y, this.tint, TIMBER);
    for (const [x, z] of deck) this.w.box(x * 0.95, z * 0.95, base, 0.15, 0.15, y - base + 0.1, FACADE.TRIM, TIMBER);
    this.hipRoof(rect(w, d), y, Math.max(2.4, h - y), 0.9, FACADE.SLATE, straw);
    const z = (d * 0.82) / 2;
    this.entrance = [0, z];
    this.w.wall([-0.55, z + 0.05], [0.55, z + 0.05], base, base + 2, FACADE.METAL, 0, 0.3, 0, 0.5, TIMBER, 0.6, 0.8);
    for (const s of [-1, 1]) this.w.wall([s * w * 0.25 - 0.5, z + 0.05], [s * w * 0.25 + 0.5, z + 0.05], base + 0.9, base + 1.8, FACADE.SASH, 0.32, 0.68, 0.22, 0.8, WHITE, 0.7, 0.9);
    for (let i = 0; i < 3; i++) this.w.box(0, d * 0.52 + 0.18 + i * 0.34, -deep, 1.6, 0.36, deep + base - 0.2 * (i + 1), FACADE.TRIM, TIMBER);
  }
}

const scratchWriter = new MeshWriter();

/** Where a building's own street door stands, in the frame of its parent; null when its ground floor has none. */
export function streetEntrance(spec: BuildingSpec): { x: number; z: number } | null {
  scratchWriter.reset();
  const builder = new Builder(scratchWriter, spec, false);
  builder.build();
  if (!builder.entrance) return null;
  const [x, z] = builder.entrance, cos = Math.cos(spec.rotation), sin = Math.sin(spec.rotation);
  return { x: spec.x + x * cos + z * sin, z: spec.z - x * sin + z * cos };
}

/** Batches any set of buildings into one geometry. */
/** The indices and sign vertices one building takes up in its block. */
interface Span { from: number; to: number; signsFrom: number; signsTo: number }

export function buildBuildingsGeometry(specs: ReadonlyArray<BuildingSpec>, near: boolean, skip?: ReadonlySet<BuildingSpec>): THREE.BufferGeometry | null {
  scratchWriter.reset();
  const first = specs.length ? Math.abs(Math.round(specs[0].x * 7 + specs[0].z * 13)) : 0;
  const spans = new Map<BuildingSpec, Span>();
  specs.forEach((spec, i) => {
    if (skip?.has(spec)) return;
    scratchWriter.signAt = first + i * 3;
    const [from, signsFrom] = scratchWriter.written;
    new Builder(scratchWriter, spec, near).build();
    const [to, signsTo] = scratchWriter.written;
    spans.set(spec, { from, to, signsFrom, signsTo });
  });
  if (scratchWriter.empty) return null;
  const geometry = scratchWriter.build();
  geometry.userData.spans = spans;
  return geometry;
}

/** Layer holding invisible per-building volumes that only gameplay raycasts can see. */
export const BUILDING_PROXY_LAYER = 6;
const proxyGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const proxyMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' });

export function createBuildingProxies(specs: ReadonlyArray<BuildingSpec>): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(proxyGeometry, proxyMaterial, Math.max(1, specs.length));
  mesh.name = 'City Building';
  mesh.layers.set(BUILDING_PROXY_LAYER);
  const dummy = new THREE.Object3D();
  specs.forEach((spec, i) => {
    dummy.position.set(spec.x, spec.y, spec.z);
    dummy.rotation.set(0, spec.rotation, 0);
    dummy.scale.set(spec.width, spec.height, spec.depth);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, spec.tint);
  });
  mesh.count = specs.length;
  return mesh;
}

interface CityCell {
  specs: BuildingSpec[];
  x: number;
  z: number;
  radius: number;
  far: THREE.Mesh;
  near: THREE.Mesh | null;
  hidden: Set<BuildingSpec>;
}

export class CityArchitecture {
  readonly group = new THREE.Group();
  private readonly cells: CityCell[] = [];
  /** Neighbouring far cells in one draw, used while none of them has its near geometry out. */
  private readonly districts: Array<{ cells: CityCell[]; mesh: THREE.Mesh | null; rest: number }> = [];
  private filled = false;
  private readonly cellOf = new Map<BuildingSpec, CityCell>();
  private readonly proxies: THREE.InstancedMesh;
  private proxyVersion = 0;
  private readonly nearDistance = 230;

  constructor(private readonly specs: BuildingSpec[], private readonly material: THREE.Material, private readonly cellSize = 190, deferred = false) {
    this.group.name = 'CityArchitecture';
    this.proxies = createBuildingProxies(specs);
    // When one of these is hit it is redrawn on its own, so that holes can be cut in it.
    this.proxies.userData.skinOf = (i: number): SkinPart[] => {
      const geometry = buildBuildingsGeometry([specs[i]], true);
      if (!geometry) return [];
      this.group.updateWorldMatrix(true, false);
      const matrix = this.group.matrixWorld.clone(), signs = geometry.userData.signs as THREE.BufferGeometry | undefined;
      const parts: SkinPart[] = [{ geometry, material: this.material, matrix, owned: true }];
      if (signs) parts.push({ geometry: signs, material: streetSignMaterial(roofAdverts), matrix, owned: true });
      return parts;
    };
    this.group.add(this.proxies);
    if (!deferred) for (const _ of this.buildCells()) void _;
  }

  /** Builds the distant geometry one block group at a time. */
  *buildCells(): Generator<void, void> {
    const { specs, cellSize } = this;
    const buckets = new Map<string, BuildingSpec[]>();
    for (const spec of specs) {
      const key = `${Math.floor(spec.x / cellSize)},${Math.floor(spec.z / cellSize)}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(spec);
      else buckets.set(key, [spec]);
    }
    for (const bucket of buckets.values()) {
      const geometry = buildBuildingsGeometry(bucket, false);
      if (!geometry) continue;
      const sphere = geometry.boundingSphere!;
      const far = this.mesh(geometry);
      const cell: CityCell = { specs: bucket, x: sphere.center.x, z: sphere.center.z, radius: cellSize * 0.72, far, near: null, hidden: new Set() };
      for (const spec of bucket) this.cellOf.set(spec, cell);
      this.cells.push(cell);
      yield;
    }
    const wide = new Map<string, CityCell[]>();
    for (const cell of this.cells) {
      const key = `${Math.floor(cell.x / (cellSize * 3))},${Math.floor(cell.z / (cellSize * 3))}`;
      const mates = wide.get(key);
      if (mates) mates.push(cell);
      else wide.set(key, [cell]);
    }
    for (const cells of wide.values()) if (cells.length > 1) this.districts.push({ cells, mesh: null, rest: 0 });
    this.filled = true;
  }

  private mesh(geometry: THREE.BufferGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = 'CityBuildings';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.nonDestructibleBuilding = true; // the proxies stand in for it
    mesh.raycast = () => {};
    this.hangSigns(mesh);
    this.group.add(mesh);
    return mesh;
  }

  /** Puts up the signs that came with the mesh's geometry in place of any it had. */
  private hangSigns(mesh: THREE.Mesh): void {
    const old = mesh.children[0] as THREE.Mesh | undefined;
    if (old) {
      old.geometry.dispose();
      old.removeFromParent();
    }
    const geometry = mesh.geometry.userData.signs as THREE.BufferGeometry | undefined;
    if (!geometry) return;
    const signs = new THREE.Mesh(geometry, streetSignMaterial(roofAdverts));
    signs.name = 'StreetSigns';
    signs.matrixAutoUpdate = false;
    signs.raycast = () => {};
    signs.userData.nonDestructibleBuilding = true;
    mesh.add(signs);
  }

  /** Streams ornamented geometry in around the viewer; at most one cell is built per call. */
  update(viewer: THREE.Vector3): void {
    if (this.proxies.instanceMatrix.version !== this.proxyVersion) this.syncDestruction();
    const nearDistance = this.nearDistance * detailBudget.scale;
    let budget = 1;
    for (const cell of this.cells) {
      const distance = Math.hypot(cell.x - viewer.x, cell.z - viewer.z, Math.max(0, viewer.y - 60)) - cell.radius;
      if (!cell.near && distance < nearDistance && budget > 0) {
        const geometry = buildBuildingsGeometry(cell.specs, true, cell.hidden);
        if (geometry) cell.near = this.mesh(geometry);
        budget--;
      } else if (cell.near && distance > nearDistance * 1.35) {
        this.group.remove(cell.near);
        cell.near.geometry.dispose();
        cell.near.geometry.userData.signs?.dispose();
        cell.near = null;
      }
      if (cell.near) cell.near.visible = distance < nearDistance * 1.15;
      cell.far.visible = !cell.near?.visible;
    }
    if (!this.filled) return;
    for (const district of this.districts) {
      const whole = district.cells.every((cell) => cell.far.visible);
      if (whole && !district.mesh && budget > 0 && --district.rest < 0) {
        district.mesh = this.joined(district.cells);
        budget--;
      }
      if (!district.mesh) continue;
      district.mesh.visible = whole;
      if (whole) for (const cell of district.cells) cell.far.visible = false;
    }
  }

  private readonly scratch = new THREE.Matrix4();

  private joined(cells: CityCell[]): THREE.Mesh {
    const sources = cells.map((cell) => cell.far.geometry);
    const geometry = mergeGeometries(sources.map((source) => { const bare = new THREE.BufferGeometry(); bare.attributes = source.attributes; bare.index = source.index; return bare; }))!;
    const signs = sources.flatMap((source) => (source.userData.signs ? [source.userData.signs as THREE.BufferGeometry] : []));
    if (signs.length) geometry.userData.signs = mergeGeometries(signs);
    geometry.computeBoundingSphere();
    return this.mesh(geometry);
  }

  /** A building in it changed; it is joined again when next wanted. */
  private part(cell: CityCell): void {
    for (const district of this.districts) {
      if (!district.mesh || !district.cells.includes(cell)) continue;
      district.mesh.removeFromParent();
      district.mesh.geometry.dispose();
      district.mesh.geometry.userData.signs?.dispose();
      district.mesh = null;
      // Frames to wait, in case more of the block is coming down.
      district.rest = 240;
      for (const { far, near } of district.cells) far.visible = !near?.visible;
    }
  }

  private syncDestruction(): void {
    this.proxyVersion = this.proxies.instanceMatrix.version;
    const dirty = new Set<CityCell>();
    // A building that goes only has its triangles blanked; rebuilding the block would drop frames.
    const blank = (mesh: THREE.Mesh | null, spec: BuildingSpec) => {
      const span = (mesh?.geometry.userData.spans as Map<BuildingSpec, Span> | undefined)?.get(spec);
      if (!mesh || !span) return;
      const index = mesh.geometry.index!;
      index.array.fill(0, span.from, span.to);
      index.addUpdateRange(span.from, span.to - span.from);
      index.needsUpdate = true;
      const signs = (mesh.children[0] as THREE.Mesh | undefined)?.geometry.attributes.position as THREE.BufferAttribute | undefined;
      if (!signs || span.signsTo === span.signsFrom) return;
      signs.array.fill(0, span.signsFrom * 3, span.signsTo * 3);
      signs.addUpdateRange(span.signsFrom * 3, (span.signsTo - span.signsFrom) * 3);
      signs.needsUpdate = true;
    };
    this.specs.forEach((spec, i) => {
      this.proxies.getMatrixAt(i, this.scratch);
      const gone = Math.abs(this.scratch.elements[5]) < 1e-4;
      const cell = this.cellOf.get(spec);
      if (!cell || cell.hidden.has(spec) === gone) return;
      this.part(cell);
      if (gone) {
        cell.hidden.add(spec);
        blank(cell.near, spec);
        blank(cell.far, spec);
      } else {
        cell.hidden.delete(spec);
        dirty.add(cell);
      }
    });
    for (const cell of dirty) {
      for (const near of [false, true]) {
        const mesh = near ? cell.near : cell.far;
        if (!mesh) continue;
        mesh.geometry.dispose();
        mesh.geometry = buildBuildingsGeometry(cell.specs, near, cell.hidden) ?? new THREE.BufferGeometry();
        this.hangSigns(mesh);
      }
    }
  }

  dispose(): void {
    for (const { mesh } of this.districts) {
      mesh?.geometry.dispose();
      mesh?.geometry.userData.signs?.dispose();
    }
    for (const cell of this.cells) {
      for (const geometry of [cell.far.geometry, cell.near?.geometry]) {
        geometry?.dispose();
        geometry?.userData.signs?.dispose();
      }
    }
    this.proxies.dispose();
    this.group.clear();
  }
}

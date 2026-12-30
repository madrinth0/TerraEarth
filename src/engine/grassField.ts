import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MEADOW_GLSL, type UrbanShaderUniforms } from './urbanShader';

export interface GrassSample {
  /** 0 = bare ground, 1 = lush. */
  density: number;
  /** Blade height multiplier. */
  height: number;
  y: number;
}

/** Writes the ground colour to `color` and returns null where nothing may grow. */
export type GrassSampler = (x: number, z: number, color: THREE.Color) => GrassSample | null;

export interface FieldOptions {
  /** Plants each way, and metres between them. */
  grid: number; spacing: number;
  geometry: THREE.BufferGeometry;
  /** Closer than this nothing stands: a finer field grows there. */
  hollow?: number;
  /** For things that do not sway; grass brings its own. */
  material?: THREE.MeshStandardMaterial;
  /** How much sizes differ: 0 all alike. */
  vary?: number;
}

/** A tuft of bent blades. `bends` is how many pieces a blade is folded from. */
export function tuftGeometry(blades: number, bends: number, wide: number, spread: number): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], tip: number[] = [], index: number[] = [];
  const rand = (n: number) => { const v = Math.sin(n * 91.7) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.399 + 0.4, radius = spread * Math.sqrt((i + 0.5) / blades), x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    const facing = rand(i) * Math.PI * 2, w = wide * (0.7 + rand(i + 40) * 0.6), h = 0.16 + rand(i + 80) ** 1.5 * 0.4, lean = h * (0.15 + rand(i + 120) * 0.75);
    const dx = Math.cos(facing), dz = Math.sin(facing), first = position.length / 3;
    for (let k = 0; k <= bends; k++) {
      const t = k / bends, out = lean * t * t, up = h * (t - 0.22 * t * t * (lean / h)), half = w * (1 - t * t);
      // Lit like the ground it stands on, rounded a little across each blade, so the field reads as one surface.
      for (const side of k === bends ? [0] : [-1, 1]) {
        position.push(x + dx * half * side - dz * out, up, z + dz * half * side + dx * out);
        normal.push(dx * side * 0.45 - dz * 0.2, 0.9, dz * side * 0.45 + dx * 0.2);
        tip.push(t);
      }
      if (k === bends) index.push(first + k * 2 - 2, first + k * 2 - 1, first + k * 2);
      else if (k) { const a = first + k * 2 - 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  geometry.setIndex(index);
  return geometry;
}

/** A few broken stones lying together. */
export function stoneGeometry(): THREE.BufferGeometry {
  const parts = [[0, 0, 1], [0.34, 0.12, 0.45], [-0.2, 0.3, 0.32]].map(([x, z, r], n) => {
    const g = new THREE.IcosahedronGeometry(0.16 * r, n ? 0 : 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i) / r, b = p.getY(i) / r, c = p.getZ(i) / r, k = 1 + 0.3 * Math.sin(a * 23 + n * 2 + b * 11) + 0.22 * Math.sin(c * 29 + b * 17 + n);
      p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * 0.7, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g.translate(x, 0.03 * r, z);
  });
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/**
 * Grass, or anything else that lies about, that exists only around the viewer: one instanced draw on a wrapping grid. Walking
 * re-plants just the cells that scrolled out of the window, a few hundred per frame at most.
 */
export class GrassField {
  readonly mesh: THREE.InstancedMesh;
  private readonly owner: Int32Array;
  private readonly grid: number;
  private readonly spacing: number;
  private readonly centre = { value: new THREE.Vector2() };
  private cursor = 0;
  enabled = true;
  private stale: number;
  private lastX = NaN;
  private lastZ = NaN;
  private readonly pose = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(uniforms: UrbanShaderUniforms, private readonly sample: GrassSampler, private readonly options: FieldOptions) {
    const GRID = (this.grid = options.grid), REACH = (GRID * (this.spacing = options.spacing)) / 2, hollow = options.hollow ?? 0;
    this.owner = new Int32Array(GRID * GRID * 2).fill(0x7fffffff);
    this.stale = GRID * GRID;
    const material = options.material ?? this.blades(uniforms, REACH, hollow);
    this.mesh = new THREE.InstancedMesh(options.geometry, material, GRID * GRID);
    this.mesh.name = 'GrassField';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.raycast = () => {};
    this.mesh.setColorAt(0, this.color);
    for (let i = 0; i < GRID * GRID; i++) this.mesh.setMatrixAt(i, this.hidden);
  }

  private blades(uniforms: UrbanShaderUniforms, REACH: number, hollow: number): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    material.customProgramCacheKey = () => `tf-grass-${REACH}-${hollow}`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uUfTime = uniforms.uUfTime;
      shader.uniforms.uUfSnowCover = uniforms.uUfSnowCover;
      shader.uniforms.uCentre = this.centre;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTip;\nvarying float vTip;\nuniform float uUfTime;\nuniform vec2 uCentre;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vTip = aTip;
          vec2 root = instanceMatrix[3].xz;
          float near = 1.0 - smoothstep( ${(REACH * 0.62).toFixed(1)}, ${(REACH * 0.98).toFixed(1)}, distance( root, uCentre ) );
          ${hollow ? `near *= smoothstep( ${(hollow * 0.7).toFixed(1)}, ${hollow.toFixed(1)}, distance( root, uCentre ) );` : ''}
          transformed.y *= near;
          float gust = sin( uUfTime * 1.3 + dot( root, vec2( 0.11, 0.17 ) ) ) * 0.6 + sin( uUfTime * 2.9 + root.x * 0.7 + position.x * 5.0 ) * 0.25;
          transformed.xz += vec2( 0.8, 0.45 ) * ( gust * 0.09 + 0.03 ) * aTip * aTip;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying float vTip;\nuniform float uUfSnowCover;\n${MEADOW_GLSL}`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.rgb = tfMeadow( diffuseColor.rgb ) * mix( 0.2, 0.86, vTip );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.95 ), uUfSnowCover * 0.75 * vTip );`
        )
        // Blades are one-sided cards; flipping their normal would make half of them black.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );');
    };
    return material;
  }

  update(x: number, z: number, height: number): void {
    const { grid: GRID, spacing: SPACING } = this;
    this.mesh.visible = this.enabled && height < 38;
    if (!this.mesh.visible) return;
    this.centre.value.set(x, z);
    if (Math.abs(x - this.lastX) + Math.abs(z - this.lastZ) > SPACING || Number.isNaN(this.lastX)) {
      this.lastX = x;
      this.lastZ = z;
      this.stale = GRID * GRID;
    }
    if (!this.stale) return;
    const baseX = Math.floor(x / SPACING) - GRID / 2;
    const baseZ = Math.floor(z / SPACING) - GRID / 2;
    let planted = 0;
    let changed = false;
    while (this.stale > 0 && planted < 320) {
      const slot = this.cursor;
      this.cursor = (this.cursor + 1) % (GRID * GRID);
      this.stale--;
      const sx = slot % GRID;
      const sz = (slot / GRID) | 0;
      const ix = baseX + ((((sx - baseX) % GRID) + GRID) % GRID);
      const iz = baseZ + ((((sz - baseZ) % GRID) + GRID) % GRID);
      if (this.owner[slot * 2] === ix && this.owner[slot * 2 + 1] === iz) continue;
      this.owner[slot * 2] = ix;
      this.owner[slot * 2 + 1] = iz;
      planted++;
      changed = true;
      this.plant(slot, ix, iz);
    }
    if (changed) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Re-plants everything, e.g. after the world underneath was swapped. */
  invalidate(): void {
    this.owner.fill(0x7fffffff);
    this.stale = this.grid * this.grid;
  }

  private plant(slot: number, ix: number, iz: number): void {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
    const random = () => {
      h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9;
      return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
    };
    random();
    const x = (ix + random()) * this.spacing;
    const z = (iz + random()) * this.spacing;
    const ground = this.sample(x, z, this.color);
    if (!ground || random() > ground.density) {
      this.mesh.setMatrixAt(slot, this.hidden);
      return;
    }
    const vary = this.options.vary, size = vary ? 0.25 + vary * random() ** 6 + random() * 0.4 : 0.75 + random() * 0.75;
    this.pose.position.set(x, ground.y - 0.03, z);
    this.pose.rotation.set((random() - 0.5) * 0.25, random() * Math.PI * 2, (random() - 0.5) * 0.25);
    this.pose.scale.set(size * 1.25, size * ground.height, size * 1.25);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(slot, this.pose.matrix);
    this.color.offsetHSL((random() - 0.5) * 0.035, -0.08, (random() - 0.5) * 0.06);
    this.mesh.setColorAt(slot, this.color);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

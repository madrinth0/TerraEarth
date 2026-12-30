import * as THREE from 'three';
import type { UrbanShaderUniforms } from './urbanShader';

export interface GrassSample {
  /** 0 = bare ground, 1 = lush. */
  density: number;
  /** Blade height multiplier. */
  height: number;
  y: number;
}

/** Writes the ground colour to `color` and returns null where nothing may grow. */
export type GrassSampler = (x: number, z: number, color: THREE.Color) => GrassSample | null;

const GRID = 80;
const SPACING = 0.95;
const REACH = (GRID * SPACING) / 2;

function tuftGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const tip: number[] = [];
  const BLADES = 16;
  for (let i = 0; i < BLADES; i++) {
    const angle = i * 2.399 + 0.4;
    const radius = 0.08 + 0.6 * Math.sqrt((i + 0.5) / BLADES);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const facing = angle * 1.7;
    const w = 0.017 + (i % 3) * 0.005;
    const h = 0.26 + ((i * 7) % 6) * 0.055;
    const lean = 0.06 + ((i * 3) % 5) * 0.045;
    const dx = Math.cos(facing);
    const dz = Math.sin(facing);
    // One long triangle per blade: at this width a second segment is never noticed.
    position.push(x - dx * w, 0, z - dz * w, x + dx * w, 0, z + dz * w, x - dz * lean, h, z + dx * lean);
    // Lit like the ground it stands on, so the field reads as one surface.
    for (let v = 0; v < 3; v++) normal.push(-dz * 0.25, 0.95, dx * 0.25);
    tip.push(0, 0, 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  return geometry;
}

/**
 * Grass that exists only around the viewer: one instanced draw on a wrapping grid. Walking
 * re-plants just the cells that scrolled out of the window, a few hundred per frame at most.
 */
export class GrassField {
  readonly mesh: THREE.InstancedMesh;
  private readonly owner = new Int32Array(GRID * GRID * 2).fill(0x7fffffff);
  private readonly centre = { value: new THREE.Vector2() };
  private cursor = 0;
  enabled = true;
  private stale = GRID * GRID;
  private lastX = NaN;
  private lastZ = NaN;
  private readonly pose = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(uniforms: UrbanShaderUniforms, private readonly sample: GrassSampler) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    material.customProgramCacheKey = () => 'tf-grass';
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
          transformed.y *= near;
          float gust = sin( uUfTime * 1.3 + dot( root, vec2( 0.11, 0.17 ) ) ) * 0.6 + sin( uUfTime * 2.9 + root.x * 0.7 + position.x * 5.0 ) * 0.25;
          transformed.xz += vec2( 0.8, 0.45 ) * ( gust * 0.09 + 0.03 ) * aTip * aTip;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTip;\nuniform float uUfSnowCover;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.rgb *= mix( 0.4, 0.74, vTip );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.95 ), uUfSnowCover * 0.75 * vTip );`
        )
        // Blades are one-sided cards; flipping their normal would make half of them black.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );');
    };
    this.mesh = new THREE.InstancedMesh(tuftGeometry(), material, GRID * GRID);
    this.mesh.name = 'GrassField';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.raycast = () => {};
    this.mesh.setColorAt(0, this.color);
    for (let i = 0; i < GRID * GRID; i++) this.mesh.setMatrixAt(i, this.hidden);
  }

  update(x: number, z: number, height: number): void {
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
    while (this.stale > 0 && planted < 260) {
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
    this.stale = GRID * GRID;
  }

  private plant(slot: number, ix: number, iz: number): void {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
    const random = () => {
      h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9;
      return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
    };
    random();
    const x = (ix + random()) * SPACING;
    const z = (iz + random()) * SPACING;
    const ground = this.sample(x, z, this.color);
    if (!ground || random() > ground.density) {
      this.mesh.setMatrixAt(slot, this.hidden);
      return;
    }
    const size = 0.75 + random() * 0.75;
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

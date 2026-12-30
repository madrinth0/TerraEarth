import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FlightAudioEngine } from './audio';
import type { GodModeEffectsSystem } from './godModeEffects';
import type { HeroCityHandle } from './heroCities';
import { coreUniforms } from './renderCore';

/** The other Earth is curved this tightly so that its edges lift away and show between the two worlds. */
const CURVE = 9000;
const SLABS = 240;
/** Seconds at which it has come into sight, begins to touch, and meets. */
const ARRIVED = 34, MET = 80;

const CAP_VERTEX = /* glsl */ `
varying vec3 vAt; varying vec3 vWorld;
void main() {
  vAt = position;
  vec4 w = modelMatrix * vec4( position, 1.0 );
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const CAP_FRAGMENT = /* glsl */ `
varying vec3 vAt; varying vec3 vWorld;
uniform float uGap, uTime;
uniform sampler2D tfNoise;
void main() {
  vec2 p = vAt.xz;
  vec4 broad = texture2D( tfNoise, p / 21000.0 + 0.31 ), mid = texture2D( tfNoise, p / 4300.0 ), fine = texture2D( tfNoise, p / 620.0 );
  float land = smoothstep( 0.42, 0.45, broad.r + ( mid.g - 0.5 ) * 0.28 + ( fine.r - 0.5 ) * 0.05 );
  float r = length( p );
  land = mix( land, 1.0, smoothstep( 3400.0, 1500.0, r ) * step( 0.36, mid.r + fine.g * 0.2 ) );
  vec3 ground = mix( vec3( 0.045, 0.075, 0.028 ), vec3( 0.17, 0.13, 0.075 ), smoothstep( 0.35, 0.7, mid.b ) ) * ( 0.6 + fine.g * 0.8 );
  // Streets and roofs, thinning out away from the city.
  vec2 block = abs( fract( p / vec2( 92.0, 68.0 ) ) - 0.5 );
  float far = smoothstep( 9000.0, 2500.0, distance( vWorld, cameraPosition ) );
  float town = land * smoothstep( 6200.0, 2000.0, r + ( mid.g - 0.5 ) * 5200.0 );
  vec4 lot = texture2D( tfNoise, floor( p / vec2( 23.0, 22.6 ) ) * 0.137 );
  vec3 roofs = mix( vec3( 0.16, 0.145, 0.13 ), vec3( 0.07, 0.065, 0.065 ) + lot.r * 0.1, far );
  roofs = mix( roofs, vec3( 0.03 ), smoothstep( 0.4, 0.43, max( block.x, block.y ) ) * far );
  ground = mix( ground, roofs, town );
  vec3 colour = mix( vec3( 0.008, 0.028, 0.055 ), ground, land );
  // What little sky is left between the worlds lights it from the side; the wound lights it from below.
  float near = exp( -max( uGap, 0.0 ) / 900.0 );
  colour *= vec3( 1.5, 0.95, 0.8 ) + vec3( 1.6, 0.42, 0.12 ) * near * exp( -r / 2600.0 );
  colour += vec3( 1.0, 0.62, 0.28 ) * town * step( 0.9, lot.a ) * 0.3 * far;
  // The crust splits as the two pull at each other.
  float crack = abs( texture2D( tfNoise, p / 2900.0 + 0.13 ).a + ( fine.b - 0.5 ) * 0.07 - 0.5 );
  float open = smoothstep( 4200.0, 300.0, uGap );
  colour += vec3( 6.0, 1.35, 0.2 ) * smoothstep( 0.016 * open, 0.0, crack ) * open * ( 0.7 + 0.3 * sin( uTime * 2.0 + r * 0.01 ) );
  float cloud = smoothstep( 0.56, 0.8, texture2D( tfNoise, p / 7600.0 + uTime * 0.0006 ).b ) * smoothstep( 900.0, 3200.0, uGap );
  colour = mix( colour, vec3( 0.62, 0.36, 0.3 ), cloud * 0.8 );
  gl_FragColor = vec4( tfApplyFog( colour, vWorld ), 1.0 );
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

interface Slab { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; turn: number; on: boolean }

export interface IncursionWorld {
  effects: GodModeEffectsSystem;
  audio: FlightAudioEngine;
  ground: (x: number, z: number) => number;
  shake: (amount: number) => void;
  panic: (x: number, z: number, radius: number) => void;
  /** Red while it lasts, then the world's own again. */
  sky: (red: boolean) => void;
  /** The two have met: whoever is still down here is thrown clear. */
  launch: () => void;
}

/**
 * Another Earth comes down on this one. Its city is this city seen in a mirror, so every tower meets
 * its own twin tip to tip, and `tfCrush` in renderCore grinds both down to the plane where they touch:
 * thousands of buildings break for the price of a few vertex instructions.
 */
export class Incursion {
  readonly group = new THREE.Group();
  private readonly twin = new THREE.Group();
  private readonly cap: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly slabs: THREE.InstancedMesh;
  private readonly loose: Slab[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly pending: THREE.Mesh[][] = [];
  /** Copies made so far for the set being merged. */
  private parts: THREE.BufferGeometry[] = [];
  private towers: Array<{ x: number; z: number; height: number; width: number }> = [];
  private origin: readonly [number, number] = [0, 0];
  private clock = -1;
  private due = 0;
  private met = false;
  private cursor = 0;

  constructor(noise: { value: THREE.Texture | null }, private readonly world: IncursionWorld) {
    this.group.name = 'IncursionRoot';
    this.group.visible = false;
    const rings = 44, turns = 96, at: number[] = [], index: number[] = [];
    for (let i = 0; i <= rings; i++) for (let k = 0; k < turns; k++) {
      const r = 8600 * (i / rings) ** 1.4, a = (k / turns) * Math.PI * 2;
      at.push(Math.cos(a) * r, CURVE - Math.sqrt(CURVE * CURVE - r * r) + 6, Math.sin(a) * r);
      if (i < rings) {
        const n = (k + 1) % turns, p = i * turns;
        index.push(p + k, p + turns + k, p + n, p + n, p + turns + k, p + turns + n);
      }
    }
    const dome = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setIndex(index);
    this.cap = new THREE.Mesh(dome, new THREE.ShaderMaterial({
      vertexShader: CAP_VERTEX,
      fragmentShader: CAP_FRAGMENT.replace('void main', `${THREE.ShaderChunk.fog_pars_fragment.replace(/#ifdef USE_FOG\s+varying vec3 vTfWorld;/, '').replace(/#endif\s*$/, '')}\nvoid main`),
      uniforms: { ...coreUniforms, tfNoise: noise, uGap: { value: 1e4 }, uTime: { value: 0 } },
      side: THREE.DoubleSide,
    }));
    this.cap.frustumCulled = false;
    const lump = new THREE.IcosahedronGeometry(1, 1), p = lump.attributes.position;
    // Broken masonry: a slab with its corners knocked off.
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i), k = 0.78 + 0.3 * Math.abs(Math.sin(v.x * 9.1 + v.y * 5.3 + v.z * 7.7));
      p.setXYZ(i, THREE.MathUtils.clamp(v.x * 1.5, -1, 1) * k, THREE.MathUtils.clamp(v.y * 1.6, -0.42, 0.42) * k, THREE.MathUtils.clamp(v.z * 1.5, -0.8, 0.8) * k);
    }
    lump.computeVertexNormals();
    this.slabs = new THREE.InstancedMesh(lump, new THREE.MeshStandardMaterial({ color: '#8b8378', roughness: 0.95 }), SLABS);
    this.slabs.frustumCulled = false;
    this.slabs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < SLABS; i++) {
      this.slabs.setMatrixAt(i, this.dummy.matrix);
      this.loose.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, turn: 0, on: false });
    }
    this.twin.scale.y = -1;
    this.twin.add(this.cap);
    // The cap is written facing up, like the ground it stands for: it curves away from this world.
    this.cap.scale.y = -1;
    this.group.add(this.twin, this.slabs);
  }

  get running(): boolean { return this.clock >= 0; }
  /** Seconds until the two worlds meet. */
  get left(): number { return Math.max(0, MET - this.clock); }

  start(city: HeroCityHandle | null, origin: readonly [number, number]): void {
    if (this.running) return;
    this.reset();
    this.origin = origin;
    this.clock = 0;
    this.group.visible = true;
    this.group.position.set(origin[0], 0, origin[1]);
    this.towers = city?.crowdMetadata.buildings.filter((b) => b.height > 14) ?? [];
    if (city) this.gather(city.group);
    this.world.sky(true);
    this.world.audio.playSonicBoom();
    this.world.shake(0.7);
  }

  /** Sorts the city's own walls, streets and ground into a few large pieces, merged one a frame. */
  private gather(root: THREE.Group): void {
    const sets = new Map<string, THREE.Mesh[]>(), box = new THREE.Box3();
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || !(mesh.layers.mask & 1) || Array.isArray(mesh.material) || mesh.material.transparent) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      if (box.max.y < 40 && !/^(City|Unified)/.test(mesh.name)) return;
      const cell = mesh.name === 'CityBuildings' ? `${Math.sign(Math.round((box.min.x + box.max.x - 2 * this.origin[0]) / 1400))},${Math.sign(Math.round((box.min.z + box.max.z - 2 * this.origin[1]) / 1400))}` : '';
      const key = `${mesh.material.uuid}|${Object.keys(mesh.geometry.attributes).sort()}|${!!mesh.geometry.index}|${cell}`;
      sets.get(key)?.push(mesh) ?? sets.set(key, [mesh]);
    });
    this.pending.push(...sets.values());
  }

  private build(): void {
    const set = this.pending[this.pending.length - 1];
    if (!set) return;
    const [x, z] = this.origin, { parts } = this, until = performance.now() + 2;
    while (parts.length < set.length) {
      if (performance.now() > until) return;
      const mesh = set[parts.length];
      parts.push(mesh.geometry.clone().applyMatrix4(this.dummy.matrix.makeTranslation(-x, 0, -z).multiply(mesh.matrixWorld)));
    }
    this.pending.pop();
    this.parts = [];
    const merged = parts.length > 1 ? mergeGeometries(parts) : parts[0];
    if (!merged) return;
    if (parts.length > 1) for (const part of parts) part.dispose();
    this.twin.add(new THREE.Mesh(merged, set[0].material));
  }

  /** Metres between the two grounds. */
  private gap(t: number): number {
    if (t < ARRIVED) return 1350 + 12_500 * (1 - t / ARRIVED) ** 2.2;
    return Math.max(26, 26 + 1324 * (1 - Math.min(1, (t - ARRIVED) / (MET - ARRIVED))) ** 1.25);
  }

  update(dt: number, elapsed: number, eye: THREE.Vector3): void {
    const crush = coreUniforms.tfCrush.value, { world } = this;
    this.stepSlabs(dt, crush.w > 0 ? crush.x : 1e6);
    if (this.clock < 0) return;
    this.build();
    const before = this.clock;
    this.clock += dt;
    const t = this.clock, gap = this.gap(t), plane = gap / 2;
    this.twin.position.y = gap;
    this.cap.material.uniforms.uGap.value = gap;
    this.cap.material.uniforms.uTime.value = elapsed;
    if (t < MET) {
      const press = THREE.MathUtils.smoothstep(t, 6, MET);
      world.shake(dt * (0.5 + press * 2.1));
      if (Math.floor(before / 5) !== Math.floor(t / 5)) {
        world.panic(eye.x, eye.z, 260);
        world.audio.playCollapse(0.6 + press);
      }
      const tall = this.towers.length ? this.towers.reduce((m, b) => Math.max(m, b.height), 0) : 0;
      if (plane < tall + 20) {
        crush.x = plane;
        crush.y = 6 + 20 * Math.min(1, plane / 90);
        crush.z = 1;
        crush.w = 1;
        this.grind(dt, plane, eye);
      }
    } else if (!this.met) {
      this.met = true;
      world.audio.playExplosion(1.6);
      world.audio.playSonicBoom();
      world.launch();
    }
  }

  private near(eye: THREE.Vector3, reach: number, count: number): typeof this.towers {
    const x = eye.x - this.origin[0], z = eye.z - this.origin[1];
    const found = this.towers.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);
    return Array.from({ length: Math.min(count, found.length) }, () => found[Math.floor(Math.random() * found.length)]);
  }

  /** Breaks towers where they touch: dust, glass, fire, and slabs that fall toward whichever ground is nearer. */
  private grind(dt: number, plane: number, eye: THREE.Vector3): void {
    const { effects, audio } = this.world;
    this.due += dt * 14;
    while (this.due > 1) {
      this.due--;
      const touching = this.near(eye, 900, 60).filter((b) => b.height > plane - 4);
      const b = touching[0];
      if (!b) return;
      const x = this.origin[0] + b.x + (Math.random() - 0.5) * b.width, z = this.origin[1] + b.z + (Math.random() - 0.5) * b.width, far = Math.hypot(x - eye.x, z - eye.z, plane - eye.y);
      for (let i = 0; i < 2; i++) effects.puffs.add({ x, y: plane, z, vx: (Math.random() - 0.5) * 26, vy: (Math.random() - 0.5) * 9, vz: (Math.random() - 0.5) * 26, size: (7 + Math.random() * 9) * (1 + far / 350), grow: 2.4, life: 3.5 + Math.random() * 2.5, alpha: 0.75, heat: Math.random() < 0.3 ? 1 : 0, cool: 1.2, color: '#8a7a6c', drag: 1.2 });
      if (far < 260) effects.spawnGlassShatter(x, plane, z, 10);
      if (Math.random() < 0.28) {
        effects.spawnExplosion(x, plane, z, 3.5 + Math.random(), 0);
        audio.near(x, plane, z).playExplosion(0.9);
      } else if (Math.random() < 0.4) audio.near(x, plane, z).playConcrete(1);
      for (let i = 0; i < 5; i++) {
        const s = this.loose[this.cursor++ % SLABS], a = Math.random() * Math.PI * 2, pace = 6 + Math.random() * 20;
        Object.assign(s, { x, y: plane + (Math.random() - 0.5) * 8, z, vx: Math.cos(a) * pace, vy: (Math.random() - 0.6) * 16, vz: Math.sin(a) * pace, size: 0.8 + Math.random() ** 2 * 5, turn: Math.random() * 6, on: true });
      }
    }
  }

  private stepSlabs(dt: number, plane: number): void {
    if (!this.loose.some((s) => s.on)) return;
    const { dummy } = this, top = this.twin.position.y;
    this.loose.forEach((s, i) => {
      if (!s.on) return;
      s.vy += (s.y > plane + 1 ? 9.8 : -9.8) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const floor = this.world.ground(s.x, s.z);
      if (s.y < floor + s.size * 0.3 || s.y > top) {
        s.on = false;
        if (s.y < top) {
          this.world.effects.puffs.skirt(s.x, floor, s.z, s.size * 0.6, 4 + s.size, 3);
          if (s.size > 3) this.world.effects.spawnConcreteDebris(s.x, floor + 1, s.z, 6, 9);
        }
      }
      const k = s.on ? s.size : 0;
      dummy.position.set(s.x - this.origin[0], s.y, s.z - this.origin[1]);
      dummy.rotation.set(s.turn + s.y * 0.07, s.turn * 2, s.y * 0.05);
      dummy.scale.set(k, k, k);
      dummy.updateMatrix();
      this.slabs.setMatrixAt(i, dummy.matrix);
    });
    this.slabs.instanceMatrix.needsUpdate = true;
  }

  private clearTwin(): void {
    this.pending.length = 0;
    for (const part of this.parts) part.dispose();
    this.parts = [];
    for (const child of [...this.twin.children]) {
      if (child === this.cap) continue;
      this.twin.remove(child);
      (child as THREE.Mesh).geometry.dispose();
    }
  }

  /** Puts everything back as it stood. */
  reset(): void {
    if (this.running) this.world.sky(false);
    this.clearTwin();
    this.clock = -1;
    this.due = 0;
    this.met = false;
    this.group.visible = false;
    for (const s of this.loose) s.on = false;
    Object.assign(coreUniforms.tfCrush.value, { x: 0, y: 0, z: 0, w: 0 });
  }

  dispose(): void {
    this.reset();
    this.cap.geometry.dispose();
    this.cap.material.dispose();
    this.slabs.geometry.dispose();
    (this.slabs.material as THREE.Material).dispose();
  }
}

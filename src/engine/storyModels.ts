import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bar, blend, dye, mould, skin, solid, type P3 } from './skin';
import { STONE_COLOR, type StoneKind } from './story/types';

/**
 * The people and things of the story. Everything stands on y = 0 facing -z, in metres, and may be
 * animated through the `update` it returns. `dispose` frees what the model made.
 *
 * The designs are this world's own: a tyrant with a cracked porcelain face, the hollow puppets he
 * sends ahead of him, six relics that share no shape, and an orrery glove that carries them.
 */
export interface StoryModel { group: THREE.Group; update(elapsed: number, dt: number): void; dispose(): void }

const { clamp, damp, smoothstep } = THREE.MathUtils;
const INK = '#1b2036', PLUM = '#43223f', COPPER = '#c07a4a', GOLD = '#e0ac55', BONE = '#ece4d6', SOOT = '#14141a';
/** Colours brighter than white glow: the armour shader gives them off as light instead of reflecting them. */
const EMBER = new THREE.Color(2.3, 0.4, 0.2), LAMP = new THREE.Color(2.4, 1.15, 0.38);

// --- Rigs -------------------------------------------------------------------------------------

function armourMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float metal; varying float vMetal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMetal = metal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMetal;')
      .replace('#include <color_fragment>', 'float lamp = smoothstep( 1.0, 1.3, vColor.r ); vec3 own = vColor.rgb * lamp; diffuseColor.rgb *= vColor.rgb * ( 1.0 - lamp );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += own;');
  };
  material.customProgramCacheKey = () => 'story-armour';
  return material;
}

type Joint = readonly [name: string, parent: string | null, x: number, y: number, z: number];

/** Parts laid out in one resting pose, each riding on one bone, drawn in a single call. */
class Rig {
  readonly bones: THREE.Bone[] = [];
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly ids = new Map<string, number>();

  constructor(joints: readonly Joint[]) {
    for (const [name, parent, x, y, z] of joints) {
      const bone = new THREE.Bone(), up = parent === null ? null : joints[this.ids.get(parent)!];
      bone.position.set(x - (up?.[2] ?? 0), y - (up?.[3] ?? 0), z - (up?.[4] ?? 0));
      if (parent !== null) this.bones[this.ids.get(parent)!].add(bone);
      this.ids.set(name, this.bones.push(bone) - 1);
    }
  }

  bone(name: string): THREE.Bone { return this.bones[this.ids.get(name)!]; }

  add(joint: string, metal: number, ...pieces: THREE.BufferGeometry[]): this {
    for (const piece of pieces) {
      const flat = piece.index ? piece.toNonIndexed() : piece, n = flat.attributes.position.count, id = this.ids.get(joint)!;
      if (flat !== piece) piece.dispose();
      const index = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { index[i * 4] = id; weight[i * 4] = 1; }
      flat.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
      flat.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
      flat.setAttribute('metal', new THREE.BufferAttribute(new Float32Array(n).fill(metal), 1));
      this.parts.push(flat);
    }
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts)!, welded = mergeVertices(merged, 1e-5);
    merged.dispose();
    this.parts.forEach((part) => part.dispose());
    welded.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.2);
    return welded;
  }

  mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.SkinnedMesh {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.boundingSphere = geometry.boundingSphere!.clone();
    mesh.castShadow = true;
    mesh.add(this.bones[0]);
    mesh.bind(new THREE.Skeleton(this.bones));
    return mesh;
  }
}

/** Shell around an upright line. Each row: centre x, y, z, half width, half depth, and how square. */
type Row = readonly [x: number, y: number, z: number, wide: number, deep: number, square?: number];
const shell = (rows: readonly Row[], color: Parameters<typeof skin>[1], columns = 12): THREE.BufferGeometry =>
  skin(rows.map(([x, y, z, wide, deep, square = 2]) => Array.from({ length: columns }, (_, c): P3 => {
    const a = (c / columns) * Math.PI * 2, s = Math.sin(a), k = Math.cos(a), p = 2 / square;
    return [x + Math.sign(s) * Math.abs(s) ** p * wide, y, z - Math.sign(k) * Math.abs(k) ** p * deep];
  })), color);

/** Overlapping plates down a limb or trunk: each flares at its lower edge and tucks under the next. */
function lames(from: Row, to: Row, count: number, flare: number, color: string, trim: string, columns = 12): THREE.BufferGeometry {
  const rows: Row[] = [];
  for (let i = 0; i < count; i++) for (const [t, out] of [[0, 0], [0.8, flare], [0.98, flare * 0.9]] as const) {
    const s = (i + t) / count, at = (k: number) => (from[k] ?? 2) + ((to[k] ?? 2) - (from[k] ?? 2)) * s;
    rows.push([at(0), at(1), at(2), at(3) + out, at(4) + out, at(5)]);
  }
  return shell(rows, (r) => (r % 3 === 1 ? trim : color), columns);
}

/** A long crystal or blade standing at the origin. */
function shard(long: number, wide: number, color: THREE.ColorRepresentation, edge: THREE.ColorRepresentation): THREE.BufferGeometry {
  const at = (y: number, s: number): P3[] => [[0, y, -wide * 0.35 * s], [wide * s, y, 0], [0, y, wide * 0.35 * s], [-wide * s, y, 0]];
  const geometry = skin([at(-long * 0.32, 0.04), at(0, 1), at(long * 0.62, 0.05)], (_r, c) => (c % 2 ? edge : color));
  geometry.computeVertexNormals();
  return geometry;
}

const both = (make: (side: 1 | -1, name: 'L' | 'R') => void) => { make(1, 'R'); make(-1, 'L'); };

const BODY: readonly Joint[] = [
  ['hips', null, 0, 1.0, 0], ['spine', 'hips', 0, 1.12, 0.01], ['chest', 'spine', 0, 1.3, 0.01], ['neck', 'chest', 0, 1.58, 0.02], ['head', 'neck', 0, 1.67, 0.01], ['halo', 'chest', 0, 1.78, 0.2],
  ['armR', 'chest', 0.225, 1.5, 0.01], ['foreR', 'armR', 0.245, 1.21, 0.015], ['handR', 'foreR', 0.25, 0.94, 0], ['gripR', 'handR', 0.25, 0.85, -0.005],
  ['armL', 'chest', -0.225, 1.5, 0.01], ['foreL', 'armL', -0.245, 1.21, 0.015], ['handL', 'foreL', -0.25, 0.94, 0], ['gripL', 'handL', -0.25, 0.85, -0.005],
  ['thighR', 'hips', 0.1, 0.96, 0], ['shinR', 'thighR', 0.115, 0.52, -0.005], ['footR', 'shinR', 0.12, 0.09, 0.01],
  ['thighL', 'hips', -0.1, 0.96, 0], ['shinL', 'thighL', -0.115, 0.52, -0.005], ['footL', 'shinL', -0.12, 0.09, 0.01],
];

/** Four fingers and a thumb under one hand, curling together on the grip bone. */
function hand(rig: Rig, side: 1 | -1, name: string, color: string, joint: string): void {
  const x = side * 0.25;
  rig.add('hand' + name, 0.8, shell([[x, 0.96, 0, 0.03, 0.034], [x, 0.91, 0, 0.026, 0.046, 2.6], [x, 0.855, 0, 0.022, 0.048, 2.8]], color, 10));
  for (let i = 0; i < 4; i++) {
    const z = -0.036 + i * 0.024, long = [0.074, 0.084, 0.08, 0.062][i];
    rig.add('grip' + name, 0.8, bar([[x, 0.86, z], [x - side * 0.008, 0.86 - long * 0.5, z - 0.002], [x - side * 0.024, 0.86 - long, z - 0.003]], 0.0105, i % 2 ? color : joint, 5, 3));
  }
  rig.add('hand' + name, 0.8, bar([[x - side * 0.01, 0.92, -0.035], [x - side * 0.02, 0.885, -0.064], [x - side * 0.03, 0.85, -0.066]], 0.012, color, 5, 3));
}

// --- Poses ------------------------------------------------------------------------------------

/** An armoured figure 2 m tall. `pose` blends over a few tenths of a second. */
export type FigurePose = 'stand' | 'walk' | 'fly' | 'cast' | 'hurt' | 'down';
export interface Figure extends StoryModel { pose(next: FigurePose): void }

/** Bend of each joint in radians. Positive x swings a limb forward; `out` lifts it from the body. */
interface Bend { x: number; out: number; turn: number }
type Stance = Record<string, Bend>;
const LIMBS = BODY.map(([name]) => name);

/** Writes the stance for a moment into `s`, without making anything. */
function stance(s: Stance, root: THREE.Vector3, pose: FigurePose, t: number, since: number): void {
  for (const name of LIMBS) { const b = s[name]; b.x = b.out = b.turn = 0; }
  root.set(0, 0, 0);
  const breath = Math.sin(t * 1.5), set = (name: string, x: number, out = 0, turn = 0) => { const b = s[name]; b.x = x; b.out = out; b.turn = turn; };
  switch (pose) {
    case 'stand':
      // Weight on one leg, one hand resting low and the other half closed.
      set('hips', 0, 0.035, 0.1); set('spine', 0.01, -0.03, -0.04); set('chest', 0.03 + breath * 0.012, -0.02, -0.08); set('head', -0.04 + breath * 0.008, 0.01, 0.06 + Math.sin(t * 0.37) * 0.14);
      set('armR', 0.06 + breath * 0.02, 0.16, -0.15); set('foreR', 0.34, 0, 0.1); set('gripR', 0.35);
      set('armL', -0.05 - breath * 0.015, 0.2, 0.1); set('foreL', 0.5, 0.05); set('gripL', 0.7);
      set('thighR', 0.02, 0.02); set('shinR', -0.04); set('thighL', 0.13, 0.11, 0.2); set('shinL', -0.2); set('footL', 0.07);
      break;
    case 'walk': {
      const a = t * 5.4, step = Math.sin(a), lift = Math.cos(a);
      root.y = -0.025 + Math.abs(lift) * 0.028;
      set('hips', -0.03, step * 0.02, step * 0.12); set('spine', -0.03, 0, -step * 0.08); set('chest', -0.03, 0, -step * 0.14); set('head', 0.05, 0, step * 0.1);
      set('thighR', step * 0.48, 0.02); set('shinR', -0.12 - Math.max(0, lift) * 0.85); set('footR', 0.06 + step * 0.2);
      set('thighL', -step * 0.48, 0.02); set('shinL', -0.12 - Math.max(0, -lift) * 0.85); set('footL', 0.06 - step * 0.2);
      set('armR', -step * 0.4, 0.14); set('foreR', 0.3 + Math.max(0, -step) * 0.3); set('gripR', 0.5);
      set('armL', step * 0.4, 0.14); set('foreL', 0.3 + Math.max(0, step) * 0.3); set('gripL', 0.5);
      break;
    }
    case 'fly': {
      const bob = Math.sin(t * 1.9);
      root.y = 0.1 + bob * 0.05;
      set('hips', -0.42 + bob * 0.03); set('spine', 0.05); set('chest', 0.12, Math.sin(t * 1.1) * 0.03); set('head', 0.3);
      set('armR', -0.3, 0.42, -0.2); set('foreR', 0.35); set('gripR', 0.3); set('armL', -0.42, 0.36, 0.2); set('foreL', 0.3); set('gripL', 0.3);
      set('thighR', 0.42, 0.04); set('shinR', -0.75 - bob * 0.06); set('footR', -0.6); set('thighL', 0.02, 0.04); set('shinL', -0.28 + bob * 0.06); set('footL', -0.7);
      break;
    }
    case 'cast': {
      const push = smoothstep(since, 0.12, 0.45), shake = Math.sin(t * 31) * 0.012 * push;
      root.y = -0.05 * push;
      set('hips', -0.04, 0, 0.28); set('spine', 0, 0, -0.14); set('chest', 0.02, 0, 0.12 - 0.42 * push); set('head', 0, 0, 0.02 + 0.1 * push);
      set('armR', 0.7 + 0.82 * push + shake, 0.12); set('foreR', 1.15 - 1.0 * push + shake); set('handR', 0.9 * push); set('gripR', -0.12 + 0.3 * (1 - push));
      set('armL', -0.45 * push, 0.5); set('foreL', 1.0); set('handL', -0.3); set('gripL', 0.95);
      set('thighL', 0.42, 0.06); set('shinL', -0.44); set('thighR', -0.3, 0.1); set('shinR', -0.26); set('footR', 0.3);
      break;
    }
    case 'hurt': {
      const jolt = Math.exp(-since * 3), sway = Math.sin(t * 7) * 0.05 * (0.3 + jolt);
      root.y = -0.1; root.z = 0.08 * (1 - jolt);
      set('hips', 0.16 - jolt * 0.2, sway, -0.2); set('spine', -0.22 + jolt * 0.45); set('chest', -0.26 + jolt * 0.5, sway, 0.24); set('head', -0.35 + jolt * 0.75, 0.14, 0.2);
      set('armR', 0.55, 0.1, 0.4); set('foreR', 1.75, -0.35); set('gripR', 0.6); set('armL', -0.35 + jolt * 0.6, 0.6); set('foreL', 0.7); set('gripL', 0.4);
      set('thighR', 0.3, 0.12); set('shinR', -0.72); set('footR', 0.3); set('thighL', -0.22, 0.1); set('shinL', -0.44); set('footL', 0.35);
      break;
    }
    case 'down':
      // Beaten: on one knee, propped on a fist.
      root.set(0, -0.5, 0);
      set('hips', -0.3); set('spine', -0.2); set('chest', -0.24 + breath * 0.03, 0.08, 0.1); set('head', -0.42 + breath * 0.03, 0.06);
      set('thighL', 1.75, 0.1); set('shinL', -1.55); set('footL', 0.1); set('thighR', 0.26, 0.06); set('shinR', -1.6); set('footR', -0.9);
      set('armR', 0.72, 0.16); set('foreR', 0.12); set('gripR', 1.2); set('armL', 1.35, 0.14); set('foreL', 0.95, -0.2); set('gripL', 0.4);
      break;
  }
}

/** Drives the bones of one figure towards its stance, each joint easing on its own. */
class Actor {
  private readonly aim = Object.fromEntries(LIMBS.map((name) => [name, { x: 0, out: 0, turn: 0 }])) as Stance;
  private readonly root = new THREE.Vector3();
  private readonly euler = new THREE.Euler();
  private readonly want = new THREE.Quaternion();
  private readonly rest: THREE.Vector3;
  private readonly phase = Math.random() * 20;
  private current: FigurePose = 'stand';
  private since = 0;

  constructor(private readonly rig: Rig) { this.rest = rig.bones[0].position.clone(); }

  pose(next: FigurePose): void { if (next !== this.current) { this.current = next; this.since = 0; } }

  update(elapsed: number, dt: number): void {
    this.since += dt;
    stance(this.aim, this.root, this.current, elapsed + this.phase, this.since);
    const ease = 1 - Math.exp(-dt * (this.current === 'walk' ? 13 : this.current === 'hurt' ? 15 : 8.5)), hips = this.rig.bones[0];
    hips.position.x = damp(hips.position.x, this.rest.x + this.root.x, 7, dt);
    hips.position.y = damp(hips.position.y, this.rest.y + this.root.y, 7, dt);
    hips.position.z = damp(hips.position.z, this.rest.z + this.root.z, 7, dt);
    for (let i = 0; i < LIMBS.length; i++) {
      const name = LIMBS[i], b = this.aim[name], side = name.endsWith('L') ? -1 : 1;
      if (name === 'halo') continue;
      if (name.startsWith('grip')) this.euler.set(0, 0, -side * b.x * 1.2); // a hand at rest curls towards the thigh
      else this.euler.set(b.x, b.turn, b.out * side);
      this.rig.bones[i].quaternion.slerp(this.want.setFromEuler(this.euler), ease);
    }
  }
}

// --- Cloth ------------------------------------------------------------------------------------

const ACROSS = 13, DOWN = 14;

/** A mantle hung from the shoulders: points on strings, kept off the body, simulated in the world so that it trails. */
class Mantle {
  readonly mesh: THREE.Mesh;
  private readonly now = new Float64Array(ACROSS * DOWN * 3);
  private readonly was = new Float64Array(ACROSS * DOWN * 3);
  private readonly normals: THREE.BufferAttribute;
  private readonly places: THREE.BufferAttribute;
  private readonly inverse = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly ends = Array.from({ length: 8 }, () => new THREE.Vector3());
  private fresh = true;

  constructor(private readonly group: THREE.Group, private readonly chest: THREE.Bone, private readonly body: readonly [THREE.Bone, THREE.Bone, number][]) {
    const geometry = new THREE.PlaneGeometry(1, 1, ACROSS - 1, DOWN - 1), colors = new Float32Array(ACROSS * DOWN * 3), c = new THREE.Color();
    for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) {
      const hem = j === DOWN - 1 || i === 0 || i === ACROSS - 1;
      c.set(hem ? COPPER : PLUM).multiplyScalar(hem ? 0.6 : 0.62 + 0.3 * Math.abs(Math.sin(i * 1.9)));
      c.toArray(colors, (j * ACROSS + i) * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.6);
    this.places = geometry.attributes.position as THREE.BufferAttribute;
    this.normals = geometry.attributes.normal as THREE.BufferAttribute;
    this.places.setUsage(THREE.DynamicDrawUsage); this.normals.setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }));
    this.mesh.castShadow = true;
  }

  /** Where the top row is sewn on, in the chest's own space: over both shoulders and round the back. */
  private seam(i: number, out: THREE.Vector3): THREE.Vector3 {
    const a = (i / (ACROSS - 1) - 0.5) * 2, side = Math.abs(a);
    return out.set(Math.sin(a * 1.45) * 0.262, 0.235 + 0.035 * (1 - side), 0.155 - side ** 2.4 * 0.2).applyMatrix4(this.chest.matrixWorld);
  }

  update(elapsed: number, dt: number): void {
    const { now, was, v } = this, step = Math.min(dt, 1 / 30), scale = this.group.matrixWorld.getMaxScaleOnAxis();
    this.seam(6, v);
    // Moved further than anybody runs in a frame: it was placed, not carried.
    if (Math.hypot(v.x - now[18], v.y - now[19], v.z - now[20]) > 4 * scale) this.fresh = true;
    if (this.fresh) for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) {
      const k = (j * ACROSS + i) * 3, spread = 1 + j * 0.06;
      v.set(((i / (ACROSS - 1)) - 0.5) * 0.52 * spread, 0.24 - j * 0.1, 0.16 + j * 0.012).applyMatrix4(this.chest.matrixWorld);
      now[k] = was[k] = v.x; now[k + 1] = was[k + 1] = v.y; now[k + 2] = was[k + 2] = v.z;
    }
    this.fresh = false;
    const e = this.group.matrixWorld.elements, floor = e[13] + 0.03 * scale, fall = 9 * step * step * scale;
    for (let j = 1; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) {
      const k = (j * ACROSS + i) * 3, gust = Math.sin(elapsed * 1.7 + i * 0.5 + j * 0.35) * 0.5 + Math.sin(elapsed * 2.9 - j * 0.6) * 0.3;
      for (let a = 0; a < 3; a++) {
        const move = clamp((now[k + a] - was[k + a]) * 0.965, -0.35, 0.35);
        was[k + a] = now[k + a];
        // Column z of the group points out of his back: the wind lifts the cloth that way.
        now[k + a] += move + (a === 1 ? -fall : 0) + e[8 + a] * gust * fall * 0.16 * (j / DOWN);
      }
    }
    for (let i = 0; i < this.body.length; i++) {
      this.ends[i * 2].setFromMatrixPosition(this.body[i][0].matrixWorld); this.ends[i * 2 + 1].setFromMatrixPosition(this.body[i][1].matrixWorld);
    }
    const drop = 0.108 * scale;
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < ACROSS; i++) { this.seam(i, v); now[i * 3] = v.x; now[i * 3 + 1] = v.y; now[i * 3 + 2] = v.z; }
      for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) {
        const k = j * ACROSS + i;
        if (j) this.tie(k - ACROSS, k, drop, j === 1);
        if (j && i) this.tie(k - 1, k, (0.052 + j * 0.0052) * scale, false);
      }
      for (let k = ACROSS; k < ACROSS * DOWN; k++) this.clear(k * 3, floor, scale);
    }
    this.write();
  }

  private tie(a: number, b: number, rest: number, held: boolean): void {
    const p = this.now, i = a * 3, k = b * 3, x = p[k] - p[i], y = p[k + 1] - p[i + 1], z = p[k + 2] - p[i + 2], long = Math.sqrt(x * x + y * y + z * z) || 1e-6;
    const pull = (long - rest) / long, mine = held ? 1 : 0.5, theirs = held ? 0 : 0.5;
    p[i] += x * pull * theirs; p[i + 1] += y * pull * theirs; p[i + 2] += z * pull * theirs;
    p[k] -= x * pull * mine; p[k + 1] -= y * pull * mine; p[k + 2] -= z * pull * mine;
  }

  /** Pushes a point out of the trunk and legs, and up off the floor. */
  private clear(k: number, floor: number, scale: number): void {
    const p = this.now;
    for (let i = 0; i < this.body.length; i++) {
      const a = this.ends[i * 2], b = this.ends[i * 2 + 1], r = this.body[i][2] * scale, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const t = clamp(((p[k] - a.x) * dx + (p[k + 1] - a.y) * dy + (p[k + 2] - a.z) * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1);
      const x = p[k] - a.x - dx * t, y = p[k + 1] - a.y - dy * t, z = p[k + 2] - a.z - dz * t, d = Math.sqrt(x * x + y * y + z * z);
      if (d < r && d > 1e-6) { const out = r / d - 1; p[k] += x * out; p[k + 1] += y * out; p[k + 2] += z * out; }
    }
    if (p[k + 1] < floor) p[k + 1] = floor;
  }

  private write(): void {
    const m = this.inverse.copy(this.group.matrixWorld).invert().elements, p = this.now, at = this.places.array as Float32Array, n = this.normals.array as Float32Array;
    for (let k = 0; k < p.length; k += 3) for (let a = 0; a < 3; a++) at[k + a] = m[a] * p[k] + m[4 + a] * p[k + 1] + m[8 + a] * p[k + 2] + m[12 + a];
    for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) {
      const k = (j * ACROSS + i) * 3, l = (j * ACROSS + Math.max(0, i - 1)) * 3, r = (j * ACROSS + Math.min(ACROSS - 1, i + 1)) * 3, u = (Math.max(0, j - 1) * ACROSS + i) * 3, d = (Math.min(DOWN - 1, j + 1) * ACROSS + i) * 3;
      const ax = at[r] - at[l], ay = at[r + 1] - at[l + 1], az = at[r + 2] - at[l + 2], bx = at[u] - at[d], by = at[u + 1] - at[d + 1], bz = at[u + 2] - at[d + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, long = Math.sqrt(x * x + y * y + z * z) || 1;
      n[k] = x / long; n[k + 1] = y / long; n[k + 2] = z / long;
    }
    this.places.needsUpdate = this.normals.needsUpdate = true;
  }

  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

// --- The Pale Regent --------------------------------------------------------------------------

/** Where the crack in his face runs, as x for a height. */
const crack = (y: number) => -0.02 + Math.sin(y * 71) * 0.006 + Math.sin(y * 173 + 1) * 0.004;

/** A calm porcelain face with closed eyes, broken from the hairline to the jaw. */
function regentHead(): THREE.BufferGeometry {
  const { ball, block, limb } = solid, soft = blend(0.03,
    ball([0, 1.795, 0.012], 0.094), limb([0, 1.8, -0.012], [0, 1.708, -0.022], 0.09, 0.066), ball([0, 1.672, -0.05], 0.03),
    limb([0, 1.785, -0.09], [0, 1.742, -0.112], 0.008, 0.013), limb([-0.045, 1.802, -0.076], [0.045, 1.802, -0.076], 0.014),
    ball([0.046, 1.738, -0.058], 0.032), ball([-0.046, 1.738, -0.058], 0.032));
  const lids = blend(0.006, ball([0.034, 1.772, -0.072], 0.0175), ball([-0.034, 1.772, -0.072], 0.0175), limb([-0.017, 1.708, -0.086], [0.017, 1.708, -0.086], 0.0065), limb([-0.013, 1.698, -0.084], [0.013, 1.698, -0.084], 0.0065));
  const sockets = blend(0.01, block([0.034, 1.777, -0.105], [0.021, 0.012, 0.02], 0.01), block([-0.034, 1.777, -0.105], [0.021, 0.012, 0.02], 0.01));
  return mould((x, y, z) => Math.min(Math.max(soft(x, y, z), -sockets(x, y, z)), lids(x, y, z)),
    [-0.12, 1.63, -0.14], [0.12, 1.9, 0.12], 0.0084, (x, y, z) => {
      if (z < 0.01 && Math.abs(x - crack(y)) < 0.0056) return EMBER;
      if (z > 0.035) return INK;
      return Math.abs(y - 1.7715) < 0.0028 && Math.abs(Math.abs(x) - 0.034) < 0.02 && z < -0.07 ? SOOT : BONE;
    });
}

function regentGeometry(): THREE.BufferGeometry {
  const rig = new Rig(BODY);
  rig.add('head', 0, regentHead());
  rig.add('neck', 0.5, lames([0, 1.68, 0.02, 0.05, 0.052], [0, 1.54, 0.02, 0.066, 0.066], 4, 0.004, INK, COPPER));
  // Trunk: bands of plate that narrow to the waist, with a keeled breast over them.
  rig.add('chest', 0.75, shell([[0, 1.6, 0.02, 0.07, 0.07], [0, 1.575, 0.015, 0.15, 0.1], [0, 1.53, 0.005, 0.195, 0.128, 2.3], [0, 1.44, -0.005, 0.2, 0.142, 2.4], [0, 1.36, -0.002, 0.178, 0.13, 2.3], [0, 1.31, 0, 0.158, 0.112, 2.2], [0, 1.3, 0, 0.15, 0.104, 2.2]], (r) => (r === 5 ? COPPER : INK), 20));
  rig.add('spine', 0.75, lames([0, 1.33, 0.005, 0.146, 0.1], [0, 1.06, 0.005, 0.132, 0.096], 5, 0.008, INK, COPPER, 16));
  rig.add('chest', 1, bar([[-0.02, 1.585, -0.085], [-0.004, 1.5, -0.136], [-0.026, 1.43, -0.15], [0.006, 1.36, -0.138], [-0.01, 1.315, -0.118]], 0.0055, EMBER, 4, 9));
  for (const [y, x] of [[1.5, 0.1], [1.43, -0.12], [1.375, 0.09]]) rig.add('chest', 1, bar([[-0.015, y, -0.138], [x * 0.5, y + 0.02, -0.141], [x, y + 0.012, -0.12]], 0.0035, EMBER, 4, 4));
  // Collar: a split fan behind the head.
  both((side) => {
    const row = (t: number, up: number): P3[] => {
      const a = 0.35 + t * 1.75, r = 0.13 + up * 0.075, x = side * Math.sin(a) * r, z = 0.03 - Math.cos(a) * r * 0.95, y = 1.55 + up * (0.05 + 0.2 * t), th = 0.006;
      return [[x, y, z], [x * (1 + th / r), y, z + th]];
    };
    const strip: P3[][] = [];
    for (let i = 0; i <= 9; i++) strip.push([...row(i / 9, 0), row(i / 9, 0.9)[1], row(i / 9, 1)[1], row(i / 9, 1)[0], row(i / 9, 0.9)[0]]);
    rig.add('chest', 0.7, skin(strip, (_r, c) => (c === 2 || c === 3 || c === 4 ? COPPER : c === 5 ? PLUM : INK)));
  });
  // Belt, faulds and a long front plate.
  rig.add('hips', 0.9, shell([[0, 1.09, 0.005, 0.148, 0.112, 2.3], [0, 1.075, 0.005, 0.158, 0.122, 2.3], [0, 1.035, 0.005, 0.162, 0.126, 2.3], [0, 1.02, 0.005, 0.152, 0.116, 2.3]], COPPER, 18));
  rig.add('hips', 0.7, lames([0, 1.04, 0.005, 0.148, 0.112, 2.4], [0, 0.82, 0.01, 0.188, 0.15, 2.4], 4, 0.012, INK, COPPER, 18));
  rig.add('hips', 1, dye(new THREE.OctahedronGeometry(0.03).scale(1, 1.3, 0.6).translate(0, 1.055, -0.128), EMBER));
  const tab = (y: number, w: number, z: number): P3[] => [[-w, y, z], [0, y - 0.012, z - 0.012], [w, y, z], [w, y, z + 0.008], [0, y, z], [-w, y, z + 0.008]];
  rig.add('hips', 0.35, skin([tab(1.03, 0.05, -0.128), tab(0.86, 0.062, -0.168), tab(0.68, 0.07, -0.178), tab(0.5, 0.062, -0.17), tab(0.42, 0.012, -0.166)], (r, c) => (c === 0 || c === 1 ? (r === 3 ? COPPER : PLUM) : COPPER)));
  both((side, n) => {
    const x = side * 0.1, k = side * 0.115;
    rig.add('thigh' + n, 0.7, shell([[x, 0.98, 0, 0.082, 0.09], [x * 1.04, 0.85, -0.002, 0.088, 0.094], [k, 0.66, -0.004, 0.07, 0.076], [k, 0.54, -0.004, 0.056, 0.062]], INK, 14));
    rig.add('shin' + n, 0.9, shell([[k, 0.6, -0.018, 0.03, 0.03], [k, 0.565, -0.022, 0.056, 0.062], [k, 0.52, -0.024, 0.062, 0.068], [k, 0.47, -0.012, 0.052, 0.056]], COPPER, 12));
    rig.add('shin' + n, 0.7, shell([[k, 0.52, 0, 0.056, 0.06], [k, 0.4, 0.008, 0.063, 0.07], [k, 0.24, 0.004, 0.05, 0.055], [side * 0.12, 0.12, 0, 0.046, 0.052], [side * 0.12, 0.09, 0, 0.05, 0.056]], (r) => (r === 3 ? COPPER : INK), 14));
    rig.add('shin' + n, 1, bar([[k, 0.48, -0.075], [k, 0.32, -0.073], [side * 0.12, 0.13, -0.056]], 0.008, COPPER, 4, 4));
    const sole = (z: number, w: number, h: number): P3[] => Array.from({ length: 10 }, (_, c): P3 => { const a = (c / 10) * Math.PI * 2; return [side * 0.122 + Math.sin(a) * w, Math.max(0.004, 0.03 + Math.cos(a) * h), z]; });
    rig.add('foot' + n, 0.75, skin([sole(0.078, 0.028, 0.035), sole(0.05, 0.044, 0.075), sole(-0.03, 0.048, 0.07), sole(-0.11, 0.05, 0.042), sole(-0.165, 0.036, 0.024), sole(-0.215, 0.006, 0.006)], (r) => (r === 3 ? COPPER : INK)));
    // Arms
    const a = side * 0.232, f = side * 0.247;
    rig.add('arm' + n, 0.6, shell([[side * 0.215, 1.545, 0.01, 0.04, 0.05], [side * 0.225, 1.5, 0.01, 0.062, 0.068], [a, 1.38, 0.012, 0.055, 0.06], [f, 1.24, 0.014, 0.044, 0.048], [f, 1.2, 0.014, 0.04, 0.044]], PLUM, 12));
    rig.add('fore' + n, 0.9, shell([[f, 1.262, 0.024, 0.024, 0.024], [f, 1.235, 0.026, 0.05, 0.052], [f, 1.195, 0.022, 0.046, 0.05]], COPPER, 12));
    rig.add('fore' + n, 0.75, lames([f, 1.21, 0.012, 0.044, 0.05], [side * 0.25, 0.965, 0.002, 0.036, 0.04], 4, 0.006, INK, COPPER, 12));
    hand(rig, side, n, INK, COPPER);
  });
  // One great shoulder of swept plates; the other lies under the mantle.
  for (let i = 0; i < 4; i++) rig.add('armR', 0.85, shell([[0.24, 1.6 - i * 0.052, 0.01, 0.03, 0.034], [0.262 + i * 0.004, 1.585 - i * 0.052, 0.01, 0.092 - i * 0.004, 0.102 - i * 0.004], [0.272 + i * 0.004, 1.535 - i * 0.052, 0.01, 0.102 - i * 0.005, 0.112 - i * 0.005], [0.27 + i * 0.004, 1.526 - i * 0.052, 0.01, 0.094 - i * 0.005, 0.104 - i * 0.005]], (r) => (r === 2 ? COPPER : INK), 14));
  for (let i = 0; i < 3; i++) rig.add('armR', 0.6, shard(0.2 - i * 0.045, 0.02, SOOT, EMBER).rotateZ(-0.75 - i * 0.25).translate(0.3 + i * 0.022, 1.615 - i * 0.04, 0.03 + i * 0.02));
  rig.add('armL', 0.85, shell([[-0.23, 1.585, 0.01, 0.03, 0.034], [-0.246, 1.565, 0.01, 0.08, 0.09], [-0.256, 1.5, 0.01, 0.086, 0.096], [-0.252, 1.49, 0.01, 0.078, 0.088]], (r) => (r === 2 ? COPPER : INK), 14));
  // Seven splinters of black glass hang behind him in place of a crown.
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.36, long = 0.23 - Math.abs(i - 3) * 0.028;
    rig.add('halo', 0.5, shard(long, 0.022, SOOT, EMBER).rotateZ(-a).translate(Math.sin(a) * 0.225, 1.78 + Math.cos(a) * 0.225, 0.16));
  }
  return rig.geometry();
}

export const buildRegent = (): Figure => {
  const rig = new Rig(BODY), geometry = regentGeometry(), material = armourMaterial(), group = new THREE.Group(), actor = new Actor(rig), mesh = rig.mesh(geometry, material);
  const mantle = new Mantle(group, rig.bone('chest'), [[rig.bone('hips'), rig.bone('chest'), 0.225], [rig.bone('chest'), rig.bone('neck'), 0.17], [rig.bone('thighR'), rig.bone('shinR'), 0.17], [rig.bone('thighL'), rig.bone('shinL'), 0.17]]);
  group.add(mesh, mantle.mesh);
  const halo = rig.bone('halo'), high = halo.position.y;
  return {
    group,
    pose: (next) => actor.pose(next),
    update(elapsed, dt) {
      actor.update(elapsed, dt);
      halo.position.y = high + Math.sin(elapsed * 1.3) * 0.012;
      halo.rotation.z = Math.sin(elapsed * 0.6) * 0.09;
      group.updateWorldMatrix(true, true);
      mantle.update(elapsed, dt);
    },
    dispose() { geometry.dispose(); material.dispose(); mantle.dispose(); mesh.skeleton.dispose(); },
  };
};

// --- His puppets ------------------------------------------------------------------------------

/** Jointed dolls of bone and copper with nothing inside but a coal. */
function hollowGeometry(): THREE.BufferGeometry {
  const rig = new Rig(BODY), ballAt = (x: number, y: number, z: number, r: number) => dye(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), COPPER);
  rig.add('head', 0.1, shell([[0, 1.93, 0.02, 0.012, 0.012], [0, 1.915, 0.014, 0.05, 0.055], [0, 1.86, 0.004, 0.086, 0.094], [0, 1.79, 0, 0.088, 0.098], [0, 1.73, -0.006, 0.066, 0.08], [0, 1.68, -0.016, 0.036, 0.05], [0, 1.665, -0.02, 0.012, 0.016]], BONE, 16));
  rig.add('head', 1, bar([[0, 1.885, -0.083], [0, 1.82, -0.101], [0, 1.75, -0.094], [0, 1.715, -0.082]], 0.0075, LAMP, 4, 5));
  rig.add('head', 1, skin([[1.955, 0.055], [1.9, 0.12], [1.8, 0.115]].map(([y, z]): P3[] => [[0.004, y, z], [0.004, y - 0.02, z - 0.06], [-0.004, y - 0.02, z - 0.06], [-0.004, y, z]]), COPPER));
  rig.add('neck', 1, bar([[0, 1.55, 0.02], [0, 1.68, 0.01]], 0.02, COPPER, 6), ballAt(0, 1.62, 0.015, 0.03));
  // Ribs, open to the coal behind them.
  for (let i = 0; i < 4; i++) {
    const y = 1.5 - i * 0.06, w = [0.15, 0.165, 0.15, 0.12][i];
    both((side) => rig.add('chest', 0.1, bar([[side * 0.012, y + 0.02, 0.085], [side * w * 0.9, y + 0.015, 0.05], [side * w, y - 0.01, -0.03], [side * w * 0.45, y - 0.035, -0.1], [side * 0.02, y - 0.03, -0.112]], 0.0115, BONE, 5, 6)));
  }
  rig.add('chest', 0.1, bar([[0, 1.5, -0.112], [0, 1.27, -0.108]], 0.014, BONE, 5), bar([[-0.2, 1.525, 0.012], [0, 1.555, -0.02], [0.2, 1.525, 0.012]], 0.021, BONE, 6, 5));
  rig.add('chest', 1, dye(new THREE.IcosahedronGeometry(0.052, 1).translate(0, 1.4, -0.015), LAMP), bar([[0, 1.55, 0.085], [0, 1.4, 0.09], [0, 1.27, 0.06]], 0.018, COPPER, 5, 3));
  rig.add('spine', 1, bar([[0, 1.29, 0.05], [0, 1.18, 0.025], [0, 1.05, 0.02]], 0.022, COPPER, 6, 3), ballAt(0, 1.2, 0.03, 0.034), ballAt(0, 1.12, 0.022, 0.034));
  rig.add('hips', 0.1, shell([[0, 1.075, 0.01, 0.06, 0.05], [0, 1.04, 0.005, 0.125, 0.078], [0, 0.985, 0.002, 0.13, 0.08], [0, 0.93, 0, 0.05, 0.05]], BONE, 12));
  both((side, n) => {
    const x = side * 0.1, k = side * 0.115, f = side * 0.247;
    rig.add('thigh' + n, 0.1, shell([[x, 0.93, 0, 0.03, 0.03], [x, 0.87, 0, 0.052, 0.056], [k, 0.68, 0, 0.044, 0.046], [k, 0.56, 0, 0.026, 0.026]], BONE, 9));
    rig.add('thigh' + n, 1, ballAt(x, 0.955, 0, 0.04)); rig.add('shin' + n, 1, ballAt(k, 0.52, -0.004, 0.036));
    rig.add('shin' + n, 0.1, shell([[k, 0.49, 0, 0.026, 0.028], [k, 0.4, 0.004, 0.046, 0.05], [side * 0.12, 0.2, 0.002, 0.028, 0.03], [side * 0.12, 0.12, 0, 0.02, 0.02]], BONE, 9));
    rig.add('foot' + n, 1, ballAt(side * 0.12, 0.1, 0.005, 0.026));
    rig.add('foot' + n, 0.1, skin([[0.05, 0.02, 0.03], [0.01, 0.034, 0.05], [-0.09, 0.036, 0.03], [-0.17, 0.014, 0.012]].map(([z, w, h]): P3[] => Array.from({ length: 7 }, (_, c): P3 => { const a = (c / 7) * Math.PI * 2; return [side * 0.12 + Math.sin(a) * w, Math.max(0.004, 0.034 + Math.cos(a) * h), z]; })), BONE));
    rig.add('arm' + n, 1, ballAt(side * 0.225, 1.51, 0.01, 0.043)); rig.add('fore' + n, 1, ballAt(f, 1.21, 0.015, 0.031));
    rig.add('arm' + n, 0.1, shell([[side * 0.232, 1.475, 0.01, 0.026, 0.028], [side * 0.236, 1.4, 0.012, 0.038, 0.042], [f, 1.24, 0.014, 0.022, 0.022]], BONE, 8));
    rig.add('fore' + n, 0.1, shell([[f, 1.185, 0.015, 0.022, 0.022], [f, 1.12, 0.012, 0.036, 0.04], [side * 0.25, 0.97, 0, 0.02, 0.022]], BONE, 8));
    rig.add('hand' + n, 1, ballAt(side * 0.25, 0.95, 0, 0.022));
    rig.add('hand' + n, 0.1, shell([[side * 0.25, 0.935, 0, 0.014, 0.02], [side * 0.25, 0.89, 0, 0.018, 0.036], [side * 0.25, 0.86, 0, 0.014, 0.032]], BONE, 7));
    for (const z of [-0.026, 0, 0.026]) rig.add('grip' + n, 1, shard(0.13, 0.008, COPPER, COPPER).rotateZ(Math.PI - side * 0.12).translate(side * 0.25, 0.85, z));
  });
  // What is left of a uniform: shoulder caps, a cracked breastplate half and a torn skirt.
  both((side, n) => rig.add('arm' + n, 0.7, shell([[side * 0.23, 1.585, 0.01, 0.02, 0.024], [side * 0.245, 1.57, 0.01, 0.066, 0.074], [side * 0.255, 1.5, 0.01, 0.076, 0.084], [side * 0.25, 1.494, 0.01, 0.068, 0.076]], (r) => (r === 2 ? COPPER : INK), 10)));
  rig.add('hips', 0.9, shell([[0, 1.075, 0.005, 0.12, 0.08], [0, 1.065, 0.005, 0.138, 0.092], [0, 1.035, 0.005, 0.14, 0.094], [0, 1.025, 0.005, 0.125, 0.082]], COPPER, 12));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, s = Math.sin(a), c = -Math.cos(a), long = [0.36, 0.2, 0.42, 0.26, 0.4, 0.44, 0.24, 0.38, 0.18][i], w = 0.052;
    const at = (y: number, out: number, k: number): P3[] => [-1, 1].flatMap((e): P3[] => [[s * out + -c * e * w * k, y, c * out * 0.72 + s * e * w * k], [s * (out - 0.004) + -c * e * w * k, y, c * (out - 0.004) * 0.72 + s * e * w * k]]);
    const order = (p: P3[]): P3[] => [p[0], p[2], p[3], p[1]];
    rig.add('hips', 0, skin([order(at(1.05, 0.135, 1)), order(at(1.05 - long * 0.6, 0.165, 0.95)), order(at(1.05 - long, 0.175, 0.15))], i % 3 ? PLUM : INK));
  }
  return rig.geometry();
}

/** Every puppet on stage shares one body; the last to leave frees it. */
const troupe = { count: 0, geometry: null as THREE.BufferGeometry | null, material: null as THREE.MeshStandardMaterial | null };
export const buildPuppet = (): Figure => {
  if (!troupe.count++) { troupe.geometry = hollowGeometry(); troupe.material = armourMaterial(); }
  const rig = new Rig(BODY), group = new THREE.Group(), actor = new Actor(rig), mesh = rig.mesh(troupe.geometry!, troupe.material!), head = rig.bone('head');
  group.add(mesh);
  let gone = false;
  return {
    group,
    pose: (next) => actor.pose(next),
    update(elapsed, dt) {
      actor.update(elapsed, dt);
      // A tic, now and then: clockwork that does not quite fit.
      head.rotation.z += Math.max(0, Math.sin(elapsed * 2.3 + group.id) - 0.985) * 108 * dt;
    },
    dispose() {
      if (gone) return;
      gone = true; mesh.skeleton.dispose();
      if (!--troupe.count) { troupe.geometry!.dispose(); troupe.material!.dispose(); troupe.geometry = troupe.material = null; }
    },
  };
};

// --- Relics -----------------------------------------------------------------------------------

/** What each relic is called and the light it gives. */
export const RELICS: Record<StoneKind, { name: string; color: string; deep: string }> = {
  star: { name: 'the Waystar', color: STONE_COLOR.star, deep: '#2b6f9c' },
  glass: { name: 'the Slow Glass', color: STONE_COLOR.glass, deep: '#8a4210' },
  seam: { name: 'the Seam', color: STONE_COLOR.seam, deep: '#1f8f86' },
  coal: { name: 'the First Coal', color: STONE_COLOR.coal, deep: '#5a0d08' },
  knot: { name: 'the Knot', color: STONE_COLOR.knot, deep: '#0c6a5c' },
  breath: { name: 'the Last Breath', color: STONE_COLOR.breath, deep: '#4a2f9e' },
};

function relicGeometry(kind: StoneKind): THREE.BufferGeometry {
  const facet = (g: THREE.BufferGeometry) => { const flat = g.index ? g.toNonIndexed() : g; for (const n of ['uv', 'normal']) flat.deleteAttribute(n); return flat; };
  const turned = (rows: number[][], sides: number) => facet(new THREE.LatheGeometry(rows.map(([x, y]) => new THREE.Vector2(x, y)), sides));
  let shape: THREE.BufferGeometry;
  if (kind === 'star') {
    // Six long points, the upright pair longest, on a small waist.
    shape = facet(new THREE.OctahedronGeometry(0.022, 1));
    const p = shape.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const up = Math.abs(p.getY(i)), tip = Math.max(Math.abs(p.getX(i)), up, Math.abs(p.getZ(i))) > 0.0219, s = tip ? (up > 0.02 ? 2.35 : 1.75) : 0.62;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
    }
  } else if (kind === 'glass') shape = turned([[0, -0.05], [0.026, -0.044], [0.03, -0.03], [0.006, 0], [0.03, 0.03], [0.026, 0.044], [0, 0.05]], 7);
  else if (kind === 'seam') {
    shape = new THREE.CylinderGeometry(0.024, 0.024, 0.1, 3, 10);
    const p = shape.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = y * 22, s = 1 - (y / 0.062) ** 2 * 0.75, x = p.getX(i), z = p.getZ(i); p.setXYZ(i, (x * Math.cos(a) - z * Math.sin(a)) * s, y, (x * Math.sin(a) + z * Math.cos(a)) * s); }
    shape = facet(shape);
  } else if (kind === 'coal') {
    shape = facet(new THREE.IcosahedronGeometry(0.042, 1));
    const p = shape.attributes.position;
    for (let i = 0; i < p.count; i++) { const n = 0.86 + 0.22 * Math.sin(p.getX(i) * 131 + p.getY(i) * 77 + p.getZ(i) * 191); p.setXYZ(i, p.getX(i) * n * 1.1, p.getY(i) * n, p.getZ(i) * n * 0.9); }
  } else if (kind === 'knot') shape = facet(new THREE.TorusKnotGeometry(0.026, 0.0095, 54, 5));
  else shape = turned([[0, -0.036], [0.018, -0.031], [0.028, -0.016], [0.026, 0], [0.015, 0.02], [0.006, 0.038], [0, 0.054]], 9);
  shape.computeVertexNormals();
  return shape;
}

const RELIC_VERTEX = /* glsl */ `
  varying vec3 vP, vN, vRay;
  void main() {
    vP = position; vN = normal;
    vRay = position - ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  }`;
/** Cut glass on the cheap: the eye's ray is bent at the facet and walked through a lattice of flaws. */
const RELIC_FRAGMENT = /* glsl */ `
  varying vec3 vP, vN, vRay;
  uniform vec3 uColor, uDeep; uniform float uTime, uKind;
  float flaw( vec3 c ) { return fract( sin( dot( c, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.5 ); }
  void main() {
    vec3 n = normalize( vN ), v = normalize( vRay ), into = refract( v, n, 0.62 ), r = into;
    float light = 0.0, face = 1.0 - max( 0.0, -dot( v, n ) );
    vec3 at = vP * 62.0;
    for ( int i = 0; i < 3; i++ ) { at += r * 0.9; vec3 c = floor( at + 0.5 ); light += pow( flaw( c ), 3.0 ) * 0.42; r = reflect( r, normalize( vec3( flaw( c ), flaw( c + 7.0 ), flaw( c + 13.0 ) ) - 0.5 ) ); }
    // How near the bent ray passes to the heart of it.
    vec3 miss = cross( vP, into ); float heart = exp( -dot( miss, miss ) * 5200.0 ), beat = 0.82 + 0.18 * sin( uTime * 2.1 + uKind );
    vec3 color = mix( uDeep, uColor, clamp( light + face * 0.35, 0.0, 1.0 ) ) * ( 0.55 + light );
    if ( uKind > 1.5 && uKind < 2.5 ) color = mix( color, 0.5 + 0.5 * cos( 6.28 * ( face * 1.3 + vP.y * 9.0 + vec3( 0.0, 0.33, 0.67 ) ) ), 0.55 );
    if ( uKind > 2.5 && uKind < 3.5 ) color = mix( vec3( 0.03, 0.02, 0.02 ), uColor * 3.2, smoothstep( 0.55, 0.95, light + 0.35 * sin( uTime * 1.4 + vP.x * 90.0 ) ) );
    color += uColor * heart * 1.9 * beat;
    vec3 bounce = reflect( v, n );
    color += vec3( 1.0 ) * ( pow( max( dot( bounce, vec3( 0.36, 0.84, 0.41 ) ), 0.0 ), 60.0 ) * 3.0 + pow( max( dot( bounce, vec3( -0.7, 0.5, -0.51 ) ), 0.0 ), 30.0 ) * 0.9 + pow( face, 4.0 ) * 0.5 );
    gl_FragColor = vec4( color, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** About 0.1 m across, centred on the origin. */
export const buildRelic = (kind: StoneKind): StoryModel => {
  const { color, deep } = RELICS[kind], order = Object.keys(RELICS).indexOf(kind), geometry = relicGeometry(kind), group = new THREE.Group();
  const uniforms = { uColor: { value: new THREE.Color(color) }, uDeep: { value: new THREE.Color(deep) }, uTime: { value: 0 }, uKind: { value: order } };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: RELIC_VERTEX, fragmentShader: RELIC_FRAGMENT });
  const glow = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vAt; void main() { vAt = position.xy; vec4 c = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); c.xy += position.xy * 0.13 * length( modelMatrix[ 0 ].xyz ); gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vAt; uniform vec3 uColor; uniform float uTime, uKind; void main() { float d = length( vAt ); float g = max( 0.0, 1.0 - d ); g = g * g * g;
      float ray = pow( max( 0.0, 1.0 - abs( vAt.x ) * 9.0 ), 2.0 ) + pow( max( 0.0, 1.0 - abs( vAt.y ) * 9.0 ), 2.0 );
      gl_FragColor = vec4( uColor * ( g * 0.55 + ray * max( 0.0, 1.0 - d ) * 0.12 ) * ( 0.85 + 0.15 * sin( uTime * 2.1 + uKind ) ), 1.0 ); }`,
  });
  const quad = new THREE.PlaneGeometry(2, 2), body = new THREE.Mesh(geometry, material), halo = new THREE.Mesh(quad, glow);
  body.frustumCulled = halo.frustumCulled = false;
  halo.renderOrder = 3;
  group.add(body, halo);
  return {
    group,
    update(elapsed) { uniforms.uTime.value = elapsed; body.rotation.y = elapsed * (0.35 + order * 0.06); },
    dispose() { geometry.dispose(); material.dispose(); glow.dispose(); quad.dispose(); },
  };
};

// --- The glove --------------------------------------------------------------------------------

/** A left-hand gauntlet around the origin, fingers toward -z, knuckles up. `setStones` fills its sockets; `clench` runs from 0 (open) to 1 (fist). */
export interface Gauntlet extends StoryModel { setStones(held: ReadonlySet<StoneKind>): void; clench(amount: number): void }

const FINGERS = [ // x, knuckle z, three lengths, thickness; the forefinger lies by the thumb, at +x
  [0.031, -0.05, 0.042, 0.027, 0.021, 0.0105], [0.0105, -0.055, 0.047, 0.031, 0.022, 0.011], [-0.0105, -0.052, 0.043, 0.029, 0.021, 0.0105], [-0.0305, -0.044, 0.034, 0.022, 0.019, 0.0095],
] as const;
const GLOVE: Joint[] = [['palm', null, 0, 0, 0], ['thumb0', 'palm', 0.036, -0.006, 0.012], ['thumb1', 'thumb0', 0.06, -0.012, -0.014], ['thumb2', 'thumb1', 0.073, -0.015, -0.041]];
FINGERS.forEach(([x, z, a, b], i) => GLOVE.push([`f${i}0`, 'palm', x, 0.004, z], [`f${i}1`, `f${i}0`, x, 0.004, z - a], [`f${i}2`, `f${i}1`, x, 0.004, z - a - b]));

/** A finger plate lying along -z, domed on top, with a raised copper hoop at the joint. */
function phalanx(x: number, y: number, z: number, long: number, r: number, tip: boolean): THREE.BufferGeometry[] {
  const at = (k: number, s: number): P3[] => Array.from({ length: 10 }, (_, c): P3 => { const a = (c / 10) * Math.PI * 2; return [x + Math.sin(a) * r * s, y + Math.cos(a) * r * s * (Math.cos(a) > 0 ? 1.08 : 0.86), z - k * long]; });
  return [
    skin(tip ? [at(0, 0.88), at(0.1, 1), at(0.55, 0.92), at(0.85, 0.66), at(1.02, 0.2)] : [at(-0.02, 0.86), at(0.1, 1.02), at(0.5, 0.92), at(0.86, 0.98), at(0.96, 0.84)], (_r, c) => (c === 0 || c === 9 ? GOLD : INK)),
    dye(new THREE.TorusGeometry(r * 0.98, r * 0.16, 5, 12).translate(x, y, z - long * 0.06), COPPER),
  ];
}

export const buildOrreryGlove = (): Gauntlet => {
  const rig = new Rig(GLOVE), group = new THREE.Group(), material = armourMaterial();
  const cross = (z: number, w: number, up: number, down: number, sq = 2.6): P3[] => Array.from({ length: 18 }, (_, c): P3 => { const a = (c / 18) * Math.PI * 2, s = Math.sin(a), k = Math.cos(a), p = 2 / sq; return [Math.sign(s) * Math.abs(s) ** p * w, Math.sign(k) * Math.abs(k) ** p * (k > 0 ? up : down), z]; });
  rig.add('palm', 0.85,
    skin([cross(0.052, 0.031, 0.026, 0.024), cross(0.03, 0.038, 0.027, 0.024), cross(-0.01, 0.045, 0.025, 0.022), cross(-0.04, 0.045, 0.021, 0.019), cross(-0.054, 0.042, 0.015, 0.014)], INK),
    // Cuff: a bell of ink enamel between gold lips.
    skin([cross(0.045, 0.03, 0.028, 0.026, 2), cross(0.06, 0.034, 0.034, 0.031, 2), cross(0.066, 0.036, 0.036, 0.033, 2), cross(0.12, 0.042, 0.042, 0.039, 2), cross(0.176, 0.05, 0.05, 0.047, 2), cross(0.184, 0.054, 0.054, 0.051, 2), cross(0.192, 0.052, 0.052, 0.049, 2)], (r, c) => (r < 2 || r > 3 ? GOLD : c % 3 === 0 ? COPPER : INK)));
  // Back of the hand: a little star chart in gold wire.
  for (const [x] of FINGERS) rig.add('palm', 1, bar([[x * 0.5, 0.0275, 0.04], [x * 0.85, 0.0275, 0], [x, 0.021, -0.044]], 0.0013, GOLD, 4, 4));
  rig.add('palm', 1, dye(new THREE.TorusGeometry(0.0155, 0.0015, 5, 24).rotateX(Math.PI / 2).translate(0, 0.0275, 0.004), GOLD), dye(new THREE.OctahedronGeometry(0.0075).scale(1, 0.55, 1).translate(0, 0.028, 0.004), LAMP));
  FINGERS.forEach(([x, z, a, b, c, r], i) => {
    rig.add('palm', 1, dye(new THREE.SphereGeometry(r * 1.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 0.0065, z + 0.003), GOLD));
    rig.add(`f${i}0`, 0.85, ...phalanx(x, 0.004, z, a, r, false)); rig.add(`f${i}1`, 0.85, ...phalanx(x, 0.004, z - a, b, r * 0.94, false)); rig.add(`f${i}2`, 0.85, ...phalanx(x, 0.004, z - a - b, c, r * 0.88, true));
  });
  const thumb = GLOVE.slice(1, 4).map(([, , x, y, z]): P3 => [x, y, z]).concat([[0.08, -0.017, -0.066]]);
  for (let i = 0; i < 3; i++) {
    const p = thumb[i], along = new THREE.Vector3(...thumb[i + 1]).sub(new THREE.Vector3(...p)), long = along.length(), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), along.normalize());
    rig.add(`thumb${i}`, 0.85, ...phalanx(0, 0, 0, long, 0.0135 - i * 0.0012, i === 2).map((g) => g.applyQuaternion(turn).translate(...p)));
  }
  const geometry = rig.geometry();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.3);
  const glove = rig.mesh(geometry, material);

  // The orrery: hoops round the wrist, tilted against each other, with six cups for the relics.
  const kinds = Object.keys(RELICS) as StoneKind[], ringRadius = 0.078, orrery = new THREE.Group(), pieces: THREE.BufferGeometry[] = [];
  const hoop = (r: number, tube: number, tilt: number) => dye(new THREE.TorusGeometry(r, tube, 6, 60).rotateX(tilt), GOLD);
  pieces.push(hoop(ringRadius, 0.0026, 0), hoop(ringRadius - 0.008, 0.0016, 0.16), hoop(ringRadius - 0.008, 0.0016, -0.16));
  kinds.forEach((_, i) => {
    const a = (i / 6) * Math.PI * 2, x = Math.sin(a) * (ringRadius + 0.004), y = Math.cos(a) * (ringRadius + 0.004);
    pieces.push(dye(new THREE.TorusGeometry(0.0085, 0.0018, 5, 12).rotateX(Math.PI / 2).rotateZ(-a).translate(x, y, 0), COPPER));
    for (let k = 0; k < 3; k++) { const b = (k / 3) * 6.283, c = Math.cos(b), s = Math.sin(b); pieces.push(bar([[c * 0.008, 0, s * 0.008], [c * 0.0115, 0.009, s * 0.0115], [c * 0.007, 0.017, s * 0.007]], 0.0012, GOLD, 4, 3).rotateZ(-a).translate(x, y, 0)); }
  });
  for (const p of pieces) p.setAttribute('metal', new THREE.BufferAttribute(new Float32Array(p.attributes.position.count).fill(1), 1));
  const hoops = mergeGeometries(pieces)!;
  pieces.forEach((p) => p.dispose());
  orrery.add(new THREE.Mesh(hoops, material));
  orrery.position.z = 0.122;
  group.add(glove, orrery);
  const stones = kinds.map((kind, i) => {
    const stone = buildRelic(kind), a = (i / 6) * Math.PI * 2;
    stone.group.scale.setScalar(0.3);
    stone.group.position.set(Math.sin(a) * (ringRadius + 0.016), Math.cos(a) * (ringRadius + 0.016), 0);
    stone.group.rotation.z = -a;
    stone.group.visible = false;
    orrery.add(stone.group);
    return stone;
  });
  let want = 0, now = 0, spin = 0, held = 0;
  return {
    group,
    setStones(set) { held = 0; kinds.forEach((kind, i) => { stones[i].group.visible = set.has(kind); if (set.has(kind)) held++; }); },
    clench(amount) { want = clamp(amount, 0, 1); },
    update(elapsed, dt) {
      now = damp(now, want, 14, dt);
      for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) {
        // The little finger leads, as it does when a hand closes.
        const t = clamp(now * 1.25 - (3 - i) * 0.08, 0, 1), rest = 0.1 + i * 0.025;
        glove.skeleton.bones[4 + i * 3 + k].rotation.set(-(rest + t * (k === 0 ? 1.45 : k === 1 ? 1.62 : 1.05)), k ? 0 : (1.5 - i) * -0.05 * (1 - t), 0);
      }
      glove.skeleton.bones[1].rotation.set(-0.35 * now, 0.55 * now, 0); glove.skeleton.bones[2].rotation.set(-0.25 * now, 0.75 * now, 0); glove.skeleton.bones[3].rotation.set(0, 0.7 * now, 0);
      // The more it holds, and the tighter the fist, the faster it turns.
      spin += dt * (0.1 + held * 0.07 + now * held * 0.5);
      orrery.rotation.z = spin;
      for (const stone of stones) if (stone.group.visible) stone.update(elapsed, dt);
    },
    dispose() { geometry.dispose(); hoops.dispose(); material.dispose(); stones.forEach((s) => s.dispose()); glove.skeleton.dispose(); },
  };
};

// --- Portals ----------------------------------------------------------------------------------

/** An upright ring of torn space, `radius` metres, standing on the ground. `open` runs from 0 to 1. */
export interface Portal extends StoryModel { open(amount: number): void }
export const buildPortal = (color: string, radius: number): Portal => {
  const uniforms = { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uOpen: { value: 1 }, uRadius: { value: radius } };
  const NOISE = /* glsl */ `
    float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
    float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + 1.0 ), f.x ), f.y ); }
    float around( float a, float n, float t ) { return vn( vec2( cos( a ), sin( a ) ) * n + t ); }`;
  const hole = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec3 vP, vRay; void main() { vP = position; vRay = position - ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vRay; uniform vec3 uColor; uniform float uTime, uOpen, uRadius; ${NOISE}
      void main() {
        vec2 at = vP.xy / uRadius; float r = length( at ), a = atan( at.y, at.x );
        // A torn edge: slow ragged tongues with quick splinters over them.
        float edge = uOpen * ( 0.80 + 0.13 * around( a, 2.6, uTime * 0.35 ) + 0.07 * around( a, 11.0, -uTime * 0.9 ) );
        float inside = smoothstep( edge, edge - 0.012, r );
        vec3 d = normalize( vRay ); d.z = max( abs( d.z ), 0.02 );
        // Where the eye's ray meets the throat behind the tear, or misses it and runs on to the sky at its end.
        float A = dot( d.xy, d.xy ) + 1e-5, B = dot( at, d.xy ), C = r * r - 1.02;
        float depth = ( -B + sqrt( max( 0.0, B * B - A * C ) ) ) / A, far = min( depth * d.z, 40.0 ); vec2 wall = at + d.xy * depth;
        float turn = atan( wall.y, wall.x ) + far * 0.34 - uTime * 0.12;
        vec2 grain = vec2( cos( turn ), sin( turn ) ) * 3.2;
        float veil = vn( grain + vec2( far * 1.5 - uTime * 1.1, far * 0.7 ) ) * 0.62 + vn( grain * 3.1 + vec2( far * 3.2 - uTime * 2.3, 0.0 ) ) * 0.38;
        float thread = pow( abs( sin( turn * 9.0 + veil * 5.0 ) ), 22.0 );
        vec3 throat = uColor * ( pow( veil, 2.4 ) * 1.5 + thread * 0.55 * veil ) + vec3( 0.9, 0.95, 1.0 ) * pow( veil, 9.0 ) * 2.0;
        throat *= exp( -far * 0.28 );
        // The place at the other end: stars and a glow, too far off to shift as you move.
        vec2 sky = d.xy / d.z, cell = floor( sky * 26.0 ), off = fract( sky * 26.0 ) - 0.5; float seed = h21( cell );
        float star = smoothstep( 0.2, 0.0, length( off - ( vec2( h21( cell + 3.0 ), h21( cell + 9.0 ) ) - 0.5 ) * 0.6 ) ) * step( 0.82, seed );
        vec3 beyond = vec3( star * 2.2 ) + uColor * ( 0.03 + 0.9 * pow( vn( sky * 5.0 + 4.0 ), 3.0 ) ) + mix( uColor, vec3( 1.0 ), 0.6 ) * exp( -dot( sky, sky ) * 30.0 ) * 0.8;
        vec3 within = mix( throat, beyond, smoothstep( 3.0, 7.5, far ) );
        within *= 0.35 + 0.65 * smoothstep( edge, edge - 0.28, r );
        // Rim light, thin and white-hot at the tear, spilling a little way out.
        float gap = abs( r - edge ), rim = exp( -gap * 58.0 ) * 3.6 + exp( -gap * 12.0 ) * 0.42;
        rim *= smoothstep( 1.0, 0.94, r ) * smoothstep( 0.0, 0.05, uOpen );
        vec3 light = mix( uColor, vec3( 1.0 ), clamp( exp( -gap * 90.0 ), 0.0, 0.8 ) ) * rim * ( 0.8 + 0.5 * around( a, 5.0, uTime * 2.0 ) );
        gl_FragColor = vec4( within * inside + light, inside );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // Splinters of the world that broke, still falling round the hole.
  const count = 46, splinter = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(count * 4), base = new THREE.TetrahedronGeometry(1, 0);
  splinter.setAttribute('position', base.attributes.position); splinter.setAttribute('normal', base.attributes.normal);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  splinter.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  splinter.instanceCount = count;
  const shards = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `attribute vec4 seed; uniform float uTime, uOpen, uRadius; varying float vLit, vEdge;
      void main() {
        float a = seed.x * 6.2832 + uTime * ( 0.08 + seed.y * 0.16 ), spin = uTime * ( 0.6 + seed.z * 2.0 ) + seed.w * 9.0, breathe = sin( uTime * 0.8 + seed.w * 6.28 );
        float c = cos( spin ), s = sin( spin ); mat3 turn = mat3( c, s * 0.6, s * 0.8, -s, c * 0.6, c * 0.8, 0.0, -0.8, 0.6 );
        vec3 p = turn * ( position * vec3( 0.35, 1.0, 0.5 ) ) * uRadius * ( 0.012 + 0.034 * seed.y * seed.y );
        float r = uRadius * uOpen * ( 0.97 + 0.16 * seed.z + 0.03 * breathe );
        p += vec3( cos( a ) * r, sin( a ) * r, ( seed.w - 0.5 ) * 0.34 * uRadius );
        vec3 n = turn * normal; vLit = 0.5 + 0.5 * n.y; vEdge = pow( max( 0.0, -dot( n, vec3( cos( a ), sin( a ), 0.0 ) ) ), 2.0 );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vLit, vEdge; void main() { gl_FragColor = vec4( vec3( 0.05, 0.055, 0.07 ) * ( 0.4 + vLit ) + uColor * vEdge * 2.2, 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const disc = new THREE.CircleGeometry(radius * 1.02, 64), group = new THREE.Group(), middle = new THREE.Group();
  const face = new THREE.Mesh(disc, hole), ring = new THREE.Mesh(splinter, shards);
  face.renderOrder = 2; ring.frustumCulled = false;
  middle.position.y = radius;
  middle.add(face, ring);
  group.add(middle);
  return {
    group,
    open(amount) { uniforms.uOpen.value = clamp(amount, 0, 1); middle.visible = amount > 0.005; },
    update(elapsed) { uniforms.uTime.value = elapsed; },
    dispose() { disc.dispose(); hole.dispose(); splinter.dispose(); base.dispose(); shards.dispose(); },
  };
};

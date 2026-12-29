import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bar, blend, dye, mirrored, mould, ring, skin, solid, type P3, type Solid } from './skin';

/**
 * Five peoples from elsewhere, none of them built like us:
 *  vesh     drifting bells who trail their hands below them
 *  korrim   three-legged masons of living stone, the same from every side
 *  threll   tall archivists with folded shells for a coat
 *  ombari   six-limbed tinkers, all plumes and pockets
 *  sporrel  walking groves that think in light
 * They face +Z and stand on y = 0. Each body is one skinned mesh (the vesh has a second, see-through
 * one for its bell); past `FAR` metres a still, decimated copy takes over.
 */
export const ALIEN_KINDS = ['vesh', 'korrim', 'threll', 'ombari', 'sporrel'] as const;
export type AlienKind = (typeof ALIEN_KINDS)[number];
export type AlienMood = 'idle' | 'talk' | 'alarm' | 'walk';
export interface Alien { group: THREE.Group; update(elapsed: number, dt: number, mood: AlienMood): void; dispose(): void }

const FAR = 42, TAU = Math.PI * 2, { sin, cos, abs, min, max, PI } = Math;
/** What a surface is made of. `kind`: skin and cloth take a tint of their own per person, eyes blink. */
interface Look { glow?: number; rough?: number; metal?: number; kind?: 'skin' | 'cloth' | 'eye' }
const KIND = { skin: -1, cloth: -2, eye: 1 } as const;
interface Bone { at: THREE.Vector3; to: THREE.Vector3; r: number; index: number }
const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1));
const wave = (x: number, y: number, z: number, f: number) => sin(x * f + 1.3 * sin(z * f * 0.7)) * sin(y * f * 0.9 + 1.1 * cos(x * f * 0.8)) * cos(z * f + 0.7);
const ball = (c: P3, r: number, color: THREE.ColorRepresentation, w = 12, h = 8, squash: P3 = [1, 1, 1]) => dye(new THREE.SphereGeometry(r, w, h).scale(...squash).translate(...c), color);

/** Collects parts in the resting pose, with bones to hang them on. */
class Frame {
  readonly bones = new Map<string, Bone>();
  readonly parts: THREE.BufferGeometry[] = [];
  readonly clear: THREE.BufferGeometry[] = [];

  bone(name: string, at: P3, to: P3, r = 0.1): this {
    this.bones.set(name, { at: new THREE.Vector3(...at), to: new THREE.Vector3(...to), r, index: this.bones.size });
    return this;
  }

  /** Hangs a part on one bone, or lets it bend between several by how near each lies. */
  add(part: THREE.BufferGeometry, on: string | string[], look: Look = {}, into = this.parts): this {
    const g = part.index ? part.toNonIndexed() : part, p = g.attributes.position, names = typeof on === 'string' ? [on] : on, held = names.map((n) => this.bones.get(n)!);
    const index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4), surface = new Float32Array(p.count * 4), v = new THREE.Vector3(), line = new THREE.Line3(), near = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      let a = held[0], b = held[0], da = Infinity, db = Infinity;
      if (held.length > 1) for (const bone of held) {
        const d = line.set(bone.at, bone.to).closestPointToPoint(v, true, near).distanceTo(v) - bone.r;
        if (d < da) { b = a; db = da; a = bone; da = d; } else if (d < db) { b = bone; db = d; }
      }
      const w = held.length > 1 ? 0.5 + 0.5 * THREE.MathUtils.smoothstep(db - da, 0, 0.1) : 1;
      index.set([a.index, b.index], i * 4); weight.set([w, 1 - w], i * 4);
      surface.set([look.glow ?? 0, look.rough ?? 0.7, look.metal ?? 0, look.kind ? KIND[look.kind] : 0], i * 4);
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4)); g.setAttribute('aSurface', new THREE.BufferAttribute(surface, 4));
    into.push(g);
    return this;
  }
  /** The same on both sides; bone names ending in L or R swap over. */
  pair(part: THREE.BufferGeometry, on: string, look?: Look): this { return this.add(mirrored(part), on.replace(/R$/, 'L'), look).add(part, on, look); }
}

const _c = new THREE.Vector3(), _d = new THREE.Vector3(), _hip = new THREE.Vector3(), _way = new THREE.Vector3(), _pole = new THREE.Vector3(), _knee = new THREE.Vector3(), _end = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
/** Poses the bones. All of them hang from the root, so each is simply put where it belongs. */
class Rig {
  readonly bones: THREE.Bone[] = [];
  constructor(readonly rest: Map<string, Bone>) { for (const b of rest.values()) { const bone = new THREE.Bone(); bone.position.copy(b.at); this.bones.push(bone); } }
  get(name: string): THREE.Bone { return this.bones[this.rest.get(name)!.index]; }
  /** Where a resting point has gone with its bone. */
  follow(name: string, point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { const b = this.get(name); return out.copy(point).sub(this.rest.get(name)!.at).applyQuaternion(b.quaternion).add(b.position); }
  root(name: string, x: number, y: number, z: number, rx: number, ry: number, rz: number): void { const b = this.get(name); b.position.copy(this.rest.get(name)!.at); b.position.x += x; b.position.y += y; b.position.z += z; b.quaternion.setFromEuler(_e.set(rx, ry, rz)); }
  child(name: string, parent: string, rx: number, ry: number, rz: number): void { const b = this.get(name); this.follow(parent, this.rest.get(name)!.at, b.position); b.quaternion.copy(this.get(parent).quaternion).multiply(_q.setFromEuler(_e.set(rx, ry, rz))); }
  aim(name: string, from: THREE.Vector3, to: THREE.Vector3): void { const r = this.rest.get(name)!, b = this.get(name); b.position.copy(from); b.quaternion.setFromUnitVectors(_c.copy(r.to).sub(r.at).normalize(), _d.copy(to).sub(from).normalize()); }
  /** Two-bone reach from where `parent` carries the shoulder to `target`, the joint pushed towards `pole`. */
  limb(upper: string, lower: string, parent: string, target: THREE.Vector3, px: number, py: number, pz: number): void {
    const u = this.rest.get(upper)!, l = this.rest.get(lower)!, A = u.at.distanceTo(u.to), B = l.at.distanceTo(l.to), hip = this.follow(parent, u.at, _hip), way = _way.copy(target).sub(hip);
    const d = THREE.MathUtils.clamp(way.length(), abs(A - B) + 0.01, A + B - 0.002);
    way.normalize();
    const along = (A * A - B * B + d * d) / (2 * d), out = Math.sqrt(max(0, A * A - along * along)), pole = _pole.set(px, py, pz).addScaledVector(way, -(px * way.x + py * way.y + pz * way.z)).normalize();
    const end = _end.copy(hip).addScaledVector(way, d), knee = _knee.copy(hip).addScaledVector(way, along).addScaledVector(pole, out);
    this.aim(upper, hip, knee); this.aim(lower, knee, end);
  }
}

/** How strongly each mood holds just now, eased so that one flows into the next. */
interface Feeling { t: number; walk: number; talk: number; alarm: number; stride: number; phase: number }
interface Species { frame: () => Frame; pose: (rig: Rig, f: Feeling) => void; stride: number; tints: string[]; cloths: string[]; sheen: number; grain: number; far: number }

/** A foot's way round one stride: on the ground moving back, then lifted forward. */
function step(out: THREE.Vector3, at: THREE.Vector3, phase: number, f: Feeling, lift: number, reach: number): THREE.Vector3 {
  const p = ((phase % 1) + 1) % 1, down = 0.62, swing = max(0, (p - down) / (1 - down)), z = p < down ? 0.5 - p / down : -0.5 + swing * swing * (3 - 2 * swing);
  return out.copy(at).add(_d.set(0, sin(swing * PI) * lift * f.walk, z * reach * down * f.walk));
}

// ==================== vesh ====================
const SPOKES = 7;
function veshFrame(): Frame {
  const f = new Frame().bone('bell', [0, 1.62, 0], [0, 1.9, 0], 0.4).bone('heart', [0, 1.5, 0], [0, 1.62, 0]);
  const glass = { glow: 0.25, rough: 0.12, kind: 'skin' } as const, brass = { metal: 0.9, rough: 0.3 };
  const dome: P3[][] = [[0.02, 0.44], [0.16, 0.42], [0.28, 0.35], [0.38, 0.22], [0.44, 0.08], [0.47, -0.08], [0.5, -0.17]].map(([r, y], k) => Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * TAU, w = 1 + (k > 2 ? 0.035 * (k - 2) * cos(a * SPOKES) : 0); return [cos(a) * r * w, 1.66 + y + (k === 6 ? 0.05 * cos(a * SPOKES) : 0), sin(a) * r * w]; }));
  f.add(skin(dome, (r, c) => (r > 3 && c % 4 === 0 ? '#ffd9f4' : r === 5 ? '#ff9ad8' : mix('#7a6bff', '#59d8ff', r / 5)), false), 'bell', glass, f.clear);
  // Organs seen through the bell: a folded brain, a lamp of a heart, a ladder of ribs.
  for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU; f.add(dye(new THREE.TorusGeometry(0.1, 0.032, 5, 9).rotateY(a).translate(cos(a) * 0.1, 1.86, sin(a) * 0.1), k % 2 ? '#ff8fd0' : '#ffb3a0'), 'heart', { glow: 0.55, rough: 0.35 }); }
  f.add(ball([0, 1.66, 0], 0.1, '#fff0a8', 14, 10, [1, 1.25, 1]), 'heart', { glow: 2.2 });
  for (let k = 0; k < SPOKES; k++) { const a = ((k + 0.5) / SPOKES) * TAU; f.add(bar([[cos(a) * 0.07, 1.98, sin(a) * 0.07], [cos(a) * 0.29, 1.86, sin(a) * 0.29], [cos(a) * 0.4, 1.58, sin(a) * 0.4]], 0.012, '#8ff0ff', 4, 5), 'bell', { glow: 1.1 }); }
  // Collar: the face goes all the way round, seven slit eyes under a brass brow.
  f.add(skin([[0.2, 1.36], [0.27, 1.4], [0.33, 1.49], [0.32, 1.55], [0.2, 1.57]].map(([r, y]) => ring(0, r, r, r, 28).map(([x, z]) => [x, y, z] as P3)), (r) => (r > 2 ? '#3d2a78' : '#56409c')), 'heart', { rough: 0.45, kind: 'skin' });
  for (const [r, y, t] of [[0.355, 1.53, 0.022], [0.3, 1.39, 0.016]] as const) f.add(dye(new THREE.TorusGeometry(r, t, 5, 24).rotateX(PI / 2).translate(0, y, 0), '#d9a441'), 'heart', brass);
  for (let k = 0; k < SPOKES; k++) {
    const a = (k / SPOKES) * TAU + PI / 2, c = cos(a), s = sin(a);
    f.add(ball([0, 0, 0], 0.05, '#ffe37a', 8, 6, [1, 0.62, 0.5]).rotateY(PI / 2 - a).translate(c * 0.31, 1.46, s * 0.31), 'heart', { glow: 0.9, rough: 0.1, kind: 'eye' });
    f.add(ball([0, 0, 0], 0.03, '#120a26', 6, 5, [0.32, 1, 0.5]).rotateY(PI / 2 - a).translate(c * 0.334, 1.46, s * 0.334), 'heart', { rough: 0.08, kind: 'eye' });
    // Seals of office on short chains.
    f.add(dye(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 10).rotateX(PI / 2).rotateY(PI / 2 - a - 0.45).translate(cos(a + 0.45) * 0.31, 1.31, sin(a + 0.45) * 0.31), k % 2 ? '#e8c566' : '#7ff0d8'), 'heart', { ...brass, glow: k % 2 ? 0 : 0.7 }).add(bar([[cos(a + 0.45) * 0.3, 1.39, sin(a + 0.45) * 0.3], [cos(a + 0.45) * 0.31, 1.33, sin(a + 0.45) * 0.31]], 0.005, '#d9a441', 3), 'heart', brass);
  }
  // Seven trailing ribbons and, in front, two strong arms that end in three soft fingers.
  for (let k = 0; k < SPOKES; k++) {
    const a = ((k + 0.5) / SPOKES) * TAU + PI / 2, c = cos(a), s = sin(a), P = (r: number, y: number): P3 => [c * r, y, s * r], names = [`t${k}a`, `t${k}b`];
    f.bone(names[0], P(0.2, 1.4), P(0.24, 0.95), 0.03).bone(names[1], P(0.24, 0.95), P(0.2, 0.4), 0.02);
    f.add(skin(Array.from({ length: 10 }, (_, i) => { const u = i / 9, w = 0.07 * (1 - u) + 0.012, fr = 0.03 * sin(i * 1.9) * (1 - u * 0.4), [x, y, z] = P(0.2 + 0.05 * sin(u * 3), 1.41 - u * 1.02); return [[-w, fr], [0, 0.008], [w, -fr], [0, -0.008]].map(([e, d]) => [x - s * e + c * d, y, z + c * e + s * d] as P3); }), (r, col) => (r > 6 ? '#ff9ad8' : col % 2 ? '#6a4fc4' : mix('#7c5fe0', '#59d8ff', r / 9))), names, { glow: 0.22, rough: 0.35, kind: 'skin' });
    f.add(ball(P(0.21, 0.38), 0.022, '#bff6ff', 8, 6), names[1], { glow: 1.6 });
  }
  f.bone('upR', [0.17, 1.4, 0.12], [0.36, 1.1, 0.24], 0.04).bone('loR', [0.36, 1.1, 0.24], [0.3, 0.86, 0.52], 0.03).bone('upL', [-0.17, 1.4, 0.12], [-0.36, 1.1, 0.24], 0.04).bone('loL', [-0.36, 1.1, 0.24], [-0.3, 0.86, 0.52], 0.03);
  for (const side of [1, -1]) {
    const m = (g: THREE.BufferGeometry) => (side > 0 ? g : mirrored(g)), S = side > 0 ? 'R' : 'L', on = [`up${S}`, `lo${S}`];
    f.add(m(skin([[0.17, 1.42, 0.12, 0.05], [0.28, 1.27, 0.18, 0.045], [0.36, 1.1, 0.24, 0.046], [0.34, 0.97, 0.38, 0.036], [0.3, 0.86, 0.52, 0.042]].map(([x, y, z, r]) => ring(0, r, r, r, 8).map(([p, q]) => [x + p, y + q * 0.6, z + q * 0.8] as P3)), (r) => (r > 2 ? '#8a72e8' : '#5a43a8'))), on, { rough: 0.4, kind: 'skin' });
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU; f.add(m(bar([[0.3 + cos(a) * 0.03, 0.86 + sin(a) * 0.03, 0.52], [0.3 + cos(a) * 0.075, 0.84 + sin(a) * 0.06, 0.6], [0.3 + cos(a) * 0.03, 0.83 + sin(a) * 0.03, 0.69]], 0.015, '#b9a6ff', 5, 6)), on[1], { rough: 0.35, glow: 0.15, kind: 'skin' }); }
    f.add(m(dye(new THREE.TorusGeometry(0.047, 0.012, 5, 14).rotateX(0.7).translate(0.335, 0.95, 0.41), '#d9a441')), on[1], brass);
  }
  // Tuning globe held in the right hand: three rings about a spark.
  for (let k = 0; k < 3; k++) f.add(dye(new THREE.TorusGeometry(0.07 + k * 0.016, 0.006, 3, 18).rotateX(k * 1.1).rotateY(k * 0.8).translate(0.3, 0.82, 0.72), '#e8c566'), 'loR', brass);
  return f.add(ball([0.3, 0.82, 0.72], 0.03, '#ff9a5a', 8, 6), 'loR', { glow: 2.4 });
}
function veshPose(r: Rig, f: Feeling): void {
  const beat = f.t * (1.5 + f.alarm * 3 + f.walk), push = max(0, sin(beat)) ** 2, lift = 0.09 * sin(beat - 0.9) + 0.05 * sin(f.t * 0.7) + f.alarm * 0.3, tilt = 0.24 * f.walk;
  r.root('bell', 0.03 * sin(f.t * 0.6), lift, 0, tilt + 0.05 * sin(f.t * 0.8), 0.25 * sin(f.t * 0.23), 0.05 * cos(f.t * 0.7));
  r.get('bell').scale.set(1 - push * 0.09, 1 + push * 0.08, 1 - push * 0.09);
  r.child('heart', 'bell', -tilt * 0.5, 0, 0);
  for (let k = 0; k < SPOKES; k++) {
    const a = ((k + 0.5) / SPOKES) * TAU + PI / 2, c = cos(a), s = sin(a), swing = 0.16 * sin(beat - 1.2 + k * 0.5) + push * 0.18 - 0.06 + f.alarm * 0.75, drag = 0.55 * f.walk;
    r.child(NAMES[k][0], 'heart', -swing * s + drag, 0, swing * c);
    r.child(NAMES[k][1], NAMES[k][0], -(swing * 0.6 + 0.2 * sin(beat - 2.3 + k)) * s + drag * 0.7, 0, (swing * 0.6 + 0.2 * sin(beat - 2.3 + k)) * c);
  }
  const g = f.talk;
  r.limb('upR', 'loR', 'heart', _t.set(0.3 + 0.12 * g * sin(f.t * 1.7), 0.93 + lift + g * (0.28 + 0.12 * sin(f.t * 2.3)) + f.alarm * 0.65 + 0.03 * sin(f.t), 0.5 - 0.15 * f.alarm), 1, -0.4, -0.4);
  r.limb('upL', 'loL', 'heart', _t.set(-0.3 - 0.2 * g * cos(f.t * 1.3), 0.92 + lift + g * (0.22 + 0.16 * cos(f.t * 1.9)) + f.alarm * 0.7 + 0.03 * cos(f.t * 1.1), 0.48 - 0.12 * f.alarm), -1, -0.4, -0.4);
}
const NAMES = Array.from({ length: SPOKES }, (_, k) => [`t${k}a`, `t${k}b`]);

// ==================== korrim ====================
const LEGS = [0, 1, 2].map((k) => ({ a: PI / 2 + PI + (k / 3) * TAU, names: [`hip${k}`, `shin${k}`, `sole${k}`], arm: PI / 2 + (k / 3) * TAU, arms: [`arm${k}`, `fist${k}`] }));
function rock(c: P3, r: P3, color: string, seed: number, detail = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.84 + 0.2 * wave(x + seed, y, z - seed, 2.6); p.setXYZ(i, x * r[0] * k + c[0], y * r[1] * k + c[1], z * r[2] * k + c[2]); }
  g.computeVertexNormals();
  return dye(g, color);
}
function korrimFrame(): Frame {
  const f = new Frame().bone('trunk', [0, 0.95, 0], [0, 1.5, 0], 0.35).bone('crown', [0, 1.55, 0], [0, 1.75, 0], 0.3), stone = { rough: 0.92, kind: 'skin' } as const, brass = { metal: 0.85, rough: 0.42 };
  // Molten seams glow between plates that overlap like roof slates.
  f.add(ball([0, 1.2, 0], 0.435, '#ff5a14', 14, 8, [1, 0.95, 1]), 'trunk', { glow: 1.1 });
  for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) {
    const a = ((k + row * 0.5) / 7) * TAU, y = 0.95 + row * 0.24, R = [0.36, 0.43, 0.4][row];
    f.add(rock([0, 0, 0], [0.18, 0.15, 0.085], ['#8d8272', '#a39683', '#776d60'][(k * 2 + row) % 3], k + row * 9).rotateX(row === 2 ? -0.35 : row ? 0 : 0.35).rotateY(PI / 2 - a).translate(cos(a) * R, y, sin(a) * R), 'trunk', stone);
  }
  // Head: a low kerb of slabs, nine small eyes all the way round, and a chimney that glows as it speaks.
  f.add(dye(new THREE.CylinderGeometry(0.3, 0.34, 0.14, 18).translate(0, 1.6, 0), '#2b2622'), 'crown', { rough: 0.6 });
  for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU + PI / 2; f.add(ball([cos(a) * 0.318, 1.605, sin(a) * 0.318], 0.036, '#ffc14a', 7, 5), 'crown', { glow: 1.5, rough: 0.1, kind: 'eye' }); f.add(rock([0, 0, 0], [0.125, 0.05, 0.1], k % 2 ? '#a89a86' : '#8d8272', k + 40, 0).rotateY(PI / 2 - a).translate(cos(a) * 0.31, 1.69, sin(a) * 0.31), 'crown', stone); }
  f.add(skin([[0.27, 1.68], [0.21, 1.78], [0.13, 1.86], [0.14, 1.93], [0.09, 1.93], [0.07, 1.8]].map(([r, y]) => ring(0, r, r, r, 9).map(([x, z]) => [x, y, z] as P3)), (row, c) => (row > 3 ? '#ff7a2a' : c % 2 ? '#7d7264' : '#94887a')), 'crown', stone);
  f.add(ball([0, 1.86, 0], 0.075, '#ff9a3a', 8, 6), 'crown', { glow: 2 });
  // Rope girdle with a tally of tags, one for each arch the mason has raised.
  f.add(dye(new THREE.TorusGeometry(0.47, 0.035, 7, 30).rotateX(PI / 2).translate(0, 1.09, 0), '#c9a25e'), 'trunk', { kind: 'cloth', rough: 0.95 });
  for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU + 0.2; f.add(dye(new THREE.BoxGeometry(0.055, 0.11 + (k % 3) * 0.03, 0.012).rotateY(PI / 2 - a).translate(cos(a) * 0.5, 1, sin(a) * 0.5), k % 3 ? '#c98a3a' : '#5fd0c0'), 'trunk', { ...brass, glow: k % 3 ? 0 : 0.4 }); }
  for (const { a, names: [hip, shin, sole], arm, arms: [up, fist] } of LEGS) {
    const c = cos(a), s = sin(a), P = (r: number, y: number): P3 => [c * r, y, s * r];
    f.bone(hip, P(0.3, 0.98), P(0.58, 0.72), 0.12).bone(shin, P(0.58, 0.72), P(0.52, 0.14), 0.1).bone(sole, P(0.52, 0.14), P(0.52, 0), 0.1);
    const turn = (g: THREE.BufferGeometry, r: number, y: number) => g.rotateY(PI / 2 - a).translate(c * r, y, s * r);
    f.add(turn(rock([0, 0, 0], [0.15, 0.15, 0.24], '#8d8272', a * 3).rotateX(0.7), 0.44, 0.86), hip, stone).add(ball(P(0.58, 0.72), 0.115, '#ff5a14', 10, 7), shin, { glow: 0.9 });
    f.add(turn(rock([0, 0, 0], [0.13, 0.13, 0.12], '#a39683', a * 5), 0.61, 0.73), shin, stone).add(turn(rock([0, 0, 0], [0.13, 0.25, 0.14], '#80766a', a * 7), 0.55, 0.42), shin, stone);
    f.add(dye(new THREE.TorusGeometry(0.125, 0.018, 5, 14).rotateX(PI / 2).translate(c * 0.55, 0.3, s * 0.55), '#c98a3a'), shin, brass);
    f.add(bar([P(0.36, 0.95), P(0.58, 0.72)], 0.075, '#4a4038', 7), hip, stone).add(bar([P(0.58, 0.72), P(0.52, 0.1)], 0.07, '#ff5a14', 7), shin, { glow: 0.9 });
    f.add(rock(P(0.52, 0.1), [0.13, 0.1, 0.13], '#8d8272', a * 11), sole, stone);
    for (const t of [-0.55, 0, 0.55]) f.add(rock([0, 0, 0], [0.075, 0.075, 0.13], '#6d6459', t * 9 + a, 0).rotateY(PI / 2 - a - t).translate(c * 0.5 + cos(a + t) * 0.1, 0.07, s * 0.5 + sin(a + t) * 0.1), sole, stone);
    const u = cos(arm), v = sin(arm), Q = (r: number, y: number): P3 => [u * r, y, v * r], spin = (g: THREE.BufferGeometry, r: number, y: number) => g.rotateY(PI / 2 - arm).translate(u * r, y, v * r);
    f.bone(up, Q(0.36, 1.36), Q(0.74, 1.12), 0.09).bone(fist, Q(0.74, 1.12), Q(0.84, 0.66), 0.09);
    f.add(spin(rock([0, 0, 0], [0.15, 0.13, 0.17], '#a39683', arm), 0.42, 1.36), up, stone).add(spin(rock([0, 0, 0], [0.095, 0.1, 0.22], '#80766a', arm * 3).rotateX(0.56), 0.6, 1.21), up, stone);
    f.add(ball(Q(0.74, 1.12), 0.085, '#ff5a14', 9, 6), fist, { glow: 0.9 }).add(spin(rock([0, 0, 0], [0.12, 0.22, 0.12], '#94887a', arm * 5), 0.79, 0.93), fist, stone);
    f.add(bar([Q(0.36, 1.36), Q(0.74, 1.12)], 0.06, '#4a4038', 7), up, stone).add(bar([Q(0.74, 1.12), Q(0.83, 0.7)], 0.05, '#ff5a14', 7), fist, { glow: 0.9 });
    for (const t of [-1, 0, 1]) f.add(spin(rock([t * 0.075, 0, t ? 0 : 0.07], [0.042, 0.13, 0.045], '#6d6459', t + arm, 0), 0.83, 0.68), fist, stone);
  }
  // Setting-maul in the front hand, plumb line in the next.
  const front = LEGS[0].arms[1], w = LEGS[1].arm;
  f.add(bar([[0.05, 0.63, 0.55], [0.05, 0.63, 1.25]], 0.026, '#4a3626', 7), front, { rough: 0.8 }).add(dye(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 8).translate(0.05, 0.63, 1.22), '#59626c'), front, { metal: 0.8, rough: 0.45 });
  for (const y of [0.52, 0.74]) f.add(dye(new THREE.CylinderGeometry(0.108, 0.108, 0.035, 8).translate(0.05, y, 1.22), '#c98a3a'), front, brass);
  return f.add(bar([[cos(w) * 0.84, 0.66, sin(w) * 0.84], [cos(w) * 0.84, 0.34, sin(w) * 0.84]], 0.006, '#d8c9a0', 3), LEGS[1].arms[1]).add(dye(new THREE.ConeGeometry(0.035, 0.1, 8).rotateX(PI).translate(cos(w) * 0.84, 0.29, sin(w) * 0.84), '#c98a3a'), LEGS[1].arms[1], brass);
}
function korrimPose(r: Rig, f: Feeling): void {
  const breath = sin(f.t * 0.9), sway = sin(f.phase * TAU * 3);
  r.root('trunk', 0.02 * sway * f.walk, 0.015 * breath - 0.14 * f.alarm + 0.02 * abs(sway) * f.walk, 0, 0.05 * f.walk + 0.03 * sin(f.t * 0.5), 0.14 * sin(f.t * 0.31) * (1 - f.walk) + 0.06 * sway * f.walk, 0.03 * sin(f.t * 0.43));
  r.child('crown', 'trunk', 0.05 * f.talk * sin(f.t * 5), 0.5 * sin(f.t * 0.37) + 0.3 * f.talk * sin(f.t * 1.1), 0.05 * f.talk * cos(f.t * 4.1));
  r.get('crown').position.y += 0.02 * f.talk * abs(sin(f.t * 5)) - 0.05 * f.alarm;
  for (let k = 0; k < 3; k++) {
    const { a, arm, names: [hip, shin, sole], arms: [up, fist] } = LEGS[k], c = cos(a), s = sin(a), u = cos(arm), v = sin(arm);
    // Standing still, he shifts one foot now and then.
    const foot = step(_u, r.rest.get(shin)!.to, f.phase + k / 3, f, 0.2, f.stride);
    r.limb(hip, shin, 'trunk', foot, c, 0.9, s);
    const b = r.get(sole); b.position.copy(foot); b.quaternion.identity();
    const g = f.talk * (0.5 + 0.5 * sin(f.t * 1.9 + k * 2.1)), reach = 0.84 - 0.1 * g;
    r.limb(up, fist, 'trunk', _t.set(u * reach, 0.68 + 0.03 * breath + 0.5 * g + 0.75 * f.alarm + 0.05 * f.walk * sin(f.phase * TAU + k * 2.1), v * reach + 0.1 * f.walk * sin(f.phase * TAU + k * 2.1)), u, 0.7, v);
  }
}

// ==================== threll ====================
function threllFrame(): Frame {
  const f = new Frame().bone('body', [0, 1.35, 0], [0, 1.85, 0.05], 0.15).bone('tail', [0, 1.3, -0.12], [0, 0.95, -0.42], 0.12).bone('neckA', [0, 1.88, 0.04], [0, 2.1, 0.16], 0.05).bone('neckB', [0, 2.1, 0.16], [0, 2.36, 0.1], 0.05).bone('head', [0, 2.4, 0.1], [0, 2.44, 0.36], 0.08);
  const shell = { rough: 0.28, kind: 'skin' } as const, trim = { metal: 0.8, rough: 0.3 };
  // Wasp-waisted trunk with a banded abdomen tucked behind.
  f.add(skin([[1.24, 0.09, 0], [1.34, 0.11, 0], [1.46, 0.12, 0.01], [1.6, 0.17, 0.03], [1.74, 0.19, 0.04], [1.86, 0.13, 0.04], [1.93, 0.06, 0.05]].map(([y, w, z]) => ring(0, w, w * 0.85, w * 0.95, 16).map(([x, q]) => [x, y, z + q] as P3)), (r, c) => (r % 2 ? '#1f5a5e' : c > 4 && c < 12 ? '#174347' : '#2f7a74')), 'body', shell);
  f.add(skin(Array.from({ length: 8 }, (_, i) => { const u = i / 7, r = 0.16 * sin(PI * (0.16 + u * 0.8)) * (i % 2 ? 1.1 : 0.94); return ring(0, r, r, r * 0.9, 14).map(([x, y]) => [x, 1.3 - u * 0.5 + y * 0.6, -0.08 - u * 0.4 + y * 0.8] as P3); }), (r) => (r % 2 ? '#d8b45a' : '#1f5a5e')), 'tail', shell);
  // Neck of stacked rings, and a narrow head: two great faceted eyes, two small ones, a hooked mouth.
  for (let i = 0; i < 9; i++) { const u = i / 8, y = 1.92 + u * 0.44, z = 0.05 + 0.13 * sin(u * PI) + u * 0.04; f.add(ball([0, y, z], 0.062 - u * 0.012, i % 2 ? '#2f7a74' : '#1a4c50', 10, 6, [1, 0.75, 1]), ['neckA', 'neckB'], shell); }
  f.add(skin([[-0.09, 0.05, 0.05, 0.04, 2.44], [0, 0.105, 0.085, 0.07, 2.45], [0.1, 0.1, 0.08, 0.07, 2.44], [0.2, 0.06, 0.055, 0.045, 2.41], [0.31, 0.03, 0.03, 0.025, 2.37], [0.38, 0.008, 0.01, 0.02, 2.32]].map(([z, w, up, down, y]) => ring(z + 0.1, w, up, down, 14, y)), (r, c) => (r > 2 ? '#e8d9a8' : c < 3 || c > 11 ? '#3c948a' : '#22666a')), 'head', shell);
  const eye = new THREE.IcosahedronGeometry(0.075, 2).scale(0.62, 1.05, 1).rotateY(0.35).translate(0.095, 2.475, 0.16);
  f.pair(dye(eye, '#ff5a8a'), 'head', { rough: 0.08, glow: 0.35, kind: 'eye' }).pair(ball([0.045, 2.53, 0.24], 0.02, '#ffd0e0', 8, 6), 'head', { rough: 0.08, glow: 0.8, kind: 'eye' });
  f.pair(bar([[0.035, 2.53, 0.13], [0.09, 2.74, 0.1], [0.2, 2.9, 0.22], [0.27, 2.86, 0.36]], 0.008, '#d8b45a', 4, 9), 'head', trim).pair(ball([0.27, 2.86, 0.36], 0.02, '#8ffcf0', 7, 5), 'head', { glow: 1.6 });
  f.pair(bar([[0.03, 2.35, 0.36], [0.05, 2.28, 0.44], [0.015, 2.23, 0.47]], 0.011, '#e8d9a8', 5, 5), 'head', { rough: 0.4 });
  // The coat: two long wing cases, jewelled along the seam, hanging from the shoulders to the shins.
  f.bone('wingL', [-0.1, 1.86, -0.08], [-0.24, 0.7, -0.3], 0.1).bone('wingR', [0.1, 1.86, -0.08], [0.24, 0.7, -0.3], 0.1);
  f.pair(skin(Array.from({ length: 11 }, (_, i) => { const u = i / 10, w = 0.09 + 0.2 * sin(PI * min(1, u * 0.72 + 0.12)), y = 1.92 - u * 1.3, z = -0.1 - 0.2 * sin(u * 2.2); return [[0.015, -0.055, 0], [w * 0.55, -0.075, 0], [w, -0.02, 0], [w * 1.12, 0.1, 0], [w, 0.03, 1], [w * 0.55, -0.035, 1], [0.015, -0.02, 1]].map(([x, d]) => [x, y, z + d * (1 - u * 0.3)] as P3); }), (r, c) => (c < 1 || c > 5 ? '#d8b45a' : c > 2 && c < 5 ? '#123c42' : r % 3 === 1 ? '#4ac0a4' : '#2a8a86')), 'wingR', { rough: 0.2, kind: 'skin' });
  // Tabard with a column of lit script, and a collar of office.
  for (const s of [1, -1]) f.bone(s > 0 ? 'sashF' : 'sashB', [0, 1.4, s * 0.13], [0, 0.85, s * 0.18], 0.05).add(skin(Array.from({ length: 6 }, (_, i) => { const u = i / 5, w = 0.1 + 0.025 * u, z = s * (0.125 + u * 0.05); return [[-w, z], [0, z + s * 0.02], [w, z], [0, z - s * 0.01]].map(([x, d]) => [x, 1.5 - u * 0.75, d] as P3); }), (r) => (r === 4 ? '#e8d28a' : '#7a2f4c')), s > 0 ? 'sashF' : 'sashB', { rough: 0.9, kind: 'cloth' });
  for (let i = 0; i < 6; i++) f.add(dye(new THREE.TorusGeometry(0.026, 0.006, 3, 5 + (i % 3)).rotateZ(i).translate(0, 1.4 - i * 0.095, 0.158 + i * 0.0085), '#9ffcf0'), 'sashF', { glow: 1.6 });
  f.add(dye(new THREE.TorusGeometry(0.13, 0.026, 6, 20).scale(1, 0.85, 1).rotateX(PI / 2).translate(0, 1.86, 0.045), '#d8b45a'), 'body', trim);
  // Legs that bend backwards, stepping on two long toes.
  for (const s of [1, -1]) {
    const S = s > 0 ? 'R' : 'L', m = (g: THREE.BufferGeometry) => (s > 0 ? g : mirrored(g));
    f.bone(`thigh${S}`, [s * 0.09, 1.3, 0], [s * 0.14, 0.86, 0.2], 0.05).bone(`hock${S}`, [s * 0.14, 0.86, 0.2], [s * 0.15, 0.36, -0.16], 0.035).bone(`foot${S}`, [s * 0.15, 0.36, -0.16], [s * 0.15, 0.03, 0.02], 0.03);
    f.add(m(bar([[0.09, 1.3, 0], [0.13, 1.08, 0.11], [0.14, 0.86, 0.2]], 0.052, '#1f5a5e', 9, 6)), `thigh${S}`, shell).add(m(ball([0.14, 0.86, 0.2], 0.055, '#d8b45a', 9, 6)), `hock${S}`, trim).add(m(bar([[0.14, 0.86, 0.2], [0.15, 0.36, -0.16]], 0.03, '#2f7a74', 8)), `hock${S}`, shell).add(m(ball([0.15, 0.36, -0.16], 0.04, '#1a4c50', 8, 6)), `foot${S}`, shell).add(m(bar([[0.15, 0.36, -0.16], [0.15, 0.05, 0]], 0.022, '#1a4c50', 7)), `foot${S}`, shell);
    for (const t of [-0.3, 0.3, 2.9]) f.add(m(bar([[0.15, 0.06, 0], [0.15 + sin(t) * 0.09, 0.035, cos(t) * 0.09], [0.15 + sin(t) * 0.17, 0.012, cos(t) * 0.17]], 0.018, '#e8d9a8', 5, 4)), `foot${S}`, { rough: 0.4 });
    // Long arms above, a small folded pair below for reading.
    f.bone(`arm${S}`, [s * 0.17, 1.78, 0.05], [s * 0.36, 1.42, 0.02], 0.03).bone(`wrist${S}`, [s * 0.36, 1.42, 0.02], [s * 0.34, 1.16, 0.38], 0.025);
    f.add(m(bar([[0.17, 1.78, 0.05], [0.36, 1.42, 0.02]], 0.03, '#2f7a74', 8)), `arm${S}`, shell).add(m(ball([0.36, 1.42, 0.02], 0.036, '#d8b45a', 8, 6)), `wrist${S}`, trim).add(m(bar([[0.36, 1.42, 0.02], [0.34, 1.16, 0.38]], 0.023, '#1f5a5e', 7)), `wrist${S}`, shell).add(m(bar([[0.355, 1.36, 0.1], [0.35, 1.28, 0.21]], 0.04, '#7a2f4c', 9)), `wrist${S}`, { rough: 0.9, kind: 'cloth' });
    for (const t of [-0.02, 0.012, 0.044]) f.add(m(bar([[0.34, 1.16, 0.38], [0.33 + t, 1.17, 0.45], [0.33 + t, 1.12, 0.51]], 0.01, '#e8d9a8', 4, 4)), `wrist${S}`, { rough: 0.4 });
    f.add(m(bar([[0.12, 1.6, 0.14], [0.2, 1.42, 0.24], [0.07, 1.47, 0.35]], 0.014, '#2f7a74', 5, 6)), 'body', shell);
  }
  // Slate held by the small arms, and a staff with a ring of light in the right hand.
  f.add(dye(new THREE.BoxGeometry(0.24, 0.015, 0.17).rotateX(-0.6).translate(0, 1.475, 0.38), '#2a2230'), 'body', trim).add(dye(new THREE.PlaneGeometry(0.2, 0.13).rotateX(-PI / 2 + 0.6 - 1.2).translate(0, 1.486, 0.386), '#58e8d8'), 'body', { glow: 1.1 });
  f.add(bar([[0.33, 0.05, 0.47], [0.33, 2.3, 0.47]], 0.014, '#3a2a3c', 7), 'wristR', { rough: 0.5 }).add(dye(new THREE.TorusGeometry(0.12, 0.014, 6, 28).translate(0.33, 2.43, 0.47), '#d8b45a'), 'wristR', trim).add(ball([0.33, 2.43, 0.47], 0.04, '#8ffcf0', 10, 8), 'wristR', { glow: 2.4 });
  for (let k = 0; k < 3; k++) f.add(dye(new THREE.OctahedronGeometry(0.025).translate(0.33 + cos(k * 2.09 + 0.5) * 0.12, 2.43 + sin(k * 2.09 + 0.5) * 0.12, 0.47), '#ff5a8a'), 'wristR', { glow: 1.2 });
  return f;
}
function threllPose(r: Rig, f: Feeling): void {
  const sway = sin(f.phase * TAU), breath = sin(f.t * 1.1), look = sin(f.t * 0.41) + 0.5 * sin(f.t * 0.93), glance = Math.tanh(look * 3);
  r.root('body', 0.035 * sway * f.walk, 0.012 * breath - 0.14 * f.alarm + 0.03 * cos(f.phase * TAU * 2) * f.walk, 0, 0.12 * f.walk + 0.22 * f.alarm + 0.03 * f.talk * sin(f.t * 1.4), 0.07 * sway * f.walk, 0.04 * sin(f.t * 0.5) * (1 - f.walk));
  r.child('tail', 'body', 0.06 * breath - 0.25 * f.alarm, 0.05 * sway * f.walk, 0);
  r.child('neckA', 'body', 0.12 * f.walk * cos(f.phase * TAU * 2) - 0.25 * f.alarm + 0.08 * f.talk * sin(f.t * 2.1), 0.2 * glance, 0.05 * sin(f.t * 0.6));
  r.child('neckB', 'neckA', -0.1 * f.walk - 0.1 * f.alarm, 0.25 * glance, 0.05 * cos(f.t * 0.7));
  r.child('head', 'neckB', 0.1 * f.talk * sin(f.t * 4.3) - 0.12 * f.walk + 0.1 * f.alarm, 0.35 * glance, 0.2 * sin(f.t * 0.41 + 1) + 0.12 * f.talk * sin(f.t * 1.7));
  const flare = 0.75 * f.alarm + 0.05 + 0.03 * breath + (f.alarm > 0.5 ? 0.05 * sin(f.t * 40) : 0);
  r.child('wingL', 'body', 0.25 * f.walk + 0.5 * f.alarm, 0, -flare); r.child('wingR', 'body', 0.25 * f.walk + 0.5 * f.alarm, 0, flare);
  r.child('sashF', 'body', -0.2 * f.walk + 0.12 * f.walk * sin(f.phase * TAU * 2) + 0.03 * breath, 0, 0.06 * sway * f.walk); r.child('sashB', 'body', 0.2 * f.walk + 0.12 * f.walk * cos(f.phase * TAU * 2), 0, 0.06 * sway * f.walk);
  for (const s of [1, -1]) {
    const S = s > 0 ? 'R' : 'L', foot = r.rest.get(FOOT[S])!, p = f.phase + (s > 0 ? 0 : 0.5), ankle = step(_u, foot.at, p, f, 0.26, f.stride);
    ankle.x += s * 0.03 * f.alarm;
    r.limb(THIGH[S], HOCK[S], 'body', ankle, 0, 0.2, 1);
    const b = r.get(FOOT[S]); b.position.copy(ankle); b.quaternion.setFromEuler(_e.set(0.5 * f.walk * max(0, sin((p - 0.62) * TAU)), 0, 0));
  }
  const g = f.talk;
  r.limb('armL', 'wristL', 'body', _t.set(-0.34 - 0.12 * g * sin(f.t * 1.3), 1.16 + 0.02 * breath + g * (0.34 + 0.12 * sin(f.t * 2.2)) + 0.5 * f.alarm, 0.38 + 0.06 * sway * f.walk + 0.1 * g), -1, -0.2, -0.7);
  // The staff keeps its foot near the ground, so this hand moves little.
  r.limb('armR', 'wristR', 'body', _t.set(0.34, 1.17 + 0.05 * f.walk * max(0, sway) + 0.12 * f.alarm, 0.38 + 0.08 * f.walk * sway), 1, -0.2, -0.7);
  r.get('wristR').quaternion.identity();
}
const THIGH = { R: 'thighR', L: 'thighL' }, HOCK = { R: 'hockR', L: 'hockL' }, FOOT = { R: 'footR', L: 'footL' };

// ==================== ombari ====================
const PAWS = [[0.17, 0.2, 'fR'], [-0.17, 0.2, 'fL'], [0.18, -0.5, 'bR'], [-0.18, -0.5, 'bL']] as const;
function ombariFrame(): Frame {
  const f = new Frame().bone('chest', [0, 0.72, 0.16], [0, 1.16, 0.26], 0.14).bone('rump', [0, 0.66, 0.05], [0, 0.62, -0.5], 0.15).bone('tailA', [0, 0.6, -0.58], [0, 0.42, -0.95], 0.08).bone('tailB', [0, 0.42, -0.95], [0, 0.36, -1.4], 0.04).bone('head', [0, 1.26, 0.27], [0, 1.4, 0.42], 0.15);
  const wet = { rough: 0.32, kind: 'skin' } as const, S = solid;
  for (const [x, z, n] of PAWS) f.bone(`leg${n}`, [x * 0.8, 0.62, z], [x * 1.35, 0.36, z + (z > 0 ? 0.03 : 0.07)], 0.07).bone(`paw${n}`, [x * 1.35, 0.36, z + (z > 0 ? 0.03 : 0.07)], [x * 1.35, 0.06, z], 0.045);
  for (const s of [1, -1]) f.bone(s > 0 ? 'armR' : 'armL', [s * 0.17, 1.08, 0.24], [s * 0.34, 0.84, 0.26], 0.05).bone(s > 0 ? 'handR' : 'handL', [s * 0.34, 0.84, 0.26], [s * 0.26, 0.82, 0.56], 0.04);
  const legs = PAWS.flatMap(([x, z]) => { const k: P3 = [x * 1.35, 0.36, z + (z > 0 ? 0.03 : 0.07)]; return [S.limb([x * 0.8, 0.62, z], k, 0.105, 0.065), S.limb(k, [x * 1.35, 0.06, z], 0.06, 0.045), S.limb([x * 1.35, 0.045, z], [x * 1.4, 0.035, z + 0.1], 0.05, 0.055)]; });
  const torso = blend(0.12, S.limb([0, 0.7, 0.16], [0, 1.12, 0.25], 0.17, 0.15), S.limb([0, 0.68, 0.1], [0, 0.63, -0.5], 0.18, 0.17), S.limb([0, 0.6, -0.55], [0, 0.42, -0.95], 0.14, 0.075), S.limb([0, 0.42, -0.95], [0, 0.36, -1.4], 0.075, 0.03));
  const arms = [1, -1].flatMap((s) => [S.limb([s * 0.17, 1.08, 0.24], [s * 0.34, 0.84, 0.26], 0.062, 0.045), S.limb([s * 0.34, 0.84, 0.26], [s * 0.26, 0.82, 0.54], 0.045, 0.035)]);
  const hide = (x: number, y: number, z: number) => {
    const spot = wave(x, y, z, 17) + 0.5 * wave(x + 3, y, z, 31), belly = THREE.MathUtils.smoothstep(y, 0.05, 0.3) * (z > 0.27 && y > 0.6 ? 0.3 : 1);
    return spot > 0.34 && belly > 0.5 ? (spot > 0.46 ? '#ffb347' : '#c25a2a') : mix('#ffe2b8', mix('#e2703a', '#8f3352', (0.2 - z) * 0.7).getStyle(), belly);
  };
  const flesh = blend(0.07, torso, ...legs, ...arms), names = [...f.bones.keys()];
  f.add(mould(flesh, [-0.46, -0.02, -1.46], [0.46, 1.34, 0.66], 0.062, hide), names, wet);
  // Broad flat head: eyes out on the corners, a mouth that never quite stops smiling.
  const skull = blend(0.06, S.block([0, 1.36, 0.32], [0.2, 0.09, 0.17], 0.085), S.ball([0.16, 1.45, 0.34], 0.075), S.ball([-0.16, 1.45, 0.34], 0.075), S.limb([0, 1.16, 0.26], [0, 1.3, 0.28], 0.11, 0.12));
  f.add(mould(skull, [-0.32, 1.12, 0.06], [0.32, 1.6, 0.56], 0.043, (x, y, z) => (y < 1.33 && z > 0.36 ? '#ffe2b8' : hide(x, y, z - 0.4))), 'head', wet);
  f.add(bar([[-0.17, 1.35, 0.42], [-0.1, 1.315, 0.485], [0, 1.305, 0.5], [0.1, 1.315, 0.485], [0.17, 1.35, 0.42]], 0.009, '#6a2238', 4, 12), 'head');
  f.pair(ball([0.185, 1.462, 0.375], 0.058, '#ffd45a', 14, 10), 'head', { rough: 0.06, glow: 0.25, kind: 'eye' }).pair(ball([0.2, 1.464, 0.418], 0.03, '#1a0f1c', 10, 7, [1.3, 0.42, 0.5]).rotateY(0), 'head', { rough: 0.05, kind: 'eye' });
  // Gills: three feathered plumes a side that flush when it is moved.
  for (let k = 0; k < 3; k++) {
    const a = -0.45 + k * 0.72, stem: P3[] = [[0.17, 1.36, 0.18], [0.27 + k * 0.01, 1.36 + sin(a) * 0.14, 0.08 - k * 0.02], [0.33, 1.36 + sin(a) * 0.31, -0.05 - k * 0.02]];
    f.bone(`gill${k}R`, stem[0], stem[2], 0.03).bone(`gill${k}L`, [-stem[0][0], stem[0][1], stem[0][2]], [-stem[2][0], stem[2][1], stem[2][2]], 0.03).pair(bar(stem, 0.016, '#c23a6a', 5, 6), `gill${k}R`, { rough: 0.4 });
    for (let i = 1; i < 7; i++) { const u = i / 7, at = new THREE.Vector3(...stem[0]).lerp(new THREE.Vector3(...stem[1]), min(1, u * 2)).lerp(new THREE.Vector3(...stem[2]), max(0, u * 2 - 1)); for (const t of [1, -1]) f.pair(dye(new THREE.ConeGeometry(0.016, 0.1 * (1.15 - u * 0.6), 4).translate(0, 0.05, 0).rotateX(t * 1.15 - 0.3).rotateZ(-0.5).translate(at.x, at.y, at.z), i > 4 ? '#ffc0dc' : '#ff6a9e'), `gill${k}R`, { rough: 0.5, glow: 0.3 }); }
  }
  // Quilted waistcoat, goggles, belt of tools, panniers.
  const wrap = (y0: number, y1: number, r0: number, r1: number, z0: number, z1: number, color: (c: number) => string, look: Look, on: string) => f.add(skin([0, 0.34, 0.68, 1].map((u) => ring(0, r0 + (r1 - r0) * u, r0 + (r1 - r0) * u, r0 + (r1 - r0) * u, 18).map(([x, q]) => [x, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u + q] as P3)), (_, c) => color(c), false), on, look);
  wrap(0.8, 1.13, 0.198, 0.178, 0.185, 0.252, (c) => (c < 1 || c > 16 ? '#f2d27a' : c % 3 ? '#2f6d8c' : '#245672'), { rough: 0.95, kind: 'cloth' }, 'chest');
  wrap(0.735, 0.8, 0.212, 0.206, 0.17, 0.185, () => '#5a3622', { rough: 0.6 }, 'chest');
  for (let k = 0; k < 7; k++) { const a = -0.5 + k * 0.7; f.add(dye(new THREE.BoxGeometry(0.07, 0.1 + (k % 2) * 0.03, 0.05).rotateY(a).translate(sin(a) * 0.225, 0.73, 0.17 + cos(a) * 0.225), k % 2 ? '#7a4a2c' : '#94623a'), 'chest', { rough: 0.75 }); f.add(dye(new THREE.CylinderGeometry(0.009, 0.009, 0.12, 5).translate(sin(a + 0.3) * 0.232, 0.76, 0.17 + cos(a + 0.3) * 0.232), k % 2 ? '#c7ced6' : '#e0b04c'), 'chest', { metal: 0.9, rough: 0.35 }); }
  f.pair(dye(new THREE.BoxGeometry(0.11, 0.2, 0.26).translate(0.23, 0.64, -0.17), '#7a4a2c'), 'rump', { rough: 0.8 }).pair(dye(new THREE.BoxGeometry(0.125, 0.07, 0.275).translate(0.23, 0.72, -0.17), '#5a3622'), 'rump', { rough: 0.8 }).pair(ball([0.296, 0.66, -0.17], 0.016, '#e0b04c', 6, 5), 'rump', { metal: 0.9, rough: 0.3 });
  f.add(dye(new THREE.TorusGeometry(0.195, 0.02, 5, 22).scale(1, 0.95, 1).translate(0, 0.64, -0.17), '#5a3622'), 'rump', { rough: 0.7 });
  f.add(dye(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 10).rotateZ(PI / 2).translate(0, 0.86, -0.2), '#3f8f8a'), 'rump', { kind: 'cloth', rough: 0.95 });
  f.pair(dye(new THREE.TorusGeometry(0.05, 0.014, 6, 16).rotateX(-0.75).translate(0.062, 1.475, 0.41), '#e0b04c'), 'head', { metal: 0.9, rough: 0.3 }).pair(dye(new THREE.CircleGeometry(0.045, 14).rotateX(-0.75).translate(0.062, 1.48, 0.413), '#7fe8ff'), 'head', { rough: 0.05, glow: 0.4 });
  f.add(bar([[-0.13, 1.44, 0.4], [0, 1.47, 0.42], [0.13, 1.44, 0.4]], 0.01, '#5a3622', 4, 6), 'head');
  for (const s of [1, -1]) for (const t of [-0.03, 0, 0.03]) f.add(bar([[s * 0.26, 0.82, 0.55], [s * 0.255 + t, 0.825, 0.6], [s * 0.255 + t * 1.3, 0.8, 0.645]], 0.014, '#ffc38a', 5, 4), s > 0 ? 'handR' : 'handL', wet);
  // Coupling wrench with a live tip.
  f.add(bar([[0.255, 0.7, 0.62], [0.255, 1.02, 0.62]], 0.017, '#8a949e', 7), 'handR', { metal: 0.9, rough: 0.35 }).add(dye(new THREE.TorusGeometry(0.05, 0.018, 6, 14, 4.6).rotateZ(2.3).translate(0.255, 1.07, 0.62), '#aab4be'), 'handR', { metal: 0.9, rough: 0.3 }).add(ball([0.255, 1.07, 0.62], 0.022, '#7fe8ff', 8, 6), 'handR', { glow: 2.2 });
  return f;
}
function ombariPose(r: Rig, f: Feeling): void {
  const sway = sin(f.phase * TAU), breath = sin(f.t * 1.4), glance = Math.tanh(3 * sin(f.t * 0.53) + sin(f.t * 1.31)), g = f.talk;
  r.root('rump', 0.02 * sway * f.walk, 0.01 * breath + 0.02 * f.walk * cos(f.phase * TAU * 2) - 0.05 * f.alarm, 0, 0.02 * breath + 0.1 * f.alarm, 0.09 * sway * f.walk + 0.03 * sin(f.t * 0.4), 0.05 * sway * f.walk);
  r.child('chest', 'rump', 0.05 * breath * (1 - f.walk) - 0.2 * f.alarm + 0.08 * f.walk + 0.05 * g * sin(f.t * 1.6), -0.12 * sway * f.walk + 0.12 * glance, 0.05 * sin(f.t * 0.7));
  r.child('tailA', 'rump', 0.12 * sin(f.t * 0.9) - 0.45 * f.alarm, 0.35 * sin(f.t * 1.1) + 0.3 * sin(f.phase * TAU - 1) * f.walk, 0);
  r.child('tailB', 'tailA', 0.15 * sin(f.t * 0.9 - 1) - 0.4 * f.alarm, 0.5 * sin(f.t * 1.1 - 1) + 0.35 * sin(f.phase * TAU - 2) * f.walk, 0);
  r.child('head', 'chest', 0.12 * g * sin(f.t * 4.7) - 0.05 * f.walk + 0.12 * f.alarm, 0.45 * glance, 0.22 * sin(f.t * 0.61) * (1 - f.walk * 0.6) + 0.12 * g * sin(f.t * 2.1));
  for (let k = 0; k < 3; k++) { const q = 0.16 * sin(f.t * 1.9 - k * 0.7) + 0.5 * f.alarm + 0.22 * g * sin(f.t * 5 - k); r.child(GILL[k][0], 'head', q * 0.4, 0, -q); r.child(GILL[k][1], 'head', q * 0.4, 0, q); }
  for (let k = 0; k < 4; k++) {
    const [x, , n] = PAWS[k], foot = step(_u, r.rest.get(PAW[k])!.to, f.phase + (k === 0 || k === 3 ? 0 : 0.5), f, 0.12, f.stride);
    foot.x += Math.sign(x) * 0.06 * f.alarm;
    r.limb(LEG[k], PAW[k], n[0] === 'f' ? 'chest' : 'rump', foot, Math.sign(x) * 0.6, 0, n[0] === 'f' ? 0.6 : 1);
  }
  r.limb('armR', 'handR', 'chest', _t.set(0.26 + 0.06 * sin(f.t * 1.2) * g, 0.82 + 0.02 * breath + g * (0.2 + 0.1 * sin(f.t * 2.6)) + 0.34 * f.alarm, 0.55), 1, -0.6, -0.3);
  r.limb('armL', 'handL', 'chest', _t.set(-0.26 - 0.16 * g * (0.5 + 0.5 * sin(f.t * 1.9)), 0.82 + 0.02 * breath + g * (0.26 + 0.14 * cos(f.t * 2.2)) + 0.4 * f.alarm, 0.55 - 0.05 * g), -1, -0.6, -0.3);
  r.get('handR').quaternion.identity();
}
const GILL = [0, 1, 2].map((k) => [`gill${k}L`, `gill${k}R`]), LEG = PAWS.map(([, , n]) => `leg${n}`), PAW = PAWS.map(([, , n]) => `paw${n}`);

// ==================== sporrel ====================
const ROOTS = [0, 1, 2, 3, 4].map((k) => ({ a: PI / 2 + ((k + 0.5) / 5) * TAU, names: [`rootA${k}`, `rootB${k}`] }));
function sporrelFrame(): Frame {
  const f = new Frame().bone('stem', [0, 0.5, 0], [0, 1.2, 0], 0.16).bone('cap', [0, 1.32, 0], [0, 1.6, 0], 0.4), S = solid, bark = { rough: 0.95, kind: 'skin' } as const;
  for (const { a, names: [n, m] } of ROOTS) f.bone(n, [cos(a) * 0.1, 0.52, sin(a) * 0.1], [cos(a) * 0.38, 0.4, sin(a) * 0.38], 0.05).bone(m, [cos(a) * 0.38, 0.4, sin(a) * 0.38], [cos(a) * 0.46, 0.02, sin(a) * 0.46], 0.04);
  for (const s of [1, -1]) f.bone(s > 0 ? 'boughR' : 'boughL', [s * 0.12, 1.02, 0.04], [s * 0.42, 0.9, 0.1], 0.03).bone(s > 0 ? 'twigR' : 'twigL', [s * 0.42, 0.9, 0.1], [s * 0.46, 1.02, 0.46], 0.025);
  const wood = blend(0.09, S.limb([0, 0.5, 0], [0, 1.3, 0], 0.17, 0.11), ...ROOTS.flatMap(({ a }) => { const c = cos(a), s = sin(a); return [S.limb([c * 0.1, 0.52, s * 0.1], [c * 0.38, 0.4, s * 0.38], 0.075, 0.05), S.limb([c * 0.38, 0.4, s * 0.38], [c * 0.46, 0.03, s * 0.46], 0.05, 0.03), S.limb([c * 0.46, 0.03, s * 0.46], [c * 0.55 - s * 0.05, 0.015, s * 0.55 + c * 0.05], 0.03, 0.014)]; }), ...[1, -1].flatMap((s) => [S.limb([s * 0.1, 1.02, 0.04], [s * 0.42, 0.9, 0.1], 0.05, 0.034), S.limb([s * 0.42, 0.9, 0.1], [s * 0.46, 1.02, 0.44], 0.034, 0.022)]));
  // Bark ridges run up the trunk; moss gathers where the light falls.
  const rough: Solid = (x, y, z) => wood(x, y, z) - (y > 0.3 ? 0.012 * sin(Math.atan2(z, x) * 9 + y * 5) : 0);
  f.add(mould(rough, [-0.66, -0.02, -0.66], [0.66, 1.4, 0.66], 0.06, (x, y, z) => { const m = wave(x, y, z, 9); return m > 0.3 && y > 0.35 ? '#7fae3c' : mix('#5a4030', '#a8845a', 0.5 + 0.5 * sin(Math.atan2(z, x) * 9 + y * 5)); }), [...f.bones.keys()].filter((n) => n !== 'cap'), bark);
  // The cap: dappled above, a wheel of glowing gills beneath.
  const lid = (R: number, H: number, at: P3, top: string, on: string, n = 26, bones?: string[]) => {
    const rows = [[0.03, 1], [0.35, 0.93], [0.66, 0.72], [0.88, 0.42], [1, 0.08], [0.95, -0.06], [0.8, 0.02]];
    f.add(skin(rows.map(([r, h], k) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU, w = 1 + 0.05 * sin(a * 3 + R * 9) * (k > 2 ? 1 : 0.4); return [at[0] + cos(a) * r * R * w, at[1] + h * H + 0.03 * R * sin(a * 2 + 1) * r, at[2] + sin(a) * r * R * w] as P3; })), (r, c) => (r > 3 ? '#ffe9c4' : mix(top, '#5a1f4a', r * 0.12 + (c % 2) * 0.05)), false), bones ?? on, { rough: 0.45, kind: 'cloth' });
    for (let i = 0, spots = R > 0.3 ? 11 : 4; i < spots; i++) {
      const u = 0.12 + 0.72 * Math.sqrt((i + 0.4) / spots), a = i * 2.4, h = 1 - 0.95 * u ** 2.6, up = new THREE.Vector3(cos(a) * u * H * 1.6, R * 0.62, sin(a) * u * H * 1.6).normalize();
      f.add(ball([0, 0, 0], R * (0.13 - 0.05 * u + 0.03 * sin(i * 5)), '#fff2d8', 8, 4, [1, 0.22, 1]).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)).translate(at[0] + cos(a) * u * R, at[1] + h * H, at[2] + sin(a) * u * R), bones ?? on, { rough: 0.8 });
    }
    const blades = n, p: number[] = [];
    for (let i = 0; i < blades; i++) { const a = (i / blades) * TAU, c = cos(a), s = sin(a), q = (r: number, y: number) => [at[0] + c * r * R, at[1] + y * H, at[2] + s * r * R]; const A = q(0.16, -0.18), B = q(0.92, -0.02), C = q(0.75, 0.16), D = q(0.16, 0.16); p.push(...A, ...B, ...C, ...A, ...C, ...D, ...C, ...B, ...A, ...D, ...C, ...A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    f.add(dye(g, '#7dffd0'), on, { glow: 0.75, rough: 0.6 });
  };
  lid(0.56, 0.36, [0, 1.3, 0], '#d8483a', 'cap', 30);
  f.add(dye(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 12).translate(0, 1.29, 0), '#c9a878'), 'cap', bark);
  // Children grow on the shoulder until they are old enough to walk.
  for (const [x, y, z, r, c] of [[-0.24, 1.1, -0.1, 0.15, '#e08a2f'], [-0.13, 0.9, -0.23, 0.1, '#d8483a'], [0.2, 0.84, -0.16, 0.12, '#b04a9a']] as const) { lid(r, r * 0.7, [x, y, z], c, 'stem', 12); f.add(bar([[x * 0.4, y - r * 1.1, z * 0.4], [x * 0.9, y - r * 0.6, z * 0.9], [x, y + r * 0.1, z]], r * 0.17, '#c9a878', 5, 4), 'stem', bark); }
  // No eyes: a spiral of light pores up the front that ripples as it thinks.
  for (let i = 0; i < 13; i++) { const u = i / 12, a = PI / 2 + 0.95 * sin(u * 5.2), R = 0.185 - u * 0.05, y = 0.66 + u * 0.52; f.add(ball([cos(a) * R, y, sin(a) * R], 0.026 - 0.009 * u, i % 3 ? '#9dffe0' : '#ffe58a', 8, 6), 'stem', { glow: 1.9, kind: 'eye' }); }
  for (const s of [1, -1]) for (const t of [-0.6, 0, 0.6]) f.add(bar([[s * 0.46, 1.02, 0.44], [s * 0.46 + sin(t) * 0.05, 1.05, 0.52], [s * 0.46 + sin(t) * 0.05, 1.03 + abs(t) * 0.05, 0.59]], 0.01, '#8a6a46', 4, 5), s > 0 ? 'twigR' : 'twigL', bark);
  // Bulbs hung from the cap's rim, prayer ribbons, and a bell on a hooked bough.
  for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + 0.35, l = 0.12 + (k % 3) * 0.05, x = cos(a) * 0.5, z = sin(a) * 0.5; f.add(bar([[x, 1.3, z], [x, 1.3 - l, z]], 0.004, '#8a6a46', 3), 'cap').add(ball([x, 1.28 - l, z], 0.027, k % 2 ? '#ffd27a' : '#9dffe0', 8, 6, [1, 1.3, 1]), 'cap', { glow: 1.8 }); }
  for (let k = 0; k < 4; k++) { const a = PI / 2 + (k - 1.5) * 0.75 + PI; f.add(skin(Array.from({ length: 5 }, (_, i) => { const u = i / 4, x = cos(a) * (0.16 + u * 0.06), z = sin(a) * (0.16 + u * 0.06); return [[-0.03, 0], [0, 0.006], [0.03, 0], [0, -0.006]].map(([e, d]) => [x - sin(a) * e + cos(a) * d, 1.12 - u * 0.42, z + cos(a) * e + sin(a) * d] as P3); }), k % 2 ? '#3aa6a0' : '#f2c14a'), 'stem', { rough: 0.95, kind: 'cloth' }); }
  f.add(bar([[0.47, 0.3, 0.55], [0.47, 1.45, 0.55], [0.42, 1.62, 0.62], [0.36, 1.55, 0.7]], 0.017, '#6d4c34', 6, 12), 'twigR', bark).add(skin([[0.012, 1.53], [0.035, 1.51], [0.045, 1.45], [0.07, 1.41]].map(([r, y]) => ring(0, r, r, r, 12).map(([x, z]) => [0.36 + x, y, 0.7 + z] as P3)), '#d9a441'), 'twigR', { metal: 0.9, rough: 0.3 });
  return f.add(ball([0.36, 1.415, 0.7], 0.02, '#ffd27a', 7, 5), 'twigR', { glow: 1.6 });
}
function sporrelPose(r: Rig, f: Feeling): void {
  const breath = sin(f.t * 0.8), sway = sin(f.phase * TAU);
  r.root('stem', 0.03 * sway * f.walk, 0.012 * breath - 0.1 * f.alarm + 0.02 * abs(sway) * f.walk, 0, 0.1 * f.walk + 0.03 * sin(f.t * 0.47), 0.2 * sin(f.t * 0.3) * (1 - f.walk), 0.05 * sin(f.t * 0.6) + 0.06 * sway * f.walk);
  r.child('cap', 'stem', 0.05 * sin(f.t * 0.7 - 0.8) + 0.12 * f.talk * sin(f.t * 1.9) + 0.18 * f.alarm, 0.1 * f.talk * sin(f.t * 1.2), 0.06 * sin(f.t * 0.6 - 0.9) + 0.09 * f.talk * sin(f.t * 1.5));
  const puff = 1 + 0.02 * breath + 0.05 * f.talk * sin(f.t * 3.2) - 0.2 * f.alarm; r.get('cap').scale.set(puff, 2 - puff, puff);
  for (let k = 0; k < 5; k++) { const { a, names: [n, m] } = ROOTS[k]; r.limb(n, m, 'stem', step(_u, r.rest.get(m)!.to, f.phase + ((k * 2) % 5) / 5, f, 0.13, f.stride), cos(a) * 0.5, 1, sin(a) * 0.5); }
  const g = f.talk;
  r.limb('boughR', 'twigR', 'stem', _t.set(0.46, 1.02 + 0.02 * breath + 0.1 * g * sin(f.t * 1.4) + 0.05 * f.alarm, 0.45 + 0.05 * sway * f.walk), 1, -0.7, 0);
  r.limb('boughL', 'twigL', 'stem', _t.set(-0.46 - 0.05 * g * sin(f.t), 1.02 + 0.02 * breath + g * (0.18 + 0.16 * sin(f.t * 1.8)) + 0.4 * f.alarm, 0.45 - 0.1 * f.alarm), -1, -0.7, 0);
  r.get('twigR').quaternion.identity();
}

const SPECIES: Record<AlienKind, Species> = {
  vesh: { frame: veshFrame, pose: veshPose, stride: 0.9, tints: ['#ffffff', '#ffd0e8', '#b8ffe6', '#ffe6b0'], cloths: ['#ffffff'], sheen: 0.6, grain: 0, far: 0.1 },
  korrim: { frame: korrimFrame, pose: korrimPose, stride: 0.75, tints: ['#ffffff', '#ffd2b0', '#b8c8dc', '#9a90a0', '#cfe0b8'], cloths: ['#ffffff', '#8fd0ff', '#ff9a8a'], sheen: 0, grain: 0.55, far: 0.13 },
  threll: { frame: threllFrame, pose: threllPose, stride: 1.25, tints: ['#ffffff', '#ffa8c8', '#c8b0ff', '#ffe08a'], cloths: ['#ffffff', '#9ab8ff', '#a8ffb8', '#ffd890'], sheen: 1, grain: 0.05, far: 0.075 },
  ombari: { frame: ombariFrame, pose: ombariPose, stride: 0.62, tints: ['#ffffff', '#a8d8ff', '#c8ffb0', '#f0b8ff'], cloths: ['#ffffff', '#ffb0a0', '#c8ff9a', '#ffe08a'], sheen: 0.25, grain: 0.12, far: 0.09 },
  sporrel: { frame: sporrelFrame, pose: sporrelPose, stride: 0.5, tints: ['#ffffff', '#ffe0c0', '#c8d8c0', '#d8c8e8'], cloths: ['#ffffff', '#a8c8ff', '#ffe08a', '#d0a8ff'], sheen: 0, grain: 0.4, far: 0.1 },
};

/** Skin tints, pores, blinking and inner light, all in one standard material. */
function flesh(species: Species, uniforms: Record<string, THREE.IUniform>, clear: boolean, thin = clear): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: clear, depthWrite: !clear, side: thin ? THREE.DoubleSide : THREE.FrontSide });
  const sheen = species.sheen.toFixed(2), grain = species.grain.toFixed(2);
  material.customProgramCacheKey = () => `alien ${sheen} ${grain} ${clear}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSurface; varying vec4 vSurface; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface; vRest = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vSurface; varying vec3 vRest; uniform vec3 uSkin, uCloth; uniform float uBlink, uPulse, uFlush, uTime;
float pore(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = vec4(0.0, 57.0, 113.0, 170.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(h) * 43758.5453), b = fract(sin(h + 1.0) * 43758.5453); a = mix(a, b, f.x); return mix(mix(a.x, a.y, f.y), mix(a.z, a.w, f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
bool hide = vSurface.w < -0.5 && vSurface.w > -1.5; float eye = step(0.5, vSurface.w), n0 = 0.5;
if (hide) diffuseColor.rgb *= uSkin; else if (vSurface.w < -1.5) diffuseColor.rgb *= uCloth;
diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * vec3(0.16, 0.12, 0.13), eye * uBlink);
if (vSurface.w < -0.5) { n0 = pore(vRest * 34.0); diffuseColor.rgb *= 1.0 + ${grain} * (0.7 * n0 + 0.3 * pore(vRest * 9.0) - 0.5); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurface.y + (n0 - 0.5) * 0.3, 0.04, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.z;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${species.grain > 0 ? `if (hide) { vec3 q = vRest * 34.0; normal = normalize(normal - ${(species.grain * 0.7).toFixed(2)} * vec3(pore(q + vec3(0.6, 0.0, 0.0)) - n0, pore(q + vec3(0.0, 0.6, 0.0)) - n0, pore(q + vec3(0.0, 0.0, 0.6)) - n0)); }` : ''}
float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
${species.sheen > 0 ? `if (hide) diffuseColor.rgb = mix(diffuseColor.rgb, 0.5 + 0.5 * cos(6.2832 * (rim * 0.8 + vRest.y * 0.35 + vec3(0.0, 0.33, 0.67))), ${sheen} * rim * 0.75);` : ''}
${clear ? 'diffuseColor.a = clamp(0.16 + rim * 0.75 + 0.1 * uFlush, 0.0, 0.92);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * vSurface.x * (1.0 - eye * uBlink) * mix(1.0, 0.55 + 0.9 * pow(0.5 + 0.5 * sin(uTime * 5.0 - vRest.y * 9.0), 2.0), uPulse) + vec3(1.0, 0.12, 0.05) * uFlush * rim * 0.5;`);
  };
  return material;
}

/** Snaps a body to a grid and drops what collapses: cheap, and at forty metres nobody can tell. */
function coarsen(source: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const p = source.attributes.position, c = source.attributes.color, s = source.attributes.aSurface, cells = new Map<string, number>(), sums: number[] = [], index: number[] = [], seen = new Set<string>(), order = source.index!;
  const at = (i: number) => {
    const key = `${Math.round(p.getX(i) / cell)},${Math.round(p.getY(i) / cell)},${Math.round(p.getZ(i) / cell)}`;
    let id = cells.get(key);
    if (id === undefined) { cells.set(key, (id = cells.size)); sums.push(...Array<number>(11).fill(0)); }
    const add = [1, p.getX(i), p.getY(i), p.getZ(i), c.getX(i), c.getY(i), c.getZ(i), s.getX(i), s.getY(i), s.getZ(i), s.getW(i) < 0 ? s.getW(i) : 0];
    for (let k = 0; k < 11; k++) sums[id * 11 + k] += add[k];
    return id;
  };
  for (let i = 0; i < order.count; i += 3) { const t = [at(order.getX(i)), at(order.getX(i + 1)), at(order.getX(i + 2))], key = [...t].sort((a, b) => a - b).join(); if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2] || seen.has(key)) continue; seen.add(key); index.push(...t); }
  const n = cells.size, take = (from: number, size: number) => new THREE.Float32BufferAttribute(Array.from({ length: n * size }, (_, i) => sums[Math.floor(i / size) * 11 + from + (i % size)] / sums[Math.floor(i / size) * 11]), size), g = new THREE.BufferGeometry();
  g.setAttribute('position', take(1, 3)); g.setAttribute('color', take(4, 3)); g.setAttribute('aSurface', take(7, 4));
  g.setIndex(index); g.computeVertexNormals();
  // Where front and back of a thin part have fused, light it as if it bulged outwards.
  const q = g.attributes.position, m = g.attributes.normal;
  for (let i = 0; i < q.count; i++) { const l = Math.hypot(q.getX(i), q.getZ(i)) || 1, x = m.getX(i) + q.getX(i) / l, y = m.getY(i) + 0.25, z = m.getZ(i) + q.getZ(i) / l, k = Math.hypot(x, y, z) || 1; m.setXYZ(i, x / k, y / k, z / k); }
  return g;
}

interface Mould { rest: Map<string, Bone>; near: THREE.BufferGeometry; clear: THREE.BufferGeometry | null; far: THREE.BufferGeometry }
// shortcut: bodies are kept for the whole visit (five at most, about 5 MB), so meeting a people again costs nothing.
const moulds = new Map<AlienKind, Mould>();
function mouldOf(kind: AlienKind): Mould {
  let m = moulds.get(kind);
  if (m) return m;
  const f = SPECIES[kind].frame(), weld = (parts: THREE.BufferGeometry[]) => { parts.forEach((g) => { for (const n of Object.keys(g.attributes)) if (!KEEP.has(n)) g.deleteAttribute(n); }); const all = mergeGeometries(parts)!, one = mergeVertices(all, 1e-4); parts.forEach((g) => g.dispose()); all.dispose(); one.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 2); return one; };
  const near = weld(f.parts), clear = f.clear.length ? weld(f.clear) : null, both = clear ? mergeGeometries([near, clear])! : near, far = coarsen(both, SPECIES[kind].far);
  if (clear) both.dispose();
  moulds.set(kind, (m = { rest: f.bones, near, clear, far }));
  return m;
}
const KEEP = new Set(['position', 'normal', 'color', 'skinIndex', 'skinWeight', 'aSurface']);
const chance = (seed: number, k: number) => { const v = sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const person = (species: Species, seed: number) => ({ uSkin: { value: new THREE.Color(species.tints[Math.floor(chance(seed, 1) * species.tints.length)]) }, uCloth: { value: new THREE.Color(species.cloths[Math.floor(chance(seed, 2) * species.cloths.length)]) }, uBlink: { value: 0 }, uPulse: { value: 0 }, uFlush: { value: 0 }, uTime: { value: 0 } });

/**
 * One person. Under 'walk' the feet follow however fast `group` is really moved over the ground, so
 * they do not slide; left standing, it marks time.
 */
export function createAlien(kind: AlienKind, seed = 1): Alien {
  const species = SPECIES[kind], m = mouldOf(kind), uniforms = person(species, seed), rig = new Rig(m.rest), skeleton = new THREE.Skeleton(rig.bones, [...m.rest.values()].map((b) => new THREE.Matrix4().makeTranslation(-b.at.x, -b.at.y, -b.at.z)));
  const group = new THREE.Group(), lod = new THREE.LOD(), body = new THREE.Group(), materials = [flesh(species, uniforms, false)], size = 0.92 + chance(seed, 3) * 0.18;
  group.name = `Alien ${kind}`;
  body.add(...rig.bones);
  const wear = (geometry: THREE.BufferGeometry, material: THREE.Material) => { const mesh = new THREE.SkinnedMesh(geometry, material); mesh.bind(skeleton, new THREE.Matrix4()); mesh.boundingSphere = geometry.boundingSphere!.clone(); mesh.castShadow = material === materials[0]; body.add(mesh); };
  wear(m.near, materials[0]);
  if (m.clear) { const clear = flesh(species, uniforms, true); materials.push(clear); wear(m.clear, clear); }
  const thin = flesh(species, uniforms, false, true), distant = new THREE.Mesh(m.far, thin);
  materials.push(thin);
  body.scale.setScalar(size); distant.scale.setScalar(size);
  lod.addLevel(body, 0).addLevel(distant, FAR, 0.06);
  group.add(lod);
  const feel: Feeling = { t: 0, walk: 0, talk: 0, alarm: 0, stride: species.stride, phase: chance(seed, 4) }, last = new THREE.Vector3(NaN), now = new THREE.Vector3(), skew = chance(seed, 5) * 60;
  let pace = 0;
  const alien: Alien = {
    group,
    update(elapsed, dt, mood) {
      const ease = 1 - Math.exp(-dt * 5), t = elapsed + skew;
      feel.t = t;
      feel.walk += (+(mood === 'walk') - feel.walk) * ease; feel.talk += (+(mood === 'talk') - feel.talk) * ease; feel.alarm += (+(mood === 'alarm') - feel.alarm) * ease;
      group.getWorldPosition(now);
      const moved = Math.hypot(now.x - last.x, now.z - last.z);
      last.copy(now);
      pace += ((dt > 0 && moved > 1e-4 && moved < 1 ? moved / dt : species.stride * 0.9) - pace) * ease;
      feel.phase = (feel.phase + (pace * dt) / (species.stride * size)) % 1;
      uniforms.uTime.value = t % 1000; uniforms.uPulse.value = feel.talk; uniforms.uFlush.value = feel.alarm * (0.6 + 0.4 * sin(t * 9));
      const wink = (t * 0.23 + skew) % 1; uniforms.uBlink.value = wink < 0.035 ? sin((wink / 0.035) * PI) * (1 - feel.alarm) : 0;
      if (body.visible) species.pose(rig, feel);
    },
    dispose() { skeleton.dispose(); materials.forEach((x) => x.dispose()); group.removeFromParent(); },
  };
  alien.update(0, 0, 'idle');
  return alien;
}

/** Any number of one people in a single draw call, a few hundred triangles each, rocking gently: for a square seen from afar. */
export function createAlienCrowd(kind: AlienKind, places: ReadonlyArray<{ x: number; y: number; z: number; yaw: number }>, seed = 1): { group: THREE.InstancedMesh; update(elapsed: number): void; dispose(): void } {
  const species = SPECIES[kind], uniforms = person(species, seed), material = flesh(species, uniforms, false, true), dress = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key} crowd`;
  material.onBeforeCompile = (shader, renderer) => {
    dress.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('vRest = position;', 'vRest = position;\nfloat who = float(gl_InstanceID) * 2.4, sway = sin(uTime * 1.3 + who) * 0.05 * position.y; transformed.x += sway; transformed.y += 0.02 * sin(uTime * 2.1 + who); transformed.z += 0.6 * sway * cos(who);');
  };
  const group = new THREE.InstancedMesh(mouldOf(kind).far, material, places.length), dummy = new THREE.Object3D(), color = new THREE.Color();
  places.forEach(({ x, y, z, yaw }, i) => { dummy.position.set(x, y, z); dummy.rotation.y = yaw; dummy.scale.setScalar(0.9 + chance(seed + i, 3) * 0.2); dummy.updateMatrix(); group.setMatrixAt(i, dummy.matrix); group.setColorAt(i, color.set(species.tints[Math.floor(chance(seed + i, 1) * species.tints.length)])); });
  group.name = `Alien crowd ${kind}`;
  group.computeBoundingSphere();
  return { group, update: (elapsed) => { uniforms.uTime.value = elapsed % 1000; }, dispose: () => { material.dispose(); group.dispose(); group.removeFromParent(); } };
}

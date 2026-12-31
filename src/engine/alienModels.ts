import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bar, blend, carve, dye, mirrored, mould, ring, sinew, skin, solid, type P3, type Solid } from './skin';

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
export interface Alien { group: THREE.Group; /** The part that casts the shadow. */ shadow: THREE.Mesh; update(elapsed: number, dt: number, mood: AlienMood): void; dispose(): void }

const FAR = 42, TAU = Math.PI * 2, { sin, cos, abs, min, max, PI } = Math;
/** What a surface is made of. `kind`: skin and cloth take a tint of their own per person, eyes blink. */
interface Look { glow?: number; rough?: number; metal?: number; kind?: 'skin' | 'cloth' | 'eye' }
const KIND = { skin: -1, cloth: -2, eye: 1 } as const;
interface Bone { at: THREE.Vector3; to: THREE.Vector3; r: number; index: number }
const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1));
const wave = (x: number, y: number, z: number, f: number) => sin(x * f + 1.3 * sin(z * f * 0.7)) * sin(y * f * 0.9 + 1.1 * cos(x * f * 0.8)) * cos(z * f + 0.7);
const S = solid, smooth = THREE.MathUtils.smoothstep;
/** A real eye: white, dark rim, streaked iris and pupil, painted round the axis it looks along. */
function eyeball(c: P3, r: number, look: P3, iris: string, deep: string, pupil = 0.32, white = '#d9cfb8', slit = 1): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 28, 20).toNonIndexed(), p = g.attributes.position, colors = new Float32Array(p.count * 3), way = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...look).normalize());
  g.rotateX(PI / 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r, out = z > 0 ? Math.hypot(x, y) : 1.2, hole = Math.hypot(x * slit, y / slit), streak = 0.5 + 0.5 * sin(Math.atan2(y, x) * 14 + out * 9);
    const tint = hole < pupil ? new THREE.Color('#050406') : out < 0.72 ? mix(iris, deep, smooth(out, 0.35, 0.72) * 0.75 + streak * 0.25) : out < 0.8 ? new THREE.Color('#0c080a') : mix(white, '#6d3b34', smooth(out, 0.8, 1.15) * 0.6);
    colors.set([tint.r, tint.g, tint.b], i * 3);
    if (z > 0 && out < 0.72) p.setZ(i, p.getZ(i) + r * 0.09 * (1 - (out / 0.72) ** 2));
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g.applyQuaternion(way).translate(...c);
}
/** Lets neighbouring panels run into each other: hard-edged colours are what gives a model away. */
function soften(g: THREE.BufferGeometry): void {
  const p = g.attributes.position, c = g.attributes.color, met = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) { const key = `${Math.round(p.getX(i) * 4e3)},${Math.round(p.getY(i) * 4e3)},${Math.round(p.getZ(i) * 4e3)}`; met.get(key)?.push(i) ?? met.set(key, [i]); }
  for (const same of met.values()) { const sum = [0, 0, 0]; for (const i of same) { sum[0] += c.getX(i); sum[1] += c.getY(i); sum[2] += c.getZ(i); } for (const i of same) c.setXYZ(i, sum[0] / same.length, sum[1] / same.length, sum[2] / same.length); }
}
const ball = (c: P3, r: number, color: THREE.ColorRepresentation, w = 12, h = 8, squash: P3 = [1, 1, 1]) => dye(new THREE.SphereGeometry(r, w, h).scale(...squash).translate(...c), color);

/** Bar that narrows to a point: fingers, claws, feelers. */
function taper(points: P3[], from: number, to: number, color: string, tip = color, sides = 8, steps = 9): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), frames = path.computeFrenetFrames(steps, false);
  return skin(Array.from({ length: steps + 1 }, (_, i) => { const u = i / steps, at = path.getPointAt(u), r = from + (to - from) * u; return Array.from({ length: sides }, (_, k) => { const a = (k / sides) * TAU, n = frames.normals[i], b = frames.binormals[i]; return [at.x + r * (cos(a) * n.x + sin(a) * b.x), at.y + r * (cos(a) * n.y + sin(a) * b.y), at.z + r * (cos(a) * n.z + sin(a) * b.z)] as P3; }); }), (r) => mix(color, tip, r / steps));
}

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
    if (!part.index) soften(part);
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
interface Feeling { t: number; walk: number; talk: number; alarm: number; stride: number; phase: number; /** Something done to pass the time, 0 to 1 and back, by one who only stands there. */ act: number }
interface Species { frame: () => Frame; pose: (rig: Rig, f: Feeling) => void; stride: number; tints: string[]; cloths: string[]; sheen: number; grain: number; far: number; cracks?: boolean; /** Sets `tone` and `high`, the shade and the height of the hide at `p`; `cell` and `pore` are to hand. */ hide?: string }

/** Stuffed leather: a box without a hard edge on it. */
const pad = (w: number, h: number, d: number): THREE.BufferGeometry => mergeVertices(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.32));

/** A foot's way round one stride: on the ground moving back, then lifted forward. */
function step(out: THREE.Vector3, at: THREE.Vector3, phase: number, f: Feeling, lift: number, reach: number): THREE.Vector3 {
  const p = ((phase % 1) + 1) % 1, down = 0.62, swing = max(0, (p - down) / (1 - down)), z = p < down ? 0.5 - p / down : -0.5 + swing * swing * (3 - 2 * swing);
  return out.copy(at).add(_d.set(0, sin(swing * PI) * lift * f.walk, z * reach * down * f.walk));
}

// ==================== vesh ====================
const SPOKES = 7;
function veshFrame(): Frame {
  const f = new Frame().bone('bell', [0, 1.62, 0], [0, 1.9, 0], 0.4).bone('heart', [0, 1.5, 0], [0, 1.62, 0]);
  const glass = { glow: 0.12, rough: 0.08, kind: 'skin' } as const, brass = { metal: 0.9, rough: 0.38 }, wet = { rough: 0.38, kind: 'skin' } as const;
  // The bell: a dome that thins to a ruffled hem.
  const dome: P3[][] = Array.from({ length: 19 }, (_, k) => {
    const u = k / 18, q = u * 1.72, r = 0.47 * sin(min(q, PI / 2)) + 0.05 * smooth(u, 0.86, 1), y = 0.43 * cos(q) + 0.02, hem = smooth(u, 0.55, 1);
    return Array.from({ length: 84 }, (_, i) => { const a = (i / 84) * TAU, w = 1 + hem * (0.045 * cos(a * SPOKES) + 0.03 * smooth(u, 0.8, 1) * sin(a * SPOKES * 3)); return [cos(a) * max(r, 0.004) * w, 1.66 + y + hem * hem * (0.05 * cos(a * SPOKES) + 0.02 * sin(a * SPOKES * 3 + 1)), sin(a) * max(r, 0.004) * w]; });
  });
  f.add(skin(dome, (r, c) => { const line = abs(((c / 84) * SPOKES) % 1 - 0.5) < 0.07; return r > 16 ? '#e9b7c9' : line && r > 2 ? mix('#e8e2ff', '#c98fb4', r / 18) : mix('#8f9fe8', '#4f6fae', r / 18); }, false), 'bell', glass, f.clear);
  // Hairs along the hem.
  for (let k = 0; k < 42; k++) { const a = (k / 42) * TAU, l = 0.1 + 0.09 * (0.5 + 0.5 * sin(k * 5.7)), R = 0.5; f.add(bar([[cos(a) * R, 1.57, sin(a) * R], [cos(a + 0.04) * (R + 0.02), 1.57 - l * 0.5, sin(a + 0.04) * (R + 0.02)], [cos(a - 0.02) * R * 0.97, 1.57 - l, sin(a - 0.02) * R * 0.97]], 0.0035, '#d9c4e6', 3, 4), 'bell', { glow: 0.35, rough: 0.3 }, f.clear); }
  // Seen through it: a folded brain round a lamp of a heart, and the canals that feed the hem.
  const folds = blend(0.03, S.egg([0, 1.84, 0], [0.17, 0.11, 0.17]), S.egg([0, 1.74, 0], [0.11, 0.09, 0.11]));
  f.add(mould((x, y, z) => folds(x, y, z) - 0.017 * sin(Math.atan2(z, x) * 5 + 3 * sin(y * 30) + Math.hypot(x, z) * 34), [-0.22, 1.62, -0.22], [0.22, 1.99, 0.22], 0.021, (_x, _y, _z, _u, h) => mix('#e8a79a', '#5e2440', h * 1.6), 0.7), 'heart', { glow: 0.3, rough: 0.3 });
  f.add(ball([0, 1.7, 0], 0.075, '#ffd9a0', 18, 12, [1, 1.3, 1]), 'heart', { glow: 1.7 });
  for (let k = 0; k < SPOKES; k++) { const a = ((k + 0.5) / SPOKES) * TAU; f.add(bar([[cos(a) * 0.1, 1.93, sin(a) * 0.1], [cos(a) * 0.3, 1.88, sin(a) * 0.3], [cos(a) * 0.43, 1.7, sin(a) * 0.43], [cos(a) * 0.46, 1.58, sin(a) * 0.46]], 0.006, '#9fd8e8', 4, 9), 'bell', { glow: 0.5 }); }
  // One body under the bell: a brow all the way round, seven sockets, and a mantle that runs down into the arms.
  f.bone('upR', [0.17, 1.4, 0.12], [0.36, 1.1, 0.24], 0.04).bone('loR', [0.36, 1.1, 0.24], [0.3, 0.86, 0.52], 0.03).bone('upL', [-0.17, 1.4, 0.12], [-0.36, 1.1, 0.24], 0.04).bone('loL', [-0.36, 1.1, 0.24], [-0.3, 0.86, 0.52], 0.03);
  const seat = Array.from({ length: SPOKES }, (_, k) => (k / SPOKES) * TAU + PI / 2), arms = [1, -1].map((s) => sinew(0.05, [s * 0.15, 1.42, 0.1, 0.075], [s * 0.27, 1.28, 0.18, 0.055], [s * 0.36, 1.1, 0.24, 0.05], [s * 0.34, 0.98, 0.37, 0.043], [s * 0.3, 0.86, 0.5, 0.034], [s * 0.3, 0.845, 0.545, 0.036]));
  const brow = blend(0.05, S.egg([0, 1.49, 0], [0.31, 0.1, 0.31]), S.egg([0, 1.36, 0], [0.21, 0.17, 0.21]), S.egg([0, 1.2, 0], [0.1, 0.16, 0.1]), ...seat.map((a) => S.egg([cos(a) * 0.27, 1.5, sin(a) * 0.27], [0.085, 0.06, 0.085])));
  const cut = seat.map((a) => S.ball([cos(a) * 0.315, 1.462, sin(a) * 0.315], 0.043)), sockets: Solid = (x, y, z) => min(...cut.map((c) => c(x, y, z)));
  const lids = seat.map((a) => S.egg([cos(a) * 0.3, 1.488, sin(a) * 0.3], [0.05, 0.022, 0.05]));
  const mantle = blend(0.03, blend(0.06, carve(0.015, brow, sockets), ...arms), ...lids);
  f.add(mould(mantle, [-0.44, 0.78, -0.4], [0.44, 1.62, 0.62], 0.0255, (x, y, z, up, h) => mix(mix('#3a3566', '#8c7fae', 0.5 + 0.5 * wave(x, y, z, 21) * 0.8 - up * 0.2).getStyle(), '#1a1230', h * 1.5).lerp(new THREE.Color('#d9a9b8'), smooth(z, 0.42, 0.55) * 0.6), 0.75), ['heart', 'upR', 'loR', 'upL', 'loL'], wet);
  for (const a of seat) f.add(eyeball([cos(a) * 0.29, 1.462, sin(a) * 0.29], 0.038, [cos(a), -0.05, sin(a)], '#e0b85a', '#7a4a1c', 0.3, '#e6dcc8', 1.5), 'heart', { rough: 0.03, glow: 0.08, kind: 'eye' });
  for (const [r, y, w] of [[0.222, 1.36, 0.012], [0.19, 1.27, 0.008]] as const) f.add(dye(new THREE.TorusGeometry(r, w, 8, 60).rotateX(PI / 2).translate(0, y, 0), '#8a6a34'), 'heart', brass);
  for (let k = 0; k < SPOKES; k++) { const a = seat[k] + 0.45; f.add(dye(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 16).rotateX(PI / 2).rotateY(PI / 2 - a).translate(cos(a) * 0.235, 1.3, sin(a) * 0.235), k % 2 ? '#a8843c' : '#5f9f94'), 'heart', brass).add(bar([[cos(a) * 0.232, 1.36, sin(a) * 0.232], [cos(a) * 0.235, 1.315, sin(a) * 0.235]], 0.0035, '#8a6a34', 4), 'heart', brass); }
  // Seven frilled ribbons trail below, thinning to threads.
  for (let k = 0; k < SPOKES; k++) {
    const a = ((k + 0.5) / SPOKES) * TAU + PI / 2, c = cos(a), s = sin(a), P = (r: number, y: number): P3 => [c * r, y, s * r], names = [`t${k}a`, `t${k}b`];
    f.bone(names[0], P(0.2, 1.4), P(0.24, 0.95), 0.03).bone(names[1], P(0.24, 0.95), P(0.2, 0.4), 0.02);
    f.add(skin(Array.from({ length: 40 }, (_, i) => { const u = i / 39, w = (0.075 * (1 - u) ** 0.8 + 0.006) * (1 + 0.16 * sin(i * 1.7 + k)), fr = 0.034 * sin(i * 1.15 + k) * (1 - u * 0.6), [x, y, z] = P(0.13 + 0.1 * smooth(u, 0, 0.35) + 0.04 * sin(u * 5 + k), 1.36 - u * (0.98 + 0.1 * sin(k * 3))); return [[-w, fr], [-w * 0.5, 0.012 - fr * 0.4], [0, 0.012], [w * 0.5, 0.012 + fr * 0.4], [w, -fr], [w * 0.5, -0.008 + fr * 0.4], [0, -0.01], [-w * 0.5, -0.008 - fr * 0.4]].map(([e, d]) => [x - s * e + c * d, y, z + c * e + s * d] as P3); }), (r, col) => (col === 0 || col === 3 || col === 4 || col === 7 ? mix('#c9a3c4', '#e8c9d0', r / 39) : mix('#5a5490', '#a88fc0', r / 39))), names, { glow: 0.08, rough: 0.26, kind: 'skin' });
    for (const [o, l] of [[0.05, 0.3], [-0.05, 0.42]]) f.add(bar([P(0.2, 0.62), [c * 0.22 - s * o, 0.62 - l * 0.5, s * 0.22 + c * o], [c * 0.2 - s * o * 1.6, 0.62 - l, s * 0.2 + c * o * 1.6]], 0.004, '#cfe3ff', 4, 8), names[1], { glow: 0.5, rough: 0.3 });
  }
  for (const side of [1, -1]) {
    const S2 = side > 0 ? 'R' : 'L';
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.5; f.add(taper([[side * 0.3 + cos(a) * 0.012, 0.848 + sin(a) * 0.012, 0.54], [side * 0.3 + cos(a) * 0.055, 0.83 + sin(a) * 0.05, 0.61], [side * 0.3 + cos(a) * 0.034, 0.81 + sin(a) * 0.034, 0.7]], 0.021, 0.006, '#b795b8'), `lo${S2}`, wet); }
    const wrist = dye(new THREE.TorusGeometry(0.047, 0.007, 8, 28).rotateX(0.7).translate(0.332, 0.95, 0.405), '#8a6a34'); f.add(side > 0 ? wrist : mirrored(wrist), `lo${S2}`, brass);
  }
  // Tuning globe held in the right hand: three rings about a spark.
  for (let k = 0; k < 3; k++) f.add(dye(new THREE.TorusGeometry(0.07 + k * 0.016, 0.0045, 6, 44).rotateX(k * 1.1).rotateY(k * 0.8).translate(0.3, 0.82, 0.72), '#b8924a'), 'loR', brass);
  return f.add(ball([0.3, 0.82, 0.72], 0.024, '#ff9a5a', 14, 10), 'loR', { glow: 2.4 });
}
function veshPose(r: Rig, f: Feeling): void {
  const beat = f.t * (1.5 + f.alarm * 3 + f.walk), push = max(0, sin(beat)) ** 2, lift = 0.09 * sin(beat - 0.9) + 0.05 * sin(f.t * 0.7) + f.alarm * 0.3, tilt = 0.24 * f.walk;
  r.root('bell', 0.03 * sin(f.t * 0.6), lift, 0, tilt + 0.05 * sin(f.t * 0.8) - 0.12 * f.act, 0.25 * sin(f.t * 0.23) + 0.7 * f.act * sin(f.t * 0.9), 0.05 * cos(f.t * 0.7));
  r.get('bell').scale.set(1 - push * 0.09, 1 + push * 0.08, 1 - push * 0.09);
  r.child('heart', 'bell', -tilt * 0.5, 0, 0);
  for (let k = 0; k < SPOKES; k++) {
    const a = ((k + 0.5) / SPOKES) * TAU + PI / 2, c = cos(a), s = sin(a), swing = 0.16 * sin(beat - 1.2 + k * 0.5) + push * 0.18 - 0.06 + f.alarm * 0.75 + f.act * (0.42 + 0.16 * sin(f.t * 2.2 + k * 1.8)), drag = 0.55 * f.walk;
    r.child(NAMES[k][0], 'heart', -swing * s + drag, 0, swing * c);
    r.child(NAMES[k][1], NAMES[k][0], -(swing * 0.6 + 0.2 * sin(beat - 2.3 + k)) * s + drag * 0.7, 0, (swing * 0.6 + 0.2 * sin(beat - 2.3 + k)) * c);
  }
  const g = f.talk;
  r.limb('upR', 'loR', 'heart', _t.set(0.3 + 0.12 * g * sin(f.t * 1.7), 0.93 + lift + g * (0.28 + 0.12 * sin(f.t * 2.3)) + f.alarm * 0.65 + 0.03 * sin(f.t) + f.act * (0.42 + 0.06 * sin(f.t * 2.6)), 0.5 - 0.15 * f.alarm - 0.12 * f.act), 1, -0.4, -0.4);
  r.limb('upL', 'loL', 'heart', _t.set(-0.3 - 0.2 * g * cos(f.t * 1.3), 0.92 + lift + g * (0.22 + 0.16 * cos(f.t * 1.9)) + f.alarm * 0.7 + 0.03 * cos(f.t * 1.1) + f.act * (0.42 - 0.06 * sin(f.t * 2.6)), 0.48 - 0.12 * f.alarm - 0.12 * f.act), -1, -0.4, -0.4);
}
const NAMES = Array.from({ length: SPOKES }, (_, k) => [`t${k}a`, `t${k}b`]);

// ==================== korrim ====================
const LEGS = [0, 1, 2].map((k) => ({ a: PI / 2 + PI + (k / 3) * TAU, names: [`hip${k}`, `shin${k}`, `sole${k}`], arm: PI / 2 + (k / 3) * TAU, arms: [`arm${k}`, `fist${k}`] }));
function korrimFrame(): Frame {
  const f = new Frame().bone('trunk', [0, 0.95, 0], [0, 1.5, 0], 0.35).bone('crown', [0, 1.55, 0], [0, 1.75, 0], 0.3), stone = { rough: 0.88, kind: 'skin' } as const, brass = { metal: 0.85, rough: 0.5 };
  const limbs: Solid[] = [], feet: Solid[] = [];
  for (const { a, names: [hip, shin, sole], arm, arms: [up, fist] } of LEGS) {
    const c = cos(a), s = sin(a), u = cos(arm), v = sin(arm), P = (r: number, y: number, w: number): [...P3, number] => [c * r, y, s * r, w], Q = (r: number, y: number, w: number): [...P3, number] => [u * r, y, v * r, w];
    f.bone(hip, [c * 0.3, 0.98, s * 0.3], [c * 0.58, 0.72, s * 0.58], 0.12).bone(shin, [c * 0.58, 0.72, s * 0.58], [c * 0.52, 0.14, s * 0.52], 0.1).bone(sole, [c * 0.52, 0.14, s * 0.52], [c * 0.52, 0, s * 0.52], 0.1);
    f.bone(up, [u * 0.36, 1.36, v * 0.36], [u * 0.74, 1.12, v * 0.74], 0.09).bone(fist, [u * 0.74, 1.12, v * 0.74], [u * 0.84, 0.66, v * 0.84], 0.09);
    limbs.push(sinew(0.09, P(0.26, 0.98, 0.2), P(0.45, 0.86, 0.17), P(0.59, 0.72, 0.135), P(0.57, 0.5, 0.125), P(0.53, 0.2, 0.15)), sinew(0.08, Q(0.3, 1.38, 0.2), Q(0.48, 1.33, 0.165), Q(0.74, 1.12, 0.105), Q(0.8, 0.95, 0.15), Q(0.83, 0.76, 0.105)));
    feet.push(S.egg([c * 0.54, 0.075, s * 0.54], [0.18, 0.1, 0.18]), ...[-0.62, 0, 0.62].map((q) => S.egg([c * 0.56 + cos(a + q) * 0.14, 0.055, s * 0.56 + sin(a + q) * 0.14], [0.075, 0.068, 0.075])));
    for (const q of [-1, 0, 1]) { const x = u * 0.84 - v * q * 0.07 + u * (q ? 0 : 0.06), z = v * 0.84 + u * q * 0.07 + v * (q ? 0 : 0.06); feet.push(S.limb([x, 0.7, z], [x * 1.02, 0.6, z * 1.02], 0.052, 0.046), S.limb([x * 1.02, 0.59, z * 1.02], [x * 0.96, 0.51, z * 0.96], 0.046, 0.032)); }
  }
  // One mass of rock, worn round where it bears weight and broken where it bends.
  const mass = blend(0.14, S.egg([0, 1.16, 0], [0.42, 0.44, 0.42]), S.egg([0, 1.42, 0], [0.4, 0.2, 0.4]), S.egg([0, 0.93, 0], [0.33, 0.2, 0.33]), ...limbs);
  const body = blend(0.05, mass, ...feet), chipped: Solid = (x, y, z) => body(x, y, z) + 0.02 * wave(x, y, z, 7.5) + 0.011 * wave(x + 4, y, z - 2, 17);
  const stain = (x: number, y: number, z: number, up: number, h: number) => { const m = wave(x, y, z, 5), base = mix('#4d4842', '#8b8172', 0.5 + 0.35 * wave(x + 9, y, z, 11) + 0.25 * up); return up > 0.35 && m > -0.1 ? base.lerp(new THREE.Color('#5c6636'), smooth(up, 0.35, 0.8) * smooth(m, -0.1, 0.35) * 0.85) : base.lerp(new THREE.Color('#25201d'), min(1, h * 1.3)); };
  f.add(mould(chipped, [-1.04, -0.05, -1.04], [1.04, 1.66, 1.04], 0.045, stain, 0.75), ['trunk', ...LEGS.flatMap((l) => [...l.names, ...l.arms])], stone);
  // Head: a low boulder, nine eyes sunk in the shade of its brow, and a vent that glows as it speaks.
  const eyes = Array.from({ length: 9 }, (_, k) => (k / 9) * TAU + PI / 2);
  const boulder = blend(0.07, S.egg([0, 1.62, 0], [0.33, 0.16, 0.33]), S.hoop(1.685, 0.275, 0.062), S.limb([0, 1.7, 0], [0, 1.9, 0], 0.2, 0.125)), hollowed = carve(0.03, carve(0.03, boulder, S.limb([0, 1.82, 0], [0, 2.1, 0], 0.06, 0.1)), S.hoop(1.605, 0.352, 0.034));
  f.add(mould((x, y, z) => hollowed(x, y, z) + 0.012 * wave(x, y, z, 14), [-0.44, 1.42, -0.44], [0.44, 2.04, 0.44], 0.03, stain, 0.8), 'crown', stone);
  for (const a of eyes) f.add(eyeball([cos(a) * 0.3, 1.603, sin(a) * 0.3], 0.036, [cos(a), 0, sin(a)], '#ffb04a', '#8a2f0c', 0.26, '#2a1712'), 'crown', { glow: 0.55, rough: 0.06, kind: 'eye' });
  f.add(ball([0, 1.84, 0], 0.075, '#ff7a2a', 14, 10), 'crown', { glow: 2 });
  // Rope girdle with a tally of tags, one for each arch the mason has raised.
  for (const [o, w] of [[0, 0], [0.024, 1.6], [-0.02, 3.1]]) f.add(bar(Array.from({ length: 33 }, (_, k) => { const a = (k / 32) * TAU, R = 0.452 + 0.012 * sin(a * 22 + w); return [cos(a) * R, 1.09 + o + 0.012 * cos(a * 22 + w), sin(a) * R] as P3; }), 0.014, '#8a7046', 6, 96), 'trunk', { kind: 'cloth', rough: 0.95 });
  for (let k = 0; k < 13; k++) { const a = (k / 13) * TAU + 0.2, l = 0.1 + (k % 3) * 0.03; f.add(dye(new THREE.CylinderGeometry(0.03, 0.024, l, 7).scale(1, 1, 0.35).rotateY(PI / 2 - a).translate(cos(a) * 0.485, 1.05 - l / 2, sin(a) * 0.485), k % 3 ? '#8a6232' : '#4f8f84'), 'trunk', brass); }
  for (const { a, names: [, shin] } of LEGS) f.add(dye(new THREE.TorusGeometry(0.147, 0.014, 8, 36).scale(1, 1, 1.6).rotateX(PI / 2).translate(cos(a) * 0.545, 0.34, sin(a) * 0.545), '#7a5a30'), shin, brass);
  // Setting-maul in the front hand, plumb line in the next.
  const front = LEGS[0].arms[1], w = LEGS[1].arm;
  f.add(taper([[0.05, 0.63, 0.55], [0.052, 0.634, 0.9], [0.05, 0.63, 1.25]], 0.027, 0.023, '#3a2a1c', '#5a4028'), front, { rough: 0.75 }).add(mould(blend(0.02, S.block([0.05, 0.63, 1.22], [0.095, 0.17, 0.095], 0.03)), [-0.07, 0.42, 1.08], [0.17, 0.84, 1.36], 0.028, (_x, y, _z, _u, h) => mix('#5b6168', '#23262a', h + abs(y - 0.63) * 1.4), 0.6), front, { metal: 0.85, rough: 0.42 });
  for (const y of [0.52, 0.74]) f.add(dye(new THREE.TorusGeometry(0.1, 0.012, 6, 24).rotateX(PI / 2).translate(0.05, y, 1.22), '#8a6232'), front, brass);
  return f.add(bar([[cos(w) * 0.84, 0.66, sin(w) * 0.84], [cos(w) * 0.84, 0.34, sin(w) * 0.84]], 0.005, '#b0a078', 4), LEGS[1].arms[1]).add(dye(new THREE.ConeGeometry(0.032, 0.1, 14).rotateX(PI).translate(cos(w) * 0.84, 0.29, sin(w) * 0.84), '#8a6232'), LEGS[1].arms[1], brass);
}
function korrimPose(r: Rig, f: Feeling): void {
  const breath = sin(f.t * 0.9), sway = sin(f.phase * TAU * 3);
  r.root('trunk', 0.02 * sway * f.walk, 0.015 * breath - 0.14 * f.alarm + 0.02 * abs(sway) * f.walk, 0, 0.05 * f.walk + 0.03 * sin(f.t * 0.5), 0.14 * sin(f.t * 0.31) * (1 - f.walk) + 0.06 * sway * f.walk, 0.03 * sin(f.t * 0.43));
  r.child('crown', 'trunk', 0.05 * f.talk * sin(f.t * 5) + 0.05 * f.act * max(0, sin(f.t * 4.2)), 0.5 * sin(f.t * 0.37) + 0.3 * f.talk * sin(f.t * 1.1), 0.05 * f.talk * cos(f.t * 4.1));
  r.get('crown').position.y += 0.02 * f.talk * abs(sin(f.t * 5)) - 0.05 * f.alarm;
  for (let k = 0; k < 3; k++) {
    const { a, arm, names: [hip, shin, sole], arms: [up, fist] } = LEGS[k], c = cos(a), s = sin(a), u = cos(arm), v = sin(arm);
    // Standing still, he shifts one foot now and then.
    const foot = step(_u, r.rest.get(shin)!.to, f.phase + k / 3, f, 0.2, f.stride);
    r.limb(hip, shin, 'trunk', foot, c, 0.9, s);
    const b = r.get(sole); b.position.copy(foot); b.quaternion.identity();
    const knock = f.act * (k ? 0.25 : 0.7 + 0.3 * sin(f.t * 4.2)), g = f.talk * (0.5 + 0.5 * sin(f.t * 1.9 + k * 2.1)), reach = 0.84 - 0.1 * g - 0.3 * knock;
    r.limb(up, fist, 'trunk', _t.set(u * reach, 0.68 + 0.03 * breath + 0.5 * g + 0.52 * knock + 0.75 * f.alarm + 0.05 * f.walk * sin(f.phase * TAU + k * 2.1), v * reach + 0.1 * f.walk * sin(f.phase * TAU + k * 2.1)), u, 0.7, v);
  }
}

// ==================== threll ====================
function threllFrame(): Frame {
  const f = new Frame().bone('body', [0, 1.35, 0], [0, 1.85, 0.05], 0.15).bone('tail', [0, 1.3, -0.12], [0, 0.95, -0.42], 0.12).bone('neckA', [0, 1.88, 0.04], [0, 2.1, 0.16], 0.05).bone('neckB', [0, 2.1, 0.16], [0, 2.36, 0.1], 0.05).bone('head', [0, 2.4, 0.1], [0, 2.44, 0.36], 0.08);
  const shell = { rough: 0.34, kind: 'skin' } as const, trim = { metal: 0.85, rough: 0.4 };
  for (const s of [1, -1]) { const n = s > 0 ? 'R' : 'L'; f.bone(`thigh${n}`, [s * 0.09, 1.3, 0], [s * 0.14, 0.86, 0.2], 0.05).bone(`hock${n}`, [s * 0.14, 0.86, 0.2], [s * 0.15, 0.36, -0.16], 0.035).bone(`foot${n}`, [s * 0.15, 0.36, -0.16], [s * 0.15, 0.03, 0.02], 0.03).bone(`arm${n}`, [s * 0.17, 1.78, 0.05], [s * 0.36, 1.42, 0.02], 0.03).bone(`wrist${n}`, [s * 0.36, 1.42, 0.02], [s * 0.34, 1.16, 0.38], 0.025); }
  // Flesh in one piece from the crown of the neck to the toes: keeled chest, wasp waist, a ringed tail, corded limbs.
  const trunk = blend(0.06, sinew(0.06, [0, 1.24, -0.02, 0.095], [0, 1.38, 0, 0.08], [0, 1.54, 0.01, 0.115], [0, 1.7, 0.03, 0.148], [0, 1.83, 0.04, 0.115], [0, 1.94, 0.05, 0.062]), S.egg([0, 1.68, 0.115], [0.085, 0.16, 0.07]), sinew(0.03, [0, 1.93, 0.055, 0.062], [0, 2.05, 0.13, 0.046], [0, 2.2, 0.165, 0.042], [0, 2.33, 0.13, 0.05], [0, 2.41, 0.11, 0.058]), sinew(0.05, [0, 1.27, -0.1, 0.085], [0, 1.15, -0.24, 0.135], [0, 1.0, -0.38, 0.115], [0, 0.85, -0.47, 0.045]));
  const limbs = [1, -1].map((s) => blend(0.035,
    sinew(0.04, [s * 0.085, 1.28, 0, 0.082], [s * 0.115, 1.08, 0.11, 0.072], [s * 0.14, 0.87, 0.2, 0.045], [s * 0.145, 0.7, 0.085, 0.045], [s * 0.15, 0.5, -0.06, 0.031], [s * 0.15, 0.36, -0.16, 0.034], [s * 0.15, 0.18, -0.06, 0.028], [s * 0.15, 0.06, 0, 0.03]),
    ...[-0.32, 0.32, 2.9].map((q) => sinew(0.02, [s * 0.15, 0.05, 0, 0.03], [s * 0.15 + sin(q) * 0.09, 0.042, cos(q) * 0.09, 0.026], [s * 0.15 + sin(q) * 0.16, 0.022, cos(q) * 0.16, 0.02])),
    sinew(0.04, [s * 0.13, 1.8, 0.045, 0.07], [s * 0.2, 1.73, 0.045, 0.055], [s * 0.285, 1.57, 0.035, 0.041], [s * 0.36, 1.42, 0.02, 0.034], [s * 0.357, 1.33, 0.14, 0.038], [s * 0.342, 1.18, 0.35, 0.025], [s * 0.34, 1.155, 0.39, 0.03])));
  const rings = (x: number, y: number, z: number) => (y > 1.94 ? sin((y + z * 0.4) * 110) * 0.004 : z < -0.1 && y > 0.78 && y < 1.4 ? sin((y - z) * 44) * 0.008 : abs(x) < 0.15 && y > 1.2 && z > 0.02 ? 0.004 * sin(y * 62) : 0), flesh = blend(0.05, trunk, ...limbs);
  const hide = (x: number, y: number, z: number, up: number, h: number) => { const band = 0.5 + 0.5 * rings(x, y, z) * 160, c = mix('#16302f', '#4f7264', 0.35 + 0.3 * wave(x, y, z, 23) + 0.22 * band + 0.15 * up); return c.lerp(new THREE.Color('#a39a72'), smooth(z, 0.06, 0.2) * smooth(y, 1.25, 1.5) * (y < 1.95 ? 0.7 : 0.25)).lerp(new THREE.Color('#0a1213'), min(0.85, h * 1.4)); };
  f.add(mould((x, y, z) => flesh(x, y, z) - rings(x, y, z), [-0.5, -0.02, -0.6], [0.5, 2.46, 0.5], 0.029, hide, 0.75), [...f.bones.keys()].filter((n) => n !== 'head'), shell);
  // The head: a swept crest, heavy brows, cheeks that fold into a hooked mouth.
  const face = blend(0.035, S.egg([0, 2.455, 0.12], [0.08, 0.075, 0.12]), sinew(0.04, [0, 2.5, 0.08, 0.055], [0, 2.575, -0.06, 0.044], [0, 2.63, -0.2, 0.012]), ...[1, -1].map((s) => S.egg([s * 0.052, 2.42, 0.2], [0.034, 0.036, 0.085])), sinew(0.03, [0, 2.44, 0.2, 0.058], [0, 2.4, 0.31, 0.04], [0, 2.335, 0.4, 0.018], [0, 2.3, 0.41, 0.01]), ...[1, -1].map((s) => sinew(0.02, [s * 0.05, 2.545, 0.08, 0.022], [s * 0.088, 2.525, 0.16, 0.019], [s * 0.06, 2.488, 0.24, 0.012])));
  const pits: Solid = (x, y, z) => Math.hypot(abs(x) - 0.082, y - 2.475, z - 0.165) - 0.044, small: Solid = (x, y, z) => Math.hypot(abs(x) - 0.045, y - 2.452, z - 0.262) - 0.013;
  const lids: Solid = (x, y, z) => S.egg([0.079, 2.503, 0.163], [0.047, 0.019, 0.05])(abs(x), y, z), skull = blend(0.012, carve(0.01, carve(0.008, face, pits), small), lids);
  f.add(mould((x, y, z) => skull(x, y, z) + 0.002 * wave(x, y, z, 60) - (y > 2.5 && z < 0.06 ? 0.004 * sin(z * 120) : 0), [-0.15, 2.26, -0.24], [0.15, 2.68, 0.44], 0.0135, (x, y, z, up, h) => hide(x, y, z, up, h).lerp(new THREE.Color('#c9b98a'), smooth(z, 0.26, 0.4) * 0.8), 0.7), 'head', shell);
  f.pair(eyeball([0.074, 2.472, 0.16], 0.04, [0.86, 0.12, 0.5], '#e8a03c', '#7a2410', 0.24, '#1c1512', 0.62), 'head', { rough: 0.03, glow: 0.12, kind: 'eye' }).pair(ball([0.045, 2.452, 0.258], 0.0115, '#120c0a', 10, 8), 'head', { rough: 0.03, kind: 'eye' });
  f.pair(taper([[0.03, 2.54, 0.13], [0.09, 2.72, 0.1], [0.19, 2.88, 0.2], [0.27, 2.85, 0.36]], 0.011, 0.003, '#3a4a3c', '#b89a5a', 6, 18), 'head', { rough: 0.5 }).pair(ball([0.27, 2.85, 0.36], 0.012, '#8ffcf0', 10, 8), 'head', { glow: 1.4 });
  f.pair(taper([[0.045, 2.375, 0.3], [0.06, 2.31, 0.38], [0.02, 2.25, 0.42]], 0.015, 0.004, '#4a5a4a', '#e0d2a4'), 'head', { rough: 0.35 });
  // The coat: two long wing cases, jewelled along the seam, hanging from the shoulders to the shins.
  f.bone('wingL', [-0.1, 1.86, -0.08], [-0.24, 0.7, -0.3], 0.1).bone('wingR', [0.1, 1.86, -0.08], [0.24, 0.7, -0.3], 0.1);
  f.pair(skin(Array.from({ length: 27 }, (_, i) => { const u = i / 26, w = (0.085 + 0.2 * sin(PI * min(1, u * 0.72 + 0.12))) * (1 - 0.6 * smooth(u, 0.9, 1)), y = 1.93 - u * 1.32, z = -0.1 - 0.2 * sin(u * 2.2), rib = 0.004 * sin(u * 46); return [[0.012, -0.05, 0], [w * 0.28, -0.082, 0], [w * 0.55, -0.09, 0], [w * 0.8, -0.066, 0], [w, -0.015, 0], [w * 1.12, 0.09, 0], [w * 1.1, 0.098, 1], [w * 0.96, 0.02, 1], [w * 0.55, -0.055, 1], [0.012, -0.03, 1]].map(([x, d, s]) => [x, y, z + (d - (s ? 0 : rib)) * (1 - u * 0.3)] as P3); }), (r, c, x, y) => (c === 0 || c === 9 || c === 5 || r > 24 ? '#8c7340' : c > 5 ? '#141c1e' : mix('#152e30', '#3f7a66', 0.4 + 0.4 * wave(x * 2, y, 0, 19) + 0.25 * sin(r * 1.8)))), 'wingR', { rough: 0.22, kind: 'skin' });
  // Tabard with a column of lit script, and a collar of office.
  for (const s of [1, -1]) f.bone(s > 0 ? 'sashF' : 'sashB', [0, 1.4, s * 0.13], [0, 0.85, s * 0.18], 0.05).add(skin(Array.from({ length: 6 }, (_, i) => { const u = i / 5, w = 0.1 + 0.025 * u, z = s * (0.125 + u * 0.05); return [[-w, z], [0, z + s * 0.02], [w, z], [0, z - s * 0.01]].map(([x, d]) => [x, 1.5 - u * 0.75, d] as P3); }), (r) => (r === 4 ? '#a08a50' : '#43202e')), s > 0 ? 'sashF' : 'sashB', { rough: 0.9, kind: 'cloth' });
  for (let i = 0; i < 6; i++) f.add(dye(new THREE.TorusGeometry(0.026, 0.006, 3, 5 + (i % 3)).rotateZ(i).translate(0, 1.4 - i * 0.095, 0.17 + i * 0.0085), '#8fd8c8'), 'sashF', { glow: 0.8 });
  f.add(dye(new THREE.TorusGeometry(0.128, 0.017, 10, 48).scale(1, 0.85, 1).rotateX(PI / 2).translate(0, 1.86, 0.045), '#8c7340'), 'body', trim);
  for (const s of [1, -1]) {
    const n = s > 0 ? 'R' : 'L', m = (g: THREE.BufferGeometry) => (s > 0 ? g : mirrored(g));
    f.add(m(skin(Array.from({ length: 5 }, (_, i) => { const u = i / 4, r = 0.047 + 0.012 * u; return Array.from({ length: 16 }, (_, k) => { const a = (k / 16) * TAU; return [0.355 + cos(a) * r, 1.37 - u * 0.1 + sin(a) * r * 0.8, 0.08 + u * 0.14 + sin(a) * r * 0.6] as P3; }); }), (r) => (r > 2 ? '#8c7340' : '#43202e'), false)), `wrist${n}`, { rough: 0.9, kind: 'cloth' });
    for (const q of [-0.024, 0, 0.024]) f.add(m(taper([[0.34 + q * 0.6, 1.16, 0.395], [0.335 + q * 1.5, 1.165, 0.45], [0.332 + q, 1.115, 0.515]], 0.013, 0.005, '#4f6a5c', '#d8cba0')), `wrist${n}`, { rough: 0.35 });
    // A small folded pair below the chest, for reading.
    f.add(m(taper([[0.1, 1.6, 0.12], [0.2, 1.43, 0.23], [0.18, 1.42, 0.27], [0.07, 1.47, 0.35]], 0.024, 0.009, '#2c4a42', '#8f8a62', 8, 14)), 'body', shell);
  }
  // Slate held by the small arms, and a staff with a ring of light in the right hand.
  f.add(dye(new THREE.BoxGeometry(0.24, 0.015, 0.17).rotateX(-0.6).translate(0, 1.475, 0.38), '#2a2230'), 'body', trim).add(dye(new THREE.PlaneGeometry(0.2, 0.13).rotateX(-PI / 2 + 0.6 - 1.2).translate(0, 1.486, 0.386), '#58e8d8'), 'body', { glow: 1.1 });
  f.add(taper([[0.33, 0.05, 0.47], [0.334, 0.9, 0.472], [0.326, 1.6, 0.468], [0.33, 2.3, 0.47]], 0.012, 0.015, '#2a1e1a', '#4a3524', 9, 16), 'wristR', { rough: 0.6 }).add(dye(new THREE.TorusGeometry(0.12, 0.011, 10, 56).translate(0.33, 2.43, 0.47), '#8c7340'), 'wristR', trim).add(ball([0.33, 2.43, 0.47], 0.04, '#8ffcf0', 10, 8), 'wristR', { glow: 2.4 });
  for (let k = 0; k < 3; k++) f.add(dye(new THREE.OctahedronGeometry(0.025).translate(0.33 + cos(k * 2.09 + 0.5) * 0.12, 2.43 + sin(k * 2.09 + 0.5) * 0.12, 0.47), '#ff5a8a'), 'wristR', { glow: 1.2 });
  return f;
}
function threllPose(r: Rig, f: Feeling): void {
  const sway = sin(f.phase * TAU), breath = sin(f.t * 1.1), look = sin(f.t * 0.41) + 0.5 * sin(f.t * 0.93), glance = Math.tanh(look * 3);
  r.root('body', 0.035 * sway * f.walk, 0.012 * breath - 0.14 * f.alarm + 0.03 * cos(f.phase * TAU * 2) * f.walk, 0, 0.12 * f.walk + 0.22 * f.alarm + 0.03 * f.talk * sin(f.t * 1.4), 0.07 * sway * f.walk, 0.04 * sin(f.t * 0.5) * (1 - f.walk));
  r.child('tail', 'body', 0.06 * breath - 0.25 * f.alarm, 0.05 * sway * f.walk, 0);
  r.child('neckA', 'body', 0.12 * f.walk * cos(f.phase * TAU * 2) - 0.25 * f.alarm + 0.08 * f.talk * sin(f.t * 2.1), 0.2 * glance, 0.05 * sin(f.t * 0.6));
  r.child('neckB', 'neckA', -0.1 * f.walk - 0.1 * f.alarm, 0.25 * glance, 0.05 * cos(f.t * 0.7));
  r.child('head', 'neckB', 0.1 * f.talk * sin(f.t * 4.3) - 0.12 * f.walk + 0.1 * f.alarm, 0.35 * glance, 0.2 * sin(f.t * 0.41 + 1) + 0.12 * f.talk * sin(f.t * 1.7) + 0.34 * f.act);
  const flare = 0.75 * f.alarm + 0.05 + 0.03 * breath + (f.alarm > 0.5 ? 0.05 * sin(f.t * 40) : 0) + 0.22 * f.act * max(0, sin(f.t * 1.7)) * (0.8 + 0.2 * sin(f.t * 34));
  r.child('wingL', 'body', 0.25 * f.walk + 0.5 * f.alarm, 0, -flare); r.child('wingR', 'body', 0.25 * f.walk + 0.5 * f.alarm, 0, flare);
  r.child('sashF', 'body', -0.2 * f.walk + 0.12 * f.walk * sin(f.phase * TAU * 2) + 0.03 * breath, 0, 0.06 * sway * f.walk); r.child('sashB', 'body', 0.2 * f.walk + 0.12 * f.walk * cos(f.phase * TAU * 2), 0, 0.06 * sway * f.walk);
  for (const s of [1, -1]) {
    const S = s > 0 ? 'R' : 'L', foot = r.rest.get(FOOT[S])!, p = f.phase + (s > 0 ? 0 : 0.5), ankle = step(_u, foot.at, p, f, 0.26, f.stride);
    ankle.x += s * 0.03 * f.alarm;
    r.limb(THIGH[S], HOCK[S], 'body', ankle, 0, 0.2, 1);
    const b = r.get(FOOT[S]); b.position.copy(ankle); b.quaternion.setFromEuler(_e.set(0.5 * f.walk * max(0, sin((p - 0.62) * TAU)), 0, 0));
  }
  const g = f.talk;
  r.limb('armL', 'wristL', 'body', _t.set(-0.34 - 0.12 * g * sin(f.t * 1.3) + 0.2 * f.act, 1.16 + 0.02 * breath + g * (0.34 + 0.12 * sin(f.t * 2.2)) + 0.5 * f.alarm + f.act * (0.9 + 0.16 * sin(f.t * 2.4)), 0.38 + 0.06 * sway * f.walk + 0.1 * g - 0.02 * f.act), -1, -0.2, -0.7);
  // The staff keeps its foot near the ground, so this hand moves little.
  r.limb('armR', 'wristR', 'body', _t.set(0.34, 1.17 + 0.05 * f.walk * max(0, sway) + 0.12 * f.alarm, 0.38 + 0.08 * f.walk * sway), 1, -0.2, -0.7);
  r.get('wristR').quaternion.identity();
}
const THIGH = { R: 'thighR', L: 'thighL' }, HOCK = { R: 'hockR', L: 'hockL' }, FOOT = { R: 'footR', L: 'footL' };

// ==================== ombari ====================
const PAWS = [[0.17, 0.2, 'fR'], [-0.17, 0.2, 'fL'], [0.18, -0.5, 'bR'], [-0.18, -0.5, 'bL']] as const;
function ombariFrame(): Frame {
  const f = new Frame().bone('chest', [0, 0.72, 0.16], [0, 1.16, 0.26], 0.14).bone('rump', [0, 0.66, 0.05], [0, 0.62, -0.5], 0.15).bone('tailA', [0, 0.6, -0.58], [0, 0.42, -0.95], 0.08).bone('tailB', [0, 0.42, -0.95], [0, 0.36, -1.4], 0.04).bone('head', [0, 1.26, 0.27], [0, 1.4, 0.42], 0.15);
  const wet = { rough: 0.4, kind: 'skin' } as const;
  for (const [x, z, n] of PAWS) f.bone(`leg${n}`, [x * 0.8, 0.62, z], [x * 1.35, 0.36, z + (z > 0 ? 0.03 : 0.07)], 0.07).bone(`paw${n}`, [x * 1.35, 0.36, z + (z > 0 ? 0.03 : 0.07)], [x * 1.35, 0.06, z], 0.045);
  for (const s of [1, -1]) f.bone(s > 0 ? 'armR' : 'armL', [s * 0.17, 1.08, 0.24], [s * 0.34, 0.84, 0.26], 0.05).bone(s > 0 ? 'handR' : 'handL', [s * 0.34, 0.84, 0.26], [s * 0.26, 0.82, 0.56], 0.04);
  const legs = PAWS.flatMap(([x, z]) => { const k: P3 = [x * 1.35, 0.36, z + (z > 0 ? 0.03 : 0.07)]; return [S.limb([x * 0.8, 0.62, z], k, 0.105, 0.065), S.limb(k, [x * 1.35, 0.06, z], 0.06, 0.045), S.limb([x * 1.35, 0.045, z], [x * 1.4, 0.035, z + 0.1], 0.05, 0.055)]; });
  const torso = blend(0.12, S.limb([0, 0.7, 0.16], [0, 1.12, 0.25], 0.17, 0.15), S.limb([0, 0.68, 0.1], [0, 0.63, -0.5], 0.18, 0.17), S.limb([0, 0.6, -0.55], [0, 0.42, -0.95], 0.14, 0.075), S.limb([0, 0.42, -0.95], [0, 0.36, -1.4], 0.075, 0.03));
  const arms = [1, -1].flatMap((s) => [S.limb([s * 0.17, 1.08, 0.24], [s * 0.34, 0.84, 0.26], 0.062, 0.045), S.limb([s * 0.34, 0.84, 0.26], [s * 0.26, 0.82, 0.54], 0.045, 0.035)]);
  const hide = (x: number, y: number, z: number, up: number, h: number) => {
    const spot = wave(x, y, z, 17) + 0.5 * wave(x + 3, y, z, 31), belly = smooth(up, 0.25, -0.75) + (z > 0.3 && y > 0.6 ? 0.55 : 0), back = mix('#3b3a3f', '#6d5a4a', 0.5 + 0.5 * wave(x, y, z, 6));
    return back.lerp(new THREE.Color(spot > 0.5 ? '#d98a2f' : '#8a4a24'), smooth(spot, 0.26, 0.42) * (1 - min(1, belly)) * 0.95).lerp(new THREE.Color('#cdb79c'), min(0.9, belly)).lerp(new THREE.Color('#241417'), min(0.8, h * 1.2));
  };
  const spine = blend(0.05, S.limb([0, 1.05, 0.13], [0, 0.86, -0.1], 0.05), S.limb([0, 0.86, -0.1], [0, 0.72, -0.6], 0.045), S.limb([0, 0.7, -0.6], [0, 0.5, -1.35], 0.03, 0.015));
  const flesh = blend(0.05, blend(0.07, torso, ...legs, ...arms), spine, ...[1, -1].flatMap((s) => [S.egg([s * 0.15, 0.72, -0.5], [0.09, 0.14, 0.13]), S.egg([s * 0.15, 0.7, 0.18], [0.075, 0.13, 0.1])]), ...PAWS.flatMap(([x, z]) => [-0.5, 0, 0.5].map((q) => S.limb([x * 1.38, 0.035, z + 0.07], [x * 1.38 + sin(q) * 0.07, 0.02, z + 0.07 + cos(q) * 0.07], 0.026, 0.017)))), names = [...f.bones.keys()];
  f.add(mould(flesh, [-0.46, -0.02, -1.46], [0.46, 1.34, 0.66], 0.033, hide, 0.75), names, wet);
  // Broad flat head: hooded eyes out on the corners, a wide seam of a mouth, nostrils, a loose throat.
  const crown = blend(0.05, S.block([0, 1.36, 0.32], [0.2, 0.085, 0.17], 0.08), S.egg([0, 1.34, 0.42], [0.17, 0.07, 0.11]), S.egg([0, 1.27, 0.34], [0.13, 0.08, 0.13]), S.ball([0.16, 1.44, 0.34], 0.07), S.ball([-0.16, 1.44, 0.34], 0.07), S.limb([0, 1.12, 0.25], [0, 1.3, 0.28], 0.115, 0.12), S.limb([0, 1.42, 0.2], [0, 1.44, 0.4], 0.04, 0.025));
  const mouth: Solid = (x, y, z) => max(abs(y - 1.318 - x * x * 1.5) - 0.0035, 0.36 - z), nose: Solid = (x, y, z) => Math.hypot(abs(x) - 0.045, y - 1.385, z - 0.525) - 0.011, holes: Solid = (x, y, z) => Math.hypot(abs(x) - 0.19, y - 1.455, z - 0.378) - 0.054;
  const hood: Solid = (x, y, z) => S.egg([0.182, 1.492, 0.366], [0.062, 0.022, 0.062])(abs(x), y, z), bag: Solid = (x, y, z) => S.egg([0.188, 1.415, 0.372], [0.054, 0.017, 0.056])(abs(x), y, z);
  f.add(mould(blend(0.014, carve(0.012, carve(0.008, carve(0.012, crown, mouth), nose), holes), hood, bag), [-0.32, 1.02, 0.06], [0.32, 1.58, 0.58], 0.0215, (x, y, z, up, h) => (y < 1.318 + x * x * 1.5 && z > 0.3 ? mix('#cdb79c', '#6a3a3a', h * 1.3) : hide(x, y, z - 0.4, up, h)), 0.75), 'head', wet);
  f.pair(eyeball([0.183, 1.455, 0.37], 0.049, [0.5, 0.05, 0.86], '#d9a53a', '#6a3a12', 0.3, '#2a1c16', 0.6), 'head', { rough: 0.03, glow: 0.06, kind: 'eye' });
  // Gills: three feathered plumes a side that flush when it is moved.
  for (let k = 0; k < 3; k++) {
    const a = -0.45 + k * 0.72, stem: P3[] = [[0.17, 1.36, 0.18], [0.27 + k * 0.01, 1.36 + sin(a) * 0.14, 0.08 - k * 0.02], [0.33, 1.36 + sin(a) * 0.31, -0.05 - k * 0.02]];
    f.bone(`gill${k}R`, stem[0], stem[2], 0.03).bone(`gill${k}L`, [-stem[0][0], stem[0][1], stem[0][2]], [-stem[2][0], stem[2][1], stem[2][2]], 0.03).pair(taper(stem, 0.02, 0.006, '#5a2a34', '#8a3a48', 8, 10), `gill${k}R`, { rough: 0.3, kind: 'skin' });
    for (let i = 1; i < 15; i++) { const u = i / 15, at = new THREE.Vector3(...stem[0]).lerp(new THREE.Vector3(...stem[1]), min(1, u * 2)).lerp(new THREE.Vector3(...stem[2]), max(0, u * 2 - 1)), l = 0.13 * sin(PI * (0.25 + u * 0.7)); for (const q of [1, -1]) f.pair(taper([[at.x, at.y, at.z], [at.x + 0.02, at.y + l * 0.3, at.z + q * l * 0.5], [at.x + 0.045, at.y + l * 0.12, at.z + q * l]], 0.006, 0.0015, '#8a3444', '#d97a86', 4, 4), `gill${k}R`, { rough: 0.35, glow: 0.05 }); }
  }
  // Quilted waistcoat, goggles, belt of tools, panniers.
  const wrap = (y0: number, y1: number, r0: number, r1: number, z0: number, z1: number, color: (c: number) => string, look: Look, on: string) => f.add(skin([0, 0.34, 0.68, 1].map((u) => ring(0, r0 + (r1 - r0) * u, r0 + (r1 - r0) * u, r0 + (r1 - r0) * u, 18).map(([x, q]) => [x, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u + q] as P3)), (_, c) => color(c), false), on, look);
  wrap(0.8, 1.13, 0.198, 0.178, 0.185, 0.252, (c) => (c < 1 || c > 16 ? '#9a7f48' : c % 3 ? '#34424a' : '#28343c'), { rough: 0.95, kind: 'cloth' }, 'chest');
  wrap(0.735, 0.8, 0.212, 0.206, 0.17, 0.185, () => '#5a3622', { rough: 0.6 }, 'chest');
  for (let k = 0; k < 7; k++) { const a = -0.5 + k * 0.7; f.add(dye(pad(0.07, 0.1 + (k % 2) * 0.03, 0.05).rotateY(a).translate(sin(a) * 0.225, 0.73, 0.17 + cos(a) * 0.225), k % 2 ? '#4a3020' : '#5e4029'), 'chest', { rough: 0.75 }); f.add(dye(new THREE.CylinderGeometry(0.009, 0.009, 0.12, 5).translate(sin(a + 0.3) * 0.232, 0.76, 0.17 + cos(a + 0.3) * 0.232), k % 2 ? '#8f969c' : '#9a7a3c'), 'chest', { metal: 0.9, rough: 0.35 }); }
  f.pair(dye(pad(0.11, 0.2, 0.26).translate(0.23, 0.64, -0.17), '#4f3524'), 'rump', { rough: 0.8 }).pair(dye(pad(0.125, 0.07, 0.275).translate(0.23, 0.72, -0.17), '#5a3622'), 'rump', { rough: 0.8 }).pair(ball([0.296, 0.66, -0.17], 0.016, '#e0b04c', 6, 5), 'rump', { metal: 0.9, rough: 0.3 });
  f.add(dye(new THREE.TorusGeometry(0.195, 0.02, 5, 22).scale(1, 0.95, 1).translate(0, 0.64, -0.17), '#5a3622'), 'rump', { rough: 0.7 });
  f.add(dye(new THREE.CylinderGeometry(0.055, 0.055, 0.42, 10).rotateZ(PI / 2).translate(0, 0.86, -0.2), '#4a5f58'), 'rump', { kind: 'cloth', rough: 0.95 });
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
  r.child('chest', 'rump', 0.05 * breath * (1 - f.walk) - 0.2 * f.alarm + 0.08 * f.walk + 0.05 * g * sin(f.t * 1.6) - 0.3 * f.act, -0.12 * sway * f.walk + 0.12 * glance, 0.05 * sin(f.t * 0.7));
  r.child('tailA', 'rump', 0.12 * sin(f.t * 0.9) - 0.45 * f.alarm, 0.35 * sin(f.t * 1.1) + 0.3 * sin(f.phase * TAU - 1) * f.walk, 0);
  r.child('tailB', 'tailA', 0.15 * sin(f.t * 0.9 - 1) - 0.4 * f.alarm, 0.5 * sin(f.t * 1.1 - 1) + 0.35 * sin(f.phase * TAU - 2) * f.walk, 0);
  r.child('head', 'chest', 0.12 * g * sin(f.t * 4.7) - 0.05 * f.walk + 0.12 * f.alarm + f.act * (0.42 + 0.05 * sin(f.t * 7)), 0.45 * glance * (1 - 0.8 * f.act), 0.22 * sin(f.t * 0.61) * (1 - f.walk * 0.6) + 0.12 * g * sin(f.t * 2.1));
  for (let k = 0; k < 3; k++) { const q = 0.16 * sin(f.t * 1.9 - k * 0.7) + 0.5 * f.alarm + 0.22 * g * sin(f.t * 5 - k) + 0.14 * f.act * sin(f.t * 9 - k); r.child(GILL[k][0], 'head', q * 0.4, 0, -q); r.child(GILL[k][1], 'head', q * 0.4, 0, q); }
  for (let k = 0; k < 4; k++) {
    const [x, , n] = PAWS[k], foot = step(_u, r.rest.get(PAW[k])!.to, f.phase + (k === 0 || k === 3 ? 0 : 0.5), f, 0.12, f.stride);
    foot.x += Math.sign(x) * 0.06 * f.alarm;
    r.limb(LEG[k], PAW[k], n[0] === 'f' ? 'chest' : 'rump', foot, Math.sign(x) * 0.6, 0, n[0] === 'f' ? 0.6 : 1);
  }
  r.limb('armR', 'handR', 'chest', _t.set(0.26 + 0.06 * sin(f.t * 1.2) * g, 0.82 + 0.02 * breath + g * (0.2 + 0.1 * sin(f.t * 2.6)) + 0.34 * f.alarm + 0.16 * f.act, 0.55 - 0.04 * f.act), 1, -0.6, -0.3);
  r.limb('armL', 'handL', 'chest', _t.set(-0.26 - 0.16 * g * (0.5 + 0.5 * sin(f.t * 1.9)) + 0.36 * f.act, 0.82 + 0.02 * breath + g * (0.26 + 0.14 * cos(f.t * 2.2)) + 0.4 * f.alarm + f.act * (0.2 + 0.05 * sin(f.t * 3.1)), 0.55 - 0.05 * g), -1, -0.6, -0.3);
  r.get('handR').quaternion.identity();
}
const GILL = [0, 1, 2].map((k) => [`gill${k}L`, `gill${k}R`]), LEG = PAWS.map(([, , n]) => `leg${n}`), PAW = PAWS.map(([, , n]) => `paw${n}`);

// ==================== sporrel ====================
const ROOTS = [0, 1, 2, 3, 4].map((k) => ({ a: PI / 2 + ((k + 0.5) / 5) * TAU, names: [`rootA${k}`, `rootB${k}`] }));
function sporrelFrame(): Frame {
  const f = new Frame().bone('stem', [0, 0.5, 0], [0, 1.2, 0], 0.16).bone('cap', [0, 1.32, 0], [0, 1.6, 0], 0.4), bark = { rough: 0.95, kind: 'skin' } as const;
  for (const { a, names: [n, m] } of ROOTS) f.bone(n, [cos(a) * 0.1, 0.52, sin(a) * 0.1], [cos(a) * 0.38, 0.4, sin(a) * 0.38], 0.05).bone(m, [cos(a) * 0.38, 0.4, sin(a) * 0.38], [cos(a) * 0.46, 0.02, sin(a) * 0.46], 0.04);
  for (const s of [1, -1]) f.bone(s > 0 ? 'boughR' : 'boughL', [s * 0.12, 1.02, 0.04], [s * 0.42, 0.9, 0.1], 0.03).bone(s > 0 ? 'twigR' : 'twigL', [s * 0.42, 0.9, 0.1], [s * 0.46, 1.02, 0.46], 0.025);
  const wood = blend(0.09, S.limb([0, 0.5, 0], [0, 1.3, 0], 0.17, 0.11), ...ROOTS.flatMap(({ a }) => { const c = cos(a), s = sin(a); return [S.limb([c * 0.1, 0.52, s * 0.1], [c * 0.38, 0.4, s * 0.38], 0.075, 0.05), S.limb([c * 0.38, 0.4, s * 0.38], [c * 0.46, 0.03, s * 0.46], 0.05, 0.03), S.limb([c * 0.46, 0.03, s * 0.46], [c * 0.55 - s * 0.05, 0.015, s * 0.55 + c * 0.05], 0.03, 0.014)]; }), ...[1, -1].flatMap((s) => [S.limb([s * 0.1, 1.02, 0.04], [s * 0.42, 0.9, 0.1], 0.05, 0.034), S.limb([s * 0.42, 0.9, 0.1], [s * 0.46, 1.02, 0.44], 0.034, 0.022)]));
  // Bark ridges twist up the trunk; moss gathers where the light falls. Hollows under the brow suggest a face.
  const grainAt = (x: number, y: number, z: number) => sin(Math.atan2(z, x) * 9 + y * 5 + 1.5 * sin(y * 7)), knots = blend(0.06, wood, S.egg([0, 0.62, 0], [0.2, 0.16, 0.2]), S.egg([0.07, 1.0, 0.09], [0.05, 0.04, 0.05]), S.egg([-0.07, 1.0, 0.09], [0.05, 0.04, 0.05])), hollows: Solid = (x, y, z) => Math.hypot(abs(x) - 0.055, (y - 0.945) * 1.3, z - 0.15) - 0.034;
  const rough: Solid = (x, y, z) => carved(x, y, z) - (y > 0.12 ? 0.011 * grainAt(x, y, z) + 0.004 * sin(y * 60 + x * 30) : 0), carved = carve(0.03, knots, hollows);
  f.add(mould(rough, [-0.66, -0.02, -0.66], [0.66, 1.4, 0.66], 0.034, (x, y, z, up, h) => { const m = wave(x, y, z, 9) + up * 0.3; return mix('#3a2b22', '#8d7356', 0.5 + 0.42 * grainAt(x, y, z)).lerp(new THREE.Color('#5d7033'), smooth(m, 0.12, 0.45) * smooth(y, 0.2, 0.45) * 0.9).lerp(new THREE.Color('#16100d'), min(0.9, h * 1.3)); }, 0.75), [...f.bones.keys()].filter((n) => n !== 'cap'), bark);
  // The cap: dappled above, a wheel of glowing gills beneath.
  const lid = (R: number, H: number, at: P3, top: string, on: string, n = 64, bones?: string[]) => {
    const rows = [[0.02, 1], [0.12, 0.99], [0.24, 0.96], [0.36, 0.91], [0.48, 0.84], [0.6, 0.75], [0.71, 0.63], [0.81, 0.49], [0.9, 0.32], [0.97, 0.14], [1, 0], [0.98, -0.07], [0.94, -0.06], [0.85, 0]];
    f.add(skin(rows.map(([r, h], k) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU, w = 1 + (k / 13) * (0.05 * sin(a * 3 + R * 9) + 0.022 * sin(a * 11 + 2) + 0.01 * sin(a * 29)); return [at[0] + cos(a) * r * R * w, at[1] + h * H + 0.03 * R * sin(a * 2 + 1) * r, at[2] + sin(a) * r * R * w] as P3; })), (r, c) => (r > 9 ? '#c9b48c' : mix(top, '#2a1712', 0.75 - r * 0.075 + 0.16 * sin(c * 1.9) * (r / 10))), false), bones ?? on, { rough: 0.45, kind: 'cloth' });
    for (let i = 0, spots = R > 0.3 ? 46 : 9; i < spots; i++) {
      const u = 0.12 + 0.72 * Math.sqrt((i + 0.4) / spots), a = i * 2.4, h = 1 - 0.95 * u ** 2.6, up = new THREE.Vector3(cos(a) * u * H * 1.6, R * 0.62, sin(a) * u * H * 1.6).normalize();
      f.add(ball([0, 0, 0], R * (0.036 - 0.014 * u + 0.014 * sin(i * 5)), '#b8a684', 9, 6, [1, 0.3, 0.7 + 0.3 * sin(i * 3)]).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)).translate(at[0] + cos(a) * u * R, at[1] + h * H, at[2] + sin(a) * u * R), bones ?? on, { rough: 0.8 });
    }
    const blades = n, p: number[] = [];
    for (let i = 0; i < blades; i++) { const a = (i / blades) * TAU, c = cos(a), s = sin(a), q = (r: number, y: number) => [at[0] + c * r * R, at[1] + y * H, at[2] + s * r * R]; const A = q(0.16, -0.18), B = q(0.92, -0.02), C = q(0.75, 0.16), D = q(0.16, 0.16); p.push(...A, ...B, ...C, ...A, ...C, ...D, ...C, ...B, ...A, ...D, ...C, ...A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    f.add(dye(g, '#8fd8b8'), on, { glow: 0.4, rough: 0.6 });
  };
  lid(0.56, 0.36, [0, 1.3, 0], '#a4552c', 'cap', 84);
  f.add(dye(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 12).translate(0, 1.29, 0), '#c9a878'), 'cap', bark);
  // Children grow on the shoulder until they are old enough to walk.
  for (const [x, y, z, r, c] of [[-0.24, 1.1, -0.1, 0.15, '#a8743a'], [-0.13, 0.9, -0.23, 0.1, '#a4552c'], [0.2, 0.84, -0.16, 0.12, '#7a4a5a']] as const) { lid(r, r * 0.7, [x, y, z], c, 'stem', 30); f.add(bar([[x * 0.4, y - r * 1.1, z * 0.4], [x * 0.9, y - r * 0.6, z * 0.9], [x, y + r * 0.1, z]], r * 0.17, '#c9a878', 5, 4), 'stem', bark); }
  // No eyes: a spiral of light pores up the front that ripples as it thinks.
  for (let i = 0; i < 13; i++) { const u = i / 12, a = PI / 2 + 0.95 * sin(u * 5.2), R = 0.185 - u * 0.05, y = 0.66 + u * 0.52; f.add(ball([cos(a) * R, y, sin(a) * R], 0.015 - 0.006 * u, i % 3 ? '#9dffe0' : '#ffe58a', 8, 6), 'stem', { glow: 1.9, kind: 'eye' }); }
  f.pair(eyeball([0.052, 0.945, 0.112], 0.025, [0.15, 0, 1], '#9dffe0', '#2a7a68', 0.3, '#0c1412'), 'stem', { glow: 0.7, rough: 0.05, kind: 'eye' });
  for (const s of [1, -1]) for (const t of [-0.6, 0, 0.6]) f.add(taper([[s * 0.46, 1.01, 0.43], [s * 0.46 + sin(t) * 0.05, 1.05, 0.52], [s * 0.46 + sin(t) * 0.05, 1.03 + abs(t) * 0.05, 0.6]], 0.019, 0.005, '#5a4432', '#8d7356'), s > 0 ? 'twigR' : 'twigL', bark);
  // Bulbs hung from the cap's rim, prayer ribbons, and a bell on a hooked bough.
  for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + 0.35, l = 0.12 + (k % 3) * 0.05, x = cos(a) * 0.5, z = sin(a) * 0.5; f.add(bar([[x, 1.3, z], [x, 1.3 - l, z]], 0.004, '#8a6a46', 3), 'cap').add(ball([x, 1.28 - l, z], 0.027, k % 2 ? '#ffd27a' : '#9dffe0', 8, 6, [1, 1.3, 1]), 'cap', { glow: 1.8 }); }
  for (let k = 0; k < 4; k++) { const a = PI / 2 + (k - 1.5) * 0.75 + PI; f.add(skin(Array.from({ length: 5 }, (_, i) => { const u = i / 4, x = cos(a) * (0.16 + u * 0.06), z = sin(a) * (0.16 + u * 0.06); return [[-0.03, 0], [0, 0.006], [0.03, 0], [0, -0.006]].map(([e, d]) => [x - sin(a) * e + cos(a) * d, 1.12 - u * 0.42, z + cos(a) * e + sin(a) * d] as P3); }), k % 2 ? '#3f6a64' : '#8a6f3a'), 'stem', { rough: 0.95, kind: 'cloth' }); }
  f.add(bar([[0.47, 0.3, 0.55], [0.47, 1.45, 0.55], [0.42, 1.62, 0.62], [0.36, 1.55, 0.7]], 0.017, '#6d4c34', 6, 12), 'twigR', bark).add(skin([[0.012, 1.53], [0.035, 1.51], [0.045, 1.45], [0.07, 1.41]].map(([r, y]) => ring(0, r, r, r, 12).map(([x, z]) => [0.36 + x, y, 0.7 + z] as P3)), '#d9a441'), 'twigR', { metal: 0.9, rough: 0.3 });
  return f.add(ball([0.36, 1.415, 0.7], 0.02, '#ffd27a', 7, 5), 'twigR', { glow: 1.6 });
}
function sporrelPose(r: Rig, f: Feeling): void {
  const breath = sin(f.t * 0.8), sway = sin(f.phase * TAU);
  r.root('stem', 0.03 * sway * f.walk, 0.012 * breath - 0.1 * f.alarm + 0.02 * abs(sway) * f.walk, 0, 0.1 * f.walk + 0.03 * sin(f.t * 0.47), 0.2 * sin(f.t * 0.3) * (1 - f.walk), 0.05 * sin(f.t * 0.6) + 0.06 * sway * f.walk);
  r.child('cap', 'stem', 0.05 * sin(f.t * 0.7 - 0.8) + 0.12 * f.talk * sin(f.t * 1.9) + 0.18 * f.alarm + 0.05 * f.act * cos(f.t * 11), 0.1 * f.talk * sin(f.t * 1.2) + 0.3 * f.act * sin(f.t * 8), 0.06 * sin(f.t * 0.6 - 0.9) + 0.09 * f.talk * sin(f.t * 1.5));
  const puff = 1 + 0.02 * breath + 0.05 * f.talk * sin(f.t * 3.2) - 0.2 * f.alarm; r.get('cap').scale.set(puff, 2 - puff, puff);
  for (let k = 0; k < 5; k++) { const { a, names: [n, m] } = ROOTS[k]; r.limb(n, m, 'stem', step(_u, r.rest.get(m)!.to, f.phase + ((k * 2) % 5) / 5, f, 0.13, f.stride), cos(a) * 0.5, 1, sin(a) * 0.5); }
  const g = f.talk;
  r.limb('boughR', 'twigR', 'stem', _t.set(0.46, 1.02 + 0.02 * breath + 0.1 * g * sin(f.t * 1.4) + 0.05 * f.alarm, 0.45 + 0.05 * sway * f.walk), 1, -0.7, 0);
  r.limb('boughL', 'twigL', 'stem', _t.set(-0.46 - 0.05 * g * sin(f.t), 1.02 + 0.02 * breath + g * (0.18 + 0.16 * sin(f.t * 1.8)) + 0.4 * f.alarm + 0.26 * f.act, 0.45 - 0.1 * f.alarm), -1, -0.7, 0);
  r.get('twigR').quaternion.identity();
}

const SPECIES: Record<AlienKind, Species> = {
  vesh: { frame: veshFrame, pose: veshPose, stride: 0.9, tints: ['#ffffff', '#ffd0e8', '#b8ffe6', '#ffe6b0'], cloths: ['#ffffff'], sheen: 0.3, grain: 0.12, far: 0.1,
    // Vessels branching under wet skin, and rows of small lights.
    hide: 'float w = pore(p * 5.0), v = 1.0 - abs(2.0 * pore(p * 13.0 + w * 3.0) - 1.0), v2 = 1.0 - abs(2.0 * pore(p * 31.0 + w * 5.0) - 1.0); vec2 c = cell(p * 26.0); tone = mix(1.0, 0.55, smoothstep(0.82, 0.97, v)) * mix(1.0, 0.75, smoothstep(0.86, 0.98, v2)) + 0.9 * smoothstep(0.2, 0.08, c.x) * step(0.55, w); high = 0.004 * v + 0.001 * v2;' },
  korrim: { frame: korrimFrame, pose: korrimPose, stride: 0.75, tints: ['#ffffff', '#ffd2b0', '#b8c8dc', '#9a90a0', '#cfe0b8'], cloths: ['#ffffff', '#c8dcec', '#e6cdb8'], sheen: 0, grain: 0.6, far: 0.13, cracks: true },
  threll: { frame: threllFrame, pose: threllPose, stride: 1.25, tints: ['#ffffff', '#ffc8b0', '#d8ccff', '#ffe8b8'], cloths: ['#ffffff', '#9ab8ff', '#a8ffb8', '#ffd890'], sheen: 0.4, grain: 0.22, far: 0.075,
    // Shell in plates that overlap, each pitted and paler along its free edge.
    hide: 'vec2 c = cell(p * vec3(30.0, 21.0, 30.0)), d = cell(p * 95.0); float edge = c.y - c.x; tone = (0.7 + 0.3 * smoothstep(0.0, 0.3, edge)) * (0.8 + 0.4 * pore(p * 12.0)) * (0.9 + 0.2 * smoothstep(0.1, 0.4, d.x)); high = 0.0028 * smoothstep(0.0, 0.45, edge) + 0.0005 * smoothstep(0.1, 0.4, d.x);' },
  ombari: { frame: ombariFrame, pose: ombariPose, stride: 0.62, tints: ['#ffffff', '#c8dcf0', '#dcf0c8', '#f0d8d0'], cloths: ['#ffffff', '#ffb0a0', '#c8ff9a', '#ffe08a'], sheen: 0.12, grain: 0.2, far: 0.09,
    // Warts of two sizes with wet skin stretched between them, and dark rings round the larger ones.
    hide: 'vec2 c = cell(p * 24.0), d = cell(p * 62.0 + 4.0); float big = step(0.5, pore(p * 7.0)); tone = (0.72 + 0.5 * smoothstep(0.42, 0.12, d.x)) * mix(1.0, (1.0 - 0.6 * smoothstep(0.1, 0.0, abs(c.x - 0.4))) * (1.0 + 0.5 * smoothstep(0.3, 0.1, c.x)), big); high = 0.005 * big * smoothstep(0.5, 0.0, c.x) + 0.0016 * smoothstep(0.5, 0.0, d.x);' },
  sporrel: { frame: sporrelFrame, pose: sporrelPose, stride: 0.5, tints: ['#ffffff', '#ffe0c0', '#c8d8c0', '#d8c8e8'], cloths: ['#ffffff', '#a8c8ff', '#ffe08a', '#d0a8ff'], sheen: 0, grain: 0.4, far: 0.1,
    // Bark: long furrows that split and close, cross-cracks, and crusts of lichen.
    hide: 'float w = pore(p * 6.0), f1 = abs(2.0 * pore(vec3(p.x * 30.0, p.y * 5.0, p.z * 30.0) + w * 2.2) - 1.0), f2 = abs(2.0 * pore(vec3(p.x * 70.0, p.y * 16.0, p.z * 70.0)) - 1.0), x = abs(2.0 * pore(vec3(p.x * 9.0, p.y * 42.0, p.z * 9.0)) - 1.0); vec2 c = cell(p * 34.0); float crust = smoothstep(0.62, 0.7, pore(p * 8.0 + 3.0)) * smoothstep(0.5, 0.35, c.x); tone = (0.35 + 0.75 * smoothstep(0.0, 0.42, f1)) * (0.72 + 0.4 * smoothstep(0.0, 0.5, f2)) * (0.8 + 0.2 * smoothstep(0.0, 0.16, x)) + crust * 0.7; high = 0.014 * smoothstep(0.0, 0.5, f1) + 0.004 * smoothstep(0.0, 0.5, f2) + 0.003 * crust;' },
};

/** Skin tints, pores, blinking and inner light, all in one standard material. */
function flesh(species: Species, uniforms: Record<string, THREE.IUniform>, clear: boolean, thin = clear): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: clear, depthWrite: !clear, side: thin ? THREE.DoubleSide : THREE.FrontSide });
  const sheen = species.sheen.toFixed(2), grain = species.grain.toFixed(2);
  const cracks = species.cracks && !thin, hide = !thin || clear ? species.hide : undefined;
  material.customProgramCacheKey = () => `alien ${sheen} ${grain} ${clear} ${cracks} ${Boolean(hide)}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSurface; varying vec4 vSurface; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface; vRest = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vSurface; varying vec3 vRest; uniform vec3 uSkin, uCloth; uniform float uBlink, uPulse, uFlush, uTime;
float pore(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = vec4(0.0, 57.0, 113.0, 170.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(h) * 43758.5453), b = fract(sin(h + 1.0) * 43758.5453); a = mix(a, b, f.x); return mix(mix(a.x, a.y, f.y), mix(a.z, a.w, f.y), f.z); }
${hide ? `vec2 cell(vec3 p) { vec3 i = floor(p - 0.5); float a = 9.0, b = 9.0; for (int k = 0; k < 8; k++) { vec3 o = i + vec3(k & 1, (k >> 1) & 1, k >> 2), r = o + 0.15 + 0.7 * fract(sin(vec3(dot(o, vec3(127.1, 311.7, 74.7)), dot(o, vec3(269.5, 183.3, 246.1)), dot(o, vec3(113.5, 271.9, 124.6)))) * 43758.5453) - p; float d = dot(r, r); if (d < a) { b = a; a = d; } else b = min(b, d); } return sqrt(vec2(a, b)); }` : ''}
${cracks ? `vec3 spot(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
// Distance to the joint between two blocks.
float joint(vec3 p) { vec3 i = floor(p - 0.5); float a = 9.0, b = 9.0; for (int k = 0; k < 8; k++) { vec3 o = i + vec3(k & 1, (k >> 1) & 1, k >> 2), r = o + 0.15 + spot(o) * 0.7 - p; float d = dot(r, r); if (d < a) { b = a; a = d; } else b = min(b, d); } return sqrt(b) - sqrt(a); }` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
bool hide = vSurface.w < -0.5 && vSurface.w > -1.5; float eye = step(0.5, vSurface.w), n0 = 0.5;
if (hide) diffuseColor.rgb *= uSkin; else if (vSurface.w < -1.5) diffuseColor.rgb *= uCloth;
${cracks ? 'float seam = 1.0; if (hide) { vec3 bent = vRest + 0.05 * vec3(pore(vRest * 6.0), pore(vRest * 6.0 + 7.0), pore(vRest * 6.0 + 13.0)); seam = min(joint(bent * 4.2), joint(bent * 11.0 + 3.0) * 1.3 + 0.06); diffuseColor.rgb *= 0.25 + 0.75 * smoothstep(0.02, 0.16, seam); }' : ''}
${hide ? `float high = 0.0, tone = 1.0, near_ = 1.0 - smoothstep(5.0, 16.0, length(vViewPosition)); if (hide && near_ > 0.0) { vec3 p = vRest; ${hide} diffuseColor.rgb *= mix(1.0, tone, near_); high *= near_; }` : ''}
diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * vec3(0.16, 0.12, 0.13), eye * uBlink);
if (vSurface.w < -0.5) { n0 = pore(vRest * 34.0); diffuseColor.rgb *= 1.0 + ${grain} * (0.7 * n0 + 0.3 * pore(vRest * 9.0) - 0.5); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurface.y + (n0 - 0.5) * 0.3, 0.04, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.z;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${cracks ? 'if (hide) { float lip = smoothstep(0.0, 0.14, seam) * 0.03; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dFdx(lip) * r1 + dFdy(lip) * r2)); }' : ''}
${hide ? 'if (hide && near_ > 0.0) { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dFdx(high) * r1 + dFdy(high) * r2)); }' : ''}
${species.grain > 0 ? `if (hide) { vec3 q = vRest * 34.0; normal = normalize(normal - ${(species.grain * 0.7).toFixed(2)} * vec3(pore(q + vec3(0.6, 0.0, 0.0)) - n0, pore(q + vec3(0.0, 0.6, 0.0)) - n0, pore(q + vec3(0.0, 0.0, 0.6)) - n0)); q = vRest * 120.0; float n1 = pore(q); normal = normalize(normal - ${(species.grain * 0.5).toFixed(2)} * vec3(pore(q + vec3(0.6, 0.0, 0.0)) - n1, pore(q + vec3(0.0, 0.6, 0.0)) - n1, pore(q + vec3(0.0, 0.0, 0.6)) - n1)); }` : ''}
float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
${species.sheen > 0 ? `if (hide) diffuseColor.rgb = mix(diffuseColor.rgb, 0.5 + 0.5 * cos(6.2832 * (rim * 0.8 + vRest.y * 0.35 + vec3(0.0, 0.33, 0.67))), ${sheen} * rim * 0.75);` : ''}
${clear ? 'diffuseColor.a = clamp(0.16 + rim * 0.75 + 0.1 * uFlush, 0.0, 0.92);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * vSurface.x * (1.0 - eye * uBlink) * mix(1.0, 0.55 + 0.9 * pow(0.5 + 0.5 * sin(uTime * 5.0 - vRest.y * 9.0), 2.0), uPulse) + vec3(1.0, 0.12, 0.05) * uFlush * rim * 0.5;
${cracks ? 'if (hide) totalEmissiveRadiance += vec3(2.6, 0.62, 0.1) * smoothstep(0.075, 0.0, seam) * smoothstep(0.42, 0.62, pore(vRest * 3.1 + 5.0) + uFlush * 0.3) * (0.7 + 0.3 * sin(uTime * 1.3 + vRest.y * 4.0));' : ''}`)
      // Light that enters flesh comes out again past the edge of the shade, and through thin parts from behind.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
if (hide) { float to = dot(normal, directionalLights[0].direction), past = clamp((to + 0.45) / 1.45, 0.0, 1.0) - clamp(to, 0.0, 1.0), behind = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0, 1.0), 4.0) * rim;
  reflectedLight.indirectDiffuse += directionalLights[0].color * diffuseColor.rgb * mix(vec3(1.0), vec3(1.25, 0.62, 0.45), 0.7) * (past * 0.3 + behind * 0.5) * ${species.cracks ? '0.0' : '0.318'}; }
#endif`);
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
/** Takes in a body that `buildAlienParts` made elsewhere. */
export function keepAlienParts(kind: AlienKind, { near, clear, far }: Record<string, THREE.BufferGeometry>): void {
  if (moulds.has(kind)) return;
  [near, clear, far].forEach((g) => { if (g) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 2); });
  const rest = new Map((near.userData.rest as Array<[string, P3, P3, number, number]>).map(([name, at, to, r, index]) => [name, { at: new THREE.Vector3(...at), to: new THREE.Vector3(...to), r, index }]));
  moulds.set(kind, { rest, near, clear: clear ?? null, far });
}
/** The same work, for the worker to do: the bones travel with the body. */
export function buildAlienParts(kind: AlienKind): Record<string, THREE.BufferGeometry> {
  const { rest, near, clear, far } = mouldOf(kind);
  near.userData.rest = [...rest].map(([name, b]) => [name, b.at.toArray(), b.to.toArray(), b.r, b.index]);
  return clear ? { near, clear, far } : { near, far };
}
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
  const wear = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => { const mesh = new THREE.SkinnedMesh(geometry, material); mesh.bind(skeleton, new THREE.Matrix4()); mesh.boundingSphere = geometry.boundingSphere!.clone(); mesh.castShadow = material === materials[0]; body.add(mesh); return mesh; };
  const shadow = wear(m.near, materials[0]);
  if (m.clear) { const clear = flesh(species, uniforms, true); materials.push(clear); wear(m.clear, clear); }
  const thin = flesh(species, uniforms, false, true), distant = new THREE.Mesh(m.far, thin);
  materials.push(thin);
  body.scale.setScalar(size); distant.scale.setScalar(size);
  lod.addLevel(body, 0).addLevel(distant, FAR, 0.06);
  group.add(lod);
  const feel: Feeling = { t: 0, walk: 0, talk: 0, alarm: 0, stride: species.stride, phase: chance(seed, 4), act: 0 }, last = new THREE.Vector3(NaN), now = new THREE.Vector3(), skew = chance(seed, 5) * 60;
  let pace = 0;
  const alien: Alien = {
    group, shadow,
    update(elapsed, dt, mood) {
      const ease = 1 - Math.exp(-dt * 5), t = elapsed + skew;
      feel.t = t;
      feel.walk += (+(mood === 'walk') - feel.walk) * ease; feel.talk += (+(mood === 'talk') - feel.talk) * ease; feel.alarm += (+(mood === 'alarm') - feel.alarm) * ease;
      group.getWorldPosition(now);
      const moved = Math.hypot(now.x - last.x, now.z - last.z);
      last.copy(now);
      pace += ((dt > 0 && moved > 1e-4 && moved < 1 ? moved / dt : species.stride * 0.9) - pace) * ease;
      // One spell of five seconds in every sixteen, no two of them together.
      feel.act = smooth(sin(t * 0.39 + skew * 7), 0.45, 0.8) * (1 - feel.walk) * (1 - feel.talk) * (1 - feel.alarm);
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

const dolls = new Map<AlienKind, { geometry: THREE.BufferGeometry; material: THREE.Material; halfHeight: number; boundingRadius: number }>();
/** The body alone, middle at the origin, for one that has been thrown about. */
export function alienDoll(kind: AlienKind) {
  let doll = dolls.get(kind);
  if (!doll) {
    const geometry = mouldOf(kind).near.clone();
    geometry.computeBoundingBox();
    const { min: low, max: high } = geometry.boundingBox!, halfHeight = min(1.1, (high.y - low.y) / 2);
    geometry.translate(0, -low.y - halfHeight, 0);
    dolls.set(kind, (doll = { geometry, material: flesh(SPECIES[kind], person(SPECIES[kind], 3), false), halfHeight, boundingRadius: 0.8 }));
  }
  return doll;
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

import * as THREE from 'three';

/**
 * How people move. A `Stance` says where the hips are, how the trunk leans and where each hand and
 * foot should be; `Rig` works out every joint from that, bending knees and elbows to reach. All of
 * it is in the person's own space: metres, feet at y = 0, facing +Z, side 0 at -X and side 1 at +X.
 */
export const BODY = {
  hip: 0.93, hipHalf: 0.088, thigh: 0.44, shin: 0.47,
  shoulder: 0.505, shoulderHalf: 0.178, upperArm: 0.29,
  head: 0.71,
} as const;
/** Knee to ankle, ankle over the sole, elbow to wrist, wrist to the middle of a closed hand. */
const CALF = 0.41, ANKLE = 0.057, FORE = 0.215, PALM = 0.105;

export interface Limb {
  /** Bends by angle: swing of the whole limb (forwards is negative), outwards, and at the knee or elbow. */
  pitch: number; spread: number; bend: number;
  /** How much of the way to the point below: 0 keeps to the angles, 1 reaches it. */
  reach: number;
  x: number; y: number; z: number;
  /** Which way the knee or elbow points. */
  px: number; py: number; pz: number;
  /** The point counts from the hips and leans with the trunk. */
  chest: boolean;
  /** Which way the thumb points; all 0 leaves the hand as it hangs. */
  tx: number; ty: number; tz: number;
  /** An open hand laid flat, its fingers along this; all 0 is a closed hand in line with the forearm. */
  fx: number; fy: number; fz: number;
  /** Pitch of the foot, toes up positive: against the shin by angle, against the floor when reaching. */
  foot: number;
  /** Turns the foot outwards. */
  toe: number;
}
export interface Stance {
  hipX: number; hipY: number; hipZ: number;
  lean: number; turn: number; tip: number;
  headPitch: number; headYaw: number; headRoll: number;
  legs: [Limb, Limb]; arms: [Limb, Limb];
  /** Lowers or lifts the hips until the lower foot stands on the floor. */
  grounded: boolean;
  /** Clear of the floor by this much, when grounded. */
  hop: number;
  /** Bar, rope or cable held in both hands: its middle, and its turn about X. */
  barX: number; barY: number; barZ: number; barTurn: number;
}
const limb = (): Limb => ({ pitch: 0, spread: 0, bend: 0, reach: 0, x: 0, y: 0, z: 0, px: 0, py: 0, pz: 1, chest: false, tx: 0, ty: 0, tz: 0, fx: 0, fy: 0, fz: 0, foot: 0, toe: 0.12 });
export const stance = (): Stance => ({ hipX: 0, hipY: BODY.hip, hipZ: 0, lean: 0, turn: 0, tip: 0, headPitch: 0, headYaw: 0, headRoll: 0, legs: [limb(), limb()], arms: [limb(), limb()], grounded: true, hop: 0, barX: 0, barY: 0, barZ: 0, barTurn: 0 });

/** Standing at ease. */
export function rest(s: Stance): Stance {
  s.hipX = s.hipZ = s.lean = s.turn = s.tip = s.headPitch = s.headYaw = s.headRoll = s.hop = s.barX = s.barY = s.barZ = s.barTurn = 0;
  s.hipY = BODY.hip;
  s.grounded = true;
  for (let i = 0; i < 2; i++) {
    Object.assign(s.legs[i], { pitch: -0.03, spread: 0.035, bend: 0.05, reach: 0, px: 0, py: 0, pz: 1, chest: false, foot: 0, toe: 0.12, fx: 0, fy: 0, fz: 0 });
    Object.assign(s.arms[i], { pitch: 0.02, spread: 0.08, bend: 0.22, reach: 0, px: (i ? 1 : -1) * 0.35, py: -0.5, pz: -0.8, chest: true, tx: 0, ty: 0, tz: 0, fx: 0, fy: 0, fz: 0 });
  }
  return s;
}

const FLAT = ['hipX', 'hipY', 'hipZ', 'lean', 'turn', 'tip', 'headPitch', 'headYaw', 'headRoll', 'hop', 'barX', 'barY', 'barZ', 'barTurn'] as const;
const LIMB = ['pitch', 'spread', 'bend', 'reach', 'x', 'y', 'z', 'px', 'py', 'pz', 'tx', 'ty', 'tz', 'fx', 'fy', 'fz', 'foot', 'toe'] as const;
/** Moves `into` the share `k` of the way to `to`. Both must count their limbs from the same place. */
export function mix(into: Stance, to: Stance, k: number): Stance {
  for (const f of FLAT) into[f] += (to[f] - into[f]) * k;
  for (const set of ['legs', 'arms'] as const) for (let i = 0; i < 2; i++) {
    const a = into[set][i], b = to[set][i];
    for (const f of LIMB) a[f] += (b[f] - a[f]) * k;
    a.chest = b.chest;
  }
  if (k > 0.5) into.grounded = to.grounded;
  return into;
}

const { sin, cos, PI, max, min, abs, floor } = Math;
const TAU = PI * 2;
const soft = (t: number) => { const k = min(1, max(0, t)); return k * k * (3 - 2 * k); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const hash = (n: number) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); };

/** Hip, knee and ankle through one stride, heel strike first: walking, then running. In radians, bending positive. */
const WALK = [
  [0.52, 0.5, 0.4, 0.24, 0.08, -0.06, -0.15, -0.1, 0.08, 0.3, 0.47, 0.54],
  [0.08, 0.26, 0.3, 0.22, 0.12, 0.08, 0.14, 0.44, 0.88, 1.08, 0.78, 0.22],
  [0, -0.08, 0.04, 0.1, 0.14, 0.17, 0.08, -0.28, -0.2, -0.02, 0.05, 0.03],
], RUN = [
  [0.62, 0.6, 0.44, 0.18, -0.06, -0.22, -0.26, -0.04, 0.34, 0.7, 0.84, 0.76],
  [0.28, 0.6, 0.68, 0.46, 0.28, 0.3, 0.78, 1.45, 1.85, 1.62, 0.92, 0.32],
  [0.05, 0.22, 0.34, 0.28, 0.04, -0.36, -0.46, -0.25, -0.05, 0.05, 0.08, 0.05],
];
function along(track: number[], p: number): number {
  const f = (p - floor(p)) * 12, i = floor(f), t = f - i;
  const a = track[(i + 11) % 12], b = track[i % 12], c = track[(i + 1) % 12], d = track[(i + 2) % 12];
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

/** Walks, or runs when `stride` is long. At `phase` = π/2 side 0 plants its heel; `stride` is about 0.42 for a walk and 0.7 for a run. */
export function stride(s: Stance, phase: number, length: number): void {
  if (length < 0.004) return;
  const run = soft((length - 0.5) / 0.14), k = min(1.15, length / lerp(0.42, 0.68, run)), first = phase / TAU - 0.25;
  for (let i = 0; i < 2; i++) {
    const p = first + i * 0.5, leg = s.legs[i], arm = s.arms[i];
    leg.pitch = lerp(leg.pitch, -lerp(along(WALK[0], p), along(RUN[0], p), run), k);
    leg.bend = lerp(leg.bend, lerp(along(WALK[1], p), along(RUN[1], p), run), k);
    leg.foot = lerp(leg.foot, lerp(along(WALK[2], p), along(RUN[2], p), run), k);
    leg.spread = lerp(leg.spread, 0.012, k);
    // Arms answer the opposite leg, elbows folding on the way forward.
    const swing = cos(p * TAU), forth = max(0, -swing);
    arm.pitch += k * (swing * lerp(0.36, 0.62, run) + lerp(0, 0.05, run));
    arm.bend = lerp(arm.bend, lerp(0.22 + forth * 0.34, 1.5 + forth * 0.35, run), k);
  }
  const c = cos(first * TAU);
  s.turn += c * k * lerp(0.1, 0.17, run);
  s.tip += sin(first * TAU) * k * 0.028;
  s.hipX += sin(first * TAU) * k * -0.017;
  s.lean += k * lerp(0.035, 0.13, run);
  s.headYaw -= c * k * 0.07;
  s.hop += run * k * max(0, sin(first * TAU * 2 - 0.9)) * 0.055;
}

/** Sits on something `seat` metres high, by the share `k`. */
export function sit(s: Stance, seat: number, k: number, crossed = false): void {
  if (k <= 0) return;
  const h = seat + 0.09;
  for (let i = 0; i < 2; i++) {
    const leg = s.legs[i], over = crossed && i === 1 ? 1 : 0;
    leg.pitch = lerp(leg.pitch, -1.5 - over * 0.16, k);
    leg.bend = lerp(leg.bend, 1.5 + (i ? 0.1 : -0.06) + min(0, h - 0.5) * -1.4 - over * 0.55, k);
    leg.spread = lerp(leg.spread, over ? -0.24 : crossed ? 0.02 : 0.13, k);
    leg.foot = lerp(leg.foot, over ? -0.3 : leg.bend + leg.pitch, k);
  }
  s.grounded = s.grounded && k < 0.02;
  s.hipY = lerp(s.hipY, h, k);
}

type P = readonly [x: number, y: number, z: number];
const NONE: P = [0, 0, 0];
/** Hand of side `i` to a point; `x` and the elbow and thumb count outwards from the middle for both sides. */
function hand(s: Stance, i: number, at: P, o: { chest?: boolean; elbow?: P; thumb?: P; flat?: P; k?: number } = {}): Limb {
  const a = s.arms[i], m = i ? 1 : -1, e = o.elbow ?? [0.35, -0.5, -0.8], t = o.thumb ?? NONE, f = o.flat ?? NONE;
  a.x = at[0] * m; a.y = at[1]; a.z = at[2];
  a.px = e[0] * m; a.py = e[1]; a.pz = e[2];
  a.tx = t[0] * m; a.ty = t[1]; a.tz = t[2];
  a.fx = f[0] * m; a.fy = f[1]; a.fz = f[2];
  a.chest = o.chest ?? true;
  a.reach = o.k ?? 1;
  return a;
}
const hands = (s: Stance, at: P, o?: Parameters<typeof hand>[3]) => { hand(s, 0, at, o); hand(s, 1, at, o); };
/** Ankle of side `i` to a point, the foot pitched by `foot`; flat on the floor by default. */
function plant(s: Stance, i: number, x: number, z: number, y = 0, foot = 0, knee: P = [0.12, 0.1, 1], toe = 0.25): void {
  const l = s.legs[i], m = i ? 1 : -1;
  l.x = x * m; l.y = y + ANKLE + max(0, -foot) * 0.13; l.z = z;
  l.px = knee[0] * m; l.py = knee[1]; l.pz = knee[2];
  l.reach = 1; l.foot = foot; l.toe = toe; l.chest = false;
}
const feet = (s: Stance, x: number, z: number, y = 0, foot = 0, knee?: P, toe?: number) => { plant(s, 0, x, z, y, foot, knee, toe); plant(s, 1, x, z, y, foot, knee, toe); };
const hips = (s: Stance, y: number, z = 0, lean = 0) => { s.hipY = y; s.hipZ = z; s.lean = lean; s.grounded = false; };
/** A point on the trunk, in the person's space. */
const onTrunk = (s: Stance, y: number, z: number): [y: number, z: number] => [s.hipY + y * cos(s.lean) - z * sin(s.lean), s.hipZ + y * sin(s.lean) + z * cos(s.lean)];
const barAt = (s: Stance, y: number, z: number, turn = 0) => { s.barX = 0; s.barY = y; s.barZ = z; s.barTurn = turn; };

/** Repetitions: 0 at the start of each, 1 at its far end. Down slowly, a breath, up with effort; later ones come slower. */
function rep(t: number, seconds: number): number {
  const p = t / seconds - floor(t / seconds);
  return p < 0.46 ? soft(p / 0.46) : p < 0.54 ? 1 : p < 0.9 ? 1 - soft((p - 0.54) / 0.36) : 0;
}
/** Sets of repetitions with a pause between: how far into the repetitions, and how much at rest (0 to 1). */
function sets(t: number, count: number, seconds: number, pause: number, ease = 1.1): [work: number, idle: number] {
  const long = count * seconds + pause, p = t - floor(t / long) * long, over = p - count * seconds;
  return over < 0 ? [p, 0] : [0, soft(over / ease) * soft((pause - over) / ease)];
}

/** Fits still between movements: chest rising, weight going from one foot to the other, eyes wandering. */
function breathe(s: Stance, t: number, own: number, hard = 0): void {
  const slow = sin(t * 0.31 + own * 9), shift = soft(0.5 + slow * 1.4) * 2 - 1;
  s.lean += sin(t * (1.5 + hard * 1.6) + own) * (0.007 + hard * 0.022);
  s.hipX += shift * 0.026;
  s.tip += shift * -0.03;
  s.legs[0].bend += max(0, shift) * 0.16; s.legs[1].bend += max(0, -shift) * 0.16;
  s.legs[0].pitch -= max(0, shift) * 0.09; s.legs[1].pitch -= max(0, -shift) * 0.09;
  s.headYaw += sin(t * 0.43 + own * 5) * 0.18 + sin(t * 0.17 + own * 3) * 0.2;
  s.headPitch += sin(t * 0.37 + own * 7) * 0.05;
}

/** Hands about their business while talking: one gesture after another, never the same row twice. */
const GESTURES: Array<(s: Stance, t: number) => void> = [
  (s) => hands(s, [0.21, 0.2, 0.3], { flat: [0.35, 0.05, 1], thumb: [1, 0.35, 0] }),
  (s, t) => { hand(s, 1, [0.17, 0.32 + sin(t * 9) * 0.035, 0.33], { flat: [0, 0.35, 1], thumb: [0, 1, 0] }); hand(s, 0, [0.15, 0.13, 0.24]); },
  (s, t) => { hand(s, 0, [0.26, 0.36 + sin(t * 8) * 0.03, 0.27], { flat: [0.4, 0.7, 0.6], thumb: [0.7, 0, 0.3] }); hand(s, 1, [0.12, 0.13, 0.24]); },
  (s, t) => hands(s, [0.1 + sin(t * 7) * 0.03, 0.28, 0.32], { thumb: [0, 1, 0.2] }),
  (s) => { hand(s, 1, [0.03, 0.42, 0.2], { flat: [-1, 0.25, 0.1], thumb: [0, 1, 0] }); hand(s, 0, [0.14, 0.12, 0.22]); },
  (s, t) => hands(s, [0.3, 0.34 + sin(t * 6) * 0.02, 0.26], { flat: [0.6, 0.3, 0.7], thumb: [0.4, 0.9, 0] }),
  (s, t) => { hand(s, 1, [0.22, 0.4, 0.4 + sin(t * 10) * 0.02], { thumb: [0, 1, 0] }); hand(s, 0, [0.2, 0.05, 0.12]); },
  (s) => { hand(s, 0, [0.05, 0.2, 0.25]); hand(s, 1, [0.03, 0.22, 0.27]); },
];
const spare = stance(), other = stance(), third = stance();
function gesture(s: Stance, t: number, own: number, lively = 1): void {
  const beat = t / (1.5 / lively) + own * 31, n = floor(beat), k = soft((beat - n) * 2.6), pick = (i: number) => floor(hash(i + own * 57) * GESTURES.length);
  // Only the arms are taken from the two gestures.
  GESTURES[pick(n - 1)](spare, t); GESTURES[pick(n)](other, t);
  for (let i = 0; i < 2; i++) { const a = s.arms[i], from = spare.arms[i], to = other.arms[i]; for (const f of LIMB) if (f !== 'pitch' && f !== 'spread' && f !== 'bend' && f !== 'foot' && f !== 'toe') a[f] = lerp(from[f], to[f], k); a.chest = true; }
  s.headPitch += sin(t * 2.7 + own) * 0.06 + (hash(n + own) - 0.5) * 0.14 * k;
  s.headRoll += (hash(n * 3 + own) - 0.5) * 0.12 * k;
  s.turn += (hash(n * 7 + own) - 0.5) * 0.12 * k;
}

/** Something raised to the mouth every `every` seconds, by the hand of side 1: how far it is up. */
const sip = (t: number, every: number, hold = 0.16) => { const p = t / every - floor(t / every); return soft((p - 0.62) / 0.12) * soft((0.9 + hold * 0.3 - p) / 0.1); };
const lerp3 = (a: P, b: P, k: number): P => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

const folded = (s: Stance) => { hand(s, 1, [-0.08, 0.29, 0.17], { elbow: [0.7, -0.6, 0.1], thumb: [0, 1, 0] }); hand(s, 0, [-0.1, 0.25, 0.2], { elbow: [0.7, -0.6, 0.1], thumb: [0, 1, 0] }); };
const akimbo = (s: Stance) => hands(s, [0.19, 0.08, 0.03], { elbow: [1, 0, -0.35], thumb: [0, 0.2, -1] });
const pockets = (s: Stance) => hands(s, [0.185, -0.07, 0.07], { elbow: [0.5, 0, -0.9] });
const lap = (s: Stance) => { hand(s, 0, [0.1, 0.08, 0.3], { flat: [-0.3, -0.12, 1], thumb: [-1, 0.2, 0] }); hand(s, 1, [0.12, 0.08, 0.27], { flat: [-0.35, -0.12, 1], thumb: [-1, 0.2, 0] }); };

/** Yoga, held and passed through in turn. */
const FLOW: Array<(s: Stance) => void> = [
  (s) => { hips(s, 0.925); feet(s, 0.09, 0); hands(s, [0.04, 0.4, 0.17], { elbow: [1, -0.6, 0], flat: [-0.1, 1, 0.1], thumb: [0, 0.2, -1] }); },
  (s) => { hips(s, 0.925, 0.02, -0.12); feet(s, 0.09, 0); hands(s, [0.06, 1.06, 0.02], { elbow: [1, 0.2, 0.3], flat: [0, 1, 0], thumb: [0, 0, -1] }); s.headPitch = -0.35; },
  (s) => { hips(s, 0.9, -0.12, 2.2); feet(s, 0.09, 0); hands(s, [0.12, 0.05, 0.12], { chest: false, elbow: [0.6, 0.4, -0.6], flat: [0, -0.2, 1], thumb: [-1, 0, 0] }); s.headPitch = 0.3; },
  (s) => { hips(s, 0.55, 0, 1.12); plant(s, 0, 0.09, 0.42); plant(s, 1, 0.1, -0.7, 0, -1.1); hands(s, [0.2, 0.05, 0.42], { chest: false, elbow: [0.6, 0.2, -0.8], flat: [0, -0.2, 1], thumb: [-1, 0, 0] }); s.headPitch = -0.7; },
  (s) => { hips(s, 0.37, 0, 1.28); feet(s, 0.1, -0.8, 0, -1.15); hands(s, [0.19, 0.03, 0.5], { chest: false, elbow: [0.6, 0, -0.8], flat: [0, 0, 1], thumb: [-1, 0, 0] }); s.headPitch = -0.35; },
  (s) => { hips(s, 0.13, 0, 0.62); feet(s, 0.1, -0.82, 0.02, -1.5); hands(s, [0.19, 0.03, 0.3], { chest: false, elbow: [0.3, 0, -1], flat: [0, 0, 1], thumb: [-1, 0, 0] }); s.headPitch = -0.55; },
  (s) => { hips(s, 0.86, -0.12, 2.28); feet(s, 0.11, -0.6, 0, -0.15); hands(s, [0.19, 0.03, 0.55], { chest: false, elbow: [0.6, 0.3, 0.2], flat: [0, 0, 1], thumb: [-1, 0, 0] }); s.headPitch = 0.35; },
  (s) => { hips(s, 0.62, 0, 0); plant(s, 0, 0.05, 0.52); plant(s, 1, 0.1, -0.58, 0, -0.25, [0.4, 0, 1], 1.1); hand(s, 0, [0.72, 0.47, 0.1], { flat: [1, 0, 0], thumb: [0, 0, 1] }); hand(s, 1, [0.72, 0.47, -0.05], { flat: [1, 0, 0], thumb: [0, 0, 1] }); s.turn = -0.6; s.headYaw = 0.6; },
];
function flow(s: Stance, t: number): void {
  const beat = t / 4.6, n = floor(beat), k = soft((beat - n) * 2.1);
  FLOW[n % FLOW.length](rest(other)); FLOW[(n + FLOW.length - 1) % FLOW.length](rest(third));
  mix(mix(s, third, 1), other, k);
  s.grounded = false;
  s.lean += sin(t * 1.3) * 0.012;
}

const press = (s: Stance, d: number) => hands(s, [lerp(0.27, 0.15, d), lerp(0.52, 1.07, d), lerp(0.07, 0.01, d)], { elbow: [0.8, -0.8, 0.25], thumb: [-1, 0, 0] });
const guard = (s: Stance) => { hips(s, 0.86, 0, 0.12); plant(s, 0, 0.13, 0.24); plant(s, 1, 0.16, -0.24, 0, -0.3, [0.3, 0, 1], 0.7); hand(s, 0, [0.09, 0.56, 0.3], { elbow: [0.35, -1, 0], thumb: [-0.3, 1, 0] }); hand(s, 1, [0.09, 0.53, 0.2], { elbow: [0.35, -1, 0], thumb: [-0.3, 1, 0] }); s.turn = -0.35; s.headYaw = 0.3; };

type Doing = (s: Stance, t: number, own: number) => void;
/** Everything people can be doing. `own` (0 to 1) makes each their own; `t` is in seconds. */
export const MOVES = {
  stand: (s, t, own) => { breathe(s, t, own); if (own > 0.82) folded(s); else if (own > 0.68) pockets(s); else if (own > 0.6) akimbo(s); },
  wait: (s, t, own) => { breathe(s, t, own); const p = (t * 0.07 + own) % 1; if (p > 0.78) { hand(s, 0, [0.06, 0.32, 0.26], { elbow: [0.9, -0.4, 0], thumb: [0.2, 1, 0] }); s.headPitch += 0.4; s.headYaw *= 0.2; } else if (own > 0.5) folded(s); else pockets(s); },
  phone: (s, t, own) => {
    breathe(s, t, own);
    const up = soft(sin(t * 0.33 + own * 20) * 6 - 5), tap = max(0, sin(t * 8.5)) * 0.012 * soft(sin(t * 0.9 + own * 9) * 4);
    hand(s, 1, [0.045, 0.36, 0.27], { elbow: [0.45, -0.9, -0.1], thumb: [-0.8, 0.7, 0.1] });
    if (own > 0.4) hand(s, 0, [0.02 + tap, 0.38 - tap, 0.3], { elbow: [0.45, -0.9, -0.1], thumb: [-0.8, 0.7, 0.1] });
    s.headPitch = 0.46 * (1 - up); s.headYaw *= up;
  },
  call: (s, t, own) => { breathe(s, t, own); hand(s, 1, [0.125, 0.665, 0.05], { elbow: [0.6, -1, 0.35], thumb: [-0.3, 1, -0.2] }); s.headRoll += 0.09; if (sin(t * 0.7 + own * 9) > 0) { hand(s, 0, [0.2, 0.26 + sin(t * 5) * 0.03, 0.3], { flat: [0.2, 0.2, 1], thumb: [0.6, 0.8, 0] }); s.headPitch += sin(t * 3) * 0.06; } },
  photo: (s, t, own) => { breathe(s, t, own); const low = soft(sin(t * 0.4 + own * 7) * 3 - 1.6); hand(s, 1, [0.075, lerp(0.63, 0.36, low), lerp(0.36, 0.27, low)], { elbow: [0.6, -1, 0], thumb: [-0.7, 0.7, 0] }); hand(s, 0, [0.075, lerp(0.63, 0.36, low), lerp(0.36, 0.27, low)], { elbow: [0.6, -1, 0], thumb: [-0.7, 0.7, 0] }); s.headPitch = 0.42 * low - 0.03; s.headYaw *= 0.2; s.legs[1].bend += 0.05; },
  drink: (s, t, own) => { breathe(s, t, own); const up = sip(t + own * 9, 9); hand(s, 1, lerp3([0.13, 0.3, 0.27], [0.03, 0.6, 0.165], up), { elbow: [0.5, -1, 0], thumb: [-0.35, 1, 0.45 * up] }); s.headPitch += -0.2 * up; },
  talk: (s, t, own) => { breathe(s, t, own); gesture(s, t, own); },
  listen: (s, t, own) => { breathe(s, t, own); if (own < 0.34) folded(s); else if (own < 0.6) pockets(s); else if (own < 0.72) hand(s, 1, [0.02, 0.54, 0.16], { elbow: [0.4, -1, 0.1], thumb: [0, 1, 0] }); const nod = soft(sin(t * 0.6 + own * 13) * 3 - 1.4); s.headPitch += sin(t * 6.5) * 0.09 * nod + 0.03; s.headYaw *= 0.4; s.headRoll += sin(t * 0.4 + own) * 0.06; },
  argue: (s, t, own) => { s.lean += 0.12; gesture(s, t * 1.6, own, 1.8); const jab = max(0, sin(t * 7)); if (sin(t * 1.1 + own * 6) > 0.1) hand(s, 1, [0.12, 0.42, 0.42 + jab * 0.1], { elbow: [0.7, -0.6, 0], thumb: [0, 1, 0] }); s.headYaw = sin(t * 5.5) * 0.16; s.headPitch += 0.05; },
  wave: (s, t, own) => { breathe(s, t, own); const a = sin(t * 7.5); hand(s, 1, [0.33 + a * 0.05, 0.83, 0.14], { elbow: [0.8, -0.9, 0.1], flat: [a * 0.4, 1, 0.05], thumb: [-1, 0, 0] }); s.headRoll -= 0.06; },
  cheer: (s, t, own) => { const b = abs(sin(t * 5.5 + own * 6)); s.hop = b * 0.09; s.legs[0].bend = s.legs[1].bend = 0.1 + (1 - b) * 0.45; s.legs[0].pitch = s.legs[1].pitch = -(1 - b) * 0.24; hands(s, [0.3 + sin(t * 9) * 0.04, 0.9 + b * 0.05, 0.1], { elbow: [1, -0.4, 0.2], thumb: [-0.6, 0.2, -0.6] }); s.headPitch = -0.2; },
  clap: (s, t, own) => { breathe(s, t, own); const o = abs(sin(t * 9 + own * 5)) * 0.11; hands(s, [0.012 + o, 0.36, 0.3], { elbow: [0.7, -0.8, 0], flat: [-0.15, 0.55, 0.8], thumb: [0, 1, -0.4] }); },
  map: (s, t, own) => { breathe(s, t, own); hands(s, [0.17, 0.3, 0.32], { elbow: [0.6, -0.8, 0], thumb: [0.2, 0.9, 0.3] }); const up = soft(sin(t * 0.5 + own * 8) * 4 - 2); s.headPitch = 0.42 * (1 - up); if (up > 0) s.headYaw = sin(t * 1.2) * 0.7 * up; },
  point: (s, t, own) => { breathe(s, t, own); hand(s, 1, [0.24, 0.56 + sin(t * 1.4) * 0.02, 0.56], { elbow: [0.6, -0.8, 0], thumb: [-0.2, 1, 0] }); s.headYaw = 0.14; akimboOne(s); },
  peer: (s, t, own) => { breathe(s, t, own); const near = soft(sin(t * 0.37 + own * 12) * 3 - 0.8); s.lean += near * 0.26; s.hipZ -= near * 0.06; s.headPitch += 0.12 - near * 0.1; if (own < 0.5) hand(s, 1, [0.03, 0.55, 0.155], { elbow: [0.4, -1, 0.1], thumb: [0, 1, 0] }); else hands(s, [0.1, 0.02, -0.17], { elbow: [1, 0, -0.5] }); },
  browse: (s, t, own) => {
    // Looks along the shelf, reaches for something, turns it over, puts it back.
    const p = (t / 9 + own) % 1, at: P = [0.12 + own * 0.12, 0.42 + hash(floor(t / 9 + own) + own * 9) * 0.36, 0.52], look: P = [0.03, 0.34, 0.27];
    const out = p < 0.3 ? soft(p / 0.3) : p < 0.4 ? 1 - soft((p - 0.3) / 0.1) : p < 0.72 ? 0 : p < 0.84 ? soft((p - 0.72) / 0.12) : 1 - soft((p - 0.84) / 0.16), have = p > 0.3 && p < 0.84;
    breathe(s, t, own);
    if (p > 0.1) hand(s, 1, lerp3(have ? look : [0.17, 0.12, 0.2], at, out), { elbow: [0.6, -0.9, 0], thumb: [-0.5, 1, 0] });
    if (have) hand(s, 0, [0.05 + sin(t * 1.7) * 0.02, 0.33, 0.28], { elbow: [0.6, -0.9, 0], thumb: [-0.6, 0.8, 0] });
    s.lean += out * 0.1; s.headPitch = have && out < 0.5 ? 0.42 : at[1] < 0.6 ? 0.2 : -0.02; s.headYaw = have ? 0 : sin(t * 0.8) * 0.4;
  },
  serve: (s, t, own) => {
    // Rings things up, bags them, hands them over with a word.
    const p = (t / 8 + own) % 1, tap = max(0, sin(t * 7)) * 0.04;
    s.lean += 0.07;
    if (p < 0.45) { hand(s, 1, [0.14 + sin(t * 2.2) * 0.07, 0.24 - tap, 0.4], { flat: [0, -0.5, 1], thumb: [-1, 0, 0] }); hand(s, 0, [0.2, 0.16, 0.33], { flat: [-0.2, -0.1, 1], thumb: [-1, 0, 0] }); s.headPitch = 0.34; }
    else if (p < 0.7) { const k = sin(t * 3.4); hand(s, 0, [0.12, 0.2, 0.36], { thumb: [0, 1, 0] }); hand(s, 1, [0.02 + abs(k) * 0.24, 0.22 + abs(k) * 0.14, 0.36], { thumb: [-0.4, 1, 0] }); s.headPitch = 0.3; s.turn = k * 0.1; }
    else { const k = soft((p - 0.7) / 0.08) * soft((1 - p) / 0.08); hand(s, 1, [0.1, 0.2 + k * 0.1, 0.3 + k * 0.22], { thumb: [-0.3, 1, 0] }); hand(s, 0, [0.2, 0.12, 0.3], { flat: [-0.2, -0.1, 1], thumb: [-1, 0, 0] }); s.headPitch = 0.04 + sin(t * 5) * 0.03; }
  },
  cook: (s, t, own) => {
    const p = (t / 12 + own) % 1;
    s.lean += 0.12; s.headPitch = 0.4;
    if (p < 0.5) { const c = t * 4.4; hand(s, 0, [0.16, 0.17, 0.42], { thumb: [-0.4, 0.2, 1] }); hand(s, 1, [0.06 + cos(c) * 0.07, 0.3, 0.42 + sin(c) * 0.06], { elbow: [0.9, -0.3, 0], thumb: [-0.5, 1, 0] }); }
    else if (p < 0.85) { const c = abs(sin(t * 8)); hand(s, 0, [0.07, 0.13, 0.4 + ((t * 0.05) % 0.05)], { flat: [-0.5, -0.5, 1], thumb: [-0.4, 0, 1] }); hand(s, 1, [0.05, 0.15 + c * 0.05, 0.42], { elbow: [0.9, 0, 0], thumb: [-0.2, 0, 1] }); }
    else { const c = max(0, sin(t * 6)); hands(s, [0.12, 0.2 + c * 0.1, 0.4 - c * 0.05], { thumb: [-0.4, 0.3, 1] }); s.headPitch = 0.3 - c * 0.2; }
  },
  sweep: (s, t, own) => { const k = sin(t * 2.6 + own * 6); hips(s, 0.88, 0, 0.26); s.turn = k * 0.2; s.hipX = k * 0.03; plant(s, 0, 0.13, 0.16); plant(s, 1, 0.13, -0.12, 0, -0.15); hand(s, 0, [-0.02 + k * 0.05, 0.4, 0.26], { elbow: [0.9, -0.5, 0], thumb: [0, 1, 0] }); hand(s, 1, [0.06 + k * 0.17, 0.08, 0.36], { elbow: [0.8, -0.3, -0.2], thumb: [0, 1, 0] }); s.headPitch = 0.42; },
  bouncer: (s, t, own) => { breathe(s, t, own); hands(s, [0.02, 0.04, 0.15], { elbow: [1, -0.1, 0], thumb: [0, 0.5, 1] }); s.legs[0].spread = s.legs[1].spread = 0.13; },
  stretch: (s, t, own) => {
    const beat = t / 5.5 + own * 3, n = floor(beat) % 4, k = soft((beat % 1) * 4) * soft((1 - (beat % 1)) * 4);
    breathe(s, t, own);
    if (n === 0) { hands(s, [0.03, lerp(0.4, 1.08, k), 0.03], { elbow: [1, -0.1, 0.2], thumb: [0, 0, -1] }); s.tip = sin(t * 0.9) * 0.24 * k; s.headPitch = -0.1 * k; }
    else if (n === 1) { hand(s, 1, lerp3([0.17, 0.1, 0.12], [-0.28, 0.42, 0.24], k), { elbow: [0.4, 0, 1], thumb: [0, 1, 0] }); hand(s, 0, lerp3([0.17, 0.1, 0.12], [0.02, 0.4, 0.26], k), { elbow: [0.8, -0.9, 0] }); s.turn = -0.14 * k; }
    else if (n === 2) { const l = s.legs[1]; l.pitch = lerp(l.pitch, 0.18, k); l.bend = lerp(l.bend, 2.35, k); hand(s, 1, lerp3([0.17, -0.05, 0.05], [0.1, -0.22, -0.23], k), { elbow: [0.5, 0, -1] }); hand(s, 0, lerp3([0.17, 0.05, 0.1], [0.5, 0.42, 0.2], k), { flat: [1, 0.1, 0.2], thumb: [0, 0, 1] }); }
    else { hips(s, lerp(0.93, 0.9, k), -0.14 * k, 1.75 * k); feet(s, 0.1, 0); hands(s, lerp3([0.18, 0.7, 0.1], [0.1, 0.24, 0.22], k), { chest: false, elbow: [0.6, 0.3, -0.5] }); s.headPitch = 0.3 * k; }
  },
  // Sitting: the hips and legs come from `sit`.
  rest: (s, t, own) => { breathe(s, t, own); lap(s); if (own > 0.7) { s.lean += 0.34; hands(s, [0.12, 0.14, 0.42], { elbow: [1, 0.2, 0], thumb: [-0.4, 0.8, 0] }); } else s.lean -= 0.1; },
  type: (s, t, own) => {
    const burst = soft(sin(t * 0.8 + own * 9) * 5 + 3), mouse = 1 - burst;
    s.lean += 0.06; s.headPitch = 0.16 + sin(t * 0.5 + own) * 0.05; s.headYaw = sin(t * 0.7 + own * 4) * 0.14;
    hand(s, 0, [0.1 + sin(t * 11) * 0.012, 0.2 + max(0, sin(t * 17)) * 0.012 * burst, 0.4], { elbow: [0.6, -0.8, -0.2], flat: [-0.15, -0.12, 1], thumb: [-1, 0.1, 0] });
    hand(s, 1, [lerp(0.1 + sin(t * 9.4) * 0.014, 0.29 + sin(t * 1.9) * 0.03, mouse), 0.2 + max(0, sin(t * 14.6 + 2)) * 0.012 * burst, lerp(0.4, 0.42 + cos(t * 2.3) * 0.02, mouse)], { elbow: [0.6, -0.8, -0.2], flat: [-0.1, -0.12, 1], thumb: [-1, 0.1, 0] });
  },
  read: (s, t, own) => { breathe(s, t, own); const turn = soft(((t / 11 + own) % 1 - 0.93) * 20) * soft((1 - ((t / 11 + own) % 1)) * 40); hands(s, [0.1, 0.3, 0.3], { elbow: [0.5, -1, 0], thumb: [-0.6, 0.6, 0.4] }); if (turn > 0) hand(s, 1, [lerp(0.1, -0.05, turn), 0.34 + turn * 0.03, 0.31], { elbow: [0.6, -0.8, 0], thumb: [-0.5, 0.8, 0] }); s.headPitch = 0.45; s.headYaw = sin(t * 1.6) * 0.07; },
  eat: (s, t, own) => { const up = sip(t + own * 6, 4.6, 0.02), cut = max(0, sin(t * 8)) * (1 - up) * 0.03; s.lean += 0.12 + up * 0.06; hand(s, 1, lerp3([0.09, 0.2 + cut, 0.38 + cut], [0.02, 0.58, 0.18], up), { elbow: [0.8, -0.7, 0], thumb: [-0.7, 0.4, 0.5] }); hand(s, 0, [0.12, 0.19, 0.37 - cut], { elbow: [0.8, -0.7, 0], thumb: [-0.7, 0.2, 0.7] }); s.headPitch = 0.34 - up * 0.22; if (sin(t * 0.4 + own * 11) > 0.6) s.headYaw = 0.5; },
  watch: (s, t, own) => { breathe(s, t, own); s.headYaw *= 0.35; s.lean -= 0.14; if (own < 0.4) lap(s); else if (own < 0.7) { const up = sip(t + own * 9, 6); lap(s); hand(s, 1, lerp3([0.02, 0.14, 0.26], [0.02, 0.59, 0.16], up), { elbow: [0.7, -0.8, 0], thumb: [-0.6, 0.8, 0] }); } else { s.arms[0].spread = 0.7; folded(s); } },
  steer: (s, t) => { const k = sin(t * 0.6) * 0.03; hand(s, 0, [0.17, 0.36 + k, 0.42], { elbow: [0.6, -0.9, 0], thumb: [-0.3, 1, 0] }); hand(s, 1, [0.17, 0.36 - k, 0.42], { elbow: [0.6, -0.9, 0], thumb: [-0.3, 1, 0] }); s.lean -= 0.12; },

  // The gym.
  run: (s, t, own) => { stride(s, t * TAU * (1.32 + own * 0.12), 0.7); s.headPitch = 0.02; },
  march: (s, t, own) => { stride(s, t * TAU * (0.92 + own * 0.06), 0.44); if (own > 0.6) { hands(s, [0.07, 0.36, 0.3], { elbow: [0.5, -0.9, 0], thumb: [-0.8, 0.6, 0] }); s.headPitch = 0.3; } },
  squat: (s, t, own) => {
    const [work, idle] = sets(t + own * 30, 8, 3.4, 13), d = idle ? 0 : rep(work, 3.4), out = idle;
    hips(s, lerp(0.915, 0.5, d), lerp(0, -0.2, d) - out * 0.32, lerp(0.09, 0.66, d) * (1 - out));
    feet(s, 0.18, 0.02 - out * 0.3, 0, 0, [0.35, 0, 1], 0.4);
    s.headPitch = -d * 0.16;
    if (out > 0.5) { breathe(s, t, own, 1); akimbo(s); s.headPitch = 0.12; } else hands(s, [0.33, 0.44, -0.06], { elbow: [0.35, -1, -0.45], thumb: [-1, 0, 0] });
    // Back on its hooks while the lifter gets their breath.
    const [y, z] = onTrunk(s, 0.5, -0.125);
    if (out > 0.5) barAt(s, 1.4, -0.02); else barAt(s, y, z);
  },
  bench: (s, t, own) => {
    const [work, idle] = sets(t + own * 30, 9, 2.9, 10), d = idle ? 0 : rep(work, 2.9), y = lerp(1.14, 0.735, d), z = lerp(-0.47, -0.35, d);
    hips(s, 0.555, 0, -PI / 2);
    feet(s, 0.27, 0.36, 0, 0, [0.3, 1, 0.5]);
    if (idle > 0.5) { hands(s, [0.1, 0.12, 0.17], { elbow: [1, 0, 0] }); barAt(s, 1.2, -0.56); s.headYaw = sin(t * 0.7) * 0.4; }
    else { const k = idle * 2; hands(s, [0.37, lerp(y, 1.2, k), lerp(z, -0.56, k)], { chest: false, elbow: [1, -0.5, 0.45], thumb: [-1, 0, 0] }); barAt(s, lerp(y, 1.2, k), lerp(z, -0.56, k)); }
  },
  deadlift: (s, t, own) => {
    const [work, idle] = sets(t + own * 30, 6, 3.8, 14), d = idle ? 1 : 1 - rep(work + 1.9, 3.8), low = 1 - d;
    hips(s, lerp(0.92, 0.56, low), lerp(0, -0.27, low), lerp(-0.02, 0.92, low));
    feet(s, 0.13, 0.0, 0, 0, [0.15, 0, 1], 0.2);
    const y = lerp(0.76, 0.235, low);
    if (idle > 0.4) { hips(s, 0.92, -0.1, 0.05); breathe(s, t, own, 1); akimbo(s); barAt(s, 0.235, 0.12); s.headPitch = 0.2; }
    else { hands(s, [0.23, y, 0.1 + low * 0.02], { chest: false, elbow: [0.5, 0, -1], thumb: [-1, 0, 0] }); barAt(s, y, 0.1 + low * 0.02); s.headPitch = -low * 0.55; }
  },
  curl: (s, t, own) => {
    const [work, idle] = sets(t + own * 20, 12, 2.6, 9);
    breathe(s, t, own, 0.4);
    s.headYaw *= 0.3;
    for (let i = 0; i < 2; i++) {
      const u = idle ? 0 : rep(work + i * 1.3, 2.6);
      hand(s, i, [0.21, lerp(-0.07, 0.38, u), lerp(0.09, 0.2, u) + sin(u * PI) * 0.15], { elbow: [0.25, -0.6, -0.8], thumb: [lerp(0.1, 1, u), 0, lerp(1, 0.2, u)] });
      s.tip += (i ? -1 : 1) * u * 0.025;
    }
  },
  press: (s, t, own) => { const [work, idle] = sets(t + own * 20, 10, 2.7, 9), d = idle ? 0 : 1 - rep(work + 1.35, 2.7); s.lean -= 0.05; if (idle > 0.4) { breathe(s, t, own, 0.8); hands(s, [0.23, 0.03, 0.2], { thumb: [0, 0.2, 1] }); } else press(s, d); s.headPitch = -d * 0.12; },
  raise: (s, t, own) => { const [work, idle] = sets(t + own * 20, 12, 2.4, 8), u = idle ? 0 : rep(work, 2.4); breathe(s, t, own, 0.3); s.lean += 0.06; hands(s, [lerp(0.2, 0.68, u), lerp(-0.06, 0.45, u), 0.08], { elbow: [0.2, 0.3, -1], thumb: [0, -0.1, 1] }); },
  pullup: (s, t, own) => {
    const [work, idle] = sets(t + own * 25, 7, 3.1, 12), u = idle ? 0 : rep(work, 3.1);
    if (idle > 0.35) { breathe(s, t, own, 1); akimbo(s); return; }
    // The bar hangs 2.32 m up.
    hips(s, lerp(1.245, 1.76, u), -0.05 - u * 0.03, lerp(0, -0.16, u));
    for (let i = 0; i < 2; i++) { s.legs[i].pitch = 0.05 - u * 0.1 - i * 0.08; s.legs[i].bend = 1.15 + i * 0.12 + sin(t * 2) * 0.03; s.legs[i].foot = -0.5; }
    hands(s, [0.31, 2.32, 0], { chest: false, elbow: [0.8, -0.7, 0.1], thumb: [-1, 0, 0] });
    s.headPitch = -0.3 + u * 0.15;
  },
  row: (s, t) => {
    // Legs, then back, then arms; and home in the reverse order.
    const p = (t / 2.7) % 1, legs = p < 0.4 ? soft(p / 0.26) : 1 - soft((p - 0.62) / 0.36), back = p < 0.42 ? soft((p - 0.12) / 0.24) : 1 - soft((p - 0.5) / 0.22), arms = p < 0.44 ? soft((p - 0.24) / 0.16) : 1 - soft((p - 0.42) / 0.16);
    hips(s, 0.48, lerp(0.24, -0.22, legs), lerp(0.42, -0.34, back));
    feet(s, 0.1, 0.6, 0.24, lerp(0.35, 0.75, legs), [0.15, 1, 0.4], 0.05);
    const [y, z] = onTrunk(s, 0.47, 0), far = lerp(0.6, 0.2, arms);
    hands(s, [0.13, lerp(y - 0.12, y - 0.2, arms), z + far], { chest: false, elbow: [0.35, -0.35, -1], thumb: [-1, 0, 0] });
    barAt(s, lerp(y - 0.12, y - 0.2, arms), z + far);
    s.headPitch = -0.05;
  },
  cycle: (s, t, own) => {
    const hard = own > 0.5, a = t * TAU * (1.25 + own * 0.35);
    hips(s, 1.01, -0.16, hard ? 0.62 : 0.4);
    s.tip = sin(a) * 0.035;
    for (let i = 0; i < 2; i++) { const w = a + i * PI; plant(s, i, 0.1, 0.17 + sin(w) * 0.17, 0.28 + cos(w) * 0.17, -0.18 + sin(w + 0.6) * 0.16, [0.1, 0.3, 1], 0.02); }
    hands(s, [0.21, 1.17, 0.46], { chest: false, elbow: [0.6, -0.8, -0.3], thumb: [-0.4, 0.3, 1] });
    s.headPitch = -0.1 + sin(a * 0.5) * 0.04;
  },
  pushup: (s, t, own) => {
    const [work, idle] = sets(t + own * 20, 12, 1.9, 8), d = idle ? 0 : rep(work, 1.9);
    if (idle > 0.5) { hips(s, 0.26, -0.42, 0.25); feet(s, 0.12, -0.55, 0, -1.3, [0.25, -0.1, 1]); hands(s, [0.16, 0.02, 0.2], { flat: [0, -0.3, 1], thumb: [-1, 0, 0] }); breathe(s, t, own, 1); return; }
    hips(s, lerp(0.37, 0.17, d), 0, PI / 2 - lerp(0.33, 0.02, d));
    feet(s, 0.08, lerp(-0.82, -0.838, d), 0, -1.2, [0, -0.2, 1], 0);
    hands(s, [0.27, 0.03, 0.4], { chest: false, elbow: [0.7, 0.1, -0.7], flat: [0, 0, 1], thumb: [-1, 0, 0] });
    s.headPitch = -0.35;
  },
  plank: (s, t, own) => { const shake = sin(t * 23) * 0.002 * (1 + sin(t * 0.4 + own)); hips(s, 0.29 + shake, 0, PI / 2 - 0.06); feet(s, 0.08, -0.835, 0, -1.2, [0, -0.2, 1], 0); hands(s, [0.12, 0.04, 0.64], { chest: false, elbow: [0.2, -1, -0.2], thumb: [0, 1, 0] }); s.headPitch = -0.1; },
  crunch: (s, t, own) => { const [work, idle] = sets(t + own * 20, 14, 2.1, 7), u = idle ? 0 : rep(work, 2.1); hips(s, 0.125, 0, lerp(-PI / 2, -0.62, u)); feet(s, 0.13, 0.42, 0, 0, [0.12, 1, 0.3]); hands(s, [0.1, 0.72, -0.07], { elbow: [1, 0, 0.35], thumb: [0, -1, 0] }); s.headPitch = 0.2 + u * 0.15; },
  swing: (s, t, own) => {
    const [work, idle] = sets(t + own * 20, 14, 1.75, 9), p = (work / 1.75) % 1, u = idle ? 0 : 0.5 - 0.5 * cos(p * TAU);
    if (idle > 0.4) { breathe(s, t, own, 1); akimbo(s); barAt(s, 0.14, 0.24); return; }
    hips(s, lerp(0.74, 0.925, soft(u * 1.6)), lerp(-0.24, 0.02, soft(u * 1.6)), lerp(0.92, -0.05, soft(u * 1.6)));
    feet(s, 0.21, 0, 0, 0, [0.25, 0, 1], 0.35);
    const a = lerp(-0.45, 1.5, u), [y, z] = onTrunk(s, 0.47, 0), by = y - cos(a) * 0.59, bz = z + sin(a) * 0.59;
    hands(s, [0.045, by, bz], { chest: false, elbow: [0.8, 0, -0.6], thumb: [-1, 0, 0] });
    barAt(s, by - cos(a) * 0.13, bz + sin(a) * 0.13, a);
    s.headPitch = -s.lean * 0.55;
  },
  lunge: (s, t, own) => {
    const n = floor(t / 3.2 + own * 4), d = rep(t + own * 12.8, 3.2), f = n % 2, b = 1 - f;
    hips(s, lerp(0.925, 0.5, d), lerp(0, 0.24, d), 0.06 * d);
    plant(s, f, 0.1, lerp(0, 0.66, soft(d * 1.7)), sin(min(1, d * 1.7) * PI) * 0.08, 0, [0.05, 0, 1], 0.08);
    plant(s, b, 0.1, lerp(0, -0.16, d), 0, -0.95 * d, [0.02, -0.4, 1], 0.05);
    hands(s, [0.2, -0.06, 0.06], { thumb: [0, 0, 1] });
  },
  jacks: (s, t) => { const u = 0.5 - 0.5 * cos(t * TAU * 1.05), open = soft(u); hips(s, 0.9 + sin(t * TAU * 2.1) * 0.03, 0, 0.02); feet(s, lerp(0.09, 0.36, open), 0, max(0, sin(t * TAU * 2.1)) * 0.05, -0.2); hands(s, [lerp(0.24, 0.12, open) + sin(u * PI) * 0.42, lerp(-0.08, 1.04, u), 0.05], { elbow: [0.4, 0, -1], thumb: [-0.4, 0, 1] }); },
  rope: (s, t) => { const a = t * TAU * 2.1, up = max(0, -cos(a)); hips(s, 0.89 + up * 0.075, 0, 0.05); feet(s, 0.07, 0, up * 0.075, -0.45 - up * 0.25); hands(s, [0.33 + sin(a) * 0.02, 0.05 + cos(a) * 0.02, 0.1 + sin(a) * 0.03], { elbow: [0.2, -0.2, -1], thumb: [1, 0, 0.3] }); barAt(s, 0.98, 0.1, a); },
  box: (s, t, own) => {
    const [work, idle] = sets(t + own * 12, 14, 1.5, 7), n = floor(work / 1.5), p = (work / 1.5) % 1;
    if (idle > 0.4) { breathe(s, t, own, 1); hands(s, [0.18, 0.1, 0.18], { thumb: [-0.3, 0.8, 0.4] }); return; }
    guard(s);
    s.hipY += sin(t * 6) * 0.012; s.hipX = sin(t * 2.1) * 0.04;
    // One, two, and every third time a hook.
    const jab = soft(p / 0.1) * soft((0.26 - p) / 0.13), cross = soft((p - 0.26) / 0.1) * soft((0.56 - p) / 0.15), hook = n % 3 === 2 ? soft((p - 0.56) / 0.12) * soft((0.9 - p) / 0.18) : 0;
    if (jab > 0) hand(s, 0, lerp3([0.09, 0.56, 0.3], [0.02, 0.56, 0.62], jab), { elbow: [0.5, -1, 0], thumb: [lerp(-0.3, -1, jab), lerp(1, 0.1, jab), 0] });
    if (cross > 0) { hand(s, 1, lerp3([0.09, 0.53, 0.2], [-0.08, 0.57, 0.62], cross), { elbow: [0.6, -0.9, 0], thumb: [lerp(-0.3, -1, cross), lerp(1, 0.1, cross), 0] }); s.turn += cross * 0.75; s.headYaw -= cross * 0.6; }
    if (hook > 0) { hand(s, 0, lerp3([0.09, 0.56, 0.3], [-0.04, 0.55, 0.46], hook), { elbow: [1, 0.1, 0], thumb: [0, 1, 0] }); s.turn += hook * 0.5; s.headYaw -= hook * 0.4; }
    s.lean += (jab + cross + hook) * 0.07; s.hipZ = (jab + cross) * 0.05;
  },
  pulldown: (s, t, own) => { const [work, idle] = sets(t + own * 20, 11, 2.8, 8), u = idle ? 0 : rep(work, 2.8), x = 0.42, y = lerp(0.99, 0.53, u), z = lerp(0.1, 0.17, u); s.lean = -0.06 - u * 0.16; hands(s, [x, y, z], { elbow: [0.7, -1, -0.1], thumb: [-1, 0, 0] }); const [by, bz] = onTrunk(s, y, z); barAt(s, by, bz); s.headPitch = -0.12; },
  yoga: (s, t) => flow(s, t),
  towel: (s, t, own) => { breathe(s, t, own, 1); const wipe = soft(sin(t * 0.7 + own * 9) * 3 - 1); if (wipe > 0) { hand(s, 1, lerp3([0.2, 0.1, 0.12], [0.05 + sin(t * 6) * 0.05, 0.75, 0.15], wipe), { elbow: [0.8, -0.8, 0.2], thumb: [-0.8, 0.5, 0] }); s.headPitch = 0.12 * wipe; } hand(s, 0, [0.19, 0.08, 0.03], { elbow: [1, 0, -0.35], thumb: [0, 0.2, -1] }); },
} satisfies Record<string, Doing>;
export type Move = keyof typeof MOVES;
function akimboOne(s: Stance): void { hand(s, 0, [0.19, 0.08, 0.03], { elbow: [1, 0, -0.35], thumb: [0, 0.2, -1] }); }

const HAND = ['reach', 'x', 'y', 'z', 'px', 'py', 'pz', 'tx', 'ty', 'tz'] as const, TRUNK = ['headPitch', 'headYaw', 'headRoll', 'lean', 'turn'] as const;
/** Carries somebody from what they were doing into what they do next: hands travel there instead of appearing. */
export class Ease {
  private readonly was = stance();
  private doing = '';
  private since = 9;

  settle(now: Stance, doing: string, dt: number): void {
    const first = !this.doing;
    if (doing !== this.doing) { this.doing = doing; this.since = 0; }
    this.since += dt;
    const share = first ? 1 : 1 - Math.exp(-dt * lerp(5, 40, soft(this.since - 0.4)));
    for (let i = 0; i < 2; i++) {
      const a = now.arms[i], b = this.was.arms[i];
      if (b.reach < 0.02 || a.chest !== b.chest) { const r = b.reach; for (const f of HAND) b[f] = a[f]; b.reach = r; b.chest = a.chest; }
      // Hands let go of where they were before they are left to hang.
      for (const f of HAND) a[f] = b[f] += ((a.reach > 0 || f === 'reach' ? a[f] : b[f]) - b[f]) * share;
    }
    for (const f of TRUNK) now[f] = this.was[f] += (now[f] - this.was[f]) * share;
  }
}

/** What is held with each move. */
export const HELD: Partial<Record<Move, 'phone' | 'cup' | 'broom' | 'book'>> = { phone: 'phone', call: 'phone', photo: 'phone', drink: 'cup', sweep: 'broom', read: 'book' };

/** Order of `Rig.parts`; the pairs go side 0, side 1. */
export const JOINT = { torso: 0, head: 1, thigh: 2, shin: 4, foot: 6, upper: 8, fore: 10, hand: 12 } as const;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _pole = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1), _s = new THREE.Vector3();

/** Lays `out` along the way from `from` to `to`: its length down -Y, its front turned to `front`. */
function lay(out: THREE.Matrix4, from: THREE.Vector3, to: THREE.Vector3, front: THREE.Vector3, slim: number): void {
  _y.subVectors(from, to).normalize();
  _z.copy(front).addScaledVector(_y, -front.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(0, 0.01, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z);
  out.makeBasis(_x.multiplyScalar(slim), _y, _z.multiplyScalar(slim)).setPosition(from);
}

/** Turns a stance into the place of every part. */
export class Rig {
  readonly parts = Array.from({ length: 14 }, () => new THREE.Matrix4());
  /** Which hands are closed round something, or into a fist. */
  readonly shut: [boolean, boolean] = [false, false];
  private readonly trunk = new THREE.Matrix4();

  /** `build` broadens the trunk, `slim` thins the limbs, `skull` shapes the head, `narrow` draws the shoulders in. */
  solve(s: Stance, build = 1, slim = 1, skull: readonly [number, number] = [1, 1], narrow = 1): void {
    const { parts, trunk } = this;
    let y = s.hipY;
    if (s.grounded) {
      let low = Infinity;
      for (const l of s.legs) {
        const down = -l.pitch - l.bend, foot = l.foot + (-l.pitch - l.bend);
        const ankle = -(BODY.thigh * cos(l.pitch) + CALF * cos(down)) * cos(l.spread);
        low = min(low, ankle - ANKLE * cos(foot) - max(0, -sin(foot)) * 0.125 - max(0, sin(foot)) * 0.07);
      }
      y = -low + s.hop;
    }
    trunk.compose(_a.set(s.hipX, y, s.hipZ), _q.setFromEuler(_e.set(s.lean, s.turn, s.tip)), _one);
    parts[0].copy(trunk).scale(_s.set(build, 1, 0.5 + build * 0.5));
    parts[1].compose(_a.set(0, BODY.head, 0.012), _q.setFromEuler(_e.set(s.headPitch - (abs(s.lean) < 0.9 ? s.lean * 0.7 : 0), s.headYaw, s.headRoll)), _s.set(skull[0], skull[1], 1)).premultiply(trunk);

    for (let i = 0; i < 2; i++) {
      const m = i ? 1 : -1, l = s.legs[i], arm = s.arms[i];
      // Legs hang from the pelvis, which turns only a little with the trunk.
      _a.set(m * BODY.hipHalf, 0, 0).applyAxisAngle(_y.set(0, 1, 0), s.turn * 0.4).add(_b.set(s.hipX, y, s.hipZ));
      this.limb(l, m, null, BODY.thigh, CALF, 1, parts[JOINT.thigh + i], parts[JOINT.shin + i], slimLeg(slim));
      const shin = parts[JOINT.shin + i], foot = parts[JOINT.foot + i];
      _c.set(0, -CALF, 0).applyMatrix4(shin);
      if (l.reach >= 0.5) _m.compose(_c, _q.setFromEuler(_e.set(-l.foot, m * l.toe, 0)), _one);
      else _m.copy(shin).setPosition(_c).multiply(foot.makeRotationX(-l.foot)).multiply(foot.makeRotationY(m * l.toe));
      foot.copy(_m).multiply(_m.makeTranslation(0, CALF, 0));

      _a.set(m * BODY.shoulderHalf * build * narrow, BODY.shoulder - 0.03, -0.01).applyMatrix4(trunk);
      this.limb(arm, m, trunk, BODY.upperArm, arm.fx || arm.fy || arm.fz ? FORE : FORE + PALM, -1, parts[JOINT.upper + i], parts[JOINT.fore + i], slim);
      const fore = parts[JOINT.fore + i], palm = parts[JOINT.hand + i];
      palm.copy(fore);
      this.shut[i] = arm.reach > 0.5 && !(arm.fx || arm.fy || arm.fz) && (arm.tx !== 0 || arm.ty !== 0 || arm.tz !== 0);
      if (arm.reach > 0.3 && (arm.fx || arm.fy || arm.fz)) {
        _c.set(0, -FORE, 0).applyMatrix4(fore);
        _d.set(arm.fx, arm.fy, arm.fz);
        _pole.set(arm.tx, arm.ty, arm.tz);
        if (arm.chest) { _d.transformDirection(trunk); if (_pole.lengthSq()) _pole.transformDirection(trunk); }
        else _d.normalize();
        lay(palm, _c, _b.copy(_c).add(_d), _pole, slim);
        palm.multiply(_m.makeTranslation(0, FORE, 0));
      }
    }
  }

  /** Two bones from `_a`; `trunk` when the limb hangs from it. `way` is 1 where the joint points forwards (knees) and -1 where back (elbows). */
  private limb(l: Limb, m: number, trunk: THREE.Matrix4 | null, one: number, two: number, way: number, first: THREE.Matrix4, second: THREE.Matrix4, slim: number): void {
    if (l.reach < 0.999) {
      // By angle. Elbows fold a little inwards.
      first.compose(_b.set(0, 0, 0), _q.setFromEuler(_e.set(l.pitch, 0, m * l.spread)), _s.set(slim, 1, slim));
      if (trunk) first.premultiply(_m.extractRotation(trunk));
      first.setPosition(_a);
      second.compose(_b.set(0, -one, 0), _q.setFromEuler(_e.set(way * l.bend, 0, way < 0 ? m * -0.12 * min(1.5, l.bend) : 0)), _one).premultiply(first);
      if (l.reach < 0.001) return;
    }
    _c.set(l.x, l.y, l.z);
    _pole.set(l.px, l.py, l.pz);
    if (l.chest && trunk) { _c.applyMatrix4(trunk); _pole.transformDirection(trunk); }
    if (l.reach < 0.999) {
      // Part of the way from where the angles leave it.
      _c.lerp(_d.set(0, -two, 0).applyMatrix4(second), 1 - l.reach);
      _d.setFromMatrixPosition(second).sub(_a).normalize();
      _pole.normalize().lerp(_d, 1 - l.reach);
    }
    _d.subVectors(_c, _a);
    const far = _d.length(), d = min(far, (one + two) * 0.998);
    _d.divideScalar(far || 1);
    _c.copy(_a).addScaledVector(_d, d);
    _pole.addScaledVector(_d, -_pole.dot(_d));
    if (_pole.lengthSq() < 1e-6) _pole.set(0, _d.z, -_d.y || 1);
    _pole.normalize();
    const share = min(1, max(-1, (one * one + d * d - two * two) / (2 * one * d)));
    _b.copy(_a).addScaledVector(_d, one * share).addScaledVector(_pole, one * Math.sqrt(max(0, 1 - share * share)));
    _d.copy(_pole).multiplyScalar(way);
    const thumb = l.tx || l.ty || l.tz;
    lay(first, _a, _b, _d, slim);
    if (thumb && !(l.fx || l.fy || l.fz)) { _d.set(l.tx, l.ty, l.tz); if (l.chest && trunk) _d.transformDirection(trunk); }
    lay(second, _b, _c, _d, slim);
  }
}
const slimLeg = (slim: number) => 0.5 + slim * 0.5;

import * as THREE from 'three';
import { bar, blend, carve, dye, join, mould, sinew, skin, solid as S, type P3, type Solid } from './skin';

/**
 * People as they look from across a table: skulls with cheekbones and lids that close, hands with
 * fingers, muscle under skin and folds in cloth. Measured about the same joints as the simple
 * figures in `people.ts`, which take over a few steps away.
 *
 * `uv.x` says what a surface is made of (see `FABRIC`); `uv.y` is 1 where an eyelid closes, on a
 * woman's face, and on a jacket open over shirt and tie.
 * Colours multiply the person's own tint, but those stored above 3 are meant as they are, less 4.
 */
export const FABRIC = { cloth: 0, skin: 1, hair: 2, leather: 3, eye: 4, denim: 5, face: 6 } as const;
type Fabric = keyof typeof FABRIC;

const { abs, sin, cos, max, atan2 } = Math, smooth = THREE.MathUtils.smoothstep;
const grey = (v: number) => new THREE.Color(v, v, v);
/** A colour that ignores the wearer's tint. */
const own = (value: string, dim = 1) => { const c = new THREE.Color(value).multiplyScalar(dim); return new THREE.Color(c.r + 4, c.g + 4, c.b + 4); };
const even = (shape: Solid): Solid => (x, y, z) => shape(abs(x), y, z);

/** Gives a part its material and drops what the merged body does not use. */
export function wear(geometry: THREE.BufferGeometry, fabric: Fabric, lid = 0): THREE.BufferGeometry {
  const n = geometry.attributes.position.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) uv.set([FABRIC[fabric], lid], i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry.index ? geometry : geometry.setIndex([...Array(n).keys()]);
}

/** The same part for the other side of the body. */
function flip(part: THREE.BufferGeometry): THREE.BufferGeometry {
  const copy = part.clone().scale(-1, 1, 1), order = copy.index!;
  for (let i = 0; i < order.count; i += 3) { const b = order.getX(i + 1); order.setX(i + 1, order.getX(i + 2)); order.setX(i + 2, b); }
  return copy;
}

/** Middle and radius of an eye. */
const EYE = (she: boolean) => ({ C: [0.0312, 0.0085, she ? 0.0655 : 0.0665] as P3, R: she ? 0.0152 : 0.0143 });

/** Built from a few large round masses: small ones leave hollows between them, and a face reads as a skull. */
function skull(she: boolean): THREE.BufferGeometry {
  const { C, R } = EYE(she);
  const flesh = even(blend(0.034,
    S.egg([0, 0.046, -0.012], [0.071, 0.08, 0.092]),
    S.egg([0, -0.018, 0.02], she ? [0.053, 0.08, 0.062] : [0.0565, 0.083, 0.0635]),
    S.egg([0, she ? -0.066 : -0.068, 0.026], she ? [0.031, 0.034, 0.045] : [0.041, 0.038, 0.049]),
    S.egg([0.027, she ? -0.022 : -0.027, 0.047], she ? [0.026, 0.025, 0.027] : [0.026, 0.029, 0.027]),
    S.ball([0, she ? -0.09 : -0.095, she ? 0.06 : 0.062], she ? 0.0105 : 0.0165)));
  /** How far forward the face reaches at a point. */
  const front = (x: number, y: number) => { let z = 0.15; while (z > 0 && flesh(x, y, z) > 0) z -= 0.0005; return z; };
  const nz = front(0, -0.02), mz = front(0, -0.067), cz = front(0.021, -0.067), tip = she ? 0.0125 : 0.0165;
  const neck = even(blend(0.03, S.limb([0, -0.05, -0.02], [0, -0.21, -0.03], she ? 0.036 : 0.047, she ? 0.041 : 0.055), S.limb([0.018, -0.03, -0.055], [0.03, -0.21, -0.045], she ? 0.018 : 0.026, she ? 0.022 : 0.032)));
  const brow = even(S.limb([0.012, 0.031, front(0.012, 0.031) - 0.006], [0.043, 0.03, front(0.043, 0.03) - 0.006], she ? 0.0055 : 0.0085));
  const nose = even(blend(0.009, S.limb([0, 0.012, front(0, 0.012) - 0.003], [0, -0.02, nz + tip * 0.55], 0.0058, she ? 0.0062 : 0.0078), S.ball([0, -0.0235, nz + tip * 0.62], she ? 0.0074 : 0.0092), S.ball([she ? 0.0088 : 0.0108, -0.0275, nz + tip * 0.22], she ? 0.0055 : 0.0068)));
  const lips = even(blend(0.005, S.limb([0.004, -0.0615, mz - 0.0015], [0.019, -0.0665, cz - 0.001], she ? 0.0058 : 0.0046, 0.0024), S.limb([0, -0.0728, mz - 0.0025], [0.018, -0.0685, cz - 0.0015], she ? 0.0068 : 0.0056, 0.0024)));
  const lids = even(S.ball(C, R * 1.045)), open = even(S.egg([C[0], C[1] + 0.0005, C[2] + R], [0.0128, 0.0048, 0.013]));
  const face = carve(0.002, blend(0.0055, blend(0.012, blend(0.02, flesh, brow), nose), lips, lids), open), whole = blend(0.024, face, neck);
  const tone = (_x: number, _y: number, _z: number, _up: number, h: number) => new THREE.Color(1 - h * 0.06, 1 - h * 0.16, 1 - h * 0.18), split = 0.028;
  // The features are drawn on a fine grid and the rest on a coarse one; the two run into each other under the same skin.
  const parts = [mould(whole, [-0.085, -0.135, split], [0.085, 0.135, 0.125], 0.0047, tone, 0.12), mould(whole, [-0.1, -0.225, -0.13], [0.1, 0.145, split + 0.011], 0.0108, tone, 0.12), mould(whole, [-0.07, -0.225, split - 0.012], [0.07, -0.126, 0.07], 0.0108, tone, 0.12)];
  const k = she ? 0.88 : 1, shell = carve(0.006, S.egg([0, 0, 0], [0.0095, 0.029 * k, 0.0175 * k]), S.egg([0.0105, -0.001, 0.002], [0.0075, 0.0165, 0.0095]));
  const ear = mould(shell, [-0.02, -0.04, -0.026], [0.02, 0.04, 0.026], 0.0052, (_x, _y, _z, _up, h) => new THREE.Color(1.02 - h * 0.12, 0.94 - h * 0.26, 0.92 - h * 0.28), 0.2);
  ear.rotateX(-0.16).rotateY(-0.42).translate(0.0725, -0.002, -0.006);
  return wear(join([...parts, flip(ear), ear]), 'face', she ? 1 : 0);
}

/** Balls with a wet iris, and lids to go over them. */
function eyes(she: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], { C, R } = EYE(she);
  const rings: Array<[number, string]> = [[0, '#050406'], [0.17, '#050406'], [0.19, '#3a2412'], [0.33, '#6b4526'], [0.44, '#432a17'], [0.49, '#1c1310'], [0.55, '#dcd6d0'], [0.85, '#e4deda'], [1.15, '#d8bdb2'], [1.6, '#b58a7e'], [2.2, '#8a5a50']];
  const n = 18, ball = new THREE.BufferGeometry(), at: number[] = [], tint: number[] = [], index: number[] = [];
  rings.forEach(([a, c], r) => { const t = own(c); for (let k = 0; k <= n; k++) { const q = (k / n) * Math.PI * 2, lift = a < 0.48 ? 1 + 0.04 * (1 - (a / 0.48) ** 2) : 1; at.push(sin(a) * cos(q) * R, sin(a) * sin(q) * R, cos(a) * R * lift); tint.push(t.r, t.g, t.b); if (r && k < n) { const i = (r - 1) * (n + 1) + k, j = i + n + 1; index.push(i, j, i + 1, j, j + 1, i + 1); } } });
  ball.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); ball.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3)); ball.setIndex(index); ball.computeVertexNormals(); ball.translate(...C);
  /** Height of the opening's edge at `u` from corner to corner; the outer corner sits a little higher. */
  const edge = (u: number, upper: boolean) => (she ? 0.05 : 0.02) * u + (upper ? 0.02 + (she ? 0.36 : 0.31) * max(0, 1 - u * u) ** 0.62 : 0.02 - 0.24 * (1 - u * u));
  const lid = (upper: boolean) => {
    const g = new THREE.BufferGeometry(), p: number[] = [], c: number[] = [], tri: number[] = [], W = 14, H = 4, wide = 0.98;
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
      const u = (i / W) * 2 - 1, e = edge(u, upper), v = j / H, high = upper ? e + (0.95 - e) * v : e - (0.85 + e) * v, a = u * wide * (1 + 0.12 * v), r = R * (1.045 + 0.055 * sin(Math.PI * Math.min(1, v * 1.6)) - 0.045 * v);
      p.push(C[0] + sin(a) * cos(high) * r, C[1] + sin(high) * r, C[2] + cos(a) * cos(high) * r);
      const t = j === 0 && upper ? grey(0.35) : grey(j === 0 ? 0.86 : upper && j === 2 ? 0.88 : 1);
      c.push(t.r, t.g, t.b);
      if (j && i < W) { const a0 = (j - 1) * (W + 1) + i, b0 = a0 + W + 1; tri.push(...(upper ? [a0, a0 + 1, b0, b0, a0 + 1, b0 + 1] : [a0, b0, a0 + 1, b0, b0 + 1, a0 + 1])); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(tri); g.computeVertexNormals();
    return g;
  };
  // The upper lashes, a dark fringe standing off the lid and longest at the outer corner.
  const fringe = skin(Array.from({ length: 13 }, (_, i): P3[] => { const u = (i / 12) * 2 - 1, e = edge(u, true), a = u * 0.98, long = (she ? 0.3 : 0.1) * (0.55 + 0.45 * smooth(u, -0.8, 0.9)) * (i === 0 ? 0.3 : 1), at = (r: number, h: number, w = 0): P3 => [C[0] + sin(a + w) * cos(h) * R * r, C[1] + sin(h) * R * r, C[2] + cos(a + w) * cos(h) * R * r]; return [at(1.06, e - 0.02), at(1.1, e + 0.05), at(1.08 + long, e + long * 0.35, long * 0.3 * max(0, u))]; }), own('#120b09'), false);
  for (const [g, fabric, shut] of [[ball, 'eye', 0], [lid(true), 'skin', 1], [lid(false), 'skin', 0], [fringe, 'eye', 1]] as const) parts.push(flip(wear(g, fabric, shut)), g);
  return join(parts);
}

type Cut = 'crop' | 'quiff' | 'curls' | 'loose' | 'tail' | 'bob';
function hair(cut: Cut): THREE.BufferGeometry {
  const long = cut === 'loose' || cut === 'bob' || cut === 'tail', off = cut === 'curls' ? 0.022 : cut === 'crop' ? 0.007 : 0.011;
  const cap = S.egg([0, 0.05, -0.014], [0.0755 + off, 0.083 + off, 0.096 + off]);
  const line = (side: number) => (long ? 0.091 - 9 * side * side : (cut === 'quiff' ? 0.088 : 0.084) - 7 * side * side);
  /** Bare in front of a hairline that dips at the temples, and round the ears. */
  const brow: Solid = (x, y, z) => { return y > line(abs(x)) ? 0.1 : (z > 0.012 ? y - line(abs(x)) : max(y - (long ? -0.01 : -0.035 - z * 0.1), 0.012 - z)); };
  const crown: Solid = (x, y, z) => { const a = cap(x, y, z), b = -brow(x, y, z); const face = z > 0.012 ? b : (y < (long ? -0.06 : -0.045) ? -0.045 - y : -1); return max(a, face, S.egg([0, 0.042, -0.012], [0.069, 0.078, 0.088])(x, y, z) * -1); };
  const more: Solid[] = [];
  if (cut === 'quiff') more.push(S.limb([-0.035, 0.115, 0.075], [0.045, 0.128, 0.062], 0.02, 0.026), S.limb([-0.03, 0.135, 0.02], [0.04, 0.138, 0], 0.022));
  if (cut === 'curls') for (let k = 0; k < 40; k++) { const u = 0.12 + (k / 40) * 0.72, a = k * 2.4; const y = cos(u * 2.1), r = sin(u * 2.1), p: P3 = [r * cos(a) * 0.092, 0.05 + y * 0.1, -0.014 + r * sin(a) * 0.112]; if (p[2] < 0.03 || p[1] > 0.09) more.push(S.ball(p, 0.018 + 0.006 * sin(k * 7.1))); }
  if (cut === 'loose' || cut === 'bob') {
    const end = cut === 'bob' ? -0.105 : -0.27;
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const a = 0.35 + k * 0.5, sx = sin(a) * 0.082, sz = cos(a) * 0.1 - 0.02, w = 0.014 * sin(k * 3.3 + s); more.push(sinew(0.01, [s * sx, 0.05, sz, 0.017], [s * (sx + 0.012), -0.05, sz - 0.008 + w, 0.021], [s * (sx + 0.006 + w), (end - 0.05) / 2, sz - 0.016, 0.02], [s * sx * 0.92, end + abs(w) * 1.5, sz - 0.012 - (k < 2 ? -0.012 : 0), 0.007])); }
  }
  if (cut === 'tail') more.push(S.ball([0, 0.052, -0.118], 0.022), sinew(0.012, [0, 0.052, -0.125, 0.018], [0, 0.03, -0.165, 0.026], [0.006, -0.06, -0.172, 0.027], [0.012, -0.17, -0.15, 0.007]));
  const wisps = (x: number, y: number, z: number) => { const a = atan2(x, z); return 0.0032 * sin(a * 21 + 4 * sin(y * 22) + 2.3 * sin(a * 5)) + 0.0018 * sin(a * 47 + y * 60); };
  const mass = blend(cut === 'curls' ? 0.008 : 0.016, crown, ...more), open: Solid = (x, y, z) => max(mass(x, y, z), z > 0.02 && abs(x) < 0.069 ? line(abs(x)) - 0.004 - y : -1);
  const low = cut === 'loose' ? -0.3 : cut === 'tail' ? -0.2 : cut === 'bob' ? -0.14 : -0.09;
  return wear(mould((x, y, z) => open(x, y, z) + wisps(x, y, z) * (cut === 'crop' ? 0.45 : 1), [-0.13, low, cut === 'tail' ? -0.21 : -0.155], [0.13, 0.175, 0.13], 0.0108, (_x, y, _z, up, h) => grey((0.86 + up * 0.16 + smooth(y, low, 0.1) * 0.08) * (1 - h * 0.45)), 0.35), 'hair');
}

/** Cloth gathers where the body bends: ripples across the part, strongest at `y0`. */
const crease = (y: number, y0: number, reach: number, phase: number, size: number) => size * 0.62 * (sin((y - y0) * 96 + phase) + 0.6 * sin((y - y0) * 61 - phase * 1.7)) * Math.exp(-(((y - y0) / reach) ** 2));

type Top = 'suit' | 'plain' | 'she';
/** `seat` is the top of the trousers, which shows below a shirt. */
function torso(kind: Top | 'seat'): THREE.BufferGeometry {
  const she = kind === 'she', chest = she ? 0.86 : 1;
  const flesh = even(blend(0.045,
    S.egg([0, 0.02, -0.012], [she ? 0.17 : 0.158, 0.115, 0.118]), S.egg([0, 0.17, 0], [she ? 0.11 : 0.143, 0.14, she ? 0.086 : 0.098]), S.egg([0, 0.36, -0.006], [0.163 * chest, 0.16, 0.112]),
    S.limb([0.03, 0.525, -0.03], [0.165 * chest, 0.485, -0.018], she ? 0.036 : 0.045, she ? 0.04 : 0.048), S.limb([0, 0.48, -0.03], [0, 0.565, -0.022], she ? 0.056 : 0.07, she ? 0.044 : 0.056),
    she ? S.ball([0.06, 0.345, 0.072], 0.052) : S.egg([0.066, 0.4, 0.058], [0.075, 0.06, 0.03]), S.egg([0.075, 0.42, -0.085], [0.07, 0.09, 0.03])));
  const loose = kind === 'suit' ? 0.012 : 0.006;
  const cloth: Solid = (x, y, z) => { const a = atan2(x, z); return flesh(x, max(y, 0.015), z) - loose - 0.012 * smooth(-y, -0.02, 0.09) + crease(y + 0.05 * sin(a * 2), 0.12, 0.09, a * 2.5, 0.0035) + crease(y - abs(x) * 0.9, 0.3, 0.1, 3 * sin(a * 3), 0.0022) + 0.002 * sin(a * 9 + y * 13); };
  if (kind === 'seat') return wear(mould((x, y, z) => max(flesh(x, y, z) + 0.001, y - 0.03), [-0.2, -0.12, -0.16], [0.2, 0.05, 0.14], 0.0188, (_x, y, _z, _up, h) => (y > 0 ? own('#1b1613') : grey(1 - h * 0.35)), 0.35), 'denim');
  const hem = kind === 'suit' ? -0.125 : -0.022, shape: Solid = (x, y, z) => {
    let d = max(cloth(x, y, z), hem - y);
    if (kind === 'suit') { const v = y < 0.2 ? -1 : 0.018 + (y - 0.2) * 0.24; if (z > 0.02 && abs(x) < v) d += 0.012 * smooth(v - abs(x), 0, 0.012); if (z > 0 && abs(abs(x) - v - 0.014) < 0.016 && y > 0.22) d -= 0.004; }
    // Neck opening.
    return carve(0.008, () => d, S.egg([0, 0.6, 0.012], [0.062, kind === 'suit' ? 0.02 : she ? 0.075 : 0.045, 0.07]))(x, y, z);
  };
  const paint = (_x: number, y: number, _z: number, up: number, h: number): THREE.Color => {
    const dim = 1 - h * 0.4;
    if (kind === 'plain' && y > 0.53 && up > 0.1) return grey(0.78 * dim);
    if (y < hem + 0.018) return grey(0.8 * dim);
    return grey(dim);
  };
  const parts = [wear(mould(shape, [-0.25, hem - 0.02, -0.18], [0.25, 0.63, 0.19], 0.0178, paint, 0.35), 'cloth', kind === 'suit' ? 1 : 0)];
  if (kind === 'suit') for (const y of [0.1, 0.18]) parts.push(wear(dye(new THREE.CylinderGeometry(0.0075, 0.0075, 0.005, 10).rotateX(Math.PI / 2).translate(0.012, y, 0.127), own('#20180f')), 'leather'));
  if (kind === 'plain') for (const s of [-1, 1]) parts.push(wear(bar([[s * 0.03, 0.545, 0.05], [s * 0.034, 0.49, 0.105], [s * 0.031, 0.42, 0.122]], 0.0026, grey(1.25), 4, 8), 'cloth'));
  return join(parts);
}

function arm(kind: 'upper' | 'fore' | 'bare'): THREE.BufferGeometry {
  if (kind === 'bare') return wear(mould(blend(0.016, S.limb([0, 0.012, 0], [0, -0.22, 0], 0.034, 0.024), S.egg([0.01, -0.06, 0.012], [0.028, 0.075, 0.03]), S.egg([-0.01, -0.07, -0.008], [0.024, 0.08, 0.026]), S.ball([0.018, -0.215, -0.004], 0.011)), [-0.06, -0.255, -0.06], [0.06, 0.06, 0.06], 0.0118, (_x, _y, _z, _up, h) => grey(1 - h * 0.3)), 'skin');
  const upper = kind !== 'fore';
  const flesh = upper ? blend(0.025, S.ball([0, -0.012, 0], 0.052), S.limb([0, -0.04, 0], [0, -0.3, 0], 0.046, 0.037), S.egg([0, -0.14, 0.017], [0.034, 0.08, 0.034]), S.egg([0, -0.13, -0.02], [0.034, 0.09, 0.03])) : blend(0.02, S.ball([0, 0, -0.002], 0.038), S.limb([0, 0, 0], [0, -0.225, 0], 0.039, 0.03), S.egg([0, -0.07, 0.008], [0.036, 0.08, 0.036]));
  const at = upper ? -0.27 : -0.03, end = upper ? -0.34 : -0.236;
  const cloth: Solid = (x, y, z) => { const a = atan2(x, z); return max(flesh(x, y, z) - 0.004 + crease(y + 0.012 * cos(a), at, 0.07, 1.5 * sin(a), 0.004) + (upper ? 0 : crease(y, -0.2, 0.03, a, 0.003)) + 0.0015 * sin(a * 5 + y * 30), end - y); };
  return wear(mould(cloth, [-0.075, end - 0.02, -0.08], [0.075, 0.06, 0.08], 0.0145, (_x, y, _z, _up, h) => grey((y < end + 0.016 && kind !== 'upper' ? 0.76 : 1) * (1 - h * 0.35)), 0.3), 'cloth');
}

/** A relaxed right hand, thumb forward, palm towards the thigh. */
/** Hanging loose, or `shut` round something as thick as a bar that runs from thumb to little finger. */
function hand(shut = false): THREE.BufferGeometry {
  const finger = (z: number, y: number, long: number, r: number, curl: number): Solid => shut ? sinew(0.003, [0.001, y, z, r * 1.08], [-0.008, y - long * 0.4, z * 0.98, r], [-0.034, y - long * 0.46, z * 0.96, r * 0.95], [-0.047, y - long * 0.1, z * 0.95, r * 0.9], [-0.033, y + long * 0.06, z * 0.95, r * 0.8]) : sinew(0.003, [0.001, y, z, r * 1.08], [-0.004 - curl * 0.003, y - long * 0.45, z * 1.04, r], [-0.012 - curl * 0.008, y - long * 0.76, z * 1.03, r * 0.9], [-0.024 - curl * 0.01, y - long * 0.96, z, r * 0.74]);
  const palm = blend(0.012, S.limb([0, -0.205, 0], [0, -0.245, 0.002], 0.021, 0.021), S.block([0.001, -0.281, 0.002], [0.0135, 0.036, 0.037], 0.0125), S.egg([-0.009, -0.272, 0.024], [0.013, 0.03, 0.015]), S.egg([-0.008, -0.28, -0.022], [0.011, 0.028, 0.012]));
  const shape = blend(0.005, palm, finger(0.0285, -0.312, 0.08, 0.0083, 0.2), finger(0.0095, -0.316, 0.09, 0.0086, 0.6), finger(-0.0095, -0.313, 0.083, 0.0081, 0.9), finger(-0.0275, -0.306, 0.066, 0.0072, 1.2),
    shut ? sinew(0.005, [-0.004, -0.246, 0.022, 0.0135], [-0.022, -0.278, 0.045, 0.0112], [-0.044, -0.305, 0.04, 0.0098], [-0.055, -0.32, 0.022, 0.0078]) : sinew(0.005, [-0.004, -0.246, 0.022, 0.0135], [-0.01, -0.282, 0.047, 0.0112], [-0.014, -0.312, 0.057, 0.0096], [-0.018, -0.334, 0.056, 0.007]));
  return wear(mould(shape, [-0.07, -0.42, -0.05], [0.035, -0.19, 0.08], 0.0064, (_x, y, _z, _up, h) => new THREE.Color(1 - h * 0.2, 1 - h * 0.34 - smooth(-y, 0.36, 0.4) * 0.05, 1 - h * 0.36 - smooth(-y, 0.36, 0.4) * 0.05), 0.3), 'skin');
}

function leg(kind: 'thigh' | 'shin' | 'calf' | 'bareThigh'): THREE.BufferGeometry {
  if (kind === 'calf') return wear(mould(blend(0.02, S.limb([0, 0, 0.004], [0, -0.43, 0], 0.045, 0.029), S.egg([0, -0.004, 0.024], [0.036, 0.04, 0.032]), S.egg([0.014, -0.125, -0.026], [0.034, 0.095, 0.036]), S.egg([-0.016, -0.135, -0.024], [0.03, 0.1, 0.034]), even(S.ball([0.028, -0.405, -0.004], 0.0125)), S.limb([0, -0.3, -0.028], [0, -0.43, -0.034], 0.013, 0.012)), [-0.075, -0.47, -0.09], [0.075, 0.06, 0.08], 0.0155, (_x, _y, _z, _up, h) => grey(1 - h * 0.3)), 'skin');
  const thigh = kind !== 'shin';
  const flesh = thigh ? blend(0.03, S.limb([0, -0.01, -0.012], [0, -0.44, 0], 0.08, 0.05), S.egg([0.008, -0.17, 0.028], [0.058, 0.16, 0.05]), S.egg([0, -0.2, -0.03], [0.055, 0.15, 0.045]), S.egg([0, -0.01, -0.055], [0.068, 0.085, 0.058]))
    : blend(0.02, S.limb([0, 0, 0.002], [0, -0.41, 0], 0.052, 0.044), S.egg([0, -0.13, -0.022], [0.05, 0.12, 0.048]), S.egg([0, 0, 0.018], [0.042, 0.05, 0.036]));
  const cloth: Solid = (x, y, z) => { const a = atan2(x, z); return max(flesh(x, y, z) - 0.006 - (thigh ? 0 : 0.01 * smooth(-y, 0.2, 0.4)) + (thigh ? crease(y - 0.03 * cos(a), -0.42, 0.06, a, 0.004) + crease(y + 0.3 * abs(x), -0.05, 0.05, a * 2, 0.0035) : crease(y + 0.03 * cos(a), -0.02, 0.06, 2 * a, 0.004) + crease(y, -0.37, 0.05, a * 2 + 1, 0.0045)) + 0.002 * sin(a * 3 + y * 17), thigh ? -1 : -0.412 - y); };
  return wear(mould(cloth, [-0.105, thigh ? -0.52 : -0.43, -0.135], [0.105, thigh ? 0.09 : 0.07, 0.105], 0.0188, (x, y, _z, _up, h) => grey((abs(abs(x) - 0.07) < 0.004 ? 0.86 : 1) * (y < -0.4 && !thigh ? 0.8 : 1) * (1 - h * 0.35)), 0.3), kind === 'bareThigh' ? 'skin' : 'denim');
}

function shoe(): THREE.BufferGeometry {
  const last = blend(0.022, S.limb([0, -0.425, -0.035], [0, -0.44, 0.045], 0.036, 0.034), S.egg([0.003, -0.445, 0.115], [0.043, 0.027, 0.062]), S.limb([0, -0.43, -0.03], [0, -0.375, -0.014], 0.036, 0.034));
  const upper: Solid = (x, y, z) => max(last(x, y, z), -0.455 - y, y + 0.372), sole: Solid = (x, y, z) => max(last(x, max(y, -0.45), z) - 0.0045, y + 0.446, -0.468 - y);
  const parts = [mould(upper, [-0.06, -0.47, -0.095], [0.06, -0.36, 0.19], 0.0125, (x, y, z, _up, h) => grey((z > 0.115 && y > -0.44 ? 1.12 : abs(x) > 0.03 && z < -0.02 ? 0.88 : 1) * (1 - h * 0.4)), 0.3), mould(sole, [-0.065, -0.48, -0.1], [0.065, -0.436, 0.195], 0.014, () => own('#cfcac0', 0.8))];
  for (let k = 0; k < 5; k++) { const z = 0.03 + k * 0.014, y = -0.398 - k * 0.0068; parts.push(bar([[-0.017, y - 0.004, z], [0, y + 0.004, z + 0.002], [0.017, y - 0.004, z]], 0.0022, own('#e9e6df'), 4, 5)); }
  return join(parts.map((part) => wear(part, 'leather')));
}

function cap(): THREE.BufferGeometry {
  const dome: Solid = (x, y, z) => max(S.egg([0, 0.05, -0.008], [0.09, 0.108, 0.112])(x, y, z), 0.05 - y);
  const brim: Solid = (x, y, z) => max(abs(y - 0.058 + 3.2 * x * x) - 0.0045, S.egg([0, 0.05, 0.1], [0.07, 0.4, 0.088])(x, y, z), 0.085 - z);
  return wear(join([mould(dome, [-0.11, 0.03, -0.14], [0.11, 0.17, 0.12], 0.0125, (x, y, z) => grey(y < 0.066 ? 0.72 : abs(x) < 0.004 || abs(abs(x) - 0.55 * abs(z)) < 0.004 ? 0.8 : 1)), mould(brim, [-0.09, 0.015, 0.07], [0.09, 0.075, 0.2], 0.0078, () => grey(0.85))]), 'cloth');
}

function pack(): THREE.BufferGeometry {
  const bag = blend(0.014, S.block([0, 0.29, -0.185], [0.145, 0.2, 0.06], 0.05), S.block([0, 0.21, -0.25], [0.1, 0.085, 0.03], 0.025));
  const parts = [mould((x, y, z) => bag(x, y, z) + 0.003 * sin(y * 40 + x * 22), [-0.19, 0.04, -0.35], [0.19, 0.54, -0.08], 0.0225, (_x, y, _z, _up, h) => grey((abs(y - 0.4) < 0.01 ? 0.6 : 1) * (1 - h * 0.4)), 0.3)];
  for (const s of [-1, 1]) for (const dx of [-0.011, 0, 0.011]) parts.push(bar([[s * 0.105 + dx, 0.48, -0.13], [s * 0.1 + dx, 0.553, -0.03], [s * 0.1 + dx, 0.5, 0.098], [s * 0.115 + dx, 0.36, 0.128], [s * 0.15 + dx, 0.2, 0.085], [s * 0.165 + dx, 0.14, -0.06], [s * 0.12 + dx, 0.13, -0.14]], 0.0075, grey(0.72), 5, 16));
  return join(parts.map((part) => wear(part, 'cloth')));
}

/** Coat tails or a skirt, hanging in folds from the waist. */
function hang(): THREE.BufferGeometry {
  const rows = 9, n = 40, tube: P3[][] = Array.from({ length: rows }, (_, r) => { const u = r / (rows - 1), y = 0.13 - u * 0.55; return Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2, fold = 1 + u * u * 0.07 * sin(a * 9 + sin(a * 2) * 2), w = (0.166 + u * 0.05) * fold, d = (0.13 + u * 0.075) * fold; return [sin(a) * w, y, cos(a) * d - 0.006]; }); });
  return wear(skin(tube, (r) => grey(r > rows - 3 ? 0.8 : 1), false), 'cloth');
}

export function buildFineParts(): Record<string, THREE.BufferGeometry> {
  const right = hand(), fist = hand(true);
  return {
    headHe: skull(false), headShe: skull(true), eyesHe: eyes(false), eyesShe: eyes(true),
    crop: hair('crop'), quiff: hair('quiff'), curls: hair('curls'), loose: hair('loose'), tail: hair('tail'), bob: hair('bob'),
    hips: torso('seat'), suit: torso('suit'), plain: torso('plain'), she: torso('she'),
    upper: arm('upper'), fore: arm('fore'), bare: arm('bare'), handR: right, handL: flip(right), fistR: fist, fistL: flip(fist),
    fineThigh: leg('thigh'), fineShin: leg('shin'), bareThigh: leg('bareThigh'), calf: leg('calf'), fineShoe: shoe(), fineCap: cap(), pack: pack(), hang: hang(),
  };
}
export type FinePart = 'headHe' | 'headShe' | 'eyesHe' | 'eyesShe' | Cut | Top | 'hips' | 'upper' | 'fore' | 'bare' | 'handR' | 'handL' | 'fistR' | 'fistL' | 'fineThigh' | 'fineShin' | 'bareThigh' | 'calf' | 'fineShoe' | 'fineCap' | 'pack' | 'hang';
export type { Cut, Top };

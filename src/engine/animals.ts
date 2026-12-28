import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Four-legged animals sculpted from smooth skins swept along the spine, neck, head and tail.
 * Units are metres, facing +Z, feet at y = 0. Legs are separate so each can swing and find the ground.
 */

/** Centre z, centre y, half width, half height. */
type Station = readonly [z: number, y: number, rx: number, ry: number];
type Rgb = readonly [number, number, number];
export type Part = 'body' | 'neck' | 'head' | 'ear' | 'tail' | 'limb' | 'horn' | 'mane' | 'eye' | 'nose';
/** Coat colour at a point; `along` runs 0..1 down the part and `up` is -1 (belly) to 1 (back). */
export type Coat = (part: Part, x: number, y: number, z: number, along: number, up: number) => Rgb;

interface Build {
  /** Height of the withers, croup, brisket and belly. */
  withers: number; croup: number; brisket: number; belly: number;
  /** Half widths at shoulder, middle and hip. */
  shoulder: number; middle: number; hip: number;
  frontZ: number; rearZ: number;
  /** Shoulder and haunch muscle: half thickness, and how far down the leg it reaches. */
  limb: number; limbX: number; hipY: number;
  /** Base of the skull, skull half width, head length, muzzle half width, and how far the nose points down. */
  head: readonly [z: number, y: number]; skull: number; length: number; muzzle: number; droop: number;
  neck: readonly [base: number, top: number];
  ear: readonly [length: number, width: number, splay: number, roundness: number];
  tail: ReadonlyArray<readonly [back: number, down: number, radius: number]>;
  coat: Coat;
  extras?: (add: Sculptor) => void;
  rings?: number;
}

const DARK: Rgb = [0.09, 0.08, 0.075];
const HORN: Rgb = [0.62, 0.55, 0.45];

/** Coats are written as display colours; vertex colours are linear. Values over 1 only brighten. */
const ink = (c: Rgb): Rgb => [c[0] < 1 ? c[0] ** 2.1 : c[0], c[1] < 1 ? c[1] ** 2.1 : c[1], c[2] < 1 ? c[2] ** 2.1 : c[2]];

function catmull(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

function skin(rows: Array<{ c: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; rx: number; ry: number }>, segments: number, color: (p: THREE.Vector3, along: number, up: number) => Rgb): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], colors: number[] = [], index: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), forward = new THREE.Vector3();
  rows.forEach((row, r) => {
    const before = rows[Math.max(0, r - 1)], after = rows[Math.min(rows.length - 1, r + 1)];
    forward.subVectors(after.c, before.c);
    const run = Math.max(1e-4, forward.length());
    forward.divideScalar(run);
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
      p.copy(row.c).addScaledVector(row.side, cos * row.rx).addScaledVector(row.up, sin * row.ry);
      n.set(0, 0, 0).addScaledVector(row.side, cos * row.ry).addScaledVector(row.up, sin * row.rx);
      if (n.lengthSq() < 1e-12) n.copy(row.up); else n.normalize();
      const flare = (cos * cos * (after.rx - before.rx) + sin * sin * (after.ry - before.ry)) / run;
      n.addScaledVector(forward, -THREE.MathUtils.clamp(flare, -3, 3)).normalize();
      const along = r / (rows.length - 1);
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      uv.push(s / segments * 2, along * 2);
      colors.push(...ink(color(p, along, sin)));
      if (r && s < segments) {
        const i = (r - 1) * (segments + 1) + s, j = i + segments + 1;
        index.push(i, i + 1, j, j, i + 1, j + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return g;
}

const X = new THREE.Vector3(1, 0, 0);

/** Skin swept through stations in the animal's middle plane, smoothed between them. */
function sweep(stations: ReadonlyArray<Station>, rings: number, segments: number, color: (p: THREE.Vector3, along: number, up: number) => Rgb, offsetX = 0): THREE.BufferGeometry {
  const at = (i: number) => stations[THREE.MathUtils.clamp(i, 0, stations.length - 1)];
  const samples: Station[] = [];
  for (let r = 0; r < rings; r++) {
    const f = (r / (rings - 1)) * (stations.length - 1), i = Math.min(stations.length - 2, Math.floor(f)), t = f - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    samples.push([0, 1, 2, 3].map((k) => catmull(a[k], b[k], c[k], d[k], t)) as unknown as Station);
  }
  return skin(
    samples.map(([z, y, rx, ry], r) => {
      const before = samples[Math.max(0, r - 1)], after = samples[Math.min(rings - 1, r + 1)];
      const dz = after[0] - before[0], dy = after[1] - before[1], l = Math.hypot(dz, dy) || 1;
      return { c: new THREE.Vector3(offsetX, y, z), side: X, up: new THREE.Vector3(0, dz / l, -dy / l), rx: Math.max(0.002, rx), ry: Math.max(0.002, ry) };
    }),
    segments,
    color
  );
}

export class Sculptor {
  readonly parts: THREE.BufferGeometry[] = [];
  constructor(private readonly coat: Coat) {}

  sweep(part: Part, stations: ReadonlyArray<Station>, rings: number, segments: number, offsetX = 0): void {
    this.parts.push(sweep(stations, rings, segments, (p, along, up) => this.coat(part, p.x, p.y, p.z, along, up), offsetX));
  }

  blob(part: Part, x: number, y: number, z: number, rx: number, ry: number, rz: number, tint?: Rgb, detail = 10): void {
    const g = new THREE.SphereGeometry(1, detail, Math.max(6, Math.round(detail * 0.7))).scale(rx, ry, rz).translate(x, y, z);
    g.computeVertexNormals();
    const position = g.attributes.position, colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) colors.set(ink(tint ?? this.coat(part, position.getX(i), position.getY(i), position.getZ(i), 0.5, (position.getY(i) - y) / ry)), i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
  }

  /** Tapered horn, antler tine or tusk through points, mirrored to both sides. */
  horn(points: ReadonlyArray<readonly [x: number, y: number, z: number, radius: number]>, tint: Rgb = HORN, segments = 6): void {
    for (const side of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x * side, y, z)));
      const rings = Math.max(4, points.length * 2 - 1);
      const up = new THREE.Vector3(), across = new THREE.Vector3(), tangent = new THREE.Vector3();
      const rows = Array.from({ length: rings }, (_, r) => {
        const t = r / (rings - 1), f = t * (points.length - 1), i = Math.min(points.length - 2, Math.floor(f));
        const radius = THREE.MathUtils.lerp(points[i][3], points[i + 1][3], f - i);
        curve.getTangent(t, tangent);
        across.crossVectors(tangent, Math.abs(tangent.y) > 0.9 ? X : new THREE.Vector3(0, 1, 0)).normalize();
        up.crossVectors(across, tangent).normalize();
        return { c: curve.getPoint(t), side: across.clone(), up: up.clone().negate(), rx: radius, ry: radius };
      });
      this.parts.push(skin(rows, segments, (_p, along) => [tint[0] * (0.75 + along * 0.4), tint[1] * (0.75 + along * 0.4), tint[2] * (0.75 + along * 0.4)]));
    }
  }

  finish(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts)!;
    this.parts.forEach((part) => part.dispose());
    return merged;
  }
}

/** Pale belly, darker back, dark nose: the shading most wild coats share. */
const plain = (belly = 1.12, back = 0.9, points: Rgb = [0.5, 0.46, 0.42]): Coat => (part, _x, _y, _z, along, up) => {
  if (part === 'nose') return DARK;
  if (part === 'tail') return along > 0.75 ? points : [back, back, back];
  if (part === 'ear') return [0.72, 0.68, 0.64];
  const k = up < -0.35 ? belly : up > 0.55 ? back : 1;
  if (part === 'head' && along > 0.8) return [k * 0.8, k * 0.77, k * 0.74];
  return [k, k, k];
};

const cellNoise = (x: number, y: number, z: number, scale: number): number => {
  let near = 9, second = 9;
  const px = x * scale, py = y * scale, pz = z * scale;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const cx = Math.floor(px) + i, cy = Math.floor(py) + j, cz = Math.floor(pz) + k;
    const h = (n: number) => { const s = Math.sin(cx * 127.1 + cy * 311.7 + cz * 74.7 + n) * 43758.5453; return s - Math.floor(s); };
    const d = Math.hypot(cx + h(0) - px, cy + h(1.7) - py, cz + h(4.1) - pz);
    if (d < near) { second = near; near = d; } else if (d < second) second = d;
  }
  return second - near;
};

const equine = (stripes: boolean): Build => ({
  withers: 1.62, croup: 1.6, brisket: 0.94, belly: 1.0, shoulder: 0.27, middle: 0.33, hip: 0.29, frontZ: 0.58, rearZ: -0.6,
  limb: 0.13, limbX: 0.2, hipY: 1.24, head: [1.2, 2.1], skull: 0.125, length: 0.6, muzzle: 0.075, droop: 0.95, neck: [0.31, 0.14], ear: [0.19, 0.045, 0.2, 0],
  tail: stripes ? [[0, 0, 0.035], [0.12, 0.3, 0.025], [0.14, 0.62, 0.05], [0.13, 0.78, 0.01]] : [[0, 0, 0.05], [0.14, 0.2, 0.085], [0.18, 0.62, 0.09], [0.16, 0.98, 0.02]],
  rings: stripes ? 46 : 18,
  coat: (part, x, y, z, along, up) => {
    if (part === 'nose') return DARK;
    if (!stripes) {
      if (part === 'tail' || part === 'mane') return [0.22, 0.18, 0.16];
      return plain(1, 0.94)(part, x, y, z, along, up);
    }
    if (part === 'mane') return Math.sin(along * 34) > 0 ? [0.96, 0.95, 0.92] : DARK;
    if (part === 'tail') return along > 0.55 ? DARK : [0.94, 0.93, 0.9];
    if (part === 'head') return along > 0.78 ? [0.16, 0.14, 0.13] : Math.sin(along * 36 + Math.abs(x) * 26) > 0.1 ? [0.95, 0.94, 0.91] : DARK;
    if (part === 'body' && up < -0.82) return [0.95, 0.94, 0.91];
    const lean = part === 'neck' ? along * 34 : z * 27 - Math.max(0, -z - 0.2) * (y - 1.2) * 34;
    return Math.sin(lean) > 0 ? [0.95, 0.94, 0.91] : [0.1, 0.095, 0.095];
  },
  extras: (add) => add.sweep('mane', [[0.42, 1.7, 0.02, 0.05], [0.62, 1.88, 0.03, 0.12], [0.86, 2.06, 0.03, 0.12], [1.08, 2.26, 0.03, 0.09], [1.2, 2.28, 0.015, 0.02]], 24, 6),
});

const cat = (kind: 'lion' | 'tiger' | 'lynx'): Build => {
  const big = kind !== 'lynx', k = big ? 1 : 0.76;
  return {
    withers: 1.13 * k, croup: 1.1 * k, brisket: 0.62 * k, belly: 0.7 * k, shoulder: 0.23 * k, middle: 0.225 * k, hip: 0.21 * k, frontZ: big ? 0.54 : 0.4, rearZ: big ? -0.58 : -0.42,
    limb: 0.13 * k, limbX: big ? 0.19 : 0.13, hipY: big ? 0.9 : 0.68, head: [big ? 0.98 : 0.74, 1.24 * k], skull: 0.175 * k, length: 0.33 * k, muzzle: 0.105 * k, droop: 0.28, neck: [0.24 * k, 0.17 * k],
    ear: kind === 'lynx' ? [0.13, 0.06, 0.4, 0] : [0.1, 0.075, 0.55, 1],
    tail: kind === 'lynx' ? [[0, 0, 0.05], [0.12, 0.03, 0.045], [0.18, 0.08, 0.01]] : [[0, 0, 0.05], [0.24, 0.2, 0.04], [0.42, 0.52, 0.034], [0.66, 0.66, 0.036], [0.82, 0.58, 0.045], [0.88, 0.55, 0.01]],
    rings: kind === 'tiger' ? 48 : 18,
    coat: (part, x, y, z, along, up) => {
      if (part === 'nose') return [0.34, 0.18, 0.16];
      if (part === 'mane') return along > 0.5 ? [0.42, 0.27, 0.15] : [0.62, 0.42, 0.22];
      if (kind === 'lion') return part === 'tail' && along > 0.82 ? [0.24, 0.15, 0.1] : up < -0.4 ? [1.2, 1.18, 1.14] : [1.05, 1, 0.94];
      if (kind === 'lynx') return part === 'ear' || (part === 'tail' && along > 0.6) ? DARK : up < -0.35 ? [1.15, 1.12, 1.06] : cellNoise(x, y, z, 9) < 0.1 ? [0.62, 0.56, 0.5] : [1, 0.96, 0.9];
      const white = up < -0.5 || (part === 'head' && along > 0.62 && up < 0.1);
      const band = part === 'tail' ? Math.sin(along * 40) : Math.sin(z * 30 + Math.sin(y * 9 + x * 6) * 1.5);
      if (band > 0.52 && !(part === 'head' && along > 0.55)) return [0.09, 0.07, 0.06];
      return white ? [0.97, 0.94, 0.88] : [0.93, 0.5, 0.15];
    },
    extras: kind === 'lion' ? (add) => {
      add.sweep('mane', [[1.1, 1.22, 0.16, 0.18], [1.0, 1.23, 0.27, 0.32], [0.84, 1.18, 0.3, 0.38], [0.62, 1.06, 0.27, 0.36], [0.42, 0.98, 0.16, 0.2]], 14, 16);
    } : undefined,
  };
};

const dog = (kind: 'wolf' | 'fox' | 'raccoon'): Build => {
  const k = kind === 'wolf' ? 1 : kind === 'fox' ? 0.74 : 0.56;
  const stout = kind === 'raccoon' ? 1.35 : 1;
  return {
    withers: 0.92 * k, croup: 0.88 * k * (kind === 'raccoon' ? 1.1 : 1), brisket: 0.45 * k, belly: 0.55 * k, shoulder: 0.15 * k * stout, middle: 0.155 * k * stout, hip: 0.14 * k * stout, frontZ: 0.42 * (kind === 'wolf' ? 1 : kind === 'fox' ? 0.81 : 0.62), rearZ: -0.44 * (kind === 'wolf' ? 1 : kind === 'fox' ? 0.82 : 0.64),
    limb: 0.082 * k * stout, limbX: 0.115 * k * stout, hipY: 0.7 * k, head: [0.76 * k, 1.06 * k], skull: 0.115 * k * stout, length: (kind === 'raccoon' ? 0.3 : 0.4) * k, muzzle: 0.052 * k * stout, droop: 0.2, neck: [0.19 * k, 0.12 * k],
    ear: [0.15 * k, 0.05 * k, 0.24, kind === 'raccoon' ? 1 : 0],
    tail: [[0, 0, 0.045 * k], [0.16 * k, 0.14 * k, 0.085 * k], [0.3 * k, 0.34 * k, 0.1 * k], [0.4 * k, 0.54 * k, 0.075 * k], [0.43 * k, 0.64 * k, 0.01]],
    rings: 16,
    coat: (part, x, y, z, along, up) => {
      if (part === 'nose') return DARK;
      if (kind === 'fox') {
        if (part === 'tail' && along > 0.74) return [0.97, 0.96, 0.94];
        if (part === 'ear') return DARK;
        if (up < -0.35 || (part === 'head' && along > 0.5 && up < 0.05)) return [0.96, 0.93, 0.88];
        return [0.9, 0.42, 0.15];
      }
      if (kind === 'raccoon') {
        if (part === 'tail') return Math.sin(along * 26) > 0 ? [0.22, 0.21, 0.2] : [0.95, 0.92, 0.86];
        if (part === 'head') return along > 0.32 && along < 0.6 && up > -0.25 && Math.abs(x) > 0.018 ? [0.12, 0.11, 0.11] : along > 0.28 ? [1.2, 1.17, 1.1] : [0.95, 0.93, 0.9];
        return plain(1.2, 0.8)(part, x, y, z, along, up);
      }
      if (part === 'tail' && along > 0.8) return [0.35, 0.33, 0.31];
      if (up > 0.45) return [0.66, 0.64, 0.62];
      return up < -0.3 || (part === 'head' && along > 0.5 && up < 0.1) ? [1.28, 1.24, 1.16] : [1, 0.97, 0.92];
    },
    extras: kind === 'wolf' ? (add) => add.sweep('mane', [[0.32, 0.9, 0.1, 0.05], [0.44, 0.84, 0.17, 0.22], [0.58, 0.9, 0.165, 0.21], [0.7, 0.98, 0.1, 0.12]], 8, 12) : undefined,
  };
};

const antlered = (moose: boolean): Build => {
  const k = moose ? 1.4 : 1;
  return {
    withers: 1.32 * k + (moose ? 0.12 : 0), croup: 1.3 * k, brisket: 0.76 * k, belly: 0.86 * k, shoulder: 0.18 * k, middle: 0.2 * k, hip: 0.185 * k, frontZ: moose ? 0.62 : 0.5, rearZ: moose ? -0.64 : -0.52,
    limb: 0.1 * k, limbX: moose ? 0.2 : 0.17, hipY: moose ? 1.4 : 0.98, head: moose ? [1.28, 2.16] : [0.94, 1.86], skull: moose ? 0.14 : 0.1, length: moose ? 0.72 : 0.42, muzzle: moose ? 0.12 : 0.05, droop: moose ? 0.75 : 0.5,
    neck: moose ? [0.32, 0.17] : [0.2, 0.095], ear: [moose ? 0.24 : 0.2, moose ? 0.07 : 0.055, 0.95, 0],
    tail: [[0, 0, 0.04], [0.06, 0.08, 0.05], [0.07, 0.19, 0.01]],
    coat: (part, x, y, z, along, up) => (!moose && part === 'body' && along < 0.1) || (!moose && part === 'tail') ? [1.35, 1.32, 1.25] : plain(1.22, 0.92)(part, x, y, z, along, up),
    extras: (add) => {
      if (moose) {
        add.horn([[0.08, 2.3, 1.26, 0.04], [0.34, 2.36, 1.2, 0.04], [0.56, 2.5, 1.14, 0.06]], [0.7, 0.6, 0.46]);
        for (const side of [-1, 1]) add.blob('horn', side * 0.68, 2.66, 1.08, 0.2, 0.26, 0.045, [0.72, 0.62, 0.48]);
        for (let i = 0; i < 5; i++) add.horn([[0.58 + i * 0.07, 2.74 + Math.sin(i * 0.8) * 0.1, 1.08, 0.03], [0.64 + i * 0.1, 3.0 + Math.sin(i * 0.8) * 0.08 - i * 0.03, 1.12, 0.008]], [0.78, 0.68, 0.54], 5);
        add.sweep('neck', [[1.16, 1.9, 0.03, 0.05], [1.12, 1.76, 0.04, 0.09], [1.12, 1.6, 0.01, 0.02]], 5, 6);
      } else {
        add.horn([[0.05, 1.96, 0.9, 0.024], [0.16, 2.12, 0.78, 0.022], [0.31, 2.36, 0.78, 0.018], [0.27, 2.62, 0.98, 0.007]], [0.66, 0.54, 0.4]);
        add.horn([[0.11, 2.05, 0.82, 0.018], [0.14, 2.16, 1.02, 0.006]], [0.7, 0.58, 0.44], 5);
        add.horn([[0.24, 2.24, 0.77, 0.016], [0.22, 2.46, 0.7, 0.006]], [0.7, 0.58, 0.44], 5);
        add.horn([[0.31, 2.38, 0.79, 0.015], [0.42, 2.58, 0.78, 0.006]], [0.7, 0.58, 0.44], 5);
      }
    },
  };
};

const bearish = (panda: boolean): Build => ({
  withers: panda ? 1.24 : 1.5, croup: panda ? 1.2 : 1.36, brisket: panda ? 0.52 : 0.64, belly: panda ? 0.5 : 0.66, shoulder: panda ? 0.36 : 0.36, middle: panda ? 0.42 : 0.42, hip: panda ? 0.37 : 0.38,
  frontZ: panda ? 0.52 : 0.6, rearZ: panda ? -0.52 : -0.6, limb: panda ? 0.18 : 0.19, limbX: panda ? 0.27 : 0.28, hipY: panda ? 0.84 : 1.0,
  head: panda ? [0.98, 1.24] : [1.16, 1.42], skull: panda ? 0.25 : 0.215, length: panda ? 0.34 : 0.44, muzzle: panda ? 0.12 : 0.105, droop: 0.32, neck: panda ? [0.36, 0.25] : [0.37, 0.22], ear: [0.12, 0.09, 0.55, 1],
  tail: [[0, 0, 0.06], [0.07, 0.05, 0.06], [0.1, 0.1, 0.01]], rings: 20,
  coat: (part, x, _y, _z, along, up) => {
    if (part === 'nose') return DARK;
    if (!panda) return part === 'head' && along > 0.55 ? [1.35, 1.28, 1.18] : [1, 0.98, 0.95];
    const black = part === 'ear' || part === 'limb' || (part === 'body' && along > 0.62 && along < 0.86) || (part === 'head' && along > 0.3 && along < 0.56 && up > -0.1 && up < 0.72 && Math.abs(x) > 0.07);
    return black ? [0.08, 0.08, 0.085] : [0.96, 0.95, 0.93];
  },
});

const BUILDS: Record<string, Build> = {
  zebra: equine(true),
  horse: equine(false),
  lion: cat('lion'),
  tiger: cat('tiger'),
  lynx: cat('lynx'),
  wolf: dog('wolf'),
  fox: dog('fox'),
  raccoon: dog('raccoon'),
  deer: antlered(false),
  moose: antlered(true),
  bear: bearish(false),
  panda: bearish(true),
  elephant: {
    withers: 2.92, croup: 2.78, brisket: 1.3, belly: 1.16, shoulder: 0.76, middle: 0.92, hip: 0.8, frontZ: 0.88, rearZ: -0.92, limb: 0.33, limbX: 0.5, hipY: 1.64,
    head: [1.55, 2.72], skull: 0.48, length: 0.5, muzzle: 0.3, droop: 0.75, neck: [0.74, 0.5], ear: [0, 0, 0, 0],
    tail: [[0, 0, 0.07], [0.12, 0.4, 0.045], [0.12, 0.95, 0.035], [0.12, 1.12, 0.05], [0.12, 1.26, 0.01]], rings: 20,
    coat: (part, x, y, z, _along, up) => { const k = (up < -0.4 ? 0.86 : 1) * (0.9 + cellNoise(x, y, z, 5) * 0.22); return part === 'nose' ? [0.5, 0.48, 0.47] : [k, k * 0.985, k * 0.97]; },
    extras: (add) => {
      add.sweep('neck', [[1.86, 2.5, 0.28, 0.24], [2.12, 2.16, 0.21, 0.2], [2.2, 1.7, 0.165, 0.16], [2.16, 1.15, 0.13, 0.125], [2.14, 0.68, 0.1, 0.095], [2.28, 0.44, 0.08, 0.075], [2.42, 0.44, 0.06, 0.055]], 22, 12);
      for (const side of [-1, 1]) {
        add.blob('ear', side * 0.74, 2.62, 1.34, 0.3, 0.62, 0.075, undefined, 14);
        add.blob('ear', side * 0.9, 2.36, 1.26, 0.2, 0.46, 0.06, undefined, 12);
      }
      add.horn([[0.24, 2.16, 1.92, 0.085], [0.32, 1.76, 2.24, 0.075], [0.34, 1.6, 2.62, 0.055], [0.3, 1.7, 2.95, 0.012]], [1.02, 0.98, 0.86], 9);
    },
  },
  rhino: {
    withers: 1.98, croup: 1.86, brisket: 0.74, belly: 0.66, shoulder: 0.54, middle: 0.66, hip: 0.56, frontZ: 0.78, rearZ: -0.82, limb: 0.25, limbX: 0.36, hipY: 1.14,
    head: [1.4, 1.5], skull: 0.28, length: 0.78, muzzle: 0.17, droop: 0.5, neck: [0.54, 0.32], ear: [0.24, 0.07, 0.35, 0],
    tail: [[0, 0, 0.05], [0.08, 0.3, 0.035], [0.08, 0.62, 0.045], [0.08, 0.72, 0.01]], rings: 20,
    coat: (part, x, y, z, _a, up) => { const fold = part === 'body' && Math.abs(Math.sin((z + 0.05) * 3.6)) < 0.07 ? 0.66 : 1; const k = fold * (up < -0.4 ? 0.86 : 1) * (0.9 + cellNoise(x, y, z, 6) * 0.2); return part === 'nose' ? [0.4, 0.38, 0.37] : [k, k * 0.98, k * 0.96]; },
    extras: (add) => {
      add.sweep('horn', [[2.0, 1.3, 0.11, 0.13], [2.1, 1.56, 0.08, 0.09], [2.12, 1.82, 0.045, 0.05], [2.06, 2.06, 0.005, 0.005]], 10, 9);
      add.sweep('horn', [[1.76, 1.46, 0.09, 0.1], [1.8, 1.62, 0.055, 0.06], [1.79, 1.78, 0.005, 0.005]], 7, 8);
    },
  },
  giraffe: {
    withers: 2.92, croup: 2.44, brisket: 1.62, belly: 1.68, shoulder: 0.3, middle: 0.35, hip: 0.29, frontZ: 0.56, rearZ: -0.64, limb: 0.14, limbX: 0.22, hipY: 1.88,
    head: [1.3, 4.72], skull: 0.125, length: 0.56, muzzle: 0.07, droop: 0.55, neck: [0.36, 0.13], ear: [0.22, 0.055, 1.1, 0],
    tail: [[0, 0, 0.04], [0.1, 0.45, 0.025], [0.1, 0.9, 0.025], [0.1, 1.05, 0.06], [0.1, 1.25, 0.01]], rings: 40,
    coat: (part, x, y, z, along, up) => {
      if (part === 'nose') return [0.3, 0.24, 0.2];
      if (part === 'mane' || (part === 'tail' && along > 0.7)) return [0.34, 0.2, 0.12];
      if (part === 'head' || part === 'tail' || part === 'ear' || up < -0.8) return [1, 0.88, 0.66];
      return cellNoise(x, y, z, part === 'neck' ? 5.2 : 4.2) > 0.13 ? [0.6, 0.35, 0.16] : [1.02, 0.9, 0.66];
    },
    extras: (add) => {
      add.horn([[0.055, 4.84, 1.26, 0.028], [0.07, 5.0, 1.2, 0.024], [0.07, 5.05, 1.19, 0.034]], [0.36, 0.24, 0.16]);
      add.sweep('mane', [[0.5, 2.98, 0.02, 0.05], [0.72, 3.6, 0.025, 0.08], [0.96, 4.24, 0.025, 0.07], [1.16, 4.82, 0.01, 0.02]], 16, 5);
    },
  },
  camel: {
    withers: 1.9, croup: 1.82, brisket: 1.06, belly: 1.16, shoulder: 0.28, middle: 0.36, hip: 0.27, frontZ: 0.6, rearZ: -0.62, limb: 0.14, limbX: 0.18, hipY: 1.34,
    head: [1.52, 2.46], skull: 0.125, length: 0.5, muzzle: 0.085, droop: 0.12, neck: [0.27, 0.115], ear: [0.09, 0.04, 0.5, 1],
    tail: [[0, 0, 0.04], [0.09, 0.3, 0.025], [0.09, 0.56, 0.045], [0.09, 0.68, 0.01]], rings: 20,
    coat: (part, x, y, z, along, up) => part === 'mane' ? [0.92, 0.88, 0.84] : plain(1.05, 0.92, [0.42, 0.33, 0.26])(part, x, y, z, along, up),
    extras: (add) => {
      add.sweep('mane', [[-0.62, 1.74, 0.1, 0.06], [-0.32, 1.84, 0.27, 0.22], [0, 2.0, 0.23, 0.36], [0.3, 1.86, 0.25, 0.22], [0.56, 1.76, 0.1, 0.06]], 14, 12);
      add.sweep('neck', [[0.62, 1.6, 0.19, 0.25], [1.0, 1.42, 0.155, 0.2], [1.3, 1.66, 0.12, 0.15], [1.42, 2.1, 0.1, 0.12], [1.54, 2.44, 0.1, 0.12]], 18, 12);
    },
  },
  cow: {
    withers: 1.56, croup: 1.55, brisket: 0.74, belly: 0.72, shoulder: 0.34, middle: 0.44, hip: 0.38, frontZ: 0.64, rearZ: -0.64, limb: 0.14, limbX: 0.25, hipY: 1.1,
    head: [1.2, 1.6], skull: 0.17, length: 0.52, muzzle: 0.115, droop: 0.75, neck: [0.33, 0.18], ear: [0.21, 0.06, 1.25, 0],
    tail: [[0, 0, 0.045], [0.1, 0.35, 0.028], [0.1, 0.75, 0.024], [0.1, 0.88, 0.06], [0.1, 1.02, 0.01]], rings: 26,
    coat: (part, x, y, z, along, up) => {
      if (part === 'nose') return [0.7, 0.5, 0.46];
      if (part === 'tail') return along > 0.75 ? DARK : [0.95, 0.93, 0.9];
      if (part === 'head') return Math.abs(x) < 0.05 || along > 0.75 ? [0.96, 0.94, 0.9] : [0.16, 0.14, 0.13];
      const patch = Math.sin(x * 5.1 + z * 3.7 + 0.6) + Math.cos(y * 5.3 - z * 4.3 + x * 2) + Math.sin(z * 7.1) * 0.35;
      return patch > 0.35 && up > -0.75 ? [0.15, 0.13, 0.125] : [0.96, 0.94, 0.9];
    },
    extras: (add) => {
      add.horn([[0.11, 1.74, 1.16, 0.035], [0.22, 1.78, 1.17, 0.028], [0.27, 1.9, 1.2, 0.006]], [0.85, 0.79, 0.66]);
      add.blob('body', 0, 0.7, -0.42, 0.18, 0.14, 0.2, [0.92, 0.68, 0.62]);
    },
  },
  bison: {
    withers: 1.98, croup: 1.55, brisket: 0.72, belly: 0.74, shoulder: 0.42, middle: 0.43, hip: 0.34, frontZ: 0.64, rearZ: -0.64, limb: 0.17, limbX: 0.27, hipY: 1.16,
    head: [1.14, 1.42], skull: 0.24, length: 0.52, muzzle: 0.13, droop: 0.95, neck: [0.5, 0.3], ear: [0.12, 0.06, 1.2, 0],
    tail: [[0, 0, 0.04], [0.08, 0.3, 0.025], [0.08, 0.56, 0.05], [0.08, 0.68, 0.01]], rings: 20,
    coat: (part, _x, _y, _z, along, up) => part === 'nose' ? DARK : part === 'mane' || part === 'head' ? [0.52, 0.44, 0.38] : part === 'body' && along > 0.55 ? [0.78, 0.68, 0.58] : up < -0.4 ? [0.9, 0.82, 0.74] : [1.18, 1.06, 0.94],
    extras: (add) => {
      add.sweep('mane', [[0.36, 1.62, 0.2, 0.2], [0.62, 1.5, 0.43, 0.5], [0.88, 1.38, 0.42, 0.5], [1.12, 1.34, 0.28, 0.32], [1.24, 1.32, 0.12, 0.16]], 12, 14);
      add.sweep('mane', [[1.24, 1.12, 0.1, 0.1], [1.3, 0.94, 0.09, 0.1], [1.32, 0.76, 0.01, 0.02]], 6, 8);
      add.horn([[0.2, 1.56, 1.1, 0.055], [0.36, 1.6, 1.12, 0.045], [0.38, 1.8, 1.14, 0.008]], [0.2, 0.18, 0.16]);
    },
  },
  boar: {
    withers: 1.04, croup: 0.94, brisket: 0.46, belly: 0.46, shoulder: 0.2, middle: 0.225, hip: 0.19, frontZ: 0.4, rearZ: -0.42, limb: 0.1, limbX: 0.15, hipY: 0.76,
    head: [0.72, 0.84], skull: 0.15, length: 0.48, muzzle: 0.06, droop: 0.45, neck: [0.25, 0.18], ear: [0.13, 0.05, 0.4, 0],
    tail: [[0, 0, 0.02], [0.06, 0.14, 0.014], [0.05, 0.28, 0.024], [0.05, 0.33, 0.005]],
    coat: (part, x, y, z, along, up) => part === 'mane' ? [0.5, 0.44, 0.4] : plain(1.1, 0.74)(part, x, y, z, along, up),
    extras: (add) => {
      add.sweep('mane', [[-0.3, 0.92, 0.02, 0.03], [0.1, 0.98, 0.035, 0.07], [0.42, 1.0, 0.035, 0.08], [0.68, 0.92, 0.015, 0.03]], 12, 5);
      add.horn([[0.055, 0.6, 1.06, 0.016], [0.085, 0.64, 1.1, 0.013], [0.08, 0.72, 1.1, 0.003]], [1, 0.96, 0.86]);
    },
  },
  'bighorn-sheep': {
    withers: 1.16, croup: 1.14, brisket: 0.62, belly: 0.66, shoulder: 0.2, middle: 0.24, hip: 0.21, frontZ: 0.44, rearZ: -0.45, limb: 0.095, limbX: 0.155, hipY: 0.84,
    head: [0.84, 1.42], skull: 0.115, length: 0.34, muzzle: 0.058, droop: 0.6, neck: [0.22, 0.135], ear: [0.12, 0.04, 1.2, 0],
    tail: [[0, 0, 0.03], [0.05, 0.06, 0.03], [0.06, 0.12, 0.01]],
    coat: (part, x, y, z, along, up) => part === 'body' && along < 0.12 ? [1.4, 1.36, 1.28] : plain(1.25, 0.9)(part, x, y, z, along, up),
    extras: (add) => add.horn([[0.06, 1.54, 0.82, 0.055], [0.16, 1.62, 0.66, 0.058], [0.24, 1.46, 0.54, 0.052], [0.27, 1.26, 0.66, 0.04], [0.29, 1.24, 0.86, 0.026], [0.32, 1.34, 0.94, 0.006]], [0.72, 0.62, 0.48], 8),
  },
  gorilla: {
    withers: 1.36, croup: 1.02, brisket: 0.62, belly: 0.5, shoulder: 0.36, middle: 0.34, hip: 0.27, frontZ: 0.4, rearZ: -0.34, limb: 0.18, limbX: 0.32, hipY: 0.95,
    head: [0.64, 1.42], skull: 0.17, length: 0.24, muzzle: 0.1, droop: 0.62, neck: [0.3, 0.19], ear: [0.05, 0.035, 1.3, 1],
    tail: [[0, 0, 0.05], [0.01, 0.05, 0.04], [0.01, 0.08, 0.01]], rings: 20,
    coat: (part, _x, _y, _z, along, up) => part === 'nose' || (part === 'head' && along > 0.42) ? [0.55, 0.53, 0.52] : part === 'body' && along < 0.6 && up > 0.1 ? [1.9, 1.9, 1.95] : [1, 1, 1],
    extras: (add) => { add.sweep('mane', [[0.42, 1.52, 0.05, 0.05], [0.52, 1.6, 0.1, 0.1], [0.62, 1.58, 0.11, 0.09], [0.72, 1.5, 0.06, 0.04]], 8, 10); },
  },
  otter: {
    withers: 0.52, croup: 0.54, brisket: 0.2, belly: 0.22, shoulder: 0.13, middle: 0.155, hip: 0.14, frontZ: 0.32, rearZ: -0.34, limb: 0.07, limbX: 0.1, hipY: 0.33,
    head: [0.56, 0.58], skull: 0.105, length: 0.19, muzzle: 0.065, droop: 0.18, neck: [0.15, 0.1], ear: [0.035, 0.03, 0.9, 1],
    tail: [[0, 0, 0.08], [0.18, 0.12, 0.06], [0.42, 0.28, 0.035], [0.62, 0.34, 0.006]],
    coat: plain(1.35, 0.88, [0.7, 0.68, 0.66]),
  },
  squirrel: {
    withers: 0.35, croup: 0.38, brisket: 0.13, belly: 0.13, shoulder: 0.075, middle: 0.095, hip: 0.1, frontZ: 0.18, rearZ: -0.2, limb: 0.045, limbX: 0.06, hipY: 0.27,
    head: [0.3, 0.44], skull: 0.062, length: 0.115, muzzle: 0.03, droop: 0.35, neck: [0.075, 0.052], ear: [0.055, 0.022, 0.2, 0],
    tail: [[0, 0, 0.03], [0.1, -0.12, 0.07], [0.1, -0.32, 0.085], [0.0, -0.46, 0.07], [-0.07, -0.42, 0.01]],
    coat: (part, x, y, z, along, up) => part === 'tail' ? [1.1, 1.05, 1] : plain(1.4, 0.9)(part, x, y, z, along, up),
  },
  rabbit: {
    withers: 0.42, croup: 0.5, brisket: 0.14, belly: 0.14, shoulder: 0.1, middle: 0.135, hip: 0.14, frontZ: 0.24, rearZ: -0.25, limb: 0.06, limbX: 0.08, hipY: 0.36,
    head: [0.4, 0.54], skull: 0.082, length: 0.16, muzzle: 0.042, droop: 0.4, neck: [0.1, 0.075], ear: [0.24, 0.032, 0.12, 0],
    tail: [[0, 0, 0.03], [0.04, -0.01, 0.045], [0.08, -0.01, 0.01]],
    coat: (part, x, y, z, along, up) => part === 'tail' ? [1.4, 1.4, 1.38] : plain(1.25, 0.85)(part, x, y, z, along, up),
  },
};

const eyes = (add: Sculptor, x: number, y: number, z: number, r: number): void => {
  for (const side of [-1, 1]) {
    add.blob('eye', side * x, y, z, r, r, r, [0.12, 0.1, 0.09], 8);
    add.blob('eye', side * (x + r * 0.6), y + r * 0.4, z + r * 0.45, r * 0.28, r * 0.28, r * 0.28, [1.6, 1.6, 1.6], 5);
  }
};

/** Animals that do not stand on four hoofed or pawed legs. Their legs are part of the sculpture. */
const SPECIAL: Record<string, { coat: Coat; sculpt: (add: Sculptor) => void }> = {
  kangaroo: {
    coat: (part, x, y, z, along, up) => (part === 'ear' ? [0.8, 0.72, 0.68] : part === 'body' && up < -0.4 ? [1.3, 1.26, 1.18] : plain(1.25, 0.94)(part, x, y, z, along, up)),
    sculpt: (add) => {
      add.sweep('body', [[-0.34, 0.68, 0.03, 0.04], [-0.24, 0.74, 0.2, 0.24], [0, 0.88, 0.235, 0.27], [0.16, 1.12, 0.17, 0.2], [0.25, 1.34, 0.12, 0.13], [0.31, 1.5, 0.07, 0.075]], 16, 18);
      add.sweep('neck', [[0.24, 1.32, 0.1, 0.1], [0.31, 1.48, 0.07, 0.075], [0.35, 1.6, 0.065, 0.07]], 6, 12);
      add.sweep('head', [[0.25, 1.64, 0.02, 0.02], [0.3, 1.64, 0.075, 0.08], [0.38, 1.63, 0.08, 0.082], [0.5, 1.58, 0.052, 0.055], [0.6, 1.54, 0.036, 0.036], [0.63, 1.53, 0.005, 0.005]], 12, 12);
      add.blob('nose', 0, 1.555, 0.62, 0.022, 0.016, 0.014, DARK, 7);
      eyes(add, 0.068, 1.66, 0.42, 0.016);
      for (const side of [-1, 1]) {
        add.sweep('ear', [[0.3, 1.68, 0.02, 0.012], [0.28, 1.8, 0.04, 0.016], [0.25, 1.95, 0.004, 0.004]], 7, 8, side * 0.06);
        add.sweep('limb', [[0.24, 1.26, 0.045, 0.05], [0.34, 1.1, 0.035, 0.036], [0.46, 1.04, 0.025, 0.026], [0.52, 1.0, 0.026, 0.02], [0.55, 0.97, 0.004, 0.004]], 9, 8, side * 0.15);
        add.sweep('limb', [[-0.14, 0.84, 0.05, 0.08], [-0.04, 0.68, 0.115, 0.2], [0.12, 0.5, 0.09, 0.13], [0.16, 0.4, 0.06, 0.07]], 9, 12, side * 0.2);
        add.sweep('limb', [[0.18, 0.44, 0.055, 0.06], [0, 0.26, 0.04, 0.046], [-0.16, 0.1, 0.032, 0.036], [-0.18, 0.05, 0.035, 0.035]], 9, 10, side * 0.2);
        add.sweep('limb', [[-0.2, 0.05, 0.02, 0.02], [-0.12, 0.045, 0.045, 0.04], [0.12, 0.04, 0.05, 0.034], [0.3, 0.02, 0.012, 0.014]], 8, 9, side * 0.2);
      }
      add.sweep('tail', [[-1.2, 0.03, 0.008, 0.008], [-0.95, 0.05, 0.035, 0.035], [-0.62, 0.22, 0.065, 0.065], [-0.36, 0.52, 0.1, 0.1], [-0.2, 0.72, 0.13, 0.13]], 14, 10);
    },
  },
  meerkat: {
    coat: (part, x, y, z, along, up) => (part === 'ear' || part === 'eye' ? DARK : part === 'body' && up < -0.3 ? [1.35, 1.32, 1.25] : part === 'body' && up > 0.5 && Math.sin(y * 90) > 0.4 ? [0.6, 0.52, 0.44] : plain(1.2, 0.95, [0.3, 0.24, 0.2])(part, x, y, z, along, up)),
    sculpt: (add) => {
      add.sweep('body', [[-0.05, 0.06, 0.04, 0.045], [-0.03, 0.14, 0.085, 0.085], [0, 0.28, 0.075, 0.075], [0.01, 0.4, 0.062, 0.06], [0.01, 0.48, 0.044, 0.044], [0.02, 0.53, 0.036, 0.036]], 20, 14);
      add.sweep('head', [[-0.05, 0.57, 0.01, 0.01], [-0.02, 0.575, 0.045, 0.045], [0.03, 0.575, 0.05, 0.046], [0.08, 0.56, 0.026, 0.026], [0.125, 0.548, 0.004, 0.004]], 11, 12);
      add.blob('nose', 0, 0.556, 0.118, 0.011, 0.009, 0.008, DARK, 6);
      for (const side of [-1, 1]) {
        add.blob('eye', side * 0.034, 0.585, 0.05, 0.016, 0.018, 0.013, DARK, 8);
        add.blob('ear', side * 0.05, 0.585, -0.01, 0.01, 0.016, 0.013, DARK, 7);
        add.sweep('limb', [[0.02, 0.42, 0.02, 0.022], [0.055, 0.33, 0.016, 0.017], [0.075, 0.25, 0.013, 0.013], [0.085, 0.23, 0.004, 0.004]], 7, 7, side * 0.05);
        add.sweep('limb', [[-0.03, 0.16, 0.03, 0.045], [0, 0.07, 0.026, 0.032], [0.02, 0.02, 0.02, 0.018], [0.09, 0.012, 0.016, 0.01]], 8, 8, side * 0.055);
      }
      add.sweep('tail', [[-0.05, 0.09, 0.022, 0.022], [-0.16, 0.03, 0.016, 0.016], [-0.36, 0.015, 0.012, 0.012], [-0.42, 0.015, 0.003, 0.003]], 9, 7);
    },
  },
  crocodile: {
    coat: (part, x, y, z, along, up) => (part === 'horn' ? [1.6, 1.55, 1.4] : up < -0.35 ? [1.35, 1.32, 1.1] : cellNoise(x, y, z, 13) < 0.16 ? [0.62, 0.62, 0.58] : part === 'tail' && Math.sin(along * 40) > 0.5 ? [0.72, 0.72, 0.68] : [1, 1, 1]),
    sculpt: (add) => {
      add.sweep('body', [[-0.86, 0.26, 0.17, 0.13], [-0.55, 0.28, 0.27, 0.17], [0, 0.28, 0.34, 0.19], [0.5, 0.28, 0.27, 0.17], [0.86, 0.29, 0.19, 0.14], [1.06, 0.3, 0.19, 0.13]], 28, 20);
      add.sweep('tail', [[-2.5, 0.1, 0.008, 0.02], [-2.05, 0.13, 0.03, 0.09], [-1.5, 0.19, 0.075, 0.13], [-1.05, 0.24, 0.14, 0.14], [-0.8, 0.26, 0.18, 0.14]], 24, 12);
      add.sweep('head', [[0.96, 0.3, 0.17, 0.12], [1.2, 0.35, 0.185, 0.09], [1.42, 0.34, 0.13, 0.055], [1.74, 0.33, 0.085, 0.042], [1.9, 0.335, 0.085, 0.045], [1.97, 0.33, 0.01, 0.01]], 18, 14);
      add.sweep('head', [[1.0, 0.24, 0.15, 0.07], [1.3, 0.255, 0.13, 0.04], [1.72, 0.268, 0.07, 0.028], [1.93, 0.275, 0.01, 0.01]], 10, 12);
      eyes(add, 0.09, 0.46, 1.24, 0.034);
      for (const side of [-1, 1]) {
        add.blob('head', side * 0.09, 0.43, 1.2, 0.05, 0.045, 0.07, undefined, 9);
        for (let i = 0; i < 9; i++) add.sweep('horn', [[1.4 + i * 0.058, 0.31, 0.01, 0.01], [1.402 + i * 0.058, 0.262, 0.002, 0.002]], 2, 5, side * (0.128 - i * 0.0055));
        for (const [z, forward] of [[0.56, 0.12], [-0.6, 0.06]] as const) {
          add.blob('limb', side * 0.31, 0.24, z, 0.13, 0.085, 0.1, undefined, 10);
          add.sweep('limb', [[z, 0.24, 0.055, 0.06], [z + forward * 0.4, 0.12, 0.048, 0.05], [z + forward * 0.5, 0.05, 0.05, 0.04], [z + forward * 1.9, 0.02, 0.055, 0.014]], 8, 9, side * 0.42);
        }
        for (let i = 0; i < 17; i++) { // keeled scutes along the back and tail
          const z = 0.8 - i * 0.18, spine = z > -0.86 ? 0.44 : THREE.MathUtils.lerp(0.39, 0.16, (-0.86 - z) / 1.4);
          add.sweep('limb', [[z - 0.07, spine - 0.02, 0.012, 0.012], [z, spine + 0.035, 0.016, 0.02], [z + 0.05, spine - 0.02, 0.004, 0.004]], 4, 5, side * (z > -1.1 ? 0.075 : 0.02));
        }
      }
    },
  },
  penguin: {
    coat: (part, x, y, _z, _along, up) => {
      if (part === 'horn') return [0.98, 0.6, 0.2];
      if (part === 'limb') return [0.14, 0.15, 0.18];
      const front = up < -0.12;
      if (part === 'head') return Math.abs(x) > 0.055 && front && y < 0.9 ? [1, 0.82, 0.3] : [0.12, 0.12, 0.14];
      return front ? (y > 0.72 ? [1, 0.92, 0.62] : [1, 1, 0.99]) : [0.17, 0.18, 0.22];
    },
    sculpt: (add) => {
      add.sweep('body', [[-0.05, 0.04, 0.1, 0.1], [-0.02, 0.12, 0.2, 0.19], [0.02, 0.34, 0.235, 0.215], [0.02, 0.56, 0.2, 0.185], [0.01, 0.72, 0.135, 0.13], [0.01, 0.8, 0.105, 0.105]], 22, 22);
      add.sweep('head', [[0.01, 0.76, 0.105, 0.1], [0.02, 0.86, 0.1, 0.1], [0.03, 0.95, 0.085, 0.088], [0.03, 1.0, 0.04, 0.04], [0.03, 1.012, 0.004, 0.004]], 14, 16);
      add.sweep('eye', [[0.1, 0.9, 0.028, 0.028], [0.2, 0.89, 0.016, 0.018], [0.28, 0.875, 0.003, 0.004]], 7, 8);
      eyes(add, 0.078, 0.92, 0.075, 0.013);
      for (const side of [-1, 1]) {
        add.sweep('limb', [[0.03, 0.7, 0.016, 0.03], [0.0, 0.56, 0.022, 0.065], [-0.03, 0.38, 0.016, 0.055], [-0.05, 0.26, 0.004, 0.012]], 10, 10, side * 0.225);
        add.sweep('horn', [[-0.06, 0.03, 0.03, 0.02], [0.05, 0.025, 0.05, 0.022], [0.15, 0.012, 0.06, 0.012], [0.18, 0.008, 0.02, 0.006]], 7, 9, side * 0.09);
      }
      add.sweep('limb', [[-0.3, 0.02, 0.05, 0.008], [-0.2, 0.06, 0.07, 0.02], [-0.1, 0.12, 0.05, 0.04]], 6, 9);
    },
  },
  flamingo: {
    coat: (part, _x, _y, _z, along, up) => (part === 'nose' ? (along > 0.55 ? DARK : [1, 0.92, 0.88]) : part === 'limb' ? [0.95, 0.5, 0.52] : part === 'mane' ? (along < 0.3 ? [0.3, 0.12, 0.14] : [0.98, 0.42, 0.45]) : [1, up > 0.2 ? 0.62 : 0.7, up > 0.2 ? 0.64 : 0.72]),
    sculpt: (add) => {
      add.sweep('body', [[-0.42, 0.9, 0.012, 0.02], [-0.28, 0.95, 0.09, 0.08], [-0.08, 0.99, 0.145, 0.15], [0.12, 1.0, 0.125, 0.135], [0.24, 1.03, 0.07, 0.075], [0.3, 1.07, 0.03, 0.03]], 18, 18);
      for (const side of [-1, 1]) add.sweep('mane', [[-0.46, 0.9, 0.01, 0.02], [-0.26, 0.97, 0.03, 0.08], [0, 1.02, 0.035, 0.11], [0.16, 1.03, 0.012, 0.05]], 11, 10, side * 0.115);
      add.sweep('neck', [[0.2, 1.02, 0.06, 0.065], [0.33, 1.08, 0.036, 0.038], [0.38, 1.2, 0.028, 0.03], [0.29, 1.33, 0.026, 0.027], [0.24, 1.46, 0.025, 0.026], [0.3, 1.58, 0.026, 0.027], [0.38, 1.6, 0.03, 0.03]], 26, 10);
      add.sweep('head', [[0.32, 1.6, 0.02, 0.02], [0.37, 1.61, 0.042, 0.045], [0.43, 1.6, 0.036, 0.04], [0.48, 1.575, 0.02, 0.026]], 9, 10);
      add.sweep('nose', [[0.46, 1.585, 0.02, 0.026], [0.52, 1.56, 0.018, 0.024], [0.55, 1.51, 0.014, 0.018], [0.55, 1.47, 0.003, 0.004]], 9, 9);
      eyes(add, 0.034, 1.62, 0.41, 0.009);
      // Standing on one leg with the other tucked, as they rest.
      add.sweep('limb', [[0.0, 0.9, 0.035, 0.04], [0.01, 0.76, 0.016, 0.017], [0.0, 0.5, 0.012, 0.012], [-0.005, 0.46, 0.02, 0.02], [0, 0.42, 0.012, 0.012], [0.02, 0.03, 0.012, 0.012]], 16, 8, 0.03);
      add.sweep('limb', [[-0.03, 0.016, 0.01, 0.008], [0.03, 0.02, 0.026, 0.012], [0.12, 0.008, 0.045, 0.005]], 6, 8, 0.03);
      add.sweep('limb', [[0.02, 0.9, 0.035, 0.04], [0.1, 0.74, 0.016, 0.017], [0.16, 0.62, 0.018, 0.018], [0.02, 0.72, 0.011, 0.011], [-0.16, 0.84, 0.011, 0.011]], 14, 8, -0.06);
    },
  },
  seal: {
    coat: (part, x, y, z, _along, up) => (part === 'nose' ? DARK : up < -0.4 ? [1.35, 1.32, 1.28] : cellNoise(x, y, z, 7) < 0.14 ? [0.62, 0.62, 0.62] : [1, 1, 1]),
    sculpt: (add) => {
      add.sweep('body', [[-0.98, 0.1, 0.07, 0.05], [-0.72, 0.15, 0.16, 0.13], [-0.25, 0.25, 0.29, 0.25], [0.2, 0.31, 0.29, 0.28], [0.52, 0.42, 0.2, 0.2], [0.7, 0.55, 0.15, 0.15], [0.76, 0.62, 0.12, 0.12]], 28, 20);
      add.sweep('head', [[0.62, 0.62, 0.09, 0.1], [0.72, 0.67, 0.135, 0.135], [0.84, 0.66, 0.12, 0.115], [0.95, 0.62, 0.075, 0.07], [1.0, 0.61, 0.05, 0.045], [1.02, 0.61, 0.005, 0.005]], 14, 16);
      add.blob('nose', 0, 0.64, 1.0, 0.026, 0.018, 0.016, DARK, 8);
      eyes(add, 0.092, 0.7, 0.89, 0.026);
      for (const side of [-1, 1]) {
        add.sweep('limb', [[0.34, 0.26, 0.05, 0.07], [0.24, 0.1, 0.06, 0.035], [0.06, 0.03, 0.09, 0.018], [-0.04, 0.02, 0.03, 0.008]], 10, 10, side * 0.27);
        add.sweep('limb', [[-1.32, 0.07, 0.05, 0.012], [-1.16, 0.08, 0.09, 0.02], [-0.94, 0.1, 0.045, 0.04]], 8, 9, side * 0.09);
      }
    },
  },
};

/** Whole animal, without its legs where the rig swings them separately. */
export function buildAnimalBody(species: string): THREE.BufferGeometry {
  const special = SPECIAL[species];
  if (special) {
    const add = new Sculptor(special.coat);
    special.sculpt(add);
    return add.finish();
  }
  const b = BUILDS[species] ?? BUILDS.deer;
  const add = new Sculptor(b.coat);
  const span = b.frontZ - b.rearZ, segments = 20;
  const ring = (z: number, top: number, bottom: number, width: number): Station => [z, (top + bottom) / 2, width, (top - bottom) / 2];
  const middleZ = (b.frontZ + b.rearZ) / 2, back = (b.withers + b.croup) / 2 - (b.withers - b.brisket) * 0.04;
  const depth = b.croup - b.belly;
  add.sweep('body', [
    ring(b.rearZ - span * 0.27, b.croup - depth * 0.22, b.croup - depth * 0.34, 0.02),
    ring(b.rearZ - span * 0.21, b.croup - depth * 0.08, b.croup - depth * 0.62, b.hip * 0.66),
    ring(b.rearZ - span * 0.02, b.croup, b.belly + depth * 0.12, b.hip),
    ring(b.rearZ + span * 0.24, b.croup - depth * 0.02, b.belly + depth * 0.03, b.middle * 0.96),
    ring(middleZ + span * 0.04, back, b.belly - depth * 0.02, b.middle),
    ring(b.frontZ - span * 0.16, b.withers - depth * 0.01, b.brisket, b.middle * 0.93),
    ring(b.frontZ + span * 0.04, b.withers - depth * 0.03, b.brisket + depth * 0.03, b.shoulder),
    ring(b.frontZ + span * 0.17, b.withers - depth * 0.18, b.brisket + depth * 0.18, b.shoulder * 0.76),
    ring(b.frontZ + span * 0.24, b.withers - depth * 0.42, b.brisket + depth * 0.42, 0.02),
  ], b.rings ?? 18, segments);

  // Shoulder and haunch muscle carry the body into the legs and hide the joints as they swing.
  const muscle = (z: number, spine: number, width: number, girth: number) => {
    const top = spine - (spine - b.belly) * 0.13, bottom = b.hipY - b.limb * 1.5;
    const rx = Math.min(b.limb * 1.1, width * 0.62), rz = b.limb * girth;
    for (const side of [-1, 1]) add.blob('limb', side * (width * 1.02 - rx), (top + bottom) / 2, z, rx, (top - bottom) / 2, rz, undefined, 14);
  };
  muscle(b.frontZ, b.withers, Math.max(b.shoulder * 1.03, b.limbX + b.limb * 0.72), 1.5);
  muscle(b.rearZ + b.limb * 0.1, b.croup, Math.max(b.hip * 1.03, b.limbX + b.limb * 0.76), 1.95);

  const [headZ, headY] = b.head;
  if (species !== 'camel') {
    const neckZ = b.frontZ + span * 0.02, neckY = b.withers - (b.withers - b.brisket) * 0.36;
    add.sweep('neck', [
      [neckZ - span * 0.08, neckY - b.neck[0] * 0.1, b.neck[0] * 0.66, b.neck[0] * 0.9],
      [THREE.MathUtils.lerp(neckZ, headZ, 0.34), THREE.MathUtils.lerp(neckY, headY, 0.3), THREE.MathUtils.lerp(b.neck[0], b.neck[1], 0.45) * 0.78, THREE.MathUtils.lerp(b.neck[0], b.neck[1], 0.42)],
      [THREE.MathUtils.lerp(neckZ, headZ, 0.7), THREE.MathUtils.lerp(neckY, headY, 0.7), b.neck[1] * 0.92, b.neck[1] * 1.1],
      [headZ, headY, b.neck[1] * 0.86, b.neck[1] * 0.94],
    ], species === 'zebra' || species === 'giraffe' ? 34 : 10, 14);
  }

  const cos = Math.cos(b.droop), sin = Math.sin(b.droop);
  const on = (along: number, up: number): [number, number] => [headZ + along * cos + up * sin, headY - along * sin + up * cos];
  const face = (along: number, up: number, rx: number, ry: number): Station => [...on(along * b.length, up), rx, ry];
  const s = b.skull, m = b.muzzle;
  add.sweep('head', [
    face(-s / b.length, 0, s * 0.2, s * 0.24),
    face(-s * 0.6 / b.length, 0.02 * s, s * 0.8, s * 0.86),
    face(0.08, 0.06 * s, s, s * 1.02),
    face(0.34, 0, s * 0.88, s * 0.88),
    face(0.62, -s * 0.18, THREE.MathUtils.lerp(s, m, 0.78), THREE.MathUtils.lerp(s, m, 0.72)),
    face(0.88, -s * 0.24, m, m * 1.04),
    face(1, -s * 0.24, m * 0.74, m * 0.78),
    face(1.03, -s * 0.24, m * 0.15, m * 0.15),
  ], 17, 14);
  const [noseZ, noseY] = on(b.length * 1.0, -s * 0.24 + m * 0.42);
  add.blob('nose', 0, noseY, noseZ, m * 0.52, m * 0.34, m * 0.3, undefined, 8);
  for (const side of [-1, 1]) {
    const [eyeZ, eyeY] = on(b.length * 0.3, s * 0.34), r = Math.max(0.011, Math.min(0.045, s * 0.16));
    add.blob('eye', side * s * 0.8, eyeY, eyeZ, r * 0.7, r, r, [0.03, 0.022, 0.018], 8);
    add.blob('eye', side * (s * 0.8 + r * 0.62), eyeY + r * 0.35, eyeZ + r * 0.3, r * 0.2, r * 0.24, r * 0.24, [1.6, 1.6, 1.6], 5);
    const [length, width, splay, roundness] = b.ear;
    if (length) {
      const [earZ, earY] = on(-s * 0.35, s * 0.78);
      const ear = new THREE.SphereGeometry(1, 8, 7);
      const p = ear.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const h = (p.getY(i) + 1) / 2;
        const taper = roundness ? 1 : 1.25 * (1 - h * 0.92);
        p.setXYZ(i, p.getX(i) * width * taper, h * length, p.getZ(i) * width * 0.42 * taper - (p.getZ(i) > 0 ? width * 0.2 * (1 - Math.abs(h * 2 - 1)) : 0));
      }
      ear.computeVertexNormals();
      ear.rotateX(-0.12).rotateZ(-side * splay).translate(side * s * 0.58, earY, earZ);
      const colors = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) colors.set(ink(b.coat('ear', p.getX(i), p.getY(i), p.getZ(i), 0.5, 0)), i * 3);
      ear.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      add.parts.push(ear);
    }
  }

  const tailZ = b.rearZ - span * 0.23, tailY = b.croup - depth * 0.2;
  add.sweep('tail', b.tail.map(([behind, down, r]) => [tailZ - behind, tailY - down, r, r] as const), Math.max(8, b.tail.length * 3), 8);
  b.extras?.(add);
  return add.finish();
}

/** One leg of unit height hanging from its joint at the origin; hind legs bend back at the hock. */
export function buildAnimalLeg(hind: boolean): THREE.BufferGeometry {
  const stations: Station[] = hind
    ? [[0, 0.1, 0.05, 0.06], [0.01, 0.02, 0.1, 0.15], [0.03, -0.16, 0.096, 0.142], [0.05, -0.34, 0.076, 0.098], [-0.02, -0.5, 0.054, 0.062], [-0.075, -0.6, 0.05, 0.062], [-0.06, -0.68, 0.042, 0.047], [-0.03, -0.82, 0.039, 0.042], [0, -0.9, 0.052, 0.054], [0.012, -0.945, 0.058, 0.066], [0.02, -1, 0.066, 0.084], [0.02, -1.002, 0.01, 0.01]]
    : [[0, 0.1, 0.05, 0.06], [0, 0.02, 0.09, 0.118], [0, -0.18, 0.084, 0.106], [0, -0.36, 0.068, 0.078], [0.012, -0.5, 0.062, 0.066], [0.006, -0.6, 0.046, 0.048], [0, -0.8, 0.04, 0.042], [0.004, -0.89, 0.052, 0.054], [0.014, -0.945, 0.058, 0.066], [0.024, -1, 0.066, 0.084], [0.024, -1.002, 0.01, 0.01]];
  return sweep(stations, 24, 10, (p) => (p.y < -0.935 ? [0.3, 0.27, 0.25] : p.y < -0.5 ? [0.92, 0.91, 0.9] : [1, 1, 1]));
}

/** A bird in flight without its wings: body, head, hooked beak and fanned tail. */
export function buildBirdBody(): THREE.BufferGeometry {
  const add = new Sculptor((part, _x, _y, _z, along, up) => (part === 'horn' ? [1.1, 0.72, 0.28] : part === 'tail' ? (along < 0.25 ? [0.5, 0.5, 0.52] : [0.86, 0.86, 0.87]) : up < -0.25 ? [1.12, 1.12, 1.12] : [0.94, 0.94, 0.95]));
  add.sweep('body', [[-0.82, 0.02, 0.05, 0.03], [-0.5, 0, 0.17, 0.14], [0, -0.03, 0.27, 0.24], [0.36, 0.01, 0.22, 0.2], [0.58, 0.08, 0.15, 0.15], [0.72, 0.12, 0.15, 0.15], [0.86, 0.1, 0.075, 0.075], [0.9, 0.09, 0.01, 0.01]], 20, 14);
  add.sweep('horn', [[0.84, 0.1, 0.05, 0.05], [0.96, 0.09, 0.034, 0.04], [1.06, 0.05, 0.012, 0.022], [1.08, 0.02, 0.002, 0.004]], 8, 8);
  for (let i = -3; i <= 3; i++) add.sweep('tail', [[-1.34 + Math.abs(i) * 0.05, 0.03, 0.03, 0.006], [-1.1, 0.03, 0.06, 0.01], [-0.62, 0.03, 0.035, 0.02]], 5, 6, i * 0.055);
  for (const side of [-1, 1]) add.sweep('horn', [[-0.32, -0.2, 0.02, 0.02], [-0.6, -0.16, 0.016, 0.016], [-0.74, -0.14, 0.03, 0.008]], 5, 6, side * 0.09);
  return add.finish();
}

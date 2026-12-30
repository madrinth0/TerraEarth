import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildOf, catmull, coatOf, DARK, dressForRig, ink, rigOf, sculptAnimal, Sculptor, type Clay, type Part, type Rgb, type Station } from './animals';
import { mould, solid, type P3, type Solid } from './skin';

/** A lump of the animal: how far a point is from it, and where along and up it a point lies. */
interface Lump { part: Part; leg: number; soft: number; far: Solid; near: (x: number, y: number, z: number) => [along: number, up: number]; tint?: Rgb }

/** Tube through stations as a solid: the same skin `Sculptor` lofts, but able to flow into its neighbours. */
function tube(stations: ReadonlyArray<Station>, ox: number): Pick<Lump, 'far' | 'near'> {
  const n = Math.max(6, (stations.length - 1) * 4), at = (i: number) => stations[Math.min(stations.length - 1, Math.max(0, i))];
  const row = Array.from({ length: n + 1 }, (_, r) => {
    const f = (r / n) * (stations.length - 1), i = Math.min(stations.length - 2, Math.floor(f)), t = f - i;
    return [0, 1, 2, 3].map((k) => { const v = catmull(at(i - 1)[k], at(i)[k], at(i + 1)[k], at(i + 2)[k], t); return k > 1 ? Math.max(0.003, v) : v; });
  });
  const box = new THREE.Box3();
  for (const [z, y, rx, ry] of row) box.expandByPoint(new THREE.Vector3(ox, y, z).addScalar(Math.max(rx, ry))).expandByPoint(new THREE.Vector3(ox, y, z).addScalar(-Math.max(rx, ry)));
  const ball = box.getBoundingSphere(new THREE.Sphere()), { center, radius } = ball;
  const run = [row[0][3]], tail: number[] = [];
  for (let i = 1; i <= n; i++) run.push(run[i - 1] + Math.hypot(row[i][0] - row[i - 1][0], row[i][1] - row[i - 1][1]));
  tail[n] = row[n][3];
  for (let i = n - 1; i >= 0; i--) tail[i] = tail[i + 1] + run[i + 1] - run[i];
  const best = { along: 0, up: 0 };
  const far: Solid = (x, y, z) => {
    const out = Math.hypot(x - center.x, y - center.y, z - center.z) - radius;
    if (out > radius * 0.35 + 0.02) return out;
    let least = 9;
    for (let i = 0; i < n; i++) {
      const a = row[i], b = row[i + 1], dz = b[0] - a[0], dy = b[1] - a[1], long = dz * dz + dy * dy || 1e-9;
      const l = Math.sqrt(long), raw = ((z - a[0]) * dz + (y - a[1]) * dy) / long, t = Math.min(1, Math.max(0, raw)), ez = z - a[0] - dz * t, ey = y - a[1] - dy * t;
      // Past its ends a piece rounds off within what is left of the tube, so a fat piece does not swell out through a thin end.
      const rx = a[2] + (b[2] - a[2]) * t, ry = a[3] + (b[3] - a[3]) * t, u = (ey * dz - ez * dy) / l, over = (raw - t) * l, ra = Math.min(rx, ry, over > 0 ? tail[i + 1] : over < 0 ? run[i] : ry), px = (x - ox) / rx, pu = u / ry, pa = over / ra, k = Math.hypot(px, pu, pa);
      const d = k < 0.05 ? -Math.min(rx, ry) : (k * (k - 1)) / Math.hypot(px / rx, pu / ry, pa / ra);
      if (d < least) { least = d; best.along = (i + t) / n; best.up = pu / Math.max(0.2, k); }
    }
    return least;
  };
  return { far, near: (x, y, z) => { best.up = 0; far(x, y, z); return [best.along, best.up]; } };
}

/** Clay that blends: thick parts run together into one skin; horn, claws, ears and eyes stay sharp and separate. */
class Moulder implements Clay {
  leg = 0;
  readonly lumps: Lump[] = [];
  readonly sharp: Sculptor;
  /** Eyes and lids wait until the whole head is there, then sit on its surface. */
  readonly later: Array<(surface: (y: number, z: number) => number) => void> = [];
  private out = 0;
  constructor(readonly coat: ReturnType<typeof coatOf>, private readonly cell: number) { this.sharp = new Sculptor(coat, 2); }

  private solid(part: Part, thick: number): boolean {
    return !['horn', 'hoof', 'eye', 'lid', 'ear', 'nose'].includes(part) && thick > this.cell * (this.leg ? 0.35 : part === 'mane' ? 2 : 1.4);
  }
  sweep(part: Part, stations: ReadonlyArray<Station>, rings: number, segments: number, ox = 0): void {
    // A shank thinner than the clay's grain would come out in pieces, so what is mostly thin stays a skin.
    const girths = stations.map((s) => Math.min(s[2], s[3])).sort((p, q) => q - p), thick = part === 'limb' && !this.leg && girths[stations.length >> 1] < this.cell * 0.8 ? 0 : girths[0];
    this.sharp.leg = this.leg;
    if (part === 'lid') { this.later.push(() => this.sharp.sweep(part, stations, rings, segments, ox + this.out)); return; }
    if (!this.solid(part, thick)) return this.sharp.sweep(part, stations, rings, segments, ox);
    this.lumps.push({ part, leg: this.leg, soft: part === 'head' ? thick * 0.22 : Math.min(thick * 0.7, this.cell * 5), ...tube(stations, ox) });
  }
  blob(part: Part, x: number, y: number, z: number, rx: number, ry: number, rz: number, tint?: Rgb, detail?: number): void {
    this.sharp.leg = this.leg;
    if (part === 'eye') {
      this.later.push((surface) => {
        this.out = Math.sign(x) * (surface(y, z) - rx * 0.3) - x;
        this.sharp.blob(part, x + this.out, y, z, rx, ry, rz, tint, detail);
      });
      return;
    }
    if (!this.solid(part, Math.min(rx, ry, rz))) return this.sharp.blob(part, x, y, z, rx, ry, rz, tint, detail);
    this.lumps.push({ part, leg: this.leg, tint, soft: Math.min(Math.min(rx, ry, rz) * 0.9, this.cell * 5), far: solid.egg([x, y, z], [rx, ry, rz]), near: (_x, py) => [0.5, (py - y) / ry] });
  }
  horn(points: ReadonlyArray<readonly [number, number, number, number]>, tint?: Rgb, segments?: number): void { this.sharp.leg = 0; this.sharp.horn(points, tint, segments); }
  ear(...at: Parameters<Clay['ear']>): void { this.sharp.leg = 0; this.sharp.ear(...at); }
  /** Muscle or bone between two points, on both sides of the animal. */
  strap(part: Part, a: P3, b: P3, ra: number, rb: number, soft: number, tint?: Rgb): void {
    for (const side of [-1, 1]) {
      const bar = solid.limb([a[0] * side, a[1], a[2]], [b[0] * side, b[1], b[2]], ra, rb);
      this.lumps.push({ part, leg: 0, soft, tint, far: bar, near: () => [0.5, 0] });
    }
  }
}

/** Locks of long hair, each a flat curl from its root: manes, ruffs and beards. */
function shag(species: string, add: Moulder): void {
  const rand = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const lock = (a: P3, b: P3, c: P3, wide: number, tint: Rgb) => add.sharp.lock([a, b, c], wide, tint);
  if (species === 'lion') {
    for (let ring = 0; ring < 9; ring++) for (let k = 0; k < 34; k++) {
      const n = ring * 40 + k, a = ((k + rand(n)) / 34) * Math.PI * 2, t = ring / 8, z = 0.97 - t * 0.44, y = 1.23 - t * 0.19, r = 0.16 + Math.sin(0.4 + t * 2) * 0.1, long = 0.2 + rand(n + 9) * 0.12 + t * 0.05;
      const sx = Math.sin(a), sy = Math.cos(a), dark = t * 0.55 + rand(n + 3) * 0.25;
      lock([sx * r * 0.82, y + sy * r * 1.24, z], [sx * (r + long * 0.34), y + sy * (r * 1.24 + long * 0.26) - long * 0.1, z - long * 0.55], [sx * (r + long * 0.3), y + sy * (r * 1.24 + long * 0.12) - long * 0.6, z - long * 0.85], 0.024, [0.96 - dark * 0.6, 0.84 - dark * 0.62, 0.68 - dark * 0.55]);
    }
  } else if (species === 'horse') {
    for (let k = 0; k < 70; k++) {
      const t = k / 69, z = 0.46 + t * 0.72, y = 1.7 + Math.sin(t * 1.5) * 0.5, out = 0.05 + rand(k) * 0.05, fall = 0.2 + rand(k + 5) * 0.14;
      lock([0.0, y + 0.03, z], [0.07 + out, y - fall * 0.35, z - 0.03], [0.11 + out * 0.6, y - fall * 1.2, z - 0.03 + rand(k + 8) * 0.05], 0.026, [0.17, 0.14, 0.125]);
    }
    for (let k = 0; k < 9; k++) lock([(rand(k) - 0.5) * 0.06, 2.21, 1.23], [(rand(k + 3) - 0.5) * 0.1, 2.21, 1.36], [(rand(k + 6) - 0.5) * 0.1, 2.0, 1.45], 0.02, [0.17, 0.14, 0.125]);
  } else if (species === 'bison') {
    for (let k = 0; k < 150; k++) {
      const a = rand(k) * Math.PI * 2, t = rand(k + 200), z = 1.24 - t * 0.7, r = 0.27 + Math.sin(t * 2.6) * 0.14, long = 0.16 + rand(k + 77) * 0.12, sx = Math.sin(a), sy = Math.cos(a) - 0.25;
      lock([sx * r, 1.36 + sy * r * 1.15, z], [sx * (r + 0.07), 1.36 + sy * r * 1.2 - long * 0.5, z + 0.02], [sx * (r + 0.05), 1.36 + sy * r * 1.2 - long * 1.2, z + 0.03], 0.04, [0.4 + rand(k + 4) * 0.12, 0.32 + rand(k + 4) * 0.1, 0.26]);
    }
  } else if (species === 'wolf' || species === 'lynx') {
    const [z0, y0, r0, tip] = species === 'wolf' ? [0.66, 0.93, 0.13, 1.18] : [0.72, 0.92, 0.13, 1.15];
    for (let k = 0; k < 90; k++) {
      const a = rand(k) * Math.PI * 2, t = rand(k + 300), long = 0.09 + rand(k + 7) * 0.05, sx = Math.sin(a), sy = Math.cos(a), r = r0 * (1 - t * 0.1), z = z0 - t * (species === 'wolf' ? 0.26 : 0.1), y = y0 - t * 0.06, k1 = sy < -0.2 ? tip : 0.82 + rand(k + 2) * 0.25;
      lock([sx * r, y + sy * r, z], [sx * (r + 0.03), y + sy * (r + 0.03), z - long * 0.6], [sx * (r + 0.02), y + sy * (r + 0.015) - long * 0.3, z - long], 0.02, [k1, k1 * 0.97, k1 * 0.93]);
    }
  }
}

/** What shows through the coat: shoulder blade, haunch, hip bone, the cords of the neck, jaw, cheekbone and brow. */
function anatomy(species: string, add: Moulder): void {
  const b = buildOf(species);
  if (!b) return;
  const span = b.frontZ - b.rearZ, deep = b.withers - b.brisket, m = b.limb, { fore, hind, neck } = rigOf(species);
  const lean = ['bear', 'panda', 'elephant', 'rabbit', 'squirrel', 'otter', 'raccoon'].includes(species) ? 0.55 : 1;
  const x = Math.max(b.shoulder * 0.86, b.limbX * 0.86), hx = Math.max(b.hip * 0.84, b.limbX * 0.86);
  const soft = m * 0.5, arm: Part = species === 'panda' ? 'limb' : 'body';
  // Shoulder blade with its ridge, upper arm down to the elbow, and the breast between.
  if (!['rabbit', 'squirrel'].includes(species)) add.strap(arm, [b.shoulder * 0.4, b.withers - deep * 0.1, b.frontZ - span * 0.09], [x * 1.02, b.hipY * 0.99, b.frontZ + span * 0.085], m * 0.34, m * 0.62, soft);
  add.strap(arm, [x, b.hipY * 1.02, b.frontZ + span * 0.07], [x * 0.98, fore[1][1], fore[1][0] - m * 0.35], m * 0.62, m * 0.42, soft);
  add.strap('body', [b.shoulder * 0.42, b.brisket + deep * 0.3, b.frontZ + span * 0.15], [b.shoulder * 0.5, b.brisket + deep * 0.1, b.frontZ + span * 0.02], m * 0.62, m * 0.5, soft);
  // Point of the hip, rump, thigh to the stifle and the long muscle behind it.
  if (species !== 'gorilla') add.strap('body', [b.hip * 0.66, b.croup - deep * 0.1, b.rearZ + span * 0.2], [hx * 0.9, b.croup - deep * 0.3, b.rearZ - span * 0.02], m * 0.32 * lean + m * 0.1, m * 0.8, soft);
  add.strap(arm, [hx * 0.96, b.croup - deep * (species === 'gorilla' ? 0.42 : 0.3), b.rearZ + span * 0.05], [hx, hind[1][1], hind[1][0] + m * 0.3], m * 0.72, m * 0.5, soft);
  add.strap('body', [hx * 0.66, b.croup - deep * (species === 'gorilla' ? 0.42 : 0.24), b.rearZ - span * 0.16], [hx * 0.98, hind[1][1] * 0.98, hind[1][0] - m * 0.55], m * 0.62, m * 0.36, soft);
  // Windpipe and the cord from jaw to breast.
  if (species !== 'camel') {
    const [nz, ny] = neck[0], [hz, hy] = neck[1], w = b.neck[1], dz = hz - nz, dy = hy - ny, l = Math.hypot(dz, dy);
    const down = [-dy / l, dz / l]; // across the neck, towards the throat
    const under = Math.sign(down[1]) > 0 ? -1 : 1;
    add.strap('neck', [w * 0.55, hy + down[1] * under * w * 0.5, hz + down[0] * under * w * 0.5], [b.neck[0] * 0.46, ny + down[1] * under * b.neck[0] * 0.66, nz + down[0] * under * b.neck[0] * 0.66], w * 0.3, w * 0.42, w * 0.35);
  }
  // Skull: cheek muscle, the arch under the eye, brow, bridge of the nose, corners of the jaw and lips.
  const s = b.skull, mz = b.muzzle, cos = Math.cos(b.droop), sin = Math.sin(b.droop), on = (along: number, up: number, side: number): P3 => [side, b.head[1] - along * b.length * sin + up * s * cos, b.head[0] + along * b.length * cos + up * s * sin];
  const small = s * 0.22, long = b.length / s > 3;
  add.strap('head', on(0.13, -0.42, s * 0.62), on(0.27, -0.55, s * 0.5), s * (long ? 0.36 : 0.27), s * (long ? 0.3 : 0.2), small);
  add.strap('head', on(0.1, 0.02, s * 0.88), on(long ? 0.5 : 0.42, -0.12, THREE.MathUtils.lerp(s, mz, 0.55) * 0.78), s * 0.13, s * 0.09, small);
  add.strap('head', on(0.2, 0.62, s * 0.62), on(0.36, 0.52, s * 0.62), s * 0.15, s * 0.13, small);
  add.strap('head', on(0.5, 0.26, mz * 0.2), on(0.86, 0.1, mz * 0.24), mz * 0.34, mz * 0.34, small);
  add.strap('head', on(0.9, -0.24 - (mz / s) * 0.3, mz * 0.42), on(0.98, -0.24 - (mz / s) * 0.1, mz * 0.4), mz * 0.52, mz * 0.46, mz * 0.3);
  // Whisker pads and chin of the hunters.
  if (CATS.includes(species)) {
    add.strap('head', on(0.86, -0.42, mz * 0.42), on(0.97, -0.38, mz * 0.36), mz * 0.56, mz * 0.5, mz * 0.2);
    add.strap('head', on(0.84, -0.72, 0), on(0.72, -0.72, 0), mz * 0.4, mz * 0.4, mz * 0.2);
  }
}
const CATS = ['lion', 'tiger', 'lynx'];

/** Nostrils and the line of the mouth, laid on the finished muzzle. */
function lips(species: string, sharp: Sculptor, surface: (y: number, z: number) => number): void {
  const b = buildOf(species)!, s = b.skull, mz = b.muzzle, cos = Math.cos(b.droop), sin = Math.sin(b.droop);
  const on = (along: number, up: number): [y: number, z: number] => [b.head[1] - along * b.length * sin + up * s * cos, b.head[0] + along * b.length * cos + up * s * sin];
  const dark = DARK.map((c) => c * 0.5) as unknown as Rgb, hoofed = b.length / s > 3;
  if (species === 'elephant') return;
  for (const side of [-1, 1]) {
    const [ny, nz] = on(hoofed ? 0.95 : 0.99, -0.24 + (mz / s) * 0.36), r = mz * 0.17;
    if (hoofed) sharp.blob('nose', side * (surface(ny, nz) - r * 0.35), ny, nz, r * 0.6, r * 1.1, r * 1.4, dark, 7);
    const path = [0.99, 0.93, 0.84, 0.74, hoofed ? 0.68 : 0.6].map((along, i) => on(along, -0.24 - (mz / s) * (0.42 + i * 0.07)));
    for (let i = 0; i < 4; i++) {
      const [y0, z0] = path[i], [y1, z1] = path[i + 1], x = (surface(y0, z0) + surface(y1, z1)) / 2;
      if (x > 0.004) sharp.sweep('nose', [[z0, y0, mz * 0.045, mz * 0.03], [z1, y1, mz * 0.045, mz * 0.03]], 2, 4, side * (x - mz * 0.01));
    }
  }
}

/**
 * The same animal the plain skins show from afar, moulded as one body with bone and muscle under it.
 * Head and legs are cut finer than the trunk; the seams between hide because all follow one surface.
 */
export function buildFineAnimal(species: string): Record<string, THREE.BufferGeometry> {
  const b = buildOf(species), rough = new Sculptor(coatOf(species));
  sculptAnimal(species, rough);
  const box = new THREE.Box3();
  for (const part of rough.parts) { part.computeBoundingBox(); box.union(part.boundingBox!); part.dispose(); }
  const size = box.getSize(new THREE.Vector3()), cell = Math.sqrt((2 * (size.x * size.y + size.y * size.z + size.z * size.x)) / (b ? 7500 : 9000));
  const add = new Moulder(coatOf(species), cell);
  sculptAnimal(species, add);
  anatomy(species, add);
  shag(species, add);
  const { lumps, coat } = add;
  const all: Solid = (x, y, z) => {
    let d = 9;
    for (const lump of lumps) {
      const e = lump.far(x, y, z), h = Math.max(0, lump.soft - Math.abs(d - e)) / lump.soft;
      d = Math.min(d, e) - h * h * lump.soft * 0.25;
    }
    return d;
  };
  const surface = (y: number, z: number): number => {
    let x = b ? b.skull * 1.6 : cell * 12;
    while (x > 0 && all(x, y, z) > 0) x -= cell * 0.06;
    return x;
  };
  add.sharp.leg = 0;
  for (const place of add.later) place(surface);
  if (b) lips(species, add.sharp, surface);
  const nearest = (x: number, y: number, z: number): Lump => {
    let best = lumps[0], least = 9;
    for (const lump of lumps) { const d = lump.far(x, y, z); if (d < least) { least = d; best = lump; } }
    return best;
  };
  const tint = new THREE.Color();
  const paint = (x: number, y: number, z: number) => {
    // Every part near the point has a say in its colour, so coats fade into each other like the flesh does.
    const reach = lumps.map((l) => l.far(x, y, z)), least = Math.min(...reach), sum = [0, 0, 0];
    let whole = 0;
    lumps.forEach((l, i) => {
      const w = Math.max(0, 1 - (reach[i] - least) / (cell * 2.4)) ** 2;
      if (w < 0.02) return;
      const c = ink(l.tint ?? coat(l.part, x, y, z, ...l.near(x, y, z)));
      for (let k = 0; k < 3; k++) sum[k] += c[k] * w;
      whole += w;
    });
    return tint.setRGB(sum[0] / whole, sum[1] / whole, sum[2] / whole);
  };
  /** One zone at its own fineness, open where it meets the next. */
  const zone = (from: Solid, min: P3, max: P3, c: number) => {
    // Flat ellipses read a little far when far off; halving what is over keeps `mould` from skipping them.
    const g = mould((x, y, z) => { const d = Math.max(all(x, y, z), from(x, y, z)); return d > c * 3 ? c * 1.5 + d / 2 : d; }, min, max, c, paint, 0.5), p = g.attributes.position, index = g.index!.array, keep: number[] = [];
    const inside = Array.from({ length: p.count }, (_, i) => all(p.getX(i), p.getY(i), p.getZ(i)) < -c * 0.8);
    for (let i = 0; i < index.length; i += 3) if (!(inside[index[i]] && inside[index[i + 1]] && inside[index[i + 2]])) keep.push(index[i], index[i + 1], index[i + 2]);
    g.setIndex(keep);
    return g;
  };
  const pad = cell * 2, low: P3 = [box.min.x - pad, box.min.y - pad, box.min.z - pad], high: P3 = [box.max.x + pad, box.max.y + pad, box.max.z + pad];
  const parts: THREE.BufferGeometry[] = [];
  if (b) {
    const [[nz, ny], [hz, hy]] = rigOf(species).neck, l = Math.hypot(hz - nz, hy - ny), dz = (hz - nz) / l, dy = (hy - ny) / l, s = b.skull;
    // Past this plane is head: a little down the neck from the skull.
    // A tail held high lies past that plane too, but far behind it.
    const ahead = (y: number, z: number) => Math.min((z - hz) * dz + (y - hy) * dy + s * 0.9, z - hz + s * 2.6), knee = b.hipY * 0.62, lap = cell * 1.6;
    const isHead: Solid = (_x, y, z) => -ahead(y, z) - lap;
    const isLeg: Solid = (_x, y) => y - knee - lap;
    parts.push(zone((_x, y, z) => Math.max(ahead(y, z), knee - y) - lap, low, high, cell));
    const reach = Math.max(b.length, s) + s * 1.6;
    parts.push(zone((x, y, z) => Math.max(isHead(x, y, z), knee - y - lap), [low[0], species === 'elephant' ? knee - pad : Math.max(low[1], Math.min(hy - reach, ny)), Math.max(low[2], hz - reach)], [high[0], Math.min(high[1], hy + reach), Math.min(high[2], hz + reach + (species === 'elephant' ? 1 : 0))], cell * (species === 'elephant' ? 0.7 : 0.48)));
    parts.push(zone(isLeg, low, [high[0], knee + pad, high[2]], cell * 0.55));
  } else parts.push(zone(() => -9, low, high, cell));
  for (const g of parts) {
    const p = g.attributes.position;
    dressForRig(g, species, (i) => {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), lump = nearest(x, y, z);
      if (!b) return { part: lump.part, leg: 0 };
      // How far a point belongs to its leg fades over the crease where leg meets trunk.
      let leg = 9, rest = 9, which = 0;
      for (const l of lumps) { const d = l.far(x, y, z); if (l.leg) { if (d < leg) { leg = d; which = l.leg; } } else if (d < rest) rest = d; }
      const fade = b.limb * 0.7, firm = THREE.MathUtils.smoothstep(rest - leg, -fade, fade);
      return firm > 0.02 && y < b.hipY * 1.06 ? { part: 'limb', leg: which, firm } : { part: lump.part, leg: 0 };
    });
  }
  const sharp = add.sharp.finish(species);
  const whole = mergeGeometries([...parts, sharp])!;
  [...parts, sharp].forEach((g) => g.dispose());
  if (species === 'kangaroo' || !b) dressLimbs(whole, species, lumps);
  return { whole };
}

/** Animals shaped freely have no numbered legs: find each limb by which side and end of the body it hangs from. */
function dressLimbs(g: THREE.BufferGeometry, species: string, lumps: Lump[]): void {
  const { fore, hind } = rigOf(species), p = g.attributes.position, rig = g.attributes.rig as THREE.BufferAttribute, limbs = lumps.filter((l) => l.part === 'limb'), rest = lumps.filter((l) => l.part !== 'limb');
  if (!limbs.length) return;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), leg = Math.min(...limbs.map((l) => l.far(x, y, z))), body = Math.min(...rest.map((l) => l.far(x, y, z)));
    if (leg > body || Math.abs(x) < 0.02) continue;
    const near = (set: typeof fore) => Math.min(...set.filter((j) => j[1] > -1).map(([jz, jy]) => Math.hypot(z - jz, y - jy)));
    if (Math.max(fore[0][1], hind[0][1]) < -1) continue;
    rig.setXYZW(i, (hind[0][1] < -1 || near(fore) < near(hind) ? 1 : 3) + (x > 0 ? 1 : 0), Math.min(1, (body - leg) / 0.05), 0, 0);
  }
}

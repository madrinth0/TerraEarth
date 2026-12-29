import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ALIEN_KINDS, type AlienKind } from './alienModels';
import { bar, dye, ring, skin, type P3 } from './skin';

/**
 * A settlement of one alien people, built the way its owners are built:
 *  vesh     glass bells on stalks, joined by looping tubes
 *  korrim   terraces of fitted stone over open furnaces
 *  threll   ribbed archive spires split by tall lit seams
 *  ombari   patchwork drums on legs, all pipes, awnings and cranes
 *  sporrel  houses grown as trunks, with glowing gills for eaves
 * Walls have real doorways and windows with furnished rooms behind them. Everything that stands still is
 * one mesh and one material; panes, a turning beacon and two craft are the rest.
 */
export interface AlienBase {
  group: THREE.Group;
  kind: AlienKind;
  update(elapsed: number, dt: number): void;
  solids: Array<{ x: number; z: number; radius: number; height: number }>;
  /** `yaw` is the way a door looks out: along (sin yaw, cos yaw). */
  doors: Array<{ x: number; z: number; yaw: number }>;
  dispose(): void;
}

const TAU = Math.PI * 2, { sin, cos, min, max, PI, hypot } = Math;
interface Look { glow?: number; rough?: number; metal?: number; grain?: number }
interface Style { wall: string; wall2: string; trim: string; accent: string; inside: string; light: string; light2: string; path: string; pattern: number; trimLook: Look }
const STYLE: Record<AlienKind, Style> = {
  vesh: { wall: '#6f62c8', wall2: '#8fb8ee', trim: '#d9a441', accent: '#ff8fd0', inside: '#3b4fa8', light: '#7df4ff', light2: '#ff9ad8', path: '#5a5f8c', pattern: 0, trimLook: { metal: 0.9, rough: 0.3 } },
  korrim: { wall: '#9c8a74', wall2: '#7c6d5c', trim: '#c98a3a', accent: '#5fd0c0', inside: '#a8623a', light: '#ff8a3a', light2: '#ffd27a', path: '#6a6056', pattern: 1, trimLook: { metal: 0.8, rough: 0.45 } },
  threll: { wall: '#1f6468', wall2: '#2f8f86', trim: '#d8b45a', accent: '#a03a62', inside: '#7a4a68', light: '#8ffcf0', light2: '#ff7aa8', path: '#3c5a60', pattern: 2, trimLook: { metal: 0.85, rough: 0.28 } },
  ombari: { wall: '#d98a4a', wall2: '#3f8f9a', trim: '#e8dcc0', accent: '#c8483a', inside: '#b8763c', light: '#ffd98a', light2: '#7fe8ff', path: '#8a7458', pattern: 3, trimLook: { rough: 0.5, metal: 0.3 } },
  sporrel: { wall: '#8a6a48', wall2: '#6a4e36', trim: '#c9a878', accent: '#d8483a', inside: '#7a8a4a', light: '#8dffd6', light2: '#ffd27a', path: '#5f6a3c', pattern: 4, trimLook: { rough: 0.9 } },
};

/** Gathers coloured, lit pieces into one geometry. `at` moves the origin for what follows. */
class Yard {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly m = new THREE.Matrix4();
  at(x: number, y: number, z: number, yaw = 0): this { this.m.makeRotationY(yaw).setPosition(x, y, z); return this; }
  add(source: THREE.BufferGeometry, color: THREE.ColorRepresentation | null, look: Look = {}): this {
    const g = color === null ? source : dye(source, color);
    if (!g.attributes.aSurface) {
      const n = g.attributes.position.count, s = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) s.set([look.glow ?? 0, look.rough ?? 0.75, look.metal ?? 0, look.grain ?? (look.glow ? 0 : 1)], i * 4);
      g.setAttribute('aSurface', new THREE.BufferAttribute(s, 4));
    }
    this.parts.push(g.applyMatrix4(this.m));
    return this;
  }
  drum(r0: number, r1: number, h: number, x: number, y: number, z: number, color: string, look?: Look, sides = 16): this { return this.add(new THREE.CylinderGeometry(r0, r1, h, sides).translate(x, y, z), color, look); }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, look?: Look, yaw = 0): this { return this.add(new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z), color, look); }
  ball(r: number, x: number, y: number, z: number, color: string, look?: Look, w = 10, h = 7, squash = 1): this { return this.add(new THREE.SphereGeometry(r, w, h).scale(1, squash, 1).translate(x, y, z), color, look); }
  hoop(R: number, r: number, x: number, y: number, z: number, color: string, look?: Look, sides = 6, around = 40): this { return this.add(new THREE.TorusGeometry(R, r, sides, around).rotateX(PI / 2).translate(x, y, z), color, look); }
  line(points: P3[], r: number, color: string, look?: Look, sides = 6, steps?: number): this { return this.add(bar(points, r, color, sides, steps), null, look); }
  merge(): THREE.BufferGeometry { const g = mergeGeometries(this.parts)!; this.parts.forEach((p) => p.dispose()); this.parts.length = 0; return g; }
}

/** An opening in a wall: centred on angle `a` (0 looks along +Z), so many metres wide, from `y0` up to `y1`. */
interface Gap { a: number; wide: number; y0: number; y1: number; door?: boolean }
interface Wall { profile: ReadonlyArray<readonly [r: number, y: number]>; thick: number; around: number; rows: number; swell?: (a: number, y: number) => number; paint: (a: number, y: number) => string; gaps: Gap[]; look: Look }

/** A round wall, inside and out, with its openings cut clean through, rounded off and framed. */
function raise(yard: Yard, panes: Yard, s: Style, w: Wall): void {
  const height = w.profile[w.profile.length - 1][1], base = w.profile[0][1];
  const radius = (y: number) => { let i = 0; while (i < w.profile.length - 2 && w.profile[i + 1][1] < y) i++; const [r0, y0] = w.profile[i], [r1, y1] = w.profile[i + 1]; return r0 + (r1 - r0) * THREE.MathUtils.clamp((y - y0) / (y1 - y0 || 1), 0, 1); };
  const spot = (a: number, y: number, inset: number, out = new THREE.Vector3()) => { const r = max(0.02, radius(y) * (w.swell?.(a, y) ?? 1) - inset); return out.set(sin(a) * r, y, cos(a) * r); };
  const spans = w.gaps.map((g) => { const half = g.wide / 2 / radius((g.y0 + g.y1) / 2), a = ((g.a % TAU) + TAU) % TAU; return { ...g, a, half }; });
  const lines = (from: number, to: number, count: number, extra: number[]) => { const step = (to - from) / count, all = [...extra]; for (let i = 0; i <= count; i++) { const v = from + step * i; if (!extra.some((e) => Math.abs(e - v) < step * 0.3)) all.push(v); } return all.sort((p, q) => p - q); };
  const cuts = spans.flatMap((g) => [g.a - g.half, g.a + g.half].map((v) => ((v % TAU) + TAU) % TAU));
  let as = lines(0, TAU, w.around, cuts);
  as = as.filter((v) => v < TAU - 1e-4); as.push(as[0] + TAU);
  const ys = [...new Set([...lines(base, height, w.rows, spans.flatMap((g) => [g.y0, g.y1])), ...w.profile.map(([, y]) => y)])].sort((p, q) => p - q).filter((y, i, all) => !i || y - all[i - 1] > 1e-3);
  const open = (a: number, y: number) => spans.some((g) => { const d = Math.abs(((a - g.a + PI * 3) % TAU) - PI); return d < g.half && y > g.y0 && y < g.y1; });
  const sheet = (inset: number, flip: boolean, paint: (a: number, y: number) => string, look: Look) => {
    const p: number[] = [], n: number[] = [], c: number[] = [], color = new THREE.Color(), v = new THREE.Vector3(), e = new THREE.Vector3(), g = new THREE.Vector3(), o = new THREE.Vector3();
    const put = (a: number, y: number) => {
      spot(a, y, inset, v); spot(a + 0.02, y, inset, e).sub(v); spot(a, min(height, y + 0.05), inset, g).sub(spot(a, max(base, y - 0.05), inset, o));
      e.cross(g).normalize().multiplyScalar(flip ? 1 : -1); if ((e.x * v.x + e.z * v.z > 0) === flip) e.negate();
      p.push(v.x, v.y, v.z); n.push(e.x, e.y, e.z); c.push(color.r, color.g, color.b);
    };
    const quad = (q: Array<[number, number]>) => { const mid = q.reduce((m, [a, y]) => [m[0] + a / q.length, m[1] + y / q.length], [0, 0]); color.set(paint(mid[0], mid[1])); for (let i = 1; i < q.length - 1; i++) { const t = [q[0], q[i], q[i + 1]]; if (flip) t.reverse(); for (const [a, y] of t) put(a, y); } };
    for (let i = 0; i < as.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) if (!open((as[i] + as[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) quad([[as[i], ys[j]], [as[i + 1], ys[j]], [as[i + 1], ys[j + 1]], [as[i], ys[j + 1]]]);
    // Round off the corners of each opening.
    for (const s2 of spans) { const rim = outline(s2); for (const [ca, cy] of s2.door ? [[1, 1], [-1, 1]] : [[1, 1], [-1, 1], [-1, -1], [1, -1]]) { const corner: [number, number] = [s2.a + ca * s2.half, cy > 0 ? s2.y1 : s2.y0], arc = rim.filter(([a, y]) => (a - s2.a) * ca >= -1e-6 && (y - (s2.door ? s2.y0 + (s2.y1 - s2.y0) * 0.5 : (s2.y0 + s2.y1) / 2)) * cy >= -1e-6).sort((q, r) => (q[0] - r[0]) * ca); for (let i = 0; i < arc.length - 1; i++) quad(ca * cy > 0 ? [corner, arc[i], arc[i + 1]] : [corner, arc[i + 1], arc[i]]); } }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); geometry.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    yard.add(geometry, null, look);
  };
  sheet(0, false, w.paint, w.look);
  sheet(w.thick, true, () => s.inside, { glow: 0.42, rough: 0.9 });
  for (const g of spans) {
    // Reveal, lit from within, then the frame, then a pane.
    const rim = outline(g), p: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < rim.length - (g.door ? 1 : 0); i++) { const q = rim[i], r = rim[(i + 1) % rim.length]; spot(q[0], q[1], 0, a); spot(r[0], r[1], 0, b); spot(r[0], r[1], w.thick, c); spot(q[0], q[1], w.thick, d); for (const v of [a, c, b, a, d, c]) p.push(v.x, v.y, v.z); }
    const reveal = new THREE.BufferGeometry(); reveal.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); reveal.computeVertexNormals();
    yard.add(reveal, s.trim, { glow: 0.35, rough: 0.6, grain: 0 });
    const loop = rim.map(([q, y]) => spot(q, y, -0.05).toArray() as P3), path = new THREE.CatmullRomCurve3(loop.map((q) => new THREE.Vector3(...q)), !g.door, 'catmullrom', 0.2);
    yard.add(new THREE.TubeGeometry(path, rim.length + 4, g.door ? 0.16 : 0.09, 6, !g.door), s.trim, s.trimLook);
    if (g.door) yard.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim.map(([q, y]) => spot(q, y + 0.02, w.thick * 0.5))), rim.length + 4, 0.05, 4), s.light, { glow: 1.6 });
    else { const pane: number[] = [], mid = spot(g.a, (g.y0 + g.y1) / 2, w.thick * 0.4); for (let i = 0; i < rim.length; i++) { const q = rim[i], r = rim[(i + 1) % rim.length]; spot(q[0], q[1], w.thick * 0.4, a); spot(r[0], r[1], w.thick * 0.4, b); for (const v of [mid, b, a]) pane.push(v.x, v.y, v.z); } const glass = new THREE.BufferGeometry(); glass.setAttribute('position', new THREE.Float32BufferAttribute(pane, 3)); glass.computeVertexNormals(); panes.add(glass, s.light2); }
  }
}
/** Rim of an opening as (angle, height): an oval for a window, a tall arch for a door. */
function outline(g: { a: number; half: number; y0: number; y1: number; door?: boolean }): Array<[number, number]> {
  if (!g.door) return Array.from({ length: 16 }, (_, i) => { const t = (i / 16) * TAU, k = 0.78; return [g.a + g.half * Math.sign(cos(t)) * Math.abs(cos(t)) ** k, (g.y0 + g.y1) / 2 + ((g.y1 - g.y0) / 2) * Math.sign(sin(t)) * Math.abs(sin(t)) ** k] as [number, number]; });
  const spring = g.y0 + (g.y1 - g.y0) * 0.5;
  return [[g.a + g.half, g.y0], ...Array.from({ length: 11 }, (_, i) => { const t = (i / 10) * PI; return [g.a + g.half * cos(t), spring + (g.y1 - spring) * sin(t)] as [number, number]; }), [g.a - g.half, g.y0]];
}

type Rand = () => number;
const tint = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), THREE.MathUtils.clamp(t, 0, 1)).getHexString()}`;
/** What stands inside: enough to read as somebody's room through a door or a window. */
function furnish(y: Yard, s: Style, kind: AlienKind, r: number, h: number, rand: Rand): void {
  const lit = (glow = 0.35): Look => ({ glow, rough: 0.7, grain: 0 });
  y.drum(r, r, 0.12, 0, 0.02, 0, s.path, lit(0.3), 32).hoop(r * 0.62, 0.05, 0, 0.09, 0, s.trim, s.trimLook, 4, 32).ball(0.32, 0, h * 0.72, 0, s.light2, { glow: 2.2 }).line([[0, h * 0.72, 0], [0, h * 0.98, 0]], 0.025, s.trim, undefined, 4);
  const n = Math.round(r * 1.6);
  for (let i = 0; i < n; i++) {
    const a = 0.75 + (i / (n - 1)) * (TAU - 1.5), x = sin(a) * r * 0.86, z = cos(a) * r * 0.86, hue = [s.accent, s.light, s.trim, s.wall2][i % 4];
    if (i % 3 === 0) { for (let k = 0; k < 3; k++) { y.box(1.1, 0.06, 0.4, x, 0.5 + k * 0.6, z, s.trim, lit(0.2), a); for (let j = -1; j < 2; j++) y.drum(0.09, 0.12, 0.26, x + cos(a) * j * 0.32, 0.67 + k * 0.6, z - sin(a) * j * 0.32, [s.accent, s.light, s.light2, s.wall2][Math.floor(rand() * 4)], lit(rand() > 0.6 ? 1.2 : 0.35), 7); } }
    else if (i % 3 === 1) y.drum(0.42, 0.3, 0.75, x, 0.4, z, hue, lit(), 9).ball(0.2, x, 0.95, z, s.light, { glow: 1.4 }, 8, 6);
    else y.box(1, 1.7, 0.14, x, 1.2, z, s.wall2, lit(0.2), a).box(0.8, 0.55, 0.05, x - sin(a) * 0.1, 1.5, z - cos(a) * 0.1, s.light, { glow: 1.1 }, a);
  }
  // Something at the heart of the room that says whose it is.
  if (kind === 'korrim') { y.drum(0.9, 1.2, 0.8, 0, 0.4, 0, s.wall2, lit(0.2), 9).ball(0.75, 0, 0.8, 0, '#ff6a1f', { glow: 1.6 }, 10, 6, 0.35); y.box(0.9, 0.5, 0.5, 1.6, 0.6, 0.6, '#59626c', { metal: 0.8, rough: 0.4 }); }
  else if (kind === 'vesh') { y.drum(1, 0.7, 0.5, 0, 0.3, 0, s.trim, s.trimLook, 20).drum(0.92, 0.92, 0.04, 0, 0.56, 0, s.light, { glow: 1 }, 20); for (let k = 0; k < 5; k++) y.ball(0.12, sin(k * 1.26) * 0.5, 0.9 + (k % 3) * 0.3, cos(k * 1.26) * 0.5, s.accent, { glow: 1.4 }, 8, 6); }
  else if (kind === 'threll') { for (const k of [0, 1, 2, 3]) y.box(1.9, 0.08, 0.5, 0, 0.8 + k * 0.42, 0, s.trim, lit(0.2), k * 0.7); y.drum(0.12, 0.2, 2.4, 0, 1.2, 0, s.trim, s.trimLook, 10).ball(0.22, 0, 2.6, 0, s.light, { glow: 2 }); }
  else if (kind === 'ombari') { y.box(1.9, 0.1, 1, 0, 0.85, 0, '#94623a', lit()).box(0.14, 0.8, 0.9, -0.8, 0.42, 0, '#5a3622', lit()).box(0.14, 0.8, 0.9, 0.8, 0.42, 0, '#5a3622', lit()); for (let k = 0; k < 6; k++) y.box(0.18 + rand() * 0.2, 0.16, 0.16, -0.7 + k * 0.28, 0.98, rand() * 0.5 - 0.25, [s.accent, s.wall2, s.light, '#8a949e'][k % 4], lit(0.5), k); }
  else { y.drum(0.35, 0.5, 0.6, 0, 0.3, 0, s.trim, lit(), 9).add(new THREE.SphereGeometry(0.95, 16, 6, 0, TAU, 0, PI / 2).scale(1, 0.4, 1).translate(0, 0.55, 0), s.accent, lit(0.5)); }
}

/** One building at the yard's origin, its door on +Z. Returns how tall it stands and how far it reaches. */
function house(y: Yard, panes: Yard, kind: AlienKind, r: number, rand: Rand, great: boolean): { height: number; reach: number } {
  const s = STYLE[kind], door: Gap = { a: 0, wide: great ? 3.4 : 2.1, y0: 0.1, y1: great ? 4.6 : 3, door: true }, n = max(4, Math.round(r * 1.1));
  const windows = (y0: number, y1: number, wide: number, count = n, from = 0.5, to = TAU - 0.5): Gap[] => Array.from({ length: count }, (_, i) => ({ a: from + ((i + 0.5) / count) * (to - from), wide, y0, y1 }));
  if (kind === 'vesh') {
    const h = r * 1.15, dome: Array<[number, number]> = Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * PI * 0.5; return [r * cos(t) ** 0.62, 1.5 + (h - 1.5) * sin(t)]; }), clear = great ? 3.6 : 2.6;
    raise(y, panes, s, { profile: [[r * 1.03, -3], [r * 1.05, 0], [r, clear + 0.6]], thick: 0.35, around: 40, rows: 6, swell: (a) => 1 + 0.02 * cos(a * 14), paint: (a, h2) => (h2 < 0 ? s.path : h2 > clear ? s.trim : h2 > clear - 0.7 ? s.accent : tint(s.wall, s.wall2, 0.3 + 0.3 * cos(a * 14))), gaps: [{ ...door, y1: clear + 0.2 }, ...windows(1.1, 2.3, 1.1, Math.round(n * 0.8))], look: { rough: 0.3 } });
    // The bell itself is glass over brass ribs, with a lamp the shape of a heart inside.
    panes.add(new THREE.LatheGeometry(dome.map(([q, z]) => new THREE.Vector2(q, z + clear - 0.9)), 48), s.wall2);
    for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU; y.line(dome.map(([q, z]) => [sin(a) * q * 1.01, z + clear - 0.9, cos(a) * q * 1.01]), 0.07, s.trim, s.trimLook, 5, 9); }
    for (const [i, t] of [[0, 0.16], [3, 0.08], [6, 0.08]] as const) y.hoop(dome[i][0] * 1.02, t, 0, dome[i][1] + clear - 0.9, 0, s.trim, s.trimLook, 6, 48);
    y.ball(r * 0.22, 0, h * 0.72 + clear, 0, s.light2, { glow: 1.3 }, 14, 10, 1.3).line([[0, h + clear - 1, 0], [0, h + clear + 2.5, 0]], 0.06, s.trim, s.trimLook).ball(0.22, 0, h + clear + 2.6, 0, s.light, { glow: 2.4 });
    for (let k = 0; k < 14; k++) { const a = ((k + 0.5) / 14) * TAU, l = 0.6 + rand() * 1.1; y.line([[sin(a) * r * 1.03, clear + 0.6, cos(a) * r * 1.03], [sin(a) * r * 1.12, clear + 0.4 - l * 0.5, cos(a) * r * 1.12], [sin(a) * r * 1.08, clear + 0.5 - l, cos(a) * r * 1.08]], 0.045, s.light, { glow: 0.7 }, 4, 5); }
    furnish(y, s, kind, r * 0.94, clear + h * 0.5, rand);
    return { height: h + clear, reach: r * 1.12 };
  }
  if (kind === 'korrim') {
    const tiers = great ? 4 : 2, rise = great ? 5.6 : 4, profile: Array<[number, number]> = [[r * 1.08, -3], [r * 1.02, 0], [r * 0.96, rise]];
    raise(y, panes, s, { profile, thick: 0.9, around: 36, rows: 6, swell: (a, h) => 1 + 0.012 * sin(a * 18 + Math.floor(h) * 2), paint: (a, h) => ((Math.floor(h * 1.3) + Math.floor(a * 5)) % 3 ? s.wall : s.wall2), gaps: [door, ...windows(1.5, 3, 0.9)], look: { rough: 0.95 } });
    let top = rise;
    for (let t = 0; t < tiers; t++) {
      const q = r * (1.04 - t * 0.2), h = great ? 2.2 : 1.5;
      y.drum(q * 1.03, q * 1.06, 0.4, 0, top + 0.2, 0, s.wall2, { rough: 0.95 }, 24).drum(q * 0.86, q * 0.92, h, 0, top + 0.4 + h / 2, 0, t % 2 ? s.wall2 : s.wall, { rough: 0.95 }, 24);
      // Corbelled arches round each terrace, with the forge burning behind them.
      const m = Math.round(q * 1.5); for (let k = 0; k < m; k++) { const a = (k / m) * TAU; y.box(0.45, h * 0.85, 0.5, sin(a) * q * 0.94, top + 0.4 + h * 0.42, cos(a) * q * 0.94, s.wall, { rough: 0.95 }, a); y.box(0.5, h * 0.5, 0.1, sin(a + PI / m) * q * 0.9, top + 0.5 + h * 0.35, cos(a + PI / m) * q * 0.9, s.light, { glow: 1.1 }, a + PI / m); }
      top += h + 0.4;
    }
    const mouth = r * (1.04 - tiers * 0.2) * 0.6;
    y.add(new THREE.LatheGeometry([[mouth * 1.5, 0], [mouth, 1.4], [mouth * 0.9, 3], [mouth * 1.15, 3.6], [mouth * 0.8, 3.6], [mouth * 0.6, 2.4]].map(([q, h]) => new THREE.Vector2(q, top + h)), 18), s.wall2, { rough: 0.95 }).ball(mouth * 0.7, 0, top + 2.8, 0, '#ff6a1f', { glow: 1.8 }, 12, 7, 0.4);
    for (const q of [1.6, 2.4]) for (const e of [1, -1]) y.box(0.6, great ? 5 : 3.4, 0.9, e * q * (great ? 1.4 : 0.9), great ? 2.5 : 1.7, r + 0.1, s.wall, { rough: 0.95 }).ball(0.22, e * q * (great ? 1.4 : 0.9), (great ? 5 : 3.4) + 0.25, r + 0.1, s.light2, { glow: 1.8 });
    furnish(y, s, kind, r * 0.88, rise, rand);
    return { height: top + 3.6, reach: r * 1.1 };
  }
  if (kind === 'threll') {
    const h = r * (great ? 3.6 : 3), profile = [[1.12, -3 / h], [1.08, 0], [0.98, 0.1], [1.06, 0.3], [0.86, 0.55], [0.46, 0.8], [0.12, 0.95], [0.03, 1]].map(([q, u]) => [r * q, u * h] as [number, number]), ribs = 9;
    const seams: Gap[] = Array.from({ length: ribs - 1 }, (_, i) => ({ a: ((i + 1) / ribs) * TAU, wide: r * 0.2, y0: 0.9, y1: h * 0.46 }));
    raise(y, panes, s, { profile, thick: 0.4, around: 72, rows: 16, swell: (a) => 0.94 + 0.1 * Math.abs(cos((a * ribs) / 2 + PI / 2)), paint: (a, v) => (v < 0 ? s.path : Math.abs(cos((a * ribs) / 2 + PI / 2)) > 0.985 ? s.trim : v > h * 0.5 && v < h * 0.56 ? s.accent : tint(s.wall, s.wall2, v / h + 0.12 * sin(a * 40))), gaps: [door, ...seams], look: { rough: 0.25, metal: 0.25 } });
    // Floating rings, held by nothing, that carry the index.
    for (const [u, q] of [[0.62, 1.02], [0.74, 0.86], [0.86, 0.6]] as const) y.hoop(r * q, 0.12, 0, h * u, 0, s.trim, s.trimLook, 6, 44).hoop(r * q * 0.96, 0.05, 0, h * u + 0.16, 0, s.light, { glow: 1.5 }, 4, 44);
    y.ball(0.35, 0, h + 0.6, 0, s.light, { glow: 2.6 }, 12, 8); for (const k of [0, 1, 2]) y.add(new THREE.TorusGeometry(0.8 + k * 0.25, 0.04, 4, 28).rotateX(k * 1.1).translate(0, h + 0.6, 0), s.trim, s.trimLook);
    for (let k = 1; k < 5; k++) y.drum(r * 0.92, r * 0.92, 0.12, 0, k * h * 0.1, 0, s.inside, { glow: 0.3, grain: 0 }, 27).hoop(r * 0.9, 0.05, 0, k * h * 0.1 + 0.1, 0, s.light2, { glow: 1 }, 4, 27);
    furnish(y, s, kind, r * 0.88, h * 0.1, rand);
    return { height: h, reach: r * 1.1 };
  }
  if (kind === 'ombari') {
    const floors = great ? 3 : rand() > 0.5 ? 2 : 1; let base = 0;
    for (let t = 0; t < floors; t++) {
      const q = r * (1 - t * 0.17), h = great && !t ? 5 : 3.5, dx = t ? (rand() - 0.5) * r * 0.25 : 0, cut = new Yard(), cutPanes = new Yard(), hue = [s.wall, s.wall2, s.accent, '#e8c24a'];
      const from = Math.floor(rand() * 4);
      raise(cut, cutPanes, s, { profile: [[q, t ? 0 : -3], [q, h]], thick: 0.22, around: 30, rows: 5, paint: (a, v) => (v < 0 ? '#5a4a3c' : hue[(Math.floor((a / TAU) * 10) + Math.floor(v / 1.8) * 3 + from) % 4]), gaps: [...(t ? [] : [door]), ...windows(1.2, 2.5, 1.3, max(4, Math.round(q)), t ? 0 : 0.5, t ? TAU : TAU - 0.5)], look: { rough: 0.6, metal: 0.25 } });
      furnish(cut, s, kind, q * 0.96, h, rand);
      cut.hoop(q * 1.02, 0.12, 0, h, 0, s.trim, s.trimLook).hoop(q * 1.02, 0.09, 0, t ? 0.1 : 0.15, 0, s.trim, s.trimLook).drum(q * 0.98, q * 1.04, 0.2, 0, h + 0.1, 0, '#7a6a58', { rough: 0.8 }, 30);
      for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU + 0.31; cut.box(0.14, h, 0.1, sin(a) * q * 1.01, h / 2, cos(a) * q * 1.01, s.trim, s.trimLook, a); }
      y.add(cut.merge().translate(dx, base, 0), null); panes.add(cutPanes.merge().translate(dx, base, 0), null);
      // Striped awning over some of the wall, tanks and vents bolted on.
      const a0 = 0.7 + rand() * 4; for (let k = 0; k < 6; k++) { const a = a0 + k * 0.13, v = new THREE.CylinderGeometry(q * 1.01, q * 1.32, 0.7, 2, 1, true, a, 0.13).translate(dx, base + 2.95, 0); y.add(v, k % 2 ? s.accent : '#f4ead2', { rough: 0.95 }); }
      const b = a0 + 2.4; y.drum(0.55, 0.55, 2.2, dx + sin(b) * (q + 0.6), base + 1.6, cos(b) * (q + 0.6), s.wall2, { metal: 0.6, rough: 0.4 }, 12).ball(0.55, dx + sin(b) * (q + 0.6), base + 2.7, cos(b) * (q + 0.6), s.wall2, { metal: 0.6, rough: 0.4 }, 12, 6, 0.6).line([[dx + sin(b) * (q + 0.6), base + 3, cos(b) * (q + 0.6)], [dx + sin(b) * (q + 0.6), base + 3.8, cos(b) * (q + 0.6)], [dx + sin(b) * q * 0.7, base + h + 0.8, cos(b) * q * 0.7]], 0.1, s.trim, s.trimLook);
      base += h + 0.2;
    }
    // Roof garden of dishes, a crane, a stove pipe.
    y.line([[0, base, 0], [0, base + 4.2, 0]], 0.14, '#5a4a3c', s.trimLook, 6).line([[-1.6, base + 3.9, 0], [r * 1.25, base + 4.7, 0]], 0.1, s.accent, s.trimLook, 5).line([[r * 1.2, base + 4.65, 0], [r * 1.2, base + 1.6, 0]], 0.025, '#3a3028', undefined, 3).box(0.8, 0.8, 0.8, r * 1.2, base + 1.3, 0, '#94623a');
    y.add(new THREE.SphereGeometry(1, 16, 6, 0, TAU, 0, 0.9).rotateX(PI - 0.7).translate(-r * 0.4, base + 1.7, r * 0.3), s.trim, s.trimLook).drum(0.08, 0.12, 1.2, -r * 0.4, base + 0.5, r * 0.3, '#5a4a3c').drum(0.28, 0.28, 1.8, r * 0.3, base + 0.9, -r * 0.4, '#8a949e', { metal: 0.8, rough: 0.4 }, 10);
    return { height: base + 4, reach: r * 1.15 };
  }
  const h = r * (great ? 1.9 : 1.6), swell = (a: number, v: number) => 1 + 0.06 * sin(a * 7 + v * 0.6) + 0.03 * sin(a * 13 - v), flare = 0.35;
  raise(y, panes, s, { profile: [[r * 1.35, -3], [r * 1.2, 0], [r * 0.98, h * 0.18], [r * 0.86, h * 0.55], [r * 0.82, h]], thick: 0.55, around: 56, rows: 14, swell, paint: (a, v) => tint(tint(s.wall, s.wall2, 0.5 + 0.5 * sin(a * 7 + v * 0.6)), '#6f8f3a', 0.75 * max(0, 1 - v / (h * 0.5)) + 0.25 * sin(a * 3 + v)), gaps: [door, ...windows(h * 0.32, h * 0.32 + 1.5, 1.1, Math.round(n * 0.8)), ...(great ? windows(h * 0.66, h * 0.66 + 1.2, 1, 7, 0, TAU) : [])], look: { rough: 0.95 } });
  const cap = (R: number, H: number, x: number, v: number, z: number, color: string) => {
    const lid = [[0.02, 1], [0.3, 0.95], [0.58, 0.78], [0.82, 0.48], [0.97, 0.12], [1, -0.04], [0.9, -0.05], [0.4, 0.14]].map(([q, u]) => ring(0, q * R, q * R, q * R, 40).map(([px, pz], i) => { const wob = 1 + 0.04 * sin((i / 40) * TAU * 3 + R) * q; return [x + px * wob, v + u * H + 0.05 * R * q * sin((i / 40) * TAU * 2 + x), z + pz * wob] as P3; }));
    y.add(skin(lid, (row, c) => (row > 4 ? '#ffe9c4' : new THREE.Color(color).lerp(new THREE.Color('#5a1f4a'), row * 0.1 + (c % 2) * 0.04)), false), null, { rough: 0.5 });
    const gills = 56, p: number[] = []; for (let i = 0; i < gills; i++) { const a = (i / gills) * TAU, c = cos(a), q = sin(a), P = (k: number, u: number) => [x + c * k * R, v + u * H, z + q * k * R], A = P(flare, -0.12), B = P(0.86, -0.05), C = P(0.66, 0.05), D = P(flare, 0.12); p.push(...A, ...B, ...C, ...A, ...C, ...D, ...C, ...B, ...A, ...D, ...C, ...A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); y.add(g, s.light, { glow: 0.85 });
    for (let i = 0; i < 16; i++) { const u = 0.15 + 0.72 * Math.sqrt((i + 0.4) / 16), a = i * 2.4 + R, up = new THREE.Vector3(sin(a) * u * H * 1.5, R * 0.62, cos(a) * u * H * 1.5).normalize(); y.add(new THREE.SphereGeometry(R * (0.1 - 0.04 * u), 8, 4).scale(1, 0.25, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)).translate(x + sin(a) * u * R, v + (1 - 0.92 * u ** 2.6) * H, z + cos(a) * u * R), '#fff2d8', { rough: 0.85 }); }
  };
  cap(r * 1.75, r * 0.95, 0, h - 0.1, 0, s.accent);
  for (let k = 0; k < (great ? 5 : 3); k++) { const a = 1.1 + k * (great ? 1 : 1.6), v = h * (0.35 + 0.16 * ((k * 2) % 3)), q = r * (0.42 + 0.12 * (k % 3)); y.line([[sin(a) * r * 0.7, v - 1.4, cos(a) * r * 0.7], [sin(a) * r * 1.2, v - 0.9, cos(a) * r * 1.2], [sin(a) * r * 1.3, v + 0.1, cos(a) * r * 1.3]], q * 0.2, s.trim, { rough: 0.9 }, 7, 6); cap(q, q * 0.6, sin(a) * r * 1.3, v, cos(a) * r * 1.3, ['#e08a2f', '#b04a9a', '#d8483a'][k % 3]); }
  for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU + 0.35; y.line([[sin(a) * r * 0.95, 1.2, cos(a) * r * 0.95], [sin(a) * r * 1.35, 0.35, cos(a) * r * 1.35], [sin(a + 0.1) * r * 1.8, -0.6, cos(a + 0.1) * r * 1.8]], 0.32, s.wall2, { rough: 0.95 }, 6, 6); y.line([[sin(a) * r * 1.6, h + 0.2, cos(a) * r * 1.6], [sin(a) * r * 1.6, h - 1 - rand(), cos(a) * r * 1.6]], 0.02, s.wall2, undefined, 3).ball(0.17, sin(a) * r * 1.6, h - 1.4 - rand() * 0.6, cos(a) * r * 1.6, k % 2 ? s.light2 : s.light, { glow: 1.9 }, 8, 6, 1.3); }
  furnish(y, s, kind, r * 0.84, h, rand);
  return { height: h + r, reach: r * 1.3 };
}

/** A small ship of each people, about seven metres long, nose to +Z, resting on y = 0. */
function craft(y: Yard, kind: AlienKind): void {
  const s = STYLE[kind];
  if (kind === 'vesh') {
    y.add(new THREE.LatheGeometry([[0, 3.4], [1.3, 3.1], [2.3, 2.3], [2.7, 1.5], [2.3, 1.2], [0, 1.1]].map(([r, h]) => new THREE.Vector2(r, h)), 28), s.wall, { rough: 0.2 }).hoop(2.72, 0.13, 0, 1.5, 0, s.trim, s.trimLook).ball(0.9, 0, 2.8, 0.6, s.light, { glow: 0.9 }, 14, 9).drum(1.5, 1.1, 0.25, 0, 1.05, 0, s.light2, { glow: 1.6 }, 20);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; y.line([[sin(a) * 2.2, 1.3, cos(a) * 2.2], [sin(a) * 2.6, 0.7, cos(a) * 2.6 - 0.4], [sin(a) * 2.3, 0.1, cos(a) * 2.3 - 1]], 0.1, k % 2 ? s.accent : s.light, { glow: 0.5 }, 5, 6); }
  } else if (kind === 'korrim') {
    for (let k = 0; k < 5; k++) { const w = 1.6 + 0.35 * sin(k * 1.3 + 0.6); y.box(w * 2, 1.3 + (k % 2) * 0.3, 1.25, 0, 1.5, -2.6 + k * 1.3, k % 2 ? s.wall2 : s.wall, { rough: 0.95 }).box(w * 1.7, 0.8, 0.12, 0, 1.5, -1.95 + k * 1.3, s.light, { glow: 1.3 }); }
    for (const e of [1, -1]) y.drum(0.55, 0.75, 1.6, e * 2, 0.95, -2, s.wall2, { rough: 0.95 }, 9).ball(0.5, e * 2, 0.25, -2, s.light, { glow: 1.8 }, 9, 5, 0.4).box(0.5, 0.9, 0.9, e * 1.3, 0.45, 2, s.wall2, { rough: 0.95 });
    y.box(1.7, 0.45, 0.1, 0, 1.9, 3.3, s.light2, { glow: 1.3 }).drum(0.35, 0.5, 1, 0, 2.7, -1, s.wall, { rough: 0.95 }, 8);
  } else if (kind === 'threll') {
    y.add(skin([[-3.4, 0.1, 0.1], [-2.2, 0.55, 0.4], [-0.4, 0.8, 0.7], [1.4, 0.6, 0.55], [2.8, 0.28, 0.3], [4, 0.05, 0.05]].map(([z, w, h]) => ring(z, w, h, h * 0.7, 16, 1.6)), (r, c) => (c < 2 || c > 14 ? s.trim : r % 2 ? s.wall : s.wall2)), null, { rough: 0.22, metal: 0.3 });
    for (const e of [1, -1]) { y.add(skin(Array.from({ length: 9 }, (_, i) => { const u = i / 8, x = e * (0.5 + 3.2 * sin(u * 1.9)), z = 1.6 - u * 5.4, c = 0.9 * sin(PI * (0.12 + u * 0.85)); return [[x, 1.6 + u * 1.5, z + c], [x + 0.05, 1.72 + u * 1.5, z], [x, 1.6 + u * 1.5, z - c], [x - 0.05, 1.5 + u * 1.5, z]] as P3[]; }), (r, c) => (r > 6 || c === 0 ? s.trim : c % 2 ? s.wall2 : s.accent)), null, { rough: 0.2, metal: 0.3 }).line([[e * 0.5, 1.1, 0.4], [e * 1.1, 0.5, 0.6], [e * 1.2, 0, 0.9]], 0.05, s.trim, s.trimLook); }
    y.line([[0, 1.1, -1.8], [0, 0.4, -2.1], [0, 0, -2]], 0.05, s.trim, s.trimLook).ball(0.42, 0, 2.05, 1.2, s.light, { glow: 0.9 }, 14, 8, 0.6).ball(0.3, 0, 1.62, -3.2, s.light2, { glow: 2 });
  } else if (kind === 'ombari') {
    y.add(new THREE.CylinderGeometry(1.35, 1.35, 4.6, 14).rotateX(PI / 2).translate(0, 1.9, -0.2), s.wall, { rough: 0.5, metal: 0.3 }).add(new THREE.SphereGeometry(1.35, 14, 8).scale(1, 1, 0.7).translate(0, 1.9, 2.1), s.trim, s.trimLook).add(new THREE.CylinderGeometry(1.38, 1.38, 0.9, 14).rotateX(PI / 2).translate(0, 1.9, -1.2), s.wall2, { rough: 0.5, metal: 0.3 });
    for (const [x, h] of [[0, 2.35], [-0.6, 2.1], [0.6, 2.1]]) y.add(new THREE.CircleGeometry(0.3, 14).rotateX(-0.3).translate(x, h, 3 - Math.abs(x) * 0.35), s.light2, { glow: 1.1 });
    for (const e of [1, -1]) for (const z of [1.2, -1.8]) { y.line([[e * 1.2, 2.2, z], [e * 2.4, 2.6, z]], 0.12, '#5a4a3c', s.trimLook).add(new THREE.TorusGeometry(0.85, 0.14, 6, 22).rotateX(PI / 2).translate(e * 2.9, 2.6, z), s.accent, s.trimLook).box(1.5, 0.05, 0.16, e * 2.9, 2.6, z, s.trim, s.trimLook, z + e).line([[e * 0.9, 1, z], [e * 1.5, 0, z]], 0.07, '#5a4a3c', s.trimLook); }
    y.drum(0.12, 0.12, 1, 0.4, 3.6, -1.4, '#8a949e', { metal: 0.8 }).box(1, 0.7, 1.2, 0, 3.4, 0, '#94623a');
  } else {
    y.add(skin([[-3, 0.15], [-2, 1], [-0.4, 1.6], [1.4, 1.35], [2.6, 0.7], [3.3, 0.12]].map(([z, r]) => ring(z, r, r * 0.9, r * 0.8, 18, 1.7).map(([x, h, q], i) => [x * (1 + 0.07 * cos(i * 2.1)), h, q] as P3)), (c) => (c % 3 ? s.wall : s.wall2)), null, { rough: 0.9 });
    for (let k = 0; k < 5; k++) { const a = -1.2 + k * 0.6; y.add(skin(Array.from({ length: 6 }, (_, i) => { const u = i / 5, w = 0.75 * sin(PI * (0.1 + u * 0.85)), r = 1.3 + u * 2.6, x = sin(a) * r, h = 1.8 + cos(a) * r * 0.9, z = -1.2 - u * 1.6; return [[x - cos(a) * w, h + sin(a) * w, z], [x, h, z + 0.12], [x + cos(a) * w, h - sin(a) * w, z], [x, h, z - 0.05]] as P3[]; }), k % 2 ? s.accent : '#e08a2f'), null, { rough: 0.7 }); }
    y.ball(0.7, 0, 2.6, 1.1, s.light, { glow: 0.9 }, 14, 8, 0.6); for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU + 0.4; y.line([[sin(a) * 0.9, 0.9, cos(a) * 1.2], [sin(a) * 1.7, 0.5, cos(a) * 1.7], [sin(a) * 1.8, 0, cos(a) * 1.9]], 0.12, s.wall2, { rough: 0.95 }, 5, 5); }
  }
}

/** One material for all that is solid: colour per vertex, inner light that breathes, and each people's own working of the surface. */
function masonry(pattern: number, time: { value: number }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  material.customProgramCacheKey = () => `alien base ${pattern}`;
  // How far each pixel sits in a joint, and how light or dark its block is.
  const work = ['vec2 g = vec2(0.0, 0.35 * sin(p.y * 5.0 + 2.0 * sin(turn * 9.0)));',
    'float row = floor(p.y / 0.62); vec2 b = vec2(turn * 9.0 + mod(row, 2.0) * 0.5, p.y / 0.62); vec2 e = abs(fract(b) - 0.5); vec2 g = vec2(smoothstep(0.455, 0.49, max(e.x, e.y)), hash(floor(b)) - 0.5);',
    'vec2 b = vec2(turn * 27.0, p.y / 0.9); vec2 e = abs(fract(b) - 0.5); vec2 g = vec2(0.6 * smoothstep(0.47, 0.5, e.y), 0.4 * (hash(floor(b)) - 0.5) + 0.2 * smoothstep(0.3, 0.5, e.x));',
    'vec2 b = vec2(turn * 10.0, p.y / 1.8); vec2 e = abs(fract(b) - 0.5); vec2 r = fract(vec2(turn * 80.0, p.y * 4.0)) - 0.5; float edge = step(0.44, max(e.x, e.y)); vec2 g = vec2(smoothstep(0.485, 0.5, max(e.x, e.y)) + edge * smoothstep(0.2, 0.1, length(r)) * 0.5, 0.8 * (hash(floor(b)) - 0.5) - 0.3 * smoothstep(0.55, 0.95, hash(floor(p.xz * 3.0 + p.y))));',
    'float k = sin(turn * 90.0 + 2.5 * sin(p.y * 1.7) + 6.0 * hash(floor(vec2(turn * 6.0, 1.0)))); vec2 g = vec2(0.55 * smoothstep(0.55, 1.0, k), 0.4 * sin(p.y * 3.0 + turn * 30.0));'][pattern];
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSurface; attribute vec2 aSpot; varying vec4 vSurface; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface; vRest = vec3(position.x - aSpot.x, position.y, position.z - aSpot.y);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vSurface; varying vec3 vRest; uniform float uTime;\nfloat hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
float joint = 0.0, far = 1.0 / (1.0 + dot(vViewPosition, vViewPosition) * 0.0006);
if (vSurface.w > 0.5) { vec3 p = vRest; float turn = atan(p.x, p.z) / 6.2831853; ${work} joint = g.x * far; diffuseColor.rgb *= (1.0 + 0.45 * g.y * far) * (1.0 - 0.6 * joint); }
diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(-0.5, 3.0, vRest.y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurface.y + joint * 0.3, 0.05, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.z;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat deep = step(0.8, vSurface.x); totalEmissiveRadiance += mix(diffuseColor.rgb, diffuseColor.rgb * diffuseColor.rgb, deep) * vSurface.x * (vSurface.x > 1.95 ? 0.35 + 0.85 * pow(0.5 + 0.5 * sin(uTime * 2.2 + (vRest.x + vRest.z) * 0.35), 3.0) : 0.9 + 0.1 * sin(uTime * 1.3 + vRest.y));');
  };
  return material;
}

const settle = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => { if (!geometry.attributes.aSpot) geometry.setAttribute('aSpot', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2)); return geometry; };

/** Builds the settlement of the people `ALIEN_KINDS[seed % 5]` round the origin, on whatever ground it is given. */
export function createAlienBase(seed: number, ground: (x: number, z: number) => number, radius: number): AlienBase {
  const kind = ALIEN_KINDS[((Math.floor(seed) % ALIEN_KINDS.length) + ALIEN_KINDS.length) % ALIEN_KINDS.length], s = STYLE[kind], group = new THREE.Group(), solids: AlienBase['solids'] = [], doors: AlienBase['doors'] = [];
  let state = (Math.floor(seed) * 2654435761 + 17) >>> 0;
  const rand = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  const time = { value: 0 }, solidParts: THREE.BufferGeometry[] = [], paneParts: THREE.BufferGeometry[] = [];
  /** Sets a finished piece down, remembering its own centre so that patterns run round it. */
  const place = (yard: Yard, into: THREE.BufferGeometry[], x: number, y: number, z: number, yaw: number) => { const g = yard.merge(); g.rotateY(yaw).translate(x, y, z); const n = g.attributes.position.count, spot = new Float32Array(n * 2); for (let i = 0; i < n; i++) spot.set([x, z], i * 2); g.setAttribute('aSpot', new THREE.BufferAttribute(spot, 2)); into.push(g); };
  const level = (x: number, z: number, r: number) => { let top = ground(x, z); for (let k = 0; k < 12; k++) top = max(top, ground(x + sin(k * 0.5236) * r, z + cos(k * 0.5236) * r)); return top; };
  const build = (x: number, z: number, r: number, yaw: number, great: boolean) => {
    const y = new Yard(), p = new Yard(), floor = level(x, z, r) + 0.12, { height, reach } = house(y, p, kind, r, rand, great);
    // A stoop from the sill down to the ground outside.
    const out = r * 1.02, drop = floor - ground(x + sin(yaw) * (out + 2.4), z + cos(yaw) * (out + 2.4)), w = great ? 4.4 : 2.8, steps = max(2, Math.ceil(drop / 0.22));
    for (let k = 0; k < steps; k++) y.box(w + k * 0.15, 0.5, 2.8 / steps + 0.05, 0, -0.2 - (drop * (k + 0.5)) / steps, out + (2.8 * (k + 0.5)) / steps, k % 2 ? s.path : s.trim, { rough: 0.85, grain: 0 });
    place(y, solidParts, x, floor, z, yaw); place(p, paneParts, x, floor, z, yaw);
    solids.push({ x, z, radius: reach, height }); doors.push({ x: x + sin(yaw) * r, z: z + cos(yaw) * r, yaw });
  };

  // ---- the great house, a ring of homes facing it, landing pads beyond
  const hall = THREE.MathUtils.clamp(radius * 0.17, 6, 14), homes = Math.round(THREE.MathUtils.clamp(radius / 9, 4, 9)), pads = radius > 55 ? 2 : 1, slots = homes + pads * 2, start = rand() * TAU, road = radius * 0.36, sites: Array<{ x: number; z: number; r: number; a: number }> = [], padSites: Array<{ x: number; z: number; r: number; y: number }> = [];
  build(0, 0, hall, start, true);
  for (let k = 0; k < slots; k++) {
    const a = start + ((k + 0.5) / slots) * TAU, isPad = pads === 2 ? k === 1 || k === Math.floor(slots / 2) + 1 : k === Math.floor(slots / 2), beside = pads === 2 ? k === 2 || k === Math.floor(slots / 2) + 2 : k === Math.floor(slots / 2) + 1;
    if (beside) continue;
    if (isPad) { const b = a + PI / slots, d = radius * 0.72, r = THREE.MathUtils.clamp(radius * 0.13, 7, 11); padSites.push({ x: sin(b) * d, z: cos(b) * d, r, y: level(sin(b) * d, cos(b) * d, r) + 0.7 }); continue; }
    const d = radius * (0.56 + 0.1 * (k % 2) + rand() * 0.05), r = min(radius * 0.075, (PI * d) / slots / 1.9) * (0.85 + rand() * 0.3), x = sin(a) * d, z = cos(a) * d;
    sites.push({ x, z, r, a }); build(x, z, r, a + PI, false);
  }

  // ---- roads that lie on the ground, lamps, pipes, masts
  const y = new Yard();
  const ribbon = (points: Array<[number, number]>, wide: number, closed = false) => {
    const p: number[] = [], n = points.length;
    for (let i = 0; i < n - (closed ? 0 : 1); i++) { const [ax, az] = points[i], [bx, bz] = points[(i + 1) % n], [cx, cz] = points[closed ? (i + 2) % n : min(n - 1, i + 2)], [ox, oz] = points[closed ? (i - 1 + n) % n : max(0, i - 1)], side = (dx: number, dz: number) => { const l = hypot(dx, dz) || 1; return [(-dz / l) * wide, (dx / l) * wide]; }, [ux, uz] = side(bx - ox, bz - oz), [vx, vz] = side(cx - ax, cz - az), P = (x: number, z: number) => [x, ground(x, z) + 0.07, z];
      for (const [t0, t1] of [[-1, 0], [0, 1]]) { const A = P(ax + ux * t0, az + uz * t0), B = P(bx + vx * t0, bz + vz * t0), C = P(bx + vx * t1, bz + vz * t1), E = P(ax + ux * t1, az + uz * t1); p.push(...A, ...C, ...B, ...A, ...E, ...C); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    y.add(g, s.path, { rough: 0.95, grain: 0 });
  };
  const line = (x0: number, z0: number, x1: number, z1: number): Array<[number, number]> => { const n = max(2, Math.ceil(hypot(x1 - x0, z1 - z0) / 2.5)); return Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]); };
  const lamp = (x: number, z: number) => {
    const g = ground(x, z);
    y.at(x, g, z);
    if (kind === 'vesh') y.line([[0, -0.3, 0], [0.15, 1.6, 0], [0, 2.7, 0.2]], 0.05, s.trim, s.trimLook, 5, 5).ball(0.28, 0, 2.8, 0.2, s.light, { glow: 1.7 }, 10, 6, 0.8);
    else if (kind === 'korrim') y.box(0.5, 1.5, 0.5, 0, 0.6, 0, s.wall2, { rough: 0.95, grain: 0 }).ball(0.27, 0, 1.5, 0, s.light, { glow: 1.7 }, 8, 5);
    else if (kind === 'threll') y.line([[0, -0.3, 0], [0, 3.2, 0]], 0.045, s.trim, s.trimLook, 5).add(new THREE.TorusGeometry(0.3, 0.04, 5, 18).translate(0, 3.45, 0), s.light, { glow: 1.6 });
    else if (kind === 'ombari') y.line([[0, -0.3, 0], [0, 2.6, 0], [0.5, 2.9, 0]], 0.06, '#5a4a3c', s.trimLook, 5, 5).drum(0.12, 0.3, 0.25, 0.5, 2.8, 0, s.accent, s.trimLook, 9).ball(0.14, 0.5, 2.65, 0, s.light, { glow: 1.8 }, 8, 5);
    else y.line([[0, -0.3, 0], [0.1, 0.8, 0.1], [0, 1.5, 0]], 0.07, s.trim, { rough: 0.9 }, 5, 4).add(new THREE.SphereGeometry(0.42, 10, 4, 0, TAU, 0, PI / 2).scale(1, 0.7, 1).translate(0, 1.45, 0), s.accent, { rough: 0.6, grain: 0 }).ball(0.2, 0, 1.4, 0, s.light, { glow: 1.6 }, 8, 5);
    y.at(0, 0, 0);
  };
  ribbon(Array.from({ length: 56 }, (_, i) => [sin((i / 56) * TAU) * road, cos((i / 56) * TAU) * road]), 1.7, true);
  ribbon(line(sin(start) * (hall + 3), cos(start) * (hall + 3), sin(start) * radius, cos(start) * radius), 2.1);
  for (const { x, z, r, a } of sites) ribbon(line(sin(a) * road, cos(a) * road, x - sin(a) * (r + 2.4), z - cos(a) * (r + 2.4)), 1.1);
  for (const { x, z, r } of padSites) { const a = Math.atan2(x, z); ribbon(line(sin(a) * road, cos(a) * road, x - sin(a) * (r + 1), z - cos(a) * (r + 1)), 1.7); }
  for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU + 0.1; lamp(sin(a) * (road + 2.4), cos(a) * (road + 2.4)); }
  for (let k = 1; k < 5; k++) for (const e of [1, -1]) { const d = hall + 4 + ((radius - hall - 5) * k) / 5; lamp(sin(start) * d + cos(start) * e * 2.8, cos(start) * d - sin(start) * e * 2.8); }

  for (let i = 0; i < sites.length; i++) {
    // Behind the homes a main runs from each to the next, over the ground on props.
    const p = sites[i], q = sites[(i + 1) % sites.length], turn = ((q.a - p.a + TAU) % TAU), R0 = hypot(p.x, p.z) + p.r * 1.3, R1 = hypot(q.x, q.z) + q.r * 1.3;
    if (turn > 1.7) continue;
    for (const [off, thick, color] of [[0, 0.24, s.trim], [0.6, 0.15, s.accent]] as const) {
      const pts: P3[] = Array.from({ length: 9 }, (_, k) => { const u = k / 8, a = p.a + turn * u, d = R0 + (R1 - R0) * u + off, x = sin(a) * d, z = cos(a) * d, arch = kind === 'vesh' ? 3.6 * sin(u * PI) : 0; return [x, ground(x, z) + 1 + arch, z]; });
      y.line(pts, thick, color, s.trimLook, 7, 20);
      if (!off) for (const k of [2, 4, 6]) { const [x, h, z] = pts[k], g = ground(x, z); y.line([[x, g - 0.4, z], [x, h, z]], 0.12, s.wall2, { grain: 0 }, 5).add(new THREE.TorusGeometry(0.34, 0.08, 5, 14).rotateY(p.a + (turn * k) / 8 + PI / 2).translate(x, h, z), s.accent, s.trimLook).ball(0.09, x, h + 0.42, z, s.light, { glow: 2.2 }, 6, 4); }
    }
  }
  for (let k = 0; k < 3; k++) {
    // Masts at the edge, each with a light for anyone coming down.
    const a = start + 0.6 + k * 2.1, d = radius * 0.93, x = sin(a) * d, z = cos(a) * d, h = radius * 0.3 + rand() * 6;
    y.at(x, ground(x, z), z).line([[0, -1, 0], [0, h, 0]], 0.28, s.trim, s.trimLook, 7).ball(0.4, 0, h + 0.4, 0, s.light2, { glow: 2.6 }, 9, 6);
    for (let j = 1; j < 5; j++) kind === 'ombari' || kind === 'korrim' ? y.box(2.4 - j * 0.4, 0.3, 0.3, 0, (h * j) / 5, 0, j % 2 ? s.wall : s.wall2, { grain: 0 }, j) : y.hoop(1.5 - j * 0.24, 0.07, 0, (h * j) / 5, 0, j % 2 ? s.light : s.trim, j % 2 ? { glow: 1.2 } : s.trimLook, 5, 22);
    for (let j = 0; j < 3; j++) y.line([[0, h * 0.7, 0], [sin(j * 2.09) * 4, -0.6, cos(j * 2.09) * 4]], 0.035, s.trim, s.trimLook, 3);
    y.at(0, 0, 0);
    solids.push({ x, z, radius: 0.5, height: h });
  }

  for (const [i, { x, z, r, y: top }] of padSites.entries()) {
    y.at(x, top, z).drum(r, r * 1.08, 0.5, 0, -0.25, 0, s.wall2, { rough: 0.85, grain: 0 }, 40).drum(r * 0.94, r * 0.94, 0.06, 0, 0.02, 0, s.path, { rough: 0.9, grain: 0 }, 40).drum(r * 0.8, r * 0.95, 4, 0, -2.4, 0, s.wall2, { rough: 0.95, grain: 0 }, 20).hoop(r * 0.97, 0.12, 0, 0.05, 0, s.trim, s.trimLook, 5, 48);
    y.add(new THREE.RingGeometry(r * 0.56, r * 0.62, 40).rotateX(-PI / 2).translate(0, 0.06, 0), s.light, { glow: 0.95 });
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; y.ball(0.15, sin(a) * r * 0.9, 0.12, cos(a) * r * 0.9, k % 4 ? s.light : s.light2, { glow: 2.4 }, 7, 4); if (k % 4 === 0) y.add(new THREE.CircleGeometry(r * 0.09, 3).rotateX(-PI / 2).rotateY(a).translate(sin(a) * r * 0.75, 0.065, cos(a) * r * 0.75), s.light2, { glow: 0.95 }); }
    // Gantry that feeds the ships, and drums of whatever they drink.
    const a = Math.atan2(x, z) + 1.1; y.line([[sin(a) * r * 1.1, -1, cos(a) * r * 1.1], [sin(a) * r * 1.1, 4.5, cos(a) * r * 1.1], [sin(a) * r * 0.55, 5, cos(a) * r * 0.55], [sin(a) * r * 0.4, 3, cos(a) * r * 0.4]], 0.16, s.trim, s.trimLook, 6, 14).ball(0.22, sin(a) * r * 0.4, 2.9, cos(a) * r * 0.4, s.light, { glow: 1.6 });
    for (let k = 0; k < 4; k++) y.drum(0.5, 0.55, 1.3, sin(a + 0.3 + k * 0.14) * r * 1.16, 0.2, cos(a + 0.3 + k * 0.14) * r * 1.16, k % 2 ? s.accent : s.wall, { rough: 0.6, metal: 0.3, grain: 0 }, 11);
    y.at(0, 0, 0);
    solids.push({ x, z, radius: r, height: top - ground(x, z) + 0.1 });
    if (i === 0) { const ship = new Yard(); craft(ship, kind); place(ship, solidParts, x, top + 0.05, z, rand() * TAU); solids.push({ x, z, radius: 3.2, height: 4 }); }
  }
  solidParts.push(settle(y.merge()));

  const stone = masonry(s.pattern, time), geometry = mergeGeometries(solidParts)!, glass = mergeGeometries(paneParts)!, pane = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.26, roughness: 0.08, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
  [...solidParts, ...paneParts].forEach((g) => g.dispose());
  const still = new THREE.Mesh(geometry, stone), panes = new THREE.Mesh(glass, pane);
  still.castShadow = still.receiveShadow = true;
  group.add(still, panes);

  // ---- what moves: a halo over the great house and two ships on their rounds
  const halo = new Yard(), top = level(0, 0, hall) + solids[0].height + 3.5;
  if (kind === 'vesh') for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU; halo.ball(0.5, sin(a) * hall * 0.8, sin(k * 2) * 0.8, cos(a) * hall * 0.8, k % 2 ? s.accent : s.light, { glow: 1.4 }, 12, 8, 1.2).hoop(0.55, 0.05, sin(a) * hall * 0.8, sin(k * 2) * 0.8, cos(a) * hall * 0.8, s.trim, s.trimLook, 4, 18); }
  else if (kind === 'korrim') for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU; halo.add(new THREE.OctahedronGeometry(0.9, 0).scale(0.7, 1.3, 0.5).rotateY(a).translate(sin(a) * hall * 0.62, sin(k * 2.3) * 0.4, cos(a) * hall * 0.62), k % 3 ? s.wall : s.wall2, { rough: 0.95, grain: 0 }).box(0.5, 0.12, 0.4, sin(a) * hall * 0.62, sin(k * 2.3) * 0.4, cos(a) * hall * 0.62, s.light, { glow: 1.5 }, a); }
  else if (kind === 'threll') for (const k of [0, 1, 2]) halo.add(new THREE.TorusGeometry(hall * (0.34 + k * 0.1), 0.09, 5, 60, TAU * 0.8).rotateX(PI / 2 + k * 0.3 - 0.3).rotateY(k * 2), k === 1 ? s.light : s.trim, k === 1 ? { glow: 1.4 } : s.trimLook);
  else if (kind === 'ombari') { halo.line([[0, -4, 0], [0, 0, 0]], 0.12, '#5a4a3c', s.trimLook).add(new THREE.SphereGeometry(2.4, 18, 7, 0, TAU, 0, 0.8).rotateX(-PI / 2 + 0.3).translate(0, 0.3, 2), s.trim, s.trimLook).line([[0, 0.3, -0.3], [0, 0.6, 2.2]], 0.06, s.accent, s.trimLook).ball(0.18, 0, 0.6, 2.3, s.light2, { glow: 2 }).box(1.4, 0.9, 0.9, 0, 0.1, -1, s.wall2, s.trimLook); }
  else for (let k = 0; k < 40; k++) { const a = k * 2.4, d = hall * (0.3 + 0.9 * (k / 40)); halo.ball(0.13 + (k % 3) * 0.05, sin(a) * d, sin(k * 1.7) * 2.2, cos(a) * d, k % 3 ? s.light : s.light2, { glow: 1.5 }, 7, 5); }
  const spin = new THREE.Mesh(settle(halo.merge()), stone), hull = new Yard(), fleet: THREE.Mesh[] = [];
  spin.position.y = top;
  craft(hull, kind);
  const ship = settle(hull.merge());
  for (let i = 0; i < 2; i++) { const mesh = new THREE.Mesh(ship, stone); mesh.castShadow = true; fleet.push(mesh); }
  group.add(spin, ...fleet);
  group.name = `Alien base: ${kind}`;

  const orbit = (out: THREE.Vector3, i: number, t: number) => { const a = t * (i ? -0.11 : 0.085) + i * 2.4; return out.set(sin(a) * radius * (i ? 0.95 : 0.7), top + 9 + i * 7 + 3 * sin(t * 0.35 + i), cos(a) * radius * (i ? 0.6 : 1)); }, ahead = new THREE.Vector3(), here = new THREE.Vector3();
  const base: AlienBase = {
    group, kind, solids, doors,
    update(elapsed) {
      time.value = elapsed % 3600;
      spin.rotation.y = elapsed * (kind === 'ombari' ? 0.35 : 0.16);
      spin.position.y = top + 0.5 * sin(elapsed * 0.6);
      for (let i = 0; i < 2; i++) { const mesh = fleet[i]; orbit(here, i, elapsed); orbit(ahead, i, elapsed + 0.5); mesh.position.copy(here); mesh.rotation.set(0, Math.atan2(ahead.x - here.x, ahead.z - here.z), i ? -0.2 : 0.2, 'YXZ'); }
    },
    dispose() { [geometry, glass, spin.geometry, ship, stone, pane].forEach((x) => x.dispose()); group.removeFromParent(); },
  };
  base.update(0, 0);
  return base;
}

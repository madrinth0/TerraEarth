import * as THREE from 'three';
import type { Furnisher, Hall, Occupant } from './interiorKit';

/** Rooms people sit down in: cafes, restaurants, diners, burger bars, libraries and museums. */
export type ServedKind = 'coffee-chain' | 'restaurant' | 'fast-food' | 'diner' | 'library' | 'museum';

const SPIRITS = ['#7a3b1c', '#2f5a3a', '#c8a14e', '#8c2f2a', '#d9e3de', '#3d2b1f', '#a8702a', '#51708a'];
const TINS = ['#3a2a20', '#8a5a32', '#e6dcc6', '#2f4a40', '#b5743a', '#5b4636'];
const BOOKS = ['#7d2f2b', '#2d4a63', '#c69a4b', '#355c48', '#e2d8c3', '#4b3a5e', '#a85a32', '#22303c'];

/** Works in the frame of one table or counter, so pieces around it keep their places when it turns. */
class Spot {
  constructor(private readonly f: Furnisher, readonly x: number, readonly y: number, readonly z: number, readonly yaw = 0) {}
  to(dx = 0, dy = 0, dz = 0, turn = 0): Furnisher {
    const [wx, wz] = this.world(dx, dz);
    return this.f.at(wx, this.y + dy, wz, this.yaw + turn);
  }
  world(dx: number, dz: number): [number, number] {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.x + c * dx + s * dz, this.z - s * dx + c * dz];
  }
}

const cup = (f: Furnisher, x: number, y: number, z: number, color = '#f7f4ec') => f.turned([[0, 0], [0.075, 0.004], [0.08, 0.014], [0.03, 0.012]], x, y, z, color, 'polished', 14).turned([[0.022, 0.012], [0.04, 0.03], [0.045, 0.075], [0.041, 0.075], [0.036, 0.062]], x, y, z, color, 'polished', 14).rod(0.036, 0.036, 0.004, x, y + 0.062, z, '#7a4a26', 'polished', 12);

const glass = (f: Furnisher, x: number, y: number, z: number, wine: string | null) => {
  f.turned([[0.034, 0], [0.032, 0.004], [0.005, 0.01], [0.005, 0.09], [0.035, 0.12], [0.042, 0.16], [0.034, 0.21]], x, y, z, '#e8f4f8', 'glass', 12);
  if (wine) f.turned([[0, 0.1], [0.032, 0.122], [0.038, 0.15], [0, 0.151]], x, y, z, wine, 'polished', 12);
};

/** Dinner plate with one of a few dishes on it. */
function plate(f: Furnisher, x: number, y: number, z: number, dish: number): void {
  f.turned([[0, 0.004], [0.08, 0.004], [0.135, 0.02], [0.14, 0.017], [0.085, 0], [0, 0]], x, y, z, '#f8f6f0', 'polished', 24);
  if (dish === 0) {
    // Pasta twirled into a nest, basil on top.
    for (let i = 0; i < 5; i++) f.add(new THREE.TorusGeometry(0.03 + i * 0.009, 0.007, 5, 14).rotateX(Math.PI / 2 + Math.sin(i * 2) * 0.25).translate(x + Math.sin(i) * 0.006, y + 0.045 - i * 0.006, z), '#e9c877');
    f.add(new THREE.SphereGeometry(0.028, 8, 5).scale(1.2, 0.5, 1).translate(x, y + 0.055, z), '#b83a22');
    for (const a of [0, 2.2]) f.add(new THREE.SphereGeometry(0.017, 6, 4).scale(1.5, 0.3, 0.8).rotateY(a).translate(x + Math.cos(a) * 0.012, y + 0.067, z), '#3f7d32');
  } else if (dish === 1) {
    // Fish, lemon and greens.
    f.add(new THREE.SphereGeometry(0.05, 12, 7).scale(1.7, 0.42, 0.75).rotateY(0.5).translate(x, y + 0.028, z), '#d99a5a', 'polished').add(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 12).rotateX(0.4).translate(x + 0.055, y + 0.04, z + 0.05), '#f2d64b');
    for (let i = 0; i < 6; i++) f.add(new THREE.SphereGeometry(0.02, 6, 4).scale(1.3, 0.5, 0.7).rotateY(i).translate(x - 0.05 + (i % 3) * 0.022, y + 0.025 + (i % 2) * 0.008, z - 0.055 + Math.floor(i / 3) * 0.018), i % 2 ? '#5d9440' : '#7db04e');
  } else if (dish === 2) {
    // Croissant: five rolls of dough, thick in the middle.
    for (let i = -2; i <= 2; i++) f.add(new THREE.SphereGeometry(0.034 - Math.abs(i) * 0.006, 9, 6).scale(0.75, 0.85, 1.15).rotateY(-i * 0.35).translate(x + i * 0.034, y + 0.03, z + i * i * 0.011), i % 2 ? '#c98338' : '#dc9a48', 'polished');
  } else {
    // Slice of cake.
    f.add(new THREE.CylinderGeometry(0.11, 0.11, 0.026, 6, 1, false, 0, 0.6).translate(x - 0.03, y + 0.022, z - 0.06), '#5b3320').add(new THREE.CylinderGeometry(0.11, 0.11, 0.012, 6, 1, false, 0, 0.6).translate(x - 0.03, y + 0.042, z - 0.06), '#f4e6cd').add(new THREE.CylinderGeometry(0.11, 0.11, 0.026, 6, 1, false, 0, 0.6).translate(x - 0.03, y + 0.062, z - 0.06), '#5b3320').add(new THREE.SphereGeometry(0.014, 8, 6).translate(x + 0.005, y + 0.085, z + 0.01), '#c0202c', 'polished');
  }
}

/** Burger, fries and a drink on a tray. */
function trayMeal(f: Furnisher, x: number, y: number, z: number, hue: string): void {
  f.soft(0.4, 0.018, 0.28, x, y + 0.009, z, '#4a3428', 'polished', 0.009).box(0.34, 0.002, 0.23, x, y + 0.02, z, '#f3ead6');
  f.turned([[0.05, 0.022], [0.055, 0.03], [0.053, 0.042]], x - 0.1, y, z + 0.03, '#d9913f', 'polished', 14).rod(0.058, 0.058, 0.014, x - 0.1, y + 0.049, z + 0.03, '#4a2413', 'matte', 14).rod(0.063, 0.06, 0.007, x - 0.1, y + 0.059, z + 0.03, '#f4b52c', 'matte', 4).rod(0.062, 0.062, 0.009, x - 0.1, y + 0.067, z + 0.03, '#79ad38', 'matte', 9).turned([[0.055, 0.07], [0.053, 0.088], [0.034, 0.107], [0, 0.112]], x - 0.1, y, z + 0.03, '#d58a3a', 'polished', 14);
  f.add(new THREE.CylinderGeometry(0.045, 0.034, 0.09, 4).scale(1, 1, 0.6).rotateY(Math.PI / 4).translate(x + 0.02, y + 0.065, z - 0.04), hue, 'matte');
  for (let i = 0; i < 9; i++) f.box(0.007, 0.075, 0.007, x - 0.005 + (i % 5) * 0.012, y + 0.115 + ((i * 7) % 4) * 0.008, z - 0.05 + Math.floor(i / 5) * 0.012, '#f3c451');
  f.rod(0.038, 0.029, 0.13, x + 0.13, y + 0.085, z + 0.02, hue, 'polished', 14).rod(0.041, 0.041, 0.009, x + 0.13, y + 0.153, z + 0.02, '#f4f1ea', 'polished', 14).rod(0.004, 0.004, 0.09, x + 0.135, y + 0.195, z + 0.02, '#ffffff', 'matte', 6);
}

const pedestal = (f: Furnisher, metal: string) => f.turned([[0, 0], [0.24, 0], [0.25, 0.015], [0.06, 0.045], [0.035, 0.09], [0.032, 0.68], [0.09, 0.72]], 0, 0, 0, metal, 'metal', 22);

const stool = (f: Furnisher, color: string, metal = '#c9ced3') => f.turned([[0, 0], [0.2, 0], [0.21, 0.02], [0.045, 0.05], [0.032, 0.09], [0.032, 0.66], [0.12, 0.7]], 0, 0, 0, metal, 'metal', 20).add(new THREE.TorusGeometry(0.15, 0.011, 6, 22).rotateX(Math.PI / 2).translate(0, 0.27, 0), metal, 'metal').turned([[0, 0.7], [0.18, 0.7], [0.2, 0.73], [0.195, 0.775], [0.13, 0.795], [0, 0.8]], 0, 0, 0, color, 'fabric', 22);

/** Upright cushioned bench whose back is gathered into channels, facing +Z. */
function booth(f: Furnisher, width: number, color: string, base = '#2a2523'): void {
  f.box(width, 0.24, 0.52, 0, 0.12, 0.03, base).soft(width, 0.2, 0.58, 0, 0.36, 0.03, color, 'fabric', 0.08).soft(width, 0.75, 0.1, 0, 0.8, -0.27, color, 'fabric', 0.045);
  const n = Math.round(width / 0.17);
  for (let i = 0; i < n; i++) f.add(new THREE.CapsuleGeometry(0.075, 0.52, 3, 8).scale(1, 1, 0.75).translate(((i + 0.5) / n - 0.5) * (width - 0.06), 0.82, -0.215), color, 'fabric');
  f.soft(width + 0.04, 0.05, 0.16, 0, 1.19, -0.27, base, 'polished', 0.02);
}

/** Commercial espresso machine: rounded body, two groups, cups warming on top. Works facing -Z. */
function espresso(f: Furnisher, x: number, y: number, z: number): void {
  f.soft(0.86, 0.32, 0.46, x, y + 0.3, z, '#c3c9ce', 'metal', 0.07).soft(0.9, 0.1, 0.5, x, y + 0.06, z, '#2a2e33', 'polished', 0.03).box(0.8, 0.02, 0.44, x, y + 0.47, z, '#8f979d', 'metal');
  for (const s of [-1, 1]) f.rod(0.036, 0.036, 0.08, x + s * 0.2, y + 0.18, z - 0.2, '#8f979d', 'metal', 12).add(new THREE.CylinderGeometry(0.012, 0.016, 0.2, 8).rotateX(1.35).translate(x + s * 0.2, y + 0.16, z - 0.32), '#1a1614').rod(0.007, 0.007, 0.2, x + s * 0.4, y + 0.18, z - 0.25, '#d9dee2', 'metal', 6);
  for (let i = 0; i < 12; i++) f.turned([[0.022, 0], [0.036, 0.02], [0.04, 0.055], [0.036, 0.055]], x - 0.34 + (i % 6) * 0.135, y + 0.48, z - 0.1 + Math.floor(i / 6) * 0.18, '#f7f4ec', 'polished', 10);
}

/** Glass-fronted cabinet of cakes and pastries, facing +Z. */
function pastryCase(f: Furnisher, width: number, seed: number): void {
  f.box(width, 0.5, 0.7, 0, 0.25, 0, '#2f2722', 'polished').box(width, 0.86, 0.02, 0, 0.94, 0.33, '#dcecf1', 'glass').box(width, 0.03, 0.7, 0, 1.38, 0, '#ded9cf', 'polished').box(width, 0.88, 0.03, 0, 0.94, -0.34, '#efe9dd');
  for (let r = 0; r < 3; r++) {
    f.box(width - 0.04, 0.014, 0.56, 0, 0.53 + r * 0.28, 0, '#e8eef0', 'polished').box(width - 0.08, 0.012, 0.02, 0, 0.77 + r * 0.28, 0.3, '#fff0cf', 'glow');
    for (let i = 0; i < Math.floor(width / 0.3); i++) plate(f, -width / 2 + 0.2 + i * 0.3, 0.538 + r * 0.28, 0.08, (i + r + seed) % 3 ? 2 : 3);
  }
}

/** Serving counter with a slatted front, a stone top and room to work behind it. */
function counter(f: Furnisher, width: number, front: string, top: string, depth = 0.7): void {
  f.box(width, 1, depth, 0, 0.5, 0, front, 'polished').box(width - 0.1, 0.1, depth, 0, 0.05, 0.02, '#1f1c1a').soft(width + 0.12, 0.06, depth + 0.2, 0, 1.05, 0.04, top, 'polished', 0.02);
  for (let i = 0, n = Math.round(width / 0.13); i < n; i++) f.add(new THREE.CylinderGeometry(0.042, 0.042, 0.84, 6, 1, true, -Math.PI / 2, Math.PI).translate((i - (n - 1) / 2) * (width / n), 0.56, depth / 2), front, 'polished');
}

/** Shelves of bottles in front of a lit panel. */
function backBar(f: Furnisher, width: number, goods: readonly string[], seed: number, wood: string): void {
  f.box(width, 1, 0.6, 0, 0.5, 0, wood, 'polished').box(width + 0.06, 0.05, 0.66, 0, 1.03, 0, '#3a332e', 'polished').box(width, 1.7, 0.05, 0, 1.95, -0.26, '#cfae7e').box(width, 0.1, 0.4, 0, 2.86, -0.08, wood, 'polished');
  for (let i = 0; i <= Math.round(width / 1.4); i++) f.box(0.05, 1.8, 0.32, -width / 2 + (i * width) / Math.round(width / 1.4), 1.95, -0.1, wood, 'polished');
  for (let r = 0; r < 3; r++) {
    const y = 1.32 + r * 0.52;
    f.box(width, 0.03, 0.28, 0, y, -0.1, '#e3d8c4', 'polished').box(width, 0.015, 0.02, 0, y + 0.44, -0.22, '#ffd79a', 'glow');
    for (let i = 0, n = Math.floor(width / 0.125); i < n; i++) {
      const k = i * 7 + r * 13 + seed, x = -width / 2 + 0.1 + i * 0.125, tall = 0.2 + (k % 4) * 0.025;
      if (k % 9 === 0) continue;
      f.turned([[0.034 + (k % 3) * 0.006, 0], [0.036 + (k % 3) * 0.006, tall * 0.62], [0.014, tall * 0.8], [0.013, tall], [0, tall]], x, y + 0.016, -0.09, goods[Math.floor(k / 3) % goods.length], 'polished', 8);
    }
  }
}

/** Range, fryers and hood along a steel run, facing +Z. */
function kitchenLine(f: Furnisher, width: number): void {
  f.box(width, 0.88, 0.75, 0, 0.46, 0, '#aab2b8', 'metal').box(width, 0.04, 0.8, 0, 0.92, 0, '#d3d9dd', 'metal').box(width, 1.1, 0.03, 0, 1.5, -0.36, '#c4cbd0', 'metal');
  f.add(new THREE.CylinderGeometry(0.4, 0.72, 0.42, 4, 1, false, Math.PI / 4).scale(width / 1.02, 1, 0.9).translate(0, 2.36, 0), '#c0c8cd', 'metal').box(width, 0.1, 0.92, 0, 2.12, 0, '#8d969c', 'metal').box(width * 0.8, 0.02, 0.1, 0, 2.06, 0.1, '#fff2d0', 'glow');
  for (let i = 0, n = Math.floor(width / 0.85); i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.85;
    f.box(0.78, 0.6, 0.02, x, 0.5, 0.385, '#7b848a', 'metal').box(0.5, 0.025, 0.04, x, 0.72, 0.42, '#e3e8eb', 'metal');
    if (i % 3 === 0) for (const s of [-1, 1]) f.box(0.26, 0.02, 0.4, x + s * 0.17, 0.95, 0, '#7a4a1e', 'polished').box(0.24, 0.1, 0.02, x + s * 0.17, 0.99, 0.12, '#cfd6da', 'metal').add(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 6).rotateX(1.2).translate(x + s * 0.17, 1.06, 0.28), '#1d1f22');
    else if (i % 3 === 1) f.rod(0.17, 0.16, 0.16, x - 0.15, 1.02, -0.05, '#9aa2a8', 'metal', 18).rod(0.015, 0.015, 0.012, x - 0.15, 1.11, -0.05, '#2a2d30').rod(0.14, 0.11, 0.05, x + 0.2, 0.97, 0.05, '#23262a', 'metal', 18);
    else f.box(0.7, 0.03, 0.55, x, 0.955, 0, '#3a3f44', 'metal').rod(0.05, 0.05, 0.02, x - 0.1, 0.98, 0.05, '#5b2f1a', 'matte', 12).rod(0.05, 0.05, 0.02, x + 0.08, 0.98, -0.05, '#6a3620', 'matte', 12);
  }
}

/** Library table: long, leather-topped, brass lamps with green shades down the middle. */
function readingTable(f: Furnisher, spot: Spot, length: number, seed: number): void {
  spot.to().soft(length, 0.06, 1.5, 0, 0.76, 0, '#6b4226', 'polished', 0.02).box(length - 0.3, 0.006, 1.2, 0, 0.793, 0, '#2f4a3c', 'fabric').box(length - 0.3, 0.12, 1.2, 0, 0.68, 0, '#5a361e', 'polished');
  for (const x of [-1, 1]) for (const z of [-1, 1]) f.turned([[0.03, 0], [0.045, 0.06], [0.035, 0.12], [0.06, 0.3], [0.04, 0.5], [0.06, 0.62], [0.06, 0.72]], x * (length / 2 - 0.2), 0, z * 0.6, '#5a361e', 'polished', 12);
  for (let i = 0, n = Math.floor(length / 1.3); i < n; i++) {
    const x = (i - (n - 1) / 2) * 1.3;
    f.turned([[0, 0.796], [0.07, 0.796], [0.075, 0.81], [0.012, 0.83], [0.011, 1.1]], x, 0, 0, '#c59a45', 'metal', 16).add(new THREE.SphereGeometry(0.1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.9, 0.75, 0.95).translate(x, 1.09, 0), '#1f7a4d', 'polished').box(0.26, 0.012, 0.09, x, 1.085, 0, '#fff0bf', 'glow');
    for (const s of [-1, 1]) if ((i * 3 + seed + s) % 3) {
      // Open book, pages slightly raised at the spine.
      for (const t of [-1, 1]) f.add(new THREE.BoxGeometry(0.15, 0.014, 0.22).rotateZ(t * -0.1).translate(x + t * 0.075 + 0.25, 0.81, s * 0.38), '#f3ecd9');
      for (let k = 0; k < (i + seed) % 4; k++) f.box(0.17, 0.035, 0.24, x - 0.28, 0.815 + k * 0.036, s * 0.42, BOOKS[(k + i * 3 + seed) % 8]);
    }
  }
}

/** Long-necked dinosaur skeleton on a low stage, nose toward +X. */
function skeleton(f: Furnisher, length: number): void {
  const k = length / 11, bone = '#e3d6b8';
  const v = (x: number, y: number, z = 0) => new THREE.Vector3(x * k, y * k, z * k);
  const tube = (pts: THREE.Vector3[], r: number, steps = 24) => f.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, r * k, 7), bone);
  const spine = new THREE.CatmullRomCurve3([v(-6, 1.1), v(-4, 1.9), v(-2, 2.7), v(0, 3), v(1.6, 3), v(2.8, 3.7), v(3.7, 4.9), v(4.7, 5.6)]);
  f.add(new THREE.TubeGeometry(spine, 60, 0.055 * k, 7), bone);
  for (let i = 0; i < 62; i++) {
    const t = i / 61, p = spine.getPointAt(t), size = (0.1 + 0.12 * Math.sin(Math.min(1, t * 1.25) * Math.PI)) * k;
    f.add(new THREE.SphereGeometry(size, 7, 5).scale(0.55, 0.9, 0.9).translate(p.x, p.y, p.z), bone).add(new THREE.ConeGeometry(size * 0.38, size * 2.1, 5).translate(p.x, p.y + size * 1.4, p.z), bone);
  }
  for (let i = 0; i < 11; i++) {
    const x = -1.9 + i * 0.34, drop = 1.15 + Math.sin((i / 10) * Math.PI) * 0.75, wide = 0.55 + Math.sin((i / 10) * Math.PI) * 0.35;
    for (const s of [-1, 1]) tube([v(x, 2.85), v(x - 0.05, 2.6, s * wide * 0.8), v(x - 0.12, 2.85 - drop * 0.6, s * wide), v(x - 0.1, 2.85 - drop, s * wide * 0.45)], 0.035, 12);
  }
  for (const [hx, hy] of [[-2.1, 2.6], [1.5, 2.5]]) for (const s of [-1, 1]) {
    const step = s * (hx > 0 ? 0.3 : -0.3);
    tube([v(hx, hy, s * 0.45), v(hx + 0.3 + step, 1.5, s * 0.62)], 0.11, 4);
    tube([v(hx + 0.3 + step, 1.5, s * 0.62), v(hx - 0.05 + step, 0.35, s * 0.62)], 0.08, 4);
    f.add(new THREE.SphereGeometry(0.17 * k, 8, 6).translate((hx + 0.3 + step) * k, 1.5 * k, s * 0.62 * k), bone);
    for (let t = -1; t <= 1; t++) tube([v(hx - 0.05 + step, 0.35, s * 0.62), v(hx + 0.35 + step, 0.12, s * 0.62 + t * 0.16)], 0.05, 4);
  }
  f.add(new THREE.SphereGeometry(0.34 * k, 12, 8).scale(1.5, 0.75, 0.7).translate(5 * k, 5.65 * k, 0), bone).add(new THREE.SphereGeometry(0.26 * k, 10, 6).scale(1.6, 0.35, 0.65).translate(5.08 * k, 5.32 * k, 0), bone);
  for (const s of [-1, 1]) f.add(new THREE.SphereGeometry(0.1 * k, 8, 6).translate(5.05 * k, 5.74 * k, s * 0.19 * k), '#3a3024');
  for (const x of [-2.4, 0, 2.4]) f.rod(0.02, 0.02, (x > 2 ? 3.4 : 2.8) * k, x * k, ((x > 2 ? 3.4 : 2.8) * k) / 2, 0, '#2b2f33', 'metal', 6);
}

/** One museum piece on a plinth, 1.1 m up. */
function exhibit(f: Furnisher, kind: number, seed: number): void {
  const marble = '#e9e5dc', bronze = '#6b4a2c', clay = ['#b4572e', '#2b221c'][seed % 2], band = ['#2b221c', '#c4672f'][seed % 2];
  f.soft(1, 0.14, 1, 0, 0.07, 0, '#cbc4b6', 'polished', 0.02).box(0.84, 0.9, 0.84, 0, 0.56, 0, '#ded8cb', 'polished').soft(0.96, 0.09, 0.96, 0, 1.05, 0, '#cbc4b6', 'polished', 0.02).box(0.22, 0.12, 0.012, 0, 0.8, 0.428, '#c79a4b', 'metal');
  const y = 1.1;
  if (kind === 0) {
    // Amphora with painted bands.
    f.turned([[0.1, y], [0.12, y + 0.03], [0.07, y + 0.07], [0.2, y + 0.3], [0.25, y + 0.48], [0.2, y + 0.64], [0.085, y + 0.74], [0.075, y + 0.88], [0.12, y + 0.94], [0.09, y + 0.95], [0.06, y + 0.9]], 0, 0, 0, clay, 'polished', 30);
    for (const [h, r] of [[0.31, 0.206], [0.47, 0.252], [0.63, 0.208]]) f.turned([[r, y + h], [r + 0.002, y + h + 0.045], [r - 0.004, y + h + 0.05]], 0, 0, 0, band, 'matte', 30);
    for (const s of [-1, 1]) f.add(new THREE.TorusGeometry(0.12, 0.018, 7, 16, Math.PI).rotateZ(-s * Math.PI / 2).translate(s * 0.09, y + 0.76, 0), clay, 'polished');
  } else if (kind === 1) {
    // Bust.
    f.turned([[0.13, y], [0.14, y + 0.04], [0.07, y + 0.09], [0.075, y + 0.13]], 0, 0, 0, marble, 'polished', 20).add(new THREE.SphereGeometry(0.2, 20, 12).scale(1.35, 0.8, 0.72).translate(0, y + 0.29, 0), marble, 'polished').rod(0.068, 0.085, 0.2, 0, y + 0.48, 0, marble, 'polished', 16).add(new THREE.SphereGeometry(0.125, 20, 16).scale(0.86, 1.2, 0.98).translate(0, y + 0.68, 0.015), marble, 'polished').add(new THREE.ConeGeometry(0.024, 0.075, 6).rotateX(-0.35).translate(0, y + 0.685, 0.143), marble, 'polished');
    for (let i = 0; i < 26; i++) { const a = i * 2.4, r = Math.sqrt(i / 26) * 0.12; f.add(new THREE.SphereGeometry(0.036, 7, 5).translate(Math.cos(a) * r, y + 0.83 - r * r * 5.5, Math.sin(a) * r - 0.02), marble, 'polished'); }
    for (const s of [-1, 1]) f.add(new THREE.SphereGeometry(0.018, 8, 6).scale(1.2, 0.7, 0.6).translate(s * 0.043, y + 0.71, 0.128), '#d5d0c5', 'polished');
    f.box(0.055, 0.012, 0.02, 0, y + 0.615, 0.127, '#d5d0c5');
  } else if (kind === 2) {
    // Bronze disc of the sky in a glass case.
    f.add(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 40).rotateX(Math.PI / 2 - 0.25).translate(0, y + 0.4, 0), '#3f7a63', 'metal').add(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 24).rotateX(Math.PI / 2 - 0.25).translate(-0.1, y + 0.45, 0.032), '#e0b04c', 'metal');
    for (let i = 0; i < 14; i++) { const a = i * 2.4, r = 0.09 + (i / 14) * 0.18, q = Math.sin(a) * r; f.add(new THREE.SphereGeometry(0.011, 6, 5).translate(Math.cos(a) * r, y + 0.4 + q * 0.97, 0.018 - q * 0.25), '#e0b04c', 'metal'); }
    f.box(0.76, 0.82, 0.76, 0, y + 0.41, 0, '#dfeef3', 'glass').rod(0.014, 0.014, 0.12, 0, y + 0.05, 0, '#2b2f33', 'metal', 6);
  } else if (kind === 3) {
    // Abstract bronze: a loop that never quite closes.
    f.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.02, 0], [0.16, 0.24, 0.08], [0.2, 0.55, -0.06], [-0.02, 0.8, 0], [-0.22, 0.56, 0.08], [-0.14, 0.28, -0.05], [0.04, 0.34, 0.04]].map((p) => new THREE.Vector3(p[0], y + p[1], p[2]))), 60, 0.05, 12), bronze, 'metal');
  } else {
    // Helmet with a crest in a glass case.
    f.add(new THREE.SphereGeometry(0.17, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.95, 1.15, 1.1).translate(0, y + 0.42, 0), '#a98242', 'metal').add(new THREE.CylinderGeometry(0.165, 0.18, 0.2, 20, 1, true, 0.55, Math.PI * 2 - 1.1).translate(0, y + 0.3, 0), '#a98242', 'metal').box(0.022, 0.13, 0.03, 0, y + 0.32, 0.178, '#a98242', 'metal').add(new THREE.TorusGeometry(0.2, 0.035, 8, 20, Math.PI).rotateY(Math.PI / 2).translate(0, y + 0.44, 0), '#8c1f26', 'fabric').rod(0.05, 0.09, 0.22, 0, y + 0.11, 0, '#2b2f33', 'matte', 14);
    f.box(0.76, 0.82, 0.76, 0, y + 0.41, 0, '#dfeef3', 'glass');
  }
}

/** Furnishes the room and says who sits, serves and reads where. The lane inside the entrance (+Z) stays clear. */
export function furnishServed(f: Furnisher, kind: ServedKind, hall: Hall, seed: number): Occupant[] {
  const { D, floors, centerX: cx, spanX, floorY, floorHeight } = hall;
  const people: Occupant[] = [], back = -D / 2 + 0.2, side = spanX / 2 - 0.2, front = D / 2;
  const person = (x: number, y: number, z: number, yaw: number, role: Occupant['role'], seated = false, shirt?: string) => people.push({ x, y, z, yaw, role, seated, shirt });
  /** Chair pulled up to a table, `yaw` being the way the guest looks. */
  const seat = (s: Spot, dx: number, dz: number, turn: number, color: string, frame: string, role: Occupant['role'] | null) => {
    s.to(dx, 0, dz, turn).chair(color, frame);
    if (role) { const [x, z] = s.world(dx, dz); person(x, s.y, z, s.yaw + turn, role, true); }
  };
  const lamps = (count: number, from: number, to: number, z: number, drop: number, color = '#ffdca0') => { for (let i = 0; i < count; i++) f.at(from + ((i + 0.5) / count) * (to - from), floorHeight, z).pendant(drop, color); };

  if (kind === 'coffee-chain') {
    const theme = seed % 3, wood = ['#8a5c38', '#4a3527', '#b98f62'][theme], paint = ['#2d4a3e', '#7a3f2c', '#2f4a63'][theme], stone = ['#e9e4d9', '#d7d3cb', '#33302d'][theme];
    f.at(cx, 0, back);
    // Glazed tiles behind the bar, no two quite the same shade.
    for (let r = 0; r < 9; r++) for (let i = 0; i < 40; i++) f.box(0.29, 0.13, 0.03, -5.95 + i * 0.3 + (r % 2) * 0.1, 1.15 + r * 0.14, 0.02, new THREE.Color(paint).offsetHSL(0, 0, 0.16 + ((i * 7 + r * 11) % 5) * 0.014), 'polished');
    f.at(cx, 0, back + 0.35).box(12, 0.9, 0.6, 0, 0.45, 0, wood, 'polished').box(12.1, 0.05, 0.66, 0, 0.93, 0, stone, 'polished');
    for (let i = 0; i < 16; i++) f.rod(0.07, 0.07, 0.2, -5.4 + i * 0.27, 1.05, -0.05, TINS[(i + seed) % 6], 'matte', 14).rod(0.072, 0.072, 0.02, -5.4 + i * 0.27, 1.16, -0.05, '#c9b28c', 'metal', 14);
    for (const x of [2.2, 4.4]) f.soft(0.26, 0.5, 0.36, x, 1.2, 0, '#23272b', 'polished', 0.03).turned([[0.07, 1.46], [0.13, 1.6], [0.13, 1.72], [0, 1.73]], x, 0, 0, '#c9b18a', 'glass', 16);
    const bar = new Spot(f, cx - 0.6, 0, back + 2.5);
    counter(bar.to(), 7.4, wood, stone);
    espresso(bar.to(), 1.9, 1.08, -0.05);
    bar.to().box(0.36, 0.26, 0.03, -0.6, 1.32, -0.05, '#16191d', 'polished').box(0.32, 0.22, 0.004, -0.6, 1.32, -0.068, '#9fc6ea', 'glow').rod(0.02, 0.05, 0.14, -0.6, 1.14, -0.05, '#2a2e33', 'metal', 10);
    for (let i = 0; i < 8; i++) f.rod(0.035, 0.026, 0.1, 0.2 + (i % 4) * 0.09, 1.13, 0.12 + Math.floor(i / 4) * 0.1, '#f4efe4', 'matte', 12);
    pastryCase(bar.to(-4.9), 2.3, seed);
    lamps(5, cx - 5.2, cx + 3.2, back + 2.6, floorHeight - 2.55);
    person(cx + 1.3, 0, back + 1.6, 0, 'serve', false, paint);
    person(cx - 1.2, 0, back + 1.6, 0, 'talk', false, paint);
    person(cx - 1.4, 0, back + 3.9, Math.PI, 'talk');
    person(cx - 0.4, 0, back + 5, Math.PI, 'read');
    // Wall bench with small tables, armchairs by the window, a shared table between.
    for (let i = 0; i < 4; i++) {
      const s = new Spot(f, cx - side + 0.9, 0, back + 5.6 + i * 2.1, Math.PI / 2);
      booth(s.to(0, 0, -0.4), 2.06, ['#6d4a35', '#3f5a50', '#7a4636'][theme]);
      pedestal(s.to(0, 0, 0.5), '#2b2f33').soft(0.72, 0.035, 0.72, 0, 0.745, 0, wood, 'polished', 0.015);
      cup(f, -0.16, 0.763, -0.14);
      if (i % 2) cup(f, 0.14, 0.763, 0.16);
      plate(f, 0.16, 0.763, -0.12, 2 + (i % 2));
      if (i !== 1) { const [x, z] = s.world(0, -0.36); person(x, 0, z, Math.PI / 2, i % 2 ? 'read' : 'talk', true); }
      seat(s, 0, 1.12, Math.PI, '#c8a57c', '#2b2f33', i % 2 ? 'talk' : null);
    }
    const shared = new Spot(f, cx + 1.4, 0, back + 7.6);
    shared.to().soft(3.6, 0.07, 1, 0, 0.9, 0, wood, 'polished', 0.02);
    for (const x of [-1.5, 1.5]) f.box(0.07, 0.86, 0.8, x, 0.43, 0, '#23272b', 'metal');
    f.turned([[0, 0.94], [0.07, 0.94], [0.1, 1.05], [0.05, 1.18], [0.06, 1.24]], 0, 0, 0, '#dfe6e4', 'polished', 18);
    for (let i = 0; i < 9; i++) f.add(new THREE.SphereGeometry(0.035, 7, 5).translate(Math.cos(i * 2.4) * 0.09, 1.38 + (i % 3) * 0.05, Math.sin(i * 2.4) * 0.09), i % 3 ? '#e8b7a0' : '#f4efe2').rod(0.004, 0.004, 0.2, Math.cos(i * 2.4) * 0.06, 1.29, Math.sin(i * 2.4) * 0.06, '#5e7a48', 'matte', 4);
    cup(f, -1.2, 0.935, 0.22, '#33302d');
    cup(f, 0.7, 0.935, -0.25);
    f.box(0.34, 0.014, 0.23, 1.1, 0.943, 0.2, '#b8bfc5', 'metal').add(new THREE.BoxGeometry(0.34, 0.22, 0.01).rotateX(0.25).translate(1.1, 1.05, 0.06), '#b8bfc5', 'metal').add(new THREE.BoxGeometry(0.31, 0.19, 0.004).rotateX(0.25).translate(1.1, 1.05, 0.067), '#d6e6f4', 'glow');
    for (const [x, z] of [[-1.1, 0.85], [0, 0.85], [1.1, 0.85], [-0.6, -0.85], [0.6, -0.85]]) stool(shared.to(x, 0, z), wood, '#23272b');
    person(cx + 1.4 + 1.1, 0.24, back + 7.6 + 0.85, Math.PI, 'type', true);
    f.loungeGroup(['#7a5138', '#54685c', '#a85e3e'][theme], ['#d8c8ab', '#39424a', '#dfd3bf'][theme], cx + side - 3, 0, front - 4.2, -Math.PI / 2 - 0.35);
    person(cx + side - 1.8, 0, front - 3.7, -Math.PI / 2 - 0.35, 'read', true);
    f.at(cx + side - 0.35, 0, back + 5.4, -Math.PI / 2).shelves(2.4, 2.2, [...TINS, ...BOOKS], seed, wood);
    f.at(cx - side + 0.8, 0, front - 1.5).plant(2.2, seed);
    f.at(cx + side - 0.8, 0, back + 3.4).plant(1.7, seed + 4, '#3a3f44');
    f.at(cx + 1.4, floorHeight, back + 7.6).pendant(floorHeight - 2.1);
  } else if (kind === 'restaurant') {
    const theme = seed % 3, wood = ['#5a3823', '#2f2a28', '#7d5636'][theme], seatColor = ['#6e2f33', '#38564e', '#b9713d'][theme], linen = ['#f4efe6', '#e9ecea', '#f6ead6'][theme];
    backBar(new Spot(f, cx - side * 0.42, 0, back + 0.4).to(), 9.6, SPIRITS, seed, wood);
    const bar = new Spot(f, cx - side * 0.42, 0, back + 2.5);
    counter(bar.to(), 9, wood, ['#ece6da', '#46413d', '#d9cbb4'][theme]);
    f.add(new THREE.CylinderGeometry(0.025, 0.025, 8.8, 10).rotateZ(Math.PI / 2).translate(0, 0.2, 0.52), '#c79a4b', 'metal');
    for (let i = 0; i < 4; i++) f.rod(0.018, 0.018, 0.3, -3 + i * 0.12, 1.24, 0, '#c79a4b', 'metal', 10).add(new THREE.CylinderGeometry(0.014, 0.02, 0.1, 8).translate(-3 + i * 0.12, 1.43, 0.03), ['#2b2f33', '#8c1f26', '#e3dcc9', '#2f4a40'][i], 'polished');
    for (let i = 0; i < 7; i++) stool(bar.to(-3.6 + i * 1.2, 0, 1.05), seatColor, '#c79a4b');
    for (let i = 0; i < 7; i += 2) glass(bar.to(), -3.6 + i * 1.2, 1.08, 0.2, i % 4 ? '#6e1423' : '#ead27a');
    for (const i of [1, 2, 5]) { const [x, z] = bar.world(-3.6 + i * 1.2, 1.05); person(x, 0.3, z, Math.PI, i === 5 ? 'read' : 'talk', true); }
    person(bar.x + 0.8, 0, back + 1.5, 0, 'serve', false, '#23262a');
    lamps(5, bar.x - 4.2, bar.x + 4.2, back + 2.6, floorHeight - 2.4);
    // Open kitchen behind a pass.
    const kx = cx + side * 0.6;
    kitchenLine(new Spot(f, kx, 0, back + 0.55).to(), 6.6);
    counter(new Spot(f, kx, 0, back + 2.5).to(), 6.4, '#c9ced1', '#e3e7e9', 0.6);
    for (let i = 0; i < 5; i++) { plate(f, -2.4 + i * 1.2, 1.08, 0, i % 2); f.at(kx - 2.4 + i * 1.2, 2.2, back + 2.5).turned([[0.02, 0.2], [0.05, 0.16], [0.13, 0]], 0, 0, 0, '#b87a3d', 'metal', 18).add(new THREE.SphereGeometry(0.05, 10, 7).translate(0, 0.02, 0), '#ffd58a', 'glow').rod(0.005, 0.005, floorHeight - 2.4, 0, (floorHeight - 2.4) / 2 + 0.2, 0, '#22262a', 'matte', 4).at(kx, 0, back + 2.5); }
    for (const x of [-1.4, 1.6]) person(kx + x, 0, back + 1.5, x > 0 ? Math.PI : 0, 'serve', false, '#f4f6f5');
    // Dining room: round and square tables under linen, set for the evening.
    const cols = Math.floor((spanX - 3) / 3.7);
    for (let r = 0; r < 3; r++) for (let c = 0; c < cols; c++) {
      const s = new Spot(f, cx + (c - (cols - 1) / 2) * 3.7, 0, back + 6.6 + r * 3.7, ((c + r + seed) % 2) * 0.78), round = (c * 2 + r + seed) % 3 !== 0, n = c * 5 + r * 3 + seed;
      if (r === 2 && Math.abs(s.x - cx) < 2) continue;
      if (round) {
        // Cloth falling in soft folds.
        const cloth = new THREE.CylinderGeometry(0.62, 0.72, 0.5, 60, 1, true), p = cloth.attributes.position;
        for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const a = Math.atan2(p.getZ(i), p.getX(i)), q = 1 + Math.sin(a * 11) * 0.075; p.setXYZ(i, p.getX(i) * q, p.getY(i) + Math.cos(a * 4) * 0.045, p.getZ(i) * q); }
        cloth.computeVertexNormals();
        pedestal(s.to(), wood).add(cloth.translate(0, 0.5, 0), linen, 'fabric').rod(0.62, 0.62, 0.012, 0, 0.752, 0, linen, 'fabric', 40);
      } else pedestal(s.to(), '#2b2f33').soft(1.1, 0.045, 1.1, 0, 0.735, 0, wood, 'polished', 0.015).box(0.4, 0.004, 1.12, 0, 0.76, 0, seatColor, 'fabric');
      f.rod(0.04, 0.04, 0.07, 0, 0.793, 0, '#f1dfb8', 'glass', 14).add(new THREE.SphereGeometry(0.014, 7, 6).scale(1, 1.9, 1).translate(0, 0.83, 0), '#ffcf70', 'glow');
      const guests = 2 + (n % 3);
      for (let g = 0; g < guests; g++) {
        const a = (g / guests) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
        const lay = s.to(0, 0, 0, a);
        if (n % 4) {
          plate(lay, 0, 0.76, 0.38, (n + g) % 2);
          glass(f, 0.17, 0.76, 0.24, (n + g) % 3 ? '#6e1423' : null);
        } else f.turned([[0, 0.76], [0.13, 0.762], [0.135, 0.772]], 0, 0, 0.38, '#f8f6f0', 'polished', 24).add(new THREE.ConeGeometry(0.045, 0.14, 10).translate(0, 0.84, 0.38), seatColor, 'fabric');
        for (const [u, w] of [[-0.17, 0.008], [0.165, 0.006], [0.185, 0.01]]) f.box(w, 0.004, 0.17, u, 0.764, 0.4, '#d5dade', 'metal');
        seat(s, dx * 0.98, dz * 0.98, a + Math.PI, seatColor, wood, n % 4 && (g + n) % 4 ? (g % 2 ? 'talk' : 'read') : null);
      }
      if ((c + r) % 2 === 0) f.at(s.x, floorHeight, s.z).pendant(floorHeight - 2.3);
    }
    person(cx + 2.6, 0, back + 8.4, 0.5, 'serve', false, '#23262a');
    // Host stand and planting by the door.
    f.at(cx + 2.8, 0, front - 2.8, -0.4).soft(0.6, 1.1, 0.45, 0, 0.55, 0, wood, 'polished', 0.03).add(new THREE.BoxGeometry(0.62, 0.03, 0.5).rotateX(0.3).translate(0, 1.13, 0), wood, 'polished').add(new THREE.BoxGeometry(0.4, 0.02, 0.3).rotateX(0.3).translate(0, 1.155, 0.01), '#f3ecd9');
    person(cx + 3.1, 0, front - 3.5, -0.4, 'talk', false, '#23262a');
    for (const s of [-1, 1]) f.at(cx + s * (side - 0.8), 0, front - 1.3).plant(2.4, seed + s, '#2f3338');
  } else if (kind === 'fast-food') {
    const hue = ['#c8102e', '#e4572e', '#0b6b4a', '#2456a6'][seed % 4], warm = ['#ffc72c', '#ffe1a6', '#f4b942', '#ffd23f'][seed % 4];
    kitchenLine(new Spot(f, cx, 0, back + 0.5).to(), spanX - 3);
    // Pass-through shelf of wrapped burgers under heat lamps.
    f.at(cx, 0, back + 2.2).box(8, 0.9, 0.5, 0, 0.45, 0, '#aab2b8', 'metal').box(8, 0.04, 0.6, 0, 1.3, 0, '#d3d9dd', 'metal').box(8, 0.04, 0.6, 0, 1.75, 0, '#d3d9dd', 'metal').box(7.8, 0.03, 0.12, 0, 1.71, 0, '#ff9a3c', 'glow');
    for (const x of [-4, -1.3, 1.3, 4]) f.box(0.05, 0.9, 0.5, x, 1.32, 0, '#8d969c', 'metal');
    for (let i = 0; i < 34; i++) if ((i * 5 + seed) % 7) f.add(new THREE.SphereGeometry(0.075, 9, 6).scale(1, 0.72, 1).translate(-3.75 + (i % 17) * 0.47, 1.375, i < 17 ? -0.12 : 0.12), ['#f2ead8', warm, hue][i % 3], 'matte');
    const tills = new Spot(f, cx, 0, back + 4.1);
    tills.to().soft(9.6, 1.02, 0.66, 0, 0.51, 0, hue, 'polished', 0.05).soft(9.8, 0.05, 0.86, 0, 1.05, 0.02, '#f3efe6', 'polished', 0.02).box(9.6, 0.1, 0.02, 0, 0.14, 0.34, warm, 'glow');
    for (let i = 0; i < 4; i++) {
      const x = -3.45 + i * 2.3;
      f.box(0.38, 0.28, 0.03, x, 1.33, -0.1, '#16191d', 'polished').box(0.34, 0.24, 0.004, x, 1.33, -0.118, '#cfe4f5', 'glow').rod(0.02, 0.07, 0.16, x, 1.15, -0.1, '#2a2e33', 'metal', 10).soft(0.09, 0.16, 0.03, x + 0.36, 1.16, 0.22, '#23272b', 'polished', 0.01, -0.5);
      if (i % 2) trayMeal(f, x - 0.75, 1.076, 0.1, hue);
      if (i !== 2) person(cx + x, 0, back + 3.2, 0, i ? 'serve' : 'talk', false, hue);
      if (i < 3) person(cx + x + 0.1, 0, back + 5.3, Math.PI, i ? 'read' : 'talk');
    }
    // Order screens standing by the entrance.
    for (let i = 0; i < 3; i++) {
      f.at(cx - side + 1.3 + i * 1.15, 0, front - 5.2).soft(0.62, 1.95, 0.12, 0, 1.03, 0, '#f1efe9', 'polished', 0.05).box(0.52, 0.94, 0.006, 0, 1.4, 0.063, '#ffffff', 'glow').box(0.52, 0.16, 0.008, 0, 1.79, 0.064, hue, 'glow').soft(0.7, 0.05, 0.42, 0, 0.03, 0.05, '#2a2e33', 'metal', 0.02);
      for (let k = 0; k < 6; k++) f.box(0.21, 0.19, 0.008, -0.12 + (k % 2) * 0.24, 1.59 - Math.floor(k / 2) * 0.23, 0.066, ['#ffe0ae', '#f7c9b4', '#d8ecc6', '#cfe3f2', '#ffe9a8', '#f3d4e2'][(k + i) % 6], 'glow').add(new THREE.CircleGeometry(0.055, 14).translate(-0.12 + (k % 2) * 0.24, 1.59 - Math.floor(k / 2) * 0.23, 0.072), ['#b5642a', '#e9b13a', '#6b3a1e'][(k + i) % 3], 'glow');
    }
    person(cx - side + 2.45, 0, front - 4.3, Math.PI, 'type');
    // Booths down both sides, fixed tables between.
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      if (s < 0 && i === 2) continue;
      const t = new Spot(f, cx + s * (side - 1.5), 0, back + 7.8 + i * 2.5);
      booth(t.to(0, 0, -0.95), 2.2, i % 2 ? hue : '#3b3f45');
      booth(t.to(0, 0, 0.95, Math.PI), 2.2, i % 2 ? hue : '#3b3f45');
      pedestal(t.to(), '#8d969c').soft(1.9, 0.045, 0.75, 0, 0.745, 0, '#d8b98c', 'polished', 0.02);
      trayMeal(f, -0.45, 0.768, -0.16, hue);
      if (i) trayMeal(f, 0.42, 0.768, 0.17, hue);
      person(t.x - 0.45, 0, t.z - 0.88, 0, 'read', true);
      if (i) person(t.x + 0.42, 0, t.z + 0.88, Math.PI, 'talk', true);
    }
    for (let i = 0; i < 4; i++) {
      const t = new Spot(f, cx - 2.6 + (i % 2) * 4.6, 0, back + 8.8 + Math.floor(i / 2) * 3.4);
      pedestal(t.to(), '#8d969c').rod(0.45, 0.45, 0.035, 0, 0.745, 0, i % 3 ? '#f1ece1' : warm, 'polished', 32);
      if (i !== 2) trayMeal(f, 0, 0.763, 0, hue);
      for (const s of [-1, 1]) seat(t, s * 0.82, 0, (-s * Math.PI) / 2, i % 2 ? hue : '#e9e2d3', '#8d969c', s > 0 && i !== 2 ? 'read' : null);
      f.at(t.x, floorHeight, t.z).pendant(floorHeight - 2.5, '#fff0cc');
    }
    // Bins with trays stacked on top.
    f.at(cx + side - 0.6, 0, front - 2.6, -Math.PI / 2).soft(1.3, 1.15, 0.6, 0, 0.58, 0, '#d8b98c', 'polished', 0.03);
    for (const x of [-0.32, 0.32]) f.box(0.42, 0.2, 0.01, x, 0.9, 0.304, '#1c1e20').box(0.42, 0.05, 0.012, x, 1.04, 0.306, hue);
    for (let i = 0; i < 7; i++) f.soft(0.4, 0.018, 0.28, 0, 1.17 + i * 0.02, 0, '#4a3428', 'polished', 0.009);
  } else if (kind === 'diner') {
    const vinyl = ['#b3202c', '#1f7f86', '#d98a2b'][seed % 3], chrome = '#dfe4e8';
    // Checkerboard floor.
    const nx = Math.floor(spanX), nz = Math.floor(D);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) f.at(cx - nx / 2 + i + 0.5, 0.006, -nz / 2 + k + 0.5).add(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), (i + k) % 2 ? '#f1eee6' : '#23252a', 'polished');
    kitchenLine(new Spot(f, cx, 0, back + 0.5).to(), 10);
    const bar = new Spot(f, cx, 0, back + 3);
    bar.to().soft(12, 0.94, 0.62, 0, 0.5, 0, vinyl, 'polished', 0.06).soft(12.2, 0.07, 0.92, 0, 1.02, 0.05, '#f4f1ea', 'polished', 0.035);
    for (let i = 0; i < 5; i++) f.soft(12.24, 0.018, 0.95, 0, 0.985 + i * 0.018 - 0.004, 0.05, i % 2 ? chrome : '#9aa3aa', 'metal', 0.008);
    for (const y of [0.18, 0.5, 0.82]) f.box(12, 0.035, 0.03, 0, y, 0.315, chrome, 'metal');
    for (let i = 0; i < 9; i++) {
      stool(bar.to(-5.2 + i * 1.3, 0, 1.0), vinyl, chrome);
      if ((i + seed) % 3 === 0) { person(cx - 5.2 + i * 1.3, 0.3, back + 4, Math.PI, 'read', true); plate(bar.to(), -5.2 + i * 1.3, 1.058, 0.22, i % 2 ? 3 : 1); cup(f, -5 + i * 1.3, 1.058, 0.16); }
      if (i % 3 === 1) bar.to().rod(0.028, 0.032, 0.13, -4.6 + i * 1.3, 1.12, 0, '#c8281e', 'polished', 12).rod(0.008, 0.026, 0.05, -4.6 + i * 1.3, 1.21, 0, '#c8281e', 'polished', 12).rod(0.026, 0.026, 0.09, -4.5 + i * 1.3, 1.1, 0, '#eef4f6', 'glass', 12).rod(0.027, 0.027, 0.02, -4.5 + i * 1.3, 1.155, 0, chrome, 'metal', 12);
    }
    // Cake dome and milkshake mixer.
    f.turned([[0, 1.06], [0.13, 1.06], [0.03, 1.09], [0.03, 1.16], [0.2, 1.18], [0.2, 1.19], [0, 1.19]], 4.7, 0, -0.1, '#eef4f6', 'polished', 24).add(new THREE.SphereGeometry(0.19, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(4.7, 1.19, -0.1), '#eef6f9', 'glass').rod(0.14, 0.14, 0.09, 4.7, 1.235, -0.1, '#d99bb0', 'matte', 22);
    f.soft(0.2, 0.5, 0.22, -5.4, 1.3, -0.1, '#9fd8c4', 'polished', 0.06).rod(0.045, 0.036, 0.17, -5.4, 1.16, 0.06, chrome, 'metal', 14);
    for (const x of [-2.4, 2.8]) person(cx + x, 0, back + 2, 0, 'serve', false, x > 0 ? '#f4f6f5' : vinyl);
    // Booths along the windows, chrome-edged tables.
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const t = new Spot(f, cx + s * (side - 1.35), 0, back + 6.6 + i * 2.55);
      if (t.z > front - 1.4) continue;
      booth(t.to(0, 0, -1), 2.1, vinyl, '#e9e4da');
      booth(t.to(0, 0, 1, Math.PI), 2.1, vinyl, '#e9e4da');
      pedestal(t.to(), chrome).soft(1.9, 0.05, 0.8, 0, 0.745, 0, '#f4f1ea', 'polished', 0.02).soft(1.92, 0.025, 0.82, 0, 0.745, 0, chrome, 'metal', 0.01);
      if ((i + (s > 0 ? 1 : 0)) % 3) { trayMeal(f, -0.4, 0.77, -0.18, vinyl); cup(f, 0.35, 0.77, 0.15); plate(f, 0.55, 0.77, 0.16, 3); person(t.x - 0.4, 0, t.z - 0.92, 0, 'read', true); person(t.x + 0.45, 0, t.z + 0.92, Math.PI, 'talk', true); }
      f.at(t.x, floorHeight, t.z).pendant(floorHeight - 2.1, '#fff0cc');
    }
    // Jukebox: arched cabinet, bubble tubes, title strips behind the glass.
    const arch = new THREE.Shape().moveTo(-0.45, 0).lineTo(0.45, 0).lineTo(0.45, 1.05).absarc(0, 1.05, 0.45, 0, Math.PI, false).lineTo(-0.45, 0);
    f.at(cx + 2.2, 0, back + 9.4, 0.2).add(new THREE.ExtrudeGeometry(arch, { depth: 0.55, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 18 }).translate(0, 0.05, -0.3), '#6b2b1d', 'polished');
    for (const [r, color] of [[0.42, '#ff9d2e'], [0.35, '#ff4d6d'], [0.28, '#8dffb0']] as const) f.add(new THREE.TorusGeometry(r, 0.025, 7, 26, Math.PI).translate(0, 1.1, 0.3), color, 'glow').rod(0.025, 0.025, 0.62, -r, 0.79, 0.3, color, 'glow', 7).rod(0.025, 0.025, 0.62, r, 0.79, 0.3, color, 'glow', 7);
    f.box(0.48, 0.3, 0.02, 0, 0.98, 0.3, '#ffe9b8', 'glow').box(0.5, 0.34, 0.03, 0, 0.36, 0.29, chrome, 'metal');
    for (let i = 0; i < 6; i++) f.box(0.42, 0.012, 0.024, 0, 0.25 + i * 0.045, 0.3, '#7a3020');
    person(cx + 2.4, 0, back + 10.5, Math.PI + 0.2, 'type');
    // Neon running round the cornice.
    for (const s of [-1, 1]) f.at(cx + s * side, 0, 0).rod(0.02, 0.02, 0.01, 0, 0, 0, chrome, 'metal', 4).box(0.05, 0.05, D - 0.8, 0, floorHeight - 0.5, 0, s > 0 ? '#ff5b7a' : '#5be3ff', 'glow');
  } else if (kind === 'library') {
    const wood = ['#5b3a24', '#7a5535', '#43302a'][seed % 3];
    for (let fl = 0; fl < floors; fl++) {
      const y = floorY[fl], cases = Math.floor((spanX - 1) / 2.45);
      // Shelved walls, tall as a ladder.
      for (let i = 0; i < cases; i++) if (fl || Math.abs(i - (cases - 1) / 2) > 1) f.at(cx + (i - (cases - 1) / 2) * 2.45, y, back + 0.2).shelves(2.4, 3.2, BOOKS, seed + i * 31 + fl, wood);
      for (const s of [-1, 1]) for (let i = 0; i < Math.floor((D - 6) / 2.45); i++) f.at(cx + s * (side - 0.2), y, back + 2.6 + i * 2.45, (-s * Math.PI) / 2).shelves(2.4, 3.2, BOOKS, seed + i * 17 + s * 7 + fl * 3, wood);
      // Stacks in ranks on either side, long tables down the middle.
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) for (const t of [-1, 1]) for (const u of [-1, 1]) f.at(cx + s * side * 0.6 + u * 1.22, y, back + 5.4 + i * 3.4 + t * 0.19, t > 0 ? 0 : Math.PI).shelves(2.4, 2.1, BOOKS, seed + i * 9 + s * 5 + t * 3 + u + fl * 11, wood);
      for (let i = 0; i < 3; i++) {
        const t = new Spot(f, cx, y, back + 8 + i * 6.2, Math.PI / 2);
        readingTable(f, t, 5.2, seed + i + fl * 2);
        for (const s of [-1, 1]) for (let k = 0; k < 4; k++) seat(t, -1.95 + k * 1.3, s * 1.05, s > 0 ? Math.PI : 0, '#5b2f2a', wood, (k * 3 + i + s + seed + fl) % 4 === 0 ? 'read' : null);
        f.at(cx, y + floorHeight - (fl === floors - 1 ? 0 : 0.2), t.z).chandelier(0.75, 1.3);
      }
      // Ladder leaning on the wall shelves.
      f.at(cx + side - 0.75, y, 1.2);
      for (const z of [-0.22, 0.22]) f.add(new THREE.CylinderGeometry(0.022, 0.022, 3.3, 8).rotateZ(-0.16).translate(0, 1.62, z), '#a8763f', 'polished');
      for (let i = 0; i < 10; i++) f.rod(0.001, 0.001, 0.001, 0, 0, 0, '#a8763f').box(0.05, 0.025, 0.44, -0.24 + i * 0.05, 0.3 + i * 0.3, 0, '#a8763f', 'polished');
    }
    f.at(cx, 0, back + 2.6).reception(5.6, wood, '#d9c7a3');
    f.at(cx, 0, back + 0.05).box(6.6, 3.2, 0.12, 0, 1.6, 0, wood, 'polished').sign('QUIET PLEASE', 2.4, 0.6, 0, 2.5, 0.075);
    for (const x of [-1.6, 1.4]) person(cx + x, 0, back + 1.6, 0, x > 0 ? 'type' : 'talk', false, '#5b4636');
    for (const s of [-1, 1]) f.loungeGroup('#4c6350', '#6d2f2a', cx + s * side * 0.6, 0, front - 3.4, Math.PI);
    person(cx - side * 0.6, 0, front - 2, Math.PI, 'read', true);
    person(cx + side * 0.6 + 0.6, 0, back + 7.1, 0, 'read');
  } else {
    // Museum: a skeleton holds the ground floor, sculpture and cases ring it, paintings go upstairs.
    f.at(cx, 0, 0.6).soft(13, 0.3, 4.6, 0, 0.15, 0, '#cbc4b6', 'polished', 0.04).box(12.6, 0.02, 4.2, 0, 0.31, 0, '#8a7a60');
    skeleton(f.at(cx - 0.4, 0.32, 0.6), Math.min(10.5, floorHeight * 1.5));
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; f.at(cx, 0, 0.6).add(new THREE.DodecahedronGeometry(0.1 + (i % 4) * 0.05).scale(1.4, 0.6, 1).translate(Math.cos(a) * 5.9, 0.34, Math.sin(a) * 1.85), ['#8f7f66', '#a5957a', '#7a6c56'][i % 3]); }
    const posts: Array<[number, number]> = [];
    for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) posts.push([-7.2 + i * 2.4, s * 3]);
    for (const [x, z] of posts) f.at(cx + x, 0, 0.6 + z).turned([[0, 0], [0.15, 0], [0.155, 0.03], [0.025, 0.06], [0.022, 0.9], [0.045, 0.94], [0, 0.98]], 0, 0, 0, '#c79a4b', 'metal', 14);
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) f.at(cx - 6 + i * 2.4, 0, 0.6 + s * 3).add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1.2, 0.88, 0), new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(1.2, 0.88, 0)), 12, 0.022, 6), '#7a1f2a', 'fabric');
    for (let fl = 0; fl < floors; fl++) {
      const n = 6;
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const z = -D / 2 + 3.4 + i * ((D - 6.8) / (n - 1));
        exhibit(f.at(cx + s * (side - 2.6), floorY[fl], z, (-s * Math.PI) / 2), (i * 2 + fl + (s > 0 ? 1 : 0) + seed) % 5, i + seed);
        f.at(cx + s * (side - 2.6), floorY[fl] + floorHeight - 0.3, z).rod(0.05, 0.08, 0.2, 0, 0, 0, '#23262a', 'metal', 12).add(new THREE.CircleGeometry(0.07, 14).rotateX(Math.PI / 2).translate(0, -0.105, 0), '#fff1d2', 'glow');
      }
      for (const z of fl ? [-D * 0.2, D * 0.05, D * 0.28] : [-D * 0.3, D * 0.3]) f.at(cx, floorY[fl], z).bench(2.4, '#3a2e26');
      person(cx + side - 4.2, floorY[fl], -D * 0.2, Math.PI / 2, 'read');
      person(cx - side + 4.2, floorY[fl], D * 0.16, -Math.PI / 2, 'talk');
      if (fl) person(cx, floorY[fl], -D * 0.2, 0, 'read', true);
    }
    f.at(cx + 5, 0, front - 3.6, Math.PI).reception(3.6, '#ded8cb', '#5a4a38');
    person(cx + 5, 0, front - 2.7, Math.PI, 'talk', false, '#23262a');
    person(cx - 1.5, 0, 5, Math.PI, 'talk');
    for (const s of [-1, 1]) f.at(cx + s * (side - 0.9), 0, front - 1.2).plant(2.4, seed + s, '#3a3f44');
  }
  return people;
}

import * as THREE from 'three';
import type { AlienKind } from './alienModels';
import { limb } from './alienWorlds';
import { CORE_FOG_GLSL, coreUniforms } from './renderCore';
import { block, flat, lathe, Site, type Colors, type Rand } from './townParts';

/**
 * What a people builds once it has cities: one landmark that can be told from any other across a plain,
 * a railway on stilts, ships as long as a street, and signs made of light.
 */

const TAU = Math.PI * 2, { sin, cos, PI } = Math;
export interface Moving { geometry: THREE.BufferGeometry; at: readonly [number, number, number]; /** Turns about this axis, radians a second. */ axis: THREE.Vector3; speed: number; /** Metres up and down. */ bob: number }
export interface Wonder { geometry: THREE.BufferGeometry; tall: number; moving: Moving[] }

const ring = (r: number, tube: number, sides = 6, steps = 72) => new THREE.TorusGeometry(r, tube, sides, steps).rotateX(PI / 2);

/** All about two hundred metres tall and no wider at the foot than a square between streets. */
const WONDERS: Record<AlienKind, (site: () => Site, c: Colors, rand: Rand) => Wonder> = {
  /** A needle that carries a model of the heavens: three rings, each turning its own way round a small sun. */
  threll(site, c) {
    const s = site().add(lathe([[12, -6], [9.4, 0], [6.4, 9], [4.4, 36], [3.1, 92], [2.6, 128], [5.2, 134], [5.4, 137], [1.5, 138.5], [0, 138.5]], 28), c.wall, c.pale)
      .add(lathe([[0, 155], [1.6, 156], [2.2, 160], [1, 176], [0.3, 208], [0, 212]], 14), c.trim, c.pale);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      s.add(block(0.9, 74, 9, 0.16), c.pale, c.wall, sin(a) * 6.4, -3, cos(a) * 6.4, a).add(limb([[sin(a) * 4.6, 134, cos(a) * 4.6], [sin(a) * 9, 144, cos(a) * 9], [sin(a) * 1.4, 157, cos(a) * 1.4]], 0.5, 0.3, 6, 12), c.trim);
      s.add(new THREE.BoxGeometry(0.5, 112, 0.5).rotateX(-0.0125), c.glow, c.glow, sin(a + 0.5) * 3.95, 68, cos(a + 0.5) * 3.95, a + 0.5, 1.5);
    }
    for (const [y, r] of [[34, 9.5], [62, 7.6], [88, 6.2], [110, 5]]) s.add(lathe([[r * 0.42, y - 3], [r, y - 0.4], [r, y + 0.3], [r * 0.9, y + 0.4], [r * 0.4, y + 0.4]], 30), c.dark, c.trim).add(ring(r * 0.94, 0.16, 5, 48), c.glow, c.glow, 0, y - 0.5, 0, 0, 2).panes(r * 0.42, y + 2.2, 12, 0.8, 1.5);
    s.add(new THREE.SphereGeometry(5.2, 28, 18), c.glow, c.glow, 0, 147, 0, 0, 1.25);
    const moving = [36, 28, 20].map((r, i): Moving => {
      const h = site().add(new THREE.TorusGeometry(r, 0.95 - i * 0.12, 8, 110).scale(1, 1, 1.9), c.trim, c.pale).add(new THREE.TorusGeometry(r - 1, 0.2, 5, 110), c.glow, c.glow, 0, 0, 0, 0, 2.2);
      for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU, big = k % 9 === 0; h.add(new THREE.BoxGeometry(big ? 2.2 : 0.7, big ? 3.4 : 1.8, big ? 4.6 : 2.6).rotateZ(-a).translate(sin(a) * r, cos(a) * r, 0), big ? c.dark : c.pale); if (big) h.add(new THREE.SphereGeometry(1.1, 12, 8), c.glow, c.glow, sin(a) * (r + 2), cos(a) * (r + 2), 0, 0, 1.8); }
      return { geometry: h.whole(), at: [0, 147, 0], axis: new THREE.Vector3([1, 0.3, 0][i], [0.35, 1, 0.5][i], [0, 0.2, 1][i]).normalize(), speed: [0.11, -0.17, 0.24][i], bob: 0 };
    });
    return { geometry: s.whole(), tall: 212, moving };
  },
  /** One stone, cut into courses that have not touched each other since. */
  korrim(site, c, rand) {
    const s = site(), odd = site(), even = site();
    for (let i = 0; i < 4; i++) s.add(flat(new THREE.CylinderGeometry(11.6 - i * 1.5, 12 - i * 1.5, 3.2, 8)), i % 2 ? c.wall : c.pale, c.wall, 0, i * 3 - 1.2, 0, i * 0.2);
    let y = 14;
    for (let i = 0; i < 9; i++) {
      const h = 13 + rand() * 11, low = [7, 8.6, 10.5, 12.5, 13.6, 13, 11, 8, 4.6][i], high = [8.6, 10.5, 12.5, 13.6, 13, 11, 8, 4.6, 0.4][i], part = i % 2 ? odd : even;
      part.add(flat(new THREE.CylinderGeometry(high, low, h, 6, 3)), c.wall, i % 3 ? c.wall : c.pale, 0, y + h / 2, 0, i * 0.1);
      // Script cut deep into every face, lit from inside.
      for (let f = 0; f < 6; f++) for (let k = 0; k < 5; k++) { const a = (f / 6) * TAU + i * 0.1 + PI / 6, r = ((low + high) / 2) * 0.872; if (rand() < 0.62) part.add(new THREE.BoxGeometry(0.5 + rand() * 2.4, 0.34, 0.5), c.glow, c.glow, sin(a) * r, y + h * (0.24 + k * 0.13), cos(a) * r, a, 1.7); }
      part.add(new THREE.CylinderGeometry(high * 0.72, high * 0.72, 0.5, 24), c.glow, c.glow, 0, y + h + 0.3, 0, 0, 1.2);
      y += h + 3.4;
    }
    s.add(new THREE.CylinderGeometry(1.1, 2.4, y - 16, 10), c.glow, c.glow, 0, y / 2 + 4, 0, 0, 1.25);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.3; s.add(block(2.6, 34 + (i % 2) * 14, 1.7, 0.42).rotateX(0.09), c.pale, c.wall, sin(a) * 10.4, 0, cos(a) * 10.4, a).add(new THREE.BoxGeometry(0.35, 26, 0.3).rotateX(0.09), c.glow, c.glow, sin(a) * 11.9, 15, cos(a) * 11.9, a, 1.7); }
    const up = new THREE.Vector3(0, 1, 0);
    return { geometry: s.whole(), tall: y, moving: [{ geometry: odd.whole(), at: [0, 0, 0], axis: up, speed: 0.05, bob: 0.9 }, { geometry: even.whole(), at: [0, 0, 0], axis: up, speed: -0.035, bob: -0.9 }] };
  },
  /** Something from a warm sea, as large as a hill, held up by three strands of its own. */
  vesh(site, c) {
    const s = site(), bell = site(), hems = site(), top = 142;
    for (let k = 0; k < 3; k++) {
      const strand = (r: number, off: number, wide: number, to: number) => limb(Array.from({ length: 15 }, (_, i): [number, number, number] => { const u = i / 14, a = off + (k / 3) * TAU + u * 7, d = r * (1 - 0.62 * sin(u * PI)) * (1 - u * 0.5); return [sin(a) * d, u * top - 5, cos(a) * d]; }), wide, to, 9, 70);
      s.add(strand(10.5, 0, 1.7, 0.8), c.trim, c.pale).add(strand(11.4, 0.3, 0.34, 0.25), c.glow, c.glow, 0, 0, 0, 0, 1.8);
    }
    for (let i = 0; i < 9; i++) { const u = (i + 1) / 10, r = 4.4 + 2.4 * cos(u * PI * 2); s.add(lathe([[0.6, -2.4], [r, -0.6], [r * 1.05, 0.2], [r * 0.7, 1.8], [0.6, 2.8]], 22), c.wall, c.pale, 0, u * top - 5).panes(r * 0.95, u * top - 4.2, 10, 0.9, 0.9); }
    // The bell: scalloped along its edge, ribbed, and lit from below.
    const dome = new THREE.SphereGeometry(48, 72, 22, 0, TAU, 0, PI * 0.56).scale(1, 0.62, 1), at = dome.attributes.position;
    for (let i = 0; i < at.count; i++) { const x = at.getX(i), z = at.getZ(i), a = Math.atan2(x, z), low = Math.max(0, 1 - (at.getY(i) + 6) / 26), k = 1 + 0.07 * low * cos(a * 16) + 0.012 * cos(a * 48); at.setXYZ(i, x * k, at.getY(i) - low * low * 5 * Math.abs(cos(a * 8)), z * k); }
    dome.computeVertexNormals();
    bell.add(dome, c.cloth, c.pale).add(new THREE.SphereGeometry(13, 24, 12).scale(1, 0.8, 1), c.glow, c.glow, 0, 4, 0, 0, 1.6);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; bell.add(limb(Array.from({ length: 8 }, (_, k): [number, number, number] => { const u = 0.1 + (k / 7) * 1.62; return [sin(a) * sin(u) * 48.7, cos(u) * 30.3, cos(a) * sin(u) * 48.7]; }), 0.55, 0.3, 5, 18), c.glow, c.glow, 0, 0, 0, 0, 1.3); }
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU, long = 46 + ((i * 7) % 5) * 9, r = i % 2 ? 44 : 30, p = Array.from({ length: 7 }, (_, k): [number, number, number] => { const u = k / 6, w = a + 0.22 * sin(u * 5 + i); return [sin(w) * r * (1 - 0.32 * u), -u * long, cos(w) * r * (1 - 0.32 * u)]; });
      hems.add(limb(p, i % 2 ? 0.7 : 0.4, 0.09, 6, 20), i % 2 ? c.trim : c.pale, c.cloth).add(new THREE.SphereGeometry(i % 2 ? 1 : 0.6, 10, 7), c.glow, c.glow, ...p[6], 0, 2.2);
    }
    const up = new THREE.Vector3(0, 1, 0), high: [number, number, number] = [0, top + 6, 0];
    return { geometry: s.whole(), tall: top + 38, moving: [{ geometry: bell.whole(), at: high, axis: up, speed: 0.02, bob: 3 }, { geometry: hems.whole(), at: high, axis: up, speed: -0.03, bob: 3.6 }] };
  },
  /** A hive of round halls, every generation building on the roofs of the last. */
  ombari(site, c, rand) {
    const s = site(), halls: Array<[x: number, y: number, z: number, r: number]> = [[0, 6, 0, 11.5]];
    for (let i = 1, y = 6, r = 11.5; i < 9; i++) { const q = [10.5, 13.5, 12, 15, 11, 9.5, 7.5, 5.5][i - 1], a = i * 2.2; y += (r + q) * 0.74; r = q; halls.push([sin(a) * q * 0.42, y, cos(a) * q * 0.42, q]); }
    for (const [x, y, z, r] of halls) {
      s.add(new THREE.SphereGeometry(r, 34, 20).scale(1, 0.86, 1), c.wall, c.pale, x, y, z).panes(r * 0.985, y + r * 0.1, 18, 1.1, 1.6, x, z, 0.85).panes(r * 0.9, y + r * 0.42, 13, 0.9, 1.1, x, z, 0.8).panes(r * 0.93, y - r * 0.32, 14, 0.9, 1.1, x, z, 0.8);
      s.add(ring(r * 1.03, 0.34, 6, 60), c.trim, c.trim, x, y - r * 0.12, z).add(ring(r * 0.83, 0.22, 5, 48), c.glow, c.glow, x, y + r * 0.6, z, 0, 1.6);
      // A shelf for craft to land on, and balconies.
      const a = rand() * TAU, w = r * 0.42; s.add(new THREE.CylinderGeometry(w, w * 0.4, 1.4, 24), c.dark, c.trim, x + sin(a) * (r + w * 0.7), y - r * 0.1, z + cos(a) * (r + w * 0.7)).add(ring(w * 0.92, 0.14, 5, 30), c.glow, c.glow, x + sin(a) * (r + w * 0.7), y - r * 0.1 + 0.8, z + cos(a) * (r + w * 0.7), 0, 2);
    }
    const last = halls[8], end = last[1] + last[3];
    // A ramp winds up round all of it.
    const way = (out: number, lift: number) => Array.from({ length: 56 }, (_, i): [number, number, number] => { const u = i / 55, y = u * end * 0.94, a = u * TAU * 5.5, h = halls.reduce((b, o) => (Math.abs(o[1] - y) < Math.abs(b[1] - y) ? o : b)), d = Math.sqrt(Math.max(0, h[3] ** 2 - ((y - h[1]) / 0.86) ** 2)) + 1.6 + out; return [h[0] + sin(a) * d, y + lift, h[2] + cos(a) * d]; });
    s.add(limb(way(0, 0), 0.85, 0.6, 6, 300), c.trim, c.pale).add(limb(way(0.8, 0.5), 0.16, 0.14, 4, 300), c.glow, c.glow, 0, 0, 0, 0, 1.6);
    s.add(limb([[last[0], end - 2, last[2]], [0, end + 14, 0], [0, end + 30, 0]], 1.4, 0.5, 10, 12), c.metal, c.pale);
    const wheel = site().add(new THREE.SphereGeometry(2.6, 18, 12), c.glow, c.glow, 0, 0, 0, 0, 2.2).add(ring(15, 0.5, 7, 80), c.trim, c.pale);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; wheel.add(limb([[0, 0, 0], [sin(a) * 8, 1.6, cos(a) * 8], [sin(a) * 15, 0, cos(a) * 15]], 0.42, 0.3, 6, 8), c.metal).add(new THREE.SphereGeometry(4.6, 22, 8, 0, TAU, 0, 0.95).rotateX(-1.1), c.pale, c.trim, sin(a) * 17, 0, cos(a) * 17, a).add(new THREE.SphereGeometry(0.8, 10, 8), c.glow, c.glow, sin(a) * 20, 1.4, cos(a) * 20, 0, 2.4); }
    return { geometry: s.whole(), tall: end + 34, moving: [{ geometry: wheel.whole(), at: [0, end + 30, 0], axis: new THREE.Vector3(0, 1, 0), speed: 0.2, bob: 0 }] };
  },
  /** Three great caps on one root, grown and not built; light runs along the gills. */
  sporrel(site, c) {
    const s = site(), dust = site();
    for (const [x, z, y, r, thick] of [[0, 0, 172, 46, 6.4], [26, 14, 118, 31, 4.4], [-20, 24, 80, 23, 3.5], [8, -28, 52, 16, 2.7]]) {
      const stem = limb([[x * 0.12, -5, z * 0.12], [x * 0.3, y * 0.3, z * 0.3 + 3], [x * 0.75, y * 0.68, z * 0.75], [x, y + r * 0.1, z]], thick * 1.35, thick * 0.55, 18, 40), at = stem.attributes.position;
      // Long fibres twist round every stem.
      for (let i = 0; i < at.count; i++) { const n = stem.attributes.normal, k = 0.35 * sin((i % 19) * 1.98 + at.getY(i) * 0.12); at.setXYZ(i, at.getX(i) + n.getX(i) * k, at.getY(i), at.getZ(i) + n.getZ(i) * k); }
      stem.computeVertexNormals();
      s.add(stem, c.wall, c.pale).add(lathe([[thick * 0.6, 0.2], [r * 0.5, 0.19], [r * 0.97, 0.02], [r, -0.05], [r * 0.98, 0.04], [r * 0.82, 0.2], [r * 0.5, 0.35], [r * 0.2, 0.43], [0, 0.45]].map(([d, h]): [number, number] => [d, h * r]), 56), c.leaf[0], c.leaf[1], x, y, z);
      s.add(lathe([[thick * 0.6, r * 0.17], [r * 0.5, r * 0.16], [r * 0.95, r * 0.0]], 40), c.glow, c.glow, x, y - 0.3, z, 0, 0.25);
      for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; s.add(new THREE.BoxGeometry(0.18, r * 0.075, r * 0.86).rotateX(0.2), c.glow, c.glow, x + sin(a) * r * 0.53, y + r * 0.075, z + cos(a) * r * 0.53, a, i % 4 ? 0.7 : 2.2); }
      s.add(ring(thick * 1.5, thick * 0.34, 8, 36), c.pale, c.trim, x * 0.86, y * 0.8, z * 0.86);
      for (let i = 0; i < 26; i++) { const a = i * 2.4, u = 0.25 + 0.6 * ((i * 0.37) % 1), h = u < 0.5 ? 0.43 - u * 0.16 : 0.35 - (u - 0.5) * 0.47; s.add(new THREE.SphereGeometry(r * (0.02 + 0.03 * ((i * 0.61) % 1)), 10, 6).scale(1, 0.45, 1), c.glow, c.pale, x + sin(a) * r * u, y + r * h, z + cos(a) * r * u, 0, 0.9); }
    }
    for (let i = 0; i < 90; i++) { const a = i * 2.4, d = 14 + 44 * ((i * 0.618) % 1); dust.add(new THREE.OctahedronGeometry(0.3 + 0.3 * ((i * 0.37) % 1), 0), c.glow, c.glow, sin(a) * d, ((i * 0.77) % 1) * 150, cos(a) * d, 0, 2); }
    return { geometry: s.whole(), tall: 193, moving: [{ geometry: dust.whole(), at: [0, 10, 0], axis: new THREE.Vector3(0, 1, 0), speed: 0.03, bob: 8 }] };
  },
};
export function buildWonder(people: AlienKind, c: Colors, rand: Rand): Wonder {
  const wonder = WONDERS[people](() => new Site(rand, c), c, rand);
  // Only the shaft can be walked into or hit; what spreads overhead is open air.
  wonder.geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-9, -6, -9), new THREE.Vector3(9, wonder.tall * 0.7, 9));
  return wonder;
}

/** A railway on stilts round the city, and one car of its trains. */
export function buildRail(r: number, c: Colors, floor: (x: number, z: number) => number, y: number): { track: THREE.BufferGeometry; car: THREE.BufferGeometry } {
  const s = new Site(Math.random, c), n = 28;
  s.add(lathe([[r - 1.5, -0.5], [r + 1.5, -0.5], [r + 1.7, 0.3], [r + 1.2, 0.35], [r - 1.2, 0.35], [r - 1.7, 0.3], [r - 1.5, -0.5]], 128), c.dark, c.trim, 0, y, 0);
  for (const d of [-1.72, 1.72]) s.add(ring(r + d, 0.13, 4, 150), c.glow, c.glow, 0, y, 0, 0, 1.9);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, x = sin(a) * r, z = cos(a) * r, foot = floor(x, z) - 2, P = (d: number, h: number): [number, number, number] => [sin(a) * (r + d), h, cos(a) * (r + d)];
    s.add(limb([P(0, foot), P(0, y - 7), P(1.7, y - 0.6)], 0.75, 0.4, 8, 10), c.wall, c.pale).add(limb([P(0, y - 8), P(-0.4, y - 4), P(-1.7, y - 0.6)], 0.55, 0.36, 7, 8), c.pale).add(ring(1.05, 0.14, 4, 16), c.glow, c.glow, x, foot + 5, z, 0, 1.4);
  }
  const car = new Site(Math.random, c).add(new THREE.CapsuleGeometry(1.35, 8.6, 6, 16).rotateX(PI / 2), c.wall, c.pale, 0, 2.1).add(new THREE.BoxGeometry(2.76, 0.75, 8), c.glow, c.glow, 0, 2.45, 0, 0, 1.3).add(new THREE.BoxGeometry(2.3, 0.4, 9), c.dark, c.trim, 0, 0.8);
  return { track: s.whole(), car: car.whole() };
}

/** A ship longer than the streets it hangs over, with lit decks and a ring that keeps it up. */
export function buildCruiser(people: AlienKind, c: Colors): THREE.BufferGeometry {
  const s = new Site(Math.random, c), round = people === 'vesh' || people === 'sporrel', sides = round ? 28 : people === 'korrim' ? 6 : 10;
  const hull = lathe([[0, -64], [3, -62], [7, -50], [10.5, -26], [12, 6], [10, 34], [6.5, 52], [6, 58], [0, 58]], sides).rotateX(PI / 2).scale(1.55, 0.72, 1);
  s.add(round ? hull : flat(hull), c.wall, c.pale).add(lathe([[0, -40], [5, -36], [6.6, -10], [5, 18], [0, 26]], 16).rotateX(PI / 2).scale(1.1, 0.8, 1), c.trim, c.pale, 0, 7.6, 4);
  for (const side of [-1, 1]) {
    for (let deck = 0; deck < 3; deck++) for (let k = 0; k < 22; k++) { if ((k * 7 + deck * 5) % 6 === 0) continue; const z = -34 + k * 3.2, w = Math.sqrt(1 - ((z - 2) / 74) ** 2); s.add(new THREE.BoxGeometry(0.5, 0.7, 1.8), c.glow, c.glow, side * (18.1 - deck * deck * 1.15) * w, 0.4 + deck * 2.1, z, 0, 1.5); }
    s.add(flat(new THREE.BoxGeometry(26, 0.9, 22).translate(side * 13, 0, 0)), c.trim, c.wall, side * 13, -1, 26, side * -0.32).add(new THREE.CapsuleGeometry(2.6, 20, 5, 14).rotateX(PI / 2), c.dark, c.metal, side * 34, -1, 33).add(new THREE.CylinderGeometry(2.2, 2.2, 0.6, 18).rotateX(PI / 2), c.glow, c.glow, side * 34, -1, 46, 0, 3);
  }
  s.add(ring(17, 1, 8, 56).scale(1, 1, 1.5), c.dark, c.metal, 0, -8, 0).add(ring(16.4, 0.4, 5, 56).scale(1, 1, 1.5), c.glow, c.glow, 0, -8.7, 0, 0, 2.6);
  for (const x of [-5, 0, 5]) s.add(new THREE.CylinderGeometry(1.8, 1.8, 0.6, 16).rotateX(PI / 2), c.glow, c.glow, x, 0, 58.4, 0, 3);
  s.add(limb([[0, 11, 8], [0, 22, 14], [0, 27, 26]], 1, 0.2, 7, 8), c.trim).add(new THREE.SphereGeometry(0.7, 8, 6), c.glow, c.glow, 0, 27, 26, 0, 3);
  // Nose toward +z, as the skiffs have it.
  return s.whole().rotateY(PI);
}

/** Notices in light over the streets, in letters of the people who live there. */
export function createHolograms(at: ReadonlyArray<readonly [x: number, y: number, z: number, yaw: number, size: number]>, people: AlienKind, colors: readonly [string, string], uTime: { value: number }): THREE.InstancedMesh {
  const round = { vesh: 1, sporrel: 0.8, threll: 0.55, ombari: 0.3, korrim: 0 }[people];
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { ...coreUniforms, tfTime: uTime, uA: { value: new THREE.Color(colors[0]) }, uB: { value: new THREE.Color(colors[1]) } },
    vertexShader: `varying vec2 vUv; varying float vSeed; varying vec3 vWorld;
      void main() { vUv = uv; vSeed = fract( instanceMatrix[ 3 ].x * 0.137 + instanceMatrix[ 3 ].z * 0.291 ); vec4 p = modelMatrix * instanceMatrix * vec4( position, 1.0 ); vWorld = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `varying vec2 vUv; varying float vSeed; varying vec3 vWorld; uniform float tfTime; uniform vec3 uA, uB;
      ${CORE_FOG_GLSL}
      float h1( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      // One letter: strokes of its own on a small grid, the same on both sides.
      float glyph( vec2 p, float own, float soft ) {
        p.x = abs( p.x - 0.5 ) * 2.0; float ink = 0.0;
        for ( int i = 0; i < 3; i++ ) { float k = float( i ), a = h1( vec2( own, k ) ), b = h1( vec2( own + 3.7, k ) ); vec2 c = vec2( a * 0.6, 0.18 + 0.32 * k + 0.1 * b ), d = p - c;
          float bar = a > 0.5 ? max( abs( d.x ) - 0.34 - b * 0.2, abs( d.y ) - 0.045 ) : max( abs( d.x ) - 0.07, abs( d.y ) - 0.2 ), loop = abs( length( d ) - 0.13 - b * 0.12 ) - 0.04;
          ink = max( ink, 1.0 - smoothstep( -soft, soft, mix( bar, loop, step( h1( vec2( own, k + 9.0 ) ), ${round.toFixed(2)} ) ) ) ); }
        return ink * step( p.x, 0.92 ); }
      void main() {
        float page = floor( tfTime * 0.11 + vSeed * 7.0 ), turn = fract( tfTime * 0.11 + vSeed * 7.0 ), n = 3.0 + floor( vSeed * 3.0 );
        vec2 g = vec2( vUv.x * n, vUv.y * n * 1.7 ), id = floor( g ), f = fract( g ); float soft = max( fwidth( g.x ), 0.03 );
        // Close enough to read it is made of letters; from across the town, a patch of light.
        float ink = mix( glyph( ( f - 0.12 ) / 0.76, h1( id + page * 17.0 + vSeed * 91.0 ) * 97.0, soft ), 0.3, smoothstep( 0.25, 0.7, soft ) );
        float head = step( n * 1.7 - 2.0, id.y ), drawn = smoothstep( 0.0, 0.02, turn * 6.0 - ( 1.0 - vUv.y ) ) * smoothstep( 0.0, 0.04, 1.0 - turn );
        vec2 e = min( vUv, 1.0 - vUv ); float frame = 1.0 - smoothstep( 0.006, 0.006 + fwidth( vUv.x ) * 1.5, min( e.x, e.y * 1.7 ) );
        float line_ = 0.86 + 0.14 * sin( vUv.y * 240.0 + tfTime * 9.0 ), band = exp( -pow( ( vUv.y - fract( tfTime * 0.17 + vSeed ) ) * 14.0, 2.0 ) );
        vec3 c = mix( uA, uB, head ) * ( ink * drawn * ( 1.3 + head ) + frame * 0.9 + 0.05 + band * 0.12 ) * line_;
        float far = length( vWorld - cameraPosition );
        gl_FragColor = vec4( c * exp( -far * 0.0016 ) * smoothstep( 1.0, 5.0, far ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1.7), material, at.length), d = new THREE.Object3D();
  at.forEach(([x, y, z, yaw, size], i) => { d.position.set(x, y, z); d.rotation.set(0, yaw, 0); d.scale.setScalar(size); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); });
  mesh.computeBoundingSphere();
  mesh.renderOrder = 4;
  return mesh;
}

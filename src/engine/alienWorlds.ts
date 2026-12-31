import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { palette, RULED_GALAXY, stream, type AlienWorld, type WorldKind } from './galaxyMap';
import { ridged } from './rockForms';
import { craters, fbm, noise2 } from './worldRelief';
import type { World } from './planetSurface';
import { settlementOf } from './settlements';

/**
 * The ground, plants and landmarks of worlds that exist only as a seed. Each kind has its own way of
 * making land; the seed sets its scale, colours, growth and what stands at the landing site.
 */
const { smoothstep } = THREE.MathUtils;

/** One sort of plant or growth, scattered over the land. */
export interface Growth {
  geometry: THREE.BufferGeometry;
  /** Number on a near stretch of ground, and typical size as a multiple of the model. */
  count: number;
  size: number;
  /** Sideways travel of the tops in the wind, in metres. */
  sway: number;
  /** Bare rock: bedded and grained by the shader. */
  stone?: boolean;
  /** Lowest ground it grows on. */
  above?: number;
}

type Shade = readonly [color: string, glow: number];
/** Paints a piece in one colour, shading to a second toward its top; `glow` is light of its own. */
export function paint(geometry: THREE.BufferGeometry, [low, lowGlow]: Shade, [high, highGlow]: Shade): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, at = g.attributes.position;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!, a = new THREE.Color(low), b = new THREE.Color(high), c = new THREE.Color();
  const colors = new Float32Array(at.count * 3), glow = new Float32Array(at.count);
  for (let i = 0; i < at.count; i++) {
    const t = (at.getY(i) - min.y) / Math.max(1e-4, max.y - min.y);
    c.copy(a).lerp(b, t);
    colors.set([c.r, c.g, c.b], i * 3);
    glow[i] = lowGlow + (highGlow - lowGlow) * t;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
  g.deleteAttribute('uv');
  return g;
}
export const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const whole = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return whole;
};
/** A plain copy for the distance: corners within `cell` metres of each other become one, and what collapses goes. */
export function coarsen(geometry: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const at = geometry.attributes.position, sums = new Map<string, [x: number, y: number, z: number, n: number]>(), keys: string[] = [];
  for (let i = 0; i < at.count; i++) {
    const key = `${Math.round(at.getX(i) / cell)},${Math.round(at.getY(i) / cell)},${Math.round(at.getZ(i) / cell)}`, sum = sums.get(key);
    keys.push(key);
    if (sum) { sum[0] += at.getX(i); sum[1] += at.getY(i); sum[2] += at.getZ(i); sum[3]++; } else sums.set(key, [at.getX(i), at.getY(i), at.getZ(i), 1]);
  }
  const kept: number[] = [], seen = new Set<string>();
  for (let i = 0; i < at.count; i += 3) {
    const [a, b, c] = [keys[i], keys[i + 1], keys[i + 2]], id = [a, b, c].sort().join('|');
    if (a === b || b === c || a === c || seen.has(id)) continue;
    seen.add(id);
    kept.push(i, i + 1, i + 2);
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geometry.attributes)) {
    const from = geometry.attributes[name], size = from.itemSize, data = new Float32Array(kept.length * size);
    kept.forEach((v, i) => { for (let k = 0; k < size; k++) data[i * size + k] = name === 'position' ? sums.get(keys[v])![k] / sums.get(keys[v])![3] : from.array[v * size + k]; });
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  return out;
}
/** A tapering stem through some points. */
export function limb(points: [number, number, number][], r0: number, r1: number, sides = 6, steps = 7): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), g = new THREE.TubeGeometry(curve, steps, 1, sides, false), at = g.attributes.position, c = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    const t = Math.floor(i / (sides + 1)) / steps;
    curve.getPointAt(t, c);
    p.fromBufferAttribute(at, i).sub(c).multiplyScalar(r0 + (r1 - r0) * t).add(c);
    at.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

function capTree(rand: () => number, stem: string, cap: string, light: string): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], stalks = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < stalks; i++) {
    const h = (4 + rand() * 4) * (i ? 0.55 : 1), a = rand() * 6.28, lean = i ? 1.6 : 0.5, x = Math.cos(a) * lean, z = Math.sin(a) * lean, r = h * (0.32 + rand() * 0.2);
    parts.push(paint(limb([[x * 0.15, -0.3, z * 0.15], [x * 0.3, h * 0.45, z * 0.3], [x, h, z]], h * 0.075, h * 0.035, 7), [stem, 0], [stem, 0.05]));
    const top = [new THREE.Vector2(0.01, 0.42), new THREE.Vector2(0.4, 0.38), new THREE.Vector2(0.75, 0.24), new THREE.Vector2(0.97, 0.02), new THREE.Vector2(1, -0.07), new THREE.Vector2(0.93, -0.06), new THREE.Vector2(0.5, 0.07), new THREE.Vector2(0.06, 0.1)].reverse();
    parts.push(paint(new THREE.LatheGeometry(top, 20).scale(r, r, r).translate(x, h, z), [light, 0.5], [cap, 0.03]));
  }
  return merge(parts);
}
function spires(rand: () => number, low: string, high: string): THREE.BufferGeometry {
  return merge(Array.from({ length: 5 + Math.floor(rand() * 4) }, (_, i) => {
    const h = i ? 1 + rand() * 3 : 4.5 + rand() * 2.5, r = h * (0.09 + rand() * 0.06), a = rand() * 6.28, lean = i ? 0.25 + rand() * 0.4 : rand() * 0.12;
    const g = merge([new THREE.CylinderGeometry(r * 0.8, r, h * 0.8, 6, 1).toNonIndexed(), new THREE.ConeGeometry(r * 0.8, h * 0.2, 6).translate(0, h * 0.5, 0).toNonIndexed()]).translate(0, h * 0.36, 0);
    g.computeVertexNormals();
    return paint(g.rotateX(lean).rotateY(a).translate(Math.sin(a) * lean * 0.9, 0, Math.cos(a) * lean * 0.9), [low, 0.02], [high, 0.34]);
  }));
}
function frondTree(rand: () => number, stem: string, leaf: string, tip: string): THREE.BufferGeometry {
  const h = 6 + rand() * 7, bend = 0.6 + rand() * 1.6, parts = [paint(limb([[0, -0.3, 0], [bend * 0.3, h * 0.5, 0], [bend, h, 0]], 0.32, 0.14, 7), [stem, 0], [stem, 0])];
  const count = 9 + Math.floor(rand() * 5), droop = 0.5 + rand() * 0.9;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * 6.28 + rand() * 0.3, long = 3 + rand() * 1.4, g = new THREE.PlaneGeometry(1, long, 2, 6).rotateX(-Math.PI / 2).translate(0, 0, long / 2), at = g.attributes.position;
    for (let k = 0; k < at.count; k++) {
      const t = at.getZ(k) / long, x = at.getX(k) * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) * 0.95;
      at.setXYZ(k, x, Math.abs(x) * 0.35 + long * (0.42 * t - (0.42 + droop * 0.5) * t * t), t * long * (1 - 0.18 * t));
    }
    g.computeVertexNormals();
    parts.push(paint(g.rotateY(a).translate(bend, h, 0), [tip, 0.1], [leaf, 0]));
  }
  return merge(parts);
}
function coral(rand: () => number, low: string, high: string): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const grow = (x: number, y: number, z: number, dx: number, dz: number, long: number, thick: number, depth: number) => {
    const ex = x + dx * long, ey = y + long * (0.75 + rand() * 0.3), ez = z + dz * long;
    parts.push(paint(limb([[x, y, z], [x + dx * long * 0.35, y + (ey - y) * 0.55, z + dz * long * 0.35], [ex, ey, ez]], thick, thick * 0.66, 5, 3), [low, 0], [depth ? low : high, depth ? 0.05 : 0.6]));
    if (!depth) return;
    const forks = 2 + (rand() < 0.4 ? 1 : 0), turn = rand() * 6.28;
    for (let i = 0; i < forks; i++) { const a = turn + (i / forks) * 6.28; grow(ex, ey, ez, Math.cos(a) * 0.62, Math.sin(a) * 0.62, long * 0.72, thick * 0.66, depth - 1); }
  };
  grow(0, -0.2, 0, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.3, 2 + rand(), 0.3, 3);
  return merge(parts);
}
function pods(rand: () => number, stem: string, bulb: string): THREE.BufferGeometry {
  return merge(Array.from({ length: 4 + Math.floor(rand() * 2) }).flatMap(() => {
    const a = rand() * 6.28, h = 0.5 + rand() * 1.1, x = Math.cos(a) * (0.2 + rand() * 0.6), z = Math.sin(a) * (0.2 + rand() * 0.6), r = 0.08 + rand() * 0.12;
    return [paint(limb([[x * 0.3, -0.05, z * 0.3], [x * 0.7, h * 0.7, z * 0.7], [x, h, z]], 0.035, 0.018, 4, 4), [stem, 0], [stem, 0]), paint(new THREE.SphereGeometry(r, 6, 4).scale(1, 1.35, 1).translate(x, h + r * 0.6, z), [bulb, 0.5], [bulb, 1.5])];
  }));
}
function blades(rand: () => number, low: string, high: string, tall: number): THREE.BufferGeometry {
  return merge(Array.from({ length: 11 }, () => {
    const a = rand() * 6.28, h = tall * (0.5 + rand() * 0.6), g = new THREE.PlaneGeometry(0.07 * tall, h, 1, 3).translate(0, h / 2, 0), at = g.attributes.position, lean = 0.2 + rand() * 0.5;
    for (let i = 0; i < at.count; i++) { const t = at.getY(i) / h; at.setX(i, at.getX(i) * (1 - t * 0.92)); at.setZ(i, t * t * h * lean); at.setY(i, at.getY(i) - t * t * h * lean * 0.3); }
    g.computeVertexNormals();
    return paint(g.rotateY(a).translate(Math.sin(a) * 0.12 * tall, -0.04, Math.cos(a) * 0.12 * tall), [low, 0], [high, 0.08]);
  }));
}
function tendril(rand: () => number, low: string, high: string): THREE.BufferGeometry {
  return merge(Array.from({ length: 3 + Math.floor(rand() * 3) }, () => {
    const a = rand() * 6.28, h = 3 + rand() * 6, c = Math.cos(a), s = Math.sin(a), curl = 0.8 + rand() * 1.4;
    return paint(limb([[c * 0.3, -0.4, s * 0.3], [c * 1.5, h * 0.55, s * 1.5], [c * (1.6 + curl), h, s * (1.6 + curl)], [c * (2.4 + curl * 1.5), h * 0.8, s * (2.4 + curl * 1.5)]], 0.3, 0.03, 6, 10), [low, 0], [high, 0.35]);
  }));
}

/** Weathered stone standing over the land: arches, leaning stacks, or a fan of fins. */
function outcrop(seed: number, low: string, high: string): THREE.BufferGeometry {
  const rand = stream(seed), parts: THREE.BufferGeometry[] = [];
  const rough = (g: THREE.BufferGeometry, amount: number) => {
    const at = g.attributes.position, p = new THREE.Vector3(), n = g.attributes.normal;
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i);
      // Beds of harder and softer stone run level through the whole of it.
      const bed = (noise2(p.y * 0.55, 3, seed) - 0.5) * 1.6 + (noise2(p.x * 0.3 + p.y * 0.12, p.z * 0.3, seed + 5) - 0.5) * 2.4 + (noise2(p.x * 1.1 + p.y, p.z * 1.1 - p.y * 0.7, seed + 9) - 0.5) * 1.1 + (noise2(p.x * 2.6 + p.y * 1.9, p.z * 2.6 - p.y * 2.3, seed + 13) - 0.5) * 0.55;
      at.setXYZ(i, p.x + n.getX(i) * bed * amount, p.y + n.getY(i) * bed * amount * 0.4, p.z + n.getZ(i) * bed * amount);
    }
    // Broken faces, not a smooth skin.
    const broken = g.toNonIndexed();
    broken.computeVertexNormals();
    return paint(broken, [low, 0], [high, 0]);
  };
  const roll = rand();
  if (roll < 0.25) {
    const w = 8 + rand() * 7, h = 13 + rand() * 9, lean = (rand() - 0.5) * 6;
    parts.push(rough(limb([[-w - 2, -4, 0], [-w, h * 0.5, 1], [-w * 0.4 + lean, h, 0], [w * 0.5 + lean, h * 0.96, -1], [w * 1.05, h * 0.42, 0], [w + 3, -4, 1]], 4.4, 3.2, 18, 60), 1.2));
    parts.push(rough(new THREE.CylinderGeometry(1.6, 3.4, 12, 15, 18).translate(w * 2.1, 3, 5), 1));
  } else if (roll < 0.7) for (let i = 0; i < 5; i++) {
    const h = (i ? 9 : 24) + rand() * 9, r = h * (0.13 + rand() * 0.06), a = rand() * 6.28, d = i ? 7 + rand() * 9 : 0;
    parts.push(rough(new THREE.CylinderGeometry(r * (0.8 + rand() * 0.6), r * 1.35, h, 16, 26).rotateX((rand() - 0.5) * 0.24).translate(Math.cos(a) * d, h / 2 - 3, Math.sin(a) * d), 1.3));
  } else for (let i = 0; i < 5; i++) {
    const h = 11 + rand() * 15;
    parts.push(rough(new THREE.CylinderGeometry(0.7, 3.6, h, 16, 24).scale(0.55, 1, 2.6).rotateZ((i - 2) * 0.17).translate((i - 2) * 6.5, h / 2 - 4, (rand() - 0.5) * 7), 1));
  }
  return merge(parts);
}

/** Stone left by somebody: slabs with a lit seam, set in a ring, around a tower, or as a broken gate. */
export function buildRelic(seed: number, stone: string, light: string): THREE.BufferGeometry {
  const rand = stream(seed), parts: THREE.BufferGeometry[] = [], roll = rand();
  const slab = (w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0, lean = 0) => {
    const g = new THREE.BoxGeometry(w, h, d, 1, 3, 1), at = g.attributes.position;
    for (let i = 0; i < at.count; i++) { const t = at.getY(i) / h + 0.5; at.setX(i, at.getX(i) * (1 - t * 0.22)); at.setZ(i, at.getZ(i) * (1 - t * 0.22)); }
    g.computeVertexNormals();
    parts.push(paint(g.rotateX(lean).rotateY(yaw).translate(x, y + h / 2, z), [stone, 0], [stone, 0]));
    parts.push(paint(new THREE.BoxGeometry(w * 0.06, h * 0.7, d * 0.9 + 0.12).rotateX(lean).rotateY(yaw).translate(x, y + h / 2, z), [light, 1.6], [light, 0.5]));
  };
  if (roll < 0.4) {
    const n = 7 + Math.floor(rand() * 6), r = 14 + rand() * 12;
    for (let i = 0; i < n; i++) { if (rand() < 0.16) continue; const a = (i / n) * 6.28; slab(2.2, 7 + rand() * 8, 1.1, Math.sin(a) * r, -1, Math.cos(a) * r, a, (rand() - 0.5) * 0.14); }
    slab(3.4, 1.4, 3.4, 0, -0.2, 0);
  } else if (roll < 0.7) {
    for (let i = 0; i < 5; i++) slab(15 - i * 2.7, 9 + i * 2.5, 15 - i * 2.7, 0, i * 8 - 2, 0, i * 0.24);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; slab(2, 6 + rand() * 5, 2, Math.sin(a) * 24, -1, Math.cos(a) * 24, a, 0.06); }
  } else {
    // A gate that was once a full ring.
    const r = 17 + rand() * 8, from = -0.35 + rand() * 0.2, to = Math.PI * (1.05 + rand() * 0.3), g = new THREE.TorusGeometry(r, 1.5, 6, 40, to - from).rotateZ(from);
    parts.push(paint(g, [stone, 0], [stone, 0]), paint(new THREE.TorusGeometry(r - 1.35, 0.22, 4, 40, to - from).rotateZ(from), [light, 1.8], [light, 0.7]));
    for (let i = 0; i < 6; i++) slab(1.5 + rand() * 2, 1.4 + rand() * 2.4, 1.5 + rand(), (rand() - 0.5) * r * 2.4, -0.6, (rand() - 0.5) * 18, rand() * 3, 0.4 + rand() * 0.7);
  }
  return merge(parts);
}

/** Terraced tableland: soft steps between level shelves. */
const shelves = (h: number, step: number, soft: number) => { const t = h / step, k = Math.floor(t); return (k + smoothstep(t - k, 1 - soft, 1)) * step; };

export function groundOf(place: Pick<AlienWorld, 'kind' | 'seed' | 'name' | 'structure'> & { id?: string }): World {
  if (place.structure === 'station' || place.structure === 'forge') return plating(place, place.structure);
  const hour = stream(place.seed ^ 0x5bd1e995), plain = landOf(place), form = landform(place.kind, place.seed), town = settlementOf(place, Boolean(place.id?.startsWith(`x:${RULED_GALAXY}.`)));
  // Every world is met at an hour of its own; two in five of the cities with their lights on.
  const world: World = { ...plain, moons: plain.deck ? undefined : place.seed, sunHeight: hour() < (town ? 0.4 : 0.2) ? 4 + hour() * 5 : 17 + hour() * 28 };
  if (!form && !town) return world;
  const { height, broad } = world;
  return { ...world, arch: place.structure === 'ring', town: town ?? undefined, height: form ? (x, z) => height(x, z) + form(x, z) : height, broad: form && broad ? (x, z) => broad(x, z) + form(x, z) : broad };
}

/** The outside of something built: decks at different heights, trenches between them, masts and vents. */
function plating(place: Pick<AlienWorld, 'kind' | 'seed' | 'name'> & { id?: string }, shape: 'station' | 'forge'): World {
  const rand = stream(place.seed ^ 0x2b7e1516), s = 1 + Math.floor(rand() * 900), hot = shape === 'forge', lamp = hot ? '#ff8a2a' : '#7dff9a', steel = hot ? '#5b5048' : '#6d7278', dark = hot ? '#2a2320' : '#34383d', box = (w: number, h: number, d: number, x: number, y: number, z: number, a = dark, b = steel, glow = 0) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), [a, glow], [b, glow]);
  const block = (size: number) => {
    const parts = [box(size, size * 0.7, size * 1.4, 0, 0, 0), box(size * 0.7, size * 0.45, size, size * 0.1, size * 0.7, 0)];
    for (let i = 0; i < 9; i++) { const t = size * (0.08 + rand() * 0.16); parts.push(box(t, t * (0.5 + rand() * 2.4), t * (1 + rand()), (rand() - 0.5) * size * 0.8, size * (rand() < 0.5 ? 0.7 : 1.1), (rand() - 0.5) * size)); }
    for (let i = 0; i < 4; i++) parts.push(box(size * 1.02, size * 0.03, size * 0.16, 0, size * (0.16 + 0.13 * i), (rand() - 0.5) * size, lamp, lamp, 1.4));
    return merge(parts);
  };
  const mast = merge([paint(new THREE.CylinderGeometry(0.12, 0.5, 26, 8).translate(0, 13, 0), [dark, 0], [steel, 0]), paint(new THREE.SphereGeometry(2.6, 14, 6, 0, 6.29, 0, 1.1).rotateX(-1).translate(0, 21, 1.4), [steel, 0], ['#9aa0a6', 0]), box(1.4, 3, 1.4, 0, 0, 0), paint(new THREE.SphereGeometry(0.3, 8, 6).translate(0, 26.2, 0), [lamp, 3], [lamp, 3])]);
  const deck = (x: number, z: number) => {
    // Great plates of about seventy metres, some raised, one row in five a trench.
    const i = Math.floor(x / 74), j = Math.floor(z / 74), u = x / 74 - i, v = z / 74 - j, edge = smoothstep(Math.min(u, v, 1 - u, 1 - v), 0.02, 0.07);
    return (noise2(i * 1.7 + 0.5, j * 1.3 + 0.5, s) > 0.55 ? 5 : 0) * edge + (noise2(i * 2.3 + 9, j * 2.9 + 4, s) > 0.8 ? 16 : 0) * edge - (((j % 6) + 6) % 6 === 3 ? 26 : 0) * smoothstep(Math.min(v, 1 - v), 0.05, 0.1) - (((i % 9) + 9) % 9 === 5 ? 26 : 0) * smoothstep(Math.min(u, 1 - u), 0.05, 0.1);
  };
  const people = settlementOf(place, true);
  return {
    moons: place.seed, name: place.name, kind: place.kind, structure: shape, airless: true, sky: ['#000000', '#000000', '#000000', '#fff8ec'], relief: 0.012, level: 24, light: lamp, ground: [dark, steel, hot ? '#7a6c60' : '#8d939a'], height: deck, roughness: 0.55,
    rocks: { perChunk: 0, size: 1, color: steel },
    growth: [{ geometry: block(6), count: 14, size: 1.5, sway: 0 }, { geometry: block(3), count: 46, size: 1, sway: 0 }, { geometry: mast, count: 5, size: 1, sway: 0 }],
    pattern: `vec2 big = abs( fract( w / 18.5 ) - 0.5 ), mid = abs( fract( w / vec2( 4.6, 3.1 ) + vec2( 0.0, 0.0 ) ) - 0.5 ); vec2 cell = floor( w / vec2( 4.6, 3.1 ) );
      ground = mix( vec3( ${hot ? '0.20, 0.17, 0.15' : '0.21, 0.225, 0.24'} ), ground, 0.12 ) * ( 0.7 + 0.5 * hh( cell ) ) * ( 0.8 + 0.4 * n2( w * 0.05 ) );
      ground *= mix( 0.35, 1.0, smoothstep( 0.497, 0.47, max( mid.x, mid.y ) ) ) * mix( 0.25, 1.0, smoothstep( 0.497, 0.488, max( big.x, big.y ) ) );
      ground = mix( ground, vec3( ${hot ? '2.4, 0.75, 0.12' : '0.35, 1.5, 0.6'} ), step( 0.93, hh( floor( w / 18.5 ) + 5.0 ) ) * smoothstep( 0.49, 0.494, max( big.x, big.y ) ) );`,
    town: people ? { ...people, style: 'forge', rank: 'city', radius: 212, streets: 'grid' } : undefined,
  };
}

/** One great feature that sets a world apart from others of its kind, clear of the landing site. */
function landform(kind: WorldKind, seed: number): ((x: number, z: number) => number) | null {
  const forms = FORMS[kind];
  if (!forms) return null;
  const rand = stream(seed ^ 0x6d2b79f5), form = forms[Math.floor(rand() * forms.length)], s = 1 + Math.floor(rand() * 900), k = 0.75 + rand() * 0.6, turn = rand() * 6.28, c = Math.cos(turn), n = Math.sin(turn);
  const clear = (x: number, z: number, from = 130, to = 420) => smoothstep(Math.hypot(x, z), from, to);
  /** Distance to the nearest of a scatter of points, and a number of its own. */
  const nearest = (x: number, z: number, size: number): [d: number, own: number] => {
    const i = Math.floor(x / size), j = Math.floor(z / size);
    let best = Infinity, own = 0;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
      const u = noise2(a + 0.5, b + 0.5, s), v = noise2(b + 0.5, a + 0.5, s + 7), d = Math.hypot((a + u) * size - x, (b + v) * size - z);
      if (d < best) { best = d; own = noise2(a * 1.7 + 0.5, b * 1.3 + 0.5, s + 13); }
    }
    return [best, own];
  };
  switch (form) {
    // Steep green-sided towers rising straight out of level land.
    case 'karst': return (x, z) => { const [d, own] = nearest(x, z, 150 * k), r = (22 + own * 34) * (0.8 + noise2(x * 0.03, z * 0.03, s) * 0.5); return own < 0.3 ? 0 : (60 + own * 130) * k * (1 - smoothstep(d, r * 0.55, r * 1.12)) * (0.85 + noise2(x * 0.06, z * 0.06, s + 3) * 0.3) * clear(x, z); };
    case 'canyon': return (x, z) => { const d = Math.abs(x * c + z * n - 260 + (fbm(x * 0.0016, z * 0.0016, s, 3) - 0.5) * 900), t = 1 - smoothstep(d, 60 * k, 190 * k); return -210 * k * shelves(t, 0.17, 0.4) * clear(x, z, 60, 260); };
    case 'volcano': return (x, z) => { const d = Math.hypot(x - n * 1250, z - c * 1250) * (0.92 + noise2(x * 0.004, z * 0.004, s) * 0.2), rim = 120 * k; return d < rim ? 470 * k * (0.62 + 0.38 * (d / rim) ** 2) : 470 * k * Math.exp(-(d - rim) / (330 * k)) * (0.94 + noise2(x * 0.02, z * 0.02, s) * 0.12); };
    case 'basin': return (x, z) => { const d = Math.hypot(x - n * 900, z - c * 900) / (520 * k); return d > 2.4 ? 0 : 150 * k * (Math.exp(-(((d - 1) * 5) ** 2)) - 0.85 * (1 - smoothstep(d, 0.72, 1)) + 0.5 * Math.exp(-((d * 7) ** 2))); };
    // Ridges the wind has cut, all pointing the same way.
    case 'yardang': return (x, z) => { const u = x * c + z * n, v = -x * n + z * c, w = noise2(u * 0.004, v * 0.017, s) * 0.65 + noise2(u * 0.009, v * 0.04, s + 5) * 0.35; return smoothstep(w, 0.46, 0.62) * (26 + noise2(u * 0.002, v * 0.002, s) * 60) * k * clear(x, z, 90, 260); };
    // Beds tipped on edge: long slopes that end in a cliff.
    case 'cuesta': return (x, z) => { const t = (x * c + z * n) / (260 * k) + (fbm(x * 0.002, z * 0.002, s, 3) - 0.5) * 1.6, f = t - Math.floor(t); return (f < 0.86 ? f / 0.86 : (1 - f) / 0.14) * 78 * k * clear(x, z); };
    case 'sinks': return (x, z) => { const [d, own] = nearest(x, z, 230 * k), r = 20 + own * 46; return own < 0.35 ? 0 : -(40 + own * 60) * (1 - smoothstep(d + noise2(x * 0.05, z * 0.05, s) * 9, r * 0.8, r * 1.15)) * clear(x, z, 60, 160); };
    case 'range': return (x, z) => { const v = -x * n + z * c + 1100 + (fbm(x * 0.001, z * 0.001, s, 3) - 0.5) * 500; return ridged(x * 0.0016, z * 0.0016, s, 4) ** 1.6 * 620 * k * Math.exp(-((v / 520) ** 2)); };
    default: return null;
  }
}
const FORMS: Partial<Record<WorldKind, string[]>> = {
  barren: ['basin', 'range', 'canyon', 'plain', 'volcano'], dunes: ['yardang', 'canyon', 'basin', 'karst', 'plain'], mesa: ['canyon', 'karst', 'cuesta', 'sinks'], ice: ['cuesta', 'range', 'sinks', 'canyon', 'volcano'],
  crystal: ['karst', 'cuesta', 'basin', 'plain'], lava: ['volcano', 'canyon', 'yardang', 'volcano'], toxic: ['sinks', 'karst', 'plain', 'yardang'], fungus: ['karst', 'sinks', 'range', 'canyon'],
  forest: ['karst', 'canyon', 'range', 'volcano', 'plain', 'sinks'], ocean: ['karst', 'volcano', 'plain', 'range'], ruins: ['cuesta', 'range', 'canyon', 'basin'],
};

function landOf({ kind, seed, name }: Pick<AlienWorld, 'kind' | 'seed' | 'name'>): World {
  const rand = stream(seed ^ 0x3c6ef372), s = 1 + Math.floor(rand() * 900), p = palette(kind, seed), scale = 0.75 + rand() * 0.6, high = 0.6 + rand() * 0.9;
  const airless = kind === 'barren' || (kind === 'ice' && !styleHasAir(seed));
  const growth: Growth[] = [], [leaf, bright, bloom] = p.life;
  const base: World = {
    name, airless, sky: p.sky, ground: p.ground, level: 26, relief: 0.08, growth, light: bloom,
    kind, leaf, height: () => 0, pattern: `ground *= 0.84 + 0.32 * n2( w * 0.7 ) * n2( w * 0.09 );`,
    rocks: { perChunk: airless ? 26 : 12, size: 0.9, color: p.ground[1] },
    fog: airless ? undefined : [0, 0.0003 + rand() * 0.0008, 0.00006 + rand() * 0.0001, 5200 + rand() * 4500],
  };
  const stones = (count: number, size: number, above?: number): Growth => ({ geometry: outcrop(seed ^ count, p.ground[0], p.ground[1]), count, size, sway: 0, above, stone: true });
  const roll = (x: number, z: number, long: number, tall: number, n = 0) => (fbm(x / long, z / long, s + n, 4) - 0.5) * tall;
  const peaks = (x: number, z: number, long: number, tall: number, sharp = 3) => ridged(x / long, z / long, s + 40, 4) ** sharp * tall * smoothstep(Math.hypot(x, z), 120, 700);
  /** Soft ground that dips under water: beaches, bays and islands. */
  const isles = (x: number, z: number) => roll(x, z, 420 * scale, 105 * high) + roll(x, z, 90, 12, 3) + peaks(x, z, 1300, 420 * high, 2.6);

  switch (kind) {
    case 'barren': {
      const rough = 40 + rand() * 60, size = 0.8 + rand() * 0.8;
      const broad = (x: number, z: number) => roll(x, z, 800, rough) + craters(x, z, 620 * size, 0.55, s);
      return { ...base, relief: 0.07, level: 40, pits: 1, broad, height: (x, z) => broad(x, z) + roll(x, z, 50, 1.6, 3) + craters(x, z, 210 * size, 0.45, s + 20) + craters(x, z, 70, 0.4, s + 40) + craters(x, z, 27, 0.35, s + 60) };
    }
    case 'dunes': {
      const long = 0.009 + rand() * 0.006, tall = 12 + rand() * 20;
      growth.push(stones(5, 1.5), { geometry: tendril(rand, p.ground[0], bright), count: 9, size: 2.2, sway: 0.1 }, { geometry: blades(rand, leaf, bright, 0.6), count: 260, size: 1.1, sway: 0.12 });
      return { ...base, relief: 0.05, fog: [0, 0.0008, 0.0001, 6500],
        height: (x, z) => Math.abs(Math.sin(x * long + noise2(x * 0.0018, z * 0.0018, s) * 11 + z * long * 0.3)) ** 0.62 * tall + roll(x, z, 700, 40) + peaks(x, z, 1900, 190, 5) + Math.sin(x * 0.35 + noise2(x * 0.03, z * 0.03, s) * 7) * 0.07,
        pattern: 'ground *= 0.9 + 0.2 * smoothstep( 0.3, 0.7, sin( w.x * 2.1 + n2( w * 0.17 ) * 8.0 ) * 0.5 + 0.5 ) * step( 0.86, vUp );' };
    }
    case 'mesa': {
      const step = 26 + rand() * 24, long = 480 * scale;
      growth.push(stones(5, 1.9), { geometry: frondTree(rand, p.ground[0], leaf, bright), count: 16, size: 1.3, sway: 0.25 }, { geometry: blades(rand, leaf, bright, 0.7), count: 420, size: 1, sway: 0.14 });
      return { ...base, relief: 0.12,
        height: (x, z) => shelves(Math.max(0, roll(x, z, long, 330 * high)) + noise2(x * 0.02, z * 0.02, s) * 6, step, 0.22) + roll(x, z, 60, 3, 4),
        pattern: `float bed = n2( vec2( vHeight * 0.3 + n2( w * 0.02 ) * 1.2, 3.0 ) ), bed2 = n2( vec2( vHeight * 1.4, 9.0 ) );
          ground = mix( ground, ground * ( 0.45 + bed * 1.1 ) * ( 0.85 + bed2 * 0.3 ), smoothstep( 0.93, 0.78, vUp ) ); ground *= 0.88 + 0.24 * n2( w * 0.3 );` };
    }
    case 'ice': {
      growth.push({ geometry: spires(rand, p.ground[1], '#e9fbff'), count: 16, size: 3, sway: 0 });
      return { ...base, relief: 0.06, plates: true, roughness: 0.42, rocks: { perChunk: 18, size: 1.3, color: '#dfe9ee' },
        height: (x, z) => roll(x, z, 520, 46 * high) + Math.exp(-(((fbm(x / 340, z / 340, s + 9, 3) - 0.5) * 26) ** 2)) * -12 + peaks(x, z, 1300, 320 * high, 2.4) + (Math.floor(noise2(x * 0.02, z * 0.02, s) * 4) / 4) * 3,
        pattern: `vec2 bent = w + vec2( n2( w * 0.03 ), n2( w * 0.03 + 40.0 ) ) * 26.0; float vein = cells( bent * 0.0062 ).x, deep = cells( bent * 0.021 + 5.0 ).x;
          ground = mix( ground, ground * vec3( 0.36, 0.58, 0.74 ), clamp( smoothstep( 0.045, 0.0, vein ) * 0.85 + smoothstep( 0.05, 0.0, deep ) * 0.4, 0.0, 0.9 ) );
          ground = mix( ground, ground * vec3( 0.62, 0.72, 0.84 ), smoothstep( 0.86, 0.6, vUp ) );` };
    }
    case 'crystal': {
      growth.push({ geometry: spires(rand, leaf, bloom), count: 40, size: 5.5, sway: 0 }, { geometry: spires(rand, bright, bloom), count: 78, size: 1.6, sway: 0 }, { geometry: spires(rand, leaf, bloom), count: 160, size: 0.3, sway: 0 }, { geometry: pods(rand, leaf, bloom), count: 90, size: 1, sway: 0.05 });
      return { ...base, relief: 0.1, fog: [0, 0.0011, 0.0001, 5000], height: (x, z) => roll(x, z, 360 * scale, 70 * high) + peaks(x, z, 900, 260, 2.2),
        pattern: `vec2 facet = cells( w * 0.23 ); ground *= 0.65 + facet.y * 0.7; heat += tfLight * smoothstep( 0.035, 0.0, facet.x ) * 0.28 * step( 0.62, n2( w * 0.021 ) );` };
    }
    case 'lava': return { ...base, relief: 0.1, plates: true, rocks: { perChunk: 34, size: 1.1, color: '#2a221e' }, fog: [0, 0.0022, 0.0003, 3200], light: '#ff5a1c', growth: [stones(4, 1.6)],
      height: (x, z) => roll(x, z, 480, 40 * high) + peaks(x, z, 1500, 340, 3) + craters(x, z, 420, 0.3, s) * 0.8,
      pattern: `vec2 plate = cells( w * 0.05 + n2( w * 0.09 ) * 0.6 ), fine = cells( w * 0.31 + n2( w * 0.4 ) * 0.4 );
        float open_ = smoothstep( 0.42, 0.66, n2( w * 0.0065 + 3.0 ) ), low = smoothstep( 14.0, -6.0, vHeight );
        ground *= 0.6 + fine.y * 0.6; ground = mix( ground * 0.4, ground, smoothstep( 0.0, 0.07, fine.x ) );
        float melt = ( smoothstep( 0.055, 0.0, plate.x ) + smoothstep( 0.05, 0.0, fine.x ) * 0.35 * open_ ) * ( 0.3 + low ) * open_;
        heat += vec3( 1.0, 0.22, 0.03 ) * melt * 3.2 + vec3( 1.0, 0.65, 0.2 ) * melt * melt * 0.9;` };
    case 'toxic':
      growth.push({ geometry: coral(rand, p.ground[0], bloom), count: 40, size: 2.4, sway: 0.08, above: -2 }, { geometry: pods(rand, leaf, bloom), count: 200, size: 1.3, sway: 0.08, above: -2.6 });
      return { ...base, relief: 0.08, water: { level: -3, color: p.water, glow: 0.05 }, fog: [0.0002, 0.0055, 0.0006, 1900], height: (x, z) => roll(x, z, 240 * scale, 60) + roll(x, z, 40, 4, 5),
        pattern: 'ground *= 0.7 + 0.6 * n2( w * 0.35 ); ground = mix( tfLight * 0.16, ground, smoothstep( -3.0, -1.4, vHeight + n2( w * 0.5 ) * 0.8 ) );' };
    case 'fungus':
      growth.push({ geometry: capTree(rand, '#cfc3ad', leaf, bloom), count: 46, size: 4.2, sway: 0.06 }, { geometry: capTree(rand, '#9d907c', bright, bloom), count: 60, size: 1.5, sway: 0.06 }, { geometry: capTree(rand, '#d8cdb8', bright, bloom), count: 90, size: 0.24, sway: 0.03 }, { geometry: blades(rand, leaf, bright, 0.8), count: 700, size: 1, sway: 0.15 }, { geometry: pods(rand, leaf, bloom), count: 130, size: 0.8, sway: 0.07 });
      return { ...base, fog: [0, 0.0018, 0.0002, 4200], life: 'drifters', height: (x, z) => roll(x, z, 300 * scale, 58 * high) + roll(x, z, 50, 5, 2) + peaks(x, z, 1100, 170, 3),
        pattern: `float moss = n2( w * 0.06 ); ground = mix( ground, tfLeaf * ( 0.7 + n2( w * 1.3 ) * 0.7 ), smoothstep( 0.2, 0.85, moss ) * 0.75 * smoothstep( 0.72, 0.92, vUp ) ); ground *= 0.8 + 0.4 * n2( w * 0.8 );` };
    case 'forest': case 'ocean': {
      const wet = kind === 'ocean';
      growth.push(
        { geometry: rand() < 0.6 ? frondTree(rand, '#5c4a3d', leaf, bright) : coral(rand, '#5d4a48', bright), count: wet ? 45 : 76, size: 2.5, sway: 0.2, above: 1.6 },
        { geometry: rand() < 0.5 ? tendril(rand, leaf, bloom) : capTree(rand, '#b9ab94', bright, bloom), count: 22, size: 3.2, sway: 0.16, above: 1.6 },
        stones(wet ? 6 : 3, 1.7, -12),
        { geometry: blades(rand, leaf, bright, 0.9), count: 1500, size: 1.1, sway: 0.2, above: 1.2 },
        { geometry: pods(rand, leaf, bloom), count: 150, size: 0.9, sway: 0.1, above: 1.2 });
      const lift = wet ? 1.5 : 16;
      return { ...base, relief: 0.07, life: 'drifters', water: { level: -4, color: p.water }, height: (x, z) => isles(x, z) + lift,
        pattern: `float grown = smoothstep( 0.2, 2.6, vHeight + 4.0 - 2.4 + n2( w * 0.12 ) * 2.4 ) * smoothstep( 0.62, 0.85, vUp );
          vec3 sand = mix( vec3( 0.42, 0.34, 0.22 ), vec3( 0.62, 0.54, 0.38 ), n2( w * 0.4 ) ); vec3 turf = mix( tfLeaf * 0.9, ground * 0.8, n2( w * 0.09 ) ) * ( 0.7 + 0.6 * n2( w * 1.1 ) );
          ground = mix( mix( sand, ground * 0.75, smoothstep( 0.86, 0.62, vUp ) ), turf, grown ); ground *= mix( 0.5, 1.0, smoothstep( -4.2, -3.2, vHeight ) );` };
    }
    case 'ruins':
      growth.push({ geometry: blades(rand, leaf, bright, 0.8), count: 700, size: 1, sway: 0.18 }, { geometry: tendril(rand, '#4c443c', bright), count: 14, size: 2.4, sway: 0.1 });
      return { ...base, relics: { count: 7, seed, stone: p.ground[1] }, height: (x, z) => roll(x, z, 520, 110 * high) + roll(x, z, 60, 4, 2) + peaks(x, z, 1300, 480 * high, 2.6),
        pattern: `vec2 pave = cells( w * 0.33 ); float old = smoothstep( 0.45, 0.6, n2( w * 0.012 ) ) * step( 0.93, vUp ); ground *= 0.8 + 0.4 * n2( w * 0.5 );
          ground = mix( ground, ground * ( 0.55 + pave.y * 0.5 ) * mix( smoothstep( 0.0, 0.05, pave.x ), 0.9, smoothstep( 0.15, 0.6, fwidth( w.x ) + fwidth( w.y ) ) ), old ); ground = mix( ground, mix( ground, tfLeaf, 0.6 ), ( 1.0 - old ) * smoothstep( 0.4, 0.7, n2( w * 0.05 ) ) * smoothstep( 0.8, 0.95, vUp ) * 0.7 );` };
    case 'cloud': return { ...base, deck: true, relief: 0, roughness: 1, rocks: { perChunk: 0, size: 0, color: '#ffffff' }, fog: [0.00005, 0.0012, 0.0002, 7000], level: 1,
      height: (x, z) => -150 + (fbm(x / 640, z / 640, s, 5) ** 1.5 * 330 + ridged(x / 260, z / 260, s + 4, 3) * 34),
      pattern: 'ground = mix( ground * vec3( 0.62, 0.66, 0.8 ), ground * 1.25 + 0.06, smoothstep( -130.0, 60.0, vHeight ) ); heat += ground * 0.12;' };
    case 'plasma': return { ...base, deck: true, relief: 0, roughness: 1, rocks: { perChunk: 0, size: 0, color: '#ffffff' }, fog: [0, 0.0016, 0.0003, 5200], level: 1, light: '#ff7a22', plumes: true,
      height: (x, z) => -46 + roll(x, z, 260, 70) + ridged(x / 130, z / 130, s, 3) * 16,
      pattern: `vec2 flow = w * 0.012 + vec2( n2( w * 0.02 + tfTime * 0.05 ), n2( w * 0.02 + 9.0 - tfTime * 0.04 ) ) * 1.6; vec2 cell = cells( flow * 2.0 + vec2( n2( w * 0.11 ), n2( w * 0.11 + 7.0 ) ) * 0.35 ); float fine = n2( w * 0.22 + flow * 6.0 );
        float hot = smoothstep( -0.12, 0.7, cell.x ) * ( 0.4 + fine * 0.5 + cell.y * 0.25 ) + smoothstep( 10.0, 50.0, vHeight ) * 0.3; ground = vec3( 0.0 );
        heat += mix( vec3( 0.30, 0.03, 0.004 ), vec3( 1.25, 0.38, 0.05 ), clamp( hot, 0.0, 1.0 ) ) + vec3( 0.9, 0.55, 0.22 ) * pow( clamp( hot, 0.0, 1.0 ), 4.0 );` };
  }
}
const styleHasAir = (seed: number) => { const rand = stream(seed ^ 0x5bd1e995); rand(); rand(); rand(); return rand() < 0.4; };

/** Worlds of our own system whose ground is made the same way. */
export const NEARBY: Partial<Record<string, Pick<AlienWorld, 'kind' | 'seed' | 'name' | 'gravity'> & { colors?: [string, string, string]; sky?: World['sky'] }>> = {
  ganymede: { kind: 'barren', seed: 801, name: 'Ganymede · Galileo Regio', gravity: 0.146, colors: ['#4d463e', '#8d8478', '#d9d3c6'] },
  callisto: { kind: 'barren', seed: 802, name: 'Callisto · Valhalla Basin', gravity: 0.126, colors: ['#2f2923', '#5d5247', '#b5aa98'] },
  phobos: { kind: 'barren', seed: 803, name: 'Phobos · Stickney Crater', gravity: 0.04, colors: ['#3a322d', '#6d6058', '#96867b'] },
  deimos: { kind: 'barren', seed: 804, name: 'Deimos · Swift Crater', gravity: 0.03, colors: ['#4a4038', '#7c6e62', '#a39384'] },
  charon: { kind: 'barren', seed: 805, name: 'Charon · Mordor Macula', gravity: 0.03, colors: ['#4c4643', '#827a73', '#a8837a'] },
  enceladus: { kind: 'ice', seed: 806, name: 'Enceladus · Tiger Stripes', gravity: 0.03, colors: ['#b7c9d3', '#e6eef2', '#fbfdfe'], sky: ['#000000', '#000000', '#000000', '#f6fbff'] },
  triton: { kind: 'ice', seed: 807, name: 'Triton · Cantaloupe Terrain', gravity: 0.08, colors: ['#a08a84', '#d3bfb8', '#f1e4dd'], sky: ['#000000', '#000000', '#000000', '#f6fbff'] },
  pluto: { kind: 'ice', seed: 808, name: 'Pluto · Sputnik Planitia', gravity: 0.063, colors: ['#8b6a52', '#d9c6ae', '#f6ece0'], sky: ['#000000', '#000000', '#000000', '#f6fbff'] },
  jupiter: { kind: 'cloud', seed: 809, name: 'Jupiter · Great Red Spot', gravity: 1, colors: ['#9a6239', '#d9b48a', '#f3e4cd'], sky: ['#6f7f9c', '#e0bd92', '#d9b48c', '#fff0d8'] },
  saturn: { kind: 'cloud', seed: 810, name: 'Saturn · Northern Storms', gravity: 1, colors: ['#b99355', '#e2c98f', '#fbf0cf'], sky: ['#8f8a6a', '#efdca6', '#e6cf9c', '#fff4d8'] },
  uranus: { kind: 'cloud', seed: 811, name: 'Uranus · Methane Decks', gravity: 0.89, colors: ['#6db3bf', '#a4dbe0', '#e0f8f8'], sky: ['#2f7f97', '#b2e8ec', '#a9e0e6', '#f2ffff'] },
  neptune: { kind: 'cloud', seed: 812, name: 'Neptune · Great Dark Spot', gravity: 1.14, colors: ['#2f5fae', '#6c9ddc', '#d5e8fb'], sky: ['#143a86', '#7fb0ec', '#86b4e8', '#eef6ff'] },
  sun: { kind: 'plasma', seed: 813, name: 'The Sun · Photosphere', gravity: 2 },
};
export function nearbyGround(id: string): World | null {
  const place = NEARBY[id];
  if (!place) return null;
  const world = groundOf(place);
  const sky = place.sky ?? world.sky;
  return { ...world, ground: place.colors ?? world.ground, rocks: { ...world.rocks, color: place.colors?.[1] ?? world.rocks.color }, sky, airless: sky[0] === '#000000', fog: sky[0] === '#000000' ? undefined : world.fog };
}

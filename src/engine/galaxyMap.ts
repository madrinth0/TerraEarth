import * as THREE from 'three';
import type { BodyStyle } from './spaceBodies';

/**
 * Where every star of every galaxy is, and what circles it. Nothing is stored: a star's place gives
 * its seed and the seed gives the rest, so the same world is found again on every visit.
 *
 * Positions are in metres in the galaxy's own frame: the core at the origin, Y the galactic pole.
 */
export const GALAXY_RADIUS = 6e11;
const CELL = 6e9, LAYERS = 1;

export type WorldKind = 'barren' | 'dunes' | 'ice' | 'lava' | 'ocean' | 'forest' | 'fungus' | 'crystal' | 'toxic' | 'mesa' | 'ruins' | 'cloud' | 'plasma';
export type AlienId = `x:${string}`;

export interface AlienWorld {
  id: AlienId;
  name: string;
  kind: WorldKind;
  seed: number;
  radius: number;
  /** Metres from the star, or radii of the planet it circles. */
  orbit: number;
  bearing: number;
  lift: number;
  /** Index of the planet a moon belongs to. */
  parent?: number;
  gravity: number;
  style: BodyStyle;
  tilt: number;
  /** Set when it was built rather than born. */
  structure?: Shape;
}
/** Mirrors round a star, a ribbon of country, a gun the size of a moon, a planet still being put together. */
export type Shape = 'swarm' | 'ring' | 'station' | 'forge';
export interface Structure { name: string; shape: Shape; radius: number; seed: number }
export interface AlienStar { id: AlienId; name: string; seed: number; radius: number; color: string; light: number; at: THREE.Vector3 }

/** A stream of numbers in [0, 1) from a seed. */
export function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mix = (...v: number[]) => v.reduce((h, n) => { h = Math.imul(h ^ (n + 0x9e3779b9), 0x85ebca6b); return (h ^ (h >>> 13)) >>> 0; }, 0x1b873593);

const HEAD = ['Ka', 'Ve', 'Or', 'Thal', 'My', 'Ze', 'Ari', 'Dor', 'Il', 'Qua', 'Ser', 'Nyx', 'Bel', 'Cy', 'Era', 'Fa', 'Gly', 'Hel', 'Io', 'Jun', 'Lu', 'Mor', 'Nai', 'Os', 'Pra', 'Rho', 'Sol', 'Tar', 'Um', 'Vor', 'Xan', 'Yl'];
const TAIL = ['dara', 'nis', 'thea', 'mir', 'lon', 'vex', 'rion', 'sa', 'dune', 'kar', 'lis', 'phos', 'gan', 'tis', 'mede', 'ra', 'neth', 'vara', 'quin', 'ros', 'zar', 'lith', 'bria', 'ceti'];
/** The Sun's nearest neighbours carry the names people know. */
const KNOWN = ['Proxima Centauri', "Barnard's Star", 'Sirius', 'Epsilon Eridani', 'Tau Ceti', 'TRAPPIST-1', 'Wolf 359', 'Vega', 'Kepler-186', 'Gliese 581', '51 Pegasi', 'Betelgeuse', 'Altair', 'Fomalhaut', 'Kepler-452', 'Procyon'];

/** Hottest to coolest: colour, radius in metres, brightness, share of all stars. */
const CLASSES = [
  ['#9bb8ff', 2.6e6, 5, 0.04], ['#cfdcff', 2.0e6, 3, 0.1], ['#fff3e0', 1.5e6, 1.6, 0.2], ['#ffcf94', 1.1e6, 1, 0.28], ['#ff8f5a', 7e5, 0.55, 0.34], ['#ff6a3a', 3.6e6, 4, 0.04],
] as const;

/** Place of the Sun in its galaxy, on the cell grid of galaxy 0. */
export const SUN_AT = new THREE.Vector3(-GALAXY_RADIUS * 0.52, 0, 0);

function starIn(galaxy: number, cx: number, cy: number, cz: number): AlienStar | null {
  const rand = stream(mix(galaxy, cx, cy, cz)), x = (cx + rand()) * CELL, z = (cz + rand()) * CELL, r = Math.hypot(x, z) / GALAXY_RADIUS;
  if (r > 0.98 || r < 0.012 || rand() > 0.62 - r * 0.2) return null;
  const at = new THREE.Vector3(x, (cy + rand() - 0.5) * CELL * 0.9, z);
  if (galaxy === 0 && at.distanceTo(SUN_AT) < 5.5e9) return null;
  let pick = rand(), index = 0;
  while (index < CLASSES.length - 1 && (pick -= CLASSES[index][3]) > 0) index++;
  const [color, radius, light] = CLASSES[index];
  const near = galaxy === 0 ? neighbours().get(`${cx},${cy},${cz}`) : undefined;
  const name = near ?? `${HEAD[Math.floor(rand() * HEAD.length)]}${TAIL[Math.floor(rand() * TAIL.length)]}-${1 + Math.floor(rand() * 998)}`;
  return { id: `x:${galaxy}.${cx}.${cy}.${cz}`, name, seed: mix(galaxy, cx, cy, cz, 77), radius: radius * (0.8 + rand() * 0.45), color, light, at };
}

let known: Map<string, string> | null = null;
function neighbours(): Map<string, string> {
  if (known) return known;
  known = new Map();
  const found = starsNear(0, SUN_AT, 5).sort((a, b) => a.at.distanceTo(SUN_AT) - b.at.distanceTo(SUN_AT));
  found.slice(0, KNOWN.length).forEach((star, i) => known!.set(star.id.slice(4).split('.').join(','), KNOWN[i]));
  return known;
}

/** Every star within `reach` cells of a point. */
export function starsNear(galaxy: number, at: THREE.Vector3, reach: number): AlienStar[] {
  const cx = Math.floor(at.x / CELL), cz = Math.floor(at.z / CELL), out: AlienStar[] = [];
  if (Math.abs(at.y) > (reach + LAYERS + 1) * CELL) return out;
  for (let x = cx - reach; x <= cx + reach; x++) for (let z = cz - reach; z <= cz + reach; z++) for (let y = -LAYERS; y <= LAYERS; y++) {
    const star = starIn(galaxy, x, y, z);
    if (star) out.push(star);
  }
  return out;
}
/** Changes when `starsNear` would give another answer. */
export const cellOf = (galaxy: number, at: THREE.Vector3) => `${galaxy},${Math.floor(at.x / CELL)},${Math.floor(at.z / CELL)}`;

const hsl = (h: number, s: number, l: number) => `#${new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l).getHexString()}`;

/** The look of a world from far away, in agreement with the ground found on it. */
function styleOf(kind: WorldKind, seed: number): BodyStyle {
  const rand = stream(seed ^ 0x5bd1e995), h = rand(), s = 1 + Math.floor(rand() * 90);
  const p = palette(kind, seed);
  switch (kind) {
    case 'barren': return { look: 'rock', colors: [p.ground[0], p.ground[1], p.ground[2]], seed: s };
    case 'dunes': return { look: 'desert', colors: [p.ground[0], p.ground[1], p.ground[2]], seed: s, bands: 0, air: [p.sky[1], 0.04, 0.6] };
    case 'mesa': return { look: 'desert', colors: [p.ground[0], p.ground[1], p.ground[2]], seed: s, bands: 1, air: [p.sky[1], 0.035, 0.4] };
    case 'ice': return { look: 'ice', colors: [p.ground[0], p.ground[2], hsl(h, 0.4, 0.35)], seed: s, air: rand() < 0.4 ? [p.sky[1], 0.03, 0.4] : undefined };
    case 'crystal': return { look: 'ice', colors: [p.ground[0], p.ground[2], p.life[0]], seed: s, air: [p.sky[1], 0.05, 0.6] };
    case 'lava': return { look: 'sulphur', colors: ['#120c0a', p.ground[1], '#ff5a1c'], seed: s, air: [p.sky[1], 0.04, 0.5] };
    case 'toxic': return { look: 'gas', colors: [p.sky[0], p.sky[1], p.sky[2]], seed: s, bands: 2, air: [p.sky[1], 0.07, 1.4] };
    case 'cloud': return { look: 'gas', colors: [p.ground[0], p.ground[2], p.ground[1]], seed: s, bands: 3 + Math.floor(rand() * 11), air: [p.sky[1], 0.014, 0.7], rings: rand() < 0.45 ? [1.3 + rand() * 0.3, 1.9 + rand() * 0.6, p.ground[2]] : undefined };
    case 'plasma': return { look: 'plasma', colors: ['#000', '#fff', '#fff'], seed: s };
    default: return { look: 'garden', colors: [p.water, p.ground[1], p.life[1]], seed: s, air: [p.sky[1], 0.05, 0.95] };
  }
}

export interface Palette { ground: [string, string, string]; sky: [zenith: string, horizon: string, haze: string, sun: string]; life: [string, string, string]; water: string }

/** Colours that belong together: ground, plants a third of the wheel away, and a sky of its own. */
export function palette(kind: WorldKind, seed: number): Palette {
  const rand = stream(seed ^ 0x2545f491), h = rand(), plant = h + 0.28 + rand() * 0.3, air = rand();
  const life: Palette['life'] = [hsl(plant, 0.5, 0.2), hsl(plant + 0.04, 0.5, 0.36), hsl(plant + 0.42, 0.85, 0.6)];
  const sky = (hue: number, s: number, top: number, low: number): Palette['sky'] => [hsl(hue, s, top), hsl(hue + 0.05, s * 0.75, low), hsl(hue + 0.05, s * 0.55, low * 0.95), '#fff2dd'];
  const water = hsl(0.45 + rand() * 0.3, 0.6, 0.16);
  switch (kind) {
    case 'barren': return { ground: [hsl(h, 0.08, 0.2), hsl(h, 0.1, 0.4), hsl(h, 0.08, 0.62)], sky: ['#000000', '#000000', '#000000', '#fff8ec'], life, water };
    case 'dunes': return { ground: [hsl(h * 0.12, 0.42, 0.18), hsl(h * 0.12 + 0.02, 0.46, 0.35), hsl(h * 0.12 + 0.03, 0.46, 0.5)], sky: sky(0.02 + air * 0.62, 0.4, 0.34, 0.66), life, water };
    case 'mesa': return { ground: [hsl(h * 0.1 - 0.02, 0.5, 0.16), hsl(h * 0.1, 0.5, 0.3), hsl(h * 0.1 + 0.03, 0.45, 0.46)], sky: sky(0.5 + air * 0.25, 0.45, 0.3, 0.68), life, water };
    case 'ice': return { ground: [hsl(0.55 + h * 0.1, 0.25, 0.5), hsl(0.55 + h * 0.1, 0.2, 0.76), hsl(0.56, 0.2, 0.93)], sky: sky(0.55 + air * 0.2, 0.4, 0.2, 0.6), life, water };
    case 'crystal': return { ground: [hsl(h, 0.3, 0.13), hsl(h, 0.28, 0.27), hsl(h + 0.05, 0.25, 0.45)], sky: sky(h + 0.5, 0.45, 0.12, 0.42), life: [hsl(plant, 0.75, 0.45), hsl(plant + 0.08, 0.7, 0.55), hsl(plant + 0.12, 0.95, 0.7)], water };
    case 'lava': return { ground: ['#140f0d', '#2b211d', '#4a3a32'], sky: sky(0.02 + air * 0.04, 0.6, 0.1, 0.34), life, water };
    case 'toxic': return { ground: [hsl(0.08 + h * 0.1, 0.25, 0.08), hsl(0.1 + h * 0.1, 0.22, 0.18), hsl(0.14 + h * 0.1, 0.24, 0.3)], sky: sky(0.16 + h * 0.2, 0.5, 0.34, 0.58), life, water: hsl(0.2 + h * 0.2, 0.9, 0.24) };
    case 'fungus': return { ground: [hsl(h, 0.25, 0.12), hsl(h, 0.28, 0.24), hsl(h + 0.05, 0.3, 0.38)], sky: sky(plant + 0.45, 0.35, 0.14, 0.4), life, water };
    case 'cloud': return { ground: [hsl(h, 0.4, 0.42), hsl(h + 0.03, 0.35, 0.62), hsl(h + 0.06, 0.32, 0.82)], sky: sky(h + 0.04, 0.45, 0.32, 0.74), life, water };
    case 'plasma': return { ground: ['#7a1c04', '#ff6a12', '#ffd27a'], sky: ['#1a0500', '#ff7a22', '#ff5a10', '#fff0d0'], life, water };
    case 'ruins': return { ground: [hsl(h * 0.15, 0.2, 0.13), hsl(h * 0.15, 0.22, 0.25), hsl(h * 0.15, 0.2, 0.4)], sky: sky(0.55 + air * 0.3, 0.35, 0.22, 0.6), life, water };
    default: return { ground: [hsl(h * 0.14, 0.3, 0.17), hsl(plant, 0.34, 0.27), hsl(0.11, 0.38, 0.62)], sky: sky(0.5 + air * 0.35, 0.5, 0.26, 0.62), life, water };
  }
}

const GRAVITY: Partial<Record<WorldKind, number>> = { barren: 0.25, cloud: 0.9, plasma: 1.4 };

/** Everything that circles a star, planets first, then their moons. */
export function worldsOf(star: AlienStar): AlienWorld[] {
  const rand = stream(star.seed), count = star.name === 'TRAPPIST-1' ? 7 : 2 + Math.floor(rand() * 6), planets: AlienWorld[] = [], moons: AlienWorld[] = [];
  const base = star.id.slice(2);
  const make = (suffix: string, name: string, kind: WorldKind, radius: number, rest: Pick<AlienWorld, 'orbit' | 'bearing' | 'lift' | 'parent'>): AlienWorld => {
    const seed = mix(star.seed, suffix.length, ...[...suffix].map((c) => c.charCodeAt(0)));
    return { id: `x:${base}.${suffix}`, name, kind, seed, radius, gravity: (GRAVITY[kind] ?? 1) * (0.45 + 0.8 * stream(seed)()), style: styleOf(kind, seed), tilt: rand() * 32, ...rest };
  };
  const warm = Math.sqrt(star.light) * 1e8;
  let orbit = Math.max(star.radius * 14, warm * (0.2 + rand() * 0.2));
  for (let i = 0; i < count; i++) {
    const heat = orbit / warm, roll = rand();
    // Close in it is molten or bare, further out it can live, beyond that it freezes or swells with gas.
    const kinds: WorldKind[] = heat < 0.42 ? ['lava', 'barren', 'dunes', 'toxic'] : heat < 1.9 ? ['forest', 'ocean', 'fungus', 'mesa', 'dunes', 'ruins', 'crystal', 'toxic', 'forest', 'ocean'] : ['cloud', 'ice', 'cloud', 'crystal', 'barren', 'cloud'];
    const kind = kinds[Math.floor(roll * kinds.length)];
    const radius = kind === 'cloud' ? 3.4e5 + rand() * 8e5 : 3.4e4 + rand() * 8.5e4, letter = String.fromCharCode(98 + i);
    planets.push(make(letter, `${star.name} ${letter}`, kind, radius, { orbit, bearing: rand() * 360, lift: (rand() - 0.5) * 9 }));
    const many = kind === 'cloud' ? 1 + Math.floor(rand() * 3) : rand() < 0.4 ? 1 : 0;
    for (let k = 0; k < many; k++) {
      const pick = rand(), moon: WorldKind = heat > 1.9 ? (pick < 0.45 ? 'ice' : pick < 0.7 ? 'barren' : pick < 0.85 ? 'crystal' : 'fungus') : pick < 0.6 ? 'barren' : pick < 0.8 ? 'mesa' : 'forest';
      const roman = ['I', 'II', 'III'][k];
      moons.push(make(`${letter}${k + 1}`, `${star.name} ${letter} ${roman}`, moon, Math.min(radius * 0.4, 9e3 + rand() * 3.2e4), { orbit: 3.4 + k * 2.6 + rand(), bearing: rand() * 360, lift: (rand() - 0.5) * 12, parent: i }));
    }
    orbit *= 1.45 + rand() * 0.5;
  }
  return [...planets, ...moons, ...builtRound(star, planets)];
}

const WONDERS: Record<Shape, string> = { swarm: 'Mirror Swarm', ring: 'Ringworld', station: 'Battle Station', forge: 'Forge World' };
/** What the people of the ruled galaxy have raised round a star: one great work or two, and all four at their capital. */
function builtRound(star: AlienStar, planets: AlienWorld[]): AlienWorld[] {
  if (!star.id.startsWith(`x:${RULED_GALAXY}.`)) return [];
  const rand = stream(star.seed ^ 0x1f83d9ab), first = Math.floor(rand() * 4), all = star.id === capital().id, shapes = (['ring', 'swarm', 'station', 'forge'] as const).filter((_, i) => all || i === first || rand() < 0.22);
  return shapes.map((shape, i) => {
    const seed = mix(star.seed, 91, i), host = planets.reduce((big, p, k) => (p.radius < 2e5 && k !== first ? k : big), 0);
    // The gun hangs over the world it is trained on; the rest have orbits to themselves.
    const place = shape === 'swarm' ? { radius: star.radius * 5.5, orbit: 0 } : shape === 'station' ? { radius: 2.6e4, orbit: 5.5, parent: host } : { radius: shape === 'ring' ? 4.2e5 : 1.3e5, orbit: planets[0].orbit * (shape === 'ring' ? 1.22 : 0.86) };
    return { id: `${star.id}.${shape}`, name: `${star.name} ${WONDERS[shape]}`, kind: shape === 'ring' ? 'forest' : 'barren', seed, bearing: planets[0].bearing + 40 + i * 70, lift: 4, gravity: 0.9, style: styleOf('barren', seed), tilt: shape === 'ring' ? 38 : 12, structure: shape, ...place };
  });
}
let throne: AlienStar | null = null;
/** The star the ruled galaxy is ruled from. */
export function capital(): AlienStar {
  for (let x = 48; !throne; x++) throne = starIn(RULED_GALAXY, x, 0, 6);
  return throne;
}

/** Finds a star or a world again from its id. */
export function lookUp(id: AlienId): { star: AlienStar; world: AlienWorld | null } | null {
  const [galaxy, cx, cy, cz] = id.slice(2).split('.').map(Number), star = starIn(galaxy, cx, cy, cz);
  return star && { star, world: worldsOf(star).find((w) => w.id === id) ?? null };
}
export const isAlien = (id: string): id is AlienId => id.startsWith('x:');

export interface GalaxyRecord { name: string; at: readonly [number, number, number]; lean: readonly [number, number, number]; tint: string }
/** Our own first; places are measured from its core, in galaxy radii. */
export const GALAXIES: readonly GalaxyRecord[] = [
  { name: 'Milky Way', at: [0, 0, 0], lean: [0.95, 0.6, 0.35], tint: '#ffffff' },
  { name: 'Andromeda', at: [6.5, 9, -7], lean: [0.4, 1.9, -0.6], tint: '#dfe6ff' },
  { name: 'Triangulum', at: [-9, 5.5, 8], lean: [-0.8, 0.2, 0.9], tint: '#cfe4ff' },
  { name: 'Whirlpool', at: [12, -5, 8], lean: [1.4, 2.6, 0.2], tint: '#e8d9ff' },
  { name: 'Sombrero', at: [-8, -11, -7], lean: [0.1, 0.8, 1.2], tint: '#ffe6c4' },
  { name: 'Pinwheel', at: [3, 5, -15], lean: [-1.1, 3.1, 0.5], tint: '#d2f0ff' },
  { name: 'Cartwheel', at: [-16, 9, -4], lean: [0.7, 4.0, -1.0], tint: '#ffd8e6' },
  { name: "Hoag's Object", at: [5, 18, 8], lean: [2.0, 1.1, 0.1], tint: '#cfd9ff' },
  { name: 'Black Eye', at: [15, 4, -13], lean: [-0.4, 5.2, 0.8], tint: '#ffe0d0' },
];

/** Place in the list of the one galaxy whose people rule nearly every world in it, too far off for us to have noticed. */
export const RULED_GALAXY = 7;

/** A named star's most welcoming world, or its star when nothing there is. */
export function worldAt(name: string): AlienId | null {
  const star = starsNear(0, SUN_AT, 5).find((s) => s.name === name);
  if (!star) return null;
  const worlds = worldsOf(star), kind = (['forest', 'ocean', 'fungus', 'crystal'] as const).find((k) => worlds.some((w) => w.kind === k));
  return worlds.find((w) => w.kind === kind)?.id ?? worlds[0].id;
}
/** Any world of any star of any galaxy. */
export function anyWorld(): AlienId {
  for (;;) {
    const galaxy = Math.floor(Math.random() * GALAXIES.length), a = Math.random() * 6.28, r = (0.05 + 0.9 * Math.sqrt(Math.random())) * GALAXY_RADIUS;
    const star = starIn(galaxy, Math.floor((Math.cos(a) * r) / CELL), Math.floor(Math.random() * 3) - 1, Math.floor((Math.sin(a) * r) / CELL));
    if (!star) continue;
    const worlds = worldsOf(star);
    return worlds[Math.floor(Math.random() * worlds.length)].id;
  }
}

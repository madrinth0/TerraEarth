import * as THREE from 'three';
import { deepen } from './surfaceTextures';
import { composeWatershedNetwork, getWorldSimulationInterval } from './worldSystems';
import { DESTINATIONS, findNearestWorldDestination, laneSide } from '../data/destinations';
import type { DestinationId } from '../types';
import { buildCarBody, buildCarCabin, cabinStyle, buildWheel } from './carBody';
import { createHeadlightBeams, GroundShadows, isMoverNight } from './moverGround';
import { GrassField, stoneGeometry, tuftGeometry, type GrassSampler } from './grassField';
import { StaticBatcher } from './staticBatcher';
import { applyFoliageShader, createBroadCrown } from './foliage';
import { CityArchitecture, type ArchStyle, type BuildingSpec, streetEntrance } from './cityArchitecture';
import { tintForStyle } from './cityLayout';
import { manageInstances, manageInstancesIn } from './instanceLod';
import {
  buildDualLampGeo,
  type RoadLaneSpec,
} from './livingCity';
import { createWildflowerMaterial,
  createFireHydrantGeo,
  createOrganicTreeGeometries,
  createParkBenchGeo,
  perturbGeometryWatertight,
} from './organicGeometry';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { applyWorldQualityPass } from './qualityOverhaul';
import { createRealWorldVenue } from './realWorldPlaces';
import { venueForDistrict } from './placement';
import {
  applyUrbanFidelityShader,
  applyWeatherSurfaceShader,
  createCityFacadeMaterial,
  type UrbanShaderUniforms,
} from './urbanShader';
import type { GrabbableEntityKind, GrabbableEntitySpec } from './godModeEffects';
import { createWorldDetailKit } from './worldDetail';
import { clearTerrainDamage, createTerrainCrater, getTerrainDamageOffset, type TerrainCrater } from './terrainDamage';
import { DistantTerrain } from './distantTerrain';
import { landHeightAt } from './standingGround';
import { OutskirtsCrowd, type Walker } from './outskirtsCrowd';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_TEMPLATE_RADIUS, cityPad, createUrbanRegionSample, isCityTerrainChunkOwned, riverDepth, sampleUrbanRegion } from './worldRegions';

export type InfiniteBiomeKind =
  | 'suburbs'
  | 'farmland'
  | 'forest'
  | 'rainforest'
  | 'savanna'
  | 'tundra'
  | 'volcanic'
  | 'canyon'
  | 'desert'
  | 'ocean'
  | 'megacity'
  | 'mountains'
  | 'cherry-blossom'
  | 'redwood-forest'
  | 'mediterranean'
  | 'coral-atoll'
  | 'alpine-meadow'
  | 'badlands-mesa'
  | 'wetlands'
  | 'mangrove'
  | 'steppe'
  | 'salt-flat'
  | 'cloud-forest'
  | 'fjord';

import type { InteriorArchetype } from '../types';

export interface ProceduralChunkPortal {
  id: InteriorArchetype;
  label: string;
  worldPos: THREE.Vector3;
  /** The way the door looks out. */
  rotY: number;
  triggerRadius: number;
  seed: number;
}

export interface InfiniteWorldHandle {
  setGrassEnabled: (enabled: boolean) => void;
  /** Lateral world coordinate of a highway corridor's centreline. */
  roadCentre: (_axis: 'x' | 'z', corridor: number, along: number) => number;
  group: THREE.Group;
  update: (
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    activeHubRoads?: RoadLaneSpec[],
    viewerY?: number,
    dt?: number,
    activeHubBuildings?: readonly Footprint[]
  ) => { biomeName: string; biomeKind: InfiniteBiomeKind; groundHeight: number };
  updateTraffic: (
    elapsed: number,
    dt: number,
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    /** Share of the cars that are on the road, 0..1. */
    volume?: number
  ) => void;
  getGroundHeightAt: (worldX: number, worldZ: number) => number;
  /** Digs a crater and returns the height the ground had there. */
  damageTerrainAt: (worldX: number, worldZ: number, radius: number, depth: number) => number;
  resetTerrainDamage: () => void;
  getActivePortals: () => ProceduralChunkPortal[];
  hijackNearestWorldProp: (
    worldOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxRange: number,
    cars?: 'take' | 'look'
  ) => GrabbableEntitySpec | null;
  restoreAllHijackedProps: () => void;
  dispose: () => void;
}

export const INFINITE_WORLD_CHUNK_SIZE = 320;
const CHUNK_SIZE = INFINITE_WORLD_CHUNK_SIZE;
const STREAM_RADIUS = 2; // 5x5 chunks around camera (~1,600m span, ~2x fewer draw calls than 7x7)
const EVICT_RADIUS = 3;
/** The ground everything outside the cities is drawn with; cities borrow it for their own surroundings. */
export const sharedTerrain: { material: THREE.Material | null } = { material: null };

export const HERO_CITY_CORE_RADIUS = CITY_TEMPLATE_RADIUS;

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function ridgedFbm2D(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(valueNoise2D(x * freq, z * freq) * 2.0 - 1.0);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / norm;
}

function chunkRand(cx: number, cz: number, salt = 0): () => number {
  let a = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shared mathematical heightfield for the Grand Canyon so hero gorge & infinite chunks stitch seamlessly forever!
 */
const COLORADO_BED = 6;
/** Edge of the rim where the glass walkway leaves it, relative to the canyon's centre; the ground behind is level. */
export const SKYWALK = { x: 1038, y: 208, z: 45 };
export const CANYON_REACH = { full: 1900, gone: 3000 };

/** Metres from the centre line of the Colorado River, which follows the canyon floor. */
function distanceToColorado(localX: number, localZ: number): number {
  const lean = Math.cos(localZ * 0.0032) * 0.784 - Math.sin(localZ * 0.0074) * 0.533 + Math.cos(localZ * 0.0011) * 0.352;
  return Math.abs(localX - Math.sin(localZ * 0.0032) * 245 - Math.cos(localZ * 0.0074) * 72 - Math.sin(localZ * 0.0011) * 320) / Math.sqrt(1 + lean * lean);
}

/** The wall from river to rim, as [metres out, metres up]: soft beds weather into slopes, hard ones stand as cliffs. */
const CANYON_WALL: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [44, 0], [58, 5], [104, 34], [205, 45], [232, 88], [286, 104], [298, 118], [340, 132], [354, 148], [398, 164], [420, 199], [450, 203],
];

export function getGrandCanyonHeightAt(localX: number, localZ: number): number {
  const river = distanceToColorado(localX, localZ);
  const rim = CANYON_WALL[CANYON_WALL.length - 1];
  // Side canyons run along one contour of a broad noise field; dividing by its slope gives metres.
  const nx = localX * 0.00125 + 9.3, nz = localZ * 0.00125 - 4.1, e = 0.02;
  const n = valueNoise2D(nx, nz), slope = Math.hypot(valueNoise2D(nx + e, nz) - n, valueNoise2D(nx, nz + e) - n) / e * 0.00125;
  const side = Math.abs(n - 0.5) / Math.max(slope, 0.0005) + 50 + THREE.MathUtils.smoothstep(river, 150, 1100) * 420;
  const soft = Math.max(0, 70 - Math.abs(river - side)) / 70;
  // Rain gullies fret every ledge.
  const fret = (ridgedFbm2D(localX * 0.0078 + 3.1, localZ * 0.0078 - 8.4, 2) - 0.45) * 74 + (valueNoise2D(localX * 0.026, localZ * 0.026) - 0.5) * 16;
  const d = Math.min(river, side) - soft * soft * 17 + fret * THREE.MathUtils.smoothstep(river, 60, 260);
  let height = rim[1];
  for (let i = 1; i < CANYON_WALL.length; i++) {
    const [d1, h1] = CANYON_WALL[i];
    if (d >= d1) continue;
    const [d0, h0] = CANYON_WALL[i - 1];
    height = h0 + (h1 - h0) * Math.max(0, d - d0) / (d1 - d0);
    break;
  }
  const plateau = THREE.MathUtils.smoothstep(d, 420, 760) * (fbm2D(localX * 0.0021 + 5, localZ * 0.0021, 2) * 26 - 6);
  const rough = (valueNoise2D(localX * 0.031 + 7, localZ * 0.031) - 0.5) * 5 * THREE.MathUtils.smoothstep(d, 50, 110);
  const level = 1 - THREE.MathUtils.smoothstep(Math.hypot(localX - SKYWALK.x - 24, localZ - SKYWALK.z), 36, 84);
  return THREE.MathUtils.lerp(COLORADO_BED + height + plateau + rough, SKYWALK.y, level * THREE.MathUtils.smoothstep(d, 392, 418));
}

/**
 * Shared dry elevated heightfield for Giza & Sahara Desert — strictly ABOVE water everywhere!
 */
export function getGizaDesertHeightAt(localX: number, localZ: number): number {
  const distFromPyramids = Math.hypot(localX, localZ);
  const isCairoZone = localX > 240 && localX < 980 && Math.abs(localZ) < 680;
  if (isCairoZone) {
    const gentleSlope = THREE.MathUtils.smoothstep(localX, 240, 420) * 1.2;
    return 1.6 + gentleSlope;
  }

  const duneBlend = THREE.MathUtils.smoothstep(distFromPyramids, 320, 760);
  const duneY =
    (Math.sin(localX * 0.0062 + localZ * 0.0041) * 16 +
      Math.cos(localX * 0.0125 - localZ * 0.0088) * 8.5 +
      Math.sin(localX * 0.024) * 3.2 +
      18) *
    duneBlend;

  return 1.4 + Math.max(0, duneY);
}

/**
 * Shared alpine ridge heightfield for Swiss Alps & Great Wall mountain regions!
 */
export function getAlpineMountainHeightAt(localX: number, localZ: number): number {
  const valleyFlat = THREE.MathUtils.smoothstep(Math.hypot(localX - 80, localZ - 140), 110, 440);
  const ridge =
    Math.abs(Math.sin(localX * 0.0038 + localZ * 0.0029)) * 165 +
    Math.cos(localX * 0.0082 - localZ * 0.0071) * 42 +
    Math.sin(localX * 0.019 + localZ * 0.015) * 14;
  return Math.max(5.5, 5.5 + ridge * valleyFlat);
}

/**
 * Shared winding ridge heightfield for Beijing's Great Wall of China!
 */
export function getGreatWallHeightAt(localX: number, localZ: number): number {
  const wallZ = Math.sin(localX * 0.0028) * 185 + Math.cos(localX * 0.0065) * 65;
  const dRidge = Math.abs(localZ - wallZ);
  const spine = Math.exp(-(dRidge * dRidge) / 92000) * 125;
  const undulation = Math.sin(localX * 0.0055) * 34 + Math.cos(localX * 0.011 + localZ * 0.007) * 18;
  return Math.max(8, 22 + spine + undulation);
}

const CANYON_ORIGIN = DESTINATIONS.find((d) => d.id === 'grand-canyon')?.worldOrigin ?? [-9600, 640];
const GIZA_ORIGIN = DESTINATIONS.find((d) => d.id === 'giza')?.worldOrigin ?? [4200, 6200];
const RIO_ORIGIN = DESTINATIONS.find((d) => d.id === 'rio')?.worldOrigin ?? [-600, 5600];
export const ALPS_ORIGIN = DESTINATIONS.find((d) => d.id === 'swiss-alps')?.worldOrigin ?? [7600, -1800];
const WALL_ORIGIN = DESTINATIONS.find((d) => d.id === 'great-wall')?.worldOrigin ?? [16400, 600];
const REYKJAVIK_ORIGIN = DESTINATIONS.find((d) => d.id === 'reykjavik')?.worldOrigin ?? [2000, -4800];
const DUBAI_ORIGIN = DESTINATIONS.find((d) => d.id === 'dubai')?.worldOrigin ?? [13200, 6200];
const TOKYO_ORIGIN = DESTINATIONS.find((d) => d.id === 'tokyo')?.worldOrigin ?? [18800, 2200];
const SF_ORIGIN = DESTINATIONS.find((d) => d.id === 'san-francisco')?.worldOrigin ?? [-5200, 1400];
const ROME_ORIGIN = DESTINATIONS.find((d) => d.id === 'rome')?.worldOrigin ?? [8200, 1200];
const ATHENS_ORIGIN = DESTINATIONS.find((d) => d.id === 'athens')?.worldOrigin ?? [9800, 2600];

const ALL_HERO_HUB_ORIGINS: Array<[number, number]> = DESTINATIONS.map(
  (d) => d.worldOrigin as [number, number]
);

const urbanRegionScratch = createUrbanRegionSample();

function isNearAnyHeroHub(wx: number, wz: number, radius: number): boolean {
  const rSq = radius * radius;
  for (let i = 0; i < ALL_HERO_HUB_ORIGINS.length; i++) {
    const dx = wx - ALL_HERO_HUB_ORIGINS[i][0];
    const dz = wz - ALL_HERO_HUB_ORIGINS[i][1];
    if (dx * dx + dz * dz < rSq) return true;
  }
  return false;
}

const BIOME_LABELS: Record<InfiniteBiomeKind, string> = {
  suburbs: 'Metro Suburbs & Parks',
  farmland: 'Rural Farmland & Hay Valleys',
  forest: 'Emerald Hills & Timber Forest',
  rainforest: 'Tropical Emerald Rainforest',
  savanna: 'Golden Acacia Savanna',
  tundra: 'Arctic Tundra & Glacial Ice',
  volcanic: 'Volcanic Basalt Highlands',
  canyon: 'Endless Red-Rock Canyons',
  desert: 'Sahara Sand Dunes',
  ocean: 'Coastal Archipelago & Ocean',
  megacity: 'Procedural Metropolis',
  mountains: 'Alpine Peaks & Pine Valleys',
  'cherry-blossom': 'Sakura Cherry Blossom Valleys',
  'redwood-forest': 'Giant Coastal Redwood Groves',
  mediterranean: 'Mediterranean Olive & Cypress Hills',
  'coral-atoll': 'Turquoise Coral Atoll & Lagoons',
  'alpine-meadow': 'Highland Wildflower Meadows',
  'badlands-mesa': 'Terracotta Badlands & Hoodoo Mesas',
  wetlands: 'Temperate Wetlands & Reed Marshes',
  mangrove: 'Tropical Mangrove Coast & Tidal Roots',
  steppe: 'Open Grassland Steppe & Dry Prairie',
  'salt-flat': 'White Salt Pan & Evaporite Desert',
  'cloud-forest': 'High-Altitude Cloud Forest',
  fjord: 'Glacial Fjords & Coastal Pine Ridges',
};

export function getInfiniteBiomeName(biome: InfiniteBiomeKind): string {
  return BIOME_LABELS[biome];
}

/**
 * Classifies any (worldX, worldZ) across the infinite continuous Earth into 18 rich biomes!
 */
export function sampleInfiniteBiome(worldX: number, worldZ: number): InfiniteBiomeKind {
  // Landmark biome edges use a low-frequency warped distance field rather than
  // perfect circles. The warp is world-anchored, so chunk load order cannot change it.
  const biomeEdgeWarp = (valueNoise2D(worldX * 0.00115 + 63.7, worldZ * 0.00115 - 28.4) - 0.5) * 260;
  const organicDistance = (dx: number, dz: number) => Math.sqrt(dx * dx + dz * dz) + biomeEdgeWarp;
  if (organicDistance(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]) < 2500) return 'canyon';
  if (organicDistance(worldX - GIZA_ORIGIN[0], worldZ - GIZA_ORIGIN[1]) < 2150) return 'desert';

  const urbanRegion = sampleUrbanRegion(worldX, worldZ, urbanRegionScratch, false);
  const dDubai = organicDistance(worldX - DUBAI_ORIGIN[0], worldZ - DUBAI_ORIGIN[1]);
  if (dDubai < 2100 && urbanRegion.urbanDensity <= 0.075) return 'desert';
  const dRio = organicDistance(worldX - RIO_ORIGIN[0], worldZ - RIO_ORIGIN[1]);
  if (dRio < 2200 && urbanRegion.urbanDensity <= 0.075) return 'rainforest';

  const dAlps = organicDistance(worldX - ALPS_ORIGIN[0], worldZ - ALPS_ORIGIN[1]);
  if (dAlps < 1950) return 'mountains';
  if (dAlps < 2550) return 'alpine-meadow';
  if (organicDistance(worldX - WALL_ORIGIN[0], worldZ - WALL_ORIGIN[1]) < 2200) return 'mountains';
  const dReykjavik = organicDistance(worldX - REYKJAVIK_ORIGIN[0], worldZ - REYKJAVIK_ORIGIN[1]);
  if (dReykjavik < 2250 && urbanRegion.urbanDensity <= 0.075) {
    return worldX > REYKJAVIK_ORIGIN[0] ? 'volcanic' : 'tundra';
  }
  const dTokyo = organicDistance(worldX - TOKYO_ORIGIN[0], worldZ - TOKYO_ORIGIN[1]);
  if (dTokyo >= 1640 && dTokyo < 2450) return 'cherry-blossom';
  const dSf = organicDistance(worldX - SF_ORIGIN[0], worldZ - SF_ORIGIN[1]);
  if (dSf >= 1640 && dSf < 2450) return 'redwood-forest';
  const dRome = organicDistance(worldX - ROME_ORIGIN[0], worldZ - ROME_ORIGIN[1]);
  const dAthens = organicDistance(worldX - ATHENS_ORIGIN[0], worldZ - ATHENS_ORIGIN[1]);
  if ((dRome >= 1640 && dRome < 2450) || (dAthens >= 1640 && dAthens < 2450)) return 'mediterranean';

  if (urbanRegion.urbanDensity > 0.35) return 'megacity';
  if (urbanRegion.urbanDensity > 0.075) return 'suburbs';
  if (urbanRegion.fringeDensity > 0.12 || urbanRegion.suburbDensity > 0.04) return 'farmland';

  // Infinite deterministic 24-biome climate + geology noise!
  const continental = fbm2D(worldX * 0.0002 + 11.3, worldZ * 0.0002 - 7.1, 3);
  const heat = fbm2D(worldX * 0.00017 - 34.7, worldZ * 0.00017 + 19.2, 2);
  const moisture = valueNoise2D(worldX * 0.00019 + 47.9, worldZ * 0.00019 - 28.6);
  const urban = fbm2D(worldX * 0.0004 + 82.1, worldZ * 0.0004 + 53.4, 2);

  if (continental < 0.27) return 'ocean';
  if (continental < 0.33) {
    return heat > 0.56 ? 'coral-atoll' : 'ocean';
  }
  if (continental > 0.70 && heat < 0.30 && moisture > 0.46) return 'fjord';
  if (heat > 0.54 && moisture > 0.72) return 'mangrove';
  if (heat > 0.36 && heat < 0.55 && moisture > 0.72) return 'wetlands';
  if (heat > 0.38 && heat < 0.60 && moisture > 0.65 && moisture <= 0.72) return 'cloud-forest';
  if (heat > 0.55 && moisture < 0.22) return 'salt-flat';
  if (heat > 0.40 && heat < 0.62 && moisture < 0.34) return 'steppe';
  if (continental > 0.74) {
    if (heat > 0.62) return 'volcanic';
    if (heat > 0.51 && moisture < 0.44) return 'badlands-mesa';
    if (heat > 0.47) return 'canyon';
    return 'mountains';
  }
  if (continental > 0.67 && heat < 0.46) return 'alpine-meadow';
  if (heat < 0.28) return 'tundra';
  if (heat > 0.66) return moisture > 0.56 ? 'rainforest' : 'desert';
  if (heat > 0.56 && moisture < 0.42) return 'savanna';
  if (heat > 0.51 && moisture >= 0.42 && moisture < 0.53) return 'mediterranean';
  if (urban > 0.66 && continental > 0.43 && continental < 0.66) return 'megacity';
  if (urban > 0.55) return 'suburbs';
  if (moisture > 0.66) return heat > 0.48 ? 'rainforest' : 'redwood-forest';
  if (moisture > 0.56 && heat >= 0.38 && heat <= 0.52) return 'cherry-blossom';
  if (heat > 0.45) return 'farmland';
  return 'forest';
}

/**
 * 100% Continuous, C1-smooth planetary heightfield across ALL 24 biomes & 124 hero hubs!
 * Every adjacent chunk edge evaluates the exact same continuous function — ZERO 100m cliff walls or gaps!
 */
/**
 * Continuous geological fields shared by every chunk and by all terrain queries.
 * The warped ridge field creates connected mountain belts; contour-based drainage
 * cuts broad river valleys and smaller tributaries into the same height function.
 * All inputs are absolute world coordinates, so chunk borders are deterministic.
 */
function sampleTectonicUplift(worldX: number, worldZ: number, continental: number): number {
  const warpX = (valueNoise2D(worldX * 0.000115 + 31.7, worldZ * 0.000115 - 8.4) - 0.5) * 820;
  const warpZ = (valueNoise2D(worldX * 0.000115 - 17.2, worldZ * 0.000115 + 42.1) - 0.5) * 820;
  const wx = (worldX + warpX) * 0.00052 + 4.8;
  const wz = (worldZ + warpZ) * 0.00052 - 12.6;
  const broadRidge = 1 - Math.abs(valueNoise2D(wx, wz) * 2 - 1);
  const fineRidge = 1 - Math.abs(valueNoise2D(wx * 2.7 + 3.1, wz * 2.7 - 6.4) * 2 - 1);
  const belt = broadRidge * 0.72 + fineRidge * 0.28;
  const crest = Math.pow(Math.max(0, belt - 0.34), 1.72);
  const foothill = Math.pow(Math.max(0, belt - 0.22), 1.35);
  const continentalMask = THREE.MathUtils.smoothstep(continental, 0.53, 0.76);
  return (crest * 235 + foothill * 34) * continentalMask;
}

interface DrainageFieldSample {
  network: number;
  floodplain: number;
  flow: number;
}

function sampleDrainageField(worldX: number, worldZ: number, moisture: number): DrainageFieldSample {
  // Stable world-space channel field. Main channels follow the broad basin contours;
  // a second, finer field cuts feeder channels into the same drainage corridors.
  const basin = valueNoise2D(worldX * 0.00031 + 71.3, worldZ * 0.00031 - 29.1);
  const tributary = valueNoise2D(worldX * 0.00083 - 16.8, worldZ * 0.00083 + 53.2);
  const feeder = valueNoise2D(worldX * 0.00171 + 24.6, worldZ * 0.00171 - 61.8);
  const mainChannel = Math.min(Math.abs(basin - 0.37), Math.abs(basin - 0.55), Math.abs(basin - 0.71));
  const tributaryDistance = Math.min(Math.abs(tributary - 0.29), Math.abs(tributary - 0.52), Math.abs(tributary - 0.75));
  const feederDistance = Math.abs(feeder - 0.5);
  return composeWatershedNetwork(mainChannel, tributaryDistance, feederDistance, moisture);
}

function sampleDrainageIncision(worldX: number, worldZ: number, moisture: number): number {
  const field = sampleDrainageField(worldX, worldZ, moisture);
  // Higher-order channels cut deeper than weak feeder channels; floodplains
  // broaden the valley floor without flattening the surrounding watershed.
  const incision = (3.2 + moisture * 15.8) * field.flow;
  return incision + field.floodplain * (1.2 + moisture * 2.4);
}

function sampleNaturalGroundHeight(worldX: number, worldZ: number): number {
  const urbanRegion = sampleUrbanRegion(worldX, worldZ, urbanRegionScratch, false), pad = cityPad(urbanRegion.distance);
  // City ground is flat whatever lies beneath it.
  if (pad >= 1 && urbanRegion.distance <= 1100) return 0;

  // 1. Base continuous procedural Earth topography (multi-octave ridged mountains + rolling valleys + atolls)
  // Every layer below is only worked out where its weight is not zero.
  const continental = fbm2D(worldX * 0.0002 + 11.3, worldZ * 0.0002 - 7.1, 3);
  const heat = fbm2D(worldX * 0.00017 - 34.7, worldZ * 0.00017 + 19.2, 2);
  const urban = fbm2D(worldX * 0.0004 + 82.1, worldZ * 0.0004 + 53.4, 2);

  // Smooth ocean floor -> coral atoll ring -> shoreline -> inland transition
  const landMask = THREE.MathUtils.smoothstep(continental, 0.25, 0.37);
  const islandNoise = landMask < 1 ? fbm2D(worldX * 0.0018, worldZ * 0.0018, 3) : 0;
  const oceanBase = -8.5 + Math.max(0, islandNoise - 0.58) * 54;

  // Multi-octave rolling hills + ridged tectonic alpine peaks & stepped mesa plateaus
  const roll = fbm2D(worldX * 0.00125 + 4.1, worldZ * 0.00125 - 2.7, 3);
  const mtnWeight = THREE.MathUtils.smoothstep(continental, 0.65, 0.79);
  const ridgeNoise = mtnWeight > 0 && landMask > 0 ? ridgedFbm2D(worldX * 0.00085 + 5, worldZ * 0.00085 - 9, 4) : 0;
  const ridgeH = Math.pow(Math.max(0, ridgeNoise - 0.18), 1.55) * 285;
  const tectonicUplift = continental > 0.53 ? sampleTectonicUplift(worldX, worldZ, continental) : 0;

  // Urban valleys gently flatten toward 2.2m dry elevation so procedural suburbs/megacities never sit below water
  const climateUrbanFlat =
    THREE.MathUtils.smoothstep(urban, 0.52, 0.62) *
    THREE.MathUtils.smoothstep(continental, 0.35, 0.43) *
    (1 - mtnWeight);
  const urbanFlat = THREE.MathUtils.clamp(
    Math.max(
      climateUrbanFlat,
      urbanRegion.coreDensity * 0.98 + urbanRegion.suburbDensity * 0.18
    ),
    0,
    1
  );
  const tundraDepress =
    THREE.MathUtils.smoothstep(0.32, 0.22, heat) * THREE.MathUtils.smoothstep(0.36, 0.2, roll) * 4.2;

  let h = THREE.MathUtils.lerp(
    oceanBase,
    1.8 + roll * 26 + ridgeH * mtnWeight + tectonicUplift - tundraDepress,
    landMask
  );
  // Fluvial erosion is strongest in moist, elevated terrain and fades naturally across dry basins.
  const drainageWeight = landMask * (1 - urbanFlat) * THREE.MathUtils.smoothstep(continental, 0.31, 0.48);
  if (drainageWeight > 0) h -= sampleDrainageIncision(worldX, worldZ, fbm2D(worldX * 0.00019 + 47.9, worldZ * 0.00019 - 28.6, 2)) * drainageWeight;
  h = THREE.MathUtils.lerp(h, 2.2, urbanFlat * 0.92);

  // Fine-scale geomorphology: broad heightfields alone look airbrushed at
  // flight altitude. Add two continuous, world-space erosion bands for
  // broken foothills, rocky shoulders and subtle ground undulation. The
  // urban mask keeps roads, runways and city pads stable.
  const reliefMask = landMask * (1 - urbanFlat * 0.985);
  const surfaceGrain = reliefMask > 0 ? fbm2D(worldX * 0.0091 + 18.7, worldZ * 0.0091 - 36.2, 3) : 0;
  const talusGrain = reliefMask > 0 ? ridgedFbm2D(worldX * 0.021 + 7.4, worldZ * 0.021 - 13.8, 2) : 0;
  const foothillRelief = THREE.MathUtils.smoothstep(continental, 0.48, 0.72);
  h += ((surfaceGrain - 0.5) * 2.1 + (talusGrain - 0.5) * 1.25 * (0.35 + foothillRelief)) * reliefMask;

  // 2. Smoothly blend each hero region's signature terrain over a generous 650m transition skirt!
  const dCanyon = Math.sqrt((worldX - CANYON_ORIGIN[0]) ** 2 + (worldZ - CANYON_ORIGIN[1]) ** 2);
  if (dCanyon < CANYON_REACH.gone) {
    const w = 1 - THREE.MathUtils.smoothstep(dCanyon, CANYON_REACH.full, CANYON_REACH.gone);
    h = THREE.MathUtils.lerp(h, getGrandCanyonHeightAt(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]), w);
  }

  const dGiza = Math.sqrt((worldX - GIZA_ORIGIN[0]) ** 2 + (worldZ - GIZA_ORIGIN[1]) ** 2);
  if (dGiza < 2450) {
    const w = 1 - THREE.MathUtils.smoothstep(dGiza, 1650, 2450);
    h = THREE.MathUtils.lerp(h, getGizaDesertHeightAt(worldX - GIZA_ORIGIN[0], worldZ - GIZA_ORIGIN[1]), w);
  }

  const dAlps = Math.sqrt((worldX - ALPS_ORIGIN[0]) ** 2 + (worldZ - ALPS_ORIGIN[1]) ** 2);
  if (dAlps < 2450) {
    const w = 1 - THREE.MathUtils.smoothstep(dAlps, 1650, 2450);
    h = THREE.MathUtils.lerp(h, getAlpineMountainHeightAt(worldX - ALPS_ORIGIN[0], worldZ - ALPS_ORIGIN[1]), w);
  }

  const dWall = Math.sqrt((worldX - WALL_ORIGIN[0]) ** 2 + (worldZ - WALL_ORIGIN[1]) ** 2);
  if (dWall < 2450) {
    const w = 1 - THREE.MathUtils.smoothstep(dWall, 1650, 2450);
    h = THREE.MathUtils.lerp(h, getGreatWallHeightAt(worldX - WALL_ORIGIN[0], worldZ - WALL_ORIGIN[1]), w);
  }

  // The same continuous land-use field used by city and chunk generation shapes the city pad
  // and its dry suburban terrace. No separate destination-radius loop can disagree with biome sampling.
  // Big cities sit on plains; hills only build up again beyond the suburbs.
  if (h > 2.45) h = 2.45 + (h - 2.45) * (1 - urbanRegion.suburbDensity * 0.88);
  h = THREE.MathUtils.lerp(h, 0, pad);
  const shelfBlend = urbanRegion.suburbDensity * (1 - pad);
  if (shelfBlend > 0.001) {
    const dryShelfH = Math.max(h, 2.45);
    h = THREE.MathUtils.lerp(h, dryShelfH, shelfBlend);
  }
  if (urbanRegion.nearestDestinationId && urbanRegion.distance > 1100) {
    h = THREE.MathUtils.lerp(h, -7, riverDepth(urbanRegion.nearestDestinationId, worldX, worldZ));
  }

  return h;
}

// Continuous global multi-octave winding highway curve — bends, sweeps, & S-turns for miles on end!
// Smoothly passes through zero at major highway intersections (every 2*CHUNK_SIZE) so N-S & E-W corridors intersect cleanly!
function getGlobalCorridorOffset(worldAlong: number, corridorIdx: number): number {
  const phase = (worldAlong / (CHUNK_SIZE * 2)) * Math.PI;
  const junctionFade = Math.sin(phase); // Preserve exact shared junction coordinates across chunks.
  const broadSweep =
    Math.sin(worldAlong * 0.0024 + corridorIdx * 1.37) * 28.0 +
    Math.sin(worldAlong * 0.0068 - corridorIdx * 2.13) * 11.5;
  // Non-periodic, world-anchored meander breaks the visible repeating S-curve
  // pattern while retaining a smooth derivative and deterministic chunk joins.
  const regionalMeander =
    (valueNoise2D(worldAlong * 0.00105 + corridorIdx * 0.173, corridorIdx * 0.31 + 41.7) - 0.5) * 34;
  const localBend =
    (valueNoise2D(worldAlong * 0.0037 - corridorIdx * 0.29, corridorIdx * 0.67 - 13.2) - 0.5) * 9;
  return (broadSweep + regionalMeander + localBend) * junctionFade;
}

/**
 * Highway engineering. Every even corridor carries a smoothed longitudinal profile, and the
 * terrain itself is cut and filled to meet it, so everything that stands on the ground agrees
 * about where a road runs. Where the fill would be too deep the ground is left alone and the
 * road crosses on a bridge.
 */
const ROAD_STATION = 40;
const ROAD_SMOOTHING = [0.04, 0.08, 0.13, 0.16, 0.18, 0.16, 0.13, 0.08, 0.04];
const ROAD_SHELF = 17;
const ROAD_SLOPE = 40;
const ROAD_MAX_FILL = 7;
const roadStations = new Map<number, number>();
const roadProfiles = new Map<number, number>();

function roadKey(axis: 'x' | 'z', corridorIdx: number, station: number): number {
  return ((corridorIdx + 4096) * 262144 + station + 131072) * 2 + (axis === 'x' ? 1 : 0);
}

function roadStationHeight(axis: 'x' | 'z', corridorIdx: number, station: number): number {
  const key = roadKey(axis, corridorIdx, station);
  let height = roadStations.get(key);
  if (height === undefined) {
    if (roadStations.size > 40000) roadStations.clear();
    const along = station * ROAD_STATION;
    const across = corridorIdx * CHUNK_SIZE + getGlobalCorridorOffset(along, corridorIdx);
    // Water does not drag the road down with it; that is what bridges are for.
    height = Math.max(1.6, axis === 'z' ? sampleNaturalGroundHeight(across, along) : sampleNaturalGroundHeight(along, across));
    roadStations.set(key, height);
  }
  return height;
}

function roadProfileStation(axis: 'x' | 'z', corridorIdx: number, station: number): number {
  const key = roadKey(axis, corridorIdx, station);
  let height = roadProfiles.get(key);
  if (height === undefined) {
    if (roadProfiles.size > 40000) roadProfiles.clear();
    height = 0;
    for (let i = 0; i < 9; i++) height += ROAD_SMOOTHING[i] * roadStationHeight(axis, corridorIdx, station + i - 4);
    roadProfiles.set(key, height);
  }
  return height;
}

/** Smooth (C2) height of a highway's centreline. */
function sampleRoadProfile(axis: 'x' | 'z', corridorIdx: number, along: number): number {
  const at = along / ROAD_STATION;
  const i = Math.floor(at);
  const t = at - i;
  const t2 = t * t, t3 = t2 * t;
  return (
    (1 - 3 * t + 3 * t2 - t3) * roadProfileStation(axis, corridorIdx, i - 1) +
    (4 - 6 * t2 + 3 * t3) * roadProfileStation(axis, corridorIdx, i) +
    (1 + 3 * t + 3 * t2 - 3 * t3) * roadProfileStation(axis, corridorIdx, i + 1) +
    t3 * roadProfileStation(axis, corridorIdx, i + 2)
  ) / 6;
}

/** Highways leave authored landscapes and city cores alone. */
function roadAuthority(worldX: number, worldZ: number): number {
  let authority = 1 - cityPad(sampleUrbanRegion(worldX, worldZ, roadRegionScratch, false).distance);
  for (const origin of [CANYON_ORIGIN, GIZA_ORIGIN, ALPS_ORIGIN, WALL_ORIGIN]) {
    const distance = Math.hypot(worldX - origin[0], worldZ - origin[1]);
    if (distance < 2450) authority *= THREE.MathUtils.smoothstep(distance, 1900, 2450);
  }
  return authority;
}
const roadRegionScratch = createUrbanRegionSample();

/** Blended height of the highways near a point and how strongly they own it. */
function sampleRoadGrade(worldX: number, worldZ: number, out: { height: number; weight: number }): void {
  out.weight = 0;
  let total = 0, height = 0, strongest = 0;
  for (let pass = 0; pass < 2; pass++) {
    const axis = pass === 0 ? 'z' : 'x';
    const across = pass === 0 ? worldX : worldZ;
    const along = pass === 0 ? worldZ : worldX;
    const corridorIdx = Math.round(across / (CHUNK_SIZE * 2)) * 2;
    const rough = Math.abs(across - corridorIdx * CHUNK_SIZE);
    if (rough > 62 + ROAD_SHELF + ROAD_SLOPE) continue;
    const distance = Math.abs(across - corridorIdx * CHUNK_SIZE - getGlobalCorridorOffset(along, corridorIdx));
    if (distance >= ROAD_SHELF + ROAD_SLOPE) continue;
    const weight = 1 - THREE.MathUtils.smoothstep(distance, ROAD_SHELF, ROAD_SHELF + ROAD_SLOPE);
    // Squared so that, at a junction, each road owns its own carriageway until they really meet.
    total += weight * weight;
    height += weight * weight * sampleRoadProfile(axis, corridorIdx, along);
    strongest = Math.max(strongest, weight);
  }
  if (total <= 0) return;
  out.height = height / total;
  out.weight = strongest;
}
const roadGradeScratch = { height: 0, weight: 0 };

/** Whether a point lies within `clearance` of a winding highway's centre line. */
export function isNearGlobalHighway(x: number, z: number, clearance = 16): boolean {
  const span = INFINITE_WORLD_CHUNK_SIZE;
  const alongZ = Math.round(x / (span * 2)) * 2;
  if (Math.abs(x - alongZ * span - getGlobalCorridorOffset(z, alongZ)) < clearance) return true;
  const alongX = Math.round(z / (span * 2)) * 2;
  return Math.abs(z - alongX * span - getGlobalCorridorOffset(x, alongX)) < clearance;
}

/** Above 0 in a stream bed, falling to -1 and below away from it. */
function streamStrength(x: number, z: number): number {
  const moisture = fbm2D(x * 0.00019 + 47.9, z * 0.00019 - 28.6, 2);
  if (moisture < 0.22) return -1;
  return Math.min((moisture - 0.26) / 0.04, (sampleDrainageField(x, z, moisture).network - 0.5) / 0.22);
}

/** Between the points a river is drawn from. */
const RIVER_STEP = INFINITE_WORLD_CHUNK_SIZE / 40;

/** Standing water cannot lie on a hillside, nor below the tide line. */
function waterRests(x: number, z: number, height: number): number {
  const grade = Math.max(
    Math.abs(sampleInfiniteGroundHeight(x + RIVER_STEP, z) - height),
    Math.abs(sampleInfiniteGroundHeight(x, z + RIVER_STEP) - height)
  ) / RIVER_STEP;
  return Math.min((0.075 - grade) / 0.04, (height - 1.4) / 0.4);
}

/** Above 0 where a river outside the cities covers the ground. */
export function riverWetness(x: number, z: number): number {
  const stream = streamStrength(x, z);
  return stream <= -1 ? -1 : Math.min(stream, waterRests(x, z, sampleInfiniteGroundHeight(x, z)));
}

export function sampleInfiniteGroundHeight(worldX: number, worldZ: number): number {
  let height = sampleNaturalGroundHeight(worldX, worldZ);
  const grade = roadGradeScratch;
  sampleRoadGrade(worldX, worldZ, grade);
  if (grade.weight > 0) {
    const fill = grade.height - height;
    // Rivers and the sea keep their beds, and deep hollows are bridged rather than dammed.
    const buildable = THREE.MathUtils.smoothstep(height, -0.6, 0.9) * (1 - THREE.MathUtils.smoothstep(fill, ROAD_MAX_FILL * 0.6, ROAD_MAX_FILL));
    const weight = grade.weight * buildable;
    if (weight > 0) height += fill * weight * roadAuthority(worldX, worldZ);
  }
  return height + getTerrainDamageOffset(worldX, worldZ);
}

/** Surface height of a highway, bridges included. */
function sampleHighwayDeck(worldX: number, worldZ: number): number {
  const grade = roadGradeScratch;
  sampleRoadGrade(worldX, worldZ, grade);
  if (grade.weight <= 0) return sampleInfiniteGroundHeight(worldX, worldZ) + 0.32;
  const { height } = grade;
  const authority = roadAuthority(worldX, worldZ);
  return (authority >= 1 ? height : THREE.MathUtils.lerp(sampleNaturalGroundHeight(worldX, worldZ), height, authority)) + 0.32;
}

/** Half the width of a road where it passes a point: even corridors are highways, every other one a motorway. */
function roadHalfWidth(corridorIdx: number, x: number, z: number): number {
  const density = sampleUrbanRegion(x, z, roadRegionScratch, false).roadDensity;
  if (corridorIdx % 2 !== 0) return THREE.MathUtils.lerp(4.2, 5.5, density);
  return corridorIdx % 4 === 0 ? THREE.MathUtils.lerp(6.6, 8.2, density) : THREE.MathUtils.lerp(4.1, 5.8, density);
}

/** Where the two corridors through a chunk meet. */
const crossings = new Map<string, { x: number; z: number }>();
function corridorCrossing(cx: number, cz: number): { x: number; z: number } {
  const key = `${cx},${cz}`;
  let at = crossings.get(key);
  if (!at) {
    if (crossings.size > 4000) crossings.clear();
    at = { x: cx * CHUNK_SIZE, z: cz * CHUNK_SIZE };
    for (let i = 0; i < 12; i++) {
      at.x = cx * CHUNK_SIZE + getGlobalCorridorOffset(at.z, cx);
      at.z = cz * CHUNK_SIZE + getGlobalCorridorOffset(at.x, cz);
    }
    crossings.set(key, at);
  }
  return at;
}

const isBuiltUp = (cx: number, cz: number): boolean => {
  const biome = sampleInfiniteBiome(cx * CHUNK_SIZE, cz * CHUNK_SIZE);
  return biome === 'suburbs' || biome === 'megacity';
};

/**
 * Local streets run from one crossing to the next, or not at all, so none stops in a field or a river.
 * `low` is the chunk at the lower end.
 */
const streetLinks = new Map<string, boolean>();
function streetLinkExists(axis: 'x' | 'z', corridorIdx: number, low: number): boolean {
  if (corridorIdx % 2 === 0) return true;
  const key = `${axis}${corridorIdx},${low}`;
  let exists = streetLinks.get(key);
  if (exists === undefined) {
    if (streetLinks.size > 4000) streetLinks.clear();
    exists = axis === 'z' ? isBuiltUp(corridorIdx, low) && isBuiltUp(corridorIdx, low + 1) : isBuiltUp(low, corridorIdx) && isBuiltUp(low + 1, corridorIdx);
    for (let t = 0; exists && t <= 1; t += 1 / 16) {
      const along = (low + t) * CHUNK_SIZE, across = corridorIdx * CHUNK_SIZE + getGlobalCorridorOffset(along, corridorIdx);
      exists = (axis === 'z' ? sampleNaturalGroundHeight(across, along) : sampleNaturalGroundHeight(along, across)) > 0.4;
    }
    streetLinks.set(key, exists);
  }
  return exists;
}

/** Flats lower than this lie under the sea, which stands at -2. */
const DRY_ABOVE = -1.8;

/** Highways end at the open sea and at the foot of the canyon country, and nowhere else. */
function highwayExistsAt(worldX: number, worldZ: number, axis: 'x' | 'z'): boolean {
  if (!highwayLandAt(worldX, worldZ)) return false;
  if (sampleNaturalGroundHeight(worldX, worldZ) > DRY_ABOVE) return true;
  // A bridge is only worth building if it reaches dry land both ways.
  return [-1, 1].every((way) => {
    for (let ahead = 40; ahead <= 400; ahead += 40) {
      const x = axis === 'x' ? worldX + way * ahead : worldX, z = axis === 'z' ? worldZ + way * ahead : worldZ;
      if (!highwayLandAt(x, z)) return false;
      if (sampleNaturalGroundHeight(x, z) > DRY_ABOVE) return true;
    }
    return false;
  });
}

function highwayLandAt(worldX: number, worldZ: number): boolean {
  const biome = sampleInfiniteBiome(worldX, worldZ);
  if (biome === 'ocean' || biome === 'coral-atoll') return false;
  if (sampleNaturalGroundHeight(worldX, worldZ) < -6.5) return false;
  if (Math.hypot(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]) < CANYON_REACH.gone) return false;
  return true;
}

// Continuous per-vertex biome surface color with smooth 5-tap spatial alpha-blended splat transitions across biome boundaries (ZERO overlapping coplanar biome meshes!)
const _ruralCol = new THREE.Color('#86905a');
const _tmpColA = new THREE.Color();
const _tmpColB = new THREE.Color();
const _splatTapCol = new THREE.Color();
const evalBiomeBaseColor = (b: InfiniteBiomeKind, gx: number, gz: number, y: number, micro: number, target: THREE.Color) => {
  if (b === 'canyon' || b === 'badlands-mesa') {
    if (y < 26) target.set(b === 'badlands-mesa' ? '#7d5443' : '#8a6b54');
    else if (y < 78) target.set(b === 'badlands-mesa' ? '#a86e52' : '#a58a63');
    else if (y < 140) target.set(b === 'badlands-mesa' ? '#bd8a68' : '#ad7a58');
    else if (y < 188) target.set('#b98a63');
    else target.set('#a18762').lerp(_tmpColA.set('#6b7048'), micro * 0.7);
  } else if (b === 'volcanic') {
    if (y < 32) target.set('#3f4248');
    else if (y < 98) target.set('#303238');
    else if (y < 152) target.set('#543f36');
    else target.set('#803d26');
  } else if (b === 'mountains') {
    if (y < 24) target.set('#4c7d44');
    else if (y < 84) target.set('#6b7565');
    else if (y < 148) target.set('#868a90');
    else target.set('#edf2f7');
  } else if (b === 'alpine-meadow') {
    target.set('#36592a').lerp(_tmpColA.set('#557338'), micro * 0.65);
  } else if (b === 'cherry-blossom') {
    target.set('#558b46').lerp(_tmpColA.set('#78a65a'), micro * 0.58);
  } else if (b === 'redwood-forest') {
    target.set('#2c5230').lerp(_tmpColA.set('#4a5436'), micro * 0.62);
  } else if (b === 'mediterranean') {
    target.set('#8f9652').lerp(_tmpColA.set('#b8a468'), micro * 0.6);
  } else if (b === 'coral-atoll') {
    target.set('#e8d5a5').lerp(_tmpColA.set('#7ad6c8'), micro * 0.55);
  } else if (b === 'desert') {
    target.set('#e5c58e').lerp(_tmpColA.set('#cfa162'), micro * 0.65);
  } else if (b === 'rainforest') {
    target.set('#286430').lerp(_tmpColA.set('#3c7d36'), micro * 0.6);
  } else if (b === 'savanna') {
    target.set('#b8a454').lerp(_tmpColA.set('#8f8b42'), micro * 0.55);
  } else if (b === 'tundra') {
    target.set('#dce7f2').lerp(_tmpColA.set('#b8c7d8'), micro * 0.55);
  } else if (b === 'farmland') {
    const plotHash = hash2(Math.floor(gx / 86), Math.floor(gz / 86));
    const rowStripe = Math.sin((plotHash > 0.5 ? gx : gz) * 0.34) * 0.055;
    if (plotHash < 0.26) target.set('#4c7c34');
    else if (plotHash < 0.52) target.set('#668c3e');
    else if (plotHash < 0.74) target.set('#b89a48');
    else if (plotHash < 0.88) target.set('#6e553b');
    else target.set('#3d6b30');
    target.offsetHSL(0, 0, rowStripe);
  } else if (b === 'megacity') {
    // Paving belongs to the built-up core; beyond it the same district is verges and fields.
    const rural = THREE.MathUtils.smoothstep(findNearestWorldDestination(gx, gz).distance + (micro - 0.5) * 320, 820, 1260);
    target.set('#8d8c86').lerp(_tmpColA.set('#a3a097'), micro * 0.45);
    if (rural > 0) target.lerp(_tmpColA.set('#5d7c48').lerp(_ruralCol, micro), rural);
  } else if (b === 'suburbs') {
    target.set('#4b7b3e').lerp(_tmpColA.set('#648c4a'), micro * 0.55);
  } else if (b === 'forest') {
    target.set('#356832').lerp(_tmpColA.set('#4b7e3c'), micro * 0.65);
  } else if (b === 'wetlands' || b === 'mangrove') {
    target.set('#3b5d3f').lerp(_tmpColA.set('#4d6b47'), micro * 0.6);
  } else if (b === 'steppe') {
    target.set('#7a8c50').lerp(_tmpColA.set('#969c60'), micro * 0.55);
  } else if (b === 'salt-flat') {
    target.set('#d5d8dc').lerp(_tmpColA.set('#e6e8ec'), micro * 0.45);
  } else if (b === 'cloud-forest') {
    target.set('#2c5d3a').lerp(_tmpColA.set('#3d7448'), micro * 0.6);
  } else if (b === 'fjord') {
    target.set('#4f646e').lerp(_tmpColA.set('#627780'), micro * 0.55);
  } else if (b === 'ocean') {
    target.set('#4b6578').lerp(_tmpColA.set('#5e7a8e'), micro * 0.4);
  } else {
    target.set('#5c6f4b').lerp(_tmpColA.set('#717e58'), micro * 0.5);
  }
};

export const sampleSeamlessTerrainColor = (gx: number, gz: number, y: number, slope: number, out: THREE.Color) => {
  const bCenter = sampleInfiniteBiome(gx, gz);
  const micro = fbm2D(gx * 0.0085 + 13.7, gz * 0.0085 - 8.2);
  const fine = fbm2D(gx * 0.032 - 5.1, gz * 0.032 + 19.4);

  // 5-tap spatial splat blending across biome borders (78m blend kernel) so adjacent biomes dissolve smoothly into one another
  evalBiomeBaseColor(bCenter, gx, gz, y, micro, out);
  const splatR = 78.0;
  const bN = sampleInfiniteBiome(gx, gz - splatR);
  const bS = sampleInfiniteBiome(gx, gz + splatR);
  const bE = sampleInfiniteBiome(gx + splatR, gz);
  const bW = sampleInfiniteBiome(gx - splatR, gz);

  if (bN !== bCenter || bS !== bCenter || bE !== bCenter || bW !== bCenter) {
    let accR = out.r * 2.0;
    let accG = out.g * 2.0;
    let accB = out.b * 2.0;
    for (const nb of [bN, bS, bE, bW]) {
      evalBiomeBaseColor(nb, gx, gz, y, micro, _splatTapCol);
      accR += _splatTapCol.r;
      accG += _splatTapCol.g;
      accB += _splatTapCol.b;
    }
    out.setRGB(accR / 6.0, accG / 6.0, accB / 6.0);
  }

  // Geological surface strata: exposed rock on steep/high terrain, mineral bands in arid
  // badlands, and damp alluvial sediment around the generated drainage network.
  const rockField = 1 - Math.abs(valueNoise2D(gx * 0.00105 + 22.4, gz * 0.00105 - 41.8) * 2 - 1);
  const mineralField = valueNoise2D(gx * 0.0031 - 9.2, gz * 0.0031 + 17.6);
  const elevationExposure = THREE.MathUtils.smoothstep(y, 42, 138);
  const ridgeExposure = THREE.MathUtils.smoothstep(rockField, 0.54, 0.84);
  const dryRock = THREE.MathUtils.clamp(elevationExposure * 0.62 + ridgeExposure * 0.48, 0, 0.82);
  if (bCenter === 'mountains' || bCenter === 'alpine-meadow' || bCenter === 'fjord' || bCenter === 'badlands-mesa' || bCenter === 'canyon') {
    const rockTint = bCenter === 'canyon' || bCenter === 'badlands-mesa'
      ? _tmpColB.set('#98745a')
      : _tmpColB.set('#777b7b');
    out.lerp(rockTint, dryRock * (bCenter === 'canyon' || bCenter === 'badlands-mesa' ? 0.48 : bCenter === 'alpine-meadow' ? 0.16 : 0.58));
    out.offsetHSL((mineralField - 0.5) * 0.018, 0, (rockField - 0.5) * 0.12);
  }
  const alluvial = (1 - THREE.MathUtils.smoothstep(Math.abs(y - 1.4), 0.4, 5.5)) * THREE.MathUtils.smoothstep(micro, 0.38, 0.68);
  if (bCenter !== 'megacity' && bCenter !== 'suburbs' && bCenter !== 'farmland') {
    out.lerp(_tmpColB.set('#9a8969'), alluvial * 0.16);
  }

  // Exposed bedrock follows actual mesh slope, not just arbitrary height bands.
  // Satellite imagery shows bare rock on ridges and shaded slopes cutting through vegetation.
  const steepness = THREE.MathUtils.clamp(slope, 0, 1);
  const slopeExposure = THREE.MathUtils.smoothstep(steepness, 0.16, 0.62) *
    THREE.MathUtils.smoothstep(y, 8, 48);
  if (slopeExposure > 0.015) {
    const exposedRock = bCenter === 'canyon' || bCenter === 'badlands-mesa'
      ? _tmpColB.set('#8b624c')
      : bCenter === 'volcanic'
        ? _tmpColB.set('#39383a')
        : _tmpColB.set('#777a78');
    out.lerp(exposedRock, slopeExposure * (bCenter === 'mountains' || bCenter === 'fjord' ? 0.62 : 0.34));
  }

  // Moisture and drainage leave darker, richer soil along river corridors and in low basins.
  const localMoisture = fbm2D(gx * 0.00019 + 47.9, gz * 0.00019 - 28.6, 2);
  const drainage = sampleDrainageField(gx, gz, localMoisture);
  const wetBank = THREE.MathUtils.smoothstep(localMoisture, 0.42, 0.78) *
    THREE.MathUtils.smoothstep(drainage.network, 0.36, 0.82);
  if (bCenter === 'forest' || bCenter === 'rainforest' || bCenter === 'redwood-forest' ||
      bCenter === 'cloud-forest' || bCenter === 'wetlands' || bCenter === 'mangrove') {
    out.lerp(_tmpColB.set('#304d37'), wetBank * 0.16);
  } else if (bCenter === 'farmland' || bCenter === 'savanna' || bCenter === 'steppe') {
    out.lerp(_tmpColB.set('#66583b'), wetBank * 0.12);
  }

  // Wind-shaped mineral bands break up uniform desert colour without stamping a grid.
  if (bCenter === 'desert' || bCenter === 'salt-flat' || bCenter === 'badlands-mesa' || bCenter === 'steppe') {
    const windWarp = valueNoise2D(gx * 0.00042 + 18.3, gz * 0.00042 - 27.1);
    const duneBand = Math.sin((gx * 0.00125 + windWarp * 2.4) * 6.283 + gz * 0.00021);
    const mineral = valueNoise2D(gx * 0.0028 - 9.7, gz * 0.0028 + 31.4);
    out.lerp(_tmpColB.set(bCenter === 'salt-flat' ? '#c6bfae' : '#b58b58'),
      THREE.MathUtils.clamp((duneBand * 0.5 + 0.5) * 0.10 + (mineral - 0.5) * 0.12, 0, 0.18));
  }

  // True coastal beach sand ONLY right at ocean shoreline (y < 0.55m, NEVER over dry inland plains or farmland!)
  if (y < 0.55 && bCenter !== 'megacity' && bCenter !== 'tundra' && bCenter !== 'farmland' && bCenter !== 'suburbs') {
    const sandT = THREE.MathUtils.clamp((0.55 - y) / 1.45, 0, 1);
    out.lerp(_tmpColB.set('#d8c294'), sandT * 0.72);
  } else if (y < -0.5 && bCenter !== 'tundra') {
    const shoalT = THREE.MathUtils.clamp((-0.5 - y) / 1.2, 0, 1);
    out.lerp(_tmpColB.set('#c4b082'), shoalT * 0.8);
  }
  // Natural multi-scale aerial variation so NO flat solid-color patches exist anywhere!
  out.offsetHSL((fine - 0.5) * 0.025, (micro - 0.5) * 0.08, (fine - 0.5) * 0.14);
};

interface ChunkGrabbableItem {
  kind: GrabbableEntityKind;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  colorHex: string;
  accentHex: string;
  radius: number;
  mass: number;
  organic: boolean;
  subKind?: string;
  /** Walkers have none; the crowd simply leaves a taken one out. */
  primaryMesh?: THREE.InstancedMesh;
  secondaryMesh?: THREE.InstancedMesh;
  instanceIdx: number;
  hijacked: boolean;
  savedPrimary?: THREE.Matrix4;
  savedSecondary?: THREE.Matrix4;
}

interface Footprint { x: number; z: number; width: number; depth: number }
interface ParkedCar { x: number; y: number; z: number; rotY: number; color: string }

const INTERIOR_LABELS: Record<InteriorArchetype, string> = {
  shop: 'Corner Market',
  office: 'Tower Office',
  house: 'Townhouse',
  apartment: 'Residence Suites',
  cafe: 'Neighborhood Café',
  museum: 'Civic Gallery',
  temple: 'Sanctuary',
  library: 'Public Library',
  observatory: 'Sky Observatory',
  chalet: 'Alpine Chalet',
  barn: 'Timber Barn',
  penthouse: 'Sky Penthouse',
  pyramid: 'Tomb Chamber',
  mall: 'Grand Galleria Mall',
  cinema: 'IMAX Cinema Plex',
  airport: 'International Terminal',
  'airplane-cabin': 'Boeing 787 Cabin',
  'tech-store': 'Flagship Tech Store',
  supermarket: 'Fresh Supermarket',
  hospital: 'Medical Center',
  arcade: 'Neon Cyber Arcade',
  bank: 'Grand Reserve Bank',
  hotel: 'Skyline Grand Hotel',
  school: 'Civic Academy',
};

const NEUTRAL_FACADES = ['#b9bcc0', '#c8c1b4', '#8f9aa6', '#d6d0c4', '#a8a39a'].map((hex) => new THREE.Color(hex));

interface StreamedChunk {
  key: string;
  cx: number;
  cz: number;
  biome: InfiniteBiomeKind;
  detailScale: number;
  group: THREE.Group;
  disposableGeos: THREE.BufferGeometry[];
  architecture: CityArchitecture | null;
  batcher: StaticBatcher | null;
  portals: ProceduralChunkPortal[];
  grabbables: ChunkGrabbableItem[];
  walkers: Walker[];
}

/**
 * Minecraft-style Infinite Procedural World Chunk Streamer with 12 Biomes,
 * Imperfect Real-Life Architectural Archetypes, Organic Gnarled Trees, & Weathered Geology!
 */
export function createInfiniteWorld(
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle
): InfiniteWorldHandle {
  const group = new THREE.Group();
  group.name = 'InfiniteProceduralWorld';
  const refreshAround = (craters: TerrainCrater[]) => {
    for (const chunk of chunks.values()) {
      const touched = craters.some((c) =>
        Math.max(Math.abs(chunk.cx * CHUNK_SIZE - c.x), Math.abs(chunk.cz * CHUNK_SIZE - c.z)) <= c.radius * 1.2 + CHUNK_SIZE * 0.6
      );
      if (touched) refreshTerrainChunk(chunk);
    }
  };
  const damageTerrainAt = (worldX: number, worldZ: number, radius: number, depth: number) => {
    const ground = sampleInfiniteGroundHeight(worldX, worldZ);
    // Dry land stays dry: a pit must not open onto the sea plane underneath.
    const dig = Math.min(depth, ground - 0.4);
    if (dig > 0.3) refreshAround(createTerrainCrater(worldX, worldZ, radius, dig));
    for (const field of [grass, farGrass, stones]) field.invalidate();
    return ground;
  };
  const resetTerrainDamage = () => refreshAround(clearTerrainDamage());

  const organicTrees = createOrganicTreeGeometries();
  const worldDetails = createWorldDetailKit();

  const boulderGeo = perturbGeometryWatertight(new THREE.IcosahedronGeometry(3.2, 2), {
    amplitudeX: 0.72,
    amplitudeY: 0.55,
    amplitudeZ: 0.72,
    seed: 441,
  });
  const icebergGeo = perturbGeometryWatertight(new THREE.ConeGeometry(16, 22, 20, 6), {
    amplitudeX: 3.4,
    amplitudeY: 2.8,
    amplitudeZ: 3.4,
    seed: 551,
  });

  const makeUrban = (color: string, style: number, map?: THREE.Texture, facadeWindows = true) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: map ?? null,
      normalMap: style % 3 === 0 ? textures.concreteNormal : style % 3 === 1 ? textures.brickNormal : textures.stuccoWallNormal,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.91,
      metalness: 0.07,
    });
    return applyUrbanFidelityShader(mat, uniforms, {
      isPhotogrammetryTile: false,
      architecturalStyle: style,
      facadeWindows,
    });
  };

  const makeSurface = (
    mat: THREE.MeshStandardMaterial,
    opts?: Parameters<typeof applyWeatherSurfaceShader>[2]
  ) => applyWeatherSurfaceShader(mat, uniforms, opts);

  const paving = () => makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.slabs,
      normalMap: textures.slabsNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      color: '#a9a69f',
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    { puddleBias: 0.58 }
  );
  const sharedMats = {
    cityFacade: createCityFacadeMaterial(uniforms),
    seamlessTerrain: makeSurface(
      deepen(new THREE.MeshStandardMaterial({
        map: textures.grass,
        normalMap: textures.grassNormal,
        normalScale: new THREE.Vector2(0.7, 0.7),
        vertexColors: true,
        roughness: 0.91,
        metalness: 0,
      }), 0.07),
      { puddleBias: 0.34, ground: { rock: textures.mountainRock, rockRelief: textures.mountainRockNormal, soil: textures.dirt, soilRelief: textures.dirtNormal } }
    ),
    canyonTerrain: makeSurface(
      deepen(new THREE.MeshStandardMaterial({
        map: textures.planetRegolith,
        normalMap: textures.planetRegolithNormal,
        normalScale: new THREE.Vector2(0.7, 0.7),
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.0,
      }), 0.08),
      { puddleBias: 0.04, allowSnow: false, ground: { rock: textures.mountainRock, rockRelief: textures.mountainRockNormal } }
    ),
    oceanFloor: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.sand,
        normalMap: textures.sandNormal,
        normalScale: new THREE.Vector2(0.22, 0.22),
        color: '#2c4654',
        roughness: 0.94,
      }),
      { puddleBias: 0.1, allowSnow: false }
    ),
    riverWater: new THREE.MeshStandardMaterial({
      color: '#24505a',
      roughness: 0.32,
      metalness: 0.04,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    lavaGlow: new THREE.MeshStandardMaterial({
      color: '#ff5722',
      emissive: '#ff4500',
      emissiveIntensity: 2.8,
      roughness: 0.3,
    }),
    iceberg: new THREE.MeshPhysicalMaterial({
      map: textures.planetRegolith,
      color: '#d8eefc',
      roughness: 0.24,
      metalness: 0.08,
      clearcoat: 0.75,
    }),
    boulder: makeSurface(new THREE.MeshStandardMaterial({ map: textures.mountainRock, normalMap: textures.mountainRockNormal, normalScale: new THREE.Vector2(0.3, 0.3), color: '#7a756c', roughness: 0.94 }), { puddleBias: 0.28 }),
    urbanPad: makeUrban('#303742', 0.0, undefined, false),
    asphalt: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.asphalt,
        normalMap: textures.asphaltNormal,
        normalScale: new THREE.Vector2(0.2, 0.2),
        roughness: 0.88,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      { isRoad: true, puddleBias: 0.72 }
    ),
    intersectionCap: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.asphalt,
        normalMap: textures.asphaltNormal,
        normalScale: new THREE.Vector2(0.2, 0.2),
        color: '#343b45',
        roughness: 0.88,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      { isRoad: true, puddleBias: 0.72 }
    ),
    crosswalk: new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    sidewalk: paving(),
    // One material for single meshes and one for instanced ones: sharing it makes three.js look its shader up again at every switch.
    kerbSlab: paving(),
    towerShaft: makeUrban('#a6b2c0', 0.56),
    podium: makeUrban('#7e8792', 0.2, textures.concrete),
    brick: makeUrban('#b56e57', 0.14, textures.brick),
    stuccoBldg: makeUrban('#dfd8ce', 0.16, textures.stuccoWall),
    roofMetal: new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      normalMap: textures.corrugatedMetalNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: '#64748b',
      roughness: 0.42,
      metalness: 0.68,
    }),
    hay: new THREE.MeshStandardMaterial({ map: textures.hay, color: '#c9c4b4', roughness: 0.94 }),
    trunk: new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.42, 0.42), color: '#b5a999', roughness: 0.96 }),
    foliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#4c8e45', roughness: 0.94 }), uniforms),
    jungleFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#2b7d40', roughness: 0.94 }), uniforms),
    acaciaFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#829c46', roughness: 0.95 }), uniforms),
    pine: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#336d45', roughness: 0.88 }), uniforms),
    cherryBlossomFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#f9a8d4', roughness: 0.84 }), uniforms),
    redwoodFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#245836', roughness: 0.86 }), uniforms),
    cypressFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#5c7a3e', roughness: 0.86 }), uniforms),
    willowFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#5fa348', roughness: 0.85 }), uniforms),
    fernFoliage: applyFoliageShader(new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#3b823e', roughness: 0.86 }), uniforms),
    cactusFoliage: new THREE.MeshStandardMaterial({ color: '#7f9c63', roughness: 0.8 }),
    wildflowerMat: createWildflowerMaterial(),
    fungiMat: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }),
    beaconLight: new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };

  sharedTerrain.material = sharedMats.seamlessTerrain;

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  unitBox.translate(0, 0.5, 0);
  const hayCylGeo = new THREE.CylinderGeometry(1.4, 1.4, 2.1, 18, 2);
  hayCylGeo.rotateZ(Math.PI / 2);
  const lavaPoolGeo = new THREE.CylinderGeometry(10, 14, 1.4, 9);

  // Rustic mountain pathway gravel/asphalt + highway embankment materials (strong polygonOffset prevents ALL terrain Z-fighting!)
  const mountainRoadMat = makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.asphalt, normalMap: textures.asphaltNormal, normalScale: new THREE.Vector2(0.18, 0.18),
      color: '#f8ffff',
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    { isRoad: true, puddleBias: 0.45 }
  );
  const wildHighwayMat = makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.asphalt, normalMap: textures.asphaltNormal, normalScale: new THREE.Vector2(0.18, 0.18),
      color: '#99a8bd',
      roughness: 0.88,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    { isRoad: true, puddleBias: 0.65 }
  );
  const embankmentMat = makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.mountainRock, normalMap: textures.mountainRockNormal, normalScale: new THREE.Vector2(0.28, 0.28),
      color: '#dfd7c6',
      roughness: 0.94,
    }),
    { puddleBias: 0.25 }
  );
  const pierMat = makeSurface(new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.4, 0.4), color: '#c2bdb2', roughness: 0.9 }), { puddleBias: 0.2 });
  const guardrailMat = new THREE.MeshStandardMaterial({
    map: textures.metal,
    normalMap: textures.metalNormal,
    normalScale: new THREE.Vector2(0.2, 0.2),
    color: '#ffffff',
    roughness: 0.55,
    metalness: 0.52,
  });
  const railMat = guardrailMat.clone();
  railMat.side = THREE.DoubleSide;
  const beachSandMat = new THREE.MeshStandardMaterial({ map: textures.sand, normalMap: textures.sandNormal, normalScale: new THREE.Vector2(0.2, 0.2), color: '#ecd5a4', roughness: 0.92 });
  const beachUmbMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.72 });

  const sampleRoadDeckHeight = (wx: number, wz: number, isUrban = false): number =>
    isUrban ? sampleInfiniteGroundHeight(wx, wz) + 0.22 : sampleHighwayDeck(wx, wz);

  /**
   * Builds a continuous terrain-conforming road ribbon with graded side embankment skirts (or crisp urban curbs).
   * - Extends seamlessly across chunk edges for miles with organic bends, curves, and smooth grades!
   */
  const buildTerrainRoadRibbon = (
    cg: THREE.Group,
    disposableGeos: THREE.BufferGeometry[],
    axis: 'x' | 'z',
    wx0: number,
    wz0: number,
    corridorIdx: number,
    isMountainPath: boolean,
    startAlong = -CHUNK_SIZE * 0.5,
    endAlong = CHUNK_SIZE * 0.5,
    isUrban = false
  ) => {
    const segs = Math.max(4, Math.round((endAlong - startAlong) / 11.4));
    const deckPos: number[] = [];
    const deckNorm: number[] = [];
    const deckUv: number[] = [];
    const deckIdx: number[] = [];

    const skirtPos: number[] = [];
    const skirtNorm: number[] = [];
    const skirtUv: number[] = [];
    const skirtIdx: number[] = [];

    const postPositions: Array<{ x: number; y: number; z: number }> = [];
    const pierPositions: Array<{ x: number; yTop: number; z: number; ground: number; yaw: number; width: number }> = [];
    let validRunVerts = 0;
    const railPos: number[] = [];
    let railRun: number[] | null = null;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const alongLocal = THREE.MathUtils.lerp(startAlong, endAlong, t);
      const worldAlong = (axis === 'z' ? wz0 : wx0) + alongLocal;
      const lat = getGlobalCorridorOffset(worldAlong, corridorIdx);
      const cxWorld = axis === 'z' ? wx0 + lat : wx0 + alongLocal;
      const czWorld = axis === 'z' ? wz0 + alongLocal : wz0 + lat;

      const hCenterRaw = sampleInfiniteGroundHeight(cxWorld, czWorld);
      if (isUrban ? hCenterRaw < -1.25 : !highwayExistsAt(cxWorld, czWorld, axis)) {
        validRunVerts = 0;
        continue;
      }

      const halfW = roadHalfWidth(corridorIdx, cxWorld, czWorld);
      const skirtW = isUrban ? halfW + 0.72 : halfW + 2.4;
      const nextWorldAlong = worldAlong + 4.5;
      const latNext = getGlobalCorridorOffset(nextWorldAlong, corridorIdx);
      const nxW = axis === 'z' ? wx0 + latNext : nextWorldAlong;
      const nzW = axis === 'z' ? nextWorldAlong : wz0 + latNext;
      let tx = nxW - cxWorld;
      let tz = nzW - czWorld;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      const perpX = -tz;
      const perpZ = tx;

      const lx = cxWorld - perpX * halfW;
      const lz = czWorld - perpZ * halfW;
      const rx = cxWorld + perpX * halfW;
      const rz = czWorld + perpZ * halfW;

      const hDeckCenter = Math.max(sampleRoadDeckHeight(cxWorld, czWorld, isUrban), 1.4);
      const isBridgeSpan = hDeckCenter - hCenterRaw > 1.8;
      // Streets hug each kerb; a highway is graded, so both edges sit level.
      const hL = isUrban ? Math.max(hDeckCenter - 0.1, sampleInfiniteGroundHeight(lx, lz) + 0.2) : hDeckCenter;
      const hR = isUrban ? Math.max(hDeckCenter - 0.1, sampleInfiniteGroundHeight(rx, rz) + 0.2) : hDeckCenter;
      // Slight elevation bias between N-S and E-W decks prevents intersection Z-fighting
      const axisLift = axis === 'z' ? 0.03 : 0.0;
      const yL = hL + axisLift;
      const yR = hR + axisLift;

      const vBase = deckPos.length / 3;
      const vCoord = worldAlong / 24.0;
      deckPos.push(lx, yL, lz, rx, yR, rz);
      deckNorm.push(0, 1, 0, 0, 1, 0);
      deckUv.push(0, vCoord, 1, vCoord);

      // Left & right graded embankment skirts (crisp narrow curb on urban streets)
      const skirtDrop = isBridgeSpan ? 1.4 : isUrban ? 0.85 : 1.5;
      const skirtReach = isBridgeSpan ? 0.08 : skirtW - halfW;
      const slx = cxWorld - perpX * (halfW + skirtReach);
      const slz = czWorld - perpZ * (halfW + skirtReach);
      const srx = cxWorld + perpX * (halfW + skirtReach);
      const srz = czWorld + perpZ * (halfW + skirtReach);
      const sBase = skirtPos.length / 3;
      skirtPos.push(
        slx, yL - skirtDrop, slz,
        lx, yL - 0.02, lz,
        rx, yR - 0.02, rz,
        srx, yR - skirtDrop, srz
      );
      skirtNorm.push(-perpX, 0.5, -perpZ, 0, 1, 0, 0, 1, 0, perpX, 0.5, perpZ);
      skirtUv.push(0, vCoord, 0.25, vCoord, 0.75, vCoord, 1, vCoord);

      if (validRunVerts >= 1) {
        const prev = vBase - 2;
        deckIdx.push(prev, prev + 1, vBase, prev + 1, vBase + 1, vBase);
        const sp = sBase - 4;
        // Left embankment wall
        skirtIdx.push(sp, sp + 1, sBase, sp + 1, sBase + 1, sBase);
        // Right embankment wall
        skirtIdx.push(sp + 2, sp + 3, sBase + 2, sp + 3, sBase + 3, sBase + 2);
      }
      validRunVerts++;

      // Rails where leaving the road would hurt: bridges and steep drops.
      const exposed = !isUrban && (isBridgeSpan || (isMountainPath && Math.min(
        sampleInfiniteGroundHeight(cxWorld - perpX * 38, czWorld - perpZ * 38),
        sampleInfiniteGroundHeight(cxWorld + perpX * 38, czWorld + perpZ * 38)
      ) < hDeckCenter - 5));
      if (exposed) {
        const left = [lx - perpX * 0.3, yL, lz - perpZ * 0.3];
        const right = [rx + perpX * 0.3, yR, rz + perpZ * 0.3];
        if (railRun) {
          for (const [from, to] of [[railRun.slice(0, 3), left], [railRun.slice(3), right]]) {
            railPos.push(
              from[0], from[1] + 0.5, from[2], to[0], to[1] + 0.5, to[2], to[0], to[1] + 0.86, to[2],
              from[0], from[1] + 0.5, from[2], to[0], to[1] + 0.86, to[2], from[0], from[1] + 0.86, from[2]
            );
            for (const t of [0, 0.5]) {
              postPositions.push({
                x: THREE.MathUtils.lerp(from[0], to[0], t), y: THREE.MathUtils.lerp(from[1], to[1], t), z: THREE.MathUtils.lerp(from[2], to[2], t),
              });
            }
          }
        }
        railRun = [...left, ...right];
      } else railRun = null;
      if (isBridgeSpan && s % 3 === 0) {
        pierPositions.push({ x: cxWorld, yTop: (yL + yR) * 0.5, z: czWorld, ground: hCenterRaw, yaw: Math.atan2(tx, tz), width: halfW * 2 });
      }
    }

    if (railPos.length > 0) {
      const railGeo = new THREE.BufferGeometry();
      railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
      railGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((railPos.length / 3) * 2), 2));
      railGeo.computeVertexNormals();
      disposableGeos.push(railGeo);
      cg.add(new THREE.Mesh(railGeo, railMat));
    }

    if (deckIdx.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(deckNorm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
      geo.setIndex(deckIdx);
      geo.computeVertexNormals();
      disposableGeos.push(geo);
      const mesh = new THREE.Mesh(geo, isMountainPath ? mountainRoadMat : wildHighwayMat);
      mesh.receiveShadow = true;
      cg.add(mesh);

      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
      sGeo.setAttribute('normal', new THREE.Float32BufferAttribute(skirtNorm, 3));
      sGeo.setAttribute('uv', new THREE.Float32BufferAttribute(skirtUv, 2));
      sGeo.setIndex(skirtIdx);
      sGeo.computeVertexNormals();
      disposableGeos.push(sGeo);
      const sMesh = new THREE.Mesh(sGeo, embankmentMat);
      sMesh.receiveShadow = true;
      cg.add(sMesh);
    }

    if (postPositions.length > 0) {
      const posts = new THREE.InstancedMesh(unitBox, guardrailMat, postPositions.length);
      postPositions.forEach((pp, idx) => {
        dummy.position.set(pp.x, pp.y - 0.1, pp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.14, 0.95, 0.14);
        dummy.updateMatrix();
        posts.setMatrixAt(idx, dummy.matrix);
      });
      posts.instanceMatrix.needsUpdate = true;
      posts.computeBoundingSphere();
      cg.add(posts);
    }

    if (pierPositions.length > 0) {
      const parts = pierPositions.map((pp) => {
        // From the bed up to the underside of the deck.
        const height = pp.yTop - 1.3 - (pp.ground - 2), wide = pp.width * 0.55;
        const box = new THREE.BoxGeometry(wide, height, 1.5), uv = box.attributes.uv, at = box.attributes.position, facing = box.attributes.normal;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.abs(facing.getX(i)) > 0.5 ? at.getZ(i) : at.getX(i)) / 18, at.getY(i) / 18);
        return box.applyMatrix4(new THREE.Matrix4().makeRotationY(pp.yaw).setPosition(pp.x, pp.ground - 2 + height / 2, pp.z));
      });
      const pierGeo = mergeGeometries(parts)!;
      for (const part of parts) part.dispose();
      disposableGeos.push(pierGeo);
      const piers = new THREE.Mesh(pierGeo, pierMat);
      cg.add(piers);
    }
  };

  const KERB = 0.14;
  /** A point beside a road, `lateral` metres from its middle, with the way the road runs there. */
  const besideRoad = (axis: 'x' | 'z', corridorIdx: number, along: number, lateral: number) => {
    const middle = corridorIdx * CHUNK_SIZE + getGlobalCorridorOffset(along, corridorIdx);
    const slope = (getGlobalCorridorOffset(along + 3, corridorIdx) - getGlobalCorridorOffset(along - 3, corridorIdx)) / 6;
    const run = Math.hypot(1, slope), across = middle + lateral / run, forward = along - (lateral * slope) / run;
    return axis === 'z'
      ? { x: across, z: forward, yaw: Math.atan2(slope, 1), midX: middle, midZ: along }
      : { x: forward, z: across, yaw: Math.atan2(1, slope), midX: along, midZ: middle };
  };
  const pavementHeight = (axis: 'x' | 'z', corridorIdx: number, x: number, z: number, midX: number, midZ: number): number => {
    const deck = Math.max(sampleRoadDeckHeight(midX, midZ, corridorIdx % 2 !== 0), 1.4) + (axis === 'z' ? 0.03 : 0);
    return Math.max(deck + KERB - (corridorIdx % 2 !== 0 ? 0.05 : 0), sampleInfiniteGroundHeight(x, z) + 0.1);
  };

  /** Kerb and paving along both sides of a stretch of road, `width` metres deep. */
  const buildPavement = (
    cg: THREE.Group, disposableGeos: THREE.BufferGeometry[], axis: 'x' | 'z', corridorIdx: number, from: number, to: number, width: number
  ) => {
    if (to - from < 6) return;
    const pos: number[] = [], uv: number[] = [], index: number[] = [];
    const rows = Math.ceil((to - from) / 8);
    for (const side of [-1, 1]) {
      let joined = false;
      for (let r = 0; r <= rows; r++) {
        const along = THREE.MathUtils.lerp(from, to, r / rows);
        const mid = besideRoad(axis, corridorIdx, along, 0);
        const half = roadHalfWidth(corridorIdx, mid.x, mid.z);
        const inner = besideRoad(axis, corridorIdx, along, side * half), outer = besideRoad(axis, corridorIdx, along, side * (half + width));
        const yIn = pavementHeight(axis, corridorIdx, inner.x, inner.z, mid.x, mid.z), yOut = pavementHeight(axis, corridorIdx, outer.x, outer.z, mid.x, mid.z);
        // Nobody paves a bridge approach or a bank.
        if (sampleInfiniteGroundHeight(mid.x, mid.z) < 0.6 || yIn - sampleInfiniteGroundHeight(outer.x, outer.z) > 1.4 || yOut - yIn > 1.2) { joined = false; continue; }
        const v = along / 14.4;
        for (const [p, y, u] of [[inner, yIn - 0.4, 0], [inner, yIn, 0.03], [inner, yIn, 0.03], [outer, yOut, 0.03 + width / 14.4], [outer, yOut, 0], [outer, yOut - 1, 0.07]] as const) {
          pos.push(p.x, y, p.z);
          uv.push(u, v);
        }
        if (joined) {
          const b = pos.length / 3 - 6, a = b - 6;
          for (const k of [0, 2, 4]) {
            if ((side > 0) === (axis === 'z')) index.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
            else index.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
          }
        }
        joined = true;
      }
    }
    if (!index.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    disposableGeos.push(geometry);
    const mesh = new THREE.Mesh(geometry, sharedMats.sidewalk);
    mesh.name = 'Pavement';
    mesh.receiveShadow = true;
    cg.add(mesh);
  };

  const chunks = new Map<string, StreamedChunk>();

  // Refit only the loaded heightfields touched by a crater. This keeps the visible
  // terrain and all subsequent collision/placement queries on the same deformed surface.
  function refreshTerrainChunk(chunk: StreamedChunk): void {
    chunk.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.name !== 'TerrainHeightfield') return;
      const geometry = object.geometry;
      const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
      const colors = geometry.getAttribute('color') as THREE.BufferAttribute;
      const vertexCount = Number(object.userData.terrainVertexCount ?? positions.count);
      const skirtDepth = Number(object.userData.terrainSkirtDepth ?? 22);
      const color = new THREE.Color();
      for (let i = 0; i < vertexCount; i++) {
        const x = object.position.x + positions.getX(i);
        const z = object.position.z + positions.getZ(i);
        // The grid is too coarse for the shape of a pit, so it dips under the finer patch laid in there.
        const pit = getTerrainDamageOffset(x, z);
        positions.setY(i, sampleInfiniteGroundHeight(x, z) + Math.min(0, pit) * 0.9);
      }
      // Skirts are appended as top/bottom pairs after the terrain grid.
      for (let i = vertexCount; i + 1 < positions.count; i += 2) {
        const x = object.position.x + positions.getX(i);
        const z = object.position.z + positions.getZ(i);
        const y = sampleInfiniteGroundHeight(x, z);
        positions.setY(i, y);
        positions.setY(i + 1, y - skirtDepth);
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
      const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < vertexCount; i++) {
        const x = object.position.x + positions.getX(i);
        const z = object.position.z + positions.getZ(i);
        const y = positions.getY(i);
        const slope = 1 - THREE.MathUtils.clamp(normals.getY(i), 0, 1);
        sampleSeamlessTerrainColor(x, z, y, slope, color);
        colors.setXYZ(i, color.r, color.g, color.b);
      }
      colors.needsUpdate = true;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    });
  }

  const cityRoadConnectorGroup = new THREE.Group();
  cityRoadConnectorGroup.name = 'PrebuiltToProceduralRoadConnectors';
  group.add(cityRoadConnectorGroup);
  let roadConnectorHubKey = '';
  let fringe: CityArchitecture | null = null;
  const fringeGeometries: THREE.BufferGeometry[] = [];
  /** Ground taken by those roads and gardens, in 4 m squares: nothing grows there. */
  const fringeTaken = new Set<number>();
  const fringeCell = (x: number, z: number) => Math.floor(x / 4) * 65536 + Math.floor(z / 4);
  const takeGround = (x: number, z: number, radius: number) => {
    for (let ox = -radius; ox <= radius; ox += 4) for (let oz = -radius; oz <= radius; oz += 4) if (Math.hypot(ox, oz) <= radius + 1) fringeTaken.add(fringeCell(x + ox, z + oz));
  };

  const clearFringe = (): void => {
    fringe?.dispose();
    fringe = null;
    cityRoadConnectorGroup.traverse((object) => {
      if ((object as THREE.InstancedMesh).isInstancedMesh) (object as THREE.InstancedMesh).dispose();
    });
    cityRoadConnectorGroup.clear();
    fringeTaken.clear();
    for (const geometry of fringeGeometries.splice(0)) geometry.dispose();
  };

  /** Drive and garden path from a house front down to the pavement; now and then a car on the drive. */
  const layHouseFront = (
    slabs: THREE.Matrix4[], cars: ParkedCar[], rand: () => number,
    x: number, z: number, rotation: number, width: number, depth: number, length: number
  ): void => {
    const frontX = Math.sin(rotation), frontZ = Math.cos(rotation);
    for (const [offset, wide] of [[width / 2 - 1.7, 2.9], [-width / 6, 1.1]]) {
      const nearX = x + (frontX * depth) / 2 + frontZ * offset, nearZ = z + (frontZ * depth) / 2 - frontX * offset;
      const farX = nearX + frontX * length, farZ = nearZ + frontZ * length;
      const y0 = sampleInfiniteGroundHeight(nearX, nearZ) + 0.05, y1 = sampleInfiniteGroundHeight(farX, farZ) + 0.12;
      const midX = (nearX + farX) / 2, midZ = (nearZ + farZ) / 2, midY = (y0 + y1) / 2;
      dummy.position.set(midX, midY - 0.3, midZ);
      dummy.rotation.set(Math.atan2(y0 - y1, length), rotation, 0, 'YXZ');
      dummy.scale.set(wide, 0.36, length + 0.6);
      dummy.updateMatrix();
      slabs.push(dummy.matrix.clone());
      if (wide > 2 && rand() < 0.45) {
        cars.push({ x: midX, y: midY + 0.07, z: midZ, rotY: rotation + (rand() < 0.5 ? Math.PI : 0), color: wildPalette[Math.floor(rand() * wildPalette.length)] });
      }
    }
    dummy.rotation.order = 'XYZ';
  };
  const slabMesh = (slabs: THREE.Matrix4[]): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(unitBox, sharedMats.kerbSlab, slabs.length);
    slabs.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    return mesh;
  };

  /**
   * Every road the countryside brings up to a city's edge is led on to the nearest street end,
   * with houses along the way, so town and suburb are one place and no road stops in a field.
   */
  const rebuildCityRoadConnectors = (origin: [number, number] | null, roads: RoadLaneSpec[], buildings: readonly Footprint[]): void => {
    clearFringe();
    if (!origin || roads.length === 0) return;
    const owned = (cx: number, cz: number) => isCityTerrainChunkOwned(cx, cz, origin[0], origin[1], CHUNK_SIZE, HERO_CITY_CORE_RADIUS);

    const ends: Array<{ x: number; z: number; outX: number; outZ: number; used: number }> = [];
    for (const { axis, center, min, max } of roads) {
      for (const [at, out] of [[min, -1], [max, 1]]) {
        const x = axis === 'x' ? at : center, z = axis === 'x' ? center : at;
        if (Math.hypot(x, z) > 520) ends.push({ x: x + origin[0], z: z + origin[1], outX: axis === 'x' ? out : 0, outZ: axis === 'x' ? 0 : out, used: 0 });
      }
    }

    // Only the outermost streets: one with another beyond it would lead through somebody's house.
    const front = ends.filter((end) => !ends.some((other) => {
      const along = (other.x - end.x) * end.outX + (other.z - end.z) * end.outZ;
      return along > 12 && Math.abs((other.x - end.x) * end.outZ) + Math.abs((other.z - end.z) * end.outX) < 85;
    }));

    // Where a road meets the edge of the city's own ground: the point, and the way on into the city.
    const loose: Array<{ x: number; z: number; inX: number; inZ: number; half: number }> = [];
    const reach = Math.ceil(HERO_CITY_CORE_RADIUS / CHUNK_SIZE) + 1;
    const baseX = Math.round(origin[0] / CHUNK_SIZE), baseZ = Math.round(origin[1] / CHUNK_SIZE);
    for (let cx = baseX - reach; cx <= baseX + reach; cx++) {
      for (let cz = baseZ - reach; cz <= baseZ + reach; cz++) {
        if (!owned(cx, cz)) continue;
        for (const [axis, way] of [['x', -1], ['x', 1], ['z', -1], ['z', 1]] as const) {
          const nx = axis === 'x' ? cx + way : cx, nz = axis === 'z' ? cz + way : cz;
          if (owned(nx, nz)) continue;
          const corridor = axis === 'x' ? cz : cx, cell = axis === 'x' ? cx : cz;
          if (!streetLinkExists(axis, corridor, way > 0 ? cell : cell - 1)) continue;
          const at = besideRoad(axis, corridor, (cell + way / 2) * CHUNK_SIZE, 0);
          if (!highwayExistsAt(at.x, at.z, axis) || sampleInfiniteGroundHeight(at.x, at.z) < 0.4) continue;
          loose.push({ x: at.x, z: at.z, inX: -way * Math.sin(at.yaw), inZ: -way * Math.cos(at.yaw), half: roadHalfWidth(corridor, at.x, at.z) });
        }
      }
    }

    const rows: Array<Array<{ x: number; z: number; perpX: number; perpZ: number; half: number; y: number }>> = [];
    for (const from of loose) {
      const cost = (end: (typeof ends)[number]) => {
        const dx = from.x - end.x, dz = from.z - end.z, distance = Math.hypot(dx, dz) || 1;
        // Street ends facing this way first, and those nobody has taken yet.
        return distance * (1.6 - 0.6 * ((dx * end.outX + dz * end.outZ) / distance)) + end.used * 140;
      };
      const choices = front.map((end) => ({ end, cost: cost(end) })).filter((c) => c.cost < 1150).sort((a, b) => a.cost - b.cost).slice(0, 12);
      for (const { end } of choices) {
        const distance = Math.hypot(from.x - end.x, from.z - end.z), bend = distance * 0.4;
        const curve = new THREE.CubicBezierCurve3(
          new THREE.Vector3(end.x, 0, end.z), new THREE.Vector3(end.x + end.outX * bend, 0, end.z + end.outZ * bend),
          new THREE.Vector3(from.x + from.inX * bend, 0, from.z + from.inZ * bend), new THREE.Vector3(from.x, 0, from.z)
        );
        const count = Math.max(6, Math.ceil(distance / 12));
        const path = curve.getPoints(count).map((point, i) => {
          const tangent = curve.getTangent(i / count).setY(0).normalize(), perpX = -tangent.z, perpZ = tangent.x;
          const half = THREE.MathUtils.lerp(5, from.half, i / count);
          let y = -Infinity;
          for (const side of [-1.5, 0, 1.5]) y = Math.max(y, sampleInfiniteGroundHeight(point.x + perpX * half * side, point.z + perpZ * half * side));
          return { x: point.x, z: point.z, perpX, perpZ, half, y };
        });
        if (path.some((p) => sampleInfiniteGroundHeight(p.x, p.z) < 0 && Math.hypot(p.x - origin[0], p.z - origin[1]) > 1120)) continue;
        if (path.some((p) => buildings.some((b) => Math.abs(b.x + origin[0] - p.x) < b.width / 2 + p.half + 2 && Math.abs(b.z + origin[1] - p.z) < b.depth / 2 + p.half + 2))) continue;
        // Averaged along its length, but never buried.
        const raw = path.map((p) => p.y);
        path.forEach((p, i) => {
          let mean = 0, n = 0;
          for (let k = Math.max(0, i - 3); k <= Math.min(count, i + 3); k++, n++) mean += raw[k];
          p.y = Math.max(mean / n, raw[i]) + 0.22;
        });
        path[count].y = sampleRoadDeckHeight(from.x, from.z);
        end.used++;
        rows.push(path);
        for (let i = 0; i < path.length - 1; i++) for (const t of [0, 0.34, 0.67]) takeGround(THREE.MathUtils.lerp(path[i].x, path[i + 1].x, t), THREE.MathUtils.lerp(path[i].z, path[i + 1].z, t), 9);
        break;
      }
    }
    if (!rows.length) return;

    // The city planted its outer trees before these roads were known.
    for (const name of ['StreetTreeTrunks', 'StreetTreeCanopies']) {
      const planted = group.parent?.getObjectByName(name) as THREE.InstancedMesh | undefined;
      if (!planted?.isInstancedMesh) continue;
      const at = planted.instanceMatrix.array;
      for (let i = 0; i < planted.count * 16; i += 16) {
        const x = at[i + 12] + origin[0], z = at[i + 14] + origin[1];
        if (rows.some((path) => path.some((p) => Math.hypot(p.x - x, p.z - z) < p.half + 5))) at.fill(0, i, i + 11);
      }
      planted.instanceMatrix.needsUpdate = true;
    }

    // Cross-sections: [out from the middle as a share of the half width, metres beyond it, height, texture u].
    const strip = (section: Array<[number, number, number, number]>, material: THREE.Material, scaleV: number) => {
      const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
      rows.forEach((path) => {
        let v = 0;
        path.forEach((row, i) => {
          if (i) v += Math.hypot(row.x - path[i - 1].x, row.z - path[i - 1].z) * scaleV;
          for (const [share, beyond, up, u] of section) {
            const out = share * row.half + beyond;
            positions.push(row.x + row.perpX * out, row.y + up, row.z + row.perpZ * out);
            uvs.push(u, v);
          }
          if (i === 0) return;
          const c = positions.length / 3 - section.length, a = c - section.length;
          for (let k = 0; k + 1 < section.length; k += 2) indices.push(a + k, a + k + 1, c + k, a + k + 1, c + k + 1, c + k);
        });
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      fringeGeometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'CityToGlobalRoadConnector';
      mesh.receiveShadow = true;
      cityRoadConnectorGroup.add(mesh);
    };
    strip([[-1, 0, 0, 0], [1, 0, 0, 1]], wildHighwayMat, 1 / 24);
    const paved: Array<[number, number, number, number]> = [
      [1, 0, -0.4, 0], [1, 0, KERB, 0.03], [1, 0, KERB, 0.03], [1, 2.6, KERB, 0.21], [1, 2.6, KERB, 0], [1, 2.6, -1.4, 0.1],
    ];
    strip([...paved.map(([s, b, y, u]) => [-s, -b, y, u] as [number, number, number, number]).reverse(), ...paved], sharedMats.sidewalk, 1 / 14.4);

    // Houses along the new roads.
    let seed = Math.abs(Math.round(origin[0] * 7 + origin[1] * 13)) % 2147483646 + 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const specs: BuildingSpec[] = [], slabs: THREE.Matrix4[] = [], cars: ParkedCar[] = [], trees: THREE.Matrix4[] = [];
    const clear = (x: number, z: number, radius: number) =>
      Math.hypot(x - origin[0], z - origin[1]) > 1125 + radius &&
      !specs.some((s) => Math.hypot(s.x - x, s.z - z) < radius + Math.max(s.width, s.depth) * 0.62) &&
      !rows.some((path) => path.some((p) => Math.hypot(p.x - x, p.z - z) < radius + p.half + 4.5));
    const width0 = 11, depth0 = 9;
    for (const path of rows) {
      let since = 20;
      for (let i = 1; i < path.length - 1; i++) {
        since += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
        if (since < 22) continue;
        since = 0;
        const p = path[i];
        for (const side of [-1, 1]) {
          const width = width0 + rand() * 3, depth = depth0 + rand() * 2.5, setback = p.half + 11 + depth / 2;
          const x = p.x + p.perpX * side * setback, z = p.z + p.perpZ * side * setback;
          const rotation = Math.atan2(-p.perpX * side, -p.perpZ * side);
          if (rand() < 0.12 || !clear(x, z, 6)) continue;
          let low = Infinity, high = -Infinity;
          for (const [ox, oz] of [[0, 0], [7, 7], [-7, 7], [7, -7], [-7, -7]]) {
            const y = sampleInfiniteGroundHeight(x + ox, z + oz);
            low = Math.min(low, y);
            high = Math.max(high, y);
          }
          if (low < 0.4 || high - low > 3 || owned(Math.round(x / CHUNK_SIZE), Math.round(z / CHUNK_SIZE)) === false) continue;
          specs.push({
            x, y: high - 0.05, z, rotation, width, depth, height: 5.5 + rand() * 3.2, style: 'house', seed: Math.floor(rand() * 1e6),
            tint: tintForStyle('house', rand, NEUTRAL_FACADES), foundation: high - low + 0.6,
          });
          layHouseFront(slabs, cars, rand, x, z, rotation, width, depth, 8.2);
          takeGround(x, z, 7);
          const tx = x + p.perpX * side * (8 + rand() * 9) + p.perpZ * (rand() - 0.5) * 16, tz = z + p.perpZ * side * (8 + rand() * 9) - p.perpX * (rand() - 0.5) * 16;
          if (clear(tx, tz, 3)) {
            dummy.position.set(tx, sampleInfiniteGroundHeight(tx, tz) - 0.2, tz);
            dummy.rotation.set(0, rand() * 6.28, 0);
            dummy.scale.setScalar(0.7 + rand() * 0.5);
            dummy.updateMatrix();
            trees.push(dummy.matrix.clone());
          }
        }
      }
    }
    // Copses in the open ground that is left, out to where the streamed country takes over.
    for (let i = 0; i < 260; i++) {
      const angle = rand() * Math.PI * 2, radius = 1150 + rand() * 420;
      const x = origin[0] + Math.cos(angle) * radius, z = origin[1] + Math.sin(angle) * radius;
      if (!owned(Math.round(x / CHUNK_SIZE), Math.round(z / CHUNK_SIZE)) || !GRASS[sampleInfiniteBiome(x, z)]) continue;
      for (let k = Math.floor(rand() * 4); k >= 0; k--) {
        const tx = x + (rand() - 0.5) * 22, tz = z + (rand() - 0.5) * 22, y = sampleInfiniteGroundHeight(tx, tz);
        if (y < 0.8 || !clear(tx, tz, 4) || !owned(Math.round(tx / CHUNK_SIZE), Math.round(tz / CHUNK_SIZE))) continue;
        dummy.position.set(tx, y - 0.2, tz);
        dummy.rotation.set(0, rand() * 6.28, 0);
        dummy.scale.setScalar(0.65 + rand() * 0.75);
        dummy.updateMatrix();
        trees.push(dummy.matrix.clone());
      }
    }
    if (specs.length) {
      const ox = origin[0], oz = origin[1];
      for (const spec of specs) { spec.x -= ox; spec.z -= oz; }
      fringe = new CityArchitecture(specs, sharedMats.cityFacade, CHUNK_SIZE);
      fringe.group.position.set(ox, 0, oz);
      cityRoadConnectorGroup.add(fringe.group, slabMesh(slabs));
    }
    if (cars.length) cityRoadConnectorGroup.add(parkedCars(cars));
    if (trees.length) {
      for (const [geometry, material] of [[organicTrees.trunk, sharedMats.trunk], [organicTrees.broadCanopy, sharedMats.foliage]] as const) {
        const mesh = new THREE.InstancedMesh(geometry, material, trees.length);
        trees.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
        mesh.computeBoundingSphere();
        cityRoadConnectorGroup.add(mesh);
      }
    }
    manageInstancesIn(cityRoadConnectorGroup, { maxDistance: 620, lodDistance: 48 });
  };
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Distant horizon guide threads over global regions — completely hidden within 2,400m so they NEVER clutter landmarks!
  const beaconMatrix = new THREE.Matrix4();
  const regionBeacons = new THREE.InstancedMesh(new THREE.CylinderGeometry(4, 10, 620, 8, 1, true), sharedMats.beaconLight, DESTINATIONS.length);
  regionBeacons.name = 'GlobalRegionBeacons';
  regionBeacons.frustumCulled = false;
  group.add(regionBeacons);

  // ======================= WILD & MOUNTAIN AI TRAFFIC STREAMER (Zero-GC Instanced!) =======================
  interface WildCarAgent {
    axis: 'x' | 'z';
    corridorIdx: number; // even chunk index (cx or cz % 2 === 0)
    pos: number; // world coordinate along road axis
    dir: 1 | -1;
    speed: number;
    maxSpeed: number;
    length: number;
    width: number;
    height: number;
    isSUV: boolean;
    visible: boolean;
    hijacked?: boolean;
    paintHex: string;
    lastX: number;
    lastY: number;
    lastZ: number;
    lastYaw: number;
    /** Climb per metre travelled. */
    lastRise: number;
    simulationAccumulator: number;
    /** Rule of the road where this car is, so it never swaps sides in view. */
    country: string;
    shown: boolean;
  }

  const WILD_CAR_COUNT = 44;
  const wildCars: WildCarAgent[] = [];
  const wChassisGeo = buildCarBody();
  const wCabinGeo = buildCarCabin();
  const wLampGeo = buildDualLampGeo();
  const wWheelGeo = buildWheel(14);

  const wChassisMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.25, vertexColors: true });
  const wCabinMat = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0.3, vertexColors: true });
  const wHeadMat = new THREE.MeshStandardMaterial({ color: '#fffbeb', emissive: '#fef3c7', emissiveIntensity: 2.2 });
  const wTailMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 2.0 });
  const wWheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });

  const wChassisInst = new THREE.InstancedMesh(wChassisGeo, wChassisMat, WILD_CAR_COUNT);
  const wCabinInst = new THREE.InstancedMesh(wCabinGeo, wCabinMat, WILD_CAR_COUNT);
  const wHeadInst = new THREE.InstancedMesh(wLampGeo, wHeadMat, WILD_CAR_COUNT);
  const wTailInst = new THREE.InstancedMesh(wLampGeo, wTailMat, WILD_CAR_COUNT);
  const wWheelInst = new THREE.InstancedMesh(wWheelGeo, wWheelMat, WILD_CAR_COUNT * 4);
  [wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst].forEach((m) => {
    m.frustumCulled = false;
  });

  const wildPalette = ['#e4e6e8', '#27436b', '#8c1f22', '#2f4a3c', '#b9bcc0', '#2b3037', '#4f7396', '#8a8f96', '#15171b', '#c9b896'];
  for (let i = 0; i < WILD_CAR_COUNT; i++) {
    const isSUV = i % 3 === 0;
    const paintHex = wildPalette[i % wildPalette.length];
    col.set(paintHex);
    wildCars.push({
      axis: i % 2 === 0 ? 'z' : 'x',
      corridorIdx: 0,
      pos: (i - WILD_CAR_COUNT * 0.5) * 35,
      dir: i % 4 < 2 ? 1 : -1,
      speed: 14,
      maxSpeed: isSUV ? 15.5 + (i % 5) * 1.4 : 18.0 + (i % 6) * 1.6,
      length: isSUV ? 4.95 : 4.45,
      width: isSUV ? 2.05 : 1.9,
      height: isSUV ? 1.38 : 1.08,
      isSUV,
      visible: false,
      hijacked: false,
      paintHex,
      lastX: 0,
      lastY: 0,
      lastZ: 0,
      lastYaw: 0,
      lastRise: 0,
      simulationAccumulator: 0,
      country: '',
      shown: false,
    });
    wChassisInst.setColorAt(i, col);
    wCabinInst.setColorAt(i, col);
  }
  if (wChassisInst.instanceColor) wChassisInst.instanceColor.needsUpdate = true;
  const wildShadows = new GroundShadows(WILD_CAR_COUNT);
  const wildBeams = createHeadlightBeams(WILD_CAR_COUNT);
  group.add(wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst, wildShadows.mesh, wildBeams);
  for (const mesh of [wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst]) manageInstances(mesh, { maxDistance: 620, lodDistance: 48 });

  const distantTerrain = new DistantTerrain({
    chunkSize: CHUNK_SIZE,
    material: sharedMats.seamlessTerrain,
    sampleHeight: sampleInfiniteGroundHeight,
    sampleColor: sampleSeamlessTerrainColor,
  });
  group.add(distantTerrain.mesh);

  function buildHeightfieldMesh(
    wx0: number,
    wz0: number,
    segs: number,
    biome: InfiniteBiomeKind,
    detailScale = 1
  ): { mesh: THREE.Mesh; geo: THREE.BufferGeometry } {
    // Three geometry tiers: close terrain gets silhouette detail; medium/far
    // chunks trade triangles for normal-map detail. Edge skirts hide T-junctions
    // between adjacent tiers without forcing every streamed chunk to max density.
    const densityFactor = detailScale >= 0.9 ? 0.86 : detailScale >= 0.7 ? 0.64 : 0.43;
    const denseSegs = THREE.MathUtils.clamp(Math.round(segs * densityFactor), 14, biome === 'canyon' ? 56 : 36);
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, denseSegs, denseSegs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const gx = wx0 + pos.getX(i);
      const gz = wz0 + pos.getZ(i);
      const y = sampleInfiniteGroundHeight(gx, gz);
      pos.setY(i, y);
      // Continuous world-space UVs so texture never shows seams between chunks!
      uv.setXY(i, gx / 42.0, gz / 42.0);
    }

    // Fold each cell along whichever diagonal is flatter, so ridges and cliff edges run clean instead of as saw teeth.
    const fold = geo.index!.array, row = denseSegs + 1;
    for (let z = 0, k = 0; z < denseSegs; z++) {
      for (let x = 0; x < denseSegs; x++, k += 6) {
        const a = z * row + x, b = a + row, c = b + 1, d = a + 1;
        const quad = Math.abs(pos.getY(a) - pos.getY(c)) < Math.abs(pos.getY(b) - pos.getY(d)) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
        for (let i = 0; i < 6; i++) fold[k + i] = quad[i];
      }
    }

    // Derive slope from the generated heightfield itself. The same normals drive
    // lighting and the exposed-rock colour pass, keeping terrain materials coherent.
    geo.computeVertexNormals();
    const terrainNormals = geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const gx = wx0 + pos.getX(i);
      const gz = wz0 + pos.getZ(i);
      const y = pos.getY(i);
      const slope = 1 - THREE.MathUtils.clamp(terrainNormals.getY(i), 0, 1);
      sampleSeamlessTerrainColor(gx, gz, y, slope, col);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    // Add downward skirts around all four chunk edges using typed arrays (no Array.from, no second computeVertexNormals!)
    const srcPos = (geo.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const srcNorm = terrainNormals.array as Float32Array;
    const srcUv = (geo.attributes.uv as THREE.BufferAttribute).array as Float32Array;
    const srcIdx = geo.index ? (geo.index.array as Uint16Array | Uint32Array) : null;
    const baseVertCount = pos.count;
    const baseIdxCount = srcIdx ? srcIdx.length : 0;
    const edgeEpsilon = 0.01;
    const edges: Array<{ side: 'x' | 'z'; value: number; reverse: boolean }> = [
      { side: 'z', value: -CHUNK_SIZE * 0.5, reverse: false },
      { side: 'z', value: CHUNK_SIZE * 0.5, reverse: true },
      { side: 'x', value: -CHUNK_SIZE * 0.5, reverse: true },
      { side: 'x', value: CHUNK_SIZE * 0.5, reverse: false },
    ];
    const skirtDepth = biome === 'ocean' ? 36 : 22;
    const edgePointsList: Array<Array<{ index: number; along: number }>> = [];
    let extraVerts = 0;
    let extraIndices = 0;
    for (const edge of edges) {
      const points: Array<{ index: number; along: number }> = [];
      for (let i = 0; i < baseVertCount; i++) {
        const x = srcPos[i * 3];
        const z = srcPos[i * 3 + 2];
        const edgeCoord = edge.side === 'x' ? x : z;
        if (Math.abs(edgeCoord - edge.value) <= edgeEpsilon) {
          points.push({ index: i, along: edge.side === 'x' ? z : x });
        }
      }
      points.sort((a, b) => edge.reverse ? b.along - a.along : a.along - b.along);
      edgePointsList.push(points);
      extraVerts += points.length * 2;
      if (points.length > 1) extraIndices += (points.length - 1) * 6;
    }

    const totalVerts = baseVertCount + extraVerts;
    const newPos = new Float32Array(totalVerts * 3);
    const newNorm = new Float32Array(totalVerts * 3);
    const newCol = new Float32Array(totalVerts * 3);
    const newUv = new Float32Array(totalVerts * 2);
    newPos.set(srcPos, 0);
    newNorm.set(srcNorm, 0);
    newCol.set(colors, 0);
    newUv.set(srcUv, 0);

    const newIdx = totalVerts > 65535 ? new Uint32Array(baseIdxCount + extraIndices) : new Uint16Array(baseIdxCount + extraIndices);
    if (srcIdx) newIdx.set(srcIdx, 0);

    let vCursor = baseVertCount;
    let iCursor = baseIdxCount;
    for (const points of edgePointsList) {
      const startV = vCursor;
      for (let p = 0; p < points.length; p++) {
        const i = points[p].index;
        const p3 = i * 3;
        const p2 = i * 2;
        const t3 = vCursor * 3;
        const b3 = (vCursor + 1) * 3;
        const t2 = vCursor * 2;
        const b2 = (vCursor + 1) * 2;
        const x = srcPos[p3], y = srcPos[p3 + 1], z = srcPos[p3 + 2];
        const nx = srcNorm[p3], ny = srcNorm[p3 + 1], nz = srcNorm[p3 + 2];
        const cr = colors[p3], cgVal = colors[p3 + 1], cb = colors[p3 + 2];
        const shade = 0.72;
        newPos[t3] = x; newPos[t3 + 1] = y; newPos[t3 + 2] = z;
        newPos[b3] = x; newPos[b3 + 1] = y - skirtDepth; newPos[b3 + 2] = z;
        newNorm[t3] = nx; newNorm[t3 + 1] = ny; newNorm[t3 + 2] = nz;
        newNorm[b3] = nx; newNorm[b3 + 1] = ny; newNorm[b3 + 2] = nz;
        newCol[t3] = cr; newCol[t3 + 1] = cgVal; newCol[t3 + 2] = cb;
        newCol[b3] = cr * shade; newCol[b3 + 1] = cgVal * shade; newCol[b3 + 2] = cb * shade;
        newUv[t2] = srcUv[p2]; newUv[t2 + 1] = srcUv[p2 + 1];
        newUv[b2] = srcUv[p2]; newUv[b2 + 1] = srcUv[p2 + 1] + skirtDepth / 42;
        vCursor += 2;
      }
      for (let p = 0; p < points.length - 1; p++) {
        const a = startV + p * 2;
        const b = a + 2;
        const c = a + 1;
        const d = a + 3;
        newIdx[iCursor++] = a; newIdx[iCursor++] = b; newIdx[iCursor++] = c;
        newIdx[iCursor++] = b; newIdx[iCursor++] = d; newIdx[iCursor++] = c;
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(newCol, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
    geo.setIndex(new THREE.BufferAttribute(newIdx, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mat = biome === 'ocean'
      ? sharedMats.oceanFloor
      : biome === 'canyon'
        ? sharedMats.canyonTerrain
        : sharedMats.seamlessTerrain;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'TerrainHeightfield';
    mesh.userData.terrainVertexCount = pos.count;
    mesh.userData.terrainSkirtDepth = skirtDepth;
    mesh.userData.terrainBiome = biome;
    mesh.position.set(wx0, 0, wz0);
    mesh.receiveShadow = true;
    return { mesh, geo };
  }

  function buildRiverSurfaceMesh(
    wx0: number,
    wz0: number,
    biome: InfiniteBiomeKind
  ): { mesh: THREE.Mesh; geo: THREE.BufferGeometry } | null {
    if (biome === 'desert' || biome === 'salt-flat' || biome === 'ocean' || biome === 'coral-atoll') return null;

    // A coarse, world-anchored drainage overlay keeps water aligned across chunk borders.
    // Cell-centre classification avoids emitting thousands of tiny isolated water particles.
    // The surface sits above the bed mid-channel and dives under the banks, so the shoreline is
    // wherever it meets the ground: a smooth curve, not the edge of a cell.
    const divisions = 40;
    const step = RIVER_STEP;
    const side = divisions + 1;
    const depth = new Float32Array(side * side).fill(-1);
    const bed = new Float32Array(side * side).fill(NaN);
    const at = (i: number) => wx0 - CHUNK_SIZE * 0.5 + (i % side) * step;
    const down = (i: number) => wz0 - CHUNK_SIZE * 0.5 + Math.floor(i / side) * step;
    const hub = findNearestWorldDestination(wx0, wz0).dest.worldOrigin;
    let wet = 0;
    for (let i = 0; i < side * side; i++) {
      const worldX = at(i), worldZ = down(i);
      const hubDistance = Math.hypot(worldX - hub[0], worldZ - hub[1]);
      // Named places have their own water; in the Grand Canyon that is the river along its floor.
      const colorado = hub === CANYON_ORIGIN && hubDistance < CANYON_REACH.gone - 100;
      let f = colorado
        ? (34 - distanceToColorado(worldX - hub[0], worldZ - hub[1])) / 20
        : Math.min(streamStrength(worldX, worldZ), (hubDistance - 720) / 80);
      // Roads cross on dry ground; the stream passes underneath.
      if (f <= -1 || (!colorado && isNearGlobalHighway(worldX, worldZ, 22))) continue;
      const height = sampleInfiniteGroundHeight(worldX, worldZ);
      // The canyon floor is level, so its river is too and meets the banks in a clean line.
      bed[i] = colorado && hubDistance < CANYON_REACH.full ? COLORADO_BED : height;
      if (!colorado) f = Math.min(f, waterRests(worldX, worldZ, height));
      depth[i] = THREE.MathUtils.clamp(f, -1, 1);
      if (f > 0.25) wet++;
    }
    if (wet < 8) return null;

    const positions = new Float32Array(side * side * 3);
    const uvs = new Float32Array(side * side * 2);
    const indices: number[] = [];
    for (let i = 0; i < side * side; i++) {
      positions[i * 3] = at(i) - wx0;
      positions[i * 3 + 2] = down(i) - wz0;
      uvs[i * 2] = positions[i * 3] / 18;
      uvs[i * 2 + 1] = positions[i * 3 + 2] / 18;
    }
    for (let z = 0; z < divisions; z++) {
      for (let x = 0; x < divisions; x++) {
        const a = z * side + x, b = a + 1, c = a + side, d = c + 1;
        if (Math.max(depth[a], depth[b], depth[c], depth[d]) <= 0) continue;
        for (const v of [a, b, c, d]) {
          if (Number.isNaN(bed[v])) bed[v] = sampleInfiniteGroundHeight(at(v), down(v));
          positions[v * 3 + 1] = bed[v] + depth[v] * 0.6;
        }
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, sharedMats.riverWater);
    mesh.position.set(wx0, 0, wz0);
    mesh.renderOrder = 2;
    mesh.frustumCulled = true;
    return { mesh, geo };
  }

  // Nothing is planted or built on a highway or in a stream.
  const isOffLimits = (x: number, z: number, clearance = 16): boolean => isNearGlobalHighway(x, z, clearance) || streamStrength(x, z) > -0.35;

  // Helper: check both global highways AND local chunk roads (for suburbs/megacity chunks where odd chunks also carry streets)
  const isNearAnyRoadInChunk = (
    x: number,
    z: number,
    cx: number,
    cz: number,
    hasOddChunkRoads: boolean,
    clearance = 18
  ): boolean => {
    if (isOffLimits(x, z, clearance)) return true;
    if (hasOddChunkRoads) {
      const localRoadX = cx * CHUNK_SIZE + getGlobalCorridorOffset(z, cx);
      const localRoadZ = cz * CHUNK_SIZE + getGlobalCorridorOffset(x, cz);
      if (Math.abs(x - localRoadX) < clearance || Math.abs(z - localRoadZ) < clearance) return true;
    }
    return false;
  };

  // Woodland understorey: leaf-card thickets between the trunks.
  const thicketGeo = createBroadCrown([
    [0, 0.75, 0, 1.25, 0.85, 1.15],
    [1.05, 0.55, 0.4, 0.85, 0.62, 0.8],
    [-0.9, 0.6, -0.5, 0.95, 0.66, 0.9],
  ], 0.55, 917, 18);


  // Shared Quest 3–optimized NYC-level urban detail & wilderness vernacular assets (zero per-chunk geo bloat)
  const parkBenchGeo = createParkBenchGeo();
  const hydrantGeo = createFireHydrantGeo();
  const lampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.4, 12);
  lampPoleGeo.translate(0, 3.2, 0);
  const lampBulbGeo = new THREE.SphereGeometry(0.32, 12, 8);
  lampBulbGeo.scale(1.4, 0.55, 0.85);
  lampBulbGeo.translate(0.42, 6.25, 0);
  // A whole car in metres, standing on its tyres, so a parked one is a single instance.
  const parkedCarGeo = (() => {
    const shade = (geometry: THREE.BufferGeometry, tint: string) => {
      const c = new THREE.Color(tint), colors = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
      return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    };
    const style = cabinStyle('sedan', 0), W = 1.86, H = 1.1, L = 4.45;
    const parts = [
      wChassisGeo.clone().scale(W, H, L).translate(0, 0.17, 0),
      wCabinGeo.clone().scale(W * 0.88, H * style.height, L * style.length).translate(0, 0.17 + H * 0.72, L * style.shift),
      shade(wLampGeo.clone().scale(W, 1, 1).translate(0, 0.68, L / 2 + 0.03), '#d9dde0'),
      shade(wLampGeo.clone().scale(W, 1, 1).translate(0, 0.72, -L / 2 - 0.03), '#6d1512'),
    ];
    for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(wWheelGeo.clone().translate(x * W * 0.41, 0.36, z * L * 0.31));
    const plain = parts.map((part) => {
      const flat = part.index ? part.toNonIndexed() : part;
      for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'color'].includes(name)) flat.deleteAttribute(name);
      return flat;
    });
    const merged = mergeGeometries(plain)!;
    for (const geometry of [...parts, ...plain]) geometry.dispose();
    return merged;
  })();
  const parkedCars = (cars: ParkedCar[]): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(parkedCarGeo, wChassisMat, cars.length);
    cars.forEach((car, i) => {
      dummy.position.set(car.x, car.y, car.z);
      dummy.rotation.set(0, car.rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, col.set(car.color));
    });
    mesh.computeBoundingSphere();
    return mesh;
  };
  const crowd = new OutskirtsCrowd((walker) => {
    const at = besideRoad(walker.axis, walker.corridor, walker.along, walker.lateral);
    walker.x = at.x;
    walker.z = at.z;
    walker.y = pavementHeight(walker.axis, walker.corridor, at.x, at.z, at.midX, at.midZ);
    walker.yaw = at.yaw + (walker.dir < 0 ? Math.PI : 0);
  });
  group.add(crowd.group);

  const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.68 });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  const hydrantMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.48, metalness: 0.22 });
  const benchMat = new THREE.MeshStandardMaterial({ map: textures.planks, normalMap: textures.planksNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#8d6442', roughness: 0.86 });

  /** Yields between sections so streaming can be spread over several frames. */
  function* buildChunkSteps(cx: number, cz: number, detailScale: number): Generator<void, StreamedChunk> {
    let architecture: CityArchitecture | null = null;
    let batcher: StaticBatcher | null = null;
    const key = `${cx},${cz}`;
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;
    // Heightfield geometry is centered at (cx * CHUNK_SIZE, cz * CHUNK_SIZE).
    // Sample land use at that exact origin so the region field matches the rendered mesh.
    const chunkCenterX = wx0;
    const chunkCenterZ = wz0;
    const chunkRegion = sampleUrbanRegion(chunkCenterX, chunkCenterZ);
    const biome = sampleInfiniteBiome(chunkCenterX, chunkCenterZ);
    // City morphology follows the same continuous region field whether or not its
    // landmark template is currently mounted in the scene.
    const hubTransitionWeight = chunkRegion.highRiseDensity;
    const rand = chunkRand(cx, cz, 19);
    const rural: BuildingSpec[] = [];
    /** Puts up a country building on its slope and returns the spot in front of its door. */
    const settle = ({ x, z, top, bottom, ...plan }: Omit<BuildingSpec, 'y' | 'seed' | 'foundation'> & { top: number; bottom: number }): THREE.Vector3 => {
      const spec: BuildingSpec = { ...plan, tint: plan.tint.clone(), x: x - wx0 + CHUNK_SIZE / 2, y: top, z: z - wz0 + CHUNK_SIZE / 2, seed: Math.floor(rand() * 1e6), foundation: top - bottom + 0.6 };
      rural.push(spec);
      const door = streetEntrance(spec) ?? { x: spec.x + Math.sin(spec.rotation) * spec.depth * 0.5, z: spec.z + Math.cos(spec.rotation) * spec.depth * 0.5 };
      return new THREE.Vector3(door.x + Math.sin(spec.rotation) * 1.3 + wx0 - CHUNK_SIZE / 2, top + 1.7, door.z + Math.cos(spec.rotation) * 1.3 + wz0 - CHUNK_SIZE / 2);
    };
    const cg = new THREE.Group();
    const disposableGeos: THREE.BufferGeometry[] = [];
    const portals: ProceduralChunkPortal[] = [];
    const grabbables: ChunkGrabbableItem[] = [];
    const walkers: Walker[] = [];
    const chunkSeedBase = Math.abs((cx * 73856093) ^ (cz * 19349663)) % 100000;

    if (
      biome === 'canyon' ||
      biome === 'badlands-mesa' ||
      biome === 'desert' ||
      biome === 'mountains' ||
      biome === 'alpine-meadow' ||
      biome === 'forest' ||
      biome === 'cherry-blossom' ||
      biome === 'redwood-forest' ||
      biome === 'mediterranean' ||
      biome === 'rainforest' ||
      biome === 'savanna' ||
      biome === 'tundra' ||
      biome === 'volcanic' ||
      biome === 'wetlands' || biome === 'mangrove' || biome === 'steppe' || biome === 'salt-flat' || biome === 'cloud-forest' || biome === 'fjord'
    ) {
      const segs =
        biome === 'canyon' ? 64 : biome === 'badlands-mesa' || biome === 'mountains' || biome === 'volcanic' ? 42 : 34;
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, segs, biome, detailScale);
      disposableGeos.push(geo);
      cg.add(mesh);
      const riverSurface = buildRiverSurfaceMesh(wx0, wz0, biome);
      if (riverSurface) {
        disposableGeos.push(riverSurface.geo);
        cg.add(riverSurface.mesh);
      }
      worldDetails.addGroundDetails(cg, { x: wx0, z: wz0, seed: chunkSeedBase + 1409, biome, size: CHUNK_SIZE, vegetationDensity: chunkRegion.vegetationDensity, sampleHeight: sampleInfiniteGroundHeight, isClear: (x, z) => !isOffLimits(x, z, 12) });

      // LARGE DENSE TREE & JUNGLE CLUSTERS across all forested & highland biomes (90fps InstancedMesh!)
      if (
        biome === 'forest' ||
        biome === 'cherry-blossom' ||
        biome === 'redwood-forest' ||
        biome === 'mediterranean' ||
        biome === 'alpine-meadow' ||
        biome === 'rainforest' ||
        biome === 'savanna' ||
        biome === 'mountains' ||
        biome === 'tundra' ||
        biome === 'canyon' ||
        biome === 'badlands-mesa' || biome === 'wetlands' || biome === 'mangrove' || biome === 'cloud-forest' || biome === 'fjord' || biome === 'steppe'
      ) {
        const baseTreeTarget =
          biome === 'rainforest'
            ? 210
            : biome === 'cloud-forest'
              ? 190
              : biome === 'mangrove' || biome === 'wetlands'
                ? 118
                : biome === 'fjord'
                  ? 82
                  : biome === 'redwood-forest'
              ? 165
              : biome === 'forest' || biome === 'cherry-blossom'
                ? 145
                : biome === 'mountains' || biome === 'mediterranean'
                  ? 88
                  : biome === 'alpine-meadow' || biome === 'savanna'
                    ? 56
                    : biome === 'tundra'
                      ? 34
                      : 26;
        // Distant chunks keep their silhouettes but use fewer instances. When the
        // player approaches, the streamer rebuilds them at full detail on the next
        // chunk-window shift rather than paying close-range costs across the horizon.
        const vegetationScale = chunkRegion.nearestDestinationId
          ? Math.max(0.35, chunkRegion.vegetationDensity)
          : 1;
        const treeTarget = Math.max(12, Math.round(baseTreeTarget * detailScale * vegetationScale));

        // Generate 4–7 dense grove/jungle cluster centers inside the chunk so trees form realistic natural forests!
        const groveCount = biome === 'rainforest' || biome === 'redwood-forest' || biome === 'cloud-forest' || biome === 'mangrove' ? 7 : biome === 'forest' || biome === 'cherry-blossom' || biome === 'wetlands' ? 5 : 4;
        const groves: Array<{ x: number; z: number; r: number }> = [];
        for (let g = 0; g < groveCount; g++) {
          groves.push({
            x: wx0 + (rand() - 0.5) * (CHUNK_SIZE - 55),
            z: wz0 + (rand() - 0.5) * (CHUNK_SIZE - 55),
            r: biome === 'rainforest' || biome === 'redwood-forest' || biome === 'cloud-forest' || biome === 'mangrove' ? 42 + rand() * 44 : 28 + rand() * 36,
          });
        }

        const tPositions: Array<{ x: number; y: number; z: number; s: number; tall: number }> = [];
        for (let i = 0; i < treeTarget * 3 && tPositions.length < treeTarget; i++) {
          let tx: number;
          let tz: number;
          if (i < treeTarget * 2.2) {
            const gr = groves[i % groveCount];
            const ang = rand() * Math.PI * 2;
            const dist = Math.sqrt(rand()) * gr.r;
            tx = gr.x + Math.cos(ang) * dist;
            tz = gr.z + Math.sin(ang) * dist;
          } else {
            tx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 16);
            tz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 16);
          }
          if (Math.abs(tx - wx0) > CHUNK_SIZE * 0.49 || Math.abs(tz - wz0) > CHUNK_SIZE * 0.49) continue;
          if (isOffLimits(tx, tz, 13.5)) continue;

          const ty = sampleInfiniteGroundHeight(tx, tz);
          if (ty < 0.8) continue;
          if ((biome === 'canyon' || biome === 'badlands-mesa') && ty < 178) continue;
          if (biome === 'mountains' && (ty < 4 || ty > 128)) continue;
          if (biome === 'tundra' && ty < 0.6) continue;

          const isEmergent = (biome === 'rainforest' || biome === 'redwood-forest' || biome === 'cloud-forest') && rand() < 0.32;
          const baseScale =
            biome === 'redwood-forest'
              ? isEmergent
                ? 2.25 + rand() * 1.15
                : 1.45 + rand() * 0.85
              : biome === 'rainforest' || biome === 'cloud-forest'
                ? isEmergent
                  ? 1.85 + rand() * 0.95
                  : 1.05 + rand() * 0.72
                : biome === 'forest' || biome === 'cherry-blossom'
                  ? 0.92 + rand() * 0.85
                  : 0.82 + rand() * 0.68;
          tPositions.push({
            x: tx,
            y: ty,
            z: tz,
            s: baseScale,
            tall:
              baseScale *
              (biome === 'redwood-forest'
                ? 1.75 + rand() * 0.55
                : biome === 'mediterranean'
                  ? 1.45 + rand() * 0.4
                  : isEmergent
                    ? 1.25 + rand() * 0.35
                    : 0.85 + rand() * 0.45),
          });
        }

        if (tPositions.length > 0) {
          const canopyGeo =
            biome === 'savanna'
              ? organicTrees.acaciaCanopy
              : biome === 'forest' || biome === 'rainforest' || biome === 'cherry-blossom' || biome === 'cloud-forest' || biome === 'wetlands' || biome === 'mangrove'
                ? organicTrees.broadCanopy
                : organicTrees.pineCanopy;
          const canopyMat =
            biome === 'cherry-blossom'
              ? sharedMats.cherryBlossomFoliage
              : biome === 'redwood-forest'
                ? sharedMats.redwoodFoliage
                : biome === 'mediterranean'
                  ? sharedMats.cypressFoliage
                  : biome === 'rainforest' || biome === 'mangrove'
                    ? sharedMats.jungleFoliage
                    : biome === 'savanna'
                      ? sharedMats.acaciaFoliage
                      : biome === 'forest' || biome === 'cloud-forest' || biome === 'wetlands'
                        ? sharedMats.foliage
                        : sharedMats.pine;

          const trunks = new THREE.InstancedMesh(canopyGeo === organicTrees.pineCanopy ? organicTrees.pineTrunk : organicTrees.trunk, sharedMats.trunk, tPositions.length);
          const leaves = new THREE.InstancedMesh(canopyGeo, canopyMat, tPositions.length);
          const treeColorHex =
            biome === 'cherry-blossom'
              ? '#f4a8c4'
              : biome === 'redwood-forest'
                ? '#264b30'
                : biome === 'savanna'
                  ? '#6f7f32'
                  : '#2f6b36';
          for (let i = 0; i < tPositions.length; i++) {
            const p = tPositions[i];
            const rotY = rand() * Math.PI * 2;
            dummy.position.set(p.x, p.y - 0.55, p.z);
            dummy.rotation.set((rand() - 0.5) * 0.12, rotY, (rand() - 0.5) * 0.12);
            dummy.scale.set(p.s, p.tall, p.s);
            dummy.updateMatrix();
            trunks.setMatrixAt(i, dummy.matrix);
            leaves.setMatrixAt(i, dummy.matrix);

            col.set('#ffffff').offsetHSL((rand() - 0.5) * 0.06, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.18);
            leaves.setColorAt(i, col);
            if (i % 2 === 0) {
              grabbables.push({
                kind: 'tree',
                label: biome === 'cherry-blossom' ? 'Cherry Tree' : biome === 'redwood-forest' ? 'Redwood' : 'Forest Tree',
                x: p.x,
                y: p.y + 4.6 * p.tall,
                z: p.z,
                yaw: rotY,
                scaleX: 7 * p.s,
                scaleY: 9.2 * p.tall,
                scaleZ: 7 * p.s,
                colorHex: treeColorHex,
                accentHex: '#5c3d28',
                radius: 2.8 * p.s,
                mass: 3.4 * p.s,
                organic: false,
                primaryMesh: trunks,
                secondaryMesh: leaves,
                instanceIdx: i,
                hijacked: false,
              });
            }
          }
          trunks.instanceMatrix.needsUpdate = true;
          leaves.instanceMatrix.needsUpdate = true;
          if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
          trunks.computeBoundingSphere();
          leaves.computeBoundingSphere();
          cg.add(trunks, leaves);

          if (
            biome === 'rainforest' ||
            biome === 'redwood-forest' ||
            biome === 'cherry-blossom' ||
            biome === 'forest' || biome === 'cloud-forest' || biome === 'wetlands' || biome === 'mangrove'
          ) {
            const moundCount = biome === 'rainforest' || biome === 'mangrove' ? 90 : 56;
            const mounds = new THREE.InstancedMesh(thicketGeo, canopyMat, moundCount);
            let mPlaced = 0;
            for (let m = 0; m < moundCount; m++) {
              const gr = groves[m % groves.length];
              const mx = gr.x + (rand() - 0.5) * gr.r * 1.1;
              const mz = gr.z + (rand() - 0.5) * gr.r * 1.1;
              if (isOffLimits(mx, mz, 22)) continue;
              const my = sampleInfiniteGroundHeight(mx, mz);
              if (my < 1.0) continue;
              const ms = biome === 'rainforest' || biome === 'redwood-forest' ? 0.9 + rand() * 0.9 : 0.6 + rand() * 0.7;
              dummy.position.set(mx, my - 0.1, mz);
              dummy.rotation.set(0, rand() * Math.PI * 2, 0);
              dummy.scale.set(ms * 1.2, ms, ms * 1.1);
              dummy.updateMatrix();
              mounds.setMatrixAt(mPlaced, dummy.matrix);
              col.set('#eaf7e4').offsetHSL((rand() - 0.5) * 0.05, 0, (rand() - 0.5) * 0.16);
              mounds.setColorAt(mPlaced, col);
              mPlaced++;
            }
            mounds.count = mPlaced;
            mounds.instanceMatrix.needsUpdate = true;
            if (mounds.instanceColor) mounds.instanceColor.needsUpdate = true;
            mounds.computeBoundingSphere();
            cg.add(mounds);
          }
          // Understory Ferns, Shrubs, Wildflowers, Weeping Willows & Woodland Fungi Colonies
          const fernTarget =
            biome === 'rainforest' || biome === 'redwood-forest' || biome === 'cloud-forest' || biome === 'mangrove'
              ? 52
              : biome === 'forest' || biome === 'cherry-blossom' || biome === 'alpine-meadow'
                ? 36
                : 20;
          const ferns = new THREE.InstancedMesh(organicTrees.fernShrubCluster, sharedMats.fernFoliage, fernTarget);
          let fernPlaced = 0;
          for (let f = 0; f < fernTarget * 2 && fernPlaced < fernTarget; f++) {
            const fx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 22);
            const fz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 22);
            if (isOffLimits(fx, fz, 16)) continue;
            const fy = sampleInfiniteGroundHeight(fx, fz);
            if (fy < 0.9 || ((biome === 'canyon' || biome === 'badlands-mesa') && fy < 178)) continue;
            const fs = 0.75 + rand() * 0.95;
            dummy.position.set(fx, fy - 0.08, fz);
            dummy.rotation.set(0, rand() * Math.PI * 2, 0);
            dummy.scale.set(fs, fs * (0.8 + rand() * 0.4), fs);
            dummy.updateMatrix();
            ferns.setMatrixAt(fernPlaced, dummy.matrix);
            col.set('#4d9444').offsetHSL((rand() - 0.5) * 0.07, (rand() - 0.5) * 0.12, (rand() - 0.5) * 0.16);
            ferns.setColorAt(fernPlaced, col);
            fernPlaced++;
          }
          if (fernPlaced > 0) {
            ferns.count = fernPlaced;
            ferns.instanceMatrix.needsUpdate = true;
            if (ferns.instanceColor) ferns.instanceColor.needsUpdate = true;
            ferns.computeBoundingSphere();
            cg.add(ferns);
          }

          // Woodland Fungi & Mushroom Colonies (Fly-agaric red, golden chanterelle, forest porcini, violet mycena)
          if (
            biome === 'rainforest' ||
            biome === 'redwood-forest' ||
            biome === 'forest' ||
            biome === 'cloud-forest' || biome === 'wetlands' || biome === 'mangrove' ||
            biome === 'cherry-blossom' ||
            biome === 'alpine-meadow' ||
            biome === 'tundra'
          ) {
            const fungiTarget = biome === 'rainforest' || biome === 'redwood-forest' ? 34 : 24;
            const fungiInst = new THREE.InstancedMesh(organicTrees.fungiMushroomCluster, sharedMats.fungiMat, fungiTarget);
            const fungiPalette = ['#b8473a', '#c9a064', '#8a6547', '#d8cbb4', '#a87a5a', '#7d5f4b'];
            let fnPlaced = 0;
            for (let f = 0; f < fungiTarget * 2 && fnPlaced < fungiTarget; f++) {
              const gr = groves[f % groves.length];
              const fx = gr.x + (rand() - 0.5) * gr.r * 1.15;
              const fz = gr.z + (rand() - 0.5) * gr.r * 1.15;
              if (isOffLimits(fx, fz, 15)) continue;
              const fy = sampleInfiniteGroundHeight(fx, fz);
              if (fy < 0.8) continue;
              const fs = 0.22 + rand() * 0.3;
              dummy.position.set(fx, fy - 0.04, fz);
              dummy.rotation.set(0, rand() * Math.PI * 2, 0);
              dummy.scale.setScalar(fs);
              dummy.updateMatrix();
              fungiInst.setMatrixAt(fnPlaced, dummy.matrix);
              col.set(fungiPalette[f % fungiPalette.length]).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.12);
              fungiInst.setColorAt(fnPlaced, col);
              fnPlaced++;
            }
            if (fnPlaced > 0) {
              fungiInst.count = fnPlaced;
              fungiInst.instanceMatrix.needsUpdate = true;
              if (fungiInst.instanceColor) fungiInst.instanceColor.needsUpdate = true;
              fungiInst.computeBoundingSphere();
              cg.add(fungiInst);
            }
          }

          // Wildflower & Meadow Blossom Patches
          if (
            biome === 'alpine-meadow' || biome === 'steppe' || biome === 'wetlands' ||
            biome === 'cherry-blossom' ||
            biome === 'forest' ||
            biome === 'mediterranean' ||
            biome === 'savanna'
          ) {
            const flowerTarget = biome === 'alpine-meadow' || biome === 'cherry-blossom' ? 90 : 54;
            const flowers = new THREE.InstancedMesh(organicTrees.wildflowerPatch, sharedMats.wildflowerMat, flowerTarget);
            const bloomPalette = ['#f3efe4', '#e8c33a', '#8d6bc4', '#d9486a', '#5b83d6', '#f3efe4', '#e07a2f'];
            let flPlaced = 0;
            let driftX = 0, driftZ = 0, bloom = 0;
            for (let f = 0; f < flowerTarget * 2 && flPlaced < flowerTarget; f++) {
              // Flowers grow in drifts of one kind.
              if (f % 9 === 0) {
                driftX = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 40);
                driftZ = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 40);
                bloom = Math.floor(rand() * bloomPalette.length);
              }
              const fx = driftX + (rand() - 0.5) * 13;
              const fz = driftZ + (rand() - 0.5) * 13;
              if (isOffLimits(fx, fz, 15)) continue;
              const fy = sampleInfiniteGroundHeight(fx, fz);
              if (fy < 0.9) continue;
              const fs = 1.0 + rand() * 0.8;
              dummy.position.set(fx, fy - 0.04, fz);
              dummy.rotation.set(0, rand() * Math.PI * 2, 0);
              dummy.scale.setScalar(fs);
              dummy.updateMatrix();
              flowers.setMatrixAt(flPlaced, dummy.matrix);
              col.set(bloomPalette[bloom]).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1);
              flowers.setColorAt(flPlaced, col);
              flPlaced++;
            }
            if (flPlaced > 0) {
              flowers.count = flPlaced;
              flowers.instanceMatrix.needsUpdate = true;
              if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
              flowers.computeBoundingSphere();
              cg.add(flowers);
            }
          }
        }
      }

      // Desert Saguaro Cacti & Spiny Agave Succulents across Desert, Badlands & Savanna
      if (biome === 'desert' || biome === 'badlands-mesa' || biome === 'savanna') {
        const cactusTarget = biome === 'desert' ? 34 : 20;
        const cacti = new THREE.InstancedMesh(organicTrees.desertCactusAgave, sharedMats.cactusFoliage, cactusTarget);
        let cPlaced = 0;
        for (let i = 0; i < cactusTarget * 2 && cPlaced < cactusTarget; i++) {
          const cxPos = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 28);
          const czPos = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 28);
          if (isOffLimits(cxPos, czPos, 17)) continue;
          const cyPos = sampleInfiniteGroundHeight(cxPos, czPos);
          if (cyPos < 1.2) continue;
          const cs = 0.75 + rand() * 0.85;
          dummy.position.set(cxPos, cyPos - 0.15, czPos);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.setScalar(cs);
          dummy.updateMatrix();
          cacti.setMatrixAt(cPlaced, dummy.matrix);
          col.set('#448248').offsetHSL((rand() - 0.5) * 0.05, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.14);
          cacti.setColorAt(cPlaced, col);
          cPlaced++;
        }
        if (cPlaced > 0) {
          cacti.count = cPlaced;
          cacti.instanceMatrix.needsUpdate = true;
          if (cacti.instanceColor) cacti.instanceColor.needsUpdate = true;
          cacti.computeBoundingSphere();
          cg.add(cacti);
        }
      }

      // Weathered Natural Boulders scattered ONLY in wilderness (NEVER inside Hero Cities or on roads!)
      if (
        (biome === 'savanna' ||
          biome === 'volcanic' ||
          biome === 'mountains' ||
          biome === 'badlands-mesa' ||
          biome === 'alpine-meadow' ||
          biome === 'desert') &&
        !isNearAnyHeroHub(wx0, wz0, 1420)
      ) {
        const rockCount = biome === 'badlands-mesa' ? 14 : 9;
        const rocks = new THREE.InstancedMesh(boulderGeo, sharedMats.boulder, rockCount);
        let rPlaced = 0;
        for (let i = 0; i < rockCount * 2 && rPlaced < rockCount; i++) {
          const rx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
          const rz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
          if (isOffLimits(rx, rz, 30)) continue;
          if (isNearAnyHeroHub(rx, rz, 1420)) continue;
          const ry = sampleInfiniteGroundHeight(rx, rz);
          if (ry < 1.2) continue;
          const s = 0.52 + rand() * 0.78;
          const rotY = rand() * Math.PI * 2;
          const sy = biome === 'badlands-mesa' ? s * 1.45 : s * 0.72;
          dummy.position.set(rx, ry + s * 0.25, rz);
          dummy.rotation.set(rand() * 2, rotY, rand() * 2);
          dummy.scale.set(s * 1.15, sy, s);
          dummy.updateMatrix();
          rocks.setMatrixAt(rPlaced, dummy.matrix);
          grabbables.push({
            kind: 'boulder',
            label: 'Wilderness Boulder',
            x: rx,
            y: ry + s * 0.85,
            z: rz,
            yaw: rotY,
            scaleX: s * 3.2,
            scaleY: sy * 3.2,
            scaleZ: s * 3.2,
            colorHex: biome === 'badlands-mesa' ? '#a15538' : '#6f7378',
            accentHex: '#4b5057',
            radius: 2.2 * s,
            mass: 4.8 * s,
            organic: false,
            primaryMesh: rocks,
            instanceIdx: rPlaced,
            hijacked: false,
          });
          rPlaced++;
        }
        if (rPlaced > 0) {
          rocks.count = rPlaced;
          rocks.instanceMatrix.needsUpdate = true;
          rocks.computeBoundingSphere();
          cg.add(rocks);
        }
      }

      // Glowing Volcanic Lava Fissures in high volcanic peaks (clear of roads!)
      if (biome === 'volcanic' && !isNearAnyHeroHub(wx0, wz0, 1420) && rand() < 0.65) {
        const lx = wx0 + (rand() - 0.5) * 120;
        const lz = wz0 + (rand() - 0.5) * 120;
        if (!isOffLimits(lx, lz, 24)) {
          const ly = sampleInfiniteGroundHeight(lx, lz);
          const lavaPool = new THREE.Mesh(lavaPoolGeo, sharedMats.lavaGlow);
          lavaPool.position.set(lx, ly + 0.2, lz);
          cg.add(lavaPool);
        }
      }

      // Floating Jagged Icebergs ONLY in deep open Arctic polar oceans (never in narrow city rivers/parks!)
      if (biome === 'tundra' && !isNearAnyHeroHub(wx0, wz0, 1750)) {
        const icePositions: Array<{ x: number; z: number; s: number }> = [];
        for (let i = 0; i < 5; i++) {
          const ix = wx0 + (rand() - 0.5) * 240;
          const iz = wz0 + (rand() - 0.5) * 240;
          const deepOpenOcean =
            sampleInfiniteGroundHeight(ix, iz) < -2.6 &&
            sampleInfiniteGroundHeight(ix + 55, iz) < -2.4 &&
            sampleInfiniteGroundHeight(ix - 55, iz) < -2.4 &&
            sampleInfiniteGroundHeight(ix, iz + 55) < -2.4 &&
            sampleInfiniteGroundHeight(ix, iz - 55) < -2.4;
          if (deepOpenOcean) {
            icePositions.push({ x: ix, z: iz, s: 0.65 + rand() * 0.95 });
          }
        }
        if (icePositions.length > 0) {
          const bergs = new THREE.InstancedMesh(icebergGeo, sharedMats.iceberg, icePositions.length);
          icePositions.forEach((p, idx) => {
            dummy.position.set(p.x, -1.6, p.z);
            dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
            dummy.scale.set(p.s, p.s * 0.8, p.s);
            dummy.updateMatrix();
            bergs.setMatrixAt(idx, dummy.matrix);
          });
          bergs.instanceMatrix.needsUpdate = true;
          bergs.computeBoundingSphere();
          cg.add(bergs);
        }
      }

      // Vernacular Desert Adobe & Thatch Huts in Desert/Savanna/Badlands vs Mediterranean Stucco Villas (strictly clear of roads & Giza!)
      const nearGizaCore = Math.hypot(wx0 - GIZA_ORIGIN[0], wz0 - GIZA_ORIGIN[1]) < 1180;
      const isDesertHutBiome = biome === 'desert' || biome === 'savanna' || biome === 'badlands-mesa';
      if ((isDesertHutBiome || biome === 'mediterranean') && !nearGizaCore && rand() < 0.45) {
        const count = isDesertHutBiome ? 6 + Math.floor(rand() * 6) : 8 + Math.floor(rand() * 8);
        let hPlaced = 0;
        for (let i = 0; i < count * 2 && hPlaced < count; i++) {
          const bx = wx0 + (rand() - 0.5) * 200;
          const bz = wz0 + (rand() - 0.5) * 200;
          if (isOffLimits(bx, bz, 26)) continue;
          const by = sampleInfiniteGroundHeight(bx, bz);
          const minCorner = Math.min(
            by,
            sampleInfiniteGroundHeight(bx + 9, bz + 9),
            sampleInfiniteGroundHeight(bx - 9, bz - 9),
            sampleInfiniteGroundHeight(bx + 9, bz - 9),
            sampleInfiniteGroundHeight(bx - 9, bz + 9)
          );
          const maxCorner = Math.max(
            by,
            sampleInfiniteGroundHeight(bx + 9, bz + 9),
            sampleInfiniteGroundHeight(bx - 9, bz - 9)
          );
          if (minCorner < 1.8 || maxCorner - minCorner > 3.6) continue;
          const rotY = rand() * Math.PI * 2;
          const sw = isDesertHutBiome ? 7.5 + rand() * 4.5 : 10 + rand() * 10;
          const sh = isDesertHutBiome ? 4.4 + rand() * 2.2 : 6.5 + rand() * 11;
          const sd = isDesertHutBiome ? 7.5 + rand() * 4.5 : 10 + rand() * 10;
          const front = settle({
            style: isDesertHutBiome ? 'adobe' : 'house', x: bx, z: bz, rotation: rotY, width: sw, depth: sd, height: sh, top: maxCorner, bottom: minCorner,
            tint: col.set(biome === 'mediterranean' ? '#f5efe6' : '#cfa375').offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.12),
          });
          if (hPlaced < 3) {
            portals.push({
              id: hPlaced % 2 === 0 ? 'house' : 'cafe',
              label:
                biome === 'mediterranean'
                  ? hPlaced % 2 === 0
                    ? `Mediterranean Olive Villa #${chunkSeedBase % 99}`
                    : `Aegean Terrace Taverna`
                  : hPlaced % 2 === 0
                    ? `Nomad Adobe Desert Hut #${(chunkSeedBase + hPlaced) % 99}`
                    : `Oasis Mud-Brick Tea Hut`,
              worldPos: front,
              rotY,
              triggerRadius: 8.5,
              seed: chunkSeedBase + hPlaced * 31,
            });
          }
          hPlaced++;
        }
      }

      // Biome-native enterable wilderness Huts, Timber Hearth Cabins & Geothermal Industrial Outposts!
      const isTropicalHutBiome = biome === 'rainforest' || biome === 'mangrove';
      const isTimberCabinBiome =
        biome === 'forest' ||
        biome === 'redwood-forest' ||
        biome === 'cherry-blossom' ||
        biome === 'tundra' ||
        biome === 'alpine-meadow' ||
        biome === 'mountains' || biome === 'cloud-forest' || biome === 'fjord' || biome === 'wetlands';
      const isVolcanicOutpostBiome = biome === 'volcanic';

      if ((isTropicalHutBiome || isTimberCabinBiome || isVolcanicOutpostBiome) && rand() < 0.42) {
        const wCount = isVolcanicOutpostBiome ? 3 : 4;
        let wPlaced = 0;
        for (let i = 0; i < wCount * 3 && wPlaced < wCount; i++) {
          const bx = wx0 + (rand() - 0.5) * 195;
          const bz = wz0 + (rand() - 0.5) * 195;
          if (isOffLimits(bx, bz, 26)) continue;
          const by = sampleInfiniteGroundHeight(bx, bz);
          const minC = Math.min(
            by,
            sampleInfiniteGroundHeight(bx + 8, bz + 8),
            sampleInfiniteGroundHeight(bx - 8, bz - 8),
            sampleInfiniteGroundHeight(bx + 8, bz - 8),
            sampleInfiniteGroundHeight(bx - 8, bz + 8)
          );
          const maxC = Math.max(
            by,
            sampleInfiniteGroundHeight(bx + 8, bz + 8),
            sampleInfiniteGroundHeight(bx - 8, bz - 8)
          );
          if (minC < 1.8 || maxC - minC > 3.4) continue;
          const rotY = rand() * Math.PI * 2;
          const sw = isVolcanicOutpostBiome ? 11 + rand() * 5 : 8 + rand() * 4.5;
          const sh = isTropicalHutBiome ? 4.6 + rand() * 1.8 : isTimberCabinBiome ? 6.5 + rand() * 3.0 : 5.8 + rand() * 2.4;
          const sd = isVolcanicOutpostBiome ? 10 + rand() * 4 : 8 + rand() * 4.5;
          const front = settle({
            style: isVolcanicOutpostBiome ? 'warehouse' : isTropicalHutBiome ? 'hut' : 'cabin',
            x: bx, z: bz, rotation: rotY, width: sw, depth: sd, height: sh, top: maxC, bottom: minC,
            tint: col.set(isVolcanicOutpostBiome ? '#6d7c8c' : isTropicalHutBiome ? '#a98a58' : ['#875c3c', '#6b4a34', '#9a7350', '#5d6156'][Math.floor(rand() * 4)]).offsetHSL(0, 0, (rand() - 0.5) * 0.06),
          });
          if (wPlaced < 2) {
            const archId: InteriorArchetype = isVolcanicOutpostBiome
              ? wPlaced === 0
                ? 'office'
                : 'observatory'
              : isTimberCabinBiome
                ? wPlaced === 0
                  ? 'chalet'
                  : 'cafe'
                : wPlaced === 0
                  ? 'house'
                  : 'cafe';
            const placeName = isVolcanicOutpostBiome
              ? wPlaced === 0
                ? `Geothermal Field Lab #${chunkSeedBase % 99}`
                : `Basalt Research Station`
              : isTropicalHutBiome
                ? wPlaced === 0
                  ? `Rainforest Bamboo Hut #${chunkSeedBase % 99}`
                  : `Jungle Thatch Tea Hut`
                : biome === 'cherry-blossom'
                  ? wPlaced === 0
                    ? `Sakura Timber Pavilion #${chunkSeedBase % 99}`
                    : `Blossom Tea House`
                  : wPlaced === 0
                    ? `Timber Hearth Cabin #${chunkSeedBase % 99}`
                    : `Backcountry Hearth Café`;
            portals.push({
              id: archId,
              label: placeName,
              worldPos: front,
              rotY,
              triggerRadius: 8.5,
              seed: chunkSeedBase + wPlaced * 41,
            });
          }
          wPlaced++;
        }
      }
    } else if (biome === 'ocean' || biome === 'coral-atoll') {
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, 18, biome, detailScale);
      disposableGeos.push(geo);
      cg.add(mesh);

      // Palm trees & beach umbrellas on emergent dry Coral Atoll islands!
      if (biome === 'coral-atoll') {
        const palmPositions: Array<{ x: number; y: number; z: number; s: number }> = [];
        for (let i = 0; i < 24; i++) {
          const px = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
          const pz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
          const py = sampleInfiniteGroundHeight(px, pz);
          if (py >= 0.65) {
            palmPositions.push({ x: px, y: py, z: pz, s: 0.85 + rand() * 0.55 });
          }
        }
        if (palmPositions.length > 0) {
          const trunks = new THREE.InstancedMesh(organicTrees.palmTrunk, sharedMats.trunk, palmPositions.length);
          const leaves = new THREE.InstancedMesh(organicTrees.palmFronds, sharedMats.jungleFoliage, palmPositions.length);
          palmPositions.forEach((p, idx) => {
            dummy.position.set(p.x, p.y - 0.35, p.z);
            dummy.rotation.set((rand() - 0.5) * 0.18, rand() * Math.PI * 2, (rand() - 0.5) * 0.18);
            dummy.scale.set(p.s * 0.75, p.s * 1.25, p.s * 0.75);
            dummy.updateMatrix();
            trunks.setMatrixAt(idx, dummy.matrix);
            leaves.setMatrixAt(idx, dummy.matrix);
          });
          trunks.instanceMatrix.needsUpdate = true;
          leaves.instanceMatrix.needsUpdate = true;
          trunks.computeBoundingSphere();
          leaves.computeBoundingSphere();
          cg.add(trunks, leaves);
        }
        // Enterable Lagoon Bamboo Beach Hut on dry Coral Atoll islets!
        for (let attempt = 0; attempt < 4; attempt++) {
          const hx = wx0 + (rand() - 0.5) * 140;
          const hz = wz0 + (rand() - 0.5) * 140;
          const hy = sampleInfiniteGroundHeight(hx, hz);
          if (hy >= 1.35) {
            const hRot = rand() * Math.PI * 2;
            const front = settle({ style: 'hut', x: hx, z: hz, rotation: hRot, width: 8.6, depth: 8.6, height: 5.4, top: hy + 0.3, bottom: hy - 0.6, tint: col.set('#a98a58') });
            portals.push({
              id: 'house',
              label: `Lagoon Bamboo Beach Hut #${chunkSeedBase % 99}`,
              worldPos: front,
              rotY: hRot,
              triggerRadius: 8.5,
              seed: chunkSeedBase + 77,
            });
            break;
          }
        }
      }
    } else if (biome === 'farmland') {
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, 20, 'farmland', detailScale);
      disposableGeos.push(geo);
      cg.add(mesh);

      if (rand() < 0.8) {
        const bx = wx0 - 65 + (rand() - 0.5) * 40;
        const bz = wz0 + (rand() - 0.5) * 90;
        const by = sampleInfiniteGroundHeight(bx, bz);
        // Strictly verify 4-corner DRY solid farmland (fixes barns spawning submerged in ocean from screenshot 194726!)
        const bc1 = sampleInfiniteGroundHeight(bx - 12, bz - 9);
        const bc2 = sampleInfiniteGroundHeight(bx + 12, bz - 9);
        const bc3 = sampleInfiniteGroundHeight(bx - 12, bz + 9);
        const bc4 = sampleInfiniteGroundHeight(bx + 12, bz + 9);
        const minBarnY = Math.min(by, bc1, bc2, bc3, bc4);
        const maxBarnY = Math.max(by, bc1, bc2, bc3, bc4);
        if (minBarnY >= 2.2 && maxBarnY - minBarnY < 3.2 && !isOffLimits(bx, bz, 22)) {
          const barnRot = (rand() - 0.5) * 0.35;
          const front = settle({ style: 'barn', x: bx, z: bz, rotation: barnRot, width: 14, depth: 21, height: 11.5, top: minBarnY + 0.7, bottom: minBarnY, tint: col.set(rand() < 0.65 ? '#8f2f25' : '#77706a') });

          portals.push({
            id: 'barn',
            label: `Timber Barn & Farmhouse #${(chunkSeedBase % 400) + 1}`,
            worldPos: front,
            rotY: barnRot,
            triggerRadius: 9.5,
            seed: chunkSeedBase + 7,
          });
        }
      }

      const hayCount = 14;
      const hays = new THREE.InstancedMesh(hayCylGeo, sharedMats.hay, hayCount);
      let hayPlaced = 0;
      for (let i = 0; i < hayCount; i++) {
        const hx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 45);
        const hz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 45);
        const hy = sampleInfiniteGroundHeight(hx, hz);
        // Never spawn hay bales floating in ocean water or on highways!
        if (hy < 2.0 || isOffLimits(hx, hz, 14)) continue;
        dummy.position.set(hx, hy + 1.32, hz);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.setScalar(0.9 + rand() * 0.25);
        dummy.updateMatrix();
        hays.setMatrixAt(hayPlaced, dummy.matrix);
        hayPlaced++;
      }
      if (hayPlaced > 0) {
        hays.count = hayPlaced;
        hays.instanceMatrix.needsUpdate = true;
        hays.computeBoundingSphere();
        cg.add(hays);
      }
    } else {
      // 'suburbs' or 'megacity' — Continuous stitched terrain mesh + crisp streets + enterable houses/offices!
      const isMega = biome === 'megacity' && chunkRegion.highRiseDensity > 0.32;
      const { mesh: terrainMesh, geo: terrainGeo } = buildHeightfieldMesh(wx0, wz0, 26, biome, detailScale);
      disposableGeos.push(terrainGeo);
      cg.add(terrainMesh);
      yield;
      worldDetails.addGroundDetails(cg, {
        x: wx0,
        z: wz0,
        seed: chunkSeedBase + 1409,
        biome,
        size: CHUNK_SIZE,
        vegetationDensity: Math.max(chunkRegion.vegetationDensity, chunkRegion.parkDensity * 0.82),
        sampleHeight: sampleInfiniteGroundHeight,
        isClear: (x, z) => !isNearAnyRoadInChunk(x, z, cx, cz, true, 12) && !isOffLimits(x, z, 12),
      });

      const centerY = sampleInfiniteGroundHeight(wx0, wz0);

      // Each axis runs from one end to the other, stops at the crossing, or is missing.
      const crossing = corridorCrossing(cx, cz);
      const halfChunk = CHUNK_SIZE / 2;
      const streets = (['z', 'x'] as const).map((axis) => {
        const corridor = axis === 'z' ? cx : cz, other = axis === 'z' ? cz : cx;
        const origin = other * CHUNK_SIZE, middle = axis === 'z' ? crossing.z : crossing.x;
        const before = streetLinkExists(axis, corridor, other - 1), after = streetLinkExists(axis, corridor, other);
        const half = roadHalfWidth(corridor, crossing.x, crossing.z), otherHalf = roadHalfWidth(other, crossing.x, crossing.z);
        const pavement = isMega ? 4.4 : 2.6;
        return {
          axis, corridor, origin, middle, half, pavement, exists: before || after,
          from: before ? origin - halfChunk : middle - otherHalf,
          to: after ? origin + halfChunk : middle + otherHalf,
          /** Clear of the crossing by this much. */
          gap: otherHalf + pavement + 1.5,
        };
      });
      streets.forEach((street, i) => {
        if (!street.exists) return;
        const { axis, corridor, origin, middle, from, to } = street, cross = streets[1 - i];
        if (corridor % 2 !== 0) buildTerrainRoadRibbon(cg, disposableGeos, axis, wx0, wz0, corridor, false, from - origin, to - origin, true);
        const reach = cross.exists ? cross.half : 0;
        buildPavement(cg, disposableGeos, axis, corridor, from, Math.max(from, middle - reach), street.pavement);
        buildPavement(cg, disposableGeos, axis, corridor, Math.min(to, middle + reach), to, street.pavement);
        // A street with nothing to join ends in a turning circle.
        if (!cross.exists && (from > origin - halfChunk || to < origin + halfChunk)) {
          const circle = new THREE.CircleGeometry(11, 28).rotateX(-Math.PI / 2);
          const at = circle.attributes.position;
          for (let v = 0; v < at.count; v++) {
            const x = at.getX(v) + crossing.x, z = at.getZ(v) + crossing.z;
            at.setXYZ(v, x, Math.max(sampleRoadDeckHeight(crossing.x, crossing.z, true), sampleInfiniteGroundHeight(x, z) + 0.12) + 0.05, z);
          }
          circle.computeVertexNormals();
          disposableGeos.push(circle);
          cg.add(new THREE.Mesh(circle, sharedMats.intersectionCap));
        }
      });

      // Deterministic recognizable roadside Real-World Venues & Social Meetups in infinite suburbs & megacities!
      let venueClear: { x: number; z: number; r: number } | null = null;
      const venueOpportunity = THREE.MathUtils.clamp(
        0.1 + chunkRegion.urbanDensity * 0.3 + chunkRegion.commercialDensity * 0.34 + chunkRegion.civicDensity * 0.22,
        0.1,
        0.78
      );
      if (centerY > 1.2 && hash2(cx * 3 + 11, cz * 5 + 17) > 1 - venueOpportunity) {
        // Test 4 candidate quadrant centers so the venue NEVER overlaps a winding global highway or local chunk street!
        const candidateQuadrants: Array<[number, number]> = [
          [78, -78],
          [-78, 78],
          [78, 78],
          [-78, -78],
        ];
        for (const [qOx, qOz] of candidateQuadrants) {
          const vx = wx0 + qOx;
          const vz = wz0 + qOz;
          if (isNearAnyRoadInChunk(vx, vz, cx, cz, true, 46)) continue;
          const vy = sampleInfiniteGroundHeight(vx, vz);
          const vyA = sampleInfiniteGroundHeight(vx + 18, vz + 18);
          const vyB = sampleInfiniteGroundHeight(vx - 18, vz - 18);
          if (vy > 1.8 && Math.abs(vyA - vy) < 2.2 && Math.abs(vyB - vy) < 2.2) {
            const nearestPlace = findNearestWorldDestination(vx, vz);
            const chosen = venueForDistrict(
              {
                nearestId: nearestPlace.dest.id,
                nearestDistance: nearestPlace.distance,
                country: nearestPlace.dest.country,
                density: chunkRegion.urbanDensity,
                commercialShare: chunkRegion.commercialDensity / Math.max(0.001, chunkRegion.buildingDensity),
                civicShare: chunkRegion.civicDensity / Math.max(0.001, chunkRegion.buildingDensity),
              },
              rand
            );
            if (!chosen) break;
            const venue = createRealWorldVenue(
              {
                kind: chosen,
                x: vx,
                z: vz,
                rotY: 0,
                roadAxis: 'x',
                roadCoord: wz0,
                seed: chunkSeedBase + 991,
              },
              textures,
              uniforms
            );
            venue.group.position.y = vy - 0.04;
            venue.group.traverse((obj) => {
              const mesh = obj as THREE.Mesh;
              if (mesh.geometry) disposableGeos.push(mesh.geometry);
            });
            cg.add(venue.group);
            batcher = new StaticBatcher(venue.group, 1000, 0.3);
            venueClear = { x: vx, z: vz, r: venue.clearCenter.r + 22 };
            for (const vp of venue.portals) {
              vp.mesh.position.y = vy - 0.04;
              cg.add(vp.mesh);
              portals.push({
                id: vp.id,
                label: vp.label,
                worldPos: new THREE.Vector3(vp.position.x, vy + 1.8, vp.position.z),
                rotY: vp.mesh.rotation.y,
                triggerRadius: 9.0,
                seed: vp.seed ?? chunkSeedBase + 991,
              });
            }
            break;
          }
        }
      }

      // Lots line both streets of the block; a second row fills the interior.
      const candidateLots: Array<{ along: number; row: number; side: number; axis: 'x' | 'z' }> = [];
      const lot = isMega ? 34 : 25;
      const rows = isMega ? 3 : 2;
      for (let row = 0; row < rows; row++) {
        for (const { axis, exists, origin, from, to } of streets) {
          if (!exists) continue;
          for (const side of [-1, 1]) {
            for (let along = -halfChunk + lot / 2; along < halfChunk; along += lot) {
              if (Math.abs(along) > 24 && origin + along > from && origin + along < to) candidateLots.push({ along, row, side, axis });
            }
          }
        }
      }
      const occupancy = THREE.MathUtils.clamp(0.22 + chunkRegion.buildingDensity * 0.85, 0.2, 0.95);
      const industrial = rand() < chunkRegion.industrialDensity * 1.25;
      const styleMix: ReadonlyArray<readonly [ArchStyle, number]> = isMega
        ? [['prewar', 2], ['modern', 2.4], ['glass', 0.6 + chunkRegion.commercialDensity * 2.6], ['residential', 2], ['deco', chunkRegion.highRiseDensity]]
        : industrial
          ? [['warehouse', 5], ['residential', 1], ['modern', 1]]
          : [['house', 7 - chunkRegion.buildingDensity * 3], ['residential', chunkRegion.buildingDensity * 2.4], ['georgian', 0.8], ['nordic', 0.4]];
      const styleTotal = styleMix.reduce((sum, [, weight]) => sum + weight, 0);
      const pickStyle = (): ArchStyle => {
        let roll = rand() * styleTotal;
        for (const [style, weight] of styleMix) if ((roll -= weight) <= 0) return style;
        return styleMix[0][0];
      };

      const specs: BuildingSpec[] = [];
      const megaArchetypes: InteriorArchetype[] = ['office', 'penthouse', 'cafe', 'shop', 'museum', 'apartment'];
      const suburbArchetypes: InteriorArchetype[] = ['house', 'apartment', 'cafe', 'shop', 'library'];
      const acceptedFootprints: Array<{ x: number; z: number; halfW: number; halfD: number }> = [];
      const quadrantDoors = new Set<string>();
      // Paved forecourts around blocks, drives and paths in front of houses.
      const paving = new THREE.Object3D();
      const slabs: THREE.Matrix4[] = [];
      const parkedList: ParkedCar[] = [];
      const paint = () => wildPalette[Math.floor(rand() * wildPalette.length)];

      for (const { along, row, side, axis } of candidateLots) {
        const keep = rand() < occupancy;
        const style = pickStyle();
        const isHouse = style === 'house';
        const width = lot * (isHouse ? 0.42 + rand() * 0.14 : isMega ? 0.62 + rand() * 0.24 : 0.6 + rand() * 0.2);
        const depth = isHouse ? 9 + rand() * 3 : isMega ? 18 + rand() * 10 : 12 + rand() * 6;
        const tall = 26 + Math.pow(rand(), 1.8) * 150;
        const low = isHouse ? 5.5 + rand() * 3.5 : style === 'warehouse' ? 7 + rand() * 5 : 11 + rand() * 12;
        const height = isMega ? THREE.MathUtils.lerp(low + 6, tall, hubTransitionWeight) : low;
        if (!keep) continue;

        const roadHalf = streets[axis === 'z' ? 0 : 1].half;
        const setback = roadHalf + (isHouse ? 11 : 6.5) + row * (isMega ? 42 : 34) + depth / 2;
        const corridor = axis === 'z' ? cx : cz;
        const worldAlong = (axis === 'z' ? wz0 : wx0) + along;
        const roadLateral = getGlobalCorridorOffset(worldAlong, corridor);
        const drift = Math.atan2(getGlobalCorridorOffset(worldAlong + 5, corridor) - roadLateral, 5);
        const gx = axis === 'z' ? wx0 + roadLateral + side * setback : worldAlong;
        const gz = axis === 'z' ? worldAlong : wz0 + roadLateral + side * setback;
        if (Math.abs(gx - wx0) > halfChunk - 6 || Math.abs(gz - wz0) > halfChunk - 6) continue;
        // Front (+z) looks back at the street it stands on.
        const rotY = axis === 'z' ? -side * Math.PI * 0.5 + drift : (side > 0 ? Math.PI : 0) - drift;
        const halfW = (axis === 'z' ? depth : width) / 2 + 1;
        const halfD = (axis === 'z' ? width : depth) / 2 + 1;

        if (venueClear && Math.hypot(gx - venueClear.x, gz - venueClear.z) < venueClear.r) continue;
        const roadClearance = roadHalf + 3.5 + Math.min(halfW, halfD);
        if (isNearAnyRoadInChunk(gx, gz, cx, cz, true, roadClearance)) continue;
        if (acceptedFootprints.some((f) => Math.abs(gx - f.x) < halfW + f.halfW + 1.5 && Math.abs(gz - f.z) < halfD + f.halfD + 1.5)) continue;

        const gy = sampleInfiniteGroundHeight(gx, gz);
        let minCornerY = gy;
        let maxCornerY = gy;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const corner = sampleInfiniteGroundHeight(gx + sx * halfW, gz + sz * halfD);
            minCornerY = Math.min(minCornerY, corner);
            maxCornerY = Math.max(maxCornerY, corner);
          }
        }
        if (minCornerY < 1.6 || maxCornerY - minCornerY > 3.2) continue;
        acceptedFootprints.push({ x: gx, z: gz, halfW, halfD });

        const baseY = maxCornerY - 0.05;
        const shop = !isHouse && row === 0 && rand() < 0.25 + chunkRegion.commercialDensity * 0.6;
        specs.push({
          x: gx - wx0 + halfChunk, y: baseY, z: gz - wz0 + halfChunk,
          rotation: rotY, width, depth, height, style, shop,
          seed: Math.floor(rand() * 1e6),
          tint: tintForStyle(style, rand, NEUTRAL_FACADES),
          foundation: baseY - minCornerY + 0.6,
        });

        if (!isHouse) {
          const spread = isMega ? 7 : 4;
          paving.position.set(gx, minCornerY - 1.2, gz);
          paving.rotation.set(0, rotY, 0);
          paving.scale.set(width + spread, maxCornerY + 0.02 - minCornerY + 1.2, depth + spread);
          paving.updateMatrix();
          slabs.push(paving.matrix.clone());
        } else if (row === 0) {
          layHouseFront(slabs, parkedList, rand, gx, gz, rotY, width, depth, setback - depth / 2 - roadHalf - streets[0].pavement);
        }

        // One enterable building per quadrant, on the street front.
        const quadrant = `${gx > wx0},${gz > wz0}`;
        const own = row === 0 && !quadrantDoors.has(quadrant) ? streetEntrance(specs[specs.length - 1]) : null;
        if (own) {
          quadrantDoors.add(quadrant);
          const pool = isMega ? megaArchetypes : suburbArchetypes;
          const index = specs.length;
          const arch = pool[(chunkSeedBase + index) % pool.length];
          portals.push({
            id: arch,
            label: `${INTERIOR_LABELS[arch]} #${((chunkSeedBase + index * 13) % 899) + 100}`,
            worldPos: new THREE.Vector3(own.x + wx0 - halfChunk + Math.sin(rotY) * 1.3, baseY + 1.7, own.z + wz0 - halfChunk + Math.cos(rotY) * 1.3),
            rotY,
            triggerRadius: 7.5,
            seed: chunkSeedBase + index * 19,
          });
        }
      }
      yield;
      if (slabs.length > 0) {
        cg.add(slabMesh(slabs));
      }
      if (specs.length > 0) {
        architecture = new CityArchitecture(specs, sharedMats.cityFacade, CHUNK_SIZE);
        architecture.group.position.set(wx0 - halfChunk, 0, wz0 - halfChunk);
        cg.add(architecture.group);
      }
      yield;

      yield;
      // NYC-Level Street Infrastructure along chunk avenues: Streetlamps, Parked Cars, Benches, Hydrants & Sidewalk Crowds!
      if (centerY > 1.2) {
        const lampList: Array<{ x: number; y: number; z: number; rotY: number }> = [];
        const benchList: Array<{ x: number; y: number; z: number; rotY: number }> = [];
        const hydrantList: Array<{ x: number; y: number; z: number }> = [];

        for (const { axis, corridor, exists, from, to, middle, gap, pavement } of streets) {
          if (!exists) continue;
          const parkable = corridor % 2 !== 0 || corridor % 4 === 0;
          const inVenue = (x: number, z: number) => venueClear !== null && Math.hypot(x - venueClear.x, z - venueClear.z) < venueClear.r;
          for (const side of [-1, 1]) {
            const spot = (along: number, beyondKerb: number) => {
              const mid = besideRoad(axis, corridor, along, 0);
              const at = besideRoad(axis, corridor, along, side * (roadHalfWidth(corridor, mid.x, mid.z) + beyondKerb));
              const ground = sampleInfiniteGroundHeight(mid.x, mid.z);
              const deck = sampleRoadDeckHeight(mid.x, mid.z, corridor % 2 !== 0);
              return ground < 0.6 || deck - ground > 1.2 || inVenue(at.x, at.z)
                ? null
                : { ...at, y: beyondKerb > 0 ? pavementHeight(axis, corridor, at.x, at.z, at.midX, at.midZ) : Math.max(deck, 1.4) + 0.02 };
            };
            // Lamp arms reach out over the road.
            const overRoad = (yaw: number) => yaw + (side > 0 === (axis === 'z') ? Math.PI : 0);
            for (let along = from + 20; along < to; along += 40) {
              if (Math.abs(along - middle) < gap) continue;
              const lamp = spot(along + (side > 0 ? 14 : 0), 0.55);
              if (lamp && Math.abs(along + (side > 0 ? 14 : 0) - middle) > gap) lampList.push({ x: lamp.x, y: lamp.y, z: lamp.z, rotY: overRoad(lamp.yaw) });
              const extra = spot(along + 7, 0.6);
              if (extra && Math.abs(along + 7 - middle) > gap) {
                if (hash2(Math.round(along), corridor * 7 + side) > 0.72) hydrantList.push({ x: extra.x, y: extra.y, z: extra.z });
                else if (isMega && hash2(Math.round(along), corridor * 5 + side) > 0.6) benchList.push({ x: extra.x, y: extra.y, z: extra.z, rotY: overRoad(extra.yaw) - Math.PI / 2 });
              }
            }
            if (parkable) {
              const fill = isMega ? 0.42 : 0.1 + chunkRegion.populationDensity * 0.2;
              for (let along = from + 8; along < to - 6; along += 6.4) {
                if (Math.abs(along - middle) < gap + 6 || rand() > fill) continue;
                const at = spot(along, -1.08);
                if (at) parkedList.push({ x: at.x, y: at.y, z: at.z, rotY: at.yaw + (side > 0 === (axis === 'z') ? 0 : Math.PI), color: paint() });
              }
            }
            const strollers = Math.round((isMega ? 7 : 2) * (0.5 + chunkRegion.populationDensity));
            for (const [lo, hi] of [[from, middle - gap], [middle + gap, to]]) {
              if (hi - lo < 20) continue;
              for (let k = 0; k < strollers; k++) {
                const along = THREE.MathUtils.lerp(lo + 2, hi - 2, rand());
                const at = spot(along, 1.4);
                if (!at) continue;
                const walker = crowd.create(rand, {
                  axis, corridor, along, lo: lo + 1, hi: hi - 1,
                  lateral: side * (roadHalfWidth(corridor, at.midX, at.midZ) + 1.1 + rand() * (pavement - 1.6)),
                });
                walkers.push(walker);
                grabbables.push(walker);
              }
            }
          }
        }

        if (lampList.length > 0) {
          const poles = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampList.length);
          const bulbs = new THREE.InstancedMesh(lampBulbGeo, lampGlowMat, lampList.length);
          lampList.forEach((lp, idx) => {
            dummy.position.set(lp.x, lp.y, lp.z);
            dummy.rotation.set(0, lp.rotY, 0);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            poles.setMatrixAt(idx, dummy.matrix);
            bulbs.setMatrixAt(idx, dummy.matrix);
            grabbables.push({
              kind: 'prop',
              label: 'Streetlamp',
              x: lp.x,
              y: lp.y + 3.0,
              z: lp.z,
              yaw: lp.rotY,
              scaleX: 0.4,
              scaleY: 5.5,
              scaleZ: 0.4,
              colorHex: '#334155',
              accentHex: '#fef3c7',
              radius: 1.5,
              mass: 1.1,
              organic: false,
              subKind: 'lamp',
              primaryMesh: poles,
              secondaryMesh: bulbs,
              instanceIdx: idx,
              hijacked: false,
            });
          });
          poles.instanceMatrix.needsUpdate = true;
          bulbs.instanceMatrix.needsUpdate = true;
          poles.computeBoundingSphere();
          bulbs.computeBoundingSphere();
          cg.add(poles, bulbs);
        }

        if (parkedList.length > 0) {
          const pkCars = parkedCars(parkedList);
          parkedList.forEach((pk, idx) => {
            grabbables.push({
              kind: 'car',
              label: 'Parked Car',
              x: pk.x,
              y: pk.y + 0.85,
              z: pk.z,
              yaw: pk.rotY,
              scaleX: 1.98,
              scaleY: 1.52,
              scaleZ: 4.55,
              colorHex: pk.color,
              accentHex: '#172538',
              radius: 2.4,
              mass: 3.0,
              organic: false,
              subKind: 'sedan',
              primaryMesh: pkCars,
              instanceIdx: idx,
              hijacked: false,
            });
          });
          cg.add(pkCars);
        }

        if (benchList.length > 0) {
          const bnInst = new THREE.InstancedMesh(parkBenchGeo, benchMat, benchList.length);
          benchList.forEach((bn, idx) => {
            dummy.position.set(bn.x, bn.y, bn.z);
            dummy.rotation.set(0, bn.rotY, 0);
            dummy.scale.setScalar(1.0);
            dummy.updateMatrix();
            bnInst.setMatrixAt(idx, dummy.matrix);
            grabbables.push({
              kind: 'prop',
              label: 'Park Bench',
              x: bn.x,
              y: bn.y + 0.6,
              z: bn.z,
              yaw: bn.rotY,
              scaleX: 1.8,
              scaleY: 0.9,
              scaleZ: 0.75,
              colorHex: '#8b5a2b',
              accentHex: '#334155',
              radius: 1.2,
              mass: 0.8,
              organic: false,
              subKind: 'bench',
              primaryMesh: bnInst,
              instanceIdx: idx,
              hijacked: false,
            });
          });
          bnInst.instanceMatrix.needsUpdate = true;
          bnInst.computeBoundingSphere();
          cg.add(bnInst);
        }

        if (hydrantList.length > 0) {
          const hyInst = new THREE.InstancedMesh(hydrantGeo, hydrantMat, hydrantList.length);
          hydrantList.forEach((hy, idx) => {
            dummy.position.set(hy.x, hy.y, hy.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(1.1);
            dummy.updateMatrix();
            hyInst.setMatrixAt(idx, dummy.matrix);
            grabbables.push({
              kind: 'prop',
              label: 'Fire Hydrant',
              x: hy.x,
              y: hy.y + 0.55,
              z: hy.z,
              yaw: 0,
              scaleX: 0.5,
              scaleY: 1.1,
              scaleZ: 0.5,
              colorHex: '#dc2626',
              accentHex: '#e2e8f0',
              radius: 0.9,
              mass: 0.6,
              organic: false,
              subKind: 'hydrant',
              primaryMesh: hyInst,
              instanceIdx: idx,
              hijacked: false,
            });
          });
          hyInst.instanceMatrix.needsUpdate = true;
          hyInst.computeBoundingSphere();
          cg.add(hyInst);
        }
      }

      // Street & Park Trees in BOTH Suburbs (34) AND Megacity (18 NYC boulevard trees!)
      {
        const tCount = Math.round(THREE.MathUtils.lerp(34, 18, biome === 'megacity' ? hubTransitionWeight : 0));
        const trunks = new THREE.InstancedMesh(organicTrees.trunk, sharedMats.trunk, tCount);
        const leaves = new THREE.InstancedMesh(organicTrees.broadCanopy, sharedMats.foliage, tCount);
        let tPlaced = 0;
        for (let i = 0; i < tCount * 2 && tPlaced < tCount; i++) {
          const qx = i % 2 === 0 ? 1 : -1;
          const qz = i % 4 < 2 ? 1 : -1;
          const tx = wx0 + qx * (24 + rand() * 120);
          const tz = wz0 + qz * (24 + rand() * 120);
          if (venueClear && Math.hypot(tx - venueClear.x, tz - venueClear.z) < venueClear.r) continue;
          if (isNearAnyRoadInChunk(tx, tz, cx, cz, true, 16)) continue;
          const ty = sampleInfiniteGroundHeight(tx, tz);
          if (ty < 0.8) continue;
          const rotY = rand() * Math.PI * 2;
          const sc = isMega ? 0.68 + rand() * 0.35 : 0.85 + rand() * 0.55;
          dummy.position.set(tx, ty - 0.25, tz);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.setScalar(sc);
          dummy.updateMatrix();
          trunks.setMatrixAt(tPlaced, dummy.matrix);
          leaves.setMatrixAt(tPlaced, dummy.matrix);
          col.set('#ffffff').offsetHSL((rand() - 0.5) * 0.05, 0, (rand() - 0.5) * 0.14);
          leaves.setColorAt(tPlaced, col);
          grabbables.push({
            kind: 'tree',
            label: isMega ? 'Boulevard Tree' : 'Yard Tree',
            x: tx,
            y: ty + 4.6 * sc,
            z: tz,
            yaw: rotY,
            scaleX: 7 * sc,
            scaleY: 9.2 * sc,
            scaleZ: 7 * sc,
            colorHex: '#3b7a3e',
            accentHex: '#5c3d28',
            radius: 2.4 * sc,
            mass: 2.6 * sc,
            organic: false,
            primaryMesh: trunks,
            secondaryMesh: leaves,
            instanceIdx: tPlaced,
            hijacked: false,
          });
          tPlaced++;
        }
        if (tPlaced > 0) {
          trunks.count = tPlaced;
          leaves.count = tPlaced;
          trunks.instanceMatrix.needsUpdate = true;
          leaves.instanceMatrix.needsUpdate = true;
          if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
          trunks.computeBoundingSphere();
          leaves.computeBoundingSphere();
          cg.add(trunks, leaves);
        }

        if (!isMega) {
          // Suburban garden shrubs & flower beds
          const subShrubCount = 24;
          const subShrubs = new THREE.InstancedMesh(organicTrees.fernShrubCluster, sharedMats.fernFoliage, subShrubCount);
          let sPlaced = 0;
          for (let i = 0; i < subShrubCount * 2 && sPlaced < subShrubCount; i++) {
            const sx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
            const sz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
            if (venueClear && Math.hypot(sx - venueClear.x, sz - venueClear.z) < venueClear.r) continue;
            if (isNearAnyRoadInChunk(sx, sz, cx, cz, true, 15)) continue;
            const sy = sampleInfiniteGroundHeight(sx, sz);
            if (sy < 1.2) continue;
            dummy.position.set(sx, sy - 0.05, sz);
            dummy.rotation.set(0, rand() * Math.PI * 2, 0);
            dummy.scale.setScalar(0.7 + rand() * 0.65);
            dummy.updateMatrix();
            subShrubs.setMatrixAt(sPlaced, dummy.matrix);
            col.set('#4c9442').offsetHSL((rand() - 0.5) * 0.06, 0, (rand() - 0.5) * 0.12);
            subShrubs.setColorAt(sPlaced, col);
            sPlaced++;
          }
          if (sPlaced > 0) {
            subShrubs.count = sPlaced;
            subShrubs.instanceMatrix.needsUpdate = true;
            if (subShrubs.instanceColor) subShrubs.instanceColor.needsUpdate = true;
            subShrubs.computeBoundingSphere();
            cg.add(subShrubs);
          }
        }
      }
    }

    yield;
    // Regional road hierarchy: every second corridor is an arterial, every fourth
    // is a wider motorway. Widths respond to the same urban-density field used by
    // city streets, so the network naturally narrows as it leaves built-up regions.
    if (biome !== 'ocean') {
      const isMtn = biome === 'mountains' || biome === 'canyon' || biome === 'fjord';
      if (cx % 2 === 0) buildTerrainRoadRibbon(cg, disposableGeos, 'z', wx0, wz0, cx, isMtn);
      if (cz % 2 === 0) buildTerrainRoadRibbon(cg, disposableGeos, 'x', wx0, wz0, cz, isMtn);
    }

    // Streamed chunks use shared materials already configured at startup;
    // cap anisotropy at 4 to avoid excessive sampler cost on mobile/VR GPUs.
    applyWorldQualityPass(cg, { maxAnisotropy: 4, castShadows: false });
    yield;
    if (rural.length) {
      architecture = new CityArchitecture(rural, sharedMats.cityFacade, CHUNK_SIZE);
      architecture.group.position.set(wx0 - CHUNK_SIZE / 2, 0, wz0 - CHUNK_SIZE / 2);
      cg.add(architecture.group);
    }
    manageInstancesIn(cg, { maxDistance: 620, lodDistance: 48 });
    return { key, cx, cz, biome, detailScale, group: cg, disposableGeos, architecture, batcher, portals, grabbables, walkers };
  }

  function disposeChunk(ch: StreamedChunk): void {
    group.remove(ch.group);
    for (const g of ch.disposableGeos) g.dispose();
    ch.architecture?.dispose();
    ch.batcher?.dispose();
    ch.group.traverse((object) => {
      if ((object as THREE.InstancedMesh).isInstancedMesh) (object as THREE.InstancedMesh).dispose();
    });
  }

  function installChunk(chunk: StreamedChunk): void {
    const previous = chunks.get(chunk.key);
    if (previous) disposeChunk(previous);
    group.add(chunk.group);
    chunks.set(chunk.key, chunk);
    portalsDirty = true;
  }

  function buildChunkNow(cx: number, cz: number): void {
    const steps = buildChunkSteps(cx, cz, 1);
    let step = steps.next();
    while (!step.done) step = steps.next();
    installChunk(step.value);
  }

  let activeBuild: { key: string; steps: Generator<void, StreamedChunk> } | null = null;
  let architectureCursor = 0;
  const localViewer = new THREE.Vector3();

  let lastPlayerCx = Number.NaN;
  let lastPlayerCz = Number.NaN;
  let lastHubKey = '';
  let initialSpawnBuilt = false;
  const pendingChunks: Array<{ cx: number; cz: number; key: string; distSq: number; detailScale: number }> = [];

  let activePortalsCache: ProceduralChunkPortal[] = [];
  let portalsDirty = true;

  const getActivePortals = (): ProceduralChunkPortal[] => {
    if (portalsDirty) {
      activePortalsCache = [];
      for (const ch of chunks.values()) {
        for (const p of ch.portals) {
          activePortalsCache.push(p);
        }
      }
      portalsDirty = false;
    }
    return activePortalsCache;
  };

  const GRASS: Partial<Record<InfiniteBiomeKind, readonly [density: number, height: number]>> = {
    'alpine-meadow': [0.95, 1.0], forest: [0.6, 0.9], farmland: [0.9, 0.8], suburbs: [0.85, 0.55], savanna: [0.85, 1.7],
    steppe: [0.8, 1.3], mediterranean: [0.5, 0.9], 'cherry-blossom': [0.9, 0.7], rainforest: [0.7, 1.3], 'cloud-forest': [0.7, 1.1],
    wetlands: [0.85, 1.9], mangrove: [0.4, 1.4], 'redwood-forest': [0.45, 0.9], fjord: [0.4, 0.7], mountains: [0.3, 0.6], tundra: [0.15, 0.5],
    desert: [0.07, 1.1], 'badlands-mesa': [0.1, 0.9],
  };
  let grassHub: { x: number; z: number; radius: number } | null = null;
  /** Share of ground with stones on it, and the stones' tint. */
  const STONES: Partial<Record<InfiniteBiomeKind, readonly [share: number, tint: string]>> = {
    desert: [0.3, '#c7a67a'], 'badlands-mesa': [0.55, '#a87455'], canyon: [0.55, '#b08a68'], mountains: [0.6, '#8d8f8e'], volcanic: [0.7, '#3d3c3f'], fjord: [0.45, '#7c8286'],
    tundra: [0.25, '#8b9299'], steppe: [0.25, '#9a9482'], savanna: [0.22, '#a08763'], 'alpine-meadow': [0.2, '#93968f'], mediterranean: [0.35, '#b5aa91'], forest: [0.1, '#7d7a70'], 'redwood-forest': [0.12, '#6f6a60'], 'salt-flat': [0.08, '#cfcac0'],
  };
  const clearGround = (x: number, z: number, biome: InfiniteBiomeKind) =>
    !(grassHub && Math.hypot(x - grassHub.x, z - grassHub.z) < grassHub.radius) && !(fringeTaken.size && fringeTaken.has(fringeCell(x, z))) && getTerrainDamageOffset(x, z) === 0
    && !isNearAnyRoadInChunk(x, z, Math.round(x / CHUNK_SIZE), Math.round(z / CHUNK_SIZE), biome === 'suburbs', 11.5);
  const stoneTint = new THREE.Color();
  const stones = new GrassField(uniforms, (x, z, color) => {
    const biome = sampleInfiniteBiome(x, z), spec = STONES[biome];
    if (!spec || !clearGround(x, z, biome)) return null;
    const y = sampleInfiniteGroundHeight(x, z);
    // They gather where the ground is bare or falls away.
    const patch = valueNoise2D(x * 0.11 - 6.3, z * 0.11 + 2.9);
    color.set(spec[1]).lerp(stoneTint.set('#6e6a63'), valueNoise2D(x * 3.1, z * 3.1) * 0.5);
    return y < 0.2 ? null : { density: spec[0] * THREE.MathUtils.smoothstep(patch, 0.2, 0.7) * 1.6, height: 0.8 + patch * 0.5, y: y - 0.01 };
  }, { grid: 44, spacing: 1.3, geometry: stoneGeometry(), vary: 1.7, material: makeSurface(new THREE.MeshStandardMaterial({ map: textures.mountainRock, normalMap: textures.mountainRockNormal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.94 }), { puddleBias: 0.1 }) });
  const plantGrass: GrassSampler = (x, z, color) => {
    const biome = sampleInfiniteBiome(x, z);
    const spec = GRASS[biome];
    if (!spec || !clearGround(x, z, biome)) return null;
    const y = sampleInfiniteGroundHeight(x, z);
    if (y < 0.5) return null;
    const slope = Math.hypot(sampleInfiniteGroundHeight(x + 1, z) - y, sampleInfiniteGroundHeight(x, z + 1) - y);
    if (slope > 0.75) return null;
    sampleSeamlessTerrainColor(x, z, y, slope, color);
    if (biome === 'desert' || biome === 'badlands-mesa') color.set('#8a8a5c');
    // Meadow patches: thick in places, worn thin in others.
    const patch = valueNoise2D(x * 0.07 + 3.1, z * 0.07 - 8.4);
    return { density: spec[0] * THREE.MathUtils.smoothstep(patch, 0.02, 0.34), height: spec[1] * (0.65 + patch * 0.7), y };
  };
  // Fine bent blades underfoot, broader and simpler ones from there out.
  const grass = new GrassField(uniforms, plantGrass, { grid: 60, spacing: 0.42, geometry: tuftGeometry(15, 2, 0.0075, 0.34) });
  const farGrass = new GrassField(uniforms, plantGrass, { grid: 92, spacing: 0.98, geometry: tuftGeometry(14, 1, 0.017, 0.72), hollow: 11 });
  for (const { mesh } of [grass, farGrass, stones]) {
    group.add(mesh);
    manageInstances(mesh, { maxDistance: 60 });
  }
  let grassGround = 0;
  /** Share of the usual number of people who are out, by the hour. */
  let outdoors = 1;

  const update = (
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    activeHubRoads: RoadLaneSpec[] = [],
    viewerY = 0,
    dt = 1 / 72,
    activeHubBuildings: readonly Footprint[] = []
  ) => {
    const isNaturalTerrainHub =
      activeHubId === 'grand-canyon' ||
      activeHubId === 'swiss-alps' ||
      activeHubId === 'great-wall' ||
      activeHubId === 'giza';
    // Hide horizon guide threads within 2,400m so ZERO orange beams ever loom behind landmarks!
    const beaconSqCutoff = 2400 * 2400;
    let beacons = 0;
    for (const { worldOrigin: [x, z] } of DESTINATIONS) {
      const dx = worldX - x;
      const dz = worldZ - z;
      if (dx * dx + dz * dz <= beaconSqCutoff) continue;
      regionBeacons.setMatrixAt(beacons++, beaconMatrix.makeTranslation(x, 340, z));
    }
    regionBeacons.count = beacons;
    regionBeacons.instanceMatrix.needsUpdate = true;

    grassHub = activeHubOrigin ? { x: activeHubOrigin[0], z: activeHubOrigin[1], radius: isNaturalTerrainHub ? 1100 : 1085 } : null;
    if (viewerY < 400) grassGround = sampleInfiniteGroundHeight(worldX, worldZ);
    for (const field of [grass, farGrass, stones]) field.update(worldX, worldZ, viewerY - grassGround);

    const pcx = Math.round(worldX / CHUNK_SIZE);
    const pcz = Math.round(worldZ / CHUNK_SIZE);
    const hubKey =
      activeHubId && activeHubOrigin ? `${activeHubId}:${activeHubOrigin[0]},${activeHubOrigin[1]}` : 'none';
    if (hubKey !== roadConnectorHubKey) {
      rebuildCityRoadConnectors(activeHubOrigin, isNaturalTerrainHub ? [] : activeHubRoads, activeHubBuildings);
      roadConnectorHubKey = hubKey;
    }

    const isChunkOwnedByHeroCity = (cx: number, cz: number): boolean => {
      if (!activeHubOrigin || isNaturalTerrainHub) return false;
      return isCityTerrainChunkOwned(
        cx,
        cz,
        activeHubOrigin[0],
        activeHubOrigin[1],
        CHUNK_SIZE,
        HERO_CITY_CORE_RADIUS
      );
    };

    if (pcx !== lastPlayerCx || pcz !== lastPlayerCz || hubKey !== lastHubKey) {
      const teleported =
        Number.isNaN(lastPlayerCx) ||
        Math.abs(pcx - lastPlayerCx) > 3 ||
        Math.abs(pcz - lastPlayerCz) > 3 ||
        hubKey !== lastHubKey;
      lastPlayerCx = pcx;
      lastPlayerCz = pcz;
      lastHubKey = hubKey;

      for (const [key, ch] of chunks.entries()) {
        const dx = Math.abs(ch.cx - pcx);
        const dz = Math.abs(ch.cz - pcz);
        const coveredByHero = isChunkOwnedByHeroCity(ch.cx, ch.cz);

        if (dx > EVICT_RADIUS || dz > EVICT_RADIUS || coveredByHero) {
          disposeChunk(ch);
          chunks.delete(key);
          portalsDirty = true;
        }
      }

      pendingChunks.length = 0;
      for (let ox = -STREAM_RADIUS; ox <= STREAM_RADIUS; ox++) {
        for (let oz = -STREAM_RADIUS; oz <= STREAM_RADIUS; oz++) {
          const cx = pcx + ox;
          const cz = pcz + oz;
          const key = `${cx},${cz}`;
          if (isChunkOwnedByHeroCity(cx, cz)) continue;
          const distSq = ox * ox + oz * oz;
          const detailScale = distSq <= 2 ? 1 : distSq <= 8 ? 0.78 : 0.56;
          // A coarser chunk stays visible until its replacement is ready.
          const existing = chunks.get(key);
          if (existing && existing.detailScale + 0.01 >= detailScale) continue;
          if ((!initialSpawnBuilt || teleported) && ox === 0 && oz === 0) {
            // Build only the player's current chunk synchronously. Building the full 3x3
            // spawn/teleport ring here can create a large single-frame CPU and GPU-upload
            // spike on standalone VR hardware. Neighbour chunks are streamed below.
            buildChunkNow(cx, cz);
          } else {
            pendingChunks.push({ cx, cz, key, distSq, detailScale });
          }
        }
      }
      pendingChunks.sort((a, b) => a.distSq - b.distSq);
      initialSpawnBuilt = true;
    }

    // Nearby chunks come first; the horizon fills in with whatever time is left.
    distantTerrain.update(
      pcx,
      pcz,
      (cx, cz) => chunks.has(`${cx},${cz}`) || isChunkOwnedByHeroCity(cx, cz),
      pendingChunks.length > 12 ? 0.6 : 1.5
    );

    // Spend a few milliseconds per frame on streaming, resuming part-built chunks.
    const deadline = performance.now() + 3;
    do {
      if (!activeBuild) {
        const next = pendingChunks.shift();
        if (!next) break;
        if (isChunkOwnedByHeroCity(next.cx, next.cz)) continue;
        activeBuild = { key: next.key, steps: buildChunkSteps(next.cx, next.cz, next.detailScale) };
      }
      const step = activeBuild.steps.next();
      if (step.done) {
        const { cx, cz } = step.value;
        activeBuild = null;
        if (Math.abs(cx - pcx) > EVICT_RADIUS || Math.abs(cz - pcz) > EVICT_RADIUS || isChunkOwnedByHeroCity(cx, cz)) disposeChunk(step.value);
        else installChunk(step.value);
      }
    } while (performance.now() < deadline);

    for (const chunk of chunks.values()) chunk.batcher?.update(1 / 72);
    crowd.begin(worldX, worldZ, outdoors, Math.min(dt, 0.05));
    for (const chunk of chunks.values()) {
      if (Math.abs(chunk.cx * CHUNK_SIZE - worldX) < 300 && Math.abs(chunk.cz * CHUNK_SIZE - worldZ) < 300) crowd.walk(chunk.walkers, Math.min(dt, 0.05));
    }
    crowd.end();
    if (fringe) fringe.update(localViewer.set(worldX, viewerY, worldZ).sub(fringe.group.position));
    let urban = 0;
    for (const chunk of chunks.values()) if (chunk.architecture) urban++;
    let turn = urban ? architectureCursor++ % urban : -1;
    for (const chunk of chunks.values()) {
      if (!chunk.architecture || turn-- !== 0) continue;
      localViewer.set(worldX, viewerY, worldZ).sub(chunk.architecture!.group.position);
      chunk.architecture!.update(localViewer);
    }

    const biome = sampleInfiniteBiome(worldX, worldZ);
    const groundHeight = sampleInfiniteGroundHeight(worldX, worldZ);
    return { biomeName: BIOME_LABELS[biome], biomeKind: biome, groundHeight };
  };

  const laneTaken = (i: number): boolean => {
    const c = wildCars[i];
    return wildCars.some((o, j) => j !== i && o.visible && o.axis === c.axis && o.corridorIdx === c.corridorIdx && o.dir === c.dir && Math.abs(o.pos - c.pos) < 14);
  };

  // Surroundings-Aware AI Traffic driving continuously on wild countryside highways & winding mountain pathways!
  const updateTraffic = (
    _elapsed: number,
    dt: number,
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    volume = 1
  ) => {
    const safeDt = Math.min(dt, 0.05);
    const isNaturalHub =
      activeHubId === 'grand-canyon' ||
      activeHubId === 'swiss-alps' ||
      activeHubId === 'great-wall' ||
      activeHubId === 'giza';

    const nearestEvenChunk = (coord: number) => Math.round(coord / (CHUNK_SIZE * 2)) * 2;
    const baseCx = nearestEvenChunk(worldX);
    const baseCz = nearestEvenChunk(worldZ);

    const { country } = findNearestWorldDestination(worldX, worldZ).dest;
    const slide = (mesh: THREE.InstancedMesh, first: number, n: number, x: number, y: number, z: number) => {
      const m = mesh.instanceMatrix.array;
      for (let k = first; k < first + n; k++) {
        m[k * 16 + 12] += x;
        m[k * 16 + 13] += y;
        m[k * 16 + 14] += z;
      }
    };
    wildShadows.begin();
    outdoors = volume;
    for (let i = 0; i < WILD_CAR_COUNT; i++) {
      const c = wildCars[i];
      const roadLine = c.corridorIdx * CHUNK_SIZE;
      // Re-anchor car smoothly to a nearby highway corridor if the player flew far away
      const curX = c.axis === 'z' ? roadLine : c.pos;
      const curZ = c.axis === 'z' ? c.pos : roadLine;
      if (Math.abs(curX - worldX) > 780 || Math.abs(curZ - worldZ) > 780 || !c.visible) {
        const ringOff = ((i % 3) - 1) * 2;
        c.corridorIdx = (c.axis === 'z' ? baseCx : baseCz) + ringOff;
        c.pos = (c.axis === 'z' ? worldZ : worldX) + ((i * 73) % 900) - 450;
        for (let tries = 0; tries < 12 && laneTaken(i); tries++) c.pos += 16;
        c.visible = true;
        c.country = country;
      }
      const laneOff = laneSide(c.country, c.axis, c.dir) * 2.5;

      const activeRoadLine = c.corridorIdx * CHUNK_SIZE;
      const latCenter = getGlobalCorridorOffset(c.pos, c.corridorIdx);
      const wx = c.axis === 'z' ? activeRoadLine + latCenter + laneOff : c.pos;
      const wz = c.axis === 'z' ? c.pos : activeRoadLine + latCenter + laneOff;
      const simulationInterval = getWorldSimulationInterval(Math.hypot(wx - worldX, wz - worldZ));
      c.simulationAccumulator = Math.min(0.25, c.simulationAccumulator + safeDt);
      if (simulationInterval > 0 && c.simulationAccumulator < simulationInterval) {
        // Between thoughts a distant car rolls straight on instead of stepping.
        if (c.shown) {
          const run = c.speed * safeDt, x = Math.sin(c.lastYaw) * run, y = c.lastRise * run, z = Math.cos(c.lastYaw) * run;
          for (const mesh of [wChassisInst, wCabinInst, wHeadInst, wTailInst, wildBeams]) slide(mesh, i, 1, x, y, z);
          slide(wWheelInst, i * 4, 4, x, y, z);
          c.lastX += x;
          c.lastY += y;
          c.lastZ += z;
          wildShadows.add(c.lastX, c.lastY - 0.85, c.lastZ, c.lastYaw, c.width * 0.5, c.length * 0.49, c.height * 1.25);
        }
        continue;
      }
      const carDt = c.simulationAccumulator;
      c.simulationAccumulator = 0;

      const biome = sampleInfiniteBiome(wx, wz);
      // Hide inside the active authored city core, where its own traffic simulation runs.
      const trafficRegion = sampleUrbanRegion(wx, wz, urbanRegionScratch);
      const inHeroFlatCore =
        !isNaturalHub &&
        activeHubOrigin !== null &&
        trafficRegion.coreDensity > 0.96;

      const offRoad = !highwayExistsAt(wx, wz, c.axis);
      const unbuilt = !chunks.has(`${Math.round(wx / CHUNK_SIZE)},${Math.round(wz / CHUNK_SIZE)}`);
      const garaged = (i * 0.618034) % 1 >= volume;
      c.shown = !(c.hijacked || inHeroFlatCore || offRoad || unbuilt || garaged);
      if (!c.shown) {
        // Hide hijacked, off-road/ocean or inside hero core and gently turn around if hitting shoreline!
        if (offRoad && !c.hijacked && !inHeroFlatCore) {
          c.dir = c.dir === 1 ? -1 : 1;
          c.pos += c.dir * 22;
          for (let tries = 0; tries < 6 && laneTaken(i); tries++) c.pos += c.dir * 16;
        }
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        wChassisInst.setMatrixAt(i, dummy.matrix);
        wCabinInst.setMatrixAt(i, dummy.matrix);
        wHeadInst.setMatrixAt(i, dummy.matrix);
        wTailInst.setMatrixAt(i, dummy.matrix);
        wildBeams.setMatrixAt(i, dummy.matrix);
        for (let k = 0; k < 4; k++) wWheelInst.setMatrixAt(i * 4 + k, dummy.matrix);
        continue;
      }

      // Surroundings Awareness: check ahead for water shoreline OR slower wild cars in same lane!
      const terrainSpeed = biome === 'mountains' || biome === 'canyon' ? c.maxSpeed * 0.68 : c.maxSpeed;
      // Ease highway traffic down as it enters denser urban districts; the active
      // hero city handles its own local traffic inside the high-density core.
      let targetSpeed = THREE.MathUtils.lerp(terrainSpeed, terrainSpeed * 0.58, trafficRegion.roadDensity);
      const lookAlong = c.pos + c.dir * 22;
      const lookLat = getGlobalCorridorOffset(lookAlong, c.corridorIdx);
      const lookX = c.axis === 'z' ? activeRoadLine + lookLat + laneOff : lookAlong;
      const lookZ = c.axis === 'z' ? lookAlong : activeRoadLine + lookLat + laneOff;
      if (!highwayExistsAt(lookX, lookZ, c.axis)) {
        c.dir = c.dir === 1 ? -1 : 1;
        c.speed = 3.0;
      }

      for (let j = 0; j < WILD_CAR_COUNT; j++) {
        if (j === i) continue;
        const other = wildCars[j];
        if (other.axis !== c.axis) {
          // At a crossroads whoever is nearer the crossing goes first.
          if (!c.shown || !other.shown || Math.abs(other.lastY - c.lastY) > 3) continue;
          const mine = (c.axis === 'z' ? other.lastZ - c.lastZ : other.lastX - c.lastX) * c.dir;
          const theirs = (c.axis === 'z' ? c.lastX - other.lastX : c.lastZ - other.lastZ) * other.dir;
          if (mine > 4 && mine < 20 && theirs > -7 && theirs < 24 && (theirs < mine || (theirs === mine && j < i))) targetSpeed = mine < 10 ? 0 : Math.min(targetSpeed, 5);
          continue;
        }
        if (other.corridorIdx !== c.corridorIdx || other.dir !== c.dir) continue;
        const delta = (other.pos - c.pos) * c.dir;
        if ((delta > 0 || (delta === 0 && j < i)) && delta < 24) {
          targetSpeed = Math.min(targetSpeed, delta < 11.0 ? 0 : other.speed * 0.8);
        }
      }

      c.speed = THREE.MathUtils.damp(c.speed, targetSpeed, 4.5, carDt);
      c.pos += c.speed * c.dir * carDt;

      // Sample exact road curve & deck elevation (front/rear axles) so tires ride cleanly ON TOP of asphalt!
      const step = 2.4;
      const aheadWorldAlong = c.pos + c.dir * step;
      const behindWorldAlong = c.pos - c.dir * step;
      const latAhead = getGlobalCorridorOffset(aheadWorldAlong, c.corridorIdx);
      const latBehind = getGlobalCorridorOffset(behindWorldAlong, c.corridorIdx);

      const ax = c.axis === 'z' ? activeRoadLine + latAhead + laneOff : aheadWorldAlong;
      const az = c.axis === 'z' ? aheadWorldAlong : activeRoadLine + latAhead + laneOff;
      const bx = c.axis === 'z' ? activeRoadLine + latBehind + laneOff : behindWorldAlong;
      const bz = c.axis === 'z' ? behindWorldAlong : activeRoadLine + latBehind + laneOff;

      const axisLift = c.axis === 'z' ? 0.03 : 0.0;
      const hDeckCenter = sampleRoadDeckHeight(wx, wz) + axisLift;
      const hAhead = sampleRoadDeckHeight(ax, az) + axisLift;
      const hBehind = sampleRoadDeckHeight(bx, bz) + axisLift;
      const cy = Math.max(hDeckCenter, (hAhead + hBehind) * 0.5);

      const dxf = ax - bx;
      const dzf = az - bz;
      const horiz = Math.hypot(dxf, dzf) || 1;
      const yaw = Math.atan2(dxf, dzf);
      const pitch = THREE.MathUtils.clamp(-Math.atan2(hAhead - hBehind, horiz), -0.45, 0.45);
      c.lastX = wx;
      c.lastY = cy + 0.85;
      c.lastZ = wz;
      c.lastYaw = yaw;
      c.lastRise = -Math.sin(pitch);

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const sinP = Math.sin(pitch);
      const cosP = Math.cos(pitch);
      const fwdX = sinY * cosP;
      const fwdY = -sinP;
      const fwdZ = cosY * cosP;
      const upX = sinY * sinP;
      const upY = cosP;
      const upZ = cosY * sinP;
      const rightX = cosY;
      const rightZ = -sinY;

      // Exact flush-seated chassis & greenhouse cabin (chassis profile Y: 0..1, cabin Y: -0.04..0.96 -> ZERO gap!)
      const chassisBaseY = 0.17;
      dummy.position.set(wx + upX * chassisBaseY, cy + upY * chassisBaseY, wz + upZ * chassisBaseY);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(c.width, c.height, c.length);
      dummy.updateMatrix();
      wChassisInst.setMatrixAt(i, dummy.matrix);

      const style = cabinStyle('sedan', i);
      const cabH = c.height * style.height;
      const cabBaseY = chassisBaseY + c.height * 0.72;
      const cabBack = c.length * style.shift;
      dummy.position.set(
        wx + upX * cabBaseY + fwdX * cabBack,
        cy + upY * cabBaseY + fwdY * cabBack,
        wz + upZ * cabBaseY + fwdZ * cabBack
      );
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(c.width * 0.88, cabH, c.length * style.length);
      dummy.updateMatrix();
      wCabinInst.setMatrixAt(i, dummy.matrix);

      const halfL = c.length * 0.5 + 0.03;
      dummy.position.set(wx + upX * 0.68 + fwdX * halfL, cy + upY * 0.68 + fwdY * halfL, wz + upZ * 0.68 + fwdZ * halfL);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(c.width, 1, 1);
      dummy.updateMatrix();
      wHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(wx + upX * 0.72 - fwdX * halfL, cy + upY * 0.72 - fwdY * halfL, wz + upZ * 0.72 - fwdZ * halfL);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(c.width, 1, 1);
      dummy.updateMatrix();
      wTailInst.setMatrixAt(i, dummy.matrix);
      wildShadows.add(wx, cy, wz, yaw, c.width * 0.5, c.length * 0.49, c.height * 1.25);
      dummy.position.set(wx + fwdX * halfL, cy + fwdY * halfL, wz + fwdZ * halfL);
      dummy.scale.set(5.6, 1, 17);
      dummy.updateMatrix();
      wildBeams.setMatrixAt(i, dummy.matrix);

      const wb = c.length * 0.31;
      const th = c.width * 0.41;
      let wi = i * 4;
      for (const lz of [-wb, wb]) {
        for (const lx of [-th, th]) {
          dummy.position.set(
            wx + rightX * lx + upX * 0.36 + fwdX * lz,
            cy + upY * 0.36 + fwdY * lz,
            wz + rightZ * lx + upZ * 0.36 + fwdZ * lz
          );
          dummy.rotation.set(pitch + (c.pos * c.dir) / 0.36, yaw, 0, 'YXZ');
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          wWheelInst.setMatrixAt(wi++, dummy.matrix);
        }
      }
    }

    wChassisInst.instanceMatrix.needsUpdate = true;
    wCabinInst.instanceMatrix.needsUpdate = true;
    wHeadInst.instanceMatrix.needsUpdate = true;
    wTailInst.instanceMatrix.needsUpdate = true;
    wWheelInst.instanceMatrix.needsUpdate = true;
    wildShadows.end();
    wildBeams.visible = isMoverNight();
    wildBeams.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    distantTerrain.dispose();
    worldDetails.dispose();
    for (const ch of chunks.values()) {
      disposeChunk(ch);
    }
    chunks.clear();
    clearFringe();
    organicTrees.dispose();
    boulderGeo.dispose();
    icebergGeo.dispose();
    thicketGeo.dispose();
    unitBox.dispose();
    hayCylGeo.dispose();
    lavaPoolGeo.dispose();
    mountainRoadMat.dispose();
    wildHighwayMat.dispose();
    embankmentMat.dispose();
    pierMat.dispose();
    guardrailMat.dispose();
    beachSandMat.dispose();
    beachUmbMat.dispose();
    wChassisGeo.dispose();
    wCabinGeo.dispose();
    wLampGeo.dispose();
    wWheelGeo.dispose();
    wChassisMat.dispose();
    wCabinMat.dispose();
    wHeadMat.dispose();
    wTailMat.dispose();
    wWheelMat.dispose();
    wildShadows.dispose();
    wildBeams.geometry.dispose();
    (wildBeams.material as THREE.Material).dispose();
    parkBenchGeo.dispose();
    hydrantGeo.dispose();
    lampPoleGeo.dispose();
    lampBulbGeo.dispose();
    parkedCarGeo.dispose();
    crowd.dispose();
    lampPoleMat.dispose();
    lampGlowMat.dispose();
    hydrantMat.dispose();
    benchMat.dispose();
    Object.values(sharedMats).forEach((m) => m.dispose());
    for (const field of [grass, farGrass, stones]) field.dispose();
    regionBeacons.geometry.dispose();
    regionBeacons.dispose();
  };

  const _zeroMat = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);

  const hijackNearestWorldProp = (
    worldOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxRange: number,
    cars?: 'take' | 'look'
  ): GrabbableEntitySpec | null => {
    let bestScore = Infinity;
    let bestWildCarIdx = -1;
    let bestItem: ChunkGrabbableItem | null = null;

    const evalScore = (ex: number, ey: number, ez: number, radius: number): number => {
      const dx = ex - worldOrigin.x;
      const dy = ey - worldOrigin.y;
      const dz = ez - worldOrigin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxRange) return Infinity;
      const proj = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
      if (proj < -radius * 1.5) return Infinity;
      const clamped = Math.max(0, proj);
      const px = dx - rayDir.x * clamped;
      const py = dy - rayDir.y * clamped;
      const pz = dz - rayDir.z * clamped;
      const perp = Math.hypot(px, py, pz);
      const coneMax = Math.max(radius * 2.2, 4.5 + clamped * 0.16);
      if (perp > coneMax) return Infinity;
      return perp * 1.9 + dist * 0.28;
    };

    for (let i = 0; i < wildCars.length; i++) {
      const c = wildCars[i];
      if (!c.visible || c.hijacked) continue;
      const score = evalScore(c.lastX, c.lastY, c.lastZ, 2.6);
      if (score < bestScore) {
        bestScore = score;
        bestWildCarIdx = i;
        bestItem = null;
      }
    }

    if (!cars) for (const ch of chunks.values()) {
      const cxWorld = ch.cx * CHUNK_SIZE;
      const czWorld = ch.cz * CHUNK_SIZE;
      if (
        Math.abs(cxWorld - worldOrigin.x) > CHUNK_SIZE + maxRange ||
        Math.abs(czWorld - worldOrigin.z) > CHUNK_SIZE + maxRange
      ) {
        continue;
      }
      for (let i = 0; i < ch.grabbables.length; i++) {
        const g = ch.grabbables[i];
        if (g.hijacked) continue;
        const score = evalScore(g.x, g.y, g.z, g.radius);
        if (score < bestScore) {
          bestScore = score;
          bestItem = g;
          bestWildCarIdx = -1;
        }
      }
    }

    if (bestWildCarIdx >= 0) {
      const c = wildCars[bestWildCarIdx];
      if (cars !== 'look') c.hijacked = true;
      return {
        kind: 'car',
        label: c.isSUV ? 'Highway SUV' : 'Highway Sedan',
        x: c.lastX,
        y: c.lastY,
        z: c.lastZ,
        yaw: c.lastYaw,
        scaleX: c.width,
        scaleY: c.height,
        scaleZ: c.length,
        colorHex: c.paintHex,
        accentHex: '#172538',
        mass: c.isSUV ? 4.2 : 3.0,
        organic: false,
        subKind: c.isSUV ? 'suv' : 'sedan',
      };
    }

    if (bestItem) {
      bestItem.hijacked = true;
      if (bestItem.primaryMesh) {
        bestItem.savedPrimary = new THREE.Matrix4();
        bestItem.primaryMesh.getMatrixAt(bestItem.instanceIdx, bestItem.savedPrimary);
        bestItem.primaryMesh.setMatrixAt(bestItem.instanceIdx, _zeroMat);
        bestItem.primaryMesh.instanceMatrix.needsUpdate = true;
      }

      if (bestItem.secondaryMesh) {
        bestItem.savedSecondary = new THREE.Matrix4();
        bestItem.secondaryMesh.getMatrixAt(bestItem.instanceIdx, bestItem.savedSecondary);
        bestItem.secondaryMesh.setMatrixAt(bestItem.instanceIdx, _zeroMat);
        bestItem.secondaryMesh.instanceMatrix.needsUpdate = true;
      }

      return {
        kind: bestItem.kind,
        label: bestItem.label,
        x: bestItem.x,
        y: bestItem.y,
        z: bestItem.z,
        yaw: bestItem.yaw,
        scaleX: bestItem.scaleX,
        scaleY: bestItem.scaleY,
        scaleZ: bestItem.scaleZ,
        colorHex: bestItem.colorHex,
        accentHex: bestItem.accentHex,
        mass: bestItem.mass,
        organic: bestItem.organic,
        subKind: bestItem.subKind,
      };
    }

    return null;
  };

  const restoreAllHijackedProps = () => {
    for (let i = 0; i < wildCars.length; i++) {
      wildCars[i].hijacked = false;
    }
    for (const ch of chunks.values()) {
      for (let i = 0; i < ch.grabbables.length; i++) {
        const g = ch.grabbables[i];
        if (!g.hijacked) continue;
        g.hijacked = false;
        if (g.primaryMesh && g.savedPrimary) {
          g.primaryMesh.setMatrixAt(g.instanceIdx, g.savedPrimary);
          g.primaryMesh.instanceMatrix.needsUpdate = true;
          g.savedPrimary = undefined;
        }
        if (g.secondaryMesh && g.savedSecondary) {
          g.secondaryMesh.setMatrixAt(g.instanceIdx, g.savedSecondary);
          g.secondaryMesh.instanceMatrix.needsUpdate = true;
          g.savedSecondary = undefined;
        }
      }
    }
  };

  return {
    group,
    roadCentre: (_axis: 'x' | 'z', corridor: number, along: number) => corridor * CHUNK_SIZE + getGlobalCorridorOffset(along, corridor),
    setGrassEnabled: (enabled) => { farGrass.enabled = enabled; },
    update,
    updateTraffic,
    getGroundHeightAt: (x, z) => Math.max(sampleInfiniteGroundHeight(x, z), landHeightAt(x, z)),
    damageTerrainAt,
    resetTerrainDamage,
    getActivePortals,
    hijackNearestWorldProp,
    restoreAllHijackedProps,
    dispose,
  };
}

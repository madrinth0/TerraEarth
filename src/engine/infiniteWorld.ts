import * as THREE from 'three';
import { composeWatershedNetwork, getWorldSimulationInterval } from './worldSystems';
import { DESTINATIONS } from '../data/destinations';
import type { DestinationId } from '../types';
import { computeStructuralEnvelope } from './architecture';
import {
  buildDualLampGeo,
  buildSculptedCabinGeo,
  buildSculptedChassisGeo,
  type RoadLaneSpec,
} from './livingCity';
import {
  createFireHydrantGeo,
  createImperfectBuildingArchetypes,
  createOrganicTreeGeometries,
  createParkBenchGeo,
  perturbGeometryWatertight,
} from './organicGeometry';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { applyWorldQualityPass } from './qualityOverhaul';
import { createRealWorldVenue, type RealWorldVenueKind } from './realWorldPlaces';
import {
  applyUrbanFidelityShader,
  applyWeatherSurfaceShader,
  type UrbanShaderUniforms,
} from './urbanShader';
import type { GrabbableEntityKind, GrabbableEntitySpec } from './godModeEffects';
import { createWorldDetailKit, type FacadeBuildingSpec } from './worldDetail';
import { createTerrainCrater, getTerrainDamageOffset } from './terrainDamage';
import { CITY_TEMPLATE_RADIUS, createUrbanRegionSample, isCityTerrainChunkOwned, sampleUrbanRegion } from './worldRegions';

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
  triggerRadius: number;
  seed: number;
}

export interface InfiniteWorldHandle {
  group: THREE.Group;
  update: (
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    activeHubRoads?: RoadLaneSpec[]
  ) => { biomeName: string; biomeKind: InfiniteBiomeKind; groundHeight: number };
  updateTraffic: (
    elapsed: number,
    dt: number,
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null
  ) => void;
  getGroundHeightAt: (worldX: number, worldZ: number) => number;
  damageTerrainAt: (worldX: number, worldZ: number, radius: number, depth: number, seed?: number) => void;
  getActivePortals: () => ProceduralChunkPortal[];
  hijackNearestWorldProp: (
    worldOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxRange: number
  ) => GrabbableEntitySpec | null;
  restoreAllHijackedProps: () => void;
  dispose: () => void;
}

export const INFINITE_WORLD_CHUNK_SIZE = 320;
const CHUNK_SIZE = INFINITE_WORLD_CHUNK_SIZE;
const STREAM_RADIUS = 2; // 5x5 chunks around camera (~1,600m span, ~2x fewer draw calls than 7x7)
const EVICT_RADIUS = 3;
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
export function getGrandCanyonHeightAt(localX: number, localZ: number): number {
  const riverX =
    Math.sin(localZ * 0.0032) * 245 +
    Math.cos(localZ * 0.0074) * 72 +
    Math.sin(localZ * 0.0011) * 320;
  const distFromMain = Math.abs(localX - riverX);

  const sideZ = Math.round(localZ / 1650) * 1650 + Math.sin(localX * 0.0035) * 180;
  const distFromSide = Math.abs(localZ - sideZ) + (distFromMain < 140 ? 999 : 0);
  const distFromGorge = Math.min(distFromMain, distFromSide * 1.15);

  const ridgeNoise =
    Math.sin(localX * 0.0068 + localZ * 0.0049) * 28 +
    Math.cos(localX * 0.014 - localZ * 0.011) * 14 +
    Math.sin(localX * 0.029 + localZ * 0.023) * 6;

  const rawWall = THREE.MathUtils.smoothstep(distFromGorge, 38, 410) * 218;
  const stepped =
    Math.floor(rawWall / 28) * 28 + THREE.MathUtils.smoothstep(rawWall % 28, 6, 22) * 28;

  const butte =
    Math.max(0, Math.sin(localX * 0.0075) * Math.cos(localZ * 0.0068)) *
    78 *
    THREE.MathUtils.smoothstep(distFromGorge, 80, 185);

  const riverBed = 6.0;
  return Math.max(
    riverBed,
    riverBed + stepped + butte + ridgeNoise * THREE.MathUtils.smoothstep(distFromGorge, 30, 140)
  );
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

const CANYON_ORIGIN = DESTINATIONS.find((d) => d.id === 'grand-canyon')?.worldOrigin ?? [-3800, 2800];
const GIZA_ORIGIN = DESTINATIONS.find((d) => d.id === 'giza')?.worldOrigin ?? [4200, 6200];
const RIO_ORIGIN = DESTINATIONS.find((d) => d.id === 'rio')?.worldOrigin ?? [-600, 5600];
const ALPS_ORIGIN = DESTINATIONS.find((d) => d.id === 'swiss-alps')?.worldOrigin ?? [7600, -1800];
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
  const organicDistance = (dx: number, dz: number) => Math.hypot(dx, dz) + biomeEdgeWarp;
  if (organicDistance(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]) < 2350) return 'canyon';
  if (organicDistance(worldX - GIZA_ORIGIN[0], worldZ - GIZA_ORIGIN[1]) < 2150) return 'desert';

  const urbanRegion = sampleUrbanRegion(worldX, worldZ, urbanRegionScratch);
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

export function sampleInfiniteGroundHeight(worldX: number, worldZ: number): number {
  // 1. Base continuous procedural Earth topography (multi-octave ridged mountains + rolling valleys + atolls)
  const continental = fbm2D(worldX * 0.0002 + 11.3, worldZ * 0.0002 - 7.1, 3);
  const heat = fbm2D(worldX * 0.00017 - 34.7, worldZ * 0.00017 + 19.2, 2);
  const urban = fbm2D(worldX * 0.0004 + 82.1, worldZ * 0.0004 + 53.4, 2);

  // Smooth ocean floor -> coral atoll ring -> shoreline -> inland transition
  const landMask = THREE.MathUtils.smoothstep(continental, 0.25, 0.37);
  const islandNoise = fbm2D(worldX * 0.0018, worldZ * 0.0018, 3);
  const oceanBase = -8.5 + Math.max(0, islandNoise - 0.58) * 54;

  // Multi-octave rolling hills + ridged tectonic alpine peaks & stepped mesa plateaus
  const roll = fbm2D(worldX * 0.00125 + 4.1, worldZ * 0.00125 - 2.7, 3);
  const mtnWeight = THREE.MathUtils.smoothstep(continental, 0.65, 0.79);
  const ridgeNoise = ridgedFbm2D(worldX * 0.00085 + 5, worldZ * 0.00085 - 9, 4);
  const ridgeH = Math.pow(Math.max(0, ridgeNoise - 0.18), 1.55) * 285;
  const moisture = fbm2D(worldX * 0.00019 + 47.9, worldZ * 0.00019 - 28.6, 2);
  const tectonicUplift = sampleTectonicUplift(worldX, worldZ, continental);
  const drainageIncision = sampleDrainageIncision(worldX, worldZ, moisture);

  // Urban valleys gently flatten toward 2.2m dry elevation so procedural suburbs/megacities never sit below water
  const urbanRegion = sampleUrbanRegion(worldX, worldZ, urbanRegionScratch);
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
  h -= drainageIncision * drainageWeight;
  h = THREE.MathUtils.lerp(h, 2.2, urbanFlat * 0.92);

  // Fine-scale geomorphology: broad heightfields alone look airbrushed at
  // flight altitude. Add two continuous, world-space erosion bands for
  // broken foothills, rocky shoulders and subtle ground undulation. The
  // urban mask keeps roads, runways and city pads stable.
  const surfaceGrain = fbm2D(worldX * 0.0091 + 18.7, worldZ * 0.0091 - 36.2, 3);
  const talusGrain = ridgedFbm2D(worldX * 0.021 + 7.4, worldZ * 0.021 - 13.8, 2);
  const reliefMask = landMask * (1 - urbanFlat * 0.985);
  const foothillRelief = THREE.MathUtils.smoothstep(continental, 0.48, 0.72);
  h += ((surfaceGrain - 0.5) * 2.1 + (talusGrain - 0.5) * 1.25 * (0.35 + foothillRelief)) * reliefMask;

  // 2. Smoothly blend each hero region's signature terrain over a generous 650m transition skirt!
  const dCanyon = Math.hypot(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]);
  if (dCanyon < 2650) {
    const w = 1 - THREE.MathUtils.smoothstep(dCanyon, 1850, 2650);
    h = THREE.MathUtils.lerp(h, getGrandCanyonHeightAt(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]), w);
  }

  const dGiza = Math.hypot(worldX - GIZA_ORIGIN[0], worldZ - GIZA_ORIGIN[1]);
  if (dGiza < 2450) {
    const w = 1 - THREE.MathUtils.smoothstep(dGiza, 1650, 2450);
    h = THREE.MathUtils.lerp(h, getGizaDesertHeightAt(worldX - GIZA_ORIGIN[0], worldZ - GIZA_ORIGIN[1]), w);
  }

  const dAlps = Math.hypot(worldX - ALPS_ORIGIN[0], worldZ - ALPS_ORIGIN[1]);
  if (dAlps < 2450) {
    const w = 1 - THREE.MathUtils.smoothstep(dAlps, 1650, 2450);
    h = THREE.MathUtils.lerp(h, getAlpineMountainHeightAt(worldX - ALPS_ORIGIN[0], worldZ - ALPS_ORIGIN[1]), w);
  }

  const dWall = Math.hypot(worldX - WALL_ORIGIN[0], worldZ - WALL_ORIGIN[1]);
  if (dWall < 2450) {
    const w = 1 - THREE.MathUtils.smoothstep(dWall, 1650, 2450);
    h = THREE.MathUtils.lerp(h, getGreatWallHeightAt(worldX - WALL_ORIGIN[0], worldZ - WALL_ORIGIN[1]), w);
  }

  // The same continuous land-use field used by city and chunk generation shapes the city pad
  // and its dry suburban terrace. No separate destination-radius loop can disagree with biome sampling.
  h = THREE.MathUtils.lerp(h, 0, urbanRegion.coreDensity);
  const shelfBlend = urbanRegion.suburbDensity * (1 - urbanRegion.coreDensity);
  if (shelfBlend > 0.001) {
    const dryShelfH = Math.max(h, 2.45);
    h = THREE.MathUtils.lerp(h, dryShelfH, shelfBlend);
  }

  return h + getTerrainDamageOffset(worldX, worldZ);
}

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
  primaryMesh: THREE.InstancedMesh;
  secondaryMesh?: THREE.InstancedMesh;
  instanceIdx: number;
  hijacked: boolean;
  savedPrimary?: THREE.Matrix4;
  savedSecondary?: THREE.Matrix4;
}

interface StreamedChunk {
  key: string;
  cx: number;
  cz: number;
  biome: InfiniteBiomeKind;
  detailScale: number;
  group: THREE.Group;
  disposableGeos: THREE.BufferGeometry[];
  portals: ProceduralChunkPortal[];
  grabbables: ChunkGrabbableItem[];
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
  const damageTerrainAt = (worldX: number, worldZ: number, radius: number, depth: number, seed = Math.floor(Math.abs(worldX * 31 + worldZ * 17))) => {
    const baseY = sampleInfiniteGroundHeight(worldX, worldZ) - getTerrainDamageOffset(worldX, worldZ);
    if (baseY < -1.0) return;
    const crater = createTerrainCrater(worldX, worldZ, baseY + 0.12, radius, depth, seed);
    group.add(crater);
    const reach = Math.max(1, radius + CHUNK_SIZE * 0.72);
    for (const chunk of chunks.values()) {
      const centerX = chunk.cx * CHUNK_SIZE;
      const centerZ = chunk.cz * CHUNK_SIZE;
      if (Math.abs(centerX - worldX) <= reach && Math.abs(centerZ - worldZ) <= reach) {
        refreshTerrainChunk(chunk);
      }
    }
  };

  const archetypes = createImperfectBuildingArchetypes();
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
    opts?: { puddleBias?: number; allowSnow?: boolean; isRoad?: boolean }
  ) => applyWeatherSurfaceShader(mat, uniforms, opts);

  const sharedMats = {
    seamlessTerrain: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.mountainRock,
        normalMap: textures.mountainRockNormal,
        normalScale: new THREE.Vector2(0.34, 0.34),
        vertexColors: true,
        roughness: 0.91,
        metalness: 0.03,
      }),
      { puddleBias: 0.34 }
    ),
    canyonTerrain: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.sandstone,
        normalMap: textures.sandstoneNormal,
        normalScale: new THREE.Vector2(0.42, 0.42),
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.0,
      }),
      { puddleBias: 0.04, allowSnow: false }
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
      color: '#397f9a',
      roughness: 0.2,
      metalness: 0.04,
      transparent: true,
      opacity: 0.78,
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
    sidewalk: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.concrete,
        normalMap: textures.concreteNormal,
        normalScale: new THREE.Vector2(0.18, 0.18),
        color: '#8e96a0',
        roughness: 0.88,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      { puddleBias: 0.58 }
    ),
    towerShaft: makeUrban('#a6b2c0', 0.56),
    podium: makeUrban('#7e8792', 0.2, textures.concrete),
    brick: makeUrban('#b56e57', 0.14, textures.brick),
    sandstoneBldg: makeUrban('#d4be98', 0.18, textures.sandstone),
    stuccoBldg: makeUrban('#dfd8ce', 0.16, textures.stuccoWall),
    barnWood: new THREE.MeshStandardMaterial({ map: textures.brick, normalMap: textures.brickNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#9c362c', roughness: 0.86 }),
    roofMetal: new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      normalMap: textures.corrugatedMetalNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: '#64748b',
      roughness: 0.42,
      metalness: 0.68,
    }),
    hay: new THREE.MeshStandardMaterial({ map: textures.hay, roughness: 0.94 }),
    trunk: new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.42, 0.42), color: '#7a5944', roughness: 0.96 }),
    foliage: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#4c8e45', roughness: 0.94 }),
    jungleFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#2b7d40', roughness: 0.94 }),
    acaciaFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#829c46', roughness: 0.95 }),
    pine: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#336d45', roughness: 0.88 }),
    cherryBlossomFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#f9a8d4', roughness: 0.84 }),
    redwoodFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#245836', roughness: 0.86 }),
    cypressFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: getProceduralNormalMap(textures.foliage), normalScale: new THREE.Vector2(0.18, 0.18), color: '#5c7a3e', roughness: 0.86 }),
    willowFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#5fa348', roughness: 0.85 }),
    fernFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#3b823e', roughness: 0.86 }),
    cactusFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#3d7844', roughness: 0.84 }),
    wildflowerMat: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#ffffff', roughness: 0.82 }),
    fungiMat: new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#ffffff', roughness: 0.78 }),
    adobeHut: new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#c89d70', roughness: 0.93, metalness: 0.02 }),
    beaconLight: new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  unitBox.translate(0, 0.5, 0);
  const hayCylGeo = new THREE.CylinderGeometry(1.4, 1.4, 2.1, 18, 2);
  hayCylGeo.rotateZ(Math.PI / 2);
  const lavaPoolGeo = new THREE.CylinderGeometry(10, 14, 1.4, 9);

  // Rustic mountain pathway gravel/asphalt + highway embankment materials (strong polygonOffset prevents ALL terrain Z-fighting!)
  const mountainRoadMat = makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.asphalt, normalMap: textures.asphaltNormal, normalScale: new THREE.Vector2(0.18, 0.18),
      color: '#787f8a',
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
      color: '#464e59',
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
      color: '#6b675e',
      roughness: 0.94,
    }),
    { puddleBias: 0.25 }
  );
  const guardrailMat = new THREE.MeshStandardMaterial({
    map: textures.metal,
    normalMap: textures.metalNormal,
    normalScale: new THREE.Vector2(0.2, 0.2),
    color: '#b4bcc8',
    roughness: 0.55,
    metalness: 0.52,
  });
  const beachSandMat = new THREE.MeshStandardMaterial({ map: textures.sand, normalMap: textures.sandNormal, normalScale: new THREE.Vector2(0.2, 0.2), color: '#ecd5a4', roughness: 0.92 });
  const beachUmbMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.72 });

  // Continuous global multi-octave winding highway curve — bends, sweeps, & S-turns for miles on end!
  // Smoothly passes through zero at major highway intersections (every 2*CHUNK_SIZE) so N-S & E-W corridors intersect cleanly!
  const getGlobalCorridorOffset = (worldAlong: number, corridorIdx: number): number => {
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
  };

  // Gentle realistic rolling road bumps & dips along country/mountain corridors; crisp flush grade for urban streets
  const sampleRoadDeckHeight = (
    wx: number,
    wz: number,
    worldAlong: number,
    corridorIdx: number,
    isUrban = false
  ): number => {
    const baseH = sampleInfiniteGroundHeight(wx, wz);
    if (isUrban) {
      return baseH + 0.22;
    }
    const bump =
      Math.sin(worldAlong * 0.016 + corridorIdx * 0.9) * 0.45 +
      Math.cos(worldAlong * 0.039 - corridorIdx * 1.4) * 0.18;
    return baseH + 0.48 + Math.max(0, bump);
  };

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
    width: number,
    isMountainPath: boolean,
    startAlong = -CHUNK_SIZE * 0.5,
    endAlong = CHUNK_SIZE * 0.5,
    isUrban = false
  ) => {
    const segs = 28;
    const deckPos: number[] = [];
    const deckNorm: number[] = [];
    const deckUv: number[] = [];
    const deckIdx: number[] = [];

    const skirtPos: number[] = [];
    const skirtNorm: number[] = [];
    const skirtUv: number[] = [];
    const skirtIdx: number[] = [];

    const halfW = width * 0.5;
    const skirtW = isUrban ? halfW + 0.72 : halfW + 2.4;
    const postPositions: Array<{ x: number; y: number; z: number }> = [];
    const pierPositions: Array<{ x: number; yTop: number; z: number }> = [];
    const laneDashSpecs: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    let validRunVerts = 0;
    let prevDeckY = 0;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const alongLocal = THREE.MathUtils.lerp(startAlong, endAlong, t);
      const worldAlong = (axis === 'z' ? wz0 : wx0) + alongLocal;
      const lat = getGlobalCorridorOffset(worldAlong, corridorIdx);
      const cxWorld = axis === 'z' ? wx0 + lat : wx0 + alongLocal;
      const czWorld = axis === 'z' ? wz0 + alongLocal : wz0 + lat;

      const hCenterRaw = sampleInfiniteGroundHeight(cxWorld, czWorld);
      const localBiome = sampleInfiniteBiome(cxWorld, czWorld);

      // True open ocean check (water level is -2.0; urban hubs sit at 0.0..0.3m dry land!)
      // Never stop abruptly on dry plains, and NEVER drape vertical roads down sheer Grand Canyon gorge cliffs!
      const isDeepOcean = hCenterRaw < -1.25;
      const isCanyonCliff = localBiome === 'canyon' && hCenterRaw < 162;

      const stepCheck = (endAlong - startAlong) / segs;
      const aheadAlong = worldAlong + Math.max(8, stepCheck * 0.5);
      const latAhead = getGlobalCorridorOffset(aheadAlong, corridorIdx);
      const axCheck = axis === 'z' ? wx0 + latAhead : aheadAlong;
      const azCheck = axis === 'z' ? aheadAlong : wz0 + latAhead;
      const hAheadRaw = sampleInfiniteGroundHeight(axCheck, azCheck);
      const slopeRatio = Math.abs(hAheadRaw - hCenterRaw) / Math.max(6, Math.abs(aheadAlong - worldAlong));

      if (isDeepOcean || isCanyonCliff || slopeRatio > (localBiome === 'mountains' || localBiome === 'alpine-meadow' || localBiome === 'fjord' ? 0.42 : 0.34)) {
        validRunVerts = 0;
        continue;
      }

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

      // Cross narrow shallow inlets cleanly on an elevated causeway deck (min deck Y = 1.4m above water)
      const isBridgeSpan = hCenterRaw < 0.05;
      const sampledDeck = sampleRoadDeckHeight(cxWorld, czWorld, worldAlong, corridorIdx, isUrban);
      const rawDeck = isBridgeSpan ? Math.max(1.65, sampledDeck) : sampledDeck;
      // Smooth maximum grade change per segment so roads never form jagged spikes
      const hDeckCenter = validRunVerts > 0
        ? THREE.MathUtils.clamp(rawDeck, prevDeckY - 6.5, prevDeckY + 6.5)
        : rawDeck;
      prevDeckY = hDeckCenter;

      const edgeLift = isUrban ? 0.2 : 0.44;
      const hL = isBridgeSpan
        ? hDeckCenter
        : Math.max(hDeckCenter - 0.1, sampleInfiniteGroundHeight(lx, lz) + edgeLift);
      const hR = isBridgeSpan
        ? hDeckCenter
        : Math.max(hDeckCenter - 0.1, sampleInfiniteGroundHeight(rx, rz) + edgeLift);
      // Slight elevation bias between N-S and E-W decks prevents intersection Z-fighting
      const axisLift = axis === 'z' ? 0.06 : 0.0;
      const yL = hL + axisLift;
      const yR = hR + axisLift;

      const vBase = deckPos.length / 3;
      const vCoord = worldAlong / 24.0;
      deckPos.push(lx, yL, lz, rx, yR, rz);
      deckNorm.push(0, 1, 0, 0, 1, 0);
      deckUv.push(0, vCoord, 1, vCoord);

      // Left & right graded embankment skirts (crisp narrow curb on urban streets)
      const slx = cxWorld - perpX * skirtW;
      const slz = czWorld - perpZ * skirtW;
      const srx = cxWorld + perpX * skirtW;
      const srz = czWorld + perpZ * skirtW;
      const sBase = skirtPos.length / 3;
      const skirtDrop = isBridgeSpan ? 1.15 : isUrban ? 0.85 : 2.4;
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

      // Dashed centre markings follow the same curved centreline and deck elevation
      // as the road mesh, so markings remain aligned across streamed chunk boundaries.
      if (width >= 7.5) {
        laneDashSpecs.push({
          x: cxWorld,
          y: hDeckCenter + 0.105,
          z: czWorld,
          yaw: Math.atan2(tx, tz),
        });
      }

      if ((isMountainPath || isBridgeSpan) && s % 2 === 0) {
        postPositions.push(
          { x: lx - perpX * 0.45, y: yL, z: lz - perpZ * 0.45 },
          { x: rx + perpX * 0.45, y: yR, z: rz + perpZ * 0.45 }
        );
      }
      if (isBridgeSpan && s % 3 === 0) {
        pierPositions.push({ x: cxWorld, yTop: (yL + yR) * 0.5, z: czWorld });
      }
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

      if (laneDashSpecs.length > 0) {
        const dashGeo = new THREE.BoxGeometry(0.22, 0.035, 4.2);
        disposableGeos.push(dashGeo);
        const dashes = new THREE.InstancedMesh(dashGeo, sharedMats.crosswalk, laneDashSpecs.length);
        laneDashSpecs.forEach((mark, index) => {
          dummy.position.set(mark.x, mark.y, mark.z);
          dummy.rotation.set(0, mark.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          dashes.setMatrixAt(index, dummy.matrix);
        });
        dashes.instanceMatrix.needsUpdate = true;
        dashes.computeBoundingSphere();
        cg.add(dashes);
      }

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
        dummy.scale.set(0.24, 1.15, 0.24);
        dummy.updateMatrix();
        posts.setMatrixAt(idx, dummy.matrix);
      });
      posts.instanceMatrix.needsUpdate = true;
      posts.computeBoundingSphere();
      cg.add(posts);
    }

    if (pierPositions.length > 0) {
      const piers = new THREE.InstancedMesh(unitBox, embankmentMat, pierPositions.length);
      pierPositions.forEach((pp, idx) => {
        const pierH = Math.max(3.5, pp.yTop + 4.5);
        dummy.position.set(pp.x, pp.yTop - pierH * 0.5 - 0.5, pp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(2.4, pierH, 2.4);
        dummy.updateMatrix();
        piers.setMatrixAt(idx, dummy.matrix);
      });
      piers.instanceMatrix.needsUpdate = true;
      piers.computeBoundingSphere();
      cg.add(piers);
    }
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
        positions.setY(i, sampleInfiniteGroundHeight(x, z));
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

  const rebuildCityRoadConnectors = (origin: [number, number] | null, roads: RoadLaneSpec[]): void => {
    for (const child of [...cityRoadConnectorGroup.children]) {
      cityRoadConnectorGroup.remove(child);
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    }
    if (!origin || roads.length === 0) return;

    const seenEndpoints = new Set<string>();
    for (const road of roads) {
      const endpoints: Array<{ x: number; z: number; outX: number; outZ: number }> = road.axis === 'x'
        ? [
            { x: road.min, z: road.center, outX: -1, outZ: 0 },
            { x: road.max, z: road.center, outX: 1, outZ: 0 },
          ]
        : [
            { x: road.center, z: road.min, outX: 0, outZ: -1 },
            { x: road.center, z: road.max, outX: 0, outZ: 1 },
          ];

      for (const endpoint of endpoints) {
        const startX = origin[0] + endpoint.x;
        const startZ = origin[1] + endpoint.z;
        const startRegion = sampleUrbanRegion(startX, startZ, urbanRegionScratch);
        // Only join outward-facing district roads. The shared density field replaces
        // the old fixed-radius endpoint gate and remains consistent with chunk zoning.
        if (startRegion.roadDensity < 0.42 || startRegion.coreDensity > 0.96) continue;
        const endpointKey = `${Math.round(startX / 5)},${Math.round(startZ / 5)}`;
        if (seenEndpoints.has(endpointKey)) continue;
        seenEndpoints.add(endpointKey);

        let target: { x: number; z: number; axis: 'x' | 'z'; corridorIdx: number } | null = null;
        let bestDistanceSq = Number.POSITIVE_INFINITY;
        const baseX = Math.round(startX / (CHUNK_SIZE * 2)) * 2;
        const baseZ = Math.round(startZ / (CHUNK_SIZE * 2)) * 2;
        for (let offset = -4; offset <= 4; offset += 2) {
          const xCorridor = baseX + offset;
          const xRoad = xCorridor * CHUNK_SIZE + getGlobalCorridorOffset(startZ, xCorridor);
          const xRegion = sampleUrbanRegion(xRoad, startZ, urbanRegionScratch);
          if (xRegion.roadDensity >= 0.42 || xRegion.roadDensity < 0.035) {
            // This corridor is still inside the city or has already left its regional fringe.
          } else {
            const dx = xRoad - startX;
            const dz = 0;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestDistanceSq) {
              bestDistanceSq = d2;
              target = { x: xRoad, z: startZ, axis: 'z', corridorIdx: xCorridor };
            }
          }

          const zCorridor = baseZ + offset;
          const zRoad = zCorridor * CHUNK_SIZE + getGlobalCorridorOffset(startX, zCorridor);
          const zRegion = sampleUrbanRegion(startX, zRoad, urbanRegionScratch);
          if (zRegion.roadDensity >= 0.42 || zRegion.roadDensity < 0.035) {
            // Keep the connector target within the continuous urban-to-rural road belt.
          } else {
            const dx = 0;
            const dz = zRoad - startZ;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestDistanceSq) {
              bestDistanceSq = d2;
              target = { x: startX, z: zRoad, axis: 'x', corridorIdx: zCorridor };
            }
          }
        }
        if (!target || bestDistanceSq < 65 * 65 || bestDistanceSq > 1050 * 1050) continue;
        if (sampleInfiniteBiome(target.x, target.z) === 'ocean' || sampleInfiniteGroundHeight(target.x, target.z) < -1.25) continue;

        const start = new THREE.Vector3(startX, sampleInfiniteGroundHeight(startX, startZ) + 0.34, startZ);
        const targetAlong = target.axis === 'z' ? target.z : target.x;
        const end = new THREE.Vector3(
          target.x,
          sampleRoadDeckHeight(target.x, target.z, targetAlong, target.corridorIdx),
          target.z
        );
        const dx = end.x - start.x;
        const dz = end.z - start.z;
        const distance = Math.hypot(dx, dz);
        const outLength = Math.min(190, distance * 0.38);
        const control1 = start.clone().add(new THREE.Vector3(endpoint.outX * outLength, 0, endpoint.outZ * outLength));
        const targetDirection = target.axis === 'x'
          ? new THREE.Vector3(Math.sign(dx) || 1, 0, 0)
          : new THREE.Vector3(0, 0, Math.sign(dz) || 1);
        const control2 = end.clone().addScaledVector(targetDirection, -Math.min(150, distance * 0.3));
        const curve = new THREE.CubicBezierCurve3(start, control1, control2, end);
        const points = curve.getPoints(Math.max(18, Math.ceil(distance / 18)));
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i < points.length; i++) {
          const point = points[i];
          const tangent = curve.getTangent(i / (points.length - 1)).normalize();
          const perpX = -tangent.z;
          const perpZ = tangent.x;
          // Urban connectors gradually narrow into rural roads instead of
          // keeping an oversized city-street width all the way to the highway.
          const pointRegion = sampleUrbanRegion(point.x, point.z, urbanRegionScratch);
          const localRoadWidth = THREE.MathUtils.lerp(5.8, 9.2, pointRegion.roadDensity);
          const leftX = point.x + perpX * localRoadWidth * 0.5;
          const leftZ = point.z + perpZ * localRoadWidth * 0.5;
          const rightX = point.x - perpX * localRoadWidth * 0.5;
          const rightZ = point.z - perpZ * localRoadWidth * 0.5;
          const leftY = sampleInfiniteGroundHeight(leftX, leftZ) + 0.38;
          const rightY = sampleInfiniteGroundHeight(rightX, rightZ) + 0.38;
          positions.push(leftX, leftY, leftZ, rightX, rightY, rightZ);
          const v = i * distance / Math.max(1, points.length - 1) / 18;
          uvs.push(0, v, 1, v);
          if (i > 0) {
            const a = (i - 1) * 2;
            const b = a + 1;
            const c = i * 2;
            const d = c + 1;
            indices.push(a, c, b, b, c, d);
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        const connector = new THREE.Mesh(geometry, sharedMats.asphalt);
        connector.name = 'CityToGlobalRoadConnector';
        connector.receiveShadow = true;
        cityRoadConnectorGroup.add(connector);
      }
    }
  };
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Distant horizon guide threads over global regions — completely hidden within 2,400m so they NEVER clutter landmarks!
  const regionBeacons = new THREE.Group();
  regionBeacons.name = 'GlobalRegionBeacons';
  const beaconEntries: Array<{ mesh: THREE.Mesh; x: number; z: number }> = [];
  for (const d of DESTINATIONS) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4, 10, 620, 8, 1, true), sharedMats.beaconLight);
    beam.position.set(d.worldOrigin[0], 340, d.worldOrigin[1]);
    regionBeacons.add(beam);
    beaconEntries.push({ mesh: beam, x: d.worldOrigin[0], z: d.worldOrigin[1] });
  }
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
    simulationAccumulator: number;
  }

  const WILD_CAR_COUNT = 44;
  const wildCars: WildCarAgent[] = [];
  const wChassisGeo = buildSculptedChassisGeo();
  const wCabinGeo = buildSculptedCabinGeo();
  const wLampGeo = buildDualLampGeo();
  const wWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10);
  wWheelGeo.rotateZ(Math.PI / 2);

  const wChassisMat = new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0.62 });
  const wCabinMat = new THREE.MeshStandardMaterial({ color: '#172538', roughness: 0.12, metalness: 0.85 });
  const wHeadMat = new THREE.MeshStandardMaterial({ color: '#fffbeb', emissive: '#fef3c7', emissiveIntensity: 2.2 });
  const wTailMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 2.0 });
  const wWheelMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.82 });

  const wChassisInst = new THREE.InstancedMesh(wChassisGeo, wChassisMat, WILD_CAR_COUNT);
  const wCabinInst = new THREE.InstancedMesh(wCabinGeo, wCabinMat, WILD_CAR_COUNT);
  const wHeadInst = new THREE.InstancedMesh(wLampGeo, wHeadMat, WILD_CAR_COUNT);
  const wTailInst = new THREE.InstancedMesh(wLampGeo, wTailMat, WILD_CAR_COUNT);
  const wWheelInst = new THREE.InstancedMesh(wWheelGeo, wWheelMat, WILD_CAR_COUNT * 4);
  [wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst].forEach((m) => {
    m.frustumCulled = false;
  });

  const wildPalette = ['#e2e8f0', '#2563eb', '#dc2626', '#16a34a', '#f59e0b', '#334155', '#0ea5e9', '#94a3b8'];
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
      simulationAccumulator: 0,
    });
    wChassisInst.setColorAt(i, col);
  }
  if (wChassisInst.instanceColor) wChassisInst.instanceColor.needsUpdate = true;
  group.add(wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst);

  // Continuous per-vertex biome surface color with smooth 5-tap spatial alpha-blended splat transitions across biome boundaries (ZERO overlapping coplanar biome meshes!)
  const _tmpColA = new THREE.Color();
  const _tmpColB = new THREE.Color();
  const _splatTapCol = new THREE.Color();
  const evalBiomeBaseColor = (b: InfiniteBiomeKind, gx: number, gz: number, y: number, micro: number, target: THREE.Color) => {
    if (b === 'canyon' || b === 'badlands-mesa') {
      if (y < 26) target.set(b === 'badlands-mesa' ? '#8c4a32' : '#6e5344');
      else if (y < 78) target.set(b === 'badlands-mesa' ? '#c8643c' : '#b45838');
      else if (y < 140) target.set(b === 'badlands-mesa' ? '#df8a54' : '#d27b4b');
      else if (y < 188) target.set('#dfb078');
      else target.set('#a8845c');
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
      target.set('#5e9c48').lerp(_tmpColA.set('#84b856'), micro * 0.65);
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
      target.set('#535d6a').lerp(_tmpColA.set('#667280'), micro * 0.45);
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

  const sampleSeamlessTerrainColor = (gx: number, gz: number, y: number, slope: number, out: THREE.Color) => {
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
      out.lerp(rockTint, dryRock * (bCenter === 'canyon' || bCenter === 'badlands-mesa' ? 0.48 : 0.58));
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
    const denseSegs = THREE.MathUtils.clamp(Math.round(segs * densityFactor), 14, 36);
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
      : biome === 'canyon' || biome === 'badlands-mesa'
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
    const divisions = 40;
    const step = CHUNK_SIZE / divisions;
    const cellHeights = new Float32Array(divisions * divisions);
    const active = new Uint8Array(divisions * divisions);
    let activeCount = 0;

    for (let z = 0; z < divisions; z++) {
      for (let x = 0; x < divisions; x++) {
        const worldX = wx0 - CHUNK_SIZE * 0.5 + (x + 0.5) * step;
        const worldZ = wz0 - CHUNK_SIZE * 0.5 + (z + 0.5) * step;
        const moisture = fbm2D(worldX * 0.00019 + 47.9, worldZ * 0.00019 - 28.6, 2);
        if (moisture < 0.24) continue;
        const field = sampleDrainageField(worldX, worldZ, moisture);
        if (field.network < 0.34) continue;
        const bedHeight = sampleInfiniteGroundHeight(worldX, worldZ);
        if (bedHeight < 1.25) continue;
        const index = z * divisions + x;
        active[index] = 1;
        cellHeights[index] = bedHeight + 0.72;
        activeCount++;
      }
    }

    if (activeCount < 3) return null;

    const vertexCount = (divisions + 1) * (divisions + 1);
    const positions = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    const sums = new Float32Array(vertexCount);
    const counts = new Uint8Array(vertexCount);
    const indices: number[] = [];
    const vertexIndex = (x: number, z: number) => z * (divisions + 1) + x;

    // Average adjacent channel samples at shared corners so neighbouring cells form one ribbon.
    for (let z = 0; z < divisions; z++) {
      for (let x = 0; x < divisions; x++) {
        const cell = z * divisions + x;
        if (!active[cell]) continue;
        const y = cellHeights[cell];
        for (const [vx, vz] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]] as const) {
          const vi = vertexIndex(vx, vz);
          sums[vi] += y;
          counts[vi]++;
        }
        const a = vertexIndex(x, z);
        const b = vertexIndex(x + 1, z);
        const c = vertexIndex(x, z + 1);
        const d = vertexIndex(x + 1, z + 1);
        // Up-facing winding in Three.js Y-up coordinates.
        indices.push(a, c, b, b, c, d);
      }
    }

    for (let z = 0; z <= divisions; z++) {
      for (let x = 0; x <= divisions; x++) {
        const vi = vertexIndex(x, z);
        const px = -CHUNK_SIZE * 0.5 + x * step;
        const pz = -CHUNK_SIZE * 0.5 + z * step;
        positions[vi * 3] = px;
        positions[vi * 3 + 1] = counts[vi] ? sums[vi] / counts[vi] : 0;
        positions[vi * 3 + 2] = pz;
        uvs[vi * 2] = px / 18;
        uvs[vi * 2 + 1] = pz / 18;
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

  // Helper: check if world point (x, z) is too close to any global winding highway corridor
  const isNearGlobalHighway = (x: number, z: number, clearance = 16): boolean => {
    const nearEvenCx = Math.round(x / (CHUNK_SIZE * 2)) * 2;
    const roadX = nearEvenCx * CHUNK_SIZE + getGlobalCorridorOffset(z, nearEvenCx);
    if (Math.abs(x - roadX) < clearance) return true;

    const nearEvenCz = Math.round(z / (CHUNK_SIZE * 2)) * 2;
    const roadZ = nearEvenCz * CHUNK_SIZE + getGlobalCorridorOffset(x, nearEvenCz);
    if (Math.abs(z - roadZ) < clearance) return true;
    return false;
  };

  // Helper: check both global highways AND local chunk roads (for suburbs/megacity chunks where odd chunks also carry streets)
  const isNearAnyRoadInChunk = (
    x: number,
    z: number,
    cx: number,
    cz: number,
    hasOddChunkRoads: boolean,
    clearance = 18
  ): boolean => {
    if (isNearGlobalHighway(x, z, clearance)) return true;
    if (hasOddChunkRoads) {
      const localRoadX = cx * CHUNK_SIZE + getGlobalCorridorOffset(z, cx);
      const localRoadZ = cz * CHUNK_SIZE + getGlobalCorridorOffset(x, cz);
      if (Math.abs(x - localRoadX) < clearance || Math.abs(z - localRoadZ) < clearance) return true;
    }
    return false;
  };

  // Sculpted macro canopy dome geometry for dense overhead jungle/forest clusters visible when flying fast & high!
  const canopyClusterGeo = perturbGeometryWatertight(new THREE.IcosahedronGeometry(11.5, 2), {
    amplitudeX: 2.2,
    amplitudeY: 1.6,
    amplitudeZ: 2.2,
    seed: 917,
    keepBottomFlat: true,
    bottomThreshold: -4.0,
  });

  const doorGlowMat = new THREE.MeshBasicMaterial({
    color: '#fde68a',
    transparent: true,
    opacity: 0.72,
  });

  // Shared Quest 3–optimized NYC-level urban detail & wilderness vernacular assets (zero per-chunk geo bloat)
  const parkBenchGeo = createParkBenchGeo();
  const hydrantGeo = createFireHydrantGeo();
  const lampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.4, 12);
  lampPoleGeo.translate(0, 3.2, 0);
  const lampBulbGeo = new THREE.SphereGeometry(0.32, 12, 8);
  lampBulbGeo.scale(1.4, 0.55, 0.85);
  lampBulbGeo.translate(0.42, 6.25, 0);
  const waterTowerGeo = new THREE.CylinderGeometry(1.7, 1.85, 3.4, 16);
  waterTowerGeo.translate(0, 2.8, 0);
  const spireGeo = new THREE.ConeGeometry(0.55, 11.0, 14);
  spireGeo.translate(0, 5.5, 0);
  const awningGeo = new THREE.CylinderGeometry(1.5, 1.5, 4.4, 12, 1, false, 0, Math.PI * 0.5);
  awningGeo.rotateZ(Math.PI / 2);
  const neonSignGeo = new THREE.BoxGeometry(0.28, 3.4, 1.05);
  const pedBodyGeo = new THREE.CapsuleGeometry(0.24, 0.88, 6, 12);
  pedBodyGeo.translate(0, 0.68, 0);
  const pedHeadGeo = new THREE.SphereGeometry(0.19, 14, 10);
  pedHeadGeo.translate(0, 1.52, 0);

  const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.68 });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  const hydrantMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.48, metalness: 0.22 });
  const benchMat = new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: getProceduralNormalMap(textures.bark), normalScale: new THREE.Vector2(0.22, 0.22), color: '#8d6442', roughness: 0.86 });
  const waterTowerMat = new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: getProceduralNormalMap(textures.bark), normalScale: new THREE.Vector2(0.22, 0.22), color: '#9c7856', roughness: 0.88 });
  const awningMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 });
  const neonSignMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const pedBodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 });
  const pedHeadMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 });
  const bambooHutMat = new THREE.MeshStandardMaterial({ map: textures.hay, normalMap: getProceduralNormalMap(textures.hay), normalScale: new THREE.Vector2(0.2, 0.2), color: '#c4a66a', roughness: 0.92 });
  const timberCabinMat = new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: getProceduralNormalMap(textures.bark), normalScale: new THREE.Vector2(0.24, 0.24), color: '#875c3c', roughness: 0.9 });
  const geothermalOutpostMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#475569', roughness: 0.62, metalness: 0.45 });

  function buildChunk(cx: number, cz: number, detailScale = 1): StreamedChunk {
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
    const cg = new THREE.Group();
    const disposableGeos: THREE.BufferGeometry[] = [];
    const portals: ProceduralChunkPortal[] = [];
    const grabbables: ChunkGrabbableItem[] = [];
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
        biome === 'canyon' || biome === 'badlands-mesa' || biome === 'mountains' || biome === 'volcanic' ? 42 : 34;
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, segs, biome, detailScale);
      disposableGeos.push(geo);
      cg.add(mesh);
      const riverSurface = buildRiverSurfaceMesh(wx0, wz0, biome);
      if (riverSurface) {
        disposableGeos.push(riverSurface.geo);
        cg.add(riverSurface.mesh);
      }
      worldDetails.addGroundDetails(cg, { x: wx0, z: wz0, seed: chunkSeedBase + 1409, biome, size: CHUNK_SIZE, vegetationDensity: chunkRegion.vegetationDensity, sampleHeight: sampleInfiniteGroundHeight, isClear: (x, z) => !isNearGlobalHighway(x, z, 12) });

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
          if (isNearGlobalHighway(tx, tz, 13.5)) continue;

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

          const trunks = new THREE.InstancedMesh(organicTrees.trunk, sharedMats.trunk, tPositions.length);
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
                y: p.y + 3.8 * p.tall,
                z: p.z,
                yaw: rotY,
                scaleX: p.s,
                scaleY: p.tall,
                scaleZ: p.s,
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

          // Macro Undergrowth & Thick Canopy Cluster Mounds in Rainforest, Redwood, Cherry Blossom & Forest
          if (
            biome === 'rainforest' ||
            biome === 'redwood-forest' ||
            biome === 'cherry-blossom' ||
            biome === 'forest' || biome === 'cloud-forest' || biome === 'wetlands' || biome === 'mangrove'
          ) {
            const moundCount = biome === 'rainforest' || biome === 'mangrove' ? 32 : 18;
            const mounds = new THREE.InstancedMesh(canopyClusterGeo, canopyMat, moundCount);
            let mPlaced = 0;
            for (let m = 0; m < moundCount; m++) {
              const gr = groves[m % groves.length];
              const mx = gr.x + (rand() - 0.5) * gr.r * 1.1;
              const mz = gr.z + (rand() - 0.5) * gr.r * 1.1;
              if (isNearGlobalHighway(mx, mz, 22)) continue;
              const my = sampleInfiniteGroundHeight(mx, mz);
              if (my < 1.0) continue;
              const ms = biome === 'rainforest' || biome === 'redwood-forest' ? 0.9 + rand() * 1.1 : 0.7 + rand() * 0.85;
              dummy.position.set(mx, my + 2.8 * ms, mz);
              dummy.rotation.set(0, rand() * Math.PI * 2, 0);
              dummy.scale.set(ms * 1.35, ms * 0.65, ms * 1.25);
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
            if (isNearGlobalHighway(fx, fz, 16)) continue;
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
            const fungiPalette = ['#d93829', '#e59e24', '#9c623c', '#a855f7', '#e07a5f', '#38bdf8', '#f4a261'];
            let fnPlaced = 0;
            for (let f = 0; f < fungiTarget * 2 && fnPlaced < fungiTarget; f++) {
              const gr = groves[f % groves.length];
              const fx = gr.x + (rand() - 0.5) * gr.r * 1.15;
              const fz = gr.z + (rand() - 0.5) * gr.r * 1.15;
              if (isNearGlobalHighway(fx, fz, 15)) continue;
              const fy = sampleInfiniteGroundHeight(fx, fz);
              if (fy < 0.8) continue;
              const fs = 0.7 + rand() * 1.15;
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
            const flowerTarget = biome === 'alpine-meadow' || biome === 'cherry-blossom' ? 42 : 26;
            const flowers = new THREE.InstancedMesh(organicTrees.wildflowerPatch, sharedMats.wildflowerMat, flowerTarget);
            const bloomPalette = ['#f472b6', '#facc15', '#c084fc', '#fb7185', '#60a5fa', '#fb923c', '#a3e635'];
            let flPlaced = 0;
            for (let f = 0; f < flowerTarget * 2 && flPlaced < flowerTarget; f++) {
              const fx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 24);
              const fz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 24);
              if (isNearGlobalHighway(fx, fz, 15)) continue;
              const fy = sampleInfiniteGroundHeight(fx, fz);
              if (fy < 0.9) continue;
              const fs = 0.8 + rand() * 0.9;
              dummy.position.set(fx, fy - 0.04, fz);
              dummy.rotation.set(0, rand() * Math.PI * 2, 0);
              dummy.scale.setScalar(fs);
              dummy.updateMatrix();
              flowers.setMatrixAt(flPlaced, dummy.matrix);
              col.set(bloomPalette[f % bloomPalette.length]).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1);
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

      // Desert Saguaro Cacti & Spiny Agave Succulents across Desert, Badlands, Canyon & Savanna
      if (biome === 'desert' || biome === 'badlands-mesa' || biome === 'canyon' || biome === 'savanna') {
        const cactusTarget = biome === 'desert' ? 34 : 20;
        const cacti = new THREE.InstancedMesh(organicTrees.desertCactusAgave, sharedMats.cactusFoliage, cactusTarget);
        let cPlaced = 0;
        for (let i = 0; i < cactusTarget * 2 && cPlaced < cactusTarget; i++) {
          const cxPos = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 28);
          const czPos = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 28);
          if (isNearGlobalHighway(cxPos, czPos, 17)) continue;
          const cyPos = sampleInfiniteGroundHeight(cxPos, czPos);
          if (cyPos < 1.2 || ((biome === 'canyon' || biome === 'badlands-mesa') && cyPos < 175)) continue;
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
          if (isNearGlobalHighway(rx, rz, 30)) continue;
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
        if (!isNearGlobalHighway(lx, lz, 24)) {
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
        const dwellingGeo = isDesertHutBiome ? archetypes.desertAdobeHut : archetypes.stuccoVilla;
        const dwellingMat = isDesertHutBiome ? sharedMats.adobeHut : sharedMats.sandstoneBldg;
        const houses = new THREE.InstancedMesh(dwellingGeo, dwellingMat, count);
        const hutDoorPositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];
        let hPlaced = 0;
        for (let i = 0; i < count * 2 && hPlaced < count; i++) {
          const bx = wx0 + (rand() - 0.5) * 200;
          const bz = wz0 + (rand() - 0.5) * 200;
          if (isNearGlobalHighway(bx, bz, 26)) continue;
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
          dummy.position.set(bx, minCorner - 0.6, bz);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(sw, sh + 0.6, sd);
          dummy.updateMatrix();
          houses.setMatrixAt(hPlaced, dummy.matrix);
          col
            .set(biome === 'mediterranean' ? '#f5efe6' : '#cfa375')
            .offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.12);
          houses.setColorAt(hPlaced, col);
          if (hPlaced < 3) {
            const doorX = bx + Math.sin(rotY) * (sd * 0.42);
            const doorZ = bz + Math.cos(rotY) * (sd * 0.42);
            hutDoorPositions.push({ x: doorX, y: by + 0.1, z: doorZ, rotY });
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
              worldPos: new THREE.Vector3(bx + Math.sin(rotY) * (sd * 0.56), by + 1.6, bz + Math.cos(rotY) * (sd * 0.56)),
              triggerRadius: 8.5,
              seed: chunkSeedBase + hPlaced * 31,
            });
          }
          hPlaced++;
        }
        if (hPlaced > 0) {
          houses.count = hPlaced;
          houses.instanceMatrix.needsUpdate = true;
          if (houses.instanceColor) houses.instanceColor.needsUpdate = true;
          houses.computeBoundingSphere();
          cg.add(houses);
        }
        if (hutDoorPositions.length > 0) {
          const hutDoors = new THREE.InstancedMesh(unitBox, doorGlowMat, hutDoorPositions.length);
          hutDoorPositions.forEach((dm, idx) => {
            dummy.position.set(dm.x, dm.y, dm.z);
            dummy.rotation.set(0, dm.rotY, 0);
            dummy.scale.set(1.6, 2.3, 0.3);
            dummy.updateMatrix();
            hutDoors.setMatrixAt(idx, dummy.matrix);
          });
          hutDoors.instanceMatrix.needsUpdate = true;
          hutDoors.computeBoundingSphere();
          cg.add(hutDoors);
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
        const wGeo = isTropicalHutBiome
          ? archetypes.desertAdobeHut
          : isTimberCabinBiome
            ? archetypes.gabledTownhouse
            : archetypes.weatheredPodium;
        const wMat = isTropicalHutBiome
          ? bambooHutMat
          : isTimberCabinBiome
            ? timberCabinMat
            : geothermalOutpostMat;
        const wInst = new THREE.InstancedMesh(wGeo, wMat, wCount);
        const wDoors: Array<{ x: number; y: number; z: number; rotY: number }> = [];
        let wPlaced = 0;
        for (let i = 0; i < wCount * 3 && wPlaced < wCount; i++) {
          const bx = wx0 + (rand() - 0.5) * 195;
          const bz = wz0 + (rand() - 0.5) * 195;
          if (isNearGlobalHighway(bx, bz, 26)) continue;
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
          dummy.position.set(bx, minC - 0.6, bz);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(sw, sh + 0.6, sd);
          dummy.updateMatrix();
          wInst.setMatrixAt(wPlaced, dummy.matrix);
          if (wPlaced < 2) {
            const doorX = bx + Math.sin(rotY) * (sd * 0.44);
            const doorZ = bz + Math.cos(rotY) * (sd * 0.44);
            wDoors.push({ x: doorX, y: by + 0.1, z: doorZ, rotY });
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
              worldPos: new THREE.Vector3(
                bx + Math.sin(rotY) * (sd * 0.58),
                by + 1.6,
                bz + Math.cos(rotY) * (sd * 0.58)
              ),
              triggerRadius: 8.5,
              seed: chunkSeedBase + wPlaced * 41,
            });
          }
          wPlaced++;
        }
        if (wPlaced > 0) {
          wInst.count = wPlaced;
          wInst.instanceMatrix.needsUpdate = true;
          wInst.computeBoundingSphere();
          cg.add(wInst);
        }
        if (wDoors.length > 0) {
          const wDoorInst = new THREE.InstancedMesh(unitBox, doorGlowMat, wDoors.length);
          wDoors.forEach((dm, idx) => {
            dummy.position.set(dm.x, dm.y, dm.z);
            dummy.rotation.set(0, dm.rotY, 0);
            dummy.scale.set(1.7, 2.4, 0.32);
            dummy.updateMatrix();
            wDoorInst.setMatrixAt(idx, dummy.matrix);
          });
          wDoorInst.instanceMatrix.needsUpdate = true;
          wDoorInst.computeBoundingSphere();
          cg.add(wDoorInst);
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
          const trunks = new THREE.InstancedMesh(organicTrees.trunk, sharedMats.trunk, palmPositions.length);
          const leaves = new THREE.InstancedMesh(organicTrees.acaciaCanopy, sharedMats.jungleFoliage, palmPositions.length);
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
            const hutMesh = new THREE.Mesh(archetypes.desertAdobeHut, bambooHutMat);
            hutMesh.position.set(hx, hy - 0.4, hz);
            hutMesh.rotation.y = hRot;
            hutMesh.scale.set(8.2, 4.8, 8.2);
            cg.add(hutMesh);
            const hDoor = new THREE.Mesh(unitBox, doorGlowMat);
            hDoor.position.set(hx + Math.sin(hRot) * 3.8, hy + 0.1, hz + Math.cos(hRot) * 3.8);
            hDoor.rotation.y = hRot;
            hDoor.scale.set(1.6, 2.3, 0.3);
            cg.add(hDoor);
            portals.push({
              id: 'house',
              label: `Lagoon Bamboo Beach Hut #${chunkSeedBase % 99}`,
              worldPos: new THREE.Vector3(hx + Math.sin(hRot) * 4.9, hy + 1.6, hz + Math.cos(hRot) * 4.9),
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
        if (minBarnY >= 2.2 && maxBarnY - minBarnY < 3.2 && !isNearGlobalHighway(bx, bz, 22)) {
          const barnRot = (rand() - 0.5) * 0.35;
          const barn = new THREE.Mesh(archetypes.gabledTownhouse, sharedMats.barnWood);
          barn.position.set(bx, minBarnY - 0.35, bz);
          barn.rotation.y = barnRot;
          barn.scale.set(22, 13.5, 16);
          cg.add(barn);

          // Warm lit doorway marker & enterable Barn / Farmhouse portal!
          const doorMesh = new THREE.Mesh(unitBox, doorGlowMat);
          doorMesh.position.set(bx + Math.sin(barnRot) * 8.1, minBarnY + 0.1, bz + Math.cos(barnRot) * 8.1);
          doorMesh.rotation.y = barnRot;
          doorMesh.scale.set(2.8, 3.2, 0.35);
          cg.add(doorMesh);

          portals.push({
            id: 'barn',
            label: `Timber Barn & Farmhouse #${(chunkSeedBase % 400) + 1}`,
            worldPos: new THREE.Vector3(bx + Math.sin(barnRot) * 9.5, minBarnY + 1.8, bz + Math.cos(barnRot) * 9.5),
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
        if (hy < 2.0 || isNearGlobalHighway(hx, hz, 14)) continue;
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
      const localStreetWidth = THREE.MathUtils.lerp(7.2, 10.6, chunkRegion.roadDensity);
      const { mesh: terrainMesh, geo: terrainGeo } = buildHeightfieldMesh(wx0, wz0, 26, biome, detailScale);
      disposableGeos.push(terrainGeo);
      cg.add(terrainMesh);
      worldDetails.addGroundDetails(cg, {
        x: wx0,
        z: wz0,
        seed: chunkSeedBase + 1409,
        biome,
        size: CHUNK_SIZE,
        vegetationDensity: Math.max(chunkRegion.vegetationDensity, chunkRegion.parkDensity * 0.82),
        sampleHeight: sampleInfiniteGroundHeight,
        isClear: (x, z) => !isNearAnyRoadInChunk(x, z, cx, cz, true, 12) && !isNearGlobalHighway(x, z, 12),
      });

      const centerY = sampleInfiniteGroundHeight(wx0, wz0);

      // Continuous connecting suburban avenues across EVERY dry urban chunk edge — ZERO abrupt cul-de-sac dead-ends!
      const isGlobalZ = Math.abs(cx) % 2 === 0;
      const isGlobalX = Math.abs(cz) % 2 === 0;
      if (!isGlobalZ && centerY > -0.6) {
        buildTerrainRoadRibbon(cg, disposableGeos, 'z', wx0, wz0, cx, localStreetWidth, false, -CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, true);
      }
      if (!isGlobalX && centerY > -0.6) {
        buildTerrainRoadRibbon(cg, disposableGeos, 'x', wx0, wz0, cz, localStreetWidth, false, -CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, true);
      }

      // Deterministic recognizable roadside Real-World Venues & Social Meetups in infinite suburbs & megacities!
      let venueClear: { x: number; z: number; r: number } | null = null;
      const venueOpportunity = THREE.MathUtils.clamp(
        0.28 + chunkRegion.commercialDensity * 0.34 + chunkRegion.civicDensity * 0.22,
        0.28,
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
            const commercialVenues: RealWorldVenueKind[] = [
              'starbucks', 'mcdonalds', 'apple-store', 'tesco', 'ikea', 'costco',
              'walmart', 'target', '7-eleven', 'uniqlo', 'shopping-centre', 'diner',
              'cinema', 'bakery', 'bookshop', 'florist', 'hardware-store', 'toy-store',
              'electronics-store', 'pharmacy', 'pet-store', 'restaurant',
            ];
            const civicVenues: RealWorldVenueKind[] = [
              'library', 'museum', 'hotel', 'university', 'fire-station', 'police-station',
              'aquarium', 'post-office', 'sports-centre', 'art-gallery', 'community-centre',
              'train-station', 'observatory', 'theatre', 'hospital',
            ];
            const communityVenues: RealWorldVenueKind[] = [
              'food-truck-meetup', 'farmers-market', 'skatepark-meetup', 'street-concert',
              'transit-hub', 'gym', 'garden-centre', 'petrol-station', 'parking-garage',
            ];
            const districtRoll = rand();
            const commercialShare = chunkRegion.commercialDensity / Math.max(0.001, chunkRegion.buildingDensity);
            const civicShare = chunkRegion.civicDensity / Math.max(0.001, chunkRegion.buildingDensity);
            const venueKinds =
              districtRoll < commercialShare
                ? commercialVenues
                : districtRoll < commercialShare + civicShare
                  ? civicVenues
                  : communityVenues;
            const chosen = venueKinds[Math.floor(rand() * venueKinds.length)];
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
            venueClear = { x: vx, z: vz, r: venue.clearCenter.r + 22 };
            for (const vp of venue.portals) {
              portals.push({
                id: vp.id,
                label: vp.label,
                worldPos: new THREE.Vector3(vp.position.x, vy + 1.8, vp.position.z),
                triggerRadius: 9.0,
                seed: vp.seed ?? chunkSeedBase + 991,
              });
            }
            break;
          }
        }
      }

      const targetBuildings = THREE.MathUtils.lerp(8, 24, chunkRegion.buildingDensity);
      const bldgTarget = Math.max(
        1,
        Math.round(targetBuildings * detailScale * THREE.MathUtils.clamp(0.52 + chunkRegion.buildingDensity * 0.48, 0.35, 1))
      );
      const styleSeed = Math.abs((cx * 73856093) ^ (cz * 19349663));
      const towerStyles = [
        archetypes.chamferedTower,
        archetypes.steppedArtDeco,
        archetypes.brutalistTower,
        archetypes.terracedMidrise,
      ];
      const neighborhoodStyles = [
        archetypes.gabledTownhouse,
        archetypes.stuccoVilla,
        archetypes.terracedMidrise,
        archetypes.sawtoothWarehouse,
      ];
      // Mix tower and neighbourhood silhouettes probabilistically across the fringe instead of switching archetype sets at one distance.
      const towerStyleBlend = biome === 'megacity'
        ? Math.max(chunkRegion.highRiseDensity, chunkRegion.commercialDensity * 0.62)
        : chunkRegion.commercialDensity * 0.18;
      const useTowerStyle = rand() < towerStyleBlend;
      const useIndustrialStyle = !useTowerStyle && rand() < chunkRegion.industrialDensity * 1.25;
      const shaftGeo = useTowerStyle
        ? towerStyles[styleSeed % towerStyles.length]
        : useIndustrialStyle
          ? archetypes.sawtoothWarehouse
          : neighborhoodStyles[styleSeed % neighborhoodStyles.length];
      const podiumInst = new THREE.InstancedMesh(archetypes.weatheredPodium, sharedMats.podium, bldgTarget);
      const shaftInst = new THREE.InstancedMesh(
        shaftGeo,
        isMega ? sharedMats.towerShaft : ((cx * 3 + cz) & 1) === 0 ? sharedMats.brick : sharedMats.stuccoBldg,
        bldgTarget
      );
      const clutterInst = new THREE.InstancedMesh(archetypes.rooftopClutter, sharedMats.roofMetal, bldgTarget);
      const doorMarkerPositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];
      const waterTowerSpots: Array<{ x: number; y: number; z: number }> = [];
      const spireSpots: Array<{ x: number; y: number; z: number; s: number }> = [];
      const awningSpots: Array<{ x: number; y: number; z: number; rotY: number; color: string }> = [];
      const neonSpots: Array<{ x: number; y: number; z: number; rotY: number; color: string }> = [];
      const facadeBuildings: FacadeBuildingSpec[] = [];

      const megaArchetypes: InteriorArchetype[] = ['office', 'penthouse', 'cafe', 'shop', 'museum', 'apartment'];
      const suburbArchetypes: InteriorArchetype[] = ['house', 'apartment', 'cafe', 'shop', 'library'];
      const megaPalette = ['#9ab0c8', '#c8c1b4', '#7b8fa6', '#b8b2a6', '#899eb2', '#d2c8b8'];
      const suburbPalette = ['#b87660', '#cbbba2', '#9c6e58', '#a89f8c', '#c78c6a', '#8c9288'];
      const awningColors = ['#b91c1c', '#0f766e', '#1d4ed8', '#b45309', '#15803d', '#4338ca'];
      const neonColors = ['#38bdf8', '#f59e0b', '#fb7185', '#34d399', '#a78bfa', '#facc15'];

      let placed = 0;
      // Conservative world-space footprints prevent intersecting buildings even when their
      // architectural archetypes have overhanging roofs, podiums or rotated silhouettes.
      const acceptedFootprints: Array<{ x: number; z: number; halfW: number; halfD: number }> = [];
      const overlapsAcceptedBuilding = (x: number, z: number, halfW: number, halfD: number): boolean => {
        for (let k = 0; k < acceptedFootprints.length; k++) {
          const f = acceptedFootprints[k];
          if (Math.abs(x - f.x) < halfW + f.halfW + 7 && Math.abs(z - f.z) < halfD + f.halfD + 7) return true;
        }
        return false;
      };
      for (const qx of [-1, 1]) {
        for (const qz of [-1, 1]) {
          const perQuad = Math.floor(bldgTarget / 4);
          for (let j = 0; j < perQuad && placed < bldgTarget; j++) {
            const gx = wx0 + qx * (42 + (j % 3) * 44 + (rand() - 0.5) * 6);
            const gz = wz0 + qz * (42 + Math.floor(j / 3) * 52 + (rand() - 0.5) * 6);
            // Strictly skip buildings overlapping placed RealWorldVenue (Mall/IKEA/Costco/Garage) OR any winding roads (26m clearance)!
            if (venueClear && Math.hypot(gx - venueClear.x, gz - venueClear.z) < venueClear.r) continue;
            if (isNearAnyRoadInChunk(gx, gz, cx, cz, true, 26)) continue;

            const gy = sampleInfiniteGroundHeight(gx, gz);
            // 4-corner dry-land & slope verification — guarantees ZERO houses float over ocean or cliffs!
            const c1 = sampleInfiniteGroundHeight(gx + 11, gz + 11);
            const c2 = sampleInfiniteGroundHeight(gx - 11, gz + 11);
            const c3 = sampleInfiniteGroundHeight(gx + 11, gz - 11);
            const c4 = sampleInfiniteGroundHeight(gx - 11, gz - 11);
            const minCornerY = Math.min(gy, c1, c2, c3, c4);
            const maxCornerY = Math.max(gy, c1, c2, c3, c4);
            if (minCornerY < 1.6 || maxCornerY - minCornerY > 3.2) continue;

            const suburbanHeight = 9 + rand() * 21;
            const towerHeight = 34 + rand() * 135;
            const rawH = THREE.MathUtils.lerp(
              suburbanHeight,
              towerHeight,
              biome === 'megacity' ? hubTransitionWeight : 0
            );
            const env = computeStructuralEnvelope({
              rawWidth: 14 + rand() * 12,
              rawDepth: 14 + rand() * 12,
              targetHeight: rawH,
            });
            const rotY = Math.floor(rand() * 4) * (Math.PI / 2);
            const footprintW = Math.max(env.podiumW, env.shaftW, env.mechW * 1.35) * 0.5;
            const footprintD = Math.max(env.podiumD, env.shaftD, env.mechD * 1.35) * 0.5;
            if (overlapsAcceptedBuilding(gx, gz, footprintW, footprintD)) continue;
            acceptedFootprints.push({ x: gx, z: gz, halfW: footprintW, halfD: footprintD });
            const foundationBase = minCornerY - 2.2;
            const foundationExtra = gy - foundationBase;
            const roofTopY = gy + env.podiumH + env.shaftH;

            dummy.position.set(gx, foundationBase, gz);
            dummy.rotation.set(0, rotY, 0);
            dummy.scale.set(env.podiumW, env.podiumH + foundationExtra, env.podiumD);
            dummy.updateMatrix();
            podiumInst.setMatrixAt(placed, dummy.matrix);

            dummy.position.set(gx, gy + env.podiumH, gz);
            dummy.scale.set(env.shaftW, env.shaftH, env.shaftD);
            dummy.updateMatrix();
            shaftInst.setMatrixAt(placed, dummy.matrix);
            facadeBuildings.push({ x: gx, y: gy + env.podiumH, z: gz, width: env.shaftW, depth: env.shaftD, height: env.shaftH, rotation: rotY, tower: isMega, seed: chunkSeedBase + placed * 31 });

            if (isMega) {
              dummy.position.set(gx, roofTopY, gz);
              dummy.scale.set(env.mechW * 1.35, env.mechH * 1.05, env.mechD * 1.35);
              dummy.updateMatrix();
              clutterInst.setMatrixAt(placed, dummy.matrix);

              // NYC-style rooftop wooden water towers on mid-rises & metallic crown spires on supertalls
              if (rawH > 95) {
                spireSpots.push({ x: gx, y: roofTopY + env.mechH, z: gz, s: 1.0 + rand() * 1.2 });
              } else if (rand() < 0.65) {
                waterTowerSpots.push({
                  x: gx + (rand() - 0.5) * env.shaftW * 0.4,
                  y: roofTopY,
                  z: gz + (rand() - 0.5) * env.shaftD * 0.4,
                });
              }
            }

            const palArr = isMega ? megaPalette : suburbPalette;
            col
              .set(palArr[Math.floor(rand() * palArr.length)])
              .offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.14);
            shaftInst.setColorAt(placed, col);

            // Ground-floor NYC storefront awnings & vertical illuminated commercial signs on street-facing buildings
            const faceAngle = qz > 0 ? Math.PI : 0;
            if (isMega || j < 2) {
              const frontDist = env.podiumD * 0.5 + 0.9;
              awningSpots.push({
                x: gx + Math.sin(faceAngle) * frontDist,
                y: gy + 3.4,
                z: gz + Math.cos(faceAngle) * frontDist,
                rotY: faceAngle,
                color: awningColors[(chunkSeedBase + placed) % awningColors.length],
              });
              if (isMega && rand() < 0.78) {
                const sideOff = (placed % 2 === 0 ? 1 : -1) * (env.podiumW * 0.44);
                neonSpots.push({
                  x: gx + Math.cos(faceAngle) * sideOff + Math.sin(faceAngle) * (frontDist + 0.3),
                  y: gy + 6.2 + rand() * 5.0,
                  z: gz - Math.sin(faceAngle) * sideOff + Math.cos(faceAngle) * (frontDist + 0.3),
                  rotY: faceAngle,
                  color: neonColors[(chunkSeedBase + placed * 3) % neonColors.length],
                });
              }
            }

            // Make front-row buildings along streets enterable (4 per chunk = hundreds across the world!)
            if (j === 0) {
              const pool = isMega ? megaArchetypes : suburbArchetypes;
              const arch = pool[(chunkSeedBase + placed) % pool.length];
              const doorX = gx + Math.sin(faceAngle) * (env.podiumD * 0.5 + 0.35);
              const doorZ = gz + Math.cos(faceAngle) * (env.podiumD * 0.5 + 0.35);
              doorMarkerPositions.push({ x: doorX, y: gy + 0.15, z: doorZ, rotY: faceAngle });
              const labelPrefix: Record<InteriorArchetype, string> = {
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
              portals.push({
                id: arch,
                label: `${labelPrefix[arch]} #${((chunkSeedBase + placed * 13) % 899) + 100}`,
                worldPos: new THREE.Vector3(
                  gx + Math.sin(faceAngle) * (env.podiumD * 0.5 + 2.2),
                  gy + 1.8,
                  gz + Math.cos(faceAngle) * (env.podiumD * 0.5 + 2.2)
                ),
                triggerRadius: 7.5,
                seed: chunkSeedBase + placed * 19,
              });
            }

            placed++;
          }
        }
      }
      podiumInst.count = placed;
      shaftInst.count = placed;
      clutterInst.count = isMega ? placed : 0;
      podiumInst.instanceMatrix.needsUpdate = true;
      shaftInst.instanceMatrix.needsUpdate = true;
      if (isMega) clutterInst.instanceMatrix.needsUpdate = true;
      if (shaftInst.instanceColor) shaftInst.instanceColor.needsUpdate = true;
      podiumInst.computeBoundingSphere();
      shaftInst.computeBoundingSphere();
      cg.add(podiumInst, shaftInst);
      worldDetails.addFacadeDetails(cg, facadeBuildings);
      if (isMega) {
        clutterInst.computeBoundingSphere();
        cg.add(clutterInst);
      }

      // NYC Rooftop Water Towers
      if (waterTowerSpots.length > 0) {
        const wtInst = new THREE.InstancedMesh(waterTowerGeo, waterTowerMat, waterTowerSpots.length);
        waterTowerSpots.forEach((wt, idx) => {
          dummy.position.set(wt.x, wt.y, wt.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          wtInst.setMatrixAt(idx, dummy.matrix);
        });
        wtInst.instanceMatrix.needsUpdate = true;
        wtInst.computeBoundingSphere();
        cg.add(wtInst);
      }

      // Megacity Supertall Crown Spires
      if (spireSpots.length > 0) {
        const spInst = new THREE.InstancedMesh(spireGeo, sharedMats.roofMetal, spireSpots.length);
        spireSpots.forEach((sp, idx) => {
          dummy.position.set(sp.x, sp.y, sp.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, sp.s, 1);
          dummy.updateMatrix();
          spInst.setMatrixAt(idx, dummy.matrix);
        });
        spInst.instanceMatrix.needsUpdate = true;
        spInst.computeBoundingSphere();
        cg.add(spInst);
      }

      // Ground-Floor Storefront Awnings
      if (awningSpots.length > 0) {
        const awnInst = new THREE.InstancedMesh(awningGeo, awningMat, awningSpots.length);
        awningSpots.forEach((aw, idx) => {
          dummy.position.set(aw.x, aw.y, aw.z);
          dummy.rotation.set(0, aw.rotY, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          awnInst.setMatrixAt(idx, dummy.matrix);
          col.set(aw.color);
          awnInst.setColorAt(idx, col);
        });
        awnInst.instanceMatrix.needsUpdate = true;
        if (awnInst.instanceColor) awnInst.instanceColor.needsUpdate = true;
        awnInst.computeBoundingSphere();
        cg.add(awnInst);
      }

      // Illuminated Vertical Neon Commercial Blade Signs
      if (neonSpots.length > 0) {
        const neonInst = new THREE.InstancedMesh(neonSignGeo, neonSignMat, neonSpots.length);
        neonSpots.forEach((ns, idx) => {
          dummy.position.set(ns.x, ns.y, ns.z);
          dummy.rotation.set(0, ns.rotY, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          neonInst.setMatrixAt(idx, dummy.matrix);
          col.set(ns.color);
          neonInst.setColorAt(idx, col);
        });
        neonInst.instanceMatrix.needsUpdate = true;
        if (neonInst.instanceColor) neonInst.instanceColor.needsUpdate = true;
        neonInst.computeBoundingSphere();
        cg.add(neonInst);
      }

      if (doorMarkerPositions.length > 0) {
        const doorInst = new THREE.InstancedMesh(unitBox, doorGlowMat, doorMarkerPositions.length);
        doorMarkerPositions.forEach((dm, idx) => {
          dummy.position.set(dm.x, dm.y, dm.z);
          dummy.rotation.set(0, dm.rotY, 0);
          dummy.scale.set(2.4, 3.0, 0.35);
          dummy.updateMatrix();
          doorInst.setMatrixAt(idx, dummy.matrix);
        });
        doorInst.instanceMatrix.needsUpdate = true;
        doorInst.computeBoundingSphere();
        cg.add(doorInst);
      }

      // NYC-Level Street Infrastructure along chunk avenues: Streetlamps, Parked Cars, Benches, Hydrants & Sidewalk Crowds!
      if (centerY > 1.2) {
        const lampList: Array<{ x: number; y: number; z: number; rotY: number }> = [];
        const parkedList: Array<{ x: number; y: number; z: number; rotY: number; color: string }> = [];
        const benchList: Array<{ x: number; y: number; z: number; rotY: number }> = [];
        const hydrantList: Array<{ x: number; y: number; z: number }> = [];
        const pedList: Array<{ x: number; y: number; z: number; rotY: number; shirt: string; skin: string }> = [];

        const pedShirts = ['#2563eb', '#dc2626', '#16a34a', '#f59e0b', '#7c3aed', '#0ea5e9', '#e2e8f0', '#334155', '#ec4899'];
        const pedSkins = ['#f5d0b5', '#e4b38c', '#c68d63', '#8d5524', '#f1c29b'];

        for (let step = -120; step <= 120; step += 40) {
          if (Math.abs(step) < 28) continue; // keep intersections strictly clear
          for (const side of [-1, 1]) {
            // Along Z corridor
            const rz = wz0 + step;
            const roadCenterX = wx0 + getGlobalCorridorOffset(rz, cx);
            const roadNextX = wx0 + getGlobalCorridorOffset(rz + 6, cx);
            const zRoadYaw = Math.atan2(roadNextX - roadCenterX, 6);
            const zDeckY = sampleRoadDeckHeight(roadCenterX, rz, rz, cx, !isGlobalZ) + 0.06;
            const lx = roadCenterX + side * 7.8;
            const ly = Math.max(sampleInfiniteGroundHeight(lx, rz), zDeckY - 0.1);
            if (ly > 1.4 && (!venueClear || Math.hypot(lx - venueClear.x, rz - venueClear.z) > venueClear.r)) {
              lampList.push({ x: lx, y: ly + 0.06, z: rz, rotY: side === 1 ? Math.PI : 0 });
              if (Math.abs(step) % 80 === 40 && side === 1) {
                hydrantList.push({ x: lx + 0.7, y: ly + 0.08, z: rz + 3.5 });
              } else if (Math.abs(step) % 80 === 0 && side === -1) {
                benchList.push({ x: lx - 1.6, y: ly + 0.08, z: rz + 4.5, rotY: Math.PI * 0.5 });
              }
              // Curbside parked cars seated cleanly ON the outer road shoulder parallel to the road tangent!
              if (rand() < (0.18 + chunkRegion.populationDensity * 0.4)) {
                const pz = rz + 12;
                const pCenterX = wx0 + getGlobalCorridorOffset(pz, cx);
                const pNextX = wx0 + getGlobalCorridorOffset(pz + 5, cx);
                const pYaw = Math.atan2(pNextX - pCenterX, 5);
                const px = pCenterX + side * 4.1;
                const pDeckY = sampleRoadDeckHeight(pCenterX, pz, pz, cx, !isGlobalZ) + 0.06;
                const py = Math.max(sampleInfiniteGroundHeight(px, pz) + 0.25, pDeckY + 0.28);
                if (py > 1.4) {
                  parkedList.push({
                    x: px,
                    y: py,
                    z: pz,
                    rotY: side === 1 ? pYaw : pYaw + Math.PI,
                    color: wildPalette[Math.floor(rand() * wildPalette.length)],
                  });
                }
              }
              // Sidewalk pedestrians strolling cleanly outside the curb
              const pCountHere = Math.max(1, Math.round((isMega ? 2 : 1) * (0.55 + chunkRegion.populationDensity * 0.45)));
              for (let k = 0; k < pCountHere; k++) {
                const ppx = lx + side * (1.6 + rand() * 1.4);
                const ppz = rz + (rand() - 0.5) * 18;
                const ppy = Math.max(sampleInfiniteGroundHeight(ppx, ppz), zDeckY - 0.12);
                if (ppy > 1.4) {
                  pedList.push({
                    x: ppx,
                    y: ppy + 0.05,
                    z: ppz,
                    rotY: zRoadYaw + (rand() - 0.5) * 0.8,
                    shirt: pedShirts[Math.floor(rand() * pedShirts.length)],
                    skin: pedSkins[Math.floor(rand() * pedSkins.length)],
                  });
                }
              }
            }

            // Along X corridor
            const rx = wx0 + step;
            const roadCenterZ = wz0 + getGlobalCorridorOffset(rx, cz);
            const roadNextZ = wz0 + getGlobalCorridorOffset(rx + 6, cz);
            const xRoadYaw = Math.atan2(6, roadNextZ - roadCenterZ);
            const xDeckY = sampleRoadDeckHeight(rx, roadCenterZ, rx, cz, !isGlobalX);
            const lz = roadCenterZ + side * 7.8;
            const lzy = Math.max(sampleInfiniteGroundHeight(rx, lz), xDeckY - 0.1);
            if (lzy > 1.4 && (!venueClear || Math.hypot(rx - venueClear.x, lz - venueClear.z) > venueClear.r)) {
              lampList.push({ x: rx, y: lzy + 0.06, z: lz, rotY: side === 1 ? -Math.PI * 0.5 : Math.PI * 0.5 });
              if (rand() < (0.16 + chunkRegion.populationDensity * 0.36)) {
                const px = rx + 12;
                const pCenterZ = wz0 + getGlobalCorridorOffset(px, cz);
                const pNextZ = wz0 + getGlobalCorridorOffset(px + 5, cz);
                const pYaw = Math.atan2(5, pNextZ - pCenterZ);
                const pz = pCenterZ + side * 4.1;
                const pDeckY = sampleRoadDeckHeight(px, pCenterZ, px, cz, !isGlobalX);
                const py = Math.max(sampleInfiniteGroundHeight(px, pz) + 0.25, pDeckY + 0.28);
                if (py > 1.4) {
                  parkedList.push({
                    x: px,
                    y: py,
                    z: pz,
                    rotY: side === 1 ? pYaw : pYaw + Math.PI,
                    color: wildPalette[Math.floor(rand() * wildPalette.length)],
                  });
                }
              }
              if (isMega && rand() < 0.72) {
                const ppx = rx + (rand() - 0.5) * 16;
                const ppz = lz + side * (1.6 + rand() * 1.3);
                const ppy = Math.max(sampleInfiniteGroundHeight(ppx, ppz), xDeckY - 0.12);
                if (ppy > 1.4) {
                  pedList.push({
                    x: ppx,
                    y: ppy + 0.05,
                    z: ppz,
                    rotY: xRoadYaw + (rand() - 0.5) * 0.8,
                    shirt: pedShirts[Math.floor(rand() * pedShirts.length)],
                    skin: pedSkins[Math.floor(rand() * pedSkins.length)],
                  });
                }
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
          const pkChassis = new THREE.InstancedMesh(wChassisGeo, wChassisMat, parkedList.length);
          const pkCabin = new THREE.InstancedMesh(wCabinGeo, wCabinMat, parkedList.length);
          parkedList.forEach((pk, idx) => {
            dummy.position.set(pk.x, pk.y, pk.z);
            dummy.rotation.set(0, pk.rotY, 0);
            dummy.scale.set(1.9, 1.12, 4.4);
            dummy.updateMatrix();
            pkChassis.setMatrixAt(idx, dummy.matrix);
            col.set(pk.color);
            pkChassis.setColorAt(idx, col);

            dummy.position.set(pk.x, pk.y + 0.8, pk.z);
            dummy.scale.set(1.62, 0.72, 2.35);
            dummy.updateMatrix();
            pkCabin.setMatrixAt(idx, dummy.matrix);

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
              primaryMesh: pkChassis,
              secondaryMesh: pkCabin,
              instanceIdx: idx,
              hijacked: false,
            });
          });
          pkChassis.instanceMatrix.needsUpdate = true;
          pkCabin.instanceMatrix.needsUpdate = true;
          if (pkChassis.instanceColor) pkChassis.instanceColor.needsUpdate = true;
          pkChassis.computeBoundingSphere();
          pkCabin.computeBoundingSphere();
          cg.add(pkChassis, pkCabin);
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

        if (pedList.length > 0) {
          const pBodies = new THREE.InstancedMesh(pedBodyGeo, pedBodyMat, pedList.length);
          const pHeads = new THREE.InstancedMesh(pedHeadGeo, pedHeadMat, pedList.length);
          pedList.forEach((pd, idx) => {
            const sc = 0.95 + (idx % 3) * 0.06;
            dummy.position.set(pd.x, pd.y, pd.z);
            dummy.rotation.set(0, pd.rotY, 0);
            dummy.scale.setScalar(sc);
            dummy.updateMatrix();
            pBodies.setMatrixAt(idx, dummy.matrix);
            pHeads.setMatrixAt(idx, dummy.matrix);
            col.set(pd.shirt);
            pBodies.setColorAt(idx, col);
            col.set(pd.skin);
            pHeads.setColorAt(idx, col);
            grabbables.push({
              kind: 'pedestrian',
              label: 'City Pedestrian',
              x: pd.x,
              y: pd.y + 0.95,
              z: pd.z,
              yaw: pd.rotY,
              scaleX: sc,
              scaleY: sc,
              scaleZ: sc,
              colorHex: pd.shirt,
              accentHex: pd.skin,
              radius: 0.9,
              mass: 0.75,
              organic: true,
              primaryMesh: pBodies,
              secondaryMesh: pHeads,
              instanceIdx: idx,
              hijacked: false,
            });
          });
          pBodies.instanceMatrix.needsUpdate = true;
          pHeads.instanceMatrix.needsUpdate = true;
          if (pBodies.instanceColor) pBodies.instanceColor.needsUpdate = true;
          if (pHeads.instanceColor) pHeads.instanceColor.needsUpdate = true;
          pBodies.computeBoundingSphere();
          pHeads.computeBoundingSphere();
          cg.add(pBodies, pHeads);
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
            y: ty + 3.2 * sc,
            z: tz,
            yaw: rotY,
            scaleX: sc,
            scaleY: sc,
            scaleZ: sc,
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

    // Regional road hierarchy: every second corridor is an arterial, every fourth
    // is a wider motorway. Widths respond to the same urban-density field used by
    // city streets, so the network naturally narrows as it leaves built-up regions.
    if (biome !== 'ocean') {
      const isMtn = biome === 'mountains' || biome === 'canyon' || biome === 'fjord';
      const isMotorwayZ = Math.abs(cx) % 4 === 0;
      const isMotorwayX = Math.abs(cz) % 4 === 0;
      const arterialWidth = THREE.MathUtils.lerp(8.2, 11.6, chunkRegion.roadDensity);
      const motorwayWidth = THREE.MathUtils.lerp(13.2, 16.4, chunkRegion.roadDensity);
      if (Math.abs(cx) % 2 === 0) {
        const roadW = isMtn ? 8.4 : isMotorwayZ ? motorwayWidth : arterialWidth;
        buildTerrainRoadRibbon(cg, disposableGeos, 'z', wx0, wz0, cx, roadW, isMtn);
      }
      if (Math.abs(cz) % 2 === 0) {
        const roadW = isMtn ? 8.4 : isMotorwayX ? motorwayWidth : arterialWidth;
        buildTerrainRoadRibbon(cg, disposableGeos, 'x', wx0, wz0, cz, roadW, isMtn);
      }
    }

    // Streamed chunks use shared materials already configured at startup;
    // cap anisotropy at 4 to avoid excessive sampler cost on mobile/VR GPUs.
    applyWorldQualityPass(cg, { maxAnisotropy: 4, castShadows: false, seed: chunkSeedBase });
    group.add(cg);
    return { key, cx, cz, biome, detailScale, group: cg, disposableGeos, portals, grabbables };
  }

  function disposeChunk(ch: StreamedChunk): void {
    group.remove(ch.group);
    for (const g of ch.disposableGeos) g.dispose();
  }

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

  const update = (
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    activeHubRoads: RoadLaneSpec[] = []
  ) => {
    const isNaturalTerrainHub =
      activeHubId === 'grand-canyon' ||
      activeHubId === 'swiss-alps' ||
      activeHubId === 'great-wall' ||
      activeHubId === 'giza';
    // Hide horizon guide threads within 2,400m so ZERO orange beams ever loom behind landmarks!
    const beaconSqCutoff = 2400 * 2400;
    for (const b of beaconEntries) {
      const dx = worldX - b.x;
      const dz = worldZ - b.z;
      b.mesh.visible = dx * dx + dz * dz > beaconSqCutoff;
    }

    const pcx = Math.round(worldX / CHUNK_SIZE);
    const pcz = Math.round(worldZ / CHUNK_SIZE);
    const hubKey =
      activeHubId && activeHubOrigin ? `${activeHubId}:${activeHubOrigin[0]},${activeHubOrigin[1]}` : 'none';
    if (hubKey !== roadConnectorHubKey) {
      rebuildCityRoadConnectors(activeHubOrigin, isNaturalTerrainHub ? [] : activeHubRoads);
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
        const distSq = dx * dx + dz * dz;
        const desiredDetailScale = distSq <= 2 ? 1 : distSq <= 8 ? 0.78 : 0.56;
        const needsDetailUpgrade = ch.detailScale + 0.01 < desiredDetailScale;
        const coveredByHero = isChunkOwnedByHeroCity(ch.cx, ch.cz);

        if (dx > EVICT_RADIUS || dz > EVICT_RADIUS || coveredByHero || needsDetailUpgrade) {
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
          if (chunks.has(key)) continue;
          if (isChunkOwnedByHeroCity(cx, cz)) continue;
          const distSq = ox * ox + oz * oz;
          if ((!initialSpawnBuilt || teleported) && ox === 0 && oz === 0) {
            // Build only the player's current chunk synchronously. Building the full 3x3
            // spawn/teleport ring here can create a large single-frame CPU and GPU-upload
            // spike on standalone VR hardware. Neighbour chunks are streamed below.
            chunks.set(key, buildChunk(cx, cz));
            portalsDirty = true;
          } else {
            const detailScale = distSq <= 2 ? 1 : distSq <= 8 ? 0.78 : 0.56;
            pendingChunks.push({ cx, cz, key, distSq, detailScale });
          }
        }
      }
      pendingChunks.sort((a, b) => a.distSq - b.distSq);
      initialSpawnBuilt = true;
    }

    // Quest 3 90Hz time-sliced streaming: build at most 1 queued outer chunk per frame!
    if (pendingChunks.length > 0) {
      const next = pendingChunks.shift()!;
      if (!chunks.has(next.key) && !isChunkOwnedByHeroCity(next.cx, next.cz)) {
        chunks.set(next.key, buildChunk(next.cx, next.cz, next.detailScale));
        portalsDirty = true;
      }
    }

    const biome = sampleInfiniteBiome(worldX, worldZ);
    const groundHeight = sampleInfiniteGroundHeight(worldX, worldZ);
    return { biomeName: BIOME_LABELS[biome], biomeKind: biome, groundHeight };
  };

  // Surroundings-Aware AI Traffic driving continuously on wild countryside highways & winding mountain pathways!
  const updateTraffic = (
    _elapsed: number,
    dt: number,
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null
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

    for (let i = 0; i < WILD_CAR_COUNT; i++) {
      const c = wildCars[i];
      const roadLine = c.corridorIdx * CHUNK_SIZE;
      const laneOff = c.dir === 1 ? 2.5 : -2.5;

      // Re-anchor car smoothly to a nearby highway corridor if the player flew far away
      const curX = c.axis === 'z' ? roadLine : c.pos;
      const curZ = c.axis === 'z' ? c.pos : roadLine;
      if (Math.abs(curX - worldX) > 780 || Math.abs(curZ - worldZ) > 780 || !c.visible) {
        const ringOff = ((i % 3) - 1) * 2;
        c.corridorIdx = (c.axis === 'z' ? baseCx : baseCz) + ringOff;
        c.pos = (c.axis === 'z' ? worldZ : worldX) + ((i * 73) % 900) - 450;
        c.visible = true;
      }

      const activeRoadLine = c.corridorIdx * CHUNK_SIZE;
      const latCenter = getGlobalCorridorOffset(c.pos, c.corridorIdx);
      const wx = c.axis === 'z' ? activeRoadLine + latCenter + laneOff : c.pos;
      const wz = c.axis === 'z' ? c.pos : activeRoadLine + latCenter + laneOff;
      const simulationInterval = getWorldSimulationInterval(Math.hypot(wx - worldX, wz - worldZ));
      c.simulationAccumulator = Math.min(0.25, c.simulationAccumulator + safeDt);
      if (simulationInterval > 0 && c.simulationAccumulator < simulationInterval) continue;
      const carDt = c.simulationAccumulator;
      c.simulationAccumulator = 0;

      const biome = sampleInfiniteBiome(wx, wz);
      // Hide inside the active authored city core, where its own traffic simulation runs.
      const trafficRegion = sampleUrbanRegion(wx, wz, urbanRegionScratch);
      const inHeroFlatCore =
        !isNaturalHub &&
        activeHubOrigin !== null &&
        trafficRegion.coreDensity > 0.96;
      const hNowRaw = sampleInfiniteGroundHeight(wx, wz);

      if (c.hijacked || inHeroFlatCore || biome === 'ocean' || hNowRaw < 0.35) {
        // Hide hijacked, off-road/ocean or inside hero core and gently turn around if hitting shoreline!
        if (!c.hijacked && !inHeroFlatCore && hNowRaw < 0.35) {
          c.dir = c.dir === 1 ? -1 : 1;
          c.pos += c.dir * 22;
        }
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        wChassisInst.setMatrixAt(i, dummy.matrix);
        wCabinInst.setMatrixAt(i, dummy.matrix);
        wHeadInst.setMatrixAt(i, dummy.matrix);
        wTailInst.setMatrixAt(i, dummy.matrix);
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
      if (sampleInfiniteGroundHeight(lookX, lookZ) < 0.48) {
        c.dir = c.dir === 1 ? -1 : 1;
        c.speed = 3.0;
      }

      for (let j = 0; j < WILD_CAR_COUNT; j++) {
        if (j === i) continue;
        const other = wildCars[j];
        if (other.axis !== c.axis || other.corridorIdx !== c.corridorIdx || other.dir !== c.dir) continue;
        const delta = (other.pos - c.pos) * c.dir;
        if (delta > -2 && delta < 24) {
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

      const axisLift = c.axis === 'z' ? 0.05 : 0.0;
      const hDeckCenter = sampleRoadDeckHeight(wx, wz, c.pos, c.corridorIdx) + axisLift;
      const hAhead = sampleRoadDeckHeight(ax, az, aheadWorldAlong, c.corridorIdx) + axisLift;
      const hBehind = sampleRoadDeckHeight(bx, bz, behindWorldAlong, c.corridorIdx) + axisLift;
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
      const chassisBaseY = 0.24;
      dummy.position.set(wx + upX * chassisBaseY, cy + upY * chassisBaseY, wz + upZ * chassisBaseY);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(c.width, c.height, c.length);
      dummy.updateMatrix();
      wChassisInst.setMatrixAt(i, dummy.matrix);

      const cabH = c.height * 0.64;
      const cabBaseY = chassisBaseY + c.height * 0.72;
      const cabBack = -c.length * 0.05;
      dummy.position.set(
        wx + upX * cabBaseY + fwdX * cabBack,
        cy + upY * cabBaseY + fwdY * cabBack,
        wz + upZ * cabBaseY + fwdZ * cabBack
      );
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(c.width * 0.86, cabH, c.length * 0.54);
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

      const wb = c.length * 0.31;
      const th = c.width * 0.47;
      let wi = i * 4;
      for (const lz of [-wb, wb]) {
        for (const lx of [-th, th]) {
          dummy.position.set(
            wx + rightX * lx + upX * 0.36 + fwdX * lz,
            cy + upY * 0.36 + fwdY * lz,
            wz + rightZ * lx + upZ * 0.36 + fwdZ * lz
          );
          dummy.rotation.set(pitch, yaw, 0, 'YXZ');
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
  };

  const dispose = () => {
    worldDetails.dispose();
    for (const ch of chunks.values()) {
      disposeChunk(ch);
    }
    chunks.clear();
    cityRoadConnectorGroup.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    cityRoadConnectorGroup.clear();
    archetypes.dispose();
    organicTrees.dispose();
    boulderGeo.dispose();
    icebergGeo.dispose();
    canopyClusterGeo.dispose();
    unitBox.dispose();
    hayCylGeo.dispose();
    lavaPoolGeo.dispose();
    doorGlowMat.dispose();
    mountainRoadMat.dispose();
    wildHighwayMat.dispose();
    embankmentMat.dispose();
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
    parkBenchGeo.dispose();
    hydrantGeo.dispose();
    lampPoleGeo.dispose();
    lampBulbGeo.dispose();
    waterTowerGeo.dispose();
    spireGeo.dispose();
    awningGeo.dispose();
    neonSignGeo.dispose();
    pedBodyGeo.dispose();
    pedHeadGeo.dispose();
    lampPoleMat.dispose();
    lampGlowMat.dispose();
    hydrantMat.dispose();
    benchMat.dispose();
    waterTowerMat.dispose();
    awningMat.dispose();
    neonSignMat.dispose();
    pedBodyMat.dispose();
    pedHeadMat.dispose();
    bambooHutMat.dispose();
    timberCabinMat.dispose();
    geothermalOutpostMat.dispose();
    Object.values(sharedMats).forEach((m) => m.dispose());
    regionBeacons.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  };

  const _zeroMat = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);

  const hijackNearestWorldProp = (
    worldOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxRange: number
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

    for (const ch of chunks.values()) {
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
      c.hijacked = true;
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
      bestItem.savedPrimary = new THREE.Matrix4();
      bestItem.primaryMesh.getMatrixAt(bestItem.instanceIdx, bestItem.savedPrimary);
      bestItem.primaryMesh.setMatrixAt(bestItem.instanceIdx, _zeroMat);
      bestItem.primaryMesh.instanceMatrix.needsUpdate = true;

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
        if (g.savedPrimary) {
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
    update,
    updateTraffic,
    getGroundHeightAt: sampleInfiniteGroundHeight,
    damageTerrainAt,
    getActivePortals,
    hijackNearestWorldProp,
    restoreAllHijackedProps,
    dispose,
  };
}

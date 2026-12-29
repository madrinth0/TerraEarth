import * as THREE from 'three';
import { deepen } from './surfaceTextures';
import { composeWatershedNetwork, getWorldSimulationInterval } from './worldSystems';
import { DESTINATIONS, findNearestWorldDestination } from '../data/destinations';
import type { DestinationId } from '../types';
import { buildCarBody, buildCarCabin, cabinStyle } from './carBody';
import { createHeadlightBeams, GroundShadows, isMoverNight } from './moverGround';
import { GrassField } from './grassField';
import { StaticBatcher } from './staticBatcher';
import { applyFoliageShader, createBroadCrown } from './foliage';
import { CityArchitecture, type ArchStyle, type BuildingSpec } from './cityArchitecture';
import { tintForStyle } from './cityLayout';
import { manageInstancesIn } from './instanceLod';
import {
  buildDualLampGeo,
  type RoadLaneSpec,
} from './livingCity';
import { createWildflowerMaterial,
  createFireHydrantGeo,
  createImperfectBuildingArchetypes,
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
    viewerY?: number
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
const COLORADO_BED = 6;

/** Distance from the centre line of the Colorado River, which follows the canyon floor. */
function distanceToColorado(localX: number, localZ: number): number {
  return Math.abs(localX - Math.sin(localZ * 0.0032) * 245 - Math.cos(localZ * 0.0074) * 72 - Math.sin(localZ * 0.0011) * 320);
}

export function getGrandCanyonHeightAt(localX: number, localZ: number): number {
  const distFromMain = distanceToColorado(localX, localZ);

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

  return Math.max(
    COLORADO_BED,
    COLORADO_BED + stepped + butte + ridgeNoise * THREE.MathUtils.smoothstep(distFromGorge, 30, 140)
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

function sampleNaturalGroundHeight(worldX: number, worldZ: number): number {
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
  const pad = cityPad(urbanRegion.distance);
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
  let authority = 1 - cityPad(sampleUrbanRegion(worldX, worldZ, roadRegionScratch).distance);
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

/** Highways end at the open sea and at the rim of the canyon, and nowhere else. */
function highwayExistsAt(worldX: number, worldZ: number, axis: 'x' | 'z'): boolean {
  if (!highwayLandAt(worldX, worldZ)) return false;
  if (sampleNaturalGroundHeight(worldX, worldZ) > -0.5) return true;
  // A bridge is only worth building if it reaches dry land both ways.
  return [-1, 1].every((way) => {
    for (let ahead = 40; ahead <= 400; ahead += 40) {
      const x = axis === 'x' ? worldX + way * ahead : worldX, z = axis === 'z' ? worldZ + way * ahead : worldZ;
      if (!highwayLandAt(x, z)) return false;
      if (sampleNaturalGroundHeight(x, z) > -0.5) return true;
    }
    return false;
  });
}

function highwayLandAt(worldX: number, worldZ: number): boolean {
  const biome = sampleInfiniteBiome(worldX, worldZ);
  if (biome === 'ocean' || biome === 'coral-atoll') return false;
  if (sampleNaturalGroundHeight(worldX, worldZ) < -6.5) return false;
  if (Math.hypot(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]) < 2200) return sampleNaturalGroundHeight(worldX, worldZ) > 162;
  return true;
}

// Continuous per-vertex biome surface color with smooth 5-tap spatial alpha-blended splat transitions across biome boundaries (ZERO overlapping coplanar biome meshes!)
const _ruralCol = new THREE.Color('#86905a');
const _tmpColA = new THREE.Color();
const _tmpColB = new THREE.Color();
const _splatTapCol = new THREE.Color();
const evalBiomeBaseColor = (b: InfiniteBiomeKind, gx: number, gz: number, y: number, micro: number, target: THREE.Color) => {
  if (b === 'canyon' || b === 'badlands-mesa') {
    if (y < 26) target.set(b === 'badlands-mesa' ? '#7d5443' : '#6e5344');
    else if (y < 78) target.set(b === 'badlands-mesa' ? '#a86e52' : '#a3624a');
    else if (y < 140) target.set(b === 'badlands-mesa' ? '#bd8a68' : '#bf8460');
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
  primaryMesh: THREE.InstancedMesh;
  secondaryMesh?: THREE.InstancedMesh;
  instanceIdx: number;
  hijacked: boolean;
  savedPrimary?: THREE.Matrix4;
  savedSecondary?: THREE.Matrix4;
}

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
    return ground;
  };
  const resetTerrainDamage = () => refreshAround(clearTerrainDamage());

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
    opts?: Parameters<typeof applyWeatherSurfaceShader>[2]
  ) => applyWeatherSurfaceShader(mat, uniforms, opts);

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
    sidewalk: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.slabs,
        normalMap: textures.slabsNormal,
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
    barnWood: new THREE.MeshStandardMaterial({ map: textures.planks, normalMap: textures.planksNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#9c362c', roughness: 0.86 }),
    roofMetal: new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      normalMap: textures.corrugatedMetalNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: '#64748b',
      roughness: 0.42,
      metalness: 0.68,
    }),
    hay: new THREE.MeshStandardMaterial({ map: textures.hay, color: '#c9c4b4', roughness: 0.94 }),
    trunk: new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.42, 0.42), color: '#b08d72', roughness: 0.96 }),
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
    adobeHut: new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#c89d70', roughness: 0.93, metalness: 0.02 }),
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
    const pierPositions: Array<{ x: number; yTop: number; z: number; ground: number; yaw: number }> = [];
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
        pierPositions.push({ x: cxWorld, yTop: (yL + yR) * 0.5, z: czWorld, ground: hCenterRaw, yaw: Math.atan2(tx, tz) });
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
      const piers = new THREE.InstancedMesh(unitBox, embankmentMat, pierPositions.length);
      pierPositions.forEach((pp, idx) => {
        // The unit box stands on its base: from the bed up to the underside of the deck.
        const pierH = pp.yTop - 1.3 - (pp.ground - 2);
        dummy.position.set(pp.x, pp.ground - 2, pp.z);
        dummy.rotation.set(0, pp.yaw, 0);
        dummy.scale.set(width * 0.55, pierH, 1.5);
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
        const end = new THREE.Vector3(
          target.x,
          sampleRoadDeckHeight(target.x, target.z),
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
        const rows = points.map((point, i) => {
          const tangent = curve.getTangent(i / (points.length - 1)).normalize();
          // Urban connectors gradually narrow into rural roads instead of
          // keeping an oversized city-street width all the way to the highway.
          const half = THREE.MathUtils.lerp(5.8, 9.2, sampleUrbanRegion(point.x, point.z, urbanRegionScratch).roadDensity) / 2;
          const perpX = -tangent.z, perpZ = tangent.x;
          let ground = -Infinity;
          for (const side of [-1.3, 0, 1.3]) ground = Math.max(ground, sampleInfiniteGroundHeight(point.x + perpX * half * side, point.z + perpZ * half * side));
          return { x: point.x, z: point.z, perpX, perpZ, half, ground };
        });
        rows.forEach((row, i) => {
          // Averaged along its length, but never buried.
          let mean = 0, count = 0;
          for (let k = Math.max(0, i - 3); k <= Math.min(rows.length - 1, i + 3); k++, count++) mean += rows[k].ground;
          const y = Math.max(mean / count, row.ground) + 0.3;
          const v = i * distance / Math.max(1, points.length - 1) / 18;
          for (const [side, drop, u] of [[1.35, 1.8, 2], [1, 0, 0], [-1, 0, 1], [-1.35, 1.8, 2]]) {
            positions.push(row.x + row.perpX * row.half * side, y - drop, row.z + row.perpZ * row.half * side);
            uvs.push(u, v);
          }
          if (i > 0) {
            for (let k = 0; k < 3; k++) {
              const a = (i - 1) * 4 + k, c = i * 4 + k;
              indices.push(a, c, a + 1, a + 1, c, c + 1);
            }
          }
        });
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
    simulationAccumulator: number;
  }

  const WILD_CAR_COUNT = 44;
  const wildCars: WildCarAgent[] = [];
  const wChassisGeo = buildCarBody();
  const wCabinGeo = buildCarCabin();
  const wLampGeo = buildDualLampGeo();
  const wWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10);
  wWheelGeo.rotateZ(Math.PI / 2);

  const wChassisMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.25, vertexColors: true });
  const wCabinMat = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0.3, vertexColors: true });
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
      simulationAccumulator: 0,
    });
    wChassisInst.setColorAt(i, col);
    wCabinInst.setColorAt(i, col);
  }
  if (wChassisInst.instanceColor) wChassisInst.instanceColor.needsUpdate = true;
  const wildShadows = new GroundShadows(WILD_CAR_COUNT);
  const wildBeams = createHeadlightBeams(WILD_CAR_COUNT);
  group.add(wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst, wildShadows.mesh, wildBeams);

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
    const step = CHUNK_SIZE / divisions;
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
      const colorado = hub === CANYON_ORIGIN && hubDistance < 1800;
      let f = colorado
        ? (34 - distanceToColorado(worldX - hub[0], worldZ - hub[1])) / 20
        : Math.min(streamStrength(worldX, worldZ), (hubDistance - 720) / 80);
      // Roads cross on dry ground; the stream passes underneath.
      if (f <= -1 || (!colorado && isNearGlobalHighway(worldX, worldZ, 22))) continue;
      const height = sampleInfiniteGroundHeight(worldX, worldZ);
      // The canyon floor is level, so its river is too and meets the banks in a clean line.
      bed[i] = colorado ? COLORADO_BED : height;
      // Standing water cannot lie on a hillside, nor below the tide line.
      const grade = Math.max(
        Math.abs(sampleInfiniteGroundHeight(worldX + step, worldZ) - height),
        Math.abs(sampleInfiniteGroundHeight(worldX, worldZ + step) - height)
      ) / step;
      if (!colorado) f = Math.min(f, (0.075 - grade) / 0.04, (height - 1.4) / 0.4);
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
  const pedBodyGeo = new THREE.CapsuleGeometry(0.24, 0.88, 6, 12);
  pedBodyGeo.translate(0, 0.68, 0);
  const pedHeadGeo = new THREE.SphereGeometry(0.19, 14, 10);
  pedHeadGeo.translate(0, 1.52, 0);

  const lampPoleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.52, metalness: 0.68 });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  const hydrantMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.48, metalness: 0.22 });
  const benchMat = new THREE.MeshStandardMaterial({ map: textures.planks, normalMap: textures.planksNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#8d6442', roughness: 0.86 });
  const pedBodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 });
  const pedHeadMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 });
  const bambooHutMat = new THREE.MeshStandardMaterial({ map: textures.hay, normalMap: getProceduralNormalMap(textures.hay), normalScale: new THREE.Vector2(0.2, 0.2), color: '#c4a66a', roughness: 0.92 });
  const timberCabinMat = new THREE.MeshStandardMaterial({ map: textures.planks, normalMap: textures.planksNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#875c3c', roughness: 0.9 });
  const geothermalOutpostMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#475569', roughness: 0.62, metalness: 0.45 });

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

      // Desert Saguaro Cacti & Spiny Agave Succulents across Desert, Badlands, Canyon & Savanna
      if (biome === 'desert' || biome === 'badlands-mesa' || biome === 'canyon' || biome === 'savanna') {
        const cactusTarget = biome === 'desert' ? 34 : 20;
        const cacti = new THREE.InstancedMesh(organicTrees.desertCactusAgave, sharedMats.cactusFoliage, cactusTarget);
        let cPlaced = 0;
        for (let i = 0; i < cactusTarget * 2 && cPlaced < cactusTarget; i++) {
          const cxPos = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 28);
          const czPos = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 28);
          if (isOffLimits(cxPos, czPos, 17)) continue;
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
        const dwellingGeo = isDesertHutBiome ? archetypes.desertAdobeHut : archetypes.stuccoVilla;
        const dwellingMat = isDesertHutBiome ? sharedMats.adobeHut : sharedMats.sandstoneBldg;
        const houses = new THREE.InstancedMesh(dwellingGeo, dwellingMat, count);
        const hutDoorPositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];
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
              rotY,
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
              rotY,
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
      const localStreetWidth = THREE.MathUtils.lerp(7.2, 10.6, chunkRegion.roadDensity);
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
      const halfChunk = CHUNK_SIZE / 2;
      for (let row = 0; row < rows; row++) {
        for (const axis of ['z', 'x'] as const) {
          for (const side of [-1, 1]) {
            for (let along = -halfChunk + lot / 2; along < halfChunk; along += lot) {
              if (Math.abs(along) > 24) candidateLots.push({ along, row, side, axis });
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

      const doorMarkerPositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];
      const specs: BuildingSpec[] = [];
      const megaArchetypes: InteriorArchetype[] = ['office', 'penthouse', 'cafe', 'shop', 'museum', 'apartment'];
      const suburbArchetypes: InteriorArchetype[] = ['house', 'apartment', 'cafe', 'shop', 'library'];
      const acceptedFootprints: Array<{ x: number; z: number; halfW: number; halfD: number }> = [];
      const quadrantDoors = new Set<string>();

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

        const setback = localStreetWidth / 2 + (isHouse ? 11 : 6.5) + row * (isMega ? 42 : 34) + depth / 2;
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
        const roadClearance = localStreetWidth / 2 + 3.5 + Math.min(halfW, halfD);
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

        // One enterable building per quadrant, on the street front.
        const quadrant = `${gx > wx0},${gz > wz0}`;
        if (row === 0 && !quadrantDoors.has(quadrant)) {
          quadrantDoors.add(quadrant);
          const pool = isMega ? megaArchetypes : suburbArchetypes;
          const index = specs.length;
          const arch = pool[(chunkSeedBase + index) % pool.length];
          const front = (distance: number, y: number) =>
            new THREE.Vector3(gx + Math.sin(rotY) * (depth * 0.5 + distance), y, gz + Math.cos(rotY) * (depth * 0.5 + distance));
          const door = front(0.12, baseY + 0.1);
          doorMarkerPositions.push({ x: door.x, y: door.y, z: door.z, rotY });
          portals.push({
            id: arch,
            label: `${INTERIOR_LABELS[arch]} #${((chunkSeedBase + index * 13) % 899) + 100}`,
            worldPos: front(2.2, baseY + 1.7),
            rotY,
            triggerRadius: 7.5,
            seed: chunkSeedBase + index * 19,
          });
        }
      }
      yield;
      if (specs.length > 0) {
        architecture = new CityArchitecture(specs, sharedMats.cityFacade, CHUNK_SIZE);
        architecture.group.position.set(wx0 - halfChunk, 0, wz0 - halfChunk);
        cg.add(architecture.group);
      }
      yield;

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

      yield;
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
            const zDeckY = sampleRoadDeckHeight(roadCenterX, rz, !isGlobalZ) + 0.06;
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
                const pDeckY = sampleRoadDeckHeight(pCenterX, pz, !isGlobalZ) + 0.06;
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
            const xDeckY = sampleRoadDeckHeight(rx, roadCenterZ, !isGlobalX);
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
                const pDeckY = sampleRoadDeckHeight(px, pCenterZ, !isGlobalX);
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
            pkCabin.setColorAt(idx, col);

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

    yield;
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
    applyWorldQualityPass(cg, { maxAnisotropy: 4, castShadows: false });
    yield;
    manageInstancesIn(cg, { maxDistance: 620, lodDistance: 48 });
    return { key, cx, cz, biome, detailScale, group: cg, disposableGeos, architecture, batcher, portals, grabbables };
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
  };
  let grassHub: { x: number; z: number; radius: number } | null = null;
  const grass = new GrassField(uniforms, (x, z, color) => {
    if (grassHub && Math.hypot(x - grassHub.x, z - grassHub.z) < grassHub.radius) return null;
    const biome = sampleInfiniteBiome(x, z);
    const spec = GRASS[biome];
    if (!spec) return null;
    const y = sampleInfiniteGroundHeight(x, z);
    if (y < 0.5) return null;
    const cx = Math.round(x / CHUNK_SIZE);
    const cz = Math.round(z / CHUNK_SIZE);
    if (isNearAnyRoadInChunk(x, z, cx, cz, biome === 'suburbs', 9)) return null;
    const slope = Math.hypot(sampleInfiniteGroundHeight(x + 1, z) - y, sampleInfiniteGroundHeight(x, z + 1) - y);
    if (slope > 0.75) return null;
    sampleSeamlessTerrainColor(x, z, y, slope, color);
    // Meadow patches: thick in places, worn thin in others.
    const patch = valueNoise2D(x * 0.07 + 3.1, z * 0.07 - 8.4);
    return { density: spec[0] * THREE.MathUtils.smoothstep(patch, 0.12, 0.5), height: spec[1] * (0.65 + patch * 0.7), y };
  });
  group.add(grass.mesh);
  let grassGround = 0;

  const update = (
    worldX: number,
    worldZ: number,
    activeHubId: DestinationId | null,
    activeHubOrigin: [number, number] | null,
    activeHubRoads: RoadLaneSpec[] = [],
    viewerY = 0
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

    grassHub = activeHubOrigin ? { x: activeHubOrigin[0], z: activeHubOrigin[1], radius: isNaturalTerrainHub ? 1100 : HERO_CITY_CORE_RADIUS } : null;
    if (viewerY < 400) grassGround = sampleInfiniteGroundHeight(worldX, worldZ);
    grass.update(worldX, worldZ, viewerY - grassGround);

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
    const urban = Array.from(chunks.values()).filter((chunk) => chunk.architecture);
    if (urban.length > 0) {
      const chunk = urban[architectureCursor++ % urban.length];
      localViewer.set(worldX, viewerY, worldZ).sub(chunk.architecture!.group.position);
      chunk.architecture!.update(localViewer);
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

    wildShadows.begin();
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

      const offRoad = !highwayExistsAt(wx, wz, c.axis);
      const garaged = (i * 0.618034) % 1 >= volume;
      if (c.hijacked || inHeroFlatCore || offRoad || garaged) {
        // Hide hijacked, off-road/ocean or inside hero core and gently turn around if hitting shoreline!
        if (offRoad && !c.hijacked && !inHeroFlatCore) {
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
    cityRoadConnectorGroup.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    cityRoadConnectorGroup.clear();
    archetypes.dispose();
    organicTrees.dispose();
    boulderGeo.dispose();
    icebergGeo.dispose();
    thicketGeo.dispose();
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
    wildShadows.dispose();
    wildBeams.geometry.dispose();
    (wildBeams.material as THREE.Material).dispose();
    parkBenchGeo.dispose();
    hydrantGeo.dispose();
    lampPoleGeo.dispose();
    lampBulbGeo.dispose();
    pedBodyGeo.dispose();
    pedHeadGeo.dispose();
    lampPoleMat.dispose();
    lampGlowMat.dispose();
    hydrantMat.dispose();
    benchMat.dispose();
    pedBodyMat.dispose();
    pedHeadMat.dispose();
    bambooHutMat.dispose();
    timberCabinMat.dispose();
    geothermalOutpostMat.dispose();
    Object.values(sharedMats).forEach((m) => m.dispose());
    grass.dispose();
    regionBeacons.geometry.dispose();
    regionBeacons.dispose();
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
    roadCentre: (_axis: 'x' | 'z', corridor: number, along: number) => corridor * CHUNK_SIZE + getGlobalCorridorOffset(along, corridor),
    // The layer, not `visible`: the field manages that itself.
    setGrassEnabled: (enabled) => { if (enabled) grass.mesh.layers.enable(0); else grass.mesh.layers.disable(0); },
    update,
    updateTraffic,
    getGroundHeightAt: sampleInfiniteGroundHeight,
    damageTerrainAt,
    resetTerrainDamage,
    getActivePortals,
    hijackNearestWorldProp,
    restoreAllHijackedProps,
    dispose,
  };
}

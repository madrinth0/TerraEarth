import * as THREE from 'three';
import { DESTINATIONS } from '../data/destinations';
import type { DestinationId } from '../types';
import { computeStructuralEnvelope } from './architecture';
import {
  buildDualLampGeo,
  buildSculptedCabinGeo,
  buildSculptedChassisGeo,
} from './livingCity';
import {
  createImperfectBuildingArchetypes,
  createOrganicTreeGeometries,
  perturbGeometryWatertight,
} from './organicGeometry';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { createRealWorldVenue, type RealWorldVenueKind } from './realWorldPlaces';
import {
  applyUrbanFidelityShader,
  applyWeatherSurfaceShader,
  type UrbanShaderUniforms,
} from './urbanShader';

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
  | 'mountains';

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
    activeHubOrigin: [number, number] | null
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
  getActivePortals: () => ProceduralChunkPortal[];
  dispose: () => void;
}

const CHUNK_SIZE = 320;
const STREAM_RADIUS = 3; // 7x7 chunks around camera (~2,240m span)
const EVICT_RADIUS = 4;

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
};

/**
 * Classifies any (worldX, worldZ) across the infinite continuous Earth into 12 rich biomes!
 */
export function sampleInfiniteBiome(worldX: number, worldZ: number): InfiniteBiomeKind {
  if (Math.hypot(worldX - CANYON_ORIGIN[0], worldZ - CANYON_ORIGIN[1]) < 2350) return 'canyon';
  if (Math.hypot(worldX - GIZA_ORIGIN[0], worldZ - GIZA_ORIGIN[1]) < 2150) return 'desert';
  if (Math.hypot(worldX - DUBAI_ORIGIN[0], worldZ - DUBAI_ORIGIN[1]) < 2100) return 'desert';
  if (Math.hypot(worldX - RIO_ORIGIN[0], worldZ - RIO_ORIGIN[1]) < 2200) return 'rainforest';
  if (Math.hypot(worldX - ALPS_ORIGIN[0], worldZ - ALPS_ORIGIN[1]) < 2200) return 'mountains';
  if (Math.hypot(worldX - WALL_ORIGIN[0], worldZ - WALL_ORIGIN[1]) < 2200) return 'mountains';
  if (Math.hypot(worldX - REYKJAVIK_ORIGIN[0], worldZ - REYKJAVIK_ORIGIN[1]) < 2250) {
    return worldX > REYKJAVIK_ORIGIN[0] ? 'volcanic' : 'tundra';
  }

  for (const d of DESTINATIONS) {
    if (
      d.id === 'grand-canyon' ||
      d.id === 'giza' ||
      d.id === 'dubai' ||
      d.id === 'rio' ||
      d.id === 'swiss-alps' ||
      d.id === 'great-wall' ||
      d.id === 'reykjavik'
    ) {
      continue;
    }
    const dist = Math.hypot(worldX - d.worldOrigin[0], worldZ - d.worldOrigin[1]);
    if (dist < 1640) return 'suburbs';
    if (dist < 2180) return 'farmland';
  }

  // Infinite deterministic 12-biome climate + geology noise!
  const continental = fbm2D(worldX * 0.0002 + 11.3, worldZ * 0.0002 - 7.1, 3);
  const heat = fbm2D(worldX * 0.00017 - 34.7, worldZ * 0.00017 + 19.2, 2);
  const moisture = fbm2D(worldX * 0.00019 + 47.9, worldZ * 0.00019 - 28.6, 2);
  const urban = fbm2D(worldX * 0.0004 + 82.1, worldZ * 0.0004 + 53.4, 2);

  if (continental < 0.31) return 'ocean';
  if (continental > 0.74) {
    if (heat > 0.62) return 'volcanic';
    if (heat > 0.48) return 'canyon';
    return 'mountains';
  }
  if (heat < 0.28) return 'tundra';
  if (heat > 0.66) return moisture > 0.56 ? 'rainforest' : 'desert';
  if (heat > 0.54 && moisture < 0.44) return 'savanna';
  if (urban > 0.66 && continental > 0.43 && continental < 0.66) return 'megacity';
  if (urban > 0.55) return 'suburbs';
  if (moisture > 0.64) return 'rainforest';
  if (heat > 0.45) return 'farmland';
  return 'forest';
}

/**
 * 100% Continuous, C1-smooth planetary heightfield across ALL biomes & hero hubs!
 * Every adjacent chunk edge evaluates the exact same continuous function — ZERO 100m cliff walls or gaps!
 */
export function sampleInfiniteGroundHeight(worldX: number, worldZ: number): number {
  // 1. Base continuous procedural Earth topography (smoothly blends ocean -> flatlands -> hills -> alpine peaks)
  const continental = fbm2D(worldX * 0.0002 + 11.3, worldZ * 0.0002 - 7.1, 3);
  const heat = fbm2D(worldX * 0.00017 - 34.7, worldZ * 0.00017 + 19.2, 2);
  const urban = fbm2D(worldX * 0.0004 + 82.1, worldZ * 0.0004 + 53.4, 2);

  // Smooth ocean floor -> shoreline -> inland transition (no vertical cliff drop at continental=0.31!)
  const landMask = THREE.MathUtils.smoothstep(continental, 0.25, 0.37);
  const islandNoise = fbm2D(worldX * 0.0018, worldZ * 0.0018, 3);
  const oceanBase = -8.5 + Math.max(0, islandNoise - 0.62) * 52;

  // Gentle rolling hills + smooth alpine mountain amplification where continental > 0.68
  const roll = fbm2D(worldX * 0.00125 + 4.1, worldZ * 0.00125 - 2.7, 3);
  const mtnWeight = THREE.MathUtils.smoothstep(continental, 0.66, 0.80);
  const ridgeNoise = fbm2D(worldX * 0.00095 + 5, worldZ * 0.00095 - 9, 4);
  const ridgeH = Math.pow(Math.max(0, ridgeNoise - 0.24), 1.6) * 265;

  // Urban valleys gently flatten toward 0.2m so procedural suburbs/megacities sit cleanly on level ground
  const urbanFlat =
    THREE.MathUtils.smoothstep(urban, 0.52, 0.62) *
    THREE.MathUtils.smoothstep(continental, 0.36, 0.44) *
    (1 - mtnWeight);
  const tundraDepress = THREE.MathUtils.smoothstep(0.32, 0.22, heat) * THREE.MathUtils.smoothstep(0.36, 0.20, roll) * 4.2;

  let h = THREE.MathUtils.lerp(oceanBase, 0.6 + roll * 26 + ridgeH * mtnWeight - tundraDepress, landMask);
  h = THREE.MathUtils.lerp(h, 0.2, urbanFlat * 0.92);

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

  // Smoothly level approaches around all urban hubs so city aprons never meet a cliff wall!
  for (const d of DESTINATIONS) {
    if (d.id === 'grand-canyon' || d.id === 'giza' || d.id === 'swiss-alps' || d.id === 'great-wall') {
      continue;
    }
    const dist = Math.hypot(worldX - d.worldOrigin[0], worldZ - d.worldOrigin[1]);
    if (dist < 2250) {
      const w = 1 - THREE.MathUtils.smoothstep(dist, 1250, 2250);
      h = THREE.MathUtils.lerp(h, 0.0, w);
    }
  }

  return h;
}

interface StreamedChunk {
  key: string;
  cx: number;
  cz: number;
  biome: InfiniteBiomeKind;
  group: THREE.Group;
  disposableGeos: THREE.BufferGeometry[];
  portals: ProceduralChunkPortal[];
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

  const archetypes = createImperfectBuildingArchetypes();
  const organicTrees = createOrganicTreeGeometries();

  const boulderGeo = perturbGeometryWatertight(new THREE.DodecahedronGeometry(3.2, 1), {
    amplitudeX: 0.72,
    amplitudeY: 0.55,
    amplitudeZ: 0.72,
    seed: 441,
  });
  const icebergGeo = perturbGeometryWatertight(new THREE.ConeGeometry(16, 22, 7, 2), {
    amplitudeX: 3.4,
    amplitudeY: 2.8,
    amplitudeZ: 3.4,
    seed: 551,
  });

  const makeUrban = (color: string, style: number, map?: THREE.Texture) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: map ?? null,
      roughness: 0.62,
      metalness: 0.2,
    });
    return applyUrbanFidelityShader(mat, uniforms, {
      isPhotogrammetryTile: false,
      architecturalStyle: style,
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
        vertexColors: true,
        roughness: 0.91,
        metalness: 0.03,
      }),
      { puddleBias: 0.34 }
    ),
    oceanFloor: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.sand,
        color: '#2c4654',
        roughness: 0.94,
      }),
      { puddleBias: 0.1, allowSnow: false }
    ),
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
    boulder: makeSurface(new THREE.MeshStandardMaterial({ map: textures.mountainRock, color: '#7a756c', roughness: 0.94 }), { puddleBias: 0.28 }),
    urbanPad: makeUrban('#303742', 0.0),
    asphalt: makeSurface(new THREE.MeshStandardMaterial({ map: textures.asphalt, roughness: 0.78, metalness: 0.08 }), { isRoad: true, puddleBias: 0.72 }),
    intersectionCap: makeSurface(
      new THREE.MeshStandardMaterial({
        map: textures.asphalt,
        color: '#343b45',
        roughness: 0.82,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      { isRoad: true, puddleBias: 0.72 }
    ),
    crosswalk: new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    sidewalk: makeSurface(new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#8e96a0', roughness: 0.86 }), { puddleBias: 0.58 }),
    towerShaft: makeUrban('#a6b2c0', 0.56),
    podium: makeUrban('#7e8792', 0.2, textures.concrete),
    brick: makeUrban('#b56e57', 0.14, textures.brick),
    sandstoneBldg: makeUrban('#d4be98', 0.18, textures.sandstone),
    stuccoBldg: makeUrban('#dfd8ce', 0.16, textures.stuccoWall),
    barnWood: new THREE.MeshStandardMaterial({ map: textures.brick, color: '#9c362c', roughness: 0.86 }),
    roofMetal: new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#64748b', roughness: 0.42, metalness: 0.68 }),
    hay: new THREE.MeshStandardMaterial({ map: textures.hay, roughness: 0.94 }),
    trunk: new THREE.MeshStandardMaterial({ map: textures.bark, color: '#7a5944', roughness: 0.92 }),
    foliage: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#4c8e45', roughness: 0.86 }),
    jungleFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#2b7d40', roughness: 0.84 }),
    acaciaFoliage: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#829c46', roughness: 0.88 }),
    pine: new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#336d45', roughness: 0.88 }),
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
  const hayCylGeo = new THREE.CylinderGeometry(1.4, 1.4, 2.1, 10);
  hayCylGeo.rotateZ(Math.PI / 2);

  // Rustic mountain pathway gravel/asphalt + highway embankment materials (strong polygonOffset prevents ALL terrain Z-fighting!)
  const mountainRoadMat = makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.asphalt,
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
      map: textures.asphalt,
      color: '#464e59',
      roughness: 0.78,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    { isRoad: true, puddleBias: 0.65 }
  );
  const embankmentMat = makeSurface(
    new THREE.MeshStandardMaterial({
      map: textures.mountainRock,
      color: '#6b675e',
      roughness: 0.94,
    }),
    { puddleBias: 0.25 }
  );
  const guardrailMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#b4bcc8', roughness: 0.55, metalness: 0.52 });
  const beachSandMat = new THREE.MeshStandardMaterial({ map: textures.sand, color: '#ecd5a4', roughness: 0.92 });
  const beachUmbMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.72 });

  // Continuous global multi-octave winding highway curve — bends, sweeps, & S-turns for miles on end!
  // Smoothly passes through zero at major highway intersections (every 2*CHUNK_SIZE) so N-S & E-W corridors intersect cleanly!
  const getGlobalCorridorOffset = (worldAlong: number, corridorIdx: number): number => {
    const phase = (worldAlong / (CHUNK_SIZE * 2)) * Math.PI;
    const junctionFade = Math.sin(phase); // 0 at every major highway crossing (multiples of 640m)
    const sweep =
      Math.sin(worldAlong * 0.0024 + corridorIdx * 1.37) * 34.0 +
      Math.sin(worldAlong * 0.0068 - corridorIdx * 2.13) * 14.0;
    return sweep * junctionFade;
  };

  // Gentle realistic rolling road bumps & dips along every winding country/mountain corridor
  const sampleRoadDeckHeight = (wx: number, wz: number, worldAlong: number, corridorIdx: number): number => {
    const baseH = sampleInfiniteGroundHeight(wx, wz);
    const bump =
      Math.sin(worldAlong * 0.016 + corridorIdx * 0.9) * 0.65 +
      Math.cos(worldAlong * 0.039 - corridorIdx * 1.4) * 0.24;
    return baseH + 0.64 + Math.max(0, bump);
  };

  /**
   * Builds a continuous terrain-conforming road ribbon with graded side embankment skirts.
   * - Deck rides +0.64m above sampled terrain with polygonOffset -4 => ZERO terrain triangle Z-fighting!
   * - Sloped rock/earth embankment skirts drop -2.4m into terrain => NEVER floats on hillsides!
   * - Extends seamlessly across chunk edges for miles with organic bends, curves, and gentle bumps!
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
    endAlong = CHUNK_SIZE * 0.5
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
    const skirtW = halfW + 3.2;
    const postPositions: Array<{ x: number; y: number; z: number }> = [];
    const pierPositions: Array<{ x: number; yTop: number; z: number }> = [];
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

      if (isDeepOcean || isCanyonCliff || slopeRatio > 0.42) {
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
      const rawDeck = isBridgeSpan
        ? Math.max(1.65, sampleRoadDeckHeight(cxWorld, czWorld, worldAlong, corridorIdx))
        : sampleRoadDeckHeight(cxWorld, czWorld, worldAlong, corridorIdx);
      // Smooth maximum grade change per segment so roads never form jagged spikes
      const hDeckCenter = validRunVerts > 0
        ? THREE.MathUtils.clamp(rawDeck, prevDeckY - 6.5, prevDeckY + 6.5)
        : rawDeck;
      prevDeckY = hDeckCenter;

      const hL = isBridgeSpan
        ? hDeckCenter
        : Math.max(hDeckCenter - 0.12, sampleInfiniteGroundHeight(lx, lz) + 0.56);
      const hR = isBridgeSpan
        ? hDeckCenter
        : Math.max(hDeckCenter - 0.12, sampleInfiniteGroundHeight(rx, rz) + 0.56);
      // Slight elevation bias between N-S and E-W decks prevents intersection Z-fighting
      const axisLift = axis === 'z' ? 0.05 : 0.0;
      const yL = hL + axisLift;
      const yR = hR + axisLift;

      const vBase = deckPos.length / 3;
      const vCoord = worldAlong / 24.0;
      deckPos.push(lx, yL, lz, rx, yR, rz);
      deckNorm.push(0, 1, 0, 0, 1, 0);
      deckUv.push(0, vCoord, 1, vCoord);

      // Left & right graded embankment skirts dropping cleanly below terrain
      const slx = cxWorld - perpX * skirtW;
      const slz = czWorld - perpZ * skirtW;
      const srx = cxWorld + perpX * skirtW;
      const srz = czWorld + perpZ * skirtW;
      const sBase = skirtPos.length / 3;
      const skirtDrop = isBridgeSpan ? 1.15 : 2.8;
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
    });
    col.set(wildPalette[i % wildPalette.length]);
    wChassisInst.setColorAt(i, col);
  }
  if (wChassisInst.instanceColor) wChassisInst.instanceColor.needsUpdate = true;
  group.add(wChassisInst, wCabinInst, wHeadInst, wTailInst, wWheelInst);

  // Continuous per-vertex biome surface color (100% seamless across chunk borders — ZERO 320m square patches!)
  const _tmpColA = new THREE.Color();
  const _tmpColB = new THREE.Color();
  const sampleSeamlessTerrainColor = (gx: number, gz: number, y: number, out: THREE.Color) => {
    const b = sampleInfiniteBiome(gx, gz);
    const micro = fbm2D(gx * 0.0085 + 13.7, gz * 0.0085 - 8.2);
    const fine = fbm2D(gx * 0.032 - 5.1, gz * 0.032 + 19.4);

    if (b === 'canyon') {
      if (y < 26) out.set('#6e5344');
      else if (y < 78) out.set('#b45838');
      else if (y < 140) out.set('#d27b4b');
      else if (y < 188) out.set('#dfb078');
      else out.set('#a8845c');
    } else if (b === 'volcanic') {
      if (y < 32) out.set('#3f4248');
      else if (y < 98) out.set('#303238');
      else if (y < 152) out.set('#543f36');
      else out.set('#803d26');
    } else if (b === 'mountains') {
      if (y < 24) out.set('#4c7d44');
      else if (y < 84) out.set('#6b7565');
      else if (y < 148) out.set('#868a90');
      else out.set('#edf2f7');
    } else if (b === 'desert') {
      out.set('#e5c58e').lerp(_tmpColA.set('#cfa162'), micro * 0.65);
    } else if (b === 'rainforest') {
      out.set('#286430').lerp(_tmpColA.set('#3c7d36'), micro * 0.6);
    } else if (b === 'savanna') {
      out.set('#b8a454').lerp(_tmpColA.set('#8f8b42'), micro * 0.55);
    } else if (b === 'tundra') {
      out.set('#dce7f2').lerp(_tmpColA.set('#b8c7d8'), micro * 0.55);
    } else if (b === 'farmland') {
      // Rich aerial patchwork crop fields (emerald pasture, golden wheat, plowed dark earth, clover!)
      const plotHash = hash2(Math.floor(gx / 86), Math.floor(gz / 86));
      const rowStripe = Math.sin((plotHash > 0.5 ? gx : gz) * 0.34) * 0.055;
      if (plotHash < 0.26) out.set('#4c7c34');       // lush green pasture
      else if (plotHash < 0.52) out.set('#668c3e');  // young meadow grass
      else if (plotHash < 0.74) out.set('#b89a48');  // sunlit golden wheat field
      else if (plotHash < 0.88) out.set('#6e553b');  // rich plowed loam soil
      else out.set('#3d6b30');                       // deep clover hedgerow field
      out.offsetHSL(0, 0, rowStripe);
    } else if (b === 'megacity') {
      out.set('#535d6a').lerp(_tmpColA.set('#667280'), micro * 0.45);
    } else if (b === 'suburbs') {
      out.set('#4b7b3e').lerp(_tmpColA.set('#648c4a'), micro * 0.55);
    } else if (b === 'forest') {
      out.set('#356832').lerp(_tmpColA.set('#4b7e3c'), micro * 0.65);
    } else {
      // Coastal sand & shallow shoal transition right at sea level
      out.set('#cbb78d');
    }

    // True coastal beach sand ONLY right at ocean shoreline (y < 0.55m, NEVER over dry inland plains or farmland!)
    if (y < 0.55 && b !== 'megacity' && b !== 'tundra' && b !== 'farmland' && b !== 'suburbs') {
      const sandT = THREE.MathUtils.clamp((0.55 - y) / 1.45, 0, 1);
      out.lerp(_tmpColB.set('#d8c294'), sandT * 0.72);
    } else if (y < -0.5 && b !== 'tundra') {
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
    biome: InfiniteBiomeKind
  ): { mesh: THREE.Mesh; geo: THREE.PlaneGeometry } {
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const gx = wx0 + lx;
      const gz = wz0 + lz;
      const y = sampleInfiniteGroundHeight(gx, gz);
      pos.setY(i, y);
      // Continuous world-space UVs so texture never shows seams between chunks!
      uv.setXY(i, gx / 42.0, gz / 42.0);

      sampleSeamlessTerrainColor(gx, gz, y, col);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = biome === 'ocean' ? sharedMats.oceanFloor : sharedMats.seamlessTerrain;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(wx0, 0, wz0);
    mesh.receiveShadow = true;
    return { mesh, geo };
  }

  // Helper: check if world point (x, z) is too close to any global winding highway corridor
  const isNearGlobalHighway = (x: number, z: number, clearance = 15): boolean => {
    const nearEvenCx = Math.round(x / (CHUNK_SIZE * 2)) * 2;
    const roadX = nearEvenCx * CHUNK_SIZE + getGlobalCorridorOffset(z, nearEvenCx);
    if (Math.abs(x - roadX) < clearance) return true;

    const nearEvenCz = Math.round(z / (CHUNK_SIZE * 2)) * 2;
    const roadZ = nearEvenCz * CHUNK_SIZE + getGlobalCorridorOffset(x, nearEvenCz);
    if (Math.abs(z - roadZ) < clearance) return true;
    return false;
  };

  // Sculpted macro canopy dome geometry for dense overhead jungle/forest clusters visible when flying fast & high!
  const canopyClusterGeo = perturbGeometryWatertight(new THREE.IcosahedronGeometry(11.5, 1), {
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

  function buildChunk(cx: number, cz: number): StreamedChunk {
    const key = `${cx},${cz}`;
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;
    const biome = sampleInfiniteBiome(wx0, wz0);
    const rand = chunkRand(cx, cz, 19);
    const cg = new THREE.Group();
    const disposableGeos: THREE.BufferGeometry[] = [];
    const portals: ProceduralChunkPortal[] = [];
    const chunkSeedBase = Math.abs((cx * 73856093) ^ (cz * 19349663)) % 100000;

    if (
      biome === 'canyon' ||
      biome === 'desert' ||
      biome === 'mountains' ||
      biome === 'forest' ||
      biome === 'rainforest' ||
      biome === 'savanna' ||
      biome === 'tundra' ||
      biome === 'volcanic'
    ) {
      const segs = biome === 'canyon' || biome === 'mountains' || biome === 'volcanic' ? 24 : 18;
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, segs, biome);
      disposableGeos.push(geo);
      cg.add(mesh);

      // LARGE DENSE TREE & JUNGLE CLUSTERS (high aerial detail + individual multi-tier trunks/canopies at 90fps!)
      if (
        biome === 'forest' ||
        biome === 'rainforest' ||
        biome === 'savanna' ||
        biome === 'mountains' ||
        biome === 'tundra' ||
        biome === 'canyon'
      ) {
        const treeTarget =
          biome === 'rainforest'
            ? 210
            : biome === 'forest'
              ? 145
              : biome === 'mountains'
                ? 88
                : biome === 'savanna'
                  ? 56
                  : biome === 'tundra'
                    ? 34
                    : 26;

        // Generate 4–7 dense grove/jungle cluster centers inside the chunk so trees form realistic natural forests!
        const groveCount = biome === 'rainforest' ? 7 : biome === 'forest' ? 5 : 4;
        const groves: Array<{ x: number; z: number; r: number }> = [];
        for (let g = 0; g < groveCount; g++) {
          groves.push({
            x: wx0 + (rand() - 0.5) * (CHUNK_SIZE - 55),
            z: wz0 + (rand() - 0.5) * (CHUNK_SIZE - 55),
            r: biome === 'rainforest' ? 42 + rand() * 44 : 28 + rand() * 36,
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
          if (biome === 'canyon' && ty < 178) continue;
          if (biome === 'mountains' && (ty < 4 || ty > 128)) continue;
          if (biome === 'tundra' && ty < 0.6) continue;

          const isEmergent = biome === 'rainforest' && rand() < 0.24;
          const baseScale =
            biome === 'rainforest'
              ? isEmergent
                ? 1.85 + rand() * 0.95
                : 1.05 + rand() * 0.72
              : biome === 'forest'
                ? 0.92 + rand() * 0.85
                : 0.82 + rand() * 0.68;
          tPositions.push({
            x: tx,
            y: ty,
            z: tz,
            s: baseScale,
            tall: baseScale * (isEmergent ? 1.25 + rand() * 0.35 : 0.85 + rand() * 0.45),
          });
        }

        if (tPositions.length > 0) {
          const canopyGeo =
            biome === 'savanna'
              ? organicTrees.acaciaCanopy
              : biome === 'forest' || biome === 'rainforest'
                ? organicTrees.broadCanopy
                : organicTrees.pineCanopy;
          const canopyMat =
            biome === 'rainforest'
              ? sharedMats.jungleFoliage
              : biome === 'savanna'
                ? sharedMats.acaciaFoliage
                : biome === 'forest'
                  ? sharedMats.foliage
                  : sharedMats.pine;

          const trunks = new THREE.InstancedMesh(organicTrees.trunk, sharedMats.trunk, tPositions.length);
          const leaves = new THREE.InstancedMesh(canopyGeo, canopyMat, tPositions.length);
          for (let i = 0; i < tPositions.length; i++) {
            const p = tPositions[i];
            dummy.position.set(p.x, p.y - 0.55, p.z);
            dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
            dummy.scale.set(p.s, p.tall, p.s);
            dummy.updateMatrix();
            trunks.setMatrixAt(i, dummy.matrix);
            leaves.setMatrixAt(i, dummy.matrix);

            col.set('#ffffff').offsetHSL((rand() - 0.5) * 0.06, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.18);
            leaves.setColorAt(i, col);
          }
          trunks.instanceMatrix.needsUpdate = true;
          leaves.instanceMatrix.needsUpdate = true;
          if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
          trunks.computeBoundingSphere();
          leaves.computeBoundingSphere();
          cg.add(trunks, leaves);

          // Macro Undergrowth & Thick Canopy Cluster Mounds in Rainforest & Forest (lush unbroken canopy when flying fast & high!)
          if (biome === 'rainforest' || biome === 'forest') {
            const moundCount = biome === 'rainforest' ? 32 : 16;
            const mounds = new THREE.InstancedMesh(canopyClusterGeo, canopyMat, moundCount);
            let mPlaced = 0;
            for (let m = 0; m < moundCount; m++) {
              const gr = groves[m % groves.length];
              const mx = gr.x + (rand() - 0.5) * gr.r * 1.1;
              const mz = gr.z + (rand() - 0.5) * gr.r * 1.1;
              if (isNearGlobalHighway(mx, mz, 22)) continue;
              const my = sampleInfiniteGroundHeight(mx, mz);
              if (my < 1.0) continue;
              const ms = biome === 'rainforest' ? 0.9 + rand() * 1.1 : 0.7 + rand() * 0.85;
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
        }
      }

      // Weathered Natural Boulders scattered across Savanna, Mountains, Volcanic & Canyon plateaus
      if (biome === 'savanna' || biome === 'volcanic' || biome === 'mountains' || biome === 'desert') {
        const rockCount = 12;
        const rocks = new THREE.InstancedMesh(boulderGeo, sharedMats.boulder, rockCount);
        for (let i = 0; i < rockCount; i++) {
          const rx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
          const rz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 30);
          const ry = sampleInfiniteGroundHeight(rx, rz);
          const s = 0.65 + rand() * 1.65;
          dummy.position.set(rx, ry + s * 0.3, rz);
          dummy.rotation.set(rand() * 2, rand() * Math.PI * 2, rand() * 2);
          dummy.scale.set(s * 1.2, s * 0.75, s);
          dummy.updateMatrix();
          rocks.setMatrixAt(i, dummy.matrix);
        }
        rocks.instanceMatrix.needsUpdate = true;
        rocks.computeBoundingSphere();
        cg.add(rocks);
      }

      // Glowing Volcanic Lava Fissures in high volcanic peaks!
      if (biome === 'volcanic' && rand() < 0.65) {
        const lx = wx0 + (rand() - 0.5) * 120;
        const lz = wz0 + (rand() - 0.5) * 120;
        const ly = sampleInfiniteGroundHeight(lx, lz);
        const lavaPool = new THREE.Mesh(new THREE.CylinderGeometry(10, 14, 1.4, 9), sharedMats.lavaGlow);
        lavaPool.position.set(lx, ly + 0.2, lz);
        cg.add(lavaPool);
      }

      // Floating Jagged Icebergs in submerged Arctic Tundra fjords!
      if (biome === 'tundra') {
        const icePositions: Array<{ x: number; z: number; s: number }> = [];
        for (let i = 0; i < 6; i++) {
          const ix = wx0 + (rand() - 0.5) * 240;
          const iz = wz0 + (rand() - 0.5) * 240;
          if (sampleInfiniteGroundHeight(ix, iz) < -2.2) {
            icePositions.push({ x: ix, z: iz, s: 0.6 + rand() * 1.1 });
          }
        }
        if (icePositions.length > 0) {
          const bergs = new THREE.InstancedMesh(icebergGeo, sharedMats.iceberg, icePositions.length);
          icePositions.forEach((p, idx) => {
            dummy.position.set(p.x, -1.5, p.z);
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

      // Terraced Stucco Desert Villages on flat Sahara dunes (strictly outside Giza monument core + dry check!)
      const nearGizaCore = Math.hypot(wx0 - GIZA_ORIGIN[0], wz0 - GIZA_ORIGIN[1]) < 1180;
      if (biome === 'desert' && !nearGizaCore && rand() < 0.35) {
        const count = 8 + Math.floor(rand() * 8);
        const houses = new THREE.InstancedMesh(archetypes.stuccoVilla, sharedMats.sandstoneBldg, count);
        let hPlaced = 0;
        for (let i = 0; i < count; i++) {
          const bx = wx0 + (rand() - 0.5) * 190;
          const bz = wz0 + (rand() - 0.5) * 190;
          const by = sampleInfiniteGroundHeight(bx, bz);
          const minCorner = Math.min(
            by,
            sampleInfiniteGroundHeight(bx + 10, bz + 10),
            sampleInfiniteGroundHeight(bx - 10, bz - 10),
            sampleInfiniteGroundHeight(bx + 10, bz - 10),
            sampleInfiniteGroundHeight(bx - 10, bz + 10)
          );
          if (minCorner < 1.2) continue;
          const rotY = rand() * Math.PI * 2;
          const sw = 10 + rand() * 10;
          const sh = 6.5 + rand() * 11;
          const sd = 10 + rand() * 10;
          dummy.position.set(bx, minCorner - 1.6, bz);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(sw, sh + 1.6, sd);
          dummy.updateMatrix();
          houses.setMatrixAt(hPlaced, dummy.matrix);
          col.set('#dfd0b6').offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.12, (rand() - 0.5) * 0.14);
          houses.setColorAt(hPlaced, col);
          if (hPlaced < 2) {
            portals.push({
              id: hPlaced === 0 ? 'house' : 'cafe',
              label: hPlaced === 0 ? `Sahara Courtyard Villa #${chunkSeedBase % 99}` : `Oasis Tea & Spice Market`,
              worldPos: new THREE.Vector3(bx + Math.sin(rotY) * (sd * 0.52), by + 1.8, bz + Math.cos(rotY) * (sd * 0.52)),
              triggerRadius: 8.5,
              seed: chunkSeedBase + hPlaced * 31,
            });
          }
          hPlaced++;
        }
        houses.count = hPlaced;
        houses.instanceMatrix.needsUpdate = true;
        if (houses.instanceColor) houses.instanceColor.needsUpdate = true;
        houses.computeBoundingSphere();
        cg.add(houses);
      }
    } else if (biome === 'ocean') {
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, 12, 'ocean');
      disposableGeos.push(geo);
      cg.add(mesh);
    } else if (biome === 'farmland') {
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, 14, 'farmland');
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
      const isMega = biome === 'megacity';
      const { mesh: terrainMesh, geo: terrainGeo } = buildHeightfieldMesh(wx0, wz0, 14, biome);
      disposableGeos.push(terrainGeo);
      cg.add(terrainMesh);

      const centerY = sampleInfiniteGroundHeight(wx0, wz0);

      // Continuous connecting suburban avenues across EVERY dry urban chunk edge — ZERO abrupt cul-de-sac dead-ends!
      const isGlobalZ = Math.abs(cx) % 2 === 0;
      const isGlobalX = Math.abs(cz) % 2 === 0;
      if (!isGlobalZ && centerY > -0.6) {
        buildTerrainRoadRibbon(cg, disposableGeos, 'z', wx0, wz0, cx, 10.6, false, -CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5);
      }
      if (!isGlobalX && centerY > -0.6) {
        buildTerrainRoadRibbon(cg, disposableGeos, 'x', wx0, wz0, cz, 10.6, false, -CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5);
      }

      // Deterministic recognizable roadside Real-World Venues in infinite suburbs & towns (with strict building exclusion radius!)
      let venueClear: { x: number; z: number; r: number } | null = null;
      if (centerY > 1.2 && hash2(cx * 3 + 11, cz * 5 + 17) > 0.52) {
        const vx = wx0 + 62;
        const vz = wz0 - 60;
        const vy = sampleInfiniteGroundHeight(vx, vz);
        const vyA = sampleInfiniteGroundHeight(vx + 18, vz + 18);
        const vyB = sampleInfiniteGroundHeight(vx - 18, vz - 18);
        if (vy > 1.4 && Math.abs(vyA - vy) < 2.2 && Math.abs(vyB - vy) < 2.2 && !isNearGlobalHighway(vx, vz, 30)) {
          const venueKinds: RealWorldVenueKind[] = [
            'starbucks',
            'tesco',
            'ikea',
            'costco',
            'gym',
            'petrol-station',
            'shopping-centre',
            'parking-garage',
            'diner',
            'cinema',
          ];
          const chosen = venueKinds[Math.abs(cx * 7 + cz * 13) % venueKinds.length];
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
          venueClear = { x: vx, z: vz, r: venue.clearCenter.r + 20 };
          for (const vp of venue.portals) {
            portals.push({
              id: vp.id,
              label: vp.label,
              worldPos: new THREE.Vector3(vp.position.x, vy + 1.8, vp.position.z),
              triggerRadius: 9.0,
              seed: vp.seed ?? chunkSeedBase + 991,
            });
          }
        }
      }

      const bldgTarget = isMega ? 24 : 20;
      const shaftGeo = isMega
        ? ((cx + cz) & 1) === 0
          ? archetypes.chamferedTower
          : archetypes.steppedArtDeco
        : ((cx + cz) & 1) === 0
          ? archetypes.gabledTownhouse
          : archetypes.stuccoVilla;
      const podiumInst = new THREE.InstancedMesh(archetypes.weatheredPodium, sharedMats.podium, bldgTarget);
      const shaftInst = new THREE.InstancedMesh(
        shaftGeo,
        isMega ? sharedMats.towerShaft : ((cx * 3 + cz) & 1) === 0 ? sharedMats.brick : sharedMats.stuccoBldg,
        bldgTarget
      );
      const clutterInst = new THREE.InstancedMesh(archetypes.rooftopClutter, sharedMats.roofMetal, bldgTarget);
      const doorMarkerPositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];

      const megaArchetypes: InteriorArchetype[] = ['office', 'penthouse', 'cafe', 'shop', 'museum', 'apartment'];
      const suburbArchetypes: InteriorArchetype[] = ['house', 'apartment', 'cafe', 'shop', 'library'];
      const megaPalette = ['#9ab0c8', '#c8c1b4', '#7b8fa6', '#b8b2a6', '#899eb2', '#d2c8b8'];
      const suburbPalette = ['#b87660', '#cbbba2', '#9c6e58', '#a89f8c', '#c78c6a', '#8c9288'];

      let placed = 0;
      for (const qx of [-1, 1]) {
        for (const qz of [-1, 1]) {
          const perQuad = Math.floor(bldgTarget / 4);
          for (let j = 0; j < perQuad && placed < bldgTarget; j++) {
            const gx = wx0 + qx * (38 + (j % 3) * 44 + (rand() - 0.5) * 6);
            const gz = wz0 + qz * (38 + Math.floor(j / 3) * 52 + (rand() - 0.5) * 6);
            // Strictly skip buildings overlapping placed RealWorldVenue (Mall/IKEA/Costco/Garage) OR winding roads!
            if (venueClear && Math.hypot(gx - venueClear.x, gz - venueClear.z) < venueClear.r) continue;
            if (isNearGlobalHighway(gx, gz, 18)) continue;
            const localRoadX = wx0 + getGlobalCorridorOffset(gz, cx);
            const localRoadZ = wz0 + getGlobalCorridorOffset(gx, cz);
            if (Math.abs(gx - localRoadX) < 16 || Math.abs(gz - localRoadZ) < 16) continue;

            const gy = sampleInfiniteGroundHeight(gx, gz);
            // 4-corner dry-land & slope verification — guarantees ZERO houses float over ocean or cliffs!
            const c1 = sampleInfiniteGroundHeight(gx + 11, gz + 11);
            const c2 = sampleInfiniteGroundHeight(gx - 11, gz + 11);
            const c3 = sampleInfiniteGroundHeight(gx + 11, gz - 11);
            const c4 = sampleInfiniteGroundHeight(gx - 11, gz - 11);
            const minCornerY = Math.min(gy, c1, c2, c3, c4);
            const maxCornerY = Math.max(gy, c1, c2, c3, c4);
            if (minCornerY < 1.6 || maxCornerY - minCornerY > 3.2) continue;

            const rawH = isMega ? 34 + rand() * 135 : 9 + rand() * 21;
            const env = computeStructuralEnvelope({
              rawWidth: 14 + rand() * 12,
              rawDepth: 14 + rand() * 12,
              targetHeight: rawH,
            });
            const rotY = Math.floor(rand() * 4) * (Math.PI / 2);
            const foundationBase = minCornerY - 2.2;
            const foundationExtra = gy - foundationBase;

            dummy.position.set(gx, foundationBase, gz);
            dummy.rotation.set(0, rotY, 0);
            dummy.scale.set(env.podiumW, env.podiumH + foundationExtra, env.podiumD);
            dummy.updateMatrix();
            podiumInst.setMatrixAt(placed, dummy.matrix);

            dummy.position.set(gx, gy + env.podiumH, gz);
            dummy.scale.set(env.shaftW, env.shaftH, env.shaftD);
            dummy.updateMatrix();
            shaftInst.setMatrixAt(placed, dummy.matrix);

            if (isMega) {
              dummy.position.set(gx, gy + env.podiumH + env.shaftH, gz);
              dummy.scale.set(env.mechW * 1.35, env.mechH * 1.05, env.mechD * 1.35);
              dummy.updateMatrix();
              clutterInst.setMatrixAt(placed, dummy.matrix);
            }

            const palArr = isMega ? megaPalette : suburbPalette;
            col
              .set(palArr[Math.floor(rand() * palArr.length)])
              .offsetHSL((rand() - 0.5) * 0.04, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.14);
            shaftInst.setColorAt(placed, col);

            // Make front-row buildings along streets enterable (4 per chunk = hundreds across the world!)
            if (j === 0) {
              const pool = isMega ? megaArchetypes : suburbArchetypes;
              const arch = pool[(chunkSeedBase + placed) % pool.length];
              const faceAngle = qz > 0 ? Math.PI : 0;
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
      if (isMega) {
        clutterInst.computeBoundingSphere();
        cg.add(clutterInst);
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

      if (!isMega) {
        const tCount = 34;
        const trunks = new THREE.InstancedMesh(organicTrees.trunk, sharedMats.trunk, tCount);
        const leaves = new THREE.InstancedMesh(organicTrees.broadCanopy, sharedMats.foliage, tCount);
        let tPlaced = 0;
        for (let i = 0; i < tCount * 2 && tPlaced < tCount; i++) {
          const qx = i % 2 === 0 ? 1 : -1;
          const qz = i % 4 < 2 ? 1 : -1;
          const tx = wx0 + qx * (24 + rand() * 120);
          const tz = wz0 + qz * (24 + rand() * 120);
          if (venueClear && Math.hypot(tx - venueClear.x, tz - venueClear.z) < venueClear.r) continue;
          if (isNearGlobalHighway(tx, tz, 14)) continue;
          const ty = sampleInfiniteGroundHeight(tx, tz);
          if (ty < 0.8) continue;
          dummy.position.set(tx, ty - 0.25, tz);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.setScalar(0.85 + rand() * 0.55);
          dummy.updateMatrix();
          trunks.setMatrixAt(tPlaced, dummy.matrix);
          leaves.setMatrixAt(tPlaced, dummy.matrix);
          col.set('#ffffff').offsetHSL((rand() - 0.5) * 0.05, 0, (rand() - 0.5) * 0.14);
          leaves.setColorAt(tPlaced, col);
          tPlaced++;
        }
        trunks.count = tPlaced;
        leaves.count = tPlaced;
        trunks.instanceMatrix.needsUpdate = true;
        leaves.instanceMatrix.needsUpdate = true;
        if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
        trunks.computeBoundingSphere();
        leaves.computeBoundingSphere();
        cg.add(trunks, leaves);
      }
    }

    // Continuous Miles-Long Global Winding Highway & Mountain Pathway Network across EVERY land biome!
    if (biome !== 'ocean') {
      const isMtn = biome === 'mountains' || biome === 'canyon';
      const roadW = isMtn ? 8.8 : 11.4;
      if (Math.abs(cx) % 2 === 0) {
        buildTerrainRoadRibbon(cg, disposableGeos, 'z', wx0, wz0, cx, roadW, isMtn);
      }
      if (Math.abs(cz) % 2 === 0) {
        buildTerrainRoadRibbon(cg, disposableGeos, 'x', wx0, wz0, cz, roadW, isMtn);
      }
    }

    group.add(cg);
    return { key, cx, cz, biome, group: cg, disposableGeos, portals };
  }

  function disposeChunk(ch: StreamedChunk): void {
    group.remove(ch.group);
    for (const g of ch.disposableGeos) g.dispose();
  }

  let lastPlayerCx = Number.NaN;
  let lastPlayerCz = Number.NaN;
  let lastHubKey = '';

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
    activeHubOrigin: [number, number] | null
  ) => {
    // Hide horizon guide threads within 2,400m so ZERO orange beams ever loom behind landmarks!
    for (const b of beaconEntries) {
      b.mesh.visible = Math.hypot(worldX - b.x, worldZ - b.z) > 2400;
    }

    const pcx = Math.round(worldX / CHUNK_SIZE);
    const pcz = Math.round(worldZ / CHUNK_SIZE);
    const isNaturalTerrainHub =
      activeHubId === 'grand-canyon' ||
      activeHubId === 'swiss-alps' ||
      activeHubId === 'great-wall' ||
      activeHubId === 'giza';
    const hubKey =
      activeHubId && activeHubOrigin ? `${activeHubId}:${activeHubOrigin[0]},${activeHubOrigin[1]}` : 'none';

    if (pcx !== lastPlayerCx || pcz !== lastPlayerCz || hubKey !== lastHubKey) {
      lastPlayerCx = pcx;
      lastPlayerCz = pcz;
      lastHubKey = hubKey;

      const isInsideFlatUrbanHub = (cx: number, cz: number): boolean => {
        if (!activeHubOrigin || isNaturalTerrainHub) return false;
        const dx = Math.abs(cx * CHUNK_SIZE - activeHubOrigin[0]);
        const dz = Math.abs(cz * CHUNK_SIZE - activeHubOrigin[1]);
        return dx < 1040 && dz < 1040;
      };

      for (const [key, ch] of chunks.entries()) {
        const dx = Math.abs(ch.cx - pcx);
        const dz = Math.abs(ch.cz - pcz);
        const coveredByHero = isInsideFlatUrbanHub(ch.cx, ch.cz);

        if (dx > EVICT_RADIUS || dz > EVICT_RADIUS || coveredByHero) {
          disposeChunk(ch);
          chunks.delete(key);
          portalsDirty = true;
        }
      }

      for (let ox = -STREAM_RADIUS; ox <= STREAM_RADIUS; ox++) {
        for (let oz = -STREAM_RADIUS; oz <= STREAM_RADIUS; oz++) {
          const cx = pcx + ox;
          const cz = pcz + oz;
          const key = `${cx},${cz}`;
          if (chunks.has(key)) continue;
          if (isInsideFlatUrbanHub(cx, cz)) continue;

          chunks.set(key, buildChunk(cx, cz));
          portalsDirty = true;
        }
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
      const rawX = c.axis === 'z' ? activeRoadLine : c.pos;
      const rawZ = c.axis === 'z' ? c.pos : activeRoadLine;
      const biome = sampleInfiniteBiome(rawX, rawZ);

      // Hide inside flat Hero City core (Hero City runs its own dense urban traffic!)
      const inHeroFlatCore =
        !isNaturalHub &&
        activeHubOrigin !== null &&
        Math.abs(rawX - activeHubOrigin[0]) < 1080 &&
        Math.abs(rawZ - activeHubOrigin[1]) < 1080;

      const latCenter = getGlobalCorridorOffset(c.pos, c.corridorIdx);
      const wx = c.axis === 'z' ? activeRoadLine + latCenter + laneOff : c.pos;
      const wz = c.axis === 'z' ? c.pos : activeRoadLine + latCenter + laneOff;
      const hNowRaw = sampleInfiniteGroundHeight(wx, wz);

      if (inHeroFlatCore || biome === 'ocean' || hNowRaw < 0.35) {
        // Hide off-road/ocean or inside hero core and gently turn around if hitting shoreline!
        if (!inHeroFlatCore && hNowRaw < 0.35) {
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
      let targetSpeed = biome === 'mountains' || biome === 'canyon' ? c.maxSpeed * 0.68 : c.maxSpeed;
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

      c.speed = THREE.MathUtils.damp(c.speed, targetSpeed, 4.5, safeDt);
      c.pos += c.speed * c.dir * safeDt;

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
    for (const ch of chunks.values()) {
      disposeChunk(ch);
    }
    chunks.clear();
    archetypes.dispose();
    organicTrees.dispose();
    boulderGeo.dispose();
    icebergGeo.dispose();
    canopyClusterGeo.dispose();
    unitBox.dispose();
    hayCylGeo.dispose();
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
    Object.values(sharedMats).forEach((m) => m.dispose());
    regionBeacons.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  };

  return {
    group,
    update,
    updateTraffic,
    getGroundHeightAt: sampleInfiniteGroundHeight,
    getActivePortals,
    dispose,
  };
}

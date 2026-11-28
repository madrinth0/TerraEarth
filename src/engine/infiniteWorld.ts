import * as THREE from 'three';
import { DESTINATIONS } from '../data/destinations';
import type { DestinationId } from '../types';
import { computeStructuralEnvelope } from './architecture';
import {
  createImperfectBuildingArchetypes,
  createOrganicTreeGeometries,
  perturbGeometryWatertight,
} from './organicGeometry';
import type { ProceduralTextureBundle } from './proceduralTextures';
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
    grassGround: makeSurface(new THREE.MeshStandardMaterial({ map: textures.grass, roughness: 0.92, metalness: 0.02 }), { puddleBias: 0.35 }),
    savannaGround: makeSurface(new THREE.MeshStandardMaterial({ map: textures.grass, color: '#c4aa5e', roughness: 0.94 }), { puddleBias: 0.25 }),
    rainforestGround: makeSurface(new THREE.MeshStandardMaterial({ map: textures.grass, color: '#27592c', roughness: 0.92 }), { puddleBias: 0.62 }),
    tundraGround: makeSurface(new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#dce7f2', roughness: 0.82 }), { puddleBias: 0.4 }),
    sandGround: makeSurface(new THREE.MeshStandardMaterial({ map: textures.sand, color: '#e5c48c', roughness: 0.94 }), { puddleBias: 0.1, allowSnow: false }),
    dirtGround: makeSurface(new THREE.MeshStandardMaterial({ map: textures.dirt, roughness: 0.95 }), { puddleBias: 0.52 }),
    canyonVertex: makeSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.04 }), { puddleBias: 0.25 }),
    mountainVertex: makeSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.06 }), { puddleBias: 0.3 }),
    volcanicVertex: makeSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.1 }), { puddleBias: 0.42 }),
    lavaGlow: new THREE.MeshStandardMaterial({
      color: '#ff5722',
      emissive: '#ff4500',
      emissiveIntensity: 2.8,
      roughness: 0.3,
    }),
    iceberg: new THREE.MeshPhysicalMaterial({
      color: '#cfe8f9',
      roughness: 0.22,
      metalness: 0.1,
      clearcoat: 0.8,
    }),
    boulder: makeSurface(new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#7a756c', roughness: 0.94 }), { puddleBias: 0.28 }),
    urbanPad: makeUrban('#303742', 0.0),
    asphalt: makeSurface(new THREE.MeshStandardMaterial({ map: textures.asphalt, roughness: 0.78, metalness: 0.08 }), { isRoad: true, puddleBias: 0.72 }),
    intersectionCap: makeSurface(
      new THREE.MeshStandardMaterial({
        color: '#2d333b',
        roughness: 0.82,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      { isRoad: true, puddleBias: 0.72 }
    ),
    crosswalk: new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    sidewalk: makeSurface(new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#8e96a0', roughness: 0.86 }), { puddleBias: 0.58 }),
    towerShaft: makeUrban('#a6b2c0', 0.56),
    podium: makeUrban('#7e8792', 0.2, textures.concrete),
    brick: makeUrban('#b56e57', 0.14, textures.brick),
    sandstoneBldg: makeUrban('#d4be98', 0.18, textures.sandstone),
    barnWood: new THREE.MeshStandardMaterial({ map: textures.brick, color: '#9c362c', roughness: 0.86 }),
    roofMetal: new THREE.MeshStandardMaterial({ map: textures.metal, color: '#64748b', roughness: 0.4, metalness: 0.72 }),
    hay: new THREE.MeshStandardMaterial({ map: textures.hay, roughness: 0.94 }),
    trunk: new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.92 }),
    foliage: new THREE.MeshStandardMaterial({ color: '#387638', roughness: 0.86 }),
    jungleFoliage: new THREE.MeshStandardMaterial({ color: '#1f6b36', roughness: 0.84 }),
    acaciaFoliage: new THREE.MeshStandardMaterial({ color: '#6b8538', roughness: 0.88 }),
    pine: new THREE.MeshStandardMaterial({ color: '#275938', roughness: 0.88 }),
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

  function buildHeightfieldMesh(
    wx0: number,
    wz0: number,
    segs: number,
    biome: InfiniteBiomeKind
  ): { mesh: THREE.Mesh; geo: THREE.PlaneGeometry } {
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const useVertexColor = biome === 'canyon' || biome === 'mountains' || biome === 'volcanic';
    const colors = useVertexColor ? new Float32Array(pos.count * 3) : null;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const gx = wx0 + lx;
      const gz = wz0 + lz;
      const y = sampleInfiniteGroundHeight(gx, gz);
      pos.setY(i, y);

      if (colors) {
        if (biome === 'canyon') {
          if (y < 26) col.set('#59443b');
          else if (y < 76) col.set('#a84d32');
          else if (y < 136) col.set('#c96f43');
          else if (y < 186) col.set('#d99b66');
          else col.set('#96734e');
        } else if (biome === 'volcanic') {
          if (y < 28) col.set('#33363b');
          else if (y < 95) col.set('#26282e');
          else if (y < 150) col.set('#443530');
          else col.set('#6e3322');
        } else {
          if (y < 24) col.set('#3d6e3a');
          else if (y < 85) col.set('#5c6658');
          else if (y < 155) col.set('#7a7d82');
          else col.set('#e5ecf2');
        }
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
      }
    }

    if (colors) {
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    geo.computeVertexNormals();

    const mat =
      biome === 'canyon'
        ? sharedMats.canyonVertex
        : biome === 'mountains'
          ? sharedMats.mountainVertex
          : biome === 'volcanic'
            ? sharedMats.volcanicVertex
            : biome === 'desert'
              ? sharedMats.sandGround
              : biome === 'rainforest'
                ? sharedMats.rainforestGround
                : biome === 'savanna'
                  ? sharedMats.savannaGround
                  : biome === 'tundra'
                    ? sharedMats.tundraGround
                    : biome === 'farmland'
                      ? sharedMats.dirtGround
                      : biome === 'megacity'
                        ? sharedMats.urbanPad
                        : sharedMats.grassGround;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(wx0, 0, wz0);
    mesh.receiveShadow = true;
    return { mesh, geo };
  }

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
      const segs = biome === 'canyon' || biome === 'mountains' || biome === 'volcanic' ? 24 : 16;
      const { mesh, geo } = buildHeightfieldMesh(wx0, wz0, segs, biome);
      disposableGeos.push(geo);
      cg.add(mesh);

      // Organic Multi-Part Trees tailored to each Biome!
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
            ? 56
            : biome === 'forest'
              ? 42
              : biome === 'mountains'
                ? 28
                : biome === 'savanna'
                  ? 22
                  : biome === 'tundra'
                    ? 18
                    : 14;
        const tPositions: Array<{ x: number; y: number; z: number; s: number }> = [];
        for (let i = 0; i < treeTarget * 2 && tPositions.length < treeTarget; i++) {
          const tx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 20);
          const tz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 20);
          const ty = sampleInfiniteGroundHeight(tx, tz);
          if (biome === 'canyon' && ty < 178) continue;
          if (biome === 'mountains' && (ty < 4 || ty > 125)) continue;
          if (biome === 'tundra' && ty < 0.5) continue;
          tPositions.push({
            x: tx,
            y: ty,
            z: tz,
            s: (biome === 'rainforest' ? 1.15 : 0.8) + rand() * 0.65,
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
            dummy.position.set(p.x, p.y - 0.35, p.z);
            dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
            dummy.scale.set(p.s, p.s * (0.85 + rand() * 0.45), p.s);
            dummy.updateMatrix();
            trunks.setMatrixAt(i, dummy.matrix);
            leaves.setMatrixAt(i, dummy.matrix);

            col.set('#ffffff').offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.14);
            leaves.setColorAt(i, col);
          }
          trunks.instanceMatrix.needsUpdate = true;
          leaves.instanceMatrix.needsUpdate = true;
          if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
          trunks.computeBoundingSphere();
          leaves.computeBoundingSphere();
          cg.add(trunks, leaves);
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
        const barnRot = (rand() - 0.5) * 0.35;
        const barn = new THREE.Mesh(archetypes.gabledTownhouse, sharedMats.barnWood);
        barn.position.set(bx, by - 0.3, bz);
        barn.rotation.y = barnRot;
        barn.scale.set(22, 13.5, 16);
        cg.add(barn);

        // Warm lit doorway marker & enterable Barn / Farmhouse portal!
        const doorMesh = new THREE.Mesh(unitBox, doorGlowMat);
        doorMesh.position.set(bx + Math.sin(barnRot) * 8.1, by + 0.1, bz + Math.cos(barnRot) * 8.1);
        doorMesh.rotation.y = barnRot;
        doorMesh.scale.set(2.8, 3.2, 0.35);
        cg.add(doorMesh);

        portals.push({
          id: 'barn',
          label: `Timber Barn & Farmhouse #${(chunkSeedBase % 400) + 1}`,
          worldPos: new THREE.Vector3(bx + Math.sin(barnRot) * 9.5, by + 1.8, bz + Math.cos(barnRot) * 9.5),
          triggerRadius: 9.5,
          seed: chunkSeedBase + 7,
        });
      }

      const hayCount = 14;
      const hays = new THREE.InstancedMesh(hayCylGeo, sharedMats.hay, hayCount);
      for (let i = 0; i < hayCount; i++) {
        const hx = wx0 + (rand() - 0.5) * (CHUNK_SIZE - 45);
        const hz = wz0 + (rand() - 0.5) * (CHUNK_SIZE - 45);
        const hy = sampleInfiniteGroundHeight(hx, hz);
        dummy.position.set(hx, hy + 1.35, hz);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.setScalar(0.9 + rand() * 0.25);
        dummy.updateMatrix();
        hays.setMatrixAt(i, dummy.matrix);
      }
      hays.instanceMatrix.needsUpdate = true;
      hays.computeBoundingSphere();
      cg.add(hays);
    } else {
      // 'suburbs' or 'megacity' — Continuous stitched terrain mesh + crisp streets + enterable houses/offices!
      const isMega = biome === 'megacity';
      const { mesh: terrainMesh, geo: terrainGeo } = buildHeightfieldMesh(wx0, wz0, 14, biome);
      disposableGeos.push(terrainGeo);
      cg.add(terrainMesh);

      const centerY = sampleInfiniteGroundHeight(wx0, wz0);
      const isFlatEnoughForRoads =
        Math.abs(sampleInfiniteGroundHeight(wx0 + 110, wz0) - centerY) < 4.5 &&
        Math.abs(sampleInfiniteGroundHeight(wx0 - 110, wz0) - centerY) < 4.5 &&
        Math.abs(sampleInfiniteGroundHeight(wx0, wz0 + 110) - centerY) < 4.5 &&
        Math.abs(sampleInfiniteGroundHeight(wx0, wz0 - 110) - centerY) < 4.5 &&
        centerY > -0.2;

      if (isFlatEnoughForRoads) {
        const roadZ = new THREE.Mesh(unitBox, sharedMats.asphalt);
        roadZ.position.set(wx0, centerY + 0.01, wz0);
        roadZ.scale.set(13.2, 0.12, CHUNK_SIZE);
        const roadX = new THREE.Mesh(unitBox, sharedMats.asphalt);
        roadX.position.set(wx0, centerY + 0.005, wz0);
        roadX.scale.set(CHUNK_SIZE, 0.12, 13.2);
        const ixCap = new THREE.Mesh(unitBox, sharedMats.intersectionCap);
        ixCap.position.set(wx0, centerY + 0.025, wz0);
        ixCap.scale.set(14.0, 0.12, 14.0);
        cg.add(roadZ, roadX, ixCap);

        const halfSeg = CHUNK_SIZE * 0.5 - 12;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const swZ = new THREE.Mesh(unitBox, sharedMats.sidewalk);
            swZ.position.set(wx0 + sx * 9.0, centerY + 0.01, wz0 + sz * (12 + halfSeg * 0.5));
            swZ.scale.set(4.2, 0.16, halfSeg);
            const swX = new THREE.Mesh(unitBox, sharedMats.sidewalk);
            swX.position.set(wx0 + sx * (12 + halfSeg * 0.5), centerY + 0.01, wz0 + sz * 9.0);
            swX.scale.set(halfSeg, 0.16, 4.2);
            cg.add(swZ, swX);
          }
        }

        const cwInst = new THREE.InstancedMesh(unitBox, sharedMats.crosswalk, 16);
        let cwi = 0;
        for (let s = 0; s < 4; s++) {
          const off = -4.5 + s * 3.0;
          for (const dir of [-1, 1]) {
            dummy.position.set(wx0 + off, centerY + 0.145, wz0 + dir * 9.2);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1.1, 0.02, 3.0);
            dummy.updateMatrix();
            cwInst.setMatrixAt(cwi++, dummy.matrix);
          }
          for (const dir of [-1, 1]) {
            dummy.position.set(wx0 + dir * 9.2, centerY + 0.145, wz0 + off);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(3.0, 0.02, 1.1);
            dummy.updateMatrix();
            cwInst.setMatrixAt(cwi++, dummy.matrix);
          }
        }
        cwInst.instanceMatrix.needsUpdate = true;
        cwInst.computeBoundingSphere();
        cg.add(cwInst);
      }

      const bldgTarget = isMega ? 24 : 18;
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
        isMega ? sharedMats.towerShaft : sharedMats.brick,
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
            const gx = wx0 + qx * (36 + (j % 3) * 44 + (rand() - 0.5) * 6);
            const gz = wz0 + qz * (36 + Math.floor(j / 3) * 52 + (rand() - 0.5) * 6);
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
        const tCount = 18;
        const trunks = new THREE.InstancedMesh(organicTrees.trunk, sharedMats.trunk, tCount);
        const leaves = new THREE.InstancedMesh(organicTrees.broadCanopy, sharedMats.foliage, tCount);
        let tPlaced = 0;
        for (let i = 0; i < tCount; i++) {
          const qx = i % 2 === 0 ? 1 : -1;
          const qz = i % 4 < 2 ? 1 : -1;
          const tx = wx0 + qx * (22 + rand() * 115);
          const tz = wz0 + qz * (22 + rand() * 115);
          const ty = sampleInfiniteGroundHeight(tx, tz);
          if (ty < 0.0) continue;
          dummy.position.set(tx, ty - 0.15, tz);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.setScalar(0.85 + rand() * 0.35);
          dummy.updateMatrix();
          trunks.setMatrixAt(tPlaced, dummy.matrix);
          leaves.setMatrixAt(tPlaced, dummy.matrix);
          tPlaced++;
        }
        trunks.count = tPlaced;
        leaves.count = tPlaced;
        trunks.instanceMatrix.needsUpdate = true;
        leaves.instanceMatrix.needsUpdate = true;
        trunks.computeBoundingSphere();
        leaves.computeBoundingSphere();
        cg.add(trunks, leaves);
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

  const dispose = () => {
    for (const ch of chunks.values()) {
      disposeChunk(ch);
    }
    chunks.clear();
    archetypes.dispose();
    organicTrees.dispose();
    boulderGeo.dispose();
    icebergGeo.dispose();
    unitBox.dispose();
    hayCylGeo.dispose();
    doorGlowMat.dispose();
    Object.values(sharedMats).forEach((m) => m.dispose());
    regionBeacons.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  };

  return {
    group,
    update,
    getGroundHeightAt: sampleInfiniteGroundHeight,
    getActivePortals,
    dispose,
  };
}

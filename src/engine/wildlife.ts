import { GroundShadows } from './moverGround';
import { biomesOf, continentOf, isSleepy, resolveCommunitySpecies } from './placement';
import * as THREE from 'three';
import { getSeasonalState } from './worldSystems';
import type { DestinationConfig, DestinationId } from '../types';
import type { InfiniteBiomeKind } from './infiniteWorld';
import { perturbGeometryWatertight, safeMergeGeometries } from './organicGeometry';
import type { GrabbableEntitySpec } from './godModeEffects';
import type { ProceduralTextureBundle } from './proceduralTextures';

export type LandSpecies =
  | 'deer'
  | 'camel'
  | 'giraffe'
  | 'bear'
  | 'elephant'
  | 'lion'
  | 'zebra'
  | 'rhino'
  | 'wolf'
  | 'cow'
  | 'horse'
  | 'gorilla'
  | 'crocodile'
  | 'penguin'
  | 'flamingo'
  | 'kangaroo'
  | 'panda'
  | 'moose'
  | 'fox'
  | 'tiger'
  | 'bison'
  | 'seal'
  | 'rabbit'
  | 'otter'
  | 'squirrel'
  | 'boar'
  | 'lynx'
  | 'raccoon'
  | 'bighorn-sheep'
  | 'meerkat';

export type MarineSpecies = 'shark' | 'dolphin' | 'whale' | 'orca' | 'manta' | 'turtle' | 'fish';
export type WildlifeSpeciesId = LandSpecies | MarineSpecies | 'bird';

const ALL_LAND_SPECIES: readonly LandSpecies[] = [
  'deer',
  'camel',
  'giraffe',
  'bear',
  'elephant',
  'lion',
  'zebra',
  'rhino',
  'wolf',
  'cow',
  'horse',
  'gorilla',
  'crocodile',
  'penguin',
  'flamingo',
  'kangaroo',
  'panda',
  'moose',
  'fox',
  'tiger',
  'bison',
  'seal',
  'rabbit', 'otter', 'squirrel', 'boar', 'lynx', 'raccoon', 'bighorn-sheep', 'meerkat',
];

export interface SpeciesHabitatRule {
  species: WildlifeSpeciesId;
  domain: 'land' | 'marine' | 'air';
  allowedBiomes: readonly InfiniteBiomeKind[];
  minWaterDepth?: number;
  minGroundElevation?: number;
  maxGroundSlope?: number;
  territoryRadius: number;
  lookAheadDistance: number;
  urbanExclusionRadius: number;
}

/**
 * Geographic Habitat & Boundary Rules governing procedural spawning and containment
 * for every animal species across the continuous Earth world.
 */
export const WILDLIFE_HABITAT_RULES: Record<WildlifeSpeciesId, SpeciesHabitatRule> = {
  shark: {
    species: 'shark',
    domain: 'marine',
    allowedBiomes: ['ocean', 'coral-atoll'],
    minWaterDepth: 2.3,
    territoryRadius: 230,
    lookAheadDistance: 20,
    urbanExclusionRadius: 980,
  },
  orca: {
    species: 'orca',
    domain: 'marine',
    allowedBiomes: ['ocean', 'tundra'],
    minWaterDepth: 2.6,
    territoryRadius: 260,
    lookAheadDistance: 22,
    urbanExclusionRadius: 1020,
  },
  whale: {
    species: 'whale',
    domain: 'marine',
    allowedBiomes: ['ocean'],
    minWaterDepth: 3.4,
    territoryRadius: 340,
    lookAheadDistance: 28,
    urbanExclusionRadius: 1350,
  },
  dolphin: {
    species: 'dolphin',
    domain: 'marine',
    allowedBiomes: ['ocean', 'coral-atoll', 'mediterranean', 'rainforest', 'forest', 'tundra', 'farmland', 'suburbs'],
    minWaterDepth: 1.25,
    territoryRadius: 195,
    lookAheadDistance: 16,
    urbanExclusionRadius: 420,
  },
  manta: {
    species: 'manta',
    domain: 'marine',
    allowedBiomes: ['ocean', 'coral-atoll', 'rainforest', 'savanna', 'desert'],
    minWaterDepth: 1.5,
    territoryRadius: 210,
    lookAheadDistance: 16,
    urbanExclusionRadius: 640,
  },
  turtle: {
    species: 'turtle',
    domain: 'marine',
    allowedBiomes: ['ocean', 'coral-atoll', 'mediterranean', 'rainforest', 'forest', 'savanna', 'desert'],
    minWaterDepth: 1.0,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 480,
  },
  fish: {
    species: 'fish',
    domain: 'marine',
    allowedBiomes: ['ocean', 'coral-atoll', 'mediterranean', 'rainforest', 'forest', 'tundra', 'farmland', 'suburbs', 'canyon'],
    minWaterDepth: 0.65,
    territoryRadius: 85,
    lookAheadDistance: 10,
    urbanExclusionRadius: 240,
  },
  rabbit: { species: 'rabbit', domain: 'land', allowedBiomes: ['farmland','forest','alpine-meadow','mediterranean','suburbs','wetlands','steppe'], minGroundElevation: 0.35, maxGroundSlope: 0.42, territoryRadius: 42, lookAheadDistance: 7, urbanExclusionRadius: 160 },
  otter: { species: 'otter', domain: 'land', allowedBiomes: ['ocean','coral-atoll','mediterranean','rainforest','forest','wetlands','mangrove','fjord'], minGroundElevation: 0.1, maxGroundSlope: 0.3, territoryRadius: 65, lookAheadDistance: 8, urbanExclusionRadius: 240 },
  squirrel: { species: 'squirrel', domain: 'land', allowedBiomes: ['forest','redwood-forest','cherry-blossom','suburbs','cloud-forest'], minGroundElevation: 0.4, maxGroundSlope: 0.5, territoryRadius: 24, lookAheadDistance: 5, urbanExclusionRadius: 80 },
  boar: { species: 'boar', domain: 'land', allowedBiomes: ['forest','rainforest','mediterranean','farmland','wetlands','cloud-forest'], minGroundElevation: 0.4, maxGroundSlope: 0.38, territoryRadius: 88, lookAheadDistance: 11, urbanExclusionRadius: 500 },
  lynx: { species: 'lynx', domain: 'land', allowedBiomes: ['forest','mountains','tundra','redwood-forest','cloud-forest','fjord'], minGroundElevation: 0.65, maxGroundSlope: 0.42, territoryRadius: 155, lookAheadDistance: 14, urbanExclusionRadius: 1100 },
  raccoon: { species: 'raccoon', domain: 'land', allowedBiomes: ['forest','suburbs','farmland','mediterranean','wetlands'], minGroundElevation: 0.2, maxGroundSlope: 0.5, territoryRadius: 48, lookAheadDistance: 7, urbanExclusionRadius: 90 },
  'bighorn-sheep': { species: 'bighorn-sheep', domain: 'land', allowedBiomes: ['mountains','canyon','badlands-mesa','alpine-meadow'], minGroundElevation: 0.8, maxGroundSlope: 0.48, territoryRadius: 120, lookAheadDistance: 12, urbanExclusionRadius: 800 },
  meerkat: { species: 'meerkat', domain: 'land', allowedBiomes: ['savanna','desert','badlands-mesa','steppe','salt-flat'], minGroundElevation: 0.35, maxGroundSlope: 0.32, territoryRadius: 58, lookAheadDistance: 8, urbanExclusionRadius: 450 },
  deer: {
    species: 'deer',
    domain: 'land',
    allowedBiomes: ['forest', 'cherry-blossom', 'redwood-forest', 'mediterranean', 'alpine-meadow', 'rainforest', 'canyon', 'farmland', 'mountains', 'desert', 'wetlands', 'cloud-forest', 'fjord'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.36,
    territoryRadius: 120,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1680,
  },
  camel: {
    species: 'camel',
    domain: 'land',
    allowedBiomes: ['desert', 'badlands-mesa'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.36,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1680,
  },
  giraffe: {
    species: 'giraffe',
    domain: 'land',
    allowedBiomes: ['savanna'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.3,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1680,
  },
  bear: {
    species: 'bear',
    domain: 'land',
    allowedBiomes: ['tundra', 'mountains', 'redwood-forest', 'alpine-meadow', 'forest'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.38,
    territoryRadius: 125,
    lookAheadDistance: 13,
    urbanExclusionRadius: 1680,
  },
  elephant: {
    species: 'elephant',
    domain: 'land',
    allowedBiomes: ['savanna', 'rainforest'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.28,
    territoryRadius: 155,
    lookAheadDistance: 16,
    urbanExclusionRadius: 1720,
  },
  lion: {
    species: 'lion',
    domain: 'land',
    allowedBiomes: ['savanna', 'canyon', 'badlands-mesa', 'rainforest'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.35,
    territoryRadius: 135,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1700,
  },
  zebra: {
    species: 'zebra',
    domain: 'land',
    allowedBiomes: ['savanna'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.3,
    territoryRadius: 140,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1680,
  },
  rhino: {
    species: 'rhino',
    domain: 'land',
    allowedBiomes: ['savanna'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.28,
    territoryRadius: 135,
    lookAheadDistance: 15,
    urbanExclusionRadius: 1720,
  },
  wolf: {
    species: 'wolf',
    domain: 'land',
    allowedBiomes: ['forest', 'redwood-forest', 'alpine-meadow', 'mountains', 'tundra', 'canyon', 'badlands-mesa', 'desert'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.4,
    territoryRadius: 135,
    lookAheadDistance: 13,
    urbanExclusionRadius: 1680,
  },
  cow: {
    species: 'cow',
    domain: 'land',
    allowedBiomes: ['farmland', 'alpine-meadow', 'mediterranean', 'savanna'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.28,
    territoryRadius: 110,
    lookAheadDistance: 12,
    urbanExclusionRadius: 1450,
  },
  horse: {
    species: 'horse',
    domain: 'land',
    allowedBiomes: ['farmland', 'alpine-meadow', 'mediterranean', 'badlands-mesa', 'forest', 'mountains', 'canyon'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.32,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1500,
  },
  gorilla: {
    species: 'gorilla',
    domain: 'land',
    allowedBiomes: ['rainforest'],
    minGroundElevation: 0.65,
    maxGroundSlope: 0.36,
    territoryRadius: 115,
    lookAheadDistance: 12,
    urbanExclusionRadius: 1720,
  },
  crocodile: {
    species: 'crocodile',
    domain: 'land',
    allowedBiomes: ['rainforest', 'savanna', 'coral-atoll', 'mangrove'],
    minGroundElevation: 0.35,
    maxGroundSlope: 0.24,
    territoryRadius: 95,
    lookAheadDistance: 11,
    urbanExclusionRadius: 1680,
  },
  penguin: {
    species: 'penguin',
    domain: 'land',
    allowedBiomes: ['tundra'],
    minGroundElevation: 0.35,
    maxGroundSlope: 0.34,
    territoryRadius: 105,
    lookAheadDistance: 10,
    urbanExclusionRadius: 1650,
  },
  flamingo: {
    species: 'flamingo',
    domain: 'land',
    allowedBiomes: ['coral-atoll', 'rainforest', 'savanna', 'mediterranean', 'mangrove', 'wetlands'],
    minGroundElevation: 0.35,
    maxGroundSlope: 0.28,
    territoryRadius: 115,
    lookAheadDistance: 12,
    urbanExclusionRadius: 1580,
  },
  kangaroo: {
    species: 'kangaroo',
    domain: 'land',
    allowedBiomes: ['savanna', 'desert', 'badlands-mesa', 'mediterranean'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.34,
    territoryRadius: 150,
    lookAheadDistance: 15,
    urbanExclusionRadius: 1650,
  },
  panda: {
    species: 'panda',
    domain: 'land',
    allowedBiomes: ['cherry-blossom', 'rainforest', 'forest'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.35,
    territoryRadius: 110,
    lookAheadDistance: 11,
    urbanExclusionRadius: 1620,
  },
  moose: {
    species: 'moose',
    domain: 'land',
    allowedBiomes: ['redwood-forest', 'forest', 'mountains', 'alpine-meadow', 'tundra'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.36,
    territoryRadius: 140,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1680,
  },
  fox: {
    species: 'fox',
    domain: 'land',
    allowedBiomes: ['cherry-blossom', 'redwood-forest', 'forest', 'alpine-meadow', 'mediterranean', 'farmland', 'tundra'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.38,
    territoryRadius: 125,
    lookAheadDistance: 12,
    urbanExclusionRadius: 1480,
  },
  tiger: {
    species: 'tiger',
    domain: 'land',
    allowedBiomes: ['rainforest', 'cherry-blossom', 'savanna'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.36,
    territoryRadius: 140,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1700,
  },
  bison: {
    species: 'bison',
    domain: 'land',
    allowedBiomes: ['alpine-meadow', 'badlands-mesa', 'savanna', 'farmland', 'mountains'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.32,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1650,
  },
  seal: {
    species: 'seal',
    domain: 'land',
    allowedBiomes: ['coral-atoll', 'tundra', 'redwood-forest', 'mangrove', 'fjord'],
    minGroundElevation: 0.3,
    maxGroundSlope: 0.3,
    territoryRadius: 95,
    lookAheadDistance: 10,
    urbanExclusionRadius: 1550,
  },
  bird: {
    species: 'bird',
    domain: 'air',
    allowedBiomes: [
      'ocean',
      'coral-atoll',
      'forest',
      'cherry-blossom',
      'redwood-forest',
      'mediterranean',
      'alpine-meadow',
      'badlands-mesa',
      'rainforest',
      'savanna',
      'canyon',
      'mountains',
      'tundra',
      'farmland',
      'desert',
      'volcanic',
      'suburbs',
      'megacity',
    ],
    territoryRadius: 280,
    lookAheadDistance: 24,
    urbanExclusionRadius: 0,
  },
};

// Land animals are allowed exactly where their communities are placed.
for (const rule of Object.values(WILDLIFE_HABITAT_RULES)) {
  if (rule.domain === 'land') rule.allowedBiomes = biomesOf(rule.species);
}

export interface WildlifeStats {
  activeTotal: number;
  sharks: number;
  dolphins: number;
  whales: number;
  fish: number;
  deer: number;
  camels: number;
  giraffes: number;
  bears: number;
  birds: number;
}

export interface WildlifeUpdateContext {
  elapsed: number;
  dt: number;
  playerPos: THREE.Vector3;
  playerBiome: InfiniteBiomeKind;
  waterLevel: number;
  hasWater: boolean;
  visible: boolean;
  /** 0 in daylight, 1 after dark. */
  readonly nightFactor: number;
  sampleBiomeAt: (x: number, z: number) => InfiniteBiomeKind;
  getGroundHeightAt: (x: number, z: number) => number;
  getNearestHubAt: (x: number, z: number) => { dest: DestinationConfig; distance: number };
}

export interface WildlifeSystemHandle {
  group: THREE.Group;
  totalCount: number;
  activeCount: number;
  getStats: () => WildlifeStats;
  update: (ctx: WildlifeUpdateContext) => void;
  hijackNearestWildlife: (
    worldOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number
  ) => GrabbableEntitySpec | null;
  scatterNearby: (worldX: number, worldZ: number, radius: number) => void;
  restoreAllHijacked: () => void;
  dispose: () => void;
}

const WILDERNESS_PLAZA_RADIUS: Partial<Record<DestinationId, number>> = {
  giza: 420,
  'swiss-alps': 260,
  'grand-canyon': 190,
  'great-wall': 200,
};

interface BirdAgent {
  homeX: number;
  homeZ: number;
  biome: InfiniteBiomeKind;
  altitude: number;
  orbitRadius: number;
  angle: number;
  angularSpeed: number;
  flapPhase: number;
  flapFreq: number;
  scale: number;
  bank: number;
  active: boolean;
  hijacked?: boolean;
  worldX?: number;
  worldY?: number;
  worldZ?: number;
}

interface MarineAgent {
  species: 'shark' | 'dolphin' | 'whale' | 'orca' | 'manta' | 'turtle';
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  heading: number;
  targetHeading: number;
  speed: number;
  phase: number;
  cycleFreq: number;
  hijacked?: boolean;
  lastY?: number;
  scale: number;
  cruiseDepth: number;
  active: boolean;
}

interface FishSchool {
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  active: boolean;
}

interface FishAgent {
  schoolIdx: number;
  ox: number;
  oz: number;
  depth: number;
  phase: number;
  scale: number;
}

interface LandAnimalAgent {
  species: LandSpecies;
  biome: InfiniteBiomeKind;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  heading: number;
  targetHeading: number;
  speed: number;
  walkPhase: number;
  grazeTimer: number;
  fleeTimer: number;
  restTimer: number;
  restDuration: number;
  drinkTimer: number;
  drinkDuration: number;
  huntTimer: number;
  scale: number;
  coatTint: THREE.Color;
  legTint: THREE.Color;
  active: boolean;
  lastY?: number;
  herd: LandAnimalAgent[];
}

// ==================== COMPOSITE PROCEDURAL ANIMAL GEOMETRIES ====================

function paintVertexPattern(
  geo: THREE.BufferGeometry,
  colorFn: (x: number, y: number, z: number, ny: number) => [number, number, number]
): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute | undefined;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm ? norm.getY(i) : 0.5;
    const [r, g, b] = colorFn(x, y, z, ny);
    cols[i * 3] = r;
    cols[i * 3 + 1] = g;
    cols[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function buildBirdGeometries(): {
  body: THREE.BufferGeometry;
  leftWing: THREE.BufferGeometry;
  rightWing: THREE.BufferGeometry;
} {
  const chest = new THREE.SphereGeometry(0.32, 16, 12);
  chest.scale(0.86, 0.78, 1.95);
  const head = new THREE.SphereGeometry(0.21, 14, 10);
  head.translate(0, 0.1, 0.62);
  const beak = new THREE.ConeGeometry(0.068, 0.34, 12);
  beak.rotateX(Math.PI / 2);
  beak.translate(0, 0.08, 0.92);
  const tailFan = new THREE.ConeGeometry(0.38, 0.62, 12);
  tailFan.rotateX(-Math.PI / 2);
  tailFan.scale(1.1, 0.14, 1.0);
  tailFan.translate(0, 0.02, -0.82);

  // Layered individual tail feathers replace the single plain cone silhouette.
  const bodyParts: THREE.BufferGeometry[] = [chest, head, beak, tailFan];
  for (let featherIndex = 0; featherIndex < 7; featherIndex++) {
    const spread = (featherIndex - 3) / 3;
    const feather = new THREE.ConeGeometry(0.075, 0.58 - Math.abs(spread) * 0.10, 7, 1);
    feather.rotateX(-Math.PI / 2);
    feather.rotateY(spread * 0.24);
    feather.translate(spread * 0.17, 0.015 + (1 - Math.abs(spread)) * 0.025, -0.93);
    bodyParts.push(feather);
  }
  const body = safeMergeGeometries(bodyParts);
  bodyParts.forEach((p) => p.dispose());

  const makeWing = (sign: number) => {
    const inner = new THREE.SphereGeometry(0.5, 14, 10);
    inner.scale(0.95, 0.065, 0.46);
    inner.translate(sign * 0.46, 0, 0.04);
    const mid = new THREE.SphereGeometry(0.42, 14, 10);
    mid.scale(0.92, 0.055, 0.38);
    mid.rotateY(sign * 0.18);
    mid.translate(sign * 1.2, 0.025, -0.04);
    const tip = new THREE.ConeGeometry(0.16, 0.58, 12);
    tip.rotateZ(-sign * Math.PI / 2);
    tip.scale(1, 0.2, 0.85);
    tip.rotateY(sign * 0.28);
    tip.translate(sign * 1.78, 0.04, -0.15);

    const wingParts: THREE.BufferGeometry[] = [inner, mid, tip];
    // Seven tapered flight feathers give the trailing edge a layered, aerodynamic outline.
    for (let featherIndex = 0; featherIndex < 7; featherIndex++) {
      const t = featherIndex / 6;
      const x = sign * (0.68 + t * 1.03);
      const feather = new THREE.ConeGeometry(0.075 + t * 0.012, 0.56 - t * 0.10, 7, 1);
      feather.rotateX(-Math.PI / 2);
      feather.rotateY(sign * (0.10 + t * 0.15));
      feather.translate(x, 0.025, -0.25 - t * 0.05);
      wingParts.push(feather);
    }
    // Short overlapping covert feathers soften the joint between the wing and shoulder.
    for (let covert = 0; covert < 4; covert++) {
      const feather = new THREE.SphereGeometry(0.14, 9, 6);
      feather.scale(0.72, 0.28, 1.35);
      feather.rotateY(sign * 0.16);
      feather.translate(sign * (0.60 + covert * 0.18), 0.055, 0.02 - covert * 0.035);
      wingParts.push(feather);
    }

    const merged = safeMergeGeometries(wingParts);
    wingParts.forEach((p) => p.dispose());
    return merged;
  };

  return { body, leftWing: makeWing(-1), rightWing: makeWing(1) };
}

function buildSharkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const torso = new THREE.SphereGeometry(0.54, 18, 14);
  torso.scale(0.86, 0.82, 3.15);
  torso.translate(0, 0, 0.12);
  const snout = new THREE.ConeGeometry(0.42, 1.38, 16);
  snout.rotateX(Math.PI / 2 + 0.06);
  snout.scale(0.92, 0.72, 1.0);
  snout.translate(0, 0.02, 2.02);
  const lowerJaw = new THREE.SphereGeometry(0.28, 14, 10);
  lowerJaw.scale(0.95, 0.52, 1.55);
  lowerJaw.translate(0, -0.18, 1.48);
  const peduncle = new THREE.ConeGeometry(0.42, 2.05, 16);
  peduncle.rotateX(-Math.PI / 2);
  peduncle.scale(0.74, 0.78, 1.0);
  peduncle.translate(0, 0.0, -2.05);
  const dorsalMain = new THREE.ConeGeometry(0.32, 1.02, 12);
  dorsalMain.rotateX(-0.34);
  dorsalMain.scale(0.22, 1.0, 1.45);
  dorsalMain.translate(0, 0.74, 0.25);
  const dorsalRear = new THREE.ConeGeometry(0.14, 0.36, 10);
  dorsalRear.rotateX(-0.42);
  dorsalRear.scale(0.24, 1.0, 1.25);
  dorsalRear.translate(0, 0.34, -1.65);

  for (const side of [-1, 1]) {
    const pec = new THREE.ConeGeometry(0.36, 1.35, 12);
    pec.rotateZ(-side * Math.PI / 2);
    pec.scale(1.0, 0.16, 1.2);
    pec.rotateY(side * 0.42);
    pec.rotateZ(-side * 0.22);
    pec.translate(side * 0.82, -0.24, 0.56);
    parts.push(pec);

    const pelvic = new THREE.ConeGeometry(0.16, 0.48, 10);
    pelvic.rotateZ(-side * Math.PI / 2);
    pelvic.scale(1.0, 0.18, 1.1);
    pelvic.rotateY(side * 0.48);
    pelvic.rotateZ(-side * 0.24);
    pelvic.translate(side * 0.34, -0.22, -0.95);
    parts.push(pelvic);
  }

  const tailUpper = new THREE.ConeGeometry(0.24, 1.28, 12);
  tailUpper.rotateX(-0.52);
  tailUpper.scale(0.2, 1.0, 1.15);
  tailUpper.translate(0, 0.48, -3.22);
  const tailLower = new THREE.ConeGeometry(0.18, 0.82, 12);
  tailLower.rotateX(Math.PI + 0.44);
  tailLower.scale(0.2, 1.0, 1.05);
  tailLower.translate(0, -0.28, -3.05);

  parts.push(torso, snout, lowerJaw, peduncle, dorsalMain, dorsalRear, tailUpper, tailLower);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return perturbGeometryWatertight(merged, { amplitudeX: 0.025, amplitudeY: 0.022, amplitudeZ: 0.025, seed: 19 });
}

function buildOrcaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.SphereGeometry(0.82, 18, 14);
  body.scale(0.88, 0.86, 2.85);
  const head = new THREE.SphereGeometry(0.68, 16, 12);
  head.scale(0.92, 0.8, 1.38);
  head.translate(0, -0.05, 1.85);
  const tail = new THREE.ConeGeometry(0.58, 2.5, 16);
  tail.rotateX(-Math.PI / 2);
  tail.translate(0, -0.04, -2.85);
  const dorsal = new THREE.ConeGeometry(0.28, 1.55, 12);
  dorsal.rotateX(-0.22);
  dorsal.scale(0.26, 1.0, 1.3);
  dorsal.translate(0, 1.12, 0.05);
  for (const side of [-1, 1]) {
    const fluke = new THREE.SphereGeometry(0.62, 14, 10);
    fluke.scale(0.95, 0.1, 0.55);
    fluke.rotateY(side * 0.28);
    fluke.translate(side * 0.56, -0.05, -4.0);
    const pec = new THREE.SphereGeometry(0.52, 14, 10);
    pec.scale(1.4, 0.18, 0.85);
    pec.rotateY(side * 0.35);
    pec.rotateZ(-side * 0.35);
    pec.translate(side * 0.92, -0.35, 0.72);
    parts.push(fluke, pec);
  }
  parts.push(body, head, tail, dorsal);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  const g = perturbGeometryWatertight(merged, { amplitudeX: 0.025, amplitudeY: 0.025, amplitudeZ: 0.025, seed: 41 });
  // Signature black-and-white Orca saddle & white underbelly/eye patches
  return paintVertexPattern(g, (x, y, z) => {
    const isBelly = y < -0.18 && z > -2.1;
    const isEyePatch = Math.abs(x) > 0.36 && y > -0.02 && y < 0.32 && z > 1.15 && z < 1.9;
    const isSaddle = y > 0.25 && z < -0.45 && z > -1.35 && Math.abs(x) < 0.55;
    if (isBelly || isEyePatch) return [0.95, 0.97, 1.0];
    if (isSaddle) return [0.58, 0.64, 0.72];
    return [0.09, 0.11, 0.15];
  });
}

function buildMantaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.SphereGeometry(0.65, 16, 12);
  core.scale(1.15, 0.22, 1.65);
  for (const side of [-1, 1]) {
    const wing = new THREE.ConeGeometry(0.95, 2.6, 14);
    wing.rotateZ(-side * Math.PI / 2);
    wing.scale(1.0, 0.12, 1.2);
    wing.rotateY(side * 0.22);
    wing.translate(side * 1.45, 0.02, 0.08);
    const horn = new THREE.ConeGeometry(0.12, 0.65, 10);
    horn.rotateX(Math.PI / 2);
    horn.translate(side * 0.38, -0.02, 1.15);
    parts.push(wing, horn);
  }
  const whip = new THREE.CylinderGeometry(0.02, 0.07, 2.2, 10);
  whip.rotateX(Math.PI / 2);
  whip.translate(0, -0.02, -1.95);
  parts.push(core, whip);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return paintVertexPattern(merged, (_x, y) => (y < -0.02 ? [0.85, 0.9, 0.94] : [0.16, 0.24, 0.34]));
}

function buildTurtleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shell = new THREE.SphereGeometry(0.68, 16, 12);
  shell.scale(0.92, 0.44, 1.18);
  shell.translate(0, 0.08, 0);
  const head = new THREE.SphereGeometry(0.22, 14, 10);
  head.scale(0.85, 0.78, 1.25);
  head.translate(0, 0.05, 0.92);
  for (const side of [-1, 1]) {
    const fFlip = new THREE.SphereGeometry(0.48, 12, 8);
    fFlip.scale(1.0, 0.09, 0.36);
    fFlip.rotateY(side * 0.38);
    fFlip.translate(side * 0.72, -0.02, 0.36);
    const rFlip = new THREE.SphereGeometry(0.26, 12, 8);
    rFlip.scale(0.95, 0.09, 0.45);
    rFlip.rotateY(-side * 0.32);
    rFlip.translate(side * 0.44, -0.04, -0.68);
    parts.push(fFlip, rFlip);
  }
  parts.push(shell, head);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return paintVertexPattern(merged, (x, y, z) => {
    const scute = Math.sin(x * 7.5) * Math.cos(z * 7.5);
    if (y > 0.06 && Math.hypot(x, z) < 0.72) {
      return scute > 0.15 ? [0.24, 0.44, 0.28] : [0.38, 0.34, 0.2];
    }
    return [0.36, 0.54, 0.34];
  });
}

function buildDolphinGeometry(): THREE.BufferGeometry {
  const hull = new THREE.SphereGeometry(0.42, 18, 14);
  hull.scale(0.84, 0.88, 2.95);
  const rostrum = new THREE.ConeGeometry(0.16, 0.78, 14);
  rostrum.rotateX(Math.PI / 2);
  rostrum.translate(0, -0.04, 1.48);
  const peduncle = new THREE.ConeGeometry(0.32, 1.25, 14);
  peduncle.rotateX(-Math.PI / 2);
  peduncle.translate(0, -0.04, -1.62);
  const dorsal = new THREE.ConeGeometry(0.14, 0.56, 12);
  dorsal.rotateX(-0.38);
  dorsal.scale(0.35, 1, 1.25);
  dorsal.translate(0, 0.44, 0.02);
  const flukeL = new THREE.ConeGeometry(0.24, 0.72, 12);
  flukeL.rotateZ(Math.PI / 2);
  flukeL.scale(1, 0.18, 0.9);
  flukeL.rotateY(-0.35);
  flukeL.translate(-0.34, -0.05, -2.22);
  const flukeR = new THREE.ConeGeometry(0.24, 0.72, 12);
  flukeR.rotateZ(-Math.PI / 2);
  flukeR.scale(1, 0.18, 0.9);
  flukeR.rotateY(0.35);
  flukeR.translate(0.34, -0.05, -2.22);
  const finL = new THREE.SphereGeometry(0.3, 12, 8);
  finL.scale(1.0, 0.1, 0.48);
  finL.rotateY(-0.32);
  finL.rotateZ(-0.42);
  finL.translate(-0.42, -0.18, 0.36);
  const finR = new THREE.SphereGeometry(0.3, 12, 8);
  finR.scale(1.0, 0.1, 0.48);
  finR.rotateY(0.32);
  finR.rotateZ(0.42);
  finR.translate(0.42, -0.18, 0.36);

  const g = safeMergeGeometries([hull, rostrum, peduncle, dorsal, flukeL, flukeR, finL, finR]);
  [hull, rostrum, peduncle, dorsal, flukeL, flukeR, finL, finR].forEach((p) => p.dispose());
  return perturbGeometryWatertight(g, { amplitudeX: 0.02, amplitudeY: 0.02, amplitudeZ: 0.02, seed: 31 });
}

function buildWhaleGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(2.4, 20, 14);
  body.scale(0.92, 0.78, 2.85);
  const jaw = new THREE.SphereGeometry(1.75, 16, 12);
  jaw.scale(0.95, 0.48, 1.45);
  jaw.translate(0, -0.58, 3.85);
  const tail = new THREE.ConeGeometry(1.55, 6.4, 16);
  tail.rotateX(-Math.PI / 2);
  tail.translate(0, -0.15, -7.8);
  const flukeL = new THREE.SphereGeometry(1.9, 14, 10);
  flukeL.scale(1.0, 0.09, 0.56);
  flukeL.rotateY(-0.24);
  flukeL.translate(-1.95, -0.1, -10.8);
  const flukeR = new THREE.SphereGeometry(1.9, 14, 10);
  flukeR.scale(1.0, 0.09, 0.56);
  flukeR.rotateY(0.24);
  flukeR.translate(1.95, -0.1, -10.8);
  const pecL = new THREE.SphereGeometry(2.2, 14, 10);
  pecL.scale(1.0, 0.08, 0.34);
  pecL.rotateY(0.34);
  pecL.rotateZ(-0.28);
  pecL.translate(-3.4, -0.75, 1.2);
  const pecR = new THREE.SphereGeometry(2.2, 14, 10);
  pecR.scale(1.0, 0.08, 0.34);
  pecR.rotateY(-0.34);
  pecR.rotateZ(0.28);
  pecR.translate(3.4, -0.75, 1.2);
  const dorsal = new THREE.ConeGeometry(0.42, 1.05, 12);
  dorsal.rotateX(-0.45);
  dorsal.scale(0.4, 1, 1.2);
  dorsal.translate(0, 1.68, -2.5);

  const g = safeMergeGeometries([body, jaw, tail, flukeL, flukeR, pecL, pecR, dorsal]);
  [body, jaw, tail, flukeL, flukeR, pecL, pecR, dorsal].forEach((p) => p.dispose());
  return perturbGeometryWatertight(g, { amplitudeX: 0.12, amplitudeY: 0.08, amplitudeZ: 0.12, seed: 55 });
}

function buildFishGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(0.3, 14, 10);
  body.scale(0.42, 0.82, 1.9);
  const dorsal = new THREE.ConeGeometry(0.12, 0.28, 10);
  dorsal.rotateX(-0.35);
  dorsal.scale(0.25, 1, 1.2);
  dorsal.translate(0, 0.26, -0.05);
  const tail = new THREE.ConeGeometry(0.24, 0.42, 10);
  tail.rotateX(Math.PI / 2);
  tail.scale(0.24, 1, 1);
  tail.translate(0, 0, -0.62);
  const g = safeMergeGeometries([body, dorsal, tail]);
  [body, dorsal, tail].forEach((p) => p.dispose());
  return g;
}

/**
 * Anatomically sculpted terrestrial species meshes (18 distinct species!),
 * built around exact hip & shoulder socket coordinates with organic vertex shading patterns.
 */
function buildLandSpeciesBodyGeometry(kind: LandSpecies): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  if (kind === 'elephant') {
    const torso = new THREE.SphereGeometry(1.25, 18, 14);
    torso.scale(0.95, 0.95, 1.42);
    torso.translate(0, 2.05, 0);
    const head = new THREE.SphereGeometry(0.76, 16, 12);
    head.translate(0, 2.38, 1.56);
    const trunkTop = new THREE.CylinderGeometry(0.22, 0.34, 1.1, 14);
    trunkTop.rotateX(0.35);
    trunkTop.translate(0, 1.82, 2.18);
    const trunkTip = new THREE.CylinderGeometry(0.11, 0.21, 1.05, 14);
    trunkTip.rotateX(-0.18);
    trunkTip.translate(0, 0.96, 2.24);
    for (const side of [-1, 1]) {
      const ear = new THREE.SphereGeometry(0.68, 14, 10);
      ear.scale(0.18, 1.08, 0.88);
      ear.rotateY(side * 0.38);
      ear.translate(side * 0.86, 2.42, 1.46);
      const tusk = new THREE.ConeGeometry(0.09, 1.25, 12);
      tusk.rotateX(Math.PI * 0.38);
      tusk.rotateZ(-side * 0.16);
      tusk.translate(side * 0.34, 1.85, 2.38);
      parts.push(ear, tusk);
    }
    const tail = new THREE.CylinderGeometry(0.05, 0.08, 1.1, 10);
    tail.rotateX(-0.22);
    tail.translate(0, 1.65, -1.78);
    parts.push(torso, head, trunkTop, trunkTip, tail);
  } else if (kind === 'rhino') {
    const torso = new THREE.SphereGeometry(0.95, 18, 14);
    torso.scale(0.94, 0.88, 1.62);
    torso.translate(0, 1.38, 0);
    const shoulder = new THREE.SphereGeometry(0.78, 14, 12);
    shoulder.translate(0, 1.54, 0.82);
    const head = new THREE.CylinderGeometry(0.32, 0.56, 1.15, 14);
    head.rotateX(Math.PI / 2 + 0.18);
    head.translate(0, 1.34, 1.72);
    const bigHorn = new THREE.ConeGeometry(0.14, 0.78, 12);
    bigHorn.rotateX(0.32);
    bigHorn.translate(0, 1.62, 2.22);
    const smallHorn = new THREE.ConeGeometry(0.1, 0.38, 12);
    smallHorn.rotateX(0.2);
    smallHorn.translate(0, 1.64, 1.86);
    const tail = new THREE.CylinderGeometry(0.04, 0.06, 0.72, 10);
    tail.rotateX(-0.25);
    tail.translate(0, 1.15, -1.52);
    parts.push(torso, shoulder, head, bigHorn, smallHorn, tail);
  } else if (kind === 'lion') {
    const torso = new THREE.SphereGeometry(0.5, 16, 12);
    torso.scale(0.84, 0.82, 1.78);
    torso.translate(0, 0.98, 0);
    const mane = new THREE.SphereGeometry(0.54, 16, 12);
    mane.scale(0.96, 1.05, 0.92);
    mane.translate(0, 1.18, 0.78);
    const head = new THREE.SphereGeometry(0.3, 14, 10);
    head.scale(0.92, 0.88, 1.18);
    head.translate(0, 1.2, 1.18);
    const tail = new THREE.CylinderGeometry(0.045, 0.06, 1.02, 10);
    tail.rotateX(-0.55);
    tail.translate(0, 0.84, -1.14);
    const tuft = new THREE.SphereGeometry(0.11, 10, 8);
    tuft.translate(0, 0.44, -1.52);
    parts.push(torso, mane, head, tail, tuft);
  } else if (kind === 'zebra' || kind === 'horse') {
    const chest = new THREE.SphereGeometry(0.56, 16, 12);
    chest.scale(0.86, 0.9, 1.68);
    chest.translate(0, 1.32, 0);
    const neck = new THREE.CylinderGeometry(0.2, 0.34, 0.92, 14);
    neck.rotateX(0.45);
    neck.translate(0, 1.76, 0.84);
    const mane = new THREE.SphereGeometry(0.42, 12, 8);
    mane.scale(0.12, 0.95, 0.35);
    mane.rotateX(0.45);
    mane.translate(0, 1.88, 0.66);
    const head = new THREE.CylinderGeometry(0.12, 0.22, 0.68, 14);
    head.rotateX(Math.PI / 2 + 0.25);
    head.translate(0, 2.08, 1.24);
    for (const side of [-1, 1]) {
      const ear = new THREE.ConeGeometry(0.06, 0.22, 10);
      ear.translate(side * 0.12, 2.32, 1.02);
      parts.push(ear);
    }
    const tail = new THREE.ConeGeometry(0.12, 0.85, 12);
    tail.rotateX(0.32);
    tail.translate(0, 0.98, -1.04);
    parts.push(chest, neck, mane, head, tail);
  } else if (kind === 'wolf') {
    const torso = new THREE.SphereGeometry(0.38, 16, 12);
    torso.scale(0.8, 0.82, 1.72);
    torso.translate(0, 0.74, 0);
    const neck = new THREE.CylinderGeometry(0.16, 0.24, 0.46, 12);
    neck.rotateX(0.48);
    neck.translate(0, 0.94, 0.56);
    const head = new THREE.ConeGeometry(0.19, 0.54, 12);
    head.rotateX(Math.PI / 2 + 0.08);
    head.translate(0, 1.04, 0.88);
    for (const side of [-1, 1]) {
      const ear = new THREE.ConeGeometry(0.06, 0.2, 10);
      ear.translate(side * 0.12, 1.22, 0.68);
      parts.push(ear);
    }
    const tail = new THREE.ConeGeometry(0.13, 0.68, 12);
    tail.rotateX(-1.05);
    tail.translate(0, 0.68, -0.84);
    parts.push(torso, neck, head, tail);
  } else if (kind === 'cow') {
    const torso = new THREE.SphereGeometry(0.68, 16, 12);
    torso.scale(0.96, 0.92, 1.56);
    torso.translate(0, 1.24, 0);
    const head = new THREE.SphereGeometry(0.32, 14, 10);
    head.scale(0.75, 0.72, 1.15);
    head.rotateX(0.15);
    head.translate(0, 1.38, 1.22);
    for (const side of [-1, 1]) {
      const horn = new THREE.ConeGeometry(0.055, 0.42, 10);
      horn.rotateZ(-side * 0.85);
      horn.rotateX(0.25);
      horn.translate(side * 0.34, 1.62, 1.15);
      parts.push(horn);
    }
    const tail = new THREE.CylinderGeometry(0.035, 0.045, 0.78, 10);
    tail.rotateX(-0.18);
    tail.translate(0, 0.95, -1.1);
    parts.push(torso, head, tail);
  } else if (kind === 'gorilla') {
    const torso = new THREE.SphereGeometry(0.62, 16, 12);
    torso.scale(1.06, 1.18, 0.95);
    torso.rotateX(0.42);
    torso.translate(0, 1.12, 0.08);
    const head = new THREE.SphereGeometry(0.32, 14, 10);
    head.scale(0.95, 1.08, 1.04);
    head.translate(0, 1.66, 0.56);
    const crest = new THREE.SphereGeometry(0.2, 12, 10);
    crest.translate(0, 1.88, 0.48);
    parts.push(torso, head, crest);
  } else if (kind === 'crocodile') {
    const body = new THREE.SphereGeometry(0.46, 16, 12);
    body.scale(1.12, 0.48, 2.35);
    body.translate(0, 0.28, 0);
    const snout = new THREE.ConeGeometry(0.26, 1.32, 14);
    snout.rotateX(Math.PI / 2);
    snout.scale(0.95, 0.45, 1.0);
    snout.translate(0, 0.24, 1.48);
    const tail = new THREE.ConeGeometry(0.36, 2.15, 14);
    tail.rotateX(-Math.PI / 2);
    tail.scale(0.88, 0.55, 1.0);
    tail.translate(0, 0.22, -1.85);
    for (const side of [-1, 1]) {
      for (const lz of [-0.62, 0.55]) {
        const limb = new THREE.CapsuleGeometry(0.09, 0.28, 6, 10);
        limb.rotateZ(Math.PI / 2);
        limb.translate(side * 0.54, 0.12, lz);
        parts.push(limb);
      }
    }
    parts.push(body, snout, tail);
  } else if (kind === 'penguin') {
    const torso = new THREE.SphereGeometry(0.34, 16, 12);
    torso.scale(0.88, 1.56, 0.84);
    torso.translate(0, 0.62, 0);
    const head = new THREE.SphereGeometry(0.22, 14, 10);
    head.translate(0, 1.18, 0.04);
    const beak = new THREE.ConeGeometry(0.06, 0.24, 10);
    beak.rotateX(Math.PI / 2 + 0.15);
    beak.translate(0, 1.15, 0.28);
    for (const side of [-1, 1]) {
      const flipper = new THREE.SphereGeometry(0.24, 12, 8);
      flipper.scale(0.18, 1.0, 0.42);
      flipper.rotateZ(-side * 0.28);
      flipper.translate(side * 0.34, 0.66, 0);
      const foot = new THREE.SphereGeometry(0.12, 10, 8);
      foot.scale(0.65, 0.28, 1.1);
      foot.translate(side * 0.14, 0.03, 0.08);
      parts.push(flipper, foot);
    }
    parts.push(torso, head, beak);
  } else if (kind === 'bear') {
    const ribcage = new THREE.SphereGeometry(0.68, 16, 12);
    ribcage.scale(0.96, 0.88, 1.48);
    ribcage.translate(0, 1.12, 0.02);
    const shoulders = new THREE.SphereGeometry(0.56, 14, 10);
    shoulders.scale(0.94, 0.96, 0.92);
    shoulders.translate(0, 1.24, 0.62);
    const haunches = new THREE.SphereGeometry(0.58, 14, 10);
    haunches.scale(0.95, 0.94, 0.95);
    haunches.translate(0, 1.08, -0.62);
    const head = new THREE.SphereGeometry(0.42, 14, 10);
    head.scale(0.96, 0.9, 1.08);
    head.translate(0, 1.32, 1.24);
    const snout = new THREE.CylinderGeometry(0.15, 0.23, 0.36, 12);
    snout.rotateX(Math.PI / 2);
    snout.translate(0, 1.24, 1.62);
    const earL = new THREE.SphereGeometry(0.11, 10, 8);
    earL.translate(-0.26, 1.64, 1.16);
    const earR = new THREE.SphereGeometry(0.11, 10, 8);
    earR.translate(0.26, 1.64, 1.16);
    const tail = new THREE.SphereGeometry(0.14, 10, 8);
    tail.translate(0, 1.05, -1.16);
    parts.push(ribcage, shoulders, haunches, head, snout, earL, earR, tail);
  } else if (kind === 'giraffe') {
    const torso = new THREE.SphereGeometry(0.68, 16, 12);
    torso.scale(0.84, 0.88, 1.62);
    torso.rotateX(-0.14);
    torso.translate(0, 2.02, -0.02);
    const withers = new THREE.SphereGeometry(0.52, 14, 10);
    withers.translate(0, 2.26, 0.56);
    const rump = new THREE.SphereGeometry(0.5, 14, 10);
    rump.translate(0, 1.88, -0.68);
    const neck = new THREE.CylinderGeometry(0.17, 0.32, 2.55, 14);
    neck.rotateX(0.24);
    neck.translate(0, 3.35, 1.02);
    const head = new THREE.CylinderGeometry(0.12, 0.2, 0.64, 12);
    head.rotateX(Math.PI / 2 + 0.12);
    head.translate(0, 4.56, 1.54);
    const ossL = new THREE.CylinderGeometry(0.025, 0.035, 0.22, 8);
    ossL.translate(-0.08, 4.78, 1.32);
    const ossR = new THREE.CylinderGeometry(0.025, 0.035, 0.22, 8);
    ossR.translate(0.08, 4.78, 1.32);
    const tail = new THREE.CylinderGeometry(0.03, 0.04, 0.85, 8);
    tail.rotateX(-0.22);
    tail.translate(0, 1.48, -1.12);
    parts.push(torso, withers, rump, neck, head, ossL, ossR, tail);
  } else if (kind === 'camel') {
    const chest = new THREE.SphereGeometry(0.64, 16, 12);
    chest.scale(0.84, 0.94, 1.56);
    chest.translate(0, 1.46, 0.0);
    const haunch = new THREE.SphereGeometry(0.48, 14, 10);
    haunch.scale(0.88, 0.95, 0.95);
    haunch.translate(0, 1.36, -0.64);
    const shoulder = new THREE.SphereGeometry(0.48, 14, 10);
    shoulder.scale(0.88, 0.95, 0.95);
    shoulder.translate(0, 1.42, 0.62);
    const hump = new THREE.SphereGeometry(0.46, 14, 10);
    hump.scale(0.82, 1.15, 1.05);
    hump.translate(0, 2.18, -0.06);
    const neckLow = new THREE.CylinderGeometry(0.2, 0.28, 0.72, 12);
    neckLow.rotateX(1.12);
    neckLow.translate(0, 1.54, 0.98);
    const neckUp = new THREE.CylinderGeometry(0.15, 0.21, 0.88, 12);
    neckUp.rotateX(0.28);
    neckUp.translate(0, 2.04, 1.34);
    const head = new THREE.CylinderGeometry(0.12, 0.19, 0.56, 12);
    head.rotateX(Math.PI / 2 + 0.14);
    head.translate(0, 2.46, 1.66);
    const earL = new THREE.SphereGeometry(0.06, 8, 6);
    earL.translate(-0.14, 2.6, 1.42);
    const earR = new THREE.SphereGeometry(0.06, 8, 6);
    earR.translate(0.14, 2.6, 1.42);
    const tail = new THREE.CylinderGeometry(0.035, 0.025, 0.62, 8);
    tail.rotateX(-0.2);
    tail.translate(0, 1.08, -1.04);
    parts.push(chest, haunch, shoulder, hump, neckLow, neckUp, head, earL, earR, tail);
  } else if (kind === 'flamingo') {
    const body = new THREE.SphereGeometry(0.28, 14, 10);
    body.scale(0.84, 0.92, 1.48);
    body.translate(0, 1.05, 0);
    const neckLow = new THREE.CylinderGeometry(0.045, 0.065, 0.56, 10);
    neckLow.rotateX(0.38);
    neckLow.translate(0, 1.38, 0.34);
    const neckUp = new THREE.CylinderGeometry(0.04, 0.045, 0.48, 10);
    neckUp.rotateX(-0.18);
    neckUp.translate(0, 1.76, 0.42);
    const head = new THREE.SphereGeometry(0.095, 12, 10);
    head.translate(0, 2.02, 0.42);
    const beak = new THREE.ConeGeometry(0.045, 0.24, 10);
    beak.rotateX(Math.PI / 2 + 0.45);
    beak.translate(0, 1.97, 0.56);
    parts.push(body, neckLow, neckUp, head, beak);
  } else if (kind === 'kangaroo') {
    const torso = new THREE.SphereGeometry(0.42, 14, 10);
    torso.scale(0.84, 1.32, 1.05);
    torso.rotateX(0.38);
    torso.translate(0, 1.05, 0.06);
    const neck = new THREE.CylinderGeometry(0.13, 0.22, 0.52, 12);
    neck.rotateX(0.22);
    neck.translate(0, 1.56, 0.32);
    const head = new THREE.ConeGeometry(0.15, 0.46, 12);
    head.rotateX(Math.PI / 2 + 0.14);
    head.translate(0, 1.82, 0.56);
    for (const side of [-1, 1]) {
      const ear = new THREE.ConeGeometry(0.055, 0.28, 10);
      ear.rotateZ(-side * 0.25);
      ear.translate(side * 0.12, 2.02, 0.36);
      parts.push(ear);
    }
    const tail = new THREE.ConeGeometry(0.15, 1.35, 12);
    tail.rotateX(-1.12);
    tail.translate(0, 0.58, -0.72);
    parts.push(torso, neck, head, tail);
  } else if (kind === 'panda') {
    const torso = new THREE.SphereGeometry(0.64, 16, 12);
    torso.scale(1.02, 0.92, 1.38);
    torso.translate(0, 0.98, 0);
    const head = new THREE.SphereGeometry(0.42, 14, 10);
    head.scale(1.04, 0.96, 1.02);
    head.translate(0, 1.18, 1.02);
    const snout = new THREE.SphereGeometry(0.18, 12, 10);
    snout.translate(0, 1.1, 1.38);
    for (const side of [-1, 1]) {
      const ear = new THREE.SphereGeometry(0.13, 10, 8);
      ear.translate(side * 0.3, 1.52, 0.94);
      parts.push(ear);
    }
    parts.push(torso, head, snout);
  } else if (kind === 'moose') {
    const chest = new THREE.SphereGeometry(0.66, 16, 12);
    chest.scale(0.88, 1.02, 1.62);
    chest.translate(0, 1.48, 0);
    const hump = new THREE.SphereGeometry(0.52, 14, 10);
    hump.translate(0, 1.86, 0.56);
    const head = new THREE.SphereGeometry(0.32, 14, 10);
    head.scale(0.62, 0.72, 1.35);
    head.rotateX(0.24);
    head.translate(0, 1.84, 1.35);
    for (const side of [-1, 1]) {
      const palm = new THREE.SphereGeometry(0.36, 14, 10);
      palm.scale(1.0, 0.58, 0.16);
      palm.rotateZ(side * 0.32);
      palm.rotateY(side * 0.22);
      palm.translate(side * 0.52, 2.24, 1.18);
      parts.push(palm);
    }
    parts.push(chest, hump, head);
  } else if (kind === 'fox') {
    const torso = new THREE.SphereGeometry(0.28, 14, 10);
    torso.scale(0.78, 0.78, 1.75);
    torso.translate(0, 0.56, 0);
    const head = new THREE.ConeGeometry(0.17, 0.48, 12);
    head.rotateX(Math.PI / 2 + 0.08);
    head.translate(0, 0.78, 0.68);
    for (const side of [-1, 1]) {
      const ear = new THREE.ConeGeometry(0.065, 0.22, 10);
      ear.translate(side * 0.11, 0.96, 0.52);
      parts.push(ear);
    }
    const tail = new THREE.SphereGeometry(0.18, 12, 10);
    tail.scale(0.75, 0.75, 2.2);
    tail.rotateX(-0.35);
    tail.translate(0, 0.52, -0.78);
    parts.push(torso, head, tail);
  } else if (kind === 'tiger') {
    const torso = new THREE.SphereGeometry(0.52, 16, 12);
    torso.scale(0.84, 0.82, 1.82);
    torso.translate(0, 0.96, 0);
    const head = new THREE.SphereGeometry(0.32, 14, 10);
    head.scale(0.96, 0.9, 1.16);
    head.translate(0, 1.18, 1.16);
    for (const side of [-1, 1]) {
      const ear = new THREE.SphereGeometry(0.08, 10, 8);
      ear.translate(side * 0.22, 1.44, 1.05);
      parts.push(ear);
    }
    const tail = new THREE.CylinderGeometry(0.05, 0.06, 1.05, 10);
    tail.rotateX(-0.55);
    tail.translate(0, 0.82, -1.18);
    parts.push(torso, head, tail);
  } else if (kind === 'bison') {
    const torso = new THREE.SphereGeometry(0.74, 16, 12);
    torso.scale(0.98, 1.04, 1.56);
    torso.translate(0, 1.32, -0.05);
    const shoulderHump = new THREE.SphereGeometry(0.68, 14, 10);
    shoulderHump.scale(0.96, 1.18, 0.98);
    shoulderHump.translate(0, 1.62, 0.58);
    const head = new THREE.SphereGeometry(0.46, 14, 10);
    head.scale(0.95, 1.08, 1.05);
    head.translate(0, 1.24, 1.24);
    for (const side of [-1, 1]) {
      const horn = new THREE.ConeGeometry(0.06, 0.36, 10);
      horn.rotateZ(-side * 0.78);
      horn.translate(side * 0.42, 1.48, 1.22);
      parts.push(horn);
    }
    parts.push(torso, shoulderHump, head);
  } else if (kind === 'rabbit' || kind === 'squirrel' || kind === 'otter' || kind === 'boar' || kind === 'lynx' || kind === 'raccoon' || kind === 'bighorn-sheep' || kind === 'meerkat') {
    const compact = kind === 'rabbit' || kind === 'squirrel' || kind === 'raccoon' || kind === 'meerkat';
    const torso = new THREE.SphereGeometry(kind === 'boar' ? 0.56 : compact ? 0.3 : 0.43, 18, 14);
    torso.scale(kind === 'boar' ? 1.12 : 0.9, kind === 'boar' ? 0.92 : 0.86, kind === 'otter' ? 1.9 : 1.55);
    torso.translate(0, kind === 'boar' ? 0.92 : compact ? 0.58 : 0.86, 0);
    const head = new THREE.SphereGeometry(kind === 'boar' ? 0.34 : compact ? 0.19 : 0.27, 16, 12);
    head.scale(kind === 'boar' ? 1.0 : 0.92, 0.94, kind === 'boar' ? 1.35 : 1.12);
    head.translate(0, kind === 'boar' ? 1.02 : compact ? 0.82 : 1.08, kind === 'boar' ? 1.02 : 0.82);
    parts.push(torso, head);
    for (const side of [-1, 1]) {
      if (kind === 'rabbit') {
        const ear = new THREE.CapsuleGeometry(0.065, 0.38, 4, 8); ear.rotateZ(-side * 0.18); ear.translate(side * 0.13, 1.18, 0.8); parts.push(ear);
      } else if (kind === 'lynx') {
        const ear = new THREE.ConeGeometry(0.075, 0.28, 10); ear.translate(side * 0.2, 1.42, 0.78); parts.push(ear);
        const cheek = new THREE.SphereGeometry(0.12, 10, 8); cheek.scale(0.7, 1.0, 1.4); cheek.translate(side * 0.22, 0.98, 0.9); parts.push(cheek);
      } else if (kind === 'bighorn-sheep') {
        const horn = new THREE.TorusGeometry(0.22, 0.065, 8, 16, Math.PI * 1.55); horn.rotateY(side * 0.45); horn.rotateX(Math.PI * 0.5); horn.translate(side * 0.25, 1.28, 0.88); parts.push(horn);
      } else if (kind === 'boar') {
        const tusk = new THREE.ConeGeometry(0.065, 0.28, 10); tusk.rotateX(Math.PI * 0.82); tusk.translate(side * 0.22, 0.9, 1.18); parts.push(tusk);
      } else if (kind === 'meerkat') {
        const arm = new THREE.CapsuleGeometry(0.065, 0.42, 4, 8); arm.rotateZ(side * 0.15); arm.translate(side * 0.22, 0.48, 0.42); parts.push(arm);
      }
    }
    if (kind === 'squirrel' || kind === 'raccoon' || kind === 'otter') {
      const tail = new THREE.TorusGeometry(kind === 'squirrel' ? 0.34 : 0.18, kind === 'squirrel' ? 0.16 : 0.09, 10, 18, Math.PI * 1.65);
      tail.rotateX(Math.PI * 0.5); tail.rotateZ(kind === 'squirrel' ? -0.35 : 0.1); tail.translate(0, kind === 'squirrel' ? 0.78 : 0.52, -0.92); parts.push(tail);
    }
    if (kind === 'raccoon') {
      const mask = new THREE.SphereGeometry(0.2, 12, 8); mask.scale(1.3, 0.52, 0.35); mask.translate(0, 0.83, 1.0); parts.push(mask);
    }
    if (kind === 'meerkat') {
      const uprightChest = new THREE.SphereGeometry(0.2, 12, 10); uprightChest.scale(0.8, 1.45, 0.7); uprightChest.translate(0, 0.82, 0.16); parts.push(uprightChest);
    }
  } else if (kind === 'seal') {
    const body = new THREE.SphereGeometry(0.38, 16, 12);
    body.scale(0.95, 0.68, 2.05);
    body.translate(0, 0.32, 0);
    const head = new THREE.SphereGeometry(0.24, 14, 10);
    head.translate(0, 0.54, 0.78);
    const tail = new THREE.ConeGeometry(0.28, 0.65, 12);
    tail.rotateX(-Math.PI / 2);
    tail.scale(1.2, 0.35, 1.0);
    tail.translate(0, 0.2, -0.95);
    for (const side of [-1, 1]) {
      const flipper = new THREE.SphereGeometry(0.26, 12, 8);
      flipper.scale(1.0, 0.14, 0.52);
      flipper.rotateY(side * 0.25);
      flipper.translate(side * 0.45, 0.14, 0.25);
      parts.push(flipper);
    }
    parts.push(body, head, tail);
  } else {
    // Deer
    const chest = new THREE.SphereGeometry(0.44, 16, 12);
    chest.scale(0.86, 0.88, 1.68);
    chest.translate(0, 1.08, 0.0);
    const shoulder = new THREE.SphereGeometry(0.34, 14, 10);
    shoulder.scale(0.92, 1.02, 0.96);
    shoulder.translate(0, 1.04, 0.52);
    const haunch = new THREE.SphereGeometry(0.36, 14, 10);
    haunch.scale(0.94, 1.06, 1.04);
    haunch.translate(0, 1.04, -0.54);
    const neck = new THREE.CylinderGeometry(0.13, 0.22, 0.78, 12);
    neck.rotateX(0.32);
    neck.translate(0, 1.54, 0.74);
    const skull = new THREE.SphereGeometry(0.16, 12, 10);
    skull.scale(0.88, 0.92, 1.15);
    skull.translate(0, 1.9, 0.92);
    const muzzle = new THREE.CylinderGeometry(0.075, 0.125, 0.34, 12);
    muzzle.rotateX(Math.PI / 2 + 0.18);
    muzzle.translate(0, 1.84, 1.16);
    const earL = new THREE.ConeGeometry(0.065, 0.22, 10);
    earL.rotateZ(0.55);
    earL.rotateX(-0.2);
    earL.translate(-0.16, 2.02, 0.82);
    const earR = new THREE.ConeGeometry(0.065, 0.22, 10);
    earR.rotateZ(-0.55);
    earR.rotateX(-0.2);
    earR.translate(0.16, 2.02, 0.82);
    const tail = new THREE.ConeGeometry(0.09, 0.26, 10);
    tail.rotateX(-0.7);
    tail.translate(0, 1.12, -0.88);

    for (const side of [-1, 1]) {
      const beam = new THREE.CylinderGeometry(0.024, 0.038, 0.56, 8);
      beam.rotateZ(-side * 0.44);
      beam.rotateX(-0.18);
      beam.translate(side * 0.18, 2.2, 0.86);
      const tine1 = new THREE.CylinderGeometry(0.016, 0.024, 0.26, 8);
      tine1.rotateZ(-side * 0.12);
      tine1.rotateX(0.45);
      tine1.translate(side * 0.2, 2.26, 0.96);
      const tine2 = new THREE.CylinderGeometry(0.015, 0.022, 0.28, 8);
      tine2.rotateZ(-side * 0.82);
      tine2.translate(side * 0.34, 2.38, 0.8);
      parts.push(beam, tine1, tine2);
    }
    parts.push(chest, shoulder, haunch, neck, skull, muzzle, earL, earR, tail);
  }

  // Small, correctly placed eye geometry is shared by the existing species bodies.
  // The coordinates follow the +Z-facing head convention used by the animal rigs.
  const eyeAnchors: Partial<Record<LandSpecies, [number, number, number, number]>> = {
    deer: [0.17, 1.92, 1.06, 0.052],
    camel: [0.15, 2.43, 1.58, 0.05],
    giraffe: [0.12, 4.54, 1.52, 0.052],
    bear: [0.24, 1.42, 1.47, 0.06],
    elephant: [0.34, 2.46, 1.94, 0.065],
    lion: [0.14, 1.29, 1.36, 0.052],
    zebra: [0.13, 2.11, 1.43, 0.048],
    horse: [0.13, 2.11, 1.43, 0.048],
    rhino: [0.21, 1.57, 1.91, 0.052],
    wolf: [0.12, 1.08, 1.00, 0.045],
    fox: [0.12, 1.08, 1.00, 0.045],
    lynx: [0.13, 1.16, 1.05, 0.045],
    cow: [0.14, 1.42, 1.42, 0.05],
    gorilla: [0.20, 1.68, 0.82, 0.055],
    crocodile: [0.28, 0.46, 1.62, 0.048],
    penguin: [0.105, 1.20, 0.20, 0.038],
    flamingo: [0.075, 2.03, 0.46, 0.032],
    kangaroo: [0.10, 1.84, 0.72, 0.04],
    panda: [0.20, 1.27, 1.32, 0.052],
    moose: [0.17, 1.95, 1.06, 0.052],
    bison: [0.16, 1.62, 1.30, 0.052],
    rabbit: [0.10, 0.82, 0.55, 0.034],
    otter: [0.09, 0.62, 0.78, 0.034],
    squirrel: [0.075, 0.78, 0.42, 0.028],
    boar: [0.12, 1.08, 0.98, 0.042],
    raccoon: [0.12, 0.98, 0.88, 0.04],
    'bighorn-sheep': [0.14, 1.54, 1.20, 0.045],
    meerkat: [0.07, 1.08, 0.42, 0.032],
  };
  const eye = eyeAnchors[kind];
  if (eye) {
    const [eyeX, eyeY, eyeZ, eyeRadius] = eye;
    for (const side of [-1, 1]) {
      const eyeGeo = new THREE.SphereGeometry(eyeRadius, 10, 8);
      eyeGeo.scale(1.0, 0.82, 0.62);
      eyeGeo.translate(side * eyeX, eyeY, eyeZ);
      parts.push(eyeGeo);
    }
  }

  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  const organic = perturbGeometryWatertight(merged, {
    amplitudeX: 0.018,
    amplitudeY: 0.016,
    amplitudeZ: 0.018,
    seed: 77 + kind.length * 13,
  });

  // Paint distinctive per-vertex coat markings (Zebra/Tiger stripes, Panda patches, Giraffe reticulations, Penguin tuxedo, Flamingo beak, Fox tail tip)
  return paintVertexPattern(organic, (x, y, z) => {
    const eye = eyeAnchors[kind];
    if (eye) {
      const [eyeX, eyeY, eyeZ, eyeRadius] = eye;
      const eyeDistance = Math.min(
        Math.hypot(x - eyeX, y - eyeY, z - eyeZ),
        Math.hypot(x + eyeX, y - eyeY, z - eyeZ)
      );
      if (eyeDistance < eyeRadius * 1.18) return [0.035, 0.028, 0.022];
    }
    if (kind === 'zebra') {
      const stripe = Math.sin(z * 16.5 + y * 5.0) > 0.05;
      return stripe ? [0.96, 0.96, 0.96] : [0.14, 0.14, 0.16];
    }
    if (kind === 'tiger') {
      const stripe = Math.sin(z * 15.0 + y * 4.2) > 0.32;
      if (stripe) return [0.12, 0.1, 0.09];
      if (y < 0.72) return [0.96, 0.94, 0.9];
      return [0.95, 0.55, 0.18];
    }
    if (kind === 'panda') {
      const isShoulderBand = z > 0.15 && z < 0.72;
      const isEar = y > 1.38 && z > 0.75;
      const isEyePatch = z > 1.24 && y > 1.12 && Math.abs(x) > 0.1;
      return isShoulderBand || isEar || isEyePatch ? [0.12, 0.12, 0.14] : [0.97, 0.97, 0.98];
    }
    if (kind === 'flamingo') {
      if (z > 0.5 && y > 1.88) return [0.14, 0.14, 0.16]; // Black-tipped curved bill
      return [0.98, 0.52, 0.68];
    }
    if (kind === 'fox') {
      if (z < -0.95 || (y < 0.66 && z > 0.3)) return [0.97, 0.97, 0.98]; // White tail tip & chest
      return [0.92, 0.42, 0.16];
    }
    if (kind === 'giraffe') {
      const spot = Math.sin(x * 8.5) * Math.sin(y * 7.2) * Math.cos(z * 8.2);
      return spot > 0.12 ? [0.58, 0.36, 0.16] : [0.98, 0.84, 0.54];
    }
    if (kind === 'penguin') {
      if (z > 0.18 && y > 1.05) return [0.96, 0.62, 0.14]; // Beak
      if (y < 0.08) return [0.92, 0.58, 0.14]; // Feet
      return z > 0.06 && y < 1.02 ? [0.96, 0.97, 0.99] : [0.12, 0.14, 0.19]; // Tuxedo belly vs black back
    }
    if (kind === 'elephant') {
      if (z > 2.05 && Math.abs(x) > 0.2 && y > 1.35 && y < 2.2) return [0.98, 0.95, 0.84]; // Ivory tusks!
      return [0.88, 0.88, 0.9];
    }
    if (kind === 'lion') {
      if (z > 0.42 && z < 1.08 && y > 0.86) return [0.52, 0.34, 0.18]; // Rich dark mane
      return [0.96, 0.86, 0.68];
    }
    if (kind === 'cow') {
      const patch = Math.sin(x * 4.2 + z * 3.1) * Math.cos(y * 4.5 - z * 2.2);
      return patch > 0.25 ? [0.22, 0.2, 0.19] : [0.96, 0.95, 0.93];
    }
    if (kind === 'gorilla') {
      // Silverback saddle highlight!
      return y > 1.0 && z < 0.15 && Math.abs(x) < 0.45 ? [0.74, 0.76, 0.8] : [0.22, 0.22, 0.24];
    }
    if (kind === 'deer') {
      if (z < -1.05 && y > 0.48 && y < 1.35) return [0.96, 0.94, 0.88];
      if (y < 0.58) return [0.72, 0.68, 0.62];
    }
    if (kind === 'camel') {
      if (y > 1.78 && z > -0.48 && z < 0.42) return [0.82, 0.69, 0.52];
      if (z > 1.48 && y > 2.18) return [0.68, 0.54, 0.42];
    }
    if (kind === 'wolf' || kind === 'lynx') {
      if (z > 0.72 && y > 0.78 && y < 1.18) return [0.76, 0.71, 0.64];
      if (y > 0.9 && z < 0.2) return [0.66, 0.67, 0.69];
      if (y < 0.36) return [0.72, 0.69, 0.64];
    }
    if (kind === 'raccoon') {
      const mask = z > 0.68 && y > 0.78 && y < 1.16 && Math.abs(x) > 0.055 && Math.abs(x) < 0.22;
      if (mask) return [0.24, 0.23, 0.22];
      if (z < -0.95 && z > -1.72) {
        const rings = Math.sin((z + 1.0) * 22);
        return rings > 0.08 ? [0.20, 0.20, 0.21] : [0.82, 0.81, 0.78];
      }
      if (z > 0.82 && Math.abs(x) < 0.12 && y < 0.92) return [0.86, 0.81, 0.72];
    }
    if (kind === 'squirrel') {
      if (z < -0.72 && y > 0.35) {
        const tailBand = Math.sin((z + 0.72) * 11 + y * 1.8);
        return tailBand > 0.35 ? [0.56, 0.43, 0.31] : [0.96, 0.88, 0.74];
      }
      if (z > 0.36 && y < 0.42) return [0.93, 0.86, 0.74];
    }
    if (kind === 'boar') {
      if (y > 1.32 && z < 0.45) return [0.40, 0.35, 0.31];
      if (z > 1.12 && y < 0.95) return [0.76, 0.70, 0.61];
    }
    if (kind === 'bison') {
      if (z > 0.35 && y > 1.15) return [0.48, 0.37, 0.28];
      if (y < 0.48) return [0.70, 0.64, 0.57];
    }
    if (kind === 'bighorn-sheep') {
      if (y > 1.65 && z > 0.82) return [0.86, 0.82, 0.74];
      if (y < 0.42) return [0.68, 0.64, 0.59];
    }
    if (kind === 'meerkat') {
      if (z > 0.30 && y > 0.76 && y < 1.22 && Math.abs(x) > 0.035 && Math.abs(x) < 0.13) {
        return [0.28, 0.25, 0.22];
      }
      if (y < 0.34) return [0.82, 0.74, 0.62];
    }
    if (kind === 'seal' || kind === 'otter') {
      if (y < 0.30) return [0.92, 0.93, 0.94];
      if (Math.sin(x * 15.0 + z * 11.0) * Math.cos(y * 13.0) > 0.88) return [0.42, 0.46, 0.50];
    }
    // Natural countershading (slightly lighter underbelly, deeper back)
    const shade = THREE.MathUtils.clamp(0.84 + y * 0.06, 0.78, 1.04);
    return [shade, shade, shade];
  });
}

function buildSculptedLegGeometry(): THREE.BufferGeometry {
  const socketCap = new THREE.SphereGeometry(0.135, 14, 10);
  socketCap.scale(0.95, 1.35, 1.05);
  socketCap.translate(0, 0.04, 0);
  const upperThigh = new THREE.CylinderGeometry(0.11, 0.075, 0.48, 12);
  upperThigh.translate(0, -0.22, 0);
  const kneeJoint = new THREE.SphereGeometry(0.074, 12, 8);
  kneeJoint.translate(0, -0.45, 0.005);
  const lowerShin = new THREE.CylinderGeometry(0.068, 0.052, 0.5, 12);
  lowerShin.translate(0, -0.69, 0.01);
  const hoof = new THREE.CylinderGeometry(0.056, 0.072, 0.1, 12);
  hoof.translate(0, -0.96, 0.02);
  const merged = safeMergeGeometries([socketCap, upperThigh, kneeJoint, lowerShin, hoof]);
  [socketCap, upperThigh, kneeJoint, lowerShin, hoof].forEach((p) => p.dispose());
  return merged;
}

// ==================== MULTI-SPECIES ECOSYSTEM RESOLUTION ====================

function resolveCoatColor(species: LandSpecies, biome: InfiniteBiomeKind, seedIdx: number): string {
  const vary = seedIdx % 4;
  switch (species) {
    case 'bear':
      if (biome === 'tundra') return ['#f1f5f9', '#e2e8f0', '#f8fafc', '#e6edf5'][vary];
      return ['#5c4033', '#4a3225', '#6b4c3b', '#3d281e'][vary];
    case 'camel':
      return ['#c89b62', '#b88950', '#d6ad78', '#be9157'][vary];
    case 'giraffe':
      return ['#f5d08a', '#e8c174', '#fcd896', '#dfb668'][vary];
    case 'elephant':
      return ['#7d8084', '#6d7176', '#8a8984', '#74706c'][vary];
    case 'rhino':
      return ['#74787c', '#64686d', '#807d78', '#5e6267'][vary];
    case 'lion':
      return biome === 'rainforest'
        ? ['#d69e4a', '#c98f3a', '#dfb05e', '#b87f32'][vary]
        : ['#d9a65a', '#c89448', '#e2b46b', '#bf8a40'][vary];
    case 'zebra':
    case 'panda':
    case 'tiger':
    case 'flamingo':
    case 'fox':
      return '#ffffff';
    case 'kangaroo':
      return ['#b87344', '#a86538', '#c68252', '#9a5a30'][vary];
    case 'moose':
      return ['#4a3224', '#3d281c', '#573b2b', '#432d20'][vary];
    case 'bison':
      return ['#3f2b1e', '#332217', '#4c3425', '#2e1e14'][vary];
    case 'seal':
    case 'otter':
      return ['#64748b', '#475569', '#94a3b8', '#526071'][vary];
    case 'rabbit': return ['#d6d3d1','#f5f5f4','#a8a29e','#8b8178'][vary];
    case 'squirrel': return ['#a16207','#92400e','#b45309','#78350f'][vary];
    case 'boar': return ['#57534e','#44403c','#78716c','#3f3f46'][vary];
    case 'lynx': return ['#c4a484','#a78b70','#d6c2a5','#9a826a'][vary];
    case 'raccoon': return ['#6b7280','#52525b','#78716c','#64748b'][vary];
    case 'bighorn-sheep': return ['#a8a29e','#d6d3d1','#78716c','#b7a99a'][vary];
    case 'meerkat': return ['#c69c6d','#b8895a','#d6ad78','#a8794e'][vary];
    case 'wolf':
      if (biome === 'tundra') return ['#e5ebf0', '#d8e0e8', '#f1f5f9', '#cbd5e1'][vary];
      if (biome === 'desert') return ['#d4a46a', '#c49258', '#deb47e', '#b8864c'][vary];
      return ['#646b72', '#52575e', '#786e64', '#484d52'][vary];
    case 'cow':
      return ['#ffffff', '#e6d8c8', '#c9a684', '#f2efe9'][vary];
    case 'horse':
      return ['#7c4a2d', '#3a2b22', '#c89862', '#d8d4cc'][vary];
    case 'gorilla':
      return ['#c8cbd0', '#b8bcc2', '#d2d4d8', '#adb1b8'][vary];
    case 'crocodile':
      return ['#485e3b', '#3b5030', '#546944', '#3f5434'][vary];
    case 'penguin':
      return ['#ffffff', '#f8fafc', '#f1f5f9', '#ffffff'][vary];
    default:
      return ['#9c6b43', '#875938', '#ad7a50', '#7a4f30'][vary];
  }
}

function resolveBirdColor(biome: InfiniteBiomeKind, seedIdx: number): string {
  if (biome === 'ocean' || biome === 'coral-atoll') return ['#f8fafc', '#e2e8f0', '#cbd5e1', '#f1f5f9'][seedIdx % 4];
  if (biome === 'rainforest' || biome === 'cherry-blossom') {
    return ['#ef4444', '#22c55e', '#3b82f6', '#eab308', '#f97316', '#ec4899'][seedIdx % 6];
  }
  if (biome === 'savanna') return ['#f8fafc', '#d97706', '#334155', '#fb7185'][seedIdx % 4];
  if (biome === 'canyon' || biome === 'badlands-mesa' || biome === 'mountains') {
    return ['#4b3629', '#33261d', '#6b4f3a', '#261c15'][seedIdx % 4];
  }
  if (biome === 'tundra') return '#f1f5f9';
  return ['#f8fafc', '#645242', '#cbd5e1', '#475569'][seedIdx % 4];
}

function wrapAngleDiff(target: number, current: number): number {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const SPECIES_RIG_SPEC: Record<
  LandSpecies,
  { hipY: number; legScaleY: number; legThickness: number; legXOff: number; frontZOff: number; rearZOff: number; hasLegs: boolean }
> = {
  deer: { hipY: 1.0, legScaleY: 0.98, legThickness: 0.95, legXOff: 0.24, frontZOff: 0.5, rearZOff: -0.52, hasLegs: true },
  camel: { hipY: 1.35, legScaleY: 1.34, legThickness: 1.05, legXOff: 0.24, frontZOff: 0.6, rearZOff: -0.62, hasLegs: true },
  giraffe: { hipY: 1.9, legScaleY: 1.88, legThickness: 1.05, legXOff: 0.28, frontZOff: 0.56, rearZOff: -0.64, hasLegs: true },
  bear: { hipY: 1.02, legScaleY: 1.0, legThickness: 1.55, legXOff: 0.38, frontZOff: 0.6, rearZOff: -0.6, hasLegs: true },
  elephant: { hipY: 1.65, legScaleY: 1.64, legThickness: 2.35, legXOff: 0.62, frontZOff: 0.88, rearZOff: -0.92, hasLegs: true },
  rhino: { hipY: 1.15, legScaleY: 1.14, legThickness: 1.85, legXOff: 0.46, frontZOff: 0.78, rearZOff: -0.82, hasLegs: true },
  lion: { hipY: 0.92, legScaleY: 0.9, legThickness: 1.15, legXOff: 0.25, frontZOff: 0.54, rearZOff: -0.58, hasLegs: true },
  zebra: { hipY: 1.24, legScaleY: 1.22, legThickness: 1.0, legXOff: 0.24, frontZOff: 0.58, rearZOff: -0.6, hasLegs: true },
  horse: { hipY: 1.26, legScaleY: 1.24, legThickness: 1.04, legXOff: 0.25, frontZOff: 0.6, rearZOff: -0.62, hasLegs: true },
  wolf: { hipY: 0.7, legScaleY: 0.68, legThickness: 0.85, legXOff: 0.18, frontZOff: 0.42, rearZOff: -0.44, hasLegs: true },
  cow: { hipY: 1.12, legScaleY: 1.1, legThickness: 1.28, legXOff: 0.34, frontZOff: 0.64, rearZOff: -0.64, hasLegs: true },
  gorilla: { hipY: 0.96, legScaleY: 0.96, legThickness: 1.48, legXOff: 0.44, frontZOff: 0.42, rearZOff: -0.34, hasLegs: true },
  crocodile: { hipY: 0.2, legScaleY: 0.2, legThickness: 1.0, legXOff: 0.3, frontZOff: 0.4, rearZOff: -0.4, hasLegs: false },
  penguin: { hipY: 0.2, legScaleY: 0.2, legThickness: 1.0, legXOff: 0.15, frontZOff: 0, rearZOff: 0, hasLegs: false },
  flamingo: { hipY: 0.98, legScaleY: 0.98, legThickness: 0.42, legXOff: 0.1, frontZOff: 0.04, rearZOff: -0.04, hasLegs: true },
  kangaroo: { hipY: 0.88, legScaleY: 0.88, legThickness: 0.92, legXOff: 0.22, frontZOff: 0.26, rearZOff: -0.32, hasLegs: true },
  panda: { hipY: 0.86, legScaleY: 0.84, legThickness: 1.52, legXOff: 0.36, frontZOff: 0.52, rearZOff: -0.52, hasLegs: true },
  moose: { hipY: 1.42, legScaleY: 1.4, legThickness: 1.12, legXOff: 0.28, frontZOff: 0.62, rearZOff: -0.64, hasLegs: true },
  fox: { hipY: 0.52, legScaleY: 0.52, legThickness: 0.68, legXOff: 0.14, frontZOff: 0.34, rearZOff: -0.36, hasLegs: true },
  tiger: { hipY: 0.9, legScaleY: 0.88, legThickness: 1.18, legXOff: 0.25, frontZOff: 0.54, rearZOff: -0.58, hasLegs: true },
  bison: { hipY: 1.18, legScaleY: 1.16, legThickness: 1.42, legXOff: 0.36, frontZOff: 0.64, rearZOff: -0.64, hasLegs: true },
  seal: { hipY: 0.15, legScaleY: 0.15, legThickness: 1.0, legXOff: 0.2, frontZOff: 0, rearZOff: 0, hasLegs: false },
  rabbit: { hipY: 0.38, legScaleY: 0.36, legThickness: 0.52, legXOff: 0.12, frontZOff: 0.24, rearZOff: -0.25, hasLegs: true },
  otter: { hipY: 0.34, legScaleY: 0.3, legThickness: 0.65, legXOff: 0.16, frontZOff: 0.32, rearZOff: -0.34, hasLegs: true },
  squirrel: { hipY: 0.28, legScaleY: 0.27, legThickness: 0.42, legXOff: 0.1, frontZOff: 0.18, rearZOff: -0.2, hasLegs: true },
  boar: { hipY: 0.78, legScaleY: 0.76, legThickness: 0.92, legXOff: 0.22, frontZOff: 0.4, rearZOff: -0.42, hasLegs: true },
  lynx: { hipY: 0.7, legScaleY: 0.68, legThickness: 0.76, legXOff: 0.18, frontZOff: 0.4, rearZOff: -0.42, hasLegs: true },
  raccoon: { hipY: 0.38, legScaleY: 0.36, legThickness: 0.55, legXOff: 0.13, frontZOff: 0.26, rearZOff: -0.28, hasLegs: true },
  'bighorn-sheep': { hipY: 0.86, legScaleY: 0.84, legThickness: 0.82, legXOff: 0.22, frontZOff: 0.44, rearZOff: -0.45, hasLegs: true },
  meerkat: { hipY: 0.42, legScaleY: 0.4, legThickness: 0.42, legXOff: 0.1, frontZOff: 0.22, rearZOff: -0.22, hasLegs: true },
};

/**
 * Builds an exact 1:1 anatomically sculpted complete animal geometry (body + legs or wings)
 * centered vertically on its midpoint so grabbed/thrown animals in God Mode preserve their exact
 * real-world silhouette, species markings, and 1:1 scale (NEVER a grey box or downscaled!).
 */
export function buildCompleteAnimalGrabGeometry(species: string): {
  geometry: THREE.BufferGeometry;
  halfHeight: number;
  boundingRadius: number;
} {
  let geo: THREE.BufferGeometry;

  if (species === 'bird') {
    const b = buildBirdGeometries();
    const wingL = b.leftWing.clone();
    wingL.rotateZ(0.22);
    const wingR = b.rightWing.clone();
    wingR.rotateZ(-0.22);
    geo = safeMergeGeometries([b.body, wingL, wingR]);
    b.body.dispose();
    b.leftWing.dispose();
    b.rightWing.dispose();
    wingL.dispose();
    wingR.dispose();
    paintVertexPattern(geo, () => [0.95, 0.96, 0.98]);
  } else if (species === 'shark') {
    geo = buildSharkGeometry();
    paintVertexPattern(geo, (_x, y) => (y < -0.15 ? [0.92, 0.95, 0.98] : [0.46, 0.54, 0.62]));
  } else if (species === 'orca') {
    geo = buildOrcaGeometry();
  } else if (species === 'dolphin') {
    geo = buildDolphinGeometry();
    paintVertexPattern(geo, (_x, y) => (y < -0.12 ? [0.9, 0.94, 0.98] : [0.42, 0.66, 0.84]));
  } else if (species === 'whale') {
    geo = buildWhaleGeometry();
    paintVertexPattern(geo, (_x, y) => (y < -0.65 ? [0.76, 0.82, 0.88] : [0.22, 0.34, 0.48]));
  } else if (species === 'manta') {
    geo = buildMantaGeometry();
  } else if (species === 'turtle') {
    geo = buildTurtleGeometry();
  } else if (species === 'fish') {
    geo = buildFishGeometry();
    paintVertexPattern(geo, () => [0.35, 0.78, 0.92]);
  } else {
    const landSpecies = (
      (ALL_LAND_SPECIES as readonly string[]).includes(species) ? species : 'deer'
    ) as LandSpecies;
    const body = buildLandSpeciesBodyGeometry(landSpecies);
    const rig = SPECIES_RIG_SPEC[landSpecies];
    if (rig.hasLegs) {
      const baseLeg = buildSculptedLegGeometry();
      const legParts: THREE.BufferGeometry[] = [body];
      for (let li = 0; li < 4; li++) {
        const lx = li === 0 || li === 2 ? -rig.legXOff : rig.legXOff;
        const lz = li < 2 ? rig.frontZOff : rig.rearZOff;
        const leg = baseLeg.clone();
        leg.scale(rig.legThickness, rig.legScaleY, rig.legThickness);
        leg.translate(lx, rig.hipY, lz);
        // Ensure vertex color attribute matches body so safeMergeGeometries preserves coat markings
        paintVertexPattern(leg, () => [0.78, 0.76, 0.74]);
        legParts.push(leg);
      }
      baseLeg.dispose();
      geo = safeMergeGeometries(legParts);
      for (const p of legParts) p.dispose();
    } else {
      geo = body;
    }
  }

  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cy = (bb.min.y + bb.max.y) * 0.5;
  const cz = (bb.min.z + bb.max.z) * 0.5;
  geo.translate(-cx, -cy, -cz);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const halfHeight = Math.max(0.28, (bb.max.y - bb.min.y) * 0.5);
  const boundingRadius = Math.max(0.45, geo.boundingSphere?.radius ?? halfHeight);
  return { geometry: geo, halfHeight, boundingRadius };
}

/**
 * TerraFlightEngine High-Density Procedural Wildlife System (840+ GPU-instanced animals, 30 species!):
 * - Dynamic per-species compact instance counts (`mesh.count = activeIdx`) keep Quest 3 GPU cost minimal!
 * - Every animal uses organic procedural fur/hide micro-texturing (`textures.animalHide`) + vertex patterns.
 */
/** Side of the world cells that each own at most one herd. */
const HERD_CELL = 165;
const HERD_RANGE = 500;

/** Typical group size as [fewest, most]; anything unlisted is a pair or alone. */
const HERD_SIZE: Partial<Record<LandSpecies, readonly [number, number]>> = {
  deer: [3, 8], zebra: [5, 11], bison: [5, 12], elephant: [3, 7], giraffe: [2, 5], camel: [3, 7], penguin: [8, 18],
  cow: [4, 10], horse: [3, 7], wolf: [3, 6], lion: [2, 5], boar: [2, 5], 'bighorn-sheep': [4, 9], meerkat: [4, 9],
  rabbit: [2, 5], moose: [1, 3], bear: [1, 2],
};

const POD_SIZE: Partial<Record<MarineAgent['species'], number>> = { orca: 5, dolphin: 8, whale: 2, manta: 3 };

function cellRandom(x: number, z: number): () => number {
  let state = (Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ 0x5bd1e995) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random() * 0.999)) * Math.cos(random() * Math.PI * 2);
}

export class WildlifeManager implements WildlifeSystemHandle {
  public readonly group: THREE.Group;
  public readonly totalCount: number;
  public activeCount = 0;
  private simulationAccumulator = 0;

  private readonly BIRD_COUNT = 168;
  private readonly SHARK_COUNT = 26;
  private readonly ORCA_COUNT = 18;
  private readonly DOLPHIN_COUNT = 32;
  private readonly WHALE_COUNT = 12;
  private readonly MANTA_COUNT = 28;
  private readonly TURTLE_COUNT = 28;
  private readonly FISH_SCHOOL_COUNT = 14;
  private readonly FISH_PER_SCHOOL = 22;
  private readonly FISH_COUNT = 308;
  private readonly LAND_COUNT = 280;
  private readonly shadows = new GroundShadows(this.LAND_COUNT);

  private birdGeos: { body: THREE.BufferGeometry; leftWing: THREE.BufferGeometry; rightWing: THREE.BufferGeometry };
  private birdMat: THREE.MeshStandardMaterial;
  private birdBodies: THREE.InstancedMesh;
  private birdWingsL: THREE.InstancedMesh;
  private birdWingsR: THREE.InstancedMesh;
  private birdEyeGeo: THREE.BufferGeometry;
  private birdEyeMat: THREE.MeshBasicMaterial;
  private birdEyes: THREE.InstancedMesh;
  private birds: BirdAgent[] = [];

  private sharkGeo: THREE.BufferGeometry;
  private orcaGeo: THREE.BufferGeometry;
  private dolphinGeo: THREE.BufferGeometry;
  private whaleGeo: THREE.BufferGeometry;
  private mantaGeo: THREE.BufferGeometry;
  private turtleGeo: THREE.BufferGeometry;
  private fishGeo: THREE.BufferGeometry;
  private spoutGeo: THREE.BufferGeometry;
  private sharkMat: THREE.MeshStandardMaterial;
  private orcaMat: THREE.MeshStandardMaterial;
  private dolphinMat: THREE.MeshStandardMaterial;
  private whaleMat: THREE.MeshStandardMaterial;
  private mantaMat: THREE.MeshStandardMaterial;
  private turtleMat: THREE.MeshStandardMaterial;
  private fishMat: THREE.MeshStandardMaterial;
  private spoutMat: THREE.MeshBasicMaterial;
  private sharkInst: THREE.InstancedMesh;
  private orcaInst: THREE.InstancedMesh;
  private dolphinInst: THREE.InstancedMesh;
  private whaleInst: THREE.InstancedMesh;
  private mantaInst: THREE.InstancedMesh;
  private turtleInst: THREE.InstancedMesh;
  private spoutInst: THREE.InstancedMesh;
  private fishInst: THREE.InstancedMesh;
  private sharks: MarineAgent[] = [];
  private orcas: MarineAgent[] = [];
  private dolphins: MarineAgent[] = [];
  private whales: MarineAgent[] = [];
  private mantas: MarineAgent[] = [];
  private turtles: MarineAgent[] = [];
  private fishSchools: FishSchool[] = [];
  private fishList: FishAgent[] = [];

  private landGeos: Record<LandSpecies, THREE.BufferGeometry>;
  private landMeshes: Record<LandSpecies, THREE.InstancedMesh>;
  private speciesActiveWriteIdx: Record<LandSpecies, number>;
  private legGeo: THREE.BufferGeometry;
  private landMat: THREE.MeshStandardMaterial;
  private legMat: THREE.MeshStandardMaterial;
  private legInst: THREE.InstancedMesh;
  private landAnimals: LandAnimalAgent[] = [];
  private predatorScanTimer = 0;
  private readonly herds = new Map<string, { x: number; z: number; members: LandAnimalAgent[]; night: boolean }>();
  private herdScanTimer = 0;
  private isNight = false;

  // Reusable zero-GC math helpers
  private readonly _dummy = new THREE.Object3D();
  private readonly _wingDummy = new THREE.Object3D();
  private readonly _legDummy = new THREE.Object3D();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _tmpColor = new THREE.Color();

  private stats: WildlifeStats = {
    activeTotal: 0,
    sharks: 0,
    dolphins: 0,
    whales: 0,
    fish: 0,
    deer: 0,
    camels: 0,
    giraffes: 0,
    bears: 0,
    birds: 0,
  };

  constructor(textures?: ProceduralTextureBundle) {
    this.group = new THREE.Group();
    this.group.name = 'TerraWildlifeManagementSystem';
    this.totalCount =
      this.BIRD_COUNT +
      this.SHARK_COUNT +
      this.ORCA_COUNT +
      this.DOLPHIN_COUNT +
      this.WHALE_COUNT +
      this.MANTA_COUNT +
      this.TURTLE_COUNT +
      this.FISH_COUNT +
      this.LAND_COUNT;

    this.group.add(this.shadows.mesh);
    const hideMap = textures?.animalHide ?? null;

    // 1. Sky Birds (148 biome-adapted birds)
    this.birdGeos = buildBirdGeometries();
    this.birdMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: hideMap,
      roughness: 0.72,
      metalness: 0.05,
    });
    this.birdBodies = new THREE.InstancedMesh(this.birdGeos.body, this.birdMat, this.BIRD_COUNT);
    this.birdWingsL = new THREE.InstancedMesh(this.birdGeos.leftWing, this.birdMat, this.BIRD_COUNT);
    this.birdWingsR = new THREE.InstancedMesh(this.birdGeos.rightWing, this.birdMat, this.BIRD_COUNT);

    const eyeParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const eye = new THREE.SphereGeometry(0.046, 8, 6);
      eye.scale(1.0, 0.9, 0.7);
      eye.translate(side * 0.135, 0.125, 0.725);
      eyeParts.push(eye);
    }
    this.birdEyeGeo = safeMergeGeometries(eyeParts);
    eyeParts.forEach((part) => part.dispose());
    this.birdEyeMat = new THREE.MeshBasicMaterial({ color: '#171717' });
    this.birdEyes = new THREE.InstancedMesh(this.birdEyeGeo, this.birdEyeMat, this.BIRD_COUNT);
    this.birdEyes.frustumCulled = false;

    [this.birdBodies, this.birdWingsL, this.birdWingsR, this.birdEyes].forEach((im) => {
      im.frustumCulled = false;
      this.group.add(im);
    });

    for (let i = 0; i < this.BIRD_COUNT; i++) {
      const a = (i / this.BIRD_COUNT) * Math.PI * 2;
      const flockCluster = Math.floor(i / 10);
      this.birds.push({
        homeX: 0,
        homeZ: 0,
        biome: 'forest',
        altitude: 38 + (i % 9) * 22 + ((i * 19) % 42),
        orbitRadius: 42 + (i % 10) * 14 + flockCluster * 12,
        angle: a,
        angularSpeed: (0.13 + ((i * 7) % 13) * 0.012) * (i % 2 === 0 ? 1 : -1),
        flapPhase: (i * 1.13) % (Math.PI * 2),
        flapFreq: 4.4 + ((i * 11) % 10) * 0.3,
        scale: 0.85 + ((i * 5) % 10) * 0.12,
        bank: 0.16 + ((i * 3) % 7) * 0.025,
        active: false,
      });
      this._tmpColor.set('#e2e8f0');
      this.birdBodies.setColorAt(i, this._tmpColor);
      this.birdWingsL.setColorAt(i, this._tmpColor);
      this.birdWingsR.setColorAt(i, this._tmpColor);
    }

    // 2. Marine Wildlife: Sharks, Orcas, Dolphins, Great Whales, Manta Rays, Sea Turtles, 308 Fish
    this.sharkGeo = buildSharkGeometry();
    this.orcaGeo = buildOrcaGeometry();
    this.dolphinGeo = buildDolphinGeometry();
    this.whaleGeo = buildWhaleGeometry();
    this.mantaGeo = buildMantaGeometry();
    this.turtleGeo = buildTurtleGeometry();
    this.fishGeo = buildFishGeometry();
    this.spoutGeo = new THREE.ConeGeometry(0.85, 6.2, 6);
    this.spoutGeo.translate(0, 3.1, 0);

    this.sharkMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: hideMap, roughness: 0.32, metalness: 0.2 });
    this.orcaMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.24, metalness: 0.18 });
    this.dolphinMat = new THREE.MeshStandardMaterial({ color: '#64748b', map: hideMap, roughness: 0.24, metalness: 0.26 });
    this.whaleMat = new THREE.MeshStandardMaterial({ color: '#334155', map: hideMap, roughness: 0.34, metalness: 0.18 });
    this.mantaMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.28, metalness: 0.22 });
    this.turtleMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, map: hideMap, roughness: 0.56, metalness: 0.08 });
    this.fishMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.22, metalness: 0.62 });
    this.spoutMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    this.sharkInst = new THREE.InstancedMesh(this.sharkGeo, this.sharkMat, this.SHARK_COUNT);
    this.orcaInst = new THREE.InstancedMesh(this.orcaGeo, this.orcaMat, this.ORCA_COUNT);
    this.dolphinInst = new THREE.InstancedMesh(this.dolphinGeo, this.dolphinMat, this.DOLPHIN_COUNT);
    this.whaleInst = new THREE.InstancedMesh(this.whaleGeo, this.whaleMat, this.WHALE_COUNT);
    this.mantaInst = new THREE.InstancedMesh(this.mantaGeo, this.mantaMat, this.MANTA_COUNT);
    this.turtleInst = new THREE.InstancedMesh(this.turtleGeo, this.turtleMat, this.TURTLE_COUNT);
    this.spoutInst = new THREE.InstancedMesh(this.spoutGeo, this.spoutMat, this.WHALE_COUNT);
    this.fishInst = new THREE.InstancedMesh(this.fishGeo, this.fishMat, this.FISH_COUNT);

    [
      this.sharkInst,
      this.orcaInst,
      this.dolphinInst,
      this.whaleInst,
      this.mantaInst,
      this.turtleInst,
      this.spoutInst,
      this.fishInst,
    ].forEach((im) => {
      im.frustumCulled = false;
      this.group.add(im);
    });

    const sharkPalette = ['#475569', '#3b4b5c', '#526273', '#334155'];
    for (let i = 0; i < this.SHARK_COUNT; i++) {
      this.sharks.push({
        species: 'shark',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i * 1.37) % (Math.PI * 2),
        targetHeading: (i * 1.37) % (Math.PI * 2),
        speed: 5.8 + (i % 5) * 0.95,
        phase: i * 0.91,
        cycleFreq: 0.35 + (i % 4) * 0.08,
        scale: 1.05 + (i % 4) * 0.24,
        cruiseDepth: 0.65 + (i % 3) * 0.42,
        active: false,
      });
      this._tmpColor.set(sharkPalette[i % sharkPalette.length]);
      this.sharkInst.setColorAt(i, this._tmpColor);
      this.sharkInst.setMatrixAt(i, this._zeroMat);
    }
    if (this.sharkInst.instanceColor) this.sharkInst.instanceColor.needsUpdate = true;

    for (let i = 0; i < this.ORCA_COUNT; i++) {
      this.orcas.push({
        species: 'orca',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i * 1.19) % (Math.PI * 2),
        targetHeading: (i * 1.19) % (Math.PI * 2),
        speed: 6.4 + (i % 4) * 0.8,
        phase: i * 1.07,
        cycleFreq: 0.48 + (i % 4) * 0.07,
        scale: 1.25 + (i % 3) * 0.25,
        cruiseDepth: 0.72,
        active: false,
      });
      this.orcaInst.setMatrixAt(i, this._zeroMat);
    }

    for (let i = 0; i < this.DOLPHIN_COUNT; i++) {
      this.dolphins.push({
        species: 'dolphin',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i * 1.71) % (Math.PI * 2),
        targetHeading: (i * 1.71) % (Math.PI * 2),
        speed: 7.4 + (i % 5) * 0.75,
        phase: (i % 5) * 0.55 + i * 0.37,
        cycleFreq: 0.85 + (i % 4) * 0.09,
        scale: 0.95 + (i % 4) * 0.11,
        cruiseDepth: 0.8,
        active: false,
      });
      this.dolphinInst.setMatrixAt(i, this._zeroMat);
    }

    for (let i = 0; i < this.WHALE_COUNT; i++) {
      this.whales.push({
        species: 'whale',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i / this.WHALE_COUNT) * Math.PI * 2,
        targetHeading: (i / this.WHALE_COUNT) * Math.PI * 2,
        speed: 4.4 + (i % 3) * 0.75,
        phase: i * 1.4,
        cycleFreq: 0.22 + (i % 3) * 0.04,
        scale: 1.0 + (i % 3) * 0.2,
        cruiseDepth: 1.6,
        active: false,
      });
      this.whaleInst.setMatrixAt(i, this._zeroMat);
      this.spoutInst.setMatrixAt(i, this._zeroMat);
    }

    for (let i = 0; i < this.MANTA_COUNT; i++) {
      this.mantas.push({
        species: 'manta',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i * 2.09) % (Math.PI * 2),
        targetHeading: (i * 2.09) % (Math.PI * 2),
        speed: 4.8 + (i % 4) * 0.65,
        phase: i * 0.83,
        cycleFreq: 1.45 + (i % 3) * 0.22,
        scale: 1.15 + (i % 4) * 0.22,
        cruiseDepth: 0.9 + (i % 3) * 0.35,
        active: false,
      });
      this.mantaInst.setMatrixAt(i, this._zeroMat);
    }

    for (let i = 0; i < this.TURTLE_COUNT; i++) {
      this.turtles.push({
        species: 'turtle',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i * 1.53) % (Math.PI * 2),
        targetHeading: (i * 1.53) % (Math.PI * 2),
        speed: 2.6 + (i % 4) * 0.4,
        phase: i * 0.94,
        cycleFreq: 0.6 + (i % 3) * 0.12,
        scale: 0.85 + (i % 4) * 0.18,
        cruiseDepth: 0.45 + (i % 3) * 0.28,
        active: false,
      });
      this.turtleInst.setMatrixAt(i, this._zeroMat);
    }

    for (let s = 0; s < this.FISH_SCHOOL_COUNT; s++) {
      this.fishSchools.push({
        homeX: 0,
        homeZ: 0,
        x: 0,
        z: 0,
        heading: s * 1.05,
        speed: 3.4 + (s % 3) * 0.6,
        active: false,
      });
    }

    const fishColors = ['#38bdf8', '#f59e0b', '#fb7185', '#34d399', '#e2e8f0', '#facc15', '#a78bfa'];
    for (let i = 0; i < this.FISH_COUNT; i++) {
      const sIdx = Math.floor(i / this.FISH_PER_SCHOOL);
      const ang = (i % this.FISH_PER_SCHOOL) * 2.39996;
      const rad = 1.8 + ((i % this.FISH_PER_SCHOOL) / this.FISH_PER_SCHOOL) * 9.5;
      this.fishList.push({
        schoolIdx: sIdx,
        ox: Math.cos(ang) * rad,
        oz: Math.sin(ang) * rad,
        depth: 0.45 + (i % 6) * 0.22,
        phase: i * 0.73,
        scale: 0.72 + (i % 4) * 0.18,
      });
      this._tmpColor.set(fishColors[i % fishColors.length]);
      this.fishInst.setColorAt(i, this._tmpColor);
      this.fishInst.setMatrixAt(i, this._zeroMat);
    }
    if (this.fishInst.instanceColor) this.fishInst.instanceColor.needsUpdate = true;

    // 3. Multi-Biome Terrestrial Wildlife (220 simultaneous animals across 14 sculpted textured species!)
    this.landMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: hideMap,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.03,
    });
    this.legMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: hideMap,
      roughness: 0.86,
      metalness: 0.02,
    });
    this.legGeo = buildSculptedLegGeometry();

    this.landGeos = {} as Record<LandSpecies, THREE.BufferGeometry>;
    this.landMeshes = {} as Record<LandSpecies, THREE.InstancedMesh>;
    this.speciesActiveWriteIdx = {} as Record<LandSpecies, number>;

    const maxPerSpecies = 130; // Compact GPU buffer per species, packed dynamically via mesh.count!
    for (const sp of ALL_LAND_SPECIES) {
      const geo = buildLandSpeciesBodyGeometry(sp);
      const im = new THREE.InstancedMesh(geo, this.landMat, maxPerSpecies);
      im.frustumCulled = false;
      im.count = 0;
      this._tmpColor.set('#ffffff');
      for (let k = 0; k < maxPerSpecies; k++) {
        im.setColorAt(k, this._tmpColor);
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.group.add(im);
      this.landGeos[sp] = geo;
      this.landMeshes[sp] = im;
      this.speciesActiveWriteIdx[sp] = 0;
    }

    this.legInst = new THREE.InstancedMesh(this.legGeo, this.legMat, this.LAND_COUNT * 4);
    this.legInst.frustumCulled = false;
    this.legInst.count = 0;
    this.group.add(this.legInst);

    for (let i = 0; i < this.LAND_COUNT; i++) {
      this.landAnimals.push({
        species: 'deer',
        biome: 'forest',
        x: 0,
        z: 0,
        homeX: 0,
        homeZ: 0,
        heading: (i * 1.91) % (Math.PI * 2),
        targetHeading: (i * 1.91) % (Math.PI * 2),
        speed: 1.8 + (i % 6) * 0.45,
        walkPhase: i * 0.83,
        grazeTimer: 1.2 + (i % 7) * 0.65,
        fleeTimer: 0,
        restTimer: 18 + (i % 13) * 3.2,
        restDuration: 0,
        drinkTimer: 28 + (i % 17) * 2.7,
        drinkDuration: 0,
        huntTimer: 0,
        scale: 0.84 + (i % 6) * 0.065,
        coatTint: new THREE.Color('#9c6b43'),
        legTint: new THREE.Color('#704c2f'),
        active: false,
        herd: [],
      });
    }
    for (let l = 0; l < this.LAND_COUNT * 4; l++) {
      this._tmpColor.set('#704c2f');
      this.legInst.setColorAt(l, this._tmpColor);
    }
    if (this.legInst.instanceColor) this.legInst.instanceColor.needsUpdate = true;
    [this.birdBodies, this.birdWingsL, this.birdWingsR].forEach((mesh) => {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }

  public getStats(): WildlifeStats {
    return { ...this.stats };
  }

  private isPointInsideHabitat(
    species: WildlifeSpeciesId,
    x: number,
    z: number,
    ctx: WildlifeUpdateContext,
    checkSlope = true
  ): boolean {
    const rule = WILDLIFE_HABITAT_RULES[species];
    const biomeHere = ctx.sampleBiomeAt(x, z);

    if (!rule.allowedBiomes.includes(biomeHere)) {
      return false;
    }

    if (rule.urbanExclusionRadius > 0) {
      const nearestHub = ctx.getNearestHubAt(x, z);
      const hubId = nearestHub.dest.id;
      const plazaRadius = WILDERNESS_PLAZA_RADIUS[hubId];
      if (plazaRadius === undefined) {
        if (nearestHub.distance < rule.urbanExclusionRadius) {
          return false;
        }
      } else if (plazaRadius > 0 && nearestHub.distance < plazaRadius) {
        return false;
      }
    }

    if (rule.domain === 'marine') {
      if (!ctx.hasWater) return false;
      const depth = ctx.waterLevel - ctx.getGroundHeightAt(x, z);
      return depth >= (rule.minWaterDepth ?? 1.0);
    }

    if (rule.domain === 'land') {
      if (biomeHere !== 'suburbs') {
      const buf = 52;
      for (const [ox, oz] of [
        [buf, 0],
        [-buf, 0],
        [0, buf],
        [0, -buf],
      ] as const) {
        const nb = ctx.sampleBiomeAt(x + ox, z + oz);
        if (nb === 'suburbs' || nb === 'megacity') return false;
      }
      }

      const h = ctx.getGroundHeightAt(x, z);
      if (ctx.hasWater && h <= ctx.waterLevel + 1.15) return false;
      if (h < (rule.minGroundElevation ?? 0.45)) return false;

      if (checkSlope) {
        const hx1 = ctx.getGroundHeightAt(x + 3.5, z);
        const hx2 = ctx.getGroundHeightAt(x - 3.5, z);
        const hz1 = ctx.getGroundHeightAt(x, z + 3.5);
        const hz2 = ctx.getGroundHeightAt(x, z - 3.5);
        const slope = Math.hypot((hx1 - hx2) / 7.0, (hz1 - hz2) / 7.0);
        if (slope > (rule.maxGroundSlope ?? 0.35)) return false;
      }
      return true;
    }

    return true;
  }

  /**
   * Herds belong to places, not to the player. Each world cell always rolls the same herd, so
   * animals are met where they live instead of being dealt out in rings around the camera.
   */
  private streamHerds(ctx: WildlifeUpdateContext): void {
    const px = ctx.playerPos.x;
    const pz = ctx.playerPos.z;
    for (const [key, herd] of this.herds) {
      const herdDistance = Math.hypot(herd.x - px, herd.z - pz);
      // When day turns to night the herds out of sight are dealt again for the new hours.
      if (herdDistance < (herd.night === this.isNight ? HERD_RANGE + 110 : 130)) continue;
      for (const member of herd.members) {
        member.active = false;
        member.herd = [];
      }
      this.herds.delete(key);
    }

    const free = this.landAnimals.filter((animal) => animal.herd.length === 0);
    const reach = Math.ceil(HERD_RANGE / HERD_CELL);
    const cx = Math.floor(px / HERD_CELL);
    const cz = Math.floor(pz / HERD_CELL);
    const cells: Array<[number, number, number]> = [];
    for (let ox = -reach; ox <= reach; ox++) for (let oz = -reach; oz <= reach; oz++) {
      const distance = Math.hypot((cx + ox + 0.5) * HERD_CELL - px, (cz + oz + 0.5) * HERD_CELL - pz);
      if (distance < HERD_RANGE && !this.herds.has(`${cx + ox},${cz + oz}`)) cells.push([distance, cx + ox, cz + oz]);
    }
    cells.sort((a, b) => a[0] - b[0]);

    for (const [, ix, iz] of cells.slice(0, 6)) {
      if (!free.length) return;
      const random = cellRandom(ix, iz);
      const homeX = (ix + 0.12 + random() * 0.76) * HERD_CELL;
      const homeZ = (iz + 0.12 + random() * 0.76) * HERD_CELL;
      const herd = { x: homeX, z: homeZ, members: [] as LandAnimalAgent[], night: this.isNight };
      this.herds.set(`${ix},${iz}`, herd);
      if (random() > 0.72) continue;
      const biome = ctx.sampleBiomeAt(homeX, homeZ);
      const roll = random();
      const besideWater = () => {
        for (const reach of [30, 70, 120]) {
          for (let k = 0; k < 6; k++) {
            const angle = (k / 6) * Math.PI * 2 + reach;
            if (ctx.getGroundHeightAt(homeX + Math.cos(angle) * reach, homeZ + Math.sin(angle) * reach) < ctx.waterLevel - 0.2) return true;
          }
        }
        return false;
      };
      const continent = continentOf(ctx.getNearestHubAt(homeX, homeZ).dest);
      const species = resolveCommunitySpecies(biome, continent, roll, this.isNight, besideWater) as LandSpecies | null;
      if (!species) continue;
      const [fewest, most] = HERD_SIZE[species] ?? [1, 2];
      const size = Math.min(free.length, fewest + Math.floor(random() * (most - fewest + 1)));
      const spread = 5 + Math.sqrt(size) * 4.5;
      const facing = random() * Math.PI * 2;
      for (let n = 0; n < size; n++) {
        const x = homeX + gaussian(random) * spread;
        const z = homeZ + gaussian(random) * spread * 0.8;
        if (!this.isPointInsideHabitat(species, x, z, ctx, true)) continue;
        const a = free.pop()!;
        a.species = species;
        a.biome = biome;
        a.x = x;
        a.z = z;
        a.homeX = homeX;
        a.homeZ = homeZ;
        a.heading = facing + gaussian(random) * 0.9;
        a.targetHeading = a.heading;
        a.speed = 1.5 + random() * 1.6;
        a.scale = (random() < 0.18 ? 0.58 : 0.88) + random() * 0.24;
        a.walkPhase = random() * 6.28;
        a.grazeTimer = random() * 6;
        a.fleeTimer = 0;
        a.restTimer = 8 + random() * 45;
        a.restDuration = random() < 0.2 ? random() * 12 : 0;
        a.drinkTimer = 20 + random() * 50;
        a.drinkDuration = 0;
        a.huntTimer = 0;
        a.active = true;
        a.herd = herd.members;
        a.coatTint.set(resolveCoatColor(species, biome, Math.floor(random() * 97))).multiplyScalar(0.86 + random() * 0.26);
        a.legTint.copy(a.coatTint).multiplyScalar(species === 'zebra' ? 0.55 : 0.76);
        herd.members.push(a);
      }
    }
  }

  private steerMarineAgent(
    agent: MarineAgent,
    pool: MarineAgent[],
    ctx: WildlifeUpdateContext,
    maxDistFromPlayer: number,
    spawnMinR: number,
    spawnMaxR: number
  ): boolean {
    const rule = WILDLIFE_HABITAT_RULES[agent.species];
    const px = ctx.playerPos.x;
    const pz = ctx.playerPos.z;

    const playerDx = agent.x - px;
    const playerDz = agent.z - pz;
    if (!agent.active || playerDx * playerDx + playerDz * playerDz > maxDistFromPlayer * maxDistFromPlayer) {
      agent.active = false;
      const podSize = POD_SIZE[agent.species] ?? 1;
      const index = pool.indexOf(agent);
      const lead = pool[index - (index % podSize)];
      const follow = lead !== agent && lead.active && Math.hypot(lead.x - px, lead.z - pz) < maxDistFromPlayer * 0.9;
      for (let attempt = 0; attempt < 3; attempt++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.sqrt(spawnMinR * spawnMinR + Math.random() * (spawnMaxR * spawnMaxR - spawnMinR * spawnMinR));
        const podSpread = 7 * agent.scale;
        const sx = follow ? lead.x + gaussian(Math.random) * podSpread : px + Math.cos(ang) * dist;
        const sz = follow ? lead.z + gaussian(Math.random) * podSpread : pz + Math.sin(ang) * dist;
        if (this.isPointInsideHabitat(agent.species, sx, sz, ctx, false)) {
          agent.x = sx;
          agent.z = sz;
          agent.homeX = follow ? lead.homeX : sx;
          agent.homeZ = follow ? lead.homeZ : sz;
          agent.heading = follow ? lead.heading + gaussian(Math.random) * 0.2 : Math.random() * Math.PI * 2;
          agent.targetHeading = agent.heading;
          agent.active = true;
          break;
        }
      }
    }

    if (!agent.active) return false;

    agent.targetHeading += Math.sin(ctx.elapsed * 0.35 + agent.phase) * 0.24 * ctx.dt;
    const podStep = POD_SIZE[agent.species] ?? 1;
    if (podStep > 1) {
      const index = pool.indexOf(agent);
      const lead = pool[index - (index % podStep)];
      if (lead !== agent && lead.active) {
        const gapX = lead.x - agent.x;
        const gapZ = lead.z - agent.z;
        const gap = Math.hypot(gapX, gapZ);
        const wanted = gap > 26 ? Math.atan2(gapX, gapZ) : lead.heading;
        if (gap < 160) agent.targetHeading += wrapAngleDiff(wanted, agent.targetHeading) * Math.min(1, ctx.dt * 1.4);
      }
    }

    const lookDist = rule.lookAheadDistance;
    const probeX = agent.x + Math.sin(agent.heading) * lookDist;
    const probeZ = agent.z + Math.cos(agent.heading) * lookDist;
    const homeDx = agent.x - agent.homeX;
    const homeDz = agent.z - agent.homeZ;
    const distFromHomeSq = homeDx * homeDx + homeDz * homeDz;

    if (
      distFromHomeSq > rule.territoryRadius * rule.territoryRadius ||
      !this.isPointInsideHabitat(agent.species, probeX, probeZ, ctx, false)
    ) {
      const homeAngle = Math.atan2(agent.homeX - agent.x, agent.homeZ - agent.z);
      agent.targetHeading = homeAngle + Math.sin(agent.phase + ctx.elapsed * 0.5) * 0.35;
    }

    const turnDelta = wrapAngleDiff(agent.targetHeading, agent.heading);
    agent.heading += turnDelta * Math.min(1, ctx.dt * 2.6);

    const nx = agent.x + Math.sin(agent.heading) * agent.speed * ctx.dt;
    const nz = agent.z + Math.cos(agent.heading) * agent.speed * ctx.dt;

    if (this.isPointInsideHabitat(agent.species, nx, nz, ctx, false)) {
      agent.x = nx;
      agent.z = nz;
    } else {
      agent.heading = Math.atan2(agent.homeX - agent.x, agent.homeZ - agent.z);
      agent.targetHeading = agent.heading;
      if (!this.isPointInsideHabitat(agent.species, agent.x, agent.z, ctx, false)) {
        agent.active = false;
        return false;
      }
    }

    return true;
  }

  public update(ctx: WildlifeUpdateContext): void {
    this.group.visible = ctx.visible;
    if (!ctx.visible) {
      this.activeCount = 0;
      this.stats.activeTotal = 0;
      return;
    }

    // Wildlife is ambient simulation, not a first-person interaction system.
    // Cap its update cadence at 30Hz on high-refresh VR displays and carry the
    // elapsed time forward so animation speed remains stable across frame rates.
    this.simulationAccumulator = Math.min(0.1, this.simulationAccumulator + Math.max(0, Math.min(ctx.dt, 0.05)));
    if (this.simulationAccumulator < 1 / 30) return;
    const simulationDt = this.simulationAccumulator;
    this.simulationAccumulator = 0;

    const { elapsed, playerPos, waterLevel, hasWater } = ctx;
    const dt = simulationDt;
    const step: WildlifeUpdateContext = { ...ctx, dt };
    const px = playerPos.x;
    const pz = playerPos.z;

    let birdActive = 0;
    let sharkActive = 0;
    let orcaActive = 0;
    let dolphinActive = 0;
    let whaleActive = 0;
    let mantaActive = 0;
    let turtleActive = 0;
    let fishActive = 0;
    let deerCount = 0;
    let camelCount = 0;
    let giraffeCount = 0;
    let bearCount = 0;
    let otherLandCount = 0;

    // ==================== 1. BIOME-ADAPTED SKY BIRDS (148) ====================
    let birdColorsDirty = false;
    for (let i = 0; i < this.BIRD_COUNT; i++) {
      const b = this.birds[i];
      const birdDx = b.homeX - px;
      const birdDz = b.homeZ - pz;
      if (!b.active || birdDx * birdDx + birdDz * birdDz > 960 * 960) {
        // Flocks of eight share a centre and circle it as a ragged bunch.
        const lead = this.birds[i - (i % 8)];
        if (lead === b || !lead.active || Math.hypot(lead.homeX - px, lead.homeZ - pz) > 960) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 90 + Math.sqrt(Math.random()) * 620;
          b.homeX = px + Math.cos(ang) * dist;
          b.homeZ = pz + Math.sin(ang) * dist;
          b.altitude = 34 + Math.random() * Math.random() * 190;
          b.orbitRadius = 45 + Math.random() * 130;
          b.angle = ang * 3;
          b.angularSpeed = ((7 + Math.random() * 4) / b.orbitRadius) * (Math.random() < 0.5 ? -1 : 1);
        } else {
          b.homeX = lead.homeX + gaussian(Math.random) * 5;
          b.homeZ = lead.homeZ + gaussian(Math.random) * 5;
          b.altitude = lead.altitude + gaussian(Math.random) * 3.5;
          b.orbitRadius = Math.max(20, lead.orbitRadius + gaussian(Math.random) * 7);
          b.angle = lead.angle + (gaussian(Math.random) * 12) / lead.orbitRadius;
          b.angularSpeed = lead.angularSpeed;
        }
        b.biome = ctx.sampleBiomeAt(b.homeX, b.homeZ);
        b.active = true;
        this._tmpColor.set(resolveBirdColor(b.biome, i));
        this.birdBodies.setColorAt(i, this._tmpColor);
        this.birdWingsL.setColorAt(i, this._tmpColor);
        this.birdWingsR.setColorAt(i, this._tmpColor);
        birdColorsDirty = true;
      }

      // Birds roost after dark; one flock in eight is out hunting.
      if (b.hijacked || (ctx.nightFactor > 0.6 && Math.floor(i / 8) % 8 !== 0)) {
        this._dummy.scale.setScalar(0.0001);
        this._dummy.position.set(0, -500, 0);
        this._dummy.updateMatrix();
        this.birdBodies.setMatrixAt(i, this._dummy.matrix);
        this.birdWingsL.setMatrixAt(i, this._dummy.matrix);
        this.birdWingsR.setMatrixAt(i, this._dummy.matrix);
        this.birdEyes.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      b.angle += b.angularSpeed * dt;
      const bx = b.homeX + Math.cos(b.angle) * b.orbitRadius;
      const bz = b.homeZ + Math.sin(b.angle) * b.orbitRadius;
      const groundHere = ctx.getGroundHeightAt(bx, bz);
      const by = Math.max(groundHere + 24, waterLevel + 22, b.altitude + Math.sin(elapsed * 0.35 + b.homeX * 0.01) * 7 + Math.sin(elapsed * 0.65 + b.flapPhase) * 1.4);
      b.worldX = bx;
      b.worldY = by;
      b.worldZ = bz;
      const heading = b.angle + (b.angularSpeed > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);

      const glideCycle = Math.sin(elapsed * 0.55 + i * 0.9);
      const flapAngle =
        glideCycle > 0.15
          ? Math.sin(elapsed * b.flapFreq + b.flapPhase) * 0.68
          : 0.12 + Math.sin(elapsed * 1.2 + b.flapPhase) * 0.08;

      const isRaptor = b.biome === 'canyon' || b.biome === 'mountains';
      const isSeabird = b.biome === 'ocean';
      const s = b.scale * (isRaptor ? 1.48 : isSeabird ? 1.12 : 0.96);

      this._dummy.position.set(bx, by, bz);
      this._dummy.rotation.set(0, -heading + Math.PI * 0.5, b.bank * Math.sign(b.angularSpeed));
      this._dummy.scale.setScalar(s);
      this._dummy.updateMatrix();
      this.birdBodies.setMatrixAt(i, this._dummy.matrix);
      this.birdEyes.setMatrixAt(i, this._dummy.matrix);

      this._wingDummy.position.set(bx, by, bz);
      this._wingDummy.rotation.set(0, -heading + Math.PI * 0.5, b.bank * Math.sign(b.angularSpeed) + flapAngle);
      this._wingDummy.scale.setScalar(s);
      this._wingDummy.updateMatrix();
      this.birdWingsL.setMatrixAt(i, this._wingDummy.matrix);

      this._wingDummy.rotation.set(0, -heading + Math.PI * 0.5, b.bank * Math.sign(b.angularSpeed) - flapAngle);
      this._wingDummy.updateMatrix();
      this.birdWingsR.setMatrixAt(i, this._wingDummy.matrix);
      birdActive++;
    }
    this.birdBodies.instanceMatrix.needsUpdate = true;
    this.birdEyes.instanceMatrix.needsUpdate = true;
    this.birdWingsL.instanceMatrix.needsUpdate = true;
    this.birdWingsR.instanceMatrix.needsUpdate = true;
    if (birdColorsDirty) {
      if (this.birdBodies.instanceColor) this.birdBodies.instanceColor.needsUpdate = true;
      if (this.birdWingsL.instanceColor) this.birdWingsL.instanceColor.needsUpdate = true;
      if (this.birdWingsR.instanceColor) this.birdWingsR.instanceColor.needsUpdate = true;
    }

    // ==================== 2. OCEAN SHARKS, ORCAS, DOLPHINS, WHALES, MANTAS, TURTLES & 308 FISH ====================
    const showMarine = hasWater && playerPos.y < 860;
    this.sharkInst.visible = showMarine;
    this.orcaInst.visible = showMarine;
    this.dolphinInst.visible = showMarine;
    this.whaleInst.visible = showMarine;
    this.mantaInst.visible = showMarine;
    this.turtleInst.visible = showMarine;
    this.spoutInst.visible = showMarine;
    this.fishInst.visible = showMarine && playerPos.y < 380;

    if (showMarine) {
      for (let i = 0; i < this.SHARK_COUNT; i++) {
        const s = this.sharks[i];
        if (!this.steerMarineAgent(s, this.sharks, step, 860, 80, 600)) {
          this.sharkInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        const surfWave = Math.sin(elapsed * s.cycleFreq + s.phase);
        const depthOffset = surfWave > 0.35 ? -0.34 - (1 - surfWave) * 0.4 : -s.cruiseDepth - (0.35 - surfWave) * 0.45;
        const tailSwish = Math.sin(elapsed * 4.4 + s.phase) * 0.13;
        const turnRoll = THREE.MathUtils.clamp(wrapAngleDiff(s.targetHeading, s.heading) * 0.45, -0.32, 0.32);

        this._dummy.position.set(s.x, waterLevel + depthOffset, s.z);
        this._dummy.rotation.set(0.03 * Math.cos(elapsed * s.cycleFreq + s.phase), s.heading + tailSwish, turnRoll, 'YXZ');
        this._dummy.scale.setScalar(s.scale);
        this._dummy.updateMatrix();
        this.sharkInst.setMatrixAt(i, this._dummy.matrix);
        sharkActive++;
      }
      this.sharkInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.ORCA_COUNT; i++) {
        const o = this.orcas[i];
        if (!this.steerMarineAgent(o, this.orcas, step, 920, 110, 660)) {
          this.orcaInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        const wave = Math.sin(elapsed * o.cycleFreq + o.phase);
        const yOff = wave > 0.25 ? (wave - 0.25) * 2.1 : -o.cruiseDepth + wave * 0.65;
        const pitch = -Math.cos(elapsed * o.cycleFreq + o.phase) * 0.28;
        this._dummy.position.set(o.x, waterLevel + yOff, o.z);
        this._dummy.rotation.set(pitch, o.heading, 0, 'YXZ');
        this._dummy.scale.setScalar(o.scale);
        this._dummy.updateMatrix();
        this.orcaInst.setMatrixAt(i, this._dummy.matrix);
        orcaActive++;
      }
      this.orcaInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.DOLPHIN_COUNT; i++) {
        const d = this.dolphins[i];
        if (!this.steerMarineAgent(d, this.dolphins, step, 780, 70, 540)) {
          this.dolphinInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        const arcWave = Math.sin(elapsed * d.cycleFreq + d.phase);
        const yOff = arcWave > 0.15 ? Math.pow((arcWave - 0.15) / 0.85, 1.1) * 4.1 : -0.85 + arcWave * 0.6;
        const pitch = -Math.cos(elapsed * d.cycleFreq + d.phase) * 0.52;

        this._dummy.position.set(d.x, waterLevel + yOff, d.z);
        this._dummy.rotation.set(pitch, d.heading, 0, 'YXZ');
        this._dummy.scale.setScalar(d.scale);
        this._dummy.updateMatrix();
        this.dolphinInst.setMatrixAt(i, this._dummy.matrix);
        dolphinActive++;
      }
      this.dolphinInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.WHALE_COUNT; i++) {
        const w = this.whales[i];
        if (!this.steerMarineAgent(w, this.whales, step, 1120, 180, 760)) {
          this.whaleInst.setMatrixAt(i, this._zeroMat);
          this.spoutInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        const surfCycle = Math.sin(elapsed * w.cycleFreq + w.phase);
        const wy = waterLevel - 1.4 + surfCycle * 2.8;
        const pitch = -Math.cos(elapsed * w.cycleFreq + w.phase) * 0.24;

        this._dummy.position.set(w.x, wy, w.z);
        this._dummy.rotation.set(pitch, w.heading, 0, 'YXZ');
        this._dummy.scale.setScalar(w.scale);
        this._dummy.updateMatrix();
        this.whaleInst.setMatrixAt(i, this._dummy.matrix);
        whaleActive++;

        if (surfCycle > 0.62) {
          const puff = (surfCycle - 0.62) / 0.38;
          this._dummy.position.set(
            w.x + Math.sin(w.heading) * 2.2 * w.scale,
            waterLevel + 0.5,
            w.z + Math.cos(w.heading) * 2.2 * w.scale
          );
          this._dummy.rotation.set(0, 0, 0);
          this._dummy.scale.set(0.6 + puff * 1.1, 0.4 + puff * 1.5, 0.6 + puff * 1.1);
          this._dummy.updateMatrix();
          this.spoutInst.setMatrixAt(i, this._dummy.matrix);
        } else {
          this.spoutInst.setMatrixAt(i, this._zeroMat);
        }
      }
      this.whaleInst.instanceMatrix.needsUpdate = true;
      this.spoutInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.MANTA_COUNT; i++) {
        const m = this.mantas[i];
        if (!this.steerMarineAgent(m, this.mantas, step, 800, 70, 560)) {
          this.mantaInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        const wingPulse = Math.sin(elapsed * m.cycleFreq + m.phase);
        this._dummy.position.set(m.x, waterLevel - m.cruiseDepth + wingPulse * 0.22, m.z);
        this._dummy.rotation.set(wingPulse * 0.08, m.heading, Math.cos(elapsed * m.cycleFreq + m.phase) * 0.14, 'YXZ');
        this._dummy.scale.set(m.scale, m.scale * (0.88 + wingPulse * 0.24), m.scale);
        this._dummy.updateMatrix();
        this.mantaInst.setMatrixAt(i, this._dummy.matrix);
        mantaActive++;
      }
      this.mantaInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.TURTLE_COUNT; i++) {
        const t = this.turtles[i];
        if (!this.steerMarineAgent(t, this.turtles, step, 680, 55, 480)) {
          this.turtleInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        const bob = Math.sin(elapsed * t.cycleFreq + t.phase) * 0.18;
        this._dummy.position.set(t.x, waterLevel - t.cruiseDepth + bob, t.z);
        this._dummy.rotation.set(bob * 0.3, t.heading, Math.sin(elapsed * 2.2 + t.phase) * 0.1, 'YXZ');
        this._dummy.scale.setScalar(t.scale);
        this._dummy.updateMatrix();
        this.turtleInst.setMatrixAt(i, this._dummy.matrix);
        turtleActive++;
      }
      this.turtleInst.instanceMatrix.needsUpdate = true;

      if (this.fishInst.visible) {
        const fishRule = WILDLIFE_HABITAT_RULES.fish;
        for (let s = 0; s < this.FISH_SCHOOL_COUNT; s++) {
          const sc = this.fishSchools[s];
          const schoolDx = sc.x - px;
          const schoolDz = sc.z - pz;
          if (!sc.active || schoolDx * schoolDx + schoolDz * schoolDz > 420 * 420) {
            sc.active = false;
            for (let attempt = 0; attempt < 5; attempt++) {
              const ang = Math.random() * Math.PI * 2;
              const dist = 36 + Math.sqrt(Math.random()) * 320;
              const sx = px + Math.cos(ang) * dist;
              const sz = pz + Math.sin(ang) * dist;
              if (this.isPointInsideHabitat('fish', sx, sz, ctx, false)) {
                sc.x = sx;
                sc.z = sz;
                sc.homeX = sx;
                sc.homeZ = sz;
                sc.heading = ang + 1.2;
                sc.active = true;
                break;
              }
            }
          }
          if (!sc.active) continue;
          const probeX = sc.x + Math.sin(sc.heading) * fishRule.lookAheadDistance;
          const probeZ = sc.z + Math.cos(sc.heading) * fishRule.lookAheadDistance;
          const homeDx = sc.x - sc.homeX;
          const homeDz = sc.z - sc.homeZ;
          if (
            homeDx * homeDx + homeDz * homeDz > fishRule.territoryRadius * fishRule.territoryRadius ||
            !this.isPointInsideHabitat('fish', probeX, probeZ, ctx, false)
          ) {
            sc.heading = Math.atan2(sc.homeX - sc.x, sc.homeZ - sc.z);
          } else {
            sc.heading += Math.sin(elapsed * 0.6 + s * 1.7) * 0.4 * dt;
          }
          const nx = sc.x + Math.sin(sc.heading) * sc.speed * dt;
          const nz = sc.z + Math.cos(sc.heading) * sc.speed * dt;
          if (this.isPointInsideHabitat('fish', nx, nz, ctx, false)) {
            sc.x = nx;
            sc.z = nz;
          }
        }

        for (let i = 0; i < this.FISH_COUNT; i++) {
          const f = this.fishList[i];
          const sc = this.fishSchools[f.schoolIdx];
          if (!sc.active) {
            this.fishInst.setMatrixAt(i, this._zeroMat);
            continue;
          }
          const fx = sc.x + f.ox + Math.sin(elapsed * 1.6 + f.phase) * 2.4;
          const fz = sc.z + f.oz + Math.cos(elapsed * 1.6 + f.phase) * 2.4;
          if (ctx.getGroundHeightAt(fx, fz) > waterLevel - 0.5) {
            this.fishInst.setMatrixAt(i, this._zeroMat);
            continue;
          }
          this._dummy.position.set(fx, waterLevel - f.depth, fz);
          this._dummy.rotation.set(0, sc.heading + Math.sin(elapsed * 9.5 + f.phase) * 0.16, 0);
          this._dummy.scale.setScalar(f.scale);
          this._dummy.updateMatrix();
          this.fishInst.setMatrixAt(i, this._dummy.matrix);
          fishActive++;
        }
        this.fishInst.instanceMatrix.needsUpdate = true;
      }
    }

    // ==================== 3. 220 MULTI-BIOME TERRESTRIAL ANIMALS (14 SCULPTED SPECIES!) ====================
    const showLand = playerPos.y < 680;
    for (const sp of ALL_LAND_SPECIES) {
      this.landMeshes[sp].visible = showLand;
      this.speciesActiveWriteIdx[sp] = 0;
    }
    this.legInst.visible = showLand;

    if (showLand) {
      let legIdx = 0;

      this.herdScanTimer -= dt;
      if (this.herdScanTimer <= 0) {
        this.herdScanTimer = 0.3;
        this.isNight = ctx.nightFactor > 0.6;
        this.streamHerds(ctx);
      }

      // A low-frequency local predator/prey pass creates believable threat responses
      // without an all-to-all scan on every headset frame.
      this.predatorScanTimer -= dt;
      if (this.predatorScanTimer <= 0) {
        this.predatorScanTimer = 0.85;
        const cellSize = 42;
        const preyBuckets = new Map<string, LandAnimalAgent[]>();
        const isPreySpecies = (species: LandSpecies) =>
          species === 'deer' || species === 'zebra' || species === 'rabbit' ||
          species === 'bison' || species === 'boar' || species === 'moose' ||
          species === 'bighorn-sheep' || species === 'cow' || species === 'horse';

        for (let q = 0; q < this.LAND_COUNT; q++) {
          const prey = this.landAnimals[q];
          if (!prey.active || !isPreySpecies(prey.species)) continue;
          const cellX = Math.floor(prey.x / cellSize);
          const cellZ = Math.floor(prey.z / cellSize);
          const key = `${cellX},${cellZ}`;
          const bucket = preyBuckets.get(key);
          if (bucket) bucket.push(prey);
          else preyBuckets.set(key, [prey]);
        }

        // Search only adjacent spatial cells and select the closest valid target.
        // This removes dependence on agent array order and scales with local density.
        for (let p = 0; p < this.LAND_COUNT; p++) {
          const predator = this.landAnimals[p];
          if (!predator.active || (
            predator.species !== 'wolf' && predator.species !== 'lion' &&
            predator.species !== 'tiger' && predator.species !== 'lynx' &&
            predator.species !== 'bear'
          )) continue;

          const cellX = Math.floor(predator.x / cellSize);
          const cellZ = Math.floor(predator.z / cellSize);
          let nearest: LandAnimalAgent | null = null;
          let nearestDistSq = 54 * 54;
          let nearestDx = 0;
          let nearestDz = 0;

          for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
              const bucket = preyBuckets.get(`${cellX + ox},${cellZ + oz}`);
              if (!bucket) continue;
              for (const prey of bucket) {
                const dx = prey.x - predator.x;
                const dz = prey.z - predator.z;
                const distSq = dx * dx + dz * dz;
                if (distSq < nearestDistSq) {
                  nearest = prey;
                  nearestDistSq = distSq;
                  nearestDx = dx;
                  nearestDz = dz;
                }
              }
            }
          }

          if (!nearest) continue;
          nearest.fleeTimer = Math.max(nearest.fleeTimer, 2.8);
          nearest.targetHeading = Math.atan2(-nearestDx, -nearestDz);
          predator.huntTimer = Math.max(predator.huntTimer, 2.1);
          predator.targetHeading = Math.atan2(nearestDx, nearestDz);
        }
      }

      this.shadows.begin();
      for (let i = 0; i < this.LAND_COUNT; i++) {
        const a = this.landAnimals[i];

        if (!a.active) continue;

        const rule = WILDLIFE_HABITAT_RULES[a.species];
        // Seasonal range drift for naturally migratory grazers. The waypoint remains
        // bounded by the existing habitat test, so migration never overrides biome limits.
        if (a.species === 'zebra' || a.species === 'moose' || a.species === 'bighorn-sheep') {
          const season = getSeasonalState(elapsed, a.z * 0.00008);
          const migrationAngle = season.season === 'spring' ? 0.35 : season.season === 'summer' ? 1.15 : season.season === 'autumn' ? 2.6 : 3.45;
          const migrationRadius = a.species === 'moose' ? 24 : 38;
          const waypointX = a.homeX + Math.cos(migrationAngle) * migrationRadius;
          const waypointZ = a.homeZ + Math.sin(migrationAngle) * migrationRadius;
          const migrationHeading = Math.atan2(waypointX - a.x, waypointZ - a.z);
          a.targetHeading += wrapAngleDiff(migrationHeading, a.targetHeading) * 0.035;
        }
        a.grazeTimer -= dt;
        if (a.grazeTimer <= 0) {
          a.grazeTimer = 2.4 + ((i * 1.7) % 5.4);
          a.targetHeading = a.heading + Math.sin(elapsed + i * 3.1) * 1.35;
        }

        // Low, close flybys startle nearby wildlife. Animals turn away and briefly
        // accelerate, while distant animals continue their normal habitat behaviour.
        const playerDx = a.x - px;
        const playerDz = a.z - pz;
        const playerDistSq = playerDx * playerDx + playerDz * playerDz;
        if (playerPos.y < 24 && playerDistSq < 18 * 18 && a.species !== 'crocodile') {
          a.fleeTimer = Math.max(a.fleeTimer, 1.65);
          a.targetHeading = Math.atan2(playerDx, playerDz);
        }
        a.fleeTimer = Math.max(0, a.fleeTimer - dt);
        const fleeing = a.fleeTimer > 0;
        a.huntTimer = Math.max(0, a.huntTimer - dt);
        const stalking = a.huntTimer > 0 && (a.species === 'wolf' || a.species === 'lion' || a.species === 'tiger' || a.species === 'lynx' || a.species === 'bear');
        a.restTimer -= dt;
        if (a.restTimer <= 0 && !fleeing && a.restDuration <= 0) {
          // Out of hours an animal mostly lies up and only shifts now and then.
          const sleepy = isSleepy(a.species, this.isNight);
          a.restDuration = (sleepy ? 45 : 2.8) + (i % 5) * (sleepy ? 12 : 1.15);
          a.restTimer = a.restDuration + (sleepy ? 6 + (i % 5) : 25 + (i % 9) * 3.4);
        }
        a.drinkTimer -= dt;
        if (a.drinkTimer <= 0 && !fleeing && a.drinkDuration <= 0) {
          const waterNearby =
            ctx.sampleBiomeAt(a.x + 22, a.z) === 'ocean' ||
            ctx.sampleBiomeAt(a.x - 22, a.z) === 'ocean' ||
            ctx.sampleBiomeAt(a.x, a.z + 22) === 'ocean' ||
            ctx.sampleBiomeAt(a.x, a.z - 22) === 'ocean' ||
            ctx.sampleBiomeAt(a.x + 18, a.z + 18) === 'wetlands' ||
            ctx.sampleBiomeAt(a.x - 18, a.z - 18) === 'mangrove' ||
            ctx.sampleBiomeAt(a.x + 18, a.z - 18) === 'fjord';
          if (waterNearby) a.drinkDuration = 2.2 + (i % 4) * 0.45;
          a.drinkTimer = 34 + (i % 11) * 3.1;
        }
        a.restDuration = Math.max(0, a.restDuration - dt);
        a.drinkDuration = Math.max(0, a.drinkDuration - dt);
        const resting = a.restDuration > 0 && !fleeing;
        const drinking = a.drinkDuration > 0 && !fleeing;
        const grazing = a.grazeTimer < 1.35 && !fleeing && !resting && !drinking;
        const stationary = (grazing || resting || drinking) && !stalking;

        // Herd members keep loosely together without scanning the whole population.
        const isHerdAnimal =
          a.species === 'deer' ||
          a.species === 'zebra' ||
          a.species === 'bison' ||
          a.species === 'elephant' ||
          a.species === 'giraffe';
        if (isHerdAnimal && !fleeing) {
          let herdX = 0;
          let herdZ = 0;
          let herdCount = 0;
          for (const peer of a.herd) {
            if (peer === a || !peer.active) continue;
            const hx = peer.x - a.x;
            const hz = peer.z - a.z;
            if (hx * hx + hz * hz > 44 * 44) continue;
            herdX += peer.x;
            herdZ += peer.z;
            herdCount++;
          }
          if (herdCount > 0) {
            const centerDx = herdX / herdCount - a.x;
            const centerDz = herdZ / herdCount - a.z;
            const cohesionHeading = Math.atan2(centerDx, centerDz);
            // Separation prevents herd agents from collapsing into one point while
            // cohesion and shared heading keep the group moving as a loose formation.
            let separationX = 0;
            let separationZ = 0;
            let alignmentX = 0;
            let alignmentZ = 0;
            let separationCount = 0;
            for (const peer of a.herd) {
              if (peer === a || !peer.active) continue;
              const dx = a.x - peer.x;
              const dz = a.z - peer.z;
              const dSq = dx * dx + dz * dz;
              if (dSq < 13 * 13 && dSq > 0.01) {
                const invDist = 1 / Math.sqrt(dSq);
                separationX += dx * invDist;
                separationZ += dz * invDist;
                separationCount++;
              }
              alignmentX += Math.sin(peer.heading);
              alignmentZ += Math.cos(peer.heading);
            }
            let herdXHeading = Math.sin(cohesionHeading) * 0.58 + alignmentX / herdCount * 0.42;
            let herdZHeading = Math.cos(cohesionHeading) * 0.58 + alignmentZ / herdCount * 0.42;
            if (separationCount > 0) {
              herdXHeading += separationX / separationCount * 1.15;
              herdZHeading += separationZ / separationCount * 1.15;
            }
            const flockHeading = Math.atan2(herdXHeading, herdZHeading);
            a.targetHeading += wrapAngleDiff(flockHeading, a.targetHeading) * 0.22;
          }
        }

        if (!stationary) {
          const homeDx = a.x - a.homeX;
          const homeDz = a.z - a.homeZ;
          const distFromHomeSq = homeDx * homeDx + homeDz * homeDz;
          const lookX = a.x + Math.sin(a.heading) * rule.lookAheadDistance;
          const lookZ = a.z + Math.cos(a.heading) * rule.lookAheadDistance;

          if (
            (!fleeing && distFromHomeSq > rule.territoryRadius * rule.territoryRadius) ||
            !this.isPointInsideHabitat(a.species, lookX, lookZ, ctx, true)
          ) {
            if (!fleeing) a.targetHeading = Math.atan2(a.homeX - a.x, a.homeZ - a.z);
          }

          const turnDelta = wrapAngleDiff(a.targetHeading, a.heading);
          a.heading += turnDelta * Math.min(1, dt * (fleeing ? 4.2 : 2.4));

          const baseSpeedMult = a.species === 'penguin' || a.species === 'crocodile' ? 0.45 : a.species === 'elephant' ? 0.7 : 1.0;
          const speedMult = fleeing ? Math.max(2.2, baseSpeedMult * 3.4) : stalking ? baseSpeedMult * 1.22 : baseSpeedMult;
          const nx = a.x + Math.sin(a.heading) * a.speed * speedMult * dt;
          const nz = a.z + Math.cos(a.heading) * a.speed * speedMult * dt;
          if (this.isPointInsideHabitat(a.species, nx, nz, ctx, true)) {
            a.x = nx;
            a.z = nz;
            a.walkPhase += a.speed * speedMult * dt * 3.0;
          } else {
            a.targetHeading = Math.atan2(a.homeX - a.x, a.homeZ - a.z);
            a.heading = a.targetHeading;
          }
        }

        if (!this.isPointInsideHabitat(a.species, a.x, a.z, ctx, false)) {
          a.active = false;
          continue;
        }

        const mesh = this.landMeshes[a.species];
        const wIdx = this.speciesActiveWriteIdx[a.species];
        if (wIdx >= mesh.instanceMatrix.count) continue;

        const gy = ctx.getGroundHeightAt(a.x, a.z);
        a.lastY = gy;
        const bob = resting || drinking ? -0.075 : grazing ? -0.02 : Math.abs(Math.sin(a.walkPhase)) * 0.055;
        const waddle = a.species === 'penguin' && !stationary ? Math.sin(a.walkPhase * 1.4) * 0.16 : 0;

        this._dummy.position.set(a.x, gy + bob * a.scale, a.z);
        this._dummy.rotation.set(0, a.heading, waddle, 'YXZ');
        this._dummy.scale.setScalar(a.scale);
        this._dummy.updateMatrix();

        mesh.setMatrixAt(wIdx, this._dummy.matrix);
        mesh.setColorAt(wIdx, a.coatTint);
        const build = SPECIES_RIG_SPEC[a.species];
        const length = Math.max(0.3, (Math.abs(build.frontZOff) + Math.abs(build.rearZOff)) * 0.62) * a.scale;
        this.shadows.add(a.x, gy, a.z, a.heading, Math.max(0.16, build.legXOff * 1.5) * a.scale, length, Math.max(0.5, build.hipY * 1.35) * a.scale);
        this.speciesActiveWriteIdx[a.species] = wIdx + 1;

        if (a.species === 'deer') deerCount++;
        else if (a.species === 'camel') camelCount++;
        else if (a.species === 'giraffe') giraffeCount++;
        else if (a.species === 'bear') bearCount++;
        else otherLandCount++;

        const rig = SPECIES_RIG_SPEC[a.species];
        if (rig.hasLegs && legIdx + 4 <= this.LAND_COUNT * 4) {
          const sinH = Math.sin(a.heading);
          const cosH = Math.cos(a.heading);
          for (let li = 0; li < 4; li++) {
            const lx = li === 0 || li === 2 ? -rig.legXOff : rig.legXOff;
            const lz = li < 2 ? rig.frontZOff : rig.rearZOff;
            const ph = li === 0 || li === 3 ? 0 : Math.PI;
            const gaitPhase = a.walkPhase + ph;
            const swing = stationary ? 0 : Math.sin(gaitPhase) * 0.36;
            const lift = stationary ? 0 : Math.max(0, Math.cos(gaitPhase)) * 0.18 * a.scale;
            const wx = a.x + (lx * cosH + lz * sinH) * a.scale;
            const wz = a.z + (-lx * sinH + lz * cosH) * a.scale;
            const footY = ctx.getGroundHeightAt(wx, wz);
            const hipY = gy + (rig.hipY + bob) * a.scale;
            const legHalfHeight = rig.legScaleY * a.scale * 0.5;
            // Keep the lower end of each articulated leg on the sampled terrain.
            // The body still follows the centre sample, while each foot independently
            // tracks slopes and small height changes across the animal's stance width.
            this._legDummy.position.set(wx, Math.max(footY + legHalfHeight, hipY - rig.legScaleY * a.scale) + lift, wz);
            this._legDummy.rotation.set(swing, a.heading, 0, 'YXZ');
            this._legDummy.scale.set(
              rig.legThickness * a.scale,
              rig.legScaleY * a.scale,
              rig.legThickness * a.scale
            );
            this._legDummy.updateMatrix();
            this.legInst.setMatrixAt(legIdx, this._legDummy.matrix);
            this.legInst.setColorAt(legIdx, a.legTint);
            legIdx++;
          }
        }
      }

      this.shadows.end();
      for (const sp of ALL_LAND_SPECIES) {
        const mesh = this.landMeshes[sp];
        mesh.count = this.speciesActiveWriteIdx[sp];
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      this.legInst.count = legIdx;
      this.legInst.instanceMatrix.needsUpdate = true;
      if (this.legInst.instanceColor) this.legInst.instanceColor.needsUpdate = true;
    }

    const activeTotal =
      birdActive +
      sharkActive +
      orcaActive +
      dolphinActive +
      whaleActive +
      mantaActive +
      turtleActive +
      fishActive +
      deerCount +
      camelCount +
      giraffeCount +
      bearCount +
      otherLandCount;

    this.activeCount = activeTotal;
    this.stats.activeTotal = activeTotal;
    this.stats.sharks = sharkActive + orcaActive;
    this.stats.dolphins = dolphinActive + mantaActive;
    this.stats.whales = whaleActive + turtleActive;
    this.stats.fish = fishActive;
    this.stats.deer = deerCount + otherLandCount;
    this.stats.camels = camelCount;
    this.stats.giraffes = giraffeCount;
    this.stats.bears = bearCount;
    this.stats.birds = birdActive;
  }

  public hijackNearestWildlife(
    worldOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number
  ): GrabbableEntitySpec | null {
    let bestScore = maxRange;
    let bestDomain: 'land' | 'marine' | 'bird' | null = null;
    let bestIdx = -1;

    const scorePt = (cx: number, cy: number, cz: number, bonusR: number): number => {
      const dx = cx - worldOrigin.x;
      const dy = cy - worldOrigin.y;
      const dz = cz - worldOrigin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxRange + bonusR) return 1e9;
      if (rayDir) {
        const proj = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
        if (proj < -1.5) return 1e9;
        const perp = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - proj * proj));
        if (perp > 3.5 + proj * 0.24 + bonusR) return 1e9;
        return perp * 1.5 + dist * 0.35;
      }
      return dist;
    };

    for (let i = 0; i < this.landAnimals.length; i++) {
      const a = this.landAnimals[i];
      if (!a.active) continue;
      const ay = (a.lastY ?? 0.5) + 1.1 * a.scale;
      const sc = scorePt(a.x, ay, a.z, 2.8 * a.scale);
      if (sc < bestScore) {
        bestScore = sc;
        bestDomain = 'land';
        bestIdx = i;
      }
    }

    let bestMarine: MarineAgent | null = null;
    const marineGroups: ReadonlyArray<readonly [MarineAgent[], number]> = [
      [this.sharks, 3.5],
      [this.orcas, 6.5],
      [this.dolphins, 3.0],
      [this.whales, 9.5],
      [this.mantas, 3.5],
      [this.turtles, 2.5],
    ];
    for (let g = 0; g < marineGroups.length; g++) {
      const list = marineGroups[g][0];
      const r = marineGroups[g][1];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m.active || m.hijacked) continue;
        const sc = scorePt(m.x, m.lastY ?? -2, m.z, r);
        if (sc < bestScore) {
          bestScore = sc;
          bestDomain = 'marine';
          bestIdx = i;
          bestMarine = m;
        }
      }
    }

    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      if (!b.active || b.hijacked || b.worldX === undefined || b.worldY === undefined || b.worldZ === undefined) continue;
      const sc = scorePt(b.worldX, b.worldY, b.worldZ, 3.0);
      if (sc < bestScore) {
        bestScore = sc;
        bestDomain = 'bird';
        bestIdx = i;
        bestMarine = null;
      }
    }

    if (!bestDomain || bestIdx < 0) return null;

    if (bestDomain === 'land') {
      const a = this.landAnimals[bestIdx];
      a.active = false;
      this.scatterNearby(a.x, a.z, 65);
      const rig = SPECIES_RIG_SPEC[a.species];
      const big = a.species === 'elephant' || a.species === 'giraffe' || a.species === 'rhino' || a.species === 'bison';
      const exactScale = a.scale;
      return {
        kind: 'animal',
        label: a.species.charAt(0).toUpperCase() + a.species.slice(1),
        x: a.x,
        y: (a.lastY ?? 0.5) + Math.max(0.65, rig.hipY * exactScale),
        z: a.z,
        yaw: a.heading,
        scaleX: exactScale,
        scaleY: exactScale,
        scaleZ: exactScale,
        colorHex: '#' + a.coatTint.getHexString(),
        mass: big ? 4.2 : 1.05,
        organic: true,
        subKind: a.species,
      };
    }

    if (bestDomain === 'marine' && bestMarine) {
      const m = bestMarine as MarineAgent;
      m.hijacked = true;
      m.active = false;
      const isWhale = m.species === 'whale' || m.species === 'orca';
      const exactScale = m.scale;
      return {
        kind: 'animal',
        label: m.species.charAt(0).toUpperCase() + m.species.slice(1),
        x: m.x,
        y: (m.lastY ?? -1.5) + 1.2 * exactScale,
        z: m.z,
        yaw: m.heading,
        scaleX: exactScale,
        scaleY: exactScale,
        scaleZ: exactScale,
        colorHex: '#ffffff',
        mass: isWhale ? 9.5 : 1.6,
        organic: true,
        subKind: m.species,
      };
    }

    const b = this.birds[bestIdx];
    b.hijacked = true;
    this.scatterNearby(b.worldX ?? worldOrigin.x, b.worldZ ?? worldOrigin.z, 55);
    const birdScale = b.scale;
    return {
      kind: 'animal',
      label: 'Sky Bird',
      x: b.worldX ?? worldOrigin.x,
      y: b.worldY ?? worldOrigin.y,
      z: b.worldZ ?? worldOrigin.z,
      yaw: b.angle,
      scaleX: birdScale,
      scaleY: birdScale,
      scaleZ: birdScale,
      colorHex: '#e2e8f0',
      mass: 0.45,
      organic: true,
      subKind: 'bird',
    };
  }

  public scatterNearby(worldX: number, worldZ: number, radius: number): void {
    const rSq = radius * radius;
    for (let i = 0; i < this.landAnimals.length; i++) {
      const a = this.landAnimals[i];
      if (!a.active) continue;
      const dx = a.x - worldX;
      const dz = a.z - worldZ;
      if (dx * dx + dz * dz < rSq) {
        a.targetHeading = Math.atan2(dx, dz);
        a.heading = a.targetHeading;
        a.grazeTimer = 0;
        a.fleeTimer = Math.max(a.fleeTimer, 4);
      }
    }
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      if (!b.active || b.worldX === undefined || b.worldZ === undefined) continue;
      const dx = b.worldX - worldX;
      const dz = b.worldZ - worldZ;
      if (dx * dx + dz * dz < rSq) {
        b.altitude = Math.min(180, b.altitude + 24);
      }
    }
  }

  public restoreAllHijacked(): void {
    for (let i = 0; i < this.birds.length; i++) {
      this.birds[i].hijacked = false;
    }
    const clearMarine = (list: MarineAgent[]) => {
      for (let i = 0; i < list.length; i++) list[i].hijacked = false;
    };
    clearMarine(this.sharks);
    clearMarine(this.orcas);
    clearMarine(this.dolphins);
    clearMarine(this.whales);
    clearMarine(this.mantas);
    clearMarine(this.turtles);
  }

  public dispose(): void {
    this.shadows.dispose();
    this.birdGeos.body.dispose();
    this.birdGeos.leftWing.dispose();
    this.birdGeos.rightWing.dispose();
    this.birdEyeGeo.dispose();
    this.birdEyeMat.dispose();
    this.birdMat.dispose();
    this.sharkGeo.dispose();
    this.orcaGeo.dispose();
    this.dolphinGeo.dispose();
    this.whaleGeo.dispose();
    this.mantaGeo.dispose();
    this.turtleGeo.dispose();
    this.fishGeo.dispose();
    this.spoutGeo.dispose();
    this.sharkMat.dispose();
    this.orcaMat.dispose();
    this.dolphinMat.dispose();
    this.whaleMat.dispose();
    this.mantaMat.dispose();
    this.turtleMat.dispose();
    this.fishMat.dispose();
    this.spoutMat.dispose();
    for (const sp of ALL_LAND_SPECIES) {
      this.landGeos[sp].dispose();
    }
    this.legGeo.dispose();
    this.landMat.dispose();
    this.legMat.dispose();
  }
}

export function createWildlifeSystem(textures?: ProceduralTextureBundle): WildlifeSystemHandle {
  return new WildlifeManager(textures);
}

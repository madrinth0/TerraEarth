import * as THREE from 'three';
import type { DestinationConfig, DestinationId } from '../types';
import type { InfiniteBiomeKind } from './infiniteWorld';
import { perturbGeometryWatertight, safeMergeGeometries } from './organicGeometry';

export type LandSpecies = 'deer' | 'camel' | 'giraffe' | 'bear';
export type MarineSpecies = 'shark' | 'dolphin' | 'whale' | 'fish';
export type WildlifeSpeciesId = LandSpecies | MarineSpecies | 'bird';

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
    allowedBiomes: ['ocean'],
    minWaterDepth: 2.3,
    territoryRadius: 230,
    lookAheadDistance: 20,
    urbanExclusionRadius: 980,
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
    allowedBiomes: ['ocean', 'rainforest', 'forest', 'tundra', 'farmland', 'suburbs'],
    minWaterDepth: 1.25,
    territoryRadius: 195,
    lookAheadDistance: 16,
    urbanExclusionRadius: 420,
  },
  fish: {
    species: 'fish',
    domain: 'marine',
    allowedBiomes: ['ocean', 'rainforest', 'forest', 'tundra', 'farmland', 'suburbs', 'canyon'],
    minWaterDepth: 0.65,
    territoryRadius: 85,
    lookAheadDistance: 10,
    urbanExclusionRadius: 240,
  },
  deer: {
    species: 'deer',
    domain: 'land',
    allowedBiomes: ['forest', 'rainforest', 'canyon'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.34,
    territoryRadius: 120,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1780,
  },
  camel: {
    species: 'camel',
    domain: 'land',
    allowedBiomes: ['desert'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.36,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1780,
  },
  giraffe: {
    species: 'giraffe',
    domain: 'land',
    allowedBiomes: ['savanna'],
    minGroundElevation: 0.5,
    maxGroundSlope: 0.3,
    territoryRadius: 145,
    lookAheadDistance: 14,
    urbanExclusionRadius: 1780,
  },
  bear: {
    species: 'bear',
    domain: 'land',
    allowedBiomes: ['tundra', 'mountains'],
    minGroundElevation: 0.55,
    maxGroundSlope: 0.36,
    territoryRadius: 125,
    lookAheadDistance: 13,
    urbanExclusionRadius: 1780,
  },
  bird: {
    species: 'bird',
    domain: 'air',
    allowedBiomes: [
      'ocean',
      'forest',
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
  dispose: () => void;
}

// Urban hubs where wild terrestrial animals are strictly excluded inside their metropolitan perimeter
const URBAN_HUB_IDS = new Set<DestinationId>([
  'new-york',
  'san-francisco',
  'london',
  'paris',
  'rome',
  'athens',
  'dubai',
  'taj-mahal',
  'tokyo',
  'sydney',
  'rio',
  'reykjavik',
]);

// Wilderness hubs have only a compact monument plaza exclusion (e.g. pyramids, Zermatt village, skywalk)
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
}

interface MarineAgent {
  species: 'shark' | 'dolphin' | 'whale';
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  heading: number;
  targetHeading: number;
  speed: number;
  phase: number;
  cycleFreq: number;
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
  scale: number;
  coatTint: THREE.Color;
  legTint: THREE.Color;
  active: boolean;
}

// ==================== COMPOSITE PROCEDURAL ANIMAL GEOMETRIES ====================

function buildBirdGeometries(): {
  body: THREE.BufferGeometry;
  leftWing: THREE.BufferGeometry;
  rightWing: THREE.BufferGeometry;
} {
  const chest = new THREE.SphereGeometry(0.32, 10, 8);
  chest.scale(0.86, 0.78, 1.95);
  const head = new THREE.SphereGeometry(0.21, 8, 7);
  head.translate(0, 0.1, 0.62);
  const beak = new THREE.ConeGeometry(0.068, 0.34, 6);
  beak.rotateX(Math.PI / 2);
  beak.translate(0, 0.08, 0.92);
  const tailFan = new THREE.ConeGeometry(0.38, 0.62, 5);
  tailFan.rotateX(-Math.PI / 2);
  tailFan.scale(1.1, 0.14, 1.0);
  tailFan.translate(0, 0.02, -0.82);
  const body = safeMergeGeometries([chest, head, beak, tailFan]);
  [chest, head, beak, tailFan].forEach((p) => p.dispose());

  // Swept multi-segment feathered wing pivoted cleanly at shoulder x = 0
  const makeWing = (sign: number) => {
    const inner = new THREE.BoxGeometry(0.92, 0.058, 0.46);
    inner.translate(sign * 0.46, 0, 0.04);
    const mid = new THREE.BoxGeometry(0.74, 0.044, 0.34);
    mid.rotateY(sign * 0.18);
    mid.translate(sign * 1.2, 0.025, -0.04);
    const tip = new THREE.ConeGeometry(0.14, 0.56, 4);
    tip.rotateZ(-sign * Math.PI / 2);
    tip.scale(1, 0.22, 0.85);
    tip.rotateY(sign * 0.28);
    tip.translate(sign * 1.78, 0.04, -0.15);
    const merged = safeMergeGeometries([inner, mid, tip]);
    [inner, mid, tip].forEach((p) => p.dispose());
    return merged;
  };

  return { body, leftWing: makeWing(-1), rightWing: makeWing(1) };
}

/**
 * Anatomically sculpted predatory ocean shark:
 * Fusiform torpedo torso, pointed hydrodynamic snout, tall iconic swept dorsal fin,
 * secondary dorsal fin, swept pectoral & pelvic fins, and asymmetric heterocercal tail fin.
 */
function buildSharkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Primary fusiform body (aligned along +Z forward)
  const torso = new THREE.SphereGeometry(0.54, 12, 9);
  torso.scale(0.86, 0.82, 3.15);
  torso.translate(0, 0, 0.12);

  // 2. Pointed hydrodynamic snout & subterminal jaw ridge
  const snout = new THREE.ConeGeometry(0.42, 1.38, 10);
  snout.rotateX(Math.PI / 2 + 0.06);
  snout.scale(0.92, 0.72, 1.0);
  snout.translate(0, 0.02, 2.02);

  const lowerJaw = new THREE.SphereGeometry(0.28, 8, 6);
  lowerJaw.scale(0.95, 0.52, 1.55);
  lowerJaw.translate(0, -0.18, 1.48);

  // 3. Muscular tapering caudal peduncle
  const peduncle = new THREE.ConeGeometry(0.42, 2.05, 10);
  peduncle.rotateX(-Math.PI / 2);
  peduncle.scale(0.74, 0.78, 1.0);
  peduncle.translate(0, 0.0, -2.05);

  // 4. Iconic tall swept triangular dorsal fin (slices above water when patrolling swells!)
  const dorsalMain = new THREE.ConeGeometry(0.32, 1.02, 5);
  dorsalMain.rotateX(-0.34);
  dorsalMain.scale(0.22, 1.0, 1.45);
  dorsalMain.translate(0, 0.74, 0.25);

  // Secondary rear dorsal fin
  const dorsalRear = new THREE.ConeGeometry(0.14, 0.36, 4);
  dorsalRear.rotateX(-0.42);
  dorsalRear.scale(0.24, 1.0, 1.25);
  dorsalRear.translate(0, 0.34, -1.65);

  // 5. Long swept pectoral fins
  for (const side of [-1, 1]) {
    const pec = new THREE.ConeGeometry(0.36, 1.35, 5);
    pec.rotateZ(-side * Math.PI / 2);
    pec.scale(1.0, 0.16, 1.2);
    pec.rotateY(side * 0.42);
    pec.rotateZ(-side * 0.22);
    pec.translate(side * 0.82, -0.24, 0.56);
    parts.push(pec);

    const pelvic = new THREE.ConeGeometry(0.16, 0.48, 4);
    pelvic.rotateZ(-side * Math.PI / 2);
    pelvic.scale(1.0, 0.18, 1.1);
    pelvic.rotateY(side * 0.48);
    pelvic.rotateZ(-side * 0.24);
    pelvic.translate(side * 0.34, -0.22, -0.95);
    parts.push(pelvic);
  }

  // 6. Asymmetric heterocercal tail fin (tall swept upper lobe + shorter lower lobe)
  const tailUpper = new THREE.ConeGeometry(0.24, 1.28, 5);
  tailUpper.rotateX(-0.52);
  tailUpper.scale(0.2, 1.0, 1.15);
  tailUpper.translate(0, 0.48, -3.22);

  const tailLower = new THREE.ConeGeometry(0.18, 0.82, 5);
  tailLower.rotateX(Math.PI + 0.44);
  tailLower.scale(0.2, 1.0, 1.05);
  tailLower.translate(0, -0.28, -3.05);

  parts.push(torso, snout, lowerJaw, peduncle, dorsalMain, dorsalRear, tailUpper, tailLower);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return perturbGeometryWatertight(merged, { amplitudeX: 0.025, amplitudeY: 0.022, amplitudeZ: 0.025, seed: 19 });
}

function buildDolphinGeometry(): THREE.BufferGeometry {
  const hull = new THREE.SphereGeometry(0.42, 12, 9);
  hull.scale(0.84, 0.88, 2.95);
  const rostrum = new THREE.ConeGeometry(0.16, 0.78, 8);
  rostrum.rotateX(Math.PI / 2);
  rostrum.translate(0, -0.04, 1.48);
  const peduncle = new THREE.ConeGeometry(0.32, 1.25, 9);
  peduncle.rotateX(-Math.PI / 2);
  peduncle.translate(0, -0.04, -1.62);
  const dorsal = new THREE.ConeGeometry(0.14, 0.56, 6);
  dorsal.rotateX(-0.38);
  dorsal.scale(0.35, 1, 1.25);
  dorsal.translate(0, 0.44, 0.02);
  const flukeL = new THREE.ConeGeometry(0.24, 0.72, 5);
  flukeL.rotateZ(Math.PI / 2);
  flukeL.scale(1, 0.18, 0.9);
  flukeL.rotateY(-0.35);
  flukeL.translate(-0.34, -0.05, -2.22);
  const flukeR = new THREE.ConeGeometry(0.24, 0.72, 5);
  flukeR.rotateZ(-Math.PI / 2);
  flukeR.scale(1, 0.18, 0.9);
  flukeR.rotateY(0.35);
  flukeR.translate(0.34, -0.05, -2.22);
  const finL = new THREE.BoxGeometry(0.56, 0.055, 0.28);
  finL.rotateY(-0.32);
  finL.rotateZ(-0.42);
  finL.translate(-0.42, -0.18, 0.36);
  const finR = new THREE.BoxGeometry(0.56, 0.055, 0.28);
  finR.rotateY(0.32);
  finR.rotateZ(0.42);
  finR.translate(0.42, -0.18, 0.36);

  const g = safeMergeGeometries([hull, rostrum, peduncle, dorsal, flukeL, flukeR, finL, finR]);
  [hull, rostrum, peduncle, dorsal, flukeL, flukeR, finL, finR].forEach((p) => p.dispose());
  return perturbGeometryWatertight(g, { amplitudeX: 0.02, amplitudeY: 0.02, amplitudeZ: 0.02, seed: 31 });
}

function buildWhaleGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(2.4, 14, 10);
  body.scale(0.92, 0.78, 2.85);
  const jaw = new THREE.SphereGeometry(1.75, 10, 8);
  jaw.scale(0.95, 0.48, 1.45);
  jaw.translate(0, -0.58, 3.85);
  const tail = new THREE.ConeGeometry(1.55, 6.4, 10);
  tail.rotateX(-Math.PI / 2);
  tail.translate(0, -0.15, -7.8);
  const flukeL = new THREE.BoxGeometry(3.6, 0.28, 2.1);
  flukeL.rotateY(-0.24);
  flukeL.translate(-1.95, -0.1, -10.8);
  const flukeR = new THREE.BoxGeometry(3.6, 0.28, 2.1);
  flukeR.rotateY(0.24);
  flukeR.translate(1.95, -0.1, -10.8);
  const pecL = new THREE.BoxGeometry(4.3, 0.26, 1.32);
  pecL.rotateY(0.34);
  pecL.rotateZ(-0.28);
  pecL.translate(-3.4, -0.75, 1.2);
  const pecR = new THREE.BoxGeometry(4.3, 0.26, 1.32);
  pecR.rotateY(-0.34);
  pecR.rotateZ(0.28);
  pecR.translate(3.4, -0.75, 1.2);
  const dorsal = new THREE.ConeGeometry(0.42, 1.05, 6);
  dorsal.rotateX(-0.45);
  dorsal.scale(0.4, 1, 1.2);
  dorsal.translate(0, 1.68, -2.5);

  const g = safeMergeGeometries([body, jaw, tail, flukeL, flukeR, pecL, pecR, dorsal]);
  [body, jaw, tail, flukeL, flukeR, pecL, pecR, dorsal].forEach((p) => p.dispose());
  return perturbGeometryWatertight(g, { amplitudeX: 0.12, amplitudeY: 0.08, amplitudeZ: 0.12, seed: 55 });
}

function buildFishGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(0.3, 8, 6);
  body.scale(0.42, 0.82, 1.9);
  const dorsal = new THREE.ConeGeometry(0.12, 0.28, 4);
  dorsal.rotateX(-0.35);
  dorsal.scale(0.25, 1, 1.2);
  dorsal.translate(0, 0.26, -0.05);
  const tail = new THREE.ConeGeometry(0.24, 0.42, 4);
  tail.rotateX(Math.PI / 2);
  tail.scale(0.24, 1, 1);
  tail.translate(0, 0, -0.62);
  const g = safeMergeGeometries([body, dorsal, tail]);
  [body, dorsal, tail].forEach((p) => p.dispose());
  return g;
}

/**
 * Anatomically sculpted quadruped torso + shoulder/haunch muscle sockets + head/ears/tail/antlers.
 * Every species is built around exact hip & shoulder socket coordinates so legs NEVER detach.
 */
function buildQuadrupedBodyGeometry(kind: LandSpecies): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  if (kind === 'bear') {
    const ribcage = new THREE.SphereGeometry(0.68, 12, 9);
    ribcage.scale(0.96, 0.88, 1.48);
    ribcage.translate(0, 1.12, 0.02);
    const shoulders = new THREE.SphereGeometry(0.56, 10, 8);
    shoulders.scale(0.94, 0.96, 0.92);
    shoulders.translate(0, 1.24, 0.62);
    const haunches = new THREE.SphereGeometry(0.58, 10, 8);
    haunches.scale(0.95, 0.94, 0.95);
    haunches.translate(0, 1.08, -0.62);
    const head = new THREE.SphereGeometry(0.42, 10, 8);
    head.scale(0.96, 0.9, 1.08);
    head.translate(0, 1.32, 1.24);
    const snout = new THREE.CylinderGeometry(0.15, 0.23, 0.36, 8);
    snout.rotateX(Math.PI / 2);
    snout.translate(0, 1.24, 1.62);
    const earL = new THREE.SphereGeometry(0.11, 6, 5);
    earL.translate(-0.26, 1.64, 1.16);
    const earR = new THREE.SphereGeometry(0.11, 6, 5);
    earR.translate(0.26, 1.64, 1.16);
    const tail = new THREE.SphereGeometry(0.14, 6, 5);
    tail.translate(0, 1.05, -1.16);
    parts.push(ribcage, shoulders, haunches, head, snout, earL, earR, tail);
  } else if (kind === 'giraffe') {
    const torso = new THREE.SphereGeometry(0.68, 12, 9);
    torso.scale(0.84, 0.88, 1.62);
    torso.rotateX(-0.14);
    torso.translate(0, 2.02, -0.02);
    const withers = new THREE.SphereGeometry(0.52, 10, 8);
    withers.translate(0, 2.26, 0.56);
    const rump = new THREE.SphereGeometry(0.5, 10, 8);
    rump.translate(0, 1.88, -0.68);
    const neck = new THREE.CylinderGeometry(0.17, 0.32, 2.55, 9);
    neck.rotateX(0.24);
    neck.translate(0, 3.35, 1.02);
    const head = new THREE.CylinderGeometry(0.12, 0.2, 0.64, 8);
    head.rotateX(Math.PI / 2 + 0.12);
    head.translate(0, 4.56, 1.54);
    const ossL = new THREE.CylinderGeometry(0.025, 0.035, 0.22, 5);
    ossL.translate(-0.08, 4.78, 1.32);
    const ossR = new THREE.CylinderGeometry(0.025, 0.035, 0.22, 5);
    ossR.translate(0.08, 4.78, 1.32);
    const tail = new THREE.CylinderGeometry(0.03, 0.04, 0.85, 5);
    tail.rotateX(-0.22);
    tail.translate(0, 1.48, -1.12);
    parts.push(torso, withers, rump, neck, head, ossL, ossR, tail);
  } else if (kind === 'camel') {
    const chest = new THREE.SphereGeometry(0.64, 12, 9);
    chest.scale(0.84, 0.94, 1.56);
    chest.translate(0, 1.46, 0.0);
    const haunch = new THREE.SphereGeometry(0.48, 10, 8);
    haunch.scale(0.88, 0.95, 0.95);
    haunch.translate(0, 1.36, -0.64);
    const shoulder = new THREE.SphereGeometry(0.48, 10, 8);
    shoulder.scale(0.88, 0.95, 0.95);
    shoulder.translate(0, 1.42, 0.62);
    const hump = new THREE.SphereGeometry(0.46, 10, 8);
    hump.scale(0.82, 1.15, 1.05);
    hump.translate(0, 2.18, -0.06);
    const neckLow = new THREE.CylinderGeometry(0.2, 0.28, 0.72, 8);
    neckLow.rotateX(1.12);
    neckLow.translate(0, 1.54, 0.98);
    const neckUp = new THREE.CylinderGeometry(0.15, 0.21, 0.88, 8);
    neckUp.rotateX(0.28);
    neckUp.translate(0, 2.04, 1.34);
    const head = new THREE.CylinderGeometry(0.12, 0.19, 0.56, 8);
    head.rotateX(Math.PI / 2 + 0.14);
    head.translate(0, 2.46, 1.66);
    const earL = new THREE.SphereGeometry(0.06, 5, 4);
    earL.translate(-0.14, 2.6, 1.42);
    const earR = new THREE.SphereGeometry(0.06, 5, 4);
    earR.translate(0.14, 2.6, 1.42);
    const tail = new THREE.CylinderGeometry(0.035, 0.025, 0.62, 5);
    tail.rotateX(-0.2);
    tail.translate(0, 1.08, -1.04);
    parts.push(chest, haunch, shoulder, hump, neckLow, neckUp, head, earL, earR, tail);
  } else {
    const chest = new THREE.SphereGeometry(0.44, 12, 9);
    chest.scale(0.86, 0.88, 1.68);
    chest.translate(0, 1.08, 0.0);
    const shoulder = new THREE.SphereGeometry(0.34, 10, 8);
    shoulder.scale(0.92, 1.02, 0.96);
    shoulder.translate(0, 1.04, 0.52);
    const haunch = new THREE.SphereGeometry(0.36, 10, 8);
    haunch.scale(0.94, 1.06, 1.04);
    haunch.translate(0, 1.04, -0.54);
    const neck = new THREE.CylinderGeometry(0.13, 0.22, 0.78, 9);
    neck.rotateX(0.32);
    neck.translate(0, 1.54, 0.74);
    const skull = new THREE.SphereGeometry(0.16, 9, 7);
    skull.scale(0.88, 0.92, 1.15);
    skull.translate(0, 1.9, 0.92);
    const muzzle = new THREE.CylinderGeometry(0.075, 0.125, 0.34, 8);
    muzzle.rotateX(Math.PI / 2 + 0.18);
    muzzle.translate(0, 1.84, 1.16);
    const earL = new THREE.ConeGeometry(0.065, 0.22, 5);
    earL.rotateZ(0.55);
    earL.rotateX(-0.2);
    earL.translate(-0.16, 2.02, 0.82);
    const earR = new THREE.ConeGeometry(0.065, 0.22, 5);
    earR.rotateZ(-0.55);
    earR.rotateX(-0.2);
    earR.translate(0.16, 2.02, 0.82);
    const tail = new THREE.ConeGeometry(0.09, 0.26, 6);
    tail.rotateX(-0.7);
    tail.translate(0, 1.12, -0.88);

    for (const side of [-1, 1]) {
      const beam = new THREE.CylinderGeometry(0.024, 0.038, 0.56, 5);
      beam.rotateZ(-side * 0.44);
      beam.rotateX(-0.18);
      beam.translate(side * 0.18, 2.2, 0.86);
      const tine1 = new THREE.CylinderGeometry(0.016, 0.024, 0.26, 5);
      tine1.rotateZ(-side * 0.12);
      tine1.rotateX(0.45);
      tine1.translate(side * 0.2, 2.26, 0.96);
      const tine2 = new THREE.CylinderGeometry(0.015, 0.022, 0.28, 5);
      tine2.rotateZ(-side * 0.82);
      tine2.translate(side * 0.34, 2.38, 0.8);
      parts.push(beam, tine1, tine2);
    }
    parts.push(chest, shoulder, haunch, neck, skull, muzzle, earL, earR, tail);
  }

  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return perturbGeometryWatertight(merged, { amplitudeX: 0.02, amplitudeY: 0.018, amplitudeZ: 0.02, seed: 77 });
}

function buildSculptedLegGeometry(): THREE.BufferGeometry {
  const socketCap = new THREE.SphereGeometry(0.135, 8, 6);
  socketCap.scale(0.95, 1.35, 1.05);
  socketCap.translate(0, 0.04, 0);
  const upperThigh = new THREE.CylinderGeometry(0.11, 0.075, 0.48, 7);
  upperThigh.translate(0, -0.22, 0);
  const lowerShin = new THREE.CylinderGeometry(0.068, 0.052, 0.5, 7);
  lowerShin.translate(0, -0.69, 0.01);
  const hoof = new THREE.CylinderGeometry(0.056, 0.072, 0.1, 7);
  hoof.translate(0, -0.96, 0.02);
  const merged = safeMergeGeometries([socketCap, upperThigh, lowerShin, hoof]);
  [socketCap, upperThigh, lowerShin, hoof].forEach((p) => p.dispose());
  return merged;
}

// ==================== GEOGRAPHIC HABITAT VALIDATION HELPERS ====================

function resolveLandSpeciesForBiome(biome: InfiniteBiomeKind): LandSpecies | null {
  switch (biome) {
    case 'forest':
    case 'rainforest':
    case 'farmland':
    case 'canyon':
      return 'deer';
    case 'desert':
      return 'camel';
    case 'savanna':
      return 'giraffe';
    case 'tundra':
    case 'mountains':
      return 'bear';
    default:
      return null;
  }
}

function resolveCoatColor(species: LandSpecies, biome: InfiniteBiomeKind, seedIdx: number): string {
  const vary = seedIdx % 3;
  if (species === 'bear') {
    if (biome === 'tundra') return vary === 0 ? '#eef2f6' : vary === 1 ? '#e2e8f0' : '#f1f5f9';
    return vary === 0 ? '#5c4033' : vary === 1 ? '#4a3225' : '#6b4c3b';
  }
  if (species === 'camel') {
    return vary === 0 ? '#c89b62' : vary === 1 ? '#b88950' : '#d6ad78';
  }
  if (species === 'giraffe') {
    return vary === 0 ? '#d9a441' : vary === 1 ? '#c99334' : '#e2b355';
  }
  // Deer: tawny russet / forest chestnut / canyon buck
  return vary === 0 ? '#9c6b43' : vary === 1 ? '#875938' : '#ad7a50';
}

function resolveBirdColor(biome: InfiniteBiomeKind, seedIdx: number): string {
  if (biome === 'ocean') return seedIdx % 2 === 0 ? '#f8fafc' : '#cbd5e1'; // Seagulls
  if (biome === 'rainforest') {
    const macaw = ['#ef4444', '#22c55e', '#3b82f6', '#eab308'];
    return macaw[seedIdx % macaw.length];
  }
  if (biome === 'canyon' || biome === 'mountains') {
    return seedIdx % 2 === 0 ? '#4b3629' : '#33261d'; // Golden & mountain eagles
  }
  if (biome === 'tundra') return '#f1f5f9'; // Snowy owls / arctic terns
  return seedIdx % 3 === 0 ? '#f8fafc' : seedIdx % 3 === 1 ? '#645242' : '#cbd5e1';
}

function wrapAngleDiff(target: number, current: number): number {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const SPECIES_RIG_SPEC: Record<
  LandSpecies,
  { hipY: number; legScaleY: number; legXOff: number; frontZOff: number; rearZOff: number }
> = {
  deer: { hipY: 1.0, legScaleY: 0.98, legXOff: 0.24, frontZOff: 0.5, rearZOff: -0.52 },
  camel: { hipY: 1.35, legScaleY: 1.34, legXOff: 0.24, frontZOff: 0.6, rearZOff: -0.62 },
  giraffe: { hipY: 1.9, legScaleY: 1.88, legXOff: 0.28, frontZOff: 0.56, rearZOff: -0.64 },
  bear: { hipY: 1.02, legScaleY: 1.0, legXOff: 0.38, frontZOff: 0.6, rearZOff: -0.6 },
};

/**
 * TerraFlightEngine Procedural Wildlife Management System:
 * - Procedurally spawns biome-specific wildlife per exact world coordinate (x, z) so adjacent biomes
 *   simultaneously host their own native species (e.g., Ocean Sharks patrolling offshore while Forest Deer
 *   roam coastal woods, Polar Bears in Tundra, Grizzly Bears in Alps, Camels in Sahara, Giraffes in Savanna).
 * - Enforces strict per-animal geographic boundaries via home-territory anchors, urban exclusion perimeters,
 *   water-depth/slope gating, and look-ahead boundary steering so animals NEVER cross into cities or invalid biomes.
 */
export class WildlifeManager implements WildlifeSystemHandle {
  public readonly group: THREE.Group;
  public readonly totalCount: number;
  public activeCount = 0;

  private readonly BIRD_COUNT = 64;
  private readonly SHARK_COUNT = 18;
  private readonly DOLPHIN_COUNT = 22;
  private readonly WHALE_COUNT = 6;
  private readonly FISH_SCHOOL_COUNT = 6;
  private readonly FISH_PER_SCHOOL = 15;
  private readonly FISH_COUNT = 90;
  private readonly LAND_COUNT = 48;

  private birdGeos: { body: THREE.BufferGeometry; leftWing: THREE.BufferGeometry; rightWing: THREE.BufferGeometry };
  private birdMat: THREE.MeshStandardMaterial;
  private birdBodies: THREE.InstancedMesh;
  private birdWingsL: THREE.InstancedMesh;
  private birdWingsR: THREE.InstancedMesh;
  private birds: BirdAgent[] = [];

  private sharkGeo: THREE.BufferGeometry;
  private dolphinGeo: THREE.BufferGeometry;
  private whaleGeo: THREE.BufferGeometry;
  private fishGeo: THREE.BufferGeometry;
  private spoutGeo: THREE.BufferGeometry;
  private sharkMat: THREE.MeshStandardMaterial;
  private dolphinMat: THREE.MeshStandardMaterial;
  private whaleMat: THREE.MeshStandardMaterial;
  private fishMat: THREE.MeshStandardMaterial;
  private spoutMat: THREE.MeshBasicMaterial;
  private sharkInst: THREE.InstancedMesh;
  private dolphinInst: THREE.InstancedMesh;
  private whaleInst: THREE.InstancedMesh;
  private spoutInst: THREE.InstancedMesh;
  private fishInst: THREE.InstancedMesh;
  private sharks: MarineAgent[] = [];
  private dolphins: MarineAgent[] = [];
  private whales: MarineAgent[] = [];
  private fishSchools: FishSchool[] = [];
  private fishList: FishAgent[] = [];

  private deerGeo: THREE.BufferGeometry;
  private camelGeo: THREE.BufferGeometry;
  private giraffeGeo: THREE.BufferGeometry;
  private bearGeo: THREE.BufferGeometry;
  private legGeo: THREE.BufferGeometry;
  private landMat: THREE.MeshStandardMaterial;
  private legMat: THREE.MeshStandardMaterial;
  private deerMesh: THREE.InstancedMesh;
  private camelMesh: THREE.InstancedMesh;
  private giraffeMesh: THREE.InstancedMesh;
  private bearMesh: THREE.InstancedMesh;
  private legInst: THREE.InstancedMesh;
  private landAnimals: LandAnimalAgent[] = [];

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

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'TerraWildlifeManagementSystem';
    this.totalCount =
      this.BIRD_COUNT +
      this.SHARK_COUNT +
      this.DOLPHIN_COUNT +
      this.WHALE_COUNT +
      this.FISH_COUNT +
      this.LAND_COUNT;

    // 1. Sky Birds (biome-tinted plumage via instanceColor)
    this.birdGeos = buildBirdGeometries();
    this.birdMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, metalness: 0.05 });
    this.birdBodies = new THREE.InstancedMesh(this.birdGeos.body, this.birdMat, this.BIRD_COUNT);
    this.birdWingsL = new THREE.InstancedMesh(this.birdGeos.leftWing, this.birdMat, this.BIRD_COUNT);
    this.birdWingsR = new THREE.InstancedMesh(this.birdGeos.rightWing, this.birdMat, this.BIRD_COUNT);
    [this.birdBodies, this.birdWingsL, this.birdWingsR].forEach((im) => {
      im.frustumCulled = false;
      this.group.add(im);
    });

    for (let i = 0; i < this.BIRD_COUNT; i++) {
      const a = (i / this.BIRD_COUNT) * Math.PI * 2;
      const flockCluster = Math.floor(i / 8);
      this.birds.push({
        homeX: 0,
        homeZ: 0,
        biome: 'forest',
        altitude: 44 + (i % 7) * 24 + ((i * 19) % 35),
        orbitRadius: 48 + (i % 8) * 14 + flockCluster * 16,
        angle: a,
        angularSpeed: (0.14 + ((i * 7) % 13) * 0.012) * (i % 2 === 0 ? 1 : -1),
        flapPhase: (i * 1.13) % (Math.PI * 2),
        flapFreq: 4.5 + ((i * 11) % 10) * 0.3,
        scale: 0.9 + ((i * 5) % 10) * 0.11,
        bank: 0.18 + ((i * 3) % 7) * 0.025,
        active: false,
      });
      this._tmpColor.set('#e2e8f0');
      this.birdBodies.setColorAt(i, this._tmpColor);
      this.birdWingsL.setColorAt(i, this._tmpColor);
      this.birdWingsR.setColorAt(i, this._tmpColor);
    }

    // 2. Marine Wildlife: Ocean Sharks, Dolphins, Great Whales, Fish Schools
    this.sharkGeo = buildSharkGeometry();
    this.dolphinGeo = buildDolphinGeometry();
    this.whaleGeo = buildWhaleGeometry();
    this.fishGeo = buildFishGeometry();
    this.spoutGeo = new THREE.ConeGeometry(0.85, 6.2, 6);
    this.spoutGeo.translate(0, 3.1, 0);

    this.sharkMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.22 });
    this.dolphinMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.22, metalness: 0.28 });
    this.whaleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.32, metalness: 0.2 });
    this.fishMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.22, metalness: 0.62 });
    this.spoutMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    this.sharkInst = new THREE.InstancedMesh(this.sharkGeo, this.sharkMat, this.SHARK_COUNT);
    this.dolphinInst = new THREE.InstancedMesh(this.dolphinGeo, this.dolphinMat, this.DOLPHIN_COUNT);
    this.whaleInst = new THREE.InstancedMesh(this.whaleGeo, this.whaleMat, this.WHALE_COUNT);
    this.spoutInst = new THREE.InstancedMesh(this.spoutGeo, this.spoutMat, this.WHALE_COUNT);
    this.fishInst = new THREE.InstancedMesh(this.fishGeo, this.fishMat, this.FISH_COUNT);

    [this.sharkInst, this.dolphinInst, this.whaleInst, this.spoutInst, this.fishInst].forEach((im) => {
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

    const fishColors = ['#38bdf8', '#f59e0b', '#fb7185', '#34d399', '#e2e8f0'];
    for (let i = 0; i < this.FISH_COUNT; i++) {
      const sIdx = Math.floor(i / this.FISH_PER_SCHOOL);
      const ang = (i % this.FISH_PER_SCHOOL) * 2.39996;
      const rad = 2.0 + ((i % this.FISH_PER_SCHOOL) / this.FISH_PER_SCHOOL) * 7.5;
      this.fishList.push({
        schoolIdx: sIdx,
        ox: Math.cos(ang) * rad,
        oz: Math.sin(ang) * rad,
        depth: 0.5 + (i % 5) * 0.24,
        phase: i * 0.73,
        scale: 0.75 + (i % 4) * 0.18,
      });
      this._tmpColor.set(fishColors[i % fishColors.length]);
      this.fishInst.setColorAt(i, this._tmpColor);
      this.fishInst.setMatrixAt(i, this._zeroMat);
    }
    if (this.fishInst.instanceColor) this.fishInst.instanceColor.needsUpdate = true;

    // 3. Multi-Biome Terrestrial Wildlife (simultaneous per-species coexistence!)
    this.deerGeo = buildQuadrupedBodyGeometry('deer');
    this.camelGeo = buildQuadrupedBodyGeometry('camel');
    this.giraffeGeo = buildQuadrupedBodyGeometry('giraffe');
    this.bearGeo = buildQuadrupedBodyGeometry('bear');
    this.legGeo = buildSculptedLegGeometry();

    // Neutral white base materials tinted per instance so multiple biomes & species render simultaneously
    this.landMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0.02 });
    this.legMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0.02 });

    this.deerMesh = new THREE.InstancedMesh(this.deerGeo, this.landMat, this.LAND_COUNT);
    this.camelMesh = new THREE.InstancedMesh(this.camelGeo, this.landMat, this.LAND_COUNT);
    this.giraffeMesh = new THREE.InstancedMesh(this.giraffeGeo, this.landMat, this.LAND_COUNT);
    this.bearMesh = new THREE.InstancedMesh(this.bearGeo, this.landMat, this.LAND_COUNT);
    this.legInst = new THREE.InstancedMesh(this.legGeo, this.legMat, this.LAND_COUNT * 4);

    [this.deerMesh, this.camelMesh, this.giraffeMesh, this.bearMesh, this.legInst].forEach((m) => {
      m.frustumCulled = false;
      this.group.add(m);
    });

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
        speed: 2.0 + (i % 5) * 0.42,
        walkPhase: i * 0.83,
        grazeTimer: 1.5 + (i % 6) * 0.7,
        scale: 0.88 + (i % 5) * 0.07,
        coatTint: new THREE.Color('#9c6b43'),
        legTint: new THREE.Color('#704c2f'),
        active: false,
      });
      this._tmpColor.set('#9c6b43');
      this.deerMesh.setColorAt(i, this._tmpColor);
      this.camelMesh.setColorAt(i, this._tmpColor);
      this.giraffeMesh.setColorAt(i, this._tmpColor);
      this.bearMesh.setColorAt(i, this._tmpColor);
      this.deerMesh.setMatrixAt(i, this._zeroMat);
      this.camelMesh.setMatrixAt(i, this._zeroMat);
      this.giraffeMesh.setMatrixAt(i, this._zeroMat);
      this.bearMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let l = 0; l < this.LAND_COUNT * 4; l++) {
      this._tmpColor.set('#704c2f');
      this.legInst.setColorAt(l, this._tmpColor);
      this.legInst.setMatrixAt(l, this._zeroMat);
    }
    [
      this.birdBodies,
      this.birdWingsL,
      this.birdWingsR,
      this.deerMesh,
      this.camelMesh,
      this.giraffeMesh,
      this.bearMesh,
      this.legInst,
    ].forEach((mesh) => {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }

  public getStats(): WildlifeStats {
    return { ...this.stats };
  }

  /**
   * Core geographic boundary validator: checks biome match, urban exclusion perimeters,
   * wilderness monument clearances, water depth (marine), and dry-land/slope constraints (land).
   */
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

    // Check hub exclusion perimeters at the animal's exact (x, z) coordinates
    if (rule.urbanExclusionRadius > 0) {
      const nearestHub = ctx.getNearestHubAt(x, z);
      const hubId = nearestHub.dest.id;
      if (URBAN_HUB_IDS.has(hubId)) {
        if (nearestHub.distance < rule.urbanExclusionRadius) {
          return false;
        }
      } else {
        const plazaRadius = WILDERNESS_PLAZA_RADIUS[hubId] ?? 0;
        if (plazaRadius > 0 && nearestHub.distance < plazaRadius) {
          return false;
        }
      }
    }

    if (rule.domain === 'marine') {
      if (!ctx.hasWater) return false;
      const depth = ctx.waterLevel - ctx.getGroundHeightAt(x, z);
      return depth >= (rule.minWaterDepth ?? 1.0);
    }

    if (rule.domain === 'land') {
      // 4-point 52m perimeter check ensures wild animals NEVER wander onto suburban streets or residential walls!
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

      const h = ctx.getGroundHeightAt(x, z);
      if (ctx.hasWater && h <= ctx.waterLevel + 1.25) return false;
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

  private steerMarineAgent(
    agent: MarineAgent,
    idx: number,
    ctx: WildlifeUpdateContext,
    maxDistFromPlayer: number,
    spawnMinR: number,
    spawnMaxR: number
  ): boolean {
    const rule = WILDLIFE_HABITAT_RULES[agent.species];
    const px = ctx.playerPos.x;
    const pz = ctx.playerPos.z;

    // Recycle out-of-range or inactive marine agents onto validated ocean coordinates
    if (!agent.active || Math.hypot(agent.x - px, agent.z - pz) > maxDistFromPlayer) {
      agent.active = false;
      for (let attempt = 0; attempt < 6; attempt++) {
        const ang = (idx * 2.39996 + attempt * 1.0472 + ctx.elapsed * 0.04) % (Math.PI * 2);
        const dist = spawnMinR + (((idx * 7 + attempt * 13) % 17) / 17) * (spawnMaxR - spawnMinR);
        const sx = px + Math.cos(ang) * dist;
        const sz = pz + Math.sin(ang) * dist;
        if (this.isPointInsideHabitat(agent.species, sx, sz, ctx, false)) {
          agent.x = sx;
          agent.z = sz;
          agent.homeX = sx;
          agent.homeZ = sz;
          agent.heading = ang + Math.PI * 0.5;
          agent.targetHeading = agent.heading;
          agent.active = true;
          break;
        }
      }
    }

    if (!agent.active) return false;

    // Gentle wandering patrol curve
    agent.targetHeading += Math.sin(ctx.elapsed * 0.35 + agent.phase) * 0.24 * ctx.dt;

    // Look-ahead geographic boundary containment (shoreline, shallow shoals, urban harbours, territory edge)
    const lookDist = rule.lookAheadDistance;
    const probeX = agent.x + Math.sin(agent.heading) * lookDist;
    const probeZ = agent.z + Math.cos(agent.heading) * lookDist;
    const distFromHome = Math.hypot(agent.x - agent.homeX, agent.z - agent.homeZ);

    if (
      distFromHome > rule.territoryRadius ||
      !this.isPointInsideHabitat(agent.species, probeX, probeZ, ctx, false)
    ) {
      // Smoothly steer back toward validated home ocean interior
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
      // Never step across coastline or biome boundary; pivot inward immediately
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

    const { elapsed, dt, playerPos, waterLevel, hasWater } = ctx;
    const px = playerPos.x;
    const pz = playerPos.z;

    let birdActive = 0;
    let sharkActive = 0;
    let dolphinActive = 0;
    let whaleActive = 0;
    let fishActive = 0;
    let deerCount = 0;
    let camelCount = 0;
    let giraffeCount = 0;
    let bearCount = 0;

    // ==================== 1. BIOME-ADAPTED SKY BIRDS ====================
    let birdColorsDirty = false;
    for (let i = 0; i < this.BIRD_COUNT; i++) {
      const b = this.birds[i];
      if (!b.active || Math.hypot(b.homeX - px, b.homeZ - pz) > 920) {
        const ang = (i * 1.61803 + elapsed * 0.02) % (Math.PI * 2);
        const dist = 110 + (i % 7) * 72;
        b.homeX = px + Math.cos(ang) * dist;
        b.homeZ = pz + Math.sin(ang) * dist;
        b.biome = ctx.sampleBiomeAt(b.homeX, b.homeZ);
        b.active = true;
        this._tmpColor.set(resolveBirdColor(b.biome, i));
        this.birdBodies.setColorAt(i, this._tmpColor);
        this.birdWingsL.setColorAt(i, this._tmpColor);
        this.birdWingsR.setColorAt(i, this._tmpColor);
        birdColorsDirty = true;
      }

      b.angle += b.angularSpeed * dt;
      const bx = b.homeX + Math.cos(b.angle) * b.orbitRadius;
      const bz = b.homeZ + Math.sin(b.angle) * b.orbitRadius;
      const groundHere = ctx.getGroundHeightAt(bx, bz);
      const by = Math.max(groundHere + 26, waterLevel + 24, b.altitude + Math.sin(elapsed * 0.65 + b.flapPhase) * 8);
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
    this.birdWingsL.instanceMatrix.needsUpdate = true;
    this.birdWingsR.instanceMatrix.needsUpdate = true;
    if (birdColorsDirty) {
      if (this.birdBodies.instanceColor) this.birdBodies.instanceColor.needsUpdate = true;
      if (this.birdWingsL.instanceColor) this.birdWingsL.instanceColor.needsUpdate = true;
      if (this.birdWingsR.instanceColor) this.birdWingsR.instanceColor.needsUpdate = true;
    }

    // ==================== 2. OCEAN SHARKS, DOLPHINS, WHALES & FISH ====================
    const showMarine = hasWater && playerPos.y < 860;
    this.sharkInst.visible = showMarine;
    this.dolphinInst.visible = showMarine;
    this.whaleInst.visible = showMarine;
    this.spoutInst.visible = showMarine;
    this.fishInst.visible = showMarine && playerPos.y < 340;

    if (showMarine) {
      // 2A. Ocean Patrol Sharks (strictly confined to deep open ocean boundaries!)
      for (let i = 0; i < this.SHARK_COUNT; i++) {
        const s = this.sharks[i];
        if (!this.steerMarineAgent(s, i, ctx, 840, 85, 580)) {
          this.sharkInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        // Periodic shallow surface cruise so the iconic dorsal fin slices the ocean swells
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

      // 2B. Leaping Dolphins (ocean & outer bays, strictly water-depth bounded)
      for (let i = 0; i < this.DOLPHIN_COUNT; i++) {
        const d = this.dolphins[i];
        if (!this.steerMarineAgent(d, i + 40, ctx, 760, 75, 520)) {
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

      // 2C. Surfacing Great Whales (deep open ocean only)
      for (let i = 0; i < this.WHALE_COUNT; i++) {
        const w = this.whales[i];
        if (!this.steerMarineAgent(w, i + 90, ctx, 1080, 190, 720)) {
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

      // 2D. Fish Schools (anchored to validated water pockets with shoreline containment)
      if (this.fishInst.visible) {
        const fishRule = WILDLIFE_HABITAT_RULES.fish;
        for (let s = 0; s < this.FISH_SCHOOL_COUNT; s++) {
          const sc = this.fishSchools[s];
          if (!sc.active || Math.hypot(sc.x - px, sc.z - pz) > 360) {
            sc.active = false;
            for (let attempt = 0; attempt < 5; attempt++) {
              const ang = (s * 1.87 + attempt * 1.25 + elapsed * 0.05) % (Math.PI * 2);
              const dist = 48 + ((s + attempt * 2) % 6) * 42;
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
          if (
            Math.hypot(sc.x - sc.homeX, sc.z - sc.homeZ) > fishRule.territoryRadius ||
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

    // ==================== 3. MULTI-BIOME TERRESTRIAL WILDLIFE ====================
    const showLand = playerPos.y < 600;
    this.deerMesh.visible = showLand;
    this.camelMesh.visible = showLand;
    this.giraffeMesh.visible = showLand;
    this.bearMesh.visible = showLand;
    this.legInst.visible = showLand;

    if (showLand) {
      let legIdx = 0;
      let landColorsDirty = false;

      for (let i = 0; i < this.LAND_COUNT; i++) {
        const a = this.landAnimals[i];

        // Recycle inactive or far-away terrestrial animals by sampling the exact biome at candidate world coordinates
        if (!a.active || Math.hypot(a.x - px, a.z - pz) > 470) {
          a.active = false;
          for (let attempt = 0; attempt < 6; attempt++) {
            const ang = (i * 2.39996 + attempt * 1.0472 + elapsed * 0.03) % (Math.PI * 2);
            const dist = 58 + (((i * 5 + attempt * 11) % 13) / 13) * 340;
            const cx = px + Math.cos(ang) * dist;
            const cz = pz + Math.sin(ang) * dist;

            const candidateBiome = ctx.sampleBiomeAt(cx, cz);
            const candidateSpecies = resolveLandSpeciesForBiome(candidateBiome);
            if (!candidateSpecies) continue;

            if (this.isPointInsideHabitat(candidateSpecies, cx, cz, ctx, true)) {
              a.species = candidateSpecies;
              a.biome = candidateBiome;
              a.x = cx;
              a.z = cz;
              a.homeX = cx;
              a.homeZ = cz;
              a.heading = (ang + Math.PI * 0.65) % (Math.PI * 2);
              a.targetHeading = a.heading;
              a.active = true;
              a.coatTint.set(resolveCoatColor(candidateSpecies, candidateBiome, i));
              a.legTint.copy(a.coatTint).multiplyScalar(0.76);
              landColorsDirty = true;
              break;
            }
          }
        }

        if (!a.active) {
          this.deerMesh.setMatrixAt(i, this._zeroMat);
          this.camelMesh.setMatrixAt(i, this._zeroMat);
          this.giraffeMesh.setMatrixAt(i, this._zeroMat);
          this.bearMesh.setMatrixAt(i, this._zeroMat);
          for (let l = 0; l < 4; l++) this.legInst.setMatrixAt(legIdx++, this._zeroMat);
          continue;
        }

        const rule = WILDLIFE_HABITAT_RULES[a.species];

        // Grazing & wandering state machine with proactive geographic boundary steering
        a.grazeTimer -= dt;
        if (a.grazeTimer <= 0) {
          a.grazeTimer = 2.6 + ((i * 1.7) % 5.2);
          a.targetHeading = a.heading + Math.sin(elapsed + i * 3.1) * 1.35;
        }
        const grazing = a.grazeTimer < 1.45;

        if (!grazing) {
          const distFromHome = Math.hypot(a.x - a.homeX, a.z - a.homeZ);
          const lookX = a.x + Math.sin(a.heading) * rule.lookAheadDistance;
          const lookZ = a.z + Math.cos(a.heading) * rule.lookAheadDistance;

          if (
            distFromHome > rule.territoryRadius ||
            !this.isPointInsideHabitat(a.species, lookX, lookZ, ctx, true)
          ) {
            // Smoothly steer back toward the interior of its validated biome territory
            a.targetHeading = Math.atan2(a.homeX - a.x, a.homeZ - a.z);
          }

          const turnDelta = wrapAngleDiff(a.targetHeading, a.heading);
          a.heading += turnDelta * Math.min(1, dt * 2.4);

          const nx = a.x + Math.sin(a.heading) * a.speed * dt;
          const nz = a.z + Math.cos(a.heading) * a.speed * dt;
          if (this.isPointInsideHabitat(a.species, nx, nz, ctx, true)) {
            a.x = nx;
            a.z = nz;
            a.walkPhase += a.speed * dt * 3.0;
          } else {
            // Hard boundary guard: never cross biome edge, cliff, water, or urban perimeter
            a.targetHeading = Math.atan2(a.homeX - a.x, a.homeZ - a.z);
            a.heading = a.targetHeading;
          }
        }

        // Final integrity check in case water level changed dynamically
        if (!this.isPointInsideHabitat(a.species, a.x, a.z, ctx, false)) {
          a.active = false;
          this.deerMesh.setMatrixAt(i, this._zeroMat);
          this.camelMesh.setMatrixAt(i, this._zeroMat);
          this.giraffeMesh.setMatrixAt(i, this._zeroMat);
          this.bearMesh.setMatrixAt(i, this._zeroMat);
          for (let l = 0; l < 4; l++) this.legInst.setMatrixAt(legIdx++, this._zeroMat);
          continue;
        }

        const gy = ctx.getGroundHeightAt(a.x, a.z);
        const bob = grazing ? -0.025 : Math.abs(Math.sin(a.walkPhase)) * 0.055;
        this._dummy.position.set(a.x, gy + bob * a.scale, a.z);
        this._dummy.rotation.set(0, a.heading, 0, 'YXZ');
        this._dummy.scale.setScalar(a.scale);
        this._dummy.updateMatrix();

        // Populate ONLY the instanced mesh matching this agent's species; zero the other 3
        this.deerMesh.setMatrixAt(i, a.species === 'deer' ? this._dummy.matrix : this._zeroMat);
        this.camelMesh.setMatrixAt(i, a.species === 'camel' ? this._dummy.matrix : this._zeroMat);
        this.giraffeMesh.setMatrixAt(i, a.species === 'giraffe' ? this._dummy.matrix : this._zeroMat);
        this.bearMesh.setMatrixAt(i, a.species === 'bear' ? this._dummy.matrix : this._zeroMat);

        if (a.species === 'deer') {
          this.deerMesh.setColorAt(i, a.coatTint);
          deerCount++;
        } else if (a.species === 'camel') {
          this.camelMesh.setColorAt(i, a.coatTint);
          camelCount++;
        } else if (a.species === 'giraffe') {
          this.giraffeMesh.setColorAt(i, a.coatTint);
          giraffeCount++;
        } else {
          this.bearMesh.setColorAt(i, a.coatTint);
          bearCount++;
        }

        // Socketed 4-leg articulated gait locked to exact species hip/shoulder coordinates
        const rig = SPECIES_RIG_SPEC[a.species];
        const sinH = Math.sin(a.heading);
        const cosH = Math.cos(a.heading);
        const legOffsets: readonly [number, number, number][] = [
          [-rig.legXOff, rig.frontZOff, 0],
          [rig.legXOff, rig.frontZOff, Math.PI],
          [-rig.legXOff, rig.rearZOff, Math.PI],
          [rig.legXOff, rig.rearZOff, 0],
        ];
        for (const [lx, lz, ph] of legOffsets) {
          const swing = grazing ? 0 : Math.sin(a.walkPhase + ph) * 0.38;
          const wx = a.x + (lx * cosH + lz * sinH) * a.scale;
          const wz = a.z + (-lx * sinH + lz * cosH) * a.scale;
          this._legDummy.position.set(wx, gy + (rig.hipY + bob) * a.scale, wz);
          this._legDummy.rotation.set(swing, a.heading, 0, 'YXZ');
          this._legDummy.scale.set(a.scale, rig.legScaleY * a.scale, a.scale);
          this._legDummy.updateMatrix();
          this.legInst.setMatrixAt(legIdx, this._legDummy.matrix);
          this.legInst.setColorAt(legIdx, a.legTint);
          legIdx++;
        }
      }

      this.deerMesh.instanceMatrix.needsUpdate = true;
      this.camelMesh.instanceMatrix.needsUpdate = true;
      this.giraffeMesh.instanceMatrix.needsUpdate = true;
      this.bearMesh.instanceMatrix.needsUpdate = true;
      this.legInst.instanceMatrix.needsUpdate = true;

      if (landColorsDirty) {
        if (this.deerMesh.instanceColor) this.deerMesh.instanceColor.needsUpdate = true;
        if (this.camelMesh.instanceColor) this.camelMesh.instanceColor.needsUpdate = true;
        if (this.giraffeMesh.instanceColor) this.giraffeMesh.instanceColor.needsUpdate = true;
        if (this.bearMesh.instanceColor) this.bearMesh.instanceColor.needsUpdate = true;
        if (this.legInst.instanceColor) this.legInst.instanceColor.needsUpdate = true;
      }
    }

    const activeTotal =
      birdActive + sharkActive + dolphinActive + whaleActive + fishActive + deerCount + camelCount + giraffeCount + bearCount;
    this.activeCount = activeTotal;
    this.stats.activeTotal = activeTotal;
    this.stats.sharks = sharkActive;
    this.stats.dolphins = dolphinActive;
    this.stats.whales = whaleActive;
    this.stats.fish = fishActive;
    this.stats.deer = deerCount;
    this.stats.camels = camelCount;
    this.stats.giraffes = giraffeCount;
    this.stats.bears = bearCount;
    this.stats.birds = birdActive;
  }

  public dispose(): void {
    this.birdGeos.body.dispose();
    this.birdGeos.leftWing.dispose();
    this.birdGeos.rightWing.dispose();
    this.birdMat.dispose();
    this.sharkGeo.dispose();
    this.dolphinGeo.dispose();
    this.whaleGeo.dispose();
    this.fishGeo.dispose();
    this.spoutGeo.dispose();
    this.sharkMat.dispose();
    this.dolphinMat.dispose();
    this.whaleMat.dispose();
    this.fishMat.dispose();
    this.spoutMat.dispose();
    this.deerGeo.dispose();
    this.camelGeo.dispose();
    this.giraffeGeo.dispose();
    this.bearGeo.dispose();
    this.legGeo.dispose();
    this.landMat.dispose();
    this.legMat.dispose();
  }
}

export function createWildlifeSystem(): WildlifeSystemHandle {
  return new WildlifeManager();
}

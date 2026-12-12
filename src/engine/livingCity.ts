import * as THREE from 'three';
import { getCitySchedule } from './worldSystems';
import type { CrowdMoodCounts, DestinationId } from '../types';
import { type BridgeElevationProfile, evaluateBridgeElevation } from './architecture';
import { safeMergeGeometries } from './organicGeometry';
import type { GrabbableEntitySpec } from './godModeEffects';
import type { CrowdAgentView, CrowdSocialState } from './proceduralCrowdBehavior';

export interface NearestNpcSnapshot {
  npcId: number;
  localX: number;
  localY: number;
  localZ: number;
  distance: number;
  mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting';
  archetype: 'business' | 'leisure';
  wasBumped: boolean;
}

export interface LivingCityHandle {
  group: THREE.Group;
  carCount: number;
  pedestrianCount: number;
  moodCounts: CrowdMoodCounts;
  crowdAgents: CrowdAgentView[];
  update: (
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    crowdDriven?: boolean
  ) => void;
  getNearestNpc: (playerLocalPos: THREE.Vector3, maxDist?: number) => NearestNpcSnapshot | null;
  setConversingNpc: (npcId: number | null, playerLocalPos?: THREE.Vector3) => void;
  setNpcMood: (npcId: number, mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting') => void;
  syncPedMoodVisual: (npcId: number, mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting') => void;
  hijackNearestEntity: (
    localOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number
  ) => GrabbableEntitySpec | null;
  triggerPanic: (localX: number, localZ: number, radius: number) => void;
  restoreAllHijacked: () => void;
  dispose: () => void;
}

export interface RoadLaneSpec {
  axis: 'x' | 'z';
  center: number;
  min: number;
  max: number;
  y?: number;
  /** Continuous bridge deck + approach ramp profile so traffic drives seamlessly UP & OVER bridges! */
  bridgeProfile?: BridgeElevationProfile;
}

export interface ParkZoneRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface ObstacleRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ParkingSpotSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  roadAxis: 'x' | 'z';
  roadCoord: number;
  entryX: number;
  entryZ: number;
  rampX?: number;
  rampY?: number;
  rampZ?: number;
  isGarage?: boolean;
  venue?: string;
}

export interface LivingCityExtras {
  obstacles?: ObstacleRect[];
  parkingSpots?: ParkingSpotSpec[];
  beachZones?: Array<{ x: number; z: number; w: number; d: number }>;
  buildingEntrances?: Array<{ x: number; z: number; y?: number; yaw?: number; label?: string; kind?: string; activity?: StreetActivity }>;
}

type PedMood = 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting';
type PedArchetype = 'business' | 'leisure';
type PedMode = 'walk' | 'stationary' | 'angry-bump' | 'walking-to-car' | 'walking-to-building' | 'inside-building' | 'leaving-building' | 'in-car';
type StreetActivity = 'phone' | 'photo' | 'coffee' | 'map' | 'pointing' | 'stretch' | 'window-shopping' | 'calling' | 'bag-carry' | 'none';
type VehicleState = 'driving' | 'turning-in' | 'parked' | 'pulling-out';

interface VehicleAgent {
  state: VehicleState;
  axis: 'x' | 'z';
  roadCenter: number;
  laneKey: string;
  laneCoord: number;
  pos: number;
  minBound: number;
  maxBound: number;
  maxSpeed: number;
  currentSpeed: number;
  dir: 1 | -1;
  baseY: number;
  yHeight: number;
  pitch: number;
  yaw: number;
  worldX: number;
  worldZ: number;
  bridgeProfile?: BridgeElevationProfile;
  length: number;
  width: number;
  height: number;
  kind: 'sedan' | 'suv' | 'bus' | 'truck';
  // Parking & Driver lifecycle
  parkSpotIdx: number;
  parkTimer: number;
  parkCooldown: number;
  maneuverT: number;
  maneuverDur: number;
  startX: number;
  startY: number;
  startZ: number;
  startYaw: number;
  driverPedIdx: number;
  waitingPedIdx: number;
  braking: boolean;
  hijacked?: boolean;
  paintHex?: string;
}

interface PedestrianAgent extends CrowdAgentView {
  id: number;
  mode: PedMode;
  baseMood: PedMood;
  archetype: PedArchetype;
  mood: PedMood;
  axis: 'x' | 'z';
  sidewalkCoord: number;
  lateralOffset: number;
  pos: number;
  x: number;
  y: number;
  z: number;
  fixedX: number;
  fixedZ: number;
  fixedYaw: number;
  yaw: number;
  minBound: number;
  maxBound: number;
  speed: number;
  dir: 1 | -1;
  phase: number;
  scale: number;
  landmarkLookPhase: number;
  // Social bumping & car boarding
  bumpTimer: number;
  bumpCooldown: number;
  bumpPartnerIdx: number;
  targetCarIdx: number;
  buildingTargetIdx: number;
  buildingCooldown: number;
  isBeachgoer?: boolean;
  crowdState?: CrowdSocialState;
  crowdGroupId?: number;
  crowdMoving?: boolean;
  crowdLookX?: number;
  crowdLookZ?: number;
  crowdSpeaking?: boolean;
  crowdDensityPace?: number;
  hijacked?: boolean;
  shirtHex?: string;
  panicTimer?: number;
  panicAwayX?: number;
  panicAwayZ?: number;
  streetActivity?: StreetActivity;
}

function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Splits any ground-level road lane cleanly around park rectangles so NO asphalt
 * or car EVER drives through Central Park, Hyde Park, or any green park meadow.
 */
export function clipRoadSpecsOutsideParks(
  roads: RoadLaneSpec[],
  parks: ParkZoneRect[]
): RoadLaneSpec[] {
  const result: RoadLaneSpec[] = [];

  for (const road of roads) {
    if ((road.y ?? 0) > 2 || road.bridgeProfile || parks.length === 0) {
      result.push(road);
      continue;
    }

    let segments: Array<{ min: number; max: number }> = [{ min: road.min, max: road.max }];

    for (const p of parks) {
      const margin = 13;
      const crossMin = (road.axis === 'z' ? p.x - p.w * 0.5 : p.z - p.d * 0.5) - margin;
      const crossMax = (road.axis === 'z' ? p.x + p.w * 0.5 : p.z + p.d * 0.5) + margin;

      if (road.center < crossMin || road.center > crossMax) continue;

      const alongMin = (road.axis === 'z' ? p.z - p.d * 0.5 : p.x - p.w * 0.5) - margin;
      const alongMax = (road.axis === 'z' ? p.z + p.d * 0.5 : p.x + p.w * 0.5) + margin;

      const nextSegments: Array<{ min: number; max: number }> = [];
      for (const seg of segments) {
        if (seg.max <= alongMin || seg.min >= alongMax) {
          nextSegments.push(seg);
        } else {
          if (seg.min < alongMin - 32) {
            nextSegments.push({ min: seg.min, max: alongMin });
          }
          if (seg.max > alongMax + 32) {
            nextSegments.push({ min: alongMax, max: seg.max });
          }
        }
      }
      segments = nextSegments;
    }

    for (const seg of segments) {
      if (seg.max - seg.min >= 34) {
        result.push({
          axis: road.axis,
          center: road.center,
          min: seg.min,
          max: seg.max,
          y: road.y,
        });
      }
    }
  }

  return result;
}

/**
 * Builds sleek aerodynamic multi-part vehicle chassis geometry normalized to exact Y in [0..1]
 * (y = 0 bottom of rocker skirts/bumpers, y = 1.0 top of beltline) so cabins seat 100% flush with ZERO floating gap!
 */
export function buildSculptedChassisGeo(): THREE.BufferGeometry {
  const profile = new THREE.Shape();
  // Exact bottom at y = 0.0, top of beltline at y = 0.92..1.0
  profile.moveTo(-0.48, 0.02);
  profile.lineTo(0.47, 0.02);
  profile.lineTo(0.5, 0.24);
  profile.lineTo(0.47, 0.62);
  profile.lineTo(0.32, 0.84);
  profile.lineTo(0.16, 0.98);
  profile.lineTo(-0.28, 1.0);
  profile.lineTo(-0.45, 0.88);
  profile.lineTo(-0.5, 0.58);
  profile.lineTo(-0.5, 0.16);
  profile.closePath();

  const body = new THREE.ExtrudeGeometry(profile, {
    depth: 0.84,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 4,
  });
  body.translate(0, 0, -0.42);
  // Rotate so profile X (length) aligns with +Z forward and extrude depth aligns with X width
  body.rotateY(-Math.PI / 2);

  // Sculpted front bumper splitter, recessed radiator grille bar, rear bumper & flared wheel-arch skirts
  const frontLip = new THREE.BoxGeometry(0.95, 0.24, 0.12);
  frontLip.translate(0, 0.14, 0.46);

  const rearDiffuser = new THREE.BoxGeometry(0.95, 0.28, 0.11);
  rearDiffuser.translate(0, 0.16, -0.47);

  const leftFender = new THREE.BoxGeometry(0.08, 0.34, 0.88);
  leftFender.translate(-0.46, 0.38, 0);
  const rightFender = new THREE.BoxGeometry(0.08, 0.34, 0.88);
  rightFender.translate(0.46, 0.38, 0);

  // Wheel-arch lips and rocker trim add readable body transitions around the wheel wells.
  const details: THREE.BufferGeometry[] = [body, frontLip, rearDiffuser, leftFender, rightFender];
  for (const side of [-1, 1]) {
    for (const z of [-0.29, 0.29]) {
      const arch = new THREE.TorusGeometry(0.255, 0.035, 6, 18, Math.PI);
      arch.rotateZ(Math.PI);
      arch.rotateY(Math.PI / 2);
      arch.scale(1, 1.08, 1);
      arch.translate(side * 0.475, 0.34, z);
      details.push(arch);
    }
    const rocker = new THREE.BoxGeometry(0.075, 0.10, 0.58);
    rocker.translate(side * 0.48, 0.12, 0);
    details.push(rocker);
    for (const z of [-0.24, 0.24]) {
      const archBolt = new THREE.CylinderGeometry(0.018, 0.018, 0.018, 8);
      archBolt.rotateZ(Math.PI / 2);
      archBolt.translate(side * 0.49, 0.34, z);
      details.push(archBolt);
    }
  }
  // Front grille bars are physical geometry, not a flat dark rectangle.
  for (let y = 0; y < 4; y++) {
    const grilleBar = new THREE.BoxGeometry(0.38, 0.018, 0.025);
    grilleBar.translate(0, 0.27 + y * 0.055, 0.525);
    details.push(grilleBar);
  }

  // Pressed-metal hood character lines catch highlights and break up the
  // otherwise broad, featureless bonnet on every vehicle body.
  for (const side of [-1, 1]) {
    const hoodCrease = new THREE.BoxGeometry(0.018, 0.014, 0.34);
    hoodCrease.rotateX(-0.08);
    hoodCrease.translate(side * 0.29, 0.82, 0.27);
    details.push(hoodCrease);

    // Raised door shut-lines and handles are modeled into the body silhouette.
    // They remain part of the single instanced chassis draw call.
    const frontDoorSeam = new THREE.BoxGeometry(0.012, 0.43, 0.018);
    frontDoorSeam.translate(side * 0.492, 0.48, 0.035);
    details.push(frontDoorSeam);
    const rearDoorSeam = new THREE.BoxGeometry(0.012, 0.38, 0.018);
    rearDoorSeam.translate(side * 0.492, 0.46, -0.235);
    details.push(rearDoorSeam);

    const frontHandle = new THREE.BoxGeometry(0.018, 0.035, 0.105);
    frontHandle.translate(side * 0.505, 0.59, 0.12);
    details.push(frontHandle);
    const rearHandle = new THREE.BoxGeometry(0.018, 0.035, 0.095);
    rearHandle.translate(side * 0.505, 0.57, -0.14);
    details.push(rearHandle);

    // A lower pressed sill and shoulder crease give the side panels more depth.
    const shoulderCrease = new THREE.BoxGeometry(0.018, 0.022, 0.58);
    shoulderCrease.translate(side * 0.493, 0.39, 0);
    details.push(shoulderCrease);
    const lowerSill = new THREE.BoxGeometry(0.022, 0.035, 0.48);
    lowerSill.translate(side * 0.493, 0.19, 0);
    details.push(lowerSill);
  }

  // A recessed-looking plate surround and rear deck lip finish the front/rear ends.
  const frontPlate = new THREE.BoxGeometry(0.30, 0.105, 0.018);
  frontPlate.translate(0, 0.19, 0.535);
  const rearPlate = new THREE.BoxGeometry(0.28, 0.095, 0.018);
  rearPlate.translate(0, 0.27, -0.535);
  const rearDeckLip = new THREE.BoxGeometry(0.72, 0.035, 0.055);
  rearDeckLip.translate(0, 0.79, -0.43);
  details.push(frontPlate, rearPlate, rearDeckLip);

  const merged = safeMergeGeometries(details);
  details.forEach((p) => p.dispose());
  return merged;
}

/**
 * Builds aerodynamic sloped greenhouse cabin normalized to Y in [-0.08..0.96] so its base tucks
 * seamlessly INSIDE the chassis beltline (ZERO floating air gap from screenshot 194655!).
 */
export function buildSculptedCabinGeo(): THREE.BufferGeometry {
  const roofProfile = new THREE.Shape();
  roofProfile.moveTo(-0.48, -0.08);
  roofProfile.lineTo(0.47, -0.08);
  roofProfile.lineTo(0.24, 0.94);
  roofProfile.lineTo(-0.28, 0.94);
  roofProfile.closePath();

  const greenhouse = new THREE.ExtrudeGeometry(roofProfile, {
    depth: 0.78,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.038,
    bevelSegments: 2,
  });
  greenhouse.translate(0, 0, -0.39);
  greenhouse.rotateY(-Math.PI / 2);

  // Side wing mirrors tucked right along the A-pillar door beltline
  const mirrorL = new THREE.BoxGeometry(0.14, 0.14, 0.09);
  mirrorL.translate(-0.52, 0.14, 0.3);
  const mirrorR = new THREE.BoxGeometry(0.14, 0.14, 0.09);
  mirrorR.translate(0.52, 0.14, 0.3);

  const details: THREE.BufferGeometry[] = [greenhouse, mirrorL, mirrorR];
  // Slim A/B/C pillars, door beltline and side window divisions.
  for (const side of [-1, 1]) {
    for (const [x, y] of [[-0.43, 0.38], [-0.12, 0.43], [0.23, 0.42]] as const) {
      const pillar = new THREE.BoxGeometry(0.035, 0.82, 0.035);
      pillar.rotateZ(-0.20);
      pillar.translate(side * 0.405, y, x);
      details.push(pillar);
    }
    const belt = new THREE.BoxGeometry(0.025, 0.035, 0.72);
    belt.translate(side * 0.435, -0.015, 0);
    details.push(belt);
    const mirrorStem = new THREE.CylinderGeometry(0.018, 0.018, 0.12, 6);
    mirrorStem.rotateZ(Math.PI / 2);
    mirrorStem.translate(side * 0.52, 0.18, 0.3);
    details.push(mirrorStem);
  }
  const roofSeam = new THREE.BoxGeometry(0.72, 0.018, 0.018);
  roofSeam.translate(0, 0.91, 0);
  details.push(roofSeam);
  const merged = safeMergeGeometries(details);
  details.forEach((p) => p.dispose());
  return merged;
}

/**
 * Tinted glass panes for the existing shared car cabin. Side windows follow the roofline
 * and two sloped screens sit on the front/rear faces of the greenhouse.
 */
function buildVehicleGlassGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const windowPolygons: Array<Array<[number, number]>> = [
    [[0.27, 0.27], [0.18, 0.79], [-0.025, 0.79], [-0.07, 0.27]],
    [[-0.13, 0.27], [-0.105, 0.79], [-0.24, 0.79], [-0.32, 0.27]],
  ];

  for (const side of [-1, 1]) {
    for (const polygon of windowPolygons) {
      const shape = new THREE.Shape();
      polygon.forEach(([z, y], index) => {
        const x = side * z;
        if (index === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();
      const pane = new THREE.ShapeGeometry(shape);
      pane.rotateY(-side * Math.PI / 2);
      pane.translate(side * 0.407, 0, 0);
      parts.push(pane);
    }
  }

  const windscreen = new THREE.PlaneGeometry(0.69, 0.98);
  windscreen.rotateX(-0.22);
  windscreen.translate(0, 0.43, 0.355);
  parts.push(windscreen);

  const rearScreen = new THREE.PlaneGeometry(0.66, 0.86);
  rearScreen.rotateX(0.20);
  rearScreen.translate(0, 0.43, -0.365);
  parts.push(rearScreen);

  const merged = safeMergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return merged;
}

/** Small flush door pulls, duplicated to both sides of every existing vehicle body. */
function buildVehicleHandleGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const z of [-0.12, 0.18]) {
      const handle = new THREE.BoxGeometry(0.026, 0.032, 0.13);
      handle.translate(side * 0.452, 0.18, z);
      parts.push(handle);
      const recess = new THREE.BoxGeometry(0.018, 0.065, 0.18);
      recess.translate(side * 0.444, 0.18, z);
      parts.push(recess);
    }
  }
  const merged = safeMergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return merged;
}

/**
 * Dual lamp pair geometry (left + right headlight or taillight in 1 draw call per car!).
 */
export function buildDualLampGeo(): THREE.BufferGeometry {
  const left = new THREE.BoxGeometry(0.18, 0.14, 0.08);
  left.translate(-0.33, 0, 0);
  const right = new THREE.BoxGeometry(0.18, 0.14, 0.08);
  right.translate(0.33, 0, 0);
  const merged = safeMergeGeometries([left, right]);
  left.dispose();
  right.dispose();
  return merged;
}

/**
 * Builds articulated high-detail human parts:
 * - Sculpted torso with coat lapels, shirt placket/tie, pocket flaps, waist belt + buckle, collar & neck
 * - Detailed head with nose, jaw, brow & ears
 * - Multi-layered 3D sculpted hair with fringe bangs, side waves, back lock & root-to-tip vertex color shading
 * - Left arm with sleeve cuff & sculpted wristwatch (strap + bezel + dial), right arm with sleeve cuff
 * - Trouser leg with ankle cuff
 * - Separate sculpted shoe (sneaker/oxford with outsole, toe box & tongue) for distinct footwear coloring
 * - Sculpted hat (crown, ribbon band & visor/brim)
 */
function buildPedestrianGeometries() {
  const chest = new THREE.CylinderGeometry(0.195, 0.16, 0.42, 10);
  chest.scale(1.18, 1, 0.74);
  chest.translate(0, 0.08, 0);
  const waist = new THREE.CylinderGeometry(0.16, 0.175, 0.22, 10);
  waist.scale(1.12, 1, 0.74);
  waist.translate(0, -0.22, 0);
  const shoulders = new THREE.SphereGeometry(0.18, 10, 7);
  shoulders.scale(1.42, 0.52, 0.8);
  shoulders.translate(0, 0.25, 0);
  const collar = new THREE.CylinderGeometry(0.088, 0.12, 0.095, 8);
  collar.translate(0, 0.32, 0);
  // Everyday shirt details: a soft crew neckline, stitched hem and subtle chest pocket.
  const collarRim = new THREE.TorusGeometry(0.083, 0.014, 5, 12);
  collarRim.rotateX(Math.PI / 2);
  collarRim.translate(0, 0.285, 0.008);
  const shirtHem = new THREE.BoxGeometry(0.31, 0.018, 0.018);
  shirtHem.translate(0, -0.115, 0.124);
  const chestPocket = new THREE.BoxGeometry(0.085, 0.095, 0.018);
  chestPocket.translate(0.092, 0.17, 0.132);
  const pocketSeam = new THREE.BoxGeometry(0.072, 0.008, 0.008);
  pocketSeam.translate(0.092, 0.213, 0.145);
  const neck = new THREE.CylinderGeometry(0.056, 0.064, 0.1, 8);
  neck.translate(0, 0.39, 0);
  const torsoParts = [chest, waist, shoulders, collar, collarRim, shirtHem, chestPocket, pocketSeam, neck];
  const torso = safeMergeGeometries(torsoParts);
  torsoParts.forEach((p) => p.dispose());

  const cranium = new THREE.SphereGeometry(0.128, 12, 10);
  cranium.scale(0.92, 1.08, 0.98);
  const jaw = new THREE.SphereGeometry(0.092, 8, 6);
  jaw.scale(0.9, 0.78, 0.92);
  jaw.translate(0, -0.06, 0.025);
  const nose = new THREE.ConeGeometry(0.022, 0.048, 5);
  nose.rotateX(Math.PI * 0.45);
  nose.translate(0, -0.01, 0.13);
  const earL = new THREE.SphereGeometry(0.026, 6, 5);
  earL.scale(0.55, 1.1, 0.8);
  earL.translate(-0.118, -0.01, 0.0);
  const earR = new THREE.SphereGeometry(0.026, 6, 5);
  earR.scale(0.55, 1.1, 0.8);
  earR.translate(0.118, -0.01, 0.0);
  const headParts = [cranium, jaw, nose, earL, earR];
  const head = safeMergeGeometries(headParts);
  headParts.forEach((p) => p.dispose());

  // Distinct instanced eye whites, irises, brows and mouths keep faces readable
  // without baking dark markings into the variable skin-tone material.
  const eyeParts: THREE.BufferGeometry[] = [];
  const faceDetailParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const sclera = new THREE.SphereGeometry(0.018, 8, 6);
    sclera.scale(1.15, 0.72, 0.52);
    sclera.translate(side * 0.047, 0.018, 0.112);
    eyeParts.push(sclera);
    const iris = new THREE.SphereGeometry(0.009, 7, 5);
    iris.translate(side * 0.047, 0.017, 0.124);
    faceDetailParts.push(iris);
    const brow = new THREE.BoxGeometry(0.052, 0.009, 0.014);
    brow.translate(side * 0.048, 0.052, 0.108);
    faceDetailParts.push(brow);
  }
  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.026, -0.062, 0.114),
    new THREE.Vector3(0, -0.068, 0.123),
    new THREE.Vector3(0.026, -0.062, 0.114),
  ]);
  faceDetailParts.push(new THREE.TubeGeometry(mouthCurve, 5, 0.0045, 4, false));
  const eyes = safeMergeGeometries(eyeParts);
  const faceDetails = safeMergeGeometries(faceDetailParts);
  eyeParts.forEach((part) => part.dispose());
  faceDetailParts.forEach((part) => part.dispose());

  // Multi-layered sculpted 3D hair (crown volume, textured side locks, back flow, swept fringe bangs)
  const hairCrown = new THREE.SphereGeometry(0.138, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.64);
  hairCrown.scale(0.97, 1.06, 1.04);
  hairCrown.translate(0, 0.022, -0.01);
  const hairBack = new THREE.SphereGeometry(0.115, 8, 6);
  hairBack.scale(1.0, 0.96, 0.78);
  hairBack.translate(0, -0.025, -0.078);
  const hairSideL = new THREE.SphereGeometry(0.072, 7, 5);
  hairSideL.scale(0.58, 1.18, 0.95);
  hairSideL.translate(-0.105, 0.0, 0.012);
  const hairSideR = new THREE.SphereGeometry(0.072, 7, 5);
  hairSideR.scale(0.58, 1.18, 0.95);
  hairSideR.translate(0.105, 0.0, 0.012);
  const hairFringe = new THREE.BoxGeometry(0.17, 0.048, 0.065);
  hairFringe.rotateX(0.28);
  hairFringe.rotateZ(0.08);
  hairFringe.translate(0.01, 0.075, 0.102);
  const hairParts = [hairCrown, hairBack, hairSideL, hairSideR, hairFringe];
  const hair = safeMergeGeometries(hairParts);
  hairParts.forEach((p) => p.dispose());

  // Bake root-to-tip vertex color highlights into hair so hair colors have multi-tonal depth & sheen
  const hPos = hair.getAttribute('position') as THREE.BufferAttribute;
  const hColors = new Float32Array(hPos.count * 3);
  for (let i = 0; i < hPos.count; i++) {
    const hy = hPos.getY(i);
    const hz = hPos.getZ(i);
    const sheen = THREE.MathUtils.clamp((hy + 0.08) / 0.22 + hz * 0.8, 0.68, 1.18);
    hColors[i * 3] = sheen;
    hColors[i * 3 + 1] = sheen * 0.98;
    hColors[i * 3 + 2] = sheen * 0.95;
  }
  hair.setAttribute('color', new THREE.BufferAttribute(hColors, 3));

  // Left arm with sleeve cuff + sculpted wristwatch (strap + chronograph case/bezel)
  const upperArmL = new THREE.CylinderGeometry(0.056, 0.047, 0.29, 8);
  upperArmL.translate(0, -0.145, 0);
  const foreArmL = new THREE.CylinderGeometry(0.047, 0.037, 0.25, 8);
  foreArmL.translate(0, -0.395, 0.016);
  const shoulderCapL = new THREE.SphereGeometry(0.061, 8, 6);
  shoulderCapL.scale(1, 1.0, 0.86);
  shoulderCapL.translate(0, -0.012, 0);
  const elbowJointL = new THREE.SphereGeometry(0.047, 8, 6);
  elbowJointL.translate(0, -0.285, 0.012);
  const cuffL = new THREE.CylinderGeometry(0.044, 0.044, 0.045, 8);
  cuffL.translate(0, -0.455, 0.02);
  const watchBand = new THREE.CylinderGeometry(0.041, 0.041, 0.034, 8);
  watchBand.translate(0, -0.495, 0.023);
  const watchDial = new THREE.CylinderGeometry(0.026, 0.026, 0.018, 8);
  watchDial.rotateZ(Math.PI / 2);
  watchDial.translate(-0.038, -0.495, 0.024);
  const armLParts = [upperArmL, foreArmL, shoulderCapL, elbowJointL, cuffL, watchBand, watchDial];
  const armL = safeMergeGeometries(armLParts);
  armLParts.forEach((p) => p.dispose());

  // Hands use the pedestrian's skin material rather than inheriting their sleeve colour.
  const handLParts: THREE.BufferGeometry[] = [];
  const palmL = new THREE.SphereGeometry(0.041, 9, 7);
  palmL.scale(0.84, 1.0, 0.78);
  palmL.translate(0, -0.55, 0.026);
  handLParts.push(palmL);
  for (let finger = 0; finger < 4; finger++) {
    const fx = -0.024 + finger * 0.016;
    const digit = new THREE.CylinderGeometry(0.009, 0.010, 0.075, 7);
    digit.translate(fx, -0.605, 0.045);
    handLParts.push(digit);
  }
  const thumbL = new THREE.CylinderGeometry(0.010, 0.012, 0.062, 7);
  thumbL.rotateZ(-0.68);
  thumbL.translate(-0.045, -0.568, 0.028);
  handLParts.push(thumbL);
  const handL = safeMergeGeometries(handLParts);
  handLParts.forEach((part) => part.dispose());

  // Right arm with sleeve cuff
  const upperArmR = new THREE.CylinderGeometry(0.056, 0.047, 0.29, 8);
  upperArmR.translate(0, -0.145, 0);
  const foreArmR = new THREE.CylinderGeometry(0.047, 0.037, 0.25, 8);
  foreArmR.translate(0, -0.395, 0.016);
  const shoulderCapR = new THREE.SphereGeometry(0.061, 8, 6);
  shoulderCapR.scale(1, 1.0, 0.86);
  shoulderCapR.translate(0, -0.012, 0);
  const elbowJointR = new THREE.SphereGeometry(0.047, 8, 6);
  elbowJointR.translate(0, -0.285, 0.012);
  const cuffR = new THREE.CylinderGeometry(0.044, 0.044, 0.045, 8);
  cuffR.translate(0, -0.455, 0.02);
  const armRParts = [upperArmR, foreArmR, shoulderCapR, elbowJointR, cuffR];
  const armR = safeMergeGeometries(armRParts);
  armRParts.forEach((p) => p.dispose());
  const handRParts: THREE.BufferGeometry[] = [];
  const palmR = new THREE.SphereGeometry(0.041, 9, 7);
  palmR.scale(0.84, 1.0, 0.78);
  palmR.translate(0, -0.55, 0.026);
  handRParts.push(palmR);
  for (let finger = 0; finger < 4; finger++) {
    const fx = -0.024 + finger * 0.016;
    const digit = new THREE.CylinderGeometry(0.009, 0.010, 0.075, 7);
    digit.translate(fx, -0.605, 0.045);
    handRParts.push(digit);
  }
  const thumbR = new THREE.CylinderGeometry(0.010, 0.012, 0.062, 7);
  thumbR.rotateZ(0.68);
  thumbR.translate(0.045, -0.568, 0.028);
  handRParts.push(thumbR);
  const handR = safeMergeGeometries(handRParts);
  handRParts.forEach((part) => part.dispose());

  // Trouser leg (thigh + shin + hem cuff)
  const thigh = new THREE.CylinderGeometry(0.078, 0.062, 0.34, 8);
  thigh.translate(0, -0.17, 0);
  const shin = new THREE.CylinderGeometry(0.061, 0.048, 0.32, 8);
  shin.translate(0, -0.49, 0);
  const kneeJoint = new THREE.SphereGeometry(0.064, 8, 6);
  kneeJoint.translate(0, -0.335, 0.006);
  const pantHem = new THREE.CylinderGeometry(0.054, 0.055, 0.045, 8);
  pantHem.translate(0, -0.625, 0);
  const ankleFold = new THREE.CylinderGeometry(0.052, 0.052, 0.055, 8);
  ankleFold.translate(0, -0.635, 0);
  const legParts = [thigh, shin, kneeJoint, pantHem, ankleFold];
  const leg = safeMergeGeometries(legParts);
  legParts.forEach((p) => p.dispose());

  // Separate sculpted Shoe (outsole + heel counter + toe box + tongue) pivoted at hip so it shares leg matrix!
  const shoeSole = new THREE.BoxGeometry(0.122, 0.032, 0.265);
  shoeSole.translate(0, -0.71, 0.058);
  const shoeUpper = new THREE.BoxGeometry(0.114, 0.068, 0.16);
  shoeUpper.translate(0, -0.665, 0.02);
  const shoeToe = new THREE.CylinderGeometry(0.052, 0.056, 0.12, 8);
  shoeToe.rotateX(Math.PI / 2);
  shoeToe.scale(1.05, 0.65, 1.0);
  shoeToe.translate(0, -0.678, 0.125);
  const shoeTongue = new THREE.BoxGeometry(0.085, 0.045, 0.05);
  shoeTongue.rotateX(-0.35);
  shoeTongue.translate(0, -0.63, 0.075);
  const shoeParts = [shoeSole, shoeUpper, shoeToe, shoeTongue];
  const shoe = safeMergeGeometries(shoeParts);
  shoeParts.forEach((p) => p.dispose());

  // Sculpted Hat (structured crown + hatband + curved brim/visor) pivoted at head center
  const hatBrim = new THREE.CylinderGeometry(0.195, 0.205, 0.018, 12);
  hatBrim.scale(0.96, 1, 1.14);
  hatBrim.translate(0, 0.096, 0.018);
  const hatCrown = new THREE.CylinderGeometry(0.112, 0.132, 0.095, 10);
  hatCrown.scale(0.95, 1, 1.04);
  hatCrown.translate(0, 0.145, -0.005);
  const hatParts = [hatBrim, hatCrown];
  const hat = safeMergeGeometries(hatParts);
  hatParts.forEach((p) => p.dispose());

  return { torso, head, eyes, faceDetails, hair, armL, armR, handL, handR, leg, shoe, hat };
}

/**
 * Collision-Free, Bridge-Climbing, Surroundings-Aware Living City Simulation:
 * - Vehicles smoothly drive UP bridge approach ramps, cross spans, and descend cleanly with true slope pitch!
 * - Cars brake for traffic ahead, red lights, parking vehicles, AND crossing pedestrians
 * - Cars actively pull into real surface parking lots & multi-level parking garages, park, and pull back out!
 * - Pedestrians actively steer around buildings, bridge piers, pillars, and parked cars (ZERO wall clipping!)
 * - Pedestrians occasionally bump into each other, recoil, face off angrily, wave arms, and storm off
 * - Pedestrians walk to parked cars, open the door, get in, start up the car, and drive away (and exit when parking!)
 */
export function createLivingCity(
  destinationId: DestinationId,
  rawRoadSpecs: RoadLaneSpec[],
  parkZones: ParkZoneRect[] = [],
  extras: LivingCityExtras = {}
): LivingCityHandle {
  const group = new THREE.Group();
  group.name = 'LivingCityTrafficAndCrowd';

  const roadSpecs = clipRoadSpecsOutsideParks(rawRoadSpecs, parkZones);
  const obstacles: ObstacleRect[] = [...(extras.obstacles ?? [])];
  const parkingSpots: ParkingSpotSpec[] = extras.parkingSpots ?? [];
  const beachZones = extras.beachZones ?? [];
  const buildingEntrances = extras.buildingEntrances ?? [];

  const emptyMoods: CrowdMoodCounts = {
    calm: 0,
    chatting: 0,
    nervous: 0,
    angry: 0,
    interacting: 0,
  };

  if (roadSpecs.length === 0 || destinationId === 'grand-canyon') {
    return {
      group,
      carCount: 0,
      pedestrianCount: 0,
      moodCounts: emptyMoods,
      crowdAgents: [],
      syncPedMoodVisual: () => {},
      update: () => {},
      getNearestNpc: () => null,
      setConversingNpc: () => {},
      setNpcMood: () => {},
      hijackNearestEntity: () => null,
      triggerPanic: () => {},
      restoreAllHijacked: () => {},
      dispose: () => {},
    };
  }

  let conversingNpcIdx: number | null = null;
  let conversingPlayerX = 0;
  let conversingPlayerZ = 0;
  let nearestTalkableNpcIdx = -1;

  // Subtle grounded sidewalk halo ring around whichever NPC you are closest to / talking with
  const focusRingGeo = new THREE.RingGeometry(0.58, 0.74, 28);
  focusRingGeo.rotateX(-Math.PI / 2);
  const focusRingMat = new THREE.MeshBasicMaterial({
    color: '#fbbf24',
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const focusRingMesh = new THREE.Mesh(focusRingGeo, focusRingMat);
  focusRingMesh.visible = false;
  focusRingMesh.renderOrder = 4;
  group.add(focusRingMesh);

  const rand = seededRand(destinationId.length * 919 + 42);
  const vehicles: VehicleAgent[] = [];
  const pedestrians: PedestrianAgent[] = [];
  const moodCounts: CrowdMoodCounts = { ...emptyMoods };
  const spotOccupant: number[] = new Array(parkingSpots.length).fill(-1);

  const groundRoads = roadSpecs.filter((r) => (r.y ?? 0) < 2);
  const xRoads = groundRoads.filter((r) => r.axis === 'x');
  const zRoads = groundRoads.filter((r) => r.axis === 'z');
  const intersections: Array<{ x: number; z: number }> = [];
  for (const xr of xRoads) {
    for (const zr of zRoads) {
      if (
        zr.center >= xr.min - 8 &&
        zr.center <= xr.max + 8 &&
        xr.center >= zr.min - 8 &&
        xr.center <= zr.max + 8
      ) {
        // Never place a ground traffic signal on an elevated bridge span/ramp!
        const xOnBridge = xr.bridgeProfile
          ? evaluateBridgeElevation(zr.center, xr.bridgeProfile).onBridge
          : false;
        const zOnBridge = zr.bridgeProfile
          ? evaluateBridgeElevation(xr.center, zr.bridgeProfile).onBridge
          : false;
        if (!xOnBridge && !zOnBridge) {
          intersections.push({ x: zr.center, z: xr.center });
        }
      }
    }
  }

  const paletteByCity: Record<string, string[]> = {
    'new-york': ['#facc15', '#facc15', '#f59e0b', '#e2e8f0', '#1e293b', '#3b82f6', '#dc2626', '#64748b'],
    london: ['#dc2626', '#dc2626', '#111827', '#111827', '#334155', '#e2e8f0', '#2563eb', '#475569'],
    tokyo: ['#f8fafc', '#e2e8f0', '#0ea5e9', '#1e293b', '#f97316', '#94a3b8', '#22c55e'],
    paris: ['#e2e8f0', '#334155', '#2563eb', '#dc2626', '#64748b', '#0f172a', '#cbd5e1'],
    'san-francisco': ['#e2e8f0', '#3b82f6', '#10b981', '#f59e0b', '#334155', '#ef4444', '#64748b'],
    giza: ['#e7e5e4', '#d6c3a5', '#f5f5f4', '#b45309', '#44403c', '#0284c7'],
    dubai: ['#f8fafc', '#e2e8f0', '#0f172a', '#d4af37', '#dc2626', '#2563eb', '#94a3b8'],
    custom: ['#e2e8f0', '#3b82f6', '#f59e0b', '#1e293b', '#dc2626', '#64748b'],
  };
  const carPalette = (paletteByCity[destinationId] ?? paletteByCity.custom).map((c) => new THREE.Color(c));

  const laneBuckets = new Map<string, VehicleAgent[]>();

  // Helper to attach a vehicle to a matching road lane bucket
  const attachVehicleToRoad = (road: RoadLaneSpec, dir: 1 | -1, v: VehicleAgent) => {
    const laneOffset = dir === 1 ? 3.2 : -3.2;
    v.axis = road.axis;
    v.roadCenter = road.center;
    v.laneCoord = road.center + laneOffset;
    v.dir = dir;
    v.minBound = road.min + 4;
    v.maxBound = road.max - 4;
    v.baseY = (road.y ?? 0) + 0.08;
    v.bridgeProfile = road.bridgeProfile;
    v.laneKey = `${road.axis}_${Math.round(v.laneCoord)}_${dir}_${Math.round(road.y ?? 0)}`;
    let bucket = laneBuckets.get(v.laneKey);
    if (!bucket) {
      bucket = [];
      laneBuckets.set(v.laneKey, bucket);
    }
    if (!bucket.includes(v)) bucket.push(v);
  };

  // 1A. Spawn Active Road Traffic (including dedicated bridge-climbing traffic!)
  const targetRoadCars = destinationId === 'giza' ? 42 : 112;
  for (let i = 0; i < targetRoadCars; i++) {
    const road = roadSpecs[i % roadSpecs.length];
    const dir: 1 | -1 = Math.floor(i / roadSpecs.length) % 2 === 0 ? 1 : -1;
    const laneOffset = dir === 1 ? 3.2 : -3.2;
    const laneCoord = road.center + laneOffset;
    const laneKey = `${road.axis}_${Math.round(laneCoord)}_${dir}_${Math.round(road.y ?? 0)}`;
    const existing = laneBuckets.get(laneKey) ?? [];

    const roll = rand();
    let kind: VehicleAgent['kind'] = 'sedan';
    if (destinationId === 'london' && roll < 0.22) kind = 'bus';
    else if (destinationId !== 'giza' && roll < 0.08) kind = 'bus';
    else if (roll < 0.2) kind = 'truck';
    else if (roll < 0.48) kind = 'suv';

    const length = kind === 'bus' ? 10.4 : kind === 'truck' ? 7.6 : kind === 'suv' ? 5.0 : 4.45 + rand() * 0.45;
    const maxSpeed = kind === 'bus' ? 9.5 : kind === 'truck' ? 11.2 : 14.0 + rand() * 10.5;

    let spawnPos = THREE.MathUtils.lerp(road.min + 14, road.max - 14, rand());
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = THREE.MathUtils.lerp(road.min + 14, road.max - 14, rand());
      let clear = true;
      for (const other of existing) {
        if (Math.abs(other.pos - candidate) < (other.length + length) * 0.5 + 11) {
          clear = false;
          break;
        }
      }
      if (clear) {
        spawnPos = candidate;
        break;
      }
    }

    const elev = road.bridgeProfile
      ? evaluateBridgeElevation(spawnPos, road.bridgeProfile, (road.y ?? 0) + 0.08)
      : { y: (road.y ?? 0) + 0.08, slope: 0, onBridge: (road.y ?? 0) > 2 };
    const initYaw =
      road.axis === 'z'
        ? dir === 1
          ? 0
          : Math.PI
        : dir === 1
          ? Math.PI / 2
          : -Math.PI / 2;

    const agent: VehicleAgent = {
      state: 'driving',
      axis: road.axis,
      roadCenter: road.center,
      laneKey,
      laneCoord,
      pos: spawnPos,
      minBound: road.min + 4,
      maxBound: road.max - 4,
      maxSpeed,
      currentSpeed: maxSpeed,
      dir,
      baseY: (road.y ?? 0) + 0.08,
      yHeight: elev.y,
      pitch: -Math.atan(elev.slope * dir),
      yaw: initYaw,
      worldX: road.axis === 'x' ? spawnPos : laneCoord,
      worldZ: road.axis === 'z' ? spawnPos : laneCoord,
      bridgeProfile: road.bridgeProfile,
      length,
      width: kind === 'bus' ? 2.55 : kind === 'truck' ? 2.4 : 1.88 + rand() * 0.18,
      height:
        kind === 'bus'
          ? destinationId === 'london'
            ? 3.85
            : 2.85
          : kind === 'truck'
            ? 2.75
            : kind === 'suv'
              ? 1.38
              : 1.02 + rand() * 0.22,
      kind,
      parkSpotIdx: -1,
      parkTimer: 0,
      parkCooldown: 6 + rand() * 14,
      maneuverT: 0,
      maneuverDur: 3.2,
      startX: 0,
      startY: 0,
      startZ: 0,
      startYaw: 0,
      driverPedIdx: -1,
      waitingPedIdx: -1,
      braking: false,
    };

    vehicles.push(agent);
    existing.push(agent);
    laneBuckets.set(laneKey, existing);
  }

  // 1B. Spawn Pre-Parked Cars in ~52% of Surface Parking Lots & Multi-Level Parking Garages!
  // They will later be boarded by pedestrians who walk up, get in, start them up, and drive onto the road!
  for (let sIdx = 0; sIdx < parkingSpots.length; sIdx++) {
    if (rand() > 0.54) continue;
    const spot = parkingSpots[sIdx];
    const matchingRoad =
      groundRoads.find((r) => r.axis === spot.roadAxis && Math.abs(r.center - spot.roadCoord) < 18) ??
      groundRoads[0];
    if (!matchingRoad) continue;

    const dir: 1 | -1 = rand() > 0.5 ? 1 : -1;
    const kind: VehicleAgent['kind'] = rand() < 0.42 ? 'suv' : 'sedan';
    const length = kind === 'suv' ? 4.95 : 4.45 + rand() * 0.35;
    const carIdx = vehicles.length;
    spotOccupant[sIdx] = carIdx;

    const agent: VehicleAgent = {
      state: 'parked',
      axis: matchingRoad.axis,
      roadCenter: matchingRoad.center,
      laneKey: '',
      laneCoord: matchingRoad.center + (dir === 1 ? 3.2 : -3.2),
      pos: matchingRoad.axis === 'x' ? spot.entryX : spot.entryZ,
      minBound: matchingRoad.min + 4,
      maxBound: matchingRoad.max - 4,
      maxSpeed: 14.5 + rand() * 8.5,
      currentSpeed: 0,
      dir,
      baseY: (matchingRoad.y ?? 0) + 0.08,
      yHeight: spot.y,
      pitch: 0,
      yaw: spot.yaw,
      worldX: spot.x,
      worldZ: spot.z,
      bridgeProfile: matchingRoad.bridgeProfile,
      length,
      width: 1.9 + rand() * 0.16,
      height: kind === 'suv' ? 1.38 : 1.05 + rand() * 0.18,
      kind,
      parkSpotIdx: sIdx,
      parkTimer: 5 + rand() * 24,
      parkCooldown: 18,
      maneuverT: 0,
      maneuverDur: spot.isGarage ? 4.4 : 3.2,
      startX: spot.x,
      startY: spot.y,
      startZ: spot.z,
      startYaw: spot.yaw,
      driverPedIdx: -1,
      waitingPedIdx: -1,
      braking: false,
    };
    attachVehicleToRoad(matchingRoad, dir, agent);
    vehicles.push(agent);
  }

  // Helper: test if a point (x, z) is inside any ObstacleRect
  const isBlockedByObstacle = (x: number, z: number, margin = 0.8): boolean => {
    for (let k = 0; k < obstacles.length; k++) {
      const o = obstacles[k];
      if (x >= o.minX - margin && x <= o.maxX + margin && z >= o.minZ - margin && z <= o.maxZ + margin) {
        return true;
      }
    }
    return false;
  };

  // 2. Spawn Environment-Aware Pedestrians (Sidewalk commuters, Leisure strollers, Park & Beach clusters)
  const walkingTarget = destinationId === 'giza' ? 60 : 122;
  for (let i = 0; i < walkingTarget && groundRoads.length > 0; i++) {
    const road = groundRoads[i % groundRoads.length];
    const side = rand() > 0.5 ? 1 : -1;
    const dir: 1 | -1 = rand() > 0.5 ? 1 : -1;
    const archetype: PedArchetype = rand() < 0.5 ? 'business' : 'leisure';
    const laneBase = archetype === 'business' ? 8.3 : 9.6;
    const sidewalkOffset = side * (laneBase + (dir === 1 ? 0.95 : 0.2) + (rand() - 0.5) * 0.35);

    const rMood = rand();
    let mood: PedMood = 'calm';
    let speed = archetype === 'business' ? 1.85 + rand() * 0.72 : 1.08 + rand() * 0.52;
    if (rMood < 0.14) {
      mood = 'nervous';
      speed = 2.25 + rand() * 0.7;
    } else if (rMood < 0.23) {
      mood = 'angry';
      speed = 2.0 + rand() * 0.6;
    } else if (rMood < 0.42) {
      mood = 'interacting';
      speed = archetype === 'leisure' ? 0.8 + rand() * 0.45 : 1.25 + rand() * 0.4;
    }
    moodCounts[mood]++;

    // Keep pedestrians off elevated bridge ramps — spawn cleanly on ground sidewalk segments!
    let segMin = road.min * 0.84;
    let segMax = road.max * 0.84;
    if (road.bridgeProfile) {
      const rStart = road.bridgeProfile.spanMin - road.bridgeProfile.rampLen - 12;
      const rEnd = road.bridgeProfile.spanMax + road.bridgeProfile.rampLen + 12;
      if (i % 2 === 0 && rStart > road.min + 35) {
        segMin = road.min + 12;
        segMax = rStart;
      } else if (rEnd < road.max - 35) {
        segMin = rEnd;
        segMax = road.max - 12;
      }
    }

    let pos = THREE.MathUtils.lerp(segMin, segMax, rand());
    const coord = road.center + sidewalkOffset;
    for (let tries = 0; tries < 6; tries++) {
      const tx = road.axis === 'x' ? pos : coord;
      const tz = road.axis === 'z' ? pos : coord;
      if (!isBlockedByObstacle(tx, tz, 1.2)) break;
      pos = THREE.MathUtils.lerp(segMin, segMax, rand());
    }

    const px = road.axis === 'x' ? pos : coord;
    const pz = road.axis === 'z' ? pos : coord;
    const initYaw =
      road.axis === 'z'
        ? dir === 1
          ? 0
          : Math.PI
        : dir === 1
          ? Math.PI / 2
          : -Math.PI / 2;

    pedestrians.push({
      id: pedestrians.length,
      mode: 'walk',
      baseMood: mood,
      archetype,
      mood,
      axis: road.axis,
      sidewalkCoord: coord,
      lateralOffset: 0,
      pos,
      x: px,
      y: 0.14,
      z: pz,
      fixedX: 0,
      fixedZ: 0,
      fixedYaw: initYaw,
      yaw: initYaw,
      minBound: segMin,
      maxBound: segMax,
      speed,
      dir,
      phase: rand() * Math.PI * 2,
      scale: 0.92 + rand() * 0.2,
      landmarkLookPhase: rand() * Math.PI * 2,
      bumpTimer: 0,
      bumpCooldown: 2 + rand() * 6,
      bumpPartnerIdx: -1,
      targetCarIdx: -1,
      buildingTargetIdx: -1,
      buildingCooldown: 18 + rand() * 42,
      streetActivity: (['phone','photo','coffee','map','pointing','stretch','window-shopping','calling','bag-carry','none'] as StreetActivity[])[Math.floor(rand() * 10)],
    });
  }

  // Paired Social, Park & Beach Clusters (strictly clear of obstacles!)
  const clusterCount = destinationId === 'giza' ? 14 : 26 + beachZones.length * 6;
  for (let c = 0; c < clusterCount && groundRoads.length > 0; c++) {
    const onBeach = beachZones.length > 0 && c >= 24;
    const inPark = !onBeach && parkZones.length > 0 && c % 3 === 0;
    let cx = 0;
    let cz = 0;
    if (onBeach) {
      const bz = beachZones[(c - 24) % beachZones.length];
      cx = bz.x + (rand() - 0.5) * bz.w * 0.72;
      cz = bz.z + (rand() - 0.5) * bz.d * 0.55;
    } else if (inPark) {
      const pk = parkZones[c % parkZones.length];
      cx = pk.x + (rand() - 0.5) * (pk.w * 0.68);
      cz = pk.z + (rand() - 0.5) * (pk.d * 0.68);
    } else {
      const road = groundRoads[(c * 3) % groundRoads.length];
      const side = rand() > 0.5 ? 1 : -1;
      let along = THREE.MathUtils.lerp(road.min * 0.6, road.max * 0.6, rand());
      if (road.bridgeProfile && evaluateBridgeElevation(along, road.bridgeProfile).onBridge) {
        along = road.min + 30 + rand() * Math.max(20, road.bridgeProfile.spanMin - road.bridgeProfile.rampLen - road.min - 45);
      }
      cx = road.axis === 'x' ? along : road.center + side * 10.1;
      cz = road.axis === 'z' ? along : road.center + side * 10.1;
    }
    if (isBlockedByObstacle(cx, cz, 1.8)) continue;

    const roll = rand();
    const pairMood: PedMood = roll < 0.55 ? 'chatting' : roll < 0.78 ? 'angry' : 'interacting';
    const baseAngle = rand() * Math.PI * 2;
    const sep = 0.84;

    for (let member = 0; member < 2; member++) {
      const ang = baseAngle + member * Math.PI;
      const mx = cx + Math.cos(ang) * sep;
      const mz = cz + Math.sin(ang) * sep;
      const faceYaw = Math.atan2(cx - mx, cz - mz);
      const assignedMood: PedMood =
        pairMood === 'angry' && member === 1 && rand() < 0.45 ? 'nervous' : pairMood;
      moodCounts[assignedMood]++;

      pedestrians.push({
        id: pedestrians.length,
        mode: 'stationary',
        baseMood: assignedMood,
        archetype: inPark || onBeach ? 'leisure' : member === 0 ? 'business' : 'leisure',
        mood: assignedMood,
        axis: 'z',
        sidewalkCoord: 0,
        lateralOffset: 0,
        pos: 0,
        x: mx,
        y: onBeach ? 0.32 : 0.14,
        z: mz,
        fixedX: mx,
        fixedZ: mz,
        fixedYaw: faceYaw,
        yaw: faceYaw,
        minBound: 0,
        maxBound: 0,
        speed: 0,
        dir: 1,
        phase: rand() * Math.PI * 2 + member * 1.4,
        scale: 0.93 + rand() * 0.17,
        landmarkLookPhase: rand() * Math.PI * 2,
        bumpTimer: 0,
        bumpCooldown: 99,
        bumpPartnerIdx: -1,
        targetCarIdx: -1,
        buildingTargetIdx: -1,
        buildingCooldown: 18 + rand() * 42,
        isBeachgoer: onBeach,
      });
    }
  }

  // --- Sculpted Multi-Part Instanced Vehicles ---
  const carN = vehicles.length;
  const chassisGeo = buildSculptedChassisGeo();
  const chassisMat = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.65 });
  const chassisInst = new THREE.InstancedMesh(chassisGeo, chassisMat, Math.max(1, carN));
  chassisInst.frustumCulled = false;

  const cabinGeo = buildSculptedCabinGeo();
  const cabinMat = new THREE.MeshStandardMaterial({ color: '#172538', roughness: 0.1, metalness: 0.86 });
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, Math.max(1, carN));
  cabinInst.frustumCulled = false;

  const glassGeo = buildVehicleGlassGeo();
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#86b8d2',
    roughness: 0.16,
    metalness: 0.18,
    transparent: true,
    opacity: 0.58,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const glassInst = new THREE.InstancedMesh(glassGeo, glassMat, Math.max(1, carN));
  glassInst.frustumCulled = false;

  const handleGeo = buildVehicleHandleGeo();
  const handleMat = new THREE.MeshStandardMaterial({
    color: '#aeb8c5',
    roughness: 0.34,
    metalness: 0.82,
  });
  const handleInst = new THREE.InstancedMesh(handleGeo, handleMat, Math.max(1, carN));
  handleInst.frustumCulled = false;

  const headlightGeo = buildDualLampGeo();
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveIntensity: 2.3,
  });
  const headlightInst = new THREE.InstancedMesh(headlightGeo, headlightMat, Math.max(1, carN));
  headlightInst.frustumCulled = false;

  const taillightGeo = buildDualLampGeo();
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 2.1,
  });
  const taillightInst = new THREE.InstancedMesh(taillightGeo, taillightMat, Math.max(1, carN));
  taillightInst.frustumCulled = false;

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 16, 2);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.86, metalness: 0.08 });
  const wheelInst = new THREE.InstancedMesh(wheelGeo, wheelMat, Math.max(1, carN * 4));
  wheelInst.frustumCulled = false;

  // Separate alloy faces make each wheel read as a tyre, rim and hub instead of a black cylinder.
  const rimParts: THREE.BufferGeometry[] = [];
  const rimRing = new THREE.TorusGeometry(0.225, 0.026, 7, 16);
  rimRing.rotateY(Math.PI / 2);
  const rimHub = new THREE.CylinderGeometry(0.115, 0.115, 0.052, 12);
  rimHub.rotateZ(Math.PI / 2);
  rimParts.push(rimRing, rimHub);
  for (let spokeIndex = 0; spokeIndex < 5; spokeIndex++) {
    const spoke = new THREE.BoxGeometry(0.052, 0.30, 0.052);
    spoke.translate(0, 0.135, 0);
    spoke.rotateX((spokeIndex / 5) * Math.PI * 2);
    spoke.rotateY(Math.PI / 2);
    rimParts.push(spoke);
  }
  const rimGeo = safeMergeGeometries(rimParts);
  rimParts.forEach((part) => part.dispose());
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#aeb8c5',
    roughness: 0.34,
    metalness: 0.82,
  });
  const rimInst = new THREE.InstancedMesh(rimGeo, rimMat, Math.max(1, carN * 4));
  rimInst.frustumCulled = false;

  const tmpCol = new THREE.Color();
  for (let i = 0; i < carN; i++) {
    const v = vehicles[i];
    if (v.kind === 'bus' && destinationId === 'london') {
      tmpCol.set('#dc2626');
    } else if (v.kind === 'truck') {
      tmpCol.set(i % 2 === 0 ? '#e5e7eb' : '#cbd5e1');
    } else {
      tmpCol.copy(carPalette[Math.floor(rand() * carPalette.length)]);
    }
    chassisInst.setColorAt(i, tmpCol);
    v.paintHex = '#' + tmpCol.getHexString();
  }
  if (chassisInst.instanceColor) chassisInst.instanceColor.needsUpdate = true;

  group.add(chassisInst, cabinInst, glassInst, handleInst, headlightInst, taillightInst, wheelInst, rimInst);

  // --- Sculpted Articulated Multi-Part Expressive Citizens (with Watches, Hats, Shoes & 16 Hair Colors!) ---
  const pedN = pedestrians.length;
  const pedGeos = buildPedestrianGeometries();
  const torsoMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.06 });
  const torsoInst = new THREE.InstancedMesh(pedGeos.torso, torsoMat, Math.max(1, pedN));
  torsoInst.frustumCulled = false;

  const headMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.02 });
  const headInst = new THREE.InstancedMesh(pedGeos.head, headMat, Math.max(1, pedN));
  headInst.frustumCulled = false;
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#f5f2e9', roughness: 0.58 });
  const eyeInst = new THREE.InstancedMesh(pedGeos.eyes, eyeMat, Math.max(1, pedN));
  eyeInst.frustumCulled = false;
  const faceDetailMat = new THREE.MeshStandardMaterial({ color: '#382b25', roughness: 0.72 });
  const faceDetailInst = new THREE.InstancedMesh(pedGeos.faceDetails, faceDetailMat, Math.max(1, pedN));
  faceDetailInst.frustumCulled = false;

  const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08, vertexColors: true });
  const hairInst = new THREE.InstancedMesh(pedGeos.hair, hairMat, Math.max(1, pedN));
  hairInst.frustumCulled = false;

  const hatMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.05 });
  const hatInst = new THREE.InstancedMesh(pedGeos.hat, hatMat, Math.max(1, pedN));
  hatInst.frustumCulled = false;

  const backpackParts: THREE.BufferGeometry[] = [];
  const backpackBody = new THREE.BoxGeometry(0.29, 0.36, 0.13);
  backpackBody.translate(0, 0, -0.17);
  const backpackTop = new THREE.BoxGeometry(0.31, 0.075, 0.15);
  backpackTop.translate(0, 0.19, -0.17);
  const backpackPocket = new THREE.BoxGeometry(0.20, 0.13, 0.025);
  backpackPocket.translate(0, -0.08, -0.244);
  backpackParts.push(backpackBody, backpackTop, backpackPocket);
  for (const side of [-1, 1]) {
    const strap = new THREE.BoxGeometry(0.045, 0.40, 0.05);
    strap.translate(side * 0.105, 0.01, -0.075);
    backpackParts.push(strap);
  }
  const backpackGeo = safeMergeGeometries(backpackParts);
  backpackParts.forEach((part) => part.dispose());
  const backpackMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 });
  const backpackInst = new THREE.InstancedMesh(backpackGeo, backpackMat, Math.max(1, pedN));
  backpackInst.frustumCulled = false;

  const armMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.08 });
  const armLInst = new THREE.InstancedMesh(pedGeos.armL, armMat, Math.max(1, pedN));
  const armRInst = new THREE.InstancedMesh(pedGeos.armR, armMat, Math.max(1, pedN));
  armLInst.frustumCulled = false;
  armRInst.frustumCulled = false;
  const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.01 });
  const handLInst = new THREE.InstancedMesh(pedGeos.handL, skinMat, Math.max(1, pedN));
  const handRInst = new THREE.InstancedMesh(pedGeos.handR, skinMat, Math.max(1, pedN));
  handLInst.frustumCulled = false;
  handRInst.frustumCulled = false;

  const legMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.04 });
  const legLInst = new THREE.InstancedMesh(pedGeos.leg, legMat, Math.max(1, pedN));
  const legRInst = new THREE.InstancedMesh(pedGeos.leg, legMat, Math.max(1, pedN));
  legLInst.frustumCulled = false;
  legRInst.frustumCulled = false;

  const shoeMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.1 });
  const shoeLInst = new THREE.InstancedMesh(pedGeos.shoe, shoeMat, Math.max(1, pedN));
  const shoeRInst = new THREE.InstancedMesh(pedGeos.shoe, shoeMat, Math.max(1, pedN));
  shoeLInst.frustumCulled = false;
  shoeRInst.frustumCulled = false;

  const moodGeo = new THREE.OctahedronGeometry(0.115, 0);
  const moodMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.86 });
  const moodInst = new THREE.InstancedMesh(moodGeo, moodMat, Math.max(1, pedN));
  moodInst.frustumCulled = false;

  const businessCoats = ['#1e293b', '#334155', '#1e3a5f', '#3f3f46', '#475569', '#27272a', '#2c3e50', '#4a3525', '#1f2937', '#263746', '#5a5148', '#303b52', '#6a5948', '#38433f', '#222b38', '#4a4d58', '#5c4140', '#293d48', '#77736b', '#26302f', '#3d3448', '#51463e', '#182b44', '#665a50'];
  const leisureJackets = ['#2563eb', '#dc2626', '#0f766e', '#d97706', '#e2e8f0', '#7c3aed', '#be123c', '#0284c7', '#16a34a', '#ea580c', '#4f46e5', '#a3a3a3', '#64748b', '#c08457', '#365c4b', '#8b5e83', '#d4a373', '#496a81', '#a64b3c', '#6b705c', '#e9c46a', '#5b6478', '#a3b18a', '#bc6c25', '#606c80', '#8d6e63', '#c0a8a0', '#466b74', '#b56576', '#778da9', '#6c584c', '#588157', '#e07a5f', '#3d405b', '#81b29a'];
  const beachColors = ['#f43f5e', '#06b6d4', '#facc15', '#fb923c', '#38bdf8', '#a855f7', '#2dd4bf', '#fda4af', '#fdba74', '#93c5fd', '#bef264', '#c4b5fd', '#f9a8d4', '#67e8f9'];
  const trouserColors = ['#1e293b', '#27272a', '#334155', '#1d3557', '#3b2f2f', '#475569', '#57534e', '#1e3a8a', '#6b6258', '#3f4c5c', '#8b8178', '#293241', '#4a4e69', '#5c677d', '#7f6a55', '#36454f'];
  const shoeColors = ['#f8fafc', '#111827', '#78350f', '#dc2626', '#1d4ed8', '#d97706', '#475569', '#3f3f46'];
  const hatColors = ['#1e293b', '#78350f', '#d6c3a5', '#dc2626', '#1d4ed8', '#3f3f46', '#b45309', '#0f766e'];
  const backpackColors = ['#263746', '#7c3f32', '#315b4c', '#39465c', '#5c4a3a', '#343b46'];
  const skinColors = ['#f5cba7', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#6b4226'];
  const hairColors = [
    '#1c1411', // espresso
    '#3b2316', // dark chestnut
    '#5c3820', // warm walnut
    '#c69244', // honey blonde
    '#e6d2a8', // platinum blonde
    '#9a3b20', // copper auburn
    '#c24d28', // ginger red
    '#121318', // jet black
    '#a8b0ba', // silver grey
    '#d98a82', // rose gold
    '#1e3a6e', // midnight blue
    '#581c3c', // burgundy plum
    '#a87338', // caramel balayage
    '#bfa36f', // sandy blonde
    '#471f1a', // dark mahogany
    '#6e5a4b', // ash brown
  ];

  const setPedMoodColor = (idx: number, m: PedMood) => {
    if (m === 'angry') tmpCol.set('#ef4444');
    else if (m === 'nervous') tmpCol.set('#facc15');
    else if (m === 'chatting') tmpCol.set('#38bdf8');
    else if (m === 'interacting') tmpCol.set('#34d399');
    else tmpCol.set('#94a3b8');
    moodInst.setColorAt(idx, tmpCol);
  };

  for (let i = 0; i < pedN; i++) {
    const p = pedestrians[i];
    const coatList = p.isBeachgoer ? beachColors : p.archetype === 'business' ? businessCoats : leisureJackets;
    const jacket = coatList[Math.floor(rand() * coatList.length)];
    p.shirtHex = jacket;
    tmpCol.set(jacket);
    torsoInst.setColorAt(i, tmpCol);
    // Slight sleeve contrast on some leisure outfits (e.g. varsity jacket / rolled sleeves)
    if (p.archetype === 'leisure' && i % 4 === 0) {
      tmpCol.offsetHSL(0, -0.1, 0.14);
    }
    armLInst.setColorAt(i, tmpCol);
    armRInst.setColorAt(i, tmpCol);

    tmpCol.set(trouserColors[Math.floor(rand() * trouserColors.length)]);
    legLInst.setColorAt(i, tmpCol);
    legRInst.setColorAt(i, tmpCol);

    tmpCol.set(shoeColors[Math.floor(rand() * shoeColors.length)]);
    shoeLInst.setColorAt(i, tmpCol);
    shoeRInst.setColorAt(i, tmpCol);

    tmpCol.set(skinColors[Math.floor(rand() * skinColors.length)]);
    headInst.setColorAt(i, tmpCol);
    handLInst.setColorAt(i, tmpCol);
    handRInst.setColorAt(i, tmpCol);

    tmpCol.set(hairColors[Math.floor(rand() * hairColors.length)]);
    hairInst.setColorAt(i, tmpCol);

    tmpCol.set(hatColors[Math.floor(rand() * hatColors.length)]);
    hatInst.setColorAt(i, tmpCol);
    tmpCol.set(backpackColors[Math.floor(rand() * backpackColors.length)]);
    backpackInst.setColorAt(i, tmpCol);

    setPedMoodColor(i, p.mood);
  }
  [
    torsoInst,
    armLInst,
    armRInst,
    handLInst,
    handRInst,
    legLInst,
    legRInst,
    shoeLInst,
    shoeRInst,
    headInst,
    eyeInst,
    faceDetailInst,
    hairInst,
    hatInst,
    backpackInst,
    moodInst,
  ].forEach((inst) => {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.count = pedN;
  });

  if (pedN > 0) {
    group.add(
      torsoInst,
      headInst,
      eyeInst,
      faceDetailInst,
      hairInst,
      hatInst,
      backpackInst,
      armLInst,
      armRInst,
      handLInst,
      handRInst,
      legLInst,
      legRInst,
      shoeLInst,
      shoeRInst,
      moodInst
    );
  }

  const dummy = new THREE.Object3D();
  const spatialGrid = new Map<number, number[]>();
  const PED_GROUND_Y = 0.14;

  // Evaluate smooth aisle-then-bay parking curve (ZERO diagonal cutting across neighboring parked cars!)
  const sampleParkingManeuver = (
    v: VehicleAgent,
    spot: ParkingSpotSpec,
    tRaw: number,
    reversingOut: boolean
  ) => {
    const t = THREE.MathUtils.clamp(tRaw, 0, 1);
    const s = t * t * (3 - 2 * t); // smoothstep
    const u = reversingOut ? 1 - s : s;

    const p0x = v.startX;
    const p0y = v.startY;
    const p0z = v.startZ;
    const p1x = spot.entryX;
    const p1y = 0.1;
    const p1z = spot.entryZ;
    const p3x = spot.x;
    const p3y = spot.y;
    const p3z = spot.z;

    // Aisle staging point directly behind the target bay so car enters straight along stall axis
    const aisleDist = spot.isGarage ? 5.8 : 5.4;
    const aisleX = p3x - Math.sin(spot.yaw) * aisleDist;
    const aisleZ = p3z - Math.cos(spot.yaw) * aisleDist;

    let x: number;
    let y: number;
    let z: number;

    if (spot.rampX !== undefined && spot.rampZ !== undefined && spot.rampY !== undefined) {
      // 4-stage garage path: Road -> Garage Entry -> Upper Deck Ramp -> Aisle -> Stall
      if (u < 0.26) {
        const k = u / 0.26;
        x = THREE.MathUtils.lerp(p0x, p1x, k);
        y = THREE.MathUtils.lerp(p0y, p1y, k);
        z = THREE.MathUtils.lerp(p0z, p1z, k);
      } else if (u < 0.62) {
        const k = (u - 0.26) / 0.36;
        x = THREE.MathUtils.lerp(p1x, spot.rampX, k);
        y = THREE.MathUtils.lerp(p1y, spot.rampY, k);
        z = THREE.MathUtils.lerp(p1z, spot.rampZ, k);
      } else if (u < 0.84) {
        const k = (u - 0.62) / 0.22;
        x = THREE.MathUtils.lerp(spot.rampX, aisleX, k);
        y = spot.rampY;
        z = THREE.MathUtils.lerp(spot.rampZ, aisleZ, k);
      } else {
        const k = (u - 0.84) / 0.16;
        x = THREE.MathUtils.lerp(aisleX, p3x, k);
        y = THREE.MathUtils.lerp(spot.rampY, p3y, k);
        z = THREE.MathUtils.lerp(aisleZ, p3z, k);
      }
    } else {
      // 3-stage surface lot path: Road -> Lot Entry -> Aisle directly behind stall -> Straight into Stall!
      if (u < 0.34) {
        const k = u / 0.34;
        x = THREE.MathUtils.lerp(p0x, p1x, k);
        y = THREE.MathUtils.lerp(p0y, p1y, k);
        z = THREE.MathUtils.lerp(p0z, p1z, k);
      } else if (u < 0.72) {
        const k = (u - 0.34) / 0.38;
        const ks = k * k * (3 - 2 * k);
        x = THREE.MathUtils.lerp(p1x, aisleX, ks);
        y = THREE.MathUtils.lerp(p1y, p3y, ks);
        z = THREE.MathUtils.lerp(p1z, aisleZ, ks);
      } else {
        const k = (u - 0.72) / 0.28;
        x = THREE.MathUtils.lerp(aisleX, p3x, k);
        y = p3y;
        z = THREE.MathUtils.lerp(aisleZ, p3z, k);
      }
    }

    const dx = x - v.worldX;
    const dy = y - v.yHeight;
    const dz = z - v.worldZ;
    const horiz = Math.hypot(dx, dz);
    let yaw = lerpAngle(v.startYaw, spot.yaw, u);
    let pitch = 0;
    if (horiz > 0.03) {
      const moveYaw = Math.atan2(dx, dz);
      yaw = reversingOut && u > 0.72 ? spot.yaw : lerpAngle(v.yaw, moveYaw, 0.38);
      pitch = THREE.MathUtils.clamp(-Math.atan2(dy, horiz), -0.26, 0.26);
    }
    if (u > 0.84 && !reversingOut) {
      yaw = lerpAngle(yaw, spot.yaw, 0.6);
      pitch = 0;
    }
    if (u > 0.96 && !reversingOut) {
      yaw = spot.yaw;
      pitch = 0;
    }
    return { x, y, z, yaw, pitch };
  };

  // Spatial collision check so maneuvering or wrapping vehicles NEVER clip into any other car!
  const isVehiclePosClear = (selfIdx: number, x: number, y: number, z: number, minDist = 4.6): boolean => {
    const minDistSq = minDist * minDist;
    for (let j = 0; j < carN; j++) {
      if (j === selfIdx) continue;
      const o = vehicles[j];
      if (Math.abs(o.yHeight - y) > 2.2) continue;
      const dx = o.worldX - x;
      const dz = o.worldZ - z;
      if (dx * dx + dz * dz < minDistSq) return false;
    }
    return true;
  };

  // Smoothly push a pedestrian cleanly outside every ObstacleRect & parked car AABB
  const steerAroundObstacles = (p: PedestrianAgent, dt: number) => {
    const margin = 0.75;
    for (let k = 0; k < obstacles.length; k++) {
      const o = obstacles[k];
      if (p.x > o.minX - margin && p.x < o.maxX + margin && p.z > o.minZ - margin && p.z < o.maxZ + margin) {
        const dLeft = Math.abs(p.x - (o.minX - margin));
        const dRight = Math.abs(o.maxX + margin - p.x);
        const dTop = Math.abs(p.z - (o.minZ - margin));
        const dBot = Math.abs(o.maxZ + margin - p.z);
        const minD = Math.min(dLeft, dRight, dTop, dBot);
        if (minD === dLeft) p.x = o.minX - margin - 0.08;
        else if (minD === dRight) p.x = o.maxX + margin + 0.08;
        else if (minD === dTop) p.z = o.minZ - margin - 0.08;
        else p.z = o.maxZ + margin + 0.08;

        if (p.mode === 'walk') {
          if (p.axis === 'x') {
            p.lateralOffset = THREE.MathUtils.clamp(p.z - p.sidewalkCoord, -3.5, 3.5);
            p.pos = p.x;
          } else {
            p.lateralOffset = THREE.MathUtils.clamp(p.x - p.sidewalkCoord, -3.5, 3.5);
            p.pos = p.z;
          }
        }
      } else if (p.mode === 'walk') {
        // Predictive look-ahead steering so pedestrians curve smoothly AROUND obstacles ahead instead of bumping walls!
        const lookX = p.x + Math.sin(p.yaw) * 2.2;
        const lookZ = p.z + Math.cos(p.yaw) * 2.2;
        if (lookX > o.minX - 0.9 && lookX < o.maxX + 0.9 && lookZ > o.minZ - 0.9 && lookZ < o.maxZ + 0.9) {
          const obsCenter = p.axis === 'z' ? (o.minX + o.maxX) * 0.5 : (o.minZ + o.maxZ) * 0.5;
          const myCoord = p.axis === 'z' ? p.x : p.z;
          const steerDir = myCoord >= obsCenter ? 1 : -1;
          p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + steerDir * 2.4 * dt, -3.2, 3.2);
        }
      }
    }

    // Also steer cleanly around parked cars (except the specific car a pedestrian is walking to board!)
    for (let c = 0; c < carN; c++) {
      if (p.mode === 'walking-to-car' && p.targetCarIdx === c) continue;
      const v = vehicles[c];
      if (v.state !== 'parked' || v.yHeight > 1.8) continue;
      const dx = p.x - v.worldX;
      const dz = p.z - v.worldZ;
      const rad = v.length * 0.45 + 0.65;
      const dSq = dx * dx + dz * dz;
      if (dSq < rad * rad && dSq > 0.001) {
        const d = Math.sqrt(dSq);
        p.x = v.worldX + (dx / d) * (rad + 0.05);
        p.z = v.worldZ + (dz / d) * (rad + 0.05);
      }
    }
  };

  let moodColorDirty = false;
  let frameCounter = 0;
  const zeroMat = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  const vehicleSimulationTime = new Float32Array(carN);
  const pedestrianSimulationTime = new Float32Array(pedN);

  // Nearby agents retain responsive full-rate behaviour. Distant ambient agents
  // use bounded accumulated time to reduce AI and collision work without freezing.
  const ambientUpdateInterval = (distanceSq: number): number => {
    if (distanceSq < 90 * 90) return 0;
    if (distanceSq < 190 * 190) return 1 / 30;
    if (distanceSq < 360 * 360) return 0.1;
    return 0.2;
  };

  const update = (
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    crowdDriven = false
  ) => {
    const safeDt = Math.min(dt, 0.05);
    frameCounter++;
    const citySchedule = getCitySchedule(elapsed);
    const signalPhase = elapsed % 24;
    const zAxisSignal: 'green' | 'amber' | 'red' =
      signalPhase < 9 ? 'green' : signalPhase < 11 ? 'amber' : 'red';
    const xAxisSignal: 'green' | 'amber' | 'red' =
      signalPhase >= 12 && signalPhase < 21
        ? 'green'
        : signalPhase >= 21 && signalPhase < 23
          ? 'amber'
          : 'red';
    moodColorDirty = false;

    // 1. Surroundings-Aware, Bridge-Climbing & Parking Vehicle Kinematics
    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      const dx = playerLocalPos ? v.worldX - playerLocalPos.x : 0;
      const dz = playerLocalPos ? v.worldZ - playerLocalPos.z : 0;
      const interval = playerLocalPos && !crowdDriven ? ambientUpdateInterval(dx * dx + dz * dz) : 0;
      vehicleSimulationTime[i] = Math.min(0.2, vehicleSimulationTime[i] + agentDt);
      if (interval > 0 && vehicleSimulationTime[i] < interval) continue;
      const agentDt = vehicleSimulationTime[i];
      vehicleSimulationTime[i] = 0;
      v.braking = false;
      if (v.parkCooldown > 0) v.parkCooldown -= agentDt;

      if (v.state === 'driving') {
        // Rush-hour traffic moves more cautiously; late-night streets recover some
        // speed without bypassing the existing headway, junction or pedestrian checks.
        const rushHourFactor = 1 - citySchedule.commute * 0.18;
        const nightFactor = citySchedule.nightlife > 0.55 ? 0.94 : 1;
        let targetSpeed = v.maxSpeed * rushHourFactor * nightFactor;
        const laneList = laneBuckets.get(v.laneKey);

        // A) Safe headway behind other cars in the same lane
        if (laneList) {
          for (let j = 0; j < laneList.length; j++) {
            const other = laneList[j];
            if (other === v || other.state === 'parked') continue;
            const deltaAhead = (other.pos - v.pos) * v.dir;
            if (deltaAhead > 0) {
              const minGap = (v.length + other.length) * 0.5 + 4.8;
              if (deltaAhead < minGap + 15) {
                const t = THREE.MathUtils.clamp((deltaAhead - minGap) / 15, 0, 1);
                targetSpeed = Math.min(targetSpeed, other.currentSpeed * (1 - t) + v.maxSpeed * t);
                if (deltaAhead <= minGap + 0.6) targetSpeed = 0;
              }
            }
          }
        }

        // B) Yield for any car currently turning into or pulling out of a parking spot ahead!
        const sinY = Math.sin(v.yaw);
        const cosY = Math.cos(v.yaw);
        for (let j = 0; j < carN; j++) {
          if (j === i) continue;
          const o = vehicles[j];
          if (o.state !== 'turning-in' && o.state !== 'pulling-out') continue;
          if (Math.abs(o.yHeight - v.yHeight) > 2.2) continue;
          const rx = o.worldX - v.worldX;
          const rz = o.worldZ - v.worldZ;
          const fwdDist = rx * sinY + rz * cosY;
          const latDist = Math.abs(rx * cosY - rz * sinY);
          if (fwdDist > 0 && fwdDist < 18 && latDist < 4.2) {
            targetSpeed = Math.min(targetSpeed, THREE.MathUtils.clamp((fwdDist - 6.5) / 11.5, 0, 1) * v.maxSpeed * 0.45);
            if (fwdDist < 7.0) targetSpeed = 0;
          }
        }

        // C) Yield for pedestrians stepping near the car's forward lane!
        if (v.yHeight < 2.0) {
          for (let pi = 0; pi < pedN; pi++) {
            const ped = pedestrians[pi];
            if (ped.mode === 'in-car' || ped.mode === 'stationary') continue;
            const rx = ped.x - v.worldX;
            const rz = ped.z - v.worldZ;
            const fwdDist = rx * sinY + rz * cosY;
            if (fwdDist > 0.5 && fwdDist < 12.5) {
              const latDist = Math.abs(rx * cosY - rz * sinY);
              if (latDist < v.width * 0.5 + 1.35) {
                targetSpeed = 0;
                break;
              }
            }
          }
        }

        // D) Traffic signals at ground intersections (never stop on elevated bridge ramps!)
        if (v.yHeight < 1.8) {
          const signal = v.axis === 'z' ? zAxisSignal : xAxisSignal;
          if (signal !== 'green') {
            for (const ix of intersections) {
              const crossMatch = Math.abs(v.laneCoord - (v.axis === 'z' ? ix.x : ix.z)) < 6.5;
              if (!crossMatch) continue;
              const ixAlong = v.axis === 'z' ? ix.z : ix.x;
              const stopLine = ixAlong - v.dir * (11.5 + v.length * 0.5);
              const distToStop = (stopLine - v.pos) * v.dir;
              if (distToStop > -0.5 && distToStop < 18) {
                // On amber, vehicles already too close to stop safely are allowed through.
                if (signal === 'amber' && distToStop < 5.5) continue;
                const brakeT = THREE.MathUtils.clamp(distToStop / 18, 0, 1);
                const brakeStrength = signal === 'amber' ? 0.82 : 0.65;
                targetSpeed = Math.min(targetSpeed, brakeT * v.maxSpeed * brakeStrength);
                if (distToStop < 1.6) targetSpeed = 0;
              }
            }
          }
        }

        // E) Look for an open nearby Parking Spot or Parking Garage bay (1 maneuvering car per lot at a time!)
        if (
          (v.kind === 'sedan' || v.kind === 'suv') &&
          v.parkCooldown <= 0 &&
          v.yHeight < 1.5 &&
          parkingSpots.length > 0
        ) {
          for (let sIdx = 0; sIdx < parkingSpots.length; sIdx++) {
            if (spotOccupant[sIdx] !== -1) continue;
            const sp = parkingSpots[sIdx];
            if (sp.roadAxis !== v.axis || Math.abs(sp.roadCoord - v.roadCenter) > 14) continue;
            const entryAlong = v.axis === 'x' ? sp.entryX : sp.entryZ;
            const ahead = (entryAlong - v.pos) * v.dir;
            if (ahead > 4 && ahead < 20) {
              // Ensure no other car is currently turning-in or pulling-out of this same lot!
              let lotBusy = false;
              for (let j = 0; j < carN; j++) {
                const o = vehicles[j];
                if (o.state === 'turning-in' || o.state === 'pulling-out') {
                  if (Math.hypot(o.worldX - sp.entryX, o.worldZ - sp.entryZ) < 22) {
                    lotBusy = true;
                    break;
                  }
                }
              }
              if (lotBusy) continue;

              spotOccupant[sIdx] = i;
              v.parkSpotIdx = sIdx;
              v.state = 'turning-in';
              v.maneuverT = 0;
              v.maneuverDur = sp.isGarage ? 5.2 : 3.8;
              v.startX = v.worldX;
              v.startY = v.yHeight;
              v.startZ = v.worldZ;
              v.startYaw = v.yaw;
              break;
            }
          }
        }

        v.braking = targetSpeed < v.currentSpeed - 1.5 || targetSpeed < 0.5;
        v.currentSpeed = THREE.MathUtils.damp(v.currentSpeed, targetSpeed, 5.5, agentDt);
        const nextPos = v.pos + v.currentSpeed * v.dir * agentDt;
        if (v.dir === 1 && nextPos > v.maxBound) {
          const wx = v.axis === 'x' ? v.minBound : v.laneCoord;
          const wz = v.axis === 'z' ? v.minBound : v.laneCoord;
          if (isVehiclePosClear(i, wx, v.baseY, wz, 10.5)) {
            v.pos = v.minBound;
          } else {
            v.currentSpeed = 0;
          }
        } else if (v.dir === -1 && nextPos < v.minBound) {
          const wx = v.axis === 'x' ? v.maxBound : v.laneCoord;
          const wz = v.axis === 'z' ? v.maxBound : v.laneCoord;
          if (isVehiclePosClear(i, wx, v.baseY, wz, 10.5)) {
            v.pos = v.maxBound;
          } else {
            v.currentSpeed = 0;
          }
        } else {
          v.pos = nextPos;
        }

        v.worldX = v.axis === 'x' ? v.pos : v.laneCoord;
        v.worldZ = v.axis === 'z' ? v.pos : v.laneCoord;
        v.yaw =
          v.axis === 'z'
            ? v.dir === 1
              ? 0
              : Math.PI
            : v.dir === 1
              ? Math.PI / 2
              : -Math.PI / 2;

        if (v.bridgeProfile) {
          const elev = evaluateBridgeElevation(v.pos, v.bridgeProfile, v.baseY);
          v.yHeight = elev.y;
          const targetPitch = -Math.atan(elev.slope * v.dir);
          v.pitch = THREE.MathUtils.damp(v.pitch, targetPitch, 11.0, agentDt);
        } else {
          v.yHeight = v.baseY;
          v.pitch = 0;
        }
      } else if (v.state === 'turning-in') {
        const sp = parkingSpots[v.parkSpotIdx];
        const nextT = v.maneuverT + agentDt / v.maneuverDur;
        const sample = sampleParkingManeuver(v, sp, nextT, false);
        if (nextT > 0.85 || isVehiclePosClear(i, sample.x, sample.y, sample.z, 3.8)) {
          v.maneuverT = nextT;
          v.worldX = sample.x;
          v.yHeight = sample.y;
          v.worldZ = sample.z;
          v.yaw = sample.yaw;
          v.pitch = sample.pitch;
          v.currentSpeed = 4.2;
          v.braking = v.maneuverT > 0.72;
        } else {
          v.currentSpeed = 0;
          v.braking = true;
        }

        if (v.maneuverT >= 1) {
          v.state = 'parked';
          v.currentSpeed = 0;
          v.worldX = sp.x;
          v.yHeight = sp.y;
          v.worldZ = sp.z;
          v.yaw = sp.yaw;
          v.pitch = 0;
          v.parkTimer = 10 + rand() * 18;

          // If a pedestrian was driving this car, let them step out next to the driver's door and walk!
          if (v.driverPedIdx !== -1 && v.driverPedIdx < pedN) {
            const drv = pedestrians[v.driverPedIdx];
            const cosY = Math.cos(sp.yaw);
            const sinY = Math.sin(sp.yaw);
            drv.x = sp.x - cosY * (v.width * 0.5 + 0.85);
            drv.z = sp.z + sinY * (v.width * 0.5 + 0.85);
            drv.y = Math.max(PED_GROUND_Y, sp.y + 0.06);
            drv.mode = 'walk';
            drv.targetCarIdx = -1;
            drv.pos = drv.axis === 'x' ? drv.x : drv.z;
            drv.sidewalkCoord = drv.axis === 'x' ? drv.z : drv.x;
            drv.lateralOffset = 0;
            v.driverPedIdx = -1;
          }
        }
      } else if (v.state === 'parked') {
        v.currentSpeed = 0;
        v.pitch = 0;
        v.parkTimer -= agentDt;

        // When ready to leave, summon a nearby ground pedestrian to walk over, get into the car, and drive away!
        const sp = parkingSpots[v.parkSpotIdx];
        if (v.parkTimer <= 0 && v.waitingPedIdx === -1) {
          let bestPed = -1;
          let bestDistSq = 46 * 46;
          if (sp && sp.y < 1.2) {
            for (let pi = 0; pi < pedN; pi++) {
              const ped = pedestrians[pi];
              if (ped.mode !== 'walk' || ped.targetCarIdx !== -1 || ped.bumpTimer > 0) continue;
              const dx = ped.x - v.worldX;
              const dz = ped.z - v.worldZ;
              const dSq = dx * dx + dz * dz;
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestPed = pi;
              }
            }
          }
          if (bestPed !== -1) {
            v.waitingPedIdx = bestPed;
            pedestrians[bestPed].mode = 'walking-to-car';
            pedestrians[bestPed].targetCarIdx = i;
          } else {
            // Upper-deck garage car or no pedestrian close enough -> pull out directly once road lane is clear!
            const laneList = laneBuckets.get(v.laneKey);
            const entryAlong = v.axis === 'x' ? sp.entryX : sp.entryZ;
            let laneClear = true;
            if (laneList) {
              for (const other of laneList) {
                if (other === v || other.state === 'parked') continue;
                if (Math.abs(other.pos - entryAlong) < 16) {
                  laneClear = false;
                  break;
                }
              }
            }
            if (laneClear) {
              v.state = 'pulling-out';
              v.maneuverT = 0;
              v.maneuverDur = sp.isGarage ? 4.8 : 3.4;
              v.startX = v.axis === 'x' ? entryAlong + v.dir * 6 : v.laneCoord;
              v.startY = v.baseY;
              v.startZ = v.axis === 'z' ? entryAlong + v.dir * 6 : v.laneCoord;
              v.startYaw =
                v.axis === 'z'
                  ? v.dir === 1
                    ? 0
                    : Math.PI
                  : v.dir === 1
                    ? Math.PI / 2
                    : -Math.PI / 2;
            }
          }
        }
      } else if (v.state === 'pulling-out') {
        const sp = parkingSpots[v.parkSpotIdx];
        const nextT = v.maneuverT + agentDt / v.maneuverDur;
        const sample = sampleParkingManeuver(v, sp, nextT, true);
        if (nextT < 0.16 || isVehiclePosClear(i, sample.x, sample.y, sample.z, 3.8)) {
          v.maneuverT = nextT;
          v.worldX = sample.x;
          v.yHeight = sample.y;
          v.worldZ = sample.z;
          v.yaw = sample.yaw;
          v.pitch = sample.pitch;
          v.currentSpeed = 4.6;
        } else {
          v.currentSpeed = 0;
          v.braking = true;
        }

        if (v.maneuverT >= 1) {
          if (v.parkSpotIdx >= 0 && v.parkSpotIdx < spotOccupant.length) {
            spotOccupant[v.parkSpotIdx] = -1;
          }
          v.parkSpotIdx = -1;
          v.state = 'driving';
          v.pos = v.axis === 'x' ? v.worldX : v.worldZ;
          v.parkCooldown = 24 + rand() * 20;
          v.pitch = 0;
        }
      }
    }

    // Write Multi-Part Vehicle Instance Matrices (Full Pitch & Yaw Alignment for Bridge Ramps & Garages!)
    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      if (v.hijacked) {
        chassisInst.setMatrixAt(i, zeroMat);
        cabinInst.setMatrixAt(i, zeroMat);
        glassInst.setMatrixAt(i, zeroMat);
        handleInst.setMatrixAt(i, zeroMat);
        headlightInst.setMatrixAt(i, zeroMat);
        taillightInst.setMatrixAt(i, zeroMat);
        for (let w = 0; w < 4; w++) {
          wheelInst.setMatrixAt(i * 4 + w, zeroMat);
          rimInst.setMatrixAt(i * 4 + w, zeroMat);
        }
        continue;
      }
      const cx = v.worldX;
      const cy = v.yHeight;
      const cz = v.worldZ;
      const sinY = Math.sin(v.yaw);
      const cosY = Math.cos(v.yaw);
      const sinP = Math.sin(v.pitch);
      const cosP = Math.cos(v.pitch);

      // Local basis vectors matching THREE.Euler(v.pitch, v.yaw, 0, 'YXZ')
      const fwdX = sinY * cosP;
      const fwdY = -sinP;
      const fwdZ = cosY * cosP;
      const upX = sinY * sinP;
      const upY = cosP;
      const upZ = cosY * sinP;
      const rightX = cosY;
      const rightZ = -sinY;

      // Exact flush-seated chassis (Y: 0..1) and greenhouse cabin (Y: -0.08..0.94) -> ZERO floating roof gap!
      const chassisBaseY = 0.24;
      dummy.position.set(cx + upX * chassisBaseY, cy + upY * chassisBaseY, cz + upZ * chassisBaseY);
      dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
      dummy.scale.set(v.width, v.height, v.length);
      dummy.updateMatrix();
      chassisInst.setMatrixAt(i, dummy.matrix);

      const isTallCab = v.kind === 'bus' || v.kind === 'truck';
      const cabH = isTallCab ? v.height * 0.32 : v.height * 0.64;
      const cabL = v.kind === 'bus' ? v.length * 0.92 : v.kind === 'truck' ? v.length * 0.34 : v.length * 0.54;
      const cabBaseY = chassisBaseY + v.height * (isTallCab ? 0.86 : 0.72);
      const cabFwd = v.kind === 'truck' ? v.length * 0.28 : -v.length * 0.05;

      dummy.position.set(
        cx + upX * cabBaseY + fwdX * cabFwd,
        cy + upY * cabBaseY + fwdY * cabFwd,
        cz + upZ * cabBaseY + fwdZ * cabFwd
      );
      dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
      dummy.scale.set(v.width * 0.88, cabH, cabL);
      dummy.updateMatrix();
      cabinInst.setMatrixAt(i, dummy.matrix);
      glassInst.setMatrixAt(i, dummy.matrix);
      handleInst.setMatrixAt(i, dummy.matrix);

      const halfL = v.length * 0.5 + 0.03;
      const lampScale = v.state === 'parked' ? 0.001 : 1; // Headlights switch off when parked, turn on when driver starts car!
      dummy.position.set(
        cx + upX * 0.68 + fwdX * halfL,
        cy + upY * 0.68 + fwdY * halfL,
        cz + upZ * 0.68 + fwdZ * halfL
      );
      dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
      dummy.scale.set(v.width * lampScale, lampScale, lampScale);
      dummy.updateMatrix();
      headlightInst.setMatrixAt(i, dummy.matrix);

      const tailScale = v.state === 'parked' ? 0.35 : v.braking ? 1.25 : 1;
      dummy.position.set(
        cx + upX * 0.72 - fwdX * halfL,
        cy + upY * 0.72 - fwdY * halfL,
        cz + upZ * 0.72 - fwdZ * halfL
      );
      dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
      dummy.scale.set(v.width, tailScale, 1);
      dummy.updateMatrix();
      taillightInst.setMatrixAt(i, dummy.matrix);

      const wheelBase = v.length * 0.31;
      const trackHalf = v.width * 0.47;
      let wi = i * 4;
      for (const lz of [-wheelBase, wheelBase]) {
        for (const lx of [-trackHalf, trackHalf]) {
          const wx = cx + rightX * lx + upX * 0.36 + fwdX * lz;
          const wy = cy + upY * 0.36 + fwdY * lz;
          const wz = cz + rightZ * lx + upZ * 0.36 + fwdZ * lz;
          dummy.position.set(wx, wy, wz);
          dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          wheelInst.setMatrixAt(wi, dummy.matrix);

          // Alloy face is offset onto the outward-facing sidewall of this tyre.
          const outward = lx < 0 ? -1 : 1;
          dummy.position.set(
            wx + rightX * outward * 0.145,
            wy,
            wz + rightZ * outward * 0.145
          );
          dummy.updateMatrix();
          rimInst.setMatrixAt(wi, dummy.matrix);
          wi++;
        }
      }
    }
    if (carN > 0) {
      chassisInst.instanceMatrix.needsUpdate = true;
      cabinInst.instanceMatrix.needsUpdate = true;
      glassInst.instanceMatrix.needsUpdate = true;
      handleInst.instanceMatrix.needsUpdate = true;
      headlightInst.instanceMatrix.needsUpdate = true;
      taillightInst.instanceMatrix.needsUpdate = true;
      wheelInst.instanceMatrix.needsUpdate = true;
      rimInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Environment-Aware Pedestrians: Obstacle Avoidance, Angry Bumping & Boarding Parked Cars
    spatialGrid.clear();
    const CELL = 3.0;
    const hashCell = (cx: number, cz: number) => ((cx + 2048) << 12) ^ (cz + 2048);
    const playerNearGround = Boolean(playerLocalPos && playerLocalPos.y < 14);

    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      const dx = playerLocalPos ? p.x - playerLocalPos.x : 0;
      const dz = playerLocalPos ? p.z - playerLocalPos.z : 0;
      const interval = playerLocalPos && !crowdDriven ? ambientUpdateInterval(dx * dx + dz * dz) : 0;
      pedestrianSimulationTime[i] = Math.min(0.2, pedestrianSimulationTime[i] + agentDt);
      if (interval > 0 && pedestrianSimulationTime[i] < interval) continue;
      const agentDt = pedestrianSimulationTime[i];
      pedestrianSimulationTime[i] = 0;
      if (p.bumpCooldown > 0) p.bumpCooldown -= agentDt;

      if (p.mode === 'in-car') {
        continue;
      }

      // If the player is actively talking to this NPC, halt smoothly and face the player!
      if (conversingNpcIdx === i) {
        const targetYaw = Math.atan2(conversingPlayerX - p.x, conversingPlayerZ - p.z);
        p.yaw = lerpAngle(p.yaw, targetYaw, Math.min(1, agentDt * 7.5));
        continue;
      }

      if (p.mode === 'angry-bump') {
        p.bumpTimer -= agentDt;
        if (p.bumpPartnerIdx >= 0 && p.bumpPartnerIdx < pedN) {
          const other = pedestrians[p.bumpPartnerIdx];
          p.yaw = Math.atan2(other.x - p.x, other.z - p.z);
        }
        if (p.bumpTimer <= 0) {
          p.mode = 'walk';
          p.mood = p.baseMood;
          p.bumpPartnerIdx = -1;
          // Sidestep cleanly past the person we bumped into!
          p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + (i % 2 === 0 ? 0.65 : -0.65), -2.4, 2.4);
          setPedMoodColor(i, p.mood);
          moodColorDirty = true;
        }
      } else if (p.mode === 'walking-to-car') {
        const car = p.targetCarIdx >= 0 && p.targetCarIdx < carN ? vehicles[p.targetCarIdx] : null;
        if (!car || car.state !== 'parked') {
          p.mode = 'walk';
          p.targetCarIdx = -1;
        } else {
          // Walk directly toward the driver's side door!
          const doorX = car.worldX - Math.cos(car.yaw) * (car.width * 0.5 + 0.65);
          const doorZ = car.worldZ + Math.sin(car.yaw) * (car.width * 0.5 + 0.65);
          const dx = doorX - p.x;
          const dz = doorZ - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 1.25) {
            // Board the car, start the engine, and pull out into traffic!
            p.mode = 'in-car';
            car.driverPedIdx = i;
            car.waitingPedIdx = -1;
            const sp = parkingSpots[car.parkSpotIdx];
            if (sp) {
              const entryAlong = car.axis === 'x' ? sp.entryX : sp.entryZ;
              car.state = 'pulling-out';
              car.maneuverT = 0;
              car.maneuverDur = sp.isGarage ? 4.8 : 3.4;
              car.startX = car.axis === 'x' ? entryAlong + car.dir * 6 : car.laneCoord;
              car.startY = car.baseY;
              car.startZ = car.axis === 'z' ? entryAlong + car.dir * 6 : car.laneCoord;
              car.startYaw =
                car.axis === 'z'
                  ? car.dir === 1
                    ? 0
                    : Math.PI
                  : car.dir === 1
                    ? Math.PI / 2
                    : -Math.PI / 2;
            }
            continue;
          } else {
            const step = Math.min(dist, 2.25 * agentDt);
            p.x += (dx / dist) * step;
            p.z += (dz / dist) * step;
            p.yaw = Math.atan2(dx, dz);
            steerAroundObstacles(p, agentDt);
          }
        }
      } else if (p.mode === 'walking-to-building') {
        const entrance = p.buildingTargetIdx >= 0 ? buildingEntrances[p.buildingTargetIdx] : null;
        if (!entrance) {
          p.mode = 'walk';
          p.buildingTargetIdx = -1;
        } else {
          const dx = entrance.x - p.x;
          const dz = entrance.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 1.8) {
            const inwardX = -Math.sin(entrance.yaw ?? 0);
            const inwardZ = -Math.cos(entrance.yaw ?? 0);
            p.mode = 'inside-building';
            p.bumpTimer = 9 + (p.phase % 1) * 18;
            p.x = entrance.x + inwardX * 4.2;
            p.z = entrance.z + inwardZ * 4.2;
            p.y = entrance.y ?? p.y;
            p.yaw = Math.atan2(inwardX, inwardZ);
          } else {
            const step = Math.min(dist, 2.15 * agentDt);
            p.x += (dx / Math.max(0.001, dist)) * step;
            p.z += (dz / Math.max(0.001, dist)) * step;
            p.yaw = Math.atan2(dx, dz);
            steerAroundObstacles(p, agentDt);
          }
        }
      } else if (p.mode === 'inside-building') {
        p.bumpTimer -= agentDt;
        const entrance = p.buildingTargetIdx >= 0 ? buildingEntrances[p.buildingTargetIdx] : null;
        if (entrance) {
          const inwardX = -Math.sin(entrance.yaw ?? 0);
          const inwardZ = -Math.cos(entrance.yaw ?? 0);
          const activityPhase = p.phase + elapsed * 0.18;
          p.x = entrance.x + inwardX * 4.2 + Math.sin(activityPhase) * 1.25;
          p.z = entrance.z + inwardZ * 4.2 + Math.cos(activityPhase) * 1.25;
          p.y = entrance.y ?? p.y;
          p.yaw = Math.atan2(entrance.x - p.x, entrance.z - p.z);
        }
        if (p.bumpTimer <= 0) {
          const label = `${entrance?.label ?? ''} ${entrance?.kind ?? ''}`.toLowerCase();
          p.streetActivity =
            entrance?.activity ??
            (label.includes('coffee') || label.includes('cafe') || label.includes('starbucks')
              ? 'coffee'
              : label.includes('shop') || label.includes('store') || label.includes('market') || label.includes('retail')
                ? 'bag-carry'
                : label.includes('museum') || label.includes('gallery') || label.includes('park') ||
                label.includes('observatory') || label.includes('castle') || label.includes('temple') ||
                label.includes('pyramid') || label.includes('cinema') || label.includes('arcade') ||
                label.includes('landmark') || label.includes('tower')
                  ? 'photo'
                  : label.includes('airport') || label.includes('station') || label.includes('terminal')
                    ? 'map'
                    : label.includes('office') || label.includes('bank') || label.includes('petrol') || label.includes('fuel')
                      ? 'phone'
                      : label.includes('gym') || label.includes('fitness')
                        ? 'stretch'
                        : 'none');
          p.mood = 'interacting';
          p.bumpCooldown = Math.max(p.bumpCooldown, 2.5);
          p.mode = 'leaving-building';
        }
      } else if (p.mode === 'leaving-building') {
        const entrance = p.buildingTargetIdx >= 0 ? buildingEntrances[p.buildingTargetIdx] : null;
        if (!entrance) {
          p.mode = 'walk';
          p.buildingTargetIdx = -1;
        } else {
          const dx = entrance.x - p.x;
          const dz = entrance.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 1.55) {
            const inwardX = -Math.sin(entrance.yaw ?? 0);
            const inwardZ = -Math.cos(entrance.yaw ?? 0);
            p.x = entrance.x - inwardX * 1.6;
            p.z = entrance.z - inwardZ * 1.6;
            p.y = entrance.y ?? p.y;
            p.pos = p.axis === 'x' ? p.x : p.z;
            p.sidewalkCoord = p.axis === 'x' ? p.z : p.x;
            p.mode = 'walk';
            p.buildingTargetIdx = -1;
            p.buildingCooldown = 35 + (p.phase % 1) * 30;
          } else {
            const step = Math.min(dist, 2.15 * agentDt);
            p.x += (dx / Math.max(0.001, dist)) * step;
            p.z += (dz / Math.max(0.001, dist)) * step;
            p.yaw = Math.atan2(dx, dz);
          }
        }
      } else if (p.mode === 'walk') {
        p.buildingCooldown = Math.max(0, p.buildingCooldown - agentDt);
        if (!crowdDriven && buildingEntrances.length > 0 && p.buildingCooldown <= 0 && p.archetype === 'business' && p.targetCarIdx === -1 && p.mood !== 'angry') {
          let target = -1;
          let bestDistanceSq = 34 * 34;
          for (let entranceIdx = 0; entranceIdx < buildingEntrances.length; entranceIdx++) {
            const entrance = buildingEntrances[entranceIdx];
            const dx = entrance.x - p.x;
            const dz = entrance.z - p.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < bestDistanceSq) { bestDistanceSq = dSq; target = entranceIdx; }
          }
          if (target !== -1 && Math.sin(elapsed * 0.12 + p.phase) > 0.94) {
            p.mode = 'walking-to-building';
            p.buildingTargetIdx = target;
            p.buildingCooldown = 70 + (p.phase % 1) * 55;
            continue;
          }
        }
        if (!crowdDriven) {
          let pausedForInteraction = false;
          if (playerNearGround && playerLocalPos) {
            const pdx = playerLocalPos.x - p.x;
            const pdz = playerLocalPos.z - p.z;
            const pDistSq = pdx * pdx + pdz * pdz;
            if (pDistSq < 110 && p.archetype === 'leisure' && p.mood !== 'angry') {
              pausedForInteraction = pDistSq < 64;
            }
          }

          const landmarkPause =
            (p.archetype === 'leisure' || p.streetActivity === 'window-shopping' || p.streetActivity === 'photo') &&
            Math.sin(elapsed * (p.streetActivity === 'photo' ? 0.22 : 0.42) + p.landmarkLookPhase) > (p.streetActivity === 'photo' ? 0.45 : 0.84);
          const pauseWave = p.mood === 'interacting' ? Math.sin(elapsed * 0.55 + p.phase) : 1;
          if (!pausedForInteraction && !landmarkPause && pauseWave > -0.15) {
            const schedulePace = p.archetype === 'business'
              ? 0.88 + citySchedule.commute * 0.24
              : 0.78 + citySchedule.leisure * 0.22 + citySchedule.nightlife * 0.08;
            p.pos += p.speed * schedulePace * p.dir * agentDt;
            if (p.dir === 1 && p.pos > p.maxBound) p.dir = -1;
            if (p.dir === -1 && p.pos < p.minBound) p.dir = 1;
          }
          const meanderTarget = p.archetype === 'leisure' ? Math.sin(elapsed * 0.6 + p.phase) * 0.45 : 0;
          p.lateralOffset = THREE.MathUtils.damp(p.lateralOffset, meanderTarget, 1.8, agentDt);
          p.x = p.axis === 'x' ? p.pos : p.sidewalkCoord + p.lateralOffset;
          p.z = p.axis === 'z' ? p.pos : p.sidewalkCoord + p.lateralOffset;
          p.yaw =
            p.axis === 'z'
              ? p.dir === 1
                ? 0
                : Math.PI
              : p.dir === 1
                ? Math.PI / 2
                : -Math.PI / 2;
          steerAroundObstacles(p, agentDt);
        }
      } else {
        p.x = p.fixedX;
        p.z = p.fixedZ;
        p.yaw = p.fixedYaw;
      }

      const cx = Math.floor(p.x / CELL);
      const cz = Math.floor(p.z / CELL);
      const k = hashCell(cx, cz);
      let bucket = spatialGrid.get(k);
      if (!bucket) {
        bucket = [];
        spatialGrid.set(k, bucket);
      }
      bucket.push(i);
    }

    // Pedestrian-to-Pedestrian Avoidance + Occasional Angry Bumping!
    const minPedDist = 1.12;
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      if (p.mode !== 'walk') continue;

      const cx = Math.floor(p.x / CELL);
      const cz = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = spatialGrid.get(hashCell(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b];
            if (j === i) continue;
            const other = pedestrians[j];
            if (other.mode === 'in-car') continue;
            const dx = p.x - other.x;
            const dz = p.z - other.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < minPedDist * minPedDist) {
              const d = Math.max(0.05, Math.sqrt(dSq));
              const nx = dx / d;
              const nz = dz / d;

              // Trigger an expressive ANGRY BUMP when two walkers brush shoulders closely!
              if (
                d < 0.94 &&
                other.mode === 'walk' &&
                p.bumpCooldown <= 0 &&
                other.bumpCooldown <= 0 &&
                ((i * 31 + j * 17 + Math.floor(elapsed)) % 10) < 3
              ) {
                const dur = 3.2 + ((i + j) % 3) * 0.45;
                p.mode = 'angry-bump';
                p.mood = 'angry';
                p.bumpTimer = dur;
                p.bumpCooldown = 14.0;
                p.bumpPartnerIdx = j;

                other.mode = 'angry-bump';
                other.mood = 'angry';
                other.bumpTimer = dur;
                other.bumpCooldown = 14.0;
                other.bumpPartnerIdx = i;

                // Recoil slightly apart to face each other cleanly
                const recoil = (0.82 - d) * 0.55;
                p.x += nx * recoil;
                p.z += nz * recoil;
                other.x -= nx * recoil;
                other.z -= nz * recoil;
                p.yaw = Math.atan2(other.x - p.x, other.z - p.z);
                other.yaw = Math.atan2(p.x - other.x, p.z - other.z);

                setPedMoodColor(i, 'angry');
                setPedMoodColor(j, 'angry');
                moodColorDirty = true;
                break;
              }

              if (!crowdDriven) {
                const push = (minPedDist - d) * 0.58;
                if (p.axis === 'z') {
                  p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + nx * push * 1.4, -2.1, 2.1);
                  p.pos += nz * push * 0.45;
                } else {
                  p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + nz * push * 1.4, -2.1, 2.1);
                  p.pos += nx * push * 0.45;
                }
                p.x = p.axis === 'x' ? p.pos : p.sidewalkCoord + p.lateralOffset;
                p.z = p.axis === 'z' ? p.pos : p.sidewalkCoord + p.lateralOffset;
              }
            }
          }
          if (p.mode !== 'walk') break;
        }
        if (p.mode !== 'walk') break;
      }

      if (!crowdDriven && p.mode === 'walk' && playerNearGround && playerLocalPos) {
        const dx = p.x - playerLocalPos.x;
        const dz = p.z - playerLocalPos.z;
        const dSq = dx * dx + dz * dz;
        const playerClearRadius = 1.65;
        if (dSq < playerClearRadius * playerClearRadius) {
          const d = Math.max(0.08, Math.sqrt(dSq));
          const push = (playerClearRadius - d) * 0.85;
          if (p.axis === 'z') {
            p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + (dx / d) * push, -2.2, 2.2);
            p.pos += (dz / d) * push * 0.5;
          } else {
            p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + (dz / d) * push, -2.2, 2.2);
            p.pos += (dx / d) * push * 0.5;
          }
          p.x = p.axis === 'x' ? p.pos : p.sidewalkCoord + p.lateralOffset;
          p.z = p.axis === 'z' ? p.pos : p.sidewalkCoord + p.lateralOffset;
        }
      }
    }

    // 3. Write Articulated High-Detail Citizen Matrices (with Citywide Panic Fleeing & Quest 3 LOD Stagger)
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];

      // Hide pedestrian cleanly while driving inside their car OR hijacked in God Mode!
      if (p.mode === 'in-car' || p.hijacked) {
        torsoInst.setMatrixAt(i, zeroMat);
        headInst.setMatrixAt(i, zeroMat);
        eyeInst.setMatrixAt(i, zeroMat);
        faceDetailInst.setMatrixAt(i, zeroMat);
        hairInst.setMatrixAt(i, zeroMat);
        hatInst.setMatrixAt(i, zeroMat);
        backpackInst.setMatrixAt(i, zeroMat);
        armLInst.setMatrixAt(i, zeroMat);
        armRInst.setMatrixAt(i, zeroMat);
        handLInst.setMatrixAt(i, zeroMat);
        handRInst.setMatrixAt(i, zeroMat);
        legLInst.setMatrixAt(i, zeroMat);
        legRInst.setMatrixAt(i, zeroMat);
        shoeLInst.setMatrixAt(i, zeroMat);
        shoeRInst.setMatrixAt(i, zeroMat);
        moodInst.setMatrixAt(i, zeroMat);
        continue;
      }

      // Citywide Panic AI: flee rapidly away from God Mode grab/explosion center!
      const isPanicking = (p.panicTimer ?? 0) > 0;
      if (isPanicking) {
        p.panicTimer = Math.max(0, (p.panicTimer ?? 0) - safeDt);
        const fdx = p.x - (p.panicAwayX ?? 0);
        const fdz = p.z - (p.panicAwayZ ?? 0);
        const fLen = Math.hypot(fdx, fdz) || 1;
        const fleeSpeed = 4.9;
        p.x += (fdx / fLen) * fleeSpeed * safeDt;
        p.z += (fdz / fLen) * fleeSpeed * safeDt;
        p.yaw = Math.atan2(fdx, fdz);
        p.crowdMoving = true;
      }

      // Quest 3 90Hz LOD throttle: update distant (>140m) pedestrians every 2nd frame
      if (playerLocalPos && !isPanicking && conversingNpcIdx !== i) {
        const pdx = p.x - playerLocalPos.x;
        const pdz = p.z - playerLocalPos.z;
        if (pdx * pdx + pdz * pdz > 140 * 140 && ((i + frameCounter) & 1) === 1) {
          continue;
        }
      }

      const x = p.x;
      const z = p.z;
      let yaw = p.yaw;
      let stride = 0;
      let isWavingAtPlayer = false;
      let isGazingLandmark = false;

      const isConversing = conversingNpcIdx === i;
      if (isConversing) {
        stride = 0;
      } else if (p.mode === 'walk') {
        if (crowdDriven && p.crowdState) {
          if (p.crowdMoving) {
            const pace = p.crowdDensityPace ?? 1.0;
            stride = elapsed * p.speed * pace * 4.5 + p.phase;
          } else {
            stride = 0;
          }
        } else {
          const landmarkPause =
            (p.archetype === 'leisure' || p.streetActivity === 'window-shopping' || p.streetActivity === 'photo') &&
            Math.sin(elapsed * (p.streetActivity === 'photo' ? 0.22 : 0.42) + p.landmarkLookPhase) > (p.streetActivity === 'photo' ? 0.45 : 0.84);
          const pauseWave = p.mood === 'interacting' ? Math.sin(elapsed * 0.55 + p.phase) : 1;
          isGazingLandmark = landmarkPause;
          if (!landmarkPause && pauseWave > -0.15) {
            stride = elapsed * p.speed * 4.5 + p.phase;
          }
        }
      } else if (p.mode === 'walking-to-car' || p.mode === 'walking-to-building' || p.mode === 'leaving-building') {
        stride = elapsed * 2.25 * 4.6 + p.phase;
      }

      const s = p.scale;
      let headYawOff = 0;
      let headPitch = 0;

      if (p.mode !== 'angry-bump' && p.mode !== 'walking-to-car' && playerNearGround && playerLocalPos) {
        const pdx = playerLocalPos.x - x;
        const pdz = playerLocalPos.z - z;
        const pDist = Math.hypot(pdx, pdz);
        if (pDist < 11.5) {
          const toPlayerYaw = Math.atan2(pdx, pdz);
          if (p.archetype === 'leisure' && p.mood !== 'angry' && pDist < 8.5) {
            isWavingAtPlayer = true;
            stride = 0;
            yaw = toPlayerYaw;
            headPitch = -Math.min(0.45, Math.max(0, (playerLocalPos.y - 1.6) / Math.max(3, pDist)) * 0.65);
          } else {
            let diff = toPlayerYaw - yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            headYawOff = THREE.MathUtils.clamp(diff, -0.85, 0.85);
            headPitch = -Math.min(0.38, Math.max(0, (playerLocalPos.y - 1.7) / Math.max(4, pDist)) * 0.5);
          }
        }
      }

      if (!isWavingAtPlayer && isGazingLandmark) {
        yaw = Math.atan2(-x, -z);
        headPitch = -0.34;
      }

      const isWalking = (p.mode === 'walk' || p.mode === 'walking-to-car' || p.mode === 'walking-to-building' || p.mode === 'leaving-building') && stride !== 0;
      const legSwing = isWalking ? Math.sin(stride) * (p.mood === 'angry' ? 0.58 : 0.44) : 0;
      const bob = isWalking ? Math.abs(Math.sin(stride)) * 0.055 * s : 0;

      let armLPitch = -legSwing * 0.68;
      let armRPitch = legSwing * 0.68;
      let armLRoll = 0.05;
      let armRRoll = -0.05;
      let torsoLean = 0;

      if (isConversing) {
        // Conversation cycles between listening, explaining and brief emphasis gestures.
        // Per-NPC phase offsets prevent a whole crowd from moving in synchronized loops.
        const talkPhase = elapsed * 1.55 + p.phase;
        const speaking = Math.sin(talkPhase) > -0.12;
        const emphasis = Math.max(0, Math.sin(talkPhase * 0.72 + p.phase * 0.4));
        headPitch = Math.sin(talkPhase * 2.0) * (speaking ? 0.13 : 0.2) - (speaking ? 0.015 : 0.055);
        headYawOff = Math.sin(talkPhase * 0.82) * 0.12;
        if (speaking) {
          armLPitch = -0.62 + Math.sin(talkPhase * 2.1) * 0.2;
          armRPitch = -0.78 + Math.cos(talkPhase * 2.35) * 0.25 - emphasis * 0.22;
          armLRoll = 0.12 + emphasis * 0.08;
          armRRoll = -0.14 - emphasis * 0.12;
        } else {
          // Relaxed listener posture with small nods rather than constant hand-waving.
          armLPitch = -0.3 + Math.sin(talkPhase * 0.55) * 0.06;
          armRPitch = -0.36 + Math.cos(talkPhase * 0.62) * 0.07;
          armLRoll = 0.04;
          armRRoll = -0.04;
        }
      } else if (p.mode === 'angry-bump') {
        // Heated shoulder-bump argument: lean forward, shake head rapidly, throw both arms in frustration!
        torsoLean = 0.16;
        headYawOff += Math.sin(elapsed * 12.5 + p.phase) * 0.36;
        armLPitch = -1.75 + Math.sin(elapsed * 11.5 + p.phase) * 0.72;
        armRPitch = -1.9 + Math.cos(elapsed * 12.2 + p.phase) * 0.75;
        armLRoll = 0.38;
        armRRoll = -0.38;
      } else if (isWavingAtPlayer) {
        armRPitch = -2.65;
        armRRoll = -0.45 + Math.sin(elapsed * 9.5 + p.phase) * 0.34;
        armLPitch = -0.25;
      } else if (isGazingLandmark) {
        armRPitch = -1.15;
        armLPitch = -0.3;
      } else if (p.mood === 'nervous') {
        headYawOff += Math.sin(elapsed * 5.8 + p.phase) * 0.62;
        torsoLean = 0.12;
        armLPitch = -0.52 + Math.sin(elapsed * 9.0 + p.phase) * 0.12;
        armRPitch = -0.45 + Math.cos(elapsed * 8.4 + p.phase) * 0.12;
      } else if (p.mood === 'angry') {
        torsoLean = 0.11;
        headYawOff += Math.sin(elapsed * 7.2 + p.phase) * 0.22;
        armLPitch = -1.35 + Math.sin(elapsed * 8.5 + p.phase) * 0.62;
        armRPitch = -1.62 + Math.cos(elapsed * 9.2 + p.phase) * 0.68;
        armLRoll = 0.24;
        armRRoll = -0.24;
      } else if (p.crowdState === 'reacting-cheer') {
        headPitch = -0.45;
        armLPitch = -2.55 + Math.sin(elapsed * 8.5 + p.phase) * 0.25;
        armRPitch = -2.6 + Math.cos(elapsed * 8.8 + p.phase) * 0.25;
        armLRoll = 0.32;
        armRRoll = -0.32;
      } else if (p.crowdState === 'in-group') {
        if (p.crowdSpeaking) {
          headPitch += Math.sin(elapsed * 4.2 + p.phase) * 0.14;
          headYawOff += Math.sin(elapsed * 2.2 + p.phase) * 0.18;
          armLPitch = -0.92 + Math.sin(elapsed * 4.6 + p.phase) * 0.36;
          armRPitch = -1.05 + Math.cos(elapsed * 5.0 + p.phase) * 0.42;
          armLRoll = 0.18;
          armRRoll = -0.18;
        } else {
          // Attentive group listener: periodic nodding & relaxed posture
          headPitch += Math.sin(elapsed * 2.6 + p.phase) * 0.12;
          armLPitch = -0.28;
          armRPitch = -0.35 + Math.sin(elapsed * 1.5 + p.phase) * 0.08;
        }
      } else if (p.mood === 'chatting') {
        headPitch += Math.sin(elapsed * 3.4 + p.phase) * 0.16;
        headYawOff += Math.sin(elapsed * 1.4 + p.phase) * 0.14;
        armLPitch = -0.75 + Math.sin(elapsed * 3.8 + p.phase) * 0.32;
        armRPitch = -0.82 + Math.cos(elapsed * 4.2 + p.phase) * 0.36;
      } else if (p.mood === 'interacting') {
        headPitch += 0.22;
        armRPitch = -0.95 + Math.sin(elapsed * 2.1 + p.phase) * 0.12;
        armLPitch = -0.38;
      }

      // A varied street-life layer: phone checking, taking photos, coffee breaks,
      // map reading, pointing things out, stretching and browsing shop windows.
      if (!isConversing && p.mode !== 'angry-bump' && !isWavingAtPlayer && !isPanicking) {
        const activityPhase = elapsed * 2.1 + p.phase;
        switch (p.streetActivity) {
          case 'phone': armLPitch = -1.08; armRPitch = -1.2 + Math.sin(activityPhase) * 0.08; headPitch = 0.28; break;
          case 'photo': armLPitch = -1.5; armRPitch = -1.48; headPitch = -0.12; torsoLean = 0.04; break;
          case 'coffee': armRPitch = -1.32 + Math.sin(activityPhase * 0.55) * 0.1; headPitch = 0.1; break;
          case 'map': armLPitch = -1.18; armRPitch = -0.92; headPitch = 0.32; break;
          case 'pointing': armRPitch = -1.85; armRRoll = -0.12; headYawOff = Math.sin(activityPhase * 0.3) * 0.18; break;
          case 'stretch': armLPitch = -2.05 + Math.sin(activityPhase * 0.4) * 0.12; armRPitch = -2.05 - Math.sin(activityPhase * 0.4) * 0.12; torsoLean = -0.06; break;
          case 'calling': armRPitch = -1.72; headYawOff = 0.18; break;
          case 'bag-carry': armLPitch = -0.12; armRPitch = -0.1; break;
          case 'window-shopping': headYawOff = Math.sin(activityPhase * 0.28) * 0.52; headPitch = -0.08; break;
        }
      }

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const y0 = (p.y || PED_GROUND_Y) + bob;

      dummy.position.set(x, y0 + 1.06 * s, z);
      dummy.rotation.set(torsoLean, yaw, 0, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      torsoInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, y0 + 1.57 * s, z);
      dummy.rotation.set(headPitch, yaw + headYawOff, 0, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);
      eyeInst.setMatrixAt(i, dummy.matrix);
      faceDetailInst.setMatrixAt(i, dummy.matrix);
      // Vary hair volume slightly per pedestrian (short crop vs medium wave vs fuller crown)
      const hairStyleMod = i % 3 === 0 ? 1.08 : i % 3 === 1 ? 0.96 : 1.02;
      dummy.scale.set(s * hairStyleMod, s * (i % 4 === 0 ? 1.12 : 1.0), s * hairStyleMod);
      dummy.updateMatrix();
      hairInst.setMatrixAt(i, dummy.matrix);

      // A small share of commuters and students carry backpacks, adding outfit variety.
      if (i % 8 === 0 && !p.isBeachgoer) {
        dummy.position.set(x, y0 + 1.05 * s, z);
        dummy.rotation.set(torsoLean * 0.25, yaw, 0, 'YXZ');
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        backpackInst.setMatrixAt(i, dummy.matrix);
      } else {
        dummy.position.set(x, -10, z);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        backpackInst.setMatrixAt(i, dummy.matrix);
      }

      // ~42% of pedestrians wear hats (fedoras, sun hats, baseball caps, beanies)
      if (i % 7 < 3) {
        const hatStyleZ = i % 2 === 0 ? 1.12 : 0.95; // Baseball cap visor vs fedora/beanie
        dummy.scale.set(s * 0.98, s * (i % 3 === 0 ? 1.15 : 0.95), s * hatStyleZ);
        dummy.updateMatrix();
        hatInst.setMatrixAt(i, dummy.matrix);
      } else {
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        hatInst.setMatrixAt(i, dummy.matrix);
      }

      const shoulderOff = 0.24 * s;
      dummy.position.set(x - cosY * shoulderOff, y0 + 1.3 * s, z + sinY * shoulderOff);
      dummy.rotation.set(armLPitch, yaw, armLRoll, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      armLInst.setMatrixAt(i, dummy.matrix);
      handLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + cosY * shoulderOff, y0 + 1.3 * s, z - sinY * shoulderOff);
      dummy.rotation.set(armRPitch, yaw, armRRoll, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      armRInst.setMatrixAt(i, dummy.matrix);
      handRInst.setMatrixAt(i, dummy.matrix);

      const hipOff = 0.115 * s;
      dummy.position.set(x - cosY * hipOff, y0 + 0.73 * s, z + sinY * hipOff);
      dummy.rotation.set(legSwing, yaw, 0, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      legLInst.setMatrixAt(i, dummy.matrix);
      shoeLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + cosY * hipOff, y0 + 0.73 * s, z - sinY * hipOff);
      dummy.rotation.set(-legSwing, yaw, 0, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      legRInst.setMatrixAt(i, dummy.matrix);
      shoeRInst.setMatrixAt(i, dummy.matrix);

      // Remove gamey always-on floating diamonds (fixes screenshot 194655!):
      // Only show a compact floating marker during active heated shoulder-bump arguments!
      if (p.mode === 'angry-bump') {
        const hover = Math.sin(elapsed * 6.0 + p.phase) * 0.06;
        dummy.position.set(x, y0 + 2.02 * s + hover, z);
        dummy.rotation.set(0, elapsed * 3.0 + p.phase, 0);
        dummy.scale.setScalar(s * 0.9);
      } else {
        dummy.scale.setScalar(0.0001);
        dummy.position.set(x, -10, z);
      }
      dummy.updateMatrix();
      moodInst.setMatrixAt(i, dummy.matrix);
    }

    // Update subtle grounded focus ring under active/nearest talkable NPC
    const ringTargetIdx =
      conversingNpcIdx !== null && conversingNpcIdx >= 0 && conversingNpcIdx < pedN
        ? conversingNpcIdx
        : nearestTalkableNpcIdx;
    if (ringTargetIdx >= 0 && ringTargetIdx < pedN && pedestrians[ringTargetIdx].mode !== 'in-car') {
      const rp = pedestrians[ringTargetIdx];
      focusRingMesh.visible = true;
      focusRingMesh.position.set(rp.x, (rp.y || PED_GROUND_Y) + 0.04, rp.z);
      const pulse = 1.0 + Math.sin(elapsed * 4.2) * 0.06;
      focusRingMesh.scale.setScalar(pulse);
      focusRingMat.color.set(conversingNpcIdx === ringTargetIdx ? '#38bdf8' : '#fbbf24');
    } else {
      focusRingMesh.visible = false;
    }

    if (pedN > 0) {
      torsoInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      eyeInst.instanceMatrix.needsUpdate = true;
      faceDetailInst.instanceMatrix.needsUpdate = true;
      hairInst.instanceMatrix.needsUpdate = true;
      hatInst.instanceMatrix.needsUpdate = true;
      backpackInst.instanceMatrix.needsUpdate = true;
      armLInst.instanceMatrix.needsUpdate = true;
      armRInst.instanceMatrix.needsUpdate = true;
      handLInst.instanceMatrix.needsUpdate = true;
      handRInst.instanceMatrix.needsUpdate = true;
      legLInst.instanceMatrix.needsUpdate = true;
      legRInst.instanceMatrix.needsUpdate = true;
      shoeLInst.instanceMatrix.needsUpdate = true;
      shoeRInst.instanceMatrix.needsUpdate = true;
      moodInst.instanceMatrix.needsUpdate = true;
      if (moodColorDirty && moodInst.instanceColor) {
        moodInst.instanceColor.needsUpdate = true;
      }
    }
  };

  const getNearestNpc = (playerLocalPos: THREE.Vector3, maxDist = 5.8): NearestNpcSnapshot | null => {
    let bestIdx = -1;
    let bestDistSq = maxDist * maxDist;
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      if (p.mode === 'in-car') continue;
      const pedY = p.y || PED_GROUND_Y;
      if (Math.abs(playerLocalPos.y - pedY) > 7.5) continue;
      const dx = p.x - playerLocalPos.x;
      const dz = p.z - playerLocalPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    nearestTalkableNpcIdx = bestIdx;
    if (bestIdx < 0) return null;
    const bp = pedestrians[bestIdx];
    return {
      npcId: bestIdx,
      localX: bp.x,
      localY: bp.y || PED_GROUND_Y,
      localZ: bp.z,
      distance: Math.sqrt(bestDistSq),
      mood: bp.mood,
      archetype: bp.archetype,
      wasBumped: bp.mode === 'angry-bump' || bp.bumpCooldown > 6,
    };
  };

  const setConversingNpc = (npcId: number | null, playerLocalPos?: THREE.Vector3) => {
    conversingNpcIdx = npcId;
    if (playerLocalPos) {
      conversingPlayerX = playerLocalPos.x;
      conversingPlayerZ = playerLocalPos.z;
    }
  };

  const setNpcMood = (npcId: number, mood: PedMood) => {
    if (npcId < 0 || npcId >= pedN) return;
    const p = pedestrians[npcId];
    p.mood = mood;
    p.baseMood = mood;
    if (mood !== 'angry' && p.mode === 'angry-bump') {
      p.mode = 'walk';
      p.bumpTimer = 0;
    }
    setPedMoodColor(npcId, mood);
    if (moodInst.instanceColor) moodInst.instanceColor.needsUpdate = true;
  };

  const syncPedMoodVisual = (npcId: number, mood: PedMood) => {
    if (npcId < 0 || npcId >= pedN) return;
    setPedMoodColor(npcId, mood);
    if (moodInst.instanceColor) moodInst.instanceColor.needsUpdate = true;
  };

  const dispose = () => {
    chassisGeo.dispose();
    chassisMat.dispose();
    cabinGeo.dispose();
    cabinMat.dispose();
    glassGeo.dispose();
    glassMat.dispose();
    handleGeo.dispose();
    handleMat.dispose();
    headlightGeo.dispose();
    headlightMat.dispose();
    taillightGeo.dispose();
    taillightMat.dispose();
    wheelGeo.dispose();
    wheelMat.dispose();
    rimGeo.dispose();
    rimMat.dispose();
    pedGeos.torso.dispose();
    pedGeos.head.dispose();
    pedGeos.eyes.dispose();
    pedGeos.faceDetails.dispose();
    pedGeos.hair.dispose();
    pedGeos.hat.dispose();
    backpackGeo.dispose();
    pedGeos.armL.dispose();
    pedGeos.armR.dispose();
    pedGeos.handL.dispose();
    pedGeos.handR.dispose();
    pedGeos.leg.dispose();
    pedGeos.shoe.dispose();
    torsoMat.dispose();
    headMat.dispose();
    eyeMat.dispose();
    faceDetailMat.dispose();
    hairMat.dispose();
    hatMat.dispose();
    backpackMat.dispose();
    armMat.dispose();
    skinMat.dispose();
    legMat.dispose();
    shoeMat.dispose();
    moodGeo.dispose();
    moodMat.dispose();
    focusRingGeo.dispose();
    focusRingMat.dispose();
  };

  const hijackNearestEntity = (
    localOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number
  ): GrabbableEntitySpec | null => {
    let bestScore = maxRange;
    let bestKind: 'car' | 'ped' | null = null;
    let bestIdx = -1;

    const scorePt = (cx: number, cy: number, cz: number, bonusR: number): number => {
      const dx = cx - localOrigin.x;
      const dy = cy - localOrigin.y;
      const dz = cz - localOrigin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxRange + bonusR) return 1e9;
      if (rayDir) {
        const proj = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
        if (proj < -1.5) return 1e9;
        const perp = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - proj * proj));
        if (perp > 3.2 + proj * 0.22 + bonusR) return 1e9;
        return perp * 1.55 + dist * 0.35;
      }
      return dist;
    };

    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      if (v.hijacked) continue;
      const sc = scorePt(v.worldX, v.yHeight + v.height * 0.5, v.worldZ, v.length * 0.35);
      if (sc < bestScore) {
        bestScore = sc;
        bestKind = 'car';
        bestIdx = i;
      }
    }

    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      if (p.hijacked || p.mode === 'in-car') continue;
      const sc = scorePt(p.x, (p.y || PED_GROUND_Y) + 0.9, p.z, 1.3);
      if (sc < bestScore) {
        bestScore = sc;
        bestKind = 'ped';
        bestIdx = i;
      }
    }

    if (!bestKind || bestIdx < 0) return null;

    if (bestKind === 'car') {
      const v = vehicles[bestIdx];
      v.hijacked = true;
      chassisInst.setMatrixAt(bestIdx, zeroMat);
      cabinInst.setMatrixAt(bestIdx, zeroMat);
      headlightInst.setMatrixAt(bestIdx, zeroMat);
      taillightInst.setMatrixAt(bestIdx, zeroMat);
      for (let w = 0; w < 4; w++) wheelInst.setMatrixAt(bestIdx * 4 + w, zeroMat);
      chassisInst.instanceMatrix.needsUpdate = true;
      cabinInst.instanceMatrix.needsUpdate = true;
      headlightInst.instanceMatrix.needsUpdate = true;
      taillightInst.instanceMatrix.needsUpdate = true;
      wheelInst.instanceMatrix.needsUpdate = true;
      return {
        kind: 'car',
        label:
          v.kind === 'bus'
            ? 'City Bus'
            : v.kind === 'truck'
              ? 'Cargo Truck'
              : v.kind === 'suv'
                ? 'SUV'
                : 'City Car',
        x: v.worldX,
        y: v.yHeight + v.height * 0.55,
        z: v.worldZ,
        yaw: v.yaw,
        scaleX: v.width,
        scaleY: v.height * 1.15,
        scaleZ: v.length,
        colorHex: v.paintHex ?? '#f59e0b',
        mass: v.kind === 'bus' ? 6.5 : v.kind === 'truck' ? 5.2 : 2.1,
        organic: false,
        subKind: v.kind,
      };
    }

    const p = pedestrians[bestIdx];
    p.hijacked = true;
    torsoInst.setMatrixAt(bestIdx, zeroMat);
    headInst.setMatrixAt(bestIdx, zeroMat);
    eyeInst.setMatrixAt(bestIdx, zeroMat);
    faceDetailInst.setMatrixAt(bestIdx, zeroMat);
    hairInst.setMatrixAt(bestIdx, zeroMat);
    hatInst.setMatrixAt(bestIdx, zeroMat);
    backpackInst.setMatrixAt(bestIdx, zeroMat);
    armLInst.setMatrixAt(bestIdx, zeroMat);
    armRInst.setMatrixAt(bestIdx, zeroMat);
    handLInst.setMatrixAt(bestIdx, zeroMat);
    handRInst.setMatrixAt(bestIdx, zeroMat);
    legLInst.setMatrixAt(bestIdx, zeroMat);
    legRInst.setMatrixAt(bestIdx, zeroMat);
    shoeLInst.setMatrixAt(bestIdx, zeroMat);
    shoeRInst.setMatrixAt(bestIdx, zeroMat);
    moodInst.setMatrixAt(bestIdx, zeroMat);
    torsoInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    hairInst.instanceMatrix.needsUpdate = true;
    hatInst.instanceMatrix.needsUpdate = true;
    backpackInst.instanceMatrix.needsUpdate = true;
    armLInst.instanceMatrix.needsUpdate = true;
    armRInst.instanceMatrix.needsUpdate = true;
    handLInst.instanceMatrix.needsUpdate = true;
    handRInst.instanceMatrix.needsUpdate = true;
    legLInst.instanceMatrix.needsUpdate = true;
    legRInst.instanceMatrix.needsUpdate = true;
    shoeLInst.instanceMatrix.needsUpdate = true;
    shoeRInst.instanceMatrix.needsUpdate = true;
    moodInst.instanceMatrix.needsUpdate = true;

    return {
      kind: 'pedestrian',
      label: p.archetype === 'business' ? 'Commuter' : 'Pedestrian',
      x: p.x,
      y: (p.y || PED_GROUND_Y) + 0.95 * p.scale,
      z: p.z,
      yaw: p.yaw,
      scaleX: 0.65 * p.scale,
      scaleY: 1.72 * p.scale,
      scaleZ: 0.55 * p.scale,
      colorHex: p.shirtHex ?? '#3b82f6',
      mass: 0.65,
      organic: true,
    };
  };

  const triggerPanic = (localX: number, localZ: number, radius: number) => {
    const rSq = radius * radius;
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      if (p.hijacked || p.mode === 'in-car') continue;
      const dx = p.x - localX;
      const dz = p.z - localZ;
      if (dx * dx + dz * dz < rSq) {
        p.panicTimer = 6.5 + rand() * 5.0;
        p.panicAwayX = localX;
        p.panicAwayZ = localZ;
        p.mood = 'nervous';
        setPedMoodColor(i, 'nervous');
      }
    }
    if (moodInst.instanceColor) moodInst.instanceColor.needsUpdate = true;
  };

  const restoreAllHijacked = () => {
    for (let i = 0; i < carN; i++) {
      vehicles[i].hijacked = false;
    }
    for (let i = 0; i < pedN; i++) {
      pedestrians[i].hijacked = false;
      pedestrians[i].panicTimer = 0;
      pedestrians[i].mood = pedestrians[i].baseMood;
      setPedMoodColor(i, pedestrians[i].baseMood);
    }
    if (moodInst.instanceColor) moodInst.instanceColor.needsUpdate = true;
  };

  return {
    group,
    carCount: carN,
    pedestrianCount: pedN,
    moodCounts,
    crowdAgents: pedestrians,
    update,
    getNearestNpc,
    setConversingNpc,
    setNpcMood,
    syncPedMoodVisual,
    hijackNearestEntity,
    triggerPanic,
    restoreAllHijacked,
    dispose,
  };
}

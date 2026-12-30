import * as THREE from 'three';
import { buildBusBody, buildCarBody, buildCarCabin, buildLorryBody, buildWheel, cabinStyle } from './carBody';
import { getDestinationById, laneSide } from '../data/destinations';
import { createHeadlightBeams, GroundShadows, isMoverNight } from './moverGround';
import { citizenLook, PeopleRenderer, type PersonPose } from './people';
import { getCitySchedule } from './worldSystems';
import { streetLifeAt, type StreetLife } from './placement';

const DEFAULT_STREET_LIFE = streetLifeAt('crisp-noon', 0);
import { slideTo, street, type StreetMap } from './streetMap';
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
  /** Emergency vehicles on the move, for traffic to stop for. */
  sirens: Array<{ x: number; z: number; parked: boolean }>;
  update: (
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    crowdDriven?: boolean,
    streetLife?: StreetLife
  ) => void;
  getNearestNpc: (playerLocalPos: THREE.Vector3, maxDist?: number) => NearestNpcSnapshot | null;
  setConversingNpc: (npcId: number | null, playerLocalPos?: THREE.Vector3) => void;
  setNpcMood: (npcId: number, mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting') => void;
  syncPedMoodVisual: (npcId: number, mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting') => void;
  hijackNearestEntity: (
    localOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number,
    /** Cars alone: driven off, or only looked at. */
    cars?: 'take' | 'look'
  ) => GrabbableEntitySpec | null;
  triggerPanic: (localX: number, localZ: number, radius: number) => void;
  restoreAllHijacked: () => void;
  /** Puts one of those carried off back on their feet at a place. */
  standUp: (localX: number, localZ: number) => boolean;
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
/** What passers-by are busy with; most are simply walking. */
const ACTIVITY_SHARES: Array<[StreetActivity, number]> = [
  ['phone', 0.14], ['calling', 0.07], ['coffee', 0.09], ['bag-carry', 0.12], ['window-shopping', 0.1], ['photo', 0.03], ['map', 0.02], ['pointing', 0.02], ['stretch', 0.01],
];
function pickActivity(roll: number): StreetActivity {
  for (const [activity, share] of ACTIVITY_SHARES) if ((roll -= share) < 0) return activity;
  return 'none';
}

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
  /** Seconds a manoeuvre has had no room to go on. */
  blocked: number;
  hijacked?: boolean;
  /** Off the streets at this hour. */
  away?: boolean;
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
  /** At home at this hour. */
  away?: boolean;
  rank?: number;
  gait?: number;
  gaitX?: number;
  gaitZ?: number;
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
 * Collision-Free, Bridge-Climbing, Surroundings-Aware Living City Simulation:
 * - Vehicles smoothly drive UP bridge approach ramps, cross spans, and descend cleanly with true slope pitch!
 * - Cars brake for traffic ahead, red lights, parking vehicles, AND crossing pedestrians
 * - Cars actively pull into real surface parking lots & multi-level parking garages, park, and pull back out!
 * - Pedestrians actively steer around buildings, bridge piers, pillars, and parked cars (ZERO wall clipping!)
 * - Pedestrians occasionally bump into each other, recoil, face off angrily, wave arms, and storm off
 * - Pedestrians walk to parked cars, open the door, get in, start up the car, and drive away (and exit when parking!)
 */
interface Body { x: number; y: number; z: number; yaw: number; length: number; width: number }

/** Whether two cars, taken as boxes on the ground, come within `room` metres of one another. */
export function bodiesTouch(a: Body, b: Body, room: number): boolean {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(a.y - b.y) > 2.2 || dx * dx + dz * dz > (a.length + b.length + room * 2) ** 2 / 3) return false;
  const as = Math.sin(a.yaw), ac = Math.cos(a.yaw), bs = Math.sin(b.yaw), bc = Math.cos(b.yaw);
  const along = Math.abs(as * bs + ac * bc), across = Math.abs(ac * bs - as * bc);
  return Math.abs(dx * as + dz * ac) < a.length / 2 + (b.length * along + b.width * across) / 2 + room
    && Math.abs(dx * ac - dz * as) < a.width / 2 + (b.length * across + b.width * along) / 2 + room
    && Math.abs(dx * bs + dz * bc) < b.length / 2 + (a.length * along + a.width * across) / 2 + room
    && Math.abs(dx * bc - dz * bs) < b.width / 2 + (a.length * across + a.width * along) / 2 + room;
}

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
  // Neighbouring car parks reach into one another and into the street; a stall that does is no stall.
  const parkingSpots: ParkingSpotSpec[] = [];
  for (const spot of extras.parkingSpots ?? []) {
    const body = { x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, length: 5, width: 2.1 };
    const reachX = Math.abs(Math.sin(spot.yaw)) * 2.5 + Math.abs(Math.cos(spot.yaw)), reachZ = Math.abs(Math.cos(spot.yaw)) * 2.5 + Math.abs(Math.sin(spot.yaw));
    const inStreet = spot.y < 2 && roadSpecs.some((r) => (r.y ?? 0) < 2 && (r.axis === 'x'
      ? Math.abs(spot.z - r.center) < 6.6 + reachZ && spot.x > r.min && spot.x < r.max
      : Math.abs(spot.x - r.center) < 6.6 + reachX && spot.z > r.min && spot.z < r.max));
    if (!inStreet && !parkingSpots.some((o) => bodiesTouch(body, { x: o.x, y: o.y, z: o.z, yaw: o.yaw, length: 5, width: 2.1 }, 0))) parkingSpots.push(spot);
  }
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
      sirens: [],
      syncPedMoodVisual: () => {},
      update: () => {},
      getNearestNpc: () => null,
      setConversingNpc: () => {},
      setNpcMood: () => {},
      hijackNearestEntity: () => null,
      triggerPanic: () => {},
      restoreAllHijacked: () => {},
      standUp: () => false,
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
  const sirens: LivingCityHandle['sirens'] = [];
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
    'new-york': ['#facc15', '#facc15', '#f59e0b', '#e2e8f0', '#1e293b', '#34557f', '#8f2426', '#64748b'],
    london: ['#dc2626', '#dc2626', '#111827', '#111827', '#334155', '#e2e8f0', '#2f4d7c', '#475569'],
    tokyo: ['#f8fafc', '#e2e8f0', '#4a7da3', '#1e293b', '#b5562a', '#94a3b8', '#3d5c49'],
    paris: ['#e2e8f0', '#334155', '#2f4d7c', '#8f2426', '#64748b', '#0f172a', '#cbd5e1'],
    'san-francisco': ['#e2e8f0', '#3b82f6', '#3e6b62', '#b98a3a', '#334155', '#9c2b2b', '#64748b'],
    giza: ['#e7e5e4', '#d6c3a5', '#f5f5f4', '#b45309', '#44403c', '#0284c7'],
    dubai: ['#f8fafc', '#e2e8f0', '#0f172a', '#d4af37', '#dc2626', '#2563eb', '#94a3b8'],
    custom: ['#e2e8f0', '#3b82f6', '#f59e0b', '#1e293b', '#dc2626', '#64748b'],
  };
  const carPalette = (paletteByCity[destinationId] ?? paletteByCity.custom).map((c) => new THREE.Color(c));

  const laneBuckets = new Map<string, VehicleAgent[]>();
  const country = getDestinationById(destinationId).country;

  // Helper to attach a vehicle to a matching road lane bucket
  const attachVehicleToRoad = (road: RoadLaneSpec, dir: 1 | -1, v: VehicleAgent) => {
    const laneOffset = laneSide(country, road.axis, dir) * 3.2;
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
  const targetRoadCars = destinationId === 'giza' ? 0 : 112;
  for (let i = 0; i < targetRoadCars; i++) {
    const road = roadSpecs[i % roadSpecs.length];
    const dir: 1 | -1 = Math.floor(i / roadSpecs.length) % 2 === 0 ? 1 : -1;
    const laneOffset = laneSide(country, road.axis, dir) * 3.2;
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
      blocked: 0,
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
      laneCoord: matchingRoad.center + laneSide(country, matchingRoad.axis, dir) * 3.2,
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
      blocked: 0,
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
    let speed = archetype === 'business' ? 1.35 + rand() * 0.4 : 0.95 + rand() * 0.35;
    if (rMood < 0.14) {
      mood = 'nervous';
      speed = 1.7 + rand() * 0.3;
    } else if (rMood < 0.23) {
      mood = 'angry';
      speed = 1.55 + rand() * 0.3;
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
      streetActivity: pickActivity(rand()),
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
  const heavySlots = new Map<number, { mesh: THREE.InstancedMesh; slot: number }>();
  const chassisGeo = buildCarBody();
  const chassisMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.25, vertexColors: true });
  const chassisInst = new THREE.InstancedMesh(chassisGeo, chassisMat, Math.max(1, carN));
  chassisInst.frustumCulled = false;

  const cabinGeo = buildCarCabin();
  const cabinMat = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0.3, vertexColors: true });
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, Math.max(1, carN));
  cabinInst.frustumCulled = false;

  // Buses and lorries have bodies of their own; each is one more instanced draw.
  const heavyMeshes = (['bus', 'truck'] as const).map((kind) => {
    const fleet = vehicles.flatMap((v, i) => (v.kind === kind ? [i] : []));
    const geometry = kind === 'bus' ? buildBusBody(destinationId === 'london' ? 2 : 1, laneSide(country, 'z', 1)) : buildLorryBody();
    const mesh = new THREE.InstancedMesh(geometry, chassisMat, Math.max(1, fleet.length));
    mesh.count = fleet.length;
    mesh.frustumCulled = false;
    fleet.forEach((vehicle, slot) => heavySlots.set(vehicle, { mesh, slot }));
    return mesh;
  });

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

  const wheelGeo = buildWheel();
  const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const wheelInst = new THREE.InstancedMesh(wheelGeo, wheelMat, Math.max(1, carN * 4));
  wheelInst.frustumCulled = false;

  const tmpCol = new THREE.Color();
  for (let i = 0; i < carN; i++) {
    const v = vehicles[i];
    if (v.kind === 'bus' && destinationId === 'london') {
      tmpCol.set('#dc2626');
    } else if (v.kind === 'truck') {
      tmpCol.set(['#e5e7eb', '#d6dbe2', '#e8dfc8', '#c9d6e2'][i % 4]);
    } else if (v.kind === 'bus') {
      tmpCol.set(['#e8ecef', '#d9e4ea', '#2f6f9f', '#3f8a5b'][destinationId.length % 4]);
    } else {
      tmpCol.copy(carPalette[Math.floor(rand() * carPalette.length)]);
    }
    chassisInst.setColorAt(i, tmpCol);
    cabinInst.setColorAt(i, tmpCol);
    const heavy = heavySlots.get(i);
    heavy?.mesh.setColorAt(heavy.slot, tmpCol);
    v.paintHex = '#' + tmpCol.getHexString();
  }
  if (chassisInst.instanceColor) chassisInst.instanceColor.needsUpdate = true;

  group.add(chassisInst, cabinInst, headlightInst, taillightInst, wheelInst, ...heavyMeshes);
  const beamInst = createHeadlightBeams(carN);
  const groundShadows = new GroundShadows(carN + pedestrians.length + 4);
  group.add(beamInst, groundShadows.mesh);

  // --- Sculpted Articulated Multi-Part Expressive Citizens (with Watches, Hats, Shoes & 16 Hair Colors!) ---
  const pedN = pedestrians.length;
  const people = new PeopleRenderer(pedN);
  const moodGeo = new THREE.OctahedronGeometry(0.115, 0);
  const moodMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.86 });
  const moodInst = new THREE.InstancedMesh(moodGeo, moodMat, Math.max(1, pedN));
  moodInst.frustumCulled = false;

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
    const look = citizenLook(rand, p.isBeachgoer ? 'beach' : p.archetype === 'business' ? 'business' : 'leisure');
    p.shirtHex = '#' + look.jacket.getHexString();
    people.dress(i, look);
    setPedMoodColor(i, p.mood);
  }
  if (moodInst.instanceColor) moodInst.instanceColor.needsUpdate = true;
  if (pedN > 0) group.add(people.group, moodInst);
  const JOINTS = 10, posture = new Float32Array(pedN * JOINTS);
  const pose: PersonPose = {
    x: 0, y: 0, z: 0, yaw: 0, scale: 1, gait: 0, stride: 0, lean: 0, headPitch: 0, headYaw: 0, armL: 0, armR: 0, spreadL: 0, spreadR: 0,
  };

  const dummy = new THREE.Object3D();
  const spatialGrid = new Map<number, number[]>();
  const CELL = 3.0;
  const hashCell = (cx: number, cz: number) => ((cx + 2048) << 12) ^ (cz + 2048);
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

  const candidate: Body = { x: 0, y: 0, z: 0, yaw: 0, length: 0, width: 0 }, occupied: Body = { ...candidate };
  /** Whether car `self` could stand here without coming within `room` metres of another. */
  const isVehiclePosClear = (self: number, x: number, y: number, z: number, yaw: number, room: number): boolean => {
    const v = vehicles[self];
    candidate.x = x; candidate.y = y; candidate.z = z; candidate.yaw = yaw; candidate.length = v.length; candidate.width = v.width;
    for (let j = 0; j < carN; j++) {
      const o = vehicles[j];
      if (j === self || o.away || o.hijacked) continue;
      occupied.x = o.worldX; occupied.y = o.yHeight; occupied.z = o.worldZ; occupied.yaw = o.yaw; occupied.length = o.length; occupied.width = o.width;
      if (bodiesTouch(candidate, occupied, room)) return false;
    }
    return true;
  };
  const roadYaw = (axis: 'x' | 'z', dir: 1 | -1): number => (axis === 'z' ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? Math.PI / 2 : -Math.PI / 2);

  /** A parked car sets off once its lane is free where it will join it. */
  const pullOut = (v: VehicleAgent): boolean => {
    const sp = parkingSpots[v.parkSpotIdx], entry = v.axis === 'x' ? sp.entryX : sp.entryZ;
    for (const o of laneBuckets.get(v.laneKey) ?? []) if (o !== v && !o.away && o.state !== 'parked' && Math.abs(o.pos - entry) < 20) return false;
    v.state = 'pulling-out';
    v.maneuverT = 0;
    v.maneuverDur = sp.isGarage ? 4.8 : 3.4;
    v.startX = v.axis === 'x' ? entry + v.dir * 6 : v.laneCoord;
    v.startY = v.baseY;
    v.startZ = v.axis === 'z' ? entry + v.dir * 6 : v.laneCoord;
    v.startYaw = roadYaw(v.axis, v.dir);
    v.blocked = 0;
    return true;
  };

  /** Which way each junction is being crossed just now: cars in the box, counted by axis. */
  const inBox = new Uint8Array(intersections.length * 2);
  const countBoxes = (): void => {
    inBox.fill(0);
    for (const v of vehicles) {
      if (v.away || v.hijacked || v.yHeight > 1.8 || v.state === 'parked') continue;
      for (let k = 0; k < intersections.length; k++) {
        const dx = Math.abs(v.worldX - intersections[k].x), dz = Math.abs(v.worldZ - intersections[k].z), half = v.length / 2;
        if (dx < 7 + (v.axis === 'x' ? half : 1) && dz < 7 + (v.axis === 'z' ? half : 1)) inBox[k * 2 + (v.axis === 'x' ? 1 : 0)]++;
      }
    }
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

  // Everyone has a fixed place in the queue to go home, so the same people are out at the same hour.
  // Pairs who stand talking come and go together.
  for (let i = 0; i < pedestrians.length; i++) {
    const p = pedestrians[i];
    const before = pedestrians[i - 1];
    const paired = p.mode === 'stationary' && before?.mode === 'stationary' && Math.hypot(p.x - before.x, p.z - before.z) < 2.5;
    p.rank = paired ? before.rank : (i * 0.618034) % 1;
  }
  // Traffic circulates around whoever is looking: cars that have driven far off rejoin a street nearby.
  let firstCirculation = true;
  let circulationCursor = 0;
  const circulateTraffic = (at: THREE.Vector3): void => {
    const nearest = firstCirculation ? 18 : 130;
    const near = roadSpecs.filter((r) => Math.abs((r.axis === 'x' ? at.z : at.x) - r.center) < 230 && (r.axis === 'x' ? at.x : at.z) > r.min - 200 && (r.axis === 'x' ? at.x : at.z) < r.max + 200);
    if (!near.length) return;
    for (let k = 0; k < (firstCirculation ? carN : 10); k++) {
      const v = vehicles[circulationCursor++ % carN];
      if (v.state !== 'driving' || v.hijacked || v.away || Math.hypot(v.worldX - at.x, v.worldZ - at.z) < 330) continue;
      for (let attempt = 0; attempt < 5; attempt++) {
        const road = near[Math.floor(Math.random() * near.length)];
        const pos = (road.axis === 'x' ? at.x : at.z) + (Math.random() - 0.5) * 560;
        if (pos < road.min + 14 || pos > road.max - 14) continue;
        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const lane = road.center + laneSide(country, road.axis, dir) * 3.2;
        const x = road.axis === 'x' ? pos : lane, z = road.axis === 'x' ? lane : pos;
        if (Math.hypot(x - at.x, z - at.z) < nearest) continue;
        const key = `${road.axis}_${Math.round(lane)}_${dir}_${Math.round(road.y ?? 0)}`;
        if (laneBuckets.get(key)?.some((o) => o !== v && Math.abs(o.pos - pos) < (o.length + v.length) / 2 + 9)) continue;
        if (!isVehiclePosClear(vehicles.indexOf(v), x, (road.y ?? 0) + 0.08, z, roadYaw(road.axis, dir), 4)) continue;
        const old = laneBuckets.get(v.laneKey);
        const seat = old?.indexOf(v) ?? -1;
        if (seat >= 0) old!.splice(seat, 1);
        attachVehicleToRoad(road, dir, v);
        v.pos = pos;
        v.worldX = x;
        v.worldZ = z;
        v.yaw = roadYaw(road.axis, dir);
        v.yHeight = road.bridgeProfile ? evaluateBridgeElevation(pos, road.bridgeProfile, v.baseY).y : v.baseY;
        v.currentSpeed = v.maxSpeed * 0.6;
        break;
      }
    }
    firstCirculation = false;
  };
  const rosterStreets = (life: StreetLife): void => {
    for (const p of pedestrians) {
      const share = p.isBeachgoer ? life.leisure : p.archetype === 'business' && p.mode !== 'stationary' ? life.workers : life.people;
      p.away = (p.rank ?? 0) >= share;
    }
    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      const away = v.state === 'driving' && (i * 0.618034) % 1 >= life.traffic;
      if (v.away && !away && !isVehiclePosClear(i, v.worldX, v.yHeight, v.worldZ, v.yaw, 6)) continue;
      v.away = away;
    }
  };

  /** People who stand about were placed before the street was finished; whoever ended up in a wall or on the road moves. */
  let settled = false;
  const settleStanding = (map: StreetMap): void => {
    settled = true;
    const fits = (x: number, z: number) => map.open(x, z, 1.3) && !map.road(x, z);
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i], before = pedestrians[i - 1];
      if (p.mode !== 'stationary' || p.isBeachgoer) continue;
      const second = before?.mode === 'stationary' && before.rank === p.rank;
      if (second) { p.fixedX += before.fixedX - (before.gaitX ?? before.fixedX); p.fixedZ += before.fixedZ - (before.gaitZ ?? before.fixedZ); continue; }
      p.gaitX = p.fixedX;
      p.gaitZ = p.fixedZ;
      for (let ring = 0; ring < 30; ring += 1.5) {
        const angle = ring * 2.4, x = p.gaitX + Math.cos(angle) * ring, z = p.gaitZ + Math.sin(angle) * ring;
        if (!fits(x, z)) continue;
        p.fixedX = x;
        p.fixedZ = z;
        break;
      }
    }
  };

  const update = (
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    crowdDriven = false,
    streetLife: StreetLife = DEFAULT_STREET_LIFE
  ) => {
    const safeDt = Math.min(dt, 0.05);
    frameCounter++;
    const citySchedule = getCitySchedule(streetLife.hour);
    if (frameCounter % 6 === 1) {
      rosterStreets(streetLife);
      if (playerLocalPos && carN) circulateTraffic(playerLocalPos);
    }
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
    street.cars = vehicles;
    street.hour = streetLife.hour;
    if (!settled && street.map) settleStanding(street.map);
    countBoxes();

    // 1. Surroundings-Aware, Bridge-Climbing & Parking Vehicle Kinematics
    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      const dx = playerLocalPos ? v.worldX - playerLocalPos.x : 0;
      const dz = playerLocalPos ? v.worldZ - playerLocalPos.z : 0;
      const interval = playerLocalPos && !crowdDriven ? ambientUpdateInterval(dx * dx + dz * dz) : 0;
      vehicleSimulationTime[i] = Math.min(0.2, vehicleSimulationTime[i] + safeDt);
      if (interval > 0 && vehicleSimulationTime[i] < interval) continue;
      const agentDt = vehicleSimulationTime[i];
      vehicleSimulationTime[i] = 0;
      v.braking = false;
      if (v.away) continue;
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
            if (other === v || other.away || other.state === 'parked') continue;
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
          // One that has to wait for room of its own is passed, unless it stands in the way.
          if (o.blocked > 1.5 && latDist > (o.length + v.width) * 0.5 + 0.4) continue;
          if (fwdDist > 0 && fwdDist < 18 && latDist < 4.2) {
            targetSpeed = Math.min(targetSpeed, THREE.MathUtils.clamp((fwdDist - 6.5) / 11.5, 0, 1) * v.maxSpeed * 0.45);
            if (fwdDist < 7.0) targetSpeed = 0;
          }
        }

        // C) Yield for pedestrians stepping near the car's forward lane!
        if (v.yHeight < 2.0) {
          // Only the squares just ahead, as people stood in them a moment ago.
          const reachX = v.worldX + sinY * 6.5, reachZ = v.worldZ + cosY * 6.5, halfX = Math.abs(sinY) * 6 + Math.abs(cosY) * 2.6, halfZ = Math.abs(cosY) * 6 + Math.abs(sinY) * 2.6;
          look: for (let cx = Math.floor((reachX - halfX) / CELL); cx <= Math.floor((reachX + halfX) / CELL); cx++) {
            for (let cz = Math.floor((reachZ - halfZ) / CELL); cz <= Math.floor((reachZ + halfZ) / CELL); cz++) {
              const near = spatialGrid.get(hashCell(cx, cz));
              if (!near) continue;
              for (let k = 0; k < near.length; k++) {
                const ped = pedestrians[near[k]];
                if (ped.away || ped.mode === 'in-car' || ped.mode === 'stationary') continue;
                const rx = ped.x - v.worldX, rz = ped.z - v.worldZ, fwdDist = rx * sinY + rz * cosY;
                if (fwdDist > 0.5 && fwdDist < 12.5 && Math.abs(rx * cosY - rz * sinY) < v.width * 0.5 + 1.35) {
                  targetSpeed = 0;
                  break look;
                }
              }
            }
          }
        }

        for (const s of sirens) {
          const sx = s.x - v.worldX, sz = s.z - v.worldZ, ahead = sx * sinY + sz * cosY, beside = Math.abs(sx * cosY - sz * sinY);
          if (s.parked ? ahead > 0 && ahead < v.length * 0.5 + 12 && beside < 2.4 : Math.abs(ahead) < 48 && beside < 7) targetSpeed = 0;
        }

        // D) Traffic signals at ground intersections (never stop on elevated bridge ramps!)
        if (v.yHeight < 1.8) {
          const signal = v.axis === 'z' ? zAxisSignal : xAxisSignal;
          for (let k = 0; k < intersections.length; k++) {
            const ix = intersections[k];
            if (Math.abs(v.laneCoord - (v.axis === 'z' ? ix.x : ix.z)) >= 6.5) continue;
            const stopLine = (v.axis === 'z' ? ix.z : ix.x) - v.dir * (11.5 + v.length * 0.5);
            const distToStop = (stopLine - v.pos) * v.dir;
            if (distToStop <= -0.5 || distToStop >= 18) continue;
            // On green too nobody enters a junction that is still being crossed the other way, or cannot be left again.
            const taken = inBox[k * 2 + (v.axis === 'x' ? 0 : 1)] > 0 || (distToStop < 5 && laneList?.some((o) => {
              const gap = (o.pos - v.pos) * v.dir;
              return o !== v && !o.away && o.state !== 'parked' && o.currentSpeed < 2.5 && gap > 0 && gap < 23 + v.length + o.length * 0.5;
            }));
            if (signal === 'green' && !taken) continue;
            // On amber, vehicles already too close to stop safely are allowed through.
            if (signal === 'amber' && distToStop < 3 && !taken) continue;
            const brakeT = THREE.MathUtils.clamp(distToStop / 18, 0, 1);
            targetSpeed = Math.min(targetSpeed, brakeT * v.maxSpeed * (signal === 'amber' ? 0.82 : 0.65));
            if (distToStop < 1.6) targetSpeed = 0;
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
          if (isVehiclePosClear(i, wx, v.baseY, wz, v.yaw, 6)) {
            v.pos = v.minBound;
          } else {
            v.currentSpeed = 0;
          }
        } else if (v.dir === -1 && nextPos < v.minBound) {
          const wx = v.axis === 'x' ? v.maxBound : v.laneCoord;
          const wz = v.axis === 'z' ? v.maxBound : v.laneCoord;
          if (isVehiclePosClear(i, wx, v.baseY, wz, v.yaw, 6)) {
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
        if (isVehiclePosClear(i, sample.x, sample.y, sample.z, sample.yaw, 0.12) || !isVehiclePosClear(i, v.worldX, v.yHeight, v.worldZ, v.yaw, 0)) {
          v.blocked = 0;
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
          v.blocked += agentDt;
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
          if (sp && sp.y < 1.2 && v.driverPedIdx === -1) {
            const doorX = v.worldX - Math.cos(v.yaw) * (v.width * 0.5 + 0.65), doorZ = v.worldZ + Math.sin(v.yaw) * (v.width * 0.5 + 0.65);
            for (let pi = 0; pi < pedN; pi++) {
              const ped = pedestrians[pi];
              if (ped.mode !== 'walk' || ped.targetCarIdx !== -1 || ped.bumpTimer > 0) continue;
              const dx = ped.x - v.worldX;
              const dz = ped.z - v.worldZ;
              const dSq = dx * dx + dz * dz;
              if (dSq < bestDistSq && !ped.away && !ped.hijacked && street.map?.clear(ped.x, ped.z, doorX, doorZ, true) !== false) {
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
            pullOut(v);
          }
        }
      } else if (v.state === 'pulling-out') {
        const sp = parkingSpots[v.parkSpotIdx];
        const nextT = v.maneuverT + agentDt / v.maneuverDur;
        const sample = sampleParkingManeuver(v, sp, nextT, true);
        if (isVehiclePosClear(i, sample.x, sample.y, sample.z, sample.yaw, 0.12) || !isVehiclePosClear(i, v.worldX, v.yHeight, v.worldZ, v.yaw, 0)) {
          v.blocked = 0;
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
          v.blocked += agentDt;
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

    groundShadows.begin();
    // Write Multi-Part Vehicle Instance Matrices (Full Pitch & Yaw Alignment for Bridge Ramps & Garages!)
    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      if (v.hijacked || v.away) {
        chassisInst.setMatrixAt(i, zeroMat);
        cabinInst.setMatrixAt(i, zeroMat);
        headlightInst.setMatrixAt(i, zeroMat);
        taillightInst.setMatrixAt(i, zeroMat);
        beamInst.setMatrixAt(i, zeroMat);
        const gone = heavySlots.get(i);
        gone?.mesh.setMatrixAt(gone.slot, zeroMat);
        for (let w = 0; w < 4; w++) {
          wheelInst.setMatrixAt(i * 4 + w, zeroMat);
        }
        continue;
      }
      const sinY = Math.sin(v.yaw);
      const cosY = Math.cos(v.yaw);
      // Distant cars think less often; between thoughts they roll on, so they never visibly step.
      const coast = v.state === 'driving' ? v.currentSpeed * vehicleSimulationTime[i] : 0;
      const cx = v.worldX + sinY * coast;
      const cy = v.yHeight - Math.sin(v.pitch) * coast;
      const cz = v.worldZ + cosY * coast;
      const roll = v.state === 'driving' ? (v.pos * v.dir + coast) / 0.4 : 0;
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
      const chassisBaseY = heavySlots.has(i) ? 0.24 : 0.17;
      dummy.position.set(cx + upX * chassisBaseY, cy + upY * chassisBaseY, cz + upZ * chassisBaseY);
      dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
      dummy.scale.set(v.width, v.height, v.length);
      dummy.updateMatrix();
      const heavy = heavySlots.get(i);
      if (heavy) {
        heavy.mesh.setMatrixAt(heavy.slot, dummy.matrix);
        chassisInst.setMatrixAt(i, zeroMat);
        cabinInst.setMatrixAt(i, zeroMat);
      } else {
        chassisInst.setMatrixAt(i, dummy.matrix);
        const style = cabinStyle(v.kind, i);
        const cabBaseY = chassisBaseY + v.height * 0.72;
        const cabFwd = v.length * style.shift;
        dummy.position.set(
          cx + upX * cabBaseY + fwdX * cabFwd,
          cy + upY * cabBaseY + fwdY * cabFwd,
          cz + upZ * cabBaseY + fwdZ * cabFwd
        );
        dummy.scale.set(v.width * 0.88, v.height * style.height, v.length * style.length);
        dummy.updateMatrix();
        cabinInst.setMatrixAt(i, dummy.matrix);
      }
      groundShadows.add(cx, cy, cz, v.yaw, v.width * 0.5, v.length * 0.49, v.height * (heavy ? 1 : 1.25));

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
      if (v.state === 'parked') beamInst.setMatrixAt(i, zeroMat);
      else {
        dummy.position.set(cx + fwdX * halfL, cy + fwdY * halfL, cz + fwdZ * halfL);
        dummy.scale.set(5.6, 1, 17);
        dummy.updateMatrix();
        beamInst.setMatrixAt(i, dummy.matrix);
      }

      const wheelBase = v.length * 0.31;
      const trackHalf = v.width * (heavySlots.has(i) ? 0.45 : 0.41);
      const wheelScale = heavySlots.has(i) ? 1.28 : 1.04;
      let wi = i * 4;
      for (const lz of [-wheelBase, wheelBase]) {
        for (const lx of [-trackHalf, trackHalf]) {
          const wx = cx + rightX * lx + upX * 0.36 * wheelScale + fwdX * lz;
          const wy = cy + upY * 0.36 * wheelScale + fwdY * lz;
          const wz = cz + rightZ * lx + upZ * 0.36 * wheelScale + fwdZ * lz;
          dummy.position.set(wx, wy, wz);
          dummy.rotation.set(v.pitch + roll, v.yaw, 0, 'YXZ');
          dummy.scale.set(1, wheelScale, wheelScale);
          dummy.updateMatrix();
          wheelInst.setMatrixAt(wi, dummy.matrix);
          wi++;
        }
      }
    }
    if (carN > 0) {
      chassisInst.instanceMatrix.needsUpdate = true;
      cabinInst.instanceMatrix.needsUpdate = true;
      headlightInst.instanceMatrix.needsUpdate = true;
      taillightInst.instanceMatrix.needsUpdate = true;
      wheelInst.instanceMatrix.needsUpdate = true;
      beamInst.visible = isMoverNight();
      headlightMat.emissiveIntensity = beamInst.visible ? 2.6 : 0.55;
      beamInst.instanceMatrix.needsUpdate = true;
      for (const mesh of heavyMeshes) mesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Environment-Aware Pedestrians: Obstacle Avoidance, Angry Bumping & Boarding Parked Cars
    // Buckets are kept between frames; new ones every frame would feed the garbage collector.
    if (spatialGrid.size > 4096) spatialGrid.clear();
    for (const bucket of spatialGrid.values()) bucket.length = 0;
    const playerNearGround = Boolean(playerLocalPos && playerLocalPos.y < 14);

    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      const dx = playerLocalPos ? p.x - playerLocalPos.x : 0;
      const dz = playerLocalPos ? p.z - playerLocalPos.z : 0;
      const interval = playerLocalPos && !crowdDriven ? ambientUpdateInterval(dx * dx + dz * dz) : 0;
      pedestrianSimulationTime[i] = Math.min(0.2, pedestrianSimulationTime[i] + safeDt);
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
        // Those who are seated turn only their head.
        if (!p.seat || !p.doing) p.yaw = lerpAngle(p.yaw, targetYaw, Math.min(1, agentDt * 7.5));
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
            continue;
          } else {
            const step = Math.min(dist, 2.25 * agentDt);
            slideTo(p, p.x + (dx / dist) * step, p.z + (dz / dist) * step);
            p.yaw = lerpAngle(p.yaw, Math.atan2(dx, dz), Math.min(1, agentDt * 8));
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
                slideTo(p, p.x + nx * recoil, p.z + nz * recoil);
                slideTo(other, other.x - nx * recoil, other.z - nz * recoil);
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

    people.begin();
    // 3. Write Articulated High-Detail Citizen Matrices (with Citywide Panic Fleeing & Quest 3 LOD Stagger)
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];

      // Hide pedestrian cleanly while driving inside their car OR hijacked in God Mode!
      if (p.mode === 'in-car' || p.hijacked || p.away) {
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
        slideTo(p, p.x + (fdx / fLen) * fleeSpeed * safeDt, p.z + (fdz / fLen) * fleeSpeed * safeDt);
        p.yaw = Math.atan2(fdx, fdz);
        p.crowdMoving = true;
      }

      const viewDistance = playerLocalPos ? Math.hypot(p.x - playerLocalPos.x, p.z - playerLocalPos.z, playerLocalPos.y) : 0;
      if (viewDistance > 240) continue;

      const x = p.x;
      const z = p.z;
      let yaw = p.yaw;
      // Legs turn over with the ground actually covered, so feet do not skate.
      p.gait = (p.gait ?? p.phase) + Math.min(0.6, Math.hypot(x - (p.gaitX ?? x), z - (p.gaitZ ?? z)) * 4.4);
      p.gaitX = x;
      p.gaitZ = z;
      let stride = 0;
      let isWavingAtPlayer = false;
      let isGazingLandmark = false;

      const isConversing = conversingNpcIdx === i;
      if (isConversing) {
        stride = 0;
      } else if (p.mode === 'walk') {
        if (crowdDriven && p.crowdState) {
          if (p.crowdMoving) {
            stride = 1;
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
            stride = 1;
          }
        }
      } else if (p.mode === 'walking-to-car' || p.mode === 'walking-to-building' || p.mode === 'leaving-building') {
        stride = 1;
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
          if (i % 7 === 0 && !p.doing && p.mood !== 'angry' && pDist < 6) {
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
      const strideAngle = isWalking ? (isPanicking ? 0.78 : p.jogging ? 0.68 : p.mood === 'nervous' ? 0.48 : 0.42) : 0;
      const legSwing = Math.sin(p.gait) * strideAngle;
      let armLPitch = legSwing * 0.8;
      let armRPitch = -legSwing * 0.8;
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
        headYawOff = (p.doing && p.seat ? headYawOff : 0) + Math.sin(talkPhase * 0.82) * 0.12;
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
        armLPitch = legSwing * 1.15 - 0.1;
        armRPitch = -legSwing * 1.15 - 0.1;
        armLRoll = 0.24;
        armRRoll = -0.24;
      } else if (p.crowdState === 'reacting-cheer') {
        // Most people just look up; a few wave.
        headPitch = -0.3;
        if (i % 5 === 0) {
          armRPitch = -2.5 + Math.cos(elapsed * 6.8 + p.phase) * 0.12;
          armRRoll = -0.2 + Math.sin(elapsed * 6.8 + p.phase) * 0.22;
        }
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
        if (!isWalking) {
          armRPitch = -0.7 + Math.sin(elapsed * 2.1 + p.phase) * 0.12;
          armLPitch = -0.2;
        }
      }

      const doing = p.doing, settled = p.settled ?? 0, isSeated = doing !== undefined && (p.seat ?? 0) > 0;
      if (doing && !isConversing && !isPanicking) {
        // Each to their own at the same kind of place: some read their phone, some talk, some just look.
        const own = (i * 7) % 10, t = elapsed + p.phase * 5;
        armLPitch = armRPitch = isSeated ? -0.62 : 0;
        headPitch = 0.04;
        if (doing === 'cafe') {
          const talks = Math.sin(t * 0.5) > 0.1;
          armRPitch = Math.sin(t * 0.37) > 0.75 ? -1.75 : -0.85;
          armLPitch = talks ? -0.95 + Math.sin(t * 3.1) * 0.22 : -0.8;
          headPitch = talks ? Math.sin(t * 2.6) * 0.09 : 0.06;
        } else if (doing === 'chat') {
          const talks = Math.sin(t * 0.42) > 0.25;
          armRPitch = talks ? -0.85 + Math.sin(t * 3.4) * 0.28 : own > 5 ? -0.45 : 0;
          armLPitch = talks && own % 2 ? -0.75 + Math.cos(t * 2.9) * 0.25 : 0;
          headPitch = Math.sin(t * 2.3) * 0.08;
          headYawOff = Math.sin(t * 0.7) * 0.4;
        } else if (doing === 'window') {
          headYawOff = Math.sin(t * 0.45) * 0.45;
          headPitch = 0.05 + Math.sin(t * 0.31) * 0.16;
          if (own < 3) armRPitch = Math.sin(t * 0.4) > 0.6 ? -1.5 : 0;
          torsoLean = own > 6 ? 0.14 : 0;
        } else if (doing === 'door') {
          armLPitch = armRPitch = 0.28;
          headYawOff = Math.sin(t * 0.25) * 0.55;
        } else if (doing === 'sweep') {
          armRPitch = -0.75 + Math.sin(t * 2.6) * 0.3;
          armLPitch = -0.95 + Math.sin(t * 2.6) * 0.3;
          torsoLean = 0.24;
          headPitch = 0.3;
        } else if (own < 4) {
          armRPitch = -1.12;
          armLPitch = isSeated ? -0.7 : -0.1;
          headPitch = 0.34;
        } else if (own < 6 && isSeated) {
          armLPitch = -0.8 + Math.sin(t * 2.2) * 0.2;
          headYawOff = (i % 2 ? 0.7 : -0.7) + Math.sin(t * 1.3) * 0.1;
        } else headYawOff = doing === 'bus' ? 0.75 + Math.sin(t * 0.3) * 0.5 : Math.sin(t * 0.22) * 0.6;
      } else if (p.crowdWaiting) headYawOff = Math.sin(elapsed * 1.5 + p.phase) * 0.95;
      else if (p.jogging && isWalking) {
        armLPitch = -0.85 + legSwing * 0.7;
        armRPitch = -0.85 - legSwing * 0.7;
        torsoLean = 0.08;
      }

      // A varied street-life layer: phone checking, taking photos, coffee breaks,
      // map reading, pointing things out, stretching and browsing shop windows.
      if (!doing && !p.jogging && !p.crowdWaiting && !isConversing && p.mode !== 'angry-bump' && !isWavingAtPlayer && !isPanicking) {
        const activityPhase = elapsed * 2.1 + p.phase;
        switch (p.streetActivity) {
          case 'phone': armLPitch = -1.08; armRPitch = -1.2 + Math.sin(activityPhase) * 0.08; headPitch = 0.28; break;
          case 'photo': if (isWalking) break; armLPitch = -1.5; armRPitch = -1.48; headPitch = -0.12; torsoLean = 0.04; break;
          case 'coffee': armRPitch = -1.32 + Math.sin(activityPhase * 0.55) * 0.1; headPitch = 0.1; break;
          case 'map': armLPitch = -1.18; armRPitch = -0.92; headPitch = 0.32; break;
          case 'pointing': if (isWalking) break; armRPitch = -1.45; armRRoll = -0.12; headYawOff = Math.sin(activityPhase * 0.3) * 0.18; break;
          case 'stretch': if (isWalking || Math.sin(activityPhase * 0.1) < 0.8) break; armLPitch = -2.05 + Math.sin(activityPhase * 0.4) * 0.12; armRPitch = -2.05 - Math.sin(activityPhase * 0.4) * 0.12; torsoLean = -0.06; break;
          case 'calling': armRPitch = -1.72; headYawOff = 0.18; break;
          case 'bag-carry': armLPitch = -0.12; armRPitch = -0.1; break;
          case 'window-shopping': headYawOff = Math.sin(activityPhase * 0.28) * 0.52; headPitch = -0.08; break;
        }
      }

      if (isPanicking) {
        torsoLean = 0.24;
        armLPitch = legSwing * 1.2 - 0.7;
        armRPitch = -legSwing * 1.2 - 0.7;
      }
      const y0 = p.y || PED_GROUND_Y;

      // Every joint eases to where it is going, so nobody snaps from one posture to the next.
      const joints = i * JOINTS, soon = 1 - Math.exp(-safeDt * 13), slow = 1 - Math.exp(-safeDt * 6);
      const ease = (k: number, to: number, share: number): number => (posture[joints + k] += (to - posture[joints + k]) * share);
      pose.x = x;
      pose.y = y0;
      pose.z = z;
      pose.scale = s;
      pose.gait = p.gait;
      pose.yaw = posture[joints] = lerpAngle(posture[joints], yaw, slow * 1.6 > 1 ? 1 : slow * 1.6);
      pose.stride = ease(1, strideAngle, slow * 1.4 > 1 ? 1 : slow * 1.4);
      // Standing people breathe and shift their weight.
      pose.lean = ease(2, torsoLean + (isWalking ? 0.035 : Math.sin(elapsed * 1.3 + p.phase) * 0.012), slow);
      pose.headPitch = ease(3, headPitch, slow);
      pose.headYaw = ease(4, headYawOff + (isWalking || doing ? 0 : Math.sin(elapsed * 0.4 + p.phase * 3) * 0.22), slow);
      pose.armL = ease(5, armLPitch, soon);
      pose.armR = ease(6, armRPitch, soon);
      pose.spreadL = ease(7, 0.07 + Math.abs(armLRoll) * 0.5, slow);
      pose.spreadR = ease(8, 0.07 + Math.abs(armRRoll) * 0.5, slow);
      pose.seat = p.seat;
      pose.sit = ease(9, isSeated && !isPanicking ? THREE.MathUtils.smoothstep(settled, 0.45, 1) : 0, slow * 1.8 > 1 ? 1 : slow * 1.8);
      pose.holds = isPanicking || isWavingAtPlayer || p.jogging ? undefined
        : doing === 'sweep' ? 'broom' : doing === 'cafe' ? 'cup'
        : doing === 'door' ? undefined
        : doing && (i * 7) % 10 < 4 && doing !== 'window' && doing !== 'chat' ? 'phone'
        : p.streetActivity === 'phone' || (p.streetActivity === 'photo' && !isWalking) || p.streetActivity === 'calling' ? (doing ? undefined : 'phone')
        : p.streetActivity === 'coffee' ? 'cup' : p.streetActivity === 'bag-carry' ? 'bag' : undefined;
      people.pose(i, pose, viewDistance < 55);
      groundShadows.add(x, y0, z, yaw, 0.24, 0.2, 1.7 * s);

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

    groundShadows.end();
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
      people.end();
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
      if (p.mode === 'in-car' || p.away) continue;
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
    headlightGeo.dispose();
    headlightMat.dispose();
    taillightGeo.dispose();
    taillightMat.dispose();
    wheelGeo.dispose();
    wheelMat.dispose();
    for (const mesh of heavyMeshes) mesh.geometry.dispose();
    beamInst.geometry.dispose();
    (beamInst.material as THREE.Material).dispose();
    groundShadows.dispose();
    people.dispose();
    moodGeo.dispose();
    moodMat.dispose();
    focusRingGeo.dispose();
    focusRingMat.dispose();
  };

  const hijackNearestEntity = (
    localOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number,
    cars?: 'take' | 'look'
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
      if (v.hijacked || v.away) continue;
      const sc = scorePt(v.worldX, v.yHeight + v.height * 0.5, v.worldZ, v.length * 0.35);
      if (sc < bestScore) {
        bestScore = sc;
        bestKind = 'car';
        bestIdx = i;
      }
    }

    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      if (cars || p.hijacked || p.away || p.mode === 'in-car') continue;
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
      if (cars !== 'look') {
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
      }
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
    moodInst.setMatrixAt(bestIdx, zeroMat);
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
      if (p.hijacked || p.away || p.mode === 'in-car') continue;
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

  const standUp = (localX: number, localZ: number): boolean => {
    const p = pedestrians.find((o) => o.hijacked);
    if (!p) return false;
    Object.assign(p, { hijacked: false, panicTimer: 0, x: localX, z: localZ });
    return true;
  };

  return {
    group,
    carCount: carN,
    pedestrianCount: pedN,
    moodCounts,
    crowdAgents: pedestrians,
    sirens,
    update,
    getNearestNpc,
    setConversingNpc,
    setNpcMood,
    syncPedMoodVisual,
    hijackNearestEntity,
    triggerPanic,
    restoreAllHijacked,
    standUp,
    dispose,
  };
}

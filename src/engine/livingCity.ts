import * as THREE from 'three';
import type { CrowdMoodCounts, DestinationId } from '../types';
import { safeMergeGeometries } from './organicGeometry';

export interface LivingCityHandle {
  group: THREE.Group;
  carCount: number;
  pedestrianCount: number;
  moodCounts: CrowdMoodCounts;
  update: (elapsed: number, dt: number, playerLocalPos?: THREE.Vector3) => void;
  dispose: () => void;
}

export interface RoadLaneSpec {
  axis: 'x' | 'z';
  center: number;
  min: number;
  max: number;
  y?: number;
}

export interface ParkZoneRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

type PedMood = 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting';
type PedArchetype = 'business' | 'leisure';

interface VehicleAgent {
  axis: 'x' | 'z';
  laneKey: string;
  laneCoord: number;
  pos: number;
  minBound: number;
  maxBound: number;
  maxSpeed: number;
  currentSpeed: number;
  dir: 1 | -1;
  yHeight: number;
  length: number;
  width: number;
  height: number;
  kind: 'sedan' | 'suv' | 'bus' | 'truck';
}

interface PedestrianAgent {
  mode: 'walk' | 'stationary';
  archetype: PedArchetype;
  mood: PedMood;
  axis: 'x' | 'z';
  sidewalkCoord: number;
  lateralOffset: number;
  pos: number;
  x: number;
  z: number;
  fixedX: number;
  fixedZ: number;
  fixedYaw: number;
  minBound: number;
  maxBound: number;
  speed: number;
  dir: 1 | -1;
  phase: number;
  scale: number;
  landmarkLookPhase: number;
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
    if ((road.y ?? 0) > 2 || parks.length === 0) {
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
      if (seg.max - seg.min >= 40) {
        result.push({ ...road, min: seg.min, max: seg.max });
      }
    }
  }

  return result;
}

/** Sculpted unit-normalized car chassis (width=1, height=1, length=1) with sloped hood, bumpers, fenders & mirrors */
function buildSculptedChassisGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Main lower body belt
  const body = new THREE.BoxGeometry(0.96, 0.72, 0.92);
  body.translate(0, -0.02, 0);
  // Sloped front hood
  const hood = new THREE.BoxGeometry(0.92, 0.36, 0.34);
  hood.rotateX(0.11);
  hood.translate(0, 0.24, 0.3);
  // Rear trunk deck
  const trunk = new THREE.BoxGeometry(0.92, 0.34, 0.26);
  trunk.translate(0, 0.24, -0.34);
  // Front & rear sculpted bumpers
  const frontBumper = new THREE.BoxGeometry(0.98, 0.28, 0.1);
  frontBumper.translate(0, -0.22, 0.46);
  const rearBumper = new THREE.BoxGeometry(0.98, 0.28, 0.1);
  rearBumper.translate(0, -0.22, -0.46);
  // Side mirrors
  const mirL = new THREE.BoxGeometry(0.12, 0.1, 0.08);
  mirL.translate(-0.52, 0.36, 0.12);
  const mirR = new THREE.BoxGeometry(0.12, 0.1, 0.08);
  mirR.translate(0.52, 0.36, 0.12);
  parts.push(body, hood, trunk, frontBumper, rearBumper, mirL, mirR);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Sculpted aerodynamic greenhouse/cabin with sloped windshield and rear window */
function buildSculptedCabinGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.32, 0.5);
  shape.lineTo(-0.36, 0.5);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: 0.94,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  extrude.translate(0, 0, -0.47);
  // Rotate so X-width is across vehicle and Z-length is along vehicle
  extrude.rotateY(Math.PI / 2);
  return extrude;
}

/** Dual left + right lamp cluster (normalized across vehicle width = 1) */
function buildDualLampGeo(): THREE.BufferGeometry {
  const l = new THREE.BoxGeometry(0.22, 0.2, 0.12);
  l.translate(-0.32, 0, 0);
  const r = new THREE.BoxGeometry(0.22, 0.2, 0.12);
  r.translate(0.32, 0, 0);
  const merged = safeMergeGeometries([l, r]);
  l.dispose();
  r.dispose();
  return merged;
}

/** Sculpted articulated pedestrian geometry parts (anatomical shoulders, coat, collar, neck, hair, sleeves, shoes) */
function buildPedestrianGeometries(): {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hair: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
} {
  // 1. Torso: tapered chest/coat + sculpted shoulders + collar + pelvis
  const chest = new THREE.CylinderGeometry(0.21, 0.175, 0.44, 10);
  chest.scale(1.16, 1.0, 0.68);
  chest.translate(0, 0.1, 0);
  const waistCoat = new THREE.CylinderGeometry(0.175, 0.2, 0.24, 10);
  waistCoat.scale(1.12, 1.0, 0.68);
  waistCoat.translate(0, -0.22, 0);
  const shoulderL = new THREE.SphereGeometry(0.105, 8, 6);
  shoulderL.translate(-0.22, 0.24, 0);
  const shoulderR = new THREE.SphereGeometry(0.105, 8, 6);
  shoulderR.translate(0.22, 0.24, 0);
  const collar = new THREE.CylinderGeometry(0.085, 0.115, 0.1, 8);
  collar.translate(0, 0.34, 0);
  const torso = safeMergeGeometries([chest, waistCoat, shoulderL, shoulderR, collar]);
  [chest, waistCoat, shoulderL, shoulderR, collar].forEach((p) => p.dispose());

  // 2. Sculpted head + neck + subtle nose bridge
  const skull = new THREE.SphereGeometry(0.148, 12, 10);
  skull.scale(0.92, 1.08, 0.98);
  const neck = new THREE.CylinderGeometry(0.058, 0.072, 0.12, 8);
  neck.translate(0, -0.14, 0);
  const nose = new THREE.ConeGeometry(0.025, 0.055, 5);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, -0.01, 0.145);
  const head = safeMergeGeometries([skull, neck, nose]);
  [skull, neck, nose].forEach((p) => p.dispose());

  // 3. Sculpted hair cap / crown (rendered with realistic hair tones)
  const cap = new THREE.SphereGeometry(0.156, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  cap.scale(0.95, 1.06, 1.02);
  cap.translate(0, 0.02, -0.01);
  const backHair = new THREE.BoxGeometry(0.22, 0.14, 0.1);
  backHair.translate(0, -0.02, -0.11);
  const hair = safeMergeGeometries([cap, backHair]);
  cap.dispose();
  backHair.dispose();

  // 4. Articulated arm: upper sleeve + forearm + rounded hand (pivoted at shoulder y=0)
  const upperArm = new THREE.CylinderGeometry(0.064, 0.056, 0.28, 8);
  upperArm.translate(0, -0.14, 0);
  const forearm = new THREE.CylinderGeometry(0.054, 0.044, 0.25, 8);
  forearm.translate(0, -0.39, 0.015);
  const hand = new THREE.SphereGeometry(0.048, 7, 6);
  hand.scale(0.85, 1.15, 0.72);
  hand.translate(0, -0.53, 0.025);
  const arm = safeMergeGeometries([upperArm, forearm, hand]);
  [upperArm, forearm, hand].forEach((p) => p.dispose());

  // 5. Articulated leg: thigh + shin + sculpted shoe protruding forward (pivoted at hip y=0)
  const thigh = new THREE.CylinderGeometry(0.088, 0.074, 0.36, 8);
  thigh.translate(0, -0.18, 0);
  const shin = new THREE.CylinderGeometry(0.07, 0.058, 0.32, 8);
  shin.translate(0, -0.5, 0);
  const shoe = new THREE.BoxGeometry(0.115, 0.085, 0.24);
  shoe.translate(0, -0.68, 0.055);
  const leg = safeMergeGeometries([thigh, shin, shoe]);
  [thigh, shin, shoe].forEach((p) => p.dispose());

  return { torso, head, hair, arm, leg };
}

/**
 * Collision-Free Animated Traffic & Expressive Crowd Simulation:
 * - Zero cars ever crossing Central Park or green parks
 * - Safe bumper-to-bumper following headway + traffic-signal intersection yielding
 * - Sculpted multi-part vehicles (aerodynamic hoods, windshields, dual headlights/taillights, wheels)
 * - Articulated high-detail pedestrians (hair, neck, shoulders, coats, hands, shoes) grounded cleanly at sidewalk/park elevation
 * - Distinct Business vs. Leisure pathfinding + player-proximity waving, chatting, and landmark-gazing reactions
 */
export function createLivingCity(
  destinationId: DestinationId,
  rawRoadSpecs: RoadLaneSpec[],
  parkZones: ParkZoneRect[] = []
): LivingCityHandle {
  const group = new THREE.Group();
  group.name = 'LivingCityTrafficAndCrowd';

  const roadSpecs = clipRoadSpecsOutsideParks(rawRoadSpecs, parkZones);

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
      update: () => {},
      dispose: () => {},
    };
  }

  const rand = seededRand(destinationId.length * 919 + 42);
  const vehicles: VehicleAgent[] = [];
  const pedestrians: PedestrianAgent[] = [];
  const moodCounts: CrowdMoodCounts = { ...emptyMoods };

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
        intersections.push({ x: zr.center, z: xr.center });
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
  const carPalette = (paletteByCity[destinationId] ?? paletteByCity.custom).map(
    (c) => new THREE.Color(c)
  );

  // 1. Spawn Cars evenly spaced per lane
  const targetCars = destinationId === 'giza' ? 42 : 112;
  const laneBuckets = new Map<string, VehicleAgent[]>();

  for (let i = 0; i < targetCars; i++) {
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
    else if (roll < 0.22) kind = 'truck';
    else if (roll < 0.48) kind = 'suv';

    const length = kind === 'bus' ? 10.4 : kind === 'truck' ? 7.6 : kind === 'suv' ? 5.0 : 4.45 + rand() * 0.45;
    const maxSpeed = kind === 'bus' ? 9.5 : kind === 'truck' ? 11.2 : 14.0 + rand() * 11.5;

    let spawnPos = THREE.MathUtils.lerp(road.min + 14, road.max - 14, rand());
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = THREE.MathUtils.lerp(road.min + 14, road.max - 14, rand());
      let clear = true;
      for (const other of existing) {
        if (Math.abs(other.pos - candidate) < (other.length + length) * 0.5 + 10) {
          clear = false;
          break;
        }
      }
      if (clear) {
        spawnPos = candidate;
        break;
      }
    }

    const agent: VehicleAgent = {
      axis: road.axis,
      laneKey,
      laneCoord,
      pos: spawnPos,
      minBound: road.min + 4,
      maxBound: road.max - 4,
      maxSpeed,
      currentSpeed: maxSpeed,
      dir,
      yHeight: (road.y ?? 0) + 0.08,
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
    };

    vehicles.push(agent);
    existing.push(agent);
    laneBuckets.set(laneKey, existing);
  }

  // 2. Spawn Expressive Pedestrians (Business commuters + Leisure strollers + Park/Plaza social clusters)
  const walkingTarget = destinationId === 'giza' ? 60 : 114;
  for (let i = 0; i < walkingTarget && groundRoads.length > 0; i++) {
    const road = groundRoads[i % groundRoads.length];
    const side = rand() > 0.5 ? 1 : -1;
    const dir: 1 | -1 = rand() > 0.5 ? 1 : -1;
    const archetype: PedArchetype = rand() < 0.52 ? 'business' : 'leisure';
    // Business walkers use brisk inner sidewalk lane; leisure strollers stroll closer to storefronts/parks
    const laneBase = archetype === 'business' ? 8.3 : 9.6;
    const sidewalkOffset = side * (laneBase + (dir === 1 ? 0.95 : 0.2) + (rand() - 0.5) * 0.35);

    const rMood = rand();
    let mood: PedMood = 'calm';
    let speed = archetype === 'business' ? 1.85 + rand() * 0.72 : 1.05 + rand() * 0.52;
    if (rMood < 0.17) {
      mood = 'nervous';
      speed = 2.3 + rand() * 0.75;
    } else if (rMood < 0.3) {
      mood = 'angry';
      speed = 2.0 + rand() * 0.65;
    } else if (rMood < 0.48) {
      mood = 'interacting';
      speed = archetype === 'leisure' ? 0.75 + rand() * 0.45 : 1.25 + rand() * 0.4;
    }
    moodCounts[mood]++;

    const pos = THREE.MathUtils.lerp(road.min * 0.78, road.max * 0.78, rand());
    const coord = road.center + sidewalkOffset;
    pedestrians.push({
      mode: 'walk',
      archetype,
      mood,
      axis: road.axis,
      sidewalkCoord: coord,
      lateralOffset: 0,
      pos,
      x: road.axis === 'x' ? pos : coord,
      z: road.axis === 'z' ? pos : coord,
      fixedX: 0,
      fixedZ: 0,
      fixedYaw: 0,
      minBound: road.min * 0.82,
      maxBound: road.max * 0.82,
      speed,
      dir,
      phase: rand() * Math.PI * 2,
      scale: 0.92 + rand() * 0.2,
      landmarkLookPhase: rand() * Math.PI * 2,
    });
  }

  // Paired Social & Park/Plaza Clusters (never overlapping, grounded cleanly on top of grass/sidewalks)
  const clusterCount = destinationId === 'giza' ? 14 : 26;
  for (let c = 0; c < clusterCount && groundRoads.length > 0; c++) {
    const inPark = parkZones.length > 0 && c % 3 === 0;
    let cx = 0;
    let cz = 0;
    if (inPark) {
      const pk = parkZones[c % parkZones.length];
      cx = pk.x + (rand() - 0.5) * (pk.w * 0.68);
      cz = pk.z + (rand() - 0.5) * (pk.d * 0.68);
    } else {
      const road = groundRoads[(c * 3) % groundRoads.length];
      const side = rand() > 0.5 ? 1 : -1;
      const along = THREE.MathUtils.lerp(road.min * 0.6, road.max * 0.6, rand());
      cx = road.axis === 'x' ? along : road.center + side * 10.1;
      cz = road.axis === 'z' ? along : road.center + side * 10.1;
    }

    const roll = rand();
    const pairMood: PedMood = roll < 0.52 ? 'chatting' : roll < 0.78 ? 'angry' : 'interacting';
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
        mode: 'stationary',
        archetype: inPark ? 'leisure' : member === 0 ? 'business' : 'leisure',
        mood: assignedMood,
        axis: 'z',
        sidewalkCoord: 0,
        lateralOffset: 0,
        pos: 0,
        x: mx,
        z: mz,
        fixedX: mx,
        fixedZ: mz,
        fixedYaw: faceYaw,
        minBound: 0,
        maxBound: 0,
        speed: 0,
        dir: 1,
        phase: rand() * Math.PI * 2 + member * 1.4,
        scale: 0.93 + rand() * 0.17,
        landmarkLookPhase: rand() * Math.PI * 2,
      });
    }
  }

  // --- Sculpted Multi-Part Instanced Vehicles ---
  const carN = vehicles.length;
  const chassisGeo = buildSculptedChassisGeo();
  const chassisMat = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.65 });
  const chassisInst = new THREE.InstancedMesh(chassisGeo, chassisMat, carN);
  chassisInst.frustumCulled = false;

  const cabinGeo = buildSculptedCabinGeo();
  const cabinMat = new THREE.MeshStandardMaterial({ color: '#172538', roughness: 0.1, metalness: 0.86 });
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, carN);
  cabinInst.frustumCulled = false;

  const headlightGeo = buildDualLampGeo();
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveIntensity: 2.3,
  });
  const headlightInst = new THREE.InstancedMesh(headlightGeo, headlightMat, carN);
  headlightInst.frustumCulled = false;

  const taillightGeo = buildDualLampGeo();
  const taillightMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 2.1,
  });
  const taillightInst = new THREE.InstancedMesh(taillightGeo, taillightMat, carN);
  taillightInst.frustumCulled = false;

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.82, metalness: 0.22 });
  const wheelInst = new THREE.InstancedMesh(wheelGeo, wheelMat, carN * 4);
  wheelInst.frustumCulled = false;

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
  }
  if (chassisInst.instanceColor) chassisInst.instanceColor.needsUpdate = true;

  group.add(chassisInst, cabinInst, headlightInst, taillightInst, wheelInst);

  // --- Sculpted Articulated Multi-part Expressive Citizens ---
  const pedN = pedestrians.length;
  const pedGeos = buildPedestrianGeometries();
  const torsoMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.06 });
  const torsoInst = new THREE.InstancedMesh(pedGeos.torso, torsoMat, Math.max(1, pedN));
  torsoInst.frustumCulled = false;

  const headMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.02 });
  const headInst = new THREE.InstancedMesh(pedGeos.head, headMat, Math.max(1, pedN));
  headInst.frustumCulled = false;

  const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.05 });
  const hairInst = new THREE.InstancedMesh(pedGeos.hair, hairMat, Math.max(1, pedN));
  hairInst.frustumCulled = false;

  const armMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.05 });
  const armLInst = new THREE.InstancedMesh(pedGeos.arm, armMat, Math.max(1, pedN));
  const armRInst = new THREE.InstancedMesh(pedGeos.arm, armMat, Math.max(1, pedN));
  armLInst.frustumCulled = false;
  armRInst.frustumCulled = false;

  const legMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.04 });
  const legLInst = new THREE.InstancedMesh(pedGeos.leg, legMat, Math.max(1, pedN));
  const legRInst = new THREE.InstancedMesh(pedGeos.leg, legMat, Math.max(1, pedN));
  legLInst.frustumCulled = false;
  legRInst.frustumCulled = false;

  const moodGeo = new THREE.OctahedronGeometry(0.11, 0);
  const moodMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.82 });
  const moodInst = new THREE.InstancedMesh(moodGeo, moodMat, Math.max(1, pedN));
  moodInst.frustumCulled = false;

  const businessCoats = ['#1e293b', '#334155', '#1e3a5f', '#3f3f46', '#475569', '#27272a', '#2c3e50'];
  const leisureJackets = ['#2563eb', '#dc2626', '#0f766e', '#d97706', '#e2e8f0', '#7c3aed', '#be123c', '#0284c7', '#16a34a'];
  const trouserColors = ['#1e293b', '#27272a', '#334155', '#1d3557', '#3b2f2f', '#475569'];
  const skinColors = ['#f5cba7', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#6b4226'];
  const hairColors = ['#1c1917', '#3b271c', '#5c3c24', '#b4833e', '#d6b478', '#78350f', '#9ca3af'];

  for (let i = 0; i < pedN; i++) {
    const p = pedestrians[i];
    const coatList = p.archetype === 'business' ? businessCoats : leisureJackets;
    const jacket = coatList[Math.floor(rand() * coatList.length)];
    tmpCol.set(jacket);
    torsoInst.setColorAt(i, tmpCol);
    armLInst.setColorAt(i, tmpCol);
    armRInst.setColorAt(i, tmpCol);

    tmpCol.set(trouserColors[Math.floor(rand() * trouserColors.length)]);
    legLInst.setColorAt(i, tmpCol);
    legRInst.setColorAt(i, tmpCol);

    tmpCol.set(skinColors[Math.floor(rand() * skinColors.length)]);
    headInst.setColorAt(i, tmpCol);

    tmpCol.set(hairColors[Math.floor(rand() * hairColors.length)]);
    hairInst.setColorAt(i, tmpCol);

    if (p.mood === 'angry') tmpCol.set('#ef4444');
    else if (p.mood === 'nervous') tmpCol.set('#facc15');
    else if (p.mood === 'chatting') tmpCol.set('#38bdf8');
    else if (p.mood === 'interacting') tmpCol.set('#34d399');
    else tmpCol.set('#94a3b8');
    moodInst.setColorAt(i, tmpCol);
  }
  [torsoInst, armLInst, armRInst, legLInst, legRInst, headInst, hairInst, moodInst].forEach((inst) => {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.count = pedN;
  });

  if (pedN > 0) {
    group.add(torsoInst, headInst, hairInst, armLInst, armRInst, legLInst, legRInst, moodInst);
  }

  const dummy = new THREE.Object3D();
  const spatialGrid = new Map<number, number[]>();
  // Flush ground base matching sidewalk & grass park top (y = 0.14) so shoes NEVER sink into turf!
  const PED_GROUND_Y = 0.14;

  const update = (elapsed: number, dt: number, playerLocalPos?: THREE.Vector3) => {
    const zAxisGreen = Math.floor(elapsed / 9.0) % 2 === 0;

    // 1. Collision-Free Vehicle Kinematics
    for (const laneList of laneBuckets.values()) {
      for (let idx = 0; idx < laneList.length; idx++) {
        const v = laneList[idx];
        let targetSpeed = v.maxSpeed;

        for (let j = 0; j < laneList.length; j++) {
          if (idx === j) continue;
          const other = laneList[j];
          const deltaAhead = (other.pos - v.pos) * v.dir;
          if (deltaAhead > 0) {
            const minGap = (v.length + other.length) * 0.5 + 4.8;
            if (deltaAhead < minGap + 14) {
              const t = THREE.MathUtils.clamp((deltaAhead - minGap) / 14, 0, 1);
              targetSpeed = Math.min(targetSpeed, other.currentSpeed * (1 - t) + v.maxSpeed * t);
              if (deltaAhead <= minGap + 0.5) targetSpeed = 0;
            }
          }
        }

        if (v.yHeight < 2) {
          const isGreen = v.axis === 'z' ? zAxisGreen : !zAxisGreen;
          if (!isGreen) {
            for (const ix of intersections) {
              const crossMatch = Math.abs(v.laneCoord - (v.axis === 'z' ? ix.x : ix.z)) < 6.5;
              if (!crossMatch) continue;
              const ixAlong = v.axis === 'z' ? ix.z : ix.x;
              const stopLine = ixAlong - v.dir * (11.5 + v.length * 0.5);
              const distToStop = (stopLine - v.pos) * v.dir;
              if (distToStop > -0.5 && distToStop < 18) {
                const brakeT = THREE.MathUtils.clamp(distToStop / 18, 0, 1);
                targetSpeed = Math.min(targetSpeed, brakeT * v.maxSpeed * 0.65);
                if (distToStop < 1.6) targetSpeed = 0;
              }
            }
          }
        }

        v.currentSpeed = THREE.MathUtils.damp(v.currentSpeed, targetSpeed, 5.5, dt);
        v.pos += v.currentSpeed * v.dir * dt;
        if (v.dir === 1 && v.pos > v.maxBound) v.pos = v.minBound;
        if (v.dir === -1 && v.pos < v.minBound) v.pos = v.maxBound;
      }
    }

    for (let i = 0; i < carN; i++) {
      const v = vehicles[i];
      const x = v.axis === 'x' ? v.pos : v.laneCoord;
      const z = v.axis === 'z' ? v.pos : v.laneCoord;
      const yaw =
        v.axis === 'z'
          ? v.dir === 1
            ? 0
            : Math.PI
          : v.dir === 1
            ? Math.PI / 2
            : -Math.PI / 2;

      const yBase = v.yHeight;
      dummy.position.set(x, yBase + 0.36 + v.height * 0.48, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(v.width, v.height, v.length);
      dummy.updateMatrix();
      chassisInst.setMatrixAt(i, dummy.matrix);

      const isTallCab = v.kind === 'bus' || v.kind === 'truck';
      const cabH = isTallCab ? v.height * 0.34 : v.height * 0.64;
      const cabL = v.kind === 'bus' ? v.length * 0.92 : v.kind === 'truck' ? v.length * 0.34 : v.length * 0.54;
      const cabY = yBase + 0.36 + v.height * 0.92 + cabH * 0.42;
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const cabFwdShift = v.kind === 'truck' ? v.length * 0.28 : -v.length * 0.04;

      dummy.position.set(x + sinY * cabFwdShift, cabY, z + cosY * cabFwdShift);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(v.width * 0.88, cabH, cabL);
      dummy.updateMatrix();
      cabinInst.setMatrixAt(i, dummy.matrix);

      const halfL = v.length * 0.5 + 0.03;
      dummy.position.set(x + sinY * halfL, yBase + 0.68, z + cosY * halfL);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(v.width, 1, 1);
      dummy.updateMatrix();
      headlightInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x - sinY * halfL, yBase + 0.72, z - cosY * halfL);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(v.width, 1, 1);
      dummy.updateMatrix();
      taillightInst.setMatrixAt(i, dummy.matrix);

      const wheelBase = v.length * 0.31;
      const trackHalf = v.width * 0.47;
      let wi = i * 4;
      for (const lz of [-wheelBase, wheelBase]) {
        for (const lx of [-trackHalf, trackHalf]) {
          const wx = x + sinY * lz + cosY * lx;
          const wz = z + cosY * lz - sinY * lx;
          dummy.position.set(wx, yBase + 0.36, wz);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          wheelInst.setMatrixAt(wi++, dummy.matrix);
        }
      }
    }
    chassisInst.instanceMatrix.needsUpdate = true;
    cabinInst.instanceMatrix.needsUpdate = true;
    headlightInst.instanceMatrix.needsUpdate = true;
    taillightInst.instanceMatrix.needsUpdate = true;
    wheelInst.instanceMatrix.needsUpdate = true;

    // 2. Collision-Free Pedestrian Movement (Business vs Leisure Pathfinding + Spatial Hash)
    spatialGrid.clear();
    const CELL = 3.0;
    const hashCell = (cx: number, cz: number) => ((cx + 2048) << 12) ^ (cz + 2048);
    const playerNearGround = Boolean(playerLocalPos && playerLocalPos.y < 14);

    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      let pausedForInteraction = false;

      if (playerNearGround && playerLocalPos) {
        const pdx = playerLocalPos.x - p.x;
        const pdz = playerLocalPos.z - p.z;
        const pDistSq = pdx * pdx + pdz * pdz;
        if (pDistSq < 110 && p.archetype === 'leisure' && p.mood !== 'angry') {
          // Leisure strollers pause briefly to wave or admire the hovering visitor!
          pausedForInteraction = pDistSq < 64;
        }
      }

      if (p.mode === 'walk') {
        const landmarkPause =
          p.archetype === 'leisure' && Math.sin(elapsed * 0.42 + p.landmarkLookPhase) > 0.84;
        const pauseWave = p.mood === 'interacting' ? Math.sin(elapsed * 0.55 + p.phase) : 1;
        if (!pausedForInteraction && !landmarkPause && pauseWave > -0.15) {
          p.pos += p.speed * p.dir * dt;
          if (p.dir === 1 && p.pos > p.maxBound) p.dir = -1;
          if (p.dir === -1 && p.pos < p.minBound) p.dir = 1;
        }
        // Leisure pedestrians gently meander; business commuters hold straight crisp lines
        const meanderTarget = p.archetype === 'leisure' ? Math.sin(elapsed * 0.6 + p.phase) * 0.45 : 0;
        p.lateralOffset = THREE.MathUtils.damp(p.lateralOffset, meanderTarget, 2.2, dt);
        p.x = p.axis === 'x' ? p.pos : p.sidewalkCoord + p.lateralOffset;
        p.z = p.axis === 'z' ? p.pos : p.sidewalkCoord + p.lateralOffset;
      } else {
        p.x = p.fixedX;
        p.z = p.fixedZ;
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
            const dx = p.x - other.x;
            const dz = p.z - other.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < minPedDist * minPedDist) {
              const d = Math.max(0.05, Math.sqrt(dSq));
              const push = (minPedDist - d) * 0.58;
              const nx = dx / d;
              const nz = dz / d;
              if (p.axis === 'z') {
                p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + nx * push * 1.4, -1.75, 1.75);
                p.pos += nz * push * 0.45;
              } else {
                p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + nz * push * 1.4, -1.75, 1.75);
                p.pos += nx * push * 0.45;
              }
              p.x = p.axis === 'x' ? p.pos : p.sidewalkCoord + p.lateralOffset;
              p.z = p.axis === 'z' ? p.pos : p.sidewalkCoord + p.lateralOffset;
            }
          }
        }
      }

      if (playerNearGround && playerLocalPos) {
        const dx = p.x - playerLocalPos.x;
        const dz = p.z - playerLocalPos.z;
        const dSq = dx * dx + dz * dz;
        const playerClearRadius = 1.65;
        if (dSq < playerClearRadius * playerClearRadius) {
          const d = Math.max(0.08, Math.sqrt(dSq));
          const push = (playerClearRadius - d) * 0.85;
          if (p.axis === 'z') {
            p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + (dx / d) * push, -2.1, 2.1);
            p.pos += (dz / d) * push * 0.5;
          } else {
            p.lateralOffset = THREE.MathUtils.clamp(p.lateralOffset + (dz / d) * push, -2.1, 2.1);
            p.pos += (dx / d) * push * 0.5;
          }
          p.x = p.axis === 'x' ? p.pos : p.sidewalkCoord + p.lateralOffset;
          p.z = p.axis === 'z' ? p.pos : p.sidewalkCoord + p.lateralOffset;
        }
      }
    }

    // 3. Write Articulated High-Detail Citizen Matrices (grounded cleanly at PED_GROUND_Y!)
    for (let i = 0; i < pedN; i++) {
      const p = pedestrians[i];
      const x = p.x;
      const z = p.z;
      let yaw = p.fixedYaw;
      let stride = 0;
      let isWavingAtPlayer = false;
      let isGazingLandmark = false;

      if (p.mode === 'walk') {
        const landmarkPause =
          p.archetype === 'leisure' && Math.sin(elapsed * 0.42 + p.landmarkLookPhase) > 0.84;
        const pauseWave = p.mood === 'interacting' ? Math.sin(elapsed * 0.55 + p.phase) : 1;
        isGazingLandmark = landmarkPause;
        if (!landmarkPause && pauseWave > -0.15) {
          stride = elapsed * p.speed * 4.5 + p.phase;
        }
        yaw =
          p.axis === 'z'
            ? p.dir === 1
              ? 0
              : Math.PI
            : p.dir === 1
              ? Math.PI / 2
              : -Math.PI / 2;
      }

      const s = p.scale;
      let headYawOff = 0;
      let headPitch = 0;

      // Player proximity trigger: wave, look up, or greet nearby visitor!
      if (playerNearGround && playerLocalPos) {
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
            // Business commuters glance toward the player while walking past
            let diff = toPlayerYaw - yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            headYawOff = THREE.MathUtils.clamp(diff, -0.85, 0.85);
            headPitch = -Math.min(0.38, Math.max(0, (playerLocalPos.y - 1.7) / Math.max(4, pDist)) * 0.5);
          }
        }
      }

      if (!isWavingAtPlayer && isGazingLandmark) {
        // Turn and gaze up toward city hero landmark at origin (0, 0)
        yaw = Math.atan2(-x, -z);
        headPitch = -0.34;
      }

      const legSwing = p.mode === 'walk' && stride !== 0 ? Math.sin(stride) * (p.mood === 'angry' ? 0.58 : 0.44) : 0;
      const bob = p.mode === 'walk' && stride !== 0 ? Math.abs(Math.sin(stride)) * 0.055 * s : 0;

      let armLPitch = -legSwing * 0.68;
      let armRPitch = legSwing * 0.68;
      let armLRoll = 0.05;
      let armRRoll = -0.05;
      let torsoLean = 0;

      if (isWavingAtPlayer) {
        // Enthusiastic friendly wave toward the player!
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

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const y0 = PED_GROUND_Y + bob;

      // Hip = 0.72 * s above PED_GROUND_Y (shoe bottom = -0.72 * s -> rests right at PED_GROUND_Y!)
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
      hairInst.setMatrixAt(i, dummy.matrix);

      const shoulderOff = 0.24 * s;
      dummy.position.set(x - cosY * shoulderOff, y0 + 1.3 * s, z + sinY * shoulderOff);
      dummy.rotation.set(armLPitch, yaw, armLRoll, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      armLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + cosY * shoulderOff, y0 + 1.3 * s, z - sinY * shoulderOff);
      dummy.rotation.set(armRPitch, yaw, armRRoll, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      armRInst.setMatrixAt(i, dummy.matrix);

      const hipOff = 0.115 * s;
      dummy.position.set(x - cosY * hipOff, y0 + 0.73 * s, z + sinY * hipOff);
      dummy.rotation.set(legSwing, yaw, 0, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      legLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + cosY * hipOff, y0 + 0.73 * s, z - sinY * hipOff);
      dummy.rotation.set(-legSwing, yaw, 0, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      legRInst.setMatrixAt(i, dummy.matrix);

      if (p.mood === 'calm' && !isWavingAtPlayer) {
        dummy.scale.setScalar(0.0001);
        dummy.position.set(x, -10, z);
      } else {
        const hover = Math.sin(elapsed * 4.0 + p.phase) * 0.07;
        dummy.position.set(x, y0 + 2.02 * s + hover, z);
        dummy.rotation.set(0, elapsed * 2.2 + p.phase, 0);
        dummy.scale.setScalar(s * (p.mood === 'angry' ? 1.15 : 0.85));
      }
      dummy.updateMatrix();
      moodInst.setMatrixAt(i, dummy.matrix);
    }

    if (pedN > 0) {
      torsoInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      hairInst.instanceMatrix.needsUpdate = true;
      armLInst.instanceMatrix.needsUpdate = true;
      armRInst.instanceMatrix.needsUpdate = true;
      legLInst.instanceMatrix.needsUpdate = true;
      legRInst.instanceMatrix.needsUpdate = true;
      moodInst.instanceMatrix.needsUpdate = true;
    }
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
    pedGeos.torso.dispose();
    pedGeos.head.dispose();
    pedGeos.hair.dispose();
    pedGeos.arm.dispose();
    pedGeos.leg.dispose();
    torsoMat.dispose();
    headMat.dispose();
    hairMat.dispose();
    armMat.dispose();
    legMat.dispose();
    moodGeo.dispose();
    moodMat.dispose();
  };

  return {
    group,
    carCount: carN,
    pedestrianCount: pedN,
    moodCounts,
    update,
    dispose,
  };
}

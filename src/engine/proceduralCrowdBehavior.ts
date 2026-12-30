import * as THREE from 'three';
import type { CrowdMoodCounts } from '../types';
import { evaluateBridgeElevation } from './architecture';
import type { InfiniteBiomeKind } from './infiniteWorld';
import type { ObstacleRect, ParkZoneRect, RoadLaneSpec } from './livingCity';
import type { StreetPortal } from './interiors';
import { carAt, slideTo, street, trafficComing } from './streetMap';
import { spotDraw, type SpotKind, type StreetSpot } from './streetSpots';

export type DistrictDensityType =
  | 'cbd-core'
  | 'mixed-commercial'
  | 'residential'
  | 'park-plaza'
  | 'industrial'
  | 'rural';

export type CrowdSocialState =
  | 'roaming'
  | 'joining-group'
  | 'in-group'
  | 'breaking-group'
  | 'reacting-cheer'
  | 'reacting-scatter';

export interface BuildingFootprintMeta {
  /** Walls that end above a drop: those below this height pass under them. */
  floor?: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotation?: number;
  kind: 'tower' | 'residential' | 'commercial' | 'warehouse';
}

export interface BuildingDensitySample {
  /** Normalized 0..1 local architectural density (footprint coverage + vertical mass) */
  density: number;
  /** Average building height in meters around this coordinate */
  avgHeight: number;
  /** 0..1 ratio of commercial/tower/portal activity */
  commercialRatio: number;
  districtType: DistrictDensityType;
}

export interface CrowdCityMetadata {
  cityId: string;
  buildings: BuildingFootprintMeta[];
  roads: RoadLaneSpec[];
  parks: ParkZoneRect[];
  portals: StreetPortal[];
  obstacles: ObstacleRect[];
}

export interface CrowdAgentView {
  readonly id: number;
  /** Off the street for now. */
  readonly away?: boolean;
  readonly hijacked?: boolean;
  mode: 'walk' | 'stationary' | 'angry-bump' | 'walking-to-car' | 'in-car' | 'walking-to-building' | 'inside-building' | 'leaving-building';
  archetype: 'business' | 'leisure';
  mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting';
  baseMood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting';
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  isBeachgoer?: boolean;
  /** Extended behavioral state written by ProceduralCrowdBehavior for articulated animations */
  crowdState?: CrowdSocialState;
  crowdGroupId?: number;
  crowdMoving?: boolean;
  /** At the kerb, looking for a gap. */
  crowdWaiting?: boolean;
  /** What they have stopped for, how far they have settled into it (0 to 1), and the height of their seat. */
  doing?: SpotKind;
  settled?: number;
  seat?: number;
  jogging?: boolean;
  crowdLookX?: number;
  crowdLookZ?: number;
  crowdSpeaking?: boolean;
  crowdDensityPace?: number;
  panicTimer?: number;
}

export interface CrowdBehaviorStats {
  activeGroups: number;
  groupedPedestrians: number;
  pathfindingAgents: number;
  navNodeCount: number;
  localBuildingDensity: number;
  localDistrictType: DistrictDensityType;
  totalGroupFormations: number;
  totalGroupDispersals: number;
}

interface Edge {
  to: number;
  cost: number;
  /** The way there, x and z in pairs, round whatever stands between; null until somebody first takes it. */
  way: number[] | null;
  /** Steps on to a road, at a crossing. */
  crossing: boolean;
}

interface NavNode {
  id: number;
  x: number;
  z: number;
  kind: 'intersection' | 'sidewalk' | 'portal' | 'park';
  density: number;
  commercialRatio: number;
  neighbors: Edge[];
}

interface AgentPathState {
  /** Seconds until the next look for a pavement near the player. */
  rejoinWait?: number;
  enabled: boolean;
  path: number[];
  pathCursor: number;
  currentNodeId: number;
  goalNodeId: number;
  targetX: number;
  targetZ: number;
  vx: number;
  vz: number;
  socialState: CrowdSocialState;
  groupId: number;
  groupSlotAngle: number;
  socialCooldown: number;
  reactTimer: number;
  pauseTimer: number;
  repathCooldown: number;
  stuckAccum: number;
  lastProgressX: number;
  lastProgressZ: number;
  laneSideBias: 1 | -1;
  way: number[];
  wayAt: number;
  crossing: boolean;
  /** Seconds spent at the kerb. */
  waited: number;
  spot: StreetSpot | null;
  /** On the way there, there, or getting up again. */
  spotPhase: 'going' | 'there' | 'leaving';
  spotTimer: number;
}

interface EmergentSocialGroup {
  id: number;
  active: boolean;
  phase: 'forming' | 'active' | 'breaking';
  cx: number;
  cz: number;
  radius: number;
  maxMembers: number;
  members: number[];
  timer: number;
  phaseTimer: number;
  speakerSlot: number;
  speakerSwitchTimer: number;
  districtType: DistrictDensityType;
  density: number;
  energy: number;
}

/** How far from the player people are put back on the street, and how far off they may wander before that. */
const REACH = 105, STRAY = 135;
const MAX_NODES = 2600;
const GRID_EXTENT = 1200;
const GRID_CELL = 40;
const GRID_DIM = (GRID_EXTENT * 2) / GRID_CELL; // 60x60 cells
const GRID_TOTAL = GRID_DIM * GRID_DIM;

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function deterministicRand(seed: number): () => number {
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
 * Spatial Building Density Grid (40m cells covering ±1200m) computed from live building footprints,
 * heights, venues/portals, and park zones. Supports O(1) bilinear density queries with zero GC.
 */
export class BuildingDensityMap {
  private readonly densityGrid = new Float32Array(GRID_TOTAL);
  private readonly heightGrid = new Float32Array(GRID_TOTAL);
  private readonly commercialGrid = new Float32Array(GRID_TOTAL);
  private readonly parkMask = new Float32Array(GRID_TOTAL);
  private readonly warehouseMask = new Float32Array(GRID_TOTAL);

  constructor(meta: CrowdCityMetadata) {
    this.buildFromMetadata(meta);
  }

  private buildFromMetadata(meta: CrowdCityMetadata): void {
    const rawMass = new Float32Array(GRID_TOTAL);
    const rawCount = new Float32Array(GRID_TOTAL);
    const rawHeightSum = new Float32Array(GRID_TOTAL);
    const rawCommSum = new Float32Array(GRID_TOTAL);

    // 1. Rasterize all building footprints & vertical mass into spatial density cells
    for (let i = 0; i < meta.buildings.length; i++) {
      const b = meta.buildings[i];
      const gx = Math.floor((b.x + GRID_EXTENT) / GRID_CELL);
      const gz = Math.floor((b.z + GRID_EXTENT) / GRID_CELL);
      if (gx < 0 || gx >= GRID_DIM || gz < 0 || gz >= GRID_DIM) continue;
      const idx = gz * GRID_DIM + gx;

      const areaRatio = Math.min(1.0, (b.width * b.depth) / (GRID_CELL * GRID_CELL));
      const verticalWeight = 0.35 + Math.min(1.85, b.height / 55);
      rawMass[idx] += areaRatio * verticalWeight * 2.1;
      rawCount[idx] += 1;
      rawHeightSum[idx] += b.height;

      const commWeight =
        b.kind === 'tower' ? 0.92 : b.kind === 'commercial' ? 1.0 : b.kind === 'warehouse' ? 0.22 : 0.28;
      rawCommSum[idx] += commWeight;
      if (b.kind === 'warehouse') {
        this.warehouseMask[idx] = Math.min(1, this.warehouseMask[idx] + 0.55);
      }
    }

    // 2. Boost commercial vibrancy around enterable portals & street venues
    for (let i = 0; i < meta.portals.length; i++) {
      const p = meta.portals[i];
      const gx = Math.floor((p.position.x + GRID_EXTENT) / GRID_CELL);
      const gz = Math.floor((p.position.z + GRID_EXTENT) / GRID_CELL);
      if (gx < 0 || gx >= GRID_DIM || gz < 0 || gz >= GRID_DIM) continue;
      const idx = gz * GRID_DIM + gx;
      rawMass[idx] += 0.38;
      rawCommSum[idx] += 1.1;
      rawCount[idx] += 1;
    }

    // 3. Mark open grass parks & plazas so crowds naturally shift to relaxed social circles there
    for (let i = 0; i < meta.parks.length; i++) {
      const pk = meta.parks[i];
      const minX = clampInt(Math.floor((pk.x - pk.w * 0.5 + GRID_EXTENT) / GRID_CELL), 0, GRID_DIM - 1);
      const maxX = clampInt(Math.floor((pk.x + pk.w * 0.5 + GRID_EXTENT) / GRID_CELL), 0, GRID_DIM - 1);
      const minZ = clampInt(Math.floor((pk.z - pk.d * 0.5 + GRID_EXTENT) / GRID_CELL), 0, GRID_DIM - 1);
      const maxZ = clampInt(Math.floor((pk.z + pk.d * 0.5 + GRID_EXTENT) / GRID_CELL), 0, GRID_DIM - 1);
      for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
          this.parkMask[gz * GRID_DIM + gx] = 1.0;
        }
      }
    }

    // 4. Normalize raw per-cell metrics before spatial smoothing
    const tmpDensity = new Float32Array(GRID_TOTAL);
    const tmpHeight = new Float32Array(GRID_TOTAL);
    const tmpComm = new Float32Array(GRID_TOTAL);
    for (let idx = 0; idx < GRID_TOTAL; idx++) {
      tmpDensity[idx] = Math.min(1.0, rawMass[idx] * 0.65);
      if (rawCount[idx] > 0) {
        tmpHeight[idx] = rawHeightSum[idx] / rawCount[idx];
        tmpComm[idx] = Math.min(1.0, rawCommSum[idx] / rawCount[idx]);
      }
    }

    // 5. 3x3 weighted spatial neighborhood kernel so sidewalks inherit nearby block building density smoothly
    for (let gz = 0; gz < GRID_DIM; gz++) {
      for (let gx = 0; gx < GRID_DIM; gx++) {
        let dSum = 0;
        let hSum = 0;
        let cSum = 0;
        let wSum = 0;
        for (let oz = -1; oz <= 1; oz++) {
          const nz = gz + oz;
          if (nz < 0 || nz >= GRID_DIM) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = gx + ox;
            if (nx < 0 || nx >= GRID_DIM) continue;
            const w = ox === 0 && oz === 0 ? 4 : ox === 0 || oz === 0 ? 2 : 1;
            const nIdx = nz * GRID_DIM + nx;
            dSum += tmpDensity[nIdx] * w;
            hSum += tmpHeight[nIdx] * w;
            cSum += tmpComm[nIdx] * w;
            wSum += w;
          }
        }
        const idx = gz * GRID_DIM + gx;
        const parkRelief = this.parkMask[idx] > 0.5 ? 0.35 : 1.0;
        this.densityGrid[idx] = Math.min(1.0, (dSum / wSum) * parkRelief);
        this.heightGrid[idx] = hSum / wSum;
        this.commercialGrid[idx] = Math.min(1.0, cSum / wSum);
      }
    }
  }

  public sample(x: number, z: number, out: BuildingDensitySample): BuildingDensitySample {
    const fx = (x + GRID_EXTENT) / GRID_CELL - 0.5;
    const fz = (z + GRID_EXTENT) / GRID_CELL - 0.5;
    const x0 = clampInt(Math.floor(fx), 0, GRID_DIM - 1);
    const z0 = clampInt(Math.floor(fz), 0, GRID_DIM - 1);
    const x1 = clampInt(x0 + 1, 0, GRID_DIM - 1);
    const z1 = clampInt(z0 + 1, 0, GRID_DIM - 1);
    const tx = THREE.MathUtils.clamp(fx - x0, 0, 1);
    const tz = THREE.MathUtils.clamp(fz - z0, 0, 1);

    const i00 = z0 * GRID_DIM + x0;
    const i10 = z0 * GRID_DIM + x1;
    const i01 = z1 * GRID_DIM + x0;
    const i11 = z1 * GRID_DIM + x1;

    const bilerp = (arr: Float32Array) => {
      const a = arr[i00] + (arr[i10] - arr[i00]) * tx;
      const b = arr[i01] + (arr[i11] - arr[i01]) * tx;
      return a + (b - a) * tz;
    };

    const density = bilerp(this.densityGrid);
    const avgHeight = bilerp(this.heightGrid);
    const commercialRatio = bilerp(this.commercialGrid);
    const isPark = this.parkMask[i00] > 0.5;
    const isWarehouse = this.warehouseMask[i00] > 0.45;

    let districtType: DistrictDensityType;
    if (isPark) {
      districtType = 'park-plaza';
    } else if (isWarehouse && commercialRatio < 0.4) {
      districtType = 'industrial';
    } else if (density >= 0.62 || avgHeight >= 46) {
      districtType = 'cbd-core';
    } else if (density >= 0.28 && commercialRatio >= 0.44) {
      districtType = 'mixed-commercial';
    } else if (density >= 0.14) {
      districtType = 'residential';
    } else {
      districtType = 'rural';
    }

    out.density = density;
    out.avgHeight = avgHeight;
    out.commercialRatio = commercialRatio;
    out.districtType = districtType;
    return out;
  }
}

export function sampleProceduralBiomeDensity(
  biome: InfiniteBiomeKind,
  out: BuildingDensitySample
): BuildingDensitySample {
  if (biome === 'megacity') {
    out.density = 0.86;
    out.avgHeight = 82;
    out.commercialRatio = 0.84;
    out.districtType = 'cbd-core';
  } else if (biome === 'suburbs') {
    out.density = 0.42;
    out.avgHeight = 15;
    out.commercialRatio = 0.36;
    out.districtType = 'residential';
  } else if (biome === 'mediterranean') {
    out.density = 0.28;
    out.avgHeight = 11;
    out.commercialRatio = 0.48;
    out.districtType = 'mixed-commercial';
  } else if (biome === 'farmland') {
    out.density = 0.1;
    out.avgHeight = 7;
    out.commercialRatio = 0.15;
    out.districtType = 'rural';
  } else {
    out.density = 0.04;
    out.avgHeight = 4;
    out.commercialRatio = 0.05;
    out.districtType = 'rural';
  }
  return out;
}

/**
 * Procedural Crowd Behavior Module owned directly by TerraFlightEngine.
 * Calculates real-time multi-node pedestrian A* pathfinding, building-density-modulated flow,
 * social-force obstacle avoidance, and emergent social group formation / joining / breaking.
 */
export class ProceduralCrowdBehavior {
  private densityMap: BuildingDensityMap | null = null;
  private metadata: CrowdCityMetadata | null = null;
  private agents: CrowdAgentView[] = [];
  private agentStates: AgentPathState[] = [];
  private navNodes: NavNode[] = [];
  private groups: EmergentSocialGroup[] = [];
  private moodCountsRef: CrowdMoodCounts | null = null;
  private onMoodChanged: ((agentId: number, mood: CrowdAgentView['mood']) => void) | null = null;

  private rand = deterministicRand(1337);
  private totalGroupFormations = 0;
  private totalGroupDispersals = 0;
  private lastLocalSample: BuildingDensitySample = {
    density: 0.5,
    avgHeight: 30,
    commercialRatio: 0.5,
    districtType: 'mixed-commercial',
  };

  // Preallocated zero-GC A* buffers & spatial hash grid
  private aStarG = new Float32Array(0);
  private aStarF = new Float32Array(0);
  private aStarCameFrom = new Int32Array(0);
  private aStarClosed = new Uint8Array(0);
  private aStarOpen = new Int32Array(0);
  private readonly spatialGrid = new Map<number, number[]>();
  // Keep the cell arrays alive between frames instead of allocating a fresh
  // bucket for every occupied cell on every crowd update.
  private readonly spatialGridBuckets: number[][] = [];
  private readonly _tmpSample: BuildingDensitySample = {
    density: 0,
    avgHeight: 0,
    commercialRatio: 0,
    districtType: 'rural',
  };

  /** People who walk after the player, by index. */
  private readonly followers = new Set<number>();
  /** Those round a point start to follow; if anybody does already, they are let go instead. */
  public follow(x: number, z: number): number {
    if (this.followers.size) { this.followers.clear(); return 0; }
    this.agents.forEach((a, i) => { if (this.followers.size < 24 && a.mode === 'walk' && !a.away && !a.hijacked && Math.hypot(a.x - x, a.z - z) < 14) this.followers.add(i); });
    return this.followers.size;
  }
  /** One person, by their number, walks after the player and nobody else does; null lets them go. */
  public bring(npc: number | null): void {
    this.followers.clear();
    const i = npc === null ? -1 : this.agents.findIndex((a) => a.id === npc);
    if (i >= 0) this.followers.add(i);
  }
  /** Each keeps a place of their own in a loose crescent behind the player. */
  private trail(i: number, ag: CrowdAgentView, st: AgentPathState, player: { x: number; z: number }, dt: number): void {
    const a = i * 2.4, r = 2.6 + (i % 5) * 0.9, dx = player.x + Math.sin(a) * r - ag.x, dz = player.z + Math.cos(a) * r - ag.z, d = Math.hypot(dx, dz);
    this.leaveSpot(i, ag, st);
    if (st.groupId >= 0) this.removeAgentFromGroup(i, st);
    ag.crowdMoving = d > 0.9;
    ag.crowdSpeaking = ag.crowdWaiting = false;
    if (d > 0.9) {
      const step = Math.min(d, Math.min(5.5, 1.3 + d * 0.35) * dt);
      slideTo(ag, ag.x + (dx / d) * step, ag.z + (dz / d) * step);
    }
    ag.yaw = lerpAngle(ag.yaw, d > 0.9 ? Math.atan2(dx, dz) : Math.atan2(player.x - ag.x, player.z - ag.z), Math.min(1, dt * 7));
  }

  constructor() {
    const MAX_GROUPS = 28;
    for (let i = 0; i < MAX_GROUPS; i++) {
      this.groups.push({
        id: i,
        active: false,
        phase: 'forming',
        cx: 0,
        cz: 0,
        radius: 1.0,
        maxMembers: 3,
        members: [],
        timer: 0,
        phaseTimer: 0,
        speakerSlot: 0,
        speakerSwitchTimer: 3.0,
        districtType: 'mixed-commercial',
        density: 0.5,
        energy: 0.7,
      });
    }
  }

  public bindCity(
    metadata: CrowdCityMetadata,
    agents: CrowdAgentView[],
    moodCountsRef: CrowdMoodCounts,
    onMoodChanged: (agentId: number, mood: CrowdAgentView['mood']) => void
  ): void {
    this.unbindCity();
    this.metadata = metadata;
    this.agents = agents;
    this.moodCountsRef = moodCountsRef;
    this.onMoodChanged = onMoodChanged;

    let seed = 2166136261;
    for (let i = 0; i < metadata.cityId.length; i++) {
      seed = Math.imul(seed ^ metadata.cityId.charCodeAt(i), 16777619);
    }
    this.rand = deterministicRand(seed >>> 0);

    // 1. Build spatial building density grid from city footprints, heights, portals & parks
    this.densityMap = new BuildingDensityMap(metadata);

    // 2. Construct sidewalk + crosswalk + plaza navigation graph weighted by building density
    this.buildSidewalkNavGraph(metadata, this.densityMap);

    // 3. Allocate zero-GC A* workspace sized to graph
    const n = Math.max(1, this.navNodes.length);
    this.aStarG = new Float32Array(n);
    this.aStarF = new Float32Array(n);
    this.aStarCameFrom = new Int32Array(n);
    this.aStarClosed = new Uint8Array(n);
    this.aStarOpen = new Int32Array(n);

    // 4. Initialize per-agent pathfinding & emergent social states
    this.agentStates = agents.map((ag, idx) => {
      const canRoam = ag.mode === 'walk' && !ag.isBeachgoer && this.navNodes.length >= 2;
      const nearestId = canRoam ? this.findNearestNodeId(ag.x, ag.z) : -1;
      const st: AgentPathState = {
        enabled: canRoam,
        path: [],
        pathCursor: 0,
        currentNodeId: nearestId,
        goalNodeId: nearestId,
        targetX: ag.x,
        targetZ: ag.z,
        vx: Math.sin(ag.yaw) * ag.speed,
        vz: Math.cos(ag.yaw) * ag.speed,
        socialState: 'roaming',
        groupId: -1,
        groupSlotAngle: 0,
        socialCooldown: 1.5 + this.rand() * 8.0,
        reactTimer: 0,
        pauseTimer: 0,
        repathCooldown: this.rand() * 2.5,
        stuckAccum: 0,
        lastProgressX: ag.x,
        lastProgressZ: ag.z,
        laneSideBias: idx % 2 === 0 ? 1 : -1,
        way: [],
        wayAt: 0,
        crossing: false,
        waited: 0,
        spot: null,
        spotPhase: 'going',
        spotTimer: 0,
      };
      ag.crowdState = 'roaming';
      ag.crowdGroupId = -1;
      ag.crowdMoving = canRoam;
      ag.crowdSpeaking = false;
      ag.crowdDensityPace = 1.0;

      if (canRoam && nearestId >= 0) {
        this.assignNextPath(idx, ag, st);
      }
      return st;
    });
  }

  public unbindCity(): void {
    this.followers.clear();
    this.densityMap = null;
    this.metadata = null;
    this.agents = [];
    this.agentStates = [];
    this.navNodes = [];
    this.nearNodes.length = 0;
    this.rejoined = 0;
    this.walkersSettled = false;
    this.moodCountsRef = null;
    this.onMoodChanged = null;
    this.spatialGrid.clear();
    this.spatialGridBuckets.length = 0;
    for (let i = 0; i < this.groups.length; i++) {
      this.groups[i].active = false;
      this.groups[i].members.length = 0;
    }
  }

  private isBlocked(x: number, z: number, margin = 1.1): boolean {
    if (!this.metadata) return false;
    if (street.map) return !street.map.open(x, z, margin);
    const obs = this.metadata.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      if (x >= o.minX - margin && x <= o.maxX + margin && z >= o.minZ - margin && z <= o.maxZ + margin) {
        return true;
      }
    }
    return false;
  }

  private buildSidewalkNavGraph(meta: CrowdCityMetadata, densityMap: BuildingDensityMap): void {
    const nodes: NavNode[] = [];
    const addNode = (wantedX: number, wantedZ: number, kind: NavNode['kind'], apart = 14): number => {
      const spot = this.openSpotNear(wantedX, wantedZ, kind === 'portal' ? 5 : 3.4);
      if (!spot) return -1;
      const [x, z] = spot;
      // Deduplicate nodes within 14m so the graph stays compact and fast on Quest 3
      for (let i = 0; i < nodes.length; i++) {
        const dx = nodes[i].x - x;
        const dz = nodes[i].z - z;
        if (dx * dx + dz * dz < apart * apart) return i;
      }
      if (nodes.length >= MAX_NODES) return -1;
      const sample = densityMap.sample(x, z, this._tmpSample);
      const id = nodes.length;
      nodes.push({
        id,
        x,
        z,
        kind,
        density: sample.density,
        commercialRatio: sample.commercialRatio,
        neighbors: [],
      });
      return id;
    };

    const connect = (a: number, b: number, multiplier = 1.0, crossing = false) => {
      if (a < 0 || b < 0 || a === b) return;
      const na = nodes[a];
      const nb = nodes[b];
      const dist = Math.hypot(nb.x - na.x, nb.z - na.z);
      if (dist < 4 || dist > 260) return;
      this.link(na, nb, dist * multiplier, crossing);
    };

    const groundRoads = meta.roads.filter((r) => (r.y ?? 0) <= 1.2);
    const xRoads = groundRoads.filter((r) => r.axis === 'x');
    const zRoads = groundRoads.filter((r) => r.axis === 'z');

    // A. Intersection sidewalk corner nodes & crosswalk links
    for (let xi = 0; xi < xRoads.length; xi++) {
      const rx = xRoads[xi];
      for (let zi = 0; zi < zRoads.length; zi++) {
        const rz = zRoads[zi];
        if (rz.center < rx.min - 12 || rz.center > rx.max + 12) continue;
        if (rx.center < rz.min - 12 || rx.center > rz.max + 12) continue;
        if (rx.bridgeProfile && evaluateBridgeElevation(rz.center, rx.bridgeProfile).onBridge) continue;
        if (rz.bridgeProfile && evaluateBridgeElevation(rx.center, rz.bridgeProfile).onBridge) continue;

        const c00 = addNode(rz.center - 9.2, rx.center - 9.2, 'intersection');
        const c10 = addNode(rz.center + 9.2, rx.center - 9.2, 'intersection');
        const c01 = addNode(rz.center - 9.2, rx.center + 9.2, 'intersection');
        const c11 = addNode(rz.center + 9.2, rx.center + 9.2, 'intersection');
        // Crosswalks across intersection carry slight 1.15x cost preference
        connect(c00, c10, 1.15, true);
        connect(c01, c11, 1.15, true);
        connect(c00, c01, 1.15, true);
        connect(c10, c11, 1.15, true);
      }
    }

    // B. Sidewalk spine waypoints along each ground road (both sides, avoiding bridges)
    for (let rIdx = 0; rIdx < groundRoads.length; rIdx++) {
      const r = groundRoads[rIdx];
      const span = r.max - r.min;
      const stepCount = clampInt(Math.round(span / 60), 2, 16);
      for (const side of [-1, 1]) {
        const sideCoord = r.center + side * 9.2;
        let prevId = -1;
        for (let s = 0; s <= stepCount; s++) {
          const along = THREE.MathUtils.lerp(r.min + 14, r.max - 14, s / stepCount);
          if (r.bridgeProfile && evaluateBridgeElevation(along, r.bridgeProfile).onBridge) {
            prevId = -1;
            continue;
          }
          const nx = r.axis === 'x' ? along : sideCoord;
          const nz = r.axis === 'z' ? along : sideCoord;
          const nid = addNode(nx, nz, 'sidewalk');
          if (nid >= 0 && prevId >= 0) {
            // Side streets are crossed on the way along.
            connect(prevId, nid, 1.0);
            if (!nodes[prevId].neighbors.some((e) => e.to === nid)) connect(prevId, nid, 1.05, true);
          }
          if (nid >= 0) prevId = nid;
        }
      }
    }

    // Side streets: the four corners of each junction, joined along the kerbs. The ways between are found when first walked.
    const runs = (street.map?.streets ?? []).filter((r) => Math.abs(r.center) < 760);
    const corners = new Map<string, number>();
    for (const own of runs) {
      const crossed = runs.filter((r) => r.axis !== own.axis && r.center > own.min - 2 && r.center < own.max + 2 && own.center > r.min - 2 && own.center < r.max + 2 && Math.abs(r.center) < 760)
        .sort((a, b) => a.center - b.center);
      for (const side of [-1, 1]) {
        let before = -1;
        for (const other of crossed) {
          const pair = [-1, 1].map((end) => {
            const a = own.center + side * (own.half + 2.35), b = other.center + end * (other.half + 2.35);
            const [x, z] = own.axis === 'x' ? [b, a] : [a, b], key = `${x.toFixed(0)},${z.toFixed(0)}`;
            let id = corners.get(key);
            if (id === undefined) corners.set(key, (id = addNode(x, z, 'intersection', 6)));
            return id;
          });
          this.linkLater(nodes, before, pair[0], false);
          this.linkLater(nodes, pair[0], pair[1], true);
          before = pair[1] >= 0 ? pair[1] : pair[0];
        }
      }
    }

    // C. Enterable portal & storefront attraction nodes
    for (let i = 0; i < meta.portals.length && nodes.length < MAX_NODES - 30; i++) {
      const p = meta.portals[i];
      if (Math.abs(p.position.x) > 900 || Math.abs(p.position.z) > 900) continue;
      const pid = addNode(p.position.x, p.position.z, 'portal');
      if (pid >= 0) {
        this.connectToNearest(nodes, pid, 2, 130);
      }
    }

    // D. Park plaza gathering hubs
    for (let i = 0; i < meta.parks.length && nodes.length < MAX_NODES; i++) {
      const pk = meta.parks[i];
      const cId = addNode(pk.x, pk.z, 'park');
      const eId = addNode(pk.x + pk.w * 0.34, pk.z, 'park');
      const wId = addNode(pk.x - pk.w * 0.34, pk.z, 'park');
      connect(cId, eId, 0.92);
      connect(cId, wId, 0.92);
      if (cId >= 0) this.connectToNearest(nodes, cId, 3, 180);
      if (eId >= 0) this.connectToNearest(nodes, eId, 2, 150);
      if (wId >= 0) this.connectToNearest(nodes, wId, 2, 150);
    }

    // E. Ensure every node connects to nearby sidewalk neighbors so the graph has strong connectivity
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].neighbors.length < 2) {
        this.connectToNearest(nodes, i, 2, 185);
      }
    }

    this.navNodes = nodes;
  }

  /** Open pavement at, or within `reach` metres of, a spot. */
  private openSpotNear(x: number, z: number, reach: number): [number, number] | null {
    for (let ring = 0; ring <= reach; ring += 0.8) {
      for (let k = 0; k < (ring ? 10 : 1); k++) {
        const ax = x + Math.cos(k * 0.628) * ring, az = z + Math.sin(k * 0.628) * ring;
        if (!this.isBlocked(ax, az, 0.6) && !street.map?.road(ax, az)) return [ax, az];
      }
    }
    return null;
  }

  private link(a: NavNode, b: NavNode, cost: number, crossing: boolean): boolean {
    const way = street.map ? street.map.route(a.x, a.z, b.x, b.z, !crossing) : [b.x, b.z];
    if (!way) return false;
    if (!a.neighbors.some((e) => e.to === b.id)) a.neighbors.push({ to: b.id, cost, way, crossing });
    if (!b.neighbors.some((e) => e.to === a.id)) {
      const back: number[] = [];
      for (let i = way.length - 4; i >= 0; i -= 2) back.push(way[i], way[i + 1]);
      back.push(a.x, a.z);
      b.neighbors.push({ to: a.id, cost, way: back, crossing });
    }
    return true;
  }

  private linkLater(nodes: NavNode[], a: number, b: number, crossing: boolean): void {
    if (a < 0 || b < 0 || a === b || nodes[a].neighbors.some((e) => e.to === b)) return;
    const cost = Math.hypot(nodes[b].x - nodes[a].x, nodes[b].z - nodes[a].z) * (crossing ? 1.15 : 1);
    if (cost > 260) return;
    nodes[a].neighbors.push({ to: b, cost, way: null, crossing });
    nodes[b].neighbors.push({ to: a, cost, way: null, crossing });
  }

  /** The way along an edge. An edge that turns out to be closed off is taken out of the graph. */
  private wayOf(from: number, edge: Edge): number[] | null {
    if (edge.way) return edge.way;
    const a = this.navNodes[from], b = this.navNodes[edge.to];
    edge.way = street.map ? street.map.route(a.x, a.z, b.x, b.z, !edge.crossing) : [b.x, b.z];
    if (!edge.way) {
      a.neighbors.splice(a.neighbors.indexOf(edge), 1);
      const back = b.neighbors.findIndex((e) => e.to === from);
      if (back >= 0) b.neighbors.splice(back, 1);
    }
    return edge.way;
  }

  /** Whether the segment touches the carriageway of a street, widened by `half` either side of its centre line. */
  private crossesRoad(ax: number, az: number, bx: number, bz: number, half: number): boolean {
    const roads = this.metadata?.roads;
    if (!roads) return false;
    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if ((r.y ?? 0) > 1.2) continue;
      const alongX = r.axis === 'x';
      const a = (alongX ? az : ax) - r.center, b = (alongX ? bz : bx) - r.center;
      if (Math.min(a, b) > half || Math.max(a, b) < -half) continue;
      const mid = alongX ? (ax + bx) / 2 : (az + bz) / 2;
      if (mid > r.min && mid < r.max) return true;
    }
    return false;
  }

  private connectToNearest(nodes: NavNode[], nodeId: number, maxLinks: number, maxDist: number): void {
    const src = nodes[nodeId];
    const maxDistSq = maxDist * maxDist;
    const candidates: Array<{ id: number; dSq: number }> = [];
    for (let i = 0; i < nodes.length; i++) {
      if (i === nodeId) continue;
      const dx = nodes[i].x - src.x;
      const dz = nodes[i].z - src.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < maxDistSq && dSq > 16) {
        candidates.push({ id: i, dSq });
      }
    }
    candidates.sort((a, b) => a.dSq - b.dSq);
    let linked = 0;
    for (let k = 0; k < candidates.length && linked < maxLinks; k++) {
      const to = candidates[k].id;
      const dst = nodes[to];
      // Roads are crossed at the junction crossings only.
      if (this.crossesRoad(src.x, src.z, dst.x, dst.z, 0)) continue;
      if (this.link(src, dst, Math.sqrt(candidates[k].dSq), false)) linked++;
    }
  }

  private findNearestNodeId(x: number, z: number): number {
    let best = -1;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.navNodes.length; i++) {
      const n = this.navNodes[i];
      const dx = n.x - x;
      const dz = n.z - z;
      const dSq = dx * dx + dz * dz;
      // The nearest one that can be walked to: not the one across the road or behind the wall.
      if (dSq < bestDistSq && n.neighbors.length && (dSq > 14400 || !street.map || street.map.clear(x, z, n.x, n.z, true))) {
        bestDistSq = dSq;
        best = i;
      }
    }
    return best;
  }

  /**
   * Density-weighted destination selection:
   * - Business commuters strongly favor high-density CBD towers & commercial storefront portals.
   * - Leisure strollers favor park plazas, moderate-density commercial cafés, and open promenades.
   */
  private pickDensityWeightedGoalNode(agent: CrowdAgentView, currentId: number): number {
    const count = this.navNodes.length;
    if (count <= 1) return currentId;

    let bestId = (currentId + 1) % count;
    let bestScore = -1;
    const samples = Math.min(60, count);
    const cur = currentId >= 0 ? this.navNodes[currentId] : null;

    for (let s = 0; s < samples; s++) {
      const cid = Math.floor(this.rand() * count);
      if (cid === currentId) continue;
      const cand = this.navNodes[cid];
      const dist = cur ? Math.hypot(cand.x - cur.x, cand.z - cur.z) : 120;
      if (dist < 35 || dist > 260) continue;

      let weight = 0.25 + this.rand() * 0.45;
      if (agent.archetype === 'business') {
        weight += cand.density * 1.35 + cand.commercialRatio * 0.95;
        if (cand.kind === 'portal') weight += 0.55;
      } else {
        weight += (1 - Math.abs(cand.density - 0.35)) * 0.9 + cand.commercialRatio * 0.65;
        if (cand.kind === 'park') weight += 1.25;
        if (cand.kind === 'portal') weight += 0.45;
      }
      if (weight > bestScore) {
        bestScore = weight;
        bestId = cid;
      }
    }
    return bestId;
  }

  /**
   * Fast bounded zero-GC A* pathfinder over the sidewalk navigation graph.
   * Applies building-density congestion weighting so leisure walkers naturally spread across side streets
   * while commuters cut through high-density corridors.
   */
  private computeAStarPath(
    startId: number,
    goalId: number,
    archetype: 'business' | 'leisure',
    outPath: number[]
  ): boolean {
    outPath.length = 0;
    const n = this.navNodes.length;
    if (startId < 0 || goalId < 0 || startId >= n || goalId >= n || startId === goalId) {
      return false;
    }

    this.aStarG.fill(1e9);
    this.aStarF.fill(1e9);
    this.aStarCameFrom.fill(-1);
    this.aStarClosed.fill(0);

    const goal = this.navNodes[goalId];
    const start = this.navNodes[startId];
    this.aStarG[startId] = 0;
    this.aStarF[startId] = Math.hypot(goal.x - start.x, goal.z - start.z);

    let openLen = 1;
    this.aStarOpen[0] = startId;
    let expansions = 0;
    const maxExpansions = 220;

    while (openLen > 0 && expansions < maxExpansions) {
      expansions++;
      // Extract lowest-f node from small open list
      let bestIdx = 0;
      let bestF = this.aStarF[this.aStarOpen[0]];
      for (let i = 1; i < openLen; i++) {
        const f = this.aStarF[this.aStarOpen[i]];
        if (f < bestF) {
          bestF = f;
          bestIdx = i;
        }
      }
      const current = this.aStarOpen[bestIdx];
      openLen--;
      this.aStarOpen[bestIdx] = this.aStarOpen[openLen];

      if (current === goalId) {
        // Reconstruct path (max 14 waypoints)
        let trace = goalId;
        let guard = 0;
        while (trace !== -1 && guard < 16) {
          outPath.push(trace);
          if (trace === startId) break;
          trace = this.aStarCameFrom[trace];
          guard++;
        }
        outPath.reverse();
        return outPath.length >= 2;
      }

      if (this.aStarClosed[current]) continue;
      this.aStarClosed[current] = 1;

      const curNode = this.navNodes[current];
      const curG = this.aStarG[current];
      const neighbors = curNode.neighbors;

      for (let e = 0; e < neighbors.length; e++) {
        const edge = neighbors[e];
        const nbId = edge.to;
        if (this.aStarClosed[nbId]) continue;
        const nb = this.navNodes[nbId];
        // Leisure pedestrians softly avoid ultra-congested CBD alleys when quieter avenues exist
        const densityPenalty = archetype === 'leisure' ? 1.0 + nb.density * 0.42 : 1.0 + nb.density * 0.08;
        const tentativeG = curG + edge.cost * densityPenalty;
        if (tentativeG < this.aStarG[nbId]) {
          this.aStarCameFrom[nbId] = current;
          this.aStarG[nbId] = tentativeG;
          this.aStarF[nbId] = tentativeG + Math.hypot(goal.x - nb.x, goal.z - nb.z);
          let inOpen = false;
          for (let oi = 0; oi < openLen; oi++) {
            if (this.aStarOpen[oi] === nbId) {
              inOpen = true;
              break;
            }
          }
          if (!inOpen && openLen < this.aStarOpen.length) {
            this.aStarOpen[openLen++] = nbId;
          }
        }
      }
    }

    return false;
  }

  /** Takes a free spot that suits this person at this hour, starting anywhere in the list. */
  private findSpot(agent: CrowdAgentView, x: number, z: number, near: number, far: number, inSight: boolean): StreetSpot | null {
    const { map, hour } = street;
    if (!map?.spots.length || agent.jogging) return null;
    const { spots } = map, start = Math.floor(this.rand() * spots.length), works = agent.archetype === 'business';
    for (let k = 0; k < spots.length; k++) {
      const spot = spots[(start + k) % spots.length];
      if (spot.taken) continue;
      const d = Math.hypot(spot.nearX - x, spot.nearZ - z);
      if (d < near || d > far) continue;
      // People join company sooner than they start it.
      const beside = spots[(start + k + 1) % spots.length], before = spots[(start + k + spots.length - 1) % spots.length];
      const company = (beside.taken && beside.kind === spot.kind) || (before.taken && before.kind === spot.kind);
      if (this.rand() > spotDraw(spot.kind, hour, works) * (spot.kind === 'chat' ? (company ? 3 : 0.5) : 1)) continue;
      if ((inSight && !map.clear(x, z, spot.nearX, spot.nearZ, true)) || carAt(spot.nearX, spot.nearZ, 0.6)) continue;
      return spot;
    }
    return null;
  }

  private takeSpot(agent: CrowdAgentView, st: AgentPathState, spot: StreetSpot, already: boolean): void {
    spot.taken = true;
    st.spot = spot;
    st.spotPhase = already ? 'there' : 'going';
    st.spotTimer = already ? 6 + this.rand() * 50 : 18;
    st.vx = st.vz = 0;
    agent.settled = already ? 1 : 0;
    if (!already) return;
    agent.doing = spot.kind;
    agent.seat = spot.seat;
    agent.x = spot.x;
    agent.z = spot.z;
    agent.yaw = spot.yaw;
    agent.crowdMoving = false;
  }

  /** Lets go of the spot, at once when something frightens them. */
  private leaveSpot(agentIdx: number, agent: CrowdAgentView, st: AgentPathState): void {
    if (!st.spot) return;
    st.spot.taken = false;
    if (agent.settled) { agent.x = st.spot.nearX; agent.z = st.spot.nearZ; }
    st.spot = null;
    agent.doing = undefined;
    agent.settled = 0;
    st.currentNodeId = this.findNearestNodeId(agent.x, agent.z);
    this.assignNextPath(agentIdx, agent, st);
  }

  private atSpot(agentIdx: number, agent: CrowdAgentView, st: AgentPathState, dt: number): void {
    const spot = st.spot!;
    st.spotTimer -= dt;
    agent.crowdSpeaking = false;
    agent.crowdWaiting = false;
    if (st.spotPhase === 'going') {
      const dx = spot.nearX - agent.x, dz = spot.nearZ - agent.z, d = Math.hypot(dx, dz);
      if (d < 0.25) {
        st.spotPhase = 'there';
        st.spotTimer = (spot.kind === 'window' ? 7 : spot.kind === 'bus' ? 16 : 26) * (0.7 + this.rand() * 1.6);
        agent.doing = spot.kind;
        agent.seat = spot.seat;
        return;
      }
      if (st.spotTimer <= 0) { this.leaveSpot(agentIdx, agent, st); return; }
      const step = Math.min(d, agent.speed * dt);
      slideTo(agent, agent.x + (dx / d) * step, agent.z + (dz / d) * step);
      agent.yaw = lerpAngle(agent.yaw, Math.atan2(dx, dz), Math.min(1, dt * 7));
      agent.crowdMoving = true;
      return;
    }
    // Once a second: has somebody parked here?
    if (!spot.seat && Math.floor(st.spotTimer) !== Math.floor(st.spotTimer + dt) && carAt(agent.x, agent.z, 0.2)) { this.leaveSpot(agentIdx, agent, st); return; }
    if (st.spotPhase === 'there' && st.spotTimer <= 0) st.spotPhase = 'leaving';
    const settled = Math.min(1, Math.max(0, (agent.settled ?? 0) + (st.spotPhase === 'there' ? dt : -dt) / (spot.seat ? 1.5 : 0.7)));
    agent.settled = settled;
    // First they turn round, then they step back and sit.
    const back = Math.min(1, Math.max(0, settled * 1.6 - 0.6)), ease = back * back * (3 - 2 * back);
    agent.x = spot.nearX + (spot.x - spot.nearX) * ease;
    agent.z = spot.nearZ + (spot.z - spot.nearZ) * ease;
    agent.yaw = lerpAngle(agent.yaw, spot.yaw, Math.min(1, dt * 5));
    agent.crowdMoving = false;
    if (spot.kind === 'sweep' && settled === 1) {
      const along = Math.sin(st.spotTimer * 0.22) * 1.6;
      agent.x += Math.sin(spot.yaw) * along;
      agent.z += Math.cos(spot.yaw) * along;
    }
    if (st.spotPhase === 'leaving' && settled === 0) this.leaveSpot(agentIdx, agent, st);
  }

  private rejoinNearby(agentIdx: number, agent: CrowdAgentView, st: AgentPathState, player: THREE.Vector3): void {
    // On arrival people are already there; afterwards they walk in from behind a corner or from well down the street.
    const closest = this.walkersSettled ? 40 : 5;
    const seen = (x: number, z: number) => this.walkersSettled && Math.hypot(x - player.x, z - player.z) < 85 && (!street.map || street.map.clear(player.x, player.z, x, z));
    if (Math.abs(player.x - this.nearX) > 25 || Math.abs(player.z - this.nearZ) > 25 || !this.nearNodes.length) {
      this.nearX = player.x;
      this.nearZ = player.z;
      this.nearNodes.length = 0;
      for (const node of this.navNodes) if (Math.hypot(node.x - player.x, node.z - player.z) < REACH + 30) this.nearNodes.push(node.id);
    }
    if (!this.nearNodes.length) return;
    if (this.rand() < 0.4) {
      const spot = this.findSpot(agent, player.x, player.z, closest, REACH, false);
      if (spot && !seen(spot.nearX, spot.nearZ)) {
        this.takeSpot(agent, st, spot, true);
        if (++this.rejoined > this.agents.length) this.walkersSettled = true;
        return;
      }
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const node = this.navNodes[this.nearNodes[Math.floor(this.rand() * this.nearNodes.length)]];
      if (!node.neighbors.length) continue;
      const edge = node.neighbors[Math.floor(this.rand() * node.neighbors.length)];
      if (edge.crossing) continue;
      const way = this.wayOf(node.id, edge);
      if (!way) continue;
      const t = this.rand() * 0.9;
      const x = node.x + (way[0] - node.x) * t + (this.rand() - 0.5) * 1.6;
      const z = node.z + (way[1] - node.z) * t + (this.rand() - 0.5) * 1.6;
      const distance = Math.hypot(x - player.x, z - player.z);
      if (distance < closest || distance > REACH || this.isBlocked(x, z, 0.6) || street.map?.road(x, z) || seen(x, z)) continue;
      agent.x = x;
      agent.z = z;
      st.vx = st.vz = 0;
      st.currentNodeId = node.id;
      this.assignNextPath(agentIdx, agent, st);
      this.rejoined++;
      if (this.rejoined > this.agents.length) this.walkersSettled = true;
      return;
    }
  }

  private readonly nearNodes: number[] = [];
  private nearX = 0;
  private nearZ = 0;
  private rejoined = 0;
  private walkersSettled = false;

  private assignNextPath(agentIdx: number, agent: CrowdAgentView, st: AgentPathState): void {
    const startId = st.currentNodeId >= 0 ? st.currentNodeId : this.findNearestNodeId(agent.x, agent.z);
    if (startId < 0) {
      st.enabled = false;
      return;
    }
    const goalId = this.pickDensityWeightedGoalNode(agent, startId);
    const ok = this.computeAStarPath(startId, goalId, agent.archetype, st.path);
    if (ok && st.path.length >= 2) {
      st.currentNodeId = startId;
      st.goalNodeId = goalId;
      st.pathCursor = 1;
      this.takeWay(agentIdx, agent, st, startId, st.path[1]);
      st.stuckAccum = 0;
      st.lastProgressX = agent.x;
      st.lastProgressZ = agent.z;
    } else {
      // Fallback: pick any direct neighbor of startId
      const nbs = this.navNodes[startId].neighbors;
      if (nbs.length > 0) {
        const nextId = nbs[Math.floor(this.rand() * nbs.length)].to;
        st.path.length = 0;
        st.path.push(startId, nextId);
        st.pathCursor = 1;
        st.currentNodeId = startId;
        st.goalNodeId = nextId;
        this.takeWay(agentIdx, agent, st, startId, nextId);
      }
    }
  }

  private takeWay(agentIdx: number, agent: CrowdAgentView, st: AgentPathState, from: number, to: number): void {
    const node = this.navNodes[from];
    let edge: Edge | undefined;
    for (const e of node.neighbors) if (e.to === to) edge = e;
    const way = edge && this.wayOf(from, edge);
    if (!edge || !way) {
      // Closed after all: here is as far as this one gets, and the next step picks another goal.
      st.path.length = 0;
      st.pathCursor = 0;
      st.goalNodeId = st.currentNodeId = from;
      st.way = [agent.x, agent.z];
      st.wayAt = 0;
      st.crossing = false;
      st.targetX = agent.x;
      st.targetZ = agent.z;
      return;
    }
    st.way = way;
    st.wayAt = 0;
    st.crossing = edge.crossing;
    st.waited = 0;
    // Someone who is not at the start of the way goes there first.
    if (Math.hypot(agent.x - node.x, agent.z - node.z) > 4) {
      st.wayAt = -2;
      st.targetX = node.x;
      st.targetZ = node.z;
    } else this.aimAlong(agentIdx, st);
  }

  /** Everyone keeps to a line of their own, where there is room for it. */
  private aimAlong(agentIdx: number, st: AgentPathState): void {
    const x = st.way[st.wayAt], z = st.way[st.wayAt + 1], jitter = ((agentIdx % 5) - 2) * 0.42;
    const room = !this.isBlocked(x + jitter, z - jitter, 0.45) && (st.crossing || !street.map?.road(x + jitter, z - jitter));
    st.targetX = room ? x + jitter : x;
    st.targetZ = room ? z - jitter : z;
  }

  private barred(x: number, z: number, st: AgentPathState, onRoad: boolean): boolean {
    const { map } = street;
    if (!map) return this.isBlocked(x, z, 0.95);
    if (map.solid(x + 0.25, z + 0.25) || map.solid(x - 0.25, z - 0.25) || map.solid(x + 0.25, z - 0.25) || map.solid(x - 0.25, z + 0.25)) return true;
    return !onRoad && !st.crossing && map.road(x, z);
  }

  private setAgentMood(agentIdx: number, nextMood: CrowdAgentView['mood']): void {
    const ag = this.agents[agentIdx];
    if (!ag || ag.mood === nextMood) return;
    if (this.moodCountsRef) {
      this.moodCountsRef[ag.mood] = Math.max(0, this.moodCountsRef[ag.mood] - 1);
      this.moodCountsRef[nextMood] = (this.moodCountsRef[nextMood] ?? 0) + 1;
    }
    ag.mood = nextMood;
    this.onMoodChanged?.(agentIdx, nextMood);
  }

  private removeAgentFromGroup(agentIdx: number, st: AgentPathState): void {
    if (st.groupId < 0) return;
    const grp = this.groups[st.groupId];
    if (grp) {
      const mIdx = grp.members.indexOf(agentIdx);
      if (mIdx >= 0) grp.members.splice(mIdx, 1);
      if (grp.members.length <= 1) {
        this.disbandGroup(grp);
      } else {
        this.rebalanceGroupSlots(grp);
      }
    }
    st.groupId = -1;
  }

  private rebalanceGroupSlots(grp: EmergentSocialGroup): void {
    const count = grp.members.length;
    if (count === 0) return;
    const baseAngle = (grp.id * 1.17) % (Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const mId = grp.members[i];
      const mst = this.agentStates[mId];
      if (mst) {
        mst.groupSlotAngle = baseAngle + (i / count) * Math.PI * 2;
      }
    }
  }

  private disbandGroup(grp: EmergentSocialGroup): void {
    if (!grp.active) return;
    this.totalGroupDispersals++;
    const copy = grp.members.slice();
    grp.members.length = 0;
    grp.active = false;
    grp.phase = 'forming';

    for (let i = 0; i < copy.length; i++) {
      const mId = copy[i];
      const ag = this.agents[mId];
      const mst = this.agentStates[mId];
      if (!ag || !mst) continue;
      mst.groupId = -1;
      mst.socialState = 'breaking-group';
      mst.pauseTimer = 0.65 + this.rand() * 0.55;
      mst.socialCooldown = 11.0 + this.rand() * 14.0;
      ag.crowdState = 'breaking-group';
      ag.crowdGroupId = -1;
      ag.crowdSpeaking = false;
      this.setAgentMood(mId, ag.baseMood === 'chatting' ? 'calm' : ag.baseMood);
      // Turn outward and pick a fresh sidewalk destination
      mst.currentNodeId = this.findNearestNodeId(ag.x, ag.z);
      this.assignNextPath(mId, ag, mst);
    }
  }

  private tryFormSocialGroup(aIdx: number, bIdx: number): boolean {
    const agA = this.agents[aIdx];
    const agB = this.agents[bIdx];
    const stA = this.agentStates[aIdx];
    const stB = this.agentStates[bIdx];
    if (!agA || !agB || !stA || !stB) return false;
    if (stA.groupId >= 0 || stB.groupId >= 0) return false;
    if (stA.socialCooldown > 0 || stB.socialCooldown > 0) return false;
    if (agA.mood === 'angry' || agB.mood === 'angry') return false;

    const cx = (agA.x + agB.x) * 0.5;
    const cz = (agA.z + agB.z) * 0.5;
    // Nobody stops for a chat in the carriageway.
    if (stA.crossing || stB.crossing || this.isBlocked(cx, cz, 1.45) || this.crossesRoad(agA.x, agA.z, agB.x, agB.z, 7.6)) return false;

    const density = this.densityMap
      ? this.densityMap.sample(cx, cz, this._tmpSample)
      : this.lastLocalSample;

    // Building-density-driven social propensity:
    // Park plazas & mixed-commercial districts encourage longer, larger emergent circles;
    // Ultra-dense CBD cores have shorter, tighter sidewalk catch-ups!
    const baseProb =
      density.districtType === 'park-plaza'
        ? 0.42
        : density.districtType === 'mixed-commercial'
          ? 0.34
          : density.districtType === 'cbd-core'
            ? 0.18
            : 0.24;
    const archetypeBoost = agA.archetype === 'leisure' || agB.archetype === 'leisure' ? 1.25 : 0.85;
    if (this.rand() > baseProb * archetypeBoost) {
      stA.socialCooldown = 3.5;
      stB.socialCooldown = 3.5;
      return false;
    }

    // Find an inactive group slot (prevent overlapping another group within 7m)
    let freeGrp: EmergentSocialGroup | null = null;
    for (let g = 0; g < this.groups.length; g++) {
      const grp = this.groups[g];
      if (grp.active) {
        const gdx = grp.cx - cx;
        const gdz = grp.cz - cz;
        if (gdx * gdx + gdz * gdz < 49) return false;
      } else if (!freeGrp) {
        freeGrp = grp;
      }
    }
    if (!freeGrp) return false;

    const isPark = density.districtType === 'park-plaza';
    const isCbd = density.districtType === 'cbd-core';
    freeGrp.active = true;
    freeGrp.phase = 'forming';
    freeGrp.cx = cx;
    freeGrp.cz = cz;
    freeGrp.radius = isPark ? 1.22 : isCbd ? 0.88 : 1.02;
    freeGrp.maxMembers = isPark ? 5 : isCbd ? 3 : 4;
    freeGrp.members.length = 0;
    freeGrp.members.push(aIdx, bIdx);
    freeGrp.timer = isPark ? 13 + this.rand() * 11 : isCbd ? 5.5 + this.rand() * 5.0 : 8.5 + this.rand() * 8.5;
    freeGrp.phaseTimer = 1.6;
    freeGrp.speakerSlot = 0;
    freeGrp.speakerSwitchTimer = 2.4 + this.rand() * 2.2;
    freeGrp.districtType = density.districtType;
    freeGrp.density = density.density;
    freeGrp.energy = 0.6 + this.rand() * 0.4;

    stA.groupId = freeGrp.id;
    stB.groupId = freeGrp.id;
    stA.socialState = 'joining-group';
    stB.socialState = 'joining-group';
    agA.crowdGroupId = freeGrp.id;
    agB.crowdGroupId = freeGrp.id;
    agA.crowdState = 'joining-group';
    agB.crowdState = 'joining-group';

    this.rebalanceGroupSlots(freeGrp);
    this.setAgentMood(aIdx, 'chatting');
    this.setAgentMood(bIdx, 'chatting');
    this.totalGroupFormations++;
    return true;
  }

  private tryJoinNearbyGroup(agentIdx: number, ag: CrowdAgentView, st: AgentPathState): boolean {
    if (st.groupId >= 0 || st.socialCooldown > 0 || ag.mood === 'angry') return false;
    for (let g = 0; g < this.groups.length; g++) {
      const grp = this.groups[g];
      if (!grp.active || grp.phase === 'breaking') continue;
      if (grp.members.length >= grp.maxMembers || grp.timer < 4.0) continue;
      const dx = grp.cx - ag.x;
      const dz = grp.cz - ag.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < 27.0 && dSq > 1.2) {
        const joinProb = grp.districtType === 'park-plaza' ? 0.48 : grp.districtType === 'cbd-core' ? 0.2 : 0.34;
        if (this.rand() < joinProb) {
          grp.members.push(agentIdx);
          st.groupId = grp.id;
          st.socialState = 'joining-group';
          ag.crowdGroupId = grp.id;
          ag.crowdState = 'joining-group';
          grp.timer = Math.min(24, grp.timer + 2.5);
          this.rebalanceGroupSlots(grp);
          this.setAgentMood(agentIdx, 'chatting');
          return true;
        }
        st.socialCooldown = 4.0;
        return false;
      }
    }
    return false;
  }

  /**
   * External collective crowd stimulus (e.g. player low-altitude flyby or hover from WorldEvents):
   * - 'duck': scatters nearby social groups into brief nervous dispersal
   * - 'cheer' | 'wave': nearby walkers & groups pause and look skyward cheering together!
   */
  public applyExternalStimulus(
    localPos: THREE.Vector3,
    reaction: 'cheer' | 'duck' | 'wave',
    radius = 42
  ): void {
    const rSq = radius * radius;
    // Scatter active groups on aggressive low flyby
    if (reaction === 'duck') {
      for (let g = 0; g < this.groups.length; g++) {
        const grp = this.groups[g];
        if (!grp.active) continue;
        const dx = grp.cx - localPos.x;
        const dz = grp.cz - localPos.z;
        if (dx * dx + dz * dz < rSq) {
          this.disbandGroup(grp);
        }
      }
    }

    for (let i = 0; i < this.agents.length; i++) {
      const ag = this.agents[i];
      const st = this.agentStates[i];
      if (!st || !st.enabled || ag.mode !== 'walk') continue;
      const dx = ag.x - localPos.x;
      const dz = ag.z - localPos.z;
      if (dx * dx + dz * dz > rSq) continue;

      if (reaction === 'duck') {
        st.socialState = 'reacting-scatter';
        st.reactTimer = 2.8 + this.rand() * 1.4;
        ag.crowdState = 'reacting-scatter';
        this.setAgentMood(i, 'nervous');
      } else {
        st.socialState = 'reacting-cheer';
        st.reactTimer = 3.2 + this.rand() * 1.8;
        ag.crowdState = 'reacting-cheer';
        ag.crowdLookX = localPos.x;
        ag.crowdLookZ = localPos.z;
        this.setAgentMood(i, 'chatting');
      }
    }
  }

  public sampleBuildingDensityAt(
    localX: number,
    localZ: number,
    fallbackBiome: InfiniteBiomeKind = 'suburbs'
  ): BuildingDensitySample {
    if (this.densityMap) {
      return this.densityMap.sample(localX, localZ, this._tmpSample);
    }
    return sampleProceduralBiomeDensity(fallbackBiome, this._tmpSample);
  }

  public update(
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    conversingNpcId?: number | null,
    fallbackBiome: InfiniteBiomeKind = 'suburbs'
  ): void {
    const safeDt = Math.min(dt, 0.05);

    if (playerLocalPos) {
      const sample = this.sampleBuildingDensityAt(playerLocalPos.x, playerLocalPos.z, fallbackBiome);
      this.lastLocalSample.density = sample.density;
      this.lastLocalSample.avgHeight = sample.avgHeight;
      this.lastLocalSample.commercialRatio = sample.commercialRatio;
      this.lastLocalSample.districtType = sample.districtType;
    }

    if (!this.densityMap || this.agents.length === 0) return;

    const pedN = this.agents.length;
    const playerNearGround = Boolean(playerLocalPos && playerLocalPos.y < 14);

    // 1. Update active emergent social groups (phase transitions, rotating speaker, partial peel-offs & breakups)
    for (let g = 0; g < this.groups.length; g++) {
      const grp = this.groups[g];
      if (!grp.active) continue;

      // Remove members who switched mode (e.g. boarding car, angry-bump, or conversing with player)
      for (let m = grp.members.length - 1; m >= 0; m--) {
        const mId = grp.members[m];
        const ag = this.agents[mId];
        if (!ag || ag.mode !== 'walk' || mId === conversingNpcId) {
          grp.members.splice(m, 1);
          const mst = this.agentStates[mId];
          if (mst) {
            mst.groupId = -1;
            mst.socialState = 'roaming';
          }
          if (ag) {
            ag.crowdGroupId = -1;
            ag.crowdState = 'roaming';
            ag.crowdSpeaking = false;
          }
        }
      }

      if (grp.members.length <= 1) {
        this.disbandGroup(grp);
        continue;
      }

      // If the player walks right through the center of a group, break it smoothly
      if (playerNearGround && playerLocalPos) {
        const pdx = playerLocalPos.x - grp.cx;
        const pdz = playerLocalPos.z - grp.cz;
        if (pdx * pdx + pdz * pdz < 1.55 * 1.55) {
          this.disbandGroup(grp);
          continue;
        }
      }

      grp.timer -= safeDt;
      if (grp.phase === 'forming') {
        grp.phaseTimer -= safeDt;
        if (grp.phaseTimer <= 0) {
          grp.phase = 'active';
        }
      }

      // Rotate active speaker inside the circle so members naturally look toward whoever is talking
      grp.speakerSwitchTimer -= safeDt;
      if (grp.speakerSwitchTimer <= 0) {
        grp.speakerSlot = (grp.speakerSlot + 1) % grp.members.length;
        grp.speakerSwitchTimer = 2.2 + this.rand() * 2.6;
      }

      // Emergent partial peel-off: in groups of 3+, one member occasionally leaves early before full breakup
      if (grp.phase === 'active' && grp.members.length >= 3 && grp.timer < 4.5 && this.rand() < safeDt * 0.25) {
        const leavingId = grp.members.pop()!;
        const lag = this.agents[leavingId];
        const lst = this.agentStates[leavingId];
        if (lag && lst) {
          lst.groupId = -1;
          lst.socialState = 'breaking-group';
          lst.pauseTimer = 0.5;
          lst.socialCooldown = 14 + this.rand() * 10;
          lag.crowdGroupId = -1;
          lag.crowdState = 'breaking-group';
          lag.crowdSpeaking = false;
          this.setAgentMood(leavingId, lag.baseMood === 'chatting' ? 'calm' : lag.baseMood);
          lst.currentNodeId = this.findNearestNodeId(lag.x, lag.z);
          this.assignNextPath(leavingId, lag, lst);
        }
        this.rebalanceGroupSlots(grp);
      }

      if (grp.timer <= 0) {
        this.disbandGroup(grp);
      }
    }

    // 2. Build fast spatial hash grid for O(1) neighbor social-force & emergent group queries
    // Reuse occupied-cell arrays across frames. Clearing the map here used
    // to throw away every bucket and allocate them again during busy city scenes.
    for (let i = 0; i < this.spatialGridBuckets.length; i++) {
      this.spatialGridBuckets[i].length = 0;
    }
    this.spatialGridBuckets.length = 0;
    const CELL = 4.5;
    const hashCell = (cx: number, cz: number) => ((cx + 2048) << 12) ^ (cz + 2048);
    for (let i = 0; i < pedN; i++) {
      const ag = this.agents[i];
      if (ag.mode === 'in-car') continue;
      const k = hashCell(Math.floor(ag.x / CELL), Math.floor(ag.z / CELL));
      let bucket = this.spatialGrid.get(k);
      if (!bucket) {
        bucket = [];
        this.spatialGrid.set(k, bucket);
      }
      if (bucket.length === 0) this.spatialGridBuckets.push(bucket);
      bucket.push(i);
    }

    // 3. Step each enabled walking pedestrian through pathfinding, building-density pacing & social states
    for (let i = 0; i < pedN; i++) {
      const ag = this.agents[i];
      const st = this.agentStates[i];
      if (!st || !st.enabled) continue;

      if (ag.mode !== 'walk' || i === conversingNpcId) {
        if (st.groupId >= 0) this.removeAgentFromGroup(i, st);
        if (ag.mode !== 'walk') this.leaveSpot(i, ag, st);
        ag.crowdMoving = ag.mode === 'walking-to-car';
        ag.crowdSpeaking = false;
        continue;
      }

      if (this.followers.has(i) && playerLocalPos && !ag.hijacked) { this.trail(i, ag, st, playerLocalPos, safeDt); continue; }

      // The pavements around the player stay busy: walkers who are far away rejoin one nearby.
      if (playerLocalPos && st.groupId < 0 && (ag.panicTimer ?? 0) <= 0 && Math.hypot(ag.x - playerLocalPos.x, ag.z - playerLocalPos.z) > STRAY) {
        // From high up or out at sea there is none to be found, and looking is dear.
        if ((st.rejoinWait = (st.rejoinWait ?? 0) - safeDt) <= 0) {
          st.rejoinWait = 0.3 + (i % 11) * 0.05;
          this.leaveSpot(i, ag, st);
          this.rejoinNearby(i, ag, st, playerLocalPos);
        }
      }

      if (st.spot) {
        if ((ag.panicTimer ?? 0) > 0 || ag.away || ag.hijacked || st.socialState === 'reacting-scatter') this.leaveSpot(i, ag, st);
        else {
          this.atSpot(i, ag, st, safeDt);
          continue;
        }
      }

      if (st.socialCooldown > 0) st.socialCooldown -= safeDt;
      if (st.repathCooldown > 0) st.repathCooldown -= safeDt;

      // Sample local building density at pedestrian's live coordinates
      const localDens = this.densityMap.sample(ag.x, ag.z, this._tmpSample);
      // High building density -> brisk commuter pace (up to 1.24x); park plazas -> relaxed stroll (0.76x)
      const densityPace =
        localDens.districtType === 'cbd-core'
          ? 1.18 + localDens.density * 0.1
          : localDens.districtType === 'park-plaza'
            ? 0.76
            : 0.88 + localDens.density * 0.24;
      ag.crowdDensityPace = densityPace;
      if (ag.archetype === 'leisure') ag.jogging = i % (street.hour < 10 || (street.hour > 16 && street.hour < 21) ? 9 : 27) === 4;

      // A. External reaction states (scatter on low flyby OR cheer on hover)
      if (st.socialState === 'reacting-cheer') {
        st.reactTimer -= safeDt;
        ag.crowdMoving = false;
        ag.crowdSpeaking = true;
        if (ag.crowdLookX !== undefined && ag.crowdLookZ !== undefined) {
          const targetYaw = Math.atan2(ag.crowdLookX - ag.x, ag.crowdLookZ - ag.z);
          ag.yaw = lerpAngle(ag.yaw, targetYaw, Math.min(1, safeDt * 6));
        }
        if (st.reactTimer <= 0) {
          st.socialState = 'roaming';
          ag.crowdState = 'roaming';
          ag.crowdSpeaking = false;
          this.setAgentMood(i, ag.baseMood);
        }
        continue;
      }

      if (st.socialState === 'reacting-scatter') {
        st.reactTimer -= safeDt;
        if (st.reactTimer <= 0) {
          st.socialState = 'roaming';
          ag.crowdState = 'roaming';
          this.setAgentMood(i, ag.baseMood);
        }
      }

      // B. Emergent Social Group member movement & conversation circle alignment
      if (st.groupId >= 0) {
        const grp = this.groups[st.groupId];
        if (!grp || !grp.active) {
          st.groupId = -1;
          st.socialState = 'roaming';
          ag.crowdState = 'roaming';
          ag.crowdGroupId = -1;
        } else {
          const slotX = grp.cx + Math.cos(st.groupSlotAngle) * grp.radius;
          const slotZ = grp.cz + Math.sin(st.groupSlotAngle) * grp.radius;
          const dx = slotX - ag.x;
          const dz = slotZ - ag.z;
          const dist = Math.hypot(dx, dz);

          if (dist > 0.22) {
            const step = Math.min(dist, ag.speed * 0.95 * safeDt);
            slideTo(ag, ag.x + (dx / dist) * step, ag.z + (dz / dist) * step);
            ag.yaw = lerpAngle(ag.yaw, Math.atan2(dx, dz), Math.min(1, safeDt * 7.5));
            st.socialState = 'joining-group';
            ag.crowdState = 'joining-group';
            ag.crowdMoving = true;
            ag.crowdSpeaking = false;
          } else {
            st.socialState = 'in-group';
            ag.crowdState = 'in-group';
            ag.crowdMoving = false;
            const speakerIdx = grp.members[grp.speakerSlot % grp.members.length];
            const isSpeaker = speakerIdx === i;
            ag.crowdSpeaking = isSpeaker;
            const speaker = this.agents[speakerIdx];
            const lookX = !isSpeaker && speaker ? speaker.x : grp.cx;
            const lookZ = !isSpeaker && speaker ? speaker.z : grp.cz;
            ag.crowdLookX = lookX;
            ag.crowdLookZ = lookZ;
            const faceYaw = Math.atan2(lookX - ag.x, lookZ - ag.z);
            ag.yaw = lerpAngle(ag.yaw, faceYaw, Math.min(1, safeDt * 6.0));
          }
          continue;
        }
      }

      // C. Brief pause when breaking out of a group or window-shopping near high-commercial storefronts
      if (st.pauseTimer > 0) {
        st.pauseTimer -= safeDt;
        ag.crowdMoving = false;
        ag.crowdSpeaking = false;
        if (st.pauseTimer <= 0 && st.socialState === 'breaking-group') {
          st.socialState = 'roaming';
          ag.crowdState = 'roaming';
        }
        continue;
      }

      // D. Real-Time A* Waypoint Path Following
      let toTargetX = st.targetX - ag.x;
      let toTargetZ = st.targetZ - ag.z;
      let distToTarget = Math.hypot(toTargetX, toTargetZ);

      if (distToTarget < (st.way.length > 2 ? 1.1 : 2.4) && st.wayAt + 2 < st.way.length) {
        st.wayAt += 2;
        this.aimAlong(i, st);
        toTargetX = st.targetX - ag.x;
        toTargetZ = st.targetZ - ag.z;
        distToTarget = Math.hypot(toTargetX, toTargetZ);
      } else if (distToTarget < (st.crossing ? 1.4 : 2.4)) {
        if (st.pathCursor + 1 < st.path.length) {
          st.currentNodeId = st.path[st.pathCursor];
          st.pathCursor++;
          const spot = this.rand() < 0.65 ? this.findSpot(ag, ag.x, ag.z, 0, 36, true) : null;
          if (spot) {
            this.takeSpot(ag, st, spot, false);
            continue;
          }
          this.takeWay(i, ag, st, st.currentNodeId, st.path[st.pathCursor]);
          toTargetX = st.targetX - ag.x;
          toTargetZ = st.targetZ - ag.z;
          distToTarget = Math.hypot(toTargetX, toTargetZ);
        } else {
          // Reached goal node — brief natural pause at commercial portals or park plazas, then route onward!
          const curNode = st.currentNodeId >= 0 ? this.navNodes[st.currentNodeId] : null;
          if (curNode && (curNode.kind === 'portal' || curNode.kind === 'park') && this.rand() < 0.55) {
            st.pauseTimer = 1.6 + this.rand() * 2.8;
          }
          st.currentNodeId = st.goalNodeId;
          this.assignNextPath(i, ag, st);
          toTargetX = st.targetX - ag.x;
          toTargetZ = st.targetZ - ag.z;
          distToTarget = Math.hypot(toTargetX, toTargetZ);
        }
      }

      if (distToTarget < 0.01) continue;
      let desiredDirX = toTargetX / distToTarget;
      let desiredDirZ = toTargetZ / distToTarget;

      // E. Social-Force Steering: counter-flow lane separation + personal space + emergent group formation/joining
      let steerX = 0;
      let steerZ = 0;
      let joinedOrFormed = false;
      const cx = Math.floor(ag.x / CELL);
      const cz = Math.floor(ag.z / CELL);
      // Higher building density compresses comfortable spacing slightly (bustling NYC sidewalks vs spacious parks)
      const personalSpace = 1.48 - localDens.density * 0.28;

      for (let ox = -1; ox <= 1 && !joinedOrFormed; ox++) {
        for (let oz = -1; oz <= 1 && !joinedOrFormed; oz++) {
          const bucket = this.spatialGrid.get(hashCell(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b];
            if (j === i) continue;
            const other = this.agents[j];
            if (other.mode === 'in-car') continue;

            const dx = ag.x - other.x;
            const dz = ag.z - other.z;
            const dSq = dx * dx + dz * dz;

            // Emergent group formation check with nearby roaming peer
            if (
              j > i &&
              !ag.jogging && !other.jogging && !other.doing &&
              dSq < 12.25 &&
              dSq > 1.0 &&
              st.socialCooldown <= 0 &&
              other.mode === 'walk' &&
              st.socialState === 'roaming'
            ) {
              if (this.tryFormSocialGroup(i, j)) {
                joinedOrFormed = true;
                break;
              }
            }

            if (dSq < personalSpace * personalSpace && dSq > 0.001) {
              const d = Math.sqrt(dSq);
              const rep = (personalSpace - d) / personalSpace;
              const nx = dx / d;
              const nz = dz / d;
              steerX += nx * rep * 1.8;
              steerZ += nz * rep * 1.8;

              // Subtle right-hand counter-flow lane formation when approaching an oncoming walker
              const ost = this.agentStates[j];
              if (ost && st.vx * ost.vx + st.vz * ost.vz < -0.25) {
                steerX += -desiredDirZ * st.laneSideBias * 0.55;
                steerZ += desiredDirX * st.laneSideBias * 0.55;
              }
            }
          }
        }
      }

      if (joinedOrFormed) continue;

      // Opportunity to organically join an existing nearby open social group
      if (!ag.jogging && st.socialCooldown <= 0 && st.socialState === 'roaming' && ((i + Math.floor(elapsed * 2)) % 6 === 0)) {
        if (this.tryJoinNearbyGroup(i, ag, st)) continue;
      }

      // Player avoidance when player is walking/hovering low
      if (playerNearGround && playerLocalPos) {
        const pdx = ag.x - playerLocalPos.x;
        const pdz = ag.z - playerLocalPos.z;
        const pdSq = pdx * pdx + pdz * pdz;
        if (pdSq < 5.76 && pdSq > 0.01) {
          const pd = Math.sqrt(pdSq);
          const rep = (2.4 - pd) / 2.4;
          steerX += (pdx / pd) * rep * 2.2;
          steerZ += (pdz / pd) * rep * 2.2;
        }
      }

      const scatterBoost = st.socialState === 'reacting-scatter' ? 1.48 : 1.0;
      const moveSpeed = ag.speed * densityPace * scatterBoost * (ag.jogging ? 2 : 1);
      const combX = desiredDirX + steerX * 0.65;
      const combZ = desiredDirZ + steerZ * 0.65;
      const combLen = Math.hypot(combX, combZ) || 1;
      desiredDirX = combX / combLen;
      desiredDirZ = combZ / combLen;

      const targetVx = desiredDirX * moveSpeed;
      const targetVz = desiredDirZ * moveSpeed;
      const blend = Math.min(1, safeDt * 6.5);
      st.vx += (targetVx - st.vx) * blend;
      st.vz += (targetVz - st.vz) * blend;

      const { map } = street;
      const onRoad = !!map && map.road(ag.x, ag.z);
      let nextX = ag.x + st.vx * safeDt;
      let nextZ = ag.z + st.vz * safeDt;

      // Look before stepping off the kerb. Drivers stop for whoever is on the crossing, so nobody waits for ever.
      if (st.crossing && !onRoad && map && map.road(ag.x + desiredDirX * 1.1, ag.z + desiredDirZ * 1.1) && st.waited < 9 + (i % 7) && scatterBoost === 1) {
        if (trafficComing(ag.x, ag.z, toTargetX / distToTarget, toTargetZ / distToTarget)) {
          st.waited += safeDt;
          st.vx = st.vz = st.stuckAccum = 0;
          ag.crowdMoving = false;
          ag.crowdWaiting = true;
          ag.yaw = lerpAngle(ag.yaw, Math.atan2(toTargetX, toTargetZ), Math.min(1, safeDt * 5));
          continue;
        }
        st.waited = 99;
      }
      ag.crowdWaiting = false;

      const stuckInside = !!map && map.solid(ag.x, ag.z);
      const car = carAt(nextX, nextZ, 0.4);
      if (car && car.currentSpeed > 0.6 && !carAt(ag.x, ag.z, 0.4)) {
        st.vx = st.vz = 0;
        ag.crowdMoving = false;
        continue;
      }
      if (stuckInside) {
        const spot = this.openSpotNear(ag.x, ag.z, 14);
        if (spot) { nextX = spot[0]; nextZ = spot[1]; }
        else if (playerLocalPos) this.rejoinNearby(i, ag, st, playerLocalPos);
        else st.enabled = false;
        if (!spot) continue;
        st.currentNodeId = this.findNearestNodeId(nextX, nextZ);
        this.assignNextPath(i, ag, st);
      } else if (car && carAt(ag.x, ag.z, 0.15) === car) {
        // A car has parked on this very spot: out by its nearer side.
        const side = Math.sign((ag.x - car.worldX) * Math.cos(car.yaw) - (ag.z - car.worldZ) * Math.sin(car.yaw)) || 1;
        nextX = ag.x + Math.cos(car.yaw) * side * moveSpeed * safeDt;
        nextZ = ag.z - Math.sin(car.yaw) * side * moveSpeed * safeDt;
      } else if (car || this.barred(nextX, nextZ, st, onRoad)) {
        // Feel round the obstacle: the smallest turn that is free, always to the same side first.
        const speed = Math.min(moveSpeed, Math.max(0.5, Math.hypot(st.vx, st.vz))) * safeDt, heading = Math.atan2(desiredDirX, desiredDirZ);
        let free = false;
        for (let turn = 1; turn <= 8 && !free; turn++) {
          const angle = heading + Math.ceil(turn / 2) * 0.62 * (turn % 2 ? st.laneSideBias : -st.laneSideBias);
          const sx = Math.sin(angle), sz = Math.cos(angle);
          if (this.barred(ag.x + sx * 0.3, ag.z + sz * 0.3, st, onRoad) || (car && carAt(ag.x + sx * 0.3, ag.z + sz * 0.3, 0.3))) continue;
          free = true;
          nextX = ag.x + sx * speed;
          nextZ = ag.z + sz * speed;
          st.vx = sx * moveSpeed;
          st.vz = sz * moveSpeed;
        }
        if (!free) {
          nextX = ag.x;
          nextZ = ag.z;
          st.vx = st.vz = 0;
        }
      }

      ag.x = nextX;
      ag.z = nextZ;
      const vMag = Math.hypot(st.vx, st.vz);
      ag.crowdMoving = vMag > 0.2;
      ag.crowdSpeaking = false;
      if (vMag > 0.15) {
        const nextYaw = Math.atan2(st.vx, st.vz);
        ag.yaw = lerpAngle(ag.yaw, nextYaw, Math.min(1, safeDt * 8.0));
      }

      // Stuck guard: if an agent makes < 1.2m progress over 3.5s, pick a fresh sidewalk route
      st.stuckAccum += safeDt;
      if (st.stuckAccum >= 3.5) {
        const moved = Math.hypot(ag.x - st.lastProgressX, ag.z - st.lastProgressZ);
        if (moved < 1.2) {
          st.currentNodeId = this.findNearestNodeId(ag.x, ag.z);
          this.assignNextPath(i, ag, st);
        }
        st.lastProgressX = ag.x;
        st.lastProgressZ = ag.z;
        st.stuckAccum = 0;
      }
    }
  }

  public getStats(): CrowdBehaviorStats {
    let activeGroups = 0;
    let groupedPedestrians = 0;
    for (let g = 0; g < this.groups.length; g++) {
      if (this.groups[g].active) {
        activeGroups++;
        groupedPedestrians += this.groups[g].members.length;
      }
    }
    let pathfindingAgents = 0;
    for (let i = 0; i < this.agentStates.length; i++) {
      if (this.agentStates[i].enabled) pathfindingAgents++;
    }
    return {
      activeGroups,
      groupedPedestrians,
      pathfindingAgents,
      navNodeCount: this.navNodes.length,
      localBuildingDensity: Number(this.lastLocalSample.density.toFixed(2)),
      localDistrictType: this.lastLocalSample.districtType,
      totalGroupFormations: this.totalGroupFormations,
      totalGroupDispersals: this.totalGroupDispersals,
    };
  }
}

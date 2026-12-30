import * as THREE from 'three';
import type { ArchStyle, BuildingSpec } from './cityArchitecture';
import { BAY_WIDTH } from './facadeAtlas';
import type { ParkZoneRect, RoadLaneSpec } from './livingCity';

/**
 * Street-aligned city planning.
 *
 * Authored avenues are completed into a full street grid. Every block between streets gets a
 * paved slab with kerbs, and its frontage is divided into lots: party-wall rows for low-rise,
 * free-standing plots with set-backs for towers. Buildings therefore always face a pavement and
 * can never overlap a road, each other, a park or a river.
 */
export interface CityPlanInput {
  seed: number;
  radius: number;
  maxHeight: number;
  styles: ReadonlyArray<readonly [ArchStyle, number]>;
  palette: string[];
  roads: RoadLaneSpec[];
  parkZones: ParkZoneRect[];
  clearCenters: ReadonlyArray<{ x: number; z: number; r: number; plaza?: boolean }>;
  /** What already stands on the open ground round a landmark. */
  occupied?: ReadonlyArray<Rect>;
  clearCorridors?: ReadonlyArray<{ xMin: number; xMax: number; zMin: number; zMax: number }>;
  farmPos?: { x: number; z: number };
  /** Block size against the usual one. */
  blockScale?: number;
  riverChannel?: { axis: 'x' | 'z'; center: number; halfWidth: number };
  /** 0..1 regional density at a local position. */
  density: (x: number, z: number) => number;
  groundHeight: (x: number, z: number) => number;
}

export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface StreetStrip { axis: 'x' | 'z'; center: number; min: number; max: number; half: number }
export interface StreetItem { x: number; z: number; yaw: number; scale: number }

export interface CityPlan {
  buildings: BuildingSpec[];
  /** Road surfaces between junctions, main avenues included. */
  strips: StreetStrip[];
  junctions: Rect[];
  crossings: Array<{ x: number; z: number; axis: 'x' | 'z'; span: number }>;
  slabs: Rect[];
  /** Level paving under forecourts and squares, wherever no kerbed block lies. */
  apron: Rect[];
  gardens: Rect[];
  trees: StreetItem[];
  lamps: StreetItem[];
  furniture: StreetItem[];
}

const MAIN_HALF = 6.75;
const SIDE_HALF = 4.6;
const MAIN_INSET = 11.6;
const SIDE_INSET = 8.2;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FACADE_TINTS: Partial<Record<ArchStyle, ReadonlyArray<string>>> = {
  prewar: ['#a3705d', '#8f6557', '#b38672', '#80594d', '#c9ad92', '#9c7a65', '#d2bfa4', '#b7a08c'],
  georgian: ['#b0947a', '#a08167', '#bda385', '#94705f', '#c7b091'],
  mediterranean: ['#e3c79c', '#e8d8bd', '#dba878', '#e6b9a0', '#efe6d4', '#d9b36c'],
  nordic: ['#c4553d', '#d9a441', '#6f8fa8', '#e2d9c5', '#8a9f7b', '#b8443a', '#d7c3a3'],
  haussmann: ['#d9cdb4', '#e0d6c2', '#cfc2a8', '#e4dccb'],
  warehouse: ['#8d4a38', '#7f8a92', '#a39a8c', '#6f7f8b'],
  house: ['#e4ddd0', '#c9b79b', '#a8583f', '#b9c4c4', '#d8c7a8', '#94a08c'],
  deco: ['#cdbfa6', '#bfae94', '#d9d0bd', '#b7a99a'],
};

/** Regionally plausible wall colour with slight per-building variation. */
export function tintForStyle(style: ArchStyle, rand: () => number, fallback: ReadonlyArray<THREE.Color>): THREE.Color {
  const list = FACADE_TINTS[style];
  const c = list ? new THREE.Color(list[Math.floor(rand() * list.length)]) : fallback[Math.floor(rand() * fallback.length)].clone();
  return c.offsetHSL((rand() - 0.5) * 0.02, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.1);
}

export function subtractRect(source: Rect, hole: Rect): Rect[] {
  if (hole.x0 >= source.x1 || hole.x1 <= source.x0 || hole.z0 >= source.z1 || hole.z1 <= source.z0) return [source];
  const out: Rect[] = [];
  if (hole.z0 > source.z0) out.push({ ...source, z1: hole.z0 });
  if (hole.z1 < source.z1) out.push({ ...source, z0: hole.z1 });
  const z0 = Math.max(source.z0, hole.z0), z1 = Math.min(source.z1, hole.z1);
  if (hole.x0 > source.x0) out.push({ x0: source.x0, x1: hole.x0, z0, z1 });
  if (hole.x1 < source.x1) out.push({ x0: hole.x1, x1: source.x1, z0, z1 });
  return out.filter((r) => r.x1 - r.x0 > 0.6 && r.z1 - r.z0 > 0.6);
}

/** Ground-level parts of the road graph: bridges are cut out at their ramp feet. */
export function groundRoadSegments(roads: ReadonlyArray<RoadLaneSpec>): StreetStrip[] {
  const out: StreetStrip[] = [];
  for (const road of roads) {
    if ((road.y ?? 0) > 2) continue;
    const push = (min: number, max: number) => {
      if (max - min > 8) out.push({ axis: road.axis, center: road.center, min, max, half: MAIN_HALF });
    };
    const bridge = road.bridgeProfile;
    if (bridge) {
      push(road.min, bridge.spanMin - bridge.rampLen + 0.8);
      push(bridge.spanMax + bridge.rampLen - 0.8, road.max);
    } else push(road.min, road.max);
  }
  return out;
}

export function planCity(input: CityPlanInput): CityPlan {
  const rand = mulberry(input.seed * 7919 + 17);
  const { radius } = input;
  const plan: CityPlan = { buildings: [], strips: [], junctions: [], crossings: [], slabs: [], apron: [], gardens: [], trees: [], lamps: [], furniture: [] };
  const mains = groundRoadSegments(input.roads);

  const holes: Rect[] = input.parkZones.map((p) => ({ x0: p.x - p.w / 2 - 1.5, x1: p.x + p.w / 2 + 1.5, z0: p.z - p.d / 2 - 1.5, z1: p.z + p.d / 2 + 1.5 }));
  for (const c of input.clearCorridors ?? []) holes.push({ x0: c.xMin, x1: c.xMax, z0: c.zMin, z1: c.zMax });
  if (input.farmPos) holes.push({ x0: input.farmPos.x - 72, x1: input.farmPos.x + 72, z0: input.farmPos.z - 62, z1: input.farmPos.z + 62 });
  if (input.riverChannel) {
    const { axis, center, halfWidth } = input.riverChannel;
    const lo = center - halfWidth - 20, hi = center + halfWidth + 20;
    holes.push(axis === 'z' ? { x0: lo, x1: hi, z0: -9999, z1: 9999 } : { x0: -9999, x1: 9999, z0: lo, z1: hi });
  }
  const reach = Math.min(radius, 1040) * Math.SQRT1_2;
  plan.apron = holes
    .reduce((pieces, hole) => pieces.flatMap((p) => subtractRect(p, hole)), [{ x0: -reach, x1: reach, z0: -reach, z1: reach }]);
  const venueHoles = input.clearCenters.map((c) => ({ x0: c.x - c.r * 0.86, x1: c.x + c.r * 0.86, z0: c.z - c.r * 0.86, z1: c.z + c.r * 0.86 }));
  const hits = (r: Rect, list: ReadonlyArray<Rect>) => list.some((h) => h.x0 < r.x1 && h.x1 > r.x0 && h.z0 < r.z1 && h.z1 > r.z0);
  const onStreet = (r: Rect) => plan.strips.some((s) => (s.axis === 'x' ? r.z0 < s.center + s.half && r.z1 > s.center - s.half && r.x0 < s.max && r.x1 > s.min : r.x0 < s.center + s.half && r.x1 > s.center - s.half && r.z0 < s.max && r.z1 > s.min));
  const lotBlocked = (r: Rect) =>
    hits(r, holes) ||
    input.clearCenters.some((c) => Math.hypot(Math.max(r.x0 - c.x, 0, c.x - r.x1), Math.max(r.z0 - c.z, 0, c.z - r.z1)) < c.r * 0.9);

  // 1. Street lines: authored centres plus infill streets at believable block sizes.
  const lines = (axis: 'x' | 'z'): Array<{ at: number; main: boolean }> => {
    const centers = [...new Set(mains.filter((r) => r.axis === axis).map((r) => r.center))].sort((a, b) => a - b);
    const target = (axis === 'z' ? 92 : 74) * (input.blockScale ?? 1);
    const out: Array<{ at: number; main: boolean }> = [];
    const fill = (from: number, to: number) => {
      const count = Math.round((to - from) / target);
      for (let i = 1; i < count; i++) out.push({ at: from + ((to - from) * i) / count, main: false });
    };
    let previous = -radius;
    for (const center of centers) {
      if (Math.abs(center) > radius) continue;
      fill(previous, center);
      out.push({ at: center, main: true });
      previous = center;
    }
    fill(previous, radius);
    return out.sort((a, b) => a.at - b.at);
  };
  const columns = lines('z');
  const rows = lines('x');
  const mainCovers = (axis: 'x' | 'z', center: number, at: number, pad = 0) =>
    mains.some((r) => r.axis === axis && Math.abs(r.center - center) < 0.5 && at >= r.min - pad && at <= r.max + pad);

  // 2. Road surfaces, cut at junctions so nothing overlaps and nothing z-fights.
  const surfaces: StreetStrip[] = [...mains];
  for (const [axis, own, cross] of [['z', columns, rows], ['x', rows, columns]] as const) {
    for (const line of own) {
      const reach = Math.sqrt(Math.max(0, (radius - 40) ** 2 - line.at ** 2));
      let start: number | null = null;
      const nodes = cross.map((c) => c.at).filter((at) => Math.abs(at) < reach);
      for (let i = 0; i + 1 <= nodes.length; i++) {
        const a = nodes[i], b = nodes[i + 1];
        const mid = b === undefined ? NaN : (a + b) / 2;
        const corridor: Rect = axis === 'z' ? { x0: line.at - 7, x1: line.at + 7, z0: a, z1: b } : { x0: a, x1: b, z0: line.at - 7, z1: line.at + 7 };
        const open = b !== undefined && !mainCovers(axis, line.at, mid, 1) && !hits(corridor, holes) && !hits(corridor, venueHoles) && input.density(axis === 'z' ? line.at : mid, axis === 'z' ? mid : line.at) > 0.24;
        if (open && start === null) start = a;
        if (!open && start !== null) {
          surfaces.push({ axis, center: line.at, min: start, max: a, half: SIDE_HALF });
          start = null;
        }
      }
    }
  }
  const crossingsOf = (s: StreetStrip) =>
    surfaces.filter((o) => o.axis !== s.axis && o.center > s.min - 9 && o.center < s.max + 9 && s.center > o.min - 9 && s.center < o.max + 9).sort((a, b) => a.center - b.center);
  const junctionKeys = new Set<string>();
  for (const s of surfaces) {
    let from = s.min;
    for (const other of crossingsOf(s)) {
      if (other.center - other.half > from + 0.5) plan.strips.push({ ...s, min: from, max: other.center - other.half });
      from = Math.max(from, other.center + other.half);
      const x = s.axis === 'z' ? s.center : other.center, z = s.axis === 'z' ? other.center : s.center;
      const hx = s.axis === 'z' ? s.half : other.half, hz = s.axis === 'z' ? other.half : s.half;
      const key = `${x.toFixed(1)},${z.toFixed(1)}`;
      if (!junctionKeys.has(key)) {
        junctionKeys.add(key);
        plan.junctions.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });
        // Zebra crossings only where the approach is actually road.
        for (const d of [-1, 1]) {
          if (surfaces.some((r) => r.axis === 'z' && Math.abs(r.center - x) < 0.5 && z + d * (hz + 4) > r.min && z + d * (hz + 4) < r.max)) plan.crossings.push({ x, z: z + d * (hz + 2.3), axis: 'z', span: hx * 2 - 0.8 });
          if (surfaces.some((r) => r.axis === 'x' && Math.abs(r.center - z) < 0.5 && x + d * (hx + 4) > r.min && x + d * (hx + 4) < r.max)) plan.crossings.push({ x: x + d * (hx + 2.3), z, axis: 'x', span: hz * 2 - 0.8 });
        }
      }
    }
    if (s.max > from + 0.5) plan.strips.push({ ...s, min: from });
  }

  // 3. Blocks.
  const palette = input.palette.map((hex) => new THREE.Color(hex));
  const pickStyle = (): ArchStyle => {
    const total = input.styles.reduce((sum, [, w]) => sum + w, 0);
    let t = rand() * total;
    for (const [style, weight] of input.styles) if ((t -= weight) <= 0) return style;
    return input.styles[0][0];
  };
  const slabHoles = [...holes, ...venueHoles];
  const tint = (style: ArchStyle): THREE.Color => tintForStyle(style, rand, palette);

  const addBuilding = (rect: Rect, rotation: number, width: number, depth: number, height: number, style: ArchStyle, blank: number, shop: boolean): boolean => {
    if (lotBlocked(rect)) return false;
    const x = (rect.x0 + rect.x1) / 2, z = (rect.z0 + rect.z1) / 2;
    const corners = [input.groundHeight(rect.x0, rect.z0), input.groundHeight(rect.x1, rect.z0), input.groundHeight(rect.x0, rect.z1), input.groundHeight(rect.x1, rect.z1)];
    const y = Math.max(...corners), low = Math.min(...corners);
    if (y - low > 9 || low < -3) return false;
    plan.buildings.push({ x, y: y + 0.1, z, rotation, width, depth, height, style, seed: Math.floor(rand() * 1e6), tint: tint(style), blank, shop, foundation: y - low + 0.4 });
    return true;
  };

  for (let i = 0; i + 1 < columns.length; i++) {
    for (let j = 0; j + 1 < rows.length; j++) {
      const cx = (columns[i].at + columns[i + 1].at) / 2, cz = (rows[j].at + rows[j + 1].at) / 2;
      const distance = Math.hypot(cx, cz);
      if (distance > radius - 30) continue;
      const inset = (axis: 'x' | 'z', line: { at: number; main: boolean }, along: number) => (line.main && mainCovers(axis, line.at, along, 24) ? MAIN_INSET : SIDE_INSET);
      const lot: Rect = {
        x0: columns[i].at + inset('z', columns[i], cz),
        x1: columns[i + 1].at - inset('z', columns[i + 1], cz),
        z0: rows[j].at + inset('x', rows[j], cx),
        z1: rows[j + 1].at - inset('x', rows[j + 1], cx),
      };
      const w = lot.x1 - lot.x0, d = lot.z1 - lot.z0;
      if (w < 14 || d < 14) continue;
      const density = input.density(cx, cz);
      if (density < 0.2) continue;

      const kerb: Rect = { x0: lot.x0 - 3.6 - (lot.x0 - columns[i].at > 10 ? 1.2 : 0), x1: lot.x1 + 3.6 + (columns[i + 1].at - lot.x1 > 10 ? 1.2 : 0), z0: lot.z0 - 3.6 - (lot.z0 - rows[j].at > 10 ? 1.2 : 0), z1: lot.z1 + 3.6 + (rows[j + 1].at - lot.z1 > 10 ? 1.2 : 0) };
      // Beyond this the ground starts to roll, and level paving would hang over it.
      if (distance < 1040) {
        let pieces = [kerb];
        for (const hole of slabHoles) pieces = pieces.flatMap((p) => subtractRect(p, hole));
        plan.slabs.push(...pieces);
      }

      const core = Math.pow(1 - Math.min(1, distance / radius), 1.35) * (0.5 + 0.5 * density);
      const suburb = density < 0.5 || distance > radius * 0.86;
      const alongX = w >= d;
      const long = alongX ? w : d, short = alongX ? d : w;
      const blockTone = rand();
      const rowDepth = Math.min(short / 2 - (short > 40 ? 5 : 0.6), suburb ? 13 : 24 + rand() * 6);
      for (const side of [1, -1]) {
        let cursor = 0;
        const rotation = alongX ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
        const lots: Array<{ start: number; width: number; tall: boolean; height: number; style: ArchStyle }> = [];
        while (cursor < long - 7) {
          const r = rand();
          // Low skylines stay low: the centre only adds storeys where the city has towers.
          let height = Math.min(13, 6 + input.maxHeight * 0.2) + Math.pow(r, 2.2) * input.maxHeight * (0.12 + 1.02 * core) + core * Math.min(26, input.maxHeight * 0.22) * rand();
          let style = pickStyle();
          if (suburb) {
            style = rand() < 0.8 ? 'house' : style;
            height = style === 'house' ? 5 + rand() * 5 : Math.min(height, 20);
          } else if (core < 0.16 && rand() < 0.1) {
            style = 'warehouse';
            height = 8 + rand() * 7;
          }
          if ((style === 'deco' || style === 'glass') && height < 34) height = 34 + rand() * 22;
          const tall = height > 52;
          if (!tall && height > 34 && (style === 'georgian' || style === 'mediterranean' || style === 'nordic' || style === 'haussmann')) height = 18 + rand() * 12;
          let bays = style === 'house' ? 3 + Math.floor(rand() * 2) : tall ? 7 + Math.floor(rand() * 4) : style === 'tokyo' ? 2 + Math.floor(rand() * 4) : style === 'warehouse' ? 7 + Math.floor(rand() * 4) : 3 + Math.floor(rand() * 5);
          const gap = style === 'house' ? 5 + rand() * 4 : tall ? 3 : 0;
          const left = long - cursor;
          if (bays * BAY_WIDTH + gap > left) bays = Math.floor((left - gap) / BAY_WIDTH);
          if (bays < 2) break;
          const width = bays * BAY_WIDTH;
          lots.push({ start: cursor + gap / 2, width, tall: tall || style === 'house', height, style });
          cursor += width + gap;
        }
        // Spread leftover frontage so the row ends exactly at both corners.
        const slack = Math.max(0, long - cursor) / Math.max(1, lots.length + 1);
        lots.forEach((lotItem, index) => {
          if (!suburb && rand() > 0.62 + density * 0.45) return;
          if (suburb && rand() > density + 0.35) return;
          const joined = !lotItem.tall && slack < 0.8;
          const start = lotItem.start + slack * (index + 1);
          const depth = lotItem.tall && lotItem.style !== 'house' ? Math.min(rowDepth, Math.max(18, lotItem.width)) : lotItem.style === 'house' ? 9 + rand() * 3 : Math.max(9, rowDepth - rand() * 5);
          const setback = lotItem.style === 'house' ? 4 : lotItem.tall ? 1.5 : 0;
          const a0 = (alongX ? lot.x0 : lot.z0) + start, a1 = a0 + lotItem.width;
          const front = side > 0 ? (alongX ? lot.z1 : lot.x1) - setback : (alongX ? lot.z0 : lot.x0) + setback;
          const back = front - side * depth;
          const c0 = Math.min(front, back), c1 = Math.max(front, back);
          const rect: Rect = alongX ? { x0: a0, x1: a1, z0: c0, z1: c1 } : { x0: c0, x1: c1, z0: a0, z1: a1 };
          let blank = 0;
          const neighbour = (o: number) => lots[o] && !lots[o].tall && joined;
          // Local +x runs along increasing x for front-facing rows and reverses with the yaw.
          const plus = (alongX && side > 0) || (!alongX && side < 0) ? 1 : -1;
          if (neighbour(index + plus)) blank |= 1;
          if (neighbour(index - plus)) blank |= 4;
          if (short < 40 && !lotItem.tall) blank |= 2;
          addBuilding(rect, rotation, lotItem.width, depth, lotItem.height, lotItem.style, blank, !suburb && blockTone < 0.35 + core * 1.4 + (index === 0 ? 0.3 : 0));
        });
      }

      const courtyard = short - rowDepth * 2;
      if (courtyard > 7) {
        const g = (rowDepth + 0.8);
        const garden: Rect = alongX ? { x0: lot.x0 + 3, x1: lot.x1 - 3, z0: lot.z0 + g, z1: lot.z1 - g } : { x0: lot.x0 + g, x1: lot.x1 - g, z0: lot.z0 + 3, z1: lot.z1 - 3 };
        if (!hits(garden, slabHoles) && distance < radius - 130) {
          plan.gardens.push(garden);
          const count = Math.floor(((garden.x1 - garden.x0) * (garden.z1 - garden.z0)) / 190);
          for (let t = 0; t < count; t++) plan.trees.push({ x: garden.x0 + 2 + rand() * (garden.x1 - garden.x0 - 4), z: garden.z0 + 2 + rand() * (garden.z1 - garden.z0 - 4), yaw: rand() * 6.28, scale: 0.7 + rand() * 0.5 });
        }
      }

      // 4. Kerbside planting and lamps, one side of each block edge.
      if (distance < radius - 130) {
        const leafy = rand() < 0.72;
        for (const [horizontal, line, a, b, dir] of [[true, kerb.z0 + 0.9, kerb.x0, kerb.x1, 0], [true, kerb.z1 - 0.9, kerb.x0, kerb.x1, Math.PI], [false, kerb.x0 + 0.9, kerb.z0, kerb.z1, Math.PI / 2], [false, kerb.x1 - 0.9, kerb.z0, kerb.z1, -Math.PI / 2]] as const) {
          let n = 0;
          for (let s = a + 5; s < b - 4; s += 9.5) {
            const x = horizontal ? s : line, z = horizontal ? line : s;
            if (hits({ x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1 }, slabHoles)) continue;
            const kind = n++ % 3;
            const item: StreetItem = { x, z, yaw: dir, scale: 1 };
            if (kind === 1) plan.lamps.push(item);
            else if (leafy) plan.trees.push({ ...item, yaw: rand() * 6.28, scale: 0.62 + rand() * 0.32 });
            // Benches turn their backs to the traffic.
            else if (rand() < 0.5) plan.furniture.push({ ...item, yaw: dir + Math.PI });
          }
        }
      }
    }
  }
  const lotTaken = (r: Rect) => plan.buildings.some((b) => Math.abs(b.x - (r.x0 + r.x1) / 2) < (r.x1 - r.x0 + Math.max(b.width, b.depth)) / 2 && Math.abs(b.z - (r.z0 + r.z1) / 2) < (r.z1 - r.z0 + Math.max(b.width, b.depth)) / 2);
  // 5. A line of trees round the open ground of each shop.
  for (const c of input.clearCenters) {
    if (!c.plaza || c.r < 34) continue;
    const half = c.r * 0.8, count = Math.floor((half * 2) / 11);
    for (let side = 0; side < 4; side++) for (let i = 0; i < count; i++) {
      const along = -half + ((i + 0.5) / count) * half * 2, x = c.x + (side < 2 ? along : side === 2 ? half : -half), z = c.z + (side > 1 ? along : side === 0 ? half : -half);
      const spot = { x0: x - 2.5, x1: x + 2.5, z0: z - 2.5, z1: z + 2.5 };
      if (rand() < 0.12 || hits(spot, holes) || onStreet(spot) || input.clearCenters.some((o) => o !== c && Math.abs(o.x - x) < o.r * 0.75 && Math.abs(o.z - z) < o.r * 0.75)) continue;
      plan.trees.push({ x, z, yaw: rand() * 6.28, scale: 0.7 + rand() * 0.3 });
    }
  }

  // Forecourts: beds of grass with trees, a bench and a lamp each, leaving the way up to the door open.
  const standing = input.occupied ?? [];
  for (const c of input.clearCenters) {
    if (c.plaza || c.r < 38) continue;
    const reach = c.r * 0.86, across = Math.floor((reach * 2) / 25), down = Math.floor((reach * 2) / 21);
    for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
      const x = c.x + ((i + 0.5) / across - 0.5) * reach * 2, z = c.z + ((j + 0.5) / down - 0.5) * reach * 2;
      if (Math.abs(x - c.x) < 14 && z > c.z) continue;
      const bed: Rect = { x0: x - 7.5, x1: x + 7.5, z0: z - 5.5, z1: z + 5.5 }, room: Rect = { x0: x - 11, x1: x + 11, z0: z - 9, z1: z + 9 };
      if (hits(room, holes) || onStreet(room) || hits(room, standing) || hits(room, plan.gardens) || lotTaken(room) || input.clearCenters.some((o) => o !== c && Math.hypot(o.x - x, o.z - z) < o.r + 6)) continue;
      plan.gardens.push(bed);
      for (const s of [-1, 1]) plan.trees.push({ x: x + s * (3 + rand() * 2.4), z: z + (rand() - 0.5) * 5, yaw: rand() * 6.28, scale: 0.7 + rand() * 0.4 });
      plan.furniture.push({ x, z: bed.z1 + 0.9, yaw: Math.PI, scale: 1 });
      plan.lamps.push({ x: bed.x0 - 1.2, z: bed.z1 + 0.9, yaw: 0, scale: 1 });
    }
  }

  // 6. Trees and copses thin out across the open land around the last blocks.
  for (let i = 0; i < 1100; i++) {
    const angle = rand() * Math.PI * 2, distance = radius * (0.68 + rand() * 0.34), copse = rand() < 0.5 ? 5 : 1;
    for (let k = 0; k < copse; k++) {
      const x = Math.cos(angle) * distance + (rand() - 0.5) * 26 * (copse - 1) * 0.3, z = Math.sin(angle) * distance + (rand() - 0.5) * 26 * (copse - 1) * 0.3;
      const spot = { x0: x - 4, x1: x + 4, z0: z - 4, z1: z + 4 };
      if (hits(spot, slabHoles) || onStreet(spot) || plan.buildings.some((b) => Math.abs(b.x - x) < (b.width + b.depth) / 2 + 3 && Math.abs(b.z - z) < (b.width + b.depth) / 2 + 3)) continue;
      plan.trees.push({ x, z, yaw: rand() * 6.28, scale: 0.8 + rand() * 0.75 });
    }
  }
  return plan;
}

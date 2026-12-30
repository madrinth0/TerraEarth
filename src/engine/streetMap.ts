import * as THREE from 'three';
import type { DestinationId } from '../types';
import type { CityPlan } from './cityLayout';
import type { RoadLaneSpec } from './livingCity';
import { laySpots, type StreetSpot } from './streetSpots';
import { cityRiver } from './worldRegions';
import type { BuildingFootprintMeta, CrowdCityMetadata } from './proceduralCrowdBehavior';

/**
 * Where a person can stand in a city, on a grid of one-metre squares taken from what is really there:
 * everything the city drew is cut at knee and at chest height and the cuts are marked as walls. Whatever
 * cannot then be reached from a street (the inside of a building, a pond, a ride behind its fence)
 * is closed as well.
 */
export const CITY_HALF = 1200;
const SIZE = CITY_HALF * 2;
// Zero is open ground.
const SOLID = 1, ROAD = 2;
const CUTS = [0.45, 1.25];
const NOT_WALLS = /Living|Terrain|LightPool|Halo|Beam|Canop|Lawn|Grass|Flower|Streets$|^City(Roads|Sidewalks|Crossings|Gardens|Buildings)$/;

/** A car as walkers see it. */
export interface MapCar { worldX: number; worldZ: number; yHeight: number; yaw: number; length: number; width: number; currentSpeed: number; away?: boolean; hijacked?: boolean }

export class StreetMap {
  readonly cells = new Uint8Array(SIZE * SIZE);
  /** Places where people stay a while. */
  spots: StreetSpot[] = [];
  /** Every paved street, side streets too. */
  streets: PavedStreet[] = [];

  private at(x: number, z: number): number {
    const ix = Math.floor(x + CITY_HALF), iz = Math.floor(z + CITY_HALF);
    return ix < 0 || iz < 0 || ix >= SIZE || iz >= SIZE ? -1 : iz * SIZE + ix;
  }

  solid(x: number, z: number): boolean {
    const i = this.at(x, z);
    return i < 0 || this.cells[i] === SOLID;
  }

  road(x: number, z: number): boolean {
    const i = this.at(x, z);
    return i >= 0 && this.cells[i] === ROAD;
  }

  /** Nothing in the way within `room` metres. */
  open(x: number, z: number, room: number): boolean {
    for (let oz = -room; oz <= room; oz += 0.9) for (let ox = -room; ox <= room; ox += 0.9) if (this.solid(x + ox, z + oz)) return false;
    return true;
  }

  /** Whether one can walk straight from a to b; with `dry`, without stepping on to a road. */
  clear(ax: number, az: number, bx: number, bz: number, dry = false): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6);
    for (let i = 0; i <= n; i++) {
      const c = this.at(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n);
      if (c < 0 || this.cells[c] === SOLID || (dry && this.cells[c] === ROAD)) return false;
    }
    return true;
  }

  mark(x: number, z: number, value: number): void {
    const i = this.at(x, z);
    if (i >= 0) this.cells[i] = value;
  }

  rect(minX: number, maxX: number, minZ: number, maxZ: number, value: number): void {
    const x0 = Math.max(0, Math.floor(minX + CITY_HALF)), x1 = Math.min(SIZE - 1, Math.floor(maxX + CITY_HALF));
    if (x1 < x0) return;
    for (let z = Math.max(0, Math.floor(minZ + CITY_HALF)); z <= Math.min(SIZE - 1, Math.floor(maxZ + CITY_HALF)); z++) this.cells.fill(value, z * SIZE + x0, z * SIZE + x1 + 1);
  }

  line(ax: number, az: number, bx: number, bz: number): void {
    const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(bz - az)) / 0.7);
    for (let i = 0; i <= n; i++) this.mark(ax + ((bx - ax) * i) / Math.max(1, n), az + ((bz - az) * i) / Math.max(1, n), SOLID);
  }

  block(b: BuildingFootprintMeta): void {
    const c = Math.cos(b.rotation ?? 0), s = Math.sin(b.rotation ?? 0), w = b.width / 2, d = b.depth / 2;
    for (let v = -d; v <= d; v += 0.7) for (let u = -w; u <= w; u += 0.7) this.mark(b.x + c * u + s * v, b.z - s * u + c * v, SOLID);
  }

  /** Closes every square that cannot be walked to from a street. */
  *sealUnreachable(): Generator<void, void> {
    const { cells } = this, seen = new Uint8Array(cells.length), RING = 1 << 19, queue = new Int32Array(RING);
    let head = 0, tail = 0, steps = 0;
    const visit = (i: number) => {
      if (seen[i] || cells[i] === SOLID) return;
      seen[i] = 1;
      queue[tail++ & (RING - 1)] = i;
    };
    const spread = function* (): Generator<void, void> {
      while (head < tail) {
        const i = queue[head++ & (RING - 1)], x = i % SIZE;
        if (x > 0) visit(i - 1);
        if (x < SIZE - 1) visit(i + 1);
        if (i >= SIZE) visit(i - SIZE);
        if (i < cells.length - SIZE) visit(i + SIZE);
        if ((++steps & 65535) === 0) yield;
      }
    };
    let any = false;
    for (let z = 0; z < SIZE; z++) {
      for (let i = z * SIZE; i < (z + 1) * SIZE; i++) if (cells[i] === ROAD && !seen[i]) { any = true; visit(i); }
      yield* spread();
      if (z % 200 === 0) yield;
    }
    if (!any) return;
    for (let i = 0; i < cells.length; i++) if (!seen[i]) cells[i] = SOLID;
  }

  /**
   * A walkable way from a to b that keeps close to the straight line, as x and z in pairs without the start.
   * Null when there is none within `reach` metres either side.
   */
  route(ax: number, az: number, bx: number, bz: number, dry: boolean, reach = 7): number[] | null {
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.5) return null;
    if (this.clear(ax, az, bx, bz, dry) && this.clearWide(ax, az, bx, bz)) return [bx, bz];
    const dx = (bx - ax) / length, dz = (bz - az) / length, legs = Math.ceil(length / 2.5), lanes = Math.round(reach / 0.8) * 2 + 1, middle = (lanes - 1) / 2;
    const cost = new Float32Array(lanes).fill(1e9), next = new Float32Array(lanes), from: Int8Array[] = [];
    cost[middle] = 0;
    const at = (leg: number, lane: number): [number, number] => {
      const t = (leg / legs) * length, side = (lane - middle) * 0.8;
      return [ax + dx * t - dz * side, az + dz * t + dx * side];
    };
    for (let leg = 1; leg <= legs; leg++) {
      next.fill(1e9);
      const back = new Int8Array(lanes).fill(-1);
      for (let lane = 0; lane < lanes; lane++) {
        if (leg === legs && lane !== middle) continue;
        const [x, z] = at(leg, lane);
        if (this.solid(x, z) || (leg !== legs && !this.open(x, z, 0.45))) continue;
        for (let step = -3; step <= 3; step++) {
          const source = lane + step;
          if (source < 0 || source >= lanes || cost[source] >= 1e9) continue;
          const total = cost[source] + Math.abs(step) + Math.abs(lane - middle) * 0.12;
          if (total >= next[lane]) continue;
          const [px, pz] = at(leg - 1, source);
          if (!this.clear(px, pz, x, z, dry)) continue;
          next[lane] = total;
          back[lane] = source;
        }
      }
      from.push(back);
      cost.set(next);
    }
    if (cost[middle] >= 1e9) return null;
    const path: number[] = [bx, bz];
    let lane = middle;
    for (let leg = legs; leg > 1; leg--) {
      const before = from[leg - 1][lane];
      // Straight runs need no point of their own.
      if (before !== lane || from[leg - 2][before] !== before) path.unshift(...at(leg - 1, before));
      lane = before;
    }
    return path;
  }

  private clearWide(ax: number, az: number, bx: number, bz: number): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.8);
    for (let i = 1; i < n; i++) if (!this.open(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, 0.45)) return false;
    return true;
  }
}

/** The streets of the city that is on show, and what is driving in them. */
export const street: { map: StreetMap | null; cars: readonly MapCar[]; hour: number } = { map: null, cars: [], hour: 12 };

/** Whether a car stands or drives at this very spot, with `room` metres to spare. */
export function carAt(x: number, z: number, room: number): MapCar | null {
  for (const car of street.cars) {
    const dx = x - car.worldX, dz = z - car.worldZ;
    if (dx > 8 || dx < -8 || dz > 8 || dz < -8 || car.away || car.hijacked || car.yHeight > 1.6) continue;
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
    if (Math.abs(dx * s + dz * c) < car.length / 2 + room && Math.abs(dx * c - dz * s) < car.width / 2 + room) return car;
  }
  return null;
}

/** Whether something is coming that would reach someone who steps off the kerb here, heading (dirX, dirZ). */
export function trafficComing(x: number, z: number, dirX: number, dirZ: number): boolean {
  const mx = x + dirX * 7, mz = z + dirZ * 7;
  for (const car of street.cars) {
    if (car.away || car.hijacked || car.yHeight > 1.6 || car.currentSpeed < 0.7) continue;
    const dx = mx - car.worldX, dz = mz - car.worldZ;
    if (dx * dx + dz * dz > 4900) continue;
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), ahead = dx * s + dz * c;
    if (Math.abs(dx * c - dz * s) < 4.5 && ahead > -3 && ahead < car.length / 2 + 4 + car.currentSpeed * 3.4) return true;
  }
  return false;
}

/** Moves someone towards (x, z), sliding along whatever is in the way. */
export function slideTo(who: { x: number; z: number }, x: number, z: number): void {
  const { map } = street;
  if (!map || map.solid(who.x, who.z) || !map.solid(x, z)) { who.x = x; who.z = z; }
  else if (!map.solid(x, who.z)) who.x = x;
  else if (!map.solid(who.x, z)) who.z = z;
}

/** Every street the city really paved, side streets too, joined across the junctions into whole runs. */
export function pavedStreets(group: THREE.Group, fallback: RoadLaneSpec[]): PavedStreet[] {
  const paved = group.getObjectByName('CityDistrict')?.userData.streets as Pick<CityPlan, 'strips' | 'junctions'> | undefined;
  if (!paved) return fallback.filter((r) => (r.y ?? 0) <= 1.2).map((r) => ({ ...r, half: 6.6 }));
  const lines = new Map<string, PavedStreet[]>();
  for (const { axis, center, min, max, half } of paved.strips) {
    const key = axis + center.toFixed(1), line = lines.get(key);
    if (line) line.push({ axis, center, min, max, half });
    else lines.set(key, [{ axis, center, min, max, half }]);
  }
  const runs: PavedStreet[] = [];
  for (const line of lines.values()) {
    line.sort((a, b) => a.min - b.min);
    let run = line[0];
    for (const next of line.slice(1)) {
      if (next.min - run.max < 15) run.max = Math.max(run.max, next.max);
      else { runs.push(run); run = next; }
    }
    runs.push(run);
  }
  // A street that ends at a junction ends at its far side.
  for (const run of runs) for (const j of paved.junctions) {
    const [x, z] = run.axis === 'x' ? [run.max + 1, run.center] : [run.center, run.max + 1], [x0, z0] = run.axis === 'x' ? [run.min - 1, run.center] : [run.center, run.min - 1];
    if (x > j.x0 && x < j.x1 && z > j.z0 && z < j.z1) run.max = run.axis === 'x' ? j.x1 : j.z1;
    if (x0 > j.x0 && x0 < j.x1 && z0 > j.z0 && z0 < j.z1) run.min = run.axis === 'x' ? j.x0 : j.z0;
  }
  return runs;
}
export interface PavedStreet extends RoadLaneSpec { half: number }

/** Points where the surface of `geometry`, seen through `m`, crosses the height `h`: x and z in pairs, two pairs a wall. */
function cut(geometry: THREE.BufferGeometry, m: ArrayLike<number>, level: number, out: number[]): void {
  const position = geometry.attributes.position, index = geometry.index, count = index ? index.count : position.count;
  const x = [0, 0, 0], y = [0, 0, 0], z = [0, 0, 0];
  for (let i = 0; i + 2 < count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = index ? index.getX(i + k) : i + k, px = position.getX(v), py = position.getY(v), pz = position.getZ(v);
      x[k] = m[0] * px + m[4] * py + m[8] * pz + m[12];
      y[k] = m[1] * px + m[5] * py + m[9] * pz + m[13];
      z[k] = m[2] * px + m[6] * py + m[10] * pz + m[14];
    }
    let hits = 0;
    for (let k = 0; k < 3 && hits < 2; k++) {
      const j = (k + 1) % 3, a = y[k] - level, b = y[j] - level;
      if (a * b >= 0) continue;
      const t = a / (a - b);
      out.push(x[k] + (x[j] - x[k]) * t, z[k] + (z[j] - z[k]) * t);
      hits++;
    }
    if (hits === 1) out.length -= 2;
  }
}

/** Reads the map off a finished city, in short steps. `group` may stand anywhere; the map is in its own coordinates. */
export function* mapStreets(group: THREE.Group, city: CrowdCityMetadata): Generator<void, StreetMap> {
  const map = new StreetMap(), river = cityRiver(city.cityId as DestinationId);
  const streets = map.streets = pavedStreets(group, city.roads);
  for (const r of streets) {
    if (r.axis === 'x') map.rect(r.min, r.max, r.center - r.half, r.center + r.half - 0.1, ROAD);
    else map.rect(r.center - r.half, r.center + r.half - 0.1, r.min, r.max, ROAD);
  }
  if (river) {
    const lo = river.center - river.halfWidth - 1.5, hi = river.center + river.halfWidth + 1.5;
    if (river.axis === 'z') map.rect(lo, hi, -1150, 1150, SOLID);
    else map.rect(-1150, 1150, lo, hi, SOLID);
  }
  for (const b of city.buildings) if (b.rotation !== undefined) map.block(b);
  yield;

  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert(), local = new THREE.Matrix4(), one = new THREE.Matrix4(), box = new THREE.Box3();
  const meshes: THREE.Mesh[] = [];
  const collect = (object: THREE.Object3D): void => {
    if (NOT_WALLS.test(object.name) || object.userData.instanceProxy || object.userData.walkThrough) return;
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && !(mesh.material as THREE.ShaderMaterial).isShaderMaterial) meshes.push(mesh);
    for (const child of object.children) collect(child);
  };
  collect(group);
  const points: number[] = [];
  const draw = () => {
    for (let i = 0; i < points.length; i += 4) map.line(points[i], points[i + 1], points[i + 2], points[i + 3]);
    points.length = 0;
  };
  let work = 0;
  for (const mesh of meshes) {
    const { geometry } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    local.multiplyMatrices(inverse, mesh.matrixWorld);
    const triangles = (geometry.index?.count ?? geometry.attributes.position.count) / 3;
    const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
    // Upright copies of one shape share its cut, so a thousand lamp posts cost one lamp post.
    const cuts = new Map<number, number[]>();
    for (let copy = 0; copy < (instanced?.count ?? 1); copy++) {
      if (instanced) {
        instanced.getMatrixAt(copy, one);
        one.premultiply(local);
      } else one.copy(local);
      const m = one.elements;
      if (Math.abs(m[12]) > 1400 || Math.abs(m[14]) > 1400) continue;
      box.copy(geometry.boundingBox!).applyMatrix4(one);
      if (box.min.y > CUTS[1] || box.max.y < CUTS[0]) continue;
      if (instanced && Math.abs(m[4]) + Math.abs(m[6]) < 1e-3 && m[5] > 1e-3) {
        for (const h of CUTS) {
          const level = Math.round(((h - m[13]) / m[5]) * 10) / 10 + 0.013;
          let shape = cuts.get(level);
          if (!shape) {
            cuts.set(level, (shape = []));
            cut(geometry, IDENTITY, level, shape);
            work += triangles;
          }
          for (let i = 0; i < shape.length; i += 2) points.push(m[0] * shape[i] + m[8] * shape[i + 1] + m[12], m[2] * shape[i] + m[10] * shape[i + 1] + m[14]);
        }
      } else if (!instanced || triangles < 200) {
        for (const h of CUTS) cut(geometry, m, h, points);
        work += triangles * 2;
      }
      draw();
      if ((work += 1) > 6000) {
        work = 0;
        yield;
      }
    }
  }
  for (const o of city.obstacles) map.rect(o.minX, o.maxX, o.minZ, o.maxZ, SOLID);
  yield;
  yield* map.sealUnreachable();
  map.spots = yield* laySpots(group, city, streets, map);
  return map;
}
const IDENTITY = new THREE.Matrix4().elements;

export function finishMap(steps: Generator<void, StreetMap>): StreetMap {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

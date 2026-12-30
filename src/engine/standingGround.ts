import * as THREE from 'three';
import { evaluateBridgeElevation } from './architecture';
import type { RoadLaneSpec } from './livingCity';
import type { BuildingFootprintMeta } from './proceduralCrowdBehavior';

/**
 * What a city's landmarks are to those on foot and on wheels: hills and terraces to stand on, bridge
 * decks to cross, and walls to stop at. All of it is read off the finished meshes.
 */
interface Surface { x: number; z: number; reach: number; at: (x: number, z: number) => number }
interface Land { originX: number; originZ: number; surfaces: Surface[]; decks: RoadLaneSpec[] }

const lands = new Map<THREE.Object3D, Land>();
const DECK_HALF = 9.4;

/** Height of a landmark's own ground, or -Infinity. Decks count only for those already level with them, given `fromY`. */
export function landHeightAt(worldX: number, worldZ: number, fromY = -Infinity): number {
  let best = -Infinity;
  for (const land of lands.values()) {
    const x = worldX - land.originX, z = worldZ - land.originZ;
    for (const s of land.surfaces) if (Math.abs(x - s.x) < s.reach && Math.abs(z - s.z) < s.reach) best = Math.max(best, s.at(x, z));
    for (const road of land.decks) {
      const along = road.axis === 'x' ? x : z, across = (road.axis === 'x' ? z : x) - road.center;
      if (Math.abs(across) > DECK_HALF) continue;
      const { y, onBridge } = evaluateBridgeElevation(along, road.bridgeProfile!);
      if (onBridge && y < fromY + 0.7) best = Math.max(best, y);
    }
  }
  return best;
}

/** The very surface `buildLandform` drew, so feet neither float over it nor sink in. */
function landformSurface(mesh: THREE.Mesh, m: THREE.Matrix4): Surface {
  const { radius, rings, sectors, focus } = mesh.geometry.userData.landform as { radius: number; rings: number; sectors: number; focus: number };
  const p = mesh.geometry.attributes.position.array, e = m.elements, scale = Math.hypot(e[0], e[2]);
  const y = (r: number, s: number) => p[(r * (sectors + 1) + s) * 3 + 1];
  return {
    x: e[12], z: e[14], reach: radius * scale,
    at: (x, z) => {
      const dx = (x - e[12]) / scale, dz = (z - e[14]) / scale, d = Math.hypot(dx, dz);
      if (d >= radius) return -Infinity;
      const rf = rings * Math.pow(d / radius, 1 / focus), r = Math.min(rings - 1, Math.floor(rf)), t = rf - r;
      const turn = (Math.atan2(dz, dx) / (Math.PI * 2) + 1) % 1, sf = turn * sectors, s = Math.min(sectors - 1, Math.floor(sf)), u = sf - s;
      return e[13] + e[5] * THREE.MathUtils.lerp(THREE.MathUtils.lerp(y(r, s), y(r + 1, s), t), THREE.MathUtils.lerp(y(r, s + 1), y(r + 1, s + 1), t), u);
    },
  };
}

/** The level top of a box or drum marked `userData.walkTop`. */
function terraceSurface(mesh: THREE.Mesh, m: THREE.Matrix4): Surface {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox!, round = mesh.geometry.type === 'CylinderGeometry', back = m.clone().invert(), p = new THREE.Vector3();
  const top = p.set(0, box.max.y, 0).applyMatrix4(m).y, e = m.elements, reach = Math.hypot(box.max.x, box.max.z) * Math.hypot(e[0], e[2]);
  return {
    x: e[12], z: e[14], reach,
    at: (x, z) => {
      p.set(x, top, z).applyMatrix4(back);
      const inside = round ? Math.hypot(p.x, p.z) < box.max.x : Math.abs(p.x) < box.max.x && Math.abs(p.z) < box.max.z;
      return inside ? top : -Infinity;
    },
  };
}

export function registerLand(city: THREE.Group, origin: readonly [number, number], roots: readonly THREE.Object3D[], roads: readonly RoadLaneSpec[]): void {
  const surfaces: Surface[] = [];
  city.updateMatrixWorld(true);
  const back = city.matrixWorld.clone().invert();
  for (const root of roots) root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = back.clone().multiply(mesh.matrixWorld);
    if (mesh.geometry.userData.landform) surfaces.push(landformSurface(mesh, m));
    else if (mesh.userData.walkTop) surfaces.push(terraceSurface(mesh, m));
  });
  lands.set(city, { originX: origin[0], originZ: origin[1], surfaces, decks: roads.filter((r) => r.bridgeProfile) });
}

export const forgetLand = (city: THREE.Object3D): void => void lands.delete(city);

/** How high above the ground a landmark is cut to see what one would walk into. */
const SHIN = 0.7, CHEST = 1.7;
const NOT_SOLID = /Water|Glow|Halo|Beam|Lawn|Grass|Flower|Steam/;

/**
 * The walls of landmarks as upright blocks. Each is cut at shin and chest height, the cuts are drawn on a
 * grid of one-metre squares, what they enclose is filled, and the squares are gathered into as few blocks as will do.
 * Doors keep a gap, or nobody would get to them.
 */
export function* landmarkBlocks(
  city: THREE.Group, roots: readonly THREE.Object3D[], doors: ReadonlyArray<{ x: number; z: number }>, ground: (x: number, z: number) => number
): Generator<void, BuildingFootprintMeta[]> {
  const blocks: BuildingFootprintMeta[] = [];
  city.updateMatrixWorld(true);
  const back = city.matrixWorld.clone().invert(), box = new THREE.Box3(), m = new THREE.Matrix4(), one = new THREE.Matrix4();
  const x = [0, 0, 0], y = [0, 0, 0], z = [0, 0, 0];
  for (const root of roots) {
    const walls: number[] = [];
    let work = 0;
    const cut = function* (geometry: THREE.BufferGeometry, e: ArrayLike<number>, level: number, top: number): Generator<void, void> {
      const position = geometry.attributes.position, index = geometry.index, count = index ? index.count : position.count;
      for (let i = 0; i + 2 < count; i += 3) {
        if ((++work & 16383) === 0) yield;
        for (let k = 0; k < 3; k++) {
          const v = index ? index.getX(i + k) : i + k, px = position.getX(v), py = position.getY(v), pz = position.getZ(v);
          x[k] = e[0] * px + e[4] * py + e[8] * pz + e[12];
          y[k] = e[1] * px + e[5] * py + e[9] * pz + e[13];
          z[k] = e[2] * px + e[6] * py + e[10] * pz + e[14];
        }
        const ends: number[] = [];
        for (let k = 0; k < 3 && ends.length < 4; k++) {
          const j = (k + 1) % 3, a = y[k] - level, b = y[j] - level;
          if (a * b >= 0) continue;
          const t = a / (a - b);
          ends.push(x[k] + (x[j] - x[k]) * t, z[k] + (z[j] - z[k]) * t);
        }
        if (ends.length === 4) walls.push(...ends, top);
      }
    };
    const meshes: THREE.Mesh[] = [];
    const collect = (object: THREE.Object3D): void => {
      if (object.userData.span || object.userData.architecture || object.userData.walkTop || NOT_SOLID.test(object.name)) return;
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && !mesh.geometry.userData.landform && !(mesh.material as THREE.ShaderMaterial).isShaderMaterial) meshes.push(mesh);
      object.children.forEach(collect);
    };
    collect(root);
    for (const mesh of meshes) {
      const many = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      for (let i = 0; i < (many?.count ?? 1); i++) {
        m.multiplyMatrices(back, mesh.matrixWorld);
        if (many) { many.getMatrixAt(i, one); m.multiply(one); }
        box.copy(mesh.geometry.boundingBox!).applyMatrix4(m);
        const base = ground((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2);
        for (const h of [SHIN, CHEST]) if (box.min.y < base + h && box.max.y > base + h) yield* cut(mesh.geometry, m.elements, base + h, box.max.y);
      }
    }
    if (!walls.length) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < walls.length; i += 5) for (const k of [0, 2]) {
      x0 = Math.min(x0, walls[i + k]); x1 = Math.max(x1, walls[i + k]); z0 = Math.min(z0, walls[i + k + 1]); z1 = Math.max(z1, walls[i + k + 1]);
    }
    x0 = Math.floor(x0) - 1; z0 = Math.floor(z0) - 1;
    const w = Math.ceil(x1 - x0) + 2, d = Math.ceil(z1 - z0) + 2;
    if (w * d > 4e6) continue;
    const tops = new Float32Array(w * d).fill(-Infinity);
    for (let i = 0; i < walls.length; i += 5) {
      const n = Math.ceil(Math.hypot(walls[i + 2] - walls[i], walls[i + 3] - walls[i + 1]) / 0.5);
      for (let k = 0; k <= n; k++) {
        const c = Math.floor(walls[i + 1] + ((walls[i + 3] - walls[i + 1]) * k) / Math.max(1, n) - z0) * w + Math.floor(walls[i] + ((walls[i + 2] - walls[i]) * k) / Math.max(1, n) - x0);
        tops[c] = Math.max(tops[c], walls[i + 4]);
      }
    }
    yield;
    // Whatever the open ground outside does not reach is inside a wall.
    const outside = new Uint8Array(w * d), queue = [0];
    outside[0] = 1;
    while (queue.length) {
      const c = queue.pop()!, cx = c % w;
      for (const next of [cx > 0 ? c - 1 : -1, cx < w - 1 ? c + 1 : -1, c - w, c + w]) if (next >= 0 && next < tops.length && !outside[next] && tops[next] === -Infinity) { outside[next] = 1; queue.push(next); }
    }
    let highest = -Infinity;
    for (const top of tops) if (top > highest) highest = top;
    for (let c = 0; c < tops.length; c++) {
      if (tops[c] === -Infinity && !outside[c]) tops[c] = highest;
      if (tops[c] !== -Infinity && doors.some((door) => Math.hypot(door.x - x0 - (c % w) - 0.5, door.z - z0 - Math.floor(c / w) - 0.5) < 2.2)) tops[c] = -Infinity;
    }
    for (let c = 0; c < tops.length; c++) {
      if (tops[c] === -Infinity) continue;
      const cx = c % w, cz = Math.floor(c / w);
      let across = 1, down = 1, top = tops[c];
      while (cx + across < w && tops[c + across] !== -Infinity) across++;
      grow: while (cz + down < d) {
        for (let k = 0; k < across; k++) if (tops[c + down * w + k] === -Infinity) break grow;
        down++;
      }
      for (let j = 0; j < down; j++) for (let k = 0; k < across; k++) { top = Math.max(top, tops[c + j * w + k]); tops[c + j * w + k] = -Infinity; }
      blocks.push({ x: x0 + cx + across / 2, z: z0 + cz + down / 2, width: across, depth: down, height: top, rotation: 0, kind: 'tower' });
    }
    yield;
  }
  return blocks;
}

/** The railings of a river, open where a bridge crosses. One who swims comes up under them. */
export function quayBlocks(river: { axis: 'x' | 'z'; center: number; halfWidth: number }, roads: readonly RoadLaneSpec[]): BuildingFootprintMeta[] {
  const blocks: BuildingFootprintMeta[] = [], ends = 1135;
  const gaps = roads.filter((r) => r.bridgeProfile && r.axis !== river.axis).map((r) => r.center).sort((a, b) => a - b);
  for (const side of [-1, 1]) {
    const at = river.center + side * river.halfWidth;
    let from = -ends;
    for (const gap of [...gaps, ends + DECK_HALF]) {
      const to = gap - DECK_HALF, middle = (from + to) / 2, length = to - from;
      if (length > 0.5) blocks.push(river.axis === 'x'
        ? { x: middle, z: at, width: length, depth: 0.5, height: 1.8, floor: 0, rotation: 0, kind: 'residential' }
        : { x: at, z: middle, width: 0.5, depth: length, height: 1.8, floor: 0, rotation: 0, kind: 'residential' });
      from = gap + DECK_HALF;
    }
  }
  return blocks;
}

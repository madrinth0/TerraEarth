import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CrowdCityMetadata } from './proceduralCrowdBehavior';
import type { PavedStreet, StreetMap } from './streetMap';

/**
 * Places in a street where people stay a while: benches, café tables, bus stops, shop windows, doors
 * and stretches of pavement to sweep. Read off the finished city, which also gets its café tables
 * and bus shelters here.
 */
export type SpotKind = 'bench' | 'chat' | 'cafe' | 'bus' | 'window' | 'door' | 'sweep';

export interface StreetSpot {
  kind: SpotKind;
  /** Where the person is while there, and which way they face. */
  x: number; z: number; yaw: number;
  /** Height of the seat; 0 for those who stand. */
  seat: number;
  /** Open ground beside it, where one walks up. */
  nearX: number; nearZ: number;
  taken: boolean;
}

const bell = (hour: number, middle: number, width: number): number => {
  const d = Math.abs(hour - middle);
  return Math.max(0, 1 - Math.min(d, 24 - d) / width);
};

/** How much a spot of this kind draws people at this hour, 0 to 1. `works`: whether it is somebody's job. */
export function spotDraw(kind: SpotKind, hour: number, works: boolean): number {
  switch (kind) {
    case 'bench': return works ? 0.35 * bell(hour, 12.5, 3) : 0.4 + 0.6 * bell(hour, 14, 7);
    case 'chat': return works ? 0.15 + 0.45 * bell(hour, 12.5, 2.5) : 0.2 + 0.6 * bell(hour, 16, 7);
    case 'cafe': return Math.max(bell(hour, 9, 2.5) * 0.8, bell(hour, 12.8, 3), bell(hour, 20, 4.5));
    case 'bus': return 0.45 + 0.55 * Math.max(bell(hour, 8, 2.5), bell(hour, 17.5, 3));
    case 'window': return works ? 0.1 : bell(hour, 14.5, 6.5);
    case 'door': return works ? 0.3 + 0.7 * bell(hour, 20, 7) : 0;
    case 'sweep': return works ? 0.8 * bell(hour, 9, 7) : 0;
  }
}

const tint = (geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry, c = new THREE.Color(color), n = flat.attributes.position.count, colors = new Float32Array(n * 3);
  if (flat !== geometry) geometry.dispose();
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const join = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const merged = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return merged;
};

const CHAIR_OUT = 0.74, CHAIR_SEAT = 0.45;

/** A round table with two chairs, left and right of it, under a parasol. */
function cafeTable(): THREE.BufferGeometry {
  const parts = [
    tint(new THREE.CylinderGeometry(0.36, 0.36, 0.035, 14).translate(0, 0.73, 0), '#d8d2c4'),
    tint(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6).translate(0, 1.2, 0), '#4b4f52'),
    tint(new THREE.CylinderGeometry(0.2, 0.24, 0.05, 10).translate(0, 0.03, 0), '#3b3e41'),
    tint(new THREE.ConeGeometry(1.35, 0.42, 8).translate(0, 2.45, 0), '#b2402f'),
    tint(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8).translate(0.14, 0.79, 0.08), '#f4f1ea'),
    tint(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8).translate(-0.12, 0.79, -0.1), '#f4f1ea'),
  ];
  for (const side of [-1, 1]) {
    const x = side * CHAIR_OUT;
    parts.push(box(0.4, 0.04, 0.4, x, CHAIR_SEAT - 0.02, 0, '#7d5a3c'), box(0.035, 0.42, 0.38, x + side * 0.2, CHAIR_SEAT + 0.24, 0, '#7d5a3c'));
    for (const lx of [-0.17, 0.17]) for (const lz of [-0.17, 0.17]) parts.push(box(0.028, CHAIR_SEAT - 0.04, 0.028, x + lx, (CHAIR_SEAT - 0.04) / 2, lz, '#3b3e41'));
  }
  return join(parts);
}

/** Faces +z, the road. */
function busShelter(): THREE.BufferGeometry {
  const frame = '#3c464d', glass = '#9fb4bb';
  return join([
    box(3.9, 0.09, 1.5, 0, 2.5, 0, frame), box(3.7, 0.03, 1.3, 0, 2.44, 0, '#e7ecec'),
    ...[-1.85, 1.85].flatMap((x) => [box(0.07, 2.45, 0.07, x, 1.23, -0.65, frame), box(0.07, 2.45, 0.07, x, 1.23, 0.5, frame)]),
    box(3.6, 1.7, 0.03, 0, 1.4, -0.66, glass), box(0.03, 1.7, 1.05, -1.86, 1.4, -0.08, glass),
    box(0.08, 1.75, 1.05, 1.86, 1.38, -0.08, '#c9562c'),
    box(2.3, 0.05, 0.36, -0.4, 0.46, -0.42, '#7d5a3c'), box(0.05, 0.44, 0.3, -1.3, 0.22, -0.42, frame), box(0.05, 0.44, 0.3, 0.5, 0.22, -0.42, frame),
    box(0.07, 2.9, 0.07, 2.5, 1.45, 0.45, frame), box(0.5, 0.5, 0.05, 2.5, 2.75, 0.45, '#1f6fb5'), box(0.3, 0.16, 0.06, 2.5, 2.75, 0.45, '#ffffff'),
  ]);
}

export function* laySpots(group: THREE.Group, city: CrowdCityMetadata, streets: readonly PavedStreet[], map: StreetMap): Generator<void, StreetSpot[]> {
  const spots: StreetSpot[] = [];
  let seed = 9001;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const add = (kind: SpotKind, x: number, z: number, yaw: number, seat: number, nearX: number, nearZ: number): boolean => {
    if (!map.open(nearX, nearZ, 0.3) || map.road(nearX, nearZ)) return false;
    spots.push({ kind, x, z, yaw, seat, nearX, nearZ, taken: false });
    return true;
  };
  /** A spot in the frame of something at (x, z) turned by `turn`: `side` to its left, `out` before it. */
  const place = (x: number, z: number, turn: number, side: number, out: number): [number, number] => [x + Math.cos(turn) * side + Math.sin(turn) * out, z - Math.sin(turn) * side + Math.cos(turn) * out];

  // 1. The benches the city put out: each has two seats and is left forwards.
  const one = new THREE.Matrix4(), root = group.matrixWorld.clone().invert(), world = new THREE.Matrix4();
  group.traverse((object) => {
    const mesh = object as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh || mesh.userData.instanceProxy) return;
    const street = mesh.name === 'StreetBenchesAndBins';
    if (!street && !mesh.geometry.userData.bench) return;
    world.multiplyMatrices(root, mesh.matrixWorld);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, one);
      const m = one.premultiply(world).elements, turn = Math.atan2(m[8], m[10]), front = street ? -1 : 1;
      for (const seat of [-0.42, 0.42]) {
        const [x, z] = place(m[12], m[14], turn, (street ? 0.75 : 0) + seat, street ? 0.02 : -0.02);
        const [nx, nz] = place(m[12], m[14], turn, (street ? 0.75 : 0) + seat, front * 1.6);
        add('bench', x, z, front < 0 ? turn + Math.PI : turn, 0.49, nx, nz);
      }
    }
  });
  yield;

  const tables: THREE.Matrix4[] = [], shelters: THREE.Matrix4[] = [];
  const stand = (list: THREE.Matrix4[], x: number, z: number, yaw: number) => list.push(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0.16, z));
  const seats = (x: number, z: number, yaw: number) => {
    stand(tables, x, z, yaw);
    map.rect(x - 0.4, x + 0.4, z - 0.4, z + 0.4, 1);
    for (const side of [-1, 1]) {
      const [sx, sz] = place(x, z, yaw, side * CHAIR_OUT, 0), [nx, nz] = place(x, z, yaw, side * CHAIR_OUT, 1.45);
      add('cafe', sx, sz, yaw - side * Math.PI / 2, CHAIR_SEAT + 0.02, nx, nz);
    }
  };

  // 2. Fronts: tables outside cafés and some shops, windows to look into, a doorman at the towers.
  for (const portal of city.portals) {
    const { x, z } = portal.position, yaw = portal.mesh.rotation.y;
    if (portal.id === 'cafe') {
      for (const side of [-4.4, -2.1, 2.1, 4.4]) {
        const [tx, tz] = place(x, z, yaw, side, 1.5);
        if (map.open(tx, tz, 1.1) && !map.road(tx, tz)) seats(tx, tz, yaw);
      }
    }
    const [dx, dz] = place(x, z, yaw, 1.35, 0.8);
    if (portal.id !== 'house') add('door', dx, dz, yaw, 0, dx, dz);
  }
  let shops = 0;
  for (const b of city.buildings) {
    if (b.kind !== 'commercial' || b.rotation === undefined || Math.hypot(b.x, b.z) > 640) continue;
    const terrace = shops++ % 9 === 4;
    for (let side = -b.width / 2 + 1.6; side < b.width / 2 - 1; side += terrace ? 2.3 : 3.7 + rand() * 4) {
      const [x, z] = place(b.x, b.z, b.rotation, side, b.depth / 2 + (terrace ? 1.45 : 1.25));
      if (!map.open(x, z, terrace ? 1 : 0.5) || map.road(x, z)) continue;
      if (terrace) seats(x, z, b.rotation);
      else add('window', x, z, b.rotation + Math.PI, 0, x, z);
    }
  }
  yield;

  // 3. Bus stops and sweepers along the main streets.
  for (const s of streets) {
    if (s.half < 6) continue;
    for (let along = s.min + 46; along < s.max - 30; along += 150) {
      for (const side of [-1, 1]) {
        const out = s.half + 1.75;
        // Towards the road.
        const yaw = s.axis === 'x' ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2;
        const on = (at: number, further: number): [number, number] => s.axis === 'x' ? [at, s.center + side * (out + further)] : [s.center + side * (out + further), at];
        const free = (px: number, pz: number, room: number) => map.open(px, pz, room) && !map.road(px, pz);
        const [hx, hz] = on(along, 0);
        if (Math.hypot(hx, hz) > 700) continue;
        for (const [at, further] of [[along - 34, 2.2], [along + 58, 1.6]]) {
          const [cx, cz] = on(at + rand() * 14, further), members = 2 + Math.floor(rand() * 3), first = rand() * 6.28;
          if (!free(cx, cz, 1.6)) continue;
          for (let k = 0; k < members; k++) {
            const angle = first + (k / members) * 6.283, r = 0.5 + members * 0.09, px = cx + Math.sin(angle) * r, pz = cz + Math.cos(angle) * r;
            add('chat', px, pz, angle + Math.PI, 0, px, pz);
          }
        }
        if (rand() < 0.35) {
          if (free(hx, hz, 1)) add('sweep', hx, hz, yaw + Math.PI / 2, 0, hx, hz);
          continue;
        }
        // Between two trees or lamps, wherever the next gap is.
        let x = 0, z = 0, fits = false;
        for (let slip = 0; slip < 10 && !fits; slip += 1.2) {
          [x, z] = on(along + side * 22 + slip, 0);
          fits = [-1.9, -0.6, 0.7, 2, 3.4].every((k) => { const [px, pz] = place(x, z, yaw, k, 0); return free(px, pz, 0.7); });
        }
        if (!fits) continue;
        stand(shelters, x, z, yaw);
        for (const seat of [-1, -0.2]) {
          const [sx, sz] = place(x, z, yaw, seat, -0.4), [nx, nz] = place(x, z, yaw, seat, 0.75);
          add('bus', sx, sz, yaw, 0.49, nx, nz);
        }
        for (const [k, o] of [[1.1, 0.15], [2.95, 0], [3.8, 0.1], [0.3, 0.75]]) {
          const [sx, sz] = place(x, z, yaw, k, o);
          add('bus', sx, sz, yaw, 0, sx, sz);
        }
        for (const k of [-1.9, -0.9, 0.1, 1.1, 1.9]) {
          const [bx, bz] = place(x, z, yaw, k, -0.6);
          map.mark(bx, bz, 1);
        }
      }
    }
  }

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 });
  for (const [name, geometry, list] of [['CafeTables', cafeTable(), tables], ['BusShelters', busShelter(), shelters]] as const) {
    if (!list.length) { geometry.dispose(); continue; }
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = name;
    list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return spots;
}

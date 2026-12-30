import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sculptor, type Coat } from './animals';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { fbm, noise2 } from './rockForms';

/** Historic buildings with real recesses, arches, turrets and block courses. */

/** Merges parts and keeps their own normals, so turned stone stays round and cut stone stays crisp. */
export function assemble(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((part) => {
    const g = part.index ? part.toNonIndexed() : part.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    g.clearGroups();
    part.dispose();
    return g;
  });
  const merged = mergeGeometries(flat)!;
  flat.forEach((g) => g.dispose());
  return merged;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function solid(parts: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(assemble(parts), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Pointed arch outline standing on y, `rise` being the height of the curved head. */
export function pointedArch(target: THREE.Path, x: number, y: number, width: number, height: number, rise = width * 0.62): void {
  const h = width / 2, spring = y + height - rise;
  target.moveTo(x - h, y);
  target.lineTo(x + h, y);
  target.lineTo(x + h, spring);
  target.bezierCurveTo(x + h, spring + rise * 0.55, x + h * 0.42, spring + rise * 0.84, x, spring + rise);
  target.bezierCurveTo(x - h * 0.42, spring + rise * 0.84, x - h, spring + rise * 0.55, x - h, spring);
  target.lineTo(x - h, y);
}

export interface ArchOpening { x: number; y: number; width: number; height: number }

/** Wall centred on x with its foot at y = 0, front face at z = 0 and arched openings cut right through. */
export function archedWall(width: number, height: number, depth: number, openings: ArchOpening[]): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(width / 2, height), new THREE.Vector2(-width / 2, height)]);
  for (const o of openings) {
    const hole = new THREE.Path();
    pointedArch(hole, o.x, o.y, o.width, o.height);
    shape.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -depth);
}

/** Raised moulding that follows an arched opening. */
function archFrame(o: ArchOpening, band: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  pointedArch(shape, o.x, o.y, o.width + band * 2, o.height + band * 1.3);
  const hole = new THREE.Path();
  pointedArch(hole, o.x, o.y, o.width, o.height);
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
}

function archPanel(o: ArchOpening, z: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  pointedArch(shape, o.x, o.y, o.width, o.height);
  return new THREE.ShapeGeometry(shape, 8).translate(0, 0, z);
}

export function lathe(profile: ReadonlyArray<readonly [number, number]>, segments: number, samples = 0): THREE.BufferGeometry {
  let points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  if (samples) points = new THREE.SplineCurve(points).getPoints(samples).map((p) => p.setX(Math.max(0.001, p.x)));
  return new THREE.LatheGeometry(points, segments);
}

const ONION: ReadonlyArray<readonly [number, number]> = [[15.4, 0], [15.8, 3], [18.4, 9], [19.5, 14.5], [18.4, 20.5], [14.6, 26], [8.6, 31], [3.4, 34.6], [1.1, 37.4], [0.2, 39]];

export interface TajMaterials { marble: THREE.Material; shade: THREE.Material; inlay: THREE.Material; gold: THREE.Material; sandstone: THREE.Material; dark: THREE.Material }

/** The mausoleum: chamfered square, double tiers of arched recesses, great portals and the onion dome. */
export function buildTajMausoleum(m: TajMaterials): THREE.Group {
  const g = new THREE.Group();
  const marble: THREE.BufferGeometry[] = [], shade: THREE.BufferGeometry[] = [], inlay: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [];
  const half = 33.5, cut = 10, height = 32, recess = 3.2;
  // The core stands back behind the arcaded faces.
  const core = new THREE.Shape();
  const r = half - recess, k = cut;
  ([[-r + k, -r], [r - k, -r], [r, -r + k], [r, r - k], [r - k, r], [-r + k, r], [-r, r - k], [-r, -r + k]] as const).forEach(([x, y], i) => (i ? core.lineTo(x, y) : core.moveTo(x, y)));
  shade.push(new THREE.ExtrudeGeometry(core, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2));
  const roof = new THREE.Shape();
  ([[-half + cut, -half], [half - cut, -half], [half, -half + cut], [half, half - cut], [half - cut, half], [-half + cut, half], [-half, half - cut], [-half, -half + cut]] as const).forEach(([x, y], i) => (i ? roof.lineTo(x, y) : roof.moveTo(x, y)));
  marble.push(new THREE.ExtrudeGeometry(roof, { depth: 1.4, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, height - 0.2, 0));

  const face = (parts: THREE.BufferGeometry[], turn: number, distance: number, into: THREE.BufferGeometry[]) => {
    for (const part of parts) into.push(part.translate(0, 0, distance).rotateY(turn));
  };
  for (let side = 0; side < 4; side++) {
    const turn = (side * Math.PI) / 2;
    const width = (half - cut) * 2;
    const small: ArchOpening[] = [-16.2, 16.2].flatMap((x) => [{ x, y: 1.2, width: 9.4, height: 13 }, { x, y: 17, width: 9.4, height: 12.4 }]);
    face([archedWall(width, height, recess, [...small, { x: 0, y: 0, width: 14, height: 27 }]), ...small.map((o) => archFrame(o, 0.5, 0.35))], turn, half, marble);
    face(small.map((o) => archPanel({ ...o, y: o.y, width: o.width * 0.5, height: o.height * 0.62 }, -recess + 0.06)), turn, half, dark);
    face(small.flatMap((o) => [box(11.6, 0.28, 0.2, o.x, o.y + o.height + 1.3, 0.12), box(0.28, o.height + 1.6, 0.2, o.x - 5.7, o.y + o.height / 2 + 0.5, 0.12), box(0.28, o.height + 1.6, 0.2, o.x + 5.7, o.y + o.height / 2 + 0.5, 0.12)]), turn, half, inlay);
    // Great portal, taller than the walls and stepped forward.
    const portal: ArchOpening = { x: 0, y: 0, width: 13.4, height: 27.5 };
    face([archedWall(21, 37, 5.6, [portal]), archFrame(portal, 0.7, 0.4), box(22, 0.9, 6.2, 0, 37.3, -2.7), ...[-10.4, 10.4].flatMap((x) => [new THREE.CylinderGeometry(0.62, 0.62, 41, 12).translate(x, 20.5, 0), new THREE.SphereGeometry(1, 12, 8).translate(x, 41.6, 0)])], turn, 36.6, marble);
    face([box(17.6, 0.5, 0.2, 0, 34.2, 0.12), box(0.5, 33.5, 0.2, -8.6, 17, 0.12), box(0.5, 33.5, 0.2, 8.6, 17, 0.12)], turn, 36.6, inlay);
    face([archPanel({ x: 0, y: 0, width: 5.2, height: 10.5 }, 0), archPanel({ x: 0, y: 13.4, width: 5.2, height: 8.6 }, 0)], turn, 30.45, dark);
    // Flower sprays in the spandrels above the arch.
    for (const x of [-5.6, 5.6]) for (let petal = 0; petal < 6; petal++) face([new THREE.SphereGeometry(0.34, 7, 5).scale(0.7, 1.7, 0.35).translate(0, 0.62, 0).rotateZ((petal / 6) * Math.PI * 2).translate(x, 29.6, 0.12)], turn, 36.6, inlay);

    const corner: ArchOpening[] = [{ x: 0, y: 1.2, width: 8.2, height: 13 }, { x: 0, y: 17, width: 8.2, height: 12.4 }];
    const reach = (half - cut / 2) * Math.SQRT2;
    face([archedWall(cut * Math.SQRT2, height, recess, corner), ...corner.map((o) => archFrame(o, 0.45, 0.3))], turn + Math.PI / 4, reach, marble);
    face(corner.map((o) => archPanel({ ...o, width: o.width * 0.5, height: o.height * 0.62 }, -recess + 0.06)), turn + Math.PI / 4, reach, dark);
    for (const along of [-1, 1]) face([new THREE.CylinderGeometry(0.42, 0.42, 38, 10).translate(along * (width / 2), 19, 0), new THREE.SphereGeometry(0.8, 10, 7).translate(along * (width / 2), 38.6, 0)], turn, half, marble);
  }
  // Drum, dome and lotus crown.
  marble.push(new THREE.CylinderGeometry(15.2, 15.6, 9, 64).translate(0, 37.5, 0));
  marble.push(new THREE.TorusGeometry(15.7, 0.5, 8, 64).rotateX(Math.PI / 2).translate(0, 42, 0));
  marble.push(lathe(ONION, 64, 40).translate(0, 42, 0));
  inlay.push(new THREE.TorusGeometry(15.45, 0.22, 6, 64).rotateX(Math.PI / 2).translate(0, 39.6, 0));
  for (let petal = 0; petal < 20; petal++) marble.push(new THREE.SphereGeometry(1, 7, 5).scale(0.75, 2.2, 0.3).translate(0, 77.3, 2.6).rotateY((petal / 20) * Math.PI * 2));
  for (const x of [-21, 21]) for (const z of [-21, 21]) {
    marble.push(lathe(ONION, 28, 22).scale(0.34, 0.34, 0.34).translate(x, 42, z), new THREE.CylinderGeometry(6.6, 7, 0.7, 8).translate(x, 41.6, z), new THREE.CylinderGeometry(6.4, 6.6, 0.8, 8).translate(x, 33.4, z));
    for (let c = 0; c < 8; c++) {
      const a = (c / 8) * Math.PI * 2 + Math.PI / 8;
      marble.push(new THREE.CylinderGeometry(0.42, 0.5, 8, 8).translate(x + Math.cos(a) * 5.4, 37.6, z + Math.sin(a) * 5.4));
    }
  }
  const crown = solid([new THREE.CylinderGeometry(0.3, 0.9, 3, 10).translate(0, 82, 0), new THREE.SphereGeometry(1.15, 14, 10).translate(0, 84, 0), new THREE.SphereGeometry(0.75, 12, 8).translate(0, 86, 0), new THREE.ConeGeometry(0.3, 4, 8).translate(0, 88.4, 0), ...[-21, 21].flatMap((x) => [-21, 21].map((z) => new THREE.ConeGeometry(0.28, 3, 8).translate(x, 56.4, z)))], m.gold);
  g.add(solid(marble, m.marble), solid(shade, m.shade), solid(inlay, m.inlay), solid(dark, m.dark), crown);
  return g;
}

/** Red sandstone gatehouse with a marble-framed portal, corner towers and a row of little domes. */
export function buildTajGate(m: TajMaterials): THREE.Group {
  const g = new THREE.Group();
  const stone: THREE.BufferGeometry[] = [box(43, 23.6, 15, 0, 11.8, 0)], marble: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [];
  for (const turn of [0, Math.PI]) {
    const wings: ArchOpening[] = [-15, 15].flatMap((x) => [{ x, y: 1, width: 6.6, height: 9 }, { x, y: 12.4, width: 6.6, height: 8.6 }]);
    const portal: ArchOpening = { x: 0, y: 0, width: 12, height: 19.5 };
    stone.push(archedWall(44, 24, 3.4, [...wings, portal]).translate(0, 0, 11).rotateY(turn), archedWall(19, 28, 4.4, [portal]).translate(0, 0, 12).rotateY(turn));
    for (const o of wings) marble.push(archFrame(o, 0.4, 0.25).translate(0, 0, 11).rotateY(turn));
    marble.push(archFrame(portal, 0.8, 0.35).translate(0, 0, 12).rotateY(turn), box(16.4, 0.6, 0.3, 0, 25.4, 12.1).rotateY(turn), box(0.6, 25, 0.3, -7.9, 12.8, 12.1).rotateY(turn), box(0.6, 25, 0.3, 7.9, 12.8, 12.1).rotateY(turn));
    dark.push(archPanel({ x: 0, y: 0, width: 7, height: 12 }, 7.56).rotateY(turn));
    for (let i = -5; i <= 5; i++) marble.push(lathe(ONION, 14, 14).scale(0.055, 0.055, 0.055).translate(i * 1.65, 28.4, 10).rotateY(turn));
  }
  for (const x of [-22, 22]) for (const z of [-10, 10]) {
    stone.push(new THREE.CylinderGeometry(2.8, 3.1, 30, 8).translate(x, 15, z), new THREE.CylinderGeometry(3.7, 3.2, 1, 8).translate(x, 30.4, z));
    for (let c = 0; c < 8; c++) stone.push(new THREE.CylinderGeometry(0.24, 0.24, 4.4, 6).translate(x + Math.cos(c * 0.785) * 2.7, 33, z + Math.sin(c * 0.785) * 2.7));
    marble.push(new THREE.CylinderGeometry(3.6, 3.8, 0.6, 8).translate(x, 35.4, z), lathe(ONION, 20, 16).scale(0.16, 0.16, 0.16).translate(x, 35.6, z));
  }
  g.add(solid(stone, m.sandstone), solid(marble, m.marble), solid(dark, m.dark));
  return g;
}

/** A Gothic river tower: arched roadway, traceried windows, corner turrets and a steep slate roof. */
export function buildTowerBridgeTower(deckTop: number, stone: THREE.Material, trim: THREE.Material, slate: THREE.Material, glass: THREE.Material, gold: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const body: THREE.BufferGeometry[] = [], pale: THREE.BufferGeometry[] = [], panes: THREE.BufferGeometry[] = [], roofs: THREE.BufferGeometry[] = [], gilt: THREE.BufferGeometry[] = [];
  const w = 24, d = 17, top = 80;
  // River pier with cutwaters up and down stream.
  body.push(box(26, 24, 24, 0, 2.4, 0));
  for (const x of [-1, 1]) body.push(new THREE.CylinderGeometry(12, 12.6, 24, 3).rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2).scale(0.8, 1, 1).translate(x * 17, 2.4, 0));
  pale.push(box(27, 1, 25, 0, 14.2, 0));
  const road: ArchOpening = { x: 0, y: 0, width: 15.4, height: 20 };
  for (const turn of [0, Math.PI]) {
    body.push(archedWall(w, top - deckTop + 2, 5, [road]).translate(0, deckTop - 2, d / 2).rotateY(turn));
    pale.push(archFrame({ ...road, y: 0 }, 1, 0.5).translate(0, deckTop - 2, d / 2).rotateY(turn));
  }
  for (const x of [-1, 1]) body.push(box(4.2, top - deckTop + 2, d - 9.8, x * (w / 2 - 2.1), (top + deckTop - 2) / 2, 0));
  body.push(box(w - 1, top - 40, d - 1, 0, (top + 40) / 2, 0));
  for (const y of [40, 53, 66, top]) pale.push(box(w + 1.1, 0.9, d + 1.1, 0, y, 0));
  // Two tiers of paired lancets on the wide faces, single ones on the flanks, and a tall traceried window between.
  const light = (o: ArchOpening, turn: number, distance: number) => {
    panes.push(archPanel(o, distance + 0.08).rotateY(turn));
    pale.push(archFrame(o, 0.42, 0.42).translate(0, 0, distance).rotateY(turn), box(o.width + 1.4, 0.45, 0.8, o.x, o.y - 0.2, distance + 0.2).rotateY(turn), box(0.22, o.height * 0.86, 0.24, o.x, o.y + o.height * 0.43, distance + 0.12).rotateY(turn), box(o.width, 0.2, 0.24, o.x, o.y + o.height * 0.5, distance + 0.12).rotateY(turn));
  };
  for (const turn of [0, Math.PI]) {
    for (const y of [42.4, 68.4]) for (const x of [-6.6, -2.2, 2.2, 6.6]) light({ x, y, width: 2.3, height: 8.2 }, turn, d / 2);
    for (const x of [-7.4, 7.4]) light({ x, y: 55.4, width: 2.3, height: 8 }, turn, d / 2);
    light({ x: 0, y: 55, width: 7.2, height: 9.6 }, turn, d / 2);
  }
  for (const turn of [Math.PI / 2, -Math.PI / 2]) for (const y of [22, 32, 42.4, 55.4, 68.4]) for (const x of [-2.5, 2.5]) light({ x, y, width: 2, height: 7.4 }, turn, w / 2);
  // Corner turrets with crocketed spires.
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const cx = (x * w) / 2, cz = (z * d) / 2;
    body.push(new THREE.CylinderGeometry(2.6, 2.8, top + 9 - 12, 8).translate(cx, (top + 9 + 12) / 2, cz));
    for (const y of [28, 40, 53, 66, top, top + 9]) pale.push(new THREE.CylinderGeometry(3.15, 2.95, 0.9, 8).translate(cx, y, cz));
    for (let i = 0; i < 8; i++) pale.push(box(0.9, 1.3, 0.4, 0, top + 10, 2.7).rotateY((i / 8) * Math.PI * 2 + Math.PI / 8).translate(cx, 0, cz));
    for (let i = 0; i < 8; i++) panes.push(archPanel({ x: 0, y: top + 2, width: 0.9, height: 5 }, 2.46).rotateY((i / 8) * Math.PI * 2 + Math.PI / 8).translate(cx, 0, cz));
    roofs.push(new THREE.ConeGeometry(2.7, 13, 8).translate(cx, top + 16, cz));
    gilt.push(new THREE.CylinderGeometry(0.1, 0.14, 2.6, 6).translate(cx, top + 23.4, cz), new THREE.SphereGeometry(0.42, 8, 6).translate(cx, top + 24.8, cz));
  }
  // Parapet, gabled dormers and the main roof with its lantern.
  for (let i = -8; i <= 8; i++) for (const z of [-1, 1]) pale.push(box(0.8, 1.5, 0.5, i * 1.15, top + 1.1, (z * (d + 0.4)) / 2));
  const roof = new THREE.CylinderGeometry(Math.SQRT1_2 * 5, Math.SQRT1_2 * 20, 19, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.74).translate(0, top + 9.8, 0);
  const crown = new THREE.ConeGeometry(Math.SQRT1_2 * 5.4, 9, 4).rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, top + 26.5, 0);
  roofs.push(roof, crown);
  pale.push(box(4.6, 2.6, 3.6, 0, top + 20.6, 0));
  gilt.push(new THREE.CylinderGeometry(0.14, 0.2, 4.4, 6).translate(0, top + 32.6, 0), new THREE.SphereGeometry(0.6, 10, 7).translate(0, top + 34.4, 0), box(1.8, 0.24, 0.24, 0, top + 33.4, 0));
  for (const [turn, distance, width] of [[0, d / 2 - 0.4, 8.4], [Math.PI, d / 2 - 0.4, 8.4], [Math.PI / 2, w / 2 - 0.4, 6.4], [-Math.PI / 2, w / 2 - 0.4, 6.4]] as const) {
    const gable = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(width / 2, 5), new THREE.Vector2(0, 11.4), new THREE.Vector2(-width / 2, 5)]);
    body.push(new THREE.ExtrudeGeometry(gable, { depth: 3.6, bevelEnabled: false }).translate(0, top, distance - 3).rotateY(turn));
    light({ x: 0, y: top + 1.4, width: 3, height: 6 }, turn, distance + 0.6);
    for (const s of [-1, 1]) roofs.push(box(0.5, Math.hypot(width / 2, 6.4) + 0.8, 4.4, 0, 0, 0).rotateZ(s * Math.atan2(width / 2, 6.4)).translate(s * (width / 4 + 0.2), top + 8.4, distance - 1.2).rotateY(turn));
    gilt.push(new THREE.ConeGeometry(0.3, 2, 6).translate(0, top + 12.6, distance).rotateY(turn));
  }
  g.add(solid(body, stone), solid(pale, trim), solid(roofs, slate), solid(gilt, gold));
  const windows = new THREE.Mesh(assemble(panes), glass);
  g.add(windows);
  return g;
}

/** High-level walkways, trussed suspension chains and their hangers, in one mesh. */
export function buildTowerBridgeSteel(deckTop: number, halfSpan: number, towerZ: number, steel: THREE.Material, white: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [], pale: THREE.BufferGeometry[] = [];
  const bar = (a: THREE.Vector3, b: THREE.Vector3, size: number, into = parts) => {
    const length = a.distanceTo(b);
    into.push(new THREE.BoxGeometry(size, length, size).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  };
  const reach = towerZ - 8.5;
  for (const x of [-7.4, 7.4]) {
    for (const y of [59.4, 63.6]) parts.push(box(3.4, 0.7, reach * 2, x, y, 0));
    pale.push(box(3.1, 0.3, reach * 2, x, 64.2, 0));
    const bays = 22;
    for (const side of [-1.6, 1.6]) for (let i = 0; i < bays; i++) {
      const z0 = -reach + (i / bays) * reach * 2, z1 = z0 + (reach * 2) / bays;
      bar(new THREE.Vector3(x + side, 59.6, z0), new THREE.Vector3(x + side, 63.5, z1), 0.26, pale);
      bar(new THREE.Vector3(x + side, 63.5, z0), new THREE.Vector3(x + side, 59.6, z1), 0.26, pale);
      bar(new THREE.Vector3(x + side, 59.6, z0), new THREE.Vector3(x + side, 63.5, z0), 0.34);
    }
  }
  for (const x of [-9.6, 9.6]) for (const dir of [-1, 1]) {
    // Each chain is a crescent truss: deep in the middle, pinned at tower and abutment.
    const from = new THREE.Vector3(x, 58, dir * (towerZ + 8.5)), to = new THREE.Vector3(x, 30, dir * (halfSpan + 6)), bays = 14;
    const at = (t: number, drop: number) => new THREE.Vector3(x, THREE.MathUtils.lerp(from.y, to.y, t) - Math.sin(Math.PI * t) * drop, THREE.MathUtils.lerp(from.z, to.z, t));
    for (let i = 0; i < bays; i++) {
      const a = i / bays, b = (i + 1) / bays;
      bar(at(a, 9), at(b, 9), 0.7); bar(at(a, 15), at(b, 15), 0.7);
      bar(at(a, 9), at(b, 15), 0.24, pale); bar(at(a, 15), at(b, 9), 0.24, pale);
      if (i) bar(at(a, 15), new THREE.Vector3(x, deckTop, at(a, 0).z), 0.18, pale);
    }
  }
  // Cross-braced parapets along the span.
  for (const x of [-8.3, 8.3]) for (let z = -halfSpan; z < halfSpan; z += 4) {
    bar(new THREE.Vector3(x, deckTop + 0.1, z), new THREE.Vector3(x, deckTop + 1.3, z + 4), 0.14, pale);
    bar(new THREE.Vector3(x, deckTop + 1.3, z), new THREE.Vector3(x, deckTop + 0.1, z + 4), 0.14, pale);
  }
  g.add(solid(parts, steel), solid(pale, white));
  return g;
}

/** Semicircular-arched bay, one of the Colosseum's eighty: piers, arch, engaged column and cornice. */
function amphitheatreBay(width: number, height: number, depth: number, opening: number): THREE.BufferGeometry[] {
  const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(width / 2, height), new THREE.Vector2(-width / 2, height)]);
  const hole = new THREE.Path(), r = opening / 2, spring = height - 2.6 - r;
  hole.moveTo(-r, 0.4); hole.lineTo(r, 0.4); hole.lineTo(r, spring); hole.absarc(0, spring, r, 0, Math.PI, false); hole.lineTo(-r, 0.4);
  shape.holes.push(hole);
  return [
    new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 7 }).translate(0, 0, -depth),
    new THREE.CylinderGeometry(0.42, 0.5, height - 2, 8).translate(-width / 2, (height - 2) / 2, 0.12),
    box(1.3, 0.6, 1, -width / 2, height - 2, 0.2),
    box(width + 0.1, 0.7, 1.1, 0, height - 0.5, 0.35),
  ];
}

/** The Colosseum: ruined outer ring, complete inner arcades, raked stands and the corridors under the arena. */
export function buildColosseum(travertine: THREE.Material, brick: THREE.Material, rx: number, rz: number): THREE.Group {
  const g = new THREE.Group();
  const stone: THREE.BufferGeometry[] = [], core: THREE.BufferGeometry[] = [];
  const bays = 64;
  const place = (parts: THREE.BufferGeometry[], i: number, scale: number, y: number, into: THREE.BufferGeometry[]) => {
    const a = ((i + 0.5) / bays) * Math.PI * 2, x = Math.cos(a) * rx * scale, z = Math.sin(a) * rz * scale;
    const yaw = Math.atan2(Math.cos(a) * rz, Math.sin(a) * rx);
    for (const part of parts) into.push(part.rotateY(yaw).translate(x, y, z));
  };
  const span = (i: number, scale: number) => {
    const p = (k: number) => [Math.cos((k / bays) * Math.PI * 2) * rx * scale, Math.sin((k / bays) * Math.PI * 2) * rz * scale];
    const [ax, az] = p(i), [bx, bz] = p(i + 1);
    return Math.hypot(ax - bx, az - bz) + 0.12;
  };
  for (let i = 0; i < bays; i++) {
    // The outer ring stands on the north side only and steps down at both broken ends.
    const from = Math.min(Math.abs(i - 14), Math.abs(i - 14 - bays), Math.abs(i - 14 + bays)), standing = from > 18 ? 0 : from > 17 ? 1 : from > 16 ? 2 : from > 15 ? 3 : 4;
    for (let storey = 0; storey < standing; storey++) {
      const w = span(i, 1);
      if (storey < 3) place(amphitheatreBay(w, 11.6, 3.4, w * 0.56), i, 1, storey * 11.6, stone);
      else place([box(w, 11.8, 2.8, 0, 5.9, -1.4), box(w + 0.1, 1, 1.4, 0, 11.6, 0.3), box(0.8, 10.6, 0.4, -w / 2, 5.4, 0.12), ...(i % 2 ? [box(1.7, 2.2, 0.3, 0, 5.4, 0.02)] : [])], i, 1, 34.8, stone);
    }
    const w = span(i, 0.88), worn = Math.sin(i * 2.7) + Math.sin(i * 0.9 + 1);
    place(amphitheatreBay(w, 11.6, 3, w * 0.56), i, 0.88, 0, stone);
    if (worn > -1.4) place(amphitheatreBay(w, 11.6, 3, w * 0.56), i, 0.88, 11.6, stone);
    else place([box(w * 0.4, 5 + (i % 3) * 1.6, 3, -w * 0.3, 2.6, -1.5)], i, 0.88, 11.6, core);
    // Radial walls carry the stands and show as broken teeth where the seats have gone.
    const teeth = 13 + (i % 4) * 2.2 + (standing ? 5 : 0);
    place([box(1.3, teeth, rx * 0.15, w / 2, teeth / 2, -rx * 0.09)], i, 0.86, 0, core);
  }
  const rake: Array<[number, number]> = [];
  for (let step = 0; step <= 15; step++) rake.push([0.52 + step * 0.0195, 4 + step * 1.28], [0.52 + (step + 1) * 0.0195, 4 + step * 1.28]);
  const stands = new THREE.LatheGeometry([new THREE.Vector2(0.52 * rx, 0), ...rake.map(([r, y]) => new THREE.Vector2(r * rx, y))], 128);
  const p = stands.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const wear = noise2(p.getX(i) * 0.09, p.getZ(i) * 0.09, 77);
    p.setXYZ(i, p.getX(i), Math.max(0, p.getY(i) - (p.getY(i) > 7 ? Math.max(0, wear) * 5 : 0)), p.getZ(i) * (rz / rx));
  }
  stands.computeVertexNormals();
  core.push(stands);
  // Partial arena deck over the walls of the hypogeum.
  stone.push(new THREE.CylinderGeometry(rx * 0.52, rx * 0.52, 0.5, 48, 1, false, -Math.PI / 2 - 0.9, 1.8).scale(1, 1, rz / rx).translate(0, 3.2, 0));
  for (let wall = -4; wall <= 4; wall++) {
    const reach = rx * 0.5 * Math.sqrt(Math.max(0, 1 - (wall / 5) ** 2)) * 2;
    core.push(box(reach, 2.9, 0.9, 0, 1.45, wall * rz * 0.095));
  }
  for (let cross = -6; cross <= 6; cross++) core.push(box(0.8, 2.4, rz * 0.7 * Math.sqrt(1 - (cross / 8) ** 2), cross * rx * 0.07, 1.2, 0));
  g.add(solid(stone, travertine), solid(core, brick));
  return g;
}

/** Limestone blocks course by course, with treads you could climb, over a hidden core. */
export function buildPyramid(base: number, height: number, seed: number, options: { truncated?: boolean; casing?: boolean } = {}): THREE.BufferGeometry {
  const courses = Math.round(THREE.MathUtils.clamp(height / 2, 16, 64)), rise = height / courses;
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [];
  const stone = new THREE.Color(), pale = new THREE.Color('#efe6d2');
  const last = options.truncated ? courses - Math.max(1, Math.round(courses * 0.045)) : courses;
  const width = (c: number) => (base / 2) * (1 - c / courses);
  const chance = (a: number, b: number, d: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + d * 74.7 + seed * 19.3) * 43758.5453; return s - Math.floor(s); };
  const quad = (turn: number, pts: ReadonlyArray<readonly [number, number, number]>, n: readonly [number, number, number], tint: THREE.Color) => {
    const cos = Math.cos(turn), sin = Math.sin(turn);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z] = pts[i];
      position.push(x * cos + z * sin, y, -x * sin + z * cos);
      normal.push(n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos);
      uv.push(x / 9, (y + z * 0.4) / 9);
      color.push(tint.r, tint.g, tint.b);
    }
  };
  for (let c = 0; c < last; c++) for (let side = 0; side < 4; side++) {
    const turn = (side * Math.PI) / 2, w = width(c), next = width(c + 1), y0 = c * rise, y1 = y0 + rise;
    const blocks = Math.max(1, Math.round((w * 2) / (base > 80 ? 5.6 : 3.4)));
    let x0 = -w;
    for (let b = 0; b < blocks; b++) {
      const x1 = b === blocks - 1 ? w : -w + ((b + 1 + (chance(c, b, side) - 0.5) * 0.5) / blocks) * w * 2;
      const mid = (x0 + x1) / 2, band = c / courses, ragged = 0.76 + noise2(mid * 0.09 + side * 40, seed, 3) * 0.06;
      if (options.casing && band > ragged) {
        const out = 1.5, slope = 1 / Math.hypot(1, (w - next) / rise);
        stone.copy(pale).multiplyScalar(0.9 + chance(c, b, side + 9) * 0.12);
        const squeeze = next / Math.max(0.001, w);
        quad(turn, [[x0, y0, w + out], [x1, y0, w + out], [x1 * squeeze, y1, next + out], [x0 * squeeze, y1, next + out]], [0, Math.sqrt(1 - slope * slope), slope], stone);
        quad(turn, [[x0, y0, w - 1], [x1, y0, w - 1], [x1, y0, w + out], [x0, y0, w + out]], [0, -1, 0], stone);
      } else {
        const wear = chance(c, b, side + 5), nibble = wear > 0.93 ? rise * 0.7 : 0, out = (chance(c, b, side + 2) - 0.5) * rise * 0.34 - nibble;
        const shade = 0.78 + chance(c, b, side + 7) * 0.26, warm = chance(c, 0, 3) * 0.05;
        stone.setRGB(0.73 * shade + warm, 0.56 * shade + warm * 0.7, 0.36 * shade);
        const yt = y1 + (chance(c, b, side + 4) - 0.5) * rise * 0.1;
        quad(turn, [[x0, y0, w + out], [x1, y0, w + out], [x1, yt, w + out - rise * 0.05], [x0, yt, w + out - rise * 0.05]], [0, 0.05, 0.998], stone);
        stone.multiplyScalar(1.12);
        quad(turn, [[x0, yt, w + out - rise * 0.05], [x1, yt, w + out - rise * 0.05], [x1, yt, next - rise], [x0, yt, next - rise]], [0, 1, 0], stone);
      }
      x0 = x1;
    }
    // Core seen through chipped joints.
    stone.setRGB(0.3, 0.22, 0.13);
    quad(turn, [[-w + rise, y0, w - rise * 0.9], [w - rise, y0, w - rise * 0.9], [w - rise, y1, w - rise * 0.9], [-w + rise, y1, w - rise * 0.9]], [0, 0, 1], stone);
  }
  const lid = width(last) + 0.2, y = last * rise;
  stone.setRGB(0.76, 0.6, 0.4);
  if (lid > 0.4) quad(0, [[-lid, y, lid], [lid, y, lid], [lid, y, -lid], [-lid, y, -lid]], [0, 1, 0], stone);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** The Great Sphinx: weather-banded lion body, long paws and a head in the striped nemes cloth. */
export function buildSphinx(): THREE.BufferGeometry {
  const rock: Coat = (part, x, y, z, _along, up) => {
    const band = Math.sin(y * 2.3 + fbm(x * 0.1, z * 0.1, 5) * 3), k = 0.92 + band * 0.07 + fbm(x * 0.4 + y, z * 0.4, 8) * 0.12;
    if (part === 'eye') return [0.4, 0.31, 0.21];
    if (part === 'mane') return Math.sin(y * 7.5) > 0.1 ? [k * 0.96, k * 0.82, k * 0.6] : [k * 0.8, k * 0.66, k * 0.46];
    if (part === 'limb' && y < 4.4) return Math.sin(z * 4) * Math.sin(y * 5) > 0.75 ? [0.72, 0.6, 0.43] : [k * 0.95, k * 0.82, k * 0.62];
    return [k * 0.98, k * (up > 0.6 ? 0.86 : 0.8), k * 0.58];
  };
  const add = new Sculptor(rock);
  add.sweep('body', [[-33, 4, 0.5, 0.5], [-31, 5, 6, 5], [-22, 6.6, 8, 6.6], [-6, 6.6, 7, 6.4], [8, 7.2, 7, 7], [15, 8, 6.6, 7], [18.4, 7.4, 4.6, 5.4], [19.4, 6.6, 0.5, 0.5]], 40, 28);
  add.sweep('neck', [[10, 9, 5, 5], [12.4, 13, 4.6, 4], [13.6, 16.4, 3.4, 3.4]], 8, 18);
  for (const side of [-1, 1]) {
    add.blob('body', side * 6.8, 4.8, -21, 3.6, 5, 8.6, undefined, 18);
    add.sweep('limb', [[-25, 1.6, 2, 1.7], [-16, 1.6, 2.3, 1.7], [-11, 1.3, 1.8, 1.4], [-10, 1, 0.2, 0.2]], 10, 12, side * 9);
    add.sweep('limb', [[12, 3, 2.6, 3], [22, 2.6, 2.5, 2.6], [36, 2.3, 2.5, 2.3], [41, 2.1, 2.7, 2.1], [44, 1.6, 2.2, 1.5], [44.8, 1.2, 0.2, 0.2]], 18, 14, side * 4.8);
    for (const toe of [-1.3, 0, 1.3]) add.blob('limb', side * 4.8 + toe, 1.1, 44, 0.75, 0.95, 1.2, undefined, 8);
    // Lappets of the head cloth beside the face.
    add.sweep('mane', [[15.4, 10.4, 1.5, 0.6], [15.2, 13, 1.9, 1], [14.8, 16.6, 1.8, 1.5], [14.4, 19, 1, 1]], 14, 12, side * 3.9);
    add.blob('eye', side * 1.25, 17.5, 18.05, 0.55, 0.26, 0.3, undefined, 8);
    add.blob('head', side * 1.25, 18.15, 18, 0.85, 0.2, 0.42, undefined, 8);
    add.blob('head', side * 3, 17, 16.4, 0.3, 0.95, 0.55, undefined, 8);
  }
  add.sweep('mane', [[13, 13.4, 4.7, 2.4], [13.4, 16.4, 4.8, 3.2], [13.8, 19, 4.1, 3.4], [14, 20.8, 2.6, 2.6], [14, 21.4, 0.3, 0.3]], 24, 22);
  add.blob('head', 0, 16.6, 15.9, 2.75, 3.4, 2.45, undefined, 22);
  add.blob('head', 0, 16.5, 18.2, 0.5, 0.55, 0.35, undefined, 8);
  add.blob('eye', 0, 15.2, 18.05, 1, 0.16, 0.26, undefined, 8);
  add.blob('head', 0, 14.9, 17.9, 0.85, 0.24, 0.36, undefined, 8);
  add.sweep('body', [[26, 0, 1.5, 0.25], [26, 5.6, 1.5, 0.25], [26, 6.2, 0.9, 0.2], [26, 6.4, 0.1, 0.1]], 8, 4);
  return add.finish();
}

export function limestone(textures: ProceduralTextureBundle, color = '#ffffff'): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.5, 0.5), color, vertexColors: true, roughness: 0.94, metalness: 0 });
}

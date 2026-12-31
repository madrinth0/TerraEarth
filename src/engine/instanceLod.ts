import * as THREE from 'three';
import { BUILDING_PROXY_LAYER } from './cityArchitecture';
import { detailBudget } from './qualityGovernor';
import { BATCH_SOURCE_LAYER } from './staticBatcher';

/**
 * Per-instance culling and level of detail for InstancedMesh.
 *
 * Three.js culls an InstancedMesh as a whole, so the game's pools (crowds, wildlife, props, VFX
 * debris) used to push every instance through the vertex shader for each eye, parked ones
 * included. A managed mesh keeps its full matrix buffer for gameplay code, but moves to a hidden
 * layer; compacted child meshes draw only what is alive, in range and in front of the viewer.
 */
export const INSTANCE_SOURCE_LAYER = 5;

export interface InstanceLodOptions {
  /** Instances farther than this are not drawn. */
  maxDistance?: number;
  /** Beyond this distance the simplified geometry is used. */
  lodDistance?: number;
  /** Matrices never change after registration. */
  static?: boolean;
}

interface Level {
  mesh: THREE.InstancedMesh;
  used: number;
}

const HIDDEN_Y = -380;
const simplified = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry | null>();

/** Vertex-cluster decimation; returns null when it would not save at least 40% of triangles. */
export function simplifyGeometry(source: THREE.BufferGeometry, resolution = 16, least = 540): THREE.BufferGeometry | null {
  const position = source.attributes.position;
  const normal = source.attributes.normal;
  if (!position || !normal || source.groups.length > 1 || source.morphAttributes.position) return null;
  const index = source.index;
  const corners = index ? index.count : position.count;
  if (corners < least) return null;
  if (!source.boundingBox) source.computeBoundingBox();
  const box = source.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  const step = Math.max(size.x, size.y, size.z) / resolution;
  if (!(step > 0)) return null;

  const extra = Object.keys(source.attributes).filter((name) => name !== 'position' && name !== 'normal');
  const clusterOf = new Uint32Array(position.count);
  const clusters = new Map<string, number>();
  const sums: number[] = [];
  const first: number[] = [];
  // Corners that meet must move together, or the skin tears: position is pooled per cell, shading per side.
  const cells = new Map<string, number>();
  const cellOf: number[] = [];
  const middle: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    // Dominant normal direction keeps thin shells and hard edges from collapsing together.
    const side = ax > ay && ax > az ? (nx > 0 ? 0 : 1) : ay > az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const place = `${Math.round((x - box.min.x) / step)},${Math.round((y - box.min.y) / step)},${Math.round((z - box.min.z) / step)}`;
    let cell = cells.get(place);
    if (cell === undefined) {
      cells.set(place, (cell = middle.length / 4));
      middle.push(0, 0, 0, 0);
    }
    middle[cell * 4] += x;
    middle[cell * 4 + 1] += y;
    middle[cell * 4 + 2] += z;
    middle[cell * 4 + 3]++;
    let key = `${place},${side}`;
    const color = source.attributes.color;
    if (color) key += `,${Math.round(color.getX(i) * 5)},${Math.round(color.getY(i) * 5)},${Math.round(color.getZ(i) * 5)}`;
    let id = clusters.get(key);
    if (id === undefined) {
      id = first.length;
      clusters.set(key, id);
      first.push(i);
      cellOf.push(cell);
      sums.push(0, 0, 0);
    }
    clusterOf[i] = id;
    const o = id * 3;
    sums[o] += nx;
    sums[o + 1] += ny;
    sums[o + 2] += nz;
  }
  const triangles: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < corners; i += 3) {
    const a = clusterOf[index ? index.getX(i) : i];
    const b = clusterOf[index ? index.getX(i + 1) : i + 1];
    const c = clusterOf[index ? index.getX(i + 2) : i + 2];
    if (cellOf[a] === cellOf[b] || cellOf[b] === cellOf[c] || cellOf[a] === cellOf[c]) continue;
    const key = a < b && a < c ? `${a},${b},${c}` : b < c ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push(a, b, c);
  }
  if (triangles.length < 36 || triangles.length > corners * 0.6) return null;
  const n = first.length;
  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = i * 3, m = cellOf[i] * 4;
    const l = Math.hypot(sums[o], sums[o + 1], sums[o + 2]) || 1;
    for (let k = 0; k < 3; k++) {
      positions[o + k] = middle[m + k] / middle[m + 3];
      normals[o + k] = sums[o + k] / l;
    }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  result.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  for (const name of extra) {
    const attribute = source.attributes[name];
    const itemSize = attribute.itemSize;
    const data = new Float32Array(n * itemSize);
    for (let i = 0; i < n; i++) for (let k = 0; k < itemSize; k++) data[i * itemSize + k] = attribute.getComponent(first[i], k);
    result.setAttribute(name, new THREE.BufferAttribute(data, itemSize));
  }
  result.setIndex(triangles);
  return result;
}

const _viewer = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _inverse = new THREE.Matrix4();

/** What the viewer (both eyes) can see, as four planes through the viewer facing inwards. */
const view = {
  at: new THREE.Vector3(),
  forward: new THREE.Vector3(),
  up: new THREE.Vector3(),
  sides: Array.from({ length: 4 }, () => new THREE.Vector3()),
  /** Shadows are redrawn this frame, and what stands behind the viewer still casts them. */
  whole: false,
};
/** Turned by less than this, and moved by less than SLACK metres, nothing has to be sorted again. */
const TURN = Math.cos(THREE.MathUtils.degToRad(3));
const SLACK = 2;
/** The turn above, plus the pose a headset predicts being a frame ahead of the one seen here. */
const MARGIN = THREE.MathUtils.degToRad(8);
const _sides = Array.from({ length: 4 }, () => new THREE.Vector3());

/** For pools that place themselves. Reads last frame's view, hence the allowance that grows with distance. */
export function inView(x: number, y: number, z: number, radius: number): boolean {
  const dx = x - view.at.x, dy = y - view.at.y, dz = z - view.at.z;
  const out = -radius - 0.1 * Math.sqrt(dx * dx + dy * dy + dz * dz), { sides } = view;
  for (let i = 0; i < sides.length; i++) if (dx * sides[i].x + dy * sides[i].y + dz * sides[i].z <= out) return false;
  return true;
}

class ManagedInstances {
  private readonly levels: Level[] = [];
  private readonly radius: number;
  private version = -1;
  private lastCount = -1;
  private lastScale = 1;
  private readonly lastViewer = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastForward = new THREE.Vector3();
  private readonly lastUp = new THREE.Vector3();
  private lastWhole = false;
  private attached = false;

  constructor(readonly source: THREE.InstancedMesh, private readonly options: InstanceLodOptions) {
    const geometry = source.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const sphere = geometry.boundingSphere!;
    this.radius = sphere.center.length() + sphere.radius;
    source.layers.set(INSTANCE_SOURCE_LAYER);
    this.addLevel(geometry);
    if (options.lodDistance !== undefined) {
      let low = simplified.get(geometry);
      if (low === undefined) {
        low = (geometry.userData.lod as THREE.BufferGeometry | undefined) ?? simplifyGeometry(geometry);
        simplified.set(geometry, low);
      }
      if (low) this.addLevel(low);
    }
  }

  private addLevel(geometry: THREE.BufferGeometry): void {
    const capacity = this.source.instanceMatrix.count;
    const mesh = new THREE.InstancedMesh(geometry, this.source.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = this.source.name;
    mesh.frustumCulled = false;
    mesh.castShadow = this.source.castShadow && this.levels.length === 0;
    mesh.receiveShadow = this.source.receiveShadow;
    mesh.renderOrder = this.source.renderOrder;
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => {};
    mesh.userData.instanceProxy = true;
    mesh.count = 0;
    mesh.visible = false;
    this.source.add(mesh);
    this.levels.push({ mesh, used: 0 });
  }

  /** Returns false once the source has left the scene. */
  update(): boolean {
    const source = this.source;
    let root: THREE.Object3D = source;
    let visible = source.visible;
    while (root.parent) {
      root = root.parent;
      visible &&= root.visible;
    }
    if (!(root as THREE.Scene).isScene) return !this.attached;
    this.attached = true;
    if (!visible) return true;

    _inverse.copy(source.matrixWorld).invert();
    _viewer.copy(view.at).applyMatrix4(_inverse);
    _forward.copy(view.forward).transformDirection(_inverse);
    _up.copy(view.up).transformDirection(_inverse);
    const matrix = source.instanceMatrix;
    const version = matrix.version + (source.instanceColor?.version ?? 0);
    if (
      version === this.version &&
      source.count === this.lastCount &&
      detailBudget.scale === this.lastScale &&
      view.whole === this.lastWhole &&
      this.lastViewer.distanceToSquared(_viewer) < SLACK * SLACK &&
      this.lastForward.dot(_forward) > TURN &&
      this.lastUp.dot(_up) > TURN
    ) return true;
    this.version = version;
    this.lastCount = source.count;
    this.lastScale = detailBudget.scale;
    this.lastViewer.copy(_viewer);
    this.lastForward.copy(_forward);
    this.lastUp.copy(_up);
    this.lastWhole = view.whole;
    for (let k = 0; k < 4; k++) _sides[k].copy(view.sides[k]).transformDirection(_inverse);
    const [a, b, c, d] = _sides;

    const data = matrix.array as Float32Array;
    const colors = source.instanceColor?.array as Float32Array | undefined;
    const max = Math.min(this.options.maxDistance ?? 900, source.geometry.userData.vanish ?? Infinity) * detailBudget.scale;
    const lod = (this.options.lodDistance ?? Infinity) * detailBudget.scale;
    const levels = this.levels;
    for (const level of levels) {
      level.used = 0;
      if (colors && !level.mesh.instanceColor) {
        level.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(matrix.count * 3), 3);
        level.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      }
    }
    for (let i = 0, o = 0; i < source.count; i++, o += 16) {
      const y = data[o + 13];
      if (y < HIDDEN_Y) continue;
      const scale = Math.abs(data[o]) + Math.abs(data[o + 1]) + Math.abs(data[o + 2]);
      if (scale < 1e-4) continue;
      const dx = data[o + 12] - _viewer.x, dy = y - _viewer.y, dz = data[o + 14] - _viewer.z;
      const reach = this.radius * scale * 1.8;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (distance - reach > max) continue;
      if (!view.whole) {
        const out = -reach - SLACK;
        if (dx * a.x + dy * a.y + dz * a.z < out || dx * b.x + dy * b.y + dz * b.z < out || dx * c.x + dy * c.y + dz * c.z < out || dx * d.x + dy * d.y + dz * d.z < out) continue;
      }
      const level = distance > lod && levels.length > 1 ? levels[1] : levels[0];
      const at = level.used++;
      const target = level.mesh.instanceMatrix.array as Float32Array;
      for (let k = 0; k < 16; k++) target[at * 16 + k] = data[o + k];
      if (colors) {
        const tint = level.mesh.instanceColor!.array as Float32Array;
        tint[at * 3] = colors[i * 3];
        tint[at * 3 + 1] = colors[i * 3 + 1];
        tint[at * 3 + 2] = colors[i * 3 + 2];
      }
    }
    for (const { mesh, used } of levels) {
      mesh.count = used;
      mesh.visible = used > 0;
      mesh.material = source.material;
      if (!used) continue;
      const attribute = mesh.instanceMatrix;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, used * 16);
      attribute.needsUpdate = true;
      if (mesh.instanceColor && colors) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, used * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    }
    return true;
  }

  dispose(): void {
    for (const { mesh } of this.levels) {
      mesh.removeFromParent();
      mesh.dispose();
    }
  }
}

const managed = new Map<THREE.InstancedMesh, ManagedInstances>();

export function manageInstances(mesh: THREE.InstancedMesh, options: InstanceLodOptions = {}): void {
  if (managed.has(mesh) || mesh.userData.instanceProxy || mesh.userData.placesItself || mesh.morphTexture) return;
  managed.set(mesh, new ManagedInstances(mesh, options));
}

/** Registers every InstancedMesh under a root that is worth managing. */
export function manageInstancesIn(root: THREE.Object3D, options: InstanceLodOptions = {}): void {
  const found: THREE.InstancedMesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.InstancedMesh;
    if (mesh.isInstancedMesh && !mesh.userData.instanceProxy && mesh.layers.mask === 1 && mesh.instanceMatrix.count > 1) found.push(mesh);
  });
  // `userData.reach`: things meant to be seen from afar, always in full detail.
  for (const mesh of found) manageInstances(mesh, mesh.userData.reach ? { ...options, maxDistance: mesh.userData.reach, lodDistance: undefined } : options);
}

export function updateManagedInstances(camera: THREE.PerspectiveCamera, shadows = false): void {
  const { elements: p } = camera.projectionMatrix;
  const m = camera.matrixWorld;
  view.whole = shadows;
  view.at.setFromMatrixPosition(m);
  view.forward.set(0, 0, -1).transformDirection(m);
  view.up.set(0, 1, 0).transformDirection(m);
  // Edges of the picture as angles from straight ahead; a headset's differ left and right, up and down.
  [(1 + p[8]) / p[0], (1 - p[8]) / p[0], (1 + p[9]) / p[5], (1 - p[9]) / p[5]].forEach((slope, k) => {
    const angle = Math.min(Math.atan(slope) + MARGIN, 1.5), along = Math.cos(angle), ahead = -Math.sin(angle);
    // The plane at the right edge faces left, and so on.
    view.sides[k].set(k === 0 ? -along : k === 1 ? along : 0, k === 2 ? -along : k === 3 ? along : 0, ahead).transformDirection(m);
  });
  for (const [mesh, entry] of managed) {
    if (entry.update()) continue;
    entry.dispose();
    managed.delete(mesh);
  }
}

/** Raycaster that also sees the undrawn sources behind managed instances and batched buildings. */
export function createWorldRaycaster(): THREE.Raycaster {
  const raycaster = new THREE.Raycaster();
  raycaster.layers.enable(INSTANCE_SOURCE_LAYER);
  raycaster.layers.enable(BUILDING_PROXY_LAYER);
  raycaster.layers.enable(BATCH_SOURCE_LAYER);
  return raycaster;
}

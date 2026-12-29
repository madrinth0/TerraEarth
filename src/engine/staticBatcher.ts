import * as THREE from 'three';
import { REFLECTION_LAYER } from './planarReflection';

/** Meshes replaced by a batch live here: undrawn, but still raycast and driven by game logic. */
export const BATCH_SOURCE_LAYER = 8;

interface Source {
  mesh: THREE.Mesh;
  matrix: Float32Array;
  visible: boolean;
  key: string;
  batch: Batch | null;
  mirrored: boolean;
}

interface Batch {
  key: string;
  mesh: THREE.Mesh;
  sources: Source[];
}

/** Materials that would render identically share a key, even when they are separate objects. */
function materialKey(material: THREE.Material): string {
  const m = material as THREE.MeshStandardMaterial;
  return [
    m.type, m.color?.getHex(), m.roughness, m.metalness, m.emissive?.getHex(), m.emissiveIntensity, m.map?.uuid, m.normalMap?.uuid,
    m.normalScale?.x, m.roughnessMap?.uuid, m.emissiveMap?.uuid, m.side, m.flatShading, m.vertexColors, m.wireframe, m.polygonOffsetFactor,
    m.envMapIntensity, m.toneMapped, material.customProgramCacheKey(), material.userData.tfVariant, m.visible,
  ].join('|');
}

/**
 * Collapses the hundreds of small meshes that make up landmarks and venues into a few draws.
 *
 * Nothing has to be declared static. Objects are watched for a moment, those that hold still are
 * merged by material and area, and the originals keep being compared with their merged pose. If
 * one later moves, hides or changes colour it leaves its batch and is drawn on its own again.
 */
export class StaticBatcher {
  private readonly sources: Source[] = [];
  private batches: Batch[] = [];
  private settle = 0;
  private phase = 0;
  private built = false;
  private readonly origin = new THREE.Matrix4();
  private readonly group = new THREE.Group();

  constructor(private readonly root: THREE.Object3D, private readonly cellSize = 260, private readonly watchSeconds = 0.8) {
    this.group.name = 'StaticBatches';
    this.group.userData.nonDestructibleBuilding = true;
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
      const material = mesh.material;
      if (Array.isArray(material) || material.transparent || (material as THREE.ShaderMaterial).isShaderMaterial) return;
      if ((mesh.layers.mask & 1) === 0 || mesh.name.startsWith('City') || mesh.name === 'UnifiedCityTerrainTiles') return;
      const position = mesh.geometry.attributes.position;
      if (!position || position.count > 12000 || mesh.geometry.morphAttributes.position || mesh.renderOrder !== 0) return;
      this.sources.push({ mesh, matrix: new Float32Array(16), visible: true, key: '', batch: null, mirrored: false });
    });
    this.snapshot();
  }

  private shown(object: THREE.Object3D): boolean {
    for (let node: THREE.Object3D | null = object; node; node = node.parent) {
      if (!node.visible) return false;
      if (node === this.root) return true;
    }
    return false;
  }

  private snapshot(): void {
    this.root.updateMatrixWorld(true);
    for (const source of this.sources) {
      source.matrix.set(source.mesh.matrixWorld.elements);
      source.visible = this.shown(source.mesh);
      source.key = materialKey(source.mesh.material as THREE.Material);
    }
  }

  private changed(source: Source, checkMaterial: boolean): boolean {
    const now = source.mesh.matrixWorld.elements;
    const then = source.matrix;
    for (let i = 0; i < 16; i++) if (Math.abs(now[i] - then[i]) > 1e-3) return true;
    if (this.shown(source.mesh) !== source.visible) return true;
    return checkMaterial && materialKey(source.mesh.material as THREE.Material) !== source.key;
  }

  /** Call once per frame after world matrices are current. */
  update(dt: number): void {
    this.settle += dt;
    if (!this.built) {
      for (let i = this.sources.length - 1; i >= 0; i--) if (this.changed(this.sources[i], true)) this.sources.splice(i, 1);
      if (this.settle >= this.watchSeconds) this.build();
      return;
    }
    const dirty = new Set<Batch>();
    // Comparing materials is the slow part, so each source gets it once every 64 frames.
    this.phase = (this.phase + 1) & 63;
    for (let i = this.sources.length - 1; i >= 0; i--) {
      const source = this.sources[i];
      if (!source.batch || !this.changed(source, (i & 63) === this.phase)) continue;
      dirty.add(source.batch);
      source.batch.sources.splice(source.batch.sources.indexOf(source), 1);
      this.release(source);
      this.sources.splice(i, 1);
    }
    for (const batch of dirty) this.rebuild(batch);
  }

  private release(source: Source): void {
    source.batch = null;
    source.mesh.layers.disable(BATCH_SOURCE_LAYER);
    source.mesh.layers.enable(0);
    if (source.mirrored) source.mesh.layers.enable(REFLECTION_LAYER);
  }

  private build(): void {
    this.built = true;
    this.settle = 0;
    this.origin.copy(this.root.matrixWorld).invert();
    const buckets = new Map<string, Source[]>();
    const point = new THREE.Vector3();
    for (const source of this.sources) {
      if (!source.visible) continue;
      const { mesh } = source;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      point.copy(mesh.geometry.boundingSphere!.center).applyMatrix4(mesh.matrixWorld).applyMatrix4(this.origin);
      const attributes = Object.keys(mesh.geometry.attributes).sort().join(',');
      const key = `${source.key}#${attributes}#${mesh.castShadow}#${mesh.receiveShadow}#${mesh.layers.mask}#${Math.round(point.x / this.cellSize)},${Math.round(point.z / this.cellSize)}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(source);
      else buckets.set(key, [source]);
    }
    for (const [key, sources] of buckets) {
      if (sources.length < 2) continue;
      const template = sources[0].mesh;
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), template.material);
      mesh.name = 'StaticBatch';
      mesh.castShadow = template.castShadow;
      mesh.receiveShadow = template.receiveShadow;
      mesh.layers.mask = template.layers.mask;
      mesh.matrixAutoUpdate = false;
      mesh.raycast = () => {};
      const batch: Batch = { key, mesh, sources };
      for (const source of sources) {
        source.batch = batch;
        source.mirrored = source.mesh.layers.isEnabled(REFLECTION_LAYER);
        source.mesh.layers.disable(0);
        source.mesh.layers.disable(REFLECTION_LAYER);
        source.mesh.layers.enable(BATCH_SOURCE_LAYER);
      }
      this.batches.push(batch);
      this.group.add(mesh);
      this.rebuild(batch);
    }
    this.root.add(this.group);
  }

  private rebuild(batch: Batch): void {
    batch.mesh.geometry.dispose();
    if (!batch.sources.length) {
      batch.mesh.removeFromParent();
      this.batches = this.batches.filter((other) => other !== batch);
      return;
    }
    let vertices = 0, indices = 0;
    for (const { mesh } of batch.sources) {
      vertices += mesh.geometry.attributes.position.count;
      indices += mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count;
    }
    const geometry = new THREE.BufferGeometry();
    const names = Object.keys(batch.sources[0].mesh.geometry.attributes);
    const matrix = new THREE.Matrix4();
    const normalMatrix = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    for (const name of names) {
      const size = batch.sources[0].mesh.geometry.attributes[name].itemSize;
      const array = new Float32Array(vertices * size);
      let at = 0;
      for (const { mesh } of batch.sources) {
        const attribute = mesh.geometry.attributes[name];
        matrix.multiplyMatrices(this.origin, mesh.matrixWorld);
        normalMatrix.getNormalMatrix(matrix);
        for (let i = 0; i < attribute.count; i++, at += size) {
          if (name === 'position' || name === 'normal') {
            v.fromBufferAttribute(attribute, i);
            if (name === 'position') v.applyMatrix4(matrix);
            else v.applyNormalMatrix(normalMatrix);
            array[at] = v.x;
            array[at + 1] = v.y;
            array[at + 2] = v.z;
          } else for (let c = 0; c < size; c++) array[at + c] = attribute.getComponent(i, c);
        }
      }
      geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    let base = 0, cursor = 0;
    for (const { mesh } of batch.sources) {
      const source = mesh.geometry.index;
      const count = source?.count ?? mesh.geometry.attributes.position.count;
      const mirrored = mesh.matrixWorld.determinant() < 0;
      for (let i = 0; i < count; i += 3) {
        const a = source ? source.getX(i) : i;
        const b = source ? source.getX(i + 1) : i + 1;
        const c = source ? source.getX(i + 2) : i + 2;
        index[cursor++] = base + a;
        index[cursor++] = base + (mirrored ? c : b);
        index[cursor++] = base + (mirrored ? b : c);
      }
      base += mesh.geometry.attributes.position.count;
    }
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    batch.mesh.geometry = geometry;
  }

  dispose(): void {
    for (const batch of this.batches) batch.mesh.geometry.dispose();
    for (const source of this.sources) if (source.batch) this.release(source);
    this.batches = [];
    this.sources.length = 0;
    this.group.removeFromParent();
  }
}

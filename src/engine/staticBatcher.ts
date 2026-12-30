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
    ...(paintable(material) ? [] : [m.color?.getHex(), m.roughness, m.metalness, m.emissive?.getHex(), m.emissiveIntensity, m.normalScale?.x]),
    !paintable(material) ? material.userData.tfVariant : material.userData.tfFacadeLayer !== undefined ? 'facade' : typeof material.userData.tfVariant === 'number' ? 'wet' : material.userData.tfVariant,
    m.type, m.map?.uuid, m.normalMap?.uuid,
    m.roughnessMap?.uuid, m.emissiveMap?.uuid, m.side, m.flatShading, m.vertexColors, m.wireframe, m.polygonOffsetFactor,
    m.envMapIntensity, m.toneMapped, material.customProgramCacheKey(), m.visible,
  ].join('|');
}

/** What `paintable` leaves out of the key, for noticing that a source was repainted. */
function paintKey(material: THREE.Material): string {
  const m = material as THREE.MeshStandardMaterial;
  return `${materialKey(material)}|${m.color?.getHex()}|${m.roughness}|${m.metalness}|${m.emissive?.getHex()}|${m.emissiveIntensity}|${m.normalScale?.x}|${material.userData.tfVariant}`;
}

/** Colour, roughness, metalness, glow and facade pattern can be written into the vertices instead. */
function paintable(material: THREE.Material): boolean {
  return material.type === 'MeshStandardMaterial' && !(material as THREE.MeshStandardMaterial).emissiveMap && !(material as THREE.MeshStandardMaterial).wireframe;
}

/** The uniforms that differ between paintable materials, and what each vertex carries in their place. */
const PAINT: ReadonlyArray<readonly [uniform: string, type: string, size: number]> = [['diffuse', 'vec3', 3], ['emissive', 'vec3', 3], ['roughness', 'float', 1], ['metalness', 'float', 1], ['normalScale', 'vec2', 2], ['TF_PUDDLE', 'float', 1]];

/** A copy of the material that reads its paint from the vertices, so differently painted parts share one draw. */
function paintedCopy(template: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const { userData, defines } = template;
  template.userData = {};
  const material = template.clone();
  template.userData = userData;
  material.userData = { ...userData };
  material.defines = { ...defines };
  const key = template.customProgramCacheKey();
  material.customProgramCacheKey = () => `painted|${key}`;
  material.onBeforeCompile = (shader, renderer) => {
    template.onBeforeCompile(shader, renderer);
    for (const [name, type] of PAINT) {
      shader.fragmentShader = shader.fragmentShader.replace(`uniform ${type} ${name};`, `flat varying ${type} ${name};`);
      shader.vertexShader = `attribute ${type} paint_${name};\nflat varying ${type} ${name};\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${name} = paint_${name};`)}`;
    }
    shader.vertexShader = shader.vertexShader.replace('uniform vec4 TF_FACADE;', 'attribute vec4 TF_FACADE;');
  };
  return material;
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
  private readonly copies: THREE.Material[] = [];
  private readonly origin = new THREE.Matrix4();
  private readonly group = new THREE.Group();

  constructor(private readonly root: THREE.Object3D, private readonly cellSize = 420, private readonly watchSeconds = 0.8) {
    this.group.name = 'StaticBatches';
    this.group.userData.nonDestructibleBuilding = true;
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
      const material = mesh.material;
      if (Array.isArray(material) || material.transparent || (material as THREE.ShaderMaterial).isShaderMaterial) return;
      if ((mesh.layers.mask & 1) === 0 || mesh.name.startsWith('City') || mesh.name === 'UnifiedCityTerrainTiles') return;
      const position = mesh.geometry.attributes.position;
      if (!position || position.count > 40000 || mesh.geometry.morphAttributes.position || mesh.renderOrder !== 0) return;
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
      source.key = paintKey(source.mesh.material as THREE.Material);
    }
  }

  private changed(source: Source, checkMaterial: boolean): boolean {
    const now = source.mesh.matrixWorld.elements;
    const then = source.matrix;
    for (let i = 0; i < 16; i++) if (Math.abs(now[i] - then[i]) > 1e-3) return true;
    if (this.shown(source.mesh) !== source.visible) return true;
    return checkMaterial && paintKey(source.mesh.material as THREE.Material) !== source.key;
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
      // A quarter of them each frame: nobody sees a landmark start to move three frames late.
      if ((i & 3) !== (this.phase & 3)) continue;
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
      const key = `${materialKey(mesh.material as THREE.Material)}#${attributes}#${Math.round(point.x / this.cellSize)},${Math.round(point.z / this.cellSize)}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(source);
      else buckets.set(key, [source]);
    }
    for (const [key, sources] of buckets) {
      if (sources.length < 2) continue;
      const template = sources[0].mesh;
      const painted = paintable(template.material as THREE.Material) && sources.some((s) => paintKey(s.mesh.material as THREE.Material) !== paintKey(template.material as THREE.Material));
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), painted ? paintedCopy(template.material as THREE.MeshStandardMaterial) : template.material);
      if (painted) this.copies.push(mesh.material as THREE.Material);
      mesh.name = 'StaticBatch';
      mesh.castShadow = sources.some((s) => s.mesh.castShadow);
      mesh.receiveShadow = sources.some((s) => s.mesh.receiveShadow);
      mesh.layers.mask = sources.reduce((mask, s) => mask | s.mesh.layers.mask, 0);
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
    if (this.copies.includes(batch.mesh.material as THREE.Material)) paintVertices(geometry, batch.sources, vertices);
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
    for (const material of this.copies) material.dispose();
    for (const source of this.sources) if (source.batch) this.release(source);
    this.batches = [];
    this.sources.length = 0;
    this.group.removeFromParent();
  }
}

function paintVertices(geometry: THREE.BufferGeometry, sources: Source[], vertices: number): void {
  const facade = (sources[0].mesh.material as THREE.Material).userData.tfFacadeLayer !== undefined;
  const make = (name: string, size: number) => {
    const attribute = new THREE.BufferAttribute(new Float32Array(vertices * size), size);
    geometry.setAttribute(name, attribute);
    return attribute.array as Float32Array;
  };
  const arrays = PAINT.map(([name, , size]) => make(`paint_${name}`, size)), pattern = facade ? make('TF_FACADE', 4) : null;
  let at = 0;
  for (const { mesh } of sources) {
    const m = mesh.material as THREE.MeshStandardMaterial, e = m.emissiveIntensity, end = at + mesh.geometry.attributes.position.count;
    const [layer, seed] = facade ? String(m.userData.tfVariant).split('/').map(Number) : [0, 0];
    for (; at < end; at++) {
      arrays[0].set([m.color.r, m.color.g, m.color.b], at * 3);
      arrays[1].set([m.emissive.r * e, m.emissive.g * e, m.emissive.b * e], at * 3);
      arrays[2][at] = m.roughness;
      arrays[3][at] = m.metalness;
      arrays[4].set([m.normalScale.x, m.normalScale.y], at * 2);
      arrays[5][at] = Number(m.userData.tfVariant) || 0;
      pattern?.set([layer, seed], at * 4);
    }
  }
}

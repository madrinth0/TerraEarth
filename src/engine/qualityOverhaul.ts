import * as THREE from 'three';
import { getProceduralNormalMap } from './proceduralTextures';
import { TILE_METRES } from './surfaceTextures';

export interface WorldQualityPassOptions {
  maxAnisotropy?: number;
  castShadows?: boolean;
}

const fitted = new WeakSet<THREE.BufferGeometry>();

/**
 * A box comes with each face mapped 0 to 1, so on a long wall stone smears into something like wood grain.
 * Faces stretched more than twice are mapped in metres instead, with boards laid along their longer side.
 */
function fitBox(mesh: THREE.Mesh): void {
  const { geometry, material } = mesh, box = geometry as THREE.BoxGeometry;
  if (box.type !== 'BoxGeometry' || Array.isArray(material) || (mesh as THREE.InstancedMesh).isInstancedMesh || fitted.has(geometry)) return;
  const map = (material as THREE.MeshStandardMaterial).map, tile = map && TILE_METRES[map.name];
  if (!map || !tile || geometry.attributes.uv.count !== geometry.attributes.position.count) return;
  fitted.add(geometry);
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(mesh.scale);
  const { position, normal, uv } = geometry.attributes, boards = map.name === 'planks' || map.name === 'woodFloor';
  let changed = false;
  for (let i = 0; i < position.count; i++) {
    const facing = Math.abs(normal.getX(i)) > 0.7 ? 'x' : Math.abs(normal.getY(i)) > 0.7 ? 'y' : 'z';
    const across = facing === 'x' ? size.z : size.x, up = facing === 'y' ? size.z : size.y;
    const stretch = across / map.repeat.x / (up / map.repeat.y);
    if (stretch > 0.45 && stretch < 2.2) continue;
    const a = facing === 'x' ? position.getZ(i) * mesh.scale.z : position.getX(i) * mesh.scale.x;
    const b = facing === 'y' ? position.getZ(i) * mesh.scale.z : position.getY(i) * mesh.scale.y;
    const turn = boards && up > across;
    uv.setXY(i, (turn ? b : a) / tile / map.repeat.x, (turn ? a : b) / tile / map.repeat.y);
    changed = true;
  }
  if (changed) uv.needsUpdate = true;
}

/** Relief maps, texture filtering and shadow flags for generated content. */
export function applyWorldQualityPass(root: THREE.Object3D, options: WorldQualityPassOptions = {}): void {
  const anisotropy = Math.max(1, Math.min(4, options.maxAnisotropy ?? 4));
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    if (options.castShadows) mesh.castShadow = true;
    fitBox(mesh);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = material as THREE.MeshStandardMaterial;
      // Colour alone reads as printed paper: every surface also gets its own bumps and gloss.
      if (std.isMeshStandardMaterial && std.map && !std.normalMap) {
        std.normalMap = getProceduralNormalMap(std.map);
        std.normalScale.setScalar(0.45);
        std.needsUpdate = true;
      }
      const { map, normalMap } = std;
      for (const texture of [map, normalMap]) if (texture && texture.anisotropy < anisotropy) texture.anisotropy = anisotropy;
    }
  });
}

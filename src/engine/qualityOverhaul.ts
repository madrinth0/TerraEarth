import * as THREE from 'three';
import { getProceduralNormalMap } from './proceduralTextures';

export interface WorldQualityPassOptions {
  maxAnisotropy?: number;
  castShadows?: boolean;
}

/** Relief maps, texture filtering and shadow flags for generated content. */
export function applyWorldQualityPass(root: THREE.Object3D, options: WorldQualityPassOptions = {}): void {
  const anisotropy = Math.max(1, Math.min(4, options.maxAnisotropy ?? 4));
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    if (options.castShadows) mesh.castShadow = true;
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

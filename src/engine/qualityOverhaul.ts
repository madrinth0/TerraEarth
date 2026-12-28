import * as THREE from 'three';

export interface WorldQualityPassOptions {
  maxAnisotropy?: number;
  castShadows?: boolean;
}

/** Texture filtering and shadow flags for generated content. */
export function applyWorldQualityPass(root: THREE.Object3D, options: WorldQualityPassOptions = {}): void {
  const anisotropy = Math.max(1, Math.min(4, options.maxAnisotropy ?? 4));
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    if (options.castShadows) mesh.castShadow = true;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const { map, normalMap } = material as THREE.MeshStandardMaterial;
      for (const texture of [map, normalMap]) if (texture && texture.anisotropy < anisotropy) texture.anisotropy = anisotropy;
    }
  });
}

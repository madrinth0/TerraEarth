import * as THREE from 'three';

export interface WorldQualityPassOptions {
  maxAnisotropy?: number;
  castShadows?: boolean;
  seed?: number;
}

export interface WorldQualityPassStats {
  meshes: number;
  materials: number;
  textures: number;
}

/**
 * A conservative finishing pass for generated content. It improves texture
 * sampling and physically-based material response without replacing authored
 * palettes, flattening glass, or cloning thousands of shared materials.
 */
export function applyWorldQualityPass(
  root: THREE.Object3D,
  options: WorldQualityPassOptions = {}
): WorldQualityPassStats {
  const maxAnisotropy = Math.max(1, Math.min(16, options.maxAnisotropy ?? 8));
  const castShadows = options.castShadows ?? false;
  const seenMaterials = new Set<THREE.Material>();
  const seenTextures = new Set<THREE.Texture>();
  let meshes = 0;

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    mesh.frustumCulled = true;
    mesh.receiveShadow = true;
    if (castShadows && mesh.geometry && mesh.geometry.boundingSphere === null) {
      mesh.geometry.computeBoundingSphere();
    }
    mesh.castShadow = castShadows && mesh.castShadow;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material || seenMaterials.has(material)) continue;
      seenMaterials.add(material);
      const physical = material as THREE.MeshStandardMaterial;
      if ('roughness' in physical && Number.isFinite(physical.roughness)) {
        // Slightly broaden overly sharp non-glass highlights. Keep polished
        // metal and glass authored as such.
        const isTransparent = Boolean((material as THREE.Material).transparent);
        if (!isTransparent && physical.roughness > 0.24 && physical.roughness < 0.94) {
          physical.roughness = THREE.MathUtils.clamp(physical.roughness + 0.025, 0.24, 0.98);
        }
        if ('envMapIntensity' in physical) {
          physical.envMapIntensity = THREE.MathUtils.clamp(
            (physical.envMapIntensity || 1) * 0.9,
            0.35,
            1.35
          );
        }
      }

      const record = material as THREE.Material & {
        map?: THREE.Texture | null;
        normalMap?: THREE.Texture | null;
        roughnessMap?: THREE.Texture | null;
        metalnessMap?: THREE.Texture | null;
        aoMap?: THREE.Texture | null;
        emissiveMap?: THREE.Texture | null;
      };
      for (const texture of [
        record.map,
        record.normalMap,
        record.roughnessMap,
        record.metalnessMap,
        record.aoMap,
        record.emissiveMap,
      ]) {
        if (!texture || seenTextures.has(texture)) continue;
        seenTextures.add(texture);
        texture.anisotropy = Math.min(texture.anisotropy || 1, maxAnisotropy);
      }
    }
  });

  return { meshes, materials: seenMaterials.size, textures: seenTextures.size };
}

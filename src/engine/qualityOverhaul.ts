import * as THREE from 'three';

const polishedMaterials = new WeakSet<THREE.Material>();
const tunedTextures = new WeakSet<THREE.Texture>();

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
  const maxAnisotropy = Math.max(1, Math.min(4, options.maxAnisotropy ?? 4));
  const castShadows = options.castShadows ?? false;
  const seed = options.seed ?? 0;
  const seenMaterials = new Set<THREE.Material>();
  const seenTextures = new Set<THREE.Texture>();
  let meshes = 0;

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    mesh.frustumCulled = true;
    if (castShadows) mesh.receiveShadow = true;
    if (castShadows && mesh.geometry && mesh.geometry.boundingSphere === null) {
      mesh.geometry.computeBoundingSphere();
    }
    if (castShadows) mesh.castShadow = true;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material || seenMaterials.has(material)) continue;
      seenMaterials.add(material);
      if (!polishedMaterials.has(material)) {
      const physical = material as THREE.MeshStandardMaterial;
      if ('roughness' in physical && Number.isFinite(physical.roughness)) {
        // Slightly broaden overly sharp non-glass highlights. Keep polished
        // metal and glass authored as such.
        const isTransparent = Boolean((material as THREE.Material).transparent);
        if (!isTransparent && physical.roughness > 0.24 && physical.roughness < 0.94) {
          let materialHash = seed >>> 0;
          for (let i = 0; i < material.name.length; i++) {
            materialHash = Math.imul(materialHash ^ material.name.charCodeAt(i), 16777619) >>> 0;
          }
          const authoredVariation = 0.012 + (materialHash % 1000) / 1000 * 0.02;
          physical.roughness = THREE.MathUtils.clamp(physical.roughness + authoredVariation, 0.24, 0.98);
        }
        if ('envMapIntensity' in physical) {
          physical.envMapIntensity = THREE.MathUtils.clamp(
            (physical.envMapIntensity || 1) * 0.9,
            0.35,
            1.35
          );
        }
      }
      polishedMaterials.add(material);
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
        if (!tunedTextures.has(texture)) {
          texture.anisotropy = Math.max(1, Math.min(maxAnisotropy, Math.max(texture.anisotropy || 1, 4)));
          tunedTextures.add(texture);
        }
      }
    }
  });

  return { meshes, materials: seenMaterials.size, textures: seenTextures.size };
}

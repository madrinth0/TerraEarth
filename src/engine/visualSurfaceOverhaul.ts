import * as THREE from 'three';

let sharedSurfaceTexture: THREE.CanvasTexture | null = null;
const enhancedMaterials = new WeakSet<THREE.Material>();

function createSurfaceTexture(anisotropy: number): THREE.CanvasTexture {
  if (sharedSurfaceTexture) return sharedSurfaceTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create procedural surface detail texture');
  const image = ctx.createImageData(canvas.width, canvas.height);
  let seed = 0x51f15e;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < image.data.length; i += 4) {
    const grain = Math.round(92 + random() * 92);
    image.data[i] = grain;
    image.data[i + 1] = grain;
    image.data[i + 2] = grain;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  // Fine, broken striations stop the detail from reading as uniform digital noise.
  for (let i = 0; i < 430; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const length = 2 + random() * 19;
    ctx.strokeStyle = random() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.13)';
    ctx.lineWidth = 0.35 + random() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length, y + (random() - 0.5) * 2.2);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 5);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = Math.max(1, Math.min(8, anisotropy));
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  sharedSurfaceTexture = texture;
  return texture;
}

/**
 * Gives the existing world assets a consistent physically-based surface finish.
 * Geometry, authored maps, emissive effects and custom shaders are left intact.
 */
export function applyVisualSurfaceOverhaul(
  root: THREE.Object3D,
  anisotropy = 4
): number {
  const detail = createSurfaceTexture(anisotropy);
  let changed = 0;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial) || enhancedMaterials.has(material)) continue;
      enhancedMaterials.add(material);
      const name = material.name.toLowerCase();
      const isGlass = /glass|window|glaz/.test(name) || material.transparent;
      const isOrganic = /leaf|foliage|grass|bark|wood|animal|fur|hide/.test(name);
      const isStone = /stone|rock|concrete|brick|asphalt|sand|terrain/.test(name);
      if (!material.bumpMap) {
        material.bumpMap = detail;
        material.bumpScale = isOrganic ? 0.035 : isStone ? 0.055 : isGlass ? 0.006 : 0.025;
      }
      if (!material.roughnessMap && !isGlass) material.roughnessMap = detail;
      if (!isGlass && material.roughness < 0.24) material.roughness = 0.24;
      if (isOrganic) {
        material.roughness = Math.max(material.roughness, 0.72);
        material.metalness = Math.min(material.metalness, 0.08);
      } else if (isStone) {
        material.roughness = Math.max(material.roughness, 0.68);
        material.metalness = Math.min(material.metalness, 0.22);
      } else if (!isGlass && material.metalness > 0.92) {
        material.metalness = 0.88;
      }
      material.needsUpdate = true;
      changed++;
    }
  });
  return changed;
}

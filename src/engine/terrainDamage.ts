import * as THREE from 'three';

interface TerrainCrater {
  x: number;
  z: number;
  radius: number;
  depth: number;
  seed: number;
}

const craters: TerrainCrater[] = [];
const MAX_CRATERS = 72;

/** Persistent, deterministic heightfield deformation shared by terrain and collision queries. */
export function getTerrainDamageOffset(x: number, z: number): number {
  let offset = 0;
  for (let i = 0; i < craters.length; i++) {
    const crater = craters[i];
    const dx = x - crater.x;
    const dz = z - crater.z;
    const r = Math.hypot(dx, dz) / crater.radius;
    if (r >= 1.18) continue;
    const bowl = Math.pow(Math.max(0, 1 - (r / 0.86) ** 2), 1.45);
    const rim = Math.exp(-((r - 0.91) ** 2) / 0.012) * 0.19;
    offset += -crater.depth * bowl + crater.depth * rim;
  }
  return offset;
}

export function createTerrainCrater(
  x: number,
  z: number,
  baseY: number,
  radius: number,
  depth: number,
  seed: number
): THREE.Group {
  const safeRadius = THREE.MathUtils.clamp(radius, 3.5, 180);
  const safeDepth = THREE.MathUtils.clamp(depth, 0.7, safeRadius * 0.24);
  craters.push({ x, z, radius: safeRadius, depth: safeDepth, seed });
  if (craters.length > MAX_CRATERS) craters.shift();

  const root = new THREE.Group();
  root.name = 'PersistentTerrainImpact';
  root.position.set(x, baseY, z);
  // The actual depression is applied to the shared terrain heightfield. This
  // separate mesh is only the raised, rocky ejecta lip, avoiding a fake bowl
  // floating above an unchanged terrain surface.
  const rimGeo = new THREE.TorusGeometry(safeRadius * 0.91, Math.max(0.22, safeRadius * 0.025), 7, 72);
  const rimMat = new THREE.MeshStandardMaterial({ color: '#76624f', roughness: 1 });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = safeDepth * 0.12;
  rim.scale.set(1, 0.72, 1);
  rim.receiveShadow = true;
  root.add(rim);
  return root;
}

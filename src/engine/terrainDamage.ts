import * as THREE from 'three';

interface TerrainCrater {
  x: number;
  z: number;
  radius: number;
  depth: number;
  seed: number;
  root: THREE.Group;
}

const craters: TerrainCrater[] = [];
const craterBins = new Map<string, TerrainCrater[]>();
const MAX_CRATERS = 72;
const BIN_SIZE = 256;
let sharedRimMat: THREE.MeshStandardMaterial | null = null;

function getSharedRimMaterial(): THREE.MeshStandardMaterial {
  if (!sharedRimMat) {
    sharedRimMat = new THREE.MeshStandardMaterial({ color: '#76624f', roughness: 0.96 });
  }
  return sharedRimMat;
}

function binKey(x: number, z: number): string {
  return `${x},${z}`;
}

function craterBinsFor(crater: TerrainCrater): string[] {
  const reach = crater.radius * 1.18;
  const minX = Math.floor((crater.x - reach) / BIN_SIZE);
  const maxX = Math.floor((crater.x + reach) / BIN_SIZE);
  const minZ = Math.floor((crater.z - reach) / BIN_SIZE);
  const maxZ = Math.floor((crater.z + reach) / BIN_SIZE);
  const keys: string[] = [];
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) keys.push(binKey(x, z));
  }
  return keys;
}

function removeCrater(crater: TerrainCrater): void {
  for (const key of craterBinsFor(crater)) {
    const bin = craterBins.get(key);
    if (!bin) continue;
    const index = bin.indexOf(crater);
    if (index >= 0) bin.splice(index, 1);
    if (bin.length === 0) craterBins.delete(key);
  }
  crater.root.parent?.remove(crater.root);
  crater.root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach((material) => {
        if (material !== sharedRimMat) material.dispose();
      });
    } else if (mesh.material && mesh.material !== sharedRimMat) {
      mesh.material.dispose();
    }
  });
}

export function resetTerrainDamage(): void {
  while (craters.length > 0) {
    const c = craters.pop();
    if (c) removeCrater(c);
  }
  craterBins.clear();
}

/** Persistent, deterministic heightfield deformation shared by terrain and collision queries. */
export function getTerrainDamageOffset(x: number, z: number): number {
  const bin = craterBins.get(binKey(Math.floor(x / BIN_SIZE), Math.floor(z / BIN_SIZE)));
  if (!bin) return 0;
  let offset = 0;
  for (let i = 0; i < bin.length; i++) {
    const crater = bin[i];
    const dx = x - crater.x;
    const dz = z - crater.z;
    const normalizedDistance = Math.hypot(dx, dz) / crater.radius;
    if (normalizedDistance >= 1.18) continue;
    const bowl = Math.pow(Math.max(0, 1 - (normalizedDistance / 0.86) ** 2), 1.45);
    const rim = Math.exp(-((normalizedDistance - 0.91) ** 2) / 0.012) * 0.19;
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
  const root = new THREE.Group();
  root.name = 'PersistentTerrainImpact';
  root.position.set(x, baseY, z);

  // The depression itself is applied to the shared terrain heightfield. This
  // raised, irregular lip supplies the displaced-rock silhouette without
  // drawing a second bowl over the still-solid terrain.
  const rimGeo = new THREE.TorusGeometry(safeRadius * 0.91, Math.max(0.22, safeRadius * 0.025), 7, 72);
  const rimPos = rimGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < rimPos.count; i++) {
    const px = rimPos.getX(i);
    const py = rimPos.getY(i);
    const pz = rimPos.getZ(i);
    // TorusGeometry lies in XY before rim.rotation.x = Math.PI / 2, so wobble radially in XY.
    const angle = Math.atan2(py, px);
    const wobble = 1 + Math.sin(angle * 5 + seed) * 0.035 + Math.sin(angle * 11 - seed * 0.7) * 0.018;
    rimPos.setXYZ(i, px * wobble, py * wobble, pz);
  }
  rimPos.needsUpdate = true;
  rimGeo.computeVertexNormals();
  const rim = new THREE.Mesh(rimGeo, getSharedRimMaterial());
  rim.rotation.x = Math.PI / 2;
  rim.position.y = safeDepth * 0.12;
  rim.scale.set(1, 0.72, 1);
  rim.receiveShadow = true;
  rim.castShadow = false;
  root.add(rim);

  const crater: TerrainCrater = { x, z, radius: safeRadius, depth: safeDepth, seed, root };
  craters.push(crater);
  for (const key of craterBinsFor(crater)) {
    const bin = craterBins.get(key);
    if (bin) bin.push(crater);
    else craterBins.set(key, [crater]);
  }

  if (craters.length > MAX_CRATERS) {
    const oldest = craters.shift();
    if (oldest) removeCrater(oldest);
  }
  return root;
}

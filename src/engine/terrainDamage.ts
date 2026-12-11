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
  const segments = 56;
  const rings = 9;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const noise = 1 + Math.sin(angle * 5 + seed) * 0.035 + Math.sin(angle * 11 - seed * 0.7) * 0.018;
      const r = safeRadius * t * noise;
      const normalized = t;
      const bowl = -safeDepth * Math.pow(Math.max(0, 1 - (normalized / 0.86) ** 2), 1.45);
      const lip = safeDepth * 0.19 * Math.exp(-((normalized - 0.91) ** 2) / 0.012);
      positions.push(Math.cos(angle) * r, bowl + lip + 0.035, Math.sin(angle) * r);
      const shade = THREE.MathUtils.clamp(0.22 + normalized * 0.28 + Math.sin(angle * 7 + seed) * 0.025, 0.12, 0.58);
      colors.push(shade * 0.82, shade * 0.72, shade * 0.58);
      if (ring < rings && i < segments) {
        const a = ring * (segments + 1) + i;
        const b = a + segments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color: '#8a7460',
    vertexColors: true,
    roughness: 0.98,
    metalness: 0,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const bowlMesh = new THREE.Mesh(geometry, material);
  bowlMesh.receiveShadow = true;
  bowlMesh.castShadow = false;
  root.add(bowlMesh);

  const rimGeo = new THREE.TorusGeometry(safeRadius * 0.91, Math.max(0.22, safeRadius * 0.025), 6, 64);
  const rimMat = new THREE.MeshStandardMaterial({ color: '#76624f', roughness: 1 });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = safeDepth * 0.12;
  rim.scale.set(1, 0.72, 1);
  rim.receiveShadow = true;
  root.add(rim);
  return root;
}

import * as THREE from 'three';
import { getDestinationById } from '../data/destinations';
import type { CrowdMoodCounts, DestinationId, InteriorArchetype } from '../types';
import {
  addWaterfrontSeawalls,
  computeStructuralEnvelope,
  createEngineeredSuspensionBridge,
  createGroundedPortalBuilding,
  createLandmarkDoorPortal,
  createStoneArchBridge,
  createStrutBetween,
  evaluateBridgeElevation,
} from './architecture';
import { getGizaDesertHeightAt, getGrandCanyonHeightAt, getGreatWallHeightAt, HERO_CITY_CORE_RADIUS, INFINITE_WORLD_CHUNK_SIZE, sampleInfiniteGroundHeight } from './infiniteWorld';
import { isCityTerrainChunkOwned } from './worldRegions';
import type { StreetPortal } from './interiors';
import {
  clipRoadSpecsOutsideParks,
  createLivingCity,
  type LivingCityHandle,
  type NearestNpcSnapshot,
  type ObstacleRect,
  type ParkingSpotSpec,
  type ParkZoneRect,
  type RoadLaneSpec,
} from './livingCity';
import {
  createRealLifeBeach,
  createRealWorldVenue,
  type RealWorldVenueKind,
  type RealWorldVenuePlacement,
} from './realWorldPlaces';
import {
  createDetailedDumpsterGeo,
  createDetailedWeatheredPyramid,
  createFireHydrantGeo,
  createImperfectBuildingArchetypes,
  createOrganicTreeGeometries,
  applyModelSurfaceRelief,
  createParkBenchGeo,
  createSlattedCrateGeo,
  perturbGeometryWatertight,
  safeMergeGeometries,
} from './organicGeometry';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import {
  applyUrbanFidelityShader,
  applyWeatherSurfaceShader,
  type UrbanShaderUniforms,
} from './urbanShader';
import { createThemePark, type ThemeParkInstance } from './themePark';
import {
  createAthensLandmarks,
  createDubaiLandmarks,
  createGreatWallTerrainAndLandmarks,
  createReykjavikLandmarks,
  createRioLandmarks,
  createRomeLandmarks,
  createSwissAlpsTerrainAndLandmarks,
  createSydneyLandmarks,
  createTajMahalLandmarks,
} from './worldLandmarks';

import type { GrabbableEntitySpec } from './godModeEffects';
import { createWorldDetailKit } from './worldDetail';
import { createUrbanRegionSample, sampleUrbanRegion } from './worldRegions';
import type {
  BuildingFootprintMeta,
  CrowdAgentView,
  CrowdCityMetadata,
} from './proceduralCrowdBehavior';

export interface HeroCityHandle {
  group: THREE.Group;
  /** Local-coordinate road graph used to join the prebuilt district to streamed roads. */
  roadSpecs: RoadLaneSpec[];
  portals: StreetPortal[];
  carCount: number;
  pedestrianCount: number;
  moodCounts: CrowdMoodCounts;
  crowdMetadata: CrowdCityMetadata;
  crowdAgents: CrowdAgentView[];
  update: (
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    crowdDriven?: boolean
  ) => void;
  getNearestNpc: (playerLocalPos: THREE.Vector3, maxDist?: number) => NearestNpcSnapshot | null;
  setConversingNpc: (npcId: number | null, playerLocalPos?: THREE.Vector3) => void;
  setNpcMood: (npcId: number, mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting') => void;
  syncPedMoodVisual: (npcId: number, mood: 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting') => void;
  hijackNearestEntity: (
    localOrigin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number
  ) => GrabbableEntitySpec | null;
  triggerPanic: (localX: number, localZ: number, radius: number) => void;
  restoreAllHijacked: () => void;
  dispose: () => void;
}

let activeBuildingCollector: BuildingFootprintMeta[] | null = null;
let activeObstacleCollector: ObstacleRect[] | null = null;

let activeUrbanWorldOrigin: [number, number] | null = null;

/**
 * Builds the exact terrain tiles owned by a hero district. Their boundaries use
 * the same chunk size and ownership test as the streamed world, and every vertex
 * samples the shared world heightfield. The outer 100m eases into that heightfield
 * so the authored city no longer sits on a separate flat square island.
 */
function sampleCityOwnedGroundHeight(
  worldOrigin: [number, number],
  localX: number,
  localZ: number
): number {
  const distance = Math.hypot(localX, localZ);
  const terrainBlend = THREE.MathUtils.smoothstep(distance, HERO_CITY_CORE_RADIUS - 100, HERO_CITY_CORE_RADIUS);
  const sampledHeight = sampleInfiniteGroundHeight(worldOrigin[0] + localX, worldOrigin[1] + localZ);
  return THREE.MathUtils.lerp(0, sampledHeight, terrainBlend);
}

function createCityOwnedTerrainGeometry(
  worldOrigin: [number, number],
  riverChannel?: { axis: 'x' | 'z'; center: number; halfWidth: number }
): THREE.BufferGeometry {
  const size = INFINITE_WORLD_CHUNK_SIZE;
  const half = size * 0.5;
  const segmentsPerChunk = 14;
  const minCx = Math.ceil((worldOrigin[0] - HERO_CITY_CORE_RADIUS - half) / size);
  const maxCx = Math.floor((worldOrigin[0] + HERO_CITY_CORE_RADIUS + half) / size);
  const minCz = Math.ceil((worldOrigin[1] - HERO_CITY_CORE_RADIUS - half) / size);
  const maxCz = Math.floor((worldOrigin[1] + HERO_CITY_CORE_RADIUS + half) / size);
  const chunkCountX = maxCx - minCx + 1;
  const chunkCountZ = maxCz - minCz + 1;
  const ownedChunks = new Uint8Array(chunkCountX * chunkCountZ);

  // Match the streamer's nearest-point test exactly: every chunk touching the
  // city ownership circle is represented here, and no neighbouring chunk is.
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      if (isCityTerrainChunkOwned(
        cx,
        cz,
        worldOrigin[0],
        worldOrigin[1],
        size,
        HERO_CITY_CORE_RADIUS
      )) {
        ownedChunks[(cx - minCx) * chunkCountZ + (cz - minCz)] = 1;
      }
    }
  }

  const segmentsX = chunkCountX * segmentsPerChunk;
  const segmentsZ = chunkCountZ * segmentsPerChunk;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // One continuous indexed grid shares vertices across chunk boundaries. This
  // avoids per-tile normal seams while retaining the streamer's exact ownership.
  for (let z = 0; z <= segmentsZ; z++) {
    for (let x = 0; x <= segmentsX; x++) {
      const worldX = (minCx + x / segmentsPerChunk) * size - half;
      const worldZ = (minCz + z / segmentsPerChunk) * size - half;
      const localX = worldX - worldOrigin[0];
      const localZ = worldZ - worldOrigin[1];
      positions.push(localX, sampleCityOwnedGroundHeight(worldOrigin, localX, localZ), localZ);
      uvs.push(worldX / 24, worldZ / 24);
    }
  }

  for (let z = 0; z < segmentsZ; z++) {
    for (let x = 0; x < segmentsX; x++) {
      const chunkX = Math.floor(x / segmentsPerChunk);
      const chunkZ = Math.floor(z / segmentsPerChunk);
      if (!ownedChunks[chunkX * chunkCountZ + chunkZ]) continue;

      if (riverChannel) {
        const localX = (minCx + (x + 0.5) / segmentsPerChunk) * size - half - worldOrigin[0];
        const localZ = (minCz + (z + 0.5) / segmentsPerChunk) * size - half - worldOrigin[1];
        const crossAxis = riverChannel.axis === 'z' ? localX : localZ;
        if (Math.abs(crossAxis - riverChannel.center) < riverChannel.halfWidth + 4) continue;
      }

      const a = z * (segmentsX + 1) + x;
      const b = a + 1;
      const c = a + segmentsX + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'UnifiedCityTerrainTiles';
  return geometry;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeUrbanMat(
  color: string,
  uniforms: UrbanShaderUniforms,
  opts?: { roughness?: number; metalness?: number; style?: number; map?: THREE.Texture; normalMap?: THREE.Texture; normalScale?: THREE.Vector2; facadeWindows?: boolean }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    map: opts?.map ?? null,
    normalMap: opts?.normalMap ?? getProceduralNormalMap(opts?.map),
    normalScale: opts?.normalScale ?? (opts?.normalMap ? new THREE.Vector2(0.2, 0.2) : new THREE.Vector2(1, 1)),
    roughness: opts?.roughness ?? 0.84,
    metalness: opts?.metalness ?? 0.14,
  });
  return applyUrbanFidelityShader(mat, uniforms, {
    isPhotogrammetryTile: false,
    architecturalStyle: opts?.style ?? 0.0,
    facadeWindows: opts?.facadeWindows ?? true,
  });
}

function makeMetalMat(
  textures: ProceduralTextureBundle,
  color = '#cfd8e3',
  roughness = 0.24,
  metalness = 0.9
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: textures.metal,
    normalMap: getProceduralNormalMap(textures.metal),
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness,
    metalness,
  });
}

function addAviationBeacon(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  color = '#ff3b30'
): void {
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(1.6, 10, 10),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 3.4,
      roughness: 0.2,
      metalness: 0.1,
    })
  );
  beacon.position.set(x, y, z);
  parent.add(beacon);
}

/**
 * Adds a lush grass park with walking dirt footpaths, multi-part instanced trees,
 * wooden park benches, and optional pond — strictly free of car traffic!
 */
function addGrassPark(
  parent: THREE.Group,
  textures: ProceduralTextureBundle,
  opts: {
    x: number;
    z: number;
    width: number;
    depth: number;
    treeCount: number;
    seed: number;
    palmStyle?: boolean;
    hasPond?: boolean;
  }
): void {
  const rand = mulberry32(opts.seed);
  const grassTex = textures.grass.clone();
  grassTex.needsUpdate = true;
  grassTex.repeat.set(
    Math.max(4, Math.round(opts.width / 20)),
    Math.max(4, Math.round(opts.depth / 20))
  );

  // Layer 1: Flush stone perimeter walkway top at y = 0.02m (+0.02m step above base slab)
  const border = new THREE.Mesh(
    new THREE.BoxGeometry(opts.width + 6, 0.04, opts.depth + 6),
    new THREE.MeshStandardMaterial({
      map: textures.concrete, normalMap: textures.concreteNormal,
      color: '#9ca3af',
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  border.position.set(opts.x, 0.0, opts.z);
  parent.add(border);

  // Layer 2: Park grass lawn top at y = 0.04m (+0.02m step above stone border)
  const lawn = new THREE.Mesh(
    new THREE.BoxGeometry(opts.width, 0.08, opts.depth),
    new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  lawn.position.set(opts.x, 0.0, opts.z);
  lawn.receiveShadow = true;
  parent.add(lawn);

  // Layer 6: Packed dirt jogging & walking footpath top at y = 0.12m (strict +0.02m steps, zero Z-fighting!)
  const dirtPathTex = textures.dirt.clone();
  dirtPathTex.needsUpdate = true;
  dirtPathTex.repeat.set(2, Math.max(6, Math.round(opts.depth / 18)));
  const dirtPathMat = new THREE.MeshStandardMaterial({
    map: dirtPathTex,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const pathX = opts.x - opts.width * 0.12;
  const pathZ = opts.z + opts.depth * 0.12;
  const pathNS = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.04, opts.depth - 14), dirtPathMat);
  pathNS.position.set(pathX, 0.10, opts.z);
  const pathEW = new THREE.Mesh(new THREE.BoxGeometry(opts.width - 14, 0.04, 4.8), dirtPathMat);
  pathEW.position.set(opts.x, 0.12, pathZ);
  parent.add(pathNS, pathEW);

  const pondX = opts.x + opts.width * 0.15;
  const pondZ = opts.z - opts.depth * 0.12;
  const pondR = opts.width * 0.16;
  if (opts.hasPond) {
    // Register pond footprint + stone coping rim as a pedestrian/crowd exclusion obstacle so NPCs never stand in water!
    const pondPad = pondR + 2.6;
    activeObstacleCollector?.push({
      minX: pondX - pondPad,
      maxX: pondX + pondPad,
      minZ: pondZ - pondPad,
      maxZ: pondZ + pondPad,
    });
    // Hollow stone coping curb around the pond (ZERO overlapping cylinder Z-fighting from screenshot 194903!)
    const rimCurbGeo = new THREE.TorusGeometry(pondR + 0.65, 0.72, 8, 36);
    rimCurbGeo.rotateX(Math.PI / 2);
    rimCurbGeo.scale(1, 0.42, 1);
    const pondRim = new THREE.Mesh(
      rimCurbGeo,
      new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#9c968d', roughness: 0.9 })
    );
    pondRim.position.set(pondX, 0.24, pondZ);

    // Realistic rippled pond water shader (eliminates fake 3-dot plastic clearcoat blobs from screenshot 194807!)
    const pondGeo = new THREE.CircleGeometry(pondR + 0.2, 36);
    pondGeo.rotateX(-Math.PI / 2);
    const pondMat = new THREE.ShaderMaterial({
      uniforms: {
        uCenter: { value: new THREE.Vector2(pondX, pondZ) },
        uRadius: { value: pondR },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec2 uCenter;
        uniform float uRadius;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vec2 d = vWorldPos.xz - uCenter;
          float rNorm = clamp(length(d) / max(uRadius, 1.0), 0.0, 1.0);
          float rip1 = sin(vWorldPos.x * 1.15 + vWorldPos.z * 0.85) * 0.5 + 0.5;
          float rip2 = cos(vWorldPos.x * 0.65 - vWorldPos.z * 1.45) * 0.5 + 0.5;
          float rip = rip1 * 0.55 + rip2 * 0.45;
          vec3 deepPond = vec3(0.08, 0.24, 0.29);
          vec3 shorePond = vec3(0.16, 0.36, 0.34);
          vec3 skyTint = vec3(0.46, 0.66, 0.80);
          vec3 toCam = normalize(cameraPosition - vWorldPos);
          float fres = pow(1.0 - max(toCam.y, 0.0), 3.2);
          vec3 col = mix(deepPond, shorePond, smoothstep(0.55, 1.0, rNorm));
          col = mix(col, skyTint, clamp(0.14 + fres * 0.52 + rip * 0.08, 0.0, 0.72));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const pond = new THREE.Mesh(pondGeo, pondMat);
    pond.position.set(pondX, 0.26, pondZ);
    parent.add(pondRim, pond);

    // Park benches & rustic stone/timber viewing deck facing the pond
    const benchGeo = createParkBenchGeo();
    const benchMat = new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.4, 0.4), color: '#785138', roughness: 0.86 });
    const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, 6);
    const bDummy = new THREE.Object3D();
    for (let bi = 0; bi < 6; bi++) {
      const ang = (bi / 6) * Math.PI * 2 + 0.35;
      const br = pondR + 3.4;
      bDummy.position.set(pondX + Math.cos(ang) * br, 0.16, pondZ + Math.sin(ang) * br);
      bDummy.rotation.set(0, -ang - Math.PI * 0.5, 0);
      bDummy.scale.setScalar(1.05);
      bDummy.updateMatrix();
      benchInst.setMatrixAt(bi, bDummy.matrix);
    }
    benchInst.instanceMatrix.needsUpdate = true;
    benchInst.computeBoundingSphere();
    parent.add(benchInst);
  }

  // Species-mixed instancing: one shared mesh per species keeps draw calls low while
  // avoiding the old forest of identical broadleaf crowns.
  const orgTrees = createOrganicTreeGeometries();
  const treeTrunkMeshes = [
    new THREE.InstancedMesh(orgTrees.trunk, new THREE.MeshStandardMaterial({
      map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.34, 0.34),
      color: '#7a5946', roughness: 0.94,
    }), opts.treeCount),
    new THREE.InstancedMesh(orgTrees.palmTrunk, new THREE.MeshStandardMaterial({
      map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.34, 0.34),
      color: '#8a6747', roughness: 0.92,
    }), opts.treeCount),
  ];
  const canopySpecs = opts.palmStyle
    ? [
        { geo: orgTrees.palmFronds, color: '#4d8a3a', weight: 1 },
      ]
    : [
        { geo: orgTrees.broadCanopy, color: '#3d7c3b', weight: 0.43 },
        { geo: orgTrees.pineCanopy, color: '#285d38', weight: 0.25 },
        { geo: orgTrees.acaciaCanopy, color: '#6d9142', weight: 0.16 },
        { geo: orgTrees.weepingWillowCanopy, color: '#4d8550', weight: 0.16 },
      ];
  const canopyMeshes = canopySpecs.map((spec) => new THREE.InstancedMesh(
    spec.geo,
    new THREE.MeshStandardMaterial({
      map: textures.foliage, normalMap: textures.foliageNormal,
      normalScale: new THREE.Vector2(0.22, 0.22), color: spec.color,
      roughness: 0.9, metalness: 0.0,
    }),
    opts.treeCount
  ));
  const trunkCounts = [0, 0];
  const canopyCounts = canopyMeshes.map(() => 0);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0;
  for (let attempt = 0; attempt < opts.treeCount * 5 && placed < opts.treeCount; attempt++) {
    const tx = opts.x + (rand() - 0.5) * (opts.width - 18);
    const tz = opts.z + (rand() - 0.5) * (opts.depth - 18);
    if (opts.hasPond && Math.hypot(tx - pondX, tz - pondZ) < pondR + 6.0) continue;
    if (Math.abs(tx - pathX) < 5.6 || Math.abs(tz - pathZ) < 5.2) continue;

    const s = 0.78 + rand() * 0.52;
    dummy.position.set(tx, 0.16, tz);
    dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
    dummy.scale.set(s * (0.9 + rand() * 0.22), s * (0.85 + rand() * 0.42), s * (0.9 + rand() * 0.22));
    dummy.updateMatrix();

    const canopyRoll = rand();
    let canopyIndex = 0;
    if (canopySpecs.length > 1) {
      let cumulative = 0;
      for (let si = 0; si < canopySpecs.length; si++) {
        cumulative += canopySpecs[si].weight;
        if (canopyRoll <= cumulative) { canopyIndex = si; break; }
      }
    }
    const trunkIndex = opts.palmStyle ? 1 : 0;
    const ti = trunkCounts[trunkIndex]++;
    const ci = canopyCounts[canopyIndex]++;
    treeTrunkMeshes[trunkIndex].setMatrixAt(ti, dummy.matrix);
    canopyMeshes[canopyIndex].setMatrixAt(ci, dummy.matrix);

    col.set(canopySpecs[canopyIndex].color).offsetHSL(
      (rand() - 0.5) * 0.065,
      (rand() - 0.5) * 0.08,
      (rand() - 0.5) * 0.16
    );
    canopyMeshes[canopyIndex].setColorAt(ci, col);
    placed++;
  }
  for (let i = 0; i < treeTrunkMeshes.length; i++) {
    const inst = treeTrunkMeshes[i];
    inst.count = trunkCounts[i];
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.count > 0) parent.add(inst);
  }
  for (let i = 0; i < canopyMeshes.length; i++) {
    const inst = canopyMeshes[i];
    inst.count = canopyCounts[i];
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.count > 0) parent.add(inst);
  }

  // Botanical Park Undergrowth: Lush Fern/Shrub Clusters, Wildflower Beds & Shaded Woodland Mushroom/Fungi Colonies
  const shrubCount = Math.max(18, Math.round(opts.treeCount * 0.45));
  const shrubs = new THREE.InstancedMesh(
    orgTrees.fernShrubCluster,
    new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.2, 0.2), color: '#3f8a42', roughness: 0.86 }),
    shrubCount
  );
  const flowers = new THREE.InstancedMesh(
    orgTrees.wildflowerPatch,
    new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, normalScale: new THREE.Vector2(0.2, 0.2), color: '#ffffff', roughness: 0.82 }),
    shrubCount
  );
  const fungiCount = Math.max(12, Math.round(opts.treeCount * 0.25));
  const fungi = new THREE.InstancedMesh(
    orgTrees.fungiMushroomCluster,
    new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#ffffff', roughness: 0.78 }),
    fungiCount
  );
  const bloomColors = ['#f472b6', '#facc15', '#c084fc', '#fb7185', '#60a5fa', '#fb923c'];
  const fungiColors = ['#d93829', '#e59e24', '#9c623c', '#a855f7', '#e07a5f'];

  let sPlaced = 0;
  let flPlaced = 0;
  let fnPlaced = 0;
  for (let i = 0; i < shrubCount * 3; i++) {
    const bx = opts.x + (rand() - 0.5) * (opts.width - 14);
    const bz = opts.z + (rand() - 0.5) * (opts.depth - 14);
    if (opts.hasPond && Math.hypot(bx - pondX, bz - pondZ) < pondR + 4.2) continue;
    if (Math.abs(bx - pathX) < 4.5 || Math.abs(bz - pathZ) < 4.2) continue;

    if (sPlaced < shrubCount) {
      const ss = 0.65 + rand() * 0.65;
      dummy.position.set(bx, 0.08, bz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(ss);
      dummy.updateMatrix();
      shrubs.setMatrixAt(sPlaced, dummy.matrix);
      col.set('#448f42').offsetHSL((rand() - 0.5) * 0.06, 0, (rand() - 0.5) * 0.14);
      shrubs.setColorAt(sPlaced, col);
      sPlaced++;
    } else if (flPlaced < shrubCount) {
      const fs = 0.7 + rand() * 0.75;
      dummy.position.set(bx, 0.08, bz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(fs);
      dummy.updateMatrix();
      flowers.setMatrixAt(flPlaced, dummy.matrix);
      col.set(bloomColors[flPlaced % bloomColors.length]).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1);
      flowers.setColorAt(flPlaced, col);
      flPlaced++;
    } else if (fnPlaced < fungiCount) {
      const ms = 0.65 + rand() * 0.75;
      dummy.position.set(bx, 0.08, bz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(ms);
      dummy.updateMatrix();
      fungi.setMatrixAt(fnPlaced, dummy.matrix);
      col.set(fungiColors[fnPlaced % fungiColors.length]).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1);
      fungi.setColorAt(fnPlaced, col);
      fnPlaced++;
    }
    if (sPlaced >= shrubCount && flPlaced >= shrubCount && fnPlaced >= fungiCount) break;
  }
  if (sPlaced > 0) {
    shrubs.count = sPlaced;
    shrubs.instanceMatrix.needsUpdate = true;
    if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
    shrubs.computeBoundingSphere();
    parent.add(shrubs);
  }
  if (flPlaced > 0) {
    flowers.count = flPlaced;
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    flowers.computeBoundingSphere();
    parent.add(flowers);
  }
  if (fnPlaced > 0) {
    fungi.count = fnPlaced;
    fungi.instanceMatrix.needsUpdate = true;
    if (fungi.instanceColor) fungi.instanceColor.needsUpdate = true;
    fungi.computeBoundingSphere();
    parent.add(fungi);
  }
}

/**
 * Adds Rural Outskirt Farm Plot with packed Dirt Ground, Timber Barn, Split-Rail Fences,
 * and Textured Golden Hay Bales (cylindrical + stacked rectangular bales!)
 */
function addOutskirtFarmAndHay(
  parent: THREE.Group,
  textures: ProceduralTextureBundle,
  x: number,
  z: number,
  seed: number,
  baseY = 0
): void {
  const rand = mulberry32(seed);
  const g = new THREE.Group();
  g.position.set(x, baseY, z);

  // Packed dirt farmyard + grass field border
  const dirtPad = new THREE.Mesh(
    new THREE.BoxGeometry(115, 0.34, 92),
    new THREE.MeshStandardMaterial({ map: textures.dirt, normalMap: getProceduralNormalMap(textures.dirt), normalScale: new THREE.Vector2(0.24, 0.24), roughness: 0.96 })
  );
  dirtPad.position.y = 0.17;
  dirtPad.receiveShadow = true;
  g.add(dirtPad);

  // Classic Red Timber Barn with Pitched Corrugated Metal Roof
  const barnWood = new THREE.MeshStandardMaterial({ map: textures.brick, normalMap: textures.brickNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#9c362c', roughness: 0.86 });
  const roofMetal = makeMetalMat(textures, '#64748b', 0.42, 0.72);
  const barnBase = new THREE.Mesh(new THREE.BoxGeometry(26, 11, 18), barnWood);
  barnBase.position.set(-22, 5.5, -16);
  barnBase.castShadow = true;
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 15.8, 7.5, 4), roofMetal);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.2, 1, 0.82);
  roof.position.set(-22, 14.5, -16);
  // Silo Tower beside barn
  const silo = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 22, 16), roofMetal);
  silo.position.set(-4, 11, -22);
  const siloDome = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    roofMetal
  );
  siloDome.position.set(-4, 22, -22);
  g.add(barnBase, roof, silo, siloDome);

  // Golden Hay Bales (Cylindrical Rolled Bales + Stacked Rectangular Hay Bales!)
  const hayMat = new THREE.MeshStandardMaterial({ map: textures.hay, normalMap: getProceduralNormalMap(textures.hay), normalScale: new THREE.Vector2(0.24, 0.24), roughness: 0.94, metalness: 0.02 });
  const roundGeo = new THREE.CylinderGeometry(1.45, 1.45, 2.2, 14);
  roundGeo.rotateZ(Math.PI / 2);
  const roundBales = new THREE.InstancedMesh(roundGeo, hayMat, 22);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 22; i++) {
    const bx = 8 + (rand() - 0.5) * 62;
    const bz = 4 + (rand() - 0.5) * 54;
    dummy.position.set(bx, 1.72, bz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.setScalar(0.88 + rand() * 0.28);
    dummy.updateMatrix();
    roundBales.setMatrixAt(i, dummy.matrix);
  }
  roundBales.instanceMatrix.needsUpdate = true;
  roundBales.computeBoundingSphere();
  g.add(roundBales);

  // Stacked Rectangular Haystack Pyramid near Barn Door
  const rectGeo = new THREE.BoxGeometry(2.6, 1.4, 1.6);
  for (let row = 0; row < 3; row++) {
    const cols = 4 - row;
    for (let c = 0; c < cols; c++) {
      const bale = new THREE.Mesh(rectGeo, hayMat);
      bale.position.set(-24 + (c - (cols - 1) * 0.5) * 2.75, 1.05 + row * 1.42, 4);
      bale.castShadow = true;
      g.add(bale);
    }
  }

  // Wooden Split-Rail Perimeter Fence with grounded vertical posts
  const fenceMat = new THREE.MeshStandardMaterial({ color: '#6b4c35', roughness: 0.92 });
  const railGeo = new THREE.BoxGeometry(112, 0.25, 0.25);
  const postGeo = new THREE.BoxGeometry(0.34, 2.0, 0.34);
  for (const fz of [-44, 44]) {
    const rail = new THREE.Mesh(railGeo, fenceMat);
    rail.position.set(0, 1.5, fz);
    const lowRail = new THREE.Mesh(railGeo, fenceMat);
    lowRail.position.set(0, 0.85, fz);
    g.add(rail, lowRail);
    const postsPerSide = 21;
    const posts = new THREE.InstancedMesh(postGeo, fenceMat, postsPerSide);
    const pDummy = new THREE.Object3D();
    for (let i = 0; i < postsPerSide; i++) {
      pDummy.position.set(-55 + i * 5.5, 1.0, fz);
      pDummy.updateMatrix();
      posts.setMatrixAt(i, pDummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    g.add(posts);
  }

  parent.add(g);
}

/**
 * Adds Urban Grit & Street-Level Realism across the city:
 * - Cobblestone Service Alleyways with Dumpsters, Crates & Streetlamps
 * - Organic Dirt Marks & Oil Grime Decals along gutters & alleys
 * - Scattered Urban Litter (crumpled cups, newspapers, cans, cardboard scraps)
 */
function addUrbanGritAlleywaysAndLitter(
  parent: THREE.Group,
  textures: ProceduralTextureBundle,
  roads: RoadLaneSpec[],
  seed: number,
  clearCenters: Array<{ x: number; z: number; r: number }> = [],
  parkZones: ParkZoneRect[] = []
): void {
  const rand = mulberry32(seed + 808);
  const groundRoads = roads.filter((r) => (r.y ?? 0) < 2);
  if (groundRoads.length === 0) return;

  const isBlockedSpot = (px: number, pz: number, pad = 12): boolean => {
    for (const c of clearCenters) {
      if (Math.hypot(px - c.x, pz - c.z) < c.r + pad * 0.4) return true;
    }
    for (const pzRect of parkZones) {
      if (Math.abs(px - pzRect.x) < pzRect.w * 0.5 + pad && Math.abs(pz - pzRect.z) < pzRect.d * 0.5 + pad) {
        return true;
      }
    }
    return false;
  };

  // 1. Cobble Service Alleyways branching off main avenues with detailed corrugated Dumpsters, Slatted Crates & Hydrants!
  const alleyMat = new THREE.MeshStandardMaterial({
    map: textures.alleyCobble, normalMap: getProceduralNormalMap(textures.alleyCobble), normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.90,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const dumpsterMat = new THREE.MeshStandardMaterial({
    map: textures.metal, normalMap: getProceduralNormalMap(textures.metal), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#1e4a3b',
    roughness: 0.56,
    metalness: 0.52,
  });
  const lidMat = new THREE.MeshStandardMaterial({ map: textures.metal, normalMap: getProceduralNormalMap(textures.metal), normalScale: new THREE.Vector2(0.24, 0.24), color: '#24272c', roughness: 0.72, metalness: 0.35 });
  const crateMat = new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: textures.barkNormal, normalScale: new THREE.Vector2(0.4, 0.4), color: '#a88154', roughness: 0.88 });
  const hydrantMat = new THREE.MeshStandardMaterial({ map: textures.metal, normalMap: getProceduralNormalMap(textures.metal), normalScale: new THREE.Vector2(0.24, 0.24), color: '#b91c1c', roughness: 0.42, metalness: 0.55 });
  const dumpsterGeo = createDetailedDumpsterGeo();
  const crateGeo = createSlattedCrateGeo();
  const hydrantGeo = createFireHydrantGeo();
  const poleMat = makeMetalMat(textures, '#334155', 0.42, 0.78);
  const lampGlow = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#f59e0b',
    emissiveIntensity: 2.2,
  });

  const alleyAnchors: Array<{ x: number; z: number }> = [];
  const hydrantPositions: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < Math.min(18, groundRoads.length * 3); i++) {
    const r = groundRoads[i % groundRoads.length];
    const along = THREE.MathUtils.lerp(r.min * 0.65, r.max * 0.65, rand());
    const side = i % 2 === 0 ? 1 : -1;
    const ax = r.axis === 'x' ? along : r.center + side * 24;
    const az = r.axis === 'z' ? along : r.center + side * 24;
    if (isBlockedSpot(ax, az, 18)) continue;

    // Layer 2: Alleyway cobble top at y = 0.04m
    const alley = new THREE.Mesh(
      r.axis === 'z' ? new THREE.BoxGeometry(26, 0.08, 8.2) : new THREE.BoxGeometry(8.2, 0.08, 26),
      alleyMat
    );
    alley.position.set(ax, 0.0, az);
    alley.receiveShadow = true;
    parent.add(alley);

    const dx = ax + (rand() - 0.5) * 4.5;
    const dz = az + (rand() - 0.5) * 2.2;
    const dRot = r.axis === 'z' ? 0 : Math.PI / 2;
    const dump = new THREE.Mesh(dumpsterGeo, dumpsterMat);
    dump.position.set(dx, 0.06, dz);
    dump.rotation.y = dRot;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 1.62), lidMat);
    lid.position.set(dx, 1.67, dz);
    lid.rotation.order = 'YXZ';
    lid.rotation.y = dRot;
    lid.rotation.x = 0.06;
    const crate = new THREE.Mesh(crateGeo, crateMat);
    crate.position.set(dx + (r.axis === 'z' ? 1.95 : 0), 0.06, dz + (r.axis === 'z' ? 0 : 1.95));
    crate.rotation.y = (rand() - 0.5) * 0.45;
    parent.add(dump, lid, crate);

    // Curbside cast-iron fire hydrant near the avenue mouth
    const hx = r.axis === 'x' ? along + 6.5 : r.center + side * 10.6;
    const hz = r.axis === 'z' ? along + 6.5 : r.center + side * 10.6;
    hydrantPositions.push({ x: hx, z: hz });

    alleyAnchors.push({ x: ax, z: az });
  }

  if (hydrantPositions.length > 0) {
    const hydInst = new THREE.InstancedMesh(hydrantGeo, hydrantMat, hydrantPositions.length);
    const hDummy = new THREE.Object3D();
    hydrantPositions.forEach((hp, idx) => {
      hDummy.position.set(hp.x, 0.16, hp.z);
      hDummy.rotation.set(0, idx * 1.1, 0);
      hDummy.scale.setScalar(1.0);
      hDummy.updateMatrix();
      hydInst.setMatrixAt(idx, hDummy.matrix);
    });
    hydInst.instanceMatrix.needsUpdate = true;
    hydInst.computeBoundingSphere();
    parent.add(hydInst);
  }

  // 2. Layer 6: Instanced Dirt Marks & Oil Grime Decals at y = 0.12m with polygonOffsetFactor -5
  const grimeCount = 190;
  const grimeGeo = new THREE.PlaneGeometry(1, 1);
  grimeGeo.rotateX(-Math.PI / 2);
  const grimeMat = new THREE.MeshStandardMaterial({
    map: textures.grimeDecal, normalMap: getProceduralNormalMap(textures.grimeDecal), normalScale: new THREE.Vector2(0.24, 0.24),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const grimeInst = new THREE.InstancedMesh(grimeGeo, grimeMat, grimeCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < grimeCount; i++) {
    let gx = 0;
    let gz = 0;
    if (i < 60 && alleyAnchors.length > 0) {
      const a = alleyAnchors[i % alleyAnchors.length];
      gx = a.x + (rand() - 0.5) * 12;
      gz = a.z + (rand() - 0.5) * 8;
    } else {
      const r = groundRoads[i % groundRoads.length];
      const along = THREE.MathUtils.lerp(r.min * 0.85, r.max * 0.85, rand());
      const gutterOff = (rand() > 0.5 ? 1 : -1) * (5.2 + rand() * 4.2);
      gx = r.axis === 'x' ? along : r.center + gutterOff;
      gz = r.axis === 'z' ? along : r.center + gutterOff;
    }
    const sz = 2.4 + rand() * 5.2;
    dummy.position.set(gx, 0.12, gz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(sz, 1, sz * (0.65 + rand() * 0.65));
    dummy.updateMatrix();
    grimeInst.setMatrixAt(i, dummy.matrix);
  }
  grimeInst.instanceMatrix.needsUpdate = true;
  grimeInst.computeBoundingSphere();
  parent.add(grimeInst);

  // 3. Grounded Compact Urban Litter (flat newspapers, cups, wrappers tucked neatly along curbs!)
  const litterCount = 240;
  const litterGeo = new THREE.BoxGeometry(0.28, 0.04, 0.22);
  const litterMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.08 });
  const litterInst = new THREE.InstancedMesh(litterGeo, litterMat, litterCount);
  const litterColors = ['#e2e8f0', '#cbd5e1', '#d6c8b4', '#94a3b8', '#b45309', '#9ca3af'];
  const col = new THREE.Color();

  for (let i = 0; i < litterCount; i++) {
    let lx = 0;
    let lz = 0;
    if (i < 95 && alleyAnchors.length > 0) {
      const a = alleyAnchors[i % alleyAnchors.length];
      lx = a.x + (rand() - 0.5) * 12;
      lz = a.z + (rand() - 0.5) * 6;
    } else {
      const r = groundRoads[i % groundRoads.length];
      const along = THREE.MathUtils.lerp(r.min * 0.82, r.max * 0.82, rand());
      const curbOff = (rand() > 0.5 ? 1 : -1) * (6.9 + rand() * 3.4);
      lx = r.axis === 'x' ? along : r.center + curbOff;
      lz = r.axis === 'z' ? along : r.center + curbOff;
    }
    dummy.position.set(lx, 0.16, lz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(0.7 + rand() * 0.8, 0.7 + rand() * 0.5, 0.7 + rand() * 0.8);
    dummy.updateMatrix();
    litterInst.setMatrixAt(i, dummy.matrix);
    col.set(litterColors[Math.floor(rand() * litterColors.length)]);
    litterInst.setColorAt(i, col);
  }
  litterInst.instanceMatrix.needsUpdate = true;
  if (litterInst.instanceColor) litterInst.instanceColor.needsUpdate = true;
  litterInst.computeBoundingSphere();
  parent.add(litterInst);

  // 4. Instanced Streetlamps along Avenues — strictly avoiding ALL road asphalt & intersections!
  const xRoads = groundRoads.filter((r) => r.axis === 'x');
  const zRoads = groundRoads.filter((r) => r.axis === 'z');
  const lampPositions: Array<{ x: number; z: number }> = [];
  for (const r of groundRoads) {
    const crossRoads = r.axis === 'z' ? xRoads : zRoads;
    for (let p = r.min + 35; p <= r.max - 35; p += 65) {
      let nearIx = false;
      for (const cr of crossRoads) {
        if (Math.abs(p - cr.center) < 19.5) {
          nearIx = true;
          break;
        }
      }
      if (nearIx) continue;
      for (const side of [-1, 1]) {
        const lx = r.axis === 'x' ? p : r.center + side * 8.2;
        const lz = r.axis === 'z' ? p : r.center + side * 8.2;
        if (isBlockedSpot(lx, lz, 6)) continue;
        // Double-check against every ground road asphalt corridor so buses/cars NEVER clip a lamp!
        let onAnyRoad = false;
        for (const other of groundRoads) {
          const coord = other.axis === 'z' ? lx : lz;
          const along = other.axis === 'z' ? lz : lx;
          if (Math.abs(coord - other.center) < 7.4 && along >= other.min - 8 && along <= other.max + 8) {
            onAnyRoad = true;
            break;
          }
        }
        if (onAnyRoad) continue;
        lampPositions.push({ x: lx, z: lz });
      }
    }
  }
  const lampCount = Math.min(260, lampPositions.length);
  if (lampCount > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.22, 8.2, 6);
    poleGeo.translate(0, 4.1, 0);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const bulbGeo = new THREE.SphereGeometry(0.38, 8, 8);
    const bulbs = new THREE.InstancedMesh(bulbGeo, lampGlow, lampCount);

    for (let i = 0; i < lampCount; i++) {
      const lp = lampPositions[i];
      dummy.position.set(lp.x, 0.14, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x, 8.24, lp.z);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    parent.add(poles, bulbs);
  }
}

/**
 * Adds clean textured asphalt avenues, non-Z-fighting intersection caps,
 * zebra crosswalks, and sidewalks clipped strictly outside intersections & parks.
 */
function addAvenueRoadGrid(
  parent: THREE.Group,
  textures: ProceduralTextureBundle,
  roads: RoadLaneSpec[],
  baseY = 0
): void {
  const groundRoads = roads.filter((r) => (r.y ?? 0) < 2);
  // Layer 7: Raised sidewalks top at y = baseY + 0.16m
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, normalMap: textures.concreteNormal,
    color: '#88909a',
    roughness: 0.88,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  // Layer 5: Intersection caps top at y = baseY + 0.10m
  const ixCapMat = new THREE.MeshStandardMaterial({
    color: '#2b313a',
    roughness: 0.86,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  // Layer 6: Zebra crosswalks top at y = baseY + 0.12m
  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.84,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const planterGrassMat = new THREE.MeshStandardMaterial({
    map: textures.grass, normalMap: textures.grassNormal, normalScale: new THREE.Vector2(0.18, 0.18),
    color: '#5a8f48',
    roughness: 0.9,
  });

  // Expand any bridge road into its pure ground segments [min .. rampStartMin] & [rampEndMax .. max]
  // so ground asphalt NEVER runs underneath a bridge ramp or solid bridge piers!
  const groundSegments: Array<{ axis: 'x' | 'z'; center: number; min: number; max: number; isBridgeEndMin?: boolean; isBridgeEndMax?: boolean }> = [];
  for (const road of groundRoads) {
    if (road.bridgeProfile) {
      const rampStartMin = road.bridgeProfile.spanMin - road.bridgeProfile.rampLen;
      const rampEndMax = road.bridgeProfile.spanMax + road.bridgeProfile.rampLen;
      if (rampStartMin > road.min + 8) {
        groundSegments.push({
          axis: road.axis,
          center: road.center,
          min: road.min,
          max: rampStartMin + 0.8,
          isBridgeEndMax: true,
        });
      }
      if (road.max > rampEndMax + 8) {
        groundSegments.push({
          axis: road.axis,
          center: road.center,
          min: rampEndMax - 0.8,
          max: road.max,
          isBridgeEndMin: true,
        });
      }
    } else {
      groundSegments.push({ axis: road.axis, center: road.center, min: road.min, max: road.max });
    }
  }

  // 1. Collect all perpendicular ground-road intersections (strictly off bridges!)
  const xRoads = groundSegments.filter((r) => r.axis === 'x');
  const zRoads = groundSegments.filter((r) => r.axis === 'z');
  const intersections: Array<{ x: number; z: number }> = [];
  for (const xr of xRoads) {
    for (const zr of zRoads) {
      if (
        zr.center >= xr.min - 8 &&
        zr.center <= xr.max + 8 &&
        xr.center >= zr.min - 8 &&
        xr.center <= zr.max + 8
      ) {
        intersections.push({ x: zr.center, z: xr.center });
      }
    }
  }

  // Track open terminuses for clean road extensions
  const deadEnds: Array<{ x: number; z: number }> = [];

  for (const road of groundSegments) {
    const length = road.max - road.min;
    if (length < 4) continue;
    const mid = (road.max + road.min) * 0.5;
    const roadTex = textures.asphalt.clone();
    roadTex.needsUpdate = true;
    roadTex.repeat.set(1, Math.max(4, Math.round(length / 26)));

    // Layer 3 (X-axis road): top at baseY + 0.06m (center baseY + 0.02, height 0.08, polygonOffsetFactor -2)
    // Layer 4 (Z-axis road): top at baseY + 0.08m (center baseY + 0.04, height 0.08, polygonOffsetFactor -3)
    const roadY = baseY + (road.axis === 'z' ? 0.04 : 0.02);
    const polyFactor = road.axis === 'z' ? -3 : -2;
    const roadMesh = new THREE.Mesh(
      road.axis === 'z'
        ? new THREE.BoxGeometry(13.5, 0.08, length)
        : new THREE.BoxGeometry(length, 0.08, 13.5),
      new THREE.MeshStandardMaterial({
        map: roadTex,
        roughness: 0.88,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: polyFactor,
        polygonOffsetUnits: polyFactor,
      })
    );
    if (road.axis === 'x') {
      roadTex.rotation = Math.PI / 2;
      roadTex.center.set(0.5, 0.5);
    }
    roadMesh.position.set(
      road.axis === 'z' ? road.center : mid,
      roadY,
      road.axis === 'z' ? mid : road.center
    );
    roadMesh.receiveShadow = true;
    parent.add(roadMesh);

    // Extend any open outer city avenue smoothly outward toward the endless country highways (NO dead-end circle campuses!)
    const crossList = road.axis === 'z' ? xRoads : zRoads;
    const endChecks: Array<{ val: number; dir: 1 | -1; isBridge: boolean }> = [
      { val: road.min, dir: -1, isBridge: Boolean(road.isBridgeEndMin) },
      { val: road.max, dir: 1, isBridge: Boolean(road.isBridgeEndMax) },
    ];
    for (const ec of endChecks) {
      if (ec.isBridge) continue;
      let hasCross = false;
      for (const cr of crossList) {
        if (Math.abs(cr.center - ec.val) < 22 && road.center >= cr.min - 18 && road.center <= cr.max + 18) {
          hasCross = true;
          break;
        }
      }
      if (!hasCross) {
        deadEnds.push({
          x: road.axis === 'z' ? road.center : ec.val + ec.dir * 45,
          z: road.axis === 'z' ? ec.val + ec.dir * 45 : road.center,
        });
        const extLen = 90;
        const extTex = textures.asphalt.clone();
        extTex.needsUpdate = true;
        extTex.repeat.set(1, 4);
        if (road.axis === 'x') {
          extTex.rotation = Math.PI / 2;
          extTex.center.set(0.5, 0.5);
        }
        const extMesh = new THREE.Mesh(
          road.axis === 'z'
            ? new THREE.BoxGeometry(12.2, 0.08, extLen)
            : new THREE.BoxGeometry(extLen, 0.08, 12.2),
          new THREE.MeshStandardMaterial({
            map: extTex,
            roughness: 0.88,
            metalness: 0.04,
            polygonOffset: true,
            polygonOffsetFactor: polyFactor,
            polygonOffsetUnits: polyFactor,
          })
        );
        extMesh.position.set(
          road.axis === 'z' ? road.center : ec.val + ec.dir * (extLen * 0.5),
          roadY,
          road.axis === 'z' ? ec.val + ec.dir * (extLen * 0.5) : road.center
        );
        extMesh.receiveShadow = true;
        parent.add(extMesh);
      }
    }

    // Clip sidewalk segments around every perpendicular intersection so curbs NEVER block roads!
    let swSegments: Array<{ min: number; max: number }> = [{ min: road.min, max: road.max }];
    for (const cr of crossList) {
      if (road.center < cr.min - 12 || road.center > cr.max + 12) continue;
      const gapMin = cr.center - 11.4;
      const gapMax = cr.center + 11.4;
      const next: Array<{ min: number; max: number }> = [];
      for (const seg of swSegments) {
        if (seg.max <= gapMin || seg.min >= gapMax) {
          next.push(seg);
        } else {
          if (seg.min < gapMin - 2) next.push({ min: seg.min, max: gapMin });
          if (seg.max > gapMax + 2) next.push({ min: gapMax, max: seg.max });
        }
      }
      swSegments = next;
    }

    for (const seg of swSegments) {
      const segLen = seg.max - seg.min;
      if (segLen < 2) continue;
      const segMid = (seg.max + seg.min) * 0.5;
      // Layer 7: Raised sidewalk top at baseY + 0.16m (height 0.16, center baseY + 0.08)
      const swGeo =
        road.axis === 'z'
          ? new THREE.BoxGeometry(4.6, 0.16, segLen)
          : new THREE.BoxGeometry(segLen, 0.16, 4.6);
      const uv = swGeo.attributes.uv as THREE.BufferAttribute;
      const repeatAlong = Math.max(1, segLen / 8.0);
      for (let u = 0; u < uv.count; u++) {
        if (road.axis === 'z') {
          uv.setXY(u, uv.getX(u) * 0.8, uv.getY(u) * repeatAlong);
        } else {
          uv.setXY(u, uv.getX(u) * repeatAlong, uv.getY(u) * 0.8);
        }
      }
      for (const side of [-1, 1]) {
        const sw = new THREE.Mesh(swGeo, sidewalkMat);
        sw.position.set(
          road.axis === 'z' ? road.center + side * 9.0 : segMid,
          baseY + 0.08,
          road.axis === 'z' ? segMid : road.center + side * 9.0
        );
        sw.receiveShadow = true;
        parent.add(sw);
      }
    }
  }

  // 2. Outbound road extensions already seamlessly feed into the infinite countryside highway network (no cul-de-sac bulbs!)
  void deadEnds;
  void planterGrassMat;

  // 3. Layer 5: Flush Asphalt Intersection Caps (top at baseY + 0.10m) + Layer 6: 4-Way Zebra Crosswalks (top at baseY + 0.12m)!
  if (intersections.length > 0) {
    const capGeo = new THREE.BoxGeometry(14.4, 0.08, 14.4);
    const capInst = new THREE.InstancedMesh(capGeo, ixCapMat, intersections.length);
    const stripeGeo = new THREE.BoxGeometry(1, 0.02, 1);
    const stripeInst = new THREE.InstancedMesh(stripeGeo, crosswalkMat, intersections.length * 16);
    const dummy = new THREE.Object3D();
    let si = 0;

    intersections.forEach((ix, idx) => {
      dummy.position.set(ix.x, baseY + 0.06, ix.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      capInst.setMatrixAt(idx, dummy.matrix);

      for (let s = 0; s < 4; s++) {
        const off = -4.5 + s * 3.0;
        for (const dir of [-1, 1]) {
          dummy.position.set(ix.x + off, baseY + 0.11, ix.z + dir * 9.2);
          dummy.scale.set(1.1, 1, 3.0);
          dummy.updateMatrix();
          stripeInst.setMatrixAt(si++, dummy.matrix);
        }
        for (const dir of [-1, 1]) {
          dummy.position.set(ix.x + dir * 9.2, baseY + 0.11, ix.z + off);
          dummy.scale.set(3.0, 1, 1.1);
          dummy.updateMatrix();
          stripeInst.setMatrixAt(si++, dummy.matrix);
        }
      }
    });

    capInst.instanceMatrix.needsUpdate = true;
    stripeInst.instanceMatrix.needsUpdate = true;
    capInst.computeBoundingSphere();
    stripeInst.computeBoundingSphere();
    parent.add(capInst, stripeInst);
  }
}

// ======================= ARCHITECTURALLY GROUNDED HERO LANDMARKS =======================

function createEmpireStateBuilding(
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle
): THREE.Group {
  const g = new THREE.Group();
  const limestone = makeUrbanMat('#dcd4c6', uniforms, {
    roughness: 0.62,
    metalness: 0.12,
    style: 0.16,
    map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24),
  });
  const darkLimestone = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#b8afa0',
    roughness: 0.72,
    metalness: 0.1,
  });
  const trimMetal = makeMetalMat(textures, '#dbe3ed', 0.18, 0.92);
  const goldTrim = makeMetalMat(textures, '#eab308', 0.24, 0.88);
  const crownGlass = new THREE.MeshPhysicalMaterial({
    color: '#a8d4f5',
    emissive: '#60a5fa',
    emissiveIntensity: 0.35,
    roughness: 0.08,
    metalness: 0.58,
    clearcoat: 1.0,
  });
  const crownLightMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // Flagship Art Deco Setback Tiers obeying 1916 NYC Zoning Sky-Exposure Plane
  const tiers: Array<[number, number, number, number]> = [
    [76, 26, 52, 0],
    [60, 38, 42, 26],
    [44, 96, 32, 64],
    [34, 58, 25, 160],
    [24, 34, 19, 218],
    [16, 20, 15, 252],
  ];
  for (let ti = 0; ti < tiers.length; ti++) {
    const [w, h, d, yBase] = tiers[ti];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), limestone);
    mesh.position.y = yBase + h * 0.5;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);

    // Recessed Art Deco stepped corner wings on main shaft
    if (ti === 2 || ti === 3) {
      for (const sx of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(5.5, h * 0.86, d * 0.58), darkLimestone);
        wing.position.set(sx * (w * 0.5 + 1.8), yBase + h * 0.43, 0);
        wing.castShadow = true;
        g.add(wing);
      }
    }

    // Stepped Art Deco setback parapet & illuminated crown uplighting strips on upper tiers
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 2.0, 1.5, d + 2.0), trimMetal);
    ledge.position.y = yBase + h;
    g.add(ledge);

    if (ti >= 3) {
      const lightBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.8, d + 0.6), crownLightMat);
      lightBand.position.y = yBase + h - 1.2;
      g.add(lightBand);
    }
  }

  // Signature Empire State Vertical Chrome-Nickel Mullion Piers running up all 4 faces!
  for (const sx of [-16, -8, 0, 8, 16]) {
    const finF = new THREE.Mesh(new THREE.BoxGeometry(1.15, 162, 1.4), trimMetal);
    finF.position.set(sx, 145, 16.3);
    const finB = finF.clone();
    finB.position.z = -16.3;
    g.add(finF, finB);
  }
  for (const sz of [-10, 0, 10]) {
    const finL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 155, 1.15), trimMetal);
    finL.position.set(-22.2, 142, sz);
    const finR = finL.clone();
    finR.position.x = 22.2;
    g.add(finL, finR);
  }

  // Grand Art Deco 5th Ave Entrance Archway & Marquee
  const archFrame = new THREE.Mesh(new THREE.BoxGeometry(16, 12, 3.2), goldTrim);
  archFrame.position.set(0, 6, 26.2);
  const archGlass = new THREE.Mesh(new THREE.BoxGeometry(11.5, 9.5, 3.5), crownGlass);
  archGlass.position.set(0, 4.75, 26.2);
  g.add(archFrame, archGlass);

  // 86th-Floor Open Observation Deck Balustrade + 102nd-Floor Glass Drum + Ribbed Mooring Mast + Broadcast Needle
  const obsDeck = new THREE.Mesh(new THREE.BoxGeometry(19, 2.2, 17), trimMetal);
  obsDeck.position.y = 273;
  const deckRing = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.2, 4.5, 24), trimMetal);
  deckRing.position.y = 276.5;
  const mastGlass = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 6.8, 36, 20), crownGlass);
  mastGlass.position.y = 296;
  // 8 vertical Art Deco steel fins wrapping the mooring mast!
  for (let m = 0; m < 8; m++) {
    const ma = (m / 8) * Math.PI * 2;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.9, 38, 1.8), trimMetal);
    rib.position.set(Math.cos(ma) * 6.0, 296, Math.sin(ma) * 6.0);
    rib.rotation.y = -ma;
    g.add(rib);
  }
  const obsCap = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.8, 4.5, 20), crownLightMat);
  obsCap.position.y = 315.5;
  const spireLower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.5, 26, 12), trimMetal);
  spireLower.position.y = 330;
  const spireTip = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 1.1, 34, 10), trimMetal);
  spireTip.position.y = 359;
  g.add(obsDeck, deckRing, mastGlass, obsCap, spireLower, spireTip);

  addAviationBeacon(g, 0, 377, 0, '#ff453a');
  return g;
}

function createOneWTC(uniforms: UrbanShaderUniforms, textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const baseMat = makeUrbanMat('#7c8b9c', uniforms, { roughness: 0.42, metalness: 0.45, style: 0.72, map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.18, 0.18) });
  const glassMat = makeUrbanMat('#88bce3', uniforms, { roughness: 0.14, metalness: 0.68, style: 0.88, map: textures.metal, normalMap: textures.metalNormal, normalScale: new THREE.Vector2(0.08, 0.08) });
  const steelMat = makeMetalMat(textures, '#dce4ee', 0.2, 0.92);

  // Reinforced concrete blast-resistant cubic podium
  const podium = new THREE.Mesh(new THREE.BoxGeometry(50, 40, 50), baseMat);
  podium.position.y = 20;
  podium.castShadow = true;
  g.add(podium);

  // Tapering chamfered octagonal glass shaft
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(19, 31, 245, 8), glassMat);
  shaft.position.y = 40 + 122.5;
  shaft.rotation.y = Math.PI / 8;
  shaft.castShadow = true;
  g.add(shaft);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(14, 2.2, 12, 28), steelMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 288;
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 2.8, 68, 12), steelMat);
  antenna.position.y = 320;
  g.add(ring, antenna);

  addAviationBeacon(g, 0, 355, 0, '#38bdf8');
  return g;
}

function createChryslerBuilding(
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle
): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = makeUrbanMat('#dfd8ca', uniforms, { roughness: 0.62, metalness: 0.16, style: 0.22, map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.18, 0.18) });
  const chromeMat = makeMetalMat(textures, '#e4ecf5', 0.15, 0.96);

  const base = new THREE.Mesh(new THREE.BoxGeometry(44, 42, 44), stoneMat);
  base.position.y = 21;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(28, 152, 28), stoneMat);
  shaft.position.y = 42 + 76;
  shaft.castShadow = true;
  g.add(base, shaft);

  const crownPts = [
    new THREE.Vector2(15, 0),
    new THREE.Vector2(14.4, 11),
    new THREE.Vector2(12, 13),
    new THREE.Vector2(11.4, 23),
    new THREE.Vector2(9.2, 25),
    new THREE.Vector2(8.4, 34),
    new THREE.Vector2(6.2, 37),
    new THREE.Vector2(5.2, 45),
    new THREE.Vector2(2.4, 52),
    new THREE.Vector2(0.35, 84),
  ];
  const crown = new THREE.Mesh(new THREE.LatheGeometry(crownPts, 20), chromeMat);
  crown.position.y = 194;
  g.add(crown);

  addAviationBeacon(g, 0, 279, 0, '#fbbf24');
  return g;
}

function createStatueOfLiberty(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#cfc5b4', roughness: 0.82 });
  const graniteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, color: '#9a9489', roughness: 0.86 });
  // Smooth oxidized verdigris copper patina (NO metal diamond-grid texture!)
  const copperMat = new THREE.MeshStandardMaterial({
    color: '#67b09a',
    roughness: 0.56,
    metalness: 0.28,
  });
  const copperShadowMat = new THREE.MeshStandardMaterial({
    color: '#4e8f7b',
    roughness: 0.64,
    metalness: 0.24,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#d97706',
    emissiveIntensity: 0.9,
    roughness: 0.22,
    metalness: 0.88,
  });
  const flameMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#f59e0b',
    emissiveIntensity: 2.8,
  });

  // Liberty Island + 11-pointed Fort Wood Star Bastion + Stepped Granite Pedestal
  const island = new THREE.Mesh(
    new THREE.CylinderGeometry(58, 72, 9, 16),
    new THREE.MeshStandardMaterial({ map: textures.grass, normalMap: textures.grassNormal, normalScale: new THREE.Vector2(0.18, 0.18), roughness: 0.9 })
  );
  island.position.y = 0.5;
  const seawall = new THREE.Mesh(new THREE.CylinderGeometry(59, 61, 3.2, 16), graniteMat);
  seawall.position.y = 3.6;
  const starBase = new THREE.Mesh(new THREE.CylinderGeometry(24, 28, 16, 11), graniteMat);
  starBase.position.y = 13;
  const pedLower = new THREE.Mesh(new THREE.BoxGeometry(19, 14, 19), stoneMat);
  pedLower.position.y = 28;
  const pedUpper = new THREE.Mesh(new THREE.BoxGeometry(15.2, 20, 15.2), stoneMat);
  pedUpper.position.y = 45;
  const pedCornice = new THREE.Mesh(new THREE.BoxGeometry(17.5, 2.4, 17.5), stoneMat);
  pedCornice.position.y = 55.8;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.0, 11.5), copperShadowMat);
  plinth.position.y = 58.2;
  g.add(island, seawall, starBase, pedLower, pedUpper, pedCornice, plinth);

  // Sculpted Classical Lady Liberty (layered flowing drapery folds, sash, tablet, diadem crown & raised torch!)
  const robeLower = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 7.6, 20, 16), copperMat);
  robeLower.position.y = 69.5;
  robeLower.castShadow = true;
  const robeTorso = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.6, 14, 16), copperMat);
  robeTorso.position.y = 85.5;
  robeTorso.scale.set(1.12, 1.0, 0.82);
  g.add(robeLower, robeTorso);

  // Vertical classical drapery folds + diagonal toga mantle sash
  for (let f = -3; f <= 3; f++) {
    const a = (f / 7) * Math.PI * 1.1;
    const pleat = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.1, 30, 8), f % 2 === 0 ? copperMat : copperShadowMat);
    pleat.position.set(Math.sin(a) * 4.8, 74.5, Math.cos(a) * 4.4);
    g.add(pleat);
  }
  const togaSash = new THREE.Mesh(new THREE.BoxGeometry(7.2, 14, 2.4), copperShadowMat);
  togaSash.position.set(0.4, 83.5, 2.8);
  togaSash.rotation.z = -0.36;

  // Shoulders + Left Arm holding the JULY IV MDCCLXXVI Tablet
  const shoulders = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.0, 3.2, 12), copperMat);
  shoulders.scale.set(1.28, 1.0, 0.72);
  shoulders.position.y = 91.2;
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 11, 10), copperMat);
  leftArm.position.set(-4.6, 86.2, 1.8);
  leftArm.rotation.z = 0.28;
  leftArm.rotation.x = -0.32;
  const tablet = new THREE.Mesh(new THREE.BoxGeometry(3.4, 6.2, 1.1), copperShadowMat);
  tablet.position.set(-4.4, 86.8, 3.9);
  tablet.rotation.y = 0.25;
  tablet.rotation.z = 0.14;
  g.add(togaSash, shoulders, leftArm, tablet);

  // Sculpted Neck, Classical Head & 7-Ray Diadem Crown
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.7, 2.6, 10), copperMat);
  neck.position.y = 93.6;
  const head = new THREE.Mesh(new THREE.SphereGeometry(2.55, 14, 12), copperMat);
  head.scale.set(0.92, 1.14, 0.98);
  head.position.y = 96.4;
  const crownBand = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.42, 8, 18), copperShadowMat);
  crownBand.rotation.x = Math.PI / 2 - 0.18;
  crownBand.position.set(0, 97.9, 0.25);
  g.add(neck, head, crownBand);

  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 6) * Math.PI * 0.92;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.42, 4.4, 6), copperMat);
    spike.position.set(Math.sin(a) * 3.7, 98.8 + Math.cos(a) * 1.1, 0.55 + Math.cos(a) * 0.9);
    spike.rotation.z = -a * 0.72;
    g.add(spike);
  }

  // Raised Right Arm + Torch Balcony + Golden Flame
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.4, 19.5, 10), copperMat);
  arm.position.set(4.8, 99.8, 1.2);
  arm.rotation.z = -0.18;
  const torchBalcony = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.3, 2.8, 12), copperShadowMat);
  torchBalcony.position.set(6.5, 109.6, 1.2);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(1.55, 4.8, 10), flameMat);
  flame.position.set(6.5, 113.2, 1.2);
  const torchTrim = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.28, 8, 16), goldMat);
  torchTrim.rotation.x = Math.PI / 2;
  torchTrim.position.set(6.5, 110.8, 1.2);
  g.add(arm, torchBalcony, torchTrim, flame);

  return g;
}

function createBigBenClockTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fef9d7';
  ctx.fillRect(0, 0, 256, 256);

  // Ornate gilded Gothic clock face rings
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  // 12 Roman-style Gothic hour ticks & inner gilded filigree ring
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(numerals[i], 128 + Math.cos(a) * 80, 128 + Math.sin(a) * 80);
  }
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 128, 56, 0, Math.PI * 2);
  ctx.stroke();

  // Iconic Gothic iron hour & minute hands set to 10:10
  ctx.strokeStyle = '#0f172a';
  ctx.lineCap = 'round';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(92, 92);
  ctx.stroke();

  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(186, 86);
  ctx.stroke();

  ctx.fillStyle = '#b45309';
  ctx.beginPath();
  ctx.arc(128, 128, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBigBen(uniforms: UrbanShaderUniforms, textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = makeUrbanMat('#d9c8a4', uniforms, {
    roughness: 0.7,
    metalness: 0.1,
    style: 0.12,
    map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24),
  });
  const trimStone = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#c7b48b',
    roughness: 0.78,
  });
  const roofMat = makeMetalMat(textures, '#273549', 0.42, 0.58);
  const goldMat = makeMetalMat(textures, '#eab308', 0.22, 0.92);
  const clockTex = createBigBenClockTexture();
  const clockFaceMat = new THREE.MeshStandardMaterial({
    map: clockTex,
    emissive: '#fde68a',
    emissiveMap: clockTex,
    emissiveIntensity: 0.75,
    roughness: 0.3,
  });

  // Palace of Westminster Gothic Parliamentary Wing + Pitched Slate Roof + Turret Spires!
  const palace = new THREE.Mesh(new THREE.BoxGeometry(102, 26, 30), stoneMat);
  palace.position.set(-44, 13, 0);
  palace.castShadow = true;
  const palaceRoof = new THREE.Mesh(new THREE.BoxGeometry(100, 6.5, 22), roofMat);
  palaceRoof.position.set(-44, 29, 0);
  g.add(palace, palaceRoof);
  for (let b = 0; b < 7; b++) {
    const bx = -90 + b * 15;
    const buttress = new THREE.Mesh(new THREE.BoxGeometry(2.4, 30, 32.2), trimStone);
    buttress.position.set(bx, 15, 0);
    const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(1.4, 7.5, 4), goldMat);
    pinnacle.position.set(bx, 33.5, 14.5);
    g.add(buttress, pinnacle);
  }

  // Elizabeth Tower Gothic Shaft with Vertical Limestone Fluting & Corner Buttresses
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(19.5, 10, 19.5), trimStone);
  plinth.position.y = 5;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(16, 72, 16), stoneMat);
  shaft.position.y = 44;
  shaft.castShadow = true;
  g.add(plinth, shaft);

  for (const cx of [-8.1, 8.1]) {
    for (const cz of [-8.1, 8.1]) {
      const cornerPier = new THREE.Mesh(new THREE.BoxGeometry(2.4, 82, 2.4), trimStone);
      cornerPier.position.set(cx, 41, cz);
      g.add(cornerPier);
    }
  }

  // Ornate Gilded Clock Stage with 4 High-Detail Clock Faces, Bezels & Corner Turrets
  const clockCornice = new THREE.Mesh(new THREE.BoxGeometry(20.5, 2.2, 20.5), goldMat);
  clockCornice.position.y = 77;
  const clockBox = new THREE.Mesh(new THREE.BoxGeometry(18.5, 19, 18.5), stoneMat);
  clockBox.position.y = 87.5;
  const upperCornice = new THREE.Mesh(new THREE.BoxGeometry(21, 2.4, 21), trimStone);
  upperCornice.position.y = 97.5;
  g.add(clockCornice, clockBox, upperCornice);

  const dialGeo = new THREE.PlaneGeometry(12.2, 12.2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(6.35, 0.55, 8, 28), goldMat);
    bezel.position.set(Math.sin(a) * 9.35, 87.5, Math.cos(a) * 9.35);
    bezel.rotation.y = a;
    const dial = new THREE.Mesh(dialGeo, clockFaceMat);
    dial.position.set(Math.sin(a) * 9.42, 87.5, Math.cos(a) * 9.42);
    dial.rotation.y = a;
    g.add(bezel, dial);
  }

  // Open Gothic Belfry Lantern Arcade (housing Big Ben bell!) + Steep Cast-Iron Spire + Gilded Finial
  const belfryBase = new THREE.Mesh(new THREE.BoxGeometry(15.2, 11, 15.2), roofMat);
  belfryBase.position.y = 104;
  for (const bx of [-6.8, 0, 6.8]) {
    for (const bz of [-6.8, 6.8]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 11, 6), goldMat);
      col.position.set(bx, 104, bz);
      g.add(col);
    }
  }
  const spireLower = new THREE.Mesh(new THREE.ConeGeometry(12.2, 22, 4), roofMat);
  spireLower.rotation.y = Math.PI / 4;
  spireLower.position.y = 119;
  const lanternCrown = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 8, 8), goldMat);
  lanternCrown.position.y = 128;
  const spireTop = new THREE.Mesh(new THREE.ConeGeometry(4.2, 15, 4), roofMat);
  spireTop.rotation.y = Math.PI / 4;
  spireTop.position.y = 138;
  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 7, 8), goldMat);
  finial.position.y = 148;
  g.add(belfryBase, spireLower, lanternCrown, spireTop, finial);
  addAviationBeacon(g, 0, 152, 0, '#fbbf24');
  return g;
}

function createTheShard(uniforms: UrbanShaderUniforms, textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const glassMat = makeUrbanMat('#9ecbf0', uniforms, { roughness: 0.12, metalness: 0.76, style: 0.88, map: textures.metal, normalMap: textures.metalNormal, normalScale: new THREE.Vector2(0.08, 0.08) });
  const ribMat = makeMetalMat(textures, '#d8e3ef', 0.22, 0.88);
  const core = new THREE.Mesh(new THREE.ConeGeometry(28, 265, 8, 1, false), glassMat);
  core.position.y = 132.5;
  core.castShadow = true;
  g.add(core);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const h = 215 + (i % 3) * 24;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(6.5, h, 1.6), ribMat);
    fin.position.set(Math.cos(angle) * 9.5, h * 0.5, Math.sin(angle) * 9.5);
    fin.rotation.y = -angle;
    fin.rotation.z = 0.08;
    g.add(fin);
  }
  addAviationBeacon(g, 0, 268, 0, '#ff453a');
  return g;
}

function createGherkin(uniforms: UrbanShaderUniforms, textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const glassMat = makeUrbanMat('#6d9cb5', uniforms, { roughness: 0.16, metalness: 0.68, style: 0.82, map: textures.metal, normalMap: textures.metalNormal, normalScale: new THREE.Vector2(0.08, 0.08) });
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = t * 175;
    const r = Math.sin(t * Math.PI * 0.88 + 0.18) * 24.5 * (1.0 - t * 0.25);
    pts.push(new THREE.Vector2(Math.max(0.5, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 22);
  const mesh = new THREE.Mesh(geo, glassMat);
  mesh.castShadow = true;
  g.add(mesh);

  const diagridMat = makeMetalMat(textures, '#2b3947', 0.3, 0.85);
  diagridMat.wireframe = true;
  const grid = new THREE.Mesh(geo, diagridMat);
  grid.scale.set(1.008, 1.0, 1.008);
  g.add(grid);
  return g;
}

function createTowerBridge(uniforms: UrbanShaderUniforms, textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = makeUrbanMat('#d5cab6', uniforms, {
    roughness: 0.74,
    metalness: 0.08,
    style: 0.1,
    map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24),
  });
  const slateMat = makeMetalMat(textures, '#395570', 0.42, 0.45);
  const steelBlue = makeMetalMat(textures, '#5294cf', 0.34, 0.7);

  const spanLength = 210;
  const halfSpan = spanLength * 0.5;
  const deckY = 16;
  const deckThick = 2.8;
  const deckTopY = deckY + deckThick * 0.5; // 17.4

  const deckTex = textures.asphalt.clone();
  deckTex.needsUpdate = true;
  deckTex.repeat.set(1, 12);
  const roadMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.78 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(17, deckThick, spanLength), roadMat);
  deck.position.y = deckY;
  deck.receiveShadow = true;
  g.add(deck);

  for (const sx of [-8.2, 8.2]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.3, spanLength), steelBlue);
    rail.position.set(sx, deckTopY + 0.65, 0);
    g.add(rail);
  }

  // Smoothly graded 58m approach ramps on North & South ends touching down flush at y = 0.08
  const rampLen = 58;
  const dy = deckTopY - 0.08;
  const hyp = Math.hypot(rampLen, dy);
  const slopeAngle = Math.atan2(dy, rampLen);
  const rampThick = 1.4;
  for (const endDir of [-1, 1]) {
    const zMid = endDir * (halfSpan + rampLen * 0.5);
    const yMid = (deckTopY + 0.08) * 0.5;
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(16.4, rampThick, hyp + 0.5), roadMat);
    ramp.position.set(
      0,
      yMid - rampThick * 0.5 * Math.cos(slopeAngle),
      zMid - endDir * rampThick * 0.5 * Math.sin(slopeAngle)
    );
    ramp.rotation.x = endDir * slopeAngle;
    ramp.receiveShadow = true;
    g.add(ramp);

    for (const sx of [-7.9, 7.9]) {
      const rRail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, hyp + 0.4), steelBlue);
      rRail.position.set(sx, yMid + 0.6 * Math.cos(slopeAngle), zMid + endDir * 0.6 * Math.sin(slopeAngle));
      rRail.rotation.x = endDir * slopeAngle;
      g.add(rRail);
    }

    for (const rFrac of [0.28, 0.62]) {
      const rz = endDir * (halfSpan + rampLen * rFrac);
      const surfY = THREE.MathUtils.lerp(deckTopY, 0.08, rFrac);
      const underTopY = surfY - rampThick / Math.cos(slopeAngle) - 0.55;
      if (underTopY > 2.0) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.3, 2.6), stoneMat);
        cap.position.set(0, underTopY - 0.65, rz);
        g.add(cap);
        const colH = underTopY - 1.3 + 2.0;
        for (const px of [-5.8, 5.8]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(2.2, colH, 2.4), stoneMat);
          col.position.set(px, -2.0 + colH * 0.5, rz);
          g.add(col);
        }
      }
    }
  }

  for (const zPos of [-62, 62]) {
    // Deep riverbed masonry pier (strictly below deck!) + open portal arch towers (traffic drives cleanly through!)
    const pier = new THREE.Mesh(new THREE.BoxGeometry(26, 22, 24), stoneMat);
    pier.position.set(0, 3.4, zPos);
    g.add(pier);

    for (const xCol of [-10.2, 10.2]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(5.2, 68, 17), stoneMat);
      col.position.set(xCol, 48, zPos);
      col.castShadow = true;
      g.add(col);
    }
    const upperTower = new THREE.Mesh(new THREE.BoxGeometry(25, 34, 17), stoneMat);
    upperTower.position.set(0, 65, zPos);
    g.add(upperTower);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(14, 22, 4), slateMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 93, zPos);
    g.add(roof);
  }

  for (const xSide of [-6.4, 6.4]) {
    const walkway = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, 124), steelBlue);
    walkway.position.set(xSide, 62, 0);
    g.add(walkway);
  }

  for (const xSide of [-9.4, 9.4]) {
    for (const dir of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xSide, 68, dir * 62),
        new THREE.Vector3(xSide, 34, dir * 86),
        new THREE.Vector3(xSide, 18.5, dir * 104),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.9, 6, false), steelBlue));
    }
  }
  return g;
}

function createLondonEye(textures: ProceduralTextureBundle): { group: THREE.Group; wheel: THREE.Group } {
  const group = new THREE.Group();
  const steelMat = makeMetalMat(textures, '#e2e8f0', 0.22, 0.9);
  const concreteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, color: '#94a3b8', roughness: 0.85 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#a5d8ff', roughness: 0.1, metalness: 0.35, clearcoat: 1 });

  // Grounded concrete riverfront abutment + EXACT connected A-frame steel legs & backstay tension cables!
  const hubPos = new THREE.Vector3(0, 66, 0);
  const footL = new THREE.Vector3(-24, 0, -28);
  const footR = new THREE.Vector3(24, 0, -28);
  const backAnchorL = new THREE.Vector3(-18, 0, -68);
  const backAnchorR = new THREE.Vector3(18, 0, -68);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(58, 6, 48), concreteMat);
  plinth.position.set(0, -1, -42);
  group.add(plinth);

  group.add(
    createStrutBetween(footL, hubPos, 1.5, 2.3, steelMat, 12),
    createStrutBetween(footR, hubPos, 1.5, 2.3, steelMat, 12),
    createStrutBetween(backAnchorL, hubPos, 0.45, 0.45, steelMat, 8),
    createStrutBetween(backAnchorR, hubPos, 0.45, 0.45, steelMat, 8)
  );

  const wheel = new THREE.Group();
  wheel.position.copy(hubPos);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(54, 1.65, 10, 48), steelMat));
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(48, 0.85, 8, 36), steelMat));

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 10, 16), steelMat);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);

  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 108, 6), steelMat);
    spoke.rotation.z = a;
    wheel.add(spoke);

    const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(2.3, 3.8, 6, 10), glassMat);
    capsule.position.set(Math.cos(a) * 55.6, Math.sin(a) * 55.6, 0);
    capsule.rotation.z = a + Math.PI / 2;
    wheel.add(capsule);
  }
  group.add(wheel);
  return { group, wheel };
}

function createLatticeTower(
  variant: 'eiffel' | 'tokyo' | 'skytree',
  textures: ProceduralTextureBundle
): THREE.Group {
  const g = new THREE.Group();
  const isTokyo = variant === 'tokyo';
  const isSkytree = variant === 'skytree';
  const isEiffel = variant === 'eiffel';
  const height = isSkytree ? 340 : 255;
  const baseRadius = isSkytree ? 32 : 44;

  const mainMat = makeMetalMat(
    textures,
    isTokyo ? '#e03e2d' : isSkytree ? '#dce6f2' : '#736559',
    isSkytree ? 0.25 : 0.44,
    0.72
  );
  const accentMat = makeMetalMat(
    textures,
    isTokyo ? '#f8fafc' : isSkytree ? '#94a3b8' : '#8d7d70',
    0.32,
    0.68
  );
  const concreteMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#cbc2b2', roughness: 0.86 });

  const radiusAtT = (t: number): number => {
    if (isSkytree) return THREE.MathUtils.lerp(baseRadius, 4.8, Math.pow(t, 0.72));
    // Authentic Eiffel/Tokyo exponential curve profile
    return baseRadius * Math.pow(1 - t * 0.905, 1.65) + 3.2;
  };

  const legCount = isSkytree ? 3 : 4;
  const legCurves: THREE.CatmullRomCurve3[] = [];
  for (let i = 0; i < legCount; i++) {
    const angle = (i / legCount) * Math.PI * 2 + Math.PI / 4;
    const bx = Math.cos(angle) * baseRadius;
    const bz = Math.sin(angle) * baseRadius;

    // Grounded cut-stone masonry footing piers under each structural leg
    const footing = new THREE.Mesh(new THREE.BoxGeometry(14, 7.5, 14), concreteMat);
    footing.position.set(bx, 2.2, bz);
    g.add(footing);

    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 12; s++) {
      const t = s / 12;
      const r = radiusAtT(t);
      pts.push(new THREE.Vector3(Math.cos(angle) * r, t * height, Math.sin(angle) * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    legCurves.push(curve);
    const leg = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, isEiffel ? 2.4 : 2.6, 6, false), mainMat);
    leg.castShadow = true;
    g.add(leg);
  }

  // Iconic Semi-Circular Ornamental Ironwork Base Arches spanning all 4 sides of Eiffel Tower!
  if (isEiffel) {
    for (let i = 0; i < 4; i++) {
      const a0 = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const a1 = ((i + 1) / 4) * Math.PI * 2 + Math.PI / 4;
      const archPts: THREE.Vector3[] = [];
      for (let s = 0; s <= 14; s++) {
        const u = s / 14;
        const p0 = new THREE.Vector3(Math.cos(a0) * baseRadius * 0.88, 12, Math.sin(a0) * baseRadius * 0.88);
        const p1 = new THREE.Vector3(Math.cos(a1) * baseRadius * 0.88, 12, Math.sin(a1) * baseRadius * 0.88);
        const pt = new THREE.Vector3().lerpVectors(p0, p1, u);
        pt.y += Math.sin(u * Math.PI) * 34;
        archPts.push(pt);
      }
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 16, 1.55, 6, false), accentMat));
    }
  }

  // Hollow Open-Lattice Horizontal Girders + Diagonal X-Bracing Trusses (NO solid flat slabs!)
  const levels = isSkytree ? 12 : 11;
  for (let l = 1; l < levels; l++) {
    const t0 = (l - 1) / levels;
    const t1 = l / levels;
    const y0 = t0 * height;
    const y1 = t1 * height;
    if (l === 1 && isEiffel) continue; // Keep base open beneath Eiffel's signature arches!

    const levelMat = isTokyo && l % 2 === 1 ? accentMat : mainMat;
    for (let i = 0; i < legCount; i++) {
      const next = (i + 1) % legCount;
      const p0a = legCurves[i].getPoint(t0);
      const p0b = legCurves[next].getPoint(t0);
      const p1a = legCurves[i].getPoint(t1);
      const p1b = legCurves[next].getPoint(t1);

      // Horizontal perimeter truss beam
      g.add(createStrutBetween(p1a, p1b, 0.72, 0.72, levelMat, 6));
      // Diagonal X-bracing iron struts between levels
      if (y0 > 24 && y1 < height - 10) {
        g.add(createStrutBetween(p0a, p1b, 0.42, 0.42, levelMat, 5));
        g.add(createStrutBetween(p0b, p1a, 0.42, 0.42, levelMat, 5));
      }
    }
  }

  // Sculpted Observation Decks (Open Gallery Decks with Balcony Railings!)
  const addObservationDeck = (y: number, halfW: number, deckH: number) => {
    if (isSkytree) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(halfW, halfW * 1.08, deckH, 24), accentMat);
      ring.position.y = y;
      g.add(ring);
      return;
    }
    const rimThickness = Math.max(3.6, halfW * 0.24);
    for (const s of [-1, 1]) {
      const beamX = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, deckH, rimThickness), accentMat);
      beamX.position.set(0, y, s * (halfW - rimThickness * 0.5));
      const beamZ = new THREE.Mesh(new THREE.BoxGeometry(rimThickness, deckH, halfW * 2 - rimThickness * 2), accentMat);
      beamZ.position.set(s * (halfW - rimThickness * 0.5), y, 0);
      g.add(beamX, beamZ);
    }
  };
  addObservationDeck(isSkytree ? height * 0.56 : height * 0.23, isSkytree ? 17 : 26, 6.2);
  addObservationDeck(isSkytree ? height * 0.74 : height * 0.48, isSkytree ? 11.5 : 15, 5.4);
  if (!isSkytree) {
    const summitDeck = new THREE.Mesh(new THREE.BoxGeometry(11, 7.5, 11), accentMat);
    summitDeck.position.y = height - 4;
    g.add(summitDeck);
  }

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 2.4, 54, 12), accentMat);
  spire.position.y = height + 27;
  g.add(spire);
  addAviationBeacon(g, 0, height + 55, 0, isSkytree ? '#38bdf8' : isTokyo ? '#ff3b30' : '#fbbf24');
  return g;
}

function createArcDeTriomphe(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone,
    normalMap: textures.sandstoneNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    color: '#e5dccb',
    roughness: 0.76,
  });
  const reliefMat = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    color: '#d4c9b4',
    roughness: 0.82,
  });
  const shadowVaultMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone,
    color: '#a89d8a',
    roughness: 0.88,
  });

  // Stepped masonry plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(56, 3.2, 28), stoneMat);
  plinth.position.y = 1.6;
  plinth.receiveShadow = true;
  g.add(plinth);

  // True curved triumphal arch silhouette via ExtrudeGeometry with semicircular cutout
  const archShape = new THREE.Shape();
  archShape.moveTo(-24.5, 3.0);
  archShape.lineTo(-24.5, 39.5);
  archShape.lineTo(24.5, 39.5);
  archShape.lineTo(24.5, 3.0);
  archShape.lineTo(8.5, 3.0);
  archShape.lineTo(8.5, 21.0);
  archShape.absarc(0, 21.0, 8.5, 0, Math.PI, false);
  archShape.lineTo(-8.5, 3.0);
  archShape.closePath();
  const mainBodyGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 22,
    bevelEnabled: true,
    bevelThickness: 0.35,
    bevelSize: 0.35,
    bevelSegments: 2,
    curveSegments: 20,
  });
  mainBodyGeo.translate(0, 0, -11);
  const mainBody = new THREE.Mesh(mainBodyGeo, stoneMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  g.add(mainBody);

  // Sculpted front/back haut-relief plinths flanking the central arch
  for (const sx of [-16.5, 16.5]) {
    for (const sz of [-11.3, 11.3]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(9.2, 11.5, 1.1), reliefMat);
      panel.position.set(sx, 11.5, sz);
      panel.castShadow = true;
      g.add(panel);
      const baseMolding = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.2, 1.6), shadowVaultMat);
      baseMolding.position.set(sx, 4.4, sz);
      g.add(baseMolding);
    }
  }

  // Stepped classical entablature cornice + sculpted frieze band + attic story
  const frieze = new THREE.Mesh(new THREE.BoxGeometry(50.2, 3.4, 23.6), reliefMat);
  frieze.position.y = 39.2;
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(53.4, 2.4, 26.8), stoneMat);
  cornice.position.y = 42.1;
  cornice.castShadow = true;
  const attic = new THREE.Mesh(new THREE.BoxGeometry(49.2, 7.6, 22.8), stoneMat);
  attic.position.y = 47.0;
  attic.castShadow = true;
  const topCrown = new THREE.Mesh(new THREE.BoxGeometry(51.6, 1.8, 25.2), reliefMat);
  topCrown.position.y = 51.6;
  g.add(frieze, cornice, attic, topCrown);

  // Eternal flame bronze ring on ground under central vault
  const flameRing = new THREE.Mesh(
    new THREE.CylinderGeometry(1.6, 1.9, 0.35, 16),
    new THREE.MeshStandardMaterial({ color: '#453f37', roughness: 0.55, metalness: 0.65 })
  );
  flameRing.position.set(0, 3.2, 0);
  g.add(flameRing);
  return g;
}

/**
 * Great Pyramids of Giza, Great Sphinx, Sahara Dunes, Bounded Nile Oasis & Dry Elevated Cairo District
 * Uses shared getGizaDesertHeightAt() so dunes stitch seamlessly forever AND water NEVER floods Cairo!
 */
function buildGizaPlateau(
  parent: THREE.Group,
  textures: ProceduralTextureBundle,
  uniforms: UrbanShaderUniforms,
  roadSpecs: RoadLaneSpec[]
): void {
  // Continuous unified Giza desert heightfield is rendered by infiniteWorld.ts (zero edge cliffs or Z-fighting!)

  // ULTRA-DETAILED WEATHERED STEPPED PYRAMIDS (NO sterile smooth geometric cones!)
  const khufu = createDetailedWeatheredPyramid(220, 146, textures, {
    seed: 101,
    hasRemnantCasingCap: false,
    truncatedTop: true,
    hasEntranceNiche: true,
  });
  khufu.position.y = getGizaDesertHeightAt(0, 0) - 0.8;

  const khafre = createDetailedWeatheredPyramid(205, 138, textures, {
    seed: 202,
    hasRemnantCasingCap: true,
    truncatedTop: false,
    hasEntranceNiche: true,
  });
  khafre.position.set(-225, getGizaDesertHeightAt(-225, -210) - 0.8, -210);

  const menkaure = createDetailedWeatheredPyramid(108, 68, textures, {
    seed: 303,
    hasRemnantCasingCap: false,
    truncatedTop: true,
    hasEntranceNiche: false,
  });
  menkaure.position.set(-415, getGizaDesertHeightAt(-415, -370) - 0.8, -370);
  parent.add(khufu, khafre, menkaure);

  for (let i = 0; i < 3; i++) {
    const qz = -48 + i * 48;
    const queen = createDetailedWeatheredPyramid(42, 28, textures, {
      seed: 410 + i * 17,
      truncatedTop: true,
    });
    queen.position.set(145, getGizaDesertHeightAt(145, qz) - 0.6, qz);
    parent.add(queen);
  }

  // Weathered Sculpted Great Sphinx of Giza (eroded limestone bedrock strata + masonry-patched paws!)
  const sphinx = new THREE.Group();
  const sphinxMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#d4ae76', roughness: 0.9 });
  const repairMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#c49d68', roughness: 0.92 });
  const bodyGeo = perturbGeometryWatertight(new THREE.BoxGeometry(16, 13, 44, 4, 4, 6), {
    amplitudeX: 0.9,
    amplitudeY: 0.65,
    amplitudeZ: 0.9,
    seed: 777,
    keepBottomFlat: true,
  });
  const body = new THREE.Mesh(bodyGeo, sphinxMat);
  body.position.set(0, 6.5, 0);
  body.castShadow = true;
  sphinx.add(body);
  for (const px of [-5.2, 5.2]) {
    const pawGeo = perturbGeometryWatertight(new THREE.BoxGeometry(4.4, 4.6, 23, 2, 2, 4), {
      amplitudeX: 0.35,
      amplitudeY: 0.35,
      amplitudeZ: 0.4,
      seed: px > 0 ? 781 : 787,
      keepBottomFlat: true,
    });
    const paw = new THREE.Mesh(pawGeo, repairMat);
    paw.position.set(px, 2.3, 28);
    sphinx.add(paw);
  }
  const nemesGeo = perturbGeometryWatertight(new THREE.ConeGeometry(9.4, 13.8, 6, 3), {
    amplitudeX: 0.55,
    amplitudeY: 0.45,
    amplitudeZ: 0.55,
    seed: 791,
  });
  const headdress = new THREE.Mesh(nemesGeo, sphinxMat);
  headdress.rotation.y = Math.PI / 6;
  headdress.position.set(0, 17, 16);
  const faceGeo = perturbGeometryWatertight(new THREE.BoxGeometry(7.2, 8.2, 7.6, 3, 3, 3), {
    amplitudeX: 0.48,
    amplitudeY: 0.42,
    amplitudeZ: 0.48,
    seed: 797,
  });
  const face = new THREE.Mesh(faceGeo, sphinxMat);
  face.position.set(0, 16.5, 18.2);
  sphinx.add(headdress, face);
  sphinx.position.set(175, getGizaDesertHeightAt(175, 145) - 0.4, 145);
  sphinx.rotation.y = Math.PI * 0.42;
  parent.add(sphinx);

  // Bounded Nile Palm Oasis elevated cleanly on the desert plateau (self-contained blue pond, ZERO overflow!)
  const oasisGroup = new THREE.Group();
  oasisGroup.position.y = getGizaDesertHeightAt(340, -140);
  addGrassPark(oasisGroup, textures, {
    x: 340,
    z: -140,
    width: 190,
    depth: 520,
    treeCount: 110,
    seed: 909,
    palmStyle: true,
    hasPond: true,
  });
  parent.add(oasisGroup);

  // Nile Valley Hay Farm beside the Oasis (grounded on dry desert terrain!)
  const farmG = new THREE.Group();
  farmG.position.y = getGizaDesertHeightAt(360, 265);
  addOutskirtFarmAndHay(farmG, textures, 360, 265, 611);
  parent.add(farmG);

  // Dry, elevated Cairo District using Imperfect Stucco Vernacular Architecture (ZERO sterile cubes or flooding!)
  const cairoMat = makeUrbanMat('#d1c2aa', uniforms, { roughness: 0.76, metalness: 0.08, style: 0.22, map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.22, 0.22) });
  const cairoArch = createImperfectBuildingArchetypes();
  const cairoCount = 220;
  const cairoBlocks = new THREE.InstancedMesh(cairoArch.stuccoVilla, cairoMat, cairoCount);
  const rand = mulberry32(606);
  const dummy = new THREE.Object3D();
  const cCol = new THREE.Color();
  for (let i = 0; i < cairoCount; i++) {
    const cx = 465 + rand() * 440;
    const cz = -580 + rand() * 940;
    const gy = getGizaDesertHeightAt(cx, cz);
    const h = 14 + rand() * 42;
    dummy.position.set(cx, gy - 0.5, cz);
    dummy.rotation.set(0, Math.floor(rand() * 4) * (Math.PI / 2) + (rand() - 0.5) * 0.08, 0);
    dummy.scale.set(14 + rand() * 18, h, 14 + rand() * 18);
    dummy.updateMatrix();
    cairoBlocks.setMatrixAt(i, dummy.matrix);
    cCol.set('#d4c3a7').offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.12);
    cairoBlocks.setColorAt(i, cCol);
  }
  cairoBlocks.instanceMatrix.needsUpdate = true;
  if (cairoBlocks.instanceColor) cairoBlocks.instanceColor.needsUpdate = true;
  cairoBlocks.computeBoundingSphere();
  parent.add(cairoBlocks);

  const roadBaseY = getGizaDesertHeightAt(245, 0);
  roadSpecs.push(
    { axis: 'z', center: 245, min: -460, max: 460 },
    { axis: 'x', center: 215, min: -160, max: 460 }
  );
  addAvenueRoadGrid(parent, textures, roadSpecs, roadBaseY);
  addUrbanGritAlleywaysAndLitter(parent, textures, roadSpecs, 606);
}

/**
 * Structurally Realistic Metropolitan District obeying Architectural Laws:
 * - Uses computeStructuralEnvelope() so every tower has a grounded wider podium,
 *   slenderness-capped shaft, sky-exposure setback tier, and inset mechanical penthouse
 * - Mixes Glass Skyscrapers, Brick Brownstones, Industrial Warehouses, and Outskirt Hay Farms
 * - Clipped Roads (ZERO cars ever driving through Central Park or parks!)
 * - River Waterfront Seawalls + seamless stitching into Infinite Procedural Chunks outside!
 * - Alleyways, Dirt Marks, Dumpsters, Streetlamps & Urban Litter
 */
function populateExpandedUrbanDistrict(
  parent: THREE.Group,
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle,
  config: {
    seed: number;
    cityLabel?: string;
    buildingCount: number;
    maxHeight: number;
    spreadRadius: number;
    haussmannMode?: boolean;
    clearCenters: Array<{ x: number; z: number; r: number }>;
    clearCorridors?: Array<{ xMin: number; xMax: number; zMin: number; zMax: number }>;
    parkZones: ParkZoneRect[];
    farmPos?: { x: number; z: number };
    riverChannel?: { axis: 'x' | 'z'; center: number; halfWidth: number };
    roads: RoadLaneSpec[];
    baseColor: string;
    palette: string[];
    outPortals?: StreetPortal[];
  }
): RoadLaneSpec[] {
  const rand = mulberry32(config.seed);
  const regionScratch = createUrbanRegionSample();
  const clippedRoads = clipRoadSpecsOutsideParks(config.roads, config.parkZones);

  // Layer 0: terrain tiles are generated for exactly the chunk squares owned by
  // this authored district. They sample the same continuous heightfield as streamed
  // chunks, so the city is no longer a flat 2.7km square island.
  const landMat = makeUrbanMat('#4b5461', uniforms, {
    roughness: 0.92,
    metalness: 0.02,
    style: 0.0,
    facadeWindows: false,
    map: textures.asphalt,
    normalMap: textures.asphaltNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
  });
  landMat.polygonOffset = true;
  landMat.polygonOffsetFactor = 1;
  landMat.polygonOffsetUnits = 1;
  if (activeUrbanWorldOrigin) {
    const groundGeometry = createCityOwnedTerrainGeometry(activeUrbanWorldOrigin, config.riverChannel);
    const groundMesh = new THREE.Mesh(groundGeometry, landMat);
    groundMesh.name = 'UnifiedCityTerrainTiles';
    groundMesh.receiveShadow = true;
    parent.add(groundMesh);
  }

  if (config.riverChannel) {
    addWaterfrontSeawalls(parent, textures, config.riverChannel);
  }

  // Render Park-Clipped Asphalt Roads with Clean Intersections + Sidewalks + Alleyways + Dirt Marks + Litter
  addAvenueRoadGrid(parent, textures, clippedRoads);
  addUrbanGritAlleywaysAndLitter(parent, textures, clippedRoads, config.seed, config.clearCenters, config.parkZones);

  // Render Lush Grass Parks (with dirt walking footpaths & trees)
  config.parkZones.forEach((pz, idx) => {
    addGrassPark(parent, textures, {
      x: pz.x,
      z: pz.z,
      width: pz.w,
      depth: pz.d,
      treeCount: Math.min(145, Math.round((pz.w * pz.d) / 500)),
      seed: config.seed + idx * 77,
      hasPond: idx === 0,
    });
  });

  // Rural Outskirt Farm with Barn, Dirt Yard & Golden Hay Bales!
  if (config.farmPos) {
    const farmY = activeUrbanWorldOrigin
      ? sampleCityOwnedGroundHeight(activeUrbanWorldOrigin, config.farmPos.x, config.farmPos.z)
      : 0;
    addOutskirtFarmAndHay(parent, textures, config.farmPos.x, config.farmPos.z, config.seed + 444, farmY);
  }

  // --- IMPERFECT Real-Life Architectural Archetypes (NEVER perfect sterile geometric cubes!) ---
  // Chamfered settled towers, weathered colonnade podiums, gabled brownstones, sawtooth factories, & rooftop clutter!
  const archetypes = createImperfectBuildingArchetypes();

  const podiumMat = makeUrbanMat('#7a828c', uniforms, { roughness: 0.68, metalness: 0.16, style: 0.22, map: textures.concrete, normalMap: textures.concreteNormal });
  const shaftMat = makeUrbanMat(config.baseColor, uniforms, { roughness: 0.78, metalness: 0.12, style: 0.52, map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, facadeWindows: false });
  const artDecoMat = makeUrbanMat('#b9ad9b', uniforms, { roughness: 0.88, metalness: 0.04, style: 0.24, map: textures.sandstone, normalMap: textures.sandstoneNormal });
  const villaMat = makeUrbanMat('#c8b99f', uniforms, { roughness: 0.92, metalness: 0.01, style: 0.73, map: textures.stuccoWall, normalMap: textures.concreteNormal });
  const brickMat = makeUrbanMat('#b56e57', uniforms, { roughness: 0.78, metalness: 0.06, style: 0.12, map: textures.brick, normalMap: getProceduralNormalMap(textures.brick) ?? undefined, normalScale: new THREE.Vector2(0.22, 0.22) });
  const townhouseRoofMat = new THREE.MeshStandardMaterial({
    color: '#46515d', roughness: 0.86, metalness: 0.04,
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone),
    normalScale: new THREE.Vector2(0.16, 0.16),
  });
  const townhouseRoofParts: THREE.BufferGeometry[] = [];
  const roofSlope = Math.atan2(0.30, 0.54);
  for (const side of [-1, 1]) {
    for (let column = 0; column < 12; column++) {
      const localX = side * (0.035 + column * 0.041);
      const roofY = 0.74 + (1 - Math.abs(localX) / 0.54) * 0.30 + 0.003;
      for (let row = 0; row < 10; row++) {
        const tile = new THREE.BoxGeometry(0.037, 0.004, 0.086);
        tile.rotateZ(side < 0 ? roofSlope : -roofSlope);
        tile.translate(localX, roofY, -0.405 + row * 0.09);
        townhouseRoofParts.push(tile);
      }
    }
  }
  const roofRidge = new THREE.BoxGeometry(0.055, 0.018, 0.98);
  roofRidge.translate(0, 1.045, 0);
  townhouseRoofParts.push(roofRidge);
  const townhouseRoofGeo = safeMergeGeometries(townhouseRoofParts);
  townhouseRoofParts.forEach((part) => part.dispose());
  const warehouseMat = makeMetalMat(textures, '#7d8a99', 0.45, 0.62);
  const mechMat = makeMetalMat(textures, '#5c6878', 0.4, 0.72);

  const towerMax = Math.floor(config.buildingCount * 0.68);
  const brickMax = Math.floor(config.buildingCount * 0.22);
  const warehouseMax = Math.floor(config.buildingCount * 0.12);

  const podiumInst = new THREE.InstancedMesh(archetypes.weatheredPodium, podiumMat, towerMax);
  const shaftVariants = [
    new THREE.InstancedMesh(archetypes.chamferedTower, shaftMat, towerMax),
    new THREE.InstancedMesh(archetypes.steppedArtDeco, artDecoMat, towerMax),
    new THREE.InstancedMesh(archetypes.stuccoVilla, villaMat, towerMax),
    new THREE.InstancedMesh(archetypes.gabledTownhouse, brickMat, towerMax),
    new THREE.InstancedMesh(archetypes.brutalistTower, mechMat, towerMax),
    new THREE.InstancedMesh(archetypes.terracedMidrise, villaMat, towerMax),
    new THREE.InstancedMesh(archetypes.gothicCivic, artDecoMat, towerMax),
    new THREE.InstancedMesh(archetypes.glassAtrium, shaftMat, towerMax),
    new THREE.InstancedMesh(archetypes.terraceTower, villaMat, towerMax),
  ];
  const shaftVariantCounts = shaftVariants.map(() => 0);
  const setbackInst = new THREE.InstancedMesh(
    config.haussmannMode ? archetypes.gabledTownhouse : archetypes.chamferedTower,
    shaftMat,
    towerMax
  );
  const mechInst = new THREE.InstancedMesh(archetypes.rooftopClutter, mechMat, towerMax);
  const brickInst = new THREE.InstancedMesh(
    config.haussmannMode ? archetypes.stuccoVilla : archetypes.gabledTownhouse,
    brickMat,
    brickMax
  );
  const townhouseRoofInst = new THREE.InstancedMesh(townhouseRoofGeo, townhouseRoofMat, brickMax);
  const warehouseInst = new THREE.InstancedMesh(archetypes.sawtoothWarehouse, warehouseMat, warehouseMax);
  podiumInst.castShadow = true;
  podiumInst.receiveShadow = true;
  shaftVariants.forEach((mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; });
  mechInst.castShadow = true;
  mechInst.receiveShadow = true;
  warehouseInst.castShadow = true;
  warehouseInst.receiveShadow = true;
  brickInst.castShadow = true;
  brickInst.receiveShadow = true;
  townhouseRoofInst.castShadow = true;
  townhouseRoofInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const colors = config.palette.map((hex) => new THREE.Color(hex));

  let tPlaced = 0;
  let sbPlaced = 0;
  let bPlaced = 0;
  let townhouseRoofCount = 0;
  let wPlaced = 0;
  let attempts = 0;
  const acceptedBuildingFootprints: Array<{ x: number; z: number; halfW: number; halfD: number }> = [];
  const facadeSpecs: Array<{ x: number; z: number; width: number; depth: number; y: number; height: number; rotation: number; floorStep: number; seed: number; kind: 'residential' | 'tower' | 'warehouse' }> = [];
  const footprintBlocked = (x: number, z: number, width: number, depth: number): boolean =>
    acceptedBuildingFootprints.some((f) => Math.abs(x - f.x) < width * 0.5 + f.halfW + 7 && Math.abs(z - f.z) < depth * 0.5 + f.halfD + 7);

  while (tPlaced + bPlaced + wPlaced < config.buildingCount && attempts < config.buildingCount * 12) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.78) * Math.min(config.spreadRadius, 1180);
    const x = Math.round((Math.cos(angle) * dist) / 27) * 27 + (rand() - 0.5) * 12;
    const z = Math.round((Math.sin(angle) * dist) / 27) * 27 + (rand() - 0.5) * 12;
    const region = activeUrbanWorldOrigin
      ? sampleUrbanRegion(activeUrbanWorldOrigin[0] + x, activeUrbanWorldOrigin[1] + z, regionScratch)
      : null;
    const regionalBuildingDensity = region?.buildingDensity ?? 1;
    // The same world-space density field controls both the authored hub and streamed
    // chunks, so the district's outer blocks thin and step down into the suburbs.
    if (region && rand() > regionalBuildingDensity) continue;
    const regionalHeightScale = 0.52 + regionalBuildingDensity * 0.48;
    const groundY = activeUrbanWorldOrigin
      ? sampleCityOwnedGroundHeight(activeUrbanWorldOrigin, x, z)
      : 0;

    let blocked = false;
    for (const c of config.clearCenters) {
      if (Math.hypot(x - c.x, z - c.z) < c.r) {
        blocked = true;
        break;
      }
    }
    if (!blocked && config.clearCorridors) {
      for (const cor of config.clearCorridors) {
        if (x >= cor.xMin && x <= cor.xMax && z >= cor.zMin && z <= cor.zMax) {
          blocked = true;
          break;
        }
      }
    }
    if (!blocked && config.farmPos) {
      if (Math.abs(x - config.farmPos.x) < 72 && Math.abs(z - config.farmPos.z) < 62) blocked = true;
    }
    if (!blocked && config.riverChannel) {
      const ch = config.riverChannel;
      const coord = ch.axis === 'z' ? x : z;
      if (Math.abs(coord - ch.center) < ch.halfWidth + 24) blocked = true;
    }
    if (!blocked) {
      for (const pz of config.parkZones) {
        if (Math.abs(x - pz.x) < pz.w * 0.5 + 16 && Math.abs(z - pz.z) < pz.d * 0.5 + 16) {
          blocked = true;
          break;
        }
      }
    }
    if (!blocked) {
      for (const r of clippedRoads) {
        if ((r.y ?? 0) > 2) continue;
        const coord = r.axis === 'z' ? x : z;
        const along = r.axis === 'z' ? z : x;
        // 30m lateral clearance guarantees even wide podiums/warehouses never touch roads or sidewalks!
        if (Math.abs(coord - r.center) < 30 && along >= r.min - 24 && along <= r.max + 24) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;

    const distRatio = (1.0 - Math.min(1, dist / config.spreadRadius)) * regionalHeightScale;
    const rotY = Math.floor(rand() * 4) * (Math.PI / 2);

    // Outskirts get Industrial Warehouses & Brick Brownstones; Downtown Core gets Engineered Setback Towers
    if (distRatio < 0.34 && wPlaced < warehouseMax && rand() < 0.42) {
      const ww = 22 + rand() * 18;
      const wd = 16 + rand() * 14;
      const wh = (9 + rand() * 7) * regionalHeightScale;
      if (footprintBlocked(x, z, ww, wd)) continue;
      acceptedBuildingFootprints.push({ x, z, halfW: ww * 0.5, halfD: wd * 0.5 });
      dummy.position.set(x, groundY, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(ww, wh, wd);
      dummy.updateMatrix();
      warehouseInst.setMatrixAt(wPlaced++, dummy.matrix);
      activeBuildingCollector?.push({ x, z, width: ww, depth: wd, height: wh, rotation: rotY, kind: 'warehouse' });
      facadeSpecs.push({ x, z, width: ww, depth: wd, y: groundY + 1.4, height: wh, rotation: rotY, floorStep: 3.8, seed: config.seed + wPlaced * 17, kind: 'warehouse' });
      continue;
    }

    if (distRatio < 0.65 && bPlaced < brickMax && rand() < 0.36) {
      const bw = 14 + rand() * 12;
      const bd = 14 + rand() * 12;
      const bh = (14 + rand() * 20) * regionalHeightScale;
      if (footprintBlocked(x, z, bw, bd)) continue;
      acceptedBuildingFootprints.push({ x, z, halfW: bw * 0.5, halfD: bd * 0.5 });
      dummy.position.set(x, groundY, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      brickInst.setMatrixAt(bPlaced, dummy.matrix);
      if (!config.haussmannMode && townhouseRoofCount < brickMax) {
        dummy.position.set(x, groundY + 1.2, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(bw, bh, bd);
        dummy.updateMatrix();
        townhouseRoofInst.setMatrixAt(townhouseRoofCount++, dummy.matrix);
      }
      col.set('#b87058').offsetHSL((rand() - 0.5) * 0.05, 0, (rand() - 0.5) * 0.14);
      brickInst.setColorAt(bPlaced, col);
      activeBuildingCollector?.push({ x, z, width: bw, depth: bd, height: bh, rotation: rotY, kind: 'residential' });
      facadeSpecs.push({ x, z, width: bw, depth: bd, y: groundY + 1.2, height: bh, rotation: rotY, floorStep: 3.2, seed: config.seed + bPlaced * 23, kind: 'residential' });

      // Register enterable townhouses, cafés, shops & libraries directly on real city blocks!
      if (config.outPortals && config.outPortals.length < 36 && bPlaced % 4 === 0) {
        const residentialTypes: InteriorArchetype[] = ['house', 'apartment', 'cafe', 'shop', 'library'];
        const archId = residentialTypes[(config.seed + bPlaced) % residentialTypes.length];
        const doorX = x + Math.sin(rotY) * (bd * 0.5 + 0.45);
        const doorZ = z + Math.cos(rotY) * (bd * 0.5 + 0.45);
        const names: Record<string, string[]> = {
          house: ['Brownstone Residence', 'Corner Townhouse', 'Heritage Rowhouse'],
          apartment: ['Courtyard Apartments', 'Parkview Lofts', 'Terrace Suites'],
          cafe: ['Artisan Espresso Bar', 'Corner Bakery & Café', 'Bistro Lounge'],
          shop: ['Neighborhood Market', 'Vinyl & Book Shop', 'Boutique General'],
          library: ['District Reading Room', 'Community Library', 'Archive Annex'],
        };
        const pool = names[archId] ?? ['City Building'];
        const label = `${pool[(config.seed + bPlaced) % pool.length]} #${100 + bPlaced * 7}`;
        config.outPortals.push(
          createLandmarkDoorPortal(archId, label, doorX, groundY, doorZ, config.seed * 100 + bPlaced, rotY)
        );
      }

      bPlaced++;
      continue;
    }

    if (tPlaced >= towerMax) continue;

    const rawH = (22 + Math.pow(rand(), 1.5) * config.maxHeight * (0.28 + 0.86 * distRatio)) * regionalHeightScale;
    const env = computeStructuralEnvelope({
      rawWidth: 14 + rand() * 16,
      rawDepth: 14 + rand() * 16,
      targetHeight: rawH,
      haussmannMode: config.haussmannMode,
    });
    if (footprintBlocked(x, z, env.podiumW, env.podiumD)) continue;
    acceptedBuildingFootprints.push({ x, z, halfW: env.podiumW * 0.5, halfD: env.podiumD * 0.5 });

    const baseTint = colors[Math.floor(rand() * colors.length)];
    col.copy(baseTint).offsetHSL((rand() - 0.5) * 0.075, (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.19);

    // 1. Grounded Foundation Podium
    dummy.position.set(x, groundY, z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(env.podiumW, env.podiumH, env.podiumD);
    dummy.updateMatrix();
    podiumInst.setMatrixAt(tPlaced, dummy.matrix);
    podiumInst.setColorAt(tPlaced, col.clone().multiplyScalar(0.84));

    // 2. Main Structural Shaft
    dummy.position.set(x, groundY + env.podiumH, z);
    dummy.scale.set(env.shaftW, env.shaftH, env.shaftD);
    dummy.updateMatrix();
    const shaftVariant = config.haussmannMode ? 3 : Math.floor(rand() * shaftVariants.length);
    const variantMesh = shaftVariants[shaftVariant];
    const variantIndex = shaftVariantCounts[shaftVariant]++;
    variantMesh.setMatrixAt(variantIndex, dummy.matrix);
    variantMesh.setColorAt(variantIndex, col);

    // 3. Zoning Setback Tier (or Haussmann Mansard)
    let roofY = env.podiumH + env.shaftH;
    if (env.setbackH > 0.5) {
      dummy.position.set(x, groundY + roofY, z);
      dummy.scale.set(env.setbackW, env.setbackH, env.setbackD);
      dummy.updateMatrix();
      setbackInst.setMatrixAt(sbPlaced, dummy.matrix);
      setbackInst.setColorAt(
        sbPlaced,
        config.haussmannMode ? new THREE.Color('#475569') : col.clone().multiplyScalar(0.92)
      );
      sbPlaced++;
      roofY += env.setbackH;
    }

    // 4. Core-Aligned Mechanical Penthouse / Chiller Housing
    dummy.position.set(x, groundY + roofY, z);
    dummy.scale.set(env.mechW, env.mechH, env.mechD);
    dummy.updateMatrix();
    mechInst.setMatrixAt(tPlaced, dummy.matrix);
    activeBuildingCollector?.push({
      x,
      z,
      width: env.podiumW,
      depth: env.podiumD,
      height: roofY + env.mechH,
      rotation: rotY,
      kind: roofY > 42 ? 'tower' : 'commercial',
    });
    facadeSpecs.push({ x, z, width: env.shaftW, depth: env.shaftD, y: groundY + env.podiumH + 1.4, height: env.shaftH, rotation: rotY, floorStep: 4.2, seed: config.seed + tPlaced * 31, kind: 'tower' });

    // Register enterable skyscraper lobbies, sky penthouses, offices, museums & cafés!
    if (config.outPortals && config.outPortals.length < 36 && tPlaced % 14 === 2) {
      const towerTypes: InteriorArchetype[] = ['office', 'penthouse', 'museum', 'cafe', 'shop', 'apartment'];
      const archId = towerTypes[(config.seed + tPlaced) % towerTypes.length];
      const doorX = x + Math.sin(rotY) * (env.podiumD * 0.5 + 0.45);
      const doorZ = z + Math.cos(rotY) * (env.podiumD * 0.5 + 0.45);
      const cityTag = config.cityLabel ? `${config.cityLabel} ` : '';
      const towerLabel: Record<string, string> = {
        office: `${cityTag}Plaza Tower #${tPlaced}`,
        penthouse: `${cityTag}Skyline Penthouse #${tPlaced}`,
        museum: `${cityTag}Modern Art Gallery #${tPlaced}`,
        cafe: `${cityTag}Atrium Coffee House #${tPlaced}`,
        shop: `${cityTag}Galleria Emporium #${tPlaced}`,
        apartment: `${cityTag}Grand Residences #${tPlaced}`,
      };
      config.outPortals.push(
        createLandmarkDoorPortal(archId, towerLabel[archId] ?? `${cityTag}Building #${tPlaced}`, doorX, groundY, doorZ, config.seed * 100 + 500 + tPlaced, rotY)
      );
    }

    tPlaced++;
  }


  // Real facade construction pass. The previous skyline silhouettes were mostly bare
  // massing shells; these inset glazing bays, stone surrounds and floor spandrels give
  // every generated structure an actual readable facade at city scale.
  const maxFacadeWindows = 11000;
  const windowGeo = new THREE.BoxGeometry(1, 1, 0.16);
  // A frame must be an open ring. The former solid stone box sat in front of
  // the glazing and concealed most of every generated window.
  const frameParts: THREE.BufferGeometry[] = [];
  const jambLeft = new THREE.BoxGeometry(0.09, 1.32, 0.22);
  jambLeft.translate(-0.545, 0, 0);
  const jambRight = new THREE.BoxGeometry(0.09, 1.32, 0.22);
  jambRight.translate(0.545, 0, 0);
  const lintel = new THREE.BoxGeometry(1.18, 0.09, 0.22);
  lintel.translate(0, 0.615, 0);
  const sill = new THREE.BoxGeometry(1.22, 0.12, 0.28);
  sill.translate(0, -0.60, 0.025);
  frameParts.push(jambLeft, jambRight, lintel, sill);
  const frameGeo = safeMergeGeometries(frameParts);
  frameParts.forEach((part) => part.dispose());
  const mullionGeo = new THREE.BoxGeometry(0.045, 1.82, 0.19);
  const floorBandGeo = new THREE.BoxGeometry(1, 1, 1);
  const cornerPierGeo = new THREE.BoxGeometry(1, 1, 1);
  const entranceDoorGeo = new THREE.BoxGeometry(1, 1, 1);
  const balconyParts: THREE.BufferGeometry[] = [];
  const balconySlab = new THREE.BoxGeometry(1.9, 0.12, 0.78);
  balconySlab.translate(0, -0.82, 0.18);
  balconyParts.push(balconySlab);
  const balconyTopRail = new THREE.BoxGeometry(1.9, 0.055, 0.055);
  balconyTopRail.translate(0, -0.10, 0.53);
  balconyParts.push(balconyTopRail);
  for (let bx = -0.86; bx <= 0.87; bx += 0.22) {
    const baluster = new THREE.BoxGeometry(0.035, 0.70, 0.035);
    baluster.translate(bx, -0.46, 0.53);
    balconyParts.push(baluster);
  }
  for (const side of [-1, 1]) {
    const sideRail = new THREE.BoxGeometry(0.055, 0.055, 0.72);
    sideRail.translate(side * 0.92, -0.10, 0.18);
    const sidePost = new THREE.BoxGeometry(0.04, 0.70, 0.04);
    sidePost.translate(side * 0.92, -0.46, 0.18);
    balconyParts.push(sideRail, sidePost);
  }
  const balconyGeo = safeMergeGeometries(balconyParts);
  balconyParts.forEach((part) => part.dispose());
  const windowMat = new THREE.MeshPhysicalMaterial({
    color: '#8eabc0', roughness: 0.19, metalness: 0.58,
    clearcoat: 0.85, clearcoatRoughness: 0.16,
    emissive: '#152536', emissiveIntensity: 0.12,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#69727d', roughness: 0.72, metalness: 0.28, map: textures.concrete, normalMap: textures.concreteNormal });
  const windowInst = new THREE.InstancedMesh(windowGeo, windowMat, maxFacadeWindows);
  const frameInst = new THREE.InstancedMesh(frameGeo, frameMat, maxFacadeWindows);
  const mullionMat = new THREE.MeshStandardMaterial({ color: '#526170', roughness: 0.38, metalness: 0.76 });
  const mullionInst = new THREE.InstancedMesh(mullionGeo, mullionMat, maxFacadeWindows);
  const floorBandMat = new THREE.MeshStandardMaterial({ color: '#8b929b', roughness: 0.64, metalness: 0.28, map: textures.concrete, normalMap: textures.concreteNormal });
  const floorBandInst = new THREE.InstancedMesh(floorBandGeo, floorBandMat, maxFacadeWindows);
  const cornerPierMat = new THREE.MeshStandardMaterial({ color: '#9299a0', roughness: 0.62, metalness: 0.24, map: textures.concrete, normalMap: textures.concreteNormal });
  const cornerPierInst = new THREE.InstancedMesh(cornerPierGeo, cornerPierMat, maxFacadeWindows);
  const entranceDoorMat = new THREE.MeshPhysicalMaterial({
    color: '#243746', roughness: 0.18, metalness: 0.28,
    clearcoat: 1, clearcoatRoughness: 0.12,
  });
  const entranceDoorInst = new THREE.InstancedMesh(entranceDoorGeo, entranceDoorMat, maxFacadeWindows);
  const balconyMat = new THREE.MeshStandardMaterial({ color: '#87939d', roughness: 0.48, metalness: 0.66 });
  const balconyInst = new THREE.InstancedMesh(balconyGeo, balconyMat, 1800);
  windowInst.name = 'RevampedFacadeGlazing';
  frameInst.name = 'RevampedFacadeStoneFrames';
  mullionInst.name = 'FacadeVerticalMullions';
  floorBandInst.name = 'FacadeHorizontalFloorCourses';
  cornerPierInst.name = 'FacadeCornerPilasters';
  entranceDoorInst.name = 'BuildingStreetEntranceDoors';
  balconyInst.name = 'ResidentialProjectingBalconies';
  windowInst.castShadow = false; windowInst.receiveShadow = false;
  frameInst.castShadow = false; frameInst.receiveShadow = true;
  mullionInst.castShadow = false; mullionInst.receiveShadow = false;
  floorBandInst.castShadow = false; floorBandInst.receiveShadow = true;
  cornerPierInst.castShadow = false; cornerPierInst.receiveShadow = true;
  entranceDoorInst.castShadow = false; entranceDoorInst.receiveShadow = true;
  balconyInst.castShadow = false; balconyInst.receiveShadow = true;
  const facadeDummy = new THREE.Object3D();
  const balconyDummy = new THREE.Object3D();
  let balconyCount = 0;
  let floorBandCount = 0;
  let cornerPierCount = 0;
  let entranceDoorCount = 0;
  const facadeColor = new THREE.Color();
  let facadeCount = 0;
  for (const spec of facadeSpecs) {
    const cos = Math.cos(spec.rotation), sin = Math.sin(spec.rotation);
    const floors = Math.max(1, Math.floor((spec.height - 1.5) / spec.floorStep));
    if (spec.kind !== 'warehouse' && entranceDoorCount < maxFacadeWindows) {
      // Skyscraper lobby doors sit on the wider ground podium, not halfway up the shaft.
      const frontOffset = spec.depth * 0.5 + (spec.kind === 'tower' ? 4.0 : 0.17);
      facadeDummy.position.set(
        spec.x + frontOffset * sin,
        spec.kind === 'tower' ? 1.72 : spec.y + 1.30,
        spec.z + frontOffset * cos
      );
      facadeDummy.rotation.set(0, spec.rotation, 0);
      facadeDummy.scale.set(
        spec.kind === 'tower' ? 2.0 : 0.92,
        spec.kind === 'tower' ? 3.35 : 2.45,
        0.14
      );
      facadeDummy.updateMatrix();
      entranceDoorInst.setMatrixAt(entranceDoorCount, facadeDummy.matrix);
      entranceDoorInst.setColorAt(entranceDoorCount, spec.kind === 'tower'
        ? new THREE.Color('#172d40')
        : new THREE.Color('#493a32'));
      entranceDoorCount++;
    }
    if (spec.kind !== 'warehouse' && cornerPierCount + 4 <= maxFacadeWindows) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const localX = sx * (spec.width * 0.5 - 0.14);
          const localZ = sz * (spec.depth * 0.5 - 0.14);
          facadeDummy.position.set(
            spec.x + localX * cos + localZ * sin,
            spec.y + spec.height * 0.5,
            spec.z - localX * sin + localZ * cos
          );
          facadeDummy.rotation.set(0, spec.rotation, 0);
          facadeDummy.scale.set(spec.kind === 'tower' ? 0.42 : 0.30, spec.height, spec.kind === 'tower' ? 0.42 : 0.30);
          facadeDummy.updateMatrix();
          cornerPierInst.setMatrixAt(cornerPierCount, facadeDummy.matrix);
          cornerPierInst.setColorAt(cornerPierCount, spec.kind === 'tower'
            ? new THREE.Color('#87949e')
            : new THREE.Color('#b7a18c'));
          cornerPierCount++;
        }
      }
    }
    const sides: Array<{ axis: 'x' | 'z'; sign: number; span: number; offset: number }> = [
      { axis: 'z', sign: 1, span: spec.width, offset: spec.depth * 0.5 },
      { axis: 'z', sign: -1, span: spec.width, offset: -spec.depth * 0.5 },
      { axis: 'x', sign: 1, span: spec.depth, offset: spec.width * 0.5 },
      { axis: 'x', sign: -1, span: spec.depth, offset: -spec.width * 0.5 },
    ];
    for (let sideIndex = 0; sideIndex < sides.length && facadeCount < maxFacadeWindows; sideIndex++) {
      const side = sides[sideIndex];
      const cols = Math.max(2, Math.min(12, Math.floor(side.span / (spec.width > 36 ? 4.8 : 3.4))));
      const faceYaw = spec.rotation + (side.axis === 'z' ? (side.sign > 0 ? 0 : Math.PI) : (side.sign > 0 ? Math.PI / 2 : -Math.PI / 2));
      const bandCenterLX = side.axis === 'z' ? 0 : side.offset;
      const bandCenterLZ = side.axis === 'z' ? side.offset : 0;
      const bandWX = spec.x + bandCenterLX * cos + bandCenterLZ * sin;
      const bandWZ = spec.z - bandCenterLX * sin + bandCenterLZ * cos;
      for (let row = 0; row < floors && facadeCount < maxFacadeWindows; row++) {
        // Place ONE properly centered belt course per floor per side (NOT per window column!)
        // Previously this placed full-width bars centered on each window column, shooting half a building-width into mid-air!
        if (floorBandCount < maxFacadeWindows) {
          facadeDummy.position.set(bandWX, spec.y + row * spec.floorStep + 0.12, bandWZ);
          facadeDummy.rotation.set(0, faceYaw, 0);
          facadeDummy.scale.set(side.span + 0.08, 0.12, 0.16);
          facadeDummy.updateMatrix();
          floorBandInst.setMatrixAt(floorBandCount, facadeDummy.matrix);
          facadeColor.set(
            spec.kind === 'tower'
              ? '#788897'
              : spec.kind === 'residential'
                ? '#b9a28d'
                : '#8d969e'
          );
          floorBandInst.setColorAt(floorBandCount, facadeColor);
          floorBandCount++;
        }

        for (let colIndex = 0; colIndex < cols && facadeCount < maxFacadeWindows; colIndex++) {
          const along = ((colIndex + 0.5) / cols - 0.5) * side.span;
          const localX = side.axis === 'z' ? along : side.offset;
          const localZ = side.axis === 'z' ? side.offset : along;
          const wx = spec.x + localX * cos + localZ * sin;
          const wz = spec.z - localX * sin + localZ * cos;
          const wy = spec.y + 0.92 + row * spec.floorStep;
          const width = side.span > 36 ? 1.55 : 1.08;
          const height = side.span > 36 ? 2.25 : 1.95;
          facadeDummy.position.set(wx + Math.sin(faceYaw) * 0.025, wy, wz + Math.cos(faceYaw) * 0.025);
          facadeDummy.rotation.set(0, faceYaw, 0);
          facadeDummy.scale.set(width, height, 1);
          facadeDummy.updateMatrix();
          windowInst.setMatrixAt(facadeCount, facadeDummy.matrix);
          facadeDummy.position.set(wx, wy, wz);
          facadeDummy.scale.set(width, height, 1);
          facadeDummy.updateMatrix();
          frameInst.setMatrixAt(facadeCount, facadeDummy.matrix);
          facadeDummy.position.set(wx + Math.sin(faceYaw) * 0.03, wy, wz + Math.cos(faceYaw) * 0.03);
          facadeDummy.rotation.set(0, faceYaw, 0);
          facadeDummy.scale.set(1, 1, 1);
          facadeDummy.updateMatrix();
          mullionInst.setMatrixAt(facadeCount, facadeDummy.matrix);

          // Residential street fronts gain real projecting balconies, not painted-on window grids.
          if (spec.kind === 'residential' && sideIndex === 0 && row % 2 === 0 && colIndex % 2 === 0 && balconyCount < 1800) {
            balconyDummy.position.set(
              wx + Math.sin(faceYaw) * 0.38,
              wy,
              wz + Math.cos(faceYaw) * 0.38
            );
            balconyDummy.rotation.set(0, faceYaw, 0);
            balconyDummy.scale.set(Math.min(1, width / 1.55), 1, 1);
            balconyDummy.updateMatrix();
            balconyInst.setMatrixAt(balconyCount++, balconyDummy.matrix);
          }

          const lit = ((spec.seed + row * 13 + colIndex * 7 + sideIndex * 5) % 19) < 3;
          facadeColor.set(lit ? '#e8c98b' : (row % 3 === 0 ? '#7793a8' : '#526f86'));
          facadeColor.offsetHSL(0, 0, (((spec.seed + colIndex * 3) % 7) - 3) * 0.012);
          windowInst.setColorAt(facadeCount, facadeColor);
          facadeCount++;
        }
      }
    }
  }
  windowInst.count = facadeCount;
  frameInst.count = facadeCount;
  mullionInst.count = facadeCount;
  floorBandInst.count = floorBandCount;
  cornerPierInst.count = cornerPierCount;
  entranceDoorInst.count = entranceDoorCount;
  balconyInst.count = balconyCount;
  windowInst.instanceMatrix.needsUpdate = true;
  frameInst.instanceMatrix.needsUpdate = true;
  mullionInst.instanceMatrix.needsUpdate = true;
  floorBandInst.instanceMatrix.needsUpdate = true;
  if (floorBandInst.instanceColor) floorBandInst.instanceColor.needsUpdate = true;
  cornerPierInst.instanceMatrix.needsUpdate = true;
  if (cornerPierInst.instanceColor) cornerPierInst.instanceColor.needsUpdate = true;
  entranceDoorInst.instanceMatrix.needsUpdate = true;
  if (entranceDoorInst.instanceColor) entranceDoorInst.instanceColor.needsUpdate = true;
  balconyInst.instanceMatrix.needsUpdate = true;
  if (windowInst.instanceColor) windowInst.instanceColor.needsUpdate = true;
  windowInst.computeBoundingSphere();
  frameInst.computeBoundingSphere();
  mullionInst.computeBoundingSphere();
  floorBandInst.computeBoundingSphere();
  cornerPierInst.computeBoundingSphere();
  entranceDoorInst.computeBoundingSphere();
  balconyInst.computeBoundingSphere();
  if (facadeCount > 0) parent.add(frameInst, mullionInst, windowInst);
  if (floorBandCount > 0) parent.add(floorBandInst);
  if (cornerPierCount > 0) parent.add(cornerPierInst);
  if (entranceDoorCount > 0) parent.add(entranceDoorInst);
  if (balconyCount > 0) parent.add(balconyInst);

    podiumInst.count = tPlaced;
  shaftVariants.forEach((mesh, index) => { mesh.count = shaftVariantCounts[index]; });
  setbackInst.count = sbPlaced;
  mechInst.count = tPlaced;
  brickInst.count = bPlaced;
  townhouseRoofInst.count = townhouseRoofCount;
  warehouseInst.count = wPlaced;

  for (const inst of [podiumInst, ...shaftVariants, setbackInst, mechInst, brickInst, townhouseRoofInst, warehouseInst]) {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.count > 0) parent.add(inst);
  }

  return clippedRoads;
}

/**
 * Endless Stratified Grand Canyon Core — uses shared getGrandCanyonHeightAt() with ZERO edge drop
 * so it stitches seamlessly into infinite red-rock canyon chunks forever!
 * Zero buildings placed inside the canyon — only the bedrock-anchored Horseshoe Glass Skywalk on the solid rim!
 */
function createGrandCanyonTerrain(
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle
): THREE.Group {
  const g = new THREE.Group();
  // Continuous unified Grand Canyon terrain is rendered seamlessly by infiniteWorld.ts (zero seams or Z-fighting!)

  // Structurally Grounded Horseshoe Glass Skywalk anchored directly into the high solid east rim cliff!
  const skywalk = new THREE.Group();
  const steelMat = makeMetalMat(textures, '#cbd5e1', 0.25, 0.88);
  const concreteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, color: '#9ca3af', roughness: 0.85 });
  const rimX = 335;
  const rimZ = 45;
  const rimY = getGrandCanyonHeightAt(rimX, rimZ);

  const anchorBlock = new THREE.Mesh(new THREE.BoxGeometry(42, 64, 54), concreteMat);
  anchorBlock.position.set(22, -31, 0);
  const glassDeck = new THREE.Mesh(
    new THREE.TorusGeometry(28, 3.2, 8, 28, Math.PI),
    new THREE.MeshPhysicalMaterial({ color: '#bae6fd', roughness: 0.08, transparent: true, opacity: 0.48 })
  );
  glassDeck.rotation.x = Math.PI / 2;
  glassDeck.rotation.z = Math.PI / 2;
  const rail = new THREE.Mesh(new THREE.TorusGeometry(31, 0.5, 8, 28, Math.PI), steelMat);
  rail.rotation.x = Math.PI / 2;
  rail.rotation.z = Math.PI / 2;
  rail.position.y = 1.6;
  skywalk.add(anchorBlock, glassDeck, rail);
  skywalk.position.set(rimX, rimY + 0.4, rimZ);
  g.add(skywalk);

  void uniforms;
  return g;
}

const CITY_AD_CAMPAIGNS = [
  { brand: 'NOVA MOBILE', line: 'MAKE EVERY MOMENT BIGGER', accent: '#7c3aed', product: 'PHONE' },
  { brand: 'ORBITAL', line: 'A NEW KIND OF EVERYDAY', accent: '#0ea5e9', product: 'WATCH' },
  { brand: 'BURST!', line: 'CRUNCH INTO SOMETHING GOOD', accent: '#f97316', product: 'SNACK' },
  { brand: 'NORTHSTAR', line: 'GO FURTHER. STAY OUT LONGER.', accent: '#16a34a', product: 'SHOE' },
  { brand: 'LUMEN', line: 'LIGHT THAT CHANGES EVERYTHING', accent: '#db2777', product: 'LAMP' },
  { brand: 'DAYBREAK', line: 'YOUR MORNING, REIMAGINED', accent: '#eab308', product: 'CUP' },
  { brand: 'VANTA', line: 'SOUND THAT TAKES YOU THERE', accent: '#2563eb', product: 'HEADPHONES' },
  { brand: 'FRESHFIELD', line: 'REAL FOOD. NO SHORTCUTS.', accent: '#15803d', product: 'FOOD' },
  { brand: 'SKYLINE', line: 'FIND YOUR NEXT PLACE', accent: '#0891b2', product: 'CITY' },
  { brand: 'PLAYSTATE', line: 'MAKE ROOM FOR PLAY', accent: '#c026d3', product: 'GAME' },
  { brand: 'EMBER', line: 'A LITTLE WARMTH GOES A LONG WAY', accent: '#b45309', product: 'COFFEE' },
  { brand: 'CLEARWATER', line: 'TAKE A DEEPER BREATH', accent: '#0284c7', product: 'WATER' },
];

function createCityAdTexture(seed: number): THREE.CanvasTexture {
  const campaign = CITY_AD_CAMPAIGNS[seed % CITY_AD_CAMPAIGNS.length];
  const canvas = document.createElement('canvas'); canvas.width = 768; canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 768, 384);
  grad.addColorStop(0, '#090d18'); grad.addColorStop(1, campaign.accent);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 768, 384);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(600 + (i % 3) * 42, 60 + Math.floor(i / 3) * 42, 16 + (i % 2) * 9, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#ffffff'; ctx.font = '900 66px sans-serif'; ctx.fillText(campaign.brand, 44, 112, 650);
  ctx.font = '600 28px sans-serif'; ctx.fillStyle = '#f8fafc'; ctx.fillText(campaign.line, 48, 164, 660);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(48, 202, 230, 5);
  ctx.font = '800 23px sans-serif'; ctx.fillStyle = '#ffffff'; ctx.fillText(`INTRODUCING  ${campaign.product}`, 48, 260);
  ctx.font = '500 17px sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillText('MADE FOR THE WAY YOU LIVE', 48, 310);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}

function addCityBillboards(group: THREE.Group, buildings: BuildingFootprintMeta[], seed: number, textures: THREE.Texture[]): void {
  const candidates = buildings.filter((b) => b.height > 52 && b.width > 14 && b.depth > 14).sort((a, b) => b.height - a.height);
  const count = Math.min(12, Math.max(4, Math.floor(candidates.length * 0.12)));
  for (let i = 0; i < count; i++) {
    const building = candidates[(i * 3 + seed) % candidates.length]; if (!building) continue;
    const panel = new THREE.Group(); panel.name = `ProceduralCityAd_${i}`;
    const w = Math.min(25, Math.max(13, building.width * 0.82)); const h = w * 0.5;
    const frameMat = new THREE.MeshStandardMaterial({ color: '#273449', roughness: 0.34, metalness: 0.78 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, h + 0.7, 0.48), frameMat);
    const tex = createCityAdTexture(seed * 13 + i * 7); textures.push(tex);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    face.position.z = 0.255;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.24, h + 0.24), new THREE.MeshBasicMaterial({ color: '#dbeafe', transparent: true, opacity: 0.08, side: THREE.DoubleSide }));
    glow.position.z = 0.24;
    panel.add(frame, glow, face);
    panel.position.set(building.x, Math.max(24, building.height * 0.58), building.z + building.depth * 0.5 + 0.8);
    panel.rotation.y = building.rotation ?? 0;
    group.add(panel);
  }
}

export function buildHeroCity(
  destinationId: DestinationId,
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle
): HeroCityHandle {
  const group = new THREE.Group();
  group.name = `HeroCity_${destinationId}`;
  const destinationOrigin = getDestinationById(destinationId).worldOrigin;
  const isUrbanHub = !['grand-canyon', 'giza', 'swiss-alps', 'great-wall'].includes(destinationId);
  activeUrbanWorldOrigin = isUrbanHub ? [destinationOrigin[0], destinationOrigin[1]] : null;
  const cityDetailKit = createWorldDetailKit();
  const cityAdTextures: THREE.Texture[] = [];

  let londonEyeWheel: THREE.Group | null = null;
  let themeParkInstance: ThemeParkInstance | null = null;
  let livingCity: LivingCityHandle | null = null;
  let finalRoads: RoadLaneSpec[] = [];
  let activeParks: ParkZoneRect[] = [];
  const portals: StreetPortal[] = [];
  const cityObstacles: ObstacleRect[] = [];
  const cityParkingSpots: ParkingSpotSpec[] = [];
  const cityBeachZones: Array<{ x: number; z: number; w: number; d: number }> = [];
  const cityBuildings: BuildingFootprintMeta[] = [];
  activeBuildingCollector = cityBuildings;
  activeObstacleCollector = cityObstacles;

  // Mount recognizable real-world places (IKEA, Tesco, Costco, Starbucks, Malls, Gyms, Parking Garages, etc.)
  const placeVenues = (
    venues: RealWorldVenuePlacement[],
    clearCenters: Array<{ x: number; z: number; r: number }>
  ) => {
    for (const spec of venues) {
      const built = createRealWorldVenue(spec, textures, uniforms);
      group.add(built.group);
      clearCenters.push(built.clearCenter);
      for (const p of built.portals) portals.push(p);
      for (const sp of built.parkingSpots) cityParkingSpots.push(sp);
      for (const ob of built.obstacles) {
        cityObstacles.push(ob);
        cityBuildings.push({
          x: (ob.minX + ob.maxX) * 0.5,
          z: (ob.minZ + ob.maxZ) * 0.5,
          width: Math.max(8, ob.maxX - ob.minX),
          depth: Math.max(8, ob.maxZ - ob.minZ),
          height: 16,
          kind: 'commercial',
        });
      }
    }
  };

  // Helper to mount a real-life sandy beach & boardwalk along a waterfront bank
  const placeBeach = (
    opts: Parameters<typeof createRealLifeBeach>[1],
    clearCenters: Array<{ x: number; z: number; r: number }>
  ) => {
    const b = createRealLifeBeach(textures, opts);
    group.add(b.group);
    cityBeachZones.push(b.beachZone);
    for (const ob of b.obstacles) cityObstacles.push(ob);
    clearCenters.push({ x: opts.x, z: opts.z, r: Math.max(opts.length, opts.depth) * 0.45 });
  };

  if (destinationId === 'disneyland') {
    // Disneyland is a dedicated resort layout, not a randomly generated city monument.
    themeParkInstance = createThemePark({
      isDisneyland: true,
      centerX: 0,
      centerZ: 0,
      textures,
      uniforms,
    });
    group.add(themeParkInstance.group);
    portals.push(...themeParkInstance.portals);
    cityObstacles.push(...themeParkInstance.obstacles);
    activeParks = [{ x: 0, z: 0, w: 260, d: 270 }];
    finalRoads = [
      { axis: 'x', center: 168, min: -520, max: 520 },
      { axis: 'x', center: -178, min: -520, max: 520 },
      { axis: 'z', center: 168, min: -520, max: 520 },
      { axis: 'z', center: -178, min: -520, max: 520 },
    ];
  } else if (destinationId === 'new-york') {
    const empire = createEmpireStateBuilding(uniforms, textures);
    const owtc = createOneWTC(uniforms, textures);
    // Give the hero skyline's large exposed surfaces actual deterministic relief,
    // rather than leaving every tower as a perfectly clean extrusion.
    applyModelSurfaceRelief(empire, 3101);
    applyModelSurfaceRelief(owtc, 3107);
    // Positioned cleanly inside the West Midtown block (-262, 165) — 90m clear of Central Park West (x=-172)!
    owtc.position.set(-262, 0, 165);
    const chrysler = createChryslerBuilding(uniforms, textures);
    applyModelSurfaceRelief(chrysler, 3113);
    chrysler.position.set(150, 0, -130);
    const liberty = createStatueOfLiberty(textures);
    applyModelSurfaceRelief(liberty, 3119);
    liberty.position.set(-345, -2, 415);
    liberty.rotation.y = 0.65;

    // Structurally Engineered Brooklyn Bridge: main deck x=245..535, smooth 76m ramps x=169..245 & 535..611!
    const bridge = createEngineeredSuspensionBridge({
      spanLength: 290,
      towerHeight: 112,
      deckHeight: 24,
      rampLength: 76,
      towerColor: '#c4b8a8',
      cableColor: '#94a3b8',
      deckColor: '#475569',
      isStone: true,
      uniforms,
      textures,
    });
    bridge.position.set(390, 0, 70);
    bridge.rotation.y = Math.PI / 2;
    group.add(empire, owtc, chrysler, liberty, bridge);

    // Register Brooklyn Bridge flanking anchorage piers as pedestrian obstacles so ZERO walkers clip them!
    cityObstacles.push(
      { minX: 236, maxX: 262, minZ: 52, maxZ: 61 },
      { minX: 236, maxX: 262, minZ: 79, maxZ: 88 },
      { minX: 518, maxX: 544, minZ: 52, maxZ: 61 },
      { minX: 518, maxX: 544, minZ: 79, maxZ: 88 }
    );

    activeParks = [
      { x: -8, z: -470, w: 280, d: 420 }, // Central Park
      { x: -245, z: 18, w: 95, d: 115 },
    ];

    // Complete closed road loops — ZERO abrupt dead-ends in open gray pavement!
    const rawRoads: RoadLaneSpec[] = [
      { axis: 'z', center: 156, min: -705, max: 660 }, // 5th Ave
      { axis: 'z', center: -172, min: -705, max: 660 }, // Central Park West
      { axis: 'z', center: 72, min: -235, max: 660 },
      { axis: 'z', center: -92, min: -235, max: 660 },
      { axis: 'z', center: -660, min: -705, max: 660 }, // West Side Highway closing loop
      { axis: 'z', center: 660, min: -680, max: 660 }, // Brooklyn Boulevard connecting east ramp!
      { axis: 'z', center: 840, min: -680, max: 660 }, // East Brooklyn Connector closing the loop
      {
        axis: 'x',
        center: 70,
        min: -660,
        max: 840,
        bridgeProfile: { deckY: 25.1, spanMin: 245, spanMax: 535, rampLen: 76 },
      },
      { axis: 'x', center: -235, min: -660, max: 156 }, // Central Park South (59th St)
      { axis: 'x', center: -705, min: -660, max: 156 }, // Central Park North (110th St)
      { axis: 'x', center: 265, min: -660, max: 156 }, // Downtown Cross Street
      { axis: 'x', center: 660, min: -660, max: 156 }, // Battery Park Perimeter Loop
      { axis: 'x', center: -680, min: 660, max: 840 }, // North Brooklyn Cross Link
      { axis: 'x', center: 660, min: 660, max: 840 }, // South Brooklyn Cross Link
    ];

    const nycClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 64 },
      { x: -262, z: 165, r: 62 },
      { x: 150, z: -130, r: 48 },
      { x: -345, z: 415, r: 95 },
      { x: 24, z: 118, r: 24 },
      { x: -38, z: 18, r: 26 },
    ];

    placeVenues(
      [
        { kind: 'starbucks', x: 118, z: 32, rotY: 0, roadAxis: 'x', roadCoord: 70, seed: 9101, cityTag: 'Midtown' },
        { kind: 'apple-store', x: -45, z: 112, rotY: Math.PI, roadAxis: 'x', roadCoord: 70, seed: 9111, cityTag: '5th Ave' },
        { kind: 'parking-garage', x: -128, z: 118, rotY: Math.PI, roadAxis: 'x', roadCoord: 70, seed: 9102, cityTag: 'Midtown' },
        { kind: 'gym', x: -34, z: 220, rotY: 0, roadAxis: 'x', roadCoord: 265, seed: 9103, cityTag: 'SoHo' },
        { kind: 'mcdonalds', x: 114, z: 220, rotY: 0, roadAxis: 'x', roadCoord: 265, seed: 9112, cityTag: 'Broadway' },
        { kind: 'food-truck-meetup', x: -252, z: 220, rotY: 0, roadAxis: 'x', roadCoord: 265, seed: 9113, cityTag: 'SoHo' },
        { kind: 'shopping-centre', x: -340, z: 120, rotY: Math.PI, roadAxis: 'x', roadCoord: 70, seed: 9104, cityTag: 'Manhattan' },
        { kind: 'cinema', x: -310, z: -190, rotY: Math.PI, roadAxis: 'x', roadCoord: -235, seed: 9105, cityTag: 'Times Sq' },
        { kind: 'hospital', x: -460, z: -188, rotY: Math.PI, roadAxis: 'x', roadCoord: -235, seed: 9106, cityTag: 'NYC' },
        { kind: 'ikea', x: 708, z: 240, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 660, seed: 9107, cityTag: 'Brooklyn' },
        { kind: 'costco', x: 708, z: -180, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 660, seed: 9108, cityTag: 'Brooklyn' },
        { kind: 'target', x: 708, z: 420, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 660, seed: 9114, cityTag: 'Brooklyn' },
        { kind: 'skatepark-meetup', x: 616, z: 185, rotY: Math.PI / 2, roadAxis: 'z', roadCoord: 660, seed: 9115, cityTag: 'DUMBO' },
        { kind: 'petrol-station', x: 616, z: -340, rotY: Math.PI / 2, roadAxis: 'z', roadCoord: 660, seed: 9109, cityTag: 'Brooklyn' },
        { kind: 'diner', x: -520, z: 112, rotY: Math.PI, roadAxis: 'x', roadCoord: 70, seed: 9110, cityTag: 'Chelsea' },
        { kind: 'transit-hub', x: -425, z: 114, rotY: Math.PI, roadAxis: 'x', roadCoord: 70, seed: 9116, cityTag: 'Penn' },
      ],
      nycClear
    );

    // Brooklyn East River Sandy Beach & Boardwalk
    placeBeach({ x: 525, z: 340, length: 185, depth: 36, rotY: -Math.PI / 2, tropical: false, seed: 9190 }, nycClear);

    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 101,
      cityLabel: 'Manhattan',
      buildingCount: 640,
      maxHeight: 205,
      spreadRadius: 1160,
      clearCenters: nycClear,
      clearCorridors: [{ xMin: 162, xMax: 618, zMin: 46, zMax: 94 }],
      parkZones: activeParks,
      farmPos: { x: 840, z: -560 },
      riverChannel: { axis: 'z', center: 390, halfWidth: 120 },
      roads: rawRoads,
      baseColor: '#a8b0ba',
      palette: ['#b8c1cb', '#9ea8b4', '#cfc7b9', '#8a9aad', '#7e8e9f'],
      outPortals: portals,
    });

    portals.push(
      createGroundedPortalBuilding('shop', 'Metro Market & Café (5th Ave)', 24, 0, 118, textures, uniforms, 1011),
      createGroundedPortalBuilding('office', 'Skyline Tower Office (3 Floors)', -38, 0, 18, textures, uniforms, 1012),
      createLandmarkDoorPortal('observatory', 'Empire State Building Lobby & Observatory', 0, 0, 27.5, 1013, 0),
      createLandmarkDoorPortal('penthouse', 'One World Trade Sky Observatory', -262, 0, 191, 1014, 0),
      createLandmarkDoorPortal('museum', 'Chrysler Building Art Deco Lobby', 150, 0, -106, 1015, 0),
      createLandmarkDoorPortal('barn', 'Hudson Valley Farm Barn', 818, 0, -542, 1016, 0)
    );
  } else if (destinationId === 'london') {
    const shard = createTheShard(uniforms, textures);
    shard.position.set(115, 0, -68);
    const gherkin = createGherkin(uniforms, textures);
    gherkin.position.set(20, 0, -210);
    const bigBen = createBigBen(uniforms, textures);
    bigBen.position.set(-265, 0, -135);
    const towerBridge = createTowerBridge(uniforms, textures);
    towerBridge.position.set(-10, 0, 38);
    const eye = createLondonEye(textures);
    eye.group.position.set(-225, 0, 92);
    eye.group.rotation.y = 0.35;
    londonEyeWheel = eye.wheel;
    group.add(shard, gherkin, bigBen, towerBridge, eye.group);

    activeParks = [
      { x: -460, z: -280, w: 320, d: 280 },
      { x: 245, z: 265, w: 220, d: 180 },
    ];
    // Continuous Tower Bridge Highway (span z=-67..143, smooth 58m ramps touch down at z=-125 & z=201!)
    const rawRoads: RoadLaneSpec[] = [
      { axis: 'x', center: -150, min: -760, max: 760 },
      { axis: 'x', center: 225, min: -760, max: 760 },
      { axis: 'z', center: -145, min: -760, max: -150 },
      { axis: 'z', center: 185, min: -760, max: -150 },
      {
        axis: 'z',
        center: -10,
        min: -760,
        max: 740,
        bridgeProfile: { deckY: 17.4, spanMin: -67, spanMax: 143, rampLen: 58 },
      },
    ];

    const londonClear: Array<{ x: number; z: number; r: number }> = [
      { x: 115, z: -68, r: 54 },
      { x: 20, z: -210, r: 46 },
      { x: -265, z: -135, r: 84 },
      { x: -225, z: 92, r: 72 },
      { x: 48, z: 152, r: 24 },
      { x: 75, z: -112, r: 26 },
    ];

    placeVenues(
      [
        { kind: 'tesco', x: -85, z: 268, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9201, cityTag: 'Southwark' },
        { kind: 'starbucks', x: 78, z: 260, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9202, cityTag: 'Thames' },
        { kind: 'farmers-market', x: 155, z: 266, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9209, cityTag: 'Borough' },
        { kind: 'apple-store', x: -120, z: -188, rotY: 0, roadAxis: 'x', roadCoord: -150, seed: 9210, cityTag: 'Regent St' },
        { kind: 'parking-garage', x: -185, z: 268, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9203, cityTag: 'London' },
        { kind: 'ikea', x: 340, z: -195, rotY: 0, roadAxis: 'x', roadCoord: -150, seed: 9204, cityTag: 'Greenwich' },
        { kind: 'shopping-centre', x: -340, z: 274, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9205, cityTag: 'Westfield' },
        { kind: 'gym', x: 245, z: -190, rotY: 0, roadAxis: 'x', roadCoord: -150, seed: 9206, cityTag: 'Canary' },
        { kind: 'hospital', x: -490, z: 272, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9207, cityTag: 'St Thomas' },
        { kind: 'petrol-station', x: 440, z: 262, rotY: Math.PI, roadAxis: 'x', roadCoord: 225, seed: 9208, cityTag: 'London' },
        { kind: 'transit-hub', x: 465, z: -190, rotY: 0, roadAxis: 'x', roadCoord: -150, seed: 9211, cityTag: 'Waterloo' },
      ],
      londonClear
    );

    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 202,
      cityLabel: 'London',
      buildingCount: 580,
      maxHeight: 155,
      spreadRadius: 1140,
      clearCenters: londonClear,
      clearCorridors: [{ xMin: -36, xMax: 16, zMin: -135, zMax: 212 }],
      parkZones: activeParks,
      farmPos: { x: -780, z: 540 },
      riverChannel: { axis: 'x', center: 38, halfWidth: 82 },
      roads: rawRoads,
      baseColor: '#b5afa4',
      palette: ['#c2bcb0', '#a9a295', '#8f9fad', '#99a8b5', '#b8ab9a'],
      outPortals: portals,
    });

    portals.push(
      createGroundedPortalBuilding('shop', 'Thames Corner Café & Market', 48, 0, 152, textures, uniforms, 2021),
      createGroundedPortalBuilding('office', 'City of London Sky Office (3 Floors)', 75, 0, -112, textures, uniforms, 2022),
      createLandmarkDoorPortal('library', 'Palace of Westminster & Big Ben', -265, 0, -118, 2023, 0),
      createLandmarkDoorPortal('observatory', 'The Shard Skyview Observatory', 115, 0, -40, 2024, 0)
    );
  } else if (destinationId === 'giza') {
    buildGizaPlateau(group, textures, uniforms, finalRoads);
    const shopY = getGizaDesertHeightAt(235, 175);
    const offY = getGizaDesertHeightAt(255, 95);
    const khufuDoorY = getGizaDesertHeightAt(0, 114);
    const sphinxDoorY = getGizaDesertHeightAt(195, 165);
    portals.push(
      createGroundedPortalBuilding('shop', 'Giza Bazaar & Café', 235, shopY, 175, textures, uniforms, 3031),
      createGroundedPortalBuilding('office', 'Cairo Archaeology HQ (3 Floors)', 255, offY, 95, textures, uniforms, 3032),
      createLandmarkDoorPortal('pyramid', 'Great Pyramid of Khufu — King’s Chamber', 0, khufuDoorY, 114, 3033, 0),
      createLandmarkDoorPortal('temple', 'Great Sphinx Valley Temple', 195, sphinxDoorY, 165, 3034, 0.42),
      createLandmarkDoorPortal('house', 'Cairo Limestone Courtyard Villa', 485, getGizaDesertHeightAt(485, 40), 40, 3035, 0),
      createLandmarkDoorPortal('cafe', 'Nile Oasis Tea House', 325, getGizaDesertHeightAt(325, 145), 145, 3036, 0)
    );
  } else if (destinationId === 'tokyo') {
    const tokyoTower = createLatticeTower('tokyo', textures);
    const skytree = createLatticeTower('skytree', textures);
    skytree.position.set(-250, 0, -320);

    const fujiGroup = new THREE.Group();
    const fujiGeo = new THREE.CylinderGeometry(42, 540, 395, 36, 16);
    const fPos = fujiGeo.attributes.position as THREE.BufferAttribute;
    const fCols = new Float32Array(fPos.count * 3);
    const fCol = new THREE.Color();
    for (let i = 0; i < fPos.count; i++) {
      const fx = fPos.getX(i);
      const fy = fPos.getY(i) + 197.5;
      const fz = fPos.getZ(i);
      const ang = Math.atan2(fz, fx);
      const t = fy / 395;
      const concaveScale = Math.pow(1 - t * 0.78, 0.36);
      const gully = Math.sin(ang * 14 + t * 2.2) * 14 * (1 - t) + Math.cos(ang * 23) * 7 * (1 - t * 0.5);
      const rOrig = Math.hypot(fx, fz);
      if (rOrig > 1) {
        const newR = rOrig * concaveScale + gully * Math.sin(t * Math.PI);
        fPos.setX(i, (fx / rOrig) * newR);
        fPos.setZ(i, (fz / rOrig) * newR);
      }
      if (t > 0.97 && rOrig < 35) {
        fPos.setY(i, fPos.getY(i) - 16);
      }
      const snowEdge = 258 + Math.sin(ang * 14) * 28 + Math.cos(ang * 7) * 16;
      if (fy > snowEdge) {
        fCol.set('#eef4fa');
      } else if (fy > snowEdge - 36) {
        fCol.set('#5e687a').lerp(new THREE.Color('#dce6f2'), (fy - (snowEdge - 36)) / 36);
      } else if (fy < 92) {
        fCol.set('#2f4a3c');
      } else {
        fCol.set('#3d495c');
      }
      fCols[i * 3] = fCol.r;
      fCols[i * 3 + 1] = fCol.g;
      fCols[i * 3 + 2] = fCol.b;
    }
    fujiGeo.setAttribute('color', new THREE.BufferAttribute(fCols, 3));
    fujiGeo.computeVertexNormals();
    const fujiMesh = new THREE.Mesh(
      fujiGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })
    );
    fujiMesh.position.y = 195;
    fujiGroup.add(fujiMesh);
    fujiGroup.position.set(-980, -4, -920);
    group.add(tokyoTower, skytree, fujiGroup);

    activeParks = [{ x: 185, z: -310, w: 190, d: 240 }];
    const rawRoads: RoadLaneSpec[] = [
      { axis: 'z', center: 85, min: -760, max: 760 },
      { axis: 'z', center: -135, min: -760, max: 760 },
      { axis: 'x', center: 95, min: -760, max: 260 },
      { axis: 'x', center: -155, min: -760, max: 260 },
    ];

    const tokyoClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 66 },
      { x: -250, z: -320, r: 66 },
      { x: -980, z: -920, r: 590 },
      { x: 74, z: 82, r: 24 },
      { x: -120, z: 82, r: 26 },
    ];

    placeVenues(
      [
        { kind: 'starbucks', x: 45, z: 130, rotY: Math.PI, roadAxis: 'x', roadCoord: 95, seed: 9301, cityTag: 'Shibuya' },
        { kind: 'uniqlo', x: -30, z: 146, rotY: Math.PI, roadAxis: 'x', roadCoord: 95, seed: 9302, cityTag: 'Ginza' },
        { kind: '7-eleven', x: -95, z: 130, rotY: Math.PI, roadAxis: 'x', roadCoord: 95, seed: 9308, cityTag: 'Akihabara' },
        { kind: 'apple-store', x: -45, z: -192, rotY: 0, roadAxis: 'x', roadCoord: -155, seed: 9309, cityTag: 'Omotesando' },
        { kind: 'parking-garage', x: 132, z: 165, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 85, seed: 9303, cityTag: 'Minato' },
        { kind: 'ikea', x: -245, z: 146, rotY: Math.PI, roadAxis: 'x', roadCoord: 95, seed: 9304, cityTag: 'Harajuku' },
        { kind: 'costco', x: -380, z: 146, rotY: Math.PI, roadAxis: 'x', roadCoord: 95, seed: 9305, cityTag: 'Tokyo' },
        { kind: 'cinema', x: 130, z: -45, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 85, seed: 9306, cityTag: 'Shinjuku' },
        { kind: 'gym', x: -182, z: 220, rotY: Math.PI / 2, roadAxis: 'z', roadCoord: -135, seed: 9307, cityTag: 'Roppongi' },
        { kind: 'transit-hub', x: -182, z: 320, rotY: Math.PI / 2, roadAxis: 'z', roadCoord: -135, seed: 9310, cityTag: 'Tokyo Stn' },
      ],
      tokyoClear
    );

    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 303,
      cityLabel: 'Tokyo',
      buildingCount: 640,
      maxHeight: 185,
      spreadRadius: 1160,
      clearCenters: tokyoClear,
      parkZones: activeParks,
      farmPos: { x: 820, z: 540 },
      riverChannel: { axis: 'z', center: 420, halfWidth: 130 },
      roads: rawRoads,
      baseColor: '#9ca8b8',
      palette: ['#a4b0bf', '#8d9cb0', '#bfc7d1', '#7d8fa6', '#b8b6b0'],
      outPortals: portals,
    });

    portals.push(
      createGroundedPortalBuilding('shop', 'Shibuya Konbini & Espresso', 74, 0, 82, textures, uniforms, 3041),
      createGroundedPortalBuilding('office', 'Minato Tech Tower (3 Floors)', -120, 0, 82, textures, uniforms, 3042),
      createLandmarkDoorPortal('observatory', 'Tokyo Tower FootTown & Observatory', 0, 0, 44, 3043, 0)
    );
  } else if (destinationId === 'paris') {
    const eiffel = createLatticeTower('eiffel', textures);
    const arc = createArcDeTriomphe(textures);
    arc.position.set(-215, 0, -275);
    arc.rotation.y = 0.4;
    // The Louvre entrance is a transparent square glass pyramid, not a solid cone.
    // Its 21m footprint and 21m apex preserve the real human-scale relationship
    // with the surrounding palace courtyard.
    const louvre = new THREE.Group();
    const louvreGlass = new THREE.MeshPhysicalMaterial({
      color: '#bfe0ff', roughness: 0.08, metalness: 0.12,
      transparent: true, opacity: 0.48, transmission: 0.62,
      thickness: 0.08, clearcoat: 1, side: THREE.DoubleSide,
      depthWrite: false,
    });
    const louvreFrame = new THREE.MeshStandardMaterial({
      color: '#7d8992', roughness: 0.28, metalness: 0.82,
    });
    const halfBase = 10.8;
    const apex = new THREE.Vector3(0, 21.6, 0);
    const corners = [
      new THREE.Vector3(-halfBase, 0, -halfBase),
      new THREE.Vector3(halfBase, 0, -halfBase),
      new THREE.Vector3(halfBase, 0, halfBase),
      new THREE.Vector3(-halfBase, 0, halfBase),
    ];
    for (let side = 0; side < 4; side++) {
      const a = corners[side];
      const b = corners[(side + 1) % 4];
      const panelGeo = new THREE.BufferGeometry();
      panelGeo.setAttribute('position', new THREE.Float32BufferAttribute([
        a.x, a.y, a.z, b.x, b.y, b.z, apex.x, apex.y, apex.z,
      ], 3));
      panelGeo.computeVertexNormals();
      louvre.add(new THREE.Mesh(panelGeo, louvreGlass));
      louvre.add(createStrutBetween(a, apex, 0.12, 0.12, louvreFrame, 6));
      const baseBar = createStrutBetween(a, b, 0.13, 0.13, louvreFrame, 6);
      louvre.add(baseBar);
    }
    const louvreBase = new THREE.Mesh(
      new THREE.BoxGeometry(22.8, 0.5, 22.8),
      makeUrbanMat('#d7d0c4', uniforms, { roughness: 0.82, map: textures.sandstone })
    );
    louvreBase.position.y = 0.25;
    louvre.add(louvreBase);
    louvre.position.set(245, 0, -215);

    for (const bx of [-175, 145]) {
      const seineBridge = createStoneArchBridge({
        spanLength: 120,
        width: 19,
        deckY: 5.5,
        rampLength: 28,
        archCount: 4,
        textures,
      });
      seineBridge.position.set(bx, 0, 112);
      group.add(seineBridge);
    }
    group.add(eiffel, arc, louvre);

    activeParks = [{ x: 0, z: -245, w: 170, d: 340 }];
    // Two seamless Seine bridge avenues with smooth approach ramps (span z=52..172, ramps z=24..52 & 172..200)
    const rawRoads: RoadLaneSpec[] = [
      { axis: 'x', center: 220, min: -820, max: 820 },
      { axis: 'x', center: -145, min: -820, max: 820 },
      {
        axis: 'z',
        center: 145,
        min: -800,
        max: 760,
        bridgeProfile: { deckY: 5.8, spanMin: 52, spanMax: 172, rampLen: 28 },
      },
      {
        axis: 'z',
        center: -175,
        min: -800,
        max: 760,
        bridgeProfile: { deckY: 5.8, spanMin: 52, spanMax: 172, rampLen: 28 },
      },
    ];

    const parisClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 72 },
      { x: 245, z: -215, r: 58 },
      { x: -215, z: -275, r: 58 },
      { x: 132, z: 205, r: 24 },
      { x: -162, z: -132, r: 26 },
    ];

    placeVenues(
      [
        { kind: 'starbucks', x: 65, z: 256, rotY: Math.PI, roadAxis: 'x', roadCoord: 220, seed: 9401, cityTag: 'Seine' },
        { kind: 'shopping-centre', x: -45, z: 270, rotY: Math.PI, roadAxis: 'x', roadCoord: 220, seed: 9402, cityTag: 'Galeries' },
        { kind: 'farmers-market', x: 185, z: 262, rotY: Math.PI, roadAxis: 'x', roadCoord: 220, seed: 9407, cityTag: 'Bastille' },
        { kind: 'street-concert', x: -115, z: -185, rotY: 0, roadAxis: 'x', roadCoord: -145, seed: 9408, cityTag: 'Montmartre' },
        { kind: 'parking-garage', x: 265, z: 265, rotY: Math.PI, roadAxis: 'x', roadCoord: 220, seed: 9403, cityTag: 'Paris' },
        { kind: 'ikea', x: -340, z: 270, rotY: Math.PI, roadAxis: 'x', roadCoord: 220, seed: 9404, cityTag: 'Paris' },
        { kind: 'gym', x: -265, z: -185, rotY: 0, roadAxis: 'x', roadCoord: -145, seed: 9405, cityTag: 'Élysées' },
        { kind: 'cinema', x: 355, z: -186, rotY: 0, roadAxis: 'x', roadCoord: -145, seed: 9406, cityTag: 'Louvre' },
      ],
      parisClear
    );

    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 404,
      cityLabel: 'Paris',
      buildingCount: 580,
      maxHeight: 34,
      haussmannMode: true,
      spreadRadius: 1140,
      clearCenters: parisClear,
      clearCorridors: [
        { xMin: 124, xMax: 166, zMin: 20, zMax: 204 },
        { xMin: -196, xMax: -154, zMin: 20, zMax: 204 },
      ],
      parkZones: activeParks,
      farmPos: { x: 760, z: -580 },
      riverChannel: { axis: 'x', center: 112, halfWidth: 54 },
      roads: rawRoads,
      baseColor: '#d4cbb8',
      palette: ['#dbd3c2', '#cfc5b0', '#c7bda8', '#dfd7c8', '#b8b0a0'],
      outPortals: portals,
    });

    portals.push(
      createGroundedPortalBuilding('cafe', 'Boulangerie & Café de Seine', 132, 0, 205, textures, uniforms, 4041),
      createGroundedPortalBuilding('office', 'Champs-Élysées Studio (3 Floors)', -162, 0, -132, textures, uniforms, 4042),
      createLandmarkDoorPortal('museum', 'Musée du Louvre — Grand Pyramid', 245, 0, -184, 4043, 0),
      createLandmarkDoorPortal('observatory', 'Eiffel Tower Pier Elevator & Summit', 31, 0, 31, 4044, Math.PI / 4)
    );
  } else if (destinationId === 'san-francisco') {
    // Golden Gate Bridge: main deck z=-195..225, smooth 104m ramps touch down flush at z=-299 & z=+329!
    const goldenGate = createEngineeredSuspensionBridge({
      spanLength: 420,
      towerHeight: 158,
      deckHeight: 36,
      rampLength: 104,
      towerColor: '#c8452c',
      cableColor: '#b53a24',
      deckColor: '#48505a',
      isStone: false,
      uniforms,
      textures,
    });
    goldenGate.position.set(0, 0, 15);

    const transamerica = new THREE.Group();
    const bodyMat = makeUrbanMat('#e3e7ec', uniforms, { roughness: 0.42, metalness: 0.24, style: 0.65, map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.16, 0.16) });
    const py = new THREE.Mesh(new THREE.ConeGeometry(28, 225, 4), bodyMat);
    py.rotation.y = Math.PI / 4;
    py.position.y = 112.5;
    transamerica.add(py);
    for (const sx of [-15, 15]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(9, 120, 10), bodyMat);
      wing.position.set(sx, 75, 0);
      transamerica.add(wing);
    }
    transamerica.position.set(185, 0, -265);

    const alcatraz = new THREE.Group();
    const rock = new THREE.Mesh(
      new THREE.CylinderGeometry(52, 66, 16, 12),
      new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#8f897d', roughness: 0.92 })
    );
    rock.position.y = 6;
    const cellhouse = new THREE.Mesh(
      new THREE.BoxGeometry(58, 12, 20),
      makeUrbanMat('#c9c5bb', uniforms, { roughness: 0.82, map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.2, 0.2) })
    );
    cellhouse.position.y = 20;
    alcatraz.add(rock, cellhouse);
    alcatraz.position.set(345, -2, -25);
    group.add(goldenGate, transamerica, alcatraz);

    activeParks = [{ x: -245, z: -510, w: 320, d: 210 }];
    const rawRoads: RoadLaneSpec[] = [
      { axis: 'x', center: -330, min: -800, max: 800 }, // SF Presidio / Marina Blvd
      { axis: 'x', center: 365, min: -800, max: 800 }, // Marin Headlands Connecting Hwy
      { axis: 'z', center: 110, min: -820, max: -330 },
      {
        axis: 'z',
        center: 0,
        min: -820,
        max: 780,
        bridgeProfile: { deckY: 37.1, spanMin: -195, spanMax: 225, rampLen: 104 },
      },
    ];

    const sfClear: Array<{ x: number; z: number; r: number }> = [
      { x: 185, z: -265, r: 54 },
      { x: 345, z: -25, r: 85 },
      { x: 98, z: -362, r: 24 },
      { x: 142, z: -362, r: 26 },
    ];

    placeVenues(
      [
        { kind: 'costco', x: 260, z: -378, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9501, cityTag: 'SoMa' },
        { kind: 'apple-store', x: 45, z: -368, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9508, cityTag: 'Union Sq' },
        { kind: 'starbucks', x: -85, z: -368, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9502, cityTag: 'Marina' },
        { kind: 'food-truck-meetup', x: -345, z: -372, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9509, cityTag: 'Presidio' },
        { kind: 'parking-garage', x: 360, z: -375, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9503, cityTag: 'SF' },
        { kind: 'gym', x: -165, z: -372, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9504, cityTag: 'Bay' },
        { kind: 'diner', x: -255, z: -368, rotY: 0, roadAxis: 'x', roadCoord: -330, seed: 9505, cityTag: 'SF' },
        { kind: 'ikea', x: 220, z: 415, rotY: Math.PI, roadAxis: 'x', roadCoord: 365, seed: 9506, cityTag: 'Marin' },
        { kind: 'petrol-station', x: -140, z: 405, rotY: Math.PI, roadAxis: 'x', roadCoord: 365, seed: 9507, cityTag: 'Marin' },
      ],
      sfClear
    );

    // Baker Beach overlooking the Golden Gate Bridge!
    placeBeach({ x: -245, z: -170, length: 220, depth: 38, rotY: 0, tropical: false, seed: 9590 }, sfClear);

    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 505,
      cityLabel: 'San Francisco',
      buildingCount: 520,
      maxHeight: 165,
      spreadRadius: 1140,
      clearCenters: sfClear,
      clearCorridors: [{ xMin: -36, xMax: 36, zMin: -315, zMax: 345 }],
      parkZones: activeParks,
      farmPos: { x: -640, z: 540 },
      riverChannel: { axis: 'x', center: 15, halfWidth: 165 },
      roads: rawRoads,
      baseColor: '#c4c9cf',
      palette: ['#ced3d9', '#b5bcc4', '#9aa9b8', '#cfc5b6', '#a8b5c2'],
      outPortals: portals,
    });

    portals.push(
      createGroundedPortalBuilding('cafe', 'Embarcadero Coffee & Market', 98, 0, -362, textures, uniforms, 5051),
      createGroundedPortalBuilding('office', 'Bayfront Tech HQ (3 Floors)', 142, 0, -362, textures, uniforms, 5052),
      createLandmarkDoorPortal('penthouse', 'Transamerica Pyramid Sky Lobby', 185, 0, -240, 5053, 0)
    );
  } else if (destinationId === 'grand-canyon') {
    group.add(createGrandCanyonTerrain(uniforms, textures));
    // Place the visitor portal on the same sampled east-rim surface as the skywalk.
    portals.push(createLandmarkDoorPortal('observatory', 'Grand Canyon Skywalk Visitor Centre', 382, getGrandCanyonHeightAt(382, 45), 45, 8114, Math.PI / 2));
  } else if (destinationId === 'rio') {
    group.add(createRioLandmarks(textures));
    activeParks = [{ x: -160, z: 100, w: 200, d: 180 }];
    const rioClear: Array<{ x: number; z: number; r: number }> = [
      { x: -90, z: -85, r: 215 },
      { x: 220, z: -120, r: 155 },
      { x: 65, z: 165, r: 24 },
      { x: -45, z: 165, r: 26 },
    ];
    // Iconic Copacabana Sandy Beach & Boardwalk right along Rio's Atlantic shore!
    placeBeach({ x: 40, z: 145, length: 340, depth: 44, rotY: 0, tropical: true, seed: 9690 }, rioClear);
    placeVenues(
      [
        { kind: 'starbucks', x: -120, z: 85, rotY: 0, roadAxis: 'x', roadCoord: 120, seed: 9601, cityTag: 'Copacabana' },
        { kind: 'shopping-centre', x: 220, z: 75, rotY: 0, roadAxis: 'x', roadCoord: 120, seed: 9602, cityTag: 'Rio' },
        { kind: 'gym', x: -245, z: 82, rotY: 0, roadAxis: 'x', roadCoord: 120, seed: 9603, cityTag: 'Ipanema' },
        { kind: 'parking-garage', x: 350, z: 78, rotY: 0, roadAxis: 'x', roadCoord: 120, seed: 9604, cityTag: 'Rio' },
      ],
      rioClear
    );
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 811,
      cityLabel: 'Rio',
      buildingCount: 440,
      maxHeight: 92,
      spreadRadius: 1080,
      clearCenters: rioClear,
      parkZones: activeParks,
      riverChannel: { axis: 'x', center: 270, halfWidth: 110 },
      roads: [
        { axis: 'x', center: 120, min: -680, max: 680 },
        { axis: 'z', center: 115, min: -560, max: 120 },
      ],
      baseColor: '#d9ccb8',
      palette: ['#e2d5c1', '#c7b8a3', '#d49b76', '#9db5c4', '#c9d1d6'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('cafe', 'Copacabana Beach Café', 65, 0, 165, textures, uniforms, 8111),
      createGroundedPortalBuilding('office', 'Guanabara Bay Tower (3 Floors)', -45, 0, 165, textures, uniforms, 8112),
      createLandmarkDoorPortal('temple', 'Corcovado Summit Sanctuary Chapel', -90, 200, -76, 8113, 0)
    );
  } else if (destinationId === 'rome') {
    group.add(createRomeLandmarks(textures));
    activeParks = [{ x: 230, z: 210, w: 210, d: 190 }];
    const romeClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 96 },
      { x: -210, z: -145, r: 68 },
      { x: 110, z: 80, r: 24 },
      { x: -110, z: 80, r: 26 },
    ];
    placeVenues(
      [
        { kind: 'starbucks', x: 220, z: 68, rotY: 0, roadAxis: 'x', roadCoord: 105, seed: 9701, cityTag: 'Roma' },
        { kind: 'shopping-centre', x: 350, z: 58, rotY: 0, roadAxis: 'x', roadCoord: 105, seed: 9702, cityTag: 'Roma' },
        { kind: 'parking-garage', x: 170, z: -240, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 125, seed: 9703, cityTag: 'Roma' },
        { kind: 'gym', x: 240, z: -158, rotY: 0, roadAxis: 'x', roadCoord: -120, seed: 9704, cityTag: 'Roma' },
      ],
      romeClear
    );
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 822,
      cityLabel: 'Rome',
      buildingCount: 520,
      maxHeight: 34,
      haussmannMode: true,
      spreadRadius: 1100,
      clearCenters: romeClear,
      parkZones: activeParks,
      farmPos: { x: 680, z: -540 },
      riverChannel: { axis: 'z', center: -360, halfWidth: 58 },
      roads: [
        { axis: 'x', center: 105, min: -280, max: 760 },
        { axis: 'z', center: 125, min: -680, max: 680 },
        { axis: 'x', center: -120, min: -280, max: 760 },
      ],
      baseColor: '#d8b48e',
      palette: ['#dfb992', '#cc9f78', '#e3c7a6', '#c28c6b', '#d4be9e'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('cafe', 'Trattoria del Colosseo', 110, 0, 80, textures, uniforms, 8221),
      createGroundedPortalBuilding('office', 'Via Veneto Architecture Studio', -110, 0, 80, textures, uniforms, 8222),
      createLandmarkDoorPortal('museum', 'Colosseum Imperial Gallery', 0, 0, 62, 8223, 0),
      createLandmarkDoorPortal('temple', 'Pantheon Rotunda Sanctuary', -210, 0, -104, 8224, 0)
    );
  } else if (destinationId === 'athens') {
    group.add(createAthensLandmarks(textures));
    activeParks = [{ x: 250, z: 185, w: 190, d: 170 }];
    const athensClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: -15, r: 210 },
      { x: 195, z: 145, r: 24 },
      { x: -195, z: 145, r: 26 },
    ];
    placeVenues(
      [
        { kind: 'starbucks', x: 80, z: 248, rotY: Math.PI, roadAxis: 'x', roadCoord: 210, seed: 9751, cityTag: 'Athens' },
        { kind: 'ikea', x: -340, z: 260, rotY: Math.PI, roadAxis: 'x', roadCoord: 210, seed: 9752, cityTag: 'Athens' },
        { kind: 'parking-garage', x: 340, z: 256, rotY: Math.PI, roadAxis: 'x', roadCoord: 210, seed: 9753, cityTag: 'Athens' },
      ],
      athensClear
    );
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 833,
      cityLabel: 'Athens',
      buildingCount: 480,
      maxHeight: 28,
      haussmannMode: true,
      spreadRadius: 1080,
      clearCenters: athensClear,
      parkZones: activeParks,
      roads: [
        { axis: 'x', center: 210, min: -740, max: 740 },
        { axis: 'z', center: 220, min: -680, max: 680 },
      ],
      baseColor: '#ece7dc',
      palette: ['#f2ede4', '#e3dccd', '#d6c8b2', '#cfdbe3', '#e8dfd1'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('shop', 'Plaka Agora Market & Bakery', 195, 0, 145, textures, uniforms, 8331),
      createGroundedPortalBuilding('office', 'Aegean Maritime Office', -195, 0, 145, textures, uniforms, 8332),
      createLandmarkDoorPortal('temple', 'Parthenon Inner Sanctuary (Acropolis)', 10, 78.6, 28, 8333, 0.24)
    );
  } else if (destinationId === 'swiss-alps') {
    group.add(createSwissAlpsTerrainAndLandmarks(textures));
    portals.push(
      createLandmarkDoorPortal('chalet', 'Matterhorn Alpine Chalet Lodge', 115, 6.2, 165, 8441, 0),
      createLandmarkDoorPortal('cafe', 'Zermatt Mountain Fondue & Cocoa House', 48, 6.2, 130, 8442, 0.4),
      createLandmarkDoorPortal('house', 'Edelweiss Timber Cabin', 92, 6.2, 95, 8443, -0.3)
    );
  } else if (destinationId === 'dubai') {
    group.add(createDubaiLandmarks(uniforms, textures));
    activeParks = [{ x: -245, z: 195, w: 180, d: 200 }];
    const dubaiClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 78 },
      { x: 320, z: 210, r: 115 },
      { x: 95, z: 120, r: 24 },
      { x: -95, z: 120, r: 26 },
    ];
    // Jumeirah Beach & Boardwalk overlooking the Persian Gulf!
    placeBeach({ x: 226, z: -180, length: 240, depth: 42, rotY: Math.PI / 2, tropical: true, seed: 9890 }, dubaiClear);
    placeVenues(
      [
        { kind: 'shopping-centre', x: -245, z: -190, rotY: 0, roadAxis: 'x', roadCoord: -140, seed: 9801, cityTag: 'Dubai Mall' },
        { kind: 'ikea', x: -420, z: 165, rotY: Math.PI, roadAxis: 'x', roadCoord: 115, seed: 9802, cityTag: 'Dubai' },
        { kind: 'starbucks', x: 148, z: 220, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 110, seed: 9803, cityTag: 'Marina' },
        { kind: 'parking-garage', x: -165, z: -260, rotY: Math.PI / 2, roadAxis: 'z', roadCoord: -120, seed: 9804, cityTag: 'Downtown' },
        { kind: 'gym', x: -160, z: 320, rotY: Math.PI / 2, roadAxis: 'z', roadCoord: -120, seed: 9805, cityTag: 'Dubai' },
      ],
      dubaiClear
    );
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 855,
      cityLabel: 'Dubai',
      buildingCount: 540,
      maxHeight: 235,
      spreadRadius: 1120,
      clearCenters: dubaiClear,
      parkZones: activeParks,
      riverChannel: { axis: 'z', center: 390, halfWidth: 145 },
      roads: [
        { axis: 'z', center: 110, min: -780, max: 780 },
        { axis: 'z', center: -120, min: -780, max: 780 },
        { axis: 'x', center: 115, min: -740, max: 205 },
        { axis: 'x', center: -140, min: -740, max: 205 },
      ],
      baseColor: '#b7c7d8',
      palette: ['#c2d3e3', '#a6b9cc', '#dfd3be', '#92adc4', '#cfd7e0'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('shop', 'Dubai Marina Souk & Coffee', 95, 0, 120, textures, uniforms, 8551),
      createGroundedPortalBuilding('office', 'Emirates Sky Tower Office', -95, 0, 120, textures, uniforms, 8552),
      createLandmarkDoorPortal('penthouse', 'Burj Khalifa At-The-Top Sky Penthouse', 0, 0, 38, 8553, 0),
      createLandmarkDoorPortal('penthouse', 'Burj Al Arab Royal Suite', 306, 4.2, 224, 8554, 0)
    );
  } else if (destinationId === 'taj-mahal') {
    group.add(createTajMahalLandmarks(textures));
    activeParks = [
      { x: -85, z: 168, w: 120, d: 210 },
      { x: 85, z: 168, w: 120, d: 210 },
    ];
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 866,
      cityLabel: 'Agra',
      buildingCount: 420,
      maxHeight: 30,
      haussmannMode: true,
      spreadRadius: 1080,
      clearCenters: [
        { x: 0, z: 0, r: 105 },
        { x: 0, z: 168, r: 135 },
        { x: 0, z: 290, r: 48 },
        { x: 145, z: 335, r: 24 },
        { x: -145, z: 335, r: 26 },
      ],
      parkZones: activeParks,
      farmPos: { x: 640, z: -480 },
      riverChannel: { axis: 'x', center: -155, halfWidth: 72 },
      roads: [
        { axis: 'x', center: 350, min: -720, max: 720 },
        { axis: 'z', center: 185, min: -60, max: 740 },
      ],
      baseColor: '#d9c0a3',
      palette: ['#e0c9ad', '#c99b7c', '#d4b394', '#bfa082', '#e3d3be'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('shop', 'Agra Spice & Chai Bazaar', 145, 0, 335, textures, uniforms, 8661),
      createGroundedPortalBuilding('museum', 'Yamuna Heritage Center', -145, 0, 335, textures, uniforms, 8662),
      createLandmarkDoorPortal('temple', 'Taj Mahal Inner Marble Sanctuary', 0, 8, 38, 8663, 0)
    );
  } else if (destinationId === 'great-wall') {
    group.add(createGreatWallTerrainAndLandmarks(textures));
    // The first western beacon tower (i = 3) shares the wall's sampled ridge height
    // and tangent, so its entrance stays attached to the same winding mountain path.
    const towerX = -711;
    const towerZ = Math.sin(towerX * 0.0028) * 185 + Math.cos(towerX * 0.0065) * 65;
    const nextX = towerX + 23;
    const nextZ = Math.sin(nextX * 0.0028) * 185 + Math.cos(nextX * 0.0065) * 65;
    const towerYaw = -Math.atan2(nextZ - towerZ, nextX - towerX);
    portals.push(createLandmarkDoorPortal('museum', 'Great Wall Beacon Watchtower', towerX, getGreatWallHeightAt(towerX, towerZ), towerZ, 8671, towerYaw));
  } else if (destinationId === 'sydney') {
    group.add(createSydneyLandmarks(textures));
    activeParks = [{ x: 255, z: 345, w: 220, d: 210 }];
    const sydneyClear: Array<{ x: number; z: number; r: number }> = [
      { x: 115, z: 45, r: 92 },
      { x: -75, z: -25, r: 85 },
      { x: 85, z: 292, r: 24 },
      { x: -15, z: 292, r: 26 },
    ];
    // Iconic Sydney Harbour Sandy Beach & Boardwalk!
    placeBeach({ x: -340, z: 138, length: 240, depth: 40, rotY: Math.PI, tropical: true, seed: 9990 }, sydneyClear);
    placeVenues(
      [
        { kind: 'ikea', x: -240, z: 315, rotY: Math.PI, roadAxis: 'x', roadCoord: 265, seed: 9901, cityTag: 'Tempe' },
        { kind: 'costco', x: -395, z: 315, rotY: Math.PI, roadAxis: 'x', roadCoord: 265, seed: 9902, cityTag: 'Sydney' },
        { kind: 'starbucks', x: 180, z: 302, rotY: Math.PI, roadAxis: 'x', roadCoord: 265, seed: 9903, cityTag: 'Quay' },
        { kind: 'parking-garage', x: -165, z: -360, rotY: 0, roadAxis: 'x', roadCoord: -315, seed: 9904, cityTag: 'North Sydney' },
        { kind: 'shopping-centre', x: 195, z: -365, rotY: 0, roadAxis: 'x', roadCoord: -315, seed: 9905, cityTag: 'Harbour' },
        { kind: 'gym', x: 35, z: -356, rotY: 0, roadAxis: 'x', roadCoord: -315, seed: 9906, cityTag: 'Sydney' },
      ],
      sydneyClear
    );
    // Continuous Sydney Harbour Bridge Expressway (main deck z=-195..145, smooth 96m ramps touch down at -291 & +241!)
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 877,
      cityLabel: 'Sydney',
      buildingCount: 490,
      maxHeight: 165,
      spreadRadius: 1100,
      clearCenters: sydneyClear,
      clearCorridors: [{ xMin: -110, xMax: -40, zMin: -305, zMax: 255 }],
      parkZones: activeParks,
      riverChannel: { axis: 'x', center: -25, halfWidth: 145 },
      roads: [
        { axis: 'x', center: 265, min: -740, max: 740 },
        { axis: 'x', center: -315, min: -740, max: 740 },
        { axis: 'z', center: 115, min: 265, max: 760 },
        {
          axis: 'z',
          center: -75,
          min: -740,
          max: 760,
          bridgeProfile: { deckY: 34.0, spanMin: -195, spanMax: 145, rampLen: 96 },
        },
      ],
      baseColor: '#b9c4cf',
      palette: ['#c6cfd9', '#a6b5c4', '#d9ceb8', '#8fa5b8', '#c9c4ba'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('cafe', 'Circular Quay Espresso & Market', 85, 0, 292, textures, uniforms, 8771),
      createGroundedPortalBuilding('office', 'Harbourfront Tower (3 Floors)', -15, 0, 292, textures, uniforms, 8772),
      createLandmarkDoorPortal('museum', 'Sydney Opera House Concert Hall', 115, 9.5, 80, 8773, 0)
    );
  } else if (destinationId === 'reykjavik') {
    group.add(createReykjavikLandmarks(textures));
    activeParks = [{ x: -120, z: 120, w: 140, d: 140 }];
    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: 888,
      cityLabel: 'Reykjavik',
      buildingCount: 340,
      maxHeight: 28,
      haussmannMode: true,
      spreadRadius: 1020,
      clearCenters: [
        { x: 0, z: -30, r: 58 },
        { x: -250, z: -220, r: 210 },
        { x: 210, z: -180, r: 105 },
        { x: 65, z: 75, r: 24 },
        { x: -55, z: 75, r: 26 },
      ],
      parkZones: activeParks,
      riverChannel: { axis: 'x', center: 255, halfWidth: 120 },
      roads: [
        { axis: 'x', center: 85, min: -680, max: 680 },
        { axis: 'z', center: 85, min: -580, max: 125 },
      ],
      baseColor: '#98a6b5',
      palette: ['#c9574a', '#4a7c9c', '#d8a64e', '#e2e8f0', '#5a8066'],
      outPortals: portals,
    });
    portals.push(
      createGroundedPortalBuilding('cafe', 'Nordic Harbor Bakery', 65, 0, 75, textures, uniforms, 8881),
      createGroundedPortalBuilding('observatory', 'Arctic Geothermal & Aurora Lab', -55, 0, 75, textures, uniforms, 8882),
      createLandmarkDoorPortal('temple', 'Hallgrímskirkja Cathedral Nave', 0, 0, -18, 8883, 0)
    );
  } else {
    const destCfg = getDestinationById(destinationId);
    let cityHash = 0;
    for (let i = 0; i < destinationId.length; i++) {
      cityHash = (cityHash * 31 + destinationId.charCodeAt(i)) >>> 0;
    }
    const citySeed = 1100 + (cityHash % 8800);
    const theme = destCfg.archTheme ?? 'glass-metropolis';

    // 1. Signature Regional Central Landmark Monument at (0, 0) tailored to the city's architectural theme
    const monument = new THREE.Group();
    if (theme === 'european-heritage' || theme === 'mediterranean' || theme === 'alpine-valley') {
      const stoneMat = makeUrbanMat(
        theme === 'mediterranean' ? '#e8dcc8' : theme === 'alpine-valley' ? '#dfc39d' : '#d5cab8',
        uniforms,
        { roughness: 0.86, map: textures.sandstone }
      );
      const domeMat = new THREE.MeshStandardMaterial({
        map: textures.metal, normalMap: getProceduralNormalMap(textures.metal), normalScale: new THREE.Vector2(0.24, 0.24),
        color: theme === 'mediterranean' ? '#2563eb' : '#4a7c66',
        roughness: 0.42,
        metalness: 0.58,
      });
      const podium = new THREE.Mesh(new THREE.BoxGeometry(58, 16, 58), stoneMat);
      podium.position.y = 8;
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(20, 22, 24, 16), stoneMat);
      drum.position.y = 28;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), domeMat);
      dome.position.y = 40;
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 12, 10), stoneMat);
      lantern.position.y = 63;
      monument.add(podium, drum, dome, lantern);
      for (const cx of [-24, 24]) {
        for (const cz of [-24, 24]) {
          const belfry = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.4, 46, 10), stoneMat);
          belfry.position.set(cx, 23, cz);
          const cap = new THREE.Mesh(new THREE.ConeGeometry(4.6, 11, 10), domeMat);
          cap.position.set(cx, 51.5, cz);
          monument.add(belfry, cap);
        }
      }
    } else if (theme === 'desert-modern' || theme === 'asian-neon' || theme === 'glass-metropolis') {
      const glassColor =
        theme === 'desert-modern' ? '#d8c39e' : theme === 'asian-neon' ? '#7dd3fc' : '#93c5fd';
      const towerMat = makeUrbanMat(glassColor, uniforms, {
        roughness: 0.24,
        metalness: 0.72,
        style: 0.65,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: theme === 'asian-neon' ? '#38bdf8' : '#fbbf24',
        emissive: theme === 'asian-neon' ? '#0284c7' : '#d97706',
        emissiveIntensity: 1.6,
        roughness: 0.3,
      });
      const baseH = 145 + (cityHash % 75);
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(18, 26, baseH * 0.55, 8), towerMat);
      t1.position.y = baseH * 0.275;
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(11, 17, baseH * 0.35, 8), towerMat);
      t2.position.y = baseH * 0.725;
      const obsRing = new THREE.Mesh(new THREE.CylinderGeometry(16.5, 16.5, 4.2, 16), accentMat);
      obsRing.position.y = baseH * 0.86;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(3.2, 44, 8), accentMat);
      spire.position.y = baseH * 0.9 + 22;
      monument.add(t1, t2, obsRing, spire);
    } else {
      // 'nordic-harbor' | 'tropical-coastal'
      const stoneMat = makeUrbanMat('#e2e8f0', uniforms, { roughness: 0.82, map: textures.concrete, normalMap: textures.concreteNormal });
      const sail1 = new THREE.Mesh(new THREE.ConeGeometry(24, 58, 5), stoneMat);
      sail1.position.set(-10, 29, 0);
      sail1.rotation.z = -0.18;
      const sail2 = new THREE.Mesh(new THREE.ConeGeometry(20, 48, 5), stoneMat);
      sail2.position.set(12, 24, 6);
      sail2.rotation.z = 0.16;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(56, 8, 44), stoneMat);
      plinth.position.y = 4;
      monument.add(plinth, sail1, sail2);
    }
    group.add(monument);

    activeParks = [{ x: -195, z: -185, w: 185, d: 185 }];
    const customClear: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 58 },
      { x: 54, z: 48, r: 24 },
      { x: -54, z: 48, r: 26 },
    ];

    const rawRoads: RoadLaneSpec[] = [
      { axis: 'x', center: 60, min: -780, max: 780 },
      { axis: 'x', center: -135, min: -780, max: 780 },
    ];

    // If coastal or river city, add a harbor/river channel, drivable bridge with ramps, and waterfront beach!
    let riverChannelSpec: { axis: 'x' | 'z'; center: number; halfWidth: number } | undefined;
    const clearCorridors: Array<{ xMin: number; xMax: number; zMin: number; zMax: number }> = [];
    if (destCfg.hasWater) {
      riverChannelSpec = { axis: 'x', center: 225, halfWidth: 64 };
      const harborBridge = createStoneArchBridge({
        spanLength: 136,
        width: 19,
        deckY: 6.4,
        rampLength: 32,
        archCount: 4,
        textures,
      });
      harborBridge.position.set(60, 0, 225);
      group.add(harborBridge);

      rawRoads.push(
        {
          axis: 'z',
          center: 60,
          min: -780,
          max: 760,
          bridgeProfile: { deckY: 6.7, spanMin: 157, spanMax: 293, rampLen: 32 },
        },
        { axis: 'z', center: -140, min: -780, max: 130 }
      );
      clearCorridors.push({ xMin: 38, xMax: 82, zMin: 120, zMax: 330 });

      placeBeach(
        {
          x: -165,
          z: 142,
          length: 210,
          depth: 36,
          rotY: 0,
          tropical: theme === 'tropical-coastal' || theme === 'desert-modern' || theme === 'mediterranean',
          seed: citySeed + 90,
        },
        customClear
      );
    } else {
      rawRoads.push(
        { axis: 'z', center: 60, min: -780, max: 780 },
        { axis: 'z', center: -140, min: -780, max: 780 }
      );
    }

    // Deterministically select 8 diverse real-world brand stores, supermarkets, & social meetup plazas for this city!
    const allVenuesPool: RealWorldVenueKind[] = [
      'apple-store',
      'mcdonalds',
      'starbucks',
      'ikea',
      'costco',
      'tesco',
      'walmart',
      'target',
      '7-eleven',
      'uniqlo',
      'food-truck-meetup',
      'farmers-market',
      'skatepark-meetup',
      'street-concert',
      'transit-hub',
      'shopping-centre',
      'gym',
      'cinema',
      'hospital',
      'diner',
      'petrol-station',
    ];
    const pickV = (offset: number): RealWorldVenueKind =>
      allVenuesPool[(cityHash + offset * 5) % allVenuesPool.length];

    placeVenues(
      [
        { kind: pickV(0), x: 255, z: 108, rotY: Math.PI, roadAxis: 'x', roadCoord: 60, seed: citySeed + 1, cityTag: destCfg.name },
        { kind: pickV(1), x: -245, z: 105, rotY: Math.PI, roadAxis: 'x', roadCoord: 60, seed: citySeed + 2, cityTag: destCfg.name },
        { kind: pickV(2), x: 148, z: 98, rotY: Math.PI, roadAxis: 'x', roadCoord: 60, seed: citySeed + 3, cityTag: destCfg.name },
        { kind: 'parking-garage', x: 105, z: -225, rotY: -Math.PI / 2, roadAxis: 'z', roadCoord: 60, seed: citySeed + 4, cityTag: destCfg.name },
        { kind: pickV(3), x: -115, z: 100, rotY: Math.PI, roadAxis: 'x', roadCoord: 60, seed: citySeed + 5, cityTag: destCfg.name },
        { kind: pickV(4), x: 245, z: -178, rotY: 0, roadAxis: 'x', roadCoord: -135, seed: citySeed + 6, cityTag: destCfg.name },
        { kind: pickV(5), x: -355, z: -178, rotY: 0, roadAxis: 'x', roadCoord: -135, seed: citySeed + 7, cityTag: destCfg.name },
        { kind: pickV(6), x: 385, z: 108, rotY: Math.PI, roadAxis: 'x', roadCoord: 60, seed: citySeed + 8, cityTag: destCfg.name },
      ],
      customClear
    );

    const isHaussmann =
      theme === 'european-heritage' || theme === 'mediterranean' || theme === 'alpine-valley' || theme === 'nordic-harbor';
    const maxH =
      theme === 'desert-modern' || theme === 'asian-neon'
        ? 185
        : theme === 'glass-metropolis'
          ? 155
          : theme === 'tropical-coastal'
            ? 98
            : 42;
    const themePalettes: Record<string, { base: string; pal: string[] }> = {
      'european-heritage': { base: '#d2c6b2', pal: ['#dfd5c4', '#c8bba6', '#b89f88', '#8e9eab', '#cfc2ae'] },
      mediterranean: { base: '#e5dac6', pal: ['#f1eadc', '#d8c3a5', '#c89d7c', '#7fa6c4', '#e0cfb6'] },
      'alpine-valley': { base: '#d9c2a3', pal: ['#e6cfa8', '#c99372', '#d4a86a', '#9ab0bf', '#d2b89a'] },
      'nordic-harbor': { base: '#9aa8b8', pal: ['#c85a48', '#4b7b9c', '#d8a64e', '#e2e8f0', '#5c8268'] },
      'desert-modern': { base: '#d6c3a5', pal: ['#e2d2b8', '#c4b092', '#93b4c8', '#b8a282', '#d0c4b0'] },
      'asian-neon': { base: '#98a6b8', pal: ['#a6b4c6', '#8898ad', '#c2cad4', '#7a8ea6', '#b4b2ac'] },
      'tropical-coastal': { base: '#d4cab8', pal: ['#e2d8c5', '#b8c8d4', '#c9b8a2', '#8fb0c4', '#d8c4a8'] },
      'glass-metropolis': { base: '#a8b2be', pal: ['#b8c2ce', '#98a4b2', '#c8c2b6', '#8898ab', '#7c8c9e'] },
    };
    const chosenPal = themePalettes[theme] ?? themePalettes['glass-metropolis'];

    finalRoads = populateExpandedUrbanDistrict(group, uniforms, textures, {
      seed: citySeed,
      cityLabel: destCfg.name,
      buildingCount: 520,
      maxHeight: maxH,
      haussmannMode: isHaussmann,
      spreadRadius: 1120,
      clearCenters: customClear,
      clearCorridors,
      parkZones: activeParks,
      farmPos: { x: 640, z: -540 },
      riverChannel: riverChannelSpec,
      roads: rawRoads,
      baseColor: chosenPal.base,
      palette: chosenPal.pal,
      outPortals: portals,
    });

    const lm0 = destCfg.heroLandmarks[0] ?? `${destCfg.name} Grand Monument`;
    const lm1 = destCfg.heroLandmarks[1] ?? `${destCfg.name} Cultural Quarter`;
    const lm2 = destCfg.heroLandmarks[2] ?? `${destCfg.name} Sky Tower`;
    portals.push(
      createLandmarkDoorPortal(
        isHaussmann ? 'museum' : 'observatory',
        `${lm0} — Main Hall`,
        0,
        0,
        26,
        citySeed + 71,
        0
      ),
      createGroundedPortalBuilding('cafe', `${lm1} Café & Market`, 54, 0, 48, textures, uniforms, citySeed + 72),
      createGroundedPortalBuilding('office', `${lm2} Executive Tower`, -54, 0, 48, textures, uniforms, citySeed + 73)
    );
  }

  for (const p of portals) {
    group.add(p.mesh);
  }

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
      const std = m as THREE.MeshStandardMaterial;
      if (std.userData.__ufEnhanced || std.userData.__ufWeatherSurface) continue;
      if (std.transparent || std.emissiveIntensity > 0.45) continue;
      const isDarkAsphalt =
        std.map !== null &&
        (std.color.r < 0.45 || std.roughness >= 0.72) &&
        mesh.position.y < 1.5;
      applyWeatherSurfaceShader(std, uniforms, {
        isRoad: isDarkAsphalt || (std.color.r < 0.28 && std.color.g < 0.28 && std.color.b < 0.32),
        puddleBias: isDarkAsphalt ? 0.68 : 0.45,
        allowSnow: destinationId !== 'giza' && destinationId !== 'dubai',
      });
    }
  });

  // Also register bridge ramp underside piers & tower footings as pedestrian obstacles automatically
  for (const r of finalRoads) {
    if (!r.bridgeProfile) continue;
    const bp = r.bridgeProfile;
    const rampMin = bp.spanMin - bp.rampLen;
    const rampMax = bp.spanMax + bp.rampLen;
    if (r.axis === 'x') {
      cityObstacles.push({ minX: rampMin, maxX: rampMax, minZ: r.center - 11.5, maxZ: r.center + 11.5 });
    } else {
      cityObstacles.push({ minX: r.center - 11.5, maxX: r.center + 11.5, minZ: rampMin, maxZ: rampMax });
    }
  }

  // Silence unused import warning if any helper is only referenced indirectly
  void evaluateBridgeElevation;

  activeBuildingCollector = null;
  activeObstacleCollector = null;
  activeUrbanWorldOrigin = null;

  livingCity = createLivingCity(destinationId, finalRoads, activeParks, {
    obstacles: cityObstacles,
    parkingSpots: cityParkingSpots,
    beachZones: cityBeachZones,
    buildingEntrances: portals
      .map((portal) => ({
        x: portal.position.x,
        y: portal.position.y,
        z: portal.position.z,
        label: portal.label,
        kind: portal.id,
      })),
  });
  if (destinationId === 'giza') {
    livingCity.group.position.y = getGizaDesertHeightAt(245, 0);
  }
  group.add(livingCity.group);
  // Facade glazing and masonry surrounds are instanced across the generated district,
  // not individually attached to every building (keeps the city to three extra draw calls).
  cityDetailKit.addFacadeDetails(group, cityBuildings
    .filter((building, index) => index % 3 === 0 && building.width > 13 && building.depth > 13 && building.height > 20)
    .slice(0, 220)
    .map((building, index) => ({
      x: building.x, y: 0, z: building.z,
      width: building.width, depth: building.depth, height: building.height,
      rotation: building.rotation ?? 0, tower: building.kind === 'tower' || building.height > 58, seed: index * 37 + destinationId.length,
    })));

  // High-contrast, fictional commercial campaigns on real skyline facades.
  if (['new-york', 'tokyo', 'london', 'san-francisco', 'dubai'].includes(destinationId)) {
    addCityBillboards(group, cityBuildings, destinationId.length * 71, cityAdTextures);
  }

  const crowdMetadata: CrowdCityMetadata = {
    cityId: destinationId,
    buildings: cityBuildings,
    roads: finalRoads,
    parks: activeParks,
    portals,
    obstacles: cityObstacles,
  };

  const update = (
    elapsed: number,
    dt: number,
    playerLocalPos?: THREE.Vector3,
    crowdDriven = false
  ) => {
    if (londonEyeWheel) {
      londonEyeWheel.rotation.z = elapsed * 0.08;
    }
    themeParkInstance?.update(elapsed, dt);
    livingCity?.update(elapsed, dt, playerLocalPos, crowdDriven);
  };

  const dispose = () => {
    livingCity?.dispose();
    themeParkInstance?.dispose();
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
    cityDetailKit.dispose();
    cityAdTextures.forEach((texture) => texture.dispose());
  };

  return {
    group,
    roadSpecs: finalRoads,
    portals,
    carCount: livingCity.carCount,
    pedestrianCount: livingCity.pedestrianCount,
    moodCounts: livingCity.moodCounts,
    crowdMetadata,
    crowdAgents: livingCity.crowdAgents,
    update,
    getNearestNpc: (pos, maxDist) => livingCity?.getNearestNpc(pos, maxDist) ?? null,
    setConversingNpc: (npcId, pos) => livingCity?.setConversingNpc(npcId, pos),
    setNpcMood: (npcId, mood) => livingCity?.setNpcMood(npcId, mood),
    syncPedMoodVisual: (npcId, mood) => livingCity?.syncPedMoodVisual(npcId, mood),
    hijackNearestEntity: (localOrigin, rayDir, maxRange) =>
      livingCity?.hijackNearestEntity(localOrigin, rayDir, maxRange) ?? null,
    triggerPanic: (localX, localZ, radius) => livingCity?.triggerPanic(localX, localZ, radius),
    restoreAllHijacked: () => livingCity?.restoreAllHijacked(),
    dispose,
  };
}

import * as THREE from 'three';
import { createWorldRaycaster } from './instanceLod';
import type { GrabbableEntitySpec } from './godModeEffects';
import { safeMergeGeometries } from './organicGeometry';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';

const MAX_DESTRUCTIBLE_BUILDINGS = 28;
const MAX_INTACT_CELLS = 12000;
const MAX_DAMAGED_CELLS = 5000;
const DAMAGED_VARIANT_COUNT = 12;
const MAX_DAMAGED_CELLS_PER_VARIANT = Math.ceil(MAX_DAMAGED_CELLS / DAMAGED_VARIANT_COUNT);
const MAX_REBAR_INSTANCES = 4200;

interface HiddenSourceRef {
  kind: 'mesh' | 'instance';
  mesh: THREE.Mesh;
  instancedMesh?: THREE.InstancedMesh;
  instanceId?: number;
  originalMatrix?: THREE.Matrix4;
  wasVisible: boolean;
}

interface VoxelBuilding {
  id: number;
  label: string;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  nx: number;
  ny: number;
  nz: number;
  cellW: number;
  cellH: number;
  cellD: number;
  /** 0 = destroyed, 1 = intact exterior, 2 = exposed damaged interior rim */
  cells: Uint8Array;
  color: THREE.Color;
  damagedColor: THREE.Color;
  colorHex: string;
  source: HiddenSourceRef;
  lastTouched: number;
  totalCells: number;
  aliveCells: number;
}

export interface BuildingCarveResult {
  hit: boolean;
  carvedCount: number;
  collapsedCount: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  buildingLabel: string;
  chunks: GrabbableEntitySpec[];
}

function buildFracturedMasonryGeometry(seed = 1, reliefScale = 0.17): THREE.BufferGeometry {
  // Shared chipped relief with deterministic offsets for coincident vertices.
  const geo = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3);
  const positions = geo.getAttribute('position') as THREE.BufferAttribute;
  const normals = geo.getAttribute('normal') as THREE.BufferAttribute;
  const hash = (x: number, y: number, z: number): number => {
    let h = Math.imul(Math.round(x * 100) + 17 + seed * 13, 374761393);
    h ^= Math.imul(Math.round(y * 100) + 31, 668265263);
    h ^= Math.imul(Math.round(z * 100) + 47, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const relief = (hash(x, y, z) - 0.5) * reliefScale;
    const edgeFactor = 0.55 + 0.45 * Math.max(Math.abs(normals.getX(i)), Math.abs(normals.getY(i)), Math.abs(normals.getZ(i)));
    positions.setXYZ(
      i,
      x + normals.getX(i) * relief * edgeFactor,
      y + normals.getY(i) * relief * edgeFactor,
      z + normals.getZ(i) * relief * edgeFactor
    );
  }
  positions.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildRebarClusterGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const offsets: Array<[number, number, number, number, number]> = [
    [-0.24, 0.14, 0.42, 0.22, -0.18],
    [0.2, -0.1, 0.46, -0.16, 0.24],
    [0.02, 0.24, -0.44, 0.18, 0.12],
    [-0.18, -0.22, -0.42, -0.25, -0.14],
    [0.44, 0.08, 0.12, 0.14, 0.28],
    [-0.44, -0.06, -0.14, -0.18, -0.22],
  ];
  for (const [ox, oy, oz, rx, rz] of offsets) {
    const rod = new THREE.CylinderGeometry(0.035, 0.035, 0.62, 5);
    rod.rotateX(Math.PI / 2 + rx);
    rod.rotateZ(rz);
    rod.translate(ox, oy, oz);
    parts.push(rod);
  }
  const merged = safeMergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Debris that misses this window tries again on its next contact. */
const PROBE_BUDGET_MS = 3;

const NON_BUILDING_ROOTS: ReadonlySet<string> = new Set([
  'LivingCityTrafficAndCrowd',
  'GodModePhysicsRoot',
  'ProceduralBuildingDestructionRoot',
  'TerraWildlifeManagementSystem',
  'DynamicWorldEvents',
  'SkylineRingsGroup',
]);

/**
 * Pooled, Quest 3 90Hz-Safe Procedural Building Destruction Engine.
 *
 * Converts ANY hit/grabbed building or iconic landmark (Empire State Building, Chrysler,
 * One WTC, Eiffel Tower, Big Ben, Burj Khalifa, Hero City towers, Real-World Venues,
 * or Infinite World procedural skyscrapers/houses) on-demand into a 3D structural voxel grid:
 * - Carves real jagged 3D holes/notches where cars, chunks, meteors, lightning, or hands strike
 * - Exposes charred interior concrete floor slabs & bent protruding steel rebar around carved cavities
 * - Runs zero-GC bottom-up structural connectivity BFS so undermined upper floors detach and collapse!
 * - Lets players rip textured architectural chunks directly off ANY building wall/tower and hurl them!
 * - Fully restores all hidden original meshes & instanced buildings on Reset / Rebuild City.
 */
export class BuildingDestructionSystem {
  public readonly group = new THREE.Group();

  private buildings: VoxelBuilding[] = [];
  private nextBuildingId = 1;
  private touchCounter = 1;
  private visualsDirty = false;
  private sceneRoots: THREE.Object3D[] = [];

  // Single-draw-call pooled InstancedMeshes for all carved/damaged buildings
  private intactInst: THREE.InstancedMesh;
  private damagedInst: THREE.InstancedMesh[] = [];
  private rebarInst: THREE.InstancedMesh;

  // Zero-GC scratch helpers
  private readonly _raycaster = createWorldRaycaster();
  private readonly _dummy = new THREE.Object3D();
  private readonly _zeroMatrix = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  private readonly _mat4 = new THREE.Matrix4();
  private readonly _box3 = new THREE.Box3();
  private readonly _size = new THREE.Vector3();
  private readonly _center = new THREE.Vector3();
  private readonly _color = new THREE.Color();
  private readonly _instColor = new THREE.Color();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _bfsQueue = new Int32Array(1024);
  private readonly _bfsVisited = new Uint8Array(1024);
  private readonly _intersectResults: THREE.Intersection[] = [];

  private readonly candidates: THREE.Mesh[] = [];
  private candidateVerdicts = new WeakMap<THREE.Mesh, { count: number; solid: boolean }>();
  private candidatesAt = -Infinity;
  /** Time spent this frame finding buildings that have not been hit before. */
  private probeMs = 0;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(textures: ProceduralTextureBundle) {
    this.group.name = 'ProceduralBuildingDestructionRoot';

    const intactGeo = new THREE.BoxGeometry(1, 1, 1);
    const intactMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.concrete,
      roughness: 0.62,
      metalness: 0.24,
    });
    this.disposables.push(intactGeo, intactMat);
    this.intactInst = new THREE.InstancedMesh(intactGeo, intactMat, MAX_INTACT_CELLS);
    this.intactInst.frustumCulled = true;
    this.intactInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.intactInst.count = 0;
    this.group.add(this.intactInst);

    const debrisMaterials: Array<{ map: THREE.Texture; roughness: number; metalness: number }> = [
      { map: textures.concrete, roughness: 0.96, metalness: 0.04 },
      { map: textures.brick, roughness: 0.91, metalness: 0.02 },
      { map: textures.sandstone, roughness: 0.94, metalness: 0.01 },
      { map: textures.mountainRock, roughness: 0.98, metalness: 0.0 },
    ];
    const debrisRelief = [0.17, 0.22, 0.13, 0.27, 0.11, 0.31, 0.2, 0.35, 0.14, 0.25, 0.09, 0.29];
    for (let variant = 0; variant < DAMAGED_VARIANT_COUNT; variant++) {
      const geo = buildFracturedMasonryGeometry(variant + 1, debrisRelief[variant]);
      const surface = debrisMaterials[variant % debrisMaterials.length];
      const mat = new THREE.MeshStandardMaterial({
        color: '#d4d0c8',
        map: surface.map,
        normalMap: getProceduralNormalMap(surface.map),
        normalScale: new THREE.Vector2(0.34, 0.34),
        roughness: surface.roughness,
        metalness: surface.metalness,
      });
      this.disposables.push(geo, mat);
      const inst = new THREE.InstancedMesh(geo, mat, MAX_DAMAGED_CELLS_PER_VARIANT);
      inst.frustumCulled = true;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.count = 0;
      this.damagedInst.push(inst);
      this.group.add(inst);
    }

    const rebarGeo = buildRebarClusterGeo();
    const rebarMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.55,
      metalness: 0.78,
    });
    this.disposables.push(rebarGeo, rebarMat);
    this.rebarInst = new THREE.InstancedMesh(rebarGeo, rebarMat, MAX_REBAR_INSTANCES);
    this.rebarInst.frustumCulled = true;
    this.rebarInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rebarInst.count = 0;
    this.group.add(this.rebarInst);
  }

  public setDestructibleRoots(roots: THREE.Object3D[]): void {
    this.sceneRoots = roots;
    this.candidatesAt = -Infinity;
  }

  /** Raycasts only meshes that could pass computeHitWorldBounds; impacts must not test every leaf in the city. */
  private castAtBuildings(): void {
    const now = performance.now();
    if (now - this.candidatesAt > 400) {
      this.candidatesAt = now;
      this.candidates.length = 0;
      for (const root of this.sceneRoots) if (root.visible) this.collectCandidates(root);
    }
    for (const mesh of this.candidates) this._raycaster.intersectObject(mesh, false, this._intersectResults);
  }

  private collectCandidates(object: THREE.Object3D): void {
    if (NON_BUILDING_ROOTS.has(object.name) || object.userData.nonDestructibleBuilding === true) return;
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.layers.test(this._raycaster.layers) && this.couldBeBuilding(mesh)) this.candidates.push(mesh);
    for (const child of object.children) this.collectCandidates(child);
  }

  private couldBeBuilding(mesh: THREE.Mesh): boolean {
    const { geometry } = mesh;
    if (geometry.hasAttribute('aLeaf')) return false;
    const count = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    const known = this.candidateVerdicts.get(mesh);
    if (known && known.count === count) return known.solid;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    let solid = false;
    for (let i = 0; i < count && !solid; i++) {
      this._box3.copy(geometry.boundingBox!);
      if (mesh instanceof THREE.InstancedMesh) {
        mesh.getMatrixAt(i, this._mat4);
        this._box3.applyMatrix4(this._mat4.premultiply(mesh.matrixWorld));
      } else {
        this._box3.applyMatrix4(mesh.matrixWorld);
      }
      this._box3.getSize(this._size);
      solid = this._size.y >= 3.6 && this._size.x <= 220 && this._size.z <= 220;
    }
    this.candidateVerdicts.set(mesh, { count, solid });
    return solid;
  }

  private isNonBuildingObject(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (
        NON_BUILDING_ROOTS.has(cur.name) ||
        cur.userData?.nonDestructibleBuilding === true
      ) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  private computeHitWorldBounds(
    mesh: THREE.Mesh,
    instanceId?: number
  ): { valid: boolean; minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } {
    const geo = mesh.geometry;
    if (!geo) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (!geo.boundingBox) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

    mesh.updateWorldMatrix(true, false);
    if (mesh instanceof THREE.InstancedMesh && instanceId !== undefined) {
      mesh.getMatrixAt(instanceId, this._mat4);
      this._mat4.premultiply(mesh.matrixWorld);
      this._box3.copy(geo.boundingBox).applyMatrix4(this._mat4);
    } else {
      this._box3.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);
    }

    this._box3.getSize(this._size);
    const w = this._size.x;
    const h = this._size.y;
    const d = this._size.z;

    // Exclude ground slabs, terrain heightfields, flat roads, lawns, sidewalks, water planes, tiny lamps/signs
    if (h < 3.6) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    if (w < 1.8 && d < 1.8 && h < 12) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    if (w > 145 && d > 145 && h < 36) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    if (w > 220 || d > 220) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    if (this._box3.max.y < 2.2) return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

    // Exclude transparent water/glass veil overlays or purely thin non-solid planes
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (mat && 'opacity' in mat && mat.transparent && (mat as THREE.Material).opacity < 0.35) {
      return { valid: false, minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    }

    return {
      valid: true,
      minX: this._box3.min.x,
      minY: this._box3.min.y,
      minZ: this._box3.min.z,
      maxX: this._box3.max.x,
      maxY: this._box3.max.y,
      maxZ: this._box3.max.z,
    };
  }

  private extractBuildingColor(mesh: THREE.Mesh, instanceId?: number): string {
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    this._color.set('#8d99ae');
    if (mat && 'color' in mat && (mat as THREE.MeshStandardMaterial).color) {
      this._color.copy((mat as THREE.MeshStandardMaterial).color);
    }
    if (mesh instanceof THREE.InstancedMesh && instanceId !== undefined && mesh.instanceColor) {
      mesh.getColorAt(instanceId, this._instColor);
      this._color.multiply(this._instColor);
    }
    // Avoid pitch-black blocks so facades remain clearly readable
    const hsl = { h: 0, s: 0, l: 0 };
    this._color.getHSL(hsl);
    if (hsl.l < 0.18) this._color.setHSL(hsl.h, hsl.s, 0.24);
    return '#' + this._color.getHexString();
  }

  private deriveBuildingLabel(mesh: THREE.Mesh, h: number): string {
    let cur: THREE.Object3D | null = mesh;
    while (cur) {
      if (cur.name && cur.name.length > 2 && !cur.name.startsWith('HeroCity_') && cur.name !== 'HeroCityRoot') {
        return cur.name.replace(/[_-]+/g, ' ');
      }
      cur = cur.parent;
    }
    if (h > 95) return 'Landmark Skyscraper';
    if (h > 40) return 'City Skyscraper';
    if (h > 16) return 'Mid-Rise Building';
    return 'Building Wall';
  }

  private restoreBuildingSource(vb: VoxelBuilding): void {
    const src = vb.source;
    if (src.kind === 'instance' && src.instancedMesh && src.instanceId !== undefined && src.originalMatrix) {
      if (!src.instancedMesh.parent) return;
      src.instancedMesh.setMatrixAt(src.instanceId, src.originalMatrix);
      src.instancedMesh.instanceMatrix.needsUpdate = true;
    } else if (src.kind === 'mesh') {
      if (!src.mesh.parent) return;
      src.mesh.visible = src.wasVisible;
    }
  }

  private evictOldestIfNeeded(): void {
    if (this.buildings.length < MAX_DESTRUCTIBLE_BUILDINGS) return;
    let oldestIdx = 0;
    let oldestTouch = Infinity;
    for (let i = 0; i < this.buildings.length; i++) {
      if (this.buildings[i].lastTouched < oldestTouch) {
        oldestTouch = this.buildings[i].lastTouched;
        oldestIdx = i;
      }
    }
    const removed = this.buildings.splice(oldestIdx, 1)[0];
    if (removed) {
      this.restoreBuildingSource(removed);
      this.visualsDirty = true;
    }
  }

  private voxelizeHitMesh(mesh: THREE.Mesh, instanceId?: number): VoxelBuilding | null {
    // Check if this exact mesh/instance is already voxelized
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.source.mesh === mesh && b.source.instanceId === instanceId) {
        b.lastTouched = ++this.touchCounter;
        return b;
      }
    }

    const bounds = this.computeHitWorldBounds(mesh, instanceId);
    if (!bounds.valid) return null;

    this.evictOldestIfNeeded();

    const w = Math.max(1.5, bounds.maxX - bounds.minX);
    const h = Math.max(2.5, bounds.maxY - bounds.minY);
    const d = Math.max(1.5, bounds.maxZ - bounds.minZ);

    // Finer structural cells keep damage from reading as a handful of giant Lego blocks.
    // The global instancing pools keep the draw-call cost bounded even with this higher detail.
    let nx = THREE.MathUtils.clamp(Math.round(w / 3.8), 3, 12);
    let nz = THREE.MathUtils.clamp(Math.round(d / 3.8), 3, 12);
    let ny = THREE.MathUtils.clamp(Math.round(h / 4.2), 3, 28);
    while (nx * ny * nz > 520) {
      if (ny > 8) ny--;
      else if (nx >= nz && nx > 3) nx--;
      else if (nz > 3) nz--;
      else break;
    }

    const total = nx * ny * nz;
    const cells = new Uint8Array(total);
    cells.fill(1);

    // Preserve the source mesh silhouette instead of filling its axis-aligned bounds.
    // Closed landmarks (pyramids, domes, tapered towers, statues) are sampled with
    // an odd/even ray test. If the source is an open facade shell, fall back to the
    // conservative solid grid rather than accidentally deleting the whole building.
    let occupied = 0;
    let sampled = 0;
    this._raycaster.near = 0.001;
    this._raycaster.far = Math.max(w, h, d) * 2 + 10;

    // Closed landmarks need both entry and exit intersections for parity sampling.
    // FrontSide raycasts miss back faces from inside the mesh, which made the
    // occupancy test fall back to a rectangular AABB and flatten pyramids/domes.
    let boxInverse: THREE.Matrix4 | null = null;
    if (mesh.geometry.type === 'BoxGeometry') {
      boxInverse = this._mat4;
      if (mesh instanceof THREE.InstancedMesh && instanceId !== undefined) {
        mesh.getMatrixAt(instanceId, boxInverse);
        boxInverse.premultiply(mesh.matrixWorld);
      } else boxInverse.copy(mesh.matrixWorld);
      boxInverse.invert();
    }
    const sourceMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const originalSides = sourceMaterials.map((material) => material.side);
    for (const material of sourceMaterials) material.side = THREE.DoubleSide;
    try {
      for (let iy = 0; iy < ny; iy++) {
        for (let iz = 0; iz < nz; iz++) {
          for (let ix = 0; ix < nx; ix++) {
            const px = bounds.minX + (ix + 0.5) * (w / nx);
            const py = bounds.minY + (iy + 0.5) * (h / ny);
            const pz = bounds.minZ + (iz + 0.5) * (d / nz);
            if (boxInverse) {
              // Most buildings are stand-in boxes, where being inside is a matter of arithmetic.
              sampled++;
              if (mesh.geometry.boundingBox!.containsPoint(this._rayOrigin.set(px, py, pz).applyMatrix4(boxInverse))) occupied++;
              else cells[(iy * nz + iz) * nx + ix] = 0;
              continue;
            }
            this._rayOrigin.set(px, py, pz);
            this._rayDir.set(1, 0.00073, 0.00031).normalize();
            this._raycaster.set(this._rayOrigin, this._rayDir);
            this._intersectResults.length = 0;
            this._raycaster.intersectObject(mesh, false, this._intersectResults);
            let crossings = 0;
            for (let hi = 0; hi < this._intersectResults.length; hi++) {
              const crossing = this._intersectResults[hi];
              if (instanceId !== undefined && crossing.instanceId !== instanceId) continue;
              crossings++;
            }
            sampled++;
            if ((crossings & 1) === 1) occupied++;
            else cells[(iy * nz + iz) * nx + ix] = 0;
          }
        }
      }
    } finally {
      for (let i = 0; i < sourceMaterials.length; i++) {
        sourceMaterials[i].side = originalSides[i];
      }
    }
    const occupancyRatio = sampled > 0 ? occupied / sampled : 1;
    if (occupancyRatio < 0.035 || occupancyRatio > 0.985) cells.fill(1);
    else if (occupied > 0) {
      // Keep the sampled silhouette and allow later collapse to follow its real outline.
    }

    const colorHex = this.extractBuildingColor(mesh, instanceId);
    const col = new THREE.Color(colorHex);
    const dmgCol = col.clone().multiplyScalar(0.52);

    // Hide the original intact mesh or single instanced building slot!
    const source: HiddenSourceRef =
      mesh instanceof THREE.InstancedMesh && instanceId !== undefined
        ? {
            kind: 'instance',
            mesh,
            instancedMesh: mesh,
            instanceId,
            originalMatrix: new THREE.Matrix4(),
            wasVisible: true,
          }
        : {
            kind: 'mesh',
            mesh,
            wasVisible: mesh.visible,
          };

    if (source.kind === 'instance' && source.instancedMesh && source.instanceId !== undefined && source.originalMatrix) {
      source.instancedMesh.getMatrixAt(source.instanceId, source.originalMatrix);
      source.instancedMesh.setMatrixAt(source.instanceId, this._zeroMatrix);
      source.instancedMesh.instanceMatrix.needsUpdate = true;
    } else {
      mesh.visible = false;
    }

    const vb: VoxelBuilding = {
      id: this.nextBuildingId++,
      label: this.deriveBuildingLabel(mesh, h),
      minX: bounds.minX,
      minY: bounds.minY,
      minZ: bounds.minZ,
      maxX: bounds.maxX,
      maxY: bounds.maxY,
      maxZ: bounds.maxZ,
      nx,
      ny,
      nz,
      cellW: w / nx,
      cellH: h / ny,
      cellD: d / nz,
      cells,
      color: col,
      damagedColor: dmgCol,
      colorHex,
      source,
      lastTouched: ++this.touchCounter,
      totalCells: total,
      aliveCells: cells.reduce((count, state) => count + (state !== 0 ? 1 : 0), 0),
    };

    this.buildings.push(vb);
    this.visualsDirty = true;
    return vb;
  }

  private cellIndex(vb: VoxelBuilding, ix: number, iy: number, iz: number): number {
    return (iy * vb.nz + iz) * vb.nx + ix;
  }

  private cellWorldCenter(vb: VoxelBuilding, ix: number, iy: number, iz: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(
      vb.minX + (ix + 0.5) * vb.cellW,
      vb.minY + (iy + 0.5) * vb.cellH,
      vb.minZ + (iz + 0.5) * vb.cellD
    );
    return out;
  }

  /**
   * Raycast active voxelized buildings first, then intact world/landmark meshes in sceneRoots.
   */
  private raycastBuildings(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    peek = false
  ): {
    /** Null when only looking at a building nothing has hit yet. */
    vb: VoxelBuilding | null;
    hitX: number;
    hitY: number;
    hitZ: number;
    cellIx: number;
    cellIy: number;
    cellIz: number;
  } | null {
    // 1. Check already-voxelized buildings via fine ray march through their surviving cells
    let bestT = maxDist;
    let bestVb: VoxelBuilding | null = null;
    let bestIx = 0;
    let bestIy = 0;
    let bestIz = 0;
    let bestHx = 0;
    let bestHy = 0;
    let bestHz = 0;

    this._raycaster.set(origin, dir);
    this._raycaster.near = 0.25;
    this._raycaster.far = maxDist;

    for (let bi = 0; bi < this.buildings.length; bi++) {
      const vb = this.buildings[bi];
      if (vb.aliveCells <= 0) continue;
      this._box3.min.set(vb.minX, vb.minY, vb.minZ);
      this._box3.max.set(vb.maxX, vb.maxY, vb.maxZ);
      if (!this._raycaster.ray.intersectsBox(this._box3)) continue;

      // Test surviving cells along ray
      for (let iy = 0; iy < vb.ny; iy++) {
        for (let iz = 0; iz < vb.nz; iz++) {
          for (let ix = 0; ix < vb.nx; ix++) {
            if (vb.cells[this.cellIndex(vb, ix, iy, iz)] === 0) continue;
            const cMinX = vb.minX + ix * vb.cellW;
            const cMinY = vb.minY + iy * vb.cellH;
            const cMinZ = vb.minZ + iz * vb.cellD;
            this._box3.min.set(cMinX, cMinY, cMinZ);
            this._box3.max.set(cMinX + vb.cellW, cMinY + vb.cellH, cMinZ + vb.cellD);
            const pt = this._raycaster.ray.intersectBox(this._box3, this._center);
            if (pt) {
              const d = origin.distanceTo(pt);
              if (d < bestT) {
                bestT = d;
                bestVb = vb;
                bestIx = ix;
                bestIy = iy;
                bestIz = iz;
                bestHx = pt.x;
                bestHy = pt.y;
                bestHz = pt.z;
              }
            }
          }
        }
      }
    }

    // 2. Raycast intact meshes in heroRoot & infiniteWorld.group to see if an intact building is closer
    this._intersectResults.length = 0;
    this._raycaster.far = bestT;
    this.castAtBuildings();

    if (this._intersectResults.length > 0) {
      this._intersectResults.sort((a, b) => a.distance - b.distance);
      for (let i = 0; i < this._intersectResults.length; i++) {
        const hit = this._intersectResults[i];
        if (hit.distance >= bestT) break;
        if (!(hit.object instanceof THREE.Mesh)) continue;
        if (this.isNonBuildingObject(hit.object)) continue;
        const pt = hit.point;
        if (peek) {
          if (!this.computeHitWorldBounds(hit.object, hit.instanceId).valid) continue;
          return { vb: null, hitX: pt.x, hitY: pt.y, hitZ: pt.z, cellIx: 0, cellIy: 0, cellIz: 0 };
        }
        const vb = this.voxelizeHitMesh(hit.object, hit.instanceId);
        if (!vb) continue;

        const ix = THREE.MathUtils.clamp(Math.floor((pt.x - vb.minX) / vb.cellW), 0, vb.nx - 1);
        const iy = THREE.MathUtils.clamp(Math.floor((pt.y - vb.minY) / vb.cellH), 0, vb.ny - 1);
        const iz = THREE.MathUtils.clamp(Math.floor((pt.z - vb.minZ) / vb.cellD), 0, vb.nz - 1);
        return {
          vb,
          hitX: pt.x,
          hitY: pt.y,
          hitZ: pt.z,
          cellIx: ix,
          cellIy: iy,
          cellIz: iz,
        };
      }
    }

    if (bestVb) {
      return {
        vb: bestVb,
        hitX: bestHx,
        hitY: bestHy,
        hitZ: bestHz,
        cellIx: bestIx,
        cellIy: bestIy,
        cellIz: bestIz,
      };
    }

    return null;
  }

  /**
   * Marks adjacent surviving cells as exposed damaged concrete+rebar and runs zero-GC
   * bottom-up structural connectivity BFS so unsupported upper sections detach & collapse!
   */
  private applyExposureAndCollapse(
    vb: VoxelBuilding,
    chunksOut: GrabbableEntitySpec[],
    maxNewChunks: number
  ): number {
    const { nx, ny, nz, cells } = vb;
    const total = nx * ny * nz;

    // 1. Mark any surviving cell touching an empty carved cell as damaged (2 = exposed interior + rebar)
    for (let iy = 0; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const idx = (iy * nz + iz) * nx + ix;
          if (cells[idx] !== 1) continue;
          const hasDestroyedNeighbor =
            (ix > 0 && cells[idx - 1] === 0) ||
            (ix + 1 < nx && cells[idx + 1] === 0) ||
            (iz > 0 && cells[idx - nx] === 0) ||
            (iz + 1 < nz && cells[idx + nx] === 0) ||
            (iy > 0 && cells[idx - nx * nz] === 0) ||
            (iy + 1 < ny && cells[idx + nx * nz] === 0);
          if (hasDestroyedNeighbor) {
            cells[idx] = 2;
          }
        }
      }
    }

    // 2. Zero-GC structural support BFS starting from grounded bottom tier (iy === 0)
    if (total > this._bfsVisited.length) return 0;
    this._bfsVisited.fill(0, 0, total);
    let qHead = 0;
    let qTail = 0;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const idx = iz * nx + ix;
        if (cells[idx] !== 0) {
          this._bfsVisited[idx] = 1;
          this._bfsQueue[qTail++] = idx;
        }
      }
    }

    const layerStride = nx * nz;
    while (qHead < qTail) {
      const cur = this._bfsQueue[qHead++];
      const iy = Math.floor(cur / layerStride);
      const rem = cur - iy * layerStride;
      const iz = Math.floor(rem / nx);
      const ix = rem - iz * nx;

      const tryPush = (nIdx: number) => {
        if (cells[nIdx] !== 0 && this._bfsVisited[nIdx] === 0) {
          this._bfsVisited[nIdx] = 1;
          this._bfsQueue[qTail++] = nIdx;
        }
      };

      if (ix > 0) tryPush(cur - 1);
      if (ix + 1 < nx) tryPush(cur + 1);
      if (iz > 0) tryPush(cur - nx);
      if (iz + 1 < nz) tryPush(cur + nx);
      if (iy > 0) tryPush(cur - layerStride);
      if (iy + 1 < ny) tryPush(cur + layerStride);
    }

    // 3. Unsupported cells fall as connected 2x2x2 structural clusters.
    // Grouping preserves large slabs and wall sections instead of spawning one body
    // per voxel (or silently deleting every unsupported cell after the first few).
    type FallingCluster = {
      key: number;
      count: number;
      minX: number; maxX: number;
      minY: number; maxY: number;
      minZ: number; maxZ: number;
    };
    const clusters = new Map<number, FallingCluster>();
    const clusterStrideX = Math.ceil(nx / 2);
    const clusterStrideZ = Math.ceil(nz / 2);
    let collapsed = 0;
    for (let iy = 0; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const idx = (iy * nz + iz) * nx + ix;
          if (cells[idx] === 0 || this._bfsVisited[idx] !== 0) continue;
          cells[idx] = 0;
          vb.aliveCells--;
          collapsed++;

          const cx = Math.floor(ix / 2);
          const cy = Math.floor(iy / 2);
          const cz = Math.floor(iz / 2);
          const key = (cy * clusterStrideZ + cz) * clusterStrideX + cx;
          let cluster = clusters.get(key);
          if (!cluster) {
            cluster = {
              key, count: 0,
              minX: ix, maxX: ix,
              minY: iy, maxY: iy,
              minZ: iz, maxZ: iz,
            };
            clusters.set(key, cluster);
          }
          cluster.count++;
          cluster.minX = Math.min(cluster.minX, ix);
          cluster.maxX = Math.max(cluster.maxX, ix);
          cluster.minY = Math.min(cluster.minY, iy);
          cluster.maxY = Math.max(cluster.maxY, iy);
          cluster.minZ = Math.min(cluster.minZ, iz);
          cluster.maxZ = Math.max(cluster.maxZ, iz);
        }
      }
    }

    // Prioritise the largest coherent pieces. Smaller fragments are represented
    // by the dust/rubble pass and can be fractured further when a slab hits ground.
    if (chunksOut.length < maxNewChunks && clusters.size > 0) {
      const falling = Array.from(clusters.values()).sort((a, b) => b.count - a.count || a.key - b.key);
      for (let i = 0; i < falling.length && chunksOut.length < maxNewChunks; i++) {
        const c = falling[i];
        const minX = vb.minX + c.minX * vb.cellW;
        const maxX = vb.minX + (c.maxX + 1) * vb.cellW;
        const minY = vb.minY + c.minY * vb.cellH;
        const maxY = vb.minY + (c.maxY + 1) * vb.cellH;
        const minZ = vb.minZ + c.minZ * vb.cellD;
        const maxZ = vb.minZ + (c.maxZ + 1) * vb.cellD;
        const variation = Math.sin((vb.id * 73.1 + c.key * 19.7) * 0.071);
        const sx = Math.max(1.4, maxX - minX);
        const sy = Math.max(1.4, maxY - minY);
        const sz = Math.max(1.4, maxZ - minZ);
        chunksOut.push({
          kind: 'building-chunk',
          label: `${vb.label} Structural Section`,
          x: (minX + maxX) * 0.5,
          y: (minY + maxY) * 0.5,
          z: (minZ + maxZ) * 0.5,
          yaw: variation * 0.16,
          scaleX: Math.min(18, sx * (0.92 + Math.abs(variation) * 0.035)),
          scaleY: Math.min(18, sy * 0.94),
          scaleZ: Math.min(18, sz * (0.92 + Math.abs(variation) * 0.035)),
          colorHex: vb.colorHex,
          accentHex: '#475569',
          mass: Math.max(2.5, Math.min(180, vb.cellW * vb.cellH * vb.cellD * c.count * 0.018)),
          organic: false,
          subKind: 'collapsed-structural-cluster',
        });
      }
    }

    return collapsed;
  }

  /**
   * Carve a real 3D chunk directly off ANY building/landmark along the player's VR/desktop aim ray
   * and return it as a GrabbableEntitySpec straight into their hand!
   */
  /** Distance to the first wall along a ray, without breaking anything. */
  public wallAlongRay(origin: THREE.Vector3, dir: THREE.Vector3, maxRange: number): number | null {
    const hit = this.raycastBuildings(origin, dir, maxRange, true);
    return hit && Math.hypot(hit.hitX - origin.x, hit.hitY - origin.y, hit.hitZ - origin.z);
  }

  public grabChunkAlongRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxRange: number
  ): { chunk: GrabbableEntitySpec; collapsedChunks: GrabbableEntitySpec[] } | null {
    const hit = this.raycastBuildings(origin, dir, maxRange);
    if (!hit?.vb) return null;

    const { vb, cellIx, cellIy, cellIz } = hit;
    const idx = this.cellIndex(vb, cellIx, cellIy, cellIz);
    if (vb.cells[idx] === 0) return null;

    vb.cells[idx] = 0;
    vb.aliveCells--;
    vb.lastTouched = ++this.touchCounter;

    const c = this.cellWorldCenter(vb, cellIx, cellIy, cellIz, this._center);
    const chunk: GrabbableEntitySpec = {
      kind: 'building-chunk',
      label: `${vb.label} Chunk`,
      x: c.x,
      y: c.y,
      z: c.z,
      yaw: 0,
      scaleX: Math.min(9.5, Math.max(1.8, vb.cellW * 0.94)),
      scaleY: Math.min(9.5, Math.max(1.8, vb.cellH * 0.94)),
      scaleZ: Math.min(9.5, Math.max(1.8, vb.cellD * 0.94)),
      colorHex: vb.colorHex,
      accentHex: '#475569',
      mass: Math.max(2.2, Math.min(10, vb.cellW * vb.cellH * vb.cellD * 0.028)),
      organic: false,
      subKind: 'ripped-chunk',
    };

    const collapsedChunks: GrabbableEntitySpec[] = [];
    this.applyExposureAndCollapse(vb, collapsedChunks, 6);
    this.visualsDirty = true;
    this.syncInstancedMeshes();

    return { chunk, collapsedChunks };
  }

  /**
   * Procedurally carve a jagged 3D blast cavity out of ANY building or landmark at impact point `(x, y, z)`.
   * Works when throwing cars, boulders, animals, or building chunks into skyscrapers, or detonating
   * Meteors, Lightning, Shockwaves, and Gravity Wells!
   */
  public carveAtImpact(
    x: number,
    y: number,
    z: number,
    blastRadius: number,
    velX = 0,
    velY = 0,
    velZ = 0,
    maxEjectChunks = 6
  ): BuildingCarveResult {
    const result: BuildingCarveResult = {
      hit: false,
      carvedCount: 0,
      collapsedCount: 0,
      hitX: x,
      hitY: y,
      hitZ: z,
      buildingLabel: 'Building',
      chunks: [],
    };

    const probeDist = Math.max(8, blastRadius * 1.45);
    const touchedBuildings: VoxelBuilding[] = [];

    // 1. Check already-voxelized buildings overlapping impact sphere
    for (let i = 0; i < this.buildings.length; i++) {
      const vb = this.buildings[i];
      if (vb.aliveCells <= 0) continue;
      if (
        x + blastRadius >= vb.minX &&
        x - blastRadius <= vb.maxX &&
        y + blastRadius >= vb.minY &&
        y - blastRadius <= vb.maxY &&
        z + blastRadius >= vb.minZ &&
        z - blastRadius <= vb.maxZ
      ) {
        touchedBuildings.push(vb);
      }
    }

    // 2. Discover & voxelize any intact building/landmark along velocity direction or cardinal probes!
    const vLen = Math.hypot(velX, velY, velZ);
    const probeDirs: Array<[number, number, number]> = [];
    if (vLen > 0.5) {
      probeDirs.push([velX / vLen, velY / vLen, velZ / vLen]);
    }
    probeDirs.push([1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]);

    const probeStart = performance.now();
    for (let p = 0; p < probeDirs.length && touchedBuildings.length < 3; p++) {
      if (this.probeMs + performance.now() - probeStart > PROBE_BUDGET_MS) break;
      const [dx, dy, dz] = probeDirs[p];
      this._rayOrigin.set(x - dx * Math.min(4.5, blastRadius * 0.45), y - dy * Math.min(3.5, blastRadius * 0.35), z - dz * Math.min(4.5, blastRadius * 0.45));
      this._rayDir.set(dx, dy, dz).normalize();
      this._raycaster.set(this._rayOrigin, this._rayDir);
      this._raycaster.near = 0.1;
      this._raycaster.far = probeDist;

      this._intersectResults.length = 0;
      this.castAtBuildings();
      if (this._intersectResults.length === 0) continue;
      this._intersectResults.sort((a, b) => a.distance - b.distance);

      for (let i = 0; i < this._intersectResults.length; i++) {
        const hit = this._intersectResults[i];
        if (!(hit.object instanceof THREE.Mesh)) continue;
        if (this.isNonBuildingObject(hit.object)) continue;
        const vb = this.voxelizeHitMesh(hit.object, hit.instanceId);
        if (vb && !touchedBuildings.includes(vb)) {
          touchedBuildings.push(vb);
          if (touchedBuildings.length === 1) {
            result.hitX = hit.point.x;
            result.hitY = hit.point.y;
            result.hitZ = hit.point.z;
          }
          break;
        }
      }
    }

    this.probeMs += performance.now() - probeStart;

    if (touchedBuildings.length === 0) return result;

    // 3. Carve jagged 3D cells inside blastRadius on every impacted building!
    for (let bi = 0; bi < touchedBuildings.length; bi++) {
      const vb = touchedBuildings[bi];
      vb.lastTouched = ++this.touchCounter;
      result.buildingLabel = vb.label;

      let carvedThis = 0;
      let closestIdx = -1;
      let closestDistSq = Infinity;
      let closestIx = 0;
      let closestIy = 0;
      let closestIz = 0;

      for (let iy = 0; iy < vb.ny; iy++) {
        for (let iz = 0; iz < vb.nz; iz++) {
          for (let ix = 0; ix < vb.nx; ix++) {
            const idx = this.cellIndex(vb, ix, iy, iz);
            if (vb.cells[idx] === 0) continue;
            const c = this.cellWorldCenter(vb, ix, iy, iz, this._center);
            const dx = c.x - result.hitX;
            const dy = c.y - result.hitY;
            const dz = c.z - result.hitZ;
            const dSq = dx * dx + dy * dy + dz * dz;
            if (dSq < closestDistSq) {
              closestDistSq = dSq;
              closestIdx = idx;
              closestIx = ix;
              closestIy = iy;
              closestIz = iz;
            }
            const cellRad = Math.max(vb.cellW, vb.cellH, vb.cellD) * 0.48;
            const jagged = 0.84 + (((ix * 7 + iy * 13 + iz * 19) & 7) / 7) * 0.34;
            const effR = blastRadius * jagged + cellRad;
            if (dSq <= effR * effR) {
              vb.cells[idx] = 0;
              vb.aliveCells--;
              carvedThis++;
              result.carvedCount++;
              if (result.chunks.length < maxEjectChunks) {
                result.chunks.push({
                  kind: 'building-chunk',
                  label: `${vb.label} Chunk`,
                  x: c.x,
                  y: c.y,
                  z: c.z,
                  yaw: 0,
                  scaleX: Math.min(8.5, Math.max(1.6, vb.cellW * 0.85)),
                  scaleY: Math.min(8.5, Math.max(1.6, vb.cellH * 0.85)),
                  scaleZ: Math.min(8.5, Math.max(1.6, vb.cellD * 0.85)),
                  colorHex: vb.colorHex,
                  accentHex: '#475569',
                  mass: Math.max(2.2, Math.min(10, vb.cellW * vb.cellH * vb.cellD * 0.025)),
                  organic: false,
                  subKind: 'blasted-chunk',
                });
              }
            }
          }
        }
      }

      // Guarantee at least the directly struck cell is carved out on a direct hit!
      if (carvedThis === 0 && closestIdx >= 0 && closestDistSq < (blastRadius + Math.max(vb.cellW, vb.cellH, vb.cellD)) ** 2) {
        vb.cells[closestIdx] = 0;
        vb.aliveCells--;
        carvedThis++;
        result.carvedCount++;
        const c = this.cellWorldCenter(vb, closestIx, closestIy, closestIz, this._center);
        if (result.chunks.length < maxEjectChunks) {
          result.chunks.push({
            kind: 'building-chunk',
            label: `${vb.label} Chunk`,
            x: c.x,
            y: c.y,
            z: c.z,
            yaw: 0,
            scaleX: Math.min(8.5, Math.max(1.6, vb.cellW * 0.88)),
            scaleY: Math.min(8.5, Math.max(1.6, vb.cellH * 0.88)),
            scaleZ: Math.min(8.5, Math.max(1.6, vb.cellD * 0.88)),
            colorHex: vb.colorHex,
            accentHex: '#475569',
            mass: 3.5,
            organic: false,
            subKind: 'blasted-chunk',
          });
        }
      }

      if (carvedThis > 0) {
        result.hit = true;
        result.collapsedCount += this.applyExposureAndCollapse(vb, result.chunks, maxEjectChunks + 4);
      }
    }

    if (result.hit) {
      this.visualsDirty = true;
    }

    return result;
  }

  /**
   * Checks whether a dynamic point `(x, y, z)` overlaps a surviving cell of an already-voxelized
   * building (so debris & cars pass right THROUGH carved holes and bounce off intact walls!).
   */
  public hitTestVoxelizedCell(x: number, y: number, z: number, radius: number): boolean | null {
    let broken: false | null = null;
    for (let i = 0; i < this.buildings.length; i++) {
      const vb = this.buildings[i];
      if (
        x + radius < vb.minX ||
        x - radius > vb.maxX ||
        y + radius < vb.minY ||
        y - radius > vb.maxY ||
        z + radius < vb.minZ ||
        z - radius > vb.maxZ
      ) {
        continue;
      }
      broken = false;
      const minIx = THREE.MathUtils.clamp(Math.floor((x - radius - vb.minX) / vb.cellW), 0, vb.nx - 1);
      const maxIx = THREE.MathUtils.clamp(Math.floor((x + radius - vb.minX) / vb.cellW), 0, vb.nx - 1);
      const minIy = THREE.MathUtils.clamp(Math.floor((y - radius - vb.minY) / vb.cellH), 0, vb.ny - 1);
      const maxIy = THREE.MathUtils.clamp(Math.floor((y + radius - vb.minY) / vb.cellH), 0, vb.ny - 1);
      const minIz = THREE.MathUtils.clamp(Math.floor((z - radius - vb.minZ) / vb.cellD), 0, vb.nz - 1);
      const maxIz = THREE.MathUtils.clamp(Math.floor((z + radius - vb.minZ) / vb.cellD), 0, vb.nz - 1);
      for (let iy = minIy; iy <= maxIy; iy++) {
        for (let iz = minIz; iz <= maxIz; iz++) {
          for (let ix = minIx; ix <= maxIx; ix++) {
            if (vb.cells[this.cellIndex(vb, ix, iy, iz)] !== 0) {
              return true;
            }
          }
        }
      }
    }
    return broken;
  }

  public syncIfDirty(): void {
    this.probeMs = 0;
    if (this.visualsDirty) this.syncInstancedMeshes();
  }

  public syncInstancedMeshes(): void {
    if (!this.visualsDirty) return;
    this.visualsDirty = false;

    let intactIdx = 0;
    let damagedIdx = 0;
    const damagedVariantCounts = new Array<number>(DAMAGED_VARIANT_COUNT).fill(0);
    let rebarIdx = 0;

    for (let bi = 0; bi < this.buildings.length; bi++) {
      const vb = this.buildings[bi];
      if (vb.aliveCells <= 0) continue;

      for (let iy = 0; iy < vb.ny; iy++) {
        for (let iz = 0; iz < vb.nz; iz++) {
          for (let ix = 0; ix < vb.nx; ix++) {
            const state = vb.cells[this.cellIndex(vb, ix, iy, iz)];
            if (state === 0) continue;

            const cx = vb.minX + (ix + 0.5) * vb.cellW;
            const cy = vb.minY + (iy + 0.5) * vb.cellH;
            const cz = vb.minZ + (iz + 0.5) * vb.cellD;

            this._dummy.position.set(cx, cy, cz);
            const variation = Math.sin((vb.id * 127.1 + ix * 311.7 + iy * 74.7 + iz * 191.9) * 0.017);
            const yaw = variation * 0.075;
            this._dummy.rotation.set(variation * 0.025, yaw, Math.cos(variation * 3.1) * 0.025);

            if (state === 1 && intactIdx < MAX_INTACT_CELLS) {
              const edge = 0.985 + Math.abs(variation) * 0.012;
              this._dummy.scale.set(vb.cellW * edge, vb.cellH * edge, vb.cellD * edge);
              this._dummy.updateMatrix();
              this.intactInst.setMatrixAt(intactIdx, this._dummy.matrix);
              this._color.copy(vb.color).multiplyScalar(0.91 + (variation + 1) * 0.055);
              this.intactInst.setColorAt(intactIdx, this._color);
              intactIdx++;
            } else if (state === 2 && damagedIdx < MAX_DAMAGED_CELLS) {
              // Slight organic recession on fractured interior cells for rugged exposed-concrete depth
              const fracture = 0.7 + Math.abs(variation) * 0.2;
              const chipX = Math.sin(variation * 4.1) * vb.cellW * 0.055;
              const chipY = Math.cos(variation * 3.3) * vb.cellH * 0.045;
              const chipZ = Math.sin(variation * 5.7) * vb.cellD * 0.055;
              this._dummy.position.set(cx + chipX, cy + chipY, cz + chipZ);
              this._dummy.rotation.set(
                variation * 0.11,
                yaw + Math.sin(variation * 2.7) * 0.12,
                Math.cos(variation * 3.1) * 0.1
              );
              this._dummy.scale.set(
                vb.cellW * fracture,
                vb.cellH * (0.64 + Math.abs(Math.cos(variation * 4)) * 0.28),
                vb.cellD * (0.72 + Math.abs(variation) * 0.19)
              );
              this._dummy.updateMatrix();
              const variant = ((ix * 17 + iy * 31 + iz * 47 + vb.id * 13) >>> 0) % DAMAGED_VARIANT_COUNT;
              const variantIndex = damagedVariantCounts[variant];
              if (variantIndex < MAX_DAMAGED_CELLS_PER_VARIANT) {
                const inst = this.damagedInst[variant];
                inst.setMatrixAt(variantIndex, this._dummy.matrix);
                this._color.copy(vb.damagedColor).multiplyScalar(0.76 + (variation + 1) * 0.12);
                inst.setColorAt(variantIndex, this._color);
                damagedVariantCounts[variant]++;
                damagedIdx++;
              }

              if (rebarIdx < MAX_REBAR_INSTANCES) {
                this._dummy.scale.set(
                  Math.min(5.5, vb.cellW * 0.85),
                  Math.min(5.5, vb.cellH * 0.85),
                  Math.min(5.5, vb.cellD * 0.85)
                );
                this._dummy.rotation.set(0, ((ix * 3 + iy * 5 + iz * 7) % 4) * (Math.PI * 0.5), 0);
                this._dummy.updateMatrix();
                this.rebarInst.setMatrixAt(rebarIdx, this._dummy.matrix);
                rebarIdx++;
              }
            }
          }
        }
      }
    }

    this.intactInst.count = intactIdx;
    this.intactInst.instanceMatrix.needsUpdate = true;
    if (this.intactInst.instanceColor) this.intactInst.instanceColor.needsUpdate = true;
    if (intactIdx > 0) this.intactInst.computeBoundingSphere();

    for (let variant = 0; variant < this.damagedInst.length; variant++) {
      const inst = this.damagedInst[variant];
      inst.count = damagedVariantCounts[variant];
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      if (inst.count > 0) inst.computeBoundingSphere();
    }

    this.rebarInst.count = rebarIdx;
    this.rebarInst.instanceMatrix.needsUpdate = true;
    if (rebarIdx > 0) this.rebarInst.computeBoundingSphere();
  }

  public getDamagedBuildingCount(): number {
    return this.buildings.length;
  }

  public resetAll(): void {
    for (let i = 0; i < this.buildings.length; i++) {
      this.restoreBuildingSource(this.buildings[i]);
    }
    this.buildings.length = 0;
    this.intactInst.count = 0;
    for (const inst of this.damagedInst) inst.count = 0;
    this.rebarInst.count = 0;
    this.intactInst.instanceMatrix.needsUpdate = true;
    for (const inst of this.damagedInst) inst.instanceMatrix.needsUpdate = true;
    this.rebarInst.instanceMatrix.needsUpdate = true;
    this.visualsDirty = false;
  }

  public dispose(): void {
    this.resetAll();
    for (const d of this.disposables) d.dispose();
  }
}

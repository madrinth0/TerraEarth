import * as THREE from 'three';
import { createWorldRaycaster } from './instanceLod';
import type { GrabbableEntitySpec } from './godModeEffects';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { RuinSkin, rubbleHeapGeometry, storeyGeometry, type SkinPart } from './ruins';

const MAX_DESTRUCTIBLE_BUILDINGS = 44;
const MAX_CELLS = 2400;
/** Shapes that are not boxes are sampled with rays, which cost more. */
const MAX_SAMPLED_CELLS = 640;
const MAX_ROOMS = 2600;
/** Beyond this, rooms are drawn plain. */
const ROOM_DETAIL = 60;
/** Fewer loose cells than this fall as single pieces rather than as a section of building. */
const SECTION_CELLS = 14;
const GRAVITY = 9.81;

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
  /** 0 = destroyed, 1 = intact, 2 = laid open by a neighbour's loss */
  cells: Uint8Array;
  /** Which cells held any building to begin with, and how many on each storey. */
  born: Uint8Array;
  bornOnLayer: Uint16Array;
  /** Made a frame or two after the first hit; until then the original is still drawn. */
  skin: RuinSkin | null;
  stale: boolean;
  boxy: boolean;
  /** Where the walls really are: how far each row of cells reaches along x, then each along z. Known once the skin is. */
  outline: { x: Float32Array; z: Float32Array } | null;
  /** How much of the building lies in a heap on its site, 0 to 1. */
  heap: number;
  color: THREE.Color;
  colorHex: string;
  source: HiddenSourceRef;
  lastTouched: number;
  totalCells: number;
  aliveCells: number;
}

/** The part of a building that has lost its footing, on its way down. */
interface FallingSection {
  vb: VoxelBuilding;
  skin: RuinSkin;
  cells: Uint8Array;
  /** Lowest storey still in one piece, and how many cells are left. */
  bottom: number;
  left: number;
  /** Storeys below that still stand, and carry or break under the weight. */
  standing: number;
  wait: number;
  drop: number;
  speed: number;
  lean: number;
  leanSpeed: number;
  /** Direction it leans in. */
  axisX: number;
  axisZ: number;
  crushed: number;
}

/** Something a collapse did this step, for whoever makes the noise, dust and debris. */
export interface CollapseEvent {
  kind: 'crack' | 'storey' | 'rest';
  x: number; y: number; z: number;
  width: number; depth: number;
  speed: number;
  /** Cubic metres of building broken up. */
  volume: number;
  colorHex: string;
  label: string;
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
 * - Keeps the building's own walls and windows and tears real holes in them
 * - Carves real jagged 3D holes/notches where cars, chunks, meteors, lightning, or hands strike
 * - Shows broken floors, columns, partitions and bent bars inside the holes
 * - Runs zero-GC bottom-up structural connectivity BFS so undermined upper floors come down storey by storey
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

  /** What is seen through the holes, and what is left of buildings that came down. */
  private readonly rooms: THREE.InstancedMesh;
  private readonly plainRooms: THREE.InstancedMesh;
  private readonly heaps: THREE.InstancedMesh;
  private readonly sections: FallingSection[] = [];
  private readonly events: CollapseEvent[] = [];
  /** Buildings in reach of a blast that there was no time for yet. */
  private readonly waiting: Array<{ mesh: THREE.InstancedMesh; id: number; args: [number, number, number, number] }> = [];
  private readonly viewer = new THREE.Vector3();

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
  private readonly _bfsQueue = new Int32Array(MAX_CELLS);
  private readonly _bfsVisited = new Uint8Array(MAX_CELLS);
  private readonly _intersectResults: THREE.Intersection[] = [];

  private readonly candidates: THREE.Mesh[] = [];
  private candidateVerdicts = new WeakMap<THREE.Mesh, { count: number; solid: boolean }>();
  private candidatesAt = -Infinity;
  /** Time spent this frame finding buildings that have not been hit before. */
  private probeMs = 0;

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(textures: ProceduralTextureBundle) {
    this.group.name = 'ProceduralBuildingDestructionRoot';

    const concrete = { map: textures.concrete, normalMap: getProceduralNormalMap(textures.concrete), roughness: 0.93, metalness: 0, vertexColors: true };
    const make = (geometry: THREE.BufferGeometry, count: number): THREE.InstancedMesh => {
      // The shapes carry no texture coordinates; concrete is laid on from three sides, a metre to a metre.
      const p = geometry.attributes.position, n = geometry.attributes.normal, uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        const flat = Math.abs(n.getY(i)) > 0.7;
        uv[i * 2] = (Math.abs(n.getX(i)) > 0.7 ? p.getZ(i) : p.getX(i)) * 1.5;
        uv[i * 2 + 1] = (flat ? p.getZ(i) : p.getY(i)) * 1.5;
      }
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const material = new THREE.MeshStandardMaterial(concrete);
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.receiveShadow = true;
      mesh.userData.reach = 1800;
      this.disposables.push(geometry, material, mesh);
      this.group.add(mesh);
      return mesh;
    };
    this.rooms = make(storeyGeometry(), MAX_ROOMS);
    this.plainRooms = make(storeyGeometry(true), MAX_ROOMS);
    this.heaps = make(rubbleHeapGeometry(), MAX_DESTRUCTIBLE_BUILDINGS);
    this.heaps.castShadow = true;
  }

  public setDestructibleRoots(roots: THREE.Object3D[]): void {
    this.sceneRoots = roots;
    this.candidatesAt = -Infinity;
  }

  private findCandidates(): void {
    const now = performance.now();
    if (now - this.candidatesAt <= 400) return;
    this.candidatesAt = now;
    this.candidates.length = 0;
    for (const root of this.sceneRoots) if (root.visible) this.collectCandidates(root);
  }

  /** Raycasts only meshes that could pass computeHitWorldBounds; impacts must not test every leaf in the city. */
  private castAtBuildings(): void {
    this.findCandidates();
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
    // The one furthest away goes back up, where it is least likely to be seen doing so.
    let pick = -1, far = -1;
    this.buildings.forEach((vb, i) => {
      if (this.sections.some((section) => section.vb === vb)) return;
      const d = Math.hypot((vb.minX + vb.maxX) / 2 - this.viewer.x, (vb.minZ + vb.maxZ) / 2 - this.viewer.z);
      if (d > far) {
        far = d;
        pick = i;
      }
    });
    if (pick < 0) return;
    const [removed] = this.buildings.splice(pick, 1);
    removed.skin?.dispose();
    if (removed.skin) this.restoreBuildingSource(removed);
    this.visualsDirty = true;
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

    // A storey high and a room wide, so that a hole is made of rooms.
    const boxy = mesh.geometry.type === 'BoxGeometry';
    let nx = THREE.MathUtils.clamp(Math.round(w / 4.2), 2, 16);
    let nz = THREE.MathUtils.clamp(Math.round(d / 4.2), 2, 16);
    let ny = THREE.MathUtils.clamp(Math.round(h / Math.max(3.6, h / 56)), 2, 56);
    while (nx * ny * nz > (boxy ? MAX_CELLS : MAX_SAMPLED_CELLS)) {
      const tall = h / ny, wide = w / nx, deep = d / nz;
      if (ny > 2 && tall <= Math.min(wide, deep) * 1.35) ny--;
      else if (nx > 2 && (wide <= deep || nz <= 2)) nx--;
      else if (nz > 2) nz--;
      else ny--;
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
    if (boxy) {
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

    // Specks the sampling left hanging in the air belong to no storey.
    this.findSupport(nx, ny, nz, cells, boxy);
    for (let i = 0; i < total; i++) if (!this._bfsVisited[i]) cells[i] = 0;

    const colorHex = this.extractBuildingColor(mesh, instanceId);
    const col = new THREE.Color(colorHex);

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

    source.instancedMesh?.getMatrixAt(instanceId!, source.originalMatrix!);

    const bornOnLayer = new Uint16Array(ny);
    cells.forEach((state, i) => { if (state) bornOnLayer[Math.floor(i / (nx * nz))]++; });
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
      born: cells.slice(),
      bornOnLayer,
      skin: null,
      stale: true,
      boxy,
      outline: null,
      heap: 0,
      color: col,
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
   * Marks in `_bfsVisited` the cells that something still holds up. In framed buildings each storey
   * rests on the one below and reaches out at most three rooms past it; modelled shapes such as
   * arches only have to hang together.
   */
  private findSupport(nx: number, ny: number, nz: number, cells: Uint8Array, framed: boolean): void {
    const held = this._bfsVisited, queue = this._bfsQueue, layer = nx * nz;
    held.fill(0, 0, layer * ny);
    let head = 0, tail = 0;
    const push = (i: number, reach: number) => {
      if (cells[i] === 0 || held[i]) return;
      held[i] = reach;
      queue[tail++] = i;
    };
    for (let iy = 0; iy < (framed ? ny : 1); iy++) {
      for (let k = 0; k < layer; k++) if (iy === 0 || held[(iy - 1) * layer + k]) push(iy * layer + k, 1);
      while (head < tail) {
        const i = queue[head++], y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / nx), x = rem - z * nx;
        const next = framed ? held[i] + 1 : 1;
        if (next <= 4) {
          if (x > 0) push(i - 1, next);
          if (x + 1 < nx) push(i + 1, next);
          if (z > 0) push(i - nx, next);
          if (z + 1 < nz) push(i + nx, next);
        }
        if (framed) continue;
        if (y > 0) push(i - layer, 1);
        if (y + 1 < ny) push(i + layer, 1);
      }
    }
  }

  /** Lets go of every storey above one that carries over three times its share, or whose load overhangs it. */
  private findOverload(vb: VoxelBuilding): void {
    const { nx, ny, nz, cells, bornOnLayer } = vb, held = this._bfsVisited, layer = nx * nz;
    let above = 0, bornAbove = 0, sumX = 0, sumZ = 0;
    for (let iy = ny - 1; iy >= 0; iy--) {
      let alive = 0, minX = nx, maxX = -1, minZ = nz, maxZ = -1, atX = 0, atZ = 0;
      for (let k = 0; k < layer; k++) {
        const i = iy * layer + k;
        if (cells[i] === 0 || !held[i]) continue;
        const z = Math.floor(k / nx), x = k - z * nx;
        alive++;
        atX += x;
        atZ += z;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
      if (alive > 0 && above > 0) {
        const load = above / alive / Math.max(0.2, bornAbove / Math.max(1, bornOnLayer[iy]));
        const x = sumX / above, z = sumZ / above;
        if (load > 3 || x < minX - 0.5 || x > maxX + 0.5 || z < minZ - 0.5 || z > maxZ + 0.5) {
          held.fill(0, (iy + 1) * layer, ny * layer);
          return this.findOverload(vb);
        }
      }
      above += alive;
      bornAbove += bornOnLayer[iy];
      sumX += atX;
      sumZ += atZ;
    }
  }

  /** Lays open the rooms round a new hole, then brings down whatever nothing holds up any more. */
  private applyExposureAndCollapse(vb: VoxelBuilding, chunksOut: GrabbableEntitySpec[], maxNewChunks: number): number {
    const { nx, ny, nz, cells } = vb, total = nx * ny * nz, layer = nx * nz;
    vb.stale = true;
    this.expose(vb);

    this.findSupport(nx, ny, nz, cells, vb.boxy);
    if (vb.boxy) this.findOverload(vb);
    const loose: number[] = [];
    for (let i = 0; i < total; i++) if (cells[i] !== 0 && !this._bfsVisited[i]) loose.push(i);
    if (!loose.length) return 0;

    const own = new Uint8Array(total);
    let bottom = ny, x = 0, z = 0;
    for (const i of loose) {
      own[i] = 1;
      cells[i] = 0;
      bottom = Math.min(bottom, Math.floor(i / layer));
      const k = i % layer;
      x += k % nx;
      z += Math.floor(k / nx);
    }
    vb.aliveCells -= loose.length;
    this.expose(vb);

    if (loose.length < SECTION_CELLS || this.sections.length >= 6) {
      for (const i of loose) {
        if (chunksOut.length >= maxNewChunks) break;
        chunksOut.push(this.brokenPiece(vb, i, 'collapsed-chunk'));
      }
      return loose.length;
    }

    // It leans away from whatever is left under it.
    let underX = 0, underZ = 0, under = 0;
    for (let k = 0; k < layer; k++) if (bottom > 0 && cells[(bottom - 1) * layer + k]) {
      underX += k % nx;
      underZ += Math.floor(k / nx);
      under++;
    }
    const leanX = under ? (x / loose.length - underX / under) * vb.cellW : Math.sin(vb.id * 7.3) * 0.6;
    const leanZ = under ? (z / loose.length - underZ / under) * vb.cellD : Math.cos(vb.id * 7.3) * 0.6;
    const offset = Math.hypot(leanX, leanZ) || 1e-3, tall = (ny - bottom) * vb.cellH;
    this.ensureSkin(vb);
    const skin = vb.skin!.twin(vb);
    this.group.add(skin.group);
    const section: FallingSection = {
      vb, skin, cells: own, bottom, left: loose.length, standing: bottom,
      wait: 0.35 + Math.min(0.5, tall / 250), drop: 0, speed: 0,
      lean: 0, leanSpeed: (GRAVITY * offset) / ((tall * tall) / 3 + 30),
      axisX: leanZ / offset, axisZ: -leanX / offset, crushed: 0,
    };
    this.showSection(section);
    this.sections.push(section);
    this.note('crack', vb, vb.minY + bottom * vb.cellH, 0, 0);
    return loose.length;
  }

  private expose(vb: VoxelBuilding): void {
    const { nx, ny, nz, cells } = vb, layer = nx * nz;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== 1) continue;
      const y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / nx), x = rem - z * nx;
      if (
        (x > 0 && cells[i - 1] === 0) || (x + 1 < nx && cells[i + 1] === 0) ||
        (z > 0 && cells[i - nx] === 0) || (z + 1 < nz && cells[i + nx] === 0) ||
        (y > 0 && cells[i - layer] === 0) || (y + 1 < ny && cells[i + layer] === 0)
      ) cells[i] = 2;
    }
  }

  /** A wall panel, floor slab, beam or lump out of one cell; a few are large and most are not. */
  private brokenPiece(vb: VoxelBuilding, index: number, subKind: string): GrabbableEntitySpec {
    const { nx, nz } = vb, layer = nx * nz, y = Math.floor(index / layer), k = index % layer;
    const most = Math.min(4.6, Math.max(vb.cellW, vb.cellD)), size = Math.min(most, 0.9 * Math.pow(Math.random() + 1e-3, -1 / 2.2));
    const [sx, sy, sz] = ([[1.25, 1.2, 0.24], [1.35, 0.2, 1.1], [0.3, 0.3, 1.9], [0.8, 0.62, 0.72]] as const)[Math.floor(Math.random() * 4)];
    return {
      kind: 'building-chunk',
      label: `${vb.label} Chunk`,
      x: vb.minX + ((k % nx) + 0.5) * vb.cellW,
      y: vb.minY + (y + 0.5) * vb.cellH,
      z: vb.minZ + (Math.floor(k / nx) + 0.5) * vb.cellD,
      yaw: Math.random() * 6.28,
      scaleX: size * sx,
      scaleY: size * sy,
      scaleZ: size * sz,
      colorHex: '#' + this._color.set('#a39d92').lerp(vb.color, 0.4).getHexString(),
      accentHex: '#6b4a35',
      // Tonnes of solid concrete, on the same scale as the cars and people it lands among.
      mass: Math.max(0.25, size ** 3 * sx * sy * sz * 2.4),
      organic: false,
      subKind,
    };
  }

  private note(kind: CollapseEvent['kind'], vb: VoxelBuilding, y: number, speed: number, volume: number): void {
    this.events.push({
      kind, x: (vb.minX + vb.maxX) / 2, y, z: (vb.minZ + vb.maxZ) / 2,
      width: vb.maxX - vb.minX, depth: vb.maxZ - vb.minZ, speed, volume, colorHex: vb.colorHex, label: vb.label,
    });
  }

  /** Steps every collapse and catches up on buildings a blast reached but could not yet break. */
  public update(dt: number, viewer: THREE.Vector3): CollapseEvent[] {
    this.viewer.copy(viewer);
    // Country that has been left behind takes its ruins with it.
    const lost = this.buildings.findIndex(({ source }) => !this.sceneRoots.some((root) => this.isUnder(source.mesh, root)));
    if (lost >= 0 && !this.sections.some((section) => section.vb === this.buildings[lost])) {
      this.buildings.splice(lost, 1)[0].skin?.dispose();
      this.visualsDirty = true;
    }
    const next = this.waiting.shift();
    if (next?.mesh.parent) {
      const vb = this.voxelizeHitMesh(next.mesh, next.id);
      if (vb) {
        this.carveCells(vb, ...next.args, [], 0);
        this.applyExposureAndCollapse(vb, [], 0);
        this.visualsDirty = true;
      }
    }
    for (let i = this.sections.length - 1; i >= 0; i--) {
      if (this.stepSection(this.sections[i], dt)) continue;
      this.sections[i].skin.dispose();
      this.sections.splice(i, 1);
    }
    return this.events.splice(0);
  }

  private isUnder(object: THREE.Object3D | null, root: THREE.Object3D): boolean {
    while (object && object !== root) object = object.parent;
    return object === root;
  }

  /** False once there is nothing left of it. */
  private stepSection(section: FallingSection, dt: number): boolean {
    const { vb } = section, layer = vb.nx * vb.nz;
    section.wait -= dt;
    if (section.wait > 0) return true;
    section.speed += GRAVITY * dt;
    section.drop += section.speed * dt;
    section.lean = Math.min(0.42, section.lean + section.leanSpeed * dt * Math.min(1, section.lean * 3 + 0.25));
    section.leanSpeed += section.leanSpeed * dt * 0.5;
    let broken = 0;
    // The lowest storey breaks on whatever it meets, and so does what it lands on if it comes fast enough.
    while (section.left > 0 && section.bottom * vb.cellH - section.drop <= section.standing * vb.cellH) {
      let lost = 0;
      for (let k = section.bottom * layer; k < (section.bottom + 1) * layer; k++) if (section.cells[k]) {
        section.cells[k] = 0;
        lost++;
      }
      section.bottom++;
      section.left -= lost;
      if (lost && section.standing > 0 && section.speed > 5) {
        section.standing--;
        for (let k = section.standing * layer; k < (section.standing + 1) * layer; k++) if (vb.cells[k]) {
          vb.cells[k] = 0;
          vb.aliveCells--;
          lost++;
        }
        this.expose(vb);
        vb.stale = true;
      }
      if (!lost) continue;
      broken += lost;
      section.speed *= 0.95 * Math.sqrt((section.left + 1) / (section.left + 1 + lost));
    }
    if (broken) {
      section.crushed += broken;
      vb.heap = Math.min(1, vb.heap + broken / Math.max(1, vb.bornOnLayer.reduce((a, b) => a + b, 0)));
      this.visualsDirty = true;
      const volume = broken * vb.cellW * vb.cellH * vb.cellD, y = vb.minY + section.standing * vb.cellH;
      this.note('storey', vb, y, section.speed, volume);
      if (section.left <= 0) {
        this.note('rest', vb, y, section.speed, section.crushed * vb.cellW * vb.cellH * vb.cellD);
        return false;
      }
      this.showSection(section);
    }
    const { group } = section.skin;
    // Turns about the middle of the break, then drops.
    const px = (vb.minX + vb.maxX) / 2, py = vb.minY + section.bottom * vb.cellH, pz = (vb.minZ + vb.maxZ) / 2;
    group.quaternion.setFromAxisAngle(this._rayDir.set(section.axisX, 0, section.axisZ), section.lean);
    group.position.set(-px, -py, -pz).applyQuaternion(group.quaternion).add(this._center.set(px, py - section.drop, pz));
    return true;
  }

  private showSection({ skin, vb, cells }: FallingSection): void {
    skin.show(vb, (i) => cells[i] !== 0 || (!vb.born[i] && this.besideAny(vb, i, cells)));
  }

  /** Whether any of the 26 cells round this one is set. */
  private besideAny(vb: VoxelBuilding, index: number, cells: Uint8Array): boolean {
    const { nx, ny, nz } = vb, layer = nx * nz, y = Math.floor(index / layer), rem = index - y * layer, z = Math.floor(rem / nx), x = rem - z * nx;
    for (let j = Math.max(0, y - 1); j <= Math.min(ny - 1, y + 1); j++)
      for (let k = Math.max(0, z - 1); k <= Math.min(nz - 1, z + 1); k++)
        for (let i = Math.max(0, x - 1); i <= Math.min(nx - 1, x + 1); i++) if (cells[(j * nz + k) * nx + i]) return true;
    return false;
  }

  /** A stand-in box is wider than what is drawn in it. Slices the drawn walls storey by storey and drops the rooms outside them. */
  private fitOutline(vb: VoxelBuilding, { geometry, matrix }: SkinPart): void {
    const { nx, ny, nz, cellW, cellH, cellD, minX, minY, minZ } = vb, p = geometry.attributes.position, index = geometry.index;
    const x = new Float32Array(ny * nz * 2), z = new Float32Array(ny * nx * 2);
    for (const reach of [x, z]) for (let i = 0; i < reach.length; i += 2) { reach[i] = Infinity; reach[i + 1] = -Infinity; }
    const widen = (reach: Float32Array, at: number, value: number) => {
      reach[at] = Math.min(reach[at], value);
      reach[at + 1] = Math.max(reach[at + 1], value);
    };
    const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], cut: number[] = [];
    for (let t = 0, n = index ? index.count : p.count; t + 2 < n; t += 3) {
      for (let k = 0; k < 3; k++) corner[k].fromBufferAttribute(p, index ? index.getX(t + k) : t + k).applyMatrix4(matrix);
      const low = Math.min(corner[0].y, corner[1].y, corner[2].y), high = Math.max(corner[0].y, corner[1].y, corner[2].y);
      for (let iy = Math.max(0, Math.ceil((low - minY) / cellH - 0.5)), y; iy < ny && (y = minY + (iy + 0.5) * cellH) < high; iy++) {
        cut.length = 0;
        for (let k = 0; k < 3; k++) {
          const a = corner[k], b = corner[(k + 1) % 3];
          if (a.y > y === b.y > y) continue;
          const s = (y - a.y) / (b.y - a.y);
          cut.push(a.x + (b.x - a.x) * s, a.z + (b.z - a.z) * s);
        }
        if (cut.length < 4) continue;
        const [ax, az, bx, bz] = cut;
        for (let iz = 0; iz < nz; iz++) {
          const at = minZ + (iz + 0.5) * cellD;
          if (az > at !== bz > at) widen(x, (iy * nz + iz) * 2, ax + ((bx - ax) * (at - az)) / (bz - az));
        }
        for (let ix = 0; ix < nx; ix++) {
          const at = minX + (ix + 0.5) * cellW;
          if (ax > at !== bx > at) widen(z, (iy * nx + ix) * 2, az + ((bz - az) * (at - ax)) / (bx - ax));
        }
      }
    }
    vb.outline = { x, z };
    for (let i = 0; i < vb.cells.length; i++) {
      const iy = Math.floor(i / (nx * nz)), k = i - iy * nx * nz, ix = k % nx, iz = Math.floor(k / nx);
      const px = minX + (ix + 0.5) * cellW, pz = minZ + (iz + 0.5) * cellD, a = (iy * nz + iz) * 2, b = (iy * nx + ix) * 2;
      if (!vb.born[i] || (px > x[a] && px < x[a + 1] && pz > z[b] && pz < z[b + 1])) continue;
      vb.born[i] = 0;
      vb.bornOnLayer[iy]--;
      if (vb.cells[i]) vb.aliveCells--;
      vb.cells[i] = 0;
    }
  }

  /** Swaps the original for a copy that can have holes in it. */
  private ensureSkin(vb: VoxelBuilding): void {
    if (vb.skin) return;
    const { source } = vb, { mesh } = source, skinOf = mesh.userData.skinOf as ((i: number) => SkinPart[]) | undefined;
    let parts: SkinPart[];
    if (skinOf) parts = skinOf(source.instanceId!);
    else {
      mesh.updateWorldMatrix(true, false);
      const matrix = mesh.matrixWorld.clone();
      let tint: THREE.Color | undefined;
      if (source.instancedMesh) {
        matrix.multiply(source.originalMatrix!);
        if (source.instancedMesh.instanceColor) source.instancedMesh.getColorAt(source.instanceId!, (tint = new THREE.Color()));
      }
      parts = [{ geometry: mesh.geometry, material: Array.isArray(mesh.material) ? mesh.material[0] : mesh.material, matrix, tint }];
    }
    vb.skin = new RuinSkin(parts, vb);
    this.group.add(vb.skin.group);
    if (skinOf && parts.length) this.fitOutline(vb, parts[0]);
    if (source.instancedMesh) {
      source.instancedMesh.setMatrixAt(source.instanceId!, this._zeroMatrix);
      source.instancedMesh.instanceMatrix.needsUpdate = true;
    } else mesh.visible = false;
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
    const chunk = this.brokenPiece(vb, idx, 'ripped-chunk');

    const collapsedChunks: GrabbableEntitySpec[] = [];
    this.applyExposureAndCollapse(vb, collapsedChunks, 6);
    this.visualsDirty = true;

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

    const touched: VoxelBuilding[] = [];
    for (const vb of this.buildings) if (vb.aliveCells > 0 && this.gap(vb, x, y, z) <= blastRadius) touched.push(vb);
    this.reachIntact(x, y, z, blastRadius, touched);
    if (!touched.length) this.probeLandmarks(x, y, z, blastRadius, velX, velY, velZ, result, touched);
    if (!touched.length) return result;

    let cx = x, cy = y, cz = z;
    if (this.gap(touched[0], x, y, z) > blastRadius) [cx, cy, cz] = [result.hitX, result.hitY, result.hitZ];
    for (const vb of touched) {
      vb.lastTouched = ++this.touchCounter;
      const taken: number[] = [];
      this.carveCells(vb, cx, cy, cz, blastRadius, taken, 1);
      if (!taken.length) continue;
      if (!result.hit) {
        result.hit = true;
        result.buildingLabel = vb.label;
        result.hitX = THREE.MathUtils.clamp(cx, vb.minX, vb.maxX);
        result.hitY = THREE.MathUtils.clamp(cy, vb.minY, vb.maxY);
        result.hitZ = THREE.MathUtils.clamp(cz, vb.minZ, vb.maxZ);
      }
      result.carvedCount += taken.length;
      const pieces = Math.min(maxEjectChunks - result.chunks.length, Math.ceil(taken.length * 0.8));
      for (let i = 0; i < pieces; i++) result.chunks.push(this.brokenPiece(vb, taken[Math.floor((i / pieces) * taken.length)], 'blasted-chunk'));
      result.collapsedCount += this.applyExposureAndCollapse(vb, result.chunks, maxEjectChunks + 4);
      this.visualsDirty = true;
    }
    return result;
  }

  /** Distance from a point to the box round a building. */
  private gap(vb: VoxelBuilding, x: number, y: number, z: number): number {
    return Math.hypot(Math.max(vb.minX - x, 0, x - vb.maxX), Math.max(vb.minY - y, 0, y - vb.maxY), Math.max(vb.minZ - z, 0, z - vb.maxZ));
  }

  /** Finds unbroken buildings within a blast by arithmetic; the nearest three break now and the rest over the next frames. */
  private reachIntact(x: number, y: number, z: number, radius: number, touched: VoxelBuilding[]): void {
    this.findCandidates();
    const found: Array<{ mesh: THREE.InstancedMesh; id: number; d: number }> = [];
    for (const candidate of this.candidates) {
      if (!candidate.userData.skinOf) continue;
      const mesh = candidate as THREE.InstancedMesh, m = mesh.instanceMatrix.array;
      const at = this._center.set(x, y, z).applyMatrix4(this._mat4.copy(mesh.matrixWorld).invert());
      for (let id = 0, o = 0; id < mesh.count; id++, o += 16) {
        const height = m[o + 5];
        if (height < 1) continue;
        const dx = Math.max(0, Math.abs(at.x - m[o + 12]) - (Math.abs(m[o]) + Math.abs(m[o + 8])) / 2);
        const dz = Math.max(0, Math.abs(at.z - m[o + 14]) - (Math.abs(m[o + 2]) + Math.abs(m[o + 10])) / 2);
        const dy = Math.max(m[o + 13] - at.y, 0, at.y - m[o + 13] - height), d = Math.hypot(dx, dy, dz);
        if (d <= radius) found.push({ mesh, id, d });
      }
    }
    found.sort((a, b) => a.d - b.d);
    for (const { mesh, id } of found) {
      if (this.buildings.some((vb) => vb.source.mesh === mesh && vb.source.instanceId === id)) continue;
      if (touched.length >= 3) {
        if (this.waiting.length < 10) this.waiting.push({ mesh, id, args: [x, y, z, radius] });
        continue;
      }
      const vb = this.voxelizeHitMesh(mesh, id);
      if (vb) touched.push(vb);
    }
  }

  /** Modelled landmarks have no stand-in box, so they are looked for with a few rays. */
  private probeLandmarks(x: number, y: number, z: number, radius: number, velX: number, velY: number, velZ: number, result: BuildingCarveResult, touched: VoxelBuilding[]): void {
    const speed = Math.hypot(velX, velY, velZ), start = performance.now();
    const rays: Array<[number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]];
    if (speed > 0.5) rays.unshift([velX / speed, velY / speed, velZ / speed]);
    for (const [dx, dy, dz] of rays) {
      if (this.probeMs + performance.now() - start > PROBE_BUDGET_MS) break;
      const back = Math.min(4.5, radius * 0.45);
      this._raycaster.set(this._rayOrigin.set(x - dx * back, y - dy * back, z - dz * back), this._rayDir.set(dx, dy, dz));
      this._raycaster.near = 0.1;
      this._raycaster.far = Math.max(8, radius * 1.45);
      this._intersectResults.length = 0;
      for (const mesh of this.candidates) if (!mesh.userData.skinOf) this._raycaster.intersectObject(mesh, false, this._intersectResults);
      this._intersectResults.sort((a, b) => a.distance - b.distance);
      for (const hit of this._intersectResults) {
        if (!(hit.object instanceof THREE.Mesh) || this.isNonBuildingObject(hit.object)) continue;
        const vb = this.voxelizeHitMesh(hit.object, hit.instanceId);
        if (!vb) continue;
        touched.push(vb);
        [result.hitX, result.hitY, result.hitZ] = hit.point.toArray();
        break;
      }
      if (touched.length) break;
    }
    this.probeMs += performance.now() - start;
  }

  /** Takes out the cells within a ragged sphere; at least the nearest one if `least` is set. */
  private carveCells(vb: VoxelBuilding, x: number, y: number, z: number, radius: number, taken: number[], least: number): void {
    const hx = vb.cellW * 0.22, hy = vb.cellH * 0.22, hz = vb.cellD * 0.22;
    let nearest = -1, nearestAt = radius + Math.max(vb.cellW, vb.cellH, vb.cellD);
    const take = (i: number) => {
      vb.cells[i] = 0;
      vb.aliveCells--;
      taken.push(i);
    };
    for (let iy = 0, i = 0; iy < vb.ny; iy++) for (let iz = 0; iz < vb.nz; iz++) for (let ix = 0; ix < vb.nx; ix++, i++) {
      if (vb.cells[i] === 0) continue;
      const dx = Math.max(0, Math.abs(vb.minX + (ix + 0.5) * vb.cellW - x) - hx);
      const dy = Math.max(0, Math.abs(vb.minY + (iy + 0.5) * vb.cellH - y) - hy);
      const dz = Math.max(0, Math.abs(vb.minZ + (iz + 0.5) * vb.cellD - z) - hz);
      const d = Math.hypot(dx, dy, dz);
      if (d <= radius * (0.8 + (((ix * 7 + iy * 13 + iz * 19) & 7) / 7) * 0.3)) take(i);
      else if (d < nearestAt) {
        nearestAt = d;
        nearest = i;
      }
    }
    if (taken.length < least && nearest >= 0) take(nearest);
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
    // A probe that ran over is paid for by the frames after it.
    this.probeMs = Math.max(0, this.probeMs - PROBE_BUDGET_MS);
    if (this.visualsDirty || (this.buildings.length && this.viewer.distanceToSquared(this.sortedAt) > 900)) this.syncInstancedMeshes();
  }

  private readonly sortedAt = new THREE.Vector3();
  private roomsPutOff = false;

  private syncInstancedMeshes(): void {
    this.visualsDirty = false;
    let made = 0, near = 0, plain = 0;
    for (const vb of this.buildings) {
      if (!vb.skin) {
        // One a frame: each means meshing a building afresh.
        if (made++) {
          this.visualsDirty = true;
          continue;
        }
        this.ensureSkin(vb);
      }
      if (vb.stale) {
        vb.stale = false;
        const { cells, born } = vb;
        const gone = born.map((state, i) => (state && !cells[i] ? 1 : 0));
        vb.skin!.show(vb, (i) => (born[i] ? cells[i] !== 0 : this.besideAny(vb, i, cells) || !this.besideAny(vb, i, gone)));
        vb.skin!.group.visible = vb.aliveCells > 0;
      }
    }
    // Meshing a building and laying out every room is too much for one frame; the rooms can wait one.
    if (made && !this.roomsPutOff) {
      this.visualsDirty = this.roomsPutOff = true;
      return;
    }
    this.roomsPutOff = false;
    this.sortedAt.copy(this.viewer);
    this.heaps.count = 0;
    for (const vb of this.buildings) {
      if (!vb.skin) continue;
      const far = this.gap(vb, this.viewer.x, this.viewer.y, this.viewer.z) > ROOM_DETAIL;
      if (vb.heap > 0) {
        const wide = vb.maxX - vb.minX, deep = vb.maxZ - vb.minZ;
        this._dummy.position.set((vb.minX + vb.maxX) / 2, vb.minY, (vb.minZ + vb.maxZ) / 2);
        this._dummy.rotation.set(0, vb.id % 2 ? Math.PI : 0, 0);
        this._dummy.scale.set(wide * 1.3, Math.min(16, 1.5 + (vb.maxY - vb.minY) * 0.13) * Math.sqrt(vb.heap), deep * 1.3);
        this._dummy.updateMatrix();
        this.heaps.setMatrixAt(this.heaps.count, this._dummy.matrix);
        this.heaps.setColorAt(this.heaps.count++, this._color.set('#ffffff').lerp(vb.color, 0.35));
      }
      for (let i = 0; i < vb.cells.length && near + plain < MAX_ROOMS; i++) {
        if (vb.cells[i] !== 2) continue;
        const layer = vb.nx * vb.nz, iy = Math.floor(i / layer), k = i % layer;
        const ix = k % vb.nx, iz = Math.floor(k / vb.nx);
        let x0 = vb.minX + ix * vb.cellW, z0 = vb.minZ + iz * vb.cellD, x1 = x0 + vb.cellW, z1 = z0 + vb.cellD;
        if (vb.outline) {
          // Kept just inside the walls, which are rarely a whole number of rooms apart.
          const { x, z } = vb.outline, a = (iy * vb.nz + iz) * 2, b = (iy * vb.nx + ix) * 2;
          x0 = Math.max(x0, x[a] + 0.35);
          x1 = Math.min(x1, x[a + 1] - 0.35);
          z0 = Math.max(z0, z[b] + 0.35);
          z1 = Math.min(z1, z[b + 1] - 0.35);
          if (x1 - x0 < 0.6 || z1 - z0 < 0.6) continue;
        }
        this._dummy.position.set((x0 + x1) / 2, vb.minY + (iy + 0.5) * vb.cellH, (z0 + z1) / 2);
        this._dummy.scale.set(x1 - x0, vb.cellH, z1 - z0);
        this._dummy.rotation.set(0, (i * 7 + vb.id) % 3 === 0 ? Math.PI : 0, 0);
        this._dummy.updateMatrix();
        const into = far ? this.plainRooms : this.rooms, at = far ? plain++ : near++;
        into.setMatrixAt(at, this._dummy.matrix);
        into.setColorAt(at, this._color.set('#ffffff').lerp(vb.color, 0.2).multiplyScalar(0.72 + ((i * 13) % 7) * 0.045));
      }
    }
    this.rooms.count = near;
    this.plainRooms.count = plain;
    for (const mesh of [this.rooms, this.plainRooms, this.heaps]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.count) mesh.computeBoundingSphere();
    }
  }

  public getDamagedBuildingCount(): number {
    return this.buildings.length;
  }

  public resetAll(): void {
    for (const section of this.sections.splice(0)) section.skin.dispose();
    for (const vb of this.buildings.splice(0)) {
      vb.skin?.dispose();
      if (vb.skin) this.restoreBuildingSource(vb);
    }
    this.waiting.length = this.events.length = 0;
    this.rooms.count = this.plainRooms.count = this.heaps.count = 0;
    this.visualsDirty = false;
  }

  public dispose(): void {
    this.resetAll();
    for (const d of this.disposables) d.dispose();
  }
}

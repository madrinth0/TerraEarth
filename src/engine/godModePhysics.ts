import { personMaterial } from './bodySurface';
import { buildRagdollParts } from './people';
import * as THREE from 'three';
import { alienDoll, type AlienKind } from './alienModels';
import { aircraftMaterial, buildHelicopter, buildLightPlane, buildRotor } from './aircraft';
import { buildHarbourBoat } from './boats';
import type { GodModeConfig, GodModeStats } from '../types';
import type { EmergencyUnit } from './emergency';
import type { FlightAudioEngine } from './audio';
import { Calamities, isCalamity } from './calamities';
import type { BuildingCarveResult, CollapseEvent } from './buildingDestruction';
import {
  GodModeEffectsSystem,
  type GrabbableEntityKind,
  type GrabbableEntitySpec,
} from './godModeEffects';
import { buildBusBody, buildCarBody, buildCarCabin, buildLorryBody, buildWheel } from './carBody';
import { applyFoliageShader, createBroadCrown } from './foliage';
import type { UrbanShaderUniforms } from './urbanShader';
import { type ObstacleRect } from './livingCity';
import type { WaterSurface } from './waterSurface';
import { BROAD_LOBES, createTreeTrunk, perturbGeometryWatertight, safeMergeGeometries } from './organicGeometry';
import type { BuildingFootprintMeta } from './proceduralCrowdBehavior';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { buildCompleteAnimalGrabGeometry, nearAnimalGeometry, type LandSpecies } from './wildlife';
import { heldAnimalMaterial } from './animalRig';

const BODY_POOL_MAX = 160;
const RAGDOLL_POOL_MAX = 48;
const ANIMAL_MESH_POOL_MAX = 32;
const METEOR_POOL_MAX = 20;
const VEL_HISTORY_LEN = 8;
const HASH_TABLE_SIZE = 512;
const HASH_CELL_SIZE = 10.0;

const TORNADO_SECONDS = 9;
/** Broken masonry never takes more slots than this; the rest are for cars and people. */
const CHUNK_MAX = 90;
/** Large pieces fall at close to their true rate, or they look like toys. */
/** Pull of the world stood on, Earth being 1. */
let pull = 1;
const gravityOf = (b: DynamicBody): number => (b.kind === 'building-chunk' && Math.max(b.sx, b.sy, b.sz) > 3 ? 11 : 21.5) * pull;

interface Blast { x: number; y: number; z: number; radius: number; impulse: number; age: number; reached: number }

const ICE = new THREE.Color('#cfeeff');
const BOXES = new Set<string>(['car', 'responder', 'building-chunk', 'rubble-chunk', 'prop']);

/** Breaks up the straight edges of a block without opening it. */
function chipEdges(block: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  const p = block.attributes.position;
  const noise = (k: number, s: number) => { const n = Math.sin(k * 0.137 + s * 71.3 + seed) * 43758.5453; return n - Math.floor(n); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = Math.round(x * 50) * 7919 + Math.round(y * 50) * 104729 + Math.round(z * 50) * 1299;
    // Corners and edges lose the most.
    const edge = Number(Math.abs(x) > 0.49) + Number(Math.abs(y) > 0.49) + Number(Math.abs(z) > 0.49), chip = edge > 1 ? 0.24 : 0.05;
    p.setXYZ(i, x * (1 - noise(key, 1) * chip), y * (1 - noise(key, 2) * chip), z * (1 - noise(key, 3) * chip));
  }
  block.computeVertexNormals();
  return block;
}

const _push = { x: 0, z: 0, depth: 0 };
/** Shortest way out of a building's footprint for a circle, or null when it is clear of the walls. The result is reused. */
export function pushOut(block: BuildingFootprintMeta, x: number, z: number, radius: number): typeof _push | null {
  const dx = x - block.x, dz = z - block.z;
  const reach = (block.width + block.depth) * 0.5 + radius;
  if (dx > reach || dx < -reach || dz > reach || dz < -reach) return null;
  const c = Math.cos(block.rotation ?? 0), s = Math.sin(block.rotation ?? 0);
  const u = dx * c - dz * s, v = dx * s + dz * c;
  const pu = block.width * 0.5 + radius - Math.abs(u);
  const pv = block.depth * 0.5 + radius - Math.abs(v);
  if (pu <= 0 || pv <= 0) return null;
  const nu = pu < pv ? Math.sign(u) || 1 : 0, nv = pu < pv ? 0 : Math.sign(v) || 1;
  _push.x = nu * c + nv * s;
  _push.z = -nu * s + nv * c;
  _push.depth = Math.min(pu, pv);
  return _push;
}

export interface GodModeWorldBridge {
  /** Pull of the world stood on, Earth being 1. */
  gravity: () => number;
  /** On a world with no planes, boats or police. */
  away: () => boolean;
  getGroundHeightAt: (x: number, z: number) => number;
  isUrban: () => boolean;
  getWaterState: () => { hasWater: boolean; waterLevel: number };
  waves: WaterSurface;
  /** Moves falling buildings on, and says what they did. */
  stepCollapses: (dt: number) => CollapseEvent[];
  inHeadset: () => boolean;
  getBuildingBounds: () => {
    originX: number;
    originZ: number;
    obstacles: ObstacleRect[];
    buildings: BuildingFootprintMeta[];
  } | null;
  hijackNearestWorldEntity: (
    origin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxRange: number,
    cars?: 'take' | 'look'
  ) => GrabbableEntitySpec | null;
  carveAndGrabBuildingChunk?: (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxRange: number
  ) => { chunk: GrabbableEntitySpec; collapsedChunks: GrabbableEntitySpec[] } | null;
  carveBuildingAtImpact?: (
    x: number,
    y: number,
    z: number,
    blastRadius: number,
    vx: number,
    vy: number,
    vz: number,
    maxEjectChunks?: number
  ) => BuildingCarveResult;
  /** True on standing masonry, false in a blasted hole, null where nothing has been broken yet. */
  hitTestVoxelizedBuilding?: (x: number, y: number, z: number, radius: number) => boolean | null;
  /** Distance to the first wall along a ray, if any. */
  wallAlongRay?: (origin: THREE.Vector3, dir: THREE.Vector3, maxRange: number) => number | null;
  damageTerrainAt?: (x: number, z: number, radius: number, depth: number) => void;
  damagePlanetAt?: (x: number, y: number, z: number, impactRadius: number, seed?: number) => boolean;
  triggerCityPanic: (worldX: number, worldZ: number, radius: number) => void;
  /** Whether anybody who would call it in saw this, or stood near enough to hear it. */
  witnessed?: (x: number, z: number, heard: boolean) => boolean;
  /** Out of the player's sight behind a building. */
  hidden: (x: number, z: number) => boolean;
  shake?: (amount: number) => void;
  /** Brings another Earth down on this one. */
  startIncursion?: () => void;
  /** Hands a story relic's power on, with the point aimed at. */
  useRelic?: (power: GodModeConfig['power'], aim: THREE.Vector3) => void;
  restoreAllWorldEntities: () => void;
  pulseHaptic?: (handIdx: 0 | 1, intensity: number, durationMs: number) => void;
}

const GRID_CELL = 64, GRID_SLACK = 12, NO_BLOCKS: BuildingFootprintMeta[] = [];

/** Weight against the same volume of water. */
const WATER_DENSITY: Partial<Record<DynamicBody['kind'], number>> = { boat: 0.42, tree: 0.62, boulder: 2.6, asteroid: 3.2, 'building-chunk': 2.3, 'rubble-chunk': 2.3 };

/** Nobody rings the police about an animal, a tree or a rock. */
const crime = (b: DynamicBody): 'none' | 'seen' => (['animal', 'tree', 'boulder', 'asteroid', 'planet'].includes(b.kind) ? 'none' : 'seen');

interface DynamicBody {
  /** Which of the broken shapes a piece of building is. */
  piece: number;
  /** Still bleeding: leaves trails until it comes to rest. */
  bloodied?: boolean;
  trail?: number;
  active: boolean;
  sleeping: boolean;
  sleepTimer: number;
  age: number;
  kind: GrabbableEntityKind | 'rubble-chunk';
  label: string;
  subKind: string;
  organic: boolean;
  heldByHand: -1 | 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  baseSx: number;
  baseSy: number;
  baseSz: number;
  radius: number;
  halfHeight: number;
  mass: number;
  crumpled: boolean;
  exploded: boolean;
  inWater: boolean;
  /** Seconds spent afloat: hulls fill and go down. */
  soaked: number;
  crushAmount: number;
  carveProbeTimer: number;
  /** Only thrown things and whole vehicles break walls; rubble that did would eat the building it fell from. */
  canCarve: boolean;
  /** Seconds left as solid ice. */
  frozen: number;
  heat: number;
  supported: boolean;
  drawnAsleep: boolean;
  /** Pose one physics step ago, blended with the current one when drawing. */
  last: Float32Array;
  color: THREE.Color;
  accent: THREE.Color;
  ragdollIdx: number;
  animalMeshIdx: number;
}

interface ArticulatedRagdoll {
  active: boolean;
  bodyIdx: number;
  flailPhase: number;
  limbSpread: number;
  splatted: boolean;
}

interface MeteorProjectile {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  age: number;
}

interface HandGrabSlot {
  bodyIdx: number;
  grabDistance: number;
  crushHoldTime: number;
  superCharge: number;
  historyIdx: number;
  historyCount: number;
  histX: Float32Array;
  histY: Float32Array;
  histZ: Float32Array;
  histDt: Float32Array;
  lastX: number;
  lastY: number;
  lastZ: number;
  vx: number;
  vy: number;
  vz: number;
}

function createHandSlot(): HandGrabSlot {
  return {
    bodyIdx: -1,
    grabDistance: 6.0,
    crushHoldTime: 0,
    superCharge: 0,
    historyIdx: 0,
    historyCount: 0,
    histX: new Float32Array(VEL_HISTORY_LEN),
    histY: new Float32Array(VEL_HISTORY_LEN),
    histZ: new Float32Array(VEL_HISTORY_LEN),
    histDt: new Float32Array(VEL_HISTORY_LEN),
    lastX: 0,
    lastY: 0,
    lastZ: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  };
}

/**
 * Dedicated, zero-GC Quest 3 90Hz-safe God Mode Physics, Ragdoll,
 * Dual-Hand Telekinetic Grab/Throw, Structural Damage & Chaos Power Solver.
 */
export class GodModePhysicsSystem {
  public readonly group = new THREE.Group();
  public readonly effects: GodModeEffectsSystem;

  private bodies: DynamicBody[] = [];
  private ragdolls: ArticulatedRagdoll[] = [];
  private meteors: MeteorProjectile[] = [];
  private hands: [HandGrabSlot, HandGrabSlot, HandGrabSlot] = [
    createHandSlot(),
    createHandSlot(),
    createHandSlot(),
  ];

  // Zero-GC 2D spatial hash grid for body-vs-body collisions
  private readonly cellHead = new Int32Array(HASH_TABLE_SIZE);
  private readonly bodyNext = new Int32Array(BODY_POOL_MAX);

  // Single-draw-call pooled InstancedMeshes for sculpted 1:1 dynamic physics bodies
  private carBodyInst: THREE.InstancedMesh;
  private carCabinInst: THREE.InstancedMesh;
  private carWheelInst: THREE.InstancedMesh;
  private treeTrunkInst: THREE.InstancedMesh;
  private treeCanopyInst: THREE.InstancedMesh;
  private planeInst: THREE.InstancedMesh;
  private heliInst: THREE.InstancedMesh;
  private heliRotorInst: THREE.InstancedMesh;
  private boatHullInst: THREE.InstancedMesh;
  private boulderInst: THREE.InstancedMesh;
  private planetInst: THREE.InstancedMesh;
  private chunkBodyVariants: THREE.InstancedMesh[] = [];
  private chunkRebarInst: THREE.InstancedMesh;
  private propInst: THREE.InstancedMesh;
  private meteorInst: THREE.InstancedMesh;

  // Pooled true-scale sculpted animal meshes (species-accurate geometry cached on demand!)
  private animalPoolMeshes: THREE.Mesh[] = [];
  private animalPoolOwner: Int32Array = new Int32Array(ANIMAL_MESH_POOL_MAX).fill(-1);
  private animalGeoCache = new Map<
    string,
    { geometry: THREE.BufferGeometry; halfHeight: number; boundingRadius: number; material?: THREE.Material }
  >();
  private animalSharedMat: THREE.MeshStandardMaterial;

  // Articulated 6-part ragdoll InstancedMeshes (torso, head, 2 arms, 2 legs)
  private busInst: THREE.InstancedMesh;
  private lorryInst: THREE.InstancedMesh;
  private ragTorsoInst: THREE.InstancedMesh;
  private ragHeadInst: THREE.InstancedMesh;
  private ragArmLInst: THREE.InstancedMesh;
  private ragArmRInst: THREE.InstancedMesh;
  private ragLegLInst: THREE.InstancedMesh;
  private ragLegRInst: THREE.InstancedMesh;

  // Targeting highlight ring + VR Energy Gauntlet helpers
  private targetRingMesh: THREE.Mesh;
  private readonly _aimBack = new THREE.Vector3();

  // Gravity Well state
  private readonly aims = [0, 1, 2].map(() => ({ at: -1e9, point: new THREE.Vector3(), onWall: false }));
  private readonly beamHeld: Array<'laser-beam' | 'freeze-ray' | null> = [null, null];
  private readonly beamPulseAt = [0, 0];
  private tornadoLeft = 0;
  private readonly tornadoPos = new THREE.Vector3();
  private readonly tornadoAim = new THREE.Vector3();
  private gravityWellActive = false;
  private blackHoleActive = false;
  private gravityWellPos = new THREE.Vector3();
  private gravityWellAge = 0;

  // Power cooldowns & Chaos score state
  private meteorCooldown = 0;
  private shockwaveCooldown = 0;
  private lightningSoundAccum = 0;
  private chaosScore = 0;
  private chaosCombo = 1;
  private chaosComboTimer = 0;
  private witnessed: GodModeWorldBridge['witnessed'];
  private objectsThrown = 0;
  private vehiclesWrecked = 0;

  // Fixed-timestep accumulator
  private physicsAccum = 0;

  // Zero-GC scratch objects
  private readonly _dummy = new THREE.Object3D();
  private readonly _zeroMatrix = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  private readonly _tmpVec = new THREE.Vector3();
  private readonly _tmpVec2 = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _localOff = new THREE.Vector3();

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly audio: FlightAudioEngine;

  private bridge: GodModeWorldBridge | null = null;
  private readonly calamities: Calamities;

  constructor(textures: ProceduralTextureBundle, audio: FlightAudioEngine, uniforms: UrbanShaderUniforms) {
    this.audio = audio;
    this.group.name = 'GodModePhysicsRoot';
    this.effects = new GodModeEffectsSystem(textures);
    this.group.add(this.effects.group);
    this.calamities = new Calamities(uniforms.tfNoise, {
      effects: this.effects, audio,
      ground: (x, z) => (this.bridge ? this.surfaceAt(x, z, this.bridge) : 0),
      carve: (x, y, z, radius, vx, vy, vz, pieces) => {
        const res = this.bridge?.carveBuildingAtImpact?.(x, y, z, radius, vx, vy, vz, pieces);
        if (res?.hit) this.spawnCarvedBuildingChunks(res, vx, vy, vz, this.bridge!);
        return !!res?.hit;
      },
      loosen: (x, y, z, reach) => {
        const spec = this.bridge?.hijackNearestWorldEntity(this._tmpVec2.set(x, y, z), null, reach);
        if (spec) this.spawnBodyFromSpec(spec);
      },
      bodies: (x, _y, z, reach, act) => this.bodies.forEach((b, i) => {
        if (!b.active || b.heldByHand !== -1 || b.kind === 'planet') return;
        const d = Math.hypot(b.x - x, b.z - z) || 1;
        if (d < reach && act(b, d)) this.releaseBodySlot(i);
      }),
      dig: (x, z, radius, depth) => this.bridge?.damageTerrainAt?.(x, z, radius, depth),
      panic: (x, z, radius) => this.bridge?.triggerCityPanic(x, z, radius),
      shake: (amount) => this.bridge?.shake?.(amount),
      score: (points, x, z) => this.addChaos(points, x, z, 'heard', true),
    });
    this.group.add(this.calamities.group);

    const makeInst = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      count: number
    ): THREE.InstancedMesh => {
      this.disposables.push(geo, mat);
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.frustumCulled = false;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < count; i++) {
        inst.setMatrixAt(i, this._zeroMatrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
      return inst;
    };

    // 1. Sculpted Dynamic Vehicle InstancedMeshes (real chassis + greenhouse cabin + 4 rubber wheels!)
    this.carBodyInst = makeInst(
      buildCarBody(),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.28,
        metalness: 0.58,
      }),
      BODY_POOL_MAX
    );
    const coachMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.3 });
    this.busInst = makeInst(buildBusBody(1), coachMat, BODY_POOL_MAX);
    this.lorryInst = makeInst(buildLorryBody(), coachMat, BODY_POOL_MAX);
    this.carCabinInst = makeInst(
      buildCarCabin(),
      new THREE.MeshStandardMaterial({
        color: '#172538',
        roughness: 0.14,
        metalness: 0.84,
      }),
      BODY_POOL_MAX
    );
    this.carWheelInst = makeInst(
      buildWheel(14),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }),
      BODY_POOL_MAX * 4
    );

    // 2. The streets' own broadleaf tree, squeezed into the body's unit box.
    const boxed = (geometry: THREE.BufferGeometry) => geometry.scale(1 / 7, 1 / 9.2, 1 / 7).translate(0, -0.5, 0);
    const trunkGeo = createTreeTrunk().userData.lod as THREE.BufferGeometry;
    this.treeTrunkInst = makeInst(
      boxed(trunkGeo),
      new THREE.MeshStandardMaterial({ color: '#8a7460', map: textures.bark, normalMap: textures.barkNormal, roughness: 0.95 }),
      BODY_POOL_MAX
    );
    this.treeCanopyInst = makeInst(
      boxed(createBroadCrown(BROAD_LOBES, 1.0, 910)),
      applyFoliageShader(new THREE.MeshStandardMaterial({ color: '#7fa25c', roughness: 0.9 }), uniforms),
      BODY_POOL_MAX
    );

    // 3. Sculpted Aircraft & Marine Vessel Dynamic InstancedMeshes (1:1 world scale!)
    const craftMat = aircraftMaterial();
    this.planeInst = makeInst(buildLightPlane(), craftMat, BODY_POOL_MAX);
    this.heliInst = makeInst(buildHelicopter('#ffffff', '#d9dcde'), craftMat, BODY_POOL_MAX);
    this.heliRotorInst = makeInst(buildRotor(5.1, 4).blades, craftMat, BODY_POOL_MAX);
    this.boatHullInst = makeInst(buildHarbourBoat(), craftMat, BODY_POOL_MAX);

    // 4. Sculpted Organic Boulders + Fractured Architectural Building Chunks w/ Protruding Rebar
    const boulderGeo = perturbGeometryWatertight(new THREE.DodecahedronGeometry(0.54, 1), {
      amplitudeX: 0.12,
      amplitudeY: 0.1,
      amplitudeZ: 0.12,
      seed: 23,
    });
    this.boulderInst = makeInst(
      boulderGeo,
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.mountainRock,
        roughness: 0.92,
        metalness: 0.05,
      }),
      BODY_POOL_MAX
    );
    this.planetInst = makeInst(
      new THREE.SphereGeometry(1, 40, 28),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.mountainRock,
        roughness: 0.96,
        metalness: 0.015,
      }),
      BODY_POOL_MAX
    );
    this.planetInst.name = 'ThrownPlanetBodies';

    // Six independently fractured rubble silhouettes and surface finishes.
    // A body keeps its variant for its entire lifetime, avoiding the identical-clone look
    // while retaining instancing and the existing fixed-size physics pool.
    // A wall panel, a floor slab, a beam and an irregular lump, each a metre across before scaling.
    const chunkShapes = [
      new THREE.BoxGeometry(1, 1, 1, 7, 7, 2), new THREE.BoxGeometry(1, 1, 1, 7, 2, 7),
      new THREE.BoxGeometry(1, 1, 1, 2, 2, 9), new THREE.IcosahedronGeometry(0.62, 1),
    ];
    const chunkMaterial = new THREE.MeshStandardMaterial({
      map: textures.concrete, normalMap: getProceduralNormalMap(textures.concrete), roughness: 0.94, metalness: 0, flatShading: true,
    });
    chunkShapes.forEach((shape, i) => this.chunkBodyVariants.push(makeInst(chipEdges(shape, 103 + i * 53), chunkMaterial, BODY_POOL_MAX)));

    // Bars bent out of the broken ends. The pieces are a few metres long, so these come out finger thick.
    const rebarParts = Array.from({ length: 9 }, (_, i) => {
      const end = i % 2 ? 1 : -1, x = (i / 8 - 0.5) * 0.8, y = ((i * 7) % 5) / 5 - 0.4, bend = ((i * 5) % 7) / 7 - 0.5;
      const bar = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, y * 0.6, end * 0.4), new THREE.Vector3(x, y * 0.6, end * 0.6), new THREE.Vector3(x + bend * 0.2, y * 0.6 - 0.1, end * (0.62 + (i % 3) * 0.07))
      );
      return new THREE.TubeGeometry(bar, 5, 0.007, 4);
    });
    const chunkRebarGeo = safeMergeGeometries(rebarParts);
    for (const part of rebarParts) part.dispose();
    this.chunkRebarInst = makeInst(chunkRebarGeo, new THREE.MeshStandardMaterial({ color: '#6b4a35', roughness: 0.85, metalness: 0.35 }), BODY_POOL_MAX);

    // 5. Generic Dynamic Props (street furniture/crates)
    this.propInst = makeInst(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.concrete,
        roughness: 0.72,
        metalness: 0.18,
      }),
      BODY_POOL_MAX
    );

    // 6. Pooled True-Scale Sculpted Animal Meshes (ZERO blocks, exact 1:1 species anatomy!)
    this.animalSharedMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.animalHide,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.disposables.push(this.animalSharedMat);
    const placeholderAnimalGeo = new THREE.BufferGeometry();
    this.disposables.push(placeholderAnimalGeo);
    for (let i = 0; i < ANIMAL_MESH_POOL_MAX; i++) {
      const mesh = new THREE.Mesh(placeholderAnimalGeo, this.animalSharedMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.animalPoolMeshes.push(mesh);
    }

    // 7. Blazing Meteor Projectiles
    this.meteorInst = makeInst(
      perturbGeometryWatertight(new THREE.DodecahedronGeometry(1.0, 1), {
        amplitudeX: 0.18,
        amplitudeY: 0.18,
        amplitudeZ: 0.18,
        seed: 25,
      }),
      new THREE.MeshStandardMaterial({
        color: '#ff5a1f',
        emissive: '#f97316',
        emissiveIntensity: 1.9,
        roughness: 0.78,
      }),
      METEOR_POOL_MAX
    );

    // 8. Articulated 6-Part Ragdoll InstancedMeshes
    const person = buildRagdollParts();
    const bodyMat = personMaterial();
    this.ragTorsoInst = makeInst(person.torso, bodyMat, RAGDOLL_POOL_MAX);
    this.ragHeadInst = makeInst(person.head, bodyMat, RAGDOLL_POOL_MAX);
    this.ragArmLInst = makeInst(person.arm, bodyMat, RAGDOLL_POOL_MAX);
    this.ragArmRInst = makeInst(person.arm, bodyMat, RAGDOLL_POOL_MAX);
    this.ragLegLInst = makeInst(person.leg, bodyMat, RAGDOLL_POOL_MAX);
    this.ragLegRInst = makeInst(person.leg, bodyMat, RAGDOLL_POOL_MAX);

    // 9. Targeting Highlight Ring (shows grabbable/power focus point)
    const ringGeo = new THREE.RingGeometry(0.88, 1.0, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(ringGeo, ringMat);
    this.targetRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.targetRingMesh.visible = false;
    this.group.add(this.targetRingMesh);

    // Initialize fixed pools
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      this.bodies.push({
        active: false,
        sleeping: false,
        sleepTimer: 0,
        age: 0,
        kind: 'prop',
        label: 'Object',
        subKind: '',
        organic: false,
        heldByHand: -1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        baseSx: 1,
        baseSy: 1,
        baseSz: 1,
        radius: 1,
        halfHeight: 0.5,
        mass: 1,
        crumpled: false,
        exploded: false,
        inWater: false,
        piece: 3,
        soaked: 0,
        crushAmount: 0,
        carveProbeTimer: 0,
        canCarve: true,
        frozen: 0,
        heat: 0,
        supported: false,
        drawnAsleep: false,
        last: new Float32Array(6),
        color: new THREE.Color('#ffffff'),
        accent: new THREE.Color('#38bdf8'),
        ragdollIdx: -1,
        animalMeshIdx: -1,
      });
    }

    for (let i = 0; i < RAGDOLL_POOL_MAX; i++) {
      this.ragdolls.push({
        active: false,
        bodyIdx: -1,
        flailPhase: i * 1.3,
        limbSpread: 0.4,
        splatted: false,
      });
    }

    for (let i = 0; i < METEOR_POOL_MAX; i++) {
      this.meteors.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 4.5,
        age: 0,
      });
    }
  }

  /**
   * Builds a sleek glowing VR Energy Gauntlet visual attached to controller0 / controller1
   * when God Mode is active.
   */
  public buildGodHandGauntlet(accentHex: string): THREE.Group {
    const g = new THREE.Group();
    g.visible = false;

    const cuffGeo = new THREE.TorusGeometry(0.041, 0.0045, 8, 28);
    const beamGeo = new THREE.CylinderGeometry(0.004, 0.014, 1.0, 8, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, -0.5);

    const glowMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.65,
      transparent: true,
      opacity: 0.9,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposables.push(cuffGeo, beamGeo, glowMat, beamMat);

    const cuff = new THREE.Mesh(cuffGeo, glowMat);
    // Round the wrist of the hand that wears it.
    cuff.position.set(0, -0.012, 0.168);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.name = 'TelekinesisBeam';
    beam.scale.set(1, 1, 6.0);

    g.add(cuff, beam);
    return g;
  }

  private allocateBodySlot(): number {
    // 1. Free inactive slot
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      if (!this.bodies[i].active) return i;
    }
    // 2. Oldest sleeping unheld slot
    let bestSleep = -1;
    let bestSleepAge = -1;
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (b.heldByHand === -1 && b.sleeping && b.age > bestSleepAge) {
        bestSleep = i;
        bestSleepAge = b.age;
      }
    }
    if (bestSleep >= 0) {
      this.releaseBodySlot(bestSleep);
      return bestSleep;
    }
    // 3. Oldest unheld slot
    let bestOld = 0;
    let maxAge = -1;
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (b.heldByHand === -1 && b.age > maxAge) {
        bestOld = i;
        maxAge = b.age;
      }
    }
    this.releaseBodySlot(bestOld);
    return bestOld;
  }

  private allocateRagdollSlot(bodyIdx: number): number {
    for (let i = 0; i < RAGDOLL_POOL_MAX; i++) {
      if (!this.ragdolls[i].active) {
        this.ragdolls[i].active = true;
        this.ragdolls[i].bodyIdx = bodyIdx;
        this.ragdolls[i].flailPhase = Math.random() * Math.PI * 2;
        this.ragdolls[i].limbSpread = 0.5;
        this.ragdolls[i].splatted = false;
        return i;
      }
    }
    // Recycle oldest unheld ragdoll
    let recycleIdx = 0;
    let oldestAge = -1;
    for (let i = 0; i < RAGDOLL_POOL_MAX; i++) {
      const b = this.bodies[this.ragdolls[i].bodyIdx];
      if (b && b.heldByHand === -1 && b.age > oldestAge) {
        oldestAge = b.age;
        recycleIdx = i;
      }
    }
    const oldBodyIdx = this.ragdolls[recycleIdx].bodyIdx;
    if (oldBodyIdx >= 0 && this.bodies[oldBodyIdx].ragdollIdx === recycleIdx) {
      this.bodies[oldBodyIdx].ragdollIdx = -1;
      this.bodies[oldBodyIdx].active = false;
    }
    this.ragdolls[recycleIdx].active = true;
    this.ragdolls[recycleIdx].bodyIdx = bodyIdx;
    this.ragdolls[recycleIdx].flailPhase = Math.random() * Math.PI * 2;
    this.ragdolls[recycleIdx].limbSpread = 0.5;
    this.ragdolls[recycleIdx].splatted = false;
    return recycleIdx;
  }

  private getOrCreateAnimalGeo(species: string): {
    geometry: THREE.BufferGeometry;
    halfHeight: number;
    boundingRadius: number;
    material?: THREE.Material;
  } {
    const key = species || 'deer';
    if (key.startsWith('alien-')) return alienDoll(key.slice(6) as AlienKind);
    let cached = this.animalGeoCache.get(key);
    if (!cached) {
      const plain = buildCompleteAnimalGrabGeometry(key), { shift } = plain.geometry.userData;
      cached = plain.geometry.attributes.rig ? { ...plain, material: heldAnimalMaterial(key, shift) } : plain;
      if (cached.material) this.disposables.push(cached.material);
      this.animalGeoCache.set(key, cached);
      // The moulded body takes over once it is made, in the hand too.
      const entry = cached;
      void nearAnimalGeometry(key as LandSpecies).then((near) => {
        if (!near) return;
        if (this.animalGeoCache.get(key) !== entry) return near.dispose();
        for (const mesh of this.animalPoolMeshes) if (mesh.geometry === entry.geometry) mesh.geometry = near;
        entry.geometry.dispose();
        entry.geometry = near;
        shift.copy(near.userData.shift);
      });
    }
    return cached;
  }

  private allocateAnimalMeshSlot(bodyIdx: number, species: string): number {
    let slot = -1;
    for (let i = 0; i < ANIMAL_MESH_POOL_MAX; i++) {
      if (this.animalPoolOwner[i] === -1) {
        slot = i;
        break;
      }
    }
    if (slot < 0) {
      // Recycle oldest unheld animal mesh slot
      let oldestAge = -1;
      slot = 0;
      for (let i = 0; i < ANIMAL_MESH_POOL_MAX; i++) {
        const ownerIdx = this.animalPoolOwner[i];
        const b = ownerIdx >= 0 ? this.bodies[ownerIdx] : null;
        if (b && b.heldByHand === -1 && b.age > oldestAge) {
          oldestAge = b.age;
          slot = i;
        }
      }
      const prevOwner = this.animalPoolOwner[slot];
      if (prevOwner >= 0 && this.bodies[prevOwner].animalMeshIdx === slot) {
        this.bodies[prevOwner].animalMeshIdx = -1;
        this.bodies[prevOwner].active = false;
      }
    }
    const entry = this.getOrCreateAnimalGeo(species);
    const mesh = this.animalPoolMeshes[slot];
    mesh.geometry = entry.geometry;
    mesh.material = entry.material ?? this.animalSharedMat;
    mesh.visible = true;
    this.animalPoolOwner[slot] = bodyIdx;
    return slot;
  }

  private releaseBodySlot(idx: number): void {
    const b = this.bodies[idx];
    if (b.ragdollIdx >= 0) {
      this.ragdolls[b.ragdollIdx].active = false;
      this.ragdolls[b.ragdollIdx].bodyIdx = -1;
      this.hideRagdollSlot(b.ragdollIdx);
      b.ragdollIdx = -1;
    }
    if (b.animalMeshIdx >= 0) {
      this.animalPoolMeshes[b.animalMeshIdx].visible = false;
      this.animalPoolOwner[b.animalMeshIdx] = -1;
      b.animalMeshIdx = -1;
    }
    b.active = false;
    b.bloodied = false;
    b.heldByHand = -1;
    // Clear only the instanced mesh(es) matching this body's kind AND mark needsUpdate
    // so releasing the last active body of a kind never leaves a frozen ghost mesh behind.
    if (b.kind === 'car' || b.kind === 'responder') {
      this.carBodyInst.setMatrixAt(idx, this._zeroMatrix);
      this.carCabinInst.setMatrixAt(idx, this._zeroMatrix);
      for (let w = 0; w < 4; w++) this.carWheelInst.setMatrixAt(idx * 4 + w, this._zeroMatrix);
      this.carBodyInst.instanceMatrix.needsUpdate = true;
      this.carCabinInst.instanceMatrix.needsUpdate = true;
      this.carWheelInst.instanceMatrix.needsUpdate = true;
    } else if (b.kind === 'tree') {
      this.treeTrunkInst.setMatrixAt(idx, this._zeroMatrix);
      this.treeCanopyInst.setMatrixAt(idx, this._zeroMatrix);
      this.treeTrunkInst.instanceMatrix.needsUpdate = true;
      this.treeCanopyInst.instanceMatrix.needsUpdate = true;
    } else if (b.kind === 'aircraft') {
      this.planeInst.setMatrixAt(idx, this._zeroMatrix);
      this.heliInst.setMatrixAt(idx, this._zeroMatrix);
      this.heliRotorInst.setMatrixAt(idx, this._zeroMatrix);
      this.planeInst.instanceMatrix.needsUpdate = true;
      this.heliInst.instanceMatrix.needsUpdate = true;
      this.heliRotorInst.instanceMatrix.needsUpdate = true;
    } else if (b.kind === 'boat') {
      this.boatHullInst.setMatrixAt(idx, this._zeroMatrix);
      this.boatHullInst.instanceMatrix.needsUpdate = true;
    } else if (b.kind === 'boulder') {
      this.boulderInst.setMatrixAt(idx, this._zeroMatrix);
      this.boulderInst.instanceMatrix.needsUpdate = true;
    } else if (b.kind === 'planet') {
      this.planetInst.setMatrixAt(idx, this._zeroMatrix);
      this.planetInst.instanceMatrix.needsUpdate = true;
    } else if (b.kind === 'building-chunk') {
      for (const variant of this.chunkBodyVariants) {
        variant.setMatrixAt(idx, this._zeroMatrix);
        variant.instanceMatrix.needsUpdate = true;
      }
      this.chunkRebarInst.setMatrixAt(idx, this._zeroMatrix);
      this.chunkRebarInst.instanceMatrix.needsUpdate = true;
    } else {
      this.propInst.setMatrixAt(idx, this._zeroMatrix);
      this.propInst.instanceMatrix.needsUpdate = true;
    }
  }

  private hideRagdollSlot(rIdx: number): void {
    for (const part of [this.ragTorsoInst, this.ragHeadInst, this.ragArmLInst, this.ragArmRInst, this.ragLegLInst, this.ragLegRInst]) {
      part.setMatrixAt(rIdx, this._zeroMatrix);
      part.instanceMatrix.needsUpdate = true;
    }
  }

  public spawnBodyFromSpec(spec: GrabbableEntitySpec): number {
    if (spec.kind === 'building-chunk') {
      let count = 0, spare = -1, worst = -1;
      this.bodies.forEach((b, i) => {
        if (!b.active || b.kind !== 'building-chunk' || b.heldByHand !== -1) return;
        count++;
        // Small, distant and at rest goes first.
        const out = (Math.hypot(b.x - this.viewer.x, b.z - this.viewer.z) + 12) * (b.sleeping ? 4 : 1) / Math.cbrt(b.mass);
        if (out > worst) [worst, spare] = [out, i];
      });
      if (count >= CHUNK_MAX) this.releaseBodySlot(spare);
    }
    const idx = this.allocateBodySlot();
    const b = this.bodies[idx];
    b.active = true;
    b.sleeping = false;
    b.sleepTimer = 0;
    b.age = 0;
    b.kind = spec.kind;
    b.label = spec.label;
    b.subKind = spec.subKind ?? '';
    b.organic = spec.kind === 'pedestrian' || spec.kind === 'animal';
    b.heldByHand = -1;
    b.x = spec.x;
    b.y = spec.y;
    b.z = spec.z;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.rx = 0;
    b.ry = spec.yaw;
    b.rz = 0;
    b.vrx = 0;
    b.vry = 0;
    b.vrz = 0;
    b.sx = spec.scaleX;
    b.sy = spec.scaleY;
    b.sz = spec.scaleZ;
    b.baseSx = spec.scaleX;
    b.baseSy = spec.scaleY;
    b.baseSz = spec.scaleZ;
    b.radius = spec.kind === 'planet'
      ? Math.max(spec.scaleX, spec.scaleY, spec.scaleZ)
      : Math.max(0.55, Math.max(spec.scaleX, spec.scaleY, spec.scaleZ) * 0.45);
    b.halfHeight = spec.kind === 'planet' ? spec.scaleY : Math.max(0.4, spec.scaleY * 0.5);
    b.mass = Math.max(0.35, spec.mass);
    b.crumpled = false;
    b.exploded = false;
    b.inWater = false;
    b.crushAmount = 0;
    b.carveProbeTimer = 0;
    b.canCarve = spec.kind !== 'building-chunk';
    b.soaked = 0;
    b.frozen = b.heat = 0;
    b.supported = b.drawnAsleep = false;
    b.last.set([b.x, b.y, b.z, b.rx, b.ry, b.rz]);
    b.color.set(spec.colorHex);
    b.accent.set(spec.accentHex ?? '#38bdf8');
    b.ragdollIdx = -1;
    b.animalMeshIdx = -1;

    if (spec.kind === 'pedestrian') {
      b.ragdollIdx = this.allocateRagdollSlot(idx);
    } else if (spec.kind === 'animal') {
      const species = spec.subKind || 'deer';
      const entry = this.getOrCreateAnimalGeo(species);
      b.animalMeshIdx = this.allocateAnimalMeshSlot(idx, species);
      b.halfHeight = Math.max(0.32, entry.halfHeight * spec.scaleY);
      b.radius = Math.max(0.45, entry.boundingRadius * Math.max(spec.scaleX, spec.scaleY, spec.scaleZ));
    } else if (spec.kind === 'aircraft') {
      b.radius = b.subKind === 'plane' ? 4.8 : 3.6;
      b.halfHeight = b.subKind === 'plane' ? 1.36 : 1.48;
    } else if (spec.kind === 'boat') {
      b.radius = 4.2;
      b.halfHeight = 0.9;
    }
    if (spec.kind === 'building-chunk') {
      const { scaleX: w, scaleY: h, scaleZ: d } = spec, most = Math.max(w, h, d), least = Math.min(w, h, d);
      b.piece = least > most * 0.42 ? 3 : least === h ? 1 : d === most ? 2 : 0;
      b.radius = Math.max(0.3, 0.5 * Math.cbrt(w * h * d));
    }
    this.paintBody(idx);

    return idx;
  }

  private paintBody(idx: number): void {
    const b = this.bodies[idx];
    let at = idx;
    let parts: THREE.InstancedMesh[];
    if (b.ragdollIdx >= 0) {
      at = b.ragdollIdx;
      parts = [this.ragTorsoInst, this.ragArmLInst, this.ragArmRInst];
    } else if (b.kind === 'animal') return;
    else if (b.kind === 'car' || b.kind === 'responder') parts = [this.carBodyInst];
    else if (b.kind === 'tree') parts = [this.treeCanopyInst];
    else if (b.kind === 'aircraft') parts = [this.planeInst, this.heliInst];
    else if (b.kind === 'boat') parts = [this.boatHullInst];
    else if (b.kind === 'boulder') parts = [this.boulderInst];
    else if (b.kind === 'planet') parts = [this.planetInst];
    else if (b.kind === 'building-chunk') parts = [this.chunkBodyVariants[b.piece]];
    else parts = [this.propInst];
    for (const part of parts) {
      part.setColorAt(at, b.color);
      part.instanceColor!.needsUpdate = true;
    }
  }

  /** Sets something loose already moving. */
  public toss(spec: GrabbableEntitySpec, vx: number, vy: number, vz: number): void {
    const b = this.bodies[this.spawnBodyFromSpec(spec)], tumble = Math.hypot(vx, vz) * 0.25;
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.vrx = (Math.random() - 0.5) * tumble; b.vry = (Math.random() - 0.5) * tumble; b.vrz = (Math.random() - 0.5) * tumble;
  }

  /** Something heavy driven into whatever is there. */
  public ram(at: THREE.Vector3, reach: number, v: THREE.Vector3, gore: GodModeConfig['goreLevel'], bridge: GodModeWorldBridge, light = false): boolean {
    const pace = v.length();
    let hit = 0;
    for (const b of this.bodies) {
      if (!b.active || b.heldByHand !== -1 || b.kind === 'planet' || Math.abs(b.y - at.y) > 2.5 || Math.hypot(b.x - at.x, b.z - at.z) > reach + b.radius * 0.5) continue;
      const give = Math.min(1, 1.6 / Math.sqrt(b.mass + 0.6));
      if (b.vx * v.x + b.vz * v.z > pace * pace * 0.5 * give) continue;
      b.vx = v.x * give; b.vz = v.z * give; b.vy = Math.max(b.vy, pace * 0.12 * give);
      b.sleeping = false; b.sleepTimer = 0; b.supported = false;
      hit++;
    }
    for (let i = 0; i < (light ? 1 : 3); i++) {
      const spec = bridge.hijackNearestWorldEntity(at, null, i ? 2.9 : reach + 0.4, i ? 'take' : undefined);
      if (!spec) continue;
      const give = Math.min(1, 1.5 / Math.sqrt(spec.mass + 0.5));
      this.toss(spec, v.x * give, 1.2 + pace * 0.14 * give, v.z * give);
      if (spec.organic) {
        if (gore !== 'off') this.effects.spawnBloodBurst(spec.x, spec.y, spec.z, gore, Math.min(1.6, 0.5 + pace * 0.03), bridge.getGroundHeightAt(spec.x, spec.z), v.x * 0.4, 1, v.z * 0.4);
        this.audio.playWetSplat(Math.min(1, pace / 25));
      } else this.audio.playMetalCrunch(Math.min(1, pace / 28));
      this.addChaos(spec.organic ? 120 : 80, spec.x, spec.z, 'seen');
      bridge.triggerCityPanic(spec.x, spec.z, 26);
      hit++;
    }
    return hit > 0;
  }

  /** Lets go of the people lying within reach, telling where each one was. */
  public raise(x: number, z: number, reach: number, stand: (x: number, y: number, z: number) => void): number {
    let n = 0;
    this.bodies.forEach((b, i) => {
      if (!b.active || b.kind !== 'pedestrian' || b.heldByHand !== -1 || Math.hypot(b.x - x, b.z - z) > reach) return;
      stand(b.x, b.y, b.z);
      this.releaseBodySlot(i);
      n++;
    });
    return n;
  }

  private spawnCarvedBuildingChunks(
    res: BuildingCarveResult,
    impactVx: number,
    impactVy: number,
    impactVz: number,
    bridge: GodModeWorldBridge
  ): void {
    if (!res.hit) return;
    const gy = bridge.getGroundHeightAt(res.hitX, res.hitZ);
    const totalAffected = res.carvedCount + res.collapsedCount;

    const colorHex = res.chunks[0]?.colorHex;
    this.effects.spawnConcreteDebris(res.hitX, res.hitY, res.hitZ, Math.min(48, 10 + totalAffected * 3), 14, colorHex);
    this.effects.spawnGlassShatter(res.hitX, res.hitY + 1.0, res.hitZ, Math.min(36, 10 + totalAffected * 2));
    if (res.hitY - gy < 6) this.effects.stampScorchDecal(res.hitX, gy, res.hitZ, Math.min(9.5, 3.8 + res.carvedCount * 0.45));
    this.audio.near(res.hitX, res.hitY, res.hitZ).playGlassShatter();
    this.audio.near(res.hitX, res.hitY, res.hitZ).playConcrete(Math.min(1, 0.3 + totalAffected * 0.05));
    this.rumble(res.hitX, res.hitY, res.hitZ, Math.min(0.8, 0.2 + totalAffected * 0.04), 90, bridge);
    this.wakeNear(res.hitX, res.hitY, res.hitZ, 26);
    const { puffs } = this.effects;
    for (let i = 0; i < Math.min(5, res.carvedCount); i++) {
      puffs.add({
        x: res.hitX + (Math.random() - 0.5) * 6, y: res.hitY + (Math.random() - 0.5) * 5, z: res.hitZ + (Math.random() - 0.5) * 6,
        vx: -impactVx * 0.1 + (Math.random() - 0.5) * 6, vy: Math.random() * 2, vz: -impactVz * 0.1 + (Math.random() - 0.5) * 6,
        size: 2 + Math.random() * 2, grow: 2.2, life: 3.5 + Math.random() * 2.5, alpha: 0.5, color: '#b8a797', gravity: 0.4, drag: 1.2,
      });
    }
    if (res.carvedCount >= 8) {
      puffs.linger('fire', res.hitX, res.hitY - 2, res.hitZ, 3.4, 22);
      puffs.linger('smoke', res.hitX, res.hitY + 1, res.hitZ, 5, 34);
      puffs.linger('dust', res.hitX, res.hitY - 4, res.hitZ, 6, 9);
    }
    bridge.triggerCityPanic(res.hitX, res.hitZ, 85);
    this.addChaos(130 + totalAffected * 35, res.hitX, res.hitZ, 'heard', true);

    for (let i = 0; i < res.chunks.length; i++) {
      const spec = res.chunks[i];
      const idx = this.spawnBodyFromSpec(spec);
      const cb = this.bodies[idx];
      const isCollapsed = spec.subKind === 'collapsed-chunk' || spec.subKind === 'collapsed-structural-cluster';
      const dx = spec.x - res.hitX;
      const dy = spec.y - res.hitY;
      const dz = spec.z - res.hitZ;
      const d = Math.hypot(dx, dy, dz) || 1;
      const blast = isCollapsed ? 2.5 + Math.random() * 4 : 10 + Math.random() * 14;
      cb.vx = (dx / d) * blast + impactVx * (isCollapsed ? 0.05 : 0.24) + (Math.random() - 0.5) * (isCollapsed ? 3 : 6);
      cb.vy = (isCollapsed ? -2.5 - Math.random() * 2.5 : 4 + Math.random() * 10) + impactVy * (isCollapsed ? 0.04 : 0.14);
      cb.vz = (dz / d) * blast + impactVz * (isCollapsed ? 0.05 : 0.24) + (Math.random() - 0.5) * (isCollapsed ? 3 : 6);
      cb.vrx = (Math.random() - 0.5) * 5.5;
      cb.vry = (Math.random() - 0.5) * 5.5;
      cb.vrz = (Math.random() - 0.5) * 5.5;
    }
  }

  /** `notice`: how others learn of it. A deer killed in the woods is no police matter, whoever is near. */
  private addChaos(points: number, x: number, z: number, notice: 'none' | 'seen' | 'heard' = 'seen', fire = false): void {
    this.chaosComboTimer = 6.5;
    this.chaosCombo = Math.min(25, this.chaosCombo + 1);
    this.chaosScore += Math.round(points * (1 + (this.chaosCombo - 1) * 0.15));
    if (notice !== 'none' && this.witnessed?.(x, z, notice === 'heard')) this.effects.emergency.report(x, z, points / 700, fire);
  }

  private recordHandVelocity(handIdx: 0 | 1 | 2, pos: THREE.Vector3, dt: number): void {
    const h = this.hands[handIdx];
    const safeDt = Math.max(0.004, dt);
    if (h.historyCount === 0) {
      h.lastX = pos.x;
      h.lastY = pos.y;
      h.lastZ = pos.z;
    }
    const dx = pos.x - h.lastX;
    const dy = pos.y - h.lastY;
    const dz = pos.z - h.lastZ;
    h.lastX = pos.x;
    h.lastY = pos.y;
    h.lastZ = pos.z;

    h.histX[h.historyIdx] = dx;
    h.histY[h.historyIdx] = dy;
    h.histZ[h.historyIdx] = dz;
    h.histDt[h.historyIdx] = safeDt;
    h.historyIdx = (h.historyIdx + 1) % VEL_HISTORY_LEN;
    h.historyCount = Math.min(VEL_HISTORY_LEN, h.historyCount + 1);

    let sx = 0;
    let sy = 0;
    let sz = 0;
    let sDt = 0;
    for (let i = 0; i < h.historyCount; i++) {
      sx += h.histX[i];
      sy += h.histY[i];
      sz += h.histZ[i];
      sDt += h.histDt[i];
    }
    if (sDt > 0.001) {
      h.vx = sx / sDt;
      h.vy = sy / sDt;
      h.vz = sz / sDt;
    }
  }

  /**
   * Attempt to grab an existing dynamic physics body OR hijack an instanced world entity.
   */
  public tryGrab(
    handIdx: 0 | 1 | 2,
    handWorldPos: THREE.Vector3,
    rayDir: THREE.Vector3,
    playerScale: number,
    bridge: GodModeWorldBridge
  ): boolean {
    const slot = this.hands[handIdx];
    if (slot.bodyIdx >= 0) return true;

    const grabRange = Math.max(18, 22 * Math.sqrt(Math.max(1, playerScale)));

    // 1. Check already-active physics bodies first
    let bestBody = -1;
    let bestScore = grabRange;
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (!b.active || b.heldByHand !== -1) continue;
      const dx = b.x - handWorldPos.x;
      const dy = b.y - handWorldPos.y;
      const dz = b.z - handWorldPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > grabRange + b.radius) continue;
      const proj = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
      if (proj < -1.5) continue;
      const perp = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - proj * proj));
      if (perp > 3.5 + proj * 0.22 + b.radius) continue;
      const sc = perp * 1.5 + dist * 0.35;
      if (sc < bestScore) {
        bestScore = sc;
        bestBody = i;
      }
    }

    if (bestBody < 0) {
      // 2. Try ambient Sky/Sea/Emergency entities
      const ambientSpec = this.effects.hijackNearestAmbientEntity(handWorldPos, rayDir, grabRange * 1.5);
      // 3. Try City / Infinite World / Wildlife entities
      const worldSpec = ambientSpec ?? bridge.hijackNearestWorldEntity(handWorldPos, rayDir, grabRange);

      if (worldSpec) {
        bestBody = this.spawnBodyFromSpec(worldSpec);
        if (worldSpec.kind === 'tree') {
          this.audio.playTreeUproot();
          this.effects.spawnWoodSplinters(worldSpec.x, worldSpec.y + 0.6, worldSpec.z, 8);
          this.effects.spawnConcreteDebris(worldSpec.x, worldSpec.y + 0.3, worldSpec.z, 5, 5);
        } else if (worldSpec.kind === 'pedestrian' || worldSpec.kind === 'animal') {
          bridge.triggerCityPanic(worldSpec.x, worldSpec.z, 55);
        }
      } else {
        // 4. Rip a live procedural 3D chunk straight out of ANY building or landmark (Empire State, skyscrapers, houses)!
        const carved = bridge.carveAndGrabBuildingChunk?.(handWorldPos, rayDir, grabRange * 1.45);
        if (!carved) return false;
        bestBody = this.spawnBodyFromSpec(carved.chunk);
        this.bodies[bestBody].carveProbeTimer = 0.45;
        this.effects.spawnConcreteDebris(carved.chunk.x, carved.chunk.y, carved.chunk.z, 12, 10);
        this.effects.spawnGlassShatter(carved.chunk.x, carved.chunk.y, carved.chunk.z, 10);
        this.audio.playMetalCrunch(0.75);
        this.audio.playGlassShatter();
        bridge.triggerCityPanic(carved.chunk.x, carved.chunk.z, 70);
        this.addChaos(85, carved.chunk.x, carved.chunk.z, 'heard');

        // Spawn any newly unsupported upper floors that broke loose!
        for (let ci = 0; ci < carved.collapsedChunks.length; ci++) {
          const cIdx = this.spawnBodyFromSpec(carved.collapsedChunks[ci]);
          const cb = this.bodies[cIdx];
          cb.vx = (Math.random() - 0.5) * 8;
          cb.vy = -1.5 + Math.random() * 3.5;
          cb.vz = (Math.random() - 0.5) * 8;
          cb.vrx = (Math.random() - 0.5) * 4;
          cb.vrz = (Math.random() - 0.5) * 4;
          cb.carveProbeTimer = 0.55;
        }
      }
    }

    const b = this.bodies[bestBody];
    b.heldByHand = handIdx;
    b.sleeping = false;
    b.sleepTimer = 0;
    slot.bodyIdx = bestBody;
    slot.crushHoldTime = 0;
    slot.superCharge = 0;
    const initialDist = Math.hypot(
      b.x - handWorldPos.x,
      b.y - handWorldPos.y,
      b.z - handWorldPos.z
    );
    slot.grabDistance = THREE.MathUtils.clamp(
      initialDist,
      Math.max(2.2, 1.4 * playerScale),
      grabRange * 0.9
    );

    if (handIdx === 0 || handIdx === 1) {
      bridge.pulseHaptic?.(handIdx, 0.55, 45);
    }
    return true;
  }

  public releaseGrab(
    handIdx: 0 | 1 | 2,
    rayDir: THREE.Vector3,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    const slot = this.hands[handIdx];
    if (slot.bodyIdx < 0) return;

    const b = this.bodies[slot.bodyIdx];
    b.heldByHand = -1;
    b.sleeping = false;
    b.sleepTimer = 0;

    // Velocity-tracked realistic throw scaled by Throw Force Multiplier & mass
    const massScale = 1.0 / Math.pow(Math.max(0.6, b.mass), 0.22);
    const force = config.throwForce * massScale;
    const superBoost = 1.0 + slot.superCharge * 2.2;

    let tvx = slot.vx * force * 1.45 * superBoost;
    let tvy = slot.vy * force * 1.35 * superBoost + (slot.superCharge > 0.2 ? 6.0 : 2.0);
    let tvz = slot.vz * force * 1.45 * superBoost;

    // If released on desktop or with minimal hand swing + super-throw charge, launch along aim ray!
    const handSpd = Math.hypot(tvx, tvy, tvz);
    if (handIdx === 2 || slot.superCharge > 0.25 || handSpd < 4.5) {
      const raySpeed = (b.kind === 'planet' ? 240 + slot.superCharge * 180 : 22 + slot.superCharge * 38) * force;
      tvx = tvx * 0.45 + rayDir.x * raySpeed;
      tvy = tvy * 0.45 + rayDir.y * raySpeed + 4.5;
      tvz = tvz * 0.45 + rayDir.z * raySpeed;
    }

    // Clamp max velocity for stable collision tunneling protection
    const maxV = b.kind === 'planet' ? 720 : 135;
    const spd = Math.hypot(tvx, tvy, tvz);
    if (spd > maxV) {
      const k = maxV / spd;
      tvx *= k;
      tvy *= k;
      tvz *= k;
    }

    b.vx = tvx;
    b.vy = tvy;
    b.vz = tvz;
    b.vrx = (Math.random() - 0.5) * 9;
    b.vry = (Math.random() - 0.5) * 9;
    b.vrz = (Math.random() - 0.5) * 9;

    b.canCarve = true;
    this.objectsThrown++;
    this.addChaos(25, b.x, b.z, crime(b));
    if (handIdx === 0 || handIdx === 1) {
      bridge.pulseHaptic?.(handIdx, 0.72, 65);
    }

    slot.bodyIdx = -1;
    slot.crushHoldTime = 0;
    slot.superCharge = 0;
  }

  public reelGrabDistance(handIdx: 0 | 1 | 2, deltaMeters: number, playerScale: number): void {
    const slot = this.hands[handIdx];
    if (slot.bodyIdx < 0) return;
    slot.grabDistance = THREE.MathUtils.clamp(
      slot.grabDistance + deltaMeters,
      Math.max(1.8, 1.2 * playerScale),
      Math.max(60, 42 * playerScale)
    );
  }

  public crushHeldObject(
    handIdx: 0 | 1 | 2,
    dt: number,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    const slot = this.hands[handIdx];
    if (slot.bodyIdx < 0) return;
    const b = this.bodies[slot.bodyIdx];
    if (!b.active) return;

    slot.crushHoldTime += dt;
    slot.superCharge = Math.min(1, slot.superCharge + dt * 1.4);
    b.crushAmount = Math.min(1, b.crushAmount + dt * 2.1);

    if (b.organic) {
      b.sx = b.baseSx * (1 + b.crushAmount * 0.25);
      b.sy = b.baseSy * Math.max(0.28, 1 - b.crushAmount * 0.72);
      b.sz = b.baseSz * (1 + b.crushAmount * 0.25);
      if (b.crushAmount >= 0.85) {
        const gy = bridge.getGroundHeightAt(b.x, b.z);
        this.effects.spawnBloodBurst(b.x, b.y, b.z, config.goreLevel, 1.85, gy);
        this.audio.playWetSplat(1.0);
        if (handIdx === 0 || handIdx === 1) bridge.pulseHaptic?.(handIdx, 0.95, 90);
        this.addChaos(90, b.x, b.z, crime(b));
        bridge.triggerCityPanic(b.x, b.z, 75);
        this.releaseBodySlot(slot.bodyIdx);
        slot.bodyIdx = -1;
        slot.crushHoldTime = 0;
        slot.superCharge = 0;
      }
    } else if (b.kind === 'tree') {
      b.sx = b.baseSx * (1 - b.crushAmount * 0.35);
      if (b.crushAmount >= 0.8) {
        this.effects.spawnWoodSplinters(b.x, b.y, b.z, 22);
        this.audio.playTreeUproot();
        if (handIdx === 0 || handIdx === 1) bridge.pulseHaptic?.(handIdx, 0.85, 75);
        this.addChaos(55, b.x, b.z, 'none');
        this.releaseBodySlot(slot.bodyIdx);
        slot.bodyIdx = -1;
        slot.crushHoldTime = 0;
        slot.superCharge = 0;
      }
    } else if (b.kind === 'building-chunk' || b.kind === 'boulder') {
      // Crush a building chunk or boulder into flying concrete/rock rubble!
      b.sx = b.baseSx * (1 - b.crushAmount * 0.24);
      b.sy = b.baseSy * (1 - b.crushAmount * 0.24);
      b.sz = b.baseSz * (1 - b.crushAmount * 0.24);
      if (b.crushAmount >= 0.8) {
        this.effects.spawnConcreteDebris(b.x, b.y, b.z, 22, 16);
        this.audio.playMetalCrunch(0.95);
        if (handIdx === 0 || handIdx === 1) bridge.pulseHaptic?.(handIdx, 0.9, 80);
        this.addChaos(80, b.x, b.z, crime(b));
        this.releaseBodySlot(slot.bodyIdx);
        slot.bodyIdx = -1;
        slot.crushHoldTime = 0;
        slot.superCharge = 0;
      }
    } else if (b.kind === 'car' || b.kind === 'responder' || b.kind === 'aircraft' || b.kind === 'boat') {
      // Flatten / crumple the chassis & pop wheels off!
      b.sx = b.baseSx * (1 + b.crushAmount * 0.16);
      b.sy = b.baseSy * Math.max(0.36, 1 - b.crushAmount * 0.62);
      b.sz = b.baseSz * (1 - b.crushAmount * 0.2);
      if (!b.crumpled && b.crushAmount > 0.45) {
        b.crumpled = true;
        this.effects.spawnCarWheels(b.x, b.y, b.z, 4);
        this.effects.spawnGlassShatter(b.x, b.y + 0.5, b.z, 10);
        this.audio.playMetalCrunch(1.0);
        this.audio.playGlassShatter();
        if (handIdx === 0 || handIdx === 1) bridge.pulseHaptic?.(handIdx, 0.9, 85);
        this.vehiclesWrecked++;
        this.addChaos(120, b.x, b.z);
      }
    }
  }

  /**
   * Triggers active God Powers (Meteor Strike, Lightning Fingertips, Gravity Well, Shockwave Slam).
   */
  public triggerGodPower(
    power: GodModeConfig['power'],
    handIdx: 0 | 1 | 2,
    origin: THREE.Vector3,
    rayDir: THREE.Vector3,
    holding: boolean,
    justPressed: boolean,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    const aim = this.aimPoint(handIdx, origin, rayDir, bridge);
    const { x: tx, y: ty, z: tz } = aim;
    const inHand = handIdx !== 2;
    const beam = handIdx === 1 ? 1 : 0;
    // On a flat screen the origin is the eye itself: a beam from there would fill the view from inside.
    const from = this._muzzle.copy(origin);
    if (!inHand) {
      const flat = Math.hypot(rayDir.x, rayDir.z) || 1;
      from.addScaledVector(rayDir, 0.9);
      from.x -= (rayDir.z / flat) * 0.42; from.z += (rayDir.x / flat) * 0.42; from.y -= 0.38;
    }

    if (power === 'incursion' && justPressed) bridge.startIncursion?.();
    else if (isCalamity(power)) {
      if (justPressed && this.calamities.start(power, tx, tz, tx - origin.x, tz - origin.z) && inHand) bridge.pulseHaptic?.(handIdx, 1, 220);
    }
    else if (power.startsWith('relic-')) { if (justPressed) bridge.useRelic?.(power, aim); }
    else if (power === 'meteor' && justPressed && this.meteorCooldown <= 0) {
      this.spawnMeteorStrike(tx, ty, tz);
      this.meteorCooldown = 0.55;
      if (inHand) bridge.pulseHaptic?.(handIdx, 0.75, 70);
    } else if (power === 'lightning' && holding) {
      this.effects.setLightningBeam(beam, true, from.x, from.y, from.z, tx, ty, tz);
      this.lightningSoundAccum += 0.016;
      if (this.lightningSoundAccum > 0.16) {
        this.lightningSoundAccum = 0;
        this.audio.playLightningCrack();
        this.applyLightningStrike(tx, ty + 0.5, tz, config, bridge);
        if (inHand) bridge.pulseHaptic?.(handIdx, 0.45, 35);
      }
    } else if ((power === 'laser-beam' || power === 'freeze-ray') && holding) {
      this.beamHeld[beam] = power;
      const now = performance.now() / 1000;
      const draw = power === 'laser-beam' ? 'setLaserBeam' : 'setFreezeBeam';
      this.effects[draw](beam, true, from.x, from.y, from.z, tx, ty, tz, now);
      if (now - this.beamPulseAt[beam] < 0.12) return;
      this.beamPulseAt[beam] = now;
      if (power === 'laser-beam') this.burnAt(tx, ty, tz, rayDir, config, bridge);
      else this.freezeAt(tx, ty, tz, bridge);
      if (inHand) bridge.pulseHaptic?.(handIdx, 0.3, 40);
    } else if (power === 'tornado' && holding) {
      if (this.tornadoLeft <= 0) {
        this.tornadoPos.set(tx, this.surfaceAt(tx, tz, bridge), tz);
        this.audio.playTornadoRoar();
      }
      this.tornadoAim.set(tx, ty, tz);
      this.tornadoLeft = TORNADO_SECONDS;
    } else if (power === 'gravity-well' || power === 'black-hole') {
      if (holding) {
        this.gravityWellActive = true;
        this.blackHoleActive = power === 'black-hole';
        const reach = Math.min(75, aim.distanceTo(origin) * 0.7);
        this.gravityWellPos.copy(origin).addScaledVector(rayDir, reach);
        this.gravityWellPos.y = Math.max(this.gravityWellPos.y, this.surfaceAt(this.gravityWellPos.x, this.gravityWellPos.z, bridge) + 14);
      }
    } else if (power === 'shockwave' && justPressed && this.shockwaveCooldown <= 0) {
      this.detonateShockwave(tx, ty + 0.5, tz, 72, 46, config, bridge);
      this.shockwaveCooldown = 0.85;
      if (inHand) bridge.pulseHaptic?.(handIdx, 1.0, 120);
    }
  }

  /** Where a hand is pointing: the first wall, or the ground, up to 1.5 km out. */
  private aimPoint(handIdx: 0 | 1 | 2, origin: THREE.Vector3, dir: THREE.Vector3, bridge: GodModeWorldBridge): THREE.Vector3 {
    const now = performance.now();
    const aim = this.aims[handIdx];
    // The ring, the beam and the strike all ask within one frame; the wall test is not free.
    if (now - aim.at < 30) return aim.point;
    aim.at = now;
    const reach = 1500;
    let hit = 95;
    aim.onWall = false;
    if (dir.y < 0.2) {
      let near = 0;
      for (let i = 1; i <= 40; i++) {
        const far = reach * (i / 40) ** 2;
        if (origin.y + dir.y * far > this.surfaceAt(origin.x + dir.x * far, origin.z + dir.z * far, bridge)) {
          near = far;
          continue;
        }
        let low = near, high = far;
        for (let k = 0; k < 8; k++) {
          const mid = (low + high) / 2;
          if (origin.y + dir.y * mid > this.surfaceAt(origin.x + dir.x * mid, origin.z + dir.z * mid, bridge)) low = mid;
          else high = mid;
        }
        hit = high;
        break;
      }
    }
    const wall = bridge.wallAlongRay?.(origin, dir, dir.y < 0.2 ? Math.max(hit, 600) : 900);
    if (wall != null && (wall < hit || hit === 95)) {
      hit = wall;
      aim.onWall = true;
    }
    aim.point.copy(origin).addScaledVector(dir, hit);
    return aim.point;
  }

  /** Bodies within reach of a beam's end, after pulling one more out of the world if any stands there. */
  private beamTargets(x: number, y: number, z: number, bridge: GodModeWorldBridge): number[] {
    this._tmpVec2.set(x, y, z);
    const spec = bridge.hijackNearestWorldEntity(this._tmpVec2, null, 3.2);
    if (spec) this.spawnBodyFromSpec(spec);
    const found: number[] = [];
    this.bodies.forEach((b, i) => {
      if (b.active && Math.hypot(b.x - x, b.y - y, b.z - z) < b.radius + 1.8) found.push(i);
    });
    return found;
  }

  private burnAt(x: number, y: number, z: number, dir: THREE.Vector3, config: GodModeConfig, bridge: GodModeWorldBridge): void {
    const gy = bridge.getGroundHeightAt(x, z);
    this.audio.playLaserPulse();
    if (y - gy < 1.5) this.effects.stampScorchDecal(x, gy, z, 1.3);
    const cut = bridge.carveBuildingAtImpact?.(x, y, z, 2.6, dir.x * 8, dir.y * 8, dir.z * 8, 1);
    if (cut?.hit) this.spawnCarvedBuildingChunks(cut, dir.x * 6, 2, dir.z * 6, bridge);
    for (const i of this.beamTargets(x, y, z, bridge)) {
      const b = this.bodies[i];
      b.sleeping = false;
      b.vy += 3;
      b.heat += 0.12;
      if (b.heat < 0.7) continue;
      b.heat = 0;
      this.onHighImpulseImpact(b, 26, config, bridge, false);
    }
  }

  private freezeAt(x: number, y: number, z: number, bridge: GodModeWorldBridge): void {
    this.audio.playFreezeChime();
    for (const i of this.beamTargets(x, y, z, bridge)) {
      const b = this.bodies[i];
      if (b.frozen <= 0) {
        this.effects.spawnIceBurst(b.x, b.y, b.z, 8);
        b.color.lerp(ICE, 0.75);
        this.paintBody(i);
        this.addChaos(40, b.x, b.z, crime(b));
      }
      b.frozen = 12;
      b.vx = b.vy = b.vz = b.vrx = b.vry = b.vrz = 0;
    }
  }

  private stepTornado(dt: number, bridge: GodModeWorldBridge): void {
    if (this.tornadoLeft <= 0) return;
    const before = this.tornadoLeft;
    this.tornadoLeft -= dt;
    const at = this.tornadoPos;
    const dx = this.tornadoAim.x - at.x, dz = this.tornadoAim.z - at.z;
    const far = Math.hypot(dx, dz);
    if (far > 1) {
      const step = Math.min(far, 14 * dt) / far;
      at.x += dx * step;
      at.z += dz * step;
    }
    at.y = this.surfaceAt(at.x, at.z, bridge);
    if (at.y > bridge.getGroundHeightAt(at.x, at.z) && Math.random() < dt * 9) {
      const a = Math.random() * Math.PI * 2;
      bridge.waves.disturb(at.x + Math.cos(a) * 6, at.z + Math.sin(a) * 6, 3, 0.5);
      this.effects.spawnWaterSplash(at.x + Math.cos(a) * 6, at.y, at.z + Math.sin(a) * 6, 1.6);
    }
    if (Math.floor(before * 4) !== Math.floor(this.tornadoLeft * 4)) {
      this._tmpVec2.set(at.x, at.y + 2, at.z);
      const spec = bridge.hijackNearestWorldEntity(this._tmpVec2, null, 34);
      if (spec) this.spawnBodyFromSpec(spec);
      bridge.triggerCityPanic(at.x, at.z, 90);
      // It picks buildings apart a room or two at a time, at whatever height it brushes them.
      const a = Math.random() * Math.PI * 2, up = Math.random() * 70, reach = 5 + up * 0.18;
      const torn = bridge.carveBuildingAtImpact?.(at.x + Math.cos(a) * reach, at.y + 3 + up, at.z + Math.sin(a) * reach, 3, -Math.sin(a) * 8, 4, Math.cos(a) * 8, 2);
      if (torn?.hit) this.spawnCarvedBuildingChunks(torn, -Math.sin(a) * 60, 40, Math.cos(a) * 60, bridge);
    }
    for (const b of this.bodies) {
      if (!b.active || b.heldByHand !== -1 || b.kind === 'planet') continue;
      const x = at.x - b.x, z = at.z - b.z;
      const d = Math.hypot(x, z) || 1;
      const height = b.y - at.y;
      if (d > 60 || height > 95) continue;
      const pull = (1 - d / 60) * dt;
      b.sleeping = false;
      b.vx += ((x / d) * 60 - (z / d) * 95) * pull;
      b.vz += ((z / d) * 60 + (x / d) * 95) * pull;
      // Lift beats gravity near the funnel and fades with height, so things circle instead of leaving.
      b.vy += (60 * (1 - height / 80)) * pull;
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 38) {
        b.vx *= 38 / speed;
        b.vz *= 38 / speed;
      }
    }
  }

  /** The first thing under the sky: ground, or the water over it. */
  private surfaceAt(x: number, z: number, bridge: GodModeWorldBridge): number {
    const water = bridge.getWaterState(), ground = bridge.getGroundHeightAt(x, z);
    return water.hasWater ? Math.max(ground, water.waterLevel) : ground;
  }

  /** Archimedes and drag for a body over water: light things ride the waves, heavy ones go down. */
  private stepInWater(b: DynamicBody, dt: number, level: number, bridge: GodModeWorldBridge): void {
    const { waves } = bridge;
    const surface = level + waves.heightAt(b.x, b.z), half = Math.max(0.12, b.halfHeight);
    const sunk = THREE.MathUtils.clamp((surface - b.y + half) / (2 * half), 0, 1);
    if (sunk <= 0) {
      if (b.y - half > surface + 0.4) b.inWater = false;
      return;
    }
    const hollow = b.kind === 'car' || b.kind === 'aircraft' || b.kind === 'responder' || b.kind === 'train';
    if (hollow) b.soaked += dt * sunk;
    const density = hollow ? THREE.MathUtils.lerp(0.62, 1.9, Math.min(1, b.soaked / 24)) : b.organic ? 0.96 : (WATER_DENSITY[b.kind] ?? 2.2);
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    if (!b.inWater) {
      b.inWater = true;
      const flat = Math.hypot(b.vx, b.vz);
      // Thrown low and fast, a stone skips.
      if (density > 1 && b.radius < 2.5 && flat > 14 && -b.vy < flat * 0.32) {
        b.vy = Math.max(2.5, -b.vy * 0.62);
        b.vx *= 0.78;
        b.vz *= 0.78;
        b.y = surface + half;
        this.hitWater(b.x, b.z, b.radius * 0.6, speed * 0.4, 1, bridge);
        return;
      }
      if (b.vy < -2.5) this.hitWater(b.x, b.z, Math.min(b.radius, (b.sx + b.sz) / 3), speed, density, bridge);
    }
    b.vy += (gravityOf(b) * sunk * dt) / density;
    if (density < 1 && waves.active) {
      // Afloat, things slide down the faces of passing waves.
      b.vx -= (waves.heightAt(b.x + 1, b.z) - waves.heightAt(b.x - 1, b.z)) * 10.75 * sunk * dt;
      b.vz -= (waves.heightAt(b.x, b.z + 1) - waves.heightAt(b.x, b.z - 1)) * 10.75 * sunk * dt;
    }
    // Quadratic drag, solved implicitly so that a fast entry cannot overshoot.
    const kept = 1 / (1 + ((speed * sunk) / (density * 4 * half) + 0.9 * sunk) * dt);
    b.vx *= kept;
    b.vy *= kept;
    b.vz *= kept;
    const spin = Math.exp(-2.4 * sunk * dt);
    b.vrx *= spin;
    b.vry *= spin;
    b.vrz *= spin;
    if (density < 1 && !b.organic) {
      const upright = 1 - Math.exp(-dt * 1.4 * sunk), full = Math.PI * 2;
      b.rx += (Math.round(b.rx / full) * full - b.rx) * upright;
      b.rz += (Math.round(b.rz / full) * full - b.rz) * upright;
    }
  }

  /** Opens the surface where something strikes it, with spray and sound to match. */
  private hitWater(x: number, z: number, radius: number, speed: number, density: number, bridge: GodModeWorldBridge): number {
    const cavity = bridge.waves.strike(x, z, radius, speed, density);
    if (cavity > 0.7) this.effects.spawnWaterSplash(x, bridge.getWaterState().waterLevel, z, cavity);
    if (cavity > 1.1) this.audio.playSplash(cavity);
    return cavity;
  }

  private readonly wellWas = new THREE.Vector3();
  private wellAppetite = 0;
  private get wellSize(): number { return 1 + Math.min(0.5, this.gravityWellAge * 0.2) + this.swallowed * 0.015; }
  /** Everything loose falls round the well in a spiral that tightens as it nears, wherever the hand carries it. */
  private stepWell(dt: number, bridge: GodModeWorldBridge): void {
    this.effects.pull = this.gravityWellActive ? this.gravityWellPos : null;
    if (!this.gravityWellActive) return;
    const { gravityWellPos: at, blackHoleActive: hole, wellWas: was } = this;
    const reach = hole ? 165 : 85, before = this.gravityWellAge;
    if (before === 0) was.copy(at);
    const hx = (at.x - was.x) / dt, hy = (at.y - was.y) / dt, hz = (at.z - was.z) / dt;
    was.copy(at);
    this.gravityWellAge += dt;
    this.wellAppetite += dt * (hole ? Math.min(18, 7 + this.gravityWellAge * 4) : 6);
    let loose = 0;
    for (const b of this.bodies) if (b.active) loose++;
    for (let n = 0; n < 2 && this.wellAppetite >= 1; n++) {
      this.wellAppetite--;
      if (loose + n > 130) continue;
      const spec = bridge.hijackNearestWorldEntity(at, null, hole ? 110 : 58);
      if (!spec) break;
      this.spawnBodyFromSpec(spec);
    }
    this.wellAppetite = Math.min(this.wellAppetite, 2);
    if (hole && Math.floor(this.gravityWellAge * 4) !== Math.floor(before * 4)) this.tearTowardWell(bridge);

    this.bodies.forEach((b, i) => {
      if (!b.active || b.heldByHand !== -1) return;
      const dx = at.x - b.x, dy = at.y - b.y, dz = at.z - b.z, dist = Math.hypot(dx, dy, dz) || 1;
      if (dist > reach) return;
      b.sleeping = false;
      b.sleepTimer = 0;
      if (hole && dist < 5.4 * this.wellSize) {
        // Gone, and the hole is the heavier for it.
        this.swallowed = Math.min(40, this.swallowed + Math.cbrt(b.mass));
        this.effects.flash(at.x, at.y, at.z, 160, '#a8c8ff', 160);
        this.releaseBodySlot(i);
        return;
      }
      const flat = Math.hypot(dx, dz) || 1, near = 1 - dist / reach;
      const round = Math.min(44, (hole ? 230 : 110) / Math.sqrt(dist + 6)) * Math.min(1, flat / 5), inward = hole ? 5 + 13 * Math.min(1, dist / 45) : 14 * Math.min(1, dist / 14);
      // What it takes to keep a body turning, or the spin would hold it off for good.
      const turn = (round * round * dt) / dist;
      const grip = 1 - Math.exp(-dt * (0.9 + 4.5 * near * near)), follow = near * near;
      b.vx += ((dx / dist) * inward - (dz / flat) * round + hx * follow - b.vx) * grip + (dx / dist) * turn;
      b.vy += ((dy / dist) * inward * 1.5 + hy * follow - b.vy) * grip + gravityOf(b) * dt * Math.min(1, near * 2.5);
      b.vz += ((dz / dist) * inward + (dx / flat) * round + hz * follow - b.vz) * grip + (dz / dist) * turn;
    });
  }

  /** Pulls a bite out of a building in reach, on the side that faces the hole. */
  private tearTowardWell(bridge: GodModeWorldBridge): void {
    const { x, y, z } = this.gravityWellPos, bounds = bridge.getBuildingBounds();
    bridge.triggerCityPanic(x, z, 120);
    let px = x, py = y, pz = z, best = 75;
    for (const block of bounds ? this.blocksNear(bounds, x - bounds.originX, z - bounds.originZ, 0) : NO_BLOCKS) {
      const half = Math.max(block.width, block.depth) / 2, ox = bounds!.originX + block.x, oz = bounds!.originZ + block.z;
      const fx = THREE.MathUtils.clamp(x, ox - half, ox + half), fz = THREE.MathUtils.clamp(z, oz - half, oz + half);
      const far = Math.hypot(fx - x, fz - z) * (0.4 + Math.random());
      if (far >= best) continue;
      best = far;
      px = fx + (Math.random() - 0.5) * half;
      pz = fz + (Math.random() - 0.5) * half;
      py = THREE.MathUtils.clamp(y + (Math.random() - 0.5) * 36, 3, block.height - 1);
    }
    const torn = bridge.carveBuildingAtImpact?.(px, py, pz, 7, 0, 0, 0, 5);
    if (!torn?.hit) return;
    const dx = x - torn.hitX, dy = y - torn.hitY, dz = z - torn.hitZ, d = Math.hypot(dx, dy, dz) || 1;
    this.spawnCarvedBuildingChunks(torn, (dx / d) * 90, (dy / d) * 90, (dz / d) * 90, bridge);
  }

  public releaseGravityWell(config: GodModeConfig, bridge: GodModeWorldBridge): void {
    if (!this.gravityWellActive) return;
    this.gravityWellActive = false;
    this.effects.setGravityWellVisual(false);
    // Violent outward release detonation!
    this.detonateShockwave(
      this.gravityWellPos.x,
      this.gravityWellPos.y,
      this.gravityWellPos.z,
      this.blackHoleActive ? 118 : 68,
      this.blackHoleActive ? 92 : 54,
      config,
      bridge
    );
    this.gravityWellAge = 0;
    this.swallowed = 0;
    this.blackHoleActive = false;
  }

  public spawnMeteorStrike(targetX: number, targetY: number, targetZ: number): void {
    for (let i = 0; i < METEOR_POOL_MAX; i++) {
      const m = this.meteors[i];
      if (!m.active) {
        m.active = true;
        m.x = targetX + (Math.random() - 0.5) * 90;
        m.y = targetY + 185 + Math.random() * 55;
        m.z = targetZ + (Math.random() - 0.5) * 90;
        const dx = targetX - m.x;
        const dy = targetY - m.y;
        const dz = targetZ - m.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        const spd = 135;
        m.vx = (dx / len) * spd;
        m.vy = (dy / len) * spd;
        m.vz = (dz / len) * spd;
        m.radius = 4.2 + Math.random() * 2.4;
        m.age = 0;
        this.audio.near(targetX, targetY, targetZ).playIncoming(len / spd);
        return;
      }
    }
  }

  private readonly _muzzle = new THREE.Vector3();
  private readonly blasts: Blast[] = [];
  private readonly viewer = new THREE.Vector3();
  /** Real seconds for which time is stretched after a big hit nearby. */
  private hitch = 0;
  private readonly _tint = new THREE.Color();
  private readonly _tint3 = new THREE.Vector3();
  private swallowed = 0;

  /** Shakes both hands by how close something was. */
  private rumble(x: number, y: number, z: number, strength: number, ms: number, bridge: GodModeWorldBridge): void {
    const felt = strength * Math.exp(-Math.hypot(x - this.viewer.x, y - this.viewer.y, z - this.viewer.z) / 110);
    if (felt < 0.06) return;
    bridge.pulseHaptic?.(0, felt, ms);
    bridge.pulseHaptic?.(1, felt, ms);
  }

  private wakeNear(x: number, y: number, z: number, radius: number): void {
    for (const b of this.bodies) if (b.active && b.sleeping && Math.hypot(b.x - x, b.y - y, b.z - z) < radius) {
      b.sleeping = false;
      b.sleepTimer = 0;
    }
  }

  /** What a falling building does to the street: noise, dust, wreckage, and whoever was underneath. */
  private onCollapse(event: CollapseEvent, config: GodModeConfig, bridge: GodModeWorldBridge): void {
    const { x, y, z, width, depth, volume } = event, gy = bridge.getGroundHeightAt(x, z), across = Math.max(width, depth), { puffs } = this.effects;
    if (event.kind === 'crack') {
      this.audio.near(x, y, z).playCreak();
      for (const side of [-1, 1]) puffs.linger('dust', x + side * width * 0.4, y, z + side * depth * 0.4, across * 0.3, 1.4);
      this.rumble(x, y, z, 0.35, 160, bridge);
      bridge.triggerCityPanic(x, z, 110);
      return;
    }
    if (event.kind === 'rest') {
      puffs.skirt(x, gy, z, across * 0.5, 22, 20);
      puffs.linger('dust', x, gy + 4, z, across * 0.6, 14);
      puffs.linger('smoke', x + width * 0.2, gy + 5, z - depth * 0.2, across * 0.22, 26);
      this.audio.near(x, gy, z).playCollapse(1);
      this.rumble(x, gy, z, 1, 420, bridge);
      this.addChaos(300, x, z, 'heard', true);
      return;
    }
    const near = y - gy < 14, share = Math.min(1, volume / 1500);
    this.audio.near(x, y, z).playCollapse(0.4 + share * 0.6);
    this.rumble(x, y, z, 0.35 + share * 0.5, 130, bridge);
    if (near) puffs.skirt(x, gy, z, across * 0.45, 15 + event.speed * 0.5, 6);
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2;
      puffs.add({
        x: x + Math.cos(a) * width * 0.52, y, z: z + Math.sin(a) * depth * 0.52, vx: Math.cos(a) * 9, vy: -event.speed * 0.25, vz: Math.sin(a) * 9,
        size: 3 + across * 0.13, grow: 1.8, life: 3 + Math.random() * 2, alpha: 0.6, color: '#b8a797', gravity: 0.6, drag: 1,
      });
    }
    const flung = Math.min(4, Math.ceil(volume / 500));
    for (let i = 0; i < flung; i++) {
      const a = Math.random() * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), size = Math.min(4.5, 0.9 * (Math.random() + 1e-3) ** -0.45), flat = 0.22 + Math.random() * 0.5;
      const b = this.bodies[this.spawnBodyFromSpec({
        kind: 'building-chunk', label: `${event.label} Chunk`, x: x + c * width * 0.55, y: y + 1, z: z + s * depth * 0.55, yaw: a,
        scaleX: size, scaleY: size * flat, scaleZ: size * (0.6 + Math.random() * 0.6), colorHex: event.colorHex, mass: size ** 3 * flat * 2, organic: false, subKind: 'collapsed-chunk',
      })];
      b.color.lerp(this._tint.set('#a39d92'), 0.6);
      this.paintBody(this.bodies.indexOf(b));
      const out = 3 + Math.random() * 7;
      Object.assign(b, { vx: c * out, vy: -event.speed * 0.4, vz: s * out, vrx: (Math.random() - 0.5) * 5, vrz: (Math.random() - 0.5) * 5 });
    }
    this.effects.spawnConcreteDebris(x + (Math.random() - 0.5) * width, y, z + (Math.random() - 0.5) * depth, 10, 10, event.colorHex);
    // One person a storey at most is caught; bodies already loose under it are crushed.
    this._tmpVec2.set(x, gy + 1, z);
    const caught = near ? bridge.hijackNearestWorldEntity(this._tmpVec2, null, across * 0.62) : null;
    if (caught) this.spawnBodyFromSpec(caught);
    for (const b of this.bodies) {
      if (!b.active || !b.organic || b.y > y + 2 || !near || Math.abs(b.x - x) > width * 0.62 || Math.abs(b.z - z) > depth * 0.62) continue;
      this.onHighImpulseImpact(b, 20, config, bridge);
      b.vx += (b.x - x) * 0.4;
      b.vz += (b.z - z) * 0.4;
    }
    this.wakeNear(x, y, z, across);
  }

  /** The front of each blast moves outward, slowing, and strikes things as it gets to them. */
  private stepBlasts(dt: number, bridge: GodModeWorldBridge): void {
    for (let k = this.blasts.length - 1; k >= 0; k--) {
      const blast = this.blasts[k], { x, y, z, radius } = blast, seconds = radius / 130;
      blast.age += dt;
      const front = radius * Math.min(1, blast.age / seconds) ** 0.4;
      let rays = 2;
      for (const b of this.bodies) {
        if (!b.active || b.heldByHand !== -1) continue;
        const dx = b.x - x, dy = b.y - y, dz = b.z - z, d = Math.hypot(dx, dy, dz) || 1;
        if (d > front || d <= blast.reached) continue;
        let push = (blast.impulse * (1 - d / radius) ** 1.3) / Math.max(0.7, b.mass) ** 0.35;
        // A wall in between takes most of it.
        if (d > 12 && rays-- > 0 && bridge.wallAlongRay) {
          const wall = bridge.wallAlongRay(this._tmpVec2.set(x, y + 1.5, z), this._tint3.set(dx / d, dy / d, dz / d), d);
          if (wall !== null && wall < d - 2) push *= 0.25;
        }
        b.sleeping = false;
        b.sleepTimer = 0;
        b.vx += (dx / d) * push;
        b.vy += Math.max(0.35, dy / d + 0.45) * push;
        b.vz += (dz / d) * push;
        b.vrx += (Math.random() - 0.5) * push * 0.4;
        b.vrz += (Math.random() - 0.5) * push * 0.4;
      }
      blast.reached = front;
      if (blast.age >= seconds) this.blasts.splice(k, 1);
    }
  }

  public detonateShockwave(
    x: number,
    y: number,
    z: number,
    radius: number,
    impulse: number,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    const gy = bridge.getGroundHeightAt(x, z);
    const water = bridge.getWaterState();
    if (water.hasWater && gy < water.waterLevel - 0.4 && y < water.waterLevel + 4) {
      // Water takes the blow: a cavity, a column and rings instead of dust and a crater.
      this.hitWater(x, z, radius * 0.07, impulse * 1.6, 2, bridge);
      this.audio.playExplosion(0.8);
      this.shove(x, water.waterLevel - 2, z, radius, impulse * 0.7);
      bridge.triggerCityPanic(x, z, radius * 1.6);
      return;
    }
    this.effects.spawnExplosion(x, y, z, Math.min(3.2, radius / 26), gy);
    if (y - gy < 8) this.effects.puffs.skirt(x, gy, z, 5, radius * 0.55, 16);
    this.audio.near(x, y, z).playShockwaveSlam();
    this.audio.near(x, y, z).playExplosion(1.1);
    this.rumble(x, y, z, Math.min(1, radius / 60), 260, bridge);
    if (radius > 40 && Math.hypot(x - this.viewer.x, z - this.viewer.z) < 260) this.hitch = 0.3;
    bridge.triggerCityPanic(x, z, radius * 1.6);
    this.addChaos(220, x, z, 'heard', true);
    // Only a blast near the ground digs into it.
    if (y - gy < 8) bridge.damageTerrainAt?.(x, z, Math.max(5, radius * 0.2), Math.max(1.4, radius * 0.075));

    // Procedurally carve huge jagged cavities out of any nearby buildings/landmarks!
    if (bridge.carveBuildingAtImpact) {
      const carveRes = bridge.carveBuildingAtImpact(
        x,
        Math.max(y, gy + 4.0),
        z,
        Math.max(10, radius * 0.42),
        0,
        -12,
        0,
        8
      );
      if (carveRes.hit) {
        this.spawnCarvedBuildingChunks(carveRes, 0, 12, 0, bridge);
      }
    }

    // Hijack a few nearby world entities into dynamic flying bodies!
    this._tmpVec.set(x, y + 1.5, z);
    for (let k = 0; k < 5; k++) {
      const spec = bridge.hijackNearestWorldEntity(this._tmpVec, null, Math.min(48, radius * 0.65));
      if (!spec) break;
      const bIdx = this.spawnBodyFromSpec(spec);
      const b = this.bodies[bIdx];
      // The front itself throws it, when it arrives.
      if (b.organic && config.goreLevel !== 'off') {
        this.effects.spawnBloodBurst(b.x, b.y, b.z, config.goreLevel, 1.1, gy, b.vx, b.vy, b.vz);
        b.bloodied = true;
      }
    }

    this.blasts.push({ x, y, z, radius, impulse, age: 0, reached: -1 });
  }

  /** Throws every loose body away from a blast. */
  private shove(x: number, y: number, z: number, radius: number, impulse: number): void {
    const rSq = radius * radius;
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (!b.active || b.heldByHand !== -1) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      const dz = b.z - z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > rSq) continue;
      const d = Math.sqrt(dSq) || 1;
      const falloff = Math.max(0.2, 1 - d / radius);
      const k = (impulse * falloff) / Math.pow(Math.max(0.7, b.mass), 0.35);
      b.sleeping = false;
      b.sleepTimer = 0;
      b.vx += (dx / d) * k;
      b.vy += Math.max(0.45, dy / d + 0.55) * k;
      b.vz += (dz / d) * k;
      b.vrx += (Math.random() - 0.5) * 10;
      b.vrz += (Math.random() - 0.5) * 10;
    }
  }

  public updateHandPose(
    handIdx: 0 | 1 | 2,
    handWorldPos: THREE.Vector3,
    rayDir: THREE.Vector3,
    rawDt: number
  ): void {
    this.recordHandVelocity(handIdx, handWorldPos, rawDt);
    const slot = this.hands[handIdx];
    if (slot.bodyIdx < 0) return;

    const b = this.bodies[slot.bodyIdx];
    if (!b.active) {
      slot.bodyIdx = -1;
      return;
    }
    const tx = handWorldPos.x + rayDir.x * slot.grabDistance;
    const ty = handWorldPos.y + rayDir.y * slot.grabDistance;
    const tz = handWorldPos.z + rayDir.z * slot.grabDistance;

    // Silky spring pull to hand position
    const lerpT = Math.min(1, rawDt * 22);
    b.x += (tx - b.x) * lerpT;
    b.y += (ty - b.y) * lerpT;
    b.z += (tz - b.z) * lerpT;
    b.vx = slot.vx;
    b.vy = slot.vy;
    b.vz = slot.vz;
    b.sleeping = false;
    b.sleepTimer = 0;

    // Animate panicked dangling / flailing while held!
    if (b.ragdollIdx >= 0) {
      this.ragdolls[b.ragdollIdx].flailPhase += rawDt * 18;
      this.ragdolls[b.ragdollIdx].limbSpread = 0.85;
    }
  }

  public updateTargetHighlight(
    handIdx: 1 | 2,
    active: boolean,
    origin: THREE.Vector3,
    rayDir: THREE.Vector3,
    bridge: GodModeWorldBridge,
    elapsed: number
  ): void {
    if (!active) {
      this.targetRingMesh.visible = false;
      return;
    }
    const aim = this.aimPoint(handIdx, origin, rayDir, bridge);
    this.targetRingMesh.visible = true;
    this.targetRingMesh.position.copy(aim);
    // Flat on the ground, facing the hand on a wall, and about as large to the eye near or far.
    if (this.aims[handIdx].onWall) {
      this.targetRingMesh.position.addScaledVector(rayDir, -0.3);
      this.targetRingMesh.quaternion.setFromUnitVectors(this.targetRingMesh.up, this._aimBack.copy(rayDir).negate());
    } else {
      this.targetRingMesh.position.y += 0.14;
      this.targetRingMesh.quaternion.identity();
    }
    const s = THREE.MathUtils.clamp(origin.distanceTo(aim) * 0.035, 0.12, 4) * (1 + Math.sin(elapsed * 6) * 0.08);
    this.targetRingMesh.scale.set(s, 1, s);
  }

  /** A bleeding body leaves a smear while it slides and a spreading pool where it stops. */
  private trailBlood(b: DynamicBody, dt: number, goreLevel: 'arcade' | 'max', bridge: GodModeWorldBridge): void {
    const speed = Math.hypot(b.vx, b.vz);
    const gy = bridge.getGroundHeightAt(b.x, b.z);
    b.trail = (b.trail ?? 0) + speed * dt;
    if (speed > 0.9) {
      if (b.trail < 0.75) return;
      b.trail = 0;
      this.effects.stampBloodDecal(b.x, gy, b.z, goreLevel === 'max' ? 0.95 : 0.6, 0, 1, 0, 'smear', b.vx, 0, b.vz, 1.7);
    } else {
      b.bloodied = false;
      this.effects.stampBloodDecal(b.x, gy, b.z, goreLevel === 'max' ? 2.3 : 1.4, 0, 1, 0, 'pool');
    }
  }

  private onHighImpulseImpact(
    b: DynamicBody,
    impactSpeed: number,
    config: GodModeConfig,
    bridge: GodModeWorldBridge,
    hitBuilding = false
  ): void {
    // Pieces of one break rub against each other as they part; that is not an impact.
    if (b.kind === 'building-chunk' && b.age < 0.25) return;
    const gy = bridge.getGroundHeightAt(b.x, b.z);
    this.audio.near(b.x, b.y, b.z);
    if (b.frozen > 0 && impactSpeed > 8) {
      this.effects.spawnIceBurst(b.x, b.y, b.z, 26);
      this.audio.playGlassShatter();
      this.addChaos(120, b.x, b.z, crime(b));
      this.releaseBodySlot(this.bodies.indexOf(b));
      return;
    }
    if (b.organic) {
      if (impactSpeed > 9) {
        this.effects.spawnBloodBurst(
          b.x,
          b.y,
          b.z,
          config.goreLevel,
          Math.min(2.2, impactSpeed / 16),
          gy,
          b.vx,
          b.vy,
          b.vz
        );
        b.bloodied = true;
        this.audio.playWetSplat(Math.min(1, impactSpeed / 22));
        this.addChaos(45, b.x, b.z, crime(b));
      }
      return;
    }

    if (b.kind === 'tree' && impactSpeed > 14) {
      this.effects.spawnWoodSplinters(b.x, b.y, b.z, 18);
      this.audio.playTreeUproot();
      this.addChaos(55, b.x, b.z, 'none');
      if (impactSpeed > 26) {
        this.releaseBodySlot(this.bodies.indexOf(b));
      }
      return;
    }

    if (
      (b.kind === 'car' || b.kind === 'responder' || b.kind === 'aircraft' || b.kind === 'boat') &&
      impactSpeed > 15
    ) {
      if (!b.crumpled) {
        b.crumpled = true;
        b.sy *= 0.68;
        b.sz *= 0.86;
        this.effects.spawnCarWheels(b.x, b.y, b.z, 4);
        this.effects.spawnGlassShatter(b.x, b.y + 0.6, b.z, 12);
        this.audio.playMetalCrunch(Math.min(1, impactSpeed / 25));
        this.vehiclesWrecked++;
        this.addChaos(110, b.x, b.z);
      }
      if (!b.exploded && impactSpeed > 22) {
        b.exploded = true;
        this.effects.spawnExplosion(b.x, b.y, b.z, b.kind === 'aircraft' || b.kind === 'boat' ? 2.1 : 1.35, gy);
        this.audio.playExplosion(1.0);
        bridge.triggerCityPanic(b.x, b.z, 85);
        this.addChaos(180, b.x, b.z, 'heard', true);
      }
    }

    if ((b.kind === 'building-chunk' || b.kind === 'boulder') && impactSpeed > 11) {
      const size = Math.cbrt(b.sx * b.sy * b.sz);
      this.effects.spawnConcreteDebris(b.x, b.y - b.halfHeight, b.z, 5 + Math.round(size * 4), 5 + impactSpeed * 0.2, b.color);
      if (size > 0.8) this.effects.puffs.skirt(b.x, b.y - b.halfHeight, b.z, size * 0.5, 4 + size * 1.5, 2);
      this.audio.playConcrete(Math.min(1, size * 0.35 + impactSpeed / 80));
      this.rumble(b.x, b.y, b.z, Math.min(0.7, size * 0.2), 60, bridge);
      this.addChaos(70, b.x, b.z, crime(b));
      // Fracture large chunks into smaller rubble pieces on violent slam!
      if (impactSpeed > 24 && Math.cbrt(b.sx * b.sy * b.sz) > 1.6) {
        const halfSx = b.sx * 0.52;
        const halfSy = b.sy * 0.52;
        const halfSz = b.sz * 0.52;
        const hex = '#' + b.color.getHexString();
        const originX = b.x;
        const originY = b.y;
        const originZ = b.z;
        const parentKind = b.kind;
        const parentMass = b.mass;
        this.releaseBodySlot(this.bodies.indexOf(b));
        for (let k = 0; k < 2; k++) {
          const sIdx = this.spawnBodyFromSpec({
            kind: parentKind,
            label: parentKind === 'boulder' ? 'Rock Shard' : 'Concrete Slab',
            x: originX + (k === 0 ? -halfSx * 0.45 : halfSx * 0.45),
            y: originY + 0.6,
            z: originZ + (Math.random() - 0.5) * halfSz * 0.5,
            yaw: Math.random() * Math.PI,
            scaleX: halfSx,
            scaleY: halfSy,
            scaleZ: halfSz,
            colorHex: hex,
            mass: Math.max(1.2, parentMass * 0.42),
            organic: false,
            subKind: 'fractured-shard',
          });
          const sb = this.bodies[sIdx];
          sb.vx = (Math.random() - 0.5) * 14;
          sb.vy = 5 + Math.random() * 8;
          sb.vz = (Math.random() - 0.5) * 14;
          sb.vrx = (Math.random() - 0.5) * 8;
          sb.vrz = (Math.random() - 0.5) * 8;
          sb.canCarve = false;
        }
        return;
      }
    }

    if (hitBuilding && impactSpeed > 12 && b.canCarve) {
      // Localized structural facade damage: concrete rubble + shattering windows + dust + scorch!
      this.effects.spawnConcreteDebris(b.x, b.y, b.z, 14, 14);
      this.effects.spawnGlassShatter(b.x, b.y + 1.5, b.z, 18);
      if (b.y - gy < 6) this.effects.stampScorchDecal(b.x, gy, b.z, 4.2);
      this.audio.playGlassShatter();
      this.audio.near(b.x, b.y, b.z).playConcrete(0.6);
      bridge.triggerCityPanic(b.x, b.z, 70);
      this.addChaos(140, b.x, b.z, 'heard');
    }
  }

  private stepPhysicsFixed(
    dt: number,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    const water = bridge.getWaterState();
    const bBounds = bridge.getBuildingBounds();

    this.stepTornado(dt, bridge);
    this.stepBlasts(dt, bridge);

    this.stepWell(dt, bridge);

    // 2. Step meteors
    let meteorsDirty = false;
    for (let i = 0; i < METEOR_POOL_MAX; i++) {
      const m = this.meteors[i];
      if (!m.active) continue;
      meteorsDirty = true;
      m.age += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      if (Math.floor(m.age * 30) !== Math.floor((m.age - dt) * 30)) this.effects.spawnMeteorTrail(m.x, m.y, m.z, m.radius);
      if (Math.floor(m.age * 12) !== Math.floor((m.age - dt) * 12)) {
        // Its light and its rumble arrive before it does.
        this.effects.flash(m.x, m.y, m.z, 90 + m.age * 160, '#ffb066', 420);
        this.rumble(m.x, m.y, m.z, 0.15 + m.age * 0.25, 70, bridge);
      }

      // Check if blazing meteor strikes a tall skyscraper/landmark mid-air!
      let meteorHitBuilding = false;
      if (m.age > 0.12 && bridge.carveBuildingAtImpact && Math.floor(m.age * 16) !== Math.floor((m.age - dt) * 16)) {
        const mCarve = bridge.carveBuildingAtImpact(
          m.x,
          m.y,
          m.z,
          m.radius * 2.8,
          m.vx,
          m.vy,
          m.vz,
          8
        );
        if (mCarve.hit) {
          meteorHitBuilding = true;
          this.spawnCarvedBuildingChunks(mCarve, m.vx * 0.25, m.vy * 0.25, m.vz * 0.25, bridge);
        }
      }

      const hitPlanet = bridge.damagePlanetAt?.(
        m.x, m.y, m.z, m.radius, Math.floor(m.age * 1000 + m.x * 13 + m.z * 7)
      ) ?? false;
      if (hitPlanet) {
        m.active = false;
        this.meteorInst.setMatrixAt(i, this._zeroMatrix);
        this.effects.spawnExplosion(m.x, m.y, m.z, Math.min(3.2, m.radius / 5), m.y - m.radius);
        this.audio.playExplosion(1.2);
        this.addChaos(240, m.x, m.z, 'none');
        continue;
      }

      const gy = bridge.getGroundHeightAt(m.x, m.z);
      if (!meteorHitBuilding && water.hasWater && m.y <= water.waterLevel && gy < water.waterLevel - 0.4) {
        m.active = false;
        this.meteorInst.setMatrixAt(i, this._zeroMatrix);
        const cavity = this.hitWater(m.x, m.z, m.radius, Math.hypot(m.vx, m.vy, m.vz), 3, bridge);
        this.audio.playExplosion(0.9);
        this.shove(m.x, water.waterLevel - 3, m.z, cavity * 2.2, 30);
        bridge.triggerCityPanic(m.x, m.z, cavity * 5);
        this.addChaos(120, m.x, m.z, 'heard');
        continue;
      }
      if (meteorHitBuilding || m.y <= gy + m.radius * 0.5 || m.age > 6.5) {
        m.active = false;
        this.meteorInst.setMatrixAt(i, this._zeroMatrix);
        const strength = (m.radius / 5.4) ** 0.9;
        this.detonateShockwave(m.x, Math.max(m.y, gy + 0.5), m.z, 62 * strength, 52 * strength, config, bridge);
        continue;
      }

      this._dummy.position.set(m.x, m.y, m.z);
      this._dummy.rotation.set(m.age * 4, m.age * 3, m.age * 2);
      this._dummy.scale.setScalar(m.radius);
      this._dummy.updateMatrix();
      this.meteorInst.setMatrixAt(i, this._dummy.matrix);
    }
    if (meteorsDirty) this.meteorInst.instanceMatrix.needsUpdate = true;

    // Falling rubble breaks more rubble loose: one breach a step keeps a whole street coming down within the frame.
    let breaches = 1;
    // 3. Integrate rigid bodies + terrain/water/procedural-building collisions
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.carveProbeTimer > 0) b.carveProbeTimer = Math.max(0, b.carveProbeTimer - dt);
      b.last.set([b.x, b.y, b.z, b.rx, b.ry, b.rz]);
      const supported = b.supported;
      b.supported = false;
      if (b.frozen > 0) b.frozen -= dt;
      if (b.heldByHand !== -1 || b.sleeping) continue;

      // Gravity
      if (b.kind !== 'planet') b.vy -= gravityOf(b) * dt;

      // Air drag
      const drag = b.kind === 'planet' ? 1.0 : Math.pow(0.992, dt * 60);
      b.vx *= drag;
      b.vy *= drag;
      b.vz *= drag;

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (
        b.carveProbeTimer <= 0 &&
        bridge.damagePlanetAt?.(b.x, b.y, b.z, b.radius, Math.floor(b.age * 1000 + b.x * 11 + b.z * 5))
      ) {
        this.effects.spawnExplosion(b.x, b.y, b.z, Math.min(2.8, b.radius / 5), b.y - b.radius);
        this.audio.playMetalCrunch(0.9);
        this.addChaos(160, b.x, b.z, 'none');
        this.releaseBodySlot(i);
        continue;
      }
      b.rx += b.vrx * dt;
      b.ry += b.vry * dt;
      b.rz += b.vrz * dt;

      const bed = bridge.getGroundHeightAt(b.x, b.z);
      if (water.hasWater && b.y < water.waterLevel + 1 && bed > b.y + 1.5 && bridge.getGroundHeightAt(b.last[0], b.last[2]) < water.waterLevel) {
        // A quay or steep bank is a wall to whatever is down in the water beside it.
        b.x = b.last[0];
        b.z = b.last[2];
        b.vx *= -0.35;
        b.vz *= -0.35;
      } else if (water.hasWater && bed < water.waterLevel - 0.4) this.stepInWater(b, dt, water.waterLevel, bridge);
      else b.inWater = false;

      // Terrain floor collision (uses exact halfHeight for animals/cars/chunks!)
      if (BOXES.has(b.kind)) {
        // Half the height of the turned box, so it rests on whichever side is down.
        const e = this._dummy.matrix.makeRotationFromEuler(this._tmpEuler.set(b.rx, b.ry, b.rz, 'YXZ')).elements;
        b.halfHeight = (Math.abs(e[1]) * b.sx + Math.abs(e[5]) * b.sy + Math.abs(e[9]) * b.sz) * 0.5;
      }
      const roof = bBounds ? this.roofUnder(b, dt, bBounds, bridge) : -Infinity;
      const gy = Math.max(roof, bridge.getGroundHeightAt(b.x, b.z));
      const minY = gy + b.halfHeight;
      if (b.y < minY) {
        const impactSpd = Math.hypot(b.vx, b.vy, b.vz);
        if (
          (b.kind === 'boulder' || b.kind === 'asteroid' || b.kind === 'planet') &&
          impactSpd > 17 &&
          b.carveProbeTimer <= 0 &&
          bridge.damageTerrainAt &&
          gy !== roof
        ) {
          const craterRadius = THREE.MathUtils.clamp(b.radius * 1.35 + impactSpd * 0.22, 6, 72);
          bridge.damageTerrainAt(
            b.x,
            b.z,
            craterRadius * 0.6,
            THREE.MathUtils.clamp(craterRadius * 0.12, 1, 9)
          );
          b.carveProbeTimer = 0.85;
          this.effects.spawnExplosion(b.x, gy + 0.1, b.z, Math.min(3.8, craterRadius / 24), gy);
          if (b.kind === 'planet') {
            this.releaseBodySlot(i);
            continue;
          }
        }
        b.y = minY;
        if (b.ragdollIdx >= 0) {
          // People who hit the ground end up lying on it, not standing.
          const settle = 1 - Math.exp(-dt * 7);
          const full = Math.PI * 2;
          const pitch = ((b.rx % full) + full) % full;
          b.rx = pitch + ((pitch < Math.PI ? Math.PI / 2 : Math.PI * 1.5) - pitch) * settle;
          b.rz += (Math.round(b.rz / full) * full - b.rz) * settle;
          b.halfHeight += (0.15 * (b.sy / 1.72) - b.halfHeight) * settle;
          b.vrx *= 0.5;
          b.vrz *= 0.5;
          this.ragdolls[b.ragdollIdx].limbSpread *= 1 - settle * 0.3;
        }
        if (b.bloodied && config.goreLevel !== 'off') this.trailBlood(b, dt, config.goreLevel, bridge);
        if (Math.abs(b.vy) > 3.2) {
          b.vy = -b.vy * (b.organic ? 0.22 : b.kind === 'building-chunk' ? 0.12 : 0.34);
          b.vx *= 0.76;
          b.vz *= 0.76;
          b.vrx *= 0.65;
          b.vry *= 0.65;
          b.vrz *= 0.65;
          if (impactSpd > 10) {
            this.onHighImpulseImpact(b, impactSpd, config, bridge, false);
          }
        } else {
          b.vy = 0;
          const speed = Math.hypot(b.vx, b.vz);
          const grip = b.kind === 'boulder' ? 0.3 : b.organic ? 0.9 : b.kind === 'car' && !b.crumpled ? 0.4 : 0.6;
          const kept = Math.max(0, 1 - (grip * 21.5 * dt) / Math.max(speed, 1e-3));
          b.vx *= kept;
          b.vz *= kept;
          if (b.kind === 'boulder') {
            b.vrx = b.vz / b.radius;
            b.vrz = -b.vx / b.radius;
          } else {
            b.vrx *= 0.72;
            b.vry *= 0.72;
            b.vrz *= 0.72;
            if (BOXES.has(b.kind)) {
              // Topple onto the nearest flat side; a vehicle prefers its wheels or its roof.
              const settle = 1 - Math.exp(-dt * 6), half = Math.PI, quarter = half / 2;
              const masonry = b.kind === 'building-chunk', lump = masonry && b.piece === 3;
              // A panel is thin along its own depth, so it lies flat only when turned a quarter over.
              const tip = masonry && b.piece === 0 ? quarter : 0, pitch = lump ? quarter : half, roll = masonry && b.piece !== 1 ? quarter : half;
              b.rx += (Math.round((b.rx - tip) / pitch) * pitch + tip - b.rx) * settle;
              if (!tip) b.rz += (Math.round(b.rz / roll) * roll - b.rz) * settle;
            }
          }
        }
      }

      // Procedural 3D Building Destruction & Voxelized Wall Collisions
      // Throwing cars/chunks/boulders/aircraft into Empire State Building, skyscrapers, or houses
      // carves real 3D jagged holes out of the structure and triggers top collapses!
      const impSpd = Math.hypot(b.vx, b.vy, b.vz);
      let carvedThisStep = false;
      if (
        bridge.carveBuildingAtImpact &&
        breaches > 0 &&
        b.canCarve &&
        b.carveProbeTimer <= 0 &&
        impSpd > 13 &&
        b.kind !== 'pedestrian'
      ) {
        const hitVoxel = bridge.hitTestVoxelizedBuilding?.(b.x, b.y, b.z, b.radius + 1.2) ?? false;
        const shouldRayProbe = hitVoxel || impSpd > 16.5;
        if (shouldRayProbe) {
          b.carveProbeTimer = hitVoxel ? 0.14 : 0.11;
          breaches--;
          const blastR = Math.min(14, Math.max(4.5, b.radius * 1.85 + impSpd * 0.12));
          const carveRes = bridge.carveBuildingAtImpact(
            b.x,
            b.y,
            b.z,
            blastR,
            b.vx,
            b.vy,
            b.vz,
            5
          );
          if (carveRes.hit) {
            carvedThisStep = true;
            this.spawnCarvedBuildingChunks(carveRes, b.vx, b.vy, b.vz, bridge);
            // Heavy fast projectiles punch partially into the breach before decelerating & bouncing
            const dampen = b.mass >= 4 ? 0.32 : -0.35;
            b.vx *= dampen;
            b.vy = b.vy * 0.35 + 2.5;
            b.vz *= dampen;
            b.vrx += (Math.random() - 0.5) * 9;
            b.vrz += (Math.random() - 0.5) * 9;
            this.onHighImpulseImpact(b, impSpd, config, bridge, true);
          }
        }
      }

      // Building AABB collisions (for slower bodies or ground-level facades, skipping carved holes!)
      if (!carvedThisStep && bBounds) {
        const lx = b.x - bBounds.originX;
        const lz = b.z - bBounds.originZ;
        const r = b.radius;
        for (const block of this.blocksNear(bBounds, lx, lz, r)) {
          if (b.y - b.halfHeight > block.height - 0.4) continue;
          const push = pushOut(block, lx, lz, r);
          if (push) {
            // Broken open here: only what still stands is solid.
            if (bridge.hitTestVoxelizedBuilding?.(b.x, b.y, b.z, r * 0.85) === false) continue;

            if (breaches > 0 && impSpd > 10 && b.canCarve && bridge.carveBuildingAtImpact && b.carveProbeTimer <= 0) {
              b.carveProbeTimer = 0.22;
              breaches--;
              const blastR = Math.min(13, Math.max(4.2, b.radius * 1.75 + impSpd * 0.1));
              const carveRes = bridge.carveBuildingAtImpact(b.x, b.y, b.z, blastR, b.vx, b.vy, b.vz, 5);
              if (carveRes.hit) {
                this.spawnCarvedBuildingChunks(carveRes, b.vx, b.vy, b.vz, bridge);
              }
            }

            b.x += push.x * push.depth;
            b.z += push.z * push.depth;
            const into = b.vx * push.x + b.vz * push.z;
            if (into < 0) {
              b.vx -= push.x * into * 1.45;
              b.vz -= push.z * into * 1.45;
            }
            if (impSpd > 11) {
              this.onHighImpulseImpact(b, impSpd, config, bridge, true);
              if (b.organic && config.goreLevel !== 'off') {
                // It has just been turned back, so its velocity points away from the wall it struck.
                const { x: sideX, z: sideZ } = push;
                this.effects.stampBloodDecal(
                  b.x - sideX * r, b.y - 0.5, b.z - sideZ * r, config.goreLevel === 'max' ? 3.2 : 2.1, sideX, 0, sideZ, 'wall', 0, -1, 0
                );
              }
            }
            break;
          }
        }
      }

      // Auto-sleep stationary bodies to save CPU
      const spdSq = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
      if (spdSq < 0.3 && (supported || b.y <= minY + 0.15)) {
        b.sleepTimer += dt;
        if (b.sleepTimer > 1.4) {
          b.sleeping = true;
          b.vx = 0;
          b.vy = 0;
          b.vz = 0;
          b.vrx = 0;
          b.vry = 0;
          b.vrz = 0;
        }
      } else {
        b.sleepTimer = 0;
      }
    }

    // 4. Zero-GC 2D Spatial Hash Body-vs-Body Collisions
    this.cellHead.fill(-1);
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (!b.active) continue;
      const cx = Math.floor(b.x / HASH_CELL_SIZE);
      const cz = Math.floor(b.z / HASH_CELL_SIZE);
      const h = (((cx * 73856093) ^ (cz * 19349663)) & (HASH_TABLE_SIZE - 1));
      this.bodyNext[i] = this.cellHead[h];
      this.cellHead[h] = i;
    }

    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const a = this.bodies[i];
      if (!a.active) continue;
      const cx = Math.floor(a.x / HASH_CELL_SIZE);
      const cz = Math.floor(a.z / HASH_CELL_SIZE);

      // Check 3x3 neighboring hash cells so bodies straddling cell boundaries still collide!
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const h = ((((cx + ox) * 73856093) ^ ((cz + oz) * 19349663)) & (HASH_TABLE_SIZE - 1));
          let j = this.cellHead[h];
          while (j !== -1) {
            if (j > i && a.active) {
              const b = this.bodies[j];
              const fresh = a.kind === 'building-chunk' && b.kind === 'building-chunk' && (a.age < 0.35 || b.age < 0.35);
              if (b.active && !fresh && !(a.sleeping && b.sleeping)) {
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dz = b.z - a.z;
                const minR = a.radius + b.radius;
                const dSq = dx * dx + dy * dy + dz * dz;
                if (dSq > 0.0001 && dSq < minR * minR) {
                  const d = Math.sqrt(dSq);
                  let nx = dx / d;
                  let ny = dy / d;
                  let nz = dz / d;
                  let pen = minR - d;
                  if (BOXES.has(a.kind) && BOXES.has(b.kind)) {
                    const over = a.halfHeight + b.halfHeight - Math.abs(dy);
                    const flat = (Math.max(a.sx, a.sz) + Math.max(b.sx, b.sz)) * 0.45 - Math.hypot(dx, dz);
                    if (over <= 0) {
                      j = this.bodyNext[j];
                      continue;
                    }
                    // One slab lying on another is held up by its underside, not pushed off sideways.
                    if (over < flat) {
                      nx = nz = 0;
                      ny = Math.sign(dy) || 1;
                      pen = over;
                      if (dy > 0) b.supported = true;
                      else a.supported = true;
                    }
                  }
                  const wa = a.heldByHand === -1 ? 1 / a.mass : 0;
                  const wb = b.heldByHand === -1 ? 1 / b.mass : 0;
                  if (wa + wb === 0) {
                    j = this.bodyNext[j];
                    continue;
                  }
                  const moveA = (pen * wa) / (wa + wb);
                  const moveB = (pen * wb) / (wa + wb);
                  a.x -= nx * moveA;
                  a.y -= ny * moveA;
                  a.z -= nz * moveA;
                  b.x += nx * moveB;
                  b.y += ny * moveB;
                  b.z += nz * moveB;

                  const rvx = b.vx - a.vx;
                  const rvy = b.vy - a.vy;
                  const rvz = b.vz - a.vz;
                  const vn = rvx * nx + rvy * ny + rvz * nz;
                  if (vn < 0) {
                    const imp = -(vn < -2 ? 1.35 : 1) * vn / (wa + wb);
                    const wakes = vn < -0.6;
                    if (a.heldByHand === -1 && (wakes || !a.sleeping)) {
                      a.vx -= (imp / a.mass) * nx;
                      a.vy -= (imp / a.mass) * ny;
                      a.vz -= (imp / a.mass) * nz;
                      a.sleeping = false;
                    }
                    if (b.heldByHand === -1 && (wakes || !b.sleeping)) {
                      b.vx += (imp / b.mass) * nx;
                      b.vy += (imp / b.mass) * ny;
                      b.vz += (imp / b.mass) * nz;
                      b.sleeping = false;
                    }
                    const relSpd = Math.abs(vn);
                    if (relSpd > 11) {
                      this.onHighImpulseImpact(a, relSpd, config, bridge, false);
                      if (b.active) this.onHighImpulseImpact(b, relSpd, config, bridge, false);
                    }
                  }
                }
              }
            }
            j = this.bodyNext[j];
          }
        }
      }
    }
  }

  private readonly blockGrid = new Map<number, BuildingFootprintMeta[]>();
  private gridOf: BuildingFootprintMeta[] | null = null;
  private gridCount = 0;
  /** The buildings a body of this size could touch, from a grid laid over the city once. */
  private blocksNear({ buildings }: { buildings: BuildingFootprintMeta[] }, x: number, z: number, radius: number): BuildingFootprintMeta[] {
    if (radius > GRID_SLACK) return buildings;
    if (this.gridOf !== buildings || this.gridCount !== buildings.length) {
      this.gridOf = buildings;
      this.gridCount = buildings.length;
      this.blockGrid.clear();
      for (const b of buildings) {
        const reach = (b.width + b.depth) * 0.5 + GRID_SLACK;
        for (let i = Math.floor((b.x - reach) / GRID_CELL); i <= Math.floor((b.x + reach) / GRID_CELL); i++)
          for (let k = Math.floor((b.z - reach) / GRID_CELL); k <= Math.floor((b.z + reach) / GRID_CELL); k++) {
            const key = i * 4096 + k, cell = this.blockGrid.get(key);
            if (cell) cell.push(b); else this.blockGrid.set(key, [b]);
          }
      }
    }
    return this.blockGrid.get(Math.floor(x / GRID_CELL) * 4096 + Math.floor(z / GRID_CELL)) ?? NO_BLOCKS;
  }

  /** Height of the roof a body is coming down on, if it was above it a step ago. */
  private roofUnder(b: DynamicBody, dt: number, bounds: NonNullable<ReturnType<GodModeWorldBridge['getBuildingBounds']>>, bridge: GodModeWorldBridge): number {
    const wasAt = b.y - b.vy * dt - b.halfHeight;
    if (wasAt < 3) return -Infinity;
    const x = b.x - bounds.originX, z = b.z - bounds.originZ;
    for (const block of this.blocksNear(bounds, x, z, 0)) {
      if (wasAt < block.height - 0.5 || wasAt > block.height + 6 + Math.abs(b.vy) * dt || !pushOut(block, x, z, 0)) continue;
      if (bridge.hitTestVoxelizedBuilding?.(b.x, block.height - 1.5, b.z, 1) === false) continue;
      return block.height;
    }
    return -Infinity;
  }

  private syncInstancedVisuals(elapsed: number): void {
    let anyCar = false;
    this.busInst.count = this.lorryInst.count = 0;
    let anyTree = false;
    let anyPlane = false;
    let anyHeli = false;
    let anyBoat = false;
    let anyBoulder = false;
    let anyPlanet = false;
    let anyChunk = false;
    let anyProp = false;
    let anyRag = false;

    for (let i = 0; i < BODY_POOL_MAX; i++) {
      const b = this.bodies[i];
      if (!b.active) continue;
      // Asleep and already drawn at rest: its buffers need no upload.
      const moved = !b.sleeping || !b.drawnAsleep;
      b.drawnAsleep = b.sleeping;
      const { x, y, z, rx, ry, rz } = b;
      if (!b.sleeping && b.heldByHand === -1) {
        const t = this.physicsAccum * 60, last = b.last;
        b.x = last[0] + (x - last[0]) * t;
        b.y = last[1] + (y - last[1]) * t;
        b.z = last[2] + (z - last[2]) * t;
        if (Math.abs(rx - last[3]) < 1) b.rx = last[3] + (rx - last[3]) * t;
        if (Math.abs(ry - last[4]) < 1) b.ry = last[4] + (ry - last[4]) * t;
        if (Math.abs(rz - last[5]) < 1) b.rz = last[5] + (rz - last[5]) * t;
      }

      if (b.ragdollIdx >= 0) {
        anyRag ||= moved;
        const r = this.ragdolls[b.ragdollIdx];
        const rIdx = b.ragdollIdx;
        const s = b.sy / 1.72;
        const flail = Math.sin(r.flailPhase) * r.limbSpread;
        const flail2 = Math.cos(r.flailPhase * 1.25) * r.limbSpread;

        this._tmpEuler.set(b.rx, b.ry, b.rz, 'YXZ');
        this._tmpQuat.setFromEuler(this._tmpEuler);

        const placePart = (
          inst: THREE.InstancedMesh,
          ox: number,
          oy: number,
          oz: number,
          extraRx: number,
          extraRz: number
        ) => {
          this._localOff.set(ox * s, oy * s, oz * s).applyQuaternion(this._tmpQuat);
          this._dummy.position.set(b.x + this._localOff.x, b.y + this._localOff.y, b.z + this._localOff.z);
          this._dummy.rotation.set(b.rx + extraRx, b.ry, b.rz + extraRz, 'YXZ');
          this._dummy.scale.setScalar(s);
          this._dummy.updateMatrix();
          inst.setMatrixAt(rIdx, this._dummy.matrix);
        };

        placePart(this.ragTorsoInst, 0, 0.07, 0, 0, 0);
        placePart(this.ragHeadInst, 0, 0.78, 0.01, flail * 0.25, 0);
        placePart(this.ragArmLInst, -0.18, 0.545, 0, flail, -0.45 - flail2 * 0.4);
        placePart(this.ragArmRInst, 0.18, 0.545, 0, -flail, 0.45 + flail2 * 0.4);
        placePart(this.ragLegLInst, -0.088, 0.07, 0, -flail2 * 0.7, -0.1);
        placePart(this.ragLegRInst, 0.088, 0.07, 0, flail2 * 0.7, 0.1);
      } else if (b.kind === 'animal' && b.animalMeshIdx >= 0) {
        // Exact 1:1 true-scale sculpted species mesh (never shrunk, never a grey cube!)
        const mesh = this.animalPoolMeshes[b.animalMeshIdx];
        mesh.visible = true;
        mesh.position.set(b.x, b.y, b.z);
        mesh.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        mesh.scale.set(b.sx, b.sy, b.sz);
      } else if (b.kind === 'car' || b.kind === 'responder') {
        anyCar ||= moved;
        this._tmpEuler.set(b.rx, b.ry, b.rz, 'YXZ');
        this._tmpQuat.setFromEuler(this._tmpEuler);

        const bodyH = b.sy * 0.56;
        const cabH = b.sy * 0.44;
        const isTruck = b.subKind === 'truck' || b.subKind === 'firetruck';
        const isBus = b.subKind === 'bus';
        const cabLen = isBus ? b.sz * 0.9 : isTruck ? b.sz * 0.34 : b.sz * 0.56;
        const cabFwd = isTruck ? b.sz * 0.24 : isBus ? 0 : -b.sz * 0.05;

        // Sculpted chassis (Y in [0..1]) seated around center
        this._localOff.set(0, -b.sy * 0.26, 0).applyQuaternion(this._tmpQuat);
        this._dummy.position.set(b.x + this._localOff.x, b.y + this._localOff.y, b.z + this._localOff.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, bodyH, b.sz);
        this._dummy.updateMatrix();
        if (isBus || b.subKind === 'truck') {
          const heavy = isBus ? this.busInst : this.lorryInst;
          const slot = heavy.count++;
          this._localOff.set(0, -b.sy * 0.34, 0).applyQuaternion(this._tmpQuat);
          this._dummy.position.set(b.x + this._localOff.x, b.y + this._localOff.y, b.z + this._localOff.z);
          this._dummy.scale.set(b.sx, b.sy * 0.86, b.sz);
          this._dummy.updateMatrix();
          heavy.setMatrixAt(slot, this._dummy.matrix);
          heavy.setColorAt(slot, b.color);
          heavy.instanceMatrix.needsUpdate = true;
          heavy.instanceColor!.needsUpdate = true;
          this._dummy.matrix.copy(this._zeroMatrix);
        }
        this.carBodyInst.setMatrixAt(i, this._dummy.matrix);

        // Sculpted greenhouse cabin tucked flush into beltline
        this._localOff.set(0, -b.sy * 0.26 + bodyH * 0.94, cabFwd).applyQuaternion(this._tmpQuat);
        this._dummy.position.set(b.x + this._localOff.x, b.y + this._localOff.y, b.z + this._localOff.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx * 0.88, cabH, cabLen);
        this._dummy.updateMatrix();
        this.carCabinInst.setMatrixAt(i, isBus || b.subKind === 'truck' ? this._zeroMatrix : this._dummy.matrix);

        // 4 real rubber wheels (hidden after crumpled impact pops them off!)
        if (b.crumpled) {
          for (let wi = 0; wi < 4; wi++) {
            this.carWheelInst.setMatrixAt(i * 4 + wi, this._zeroMatrix);
          }
        } else {
          const wScale = Math.max(0.85, Math.min(1.55, b.sy * 0.62));
          const wx = b.sx * 0.46;
          const wy = -b.sy * 0.28;
          const wz = b.sz * 0.31;
          for (let wi = 0; wi < 4; wi++) {
            const ox = wi % 2 === 0 ? -wx : wx;
            const oz = wi < 2 ? wz : -wz;
            this._localOff.set(ox, wy, oz).applyQuaternion(this._tmpQuat);
            this._dummy.position.set(
              b.x + this._localOff.x,
              b.y + this._localOff.y,
              b.z + this._localOff.z
            );
            this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
            this._dummy.scale.setScalar(wScale);
            this._dummy.updateMatrix();
            this.carWheelInst.setMatrixAt(i * 4 + wi, this._dummy.matrix);
          }
        }
      } else if (b.kind === 'tree') {
        anyTree ||= moved;
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        this.treeTrunkInst.setMatrixAt(i, this._dummy.matrix);
        this.treeCanopyInst.setMatrixAt(i, this._dummy.matrix);
      } else if (b.kind === 'aircraft') {
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        if (b.subKind === 'plane') {
          anyPlane ||= moved;
          this.planeInst.setMatrixAt(i, this._dummy.matrix);
        } else {
          anyHeli ||= moved;
          this.heliInst.setMatrixAt(i, this._dummy.matrix);
          this._tmpEuler.set(b.rx, b.ry, b.rz, 'YXZ');
          this._tmpQuat.setFromEuler(this._tmpEuler);
          this._localOff.set(0, 2.02 * b.sy, -0.1 * b.sz).applyQuaternion(this._tmpQuat);
          this._dummy.position.set(
            b.x + this._localOff.x,
            b.y + this._localOff.y,
            b.z + this._localOff.z
          );
          this._dummy.rotation.set(b.rx, b.ry + elapsed * 22, b.rz, 'YXZ');
          this._dummy.scale.set(b.sx, b.sy, b.sz);
          this._dummy.updateMatrix();
          this.heliRotorInst.setMatrixAt(i, this._dummy.matrix);
        }
      } else if (b.kind === 'boat') {
        anyBoat ||= moved;
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        this.boatHullInst.setMatrixAt(i, this._dummy.matrix);
      } else if (b.kind === 'boulder') {
        anyBoulder ||= moved;
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        this.boulderInst.setMatrixAt(i, this._dummy.matrix);
      } else if (b.kind === 'planet') {
        anyPlanet ||= moved;
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        this.planetInst.setMatrixAt(i, this._dummy.matrix);
      } else if (b.kind === 'building-chunk' || b.kind === 'rubble-chunk') {
        anyChunk ||= moved;
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        this.chunkBodyVariants[b.piece].setMatrixAt(i, this._dummy.matrix);
        this.chunkRebarInst.setMatrixAt(i, this._dummy.matrix);
      } else {
        anyProp ||= moved;
        this._dummy.position.set(b.x, b.y, b.z);
        this._dummy.rotation.set(b.rx, b.ry, b.rz, 'YXZ');
        this._dummy.scale.set(b.sx, b.sy, b.sz);
        this._dummy.updateMatrix();
        this.propInst.setMatrixAt(i, this._dummy.matrix);
      }
      Object.assign(b, { x, y, z, rx, ry, rz });
    }

    if (anyCar) {
      this.carBodyInst.instanceMatrix.needsUpdate = true;
      this.carCabinInst.instanceMatrix.needsUpdate = true;
      this.carWheelInst.instanceMatrix.needsUpdate = true;
    }
    if (anyTree) {
      this.treeTrunkInst.instanceMatrix.needsUpdate = true;
      this.treeCanopyInst.instanceMatrix.needsUpdate = true;
    }
    if (anyPlane) this.planeInst.instanceMatrix.needsUpdate = true;
    if (anyHeli) {
      this.heliInst.instanceMatrix.needsUpdate = true;
      this.heliRotorInst.instanceMatrix.needsUpdate = true;
    }
    if (anyBoat) {
      this.boatHullInst.instanceMatrix.needsUpdate = true;
    }
    if (anyBoulder) this.boulderInst.instanceMatrix.needsUpdate = true;
    if (anyPlanet) this.planetInst.instanceMatrix.needsUpdate = true;
    if (anyChunk) {
      for (const variant of this.chunkBodyVariants) variant.instanceMatrix.needsUpdate = true;
      this.chunkRebarInst.instanceMatrix.needsUpdate = true;
    }
    if (anyProp) {
      this.propInst.instanceMatrix.needsUpdate = true;
    }
    if (anyRag) {
      this.ragTorsoInst.instanceMatrix.needsUpdate = true;
      this.ragHeadInst.instanceMatrix.needsUpdate = true;
      this.ragArmLInst.instanceMatrix.needsUpdate = true;
      this.ragArmRInst.instanceMatrix.needsUpdate = true;
      this.ragLegLInst.instanceMatrix.needsUpdate = true;
      this.ragLegRInst.instanceMatrix.needsUpdate = true;
    }
  }

  private readonly sirens: [EmergencyUnit | null, EmergencyUnit | null] = [null, null];

  /** Whatever makes a noise for as long as it lasts: the two nearest crews on their way, the well, the funnel, a fire. */
  private holdSounds(isGodMode: boolean): void {
    const { audio, viewer, sirens } = this, gap = (u: EmergencyUnit) => Math.hypot(u.x - viewer.x, u.z - viewer.z);
    const wails = (u: EmergencyUnit | null) => !!u && u.active && !u.parked && !u.leaving && !u.hijacked;
    // A crew keeps its voice until it stops, or until another is clearly nearer.
    for (const i of [0, 1] as const) {
      let best = wails(sirens[i]) ? sirens[i] : null, least = best ? gap(best) * 0.7 : 650;
      for (const u of this.effects.emergency.units) if (u !== sirens[1 - i] && wails(u) && gap(u) < least) { best = u; least = gap(u); }
      sirens[i] = best;
      if (best) audio.hold(i ? 'siren1' : 'siren0', best.x, best.y + 1.5, best.z, 0.3);
    }
    if (isGodMode && this.gravityWellActive) audio.hold('hole', this.gravityWellPos.x, this.gravityWellPos.y, this.gravityWellPos.z, 0.55);
    if (this.tornadoLeft > 0) audio.hold('tornado', this.tornadoPos.x, this.tornadoPos.y + 8, this.tornadoPos.z, 0.6);
    const fire = this.effects.puffs.nearestFire(viewer.x, viewer.y, viewer.z);
    if (fire) audio.hold('fire', fire.x, fire.y, fire.z, Math.min(0.5, 0.18 + fire.size * 0.06));
  }

  public update(
    rawDt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    isGodMode: boolean,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    this.viewer.copy(playerPos);
    this.bridge = bridge;
    pull = THREE.MathUtils.clamp(bridge.gravity(), 0.12, 2.5);
    this.witnessed = bridge.witnessed;
    this.hitch = Math.max(0, this.hitch - rawDt);
    const scaledDt = rawDt * (isGodMode ? config.timeScale : 1.0) * (this.hitch > 0 && !bridge.inHeadset() ? 0.4 : 1);
    this.meteorCooldown = Math.max(0, this.meteorCooldown - rawDt);
    this.shockwaveCooldown = Math.max(0, this.shockwaveCooldown - rawDt);

    if (this.chaosComboTimer > 0) {
      this.chaosComboTimer -= rawDt;
      if (this.chaosComboTimer <= 0) this.chaosCombo = 1;
    }

    this.holdSounds(isGodMode);

    // Telekinetic hum audio when holding anything
    const holdingAny =
      this.hands[0].bodyIdx >= 0 || this.hands[1].bodyIdx >= 0 || this.hands[2].bodyIdx >= 0;
    this.audio.updateTelekineticHum(
      isGodMode && holdingAny,
      Math.max(this.hands[0].superCharge, this.hands[1].superCharge, this.hands[2].superCharge)
    );

    // A beam or the funnel goes out the moment nothing feeds it.
    for (const hand of [0, 1] as const) {
      const held = this.beamHeld[hand];
      if (held !== 'laser-beam') this.effects.setLaserBeam(hand, false);
      if (held !== 'freeze-ray') this.effects.setFreezeBeam(hand, false);
      this.beamHeld[hand] = null;
    }
    this.effects.setTornadoVisual(
      this.tornadoLeft > 0, this.tornadoPos.x, this.tornadoPos.y, this.tornadoPos.z, elapsed, Math.min(1, this.tornadoLeft, (TORNADO_SECONDS + 0.4 - this.tornadoLeft) * 2)
    );

    // Gravity well visual pulse
    if (this.gravityWellActive) {
      this.effects.setGravityWellVisual(
        true,
        this.gravityWellPos.x,
        this.gravityWellPos.y,
        this.gravityWellPos.z,
        elapsed,
        this.wellSize,
        this.blackHoleActive
      );
    }

    // Fixed-timestep lightweight rigid-body + ragdoll solver (up to 3 substeps max)
    const fixedStep = 1 / 60;
    this.physicsAccum = Math.min(this.physicsAccum + scaledDt, fixedStep * 3);
    while (this.physicsAccum >= fixedStep) {
      this.stepPhysicsFixed(fixedStep, config, bridge);
      this.physicsAccum -= fixedStep;
    }

    this.calamities.update(Math.min(scaledDt, 0.1), elapsed, playerPos);
    this.syncInstancedVisuals(elapsed);

    // Update pooled debris, gore particles, decals, sky/sea traffic & emergency responders
    const water = bridge.getWaterState();
    bridge.waves.update(scaledDt, water.hasWater);
    for (const event of bridge.stepCollapses(scaledDt)) this.onCollapse(event, config, bridge);
    this.effects.update({
      dt: scaledDt,
      elapsed,
      playerPos,
      waterLevel: water.waterLevel,
      hasWater: water.hasWater,
      waves: bridge.waves,
      gravityScale: pull,
      isAlienPlanet: bridge.away(),
      goreLevel: config.goreLevel,
      hidden: bridge.hidden,
      urban: bridge.isUrban(),
      getGroundHeightAt: bridge.getGroundHeightAt,
    });
  }

  public get wrecks(): number { return this.vehiclesWrecked; }
  public getStats(): GodModeStats {
    let activeBodies = 0;
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      if (this.bodies[i].active) activeBodies++;
    }
    let activeRagdolls = 0;
    for (let i = 0; i < RAGDOLL_POOL_MAX; i++) {
      if (this.ragdolls[i].active) activeRagdolls++;
    }
    const leftIdx = this.hands[0].bodyIdx;
    const rightIdx = this.hands[1].bodyIdx >= 0 ? this.hands[1].bodyIdx : this.hands[2].bodyIdx;
    return {
      objectsThrown: this.objectsThrown,
      vehiclesWrecked: this.vehiclesWrecked,
      chaosScore: this.chaosScore,
      chaosCombo: this.chaosCombo,
      activeResponders: this.effects.activeResponderCount,
      activeBodies,
      activeRagdolls,
      grabbedLeftLabel: leftIdx >= 0 ? this.bodies[leftIdx].label : null,
      grabbedRightLabel: rightIdx >= 0 ? this.bodies[rightIdx].label : null,
    };
  }

  public resetWorld(bridge: GodModeWorldBridge): void {
    this.calamities.reset();
    for (let i = 0; i < BODY_POOL_MAX; i++) {
      this.releaseBodySlot(i);
    }
    for (let i = 0; i < METEOR_POOL_MAX; i++) {
      this.meteors[i].active = false;
      this.meteorInst.setMatrixAt(i, this._zeroMatrix);
    }
    this.carBodyInst.instanceMatrix.needsUpdate = true;
    this.carCabinInst.instanceMatrix.needsUpdate = true;
    this.carWheelInst.instanceMatrix.needsUpdate = true;
    this.treeTrunkInst.instanceMatrix.needsUpdate = true;
    this.treeCanopyInst.instanceMatrix.needsUpdate = true;
    this.planeInst.instanceMatrix.needsUpdate = true;
    this.heliInst.instanceMatrix.needsUpdate = true;
    this.heliRotorInst.instanceMatrix.needsUpdate = true;
    this.boatHullInst.instanceMatrix.needsUpdate = true;
    this.boulderInst.instanceMatrix.needsUpdate = true;
    this.planetInst.instanceMatrix.needsUpdate = true;
    for (const variant of this.chunkBodyVariants) variant.instanceMatrix.needsUpdate = true;
    this.chunkRebarInst.instanceMatrix.needsUpdate = true;
    this.propInst.instanceMatrix.needsUpdate = true;
    this.meteorInst.instanceMatrix.needsUpdate = true;
    this.ragTorsoInst.instanceMatrix.needsUpdate = true;
    this.ragHeadInst.instanceMatrix.needsUpdate = true;
    this.ragArmLInst.instanceMatrix.needsUpdate = true;
    this.ragArmRInst.instanceMatrix.needsUpdate = true;
    this.ragLegLInst.instanceMatrix.needsUpdate = true;
    this.ragLegRInst.instanceMatrix.needsUpdate = true;

    for (const h of this.hands) {
      h.bodyIdx = -1;
      h.crushHoldTime = 0;
      h.superCharge = 0;
    }
    this.gravityWellActive = false;
    this.blackHoleActive = false;
    this.tornadoLeft = this.swallowed = this.hitch = this.blasts.length = 0;
    this.chaosScore = 0;
    this.chaosCombo = 1;
    this.objectsThrown = 0;
    this.vehiclesWrecked = 0;
    this.targetRingMesh.visible = false;

    this.effects.reset();
    bridge.restoreAllWorldEntities();
  }

  private applyLightningStrike(
    x: number,
    y: number,
    z: number,
    config: GodModeConfig,
    bridge: GodModeWorldBridge
  ): void {
    const gy = bridge.getGroundHeightAt(x, z);
    this.effects.spawnConcreteDebris(x, y, z, 6, 12);
    this.effects.stampScorchDecal(x, gy, z, 3.2);
    bridge.triggerCityPanic(x, z, 55);
    this.addChaos(85, x, z, 'heard');

    // Blast a procedural hole into any building struck by lightning!
    if (bridge.carveBuildingAtImpact) {
      const lCarve = bridge.carveBuildingAtImpact(x, Math.max(y, gy + 3.5), z, 7.8, 0, -10, 0, 4);
      if (lCarve.hit) {
        this.spawnCarvedBuildingChunks(lCarve, 0, 10, 0, bridge);
      }
    }

    this._tmpVec2.set(x, y, z);
    const spec = bridge.hijackNearestWorldEntity(this._tmpVec2, null, 20);
    if (spec) {
      const idx = this.spawnBodyFromSpec(spec);
      const b = this.bodies[idx];
      b.vx = (Math.random() - 0.5) * 18;
      b.vy = 18 + Math.random() * 14;
      b.vz = (Math.random() - 0.5) * 18;
      b.vrx = (Math.random() - 0.5) * 14;
      b.vrz = (Math.random() - 0.5) * 14;
      if (b.organic && config.goreLevel !== 'off') {
        this.effects.spawnBloodBurst(spec.x, spec.y, spec.z, config.goreLevel, 1.35, gy);
      }
    }
  }

  public dispose(): void {
    this.calamities.dispose();
    this.effects.dispose();
    for (const cached of this.animalGeoCache.values()) {
      cached.geometry.dispose();
    }
    this.animalGeoCache.clear();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

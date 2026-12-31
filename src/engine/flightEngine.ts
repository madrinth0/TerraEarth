import './threeTuning';
import { bodyUniforms } from './bodySurface';
import { setMoverLight } from './moverGround';
import { streetLifeAt, type StreetLife } from './placement';
import * as THREE from 'three';
import { GeometryWarmup } from './geometryWarmup';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  DESTINATIONS,
  findDestinationAhead,
  findNearestWorldDestination,
  laneSide,
} from '../data/destinations';
import type {
  ActiveInterior,
  AtmosphereConfig,
  CosmicRealm,
  DestinationConfig,
  DestinationId,
  FlightBookmark,
  FlightTelemetry,
  GameMode,
  GodModeConfig,
  GodModeStats,
  InteriorArchetype,
  NearNpcInfo,
  NearPortalInfo,
  NpcDialogueSession,
  PerformanceProfile,
  PlanetId,
  ShaderEnhancementConfig,
  SandboxSpawnPreset,
  VrPerformanceConfig,
} from '../types';
import {
  createAtmosphereSystem,
  type AtmosphereSystem,
  type ResolvedWeather,
  TIME_OF_DAY_PRESETS,
} from './atmosphere';
import { VrHand } from './vrHands';
import { Incursion } from './incursion';
import { Life, type Door, type LifeWorld } from './life/life';
import type { Spot } from './life/ledger';
import { Ticker } from './life/ticker';
import { Story } from './story/story';
import type { StoneKind, StoryWorld } from './story/types';
import { FlightAudioEngine, type Surroundings } from './audio';
import { bakeFacadeAtlas, type FacadeAtlas } from './facadeAtlas';
import { createWorldRaycaster, manageInstancesIn, updateManagedInstances } from './instanceLod';
import { PlanarReflection, REFLECTION_LAYER } from './planarReflection';
import { riverDepth } from './worldRegions';
import { PostPipeline } from './postPipeline';
import { applyWorldQualityPass } from './qualityOverhaul';
import { installRenderCore } from './renderCore';
import { StaticBatcher } from './staticBatcher';
import { finishMap, mapStreets, pavedStreets, street, type StreetMap } from './streetMap';
import { clearTerrainDamage } from './terrainDamage';
import { BuildingDestructionSystem } from './buildingDestruction';
import { NEARBY } from './alienWorlds';
import { anyWorld, capital, isAlien, lookUp, worldAt } from './galaxyMap';
import { mouldAhead } from './inhabitants';
import { createPlanetarySurface, peopleOf, type PlanetarySurfaceHandle } from './planetSurface';
import { createTesseract } from './tesseract';
import { createUnlitHall } from './unlitHall';
import { canLand, createSpace, LEAVE_EARTH_AT, REJOIN_EARTH_AT, type BodyId, type SpaceSystem } from './space';
import { detailBudget, QUALITY_STEPS, QualityGovernor } from './qualityGovernor';
import { buildHeroCity, buildHeroCityInStages, type HeroCityHandle } from './heroCities';
import type { GrabbableEntitySpec } from './godModeEffects';
import { Driver } from './driver';
import { Items, type ItemKind } from './items';
import { MAKES, type VehicleKind } from './vehicles';
import { GodModePhysicsSystem, pushOut, type GodModeWorldBridge } from './godModePhysics';
import { clampMovementVector, cruiseSpeed } from './planetaryNavigation';
import {
  createInfiniteWorld,
  getInfiniteBiomeName,
  sampleInfiniteBiome,
  riverWetness,
  type InfiniteBiomeKind,
  type InfiniteWorldHandle,
} from './infiniteWorld';
import { stopAtWalls } from './grandVenue';
import { landHeightAt } from './standingGround';
import { createInteriorScene, DOORSTEP, type InteriorSceneHandle } from './interiors';
import type { NearestNpcSnapshot, RoadLaneSpec } from './livingCity';
import {
  advanceNpcDialogue,
  Acquaintances,
  createNpcDialogueRuntime,
  getNpcPersona,
  type NpcDialogueRuntimeState,
} from './npcDialogue';
import {
  ProceduralCrowdBehavior,
  type BuildingDensitySample,
  type CrowdBehaviorStats,
} from './proceduralCrowdBehavior';
import type { GeographicInteriorContext } from './proceduralInteriorGen';
import {
  createProceduralTextureBundle,
  type ProceduralTextureBundle,
} from './proceduralTextures';
import {
  createUrbanShaderUniforms,
  syncUrbanShaderUniforms,
  type UrbanShaderUniforms,
} from './urbanShader';
import { formatAltitude, formatSpeed } from './units';
import { VrDialoguePanel } from './vrDialoguePanel';
import { drawOverWorld, FONT, GO, HEAD, INK, PAPER, VrInteractiveMenu } from './vrMenu';
import { godTools } from '../data/godTools';
import {
  createWildlifeSystem,
  type WildlifeStats,
  type WildlifeSystemHandle,
  type WildlifeUpdateContext,
} from './wildlife';
import {
  createWorldEventsSystem,
  hash3,
  type WorldEventsHandle,
} from './worldEvents';
import type { BiomeWeatherTargets } from './weatherParticles';

interface SpatialPortalDissolveState {
  progress: number;
  duration: number;
  swapped: boolean;
  tintHex: string;
  label: string | null;
  onSwap: () => void;
  /** The fade stays closed until this city stands. */
  city?: DestinationConfig;
  /** Or until this says yes. */
  ready?: () => boolean;
}

const WEATHER_DISPLAY_LABELS: Record<ResolvedWeather, string> = {
  clear: 'Clear Skies',
  'partly-cloudy': 'Partly Cloudy',
  overcast: 'Overcast',
  fog: 'Dense Fog & Mist',
  rain: 'Rainfall',
  storm: 'Thunderstorm',
  snow: 'Snowfall',
  sandstorm: 'Desert Sandstorm',
};

export interface FlightEngineCallbacks {
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onDestinationAutoChange: (dest: DestinationConfig) => void;
  onInteriorChange: (interior: ActiveInterior) => void;
  /** The player pressed the shutter of a camera in their hand. */
  onPhoto?: () => void;
  /** How far the first load has come, 0 to 1. */
  onLoading?: (done: number) => void;
  onSyncConfigs?: (sync: {
    gameMode?: GameMode;
    godConfig?: GodModeConfig;
    shaderConfig?: ShaderEnhancementConfig;
    atmosphereConfig?: AtmosphereConfig;
    vrConfig?: VrPerformanceConfig;
  }) => void;
}

const PROFILE_SETTINGS: Record<
  PerformanceProfile,
  {
    pixelRatioCap: number;
    cloudCount: number;
    /** XR render target size relative to the headset's recommended resolution. */
    xrScale: number;
    refreshRate: number;
    facadeResolution: number;
    shadowSize: number;
    reflectionWidth: number;
  }
> = {
  // Headsets use XR framebuffer scale + foveation; this cap is for the desktop renderer.
  'quest3-90hz': { pixelRatioCap: 1.5, cloudCount: 16, xrScale: 1.0, refreshRate: 90, facadeResolution: 512, shadowSize: 1536, reflectionWidth: 384 },
  balanced: { pixelRatioCap: 1.35, cloudCount: 28, xrScale: 1.1, refreshRate: 72, facadeResolution: 512, shadowSize: 2048, reflectionWidth: 512 },
  ultra: { pixelRatioCap: 1.65, cloudCount: 44, xrScale: 1.25, refreshRate: 72, facadeResolution: 1024, shadowSize: 2048, reflectionWidth: 1024 },
};

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Time per frame spent building an approaching city. */
/** Metres a headset wearer may fall before the view fades instead. */
const LONG_DROP = 12;
const HERO_LOAD_SLICE_MS = 3;
/** Nothing is on show behind a closed fade, so more of each frame can go into building. */
const HERO_LOAD_HIDDEN_SLICE_MS = 8;

/** One stand-in per material and mesh type: compiling the rest would only repeat the same programs. */
function distinctMaterialObjects(root: THREE.Object3D): THREE.Object3D[] {
  const seen = new Set<string>();
  const picked: THREE.Object3D[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const key = `${material.uuid}|${mesh.type}|${(mesh as THREE.InstancedMesh).instanceColor ? 1 : 0}|${mesh.receiveShadow}`;
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(object);
      break;
    }
  });
  return picked;
}

const OPEN_COUNTRY: ReadonlySet<InfiniteBiomeKind> = new Set(['farmland', 'savanna', 'alpine-meadow', 'steppe', 'mediterranean']);
/** How much of the time a place shows the weather it is known for. */
const SPELL_SHARE: Partial<Record<ResolvedWeather, number>> = { rain: 0.38, storm: 0.3, fog: 0.35, snow: 0.6, sandstorm: 0.1, overcast: 0.45 };

const NEAR_PLANE = 0.6;

/** Pull of each world's ground, Earth being 1. */
const GRAVITY: Partial<Record<PlanetId, number>> = { moon: 0.166, mercury: 0.378, venus: 0.905, mars: 0.379, io: 0.183, europa: 0.134, titan: 0.138, hall: 0.55 };

/** Share of the sky under cloud on worlds that have any. */
const CLOUDS: Record<string, number> = { mars: 0.08, venus: 0.35, forest: 0.4, ocean: 0.45, fungus: 0.3, mesa: 0.15, ruins: 0.35, toxic: 0.5, ice: 0.25, cloud: 0.12 };
const gravityOn = (id: PlanetId): number => (isAlien(id) ? lookUp(id)?.world?.gravity ?? 2 : GRAVITY[id] ?? NEARBY[id]?.gravity ?? 1);

export class TerraFlightEngine {
  private readonly weatherSeed = Math.floor(Math.random() * 1000);
  private container: HTMLElement;
  private callbacks: FlightEngineCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private comfortVignetteMesh: THREE.Mesh;
  private comfortVignetteMaterial: THREE.ShaderMaterial;
  private flightRig: THREE.Group;
  private atmosphere: AtmosphereSystem;
  private urbanUniforms: UrbanShaderUniforms;
  readonly post: PostPipeline;
  private reflection: PlanarReflection;
  private facadeAtlas: FacadeAtlas;
  private pmrem: THREE.PMREMGenerator;
  private roomEnvironment: THREE.WebGLRenderTarget;
  private skyEnvironment: THREE.WebGLRenderTarget | null = null;
  private environmentVersion = -1;
  private environmentCooldown = 0;
  private readonly shadowKey = { x: NaN, z: NaN, reach: 0, sun: -1, age: 0 };
  private heroBatcher: StaticBatcher | null = null;
  private textures: ProceduralTextureBundle;
  private audio: FlightAudioEngine;

  // Infinite Procedural Chunk World + Seamlessly Streamed Hero Hubs + Alien Planets + Infinite Cosmos
  private infiniteWorld: InfiniteWorldHandle;
  private heroCity: HeroCityHandle | null = null;
  private loadedHubId: DestinationId | null = null;
  private heroLoad: { dest: DestinationConfig; stages: Generator<void, HeroCityHandle>; city: HeroCityHandle | null; mapping: Generator<void, StreetMap> | null; map: StreetMap | null; toCompile: THREE.Object3D[]; toUpload: THREE.Mesh[]; compiling: number } | null = null;
  private readonly warmup = new GeometryWarmup();
  private loadedHubOrigin: [number, number] | null = null;
  private pavedStreets: RoadLaneSpec[] = [];
  private heroRoot: THREE.Group;

  private planetRoot: THREE.Group;
  private activePlanetSurface: PlanetarySurfaceHandle | null = null;
  private landedPlanet: PlanetId = 'earth';
  private space: SpaceSystem;
  /** The mapped place the globe is turned to; it holds still once the globe comes into view. */
  private readonly spacePlace = { lat: 0, lng: 0, x: 0, z: 0 };
  private readonly _spaceSun = new THREE.Vector3();
  private wildlife: WildlifeSystemHandle;
  private worldEvents: WorldEventsHandle;
  private crowdBehavior = new ProceduralCrowdBehavior();
  private crowdUpdateAccumulator = 0;
  private wildlifeUpdateAccumulator = 0;
  private heroCityUpdateAccumulator = 0;
  private trafficUpdateAccumulator = 0;
  private urbanHere = false;
  private readonly isOpenCountry = (x: number, z: number): boolean => OPEN_COUNTRY.has(sampleInfiniteBiome(x, z)) && findNearestWorldDestination(x, z).distance > 1500;
  private readonly isBuildingSite = (x: number, z: number): boolean => sampleInfiniteBiome(x, z) === 'megacity';
  private portalScanAccumulator = 0;
  private npcScanAccumulator = 0;
  private cachedNearPortal: NearPortalInfo | null = null;
  private cachedPortalDistance = 65;
  private readonly quality = new QualityGovernor();
  private xrRefreshRate = 0;
  private readonly _turnPivot = new THREE.Vector3();
  private turnRate = 0;
  private readonly sampleGroundHeightBound = (x: number, z: number) =>
    this.infiniteWorld.getGroundHeightAt(x, z);
  private readonly wildlifeCtx: WildlifeUpdateContext = ((engine: TerraFlightEngine) => ({
    get nightFactor() { return engine.urbanUniforms.uUfNightFactor.value; },
    get share() { return engine.story.people; },
    eye: new THREE.Vector3(),
    facing: new THREE.Vector3(),
    elapsed: 0,
    dt: 0,
    playerPos: new THREE.Vector3(),
    playerBiome: 'suburbs',
    waterLevel: -2,
    hasWater: false,
    visible: false,
    sampleBiomeAt: sampleInfiniteBiome,
    getGroundHeightAt: this.sampleGroundHeightBound,
    riverAt: riverWetness,
    getNearestHubAt: findNearestWorldDestination,
  }))(this);
  private streetLife: StreetLife = streetLifeAt('crisp-noon', 0);
  private activeWeatherLabel = 'Partly Cloudy';

  private interiorRoot: THREE.Group;
  private activeInteriorHandle: InteriorSceneHandle | null = null;
  private activeInterior: ActiveInterior = 'none';
  private activeBuildingLabel: string | null = null;
  private nearPortal: NearPortalInfo | null = null;
  /** The door that goes with `nearPortal`, and the one the player last went in by. */
  private readonly _indoorStep = { x: 0, z: 0 };
  private nearDoor: { at: THREE.Vector3; yaw: number; door: Door } | null = null;
  public readonly life: Life;
  private readonly ticker = new Ticker();
  private enteredBy: { at: THREE.Vector3; yaw: number; door: Door } | null = null;
  private doorCooldown = 0;
  private savedOutdoorPos = new THREE.Vector3();
  private savedOutdoorYaw = 0;
  private savedOutdoorPitch = -0.18;

  private currentRealm: CosmicRealm = 'city';
  private currentBiomeName = 'Manhattan Core';
  private nearPlanetName: string | null = null;
  private oceanHeadingCountry: string | null = null;
  private oceanProgress = 0;

  private ringsGroup: THREE.Group;
  private ringMeshes: Array<{
    group: THREE.Group;
    outer: THREE.Mesh;
    inner: THREE.Mesh;
    beacon: THREE.Mesh;
    collected: boolean;
  }> = [];

  // WebXR Controllers, Interactive 3D In-VR Menu, VR Dialogue Panel, Wrist HUD & Comfort Vignette
  /** Left and right controller, once each has said which hand it is in. */
  private xrHands: THREE.Object3D[] = [];
  private controller0: THREE.Group;
  private controller1: THREE.Group;
  private vrMenu: VrInteractiveMenu;
  private vrDialoguePanel: VrDialoguePanel;
  private nearNpcSnapshot: NearestNpcSnapshot | null = null;
  private nearNpcInfo: NearNpcInfo | null = null;
  private activeDialogueRuntime: NpcDialogueRuntimeState | null = null;
  private readonly kept = { get: (key) => this.readStored(key), set: (key, text) => { try { window.localStorage.setItem(key, text); } catch { /* A private window keeps nothing. */ } } } satisfies { get(key: string): string | null; set(key: string, text: string): void };
  private readonly acquaintances = new Acquaintances(this.kept);
  private activeDialogueSession: NpcDialogueSession | null = null;
  private dialogueToggleCooldown = 0;
  private wristCtx: CanvasRenderingContext2D;
  private wristTexture: THREE.CanvasTexture;
  private wristPanel: THREE.Mesh;
  private portalDissolve: SpatialPortalDissolveState | null = null;
  private xrSession: XRSession | null = null;
  private xrSupported = false;
  private snapTurnCooldown = 0;
  private menuToggleCooldown = 0;
  private readonly _wristRaycaster = createWorldRaycaster();
  private readonly _wristOrigin = new THREE.Vector3();
  private readonly _wristDir = new THREE.Vector3();
  private readonly _wristQuat = new THREE.Quaternion();
  private rightTriggerPrevForWrist = false;
  /** A trigger that clicked a menu does nothing else until it has been let go. */
  private readonly trigEaten: [boolean, boolean] = [false, false];

  // Config State
  private destination: DestinationConfig;
  private gameMode: GameMode = 'free-flight';
  private godConfig: GodModeConfig = {
    power: 'grab-throw',
    timeScale: 1.0,
    throwForce: 2.0,
    goreLevel: 'arcade',
  };
  private shaderConfig: ShaderEnhancementConfig;
  private atmosphereConfig: AtmosphereConfig;
  private vrConfig: VrPerformanceConfig;

  // God Mode Sandbox Physics, Procedural Building Destruction, VR Energy Gauntlets & Zero-GC Input Scratch
  private godPhysics: GodModePhysicsSystem;
  private buildingDestruction: BuildingDestructionSystem;
  private godBridge: GodModeWorldBridge;
  private readonly incursion: Incursion;
  public readonly story: Story;
  /** The player's own sky while the story shows them another. */
  private ownSky: { atmosphere: AtmosphereConfig; look: ShaderEnhancementConfig['look'] } | null = null;
  /** Where the blast takes the player, from the centre of the Earth, since space slides to keep them near its origin. */
  private flung: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private readonly gloves = [new VrHand(true, '#38bdf8'), new VrHand(false, '#f59e0b')];
  private godHand0: THREE.Group;
  private godHand1: THREE.Group;
  private readonly _xrTriggers: [boolean, boolean] = [false, false];
  private readonly _handPos0 = new THREE.Vector3();
  private readonly _handDir0 = new THREE.Vector3();
  private readonly _handPos1 = new THREE.Vector3();
  private readonly _handDir1 = new THREE.Vector3();
  private readonly _handQuat = new THREE.Quaternion();
  private readonly _localGrabOrigin = new THREE.Vector3();
  private readonly _sightFrom = new THREE.Vector3();
  private readonly _sightDir = new THREE.Vector3();
  private readonly _wristCamPos = new THREE.Vector3();
  private readonly _wristWorldPos = new THREE.Vector3();
  private readonly _wristForward = new THREE.Vector3();
  private readonly _desktopAimPos = new THREE.Vector3();
  private readonly _desktopAimDir = new THREE.Vector3();
  private readonly _desktopRaycaster = createWorldRaycaster();
  private readonly _desktopMouseNdc = new THREE.Vector2();
  private readonly _waterStateCache = { hasWater: false, waterLevel: -2.2 };
  private readonly _buildingBoundsCache: {
    originX: number;
    originZ: number;
    obstacles: ReturnType<HeroCityHandle['crowdMetadata']['obstacles']['slice']>;
    buildings: ReturnType<HeroCityHandle['crowdMetadata']['buildings']['slice']>;
  } = { originX: 0, originZ: 0, obstacles: [], buildings: [] };
  private xrGripPrev: [boolean, boolean] = [false, false];
  private xrTrigPrev: [boolean, boolean] = [false, false];
  private xrLeftGamepad: Gamepad | null = null;
  private xrRightGamepad: Gamepad | null = null;
  private godHand0Holding = false;
  private godHand1Holding = false;
  private desktopGodPointerDown = false;
  private desktopGodJustPressed = false;
  private desktopGodHoldingGrab = false;
  private isRightDragging = false;

  // Kinematics
  private velocity = new THREE.Vector3();
  private targetVelocity = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.18;
  private roll = 0;
  private targetYaw = 0;
  private targetPitch = -0.18;
  private orbitAngle = 0.65;
  private manualOverride = false;
  private wheelBoost = 1.0;

  // Input state
  private keys = new Set<string>();
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Ring Run Scoring
  private score = 0;
  private ringsCollected = 0;
  private ringStart = 0;
  /** Seconds since the first ring, and the best full course here. */
  private ringTime = 0;
  private ringBest = 0;
  private activeRingIndex = 0;
  private combo = 1;

  // Loop & Telemetry
  private clock = new THREE.Timer();
  private frameId = 0;
  private disposed = false;
  /** True until the first city is ready to be seen; the world runs but nothing is drawn. */
  private warming = true;
  private telemetryAccum = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private frameTimeSamples: number[] = [];
  private frameTimeWriteIdx = 0;
  private frameTimeSortScratch: number[] = [];
  private frameTimeMs = 0;
  private frameTimeP95Ms = 0;
  private frameBudgetOverrunPct = 0;
  private paused = false;
  private contextLost = false;
  private cameraShake = 0;
  // Motion history for acceleration-aware VR comfort; kept as reusable vectors to avoid frame allocations.
  private readonly _comfortPreviousVelocity = new THREE.Vector3();
  private comfortVignetteOpacity = 0;
  private walkVerticalVel = 0;
  private walkGrounded = true;
  private footstepAccum = 0;
  private prevSpeedKmh = 0;
  private sonicBoomCooldown = 0;
  private gamepadConnected = false;
  private gpJumpPrev = false;

  // Zero-GC scratch vectors
  private readonly _forward = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _ctrlDir = new THREE.Vector3();
  private readonly _ctrlQuat = new THREE.Quaternion();
  private readonly _worldPos = new THREE.Vector3();
  private readonly _localHeroPos = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scratchVec = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    initialDest: DestinationConfig,
    initialShader: ShaderEnhancementConfig,
    initialAtmosphere: AtmosphereConfig,
    initialVr: VrPerformanceConfig,
    callbacks: FlightEngineCallbacks
  ) {
    this.container = container;
    this.destination = initialDest;
    this.shaderConfig = { ...initialShader };
    this.atmosphereConfig = { ...initialAtmosphere };
    this.vrConfig = { ...initialVr };
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new FlightAudioEngine();

    installRenderCore();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      68,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      NEAR_PLANE,
      180000
    );

    this.flightRig = new THREE.Group();
    this.flightRig.name = 'FlightRig';
    this.flightRig.add(this.camera);
    this.comfortVignetteMaterial = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uBlind: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uOpacity;
        uniform float uBlind;
        void main() {
          // Angle from straight ahead: clear within 28 degrees, closed by 45.
          float edge = smoothstep(0.53, 1.0, length((vUv - 0.5) * 4.0) / 0.72);
          gl_FragColor = vec4(0.0, 0.0, 0.0, max(edge * uOpacity, uBlind));
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.comfortVignetteMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      this.comfortVignetteMaterial
    );
    this.comfortVignetteMesh.name = 'VRMotionComfortVignette';
    this.comfortVignetteMesh.position.set(0, 0, -0.72);
    this.comfortVignetteMesh.renderOrder = 1000;
    this.comfortVignetteMesh.frustumCulled = false;
    this.camera.add(this.comfortVignetteMesh);
    this.scene.add(this.flightRig);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    // Additive glows would wipe out what opaque surfaces keep in the alpha channel for the headset's bloom.
    const gl = this.renderer.getContext(), blend = gl.blendFuncSeparate.bind(gl);
    gl.blendFuncSeparate = (src, dst, srcAlpha, dstAlpha) => blend(src, dst, srcAlpha === gl.ONE && dstAlpha === gl.ONE ? gl.ZERO : srcAlpha, dstAlpha);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Reading link logs back stalls the page until the driver has finished every program.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.toneMappingExposure = this.atmosphereConfig.exposure ?? 1.0;
    const cap = PROFILE_SETTINGS[initialVr.profile].pixelRatioCap;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cap)
    );
    this.renderer.setSize(
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');

    container.appendChild(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    // Neutral studio light for interiors; outdoors is lit by the actual sky.
    this.roomEnvironment = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.post = new PostPipeline(this.isSoftwareGl ? 0 : 4);
    // VR draws straight to the display. Doing the same on a headset's flat page lets both share one set of programs.
    this.post.enabled = !/OculusBrowser|Quest|Pico/i.test(navigator.userAgent);

    this.textures = createProceduralTextureBundle(this.renderer, this.isSoftwareGl ? 256 : 512);

    this.urbanUniforms = createUrbanShaderUniforms(this.shaderConfig);
    Object.assign(bodyUniforms, { tfNoise: this.urbanUniforms.tfNoise, uUfTime: this.urbanUniforms.uUfTime });
    const profileSettings = PROFILE_SETTINGS[initialVr.profile];
    this.facadeAtlas = bakeFacadeAtlas(this.renderer, this.isSoftwareGl ? 256 : profileSettings.facadeResolution);
    this.urbanUniforms.tfFacadeAlbedo.value = this.facadeAtlas.albedo;
    this.urbanUniforms.tfFacadeDetail.value = this.facadeAtlas.detail;
    this.reflection = new PlanarReflection(this.urbanUniforms, profileSettings.reflectionWidth);

    this.atmosphere = createAtmosphereSystem(this.scene, this.isSoftwareGl, this.urbanUniforms, (x, z) => this.getBedHeight(x, z));
    // City shadows are static, so the map is redrawn only when the viewer or sun moves enough.
    // That buys a high-resolution map for close to nothing per frame.
    if (!this.isSoftwareGl) {
      const sun = this.atmosphere.sunLight;
      sun.castShadow = true;
      sun.shadow.mapSize.set(profileSettings.shadowSize, profileSettings.shadowSize);
      sun.shadow.camera.near = 1;
      sun.shadow.camera.far = 2600;
      sun.shadow.bias = -0.0004;
      this.renderer.shadowMap.autoUpdate = false;
    }
    this.atmosphere.updateConfig(this.atmosphereConfig, this.urbanUniforms);
    this.applyGraphicsConfig();
    this.atmosphere.setCloudCount(PROFILE_SETTINGS[initialVr.profile].cloudCount);

    // 1. Minecraft-Style Infinite Procedural Chunk World
    this.infiniteWorld = createInfiniteWorld(this.urbanUniforms, this.textures);
    this.applyQualityLevel();
    this.scene.add(this.infiniteWorld.group);
    applyWorldQualityPass(this.infiniteWorld.group, { maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(), castShadows: false });

    // 2. Hero Landmark Hub Root (mounted continuously at destination.worldOrigin!)
    this.heroRoot = new THREE.Group();
    this.heroRoot.name = 'HeroCityRoot';
    this.scene.add(this.heroRoot);

    this.planetRoot = new THREE.Group();
    this.planetRoot.name = 'PlanetRoot';
    this.planetRoot.visible = false;
    this.scene.add(this.planetRoot);

    this.space = createSpace(this.renderer);
    this.scene.add(this.space.group);
    this.space.onCrash = (what, size, away) => {
      const near = THREE.MathUtils.clamp(6 / away, 0.1, 1) * (0.4 + size * 0.6);
      this.audio.playExplosion(near);
      this.audio.playCollapse(near);
      if (what === 'touch') { this.audio.playSonicBoom(); this.life.report('space', 'a planet or two', 'Space'); }
      for (const hand of [0, 1] as const) this.godBridge.pulseHaptic?.(hand, near, what === 'touch' ? 700 : 400);
    };

    this.wildlife = createWildlifeSystem();
    this.scene.add(this.wildlife.group);

    this.worldEvents = createWorldEventsSystem((distance) => { if (distance < 1200) this.audio.playFireworkBurst(1 - distance / 1300); });
    this.scene.add(this.worldEvents.group);

    this.godPhysics = new GodModePhysicsSystem(this.textures, this.audio, this.urbanUniforms);
    this.scene.add(this.godPhysics.group);

    this.buildingDestruction = new BuildingDestructionSystem(this.textures);
    this.buildingDestruction.setDestructibleRoots([this.heroRoot, this.infiniteWorld.group]);
    this.scene.add(this.buildingDestruction.group);

    const wreck = () => this.activePlanetSurface?.wreck;
    this.godBridge = {
      gravity: () => gravityOn(this.landedPlanet),
      away: () => this.landedPlanet !== 'earth',
      getGroundHeightAt: (x: number, z: number) => this.getBedHeight(x, z),
      waves: this.atmosphere.waves,
      isUrban: () => this.urbanHere,
      getWaterState: () => this._waterStateCache,
      getBuildingBounds: () => {
        if (this.landedPlanet !== 'earth') return { originX: 0, originZ: 0, obstacles: [], buildings: this.activePlanetSurface?.solids ?? [] };
        if (!this.heroCity || !this.loadedHubOrigin) return null;
        this._buildingBoundsCache.originX = this.loadedHubOrigin[0];
        this._buildingBoundsCache.originZ = this.loadedHubOrigin[1];
        this._buildingBoundsCache.obstacles = this.heroCity.crowdMetadata.obstacles;
        this._buildingBoundsCache.buildings = this.heroCity.crowdMetadata.buildings;
        return this._buildingBoundsCache;
      },
      hijackNearestWorldEntity: (
        origin: THREE.Vector3,
        rayDir: THREE.Vector3 | null,
        maxRange: number,
        cars?: 'take' | 'look'
      ): GrabbableEntitySpec | null => {
        const dir = rayDir ?? this._forward;
        if (this.landedPlanet !== 'earth') return cars ? null : wreck()?.take(origin, rayDir, maxRange) ?? null;
        if (this.heroCity && this.loadedHubOrigin) {
          this._localGrabOrigin.set(
            origin.x - this.loadedHubOrigin[0],
            origin.y,
            origin.z - this.loadedHubOrigin[1]
          );
          const cityHit = this.heroCity.hijackNearestEntity(this._localGrabOrigin, rayDir, maxRange, cars);
          if (cityHit) {
            cityHit.x += this.loadedHubOrigin[0];
            cityHit.z += this.loadedHubOrigin[1];
            return cityHit;
          }
        }
        const wildAnimal = cars ? null : this.wildlife.hijackNearestWildlife(origin, rayDir, maxRange);
        if (wildAnimal) return wildAnimal;
        return this.infiniteWorld.hijackNearestWorldProp(origin, dir, maxRange, cars);
      },
      carveAndGrabBuildingChunk: (origin: THREE.Vector3, dir: THREE.Vector3, maxRange: number) =>
        this.buildingDestruction.grabChunkAlongRay(origin, dir, maxRange),
      carveBuildingAtImpact: (
        x: number,
        y: number,
        z: number,
        blastRadius: number,
        vx: number,
        vy: number,
        vz: number,
        maxEjectChunks?: number
      ) => {
        for (const [px, py, pz] of wreck()?.fell(x, z, blastRadius * 0.9) ?? []) this.godPhysics.effects.spawnWoodSplinters(px, py + 1.5, pz, 7);
        return this.buildingDestruction.carveAtImpact(
          x,
          y,
          z,
          blastRadius,
          vx,
          vy,
          vz,
          maxEjectChunks
        );
      },
      hitTestVoxelizedBuilding: (x: number, y: number, z: number, radius: number) =>
        this.buildingDestruction.hitTestVoxelizedCell(x, y, z, radius),
      damageTerrainAt: (x: number, z: number, radius: number, depth: number) => {
        if (this.landedPlanet !== 'earth') {
          const was = wreck()?.dig(x, z, radius, depth);
          if (was != null) this.godPhysics.effects.stampCrater(x, was, z, radius * 0.98, false, (px, pz) => this.getOutdoorGroundHeight(px, pz));
          return;
        }
        const y = this.getOutdoorGroundHeight(x, z);
        // A city stands on a flat pavement, so there only the broken slabs show; open country is dug out as well.
        const paved = this.onCityPad(x, z);
        const under = paved ? y : this.infiniteWorld.damageTerrainAt(x, z, radius, depth);
        if (under > -0.5) this.godPhysics.effects.stampCrater(x, under, z, paved ? Math.min(9, radius * 0.6) : radius * 0.98, paved, (px, pz) => this.getOutdoorGroundHeight(px, pz));
      },
      stepCollapses: (dt: number) => {
        const events = this.buildingDestruction.update(dt, this._worldPos);
        for (const e of events) if (e.kind === 'rest') this.life.fell(e.x, e.z, e.volume);
        return events;
      },
      inHeadset: () => this.xrSession !== null,
      wallAlongRay: (origin: THREE.Vector3, dir: THREE.Vector3, maxRange: number) =>
        this.buildingDestruction.wallAlongRay(origin, dir, maxRange),
      damagePlanetAt: (x: number, y: number, z: number, impactRadius: number) =>
        this.space.damageAt(x, y, z, impactRadius),
      witnessed: (x: number, z: number, heard: boolean) => {
        const seen = this.witnessed(x, z, heard);
        if (seen) this.life.seen();
        return seen;
      },
      hidden: (x: number, z: number) => this.sightBlocked(this._worldPos.x, this._worldPos.y, this._worldPos.z, x, z),
      triggerCityPanic: (worldX: number, worldZ: number, radius: number) => {
        this.story.harm(worldX, worldZ, radius * 0.3);
        if (this.landedPlanet !== 'earth') this.activePlanetSurface?.people?.panic(worldX, worldZ, radius);
        else if (this.heroCity && this.loadedHubOrigin) {
          this.heroCity.triggerPanic(
            worldX - this.loadedHubOrigin[0],
            worldZ - this.loadedHubOrigin[1],
            radius
          );
        }
        this.wildlife.scatterNearby(worldX, worldZ, radius * 1.15);
        const dist = Math.hypot(worldX - this._worldPos.x, worldZ - this._worldPos.z);
        const falloff = THREE.MathUtils.clamp(1 - dist / Math.max(80, radius * 4.5), 0, 1);
        if (falloff > 0.05) {
          this.addCameraShake(falloff * Math.min(0.95, radius / 95));
        }
      },
      shake: (amount) => this.addCameraShake(amount),
      startIncursion: () => this.startIncursion(),
      useRelic: (power, aim) => this.story.use(power.slice(6) as StoneKind | 'quiet', aim),
      restoreAllWorldEntities: () => {
        this.incursion.reset();
        this.buildingDestruction.resetAll();
        wreck()?.restore();
        this.infiniteWorld.resetTerrainDamage();
        this.heroCity?.restoreAllHijacked();
        this.wildlife.restoreAllHijacked();
        this.infiniteWorld.restoreAllHijackedProps();
        this.life.mended();
      },
      pulseHaptic: (handIdx: 0 | 1, intensity: number, durationMs: number) => {
        if (!this.xrSession && intensity > 0.25) {
          this.addCameraShake(intensity * 0.28);
        }
        const gp = handIdx === 0 ? this.xrLeftGamepad : this.xrRightGamepad;
        const actuator = gp?.hapticActuators?.[0] as
          | { pulse?: (value: number, duration: number) => Promise<boolean> }
          | undefined;
        if (actuator && typeof actuator.pulse === 'function') {
          try {
            void actuator.pulse(THREE.MathUtils.clamp(intensity, 0, 1), durationMs);
          } catch {
            // Ignore unsupported haptic actuator errors
          }
        }
      },
    };

    this.incursion = new Incursion(this.urbanUniforms.tfNoise, {
      effects: this.godPhysics.effects,
      audio: this.audio,
      ground: (x, z) => this.getOutdoorGroundHeight(x, z),
      shake: (amount) => this.addCameraShake(amount),
      panic: this.godBridge.triggerCityPanic,
      sky: (red) => {
        this.atmosphere.setPlanetOverride(red ? { skyZenith: '#140a10', skyHorizon: '#94492f', fogColor: '#4d2a24', sunColor: '#b05a38', cloudCover: 0, fog: [0.00012, 0.004, 0.000012, 9000] } : null);
        this.atmosphere.cloudGroup.visible = !red;
        // The streets overhead are lit from this side.
        if (red) this.atmosphere.hemiLight.groundColor.set('#b06a4c');
      },
      strike: () => {
        this.audio.playSonicBoom();
        this.audio.playExplosion(1.6);
        this.addCameraShake(1.4);
        this.godPhysics.effects.flash(this._worldPos.x, this._worldPos.y + 60, this._worldPos.z, 9000, '#ffb072', 900);
      },
      skin: () => this.space.earthSkin(),
      place: () => this.spacePlace,
      launch: () => {
        // Whoever got off the planet in time watches from where they are.
        if (this.space.active) { this.incursion.reset(); this.story.event('incursion-over'); this.space.meetTwin(0); return; }
        this.fadeTo('Thrown clear', () => {
        this.incursion.reset();
        this.story.event('incursion-over');
        this.leavePlanetSurface();
        if (!this.space.active) this.space.enter(new THREE.Vector3(0, 0, 0), this._scratchVec.set(0.5, 0.42, 0.76), null);
        const view = this.space.meetTwin(0), to = view.position.clone();
        to.sub(this.space.earthAt);
        this.flung = { from: to.clone().multiplyScalar(0.38), to, t: 0 };
        this.placeRig(this.flung.from.clone().add(this.space.earthAt), view.yaw, view.pitch);
      }, '#fff1dc');
      },
    });
    this.scene.add(this.incursion.group);
    this.driver = this.createDriver();
    this.items = this.createItems();
    this.story = new Story(this.storyWorld(), this.kept);
    this.life = new Life(this.lifeWorld(), this.kept);
    this.camera.add(this.ticker.mesh);
    this.space.onWonder = (shape, fallen) => {
      const work = { swarm: 'dyson', ring: 'ringworld', station: 'battlestation', forge: 'forgeworld' }[shape as string];
      if (fallen && work) this.life.report('space', { dyson: 'the Dyson swarm', ringworld: 'the ringworld', battlestation: 'the battle station', forgeworld: 'the forge world' }[work]!, 'Space');
      if (work) this.story.event(fallen ? 'megastructure-destroyed' : 'megastructure', work);
    };

    for (const root of [this.wildlife.group, this.godPhysics.group, this.worldEvents.group, this.buildingDestruction.group]) {
      manageInstancesIn(root, { maxDistance: 700, lodDistance: 45 });
    }

    this.interiorRoot = new THREE.Group();
    this.interiorRoot.name = 'WalkableInteriorRoot';
    this.interiorRoot.visible = false;
    this.scene.add(this.interiorRoot);
    // Interior meshes participate in the same structural damage system as their parent buildings.
    this.buildingDestruction.setDestructibleRoots([this.heroRoot, this.infiniteWorld.group, this.interiorRoot]);

    this.ringsGroup = new THREE.Group();
    this.ringsGroup.name = 'SkylineRingsGroup';
    this.scene.add(this.ringsGroup);

    // 3. WebXR Controllers + Glowing God Mode Energy Gauntlets + Interactive 3D VR Menu + Wrist HUD
    this.controller0 = this.buildVrController(0, '#38bdf8');
    this.controller1 = this.buildVrController(1, '#f59e0b');
    this.godHand0 = this.godPhysics.buildGodHandGauntlet('#38bdf8');
    this.godHand1 = this.godPhysics.buildGodHandGauntlet('#ef4444');
    this.godHand0.visible = false;
    this.godHand1.visible = false;
    this.controller0.add(this.godHand0);
    this.controller1.add(this.godHand1);
    this.controller0.add(this.gloves[0].group);
    this.controller1.add(this.gloves[1].group);
    this.flightRig.add(this.controller0, this.controller1);
    this.xrHands = [this.controller0, this.controller1];
    // The browser numbers controllers in the order they wake, so sort them by the hand they report.
    [this.controller0, this.controller1].forEach((controller, index) => {
      (controller as unknown as THREE.EventDispatcher<{ connected: { data: XRInputSource } }>).addEventListener('connected', ({ data }) => {
        const side = data.handedness === 'left' ? 0 : data.handedness === 'right' ? 1 : index;
        this.xrHands[side] = controller;
        this.attachHandTools(side, controller);
      });
    });

    this.vrMenu = new VrInteractiveMenu(this.renderer.capabilities.getMaxAnisotropy(), {
      onClick: (hand) => this.menuClick(hand),
      onSelectDestination: (dest) => {
        this.setDestination(dest);
        this.callbacks.onDestinationAutoChange(dest);
      },
      onChangeGameMode: (mode) => {
        this.setGameMode(mode);
        this.callbacks.onSyncConfigs?.({ gameMode: mode, vrConfig: { ...this.vrConfig } });
      },
      onChangeGodConfig: (next) => {
        this.updateGodConfig(next);
        this.callbacks.onSyncConfigs?.({ godConfig: next });
      },
      onRebuildWorld: () => {
        this.rebuildWorld();
      },
      onSpawnPreset: (preset) => this.spawnGodModePreset(preset),
      onDrive: (kind) => this.driveNew(kind),
      onItem: (kind) => this.giveItem(kind),
      onFlyToDoor: (type) => this.flyToBuildingDoor(type),
      onExitInterior: () => this.exitInterior(),
      onSelectFloor: (fl) => this.teleportToFloor(fl),
      onJumpCosmicRealm: (realm) => this.jumpToCosmicRealm(realm),
      onLandPlanet: (p) => this.landOnPlanet(p),
      onSmashPlanets: (a, b) => this.smashPlanets(a, b),
      onRestorePlanets: () => this.restorePlanets(),
      onReturnEarth: () => this.returnToEarth(),
      onQuest: (act, id) => this.questAct(act, id),
      onChangeShaderConfig: (next) => {
        this.updateShaderConfig(next);
        this.callbacks.onSyncConfigs?.({ shaderConfig: next });
      },
      onChangeAtmosphereConfig: (next) => {
        this.updateAtmosphereConfig(next);
        this.callbacks.onSyncConfigs?.({ atmosphereConfig: next });
      },
      onChangeVrConfig: (next) => {
        this.updateVrConfig(next);
        this.callbacks.onSyncConfigs?.({ vrConfig: next });
      },
      onResetCamera: () => this.resetCameraToDestination(this.destination),
      onExitVR: () => {
        void this.toggleVR();
      },
    });
    this.flightRig.add(this.vrMenu.group);

    this.vrDialoguePanel = new VrDialoguePanel(
      this.renderer.capabilities.getMaxAnisotropy(),
      (choiceId) => this.selectDialogueChoice(choiceId),
      () => this.closeDialogue()
    );
    this.flightRig.add(this.vrDialoguePanel.group);

    const wrist = this.buildWristHud();
    this.wristCtx = wrist.ctx;
    this.wristTexture = wrist.texture;
    this.wristPanel = wrist.mesh;
    this.updateWristHudCanvas(0, 0, 0);
    drawOverWorld(this.wristPanel);
    this.controller0.add(this.wristPanel);

    this.buildCourseRings(this.destination);
    this.resetCameraToDestination(this.destination);
    if (this.life.start) this.wakeAt(this.life.start);

    this.checkXrSupport();
    this.bindEvents();
    void this.warmUp();
  }

  /**
   * Runs the world without drawing it until the first city stands and every program it needs has linked.
   * Linking on demand would stall the first frames for the best part of a minute on a headset.
   */
  private async warmUp(): Promise<void> {
    const report = (done: number) => this.callbacks.onLoading?.(done);
    const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
    // The sky's light is part of every lit program, so it has to exist before the first one is built.
    this.updateSkyEnvironment(0, false);
    for (let i = 0; !this.heroCity && !this.disposed; i++) {
      this.tick();
      report(0.1 + 0.6 * (1 - Math.exp(-i / 40)));
      await pause(this.heroLoad?.compiling ? 12 : 0);
    }
    if (this.disposed) return;
    report(0.75);
    // Only what is on show: the rest compiles when it first appears.
    const shown = { traverse: (visit: (object: THREE.Object3D) => void) => this.scene.traverseVisible(visit), traverseVisible: () => {} } as unknown as THREE.Object3D;
    await Promise.race([this.post.compileAsync(this.renderer, shown, this.camera, this.scene).catch(() => {}), pause(40_000)]);
    if (this.disposed) return;
    this.warming = false;
    this.tick();
    report(1);
    this.startDesktopLoop();
  }

  private attachHandTools(side: number, controller: THREE.Object3D): void {
    controller.add(side ? this.godHand1 : this.godHand0);
    if (!side) controller.add(this.wristPanel);
    controller.add(this.gloves[side].group);
  }

  private buildVrController(index: number, accentHex: string): THREE.Group {
    const ctrl = this.renderer.xr.getController(index);
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -0.04),
      new THREE.Vector3(0, 0, -3.2),
    ]);
    const ray = new THREE.Line(
      rayGeo,
      new THREE.LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.58 })
    );
    drawOverWorld(ray);
    ray.renderOrder = 9002;
    ctrl.add(ray);
    return ctrl;
  }

  private buildWristHud(): {
    ctx: CanvasRenderingContext2D;
    texture: THREE.CanvasTexture;
    mesh: THREE.Mesh;
  } {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 200;
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.1),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        fog: false,
        toneMapped: false,
      })
    );
    mesh.position.set(0.055, 0.08, -0.045);
    mesh.rotation.set(-0.45, 0.25, 0);
    mesh.visible = false;
    return { ctx, texture, mesh };
  }

  private updateWristHudCanvas(alt: number, spd: number, hdg: number): void {
    const ctx = this.wristCtx;
    const isGod = this.gameMode === 'god-mode';
    const godStats = this.godPhysics.getStats();

    const place = this.activeInterior !== 'none' ? `Floor ${this.activeInteriorHandle?.getFloorIndex(this.flightRig.position.y) ?? 1}`
      : this.landedPlanet !== 'earth' ? this.activePlanetSurface?.name ?? '' : this.space?.active ? this.space.nearest.name : this.destination.name;
    const held = [godStats.grabbedLeftLabel, godStats.grabbedRightLabel].filter(Boolean).join(' and ');
    const now = this.nearNpcInfo && !this.activeDialogueSession ? `A: talk to ${this.nearNpcInfo.name.split(' ')[0]}`
      : this.vehicleHint() ?? (this.nearPortal && this.doorInReach() ? `A: into ${this.nearPortal.label}` : held ? `Holding ${held}` : this.story.goal ?? (isGod ? 'Grip grabs, trigger uses the power' : `Heading ${Math.round(hdg)}°`));

    ctx.clearRect(0, 0, 400, 200);
    ctx.fillStyle = 'rgba(19, 20, 23, 0.94)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(4, 4, 392, 192, 30);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PAPER;
    ctx.font = `600 27px ${HEAD}`;
    ctx.fillText(place, 24, 44, 230);
    ctx.textAlign = 'right';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillStyle = isGod ? GO : '#6fe0a5';
    ctx.fillText(isGod ? godStats.chaosScore.toLocaleString('en-US') : `$${this.life.view.money.toLocaleString('en-US')}`, 376, 42, 120);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244, 242, 238, 0.7)';
    ctx.font = `500 19px ${FONT}`;
    ctx.fillText(isGod ? `${godTools(true).find((t) => t.id === this.godConfig.power)?.label ?? ''}${this.godConfig.timeScale < 0.95 ? `, time ${this.godConfig.timeScale.toFixed(2)}x` : ''}` : `${formatAltitude(alt)}   ${formatSpeed(spd)}`, 24, 76, 352);
    ctx.fillStyle = PAPER;
    ctx.fillText(now, 24, 110, 352);

    ctx.fillStyle = this.vrMenu.isOpen ? 'rgba(255, 255, 255, 0.14)' : GO;
    ctx.beginPath();
    ctx.roundRect(18, 130, 364, 50, 25);
    ctx.fill();
    ctx.fillStyle = this.vrMenu.isOpen ? PAPER : INK;
    ctx.font = `600 20px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(this.vrMenu.isOpen ? 'Close menu' : 'Menu (X or Y)', 200, 162, 330);
    ctx.textAlign = 'left';

    this.wristTexture.needsUpdate = true;
  }

  private startSpatialPortalDissolve(tintHex: string, onSwap: () => void, duration = 0.48, label: string | null = null, city?: DestinationConfig): void {
    if (this.portalDissolve && !this.portalDissolve.swapped && !this.portalDissolve.city) {
      this.portalDissolve.onSwap();
    }
    this.portalDissolve = {
      progress: 0,
      duration,
      swapped: false,
      tintHex,
      label,
      onSwap,
      city,
    };
  }

  private updateSpatialPortalDissolve(dt: number): void {
    const pd = this.portalDissolve;
    if (!pd) return;
    pd.progress = Math.min(1, pd.progress + dt / pd.duration);
    const p = pd.progress;

    if (p >= 0.5 && pd.city && !pd.swapped && this.loadedHubId !== pd.city.id) {
      pd.progress = 0.5;
      this.atmosphere.setAtmosphereVeil(1, pd.tintHex);
      this.streamHeroHub(pd.city);
      return;
    }
    if (p >= 0.48 && !pd.swapped && pd.ready && !pd.ready()) {
      pd.progress = 0.48;
      this.atmosphere.setAtmosphereVeil(1, pd.tintHex);
      return;
    }
    if (p >= (pd.city ? 0.5 : 0.48) && !pd.swapped) {
      pd.swapped = true;
      pd.onSwap();
    }

    // Smooth camera-near spatial portal dissolve curve + exterior/interior lighting probe cross-fade
    const dissolveCurve = Math.sin(p * Math.PI);
    // A dark fade closes completely; the tinted door shimmer stays see-through.
    this.atmosphere.setAtmosphereVeil(pd.label ? Math.min(1, dissolveCurve * 1.25) : dissolveCurve * 0.92, pd.tintHex);

    if (p >= 1) {
      this.atmosphere.setAtmosphereVeil(0);
      this.portalDissolve = null;
      const next = this.nextTrip;
      this.nextTrip = null;
      next?.();
    }
  }

  private mountHeroHubAtWorldOrigin(dest: DestinationConfig): void {
    if (this.heroCity && this.loadedHubId === dest.id) return;

    this.abandonHeroLoad();
    this.installHeroCity(dest, buildHeroCity(dest.id, this.urbanUniforms, this.textures));
  }

  private abandonHeroLoad(): void {
    this.heroLoad?.city?.dispose();
    this.heroLoad = null;
  }

  /** Streams a city in while the player approaches: build in slices, compile in the background, then show it. */
  private streamHeroHub(dest: DestinationConfig): void {
    if (this.heroLoad?.dest.id !== dest.id) {
      this.abandonHeroLoad();
      this.heroLoad = { dest, stages: buildHeroCityInStages(dest.id, this.urbanUniforms, this.textures), city: null, mapping: null, map: null, toCompile: [], toUpload: [], compiling: 0 };
    }
    const load = this.heroLoad!;
    const deadline = performance.now() + (this.warming ? 30 : this.portalDissolve?.city ? HERO_LOAD_HIDDEN_SLICE_MS : HERO_LOAD_SLICE_MS);
    while (!load.city) {
      const step = load.stages.next();
      if (step.done) {
        load.city = step.value;
        load.mapping = mapStreets(step.value.group, step.value.crowdMetadata);
      }
      if (performance.now() >= deadline) return;
    }
    while (!load.map) {
      const step = load.mapping!.next();
      if (step.done) {
        load.map = step.value;
        load.toCompile = distinctMaterialObjects(load.city.group);
        load.toUpload = this.warmup.collect(load.city.group);
      }
      if (performance.now() >= deadline) return;
    }
    while (load.toCompile.length) {
      load.compiling++;
      const done = () => { load.compiling--; };
      this.post.compileAsync(this.renderer, load.toCompile.pop()!, this.camera, this.scene).then(done, done);
      if (performance.now() >= deadline) return;
    }
    if (load.toUpload.length) {
      this.warmup.upload(this.renderer, load.toUpload, deadline);
      return;
    }
    if (load.compiling > 0) return;
    // The old city, already far behind, is cleared a frame before the new one appears.
    if (this.heroCity) {
      this.unmountHeroHub();
      return;
    }
    this.heroLoad = null;
    this.destination = dest;
    this.installHeroCity(dest, load.city, load.map);
    this.buildCourseRings(dest);
    this.callbacks.onDestinationAutoChange(dest);
  }

  private installHeroCity(dest: DestinationConfig, city: HeroCityHandle, map?: StreetMap): void {
    this.unmountHeroHub();
    this.pavedStreets = pavedStreets(city.group, city.roadSpecs);
    street.map = map ?? finishMap(mapStreets(city.group, city.crowdMetadata));
    this.heroCity = city;
    applyWorldQualityPass(this.heroCity.group, { maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(), castShadows: false });
    this.loadedHubId = dest.id;
    this.loadedHubOrigin = [dest.worldOrigin[0], dest.worldOrigin[1]];
    this.heroRoot.position.set(dest.worldOrigin[0], 0, dest.worldOrigin[1]);
    this.heroRoot.add(this.heroCity.group);
    const extent = new THREE.Vector3();
    this.heroCity.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || mesh.name.startsWith('City')) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const radius = mesh.geometry.boundingSphere!.radius * mesh.getWorldScale(extent).x;
      mesh.castShadow = radius > 1.2 && !material.transparent;
      // Landmarks tall enough to show up in rivers and wet streets.
      if (radius > 14 && !material.transparent) mesh.layers.enable(REFLECTION_LAYER);
    });
    manageInstancesIn(this.heroCity.group, { maxDistance: 420, lodDistance: 32 });
    this.shadowKey.age = 1e9;
    this.heroBatcher = new StaticBatcher(this.heroCity.group);
    this.godPhysics.effects.fleet.setCountry(dest.country);
    this.godPhysics.effects.emergency.setCity(this.heroCity.roadSpecs, dest.worldOrigin[0], dest.worldOrigin[1], (axis, dir) => laneSide(dest.country, axis, dir));
    this.crowdBehavior.bindCity(
      this.heroCity.crowdMetadata,
      this.heroCity.crowdAgents,
      this.heroCity.moodCounts,
      (npcId, mood) => this.heroCity?.syncPedMoodVisual(npcId, mood)
    );
  }

  private unmountHeroHub(): void {
    this.incursion.reset();
    this.buildingDestruction.resetAll();
    this.closeDialogue();
    this.crowdBehavior.unbindCity();
    street.map = null;
    street.cars = [];
    this.godPhysics.effects.emergency.setCity([], 0, 0, () => 1);
    this.nearNpcSnapshot = null;
    this.nearNpcInfo = null;
    this.heroBatcher?.dispose();
    this.heroBatcher = null;
    if (this.heroCity) {
      this.heroRoot.remove(this.heroCity.group);
      this.heroCity.dispose();
      this.heroCity = null;
    }
    this.loadedHubId = null;
    this.loadedHubOrigin = null;
  }

  private disposeRings(): void {
    for (const r of this.ringMeshes) {
      r.outer.geometry.dispose();
      (r.outer.material as THREE.Material).dispose();
      r.inner.geometry.dispose();
      (r.inner.material as THREE.Material).dispose();
      r.beacon.geometry.dispose();
      (r.beacon.material as THREE.Material).dispose();
    }
    while (this.ringsGroup.children.length > 0) {
      this.ringsGroup.remove(this.ringsGroup.children[0]);
    }
    this.ringMeshes = [];
  }

  private buildCourseRings(dest: DestinationConfig): void {
    this.disposeRings();
    this.activeRingIndex = 0;
    this.ringsCollected = 0;
    this.score = 0;
    this.combo = 1;

    this.ringsGroup.position.set(dest.worldOrigin[0], 0, dest.worldOrigin[1]);

    dest.rings.forEach((r, idx) => {
      const group = new THREE.Group();
      group.position.set(r.x, r.y, r.z);
      const next = dest.rings[(idx + 1) % dest.rings.length];
      group.lookAt(next.x, next.y, next.z);

      const outerMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#38bdf8',
        emissiveIntensity: 1.6,
        roughness: 0.2,
        metalness: 0.8,
      });
      const innerMat = new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#f59e0b',
        emissiveIntensity: 1.4,
        roughness: 0.2,
        metalness: 0.7,
      });
      const outer = new THREE.Mesh(new THREE.TorusGeometry(r.radius, 1.35, 12, 36), outerMat);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(r.radius * 0.82, 0.55, 8, 28), innerMat);
      group.add(outer, inner);

      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 4.5, 340, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#f59e0b',
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      beacon.position.y = 140;
      beacon.visible = idx === 0;
      group.add(beacon);

      this.ringsGroup.add(group);
      this.ringMeshes.push({ group, outer, inner, beacon, collected: false });
    });

    this.ringsGroup.visible = this.gameMode === 'ring-run' && this.activeInterior === 'none';
  }

  public toggleVrMenu(): void {
    if (!this.vrMenu.isOpen && this.vrDialoguePanel.isOpen) {
      this.vrDialoguePanel.close();
    }
    this.vrMenu.toggle(this.camera, this.flightRig);
  }

  // ==================== WALKABLE NPC DIALOGUE SYSTEM (DESKTOP + QUEST 3 VR) ====================

  public startDialogueWithNearestNpc(): boolean {
    if (this.activeInterior === 'none' && this.story.greet()) return true;
    if (this.life.greet()) return true;
    if (this.activeInterior !== 'none' || !this.heroCity || !this.nearNpcSnapshot) {
      return false;
    }
    const snap = this.nearNpcSnapshot;
    const destId = this.loadedHubId ?? this.destination.id;
    const { runtime, session } = createNpcDialogueRuntime({
      destinationId: destId,
      cityLabel: this.destination.name,
      npcId: snap.npcId,
      archetype: snap.archetype,
      mood: snap.mood,
      wasBumped: snap.wasBumped,
      weatherLabel: this.activeWeatherLabel,
      timeOfDay: this.atmosphereConfig.preset,
      news: this.life.talkOfTheTown(),
      errand: this.life.jobless,
      sight: this.oddity(),
      along: this.life.companion?.npc === snap.npcId,
    }, this.acquaintances);
    this.audio.speak(session.line, session.voice ?? 0);

    this.activeDialogueRuntime = runtime;
    this.activeDialogueSession = session;
    this.heroCity.setConversingNpc(snap.npcId, this._localHeroPos);

    if (this.xrSession) {
      if (this.vrMenu.isOpen) this.vrMenu.close();
      this.vrDialoguePanel.open(this.camera, this.flightRig, session);
    }

    this.telemetryAccum = 1.0;
    return true;
  }

  /** What a passer-by would remark on first about the player as they are now. */
  private oddity(): string | null {
    const { playerScale } = this.vrConfig, height = this._worldPos.y - this.getOutdoorGroundHeight(this._worldPos.x, this._worldPos.z);
    if (playerScale > 3) return 'giant';
    if (playerScale < 0.5) return 'tiny';
    if (this.life.view.fine > 0) return 'wanted';
    if (this.buildingDestruction.getDamagedBuildingCount() > 2) return 'ruin';
    if (this.gameMode === 'god-mode' && this.godPhysics.getStats().chaosScore > 0) return 'god';
    if (height > 4.5 * playerScale && !this.driver.mine) return 'flying';
    if (/thunder|storm/i.test(this.activeWeatherLabel)) return 'storm';
    return this.atmosphereConfig.sunElevation < -3 ? 'night' : null;
  }

  public selectDialogueChoice(choiceId: string): void {
    if (this.story.speaking) { this.story.choose(choiceId); return; }
    if (this.life.speaking) { this.life.choose(choiceId); return; }
    if (!this.activeDialogueRuntime || !this.activeDialogueSession) return;
    if (choiceId === 'errand') { this.life.offer(this.activeDialogueSession.name, this.activeDialogueSession.npcId); return; }
    const npcId = this.activeDialogueSession.npcId;
    const { session, moodChange, doings } = advanceNpcDialogue(this.activeDialogueRuntime, choiceId, this.acquaintances);
    for (const doing of doings) {
      const [verb, n] = doing.split(' ');
      if (verb === 'tip') this.life.gift(Number(n), `From ${this.activeDialogueSession.name.split(' ')[0]}, for listening.`);
      else if (verb === 'rob') this.life.mug(Number(n));
      else if (verb === 'walk' || verb === 'part') this.life.walkWith(this.activeDialogueSession.name.split(' ')[0], verb === 'walk' ? npcId : null, this.activeDialogueSession.voice);
      else if (verb === 'show') this.life.show();
    }
    if (session) this.audio.speak(session.line, session.voice ?? 0);

    if (moodChange && this.heroCity) {
      this.heroCity.setNpcMood(npcId, moodChange);
    }

    if (!session) {
      this.closeDialogue();
      return;
    }

    this.activeDialogueSession = session;
    this.vrDialoguePanel.syncSession(session);
    this.telemetryAccum = 1.0;
  }

  public closeDialogue(): void {
    if (this.story.speaking) { this.story.hush(); return; }
    if (this.life?.speaking) { this.life.hush(); return; }
    if (!this.activeDialogueSession && !this.activeDialogueRuntime && !this.vrDialoguePanel.isOpen) {
      return;
    }
    this.activeDialogueRuntime = null;
    this.activeDialogueSession = null;
    this.audio.speak('', 0);
    this.heroCity?.setConversingNpc(null);
    this.vrDialoguePanel.close();
    this.telemetryAccum = 1.0;
  }

  // ==================== FLY-TO-DOOR BUILDING ENTRY & MULTI-FLOOR TRAVERSAL ====================

  private applyEnterInteriorImmediate(type: InteriorArchetype, seed = 1, label?: string): void {
    const nextLabel = label ?? null;
    const cameIn = this.activeInterior === 'none' ? this.nearDoor : null;
    if (this.activeInterior === 'none') {
      this.savedOutdoorPos.copy(this.flightRig.position);
      this.savedOutdoorYaw = this.yaw;
      this.savedOutdoorPitch = this.pitch;
      if (this.xrSession) {
        // In a headset the head stands and looks where it likes, whatever the rig says.
        this.camera.getWorldDirection(this._forward);
        this.savedOutdoorPos.set(this._worldPos.x, this.flightRig.position.y, this._worldPos.z);
        this.savedOutdoorYaw = Math.atan2(-this._forward.x, -this._forward.z);
      }
      this.enteredBy = this.nearDoor && this.nearDoor.at.distanceTo(this._worldPos) < 40 ? this.nearDoor : null;
    }

    if (this.activeInteriorHandle) {
      this.interiorRoot.remove(this.activeInteriorHandle.group);
      this.activeInteriorHandle.dispose();
      this.activeInteriorHandle = null;
    }

    const wx = this.savedOutdoorPos.x;
    const wz = this.savedOutdoorPos.z;
    const ox = this.destination.worldOrigin[0];
    const oz = this.destination.worldOrigin[1];
    const lat = this.destination.lat - (wz - oz) / 111320;
    const lng =
      this.destination.lng +
      (wx - ox) / (111320 * Math.max(0.15, Math.cos(THREE.MathUtils.degToRad(this.destination.lat))));
    const biomeKind = sampleInfiniteBiome(wx, wz);
    const nearest = findNearestWorldDestination(wx, wz);
    const geoContext: GeographicInteriorContext = {
      worldX: wx,
      worldZ: wz,
      lat,
      lng,
      biomeKind,
      biomeName: getInfiniteBiomeName(biomeKind),
      nearestCityName: nearest.dest.name,
      nearestCityTheme: nearest.dest.archTheme,
      distanceToCity: nearest.distance,
    };

    const handle = createInteriorScene(type, this.textures, seed, label, geoContext, cameIn ? this.photographDoorstep(cameIn) : null);
    applyWorldQualityPass(handle.group, { maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(), castShadows: !this.isSoftwareGl });
    this.activeInteriorHandle = handle;
    this.activeInterior = type;
    this.applyPlayerScale();
    this.activeBuildingLabel = nextLabel;
    this.interiorRoot.add(handle.group);
    this.interiorRoot.visible = true;

    const eyeH = this.getEffectiveEyeHeight(true);
    this.placeRig(new THREE.Vector3(handle.spawnPos.x, this.xrSession ? 0 : eyeH, handle.spawnPos.z), handle.spawnYaw, -0.04);
    this.targetVelocity.set(0, 0, 0);
    this.roll = 0;
    this.life.entered(type, this.enteredBy && this.enteredBy.door.label === label ? this.enteredBy.door : null);
    this.callbacks.onInteriorChange(type);
  }

  private applyExitInteriorImmediate(): void {
    if (this.activeInteriorHandle) {
      this.interiorRoot.remove(this.activeInteriorHandle.group);
      this.activeInteriorHandle.dispose();
      this.activeInteriorHandle = null;
    }
    this.interiorRoot.visible = false;
    this.activeInterior = 'none';
    this.applyPlayerScale();
    this.activeBuildingLabel = null;
    this.life.left();

    if (this.enteredBy) {
      // Out through the same door, facing the street.
      this.setDownBefore(this.enteredBy.at, this.enteredBy.yaw, 3.5, true);
    } else {
      this.placeRig(this.savedOutdoorPos, this.savedOutdoorYaw, THREE.MathUtils.clamp(this.savedOutdoorPitch, -Math.PI * 0.45, Math.PI * 0.45));
    }
    this.velocity.set(0, 0, 0);
    this.vrMenu.markDirty();
    this.callbacks.onInteriorChange('none');
  }

  public enterInterior(type: InteriorArchetype, seed = 1, label?: string): void {
    const nextLabel = label ?? null;
    if (this.portalDissolve?.city) return;
    if (this.activeInterior === type && this.activeBuildingLabel === nextLabel) return;
    this.closeDialogue();
    this.doorCooldown = 2.0;
    this.audio.playTeleportWhoosh();
    this.startSpatialPortalDissolve('#fff5e4', () => {
      this.applyEnterInteriorImmediate(type, seed, label);
    });
  }

  public exitInterior(): void {
    if (this.activeInterior === 'none') return;
    this.doorCooldown = 3.8;
    this.audio.playTeleportWhoosh();
    this.startSpatialPortalDissolve('#9ecdf7', () => {
      this.applyExitInteriorImmediate();
    });
  }

  public teleportToFloor(floorNumber: number): void {
    const h = this.activeInteriorHandle;
    if (!h) return;
    const idx = THREE.MathUtils.clamp(floorNumber - 1, 0, h.floorHeights.length - 1);
    const floorY = h.floorHeights[idx];
    const eyeH = this.xrSession ? 0 : this.getEffectiveEyeHeight(true);
    this.flightRig.position.y = floorY + eyeH;
    this.flightRig.position.x = THREE.MathUtils.clamp(this.flightRig.position.x, h.bounds.minX + 1, h.bounds.maxX - 3.5);
    this.flightRig.position.z = THREE.MathUtils.clamp(this.flightRig.position.z, h.bounds.minZ + 1, h.bounds.maxZ - 2.5);
    this.vrMenu.markDirty();
  }

  public flyToBuildingDoor(type: InteriorArchetype): void {
    const away = this.landedPlanet !== 'earth' || this.space.active;
    this.fadeTo('On the way', () => {
      if (away) this.arriveOnEarth(this.destination, 0);
      const portal = this.heroCity?.portals.find((p) => p.id === type);
      const streamed = portal ? null : this.infiniteWorld.getActivePortals().find((p) => p.id === type);
      if (!portal && !streamed) {
        this.applyEnterInteriorImmediate(type, 101);
        return;
      }
      const yaw = portal ? portal.mesh.rotation.y : streamed!.rotY;
      const door = portal ? this._scratchVec.copy(portal.position).add(this.heroRoot.position) : this._scratchVec.copy(streamed!.worldPos);
      this.setDownBefore(door, yaw, 7);
    }, undefined, away ? this.destination : undefined);
  }


  /** One picture of the street from the step of a door, for the room behind it to show through its glass. */
  private photographDoorstep(door: { at: THREE.Vector3; yaw: number }): THREE.Texture | null {
    if (door.at.distanceTo(this._worldPos) > 40) return null;
    const { renderer } = this, target = new THREE.WebGLRenderTarget(1024, 1024 / DOORSTEP.aspect, { type: THREE.HalfFloatType });
    const lens = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(Math.atan(DOORSTEP.tanY)) * 2, DOORSTEP.aspect, 0.3, 4000);
    lens.position.set(door.at.x + Math.sin(door.yaw) * 1.2, door.at.y + DOORSTEP.eye, door.at.z + Math.cos(door.yaw) * 1.2);
    lens.rotation.y = door.yaw + Math.PI;
    lens.layers.mask = this.camera.layers.mask;
    const before = renderer.getRenderTarget(), xr = renderer.xr.enabled, shadows = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, lens);
    renderer.setRenderTarget(before);
    renderer.xr.enabled = xr;
    renderer.shadowMap.autoUpdate = shadows;
    // The room keeps only the texture; dropping it drops the target.
    target.texture.addEventListener('dispose', () => target.dispose());
    return target.texture;
  }

  /** Stands the player a few metres outside a door, facing it; `yaw` is the way the door looks out. */
  private setDownBefore(door: THREE.Vector3, yaw: number, metres: number, leaving = false): void {
    const x = door.x + Math.sin(yaw) * metres, z = door.z + Math.cos(yaw) * metres;
    this.placeRig(new THREE.Vector3(x, this.getOutdoorGroundHeight(x, z) + (this.xrSession ? 0 : this.getEffectiveEyeHeight(false)), z), leaving ? yaw + Math.PI : yaw, 0);
  }

  // ==================== SPACE & OTHER WORLDS ====================

  public questAct(act: 'start' | 'drop' | 'choose', id: string): void {
    if (id.startsWith('life:')) this.life.act(act, id);
    else if (act === 'start') this.story.start(id);
    else if (act === 'drop') this.story.abandon();
    else this.story.choose(id);
  }

  /** Walks through the nearest door, if whoever looks after it has no objection. */
  private knock(): void {
    const near = this.nearPortal, door = this.nearDoor?.door;
    if (!near) return;
    if (door && door.label === near.label && !this.life.mayEnter(door)) { this.doorCooldown = 3; return; }
    this.enterInterior(near.id, near.seed ?? 1, near.label);
  }

  /** Puts the player at a saved place, in whichever city it belongs to. */
  private wakeAt(at: Spot): void {
    const { dest } = findNearestWorldDestination(at.x, at.z);
    if (dest.id !== this.destination.id) {
      this.destination = dest;
      this.buildCourseRings(dest);
      this.callbacks.onDestinationAutoChange(dest);
    }
    this.resetCameraToDestination(dest);
    this.placeRig(this._scratchVec.set(at.x, at.y + (this.xrSession ? 0 : this.getEffectiveEyeHeight(false)), at.z).clone(), at.yaw, 0);
    this.doorCooldown = 4;
  }

  /** What everyday life may ask of the engine. */
  private lifeWorld(): LifeWorld {
    const near = (reach: number, x: number, z: number) => Math.hypot(x - this._worldPos.x, z - this._worldPos.z) < reach, { emergency } = this.godPhysics.effects;
    const law = { near: false, looking: false };
    return {
      ...this.storyWorld(),
      busy: () => this.story.speaking || this.activeDialogueRuntime !== null,
      god: () => this.gameMode === 'god-mode',
      night: () => this.atmosphereConfig.sunElevation < 0,
      doors: () => (this.heroCity && this.loadedHubOrigin ? this.heroCity.portals.map((p) => ({ type: p.id, label: p.label, seed: p.seed ?? 1, x: p.position.x + this.loadedHubOrigin![0], y: p.position.y, z: p.position.z + this.loadedHubOrigin![1], yaw: p.mesh.rotation.y })) : []),
      enter: (door) => this.enterInterior(door.type as InteriorArchetype, door.seed, door.label),
      kerb: (door, count) => {
        const { map } = street, [ox, oz] = this.loadedHubOrigin ?? [0, 0], found: Spot[] = [], s = Math.sin(door.yaw), c = Math.cos(door.yaw);
        // Along the pavement, as near the road as there is room, leaving the way to the door clear.
        for (let along = 5; along < 70 && found.length < count; along += 0.5) for (const side of [1, -1]) {
          if (found.length >= count || found.some((f) => Math.abs((f.x - door.x) * c - (f.z - door.z) * s - along * side) < 5.8)) continue;
          for (let out = 11; out >= 2; out -= 0.5) {
            const x = door.x + s * out + c * along * side, z = door.z + c * out - s * along * side, onPad = this.onCityPad(x, z);
            const clear = [-1.7, 0, 1.7].every((k) => { const px = x + c * k - ox, pz = z - s * k - oz; return !map || !onPad || (map.open(px, pz, 1) && !map.road(px + s * 0.9, pz + c * 0.9) && !map.road(px - s * 0.9, pz - c * 0.9)); });
            if (!clear) continue;
            found.push({ x, y: this.getOutdoorGroundHeight(x, z), z, yaw: door.yaw + Math.PI / 2 });
            break;
          }
        }
        return found;
      },
      witnessed: (x, z) => this.witnessed(x, z, false),
      report: (x, z, severity) => emergency.report(x, z, severity, false),
      police: () => {
        law.near = emergency.units.some((u) => u.active && !u.hijacked && u.kind === 'police' && u.parked && near(55, u.x, u.z));
        law.looking = emergency.heat > 0.05;
        return law;
      },
      panic: (x, z, reach) => this.godBridge.triggerCityPanic(x, z, reach),
      sleep: () => {
        const preset = this.atmosphereConfig.sunElevation < 5 ? 'crisp-noon' : 'night', next = { ...this.atmosphereConfig, ...TIME_OF_DAY_PRESETS[preset], preset } as AtmosphereConfig;
        this.startSpatialPortalDissolve('#020308', () => { this.updateAtmosphereConfig(next); this.callbacks.onSyncConfigs?.({ atmosphereConfig: next }); }, 1.6, preset === 'night' ? 'Later that night' : 'Good morning');
      },
      travel: (to) => {
        const { dest } = findNearestWorldDestination(to.x, to.z);
        this.fadeTo('Home', () => {
          if (this.landedPlanet !== 'earth' || this.space.active || this.destination.id !== dest.id) this.arriveOnEarth(dest, 0);
          this.wakeAt(to);
        }, undefined, dest);
      },
      bring: (npc) => this.crowdBehavior.bring(npc),
      city: () => (this.heroCity && this.loadedHubOrigin && this.landedPlanet === 'earth' ? { root: this.heroCity.group, hub: this.loadedHubId!, x: this.loadedHubOrigin[0], z: this.loadedHubOrigin[1], known: this.destination.heroLandmarks[0] } : null),
      wrecked: () => this.godPhysics.wrecks,
    };
  }

  /** What the story may ask of the engine. */
  private storyWorld(): StoryWorld {
    const free = (x: number, z: number): boolean => {
      if (this.landedPlanet !== 'earth') return !this.activePlanetSurface?.solids.some((b) => pushOut(b, x, z, 1.5));
      const [ox, oz] = this.loadedHubOrigin ?? [0, 0];
      if (this.loadedHubOrigin && this.onCityPad(x, z)) return street.map ? street.map.open(x - ox, z - oz, 1.8) && this.getOutdoorGroundHeight(x, z) > -0.5 : true;
      const y = this.getOutdoorGroundHeight(x, z);
      return y > -0.4 && y < 400;
    };
    return {
      scene: this.scene, eye: this._worldPos, sound: this.audio, free,
      wall: (x, y, z) => {
        // shortcut: the map knows no heights, so every building counts as twelve metres tall; use the colliders if fights on roofs are wanted.
        if (y - this.getOutdoorGroundHeight(x, z) > 12) return false;
        if (this.landedPlanet !== 'earth') return Boolean(this.activePlanetSurface?.solids.some((b) => pushOut(b, x, z, 0)));
        const [ox, oz] = this.loadedHubOrigin ?? [0, 0];
        return Boolean(this.loadedHubOrigin && street.map && this.onCityPad(x, z) && street.map.solid(x - ox, z - oz));
      },
      facing: () => { this.camera.getWorldDirection(this._forward); return Math.atan2(-this._forward.x, -this._forward.z); },
      ground: (x, z) => this.getOutdoorGroundHeight(x, z),
      where: () => {
        const home = this.landedPlanet === 'earth', hall = this.landedPlanet === 'hall', surface = this.activePlanetSurface, near = surface?.people?.near(this._worldPos), [x, z] = this.loadedHubOrigin ?? [0, 0];
        return {
          on: this.portalDissolve ? null : this.space.active ? 'space' : this.activeInterior !== 'none' ? 'inside' : home ? (this.incursion.running ? null : 'earth') : hall ? 'earth' : 'world',
          place: this.space.active ? this.space.nearest.name : home ? this.destination.name : surface?.name ?? '', hub: this.heroCity ? this.loadedHubId : null,
          spot: this.space.active ? this.space.nearest.id : home ? this.loadedHubId : this.landedPlanet, kind: surface?.kind ?? null, from: home ? { x, z } : surface?.spawn ?? { x: 0, z: 0 }, folk: near && Math.abs(near.y - this._worldPos.y) < 6 ? near : null,
        };
      },
      show: (session) => {
        this.activeDialogueRuntime = null;
        this.activeDialogueSession = session;
        // Without a voice of their own, a name always gets the same one.
        this.audio.speak(session?.line ?? '', session?.voice ?? [...(session?.name ?? '')].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7));
        this.heroCity?.setConversingNpc(null);
        this.telemetryAccum = 1;
        if (!this.xrSession) return;
        if (!session) this.vrDialoguePanel.close();
        else if (this.vrDialoguePanel.isOpen) this.vrDialoguePanel.syncSession(session);
        else { if (this.vrMenu.isOpen) this.vrMenu.close(); this.vrDialoguePanel.open(this.camera, this.flightRig, session); }
      },
      fade: (label, change) => this.fadeTo(label, change),
      wear: (dress, burns) => {
        if (dress?.hall) {
          if (this.landedPlanet === 'earth') this.beforeHall.copy(this.flightRig.position);
          this.standOn(createUnlitHall(burns));
          const { x, z, yaw } = this.activePlanetSurface!.spawn;
          this.velocity.set(0, 0, 0);
          this.placeRig(this._scratchVec.set(x, this.xrSession ? 0 : this.getEffectiveEyeHeight(false), z), yaw, 0);
        } else if (this.landedPlanet === 'hall') {
          this.leavePlanetSurface();
          this.placeRig(this.beforeHall, this.yaw, 0);
        }
        this.ownSky ??= { atmosphere: this.atmosphereConfig, look: this.shaderConfig.look };
        const { atmosphere, look } = this.ownSky, sun = dress && TIME_OF_DAY_PRESETS[dress.preset];
        this.updateAtmosphereConfig(dress && sun ? { ...atmosphere, ...sun, preset: dress.preset, weather: dress.weather, hazeDensity: dress.haze } : atmosphere);
        this.updateShaderConfig({ ...this.shaderConfig, look: dress?.look ?? look });
        if (!dress) this.ownSky = null;
      },
      put: (x, y, z) => this.placeRig(this._scratchVec.set(x, y + (this.xrSession ? 0 : this.getEffectiveEyeHeight(false)), z), this.yaw, 0),
      go: (place) => {
        const at = place.indexOf(':'), kind = place.slice(0, at), id = place.slice(at + 1);
        if (kind === 'great') this.flyToSpace(`${capital().id}.${id}` as BodyId, "To Hoag's Object");
        else if (kind === 'world') this.landOnPlanet(id as Exclude<PlanetId, 'earth'>);
        else if (kind === 'space') this.flyToSpace(id as BodyId, 'Back the way you came');
        else this.jumpToCosmicRealm(place as CosmicRealm);
      },
      corner: () => {
        if (!this.heroCity || !this.loadedHubOrigin || !street.map) return null;
        if (this.storyCorner?.hub === this.loadedHubId) return this.storyCorner;
        const [ox, oz] = this.loadedHubOrigin, { spawnPos, spawnLookAt } = this.destination, from = Math.atan2(spawnPos[0] - spawnLookAt[0], spawnPos[2] - spawnLookAt[2]);
        // Beside the pavement, out of the stream of people, on the side visitors come from.
        for (let k = 0; k < 400; k++) {
          const r = 14 + k * 0.4, a = from + k * 2.4, x = Math.sin(a) * r, z = Math.cos(a) * r;
          if (street.map.open(x, z, 2.7) && !street.map.road(x, z) && this.getOutdoorGroundHeight(ox + x, oz + z) > -0.5) return (this.storyCorner = { hub: this.loadedHubId, x: ox + x, z: oz + z });
        }
        return null;
      },
      incursion: () => this.startIncursion(),
      crowd: (x, z, reach) => {
        const spots: number[] = [], [ox, oz] = this.loadedHubOrigin ?? [0, 0];
        for (const p of this.heroCity?.crowdAgents ?? []) if (!p.away && !p.hijacked && p.mode !== 'in-car' && Math.hypot(p.x + ox - x, p.z + oz - z) < reach) spots.push(p.x + ox, p.z + oz);
        return spots;
      },
      burst: (x, y, z, size) => { this.godPhysics.effects.flash(x, y, z, 40 * size, '#ffb46a', 14); this.godPhysics.effects.spawnSparks(x, y, z, Math.round(26 * size)); },
      blast: (x, y, z) => { for (const [reach, push] of [[120, 78], [60, 60]]) this.godPhysics.detonateShockwave(x, y + 0.5, z, reach, push, this.godConfig, this.godBridge); },
      still: () => {
        const stopped = this.godConfig.timeScale > 0.05, god = { ...this.godConfig, timeScale: stopped ? 0.02 : 1 };
        this.updateGodConfig(god);
        this.callbacks.onSyncConfigs?.({ godConfig: god });
        return stopped;
      },
      mend: () => this.rebuildWorld(),
      swap: (x, y, z) => {
        const was = this.godBridge.hijackNearestWorldEntity(this._scratchVec.set(x, y + 0.8, z), null, 14);
        if (!was) return null;
        // People and animals become plants and rocks; machines and furniture come alive.
        const alive = was.organic, species = (['elephant', 'giraffe', 'rhino', 'zebra', 'camel'] as const)[Math.floor(Math.random() * 5)];
        this.godPhysics.spawnBodyFromSpec(alive
          ? { ...was, kind: 'boulder', label: 'A quiet stone', scaleX: 1.1, scaleY: 0.9, scaleZ: 1, colorHex: '#a79c8c', mass: 3, organic: false, subKind: undefined }
          : { ...was, kind: 'animal', label: species, scaleX: 1, scaleY: 1, scaleZ: 1, colorHex: '#ffffff', mass: 4, organic: true, subKind: species });
        return alive ? 'stone' : species;
      },
      follow: (x, z) => this.crowdBehavior.follow(x - (this.loadedHubOrigin?.[0] ?? 0), z - (this.loadedHubOrigin?.[1] ?? 0)),
      raise: (x, z) => this.godPhysics.raise(x, z, 22, (bx, by, bz) => {
        this.heroCity?.standUp(bx - (this.loadedHubOrigin?.[0] ?? 0), bz - (this.loadedHubOrigin?.[1] ?? 0));
        this.godPhysics.effects.flash(bx, by + 1, bz, 22, '#c9b4ff', 9);
      }),
      buzz: (strength) => { this.godBridge.pulseHaptic?.(0, strength, 90); this.godBridge.pulseHaptic?.(1, strength, 90); },
      pay: (amount, why) => this.life.gift(amount, why),
    };
  }
  private readonly beforeHall = new THREE.Vector3();
  private storyCorner: { hub: string | null; x: number; z: number } | null = null;

  private leaveSpace(): void {
    if (!this.space.active) return;
    this.space.leave();
    // Sunlight and shadows were set up for the vacuum: bring back the ones for the ground.
    this.atmosphere.setPlanetOverride(null);
    this.shadowKey.age = 1e3;
  }

  /** Which buildings can be broken, and the colour of the ground dug up. */
  private setBreakable(roots: THREE.Object3D[], soil?: string): void {
    this.buildingDestruction.setDestructibleRoots(roots);
    this.godPhysics.effects.setSoil(soil);
  }

  private leavePlanetSurface(): void {
    if (!this.activePlanetSurface) return;
    // What was broken there stays there.
    this.godPhysics.resetWorld(this.godBridge);
    this.setBreakable([this.heroRoot, this.infiniteWorld.group, this.interiorRoot]);
    this.planetRoot.remove(this.activePlanetSurface.group);
    this.activePlanetSurface.dispose();
    this.activePlanetSurface = null;
    this.landedPlanet = 'earth';
    this.planetRoot.visible = false;
    this.atmosphere.setPlanetOverride(null);
  }

  /** Sets the player down somewhere new, at rest and looking the given way. */
  private placeRig(position: THREE.Vector3, yaw: number, pitch: number): void {
    this.manualOverride = true;
    this.flightRig.position.copy(position);
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = pitch;
    this.velocity.set(0, 0, 0);
    this.walkVerticalVel = 0;
    if (this.xrSession) {
      // Turn the rig so that wherever the head points now becomes the given bearing, and
      // move it so the head, not the middle of the play area, stands on the spot.
      this._euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.flightRig.rotation.y = yaw - this._euler.y;
      this._scratchVec.copy(this.camera.position).setY(0).multiplyScalar(this.flightRig.scale.x).applyAxisAngle(this._up, this.flightRig.rotation.y);
      this.flightRig.position.sub(this._scratchVec);
    }
    this.vrMenu.markDirty();
  }

  /** Short fade to black, the change while nothing is visible, and back. */
  private nextTrip: (() => void) | null = null;
  /** `ready` holds the dark until it says yes. */
  private fadeTo(label: string, change: () => void, tint = '#020308', city?: DestinationConfig, ready?: () => boolean): void {
    if (this.activeInterior !== 'none') this.exitInterior();
    const trip = this.portalDissolve;
    if (trip?.city && !trip.swapped && city) {
      Object.assign(trip, { label, onSwap: change, city });
      return;
    }
    if (trip?.label) {
      // Already on the way somewhere: go to the latest choice once this trip has landed.
      this.nextTrip = () => this.fadeTo(label, change, tint, city, ready);
      return;
    }
    this.startSpatialPortalDissolve(tint, change, 0.9, label, city);
    this.portalDissolve!.ready = ready;
    this.audio.playTeleportWhoosh();
  }

  public flyToSpace(target: BodyId | 'orbit' | 'asteroids' | 'galaxies' | 'andromeda', label: string, radii?: number): void {
    this.fadeTo(label, () => {
      const [x, z] = this.destination.worldOrigin;
      this.incursion.reset();
      this.leavePlanetSurface();
      if (!this.space.active) {
        const { lat, lng } = this.destination;
        // Lit from over the visitor's shoulder, whatever the hour below; the station keeps the city beneath it.
        this.space.enter(new THREE.Vector3(x, 0, z), this._scratchVec.set(0.5, 0.42, 0.76), target === 'orbit' ? { lat, lng, x, z } : null);
      }
      const view = this.space.viewpoint(target, radii);
      this.placeRig(view.position, view.yaw, view.pitch);
    });
  }

  /** Drops one world onto another and takes the player to where it can be seen. */
  public smashPlanets(a: BodyId, b: BodyId): void {
    if (a === b) return;
    this.fadeTo('Into the path', () => {
      this.leavePlanetSurface();
      if (!this.space.active) this.space.enter(new THREE.Vector3(0, 0, 0), this._scratchVec.set(0.5, 0.42, 0.76), null);
      const view = this.space.smash(a, b);
      this.placeRig(view.position, view.yaw, view.pitch);
    });
  }

  public restorePlanets(): void {
    this.space.restore();
    this.vrMenu.markDirty();
  }

  /** In space the grab tool takes hold of whole worlds. */
  private updateSpaceGrab(dt: number): void {
    if (!this.space.active || this.gameMode !== 'god-mode' || this.portalDissolve) return;
    if (this.xrSession) {
      for (const idx of [0, 1] as const) {
        const ctrl = this.xrHands[idx], gp = idx === 0 ? this.xrLeftGamepad : this.xrRightGamepad;
        const pos = idx === 0 ? this._handPos0 : this._handPos1, dir = idx === 0 ? this._handDir0 : this._handDir1;
        ctrl.getWorldPosition(pos);
        dir.set(0, 0, -1).applyQuaternion(ctrl.getWorldQuaternion(this._handQuat)).normalize();
        const down = (gp?.buttons[1]?.value ?? 0) > 0.55, before = this.xrGripPrev[idx];
        this.xrGripPrev[idx] = down;
        if (down && !before) { if (this.space.grab(idx, pos, dir)) this.godBridge.pulseHaptic?.(idx, 0.5, 60); }
        else if (down) this.space.carry(idx, pos, dir, 0, dt);
        else if (before) this.letGoOfWorld(idx);
      }
    } else if (this.spaceHolding) {
      this.camera.getWorldPosition(this._desktopAimPos);
      this.space.carry(2, this._desktopAimPos, this._desktopAimDir, 0, dt);
    }
  }

  private letGoOfWorld(hand: number): void {
    const course = this.space.release(hand);
    if (course?.far) this.smashPlanets(course.a, course.b);
  }

  /** Metres above the landing site where a visitor comes out of the sky, and how long they take from there. */
  private descent: { from: number; to: number; t: number } | null = null;

  /** Brings the player down on a world: by themselves from a menu, at their own hands when they flew there. */
  public landOnPlanet(planetId: Exclude<PlanetId, 'earth'>, flying = false): void {
    if (planetId === 'tesseract') { this.enterTesseract(); return; }
    if (!canLand(planetId)) return;
    const wasGoing = this._scratchVec.copy(this.velocity).clampLength(0, 260).clone(), { yaw: heading } = this;
    // Bodies for whoever lives there are sculpted in the background meanwhile; six seconds at most, then here.
    const people = peopleOf(planetId), latest = performance.now() + 6000;
    let ready = !people;
    if (people) void mouldAhead(people).then(() => { ready = true; });
    this.fadeTo('Landing', () => {
      // The new ground must not start out with the craters of the old.
      this.godPhysics.resetWorld(this.godBridge);
      const surface = createPlanetarySurface(planetId, this.textures);
      this.standOn(surface);
      this.story.event('land', planetId);
      const { x, z, yaw } = surface.spawn, ground = surface.getGroundHeightAt(x, z) + (this.xrSession ? 0 : this.getEffectiveEyeHeight(false)), high = flying ? 1500 : 420;
      this.placeRig(this._scratchVec.set(x, ground + high, z), flying ? heading : yaw, flying ? -0.5 : -0.22);
      if (flying) this.velocity.copy(wasGoing);
      else this.descent = { from: ground + high, to: ground, t: 0 };
    }, undefined, undefined, () => ready || performance.now() > latest);
  }

  private standOn(surface: PlanetarySurfaceHandle): void {
    this.leavePlanetSurface();
    this.incursion.reset();
    this.activePlanetSurface = surface;
    this.landedPlanet = surface.planetId;
    if (surface.wreck) this.setBreakable(surface.wreck.roots, surface.wreck.soil);
    if (this.godConfig.power === 'incursion') {
      const next = { ...this.godConfig, power: 'meteor' as const };
      this.updateGodConfig(next);
      this.callbacks.onSyncConfigs?.({ godConfig: next });
    }
    this.leaveSpace();
    this.shadowKey.age = 1e3;
    this.planetRoot.add(surface.group);
    this.planetRoot.visible = true;
    this.heroRoot.visible = false;
    this.infiniteWorld.group.visible = false;
    this.atmosphere.setPlanetOverride({
      skyZenith: surface.skyZenith,
      skyHorizon: surface.skyHorizon,
      fogColor: surface.fogColor,
      sunColor: surface.sunColor,
      airless: surface.airless,
      fog: surface.fog,
      sunHeight: surface.sunHeight,
      cloudCover: surface.airless ? 0 : CLOUDS[surface.kind ?? surface.planetId] ?? 0,
    });
  }

  /** Past the horizon, where the inside of the hole is a place. The way out leads to Saturn. */
  private enterTesseract(): void {
    this.fadeTo('Past the horizon', () => {
      this.story.event('tesseract');
      this.standOn(createTesseract(() => this.flyToSpace('saturn', 'Through the wormhole')));
      this.velocity.set(0, 0, 0);
      const { x, z, yaw } = this.activePlanetSurface!.spawn;
      this.placeRig(this._scratchVec.set(x, x - (this.xrSession ? 1.6 : 0), z), yaw, 0);
    });
  }

  private updateDescent(dt: number): void {
    const { descent } = this;
    if (!descent) return;
    // A push on the stick takes over.
    if (this.portalDissolve && !this.portalDissolve.swapped) return;
    if (this.landedPlanet === 'earth' || this.velocity.lengthSq() > 9) { this.descent = null; return; }
    descent.t = Math.min(1, descent.t + dt / 7);
    // Quick at first, then settling onto the ground.
    this.flightRig.position.y = descent.to + (descent.from - descent.to) * (1 - descent.t) ** 2.4;
    this.targetPitch = -0.22 * (1 - descent.t);
    if (descent.t >= 1) this.descent = null;
  }

  public returnToEarth(): void {
    this.fadeTo(`Back to ${this.destination.name}`, () => this.arriveOnEarth(this.destination, 0), undefined, this.destination);
  }

  private arriveOnEarth(dest: DestinationConfig, height: number): void {
    this.leavePlanetSurface();
    this.leaveSpace();
    this.destination = dest;
    this.mountHeroHubAtWorldOrigin(dest);
    this.buildCourseRings(dest);
    this.resetCameraToDestination(dest);
    if (height > 0) {
      this.flightRig.position.y = height;
      this.manualOverride = true;
    }
    this.callbacks.onDestinationAutoChange(dest);
    this.vrMenu.markDirty();
  }

  /** Keeps the space system around the player: leaving the map, coming back to it, and landing. */
  private updateSpaceTravel(): void {
    const rig = this.flightRig.position;
    if (this.landedPlanet !== 'earth') {
      const left = this.landedPlanet;
      if (this._worldPos.y > 2000 && !this.portalDissolve && left !== 'tesseract' && left !== 'hall') this.flyToSpace(left, 'Leaving orbit', 1.7);
      return;
    }
    if (!this.space.active) {
      if (this._worldPos.y < 900) {
        const { dest } = findNearestWorldDestination(this._worldPos.x, this._worldPos.z);
        Object.assign(this.spacePlace, { lat: dest.lat, lng: dest.lng, x: dest.worldOrigin[0], z: dest.worldOrigin[1] });
      }
      if (this._worldPos.y > LEAVE_EARTH_AT) this.space.enter(this._worldPos, this.atmosphere.sunDir, this.spacePlace);
      return;
    }
    const held = this.space.keepOut(rig);
    if (held) this.velocity.multiplyScalar(0.5);
    if (rig.lengthSq() > 5000 * 5000) {
      this.space.shift(rig);
      rig.set(0, 0, 0);
      this.driver.carry();
    }
    this.camera.getWorldPosition(this._worldPos);
    const { id, height, radius } = this.space.nearest;
    if (this.portalDissolve) return;
    if (this.space.wrecked(id)) return;
    if (id === 'earth' && height < REJOIN_EARTH_AT) {
      const map = this.space.mapPosition(this._worldPos);
      if (map) {
        rig.add(map.sub(this._worldPos));
        this.driver.carry();
        this.camera.getWorldPosition(this._worldPos);
        this.leaveSpace();
      } else {
        const dest = this.space.destinationBelow(this._worldPos);
        this.fadeTo(`Descending to ${dest.name}`, () => this.arriveOnEarth(dest, 1200), undefined, dest);
      }
    } else if (id === 'blackhole') {
      if (height < radius * 0.45) this.enterTesseract();
    } else if (canLand(id) && height < radius * 0.06) this.landOnPlanet(id, true);
  }

  /** Places keep their climate, but not one endless day: each quarter of an hour brings its own weather. */
  private resolveEffectiveWeather(biomeKind: InfiniteBiomeKind, distToNearestHub: number): { weather: ResolvedWeather; targets?: BiomeWeatherTargets } {
    const usual = this.usualWeather(biomeKind, distToNearestHub);
    if (this.landedPlanet !== 'earth' || this.atmosphereConfig.weather !== 'auto' || !usual.targets || !(usual.weather in SPELL_SHARE)) return usual;
    const place = distToNearestHub < 1500 && this.loadedHubId ? hash3(this.loadedHubId.length, this.loadedHubId.charCodeAt(0), this.loadedHubId.charCodeAt(2)) * 1e6 : biomeKind.length;
    const roll = hash3(place, Math.floor(performance.now() / 900_000) + this.weatherSeed, 5);
    if (roll < SPELL_SHARE[usual.weather]!) return usual;
    return { weather: roll > 0.75 ? 'clear' : 'partly-cloudy', targets: { ...usual.targets, rain: 0, storm: 0, snow: 0, sand: 0, fog: Math.min(usual.targets.fog, 0.16), wetness: usual.targets.wetness * 0.3, windStrength: 0.7 } };
  }

  private usualWeather(
    biomeKind: InfiniteBiomeKind,
    distToNearestHub: number
  ): { weather: ResolvedWeather; targets?: BiomeWeatherTargets } {
    if (this.landedPlanet !== 'earth') {
      const still = { rain: 0, storm: 0, snow: 0, fog: 0, sand: 0, wetness: 0, snowCover: 0, windStrength: 0, fogTintHex: this.activePlanetSurface?.fogColor ?? '#000000' };
      switch (this.landedPlanet) {
        case 'mars': return { weather: 'clear', targets: { ...still, fog: 0.18, sand: 0.2, windStrength: 1 } };
        case 'venus': return { weather: 'overcast', targets: { ...still, fog: 0.5, windStrength: 0.3 } };
        case 'titan': return { weather: 'fog', targets: { ...still, fog: 0.55, windStrength: 0.4 } };
      }
      switch (this.activePlanetSurface?.kind) {
        case 'toxic': return { weather: 'fog', targets: { ...still, fog: 0.45, windStrength: 0.4 } };
        case 'dunes': return { weather: 'clear', targets: { ...still, sand: 0.22, windStrength: 1.1 } };
        case 'ice': return this.activePlanetSurface.airless ? { weather: 'clear', targets: still } : { weather: 'snow', targets: { ...still, snow: 0.45, windStrength: 0.7 } };
        default: return { weather: 'clear', targets: { ...still, windStrength: this.activePlanetSurface?.airless ? 0 : 0.4 } };
      }
    }
    if (this.atmosphereConfig.weather !== 'auto') {
      return { weather: this.atmosphereConfig.weather };
    }

    // Landmark-aware dynamic biome weather!
    if (this.loadedHubId && distToNearestHub < 1500) {
      if (this.loadedHubId === 'swiss-alps' || this.loadedHubId === 'reykjavik') {
        return {
          weather: 'snow',
          targets: { rain: 0, storm: 0, snow: 0.88, fog: 0.56, sand: 0, wetness: 0.28, snowCover: 0.9, windStrength: 1.15, fogTintHex: '#dce8f5' },
        };
      }
      if (this.loadedHubId === 'london') {
        return {
          weather: 'rain',
          targets: { rain: 0.82, storm: 0.18, snow: 0, fog: 0.62, sand: 0, wetness: 0.96, snowCover: 0, windStrength: 1.35, fogTintHex: '#94a6b8' },
        };
      }
      if (this.loadedHubId === 'san-francisco') {
        return {
          weather: 'fog',
          targets: { rain: 0, storm: 0, snow: 0, fog: 0.86, sand: 0, wetness: 0.52, snowCover: 0, windStrength: 0.72, fogTintHex: '#d5e0eb' },
        };
      }
      if (this.loadedHubId === 'giza' || this.loadedHubId === 'dubai') {
        return {
          weather: 'clear',
          targets: { rain: 0, storm: 0, snow: 0, fog: 0.08, sand: 0.06, wetness: 0, snowCover: 0, windStrength: 0.8, fogTintHex: '#e6c89a' },
        };
      }
      if (this.loadedHubId === 'rio') {
        return {
          weather: 'partly-cloudy',
          targets: { rain: 0.25, storm: 0, snow: 0, fog: 0.42, sand: 0, wetness: 0.58, snowCover: 0, windStrength: 0.9, fogTintHex: '#c8ded8' },
        };
      }
      if (this.loadedHubId === 'new-york' || this.loadedHubId === 'tokyo' || this.loadedHubId === 'paris') {
        return {
          weather: 'partly-cloudy',
          targets: { rain: 0, storm: 0, snow: 0, fog: 0.24, sand: 0, wetness: 0.34, snowCover: 0, windStrength: 0.85, fogTintHex: '#d2dde8' },
        };
      }
    }

    // 12-Biome procedural weather generation!
    if (biomeKind === 'tundra' || biomeKind === 'mountains') {
      return {
        weather: 'snow',
        targets: { rain: 0, storm: 0, snow: 0.9, fog: 0.54, sand: 0, wetness: 0.26, snowCover: 0.92, windStrength: 1.25, fogTintHex: '#dde8f5' },
      };
    }
    if (biomeKind === 'rainforest') {
      return {
        weather: 'rain',
        targets: { rain: 0.88, storm: 0.28, snow: 0, fog: 0.74, sand: 0, wetness: 0.98, snowCover: 0, windStrength: 1.2, fogTintHex: '#a4bfb5' },
      };
    }
    if (biomeKind === 'desert') {
      const deepDunes = distToNearestHub > 2400;
      return {
        weather: deepDunes ? 'sandstorm' : 'clear',
        targets: {
          rain: 0,
          storm: 0,
          snow: 0,
          fog: deepDunes ? 0.55 : 0.08,
          sand: deepDunes ? 0.86 : 0.08,
          wetness: 0,
          snowCover: 0,
          windStrength: deepDunes ? 2.2 : 0.8,
          fogTintHex: '#dfba82',
        },
      };
    }
    if (biomeKind === 'volcanic') {
      return {
        weather: 'overcast',
        targets: { rain: 0.14, storm: 0.1, snow: 0, fog: 0.68, sand: 0.12, wetness: 0.32, snowCover: 0, windStrength: 1.4, fogTintHex: '#8d8782' },
      };
    }
    if (biomeKind === 'ocean') {
      return {
        weather: 'partly-cloudy',
        targets: { rain: 0.12, storm: 0, snow: 0, fog: 0.48, sand: 0, wetness: 0.48, snowCover: 0, windStrength: 1.15, fogTintHex: '#c8dae8' },
      };
    }
    if (biomeKind === 'forest') {
      return {
        weather: 'partly-cloudy',
        targets: { rain: 0, storm: 0, snow: 0, fog: 0.44, sand: 0, wetness: 0.36, snowCover: 0, windStrength: 0.7, fogTintHex: '#cdded6' },
      };
    }
    if (biomeKind === 'canyon' || biomeKind === 'savanna') {
      return {
        weather: 'clear',
        targets: { rain: 0, storm: 0, snow: 0, fog: 0.14, sand: 0.08, wetness: 0.05, snowCover: 0, windStrength: 0.9, fogTintHex: '#e0c4a0' },
      };
    }
    return {
      weather: 'partly-cloudy',
      targets: { rain: 0, storm: 0, snow: 0, fog: 0.22, sand: 0, wetness: 0.28, snowCover: 0, windStrength: 0.85, fogTintHex: '#d2dde8' },
    };
  }

  public setPaused(next: boolean): void {
    this.paused = next;
    this.telemetryAccum = 1;
  }

  public togglePaused(): boolean {
    this.setPaused(!this.paused);
    return this.paused;
  }

  public getCurrentBookmarkSnapshot(customName?: string): FlightBookmark | null {
    // Everything out there keeps moving, so a saved position in space would lead nowhere.
    if (this.space.active) return null;
    const pos = this.flightRig.position;
    const alt = Math.round(Math.max(0, pos.y));
    const fallbackName = `${this.currentBiomeName} · ${alt}m`;
    return {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: customName?.trim() || fallbackName,
      biome: this.currentBiomeName,
      worldX: pos.x,
      worldY: pos.y,
      worldZ: pos.z,
      yaw: this.yaw,
      pitch: this.pitch,
      world: this.landedPlanet,
      createdAt: Date.now(),
    };
  }

  public warpToBookmark(bm: FlightBookmark): void {
    if (bm.world && bm.world !== 'earth' && bm.world !== this.landedPlanet) {
      this.landOnPlanet(bm.world);
      return;
    }
    this.audio.playTeleportWhoosh();
    this.startSpatialPortalDissolve('#fbbf24', () => {
      if (this.activeInterior !== 'none') this.applyExitInteriorImmediate();
      if (!bm.world || bm.world === 'earth') this.leavePlanetSurface();
      this.leaveSpace();
      this.placeRig(new THREE.Vector3(bm.worldX, bm.worldY, bm.worldZ), bm.yaw, THREE.MathUtils.clamp(bm.pitch, -Math.PI * 0.45, Math.PI * 0.45));
    });
  }

  public jumpToCosmicRealm(realm: CosmicRealm): void {
    if (realm === 'city') this.returnToEarth();
    else if (realm === 'orbit') this.flyToSpace('orbit', 'Climbing to orbit');
    else if (realm === 'planets') this.flyToSpace('earth', 'Leaving Earth');
    else if (realm === 'asteroids') this.flyToSpace('asteroids', 'To the asteroid belt');
    else if (realm === 'blackhole') this.flyToSpace('blackhole', 'To the centre of the galaxy');
    else if (realm === 'galaxies') this.flyToSpace('galaxies', 'Out of the Milky Way');
    else if (realm === 'andromeda') this.flyToSpace('andromeda', 'To Andromeda');
    else if (realm === 'stars') this.flyToSpace(worldAt('TRAPPIST-1') ?? 'neptune', 'To TRAPPIST-1');
    else if (realm === 'empire') this.flyToSpace(`${capital().id}.ring`, 'To a galaxy with one owner');
    else if (realm === 'random-world') this.landOnPlanet(anyWorld());
    else if (realm === 'tesseract') this.enterTesseract();
    else {
      // Open water between New York and London.
      this.fadeTo('Out to sea', () => {
        this.leavePlanetSurface();
        this.leaveSpace();
        this.placeRig(this._scratchVec.set(2200, 60, -600), -Math.PI / 2, -0.06);
      });
    }
  }

  public setDestination(dest: DestinationConfig): void {
    this.fadeTo(`On the way to ${dest.name}`, () => {
      this.leavePlanetSurface();
      this.leaveSpace();

      this.destination = dest;
      this.mountHeroHubAtWorldOrigin(dest);
      this.buildCourseRings(dest);
      this.resetCameraToDestination(dest);
      this.vrMenu.markDirty();
    }, undefined, dest);
  }

  public resetCameraToDestination(dest: DestinationConfig): void {
    Object.assign(this.spacePlace, { lat: dest.lat, lng: dest.lng, x: dest.worldOrigin[0], z: dest.worldOrigin[1] });
    if (this.activeInterior !== 'none') this.applyExitInteriorImmediate();
    const ox = dest.worldOrigin[0];
    const oz = dest.worldOrigin[1];
    const at = new THREE.Vector3(ox + dest.spawnPos[0], dest.spawnPos[1], oz + dest.spawnPos[2]);
    this._lookTarget.set(ox + dest.spawnLookAt[0], dest.spawnLookAt[1], oz + dest.spawnLookAt[2]).sub(at);
    const yaw = Math.atan2(-this._lookTarget.x, -this._lookTarget.z);
    // Whoever is on foot arrives on the pavement, not above the roofs.
    const onFoot = this.vrConfig.movementMode === 'walk';
    if (onFoot) {
      for (let i = 0, wall; i < 8 && (wall = this.wallAt(at.x, 1, at.z, 1.2)); i++) { at.x += wall.x * (wall.depth + 0.2); at.z += wall.z * (wall.depth + 0.2); }
      at.y = this.getOutdoorGroundHeight(at.x, at.z) + (this.xrSession ? 0 : this.getEffectiveEyeHeight(false));
      this.walkGrounded = true;
      this.walkVerticalVel = 0;
    }
    this.placeRig(at, yaw, onFoot ? 0 : Math.atan2(this._lookTarget.y, Math.max(1, Math.hypot(this._lookTarget.x, this._lookTarget.z))));
    this.targetVelocity.set(0, 0, 0);
    this.manualOverride = onFoot;
    this.orbitAngle = Math.atan2(dest.spawnPos[0], dest.spawnPos[2]);
    this.roll = 0;

    if (!this.xrSession) {
      this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(this._euler);
    }
  }

  public flyToCoordinates(lat: number, lng: number): void {
    const clampedLat = THREE.MathUtils.clamp(lat, -85, 85);
    const clampedLng = THREE.MathUtils.clamp(lng, -180, 180);

    let nearest = DESTINATIONS[0];
    let bestScore = Infinity;
    for (const d of DESTINATIONS) {
      const dLat = clampedLat - d.lat;
      const dLng = clampedLng - d.lng;
      const score = dLat * dLat + dLng * dLng;
      if (score < bestScore) {
        bestScore = score;
        nearest = d;
      }
    }

    const offsetZ = THREE.MathUtils.clamp(-(clampedLat - nearest.lat) * 4500, -1800, 1800);
    const offsetX = THREE.MathUtils.clamp(
      (clampedLng - nearest.lng) * 4500 * Math.max(0.2, Math.cos(THREE.MathUtils.degToRad(clampedLat))),
      -1800,
      1800
    );

    this.fadeTo(`On the way to ${nearest.name}`, () => {
      this.leavePlanetSurface();
      this.leaveSpace();
      this.destination = nearest;
      this.mountHeroHubAtWorldOrigin(nearest);
      this.buildCourseRings(nearest);
      const targetX = nearest.worldOrigin[0] + offsetX;
      const targetZ = nearest.worldOrigin[1] + offsetZ;
      const ground = this.getOutdoorGroundHeight(targetX, targetZ);
      this.placeRig(this._scratchVec.set(targetX, Math.max(ground + 140, 185), targetZ).clone(), 0, -0.22);
      this.targetVelocity.set(0, 0, 0);
      this.roll = 0;
      if (!this.xrSession) {
        this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
        this.camera.quaternion.setFromEuler(this._euler);
      }
      this.callbacks.onDestinationAutoChange(nearest);
      this.vrMenu.markDirty();
    }, undefined, nearest);
  }

  public captureScreenshot(): string | null {
    if (this.disposed || this.contextLost) return null;
    try {
      this.post.render(this.renderer, this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  private addCameraShake(amount: number): void {
    if (this.xrSession) return;
    this.cameraShake = Math.min(1.0, this.cameraShake + amount);
  }

  private pollDesktopGamepad(): Gamepad | null {
    if (this.xrSession || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      this.gamepadConnected = false;
      return null;
    }
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (gp && gp.connected) {
          this.gamepadConnected = true;
          return gp;
        }
      }
    } catch {
      // Ignore blocked Gamepad API permissions
    }
    this.gamepadConnected = false;
    return null;
  }

  public updateShaderConfig(config: ShaderEnhancementConfig): void {
    this.shaderConfig = { ...config };
    this.applyGraphicsConfig();
    this.vrMenu.markDirty();
  }

  private applyGraphicsConfig(): void {
    const config = this.shaderConfig;
    syncUrbanShaderUniforms(this.urbanUniforms, config);
    this.post.bloom = config.bloom;
    this.reflection.strength = config.reflections;
    this.atmosphere.setLook(config.look);
  }

  public updateAtmosphereConfig(config: AtmosphereConfig): void {
    this.atmosphereConfig = { ...config };
    this.atmosphere.updateConfig(this.atmosphereConfig, this.urbanUniforms);
    this.renderer.toneMappingExposure = config.exposure ?? 1;
    this.vrMenu.markDirty();
  }

  public updateVrConfig(config: VrPerformanceConfig): void {
    const prevProfile = this.vrConfig.profile;
    const prevMode = this.vrConfig.movementMode;
    this.vrConfig = { ...config };
    this.audio.setVolume(config.volume ?? 1);
    this.audio.setEnabled(config.audioEnabled);

    if (!config.autopilotOrbit || config.movementMode === 'walk') {
      this.manualOverride = true;
    } else if (this.activeInterior === 'none' && this.flightRig.position.y < 1200) {
      this.manualOverride = false;
    }

    if (prevMode !== config.movementMode && config.movementMode === 'walk' && this.activeInterior === 'none' && !this.space.active && !this.drift) {
      const groundBase = this.getOutdoorGroundHeight(this.flightRig.position.x, this.flightRig.position.z);
      // A headset wearer falls the last few metres, or is faded down.
      if (!this.xrSession) this.flightRig.position.y = groundBase + this.getEffectiveEyeHeight(false);
      this.velocity.y = 0;
      this.pitch = 0;
      this.targetPitch = 0;
    }

    if (this.xrSession) this.applyQualityLevel();
    if (prevProfile !== config.profile) {
      this.atmosphere.setCloudCount(PROFILE_SETTINGS[config.profile].cloudCount);
      this.quality.reset();
      this.applyQualityLevel();
    }

    this.applyPlayerScale();
    this.vrMenu.markDirty();
  }

  /** Rooms are built for people, so everyone is their own size indoors. */
  private applyPlayerScale(): void {
    const { flightRig: rig } = this, size = this.activeInterior !== 'none' ? 1 : THREE.MathUtils.clamp(this.vrConfig.playerScale, 0.15, 35);
    if (rig.scale.x === size) return;
    // Grow about the head's place on the floor, not the middle of the play area.
    this._scratchVec.copy(this.camera.position).setY(0).multiplyScalar(rig.scale.x - size).applyAxisAngle(this._up, rig.rotation.y);
    if (this.xrSession) rig.position.add(this._scratchVec);
    rig.scale.setScalar(size);
  }

  private getOutdoorGroundHeight(worldX: number, worldZ: number): number {
    if (this.space.active) return -1e12;
    if (this.landedPlanet !== 'earth') {
      return this.activePlanetSurface?.getGroundHeightAt(worldX, worldZ) ?? 0;
    }
    const land = landHeightAt(worldX, worldZ, this.flightRig.position.y);
    if (this.onCityPad(worldX, worldZ)) return Math.max(land, this.getBedHeight(worldX, worldZ) < -5 ? this._waterStateCache.waterLevel - 1 : 0.25);
    const ground = Math.max(land, this.infiniteWorld.getGroundHeightAt(worldX, worldZ));
    return this.loadedHubOrigin && Math.hypot(worldX - this.loadedHubOrigin[0], worldZ - this.loadedHubOrigin[1]) < 1220
      ? ground
      : Math.max(0.25, ground);
  }

  /** The solid ground, under water too; `getOutdoorGroundHeight` keeps walkers on top of it. */
  private getBedHeight(worldX: number, worldZ: number): number {
    if (this.space.active || this.landedPlanet !== 'earth') return this.getOutdoorGroundHeight(worldX, worldZ);
    if (this.onCityPad(worldX, worldZ)) return riverDepth(this.loadedHubId as DestinationId, worldX, worldZ) > 0.98 ? -9 : Math.max(0.25, landHeightAt(worldX, worldZ));
    return this.infiniteWorld.getGroundHeightAt(worldX, worldZ);
  }

  /** Whether a building stands between a point and the street at (x, z). */
  private sightBlocked(fromX: number, fromY: number, fromZ: number, x: number, z: number): boolean {
    const from = this._sightFrom.set(fromX, fromY, fromZ), dir = this._sightDir.set(x, this.getOutdoorGroundHeight(x, z) + 1.4, z).sub(from);
    const far = dir.length();
    if (far < 1) return false;
    if (this.heroCity && this.loadedHubOrigin) {
      // Footprints answer this for a hundredth of what a ray against every mesh in the city costs.
      const [ox, oz] = this.loadedHubOrigin, ux = dir.x / far, uy = dir.y / far, uz = dir.z / far;
      for (const b of this.heroCity.crowdMetadata.buildings) {
        const lx = fromX - ox - b.x, lz = fromZ - oz - b.z, along = -(lx * ux + lz * uz), reach = (b.width + b.depth) * 0.5;
        if (along < -reach || along > far + reach) continue;
        const c = Math.cos(b.rotation ?? 0), s = Math.sin(b.rotation ?? 0);
        const pu = lx * c - lz * s, pv = lx * s + lz * c, du = ux * c - uz * s || 1e-9, dv = ux * s + uz * c || 1e-9;
        const u0 = (-b.width / 2 - pu) / du, u1 = (b.width / 2 - pu) / du, v0 = (-b.depth / 2 - pv) / dv, v1 = (b.depth / 2 - pv) / dv;
        const enter = Math.max(Math.min(u0, u1), Math.min(v0, v1), 0.25), leave = Math.min(Math.max(u0, u1), Math.max(v0, v1), far - 2);
        if (enter >= leave || Math.min(fromY + uy * enter, fromY + uy * leave) > b.height) continue;
        const mid = (enter + leave) / 2;
        // One that has been blown open or brought down no longer hides anything.
        if (this.buildingDestruction.hitTestVoxelizedCell(fromX + ux * mid, fromY + uy * mid, fromZ + uz * mid, 2) !== false) return true;
      }
      return false;
    }
    const wall = this.buildingDestruction.wallAlongRay(from, dir.divideScalar(far), far);
    return wall !== null && wall < far - 2;
  }

  /** Anybody on foot within earshot, or, for quieter trouble, with a clear view of it. */
  private witnessed(x: number, z: number, heard: boolean): boolean {
    if (!this.heroCity || !this.loadedHubOrigin || this.landedPlanet !== 'earth') return false;
    // A street coming down is hundreds of impacts a second: one look round per place each half second answers for them all.
    const now = this.clock.getElapsed(), key = `${Math.floor(x / 40)},${Math.floor(z / 40)},${heard}`, known = this.witnesses.get(key);
    if (known && now - known.at < 0.5) return known.answer;
    if (this.witnesses.size > 200) this.witnesses.clear();
    const answer = this.anyoneSaw(x, z, heard, this.loadedHubOrigin);
    this.witnesses.set(key, { at: now, answer });
    return answer;
  }
  private readonly witnesses = new Map<string, { at: number; answer: boolean }>();

  private anyoneSaw(x: number, z: number, heard: boolean, [originX, originZ]: readonly number[]): boolean {
    if (!this.heroCity) return false;
    const reach = heard ? 220 : 65;
    let looks = 0;
    for (const p of this.heroCity.crowdAgents) {
      if (p.away || p.hijacked || p.mode === 'in-car' || p.mode === 'inside-building') continue;
      const px = p.x + originX, pz = p.z + originZ;
      if (Math.abs(px - x) > reach || Math.abs(pz - z) > reach || Math.hypot(px - x, pz - z) > reach) continue;
      if (heard || !this.sightBlocked(px, p.y + 1.6, pz, x, z)) return true;
      if (++looks > 5) return false;
    }
    return false;
  }

  /** Inside a loaded city that is built on level ground rather than on the landscape itself. */
  private onCityPad(worldX: number, worldZ: number): boolean {
    return Boolean(
      this.loadedHubOrigin &&
      this.landedPlanet === 'earth' &&
      !['grand-canyon', 'giza', 'swiss-alps', 'great-wall'].includes(this.loadedHubId ?? '') &&
      Math.hypot(worldX - this.loadedHubOrigin[0], worldZ - this.loadedHubOrigin[1]) < 1220
    );
  }

  private getEffectiveEyeHeight(inside: boolean): number {
    const clampedScale = inside
      ? 1
      : THREE.MathUtils.clamp(this.vrConfig.playerScale, 0.15, 35);
    return 1.68 * clampedScale;
  }

  public setGameMode(mode: GameMode): void {
    const prevMode = this.gameMode;
    this.gameMode = mode;
    if ((mode === 'ring-run' || mode === 'god-mode') && this.activeInterior !== 'none') {
      this.exitInterior();
    }
    this.ringsGroup.visible = mode === 'ring-run' && this.activeInterior === 'none';
    if (mode === 'ring-run') {
      this.buildCourseRings(this.destination);
      this.ringTime = 0;
      this.ringBest = Number(this.readStored(`terraflight:ring-best:${this.destination.id}`)) || 0;
      this.manualOverride = true;
    }

    if (mode === 'god-mode') {
      this.manualOverride = true;
      this.vrConfig.autopilotOrbit = false;
      this.godHand0.visible = true;
      this.godHand1.visible = true;
      this.audio.setTimeScale(this.godConfig.timeScale);
    } else if (prevMode === 'god-mode') {
      this.godHand0.visible = false;
      this.godHand1.visible = false;
      this.godPhysics.releaseGrab(0, this._handDir0, this.godConfig, this.godBridge);
      this.godPhysics.releaseGrab(1, this._handDir1, this.godConfig, this.godBridge);
      this.godPhysics.releaseGrab(2, this._desktopAimDir, this.godConfig, this.godBridge);
      this.godPhysics.releaseGravityWell(this.godConfig, this.godBridge);
      this.godHand0Holding = false;
      this.godHand1Holding = false;
      this.desktopGodHoldingGrab = false;
      this.audio.setTimeScale(1.0);
    }
    this.vrMenu.markDirty();
  }

  public updateGodConfig(config: GodModeConfig): void {
    if (config.goreLevel === 'off' && this.godConfig.goreLevel !== 'off') this.godPhysics.effects.clearBlood();
    this.godConfig = { ...config };
    if (this.gameMode === 'god-mode') {
      this.audio.setTimeScale(this.godConfig.timeScale);
    }
    this.vrMenu.markDirty();
  }

  /** Carried off by the blast, quickly at first. */
  private updateFlung(dt: number): void {
    const { flung } = this;
    if (!flung) return;
    if (!this.space.active) { this.flung = null; return; }
    flung.t = Math.min(1, flung.t + dt / 6);
    this.flightRig.position.lerpVectors(flung.from, flung.to, 1 - (1 - flung.t) ** 3).add(this.space.earthAt);
    if (flung.t >= 1) this.flung = null;
  }

  private startIncursion(): void {
    if (this.landedPlanet !== 'earth' || this.space.active || this.activeInterior !== 'none') return;
    const at = this.heroCity && this.loadedHubOrigin;
    this.story.event('incursion');
    this.life.report('incursion', 'another Earth');
    this.incursion.start(at ? this.heroCity : null, at || [this._worldPos.x, this._worldPos.z], this.camera.getWorldDirection(this._scratchVec));
  }

  public rebuildWorld(): void {
    this.godPhysics.resetWorld(this.godBridge);
    this.godHand0Holding = false;
    this.godHand1Holding = false;
    this.desktopGodHoldingGrab = false;
    this.vrMenu.markDirty();
  }

  private async checkXrSupport(): Promise<void> {
    try {
      this.xrSupported = Boolean(
        navigator.xr &&
          typeof navigator.xr.isSessionSupported === 'function' &&
          (await navigator.xr.isSessionSupported('immersive-vr'))
      );
    } catch {
      this.xrSupported = false;
    }
  }

  public async toggleVR(): Promise<string | null> {
    if (this.xrSession) {
      await this.xrSession.end();
      return null;
    }
    if (!navigator.xr) {
      return 'WebXR headset not detected in this browser. Open on Meta Quest 3 Browser or enable WebXR emulator.';
    }
    try {
      const supported = await navigator.xr.isSessionSupported('immersive-vr');
      if (!supported) {
        return 'No immersive VR headset connected. Use WASD + Mouse Drag for Desktop 6DoF flight & walking.';
      }
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
      });
      this.xrSession = session;
      this.manualOverride = true;
      this.wristPanel.visible = false;
      this.applyPlayerScale();
      // The rig now carries the floor, not the eyes, and faces the way the player was looking.
      this.flightRig.position.y -= this.getEffectiveEyeHeight(this.activeInterior !== 'none');
      this.flightRig.rotation.y = this.yaw;
      if (!this.vrConfig.audioEnabled) {
        this.updateVrConfig({ ...this.vrConfig, audioEnabled: true });
        this.callbacks.onSyncConfigs?.({ vrConfig: this.vrConfig });
      }

      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);

      session.addEventListener('end', () => {
        this.camera.getWorldDirection(this._forward);
        this.yaw = this.targetYaw = Math.atan2(-this._forward.x, -this._forward.z);
        this.pitch = this.targetPitch = 0;
        this.flightRig.rotation.y = 0;
        this.camera.position.set(0, 0, 0);
        this.flightRig.position.y += this.getEffectiveEyeHeight(this.activeInterior !== 'none');
        this.camera.near = NEAR_PLANE;
        this.camera.updateProjectionMatrix();
        this.xrSession = null;
        this.wristPanel.visible = false;
        this.vrMenu.close();
        this.vrDialoguePanel.close();
        this.applyPlayerScale();
        this.renderer.setAnimationLoop(null);
        this.quality.reset();
        this.applyQualityLevel();
        if (!this.disposed) this.startDesktopLoop();
      });

      const prof = PROFILE_SETTINGS[this.vrConfig.profile];
      this.renderer.xr.setFramebufferScaleFactor(prof.xrScale * this.vrConfig.xrFramebufferScale);
      await this.renderer.xr.setSession(session);
      this.quality.reset();
      this.applyQualityLevel();
      this.renderer.setAnimationLoop(() => { this.shrinkEyes(); this.tick(); });
      return null;
    } catch (err) {
      if (this.xrSession) void this.xrSession.end().catch(() => {}); // its 'end' handler brings the desktop view back
      return err instanceof Error ? err.message : 'Unable to start WebXR session.';
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    // Dragging a finger looks around; it must not scroll or zoom the page.
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private clearHeldInputs(): void {
    this.keys.clear();
    this.isDragging = false;
    this.isRightDragging = false;
    if (this.spaceHolding) { this.spaceHolding = false; this.space.release(2); }
    if (this.desktopGodPointerDown) {
      this.desktopGodPointerDown = false;
      this.desktopGodJustPressed = false;
      if (this.desktopGodHoldingGrab) {
        this.godPhysics.releaseGrab(2, this._desktopAimDir, this.godConfig, this.godBridge);
        this.desktopGodHoldingGrab = false;
      }
      if (this.godConfig.power === 'gravity-well' || this.godConfig.power === 'black-hole') {
        this.godPhysics.releaseGravityWell(this.godConfig, this.godBridge);
      }
    }
  }

  private handleWindowBlur = (): void => {
    this.clearHeldInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.gameMode === 'god-mode') {
      e.preventDefault();
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private spawnGodModeEntity(
    kind: 'pedestrian' | 'tree' | 'car' | 'boulder' | 'aircraft' | 'helicopter' | 'planet',
    lateralOffset = 0
  ): void {
    if (this.gameMode !== 'god-mode') return;
    this.camera.getWorldDirection(this._forward);
    this._right.crossVectors(this._forward, this._up).normalize();
    const isPlanet = kind === 'planet';
    const distance = isPlanet ? 108 : 24;
    const x = this.flightRig.position.x + this._forward.x * distance + this._right.x * lateralOffset;
    const y = isPlanet
      ? this.flightRig.position.y + this._forward.y * distance
      : this.getOutdoorGroundHeight(x, this.flightRig.position.z + this._forward.z * distance + this._right.z * lateralOffset);
    const z = this.flightRig.position.z + this._forward.z * distance + this._right.z * lateralOffset;
    const ground = isPlanet ? y : y;
    const specs: Record<typeof kind, GrabbableEntitySpec> = {
      pedestrian: { kind: 'pedestrian', label: 'Spawned Human', x, y: ground + 1.05, z, yaw: this.yaw, scaleX: 0.38, scaleY: 1.75, scaleZ: 0.38, colorHex: '#527c9b', accentHex: '#d7b49a', skinHex: '#d7b49a', pantsHex: '#263b52', hairHex: '#493a32', mass: 0.65, organic: true },
      tree: { kind: 'tree', label: 'Spawned Tree', x, y: ground + 3.8, z, yaw: this.yaw, scaleX: 5.8, scaleY: 7.6, scaleZ: 5.8, colorHex: '#477b43', accentHex: '#6b5038', mass: 3.4, organic: false },
      car: { kind: 'car', label: 'Spawned Car', x, y: ground + 0.8, z, yaw: this.yaw, scaleX: 2.1, scaleY: 1.55, scaleZ: 4.4, colorHex: '#477da8', accentHex: '#d8e2ea', mass: 3, organic: false },
      boulder: { kind: 'boulder', label: 'Spawned Meteorite', x, y: ground + 2.1, z, yaw: this.yaw, scaleX: 4.2, scaleY: 3.7, scaleZ: 4.0, colorHex: '#625b55', accentHex: '#b16a45', mass: 5, organic: false },
      aircraft: { kind: 'aircraft', label: 'Spawned Aircraft', subKind: 'plane', x, y: ground + 5.2, z, yaw: this.yaw, scaleX: 1, scaleY: 1, scaleZ: 1, colorHex: '#d9e2eb', accentHex: '#64748b', mass: 3.2, organic: false },
      helicopter: { kind: 'aircraft', label: 'Spawned Helicopter', subKind: 'helicopter', x, y: ground + 5.2, z, yaw: this.yaw, scaleX: 1, scaleY: 1, scaleZ: 1, colorHex: '#647f91', accentHex: '#cbd5e1', mass: 3.2, organic: false },
      planet: { kind: 'planet', label: 'Spawned Planet', subKind: 'terrestrial', x, y, z, yaw: this.yaw, scaleX: 92, scaleY: 92, scaleZ: 92, colorHex: '#7d9a8c', accentHex: '#b5d4df', mass: 100000000, organic: false },
    };
    this.godPhysics.spawnBodyFromSpec(specs[kind]);
  }

  private spawnGodModePreset(preset: SandboxSpawnPreset): void {
    if (this.gameMode !== 'god-mode') this.setGameMode('god-mode');
    if (preset === 'human') this.spawnGodModeEntity('pedestrian');
    else if (preset === 'tree') this.spawnGodModeEntity('tree');
    else if (preset === 'car') this.spawnGodModeEntity('car');
    else if (preset === 'helicopter') this.spawnGodModeEntity('helicopter');
    else if (preset === 'meteor') this.spawnGodModeEntity('boulder');
    else if (preset === 'planet') this.spawnGodModeEntity('planet');
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const code = e.code;
    this.keys.add(code);

    // Scale is a deliberate navigation control, never a side effect of climbing.
    // ] doubles scale; [ halves it. This is independent of flight direction and altitude.
    if (code === 'BracketRight' || code === 'BracketLeft') {
      e.preventDefault();
      const factor = code === 'BracketRight' ? 2 : 0.5;
      const nextConfig = {
        ...this.vrConfig,
        playerScale: THREE.MathUtils.clamp(this.vrConfig.playerScale * factor, 0.15, 35),
      };
      this.updateVrConfig(nextConfig);
      this.callbacks.onSyncConfigs?.({ vrConfig: nextConfig });
      return;
    }

    if (code === 'KeyK' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.togglePaused();
      return;
    }

    if (code === 'KeyM') {
      this.toggleVrMenu();
      return;
    }

    if (code === 'KeyG') {
      const nextMode: GameMode = this.gameMode === 'god-mode' ? 'free-flight' : 'god-mode';
      this.setGameMode(nextMode);
      this.callbacks.onSyncConfigs?.({ gameMode: nextMode, vrConfig: { ...this.vrConfig } });
      return;
    }

    // An answer comes before a power of the same number.
    const answer = code.startsWith('Digit') ? this.activeDialogueSession?.choices[Number(code.slice(5)) - 1] : undefined;
    if (answer) { this.selectDialogueChoice(answer.id); return; }

    if (this.gameMode === 'god-mode') {
      if (code === 'KeyR') {
        this.rebuildWorld();
        return;
      }
      if (/^F[1-7]$/.test(code)) e.preventDefault();
      if (code === 'F1') { this.spawnGodModeEntity('pedestrian'); return; }
      if (code === 'F2') { this.spawnGodModeEntity('tree'); return; }
      if (code === 'F3') { this.spawnGodModeEntity('car'); return; }
      if (code === 'F4') { this.spawnGodModeEntity('boulder'); return; }
      if (code === 'F5') { this.spawnGodModeEntity('aircraft'); return; }
      if (code === 'F7') { this.spawnGodModeEntity('planet'); return; }
      if (code === 'F6') {
        this.camera.getWorldDirection(this._forward);
        const x = this.flightRig.position.x + this._forward.x * 70;
        const z = this.flightRig.position.z + this._forward.z * 70;
        this.godPhysics.spawnMeteorStrike(x, this.getOutdoorGroundHeight(x, z), z);
        return;
      }
      if (code === 'KeyT') {
        const nextScale = this.godConfig.timeScale < 0.7 ? 1.0 : 0.25;
        const nextGod: GodModeConfig = { ...this.godConfig, timeScale: nextScale };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
      if (code === 'Digit1') {
        const nextGod: GodModeConfig = { ...this.godConfig, power: 'grab-throw' };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
      if (code === 'Digit2') {
        const nextGod: GodModeConfig = { ...this.godConfig, power: 'meteor' };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
      if (code === 'Digit3') {
        const nextGod: GodModeConfig = { ...this.godConfig, power: 'lightning' };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
      if (code === 'Digit4') {
        const nextGod: GodModeConfig = { ...this.godConfig, power: 'gravity-well' };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
      if (code === 'Digit5') {
        const nextGod: GodModeConfig = { ...this.godConfig, power: 'shockwave' };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
      if (code === 'Digit6') {
        const nextGod: GodModeConfig = { ...this.godConfig, power: 'black-hole' };
        this.updateGodConfig(nextGod);
        this.callbacks.onSyncConfigs?.({ godConfig: nextGod });
        return;
      }
    }

    if (this.driver.mine && this.activeInterior === 'none') {
      if (code === 'KeyF') this.driver.use();
      if (code === 'KeyV') this.driver.inside = !this.driver.inside;
      if (code === 'KeyB') this.audio.playHorn();
      if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
      return;
    }
    if (this.items.held(2)) {
      if (code === 'KeyX' && !e.repeat) { this.items.use(2); if (/swing/.test(this.items.held(2)?.make.use ?? '')) this.itemSwing = 0; return; }
      if (code === 'KeyQ' && this.vrConfig.movementMode === 'walk') { this.camera.getWorldDirection(this._forward); this.items.drop(2, this._scratchVec.copy(this._forward).multiplyScalar(13).setY(this._forward.y * 13 + 3)); return; }
      if (code === 'KeyE') { this.items.drop(2); return; }
    } else if (code === 'KeyE' && this.itemOffer && this.activeDialogueSession === null) {
      this.camera.getWorldPosition(this._itemAt); this.camera.getWorldDirection(this._itemDir);
      const item = this.items.reach(this._itemAt, this._itemDir, 0.6, 3.2);
      if (item) { this.handPose(2); this.items.take(2, item, this._itemAt, this._itemTurn); return; }
    }
    if (code === 'KeyF' && this.activeInterior === 'none' && this.driver.offer && this.driver.use()) return;

    if (this.activeDialogueSession) {
      if (code === 'Escape' || code === 'KeyT') {
        this.closeDialogue();
        return;
      }
    }

    if (this.activeInterior !== 'none') {
      if (code === 'Digit1') this.teleportToFloor(1);
      if (code === 'Digit2') this.teleportToFloor(2);
      if (code === 'Digit3') this.teleportToFloor(3);
      if (code === 'KeyT' && this.nearNpcInfo) { this.startDialogueWithNearestNpc(); return; }
      if (code === 'Escape' || code === 'KeyF') {
        this.exitInterior();
        return;
      }
    } else if (
      (this.gameMode !== 'god-mode' || (code === 'KeyT' && this.story.company)) &&
      (code === 'KeyT' || (code === 'KeyE' && this.vrConfig.movementMode === 'walk')) &&
      this.nearNpcInfo
    ) {
      this.startDialogueWithNearestNpc();
      return;
    } else if (code === 'KeyF' && this.nearPortal) {
      this.knock();
      return;
    }

    if (
      this.activeInterior === 'none' &&
      this.vrConfig.movementMode === 'walk' &&
      code === 'Space'
    ) {
      this.jump();
    }

    if (
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
        code
      )
    ) {
      this.manualOverride = true;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private updateDesktopAimFromPointer(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this._desktopMouseNdc.set(
      ((clientX - rect.left) / w) * 2 - 1,
      -((clientY - rect.top) / h) * 2 + 1
    );
    this._desktopRaycaster.setFromCamera(this._desktopMouseNdc, this.camera);
    this._desktopAimPos.copy(this._desktopRaycaster.ray.origin);
    this._desktopAimDir.copy(this._desktopRaycaster.ray.direction).normalize();
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.manualOverride = true;

    if (e.button === 2) {
      this.isRightDragging = true;
      return;
    }
    if (e.button !== 0) return;

    if (this.story.armed && !this.xrSession) {
      this.updateDesktopAimFromPointer(e.clientX, e.clientY);
      this.story.strike(this._desktopAimPos, this._desktopAimDir);
    }

    if (this.gameMode === 'god-mode' && !this.xrSession && this.activeInterior === 'none') {
      this.updateDesktopAimFromPointer(e.clientX, e.clientY);
      this.desktopGodPointerDown = true;
      this.desktopGodJustPressed = true;

      if (this.space.active) {
        this.spaceHolding = this.space.grab(2, this._desktopAimPos, this._desktopAimDir) !== null;
        this.isDragging = !this.spaceHolding;
        return;
      }
      if (this.godConfig.power === 'grab-throw') {
        const grabbed = this.godPhysics.tryGrab(
          2,
          this._desktopAimPos,
          this._desktopAimDir,
          this.vrConfig.playerScale,
          this.godBridge
        );
        this.desktopGodHoldingGrab = grabbed;
        if (!grabbed) {
          // Clicking empty sky/ground still lets the user look around effortlessly
          this.isDragging = true;
        }
        return;
      }
      return;
    }

    this.isDragging = true;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.gameMode === 'god-mode' && !this.xrSession) {
      this.updateDesktopAimFromPointer(e.clientX, e.clientY);
    }
    if (!this.isDragging && !this.isRightDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.targetYaw -= dx * 0.0034;
    this.targetPitch = THREE.MathUtils.clamp(
      this.targetPitch - dy * 0.003,
      -Math.PI * 0.45,
      Math.PI * 0.45
    );
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.isRightDragging = false;
      return;
    }
    this.isDragging = false;
    if (this.spaceHolding) {
      this.spaceHolding = false;
      this.letGoOfWorld(2);
    }
    if (this.desktopGodPointerDown) {
      this.desktopGodPointerDown = false;
      if (this.desktopGodHoldingGrab) {
        this.godPhysics.releaseGrab(2, this._desktopAimDir, this.godConfig, this.godBridge);
        this.desktopGodHoldingGrab = false;
      }
      if (this.godConfig.power === 'gravity-well' || this.godConfig.power === 'black-hole') {
        this.godPhysics.releaseGravityWell(this.godConfig, this.godBridge);
      }
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.activeInterior !== 'none') return;
    this.manualOverride = true;
    const delta = -Math.sign(e.deltaY);
    if (this.gameMode === 'god-mode' && this.desktopGodHoldingGrab) {
      this.godPhysics.reelGrabDistance(2, delta * Math.max(2.5, 1.5 * this.vrConfig.playerScale), this.vrConfig.playerScale);
      return;
    }
    this.wheelBoost = THREE.MathUtils.clamp(this.wheelBoost + delta * 0.14, 0.25, 4.0);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.clearHeldInputs();
    this.emitImmediateContextState(true);
  };

  private handleContextRestored = (): void => {
    // Everything baked on the graphics chip went with it: façades, planets, signs. A reload makes them again.
    window.location.reload();
  };

  private emitImmediateContextState(lost: boolean): void {
    this.callbacks.onTelemetry({
      altitudeMeters: Math.max(0, Math.round(this._worldPos.y)),
      speedKmh: 0,
      headingDeg: 0,
      lat: this.destination.lat,
      lng: this.destination.lng,
      fps: 0,
      frameTimeMs: this.frameTimeMs,
      frameTimeP95Ms: this.frameTimeP95Ms,
      frameBudgetOverrunPct: this.frameBudgetOverrunPct,
      frameBudgetTargetMs: 1000 / 72,
      xrSupported: this.xrSupported,
      xrActive: Boolean(this.xrSession),
      vrMenuOpen: this.vrMenu.isOpen,
      activeInterior: this.activeInterior,
      activeBuildingLabel: this.activeBuildingLabel,
      currentFloor: 1,
      totalFloors: 1,
      floorLabel: '',
      nearPortal: this.nearPortal,
      vehicleHint: this.vehicleHint() ?? this.story?.goal ?? null,
      nearNpc: this.nearNpcInfo,
      activeDialogue: this.activeDialogueSession,
      life: this.life.view,
      realm: this.currentRealm,
      infiniteBiome: this.currentBiomeName,
      landedPlanet: this.landedPlanet,
      landedPlanetName: this.activePlanetSurface?.name ?? 'Earth',
      nearPlanetName: this.nearPlanetName,
      oceanHeadingCountry: this.oceanHeadingCountry,
      oceanProgress: this.oceanProgress,
      carCount: this.heroCity?.carCount ?? 0,
      pedestrianCount: this.heroCity?.pedestrianCount ?? 0,
      crowdMoods: this.heroCity?.moodCounts ?? {
        calm: 0,
        chatting: 0,
        nervous: 0,
        angry: 0,
        interacting: 0,
      },
      score: this.score,
      ringsCollected: this.ringsCollected,
      totalRings: this.destination.rings.length,
      ringTime: this.ringTime,
      ringBest: this.ringBest,
      combo: this.combo,
      nextRingDist: null,
      activeWeather: this.activeWeatherLabel,
      surfaceWetnessPct: Math.round(this.atmosphere.getLiveWeather().wetness * 100),
      planetTransitionText: this.portalDissolve?.label ?? null,
      wildlifeCount: this.wildlife.activeCount,
      godStats: this.godPhysics.getStats(),
      contextLost: lost,
      gamepadConnected: this.gamepadConnected,
    });
  }

  /** A headset's buffer is fixed for the life of its session, so it sheds detail, foveation and refresh rate, and draws into less of the buffer (see `shrinkEyes`). */
  private applyQualityLevel(): void {
    const step = QUALITY_STEPS[this.quality.level];
    const profile = PROFILE_SETTINGS[this.vrConfig.profile];
    detailBudget.scale = step.detail;
    this.reflection.interval = step.reflectionInterval;
    this.infiniteWorld.setGrassEnabled(step.grass);
    // The glow reads each eye as a full half of the buffer.
    this.post.glow.allowed = step.viewport === 1;
    if (this.xrSession) {
      this.renderer.xr.setFoveation(THREE.MathUtils.lerp(this.vrConfig.foveationLevel, 1, step.foveation));
      const refreshRate = step.lowRefresh ? 72 : profile.refreshRate;
      if (this.xrRefreshRate !== refreshRate) {
        this.xrRefreshRate = refreshRate;
        void this.xrSession.updateTargetFrameRate?.(refreshRate).catch(() => {});
      }
      return;
    }
    this.xrRefreshRate = 0;
    const full = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, profile.pixelRatioCap);
    const ratio = full * step.pixelRatio;
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 1e-3) this.renderer.setPixelRatio(ratio);
  }

  /** The request lasts one frame, and browsers without it ignore it. */
  private shrinkEyes(): void {
    const space = this.renderer.xr.getReferenceSpace(), frame = this.renderer.xr.getFrame();
    const pose = space && frame?.getViewerPose(space);
    for (const view of pose?.views ?? []) (view as XRView & { requestViewportScale?: (scale: number) => void }).requestViewportScale?.(QUALITY_STEPS[this.quality.level].viewport);
  }

  private startDesktopLoop(): void {
    const loop = () => {
      if (this.disposed || this.xrSession) return;
      this.tick();
      if (this.isSoftwareGl) {
        this.afterDraw(loop);
      } else {
        this.frameId = requestAnimationFrame(loop);
      }
    };
    this.frameId = requestAnimationFrame(loop);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || this.xrSession) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateInteriorWalk(dt: number, menuPointing: boolean): void {
    const interior = this.activeInteriorHandle;
    if (!interior) return;

    const scaleWalk = THREE.MathUtils.clamp(this.vrConfig.speedMultiplier, 0.25, 3.0);
    const walkSpeed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 6.8 : 4.2) * scaleWalk;
    this.targetVelocity.set(0, 0, 0);

    if (this.xrSession) {
      this.snapTurnCooldown = Math.max(0, this.snapTurnCooldown - dt);
      if (!menuPointing) {
        for (const source of this.xrSession.inputSources) {
          const gp = source.gamepad;
          if (!gp) continue;
          const axisX = gp.axes[2] ?? gp.axes[0] ?? 0;
          const axisY = gp.axes[3] ?? gp.axes[1] ?? 0;
          const hand = this.roleOf(source.handedness);
          if (hand === 'left' && (Math.abs(axisX) > 0.15 || Math.abs(axisY) > 0.15)) {
            this.camera.getWorldDirection(this._forward);
            this._forward.y = 0;
            this._forward.normalize();
            this._right.crossVectors(this._forward, this._up).normalize();
            this.targetVelocity.addScaledVector(this._forward, -axisY * walkSpeed);
            this.targetVelocity.addScaledVector(this._right, axisX * walkSpeed * 0.85);
          } else if (hand === 'right' && Math.abs(axisX) > 0.45) {
            this.turnByStick(axisX, dt);
          }
        }
      }
    } else {
      if (this.keys.has('ArrowLeft')) this.targetYaw += dt * 1.65;
      if (this.keys.has('ArrowRight')) this.targetYaw -= dt * 1.65;
      if (this.keys.has('ArrowUp')) this.targetPitch = Math.min(Math.PI * 0.42, this.targetPitch + dt * 1.2);
      if (this.keys.has('ArrowDown')) this.targetPitch = Math.max(-Math.PI * 0.42, this.targetPitch - dt * 1.2);

      this.camera.getWorldDirection(this._forward);
      this._forward.y = 0;
      if (this._forward.lengthSq() > 1e-4) this._forward.normalize();
      this._right.crossVectors(this._forward, this._up).normalize();

      if (this.keys.has('KeyW')) this.targetVelocity.addScaledVector(this._forward, walkSpeed);
      if (this.keys.has('KeyS')) this.targetVelocity.addScaledVector(this._forward, -walkSpeed * 0.8);
      if (this.keys.has('KeyD')) this.targetVelocity.addScaledVector(this._right, walkSpeed * 0.85);
      if (this.keys.has('KeyA')) this.targetVelocity.addScaledVector(this._right, -walkSpeed * 0.85);

      const gp = this.pollDesktopGamepad();
      if (gp) {
        const lx = Math.abs(gp.axes[0] ?? 0) > 0.16 ? gp.axes[0] : 0;
        const ly = Math.abs(gp.axes[1] ?? 0) > 0.16 ? gp.axes[1] : 0;
        const rx = Math.abs(gp.axes[2] ?? 0) > 0.16 ? gp.axes[2] : 0;
        const ry = Math.abs(gp.axes[3] ?? 0) > 0.16 ? gp.axes[3] : 0;
        if (lx !== 0) this.targetVelocity.addScaledVector(this._right, lx * walkSpeed * 0.85);
        if (ly !== 0) this.targetVelocity.addScaledVector(this._forward, -ly * walkSpeed);
        if (rx !== 0) this.targetYaw -= rx * dt * 2.1;
        if (ry !== 0) {
          this.targetPitch = THREE.MathUtils.clamp(this.targetPitch - ry * dt * 1.5, -Math.PI * 0.42, Math.PI * 0.42);
        }
      }

      this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 10, dt);
      this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 10, dt);
      this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(this._euler);
    }

    clampMovementVector(this.targetVelocity, walkSpeed);
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, this.targetVelocity.x, 8.5, dt);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, this.targetVelocity.z, 8.5, dt);

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.6) {
      this.footstepAccum += horizSpeed * dt;
      if (this.footstepAccum >= 1.95) {
        this.footstepAccum = 0;
        this.audio.playFootstep(1.0);
      }
    }

    // In a headset it is the head that meets the walls, wherever it is in the play area.
    this.camera.getWorldPosition(this._turnPivot);
    if (!this.xrSession) this._turnPivot.copy(this.flightRig.position);
    const { x: fromX, z: fromZ } = this._turnPivot, { bounds } = interior;
    const goX = this.velocity.x * dt, goZ = this.velocity.z * dt, step = this._indoorStep;
    // Somebody who leaned out over the edge is not pushed back in, only stopped from going further.
    step.x = THREE.MathUtils.clamp(fromX + goX, Math.min(bounds.minX, fromX), Math.max(bounds.maxX, fromX));
    step.z = THREE.MathUtils.clamp(fromZ + goZ, Math.min(bounds.minZ, fromZ), Math.max(bounds.maxZ, fromZ));
    if (interior.walls) stopAtWalls(interior.walls, fromX, fromZ, step.x, step.z, this.flightRig.position.y - (this.xrSession ? 0 : this.getEffectiveEyeHeight(true)), step);
    this.flightRig.position.x += step.x - fromX;
    this.flightRig.position.z += step.z - fromZ;

    const eyeH = this.xrSession ? 0 : this.getEffectiveEyeHeight(true);
    const currentFloorY = Math.max(0, this.flightRig.position.y - eyeH);
    const targetFloorY = interior.getFloorHeightAt(step.x, step.z, currentFloorY);
    this.flightRig.position.y = THREE.MathUtils.damp(this.flightRig.position.y, targetFloorY + eyeH, 10, dt);

    if (this.doorCooldown <= 0 && interior.isAtExitDoor(this._scratchVec.set(step.x, this.flightRig.position.y, step.z))) {
      this.exitInterior();
    }
  }

  /** Which job a hand does: left walks, right turns and flies, unless the player asked to swap them. */
  private roleOf(hand: XRHandedness): XRHandedness {
    return this.vrConfig.controlScheme !== 'left-handed' ? hand : hand === 'left' ? 'right' : hand === 'right' ? 'left' : hand;
  }

  private turnByStick(axisX: number, dt: number): void {
    if (!this.vrConfig.snapTurn) this.turnRig(-axisX * dt * 1.4 * this.vrConfig.turnSpeed);
    else if (this.snapTurnCooldown <= 0) {
      this.turnRig(-Math.sign(axisX) * THREE.MathUtils.degToRad(30));
      this.snapTurnCooldown = 0.28;
      this.menuClick(this.vrConfig.controlScheme === 'left-handed' ? 0 : 1);
    }
  }

  /** Turns the player on the spot: around the head, wherever it is in the play area. */
  private turnRig(angle: number): void {
    this.camera.getWorldPosition(this._turnPivot);
    this._scratchVec.subVectors(this.flightRig.position, this._turnPivot).setY(0).applyAxisAngle(this._up, angle);
    this.flightRig.position.x = this._turnPivot.x + this._scratchVec.x;
    this.flightRig.position.z = this._turnPivot.z + this._scratchVec.z;
    this.flightRig.rotation.y += angle;
    this.turnRate = angle;
  }

  /** Keeps a walker out of the buildings, here or on another world. */
  private stopAtWalls(): void {
    const away = this.landedPlanet !== 'earth', blocks = away ? this.activePlanetSurface?.solids : this.heroCity?.crowdMetadata.buildings, origin = away ? [0, 0] : this.loadedHubOrigin;
    if (!blocks || !origin) return;
    this.camera.getWorldPosition(this._turnPivot);
    if (!this.xrSession) this._turnPivot.copy(this.flightRig.position);
    let x = this._turnPivot.x - origin[0], z = this._turnPivot.z - origin[1];
    for (const block of blocks) {
      const push = pushOut(block, x, z, 0.35);
      if (!push || this._turnPivot.y > block.height || this._turnPivot.y < (block.floor ?? -1e9)) continue;
      // Deep inside means the player flew in and started walking there; do not throw them out.
      if (push.depth > 1.5 || this.buildingDestruction.hitTestVoxelizedCell(this._turnPivot.x, this._turnPivot.y - 0.6, this._turnPivot.z, 0.4) === false) continue;
      this.flightRig.position.x += push.x * push.depth;
      this.flightRig.position.z += push.z * push.depth;
      // A landmark is many blocks side by side, so the next one may still be in the way.
      x += push.x * push.depth;
      z += push.z * push.depth;
    }
  }

  private updateFlightAndOutdoorWalk(dt: number, elapsed: number, menuPointing: boolean): void {
    if (this.activeInterior !== 'none') {
      this.updateInteriorWalk(dt, menuPointing);
      return;
    }
    const driving = this.driver.mine;
    this.driver.update(dt, elapsed, menuPointing);
    if (!this.xrSession) {
      // A cabin, or a thing in the hand, comes nearer than the usual cut-off.
      const near = (this.driver.mine && this.driver.inside) || this.items.held(2) ? 0.12 : NEAR_PLANE;
      if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    }
    if (driving) {
      if (this.cameraShake > 0.002) this.cameraShake = Math.max(0, this.cameraShake - dt * 1.85);
      return;
    }

    const altitude = Math.max(1, this.flightRig.position.y);
    const { drift } = this, isWalking = this.vrConfig.movementMode === 'walk' && !this.space.active && !drift;

    const { position } = this.flightRig;
    const effectiveSpeed = isWalking
      ? 5.4 * Math.sqrt(Math.max(0.2, this.vrConfig.playerScale)) * this.vrConfig.speedMultiplier * this.wheelBoost
      : drift ? Math.min(2.5, this.vrConfig.speedMultiplier * this.wheelBoost) * drift : cruiseSpeed(
          this.space.active,
          this.space.active ? this.space.clearance : position.y - this.getOutdoorGroundHeight(position.x, position.z),
          this.vrConfig.speedMultiplier * this.wheelBoost
        );

    if (this.xrSession) {
      this.updateWebXrControls(dt, effectiveSpeed, isWalking, menuPointing);
      return;
    }

    const gp = this.pollDesktopGamepad();
    const gpHasInput =
      gp !== null &&
      (Math.abs(gp.axes[0] ?? 0) > 0.16 ||
        Math.abs(gp.axes[1] ?? 0) > 0.16 ||
        Math.abs(gp.axes[2] ?? 0) > 0.16 ||
        Math.abs(gp.axes[3] ?? 0) > 0.16 ||
        (gp.buttons[4]?.pressed ?? false) ||
        (gp.buttons[5]?.pressed ?? false) ||
        (gp.buttons[7]?.value ?? 0) > 0.15);
    if (gpHasInput) {
      this.manualOverride = true;
    }

    if (!this.manualOverride && this.vrConfig.autopilotOrbit && !isWalking && !this.space.active && altitude < 1600) {
      this.orbitAngle += dt * 0.082;
      const radius = 340;
      const ox = this.destination.worldOrigin[0];
      const oz = this.destination.worldOrigin[1];
      const targetX = ox + Math.sin(this.orbitAngle) * radius;
      const targetZ = oz + Math.cos(this.orbitAngle) * radius;
      const targetY = this.destination.spawnPos[1] + Math.sin(elapsed * 0.35) * 26;

      this.flightRig.position.x = THREE.MathUtils.damp(this.flightRig.position.x, targetX, 2.2, dt);
      this.flightRig.position.y = THREE.MathUtils.damp(this.flightRig.position.y, targetY, 2.2, dt);
      this.flightRig.position.z = THREE.MathUtils.damp(this.flightRig.position.z, targetZ, 2.2, dt);

      const lx = ox + this.destination.spawnLookAt[0] - this.flightRig.position.x;
      const ly = this.destination.spawnLookAt[1] - this.flightRig.position.y;
      const lz = oz + this.destination.spawnLookAt[2] - this.flightRig.position.z;
      this.targetYaw = Math.atan2(-lx, -lz);
      this.targetPitch = Math.atan2(ly, Math.max(1, Math.hypot(lx, lz)));

      this.velocity.set(
        Math.cos(this.orbitAngle) * radius * 0.082,
        0,
        -Math.sin(this.orbitAngle) * radius * 0.082
      );
    } else {
      const gpBoost = gp ? 1.0 + (gp.buttons[7]?.value ?? 0) * 1.8 : 1.0;
      const boost = Math.max(
        this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.8 : 1.0,
        gpBoost
      );
      const brake = !isWalking && (this.keys.has('Space') || (gp?.buttons[6]?.value ?? 0) > 0.35);

      if (this.keys.has('ArrowLeft')) this.targetYaw += dt * 1.45;
      if (this.keys.has('ArrowRight')) this.targetYaw -= dt * 1.45;
      if (this.keys.has('ArrowUp')) this.targetPitch = Math.min(Math.PI * 0.45, this.targetPitch + dt * 1.1);
      if (this.keys.has('ArrowDown')) this.targetPitch = Math.max(-Math.PI * 0.46, this.targetPitch - dt * 1.1);

      if (gp) {
        const rx = Math.abs(gp.axes[2] ?? 0) > 0.16 ? gp.axes[2] : 0;
        const ry = Math.abs(gp.axes[3] ?? 0) > 0.16 ? gp.axes[3] : 0;
        if (rx !== 0) this.targetYaw -= rx * dt * 2.1;
        if (ry !== 0) {
          this.targetPitch = THREE.MathUtils.clamp(this.targetPitch - ry * dt * 1.5, -Math.PI * 0.46, Math.PI * 0.45);
        }
      }

      this.camera.getWorldDirection(this._forward);
      if (isWalking) {
        this._forward.y = 0;
        if (this._forward.lengthSq() > 1e-4) this._forward.normalize();
      }
      this._right.crossVectors(this._forward, this._up).normalize();

      this.targetVelocity.set(0, 0, 0);
      if (!brake) {
        if (this.keys.has('KeyW')) this.targetVelocity.addScaledVector(this._forward, effectiveSpeed * boost);
        if (this.keys.has('KeyS')) this.targetVelocity.addScaledVector(this._forward, -effectiveSpeed * boost * 0.8);
        if (this.keys.has('KeyD')) this.targetVelocity.addScaledVector(this._right, effectiveSpeed * boost * 0.85);
        if (this.keys.has('KeyA')) this.targetVelocity.addScaledVector(this._right, -effectiveSpeed * boost * 0.85);
        if (!isWalking) {
          if (this.keys.has('KeyE')) this.targetVelocity.y += effectiveSpeed * 0.78 * boost;
          if (this.keys.has('KeyQ')) this.targetVelocity.y -= effectiveSpeed * 0.78 * boost;
        }
        if (gp) {
          const lx = Math.abs(gp.axes[0] ?? 0) > 0.16 ? gp.axes[0] : 0;
          const ly = Math.abs(gp.axes[1] ?? 0) > 0.16 ? gp.axes[1] : 0;
          if (lx !== 0) this.targetVelocity.addScaledVector(this._right, lx * effectiveSpeed * boost * 0.85);
          if (ly !== 0) this.targetVelocity.addScaledVector(this._forward, -ly * effectiveSpeed * boost);
          if (!isWalking) {
            if (gp.buttons[5]?.pressed) this.targetVelocity.y += effectiveSpeed * 0.78 * boost;
            if (gp.buttons[4]?.pressed) this.targetVelocity.y -= effectiveSpeed * 0.78 * boost;
          } else {
            const gpJump = Boolean(gp.buttons[0]?.pressed);
            if (gpJump && !this.gpJumpPrev) this.jump();
            this.gpJumpPrev = gpJump;
          }
        }
      }

      if (!isWalking && !brake) clampMovementVector(this.targetVelocity, effectiveSpeed * boost);

      const dampLambda = brake ? 7.5 : isWalking ? 8.5 : 3.8;
      this.velocity.x = THREE.MathUtils.damp(this.velocity.x, this.targetVelocity.x, dampLambda, dt);
      this.velocity.y = THREE.MathUtils.damp(this.velocity.y, this.targetVelocity.y, dampLambda, dt);
      this.velocity.z = THREE.MathUtils.damp(this.velocity.z, this.targetVelocity.z, dampLambda, dt);

      this.flightRig.position.x += this.velocity.x * dt;
      this.flightRig.position.z += this.velocity.z * dt;
      if (isWalking) this.stopAtWalls();

      const minEye = this.getEffectiveEyeHeight(false);
      const groundY = this.getOutdoorGroundHeight(this.flightRig.position.x, this.flightRig.position.z);
      const floorY = groundY + minEye;

      if (isWalking) {
        this.walkVertically(dt, floorY);
      } else {
        this.walkGrounded = true;
        this.walkVerticalVel = 0;
        this.flightRig.position.y += this.velocity.y * dt;
        // ZERO ceiling — ascend continuously into Space, Galaxies, Multiverse & Infinite Hyper-Cosmos forever!
        this.flightRig.position.y = Math.max(groundY + Math.min(minEye, 2.5), this.flightRig.position.y);
      }
    }

    const prevYaw = this.yaw;
    this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 8.5, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 8.5, dt);
    const yawRate = (this.yaw - prevYaw) / Math.max(0.001, dt);
    const desiredRoll = isWalking ? 0 : THREE.MathUtils.clamp(yawRate * 0.14, -0.22, 0.22);
    this.roll = THREE.MathUtils.damp(this.roll, desiredRoll, 6.0, dt);

    // Subtle speed-reactive dynamic FOV on desktop for sense of velocity
    const curSpeedKmh = this.velocity.length() * 3.6;
    const speedT = isWalking ? 0 : THREE.MathUtils.clamp((curSpeedKmh - 110) / 1400, 0, 1);
    const targetFov = 68 + speedT * 18;
    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.05) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    // Damped camera shake from nearby God Mode impacts or Mach 1 sonic booms
    let shakePitch = 0;
    let shakeYaw = 0;
    let shakeRoll = 0;
    if (this.cameraShake > 0.002) {
      const mag = this.cameraShake * this.cameraShake * 0.032;
      shakePitch = Math.sin(elapsed * 47.0) * mag;
      shakeYaw = Math.cos(elapsed * 53.0) * mag;
      shakeRoll = Math.sin(elapsed * 39.0) * mag * 1.4;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 1.85);
    }

    this._euler.set(this.pitch + shakePitch, this.yaw + shakeYaw, this.roll + shakeRoll, 'YXZ');
    this.camera.quaternion.setFromEuler(this._euler);
  }

  /** How fast one floats where there is no ground, or 0 where there is. */
  private get drift(): number { return (this.landedPlanet !== 'earth' && this.activePlanetSurface?.drift) || 0; }

  private jump(): void {
    if (!this.walkGrounded) return;
    this.walkVerticalVel = 6.6 * Math.sqrt(Math.max(0.25, this.vrConfig.playerScale));
    this.walkGrounded = false;
    this.audio.playJump();
  }

  /** Gravity, landings and footsteps for whoever is on foot, at a screen or in a headset. */
  private walkVertically(dt: number, floorY: number): void {
    const rig = this.flightRig.position, scale = this.vrConfig.playerScale, stride = Math.sqrt(Math.max(0.25, scale));
    if (this.descent) { this.walkVerticalVel = 0; return; }
    const drop = rig.y - floorY;
    if (drop > 0.7 * Math.max(0.5, scale)) this.walkGrounded = false;
    if (this.walkGrounded && this.walkVerticalVel <= 0) {
      rig.y = THREE.MathUtils.damp(rig.y, floorY, 12, dt);
      const pace = Math.hypot(this.velocity.x, this.velocity.z);
      if (pace > 0.7 && (this.footstepAccum += pace * dt) >= 2.05 * stride) {
        this.footstepAccum = 0;
        this.audio.playFootstep(scale);
      }
      return;
    }
    if (this.xrSession && this.walkVerticalVel <= 0 && drop > LONG_DROP * Math.max(1, scale)) {
      // Nobody enjoys a long fall in a headset: close the eyes and open them on the ground.
      this.walkVerticalVel = 0;
      this.velocity.set(0, 0, 0);
      if (!this.portalDissolve) this.startSpatialPortalDissolve('#020308', () => {
        rig.y = this.getOutdoorGroundHeight(this._worldPos.x, this._worldPos.z);
        this.walkGrounded = true;
        this.landed(1);
      }, 0.7, 'Down to the ground');
      return;
    }
    this.walkVerticalVel -= 19.6 * gravityOn(this.landedPlanet) * (this.landedPlanet === 'earth' ? this.story.gravity : 1) * stride * dt;
    rig.y += this.walkVerticalVel * dt;
    if (rig.y > floorY) return;
    rig.y = floorY;
    this.landed(Math.min(1, Math.abs(this.walkVerticalVel) / 14));
    this.walkVerticalVel = 0;
    this.walkGrounded = true;
  }

  private landed(impact: number): void {
    this.audio.playLand(impact);
    if (this.xrSession) for (const hand of [0, 1] as const) this.godBridge.pulseHaptic?.(hand, 0.2 + impact * 0.5, 45);
  }

  /** Whether a step across the real floor has put the wearer's head into a wall. */
  private headInWall(): boolean {
    const { x, y, z } = this._worldPos, room = this.activeInteriorHandle;
    if (!this.xrSession || this.driver.mine) return false;
    if (room) {
      // Walkers are kept about a metre from the outer walls, less at the street side.
      const { minX, maxX, minZ, maxZ } = room.bounds;
      if (x < minX - 0.58 || x > maxX + 0.58 || z < minZ - 0.58 || z > maxZ + 0.36) return true;
      if (room.walls) for (const [ax, az, bx, bz, low, high] of room.walls) if (y > low && y < high && x > ax - 0.08 && x < bx + 0.08 && z > az - 0.08 && z < bz + 0.08) return true;
      return false;
    }
    if (this.vrConfig.movementMode !== 'walk') return false;
    const wall = this.wallAt(x, y, z, 0.1);
    return wall !== null && wall.depth < 1.5;
  }

  private updateWebXrControls(
    dt: number,
    effectiveSpeed: number,
    isWalking: boolean,
    menuPointing: boolean
  ): void {
    const session = this.xrSession;
    if (!session) return;

    this.snapTurnCooldown = Math.max(0, this.snapTurnCooldown - dt);
    this.targetVelocity.set(0, 0, 0);

    if (!menuPointing) {
      const isGodMode = this.gameMode === 'god-mode';
      for (const source of session.inputSources) {
        const gp = source.gamepad;
        if (!gp) continue;
        const trigger = this.trigEaten[source.handedness === 'left' ? 0 : 1] ? 0 : gp.buttons[0]?.value ?? 0;
        const axisX = gp.axes[2] ?? gp.axes[0] ?? 0;
        const axisY = gp.axes[3] ?? gp.axes[1] ?? 0;

        const hand = this.roleOf(source.handedness);
        if (hand === 'right') {
          const rightTriggerUsedByGod =
            isGodMode && (this.godHand1Holding || this.godConfig.power !== 'grab-throw');
          if (trigger > 0.1 && !isWalking && !rightTriggerUsedByGod && !this.items.held(1)) {
            // Fly where the controller points, or where the player looks.
            (this.vrConfig.flySteering === 'head' ? this.camera : this.xrHands[source.handedness === 'left' ? 0 : 1]).getWorldQuaternion(this._ctrlQuat);
            this._ctrlDir.set(0, 0, -1).applyQuaternion(this._ctrlQuat).normalize();
            this.targetVelocity.addScaledVector(this._ctrlDir, effectiveSpeed * trigger * 1.45);
          }
          if (Math.abs(axisX) > 0.45) {
            this.turnByStick(axisX, dt);
          }
          if (Math.abs(axisY) > 0.18 && !isWalking && !this.godHand1Holding) {
            this.targetVelocity.y -= axisY * effectiveSpeed * 0.85;
          }
        } else if (hand === 'left') {
          const leftYForMove = this.godHand0Holding ? 0 : axisY;
          if (Math.abs(axisX) > 0.15 || Math.abs(leftYForMove) > 0.15) {
            this.camera.getWorldDirection(this._forward);
            this._forward.y = 0;
            this._forward.normalize();
            this._right.crossVectors(this._forward, this._up).normalize();
            this.targetVelocity.addScaledVector(this._forward, -leftYForMove * effectiveSpeed);
            this.targetVelocity.addScaledVector(this._right, axisX * effectiveSpeed * 0.85);
          }
          if (trigger > 0.25 && !isGodMode) {
            this.targetVelocity.multiplyScalar(1.0 + trigger * 1.6);
          }
        }
      }
    }

    clampMovementVector(this.targetVelocity, effectiveSpeed * (isWalking ? 1 : 1.45));
    const settle = isWalking ? 8.5 : 4.2;
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, this.targetVelocity.x, settle, dt);
    this.velocity.y = isWalking ? 0 : THREE.MathUtils.damp(this.velocity.y, this.targetVelocity.y, settle, dt);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, this.targetVelocity.z, settle, dt);
    this.flightRig.position.addScaledVector(this.velocity, dt);
    if (isWalking) this.stopAtWalls();

    // Underfoot is under the head, wherever that is in the play area.
    this.camera.getWorldPosition(this._turnPivot);
    const groundY = this.getOutdoorGroundHeight(this._turnPivot.x, this._turnPivot.z);
    if (isWalking) {
      this.walkVertically(dt, groundY);
    } else {
      this.walkGrounded = true;
      this.walkVerticalVel = 0;
      // ZERO ceiling in VR too!
      this.flightRig.position.y = Math.max(groundY, this.flightRig.position.y);
    }
  }

  private pollVrMenuAndWristInteraction(elapsed: number, dt: number): boolean {
    this.menuToggleCooldown = Math.max(0, this.menuToggleCooldown - dt);
    this.dialogueToggleCooldown = Math.max(0, this.dialogueToggleCooldown - dt);
    if (!this.xrSession) {
      this.xrLeftGamepad = null;
      this.xrRightGamepad = null;
      return false;
    }

    let leftTrig = false;
    let rightTrig = false;
    let togglePressed = false;
    let rightTalkPressed = false;
    this.xrLeftGamepad = null;
    this.xrRightGamepad = null;

    for (const source of this.xrSession.inputSources) {
      const gp = source.gamepad;
      if (!gp) continue;
      const trig = (gp.buttons[0]?.value ?? 0) > 0.55;
      const btnA = gp.buttons[4]?.pressed ?? false; // Quest 3 X / A button
      const btnB = gp.buttons[5]?.pressed ?? false; // Quest 3 Y / B button

      // IMPORTANT: Left Grip (buttons[1]) is intentionally FREED for Left-Hand God Mode grabbing!
      if (source.handedness === 'left') {
        this.xrLeftGamepad = gp;
        leftTrig = trig;
        if (btnA || btnB) togglePressed = true;
      } else if (source.handedness === 'right') {
        this.xrRightGamepad = gp;
        rightTrig = trig;
        if (btnA && !this.vehicleButton && this.activeInterior === 'none' && !this.activeDialogueSession) {
          if (this.driver.mine || this.driver.offer) { this.driver.use(); this.dialogueToggleCooldown = 0.6; }
          else if (this.vrConfig.movementMode === 'walk' && !this.space.active && !this.drift && !this.nearNpcInfo && !this.doorInReach()) this.jump();
        }
        this.vehicleButton = btnA;
        if (btnA && !this.driver.mine) rightTalkPressed = true;
      }
    }

    if (rightTalkPressed && this.dialogueToggleCooldown <= 0) {
      if (this.activeDialogueSession) {
        this.closeDialogue();
        this.dialogueToggleCooldown = 0.45;
      } else if (this.nearNpcInfo) {
        this.startDialogueWithNearestNpc();
        this.dialogueToggleCooldown = 0.45;
      } else if (this.doorInReach() && this.activeInterior === 'none') {
        this.knock();
        this.dialogueToggleCooldown = 0.8;
      }
    }

    for (const i of [0, 1] as const) {
      const pad = i ? this.xrRightGamepad : this.xrLeftGamepad;
      this.gloves[i].update(dt, pad?.buttons[0]?.value ?? 0, pad?.buttons[1]?.value ?? 0, !!this.items.held(i));
    }

    // Only display the left-wrist HUD when the user intentionally turns their left wrist toward their face!
    // Eliminates the floating black/dark rectangle in lower-left peripheral vision both indoors & outdoors.
    // Hands and shop counters come close to the eyes; high up, depth is better spent on the distance.
    const near = this.activeInterior !== 'none' || this.driver.mine ? 0.1 : this._worldPos.y < 60 || this.landedPlanet !== 'earth' ? 0.2 : NEAR_PLANE;
    if (this.camera.near !== near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    this.wristPanel.getWorldPosition(this._wristWorldPos);
    this.wristPanel.getWorldQuaternion(this._wristQuat);
    this._wristForward.set(0, 0, 1).applyQuaternion(this._wristQuat).normalize();
    this.camera.getWorldPosition(this._wristCamPos);
    this._wristDir.subVectors(this._wristCamPos, this._wristWorldPos).normalize();
    const wristDist = this._wristCamPos.distanceTo(this._wristWorldPos);
    const wristFacing = this._wristForward.dot(this._wristDir);
    this.wristPanel.visible = wristFacing > 0.36 && wristDist < 1.35 * this.flightRig.scale.x;

    // Check clicking the Wrist "OPEN VR MENU" badge with the right controller laser!
    const rightJustPressed = rightTrig && !this.rightTriggerPrevForWrist;
    this.rightTriggerPrevForWrist = rightTrig;
    if (rightJustPressed && this.wristPanel.visible) {
      this.xrHands[1].getWorldPosition(this._wristOrigin);
      this.xrHands[1].getWorldQuaternion(this._wristQuat);
      this._wristDir.set(0, 0, -1).applyQuaternion(this._wristQuat).normalize();
      this._wristRaycaster.set(this._wristOrigin, this._wristDir);
      this._wristRaycaster.far = 2.0 * this.flightRig.scale.x;
      if (this._wristRaycaster.intersectObject(this.wristPanel, false).length > 0) {
        togglePressed = this.trigEaten[1] = true;
        this.menuClick(1);
      }
    }

    if (togglePressed && this.menuToggleCooldown <= 0) {
      this.toggleVrMenu();
      this.menuToggleCooldown = 0.45;
    }

    const floorIdx = this.activeInteriorHandle
      ? this.activeInteriorHandle.getFloorIndex(this.flightRig.position.y)
      : 1;

    this._xrTriggers[0] = leftTrig;
    this._xrTriggers[1] = rightTrig;
    if (!leftTrig) this.trigEaten[0] = false;
    if (!rightTrig) this.trigEaten[1] = false;

    const menuPointing = this.vrMenu.updateInteraction(
      elapsed,
      this.xrHands,
      this._xrTriggers,
      {
        destination: this.destination,
        gameMode: this.gameMode,
        activeInterior: this.activeInterior,
        currentFloor: floorIdx,
        totalFloors: this.activeInteriorHandle?.floorHeights.length ?? 1,
        realm: this.currentRealm,
        landedPlanet: this.landedPlanet,
        shaderConfig: this.shaderConfig,
        atmosphereConfig: this.atmosphereConfig,
        vrConfig: this.vrConfig,
        godConfig: this.godConfig,
        godStats: this.godPhysics.getStats(),
        biomeName: this.currentBiomeName,
        quests: () => this.story.list(),
        life: () => this.life.list(),
        money: this.life.view.money,
      }
    );

    const dialoguePointing = this.vrDialoguePanel.updateInteraction(
      this.xrHands,
      this._xrTriggers,
      this.activeDialogueSession
    );

    const pointing = menuPointing | dialoguePointing;
    if (leftTrig && pointing & 1) this.trigEaten[0] = true;
    if (rightTrig && pointing & 2) this.trigEaten[1] = true;

    if (this.story.armed) for (const i of [0, 1] as const) {
      if (this._xrTriggers[i] && !this.storyTrigger[i] && !this.trigEaten[i]) {
        this.xrHands[i].getWorldPosition(this._wristOrigin);
        this.xrHands[i].getWorldQuaternion(this._wristQuat);
        this.story.strike(this._wristOrigin, this._wristDir.set(0, 0, -1).applyQuaternion(this._wristQuat).normalize());
      }
      this.storyTrigger[i] = this._xrTriggers[i];
    }

    return pointing !== 0;
  }

  /** Close enough for the A button to mean the door rather than a jump. */
  private doorInReach(): boolean {
    return this.nearPortal !== null && this.nearPortal.distance <= 6;
  }

  private driver!: Driver;
  private vehicleButton = false;

  private createDriver(): Driver {
    const { effects } = this.godPhysics, _at = new THREE.Vector3(), engine = this;
    const bridge = () => this.godBridge;
    return new Driver({
      scene: this.scene, rig: this.flightRig, camera: this.camera, keys: this.keys, velocity: this.velocity,
      look: {
        get yaw() { return engine.yaw; }, set yaw(v) { engine.yaw = v; }, get pitch() { return engine.pitch; }, set pitch(v) { engine.pitch = v; },
        get targetYaw() { return engine.targetYaw; }, set targetYaw(v) { engine.targetYaw = v; }, get targetPitch() { return engine.targetPitch; }, set targetPitch(v) { engine.targetPitch = v; },
      },
      pads: () => (this.xrSession ? { left: this.xrLeftGamepad, right: this.xrRightGamepad, hands: this.xrHands } : null),
      gamepad: () => this.pollDesktopGamepad(),
      place: () => (this.space.active ? 'space' : this.landedPlanet),
      ground: (x, z) => (this.space.active || this.landedPlanet !== 'earth' || this.onCityPad(x, z) ? this.getOutdoorGroundHeight(x, z) : this.infiniteWorld.getGroundHeightAt(x, z)),
      water: (x, z) => {
        const { hasWater, waterLevel } = this._waterStateCache;
        if (!hasWater || this.space.active || this.landedPlanet !== 'earth' || this.getBedHeight(x, z) > waterLevel - 0.4) return null;
        return waterLevel + this.atmosphere.waves.heightAt(x, z);
      },
      wall: (x, y, z, radius) => this.wallAt(x, y, z, radius),
      smash: (at, v, mass) => {
        const pace = v.length();
        bridge().carveBuildingAtImpact?.(at.x + v.x * 0.03, at.y, at.z + v.z * 0.03, Math.min(6, 0.9 + pace * 0.035 * Math.cbrt(mass)), v.x, v.y, v.z, 8);
        effects.spawnConcreteDebris(at.x, at.y, at.z, 14, 6 + pace * 0.3);
        effects.spawnGlassShatter(at.x, at.y + 1, at.z, 12);
        this.audio.near(at.x, at.y, at.z).playMetalCrunch(Math.min(1, pace / 30));
      },
      strike: (at, reach, v) => this.godPhysics.ram(at, reach, v, this.godConfig.goreLevel, bridge()),
      wreck: (at, v) => {
        if (v.owned) { this.life.garage.lose(v.owned); v.owned = null; }
        effects.spawnExplosion(at.x, at.y, at.z, 1.4, this.getOutdoorGroundHeight(at.x, at.z), this.space.active);
        this.audio.near(at.x, at.y, at.z).playExplosion(0.9);
        bridge().triggerCityPanic(at.x, at.z, 60);
      },
      scrape: (at, force) => { effects.spawnSparks(at.x, at.y, at.z, 6 + Math.round(force * 14), 6); this.audio.near(at.x, at.y, at.z).playMetalCrunch(force * 0.6); },
      smoke: (at) => effects.puffs.add({ x: at.x, y: at.y, z: at.z, size: 0.8, grow: 1.4, life: 1.6, alpha: 0.55, vy: 2.2, color: '#26231f', drag: 1 }),
      spray: (at, size) => { effects.puffs.add({ x: at.x, y: at.y + 0.3, z: at.z, size: 0.7 + size, grow: 1.2, life: 0.7, alpha: 0.4 * size, vy: 1.6, color: '#eef5f8', drag: 1.5 }); this.atmosphere.waves.disturb(at.x, at.z, 1.8, 0.12 * size); },
      shake: (amount) => { this.addCameraShake(amount); bridge().pulseHaptic?.(0, Math.min(1, amount), 70); bridge().pulseHaptic?.(1, Math.min(1, amount), 70); },
      inSpace: () => this.space.active,
      cruise: (boost) => this.drift * (boost ? 2 : 1) || cruiseSpeed(this.space.active, this.space.active ? this.space.clearance : this.flightRig.position.y - this.getOutdoorGroundHeight(this.flightRig.position.x, this.flightRig.position.z), this.vrConfig.speedMultiplier * (boost ? 4 : 1.2)),
      gravity: () => 9.8 * gravityOn(this.landedPlanet),
      gone: (v) => { if (v.owned) this.life.garage.drive(v.owned, false); },
      street: (at, reach, take) => {
        if (this.landedPlanet !== 'earth' || this.space.active) return null;
        const own = this.life.standing.find((s) => Math.hypot(s.at.x - at.x, s.at.z - at.z) < reach + 1 && Math.abs(s.at.y - at.y) < 5);
        if (own) return { kind: 'car', label: own.car.stolen ? own.car.name : `Your ${own.car.name}`, ...own.at, scaleX: 2, scaleY: 1.4, scaleZ: 4.5, colorHex: own.car.color, mass: 1, organic: false, subKind: own.car.kind, owned: own.car.id };
        return bridge().hijackNearestWorldEntity(_at.copy(at), null, reach, take ? 'take' : 'look') ?? null;
      },
      stand: (x, y, z, yaw, flying) => {
        this.setMovement(flying ? 'fly' : 'walk');
        this.placeRig(_at.set(x, y + (this.xrSession ? 0 : this.getEffectiveEyeHeight(false)), z), yaw, 0);
        this.walkGrounded = true;
      },
      seated: () => {
        this.manualOverride = true;
        if (this.vrConfig.playerScale !== 1) { this.updateVrConfig({ ...this.vrConfig, playerScale: 1 }); this.callbacks.onSyncConfigs?.({ vrConfig: this.vrConfig }); }
      },
      taken: (v, spec) => {
        if (spec.owned) { this.life.garage.drive(spec.owned, true); return; }
        const side = v.make.half[0] + 0.6, x = v.at.x + Math.cos(v.yaw) * side, z = v.at.z - Math.sin(v.yaw) * side;
        this.godPhysics.toss({ kind: 'pedestrian', label: 'Driver', x, y: v.at.y + 1, z, yaw: v.yaw, scaleX: 0.65, scaleY: 1.72, scaleZ: 0.55, colorHex: '#5b6b7c', mass: 0.65, organic: true }, Math.cos(v.yaw) * 3, 1.4, -Math.sin(v.yaw) * 3);
        bridge().triggerCityPanic(x, z, 18);
        v.owned = this.life.stealCar(spec)?.id ?? null;
        if (v.owned) this.life.garage.drive(v.owned, true);
      },
      buzz: (strength) => { bridge().pulseHaptic?.(0, strength, 40); bridge().pulseHaptic?.(1, strength, 40); },
      engine: (kind, effort, speed) => this.audio.updateEngine(kind, effort, speed),
    });
  }

  /** The wall something this wide would be inside of, and the way out. */
  private wallAt(x: number, y: number, z: number, radius: number): { x: number; z: number; depth: number } | null {
    const away = this.landedPlanet !== 'earth', blocks = away ? this.activePlanetSurface?.solids : this.heroCity?.crowdMetadata.buildings, origin = away ? [0, 0] : this.loadedHubOrigin;
    if (!blocks || !origin || this.space.active) return null;
    for (const block of blocks) {
      if (y > block.height) continue;
      const push = pushOut(block, x - origin[0], z - origin[1], radius);
      if (push && this.buildingDestruction.hitTestVoxelizedCell(x, y + 1, z, 0.6) !== false) return push;
    }
    return null;
  }

  private items!: Items;
  private readonly itemHeld = [{ grip: false, trigger: false }, { grip: false, trigger: false }];
  private itemOffer: { label: string; use?: string } | null = null;
  private itemSwing = 1;
  private itemScan = 0;
  private readonly laid = new Set<string>();

  private createItems(): Items {
    const { effects } = this.godPhysics, bridge = () => this.godBridge, _at = new THREE.Vector3(), _to = new THREE.Vector3(), push = { x: 0, z: 0, depth: 0 };
    const indoors = () => (this.activeInterior !== 'none' ? this.activeInteriorHandle : null);
    return new Items({
      scene: this.scene,
      ground: (x, y, z) => {
        const inside = indoors();
        if (inside) return inside.getFloorHeightAt(x, z, y);
        return this.landedPlanet !== 'earth' || this.space.active || this.onCityPad(x, z) ? this.getOutdoorGroundHeight(x, z) : this.infiniteWorld.getGroundHeightAt(x, z);
      },
      water: (x, z) => {
        const { hasWater, waterLevel } = this._waterStateCache;
        return !hasWater || indoors() || this.space.active || this.landedPlanet !== 'earth' || this.getBedHeight(x, z) > waterLevel - 0.4 ? null : waterLevel + this.atmosphere.waves.heightAt(x, z);
      },
      wall: (x, y, z, radius) => {
        const inside = indoors();
        if (!inside) return this.wallAt(x, y, z, radius);
        const { minX, maxX, minZ, maxZ } = inside.bounds;
        const out = (nx: number, nz: number, depth: number) => { push.x = nx; push.z = nz; push.depth = depth; return push; };
        if (x < minX + radius) return out(1, 0, minX + radius - x);
        if (x > maxX - radius) return out(-1, 0, x - maxX + radius);
        if (z < minZ + radius) return out(0, 1, minZ + radius - z);
        if (z > maxZ - radius) return out(0, -1, z - maxZ + radius);
        for (const [ax, az, bx, bz, low, high] of inside.walls ?? []) {
          if (y < low || y > high || x < ax - radius || x > bx + radius || z < az - radius || z > bz + radius) continue;
          const sides = [x - ax + radius, bx + radius - x, z - az + radius, bz + radius - z], least = Math.min(...sides), i = sides.indexOf(least);
          return out(i === 0 ? -1 : i === 1 ? 1 : 0, i === 2 ? -1 : i === 3 ? 1 : 0, least);
        }
        return null;
      },
      gravity: () => (this.space.active ? 0 : 9.8 * gravityOn(this.landedPlanet) * (this.landedPlanet === 'earth' ? this.story.gravity : 1)),
      strike: (at, reach, v, mass) => {
        const force = mass * v.length();
        if (force < 5 || indoors() || this.space.active || this.landedPlanet !== 'earth') return false;
        if (this.godPhysics.ram(at, reach, _to.copy(v).multiplyScalar(Math.min(1, mass / 5)), mass > 2 ? this.godConfig.goreLevel : 'off', bridge(), true)) return true;
        // A sledgehammer goes through brick.
        if (mass < 8 || !this.wallAt(at.x, at.y, at.z, 0.35)) return false;
        bridge().carveBuildingAtImpact?.(at.x + v.x * 0.04, at.y, at.z + v.z * 0.04, 1, v.x, v.y, v.z, 3);
        effects.spawnConcreteDebris(at.x, at.y, at.z, 8, 5);
        return true;
      },
      sound: (at, what, force) => this.audio.near(at.x, at.y, at.z).playItem(what, force),
      spray: (at, d) => effects.puffs.add({ x: at.x, y: at.y, z: at.z, vx: d.x * 7, vy: d.y * 7, vz: d.z * 7, size: 0.16, grow: 4.5, life: 1.1, alpha: 0.5, color: '#eef1f2', drag: 3.2 }),
      trail: (at) => effects.spawnSparks(at.x, at.y, at.z, 2, 1.6, '#ffce7a', true),
      burst: (at) => {
        const color = ['#ff5a4a', '#6ad0ff', '#ffd45a', '#a7ff7a', '#e58bff'][Math.floor(Math.random() * 5)];
        effects.spawnSparks(at.x, at.y, at.z, 90, 26, color); effects.flash(at.x, at.y, at.z, 240, color, 160);
        this.audio.near(at.x, at.y, at.z).playItem('boom', 1);
      },
      shards: (at) => effects.spawnGlassShatter(at.x, at.y, at.z, 10),
      music: (on, at) => { if (on) this.audio.playRadio(at.x, at.y, at.z); },
      shine: (from, d) => {
        // The lamp the explosions use, held just short of whatever the beam lands on.
        let far = 1.5;
        while (far < 26 && from.y + d.y * far > this.getOutdoorGroundHeight(from.x + d.x * far, from.z + d.z * far) + 0.6 && !this.wallAt(from.x + d.x * far, from.y + d.y * far, from.z + d.z * far, 0.8)) far += 0.8;
        if (indoors()) far = 2.2;
        effects.flash(from.x + d.x * far, from.y + d.y * far + 0.2, from.z + d.z * far, 9 + far * 1.6, '#fff0cf', 14 + far * 0.5);
      },
      photo: () => { this.camera.getWorldDirection(_to); this.camera.getWorldPosition(_at); effects.flash(_at.x + _to.x * 2, _at.y + _to.y * 2, _at.z + _to.z * 2, 60, '#ffffff', 30); if (!this.xrSession) this.callbacks.onPhoto?.(); },
      buzz: (hand, strength) => { if (hand !== 2) bridge().pulseHaptic?.(hand, strength, 50); },
    });
  }

  /** Puts something in the player's hand. */
  public giveItem(kind: ItemKind): void {
    const hand = this.xrSession ? (this.items.held(1) ? 0 : 1) : 2;
    this.items.drop(hand);
    this.handPose(hand);
    this.items.take(hand, this.items.add(kind, this._itemAt.x, this._itemAt.y, this._itemAt.z), this._itemAt, this._itemTurn);
    // In a headset nobody is squeezing yet: it stays until the grip has been closed and opened again.
    if (hand !== 2) this.itemHeld[hand].grip = false;
  }
  private readonly _itemAt = new THREE.Vector3();
  private readonly _itemTurn = new THREE.Quaternion();
  private readonly _itemDir = new THREE.Vector3();

  private handPose(hand: 0 | 1 | 2): void {
    if (hand !== 2) {
      this.xrHands[hand].getWorldPosition(this._itemAt); this.xrHands[hand].getWorldQuaternion(this._itemTurn);
    } else {
      // On a screen the hand hangs below the eye, and comes round when it swings.
      this.camera.getWorldQuaternion(this._itemTurn);
      const s = this.itemSwing, arc = s < 1 ? Math.sin(s * Math.PI) : 0;
      this._itemAt.set(0.3 - arc * 0.45, -0.28 + arc * 0.16, -0.55 - arc * 0.25).applyQuaternion(this._itemTurn);
      this._itemTurn.multiply(this._ctrlQuat.setFromEuler(this._euler.set(0.35 - arc * 0.7, 0.1 + arc * 1.1, arc * 0.5, 'YXZ')));
      this.camera.getWorldPosition(this._wristCamPos); this._itemAt.add(this._wristCamPos);
    }
    this._itemDir.set(0, 0, -1).applyQuaternion(this._itemTurn);
  }

  private updateItems(dt: number): void {
    const { items } = this;
    items.place = this.activeInterior !== 'none' ? `in-${this.activeBuildingLabel ?? this.activeInterior}` : this.space.active ? 'space' : this.landedPlanet;
    this.itemOffer = null;
    if (this.xrSession) {
      for (const hand of [0, 1] as const) {
        const gp = hand ? this.xrRightGamepad : this.xrLeftGamepad, was = this.itemHeld[hand], grip = (gp?.buttons[1]?.value ?? 0) > 0.55, trigger = this._xrTriggers[hand] && !this.trigEaten[hand];
        this.handPose(hand);
        // Bare hands reach further than god hands, which have other things to pull.
        const near = this.driver.mine || items.held(hand) ? null : items.reach(this._itemAt, this._itemDir, 0.28, this.gameMode === 'god-mode' ? 0 : 3.5);
        if (near) this.itemOffer ??= near.make;
        if (grip && !was.grip && near) items.take(hand, near, this._itemAt, this._itemTurn);
        else if (!grip && was.grip) items.drop(hand);
        items.move(hand, this._itemAt, this._itemTurn, dt);
        if (items.held(hand) && !this.vrMenu.isOpen) { if (trigger && !was.trigger) items.use(hand); if (trigger) items.squeeze(hand); }
        was.grip = grip; was.trigger = trigger;
      }
    } else {
      this.itemSwing = Math.min(1, this.itemSwing + dt * 2.6);
      if (!items.held(2) && !this.driver.mine && this.vrConfig.movementMode === 'walk') {
        this.camera.getWorldPosition(this._itemAt); this.camera.getWorldDirection(this._itemDir);
        this.itemOffer = items.reach(this._itemAt, this._itemDir, 0.6, 3.2)?.make ?? null;
      }
      this.handPose(2);
      items.move(2, this._itemAt, this._itemTurn, dt);
      if (this.keys.has('KeyX')) items.squeeze(2);
    }
    if ((this.itemScan -= dt) < 0) { this.itemScan = 1.5; this.layOutItems(); }
    items.update(dt, this._worldPos);
  }

  /** What people leave lying about, in the same places each time. */
  private layOutItems(): void {
    if (this.activeInterior !== 'none' || this.landedPlanet !== 'earth' || this.space.active || this._worldPos.y > 40 || this.incursion.running || !this.onCityPad(this._worldPos.x, this._worldPos.z)) return;
    const size = 16, [ox, oz] = this.loadedHubOrigin ?? [0, 0], cx = Math.floor(this._worldPos.x / size), cz = Math.floor(this._worldPos.z / size);
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const key = `${cx + i},${cz + j}`, chance = hash3(cx + i, cz + j, 71);
      if (chance > 0.16 || this.laid.has(key)) continue;
      const x = (cx + i + hash3(cx + i, cz + j, 72)) * size, z = (cz + j + hash3(cx + i, cz + j, 73)) * size;
      this.laid.add(key);
      if (Math.hypot(x - this._worldPos.x, z - this._worldPos.z) < 5 || this.wallAt(x, 1, z, 0.6) || !this.heroCity?.crowdMetadata || Math.abs(x - ox) > 700 || Math.abs(z - oz) > 700) continue;
      const kinds: ItemKind[] = ['can', 'coffee', 'bottle', 'can', 'coffee', 'football', 'basketball', 'umbrella', 'suitcase', 'cone', 'cone', 'radio', 'wrench', 'bat'];
      this.items.add(kinds[Math.floor(hash3(cx + i, cz + j, 74) * kinds.length)], x, this.getOutdoorGroundHeight(x, z) + 0.5, z, chance * 40).found = true;
    }
    // Far cells may be laid again when the player comes back.
    if (this.laid.size > 600) this.laid.clear();
  }

  private itemHint(): string | null {
    const held = this.xrSession ? this.items.held(1) ?? this.items.held(0) : this.items.held(2);
    if (held) return this.xrSession ? `${held.make.label.toUpperCase()}${held.make.use ? ` · TRIGGER: ${held.make.use.toUpperCase()}` : ''}` : `${held.make.label}${held.make.use ? ` · X ${held.make.use}` : ''} · Q throw · E put down`;
    return this.itemOffer ? (this.xrSession ? `GRIP: PICK UP ${this.itemOffer.label.toUpperCase()}` : `${this.itemOffer.label} · press E to pick up`) : null;
  }

  private setMovement(mode: VrPerformanceConfig['movementMode']): void {
    if (this.vrConfig.movementMode === mode) return;
    this.updateVrConfig({ ...this.vrConfig, movementMode: mode });
    this.callbacks.onSyncConfigs?.({ vrConfig: this.vrConfig });
  }

  /** Puts the player in a new vehicle; says why not if there is no room for one. */
  public driveNew(kind: VehicleKind): string | null {
    if (this.activeInterior !== 'none') this.exitInterior();
    if (this.driver.spawn(kind)) return null;
    return this.space.active ? `No use for a ${MAKES[kind].label.toLowerCase()} out here` : 'No open water within reach: try nearer a river or the coast';
  }

  private vehicleHint(): string | null {
    const { mine, offer } = this.driver, item = mine ? null : this.itemHint();
    if (item) return item;
    if (mine) {
      const fly = mine.make.way === 'wheels' ? 'Space handbrake' : mine.make.way === 'boat' ? 'Shift faster' : mine.make.way === 'plane' ? 'W power, E nose up' : 'E up, Q down';
      return this.xrSession ? `A: GET OUT OF ${mine.make.label.toUpperCase()}` : `${mine.make.label} · ${fly} · V view · F get out`;
    }
    return offer && this.activeInterior === 'none' ? (this.xrSession ? `A: DRIVE ${offer.label.toUpperCase()}` : `${offer.label} · press F to ${offer.vehicle ? 'get in' : 'take it'}`) : null;
  }

  /** Ends whatever a hand keeps going, once the hands are wanted elsewhere. */
  private letGoOfPowers(): void {
    this.godPhysics.releaseGravityWell(this.godConfig, this.godBridge);
    if (this.godHand0Holding) this.godPhysics.releaseGrab(0, this._handDir0, this.godConfig, this.godBridge);
    if (this.godHand1Holding) this.godPhysics.releaseGrab(1, this._handDir1, this.godConfig, this.godBridge);
    this.godHand0Holding = this.godHand1Holding = false;
    // A trigger already down when the powers come back has not asked for one.
    this.xrTrigPrev[0] = this.xrTrigPrev[1] = true;
  }

  private menuClick(hand: 0 | 1): void {
    this.audio.playTick();
    this.godBridge.pulseHaptic?.(hand, 0.35, 18);
  }

  private readonly storyTrigger = [false, false];
  private spaceHolding = false;

  private readonly surroundings: Surroundings = { people: 0, traffic: 0, birds: 0, surf: 0, room: 0 };
  private shoreTurn = 0;

  /** Sets the sounds of the street, the shore or the room from what is about. */
  private listenAround(isInside: boolean, dt: number): void {
    const s = this.surroundings, at = this._worldPos, outdoors = !isInside && this.landedPlanet === 'earth' && !this.space.active;
    s.room = isInside ? 1 : 0;
    if (!outdoors) {
      s.traffic = isInside ? 0.12 * this.streetLife.traffic : 0;
      s.people = isInside && !['house', 'apartment', 'penthouse', 'chalet', 'observatory'].includes(this.activeInterior) ? 0.3 : 0;
      s.birds = s.surf = 0;
    } else {
      const high = Math.max(0, at.y - this.getOutdoorGroundHeight(at.x, at.z)), { hour } = this.streetLife, day = hour > 5 && hour < 19 ? 1 : 0;
      s.people = this.urbanHere ? this.streetLife.people * Math.exp(-high / 45) : 0;
      s.traffic = this.urbanHere ? this.streetLife.traffic * Math.exp(-high / 260) : 0;
      s.birds = day * Math.exp(-high / 90) * (this.urbanHere ? 0.35 : 1) * (1 - Math.min(1, this.urbanUniforms.uUfWetness.value * 2));
      // One look at the ground a frame, in a turning ring, finds the water's edge.
      this.shoreTurn += 2.4;
      const { hasWater, waterLevel } = this._waterStateCache, reach = 15 + ((this.shoreTurn * 11) % 75);
      const wet = hasWater && this.getOutdoorGroundHeight(at.x + Math.cos(this.shoreTurn) * reach, at.z + Math.sin(this.shoreTurn) * reach) < waterLevel - 0.3 ? Math.exp(-high / 60) : 0;
      s.surf += (wet - s.surf) * Math.min(1, dt * 1.2);
    }
    this.audio.updateSurroundings(s);
  }

  private updateGodModeControls(rawDt: number, elapsed: number, menuPointing: boolean): void {
    const activeEarthGod =
      this.gameMode === 'god-mode' &&
      this.activeInterior === 'none' &&
      (this.landedPlanet === 'earth' || Boolean(this.activePlanetSurface?.wreck)) &&
      !this.space.active &&
      this._worldPos.y < 1850;

    this.godHand0.visible = activeEarthGod && Boolean(this.xrSession);
    this.godHand1.visible = activeEarthGod && Boolean(this.xrSession);

    if (!menuPointing && !this.driver.mine) this.updateSpaceGrab(rawDt);
    if (!activeEarthGod || (this.driver.mine && this.xrSession)) {
      if (this.xrSession) this.letGoOfPowers();
      this.godPhysics.effects.setLightningBeam(0, false, 0, 0, 0, 0, 0, 0);
      this.godPhysics.effects.setLightningBeam(1, false, 0, 0, 0, 0, 0, 0);
      this.godPhysics.updateTargetHighlight(1, false, this._worldPos, this._forward, this.godBridge, elapsed);
      this.desktopGodJustPressed = false;
      return;
    }

    if (this.xrSession) {
      // Dual-Hand WebXR Telekinetic Grab, Reel, Crush, Throw & God Powers (zero-GC loop)
      let anyGravityWellHeld = false;

      for (let h = 0; h < 2; h++) {
        const idx: 0 | 1 = h === 0 ? 0 : 1;
        const ctrl = this.xrHands[idx];
        const gp = idx === 0 ? this.xrLeftGamepad : this.xrRightGamepad;
        const pos = idx === 0 ? this._handPos0 : this._handPos1;
        const dir = idx === 0 ? this._handDir0 : this._handDir1;

        ctrl.getWorldPosition(pos);
        ctrl.getWorldQuaternion(this._handQuat);
        dir.set(0, 0, -1).applyQuaternion(this._handQuat).normalize();
        this.godPhysics.updateHandPose(idx, pos, dir, rawDt);

        const gripDown = (gp?.buttons[1]?.value ?? 0) > 0.55 || Boolean(gp?.buttons[1]?.pressed);
        const trigDown = this._xrTriggers[idx] && !this.trigEaten[idx];
        const gripJustPressed = gripDown && !this.xrGripPrev[idx];
        const gripJustReleased = !gripDown && this.xrGripPrev[idx];
        const trigJustPressed = trigDown && !this.xrTrigPrev[idx];
        this.xrGripPrev[idx] = gripDown;
        this.xrTrigPrev[idx] = trigDown;

        if (this.items.held(idx)) continue;
        if (gripJustPressed) {
          const grabbed = this.godPhysics.tryGrab(idx, pos, dir, this.vrConfig.playerScale, this.godBridge);
          if (idx === 0) this.godHand0Holding = grabbed;
          else this.godHand1Holding = grabbed;
        } else if (gripJustReleased) {
          this.godPhysics.releaseGrab(idx, dir, this.godConfig, this.godBridge);
          if (idx === 0) this.godHand0Holding = false;
          else this.godHand1Holding = false;
        }

        const isHolding = idx === 0 ? this.godHand0Holding : this.godHand1Holding;
        if (isHolding) {
          const axisY = gp?.axes[3] ?? gp?.axes[1] ?? 0;
          if (Math.abs(axisY) > 0.16) {
            this.godPhysics.reelGrabDistance(
              idx,
              -axisY * rawDt * Math.max(12, 8 * this.vrConfig.playerScale),
              this.vrConfig.playerScale
            );
          }
          if (trigDown) {
            this.godPhysics.crushHeldObject(idx, rawDt, this.godConfig, this.godBridge);
          }
          this.godPhysics.effects.setLightningBeam(idx, false, 0, 0, 0, 0, 0, 0);
        } else {
          const { power } = this.godConfig;
          if (power !== 'lightning' || !trigDown) this.godPhysics.effects.setLightningBeam(idx, false, 0, 0, 0, 0, 0, 0);
          if (trigDown && power !== 'grab-throw') {
            anyGravityWellHeld ||= power === 'gravity-well' || power === 'black-hole';
            this.godPhysics.triggerGodPower(power, idx, pos, dir, true, trigJustPressed, this.godConfig, this.godBridge);
          }
        }
      }

      if (!anyGravityWellHeld) {
        this.godPhysics.releaseGravityWell(this.godConfig, this.godBridge);
      }

      // Ground target highlight ring from Right VR hand
      this.godPhysics.updateTargetHighlight(1, !menuPointing, this._handPos1, this._handDir1, this.godBridge, elapsed);
    } else {
      // Full Desktop God Mode Fallback: Mouse ray / camera aim, Left-click grab/throw or power, E crush, Scroll reel
      if (this._desktopAimDir.lengthSq() < 0.01) {
        this.camera.getWorldPosition(this._desktopAimPos);
        this.camera.getWorldDirection(this._desktopAimDir);
      } else {
        this.camera.getWorldPosition(this._desktopAimPos);
      }
      this.godPhysics.updateHandPose(2, this._desktopAimPos, this._desktopAimDir, rawDt);

      if (this.desktopGodHoldingGrab) {
        if (this.keys.has('KeyE')) {
          this.godPhysics.crushHeldObject(2, rawDt, this.godConfig, this.godBridge);
        }
        this.godPhysics.effects.setLightningBeam(0, false, 0, 0, 0, 0, 0, 0);
      } else if (this.desktopGodPointerDown && this.godConfig.power !== 'grab-throw') {
        this.godPhysics.triggerGodPower(
          this.godConfig.power,
          2,
          this._desktopAimPos,
          this._desktopAimDir,
          true,
          this.desktopGodJustPressed,
          this.godConfig,
          this.godBridge
        );
      } else {
        this.godPhysics.effects.setLightningBeam(0, false, 0, 0, 0, 0, 0, 0);
      }
      this.godPhysics.effects.setLightningBeam(1, false, 0, 0, 0, 0, 0, 0);
      this.godPhysics.updateTargetHighlight(2, true, this._desktopAimPos, this._desktopAimDir, this.godBridge, elapsed);
    }

    this.desktopGodJustPressed = false;
  }

  private readStored(key: string): string | null {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }

  private updateRings(elapsed: number): number | null {
    if (
      this.gameMode !== 'ring-run' ||
      this.activeInterior !== 'none' ||
      this.landedPlanet !== 'earth' ||
      this.space.active ||
      this.flightRig.position.y > 1600 ||
      this.ringMeshes.length === 0
    ) {
      return null;
    }

    this.camera.getWorldPosition(this._worldPos);
    const active = this.ringMeshes[this.activeRingIndex];
    const waypoint = this.destination.rings[this.activeRingIndex];
    if (!active || !waypoint) return null;

    this.ringMeshes.forEach((rm, idx) => {
      rm.inner.rotation.z = elapsed * (idx === this.activeRingIndex ? 2.4 : 0.7);
      const isTarget = idx === this.activeRingIndex;
      rm.beacon.visible = isTarget;
      const outerMat = rm.outer.material as THREE.MeshStandardMaterial;
      if (rm.collected) {
        outerMat.color.set('#10b981');
        outerMat.emissive.set('#10b981');
        outerMat.emissiveIntensity = 0.6;
      } else if (isTarget) {
        outerMat.color.set('#f59e0b');
        outerMat.emissive.set('#f59e0b');
        outerMat.emissiveIntensity = 2.2;
      } else {
        outerMat.color.set('#38bdf8');
        outerMat.emissive.set('#38bdf8');
        outerMat.emissiveIntensity = 1.1;
      }
    });

    const ringWorldPos = this._lookTarget.copy(active.group.position).add(this.ringsGroup.position);
    const dist = this._worldPos.distanceTo(ringWorldPos);
    if (this.ringsCollected > 0) this.ringTime = elapsed - this.ringStart;
    if (dist < waypoint.radius + 14) {
      if (this.ringsCollected === 0) {
        this.ringStart = elapsed;
        this.ringTime = 0;
      }
      active.collected = true;
      this.ringsCollected++;
      this.score += 250 * this.combo;
      this.combo = Math.min(8, this.combo + 1);
      this.audio.playRingChime(this.combo);
      if (this.ringsCollected >= this.ringMeshes.length) {
        this.ringMeshes.forEach((rm) => {
          rm.collected = false;
        });
        this.ringsCollected = 0;
        this.activeRingIndex = 0;
        const key = `terraflight:ring-best:${this.destination.id}`, best = Number(this.readStored(key)) || Infinity;
        this.ringBest = Math.min(best, this.ringTime);
        try { window.localStorage.setItem(key, String(this.ringBest)); } catch { /* Private windows keep no records. */ }
        if (this.ringTime < best) for (let i = 1; i <= 4; i++) window.setTimeout(() => this.audio.playRingChime(i * 2), i * 130);
      } else {
        this.activeRingIndex = (this.activeRingIndex + 1) % this.ringMeshes.length;
      }
    }
    return dist;
  }

  /** Re-lights the world from the live sky whenever time of day or weather changes. */
  private updateSkyEnvironment(dt: number, isInside: boolean): void {
    this.environmentCooldown -= dt;
    const version = this.atmosphere.getEnvironmentVersion();
    if (version !== this.environmentVersion && (this.environmentCooldown <= 0 || !this.skyEnvironment)) {
      const next = this.atmosphere.captureEnvironment(this.pmrem);
      this.skyEnvironment?.dispose();
      this.skyEnvironment = next;
      this.environmentVersion = version;
      this.environmentCooldown = 1.2;
    }
    const environment = isInside ? this.roomEnvironment : this.skyEnvironment;
    this.scene.environment = environment?.texture ?? null;
    const vacuum = !isInside && (this.space.active || Boolean(this.activePlanetSurface?.airless));
    this.scene.environmentIntensity = isInside ? 0.45 : vacuum ? 0.12 : 1;
    if (isInside) {
      // Rooms carry their own fittings; daylight only leaks in.
      this.atmosphere.hemiLight.intensity *= 0.4;
      this.atmosphere.sunLight.intensity *= 0.15;
    }
  }

  private updateSunShadow(dt: number): void {
    const sun = this.atmosphere.sunLight;
    if (!sun.castShadow) return;
    const altitude = Math.max(0, this._worldPos.y);
    const reach = altitude < 60 ? 210 : altitude < 220 ? 420 : 900;
    const snap = reach / 7;
    const x = Math.round(this._worldPos.x / snap) * snap;
    const z = Math.round(this._worldPos.z / snap) * snap;
    const key = this.shadowKey;
    key.age += dt;
    const version = this.atmosphere.getEnvironmentVersion();
    const direction = this.atmosphere.keyLightDir;
    // Aimed at the ground, which may be a mountain top or a crater floor.
    const ground = this.landedPlanet === 'earth' ? this.getOutdoorGroundHeight(x, z) : (this.activePlanetSurface?.getGroundHeightAt(x, z) ?? 0);
    sun.target.position.set(x, ground, z);
    sun.position.set(x + direction.x * 1100, ground + Math.max(90, direction.y * 1100), z + direction.z * 1100);
    sun.target.updateMatrixWorld();
    // Streamed-in geometry gets picked up by the slow refresh.
    if (key.x === x && key.z === z && key.reach === reach && key.sun === version && key.age < 4) return;
    Object.assign(key, { x, z, reach, sun: version, age: 0 });
    const camera = sun.shadow.camera;
    camera.left = camera.bottom = -reach;
    camera.right = camera.top = reach;
    camera.updateProjectionMatrix();
    sun.shadow.normalBias = reach / 900;
    this.renderer.shadowMap.needsUpdate = true;
  }

  private tick(): void {
    if (this.disposed || this.contextLost) return;

    this.clock.update();
    const rawFrameDelta = this.clock.getDelta();
    const dt = Math.min(rawFrameDelta, 0.08);
    this.frameTimeMs = rawFrameDelta * 1000;
    if (this.frameTimeSamples.length < 120) {
      this.frameTimeSamples.push(this.frameTimeMs);
    } else {
      this.frameTimeSamples[this.frameTimeWriteIdx] = this.frameTimeMs;
      this.frameTimeWriteIdx = (this.frameTimeWriteIdx + 1) % 120;
    }
    const elapsed = this.clock.getElapsed();
    this.doorCooldown = Math.max(0, this.doorCooldown - dt);

    const menuPointing = this.pollVrMenuAndWristInteraction(elapsed, dt);

    this.urbanUniforms.uUfTime.value = elapsed;
    if (this.portalDissolve) {
      this.updateSpatialPortalDissolve(dt);
    }
    if (this.paused) {
      if (!this.xrSession) {
        this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 10, dt);
        this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 10, dt);
        this.roll = THREE.MathUtils.damp(this.roll, 0, 8, dt);
        this._euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
        this.camera.quaternion.setFromEuler(this._euler);
      }
    } else {
      this.updateFlightAndOutdoorWalk(dt, elapsed, menuPointing);
    }
    this.camera.getWorldPosition(this._worldPos);
    if (this.activeInterior === 'none') { this.updateSpaceTravel(); this.updateDescent(dt); }
    if (!this.paused) { this.story.update(elapsed, dt); this.life.update(dt); }
    if (this.xrSession) this.ticker.show(this.life.view.breaking, this.life.view.note, !!this.driver.mine);
    else this.ticker.mesh.visible = false;

    const simDt = this.paused
      ? 0
      : dt * (this.gameMode === 'god-mode' ? this.godConfig.timeScale : 1.0);
    const isInside = this.activeInterior !== 'none';
    this.driver.fleet.group.visible = !isInside;
    if (!this.paused) this.updateItems(simDt);

    if (isInside) {
      this.heroRoot.visible = false;
      this.infiniteWorld.group.visible = false;
      this.planetRoot.visible = false;
      this.space.group.visible = false;
      this.ringsGroup.visible = false;
      this.worldEvents.group.visible = false;
      this.godPhysics.group.visible = false;
      this.buildingDestruction.group.visible = false;
      this.interiorRoot.visible = true;
      this.activeInteriorHandle?.update(elapsed);
      this.nearPortal = null;
      this.nearNpcSnapshot = null;
      this.nearNpcInfo = null;
      if (this.activeDialogueRuntime) this.closeDialogue();
      this.wildlifeCtx.elapsed = elapsed;
      this.wildlifeCtx.dt = dt;
      this.wildlifeCtx.playerPos.copy(this._worldPos);
      this.wildlifeCtx.playerBiome = 'suburbs';
      this.wildlifeCtx.waterLevel = -50;
      this.wildlifeCtx.hasWater = false;
      this.wildlifeCtx.visible = false;
      this.wildlife.update(this.wildlifeCtx);
      if (!this.portalDissolve) {
        this.atmosphere.setAtmosphereVeil(0);
      }
      this.atmosphere.updateFrame(elapsed, dt, this._worldPos, this.velocity, -50, false, 0, -50);
    } else {
      this.interiorRoot.visible = false;

      const airless = Boolean(this.activePlanetSurface?.airless);
      this.space.update(elapsed, this._worldPos, this.camera.getWorldQuaternion(this._ctrlQuat), {
        landed: this.landedPlanet, airless, sun: this.space.active ? this.space.toSun : this._spaceSun.copy(this.atmosphere.sunDir),
        place: this.spacePlace, travel: this.velocity, dt, pixel: this.renderer.getPixelRatio(), pace: this.gameMode === 'god-mode' ? this.godConfig.timeScale : 1,
      });
      const inSpace = this.space.active;
      if (!inSpace && (this.incursion.running || this._worldPos.y > 700)) this.space.prepare();
      this.updateFlung(dt);
      if (inSpace && this.incursion.running) {
        // Got away in time: from up here it is two globes falling together.
        const { left } = this.incursion;
        this.incursion.reset();
        this.space.meetTwin(left);
      }
      this.nearPlanetName = inSpace ? this.space.nearest.name : null;

      if (this.landedPlanet !== 'earth') {
        this.activePlanetSurface?.update(elapsed, this._worldPos);
        this.planetRoot.visible = true;
        this.heroRoot.visible = false;
        this.infiniteWorld.group.visible = false;
        this.ringsGroup.visible = false;
        this.worldEvents.group.visible = false;
        const wreck = inSpace ? undefined : this.activePlanetSurface?.wreck;
        this.godPhysics.group.visible = this.buildingDestruction.group.visible = Boolean(wreck);
        if (wreck) {
          this._waterStateCache.hasWater = wreck.water !== null;
          this._waterStateCache.waterLevel = wreck.water ?? -100;
          this.updateGodModeControls(dt, elapsed, menuPointing);
          this.godPhysics.update(dt, elapsed, this._worldPos, this.gameMode === 'god-mode', this.godConfig, this.godBridge);
          this.buildingDestruction.syncIfDirty();
        }
        this.nearPortal = null;
        this.nearNpcSnapshot = null;
        this.nearNpcInfo = null;
        if (this.activeDialogueRuntime) this.closeDialogue();
        this.oceanHeadingCountry = null;
        this.oceanProgress = 0;

        const resolved = this.resolveEffectiveWeather('desert', 0);
        this.atmosphere.setEffectiveWeather(resolved.weather, resolved.targets);
        this.activeWeatherLabel = WEATHER_DISPLAY_LABELS[resolved.weather];

        this.wildlifeCtx.elapsed = elapsed;
        this.wildlifeCtx.dt = dt;
        this.wildlifeCtx.playerPos.copy(this._worldPos);
        this.wildlifeCtx.playerBiome = 'desert';
        this.wildlifeCtx.waterLevel = -100;
        this.wildlifeCtx.hasWater = false;
        this.wildlifeCtx.visible = false;
        this.wildlifeUpdateAccumulator = 0;
        this.wildlife.update(this.wildlifeCtx);

        this.currentBiomeName = this.activePlanetSurface?.name ?? '';
        this.currentRealm = 'planets';
        this.updateSunShadow(dt);
        this.atmosphere.updateFrame(
          elapsed,
          dt,
          this._worldPos,
          this.velocity,
          -100,
          false,
          0,
          this.getOutdoorGroundHeight(this._worldPos.x, this._worldPos.z)
        );
      } else {
        this.heroRoot.visible = !inSpace && this.heroCity !== null;
        this.infiniteWorld.group.visible = !inSpace;
        this.planetRoot.visible = false;
        this.ringsGroup.visible = this.gameMode === 'ring-run' && !inSpace && this.heroCity !== null;
        this.worldEvents.group.visible = !inSpace;
        this.godPhysics.group.visible = !inSpace;
        this.buildingDestruction.group.visible = !inSpace;

        if (!this.portalDissolve) {
          // Thin cloud hides the moment the flat map becomes a globe.
          const height = inSpace ? (this.space.nearest.id === 'earth' ? this.space.nearest.height : 1e9) : this._worldPos.y;
          this.atmosphere.setAtmosphereVeil(Math.exp(-(((height - 2470) / 150) ** 2)), '#dce9f7');
        }

        if (!inSpace) {
          const nearest = findNearestWorldDestination(this._worldPos.x, this._worldPos.z);
          // A trip under way decides for itself which city to build.
          if (this.portalDissolve?.city) { /* streamed by the fade */ }
          else if (nearest.distance < 1950) {
            if (this.loadedHubId !== nearest.dest.id) this.streamHeroHub(nearest.dest);
            else if (this.heroLoad) this.abandonHeroLoad();
          } else if (nearest.distance > 2350) {
            this.abandonHeroLoad();
            if (this.loadedHubId !== null) this.unmountHeroHub();
          }

          const chunkInfo = this.infiniteWorld.update(
            this._worldPos.x,
            this._worldPos.z,
            this.loadedHubId,
            this.loadedHubOrigin,
            this.pavedStreets,
            this._worldPos.y,
            simDt,
            this.heroCity?.crowdMetadata.buildings
          );
          setMoverLight(this.atmosphere.keyLightDir, this.urbanUniforms.uUfWetness.value * 1.4, this.urbanUniforms.uUfNightFactor.value);
          this.streetLife = streetLifeAt(this.atmosphereConfig.preset, this.urbanUniforms.uUfWetness.value);
          if (this.story.people !== 1 || this.story.traffic !== 1) {
            const { people, traffic } = this.story;
            this.streetLife.people *= people; this.streetLife.workers *= people; this.streetLife.leisure *= people; this.streetLife.traffic *= traffic;
          }
          this.trafficUpdateAccumulator += simDt;
          if (this.trafficUpdateAccumulator >= 1 / 12) {
            const trafficDt = Math.min(this.trafficUpdateAccumulator, 0.12);
            this.trafficUpdateAccumulator = 0;
            this.infiniteWorld.updateTraffic(
              elapsed,
              trafficDt,
              this._worldPos.x,
              this._worldPos.z,
              this.loadedHubId,
              this.loadedHubOrigin,
              this.streetLife.traffic
            );
          }
          const inHeroCore = nearest.distance < 1280;
          this.currentBiomeName = inHeroCore ? nearest.dest.name : chunkInfo.biomeName;
          const currentBiomeKind =
            chunkInfo.biomeKind ?? sampleInfiniteBiome(this._worldPos.x, this._worldPos.z);

          // 3. Scan BOTH Hero City Portals AND Infinite Procedural World Portals (100s of Enterable Buildings!)
          let bestPortal: NearPortalInfo | null = null;
          let bestPortalDist = 15;

          if (this.heroCity && this.loadedHubOrigin) {
            this._localHeroPos.set(
              this._worldPos.x - this.loadedHubOrigin[0],
              this._worldPos.y,
              this._worldPos.z - this.loadedHubOrigin[1]
            );
            // Pedestrian decision/pathfinding runs at 36Hz instead of every render
            // frame. The city visuals still update at display rate using the latest state.
            this.crowdUpdateAccumulator += simDt;
            if (this.crowdUpdateAccumulator >= 1 / 36) {
              const crowdDt = Math.min(this.crowdUpdateAccumulator, 0.05);
              this.crowdUpdateAccumulator = 0;
              this.crowdBehavior.update(
                elapsed,
                crowdDt,
                this._localHeroPos,
                this.activeDialogueSession?.npcId ?? null,
                currentBiomeKind
              );
            }
            this.heroCityUpdateAccumulator += simDt;
            if (this.heroCityUpdateAccumulator >= 1 / 30) {
              const cityDt = Math.min(this.heroCityUpdateAccumulator, 0.05);
              this.heroCityUpdateAccumulator = 0;
              const sirens = this.heroCity.sirens, [cityX, cityZ] = this.loadedHubOrigin!;
              sirens.length = 0;
              for (const u of this.godPhysics.effects.emergency.units) if (u.active) sirens.push({ x: u.x - cityX, z: u.z - cityZ, parked: u.parked });
              this.heroCity.update(elapsed, cityDt, this._localHeroPos, true, this.streetLife);
            }

            // NPC proximity and dialogue queries are spatial scans; 10Hz is ample
            // for interaction and avoids repeating the same search every render frame.
            this.npcScanAccumulator += simDt;
            if (this.npcScanAccumulator >= 0.1) {
              this.npcScanAccumulator = 0;
              const snap = this.heroCity.getNearestNpc(this._localHeroPos, 6.2);
              this.nearNpcSnapshot = snap;
              if (snap) {
                const persona = getNpcPersona(
                  this.loadedHubId ?? this.destination.id,
                  snap.npcId,
                  snap.archetype
                );
                this.nearNpcInfo = {
                  npcId: snap.npcId,
                  name: persona.name,
                  occupation: persona.occupation,
                  distance: Math.max(1, Math.round(snap.distance)),
                  mood: snap.mood,
                  wasBumped: snap.wasBumped,
                };
              } else {
                this.nearNpcInfo = null;
              }

              if (this.activeDialogueRuntime) {
                const stillClose = this.heroCity.getNearestNpc(this._localHeroPos, 16.0) !== null;
                if (!stillClose) {
                  this.closeDialogue();
                } else {
                  this.heroCity.setConversingNpc(
                    this.activeDialogueSession!.npcId,
                    this._localHeroPos
                  );
                }
              }
            }
          } else {
            this.crowdUpdateAccumulator += simDt;
            if (this.crowdUpdateAccumulator >= 1 / 36) {
              const crowdDt = Math.min(this.crowdUpdateAccumulator, 0.05);
              this.crowdUpdateAccumulator = 0;
              this.crowdBehavior.update(elapsed, crowdDt, this._worldPos, null, currentBiomeKind);
            }
            this.nearNpcSnapshot = null;
            this.nearNpcInfo = null;
            if (this.activeDialogueRuntime) this.closeDialogue();
          }

          // Portal lookup walks every active building entrance. Cache the nearest
          // result briefly instead of scanning the full portal set on every frame.
          this.portalScanAccumulator += simDt;
          if (this.portalScanAccumulator >= 0.1) {
            this.portalScanAccumulator = 0;
            bestPortal = null;
            bestPortalDist = 15;
            if (this.heroCity && this.loadedHubOrigin) {
              for (const p of this.heroCity.portals) {
                const dist = this._localHeroPos.distanceTo(p.position);
                if (dist < bestPortalDist) {
                  bestPortalDist = dist;
                  bestPortal = { id: p.id, label: p.label, distance: Math.round(dist), seed: p.seed };
                  this.nearDoor = { at: new THREE.Vector3(p.position.x + this.loadedHubOrigin[0], p.position.y, p.position.z + this.loadedHubOrigin[1]), yaw: p.mesh.rotation.y, door: { type: p.id, label: p.label, seed: p.seed ?? 1, x: p.position.x + this.loadedHubOrigin[0], y: p.position.y, z: p.position.z + this.loadedHubOrigin[1], yaw: p.mesh.rotation.y } };
                  bestPortal.sign = this.life.sign(this.nearDoor.door);
                }
              }
            }
            for (const wp of this.infiniteWorld.getActivePortals()) {
              const dist = this._worldPos.distanceTo(wp.worldPos);
              if (dist < bestPortalDist) {
                bestPortalDist = dist;
                bestPortal = { id: wp.id, label: wp.label, distance: Math.round(dist), seed: wp.seed };
                this.nearDoor = { at: wp.worldPos, yaw: wp.rotY, door: { type: wp.id, label: wp.label, seed: wp.seed ?? 1, x: wp.worldPos.x, y: wp.worldPos.y, z: wp.worldPos.z, yaw: wp.rotY } };
                bestPortal.sign = this.life.sign(this.nearDoor.door);
              }
            }
            this.cachedNearPortal = bestPortal;
            this.cachedPortalDistance = bestPortalDist;
          }
          bestPortal = this.cachedNearPortal;
          bestPortalDist = this.cachedPortalDistance;
          this.nearPortal = this.gameMode === 'god-mode' && !this.xrSession ? null : bestPortal;
          // Doors open for someone walking up to them, not for anyone who passes by.
          const door = this.nearDoor?.at;
          if (
            (this.gameMode !== 'god-mode' || (this.xrSession && this.vrConfig.movementMode === 'walk' && this.vrConfig.playerScale < 2)) && bestPortal && door && this.doorCooldown <= 0 &&
            Math.hypot(door.x - this._worldPos.x, door.z - this._worldPos.z) < 2.6 && Math.abs(door.y - this._worldPos.y) < 4 &&
            (door.x - this._worldPos.x) * this.velocity.x + (door.z - this._worldPos.z) * this.velocity.z > 0.8
          ) {
            if (!this.life.speaking) this.knock();
          }

          // 4. Horizon Guide Compass
          if (!inHeroCore) {
            this.currentRealm = currentBiomeKind === 'ocean' ? 'ocean' : 'city';
            this.camera.getWorldDirection(this._forward);
            const ahead = findDestinationAhead(
              this._worldPos.x,
              this._worldPos.z,
              this._forward.x,
              this._forward.z,
              this.loadedHubId ?? undefined
            );
            if (ahead && ahead.distance < 14000) {
              const km = (ahead.distance / 1000).toFixed(1);
              this.oceanHeadingCountry = `${ahead.dest.name} (${km} km · HDG ${Math.round(ahead.bearingDeg)}°)`;
              this.oceanProgress = THREE.MathUtils.clamp(1 - (ahead.distance - 1500) / 5500, 0, 1);
            } else {
              this.oceanHeadingCountry = `Endless Frontier · ${chunkInfo.biomeName}`;
              this.oceanProgress = 0;
            }
          } else {
            this.currentRealm = 'city';
            this.oceanHeadingCountry = null;
            this.oceanProgress = 0;
          }

          // 5. Biome-Accurate Water Level & Dynamic Particle Weather (strictly prevent any city or landmark flooding!)
          const inHeroHubZone = nearest.distance < 1950;
          const isGrandCanyonZone =
            nearest.dest.id === 'grand-canyon' && nearest.distance < 2100;
          const isDesert =
            currentBiomeKind === 'desert' ||
            (nearest.dest.id === 'giza' && nearest.distance < 2100);
          const effectiveHasWater = inHeroHubZone
            ? nearest.dest.hasWater && !isDesert
            : !isDesert && currentBiomeKind !== 'canyon' && currentBiomeKind !== 'badlands-mesa';
          const effectiveWaterY = isGrandCanyonZone ? 6.5 : -2.2;
          this._waterStateCache.hasWater = effectiveHasWater;
          this._waterStateCache.waterLevel = effectiveWaterY;

          const resolved = this.resolveEffectiveWeather(currentBiomeKind, nearest.distance);
          this.atmosphere.setEffectiveWeather(resolved.weather, resolved.targets);
          this.activeWeatherLabel = WEATHER_DISPLAY_LABELS[resolved.weather];

          // 6. Per-Coordinate Wildlife Management System (biome-native spawning + strict geographic boundary containment)
          this.wildlifeCtx.elapsed = elapsed;
          this.wildlifeCtx.playerPos.copy(this._worldPos);
          this.wildlifeCtx.playerBiome = currentBiomeKind;
          this.wildlifeCtx.waterLevel = effectiveWaterY;
          this.wildlifeCtx.hasWater = effectiveHasWater;
          this.wildlifeCtx.visible = true;
          // Wildlife steering and habitat probes are simulation work, not render
          // work. Run them at 45Hz and keep rendering the last transforms in between.
          this.wildlifeUpdateAccumulator += simDt;
          if (this.wildlifeUpdateAccumulator >= 1 / 45) {
            this.wildlifeCtx.dt = Math.min(this.wildlifeUpdateAccumulator, 0.05);
            this.wildlifeUpdateAccumulator = 0;
            this.camera.getWorldPosition(this.wildlifeCtx.eye!);
            this.camera.getWorldDirection(this.wildlifeCtx.facing!);
            this.wildlife.update(this.wildlifeCtx);
          }

          // 7. Dynamic World Events (Hot Air Balloons, Blimps, Airliners, Slewing Cranes, Fireworks & Flyby Crowd Reactions)
          const landmarkHubWithoutConstruction =
            this.loadedHubId === 'grand-canyon' ||
            this.loadedHubId === 'swiss-alps' ||
            this.loadedHubId === 'rio' ||
            this.loadedHubId === 'giza' ||
            this.loadedHubId === 'great-wall';
          const inUrbanZone =
            (!landmarkHubWithoutConstruction && inHeroCore) ||
            currentBiomeKind === 'megacity' ||
            currentBiomeKind === 'suburbs';
          this.urbanHere = inUrbanZone;
          const worldReaction = this.worldEvents.update({
            elapsed,
            player: this._worldPos,
            speedKmh: this.velocity.length() * 3.6,
            timeOfDay: this.atmosphereConfig.preset,
            weather: resolved.weather,
            urban: inUrbanZone,
            nightlyShow: nearest.dest.id === 'disneyland' && nearest.distance < 900,
            groundHeightAt: this.sampleGroundHeightBound,
            isOpenCountry: this.isOpenCountry,
            isBuildingSite: this.isBuildingSite,
          });
          if (worldReaction && this.heroCity && this.loadedHubOrigin) {
            this.crowdBehavior.applyExternalStimulus(this._localHeroPos, worldReaction);
            const reactNpc = this.heroCity.getNearestNpc(this._localHeroPos, 28);
            if (reactNpc) {
              if (worldReaction === 'duck') {
                this.heroCity.setNpcMood(reactNpc.npcId, 'nervous');
              } else {
                this.heroCity.setNpcMood(reactNpc.npcId, 'chatting');
              }
            }
          }

          // 8. God Mode Sandbox Physics, Ragdolls, Sky/Sea Traffic, Emergency Responders & Dual-Hand Telekinesis
          this.updateGodModeControls(dt, elapsed, menuPointing);
          this.godPhysics.update(
            dt,
            elapsed,
            this._worldPos,
            this.gameMode === 'god-mode',
            this.godConfig,
            this.godBridge
          );
          this.incursion.update(dt * this.godConfig.timeScale, elapsed, this._worldPos, this.renderer.xr.isPresenting ? 0.0009 : (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / this.renderer.domElement.height);
          this.buildingDestruction.syncIfDirty();

          this.updateSunShadow(dt);
          const groundFloorY = this.getOutdoorGroundHeight(this._worldPos.x, this._worldPos.z);
          this.atmosphere.updateFrame(
            elapsed,
            dt,
            this._worldPos,
            this.velocity,
            // The canyon's river is part of the land; the sea stays where it is.
            -2.2,
            effectiveHasWater,
            0,
            groundFloorY
          );
        } else {
          this.currentRealm = this.space.realm;
          this.currentBiomeName = this.space.realm === 'orbit' ? 'Low Earth Orbit' : this.space.realm === 'asteroids' ? 'Asteroid Belt' : this.space.realm === 'galaxies' ? 'Intergalactic Space' : this.space.realm === 'andromeda' ? 'Outside Andromeda' : this.space.nearest.height > 6e9 ? 'Between the Stars' : `Near ${this.space.nearest.name}`;
          this.oceanHeadingCountry = null;
          this.oceanProgress = 0;
          this.nearPortal = null;
          this.nearNpcSnapshot = null;
          this.nearNpcInfo = null;
          if (this.activeDialogueRuntime) this.closeDialogue();
          this.activeWeatherLabel = 'Vacuum';

          this.wildlifeCtx.elapsed = elapsed;
          this.wildlifeCtx.dt = dt;
          this.wildlifeCtx.playerPos.copy(this._worldPos);
          this.wildlifeCtx.playerBiome = 'ocean';
          this.wildlifeCtx.waterLevel = -2;
          this.wildlifeCtx.hasWater = false;
          this.wildlifeCtx.visible = false;
          this.wildlifeUpdateAccumulator = 0;
          this.wildlife.update(this.wildlifeCtx);

          this.atmosphere.updateFrame(
            elapsed,
            dt,
            this._worldPos,
            this.velocity,
            -2.0,
            false,
            1,
            0
          );
          this.atmosphere.lightSpace(this._worldPos, this.space.toSun);
        }
      }
    }

    if (this.life.company) this.nearNpcInfo = this.life.company;
    if (this.story.company) this.nearNpcInfo = this.story.company;
    const nextRingDist = this.updateRings(elapsed);
    this.updateSkyEnvironment(dt, isInside);
    this.heroBatcher?.update(dt);
    const eyes = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : null;
    updateManagedInstances(eyes?.cameras.length ? eyes : this.camera, this.renderer.shadowMap.needsUpdate);
    if (this.portalDissolve?.city && this.portalDissolve.progress === 0.5) this.heroRoot.visible = this.infiniteWorld.group.visible = this.planetRoot.visible = this.space.group.visible = false;
    if (this.warming) return;
    const mirrorHeight = this._waterStateCache.hasWater ? this._waterStateCache.waterLevel : 0.06;
    const mirrorVisible = this._waterStateCache.hasWater || this.urbanUniforms.uUfWetness.value > 0.3;
    const wetStreets = this.urbanUniforms.uUfWetness.value > 0.3 && this._worldPos.y < 60;
    this.reflection.update(
      this.renderer, this.scene, this.camera, wetStreets ? 0.06 : mirrorHeight,
      !isInside && this.landedPlanet === 'earth' && !this.space.active && mirrorVisible && this.shaderConfig.reflections > 0.01
    );
    this.urbanUniforms.uUfLampHalo.value = this.renderer.xr.isPresenting && !this.post.glow.active(this.renderer) ? 1 : 0;
    this.post.render(this.renderer, this.scene, this.camera);

    const speedKmh = this.velocity.length() * 3.6;
    const altMeters = isInside
      ? (this.activeInteriorHandle?.getFloorIndex(this.flightRig.position.y) ?? 1) * 4
      : this.space.active
        ? Math.max(0, this.space.nearest.height)
        : Math.max(0, this._worldPos.y);
    this.sonicBoomCooldown = Math.max(0, this.sonicBoomCooldown - dt);
    if (
      !isInside &&
      !this.space.active &&
      this.landedPlanet === 'earth' &&
      this.sonicBoomCooldown <= 0 &&
      speedKmh >= 1225 &&
      this.prevSpeedKmh < 1225
    ) {
      this.audio.playSonicBoom();
      this.addCameraShake(0.45);
      this.sonicBoomCooldown = 6.0;
    }
    this.prevSpeedKmh = speedKmh;
    this.audio.ear = this.camera.matrixWorld;
    this.audio.updateFlight(isInside ? 0 : Math.min(speedKmh, 1200), altMeters);
    this.audio.updateEnvironment(this.activeWeatherLabel, altMeters, isInside);
    this.listenAround(isInside, dt);

    this.fpsFrames++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    const targetFps = this.xrSession ? this.xrSession.frameRate ?? 72 : this.isSoftwareGl ? 24 : 60;
    if (this.quality.update(rawFrameDelta, targetFps)) this.applyQualityLevel();

    if (this.xrSession && this.vrConfig.comfortVignette) {
      const safeDt = Math.max(1 / 120, Math.min(dt, 0.05));
      // A giant crosses the same ground in fewer strides.
      const speed = Math.hypot(this.velocity.length(), this.walkVerticalVel) / this.vrConfig.playerScale;
      const acceleration = this.velocity.distanceTo(this._comfortPreviousVelocity) / safeDt / this.vrConfig.playerScale;
      const speedStress = THREE.MathUtils.clamp((speed - 2) / 30, 0, 1);
      const accelerationStress = THREE.MathUtils.clamp((acceleration - 2.0) / 30, 0, 1);
      const turnStress = THREE.MathUtils.clamp(Math.abs(this.turnRate) / safeDt / 2, 0, 1);
      const targetComfort = Math.max(
        speedStress * 0.9,
        accelerationStress * 0.5,
        turnStress * 0.9
      );
      this.comfortVignetteOpacity = THREE.MathUtils.damp(
        this.comfortVignetteOpacity,
        targetComfort,
        8.5,
        safeDt
      );
      this._comfortPreviousVelocity.copy(this.velocity);
    } else {
      this.comfortVignetteOpacity = THREE.MathUtils.damp(
        this.comfortVignetteOpacity,
        0,
        10,
        Math.max(0, dt)
      );
      this._comfortPreviousVelocity.copy(this.velocity);
    }
    this.turnRate = 0;
    this.comfortVignetteMaterial.uniforms.uOpacity.value = this.comfortVignetteOpacity;
    const blind = this.comfortVignetteMaterial.uniforms.uBlind;
    blind.value = THREE.MathUtils.damp(blind.value, this.headInWall() ? 1 : 0, 16, dt);
    this.comfortVignetteMesh.visible = this.comfortVignetteOpacity > 0.01 || blind.value > 0.01;

    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.14) {
      this.telemetryAccum = 0;
      this.camera.getWorldDirection(this._forward);
      const heading =
        ((THREE.MathUtils.radToDeg(Math.atan2(this._forward.x, -this._forward.z)) % 360) + 360) % 360;

      const ox = this.destination.worldOrigin[0];
      const oz = this.destination.worldOrigin[1];
      const dLat = isInside ? 0 : -(this._worldPos.z - oz) / 111320;
      const dLng = isInside
        ? 0
        : (this._worldPos.x - ox) /
          (111320 * Math.max(0.15, Math.cos(THREE.MathUtils.degToRad(this.destination.lat))));

      if (this.xrSession) {
        this.updateWristHudCanvas(altMeters, speedKmh, heading);
      }

      const floorIdx = this.activeInteriorHandle
        ? this.activeInteriorHandle.getFloorIndex(this.flightRig.position.y)
        : 1;
      const floorLabel = this.activeInteriorHandle
        ? this.activeInteriorHandle.floorLabels[floorIdx - 1] ?? ''
        : '';

      const sampleCount = this.frameTimeSamples.length;
      if (sampleCount > 0) {
        this.frameTimeSortScratch.length = sampleCount;
        let overBudget = 0;
        const targetMs = 1000 / 72;
        for (let i = 0; i < sampleCount; i++) {
          const s = this.frameTimeSamples[i];
          this.frameTimeSortScratch[i] = s;
          if (s > targetMs) overBudget++;
        }
        this.frameTimeSortScratch.sort((a, b) => a - b);
        this.frameTimeP95Ms = this.frameTimeSortScratch[Math.min(
          sampleCount - 1,
          Math.ceil(sampleCount * 0.95) - 1
        )];
        this.frameBudgetOverrunPct = (overBudget / sampleCount) * 100;
      }

      this.callbacks.onTelemetry({
        altitudeMeters: Math.round(altMeters),
        speedKmh: Math.round(speedKmh),
        headingDeg: Math.round(heading),
        lat: this.destination.lat + dLat,
        lng: this.destination.lng + dLng,
        fps: this.currentFps,
        frameTimeMs: this.frameTimeMs,
        frameTimeP95Ms: this.frameTimeP95Ms,
        frameBudgetOverrunPct: this.frameBudgetOverrunPct,
        frameBudgetTargetMs: 1000 / 72,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        xrSupported: this.xrSupported,
        xrActive: Boolean(this.xrSession),
        vrMenuOpen: this.vrMenu.isOpen,
        activeInterior: this.activeInterior,
        activeBuildingLabel: this.activeBuildingLabel,
        currentFloor: floorIdx,
        totalFloors: this.activeInteriorHandle?.floorHeights.length ?? 1,
        floorLabel,
        nearPortal: this.nearPortal,
        vehicleHint: this.vehicleHint() ?? this.story?.goal ?? null,
        nearNpc: this.nearNpcInfo,
        activeDialogue: this.activeDialogueSession,
        life: this.life.view,
        realm: this.currentRealm,
        infiniteBiome: this.currentBiomeName,
        landedPlanet: this.landedPlanet,
        landedPlanetName: this.activePlanetSurface?.name ?? 'Earth',
        nearPlanetName: this.nearPlanetName,
        oceanHeadingCountry: this.oceanHeadingCountry,
        oceanProgress: this.oceanProgress,
        carCount: this.heroCity?.carCount ?? 0,
        pedestrianCount: this.heroCity?.pedestrianCount ?? 0,
        crowdMoods: this.heroCity?.moodCounts ?? {
          calm: 0,
          chatting: 0,
          nervous: 0,
          angry: 0,
          interacting: 0,
        },
        score: this.score,
        ringsCollected: this.ringsCollected,
        totalRings: this.destination.rings.length,
        ringTime: this.ringTime,
        ringBest: this.ringBest,
        combo: this.combo,
        nextRingDist: nextRingDist !== null ? Math.round(nextRingDist) : null,
        activeWeather: this.activeWeatherLabel,
        surfaceWetnessPct: Math.round(this.atmosphere.getLiveWeather().wetness * 100),
        planetTransitionText: this.portalDissolve?.label ?? null,
        wildlifeCount: this.wildlife.activeCount,
        godStats: this.godPhysics.getStats(),
        contextLost: this.contextLost,
        gamepadConnected: this.gamepadConnected,
        paused: this.paused,
      });
    }
  }

  public getGodModeStats(): GodModeStats {
    return this.godPhysics.getStats();
  }

  public getWildlifeStats(): WildlifeStats {
    return this.wildlife.getStats();
  }

  public getCrowdBehaviorStats(): CrowdBehaviorStats {
    return this.crowdBehavior.getStats();
  }

  public sampleBuildingDensityAt(worldX: number, worldZ: number): BuildingDensitySample {
    const biome = sampleInfiniteBiome(worldX, worldZ);
    if (this.heroCity && this.loadedHubOrigin) {
      return this.crowdBehavior.sampleBuildingDensityAt(
        worldX - this.loadedHubOrigin[0],
        worldZ - this.loadedHubOrigin[1],
        biome
      );
    }
    return this.crowdBehavior.sampleBuildingDensityAt(worldX, worldZ, biome);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.renderer.setAnimationLoop(null);

    if (this.xrSession) {
      void this.xrSession.end();
      this.xrSession = null;
    }

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.unmountHeroHub();
    this.disposeRings();
    this.flightRig.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else if (obj.material) {
          obj.material.dispose();
        }
      }
    });
    this.infiniteWorld.dispose();
    this.activePlanetSurface?.dispose();
    this.warmup.dispose();
    this.space.dispose();
    this.wildlife.dispose();
    this.worldEvents.dispose();
    this.incursion.dispose();
    this.story.dispose();
    this.life.dispose();
    this.ticker.dispose();
    this.godPhysics.dispose();
    this.buildingDestruction.dispose();
    this.activeInteriorHandle?.dispose();
    this.vrMenu.dispose();
    this.vrDialoguePanel.dispose();
    this.textures.dispose();
    this.atmosphere.dispose();
    this.audio.dispose();
    this.wristTexture.dispose();

    clearTerrainDamage();
    this.scene.environment = null;
    this.skyEnvironment?.dispose();
    this.roomEnvironment.dispose();
    this.pmrem.dispose();
    this.facadeAtlas.dispose();
    this.reflection.dispose();
    this.post.dispose();
    this.urbanUniforms.tfNoise.value?.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}

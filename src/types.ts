export type HeroDestinationId =
  | 'new-york'
  | 'london'
  | 'giza'
  | 'tokyo'
  | 'paris'
  | 'san-francisco'
  | 'grand-canyon'
  | 'rio'
  | 'rome'
  | 'athens'
  | 'swiss-alps'
  | 'dubai'
  | 'taj-mahal'
  | 'great-wall'
  | 'sydney'
  | 'reykjavik'
  | 'disneyland'
  | 'custom';

export type DestinationId = HeroDestinationId | (string & {});

export type WorldContinent =
  | 'North America'
  | 'South America'
  | 'Europe'
  | 'Middle East & Africa'
  | 'Asia'
  | 'Oceania';

export type CityArchTheme =
  | 'glass-metropolis'
  | 'european-heritage'
  | 'mediterranean'
  | 'asian-neon'
  | 'desert-modern'
  | 'tropical-coastal'
  | 'nordic-harbor'
  | 'alpine-valley';

export type ActiveInterior =
  | 'none'
  | 'shop'
  | 'office'
  | 'house'
  | 'apartment'
  | 'cafe'
  | 'museum'
  | 'temple'
  | 'library'
  | 'observatory'
  | 'chalet'
  | 'barn'
  | 'penthouse'
  | 'pyramid'
  | 'airport'
  | 'airplane-cabin'
  | 'tech-store'
  | 'supermarket'
  | 'hospital'
  | 'arcade'
  | 'school'
  | 'hotel'
  | 'bank'
  | 'mall'
  | 'cinema';

export type InteriorArchetype = Exclude<ActiveInterior, 'none'>;

export type MovementMode = 'fly' | 'walk';
export type ControlScheme = 'standard' | 'left-handed' | 'stick-only';
export type FlySteeringMode = 'controller' | 'head';
export type SandboxSpawnPreset = 'human' | 'tree' | 'car' | 'helicopter' | 'meteor' | 'planet';
export type WorldDisasterKind = 'tornado' | 'meteor-shower' | 'ufo-invasion' | 'earthquake' | 'fireworks';
export type CosmicRealm =
  | 'city'
  | 'ocean'
  | 'orbit'
  | 'planets'
  | 'galaxies'
  | 'multiverse'
  | 'hypercosmos';
export type PlanetId =
  | 'earth' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto'
  | 'moon' | 'phobos' | 'deimos' | 'io' | 'europa' | 'ganymede' | 'callisto' | 'titan' | 'enceladus' | 'triton' | 'charon'
  | 'sun' | 'kepler' | 'procedural';

export type ProceduralPlanetBiome =
  | 'terrestrial'
  | 'oceanic'
  | 'volcanic'
  | 'cryo'
  | 'desert'
  | 'crystalline'
  | 'bioluminescent'
  | 'gas-moon'
  | 'fungal'
  | 'ammonia-ocean'
  | 'tidally-locked'
  | 'silicate-desert'
  | 'methane-lakes'
  | 'super-terrestrial'
  | 'metallic-crust'
  | 'aurora-ice'
  | 'storm-world'
  | 'iron-dunes'
  | 'glass-desert'
  | 'spore-canopy'
  | 'archipelago'
  | 'twilight-ocean'
  | 'salt-ice'
  | 'obsidian'
  | 'cloud-giant'
  | 'ember-steppe'
  | 'prism-reef'
  | 'fossil-basin';

export interface ProceduralPlanetSpec {
  id: string;
  seed: number;
  name: string;
  galaxyName: string;
  starSystemName: string;
  biome: ProceduralPlanetBiome;
  radius: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  hasRings: boolean;
  ringColorHex: string;
  hasWater: boolean;
  waterLevel: number;
  waterColorHex: string;
  surfacePrimaryHex: string;
  surfaceSecondaryHex: string;
  surfaceAccentHex: string;
  skyZenithHex: string;
  skyHorizonHex: string;
  fogColorHex: string;
  sunColorHex: string;
  starColorHex: string;
  gravityScale: number;
  terrainRoughness: number;
  craterDensity: number;
  floraDensity: number;
  hasAliens?: boolean;
  alienCivName?: string | null;
}
export type GameMode = 'free-flight' | 'ring-run' | 'god-mode';
export type GodPowerMode =
  | 'grab-throw'
  | 'meteor'
  | 'lightning'
  | 'gravity-well'
  | 'shockwave'
  | 'black-hole'
  | 'tornado'
  | 'laser-beam'
  | 'freeze-ray';
export type GoreLevel = 'off' | 'arcade' | 'max';

export interface GodModeConfig {
  power: GodPowerMode;
  timeScale: number; // 0.15 (slow-mo) .. 1.0 (normal)
  throwForce: number; // 1.0 .. 5.0
  goreLevel: GoreLevel;
}

export interface GodModeStats {
  objectsThrown: number;
  vehiclesWrecked: number;
  chaosScore: number;
  chaosCombo: number;
  activeResponders: number;
  activeBodies: number;
  activeRagdolls: number;
  grabbedLeftLabel: string | null;
  grabbedRightLabel: string | null;
}

export type TimeOfDayPreset = 'golden-hour' | 'crisp-noon' | 'twilight' | 'night';
export type WeatherPreset =
  | 'auto'
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'sandstorm';
export type PerformanceProfile = 'quest3-90hz' | 'balanced' | 'ultra';

export interface RingWaypoint {
  x: number;
  y: number;
  z: number;
  radius: number;
  label?: string;
}

export interface DestinationConfig {
  id: DestinationId;
  name: string;
  region: string;
  country: string;
  continent?: WorldContinent;
  archTheme?: CityArchTheme;
  lat: number;
  lng: number;
  groundElevation: number;
  /** Continuous global coordinates in the infinite seamless Earth plane (meters) */
  worldOrigin: [number, number];
  spawnPos: [number, number, number];
  spawnLookAt: [number, number, number];
  waterLevel: number;
  hasWater: boolean;
  isCanyon?: boolean;
  defaultTimeOfDay: TimeOfDayPreset;
  heroLandmarks: string[];
  rings: RingWaypoint[];
}

export interface ShaderEnhancementConfig {
  enabled: boolean;
  splitCompare: boolean;
  splitPosition: number; // 0..1 screen X
  parallaxDepth: number; // 0..1
  facadeRelief: number; // 0..1
  glassReflectivity: number; // 0..1
  microDetailBlend: number; // 0..1
  windowGlow: number; // 0..1
  sharpenPhotogrammetry: number; // 0..1
  skyPmremEnabled?: boolean;
  contactAoEnabled?: boolean;
  blobShadowsEnabled?: boolean;
  worldGrimeEnabled?: boolean;
  normalRoughnessEnabled?: boolean;
  instanceVariationEnabled?: boolean;
  horizonHazeEnabled?: boolean;
  crispFacadesEnabled?: boolean;
}

export interface AtmosphereConfig {
  preset: TimeOfDayPreset;
  weather: WeatherPreset;
  sunElevation: number; // degrees -8..78
  sunAzimuth: number; // degrees 0..360
  cloudsEnabled: boolean;
  waterEnabled: boolean;
  hazeDensity: number; // 0..1
  scatteringIntensity: number; // 0..1 Rayleigh + Mie scattering strength
  dynamicExposure?: boolean;
  exposure?: number;
}

export interface VrPerformanceConfig {
  profile: PerformanceProfile;
  comfortVignette: boolean;
  snapTurn: boolean;
  turnSpeed: number;
  invertPitch: boolean;
  controlScheme: ControlScheme;
  flySteering: FlySteeringMode;
  playerScale: number; // 0.15 (tiny) .. 1.0 (human) .. 35.0 (titan god)
  speedMultiplier: number; // 0.15 (slow stroll) .. 25.0 (warp)
  movementMode: MovementMode;
  audioEnabled: boolean;
  autopilotOrbit: boolean;
  peopleDensity: number;
  gravityScale: number;
  timeRate: number;
  globalTimeScale: number;
  experimentalHyperSpeed: boolean;
  experimentalSuperJump: boolean;
  experimentalBouncyPhysics: boolean;
  experimentalDestructionScale: number;
  experimentalWireframe: boolean;
  showPerfOverlay: boolean;
  foveationLevel: number;
  xrFramebufferScale: number;
  dynamicResolution: boolean;
  lodEnabled: boolean;
  simLodEnabled: boolean;
  agentCapsEnabled: boolean;
  spatialHashEnabled: boolean;
  timeSliceEnabled: boolean;
  cloudLowCost: boolean;
  buildingLodEnabled: boolean;
  qualityPreset: 'auto' | 'low' | 'medium' | 'high';
}

export interface NearPortalInfo {
  id: InteriorArchetype;
  label: string;
  distance: number;
  seed?: number;
}

export interface CrowdMoodCounts {
  calm: number;
  chatting: number;
  nervous: number;
  angry: number;
  interacting: number;
}

export type NpcMood = 'calm' | 'chatting' | 'nervous' | 'angry' | 'interacting';

export interface NearNpcInfo {
  npcId: number;
  name: string;
  occupation: string;
  distance: number;
  mood: NpcMood;
  wasBumped: boolean;
}

export interface NpcDialogueChoice {
  id: string;
  label: string;
  tone: 'friendly' | 'curious' | 'apologize' | 'goodbye';
}

export interface NpcDialogueMessage {
  speaker: 'npc' | 'player';
  text: string;
}

export interface NpcDialogueSession {
  npcId: number;
  name: string;
  occupation: string;
  mood: NpcMood;
  cityLabel: string;
  line: string;
  history: NpcDialogueMessage[];
  choices: NpcDialogueChoice[];
  canEnd: boolean;
}

export interface FlightTelemetry {
  altitudeMeters: number;
  speedKmh: number;
  headingDeg: number;
  lat: number;
  lng: number;
  fps: number;
  /** Latest raw render-frame duration in milliseconds (not capped simulation dt). */
  frameTimeMs?: number;
  /** 95th percentile over the most recent 120 render frames. */
  frameTimeP95Ms?: number;
  /** Percentage of sampled frames exceeding the Quest 3 72 Hz frame budget. */
  frameBudgetOverrunPct?: number;
  frameBudgetTargetMs?: number;
  drawCalls?: number;
  triangles?: number;
  geometries?: number;
  textures?: number;
  xrSupported: boolean;
  xrActive: boolean;
  vrMenuOpen: boolean;
  activeInterior: ActiveInterior;
  activeBuildingLabel: string | null;
  currentFloor: number;
  totalFloors: number;
  floorLabel: string;
  nearPortal: NearPortalInfo | null;
  nearNpc: NearNpcInfo | null;
  activeDialogue: NpcDialogueSession | null;
  realm: CosmicRealm;
  infiniteBiome: string;
  activeWeather: string;
  surfaceWetnessPct: number;
  planetTransitionText: string | null;
  cosmicLayer: number;
  landedPlanet: PlanetId;
  landedPlanetName: string;
  nearPlanetName: string | null;
  alienCivilizationName: string | null;
  activeGalaxyName: string | null;
  activeStarSystemName: string | null;
  universeIndex: number;
  universeName: string;
  oceanHeadingCountry: string | null;
  oceanProgress: number; // 0..1 when approaching next world region
  carCount: number;
  pedestrianCount: number;
  wildlifeCount: number;
  crowdMoods: CrowdMoodCounts;
  score: number;
  ringsCollected: number;
  totalRings: number;
  combo: number;
  nextRingDist: number | null;
  godStats: GodModeStats;
  contextLost?: boolean;
  gamepadConnected?: boolean;
  paused?: boolean;
  loadingLabel?: string | null;
}

export interface FlightBookmark {
  id: string;
  name: string;
  biome: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  pitch: number;
  createdAt: number;
}

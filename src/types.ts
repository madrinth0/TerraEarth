import type { LifeView } from './engine/life/life';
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
export type ControlScheme = 'standard' | 'left-handed';
export type FlySteeringMode = 'controller' | 'head';
export type SandboxSpawnPreset = 'human' | 'tree' | 'car' | 'helicopter' | 'meteor' | 'planet';
export type CosmicRealm =
  | 'city'
  | 'ocean'
  | 'orbit'
  | 'planets'
  | 'asteroids'
  | 'galaxies'
  | 'blackhole'
  | 'stars'
  | 'andromeda'
  | 'empire'
  | 'random-world'
  | 'tesseract';
export type PlanetId =
  | 'earth' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto'
  | 'moon' | 'phobos' | 'deimos' | 'io' | 'europa' | 'ganymede' | 'callisto' | 'titan' | 'enceladus' | 'triton' | 'charon'
  | 'sun'
  /** Inside the black hole. */
  | 'tesseract'
  /** The hall of the Orrery, reached only through the story. */
  | 'hall'
  /** A world of another star, found again from its place in the galaxy. */
  | `x:${string}`;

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
  | 'freeze-ray'
  | 'nuke'
  | 'earthquake'
  | 'tsunami'
  | 'invasion'
  | 'incursion'
  | 'relic-star' | 'relic-glass' | 'relic-seam' | 'relic-coal' | 'relic-knot' | 'relic-breath' | 'relic-quiet';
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
  /** Room interiors behind glass. Cheap; the main close-range facade cost. */
  enabled: boolean;
  parallaxDepth: number; // 0..1 window recess depth
  facadeRelief: number; // 0..1 normal strength
  glassReflectivity: number; // 0..1
  microDetailBlend: number; // 0..1
  windowGlow: number; // 0..1 share and brightness of lit rooms
  reflections: number; // 0..1 planar reflections on water and wet streets
  bloom: number; // 0..1 (flat-screen only)
  look: 'natural' | 'cinematic' | 'vivid' | 'off';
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
  controlScheme: ControlScheme;
  flySteering: FlySteeringMode;
  playerScale: number; // 0.15 (tiny) .. 1.0 (human) .. 35.0 (titan god)
  speedMultiplier: number; // 0.15 (slow stroll) .. 25.0 (warp)
  movementMode: MovementMode;
  audioEnabled: boolean;
  /** 0 to 1; full when absent. */
  volume?: number;
  autopilotOrbit: boolean;
  showPerfOverlay: boolean;
  /** 0 keeps the edges of the headset view sharp, 1 saves the most work there. */
  foveationLevel: number;
  /** Headset resolution, taken up the next time VR starts. */
  xrFramebufferScale: number;
}

export interface NearPortalInfo {
  id: InteriorArchetype;
  label: string;
  distance: number;
  seed?: number;
  /** What the door says for itself: its price, or that it is shut. */
  sign?: string | null;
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
  /** What they think of the player, from -4 to 5, the same in words, and how they come across. */
  like?: number;
  standing?: string;
  hint?: string;
  /** Picks a voice that stays theirs. */
  voice?: number;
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
  /** What can be driven from here, or how to drive what the player is in. */
  vehicleHint: string | null;
  nearNpc: NearNpcInfo | null;
  activeDialogue: NpcDialogueSession | null;
  life?: LifeView;
  realm: CosmicRealm;
  infiniteBiome: string;
  activeWeather: string;
  surfaceWetnessPct: number;
  planetTransitionText: string | null;
  landedPlanet: PlanetId;
  landedPlanetName: string;
  nearPlanetName: string | null;
  oceanHeadingCountry: string | null;
  oceanProgress: number; // 0..1 when approaching next world region
  carCount: number;
  pedestrianCount: number;
  wildlifeCount: number;
  crowdMoods: CrowdMoodCounts;
  score: number;
  ringsCollected: number;
  totalRings: number;
  /** Seconds on this ring run, and the best full course at this place; 0 before there is one. */
  ringTime: number;
  ringBest: number;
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
  /** Which world it is on; missing on ones saved before there were others. */
  world?: PlanetId;
  createdAt: number;
}

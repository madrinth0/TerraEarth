import { useCallback, useEffect, useRef, useState } from 'react';
import { FlightHUD } from './components/FlightHUD';
import type { QuestAct } from './components/QuestList';
import { DESTINATIONS } from './data/destinations';
import { TIME_OF_DAY_PRESETS } from './engine/atmosphere';
import { TerraFlightEngine } from './engine/flightEngine';
import type { ItemKind } from './engine/items';
import type { VehicleKind } from './engine/vehicles';
import type {
  ActiveInterior,
  AtmosphereConfig,
  CosmicRealm,
  DestinationConfig,
  FlightBookmark,
  FlightTelemetry,
  GameMode,
  GodModeConfig,
  PlanetId,
  ShaderEnhancementConfig,
  VrPerformanceConfig,
} from './types';

const INITIAL_SHADER_CONFIG: ShaderEnhancementConfig = {
  enabled: true,
  parallaxDepth: 0.8,
  facadeRelief: 0.7,
  glassReflectivity: 0.75,
  microDetailBlend: 0.7,
  windowGlow: 0.75,
  reflections: 0.9,
  bloom: 0.6,
  look: 'cinematic',
};

const INITIAL_ATMOSPHERE: AtmosphereConfig = {
  preset: 'golden-hour',
  ...TIME_OF_DAY_PRESETS['golden-hour'],
  cloudsEnabled: true,
  waterEnabled: true,
  weather: 'auto',
  scatteringIntensity: 0.78,
  dynamicExposure: true,
  exposure: 1.05,
};

const INITIAL_VR_CONFIG: VrPerformanceConfig = {
  profile: 'quest3-90hz',
  comfortVignette: true,
  snapTurn: true,
  turnSpeed: 1.0,
  controlScheme: 'standard',
  flySteering: 'controller',
  playerScale: 1.0,
  speedMultiplier: 1.0,
  movementMode: 'fly',
  audioEnabled: false,
  autopilotOrbit: true,
  showPerfOverlay: false,
  foveationLevel: 0.7,
  xrFramebufferScale: 1.0,
};

const INITIAL_GOD_CONFIG: GodModeConfig = {
  power: 'grab-throw',
  timeScale: 1.0,
  throwForce: 2.0,
  goreLevel: 'arcade',
};

const INITIAL_TELEMETRY: FlightTelemetry = {
  altitudeMeters: 220,
  speedKmh: 96,
  headingDeg: 322,
  lat: DESTINATIONS[0].lat,
  lng: DESTINATIONS[0].lng,
  fps: 60,
  xrSupported: false,
  xrActive: false,
  vrMenuOpen: false,
  activeInterior: 'none',
  activeBuildingLabel: null,
  currentFloor: 1,
  totalFloors: 1,
  floorLabel: '',
  nearPortal: null,
  vehicleHint: null,
  nearNpc: null,
  activeDialogue: null,
  realm: 'city',
  infiniteBiome: 'Manhattan Core',
  landedPlanet: 'earth',
  landedPlanetName: 'Earth',
  nearPlanetName: null,
  oceanHeadingCountry: null,
  oceanProgress: 0,
  carCount: 124,
  pedestrianCount: 176,
  crowdMoods: { calm: 65, chatting: 28, nervous: 24, angry: 34, interacting: 25 },
  score: 0,
  ringsCollected: 0,
  totalRings: DESTINATIONS[0].rings.length,
  ringTime: 0,
  ringBest: 0,
  combo: 1,
  nextRingDist: null,
  activeWeather: 'Partly Cloudy',
  surfaceWetnessPct: 34,
  planetTransitionText: null,
  wildlifeCount: 230,
  godStats: {
    chaosScore: 0,
    chaosCombo: 1,
    activeBodies: 0,
    activeRagdolls: 0,
    objectsThrown: 0,
    vehiclesWrecked: 0,
    grabbedLeftLabel: null,
    grabbedRightLabel: null,
    activeResponders: 0,
  },
  loadingLabel: null,
};

const FAVORITES_KEY = 'terraflight:favorites';
const PREFS_KEY = 'terraflight:prefs';
const BOOKMARKS_KEY = 'terraflight:bookmarks';

function loadSavedBookmarks(): FlightBookmark[] {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (b): b is FlightBookmark =>
            Boolean(b) &&
            typeof b.id === 'string' &&
            typeof b.name === 'string' &&
            typeof b.worldX === 'number' &&
            typeof b.worldY === 'number' &&
            typeof b.worldZ === 'number'
        )
      : [];
  } catch {
    return [];
  }
}

function loadSavedFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) return ['new-york', 'tokyo', 'paris', 'swiss-alps'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return ['new-york', 'tokyo', 'paris', 'swiss-alps'];
  }
}

function loadSavedPrefs(): {
  shader?: Partial<ShaderEnhancementConfig>;
  vr?: Partial<Pick<VrPerformanceConfig, 'profile' | 'snapTurn' | 'comfortVignette'>>;
} {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TerraFlightEngine | null>(null);
  const photoRef = useRef<() => void>(() => {});
  const initialPrefsRef = useRef(loadSavedPrefs());
  const photoTimerRef = useRef<number | null>(null);

  const [destination, setDestination] = useState<DestinationConfig>(DESTINATIONS[0]);
  const [gameMode, setGameMode] = useState<GameMode>('free-flight');
  const [godConfig, setGodConfig] = useState<GodModeConfig>(INITIAL_GOD_CONFIG);
  const [activeInterior, setActiveInterior] = useState<ActiveInterior>('none');
  const [shaderConfig, setShaderConfig] = useState<ShaderEnhancementConfig>(() => ({
    ...INITIAL_SHADER_CONFIG,
    ...(initialPrefsRef.current.shader ?? {}),
  }));
  const [atmosphereConfig, setAtmosphereConfig] = useState<AtmosphereConfig>(INITIAL_ATMOSPHERE);
  const [vrConfig, setVrConfig] = useState<VrPerformanceConfig>(() => ({
    ...INITIAL_VR_CONFIG,
    ...(initialPrefsRef.current.vr ?? {}),
  }));
  const [telemetry, setTelemetry] = useState<FlightTelemetry>(INITIAL_TELEMETRY);
  const [vrNotice, setVrNotice] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(loadSavedFavorites);
  const [bookmarks, setBookmarks] = useState<FlightBookmark[]>(loadSavedBookmarks);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const initialShader: ShaderEnhancementConfig = {
      ...INITIAL_SHADER_CONFIG,
      ...(initialPrefsRef.current.shader ?? {}),
    };
    const initialVr: VrPerformanceConfig = {
      ...INITIAL_VR_CONFIG,
      ...(initialPrefsRef.current.vr ?? {}),
    };

    const engine = new TerraFlightEngine(
      container,
      DESTINATIONS[0],
      initialShader,
      INITIAL_ATMOSPHERE,
      initialVr,
      {
        onTelemetry: (next) => setTelemetry(next),
        onDestinationAutoChange: (nextDest) => setDestination(nextDest),
        onInteriorChange: (interior) => setActiveInterior(interior),
        onPhoto: () => photoRef.current(),
        onLoading: (done) => {
          const boot = document.getElementById('boot');
          boot?.style.setProperty('--done', String(done));
          if (done >= 1) boot?.remove();
        },
        onSyncConfigs: (sync) => {
          if (sync.gameMode) setGameMode(sync.gameMode);
          if (sync.godConfig) setGodConfig(sync.godConfig);
          if (sync.shaderConfig) setShaderConfig(sync.shaderConfig);
          if (sync.atmosphereConfig) setAtmosphereConfig(sync.atmosphereConfig);
          if (sync.vrConfig) setVrConfig(sync.vrConfig);
        },
      }
    );
    engineRef.current = engine;
    // Inspection hook for scripts/perf-probe.mjs and headset debugging (?debug).
    if (import.meta.env.DEV || new URLSearchParams(window.location.search).has('debug')) {
      (window as unknown as { __terra?: TerraFlightEngine }).__terra = engine;
    }

    return () => {
      if (photoTimerRef.current !== null) {
        window.clearTimeout(photoTimerRef.current);
        photoTimerRef.current = null;
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [favoriteIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
    } catch {
      // Ignore storage quota errors
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          shader: shaderConfig,
          vr: {
            profile: vrConfig.profile,
            snapTurn: vrConfig.snapTurn,
            comfortVignette: vrConfig.comfortVignette,
            turnSpeed: vrConfig.turnSpeed,
            controlScheme: vrConfig.controlScheme,
            flySteering: vrConfig.flySteering,
            audioEnabled: vrConfig.audioEnabled,
            foveationLevel: vrConfig.foveationLevel,
            xrFramebufferScale: vrConfig.xrFramebufferScale,
          },
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [shaderConfig, vrConfig]);

  const handleSelectDestination = useCallback(
    (dest: DestinationConfig) => {
      setDestination(dest);
      const presetDefaults = TIME_OF_DAY_PRESETS[dest.defaultTimeOfDay];
      const nextAtmo: AtmosphereConfig = {
        ...atmosphereConfig,
        preset: dest.defaultTimeOfDay,
        sunElevation: presetDefaults.sunElevation,
        sunAzimuth: presetDefaults.sunAzimuth,
        hazeDensity: presetDefaults.hazeDensity,
      };
      setAtmosphereConfig(nextAtmo);
      engineRef.current?.updateAtmosphereConfig(nextAtmo);
      engineRef.current?.setDestination(dest);
    },
    [atmosphereConfig]
  );

  const handleRandomCity = useCallback(() => {
    const pool = DESTINATIONS.filter((d) => d.id !== destination.id);
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    handleSelectDestination(pick);
  }, [destination.id, handleSelectDestination]);

  const handleToggleFavorite = useCallback((id: string) => {
    setFavoriteIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleJumpCoordinates = useCallback((lat: number, lng: number) => {
    engineRef.current?.flyToCoordinates(lat, lng);
  }, []);

  const handleCapturePhoto = useCallback(() => {
    if (photoTimerRef.current !== null) {
      window.clearTimeout(photoTimerRef.current);
    }
    const dataUrl = engineRef.current?.captureScreenshot();
    if (!dataUrl) {
      setPhotoNotice('Unable to capture screenshot right now.');
      photoTimerRef.current = window.setTimeout(() => setPhotoNotice(null), 2600);
      return;
    }
    const slug = destination.id.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `terraflight-${slug}-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setPhotoNotice(`Saved snapshot of ${destination.name}`);
    photoTimerRef.current = window.setTimeout(() => setPhotoNotice(null), 2600);
  }, [destination.id, destination.name]);
  useEffect(() => { photoRef.current = handleCapturePhoto; }, [handleCapturePhoto]);

  const handleChangeGameMode = useCallback((mode: GameMode) => {
    setGameMode(mode);
    engineRef.current?.setGameMode(mode);
    if (mode === 'god-mode') {
      setVrConfig((prev) =>
        prev.playerScale < 2.0 ? { ...prev, playerScale: 8.0, autopilotOrbit: false } : { ...prev, autopilotOrbit: false }
      );
    }
  }, []);

  const handleChangeGodConfig = useCallback((next: GodModeConfig) => {
    setGodConfig(next);
    engineRef.current?.updateGodConfig(next);
  }, []);

  const handleRebuildWorld = useCallback(() => {
    engineRef.current?.rebuildWorld();
  }, []);

  const handleFlyToDoor = useCallback((type: Exclude<ActiveInterior, 'none'>) => {
    engineRef.current?.flyToBuildingDoor(type);
  }, []);

  const handleExitInterior = useCallback(() => {
    engineRef.current?.exitInterior();
  }, []);

  const handleSelectFloor = useCallback((floor: number) => {
    engineRef.current?.teleportToFloor(floor);
  }, []);

  const handleJumpCosmicRealm = useCallback((realm: CosmicRealm) => {
    engineRef.current?.jumpToCosmicRealm(realm);
  }, []);

  const handleLandPlanet = useCallback((planet: Exclude<PlanetId, 'earth'>) => {
    engineRef.current?.landOnPlanet(planet);
  }, []);

  const handleSmashPlanets = useCallback((a: PlanetId | 'blackhole', b: PlanetId | 'blackhole') => engineRef.current?.smashPlanets(a, b), []);
  const handleRestorePlanets = useCallback(() => engineRef.current?.restorePlanets(), []);

  const handleItem = useCallback((kind: ItemKind) => engineRef.current?.giveItem(kind), []);
  const handleDrive = useCallback((kind: VehicleKind) => engineRef.current?.driveNew(kind) ?? null, []);
  const readQuests = useCallback(() => engineRef.current?.story.list() ?? [], []);
  const readLife = useCallback(() => engineRef.current?.life.list() ?? [], []);
  const handleQuest = useCallback<QuestAct>((act, id) => engineRef.current?.questAct(act, id), []);

  const handleReturnEarth = useCallback(() => {
    engineRef.current?.returnToEarth();
  }, []);

  const handleChangeShaderConfig = useCallback((next: ShaderEnhancementConfig) => {
    setShaderConfig(next);
    engineRef.current?.updateShaderConfig(next);
  }, []);

  const handleChangeAtmosphereConfig = useCallback((next: AtmosphereConfig) => {
    setAtmosphereConfig(next);
    engineRef.current?.updateAtmosphereConfig(next);
  }, []);

  const handleChangeVrConfig = useCallback((next: VrPerformanceConfig) => {
    setVrConfig(next);
    engineRef.current?.updateVrConfig(next);
  }, []);

  const handleToggleVR = useCallback(async () => {
    if (!engineRef.current) return;
    const msg = await engineRef.current.toggleVR();
    if (msg) setVrNotice(msg);
  }, []);

  const handleResetCamera = useCallback(() => {
    engineRef.current?.resetCameraToDestination(destination);
  }, [destination]);

  const handleTalkToNearestNpc = useCallback(() => {
    engineRef.current?.startDialogueWithNearestNpc();
  }, []);

  const handleSelectDialogueChoice = useCallback((choiceId: string) => {
    engineRef.current?.selectDialogueChoice(choiceId);
  }, []);

  const handleCloseDialogue = useCallback(() => {
    engineRef.current?.closeDialogue();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePaused();
  }, []);

  const handleSaveBookmark = useCallback((customName?: string) => {
    const snap = engineRef.current?.getCurrentBookmarkSnapshot(customName);
    if (!snap) return;
    setBookmarks((prev) => [snap, ...prev].slice(0, 24));
  }, []);

  const handleDeleteBookmark = useCallback((id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const handleWarpBookmark = useCallback((bm: FlightBookmark) => {
    engineRef.current?.warpToBookmark(bm);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#070b14]">
      <div
        ref={canvasMountRef}
        className="fixed inset-0 h-full w-full cursor-grab active:cursor-grabbing"
      />

      <FlightHUD
        destination={destination}
        telemetry={telemetry}
        gameMode={gameMode}
        godConfig={godConfig}
        activeInterior={activeInterior}
        shaderConfig={shaderConfig}
        atmosphereConfig={atmosphereConfig}
        vrConfig={vrConfig}
        vrNotice={vrNotice}
        photoNotice={photoNotice}
        favoriteIds={favoriteIds}
        bookmarks={bookmarks}
        onSelectDestination={handleSelectDestination}
        onRandomCity={handleRandomCity}
        onToggleFavorite={handleToggleFavorite}
        onJumpCoordinates={handleJumpCoordinates}
        onCapturePhoto={handleCapturePhoto}
        onTogglePause={handleTogglePause}
        onSaveBookmark={handleSaveBookmark}
        onDeleteBookmark={handleDeleteBookmark}
        onWarpBookmark={handleWarpBookmark}
        onChangeGameMode={handleChangeGameMode}
        onChangeGodConfig={handleChangeGodConfig}
        onRebuildWorld={handleRebuildWorld}
        onFlyToDoor={handleFlyToDoor}
        onExitInterior={handleExitInterior}
        onSelectFloor={handleSelectFloor}
        onJumpCosmicRealm={handleJumpCosmicRealm}
        onLandPlanet={handleLandPlanet}
        onSmashPlanets={handleSmashPlanets}
        onRestorePlanets={handleRestorePlanets}
        onReturnEarth={handleReturnEarth}
        readQuests={readQuests}
        readLife={readLife}
        onQuest={handleQuest}
        onDrive={handleDrive}
        onItem={handleItem}
        onChangeShaderConfig={handleChangeShaderConfig}
        onChangeAtmosphereConfig={handleChangeAtmosphereConfig}
        onChangeVrConfig={handleChangeVrConfig}
        onToggleVR={handleToggleVR}
        onResetCamera={handleResetCamera}
        onDismissVrNotice={() => setVrNotice(null)}
        onTalkToNearestNpc={handleTalkToNearestNpc}
        onSelectDialogueChoice={handleSelectDialogueChoice}
        onCloseDialogue={handleCloseDialogue}
      />
    </main>
  );
}

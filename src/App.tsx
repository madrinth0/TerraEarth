import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlightHUD } from './components/FlightHUD';
import { DESTINATIONS } from './data/destinations';
import { TIME_OF_DAY_PRESETS } from './engine/atmosphere';
import { TerraFlightEngine } from './engine/flightEngine';
import type {
  ActiveInterior,
  AtmosphereConfig,
  CosmicRealm,
  DestinationConfig,
  FlightTelemetry,
  GameMode,
  GodModeConfig,
  PlanetId,
  ShaderEnhancementConfig,
  VrPerformanceConfig,
} from './types';

const INITIAL_SHADER_CONFIG: ShaderEnhancementConfig = {
  enabled: true,
  splitCompare: false,
  splitPosition: 0.48,
  parallaxDepth: 0.76,
  facadeRelief: 0.72,
  glassReflectivity: 0.82,
  microDetailBlend: 0.85,
  windowGlow: 0.8,
  sharpenPhotogrammetry: 0.68,
};

const INITIAL_ATMOSPHERE: AtmosphereConfig = {
  preset: 'golden-hour',
  ...TIME_OF_DAY_PRESETS['golden-hour'],
  cloudsEnabled: true,
  waterEnabled: true,
  weather: 'auto',
  scatteringIntensity: 0.78,
};

const INITIAL_VR_CONFIG: VrPerformanceConfig = {
  profile: 'quest3-90hz',
  comfortVignette: false,
  snapTurn: true,
  playerScale: 1.0,
  speedMultiplier: 1.0,
  movementMode: 'fly',
  audioEnabled: false,
  autopilotOrbit: true,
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
  nearNpc: null,
  activeDialogue: null,
  realm: 'city',
  infiniteBiome: 'Manhattan Core',
  cosmicLayer: 1,
  landedPlanet: 'earth',
  landedPlanetName: 'Earth',
  nearPlanetName: null,
  activeGalaxyName: null,
  activeStarSystemName: null,
  universeIndex: 1,
  universeName: 'Universe Prime (Alpha)',
  oceanHeadingCountry: null,
  oceanProgress: 0,
  carCount: 124,
  pedestrianCount: 176,
  crowdMoods: { calm: 65, chatting: 28, nervous: 24, angry: 34, interacting: 25 },
  score: 0,
  ringsCollected: 0,
  totalRings: DESTINATIONS[0].rings.length,
  combo: 1,
  nextRingDist: null,
  activeWeather: 'Partly Cloudy',
  surfaceWetnessPct: 34,
  planetTransitionText: null,
  wildlifeCount: 230,
  alienCivilizationName: null,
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
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TerraFlightEngine | null>(null);

  const [destination, setDestination] = useState<DestinationConfig>(DESTINATIONS[0]);
  const [gameMode, setGameMode] = useState<GameMode>('free-flight');
  const [godConfig, setGodConfig] = useState<GodModeConfig>(INITIAL_GOD_CONFIG);
  const [activeInterior, setActiveInterior] = useState<ActiveInterior>('none');
  const [shaderConfig, setShaderConfig] = useState<ShaderEnhancementConfig>(INITIAL_SHADER_CONFIG);
  const [atmosphereConfig, setAtmosphereConfig] = useState<AtmosphereConfig>(INITIAL_ATMOSPHERE);
  const [vrConfig, setVrConfig] = useState<VrPerformanceConfig>(INITIAL_VR_CONFIG);
  const [telemetry, setTelemetry] = useState<FlightTelemetry>(INITIAL_TELEMETRY);
  const [vrNotice, setVrNotice] = useState<string | null>(null);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = new TerraFlightEngine(
      container,
      DESTINATIONS[0],
      INITIAL_SHADER_CONFIG,
      INITIAL_ATMOSPHERE,
      INITIAL_VR_CONFIG,
      {
        onTelemetry: (next) => setTelemetry(next),
        onDestinationAutoChange: (nextDest) => setDestination(nextDest),
        onInteriorChange: (interior) => setActiveInterior(interior),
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

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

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

  const handleLandPlanet = useCallback((planet: Exclude<PlanetId, 'earth' | 'procedural'>) => {
    engineRef.current?.landOnPlanet(planet);
  }, []);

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
        onSelectDestination={handleSelectDestination}
        onChangeGameMode={handleChangeGameMode}
        onChangeGodConfig={handleChangeGodConfig}
        onRebuildWorld={handleRebuildWorld}
        onFlyToDoor={handleFlyToDoor}
        onExitInterior={handleExitInterior}
        onSelectFloor={handleSelectFloor}
        onJumpCosmicRealm={handleJumpCosmicRealm}
        onLandPlanet={handleLandPlanet}
        onReturnEarth={handleReturnEarth}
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

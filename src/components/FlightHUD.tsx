import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Building2,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  DoorOpen,
  Flame,
  Footprints,
  Gamepad2,
  Glasses,
  Globe,
  Hand,
  HelpCircle,
  MapPin,
  MessageCircle,
  Orbit,
  Pause,
  Plane,
  Play,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Skull,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import { DESTINATIONS } from '../data/destinations';
import { TIME_OF_DAY_PRESETS } from '../engine/atmosphere';
import type {
  ActiveInterior,
  AtmosphereConfig,
  CosmicRealm,
  DestinationConfig,
  FlightBookmark,
  FlightTelemetry,
  GameMode,
  GodModeConfig,
  GodPowerMode,
  GoreLevel,
  PerformanceProfile,
  PlanetId,
  ShaderEnhancementConfig,
  TimeOfDayPreset,
  VrPerformanceConfig,
  WeatherPreset,
  WorldContinent,
} from '../types';

type DockTab = 'controls' | 'cosmos' | 'shader' | 'atmosphere';
type ContinentFilter = 'featured' | 'favorites' | 'all' | WorldContinent;

const CARDINAL_TICKS: Array<{ deg: number; label: string }> = [
  { deg: 0, label: 'N' },
  { deg: 45, label: 'NE' },
  { deg: 90, label: 'E' },
  { deg: 135, label: 'SE' },
  { deg: 180, label: 'S' },
  { deg: 225, label: 'SW' },
  { deg: 270, label: 'W' },
  { deg: 315, label: 'NW' },
];

function parseCoordinateSearch(input: string): { lat: number; lng: number } | null {
  const match = input.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -85 || lat > 85 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function formatCoord(value: number, posHem: string, negHem: string): string {
  return `${Math.abs(value).toFixed(2)}°${value >= 0 ? posHem : negHem}`;
}

const FEATURED_HERO_IDS = new Set<string>([
  'new-york',
  'san-francisco',
  'grand-canyon',
  'london',
  'paris',
  'swiss-alps',
  'rome',
  'athens',
  'giza',
  'dubai',
  'taj-mahal',
  'great-wall',
  'tokyo',
  'sydney',
  'rio',
  'reykjavik',
]);

interface FlightHUDProps {
  destination: DestinationConfig;
  telemetry: FlightTelemetry;
  gameMode: GameMode;
  godConfig: GodModeConfig;
  activeInterior: ActiveInterior;
  shaderConfig: ShaderEnhancementConfig;
  atmosphereConfig: AtmosphereConfig;
  vrConfig: VrPerformanceConfig;
  vrNotice: string | null;
  photoNotice: string | null;
  favoriteIds: string[];
  bookmarks: FlightBookmark[];
  onSelectDestination: (dest: DestinationConfig) => void;
  onRandomCity: () => void;
  onToggleFavorite: (id: string) => void;
  onJumpCoordinates: (lat: number, lng: number) => void;
  onCapturePhoto: () => void;
  onTogglePause: () => void;
  onSaveBookmark: (customName?: string) => void;
  onDeleteBookmark: (id: string) => void;
  onWarpBookmark: (bm: FlightBookmark) => void;
  onChangeGameMode: (mode: GameMode) => void;
  onChangeGodConfig: (next: GodModeConfig) => void;
  onRebuildWorld: () => void;
  onFlyToDoor: (type: Exclude<ActiveInterior, 'none'>) => void;
  onExitInterior: () => void;
  onSelectFloor: (floor: number) => void;
  onJumpCosmicRealm: (realm: CosmicRealm) => void;
  onLandPlanet: (planet: Exclude<PlanetId, 'earth' | 'procedural'>) => void;
  onReturnEarth: () => void;
  onChangeShaderConfig: (next: ShaderEnhancementConfig) => void;
  onChangeAtmosphereConfig: (next: AtmosphereConfig) => void;
  onChangeVrConfig: (next: VrPerformanceConfig) => void;
  onToggleVR: () => void;
  onResetCamera: () => void;
  onDismissVrNotice: () => void;
  onTalkToNearestNpc: () => void;
  onSelectDialogueChoice: (choiceId: string) => void;
  onCloseDialogue: () => void;
}

function formatAltitude(m: number): string {
  if (m >= 220000) return `${(m / 1000).toFixed(0)}k km · Hyper-Cosmos`;
  if (m >= 100000) return `${(m / 1000).toFixed(0)}k km · Multiverse`;
  if (m >= 45000) return `${(m / 1000).toFixed(1)}k km · Galaxies`;
  if (m >= 8500) return `${(m / 1000).toFixed(1)}k km · Space`;
  if (m >= 1800) return `${(m / 1000).toFixed(1)} km · Orbit`;
  return `${m} m`;
}

export const FlightHUD: React.FC<FlightHUDProps> = ({
  destination,
  telemetry,
  gameMode,
  godConfig,
  activeInterior,
  shaderConfig,
  atmosphereConfig,
  vrConfig,
  vrNotice,
  photoNotice,
  favoriteIds,
  bookmarks,
  onSelectDestination,
  onRandomCity,
  onToggleFavorite,
  onJumpCoordinates,
  onCapturePhoto,
  onTogglePause,
  onSaveBookmark,
  onDeleteBookmark,
  onWarpBookmark,
  onChangeGameMode,
  onChangeGodConfig,
  onRebuildWorld,
  onFlyToDoor,
  onExitInterior,
  onSelectFloor,
  onJumpCosmicRealm,
  onLandPlanet,
  onReturnEarth,
  onChangeShaderConfig,
  onChangeAtmosphereConfig,
  onChangeVrConfig,
  onToggleVR,
  onResetCamera,
  onDismissVrNotice,
  onTalkToNearestNpc,
  onSelectDialogueChoice,
  onCloseDialogue,
}) => {
  const [dockOpen, setDockOpen] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('controls');
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [continentFilter, setContinentFilter] = useState<ContinentFilter>('featured');
  const [citySearch, setCitySearch] = useState('');

  const favoriteSet = React.useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const parsedCoords = React.useMemo(() => parseCoordinateSearch(citySearch), [citySearch]);

  const filteredDestinations = React.useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    return DESTINATIONS.filter((d) => {
      if (q.length > 0) {
        const matchName = d.name.toLowerCase().includes(q);
        const matchCountry = d.country.toLowerCase().includes(q);
        const matchLandmark = d.heroLandmarks?.some((l) => l.toLowerCase().includes(q)) ?? false;
        return matchName || matchCountry || matchLandmark;
      }
      if (continentFilter === 'favorites') return favoriteSet.has(d.id);
      if (continentFilter === 'featured') return FEATURED_HERO_IDS.has(d.id) || d.id === destination.id;
      if (continentFilter === 'all') return true;
      return d.continent === continentFilter;
    });
  }, [citySearch, continentFilter, destination.id, favoriteSet]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyH') setDockOpen((prev) => !prev);
      if (e.code === 'KeyP') onCapturePhoto();
      if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) setHelpOpen((prev) => !prev);
      if (e.code === 'Escape' && helpOpen) setHelpOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCapturePhoto, helpOpen]);

  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: PointerEvent) => {
      const ratio = Math.min(0.95, Math.max(0.05, e.clientX / Math.max(1, window.innerWidth)));
      onChangeShaderConfig({ ...shaderConfig, splitPosition: ratio });
    };
    const onUp = () => setDraggingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingSplit, shaderConfig, onChangeShaderConfig]);

  const applyTimePreset = useCallback(
    (preset: TimeOfDayPreset) => {
      const p = TIME_OF_DAY_PRESETS[preset];
      onChangeAtmosphereConfig({
        ...atmosphereConfig,
        preset,
        sunElevation: p.sunElevation,
        sunAzimuth: p.sunAzimuth,
        hazeDensity: p.hazeDensity,
      });
    },
    [atmosphereConfig, onChangeAtmosphereConfig]
  );

  const locationLabel =
    activeInterior !== 'none'
      ? (() => {
          const bLabel = telemetry.activeBuildingLabel ?? destination.name;
          const fLabel = telemetry.floorLabel ?? '';
          if (!fLabel) return bLabel;
          if (fLabel.toLowerCase().includes(bLabel.toLowerCase())) return fLabel;
          return `${bLabel} · ${fLabel}`;
        })()
      : telemetry.landedPlanet !== 'earth'
        ? telemetry.alienCivilizationName
          ? `${telemetry.landedPlanetName} · ${telemetry.alienCivilizationName}`
          : `Landed: ${telemetry.landedPlanetName}`
        : telemetry.activeStarSystemName
          ? `${telemetry.activeGalaxyName ?? 'Deep Galaxy'} · ${telemetry.activeStarSystemName}`
          : telemetry.realm === 'hypercosmos'
            ? `Infinite Hyper-Cosmos · Layer ${telemetry.cosmicLayer}`
            : telemetry.realm === 'multiverse'
              ? telemetry.universeName
              : telemetry.realm === 'galaxies'
                ? 'Intergalactic Spiral Field (Fly into any Galaxy!)'
                : telemetry.realm === 'planets'
                  ? 'Solar System & Exoplanets'
                  : telemetry.realm === 'orbit'
                    ? 'Low Earth Orbit'
                    : telemetry.realm === 'ocean'
                      ? `${telemetry.infiniteBiome} → ${telemetry.oceanHeadingCountry ?? 'Endless Frontier'}`
                      : telemetry.infiniteBiome && telemetry.infiniteBiome !== destination.name
                        ? `${destination.name} · ${telemetry.infiniteBiome}`
                        : destination.name;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Live A/B Shader Split Comparison Overlay */}
      {vrConfig.showPerfOverlay && (
        <div className="pointer-events-none fixed bottom-14 right-3 z-30 rounded-lg border border-emerald-400/30 bg-[#0b1222]/90 px-3 py-2 font-mono text-[11px] leading-relaxed text-emerald-100 shadow-lg backdrop-blur-sm">
          <div className="font-semibold text-emerald-300">WebGL Telemetry</div>
          <div>
            {telemetry.fps} FPS · {(telemetry.frameTimeMs ?? 0).toFixed(1)} ms (P95{' '}
            {(telemetry.frameTimeP95Ms ?? 0).toFixed(1)} ms)
          </div>
          <div>
            Draws: {telemetry.drawCalls ?? 0} · Tris:{' '}
            {((telemetry.triangles ?? 0) / 1000).toFixed(1)}k
          </div>
          <div>
            Geos: {telemetry.geometries ?? 0} · Tex: {telemetry.textures ?? 0}
          </div>
        </div>
      )}

      {activeInterior === 'none' && shaderConfig.enabled && shaderConfig.splitCompare && (
        <div
          className="pointer-events-none fixed inset-y-0 z-10"
          style={{ left: `${shaderConfig.splitPosition * 100}%` }}
        >
          <div className="relative h-full w-0">
            <div className="pointer-events-auto absolute top-20 -left-36 rounded border border-white/15 bg-[#090d16]/90 px-2.5 py-1 text-[11px] font-medium text-slate-300 whitespace-nowrap">
              Raw Geometry
            </div>
            <div className="pointer-events-auto absolute top-20 left-3 rounded border border-amber-400/40 bg-[#090d16]/90 px-2.5 py-1 text-[11px] font-medium text-amber-300 whitespace-nowrap">
              Parallax + PBR Enhanced
            </div>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDraggingSplit(true);
              }}
              aria-label="Drag shader comparison split line"
              className="pointer-events-auto absolute top-1/2 -left-4 flex h-11 w-8 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-md border border-amber-400/80 bg-[#090d16]/95 text-amber-300 shadow-lg hover:bg-amber-500/20"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Minimal Top Bar */}
      <header className="pointer-events-auto flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-[#070b14]/88 px-5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-display text-base font-semibold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            TerraFlight VR
          </h1>
          <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="font-sans font-medium text-amber-300">{locationLabel}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>ALT {formatAltitude(telemetry.altitudeMeters)}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>
              {activeInterior !== 'none' || vrConfig.movementMode === 'walk'
                ? `Walk (${vrConfig.playerScale.toFixed(1)}x)`
                : `${telemetry.speedKmh} km/h · Size ${vrConfig.playerScale.toFixed(1)}x`}
            </span>
            {activeInterior === 'none' && telemetry.realm === 'city' && telemetry.landedPlanet === 'earth' && (
              <>
                <span className="hidden text-slate-600 lg:inline" aria-hidden="true">·</span>
                <span className="hidden text-sky-300 lg:inline">
                  {telemetry.activeWeather}
                  {telemetry.surfaceWetnessPct >= 20 ? ` · ${telemetry.surfaceWetnessPct}% Wet` : ''}
                </span>
                <span className="hidden text-slate-600 xl:inline" aria-hidden="true">·</span>
                <span className="hidden text-slate-400 xl:inline">
                  {telemetry.carCount} Cars · {telemetry.pedestrianCount} People · {telemetry.wildlifeCount} Wildlife
                </span>
              </>
            )}
            <span className="hidden text-slate-600 lg:inline" aria-hidden="true">·</span>
            <span className="hidden text-slate-400 lg:inline">{telemetry.fps} FPS</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {telemetry.gamepadConnected && (
            <span
              title="Gamepad controller active"
              className="hidden items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-200 sm:flex"
            >
              <Gamepad2 className="h-3.5 w-3.5" />
              <span>Pad</span>
            </span>
          )}

          <button
            type="button"
            onClick={onCapturePhoto}
            aria-label="Capture PNG screenshot"
            title="Capture Snapshot (P)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0e1526] text-slate-200 transition-colors hover:border-amber-400/50 hover:text-amber-300"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen((prev) => !prev)}
            aria-label="Toggle controls reference"
            title="Controls & Shortcuts (?)"
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              helpOpen
                ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                : 'border-white/15 bg-[#0e1526] text-slate-200 hover:border-white/30'
            }`}
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeVrConfig({ ...vrConfig, audioEnabled: !vrConfig.audioEnabled })
            }
            aria-label={vrConfig.audioEnabled ? 'Mute flight audio' : 'Enable flight audio'}
            title={vrConfig.audioEnabled ? 'Mute Audio' : 'Enable Audio'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0e1526] text-slate-200 transition-colors hover:border-white/30"
          >
            {vrConfig.audioEnabled ? (
              <Volume2 className="h-4 w-4 text-amber-400" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeVrConfig({ ...vrConfig, showPerfOverlay: !vrConfig.showPerfOverlay })
            }
            aria-label="Toggle performance overlay"
            title="WebGL Performance Stats"
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
              vrConfig.showPerfOverlay
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-white/15 bg-[#0e1526] text-slate-300 hover:border-white/30'
            }`}
          >
            {telemetry.fps} FPS
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            aria-label={telemetry.paused ? 'Resume simulation' : 'Pause simulation'}
            title={telemetry.paused ? 'Resume (K)' : 'Pause / Freeze (K)'}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              telemetry.paused
                ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                : 'border-white/15 bg-[#0e1526] text-slate-200 hover:border-white/30'
            }`}
          >
            {telemetry.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onResetCamera}
            aria-label="Reset camera"
            title="Reset Viewpoint"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0e1526] text-slate-200 transition-colors hover:border-white/30"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleVR}
            className="flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            <Glasses className="h-4 w-4" />
            <span>
              {telemetry.xrActive
                ? 'Exit VR'
                : telemetry.xrSupported
                  ? 'Enter VR (Quest 3)'
                  : 'Enter VR'}
            </span>
          </button>
        </div>
      </header>

      {/* Contextual Center-Top Prompts (Compass Tape / Smooth Planet Entry / Ocean Crossing / Inside Building Floors / Auto-Door) */}
      <div className="pointer-events-none flex flex-col items-center gap-2 pt-2.5">
        {activeInterior === 'none' && !telemetry.planetTransitionText && (
          <div className="font-mono-tabular flex items-center gap-3 rounded-lg border border-white/10 bg-[#070b14]/86 px-3.5 py-1 text-[11px] text-slate-300">
            <div className="relative h-4 w-44 overflow-hidden">
              {CARDINAL_TICKS.map((tick) => {
                let delta = ((tick.deg - telemetry.headingDeg + 540) % 360) - 180;
                if (delta < -90 || delta > 90) return null;
                const pct = 50 + (delta / 90) * 50;
                const isMajor = tick.label.length === 1;
                return (
                  <span
                    key={tick.label}
                    style={{ left: `${pct}%` }}
                    className={`absolute top-0 -translate-x-1/2 leading-4 ${
                      tick.label === 'N'
                        ? 'font-bold text-amber-400'
                        : isMajor
                          ? 'font-semibold text-slate-200'
                          : 'text-[10px] text-slate-500'
                    }`}
                  >
                    {tick.label}
                  </span>
                );
              })}
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-amber-400/70" />
            </div>
            <span className="font-semibold text-amber-300">
              {String(telemetry.headingDeg).padStart(3, '0')}°
            </span>
            {telemetry.landedPlanet === 'earth' && telemetry.altitudeMeters < 8500 && (
              <span className="hidden text-slate-400 sm:inline">
                {formatCoord(telemetry.lat, 'N', 'S')} {formatCoord(telemetry.lng, 'E', 'W')}
              </span>
            )}
          </div>
        )}

        {telemetry.paused && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-400/55 bg-[#120e05]/94 px-3.5 py-1 text-xs font-semibold text-amber-200 shadow-lg">
            <Pause className="h-3.5 w-3.5 text-amber-400" />
            <span>Simulation Paused · Press K to Resume (Free Look Active)</span>
          </div>
        )}

        {photoNotice && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-400/50 bg-[#071510]/94 px-3.5 py-1.5 text-xs font-medium text-emerald-200 shadow-lg">
            <Camera className="h-3.5 w-3.5 text-emerald-400" />
            <span>{photoNotice}</span>
          </div>
        )}

        {telemetry.planetTransitionText && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-sky-400/65 bg-[#070b14]/94 px-4 py-2 text-xs font-medium text-sky-200 shadow-xl">
            <Orbit className="h-4 w-4 text-sky-400" />
            <span>{telemetry.planetTransitionText}</span>
          </div>
        )}

        {activeInterior !== 'none' && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border border-amber-400/45 bg-[#070b14]/94 px-4 py-2 text-xs text-slate-100 shadow-lg">
            <span className="font-medium text-amber-300">{telemetry.floorLabel}</span>
            <div className="flex items-center gap-1">
              {Array.from({ length: telemetry.totalFloors }, (_, i) => i + 1).map((fl) => (
                <button
                  key={fl}
                  type="button"
                  onClick={() => onSelectFloor(fl)}
                  className={`rounded px-2 py-0.5 text-xs font-semibold transition-colors ${
                    telemetry.currentFloor === fl
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  Fl {fl}
                </button>
              ))}
            </div>
            <span className="hidden text-slate-400 md:inline">
              Walk up the East stairs or walk through the green Exit Door
            </span>
            <button
              type="button"
              onClick={onExitInterior}
              className="flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              <DoorOpen className="h-3.5 w-3.5" />
              <span>Exit Outside</span>
            </button>
          </div>
        )}

        {activeInterior === 'none' && telemetry.nearPortal && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-400/70 bg-[#070b14]/92 px-4 py-1.5 text-xs font-medium text-amber-200 shadow-xl">
            <DoorOpen className="h-4 w-4 text-amber-400" />
            <span>
              Fly or walk right into <strong className="text-white">{telemetry.nearPortal.label}</strong> door ({telemetry.nearPortal.distance}m) to enter automatically
            </span>
          </div>
        )}

        {activeInterior === 'none' && telemetry.nearNpc && !telemetry.activeDialogue && (
          <button
            type="button"
            onClick={onTalkToNearestNpc}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-lg border px-4 py-2 text-xs font-medium shadow-xl transition-colors ${
              telemetry.nearNpc.wasBumped || telemetry.nearNpc.mood === 'angry'
                ? 'border-orange-400/80 bg-[#1a0d07]/95 text-orange-100 hover:bg-orange-500/20'
                : 'border-sky-400/75 bg-[#070d18]/94 text-sky-100 hover:bg-sky-500/20'
            }`}
          >
            <MessageCircle
              className={`h-4 w-4 shrink-0 ${
                telemetry.nearNpc.wasBumped || telemetry.nearNpc.mood === 'angry'
                  ? 'text-orange-400'
                  : 'text-sky-400'
              }`}
            />
            <span>
              Talk to <strong className="text-white">{telemetry.nearNpc.name}</strong> ·{' '}
              <span className="text-slate-300">{telemetry.nearNpc.occupation}</span> ({telemetry.nearNpc.distance}m)
            </span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              {vrConfig.movementMode === 'walk' ? 'Press T / E' : 'Press T'}
            </span>
          </button>
        )}

        {activeInterior === 'none' && telemetry.oceanHeadingCountry && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-sky-400/50 bg-[#070b14]/92 px-4 py-1.5 text-xs text-sky-100">
            <Globe className="h-4 w-4 text-sky-400" />
            <span>
              Seamless Flight across <strong className="text-white">{telemetry.infiniteBiome}</strong> toward{' '}
              <strong className="text-sky-300">{telemetry.oceanHeadingCountry}</strong> — {Math.round(telemetry.oceanProgress * 100)}%
            </span>
          </div>
        )}

        {activeInterior === 'none' && telemetry.nearPlanetName && telemetry.landedPlanet === 'earth' && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-emerald-400/55 bg-[#070b14]/92 px-4 py-1.5 text-xs text-emerald-200">
            <Orbit className="h-4 w-4 text-emerald-400" />
            <span>
              Approaching <strong>{telemetry.nearPlanetName}</strong> — keep flying into its atmosphere to land on the surface
            </span>
          </div>
        )}

        {activeInterior === 'none' && telemetry.landedPlanet !== 'earth' && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border border-sky-400/50 bg-[#070b14]/94 px-4 py-1.5 text-xs text-slate-100">
            <span>
              Exploring <strong className="text-sky-300">{telemetry.landedPlanetName}</strong> — infinite procedural terrain · ascend above 2,200m to launch back into space
            </span>
            <button
              type="button"
              onClick={onReturnEarth}
              className="rounded bg-amber-500 px-2.5 py-0.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              Return to Earth
            </button>
          </div>
        )}

        {activeInterior === 'none' && telemetry.alienCivilizationName && (
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-cyan-400/70 bg-[#06131d]/95 px-4 py-2 text-xs font-medium text-cyan-100 shadow-xl">
            <Sparkles className="h-4 w-4 text-cyan-300 shrink-0" />
            <span>
              Rare Discovery: <strong className="text-cyan-300">{telemetry.alienCivilizationName}</strong> detected on this exoplanet — bio-citadel, monolith network & patrolling craft active
            </span>
          </div>
        )}

        {activeInterior === 'none' && gameMode === 'ring-run' && telemetry.realm === 'city' && (
          <div className="font-mono-tabular flex items-center gap-4 rounded-lg border border-amber-400/35 bg-[#070b14]/88 px-4 py-1.5 text-xs text-slate-100">
            <span className="flex items-center gap-1.5 font-sans font-semibold text-amber-400">
              <Trophy className="h-3.5 w-3.5" />
              Skyline Ring Run
            </span>
            <span>Score {telemetry.score}</span>
            <span>
              Rings {telemetry.ringsCollected}/{telemetry.totalRings}
            </span>
            <span>Combo x{telemetry.combo}</span>
            {telemetry.nextRingDist !== null && (
              <span className="text-sky-300">Next Gate {telemetry.nextRingDist} m</span>
            )}
          </div>
        )}

        {activeInterior === 'none' && gameMode === 'god-mode' && telemetry.landedPlanet === 'earth' && (
          <div className="font-mono-tabular pointer-events-auto flex flex-wrap items-center gap-3.5 rounded-lg border border-red-500/45 bg-[#120709]/92 px-4 py-1.5 text-xs text-slate-100 shadow-lg">
            <span className="flex items-center gap-1.5 font-sans font-semibold text-red-400">
              <Flame className="h-3.5 w-3.5" />
              God Mode Sandbox
            </span>
            <span className="text-amber-300">
              Chaos {telemetry.godStats.chaosScore.toLocaleString()}
              {telemetry.godStats.chaosCombo > 1 ? ` (x${telemetry.godStats.chaosCombo})` : ''}
            </span>
            <span className="text-slate-400">
              Wrecked {telemetry.godStats.vehiclesWrecked} · Thrown {telemetry.godStats.objectsThrown}
            </span>
            {(telemetry.godStats.grabbedLeftLabel || telemetry.godStats.grabbedRightLabel) && (
              <span className="rounded bg-red-500/20 px-2 py-0.5 font-sans font-medium text-red-200">
                Holding: {[telemetry.godStats.grabbedLeftLabel, telemetry.godStats.grabbedRightLabel].filter(Boolean).join(' + ')}
              </span>
            )}
            {godConfig.timeScale < 0.95 && (
              <span className="rounded bg-sky-500/20 px-2 py-0.5 font-semibold text-sky-300">
                Slow-Mo {godConfig.timeScale.toFixed(2)}x
              </span>
            )}
            {telemetry.godStats.activeResponders > 0 && (
              <span className="hidden text-red-300 md:inline">
                Responders: {telemetry.godStats.activeResponders}
              </span>
            )}
          </div>
        )}

        {vrNotice && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-amber-400/35 bg-[#0b1120]/95 px-4 py-2 text-xs text-amber-100 shadow-lg">
            <span>{vrNotice}</span>
            <button
              type="button"
              onClick={onDismissVrNotice}
              className="font-medium text-amber-400 hover:text-amber-300 whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Unified Collapsible Bottom Control Dock + Active NPC Dialogue Card */}
      <div className="pointer-events-none mt-auto flex flex-col items-center px-3 pb-3">
        {telemetry.activeDialogue && (
          <section
            aria-label={`Conversation with ${telemetry.activeDialogue.name}`}
            className="pointer-events-auto mb-2.5 w-full max-w-[680px] rounded-xl border border-sky-400/45 bg-[#070b14]/96 p-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/40 bg-sky-500/15 text-sky-300">
                  <MessageCircle className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-sm font-semibold text-white">
                      {telemetry.activeDialogue.name}
                    </h2>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        telemetry.activeDialogue.mood === 'angry'
                          ? 'bg-orange-500/20 text-orange-300'
                          : telemetry.activeDialogue.mood === 'chatting'
                            ? 'bg-sky-500/20 text-sky-300'
                            : telemetry.activeDialogue.mood === 'nervous'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {telemetry.activeDialogue.mood === 'angry'
                        ? 'Irritated'
                        : telemetry.activeDialogue.mood === 'chatting'
                          ? 'Friendly'
                          : telemetry.activeDialogue.mood === 'nervous'
                            ? 'Hurried'
                            : 'Relaxed'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {telemetry.activeDialogue.occupation} · {telemetry.activeDialogue.cityLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onCloseDialogue}
                className="flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-white/30 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                <span>End (Esc)</span>
              </button>
            </div>

            <div className="my-3 rounded-lg border border-white/10 bg-[#0d1424] px-3.5 py-2.5 text-sm leading-relaxed text-slate-100">
              “{telemetry.activeDialogue.line}”
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {telemetry.activeDialogue.choices.map((choice, idx) => (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => onSelectDialogueChoice(choice.id)}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    choice.tone === 'apologize'
                      ? 'border-amber-400/55 bg-amber-500/12 text-amber-100 hover:bg-amber-500/25'
                      : choice.tone === 'goodbye'
                        ? 'border-white/12 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                        : 'border-sky-400/30 bg-sky-500/10 text-slate-100 hover:border-sky-400/65 hover:bg-sky-500/20'
                  }`}
                >
                  <span className="font-mono text-[10px] font-bold text-amber-300">[{idx + 1}]</span>
                  <span>{choice.label}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <button
          type="button"
          onClick={() => setDockOpen((prev) => !prev)}
          className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-t-lg border border-b-0 border-white/15 bg-[#090d16]/92 px-3.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:text-white"
        >
          {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          <span>{dockOpen ? 'Hide Menu (H)' : 'Show Interactive Menu (H)'}</span>
        </button>

        {dockOpen && (
          <section
            aria-label="Interactive Flight, Scale, and Cosmos Controls"
            className="pointer-events-auto w-full max-w-[980px] rounded-xl border border-white/15 bg-[#090d16]/94 shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2">
              <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
                {(
                  [
                    { id: 'controls', label: 'Move, Size & World', icon: Globe },
                    { id: 'cosmos', label: 'Space, Planets & Multiverse', icon: Orbit },
                    { id: 'shader', label: 'Urban Shader Lab', icon: Sparkles },
                    { id: 'atmosphere', label: 'Sky & Quest 3 VR', icon: Sun },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="hidden items-center gap-2.5 text-[11px] text-slate-400 lg:flex">
                {gameMode === 'god-mode' ? (
                  <>
                    <span>Click Grab/Power</span>
                    <span aria-hidden="true">·</span>
                    <span>Scroll Reel</span>
                    <span aria-hidden="true">·</span>
                    <span>E Crush</span>
                    <span aria-hidden="true">·</span>
                    <span>T Slow-Mo</span>
                    <span aria-hidden="true">·</span>
                    <span>Right-Drag Look</span>
                    <span aria-hidden="true">·</span>
                    <span>R Rebuild</span>
                  </>
                ) : (
                  <>
                    <span>WASD Move</span>
                    <span aria-hidden="true">·</span>
                    <span>G God Mode</span>
                    <span aria-hidden="true">·</span>
                    <span>T Talk to NPC</span>
                    <span aria-hidden="true">·</span>
                    <span>E/Q Ascend</span>
                    <span aria-hidden="true">·</span>
                    <span>VR X/Y: 3D Menu</span>
                  </>
                )}
              </div>
            </div>

            <div className="px-4 py-3">
              {/* TAB 1: GAME MODE SELECTOR, GOD MODE SANDBOX, SPEED, SIZE & 124 REAL CITIES */}
              {activeTab === 'controls' && (
                <div className="flex flex-col gap-3">
                  {/* Prominent Primary Game Mode Selector Bar */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => onChangeGameMode('free-flight')}
                      className={`flex items-center justify-between rounded-lg border px-3.5 py-2 text-left transition-colors ${
                        gameMode !== 'god-mode'
                          ? 'border-sky-400 bg-sky-500/18 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Compass className={`h-4 w-4 ${gameMode !== 'god-mode' ? 'text-sky-300' : 'text-slate-400'}`} />
                        <div>
                          <div className="text-xs font-semibold">Mode 1 · Exploration & Flight</div>
                          <div className="text-[10px] text-slate-400">
                            Fly, Walk, Interiors, NPC Dialogue, Ring Run & Multiverse
                          </div>
                        </div>
                      </div>
                      {gameMode !== 'god-mode' && (
                        <span className="rounded bg-sky-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                          ACTIVE
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onChangeGameMode('god-mode')}
                      className={`flex items-center justify-between rounded-lg border px-3.5 py-2 text-left transition-colors ${
                        gameMode === 'god-mode'
                          ? 'border-red-500 bg-red-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:border-red-400/50 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Flame className={`h-4 w-4 ${gameMode === 'god-mode' ? 'text-red-400' : 'text-slate-400'}`} />
                        <div>
                          <div className="text-xs font-semibold">Mode 2 · God Mode (VR Sandbox & Destruction)</div>
                          <div className="text-[10px] text-slate-400">
                            Dual-Hand Grab, Ragdolls, Meteors, Lightning, Slow-Mo & Chaos (G)
                          </div>
                        </div>
                      </div>
                      {gameMode === 'god-mode' && (
                        <span className="rounded bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          ACTIVE
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Dedicated God Mode Controls Panel when God Mode is active */}
                  {gameMode === 'god-mode' && (
                    <div className="flex flex-col gap-2.5 rounded-lg border border-red-500/35 bg-[#160a0d]/90 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: 'grab-throw', label: '1 · Grab & Throw', icon: Hand },
                              { id: 'meteor', label: '2 · Meteor Strike', icon: Flame },
                              { id: 'lightning', label: '3 · Lightning', icon: Zap },
                              { id: 'gravity-well', label: '4 · Gravity Well', icon: Orbit },
                              { id: 'shockwave', label: '5 · Shockwave Slam', icon: Waves },
                              { id: 'black-hole', label: '6 · Black Hole', icon: Orbit },
                            ] as Array<{ id: GodPowerMode; label: string; icon: React.ComponentType<{ className?: string }> }>
                          ).map((pow) => {
                            const Icon = pow.icon;
                            const active = godConfig.power === pow.id;
                            return (
                              <button
                                key={pow.id}
                                type="button"
                                onClick={() => onChangeGodConfig({ ...godConfig, power: pow.id })}
                                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  active
                                    ? 'border-red-400 bg-red-500 text-white'
                                    : 'border-white/12 bg-white/5 text-slate-200 hover:border-red-400/50'
                                }`}
                              >
                                <Icon className="h-3.5 w-3.5" />
                                <span>{pow.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={onRebuildWorld}
                          className="flex items-center gap-1.5 rounded-md border border-emerald-400/55 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 whitespace-nowrap"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Reset / Rebuild City (R)</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-12 lg:items-center">
                        <label className="flex flex-col gap-1 lg:col-span-4">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-300">Time Scale (Bullet Time · T)</span>
                            <span className="font-mono-tabular text-sky-300">
                              {godConfig.timeScale.toFixed(2)}x
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.15}
                            max={1.0}
                            step={0.05}
                            value={godConfig.timeScale}
                            onChange={(e) =>
                              onChangeGodConfig({ ...godConfig, timeScale: parseFloat(e.target.value) })
                            }
                            className="flight-slider w-full"
                          />
                        </label>

                        <label className="flex flex-col gap-1 lg:col-span-4">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-300">Throw Force Multiplier</span>
                            <span className="font-mono-tabular text-amber-300">
                              {godConfig.throwForce.toFixed(1)}x
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1.0}
                            max={5.0}
                            step={0.2}
                            value={godConfig.throwForce}
                            onChange={(e) =>
                              onChangeGodConfig({ ...godConfig, throwForce: parseFloat(e.target.value) })
                            }
                            className="flight-slider w-full"
                          />
                        </label>

                        <div className="flex items-center justify-between gap-1.5 lg:col-span-4">
                          <span className="flex items-center gap-1 text-[11px] text-slate-300 whitespace-nowrap">
                            <Skull className="h-3.5 w-3.5 text-red-400" />
                            Gore:
                          </span>
                          <div className="flex flex-1 items-center gap-1 rounded-md bg-white/5 p-0.5">
                            {(
                              [
                                { id: 'off', label: 'Off' },
                                { id: 'arcade', label: 'Arcade' },
                                { id: 'max', label: 'Max' },
                              ] as Array<{ id: GoreLevel; label: string }>
                            ).map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                onClick={() => onChangeGodConfig({ ...godConfig, goreLevel: g.id })}
                                className={`flex-1 rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                                  godConfig.goreLevel === g.id
                                    ? 'bg-red-500 text-white'
                                    : 'text-slate-300 hover:text-white'
                                }`}
                              >
                                {g.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Interactive Speed, Player Size, and Fly vs Walk Controls */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-12 lg:items-center">
                    {/* Fly vs Walk Toggle */}
                    <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1 lg:col-span-3">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeVrConfig({ ...vrConfig, movementMode: 'fly' })
                        }
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          vrConfig.movementMode === 'fly'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Plane className="h-3.5 w-3.5" />
                        <span>Fly Mode</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeVrConfig({
                            ...vrConfig,
                            movementMode: 'walk',
                            autopilotOrbit: false,
                          })
                        }
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          vrConfig.movementMode === 'walk'
                            ? 'bg-sky-400 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Footprints className="h-3.5 w-3.5" />
                        <span>Walk Mode</span>
                      </button>
                    </div>

                    {/* Speed Slider (Slow Stroll -> Hypersonic Warp) */}
                    <label className="flex flex-col gap-1 lg:col-span-4">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300">Movement Speed</span>
                        <span className="font-mono-tabular text-amber-300">
                          {vrConfig.speedMultiplier < 0.6
                            ? `${vrConfig.speedMultiplier.toFixed(2)}x Slow`
                            : vrConfig.speedMultiplier > 8
                              ? `${vrConfig.speedMultiplier.toFixed(1)}x Warp`
                              : `${vrConfig.speedMultiplier.toFixed(1)}x`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={25}
                        step={0.15}
                        value={vrConfig.speedMultiplier}
                        onChange={(e) =>
                          onChangeVrConfig({
                            ...vrConfig,
                            speedMultiplier: parseFloat(e.target.value),
                            autopilotOrbit: false,
                          })
                        }
                        className="flight-slider w-full"
                      />
                    </label>

                    {/* Player Size / God Scale Slider (Tiny Ant -> Human -> 35x Titan God!) */}
                    <label className="flex flex-col gap-1 lg:col-span-5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300">Your Size (Scale · selects cosmic layer)</span>
                        <span className="font-mono-tabular text-sky-300">
                          {vrConfig.playerScale < 0.5
                            ? `${vrConfig.playerScale.toFixed(2)}x Tiny`
                            : vrConfig.playerScale <= 1.5
                              ? `${vrConfig.playerScale.toFixed(1)}x Human`
                              : `${vrConfig.playerScale.toFixed(0)}x ${vrConfig.playerScale < 4 ? 'Planetary' : vrConfig.playerScale < 12 ? 'Galaxy' : vrConfig.playerScale < 24 ? 'Universe' : 'Hypercosmos'}`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={35}
                        step={0.15}
                        value={vrConfig.playerScale}
                        onChange={(e) =>
                          onChangeVrConfig({
                            ...vrConfig,
                            playerScale: parseFloat(e.target.value),
                          })
                        }
                        className="flight-slider w-full"
                      />
                    </label>
                  </div>

                  {/* 124 Real-World Cities Across 6 Continents + Search & Continent Filter */}
                  <div className="flex flex-col gap-2 border-t border-white/10 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            { id: 'featured', label: 'Iconic 16' },
                            { id: 'favorites', label: `Saved (${favoriteIds.length})` },
                            { id: 'all', label: `All (${DESTINATIONS.length})` },
                            { id: 'North America', label: 'N. America' },
                            { id: 'South America', label: 'S. America' },
                            { id: 'Europe', label: 'Europe' },
                            { id: 'Middle East & Africa', label: 'ME & Africa' },
                            { id: 'Asia', label: 'Asia' },
                            { id: 'Oceania', label: 'Oceania' },
                          ] as { id: ContinentFilter; label: string }[]
                        ).map((tab) => {
                          const active = continentFilter === tab.id && citySearch.trim().length === 0;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                setContinentFilter(tab.id);
                                setCitySearch('');
                              }}
                              className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                                active
                                  ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                                  : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20 hover:text-slate-200'
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={onRandomCity}
                          title="Fly to a random world city"
                          className="flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-amber-400/60 hover:text-amber-200 whitespace-nowrap"
                        >
                          <Shuffle className="h-3 w-3" />
                          <span>Random</span>
                        </button>
                        <input
                          type="text"
                          value={citySearch}
                          onChange={(e) => setCitySearch(e.target.value)}
                          placeholder="Search 124 cities or lat, lng..."
                          aria-label="Search 124 global cities or enter latitude, longitude"
                          className="w-52 rounded-md border border-white/15 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                        />
                        {citySearch.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setCitySearch('')}
                            className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    {parsedCoords && (
                      <div className="flex items-center justify-between rounded-md border border-sky-400/40 bg-sky-500/12 px-2.5 py-1.5 text-xs text-sky-100">
                        <span className="flex items-center gap-1.5 font-mono-tabular">
                          <MapPin className="h-3.5 w-3.5 text-sky-400" />
                          Coordinates: {formatCoord(parsedCoords.lat, 'N', 'S')}, {formatCoord(parsedCoords.lng, 'E', 'W')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onJumpCoordinates(parsedCoords.lat, parsedCoords.lng);
                            setCitySearch('');
                          }}
                          className="rounded bg-sky-400 px-2.5 py-0.5 text-[11px] font-semibold text-slate-950 hover:bg-sky-300"
                        >
                          Fly Here
                        </button>
                      </div>
                    )}

                    <div className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto pr-1">
                      {filteredDestinations.length === 0 ? (
                        <span className="text-[11px] text-slate-500">
                          {continentFilter === 'favorites'
                            ? 'No saved cities yet. Click the star on any city to save it.'
                            : 'No matching cities found. Try a city name, country, or lat, lng coordinates.'}
                        </span>
                      ) : (
                        filteredDestinations.map((d) => {
                          const selected =
                            destination.id === d.id &&
                            activeInterior === 'none' &&
                            telemetry.landedPlanet === 'earth' &&
                            telemetry.realm === 'city';
                          const isFav = favoriteSet.has(d.id);
                          return (
                            <div
                              key={d.id}
                              className={`flex items-center rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                                selected
                                  ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                                  : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              <button
                                type="button"
                                title={`${d.name} · ${d.country}${d.heroLandmarks ? ` (${d.heroLandmarks.join(', ')})` : ''}`}
                                onClick={() => onSelectDestination(d)}
                                className="px-2 py-1 text-[11px] font-medium"
                              >
                                {d.name}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleFavorite(d.id);
                                }}
                                aria-label={isFav ? `Remove ${d.name} from favorites` : `Save ${d.name} to favorites`}
                                title={isFav ? 'Remove from Saved' : 'Save City'}
                                className="pr-1.5 text-slate-500 transition-colors hover:text-amber-300"
                              >
                                <Star
                                  className={`h-3 w-3 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`}
                                />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSaveBookmark()}
                          disabled={activeInterior !== 'none' || telemetry.landedPlanet !== 'earth'}
                          title="Pin your exact current world coordinates & heading"
                          className="flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/12 px-2 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Bookmark className="h-3 w-3" />
                          <span>Pin Current Spot</span>
                        </button>
                        {bookmarks.map((bm) => (
                          <div
                            key={bm.id}
                            className="flex items-center rounded-md border border-sky-400/25 bg-sky-500/8 text-sky-100"
                          >
                            <button
                              type="button"
                              onClick={() => onWarpBookmark(bm)}
                              title={`Warp to ${bm.name}`}
                              className="px-2 py-1 text-[11px] font-medium hover:text-white"
                            >
                              {bm.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteBookmark(bm.id)}
                              aria-label={`Delete bookmark ${bm.name}`}
                              className="pr-1.5 text-sky-300/60 hover:text-red-300"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        124 real-world cities · 24 biomes · 38 wildlife species · 22 real-life brands & social meetups across 1 continuous globe
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onFlyToDoor('shop')}
                          className="flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20 whitespace-nowrap"
                        >
                          <Store className="h-3.5 w-3.5" />
                          <span>Swoop to Shop Door</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onFlyToDoor('office')}
                          className="flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/20 whitespace-nowrap"
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          <span>Swoop to Office Door</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeGameMode(gameMode === 'ring-run' ? 'free-flight' : 'ring-run')
                          }
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                            gameMode === 'ring-run'
                              ? 'border-amber-400 bg-amber-500 text-slate-950'
                              : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                          }`}
                        >
                          {gameMode === 'ring-run' ? 'Rings: On' : 'Ring Run'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: SEAMLESS OCEAN CROSSING, SPACE, LANDABLE PLANETS, GALAXIES & MULTIVERSE */}
              {activeTab === 'cosmos' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'city', label: 'Earth City' },
                          { id: 'ocean', label: 'Infinite Biomes & Ocean' },
                          { id: 'orbit', label: 'Low Earth Orbit' },
                          { id: 'planets', label: 'Solar System' },
                          { id: 'galaxies', label: 'Spiral Galaxies' },
                          { id: 'multiverse', label: 'Multiverse' },
                          { id: 'hypercosmos', label: 'Infinite Hyper-Cosmos' },
                        ] as Array<{ id: CosmicRealm; label: string }>
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onJumpCosmicRealm(r.id)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            telemetry.realm === r.id && telemetry.landedPlanet === 'earth'
                              ? 'border-amber-400 bg-amber-500 text-slate-950'
                              : 'border-white/12 bg-white/5 text-slate-200 hover:border-white/30'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>

                    <span className="text-[11px] text-slate-400">
                      Hold <strong className="text-slate-200">E</strong> to fly straight up forever: Space → Galaxies → Infinite Universes
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-400">Land on Planet Surface:</span>
                      {(
                        [
                          { id: 'mars', label: 'Mars (Red Canyon)' },
                          { id: 'europa', label: 'Europa (Ice Spires)' },
                          { id: 'titan', label: 'Titan (Saturn Rings)' },
                          { id: 'kepler', label: 'Kepler-442b (Exoplanet)' },
                        ] as Array<{ id: Exclude<PlanetId, 'earth' | 'procedural'>; label: string }>
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onLandPlanet(p.id)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            telemetry.landedPlanet === p.id
                              ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                              : 'border-white/15 bg-white/5 text-slate-200 hover:border-emerald-400/50'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <span className="font-mono-tabular text-[11px] text-sky-300">
                      {telemetry.universeName}
                    </span>
                  </div>
                </div>
              )}

              {/* TAB 3: URBAN SHADER LAB (3-Tier Distance-Adaptive Photogrammetry LOD) */}
              {activeTab === 'shader' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeShaderConfig({ ...shaderConfig, enabled: !shaderConfig.enabled })
                        }
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                          shaderConfig.enabled
                            ? 'border-amber-400 bg-amber-500 text-slate-950'
                            : 'border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {shaderConfig.enabled ? 'Photogrammetry Shader: On' : 'Shader: Off'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onChangeShaderConfig({
                            ...shaderConfig,
                            enabled: true,
                            splitCompare: !shaderConfig.splitCompare,
                          })
                        }
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                          shaderConfig.splitCompare && shaderConfig.enabled
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {shaderConfig.splitCompare && shaderConfig.enabled
                          ? 'A/B Split Wipe: Active'
                          : 'A/B Split Compare'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">Presets:</span>
                      {(
                        [
                          {
                            label: 'Quest 3 Max FPS',
                            cfg: {
                              enabled: true,
                              parallaxDepth: 0.45,
                              facadeRelief: 0.52,
                              glassReflectivity: 0.65,
                              microDetailBlend: 0.65,
                              windowGlow: 0.72,
                              sharpenPhotogrammetry: 0.55,
                            },
                          },
                          {
                            label: 'Photogrammetry Pro',
                            cfg: {
                              enabled: true,
                              parallaxDepth: 0.78,
                              facadeRelief: 0.76,
                              glassReflectivity: 0.84,
                              microDetailBlend: 0.88,
                              windowGlow: 0.82,
                              sharpenPhotogrammetry: 0.78,
                            },
                          },
                          {
                            label: 'Ultra Max',
                            cfg: {
                              enabled: true,
                              parallaxDepth: 1.0,
                              facadeRelief: 1.0,
                              glassReflectivity: 1.0,
                              microDetailBlend: 1.0,
                              windowGlow: 0.95,
                              sharpenPhotogrammetry: 1.0,
                            },
                          },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            onChangeShaderConfig({
                              ...shaderConfig,
                              ...preset.cfg,
                            })
                          }
                          className="rounded-md border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-amber-400/60 hover:text-amber-200 whitespace-nowrap"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3 lg:grid-cols-6">
                    {(
                      [
                        { key: 'parallaxDepth', label: 'Interior Parallax', value: shaderConfig.parallaxDepth },
                        { key: 'facadeRelief', label: 'Micro-Relief', value: shaderConfig.facadeRelief },
                        { key: 'glassReflectivity', label: 'Glass Glazing', value: shaderConfig.glassReflectivity },
                        { key: 'microDetailBlend', label: 'Facade Material', value: shaderConfig.microDetailBlend },
                        { key: 'windowGlow', label: 'Room Lighting', value: shaderConfig.windowGlow },
                        { key: 'sharpenPhotogrammetry', label: 'Photogrammetry', value: shaderConfig.sharpenPhotogrammetry },
                      ] as const
                    ).map((ctrl) => (
                      <label key={ctrl.key} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-300">{ctrl.label}</span>
                          <span className="font-mono-tabular text-amber-300">
                            {Math.round(ctrl.value * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={ctrl.value}
                          disabled={!shaderConfig.enabled}
                          onChange={(e) =>
                            onChangeShaderConfig({
                              ...shaderConfig,
                              [ctrl.key]: parseFloat(e.target.value),
                            })
                          }
                          className="flight-slider w-full disabled:opacity-40"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: SKY, ATMOSPHERE & QUEST 3 VR */}
              {activeTab === 'atmosphere' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'golden-hour', label: 'Golden Hour' },
                          { id: 'crisp-noon', label: 'Crisp Noon' },
                          { id: 'twilight', label: 'Blue Twilight' },
                          { id: 'night', label: 'Night Skyline' },
                        ] as const
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => applyTimePreset(p.id)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                            atmosphereConfig.preset === p.id
                              ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                              : 'border-white/10 bg-white/5 text-slate-300'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex w-32 flex-col gap-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-300">Sun Angle</span>
                          <span className="font-mono-tabular text-amber-300">
                            {Math.round(atmosphereConfig.sunElevation)}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-8}
                          max={75}
                          step={1}
                          value={atmosphereConfig.sunElevation}
                          onChange={(e) =>
                            onChangeAtmosphereConfig({
                              ...atmosphereConfig,
                              sunElevation: parseFloat(e.target.value),
                            })
                          }
                          className="flight-slider"
                        />
                      </label>

                      <label className="flex w-36 flex-col gap-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-300">Scattering</span>
                          <span className="font-mono-tabular text-sky-300">
                            {Math.round((atmosphereConfig.scatteringIntensity ?? 0.78) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={atmosphereConfig.scatteringIntensity ?? 0.78}
                          onChange={(e) =>
                            onChangeAtmosphereConfig({
                              ...atmosphereConfig,
                              scatteringIntensity: parseFloat(e.target.value),
                            })
                          }
                          className="flight-slider"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          onChangeAtmosphereConfig({
                            ...atmosphereConfig,
                            cloudsEnabled: !atmosphereConfig.cloudsEnabled,
                          })
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                          atmosphereConfig.cloudsEnabled
                            ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                            : 'border-white/10 bg-white/5 text-slate-400'
                        }`}
                      >
                        Clouds: {atmosphereConfig.cloudsEnabled ? 'On' : 'Off'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onChangeVrConfig({
                            ...vrConfig,
                            autopilotOrbit: !vrConfig.autopilotOrbit,
                          })
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                          vrConfig.autopilotOrbit
                            ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                            : 'border-white/10 bg-white/5 text-slate-400'
                        }`}
                      >
                        Scenic Orbit: {vrConfig.autopilotOrbit ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>

                  {/* Dynamic Biome-Reactive Particle Weather & Wet Surface Reflections */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CloudRain className="h-3.5 w-3.5 text-sky-400" />
                      <span className="text-xs text-slate-400">Weather:</span>
                      {(
                        [
                          { id: 'auto', label: 'Auto (Biome)' },
                          { id: 'clear', label: 'Clear' },
                          { id: 'partly-cloudy', label: 'Partly Cloudy' },
                          { id: 'overcast', label: 'Overcast' },
                          { id: 'fog', label: 'Fog & Mist' },
                          { id: 'rain', label: 'Rain' },
                          { id: 'storm', label: 'Storm' },
                          { id: 'snow', label: 'Snow' },
                          { id: 'sandstorm', label: 'Sandstorm' },
                        ] as Array<{ id: WeatherPreset; label: string }>
                      ).map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() =>
                            onChangeAtmosphereConfig({ ...atmosphereConfig, weather: w.id })
                          }
                          className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            atmosphereConfig.weather === w.id
                              ? 'bg-sky-400 text-slate-950'
                              : 'bg-white/5 text-slate-300 hover:text-white'
                          }`}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono-tabular text-[11px] text-sky-300">
                      {telemetry.activeWeather} · Wet {telemetry.surfaceWetnessPct}%
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                    <div className="flex items-center gap-1.5">
                      <Compass className="h-3.5 w-3.5 text-amber-400" />
                      <span className="text-xs text-slate-400">Quest 3 Quality:</span>
                      {(
                        [
                          { id: 'quest3-90hz', label: 'Quest 3 90Hz' },
                          { id: 'balanced', label: 'Balanced' },
                          { id: 'ultra', label: 'Ultra' },
                        ] as Array<{ id: PerformanceProfile; label: string }>
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onChangeVrConfig({ ...vrConfig, profile: p.id })}
                          className={`rounded-md px-2 py-1 text-xs font-medium ${
                            vrConfig.profile === p.id
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-white/5 text-slate-300 hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeVrConfig({ ...vrConfig, snapTurn: !vrConfig.snapTurn })
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                          vrConfig.snapTurn
                            ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                            : 'border-white/10 bg-white/5 text-slate-400'
                        }`}
                      >
                        VR Turn: {vrConfig.snapTurn ? '30° Snap' : 'Smooth'}
                      </button>
                      <span className="hidden text-[11px] text-slate-400 xl:inline">
                        In VR: Press X/Y, Grip, or click Wrist Menu for full 3D UI
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Controls & Shortcuts Modal (?) */}
      {helpOpen && (
        <div
          role="dialog"
          aria-label="Controls and Keyboard Shortcuts"
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#04070e]/80 p-4"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#090d16] p-5 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  TerraFlight VR Controls
                </h2>
                <p className="text-xs text-slate-400">
                  Desktop keyboard/mouse, Gamepad controller, God Mode, and Meta Quest 3 WebXR
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <h3 className="mb-2 font-semibold text-amber-300">Flight & Walk (Desktop)</h3>
                <ul className="space-y-1 text-slate-300">
                  <li><strong className="text-white">WASD</strong>: Move / Strafe</li>
                  <li><strong className="text-white">Mouse Drag / Arrows</strong>: Look & Steer</li>
                  <li><strong className="text-white">E / Q</strong>: Ascend / Descend (Fly Mode)</li>
                  <li><strong className="text-white">Shift / Scroll</strong>: Boost / Throttle Speed</li>
                  <li><strong className="text-white">Space</strong>: Air Brake (Fly) / Jump (Walk)</li>
                  <li><strong className="text-white">T / F</strong>: Talk to NPC / Enter Door</li>
                  <li><strong className="text-white">K / H / P / ?</strong>: Pause / Hide HUD / Snapshot / Help</li>
                </ul>
              </div>

              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <h3 className="mb-2 font-semibold text-red-400">God Mode Sandbox</h3>
                <ul className="space-y-1 text-slate-300">
                  <li><strong className="text-white">G</strong>: Toggle God Mode Sandbox</li>
                  <li><strong className="text-white">1 - 6</strong>: Grab, Meteor, Lightning, Well, Slam, Black Hole</li>
                  <li><strong className="text-white">Left Click</strong>: Grab / Trigger Power</li>
                  <li><strong className="text-white">Right Drag</strong>: Look Around</li>
                  <li><strong className="text-white">Scroll / E</strong>: Reel Object / Crush</li>
                  <li><strong className="text-white">T / R</strong>: Bullet Time Slow-Mo / Rebuild City</li>
                  <li><strong className="text-white">F1-F5</strong>: Spawn Human, Tree, Car, Meteorite, Aircraft</li>
                </ul>
              </div>

              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <h3 className="mb-2 font-semibold text-emerald-300">Gamepad Controller</h3>
                <ul className="space-y-1 text-slate-300">
                  <li><strong className="text-white">Left Stick</strong>: Fly / Walk Movement</li>
                  <li><strong className="text-white">Right Stick</strong>: Camera Look</li>
                  <li><strong className="text-white">RB / LB</strong>: Ascend / Descend</li>
                  <li><strong className="text-white">RT / LT</strong>: Speed Boost / Air Brake</li>
                  <li><strong className="text-white">A Button</strong>: Jump (Walk Mode)</li>
                </ul>
              </div>

              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <h3 className="mb-2 font-semibold text-sky-300">Meta Quest 3 WebXR</h3>
                <ul className="space-y-1 text-slate-300">
                  <li><strong className="text-white">Left Stick</strong>: Move / Strafe</li>
                  <li><strong className="text-white">Right Stick</strong>: Turn & Altitude</li>
                  <li><strong className="text-white">Right Trigger</strong>: Point-and-Fly / Power</li>
                  <li><strong className="text-white">Grip Buttons</strong>: Dual-Hand Grab (God Mode)</li>
                  <li><strong className="text-white">X / Y or Wrist</strong>: Toggle 3D In-VR Menu</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WebGL Context Lost Recovery Overlay */}
      {telemetry.contextLost && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#070b14]/95 p-6">
          <div className="flex max-w-md flex-col items-center gap-3 rounded-xl border border-amber-400/40 bg-[#0d1424] p-6 text-center shadow-2xl">
            <AlertTriangle className="h-8 w-8 text-amber-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Graphics Context Paused
            </h2>
            <p className="text-xs leading-relaxed text-slate-300">
              WebGL lost GPU context while switching tabs or under heavy load. Wait a moment for automatic recovery or reload the viewport.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-1 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              Reload Simulator
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

import type { QuestView } from '../engine/story/types';
import { ITEMS, ITEM_KINDS, type ItemKind } from '../engine/items';
import { MAKES, VEHICLE_KINDS, type VehicleKind } from '../engine/vehicles';
import { QuestList, type QuestAct } from './QuestList';
import { DialogueCard } from './DialogueCard';
import { Chip, Group, Segments, Slider, Switch } from './controls';
import { godTools } from '../data/godTools';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bomb, Bookmark, Camera, Car, CloudSun, Compass, DoorOpen, Flame, Footprints, Glasses, Globe, Hand, HelpCircle, MapPin, MessageCircle, Mountain, Orbit,
  Pause, Plane, Play, RefreshCw, RotateCcw, Rocket, Search, Shuffle, Snowflake, Sparkles, Star, Sun, Swords, Volume2, VolumeX, Wallet, Waves, Wind, X, Zap,
} from 'lucide-react';
import { DESTINATIONS } from '../data/destinations';
import { TIME_OF_DAY_PRESETS } from '../engine/atmosphere';
import { SMASH_INTO, SMASH_THROW, SPACE_VIEWS, SPACE_WORLDS } from '../data/spacePlaces';
import { formatAltitude, formatSpeed } from '../engine/units';
import type {
  ActiveInterior, AtmosphereConfig, CosmicRealm, DestinationConfig, FlightBookmark, FlightTelemetry, GameMode, GodModeConfig, GodPowerMode, GoreLevel,
  PerformanceProfile, PlanetId, ShaderEnhancementConfig, VrPerformanceConfig, WeatherPreset, WorldContinent,
} from '../types';

const TOOL_ICON: Record<GodPowerMode, React.ComponentType<{ className?: string }>> = {
  'grab-throw': Hand, meteor: Flame, lightning: Zap, 'gravity-well': Orbit, shockwave: Waves, 'black-hole': Orbit, tornado: Wind, 'laser-beam': Sun, 'freeze-ray': Snowflake, nuke: Bomb, earthquake: Mountain, tsunami: Waves, invasion: Rocket, incursion: Globe,
  'relic-star': Orbit, 'relic-glass': Snowflake, 'relic-seam': Waves, 'relic-coal': Flame, 'relic-knot': Hand, 'relic-breath': Sun, 'relic-quiet': Wind,
};

const GRAPHICS_SLIDERS = [
  { key: 'parallaxDepth', label: 'Window depth' },
  { key: 'facadeRelief', label: 'Surface relief' },
  { key: 'microDetailBlend', label: 'Close-up grain' },
  { key: 'glassReflectivity', label: 'Glass reflectivity' },
  { key: 'windowGlow', label: 'Lit rooms' },
  { key: 'reflections', label: 'Water and wet streets' },
  { key: 'bloom', label: 'Bloom (screen)' },
] as const;

const PAGES = [
  ['play', 'Play', Swords], ['cities', 'Cities', MapPin], ['things', 'Things', Car], ['quests', 'Quests', Compass],
  ['life', 'Money', Wallet], ['cosmos', 'Space', Orbit], ['atmosphere', 'Sky', CloudSun], ['shader', 'Graphics', Sparkles],
] as const;
type Page = (typeof PAGES)[number][0];
type ContinentFilter = 'featured' | 'favorites' | 'all' | WorldContinent;

const WEATHERS: ReadonlyArray<readonly [WeatherPreset, string]> = [
  ['auto', 'Local weather'], ['clear', 'Clear'], ['partly-cloudy', 'Some cloud'], ['overcast', 'Overcast'], ['fog', 'Fog'], ['rain', 'Rain'], ['storm', 'Storm'], ['snow', 'Snow'], ['sandstorm', 'Sandstorm'],
];

const KEYS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
  ['Moving', [['W A S D', 'Move'], ['Drag / arrows', 'Look'], ['E / Q', 'Up and down'], ['Shift / scroll', 'Faster'], ['Space', 'Brake, or jump on foot'], ['F', 'Door or car'], ['T', 'Talk'], ['1 to 5', 'Answer']]],
  ['God mode', [['G', 'On and off'], ['1 to 6', 'Pick a power'], ['Click', 'Use it'], ['Right-drag', 'Look'], ['Scroll / E', 'Reel in / crush'], ['T / R', 'Slow time / rebuild'], ['F1 to F5', 'Make a person, tree, car, rock, aircraft']]],
  ['Headset', [['Left stick', 'Move'], ['Right stick', 'Turn and climb'], ['Right trigger', 'Fly there / use a power'], ['Grips', 'Grab with either hand'], ['X / Y or wrist', 'Menu']]],
  ['Gamepad and the rest', [['Sticks', 'Move and look'], ['RB / LB', 'Up and down'], ['RT / LT', 'Faster / brake'], ['K', 'Pause'], ['P', 'Photo'], ['H', 'Menu'], ['?', 'This page']]],
];

const FEATURED_HERO_IDS = new Set<string>([
  'new-york', 'san-francisco', 'grand-canyon', 'london', 'paris', 'swiss-alps', 'rome', 'athens', 'giza', 'dubai', 'taj-mahal', 'great-wall', 'tokyo', 'sydney', 'rio', 'reykjavik',
]);

/** Where the player is, in a line, and what more there is to say about it. */
function placeOf(t: FlightTelemetry, destination: DestinationConfig, inside: boolean): readonly [string, string] {
  if (inside) return [t.activeBuildingLabel ?? destination.name, t.floorLabel ?? ''];
  if (t.landedPlanet !== 'earth') return [t.landedPlanetName, 'Climb past 2,200 m to leave'];
  if (t.realm === 'ocean') return [t.infiniteBiome, `Towards ${t.oceanHeadingCountry ?? 'open water'}`];
  if (t.realm !== 'city') return [t.infiniteBiome, 'Space'];
  return [destination.name, t.infiniteBiome && t.infiniteBiome !== destination.name ? t.infiniteBiome : destination.country];
}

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
  onLandPlanet: (planet: Exclude<PlanetId, 'earth'>) => void;
  onSmashPlanets: (a: PlanetId | 'blackhole', b: PlanetId | 'blackhole') => void;
  onRestorePlanets: () => void;
  onReturnEarth: () => void;
  readQuests: () => QuestView[];
  readLife: () => QuestView[];
  onQuest: QuestAct;
  onDrive: (kind: VehicleKind) => string | null;
  onItem: (kind: ItemKind) => void;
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

export const FlightHUD: React.FC<FlightHUDProps> = (props) => {
  const { destination, telemetry, gameMode, godConfig, activeInterior, shaderConfig, atmosphereConfig, vrConfig, onChangeGodConfig, onChangeShaderConfig, onChangeAtmosphereConfig, onChangeVrConfig, onCapturePhoto } = props;
  const [page, setPage] = useState<Page | null>(null);
  const [lastPage, setLastPage] = useState<Page>('play');
  const [helpOpen, setHelpOpen] = useState(false);
  const { life, godStats } = telemetry, inside = activeInterior !== 'none', god = gameMode === 'god-mode', home = telemetry.landedPlanet === 'earth' && ['city', 'ocean'].includes(telemetry.realm);
  const open = (next: Page | null) => { if (next) setLastPage(next); setPage(next); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyH') setPage((prev) => (prev ? null : lastPage));
      if (e.code === 'KeyP') onCapturePhoto();
      if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) setHelpOpen((prev) => !prev);
      if (e.code === 'Escape') { setHelpOpen(false); setPage(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCapturePhoto, lastPage]);

  const [place, detail] = placeOf(telemetry, destination, inside);
  const quest = props.readQuests().find((q) => q.state === 'active');
  const held = [godStats.grabbedLeftLabel, godStats.grabbedRightLabel].filter(Boolean).join(' and ');
  const near = telemetry.nearNpc, cross = near && (near.wasBumped || near.mood === 'angry');

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 text-[#f4f2ee]">
      <div className="grid grid-cols-[1fr_auto] items-start gap-3 lg:grid-cols-[1fr_minmax(0,560px)_1fr]">
        <div className="flex max-w-[340px] flex-col gap-2">
          <header className="glass rounded-3xl px-5 py-4">
            <h1 className="font-display truncate text-2xl font-semibold leading-tight tracking-tight">{place}</h1>
            <p className="truncate text-[13px] text-white/60">{detail}</p>
            <div className="font-mono-tabular mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]">
              {!inside && <span>{formatAltitude(telemetry.altitudeMeters)}</span>}
              {!inside && vrConfig.movementMode === 'fly' && <span>{formatSpeed(telemetry.speedKmh)}</span>}
              {!inside && home && <span className="text-white/60">{telemetry.activeWeather}</span>}
              {vrConfig.playerScale !== 1 && <span className="text-white/60">{vrConfig.playerScale.toFixed(1)}x size</span>}
              {life && <button type="button" onClick={() => open('life')} title="Money, home and cars" className="pointer-events-auto font-semibold text-[#6fe0a5] hover:underline">${life.money.toLocaleString('en-US')}</button>}
            </div>
            {life && life.fine > 0 && <p className="mt-2 text-[13px] font-semibold text-[#ff8a7d]">Wanted: ${life.fine.toLocaleString('en-US')}</p>}
          </header>
          {quest?.objective && (
            <button type="button" onClick={() => open('quests')} className="glass page-in pointer-events-auto rounded-3xl px-5 py-3.5 text-left">
              <span className="flex items-baseline justify-between gap-3 text-xs text-white/55"><span className="truncate">{quest.title}</span>{quest.progress && <span className="font-mono-tabular shrink-0">{quest.progress[0]}/{quest.progress[1]}</span>}</span>
              <span className="mt-0.5 block text-sm font-medium leading-snug">{quest.objective}</span>
              {quest.progress && <span className="mt-2.5 block h-1 overflow-hidden rounded-full bg-white/15"><i className="block h-full rounded-full bg-[#ffc27a] transition-all" style={{ width: `${(quest.progress[0] / quest.progress[1]) * 100}%` }} /></span>}
            </button>
          )}
        </div>

        <div className="order-3 col-span-2 flex flex-col items-center gap-2 lg:order-none lg:col-span-1">
          {!inside && !telemetry.planetTransitionText && <CompassTape heading={telemetry.headingDeg} />}
          {life?.breaking && (
            <div role="status" className="glass page-in flex w-full items-stretch overflow-hidden rounded-2xl">
              <span className="font-display flex shrink-0 items-center bg-[#e0342c] px-4 text-sm font-bold text-white">Breaking</span>
              <span className="px-4 py-2.5 text-sm font-medium">{life.breaking}</span>
            </div>
          )}
          {telemetry.paused && <Toast><Pause className="h-3.5 w-3.5" />Paused. Look around, or press K to go on.</Toast>}
          {telemetry.planetTransitionText && <Toast><Orbit className="h-4 w-4" />{telemetry.planetTransitionText}</Toast>}
          {life?.note && <Toast>{life.note}</Toast>}
          {props.photoNotice && <Toast><Camera className="h-3.5 w-3.5" />{props.photoNotice}</Toast>}
          {props.vrNotice && <Toast>{props.vrNotice}<button type="button" onClick={props.onDismissVrNotice} aria-label="Dismiss" className="pointer-events-auto -mr-1.5"><X className="h-4 w-4" /></button></Toast>}
          {inside && (
            <div className="glass pointer-events-auto flex items-center gap-1.5 rounded-full p-1.5 text-[13px]">
              {telemetry.totalFloors > 1 && Array.from({ length: telemetry.totalFloors }, (_, i) => i + 1).map((floor) => <Chip key={floor} on={telemetry.currentFloor === floor} onClick={() => props.onSelectFloor(floor)}>{floor}</Chip>)}
              <Chip onClick={props.onExitInterior}><DoorOpen className="h-4 w-4" />Leave</Chip>
            </div>
          )}
          {!inside && telemetry.landedPlanet !== 'earth' && <button type="button" onClick={props.onReturnEarth} className="glass toast pointer-events-auto hover:bg-white/20">Return to Earth</button>}
          {!inside && telemetry.realm === 'ocean' && telemetry.oceanHeadingCountry && <Toast><Globe className="h-4 w-4" />{telemetry.oceanHeadingCountry}: {Math.round(telemetry.oceanProgress * 100)}% of the way</Toast>}
          {!inside && telemetry.nearPlanetName && telemetry.landedPlanet === 'earth' && <Toast><Orbit className="h-4 w-4" />Fly on into {telemetry.nearPlanetName} to land</Toast>}
          {!inside && gameMode === 'ring-run' && telemetry.realm === 'city' && (
            <div className="glass toast font-mono-tabular flex gap-4">
              <span>Ring {telemetry.ringsCollected}/{telemetry.totalRings}</span><span>{telemetry.ringTime.toFixed(1)} s</span>
              {telemetry.ringBest > 0 && <span className="text-[#ffc27a]">Best {telemetry.ringBest.toFixed(1)} s</span>}
              {telemetry.combo > 1 && <span>x{telemetry.combo}</span>}
              {telemetry.nextRingDist !== null && <span className="text-white/60">{telemetry.nextRingDist} m</span>}
            </div>
          )}
          {!inside && telemetry.nearPortal && <Toast><DoorOpen className="h-4 w-4" />{telemetry.nearPortal.label}{telemetry.nearPortal.sign ? `, ${telemetry.nearPortal.sign}` : ''}<Key>F</Key></Toast>}
          {telemetry.vehicleHint && <Toast>{telemetry.vehicleHint}</Toast>}
          {near && !telemetry.activeDialogue && (
            <button type="button" onClick={props.onTalkToNearestNpc} className={`glass toast pointer-events-auto flex items-center gap-2 hover:bg-white/20 ${cross ? 'text-[#ffb4a8]' : ''}`}>
              <MessageCircle className="h-4 w-4" /><span>{near.name}, {near.occupation}</span><Key>T</Key>
            </button>
          )}
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="glass pointer-events-auto flex items-center gap-0.5 rounded-full p-1.5">
            <Tool label={telemetry.paused ? 'Resume (K)' : 'Pause (K)'} on={telemetry.paused} onClick={props.onTogglePause}>{telemetry.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</Tool>
            <Tool label="Take a photo (P)" onClick={onCapturePhoto}><Camera className="h-4 w-4" /></Tool>
            <Tool label={vrConfig.audioEnabled ? 'Sound off' : 'Sound on'} onClick={() => onChangeVrConfig({ ...vrConfig, audioEnabled: !vrConfig.audioEnabled })}>{vrConfig.audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}</Tool>
            <Tool label="Back to the start" onClick={props.onResetCamera}><RotateCcw className="h-4 w-4" /></Tool>
            <Tool label="Controls (?)" on={helpOpen} onClick={() => setHelpOpen(!helpOpen)}><HelpCircle className="h-4 w-4" /></Tool>
            <button type="button" onClick={props.onToggleVR} className="ml-1 flex h-9 items-center gap-2 whitespace-nowrap rounded-full bg-[#ffc27a] px-4 text-[13px] font-semibold text-[#1b1409] transition-colors hover:bg-[#ffd4a1]"><Glasses className="h-4 w-4" />{telemetry.xrActive ? 'Exit VR' : 'Enter VR'}</button>
          </div>
          {vrConfig.showPerfOverlay && (
            <div className="glass font-mono-tabular rounded-2xl px-4 py-3 text-right text-[11px] leading-relaxed text-white/75">
              <div className="text-base font-medium text-white">{telemetry.fps} fps</div>
              <div>{(telemetry.frameTimeMs ?? 0).toFixed(1)} ms, worst 5% {(telemetry.frameTimeP95Ms ?? 0).toFixed(1)} ms</div>
              <div>{telemetry.drawCalls ?? 0} draws, {((telemetry.triangles ?? 0) / 1000).toFixed(0)}k triangles</div>
              <div>{telemetry.geometries ?? 0} shapes, {telemetry.textures ?? 0} textures</div>
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-col items-center">
        {telemetry.activeDialogue ? <DialogueCard talk={telemetry.activeDialogue} onChoose={props.onSelectDialogueChoice} onClose={props.onCloseDialogue} /> : page && (
          <section aria-label={PAGES.find(([id]) => id === page)![1]} key={page} className="glass page-in pointer-events-auto mb-3 max-h-[52vh] w-full max-w-[880px] overflow-y-auto rounded-3xl p-6">
            {page === 'play' && <PlayPage {...props} home={home} />}
            {page === 'cities' && <CitiesPage {...props} />}
            {page === 'things' && <ThingsPage {...props} onDone={() => open(null)} />}
            {page === 'quests' && <QuestList read={props.readQuests} onAct={props.onQuest} />}
            {page === 'life' && <QuestList key="life" read={props.readLife} onAct={props.onQuest} />}
            {page === 'cosmos' && <SpacePage {...props} />}
            {page === 'shader' && (
              <div className="grid gap-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <Segments label="Colour" value={shaderConfig.look} onPick={(look) => onChangeShaderConfig({ ...shaderConfig, look })} options={[['cinematic', 'Cinematic'], ['natural', 'Natural'], ['vivid', 'Vivid'], ['off', 'Off']]} />
                  <Switch on={shaderConfig.enabled} onChange={(enabled) => onChangeShaderConfig({ ...shaderConfig, enabled })}>Rooms behind windows</Switch>
                  <Switch on={vrConfig.showPerfOverlay} onChange={(showPerfOverlay) => onChangeVrConfig({ ...vrConfig, showPerfOverlay })}>Frame rate</Switch>
                </div>
                <div className="grid grid-cols-2 gap-x-7 gap-y-5 sm:grid-cols-3">
                  {GRAPHICS_SLIDERS.map(({ key, label }) => <Slider key={key} label={label} shown={`${Math.round(shaderConfig[key] * 100)}%`} value={shaderConfig[key]} min={0} max={1} step={0.02} onChange={(v) => onChangeShaderConfig({ ...shaderConfig, [key]: v })} />)}
                </div>
                <Group title="Quality in the headset"><Segments<PerformanceProfile> label="Quality" value={vrConfig.profile} onPick={(profile) => onChangeVrConfig({ ...vrConfig, profile })} options={[['quest3-90hz', 'Quest 3, 90 Hz'], ['balanced', 'Balanced'], ['ultra', 'Ultra']]} /></Group>
              </div>
            )}
            {page === 'atmosphere' && (
              <div className="grid gap-6">
                <div className="flex flex-wrap items-end gap-6">
                  <Segments label="Time of day" value={atmosphereConfig.preset as string} onPick={(preset) => { const { sunElevation, sunAzimuth, hazeDensity } = TIME_OF_DAY_PRESETS[preset as keyof typeof TIME_OF_DAY_PRESETS]; onChangeAtmosphereConfig({ ...atmosphereConfig, preset: preset as AtmosphereConfig['preset'], sunElevation, sunAzimuth, hazeDensity }); }}
                    options={[['crisp-noon', 'Noon'], ['golden-hour', 'Golden hour'], ['twilight', 'Twilight'], ['night', 'Night']]} />
                  <div className="min-w-40 flex-1"><Slider label="Height of the sun" shown={`${Math.round(atmosphereConfig.sunElevation)}°`} value={atmosphereConfig.sunElevation} min={-8} max={75} step={1} onChange={(sunElevation) => onChangeAtmosphereConfig({ ...atmosphereConfig, sunElevation })} /></div>
                  <div className="min-w-40 flex-1"><Slider label="Haze" shown={`${Math.round((atmosphereConfig.scatteringIntensity ?? 0.78) * 100)}%`} value={atmosphereConfig.scatteringIntensity ?? 0.78} min={0} max={1} step={0.02} onChange={(scatteringIntensity) => onChangeAtmosphereConfig({ ...atmosphereConfig, scatteringIntensity })} /></div>
                </div>
                <Group title="Weather" note={`Now: ${telemetry.activeWeather}, streets ${telemetry.surfaceWetnessPct}% wet`}>
                  <div className="flex flex-wrap gap-2">{WEATHERS.map(([weather, label]) => <Chip key={weather} on={atmosphereConfig.weather === weather} onClick={() => onChangeAtmosphereConfig({ ...atmosphereConfig, weather })}>{label}</Chip>)}</div>
                </Group>
                <div className="flex flex-wrap gap-6">
                  <Switch on={atmosphereConfig.cloudsEnabled} onChange={(cloudsEnabled) => onChangeAtmosphereConfig({ ...atmosphereConfig, cloudsEnabled })}>Clouds</Switch>
                  <Switch on={vrConfig.autopilotOrbit} onChange={(autopilotOrbit) => onChangeVrConfig({ ...vrConfig, autopilotOrbit })}>Circle the view slowly</Switch>
                  <Switch on={vrConfig.snapTurn} onChange={(snapTurn) => onChangeVrConfig({ ...vrConfig, snapTurn })}>Turn in steps of 30° in the headset</Switch>
                </div>
              </div>
            )}
          </section>
        )}

        {god && !inside && page !== 'play' && !telemetry.activeDialogue && (
          <div className="mb-3 flex flex-col items-center gap-2">
            <div className="font-mono-tabular text-[13px] [text-shadow:0_1px_6px_rgb(0_0_0/0.8)]">
              {godTools(home).find((t) => t.id === godConfig.power)?.about}
              {godStats.chaosScore > 0 && <strong className="ml-3 text-[#ffc27a]">{godStats.chaosScore.toLocaleString('en-US')}{godStats.chaosCombo > 1 ? ` x${godStats.chaosCombo}` : ''}</strong>}
              {held && <span className="ml-3">Holding {held}</span>}
              {godConfig.timeScale < 0.95 && <span className="ml-3">Time x{godConfig.timeScale.toFixed(2)}</span>}
            </div>
            <div className="glass pointer-events-auto flex max-w-full gap-0.5 overflow-x-auto rounded-full p-1.5">
              {godTools(home).map((tool, i) => { const Icon = TOOL_ICON[tool.id]; return <Tool key={tool.id} label={i < 6 ? `${tool.label} (${i + 1})` : tool.label} on={godConfig.power === tool.id} onClick={() => onChangeGodConfig({ ...godConfig, power: tool.id })}><Icon className="h-4 w-4" /></Tool>; })}
            </div>
          </div>
        )}

        <nav aria-label="Menu" className="glass pointer-events-auto flex max-w-full gap-1 overflow-x-auto rounded-full p-1.5">
          {PAGES.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={page === id} onClick={() => open(page === id ? null : id)}
              className={`flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-medium transition-colors ${page === id ? 'bg-[#f4f2ee] text-[#121316]' : 'text-white/75 hover:bg-white/12 hover:text-white'}`}>
              <Icon className="h-4 w-4" />{label}
            </button>
          ))}
        </nav>
      </div>

      {helpOpen && (
        <div role="dialog" aria-label="Controls" onClick={() => setHelpOpen(false)} className="pointer-events-auto fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-black/45 p-4">
          <div onClick={(e) => e.stopPropagation()} className="glass page-in w-full max-w-3xl rounded-3xl p-7">
            <div className="mb-5 flex items-center justify-between"><h2 className="font-display text-2xl font-semibold tracking-tight">Controls</h2><Tool label="Close" onClick={() => setHelpOpen(false)}><X className="h-4 w-4" /></Tool></div>
            <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
              {KEYS.map(([title, rows]) => (
                <section key={title}>
                  <h3 className="font-display mb-2 text-[15px] font-semibold text-[#ffc27a]">{title}</h3>
                  <dl className="grid grid-cols-[8.5rem_1fr] gap-y-1.5 text-[13px]">{rows.map(([key, what]) => <React.Fragment key={key}><dt className="font-medium">{key}</dt><dd className="text-white/65">{what}</dd></React.Fragment>)}</dl>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}

      {telemetry.contextLost && (
        <div className="pointer-events-auto fixed inset-0 z-50 grid place-items-center bg-[#0e0f11]/90 p-6">
          <div className="glass flex max-w-md flex-col items-center gap-3 rounded-3xl p-8 text-center">
            <h2 className="font-display text-xl font-semibold">The graphics card let go</h2>
            <p className="text-sm leading-relaxed text-white/70">It usually comes back by itself in a moment. If it does not, load the page again.</p>
            <button type="button" onClick={() => window.location.reload()} className="mt-2 rounded-full bg-[#ffc27a] px-5 py-2 text-sm font-semibold text-[#1b1409]">Load again</button>
          </div>
        </div>
      )}
    </div>
  );
};

const Toast = ({ children }: { children: React.ReactNode }) => <div role="status" className="glass toast page-in flex max-w-full items-center gap-2.5">{children}</div>;
const Key = ({ children }: { children: React.ReactNode }) => <kbd className="font-mono-tabular -mr-1.5 grid h-5 min-w-5 place-items-center rounded-md bg-white/20 px-1.5 text-[11px]">{children}</kbd>;
const Tool = ({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: React.ReactNode }) => <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={onClick} className="icon-button shrink-0">{children}</button>;

function CompassTape({ heading }: { heading: number }) {
  return (
    <div className="glass font-mono-tabular relative h-9 w-64 overflow-hidden rounded-full text-[12px]" aria-label={`Heading ${heading} degrees`}>
      {Array.from({ length: 24 }, (_, i) => i * 15).map((deg) => {
        const off = ((deg - heading + 540) % 360) - 180, name = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][deg / 45];
        return Math.abs(off) > 80 ? null : <span key={deg} style={{ left: `${50 + (off / 90) * 50}%` }} className={`absolute top-2.5 leading-none -translate-x-1/2 ${name ? 'font-semibold' : 'text-white/30'} ${name === 'N' ? 'text-[#ffc27a]' : ''}`}>{name ?? '·'}</span>;
      })}
      <i className="absolute left-1/2 top-1 h-1 w-1 -translate-x-1/2 rounded-full bg-white" />
    </div>
  );
}

function PlayPage({ gameMode, godConfig, vrConfig, home, onChangeGameMode, onChangeGodConfig, onChangeVrConfig, onRebuildWorld, onFlyToDoor }: FlightHUDProps & { home: boolean }) {
  const god = gameMode === 'god-mode', { speedMultiplier: speed, playerScale: size } = vrConfig;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Segments<GameMode> label="Mode" value={gameMode} onPick={onChangeGameMode} options={[['free-flight', 'Explore'], ['god-mode', <><Flame className="h-4 w-4" />God mode</>], ['ring-run', 'Ring race']]} />
        <Segments label="Movement" value={vrConfig.movementMode} onPick={(movementMode) => onChangeVrConfig({ ...vrConfig, movementMode, ...(movementMode === 'walk' ? { autopilotOrbit: false } : {}) })} options={[['fly', <><Plane className="h-4 w-4" />Fly</>], ['walk', <><Footprints className="h-4 w-4" />Walk</>]]} />
        <Chip onClick={() => onFlyToDoor('shop')}>To a shop</Chip>
        <Chip onClick={() => onFlyToDoor('office')}>To an office</Chip>
      </div>
      <div className="grid gap-x-7 gap-y-5 sm:grid-cols-2">
        <Slider label="Speed" shown={`${speed.toFixed(speed < 0.6 ? 2 : 1)}x`} value={speed} min={0.15} max={25} step={0.15} onChange={(speedMultiplier) => onChangeVrConfig({ ...vrConfig, speedMultiplier, autopilotOrbit: false })} />
        <Slider label="Your size" shown={size < 0.5 ? `${size.toFixed(2)}x, tiny` : size <= 1.5 ? `${size.toFixed(1)}x, human` : `${size.toFixed(0)}x, giant`} value={size} min={0.15} max={35} step={0.15} onChange={(playerScale) => onChangeVrConfig({ ...vrConfig, playerScale })} />
      </div>
      {god && (
        <Group title="Powers" note="Click to use the one you hold. G puts them away.">
          <div className="flex flex-wrap gap-2">
            {godTools(home).map((tool) => { const Icon = TOOL_ICON[tool.id]; return <Chip key={tool.id} title={tool.about} tone={tool.color} on={godConfig.power === tool.id} onClick={() => onChangeGodConfig({ ...godConfig, power: tool.id })}><Icon className="h-4 w-4" />{tool.label}</Chip>; })}
          </div>
          <div className="mt-5 grid items-end gap-x-7 gap-y-5 sm:grid-cols-3">
            <Slider label="Time" shown={`${godConfig.timeScale.toFixed(2)}x`} value={godConfig.timeScale} min={0.15} max={1} step={0.05} onChange={(timeScale) => onChangeGodConfig({ ...godConfig, timeScale })} />
            <Slider label="Throwing arm" shown={`${godConfig.throwForce.toFixed(1)}x`} value={godConfig.throwForce} min={1} max={5} step={0.2} onChange={(throwForce) => onChangeGodConfig({ ...godConfig, throwForce })} />
            <Segments<GoreLevel> label="Gore" value={godConfig.goreLevel} onPick={(goreLevel) => onChangeGodConfig({ ...godConfig, goreLevel })} options={[['off', 'No gore'], ['arcade', 'Some'], ['max', 'All of it']]} />
          </div>
          <div className="mt-5"><Chip onClick={onRebuildWorld}><RefreshCw className="h-4 w-4" />Put everything back (R)</Chip></div>
        </Group>
      )}
    </div>
  );
}

function ThingsPage({ onDrive, onItem, onDone }: FlightHUDProps & { onDone: () => void }) {
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <div className="grid gap-6">
      <Group title="Drive or fly" note={refused ?? 'Or walk up to any car in the street and press F.'}>
        <div className="flex flex-wrap gap-2">{VEHICLE_KINDS.map((kind) => <Chip key={kind} onClick={() => { const why = onDrive(kind); setRefused(why); if (!why) onDone(); }}>{MAKES[kind].label}</Chip>)}</div>
      </Group>
      <Group title="Hold" note="X uses it, Q throws it, E puts it down.">
        <div className="flex flex-wrap gap-2">{ITEM_KINDS.map((kind) => <Chip key={kind} onClick={() => { onItem(kind); onDone(); }}>{ITEMS[kind].label}</Chip>)}</div>
      </Group>
    </div>
  );
}

function CitiesPage({ destination, telemetry, activeInterior, favoriteIds, bookmarks, onSelectDestination, onRandomCity, onToggleFavorite, onJumpCoordinates, onSaveBookmark, onDeleteBookmark, onWarpBookmark }: FlightHUDProps) {
  const [filter, setFilter] = useState<ContinentFilter>('featured');
  const [search, setSearch] = useState('');
  const saved = useMemo(() => new Set(favoriteIds), [favoriteIds]), coords = parseCoordinateSearch(search), here = activeInterior === 'none' && telemetry.landedPlanet === 'earth';
  const found = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DESTINATIONS.filter((d) => (q ? [d.name, d.country, ...(d.heroLandmarks ?? [])].some((text) => text.toLowerCase().includes(q))
      : filter === 'favorites' ? saved.has(d.id) : filter === 'featured' ? FEATURED_HERO_IDS.has(d.id) || d.id === destination.id : filter === 'all' || d.continent === filter));
  }, [search, filter, destination.id, saved]);
  const filters: ReadonlyArray<readonly [ContinentFilter, string]> = [['featured', 'Famous'], ['favorites', `Saved ${favoriteIds.length}`], ['all', `All ${DESTINATIONS.length}`], ['North America', 'North America'], ['South America', 'South America'], ['Europe', 'Europe'], ['Middle East & Africa', 'Middle East, Africa'], ['Asia', 'Asia'], ['Oceania', 'Oceania']];
  return (
    <div className="grid gap-4">
      <div className="flex gap-2">
        <label className="flex flex-1 items-center gap-3 rounded-full bg-white/8 px-4 focus-within:bg-white/14">
          <Search className="h-4 w-4 text-white/55" />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="City, country, landmark, or 48.86, 2.29" aria-label="Search cities or enter latitude, longitude" className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-white/40" />
        </label>
        <Chip onClick={onRandomCity}><Shuffle className="h-4 w-4" />Anywhere</Chip>
      </div>
      {coords
        ? <Chip on onClick={() => { onJumpCoordinates(coords.lat, coords.lng); setSearch(''); }}><MapPin className="h-4 w-4" />Go to {formatCoord(coords.lat, 'N', 'S')}, {formatCoord(coords.lng, 'E', 'W')}</Chip>
        : !search && <div className="-mx-1 flex gap-1 overflow-x-auto text-[13px]">{filters.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`whitespace-nowrap rounded-full px-3 py-1 ${filter === id ? 'font-semibold text-[#ffc27a]' : 'text-white/60 hover:text-white'}`}>{label}</button>)}</div>}
      {!coords && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {found.map((d) => {
            const on = here && telemetry.realm === 'city' && destination.id === d.id;
            return (
              <div key={d.id} className={`group relative rounded-2xl transition-colors ${on ? 'bg-[#f4f2ee] text-[#121316]' : 'bg-white/8 hover:bg-white/16'}`}>
                <button type="button" title={d.heroLandmarks?.join(', ')} onClick={() => onSelectDestination(d)} className="block w-full rounded-2xl py-2.5 pl-4 pr-9 text-left">
                  <span className="block truncate text-sm font-medium">{d.name}</span><span className="block truncate text-xs opacity-55">{d.country}</span>
                </button>
                <button type="button" onClick={() => onToggleFavorite(d.id)} aria-label={saved.has(d.id) ? `Forget ${d.name}` : `Save ${d.name}`} className={`absolute right-2.5 top-3 ${saved.has(d.id) ? 'text-[#ffc27a]' : 'opacity-0 focus-visible:opacity-60 group-hover:opacity-60'}`}><Star className={`h-4 w-4 ${saved.has(d.id) ? 'fill-current' : ''}`} /></button>
              </div>
            );
          })}
          {!found.length && <p className="col-span-full text-sm text-white/55">{filter === 'favorites' && !search ? 'Nothing saved yet. Point at a city and press its star.' : 'No city by that name. A country or a landmark works too.'}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Chip disabled={!here} onClick={() => onSaveBookmark()}><Bookmark className="h-4 w-4" />Remember this spot</Chip>
        {bookmarks.map((mark) => <span key={mark.id} className="chip !pr-2"><button type="button" onClick={() => onWarpBookmark(mark)}>{mark.name}</button><button type="button" onClick={() => onDeleteBookmark(mark.id)} aria-label={`Forget ${mark.name}`} className="opacity-60 hover:opacity-100"><X className="h-3.5 w-3.5" /></button></span>)}
      </div>
    </div>
  );
}

function SpacePage({ telemetry, onJumpCosmicRealm, onLandPlanet, onSmashPlanets, onRestorePlanets }: FlightHUDProps) {
  const [smash, setSmash] = useState<[PlanetId | 'blackhole', PlanetId | 'blackhole']>(['jupiter', 'neptune']), earth = telemetry.landedPlanet === 'earth';
  return (
    <div className="grid gap-6">
      <Group title="Go and look" note="Or hold E and climb until the sky goes black.">
        <div className="flex flex-wrap gap-2">{SPACE_VIEWS.map((v) => <Chip key={v.id} on={earth && telemetry.realm === v.id} onClick={() => onJumpCosmicRealm(v.id)}>{v.label}</Chip>)}</div>
      </Group>
      <Group title="Land on">
        <div className="flex flex-wrap gap-2">{SPACE_WORLDS.map((w) => <Chip key={w.id} on={telemetry.landedPlanet === w.id} onClick={() => onLandPlanet(w.id)}>{w.label}</Chip>)}</div>
      </Group>
      <Group title="Break something large" note="Or drag one planet onto another with the grab power.">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          {([SMASH_THROW, SMASH_INTO] as const).map((worlds, side) => (
            <React.Fragment key={side}>
              <span className="text-white/60">{side ? 'into' : 'Throw'}</span>
              <select aria-label={side ? 'What it hits' : 'Planet to throw'} value={smash[side]} onChange={(e) => setSmash(side === 0 ? [e.target.value as PlanetId, smash[1]] : [smash[0], e.target.value as PlanetId])} className="chip appearance-none [&>option]:bg-[#141518]">
                {worlds.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
              </select>
            </React.Fragment>
          ))}
          <button type="button" disabled={smash[0] === smash[1]} onClick={() => onSmashPlanets(...smash)} className="rounded-full bg-[#ff6a5c] px-4 py-1.5 font-semibold text-[#200b08] hover:bg-[#ff8a7d] disabled:opacity-40">Collide</button>
          <Chip onClick={onRestorePlanets}>Put the planets back</Chip>
        </div>
      </Group>
    </div>
  );
}

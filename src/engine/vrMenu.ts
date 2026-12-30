import type { QuestView } from './story/types';
import { godTools } from '../data/godTools';
import * as THREE from 'three';
import { DESTINATIONS } from '../data/destinations';
import type {
  ActiveInterior,
  AtmosphereConfig,
  CosmicRealm,
  DestinationConfig,
  GameMode,
  GodModeConfig,
  GodModeStats,
  GoreLevel,
  PlanetId,
  SandboxSpawnPreset,
  ShaderEnhancementConfig,
  TimeOfDayPreset,
  VrPerformanceConfig,
  WorldContinent,
  WeatherPreset,
} from '../types';
import { SMASH_INTO, SMASH_THROW, SPACE_VIEWS, SPACE_WORLDS } from '../data/spacePlaces';
import { TIME_OF_DAY_PRESETS } from './atmosphere';
import { continentOf } from './placement';

import { ITEMS, ITEM_KINDS, type ItemKind } from './items';
import { MAKES, VEHICLE_KINDS, type VehicleKind } from './vehicles';

type VrMenuTab = 'controls' | 'cities' | 'cosmos' | 'shader' | 'atmosphere' | 'settings' | 'spawner' | 'quests' | 'life';

export interface VrMenuStateSnapshot {
  destination: DestinationConfig;
  gameMode: GameMode;
  activeInterior: ActiveInterior;
  currentFloor: number;
  totalFloors: number;
  realm: CosmicRealm;
  landedPlanet: PlanetId;
  shaderConfig: ShaderEnhancementConfig;
  atmosphereConfig: AtmosphereConfig;
  vrConfig: VrPerformanceConfig;
  godConfig: GodModeConfig;
  godStats: GodModeStats;
  biomeName: string;
  quests: () => QuestView[];
  /** The page about money, home, cars and the news. */
  life: () => QuestView[];
  money: number;
}

export interface VrMenuCallbacks {
  /** A hand has pressed something here. */
  onClick: (hand: 0 | 1) => void;
  onSelectDestination: (dest: DestinationConfig) => void;
  onChangeGameMode: (mode: GameMode) => void;
  onChangeGodConfig: (next: GodModeConfig) => void;
  onRebuildWorld: () => void;
  onSpawnPreset: (preset: SandboxSpawnPreset) => void;
  /** Puts the player in a vehicle, or says why it cannot. */
  onDrive: (kind: VehicleKind) => string | null;
  onItem: (kind: ItemKind) => void;
  onFlyToDoor: (type: Exclude<ActiveInterior, 'none'>) => void;
  onExitInterior: () => void;
  onSelectFloor: (floor: number) => void;
  onJumpCosmicRealm: (realm: CosmicRealm) => void;
  onLandPlanet: (planet: Exclude<PlanetId, 'earth'>) => void;
  onSmashPlanets: (a: PlanetId | 'blackhole', b: PlanetId | 'blackhole') => void;
  onRestorePlanets: () => void;
  onReturnEarth: () => void;
  onQuest: (act: 'start' | 'drop' | 'choose', id: string) => void;
  onChangeShaderConfig: (next: ShaderEnhancementConfig) => void;
  onChangeAtmosphereConfig: (next: AtmosphereConfig) => void;
  onChangeVrConfig: (next: VrPerformanceConfig) => void;
  onResetCamera: () => void;
  onExitVR: () => void;
}

interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  min?: number;
  max?: number;
  onClick?: () => void;
  onSlide?: (val: number) => void;
}

interface Choice { id: string; label: string; accent?: string; on?: boolean; go: () => void }

const REGIONS: ReadonlyArray<[WorldContinent | null, string]> = [
  [null, 'All'], ['North America', 'N. America'], ['South America', 'S. America'], ['Europe', 'Europe'], ['Middle East & Africa', 'Africa, M. East'], ['Asia', 'Asia'], ['Oceania', 'Oceania'],
];

const CANVAS_W = 1236;
const CANVAS_H = 604;
/** The pages lie beside the list of them, and this much higher than they are written down. */
const RAIL = 212;
const LIFT = 48;
export const FONT = '"Plus Jakarta Sans", system-ui, sans-serif';
export const HEAD = 'Outfit, system-ui, sans-serif';
export const PAPER = '#f4f2ee';
export const INK = '#121316';
/** Colours that a button keeps when it is lit; anything else lights up like paper. */
export const GO = '#ffc27a';
const DANGER = '#ff6a5c';
/** Texture pixels per layout unit: text is drawn sharper than the grid it is laid out on. */
const SHARPNESS = 2;
/** Where the pages begin and end, clear of the tabs and the footer; the height of a row of buttons and the gap in it. */
const TOP = 146;
const BOTTOM = 586;
const ROW = 52;
const ROW_GAP = 8;
const PANEL_W = 1.66;
const PANEL_H = (PANEL_W * CANVAS_H) / CANVAS_W;

/**
 * Full Interactive 3D In-VR Control Menu mirroring 100% of the Pre-VR Interactive UI!
 * Open/close anytime inside Quest 3 VR (Left X/Y button, Left Grip, or click Wrist Menu badge)
 * and interact with laser-pointer raycasting + trigger clicks/slider drags.
 */
/** Panels and pointers held in front of the wearer must never be sliced by stairs, walls or rocks. */
export function drawOverWorld(...objects: THREE.Object3D[]): void {
  objects.forEach((object, layer) =>
    object.traverse((child) => {
      const material = (child as THREE.Mesh).material as THREE.Material | undefined;
      if (!material) return;
      material.depthTest = false;
      material.depthWrite = false;
      material.transparent = true; // drawn after every opaque surface
      child.renderOrder = 9000 + layer;
    })
  );
}

export class VrInteractiveMenu {
  public readonly group: THREE.Group;
  public readonly panelMesh: THREE.Mesh;
  public isOpen = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private hitDot: THREE.Mesh;
  private activeTab: VrMenuTab = 'controls';
  private refused: string | null = null;
  private cosmosPage: 'worlds' | 'smash' = 'worlds';
  private readonly smash: [PlanetId | 'blackhole', PlanetId | 'blackhole'] = ['jupiter', 'neptune'];
  private region: WorldContinent | null = null;
  /** The page each long list has been turned to. */
  private readonly pages: Record<string, number> = {};
  private regions: HitRegion[] = [];
  private hoveredId: string | null = null;
  private readonly hits = [new THREE.Vector2(), new THREE.Vector2()];
  /** The hand whose pointer counts. */
  private lead = 1;
  private stamp = '';
  private readonly triggerWasDown = [false, false];
  private sliding: { id: string; hand: number } | null = null;
  private dirty = true;
  private lastDrawTime = 0;
  /** Where on the panel the page being drawn starts. */
  private ox = 0;
  private oy = 0;

  private readonly _raycaster = new THREE.Raycaster();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _rayQuat = new THREE.Quaternion();
  private readonly _camPos = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector3();
  private readonly _callbacks: VrMenuCallbacks;

  constructor(maxAnisotropy: number, callbacks: VrMenuCallbacks) {
    this._callbacks = callbacks;

    this.group = new THREE.Group();
    this.group.name = 'VrInteractiveMenuGroup';
    this.group.visible = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W * SHARPNESS;
    this.canvas.height = CANVAS_H * SHARPNESS;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(SHARPNESS, SHARPNESS);

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(4, maxAnisotropy);
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;

    this.panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      new THREE.MeshBasicMaterial({ map: this.texture, side: THREE.FrontSide, fog: false, toneMapped: false })
    );
    this.panelMesh.name = 'VrMenuScreen';

    this.hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.009, 12, 10),
      new THREE.MeshBasicMaterial({ color: '#ffc27a', fog: false })
    );
    this.hitDot.visible = false;

    drawOverWorld(this.panelMesh, new THREE.Object3D(), this.hitDot);
    this.group.add(this.panelMesh, this.hitDot);
  }

  public toggle(camera: THREE.Camera, flightRig: THREE.Group): void {
    this.isOpen = !this.isOpen;
    this.group.visible = this.isOpen;
    this.sliding = null;
    this.hoveredId = null;
    this.refused = null;
    this.dirty = true;
    // A trigger already held when the panel opens has not clicked anything on it.
    this.triggerWasDown.fill(true);

    if (this.isOpen) {
      // Anchor comfortably 1.45m in front of the user's current look heading inside flightRig space
      camera.getWorldPosition(this._camPos);
      camera.getWorldDirection(this._camDir);
      this._camDir.y = 0;
      if (this._camDir.lengthSq() < 1e-4) this._camDir.set(0, 0, -1);
      this._camDir.normalize();

      const localPos = flightRig.worldToLocal(this._camPos.clone());
      // Distances grow with the player, so a giant can still reach the menu.
      const worldTarget = this._camPos.clone().addScaledVector(this._camDir, 1.48 * flightRig.scale.x);
      const localTarget = flightRig.worldToLocal(worldTarget);
      localTarget.y = localPos.y - 0.04;

      this.group.position.copy(localTarget);
      this.group.lookAt(flightRig.localToWorld(localPos.clone()));
    }
  }

  public close(): void {
    this.isOpen = false;
    this.group.visible = false;
    this.hitDot.visible = false;
    this.sliding = null;
  }

  public markDirty(): void {
    this.dirty = true;
  }

  /**
   * Raycasts both hands against the panel. Returns which of them point at it: 1 left, 2 right, 3 both.
   */
  public updateInteraction(
    elapsed: number,
    controllers: THREE.Object3D[],
    triggers: boolean[],
    snap: VrMenuStateSnapshot
  ): number {
    if (!this.isOpen) {
      this.hitDot.visible = false;
      return 0;
    }

    let pointing = 0, lead = -1;
    for (let i = 0; i < 2; i++) {
      controllers[i].getWorldPosition(this._rayOrigin);
      controllers[i].getWorldQuaternion(this._rayQuat);
      this._rayDir.set(0, 0, -1).applyQuaternion(this._rayQuat).normalize();
      this._raycaster.set(this._rayOrigin, this._rayDir);
      this._raycaster.far = 6.0 * (this.group.parent?.scale.x ?? 1);
      const [hit] = this._raycaster.intersectObject(this.panelMesh, false);
      if (!hit?.uv) continue;
      pointing |= 1 << i;
      this.hits[i].set(hit.uv.x * CANVAS_W, (1 - hit.uv.y) * CANVAS_H);
      // The hand pulling its trigger leads; failing that, the one that led before.
      if (lead < 0 || (triggers[i] && !triggers[lead]) || (triggers[i] === triggers[lead] && i === this.lead)) lead = i;
    }
    if (this.sliding && !triggers[this.sliding.hand]) this.sliding = null;
    if (this.sliding) lead = pointing & (1 << this.sliding.hand) ? this.sliding.hand : -1;

    let nextHover: string | null = null;
    this.hitDot.visible = lead >= 0;
    if (lead >= 0) {
      this.lead = lead;
      const { x: px, y: py } = this.hits[lead], pressed = triggers[lead] && !this.triggerWasDown[lead];
      this.hitDot.position.set((px / CANVAS_W - 0.5) * PANEL_W, (0.5 - py / CANVAS_H) * PANEL_H, 0.012);
      const held = this.sliding;
      const over = held ? this.regions.find((r) => r.id === held.id) : this.regions.find((r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h);
      nextHover = over?.id ?? null;
      if (over?.onClick && pressed) {
        this._callbacks.onClick(lead as 0 | 1);
        over.onClick();
        this.dirty = true;
      } else if (over?.onSlide && (held || pressed)) {
        if (!held) { this.sliding = { id: over.id, hand: lead }; this._callbacks.onClick(lead as 0 | 1); }
        const { min = 0, max = 1 } = over;
        over.onSlide(THREE.MathUtils.lerp(min, max, THREE.MathUtils.clamp((px - over.x - 10) / (over.w - 20), 0, 1)));
        this.dirty = true;
      }
    }
    this.triggerWasDown[0] = triggers[0];
    this.triggerWasDown[1] = triggers[1];
    if (nextHover !== this.hoveredId) {
      this.hoveredId = nextHover;
      this.dirty = true;
    }

    // Nothing is drawn while nothing changes: the canvas goes to the graphics card whole each time.
    const since = elapsed - this.lastDrawTime;
    if (!this.dirty && since > 0.5) {
      this.lastDrawTime = elapsed;
      const stamp = this.stampOf(snap);
      if (stamp !== this.stamp) this.dirty = true;
    }
    if (this.dirty && (since >= (this.sliding ? 0.055 : 0.025) || since < 0)) {
      this.renderCanvas(snap);
      this.stamp = this.stampOf(snap);
      this.dirty = false;
      this.lastDrawTime = elapsed;
    }
    return pointing;
  }

  /** Everything on show that can change without a click. */
  private stampOf(snap: VrMenuStateSnapshot): string {
    const list = this.activeTab === 'quests' ? snap.quests() : this.activeTab === 'life' ? snap.life() : null;
    return `${snap.destination.id}|${snap.biomeName}|${snap.realm}|${snap.landedPlanet}|${snap.activeInterior}|${snap.currentFloor}|${snap.money}|${this.activeTab === 'controls' && snap.gameMode === 'god-mode' ? snap.godStats.chaosScore : ''}|${list ? JSON.stringify(list) : ''}`;
  }

  private renderCanvas(snap: VrMenuStateSnapshot): void {
    const ctx = this.ctx;
    this.regions = [];

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, CANVAS_W, CANVAS_H, 34);
    ctx.clip();
    ctx.fillStyle = 'rgba(19, 20, 23, 0.95)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fillRect(0, 0, RAIL - 12, CANVAS_H);
    ctx.restore();
    // A hair of light along the edge, as glass has.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(1, 1, CANVAS_W - 2, CANVAS_H - 2, 33);
    ctx.stroke();

    const tabs: Array<[VrMenuTab, string]> = [
      ['controls', 'Play'], ['cities', 'Cities'], ['spawner', 'Things'], ['quests', 'Quests'], ['life', `$${snap.money.toLocaleString('en-US')}`], ['cosmos', 'Space'], ['atmosphere', 'Sky'], ['shader', 'Looks'], ['settings', 'Settings'],
    ];
    tabs.forEach(([id, label], i) => {
      const on = this.activeTab === id, x = 16, y = 26 + i * 62, w = RAIL - 44, h = 54;
      if (on || this.hoveredId === `tab_${id}`) {
        ctx.fillStyle = on ? PAPER : 'rgba(255, 255, 255, 0.12)';
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 27);
        ctx.fill();
      }
      ctx.fillStyle = on ? INK : id === 'life' ? '#6fe0a5' : PAPER;
      ctx.font = `600 22px ${FONT}`;
      ctx.fillText(label, x + 22, y + 35, w - 34);
      this.regions.push({ id: `tab_${id}`, x, y, w, h, onClick: () => { this.activeTab = id; } });
    });

    ctx.fillStyle = PAPER;
    ctx.font = `600 32px ${HEAD}`;
    ctx.fillText(snap.realm === 'city' || snap.realm === 'ocean' ? (snap.biomeName === snap.destination.name ? snap.biomeName : `${snap.destination.name}, ${snap.biomeName}`) : snap.biomeName, RAIL + 24, 62, 800);
    this.drawButton('close_vr_menu', CANVAS_W - 146, 24, 110, 50, 'Close', false, DANGER, () => this.close());

    ctx.save();
    ctx.translate(this.ox = RAIL, this.oy = -LIFT);
    if (this.activeTab === 'quests') this.drawQuests(snap.quests(), TOP);
    else if (this.activeTab === 'life') this.drawQuests(snap.life(), TOP);
    else if (this.activeTab === 'controls') this.drawPlay(snap);
    else if (this.activeTab === 'cities') this.drawCities(snap);
    else if (this.activeTab === 'cosmos') this.drawSpace(snap);
    else if (this.activeTab === 'shader') this.drawLooks(snap);
    else if (this.activeTab === 'atmosphere') this.drawSky(snap);
    else if (this.activeTab === 'settings') this.drawSettings(snap);
    else this.drawThings();

    ctx.restore();
    this.ox = this.oy = 0;
    ctx.fillStyle = 'rgba(244, 242, 238, 0.55)';
    ctx.font = `500 18px ${FONT}`;
    ctx.fillText(
      snap.gameMode === 'god-mode'
        ? 'Grip grabs and throws. Trigger uses the power. X or Y closes this.'
        : snap.vrConfig.movementMode === 'walk'
          ? 'Left stick walks, right stick turns. A opens doors, talks and drives. X or Y closes this.'
          : 'Right trigger flies where you point. Right stick turns and climbs. X or Y closes this.',
      RAIL + 24, CANVAS_H - 22, 976
    );
    this.texture.needsUpdate = true;
  }

  // ---- layout helpers: everything between TOP and BOTTOM, 24 to 1000 across

  private heading(text: string, y: number, color = PAPER): void {
    this.ctx.fillStyle = color;
    this.ctx.font = `600 21px ${HEAD}`;
    this.ctx.fillText(text, 24, y, 976);
  }

  /** Buttons of one width, side by side. */
  private row(y: number, h: number, items: Choice[], from = 24, to = 1000, gap = 10): void {
    const w = (to - from + gap) / items.length - gap;
    items.forEach((it, i) => this.drawButton(it.id, from + i * (w + gap), y, w, h, it.label, Boolean(it.on), it.accent ?? '#f59e0b', it.go));
  }

  /** Buttons in rows of `columns`, turned page by page when they do not fit above `bottom`. Returns where it ended. */
  private grid(key: string, top: number, bottom: number, columns: number, items: Choice[]): number {
    let rows = Math.max(1, Math.floor((bottom - top + ROW_GAP) / ROW));
    const paged = Math.ceil(items.length / columns) > rows;
    if (paged) rows = Math.max(1, rows - 1);
    const size = rows * columns, pages = Math.ceil(items.length / size), page = (this.pages[key] ?? 0) % Math.max(1, pages);
    const shown = paged ? items.slice(page * size, (page + 1) * size) : items, w = (976 + ROW_GAP) / columns - ROW_GAP;
    shown.forEach((it, i) => this.drawButton(it.id, 24 + (i % columns) * (w + ROW_GAP), top + Math.floor(i / columns) * ROW, w, ROW - ROW_GAP, it.label, Boolean(it.on), it.accent ?? '#f59e0b', it.go));
    if (!paged) return top + Math.ceil(items.length / columns) * ROW;
    const y = top + rows * ROW, turn = (by: number) => () => { this.pages[key] = (page + by + pages) % pages; };
    this.row(y, ROW - ROW_GAP, [
      { id: `${key}_prev`, label: 'Previous', accent: '#38bdf8', go: turn(-1) },
      { id: `${key}_page`, label: `${page * size + 1} to ${page * size + shown.length} of ${items.length}`, go: turn(1) },
      { id: `${key}_next`, label: 'Next', accent: '#38bdf8', go: turn(1) },
    ]);
    return y + ROW;
  }

  private drawPlay(snap: VrMenuStateSnapshot): void {
    const cb = this._callbacks, god = snap.gameMode === 'god-mode', { vrConfig: vr, godConfig } = snap;
    this.row(TOP, 48, [
      { id: 'gamemode_explore', label: 'Explore', accent: '#38bdf8', on: snap.gameMode === 'free-flight', go: () => cb.onChangeGameMode('free-flight') },
      { id: 'toggle_rings', label: 'Ring race', on: snap.gameMode === 'ring-run', go: () => cb.onChangeGameMode('ring-run') },
      { id: 'gamemode_god', label: god ? `God mode, chaos ${snap.godStats.chaosScore.toLocaleString('en-US')}` : 'God mode', accent: '#ef4444', on: god, go: () => cb.onChangeGameMode('god-mode') },
    ]);
    const move: Choice[] = [
      { id: 'mode_fly', label: 'Fly', on: vr.movementMode === 'fly', go: () => cb.onChangeVrConfig({ ...vr, movementMode: 'fly' }) },
      { id: 'mode_walk', label: 'Walk', accent: '#38bdf8', on: vr.movementMode === 'walk', go: () => cb.onChangeVrConfig({ ...vr, movementMode: 'walk', autopilotOrbit: false }) },
    ];
    const speed = (y: number, x: number, w: number) => this.drawSlider('slider_speed', x, y, w, 60, 'Moving speed', `${vr.speedMultiplier.toFixed(1)}x`, Math.sqrt(vr.speedMultiplier), Math.sqrt(0.15), 5, (v) => cb.onChangeVrConfig({ ...vr, speedMultiplier: v * v, autopilotOrbit: false }));

    if (god) {
      const y = this.grid('tools', TOP + 58, 402, 7, godTools(snap.landedPlanet === 'earth' && ['city', 'ocean'].includes(snap.realm)).map((tool) => ({ id: `god_pow_${tool.id}`, label: tool.label, accent: tool.color, on: godConfig.power === tool.id, go: () => cb.onChangeGodConfig({ ...godConfig, power: tool.id }) })));
      this.heading(godTools(snap.landedPlanet === 'earth' && ['city', 'ocean'].includes(snap.realm)).find((t) => t.id === godConfig.power)?.about ?? '', y + 20, GO);
      this.drawSlider('god_timescale', 24, y + 32, 318, 60, 'Speed of time', `${godConfig.timeScale.toFixed(2)}x`, godConfig.timeScale, 0.15, 1, (v) => cb.onChangeGodConfig({ ...godConfig, timeScale: v }));
      this.drawSlider('god_throw', 353, y + 32, 318, 60, 'Throwing strength', `${godConfig.throwForce.toFixed(1)}x`, godConfig.throwForce, 1, 5, (v) => cb.onChangeGodConfig({ ...godConfig, throwForce: v }));
      speed(y + 32, 682, 318);
      const gores: Array<[GoreLevel, string]> = [['off', 'No blood'], ['arcade', 'Some blood'], ['max', 'Much blood']];
      this.row(y + 102, 46, [...move, ...gores.map(([id, label]) => ({ id: `god_gore_${id}`, label, accent: '#dc2626', on: godConfig.goreLevel === id, go: () => cb.onChangeGodConfig({ ...godConfig, goreLevel: id }) })),
        { id: 'god_rebuild', label: 'Mend the city', accent: '#10b981', go: () => { cb.onRebuildWorld(); this.close(); } }]);
      return;
    }
    this.row(TOP + 60, 48, move);
    speed(TOP + 120, 24, 976);
    if (snap.activeInterior !== 'none') {
      this.heading(`Inside, floor ${snap.currentFloor} of ${snap.totalFloors}`, TOP + 214);
      const floors: Choice[] = Array.from({ length: snap.totalFloors }, (_, i) => ({ id: `floor_${i + 1}`, label: `Floor ${i + 1}`, accent: '#38bdf8', on: snap.currentFloor === i + 1, go: () => cb.onSelectFloor(i + 1) }));
      this.row(TOP + 226, 48, [...floors, { id: 'exit_interior', label: 'Out to the street', go: () => { cb.onExitInterior(); this.close(); } }]);
    } else {
      this.heading('Go to the nearest', TOP + 214);
      this.row(TOP + 226, 48, ([['airport', 'Airport'], ['tech-store', 'Tech store'], ['supermarket', 'Supermarket'], ['arcade', 'Arcade']] as const).map(([type, label]) => ({ id: `door_${type}`, label, accent: '#38bdf8', go: () => { cb.onFlyToDoor(type); this.close(); } })));
    }
    this.row(TOP + 300, 48, [
      { id: 'reset_cam', label: `Back to the start of ${snap.destination.name}`, accent: '#38bdf8', go: () => { cb.onResetCamera(); this.close(); } },
      { id: 'play_cities', label: 'Choose another city', go: () => { this.activeTab = 'cities'; } },
    ]);
  }

  private drawCities(snap: VrMenuStateSnapshot): void {
    this.row(TOP, 46, REGIONS.map(([region, label]) => ({ id: `region_${label}`, label, accent: '#38bdf8', on: this.region === region, go: () => { this.region = region; this.pages.city = 0; } })));
    this.grid('city', TOP + 58, BOTTOM, 4, DESTINATIONS.filter((d) => !this.region || continentOf(d) === this.region).map((d) => ({
      id: `dest_${d.id}`, label: d.name, on: snap.destination.id === d.id && snap.landedPlanet === 'earth', go: () => { this._callbacks.onSelectDestination(d); this.close(); },
    })));
  }

  private drawSpace(snap: VrMenuStateSnapshot): void {
    const cb = this._callbacks, leave = (go: () => void) => () => { go(); this.close(); };
    this.row(TOP, 46, (['worlds', 'smash'] as const).map((page) => ({ id: `cosmos_${page}`, label: page === 'worlds' ? 'Travel' : 'Smash planets together', accent: '#f43f5e', on: this.cosmosPage === page, go: () => { this.cosmosPage = page; } })));
    let y = TOP + 78;
    if (this.cosmosPage === 'smash') {
      this.heading('Throw', y);
      y = this.grid('throw', y + 10, y + 108, 6, SMASH_THROW.map((w) => ({ id: `throw_${w.id}`, label: w.label, on: this.smash[0] === w.id, go: () => { this.smash[0] = w.id; } }))) + 24;
      this.heading('Into', y);
      y = this.grid('into', y + 10, y + 108, 6, SMASH_INTO.map((w) => ({ id: `into_${w.id}`, label: w.label, accent: '#38bdf8', on: this.smash[1] === w.id, go: () => { this.smash[1] = w.id; } }))) + 14;
      const undo: Choice = { id: 'smash_undo', label: 'Put every planet back', accent: '#10b981', go: () => cb.onRestorePlanets() };
      this.row(y, 56, this.smash[0] === this.smash[1] ? [undo] : [{ id: 'smash_go', label: 'Smash them together', accent: DANGER, on: true, go: leave(() => cb.onSmashPlanets(...this.smash)) }, undo]);
      return;
    }
    this.heading('Views', y);
    y = this.grid('views', y + 10, y + 108, 6, SPACE_VIEWS.map((view) => ({ id: `realm_${view.id}`, label: view.label, on: snap.realm === view.id && snap.landedPlanet === 'earth', go: leave(() => cb.onJumpCosmicRealm(view.id)) }))) + 24;
    this.heading('Land on', y);
    this.grid('lands', y + 10, BOTTOM, 6, SPACE_WORLDS.map((world) => ({ id: `planet_${world.id}`, label: world.label, accent: '#10b981', on: snap.landedPlanet === world.id, go: leave(() => cb.onLandPlanet(world.id)) })));
  }

  private drawLooks({ shaderConfig: gfx }: VrMenuStateSnapshot): void {
    const cb = this._callbacks;
    this.heading('Colours', TOP + 20);
    this.row(TOP + 32, 48, (['cinematic', 'natural', 'vivid', 'off'] as const).map((look) => ({ id: `gfx_look_${look}`, label: look === 'off' ? 'Plain' : look[0].toUpperCase() + look.slice(1), on: gfx.look === look, go: () => cb.onChangeShaderConfig({ ...gfx, look }) })));
    ([
      ['parallaxDepth', 'Depth of windows'], ['facadeRelief', 'Roughness of walls'], ['microDetailBlend', 'Fine grain close up'],
      ['glassReflectivity', 'Shine of glass'], ['windowGlow', 'Lit windows at night'], ['reflections', 'Reflections in water'],
    ] as const).forEach(([key, label], i) => this.drawSlider(`gfx_${key}`, 24 + (i % 2) * 493, TOP + 96 + Math.floor(i / 2) * 76, 483, 62, label, `${Math.round(gfx[key] * 100)}%`, gfx[key], 0, 1, (v) => cb.onChangeShaderConfig({ ...gfx, [key]: v })));
    this.row(TOP + 332, 48, [{ id: 'gfx_interiors', label: `Rooms behind windows: ${gfx.enabled ? 'on' : 'off'}`, accent: '#38bdf8', on: gfx.enabled, go: () => cb.onChangeShaderConfig({ ...gfx, enabled: !gfx.enabled }) }]);
  }

  private drawSky({ atmosphereConfig: sky }: VrMenuStateSnapshot): void {
    const cb = this._callbacks, change = (next: Partial<AtmosphereConfig>) => cb.onChangeAtmosphereConfig({ ...sky, ...next });
    const times: Array<[TimeOfDayPreset, string]> = [['golden-hour', 'Golden hour'], ['crisp-noon', 'Midday'], ['twilight', 'Twilight'], ['night', 'Night']];
    this.heading('Time of day', TOP + 20);
    this.row(TOP + 32, 48, times.map(([preset, label]) => ({
      id: `tod_${preset}`, label, on: sky.preset === preset,
      go: () => { const { sunElevation, sunAzimuth, hazeDensity } = TIME_OF_DAY_PRESETS[preset]; change({ preset, sunElevation, sunAzimuth, hazeDensity }); },
    })));
    const weathers: Array<[WeatherPreset, string]> = [['auto', 'Local'], ['clear', 'Clear'], ['partly-cloudy', 'Cloudy'], ['fog', 'Fog'], ['rain', 'Rain'], ['storm', 'Storm'], ['snow', 'Snow'], ['sandstorm', 'Sand']];
    this.heading('Weather', TOP + 112);
    this.row(TOP + 124, 48, weathers.map(([weather, label]) => ({ id: `wx_${weather}`, label, accent: '#38bdf8', on: sky.weather === weather, go: () => change({ weather }) })));
    const haze = sky.scatteringIntensity ?? 0.78, light = sky.exposure ?? 1.05;
    this.drawSlider('slider_sun', 24, TOP + 192, 483, 62, 'Height of the sun', `${Math.round(sky.sunElevation)}°`, sky.sunElevation, -8, 75, (v) => change({ sunElevation: v }));
    this.drawSlider('slider_scatter', 517, TOP + 192, 483, 62, 'Haze in the air', `${Math.round(haze * 100)}%`, haze, 0, 1, (v) => change({ scatteringIntensity: v }));
    this.drawSlider('slider_exposure', 24, TOP + 268, 976, 62, 'Brightness', sky.dynamicExposure ? 'automatic' : `${Math.round(light * 100)}%`, light, 0.55, 1.75, (v) => change({ dynamicExposure: false, exposure: v }));
    this.row(TOP + 346, 48, [
      { id: 'toggle_dyn_exposure', label: `Automatic brightness: ${sky.dynamicExposure ? 'on' : 'off'}`, on: Boolean(sky.dynamicExposure), go: () => change({ dynamicExposure: !sky.dynamicExposure }) },
      { id: 'toggle_clouds', label: `Clouds: ${sky.cloudsEnabled ? 'on' : 'off'}`, accent: '#38bdf8', on: sky.cloudsEnabled, go: () => change({ cloudsEnabled: !sky.cloudsEnabled }) },
    ]);
  }

  private drawSettings({ vrConfig: vr }: VrMenuStateSnapshot): void {
    const cb = this._callbacks, change = (next: Partial<VrPerformanceConfig>) => cb.onChangeVrConfig({ ...vr, ...next });
    const pick = <K extends keyof VrPerformanceConfig>(key: K, value: VrPerformanceConfig[K], label: string, accent = '#f59e0b'): Choice => ({ id: `set_${key}_${String(value)}`, label, accent, on: vr[key] === value, go: () => change({ [key]: value }) });
    this.row(TOP, 46, [pick('snapTurn', true, 'Turn in steps'), pick('snapTurn', false, 'Turn smoothly'), pick('controlScheme', 'standard', 'Right-handed', '#38bdf8'), pick('controlScheme', 'left-handed', 'Left-handed', '#38bdf8')]);
    this.row(TOP + 54, 46, [
      pick('flySteering', 'controller', 'Fly where I point'), pick('flySteering', 'head', 'Fly where I look'),
      { id: 'set_vignette', label: `Dark edges when moving: ${vr.comfortVignette ? 'on' : 'off'}`, accent: '#10b981', on: vr.comfortVignette, go: () => change({ comfortVignette: !vr.comfortVignette }) },
    ]);
    const volume = vr.volume ?? 1, half = 483;
    this.drawSlider('set_volume', 24, TOP + 110, half, 60, 'Volume', vr.audioEnabled ? `${Math.round(volume * 100)}%` : 'off', vr.audioEnabled ? volume : 0, 0, 1, (v) => change({ volume: v, audioEnabled: v > 0.02 }));
    this.drawSlider('set_turnspd', 517, TOP + 110, half, 60, 'Turning speed', `${vr.turnSpeed.toFixed(1)}x`, vr.turnSpeed, 0.5, 2.5, (v) => change({ turnSpeed: v }));
    // Sizes run over two powers of ten, so the slider is logarithmic, with a notch at life size.
    const size = vr.playerScale;
    this.drawSlider('set_size', 24, TOP + 180, 976, 60, 'Your size', size > 0.9 && size < 1.1 ? 'life size' : size < 1 ? `${(size * 1.7).toFixed(1)} m tall` : `${Math.round(size * 1.7)} m tall`, Math.log(size), Math.log(0.15), Math.log(35), (v) => change({ playerScale: Math.abs(v) < 0.12 ? 1 : Math.exp(v) }));
    this.drawSlider('set_foveation', 24, TOP + 250, half, 60, 'Sharpness at the edges', `${Math.round((1 - vr.foveationLevel) * 100)}%`, 1 - vr.foveationLevel, 0, 1, (v) => change({ foveationLevel: 1 - v }));
    this.drawSlider('set_xrscale', 517, TOP + 250, half, 60, 'Sharpness, from the next start', `${Math.round(vr.xrFramebufferScale * 100)}%`, vr.xrFramebufferScale, 0.7, 1.3, (v) => change({ xrFramebufferScale: v }));
    this.row(TOP + 320, 46, [pick('profile', 'quest3-90hz', 'Smoothest'), pick('profile', 'balanced', 'Balanced'), pick('profile', 'ultra', 'Best picture')]);
    this.row(TOP + 380, 50, [
      { id: 'set_reset', label: 'Back to the start of this city', accent: '#38bdf8', go: () => { cb.onResetCamera(); this.close(); } },
      { id: 'exit_vr', label: 'Take off: leave VR', accent: '#ef4444', go: () => cb.onExitVR() },
    ]);
  }

  private drawThings(): void {
    const cb = this._callbacks;
    const spawns: Array<[SandboxSpawnPreset, string]> = [['human', 'Person'], ['tree', 'Tree'], ['car', 'Car'], ['helicopter', 'Helicopter'], ['meteor', 'Meteorite'], ['planet', 'Planet']];
    this.heading('Put in front of you', TOP + 18);
    let y = this.grid('spawn', TOP + 28, TOP + 80, 6, spawns.map(([id, label]) => ({ id: `spawn_${id}`, label, accent: '#fb923c', go: () => { cb.onSpawnPreset(id); this.close(); } })));
    this.heading(this.refused ?? 'Drive, sail or fly (A gets out again)', y + 18, this.refused ? '#ff8a7d' : PAPER);
    y = this.grid('drive', y + 28, y + 130, 5, VEHICLE_KINDS.map((kind) => ({ id: `drive_${kind}`, label: MAKES[kind].label, accent: '#38bdf8', go: () => { this.refused = cb.onDrive(kind); if (!this.refused) this.close(); } })));
    this.heading('Take in your hand (grip holds, trigger uses)', y + 18);
    this.grid('item', y + 28, BOTTOM - 54, 6, ITEM_KINDS.map((kind) => ({ id: `item_${kind}`, label: ITEMS[kind].label, accent: '#fcd34d', go: () => { cb.onItem(kind); this.close(); } })));
    this.row(BOTTOM - 46, 46, [{ id: 'spawner_rebuild', label: 'Mend the city and clear everything away', accent: '#10b981', go: () => { cb.onRebuildWorld(); this.close(); } }]);
  }

  private questPage = 0;
  private drawQuests(all: QuestView[], top: number): void {
    const { ctx } = this, { onQuest } = this._callbacks, active = all.find((q) => q.state === 'active'), rest = all.filter((q) => q !== active);
    const say = (text: string, x: number, y: number, width: number, lines: number, color: string, font: string) => {
      ctx.fillStyle = color;
      ctx.font = font;
      const words = text.split(' ');
      let line = '';
      for (let n = 1; words.length; ) {
        const next = line ? `${line} ${words[0]}` : words[0], fits = ctx.measureText(next).width <= width || !line;
        if (fits) { line = next; words.shift(); }
        if (fits && words.length) continue;
        const cut = n === lines && words.length > 0;
        ctx.fillText(cut ? `${line}…` : line, x, y);
        if (cut) return;
        y += 24; n++; line = '';
      }
    };
    let y = top;
    if (active) {
      ctx.fillStyle = PAPER;
      ctx.beginPath(); ctx.roundRect(18, y, 988, 152, 22); ctx.fill();
      say(active.title, 42, y + 32, 740, 1, 'rgba(18, 19, 22, 0.62)', `600 19px ${FONT}`);
      if (active.progress?.[1]) {
        const [done, all] = active.progress, w = 740;
        ctx.fillStyle = 'rgba(18, 19, 22, 0.14)'; ctx.beginPath(); ctx.roundRect(42, y + 140, w, 5, 2.5); ctx.fill();
        ctx.fillStyle = '#d88a34'; ctx.beginPath(); ctx.roundRect(42, y + 140, Math.max(5, (w * done) / all), 5, 2.5); ctx.fill();
      }
      say(active.objective ?? active.summary, 42, y + 64, 780, 2, INK, `600 22px ${HEAD}`);
      this.drawButton('quest_drop', 836, y + 16, 150, 46, 'Set aside', true, INK, () => onQuest('drop', active.id));
      active.choices?.slice(0, 3).forEach((c, i) => this.drawButton(`quest_pick_${c.id}`, 42 + i * 316, y + 92, 304, 42, c.label, true, GO, () => onQuest('choose', c.id)));
      y += 162;
    }
    const fit = active ? 2 : 4, pages = Math.max(1, Math.ceil(rest.length / fit));
    this.questPage %= pages;
    for (const q of rest.slice(this.questPage * fit, (this.questPage + 1) * fit)) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.beginPath(); ctx.roundRect(18, y, 988, 87, 20); ctx.fill();
      say(q.title, 42, y + 28, 760, 1, q.state === 'locked' ? 'rgba(244, 242, 238, 0.55)' : PAPER, `600 21px ${HEAD}`);
      say(q.summary, 42, y + 53, 780, 2, `rgba(244, 242, 238, ${q.state === 'locked' ? 0.42 : 0.72})`, `400 18px ${FONT}`);
      if (q.state === 'open') this.drawButton(`quest_${q.id}`, 846, y + 21, 144, 46, q.verb ?? 'Start', true, GO, () => onQuest('start', q.id));
      else say(q.state === 'done' ? q.verb ?? 'Done' : 'Not yet', 850, y + 51, 150, 1, q.state === 'done' ? '#6fe0a5' : 'rgba(244, 242, 238, 0.45)', `600 19px ${FONT}`);
      y += 95;
    }
    if (pages > 1) this.drawButton('quest_page', 402, 538, 220, 46, `More (${this.questPage + 1} of ${pages})`, false, '#38bdf8', () => { this.questPage++; });
  }

  private drawButton(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    active: boolean,
    accent: string,
    onClick: () => void
  ): void {
    const ctx = this.ctx;
    const hovered = this.hoveredId === id;

    ctx.fillStyle = active ? (accent === GO || accent === DANGER || accent === INK ? accent : PAPER) : hovered ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.09)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(22, h * 0.5));
    ctx.fill();
    // Lit and pointed at as well, it needs another sign.
    if (hovered && active) { ctx.strokeStyle = accent === GO ? PAPER : GO; ctx.lineWidth = 3; ctx.stroke(); }

    ctx.fillStyle = active && accent !== INK ? INK : PAPER;
    ctx.font = `600 19px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w * 0.5, y + h * 0.5 + 1, w - 18);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    this.regions.push({ id, x: x + this.ox, y: y + this.oy, w, h, onClick });
  }

  private drawSlider(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    valueText: string,
    value: number,
    min: number,
    max: number,
    onSlide: (val: number) => void
  ): void {
    const ctx = this.ctx;
    const hovered = this.hoveredId === id || this.sliding?.id === id;

    ctx.fillStyle = hovered ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 20);
    ctx.fill();

    ctx.fillStyle = 'rgba(244, 242, 238, 0.75)';
    ctx.font = `500 19px ${FONT}`;
    ctx.fillText(label, x + 18, y + 27);
    ctx.fillStyle = PAPER;
    ctx.font = `600 19px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(valueText, x + w - 18, y + 27);
    ctx.textAlign = 'left';

    const trackX = x + 18;
    const trackY = y + h - 19;
    const trackW = w - 36;
    const t = THREE.MathUtils.clamp((value - min) / Math.max(0.0001, max - min), 0, 1);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    ctx.roundRect(trackX, trackY + 2, trackW, 6, 3);
    ctx.fill();

    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.roundRect(trackX, trackY + 2, Math.max(6, trackW * t), 6, 3);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(trackX + trackW * t, trackY + 5, 9, 0, Math.PI * 2);
    ctx.fill();

    this.regions.push({ id, x: trackX - 10 + this.ox, y: y + this.oy, w: trackW + 20, h, min, max, onSlide });
  }

  public dispose(): void {
    this.texture.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}

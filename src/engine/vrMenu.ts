import type { QuestView } from './story/types';
import { godTools } from '../data/godTools';
import * as THREE from 'three';
import { DESTINATIONS } from '../data/destinations';
import type {
  ActiveInterior,
  AtmosphereConfig,
  ControlScheme,
  CosmicRealm,
  DestinationConfig,
  FlySteeringMode,
  GameMode,
  GodModeConfig,
  GodModeStats,
  GoreLevel,
  PerformanceProfile,
  PlanetId,
  SandboxSpawnPreset,
  ShaderEnhancementConfig,
  TimeOfDayPreset,
  VrPerformanceConfig,
  WeatherPreset,
} from '../types';
import { SMASH_INTO, SMASH_THROW, SPACE_VIEWS, SPACE_WORLDS } from '../data/spacePlaces';
import { TIME_OF_DAY_PRESETS } from './atmosphere';

import { ITEMS, ITEM_KINDS, type ItemKind } from './items';
import { MAKES, VEHICLE_KINDS, type VehicleKind } from './vehicles';

type VrMenuTab = 'controls' | 'cosmos' | 'shader' | 'atmosphere' | 'settings' | 'spawner' | 'quests' | 'life';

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
  kind: 'button' | 'slider';
  min?: number;
  max?: number;
  onClick?: () => void;
  onSlide?: (val: number) => void;
}

const CANVAS_W = 1024;
const CANVAS_H = 640;
/** Texture pixels per layout unit: text is drawn sharper than the grid it is laid out on. */
const SHARPNESS = 2;
const PANEL_W = 1.38;
const PANEL_H = 0.86;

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
  private destPage = 0;
  private regions: HitRegion[] = [];
  private hoveredId: string | null = null;
  private lastHoverUv: THREE.Vector2 | null = null;
  private triggerWasDown = [false, false];
  private activeSliderRegionId: string | null = null;
  private dirty = true;
  private lastDrawTime = 0;

  private readonly _raycaster = new THREE.Raycaster();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _rayQuat = new THREE.Quaternion();
  private readonly _camPos = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector3();
  private readonly _localHit = new THREE.Vector3();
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

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(PANEL_W + 0.04, PANEL_H + 0.04, 0.018),
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        emissive: '#0f172a',
        emissiveIntensity: 0.45,
        roughness: 0.42,
        metalness: 0.52,
        fog: false,
      })
    );
    frame.position.z = -0.012;

    this.panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      new THREE.MeshBasicMaterial({ map: this.texture, side: THREE.FrontSide, fog: false, toneMapped: false })
    );
    this.panelMesh.name = 'VrMenuScreen';

    this.hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', fog: false })
    );
    this.hitDot.visible = false;

    drawOverWorld(frame, this.panelMesh, new THREE.Object3D(), this.hitDot);
    this.group.add(frame, this.panelMesh, this.hitDot);
  }

  public toggle(camera: THREE.Camera, flightRig: THREE.Group): void {
    this.isOpen = !this.isOpen;
    this.group.visible = this.isOpen;
    this.activeSliderRegionId = null;
    this.hoveredId = null;
    this.dirty = true;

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
    this.activeSliderRegionId = null;
  }

  public markDirty(): void {
    this.dirty = true;
  }

  /**
   * Raycasts both VR controllers against the 3D menu panel.
   * Returns true if either controller is currently pointing at the menu (so trigger doesn't also thrust).
   */
  public updateInteraction(
    elapsed: number,
    controllers: THREE.Group[],
    triggers: boolean[],
    snap: VrMenuStateSnapshot
  ): boolean {
    if (!this.isOpen) {
      this.hitDot.visible = false;
      return false;
    }

    let pointingAtMenu = false;
    let nextHover: string | null = null;
    let hitUv: THREE.Vector2 | null = null;
    let hasHitLocal = false;

    for (let i = 0; i < controllers.length; i++) {
      const ctrl = controllers[i];
      ctrl.getWorldPosition(this._rayOrigin);
      ctrl.getWorldQuaternion(this._rayQuat);
      this._rayDir.set(0, 0, -1).applyQuaternion(this._rayQuat).normalize();
      this._raycaster.set(this._rayOrigin, this._rayDir);
      this._raycaster.far = 6.0 * (this.group.parent?.scale.x ?? 1);

      const hits = this._raycaster.intersectObject(this.panelMesh, false);
      const trigDown = triggers[i] ?? false;
      const trigJustPressed = trigDown && !this.triggerWasDown[i];
      this.triggerWasDown[i] = trigDown;

      if (hits.length > 0 && hits[0].uv) {
        pointingAtMenu = true;
        hitUv = hits[0].uv;
        this._localHit.copy(hits[0].point);
        this.group.worldToLocal(this._localHit);
        hasHitLocal = true;

        const px = hitUv.x * CANVAS_W;
        const py = (1 - hitUv.y) * CANVAS_H;

        // Check active slider drag first
        if (trigDown && this.activeSliderRegionId) {
          const r = this.regions.find((reg) => reg.id === this.activeSliderRegionId);
          if (r && r.kind === 'slider' && r.onSlide && r.min !== undefined && r.max !== undefined) {
            const t = THREE.MathUtils.clamp((px - r.x) / r.w, 0, 1);
            r.onSlide(THREE.MathUtils.lerp(r.min, r.max, t));
            nextHover = r.id;
            this.dirty = true;
            break;
          }
        }

        if (!trigDown) {
          this.activeSliderRegionId = null;
        }

        for (const r of this.regions) {
          if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            nextHover = r.id;
            if (r.kind === 'slider' && trigDown && r.onSlide && r.min !== undefined && r.max !== undefined) {
              this.activeSliderRegionId = r.id;
              const t = THREE.MathUtils.clamp((px - r.x) / r.w, 0, 1);
              r.onSlide(THREE.MathUtils.lerp(r.min, r.max, t));
              this.dirty = true;
            } else if (r.kind === 'button' && trigJustPressed && r.onClick) {
              r.onClick();
              this.dirty = true;
            }
            break;
          }
        }
        break;
      } else if (!trigDown) {
        this.activeSliderRegionId = null;
      }
    }

    if (hasHitLocal) {
      this.hitDot.visible = true;
      this.hitDot.position.set(this._localHit.x, this._localHit.y, 0.012);
    } else {
      this.hitDot.visible = false;
    }

    if (nextHover !== this.hoveredId) {
      this.hoveredId = nextHover;
      this.dirty = true;
    }
    this.lastHoverUv = hitUv;

    // Throttle redraws to max ~18Hz during active slider drags and 2Hz idle refresh for Quest 3 90Hz
    const minInterval = this.activeSliderRegionId ? 0.055 : 0.025;
    const elapsedSinceDraw = elapsed - this.lastDrawTime;
    if ((this.dirty && elapsedSinceDraw >= minInterval) || elapsedSinceDraw > 0.5) {
      this.renderCanvas(snap);
      this.dirty = false;
      this.lastDrawTime = elapsed;
    }

    return pointingAtMenu;
  }

  private renderCanvas(snap: VrMenuStateSnapshot): void {
    const ctx = this.ctx;
    this.regions = [];
    const cb = this._callbacks;

    // Background shell
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, CANVAS_W - 8, CANVAS_H - 8);

    // Header Bar
    ctx.fillStyle = '#0d1424';
    ctx.fillRect(8, 8, CANVAS_W - 16, 68);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 26px sans-serif';
    ctx.fillText('TerraEarth', 26, 48);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 24px sans-serif';
    ctx.fillText(snap.realm === 'city' || snap.realm === 'ocean' ? (snap.biomeName === snap.destination.name ? snap.biomeName : `${snap.destination.name} · ${snap.biomeName}`) : snap.biomeName, 210, 48);

    // Close button top-right
    this.drawButton('close_vr_menu', CANVAS_W - 122, 18, 100, 44, 'Close', false, '#ef4444', () => {
      this.close();
    });

    // Main tabs matching the Desktop Control Dock + Live Sandbox Spawner & Disasters
    const tabs: Array<{ id: VrMenuTab; label: string; accent: string }> = [
      { id: 'controls', label: '1. World', accent: '#f59e0b' },
      { id: 'spawner', label: '2. Spawn', accent: '#ef4444' },
      { id: 'cosmos', label: '3. Space', accent: '#f59e0b' },
      { id: 'shader', label: '4. Graphics', accent: '#f59e0b' },
      { id: 'atmosphere', label: '5. Sky', accent: '#f59e0b' },
      { id: 'settings', label: '6. Settings', accent: '#38bdf8' },
      { id: 'quests', label: '7. Quests', accent: '#f59e0b' },
      { id: 'life', label: `$${snap.money.toLocaleString('en-US')}`, accent: '#34d399' },
    ];
    tabs.forEach((t, idx) => {
      const tx = 18 + idx * 124;
      this.drawButton(
        `tab_${t.id}`,
        tx,
        88,
        118,
        46,
        t.label,
        this.activeTab === t.id,
        t.accent,
        () => {
          this.activeTab = t.id;
        }
      );
    });

    const contentY = 148;

    if (this.activeTab === 'quests') this.drawQuests(snap.quests(), contentY);
    if (this.activeTab === 'life') this.drawQuests(snap.life(), contentY);

    if (this.activeTab === 'controls') {
      const isGodMode = snap.gameMode === 'god-mode';

      // Prominent Game Mode Selector Bar at very top of Tab 1
      this.drawButton(
        'gamemode_explore',
        24,
        contentY,
        476,
        46,
        'Mode 1 · Exploration & Flight (Classic)',
        !isGodMode,
        '#38bdf8',
        () => cb.onChangeGameMode('free-flight')
      );
      this.drawButton(
        'gamemode_god',
        516,
        contentY,
        484,
        46,
        isGodMode
          ? `Mode 2 · GOD MODE ACTIVE (Chaos ${snap.godStats.chaosScore.toLocaleString()})`
          : 'Mode 2 · God Mode (VR Sandbox & Destruction)',
        isGodMode,
        '#ef4444',
        () => cb.onChangeGameMode('god-mode')
      );

      if (isGodMode) {
        // Dedicated God Mode Controls Panel 
        const gy = contentY + 54;
        ctx.fillStyle = '#f87171';
        ctx.font = '700 15px sans-serif';
        ctx.fillText('GOD POWERS (Trigger fires · Grips grab/throw · Thumbstick Y reels):', 24, gy + 12);

        const tools = godTools(), columns = 7, pitch = 984 / columns, rows = Math.ceil(tools.length / columns);
        tools.forEach((tool, i) =>
          this.drawButton(
            `god_pow_${tool.id}`,
            24 + (i % columns) * pitch,
            gy + 20 + Math.floor(i / columns) * 40,
            pitch - 12,
            34,
            tool.label,
            snap.godConfig.power === tool.id,
            tool.color,
            () => cb.onChangeGodConfig({ ...snap.godConfig, power: tool.id })
          )
        );

        const below = gy + (rows - 2) * 40;
        // Row 2: Slow-Mo Time Scale + Throw Force + Movement Speed
        this.drawSlider(
          'god_timescale',
          24,
          below + 104,
          314,
          48,
          'Time Scale (Slow-Mo)',
          `${snap.godConfig.timeScale.toFixed(2)}x`,
          snap.godConfig.timeScale,
          0.15,
          1.0,
          '#38bdf8',
          (val) => cb.onChangeGodConfig({ ...snap.godConfig, timeScale: val })
        );
        this.drawSlider(
          'god_throw',
          352,
          below + 104,
          314,
          48,
          'Throw Force',
          `${snap.godConfig.throwForce.toFixed(1)}x`,
          snap.godConfig.throwForce,
          1.0,
          5.0,
          '#f59e0b',
          (val) => cb.onChangeGodConfig({ ...snap.godConfig, throwForce: val })
        );
        this.drawSlider(
          'slider_speed_god',
          680,
          below + 104,
          320,
          48,
          'Flight Speed',
          `${snap.vrConfig.speedMultiplier.toFixed(1)}x`,
          snap.vrConfig.speedMultiplier,
          0.15,
          25,
          '#ef4444',
          (val) => cb.onChangeVrConfig({ ...snap.vrConfig, speedMultiplier: val, autopilotOrbit: false })
        );

        // Row 3: Gore Level + Fly/Walk + Rebuild City
        const gores: Array<{ id: GoreLevel; label: string }> = [
          { id: 'off', label: 'Gore: Off' },
          { id: 'arcade', label: 'Gore: Arcade' },
          { id: 'max', label: 'Gore: Max' },
        ];
        gores.forEach((g, idx) => {
          this.drawButton(
            `god_gore_${g.id}`,
            24 + idx * 144,
            below + 158,
            136,
            40,
            g.label,
            snap.godConfig.goreLevel === g.id,
            '#dc2626',
            () => cb.onChangeGodConfig({ ...snap.godConfig, goreLevel: g.id })
          );
        });
        this.drawButton(
          'mode_fly',
          464,
          below + 158,
          112,
          40,
          'Fly',
          snap.vrConfig.movementMode === 'fly',
          '#f59e0b',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, movementMode: 'fly' })
        );
        this.drawButton(
          'mode_walk',
          584,
          below + 158,
          112,
          40,
          'Walk',
          snap.vrConfig.movementMode === 'walk',
          '#38bdf8',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, movementMode: 'walk', autopilotOrbit: false })
        );
        this.drawButton(
          'god_rebuild',
          712,
          below + 158,
          288,
          40,
          'Reset / Rebuild City',
          false,
          '#10b981',
          () => {
            cb.onRebuildWorld();
            this.close();
          }
        );

        // Row 4: Quick Jump Hero Cities for Sandbox Destruction (2 pages of 8)
        const pageSize = 8;
        const totalPages = Math.ceil(DESTINATIONS.length / pageSize);
        this.destPage = ((this.destPage % totalPages) + totalPages) % totalPages;
        const pageItems = DESTINATIONS.slice(this.destPage * pageSize, (this.destPage + 1) * pageSize);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 16px sans-serif';
        ctx.fillText(
          `Teleport Sandbox City (${this.destPage * pageSize + 1}–${this.destPage * pageSize + pageItems.length}/${DESTINATIONS.length}):`,
          24,
          below + 224
        );
        this.drawButton('dest_prev', 782, below + 202, 102, 32, '< Prev', false, '#38bdf8', () => {
          this.destPage = (this.destPage - 1 + totalPages) % totalPages;
        });
        this.drawButton('dest_next', 896, below + 202, 104, 32, 'Next >', false, '#38bdf8', () => {
          this.destPage = (this.destPage + 1) % totalPages;
        });

        pageItems.forEach((d, idx) => {
          const colIdx = idx % 4;
          const rowIdx = Math.floor(idx / 4);
          const bx = 24 + colIdx * 246;
          const by = below + 242 + rowIdx * 52;
          const selected = snap.destination.id === d.id && snap.landedPlanet === 'earth';
          this.drawButton(`dest_${d.id}`, bx, by, 234, 42, d.name, selected, '#f59e0b', () => {
            cb.onSelectDestination(d);
            this.close();
          });
        });
      } else {
        // Classic Exploration & Flight Mode Controls
        const cy = contentY + 58;
        this.drawButton(
          'mode_fly',
          24,
          cy,
          135,
          44,
          'Fly Mode',
          snap.vrConfig.movementMode === 'fly',
          '#f59e0b',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, movementMode: 'fly' })
        );
        this.drawButton(
          'mode_walk',
          168,
          cy,
          135,
          44,
          'Walk Mode',
          snap.vrConfig.movementMode === 'walk',
          '#38bdf8',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, movementMode: 'walk', autopilotOrbit: false })
        );
        this.drawButton(
          'toggle_rings',
          312,
          cy,
          140,
          44,
          snap.gameMode === 'ring-run' ? 'Rings: ON' : 'Ring Run',
          snap.gameMode === 'ring-run',
          '#f59e0b',
          () => cb.onChangeGameMode(snap.gameMode === 'ring-run' ? 'free-flight' : 'ring-run')
        );
        this.drawButton(
          'swoop_airport',
          462,
          cy,
          128,
          44,
          '✈ Airport',
          false,
          '#38bdf8',
          () => {
            cb.onFlyToDoor('airport');
            this.close();
          }
        );
        this.drawButton(
          'swoop_tech',
          598,
          cy,
          130,
          44,
          'Tech Store',
          false,
          '#22d3ee',
          () => {
            cb.onFlyToDoor('tech-store');
            this.close();
          }
        );
        this.drawButton(
          'swoop_market',
          736,
          cy,
          128,
          44,
          'Market',
          false,
          '#10b981',
          () => {
            cb.onFlyToDoor('supermarket');
            this.close();
          }
        );
        this.drawButton(
          'swoop_arcade',
          872,
          cy,
          128,
          44,
          'Arcade',
          false,
          '#ec4899',
          () => {
            cb.onFlyToDoor('arcade');
            this.close();
          }
        );

        // Row 2: Movement Speed Slider (Full Width — Titan Scale Removed)
        this.drawSlider(
          'slider_speed',
          24,
          cy + 56,
          976,
          56,
          'Movement Speed',
          `${snap.vrConfig.speedMultiplier.toFixed(1)}x`,
          snap.vrConfig.speedMultiplier,
          0.15,
          25,
          '#f59e0b',
          (val) => cb.onChangeVrConfig({ ...snap.vrConfig, speedMultiplier: val, autopilotOrbit: false })
        );

        // Row 3: All 16 Continuous Global Regions (2 clean pages of 8 big VR-friendly buttons)
        const pageSize = 8;
        const totalPages = Math.ceil(DESTINATIONS.length / pageSize);
        this.destPage = ((this.destPage % totalPages) + totalPages) % totalPages;
        const pageItems = DESTINATIONS.slice(this.destPage * pageSize, (this.destPage + 1) * pageSize);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 16px sans-serif';
        ctx.fillText(
          `World Regions (${this.destPage * pageSize + 1}–${this.destPage * pageSize + pageItems.length} of ${DESTINATIONS.length}) — or fly anywhere:`,
          24,
          cy + 140
        );
        this.drawButton('dest_prev', 782, cy + 118, 102, 32, '< Prev', false, '#38bdf8', () => {
          this.destPage = (this.destPage - 1 + totalPages) % totalPages;
        });
        this.drawButton('dest_next', 896, cy + 118, 104, 32, 'Next >', false, '#38bdf8', () => {
          this.destPage = (this.destPage + 1) % totalPages;
        });

        pageItems.forEach((d, idx) => {
          const colIdx = idx % 4;
          const rowIdx = Math.floor(idx / 4);
          const bx = 24 + colIdx * 246;
          const by = cy + 158 + rowIdx * 54;
          const selected =
            snap.destination.id === d.id &&
            snap.activeInterior === 'none' &&
            snap.landedPlanet === 'earth';
          this.drawButton(`dest_${d.id}`, bx, by, 234, 44, d.name, selected, '#f59e0b', () => {
            cb.onSelectDestination(d);
            this.close();
          });
        });

        // Row 4: Interior multi-floor controls when inside a building
        if (snap.activeInterior !== 'none') {
          const fy = cy + 276;
          ctx.fillStyle = '#38bdf8';
          ctx.font = '600 18px sans-serif';
          ctx.fillText(`Inside Building · Floor ${snap.currentFloor}/${snap.totalFloors}:`, 24, fy + 28);
          for (let fl = 1; fl <= snap.totalFloors; fl++) {
            this.drawButton(
              `floor_${fl}`,
              320 + (fl - 1) * 95,
              fy,
              84,
              42,
              `Fl ${fl}`,
              snap.currentFloor === fl,
              '#38bdf8',
              () => cb.onSelectFloor(fl)
            );
          }
          this.drawButton('exit_interior', 740, fy, 260, 42, 'Exit Outside', false, '#f59e0b', () => {
            cb.onExitInterior();
            this.close();
          });
        }
      }
    } else if (this.activeTab === 'cosmos') {
      const heading = (text: string, y: number) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 24px sans-serif';
        ctx.fillText(text, 24, y);
      };
      const grid = (key: string, idx: number, top: number, label: string, active: boolean, accent: string, go: () => void, leave = true) =>
        this.drawButton(key, 24 + (idx % 5) * 196, top + Math.floor(idx / 5) * 64, 186, 54, label, active, accent, () => {
          go();
          if (leave) this.close();
        });
      (['worlds', 'smash'] as const).forEach((page, i) =>
        this.drawButton(`cosmos_${page}`, 700 + i * 152, contentY - 14, 144, 42, page === 'worlds' ? 'Travel' : 'Smash planets', this.cosmosPage === page, '#f43f5e', () => { this.cosmosPage = page; })
      );
      if (this.cosmosPage === 'smash') {
        heading('Throw', contentY + 22);
        SMASH_THROW.forEach((w, i) => grid(`throw_${w.id}`, i, contentY + 38, w.label, this.smash[0] === w.id, '#f59e0b', () => { this.smash[0] = w.id; }, false));
        heading('Into', contentY + 196);
        SMASH_INTO.forEach((w, i) => grid(`into_${w.id}`, i, contentY + 212, w.label, this.smash[1] === w.id, '#38bdf8', () => { this.smash[1] = w.id; }, false));
        if (this.smash[0] !== this.smash[1]) this.drawButton('smash_go', 24, contentY + 418, 480, 60, 'Smash them together', true, '#f43f5e', () => { cb.onSmashPlanets(...this.smash); this.close(); });
        this.drawButton('smash_undo', 520, contentY + 418, 480, 60, 'Put every planet back', false, '#10b981', () => cb.onRestorePlanets());
      } else {
        heading('Views', contentY + 22);
        SPACE_VIEWS.forEach((view, i) =>
          grid(`realm_${view.id}`, i, contentY + 38, view.label, snap.realm === view.id && snap.landedPlanet === 'earth', '#f59e0b', () => cb.onJumpCosmicRealm(view.id))
        );
        heading('Land on', contentY + 196);
        SPACE_WORLDS.filter((world) => world.land).forEach((world, i) =>
          grid(`planet_${world.id}`, i, contentY + 212, world.label, snap.landedPlanet === world.id, '#10b981', () => cb.onLandPlanet(world.id))
        );
        heading('Fly to', contentY + 370);
        SPACE_WORLDS.filter((world) => !world.land).forEach((world, i) =>
          this.drawButton(`planet_${world.id}`, 24 + i * 163, contentY + 386, 154, 54, world.label, false, '#38bdf8', () => {
            cb.onLandPlanet(world.id);
            this.close();
          })
        );
      }
    } else if (this.activeTab === 'shader') {
      (['cinematic', 'natural', 'vivid', 'off'] as const).forEach((look, idx) => {
        const active = snap.shaderConfig.look === look;
        this.drawButton(`gfx_look_${look}`, 24 + idx * 172, contentY, 162, 48, look[0].toUpperCase() + look.slice(1), active, '#f59e0b', () =>
          cb.onChangeShaderConfig({ ...snap.shaderConfig, look })
        );
      });
      this.drawButton(
        'gfx_interiors', 720, contentY, 280, 48,
        `Room Interiors: ${snap.shaderConfig.enabled ? 'ON' : 'OFF'}`, snap.shaderConfig.enabled, '#38bdf8',
        () => cb.onChangeShaderConfig({ ...snap.shaderConfig, enabled: !snap.shaderConfig.enabled })
      );
      const sliders = [
        ['parallaxDepth', 'Window Depth'],
        ['facadeRelief', 'Surface Relief'],
        ['microDetailBlend', 'Close-up Grain'],
        ['glassReflectivity', 'Glass Reflectivity'],
        ['windowGlow', 'Lit Rooms'],
        ['reflections', 'Water & Wet Street Reflections'],
      ] as const;
      sliders.forEach(([key, label], idx) => {
        const value = snap.shaderConfig[key];
        this.drawSlider(
          `gfx_${key}`, 24 + (idx % 2) * 498, contentY + 70 + Math.floor(idx / 2) * 84, 476, 60,
          label, `${Math.round(value * 100)}%`, value, 0, 1, '#f59e0b',
          (next) => cb.onChangeShaderConfig({ ...snap.shaderConfig, [key]: next })
        );
      });
    } else if (this.activeTab === 'atmosphere') {
      const presets: Array<{ id: TimeOfDayPreset; label: string }> = [
        { id: 'golden-hour', label: 'Golden Hour' },
        { id: 'crisp-noon', label: 'Crisp Noon' },
        { id: 'twilight', label: 'Blue Twilight' },
        { id: 'night', label: 'Night Skyline' },
      ];
      presets.forEach((p, idx) => {
        this.drawButton(
          `tod_${p.id}`,
          24 + idx * 246,
          contentY,
          234,
          48,
          p.label,
          snap.atmosphereConfig.preset === p.id,
          '#f59e0b',
          () => {
            const d = TIME_OF_DAY_PRESETS[p.id];
            cb.onChangeAtmosphereConfig({
              ...snap.atmosphereConfig,
              preset: p.id,
              sunElevation: d.sunElevation,
              sunAzimuth: d.sunAzimuth,
              hazeDensity: d.hazeDensity,
            });
          }
        );
      });

      // Row 2: Dynamic Weather Controls (Rain, Snow, Fog, Storm, Sandstorm, Auto Biome)
      const weathers: Array<{ id: WeatherPreset; label: string }> = [
        { id: 'auto', label: 'Auto' },
        { id: 'clear', label: 'Clear' },
        { id: 'partly-cloudy', label: 'Cloudy' },
        { id: 'fog', label: 'Fog' },
        { id: 'rain', label: 'Rain' },
        { id: 'storm', label: 'Storm' },
        { id: 'snow', label: 'Snow' },
        { id: 'sandstorm', label: 'Sand' },
      ];
      weathers.forEach((w, idx) => {
        this.drawButton(
          `wx_${w.id}`,
          24 + idx * 123,
          contentY + 62,
          114,
          42,
          w.label,
          snap.atmosphereConfig.weather === w.id,
          '#38bdf8',
          () => cb.onChangeAtmosphereConfig({ ...snap.atmosphereConfig, weather: w.id })
        );
      });

      this.drawSlider(
        'slider_sun',
        24,
        contentY + 114,
        308,
        56,
        'Sun Elevation',
        `${Math.round(snap.atmosphereConfig.sunElevation)}°`,
        snap.atmosphereConfig.sunElevation,
        -8,
        75,
        '#f59e0b',
        (val) => cb.onChangeAtmosphereConfig({ ...snap.atmosphereConfig, sunElevation: val })
      );

      this.drawSlider(
        'slider_scatter',
        348,
        contentY + 114,
        308,
        56,
        'Atmo Scattering',
        `${Math.round((snap.atmosphereConfig.scatteringIntensity ?? 0.78) * 100)}%`,
        snap.atmosphereConfig.scatteringIntensity ?? 0.78,
        0,
        1,
        '#38bdf8',
        (val) => cb.onChangeAtmosphereConfig({ ...snap.atmosphereConfig, scatteringIntensity: val })
      );

      this.drawButton(
        'toggle_clouds',
        672,
        contentY + 118,
        158,
        48,
        `Clouds: ${snap.atmosphereConfig.cloudsEnabled ? 'ON' : 'OFF'}`,
        snap.atmosphereConfig.cloudsEnabled,
        '#38bdf8',
        () =>
          cb.onChangeAtmosphereConfig({
            ...snap.atmosphereConfig,
            cloudsEnabled: !snap.atmosphereConfig.cloudsEnabled,
          })
      );
      this.drawButton(
        'toggle_audio',
        842,
        contentY + 118,
        158,
        48,
        `Audio: ${snap.vrConfig.audioEnabled ? 'ON' : 'OFF'}`,
        snap.vrConfig.audioEnabled,
        '#38bdf8',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, audioEnabled: !snap.vrConfig.audioEnabled })
      );

      // Row 4: Dynamic Exposure (Auto Altitude + Sun Brightness Adaptation) & Manual Brightness Override
      this.drawButton(
        'toggle_dyn_exposure',
        24,
        contentY + 186,
        296,
        50,
        `Dynamic Exposure: ${snap.atmosphereConfig.dynamicExposure ? 'AUTO' : 'MANUAL'}`,
        Boolean(snap.atmosphereConfig.dynamicExposure),
        '#f59e0b',
        () =>
          cb.onChangeAtmosphereConfig({
            ...snap.atmosphereConfig,
            dynamicExposure: !snap.atmosphereConfig.dynamicExposure,
          })
      );
      this.drawSlider(
        'slider_exposure',
        336,
        contentY + 182,
        664,
        56,
        snap.atmosphereConfig.dynamicExposure
          ? 'Brightness / Exposure (Auto-Adapting to Altitude & Sun)'
          : 'Brightness / Exposure (Manual)',
        `${Math.round((snap.atmosphereConfig.exposure ?? 1.05) * 100)}%`,
        snap.atmosphereConfig.exposure ?? 1.05,
        0.55,
        1.75,
        '#f59e0b',
        (val) =>
          cb.onChangeAtmosphereConfig({
            ...snap.atmosphereConfig,
            dynamicExposure: false,
            exposure: val,
          })
      );

      // Quest 3 Quality Profiles
      const profiles: Array<{ id: PerformanceProfile; label: string }> = [
        { id: 'quest3-90hz', label: 'Quest 3 90Hz' },
        { id: 'balanced', label: 'Balanced' },
        { id: 'ultra', label: 'Ultra' },
      ];
      profiles.forEach((p, idx) => {
        this.drawButton(
          `prof_${p.id}`,
          24 + idx * 195,
          contentY + 254,
          184,
          44,
          p.label,
          snap.vrConfig.profile === p.id,
          '#f59e0b',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, profile: p.id })
        );
      });

      this.drawButton(
        'toggle_snap',
        624,
        contentY + 254,
        376,
        44,
        snap.vrConfig.snapTurn ? 'Turn Mode: 30° Snap Turn' : 'Turn Mode: Smooth Turn',
        snap.vrConfig.snapTurn,
        '#f59e0b',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, snapTurn: !snap.vrConfig.snapTurn })
      );

      this.drawButton('reset_cam', 24, contentY + 314, 260, 48, 'Reset Viewpoint', false, '#38bdf8', () => {
        cb.onResetCamera();
        this.close();
      });
      this.drawButton('exit_vr', 740, contentY + 314, 260, 48, 'Exit VR Session', false, '#ef4444', () => {
        cb.onExitVR();
      });
    } else if (this.activeTab === 'settings') {
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 17px sans-serif';
      ctx.fillText('VR Controls & Steering:', 24, contentY + 18);

      const schemes: Array<{ id: ControlScheme; label: string }> = [
        { id: 'standard', label: 'Standard' },
        { id: 'left-handed', label: 'Left-Handed' },
      ];
      schemes.forEach((s, idx) => {
        this.drawButton(
          `set_scheme_${s.id}`,
          24 + idx * 246,
          contentY + 28,
          236,
          44,
          s.label,
          snap.vrConfig.controlScheme === s.id,
          '#f59e0b',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, controlScheme: s.id })
        );
      });

      const steerModes: Array<{ id: FlySteeringMode; label: string }> = [
        { id: 'controller', label: 'Controller Fly' },
        { id: 'head', label: 'Head Fly' },
      ];
      steerModes.forEach((m, idx) => {
        this.drawButton(
          `set_steer_${m.id}`,
          536 + idx * 234,
          contentY + 28,
          224,
          44,
          m.label,
          snap.vrConfig.flySteering === m.id,
          '#38bdf8',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, flySteering: m.id })
        );
      });

      // Row 2: Independent comfort controls plus a one-tap full-experience preset.
      const fullExperience = !snap.vrConfig.comfortVignette && !snap.vrConfig.snapTurn;
      const row2X = [24, 272, 520, 768];
      const row2W = 232;
      this.drawButton(
        'set_snap',
        row2X[0],
        contentY + 86,
        row2W,
        44,
        snap.vrConfig.snapTurn ? 'Turn: 30° Snap' : 'Turn: Smooth',
        snap.vrConfig.snapTurn,
        '#f59e0b',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, snapTurn: !snap.vrConfig.snapTurn })
      );
      this.drawButton(
        'set_vignette',
        row2X[1],
        contentY + 86,
        row2W,
        44,
        `Comfort Vignette: ${snap.vrConfig.comfortVignette ? 'ON' : 'OFF'}`,
        snap.vrConfig.comfortVignette,
        '#10b981',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, comfortVignette: !snap.vrConfig.comfortVignette })
      );
      this.drawButton(
        'set_audio',
        row2X[2],
        contentY + 86,
        row2W,
        44,
        `Audio: ${snap.vrConfig.audioEnabled ? 'ON' : 'OFF'}`,
        snap.vrConfig.audioEnabled,
        '#38bdf8',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, audioEnabled: !snap.vrConfig.audioEnabled })
      );
      this.drawButton(
        'set_full_experience',
        row2X[3],
        contentY + 86,
        row2W,
        44,
        `Full Experience: ${fullExperience ? 'ON' : 'OFF'}`,
        fullExperience,
        '#f97316',
        () => cb.onChangeVrConfig({
          ...snap.vrConfig,
          comfortVignette: fullExperience,
          snapTurn: fullExperience,
        })
      );

      this.drawSlider(
        'set_turnspd',
        24,
        contentY + 148,
        976,
        62,
        'Turn Speed',
        `${snap.vrConfig.turnSpeed.toFixed(2)}x`,
        snap.vrConfig.turnSpeed,
        0.5,
        2.5,
        '#f59e0b',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, turnSpeed: val })
      );
      this.drawSlider(
        'set_foveation',
        24,
        contentY + 226,
        476,
        62,
        'Edge Sharpness',
        `${Math.round((1 - snap.vrConfig.foveationLevel) * 100)}%`,
        1 - snap.vrConfig.foveationLevel,
        0,
        1,
        '#38bdf8',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, foveationLevel: 1 - val })
      );
      this.drawSlider(
        'set_xrscale',
        524,
        contentY + 226,
        476,
        62,
        'Headset Resolution (next VR start)',
        `${Math.round(snap.vrConfig.xrFramebufferScale * 100)}%`,
        snap.vrConfig.xrFramebufferScale,
        0.7,
        1.3,
        '#f59e0b',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, xrFramebufferScale: val })
      );
    } else if (this.activeTab === 'spawner') {
      const title = (text: string, y: number, color: string) => { ctx.fillStyle = color; ctx.font = '700 17px sans-serif'; ctx.fillText(text, 24, contentY + y); };
      title('Put something in front of you, to throw about with god powers', 18, '#fb923c');
      const spawns: Array<{ id: SandboxSpawnPreset; label: string; accent: string }> = [
        { id: 'human', label: 'Human', accent: '#10b981' },
        { id: 'tree', label: 'Tree', accent: '#22c55e' },
        { id: 'car', label: 'Car', accent: '#38bdf8' },
        { id: 'helicopter', label: 'Helicopter', accent: '#0ea5e9' },
        { id: 'meteor', label: 'Meteorite', accent: '#f59e0b' },
        { id: 'planet', label: 'Planet', accent: '#a78bfa' },
      ];
      spawns.forEach((sp, i) => this.drawButton(`spawn_${sp.id}`, 24 + i * 164, contentY + 28, 156, 42, sp.label, false, sp.accent, () => { cb.onSpawnPreset(sp.id); this.close(); }));

      title(this.refused ?? 'Get in and drive: A gets out, or into any car on the street', 98, this.refused ? '#fca5a5' : '#7dd3fc');
      VEHICLE_KINDS.forEach((kind, i) => this.drawButton(`drive_${kind}`, 24 + (i % 5) * 197, contentY + 108 + Math.floor(i / 5) * 48, 188, 42, MAKES[kind].label, false, '#38bdf8', () => {
        this.refused = cb.onDrive(kind);
        if (this.refused) this.markDirty(); else this.close();
      }));

      title('Hold it: grip picks up and lets go, trigger uses it', 226, '#fcd34d');
      ITEM_KINDS.forEach((kind, i) => this.drawButton(`item_${kind}`, 24 + (i % 6) * 164, contentY + 236 + Math.floor(i / 6) * 48, 156, 42, ITEMS[kind].label, false, '#fcd34d', () => { cb.onItem(kind); this.close(); }));

      this.drawButton(
        'spawner_rebuild',
        680,
        contentY + 332,
        320,
        42,
        'Reset / Rebuild City',
        false,
        '#10b981',
        () => {
          cb.onRebuildWorld();
          this.close();
        }
      );
    }

    // Footer Controller Hint
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(8, CANVAS_H - 48, CANVAS_W - 16, 40);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 15px sans-serif';
    ctx.fillText(
      snap.gameMode === 'god-mode'
        ? 'GOD MODE VR: Grip grabs & throws · Thumbstick steers · Trigger uses power · Spawner creates physics objects · Wrist Menu opens controls'
        : 'VR Controls: Trigger clicks/drags sliders · Left X/Y or Wrist Badge toggles Menu · Right Trigger flies · Ascend forever into Space',
      24,
      CANVAS_H - 22
    );

    // Subtle pointer cursor ring on canvas
    if (this.lastHoverUv) {
      const cx = this.lastHoverUv.x * CANVAS_W;
      const cy = (1 - this.lastHoverUv.y) * CANVAS_H;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    this.texture.needsUpdate = true;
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
        y += 22; n++; line = '';
      }
    };
    let y = top;
    if (active) {
      ctx.fillStyle = '#2a1f0a';
      ctx.fillRect(18, y, 988, 148);
      say(`${active.title}${active.progress ? `  ·  ${active.progress[0]} of ${active.progress[1]}` : ''}`, 34, y + 30, 760, 1, '#fde68a', '700 21px sans-serif');
      say(active.objective ?? active.summary, 34, y + 58, 760, 2, '#f8fafc', '500 18px sans-serif');
      this.drawButton('quest_drop', 836, y + 14, 154, 44, 'Set aside', false, '#ef4444', () => onQuest('drop', active.id));
      active.choices?.slice(0, 3).forEach((c, i) => this.drawButton(`quest_pick_${c.id}`, 34 + i * 320, y + 96, 308, 42, c.label, false, '#f59e0b', () => onQuest('choose', c.id)));
      y += 160;
    }
    const fit = active ? 2 : 4, pages = Math.max(1, Math.ceil(rest.length / fit));
    this.questPage %= pages;
    for (const q of rest.slice(this.questPage * fit, (this.questPage + 1) * fit)) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(18, y, 988, 78);
      say(q.title, 34, y + 26, 760, 1, q.state === 'locked' ? '#64748b' : '#f8fafc', '700 19px sans-serif');
      say(q.summary, 34, y + 49, 780, 2, q.state === 'locked' ? '#475569' : '#cbd5e1', '400 16px sans-serif');
      if (q.state === 'open') this.drawButton(`quest_${q.id}`, 846, y + 16, 144, 46, q.verb ?? 'Start', true, '#f59e0b', () => onQuest('start', q.id));
      else say(q.state === 'done' ? q.verb ?? 'Done' : 'Not yet', 850, y + 46, 150, 1, q.state === 'done' ? '#6ee7b7' : '#64748b', '600 18px sans-serif');
      y += 84;
    }
    if (pages > 1) this.drawButton('quest_page', 402, 536, 220, 44, `More (${this.questPage + 1} of ${pages})`, false, '#38bdf8', () => { this.questPage++; });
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

    ctx.fillStyle = active ? accent : hovered ? '#1e293b' : '#11192c';
    ctx.strokeStyle = active ? '#ffffff' : hovered ? accent : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = hovered ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = active ? '#070b14' : '#f1f5f9';
    ctx.font = active ? '700 18px sans-serif' : '600 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w * 0.5, y + h * 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    this.regions.push({ id, x, y, w, h, kind: 'button', onClick });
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
    accent: string,
    onSlide: (val: number) => void
  ): void {
    const ctx = this.ctx;
    const hovered = this.hoveredId === id || this.activeSliderRegionId === id;

    ctx.fillStyle = hovered ? '#152036' : '#0f172a';
    ctx.strokeStyle = hovered ? accent : 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 17px sans-serif';
    ctx.fillText(label, x + 14, y + 24);
    ctx.fillStyle = accent;
    ctx.font = '700 18px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(valueText, x + w - 14, y + 24);
    ctx.textAlign = 'left';

    const trackX = x + 14;
    const trackY = y + 40;
    const trackW = w - 28;
    const t = THREE.MathUtils.clamp((value - min) / Math.max(0.0001, max - min), 0, 1);

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(trackX, trackY, trackW, 10, 5);
    ctx.fill();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(trackX, trackY, Math.max(8, trackW * t), 10, 5);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(trackX + trackW * t, trackY + 5, 9, 0, Math.PI * 2);
    ctx.fill();

    this.regions.push({ id, x: trackX - 10, y, w: trackW + 20, h, kind: 'slider', min, max, onSlide });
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

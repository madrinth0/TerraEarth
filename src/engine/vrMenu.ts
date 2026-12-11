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
  GodPowerMode,
  GoreLevel,
  PerformanceProfile,
  PlanetId,
  SandboxSpawnPreset,
  ShaderEnhancementConfig,
  TimeOfDayPreset,
  VrPerformanceConfig,
  WeatherPreset,
  WorldDisasterKind,
} from '../types';
import { TIME_OF_DAY_PRESETS } from './atmosphere';

type VrMenuTab = 'controls' | 'cosmos' | 'shader' | 'atmosphere' | 'settings' | 'experimental' | 'spawner';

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
  alienCivilizationName?: string | null;
}

export interface VrMenuCallbacks {
  onSelectDestination: (dest: DestinationConfig) => void;
  onChangeGameMode: (mode: GameMode) => void;
  onChangeGodConfig: (next: GodModeConfig) => void;
  onRebuildWorld: () => void;
  onSpawnPreset: (preset: SandboxSpawnPreset) => void;
  onTriggerDisaster: (disaster: WorldDisasterKind) => void;
  onFlyToDoor: (type: Exclude<ActiveInterior, 'none'>) => void;
  onExitInterior: () => void;
  onSelectFloor: (floor: number) => void;
  onJumpCosmicRealm: (realm: CosmicRealm) => void;
  onLandPlanet: (planet: Exclude<PlanetId, 'earth' | 'procedural'>) => void;
  onReturnEarth: () => void;
  onChangeShaderConfig: (next: ShaderEnhancementConfig) => void;
  onChangeAtmosphereConfig: (next: AtmosphereConfig) => void;
  onChangeVrConfig: (next: VrPerformanceConfig) => void;
  onDumpPerfTelemetry: () => void;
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
const PANEL_W = 1.38;
const PANEL_H = 0.86;

/**
 * Full Interactive 3D In-VR Control Menu mirroring 100% of the Pre-VR Interactive UI!
 * Open/close anytime inside Quest 3 VR (Left X/Y button, Left Grip, or click Wrist Menu badge)
 * and interact with laser-pointer raycasting + trigger clicks/slider drags.
 */
export class VrInteractiveMenu {
  public readonly group: THREE.Group;
  public readonly panelMesh: THREE.Mesh;
  public isOpen = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private hitDot: THREE.Mesh;
  private activeTab: VrMenuTab = 'controls';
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
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;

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
      const worldTarget = this._camPos.clone().addScaledVector(this._camDir, 1.48);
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
      this._raycaster.far = 6.0;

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
    ctx.fillText('TerraFlight VR · Interactive Control Deck', 26, 48);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '500 18px sans-serif';
    ctx.fillText(`${snap.destination.name} · ${snap.biomeName}`, 525, 48);

    // Close button top-right
    this.drawButton('close_vr_menu', CANVAS_W - 122, 18, 100, 44, 'Close', false, '#ef4444', () => {
      this.close();
    });

    // 7 Main Tabs matching the Desktop Control Dock + Live Sandbox Spawner & Disasters
    const tabs: Array<{ id: VrMenuTab; label: string; accent: string }> = [
      { id: 'controls', label: '1. World', accent: '#f59e0b' },
      { id: 'spawner', label: '2. Spawn', accent: '#ef4444' },
      { id: 'cosmos', label: '3. Cosmos', accent: '#f59e0b' },
      { id: 'shader', label: '4. Shaders', accent: '#f59e0b' },
      { id: 'atmosphere', label: '5. Sky', accent: '#f59e0b' },
      { id: 'settings', label: '6. Settings', accent: '#38bdf8' },
      { id: 'experimental', label: '7. Lab', accent: '#e879f9' },
    ];
    tabs.forEach((t, idx) => {
      const tx = 18 + idx * 142;
      this.drawButton(
        `tab_${t.id}`,
        tx,
        88,
        136,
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
        // Dedicated God Mode Controls Panel (8 Iconic Powers in a clean 4x2 grid)
        const gy = contentY + 54;
        ctx.fillStyle = '#f87171';
        ctx.font = '700 15px sans-serif';
        ctx.fillText('GOD POWERS (Trigger fires · Grips grab/throw · Thumbstick Y reels):', 24, gy + 12);

        const powers: Array<{ id: GodPowerMode; label: string }> = [
          { id: 'grab-throw', label: '1. Grab & Throw' },
          { id: 'meteor', label: '2. Meteor Strike' },
          { id: 'lightning', label: '3. Lightning' },
          { id: 'gravity-well', label: '4. Gravity Well' },
          { id: 'shockwave', label: '5. Shockwave' },
          { id: 'tornado', label: '6. EF5 Tornado' },
          { id: 'laser-beam', label: '7. Heat Laser' },
          { id: 'freeze-ray', label: '8. Freeze Ray' },
        ];
        powers.forEach((p, idx) => {
          const col = idx % 4;
          const row = Math.floor(idx / 4);
          this.drawButton(
            `god_pow_${p.id}`,
            24 + col * 246,
            gy + 20 + row * 40,
            234,
            34,
            p.label,
            snap.godConfig.power === p.id,
            p.id === 'freeze-ray' ? '#38bdf8' : p.id === 'tornado' ? '#a855f7' : '#ef4444',
            () => cb.onChangeGodConfig({ ...snap.godConfig, power: p.id })
          );
        });

        // Row 2: Slow-Mo Time Scale + Throw Force + Movement Speed
        this.drawSlider(
          'god_timescale',
          24,
          gy + 104,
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
          gy + 104,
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
          gy + 104,
          320,
          48,
          'Flight Speed',
          `${snap.vrConfig.speedMultiplier.toFixed(1)}x`,
          snap.vrConfig.speedMultiplier,
          0.15,
          snap.vrConfig.experimentalHyperSpeed ? 80 : 25,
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
            gy + 158,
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
          gy + 158,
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
          gy + 158,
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
          gy + 158,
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
          gy + 224
        );
        this.drawButton('dest_prev', 782, gy + 202, 102, 32, '< Prev', false, '#38bdf8', () => {
          this.destPage = (this.destPage - 1 + totalPages) % totalPages;
        });
        this.drawButton('dest_next', 896, gy + 202, 104, 32, 'Next >', false, '#38bdf8', () => {
          this.destPage = (this.destPage + 1) % totalPages;
        });

        pageItems.forEach((d, idx) => {
          const colIdx = idx % 4;
          const rowIdx = Math.floor(idx / 4);
          const bx = 24 + colIdx * 246;
          const by = gy + 242 + rowIdx * 52;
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
          snap.vrConfig.experimentalHyperSpeed ? 'Movement Speed (Hyper-Speed 80x Unlocked)' : 'Movement Speed',
          `${snap.vrConfig.speedMultiplier.toFixed(1)}x`,
          snap.vrConfig.speedMultiplier,
          0.15,
          snap.vrConfig.experimentalHyperSpeed ? 80 : 25,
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
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 19px sans-serif';
      ctx.fillText('Ascend continuously straight into Space, Galaxies & Infinite Hyper-Cosmos — or warp directly:', 24, contentY + 24);

      const realms: Array<{ id: CosmicRealm; label: string }> = [
        { id: 'city', label: 'Earth Surface' },
        { id: 'ocean', label: 'Open Ocean' },
        { id: 'orbit', label: 'Low Earth Orbit' },
        { id: 'planets', label: 'Solar System' },
        { id: 'galaxies', label: 'Spiral Galaxies' },
        { id: 'multiverse', label: 'Multiverse Web' },
        { id: 'hypercosmos', label: 'Infinite Hyper-Cosmos' },
      ];
      realms.forEach((r, idx) => {
        const bx = 24 + (idx % 4) * 246;
        const by = contentY + 46 + Math.floor(idx / 4) * 62;
        this.drawButton(
          `realm_${r.id}`,
          bx,
          by,
          234,
          50,
          r.label,
          snap.realm === r.id && snap.landedPlanet === 'earth',
          '#f59e0b',
          () => {
            cb.onJumpCosmicRealm(r.id);
            this.close();
          }
        );
      });

      ctx.fillStyle = '#34d399';
      ctx.font = '600 19px sans-serif';
      ctx.fillText('Landable Alien Worlds (or fly directly into any planet in Solar System space):', 24, contentY + 206);

      const planets: Array<{ id: Exclude<PlanetId, 'earth' | 'procedural'>; label: string }> = [
        { id: 'moon', label: 'The Moon (0.16g)' },
        { id: 'mars', label: 'Mars (Red Canyon)' },
        { id: 'europa', label: 'Europa (Ice Spires)' },
        { id: 'titan', label: 'Titan (Saturn Rings)' },
        { id: 'kepler', label: 'Kepler-442b (Emerald)' },
      ];
      planets.forEach((p, idx) => {
        const bx = 24 + idx * 196;
        this.drawButton(
          `planet_${p.id}`,
          bx,
          contentY + 226,
          188,
          56,
          p.label,
          snap.landedPlanet === p.id,
          '#10b981',
          () => {
            cb.onLandPlanet(p.id);
            this.close();
          }
        );
      });

      if (snap.landedPlanet !== 'earth') {
        this.drawButton('return_earth', 24, contentY + 312, 260, 52, 'Return to Earth', false, '#f59e0b', () => {
          cb.onReturnEarth();
          this.close();
        });
        if (snap.alienCivilizationName) {
          ctx.fillStyle = '#062636';
          ctx.fillRect(306, contentY + 312, 694, 52);
          ctx.strokeStyle = '#22d3ee';
          ctx.lineWidth = 2;
          ctx.strokeRect(306, contentY + 312, 694, 52);
          ctx.fillStyle = '#67e8f9';
          ctx.font = '700 18px sans-serif';
          ctx.fillText(`RARE DISCOVERY: ${snap.alienCivilizationName} · Bio-Citadel & Craft Active`, 324, contentY + 344);
        }
      }
    } else if (this.activeTab === 'shader') {
      this.drawButton(
        'shader_toggle',
        24,
        contentY,
        248,
        48,
        snap.shaderConfig.enabled ? 'Photogrammetry: ON' : 'Shader: OFF',
        snap.shaderConfig.enabled,
        '#f59e0b',
        () => cb.onChangeShaderConfig({ ...snap.shaderConfig, enabled: !snap.shaderConfig.enabled })
      );
      this.drawButton(
        'shader_split',
        286,
        contentY,
        214,
        48,
        snap.shaderConfig.splitCompare ? 'A/B Split: ON' : 'A/B Split',
        snap.shaderConfig.splitCompare,
        '#38bdf8',
        () =>
          cb.onChangeShaderConfig({
            ...snap.shaderConfig,
            enabled: true,
            splitCompare: !snap.shaderConfig.splitCompare,
          })
      );
      this.drawButton('sh_pre_fps', 514, contentY, 154, 48, 'Quest 3 FPS', false, '#10b981', () =>
        cb.onChangeShaderConfig({
          ...snap.shaderConfig,
          enabled: true,
          parallaxDepth: 0.45,
          facadeRelief: 0.52,
          glassReflectivity: 0.65,
          microDetailBlend: 0.65,
          windowGlow: 0.72,
          sharpenPhotogrammetry: 0.55,
        })
      );
      this.drawButton('sh_pre_pro', 680, contentY, 154, 48, 'Photo Pro', false, '#38bdf8', () =>
        cb.onChangeShaderConfig({
          ...snap.shaderConfig,
          enabled: true,
          parallaxDepth: 0.78,
          facadeRelief: 0.76,
          glassReflectivity: 0.84,
          microDetailBlend: 0.88,
          windowGlow: 0.82,
          sharpenPhotogrammetry: 0.78,
        })
      );
      this.drawButton('sh_pre_ultra', 846, contentY, 154, 48, 'Ultra Max', false, '#f59e0b', () =>
        cb.onChangeShaderConfig({
          ...snap.shaderConfig,
          enabled: true,
          parallaxDepth: 1.0,
          facadeRelief: 1.0,
          glassReflectivity: 1.0,
          microDetailBlend: 1.0,
          windowGlow: 0.95,
          sharpenPhotogrammetry: 1.0,
        })
      );

      const sliders: Array<{ key: keyof ShaderEnhancementConfig; label: string; value: number }> = [
        { key: 'parallaxDepth', label: 'Interior Parallax Depth', value: snap.shaderConfig.parallaxDepth },
        { key: 'facadeRelief', label: 'Facade Micro-Relief', value: snap.shaderConfig.facadeRelief },
        { key: 'glassReflectivity', label: 'Glass Reflectivity', value: snap.shaderConfig.glassReflectivity },
        { key: 'microDetailBlend', label: 'Facade Material Blend', value: snap.shaderConfig.microDetailBlend },
        { key: 'windowGlow', label: 'Interior Room Glow', value: snap.shaderConfig.windowGlow },
        { key: 'sharpenPhotogrammetry', label: 'Photogrammetry Detail', value: snap.shaderConfig.sharpenPhotogrammetry },
      ];
      sliders.forEach((s, idx) => {
        const colIdx = idx % 2;
        const rowIdx = Math.floor(idx / 2);
        const sx = 24 + colIdx * 498;
        const sy = contentY + 62 + rowIdx * 72;
        this.drawSlider(
          `sh_${s.key}`,
          sx,
          sy,
          476,
          56,
          s.label,
          `${Math.round(s.value * 100)}%`,
          s.value,
          0,
          1,
          '#f59e0b',
          (val) => cb.onChangeShaderConfig({ ...snap.shaderConfig, [s.key]: val })
        );
      });

      // Quest 3 Graphics Pass A/B Toggle Row (4x2 grid below sliders)
      const abToggles: Array<{
        key:
          | 'skyPmremEnabled'
          | 'contactAoEnabled'
          | 'blobShadowsEnabled'
          | 'worldGrimeEnabled'
          | 'normalRoughnessEnabled'
          | 'instanceVariationEnabled'
          | 'horizonHazeEnabled'
          | 'crispFacadesEnabled';
        label: string;
      }> = [
        { key: 'skyPmremEnabled', label: 'Sky IBL' },
        { key: 'contactAoEnabled', label: 'Contact AO' },
        { key: 'blobShadowsEnabled', label: 'Blob Shad' },
        { key: 'worldGrimeEnabled', label: 'Grime/Mac' },
        { key: 'normalRoughnessEnabled', label: 'Norm/Rgh' },
        { key: 'instanceVariationEnabled', label: 'Inst Tint' },
        { key: 'horizonHazeEnabled', label: 'Haze Band' },
        { key: 'crispFacadesEnabled', label: 'Crisp Win' },
      ];
      abToggles.forEach((t, idx) => {
        const colIdx = idx % 4;
        const rowIdx = Math.floor(idx / 4);
        const active = Boolean(snap.shaderConfig[t.key]);
        this.drawButton(
          `sh_ab_${t.key}`,
          24 + colIdx * 246,
          contentY + 286 + rowIdx * 48,
          236,
          40,
          `${t.label}: ${active ? 'ON' : 'OFF'}`,
          active,
          '#22d3ee',
          () => cb.onChangeShaderConfig({ ...snap.shaderConfig, [t.key]: !active })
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
        snap.atmosphereConfig.dynamicExposure,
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
      // TAB 5: SETTINGS (Controls, Controller vs Head Fly, Turn Speed, People Density, Gravity, Time Rate)
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 17px sans-serif';
      ctx.fillText('VR Controls & Steering:', 24, contentY + 18);

      const schemes: Array<{ id: ControlScheme; label: string }> = [
        { id: 'standard', label: 'Standard' },
        { id: 'left-handed', label: 'Left-Handed' },
        { id: 'stick-only', label: 'Stick-Only' },
      ];
      schemes.forEach((s, idx) => {
        this.drawButton(
          `set_scheme_${s.id}`,
          24 + idx * 164,
          contentY + 28,
          156,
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

      // Row 2: Turn Mode, Invert Pitch, Comfort Vignette, Audio
      this.drawButton(
        'set_snap',
        24,
        contentY + 86,
        235,
        44,
        snap.vrConfig.snapTurn ? 'Turn: 30° Snap' : 'Turn: Smooth',
        snap.vrConfig.snapTurn,
        '#f59e0b',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, snapTurn: !snap.vrConfig.snapTurn })
      );
      this.drawButton(
        'set_invert',
        271,
        contentY + 86,
        235,
        44,
        `Invert Pitch: ${snap.vrConfig.invertPitch ? 'ON' : 'OFF'}`,
        snap.vrConfig.invertPitch,
        '#38bdf8',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, invertPitch: !snap.vrConfig.invertPitch })
      );
      this.drawButton(
        'set_vignette',
        518,
        contentY + 86,
        235,
        44,
        `Vignette: ${snap.vrConfig.comfortVignette ? 'ON' : 'OFF'}`,
        snap.vrConfig.comfortVignette,
        '#10b981',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, comfortVignette: !snap.vrConfig.comfortVignette })
      );
      this.drawButton(
        'set_audio',
        765,
        contentY + 86,
        235,
        44,
        `Audio: ${snap.vrConfig.audioEnabled ? 'ON' : 'OFF'}`,
        snap.vrConfig.audioEnabled,
        '#38bdf8',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, audioEnabled: !snap.vrConfig.audioEnabled })
      );

      // Row 3: Sliders — Turn Speed & People Density
      this.drawSlider(
        'set_turnspd',
        24,
        contentY + 148,
        476,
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
        'set_people',
        524,
        contentY + 148,
        476,
        62,
        'People Density',
        `${Math.round(snap.vrConfig.peopleDensity * 100)}%`,
        snap.vrConfig.peopleDensity,
        0,
        2.0,
        '#38bdf8',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, peopleDensity: val })
      );

      // Row 4: Sliders — World Gravity & Time Progression Rate
      this.drawSlider(
        'set_gravity',
        24,
        contentY + 226,
        476,
        62,
        'World Gravity',
        snap.vrConfig.gravityScale <= 0.02 ? 'Zero-G' : `${snap.vrConfig.gravityScale.toFixed(2)}g`,
        snap.vrConfig.gravityScale,
        0,
        2.5,
        '#10b981',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, gravityScale: val })
      );
      this.drawSlider(
        'set_timerate',
        524,
        contentY + 226,
        476,
        62,
        'Time Progression Rate',
        snap.vrConfig.timeRate < 1 ? 'Paused' : `${Math.round(snap.vrConfig.timeRate)}x`,
        snap.vrConfig.timeRate,
        0,
        300,
        '#f59e0b',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, timeRate: val })
      );

      // Quick Gravity & Time Presets Row
      const gravPresets = [
        { id: 'g0', label: '0g Space', val: 0 },
        { id: 'g16', label: 'Moon 0.16g', val: 0.16 },
        { id: 'g1', label: 'Earth 1g', val: 1.0 },
        { id: 'g25', label: 'Heavy 2.5g', val: 2.5 },
      ];
      gravPresets.forEach((g, idx) => {
        this.drawButton(
          `set_${g.id}`,
          24 + idx * 120,
          contentY + 304,
          112,
          40,
          g.label,
          Math.abs(snap.vrConfig.gravityScale - g.val) < 0.04,
          '#10b981',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, gravityScale: g.val })
        );
      });

      const timePresets = [
        { id: 't0', label: 'Pause Time', val: 0 },
        { id: 't60', label: '60x Cycle', val: 60 },
        { id: 't300', label: '300x Warp', val: 300 },
      ];
      timePresets.forEach((t, idx) => {
        this.drawButton(
          `set_${t.id}`,
          524 + idx * 160,
          contentY + 304,
          152,
          40,
          t.label,
          Math.abs(snap.vrConfig.timeRate - t.val) < 3,
          '#f59e0b',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, timeRate: t.val })
        );
      });

      this.drawButton(
        'set_perf_overlay',
        24,
        contentY + 356,
        142,
        42,
        `Perf: ${snap.vrConfig.showPerfOverlay ? 'ON' : 'OFF'}`,
        snap.vrConfig.showPerfOverlay,
        '#22d3ee',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, showPerfOverlay: !snap.vrConfig.showPerfOverlay })
      );
      this.drawButton(
        'set_perf_dump',
        172,
        contentY + 356,
        118,
        42,
        'Dump Perf',
        false,
        '#a855f7',
        () => cb.onDumpPerfTelemetry()
      );
      const qSteps: Array<'low' | 'medium' | 'high' | 'auto'> = ['auto', 'low', 'medium', 'high'];
      const nextQ = qSteps[(qSteps.indexOf(snap.vrConfig.qualityPreset ?? 'auto') + 1) % qSteps.length];
      this.drawButton(
        'set_qpreset',
        296,
        contentY + 356,
        154,
        42,
        `Qual: ${(snap.vrConfig.qualityPreset ?? 'auto').toUpperCase()}`,
        snap.vrConfig.qualityPreset === 'auto',
        '#10b981',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, qualityPreset: nextQ })
      );
      this.drawButton(
        'set_dynres',
        456,
        contentY + 356,
        146,
        42,
        `DynRes: ${snap.vrConfig.dynamicResolution ? 'ON' : 'OFF'}`,
        snap.vrConfig.dynamicResolution,
        '#f59e0b',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, dynamicResolution: !snap.vrConfig.dynamicResolution })
      );
      const fovSteps = [0.3, 0.6, 1.0];
      const nextFov = fovSteps[(fovSteps.findIndex((v) => Math.abs(v - snap.vrConfig.foveationLevel) < 0.08) + 1) % fovSteps.length];
      this.drawButton(
        'set_foveation',
        608,
        contentY + 356,
        186,
        42,
        `Fov: ${snap.vrConfig.foveationLevel.toFixed(1)} (Cycle)`,
        snap.vrConfig.foveationLevel <= 0.65,
        '#38bdf8',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, foveationLevel: nextFov })
      );
      const scaleSteps = [1.0, 1.15, 1.3];
      const nextScale = scaleSteps[(scaleSteps.findIndex((v) => Math.abs(v - snap.vrConfig.xrFramebufferScale) < 0.05) + 1) % scaleSteps.length];
      this.drawButton(
        'set_xrscale',
        800,
        contentY + 356,
        200,
        42,
        `XR Res: ${snap.vrConfig.xrFramebufferScale.toFixed(2)}x`,
        snap.vrConfig.xrFramebufferScale >= 1.0,
        '#f59e0b',
        () => cb.onChangeVrConfig({ ...snap.vrConfig, xrFramebufferScale: nextScale })
      );
    } else if (this.activeTab === 'experimental') {
      // TAB 6: EXPERIMENTAL LAB
      ctx.fillStyle = '#e879f9';
      ctx.font = '700 18px sans-serif';
      ctx.fillText('Experimental Sandbox Modifiers (Works on Earth & in Outer Space):', 24, contentY + 20);

      this.drawSlider(
        'exp_timescale',
        24,
        contentY + 36,
        476,
        66,
        'Global Time Dilation',
        `${snap.vrConfig.globalTimeScale.toFixed(2)}x`,
        snap.vrConfig.globalTimeScale,
        0.15,
        2.5,
        '#e879f9',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, globalTimeScale: val })
      );
      this.drawSlider(
        'exp_blast',
        524,
        contentY + 36,
        476,
        66,
        'Building Destruction Blast Scale',
        `${snap.vrConfig.experimentalDestructionScale.toFixed(1)}x`,
        snap.vrConfig.experimentalDestructionScale,
        1.0,
        3.0,
        '#ef4444',
        (val) => cb.onChangeVrConfig({ ...snap.vrConfig, experimentalDestructionScale: val })
      );

      this.drawButton(
        'exp_hyper',
        24,
        contentY + 124,
        476,
        58,
        `Hyper-Speed 80x Unlock: ${snap.vrConfig.experimentalHyperSpeed ? 'ON' : 'OFF'}`,
        snap.vrConfig.experimentalHyperSpeed,
        '#e879f9',
        () =>
          cb.onChangeVrConfig({
            ...snap.vrConfig,
            experimentalHyperSpeed: !snap.vrConfig.experimentalHyperSpeed,
          })
      );
      this.drawButton(
        'exp_jump',
        524,
        contentY + 124,
        476,
        58,
        `Super Jump & Low-G Glide: ${snap.vrConfig.experimentalSuperJump ? 'ON' : 'OFF'}`,
        snap.vrConfig.experimentalSuperJump,
        '#38bdf8',
        () =>
          cb.onChangeVrConfig({
            ...snap.vrConfig,
            experimentalSuperJump: !snap.vrConfig.experimentalSuperJump,
          })
      );
      this.drawButton(
        'exp_bouncy',
        24,
        contentY + 200,
        476,
        58,
        `Bouncy Superball Physics: ${snap.vrConfig.experimentalBouncyPhysics ? 'ON' : 'OFF'}`,
        snap.vrConfig.experimentalBouncyPhysics,
        '#10b981',
        () =>
          cb.onChangeVrConfig({
            ...snap.vrConfig,
            experimentalBouncyPhysics: !snap.vrConfig.experimentalBouncyPhysics,
          })
      );
      this.drawButton(
        'exp_wireframe',
        524,
        contentY + 200,
        476,
        58,
        `Wireframe Reality Scanner: ${snap.vrConfig.experimentalWireframe ? 'ON' : 'OFF'}`,
        snap.vrConfig.experimentalWireframe,
        '#22d3ee',
        () =>
          cb.onChangeVrConfig({
            ...snap.vrConfig,
            experimentalWireframe: !snap.vrConfig.experimentalWireframe,
          })
      );

      this.drawButton(
        'exp_reset',
        24,
        contentY + 268,
        976,
        44,
        'Reset All Experimental Modifiers to Default',
        false,
        '#f59e0b',
        () =>
          cb.onChangeVrConfig({
            ...snap.vrConfig,
            globalTimeScale: 1.0,
            experimentalHyperSpeed: false,
            experimentalSuperJump: false,
            experimentalBouncyPhysics: false,
            experimentalDestructionScale: 1.0,
            experimentalWireframe: false,
            speedMultiplier: Math.min(25, snap.vrConfig.speedMultiplier),
          })
      );

      // CPU & GPU Optimisation A/B Toggles (Quest 3 Live Profiling)
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 15px sans-serif';
      ctx.fillText('Quest 3 CPU & GPU Optimisation A/B Toggles (Defaults = ON):', 24, contentY + 332);
      const optToggles: Array<{
        key:
          | 'simLodEnabled'
          | 'agentCapsEnabled'
          | 'spatialHashEnabled'
          | 'timeSliceEnabled'
          | 'cloudLowCost'
          | 'buildingLodEnabled';
        label: string;
      }> = [
        { key: 'simLodEnabled', label: 'Sim LOD' },
        { key: 'agentCapsEnabled', label: 'Agent Caps' },
        { key: 'spatialHashEnabled', label: 'Spatial Hash' },
        { key: 'timeSliceEnabled', label: 'Time-Slice' },
        { key: 'cloudLowCost', label: 'Fast Clouds' },
        { key: 'buildingLodEnabled', label: 'Crowd/Bld LOD' },
      ];
      optToggles.forEach((t, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const active = Boolean(snap.vrConfig[t.key]);
        this.drawButton(
          `opt_ab_${t.key}`,
          24 + col * 330,
          contentY + 340 + row * 44,
          316,
          38,
          `${t.label}: ${active ? 'ON' : 'OFF'}`,
          active,
          '#10b981',
          () => cb.onChangeVrConfig({ ...snap.vrConfig, [t.key]: !active })
        );
      });
    } else if (this.activeTab === 'spawner') {
      ctx.fillStyle = '#fb923c';
      ctx.font = '700 20px sans-serif';
      ctx.fillText('Live Sandbox Spawner (Spawns interactive physics objects right ahead of you):', 24, contentY + 26);

      const spawns: Array<{ id: SandboxSpawnPreset; label: string; accent: string }> = [
        { id: 'car', label: 'Spawn Sports Car', accent: '#38bdf8' },
        { id: 'helicopter', label: 'Spawn Helicopter', accent: '#0ea5e9' },
        { id: 'boulder', label: 'Giant Megaboulder', accent: '#f59e0b' },
        { id: 'crowd', label: 'Crowd Burst (8 People)', accent: '#10b981' },
        { id: 'barrel-stack', label: 'Explosive Barrel Stack', accent: '#ef4444' },
        { id: 'ufo', label: 'Rogue Alien UFO', accent: '#22c55e' },
      ];
      spawns.forEach((sp, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        this.drawButton(
          `spawn_${sp.id}`,
          24 + col * 330,
          contentY + 46 + row * 68,
          316,
          56,
          sp.label,
          false,
          sp.accent,
          () => {
            cb.onSpawnPreset(sp.id);
            this.close();
          }
        );
      });

      ctx.fillStyle = '#f43f5e';
      ctx.font = '700 20px sans-serif';
      ctx.fillText('One-Click World Disasters & Night Sky Spectacles:', 24, contentY + 216);

      const disasters: Array<{ id: WorldDisasterKind; label: string; accent: string }> = [
        { id: 'tornado', label: 'EF5 Supercell Tornado', accent: '#a855f7' },
        { id: 'meteor-shower', label: 'Meteor Shower', accent: '#f97316' },
        { id: 'ufo-invasion', label: 'UFO Invasion (3x)', accent: '#22c55e' },
        { id: 'earthquake', label: 'Mega Earthquake', accent: '#ef4444' },
        { id: 'fireworks', label: 'City Fireworks Show', accent: '#facc15' },
      ];
      disasters.forEach((d, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        this.drawButton(
          `disaster_${d.id}`,
          24 + col * 330,
          contentY + 236 + row * 68,
          316,
          56,
          d.label,
          false,
          d.accent,
          () => {
            cb.onTriggerDisaster(d.id);
            this.close();
          }
        );
      });

      this.drawButton(
        'spawner_rebuild',
        684,
        contentY + 304,
        316,
        56,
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
        ? 'GOD MODE VR: Left/Right Grip grabs & throws · Thumbstick Y reels · Trigger crushes or fires Power · Left X/Y or Wrist Badge toggles Menu'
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

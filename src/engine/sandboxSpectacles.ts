import * as THREE from 'three';
import type { FlightAudioEngine } from './audio';
import { safeMergeGeometries } from './organicGeometry';

const FIREWORK_ROCKET_MAX = 6;
const FIREWORK_SPARK_MAX = 140;
const SHOOTING_STAR_MAX = 4;
const UFO_MAX = 4;
const SPEED_STREAK_MAX = 28;

interface FireworkRocket {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  color: THREE.Color;
}

interface FireworkSpark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size: number;
  color: THREE.Color;
}

interface ShootingStar {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
}

export interface RogueUfo {
  active: boolean;
  group: THREE.Group;
  rimRing: THREE.Mesh;
  beamCone: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hoverAlt: number;
  orbitAngle: number;
  orbitRadius: number;
  centerX: number;
  centerZ: number;
  hp: number;
  abductTimer: number;
  age: number;
}

export interface SpectaclesUpdateContext {
  dt: number;
  elapsed: number;
  playerPos: THREE.Vector3;
  playerForward: THREE.Vector3;
  playerSpeedKmh: number;
  sunElevation: number;
  isSpace: boolean;
  isAlienPlanet: boolean;
  isInside: boolean;
  hubId: string | null;
  getGroundHeightAt: (x: number, z: number) => number;
  onEarthquakePulse?: (x: number, y: number, z: number, intensity: number) => void;
  onUfoAbductPulse?: (x: number, y: number, z: number) => void;
  onUfoDestroyed?: (x: number, y: number, z: number) => void;
  onSonicBoom?: () => void;
}

const AURORA_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vWave;
uniform float uTime;
void main() {
  vUv = uv;
  vec3 pos = position;
  float wave = sin(uv.x * 16.0 + uTime * 0.45) * 42.0 + cos(uv.x * 29.0 - uTime * 0.32) * 24.0;
  pos.z += wave;
  pos.y += sin(uv.x * 9.0 + uTime * 0.25) * 18.0;
  vWave = wave;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const AURORA_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vWave;
uniform float uTime;
uniform float uIntensity;

void main() {
  float horizFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
  float vertFade = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
  float rays = 0.55 + 0.45 * sin(vUv.x * 68.0 + uTime * 0.9 + sin(vUv.x * 13.0 - uTime * 0.4) * 3.0);
  float ribbons = 0.6 + 0.4 * sin(vUv.x * 24.0 - uTime * 0.55 + vUv.y * 4.5);
  vec3 green = vec3(0.14, 0.96, 0.58);
  vec3 cyan = vec3(0.12, 0.78, 0.95);
  vec3 violet = vec3(0.62, 0.24, 0.94);
  vec3 col = mix(green, cyan, smoothstep(0.18, 0.55, vUv.y));
  col = mix(col, violet, smoothstep(0.55, 0.92, vUv.y));
  float alpha = horizFade * vertFade * rays * ribbons * uIntensity * 0.52;
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col * 1.45, alpha);
}
`;

const FIREWORK_PALETTE = [
  '#f43f5e',
  '#f59e0b',
  '#22d3ee',
  '#a855f7',
  '#10b981',
  '#fde047',
  '#fb7185',
  '#38bdf8',
];

function buildUfoSaucerHullGeo(): THREE.BufferGeometry {
  // Sculpted 3-tier beveled flying saucer disc using LatheGeometry
  const pts = [
    new THREE.Vector2(0.01, -1.1),
    new THREE.Vector2(2.4, -0.95),
    new THREE.Vector2(5.4, -0.45),
    new THREE.Vector2(7.6, 0.0),
    new THREE.Vector2(7.8, 0.22),
    new THREE.Vector2(5.6, 0.65),
    new THREE.Vector2(3.1, 1.15),
    new THREE.Vector2(2.8, 1.3),
    new THREE.Vector2(0.01, 1.3),
  ];
  const hull = new THREE.LatheGeometry(pts, 24);
  hull.computeVertexNormals();
  return hull;
}

function buildUfoRimLightsGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = 12;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const bulb = new THREE.SphereGeometry(0.36, 8, 6);
    bulb.translate(Math.cos(a) * 7.25, 0.08, Math.sin(a) * 7.25);
    parts.push(bulb);
  }
  const merged = safeMergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Zero-GC World Spectacles & Interactive Sandbox Events:
 * - Shimmering GLSL Aurora Borealis northern lights curtains at night/twilight
 * - Multi-color city fireworks shows & twilight shooting stars
 * - Interactive Rogue Alien UFO Saucers with abducting tractor beams (destructible!)
 * - Seismic city Earthquake tremor events
 * - Supersonic Mach 1 condensation vapor cone & hypersonic speed-streak lines
 */
export class SandboxSpectaclesSystem {
  public readonly group = new THREE.Group();
  public readonly cameraFxGroup = new THREE.Group();

  private readonly audio: FlightAudioEngine;

  // Aurora Borealis
  private readonly auroraMesh: THREE.Mesh;
  private readonly auroraMat: THREE.ShaderMaterial;

  // Fireworks & Shooting Stars
  private readonly rockets: FireworkRocket[] = [];
  private readonly sparks: FireworkSpark[] = [];
  private readonly stars: ShootingStar[] = [];
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly starInst: THREE.InstancedMesh;
  private sparkCursor = 0;
  private fireworksShowTimer = 0;
  private fireworksBurstAccum = 0;
  private autoNightFireworkTimer = 7.0;
  private shootingStarTimer = 4.0;

  // Rogue UFO Saucers
  private readonly ufos: RogueUfo[] = [];

  // Earthquake & Meteor Shower active timers
  private earthquakeTimer = 0;
  private earthquakePulseAccum = 0;
  private meteorShowerTimer = 0;
  private meteorShowerAccum = 0;

  // Supersonic Vapor Cone + Speed Streaks (attached to flightRig/camera)
  private readonly vaporConeMesh: THREE.Mesh;
  private readonly vaporConeMat: THREE.MeshBasicMaterial;
  private readonly streakInst: THREE.InstancedMesh;
  private readonly streakOffsets: Float32Array;
  private wasSupersonic = false;
  private vaporConeAlpha = 0;

  // Pre-allocated zero-GC scratch helpers
  private readonly _dummy = new THREE.Object3D();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _tmpColor = new THREE.Color();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _zAxis = new THREE.Vector3(0, 0, 1);
  private readonly _dir = new THREE.Vector3();

  constructor(audio: FlightAudioEngine) {
    this.audio = audio;
    this.group.name = 'SandboxSpectaclesGroup';
    this.cameraFxGroup.name = 'SupersonicCameraFxGroup';

    // 1. Aurora Borealis curved curtain ribbon high in the sky
    const auroraGeo = new THREE.PlaneGeometry(2800, 440, 48, 8);
    const posAttr = auroraGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const t = x / 1400; // -1..1
      posAttr.setZ(i, -Math.cos(t * 1.15) * 950 + 380);
    }
    auroraGeo.computeVertexNormals();
    this.auroraMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      },
      vertexShader: AURORA_VERTEX,
      fragmentShader: AURORA_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.auroraMesh = new THREE.Mesh(auroraGeo, this.auroraMat);
    this.auroraMesh.frustumCulled = false;
    this.auroraMesh.renderOrder = 2;
    this.group.add(this.auroraMesh);

    // 2. Fireworks spark pool (single draw call)
    const sparkGeo = new THREE.OctahedronGeometry(0.65, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, FIREWORK_SPARK_MAX);
    this.sparkInst.frustumCulled = false;
    for (let i = 0; i < FIREWORK_SPARK_MAX; i++) {
      this.sparkInst.setMatrixAt(i, this._zeroMat);
      this.sparkInst.setColorAt(i, this._tmpColor.set('#ffffff'));
      this.sparks.push({
        active: false,
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1,
        size: 1,
        color: new THREE.Color('#ffffff'),
      });
    }
    for (let i = 0; i < FIREWORK_ROCKET_MAX; i++) {
      this.rockets.push({
        active: false,
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        fuse: 0,
        color: new THREE.Color('#f59e0b'),
      });
    }
    this.group.add(this.sparkInst);

    // 3. Shooting Stars pool (single draw call)
    const starGeo = new THREE.CylinderGeometry(0.18, 0.02, 46, 5);
    starGeo.rotateX(Math.PI / 2);
    const starMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.starInst = new THREE.InstancedMesh(starGeo, starMat, SHOOTING_STAR_MAX);
    this.starInst.frustumCulled = false;
    for (let i = 0; i < SHOOTING_STAR_MAX; i++) {
      this.starInst.setMatrixAt(i, this._zeroMat);
      this.stars.push({
        active: false,
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 1.4,
      });
    }
    this.group.add(this.starInst);

    // 4. Sculpted Multi-Part Rogue UFO Saucers pool (4 saucers, zero runtime allocation)
    const ufoHullGeo = buildUfoSaucerHullGeo();
    const ufoRimGeo = buildUfoRimLightsGeo();
    const ufoDomeGeo = new THREE.SphereGeometry(2.9, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const ufoBeamGeo = new THREE.CylinderGeometry(1.4, 9.8, 52, 16, 1, true);
    ufoBeamGeo.translate(0, -26.5, 0);

    const ufoHullMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.88,
      roughness: 0.22,
    });
    const ufoDomeMat = new THREE.MeshPhysicalMaterial({
      color: '#34d399',
      emissive: '#059669',
      emissiveIntensity: 0.7,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.82,
      clearcoat: 1.0,
    });
    const ufoRimMat = new THREE.MeshBasicMaterial({
      color: '#4ade80',
      toneMapped: false,
    });
    const ufoBeamMat = new THREE.MeshBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (let i = 0; i < UFO_MAX; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const hull = new THREE.Mesh(ufoHullGeo, ufoHullMat);
      const dome = new THREE.Mesh(ufoDomeGeo, ufoDomeMat);
      dome.position.y = 0.85;
      const rim = new THREE.Mesh(ufoRimGeo, ufoRimMat);
      const beam = new THREE.Mesh(ufoBeamGeo, ufoBeamMat);
      g.add(hull, dome, rim, beam);
      this.group.add(g);

      this.ufos.push({
        active: false,
        group: g,
        rimRing: rim,
        beamCone: beam,
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        hoverAlt: 44,
        orbitAngle: i * 1.6,
        orbitRadius: 68 + i * 24,
        centerX: 0,
        centerZ: 0,
        hp: 100,
        abductTimer: 0,
        age: 0,
      });
    }

    // 5. Sleek Silent High-Speed Aerodynamic Shimmer & Slipstream Wind Streaks (ZERO loud bangs!)
    const coneGeo = new THREE.ConeGeometry(2.9, 4.6, 18, 1, true);
    coneGeo.rotateX(-Math.PI / 2);
    this.vaporConeMat = new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.vaporConeMesh = new THREE.Mesh(coneGeo, this.vaporConeMat);
    this.vaporConeMesh.position.set(0, -0.15, -3.8);
    this.vaporConeMesh.visible = false;
    this.cameraFxGroup.add(this.vaporConeMesh);

    const streakGeo = new THREE.CylinderGeometry(0.008, 0.002, 2.7, 4);
    streakGeo.rotateX(Math.PI / 2);
    const streakMat = new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.streakInst = new THREE.InstancedMesh(streakGeo, streakMat, SPEED_STREAK_MAX);
    this.streakInst.frustumCulled = false;
    this.streakInst.visible = false;
    this.streakOffsets = new Float32Array(SPEED_STREAK_MAX * 3);
    for (let i = 0; i < SPEED_STREAK_MAX; i++) {
      const a = (i / SPEED_STREAK_MAX) * Math.PI * 2 + Math.random() * 0.28;
      // Wide outer periphery (r = 3.8..7.2) so planets, Earth, and forward sightline remain completely unobstructed!
      const r = 3.8 + Math.random() * 3.4;
      this.streakOffsets[i * 3] = Math.cos(a) * r;
      this.streakOffsets[i * 3 + 1] = Math.sin(a) * r;
      this.streakOffsets[i * 3 + 2] = -Math.random() * 24;
      this.streakInst.setMatrixAt(i, this._zeroMat);
    }
    this.cameraFxGroup.add(this.streakInst);
  }

  public spawnFireworkShow(durationSec = 14): void {
    this.fireworksShowTimer = Math.max(this.fireworksShowTimer, durationSec);
    this.fireworksBurstAccum = 0.4;
  }

  public launchFireworkAt(x: number, groundY: number, z: number): void {
    for (let i = 0; i < FIREWORK_ROCKET_MAX; i++) {
      const r = this.rockets[i];
      if (!r.active) {
        r.active = true;
        r.x = x;
        r.y = groundY + 4;
        r.z = z;
        r.vx = (Math.random() - 0.5) * 18;
        r.vy = 62 + Math.random() * 34;
        r.vz = (Math.random() - 0.5) * 18;
        r.fuse = 1.15 + Math.random() * 0.55;
        r.color.set(FIREWORK_PALETTE[Math.floor(Math.random() * FIREWORK_PALETTE.length)]);
        return;
      }
    }
  }

  public spawnUfo(centerX: number, groundY: number, centerZ: number, count = 1): number {
    let spawned = 0;
    for (let i = 0; i < UFO_MAX && spawned < count; i++) {
      const u = this.ufos[i];
      if (!u.active) {
        u.active = true;
        u.centerX = centerX;
        u.centerZ = centerZ;
        u.orbitAngle = Math.random() * Math.PI * 2;
        u.orbitRadius = 35 + Math.random() * 75;
        u.hoverAlt = groundY + 42 + Math.random() * 28;
        u.x = centerX + Math.cos(u.orbitAngle) * u.orbitRadius;
        u.y = u.hoverAlt + 70; // descends smoothly from upper sky
        u.z = centerZ + Math.sin(u.orbitAngle) * u.orbitRadius;
        u.hp = 100;
        u.age = 0;
        u.abductTimer = 1.0;
        u.group.visible = true;
        u.group.position.set(u.x, u.y, u.z);
        spawned++;
      }
    }
    if (spawned > 0) {
      this.audio.playUfoWarble();
    }
    return spawned;
  }

  public triggerEarthquake(durationSec = 8.5): void {
    this.earthquakeTimer = Math.max(this.earthquakeTimer, durationSec);
    this.earthquakePulseAccum = 0.2;
    this.audio.playShockwaveSlam();
  }

  public triggerMeteorShower(durationSec = 10.0): void {
    this.meteorShowerTimer = Math.max(this.meteorShowerTimer, durationSec);
    this.meteorShowerAccum = 0.25;
  }

  public consumeMeteorShowerTick(dt: number): boolean {
    if (this.meteorShowerTimer <= 0) return false;
    this.meteorShowerTimer = Math.max(0, this.meteorShowerTimer - dt);
    this.meteorShowerAccum -= dt;
    if (this.meteorShowerAccum <= 0) {
      this.meteorShowerAccum = 0.42 + Math.random() * 0.35;
      return true;
    }
    return false;
  }

  public damageUfoNear(
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    onDestroyed?: (ux: number, uy: number, uz: number) => void
  ): boolean {
    let hitAny = false;
    const hitR = radius + 8.5;
    const hitRSq = hitR * hitR;
    for (let i = 0; i < UFO_MAX; i++) {
      const u = this.ufos[i];
      if (!u.active) continue;
      const dx = u.x - x;
      const dy = u.y - y;
      const dz = u.z - z;
      if (dx * dx + dy * dy + dz * dz <= hitRSq) {
        hitAny = true;
        u.hp -= damage;
        if (u.hp <= 0) {
          u.active = false;
          u.group.visible = false;
          this.burstFireworkSparks(u.x, u.y, u.z, this._tmpColor.set('#34d399'), 34);
          this.audio.playExplosion(1.1);
          onDestroyed?.(u.x, u.y, u.z);
        }
      }
    }
    return hitAny;
  }

  public clearAllEvents(): void {
    this.fireworksShowTimer = 0;
    this.earthquakeTimer = 0;
    this.meteorShowerTimer = 0;
    for (let i = 0; i < UFO_MAX; i++) {
      this.ufos[i].active = false;
      this.ufos[i].group.visible = false;
    }
    for (let i = 0; i < FIREWORK_ROCKET_MAX; i++) {
      this.rockets[i].active = false;
    }
  }

  private burstFireworkSparks(x: number, y: number, z: number, color: THREE.Color, count = 28): void {
    for (let k = 0; k < count; k++) {
      const idx = this.sparkCursor % FIREWORK_SPARK_MAX;
      this.sparkCursor = (idx + 1) % FIREWORK_SPARK_MAX;
      const sp = this.sparks[idx];
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 22 + Math.random() * 32;
      sp.active = true;
      sp.x = x;
      sp.y = y;
      sp.z = z;
      sp.vx = Math.sin(phi) * Math.cos(theta) * speed;
      sp.vy = Math.cos(phi) * speed + 6;
      sp.vz = Math.sin(phi) * Math.sin(theta) * speed;
      sp.age = 0;
      sp.maxAge = 1.45 + Math.random() * 0.9;
      sp.size = 0.85 + Math.random() * 0.95;
      sp.color.copy(color);
      if (k % 4 === 0) sp.color.lerp(this._tmpColor.set('#ffffff'), 0.65);
      this.sparkInst.setColorAt(idx, sp.color);
    }
    if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
  }

  public update(ctx: SpectaclesUpdateContext): number {
    const dt = Math.min(ctx.dt, 0.05);
    let shakeOut = 0;

    // 1. Aurora Borealis (shimmers vividly at night/twilight & in northern cities like Reykjavik / Swiss Alps)
    const nightStrength = THREE.MathUtils.clamp((6 - ctx.sunElevation) / 14, 0, 1);
    const nordicBoost =
      ctx.hubId === 'reykjavik' || ctx.hubId === 'swiss-alps' ? 1.35 : 0.85;
    const auroraTarget =
      ctx.isInside || ctx.isSpace || ctx.isAlienPlanet ? 0 : nightStrength * nordicBoost;
    this.auroraMesh.visible = auroraTarget > 0.02;
    if (this.auroraMesh.visible) {
      this.auroraMat.uniforms.uTime.value = ctx.elapsed;
      this.auroraMat.uniforms.uIntensity.value = auroraTarget;
      this.auroraMesh.position.set(ctx.playerPos.x, Math.max(460, ctx.playerPos.y + 320), ctx.playerPos.z - 640);
    }

    // 2. Fireworks (auto gentle display at night OR full show when triggered)
    if (!ctx.isInside && !ctx.isSpace && !ctx.isAlienPlanet) {
      if (this.fireworksShowTimer > 0) {
        this.fireworksShowTimer = Math.max(0, this.fireworksShowTimer - dt);
        this.fireworksBurstAccum -= dt;
        if (this.fireworksBurstAccum <= 0) {
          this.fireworksBurstAccum = 0.38 + Math.random() * 0.32;
          const ang = Math.random() * Math.PI * 2;
          const dist = 55 + Math.random() * 145;
          const fx = ctx.playerPos.x + Math.cos(ang) * dist;
          const fz = ctx.playerPos.z + Math.sin(ang) * dist;
          this.launchFireworkAt(fx, ctx.getGroundHeightAt(fx, fz), fz);
        }
      } else if (nightStrength > 0.55) {
        this.autoNightFireworkTimer -= dt;
        if (this.autoNightFireworkTimer <= 0) {
          this.autoNightFireworkTimer = 6.5 + Math.random() * 7.5;
          const ang = Math.random() * Math.PI * 2;
          const dist = 90 + Math.random() * 160;
          const fx = ctx.playerPos.x + Math.cos(ang) * dist;
          const fz = ctx.playerPos.z + Math.sin(ang) * dist;
          this.launchFireworkAt(fx, ctx.getGroundHeightAt(fx, fz), fz);
        }
      }
    }

    // Update active firework rockets & sparks
    for (let i = 0; i < FIREWORK_ROCKET_MAX; i++) {
      const r = this.rockets[i];
      if (!r.active) continue;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      r.vy -= 14 * dt;
      r.fuse -= dt;
      if (Math.random() < 0.45) {
        const idx = this.sparkCursor % FIREWORK_SPARK_MAX;
        this.sparkCursor = (idx + 1) % FIREWORK_SPARK_MAX;
        const sp = this.sparks[idx];
        sp.active = true;
        sp.x = r.x;
        sp.y = r.y;
        sp.z = r.z;
        sp.vx = (Math.random() - 0.5) * 4;
        sp.vy = -4;
        sp.vz = (Math.random() - 0.5) * 4;
        sp.age = 0;
        sp.maxAge = 0.35;
        sp.size = 0.55;
        sp.color.set('#fde68a');
        this.sparkInst.setColorAt(idx, sp.color);
        if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
      }
      if (r.fuse <= 0) {
        r.active = false;
        this.burstFireworkSparks(r.x, r.y, r.z, r.color, 26);
        this.audio.playFireworkBurst();
      }
    }

    let anySparkDirty = false;
    for (let i = 0; i < FIREWORK_SPARK_MAX; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      anySparkDirty = true;
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        this.sparkInst.setMatrixAt(i, this._zeroMat);
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.vx *= 0.975;
      sp.vz *= 0.975;
      sp.vy -= 16 * dt;
      const lifeT = 1 - sp.age / sp.maxAge;
      this._dummy.position.set(sp.x, sp.y, sp.z);
      this._dummy.rotation.set(sp.age * 4, sp.age * 3, 0);
      this._dummy.scale.setScalar(sp.size * Math.max(0.05, lifeT));
      this._dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this._dummy.matrix);
    }
    if (anySparkDirty) {
      this.sparkInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Shooting Stars (twilight/night atmospheric magic)
    if (!ctx.isInside && !ctx.isSpace && nightStrength > 0.35) {
      this.shootingStarTimer -= dt;
      if (this.shootingStarTimer <= 0) {
        this.shootingStarTimer = 3.2 + Math.random() * 5.0;
        for (let i = 0; i < SHOOTING_STAR_MAX; i++) {
          const st = this.stars[i];
          if (!st.active) {
            const ang = Math.random() * Math.PI * 2;
            const dist = 550 + Math.random() * 550;
            st.active = true;
            st.x = ctx.playerPos.x + Math.cos(ang) * dist;
            st.y = ctx.playerPos.y + 380 + Math.random() * 280;
            st.z = ctx.playerPos.z + Math.sin(ang) * dist;
            const tang = ang + (Math.random() < 0.5 ? 1.3 : -1.3);
            const spd = 480 + Math.random() * 260;
            st.vx = Math.cos(tang) * spd;
            st.vy = -120 - Math.random() * 90;
            st.vz = Math.sin(tang) * spd;
            st.age = 0;
            st.maxAge = 1.1 + Math.random() * 0.7;
            break;
          }
        }
      }
    }

    let anyStarDirty = false;
    for (let i = 0; i < SHOOTING_STAR_MAX; i++) {
      const st = this.stars[i];
      if (!st.active) continue;
      anyStarDirty = true;
      st.age += dt;
      if (st.age >= st.maxAge) {
        st.active = false;
        this.starInst.setMatrixAt(i, this._zeroMat);
        continue;
      }
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      st.z += st.vz * dt;
      const fade = Math.sin((st.age / st.maxAge) * Math.PI);
      this._dummy.position.set(st.x, st.y, st.z);
      this._dir.set(st.vx, st.vy, st.vz).normalize();
      this._dummy.quaternion.setFromUnitVectors(this._zAxis, this._dir);
      this._dummy.scale.set(fade, fade, 0.5 + fade * 1.1);
      this._dummy.updateMatrix();
      this.starInst.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyStarDirty) {
      this.starInst.instanceMatrix.needsUpdate = true;
    }

    // 4. Rogue Alien UFO Saucers (orbit city, sweep glowing tractor beam, abduct cars/people!)
    for (let i = 0; i < UFO_MAX; i++) {
      const u = this.ufos[i];
      if (!u.active) continue;
      u.age += dt;
      u.orbitAngle += dt * (0.24 + (i % 2) * 0.08);
      const targetX = u.centerX + Math.cos(u.orbitAngle) * u.orbitRadius;
      const targetZ = u.centerZ + Math.sin(u.orbitAngle * 1.3) * u.orbitRadius;
      const groundY = ctx.getGroundHeightAt(targetX, targetZ);
      const targetY = groundY + 38 + Math.sin(ctx.elapsed * 1.7 + i * 2.1) * 6.5;

      const damp = 1 - Math.exp(-2.2 * dt);
      u.x += (targetX - u.x) * damp;
      u.y += (targetY - u.y) * damp;
      u.z += (targetZ - u.z) * damp;

      u.group.position.set(u.x, u.y, u.z);
      u.group.rotation.z = Math.sin(ctx.elapsed * 1.4 + i) * 0.09;
      u.group.rotation.x = Math.cos(ctx.elapsed * 1.1 + i) * 0.07;
      u.rimRing.rotation.y = ctx.elapsed * 2.8;

      const beamScaleY = Math.max(0.45, (u.y - groundY) / 52);
      u.beamCone.scale.set(1 + Math.sin(ctx.elapsed * 6 + i) * 0.06, beamScaleY, 1 + Math.sin(ctx.elapsed * 6 + i) * 0.06);

      u.abductTimer -= dt;
      if (u.abductTimer <= 0) {
        u.abductTimer = 0.35;
        ctx.onUfoAbductPulse?.(u.x, groundY + 4, u.z);
      }
      if (u.age > 45) {
        u.active = false;
        u.group.visible = false;
      }
    }

    // 5. Earthquake Tremor Event
    if (this.earthquakeTimer > 0) {
      this.earthquakeTimer = Math.max(0, this.earthquakeTimer - dt);
      const env = Math.min(1, this.earthquakeTimer / 1.5);
      shakeOut = Math.max(shakeOut, 0.55 * env);
      this.earthquakePulseAccum -= dt;
      if (this.earthquakePulseAccum <= 0) {
        this.earthquakePulseAccum = 0.28;
        const ang = Math.random() * Math.PI * 2;
        const dist = 18 + Math.random() * 85;
        const qx = ctx.playerPos.x + Math.cos(ang) * dist;
        const qz = ctx.playerPos.z + Math.sin(ang) * dist;
        const qy = ctx.getGroundHeightAt(qx, qz);
        ctx.onEarthquakePulse?.(qx, qy, qz, env);
      }
    }

    // 6. Smooth Silent High-Speed Slipstream VFX (NO sonic boom bangs, NO sudden flash, NO screen jolt!)
    const fastFlowFactor = ctx.isInside
      ? 0
      : THREE.MathUtils.clamp((ctx.playerSpeedKmh - 760) / 1400, 0, 1);
    this.wasSupersonic = fastFlowFactor > 0.2;

    if (this.vaporConeAlpha > 0.008 || fastFlowFactor > 0.01) {
      // Gentle, translucent Prandtl-Glauert aerodynamic mist shimmer that glides in silently
      const targetShimmer = ctx.isSpace ? fastFlowFactor * 0.07 : fastFlowFactor * 0.14;
      this.vaporConeAlpha = THREE.MathUtils.damp(this.vaporConeAlpha, targetShimmer, 4.2, dt);
      this.vaporConeMesh.visible = this.vaporConeAlpha > 0.008;
      if (this.vaporConeMesh.visible) {
        this.vaporConeMat.opacity = this.vaporConeAlpha;
        this.vaporConeMat.color.set(ctx.isSpace ? '#a5b4fc' : '#bae6fd');
        const s = 0.94 + Math.sin(ctx.elapsed * 14) * 0.035;
        this.vaporConeMesh.scale.set(s, s, 0.85 + fastFlowFactor * 0.55);
        this.vaporConeMesh.rotation.z = ctx.elapsed * 2.4;
      }
    } else {
      this.vaporConeMesh.visible = false;
    }

    // Crisp peripheral aerodynamic slipstream ribbons starting smoothly at 260 km/h (optimized 28-instance pool!)
    const streakFactor = ctx.isInside
      ? 0
      : THREE.MathUtils.clamp((ctx.playerSpeedKmh - 260) / 1300, 0, 1);
    this.streakInst.visible = streakFactor > 0.03;
    if (this.streakInst.visible) {
      const streakMat = this.streakInst.material as THREE.MeshBasicMaterial;
      streakMat.opacity = ctx.isSpace
        ? 0.05 + streakFactor * 0.13
        : 0.09 + streakFactor * 0.22;
      streakMat.color.set(ctx.isSpace ? '#a5b4fc' : '#bae6fd');
      const speedZ = (28 + streakFactor * 92) * dt;
      const lenScale = 0.35 + streakFactor * 1.15;
      const thickScale = 0.58 + streakFactor * 0.42;
      for (let i = 0; i < SPEED_STREAK_MAX; i++) {
        let oz = this.streakOffsets[i * 3 + 2] + speedZ;
        if (oz > 2.5) oz -= 26;
        this.streakOffsets[i * 3 + 2] = oz;
        this._dummy.position.set(
          this.streakOffsets[i * 3],
          this.streakOffsets[i * 3 + 1],
          oz
        );
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(thickScale, thickScale, lenScale);
        this._dummy.updateMatrix();
        this.streakInst.setMatrixAt(i, this._dummy.matrix);
      }
      this.streakInst.instanceMatrix.needsUpdate = true;
    }

    void this._up;
    return shakeOut;
  }

  public dispose(): void {
    this.auroraMesh.geometry.dispose();
    this.auroraMat.dispose();
    this.sparkInst.geometry.dispose();
    (this.sparkInst.material as THREE.Material).dispose();
    this.starInst.geometry.dispose();
    (this.starInst.material as THREE.Material).dispose();
    this.vaporConeMesh.geometry.dispose();
    this.vaporConeMat.dispose();
    this.streakInst.geometry.dispose();
    (this.streakInst.material as THREE.Material).dispose();
  }
}

import * as THREE from 'three';
import type { GoreLevel } from '../types';
import { buildSculptedCabinGeo, buildSculptedChassisGeo } from './livingCity';
import { safeMergeGeometries } from './organicGeometry';
import type { ProceduralTextureBundle } from './proceduralTextures';

export type GrabbableEntityKind =
  | 'pedestrian'
  | 'car'
  | 'tree'
  | 'prop'
  | 'animal'
  | 'aircraft'
  | 'boat'
  | 'responder'
  | 'boulder'
  | 'building-chunk';

/**
 * Sculpted light airplane (tapered fuselage, nose cone, swept wings, tailfin, stabilizers, twin nacelles).
 * Built at true 1:1 world scale (~9.2m long, ~11.4m wingspan, facing +Z).
 */
export function buildSculptedAirplaneGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const fuselage = new THREE.CylinderGeometry(0.55, 0.72, 6.2, 10);
  fuselage.rotateX(Math.PI / 2);
  fuselage.translate(0, 0, 0.4);
  parts.push(fuselage);

  const tailCone = new THREE.CylinderGeometry(0.18, 0.55, 3.2, 8);
  tailCone.rotateX(Math.PI / 2);
  tailCone.translate(0, 0.14, -4.1);
  parts.push(tailCone);

  const nose = new THREE.ConeGeometry(0.68, 1.8, 10);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, -0.04, 4.35);
  parts.push(nose);

  const canopy = new THREE.SphereGeometry(0.62, 10, 8);
  canopy.scale(0.92, 0.65, 1.9);
  canopy.translate(0, 0.46, 1.45);
  parts.push(canopy);

  // Swept left & right wings with slight dihedral
  const wingL = new THREE.BoxGeometry(5.2, 0.18, 1.45);
  wingL.rotateY(0.18);
  wingL.rotateZ(-0.05);
  wingL.translate(-2.9, -0.05, 0.35);
  parts.push(wingL);

  const wingR = new THREE.BoxGeometry(5.2, 0.18, 1.45);
  wingR.rotateY(-0.18);
  wingR.rotateZ(0.05);
  wingR.translate(2.9, -0.05, 0.35);
  parts.push(wingR);

  // Underwing twin engine pods
  for (const sx of [-1.85, 1.85]) {
    const pod = new THREE.CylinderGeometry(0.28, 0.32, 1.45, 8);
    pod.rotateX(Math.PI / 2);
    pod.translate(sx, -0.34, 0.8);
    parts.push(pod);
  }

  // Tailfin + horizontal stabilizers
  const fin = new THREE.BoxGeometry(0.16, 1.85, 1.35);
  fin.rotateX(-0.24);
  fin.translate(0, 1.02, -4.85);
  parts.push(fin);

  const hStab = new THREE.BoxGeometry(3.3, 0.13, 0.78);
  hStab.translate(0, 0.25, -4.95);
  parts.push(hStab);

  const merged = safeMergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Sculpted city/news helicopter body (rounded cockpit pod, cabin, tail boom, tail fin, landing skids).
 * Built at true 1:1 world scale (~7.4m long, facing +Z).
 */
export function buildSculptedHelicopterGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cabin = new THREE.SphereGeometry(1.15, 12, 9);
  cabin.scale(0.86, 0.82, 1.75);
  cabin.translate(0, 0.22, 0.65);
  parts.push(cabin);

  const engineCowling = new THREE.CylinderGeometry(0.56, 0.68, 2.0, 8);
  engineCowling.rotateX(Math.PI / 2);
  engineCowling.translate(0, 0.96, 0.1);
  parts.push(engineCowling);

  const mast = new THREE.CylinderGeometry(0.12, 0.16, 0.75, 7);
  mast.translate(0, 1.48, 0.25);
  parts.push(mast);

  const boom = new THREE.CylinderGeometry(0.16, 0.38, 4.1, 8);
  boom.rotateX(Math.PI / 2);
  boom.translate(0, 0.45, -2.55);
  parts.push(boom);

  const tailFin = new THREE.BoxGeometry(0.14, 1.45, 0.78);
  tailFin.rotateX(-0.22);
  tailFin.translate(0, 0.9, -4.5);
  parts.push(tailFin);

  const tailStab = new THREE.BoxGeometry(1.4, 0.1, 0.42);
  tailStab.translate(0, 0.48, -3.7);
  parts.push(tailStab);

  // Dual landing skids + struts
  for (const sx of [-0.92, 0.92]) {
    const skid = new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6);
    skid.rotateX(Math.PI / 2);
    skid.translate(sx, -0.95, 0.65);
    parts.push(skid);

    for (const sz of [-0.25, 1.45]) {
      const strut = new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6);
      strut.rotateZ(sx < 0 ? -0.32 : 0.32);
      strut.translate(sx * 0.82, -0.62, sz);
      parts.push(strut);
    }
  }

  const merged = safeMergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Crossed 4-blade helicopter main rotor centered at origin.
 */
export function buildHeliRotorGeo(): THREE.BufferGeometry {
  const b1 = new THREE.BoxGeometry(7.8, 0.07, 0.28);
  const b2 = new THREE.BoxGeometry(0.28, 0.07, 7.8);
  const hub = new THREE.CylinderGeometry(0.24, 0.24, 0.18, 8);
  const merged = safeMergeGeometries([b1, b2, hub]);
  b1.dispose();
  b2.dispose();
  hub.dispose();
  return merged;
}

/**
 * Sculpted airship / sky blimp (smooth ellipsoid envelope, 4 cruciform tail fins, underslung gondola).
 * Built at true 1:1 world scale (~22m long, ~7.6m wide, facing +Z).
 */
export function buildSculptedBlimpGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hull = new THREE.SphereGeometry(3.7, 16, 12);
  hull.scale(1.0, 0.9, 2.9);
  parts.push(hull);

  // 4 cruciform tail stabilizers
  const vFinTop = new THREE.BoxGeometry(0.26, 3.2, 4.2);
  vFinTop.rotateX(-0.22);
  vFinTop.translate(0, 2.7, -8.2);
  parts.push(vFinTop);

  const vFinBot = new THREE.BoxGeometry(0.26, 2.6, 3.8);
  vFinBot.rotateX(0.22);
  vFinBot.translate(0, -2.5, -8.2);
  parts.push(vFinBot);

  const hFin = new THREE.BoxGeometry(7.8, 0.26, 3.8);
  hFin.translate(0, 0, -8.3);
  parts.push(hFin);

  // Underslung observation gondola
  const gondola = new THREE.BoxGeometry(1.7, 1.35, 5.2);
  gondola.translate(0, -3.75, 0.8);
  parts.push(gondola);

  const merged = safeMergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Sculpted V-bow marine vessel hull normalized to ~10m long x 3.2m wide (facing +Z).
 */
export function buildSculptedBoatHullGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Plan view in XZ: pointed bow at +Y -> rotated to +Z
  shape.moveTo(0, 5.4); // sharp bow
  shape.quadraticCurveTo(1.55, 3.2, 1.65, 0.4);
  shape.lineTo(1.5, -4.6);
  shape.lineTo(-1.5, -4.6);
  shape.lineTo(-1.65, 0.4);
  shape.quadraticCurveTo(-1.55, 3.2, 0, 5.4);
  shape.closePath();

  const hull = new THREE.ExtrudeGeometry(shape, {
    depth: 1.45,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.16,
    bevelSegments: 2,
    curveSegments: 8,
  });
  // Extrude is in XY with depth along +Z -> rotateX(+PI/2) puts plan shape into XZ with bow at +Z
  hull.rotateX(Math.PI / 2);
  hull.translate(0, 0.72, 0);

  // Raised bow bulwark & stern gunwale rail
  const bowCap = new THREE.ConeGeometry(1.05, 2.2, 6);
  bowCap.rotateX(Math.PI / 2);
  bowCap.scale(1.1, 0.45, 1.0);
  bowCap.translate(0, 0.85, 3.9);

  const merged = safeMergeGeometries([hull, bowCap]);
  hull.dispose();
  bowCap.dispose();
  return merged;
}

/**
 * Sculpted vessel wheelhouse bridge, smokestack & radar mast (paired with buildSculptedBoatHullGeo).
 */
export function buildSculptedBoatCabinGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lowerDeck = new THREE.BoxGeometry(2.35, 1.15, 3.8);
  lowerDeck.translate(0, 1.32, -0.6);
  parts.push(lowerDeck);

  const bridge = new THREE.BoxGeometry(1.95, 0.88, 2.1);
  bridge.translate(0, 2.24, -0.2);
  parts.push(bridge);

  const funnel = new THREE.CylinderGeometry(0.28, 0.36, 1.45, 8);
  funnel.translate(0, 2.45, -1.75);
  parts.push(funnel);

  const mast = new THREE.CylinderGeometry(0.05, 0.08, 1.9, 6);
  mast.translate(0, 3.45, 0.15);
  parts.push(mast);

  const crossbar = new THREE.BoxGeometry(1.15, 0.08, 0.08);
  crossbar.translate(0, 3.9, 0.15);
  parts.push(crossbar);

  const merged = safeMergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export interface GrabbableEntitySpec {
  kind: GrabbableEntityKind;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  colorHex: string;
  accentHex?: string;
  mass: number;
  organic: boolean;
  /** Optional vehicle/prop subtype */
  subKind?: string;
}

export interface GodModeEffectsContext {
  dt: number;
  elapsed: number;
  playerPos: THREE.Vector3;
  waterLevel: number;
  hasWater: boolean;
  goreLevel: GoreLevel;
  chaosLevel: number; // 0..1 triggers emergency responders
  chaosCenterX: number;
  chaosCenterZ: number;
  getGroundHeightAt: (x: number, z: number) => number;
}

interface DebrisParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  age: number;
  maxAge: number;
  gravity: number;
  drag: number;
  bounce: number;
  growRate: number;
  splatOnGround?: boolean;
}

interface ShockwaveRing {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
  maxRadius: number;
  color: THREE.Color;
}

interface SkyCraftAgent {
  kind: 'heli' | 'plane' | 'blimp' | 'news-heli';
  angle: number;
  radius: number;
  speed: number;
  altitude: number;
  centerX: number;
  centerZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hijacked: boolean;
  color: string;
}

interface SeaVesselAgent {
  kind: 'boat' | 'cargo';
  angle: number;
  radius: number;
  speed: number;
  centerX: number;
  centerZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hijacked: boolean;
  color: string;
}

interface GroundResponderAgent {
  kind: 'police' | 'firetruck';
  active: boolean;
  hijacked: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  orbitAngle: number;
  orbitRadius: number;
}

const RUBBLE_MAX = 220;
const GLASS_MAX = 160;
const WOOD_MAX = 160;
const WHEEL_MAX = 80;
const FIRE_MAX = 72;
const SMOKE_MAX = 110;
const SPLASH_MAX = 72;
const BLOOD_PARTICLE_MAX = 240;
const BLOOD_DECAL_MAX = 384;
const SCORCH_DECAL_MAX = 160;
const SHOCKWAVE_MAX = 14;

const SKY_CRAFT_COUNT = 14;
const SEA_VESSEL_COUNT = 10;
const RESPONDER_COUNT = 12;

function createDebrisPool(count: number): DebrisParticle[] {
  const arr: DebrisParticle[] = [];
  for (let i = 0; i < count; i++) {
    arr.push({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      sx: 1,
      sy: 1,
      sz: 1,
      age: 0,
      maxAge: 1,
      gravity: 18,
      drag: 0.99,
      bounce: 0.35,
      growRate: 0,
    });
  }
  return arr;
}

/**
 * Zero-GC, single-draw-call-per-type InstancedMesh effects, gore decals,
 * sky/sea ambient traffic, and God Mode emergency responders.
 */
export class GodModeEffectsSystem {
  public readonly group = new THREE.Group();

  // Instanced debris & VFX pools
  private rubblePool = createDebrisPool(RUBBLE_MAX);
  private glassPool = createDebrisPool(GLASS_MAX);
  private woodPool = createDebrisPool(WOOD_MAX);
  private wheelPool = createDebrisPool(WHEEL_MAX);
  private firePool = createDebrisPool(FIRE_MAX);
  private smokePool = createDebrisPool(SMOKE_MAX);
  private splashPool = createDebrisPool(SPLASH_MAX);
  private bloodPool = createDebrisPool(BLOOD_PARTICLE_MAX);

  private rubbleCursor = 0;
  private glassCursor = 0;
  private woodCursor = 0;
  private wheelCursor = 0;
  private fireCursor = 0;
  private smokeCursor = 0;
  private splashCursor = 0;
  private bloodCursor = 0;

  private rubbleInst: THREE.InstancedMesh;
  private glassInst: THREE.InstancedMesh;
  private woodInst: THREE.InstancedMesh;
  private wheelInst: THREE.InstancedMesh;
  private fireInst: THREE.InstancedMesh;
  private smokeInst: THREE.InstancedMesh;
  private splashInst: THREE.InstancedMesh;
  private bloodInst: THREE.InstancedMesh;

  // Ring-buffered decals (zero memory leaks, polygonOffset prevents z-fighting)
  private bloodDecalInst: THREE.InstancedMesh;
  private bloodDecalCursor = 0;
  private bloodDecalCount = 0;
  private bloodDecalDirty = false;

  private scorchDecalInst: THREE.InstancedMesh;
  private scorchDecalCursor = 0;
  private scorchDecalCount = 0;
  private scorchDecalDirty = false;

  // Expanding shockwave rings
  private shockwaves: ShockwaveRing[] = [];
  private shockwaveInst: THREE.InstancedMesh;

  // God Power visuals: Lightning arcs (2 hands) + Gravity Well Black Hole
  private lightningLines: THREE.Line[];
  private lightningPositions: Float32Array[];
  private gravityWellGroup: THREE.Group;
  private gravityWellCore: THREE.Mesh;
  private gravityWellRing: THREE.Mesh;

  // World Life Expansion: Sky Craft, Sea Vessels & Emergency Responders (all sculpted & grabbable!)
  private skyCraft: SkyCraftAgent[] = [];
  private skyPlaneInst: THREE.InstancedMesh;
  private skyHeliInst: THREE.InstancedMesh;
  private skyHeliRotorInst: THREE.InstancedMesh;
  private skyBlimpInst: THREE.InstancedMesh;

  private seaVessels: SeaVesselAgent[] = [];
  private seaHullInst: THREE.InstancedMesh;
  private seaCabinInst: THREE.InstancedMesh;

  private responders: GroundResponderAgent[] = [];
  private respChassisInst: THREE.InstancedMesh;
  private respCabinInst: THREE.InstancedMesh;
  private respWheelInst: THREE.InstancedMesh;
  private respLightRedInst: THREE.InstancedMesh;
  private respLightBlueInst: THREE.InstancedMesh;
  public activeResponderCount = 0;

  // Reusable zero-GC math scratch objects
  private readonly _dummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private readonly _zeroMatrix = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _normal = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _spinQuat = new THREE.Quaternion();

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private frameCounter = 0;

  constructor(textures: ProceduralTextureBundle) {
    this.group.name = 'GodModeEffectsAndWorldLife';

    const makeInst = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      count: number
    ): THREE.InstancedMesh => {
      this.disposables.push(geo, mat);
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.frustumCulled = false;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < count; i++) {
        inst.setMatrixAt(i, this._zeroMatrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
      return inst;
    };

    // 1. Pooled Debris & Explosion InstancedMeshes
    this.rubbleInst = makeInst(
      new THREE.DodecahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({
        color: '#94a3b8',
        map: textures.concrete,
        roughness: 0.9,
        metalness: 0.06,
      }),
      RUBBLE_MAX
    );

    this.glassInst = makeInst(
      new THREE.TetrahedronGeometry(0.38, 0),
      new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        roughness: 0.14,
        metalness: 0.5,
        transparent: true,
        opacity: 0.78,
      }),
      GLASS_MAX
    );

    this.woodInst = makeInst(
      new THREE.BoxGeometry(0.24, 1.1, 0.22),
      new THREE.MeshStandardMaterial({
        color: '#8b5a2b',
        map: textures.bark,
        roughness: 0.92,
      }),
      WOOD_MAX
    );

    this.wheelInst = makeInst(
      new THREE.CylinderGeometry(0.38, 0.38, 0.28, 10),
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.86,
        metalness: 0.22,
      }),
      WHEEL_MAX
    );

    this.fireInst = makeInst(
      new THREE.IcosahedronGeometry(0.95, 1),
      new THREE.MeshBasicMaterial({
        color: '#ff6b1a',
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      FIRE_MAX
    );

    this.smokeInst = makeInst(
      new THREE.DodecahedronGeometry(1.1, 1),
      new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.98,
        metalness: 0,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
      }),
      SMOKE_MAX
    );

    this.splashInst = makeInst(
      new THREE.SphereGeometry(0.45, 7, 6),
      new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
      SPLASH_MAX
    );

    // 2. Pooled Arterial Blood Droplets & Mist
    this.bloodInst = makeInst(
      new THREE.IcosahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({
        color: '#991b1b',
        roughness: 0.32,
        metalness: 0.08,
      }),
      BLOOD_PARTICLE_MAX
    );

    // 3. Ring-Buffered Surface Blood & Scorch Decals (polygonOffset eliminates z-fighting!)
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI / 2);
    const bloodDecalMat = new THREE.MeshBasicMaterial({
      map: textures.bloodSplatter,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.bloodDecalInst = makeInst(decalGeo, bloodDecalMat, BLOOD_DECAL_MAX);
    this.bloodDecalInst.renderOrder = 3;

    const scorchGeo = new THREE.PlaneGeometry(1, 1);
    scorchGeo.rotateX(-Math.PI / 2);
    const scorchMat = new THREE.MeshBasicMaterial({
      map: textures.scorchDecal,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.scorchDecalInst = makeInst(scorchGeo, scorchMat, SCORCH_DECAL_MAX);
    this.scorchDecalInst.renderOrder = 2;

    // 4. Shockwave Rings
    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shockwaveInst = makeInst(ringGeo, ringMat, SHOCKWAVE_MAX);
    for (let i = 0; i < SHOCKWAVE_MAX; i++) {
      this.shockwaves.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        age: 0,
        maxAge: 0.7,
        maxRadius: 30,
        color: new THREE.Color('#fde68a'),
      });
    }

    // 5. Lightning Fingertip Beams (2 hands, 12 segments each, zero-alloc typed arrays)
    this.lightningLines = [];
    this.lightningPositions = [];
    for (let h = 0; h < 2; h++) {
      const posArr = new Float32Array(12 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const mat = new THREE.LineBasicMaterial({
        color: h === 0 ? '#38bdf8' : '#a855f7',
        transparent: true,
        opacity: 0.95,
      });
      this.disposables.push(geo, mat);
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.group.add(line);
      this.lightningLines.push(line);
      this.lightningPositions.push(posArr);
    }

    // 6. Gravity Well / Miniature Black Hole
    this.gravityWellGroup = new THREE.Group();
    this.gravityWellGroup.visible = false;
    const coreGeo = new THREE.SphereGeometry(2.4, 16, 12);
    const coreMat = new THREE.MeshBasicMaterial({ color: '#05040d' });
    const accGeo = new THREE.TorusGeometry(4.8, 0.42, 10, 32);
    accGeo.rotateX(Math.PI * 0.46);
    const accMat = new THREE.MeshBasicMaterial({
      color: '#a855f7',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(coreGeo, coreMat, accGeo, accMat);
    this.gravityWellCore = new THREE.Mesh(coreGeo, coreMat);
    this.gravityWellRing = new THREE.Mesh(accGeo, accMat);
    this.gravityWellGroup.add(this.gravityWellCore, this.gravityWellRing);
    this.group.add(this.gravityWellGroup);

    // 7. World Life Expansion: Sculpted Sky Traffic (Planes, Helicopters, Blimps)
    const planeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.42,
    });
    const heliMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.34,
      metalness: 0.48,
    });
    const rotorMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.4,
      metalness: 0.65,
    });
    const blimpMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.52,
      metalness: 0.16,
    });

    this.skyPlaneInst = makeInst(buildSculptedAirplaneGeo(), planeMat, SKY_CRAFT_COUNT);
    this.skyHeliInst = makeInst(buildSculptedHelicopterGeo(), heliMat, SKY_CRAFT_COUNT);
    this.skyHeliRotorInst = makeInst(buildHeliRotorGeo(), rotorMat, SKY_CRAFT_COUNT);
    this.skyBlimpInst = makeInst(buildSculptedBlimpGeo(), blimpMat, SKY_CRAFT_COUNT);

    const skyPalette = ['#f8fafc', '#0284c7', '#f59e0b', '#10b981', '#e2e8f0', '#38bdf8'];
    for (let i = 0; i < SKY_CRAFT_COUNT; i++) {
      const kind: SkyCraftAgent['kind'] =
        i < 2 ? 'blimp' : i < 7 ? 'plane' : i < 11 ? 'heli' : 'news-heli';
      const colHex =
        kind === 'news-heli'
          ? '#dc2626'
          : kind === 'blimp'
            ? i === 0
              ? '#e2e8f0'
              : '#0369a1'
            : skyPalette[i % skyPalette.length];
      this.skyCraft.push({
        kind,
        angle: (i / SKY_CRAFT_COUNT) * Math.PI * 2,
        radius: kind === 'blimp' ? 320 + i * 50 : 180 + (i % 5) * 95,
        speed: kind === 'blimp' ? 0.032 : kind === 'plane' ? 0.12 : 0.085,
        altitude: kind === 'blimp' ? 145 : kind === 'plane' ? 115 + (i % 3) * 35 : 68 + (i % 4) * 18,
        centerX: 0,
        centerZ: 0,
        x: 0,
        y: 80,
        z: 0,
        yaw: 0,
        hijacked: false,
        color: colHex,
      });
      this._color.set(colHex);
      this.skyPlaneInst.setColorAt(i, this._color);
      this.skyHeliInst.setColorAt(i, this._color);
      this.skyBlimpInst.setColorAt(i, this._color);
    }
    if (this.skyPlaneInst.instanceColor) this.skyPlaneInst.instanceColor.needsUpdate = true;
    if (this.skyHeliInst.instanceColor) this.skyHeliInst.instanceColor.needsUpdate = true;
    if (this.skyBlimpInst.instanceColor) this.skyBlimpInst.instanceColor.needsUpdate = true;

    // 8. World Life Expansion: Sculpted Sea Traffic (V-Bow Harbor Boats & Cargo Ships)
    const hullMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.56,
      metalness: 0.24,
    });
    this.seaHullInst = makeInst(buildSculptedBoatHullGeo(), hullMat, SEA_VESSEL_COUNT);

    const cabinMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.45,
      metalness: 0.22,
    });
    this.seaCabinInst = makeInst(buildSculptedBoatCabinGeo(), cabinMat, SEA_VESSEL_COUNT);

    const seaColors = ['#1e3a8a', '#0f766e', '#334155', '#991b1b', '#d97706'];
    for (let i = 0; i < SEA_VESSEL_COUNT; i++) {
      const kind: SeaVesselAgent['kind'] = i < 3 ? 'cargo' : 'boat';
      const colHex = seaColors[i % seaColors.length];
      this.seaVessels.push({
        kind,
        angle: (i / SEA_VESSEL_COUNT) * Math.PI * 2,
        radius: 210 + i * 52,
        speed: kind === 'cargo' ? 0.022 : 0.048,
        centerX: 0,
        centerZ: 0,
        x: 0,
        y: -2,
        z: 0,
        yaw: 0,
        hijacked: false,
        color: colHex,
      });
      this._color.set(colHex);
      this.seaHullInst.setColorAt(i, this._color);
    }
    if (this.seaHullInst.instanceColor) this.seaHullInst.instanceColor.needsUpdate = true;

    // 9. Sculpted Emergency Responders (Police Cruisers & Fire Trucks with real cabins + 4 wheels!)
    const respChassisMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.28,
      metalness: 0.58,
    });
    this.respChassisInst = makeInst(buildSculptedChassisGeo(), respChassisMat, RESPONDER_COUNT);

    const respCabinMat = new THREE.MeshStandardMaterial({
      color: '#172538',
      roughness: 0.14,
      metalness: 0.82,
    });
    this.respCabinInst = makeInst(buildSculptedCabinGeo(), respCabinMat, RESPONDER_COUNT);

    const respWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
    respWheelGeo.rotateZ(Math.PI / 2);
    const respWheelMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.82,
      metalness: 0.2,
    });
    this.respWheelInst = makeInst(respWheelGeo, respWheelMat, RESPONDER_COUNT * 4);

    const sirenGeo = new THREE.BoxGeometry(0.42, 0.16, 0.24);
    const redMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    const blueMat = new THREE.MeshBasicMaterial({ color: '#3b82f6' });
    this.respLightRedInst = makeInst(sirenGeo, redMat, RESPONDER_COUNT);
    this.respLightBlueInst = makeInst(sirenGeo, blueMat, RESPONDER_COUNT);

    for (let i = 0; i < RESPONDER_COUNT; i++) {
      const kind: GroundResponderAgent['kind'] = i % 3 === 0 ? 'firetruck' : 'police';
      this.responders.push({
        kind,
        active: false,
        hijacked: false,
        x: 0,
        y: -200,
        z: 0,
        yaw: 0,
        speed: kind === 'firetruck' ? 14 : 20,
        orbitAngle: (i / RESPONDER_COUNT) * Math.PI * 2,
        orbitRadius: 32 + (i % 4) * 14,
      });
      this._color.set(kind === 'firetruck' ? '#dc2626' : '#0f172a');
      this.respChassisInst.setColorAt(i, this._color);
    }
    if (this.respChassisInst.instanceColor) this.respChassisInst.instanceColor.needsUpdate = true;
  }

  private spawnFromPool(
    pool: DebrisParticle[],
    cursor: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    sx: number,
    sy: number,
    sz: number,
    maxAge: number,
    gravity: number,
    drag: number,
    bounce: number,
    growRate = 0,
    splatOnGround = false
  ): number {
    const idx = cursor % pool.length;
    const p = pool[idx];
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.rx = Math.random() * Math.PI * 2;
    p.ry = Math.random() * Math.PI * 2;
    p.rz = Math.random() * Math.PI * 2;
    p.vrx = (Math.random() - 0.5) * 9;
    p.vry = (Math.random() - 0.5) * 9;
    p.vrz = (Math.random() - 0.5) * 9;
    p.sx = sx;
    p.sy = sy;
    p.sz = sz;
    p.age = 0;
    p.maxAge = maxAge;
    p.gravity = gravity;
    p.drag = drag;
    p.bounce = bounce;
    p.growRate = growRate;
    p.splatOnGround = splatOnGround;
    return (idx + 1) % pool.length;
  }

  public spawnExplosion(x: number, y: number, z: number, scale = 1.0, groundY = 0): void {
    const s = Math.max(0.5, Math.min(3.5, scale));
    // Fireballs
    const fireCount = Math.min(12, Math.round(7 * s));
    for (let i = 0; i < fireCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (2 + Math.random() * 9) * s;
      this.fireCursor = this.spawnFromPool(
        this.firePool,
        this.fireCursor,
        x + (Math.random() - 0.5) * 1.6 * s,
        y + Math.random() * 1.4 * s,
        z + (Math.random() - 0.5) * 1.6 * s,
        Math.cos(a) * spd,
        (3.5 + Math.random() * 8.5) * s,
        Math.sin(a) * spd,
        1.1 * s,
        1.1 * s,
        1.1 * s,
        0.55 + Math.random() * 0.45,
        -2.5,
        0.94,
        0,
        3.2 * s
      );
    }

    // Smoke plumes
    const smokeCount = Math.min(14, Math.round(8 * s));
    for (let i = 0; i < smokeCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (1.5 + Math.random() * 6) * s;
      this.smokeCursor = this.spawnFromPool(
        this.smokePool,
        this.smokeCursor,
        x + (Math.random() - 0.5) * 2.0 * s,
        y + 0.8 * s,
        z + (Math.random() - 0.5) * 2.0 * s,
        Math.cos(a) * spd,
        (4 + Math.random() * 6) * s,
        Math.sin(a) * spd,
        1.4 * s,
        1.4 * s,
        1.4 * s,
        1.8 + Math.random() * 1.4,
        -1.8,
        0.96,
        0,
        1.6 * s
      );
    }

    // Concrete rubble & flying car parts
    this.spawnConcreteDebris(x, y, z, Math.round(12 * s), 14 * s);
    this.spawnShockwave(x, Math.max(y, groundY + 0.15), z, 18 * s, '#fb923c');
    this.stampScorchDecal(x, groundY, z, 5.5 * s);
  }

  public spawnConcreteDebris(x: number, y: number, z: number, count = 12, speed = 14): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      const sz = 0.45 + Math.random() * 1.15;
      this.rubbleCursor = this.spawnFromPool(
        this.rubblePool,
        this.rubbleCursor,
        x + (Math.random() - 0.5) * 2.2,
        y + Math.random() * 1.8,
        z + (Math.random() - 0.5) * 2.2,
        Math.cos(a) * spd,
        5 + Math.random() * speed * 0.85,
        Math.sin(a) * spd,
        sz,
        sz * (0.6 + Math.random() * 0.7),
        sz,
        3.2 + Math.random() * 2.4,
        22,
        0.992,
        0.38
      );
    }
  }

  public spawnGlassShatter(x: number, y: number, z: number, count = 14): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 11;
      const sz = 0.4 + Math.random() * 0.85;
      this.glassCursor = this.spawnFromPool(
        this.glassPool,
        this.glassCursor,
        x + (Math.random() - 0.5) * 2.5,
        y + (Math.random() - 0.5) * 2.5,
        z + (Math.random() - 0.5) * 2.5,
        Math.cos(a) * spd,
        3 + Math.random() * 7,
        Math.sin(a) * spd,
        sz,
        sz * 1.4,
        sz * 0.25,
        2.4 + Math.random() * 1.6,
        19,
        0.99,
        0.25
      );
    }
  }

  public spawnWoodSplinters(x: number, y: number, z: number, count = 14): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 10;
      const sz = 0.6 + Math.random() * 1.0;
      this.woodCursor = this.spawnFromPool(
        this.woodPool,
        this.woodCursor,
        x + (Math.random() - 0.5) * 1.4,
        y + Math.random() * 2.0,
        z + (Math.random() - 0.5) * 1.4,
        Math.cos(a) * spd,
        4 + Math.random() * 8,
        Math.sin(a) * spd,
        sz,
        sz * (0.8 + Math.random() * 0.8),
        sz,
        2.8 + Math.random() * 1.8,
        20,
        0.988,
        0.32
      );
    }
  }

  public spawnCarWheels(x: number, y: number, z: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 5 + Math.random() * 12;
      this.wheelCursor = this.spawnFromPool(
        this.wheelPool,
        this.wheelCursor,
        x + (Math.random() - 0.5) * 1.6,
        y + 0.5,
        z + (Math.random() - 0.5) * 1.6,
        Math.cos(a) * spd,
        4 + Math.random() * 7,
        Math.sin(a) * spd,
        1.1,
        1.1,
        1.1,
        4.5 + Math.random() * 2.2,
        21,
        0.995,
        0.58
      );
    }
  }

  public spawnWaterSplash(x: number, waterY: number, z: number, scale = 1.0): void {
    const count = Math.min(14, Math.round(8 * scale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (2 + Math.random() * 7) * scale;
      this.splashCursor = this.spawnFromPool(
        this.splashPool,
        this.splashCursor,
        x + (Math.random() - 0.5) * 1.2 * scale,
        waterY + 0.2,
        z + (Math.random() - 0.5) * 1.2 * scale,
        Math.cos(a) * spd,
        (5 + Math.random() * 9) * scale,
        Math.sin(a) * spd,
        0.65 * scale,
        0.85 * scale,
        0.65 * scale,
        0.9 + Math.random() * 0.55,
        20,
        0.97,
        0
      );
    }
  }

  public spawnBloodBurst(
    x: number,
    y: number,
    z: number,
    goreLevel: GoreLevel,
    intensity = 1.0,
    groundY?: number
  ): void {
    if (goreLevel === 'off') return;
    const mult = goreLevel === 'max' ? 1.85 : 0.9;
    const count = Math.min(28, Math.max(4, Math.round(10 * intensity * mult)));

    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (2.5 + Math.random() * 8.5) * Math.min(2.0, intensity);
      const sz = (0.55 + Math.random() * 0.95) * (goreLevel === 'max' ? 1.2 : 0.9);
      this.bloodCursor = this.spawnFromPool(
        this.bloodPool,
        this.bloodCursor,
        x + (Math.random() - 0.5) * 0.45,
        y + (Math.random() - 0.2) * 0.65,
        z + (Math.random() - 0.5) * 0.45,
        Math.cos(a) * spd,
        2.5 + Math.random() * 6.5,
        Math.sin(a) * spd,
        sz,
        sz,
        sz,
        1.15 + Math.random() * 0.85,
        21,
        0.985,
        0.08,
        0,
        i % 3 === 0
      );
    }

    if (groundY !== undefined) {
      this.stampBloodDecal(x, groundY, z, (1.4 + Math.random() * 1.8) * Math.min(2.0, intensity) * mult);
    }
  }

  public stampBloodDecal(
    x: number,
    y: number,
    z: number,
    radius: number,
    nx = 0,
    ny = 1,
    nz = 0
  ): void {
    const idx = this.bloodDecalCursor % BLOOD_DECAL_MAX;
    this.bloodDecalCursor = (idx + 1) % BLOOD_DECAL_MAX;
    this.bloodDecalCount = Math.min(BLOOD_DECAL_MAX, this.bloodDecalCount + 1);

    this._normal.set(nx, ny, nz).normalize();
    this._quat.setFromUnitVectors(this._up, this._normal);
    this._spinQuat.setFromAxisAngle(this._up, Math.random() * Math.PI * 2);
    this._quat.multiply(this._spinQuat);

    this._dummy.position.set(
      x + this._normal.x * 0.04,
      y + this._normal.y * 0.04,
      z + this._normal.z * 0.04
    );
    this._dummy.quaternion.copy(this._quat);
    this._dummy.scale.set(radius, 1, radius * (0.82 + Math.random() * 0.36));
    this._dummy.updateMatrix();
    this.bloodDecalInst.setMatrixAt(idx, this._dummy.matrix);
    this.bloodDecalDirty = true;
  }

  public stampScorchDecal(x: number, y: number, z: number, radius: number): void {
    const idx = this.scorchDecalCursor % SCORCH_DECAL_MAX;
    this.scorchDecalCursor = (idx + 1) % SCORCH_DECAL_MAX;
    this.scorchDecalCount = Math.min(SCORCH_DECAL_MAX, this.scorchDecalCount + 1);

    this._dummy.position.set(x, y + 0.035, z);
    this._dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    this._dummy.scale.set(radius, 1, radius);
    this._dummy.updateMatrix();
    this.scorchDecalInst.setMatrixAt(idx, this._dummy.matrix);
    this.scorchDecalDirty = true;
  }

  public spawnShockwave(x: number, y: number, z: number, maxRadius: number, colorHex = '#fde68a'): void {
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) {
        sw.active = true;
        sw.x = x;
        sw.y = y + 0.12;
        sw.z = z;
        sw.age = 0;
        sw.maxAge = 0.65;
        sw.maxRadius = maxRadius;
        sw.color.set(colorHex);
        this.shockwaveInst.setColorAt(i, sw.color);
        if (this.shockwaveInst.instanceColor) this.shockwaveInst.instanceColor.needsUpdate = true;
        return;
      }
    }
  }

  public setLightningBeam(
    handIdx: 0 | 1,
    active: boolean,
    startX = 0,
    startY = 0,
    startZ = 0,
    endX = 0,
    endY = 0,
    endZ = 0
  ): void {
    const line = this.lightningLines[handIdx];
    line.visible = active;
    if (!active) return;

    const arr = this.lightningPositions[handIdx];
    const segs = 12;
    const dist = Math.hypot(endX - startX, endY - startY, endZ - startZ);
    const jitter = Math.min(3.5, Math.max(0.18, dist * 0.06));
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const env = Math.sin(t * Math.PI);
      arr[i * 3] = startX + (endX - startX) * t + (Math.random() - 0.5) * jitter * env;
      arr[i * 3 + 1] = startY + (endY - startY) * t + (Math.random() - 0.5) * jitter * env;
      arr[i * 3 + 2] = startZ + (endZ - startZ) * t + (Math.random() - 0.5) * jitter * env;
    }
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  public setGravityWellVisual(active: boolean, x = 0, y = 0, z = 0, elapsed = 0, strength = 1): void {
    this.gravityWellGroup.visible = active;
    if (!active) return;
    this.gravityWellGroup.position.set(x, y, z);
    const pulse = (0.92 + Math.sin(elapsed * 9) * 0.12) * Math.max(0.6, strength);
    this.gravityWellCore.scale.setScalar(pulse);
    this.gravityWellRing.scale.setScalar(pulse * 1.15);
    this.gravityWellRing.rotation.z = elapsed * 6.5;
    this.gravityWellRing.rotation.x = Math.PI * 0.46 + Math.sin(elapsed * 3.1) * 0.25;
  }

  /**
   * Finds & hijacks the nearest ambient Sky Craft, Sea Vessel, or Emergency Responder!
   */
  public hijackNearestAmbientEntity(
    origin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxDist: number
  ): GrabbableEntitySpec | null {
    let bestScore = maxDist;
    let bestType: 'sky' | 'sea' | 'resp' | null = null;
    let bestIdx = -1;

    const scoreCandidate = (cx: number, cy: number, cz: number, bonusRadius: number): number => {
      const dx = cx - origin.x;
      const dy = cy - origin.y;
      const dz = cz - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxDist + bonusRadius) return 1e9;
      if (rayDir) {
        const proj = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
        if (proj < -2) return dist * 1.8;
        const perpSq = Math.max(0, dx * dx + dy * dy + dz * dz - proj * proj);
        const perp = Math.sqrt(perpSq);
        if (perp > 8 + proj * 0.22 + bonusRadius) return 1e9;
        return perp * 1.6 + dist * 0.35;
      }
      return dist;
    };

    for (let i = 0; i < this.skyCraft.length; i++) {
      const s = this.skyCraft[i];
      if (s.hijacked) continue;
      const sc = scoreCandidate(s.x, s.y, s.z, s.kind === 'blimp' ? 14 : 6);
      if (sc < bestScore) {
        bestScore = sc;
        bestType = 'sky';
        bestIdx = i;
      }
    }

    for (let i = 0; i < this.seaVessels.length; i++) {
      const v = this.seaVessels[i];
      if (v.hijacked) continue;
      const sc = scoreCandidate(v.x, v.y, v.z, v.kind === 'cargo' ? 14 : 6);
      if (sc < bestScore) {
        bestScore = sc;
        bestType = 'sea';
        bestIdx = i;
      }
    }

    for (let i = 0; i < this.responders.length; i++) {
      const r = this.responders[i];
      if (!r.active || r.hijacked) continue;
      const sc = scoreCandidate(r.x, r.y + 1.0, r.z, 3.5);
      if (sc < bestScore) {
        bestScore = sc;
        bestType = 'resp';
        bestIdx = i;
      }
    }

    if (!bestType || bestIdx < 0) return null;

    if (bestType === 'sky') {
      const s = this.skyCraft[bestIdx];
      s.hijacked = true;
      this.skyPlaneInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.skyHeliInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.skyHeliRotorInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.skyBlimpInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.skyPlaneInst.instanceMatrix.needsUpdate = true;
      this.skyHeliInst.instanceMatrix.needsUpdate = true;
      this.skyHeliRotorInst.instanceMatrix.needsUpdate = true;
      this.skyBlimpInst.instanceMatrix.needsUpdate = true;
      const isBlimp = s.kind === 'blimp';
      return {
        kind: 'aircraft',
        label:
          s.kind === 'blimp'
            ? 'Sky Blimp'
            : s.kind === 'plane'
              ? 'Light Aircraft'
              : s.kind === 'news-heli'
                ? 'News Helicopter'
                : 'City Helicopter',
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: s.yaw,
        scaleX: 1.0,
        scaleY: 1.0,
        scaleZ: 1.0,
        colorHex: s.color,
        accentHex: '#38bdf8',
        mass: isBlimp ? 4.5 : 3.2,
        organic: false,
        subKind: s.kind,
      };
    }

    if (bestType === 'sea') {
      const v = this.seaVessels[bestIdx];
      v.hijacked = true;
      this.seaHullInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.seaCabinInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.seaHullInst.instanceMatrix.needsUpdate = true;
      this.seaCabinInst.instanceMatrix.needsUpdate = true;
      const isCargo = v.kind === 'cargo';
      return {
        kind: 'boat',
        label: isCargo ? 'Cargo Ship' : 'Harbor Boat',
        x: v.x,
        y: v.y + 1.0,
        z: v.z,
        yaw: v.yaw,
        scaleX: isCargo ? 2.0 : 1.0,
        scaleY: isCargo ? 1.85 : 1.0,
        scaleZ: isCargo ? 2.15 : 1.0,
        colorHex: v.color,
        accentHex: '#f8fafc',
        mass: isCargo ? 9.5 : 3.4,
        organic: false,
        subKind: v.kind,
      };
    }

    const r = this.responders[bestIdx];
    r.hijacked = true;
    r.active = false;
    this.respChassisInst.setMatrixAt(bestIdx, this._zeroMatrix);
    this.respCabinInst.setMatrixAt(bestIdx, this._zeroMatrix);
    for (let w = 0; w < 4; w++) this.respWheelInst.setMatrixAt(bestIdx * 4 + w, this._zeroMatrix);
    this.respLightRedInst.setMatrixAt(bestIdx, this._zeroMatrix);
    this.respLightBlueInst.setMatrixAt(bestIdx, this._zeroMatrix);
    this.respChassisInst.instanceMatrix.needsUpdate = true;
    this.respCabinInst.instanceMatrix.needsUpdate = true;
    this.respWheelInst.instanceMatrix.needsUpdate = true;
    this.respLightRedInst.instanceMatrix.needsUpdate = true;
    this.respLightBlueInst.instanceMatrix.needsUpdate = true;
    const isFire = r.kind === 'firetruck';
    return {
      kind: 'responder',
      label: isFire ? 'Fire Truck' : 'Police Cruiser',
      x: r.x,
      y: r.y + (isFire ? 1.35 : 0.85),
      z: r.z,
      yaw: r.yaw,
      scaleX: isFire ? 2.55 : 2.05,
      scaleY: isFire ? 2.5 : 1.52,
      scaleZ: isFire ? 8.2 : 4.9,
      colorHex: isFire ? '#dc2626' : '#0f172a',
      accentHex: '#3b82f6',
      mass: isFire ? 5.2 : 2.4,
      organic: false,
      subKind: r.kind,
    };
  }

  private stepDebrisPool(
    pool: DebrisParticle[],
    inst: THREE.InstancedMesh,
    dt: number,
    getGroundHeightAt: (x: number, z: number) => number,
    goreLevel: GoreLevel
  ): void {
    let anyChanged = false;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        inst.setMatrixAt(i, this._zeroMatrix);
        continue;
      }

      p.vy -= p.gravity * dt;
      const dragPow = Math.pow(p.drag, dt * 60);
      p.vx *= dragPow;
      p.vy *= dragPow;
      p.vz *= dragPow;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      if (p.gravity > 0) {
        const gy = getGroundHeightAt(p.x, p.z);
        if (p.y < gy + 0.14) {
          p.y = gy + 0.14;
          if (p.splatOnGround && goreLevel !== 'off') {
            this.stampBloodDecal(p.x, gy, p.z, 0.75 + Math.random() * 0.95);
            p.active = false;
            inst.setMatrixAt(i, this._zeroMatrix);
            continue;
          }
          if (p.bounce > 0 && Math.abs(p.vy) > 1.4) {
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.72;
            p.vz *= 0.72;
          } else {
            p.vy = 0;
            p.vx *= 0.5;
            p.vz *= 0.5;
            p.vrx *= 0.5;
            p.vry *= 0.5;
            p.vrz *= 0.5;
          }
        }
      }

      const lifeT = p.age / p.maxAge;
      const grow = 1 + p.growRate * p.age;
      const fade = lifeT > 0.72 ? Math.max(0.01, (1 - lifeT) / 0.28) : 1.0;

      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.rotation.set(p.rx, p.ry, p.rz);
      this._dummy.scale.set(p.sx * grow * fade, p.sy * grow * fade, p.sz * grow * fade);
      this._dummy.updateMatrix();
      inst.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyChanged) inst.instanceMatrix.needsUpdate = true;
  }

  public update(ctx: GodModeEffectsContext): void {
    const dt = Math.min(ctx.dt, 0.05);
    this.frameCounter++;

    // 1. Update pooled particles
    this.stepDebrisPool(this.rubblePool, this.rubbleInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.glassPool, this.glassInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.woodPool, this.woodInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.wheelPool, this.wheelInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.firePool, this.fireInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.smokePool, this.smokeInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.splashPool, this.splashInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);
    this.stepDebrisPool(this.bloodPool, this.bloodInst, dt, ctx.getGroundHeightAt, ctx.goreLevel);

    // 2. Shockwave rings
    let swDirty = false;
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      swDirty = true;
      sw.age += dt;
      if (sw.age >= sw.maxAge) {
        sw.active = false;
        this.shockwaveInst.setMatrixAt(i, this._zeroMatrix);
        continue;
      }
      const t = sw.age / sw.maxAge;
      const r = 1.5 + sw.maxRadius * (1 - Math.pow(1 - t, 2.6));
      this._dummy.position.set(sw.x, sw.y, sw.z);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(r, 1, r);
      this._dummy.updateMatrix();
      this.shockwaveInst.setMatrixAt(i, this._dummy.matrix);
    }
    if (swDirty) this.shockwaveInst.instanceMatrix.needsUpdate = true;

    // 3. Flush dirty decal pools
    if (this.bloodDecalDirty) {
      this.bloodDecalInst.instanceMatrix.needsUpdate = true;
      this.bloodDecalDirty = false;
    }
    if (this.scorchDecalDirty) {
      this.scorchDecalInst.instanceMatrix.needsUpdate = true;
      this.scorchDecalDirty = false;
    }

    // 4. Sculpted Sky Traffic (Planes, Helicopters, Blimps — update every 2nd frame for Quest 3 90Hz savings)
    const updateAmbient = this.frameCounter % 2 === 0;
    if (updateAmbient) {
      const stepDt = dt * 2;
      for (let i = 0; i < this.skyCraft.length; i++) {
        const s = this.skyCraft[i];
        if (s.hijacked) continue;
        // News helicopters converge on God Mode chaos; others cruise around player's sky
        const targetCX = s.kind === 'news-heli' && ctx.chaosLevel > 0.15 ? ctx.chaosCenterX : ctx.playerPos.x;
        const targetCZ = s.kind === 'news-heli' && ctx.chaosLevel > 0.15 ? ctx.chaosCenterZ : ctx.playerPos.z;
        s.centerX = THREE.MathUtils.lerp(s.centerX, targetCX, 0.04);
        s.centerZ = THREE.MathUtils.lerp(s.centerZ, targetCZ, 0.04);
        s.angle += s.speed * stepDt;

        const rad = s.kind === 'news-heli' && ctx.chaosLevel > 0.15 ? 78 + (i % 3) * 26 : s.radius;
        s.x = s.centerX + Math.cos(s.angle) * rad;
        s.z = s.centerZ + Math.sin(s.angle) * rad;
        s.y =
          Math.max(ctx.getGroundHeightAt(s.x, s.z) + 46, s.altitude) +
          Math.sin(ctx.elapsed * 0.7 + i) * 3.5;
        s.yaw = -s.angle;

        this._dummy.position.set(s.x, s.y, s.z);
        this._dummy.scale.setScalar(1.0);

        if (s.kind === 'plane') {
          this._dummy.rotation.set(0, s.yaw, 0.14, 'YXZ');
          this._dummy.updateMatrix();
          this.skyPlaneInst.setMatrixAt(i, this._dummy.matrix);
          this.skyHeliInst.setMatrixAt(i, this._zeroMatrix);
          this.skyHeliRotorInst.setMatrixAt(i, this._zeroMatrix);
          this.skyBlimpInst.setMatrixAt(i, this._zeroMatrix);
        } else if (s.kind === 'blimp') {
          this._dummy.rotation.set(0, s.yaw, 0, 'YXZ');
          this._dummy.updateMatrix();
          this.skyBlimpInst.setMatrixAt(i, this._dummy.matrix);
          this.skyPlaneInst.setMatrixAt(i, this._zeroMatrix);
          this.skyHeliInst.setMatrixAt(i, this._zeroMatrix);
          this.skyHeliRotorInst.setMatrixAt(i, this._zeroMatrix);
        } else {
          this._dummy.rotation.set(0.06, s.yaw, 0, 'YXZ');
          this._dummy.updateMatrix();
          this.skyHeliInst.setMatrixAt(i, this._dummy.matrix);
          this.skyPlaneInst.setMatrixAt(i, this._zeroMatrix);
          this.skyBlimpInst.setMatrixAt(i, this._zeroMatrix);

          this._dummy.position.set(s.x, s.y + 1.82, s.z);
          this._dummy.rotation.set(0, ctx.elapsed * 26 + i, 0);
          this._dummy.updateMatrix();
          this.skyHeliRotorInst.setMatrixAt(i, this._dummy.matrix);
        }
      }
      this.skyPlaneInst.instanceMatrix.needsUpdate = true;
      this.skyHeliInst.instanceMatrix.needsUpdate = true;
      this.skyHeliRotorInst.instanceMatrix.needsUpdate = true;
      this.skyBlimpInst.instanceMatrix.needsUpdate = true;

      // 5. Sculpted Sea Traffic (Harbor Boats & Cargo Ships ONLY in deep open water)
      for (let i = 0; i < this.seaVessels.length; i++) {
        const v = this.seaVessels[i];
        if (v.hijacked || !ctx.hasWater) {
          this.seaHullInst.setMatrixAt(i, this._zeroMatrix);
          this.seaCabinInst.setMatrixAt(i, this._zeroMatrix);
          continue;
        }
        v.centerX = THREE.MathUtils.lerp(v.centerX, ctx.playerPos.x, 0.02);
        v.centerZ = THREE.MathUtils.lerp(v.centerZ, ctx.playerPos.z, 0.02);
        v.angle += v.speed * stepDt;
        v.x = v.centerX + Math.cos(v.angle) * v.radius;
        v.z = v.centerZ + Math.sin(v.angle) * v.radius;
        const bedY = ctx.getGroundHeightAt(v.x, v.z);
        const deepWater =
          bedY < ctx.waterLevel - 1.5 &&
          ctx.getGroundHeightAt(v.x + 12, v.z) < ctx.waterLevel - 1.0 &&
          ctx.getGroundHeightAt(v.x - 12, v.z) < ctx.waterLevel - 1.0;
        if (!deepWater) {
          this.seaHullInst.setMatrixAt(i, this._zeroMatrix);
          this.seaCabinInst.setMatrixAt(i, this._zeroMatrix);
          continue;
        }
        v.y = ctx.waterLevel + 0.12 + Math.sin(ctx.elapsed * 1.8 + i) * 0.14;
        v.yaw = -v.angle;
        const isCargo = v.kind === 'cargo';
        const sx = isCargo ? 2.0 : 1.0;
        const sy = isCargo ? 1.85 : 1.0;
        const sz = isCargo ? 2.15 : 1.0;

        this._dummy.position.set(v.x, v.y, v.z);
        this._dummy.rotation.set(Math.sin(ctx.elapsed * 1.4 + i) * 0.03, v.yaw, 0, 'YXZ');
        this._dummy.scale.set(sx, sy, sz);
        this._dummy.updateMatrix();
        this.seaHullInst.setMatrixAt(i, this._dummy.matrix);
        this.seaCabinInst.setMatrixAt(i, this._dummy.matrix);
      }
      this.seaHullInst.instanceMatrix.needsUpdate = true;
      this.seaCabinInst.instanceMatrix.needsUpdate = true;
    }

    // 6. Sculpted Emergency Responders (Police Cruisers & Fire Trucks with real cabins & 4 wheels)
    const desiredResp =
      ctx.chaosLevel > 0.12
        ? Math.min(RESPONDER_COUNT, Math.ceil(ctx.chaosLevel * RESPONDER_COUNT))
        : 0;
    let activeResp = 0;
    const flash = Math.floor(ctx.elapsed * 10) % 2 === 0;
    let respDirty = false;

    for (let i = 0; i < this.responders.length; i++) {
      const r = this.responders[i];
      if (r.hijacked) continue;
      if (i < desiredResp) {
        if (!r.active) {
          r.active = true;
          const spawnAng = r.orbitAngle + Math.random() * 0.6;
          r.x = ctx.chaosCenterX + Math.cos(spawnAng) * 145;
          r.z = ctx.chaosCenterZ + Math.sin(spawnAng) * 145;
          r.y = ctx.getGroundHeightAt(r.x, r.z);
        }
        activeResp++;
        respDirty = true;

        const targetX = ctx.chaosCenterX + Math.cos(r.orbitAngle) * r.orbitRadius;
        const targetZ = ctx.chaosCenterZ + Math.sin(r.orbitAngle) * r.orbitRadius;
        const dx = targetX - r.x;
        const dz = targetZ - r.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 3.5) {
          const step = Math.min(dist, r.speed * dt);
          r.x += (dx / dist) * step;
          r.z += (dz / dist) * step;
          r.yaw = Math.atan2(dx, dz);
        } else {
          r.yaw = Math.atan2(ctx.chaosCenterX - r.x, ctx.chaosCenterZ - r.z);
        }
        r.y = ctx.getGroundHeightAt(r.x, r.z);

        const isFire = r.kind === 'firetruck';
        const w = isFire ? 2.55 : 2.05;
        const bodyH = isFire ? 1.55 : 0.78;
        const cabH = isFire ? 0.92 : 0.64;
        const len = isFire ? 8.2 : 4.9;
        const wheelR = isFire ? 0.52 : 0.36;
        const baseY = r.y + wheelR * 0.78;

        const sinY = Math.sin(r.yaw);
        const cosY = Math.cos(r.yaw);

        // Sculpted chassis (Y in [0..1])
        this._dummy.position.set(r.x, baseY, r.z);
        this._dummy.rotation.set(0, r.yaw, 0);
        this._dummy.scale.set(w, bodyH, len);
        this._dummy.updateMatrix();
        this.respChassisInst.setMatrixAt(i, this._dummy.matrix);

        // Sculpted greenhouse cabin tucked into beltline
        const cabFwd = isFire ? len * 0.24 : -len * 0.05;
        this._dummy.position.set(
          r.x + sinY * cabFwd,
          baseY + bodyH * 0.94,
          r.z + cosY * cabFwd
        );
        this._dummy.rotation.set(0, r.yaw, 0);
        this._dummy.scale.set(w * 0.88, cabH, isFire ? len * 0.34 : len * 0.54);
        this._dummy.updateMatrix();
        this.respCabinInst.setMatrixAt(i, this._dummy.matrix);

        // 4 real rubber tires
        const wx = w * 0.46;
        const wz = len * 0.31;
        const wScale = wheelR / 0.36;
        for (let wi = 0; wi < 4; wi++) {
          const sx = wi % 2 === 0 ? -wx : wx;
          const sz = wi < 2 ? wz : -wz;
          this._dummy.position.set(
            r.x + cosY * sx + sinY * sz,
            r.y + wheelR,
            r.z - sinY * sx + cosY * sz
          );
          this._dummy.rotation.set(0, r.yaw, 0);
          this._dummy.scale.setScalar(wScale);
          this._dummy.updateMatrix();
          this.respWheelInst.setMatrixAt(i * 4 + wi, this._dummy.matrix);
        }

        // Flashing red/blue roof lightbar
        const roofY = baseY + bodyH * 0.94 + cabH * 0.96;
        const lightFwd = isFire ? len * 0.28 : -len * 0.03;
        const lx = r.x + sinY * lightFwd;
        const lz = r.z + cosY * lightFwd;
        const sideX = cosY * 0.34;
        const sideZ = -sinY * 0.34;

        this._dummy.position.set(lx - sideX, roofY, lz - sideZ);
        this._dummy.rotation.set(0, r.yaw, 0);
        this._dummy.scale.setScalar(flash ? 1.15 : 0.4);
        this._dummy.updateMatrix();
        this.respLightRedInst.setMatrixAt(i, this._dummy.matrix);

        this._dummy.position.set(lx + sideX, roofY, lz + sideZ);
        this._dummy.rotation.set(0, r.yaw, 0);
        this._dummy.scale.setScalar(flash ? 0.4 : 1.15);
        this._dummy.updateMatrix();
        this.respLightBlueInst.setMatrixAt(i, this._dummy.matrix);
      } else if (r.active) {
        r.active = false;
        respDirty = true;
        this.respChassisInst.setMatrixAt(i, this._zeroMatrix);
        this.respCabinInst.setMatrixAt(i, this._zeroMatrix);
        for (let w = 0; w < 4; w++) this.respWheelInst.setMatrixAt(i * 4 + w, this._zeroMatrix);
        this.respLightRedInst.setMatrixAt(i, this._zeroMatrix);
        this.respLightBlueInst.setMatrixAt(i, this._zeroMatrix);
      }
    }
    this.activeResponderCount = activeResp;
    if (respDirty) {
      this.respChassisInst.instanceMatrix.needsUpdate = true;
      this.respCabinInst.instanceMatrix.needsUpdate = true;
      this.respWheelInst.instanceMatrix.needsUpdate = true;
      this.respLightRedInst.instanceMatrix.needsUpdate = true;
      this.respLightBlueInst.instanceMatrix.needsUpdate = true;
    }
  }

  public reset(): void {
    const clearPool = (pool: DebrisParticle[], inst: THREE.InstancedMesh) => {
      for (let i = 0; i < pool.length; i++) {
        pool[i].active = false;
        inst.setMatrixAt(i, this._zeroMatrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    };
    clearPool(this.rubblePool, this.rubbleInst);
    clearPool(this.glassPool, this.glassInst);
    clearPool(this.woodPool, this.woodInst);
    clearPool(this.wheelPool, this.wheelInst);
    clearPool(this.firePool, this.fireInst);
    clearPool(this.smokePool, this.smokeInst);
    clearPool(this.splashPool, this.splashInst);
    clearPool(this.bloodPool, this.bloodInst);

    for (let i = 0; i < BLOOD_DECAL_MAX; i++) this.bloodDecalInst.setMatrixAt(i, this._zeroMatrix);
    this.bloodDecalInst.instanceMatrix.needsUpdate = true;
    this.bloodDecalCursor = 0;
    this.bloodDecalCount = 0;

    for (let i = 0; i < SCORCH_DECAL_MAX; i++) this.scorchDecalInst.setMatrixAt(i, this._zeroMatrix);
    this.scorchDecalInst.instanceMatrix.needsUpdate = true;
    this.scorchDecalCursor = 0;
    this.scorchDecalCount = 0;

    for (let i = 0; i < SHOCKWAVE_MAX; i++) {
      this.shockwaves[i].active = false;
      this.shockwaveInst.setMatrixAt(i, this._zeroMatrix);
    }
    this.shockwaveInst.instanceMatrix.needsUpdate = true;

    this.lightningLines.forEach((l) => {
      l.visible = false;
    });
    this.gravityWellGroup.visible = false;

    for (const s of this.skyCraft) s.hijacked = false;
    for (const v of this.seaVessels) v.hijacked = false;
    for (let i = 0; i < this.responders.length; i++) {
      this.responders[i].hijacked = false;
      this.responders[i].active = false;
      this.respChassisInst.setMatrixAt(i, this._zeroMatrix);
      this.respCabinInst.setMatrixAt(i, this._zeroMatrix);
      for (let w = 0; w < 4; w++) this.respWheelInst.setMatrixAt(i * 4 + w, this._zeroMatrix);
      this.respLightRedInst.setMatrixAt(i, this._zeroMatrix);
      this.respLightBlueInst.setMatrixAt(i, this._zeroMatrix);
    }
    this.respChassisInst.instanceMatrix.needsUpdate = true;
    this.respCabinInst.instanceMatrix.needsUpdate = true;
    this.respWheelInst.instanceMatrix.needsUpdate = true;
    this.respLightRedInst.instanceMatrix.needsUpdate = true;
    this.respLightBlueInst.instanceMatrix.needsUpdate = true;
    this.activeResponderCount = 0;
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

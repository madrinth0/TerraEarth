import { moverUniforms } from './moverGround';
import * as THREE from 'three';
import { REFLECTION_LAYER } from './planarReflection';
import type { GoreLevel } from '../types';
import { buildCarBody, buildCarCabin } from './carBody';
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
  | 'train'
  | 'responder'
  | 'boulder'
  | 'building-chunk'
  | 'asteroid'
  | 'planet';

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

export function buildSeatedPassengerGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const torso = new THREE.CylinderGeometry(0.18, 0.2, 0.44, 7);
  torso.scale(1.12, 1, 0.72);
  torso.translate(0, 0.22, 0);
  parts.push(torso);
  const head = new THREE.SphereGeometry(0.145, 8, 7);
  head.translate(0, 0.58, 0.02);
  parts.push(head);
  const hair = new THREE.SphereGeometry(0.155, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.6);
  hair.translate(0, 0.61, -0.01);
  parts.push(hair);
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
  skinHex?: string;
  pantsHex?: string;
  hairHex?: string;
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
  gravityScale?: number;
  bouncyPhysics?: boolean;
  isSpace?: boolean;
  isAlienPlanet?: boolean;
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
  tiltX: number;
  tiltZ: number;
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

const RUBBLE_MAX = 240;
const GLASS_MAX = 160;
const WOOD_MAX = 160;
const WHEEL_MAX = 80;
const FIRE_MAX = 110;
const FLASH_MAX = 24;
const SPARK_MAX = 260;
const SMOKE_MAX = 140;
const SPLASH_MAX = 96;
const BLOOD_PARTICLE_MAX = 320;
const BLOOD_DECAL_MAX = 384;
const SCORCH_DECAL_MAX = 160;
const SHOCKWAVE_MAX = 20;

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

const STAIN = { spatter: 0, pool: 1, smear: 2, wall: 3 } as const;

/** Every stain is drawn from its own seed: no texture, no repeats. It spreads or runs, then dries dark. */
function createBloodStainMaterial(clock: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: clock, uNight: moverUniforms.uNight },
    vertexShader: /* glsl */ `
      attribute vec4 aStain;
      varying vec2 vAt; varying vec4 vStain; varying vec3 vWorld; varying vec3 vUp; varying float vFar;
      void main() {
        vAt = position.xz * 2.0;
        vStain = aStain;
        vec4 world = modelMatrix * instanceMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vUp = normalize( mat3( modelMatrix ) * instanceMatrix[1].xyz );
        vec4 view = viewMatrix * world;
        vFar = 1.0 - smoothstep( 90.0, 150.0, - view.z );
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uNight;
      varying vec2 vAt; varying vec4 vStain; varying vec3 vWorld; varying vec3 vUp; varying float vFar;
      float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) + vStain.z ) * 43758.5453 ); }
      float noise( float x ) { float i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( hash( vec2( i, 3.0 ) ), hash( vec2( i + 1.0, 3.0 ) ), f ); }
      float blob( vec2 p, float size, float rough ) {
        float a = atan( p.y, p.x ), s = vStain.z;
        float edge = size * ( 1.0 + rough * ( 0.42 * sin( a * 2.0 + s ) + 0.3 * sin( a * 3.0 - s * 1.7 ) + 0.16 * sin( a * 7.0 + s * 3.1 ) + 0.1 * sin( a * 17.0 - s * 2.3 ) ) );
        return edge - length( p );
      }
      float drops( vec2 p, float cells, float reach ) {
        vec2 q = p * cells, id = floor( q );
        vec2 c = id + 0.25 + 0.5 * vec2( hash( id ), hash( id + 17.0 ) );
        float r = length( c / cells );
        if ( r > reach || hash( id + 5.0 ) < 0.25 + r * 0.6 ) return -1.0;
        vec2 out_ = normalize( c + 0.001 ), d = q - c;
        // Outlying drops are drawn out away from the middle.
        d = vec2( dot( d, out_ ) * 0.6, dot( d, vec2( -out_.y, out_.x ) ) );
        return ( ( 0.08 + 0.2 * hash( id + 9.0 ) ) * ( 1.15 - r ) - length( d ) ) / cells;
      }
      void main() {
        float age = uTime - vStain.x, kind = vStain.y, depth;
        if ( kind < 0.5 ) {
          depth = max( blob( vAt, 0.3, 0.38 ), max( drops( vAt, 6.0, 0.95 ), drops( vAt + 0.37, 11.0, 0.9 ) ) );
        } else if ( kind < 1.5 ) {
          depth = blob( vAt, 0.74 * ( 0.22 + 0.78 * ( 1.0 - exp( - age * 0.28 ) ) ), 0.2 );
        } else if ( kind < 2.5 ) {
          float streak = noise( vAt.x * 9.0 ) * 0.6 + noise( vAt.x * 23.0 + 7.0 ) * 0.4;
          depth = ( streak - 0.25 - 0.55 * abs( vAt.y ) - 0.5 * vAt.x * vAt.x ) * 0.35;
          depth = min( depth, 0.9 - abs( vAt.x ) );
        } else {
          vec2 q = vAt + vec2( 0.0, 0.42 );
          depth = max( blob( q, 0.27, 0.4 ), drops( q, 7.0, 0.55 ) );
          float lane = floor( vAt.x * 9.0 ), k = hash( vec2( lane, 21.0 ) );
          float run = -0.42 + ( 0.25 + 1.05 * k ) * ( 1.0 - exp( - age * 0.4 * ( 0.4 + k ) ) );
          float x = ( fract( vAt.x * 9.0 ) - 0.5 ) / 9.0;
          if ( abs( vAt.x ) < 0.24 && k > 0.35 && vAt.y > -0.42 ) depth = max( depth, min( 0.014 + 0.006 * smoothstep( run - 0.1, run, vAt.y ) - abs( x ), run - vAt.y ) );
        }
        float aa = max( fwidth( depth ), 0.004 );
        float cover = smoothstep( - aa, aa, depth ) * vFar;
        if ( cover < 0.01 ) discard;
        float thick = smoothstep( 0.0, 0.12, depth );
        float wet = 1.0 - smoothstep( 12.0, 70.0, age );
        vec3 color = mix( mix( vec3( 0.045, 0.012, 0.008 ), vec3( 0.02, 0.006, 0.004 ), thick ), mix( vec3( 0.105, 0.003, 0.003 ), vec3( 0.036, 0.001, 0.0015 ), thick ), wet );
        // The rim of a wet stain bulges, which is where it catches the light.
        vec3 normal = normalize( vUp + vec3( dFdx( depth ), 0.0, dFdy( depth ) ) * ( 1.0 - thick ) * 6.0 );
        vec3 toEye = normalize( cameraPosition - vWorld );
        float sky = pow( 1.0 - max( dot( normal, toEye ), 0.0 ), 4.0 );
        float sun = pow( max( dot( normal, normalize( toEye + vec3( 0.4, 0.8, 0.3 ) ) ), 0.0 ), 90.0 );
        color += wet * thick * ( sky * vec3( 0.07, 0.085, 0.1 ) + sun * 0.4 );
        gl_FragColor = vec4( color * mix( 1.0, 0.2, uNight ), cover * mix( 0.86, 0.97, thick ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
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
  private flashPool = createDebrisPool(FLASH_MAX);
  private sparkPool = createDebrisPool(SPARK_MAX);
  private smokePool = createDebrisPool(SMOKE_MAX);
  private splashPool = createDebrisPool(SPLASH_MAX);
  private bloodPool = createDebrisPool(BLOOD_PARTICLE_MAX);

  private rubbleCursor = 0;
  private glassCursor = 0;
  private woodCursor = 0;
  private wheelCursor = 0;
  private fireCursor = 0;
  private flashCursor = 0;
  private sparkCursor = 0;
  private smokeCursor = 0;
  private splashCursor = 0;
  private bloodCursor = 0;

  private rubbleInst: THREE.InstancedMesh;
  private glassInst: THREE.InstancedMesh;
  private woodInst: THREE.InstancedMesh;
  private wheelInst: THREE.InstancedMesh;
  private fireInst: THREE.InstancedMesh;
  private flashInst: THREE.InstancedMesh;
  private sparkInst: THREE.InstancedMesh;
  private smokeInst: THREE.InstancedMesh;
  private splashInst: THREE.InstancedMesh;
  private bloodInst: THREE.InstancedMesh;

  // Dynamic zero-GC explosion illumination flash light
  private explosionLight: THREE.PointLight;
  private explosionLightPower = 0;

  // Ring-buffered decals (zero memory leaks, polygonOffset prevents z-fighting)
  private bloodDecalInst: THREE.InstancedMesh;
  private bloodStain: THREE.InstancedBufferAttribute;
  private readonly bloodClock = { value: 0 };
  private readonly _basisX = new THREE.Vector3();
  private readonly _basisZ = new THREE.Vector3();
  private readonly _basis = new THREE.Matrix4();
  private bloodDecalCursor = 0;
  private bloodDecalCount = 0;
  private bloodDecalDirty = false;

  private scorchDecalInst: THREE.InstancedMesh;
  private scorchDecalCursor = 0;
  private scorchDecalCount = 0;
  private scorchDecalDirty = false;

  // Expanding feathered blast shockwaves
  private shockwaves: ShockwaveRing[] = [];
  private shockwaveInst: THREE.InstancedMesh;

  // God Power visuals: 3-strand branching Lightning arcs (2 hands) + Relativistic Black Hole Gravity Well
  private lightningLines: THREE.Line[];
  private lightningPositions: Float32Array[];
  private lightningForkLines: THREE.Line[];
  private lightningForkPositions: Float32Array[];
  private gravityWellGroup: THREE.Group;
  private gravityWellCore: THREE.Mesh;
  private gravityWellRing: THREE.Mesh;
  private gravityWellHalo: THREE.Mesh;

  // New Iconic God Power Visuals: Dual-Core Heat Vision Laser, Cryo Freeze Ray & EF5 Supercell Tornado
  private laserBeamGroups: THREE.Group[] = [];
  private laserImpactFlares: THREE.Mesh[] = [];
  private freezeBeamGroups: THREE.Group[] = [];
  private freezeImpactFlares: THREE.Mesh[] = [];
  private tornadoGroup: THREE.Group;
  private tornadoRings: THREE.Mesh[] = [];
  private readonly _beamStart = new THREE.Vector3();
  private readonly _beamEnd = new THREE.Vector3();
  private readonly _beamDir = new THREE.Vector3();
  private readonly _beamUp = new THREE.Vector3(0, 1, 0);
  private readonly _beamQuat = new THREE.Quaternion();

  // World Life Expansion: Sky Craft, Sea Vessels & Emergency Responders (all sculpted & grabbable!)
  private skyCraft: SkyCraftAgent[] = [];
  private skyPlaneInst: THREE.InstancedMesh;
  private skyHeliInst: THREE.InstancedMesh;
  private skyHeliRotorInst: THREE.InstancedMesh;
  private skyBlimpInst: THREE.InstancedMesh;
  private skyCrewInst: THREE.InstancedMesh;

  private seaVessels: SeaVesselAgent[] = [];
  private seaHullInst: THREE.InstancedMesh;
  private seaCabinInst: THREE.InstancedMesh;
  private seaCrewInst: THREE.InstancedMesh;

  private responders: GroundResponderAgent[] = [];
  private respChassisInst: THREE.InstancedMesh;
  private respCabinInst: THREE.InstancedMesh;
  private respCrewInst: THREE.InstancedMesh;
  private respWheelInst: THREE.InstancedMesh;
  private respLightRedInst: THREE.InstancedMesh;
  private respLightBlueInst: THREE.InstancedMesh;
  public activeResponderCount = 0;

  // Reusable zero-GC math scratch objects
  private readonly _dummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private readonly _zeroMatrix = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
  private readonly _normal = new THREE.Vector3();

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private frameCounter = 0;
  private suppressEarthTraffic = false;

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

    // Volumetric Multi-Plane Starred Fireball Clouds (textured turbulent plasma, NEVER flat monochrome balls!)
    const makeCrossBillboardGeo = (size: number): THREE.BufferGeometry => {
      const p1 = new THREE.PlaneGeometry(size, size);
      const p2 = new THREE.PlaneGeometry(size, size);
      p2.rotateY(Math.PI * 0.5);
      const p3 = new THREE.PlaneGeometry(size, size);
      p3.rotateX(Math.PI * 0.5);
      const merged = safeMergeGeometries([p1, p2, p3]);
      p1.dispose();
      p2.dispose();
      p3.dispose();
      return merged;
    };

    this.fireInst = makeInst(
      makeCrossBillboardGeo(2.4),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        map: textures.fireballVolumetric,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      FIRE_MAX
    );

    this.flashInst = makeInst(
      makeCrossBillboardGeo(3.2),
      new THREE.MeshBasicMaterial({
        color: '#fffbeb',
        map: textures.sparkEmber,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      FLASH_MAX
    );

    this.sparkInst = makeInst(
      new THREE.PlaneGeometry(0.45, 1.35),
      new THREE.MeshBasicMaterial({
        color: '#fde68a',
        map: textures.sparkEmber,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      SPARK_MAX
    );

    this.smokeInst = makeInst(
      makeCrossBillboardGeo(2.6),
      new THREE.MeshBasicMaterial({
        color: '#b8b4ae',
        map: textures.smokeVolumetric,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      SMOKE_MAX
    );

    // Dynamic pooled explosion flash light (illuminates nearby facades, roads & rubble!)
    this.explosionLight = new THREE.PointLight('#ff9a3c', 0, 140, 1.6);
    this.explosionLight.layers.enable(REFLECTION_LAYER);
    this.explosionLight.position.set(0, -999, 0);
    this.group.add(this.explosionLight);

    this.splashInst = makeInst(
      makeCrossBillboardGeo(0.95),
      new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        map: textures.smokeVolumetric,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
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
    this.bloodStain = new THREE.InstancedBufferAttribute(new Float32Array(BLOOD_DECAL_MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const stainGeo = decalGeo.clone().setAttribute('aStain', this.bloodStain);
    this.bloodDecalInst = makeInst(stainGeo, createBloodStainMaterial(this.bloodClock), BLOOD_DECAL_MAX);
    this.bloodDecalInst.renderOrder = 3;
    // Stains carry per-instance data that must stay lined up with their matrices.
    this.bloodDecalInst.userData.placesItself = true;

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

    // 4. Feathered Radial Supersonic Shockwave Planes (realistic textured blast wave, NO flat blue ring!)
    const ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: textures.shockwaveBlast,
      transparent: true,
      opacity: 0.85,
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
        maxAge: 0.72,
        maxRadius: 30,
        tiltX: 0,
        tiltZ: 0,
        color: new THREE.Color('#ffcf86'),
      });
    }

    // 5. Branching Multi-Strand Plasma Lightning Beams (main white-cyan bolt + 2 crackling forks per hand)
    this.lightningLines = [];
    this.lightningPositions = [];
    this.lightningForkLines = [];
    this.lightningForkPositions = [];
    for (let h = 0; h < 2; h++) {
      const posArr = new Float32Array(16 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const mat = new THREE.LineBasicMaterial({
        color: '#e0f7ff',
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
      });
      this.disposables.push(geo, mat);
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.group.add(line);
      this.lightningLines.push(line);
      this.lightningPositions.push(posArr);

      for (let f = 0; f < 2; f++) {
        const forkArr = new Float32Array(8 * 3);
        const fGeo = new THREE.BufferGeometry();
        fGeo.setAttribute('position', new THREE.BufferAttribute(forkArr, 3));
        const fMat = new THREE.LineBasicMaterial({
          color: f === 0 ? '#7dd3fc' : '#c084fc',
          transparent: true,
          opacity: 0.86,
          blending: THREE.AdditiveBlending,
        });
        this.disposables.push(fGeo, fMat);
        const fLine = new THREE.Line(fGeo, fMat);
        fLine.frustumCulled = false;
        fLine.visible = false;
        this.group.add(fLine);
        this.lightningForkLines.push(fLine);
        this.lightningForkPositions.push(forkArr);
      }
    }

    // 6. Relativistic Gravity Well / Black Hole (Event Horizon + Swirling Accretion Disk + Photon Lensing Halo)
    this.gravityWellGroup = new THREE.Group();
    this.gravityWellGroup.visible = false;
    const coreGeo = new THREE.SphereGeometry(2.4, 18, 14);
    const coreMat = new THREE.MeshBasicMaterial({ color: '#020108' });
    const accGeo = new THREE.PlaneGeometry(14.5, 14.5);
    accGeo.rotateX(-Math.PI * 0.44);
    const accMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: textures.accretionDisk,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloGeo = new THREE.PlaneGeometry(11.2, 11.2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#fdba74',
      map: textures.accretionDisk,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(coreGeo, coreMat, accGeo, accMat, haloGeo, haloMat);
    this.gravityWellCore = new THREE.Mesh(coreGeo, coreMat);
    this.gravityWellRing = new THREE.Mesh(accGeo, accMat);
    this.gravityWellHalo = new THREE.Mesh(haloGeo, haloMat);
    this.gravityWellGroup.add(this.gravityWellCore, this.gravityWellRing, this.gravityWellHalo);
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

    const crewGeo = buildSeatedPassengerGeo();
    const crewMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, metalness: 0.08 });
    this.skyCrewInst = makeInst(crewGeo, crewMat, SKY_CRAFT_COUNT * 2);
    const crewPalette = ['#1e3a8a', '#f97316', '#f8fafc', '#dc2626', '#0f766e', '#eab308', '#334155'];
    for (let i = 0; i < SKY_CRAFT_COUNT * 2; i++) {
      this._color.set(crewPalette[i % crewPalette.length]);
      this.skyCrewInst.setColorAt(i, this._color);
    }
    if (this.skyCrewInst.instanceColor) this.skyCrewInst.instanceColor.needsUpdate = true;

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

    // 8. World Life Expansion: Sculpted Sea Traffic (V-Bow Harbor Boats & Cargo Ships WITH Visible Deck Passengers!)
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
    this.seaCrewInst = makeInst(crewGeo, crewMat, SEA_VESSEL_COUNT * 4);
    for (let i = 0; i < SEA_VESSEL_COUNT * 4; i++) {
      this._color.set(crewPalette[(i * 3) % crewPalette.length]);
      this.seaCrewInst.setColorAt(i, this._color);
    }
    if (this.seaCrewInst.instanceColor) this.seaCrewInst.instanceColor.needsUpdate = true;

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

    // 9. Sculpted Emergency Responders (Police Cruisers & Fire Trucks with translucent cabins, crew & 4 wheels!)
    const respChassisMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.28,
      metalness: 0.58,
    });
    this.respChassisInst = makeInst(buildCarBody(), respChassisMat, RESPONDER_COUNT);

    const respCabinMat = new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      transparent: true,
      opacity: 0.58,
      roughness: 0.08,
      metalness: 0.72,
    });
    this.respCabinInst = makeInst(buildCarCabin(), respCabinMat, RESPONDER_COUNT);
    this.respCrewInst = makeInst(crewGeo, crewMat, RESPONDER_COUNT * 2);
    for (let i = 0; i < RESPONDER_COUNT * 2; i++) {
      this._color.set(i % 2 === 0 ? '#1e3a8a' : '#f59e0b');
      this.respCrewInst.setColorAt(i, this._color);
    }
    if (this.respCrewInst.instanceColor) this.respCrewInst.instanceColor.needsUpdate = true;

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

    // 10. Heat Vision Dual-Core Plasma Beams (2 hands) + Cryo Freeze Beams (2 hands)
    const beamUnitGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    beamUnitGeo.translate(0, 0.5, 0);
    this.disposables.push(beamUnitGeo);

    const laserCoreMat = new THREE.MeshBasicMaterial({
      color: '#fff7ed',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const laserSheathMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const freezeCoreMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const freezeSheathMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const impactFlareGeo = new THREE.SphereGeometry(1, 12, 10);
    this.disposables.push(laserCoreMat, laserSheathMat, freezeCoreMat, freezeSheathMat, impactFlareGeo);

    for (let h = 0; h < 2; h++) {
      const lg = new THREE.Group();
      lg.visible = false;
      const lCore = new THREE.Mesh(beamUnitGeo, laserCoreMat);
      lCore.scale.set(0.16, 1, 0.16);
      const lSheath = new THREE.Mesh(beamUnitGeo, laserSheathMat);
      lSheath.scale.set(0.55, 1, 0.55);
      lg.add(lCore, lSheath);
      this.group.add(lg);
      this.laserBeamGroups.push(lg);

      const lFlare = new THREE.Mesh(impactFlareGeo, laserSheathMat);
      lFlare.visible = false;
      this.group.add(lFlare);
      this.laserImpactFlares.push(lFlare);

      const fg = new THREE.Group();
      fg.visible = false;
      const fCore = new THREE.Mesh(beamUnitGeo, freezeCoreMat);
      fCore.scale.set(0.18, 1, 0.18);
      const fSheath = new THREE.Mesh(beamUnitGeo, freezeSheathMat);
      fSheath.scale.set(0.75, 1, 0.75);
      fg.add(fCore, fSheath);
      this.group.add(fg);
      this.freezeBeamGroups.push(fg);

      const fFlare = new THREE.Mesh(impactFlareGeo, freezeSheathMat);
      fFlare.visible = false;
      this.group.add(fFlare);
      this.freezeImpactFlares.push(fFlare);
    }

    // 11. EF5 Supercell Tornado Funnel (8 staggered twisting funnel tiers + dust collar)
    this.tornadoGroup = new THREE.Group();
    this.tornadoGroup.visible = false;
    const tornadoMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.92,
      metalness: 0.04,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const tornadoDustMat = new THREE.MeshStandardMaterial({
      color: '#78716c',
      roughness: 0.96,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(tornadoMat, tornadoDustMat);

    const tierCount = 8;
    for (let t = 0; t < tierCount; t++) {
      const f0 = t / tierCount;
      const f1 = (t + 1) / tierCount;
      const rBot = 4.2 + Math.pow(f0, 1.55) * 34;
      const rTop = 4.2 + Math.pow(f1, 1.55) * 34;
      const tierH = 18.5;
      const tierGeo = new THREE.CylinderGeometry(rTop, rBot, tierH, 16, 1, true);
      this.disposables.push(tierGeo);
      const ring = new THREE.Mesh(tierGeo, t === 0 ? tornadoDustMat : tornadoMat);
      ring.position.y = t * 16.5 + tierH * 0.5;
      this.tornadoGroup.add(ring);
      this.tornadoRings.push(ring);
    }
    this.group.add(this.tornadoGroup);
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

  public spawnExplosion(x: number, y: number, z: number, scale = 1.0, groundY = 0, isSpace = false): void {
    const s = Math.max(0.5, Math.min(4.5, scale));

    // 1. Dynamic warm explosion illumination flash (don't let a weaker distant blast hijack an active flash!)
    const nextPower = 18 * s;
    if (nextPower >= this.explosionLightPower * 0.85) {
      this.explosionLight.position.set(x, y + 2.5 * s, z);
      this.explosionLight.color.set('#ff9e44');
      this.explosionLight.distance = Math.min(360, 120 * s);
      this.explosionLightPower = Math.max(this.explosionLightPower, nextPower);
    }

    // 2. Blinding white-gold thermal flash core
    for (let i = 0; i < 2; i++) {
      this.flashCursor = this.spawnFromPool(
        this.flashPool,
        this.flashCursor,
        x + (Math.random() - 0.5) * 0.8 * s,
        y + 0.5 * s,
        z + (Math.random() - 0.5) * 0.8 * s,
        0,
        isSpace ? 0 : 1.5 * s,
        0,
        2.2 * s,
        2.2 * s,
        2.2 * s,
        0.26 + i * 0.12,
        0,
        0.92,
        0,
        8.5 * s
      );
    }

    // 3. Multi-layered turbulent volumetric fireball clouds
    const fireCount = Math.min(18, Math.round(9 * s));
    for (let i = 0; i < fireCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const elev = isSpace ? (Math.random() - 0.5) * 2.0 : 0.35 + Math.random() * 0.85;
      const spd = (2.5 + Math.random() * 11) * s;
      this.fireCursor = this.spawnFromPool(
        this.firePool,
        this.fireCursor,
        x + (Math.random() - 0.5) * 1.8 * s,
        y + (isSpace ? (Math.random() - 0.5) * 1.8 * s : Math.random() * 1.5 * s),
        z + (Math.random() - 0.5) * 1.8 * s,
        Math.cos(a) * spd,
        elev * (5.0 + Math.random() * 7.0) * s,
        Math.sin(a) * spd,
        1.35 * s,
        1.35 * s,
        1.35 * s,
        0.65 + Math.random() * 0.55,
        isSpace ? 0 : -3.2,
        0.93,
        0,
        3.4 * s
      );
    }

    // 4. Supersonic incandescent sparks & ember streaks showering outward
    this.spawnSparks(x, y + 0.6 * s, z, Math.min(34, Math.round(16 * s)), 22 * s, '#fde68a', isSpace);

    // 5. Billowing volumetric dark soot & ash smoke plumes
    const smokeCount = Math.min(18, Math.round(10 * s));
    for (let i = 0; i < smokeCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (1.5 + Math.random() * 7.5) * s;
      this.smokeCursor = this.spawnFromPool(
        this.smokePool,
        this.smokeCursor,
        x + (Math.random() - 0.5) * 2.4 * s,
        y + (isSpace ? (Math.random() - 0.5) * 2.4 * s : 1.0 * s),
        z + (Math.random() - 0.5) * 2.4 * s,
        Math.cos(a) * spd,
        isSpace ? (Math.random() - 0.5) * 8 * s : (4.5 + Math.random() * 7.5) * s,
        Math.sin(a) * spd,
        1.7 * s,
        1.7 * s,
        1.7 * s,
        2.1 + Math.random() * 1.6,
        isSpace ? 0 : -2.2,
        0.96,
        0,
        2.1 * s
      );
    }

    // 6. Concrete/magma rubble + realistic warm golden-amber blast wave + ground scorch
    this.spawnConcreteDebris(x, y, z, Math.round(12 * s), 15 * s);
    this.spawnShockwave(x, isSpace ? y : Math.max(y, groundY + 0.25), z, 20 * s, '#ffbe6b');
    if (!isSpace) {
      this.stampScorchDecal(x, groundY, z, 6.0 * s);
    }
  }

  public spawnSparks(
    x: number,
    y: number,
    z: number,
    count = 16,
    speed = 18,
    colorHex = '#fde68a',
    isSpace = false
  ): void {
    this._color.set(colorHex);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.9);
      const vy = isSpace ? (Math.random() - 0.5) * speed * 1.4 : 4 + Math.random() * speed * 0.85;
      const idx = this.sparkCursor % this.sparkPool.length;
      this.sparkCursor = this.spawnFromPool(
        this.sparkPool,
        this.sparkCursor,
        x + (Math.random() - 0.5) * 1.2,
        y + (Math.random() - 0.5) * 1.2,
        z + (Math.random() - 0.5) * 1.2,
        Math.cos(a) * spd,
        vy,
        Math.sin(a) * spd,
        0.45 + Math.random() * 0.55,
        1.0 + Math.random() * 1.4,
        0.45 + Math.random() * 0.55,
        0.45 + Math.random() * 0.65,
        isSpace ? 0 : 16,
        0.97,
        0.42
      );
      this.sparkInst.setColorAt(idx, this._color);
    }
    if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
  }

  public spawnMeteorTrail(x: number, y: number, z: number, radius: number, isSpace = false): void {
    const r = Math.max(1.2, radius);
    // Fiery turbulent plasma envelope behind meteor
    this.fireCursor = this.spawnFromPool(
      this.firePool,
      this.fireCursor,
      x + (Math.random() - 0.5) * r * 0.7,
      y + (Math.random() - 0.5) * r * 0.7,
      z + (Math.random() - 0.5) * r * 0.7,
      (Math.random() - 0.5) * 4,
      isSpace ? (Math.random() - 0.5) * 4 : 3 + Math.random() * 4,
      (Math.random() - 0.5) * 4,
      r * 0.95,
      r * 0.95,
      r * 0.95,
      0.34 + Math.random() * 0.24,
      isSpace ? 0 : -1.5,
      0.92,
      0,
      1.6
    );
    // Trailing dark atmospheric soot plume
    this.smokeCursor = this.spawnFromPool(
      this.smokePool,
      this.smokeCursor,
      x + (Math.random() - 0.5) * r * 0.9,
      y + (Math.random() - 0.5) * r * 0.9,
      z + (Math.random() - 0.5) * r * 0.9,
      (Math.random() - 0.5) * 5,
      isSpace ? (Math.random() - 0.5) * 5 : 2 + Math.random() * 3,
      (Math.random() - 0.5) * 5,
      r * 1.1,
      r * 1.1,
      r * 1.1,
      1.15 + Math.random() * 0.75,
      isSpace ? 0 : -1.2,
      0.95,
      0,
      1.4
    );
    // Glowing ablated rock embers
    this.spawnSparks(x, y, z, 3, 12, '#fb923c', isSpace);
  }

  public spawnWaterGeyser(x: number, y: number, z: number): void {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const spread = 0.6 + Math.random() * 2.8;
      this.splashCursor = this.spawnFromPool(
        this.splashPool,
        this.splashCursor,
        x + (Math.random() - 0.5) * 0.4,
        y + 0.4,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * spread,
        11 + Math.random() * 11,
        Math.sin(a) * spread,
        0.75 + Math.random() * 0.65,
        1.1 + Math.random() * 0.9,
        0.75 + Math.random() * 0.65,
        1.2 + Math.random() * 0.8,
        19,
        0.985,
        0.18,
        0.8
      );
    }
  }

  public spawnSpaceCollisionVFX(
    x: number,
    y: number,
    z: number,
    scale = 2.5,
    accentHex = '#fb923c'
  ): void {
    const s = Math.max(1.2, Math.min(18, scale));
    // Massive supernova flash + dual perpendicular cosmic plasma shockwaves!
    this.explosionLight.position.set(x, y, z);
    this.explosionLight.color.set('#fff3c4');
    this.explosionLight.distance = Math.min(1200, 180 * s);
    this.explosionLightPower = Math.max(this.explosionLightPower, 28 * Math.min(5, s));

    for (let i = 0; i < 3; i++) {
      this.flashCursor = this.spawnFromPool(
        this.flashPool,
        this.flashCursor,
        x,
        y,
        z,
        0,
        0,
        0,
        3.5 * s,
        3.5 * s,
        3.5 * s,
        0.48 + i * 0.16,
        0,
        0.94,
        0,
        10 * s
      );
    }

    // 3D omni-directional fireball & magma cloud in zero-G
    const fireN = Math.min(26, Math.round(12 + s * 2.5));
    for (let i = 0; i < fireN; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const spd = (8 + Math.random() * 26) * Math.min(4, s * 0.55);
      this.fireCursor = this.spawnFromPool(
        this.firePool,
        this.fireCursor,
        x + (Math.random() - 0.5) * s * 2.5,
        y + (Math.random() - 0.5) * s * 2.5,
        z + (Math.random() - 0.5) * s * 2.5,
        Math.sin(ph) * Math.cos(th) * spd,
        Math.cos(ph) * spd,
        Math.sin(ph) * Math.sin(th) * spd,
        2.2 * s,
        2.2 * s,
        2.2 * s,
        1.1 + Math.random() * 0.9,
        0,
        0.96,
        0,
        2.5 * s
      );
    }

    // Cosmic dust & molten rock debris cloud
    this.spawnSparks(x, y, z, 42, 38 * Math.min(3.5, s * 0.45), '#fde68a', true);
    this.spawnSparks(x, y, z, 24, 28 * Math.min(3.5, s * 0.45), accentHex, true);
    this.spawnConcreteDebris(x, y, z, 28, 30 * Math.min(3.5, s * 0.45));

    // Equatorial + tilted perpendicular cosmic shockwaves
    this.spawnShockwave(x, y, z, 28 * s, '#ffd28a', 0, 0);
    this.spawnShockwave(x, y, z, 24 * s, accentHex, Math.PI * 0.46, Math.random() * Math.PI);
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

  /** Sprays along `push`, the velocity carried through the impact; without one it bursts evenly. */
  public spawnBloodBurst(
    x: number,
    y: number,
    z: number,
    goreLevel: GoreLevel,
    intensity = 1.0,
    groundY?: number,
    pushX = 0,
    pushY = 0,
    pushZ = 0
  ): void {
    if (goreLevel === 'off') {
      // Clean arcade-safe impact sparks instead of gore
      this.spawnSparks(x, y, z, Math.round(6 * intensity), 10, '#fde68a', false);
      return;
    }
    const isMax = goreLevel === 'max';
    const force = Math.min(2.2, intensity);
    const count = Math.min(90, Math.max(8, Math.round((isMax ? 38 : 14) * force)));
    const speed = Math.hypot(pushX, pushY, pushZ);
    const carry = speed > 1 ? Math.min(1, 14 / speed) * 0.62 : 0;

    for (let i = 0; i < count; i++) {
      // A few heavy drops travel far; most are fine and fall short.
      const fine = Math.random();
      const a = Math.random() * Math.PI * 2;
      const spread = (1.2 + Math.random() * (isMax ? 5.4 : 3.4)) * force;
      const along = carry * (0.35 + Math.random() * 1.1);
      const size = (0.12 + (1 - fine) ** 3 * 0.42) * (isMax ? 1.2 : 0.9);
      this.bloodCursor = this.spawnFromPool(
        this.bloodPool,
        this.bloodCursor,
        x + (Math.random() - 0.5) * 0.3,
        y + (Math.random() - 0.3) * 0.5,
        z + (Math.random() - 0.5) * 0.3,
        Math.cos(a) * spread + pushX * along,
        1.4 + Math.random() * (isMax ? 5.6 : 3.4) + Math.max(0, pushY) * along,
        Math.sin(a) * spread + pushZ * along,
        size,
        size,
        size,
        2.6,
        15,
        fine > 0.6 ? 0.955 : 0.985,
        0,
        0,
        fine < 0.72
      );
    }

    if (groundY !== undefined && y - groundY < 4) {
      const flat = Math.hypot(pushX, pushZ);
      this.stampBloodDecal(x, groundY, z, (isMax ? 1.9 : 1.2) * force, 0, 1, 0, 'spatter', pushX, 0, pushZ, 1 + Math.min(1.1, flat * 0.06));
      if (isMax) this.stampBloodDecal(x, groundY, z, 1.1 * force, 0, 1, 0, 'pool');
    }
  }

  /** Marks a surface with normal `n`. The stain points along `d`: spatter flies that way, smears drag, wall blood runs down it. */
  /** Wipes every stain and droplet, for when gore is switched off mid-session. */
  public clearBlood(): void {
    for (let i = 0; i < BLOOD_DECAL_MAX; i++) this.bloodDecalInst.setMatrixAt(i, this._zeroMatrix);
    this.bloodDecalInst.instanceMatrix.needsUpdate = true;
    this.bloodDecalCursor = 0;
    this.bloodDecalCount = 0;
    for (const p of this.bloodPool) p.active = false;
  }

  public stampBloodDecal(
    x: number,
    y: number,
    z: number,
    size: number,
    nx = 0,
    ny = 1,
    nz = 0,
    kind: keyof typeof STAIN = 'spatter',
    dx = 0,
    dy = 0,
    dz = 0,
    stretch = 1
  ): void {
    const idx = this.bloodDecalCursor % BLOOD_DECAL_MAX;
    this.bloodDecalCursor = (idx + 1) % BLOOD_DECAL_MAX;
    this.bloodDecalCount = Math.min(BLOOD_DECAL_MAX, this.bloodDecalCount + 1);

    const normal = this._normal.set(nx, ny, nz).normalize();
    const forward = this._basisZ.set(dx, dy, dz);
    forward.addScaledVector(normal, -forward.dot(normal));
    if (forward.lengthSq() < 0.01) {
      const a = Math.random() * Math.PI * 2;
      forward.set(Math.cos(a), 0, Math.sin(a));
      forward.addScaledVector(normal, -forward.dot(normal));
    }
    forward.normalize();
    this._basis.makeBasis(this._basisX.crossVectors(normal, forward), normal, forward);

    this._dummy.position.set(x, y, z).addScaledVector(normal, 0.03 + (idx % 8) * 0.002);
    this._dummy.quaternion.setFromRotationMatrix(this._basis);
    this._dummy.scale.set(size, 1, size * stretch);
    this._dummy.updateMatrix();
    this.bloodStain.setXYZW(idx, this.bloodClock.value, STAIN[kind], Math.random() * 100, 0);
    this.bloodDecalInst.setMatrixAt(idx, this._dummy.matrix);
    this.bloodDecalDirty = true;
  }

  public stampScorchDecal(x: number, y: number, z: number, radius: number): void {
    // Do not stamp permanent black scorch craters onto ocean/river water surfaces
    if (y < -1.2) return;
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

  public spawnShockwave(
    x: number,
    y: number,
    z: number,
    maxRadius: number,
    colorHex = '#ffbe6b',
    tiltX = 0,
    tiltZ = 0
  ): void {
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) {
        sw.active = true;
        sw.x = x;
        sw.y = y + 0.14;
        sw.z = z;
        sw.age = 0;
        sw.maxAge = 0.72;
        sw.maxRadius = maxRadius;
        sw.tiltX = tiltX;
        sw.tiltZ = tiltZ;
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
    const fork0 = this.lightningForkLines[handIdx * 2];
    const fork1 = this.lightningForkLines[handIdx * 2 + 1];
    line.visible = active;
    fork0.visible = active;
    fork1.visible = active;
    if (!active) return;

    const arr = this.lightningPositions[handIdx];
    const segs = 16;
    const dist = Math.hypot(endX - startX, endY - startY, endZ - startZ);
    const jitter = Math.min(4.2, Math.max(0.22, dist * 0.065));
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const env = Math.sin(t * Math.PI);
      arr[i * 3] = startX + (endX - startX) * t + (Math.random() - 0.5) * jitter * env;
      arr[i * 3 + 1] = startY + (endY - startY) * t + (Math.random() - 0.5) * jitter * env;
      arr[i * 3 + 2] = startZ + (endZ - startZ) * t + (Math.random() - 0.5) * jitter * env;
    }
    (line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // 2 crackling side forks branching off mid-bolt
    for (let f = 0; f < 2; f++) {
      const fLine = f === 0 ? fork0 : fork1;
      const fArr = this.lightningForkPositions[handIdx * 2 + f];
      const anchorIdx = f === 0 ? 5 : 9;
      const ax = arr[anchorIdx * 3];
      const ay = arr[anchorIdx * 3 + 1];
      const az = arr[anchorIdx * 3 + 2];
      const spread = Math.min(10, dist * 0.22);
      const fx = endX + (Math.random() - 0.5) * spread;
      const fy = endY + (Math.random() - 0.3) * spread * 0.7;
      const fz = endZ + (Math.random() - 0.5) * spread;
      for (let s = 0; s < 8; s++) {
        const t = s / 7;
        const env = Math.sin(t * Math.PI);
        fArr[s * 3] = ax + (fx - ax) * t + (Math.random() - 0.5) * jitter * 0.85 * env;
        fArr[s * 3 + 1] = ay + (fy - ay) * t + (Math.random() - 0.5) * jitter * 0.85 * env;
        fArr[s * 3 + 2] = az + (fz - az) * t + (Math.random() - 0.5) * jitter * 0.85 * env;
      }
      (fLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    // Emit crackling plasma sparks at strike point
    if (Math.random() < 0.45) {
      this.spawnSparks(endX, endY, endZ, 2, 14, '#7dd3fc', false);
    }
  }

  public setGravityWellVisual(active: boolean, x = 0, y = 0, z = 0, elapsed = 0, strength = 1): void {
    this.gravityWellGroup.visible = active;
    if (!active) return;
    this.gravityWellGroup.position.set(x, y, z);
    const pulse = (0.94 + Math.sin(elapsed * 8.5) * 0.1) * Math.max(0.65, strength);
    this.gravityWellCore.scale.setScalar(pulse);
    this.gravityWellRing.scale.setScalar(pulse * 1.25);
    this.gravityWellRing.rotation.y = elapsed * 4.8;
    this.gravityWellRing.rotation.x = Math.sin(elapsed * 1.9) * 0.22;
    this.gravityWellHalo.scale.setScalar(pulse * 1.15);
    this.gravityWellHalo.rotation.z = -elapsed * 3.2;
    this.gravityWellHalo.rotation.y = elapsed * 1.4;
    if (Math.random() < 0.35) {
      const a = Math.random() * Math.PI * 2;
      const r = 10 * pulse;
      const sparkIdx = this.sparkCursor;
      this.sparkCursor = this.spawnFromPool(
        this.sparkPool,
        this.sparkCursor,
        x + Math.cos(a) * r,
        y + (Math.random() - 0.5) * 4 * pulse,
        z + Math.sin(a) * r,
        -Math.cos(a) * 14 - Math.sin(a) * 10,
        (Math.random() - 0.5) * 3,
        -Math.sin(a) * 14 + Math.cos(a) * 10,
        0.4,
        0.95,
        0.4,
        0.55,
        0,
        0.96,
        0
      );
      this.sparkInst.setColorAt(sparkIdx, this._color.set('#93c5fd'));
      if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
    }
  }

  public setLaserBeam(
    handIdx: 0 | 1,
    active: boolean,
    startX = 0,
    startY = 0,
    startZ = 0,
    endX = 0,
    endY = 0,
    endZ = 0,
    elapsed = 0
  ): void {
    const g = this.laserBeamGroups[handIdx];
    const flare = this.laserImpactFlares[handIdx];
    g.visible = active;
    flare.visible = active;
    if (!active) return;

    this._beamStart.set(startX, startY, startZ);
    this._beamEnd.set(endX, endY, endZ);
    this._beamDir.subVectors(this._beamEnd, this._beamStart);
    const len = Math.max(0.2, this._beamDir.length());
    this._beamDir.divideScalar(len);
    this._beamQuat.setFromUnitVectors(this._beamUp, this._beamDir);

    g.position.copy(this._beamStart);
    g.quaternion.copy(this._beamQuat);
    const pulse = 1 + Math.sin(elapsed * 45 + handIdx * 3) * 0.16;
    g.scale.set(pulse, len, pulse);

    flare.position.copy(this._beamEnd);
    flare.scale.setScalar(1.35 + Math.sin(elapsed * 38) * 0.35);

    this.explosionLight.position.set(endX, endY + 2.0, endZ);
    this.explosionLight.color.set('#ff5522');
    this.explosionLight.distance = 85;
    this.explosionLightPower = Math.max(this.explosionLightPower, 10);

    if (Math.random() < 0.65) {
      this.spawnSparks(endX, endY, endZ, 3, 20, '#fb923c', false);
    }
  }

  public setFreezeBeam(
    handIdx: 0 | 1,
    active: boolean,
    startX = 0,
    startY = 0,
    startZ = 0,
    endX = 0,
    endY = 0,
    endZ = 0,
    elapsed = 0
  ): void {
    const g = this.freezeBeamGroups[handIdx];
    const flare = this.freezeImpactFlares[handIdx];
    g.visible = active;
    flare.visible = active;
    if (!active) return;

    this._beamStart.set(startX, startY, startZ);
    this._beamEnd.set(endX, endY, endZ);
    this._beamDir.subVectors(this._beamEnd, this._beamStart);
    const len = Math.max(0.2, this._beamDir.length());
    this._beamDir.divideScalar(len);
    this._beamQuat.setFromUnitVectors(this._beamUp, this._beamDir);

    g.position.copy(this._beamStart);
    g.quaternion.copy(this._beamQuat);
    const pulse = 1 + Math.sin(elapsed * 26 + handIdx * 2) * 0.12;
    g.scale.set(pulse, len, pulse);

    flare.position.copy(this._beamEnd);
    flare.scale.setScalar(1.8 + Math.sin(elapsed * 22) * 0.3);

    if (Math.random() < 0.55) {
      this.spawnSparks(endX, endY, endZ, 2, 12, '#7dd3fc', false);
    }
  }

  public spawnIceBurst(x: number, y: number, z: number, count = 14): void {
    this.spawnSparks(x, y, z, count, 18, '#bae6fd', false);
    this.spawnShockwave(x, y, z, 11, '#7dd3fc');
  }

  public setTornadoVisual(
    active: boolean,
    x = 0,
    y = 0,
    z = 0,
    elapsed = 0,
    intensity = 1.0
  ): void {
    this.tornadoGroup.visible = active;
    if (!active) return;

    this.tornadoGroup.position.set(x, y, z);
    const env = THREE.MathUtils.clamp(intensity, 0.15, 1.35);
    for (let i = 0; i < this.tornadoRings.length; i++) {
      const ring = this.tornadoRings[i];
      const hNorm = i / this.tornadoRings.length;
      const swayX = Math.sin(elapsed * 2.1 + hNorm * 3.4) * (2.5 + hNorm * 12.5);
      const swayZ = Math.cos(elapsed * 1.85 + hNorm * 2.9) * (2.5 + hNorm * 12.5);
      ring.position.x = swayX;
      ring.position.z = swayZ;
      ring.rotation.y = elapsed * (6.5 - hNorm * 3.2) * (i % 2 === 0 ? 1 : -0.85);
      ring.scale.set(env * (0.94 + Math.sin(elapsed * 5 + i) * 0.08), env, env * (0.94 + Math.cos(elapsed * 5 + i) * 0.08));
    }

    // Swirling ground dust & lifted vortex sparks
    if (Math.random() < 0.72) {
      const a = Math.random() * Math.PI * 2;
      const r = 4.5 + Math.random() * 14 * env;
      this.smokeCursor = this.spawnFromPool(
        this.smokePool,
        this.smokeCursor,
        x + Math.cos(a) * r,
        y + 1.5 + Math.random() * 14,
        z + Math.sin(a) * r,
        -Math.sin(a) * 18,
        14 + Math.random() * 18,
        Math.cos(a) * 18,
        2.4,
        2.4,
        2.4,
        1.15,
        -2.5,
        0.96,
        0,
        1.8
      );
    }
  }

  /**
   * Finds & hijacks the nearest ambient Sky Craft, Sea Vessel, or Emergency Responder!
   */
  public hijackNearestAmbientEntity(
    origin: THREE.Vector3,
    rayDir: THREE.Vector3 | null,
    maxDist: number
  ): GrabbableEntitySpec | null {
    if (this.suppressEarthTraffic) return null;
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
      this.skyCrewInst.setMatrixAt(bestIdx * 2, this._zeroMatrix);
      this.skyCrewInst.setMatrixAt(bestIdx * 2 + 1, this._zeroMatrix);
      this.skyPlaneInst.instanceMatrix.needsUpdate = true;
      this.skyHeliInst.instanceMatrix.needsUpdate = true;
      this.skyHeliRotorInst.instanceMatrix.needsUpdate = true;
      this.skyBlimpInst.instanceMatrix.needsUpdate = true;
      this.skyCrewInst.instanceMatrix.needsUpdate = true;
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
      for (let c = 0; c < 4; c++) this.seaCrewInst.setMatrixAt(bestIdx * 4 + c, this._zeroMatrix);
      this.seaHullInst.instanceMatrix.needsUpdate = true;
      this.seaCabinInst.instanceMatrix.needsUpdate = true;
      this.seaCrewInst.instanceMatrix.needsUpdate = true;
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
    this.respCrewInst.setMatrixAt(bestIdx * 2, this._zeroMatrix);
    this.respCrewInst.setMatrixAt(bestIdx * 2 + 1, this._zeroMatrix);
    for (let w = 0; w < 4; w++) this.respWheelInst.setMatrixAt(bestIdx * 4 + w, this._zeroMatrix);
    this.respLightRedInst.setMatrixAt(bestIdx, this._zeroMatrix);
    this.respLightBlueInst.setMatrixAt(bestIdx, this._zeroMatrix);
    this.respChassisInst.instanceMatrix.needsUpdate = true;
    this.respCabinInst.instanceMatrix.needsUpdate = true;
    this.respCrewInst.instanceMatrix.needsUpdate = true;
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
    goreLevel: GoreLevel,
    gravityScale = 1.0,
    bouncyPhysics = false,
    isSpace = false,
    isFireThermal = false
  ): void {
    let anyChanged = false;
    let colorDirty = false;
    const effGravScale = isSpace ? 0 : gravityScale;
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

      const gStep = p.gravity > 0 ? p.gravity * effGravScale : p.gravity * (isSpace ? 0 : 1);
      p.vy -= gStep * dt;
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

      if (!isSpace && p.gravity > 0) {
        const gy = getGroundHeightAt(p.x, p.z);
        if (p.y < gy + 0.14) {
          p.y = gy + 0.14;
          if (p.splatOnGround && goreLevel !== 'off') {
            // Drops landing at a slant leave long marks; the slope tilts them.
            const flat = Math.hypot(p.vx, p.vz);
            const sx = gy - getGroundHeightAt(p.x + 0.5, p.z), sz = gy - getGroundHeightAt(p.x, p.z + 0.5);
            const steep = Math.abs(sx) + Math.abs(sz) > 1.2;
            this.stampBloodDecal(p.x, gy, p.z, 0.1 + p.sx * 1.15, steep ? 0 : sx * 2, 1, steep ? 0 : sz * 2, 'spatter', p.vx, 0, p.vz, 1 + Math.min(2.2, flat * 0.28));
            p.active = false;
            inst.setMatrixAt(i, this._zeroMatrix);
            continue;
          }
          const bounceRest = bouncyPhysics ? Math.max(0.84, p.bounce) : p.bounce;
          if (bounceRest > 0 && Math.abs(p.vy) > 1.4) {
            p.vy = -p.vy * bounceRest;
            p.vx *= bouncyPhysics ? 0.92 : 0.72;
            p.vz *= bouncyPhysics ? 0.92 : 0.72;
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
      const fade = lifeT > 0.65 ? Math.max(0.01, (1 - lifeT) / 0.35) : 1.0;

      if (isFireThermal) {
        // Thermal cooling: blinding white-gold -> blazing orange -> deep ember crimson
        if (lifeT < 0.25) this._color.set('#fffbeb');
        else if (lifeT < 0.6) this._color.set('#ff8c24');
        else this._color.set('#b91c1c');
        inst.setColorAt(i, this._color);
        colorDirty = true;
      }

      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.rotation.set(p.rx, p.ry, p.rz);
      this._dummy.scale.set(p.sx * grow * fade, p.sy * grow * fade, p.sz * grow * fade);
      if (pool === this.bloodPool) {
        // Drops in flight stretch along their path.
        const pace = Math.hypot(p.vx, p.vy, p.vz);
        this._dummy.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
        this._dummy.scale.z *= 1 + Math.min(4, pace * 0.32);
      }
      this._dummy.updateMatrix();
      inst.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyChanged) inst.instanceMatrix.needsUpdate = true;
    if (colorDirty && inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  public update(ctx: GodModeEffectsContext): void {
    const dt = Math.min(ctx.dt, 0.05);
    this.frameCounter++;
    this.bloodClock.value += dt;
    const gScale = ctx.gravityScale ?? 1.0;
    const bouncy = Boolean(ctx.bouncyPhysics);
    const isSpace = Boolean(ctx.isSpace);

    // Decay dynamic explosion flash light smoothly
    if (this.explosionLightPower > 0.05) {
      this.explosionLightPower = Math.max(0, this.explosionLightPower - dt * 42);
      this.explosionLight.intensity = this.explosionLightPower;
    } else if (this.explosionLight.intensity > 0) {
      this.explosionLight.intensity = 0;
    }

    // 1. Update pooled volumetric particles & debris
    this.stepDebrisPool(this.rubblePool, this.rubbleInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.glassPool, this.glassInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.woodPool, this.woodInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.wheelPool, this.wheelInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.firePool, this.fireInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, false, isSpace, true);
    this.stepDebrisPool(this.flashPool, this.flashInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, 0, false, isSpace);
    this.stepDebrisPool(this.sparkPool, this.sparkInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.smokePool, this.smokeInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, false, isSpace);
    this.stepDebrisPool(this.splashPool, this.splashInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, false, isSpace);
    this.stepDebrisPool(this.bloodPool, this.bloodInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, false, isSpace);

    // 2. Feathered radial blast shockwaves (supports horizontal ground waves + tilted 3D cosmic rings!)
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
      const r = 1.6 + sw.maxRadius * (1 - Math.pow(1 - t, 2.4));
      this._dummy.position.set(sw.x, sw.y, sw.z);
      this._dummy.rotation.set(sw.tiltX, t * 0.9, sw.tiltZ);
      this._dummy.scale.set(r, 1, r);
      this._dummy.updateMatrix();
      this.shockwaveInst.setMatrixAt(i, this._dummy.matrix);
    }
    if (swDirty) this.shockwaveInst.instanceMatrix.needsUpdate = true;

    // 3. Flush dirty decal pools
    if (this.bloodDecalDirty) {
      this.bloodDecalInst.instanceMatrix.needsUpdate = true;
      this.bloodStain.needsUpdate = true;
      this.bloodDecalDirty = false;
    }
    if (this.scorchDecalDirty) {
      this.scorchDecalInst.instanceMatrix.needsUpdate = true;
      this.scorchDecalDirty = false;
    }

    // 4. Sculpted Sky & Sea Traffic (ONLY on Earth — NEVER spawn Earth planes, helicopters or boats on Mars/alien planets or Space!)
    const suppressEarth = isSpace || Boolean(ctx.isAlienPlanet);
    if (suppressEarth !== this.suppressEarthTraffic) {
      this.suppressEarthTraffic = suppressEarth;
      this.skyPlaneInst.visible = !suppressEarth;
      this.skyHeliInst.visible = !suppressEarth;
      this.skyHeliRotorInst.visible = !suppressEarth;
      this.skyBlimpInst.visible = !suppressEarth;
      this.skyCrewInst.visible = !suppressEarth;
      this.seaHullInst.visible = !suppressEarth;
      this.seaCabinInst.visible = !suppressEarth;
      this.seaCrewInst.visible = !suppressEarth;
      this.respChassisInst.visible = !suppressEarth;
      this.respCabinInst.visible = !suppressEarth;
      this.respCrewInst.visible = !suppressEarth;
      this.respWheelInst.visible = !suppressEarth;
      this.respLightRedInst.visible = !suppressEarth;
      this.respLightBlueInst.visible = !suppressEarth;
      if (suppressEarth) {
        this.activeResponderCount = 0;
      }
    }

    const updateAmbient = !suppressEarth && this.frameCounter % 2 === 0;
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

        const sinY = Math.sin(s.yaw);
        const cosY = Math.cos(s.yaw);

        if (s.kind === 'plane') {
          this._dummy.rotation.set(0, s.yaw, 0.14, 'YXZ');
          this._dummy.updateMatrix();
          this.skyPlaneInst.setMatrixAt(i, this._dummy.matrix);
          this.skyHeliInst.setMatrixAt(i, this._zeroMatrix);
          this.skyHeliRotorInst.setMatrixAt(i, this._zeroMatrix);
          this.skyBlimpInst.setMatrixAt(i, this._zeroMatrix);
          // Visible pilot & passenger inside light aircraft cockpit
          this._dummy.position.set(s.x + sinY * 1.45, s.y + 0.16, s.z + cosY * 1.45);
          this._dummy.rotation.set(0, s.yaw, 0.14, 'YXZ');
          this._dummy.scale.setScalar(1.0);
          this._dummy.updateMatrix();
          this.skyCrewInst.setMatrixAt(i * 2, this._dummy.matrix);
          this._dummy.position.set(s.x + sinY * 0.55, s.y + 0.16, s.z + cosY * 0.55);
          this._dummy.updateMatrix();
          this.skyCrewInst.setMatrixAt(i * 2 + 1, this._dummy.matrix);
        } else if (s.kind === 'blimp') {
          this._dummy.rotation.set(0, s.yaw, 0, 'YXZ');
          this._dummy.updateMatrix();
          this.skyBlimpInst.setMatrixAt(i, this._dummy.matrix);
          this.skyPlaneInst.setMatrixAt(i, this._zeroMatrix);
          this.skyHeliInst.setMatrixAt(i, this._zeroMatrix);
          this.skyHeliRotorInst.setMatrixAt(i, this._zeroMatrix);
          // Gondola pilot & observer
          this._dummy.position.set(s.x + sinY * 1.1, s.y - 3.6, s.z + cosY * 1.1);
          this._dummy.rotation.set(0, s.yaw, 0, 'YXZ');
          this._dummy.scale.setScalar(1.1);
          this._dummy.updateMatrix();
          this.skyCrewInst.setMatrixAt(i * 2, this._dummy.matrix);
          this._dummy.position.set(s.x - sinY * 0.6, s.y - 3.6, s.z - cosY * 0.6);
          this._dummy.updateMatrix();
          this.skyCrewInst.setMatrixAt(i * 2 + 1, this._dummy.matrix);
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

          // Pilot & camera operator inside helicopter cockpit
          this._dummy.position.set(s.x + sinY * 0.9 - cosY * 0.34, s.y - 0.1, s.z + cosY * 0.9 + sinY * 0.34);
          this._dummy.rotation.set(0.06, s.yaw, 0, 'YXZ');
          this._dummy.scale.setScalar(1.0);
          this._dummy.updateMatrix();
          this.skyCrewInst.setMatrixAt(i * 2, this._dummy.matrix);
          this._dummy.position.set(s.x + sinY * 0.9 + cosY * 0.34, s.y - 0.1, s.z + cosY * 0.9 - sinY * 0.34);
          this._dummy.updateMatrix();
          this.skyCrewInst.setMatrixAt(i * 2 + 1, this._dummy.matrix);
        }
      }
      this.skyPlaneInst.instanceMatrix.needsUpdate = true;
      this.skyHeliInst.instanceMatrix.needsUpdate = true;
      this.skyHeliRotorInst.instanceMatrix.needsUpdate = true;
      this.skyBlimpInst.instanceMatrix.needsUpdate = true;
      this.skyCrewInst.instanceMatrix.needsUpdate = true;

      // 5. Sculpted Sea Traffic (Harbor Boats & Cargo Ships ONLY in deep open water, WITH Visible Deck Passengers!)
      for (let i = 0; i < this.seaVessels.length; i++) {
        const v = this.seaVessels[i];
        if (v.hijacked || !ctx.hasWater) {
          this.seaHullInst.setMatrixAt(i, this._zeroMatrix);
          this.seaCabinInst.setMatrixAt(i, this._zeroMatrix);
          for (let c = 0; c < 4; c++) this.seaCrewInst.setMatrixAt(i * 4 + c, this._zeroMatrix);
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
          for (let c = 0; c < 4; c++) this.seaCrewInst.setMatrixAt(i * 4 + c, this._zeroMatrix);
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

        // 4 visible passengers & captain standing on deck / bridge!
        const sSin = Math.sin(v.yaw);
        const sCos = Math.cos(v.yaw);
        const deckOffs: Array<[number, number, number]> = [
          [-0.55 * sx, 1.05 * sy, 1.6 * sz],
          [0.55 * sx, 1.05 * sy, 1.3 * sz],
          [-0.45 * sx, 1.05 * sy, -1.8 * sz],
          [0.0, 2.05 * sy, -0.4 * sz],
        ];
        for (let c = 0; c < 4; c++) {
          const [ox, oy, oz] = deckOffs[c];
          this._dummy.position.set(
            v.x + sCos * ox + sSin * oz,
            v.y + oy,
            v.z - sSin * ox + sCos * oz
          );
          this._dummy.rotation.set(0, v.yaw + (c === 3 ? 0 : (c % 2 === 0 ? 0.5 : -0.5)), 0, 'YXZ');
          this._dummy.scale.setScalar(1.05);
          this._dummy.updateMatrix();
          this.seaCrewInst.setMatrixAt(i * 4 + c, this._dummy.matrix);
        }
      }
      this.seaHullInst.instanceMatrix.needsUpdate = true;
      this.seaCabinInst.instanceMatrix.needsUpdate = true;
      this.seaCrewInst.instanceMatrix.needsUpdate = true;
    }

    // 6. Sculpted Emergency Responders (Police Cruisers & Fire Trucks — Earth only!)
    const desiredResp =
      !suppressEarth && ctx.chaosLevel > 0.12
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

        // Visible driver & partner seated inside the translucent cabin!
        const seatY = baseY + bodyH * 0.82;
        const seatFwd = isFire ? len * 0.27 : len * 0.02;
        this._dummy.position.set(
          r.x + sinY * seatFwd - cosY * 0.42,
          seatY,
          r.z + cosY * seatFwd + sinY * 0.42
        );
        this._dummy.rotation.set(0, r.yaw, 0);
        this._dummy.scale.setScalar(0.95);
        this._dummy.updateMatrix();
        this.respCrewInst.setMatrixAt(i * 2, this._dummy.matrix);
        this._dummy.position.set(
          r.x + sinY * seatFwd + cosY * 0.42,
          seatY,
          r.z + cosY * seatFwd - sinY * 0.42
        );
        this._dummy.updateMatrix();
        this.respCrewInst.setMatrixAt(i * 2 + 1, this._dummy.matrix);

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
        this.respCrewInst.setMatrixAt(i * 2, this._zeroMatrix);
        this.respCrewInst.setMatrixAt(i * 2 + 1, this._zeroMatrix);
        for (let w = 0; w < 4; w++) this.respWheelInst.setMatrixAt(i * 4 + w, this._zeroMatrix);
        this.respLightRedInst.setMatrixAt(i, this._zeroMatrix);
        this.respLightBlueInst.setMatrixAt(i, this._zeroMatrix);
      }
    }
    this.activeResponderCount = activeResp;
    if (respDirty) {
      this.respCrewInst.instanceMatrix.needsUpdate = true;
    }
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
    clearPool(this.flashPool, this.flashInst);
    clearPool(this.sparkPool, this.sparkInst);
    clearPool(this.smokePool, this.smokeInst);
    clearPool(this.splashPool, this.splashInst);
    clearPool(this.bloodPool, this.bloodInst);
    this.explosionLightPower = 0;
    this.explosionLight.intensity = 0;

    this.clearBlood();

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
    this.lightningForkLines.forEach((l) => {
      l.visible = false;
    });
    this.laserBeamGroups.forEach((g) => {
      g.visible = false;
    });
    this.laserImpactFlares.forEach((f) => {
      f.visible = false;
    });
    this.freezeBeamGroups.forEach((g) => {
      g.visible = false;
    });
    this.freezeImpactFlares.forEach((f) => {
      f.visible = false;
    });
    this.gravityWellGroup.visible = false;
    this.tornadoGroup.visible = false;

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
      this.respCrewInst.setMatrixAt(i * 2, this._zeroMatrix);
      this.respCrewInst.setMatrixAt(i * 2 + 1, this._zeroMatrix);
    }
    this.respChassisInst.instanceMatrix.needsUpdate = true;
    this.respCabinInst.instanceMatrix.needsUpdate = true;
    this.respWheelInst.instanceMatrix.needsUpdate = true;
    this.respLightRedInst.instanceMatrix.needsUpdate = true;
    this.respLightBlueInst.instanceMatrix.needsUpdate = true;
    this.respCrewInst.instanceMatrix.needsUpdate = true;
    this.activeResponderCount = 0;
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

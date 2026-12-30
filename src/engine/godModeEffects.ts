import type { WaterSurface } from './waterSurface';
import { moverUniforms } from './moverGround';
import { createBlackHole, createBolt, createFunnel, createPuffNoise, Puffs } from './puffs';
import * as THREE from 'three';
import { aircraftMaterial, buildHelicopter, buildRotor, rotorBlurMaterial } from './aircraft';
import { EmergencyService } from './emergency';
import { EmergencyFleet } from './emergencyVehicles';
import { dye, join } from './skin';
import { buildCargoShip, buildHarbourBoat, wakeMaterial } from './boats';
import { REFLECTION_LAYER } from './planarReflection';
import type { GoreLevel } from '../types';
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
  /** Which of the player's own cars this is. */
  owned?: string;
}

export interface GodModeEffectsContext {
  dt: number;
  elapsed: number;
  playerPos: THREE.Vector3;
  waterLevel: number;
  hasWater: boolean;
  waves: WaterSurface;
  goreLevel: GoreLevel;
  /** Out of the player's sight behind a building. */
  hidden: (x: number, z: number) => boolean;
  gravityScale?: number;
  bouncyPhysics?: boolean;
  isSpace?: boolean;
  isAlienPlanet?: boolean;
  /** Streets and buildings around the player. */
  urban: boolean;
  getGroundHeightAt: (x: number, z: number) => number;
}

interface DebrisParticle {
  active: boolean;
  settled?: boolean;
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

const CRATER_MAX = 40;

/** A crater one metre in radius: a burnt hollow, a torn lip, and slabs of the surface thrown up around it. */
export function buildCraterGeo(): THREE.BufferGeometry {
  const noise = (a: number, b: number) => {
    const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const ground = new THREE.RingGeometry(0.02, 1.3, 40, 9).rotateX(-Math.PI / 2);
  const position = ground.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, x);
    const torn = Math.sin(a * 5 + 1) * 0.05 + Math.sin(a * 11) * 0.035;
    const lip = Math.exp(-(((r - 0.82 - torn) / 0.16) ** 2)) * (0.1 + 0.05 * Math.sin(a * 7 + 2));
    const jitter = (noise(Math.round(a * 6.36), Math.round(r * 9)) - 0.5) * 0.025;
    position.setY(i, 0.012 + lip + (r > 0.3 && r < 1.1 ? jitter * 0.8 : 0) - THREE.MathUtils.smoothstep(r, 1.05, 1.3) * 0.08);
  }
  ground.computeVertexNormals();
  const bowl = dye(ground, '#ffffff');
  const at = bowl.attributes.position, color = bowl.attributes.color as THREE.BufferAttribute;
  const burnt = new THREE.Color('#2a251e'), dust = new THREE.Color('#7d776c'), mix = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const r = Math.hypot(at.getX(i), at.getZ(i));
    mix.lerpColors(burnt, dust, THREE.MathUtils.smoothstep(r, 0.25, 0.95)).multiplyScalar(0.82 + noise(i, 3) * 0.3);
    color.setXYZ(i, mix.r, mix.g, mix.b);
  }
  const parts = [bowl];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + noise(i, 1) * 0.3, r = 0.7 + noise(i, 2) * 0.42;
    const size = 0.09 + noise(i, 4) * 0.15;
    const slab = new THREE.IcosahedronGeometry(1, 0);
    const p = slab.attributes.position;
    for (let k = 0; k < p.count; k++) {
      // Corners shared by neighbouring faces move together.
      const key = Math.round(p.getX(k) * 50) + Math.round(p.getY(k) * 50) * 3 + Math.round(p.getZ(k) * 50) * 7;
      p.setY(k, Math.sign(p.getY(k)) * (0.7 + noise(key, i) * 0.3));
      p.setX(k, p.getX(k) * (0.7 + noise(key, i + 9) * 0.6));
    }
    slab.scale(size, size * 0.24, size * (0.6 + noise(i, 5) * 0.6));
    slab.rotateZ(0.25 + noise(i, 6) * 0.75).rotateY(-a);
    slab.translate(Math.cos(a) * r, 0.035 + noise(i, 7) * 0.04, Math.sin(a) * r);
    slab.computeVertexNormals();
    parts.push(dye(slab, ['#8b877e', '#a19c91', '#6f6b63'][i % 3]));
  }
  return join(parts);
}

interface SkyCraftAgent {
  kind: 'heli' | 'news-heli';
  angle: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  aimX: number;
  aimZ: number;
  /** Out in the world; otherwise waiting to be needed. */
  placed: boolean;
  hijacked: boolean;
  color: string;
}

interface SeaVesselAgent {
  kind: 'boat' | 'cargo';
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  turn: number;
  placed: boolean;
  hijacked: boolean;
  color: string;
}

const RUBBLE_MAX = 420;
const GLASS_MAX = 160;
const WOOD_MAX = 160;
const WHEEL_MAX = 80;
const SPARK_MAX = 260;
const BOLT_POINTS = 26, FORK_POINTS = 12;
/** Two crossed slivers along z, bright at the head and gone at the tail. */
function sparkStreak(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), w = 0.035;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0.5, w, 0, 0.5, 0, 0, -0.5, 0, -w, 0.5, 0, w, 0.5, 0, 0, -0.5], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0], 3));
  return g;
}
const BLOOD_PARTICLE_MAX = 320;
const BLOOD_DECAL_MAX = 384;
const SCORCH_DECAL_MAX = 160;
const SHOCKWAVE_MAX = 20;

const SKY_CRAFT_COUNT = 4;
const SEA_VESSEL_COUNT = 8;
const CARGO_COUNT = 2;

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

/** A sharp-cornered splinter of stone one metre across; stretched differently for every piece. */
function brokenStoneGeometry(): THREE.BufferGeometry {
  const stone = new THREE.IcosahedronGeometry(0.5, 0), p = stone.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const n = Math.sin(Math.round(p.getX(i) * 40) * 12.9 + Math.round(p.getY(i) * 40) * 78.2 + Math.round(p.getZ(i) * 40) * 37.7) * 43758.5;
    const k = 0.62 + (n - Math.floor(n)) * 0.75;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  stone.computeVertexNormals();
  return stone;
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
  private sparkPool = createDebrisPool(SPARK_MAX);
  private bloodPool = createDebrisPool(BLOOD_PARTICLE_MAX);

  private rubbleCursor = 0;
  private glassCursor = 0;
  private woodCursor = 0;
  private wheelCursor = 0;
  private sparkCursor = 0;
  private bloodCursor = 0;

  private rubbleInst: THREE.InstancedMesh;
  private glassInst: THREE.InstancedMesh;
  private woodInst: THREE.InstancedMesh;
  private wheelInst: THREE.InstancedMesh;
  private sparkInst: THREE.InstancedMesh;
  private bloodInst: THREE.InstancedMesh;

  // Dynamic zero-GC explosion illumination flash light
  private explosionLight: THREE.PointLight;
  private explosionLightPower = 0;
  private explosionLightPeak = 0;

  public readonly puffs: Puffs;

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
  private craterInst: THREE.InstancedMesh;
  private craterCursor = 0;
  private readonly pits: THREE.Mesh[] = [];
  private readonly pitSoil: THREE.MeshStandardMaterial;
  private pitCursor = 0;
  private scorchDecalCursor = 0;
  private scorchDecalCount = 0;
  private scorchDecalDirty = false;

  // Expanding feathered blast shockwaves
  private shockwaves: ShockwaveRing[] = [];
  private shockwaveInst: THREE.InstancedMesh;

  // God Power visuals: 3-strand branching Lightning arcs (2 hands) + Relativistic Black Hole Gravity Well
  private lightningLines: THREE.Mesh[];
  private lightningPositions: Float32Array[];
  private lightningForkLines: THREE.Mesh[];
  private lightningForkPositions: Float32Array[];
  private blackHole: ReturnType<typeof createBlackHole>;

  // New Iconic God Power Visuals: Dual-Core Heat Vision Laser, Cryo Freeze Ray & EF5 Supercell Tornado
  private laserBeamGroups: THREE.Group[] = [];
  private laserImpactFlares: THREE.Mesh[] = [];
  private freezeBeamGroups: THREE.Group[] = [];
  private freezeImpactFlares: THREE.Mesh[] = [];
  private funnel: ReturnType<typeof createFunnel>;
  private funnelDue = 0;
  private readonly _beamStart = new THREE.Vector3();
  private readonly _beamEnd = new THREE.Vector3();
  private readonly _beamDir = new THREE.Vector3();
  private readonly _part = new THREE.Matrix4();
  private readonly _beamUp = new THREE.Vector3(0, 1, 0);
  private readonly _beamQuat = new THREE.Quaternion();

  // World Life Expansion: Sky Craft, Sea Vessels & Emergency Responders (all sculpted & grabbable!)
  private skyCraft: SkyCraftAgent[] = [];
  private skyHeliInst: THREE.InstancedMesh;
  private skyHeliRotorInst: THREE.InstancedMesh;

  private seaVessels: SeaVesselAgent[] = [];
  private seaBoatInst: THREE.InstancedMesh;
  private seaCargoInst: THREE.InstancedMesh;
  private seaWakeInst: THREE.InstancedMesh;

  public readonly emergency = new EmergencyService();
  private readonly responders = this.emergency.units;
  public readonly fleet = new EmergencyFleet(this.responders);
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
      brokenStoneGeometry(),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.94,
        metalness: 0,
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

    const noise = createPuffNoise();
    this.puffs = new Puffs(noise);
    this.funnel = createFunnel(noise);
    this.disposables.push(noise, this.puffs, this.funnel.geometry, this.funnel.material);
    this.group.add(this.puffs.mesh, this.funnel);

    this.sparkInst = makeInst(
      sparkStreak(),
      new THREE.MeshBasicMaterial({
        // Far brighter than white, so that the bloom picks it up.
        color: new THREE.Color(5.5, 4.2, 2.6),
        vertexColors: true,
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      SPARK_MAX
    );

    // Dynamic pooled explosion flash light (illuminates nearby facades, roads & rubble!)
    this.explosionLight = new THREE.PointLight('#ff9a3c', 0, 140, 1.6);
    this.explosionLight.layers.enable(REFLECTION_LAYER);
    this.explosionLight.position.set(0, -999, 0);
    this.group.add(this.explosionLight);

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
    const craterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
    this.craterInst = makeInst(buildCraterGeo(), craterMat, CRATER_MAX);
    this.craterInst.receiveShadow = true;
    const earth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, color: '#a88a66', transparent: true });
    // The rim fades into whatever ground it was dug from.
    const shape = this.craterInst.geometry.attributes.position, tone = this.craterInst.geometry.attributes.color, soft = new Float32Array(shape.count * 4);
    for (let i = 0; i < shape.count; i++) {
      soft.set([tone.getX(i), tone.getY(i), tone.getZ(i), 1 - THREE.MathUtils.smoothstep(Math.hypot(shape.getX(i), shape.getZ(i)), 0.98, 1.28)], i * 4);
    }
    this.disposables.push(earth);
    this.pitSoil = earth;
    for (let i = 0; i < 12; i++) {
      const pit = new THREE.Mesh(this.craterInst.geometry.clone(), earth);
      pit.geometry.setAttribute('color', new THREE.BufferAttribute(soft, 4));
      pit.visible = false;
      pit.receiveShadow = true;
      pit.raycast = () => {};
      this.disposables.push(pit.geometry);
      this.pits.push(pit);
      this.group.add(pit);
    }

    // 4. Feathered Radial Supersonic Shockwave Planes (realistic textured blast wave, NO flat blue ring!)
    const ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: textures.shockwaveBlast,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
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
      const strand = (points: number, color: string, wide: number, lines: THREE.Mesh[], arrays: Float32Array[]) => {
        const at = new Float32Array(points * 3), bolt = createBolt(at, color, wide);
        this.disposables.push(bolt.geometry, bolt.material);
        this.group.add(bolt);
        lines.push(bolt);
        arrays.push(at);
      };
      strand(BOLT_POINTS, '#5cb8ff', 0.42, this.lightningLines, this.lightningPositions);
      for (const color of ['#4aa8ff', '#a77bff']) strand(FORK_POINTS, color, 0.22, this.lightningForkLines, this.lightningForkPositions);
    }

    this.blackHole = createBlackHole(noise);
    this.disposables.push(this.blackHole.geometry, this.blackHole.material);
    this.group.add(this.blackHole);

    // 7. World Life Expansion: Sculpted Sky Traffic (Planes, Helicopters, Blimps)
    const craftMat = aircraftMaterial();
    this.skyHeliInst = makeInst(buildHelicopter('#ffffff', '#d9dcde'), craftMat, SKY_CRAFT_COUNT);
    this.skyHeliRotorInst = makeInst(buildRotor(5.1, 4).disc, rotorBlurMaterial(), SKY_CRAFT_COUNT * 2);
    ['#1f5c86', '#4c6e54', '#c02f2b', '#d98a1f'].forEach((color, i) => {
      this.skyCraft.push({ kind: i < 2 ? 'heli' : 'news-heli', angle: i * 1.9, x: 0, y: -999, z: 0, yaw: 0, speed: 0, aimX: 0, aimZ: 0, placed: false, hijacked: false, color });
      this.skyHeliInst.setColorAt(i, this._color.set(color));
    });

    // 8. Working boats and container ships, sailing their own courses in deep water.
    this.seaBoatInst = makeInst(buildHarbourBoat(), craftMat, SEA_VESSEL_COUNT);
    this.seaCargoInst = makeInst(buildCargoShip(), craftMat, CARGO_COUNT);
    this.seaWakeInst = makeInst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), wakeMaterial(), SEA_VESSEL_COUNT);
    for (const inst of [this.skyHeliInst, this.skyHeliRotorInst, this.seaBoatInst, this.seaCargoInst, this.seaWakeInst]) inst.userData.reach = 2600;
    const boatColors = ['#ffffff', '#4f7ea6', '#a8433a', '#ffffff', '#3f7a68', '#d8b04a'];
    for (let i = 0; i < SEA_VESSEL_COUNT; i++) {
      const cargo = i < CARGO_COUNT, color = cargo ? '#ffffff' : boatColors[i - CARGO_COUNT];
      this.seaVessels.push({ kind: cargo ? 'cargo' : 'boat', x: 0, y: -999, z: 0, yaw: i * 2.4, speed: cargo ? 7 : 3 + (i % 3) * 1.6, turn: 0, placed: false, hijacked: false, color });
      this.seaBoatInst.setColorAt(i, this._color.set(color));
    }

    // 9. Police cars and fire engines.
    this.group.add(this.fleet.group);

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
    p.settled = false;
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

    this.flash(x, y + 2 * s, z, 420 * s, '#ffb066', 190 * s);
    const ground = !isSpace && y - groundY < 6 * s;
    for (let i = 0; i < 2; i++) {
      this.puffs.add({ x, y: y + s * 0.6, z, size: 2.6 * s, grow: 1.5, life: 0.2 + i * 0.1, alpha: 0.95, heat: 1.7, cool: 4.5, color: '#2a2521', drag: 3 });
    }
    // Flame bursts out, slows at once, cools to soot and then rises.
    for (let i = 0, n = Math.min(12, Math.round(7 * s)); i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = isSpace ? Math.random() * 2 - 1 : Math.random() * 1.1, pace = (7 + Math.random() * 15) * s;
      this.puffs.add({
        x: x + Math.cos(a) * s * 0.6, y: y + 0.6 * s, z: z + Math.sin(a) * s * 0.6,
        vx: Math.cos(a) * pace, vy: up * pace, vz: Math.sin(a) * pace,
        size: (1.1 + Math.random() * 0.8) * s, grow: 1.9, life: 1.6 + Math.random() * 1.6, alpha: 0.9,
        heat: 0.85 + Math.random() * 0.45, cool: 0.6 + Math.random() * 0.6, color: '#3d352f', gravity: isSpace ? 0 : -3.5, drag: 3.2,
      });
    }
    for (let i = 0, n = Math.min(10, Math.round(5 * s)); i < n; i++) {
      const a = Math.random() * Math.PI * 2, pace = (2 + Math.random() * 6) * s;
      this.puffs.add({
        x: x + Math.cos(a) * s, y: y + (1 + Math.random()) * s, z: z + Math.sin(a) * s,
        vx: Math.cos(a) * pace, vy: isSpace ? (Math.random() - 0.5) * pace : (3 + Math.random() * 5) * s, vz: Math.sin(a) * pace,
        size: (1.6 + Math.random()) * s, grow: 2.6, life: 4 + Math.random() * 3.5, alpha: 0.6, color: i % 2 ? '#665d55' : '#857b71', gravity: isSpace ? 0 : -1.3, drag: 1.1,
      });
    }

    // Burning scraps arc out of it, each drawing its own tail.
    for (let i = 0, n = s < 0.9 ? 2 : Math.min(8, 3 + Math.round(s * 1.6)); i < n; i++) {
      const a = ((i + Math.random()) / n) * Math.PI * 2, out = (9 + Math.random() * 13) * Math.sqrt(s);
      this.puffs.stream(x, y + s, z, Math.cos(a) * out, isSpace ? (Math.random() - 0.5) * out * 2 : (9 + Math.random() * 12) * Math.sqrt(s), Math.sin(a) * out, (0.35 + Math.random() * 0.3) * s, 1.1 + Math.random() * 1.1, isSpace ? 0 : 15);
    }
    if (s > 1.2 && ground) this.spawnShockwave(x, groundY + 0.5, z, 20 * s, '#e6ddd0');
    this.spawnSparks(x, y + 0.6 * s, z, Math.min(44, Math.round(22 * s)), 24 * Math.sqrt(s), '#ffd089', isSpace);
    this.spawnConcreteDebris(x, y, z, Math.round(16 * s), 15 * s);
    if (!ground) return;
    this.puffs.skirt(x, groundY, z, 2 * s, 15 * s, Math.min(14, Math.round(6 * s)));
    this.stampScorchDecal(x, groundY, z, 6.0 * s);
  }

  /** Lights up the surroundings: a hard flash, then the glow of the fire. A weaker one never takes over from a stronger. */
  public flash(x: number, y: number, z: number, power: number, color: string, reach: number): void {
    if (power < this.explosionLightPower * 0.85) return;
    this.explosionLight.position.set(x, y, z);
    this.explosionLight.color.set(color);
    this.explosionLight.distance = Math.min(1200, reach);
    this.explosionLightPower = this.explosionLightPeak = power;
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
    const off = () => (Math.random() - 0.5) * r * 0.6;
    this.puffs.add({ x: x + off(), y: y + off(), z: z + off(), size: r * 0.85, grow: 0.6, life: 0.6, alpha: 0.9, heat: 1.7, cool: 2.4, color: '#2b2622', drag: 2 });
    this.puffs.add({
      x: x + off(), y: y + off(), z: z + off(), vx: off() * 2, vy: isSpace ? off() : 1.5, vz: off() * 2,
      size: r * 0.9, grow: 2, life: 3.2 + Math.random(), alpha: 0.5, color: '#57504a', drag: 1,
    });
    // Glowing ablated rock embers
    this.spawnSparks(x, y, z, 3, 12, '#fb923c', isSpace);
  }

  public spawnWaterGeyser(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, spread = 0.6 + Math.random() * 2.8;
      this.puffs.add({
        x, y: y + 0.4, z, vx: Math.cos(a) * spread, vy: 11 + Math.random() * 11, vz: Math.sin(a) * spread,
        size: 0.5 + Math.random() * 0.4, grow: 1, life: 1.2 + Math.random() * 0.8, alpha: 0.6, color: '#dfeaf0', gravity: 19, drag: 0.4, wet: true,
      });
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
    this.flash(x, y, z, 1400 * Math.min(5, s), '#fff3c4', 180 * s);
    for (let i = 0; i < 3; i++) this.puffs.add({ x, y, z, size: 4 * s, grow: 1.6, life: 0.5 + i * 0.16, alpha: 1, heat: 2.4, cool: 1.8 });
    for (let i = 0, n = Math.min(26, Math.round(12 + s * 2.5)); i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), pace = (8 + Math.random() * 26) * Math.min(4, s * 0.55);
      this.puffs.add({
        x, y, z, vx: Math.sin(ph) * Math.cos(th) * pace, vy: Math.cos(ph) * pace, vz: Math.sin(ph) * Math.sin(th) * pace,
        size: 2.4 * s, grow: 2, life: 1.8 + Math.random() * 1.8, alpha: 0.85, heat: 1.5, cool: 0.8, color: '#4a3c33', drag: 0.8,
      });
    }

    // Cosmic dust & molten rock debris cloud
    this.spawnSparks(x, y, z, 42, 38 * Math.min(3.5, s * 0.45), '#fde68a', true);
    this.spawnSparks(x, y, z, 24, 28 * Math.min(3.5, s * 0.45), accentHex, true);
    this.spawnConcreteDebris(x, y, z, 28, 30 * Math.min(3.5, s * 0.45));

    // Equatorial + tilted perpendicular cosmic shockwaves
    this.spawnShockwave(x, y, z, 28 * s, '#ffd28a', 0, 0);
    this.spawnShockwave(x, y, z, 24 * s, accentHex, Math.PI * 0.46, Math.random() * Math.PI);
  }

  public spawnConcreteDebris(x: number, y: number, z: number, count = 12, speed = 14, color: THREE.ColorRepresentation = this.urban ? '#a39d92' : '#77664f'): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      // Mostly gravel, now and then a lump.
      const sz = 0.1 + Math.random() ** 3 * 0.75;
      this.rubbleInst.setColorAt(this.rubbleCursor % this.rubblePool.length, this._color.set(color).multiplyScalar(0.6 + Math.random() * 0.5));
      this.rubbleCursor = this.spawnFromPool(
        this.rubblePool,
        this.rubbleCursor,
        x + (Math.random() - 0.5) * 2.2,
        y + Math.random() * 1.8,
        z + (Math.random() - 0.5) * 2.2,
        Math.cos(a) * spd,
        3 + Math.random() * speed * 0.7,
        Math.sin(a) * spd,
        sz * (0.8 + Math.random() * 0.7),
        sz * (0.3 + Math.random() * 0.8),
        sz * (0.6 + Math.random() * 0.8),
        16 + Math.random() * 14,
        18,
        0.994,
        0.24
      );
    }
    this.rubbleInst.instanceColor!.needsUpdate = true;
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

  /** Spray flung off the lip of a cavity `size` metres in radius. */
  public spawnWaterSplash(x: number, waterY: number, z: number, size = 1.0): void {
    const count = Math.min(44, Math.round(8 + size * 3));
    // Free flight to about one and a half cavity radii, at this pool's gravity.
    const up = Math.sqrt(2 * 12 * size * 1.5);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, share = 0.45 + Math.random() * 0.65, bead = size * (0.05 + Math.random() * 0.12) + 0.12;
      this.puffs.add({
        x: x + Math.cos(a) * size * 0.8, y: waterY + 0.2, z: z + Math.sin(a) * size * 0.8,
        vx: Math.cos(a) * up * 0.45 * share, vy: up * share, vz: Math.sin(a) * up * 0.45 * share,
        size: bead * 0.8, grow: 1.2, life: Math.min(6, (2 * up * share) / 12 + 0.3), alpha: 0.6, color: '#dfeaf0', gravity: 12, drag: 0.2, wet: true,
      });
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

  /** Heaved, broken ground round a hit: paving slabs in town, earth and stones outside. */
  /** Colour of dug ground: Earth's own when nothing is given. */
  public setSoil(color?: string): void {
    // The pit's own shading is dark and warm, so the ground's colour is lifted to match what lies around it.
    this.pitSoil.color.set(color ?? '#a88a66');
    if (color) this.pitSoil.color.multiplyScalar(1.7);
  }

  public stampCrater(x: number, y: number, z: number, radius: number, paved: boolean, ground: (x: number, z: number) => number): void {
    if (!paved) {
      // Open ground is dug out for real; this lines the pit with a skin fine enough to show its shape.
      const slot = this.pitCursor++ % this.pits.length, geometry = this.pits[slot].geometry, p = geometry.attributes.position, shape = this.craterInst.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const px = x + shape.getX(i) * radius, pz = z + shape.getZ(i) * radius;
        p.setXYZ(i, px - x, ground(px, pz) - y + shape.getY(i) * radius * 0.4 + 0.05, pz - z);
      }
      p.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      this.pits[slot].position.set(x, y, z);
      this.pits[slot].visible = true;
      return;
    }
    const at = this.craterCursor++ % CRATER_MAX;
    this._dummy.position.set(x, y, z);
    this._dummy.rotation.set(0, x * 7 + z * 13, 0);
    this._dummy.scale.setScalar(radius);
    this._dummy.updateMatrix();
    this.craterInst.setMatrixAt(at, this._dummy.matrix);
    this.craterInst.setColorAt(at, this._color.set('#ffffff'));
    this.craterInst.instanceMatrix.needsUpdate = true;
    this.craterInst.instanceColor!.needsUpdate = true;
  }

  public stampScorchDecal(x: number, y: number, z: number, radius: number): void {
    // Do not stamp permanent black scorch craters onto ocean/river water surfaces
    if (y < -1.2) return;
    // A flat mark only fits flat paving; open ground gets a dug pit instead.
    if (!this.urban) return;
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
    colorHex = '#cbbfa8',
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
    const segs = BOLT_POINTS;
    const dist = Math.hypot(endX - startX, endY - startY, endZ - startZ);
    const jitter = Math.min(4.2, Math.max(0.22, dist * 0.065));
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const env = Math.sin(t * Math.PI);
      arr[i * 3] = startX + (endX - startX) * t + (Math.random() - 0.5) * jitter * env;
      arr[i * 3 + 1] = startY + (endY - startY) * t + (Math.random() - 0.5) * jitter * env;
      arr[i * 3 + 2] = startZ + (endZ - startZ) * t + (Math.random() - 0.5) * jitter * env;
    }
    line.userData.points.needsUpdate = true;

    // 2 crackling side forks branching off mid-bolt
    for (let f = 0; f < 2; f++) {
      const fLine = f === 0 ? fork0 : fork1;
      const fArr = this.lightningForkPositions[handIdx * 2 + f];
      const anchorIdx = f === 0 ? 8 : 15;
      const ax = arr[anchorIdx * 3];
      const ay = arr[anchorIdx * 3 + 1];
      const az = arr[anchorIdx * 3 + 2];
      const spread = Math.min(10, dist * 0.22);
      const fx = endX + (Math.random() - 0.5) * spread;
      const fy = endY + (Math.random() - 0.3) * spread * 0.7;
      const fz = endZ + (Math.random() - 0.5) * spread;
      for (let s = 0; s < FORK_POINTS; s++) {
        const t = s / (FORK_POINTS - 1);
        const env = Math.sin(t * Math.PI);
        fArr[s * 3] = ax + (fx - ax) * t + (Math.random() - 0.5) * jitter * 0.85 * env;
        fArr[s * 3 + 1] = ay + (fy - ay) * t + (Math.random() - 0.5) * jitter * 0.85 * env;
        fArr[s * 3 + 2] = az + (fz - az) * t + (Math.random() - 0.5) * jitter * 0.85 * env;
      }
      fLine.userData.points.needsUpdate = true;
    }

    this.flash(endX, endY + 1, endZ, 90 + Math.random() * 160, '#8fc4ff', 90);
    // Emit crackling plasma sparks at strike point
    if (Math.random() < 0.45) {
      this.spawnSparks(endX, endY, endZ, 2, 14, '#7dd3fc', false);
    }
  }

  public setGravityWellVisual(active: boolean, x = 0, y = 0, z = 0, elapsed = 0, strength = 1, hole = true): void {
    this.blackHole.visible = active;
    if (!active) return;
    this.blackHole.position.set(x, y, z);
    const pulse = Math.max(0.65, strength);
    this.blackHole.scale.setScalar(pulse * (hole ? 2.6 : 1.1));
    this.blackHole.material.uniforms.uTime.value = elapsed;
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

    this.flash(endX, endY + 2, endZ, 60, '#ff5522', 85);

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
  }

  public setTornadoVisual(
    active: boolean,
    x = 0,
    y = 0,
    z = 0,
    elapsed = 0,
    intensity = 1.0
  ): void {
    this.funnel.visible = active;
    if (!active) return;
    this.funnel.position.set(x, y, z);
    const { uTime, uShare } = this.funnel.material.uniforms;
    this.funnelDue -= elapsed - uTime.value;
    uTime.value = elapsed;
    uShare.value = THREE.MathUtils.clamp(intensity, 0.05, 1);
    if (this.funnelDue > 0) return;
    // A skirt of dust torn off the ground, carried round the foot.
    this.funnelDue = 0.045;
    const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 13;
    this.puffs.add({
      x: x + Math.cos(a) * r, y: y + 1 + Math.random() * 4, z: z + Math.sin(a) * r,
      vx: -Math.sin(a) * 20 - Math.cos(a) * 3, vy: 3 + Math.random() * 9, vz: Math.cos(a) * 20 - Math.sin(a) * 3,
      size: 3 + Math.random() * 2.5, grow: 1.4, life: 1.8, alpha: 0.55 * uShare.value, color: '#8d7a60', drag: 0.5,
    });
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
      if (s.hijacked || !s.placed) continue;
      const sc = scoreCandidate(s.x, s.y, s.z, 6);
      if (sc < bestScore) {
        bestScore = sc;
        bestType = 'sky';
        bestIdx = i;
      }
    }

    for (let i = 0; i < this.seaVessels.length; i++) {
      const v = this.seaVessels[i];
      if (v.hijacked || !v.placed || v.kind === 'cargo') continue;
      const sc = scoreCandidate(v.x, v.y + 1, v.z, 6);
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
      for (const at of [bestIdx, bestIdx + SKY_CRAFT_COUNT]) this.skyHeliRotorInst.setMatrixAt(at, this._zeroMatrix);
      this.skyHeliInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.skyHeliInst.instanceMatrix.needsUpdate = this.skyHeliRotorInst.instanceMatrix.needsUpdate = true;
      return {
        kind: 'aircraft',
        label: s.kind === 'news-heli' ? 'News Helicopter' : 'City Helicopter',
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: s.yaw,
        scaleX: 1.0,
        scaleY: 1.0,
        scaleZ: 1.0,
        colorHex: s.color,
        accentHex: '#38bdf8',
        mass: 3.2,
        organic: false,
        subKind: s.kind,
      };
    }

    if (bestType === 'sea') {
      const v = this.seaVessels[bestIdx];
      v.hijacked = true;
      this.seaBoatInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.seaWakeInst.setMatrixAt(bestIdx, this._zeroMatrix);
      this.seaBoatInst.instanceMatrix.needsUpdate = this.seaWakeInst.instanceMatrix.needsUpdate = true;
      return {
        kind: 'boat',
        label: 'Harbor Boat',
        x: v.x,
        y: v.y + 1.0,
        z: v.z,
        yaw: v.yaw,
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
        colorHex: v.color,
        accentHex: '#f8fafc',
        mass: 3.4,
        organic: false,
        subKind: v.kind,
      };
    }

    const r = this.responders[bestIdx];
    r.hijacked = true;
    r.active = false;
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

  /** What falling scraps drop into, while there is water about; only so many rings a frame. */
  private sea: WaterSurface | null = null;
  private urban = false;
  private seaLevel = 0;
  private dropsLeft = 0;

  /** Where a gravity well stands: dust and splinters fall round it like everything else. */
  public pull: THREE.Vector3 | null = null;
  /** True once it is swallowed. */
  private drawIn(p: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, dt: number): boolean {
    const at = this.pull!, dx = at.x - p.x, dy = at.y - p.y, dz = at.z - p.z, d = Math.hypot(dx, dy, dz) || 1;
    if (d > 90) return false;
    const near = 1 - d / 90, grip = 1 - Math.exp(-dt * (1 + 6 * near)), inward = 10 + 26 * near, round = Math.min(40, 170 / Math.sqrt(d + 6));
    p.vx += ((dx * inward - dz * round) / d - p.vx) * grip;
    p.vy += ((dy * inward) / d - p.vy) * grip;
    p.vz += ((dz * inward + dx * round) / d - p.vz) * grip;
    return d < 4;
  }

  private stepDebrisPool(
    pool: DebrisParticle[],
    inst: THREE.InstancedMesh,
    dt: number,
    getGroundHeightAt: (x: number, z: number) => number,
    goreLevel: GoreLevel,
    gravityScale = 1.0,
    bouncyPhysics = false,
    isSpace = false
  ): void {
    let anyChanged = false;
    // Solid pieces come to rest and stay a while; sparks and drops fade in flight.
    const lies = pool === this.rubblePool || pool === this.glassPool || pool === this.woodPool || pool === this.wheelPool;
    const effGravScale = isSpace ? 0 : gravityScale;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      p.age += dt;
      if (this.pull) {
        if (this.drawIn(p, dt)) p.age = p.maxAge;
        else if (p.settled && Math.hypot(p.vx, p.vy, p.vz) > 2) p.settled = false;
      }
      // Lying still: nothing to do until it is time to sink out of sight.
      if (p.settled && p.age < p.maxAge - 1.5) continue;
      anyChanged = true;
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
        if (this.sea && p.y < this.seaLevel && gy < this.seaLevel - 0.4) {
          if (this.dropsLeft-- > 0) this.sea.disturb(p.x, p.z, Math.max(0.6, p.sx * 1.6), Math.min(0.6, p.sx * Math.abs(p.vy) * 0.05));
          p.active = false;
          inst.setMatrixAt(i, this._zeroMatrix);
          continue;
        }
        const rest = lies ? Math.min(p.sx, p.sy, p.sz) * 0.3 : 0.14;
        if (p.y < gy + rest && !p.settled) {
          p.y = gy + rest;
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
            p.settled = lies && Math.hypot(p.vx, p.vz) < 0.05;
          }
        }
      }

      const lifeT = p.age / p.maxAge;
      if (p.settled) p.y -= dt * 0.5;
      const grow = 1 + p.growRate * p.age;
      const fade = lies ? 1 : lifeT > 0.65 ? Math.max(0.01, (1 - lifeT) / 0.35) : 1.0;

      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.rotation.set(p.rx, p.ry, p.rz);
      this._dummy.scale.set(p.sx * grow * fade, p.sy * grow * fade, p.sz * grow * fade);
      if (pool === this.bloodPool) {
        // Drops in flight stretch along their path.
        const pace = Math.hypot(p.vx, p.vy, p.vz);
        this._dummy.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
        this._dummy.scale.z *= 1 + Math.min(4, pace * 0.32);
      }
      if (pool === this.sparkPool) {
        // A spark is seen as the streak it draws while the eye takes it in.
        const pace = Math.hypot(p.vx, p.vy, p.vz), thin = (0.4 + p.sx * 0.6) * fade;
        this._dummy.lookAt(p.x + p.vx, p.y + p.vy + 1e-4, p.z + p.vz);
        this._dummy.scale.set(thin, thin, 0.12 + Math.min(2.6, pace * 0.045) * fade);
      }
      this._dummy.updateMatrix();
      inst.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyChanged) inst.instanceMatrix.needsUpdate = true;
  }

  /** Spray that has come back down to the water makes a ring in it. */
  private readonly landSpray = ({ x, y, z, size, vy }: { x: number; y: number; z: number; size: number; vy: number }): boolean => {
    if (!this.sea || y > this.seaLevel) return false;
    if (this.dropsLeft-- > 0) this.sea.disturb(x, z, Math.max(0.6, size * 1.6), Math.min(0.6, size * Math.abs(vy) * 0.05));
    return true;
  };

  public update(ctx: GodModeEffectsContext): void {
    const dt = Math.min(ctx.dt, 0.05);
    this.frameCounter++;
    this.bloodClock.value += dt;
    this.sea = ctx.hasWater ? ctx.waves : null;
    this.urban = ctx.urban;
    this.seaLevel = ctx.waterLevel;
    this.dropsLeft = 6;
    const gScale = ctx.gravityScale ?? 1.0;
    const bouncy = Boolean(ctx.bouncyPhysics);
    const isSpace = Boolean(ctx.isSpace);

    // Decay dynamic explosion flash light smoothly
    if (this.explosionLightPower > 0.05) {
      // Most of it is gone in a tenth of a second; the fire then glows on, orange and unsteady.
      const glowing = this.explosionLightPower < this.explosionLightPeak * 0.14;
      this.explosionLightPower *= Math.exp(-dt * (glowing ? 1.9 : 13));
      if (glowing) this.explosionLight.color.lerp(this._color.set('#ff6a24'), Math.min(1, dt * 6));
      this.explosionLight.intensity = this.explosionLightPower * (glowing ? 0.8 + Math.sin(this.bloodClock.value * 31) * 0.12 + Math.sin(this.bloodClock.value * 53) * 0.08 : 1);
    } else if (this.explosionLight.intensity > 0) {
      this.explosionLight.intensity = 0;
    }

    // 1. Update pooled volumetric particles & debris
    this.stepDebrisPool(this.rubblePool, this.rubbleInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.glassPool, this.glassInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.woodPool, this.woodInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.wheelPool, this.wheelInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.sparkPool, this.sparkInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, bouncy, isSpace);
    this.stepDebrisPool(this.bloodPool, this.bloodInst, dt, ctx.getGroundHeightAt, ctx.goreLevel, gScale, false, isSpace);

    if (this.pull) for (const p of this.puffs.live) if (this.drawIn(p, dt)) p.age = p.life;
    this.puffs.update(dt, ctx.playerPos, ctx.getGroundHeightAt, this.landSpray);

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
      for (const inst of [this.skyHeliInst, this.skyHeliRotorInst, this.seaBoatInst, this.seaCargoInst, this.seaWakeInst]) inst.visible = !suppressEarth;
      if (suppressEarth) {
        this.activeResponderCount = 0;
      }
    }

    if (!suppressEarth) {
      this.flyHelicopters(dt, ctx);
      this.sailVessels(dt, ctx);
    }

    // 6. Sculpted Emergency Responders (Police Cruisers & Fire Trucks — Earth only!)
    if (!suppressEarth) this.emergency.update(dt, ctx.playerPos.x, ctx.playerPos.z, ctx.hidden);
    for (const r of this.responders) {
      // City streets lie a little below the pavement level the ground query gives.
      if (r.active) r.y = Math.max(0, ctx.getGroundHeightAt(r.x, r.z) - 0.17);
    }
    this.activeResponderCount = suppressEarth ? 0 : this.fleet.draw(ctx.elapsed);
    if (suppressEarth) this.fleet.group.visible = false;
  }

  /** City helicopters fly from one far point to the next, clear of the towers; news crews circle trouble. */
  private flyHelicopters(dt: number, ctx: GodModeEffectsContext): void {
    const { emergency } = this, trouble = emergency.heat > 0.45;
    for (let i = 0; i < this.skyCraft.length; i++) {
      const s = this.skyCraft[i];
      if (s.hijacked) continue;
      const wanted = s.kind === 'news-heli' ? trouble : ctx.urban;
      const homeX = trouble && s.kind === 'news-heli' ? emergency.x : ctx.playerPos.x, homeZ = trouble && s.kind === 'news-heli' ? emergency.z : ctx.playerPos.z;
      const far = Math.hypot(s.x - ctx.playerPos.x, s.z - ctx.playerPos.z);
      if (!wanted && (!s.placed || far > 900)) {
        if (s.placed) { s.placed = false; this.hideCraft(i); }
        continue;
      }
      if (!s.placed || far > 2200) {
        s.angle += 2.4;
        s.x = homeX + Math.cos(s.angle) * 1300;
        s.z = homeZ + Math.sin(s.angle) * 1300;
        s.y = Math.max(0, ctx.getGroundHeightAt(s.x, s.z)) + 330;
        s.yaw = Math.atan2(homeX - s.x, homeZ - s.z);
        s.speed = 30; s.aimX = homeX; s.aimZ = homeZ;
        s.placed = true;
      }
      let height = 330;
      if (s.kind === 'news-heli' && wanted) {
        s.angle += dt * 0.13;
        s.aimX = homeX + Math.cos(s.angle) * (95 + i * 22); s.aimZ = homeZ + Math.sin(s.angle) * (95 + i * 22);
        height = 85 + i * 14;
      } else if (Math.hypot(s.aimX - s.x, s.aimZ - s.z) < 160) {
        // The next leg starts wherever this one ended; when no longer wanted it leads away.
        s.angle += 1.2 + ((i * 0.37 + ctx.elapsed) % 1.7);
        const reach = wanted ? 1100 : 2600;
        s.aimX = homeX + Math.cos(s.angle) * reach; s.aimZ = homeZ + Math.sin(s.angle) * reach;
      }
      const toX = s.aimX - s.x, toZ = s.aimZ - s.z, gap = Math.hypot(toX, toZ), aim = Math.atan2(toX, toZ);
      const swing = Math.atan2(Math.sin(aim - s.yaw), Math.cos(aim - s.yaw)), turn = THREE.MathUtils.clamp(swing, -0.45, 0.45);
      s.yaw += turn * dt;
      const pace = Math.min(38, 9 + gap * 0.12);
      s.speed += (pace - s.speed) * Math.min(1, dt * 0.6);
      s.x += Math.sin(s.yaw) * s.speed * dt; s.z += Math.cos(s.yaw) * s.speed * dt;
      s.y += (Math.max(0, ctx.getGroundHeightAt(s.x, s.z)) + height - s.y) * Math.min(1, dt * 0.35);

      this._dummy.rotation.set(s.speed * 0.004, s.yaw, -turn * 0.55, 'YXZ');
      this._dummy.position.set(s.x, s.y, s.z);
      this._dummy.scale.setScalar(1);
      this._dummy.updateMatrix();
      this.skyHeliInst.setMatrixAt(i, this._dummy.matrix);
      this.skyHeliRotorInst.setMatrixAt(i, this._part.makeTranslation(0, 2.04, -0.1).premultiply(this._dummy.matrix));
      // Tail rotor: the same disc, small and on its side.
      this.skyHeliRotorInst.setMatrixAt(i + SKY_CRAFT_COUNT, this._part.makeRotationZ(Math.PI / 2).scale(this._beamDir.setScalar(0.19)).setPosition(0.44, 0.8, -6.75).premultiply(this._dummy.matrix));
    }
    (this.skyHeliRotorInst.material as THREE.ShaderMaterial).uniforms.uTime.value = ctx.elapsed;
    this.skyHeliInst.instanceMatrix.needsUpdate = this.skyHeliRotorInst.instanceMatrix.needsUpdate = true;
  }

  private hideCraft(i: number): void {
    this.skyHeliInst.setMatrixAt(i, this._zeroMatrix);
    for (const at of [i, i + SKY_CRAFT_COUNT]) this.skyHeliRotorInst.setMatrixAt(at, this._zeroMatrix);
  }

  /** Each vessel holds its course and only turns away from shallows. */
  private sailVessels(dt: number, ctx: GodModeEffectsContext): void {
    for (let i = 0; i < this.seaVessels.length; i++) {
      const v = this.seaVessels[i], cargo = v.kind === 'cargo', length = cargo ? 66 : 6, draught = ctx.waterLevel - (cargo ? 5 : 1.4);
      if (v.hijacked) continue;
      const far = Math.hypot(v.x - ctx.playerPos.x, v.z - ctx.playerPos.z), deep = (x: number, z: number) => ctx.getGroundHeightAt(x, z) < draught;
      if (v.placed && (!ctx.hasWater || far > (cargo ? 2600 : 1300))) { v.placed = false; this.hideVessel(i); }
      if (!v.placed) {
        // One try a frame, out where an arrival goes unnoticed.
        if (!ctx.hasWater) continue;
        const a = ctx.elapsed * 7.3 + i * 2.1, out = cargo ? 1300 + ((i * 311 + ctx.elapsed * 97) % 900) : 320 + ((i * 173 + ctx.elapsed * 61) % 700);
        const x = ctx.playerPos.x + Math.cos(a) * out, z = ctx.playerPos.z + Math.sin(a) * out;
        const room = length * 2.2;
        if (!deep(x, z) || !deep(x + room, z) || !deep(x - room, z) || !deep(x, z + room) || !deep(x, z - room)) continue;
        v.x = x; v.z = z; v.yaw = a * 1.7; v.placed = true;
      }
      const look = length + (cargo ? 190 : 34), ahead = (turn: number) => deep(v.x + Math.sin(v.yaw + turn) * look, v.z + Math.cos(v.yaw + turn) * look);
      const wanted = ahead(0) ? 0 : ahead(0.7) ? 1 : ahead(-0.7) ? -1 : v.turn < 0 ? -1 : 1;
      v.turn += (wanted - v.turn) * Math.min(1, dt * 0.5);
      v.yaw += v.turn * (cargo ? 0.035 : 0.22) * dt;
      v.x += Math.sin(v.yaw) * v.speed * dt; v.z += Math.cos(v.yaw) * v.speed * dt;
      const swell = cargo ? 0.15 : 1;
      v.y = ctx.waterLevel + Math.sin(ctx.elapsed * 1.1 + i) * 0.12 * swell + ctx.waves.heightAt(v.x, v.z) * 0.8;
      this._dummy.position.set(v.x, v.y, v.z);
      this._dummy.rotation.set(Math.sin(ctx.elapsed * 1.3 + i) * 0.03 * swell, v.yaw, Math.sin(ctx.elapsed * 0.9 + i * 2) * 0.045 * swell - v.turn * 0.05 * swell, 'YXZ');
      this._dummy.scale.setScalar(1);
      this._dummy.updateMatrix();
      (cargo ? this.seaCargoInst : this.seaBoatInst).setMatrixAt(i, this._dummy.matrix);
      this._dummy.position.set(v.x - Math.sin(v.yaw) * length * 0.7, ctx.waterLevel + 0.12, v.z - Math.cos(v.yaw) * length * 0.7);
      this._dummy.rotation.set(0, v.yaw, 0);
      this._dummy.scale.set(cargo ? 95 : 11, 1, cargo ? 330 : 38);
      this._dummy.updateMatrix();
      this.seaWakeInst.setMatrixAt(i, this._dummy.matrix);
    }
    const wake = (this.seaWakeInst.material as THREE.ShaderMaterial).uniforms;
    wake.uTime.value = ctx.elapsed;
    wake.uNight.value = moverUniforms.uNight.value;
    this.seaBoatInst.instanceMatrix.needsUpdate = this.seaCargoInst.instanceMatrix.needsUpdate = this.seaWakeInst.instanceMatrix.needsUpdate = true;
  }

  private hideVessel(i: number): void {
    (i < CARGO_COUNT ? this.seaCargoInst : this.seaBoatInst).setMatrixAt(i, this._zeroMatrix);
    this.seaWakeInst.setMatrixAt(i, this._zeroMatrix);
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
    clearPool(this.sparkPool, this.sparkInst);
    clearPool(this.bloodPool, this.bloodInst);
    this.explosionLightPower = 0;
    this.explosionLight.intensity = 0;

    this.clearBlood();

    for (let i = 0; i < SCORCH_DECAL_MAX; i++) this.scorchDecalInst.setMatrixAt(i, this._zeroMatrix);
    for (let i = 0; i < CRATER_MAX; i++) this.craterInst.setMatrixAt(i, this._zeroMatrix);
    this.craterInst.instanceMatrix.needsUpdate = true;
    for (const pit of this.pits) pit.visible = false;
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
    this.blackHole.visible = false;
    this.funnel.visible = false;
    this.puffs.clear();

    for (const s of this.skyCraft) s.hijacked = false;
    for (const v of this.seaVessels) v.hijacked = false;
    this.emergency.reset();
    this.activeResponderCount = 0;
  }

  public dispose(): void {
    this.fleet.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

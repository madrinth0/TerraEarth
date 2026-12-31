import * as THREE from 'three';
import type { CosmicRealm, PlanetId } from '../types';
import { createStar, createWorld, destinationUnder, PAINTED, placeFar, SurfaceBaker, turnToPlace, type BodyStyle, type SpaceBody } from './spaceBodies';
import { createBeam, createMegastructure, isMega, type MegaBody } from './megastructures';
import { cellOf, type Shape, GALAXIES, GALAXY_RADIUS, isAlien, lookUp, starsNear, worldsOf, type AlienStar } from './galaxyMap';
import { PlanetCrash, type CrashEvent } from './planetCrash';
import { createAsteroidField, createSpaceStation, FIELD_RADIUS } from './spaceStation';

/**
 * Everything beyond the sky, in one continuous coordinate system measured in metres.
 *
 * Sizes keep their true proportions to one another and so do the orbits, but the gaps are squeezed and
 * the Sun is smaller than life. The Earth hangs directly beneath the flat map, touching it where the
 * player is, so climbing out of a city needs no jump. Body positions are kept in scene coordinates and
 * the whole system slides past the player (`shift`), which keeps the numbers near the camera small.
 */
/** 'twin' is the Earth of another universe; it exists only while the two meet. */
export type BodyId = PlanetId | 'blackhole' | 'twin';

export const EARTH_RADIUS = 100_000;
/** Above the first the flat map gives way to the globe; below the second it comes back. */
export const LEAVE_EARTH_AT = 2600;
export const REJOIN_EARTH_AT = 2350;
const STATION_HEIGHT = 14_000;
const AU = 1e8;
/** The gaps are squeezed: this puts Proxima where it belongs, 4.2 light years off. */
const LIGHT_YEAR = 1.88e9;
/** A star's planets are there within the first distance and gone beyond the second. */
const SYSTEM_NEAR = 3.6e9, SYSTEM_FAR = 5.2e9;
/** Cells of the star map drawn around the player, and metres to one unit of that drawing. */
const STAR_REACH = 7, STAR_UNIT = 1e9;

interface BodySpec {
  name: string;
  radius: number;
  /** Distance from the Sun (or from the parent, in parent radii), bearing and lift in degrees. */
  orbit: [distance: number, bearing: number, lift: number];
  parent?: BodyId;
  style: BodyStyle;
  /** Lean of the axis in degrees. */
  tilt?: number;
}

const SPECS: Partial<Record<BodyId, BodySpec>> = {
  earth: { name: 'Earth', radius: EARTH_RADIUS, orbit: [AU, 0, 0], style: { look: 'earth', colors: ['#06182f', '#a8894f', '#23401c'], seed: 3, air: ['#4d8fe8', 0.05, 0.95] } },
  moon: { name: 'The Moon', radius: 27_000, orbit: [30, 118, 12], parent: 'earth', style: { look: 'rock', colors: ['#3b3a3c', '#8d8a84', '#d8d4cc'], seed: 11 } },
  mercury: { name: 'Mercury', radius: 38_000, orbit: [0.39 * AU, 70, 3], style: { look: 'rock', colors: ['#4a433d', '#8f8579', '#cfc4b4'], seed: 24 } },
  venus: { name: 'Venus', radius: 95_000, orbit: [0.72 * AU, -42, -2], style: { look: 'gas', colors: ['#c79a5a', '#ead9ae', '#f4e9cb'], seed: 31, bands: 3.2, air: ['#f0d290', 0.05, 1.3] } },
  mars: { name: 'Mars', radius: 53_000, orbit: [1.52 * AU, 35, 1], tilt: 25, style: { look: 'desert', colors: ['#4c2c20', '#b2643a', '#d99b6c'], seed: 47, bands: 1, air: ['#d8a37c', 0.035, 0.35] } },
  phobos: { name: 'Phobos', radius: 3000, orbit: [2.8, 200, 4], parent: 'mars', style: { look: 'rock', colors: ['#3a322d', '#6d6058', '#96867b'], seed: 52, lumpy: true } },
  deimos: { name: 'Deimos', radius: 1800, orbit: [6.9, 40, -3], parent: 'mars', style: { look: 'rock', colors: ['#4a4038', '#7c6e62', '#a39384'], seed: 57, lumpy: true } },
  jupiter: { name: 'Jupiter', radius: 1e6, orbit: [5.2 * AU, 15, -1], tilt: 3, style: { look: 'gas', colors: ['#9a6239', '#e6d7bb', '#c08a5a'], seed: 61, bands: 13, air: ['#d9b98c', 0.012, 0.7] } },
  io: { name: 'Io', radius: 29_000, orbit: [3, 150, 1], parent: 'jupiter', style: { look: 'sulphur', colors: ['#3b2413', '#d6bd4a', '#b8762c'], seed: 71 } },
  europa: { name: 'Europa', radius: 25_000, orbit: [4.5, 262, -1], parent: 'jupiter', style: { look: 'ice', colors: ['#a08d78', '#ddd8cc', '#7a4227'], seed: 83 } },
  ganymede: { name: 'Ganymede', radius: 41_000, orbit: [6.6, 30, 1], parent: 'jupiter', style: { look: 'rock', colors: ['#4d463e', '#9b9184', '#e2ddd2'], seed: 87 } },
  callisto: { name: 'Callisto', radius: 38_000, orbit: [9.6, 205, -1], parent: 'jupiter', style: { look: 'rock', colors: ['#2f2923', '#64594d', '#c9beac'], seed: 91 } },
  saturn: { name: 'Saturn', radius: 840_000, orbit: [9.5 * AU, -22, 2], tilt: 27, style: { look: 'gas', colors: ['#c9a873', '#ead9ab', '#ddc48f'], seed: 13, bands: 9, air: ['#e6cf9c', 0.014, 0.6], rings: [1.24, 2.27, '#d9c7a0'] } },
  titan: { name: 'Titan', radius: 40_000, orbit: [8.5, 75, 3], parent: 'saturn', style: { look: 'gas', colors: ['#c47f27', '#e0a448', '#e8b45e'], seed: 17, bands: 1.2, air: ['#e39b3c', 0.11, 1.6] } },
  enceladus: { name: 'Enceladus', radius: 8000, orbit: [3.4, 300, 0], parent: 'saturn', style: { look: 'ice', colors: ['#c6d4dc', '#f3f6f7', '#7fa6bc'], seed: 19 } },
  uranus: { name: 'Uranus', radius: 400_000, orbit: [19 * AU, 50, -1], tilt: 97, style: { look: 'gas', colors: ['#8fcad2', '#b4e0e3', '#c4e8ea'], seed: 23, bands: 2, air: ['#a9e0e6', 0.02, 0.8], rings: [1.62, 2.02, '#56595c'] } },
  neptune: { name: 'Neptune', radius: 388_000, orbit: [30 * AU, -58, 1], tilt: 28, style: { look: 'gas', colors: ['#5f93c9', '#86b4dc', '#b5d3ea'], seed: 29, bands: 6, air: ['#86b4e8', 0.02, 0.8] } },
  triton: { name: 'Triton', radius: 21_000, orbit: [5.5, 160, 8], parent: 'neptune', style: { look: 'ice', colors: ['#a08a84', '#dccbc2', '#8c6f66'], seed: 37 } },
  pluto: { name: 'Pluto', radius: 19_000, orbit: [39 * AU, 20, 6], style: { look: 'ice', colors: ['#6b4331', '#dcc6a8', '#4a2c22'], seed: 41 } },
  charon: { name: 'Charon', radius: 10_000, orbit: [6, 100, 5], parent: 'pluto', style: { look: 'rock', colors: ['#4c4643', '#8c857f', '#6e4a3c'], seed: 43 } },
};
const IDS = Object.keys(SPECS) as BodyId[];

/** What hangs in the sky of each world: body, apparent radius, bearing and height in degrees. */
const COMPANIONS: Partial<Record<PlanetId, ReadonlyArray<readonly [BodyId, number, number, number]>>> = {
  moon: [['earth', 3.2, 12, 27]],
  io: [['jupiter', 10, -16, 24]],
  europa: [['jupiter', 7, -18, 26]],
};

/** Everything but home and the hole is somewhere to come down. */
export const canLand = (id: BodyId): id is Exclude<PlanetId, 'earth' | 'tesseract' | 'hall'> => id !== 'earth' && id !== 'blackhole' && id !== 'tesseract' && id !== 'hall' && id !== 'twin' && !id.endsWith('.swarm');

const DEG = Math.PI / 180;
const NOISE = /* glsl */ `
float h31( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float vnoise( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h31( i ), h31( i + vec3( 1, 0, 0 ) ), f.x ), mix( h31( i + vec3( 0, 1, 0 ) ), h31( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( h31( i + vec3( 0, 0, 1 ) ), h31( i + vec3( 1, 0, 1 ) ), f.x ), mix( h31( i + vec3( 0, 1, 1 ) ), h31( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
float fbm( vec3 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i++ ) { s += a * vnoise( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;
const BAKE_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const PLAIN_VERTEX = 'varying vec2 vUv; varying vec3 vWorld; void main() { vUv = uv; vec4 w = modelMatrix * vec4( position, 1.0 ); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const OUTPUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** The band of our own galaxy as seen from inside it: X points at the core, Y is the galactic pole. */
const MILKY_WAY = /* glsl */ `
varying vec2 vUv; ${NOISE}
void main() {
  float phi = vUv.x * 6.2831853, theta = ( 1.0 - vUv.y ) * 3.14159265;
  vec3 d = vec3( -cos( phi ) * sin( theta ), cos( theta ), sin( phi ) * sin( theta ) );
  float core = max( d.x, 0.0 ), wobble = ( fbm( d * 3.0 ) - 0.5 ) * 0.10;
  float lat = d.y + wobble * 0.6, width = mix( 0.085, 0.19, pow( core, 3.0 ) );
  float band = exp( -pow( lat / width, 2.0 ) );
  float clouds = 0.45 + 0.9 * fbm( d * 9.0 + 4.0 ) * fbm( d * 22.0 ) * 2.4;
  float bulge = exp( -( pow( ( 1.0 - d.x ) * 7.0, 2.0 ) + pow( d.y * 6.0, 2.0 ) ) );
  float rift = smoothstep( 0.50, 0.68, fbm( vec3( d.x * 5.0, d.y * 15.0, d.z * 5.0 ) + 9.0 ) ) * exp( -pow( ( lat - 0.012 ) / 0.062, 2.0 ) );
  float light = ( band * clouds * ( 0.35 + 0.65 * smoothstep( -0.6, 1.0, d.x ) ) + bulge * 0.9 ) * ( 1.0 - rift * 0.9 );
  vec3 tint = mix( vec3( 0.62, 0.72, 1.0 ), vec3( 1.0, 0.78, 0.52 ), clamp( bulge * 1.4 + pow( core, 4.0 ) * 0.5, 0.0, 1.0 ) );
  float nebula = smoothstep( 0.60, 0.78, fbm( d * 13.0 + 31.0 ) ) * band;
  gl_FragColor = vec4( sqrt( clamp( tint * light * 0.55 + vec3( 0.9, 0.22, 0.32 ) * nebula * 0.14, 0.0, 1.0 ) ), 1.0 );
}`;

/** A spiral galaxy from above: two main arms, two faint ones, dust along their inner edges. */
const SPIRAL = /* glsl */ `
varying vec2 vUv; ${NOISE}
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length( p ), a = atan( p.y, p.x );
  float wind = a - log( max( r, 0.02 ) ) * 3.7, rough = fbm( vec3( p * 7.0, 1.0 ) ), fine = fbm( vec3( p * 26.0, 5.0 ) );
  float w = wind + ( rough - 0.5 ) * 1.5;
  float arms = pow( 0.5 + 0.5 * cos( w * 2.0 ), 3.0 ) + 0.4 * pow( 0.5 + 0.5 * cos( w * 2.0 + 2.6 ), 5.0 );
  float dust = pow( 0.5 + 0.5 * cos( w * 2.0 + 0.95 ), 7.0 ) * smoothstep( 0.08, 0.2, r ) * smoothstep( 0.3, 0.7, rough + fine * 0.5 );
  float disc = exp( -r * 3.1 ) * smoothstep( 1.0, 0.72, r );
  float bar = exp( -pow( length( vec2( p.x * 0.55 + p.y * 0.3, p.y * 1.2 - p.x * 0.4 ) ) * 8.0, 2.0 ) );
  vec3 c = mix( vec3( 0.50, 0.62, 1.0 ), vec3( 1.0, 0.80, 0.55 ), exp( -r * 4.2 ) ) * disc * ( 0.20 + arms * 1.2 * smoothstep( 0.03, 0.18, r ) ) * ( 0.55 + fine * 0.9 );
  float knots = smoothstep( 0.62, 0.8, fbm( vec3( p * 34.0, 9.0 ) ) ) * arms * smoothstep( 0.12, 0.3, r ) * smoothstep( 0.95, 0.6, r );
  c += vec3( 1.0, 0.25, 0.4 ) * knots * 0.35;
  c = c * ( 1.0 - dust * 0.8 ) + vec3( 1.0, 0.82, 0.58 ) * ( bar * 0.9 + exp( -r * r * 260.0 ) * 1.3 );
  gl_FragColor = vec4( sqrt( clamp( c, 0.0, 1.0 ) ), 1.0 );
}`;

/** Light bent around a black hole, marched through its curved surroundings, with a glowing disc. */
const BLACK_HOLE = /* glsl */ `
varying vec3 vWorld;
uniform vec3 uEye, uAxis; uniform mat3 uSkyTurn; uniform float uTime;
uniform sampler2D uSky; ${NOISE}
vec3 sky( vec3 d ) {
  vec3 g = uSkyTurn * d;
  vec3 c = textureLod( uSky, vec2( atan( g.z, -g.x ) / 6.2831853, 1.0 - acos( clamp( g.y, -1.0, 1.0 ) ) / 3.14159265 ), 0.0 ).rgb;
  vec3 q = g * 150.0, i = floor( q ); float s = h31( i );
  float star = step( 0.985, s ) * smoothstep( 0.4, 0.0, length( fract( q ) - 0.5 ) );
  return c * c * 0.3 + vec3( 0.9, 0.95, 1.0 ) * star * ( 0.3 + 2.5 * fract( s * 311.0 ) );
}
void main() {
  vec3 dir = normalize( vWorld - cameraPosition ), p = uEye, v = dir;
  float b = dot( p, v ), away = length( p - v * b );
  float start = max( -b - sqrt( max( 0.0, 196.0 - away * away ) ), 0.0 );
  p += v * start;
  float h2 = dot( cross( p, v ), cross( p, v ) );
  vec3 light = vec3( 0.0 ); float through = 1.0, swallowed = 0.0;
  for ( int i = 0; i < 90; i++ ) {
    float r = length( p );
    if ( r < 1.0 ) { swallowed = 1.0; break; }
    if ( r > 14.5 && dot( p, v ) > 0.0 ) break;
    float dt = clamp( ( r - 0.8 ) * 0.14, 0.035, 1.1 );
    v += -1.5 * h2 * p / pow( r, 5.0 ) * dt;
    vec3 next = p + v * dt;
    float s0 = dot( p, uAxis ), s1 = dot( next, uAxis );
    if ( s0 * s1 < 0.0 ) {
      vec3 hit = mix( p, next, s0 / ( s0 - s1 ) ); float d = length( hit );
      if ( d > 2.6 && d < 11.0 ) {
        vec3 along = normalize( cross( uAxis, hit ) );
        float swirl = uTime * 1.4 / pow( d, 1.5 );
        vec3 side = normalize( cross( uAxis, vec3( 0.3, 0.1, 1.0 ) ) ), up = cross( side, uAxis );
        float ang = atan( dot( hit, up ), dot( hit, side ) ) - swirl;
        float streak = fbm( vec3( cos( ang ) * d * 0.8, sin( ang ) * d * 0.8, d * 3.2 ) ) * 0.6 + fbm( vec3( 1.0, 4.0, d * 6.0 ) ) * 0.7;
        float beam = pow( 1.0 + 0.55 * dot( along, -normalize( v ) ), 3.0 );
        float hot = pow( 2.6 / d, 2.2 ), edge = smoothstep( 2.6, 3.1, d ) * smoothstep( 11.0, 7.0, d );
        vec3 tint = mix( vec3( 1.0, 0.30, 0.07 ), vec3( 1.0, 0.86, 0.66 ), clamp( hot * beam * 1.3, 0.0, 1.0 ) );
        light += through * tint * hot * beam * streak * edge * 5.5;
        through *= 1.0 - edge * clamp( streak * 1.1, 0.0, 0.92 );
      }
    }
    p = next;
  }
  vec3 c = light + ( 1.0 - swallowed ) * through * sky( normalize( v ) );
  gl_FragColor = vec4( c, 1.0 );
  ${OUTPUT}
  gl_FragColor.a = smoothstep( 13.6, 9.5, away );
}`;

const DOME_POINTS = /* glsl */ `
attribute vec4 aStar; varying vec3 vTint; uniform float uFade, uPixel;
void main() {
  vTint = aStar.rgb * uFade * min( aStar.a, 1.6 );
  gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + mat3( modelMatrix ) * position, 1.0 );
  gl_PointSize = uPixel * clamp( 1.3 + aStar.a * 0.75, 1.3, 4.2 );
}`;
const GALAXY_POINTS = /* glsl */ `
attribute vec4 aStar; varying vec3 vTint; uniform float uFade, uPixel;
void main() {
  // Fainter toward the rim, where the disc runs out.
  vTint = aStar.rgb * min( aStar.a, 1.5 ) * uFade * ( 1.0 - 0.8 * smoothstep( 0.2, 0.95, length( position.xz ) ) );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  gl_PointSize = uPixel * ( 1.0 + min( aStar.a, 2.0 ) );
}`;
/** Stars that are places: each drawn where it really is, brighter as it comes closer. */
const NEAR_STARS = /* glsl */ `
attribute vec4 aStar; varying vec3 vTint; uniform vec3 uAt; uniform mat3 uTurn; uniform float uFade, uPixel;
void main() {
  vec3 to = uTurn * ( position - uAt ); float d = length( to ), bright = aStar.a * 26.0 / ( d * d + 4.0 );
  vTint = mix( aStar.rgb, vec3( 1.0 ), 0.35 ) * clamp( 0.35 + bright, 0.0, 2.6 ) * uFade * ( 1.0 - smoothstep( 32.0, 42.0, d ) );
  gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + to / max( d, 1e-3 ) * 50000.0, 1.0 );
  gl_PointSize = uPixel * clamp( 1.6 + 2.6 * sqrt( bright ), 1.6, 9.0 );
}`;
const POINT_FRAGMENT = `varying vec3 vTint; void main() { float d = length( gl_PointCoord - 0.5 ); gl_FragColor = vec4( vTint * smoothstep( 0.5, 0.12, d ), 1.0 ); ${OUTPUT} }`;
const DUST_VERTEX = /* glsl */ `
uniform vec3 uTravel; uniform float uSpan, uPixel; varying vec3 vTint;
void main() {
  vec3 p = ( fract( position - uTravel ) - 0.5 ) * uSpan; float d = length( p );
  vTint = vec3( 0.55, 0.6, 0.7 ) * smoothstep( uSpan * 0.5, uSpan * 0.25, d ) * smoothstep( 4.0, 16.0, d );
  gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + p, 1.0 );
  gl_PointSize = uPixel * clamp( 90.0 / d, 1.0, 3.0 );
}`;

/** Star tints stay close to white; brightness follows how rare bright stars really are. */
function starPoints(count: number, place: (i: number, out: THREE.Vector3, rand: () => number) => number, vertexShader: string, uniforms: Record<string, THREE.IUniform>): THREE.Points {
  let seed = 4242;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };
  const at = new Float32Array(count * 3), star = new Float32Array(count * 4), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const warm = place(i, p, rand);
    at.set([p.x, p.y, p.z], i * 3);
    c.setHSL(warm > 0.5 ? 0.09 : 0.6, 0.25 + rand() * 0.55, 0.86);
    star.set([c.r, c.g, c.b, Math.min(5, 0.16 / Math.pow(1 - rand() * 0.9985, 0.62))], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('aStar', new THREE.BufferAttribute(star, 4));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({ ...PAINTED, blending: THREE.AdditiveBlending, uniforms, vertexShader, fragmentShader: POINT_FRAGMENT }));
  points.frustumCulled = false;
  return points;
}

interface Label { sprite: THREE.Sprite; body: SpaceBody; moonOf: SpaceBody | null }

function makeLabel(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '600 50px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.fillStyle = '#eef4ff';
  ctx.strokeText(text, 256, 64);
  ctx.fillText(text, 256, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  sprite.renderOrder = 900;
  return sprite;
}

export interface SpaceView { position: THREE.Vector3; yaw: number; pitch: number }

export interface SpaceSystem {
  group: THREE.Group;
  /** True once the flat map has been left behind. */
  readonly active: boolean;
  /** Distance to the nearest surface, station or rock field; travel speed follows it. */
  readonly clearance: number;
  readonly nearest: { id: BodyId; name: string; height: number; radius: number };
  readonly realm: CosmicRealm;
  readonly toSun: THREE.Vector3;
  /** Leaves the map: the globe stays put from here on, with the given place (or else the north pole) under the player. */
  enter: (eye: THREE.Vector3, sun: THREE.Vector3, place: { lat: number; lng: number; x: number; z: number } | null) => void;
  leave: () => void;
  /** Map coordinates below the player if they are above the part of the globe the map covers. */
  mapPosition: (eye: THREE.Vector3) => THREE.Vector3 | null;
  destinationBelow: (eye: THREE.Vector3) => ReturnType<typeof destinationUnder>;
  /** Slides everything so the player can stay near the scene's origin. */
  shift: (by: THREE.Vector3) => void;
  viewpoint: (target: BodyId | 'orbit' | 'asteroids' | 'galaxies' | 'andromeda', radii?: number) => SpaceView;
  /** Holds the player outside bodies without ground. Returns the body that did. */
  keepOut: (eye: THREE.Vector3) => BodyId | null;
  /** Takes hold of the globe a ray points at. */
  grab: (hand: number, origin: THREE.Vector3, dir: THREE.Vector3) => BodyId | null;
  /** Lets go. A globe near another, or thrown at one, falls onto it; far from the player that is worth a trip. */
  release: (hand: number) => { a: BodyId; b: BodyId; far: boolean } | null;
  /** Moves the held globe with the ray; `reel` brings it closer or sends it away. */
  carry: (hand: number, origin: THREE.Vector3, dir: THREE.Vector3, reel: number, dt: number) => void;
  /** Sets one globe falling onto another and returns a good place to watch from. */
  smash: (a: BodyId, b: BodyId, from?: number) => SpaceView;
  /** Another Earth comes down on this one, touching in about `wait` seconds. Returns a good place to watch from. */
  meetTwin: (wait: number) => SpaceView;
  readonly earthAt: THREE.Vector3;
  /** Paints the far sky a little at a time, ahead of a trip. */
  prepare: () => void;
  /** Colour and cloud maps of Earth, once they are painted. */
  earthSkin: () => { map: THREE.WebGLRenderTarget; aux: THREE.WebGLRenderTarget } | undefined;
  /** Every globe whole again and back in its place. */
  restore: () => void;
  wrecked: (id: BodyId) => boolean;
  /** A great work of the ruled galaxy came into view, or was brought down. */
  onWonder: ((shape: Shape, fallen: boolean) => void) | null;
  onCrash: ((what: CrashEvent, size: number, distance: number) => void) | null;
  damageAt: (x: number, y: number, z: number, impactRadius: number) => boolean;
  update: (elapsed: number, eye: THREE.Vector3, camera: THREE.Quaternion, sky: { landed: PlanetId; airless: boolean; sun: THREE.Vector3; place: { lat: number; lng: number; x: number; z: number }; travel: THREE.Vector3; dt: number; pixel: number; pace: number }) => void;
  dispose: () => void;
}

const SKY_STRIPS = 24;

export function createSpace(renderer: THREE.WebGLRenderer): SpaceSystem {
  const group = new THREE.Group();
  group.name = 'Space';
  const baker = new SurfaceBaker(renderer);
  const bodies = new Map<BodyId, SpaceBody>();
  bodies.set('sun', createStar(baker, 'The Sun', 1.4e6, '#ffb765'));
  for (const id of IDS) bodies.set(id, createWorld(baker, SPECS[id]!.name, SPECS[id]!.radius, SPECS[id]!.style));
  const earth = bodies.get('earth')!, sun = bodies.get('sun')!;

  // The galaxy leans, so its band crosses the sky at a slant and its face shows from outside.
  const galaxyTurn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.95, 0.6, 0.35));
  const toCore = new THREE.Vector3(1, 0, 0).applyQuaternion(galaxyTurn);
  /** Heart of the galaxy the player is in or nearest to; its black hole sits there. */
  const core = new THREE.Vector3();
  const galaxies = GALAXIES.map(({ name, at, lean, tint }) => ({ name, tint, from: new THREE.Vector3(...at).multiplyScalar(GALAXY_RADIUS), at: new THREE.Vector3(), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(...lean)), disc: null as THREE.Mesh | null }));
  let now = 0;
  const uPixel = { value: 1 }, uStars = { value: 0 }, uGalaxy = { value: 0 }, uOthers = { value: 0 }, uBand = { value: 0 };
  const uBandMap: { value: THREE.Texture | null } = { value: null }, uSpiralMap: { value: THREE.Texture | null } = { value: null };

  const glow = (map: THREE.IUniform, fade: THREE.IUniform, gain: number, tint = '#ffffff') => new THREE.ShaderMaterial({
    ...PAINTED, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uMap: map, uFade: fade, uTint: { value: new THREE.Color(tint) } }, vertexShader: PLAIN_VERTEX,
    fragmentShader: `varying vec2 vUv; uniform sampler2D uMap; uniform float uFade; uniform vec3 uTint; void main() { vec3 c = texture2D( uMap, vUv ).rgb; gl_FragColor = vec4( c * c * uTint * uFade * ${gain.toFixed(2)}, 1.0 ); ${OUTPUT} }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(60_000, 48, 32), glow(uBandMap, uBand, 0.3));
  dome.quaternion.copy(galaxyTurn);
  const stars = starPoints(7200, (i, out, rand) => {
    const a = rand() * Math.PI * 2;
    // Half the stars crowd toward the galactic plane.
    const y = i % 2 ? rand() * 2 - 1 : (rand() + rand() + rand() - 1.5) * 0.42;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    out.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(50_000);
    return rand();
  }, DOME_POINTS, { uFade: uStars, uPixel });
  stars.quaternion.copy(galaxyTurn);
  const others = new THREE.Group(), flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), card = new THREE.PlaneGeometry(2, 2);
  for (const g of galaxies) {
    g.disc = new THREE.Mesh(flat, glow(uSpiralMap, uOthers, 1.5, g.tint));
    g.disc.quaternion.copy(g.turn);
    others.add(g.disc);
  }
  const nearPoints = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ ...PAINTED, blending: THREE.AdditiveBlending, uniforms: { uAt: { value: new THREE.Vector3() }, uTurn: { value: new THREE.Matrix3() }, uFade: uStars, uPixel }, vertexShader: NEAR_STARS, fragmentShader: POINT_FRAGMENT }));
  nearPoints.frustumCulled = false;
  nearPoints.renderOrder = -9.93;
  const galaxy = new THREE.Group();
  const disc = new THREE.Mesh(flat, glow(uSpiralMap, uGalaxy, 2.6));
  const arms = starPoints(16_000, (i, out, rand) => {
    const bulge = i % 6 === 0;
    const r = bulge ? Math.pow(rand(), 1.6) * 0.2 : 0.06 + Math.pow(rand(), 0.8) * 0.92;
    const spread = (rand() + rand() - 1) * (0.55 - r * 0.2);
    // Same winding as the painted disc, whose v axis runs against Z.
    const a = bulge ? rand() * 7 : Math.log(Math.max(r, 0.02)) * 3.7 + (i % 2) * Math.PI + spread;
    const thick = bulge ? (rand() - 0.5) * 0.16 * (1 - r * 4) : (rand() + rand() - 1) * 0.022;
    out.set(Math.cos(a) * r, thick, -Math.sin(a) * r);
    return bulge ? 1 : rand() * 0.7;
  }, GALAXY_POINTS, { uFade: uGalaxy, uPixel });
  galaxy.add(disc, arms);

  const holeMat = new THREE.ShaderMaterial({
    ...PAINTED, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uEye: { value: new THREE.Vector3() }, uAxis: { value: new THREE.Vector3(0.1, 0.97, 0.22).normalize() }, uSkyTurn: { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(galaxyTurn.clone().invert())) }, uTime: { value: 0 }, uSky: uBandMap },
    vertexShader: PLAIN_VERTEX, fragmentShader: BLACK_HOLE,
  });
  const holeCard = new THREE.Mesh(card, holeMat), holeGroup = new THREE.Group();
  holeGroup.add(holeCard);
  bodies.set('blackhole', {
    name: 'Sagittarius A*', radius: 3e8, position: core, mesh: holeGroup, star: true, spin: new THREE.Quaternion(), distance: 0, fade: 1, strain: null, gone: false,
    update(elapsed, eye, _sun, camera, order) {
      placeFar(holeGroup, core, eye, this.radius);
      holeMat.uniforms.uEye.value.subVectors(eye, core).divideScalar(this.radius);
      holeMat.uniforms.uTime.value = elapsed % 6000;
      holeCard.quaternion.copy(camera);
      // Close up, the card has to cover the lens however obliquely it is seen.
      holeCard.scale.setScalar(14 * Math.max(1, 1 / Math.sqrt(Math.max(0.03, 1 - (14 * this.radius / this.distance) ** 2))));
      holeCard.renderOrder = order;
      // A speck from any planet: it only shows once the player is deep in the heart of the galaxy.
      holeGroup.visible = this.radius / this.distance > 0.0035;
    },
    scar() {},
    dispose() { holeMat.dispose(); },
  });
  holeCard.frustumCulled = false;

  const dustAt = new Float32Array(700 * 3).map(() => Math.random());
  const dustGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dustAt, 3));
  const uTravel = { value: new THREE.Vector3() };
  const dust = new THREE.Points(dustGeo, new THREE.ShaderMaterial({ depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, uniforms: { uTravel, uSpan: { value: 420 }, uPixel }, vertexShader: DUST_VERTEX, fragmentShader: POINT_FRAGMENT }));

  const station = createSpaceStation(), field = createAsteroidField();
  const stationAt = new THREE.Vector3(), fieldAt = new THREE.Vector3();
  dome.renderOrder = -9.96; stars.renderOrder = -9.94; disc.renderOrder = -9.88; arms.renderOrder = -9.86;
  others.children.forEach((m) => { m.renderOrder = -9.92; });
  const labels: Label[] = [];
  const labelGroup = new THREE.Group();
  const parents = new Map<BodyId, BodyId>();
  for (const id of IDS) if (SPECS[id]!.parent) parents.set(id, SPECS[id]!.parent!);
  const admit = (id: BodyId, body: SpaceBody) => {
    const parent = parents.get(id), label = { sprite: makeLabel(body.name), body, moonOf: parent ? bodies.get(parent)! : null };
    bodies.set(id, body);
    labels.push(label);
    labelGroup.add(label.sprite);
    group.add(body.mesh);
  };
  const dropLabel = ({ sprite }: { sprite: THREE.Sprite }) => { labelGroup.remove(sprite); sprite.material.map?.dispose(); sprite.material.dispose(); };
  bodies.forEach((body, id) => admit(id, body));
  group.add(dome, stars, nearPoints, others, galaxy, dust, station.group, field.group, labelGroup);
  for (const o of [dome, disc, dust, nearPoints, ...others.children]) o.frustumCulled = false;

  const toSun = new THREE.Vector3(0, 0, -1), turn = new THREE.Quaternion(), shifted = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
  let sorted = [...bodies.values()];

  /** The star map around the player, in the frame of the galaxy they are in. */
  const local = new THREE.Vector3(), anchor = new THREE.Vector3(), named = new Map<string, { sprite: THREE.Sprite; used: number }>();
  let near: AlienStar[] = [], cell = '';
  const toGalaxy = (at: THREE.Vector3, out: THREE.Vector3) => out.subVectors(at, galaxies[now].at).applyQuaternion(_q.copy(galaxies[now].turn).invert());
  const starAt = (star: AlienStar, galaxy: number, out: THREE.Vector3) => out.copy(star.at).applyQuaternion(galaxies[galaxy].turn).add(galaxies[galaxy].at);

  /** The star whose planets are out there now. Its bodies sit among the others under their own ids. */
  let battery: { gun: MegaBody; target: BodyId; clock: number } | null = null;
  const bolts: SpaceBody[] = [], beam = createBeam('#4dff6a');
  group.add(beam.mesh);
  let system: { star: AlienStar; sun: SpaceBody; ids: BodyId[] } | null = null;
  const sunOf = (body: SpaceBody): SpaceBody => (system && body !== sun && system.ids.some((id) => bodies.get(id) === body) ? system.sun : sun);
  const expel = (id: BodyId) => {
    const body = bodies.get(id)!, at = labels.findIndex((l) => l.body === body);
    dropLabel(labels.splice(at, 1)[0]);
    group.remove(body.mesh);
    body.dispose();
    bodies.delete(id); sizes.delete(id); parents.delete(id);
    held.forEach((h, i) => { if (h?.id === id) held[i] = null; });
  };
  const closeSystem = () => {
    if (!system) return;
    // A crash still going on between its worlds ends with them.
    for (let i = crashes.length - 1; i >= 0; i--) if (system.ids.some((id) => [crashes[i].a, crashes[i].b].includes(bodies.get(id)!))) crashes.splice(i, 1)[0].dispose();
    system.ids.forEach(expel);
    system = null;
    battery = null;
    bolts.splice(0).forEach((b) => b.dispose());
    beam.mesh.visible = false;
    sorted = [...bodies.values()];
  };
  const openSystem = (star: AlienStar) => {
    if (system?.star.id === star.id) return;
    closeSystem();
    const galaxy = Number(star.id.slice(2).split('.')[0]), own = createStar(baker, star.name, star.radius, star.color), worlds = worldsOf(star), ids: BodyId[] = [star.id];
    starAt(star, galaxy, own.position);
    admit(star.id, own);
    for (const world of worlds) {
      const body = world.structure ? createMegastructure({ ...world, shape: world.structure }, star.color, star.radius) : createWorld(baker, world.name, world.radius, world.style), host = world.parent === undefined ? null : worlds[world.parent];
      if (host) parents.set(world.id, host.id);
      const bearing = world.bearing * DEG, lift = world.lift * DEG;
      _v.set(Math.sin(bearing) * Math.cos(lift), Math.sin(lift), Math.cos(bearing) * Math.cos(lift));
      body.position.copy(host ? bodies.get(host.id)!.position : own.position).addScaledVector(_v, host ? world.orbit * host.radius : world.orbit);
      _v.subVectors(own.position, body.position).setY(0).normalize();
      body.spin.setFromAxisAngle(_w.set(_v.z, 0, -_v.x), world.tilt * DEG);
      admit(world.id, body);
      ids.push(world.id);
    }
    ids.forEach((id) => sizes.set(id, bodies.get(id)!.radius));
    system = { star, sun: own, ids };
    const gun = worlds.find((w) => w.structure === 'station');
    battery = gun ? { gun: bodies.get(gun.id) as MegaBody, target: worlds[gun.parent!].id, clock: 0 } : null;
    sorted = [...bodies.values()];
  };
  const met = new Set<SpaceBody>(), ruined = new Set<SpaceBody>();
  /** Come near a battle station and it shows what it is for, unless somebody stops it. */
  const fireControl = (dt: number, elapsed: number, eye: THREE.Vector3) => {
    if (!battery) return;
    const { gun, target } = battery, prey = bodies.get(target);
    if (gun.bursting || gun.strain || !prey || (battery.clock < 26 && prey.strain)) { gun.charge = 0; beam.mesh.visible = false; return; }
    if (battery.clock === 0 && gun.distance > gun.radius * 16) return;
    const t = (battery.clock += dt), aim = _v.subVectors(prey.position, gun.position).normalize();
    // Quarter of a minute to turn and charge, four seconds of light, then the planet goes.
    gun.spin.slerp(_q.setFromUnitVectors(_w.copy(gun.muzzle).applyQuaternion(_q.copy(gun.spin).invert()), aim), 1 - Math.exp(-dt * 0.5));
    gun.charge = t < 26 ? THREE.MathUtils.smoothstep(t, 9, 20) : Math.max(0, 1 - (t - 26) / 2);
    const lit = t > 20 && t < 26 ? Math.min(1, (t - 20) * 5) * Math.min(1, (26 - t) * 2) : 0;
    beam.show(_w.copy(gun.position).addScaledVector(gun.muzzle, gun.radius * 0.9), prey.position, eye, gun.radius * 0.055, lit, elapsed);
    beam.mesh.renderOrder = -8.2;
    if (t > 21.2 && !bolts.length) {
      const bolt = createWorld(baker, '', prey.radius * 0.72, SPECS.moon!.style), touch = prey.radius * 1.72;
      bolt.position.copy(prey.position).addScaledVector(aim, -touch * 1.02);
      bolts.push(bolt);
      const crash = new PlanetCrash(bolt, prey, aim.clone().multiplyScalar(touch * 1.6), (what, it) => onCrash?.(what, 0.8, it.b.distance / touch));
      crashes.push(crash);
      group.add(crash.group);
    }
  };
  const drawNearStars = () => {
    const key = cellOf(now, local);
    if (key === cell) return;
    cell = key;
    near = starsNear(now, local, STAR_REACH);
    anchor.copy(local);
    const at = new Float32Array(near.length * 3), looks = new Float32Array(near.length * 4), c = new THREE.Color();
    near.forEach((star, i) => {
      at.set([(star.at.x - anchor.x) / STAR_UNIT, (star.at.y - anchor.y) / STAR_UNIT, (star.at.z - anchor.z) / STAR_UNIT], i * 3);
      c.set(star.color);
      looks.set([c.r, c.g, c.b, star.light], i * 4);
    });
    nearPoints.geometry.dispose();
    nearPoints.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)).setAttribute('aStar', new THREE.BufferAttribute(looks, 4));
  };
  /** Moves the whole of creation. */
  const slide = (by: THREE.Vector3) => {
    bodies.forEach((body) => body.position.add(by));
    galaxies.forEach((g) => g.at.add(by));
    stationAt.add(by);
    fieldAt.add(by);
  };
  let mapped = true;
  let active = false, clearance = 1e6, realm: CosmicRealm = 'city';
  const nearest: SpaceSystem['nearest'] = { id: 'earth', name: 'Earth', height: 0, radius: EARTH_RADIUS };

  const crashes: PlanetCrash[] = [], held: Array<{ id: BodyId; reach: number; home: number; velocity: THREE.Vector3 } | null> = [null, null, null];
  const sizes = new Map([...bodies].map(([id, body]) => [id, body.radius]));
  let onCrash: SpaceSystem['onCrash'] = null, onWonder: SpaceSystem['onWonder'] = null;
  const heal = () => {
    if (!crashes.length) return;
    crashes.splice(0).forEach((crash) => crash.dispose());
    if (bodies.has('twin')) { expel('twin'); sorted = [...bodies.values()]; }
    bodies.forEach((body, id) => { body.strain = null; body.gone = false; body.radius = sizes.get(id)!; });
  };
  const collide = (a: BodyId, b: BodyId, velocity: THREE.Vector3) => {
    const one = bodies.get(a)!, two = bodies.get(b)!;
    // Whatever is flung into a swarm goes through it on its way to the star.
    for (const body of [one, two]) if (isMega(body) && body.structure === 'swarm') { body.burst(); return; }
    // Next to the hole at the centre of the galaxy any planet is a speck: enlarge it so its end can be seen.
    if (b === 'blackhole') one.radius = Math.max(one.radius, two.radius * 0.55);
    // Wreckage of an earlier crash gives way to the new one; the marks on the globe stay.
    for (let i = crashes.length - 1; i >= 0; i--) if ([crashes[i].a, crashes[i].b].some((body) => body === one || body === two)) crashes.splice(i, 1)[0].dispose();
    const crash = new PlanetCrash(one, two, velocity, (what, it) => onCrash?.(what, Math.min(1, it.a.radius / it.b.radius), it.b.distance / (it.b.radius + it.a.radius)), b === 'blackhole');
    crashes.push(crash);
    group.add(crash.group);
  };
  /** The globe a ray meets, allowing for a hand that is not quite steady. */
  const pick = (origin: THREE.Vector3, dir: THREE.Vector3, slack: number, except: BodyId | null): BodyId | null => {
    let best: BodyId | null = null, least = slack;
    bodies.forEach((body, id) => {
      if (body.gone || id.endsWith('.swarm') || (except && (id === except || parents.get(id) === except))) return;
      const d = _v.subVectors(body.position, origin).length();
      const miss = Math.acos(THREE.MathUtils.clamp(_v.dot(dir) / d, -1, 1)) - Math.asin(Math.min(1, body.radius / d));
      if (miss < least) { least = Math.max(miss, 0) + d * 1e-13; best = id; }
    });
    return best;
  };
  /** Moons keep to their planet when it is moved. */
  const carryMoons = (id: BodyId, by: THREE.Vector3) => {
    parents.forEach((parent, moon) => { if (parent === id && !bodies.get(moon)!.strain) bodies.get(moon)!.position.add(by); });
  };

  /** Puts the globe under the player and every other body around it. */
  const layOut = (x: number, z: number, sunDir: THREE.Vector3, place: { lat: number; lng: number; x: number; z: number } | null) => {
    heal();
    closeSystem();
    toSun.copy(sunDir).normalize();
    turn.setFromUnitVectors(_v.set(0, 0, -1), toSun);
    earth.position.set(x, -EARTH_RADIUS, z);
    mapped = place !== null;
    if (place) {
      const lat = THREE.MathUtils.clamp(place.lat - (z - place.z) / EARTH_RADIUS / DEG, -80, 80);
      turnToPlace(lat, place.lng + (x - place.x) / (EARTH_RADIUS * Math.cos(lat * DEG)) / DEG, earth.spin);
    } else turnToPlace(78, -28, earth.spin);
    sun.position.copy(earth.position).addScaledVector(toSun, AU);
    for (const id of IDS) {
      if (id === 'earth') continue;
      const { orbit: [distance, bearing, lift], parent, tilt } = SPECS[id]!, body = bodies.get(id)!;
      const host = parent ? bodies.get(parent)! : sun;
      // Bearing zero lies on the Earth's side of the Sun.
      _v.set(Math.sin(bearing * DEG) * Math.cos(lift * DEG), Math.sin(lift * DEG), Math.cos(bearing * DEG) * Math.cos(lift * DEG)).applyQuaternion(turn);
      body.position.copy(host.position).addScaledVector(_v, parent ? distance * host.radius : distance);
      // Every axis leans toward the Sun, which opens the rings to a visitor on the lit side.
      _v.subVectors(sun.position, body.position).setY(0).normalize();
      body.spin.setFromAxisAngle(_w.set(_v.z, 0, -_v.x), (tilt ?? 0) * DEG);
    }
    now = 0;
    galaxies.forEach((g) => g.at.copy(sun.position).addScaledVector(toCore, GALAXY_RADIUS * 0.52).add(g.from));
    core.copy(galaxies[0].at);
    stationAt.set(x + 60, STATION_HEIGHT, z - 260);
    _v.set(Math.sin(-1.1), 0.02, Math.cos(-1.1)).applyQuaternion(turn);
    fieldAt.copy(sun.position).addScaledVector(_v, 2.7 * AU);
    shifted.set(0, 0, 0);
  };

  const inFrontOf = (body: SpaceBody, radii: number, swing: number, out: SpaceView) => {
    // Stand on the sunlit side, a little round from full, level with the target.
    const light = sunOf(body);
    _v.subVectors(light.position, body.position);
    if (_v.lengthSq() < 1) _v.set(0.3, 0, 1);
    if (body.position === core) _v.copy(toCore).negate();
    _v.y = 0;
    _v.normalize().applyAxisAngle(_up, swing);
    out.position.copy(body.position).addScaledVector(_v, body.radius * radii);
    out.yaw = Math.atan2(_v.x, _v.z);
    out.pitch = 0;
    return out;
  };
  const _up = new THREE.Vector3(0, 1, 0);

  /** Names over the few stars and galaxies the player is looking toward, so that they read as places to go. */
  const nameStars = (eye: THREE.Vector3, camera: THREE.Quaternion, away: number) => {
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera), wanted: Array<[string, string, THREE.Vector3, number]> = [];
    const behind = (to: THREE.Vector3) => sorted.some((o) => { const along = _w.subVectors(o.position, eye).dot(to); return o.mesh.visible && along > 0 && _w.lengthSq() - along * along < o.radius * o.radius; });
    if (away < 0.5) for (const star of near) {
      if (system?.star.id === star.id || star.at.distanceToSquared(local) > 1.7e10 ** 2) continue;
      const to = starAt(star, now, new THREE.Vector3()).sub(eye), d = to.length(), facing = to.divideScalar(d).dot(ahead);
      if (facing > 0.86 && !behind(to)) wanted.push([star.id, `${star.name} · ${(d / LIGHT_YEAR).toFixed(1)} ly`, to, d * (1.4 - facing)]);
    }
    galaxies.forEach((g, i) => { if (i === now) return; const to = new THREE.Vector3().subVectors(g.at, eye).normalize(), facing = to.dot(ahead); if (facing > 0.8 && !behind(to)) wanted.push([g.name, g.name, to, 2e10 * (2 - facing) * (1.2 - away)]); });
    wanted.sort((a, b) => a[3] - b[3]).length = Math.min(wanted.length, 5);
    named.forEach((label) => { label.sprite.visible = false; });
    for (const [id, text, to] of wanted) {
      let label = named.get(id);
      if (!label) named.set(id, (label = { sprite: makeLabel(text), used: 0 }));
      labelGroup.add(label.sprite);
      label.used = performance.now();
      label.sprite.visible = true;
      label.sprite.position.copy(eye).addScaledVector(to, 400);
      label.sprite.position.y += 9;
      label.sprite.scale.set(56, 10.5, 1);
    }
    // Distances on the plates go stale, and plates cost memory: let go of those not seen for a while.
    named.forEach((label, id) => { if (performance.now() - label.used > 4000) { dropLabel(label); named.delete(id); } });
  };

  /** The planet a moon goes round fills part of its sky; a planet has its moons. */
  let skyOf: { id: PlanetId; list: Array<[BodyId, number, number, number]> } | null = null;
  const alienCompanions = (id: PlanetId): Array<[BodyId, number, number, number]> => {
    if (!isAlien(id)) return [];
    const { star, world } = lookUp(id)!;
    openSystem(star);
    if (skyOf?.id === id) return skyOf.list;
    const all = worldsOf(star), list: Array<[BodyId, number, number, number]> = [];
    if (world!.parent !== undefined) list.push([all[world!.parent].id, Math.min(16, 180 / Math.PI / world!.orbit), -14, 22]);
    else all.filter((m) => m.parent !== undefined && all[m.parent].id === id).forEach((m, i) => list.push([m.id, 1.6 + i * 0.7, 18 - i * 40, 30 - i * 7]));
    skyOf = { id, list };
    return list;
  };

  /** The two pictures of galaxies are the dearest to paint, so each takes a few frames. */
  const skies = ([[MILKY_WAY, 2048, uBandMap], [SPIRAL, 1024, uSpiralMap]] as const).map(([fragmentShader, width, use]) => ({ width, use, material: new THREE.ShaderMaterial({ vertexShader: BAKE_VERTEX, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending }), target: undefined as THREE.WebGLRenderTarget | undefined, done: 0 }));
  const paintSkies = () => {
    const sky = skies[0];
    if (!sky) return;
    sky.target = baker.paint(sky.material, sky.width, 1024, sky.target, sky.done, SKY_STRIPS);
    if (++sky.done < SKY_STRIPS) return;
    sky.use.value = sky.target.texture;
    sky.material.dispose();
    skies.shift();
  };

  return {
    group, toSun, nearest, earthAt: earth.position,
    get active() { return active; },
    get clearance() { return clearance; },
    get realm() { return realm; },
    prepare() { paintSkies(); baker.earth(); },
    earthSkin: () => baker.earth(),
    enter(eye, sunDir, place) { layOut(eye.x, eye.z, sunDir, place); active = true; },
    leave() { active = false; clearance = 1e6; heal(); closeSystem(); held.fill(null); },
    mapPosition(eye) {
      _v.subVectors(eye, earth.position);
      if (!mapped || _v.y < 0 || Math.hypot(_v.x, _v.z) > EARTH_RADIUS * 0.3) return null;
      return new THREE.Vector3(eye.x + shifted.x, _v.length() - EARTH_RADIUS, eye.z + shifted.z);
    },
    destinationBelow: (eye) => destinationUnder(_w.subVectors(eye, earth.position).normalize().applyQuaternion(_q.copy(earth.spin).invert())),
    shift(by) {
      slide(_w.copy(by).negate());
      shifted.add(by);
    },
    viewpoint(target, radii) {
      const view: SpaceView = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
      if (target === 'orbit') {
        // Behind and just below the station, looking along it with the globe filling the lower view.
        view.position.copy(stationAt).add(_v.set(-30, -18, 165));
        view.pitch = -0.12;
        return view;
      }
      if (target === 'asteroids') {
        view.position.copy(fieldAt).add(_v.set(0, 60, 0));
        _v.subVectors(sun.position, fieldAt);
        view.yaw = Math.atan2(_v.x, _v.z) - 0.8;
        return view;
      }
      if (target === 'galaxies' || target === 'andromeda') {
        // Out of the disc, along the level direction that shows the most of its face.
        const g = galaxies[target === 'galaxies' ? 0 : 1];
        _v.copy(_up).applyQuaternion(g.turn).setY(0).normalize();
        view.position.copy(g.at).addScaledVector(_v, GALAXY_RADIUS * 1.75);
        view.yaw = Math.atan2(_v.x, _v.z);
        return view;
      }
      if (isAlien(target)) openSystem(lookUp(target)!.star);
      const body = bodies.get(target)!;
      if (isMega(body) && body.structure === 'station') {
        // From the side, with the gun's prey in the same picture.
        const to = _v.subVectors(bodies.get(parents.get(target)!)!.position, body.position).setY(0).normalize(), side = new THREE.Vector3(-to.z, 0.12, to.x), lit = Math.sign(side.dot(_w.subVectors(sunOf(body).position, body.position))) || 1;
        side.set(side.x * lit, side.y, side.z * lit).addScaledVector(to, -0.05).normalize();
        view.position.copy(body.position).addScaledVector(side, body.radius * (radii ?? 4));
        view.yaw = Math.atan2(side.x, side.z) - lit * 0.42;
        return view;
      }
      return inFrontOf(body, radii ?? (target === 'blackhole' ? 19 : target === 'saturn' ? 4.6 : body.star ? 5 : 3.2), target === 'saturn' ? 0.45 : 0.7, view);
    },
    keepOut(eye) {
      for (const [id, body] of bodies) {
        // Only a world coming apart keeps the player off; the rest can be come down on, or fallen into.
        if (body.gone || !body.strain) continue;
        const limit = body.radius * 1.12;
        _v.subVectors(eye, body.position);
        if (_v.lengthSq() >= limit * limit) continue;
        eye.copy(body.position).addScaledVector(_v.normalize(), limit);
        return id;
      }
      return null;
    },
    grab(hand, origin, dir) {
      const id = pick(origin, dir, 0.03, null);
      if (!id || bodies.get(id)!.star || crashes.some((c) => c.age < 14 && (c.a === bodies.get(id) || c.b === bodies.get(id))) || held.some((h) => h?.id === id)) return null;
      const reach = bodies.get(id)!.position.distanceTo(origin);
      held[hand] = { id, reach, home: reach, velocity: new THREE.Vector3() };
      return id;
    },
    carry(hand, origin, dir, reel, dt) {
      const hold = held[hand];
      if (!hold || dt <= 0) return;
      const body = bodies.get(hold.id)!, onto = pick(origin, dir, 0.045, hold.id);
      hold.home *= Math.exp(reel * dt);
      // Pointing past another globe carries this one out to it, however far that is.
      const target = onto ? Math.max(bodies.get(onto)!.position.distanceTo(origin) - (body.radius + bodies.get(onto)!.radius) * 2.4, body.radius * 1.5) : hold.home;
      hold.reach *= Math.exp(THREE.MathUtils.clamp(Math.log(target / hold.reach), -1.6, 1.6) * Math.min(1, dt * 2.4));
      _w.copy(origin).addScaledVector(dir, hold.reach).sub(body.position).multiplyScalar(1 - Math.exp(-dt * 3.2));
      body.position.add(_w);
      carryMoons(hold.id, _w);
      hold.velocity.lerp(_w.divideScalar(dt), Math.min(1, dt * 8));
      for (const [id, other] of bodies) {
        if (other === body || other.gone || parents.get(id) === hold.id || other.position.distanceTo(body.position) > (body.radius + other.radius) * 1.3) continue;
        if (isMega(other) && other.structure === 'swarm') { if (!other.bursting) other.burst(); continue; }
        held[hand] = null;
        collide(hold.id, id, hold.velocity.clampLength(0, (body.radius + other.radius) * 1.6));
        return;
      }
    },
    release(hand) {
      const hold = held[hand];
      held[hand] = null;
      if (!hold) return null;
      const body = bodies.get(hold.id)!;
      let best: BodyId | null = null, least = Infinity;
      bodies.forEach((other, id) => {
        if (other === body || other.gone || id.endsWith('.swarm') || parents.get(id) === hold.id) return;
        const touch = body.radius + other.radius, d = _v.subVectors(other.position, body.position).length();
        const thrown = hold.velocity.length() > touch * 0.15 ? _v.dot(hold.velocity) / (d * hold.velocity.length()) : 0;
        const want = (d / touch) * (thrown > 0.92 ? 0.25 : 1);
        if (want < least) { least = want; best = id; }
      });
      if (!best || least > 9) return null;
      const target = bodies.get(best)!, touch = body.radius + target.radius;
      const far = target.distance > touch * 16;
      if (!far) collide(hold.id, best, hold.velocity.clampLength(0, touch * 1.6));
      return { a: hold.id, b: best, far };
    },
    meetTwin(wait) {
      if (bodies.has('twin') || earth.gone) this.restore();
      const twin = createWorld(baker, 'Another Earth', EARTH_RADIUS, SPECS.earth!.style);
      twin.spin.copy(earth.spin);
      admit('twin', twin);
      sizes.set('twin', EARTH_RADIUS);
      sorted = [...bodies.values()];
      return this.smash('twin', 'earth', Math.min(6, 1.12 + wait * 0.1));
    },
    smash(a, b, from = 3.3) {
      if ([a, b].some((id) => bodies.get(id)!.gone)) this.restore();
      const one = bodies.get(a)!, two = bodies.get(b)!, touch = one.radius + two.radius;
      const view: SpaceView = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
      if (b === 'blackhole') {
        const r = two.radius;
        inFrontOf(two, 14, 0.7, view);
        view.position.y += r * 5;
        view.pitch = -0.29;
        const out = _v.subVectors(view.position, two.position).setY(0).normalize().clone(), across = new THREE.Vector3(out.z, 0, -out.x);
        one.position.copy(two.position).addScaledVector(across, r * 7.5);
        one.position.y += r * 0.8;
        collide(a, b, out.multiplyScalar(r * 0.47));
        return view;
      }
      const light = sunOf(two);
      _v.subVectors(light.position, two.position).setY(0);
      if (two === light || _v.lengthSq() < 1) _v.set(0.3, 0, 1);
      _v.normalize();
      const side = new THREE.Vector3(_v.z, 0, -_v.x);
      // A quarter turn off the sunlight shows both the day side and the glow on the night side.
      const back = _v.clone().multiplyScalar(0.86).addScaledVector(side, 0.5).normalize(), across = new THREE.Vector3(back.z, 0, -back.x);
      const start = new THREE.Vector3().copy(two.position).addScaledVector(across, touch * from);
      start.y += touch * 0.15 * from;
      _w.subVectors(start, one.position);
      one.position.copy(start);
      carryMoons(a, _w);
      collide(a, b, new THREE.Vector3().copy(across).multiplyScalar(-touch * 0.25).addScaledVector(back, touch * 0.05).setY(-touch * 0.005));
      view.position.copy(two.position).addScaledVector(back, touch * 3.1).addScaledVector(across, touch * 0.55);
      view.position.y += touch * 0.5;
      view.yaw = Math.atan2(back.x, back.z);
      view.pitch = -0.1;
      return view;
    },
    restore() { if (active && crashes.length) { const at = sun.position.clone(); layOut(0, 0, toSun, null); slide(_w.subVectors(at, sun.position)); } },
    wrecked: (id) => Boolean(bodies.get(id)?.strain),
    get onCrash() { return onCrash; },
    set onCrash(to) { onCrash = to; },
    get onWonder() { return onWonder; },
    set onWonder(to) { onWonder = to; },
    damageAt(x, y, z, impactRadius) {
      if (!active) return false;
      _w.set(x, y, z);
      for (const body of bodies.values()) {
        if (body.star || _w.distanceTo(body.position) > body.radius * 1.05 + impactRadius) continue;
        body.scar(_w, impactRadius);
        if (!isMega(body) || body.structure !== 'swarm') return true;
      }
      return false;
    },
    update(elapsed, eye, camera, sky) {
      baker.budget = 1;
      uPixel.value = sky.pixel;
      const onEarth = sky.landed === 'earth';
      const rising = onEarth && !active;
      const ascent = rising ? THREE.MathUtils.smoothstep(eye.y, 2250, 2420) : 1;
      const companions = onEarth ? null : isAlien(sky.landed) ? alienCompanions(sky.landed) : COMPANIONS[sky.landed] ?? [];
      group.visible = rising ? ascent > 0 : onEarth || sky.airless;
      realm = rising ? 'city' : realm;
      if (!group.visible) return;
      const deep = active || sky.airless;
      dome.visible = stars.visible = nearPoints.visible = others.visible = deep;
      dust.visible = station.group.visible = field.group.visible = labelGroup.visible = active;
      galaxy.visible = false;
      if (deep) paintSkies();
      dome.position.copy(eye);
      uOthers.value = deep ? 1 : 0;
      if (deep && !rising) {
        now = galaxies.reduce((best, g, i) => (g.at.distanceToSquared(eye) < galaxies[best].at.distanceToSquared(eye) ? i : best), now);
        core.copy(galaxies[now].at);
        toGalaxy(eye, local);
        galaxies.forEach((g, i) => { g.disc!.visible = i !== now && active; if (g.disc!.visible) placeFar(g.disc!, g.at, eye, GALAXY_RADIUS); });
        // The band of the galaxy keeps its bright middle turned to the core, wherever in the disc the player is.
        _q.setFromAxisAngle(_up, Math.atan2(local.z, -local.x));
        dome.quaternion.copy(galaxies[now].turn).multiply(_q);
        stars.quaternion.copy(dome.quaternion);
        if (active) {
          drawNearStars();
          nearPoints.material.uniforms.uAt.value.subVectors(local, anchor).divideScalar(STAR_UNIT);
          nearPoints.material.uniforms.uTurn.value.setFromMatrix4(_m.makeRotationFromQuaternion(galaxies[now].turn));
        }
      }

      if (!onEarth) {
        // Standing on another world: only its neighbours show, at a fixed bearing.
        others.visible = nearPoints.visible = false;
        uStars.value = 0.5;
        uBand.value = 0.25;
        sun.position.copy(eye).addScaledVector(sky.sun, AU);
        bodies.forEach((body) => { body.mesh.visible = false; });
        companions!.forEach(([id, angle, bearing, height], i) => {
          const body = bodies.get(id)!;
          body.mesh.visible = true;
          body.fade = 1;
          body.distance = body.radius / Math.sin(angle * DEG);
          _v.set(Math.sin(bearing * DEG) * Math.cos(height * DEG), Math.sin(height * DEG), -Math.cos(bearing * DEG) * Math.cos(height * DEG));
          body.position.copy(eye).addScaledVector(_v, body.distance);
          if (id === 'earth') body.spin.setFromAxisAngle(_up, elapsed * 0.01 + 2);
          body.update(elapsed, eye, sun.position, camera, -9.6 + i * 0.1);
        });
        return;
      }

      if (rising) layOut(eye.x, eye.z, sky.sun, sky.place);
      // Distances first, then paint from the back forwards.
      clearance = Infinity;
      let star: AlienStar | null = null, gap = Infinity;
      if (active) {
        for (const s of near) { const d = s.at.distanceToSquared(local); if (d < gap) { gap = d; star = s; } }
        gap = Math.sqrt(gap);
        if (star && gap < SYSTEM_NEAR) openSystem(star);
        else if (system && system.sun.position.distanceTo(eye) > SYSTEM_FAR) closeSystem();
        if (!system || system.star.id !== star?.id) clearance = Math.max(gap - SYSTEM_NEAR * 0.5, 1e8);
      }
      let closest = Infinity;
      const home = rising || eye.distanceTo(sun.position) < 3e10;
      bodies.forEach((body, id) => {
        body.distance = eye.distanceTo(body.position);
        body.mesh.visible = !body.gone && (!rising || body === earth) && (home || SPECS[id] === undefined);
        if (body.gone) return;
        const mega = isMega(body) ? body : null, height = mega ? mega.gap(eye) : body.distance - body.radius * (id === 'blackhole' ? 0.6 : 1);
        if (mega) {
          // Its mirrors stand before and behind the star, so they are drawn right after it.
          if (mega.structure === 'swarm') mega.distance -= 1;
          const seen = met.has(mega);
          if (!seen && active && height < mega.radius * 4) { met.add(mega); onWonder?.(mega.structure, false); }
          if (mega.bursting && !ruined.has(mega)) { ruined.add(mega); onWonder?.(mega.structure, true); }
        }
        if (height < closest) { closest = height; Object.assign(nearest, { id, name: body.name, height, radius: body.radius }); }
        body.fade = rising ? ascent : 1;
      });
      clearance = Math.min(clearance, closest);
      sorted.sort((a, b) => b.distance - a.distance);
      let layer = 0;
      for (const body of sorted) if (body.mesh.visible) body.update(elapsed, eye, sunOf(body).position, camera, -9.8 + 0.12 * layer++);
      for (const crash of crashes) crash.update(sky.dt * sky.pace, eye, sun.position, camera, crash.b.mesh.children[0].renderOrder);
      if (rising) return;
      fireControl(sky.dt * sky.pace, elapsed, eye);

      // From within the disc or the bulge the galaxy is a band across the sky; it shows its shape from above or beyond.
      const rim = Math.hypot(local.x, local.z) / GALAXY_RADIUS, above = Math.abs(local.y) / GALAXY_RADIUS / (0.11 + 0.16 * Math.exp(-((rim * 6) ** 2)));
      const away = THREE.MathUtils.smoothstep(Math.hypot(above, Math.max(0, rim - 0.95) * 6), 0.25, 1);
      uStars.value = 1 - away * 0.75;
      uBand.value = 1 - away;
      galaxy.visible = away > 0;
      if (galaxy.visible) {
        const reach = core.distanceTo(eye), shrink = 90_000 / (reach + GALAXY_RADIUS);
        galaxy.quaternion.copy(galaxies[now].turn);
        galaxy.position.copy(eye).addScaledVector(_v.subVectors(core, eye), shrink);
        galaxy.scale.setScalar(GALAXY_RADIUS * shrink);
        uGalaxy.value = away;
      }
      const stationGap = eye.distanceTo(stationAt), fieldGap = eye.distanceTo(fieldAt);
      station.group.visible = stationGap < 40_000;
      station.group.position.copy(stationAt);
      field.group.visible = fieldGap < 90_000;
      field.group.position.copy(fieldAt);
      if (field.group.visible) field.update(elapsed);
      clearance = Math.max(1, Math.min(clearance, Math.max(60, stationGap - 60), Math.max(500, fieldGap - FIELD_RADIUS)));
      realm = away > 0.5 ? (now === 1 ? 'andromeda' : 'galaxies') : nearest.id === 'blackhole' ? 'blackhole' : sun.distance > 6e9 ? 'stars' : fieldGap < FIELD_RADIUS * 3 ? 'asteroids' : nearest.id === 'earth' && nearest.height < EARTH_RADIUS ? 'orbit' : 'planets';

      // Dust drifts by at a pace the eye can follow, whatever the real speed is.
      const speed = sky.travel.length();
      if (speed > 1) uTravel.value.addScaledVector(sky.travel, (Math.min(0.55, speed / 420) / speed) * sky.dt);
      uTravel.value.set(uTravel.value.x % 1, uTravel.value.y % 1, uTravel.value.z % 1);

      for (const { sprite, body, moonOf } of labels) {
        const angle = (body.radius * (body.position === core ? 5 : 1)) / body.distance;
        const close = !moonOf || moonOf.distance < moonOf.radius * 40 || body.distance < body.radius * 60, far = body === sun || body.position === core;
        sprite.visible = !body.gone && close && angle < 0.12 && (far || body.distance < SYSTEM_FAR) && (body !== sun || (now === 0 && body.distance < 6e10)) && (body.position !== core || (sun.distance > 2e10 && away < 0.5));
        if (!sprite.visible) continue;
        _v.subVectors(body.position, eye).normalize();
        for (const other of sorted) {
          // A nearer globe hides the name along with the body.
          const along = _w.subVectors(other.position, eye).dot(_v);
          if (other !== body && !other.gone && along > 0 && other.distance < body.distance && _w.lengthSq() - along * along < other.radius * other.radius) sprite.visible = false;
        }
        sprite.position.copy(eye).addScaledVector(_v, 400);
        sprite.position.y += 400 * (Math.max(angle, 0.002) + 0.024);
        sprite.scale.set(75, 14, 1);
      }
      nameStars(eye, camera, away);
    },
    dispose() {
      heal();
      bodies.forEach((body) => body.dispose());
      labels.forEach(dropLabel);
      named.forEach(dropLabel);
      station.dispose();
      field.dispose();
      for (const o of [dome, stars, nearPoints, disc, arms, dust, ...others.children] as THREE.Mesh[]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
      beam.dispose();
      baker.dispose();
    },
  };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FlightAudioEngine } from './audio';
import type { GodModeEffectsSystem } from './godModeEffects';
import type { HeroCityHandle } from './heroCities';
import { cityRiver } from './worldRegions';
import { CORE_FOG_GLSL, coreUniforms } from './renderCore';
import { FIRE_GLSL, turnToPlace } from './spaceBodies';

const SLABS = 240;
/** Radius of the Earth that comes down: a real one, in metres. */
const EARTH = 6_371_000;
/** Metres at which it is first seen, and at which the last seconds begin. */
const FIRST = 7e7, LOW = 1600;
/** Seconds at which it is that low, and at which the two meet. */
const ARRIVED = 54, MET = 70;
/** Below this the two airs touch, and below that the city overhead stands in the scene as real walls. */
const AIR = 130_000, CITY = 9000;

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
  gl_Position.z = gl_Position.w * 0.999998;
}`;

/**
 * The whole other Earth, traced per pixel: at any distance the curve, the rim of air and the size of
 * things are those of a real planet, so nothing has to be swapped on the way down.
 */
const SKY_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform float uGap, uTime, uPixel, uHeat, uFlash, uSeen;
uniform mat3 uLean, uTurn;
uniform vec3 uLight;
uniform vec4 uRiver;
uniform sampler2D tfNoise, uMap, uAux;
${FIRE_GLSL}
const float R = ${EARTH.toFixed(1)};
vec2 toss( vec2 cell ) { return fract( sin( vec2( dot( cell, vec2( 127.1, 311.7 ) ), dot( cell, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 ); }
// Noise whose grains are a fixed size in metres; mip levels let each size appear only once it can be seen.
// Every corner of a net of triangles takes its own piece of the picture, so nothing ever comes round again.
vec4 grain( vec2 q, float size, float foot ) {
  if ( foot > size * 0.25 ) return vec4( 0.5 );
  float lod = max( log2( foot * 256.0 / size ), 0.0 );
  vec2 p = q / size, s = mat2( 1.0, 0.0, -0.57735, 1.1547 ) * p * 1.7, base = floor( s ), f = s - base;
  float z = 1.0 - f.x - f.y, far = step( z, 0.0 );
  vec3 w = mix( vec3( z, f.y, f.x ), vec3( -z, 1.0 - f.y, 1.0 - f.x ), far );
  w *= w * w; w /= w.x + w.y + w.z;
  return textureLod( tfNoise, p + toss( base + far ), lod ) * w.x + textureLod( tfNoise, p + toss( base + vec2( far, 1.0 - far ) ), lod ) * w.y + textureLod( tfNoise, p + toss( base + vec2( 1.0 - far, far ) ), lod ) * w.z;
}
// One size of rift: only here and there, and only once it is wide enough to see.
float rift( float line, float where, float size, float foot, float open ) {
  return smoothstep( 0.05 * open, 0.0, abs( line - 0.5 ) ) * smoothstep( 0.5, 0.58, where ) * smoothstep( size * 0.012, size * 0.004, foot );
}
vec2 globe( vec3 n ) {
  vec3 g = uTurn * vec3( n.x, -n.y, -n.z );
  return vec2( atan( g.z, -g.x ) / 6.2831853, asin( clamp( g.y, -1.0, 1.0 ) ) / 3.14159265 + 0.5 );
}
// Where the ray meets a sphere of the given height above the ground overhead; x: distance in radii, y: below zero for a miss.
vec2 meet( float k, float y ) { float b = ( 1.0 + k ) * y, c = k * ( 2.0 + k ), d = b * b - c; return vec2( d > 0.0 && b > 0.0 ? c / ( b + sqrt( d ) ) : -1.0, d ); }
void main() {
  vec3 up = normalize( vDir ), dir = uLean * up;
  float gap = max( uGap - cameraPosition.y, 1.0 ), k = gap / R;
  vec2 ground = meet( k, dir.y );
  float day = 0.0; vec3 colour = vec3( 0.0 ); float cover = 0.0;
  if ( ground.x > 0.0 ) {
    float far = ground.x * R;
    vec3 n = dir * ground.x - vec3( 0.0, 1.0 + k, 0.0 );
    n = normalize( n );
    float facing = max( -dot( n, dir ), 0.0 ), foot = far * uPixel / max( facing, 0.12 );
    vec2 q = cameraPosition.xz + dir.xz * far, uv = globe( n );
    vec4 g1 = grain( q, 420000.0, foot ), g2 = grain( q, 91000.0, foot ), g3 = grain( q, 19000.0, foot ), g4 = grain( q, 4100.0, foot ), g5 = grain( q, 760.0, foot );
    // The photograph has ten kilometres to a dot. Looking it up a little to one side, by smaller and smaller
    // amounts, breaks its soft edges into bays, capes and valleys where the real ones are, and nowhere else.
    vec2 bend = ( g2.rg - 0.5 ) * 34000.0 + ( g3.rg - 0.5 ) * 15000.0 + ( g4.rg - 0.5 ) * 5000.0 + ( g5.rg - 0.5 ) * 1400.0;
    vec2 metre = vec2( 1.0 / max( cos( ( uv.y - 0.5 ) * 3.14159 ), 0.1 ), 2.0 ) / ( 6.2831853 * R ), at = uv + bend * metre;
    float lod = log2( max( foot * 4096.0 / ( 6.2831853 * R ), 1.0 ) );
    vec4 photo = textureLod( uMap, at, lod );
    vec3 map = photo.rgb * photo.rgb;
    vec4 aux = textureLod( uAux, at, max( lod - 1.0, 0.0 ) );
    float r = length( q ), near = smoothstep( 32000.0, 9000.0, r + ( g3.b - 0.5 ) * 26000.0 );
    float soft = clamp( foot / 30000.0, 0.03, 0.3 );
    float land = max( smoothstep( 0.5 - soft, 0.5 + soft, 1.0 - aux.g ), near );
    // Valleys drain to one line, which is only drawn where it is wide enough to be water.
    float river = smoothstep( 0.012, 0.004, abs( g2.b - 0.5 + ( g3.r - 0.5 ) * 0.14 + ( g4.r - 0.5 ) * 0.03 ) ) * smoothstep( 1500.0, 500.0, foot ) * land;
    // The city's own river runs on between the same banks, and only wanders once it is out of the streets.
    float along = abs( dot( q, uRiver.yx ) ), bank = abs( dot( q, uRiver.xy ) - uRiver.z + ( g2.r - 0.5 ) * 9000.0 * smoothstep( 5200.0, 15000.0, along ) );
    river = max( river, smoothstep( uRiver.w + foot, uRiver.w - foot, bank ) * step( 1.0, uRiver.w ) * smoothstep( 40000.0, 20000.0, along ) );
    // The lie of the land, from the measured heights and then from finer noise.
    vec2 rise = vec2( textureLod( uMap, at + vec2( 0.00045, 0.0 ), lod ).a, textureLod( uMap, at + vec2( 0.0, 0.0009 ), lod ).a ) - photo.a;
    float rough = smoothstep( 0.02, 0.2, photo.a - 0.42 );
    // Forest, field and bare ground keep to the colour of the country around them.
    float wood = smoothstep( 0.44, 0.6, g3.g * 0.5 + g4.b * 0.35 + g5.g * 0.15 );
    vec3 soil = mix( map, mix( vec3( 0.10, 0.085, 0.05 ), vec3( 0.022, 0.042, 0.015 ), wood ), near * 0.8 );
    soil *= mix( vec3( 1.22, 1.16, 1.05 ), vec3( 0.62, 0.72, 0.58 ), wood );
    soil *= 1.0 + ( g2.a - 0.5 ) * 0.5 + ( g5.b - 0.5 ) * 0.4;
    float plot = smoothstep( 260.0, 60.0, foot ) * ( 1.0 - rough ) * ( 1.0 - wood );
    if ( plot > 0.0 ) { vec2 cell = floor( mat2( 0.96, 0.28, -0.28, 0.96 ) * ( q + ( g3.rg - 0.5 ) * 1500.0 ) / vec2( 640.0, 410.0 ) ); vec2 t = toss( cell ); soil *= 1.0 + plot * ( vec3( t.x, t.y, t.x ) - 0.5 ) * vec3( 0.7, 0.55, 0.5 ); }
    soil = mix( soil, map * 0.35 + vec3( 0.004, 0.018, 0.026 ), river * 0.85 );
    // Fields, then streets and roofs around the city that is coming down.
    float town = land * smoothstep( 21000.0, 5000.0, r + ( g3.g - 0.5 ) * 30000.0 );
    // Elsewhere they gather where the lamps are at night: thickest in the middle, frayed to villages.
    float lamps = clamp( aux.b * 1.4, 0.0, 1.0 ), spread = g3.r * 0.45 + g4.g * 0.35 + g5.r * 0.2;
    town = max( town, land * smoothstep( 0.62 - lamps * 0.3, 0.74 - lamps * 0.25, spread ) * smoothstep( 0.04, 0.3, lamps ) );
    float seen = smoothstep( 60.0, 8.0, foot );
    vec2 block = abs( fract( q / vec2( 92.0, 68.0 ) ) - 0.5 );
    vec4 lot = textureLod( tfNoise, floor( q / vec2( 23.0, 22.6 ) ) * 0.137, 0.0 );
    vec3 roofs = mix( vec3( 0.15, 0.14, 0.13 ) * ( 0.7 + g4.r * 0.6 ), vec3( 0.07, 0.065, 0.065 ) + lot.rgb * vec3( 0.10, 0.075, 0.06 ) * lot.a * 1.6, seen );
    // Parks and yards break up the grid, and avenues are wider than streets.
    vec4 ward = textureLod( tfNoise, floor( q / vec2( 276.0, 340.0 ) ) * 0.071, 0.0 );
    roofs = mix( roofs * ( 0.8 + ward.r * 0.4 ), vec3( 0.03, 0.055, 0.02 ) * ( 0.6 + g5.g ), smoothstep( 0.68, 0.72, ward.b ) * seen );
    roofs = mix( roofs, vec3( 0.03 ), smoothstep( 0.4, 0.43, max( block.x, block.y ) ) * seen );
    soil = mix( soil, mix( mix( soil, roofs, 0.45 ), roofs, max( seen, smoothstep( 30000.0, 9000.0, r ) ) ), town * 0.9 * ( 1.0 - river ) );
    // Shallow water shows its bed along every coast.
    vec3 sea = mix( map, vec3( 0.006, 0.026, 0.05 ), near ) * ( 1.0 + ( g2.r - 0.5 ) * 0.25 + ( g4.r - 0.5 ) * 0.2 );
    sea += vec3( 0.004, 0.035, 0.036 ) * smoothstep( 0.2, 0.48, 1.0 - aux.g ) * ( 1.0 - land );
    colour = mix( sea, soil, clamp( land, 0.0, 1.0 ) );
    day = dot( n, uLight );
    // Slopes catch the light.
    vec4 toward = grain( q + uLight.xz * 900.0, 19000.0, foot );
    float slope = ( -dot( rise, uLight.xz ) * 7.0 + ( g3.a - toward.a ) * ( 0.5 + rough * 3.0 ) ) * land;
    float lit = max( day + clamp( slope, -0.5, 0.6 ), 0.0 ) * smoothstep( -0.05, 0.12, day );
    vec3 warm = mix( vec3( 1.0, 0.42, 0.18 ), vec3( 1.0 ), smoothstep( -0.02, 0.3, day ) );
    // Clouds stand kilometres clear of the ground, so they slide over it as it comes.
    vec2 high = meet( max( k - 9000.0 / R, 1e-7 ), dir.y );
    vec2 qc = cameraPosition.xz + dir.xz * max( high.x, 0.0 ) * R;
    float over = gap > 9000.0 ? 1.0 : 0.0, wind = uTime * 6.0;
    vec4 c1 = grain( qc + wind, 150000.0, foot ), c2 = grain( qc - wind, 37000.0, foot ), c3 = grain( qc + wind * 2.0, 8000.0, foot );
    // The real weather, frayed at its edges the same way as the coasts; a little fair-weather cloud over the city.
    vec2 fray = ( ( c1.rg - 0.5 ) * 52000.0 + ( c2.rg - 0.5 ) * 21000.0 + ( c3.rg - 0.5 ) * 5000.0 ) * metre;
    vec2 over_ = uv + fray;
    float raw = textureLod( uAux, over_, max( lod - 1.0, 0.0 ) ).r, puff = c1.b * 0.4 + c2.g * 0.4 + c3.r * 0.2;
    float cloud = smoothstep( 0.16, 0.62, raw * ( 0.45 + puff * 1.25 ) + near * smoothstep( 0.55, 0.75, puff ) * 0.5 ) * over;
    float ahead = textureLod( uAux, over_ + uLight.xz * 9000.0 * metre, max( lod - 1.0, 0.0 ) ).r;
    vec4 a2 = grain( qc - wind + uLight.xz * 2600.0, 37000.0, foot );
    float lean = clamp( 1.0 + ( c2.g - a2.g ) * 2.4 + ( raw - ahead ) * 0.8, 0.4, 1.4 );
    colour *= ( lit * 2.4 + 0.02 ) * ( 1.0 - cloud * 0.5 );
    colour += vec3( 1.0, 0.8, 0.55 ) * pow( max( dot( n, normalize( uLight - dir ) ), 0.0 ), 60.0 ) * ( 1.0 - land ) * ( 1.0 - cloud ) * 0.10 * smoothstep( 14000.0, 60000.0, gap );
    float dark = smoothstep( 0.10, -0.12, day );
    colour += vec3( 1.0, 0.62, 0.3 ) * ( aux.b * ( 0.6 + 2.6 * smoothstep( 0.45, 0.75, g3.r ) ) + town * step( 0.86, lot.a ) * seen * 0.8 ) * dark;
    colour = mix( colour, vec3( 0.92, 0.95, 1.0 ) * ( max( day * 1.15, 0.0 ) * 1.9 * lean + 0.012 ), cloud * 0.95 ) * warm;
    // Its own air, seen from outside: a blue veil that thickens to the rim.
    float veil = ( 0.10 + 0.8 * pow( 1.0 - facing, 3.0 ) ) * smoothstep( 4000.0, 90000.0, gap );
    colour += vec3( 0.11, 0.25, 0.54 ) * veil * clamp( day * 1.5 + 0.12, 0.0, 1.2 ) * mix( warm, vec3( 1.0 ), 0.5 );
    // The crust splits as the two worlds pull at each other: great rifts first, then streets.
    float open = smoothstep( 420000.0, 6000.0, gap );
    float crack = max( rift( g1.a + ( g2.b - 0.5 ) * 0.10 + ( g3.b - 0.5 ) * 0.04, g1.b + 0.05, 420000.0, foot, open ),
      max( rift( g2.a + ( g3.b - 0.5 ) * 0.12, g1.r + 0.02, 91000.0, foot, open ), max( rift( g3.a + ( g4.b - 0.5 ) * 0.12, g2.b + 0.02, 19000.0, foot, open ), rift( g4.a + ( g5.b - 0.5 ) * 0.14, g3.b + 0.04, 4100.0, foot, open ) ) ) );
    colour *= 1.0 - smoothstep( 0.0, 0.35, crack ) * 0.7 * open;
    colour += fire( crack * open * ( 0.62 + 0.2 * sin( uTime * 1.7 + r * 0.0004 ) ) + 0.18 * crack ) * ( 1.0 - cloud * 0.6 ) * open;
    colour *= mix( vec3( 1.0 ), vec3( 1.2, 0.86, 0.72 ), uHeat ) * mix( vec3( 0.62, 0.36, 0.26 ), vec3( 1.0 ), smoothstep( 7000.0, 40000.0, gap ) ) * mix( 0.62, 1.0, smoothstep( 2000.0, 9000.0, gap ) );
    cover = smoothstep( 0.0, 0.0012, ground.y );
  }
  // Light held in the thin shell of air past the edge.
  float above = ground.y < 0.0 ? -ground.y / ( 1.0 + sqrt( 1.0 - ground.y ) ) : 0.0;
  vec3 edge = normalize( dir * max( dir.y * ( 1.0 + k ), 0.0 ) - vec3( 0.0, 1.0 + k, 0.0 ) );
  float rim = smoothstep( 2000.0, 40000.0, gap ) * exp( -above / 0.011 ) * step( 0.0, dir.y ) * ( 1.0 - cover ), sunny = dot( edge, uLight );
  vec3 halo = mix( vec3( 1.0, 0.35, 0.12 ), vec3( 0.28, 0.56, 1.0 ), smoothstep( -0.1, 0.3, sunny ) ) * smoothstep( -0.35, 0.2, sunny ) * 1.3;
  colour = colour * cover + halo * rim;
  float alpha = max( cover, rim * 0.75 );
  // Our own air lies in front of it, for as much of the way as there is air.
  float away = cover > 0.0 ? ground.x * R : 1e9, air = min( away, 9000.0 / max( up.y, 0.04 ) );
  float through = exp( -air * 0.000013 );
  vec3 seenThrough = mix( mix( tfHazeLow.rgb, tfHazeHigh.rgb, clamp( up.y * 1.8, 0.0, 0.8 ) ) * alpha, colour, through );
  if ( uGap < 14000.0 ) seenThrough = mix( tfApplyFog( colour, cameraPosition + up * min( away, 60000.0 ) ), seenThrough, smoothstep( 5000.0, 14000.0, uGap ) );
  colour = seenThrough;
  // Where the two airs are crushed together they burn: a sheet of fire halfway up that streams outward and tears open.
  if ( uHeat > 0.0 && up.y > 0.015 ) {
    float half_ = max( gap * 0.5, 600.0 ); vec2 p = up.xz / up.y * half_ / ( 700.0 + half_ * 0.55 );
    float out_ = length( p ); vec2 flow = p / max( out_, 0.05 );
    vec4 w = texture2D( tfNoise, p * 0.09 - flow * uTime * 0.012 );
    vec4 v = texture2D( tfNoise, p * 0.31 - flow * uTime * 0.05 + ( w.rg - 0.5 ) * 0.5 );
    vec4 u = texture2D( tfNoise, p * 1.1 - flow * uTime * 0.11 + ( v.rg - 0.5 ) * 0.6 );
    float body = w.r * 0.5 + v.g * 0.32 + u.r * 0.18;
    float sheet = smoothstep( 0.72 - uHeat * 0.42, 0.98 - uHeat * 0.32, body + exp( -out_ * 0.7 ) * uHeat * 0.16 ) * smoothstep( 0.0, 0.1, up.y );
    float hot = pow( body * 1.35, 2.0 ) * ( 0.5 + uHeat * 0.65 );
    colour = mix( colour, fire( hot ) * 0.75 + vec3( 0.05, 0.022, 0.018 ), sheet * min( uHeat * 1.4, 0.94 ) );
    alpha = max( alpha, sheet * uHeat );
  }
  colour += vec3( 1.0, 0.8, 0.55 ) * uFlash * 5.0; alpha = max( alpha, min( uFlash, 1.0 ) );
  gl_FragColor = vec4( colour, 1.0 );
#include <tonemapping_fragment>
#include <colorspace_fragment>
  gl_FragColor = vec4( gl_FragColor.rgb * uSeen, alpha * uSeen );
}`;

/** The rest of the city, past the streets that really exist: how far it reaches, and its blocks, which are those the ground is painted with. */
const SPRAWL = 5200, BLOCK = [92, 68] as const, HOUSES = 14000;

function houseSkin(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.width = 128; canvas.height = 256;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 14; y++) for (let x = 0; x < 8; x++) {
    ctx.fillStyle = Math.random() < 0.12 ? '#e8b878' : ['#4a4a50', '#5b5a5e', '#3d3f47'][Math.floor(Math.random() * 3)];
    ctx.fillRect(4 + x * 16, 8 + y * 18, 8, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(3 + x * 16, 18 + y * 18, 10, 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

const _down = new THREE.Vector3(), _turn = new THREE.Quaternion();

interface Slab { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; turn: number; on: boolean }

export interface IncursionWorld {
  effects: GodModeEffectsSystem;
  audio: FlightAudioEngine;
  ground: (x: number, z: number) => number;
  shake: (amount: number) => void;
  panic: (x: number, z: number, radius: number) => void;
  /** Red while it lasts, then the world's own again. */
  sky: (red: boolean) => void;
  /** The two airs meet: a blow that is felt everywhere. */
  strike: () => void;
  /** Colour and clouds of Earth, once they have been painted. */
  skin: () => { map: THREE.WebGLRenderTarget; aux: THREE.WebGLRenderTarget } | undefined;
  place: () => { lat: number; lng: number };
  /** The two have met: whoever is still down here is thrown clear. */
  launch: () => void;
}

/**
 * Another Earth comes down on this one. Its city is this city seen in a mirror, so every tower meets
 * its own twin tip to tip, and `tfCrush` in renderCore grinds both down to the plane where they touch:
 * thousands of buildings break for the price of a few vertex instructions.
 */
export class Incursion {
  readonly group = new THREE.Group();
  private readonly twin = new THREE.Group();
  private readonly dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** The way to the other Earth: across the sky at first, straight up by the time it is near. */
  private readonly toward = new THREE.Vector3();
  private readonly slabs: THREE.InstancedMesh;
  private readonly houses: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly loose: Slab[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly pending: THREE.Mesh[][] = [];
  /** Copies made so far for the set being merged. */
  private parts: THREE.BufferGeometry[] = [];
  /** The outer houses, still being put up: some each frame, long before they can be seen. */
  private outskirts: Generator<void> | null = null;
  private towers: Array<{ x: number; z: number; height: number; width: number }> = [];
  private origin: readonly [number, number] = [0, 0];
  private clock = -1;
  private due = 0;
  private met = false;
  private struck = false;
  private cursor = 0;

  constructor(noise: { value: THREE.Texture | null }, private readonly world: IncursionWorld) {
    this.group.name = 'IncursionRoot';
    this.group.visible = false;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 16), new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT.replace('void main', `${CORE_FOG_GLSL}\nvoid main`),
      uniforms: {
        ...coreUniforms, tfNoise: noise, uMap: { value: null }, uAux: { value: null }, uGap: { value: FIRST }, uTime: { value: 0 }, uPixel: { value: 0.001 }, uHeat: { value: 0 }, uFlash: { value: 0 }, uSeen: { value: 0 },
        uLean: { value: new THREE.Matrix3() }, uTurn: { value: new THREE.Matrix3() }, uLight: { value: new THREE.Vector3(0, -1, 0) }, uRiver: { value: new THREE.Vector4() },
      },
      side: THREE.BackSide, depthWrite: false, transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.dome.frustumCulled = false;
    // After everything solid, so that only open sky is traced, and before smoke and glass.
    this.dome.renderOrder = -5;
    const lump = new THREE.IcosahedronGeometry(1, 1), p = lump.attributes.position;
    // Broken masonry: a slab with its corners knocked off.
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i), k = 0.78 + 0.3 * Math.abs(Math.sin(v.x * 9.1 + v.y * 5.3 + v.z * 7.7));
      p.setXYZ(i, THREE.MathUtils.clamp(v.x * 1.5, -1, 1) * k, THREE.MathUtils.clamp(v.y * 1.6, -0.42, 0.42) * k, THREE.MathUtils.clamp(v.z * 1.5, -0.8, 0.8) * k);
    }
    lump.computeVertexNormals();
    this.slabs = new THREE.InstancedMesh(lump, new THREE.MeshStandardMaterial({ color: '#8b8378', roughness: 0.95 }), SLABS);
    this.slabs.frustumCulled = false;
    this.slabs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < SLABS; i++) {
      this.slabs.setMatrixAt(i, this.dummy.matrix);
      this.loose.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, turn: 0, on: false });
    }
    // Roofs take a corner of the picture where there is no window.
    const house = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), uv = house.attributes.uv;
    for (let i = 8; i < 16; i++) uv.setXY(i, 0.01, 0.99);
    this.houses = new THREE.InstancedMesh(house, new THREE.MeshStandardMaterial({ map: houseSkin(), roughness: 0.9 }), HOUSES);
    this.houses.frustumCulled = false;
    this.twin.scale.y = -1;
    this.twin.visible = false;
    this.group.add(this.dome, this.twin, this.slabs);
  }

  get running(): boolean { return this.clock >= 0; }
  /** Seconds until the two worlds meet. */
  get left(): number { return Math.max(0, MET - this.clock); }

  start(city: HeroCityHandle | null, origin: readonly [number, number], ahead: THREE.Vector3): void {
    if (this.running) return;
    this.reset();
    this.origin = origin;
    this.clock = 0;
    this.group.visible = true;
    this.group.position.set(origin[0], 0, origin[1]);
    this.towers = city?.crowdMetadata.buildings.filter((b) => b.height > 14) ?? [];
    if (city) this.gather(city.group);
    const river = city ? cityRiver(city.crowdMetadata.cityId) : undefined, [ox, oz] = origin;
    if (river) this.dome.material.uniforms.uRiver.value.set(river.axis === 'z' ? 1 : 0, river.axis === 'z' ? 0 : 1, river.center + (river.axis === 'z' ? ox : oz), river.halfWidth);
    else this.dome.material.uniforms.uRiver.value.setScalar(0);
    this.houses.count = 0;
    this.outskirts = this.spread(river);
    // It is first seen where the player is looking, well up the sky.
    this.toward.set(ahead.x, 0, ahead.z);
    if (this.toward.lengthSq() < 0.01) this.toward.set(0, 0, -1);
    this.toward.normalize();
    const { lat, lng } = this.world.place(), { uniforms } = this.dome.material;
    uniforms.uTurn.value.setFromMatrix4(this.dummy.matrix.makeRotationFromQuaternion(turnToPlace(lat, lng, new THREE.Quaternion()).invert()));
    this.world.skin();
    this.world.shake(0.3);
  }

  /** Builds on where the real streets stop, thinner and lower the further out, so that the city has no edge. */
  private *spread(river?: ReturnType<typeof cityRiver>): Generator<void> {
    const { houses, dummy, towers } = this, [ox, oz] = this.origin, tint = new THREE.Color(), paints = ['#d8d0c6', '#cbbfb2', '#b7b4b2', '#e2dcd2', '#b08a78', '#c4bcb2'];
    // How far the real streets reach each way. Whatever stands empty short of that is a park, a square or the river.
    const reach = new Float32Array(48), way = (x: number, z: number) => Math.floor((Math.atan2(z, x) / Math.PI + 1) * 24) % 48;
    for (const b of towers) for (const w of [47, 48, 49]) { const i = (way(b.x, b.z) + w) % 48; reach[i] = Math.max(reach[i], Math.hypot(b.x, b.z)); }
    const rim = towers.reduce((m, b) => Math.max(m, Math.hypot(b.x, b.z)), 0) * 0.75, edge = towers.filter((b) => Math.hypot(b.x, b.z) > rim);
    let n = 0;
    const cells: Array<[number, number, number]> = [];
    for (let i = -Math.ceil(SPRAWL / BLOCK[0]); i * BLOCK[0] < SPRAWL; i++) for (let k = -Math.ceil(SPRAWL / BLOCK[1]); k * BLOCK[1] < SPRAWL; k++) {
      const a = i + Math.floor(ox / BLOCK[0]), b = k + Math.floor(oz / BLOCK[1]), far = Math.hypot(i * BLOCK[0], k * BLOCK[1]);
      const x = (a + 0.5) * BLOCK[0] - ox, z = (b + 0.5) * BLOCK[1] - oz;
      if (river && Math.abs((river.axis === 'z' ? x : z) - river.center) < river.halfWidth + 46) continue;
      if (far < SPRAWL && Math.hypot(x, z) > reach[way(x, z)]) cells.push([a, b, far]);
    }
    yield;
    cells.sort((a, b) => a[2] - b[2]);
    for (const [i, [a, b, far]] of cells.entries()) {
      if (i % 60 === 0) yield;
      const rows = far < 1500 ? 6 : far < 2200 ? 4 : far < 3200 ? 2 : 1, wide = rows === 6 ? 3 : rows > 1 ? 2 : 1, deep = rows / wide, low = THREE.MathUtils.lerp(1, 0.45, THREE.MathUtils.smoothstep(far, 1100, 3600));
      for (let j = 0; j < rows && n < HOUSES; j++) {
        if (Math.random() < 0.2 + 0.8 * THREE.MathUtils.smoothstep(far, SPRAWL * 0.35, SPRAWL)) continue;
        const w = 78 / wide * (0.5 + Math.random() * 0.46), d = 54 / deep * (0.56 + Math.random() * 0.4);
        dummy.position.set((a + 0.5) * BLOCK[0] - ox + ((j % wide + 0.5) / wide - 0.5) * 78, 0, (b + 0.5) * BLOCK[1] - oz + ((Math.floor(j / wide) + 0.5) / deep - 0.5) * 54);
        dummy.rotation.set(0, 0, 0);
        // As tall as the buildings where the real streets end.
        dummy.scale.set(w, (edge.length ? edge[Math.floor(Math.random() * edge.length)].height : 30) * low * (0.8 + Math.random() * 0.4), d);
        dummy.updateMatrix();
        houses.setMatrixAt(n, dummy.matrix);
        houses.setColorAt(n++, tint.set(paints[Math.floor(Math.random() * paints.length)]).multiplyScalar(0.55 + Math.random() * 0.6));
      }
    }
    houses.count = n;
    houses.instanceMatrix.needsUpdate = true;
    if (houses.instanceColor) houses.instanceColor.needsUpdate = true;
    this.twin.add(houses);
  }

  /** Sorts the city's own walls, streets and ground into a few large pieces, merged one a frame. */
  private gather(root: THREE.Group): void {
    const sets = new Map<string, THREE.Mesh[]>(), box = new THREE.Box3();
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || !(mesh.layers.mask & 1) || mesh.name === 'UnifiedCityTerrainTiles' || Array.isArray(mesh.material) || mesh.material.transparent) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      if (box.max.y < 40 && !/^(City|Unified)/.test(mesh.name)) return;
      const cell = mesh.name === 'CityBuildings' ? `${Math.sign(Math.round((box.min.x + box.max.x - 2 * this.origin[0]) / 1400))},${Math.sign(Math.round((box.min.z + box.max.z - 2 * this.origin[1]) / 1400))}` : '';
      const key = `${mesh.material.uuid}|${Object.keys(mesh.geometry.attributes).sort()}|${!!mesh.geometry.index}|${cell}`;
      sets.get(key)?.push(mesh) ?? sets.set(key, [mesh]);
    });
    this.pending.push(...sets.values());
  }

  private build(): void {
    const set = this.pending[this.pending.length - 1];
    if (!set) {
      if (this.outskirts?.next().done) this.outskirts = null;
      return;
    }
    const [x, z] = this.origin, { parts } = this, until = performance.now() + 2;
    while (parts.length < set.length) {
      if (performance.now() > until) return;
      const mesh = set[parts.length];
      const part = mesh.geometry.clone().applyMatrix4(this.dummy.matrix.makeTranslation(-x, 0, -z).multiply(mesh.matrixWorld)), normal = part.attributes.normal;
      // Streets hang face down, where no light would reach them: they take what slips in from the side.
      if (/^City(Roads|Sidewalks|Crossings|Lawn|Gardens)/.test(mesh.name) && normal) for (let i = 0, { x: sx, z: sz } = coreUniforms.tfSun.value; i < normal.count; i++) normal.setXYZ(i, -sz * 0.8, 0.6, sx * 0.8);
      parts.push(part);
    }
    this.pending.pop();
    this.parts = [];
    const merged = parts.length > 1 ? mergeGeometries(parts) : parts[0];
    if (!merged) return;
    if (parts.length > 1) for (const part of parts) part.dispose();
    this.twin.add(new THREE.Mesh(merged, set[0].material));
  }

  /** Metres between the two grounds: the same share of the way every second, then a fall that only the grinding slows. */
  private gap(t: number): number {
    if (t < ARRIVED) return FIRST * (LOW / FIRST) ** (t / ARRIVED);
    const left = Math.max(0, 1 - (t - ARRIVED) / (MET - ARRIVED));
    return 26 + (LOW - 26) * (left * 0.35 + 0.65 * left ** 4.6);
  }

  update(dt: number, elapsed: number, eye: THREE.Vector3, pixel: number): void {
    const crush = coreUniforms.tfCrush.value, { world } = this;
    this.stepSlabs(dt, crush.w > 0 ? crush.x : 1e6);
    if (this.clock < 0) return;
    this.build();
    const before = this.clock;
    // It waits out of sight until its picture has arrived.
    const skin = world.skin(), { uniforms } = this.dome.material;
    this.dome.visible = !!skin;
    if (!skin && this.clock > 0.5) return;
    this.clock += dt;
    const t = this.clock, gap = this.gap(t), plane = gap / 2;
    if (skin) { uniforms.uMap.value = skin.map.texture; uniforms.uAux.value = skin.aux.texture; }
    uniforms.uSeen.value = THREE.MathUtils.smoothstep(t, 0.5, 3);
    uniforms.uGap.value = gap;
    uniforms.uTime.value = elapsed % 5000;
    uniforms.uPixel.value = pixel;
    // The airs burn from the moment they touch; low down the fire tears and the streets show through.
    const deep = Math.log(gap);
    uniforms.uHeat.value = THREE.MathUtils.smoothstep(-deep, -Math.log(AIR), -Math.log(16_000)) * (1 - 0.86 * THREE.MathUtils.smoothstep(-deep, -Math.log(11_000), -Math.log(3200)));
    uniforms.uFlash.value = uniforms.uFlash.value < 0.01 ? 0 : uniforms.uFlash.value * Math.exp(-dt * 2.6);
    const lean = THREE.MathUtils.smoothstep(deep, Math.log(2.2e6), Math.log(2.5e7)) * 0.95;
    _down.copy(this.toward).multiplyScalar(Math.sin(lean)).setY(Math.cos(lean));
    uniforms.uLean.value.setFromMatrix4(this.dummy.matrix.makeRotationFromQuaternion(_turn.setFromUnitVectors(_down, THREE.Object3D.DEFAULT_UP)));
    // The sun stands behind the viewer's shoulder at first; by the end only its last light slips in between.
    _down.set(coreUniforms.tfSun.value.x, 0, coreUniforms.tfSun.value.z).normalize();
    uniforms.uLight.value.copy(_down).setY(-0.62).normalize();
    this.twin.position.y = gap;
    this.twin.visible = gap < CITY;
    if (!this.struck && gap <= AIR) {
      this.struck = true;
      uniforms.uFlash.value = 1.6;
      world.sky(true);
      world.strike();
    }
    if (t < MET) {
      const press = THREE.MathUtils.smoothstep(t, ARRIVED * 0.35, MET);
      world.shake(dt * press * 2.6);
      if (press > 0 && Math.floor(before / 5) !== Math.floor(t / 5)) {
        world.panic(eye.x, eye.z, 260);
        world.audio.playCollapse(0.6 + press);
      }
      const tall = this.towers.length ? this.towers.reduce((m, b) => Math.max(m, b.height), 0) : 0;
      if (plane < tall + 20) {
        crush.x = plane;
        crush.y = 6 + 20 * Math.min(1, plane / 90);
        crush.z = 1;
        crush.w = 1;
        this.grind(dt, plane, eye);
      }
    } else if (!this.met) {
      this.met = true;
      world.audio.playExplosion(1.6);
      world.audio.playSonicBoom();
      world.launch();
    }
  }

  private near(eye: THREE.Vector3, reach: number, count: number): typeof this.towers {
    const x = eye.x - this.origin[0], z = eye.z - this.origin[1];
    const found = this.towers.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);
    return Array.from({ length: Math.min(count, found.length) }, () => found[Math.floor(Math.random() * found.length)]);
  }

  /** Breaks towers where they touch: dust, glass, fire, and slabs that fall toward whichever ground is nearer. */
  private grind(dt: number, plane: number, eye: THREE.Vector3): void {
    const { effects, audio } = this.world;
    this.due += dt * 14;
    while (this.due > 1) {
      this.due--;
      const touching = this.near(eye, 900, 60).filter((b) => b.height > plane - 4);
      const b = touching[0];
      if (!b) return;
      const x = this.origin[0] + b.x + (Math.random() - 0.5) * b.width, z = this.origin[1] + b.z + (Math.random() - 0.5) * b.width, far = Math.hypot(x - eye.x, z - eye.z, plane - eye.y);
      for (let i = 0; i < 2; i++) effects.puffs.add({ x, y: plane, z, vx: (Math.random() - 0.5) * 26, vy: (Math.random() - 0.5) * 9, vz: (Math.random() - 0.5) * 26, size: (7 + Math.random() * 9) * (1 + far / 350), grow: 2.4, life: 3.5 + Math.random() * 2.5, alpha: 0.75, heat: Math.random() < 0.3 ? 1 : 0, cool: 1.2, color: '#8a7a6c', drag: 1.2 });
      if (far < 260) effects.spawnGlassShatter(x, plane, z, 10);
      if (Math.random() < 0.28) {
        effects.spawnExplosion(x, plane, z, 3.5 + Math.random(), 0);
        audio.near(x, plane, z).playExplosion(0.9);
      } else if (Math.random() < 0.4) audio.near(x, plane, z).playConcrete(1);
      for (let i = 0; i < 5; i++) {
        const s = this.loose[this.cursor++ % SLABS], a = Math.random() * Math.PI * 2, pace = 6 + Math.random() * 20;
        Object.assign(s, { x, y: plane + (Math.random() - 0.5) * 8, z, vx: Math.cos(a) * pace, vy: (Math.random() - 0.6) * 16, vz: Math.sin(a) * pace, size: 0.8 + Math.random() ** 2 * 5, turn: Math.random() * 6, on: true });
      }
    }
  }

  private stepSlabs(dt: number, plane: number): void {
    if (!this.loose.some((s) => s.on)) return;
    const { dummy } = this, top = this.twin.position.y;
    this.loose.forEach((s, i) => {
      if (!s.on) return;
      s.vy += (s.y > plane + 1 ? 9.8 : -9.8) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const floor = this.world.ground(s.x, s.z);
      if (s.y < floor + s.size * 0.3 || s.y > top) {
        s.on = false;
        if (s.y < top) {
          this.world.effects.puffs.skirt(s.x, floor, s.z, s.size * 0.6, 4 + s.size, 3);
          if (s.size > 3) this.world.effects.spawnConcreteDebris(s.x, floor + 1, s.z, 6, 9);
        }
      }
      const k = s.on ? s.size : 0;
      dummy.position.set(s.x - this.origin[0], s.y, s.z - this.origin[1]);
      dummy.rotation.set(s.turn + s.y * 0.07, s.turn * 2, s.y * 0.05);
      dummy.scale.set(k, k, k);
      dummy.updateMatrix();
      this.slabs.setMatrixAt(i, dummy.matrix);
    });
    this.slabs.instanceMatrix.needsUpdate = true;
  }

  private clearTwin(): void {
    this.pending.length = 0;
    this.outskirts = null;
    for (const part of this.parts) part.dispose();
    this.parts = [];
    for (const child of [...this.twin.children]) {
      this.twin.remove(child);
      if (child !== this.houses) (child as THREE.Mesh).geometry.dispose();
    }
  }

  /** Puts everything back as it stood. */
  reset(): void {
    if (this.running) this.world.sky(false);
    this.clearTwin();
    this.clock = -1;
    this.due = 0;
    this.met = this.struck = false;
    this.group.visible = this.twin.visible = false;
    this.dome.material.uniforms.uFlash.value = 0;
    for (const s of this.loose) s.on = false;
    Object.assign(coreUniforms.tfCrush.value, { x: 0, y: 0, z: 0, w: 0 });
  }

  dispose(): void {
    this.reset();
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.slabs.geometry.dispose();
    (this.slabs.material as THREE.Material).dispose();
    this.houses.geometry.dispose();
    this.houses.material.map?.dispose();
    this.houses.material.dispose();
    this.houses.dispose();
  }
}

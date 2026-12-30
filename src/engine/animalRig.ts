import * as THREE from 'three';
import { rigOf } from './animals';
import { bodyUniforms, RELIEF } from './bodySurface';

/** Hair, hide, feathers, scales or wet skin; then strand size in metres of coat per tile, how strongly it shows, and roughness. */
type CoatKind = readonly [kind: number, size: number, strength: number, rough: number];
const COATS: Record<string, CoatKind> = {
  elephant: [1, 1, 1, 0.9], rhino: [1, 1.2, 1, 0.88], crocodile: [3, 1, 1, 0.55], seal: [4, 1, 0.5, 0.34], penguin: [2, 1.2, 0.7, 0.6], flamingo: [2, 1, 1, 0.8],
  bear: [0, 0.75, 1.35, 0.9], panda: [0, 0.8, 1.2, 0.9], bison: [0, 0.6, 1.5, 0.95], wolf: [0, 0.9, 1.35, 0.9], fox: [0, 1.5, 1.2, 0.88], rabbit: [0, 2.6, 1.1, 0.9], squirrel: [0, 3.2, 1.2, 0.88], otter: [0, 2.2, 1, 0.6], raccoon: [0, 1.9, 1.3, 0.9], meerkat: [0, 2.6, 1.1, 0.88], lynx: [0, 1.4, 1.1, 0.88], camel: [0, 0.8, 1.2, 0.92], gorilla: [0, 0.8, 1.3, 0.82], horse: [0, 1.7, 0.55, 0.52], zebra: [0, 1.6, 0.5, 0.66],
  giraffe: [0, 1.6, 0.5, 0.74], cow: [0, 1.3, 0.75, 0.76], lion: [0, 1.3, 0.8, 0.82], tiger: [0, 1.2, 0.9, 0.8], bird: [2, 1, 1, 0.75], fish: [3, 2, 0.6, 0.3], whale: [4, 0.4, 1, 0.34], turtle: [3, 1, 1, 0.55],
};
const MARKS: Record<string, number> = { zebra: 1, tiger: 2, giraffe: 3, cow: 4, lynx: 5, seal: 6 };

/** Vertex side: legs step, necks bow, tails swing, all from two numbers a species shares and two an animal has of its own. */
const RIG_HEAD = /* glsl */ `
attribute vec4 rig; varying vec3 vRest; varying vec4 vRig; flat varying vec2 vStuff;
uniform vec2 uBone[ 8 ]; uniform vec4 uNeck; uniform vec4 uHabit; uniform vec2 uHinge; uniform vec3 uShift; uniform float uUfTime;
#ifdef USE_INSTANCING
attribute vec4 aGait; attribute vec4 aPose;
#endif
vec2 turnAt( vec2 p, vec2 c, float a ) { vec2 v = p - c; float s = sin( a ), k = cos( a ); return c + vec2( v.x * k + v.y * s, v.y * k - v.x * s ); }
vec2 turnBy( vec2 v, float a ) { float s = sin( a ), k = cos( a ); return vec2( v.x * k + v.y * s, v.y * k - v.x * s ); }
void move( inout vec3 p, inout vec3 n ) {
  vRest = p + uShift; vRig = rig; vStuff = uv;
  #ifdef USE_INSTANCING
  float phase = aGait.x, stride = aGait.y, run = aGait.z, graze = aGait.w, lie = aPose.x, clock = uUfTime + aPose.w * 40.0, hop = step( 0.5, uHabit.w ) * step( uHabit.w, 1.5 );
  if ( rig.x > 0.5 ) {
    bool fore = rig.x < 2.5; float side = mod( rig.x, 2.0 );
    // Footfalls: hind then fore on the same side at a walk, pairs that nearly touch at a gallop.
    float walk = fore ? 0.25 + ( 1.0 - side ) * 0.5 : ( 1.0 - side ) * 0.5, gallop = fore ? 0.52 + side * 0.1 : side * 0.1;
    if ( hop > 0.5 ) { walk = fore ? 0.45 : 0.0; gallop = walk; }
    float t = fract( phase + mix( walk, gallop, step( 0.5, run ) ) ), down = mix( 0.62, 0.4, run ), reach = mix( 0.34, 0.6, run ) * stride, swing = 0.0, lift = 0.0;
    if ( t < down ) swing = mix( reach, -reach, t / down );
    else { float q = ( t - down ) / ( 1.0 - down ); swing = mix( -reach, reach, smoothstep( 0.0, 1.0, q ) ); lift = sin( 3.14159 * pow( q, 0.8 ) ) * stride * mix( 0.8, 1.15, run ); }
    if ( uHabit.w > 2.5 ) lift *= 0.55;
    // Standing about, now and then a hoof is rested or shaken.
    float idle = ( 1.0 - stride ) * ( 1.0 - lie );
    vec4 a;
    if ( fore ) a = vec4( swing + 0.06 * lift, 0.5 * lift, -1.35 * lift, -0.75 * lift + 0.18 * swing );
    else {
      float rested = idle * step( 0.82, fract( aPose.w * 7.0 + side * 0.5 + floor( clock * 0.07 ) * 0.37 ) );
      a = vec4( swing + 0.42 * lift, -0.95 * lift, 0.72 * lift, -0.85 * lift + 0.15 * swing ) + rested * vec4( 0.16, -0.42, 0.3, -0.75 );
    }
    if ( hop > 0.5 && fore ) a *= uHabit.z > 0.5 ? 0.3 : 1.0;
    if ( uHabit.w > 1.5 && uHabit.w < 2.5 ) a = vec4( swing * 0.9 + 0.5 * lift, 0.0, -1.3 * lift, 0.0 ) + idle * step( 0.5, side ) * vec4( 0.75, 0.0, -2.55, 0.0 );
    a = mix( a, fore ? vec4( 0.95, 0.5, -2.75, -0.35 ) : vec4( 1.0, -2.0, 2.05, -0.4 ), lie );
    a.x -= aPose.y;
    int j = fore ? 0 : 4;
    float r = uHabit.y * 0.075;
    vec2 q = p.yz;
    vec4 w = vec4( smoothstep( uBone[ j ].y + r, uBone[ j ].y - r * 1.6, p.y ), smoothstep( uBone[ j + 1 ].y + r, uBone[ j + 1 ].y - r, p.y ), smoothstep( uBone[ j + 2 ].y + r * 0.8, uBone[ j + 2 ].y - r * 0.8, p.y ), smoothstep( uBone[ j + 3 ].y + r * 0.6, uBone[ j + 3 ].y - r * 0.6, p.y ) ) * rig.y * a;
    q = turnAt( q, uBone[ j + 3 ].yx, w.w ); q = turnAt( q, uBone[ j + 2 ].yx, w.z ); q = turnAt( q, uBone[ j + 1 ].yx, w.y ); q = turnAt( q, uBone[ j ].yx, w.x );
    p.yz = q; n.yz = turnBy( n.yz, w.x + w.y + w.z + w.w );
  } else {
    float k = rig.z, seen = 1.0 - graze;
    if ( k > 0.0 ) {
      // Chewing and small pulls at the grass, a nod with each step, a slow look round.
      float nod = sin( phase * 12.566 ) * 0.05 * stride + graze * ( sin( clock * 5.0 ) * 0.025 + sin( clock * 0.7 ) * 0.06 ) + sin( clock * 0.6 ) * 0.03;
      float a = -( graze * uNeck.x + nod + run * stride * 0.16 - lie * 0.05 ) * k, h = graze * uNeck.y * step( 0.999, k ) + graze * uNeck.y * smoothstep( 0.55, 1.0, k ) * step( k, 0.999 );
      float yaw = ( aPose.z * seen + sin( clock * 0.45 + aPose.w * 6.0 ) * 0.1 ) * k;
      vec2 hinge = uHinge, poll = uNeck.zw;
      p.yz = turnAt( p.yz, poll.yx, h ); n.yz = turnBy( n.yz, h );
      float s = sin( yaw ), c = cos( yaw ); vec2 d = vec2( p.x, p.z - hinge.x );
      p.xz = vec2( d.x * c + d.y * s, d.y * c - d.x * s + hinge.x ); n.xz = vec2( n.x * c + n.z * s, n.z * c - n.x * s );
      p.yz = turnAt( p.yz, hinge.yx, a ); n.yz = turnBy( n.yz, a );
    }
    if ( uv.y > 3.5 && uv.y < 4.5 ) p.z -= max( 0.0, sin( clock * 0.9 + sign( p.x ) * 1.7 ) - 0.94 ) * 0.5 * uHabit.y * abs( position.y - uNeck.w );
    if ( rig.w > 0.0 ) { float g = rig.w * rig.w * uHabit.y; p.x += g * ( sin( clock * 1.6 - rig.w * 1.6 ) * 0.14 + sin( clock * 0.37 ) * 0.1 + sin( phase * 6.2832 ) * 0.1 * stride ); float fly = g * run * stride * ( uHabit.z > 0.5 ? 0.12 : 1.0 ); p.z -= fly * 0.45; p.y += fly * 0.3; }
    // Ribs filling and emptying, faster on the run.
    if ( rig.z < 0.5 && uv.y < 0.5 ) p.x *= 1.0 + sin( clock * mix( 1.5, 6.0, run ) ) * 0.014;
  }
  #endif
}`;

/** Pixel side: the coat worked out from the resting shape, so it stays sharp however near you stand. */
const COAT_HEAD = /* glsl */ `
varying vec3 vRest; varying vec4 vRig; flat varying vec2 vStuff; uniform sampler2D tfNoise; uniform vec4 uCoat; uniform float uMark;
${RELIEF}
vec3 inkOf( vec3 c ) { return pow( c, vec3( 2.1 ) ); }
vec3 hash3( vec3 p ) { return fract( sin( vec3( dot( p, vec3( 127.1, 311.7, 74.7 ) ), dot( p, vec3( 269.5, 183.3, 246.1 ) ), dot( p, vec3( 113.5, 271.9, 124.6 ) ) ) ) * 43758.5453 ); }
/** Gap between the nearest cell and the next: thin at the seams. */
float cells( vec3 p ) {
  vec3 i = floor( p - 0.5 ); float a = 9.0, b = 9.0;
  for ( int x = 0; x < 2; x++ ) for ( int y = 0; y < 2; y++ ) for ( int z = 0; z < 2; z++ ) { vec3 c = i + vec3( x, y, z ); float d = distance( c + 0.2 + 0.6 * hash3( c ), p ); if ( d < a ) { b = a; a = d; } else if ( d < b ) b = d; }
  return b - a;
}
float band( float f, float at ) { float s = sin( f ), w = min( fwidth( f ) * 0.8, 1.2 ) + 0.04; return smoothstep( at - w, at + w, s ); }`;

const COAT_BODY = /* glsl */ `#include <color_fragment>
int stuff = int( vStuff.x + 0.5 ), kind = int( uCoat.x + 0.5 );
float px = length( fwidth( vRest ) ), near1 = smoothstep( 0.0022, 0.0006, px ), near2 = smoothstep( 0.02, 0.004, px ), bump = 0.0, shine = uCoat.w, fuzz = 0.0;
vec3 gn = abs( cross( dFdx( vRest ), dFdy( vRest ) ) ); gn = pow( gn / ( length( gn ) + 1e-12 ), vec3( 4.0 ) ); gn /= gn.x + gn.y + gn.z;
#define LOOK( s ) ( texture2D( tfNoise, vRest.zy * ( s ) ) * gn.x + texture2D( tfNoise, vRest.xz * ( s ) ) * gn.y + texture2D( tfNoise, vRest.xy * ( s ) ) * gn.z )
vec4 wide = LOOK( 0.45 ); float leggy = smoothstep( 0.35, 0.65, vRig.y ), part = vStuff.y;
if ( stuff == 0 && uMark > 0.5 ) {
  float neck = clamp( vRig.z, 0.0, 1.0 ), warp = ( wide.r - 0.5 ) * 2.2; vec3 q = vRest;
  bool tail = part > 2.5 && part < 3.5, head = part > 1.5 && part < 2.5, ear = part > 3.5 && part < 4.5;
  if ( uMark < 1.5 ) {
    float body = band( q.z * 27.0 - max( 0.0, -q.z - 0.2 ) * ( q.y - 1.2 ) * 34.0 + warp * 1.4, -0.05 ), nape = band( ( q.z * 0.62 + q.y * 0.78 ) * 25.0 + warp, -0.05 ), low = band( q.y * 58.0 + warp * 1.5, 0.05 ), face = band( ( q.z * 0.8 - q.y * 0.5 ) * 58.0 + abs( q.x ) * 46.0 + warp * 2.0, 0.0 );
    float s = mix( mix( body, nape, smoothstep( 0.0, 0.25, neck ) ), low, leggy );
    if ( head ) s = face; if ( tail ) s = band( q.y * 70.0, 0.0 ); if ( ear ) s = step( 0.5, fract( q.y * 9.0 ) );
    s = max( s, ( 1.0 - leggy ) * smoothstep( 1.03, 0.98, q.y ) * step( abs( q.z ), 0.42 ) );
    diffuseColor.rgb = mix( inkOf( vec3( 0.13, 0.115, 0.11 ) ), inkOf( vec3( 0.88, 0.86, 0.81 ) ), s );
    if ( head ) diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.08 ), smoothstep( 1.5, 1.57, q.z - ( q.y - 1.65 ) * 0.4 ) );
  } else if ( uMark < 2.5 ) {
    float broken = ( texture2D( tfNoise, q.zy * vec2( 1.1, 0.5 ) ).g - 0.5 ) * 1.6, f = q.z * 31.0 + sin( q.y * 9.0 + q.x * 6.0 ) * 1.7 + warp * 1.6, at = 0.45 + broken;
    if ( leggy > 0.5 ) { f = q.y * 44.0 + warp; at = 0.62 + broken; } if ( tail ) { f = ( q.z - q.y ) * 34.0; at = 0.15; } if ( head ) { f = q.z * 52.0 + abs( q.x ) * 60.0 + q.y * 20.0; at = 0.62 + broken; }
    float s = band( f, at ), low = head ? smoothstep( 1.19, 1.1, q.y - abs( q.x ) * 0.3 ) : max( smoothstep( 0.72, 0.6, q.y ) * ( 1.0 - leggy ), leggy * smoothstep( 0.03, -0.03, ( abs( q.x ) - 0.16 ) ) * 0.4 );
    vec3 base = mix( inkOf( vec3( 0.93, 0.52, 0.17 ) ), inkOf( vec3( 0.96, 0.92, 0.85 ) ), low );
    if ( ear ) base = vec3( 0.02 );
    diffuseColor.rgb = base * mix( vec3( 1.0 ), vec3( 0.03, 0.026, 0.024 ), s * ( ear ? 0.0 : 1.0 ) );
  } else if ( uMark < 3.5 ) {
    float size = head ? 9.0 : mix( mix( 4.6, 6.4, neck ), 8.0, leggy ), g = cells( q * size + ( wide.rgb - 0.5 ) * 0.7 ), w = fwidth( g ) + 0.02, patchy = smoothstep( 0.09 - w, 0.09 + w, g );
    patchy *= 1.0 - smoothstep( 0.95, 0.7, q.y ) * leggy; if ( head ) patchy *= 0.75 * smoothstep( 4.62, 4.75, q.y ); if ( tail || ear ) patchy = 0.0;
    diffuseColor.rgb = mix( inkOf( vec3( 0.95, 0.84, 0.64 ) ), inkOf( vec3( 0.62, 0.36, 0.17 ) ) * ( 0.8 + g * 0.7 ), patchy ) * ( tail && q.y < 1.55 ? 0.12 : 1.0 );
  } else if ( uMark < 4.5 ) {
    float f = sin( q.x * 5.1 + q.z * 3.7 + 0.6 ) + cos( q.y * 5.3 - q.z * 4.3 + q.x * 2.0 ) + ( wide.g - 0.5 ) * 2.6, w = fwidth( f ) + 0.05, dark = smoothstep( 0.35 - w, 0.35 + w, f ) * ( 1.0 - leggy * smoothstep( 0.9, 0.7, q.y ) );
    if ( head ) dark = smoothstep( 0.04, 0.055, abs( q.x ) + ( wide.r - 0.5 ) * 0.03 ) * smoothstep( 1.2, 1.3, q.y ); if ( tail ) dark = step( q.y, 0.8 ); if ( ear ) dark = 1.0;
    if ( q.y < 0.82 && leggy < 0.5 && q.z < -0.2 && abs( q.x ) < 0.24 ) dark = 0.0; else diffuseColor.rgb = vec3( 1.0 );
    diffuseColor.rgb *= mix( inkOf( vec3( 0.86, 0.83, 0.78 ) ), inkOf( vec3( 0.17, 0.14, 0.125 ) ), dark );
  } else {
    float g = 1.0 - smoothstep( 0.24, 0.36, length( fract( q.zy * ( uMark < 5.5 ? 15.0 : 8.0 ) + ( LOOK( 1.9 ).rg - 0.5 ) * 1.8 ) - 0.5 ) );
    if ( !ear ) diffuseColor.rgb *= 1.0 - g * 0.6 * ( 1.0 - 0.6 * float( head ) );
  }
}
if ( stuff == 1 ) {
  // A dark pupil in a ringed iris under a clear, wet front.
  shine = 0.04;
} else if ( stuff == 2 ) {
  float ring = texture2D( tfNoise, vec2( vRest.x * 2.0, ( vRest.y + vRest.z * 0.4 ) * 7.0 ) ).r;
  diffuseColor.rgb *= 0.72 + ring * 0.6; bump = ring * 0.0022 * near2; shine = 0.5 - ring * 0.12;
} else if ( stuff == 3 ) {
  float grain = 1.0 - smoothstep( 0.0, 0.35, cells( vRest * 190.0 ) ); diffuseColor.rgb *= 1.0 - grain * 0.35 * near1; bump = -grain * 0.0005 * near1; shine = 0.3;
} else if ( kind == 0 ) {
  // Hair lies along the body and down the legs: long narrow streaks, in locks, in the coat's own shades.
  vec2 at = gn.y > max( gn.x, gn.z ) ? vRest.zx : gn.x > gn.z ? mix( vec2( vRest.z + vRest.y * 0.35, vRest.y - vRest.z * 0.12 ), vRest.yz, leggy ) : vRest.yx;
  float size = uCoat.y * ( stuff == 4 ? 0.55 : 1.0 );
  at += ( wide.gb - 0.5 ) * 0.12;
  float lock = texture2D( tfNoise, at * vec2( 2.2, 9.0 ) * size ).r, strand = texture2D( tfNoise, at * vec2( 6.0, 46.0 ) * size + lock * 0.12 ).g, hair = texture2D( tfNoise, at * vec2( 15.0, 170.0 ) * size + lock * 0.2 ).b;
  float deep = uCoat.z * ( stuff == 4 ? 1.35 : 1.0 );
  diffuseColor.rgb *= max( vec3( 0.12 ), mix( vec3( 1.0 ), vec3( 0.99, 1.0, 1.04 ), lock ) * ( 1.0 + deep * ( ( lock - 0.5 ) * 0.34 + ( strand - 0.45 ) * 0.75 * near2 + ( hair - 0.5 ) * 0.8 * near1 ) ) );
  bump = deep * ( lock * 0.0035 + strand * 0.0014 * near2 + hair * 0.0007 * near1 ); shine = ( stuff == 4 ? 0.86 : uCoat.w ) - strand * 0.1; fuzz = 0.28 * deep;
} else if ( kind == 1 ) {
  // Thick hide: a net of creases, deeper where it folds.
  float net = cells( vRest * 26.0 + ( LOOK( 2.0 ).rgb - 0.5 ) * 2.0 ), fine = near2 > 0.0 ? cells( vRest * 90.0 ) : 0.5, fold = texture2D( tfNoise, vec2( vRest.y * 1.6 + vRest.z * 0.4, vRest.z * 0.25 + vRest.x * 0.2 ) ).r;
  float crease = smoothstep( 0.16, 0.0, net );
  diffuseColor.rgb *= ( 0.8 + wide.g * 0.4 ) * ( 1.0 - crease * 0.2 * smoothstep( 0.03, 0.006, px ) ) * ( 1.0 - smoothstep( 0.2, 0.0, fine ) * 0.12 * near1 ) * ( 0.86 + fold * 0.28 );
  bump = -crease * 0.006 - smoothstep( 0.2, 0.0, fine ) * 0.0012 * near2 + fold * 0.012;
} else if ( kind == 2 ) {
  // Overlapping feathers, each paler at its rim with a dark shaft.
  vec2 at = ( gn.x > gn.z ? vRest.zy : vRest.xy ) * vec2( 34.0, 46.0 ) * uCoat.y; at.y -= wide.r * 3.0; float row = floor( at.y ); at.x += mod( row, 2.0 ) * 0.5; vec2 f = fract( at ) - vec2( 0.5, 0.0 );
  float rim = smoothstep( 0.30, 0.46, length( f * vec2( 1.0, 0.75 ) ) ), shaft = smoothstep( 0.05, 0.0, abs( f.x ) ), barb = texture2D( tfNoise, vec2( ( f.x * sign( f.x ) - f.y ) * 1.8, row * 0.13 + f.y * 0.1 ) ).g;
  float k = uCoat.z * near2; diffuseColor.rgb *= 1.0 + k * ( ( rim - 0.4 ) * 0.22 - shaft * 0.12 + ( barb - 0.5 ) * 0.4 ) + ( wide.g - 0.5 ) * 0.12; bump = k * ( f.y * 0.0016 - rim * 0.001 ); fuzz = 0.12;
} else if ( kind == 3 ) {
  float g = cells( vRest * vec3( 26.0, 26.0, 20.0 ) * uCoat.y ), seam = smoothstep( 0.14, 0.0, g );
  diffuseColor.rgb *= ( 0.8 + wide.r * 0.45 ) * ( 1.0 - seam * 0.5 * uCoat.z ); bump = ( smoothstep( 0.0, 0.5, g ) * 0.006 ) * uCoat.z * near2; shine = uCoat.w + seam * 0.25;
} else {
  float scar = texture2D( tfNoise, vRest.zy * vec2( 0.4, 3.2 ) * uCoat.y ).b; vec4 mott = LOOK( 2.2 * uCoat.y );
  diffuseColor.rgb *= ( 0.82 + mott.r * 0.36 ) * ( 1.0 + smoothstep( 0.68, 0.76, scar ) * 0.5 * uCoat.z ); bump = mott.g * 0.003 * uCoat.z * near2; shine = uCoat.w - mott.b * 0.14;
}`;

/** The coat alone, for animals with no legs to rig: birds and whatever swims. */
export function withCoat(material: THREE.MeshStandardMaterial, species: string, rigged = false, shift = new THREE.Vector3()): THREE.MeshStandardMaterial {
  const coat = new THREE.Vector4(...(COATS[species] ?? [0, 1.1, 1, 0.84])), own: Record<string, { value: unknown }> = { uCoat: { value: coat }, uMark: { value: MARKS[species] ?? 0 } };
  if (rigged) {
    const { fore, hind, neck, bow, length, style } = rigOf(species);
    own.uBone = { value: [...fore, ...hind].map(([z, y]) => new THREE.Vector2(z, y)) };
    own.uNeck = { value: new THREE.Vector4(bow[0], bow[1], neck[1][0], neck[1][1]) };
    own.uShift = { value: shift };
    own.uHinge = { value: new THREE.Vector2(...neck[0]) };
    own.uHabit = { value: new THREE.Vector4(0, length, species === 'kangaroo' ? 1 : 0, style) };
  }
  material.customProgramCacheKey = () => (rigged ? 'animal' : 'coat');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own, { tfNoise: bodyUniforms.tfNoise, uUfTime: bodyUniforms.uUfTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${rigged ? RIG_HEAD : 'varying vec3 vRest; varying vec4 vRig; flat varying vec2 vStuff;'}`)
      .replace('#include <beginnormal_vertex>', rigged ? '#include <beginnormal_vertex>\nvec3 moved = position; move( moved, objectNormal );' : '#include <beginnormal_vertex>\nvRest = position; vRig = vec4( 0.0 ); vStuff = vec2( 0.0 );')
      .replace('#include <begin_vertex>', rigged ? 'vec3 transformed = moved;' : '#include <begin_vertex>');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COAT_HEAD}`)
      .replace('#include <color_fragment>', COAT_BODY)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( shine, 0.04, 1.0 );')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif ( near2 > 0.0 ) normal = relief( normal, bump, near2 );')
      // Hair tips catch light all round the outline.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float rimLight = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 3.0 ) * fuzz;
reflectedLight.indirectDiffuse *= 1.0 + rimLight * 2.0; reflectedLight.directDiffuse *= 1.0 + rimLight;`);
  };
  return material;
}

const made = new Map<string, THREE.MeshStandardMaterial>();
/** Coat and rig of one species. Shared by every herd, and by animals picked up by hand; never dispose of it. */
export function animalMaterial(species: string): THREE.MeshStandardMaterial {
  let material = made.get(species);
  if (!material) made.set(species, (material = withCoat(new THREE.MeshStandardMaterial({ vertexColors: true }), species, true)));
  return material;
}

/** The coat for a body moved off its feet by `shift`: markings stay where they belong. */
export const heldAnimalMaterial = (species: string, shift: THREE.Vector3): THREE.MeshStandardMaterial => withCoat(new THREE.MeshStandardMaterial({ vertexColors: true }), species, true, shift);

/** Metres an animal of scale 1 covers in one full cycle of its legs, so that feet hold the ground. */
export const strideLength = (species: string, run: number): number => {
  const { length, style } = rigOf(species);
  return (2 * length * Math.sin(0.34 + 0.26 * run)) / (0.62 - 0.22 * run) * (style === 1 ? 1.5 : 1);
};

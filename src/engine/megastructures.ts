import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { stream, type Structure } from './galaxyMap';
import { PAINTED, placeFar, sharedReach, type SpaceBody } from './spaceBodies';

/**
 * What a people can build when a whole galaxy is theirs: a swarm of mirrors round a star, a band of
 * land wound into a ring, a moon that is one weapon. Each stands among the planets as a body of its
 * own, is drawn at one unit of radius like them, and comes apart into pieces when something hits it.
 */
const OUTPUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const NOISE = /* glsl */ `
float h3( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float n3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h3( i ), h3( i + vec3( 1, 0, 0 ) ), f.x ), mix( h3( i + vec3( 0, 1, 0 ) ), h3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( h3( i + vec3( 0, 0, 1 ) ), h3( i + vec3( 1, 0, 1 ) ), f.x ), mix( h3( i + vec3( 0, 1, 1 ) ), h3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
float f3( vec3 p ) { return n3( p ) * 0.5 + n3( p * 2.03 + 7.0 ) * 0.27 + n3( p * 4.1 + 3.0 ) * 0.15 + n3( p * 8.3 ) * 0.08; }`;

/** Every piece flies off its own way and tumbles; `uBurst` is seconds since the end. */
const BURST = /* glsl */ `
attribute vec4 aPiece; uniform float uBurst;
vec3 scatter( vec3 p ) {
  if ( uBurst <= 0.0 ) return p;
  float a = uBurst * ( 0.1 + aPiece.w * 0.5 ), c = cos( a ), s = sin( a ); vec3 k = normalize( aPiece.yzx + 0.1 ), q = p - aPiece.xyz;
  q = q * c + cross( k, q ) * s + k * dot( k, q ) * ( 1.0 - c );
  return aPiece.xyz * ( 1.0 + ( 1.0 - exp( -uBurst * 0.35 ) ) * ( 1.3 + aPiece.w * 3.4 ) ) + q * ( 1.0 - smoothstep( 14.0, 40.0, uBurst ) * 0.8 );
}`;

const HULL_VERTEX = /* glsl */ `
attribute float aSide; varying vec3 vP, vN, vL; varying float vSide; ${BURST}
void main() { vP = position; vSide = aSide; vN = mat3( modelMatrix ) * normal; vec3 q = scatter( position ); vL = q; gl_Position = projectionMatrix * modelViewMatrix * vec4( q, 1.0 ); }`;

/** Plating at three sizes, lit windows, and whatever runs hot. `aSide` 1 is hull, 2 a trench or dish, 0 the land inside a ring. */
const HULL_FRAGMENT = /* glsl */ `
varying vec3 vP, vN, vL; varying float vSide; uniform vec3 uSun, uEye, uHull, uLamp; uniform float uTime, uBurst, uCharge; uniform vec3 uGun; ${NOISE}
/** Shade, seam and how much of either can be made out. On a ball the plates lie in courses, fewer toward the poles. */
vec3 plate( vec2 uv, float k ) {
  vec2 q = uv * k;
  #ifdef BALL
  float row = floor( q.y ), across = max( 3.0, floor( cos( ( row + 0.5 ) / k ) * k * 6.2831853 / 1.7 ) ); q.x = uv.x / 6.2831853 * across;
  #else
  float row = floor( q.y ); q.x = q.x / 1.7 + 0.5 * mod( row, 2.0 );
  #endif
  vec2 i = floor( q ), f = fract( q ), w = fwidth( uv ) * k; float seen = 1.0 - smoothstep( 0.18, 0.55, max( w.x, w.y ) );
  float own = h3( vec3( i, k ) ), split = own > 0.6 ? step( 0.5, f.x ) : 0.0; vec2 edge = min( f, 1.0 - f ); if ( own > 0.6 ) edge.x = min( edge.x, abs( f.x - 0.5 ) );
  return vec3( mix( 0.5, h3( vec3( i, k + split + 3.0 ) ), seen ), mix( 1.0, 0.45 + 0.55 * smoothstep( 0.008, 0.03 + w.y, min( edge.x * 1.7, edge.y ) ), seen ), seen ); }
void main() {
  vec3 n = normalize( vN ) * ( gl_FrontFacing ? 1.0 : -1.0 ), p = vP;
  #ifdef BALL
  vec2 uv = vec2( atan( p.z, p.x ) + 3.14159265, asin( clamp( p.y / length( p ), -1.0, 1.0 ) ) );
  #else
  vec2 uv = vec2( atan( p.z, p.x ) + 3.14159265, abs( length( p.xz ) - 1.038 ) < 0.004 || abs( p.y ) < 0.09 ? p.y : length( p.xz ) );
  #endif
  float sun = dot( n, uSun ), day = max( sun, 0.0 ); vec3 c, own = vec3( 0.0 );
  if ( vSide < 0.5 ) {
    // Seas, plains and ranges on the inner face, clouds over them, towns where it is night.
    float land = f3( p * vec3( 7.0, 11.0, 7.0 ) ), fine = f3( p * 60.0 ), high = smoothstep( 0.56, 0.72, land + ( fine - 0.5 ) * 0.1 ), shore = smoothstep( 0.478, 0.49, land + ( fine - 0.5 ) * 0.06 );
    vec3 ground = mix( mix( vec3( 0.07, 0.17, 0.05 ), vec3( 0.36, 0.28, 0.15 ), smoothstep( 0.42, 0.62, f3( p * 13.0 + 5.0 ) ) ), vec3( 0.34, 0.31, 0.29 ), high ); ground = mix( ground, vec3( 0.86 ), smoothstep( 0.66, 0.74, land ) );
    c = mix( mix( vec3( 0.012, 0.045, 0.11 ), vec3( 0.03, 0.17, 0.2 ), smoothstep( 0.44, 0.48, land ) ), ground * ( 0.7 + fine * 0.6 ), shore );
    float cloud = smoothstep( 0.52, 0.7, f3( p * vec3( 10.0, 16.0, 10.0 ) + vec3( uTime * 0.004, 0.0, f3( p * 9.0 ) * 1.5 ) ) );
    c = mix( c, vec3( 0.86 ), cloud * 0.88 ) * ( day * 1.5 + 0.012 );
    own = uLamp * smoothstep( 0.62, 0.8, n3( p * 420.0 ) ) * smoothstep( 0.45, 0.6, f3( p * 26.0 + 9.0 ) ) * shore * ( 1.0 - high ) * ( 1.0 - cloud ) * smoothstep( 0.12, -0.08, sun ) * 1.1;
    float graze = 1.0 - abs( dot( normalize( uEye - vL ), normalize( p * vec3( 1.0, 0.0, 1.0 ) ) ) );
    c += vec3( 0.16, 0.34, 0.75 ) * pow( graze, 2.5 ) * ( day + 0.02 ) * 0.9;
  } else if ( vSide > 2.5 ) {
    // Metal still liquid: the heart of a planet being poured.
    float flow = f3( p * 9.0 + vec3( 0.0, uTime * 0.02, f3( p * 5.0 ) * 2.0 ) ); c = vec3( 0.02 );
    own = mix( vec3( 0.5, 0.03, 0.0 ), vec3( 1.0, 0.55, 0.16 ), smoothstep( 0.4, 0.66, flow ) ) * ( 0.35 + 2.2 * smoothstep( 0.42, 0.7, flow ) );
  } else {
    vec3 big = plate( uv, 7.0 ), mid = plate( uv, 26.0 ), small = plate( uv, 104.0 ), tiny = plate( uv, 416.0 ); float grime = f3( p * 5.0 );
    c = uHull * ( 0.42 + big.x * 0.2 + mid.x * 0.3 + small.x * 0.3 ) * ( 0.65 + grime * 0.7 ) * big.y * mid.y * small.y * mix( 1.0, tiny.y * ( 0.7 + tiny.x * 0.6 ), 0.6 );
    c *= vSide > 1.5 ? 0.5 : 1.0;
    vec3 view = normalize( uEye - vL ); float shine = pow( max( dot( reflect( -uSun, n ), view ), 0.0 ), 22.0 ) * step( 0.0, sun ) * ( 0.25 + mid.x * 0.6 );
    c = c * ( day * 1.6 + 0.018 ) + shine * 0.22;
    // Rows of windows, gathered in districts; from afar they are only a faint shimmer.
    vec2 q = uv * 520.0, w = fwidth( q ); float seen = 1.0 - smoothstep( 0.3, 1.1, max( w.x, w.y ) ), lit = step( 0.72, h3( vec3( floor( q ), 5.0 ) ) ) * step( 0.3, fract( q.x ) ) * step( 0.45, fract( q.y ) );
    float quarter = smoothstep( 0.5, 0.66, f3( p * 7.0 ) );
    own = uLamp * mix( 0.07, lit * 1.4, seen ) * ( 0.08 + quarter ) * ( 0.12 + smoothstep( 0.14, -0.06, sun ) ) * ( vSide > 1.5 ? 2.2 : 1.0 );
    float gun = distance( normalize( p ), uGun ); own += vec3( 0.35, 1.0, 0.45 ) * uCharge * ( smoothstep( 0.4, 0.0, gun ) * 2.5 + smoothstep( 0.012, 0.0, abs( gun - 0.36 ) ) * 5.0 );
  }
  if ( uBurst > 0.0 ) { float heat = exp( -uBurst * 0.12 ) * ( gl_FrontFacing ? smoothstep( 0.52, 0.72, f3( p * 14.0 ) ) : 0.75 + 0.5 * n3( p * 30.0 ) ); own += mix( vec3( 1.0, 0.12, 0.01 ), vec3( 1.0, 0.7, 0.3 ), heat * exp( -uBurst * 0.2 ) ) * heat * 3.2; }
  gl_FragColor = vec4( c + own, 1.0 );
  ${OUTPUT}
}`;

/** Gives each triangle to the nearest of `count` seeds, so that a shell breaks into plates. */
function shatter(g: THREE.BufferGeometry, seed: number, count: number): THREE.BufferGeometry {
  const rand = stream(seed), at = g.attributes.position, pieces = new Float32Array(at.count * 4), c = new THREE.Vector3(), p = new THREE.Vector3();
  const seeds = Array.from({ length: count }, () => { const i = Math.floor(rand() * at.count); return { at: new THREE.Vector3().fromBufferAttribute(at, i), own: rand() }; });
  for (let i = 0; i < at.count; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(p.fromBufferAttribute(at, i + k));
    c.divideScalar(3);
    let best = seeds[0], least = Infinity;
    for (const s of seeds) { const d = s.at.distanceToSquared(c); if (d < least) { least = d; best = s; } }
    for (let k = 0; k < 3; k++) pieces.set([best.at.x, best.at.y, best.at.z, best.own], (i + k) * 4);
  }
  g.setAttribute('aPiece', new THREE.BufferAttribute(pieces, 4));
  return g;
}
const tagged = (g: THREE.BufferGeometry, side: number | ((i: number) => number)) => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  flat.setAttribute('aSide', new THREE.BufferAttribute(Float32Array.from({ length: flat.attributes.position.count }, (_, i) => (typeof side === 'number' ? side : side(i))), 1));
  return flat;
};

const GUN = new THREE.Vector3(0.42, 0.5, 0.76).normalize(), DISH = 0.36;
/** A moon-sized gun: a plated ball with a sunken dish, an equatorial trench and towers all over. */
function stationShape(seed: number): THREE.BufferGeometry {
  const rand = stream(seed), ball = new THREE.SphereGeometry(1, 150, 110), at = ball.attributes.position, p = new THREE.Vector3();
  const sunk = (v: THREE.Vector3) => { const a = v.distanceTo(GUN); return a < DISH ? 0.17 * (1 - (a / DISH) ** 2) + 0.012 : Math.abs(v.y) < 0.013 ? 0.022 : Math.abs(Math.abs(v.y) - 0.62) < 0.007 ? 0.012 : 0; };
  for (let i = 0; i < at.count; i++) { p.fromBufferAttribute(at, i).normalize(); const k = 1 - sunk(p); at.setXYZ(i, p.x * k, p.y * k, p.z * k); }
  ball.computeVertexNormals();
  const parts = [tagged(ball, () => 1)], shell = parts[0].attributes.position, side = parts[0].attributes.aSide;
  for (let i = 0; i < shell.count; i++) if (p.fromBufferAttribute(shell, i).length() < 0.985) side.setX(i, 2);
  const up = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion(), m = new THREE.Matrix4(), size = new THREE.Vector3();
  for (let i = 0; i < 1500; i++) {
    p.set(rand() * 2 - 1, (rand() * 2 - 1) * (i % 3 ? 1 : 0.05), rand() * 2 - 1).normalize();
    if (sunk(p) > 0) continue;
    const tall = 0.004 + rand() ** 4 * 0.03, wide = 0.005 + rand() ** 2 * 0.03;
    parts.push(tagged(new THREE.BoxGeometry(1, 1, 1).applyMatrix4(m.compose(p.clone().multiplyScalar(1 + tall * 0.3), turn.setFromUnitVectors(up, p), size.set(wide, tall, wide * (0.4 + rand() * 1.8)))), 1));
  }
  // Eight emitters round the rim, whose beams meet over the dish.
  for (let i = 0; i < 8; i++) { const a = i * 0.785, u = new THREE.Vector3().crossVectors(GUN, up).normalize(), v = new THREE.Vector3().crossVectors(GUN, u); p.copy(GUN).multiplyScalar(0.94).addScaledVector(u, Math.cos(a) * 0.35).addScaledVector(v, Math.sin(a) * 0.35); parts.push(tagged(new THREE.CylinderGeometry(0.012, 0.022, 0.06, 8).applyMatrix4(m.compose(p, turn.setFromUnitVectors(up, GUN), size.set(1, 1, 1))), 2)); }
  return shatter(mergeGeometries(parts)!, seed, 90);
}

/** A planet half built: plating over most of a molten heart, bare girders where it has yet to go, yards round its waist. */
function forgeShape(seed: number): THREE.BufferGeometry {
  const rand = stream(seed), open = new THREE.Vector3(0.7, 0.35, 0.6).normalize(), p = new THREE.Vector3(), q = new THREE.Vector3(), c = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion(), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const ball = new THREE.IcosahedronGeometry(1, 40), at = ball.attributes.position, kept: number[] = [], bare = (v: THREE.Vector3) => v.angleTo(open) < 0.72 + Math.sin(v.x * 23) * 0.05 + Math.sin(v.y * 31 + v.z * 17) * 0.07;
  for (let i = 0; i < at.count; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(p.fromBufferAttribute(at, i + k));
    if (!bare(c.normalize())) for (let k = 0; k < 3; k++) { p.fromBufferAttribute(at, i + k); kept.push(p.x, p.y, p.z); }
  }
  const crust = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
  crust.setAttribute('normal', new THREE.Float32BufferAttribute(kept, 3));
  const parts = [tagged(crust, 1), tagged(new THREE.IcosahedronGeometry(0.8, 24), 3)];
  const beam = (a: THREE.Vector3, b: THREE.Vector3, wide: number) => { const long = a.distanceTo(b); parts.push(tagged(new THREE.BoxGeometry(wide, long, wide).applyMatrix4(m.compose(c.addVectors(a, b).multiplyScalar(0.5), turn.setFromUnitVectors(up, q.subVectors(b, a).divideScalar(long)), one)), 1)); };
  const lattice = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 7), 0.1).attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < lattice.count; i += 2) {
    a.fromBufferAttribute(lattice, i); b.fromBufferAttribute(lattice, i + 1);
    if (a.angleTo(open) > 0.86) continue;
    beam(a.multiplyScalar(0.992), b.multiplyScalar(0.992), 0.007);
    if (rand() < 0.4) beam(a, b.copy(a).multiplyScalar(0.8), 0.004);
  }
  // Slipways on spokes, with hulls lying in them.
  const yard = new THREE.TorusGeometry(1.42, 0.016, 8, 180).rotateX(Math.PI / 2);
  parts.push(tagged(yard, 1), tagged(new THREE.TorusGeometry(1.5, 0.008, 6, 180).rotateX(Math.PI / 2), 1));
  for (let i = 0; i < 12; i++) { const t = (i / 12) * 6.283; beam(a.set(Math.cos(t), 0, Math.sin(t)).multiplyScalar(0.98), b.copy(a).multiplyScalar(1.46), 0.014); }
  for (let i = 0; i < 90; i++) { const t = rand() * 6.283, l = 0.02 + rand() * 0.05; parts.push(tagged(new THREE.BoxGeometry(l * 0.3, l * 0.3, l).translate(1.46 + (rand() - 0.5) * 0.07, (rand() - 0.5) * 0.06, 0).rotateY(t), rand() < 0.3 ? 2 : 1)); }
  for (let i = 0; i < 700; i++) { p.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(); if (bare(p)) continue; const tall = 0.004 + rand() ** 4 * 0.05, wide = 0.006 + rand() ** 2 * 0.03; parts.push(tagged(new THREE.BoxGeometry(wide, tall, wide * (0.5 + rand())).applyMatrix4(m.compose(p, turn.setFromUnitVectors(up, p), one)), 1)); }
  return shatter(mergeGeometries(parts)!, seed, 80);
}

const RING_HALF = 0.1;
/** A ribbon of country a world long, walled at both edges to hold its air. */
function ringShape(seed: number): THREE.BufferGeometry {
  const w = RING_HALF, N = 360;
  // Across the band: floor, wall, rim, and the plated underside, as [distance from the hub, height, side].
  const strips: Array<Array<[number, number]>> = [Array.from({ length: 9 }, (_, i): [number, number] => [1, -w + (i / 8) * 2 * w]), [[1, w], [0.972, w * 1.04], [0.972, w * 1.09], [1.03, w * 1.05]], [[1.03, w * 1.05], [1.038, w * 0.5], [1.038, -w * 0.5], [1.03, -w * 1.05]], [[1.03, -w * 1.05], [0.972, -w * 1.09], [0.972, -w * 1.04], [1, -w]]];
  const parts = strips.map((strip, s) => {
    const points: number[] = [], index: number[] = [], n = strip.length;
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2; for (const [r, y] of strip) points.push(Math.cos(a) * r, y, Math.sin(a) * r); }
    for (let i = 0; i < N; i++) for (let k = 0; k < n - 1; k++) { const a = i * n + k, b = a + n; index.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)).setIndex(index);
    g.computeVertexNormals();
    return tagged(g, s ? 1 : 0);
  });
  // Spillways, docks and spines on the outside.
  const rand = stream(seed);
  for (let i = 0; i < 420; i++) { const a = rand() * 6.283, y = (rand() - 0.5) * w * 1.7, t = 0.004 + rand() ** 3 * 0.03; parts.push(tagged(new THREE.BoxGeometry(t * 2, 0.006 + rand() ** 2 * 0.05, 0.006 + rand() ** 2 * 0.05).translate(1.038 + t * 0.6, 0, 0).rotateY(a).translate(0, y, 0), 1)); }
  return shatter(mergeGeometries(parts)!, seed, 70);
}

const MIRROR_VERTEX = /* glsl */ `
attribute vec4 aOrbit; attribute vec2 aOwn; uniform float uTime, uBurst; varying vec2 vQ; varying float vOwn; varying vec3 vL;
void main() { vQ = position.xy; vOwn = aOwn.y;
  vec3 axis = vec3( sin( aOrbit.x ) * cos( aOrbit.y ), cos( aOrbit.x ), sin( aOrbit.x ) * sin( aOrbit.y ) ), u = normalize( cross( axis, vec3( 0.13, 0.2, 0.97 ) ) ), v = cross( axis, u );
  float a = aOrbit.z + uTime * 0.012 / sqrt( aOrbit.w ), out_ = 1.0 + ( 1.0 - exp( -uBurst * 0.3 ) ) * ( 0.4 + aOwn.y * 2.6 );
  vec3 in_ = -( u * cos( a ) + v * sin( a ) ), at = -in_ * aOrbit.w * out_, side = cross( axis, in_ );
  float spin = uBurst * ( aOwn.y - 0.5 ) * 3.0; vec3 up = axis * cos( spin ) + in_ * sin( spin );
  vL = at + ( side * position.x + up * position.y ) * aOwn.x; gl_Position = projectionMatrix * modelViewMatrix * vec4( vL, 1.0 ); }`;
const MIRROR_FRAGMENT = /* glsl */ `
varying vec2 vQ; varying float vOwn; varying vec3 vL; uniform vec3 uStar, uEye; uniform float uTime, uCharge, uBurst; ${NOISE}
void main() { vec2 a = abs( vQ ); float edge = max( a.x * 0.5 + a.y * 0.866, a.x ), w = fwidth( edge ), rim = smoothstep( 0.80 - w, 0.80, edge );
  vec2 q = vQ * 7.0, l = abs( fract( q ) - 0.5 ), lw = fwidth( q ); float seen = 1.0 - smoothstep( 0.2, 0.8, max( lw.x, lw.y ) ), seam = mix( 0.1, smoothstep( 0.44, 0.49, max( l.x, l.y ) ), seen );
  // Toward the star, foil at full glare; away from it, a dark back that sheds heat along its seams.
  bool front = dot( normalize( uEye - vL ), normalize( -vL ) ) > 0.0; vec3 foil = mix( vec3( 1.0, 0.72, 0.34 ), vec3( 1.0 ), 0.25 ) * uStar;
  vec3 c = front ? foil * ( 0.55 + 0.5 * h3( vec3( floor( q ), vOwn ) ) ) * ( 1.0 - seam * 0.6 ) * ( 1.0 + uCharge * 3.0 ) : vec3( 0.012, 0.011, 0.012 ) + vec3( 1.0, 0.34, 0.06 ) * ( seam * 0.55 + rim * 0.35 ) * ( 0.5 + 0.5 * sin( uTime * 0.7 + vOwn * 40.0 ) * 0.5 );
  c += rim * vec3( 0.16, 0.15, 0.14 ); if ( uBurst > 0.0 ) c += vec3( 1.0, 0.3, 0.05 ) * exp( -uBurst * 0.3 ) * h3( vec3( floor( q ), vOwn + 2.0 ) ) * 2.0;
  gl_FragColor = vec4( c, 1.0 ); ${OUTPUT} }`;

export interface MegaBody extends SpaceBody {
  readonly structure: Structure['shape'];
  /** Metres to its nearest surface; its middle may be empty. */
  gap(eye: THREE.Vector3): number;
  /** Which way its weapon points, in the world. */
  readonly muzzle: THREE.Vector3;
  /** 0 to 1 while it gathers itself to fire. */
  charge: number;
  burst(): void;
  readonly bursting: boolean;
}

export const isMega = (body: SpaceBody): body is MegaBody => 'structure' in body;

export function createMegastructure({ name, shape, radius, seed }: Structure, tint: string, starRadius: number): MegaBody {
  const mesh = new THREE.Group(), uTime = { value: 0 }, uBurst = { value: 0 }, uCharge = { value: 0 }, uSun = { value: new THREE.Vector3() }, uEye = { value: new THREE.Vector3() };
  const solid = { ...PAINTED, depthTest: true, depthWrite: true, side: THREE.DoubleSide }, spin = new THREE.Quaternion(), back = new THREE.Quaternion(), turning = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), own: Array<{ dispose(): void }> = [], muzzle = new THREE.Vector3(), v = new THREE.Vector3();
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const part = new THREE.Mesh(g, m); part.frustumCulled = false; mesh.add(part); own.push(g, m); return part; };
  if (shape === 'swarm') {
    // The star itself is only painted, so something has to hide the mirrors behind it.
    add(new THREE.SphereGeometry(starRadius / radius, 32, 20), new THREE.MeshBasicMaterial({ colorWrite: false }));
    const COUNT = 2300, rand = stream(seed), g = new THREE.InstancedBufferGeometry(), hex = new THREE.CircleGeometry(1, 6).rotateZ(Math.PI / 6), orbit = new Float32Array(COUNT * 4), mine = new Float32Array(COUNT * 2);
    g.index = hex.index;
    g.setAttribute('position', hex.attributes.position);
    const bands = Array.from({ length: 11 }, () => [Math.acos(rand() * 2 - 1), rand() * 6.28, 0.5 + rand() * 0.46]);
    for (let i = 0; i < COUNT; i++) {
      const [a, b, r] = bands[i % 11];
      orbit.set([a + (rand() - 0.5) * 0.13, b + (rand() - 0.5) * 0.05, Math.floor(rand() * 210) * (6.283 / 210), r + (rand() - 0.5) * 0.018], i * 4);
      mine.set([0.011 + rand() ** 2 * 0.021, rand()], i * 2);
    }
    g.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbit, 4));
    g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(mine, 2));
    add(g, new THREE.ShaderMaterial({ ...solid, uniforms: { uTime, uBurst, uCharge, uEye, uStar: { value: new THREE.Color(tint).lerp(new THREE.Color('#fff'), 0.3).multiplyScalar(1.5) } }, vertexShader: MIRROR_VERTEX, fragmentShader: MIRROR_FRAGMENT }));
  } else add(shape === 'ring' ? ringShape(seed) : shape === 'forge' ? forgeShape(seed) : stationShape(seed), new THREE.ShaderMaterial({ ...solid, defines: shape === 'ring' ? {} : { BALL: '' }, uniforms: { uTime, uBurst, uCharge, uSun, uEye, uGun: { value: GUN }, uHull: { value: new THREE.Color(shape === 'ring' ? '#8a8f98' : '#6f747b') }, uLamp: { value: new THREE.Color('#ffd49a') } }, vertexShader: HULL_VERTEX, fragmentShader: HULL_FRAGMENT }));
  // Each keeps its own depth: the bodies painted before it left none, and another's would be on another scale.
  mesh.children[0].onBeforeRender = (renderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth(); };
  let broke = 0, hits = 0;
  return {
    name, radius, structure: shape, position: new THREE.Vector3(), mesh, star: false, spin, distance: 0, fade: 1, strain: null, gone: false, muzzle, charge: 0,
    gap(eye) {
      v.subVectors(eye, this.position);
      const d = v.length();
      if (shape === 'station') return d - radius;
      if (shape === 'swarm') return Math.max(Math.abs(d - radius * 0.73) - radius * 0.24, radius * 0.03);
      v.applyQuaternion(back.copy(spin).invert());
      return Math.hypot(Math.max(0, Math.abs(Math.hypot(v.x, v.z) - radius) - radius * 0.03), Math.max(0, Math.abs(v.y) - radius * RING_HALF));
    },
    burst() { broke ||= uTime.value; },
    update(elapsed, eye, sun, _camera, order) {
      const { distance, strain } = this;
      uTime.value = elapsed % 12_000;
      if (strain && strain.front > 0.05) this.burst();
      uBurst.value = broke ? Math.max(0.01, uTime.value - broke) : 0;
      uCharge.value = this.charge;
      if (uBurst.value > 42) this.gone = true;
      placeFar(mesh, this.position, eye, this.radius, strain ? sharedReach(distance, strain.pair) : undefined);
      mesh.quaternion.copy(spin);
      if (shape === 'ring') mesh.quaternion.multiply(turning.setFromAxisAngle(up, uTime.value * 0.012));
      muzzle.copy(GUN).applyQuaternion(spin);
      uSun.value.subVectors(sun, this.position).normalize();
      uEye.value.subVectors(eye, this.position).divideScalar(this.radius).applyQuaternion(back.copy(mesh.quaternion).invert());
      mesh.children.forEach((part, i) => { part.renderOrder = order + 0.05 + i * 0.01; });
    },
    // Three good hits and it goes.
    scar() { if (++hits > 2) this.burst(); },
    get bursting() { return broke > 0; },
    dispose() { own.forEach((o) => o.dispose()); },
  };
}

/** A line of light between two bodies, drawn on the scale of the nearer. */
export function createBeam(tint: string): { mesh: THREE.Mesh; show: (from: THREE.Vector3, to: THREE.Vector3, eye: THREE.Vector3, wide: number, gain: number, elapsed: number) => void; dispose: () => void } {
  const uniforms = { uTint: { value: new THREE.Color(tint) }, uGain: { value: 0 }, uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({ ...PAINTED, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms, vertexShader: `varying vec2 vUv; varying float vFace; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vFace = abs( dot( normalize( normalMatrix * normal ), normalize( mv.xyz ) ) ); gl_Position = projectionMatrix * mv; }`, fragmentShader: `varying vec2 vUv; varying float vFace; uniform vec3 uTint; uniform float uGain, uTime; void main() { float core = pow( vFace, 5.0 ), run = 0.8 + 0.2 * sin( vUv.y * 90.0 - uTime * 40.0 ); gl_FragColor = vec4( ( uTint * pow( vFace, 1.6 ) * 0.7 * run + vec3( 1.0 ) * core * 1.4 ) * uGain, 1.0 ); ${OUTPUT} }` });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), material), way = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh,
    show(from, to, eye, wide, gain, elapsed) {
      const near = Math.min(from.distanceTo(eye), to.distanceTo(eye)), shrink = Math.min(1, 60_000 / near), long = way.subVectors(to, from).length();
      mesh.visible = gain > 0;
      mesh.position.copy(eye).addScaledVector(_from.subVectors(from, eye), shrink);
      mesh.quaternion.setFromUnitVectors(up, way.divideScalar(long));
      mesh.scale.set(wide * shrink, long * shrink, wide * shrink);
      uniforms.uGain.value = gain;
      uniforms.uTime.value = elapsed % 100;
    },
    dispose() { mesh.geometry.dispose(); material.dispose(); },
  };
}
const _from = new THREE.Vector3();

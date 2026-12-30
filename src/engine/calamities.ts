import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FlightAudioEngine } from './audio';
import type { GodModeEffectsSystem } from './godModeEffects';
import { CORE_FOG_GLSL, coreUniforms } from './renderCore';

export type Calamity = 'nuke' | 'earthquake' | 'tsunami' | 'invasion';
export const isCalamity = (power: string): power is Calamity => power === 'nuke' || power === 'earthquake' || power === 'tsunami' || power === 'invasion';

/** What a calamity may do to the world; the physics system lends it these. */
export interface CalamityWorld {
  effects: GodModeEffectsSystem;
  audio: FlightAudioEngine;
  ground: (x: number, z: number) => number;
  /** Breaks whatever building is there. */
  carve: (x: number, y: number, z: number, radius: number, vx: number, vy: number, vz: number, pieces: number) => boolean;
  /** Lets go the nearest person, car or animal of the city as a loose body. */
  loosen: (x: number, y: number, z: number, reach: number) => void;
  /** Runs over every loose body near a point; true from `act` takes it out of the world. */
  bodies: (x: number, y: number, z: number, reach: number, act: (b: LooseBody, distance: number) => boolean | void) => void;
  dig: (x: number, z: number, radius: number, depth: number) => void;
  panic: (x: number, z: number, radius: number) => void;
  shake: (amount: number) => void;
  /** Points for the mayhem counter. */
  score: (points: number, x: number, z: number) => void;
}
export interface LooseBody { x: number; y: number; z: number; vx: number; vy: number; vz: number; sleeping: boolean }

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const NOISE = /* glsl */ `
float cn( vec3 p ) { vec2 a = p.xy * 0.11 + p.z * vec2( 0.037, 0.021 ), b = p.zy * 0.11 + p.x * vec2( 0.019, 0.043 ); return textureLod( tfNoise, a, 0.0 ).r * 0.5 + textureLod( tfNoise, b, 0.0 ).r * 0.5; }`;

/** Outline of a mushroom cloud from the ground up: skirt, stem, and a cap that rolls under at the edge. */
function cloudShape(): THREE.BufferGeometry {
  const at: Array<[number, number]> = [[0.3, 0], [0.24, 0.015], [0.13, 0.05], [0.085, 0.14], [0.075, 0.28], [0.08, 0.42], [0.1, 0.52], [0.17, 0.555], [0.28, 0.545], [0.37, 0.57], [0.43, 0.63], [0.44, 0.71], [0.4, 0.8], [0.31, 0.89], [0.19, 0.96], [0.08, 0.99], [0.001, 1]];
  const curve = new THREE.SplineCurve(at.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.LatheGeometry(curve.getPoints(150), 110);
}
function cloudMaterial(noise: THREE.IUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: true,
    uniforms: { ...coreUniforms, tfNoise: noise, uAge: { value: 0 }, uFade: { value: 1 } },
    vertexShader: /* glsl */ `uniform sampler2D tfNoise; uniform float uAge; varying vec3 vW, vP, vN2, vSmooth; varying float vRoll;
      float soft( vec2 q ) { return textureLod( tfNoise, q, 3.0 ).r; }
      // Round heads with sharp folds between them, the way cauliflower cloud grows.
      float heads( vec3 p, float cap, float scale ) {
        float a = atan( p.z, p.x ) / 6.2831853, roll = uAge * mix( 0.05, 0.016, cap ), up = p.y * mix( 1.1, 0.9, cap ) - roll, out_ = length( p.xz ) * cap;
        return 1.0 - abs( soft( vec2( a, up * 0.55 + out_ * 0.5 ) * scale + 0.17 ) * 2.0 - 1.0 ) * 1.6;
      }
      vec3 grown( vec3 p, vec3 n, out float fold ) {
        float cap = smoothstep( 0.48, 0.58, p.y );
        fold = clamp( heads( p, cap, 1.0 ) * 0.62 + heads( p, cap, 3.0 ) * 0.3 + heads( p, cap, 6.0 ) * 0.12, 0.0, 1.0 );
        return p + n * ( fold - 0.5 ) * mix( 0.05, 0.13, cap ) * smoothstep( 0.0, 0.03, p.y ) * smoothstep( 1.0, 0.97, p.y );
      }
      void main() {
        float f1, f2, f3; vec3 a = normalize( cross( normal, vec3( 0.0, 1.0, 0.001 ) ) ), b = cross( normal, a );
        vec3 p = grown( position, normal, f1 ), pa = grown( position + a * 0.012, normal, f2 ), pb = grown( position + b * 0.012, normal, f3 );
        vec3 n = cross( pa - p, pb - p ); n *= sign( dot( n, normal ) );
        vRoll = f1; vSmooth = normalize( mat3( modelMatrix ) * normal ); vP = position; vN2 = normalize( mat3( modelMatrix ) * normalize( n ) ); vec4 w = modelMatrix * vec4( p, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform sampler2D tfNoise; uniform float uAge, uFade; varying vec3 vW, vP, vN2, vSmooth; varying float vRoll; ${CORE_FOG_GLSL} ${NOISE}
      void main() {
        vec3 q = vec3( vW.x, vW.y - uAge * 7.0, vW.z ) * 0.16; float fine = cn( q ), finer = cn( q * 3.3 );
        // The noise leans the surface too, so that it is never a smooth skin.
        vec3 n = normalize( normalize( vN2 ) + vec3( cn( q + vec3( 0.7, 0.0, 0.0 ) ) - fine, cn( q + vec3( 0.0, 0.7, 0.0 ) ) - fine, cn( q + vec3( 0.0, 0.0, 0.7 ) ) - fine ) * 2.2 );
        float hollow = smoothstep( 0.62, 0.22, vRoll + ( fine - 0.5 ) * 0.5 ), lit = clamp( dot( n, tfSun.xyz ) * 0.55 + 0.62, 0.2, 1.1 );
        vec3 c = mix( vec3( 0.17, 0.14, 0.12 ), vec3( 0.62, 0.55, 0.48 ), clamp( vRoll * 0.8 + ( fine - 0.5 ) * 0.5 + ( finer - 0.5 ) * 0.3, 0.0, 1.0 ) ) * lit * 1.5 * ( 1.0 - hollow * 0.5 );
        // Fire shows through the folds, last of all low in the cap and up the stem.
        float hot = exp( -uAge * 0.2 ), inside = clamp( hollow * 1.3 + ( finer - 0.5 ) * 0.8 + smoothstep( 6.0, 0.0, uAge ) * 0.7, 0.0, 1.0 ) * hot;
        c *= 1.0 - min( 1.0, inside * 1.2 ) * 0.75;
        c += mix( vec3( 1.5, 0.22, 0.03 ), vec3( 3.6, 2.1, 0.9 ), smoothstep( 0.35, 0.9, inside ) ) * inside * inside * 1.5;
        // Frays out where it turns away from the eye, so that it has no hard outline.
        float turned = abs( dot( normalize( vSmooth ), normalize( cameraPosition - vW ) ) );
        float edge = smoothstep( 0.0, 0.3, turned + ( fine - 0.5 ) * 0.5 + ( finer - 0.5 ) * 0.35 );
        gl_FragColor = vec4( tfApplyFog( c, vW ), uFade * edge * smoothstep( 0.0, 0.02, vP.y ) );${OUT}}`,
  });
}

/** A strip that lies on the ground, `u` along it from 0 to 1 and `v` across from -1 to 1. */
const strip = (long: number, wide: number): THREE.BufferGeometry => {
  const at = new Float32Array((long + 1) * (wide + 1) * 3), uv = new Float32Array((long + 1) * (wide + 1) * 2), index: number[] = [];
  for (let i = 0; i <= long; i++) for (let k = 0; k <= wide; k++) { const n = i * (wide + 1) + k; uv.set([i / long, (k / wide) * 2 - 1], n * 2); if (i < long && k < wide) index.push(n, n + 1, n + wide + 1, n + 1, n + wide + 2, n + wide + 1); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)).setAttribute('uv', new THREE.BufferAttribute(uv, 2)).setIndex(index);
};
const FISSURE = 260, REACH = 7;
const fissureMaterial = (noise: THREE.IUniform) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  uniforms: { ...coreUniforms, tfNoise: noise, uTime: { value: 0 }, uOpen: { value: 0 } },
  vertexShader: 'varying vec2 vUv2; varying vec3 vW; void main() { vUv2 = uv; vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: /* glsl */ `uniform sampler2D tfNoise; uniform float uTime, uOpen; varying vec2 vUv2; varying vec3 vW; ${CORE_FOG_GLSL}
    void main() {
      float s = vUv2.x * ${FISSURE.toFixed(1)}, jag = ( texture2D( tfNoise, vec2( s * 0.021, 0.3 ) ).r - 0.5 ) * 3.2 + ( texture2D( tfNoise, vec2( s * 0.11, 0.7 ) ).g - 0.5 ) * 1.1;
      // Opens from the middle outward.
      float run = smoothstep( 0.0, 0.25, uOpen * 1.3 - abs( vUv2.x - 0.5 ) * 2.0 ), wide = run * ( 0.7 + 1.9 * texture2D( tfNoise, vec2( s * 0.013, 0.9 ) ).b ) * uOpen, d = abs( vUv2.y * ${REACH.toFixed(1)} - jag );
      float inside = smoothstep( wide, wide - 0.12, d ), side = clamp( ( wide - d ) / max( wide, 0.05 ), 0.0, 1.0 );
      vec3 toEye = normalize( cameraPosition - vW ); float deep = side * 3.0 / max( 0.35, toEye.y );
      float flow = texture2D( tfNoise, vW.xz * 0.07 + vec2( uTime * 0.03, 0.0 ) - toEye.xz * deep * 0.05 ).r * 0.6 + texture2D( tfNoise, vW.xz * 0.21 - uTime * 0.02 ).g * 0.4;
      vec3 wall = vec3( 0.07, 0.05, 0.04 ) * ( 0.5 + texture2D( tfNoise, vec2( s * 0.2, side * 3.0 ) ).r ), lava = mix( vec3( 0.7, 0.05, 0.0 ), vec3( 4.0, 1.7, 0.35 ), smoothstep( 0.42, 0.62, flow ) );
      vec3 c = mix( wall + vec3( 0.9, 0.16, 0.02 ) * side, lava, smoothstep( 0.35, 0.7, side ) );
      // Broken paving and a glow on it along both lips.
      float lip = exp( -max( d - wide, 0.0 ) * 1.5 ) * run, chip = smoothstep( 0.45, 0.6, texture2D( tfNoise, vW.xz * 0.35 ).r );
      vec3 rim = mix( vec3( 0.05 ), vec3( 0.9, 0.24, 0.05 ), lip * lip * 0.6 );
      gl_FragColor = vec4( tfApplyFog( mix( rim, c, inside ), vW ), max( inside, lip * ( 0.35 + 0.5 * chip ) ) * run );${OUT}}`,
});

const WAVE_WIDE = 760, WAVE_HIGH = 36;
/** Cross-section of the breaking wave, from the drawn-up trough in front over the crest to the flood behind; x is forward. */
const WAVE: Array<[number, number, number]> = [[17, 0, 0], [12, 0.03, 0.15], [8, 0.12, 0.25], [4.6, 0.3, 0.35], [3.4, 0.55, 0.45], [5, 0.8, 0.55], [9.5, 0.96, 0.75], [12, 0.93, 0.95], [10.5, 1.0, 1], [4, 1.05, 0.95], [-6, 0.98, 0.7], [-20, 0.78, 0.5], [-42, 0.5, 0.4], [-80, 0.26, 0.5], [-150, 0.12, 0.6], [-230, 0.02, 0.7]];
const waveShape = (): THREE.BufferGeometry => {
  const line = new THREE.CatmullRomCurve3(WAVE.map(([x, y, foam]) => new THREE.Vector3(x, y * WAVE_HIGH, foam * 20))).getPoints(56), N = 110, at: number[] = [], foam: number[] = [], index: number[] = [], n = line.length;
  for (let i = 0; i <= N; i++) for (const p of line) { at.push((i / N - 0.5) * WAVE_WIDE, p.y, -p.x); foam.push(p.z / 20); }
  for (let i = 0; i < N; i++) for (let k = 0; k < n - 1; k++) { const a = i * n + k; index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1)).setIndex(index);
  g.computeVertexNormals();
  return g;
};
const waveMaterial = (noise: THREE.IUniform) => new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide,
  uniforms: { ...coreUniforms, tfNoise: noise, uTime: { value: 0 }, uRise: { value: 0 } },
  vertexShader: /* glsl */ `attribute float aFoam; uniform sampler2D tfNoise; uniform float uTime, uRise; varying vec3 vW, vN2, vP; varying float vFoam;
    void main() { vec3 p = position; float along = p.x * 0.004, big = textureLod( tfNoise, vec2( along, uTime * 0.012 ), 0.0 ).r, small = textureLod( tfNoise, vec2( p.x * 0.017, p.z * 0.012 + uTime * 0.05 ), 0.0 ).g;
      float high = uRise * ( 0.72 + big * 0.6 ) * smoothstep( ${(WAVE_WIDE / 2).toFixed(1)}, ${(WAVE_WIDE / 2 - 130).toFixed(1)}, abs( p.x ) );
      p.y = p.y * high + ( small - 0.5 ) * 3.5 * smoothstep( 1.0, 8.0, p.y ); p.z -= ( big - 0.5 ) * 46.0 + ( small - 0.5 ) * 4.0;
      vP = p; vFoam = aFoam; vN2 = normalize( mat3( modelMatrix ) * normal ); vec4 w = modelMatrix * vec4( p, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `uniform sampler2D tfNoise; uniform float uTime, uRise; varying vec3 vW, vN2, vP; varying float vFoam; ${CORE_FOG_GLSL}
    void main() {
      vec2 q = vec2( vP.x * 0.05, vP.y * 0.06 - vP.z * 0.035 - uTime * 0.35 ); vec3 a = texture2D( tfNoise, q ).rgb, b = texture2D( tfNoise, q * 3.1 + 0.4 ).rgb;
      vec3 view = normalize( cameraPosition - vW ), n = normalize( vN2 ); if ( dot( n, view ) < 0.0 ) n = -n; n = normalize( n + vec3( a.g - 0.5, b.g - 0.5, a.b - 0.5 ) * 0.9 );
      float up = clamp( vP.y / ${WAVE_HIGH.toFixed(1)}, 0.0, 1.0 ), rim = pow( 1.0 - max( dot( n, view ), 0.0 ), 4.0 ), sun = max( dot( n, tfSun.xyz ), 0.0 );
      // Light comes through where the water is thin, near the crest.
      vec3 c = mix( vec3( 0.012, 0.045, 0.055 ), vec3( 0.03, 0.15, 0.14 ), up * up ) * ( 0.5 + sun * 0.8 );
      c = mix( c, tfHazeColor( reflect( -view, n ) ) * 0.9, rim * 0.7 ) + vec3( 1.0, 0.95, 0.85 ) * pow( max( dot( reflect( -view, n ), tfSun.xyz ), 0.0 ), 60.0 );
      float lace = a.r * 0.4 + b.r * 0.3 + texture2D( tfNoise, q * 8.7 ).r * 0.3, foam = smoothstep( 1.02 - vFoam * 0.72, 1.16 - vFoam * 0.6, lace + 0.24 );
      c = mix( c, vec3( 0.82, 0.87, 0.88 ) * ( 0.5 + sun * 0.5 + b.g * 0.2 ), foam );
      // Whatever it picked up on the way.
      c = mix( c, vec3( 0.13, 0.10, 0.07 ), smoothstep( 0.6, 0.72, b.b ) * ( 1.0 - up ) * 0.7 );
      gl_FragColor = vec4( tfApplyFog( c, vW ), ( 0.93 + foam * 0.07 ) * uRise );${OUT}}`,
});

const lathe = (points: Array<[number, number]>, sides: number) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sides).toNonIndexed();
const tint = (g: THREE.BufferGeometry, color: string, glow = 0) => { const c = new THREE.Color(color), n = g.attributes.position.count; g.deleteAttribute('uv'); g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3)); g.setAttribute('aLit', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1)); return g; };
/** A raider one unit across: plated dish, ribs, a dome, engines round the belly. */
function saucer(big: boolean): THREE.BufferGeometry {
  const parts = [tint(lathe([[0.001, 0.2], [0.2, 0.19], [0.42, 0.13], [0.72, 0.07], [0.97, 0.015], [1, 0], [0.97, -0.02], [0.8, -0.05]], big ? 96 : 40), '#5c636b'), tint(lathe([[0.8, -0.05], [0.62, -0.075], [0.56, -0.12], [0.3, -0.14], [0.2, -0.11], [0.001, -0.1]], big ? 96 : 40), '#2f343a')];
  const n = big ? 36 : 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, box = (w: number, h: number, d: number, r: number, y: number, tilt: number, color: string, glow = 0) => parts.push(tint(new THREE.BoxGeometry(d, h, w).toNonIndexed().rotateZ(tilt).translate(r, y, 0).rotateY(a), color, glow));
    box(big ? 0.02 : 0.035, 0.02, 0.5, 0.68, 0.085, -0.19, '#3c4248');
    box(big ? 0.05 : 0.09, 0.022, 0.02, 0.965, 0, 0, '#8ffcff', 2.6);
    if (i % 2) box(big ? 0.06 : 0.12, 0.05, 0.1, 0.5, -0.12, 0, '#24282d');
    if (big && i % 3 === 0) { box(0.05, 0.05, 0.12, 0.42, 0.15, -0.2, '#4b5259'); box(0.012, 0.006, 0.18, 0.75, 0.076, -0.17, '#ffb45c', 1.8); }
  }
  parts.push(tint(new THREE.SphereGeometry(0.22, 20, 10, 0, 6.3, 0, 1.5).toNonIndexed().translate(0, 0.16, 0), big ? '#454c54' : '#5fd6e8', big ? 0 : 0.7), tint(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 24).toNonIndexed().translate(0, -0.112, 0), '#9dffe0', 2.4));
  return mergeGeometries(parts)!;
}

const RAIDERS = 6;
interface Raider { x: number; y: number; z: number; tx: number; tz: number; tilt: number; aim: THREE.Vector3; mode: 'fly' | 'lift' | 'burn'; left: number }

/** The four great tools: a bomb, a quake, a wave and a raid. One of each kind at a time. */
export class Calamities {
  readonly group = new THREE.Group();
  private readonly clock: Record<Calamity, number> = { nuke: -1, earthquake: -1, tsunami: -1, invasion: -1 };
  private readonly at: Record<Calamity, THREE.Vector3> = { nuke: new THREE.Vector3(), earthquake: new THREE.Vector3(), tsunami: new THREE.Vector3(), invasion: new THREE.Vector3() };
  private readonly heading = new THREE.Vector2(0, -1);
  private turn = false;
  private boil = 0;
  private readonly due: Record<Calamity, number> = { nuke: 0, earthquake: 0, tsunami: 0, invasion: 0 };
  private cloud: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private burst: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private fissure: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private wave: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private raid: { ships: THREE.InstancedMesh; mother: THREE.Mesh; beams: THREE.InstancedMesh; hull: THREE.MeshStandardMaterial; light: THREE.ShaderMaterial; crew: Raider[] } | null = null;
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();

  constructor(private readonly noise: THREE.IUniform, private readonly world: CalamityWorld) { this.group.name = 'Calamities'; }

  get busy(): boolean { return Object.values(this.clock).some((t) => t >= 0); }

  /** False while the last one of its kind is still going on. */
  start(kind: Calamity, x: number, z: number, dirX: number, dirZ: number): boolean {
    if (this.clock[kind] >= 0) return false;
    const { world } = this, y = world.ground(x, z), l = Math.hypot(dirX, dirZ) || 1;
    this.clock[kind] = 0; this.due[kind] = 0;
    this.at[kind].set(x, y, z);
    if (kind === 'nuke') {
      this.cloud ??= this.own(new THREE.Mesh(cloudShape(), cloudMaterial(this.noise)), 18);
      this.burst ??= this.own(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: '#fff3d8', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })), 22);
      this.cloud.position.set(x, y - 2, z); this.burst.position.set(x, y + 20, z);
      this.cloud.visible = this.burst.visible = true;
      world.effects.flash(x, y + 40, z, 9000, '#fff0cf', 900);
      world.effects.spawnExplosion(x, y + 6, z, 3.2, y);
      world.audio.near(x, y, z).playExplosion(1.6); world.audio.playSonicBoom(); world.audio.near(x, y, z).playCollapse(1);
      world.dig(x, z, 34, 9);
      world.effects.stampCrater(x, y, z, 30, false, world.ground); world.effects.stampScorchDecal(x, y, z, 60);
      world.score(2500, x, z);
    } else if (kind === 'earthquake') {
      this.heading.set(-dirZ / l, dirX / l);
      this.fissure ??= this.own(new THREE.Mesh(strip(150, 6), fissureMaterial(this.noise)), 4);
      const p = this.fissure.geometry.attributes.position as THREE.BufferAttribute, uv = this.fissure.geometry.attributes.uv;
      for (let i = 0; i < p.count; i++) { const s = (uv.getX(i) - 0.5) * FISSURE, t = uv.getY(i) * REACH, px = x + this.heading.x * s - this.heading.y * t, pz = z + this.heading.y * s + this.heading.x * t; p.setXYZ(i, px - x, world.ground(px, pz) - y + 0.07, pz - z); }
      p.needsUpdate = true;
      this.fissure.position.copy(this.at.earthquake); this.fissure.visible = true;
      world.audio.near(x, y, z).playCollapse(1);
      world.score(1200, x, z);
    } else if (kind === 'tsunami') {
      this.heading.set(dirX / l, dirZ / l);
      this.wave ??= this.own(new THREE.Mesh(waveShape(), waveMaterial(this.noise)), 6);
      this.wave.rotation.y = Math.atan2(-dirX, -dirZ);
      this.wave.visible = true;
      world.audio.playTornadoRoar();
      world.score(1500, x, z);
    } else {
      this.raid ??= this.muster();
      this.raid.crew.forEach((c, i) => { const a = i * 1.05; Object.assign(c, { x: x + Math.cos(a) * 520, y: y + 340 + i * 14, z: z + Math.sin(a) * 520, tx: x + Math.cos(a) * 45, tz: z + Math.sin(a) * 45, mode: 'fly', left: 3 + i * 0.5, tilt: 0 }); });
      this.raid.ships.visible = this.raid.mother.visible = this.raid.beams.visible = true;
      world.audio.playUfoWarble();
      world.score(900, x, z);
    }
    world.panic(x, z, 420);
    return true;
  }

  update(dt: number, elapsed: number, eye: THREE.Vector3): void {
    if (dt <= 0 || !this.busy) return;
    for (const kind of ['nuke', 'earthquake', 'tsunami', 'invasion'] as const) if (this.clock[kind] >= 0) {
      this.clock[kind] += dt;
      if (kind === 'invasion') this.stepRaid(dt, elapsed); else if (kind === 'nuke') this.stepNuke(dt, eye); else if (kind === 'earthquake') this.stepQuake(dt, elapsed, eye); else this.stepWave(dt, elapsed, eye);
    }
  }

  private stepNuke(dt: number, eye: THREE.Vector3): void {
    const { world } = this, t = this.clock.nuke, { x, y, z } = this.at.nuke, cloud = this.cloud!, burst = this.burst!, near = Math.exp(-Math.hypot(x - eye.x, z - eye.z) / 320);
    const grown = 1 - Math.exp(-t * 0.34), high = 30 + 330 * grown;
    cloud.scale.set(high * (0.62 + 0.5 * grown), high, high * (0.62 + 0.5 * grown));
    cloud.material.uniforms.uAge.value = t;
    cloud.material.uniforms.uFade.value = 1 - THREE.MathUtils.smoothstep(t, 34, 48);
    // A ball of light first, too bright to look at, that hands over to the fire inside the cloud.
    burst.visible = t < 1.6;
    burst.scale.setScalar(20 + 130 * Math.sqrt(t));
    burst.material.opacity = Math.max(0, 1 - t / 1.6);
    burst.material.color.setRGB(6, 5, 3.6);
    if (t < 4) world.shake(near * 0.9 * (1 - t / 4) * dt * 12);
    const front = 95 * t;
    if (front < 330 && (this.due.nuke -= dt) <= 0) {
      this.due.nuke = 0.045;
      const strength = 1 - front / 330;
      { const a = Math.random() * 6.283, cx = x + Math.cos(a) * front, cz = z + Math.sin(a) * front; world.carve(cx, world.ground(cx, cz) + 6 + Math.random() * 30 * strength, cz, 6 + 12 * strength, -Math.cos(a) * 34 * strength, 5, -Math.sin(a) * 34 * strength, 4); }
      // One building a turn, and the street every other.
      if ((this.turn = !this.turn)) return;
      const a = Math.random() * 6.283, lx = x + Math.cos(a) * front, lz = z + Math.sin(a) * front;
      world.loosen(lx, world.ground(lx, lz) + 1.5, lz, 30);
      world.effects.puffs.skirt(x, y, z, front, 34 * strength + 5, 7, '#a99684');
      world.bodies(x, y, z, front + 14, (b, d) => { if (d < front - 24) return; const k = (70 * strength) / d; b.sleeping = false; b.vx += (b.x - x) * k; b.vz += (b.z - z) * k; b.vy += 22 * strength; });
    }
    // Billows roll off the cap and boil up round the foot, giving the cloud its depth.
    if (t > 1.2 && t < 30 && (this.boil -= dt) <= 0) {
      this.boil = 0.085;
      const wide = cloud.scale.x, a = Math.random() * 6.283, low = Math.random() < 0.4, r = low ? wide * (0.12 + Math.random() * 0.2) : wide * (0.34 + Math.random() * 0.1), hot = Math.exp(-t * 0.16);
      world.effects.puffs.add({
        x: x + Math.cos(a) * r, y: y + (low ? 6 + Math.random() * 14 : high * (0.6 + Math.random() * 0.24)), z: z + Math.sin(a) * r,
        vx: Math.cos(a) * (low ? 9 : 5), vy: low ? 2 : 4 - Math.random() * 9, vz: Math.sin(a) * (low ? 9 : 5),
        size: high * (low ? 0.05 : 0.075), grow: 1.1, life: 5 + Math.random() * 3, alpha: 0.62, heat: low ? 0 : hot * 0.75, cool: 0.2, color: '#9c8c7c', gravity: -0.2, drag: 0.5,
      });
    }
    if (t > 48) { this.clock.nuke = -1; cloud.visible = false; }
  }

  private stepQuake(dt: number, elapsed: number, eye: THREE.Vector3): void {
    const { world } = this, t = this.clock.earthquake, { x, y, z } = this.at.earthquake, { uTime, uOpen } = this.fissure!.material.uniforms, force = THREE.MathUtils.smoothstep(t, 0, 1.5) * (1 - THREE.MathUtils.smoothstep(t, 13, 18));
    uTime.value = elapsed % 1000;
    uOpen.value = THREE.MathUtils.smoothstep(t, 1, 9) * (1 - THREE.MathUtils.smoothstep(t, 44, 54));
    world.shake(force * Math.exp(-Math.hypot(x - eye.x, z - eye.z) / 260) * (0.6 + 0.4 * Math.sin(t * 9)) * dt * 5);
    if (force > 0.1 && (this.due.earthquake -= dt) <= 0) {
      this.due.earthquake = 0.24;
      const s = (Math.random() - 0.5) * FISSURE * uOpen.value, off = Math.random() < 0.6 ? 0 : (Math.random() - 0.5) * 150, cx = x + this.heading.x * s - this.heading.y * off, cz = z + this.heading.y * s + this.heading.x * off, cy = world.ground(cx, cz);
      // Buildings go at the foot, so they come down whole.
      world.carve(cx, cy + 3 + Math.random() * 3, cz, 9, (Math.random() - 0.5) * 6, -4, (Math.random() - 0.5) * 6, 3);
      world.loosen(cx, cy + 1.5, cz, 26);
      world.effects.puffs.add({ x: cx, y: cy + 1, z: cz, vx: Math.random() * 3 - 1.5, vy: 3 + Math.random() * 4, vz: Math.random() * 3 - 1.5, size: 2.4, grow: 3, life: 4, alpha: 0.5, color: '#a8957c', gravity: -0.3 });
      if (!off) world.effects.spawnSparks(cx, cy + 0.6, cz, 8, 15, '#ff8a2a');
      if (Math.random() < 0.3) world.audio.near(cx, cy, cz).playConcrete(0.9);
      world.bodies(x, y, z, 170, (b) => { if (b.y - world.ground(b.x, b.z) > 2.5) return; b.sleeping = false; b.vy += force * (2 + Math.random() * 4); b.vx += (Math.random() - 0.5) * 5 * force; b.vz += (Math.random() - 0.5) * 5 * force; });
    }
    if (t > 54) { this.clock.earthquake = -1; this.fissure!.visible = false; }
  }

  private stepWave(dt: number, elapsed: number, eye: THREE.Vector3): void {
    const { world, heading } = this, t = this.clock.tsunami, { x, z } = this.at.tsunami, wave = this.wave!, along = t * 27 - 470, wx = x + heading.x * along, wz = z + heading.y * along, rise = THREE.MathUtils.smoothstep(t, 0, 5) * (1 - THREE.MathUtils.smoothstep(t, 27, 36));
    // Carried on the lie of the land, smoothed so that it does not jump at a kerb.
    const floor = Math.min(world.ground(wx, wz), world.ground(wx + heading.y * 90, wz - heading.x * 90), world.ground(wx - heading.y * 90, wz + heading.x * 90));
    wave.position.set(wx, t < 0.1 ? floor : THREE.MathUtils.damp(wave.position.y, floor, 1.2, dt), wz);
    wave.material.uniforms.uTime.value = elapsed % 1000;
    wave.material.uniforms.uRise.value = rise;
    const gap = (eye.x - wx) * heading.x + (eye.z - wz) * heading.y;
    world.shake(rise * Math.exp(-Math.abs(gap) / 70) * dt * 3);
    if (rise > 0.3 && (this.due.tsunami -= dt) <= 0) {
      this.due.tsunami = 0.12;
      const s = (Math.random() - 0.5) * 340 + ((eye.x - wx) * -heading.y + (eye.z - wz) * heading.x) * 0.6, cx = wx + heading.x * 10 - heading.y * s, cz = wz + heading.y * 10 + heading.x * s, cy = world.ground(cx, cz);
      if (world.carve(cx, cy + 5 + Math.random() * 16, cz, 6, -heading.x * 24, 0, -heading.y * 24, 3)) world.effects.spawnWaterSplash(cx, cy + 12, cz, 3);
      world.loosen(cx, cy + 1.5, cz, 36);
      world.effects.puffs.add({ x: cx + heading.x * 8, y: cy + WAVE_HIGH * rise * 0.8, z: cz + heading.y * 8, vx: heading.x * 24, vy: 4, vz: heading.y * 24, size: 6, grow: 1.8, life: 1.8, alpha: 0.5, color: '#e8f0f2', gravity: 2, drag: 0.6 });
      world.panic(wx + heading.x * 80, wz + heading.y * 80, 160);
    }
    // Loose things ride on its face, tumbling, and are left behind as it thins.
    world.bodies(wx, wave.position.y, wz, 420, (b) => {
      const ahead = (b.x - wx) * heading.x + (b.z - wz) * heading.y;
      if (ahead > 16 || ahead < -90) return;
      const deep = wave.position.y + WAVE_HIGH * rise * (ahead > 0 ? 0.55 : 0.6 * Math.exp(ahead / 42)), k = Math.min(1, dt * 3);
      b.sleeping = false;
      b.vx += (heading.x * 26 - b.vx) * k; b.vz += (heading.y * 26 - b.vz) * k;
      if (b.y < deep) b.vy += Math.min(40, (deep - b.y) * 9 + 9.8) * dt;
    });
    if (t > 36) { this.clock.tsunami = -1; wave.visible = false; }
  }

  private muster(): NonNullable<Calamities['raid']> {
    const hull = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.36 });
    hull.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLit;');
    };
    hull.customProgramCacheKey = () => 'tf-raider';
    const ships = new THREE.InstancedMesh(saucer(false), hull, RAIDERS), mother = new THREE.Mesh(saucer(true), hull);
    const light = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec3 vC; varying float vUp, vFace, vA; void main() { vC = instanceColor; vUp = position.y; vA = uv.x; vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4( position, 1.0 ); vec3 n = normalize( ( viewMatrix * modelMatrix * instanceMatrix * vec4( normal.x, 0.0, normal.z, 0.0 ) ).xyz ); vFace = abs( dot( n, normalize( mv.xyz ) ) ); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec3 vC; varying float vUp, vFace, vA; uniform float uTime; void main() { float rings = 0.6 + 0.4 * sin( vUp * 46.0 - uTime * 7.0 ); gl_FragColor = vec4( vC * pow( vFace, 2.0 ) * rings * ( 0.35 + 0.65 * vUp ), 1.0 );${OUT}}`,
    });
    const beams = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 1, 1, 24, 1, true).translate(0, 0.5, 0), light, RAIDERS);
    beams.setColorAt(0, this.tint.set('#fff'));
    [ships, beams].forEach((m) => { m.frustumCulled = false; });
    beams.renderOrder = 20;
    this.group.add(ships, mother, beams);
    return { ships, mother, beams, hull, light, crew: Array.from({ length: RAIDERS }, () => ({ x: 0, y: 0, z: 0, tx: 0, tz: 0, tilt: 0, aim: new THREE.Vector3(), mode: 'fly' as const, left: 0 })) };
  }

  private stepRaid(dt: number, elapsed: number): void {
    const { world, dummy } = this, t = this.clock.invasion, { x, y, z } = this.at.invasion, { ships, mother, beams, light, crew } = this.raid!, leaving = t > 40;
    light.uniforms.uTime.value = elapsed % 1000;
    // The great ship slides in high over everything and casts the block below it into shade.
    const come = THREE.MathUtils.smoothstep(t, 0, 9), go = THREE.MathUtils.smoothstep(t, 40, 47);
    mother.position.set(x + (1 - come) * 900, y + 235 + (1 - come) * 260 + go * go * 1400, z - (1 - come) * 500);
    mother.rotation.y = elapsed * 0.05;
    mother.scale.setScalar(125);
    crew.forEach((c, i) => {
      c.left -= dt;
      if (c.left <= 0) {
        const a = Math.random() * 6.283, r = 25 + Math.random() * 120;
        if (leaving) { c.mode = 'fly'; c.left = 9; } else if (c.mode === 'fly') {
          c.mode = i % 2 ? 'burn' : 'lift';
          c.left = c.mode === 'lift' ? 3.4 : 1.5;
          c.aim.set(c.x, world.ground(c.x, c.z), c.z);
          if (c.mode === 'lift') { world.loosen(c.x, c.aim.y + 1.5, c.z, 32); world.loosen(c.x, c.aim.y + 1.5, c.z, 32); world.audio.near(c.x, c.y, c.z).playUfoWarble(); } else { c.aim.x += (Math.random() - 0.5) * 60; c.aim.z += (Math.random() - 0.5) * 60; c.aim.y = world.ground(c.aim.x, c.aim.z) + Math.random() * 22; world.audio.near(c.x, c.y, c.z).playLaserPulse(); }
        } else {
          if (c.mode === 'burn' && !world.carve(c.aim.x, c.aim.y, c.aim.z, 7, 0, -18, 0, 5)) world.effects.spawnExplosion(c.aim.x, c.aim.y, c.aim.z, 1.1, c.aim.y);
          c.mode = 'fly'; c.left = 1.6 + Math.random() * 1.6; c.tx = x + Math.cos(a) * r; c.tz = z + Math.sin(a) * r;
        }
      }
      const px = c.x, pz = c.z, k = 1 - Math.exp(-dt * (c.mode === 'fly' ? 1.5 : 0.1)), high = Math.max(world.ground(c.x, c.z) + 46 + Math.sin(elapsed * 1.7 + i) * 2, y + 40);
      c.x += ((leaving ? mother.position.x : c.tx) - c.x) * k; c.z += ((leaving ? mother.position.z : c.tz) - c.z) * k; c.y += ((leaving ? mother.position.y : high) - c.y) * (1 - Math.exp(-dt * 1.1));
      const vx = (c.x - px) / dt, vz = (c.z - pz) / dt;
      dummy.position.set(c.x, c.y, c.z);
      // Banks into the way it goes.
      dummy.rotation.set(THREE.MathUtils.clamp(vz * 0.008, -0.5, 0.5), 0, THREE.MathUtils.clamp(-vx * 0.008, -0.5, 0.5));
      dummy.scale.setScalar(leaving && t > 44 ? 0.001 : 9.5);
      dummy.updateMatrix(); ships.setMatrixAt(i, dummy.matrix);
      const on = c.mode !== 'fly', long = Math.hypot(c.x - c.aim.x, c.y - c.aim.y, c.z - c.aim.z);
      dummy.position.copy(c.aim);
      dummy.quaternion.setFromUnitVectors(dummy.up, _way.set(c.x - c.aim.x, c.y - c.aim.y, c.z - c.aim.z).normalize());
      const wide = !on ? 0 : c.mode === 'lift' ? 8 : 0.55;
      dummy.scale.set(wide, on ? long : 0, wide);
      dummy.updateMatrix(); beams.setMatrixAt(i, dummy.matrix);
      beams.setColorAt(i, this.tint.set(c.mode === 'lift' ? '#4ff5c8' : '#ff5a3c').multiplyScalar(c.mode === 'lift' ? 0.55 : 5));
      if (c.mode === 'lift') world.bodies(c.x, c.aim.y, c.z, 60, (b) => {
        const d = Math.hypot(b.x - c.x, b.z - c.z);
        if (d > 11 || b.y > c.y) return;
        if (c.y - b.y < 7) { world.effects.flash(c.x, c.y - 3, c.z, 200, '#7dffe0', 60); return true; }
        b.sleeping = false;
        b.vx += ((c.x - b.x) * 1.6 - b.vx) * Math.min(1, dt * 4); b.vz += ((c.z - b.z) * 1.6 - b.vz) * Math.min(1, dt * 4); b.vy += (17 - b.vy) * Math.min(1, dt * 5);
      });
    });
    ships.instanceMatrix.needsUpdate = beams.instanceMatrix.needsUpdate = beams.instanceColor!.needsUpdate = true;
    if ((this.due.invasion -= dt) <= 0) { this.due.invasion = 3; world.panic(x, z, 260); }
    if (t > 47) { this.clock.invasion = -1; ships.visible = mother.visible = beams.visible = false; }
  }

  private own<T extends THREE.Mesh>(mesh: T, order: number): T { mesh.frustumCulled = false; mesh.renderOrder = order; mesh.raycast = () => {}; this.group.add(mesh); return mesh; }

  reset(): void {
    for (const kind of Object.keys(this.clock) as Calamity[]) this.clock[kind] = -1;
    this.group.children.forEach((c) => { c.visible = false; });
  }
  dispose(): void { this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); }); this.group.removeFromParent(); }
}
const _way = new THREE.Vector3();

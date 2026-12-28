import * as THREE from 'three';
import { assemble } from './landmarkForms';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { fbm as signedFbm, noise2 as signedNoise, ridged } from './rockForms';

/** Walkable ground of the seven solid worlds, each with its own relief, ground pattern and landmark. */
export type LandableWorld = 'moon' | 'mercury' | 'venus' | 'mars' | 'io' | 'europa' | 'titan';

export interface PlanetarySurfaceHandle {
  planetId: LandableWorld;
  name: string;
  group: THREE.Group;
  skyZenith: string;
  skyHorizon: string;
  fogColor: string;
  sunColor: string;
  airless: boolean;
  /** Where the visitor sets foot, and which way they face. */
  spawn: { x: number; z: number; yaw: number };
  getGroundHeightAt: (x: number, z: number) => number;
  update: (elapsed: number, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

const { smoothstep, clamp, lerp } = THREE.MathUtils;
const fbm = (x: number, z: number, seed: number, octaves: number) => signedFbm(x, z, seed, octaves) * 0.5 + 0.5;
const noise2 = (x: number, z: number, seed: number) => signedNoise(x, z, seed) * 0.5 + 0.5;

function rng(seed: number): () => number {
  let a = seed | 0;
  return () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return ((a >>> 8) & 0xffffff) / 0x1000000; };
}
function cell(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One size class of impact craters: bowls with a raised rim, overlapping at random. */
function craters(x: number, z: number, size: number, share: number, seed: number): number {
  const cx = Math.floor(x / size), cz = Math.floor(z / size);
  let h = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = cx + i, b = cz + j;
    if (cell(a, b, seed) > share) continue;
    const r = size * (0.16 + 0.3 * cell(a, b, seed + 5) ** 2);
    const d = Math.hypot(x - (a + 0.2 + 0.6 * cell(a, b, seed + 1)) * size, z - (b + 0.2 + 0.6 * cell(a, b, seed + 2)) * size) / r;
    if (d > 2.2) continue;
    const depth = r * (r > 60 ? 0.2 : 0.3);
    if (d < 1) h += (d * d - 1) * depth + (r > 70 ? Math.exp(-d * d * 60) * depth * 0.5 : 0);
    h += Math.exp(-((d - 1) ** 2) * (d < 1 ? 40 : 7)) * depth * 0.28;
  }
  return h;
}

interface World {
  name: string;
  sky: [zenith: string, horizon: string, haze: string, sun: string];
  airless: boolean;
  /** Dark, base and light ground colours. */
  ground: [string, string, string];
  height: (x: number, z: number) => number;
  /** GLSL that shapes `ground` (a colour) from `w`, the position in metres. */
  pattern: string;
  /** How far out the ground stays level around the landing site. */
  level: number;
  rocks: { perChunk: number; size: number; color: string; flat?: number; round?: boolean };
  roughness?: number;
}

const cratered = (seed: number, relief: number) => (x: number, z: number): number =>
  (fbm(x * 0.0012, z * 0.0012, seed, 4) - 0.5) * relief + (fbm(x * 0.02, z * 0.02, seed + 3, 2) - 0.5) * 1.6
  + craters(x, z, 620, 0.55, seed) + craters(x, z, 210, 0.45, seed + 20) + craters(x, z, 70, 0.4, seed + 40) + craters(x, z, 27, 0.35, seed + 60);

/** The rim runs across the view north of the landing site; the floor lies 300 m down. */
const canyonEdge = (x: number, z: number) => -z - 34 + (fbm(x * 0.004, 3, 8, 3) - 0.5) * 230 * smoothstep(Math.abs(x), 0, 260) + (noise2(x * 0.03, z * 0.03, 12) - 0.5) * 16;
const LAKE_LEVEL = -3.2;

const WORLDS: Record<LandableWorld, World> = {
  moon: {
    name: 'The Moon · Sea of Tranquility', airless: true, sky: ['#000000', '#000000', '#000000', '#fff7ea'],
    ground: ['#4b4a49', '#7b7873', '#a8a49c'], height: cratered(11, 70), level: 42,
    pattern: 'ground *= 0.86 + 0.28 * n2( w * 0.9 ) * n2( w * 0.11 );',
    rocks: { perChunk: 26, size: 0.9, color: '#8b8780' },
  },
  mercury: {
    name: 'Mercury · Caloris Basin', airless: true, sky: ['#000000', '#000000', '#000000', '#fffaf0'],
    ground: ['#4a413a', '#83776a', '#b9aa97'], level: 40,
    // Long cliffs, raised when the planet cooled and shrank.
    height: (x, z) => cratered(41, 90)(x, z) + smoothstep(z * 0.8 + x * 0.35 + (fbm(x * 0.003, z * 0.003, 7, 2) - 0.5) * 300, -260, -205) * -70,
    pattern: 'ground *= 0.84 + 0.32 * n2( w * 0.7 ) * n2( w * 0.09 );',
    rocks: { perChunk: 34, size: 1.2, color: '#8d8072' },
  },
  mars: {
    name: 'Mars · Valles Marineris', airless: false, sky: ['#8f7157', '#cfa883', '#c89c76', '#fff1dd'],
    ground: ['#6b4634', '#a57355', '#cba685'], level: 13,
    height: (x, z) => {
      const d = canyonEdge(x, z), t = clamp(d / 260, 0, 1);
      // Harder beds stand out as ledges down the wall.
      const steps = 7, ledge = (Math.floor(t * steps) + smoothstep((t * steps) % 1, 0.45, 1)) / steps;
      const far = smoothstep(-z, 1150, 1500), floor = -300 * lerp(t, ledge, 0.75) * (1 - far);
      return floor + (fbm(x * 0.004, z * 0.004, 47, 4) - 0.5) * 26 * smoothstep(Math.hypot(x, z), 30, 240) + craters(x, z, 260, d < 0 ? 0.25 : 0, 51)
        + Math.sin(x * 0.16 + noise2(x * 0.02, z * 0.02, 4) * 9 + z * 0.06) * 0.22 * (1 - t);
    },
    pattern: `float bed = n2( vec2( vHeight * 0.16 + n2( w * 0.01 ) * 1.5, 3.0 ) );
      ground = mix( ground, mix( vec3( 0.20, 0.07, 0.035 ), vec3( 0.56, 0.30, 0.16 ), bed ), smoothstep( 0.95, 0.80, vUp ) );
      ground *= 0.92 + 0.16 * smoothstep( 0.3, 0.7, sin( w.x * 1.7 + n2( w * 0.13 ) * 9.0 ) * 0.5 + 0.5 ) * step( 0.9, vUp );`,
    rocks: { perChunk: 46, size: 0.85, color: '#93563a' },
  },
  venus: {
    name: 'Venus · Lava Plains', airless: false, sky: ['#b07a34', '#d79a48', '#c98c3f', '#ffd38a'],
    ground: ['#3b2a1b', '#6d4c2d', '#94693c'], level: 26,
    height: (x, z) => (fbm(x * 0.0016, z * 0.0016, 31, 3) - 0.5) * 60 + ridged(x * 0.0009 + 3, z * 0.0009, 33, 3) ** 3 * 120 * smoothstep(Math.hypot(x, z), 240, 900) + Math.round(noise2(x * 0.08, z * 0.08, 5) * 3) * 0.12,
    // Flat plates of lava, split apart as they cooled.
    pattern: `vec2 plate = cells( w * 0.42 + n2( w * 0.6 ) * 0.5 ), slab = cells( w * 0.09 );
      ground *= 0.72 + 0.5 * plate.y; ground = mix( ground * 0.22, ground, smoothstep( 0.015, 0.10, plate.x ) ) * mix( 0.6, 1.0, smoothstep( 0.01, 0.06, slab.x ) );`,
    rocks: { perChunk: 30, size: 1.1, color: '#5d4228', flat: 0.3 },
  },
  io: {
    name: 'Io · Loki Lava Fields', airless: true, sky: ['#000000', '#000000', '#000000', '#fff6e2'],
    ground: ['#8a5a1e', '#cfae3c', '#e7da8a'], level: 34,
    height: (x, z) => (fbm(x * 0.002, z * 0.002, 71, 3) - 0.5) * 34 + ridged(x * 0.0011, z * 0.0011, 74, 3) ** 4 * 210 * smoothstep(Math.hypot(x, z), 420, 1000)
      - 14 * smoothstep(Math.hypot(x - 30, z + 190) + noise2(x * 0.03, z * 0.03, 3) * 34, 116, 84),
    pattern: `float blot = n2( w * 0.014 + n2( w * 0.05 ) * 0.8 ), soot = n2( w * 0.006 + 7.0 );
      ground = mix( ground, vec3( 0.72, 0.68, 0.46 ), smoothstep( 0.58, 0.75, blot ) );
      ground = mix( ground, vec3( 0.42, 0.13, 0.03 ), smoothstep( 0.60, 0.78, soot ) * 0.8 );
      float pit = length( w - vec2( 30.0, -190.0 ) ); ground = mix( vec3( 0.035, 0.025, 0.02 ), ground, smoothstep( 84.0, 150.0, pit + n2( w * 0.05 ) * 30.0 ) );`,
    rocks: { perChunk: 16, size: 1, color: '#8d7226' },
  },
  europa: {
    name: 'Europa · Conamara Ice', airless: true, sky: ['#000000', '#000000', '#000000', '#f6fbff'],
    ground: ['#8b9aa6', '#c9d3d9', '#eef3f5'], level: 24, roughness: 0.42,
    height: (x, z) => {
      // Double ridges flank every old crack.
      const ridge = (at: number, high: number) => { const d = Math.abs(at); return high * (Math.exp(-((d - 7) ** 2) / 22) - 0.35 * Math.exp(-(d * d) / 9)); };
      const bend = (fbm(x * 0.002, z * 0.002, 83, 3) - 0.5) * 240;
      return (fbm(x * 0.004, z * 0.004, 85, 3) - 0.5) * 15 + ridge(z + 62 + x * 0.22 + bend * 0.25, 7) + ridge(x * 0.9 - z * 0.3 - 170 + bend, 15) + ridge(z * 0.8 + x * 0.6 + 330 + bend, 21) + ridge(x + z * 0.5 + 420 - bend, 12)
        + (Math.floor(noise2(x * 0.018, z * 0.018, 9) * 4) / 4) * 3;
    },
    pattern: `float a = abs( n2( w * 0.011 ) - 0.5 ), b = abs( n2( w * 0.004 + 31.0 ) - 0.5 ), c = abs( n2( w * 0.05 + 11.0 ) - 0.5 );
      ground = mix( ground, vec3( 0.34, 0.13, 0.06 ), clamp( smoothstep( 0.030, 0.0, a ) * 0.8 + smoothstep( 0.016, 0.0, b ) + smoothstep( 0.02, 0.0, c ) * 0.4, 0.0, 0.85 ) );
      ground = mix( ground, vec3( 0.42, 0.60, 0.72 ), smoothstep( 0.55, 0.75, n2( w * 0.03 + 50.0 ) ) * 0.45 );`,
    rocks: { perChunk: 12, size: 1.4, color: '#dfe9ee' },
  },
  titan: {
    name: 'Titan · Kraken Shore', airless: false, sky: ['#7a4d14', '#c98a35', '#b97c2e', '#ffcf83'],
    ground: ['#2b1c0d', '#5a3c1a', '#83592a'], level: 20,
    height: (x, z) => {
      const shore = smoothstep(-z + (fbm(x * 0.005, z * 0.005, 17, 3) - 0.5) * 170, 30, 120), warp = noise2(x * 0.002, z * 0.002, 19) * 9;
      const dune = Math.abs(Math.sin(x * 0.011 + warp)) ** 0.6 * 17 * smoothstep(z, 40, 260);
      return dune + (fbm(x * 0.003, z * 0.003, 23, 3) - 0.5) * 12 * smoothstep(Math.hypot(x, z), 20, 160) - 11 * shore;
    },
    pattern: 'ground *= 0.8 + 0.4 * n2( w * 0.4 ); ground = mix( ground * 0.45, ground, smoothstep( -3.4, -0.6, vHeight ) );',
    rocks: { perChunk: 60, size: 0.34, color: '#a8875c', round: true },
  },
};

const PATTERN_HEAD = /* glsl */ `
varying float vHeight; varying float vUp;
float hh( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float n2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hh( i ), hh( i + vec2( 1, 0 ) ), f.x ), mix( hh( i + vec2( 0, 1 ) ), hh( i + vec2( 1, 1 ) ), f.x ), f.y ); }
// Distance to the nearest cell border, and a tone for the cell.
vec2 cells( vec2 p ) { vec2 i = floor( p ), f = fract( p ); float a = 9.0, b = 9.0, tone = 0.0;
  for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) { vec2 g = vec2( x, y ), o = vec2( hh( i + g ), hh( i + g + 57.0 ) ); float d = length( g + o - f );
    if ( d < a ) { b = a; a = d; tone = hh( i + g + 13.0 ); } else if ( d < b ) b = d; }
  return vec2( b - a, tone ); }`;

function groundMaterial(world: LandableWorld, textures: ProceduralTextureBundle): THREE.MeshStandardMaterial {
  const def = WORLDS[world];
  const material = new THREE.MeshStandardMaterial({ map: textures.planetRegolith, normalMap: textures.planetRegolithNormal, vertexColors: true, roughness: def.roughness ?? 1, metalness: 0 });
  material.normalScale.set(0.5, 0.5);
  material.customProgramCacheKey = () => `tf-world-${world}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHeight; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeight = position.y; vUp = normal.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PATTERN_HEAD}`).replace(
      '#include <map_fragment>',
      // The texture only supplies grain: its own tint and its repeat are both taken out.
      `const vec3 grey = vec3( 0.2126, 0.7152, 0.0722 );
      float mean = dot( textureLod( map, vMapUv, 8.0 ).rgb, grey ), fade = 1.0 - smoothstep( 14.0, 90.0, length( vViewPosition ) );
      float fineGrain = dot( texture2D( map, vMapUv ).rgb, grey ) / mean, wideGrain = dot( texture2D( map, mat2( 0.139, 0.073, -0.073, 0.139 ) * vMapUv ).rgb, grey ) / mean;
      diffuseColor.rgb *= mix( 1.0, fineGrain, 0.25 + 0.65 * fade ) * mix( 1.0, wideGrain, 0.6 );
      vec2 w = vMapUv / 0.0625; vec3 ground = vec3( 1.0 );`,
    ).replace('#include <color_fragment>', `ground = vColor.rgb;\n${def.pattern}\ndiffuseColor.rgb *= ground;`);
  };
  return material;
}

/** A weathered rock with smooth shoulders and a few flat faces. */
function rockGeometry(seed: number, round: boolean): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 10), at = g.attributes.position, p = new THREE.Vector3(), rand = rng(seed);
  const cuts = Array.from({ length: round ? 0 : 9 }, () => ({ n: new THREE.Vector3(rand() - 0.5, rand() - 0.4, rand() - 0.5).normalize(), d: 0.62 + rand() * 0.25 }));
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i);
    for (const { n, d } of cuts) { const over = p.dot(n) - d; if (over > 0) p.addScaledVector(n, -over * 0.85); }
    at.setXYZ(i, p.x * 1.2, p.y * (round ? 0.62 : 0.8), p.z);
  }
  g.computeVertexNormals();
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** Round strut between two points. */
function strut(a: [number, number, number], b: [number, number, number], r: number): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), along = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r, r, along.length(), 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
  return g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

type Paint = Record<'foil' | 'white' | 'dark' | 'metal', THREE.MeshStandardMaterial>;
function build(parts: Partial<Record<keyof Paint, THREE.BufferGeometry[]>>, paint: Paint): THREE.Group {
  const g = new THREE.Group();
  for (const [key, list] of Object.entries(parts) as Array<[keyof Paint, THREE.BufferGeometry[]]>) {
    const mesh = new THREE.Mesh(assemble(list), paint[key]);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}

/** Half of a lunar module: what the astronauts left standing. */
function apolloStage(paint: Paint): THREE.Group {
  const foil: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(2.1, 2.1, 1.65, 8).rotateY(Math.PI / 8).translate(0, 2.25, 0)], dark: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.32, 0.75, 0.9, 18, 1, true).translate(0, 1, 0), box(1.4, 0.1, 1.4, 0, 3.12, 0)], metal: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, turn = (g: THREE.BufferGeometry) => g.rotateY(a);
    foil.push(turn(strut([0, 2.9, 1.95], [0, 0.35, 3.9], 0.13)), turn(strut([-0.9, 1.6, 1.7], [0, 1.1, 3.35], 0.06)), turn(strut([0.9, 1.6, 1.7], [0, 1.1, 3.35], 0.06)));
    metal.push(turn(new THREE.CylinderGeometry(0.5, 0.42, 0.14, 18).translate(0, 0.16, 4)), turn(strut([0, 0.35, 3.9], [0, 0.18, 4], 0.09)));
    foil.push(turn(box(1.3, 1.1, 0.35, 0, 2.25, 2.0)));
  }
  for (const x of [-0.24, 0.24]) metal.push(strut([x, 2.95, 2.25], [x, 0.5, 3.98], 0.028));
  for (let k = 0; k < 9; k++) metal.push(strut([-0.24, 0.75 + k * 0.25, 3.82 - k * 0.178], [0.24, 0.75 + k * 0.25, 3.82 - k * 0.178], 0.02));
  return build({ foil, dark, metal }, paint);
}

function moonFlag(paint: Paint): { group: THREE.Group; texture: THREE.Texture } {
  const canvas = document.createElement('canvas');
  canvas.width = 190; canvas.height = 100;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 13; i++) { ctx.fillStyle = i % 2 ? '#f2efe8' : '#a3202f'; ctx.fillRect(0, (i * 100) / 13, 190, 100 / 13 + 1); }
  ctx.fillStyle = '#25305f'; ctx.fillRect(0, 0, 76, 53.8);
  ctx.fillStyle = '#f2efe8';
  for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) { ctx.beginPath(); ctx.arc(6.3 + (r % 2 ? 6.3 : 0) + c * 12.7, 5.4 + r * 5.4, 1.7, 0, 7); ctx.fill(); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.PlaneGeometry(1.5, 0.9, 24, 6), at = cloth.attributes.position;
  // Creased from storage, held out by a rod along its top edge.
  for (let i = 0; i < at.count; i++) at.setZ(i, Math.sin(at.getX(i) * 9 + at.getY(i) * 2) * 0.045 * (0.5 - at.getY(i)));
  cloth.computeVertexNormals();
  const flag = new THREE.Mesh(cloth.translate(0.76, 1.85, 0), new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.9 }));
  flag.castShadow = true;
  const group = build({ metal: [new THREE.CylinderGeometry(0.018, 0.018, 2.4, 8).translate(0, 1.15, 0), strut([0, 2.31, 0], [1.54, 2.31, 0], 0.012)] }, paint);
  group.add(flag);
  return { group, texture };
}

function wheel(r: number, width: number, x: number, y: number, z: number): THREE.BufferGeometry[] {
  return [new THREE.TorusGeometry(r - 0.05, 0.05, 8, 24).scale(1, 1, width / 0.1).rotateY(Math.PI / 2).translate(x, y, z), new THREE.CylinderGeometry(r * 0.42, r * 0.42, width * 0.8, 14).rotateZ(Math.PI / 2).translate(x, y, z)];
}
function moonRover(paint: Paint): THREE.Group {
  const dark: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [box(1.2, 0.08, 3, 0, 0.55, 0), strut([0, 0.6, -1.4], [0, 1.7, -1.4], 0.025)], white: THREE.BufferGeometry[] = [], foil: THREE.BufferGeometry[] = [box(0.9, 0.35, 0.7, 0, 0.78, 1.1), box(0.6, 0.3, 0.4, 0, 0.74, -1.25)];
  for (const x of [-0.92, 0.92]) for (const z of [-1.15, 1.15]) {
    dark.push(...wheel(0.41, 0.24, x, 0.41, z));
    foil.push(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 16, 1, true, -1.1, 2.2).rotateZ(Math.PI / 2).translate(x, 0.43, z));
  }
  for (const x of [-0.32, 0.32]) white.push(box(0.5, 0.06, 0.5, x, 0.85, 0.25), new THREE.BoxGeometry(0.5, 0.6, 0.05).rotateX(-0.2).translate(x, 1.15, 0.55));
  metal.push(new THREE.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, 0.9).rotateX(2.2).translate(0, 2.05, -1.45));
  return build({ dark, metal, white, foil }, paint);
}
function marsRover(paint: Paint): THREE.Group {
  const dark: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [], white: THREE.BufferGeometry[] = [box(1.5, 0.45, 2, 0, 1.05, 0), box(1.7, 0.04, 2.1, 0, 1.3, 0)];
  for (const x of [-1.15, 1.15]) {
    for (const z of [-1.15, 0, 1.15]) dark.push(...wheel(0.27, 0.34, x, 0.27, z));
    const s = Math.sign(x) * 0.95;
    metal.push(strut([s, 1.05, 0.1], [x, 0.7, -0.6], 0.045), strut([x, 0.7, -0.6], [x, 0.5, -1.15], 0.045), strut([x, 0.7, -0.6], [x, 0.5, 0], 0.045), strut([s, 1.05, 0.1], [x, 0.55, 1.15], 0.045));
  }
  white.push(new THREE.CylinderGeometry(0.06, 0.07, 1, 10).translate(0.5, 1.8, -0.8), box(0.5, 0.26, 0.32, 0.5, 2.4, -0.8));
  dark.push(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16).rotateX(Math.PI / 2).translate(0.5, 2.43, -0.98), new THREE.CylinderGeometry(0.3, 0.34, 0.75, 14).rotateX(1.1).translate(0, 1.5, 1.25));
  for (let i = 0; i < 8; i++) dark.push(new THREE.BoxGeometry(0.05, 0.7, 0.18).translate(0, 0, 0.4).rotateY((i / 8) * Math.PI * 2).rotateX(1.1).translate(0, 1.5, 1.25));
  metal.push(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 6).rotateX(0.3).translate(-0.45, 1.55, 0.4), strut([-0.5, 1, -1], [-0.3, 1.5, -1.8], 0.05), strut([-0.3, 1.5, -1.8], [-0.1, 0.75, -2.3], 0.045), new THREE.CylinderGeometry(0.16, 0.16, 0.34, 14).translate(-0.1, 0.68, -2.35));
  return build({ dark, metal, white }, paint);
}
/** Soviet Venera lander: a pressure sphere on a crushable ring, with its disc brake on top. */
function venera(paint: Paint): THREE.Group {
  const metal: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.5, 24, 16).translate(0, 1.25, 0), new THREE.CylinderGeometry(1.05, 1.05, 0.05, 32).translate(0, 2.05, 0), new THREE.CylinderGeometry(0.4, 0.4, 0.8, 18).translate(0, 2.45, 0), new THREE.CylinderGeometry(0.22, 0.3, 0.45, 18).translate(0, 1.85, 0)];
  const dark: THREE.BufferGeometry[] = [new THREE.TorusGeometry(0.95, 0.17, 12, 36).rotateX(Math.PI / 2).translate(0, 0.2, 0)];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; metal.push(strut([Math.cos(a) * 0.95, 0.3, Math.sin(a) * 0.95], [Math.cos(a) * 0.45, 1.1, Math.sin(a) * 0.45], 0.022)); dark.push(new THREE.ConeGeometry(0.07, 0.14, 3).rotateX(Math.PI / 2).rotateY(-a).translate(Math.cos(a) * 1.16, 0.2, Math.sin(a) * 1.16)); }
  metal.push(strut([0.6, 1.2, 0], [1.5, 0.1, 0.4], 0.03));
  return build({ metal, dark }, paint);
}
function huygens(paint: Paint): THREE.Group {
  const foil: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.65, 0.5, 0.3, 32).translate(0, 0.36, 0)], metal: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.67, 0.67, 0.06, 32).translate(0, 0.53, 0)], dark: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.4, 0.2, 0.2, 24).translate(0, 0.14, 0)];
  for (const x of [-0.35, 0.35]) metal.push(strut([x, 0.55, 0.1], [x, 0.95, 0.1], 0.02), new THREE.CylinderGeometry(0.1, 0.14, 0.24, 14).translate(x * 0.5, 0.68, -0.2));
  return build({ foil, metal, dark }, paint);
}

/** Material thrown up from a vent, falling back in a wide umbrella. */
function plume(height: number, spread: number, tint: string): THREE.Points {
  const count = 2600, seed = new Float32Array(count * 3).map(() => Math.random());
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seed, 3));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uTint: { value: new THREE.Color(tint) } },
    vertexShader: `uniform float uTime; varying float vA;
      void main() { float t = fract( position.x + uTime * 0.035 ), a = position.y * 6.2831853, out_ = pow( position.z, 0.6 );
        vec3 p = vec3( cos( a ) * out_ * t * ${spread.toFixed(1)}, 4.0 * t * ( 1.0 - t ) * ${height.toFixed(1)} * ( 1.0 - out_ * 0.35 ), sin( a ) * out_ * t * ${spread.toFixed(1)} );
        vA = ( 1.0 - t ) * smoothstep( 0.0, 0.05, t ) * 0.022; vec4 mv = modelViewMatrix * vec4( p, 1.0 );
        gl_PointSize = clamp( ( 10.0 + 60.0 * t ) * 900.0 / -mv.z, 1.0, 90.0 ); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uTint; varying float vA; void main() { float d = length( gl_PointCoord - 0.5 ) * 2.0; gl_FragColor = vec4( uTint * vA * pow( max( 1.0 - d, 0.0 ), 1.5 ), 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));
  points.frustumCulled = false;
  return points;
}

const CHUNK = 380;
const REACH = 3;

export function createPlanetarySurface(planetId: LandableWorld, textures: ProceduralTextureBundle): PlanetarySurfaceHandle {
  const def = WORLDS[planetId];
  const group = new THREE.Group();
  group.name = `PlanetSurface_${planetId}`;
  const base = def.height(0, 0);
  const height = (x: number, z: number): number => {
    const d = Math.hypot(x, z), free = smoothstep(d, def.level * 0.4, def.level * 1.8);
    return free <= 0 ? 0 : (def.height(x, z) - base) * free;
  };
  const material = groundMaterial(planetId, textures);
  const [dark, mid, light] = def.ground.map((c) => new THREE.Color(c));
  const tint = new THREE.Color(), normal = new THREE.Vector3();

  /** Fills positions, normals and colours for a grid of world points; `drop` bends distant ground away. */
  const shape = (geometry: THREE.BufferGeometry, ox: number, oz: number, step: number, drop: (d: number) => number) => {
    const at = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv, colors = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) {
      const lx = at.getX(i), lz = at.getZ(i), x = ox + lx, z = oz + lz, h = height(x, z);
      normal.set(h - height(x + step, z), step, h - height(x, z + step)).normalize();
      at.setY(i, h - drop(Math.hypot(lx, lz)));
      n.setXYZ(i, normal.x, normal.y, normal.z);
      uv.setXY(i, x * 0.0625, z * 0.0625);
      const tone = fbm(x * 0.006, z * 0.006, 90, 3) * 0.75 + fbm(x * 0.05, z * 0.05, 91, 2) * 0.25;
      tint.copy(mid).lerp(tone < 0.5 ? dark : light, Math.min(1, Math.abs(tone - 0.5) * 2.6));
      colors.set([tint.r, tint.g, tint.b], i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();
  };

  const rock = rockGeometry(7, Boolean(def.rocks.round));
  const rockMat = new THREE.MeshStandardMaterial({ color: def.rocks.color, normalMap: textures.planetRegolithNormal, roughness: def.roughness ?? 1 });
  const dummy = new THREE.Object3D();
  interface Chunk { cx: number; cz: number; near: boolean; mesh: THREE.Mesh; rocks: THREE.InstancedMesh }
  const chunks = new Map<string, Chunk>();
  const drop = (chunk: Chunk) => { group.remove(chunk.mesh, chunk.rocks); chunk.mesh.geometry.dispose(); chunk.rocks.dispose(); };
  const buildChunk = (cx: number, cz: number, near: boolean): Chunk => {
    const segments = near ? 76 : 26, ox = cx * CHUNK, oz = cz * CHUNK;
    const geometry = new THREE.PlaneGeometry(CHUNK, CHUNK, segments, segments).rotateX(-Math.PI / 2);
    shape(geometry, ox, oz, near ? 2.5 : 7, () => 0);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(ox, 0, oz);
    mesh.receiveShadow = true;
    mesh.castShadow = near;
    const rand = rng(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 77), count = near ? def.rocks.perChunk * 4 : def.rocks.perChunk;
    const rocks = new THREE.InstancedMesh(rock, rockMat, count);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const x = ox + (rand() - 0.5) * CHUNK, z = oz + (rand() - 0.5) * CHUNK, h = height(x, z);
      // Many pebbles, few boulders.
      const s = def.rocks.size * (0.3 + 0.7 / Math.sqrt(0.02 + rand()) * 0.55);
      if (Math.hypot(x, z) < 14 + s * 3 || (planetId === 'titan' && h < LAKE_LEVEL - 1)) continue;
      dummy.position.set(x, h + s * 0.12, z);
      dummy.rotation.set((rand() - 0.5) * 0.5, rand() * 6.28, (rand() - 0.5) * 0.5);
      dummy.scale.set(s, s * (def.rocks.flat ?? 0.7 + rand() * 0.5), s * (0.7 + rand() * 0.5));
      dummy.updateMatrix();
      rocks.setMatrixAt(n, dummy.matrix);
      rocks.setColorAt(n++, tint.setScalar(0.7 + rand() * 0.55));
    }
    rocks.count = n;
    rocks.castShadow = near;
    rocks.receiveShadow = true;
    rocks.computeBoundingSphere();
    group.add(mesh, rocks);
    return { cx, cz, near, mesh, rocks };
  };

  // Coarse ground from the last chunk to the horizon, curving away with the small globe.
  const farGeometry = new THREE.RingGeometry(1, 2, 72, 22).rotateX(-Math.PI / 2);
  const farAt = farGeometry.attributes.position, farHome = new Float32Array(farAt.count * 2), INNER = CHUNK * (REACH + 0.5) - 60;
  for (let i = 0; i < farAt.count; i++) {
    const x = farAt.getX(i), z = farAt.getZ(i), r = Math.hypot(x, z), out = INNER * Math.pow(9, r - 1);
    farHome.set([(x / r) * out, (z / r) * out], i * 2);
  }
  const farMesh = new THREE.Mesh(farGeometry, material);
  farMesh.frustumCulled = false;
  group.add(farMesh);

  let homeX = NaN, homeZ = NaN;
  const pending: Array<[number, number, boolean]> = [];
  const sync = (px: number, pz: number) => {
    const cx = Math.round(px / CHUNK), cz = Math.round(pz / CHUNK);
    if (cx === homeX && cz === homeZ) return;
    homeX = cx; homeZ = cz;
    pending.length = 0;
    for (let i = -REACH; i <= REACH; i++) for (let j = -REACH; j <= REACH; j++) {
      const near = Math.max(Math.abs(i), Math.abs(j)) <= 1, had = chunks.get(`${cx + i},${cz + j}`);
      if (!had || had.near !== near) pending.push([cx + i, cz + j, near]);
    }
    pending.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
    chunks.forEach((chunk, key) => { if (Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz)) > REACH + 1) { drop(chunk); chunks.delete(key); } });
    for (let i = 0; i < farAt.count; i++) farAt.setXYZ(i, farHome[i * 2], 0, farHome[i * 2 + 1]);
    shape(farGeometry, cx * CHUNK, cz * CHUNK, 60, (d) => 9 + (d * d) / 90_000);
    farAt.needsUpdate = farGeometry.attributes.normal.needsUpdate = farGeometry.attributes.uv.needsUpdate = true;
    farMesh.position.set(cx * CHUNK, 0, cz * CHUNK);
  };
  const buildNext = () => {
    const next = pending.shift();
    if (!next) return;
    const key = `${next[0]},${next[1]}`, had = chunks.get(key);
    chunks.set(key, buildChunk(...next));
    if (had) drop(had);
  };

  const paint: Paint = {
    foil: new THREE.MeshStandardMaterial({ color: '#c9973f', roughness: 0.38, metalness: 0.55, normalMap: textures.planetRegolithNormal }),
    white: new THREE.MeshStandardMaterial({ color: '#d8d5cc', roughness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2b2a2a', roughness: 0.6, metalness: 0.2 }),
    metal: new THREE.MeshStandardMaterial({ color: '#a9a9a6', roughness: 0.4, metalness: 0.45 }),
  };
  const extra: Array<{ dispose: () => void }> = [], animated: Array<(elapsed: number) => void> = [];
  const place = (object: THREE.Object3D, x: number, z: number, yaw = 0, sink = 0) => { object.position.set(x, height(x, z) - sink, z); object.rotation.y = yaw; group.add(object); return object; };
  const spout = (points: THREE.Points, x: number, z: number) => { place(points, x, z, 0, 6); animated.push((t) => { (points.material as THREE.ShaderMaterial).uniforms.uTime.value = t; }); };
  if (planetId === 'moon') {
    place(apolloStage(paint), -5, -17, 0.35);
    const { group: flag, texture } = moonFlag(paint);
    extra.push(texture);
    place(flag, 3.5, -13, 0.25);
    place(moonRover(paint), 9, -20, -0.7);
    // Boot prints and tyre tracks, undisturbed for good.
    const mark = assemble([-0.39, -0.13, 0.13, 0.39].map((v) => new THREE.PlaneGeometry(1, 0.15).rotateX(-Math.PI / 2).translate(0, 0, v))), markMat = new THREE.MeshStandardMaterial({ color: '#57544f', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const marks = new THREE.InstancedMesh(mark, markMat, 420), rand = rng(5);
    let n = 0;
    const put = (x: number, z: number, yaw: number, w: number, l: number) => { dummy.position.set(x, height(x, z) + 0.012, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(w, 1, l); dummy.updateMatrix(); marks.setMatrixAt(n++, dummy.matrix); };
    for (const [ax, az, bx, bz] of [[-3.6, -13.4, 3, -12.6], [-3.4, -13.2, 1.5, -5], [3.2, -12.5, 8, -18.6], [-3.8, -13, -9, -10]] as const) {
      const yaw = Math.atan2(bx - ax, bz - az), length = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d < length; d += 0.38) { const side = (Math.round(d / 0.38) % 2 ? 1 : -1) * 0.14, wob = (rand() - 0.5) * 0.12; put(ax + Math.sin(yaw) * d + Math.cos(yaw) * (side + wob), az + Math.cos(yaw) * d - Math.sin(yaw) * (side + wob), yaw + (rand() - 0.5) * 0.3, 0.12, 0.3); }
    }
    for (const side of [-0.92, 0.92]) for (let k = 0; k < 90; k++) { const d = k * 0.42 + 1.4, yaw = -0.7 + d * 0.012; put(9 + Math.sin(yaw) * d + Math.cos(yaw) * side, -20 + Math.cos(yaw) * d - Math.sin(yaw) * side, yaw, 0.22, 0.34); }
    marks.count = n;
    marks.receiveShadow = true;
    group.add(marks);
  } else if (planetId === 'mars') place(marsRover(paint), -5.5, -12, 0.9);
  else if (planetId === 'venus') place(venera(paint), 3, -10);
  else if (planetId === 'titan') {
    place(huygens(paint), 1.6, -6);
    const lake = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0b0704', roughness: 0.07, metalness: 0 }));
    lake.position.y = LAKE_LEVEL;
    group.add(lake);
  } else if (planetId === 'io') {
    // Crusted lava lake: dark plates with fire showing through the cracks, brightest round the shore.
    const lava = new THREE.Mesh(new THREE.CircleGeometry(124, 48).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `varying vec2 vP; uniform float uTime; ${PATTERN_HEAD.split('\n').slice(2).join('\n')}
        void main() { vec2 q = vP * 0.075 + vec2( uTime * 0.004, 0.0 ) + n2( vP * 0.05 + uTime * 0.01 ) * 1.4; vec2 c = cells( q ), f = cells( q * 3.1 );
          float hot = smoothstep( 0.10, 0.0, c.x ) + smoothstep( 0.06, 0.0, f.x ) * 0.35 + smoothstep( 70.0, 110.0, length( vP ) + n2( vP * 0.1 ) * 14.0 ) * 0.7;
          gl_FragColor = vec4( vec3( 0.02, 0.015, 0.012 ) + vec3( 1.0, 0.24, 0.03 ) * hot * 3.2 + vec3( 1.0, 0.7, 0.25 ) * hot * hot * 1.2, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    lava.position.set(30, height(30, -190) + 5.5, -190);
    group.add(lava);
    animated.push((t) => { (lava.material as THREE.ShaderMaterial).uniforms.uTime.value = t; });
    spout(plume(380, 620, '#b9c4e8'), -420, -1050);
  } else if (planetId === 'europa') spout(plume(300, 170, '#cfe6ff'), 260, -900);

  sync(0, 0);
  // Everything within a few hundred metres is ready before the visitor opens their eyes.
  for (let i = 0; i < 9; i++) buildNext();

  return {
    planetId, name: def.name, group, airless: def.airless,
    skyZenith: def.sky[0], skyHorizon: def.sky[1], fogColor: def.sky[2], sunColor: def.sky[3],
    // Off the grid lines: a vertex level with the eye has no defined depth.
    spawn: { x: 0.7, z: 1.3, yaw: 0 },
    getGroundHeightAt: (x, z) => (planetId === 'titan' ? Math.max(LAKE_LEVEL, height(x, z)) : height(x, z)),
    update: (elapsed, playerPos) => {
      sync(playerPos.x, playerPos.z);
      buildNext();
      animated.forEach((run) => run(elapsed));
    },
    dispose: () => {
      chunks.forEach(drop);
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        if (mesh.material) (mesh.material as THREE.Material).dispose();
      });
      Object.values(paint).forEach((m) => m.dispose());
      extra.forEach((e) => e.dispose());
      material.dispose(); rock.dispose(); rockMat.dispose();
    },
  };
}

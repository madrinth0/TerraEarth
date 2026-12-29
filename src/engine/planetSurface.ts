import * as THREE from 'three';
import { buildFlag, buildLunarModule, buildLunarRover, buildMarsRover, buildPrint, buildVenera, relicMaterial } from './spaceRelics';
import { craterTile } from './craterTile';
import { deepen } from './surfaceTextures';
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
  /** Haze: density at the ground, how fast it thins with height, density of the whole column, and where the ground dissolves. */
  fog?: readonly [number, number, number, number];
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
  /** The same land without the small craters, for ground too coarse to carry them. */
  broad?: (x: number, z: number) => number;
  /** Share of craters painted on where none are modelled, 0 to 1. */
  pits?: number;
  /** GLSL that shapes `ground` (a colour) from `w`, the position in metres. */
  pattern: string;
  /** How far out the ground stays level around the landing site. */
  level: number;
  rocks: { perChunk: number; size: number; color: string; flat?: number; round?: boolean };
  roughness?: number;
  /** Depth of the ground's own stones or cracks, in metres. */
  relief: number;
  plates?: boolean;
  fog?: readonly [number, number, number, number];
}

const cratered = (seed: number, relief: number) => (x: number, z: number): number =>
  (fbm(x * 0.0012, z * 0.0012, seed, 4) - 0.5) * relief + (fbm(x * 0.02, z * 0.02, seed + 3, 2) - 0.5) * 1.6
  + craters(x, z, 620, 0.55, seed) + craters(x, z, 210, 0.45, seed + 20) + craters(x, z, 70, 0.4, seed + 40) + craters(x, z, 27, 0.35, seed + 60);

const crateredBroad = (seed: number, relief: number) => (x: number, z: number): number => (fbm(x * 0.0012, z * 0.0012, seed, 4) - 0.5) * relief + craters(x, z, 620, 0.55, seed);

/** The rim runs across the view north of the landing site; the floor lies 300 m down. */
const canyonEdge = (x: number, z: number) => -z - 20 + (fbm(x * 0.004, 3, 8, 3) - 0.5) * 230 * smoothstep(Math.abs(x), 0, 260) + (noise2(x * 0.03, z * 0.03, 12) - 0.5) * 16;
const mercuryCliff = (x: number, z: number) => smoothstep(z * 0.8 + x * 0.35 + (fbm(x * 0.003, z * 0.003, 7, 2) - 0.5) * 300, -260, -205) * -70;
const LAKE_LEVEL = -3.2;

const WORLDS: Record<LandableWorld, World> = {
  moon: {
    relief: 0.06, name: 'The Moon · Sea of Tranquility', airless: true, sky: ['#000000', '#000000', '#000000', '#fff7ea'],
    ground: ['#4b4a49', '#7b7873', '#a8a49c'], height: cratered(11, 70), broad: crateredBroad(11, 70), pits: 1, level: 42,
    pattern: 'ground *= 0.86 + 0.28 * n2( w * 0.9 ) * n2( w * 0.11 );',
    rocks: { perChunk: 26, size: 0.9, color: '#8b8780' },
  },
  mercury: {
    relief: 0.09, name: 'Mercury · Caloris Basin', airless: true, sky: ['#000000', '#000000', '#000000', '#fffaf0'],
    ground: ['#4a413a', '#83776a', '#b9aa97'], level: 40,
    // Long cliffs, raised when the planet cooled and shrank.
    height: (x, z) => cratered(41, 90)(x, z) + mercuryCliff(x, z), broad: (x, z) => crateredBroad(41, 90)(x, z) + mercuryCliff(x, z), pits: 1,
    pattern: 'ground *= 0.84 + 0.32 * n2( w * 0.7 ) * n2( w * 0.09 );',
    rocks: { perChunk: 34, size: 1.2, color: '#8d8072' },
  },
  mars: {
    pits: 0.4, relief: 0.13, fog: [0, 0.001, 0.00008, 9500], name: 'Mars · Valles Marineris', airless: false, sky: ['#8f7157', '#cfa883', '#c89c76', '#fff1dd'],
    ground: ['#6b4634', '#a57355', '#cba685'], level: 8,
    height: (x, z) => {
      const d = canyonEdge(x, z), t = clamp(d / 260, 0, 1);
      // Harder beds stand out as ledges down the wall.
      const steps = 7, ledge = (Math.floor(t * steps) + smoothstep((t * steps) % 1, 0.45, 1)) / steps;
      const far = smoothstep(-z + (fbm(x * 0.0025, 9, 61, 4) - 0.5) * 500, 1150, 1500), floor = -300 * lerp(t, ledge, 0.75) * (1 - far);
      return floor + (fbm(x * 0.004, z * 0.004, 47, 4) - 0.5) * 26 * smoothstep(Math.hypot(x, z), 30, 240) + craters(x, z, 260, d < 0 ? 0.25 : 0, 51)
        + Math.sin(x * 0.16 + noise2(x * 0.02, z * 0.02, 4) * 9 + z * 0.06) * 0.22 * (1 - t);
    },
    pattern: `float bed = n2( vec2( vHeight * 0.16 + n2( w * 0.01 ) * 1.5, 3.0 ) );
      ground = mix( ground, mix( vec3( 0.20, 0.07, 0.035 ), vec3( 0.56, 0.30, 0.16 ), bed ), smoothstep( 0.95, 0.80, vUp ) );
      ground *= 0.92 + 0.16 * smoothstep( 0.3, 0.7, sin( w.x * 1.7 + n2( w * 0.13 ) * 9.0 ) * 0.5 + 0.5 ) * step( 0.9, vUp );`,
    rocks: { perChunk: 46, size: 0.85, color: '#93563a' },
  },
  venus: {
    relief: 0.09, plates: true, fog: [0, 0.001, 0.0004, 3500], name: 'Venus · Lava Plains', airless: false, sky: ['#b07a34', '#d79a48', '#c98c3f', '#ffd38a'],
    ground: ['#3b2a1b', '#6d4c2d', '#94693c'], level: 26,
    height: (x, z) => (fbm(x * 0.0016, z * 0.0016, 31, 3) - 0.5) * 60 + ridged(x * 0.0009 + 3, z * 0.0009, 33, 3) ** 3 * 120 * smoothstep(Math.hypot(x, z), 240, 900) + Math.round(noise2(x * 0.08, z * 0.08, 5) * 3) * 0.12,
    // Flat plates of lava, split apart as they cooled.
    pattern: `vec2 plate = cells( w * 0.42 + n2( w * 0.6 ) * 0.5 ), slab = cells( w * 0.09 );
      ground *= 0.72 + 0.5 * plate.y; ground = mix( ground * 0.22, ground, smoothstep( 0.015, 0.10, plate.x ) ) * mix( 0.6, 1.0, smoothstep( 0.01, 0.06, slab.x ) );`,
    rocks: { perChunk: 30, size: 1.1, color: '#5d4228', flat: 0.3 },
  },
  io: {
    relief: 0.07, name: 'Io · Loki Lava Fields', airless: true, sky: ['#000000', '#000000', '#000000', '#fff6e2'],
    ground: ['#8a5a1e', '#cfae3c', '#e7da8a'], level: 34,
    height: (x, z) => (fbm(x * 0.002, z * 0.002, 71, 3) - 0.5) * 34 + ridged(x * 0.0011, z * 0.0011, 74, 3) ** 4 * 210 * smoothstep(Math.hypot(x, z), 420, 1000)
      - 14 * (1 - smoothstep(Math.hypot(x - 30, z + 190) + noise2(x * 0.03, z * 0.03, 3) * 34, 84, 116)),
    pattern: `float blot = n2( w * 0.014 + n2( w * 0.05 ) * 0.8 ), soot = n2( w * 0.006 + 7.0 );
      ground = mix( ground, vec3( 0.72, 0.68, 0.46 ), smoothstep( 0.58, 0.75, blot ) );
      ground = mix( ground, vec3( 0.42, 0.13, 0.03 ), smoothstep( 0.60, 0.78, soot ) * 0.8 );
      float pit = length( w - vec2( 30.0, -190.0 ) ); ground = mix( vec3( 0.035, 0.025, 0.02 ), ground, smoothstep( 84.0, 150.0, pit + n2( w * 0.05 ) * 30.0 ) );`,
    rocks: { perChunk: 16, size: 1, color: '#8d7226' },
  },
  europa: {
    relief: 0.07, plates: true, name: 'Europa · Conamara Ice', airless: true, sky: ['#000000', '#000000', '#000000', '#f6fbff'],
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
    relief: 0.05, fog: [0.0001, 0.004, 0.0005, 3000], name: 'Titan · Methane Shore', airless: false, sky: ['#7a4d14', '#c98a35', '#b97c2e', '#ffcf83'],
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

/** One copy of the ground texture covers this many metres. */
const TILE = 5;

function groundMaterial(world: LandableWorld, textures: ProceduralTextureBundle, far: boolean): THREE.MeshStandardMaterial {
  const def = WORLDS[world];
  const material = deepen(new THREE.MeshStandardMaterial({ map: def.plates ? textures.cracked : textures.planetRegolith, normalMap: def.plates ? textures.crackedNormal : textures.planetRegolithNormal, vertexColors: true, roughness: def.roughness ?? 0.95, metalness: 0 }), def.relief);
  material.normalScale.set(0.8, 0.8);
  material.customProgramCacheKey = () => `tf-world-${world}-${far}`;
  const pits = def.pits ?? 0;
  // Underfoot, craters a pace across; on the far ground, those the coarse grid cannot hold.
  const sizes = far ? [[1 / 830, 0.75], [1 / 3900, 0.6]] : [[1 / 23, 0.3]];
  const slopes = sizes.map(([scale, weight], i) => `{ vec4 t = texture2D( uPits, ${i % 2 ? 'mat2( 0.8, 0.6, -0.6, 0.8 ) * ' : ''}w * ${scale.toFixed(6)} + ${(i * 0.37).toFixed(2)} );
      vec2 s = t.xy * 2.0 - 1.0; ${i % 2 ? 's = mat2( 0.8, -0.6, 0.6, 0.8 ) * s;' : ''} float k = ${(weight * pits).toFixed(2)}${far ? '' : ' * ( 1.0 - smoothstep( 12.0, 70.0, length( vViewPosition ) ) )'};
      pitSlope += s * k; ground *= 1.0 + ( ( t.z - 0.6 ) * 0.5 + t.w * 0.22 ) * k; }`).join('\n');
  material.onBeforeCompile = (shader) => {
    if (pits) shader.uniforms.uPits = { value: craterTile() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHeight; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeight = position.y; vUp = normal.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PATTERN_HEAD}\n${pits ? 'uniform sampler2D uPits; vec2 pitSlope = vec2( 0.0 );' : ''}`).replace(
      '#include <map_fragment>',
      // The texture only supplies grain: its own tint and its repeat are both taken out.
      `const vec3 grey = vec3( 0.2126, 0.7152, 0.0722 );
      float mean = dot( textureLod( map, vMapUv, 8.0 ).rgb, grey ), fade = 1.0 - smoothstep( 14.0, 90.0, length( vViewPosition ) );
      float fineGrain = dot( texture2D( map, vMapUv ).rgb, grey ) / mean, wideGrain = dot( texture2D( map, mat2( 0.139, 0.073, -0.073, 0.139 ) * vMapUv ).rgb, grey ) / mean;
      diffuseColor.rgb *= mix( 1.0, fineGrain, 0.3 + 0.6 * fade ) * mix( 1.0, wideGrain, 0.6 );
      vec2 w = vMapUv * ${TILE.toFixed(1)}; vec3 ground = vec3( 1.0 );`,
    ).replace('#include <color_fragment>', `ground = vColor.rgb;\n${def.pattern}\n${pits ? slopes : ''}\ndiffuseColor.rgb *= ground;`);
    if (pits) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( normal - ( viewMatrix * vec4( pitSlope.x, 0.0, pitSlope.y, 0.0 ) ).xyz );');
  };
  return material;
}

/** A weathered rock with smooth shoulders and a few flat faces. */
function rockGeometry(seed: number, round: boolean, columns = 14): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, columns, Math.round(columns * 0.7)), at = g.attributes.position, p = new THREE.Vector3(), rand = rng(seed);
  const cuts = Array.from({ length: round ? 0 : 9 }, () => ({ n: new THREE.Vector3(rand() - 0.5, rand() - 0.4, rand() - 0.5).normalize(), d: 0.62 + rand() * 0.25 }));
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i);
    for (const { n, d } of cuts) { const over = p.dot(n) - d; if (over > 0) p.addScaledVector(n, -over * 0.85); }
    at.setXYZ(i, p.x * 1.2, p.y * (round ? 0.62 : 0.8), p.z);
  }
  g.computeVertexNormals();
  return g;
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
  const broad = (x: number, z: number): number => {
    const d = Math.hypot(x, z), free = smoothstep(d, def.level * 0.4, def.level * 1.8);
    return free <= 0 ? 0 : ((def.broad ?? def.height)(x, z) - base) * free;
  };
  const material = groundMaterial(planetId, textures, false), farMaterial = groundMaterial(planetId, textures, true);
  const [dark, mid, light] = def.ground.map((c) => new THREE.Color(c));
  const tint = new THREE.Color(), normal = new THREE.Vector3();

  /** Heights, slopes and colours of a patch, worked out a row at a time so that no frame waits for all of it. */
  function* shape(geometry: THREE.BufferGeometry, ox: number, oz: number, at: (i: number, lx: number, lz: number) => [h: number, sx: number, sz: number]): Generator<void, void> {
    const spots = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv, colors = new Float32Array(spots.count * 3);
    for (let i = 0; i < spots.count; i++) {
      const lx = spots.getX(i), lz = spots.getZ(i), x = ox + lx, z = oz + lz, [h, sx, sz] = at(i, lx, lz);
      normal.set(-sx, 1, -sz).normalize();
      spots.setY(i, h);
      n.setXYZ(i, normal.x, normal.y, normal.z);
      uv.setXY(i, x / (TILE * 16), z / (TILE * 16)); // the maps repeat 16 times per unit
      const tone = fbm(x * 0.006, z * 0.006, 90, 3) * 0.75 + fbm(x * 0.05, z * 0.05, 91, 2) * 0.25;
      tint.copy(mid).lerp(tone < 0.5 ? dark : light, Math.min(1, Math.abs(tone - 0.5) * 2.6));
      colors.set([tint.r, tint.g, tint.b], i * 3);
      if (i % 60 === 59) yield;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();
  }

  const rock = rockGeometry(7, Boolean(def.rocks.round)), farRock = rockGeometry(7, Boolean(def.rocks.round), 7), pebble = rockGeometry(3, true, 6);
  const rockMat = new THREE.MeshStandardMaterial({ color: def.rocks.color, normalMap: textures.planetRegolithNormal, roughness: def.roughness ?? 1 });
  const dummy = new THREE.Object3D();
  interface Chunk { cx: number; cz: number; near: boolean; mesh: THREE.Mesh; rocks: THREE.InstancedMesh }
  const chunks = new Map<string, Chunk>();
  const drop = (chunk: Chunk) => { group.remove(chunk.mesh, chunk.rocks); chunk.mesh.geometry.dispose(); chunk.rocks.dispose(); };
  function* buildChunk(cx: number, cz: number, near: boolean): Generator<void, Chunk> {
    const segments = near ? 96 : 40, ox = cx * CHUNK, oz = cz * CHUNK;
    const geometry = new THREE.PlaneGeometry(CHUNK, CHUNK, segments, segments).rotateX(-Math.PI / 2);
    // Each height serves its own vertex and its neighbours' slopes.
    const step = CHUNK / segments, side = segments + 2, heights = new Float32Array(side * side);
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) heights[j * side + i] = height(ox - CHUNK / 2 + i * step, oz - CHUNK / 2 + j * step);
      yield;
    }
    yield* shape(geometry, ox, oz, (_, lx, lz) => {
      const k = Math.round((lz + CHUNK / 2) / step) * side + Math.round((lx + CHUNK / 2) / step), h = heights[k];
      return [h, (heights[k + 1] - h) / step, (heights[k + side] - h) / step];
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(ox, 0, oz);
    mesh.receiveShadow = true;
    mesh.castShadow = near;
    const rand = rng(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 77), count = near ? def.rocks.perChunk * 4 : def.rocks.perChunk;
    const rocks = new THREE.InstancedMesh(near ? rock : farRock, rockMat, count);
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
      if (n % 40 === 39) yield;
    }
    rocks.count = n;
    rocks.castShadow = near;
    rocks.receiveShadow = true;
    rocks.computeBoundingSphere();
    group.add(mesh, rocks);
    return { cx, cz, near, mesh, rocks };
  }

  // Loose stones around the visitor's feet, wrapped to follow them.
  const STONES = 1400, SPAN = 64, stones = new THREE.InstancedMesh(pebble, rockMat, STONES), strewn = new Float32Array(STONES * 4).map(rng(91));
  stones.frustumCulled = false;
  stones.receiveShadow = true;
  for (let i = 0; i < STONES; i++) stones.setColorAt(i, tint.setScalar(0.65 + strewn[i * 4 + 3] * 0.6));
  group.add(stones);
  let stoneX = NaN, stoneZ = NaN;
  const strew = (px: number, pz: number) => {
    if (Math.hypot(px - stoneX, pz - stoneZ) < 5) return;
    stoneX = px; stoneZ = pz;
    for (let i = 0; i < STONES; i++) {
      const [u, v, size, turn] = strewn.subarray(i * 4, i * 4 + 4);
      const x = u * SPAN + SPAN * Math.round((px - u * SPAN) / SPAN), z = v * SPAN + SPAN * Math.round((pz - v * SPAN) / SPAN);
      const rim = 1 - smoothstep(Math.hypot(x - px, z - pz), SPAN * 0.36, SPAN * 0.5), s = (0.02 + 0.13 * size ** 4) * rim;
      dummy.position.set(x, height(x, z) + s * 0.2, z);
      dummy.rotation.set(0, turn * 6.28, 0);
      dummy.scale.set(s, s * (0.6 + turn * 0.4), s * (0.7 + size * 0.4));
      dummy.updateMatrix();
      stones.setMatrixAt(i, dummy.matrix);
    }
    stones.instanceMatrix.needsUpdate = true;
  };

  // Coarse ground out to the horizon, curving away with the small globe. It carries on under the
  // chunks, sunk out of the way, so that flying faster than they are built never opens a hole.
  const SPOKES = 120, RINGS = 46, INNER = CHUNK * (REACH + 0.5) - 60;
  const reach = (ring: number) => { const t = ring / RINGS; return t < 0.2 ? 2 + (t / 0.2) * (INNER - 2) : INNER * Math.pow(9, (t - 0.2) / 0.8); };
  function* buildFar(cx: number, cz: number): Generator<void, void> {
    const geometry = new THREE.RingGeometry(1, 2, SPOKES, RINGS).rotateX(-Math.PI / 2), at = geometry.attributes.position, row = SPOKES + 1;
    const heights = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), z = at.getZ(i), r = Math.hypot(x, z), out = reach(Math.floor(i / row));
      at.setXYZ(i, (x / r) * out, 0, (z / r) * out);
      heights[i] = broad(cx * CHUNK + at.getX(i), cz * CHUNK + at.getZ(i));
      if (i % 40 === 39) yield;
    }
    yield* shape(geometry, cx * CHUNK, cz * CHUNK, (i, lx, lz) => {
      const ring = Math.floor(i / row), spoke = i % row, d = Math.hypot(lx, lz), ux = lx / d, uz = lz / d;
      const a = Math.max(0, ring - 1), b = Math.min(RINGS, ring + 1), k = spoke % SPOKES;
      const along = (heights[b * row + spoke] - heights[a * row + spoke]) / (reach(b) - reach(a)) - d / 45_000;
      const turn = 2 * d * Math.sin((2 * Math.PI) / SPOKES), next = ring * row + ((k + 1) % SPOKES), last = ring * row + ((k + SPOKES - 1) % SPOKES);
      // The spokes run from +x round to -z.
      const around = (heights[next] - heights[last]) / turn;
      return [heights[i] - 9 - (d * d) / 90_000 - 60 * (1 - smoothstep(d, INNER * 0.86, INNER)), along * ux + around * uz, along * uz - around * ux];
    });
    farMesh.geometry.dispose();
    farMesh.geometry = geometry;
    farMesh.position.set(cx * CHUNK, 0, cz * CHUNK);
    group.add(farMesh);
  }
  const farMesh = new THREE.Mesh(new THREE.BufferGeometry(), farMaterial);
  farMesh.frustumCulled = false;

  let homeX = NaN, homeZ = NaN, work: Generator<void, void> | null = null;
  const pending: Array<[number, number, boolean]> = [];
  const sync = (px: number, pz: number) => {
    const cx = Math.round(px / CHUNK), cz = Math.round(pz / CHUNK);
    if (cx === homeX && cz === homeZ) return;
    homeX = cx; homeZ = cz;
    farDue = true;
    pending.length = 0;
    for (let i = -REACH; i <= REACH; i++) for (let j = -REACH; j <= REACH; j++) {
      const near = Math.max(Math.abs(i), Math.abs(j)) <= 1, had = chunks.get(`${cx + i},${cz + j}`);
      if (!had || had.near !== near) pending.push([cx + i, cz + j, near]);
    }
    pending.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
    chunks.forEach((chunk, key) => { if (Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz)) > REACH + 1) { drop(chunk); chunks.delete(key); } });
  };
  let farDue = true;
  function* buildInto(cx: number, cz: number, near: boolean): Generator<void, void> {
    const key = `${cx},${cz}`, chunk = yield* buildChunk(cx, cz, near), had = chunks.get(key);
    chunks.set(key, chunk);
    if (had) drop(had);
  }
  /** Spends up to `ms` on ground that is still missing. */
  const build = (ms: number) => {
    for (const end = performance.now() + ms; performance.now() < end; ) {
      if (!work) {
        if (farDue) { farDue = false; work = buildFar(homeX, homeZ); }
        else if (pending.length) work = buildInto(...pending.shift()!);
        else return;
      }
      if (work.next().done) work = null;
    }
  };

  const relics = relicMaterial();
  const animated: Array<(elapsed: number) => void> = [];
  const place = (object: THREE.Object3D, x: number, z: number, yaw = 0, sink = 0) => { object.position.set(x, height(x, z) - sink, z); object.rotation.y = yaw; group.add(object); return object; };
  const spout = (points: THREE.Points, x: number, z: number) => { place(points, x, z, 0, 6); animated.push((t) => { (points.material as THREE.ShaderMaterial).uniforms.uTime.value = t; }); };
  // Something people sent here, well out of sight of the landing site: found by exploring, never at the door.
  const relic = (geometry: THREE.BufferGeometry, x: number, z: number, yaw: number) => {
    const mesh = new THREE.Mesh(geometry, relics);
    mesh.castShadow = mesh.receiveShadow = true;
    const e = 1.6, slope = new THREE.Vector3(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
    place(mesh, x, z);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), slope).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    return mesh;
  };
  /** The most level ground near a point. */
  const flattest = (x: number, z: number): [number, number] => {
    let best: [number, number] = [x, z], least = Infinity;
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const a = x + i * 9, b = z + j * 9, h = height(a, b);
      const rough = [[4, 0], [-4, 0], [0, 4], [0, -4], [8, 5], [-8, 5]].reduce((sum, [u, v]) => sum + Math.abs(height(a + u, b + v) - h), 0);
      if (rough < least) { least = rough; best = [a, b]; }
    }
    return best;
  };
  if (planetId === 'moon') {
    const [sx, sz] = flattest(260, 215);
    relic(buildLunarModule(), sx, sz, 0.35);
    relic(buildFlag(), sx + 7.5, sz - 6, 0.25);
    relic(buildLunarRover(), sx - 9, sz - 12, 2.4);
    // Boot prints and tyre tracks, undisturbed for good.
    const markMat = new THREE.MeshStandardMaterial({ color: '#4d4a46', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const marks = new THREE.InstancedMesh(buildPrint(), markMat, 900), rand = rng(5);
    let n = 0;
    const put = (x: number, z: number, yaw: number, w: number, l: number) => { if (n >= 900) return; dummy.position.set(sx + x, height(sx + x, sz + z) + 0.012, sz + z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(w, 1, l); dummy.updateMatrix(); marks.setMatrixAt(n++, dummy.matrix); };
    const paths = [[-1.6, -4.4, 7, -5.6], [7, -5.2, 2, -12], [2, -12, -7.6, -12.4], [-7.6, -11.5, -1.8, -4.6], [-1.8, -4.8, 3.4, -9.5], [6.8, -6.4, 12, -14], [12, -14, 3, -18], [3, -18, -7, -13.5]];
    for (const [ax, az, bx, bz] of paths) {
      const yaw = Math.atan2(bx - ax, bz - az), length = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d < length; d += 0.4) { const side = (Math.round(d / 0.4) % 2 ? 1 : -1) * 0.14 + (rand() - 0.5) * 0.12 + Math.sin(d * 0.5) * 0.5; put(ax + Math.sin(yaw) * d + Math.cos(yaw) * side, az + Math.cos(yaw) * d - Math.sin(yaw) * side, yaw + (rand() - 0.5) * 0.3, 0.12, 0.3); }
    }
    for (const side of [-0.92, 0.92]) for (let k = 0; k < 260; k++) { const d = k * 0.35 + 1.2, yaw = 2.4 + d * 0.012; put(-9 + Math.sin(yaw) * d + Math.cos(yaw) * side, -12 + Math.cos(yaw) * d - Math.sin(yaw) * side, yaw, 0.22, 0.34); }
    marks.count = n;
    marks.receiveShadow = true;
    marks.computeBoundingSphere();
    group.add(marks);
  } else if (planetId === 'mars') relic(buildMarsRover(), ...flattest(-190, 150), 0.9);
  else if (planetId === 'venus') relic(buildVenera(), ...flattest(240, 170), 0);
  else if (planetId === 'titan') {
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
  while (work || farDue || pending.length > 40) build(1e3);

  return {
    planetId, name: def.name, group, airless: def.airless, fog: def.fog,
    skyZenith: def.sky[0], skyHorizon: def.sky[1], fogColor: def.sky[2], sunColor: def.sky[3],
    // Off the grid lines: a vertex level with the eye has no defined depth.
    spawn: { x: 0.7, z: 1.3, yaw: 0 },
    getGroundHeightAt: (x, z) => (planetId === 'titan' ? Math.max(LAKE_LEVEL, height(x, z)) : height(x, z)),
    update: (elapsed, playerPos) => {
      sync(playerPos.x, playerPos.z);
      strew(playerPos.x, playerPos.z);
      build(2.5);
      animated.forEach((run) => run(elapsed));
    },
    dispose: () => {
      chunks.forEach(drop);
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        if (mesh.material) (mesh.material as THREE.Material).dispose();
      });
      relics.dispose(); material.dispose(); farMaterial.dispose(); rock.dispose(); farRock.dispose(); pebble.dispose(); rockMat.dispose();
    },
  };
}

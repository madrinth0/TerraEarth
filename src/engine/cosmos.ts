import { LEGACY_OUTPUT_GLSL } from './renderCore';
import * as THREE from 'three';
import { getSeasonalState } from './worldSystems';
import { resolveCosmicScale } from './planetaryNavigation';
import type {
  CosmicRealm,
  PlanetId,
  ProceduralPlanetBiome,
  ProceduralPlanetSpec,
} from '../types';
import { perturbGeometryWatertight, safeMergeGeometries } from './organicGeometry';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';

function applyCosmicSurfaceNormals(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      if (!standard.isMeshStandardMaterial || !standard.map || standard.normalMap) continue;
      const normal = getProceduralNormalMap(standard.map);
      if (!normal) continue;
      standard.normalMap = normal;
      standard.normalScale.set(0.42, 0.42);
      standard.needsUpdate = true;
    }
  });
}

export type FixedPlanetId = Exclude<PlanetId, 'earth' | 'procedural'>;

export interface SpacePlanetInfo {
  id: FixedPlanetId;
  name: string;
  subtitle: string;
  position: THREE.Vector3;
  radius: number;
  accentColor: string;
  mesh: THREE.Group;
}

export interface ProceduralSpacePlanetInfo {
  spec: ProceduralPlanetSpec;
  position: THREE.Vector3;
  radius: number;
  mesh: THREE.Group;
}

export interface UniverseBubbleInfo {
  index: number;
  name: string;
  position: THREE.Vector3;
  radius: number;
  tintHex: string;
  mesh: THREE.Object3D;
}

export interface CosmicSystemHandle {
  group: THREE.Group;
  planets: SpacePlanetInfo[];
  universes: UniverseBubbleInfo[];
  damagePlanetAt: (x: number, y: number, z: number, impactRadius: number, seed?: number) => boolean;
  update: (
    elapsed: number,
    cameraPos: THREE.Vector3,
    landedPlanet: PlanetId,
    playerScale?: number
  ) => {
    realm: CosmicRealm;
    spaceFactor: number;
    cosmicLayer: number;
    nearPlanet: SpacePlanetInfo | null;
    nearProceduralPlanet: ProceduralSpacePlanetInfo | null;
    activeGalaxyName: string | null;
    activeStarSystemName: string | null;
    enteredUniverse: UniverseBubbleInfo | null;
  };
  dispose: () => void;
}

export interface PlanetarySurfaceHandle {
  planetId: Exclude<PlanetId, 'earth'>;
  name: string;
  group: THREE.Group;
  skyZenith: string;
  skyHorizon: string;
  fogColor: string;
  sunColor: string;
  hasWater: boolean;
  waterLevel: number;
  hasAliens: boolean;
  alienCivilizationName: string | null;
  getGroundHeightAt: (x: number, z: number) => number;
  update: (elapsed: number, playerPos?: THREE.Vector3) => void;
  dispose: () => void;
}

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function seededRand(seed: number): () => number {
  let a = (seed | 0) ^ 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function planetHash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function planetValueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = planetHash2(ix, iz, seed);
  const b = planetHash2(ix + 1, iz, seed);
  const c = planetHash2(ix, iz + 1, seed);
  const d = planetHash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function planetFbm(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += planetValueNoise(x * freq, z * freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

const GALAXY_PREFIXES = [
  'Andromeda',
  'Cygnus',
  'Vela',
  'Lyra',
  'Centaurus',
  'Orionis',
  'Carina',
  'Draconis',
  'Aurelia',
  'Cassiopeia',
  'Perseus',
  'Hyperion',
  'Solara',
  'Nereid',
];
const STAR_CATALOG = ['HD', 'HIP', 'Gliese', 'Kepler', 'Vega', 'Altair', 'Procyon', 'Rigel', 'Arcturus', 'Aldebaran'];
const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const BIOME_PALETTES: Record<
  ProceduralPlanetBiome,
  {
    primary: string;
    secondary: string;
    accent: string;
    skyZenith: string;
    skyHorizon: string;
    fog: string;
    sun: string;
    hasWater: boolean;
    waterColor: string;
  }
> = {
  terrestrial: {
    primary: '#3f7c4c',
    secondary: '#967c52',
    accent: '#34d399',
    skyZenith: '#0c2c52',
    skyHorizon: '#87c7e8',
    fog: '#7bb5d6',
    sun: '#fff6d8',
    hasWater: true,
    waterColor: '#0e6d99',
  },
  oceanic: {
    primary: '#236b64',
    secondary: '#d4c39a',
    accent: '#38bdf8',
    skyZenith: '#082c4a',
    skyHorizon: '#6bd0e8',
    fog: '#5bb8d4',
    sun: '#eefaff',
    hasWater: true,
    waterColor: '#07789c',
  },
  volcanic: {
    primary: '#2c2524',
    secondary: '#523a32',
    accent: '#f97316',
    skyZenith: '#1a0a07',
    skyHorizon: '#8c3318',
    fog: '#6e2a16',
    sun: '#ffb380',
    hasWater: true,
    waterColor: '#e85012',
  },
  cryo: {
    primary: '#c9e2f5',
    secondary: '#8cb3d4',
    accent: '#38bdf8',
    skyZenith: '#030c1f',
    skyHorizon: '#356b9c',
    fog: '#3d6f9c',
    sun: '#e0f2fe',
    hasWater: false,
    waterColor: '#1d4ed8',
  },
  desert: {
    primary: '#c98e53',
    secondary: '#9c5a32',
    accent: '#f59e0b',
    skyZenith: '#381e12',
    skyHorizon: '#e3a568',
    fog: '#cf9359',
    sun: '#ffe3b3',
    hasWater: false,
    waterColor: '#c27a34',
  },
  crystalline: {
    primary: '#4b3b6b',
    secondary: '#7d5aa6',
    accent: '#e879f9',
    skyZenith: '#130624',
    skyHorizon: '#6d399c',
    fog: '#5d3187',
    sun: '#f5d0fe',
    hasWater: true,
    waterColor: '#7c3aed',
  },
  bioluminescent: {
    primary: '#163b38',
    secondary: '#266156',
    accent: '#2dd4bf',
    skyZenith: '#03171d',
    skyHorizon: '#165e63',
    fog: '#144f54',
    sun: '#99f6e4',
    hasWater: true,
    waterColor: '#0d9488',
  },
  'gas-moon': {
    primary: '#8f7e68', secondary: '#5c4e41', accent: '#fbbf24', skyZenith: '#1c1512', skyHorizon: '#9e7d56', fog: '#876b4b', sun: '#fde68a', hasWater: false, waterColor: '#92400e',
  },
  fungal: { primary: '#51465f', secondary: '#9b6d86', accent: '#d8a7ff', skyZenith: '#171326', skyHorizon: '#785c88', fog: '#725b83', sun: '#e7c9ff', hasWater: true, waterColor: '#493d73' },
  'ammonia-ocean': { primary: '#7b9c9a', secondary: '#c2d4c5', accent: '#a5f3fc', skyZenith: '#142c3b', skyHorizon: '#9dc9d2', fog: '#8dbac7', sun: '#e3fbff', hasWater: true, waterColor: '#6bb7c8' },
  'tidally-locked': { primary: '#9a4d36', secondary: '#382c3a', accent: '#ffb36b', skyZenith: '#21172b', skyHorizon: '#d16e50', fog: '#a95748', sun: '#fff0c2', hasWater: false, waterColor: '#8c4a54' },
  'silicate-desert': { primary: '#b98c72', secondary: '#725d68', accent: '#f0c5a6', skyZenith: '#302b48', skyHorizon: '#bd8a82', fog: '#a47d7b', sun: '#ffe2bd', hasWater: false, waterColor: '#8c777d' },
  'methane-lakes': { primary: '#655b4d', secondary: '#a18d68', accent: '#8dd3d0', skyZenith: '#172d3c', skyHorizon: '#6e9da4', fog: '#628994', sun: '#e3d7b7', hasWater: true, waterColor: '#4b9da8' },
  'super-terrestrial': { primary: '#4c765d', secondary: '#8c9270', accent: '#c5e1a5', skyZenith: '#1d344c', skyHorizon: '#92b9c6', fog: '#85a9ad', sun: '#fff2cf', hasWater: true, waterColor: '#347c91' },
  'metallic-crust': { primary: '#555d66', secondary: '#9aa3a9', accent: '#f2bd65', skyZenith: '#171e2b', skyHorizon: '#737f8d', fog: '#606f7d', sun: '#ffe7c2', hasWater: false, waterColor: '#6b7785' },
  'aurora-ice': { primary: '#a7d7d7', secondary: '#718fae', accent: '#b5f5e8', skyZenith: '#071a32', skyHorizon: '#397d91', fog: '#397c91', sun: '#e0fbff', hasWater: true, waterColor: '#247c9d' },
  'storm-world': { primary: '#4b5968', secondary: '#273746', accent: '#b7d9e8', skyZenith: '#101d32', skyHorizon: '#647f98', fog: '#526d85', sun: '#d9e8f4', hasWater: true, waterColor: '#294e68' },
  'iron-dunes': { primary: '#8a6550', secondary: '#493f3b', accent: '#d8a078', skyZenith: '#241d24', skyHorizon: '#9a7064', fog: '#805e59', sun: '#f1c7a0', hasWater: false, waterColor: '#584d4c' },
  'glass-desert': { primary: '#7f8790', secondary: '#3e5266', accent: '#b8e5f2', skyZenith: '#17263c', skyHorizon: '#8bb7c7', fog: '#789eaf', sun: '#f1fbff', hasWater: false, waterColor: '#4e8294' },
  'spore-canopy': { primary: '#4e6651', secondary: '#8b7181', accent: '#d7b5e8', skyZenith: '#171b2b', skyHorizon: '#6e718d', fog: '#62677e', sun: '#e4d4f2', hasWater: true, waterColor: '#4b6571' },
  'archipelago': { primary: '#3d866f', secondary: '#d1b88a', accent: '#6ee7d2', skyZenith: '#123b5a', skyHorizon: '#8dd5df', fog: '#72b8c6', sun: '#fff0c9', hasWater: true, waterColor: '#087fa4' },
  'twilight-ocean': { primary: '#344f73', secondary: '#796b86', accent: '#f1a8ce', skyZenith: '#100f2c', skyHorizon: '#9b668c', fog: '#70567f', sun: '#ffd1bd', hasWater: true, waterColor: '#263e72' },
  'salt-ice': { primary: '#d5e2dc', secondary: '#a6c3c7', accent: '#e6fbff', skyZenith: '#13283c', skyHorizon: '#8cb9c7', fog: '#8aadb9', sun: '#f4ffff', hasWater: true, waterColor: '#5a9db4' },
  'obsidian': { primary: '#282b35', secondary: '#55505c', accent: '#f08b68', skyZenith: '#100e19', skyHorizon: '#624a54', fog: '#51414d', sun: '#ffd0a8', hasWater: false, waterColor: '#49343b' },
  'cloud-giant': { primary: '#c5a58c', secondary: '#806d83', accent: '#f0d1a7', skyZenith: '#302c52', skyHorizon: '#c29a9b', fog: '#a77e88', sun: '#ffe6c7', hasWater: false, waterColor: '#8d7187' },
  'ember-steppe': { primary: '#87513e', secondary: '#49363a', accent: '#ffad6b', skyZenith: '#24152a', skyHorizon: '#a65c49', fog: '#8b5149', sun: '#ffd0a0', hasWater: false, waterColor: '#5d3d42' },
  'prism-reef': { primary: '#286b70', secondary: '#654e91', accent: '#8ef0e2', skyZenith: '#092a42', skyHorizon: '#4a9eaa', fog: '#3f858f', sun: '#d7fff6', hasWater: true, waterColor: '#176b91' },
  'fossil-basin': { primary: '#9b8a70', secondary: '#5c655e', accent: '#d2c39b', skyZenith: '#283447', skyHorizon: '#a6a08b', fog: '#898774', sun: '#f5e4bf', hasWater: false, waterColor: '#6b776f' },
};

const ALL_BIOMES: ProceduralPlanetBiome[] = [
  'terrestrial',
  'oceanic',
  'volcanic',
  'cryo',
  'desert',
  'crystalline',
  'bioluminescent',
  'gas-moon',
  'fungal',
  'ammonia-ocean',
  'tidally-locked',
  'silicate-desert',
  'methane-lakes',
  'super-terrestrial',
  'metallic-crust',
  'aurora-ice',
  'storm-world',
  'iron-dunes',
  'glass-desert',
  'spore-canopy',
  'archipelago',
  'twilight-ocean',
  'salt-ice',
  'obsidian',
  'cloud-giant',
  'ember-steppe',
  'prism-reef',
  'fossil-basin',
];

// ==================== HIGH-DETAIL SPACE SHADERS & TEXTURES ====================

/** Photographic Fresnel Atmospheric Limb Scattering Shader (lightweight & Quest 3 fast!) */
function createAtmosphereShaderMaterial(colorHex: string, power = 3.2, intensity = 0.85): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = clamp(1.0 - max(dot(vNormal, vViewDir), 0.0), 0.0, 1.0);
        float glow = pow(rim, uPower) * uIntensity;
        gl_FragColor = vec4(uColor * (0.9 + rim * 0.45), glow);
${LEGACY_OUTPUT_GLSL}
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

/** Relativistic Glowing Black Hole Accretion Disk Shader */
function createAccretionDiskMaterial(innerHex: string, outerHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uInner: { value: new THREE.Color(innerHex) },
      uOuter: { value: new THREE.Color(outerHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uInner;
      uniform vec3 uOuter;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float mask = smoothstep(0.28, 0.38, r) * (1.0 - smoothstep(0.68, 0.98, r));
        float swirl = 0.55 + 0.45 * sin(ang * 4.0 - uTime * 2.4 + r * 14.0) * cos(r * 22.0 - uTime * 1.4);
        vec3 col = mix(uInner, uOuter, clamp((r - 0.3) * 1.5, 0.0, 1.0));
        col += vec3(1.0, 0.96, 0.85) * smoothstep(0.46, 0.32, r) * 0.65;
        gl_FragColor = vec4(col * (0.75 + swirl * 0.6), mask * (0.45 + swirl * 0.5));
${LEGACY_OUTPUT_GLSL}
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Animated Alien Ocean / Lava / Methane Sea Shader for Landed Planets! */
function createAlienOceanMaterial(
  baseHex: string,
  accentHex: string,
  isLava: boolean,
  isBio: boolean
): { material: THREE.ShaderMaterial; uniforms: { uTime: { value: number } } } {
  const uniforms = {
    uTime: { value: 0 },
    uBaseColor: { value: new THREE.Color(baseHex) },
    uAccentColor: { value: new THREE.Color(accentHex) },
    uIsLava: { value: isLava ? 1.0 : 0.0 },
    uIsBio: { value: isBio ? 1.0 : 0.0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uAccentColor;
      uniform float uIsLava;
      uniform float uIsBio;
      varying vec3 vWorldPos;

      float aoHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float aoNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(aoHash(i), aoHash(i + vec2(1.0, 0.0)), u.x),
          mix(aoHash(i + vec2(0.0, 1.0)), aoHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float aoFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * aoNoise(p);
          p = rot * p * 2.08 + vec2(11.3, 7.1);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 p = vWorldPos.xz * 0.018;
        vec2 warp = vec2(
          aoFbm(p + vec2(uTime * 0.04, -uTime * 0.03)),
          aoFbm(p * 1.2 + vec2(-uTime * 0.035, uTime * 0.045) + 5.2)
        );
        float flow = aoFbm(p * 1.4 + warp * 2.1);
        float fine = aoNoise(p * 5.2 + warp * 3.4 - uTime * 0.18);

        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 viewDir = toCam / max(dist, 0.001);
        float fresnel = pow(1.0 - max(viewDir.y, 0.0), 3.4);

        vec3 col;
        if (uIsLava > 0.5) {
          // Organic domain-warped cooling basalt crust plates with incandescent glowing magma veins (ZERO checkerboard!)
          float crack = 1.0 - abs(flow * 2.0 - 1.0);
          float vein = smoothstep(0.58, 0.94, crack + (fine - 0.5) * 0.28);
          float hotCore = smoothstep(0.82, 0.99, crack + fine * 0.22);
          vec3 basaltCrust = vec3(0.08, 0.06, 0.065) * (0.72 + 0.55 * fine);
          vec3 magmaRed = mix(vec3(0.75, 0.14, 0.03), uBaseColor * 1.2, 0.55);
          vec3 magmaHot = vec3(1.0, 0.84, 0.34);
          col = mix(basaltCrust, magmaRed, vein);
          col = mix(col, magmaHot, hotCore);
          // Distance atmospheric attenuation so far horizons blend cleanly
          col = mix(col, vec3(0.28, 0.14, 0.10), smoothstep(900.0, 3400.0, dist) * 0.65);
        } else {
          vec3 deepCol = uBaseColor * (0.68 + flow * 0.42);
          col = mix(deepCol, uAccentColor * 1.12, clamp(fresnel * 0.58 + fine * 0.14 * (0.4 + uIsBio), 0.0, 0.88));
          float glint = pow(max(0.0, flow * fine), 4.5);
          col += vec3(0.92, 0.97, 1.0) * glint * (0.36 + uIsBio * 0.42);
        }
        float alpha = uIsLava > 0.5 ? 1.0 : clamp(0.84 + fresnel * 0.14, 0.82, 0.98);
        gl_FragColor = vec4(col, alpha);
${LEGACY_OUTPUT_GLSL}
      }
    `,
    transparent: !isLava,
    depthWrite: isLava,
  });
  return { material, uniforms };
}

/** High-Detail Multi-Band Planetary Ring Texture with Cassini Divisions & Ringlets */
function createPlanetaryRingTexture(tintHex: string, seed: number): THREE.CanvasTexture {
  const w = 512;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(seed);
  const base = new THREE.Color(tintHex);
  const c = new THREE.Color();

  for (let x = 0; x < w; x++) {
    const u = x / (w - 1);
    // Soft inner/outer edge taper + authentic Cassini & Encke division gaps!
    const edgeFade = Math.sin(u * Math.PI);
    const cassiniGap = u > 0.56 && u < 0.63 ? 0.08 : 1.0;
    const enckeGap = u > 0.81 && u < 0.84 ? 0.18 : 1.0;
    const ringlets = 0.55 + 0.45 * Math.sin(u * 95.0) * Math.cos(u * 38.0 + seed);
    const alpha = Math.min(0.92, Math.max(0, edgeFade * cassiniGap * enckeGap * (0.45 + ringlets * 0.52)));
    c.copy(base).offsetHSL((rand() - 0.5) * 0.02, (rand() - 0.5) * 0.08, (ringlets - 0.5) * 0.22);
    ctx.fillStyle = `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Swirling Semi-Transparent Planetary Cloud Deck Texture */
function createEarthCityLightsTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for Earth city lights');
  const rand = seededRand(seed);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const earthLandSeed = 5 * 1013 + 'earth'.charCodeAt(0) * 37;
  for (let cluster = 0; cluster < 185; cluster++) {
    const cx = 24 + rand() * 976;
    const cy = 78 + rand() * 356;
    const u = cx / canvas.width;
    const v = cy / canvas.height;
    const phi = v * Math.PI;
    const theta = u * Math.PI * 2;
    const sinPhi = Math.sin(phi);
    const sx = Math.cos(theta) * sinPhi * 3.0;
    const sy = Math.cos(phi) * 3.0;
    const sz = Math.sin(theta) * sinPhi * 3.0;
    const landMask = planetFbm(sx + sy * 0.6, sz - sy * 0.4, earthLandSeed, 4);
    const absLatitude = Math.abs(v * 2 - 1);
    const latitudePopulation = 1 - THREE.MathUtils.smoothstep(absLatitude, 0.34, 0.94);
    // City concentrations follow the Earth land texture and taper toward polar latitudes.
    if (landMask < 0.5 || rand() > 0.18 + latitudePopulation * 0.82) continue;
    const radiusX = 3 + rand() * 17;
    const radiusY = 2 + rand() * 9;
    const strength = 0.12 + rand() * 0.42;
    const radius = Math.max(radiusX, radiusY) * 2.8;
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, `rgba(255, 202, 116, ${strength})`);
    gradient.addColorStop(0.28, `rgba(255, 178, 92, ${strength * 0.56})`);
    gradient.addColorStop(1, 'rgba(255, 164, 72, 0)');
    ctx.fillStyle = gradient;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(radiusX / Math.max(radiusX, radiusY), radiusY / Math.max(radiusX, radiusY));
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const cityCount = 4 + Math.floor(rand() * 16);
    for (let i = 0; i < cityCount; i++) {
      const angle = rand() * Math.PI * 2;
      const distance = Math.sqrt(rand()) * Math.max(radiusX, radiusY);
      const x = cx + Math.cos(angle) * distance;
      const y = cy + Math.sin(angle) * distance * 0.55;
      const r = 0.45 + rand() * 1.05;
      ctx.fillStyle = `rgba(255, ${190 + Math.floor(rand() * 55)}, ${112 + Math.floor(rand() * 60)}, ${0.22 + rand() * 0.62})`;
      ctx.fillRect(x, y, r, r);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 2;
  return texture;
}

function createCloudLayerTexture(seed: number, tint = '#ffffff'): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(seed);
  const c = new THREE.Color(tint);
  const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;

  // Sweeping equatorial trade-wind bands & cyclonic wisps
  for (let i = 0; i < 165; i++) {
    const cx = rand() * w;
    const cy = 12 + rand() * (h - 24);
    const rx = 16 + rand() * 68;
    const ry = 3 + rand() * 12;
    const alpha = 0.12 + rand() * 0.34;
    const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
    grad.addColorStop(0, `rgba(${rgb},${alpha.toFixed(2)})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = grad;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** High-Resolution 1024×512 Pixel-Synthesized Procedural Exoplanet Surface Map */
function createProceduralPlanetTexture(spec: ProceduralPlanetSpec): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const cPrim = new THREE.Color(spec.surfacePrimaryHex);
  const cSec = new THREE.Color(spec.surfaceSecondaryHex);
  const cAcc = new THREE.Color(spec.surfaceAccentHex);
  const cWater = new THREE.Color(spec.waterColorHex);
  const cIce = new THREE.Color('#eef7ff');
  const cTmp = new THREE.Color();

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = Math.abs(v * 2 - 1); // 0 at equator, 1 at poles
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const theta = u * Math.PI * 2;
      // Seamless periodic spherical coordinates -> ZERO longitude seam!
      const sx = Math.cos(theta) * sinPhi * 3.2;
      const sy = Math.cos(phi) * 3.2;
      const sz = Math.sin(theta) * sinPhi * 3.2;

      const n1 = planetFbm(sx + sy * 0.7, sz - sy * 0.5, spec.seed, 4);
      const n2 = planetFbm(sx * 2.6 + 5.1, sz * 2.6 - 3.7 + sy * 1.8, spec.seed + 77, 3);
      const ridge = 1.0 - Math.abs(n2 * 2 - 1);

      if (spec.biome === 'gas-moon') {
        const band = Math.sin(v * Math.PI * 11 + n1 * 4.2) * 0.5 + 0.5;
        cTmp.copy(cPrim).lerp(cSec, band).lerp(cAcc, ridge * 0.25);
      } else if (spec.hasWater && n1 < (spec.biome === 'oceanic' ? 0.6 : 0.48)) {
        const depth = THREE.MathUtils.clamp(n1 / 0.48, 0, 1);
        cTmp.copy(cWater).multiplyScalar(0.58 + depth * 0.52);
        if (spec.biome === 'volcanic') {
          cTmp.lerp(cAcc, Math.pow(ridge, 3) * 0.8);
        }
      } else {
        const elev = THREE.MathUtils.clamp((n1 - 0.45) * 2.2, 0, 1);
        cTmp.copy(cPrim).lerp(cSec, elev * 0.72 + (1 - ridge) * 0.25);
        if (ridge > 0.76) cTmp.lerp(cAcc, (ridge - 0.76) * 1.8);
      }

      // Polar ice caps
      if ((spec.biome === 'terrestrial' || spec.biome === 'oceanic' || spec.biome === 'cryo') && lat > 0.78 - n2 * 0.14) {
        cTmp.lerp(cIce, THREE.MathUtils.clamp((lat - (0.74 - n2 * 0.14)) * 6, 0, 0.95));
      }

      // Subtle sunlit hill-shading relief
      const shade = 0.86 + n2 * 0.26;
      const idx = (y * w + x) * 4;
      data[idx] = Math.min(255, Math.round(cTmp.r * shade * 255));
      data[idx + 1] = Math.min(255, Math.round(cTmp.g * shade * 255));
      data[idx + 2] = Math.min(255, Math.round(cTmp.b * shade * 255));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** High-Detail Solar System Planet Textures (Earth, Mars, Europa, Titan/Saturn, Kepler, Moon) */
function createPlanetTexture(kind: string): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const seed = kind.length * 1013 + kind.charCodeAt(0) * 37;
  const cTmp = new THREE.Color();
  const cScratch = new THREE.Color();
  const gasPlanetPalettes: Record<string, [string, string, string]> = {
    jupiter: ['#d6b08a', '#936d56', '#f1d6b4'],
    saturn: ['#d8c092', '#9c825b', '#f4e3bb'],
    uranus: ['#9bd5d3', '#5d9eaa', '#c6eeee'],
    neptune: ['#3769c5', '#193c91', '#79a9ed'],
  };

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const lat = Math.abs(v * 2 - 1);
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const theta = u * Math.PI * 2;
      const sx = Math.cos(theta) * sinPhi * 3.0;
      const sy = Math.cos(phi) * 3.0;
      const sz = Math.sin(theta) * sinPhi * 3.0;

      const n1 = planetFbm(sx + sy * 0.6, sz - sy * 0.4, seed, 4);
      const n2 = planetFbm(sx * 2.8 + 4.3, sz * 2.8 - 2.9 + sy * 1.6, seed + 59, 3);
      const micro = planetFbm(sx * 10.5 + 13.7, sz * 10.5 - 8.1 + sy * 5.2, seed + 127, 2);
      const ridge = 1.0 - Math.abs(n2 * 2 - 1);

      if (kind === 'earth') {
        if (n1 < 0.5) {
          const depth = n1 / 0.5;
          cTmp.setRGB(0.03 + depth * 0.08, 0.14 + depth * 0.28, 0.34 + depth * 0.34);
        } else {
          const landT = THREE.MathUtils.clamp((n1 - 0.5) * 3.2, 0, 1);
          const dry = THREE.MathUtils.clamp(1.0 - Math.abs(lat - 0.28) * 3.2, 0, 1) * n2;
          cTmp.setRGB(0.16, 0.42, 0.2).lerp(cScratch.set('#c2a773'), dry * 0.85);
          if (landT > 0.62) cTmp.lerp(cScratch.set('#6b6359'), (landT - 0.62) * 2.0);
        }
        if (lat > 0.82 - n2 * 0.1) cTmp.lerp(cScratch.set('#f4f9ff'), 0.92);
      } else if (kind === 'mars') {
        cTmp.set('#a84628').lerp(cScratch.set('#6e2b18'), n1 * 0.72).lerp(cScratch.set('#d98454'), ridge * 0.34);
        // Valles Marineris canyon scar near equator
        if (Math.abs(v - 0.52) < 0.035 && u > 0.25 && u < 0.58) cTmp.multiplyScalar(0.55);
        if (lat > 0.88 - n2 * 0.06) cTmp.lerp(cScratch.set('#f0e6de'), 0.85);
      } else if (kind === 'europa') {
        const crack = Math.pow(ridge, 5.0);
        cTmp.set('#d8eaf8').lerp(cScratch.set('#8bb4d6'), n1 * 0.45).lerp(cScratch.set('#7a4e38'), crack * 0.82);
      } else if (kind === 'kepler') {
        if (n1 < 0.48) {
          cTmp.set('#0a4654').lerp(cScratch.set('#148794'), n1 * 1.9);
        } else {
          cTmp.set('#188a68').lerp(cScratch.set('#34d399'), ridge * 0.65).lerp(cScratch.set('#0f5e4b'), (n1 - 0.48) * 1.5);
        }
        if (lat > 0.85) cTmp.lerp(cScratch.set('#e0f7fa'), 0.82);
      } else if (kind === 'moon' || kind === 'mercury' || kind === 'phobos' || kind === 'deimos' || kind === 'ganymede' || kind === 'callisto' || kind === 'pluto' || kind === 'charon' || kind === 'enceladus' || kind === 'triton') {
        const maria = n1 < 0.44 ? 0.58 : 0.92;
        const g = (0.58 + n2 * 0.32) * maria;
        cTmp.setRGB(g, g * 0.99, g * 0.96);
        if (kind === 'mercury') cTmp.lerp(cScratch.set('#9d9184'), ridge * 0.22);
        if (kind === 'pluto' || kind === 'charon') cTmp.lerp(cScratch.set('#b69b83'), n2 * 0.24);
        if (kind === 'enceladus') cTmp.lerp(cScratch.set('#e6f3f7'), n1 * 0.36);
      } else if (kind === 'venus') {
        const volcanic = 1 - Math.abs(n2 * 2 - 1);
        cTmp.set('#b9824c').lerp(cScratch.set('#e5bd7e'), n1 * 0.52).lerp(cScratch.set('#654b3b'), volcanic * 0.24);
      } else if (kind === 'jupiter' || kind === 'saturn' || kind === 'uranus' || kind === 'neptune') {
        const bands = Math.sin(v * Math.PI * (kind === 'jupiter' ? 19 : 13) + n1 * 5.2 + n2 * 2.0) * 0.5 + 0.5;
        const palette = gasPlanetPalettes[kind];
        cTmp.set(palette[0]).lerp(cScratch.set(palette[1]), bands * 0.62).lerp(cScratch.set(palette[2]), ridge * 0.2);
        if (kind === 'jupiter' && Math.hypot((u - 0.64) * 3.1, (v - 0.64) * 6.2) < 0.34) cTmp.lerp(cScratch.set('#d66e45'), 0.68);
      } else if (kind === 'io') {
        cTmp.set('#d8b94b').lerp(cScratch.set('#9b5d27'), ridge * 0.52).lerp(cScratch.set('#e9df9a'), n1 * 0.28);
      } else {
        // Saturn / Titan rich banded atmosphere + storm oval!
        const shear = Math.sin(v * Math.PI * 14.0 + n1 * 3.5) * 0.5 + 0.5;
        cTmp.set('#d9b677').lerp(cScratch.set('#9e743c'), shear * 0.68).lerp(cScratch.set('#f5deb0'), ridge * 0.24);
        const stormD = Math.hypot((u - 0.62) * 3.2, (v - 0.64) * 6.5);
        if (stormD < 0.38) cTmp.lerp(cScratch.set('#e08b4a'), (1 - stormD / 0.38) * 0.72);
      }

      // High-frequency mineral grain and cloud breakup keeps the enlarged map from looking airbrushed.
      cTmp.offsetHSL((micro - 0.5) * 0.018, (micro - 0.5) * 0.045, (micro - 0.5) * 0.12);
      const shade = 0.82 + n2 * 0.24 + (micro - 0.5) * 0.16;
      const idx = (y * w + x) * 4;
      data[idx] = Math.min(255, Math.round(cTmp.r * shade * 255));
      data[idx + 1] = Math.min(255, Math.round(cTmp.g * shade * 255));
      data[idx + 2] = Math.min(255, Math.round(cTmp.b * shade * 255));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSunSurfaceTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  const rand = seededRand(7319);
  const spots = Array.from({ length: 18 }, () => ({
    x: rand(),
    y: 0.12 + rand() * 0.76,
    radius: 0.012 + rand() * 0.028,
    strength: 0.08 + rand() * 0.20,
  }));
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const grain = rand();
      const granulation = Math.sin(u * 710 + Math.sin(v * 51) * 3.4) * 0.5
        + Math.sin(v * 430 + Math.cos(u * 37) * 2.2) * 0.3
        + (grain - 0.5) * 0.55;
      let spot = 0;
      for (const s of spots) {
        const dx = Math.min(Math.abs(u - s.x), 1 - Math.abs(u - s.x));
        const d = Math.hypot(dx, (v - s.y) * 1.65);
        spot = Math.max(spot, Math.max(0, 1 - d / s.radius) * s.strength);
      }
      const glow = THREE.MathUtils.clamp(0.56 + granulation * 0.22 - spot, 0, 1);
      const i = (y * width + x) * 4;
      image.data[i] = 255;
      image.data[i + 1] = Math.round(112 + glow * 126);
      image.data[i + 2] = Math.round(24 + glow * 74);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarSpriteTexture(): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const center = size * 0.5;
  const halo = ctx.createRadialGradient(center, center, 0, center, center, center);
  halo.addColorStop(0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.12, 'rgba(255,255,255,0.92)');
  halo.addColorStop(0.34, 'rgba(205,225,255,0.42)');
  halo.addColorStop(0.72, 'rgba(125,165,255,0.09)');
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
  // Four restrained diffraction spikes give bright stars a crisp optical point rather than a soft blob.
  ctx.save();
  ctx.translate(center, center);
  for (let axis = 0; axis < 2; axis++) {
    ctx.rotate(Math.PI * 0.5);
    const spike = ctx.createLinearGradient(0, -center, 0, center);
    spike.addColorStop(0, 'rgba(255,255,255,0)');
    spike.addColorStop(0.43, 'rgba(230,242,255,0.02)');
    spike.addColorStop(0.5, 'rgba(255,255,255,0.72)');
    spike.addColorStop(0.57, 'rgba(230,242,255,0.02)');
    spike.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = spike;
    ctx.fillRect(-1.2, -center, 2.4, center * 2);
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNebulaCloudTexture(hexA: string, hexB: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(hexA.charCodeAt(1) * 97 + hexB.charCodeAt(2) * 31);
  const cA = new THREE.Color(hexA);
  const cB = new THREE.Color(hexB);
  const c = new THREE.Color();

  // Broad molecular clouds first, then smaller overlapping knots and stretched dust filaments.
  for (let i = 0; i < 46; i++) {
    const cx = 54 + rand() * (size - 108);
    const cy = 54 + rand() * (size - 108);
    const rx = 18 + rand() * 116;
    const ry = 12 + rand() * 72;
    const alpha = 0.035 + rand() * 0.105;
    c.copy(cA).lerp(cB, rand());
    const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((rand() - 0.5) * 2.8);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    grad.addColorStop(0, `rgba(${rgb},${alpha.toFixed(3)})`);
    grad.addColorStop(0.46, `rgba(${rgb},${(alpha * 0.42).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Fine dark lanes carve structure into the gas instead of leaving a collection of circular blobs.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const length = 48 + rand() * 210;
    const width = 2 + rand() * 11;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rand() - 0.5) * 2.4);
    const fade = ctx.createLinearGradient(-length * 0.5, 0, length * 0.5, 0);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.5, `rgba(0,0,0,${(0.12 + rand() * 0.28).toFixed(2)})`);
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(-length * 0.5, -width * 0.5, length, width);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpiralGalaxyPoints(
  starCount: number,
  radius: number,
  arms: number,
  innerHex: string,
  outerHex: string,
  spriteTex: THREE.CanvasTexture
): THREE.Points {
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  const rand = seededRand(Math.floor(radius * 0.37) ^ (starCount * 7919) ^ (arms * 104729));
  const innerCol = new THREE.Color(innerHex);
  const outerCol = new THREE.Color(outerHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < starCount; i++) {
    const r = Math.pow(rand(), 1.45) * radius;
    const armIdx = i % arms;
    const branchAngle = (armIdx / arms) * Math.PI * 2;
    const spin = r * 0.00055 * (16000 / Math.max(4000, radius));
    const scatter = (rand() - 0.5) * radius * 0.16 * (0.25 + r / radius);
    const scatterY = (rand() - 0.5) * radius * 0.08 * (1 - (r / radius) * 0.5);

    positions[i * 3] = Math.cos(branchAngle + spin) * r + scatter;
    positions[i * 3 + 1] = scatterY;
    positions[i * 3 + 2] = Math.sin(branchAngle + spin) * r + (rand() - 0.5) * radius * 0.14;

    tmp.copy(innerCol).lerp(outerCol, r / radius);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: radius * 0.024,
    map: spriteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });

  return new THREE.Points(geo, mat);
}

// ==================== SCULPTED PLANETARY SURFACE FORMATIONS ====================

function buildCrystalClusterGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const spikes = [
    { r: 2.2, h: 18, x: 0, z: 0, rx: 0.04, rz: -0.03 },
    { r: 1.5, h: 13, x: 2.1, z: 0.9, rx: 0.24, rz: -0.28 },
    { r: 1.3, h: 11, x: -1.8, z: 1.4, rx: 0.22, rz: 0.32 },
    { r: 1.4, h: 14, x: -0.9, z: -2.0, rx: -0.28, rz: 0.16 },
    { r: 1.1, h: 8.5, x: 1.4, z: -1.6, rx: -0.22, rz: -0.26 },
  ];
  for (const s of spikes) {
    const cyl = new THREE.CylinderGeometry(0.18, s.r, s.h, 6);
    cyl.translate(0, s.h * 0.45, 0);
    cyl.rotateX(s.rx);
    cyl.rotateZ(s.rz);
    cyl.translate(s.x, 0, s.z);
    parts.push(cyl);
  }
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildAlienTreeGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.95, 1.85, 11.5, 8);
  trunk.translate(0, 5.5, 0);
  const capMain = new THREE.SphereGeometry(5.6, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  capMain.scale(1.15, 0.56, 1.15);
  capMain.translate(0, 10.6, 0);
  const capSub1 = new THREE.SphereGeometry(3.2, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.52);
  capSub1.scale(1.1, 0.52, 1.1);
  capSub1.translate(3.4, 7.2, 1.8);
  const capSub2 = new THREE.SphereGeometry(2.8, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.52);
  capSub2.scale(1.1, 0.52, 1.1);
  capSub2.translate(-3.1, 6.2, -1.5);
  const b1 = new THREE.CylinderGeometry(0.42, 0.72, 4.4, 6);
  b1.rotateZ(-0.62);
  b1.translate(1.8, 6.2, 0.9);
  const b2 = new THREE.CylinderGeometry(0.38, 0.65, 3.8, 6);
  b2.rotateZ(0.65);
  b2.translate(-1.6, 5.4, -0.8);
  parts.push(trunk, capMain, capSub1, capSub2, b1, b2);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return perturbGeometryWatertight(merged, { amplitudeX: 0.22, amplitudeY: 0.16, amplitudeZ: 0.22, seed: 89 });
}

function buildBasaltOutcropGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.DodecahedronGeometry(4.6, 1);
  main.scale(1.35, 0.88, 1.12);
  main.translate(0, 2.2, 0);
  const shelf = new THREE.DodecahedronGeometry(3.2, 1);
  shelf.scale(1.2, 1.45, 0.95);
  shelf.translate(2.8, 3.4, -1.2);
  const baseRock = new THREE.DodecahedronGeometry(3.8, 1);
  baseRock.scale(1.5, 0.62, 1.25);
  baseRock.translate(-2.4, 1.4, 1.6);
  parts.push(main, shelf, baseRock);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return perturbGeometryWatertight(merged, { amplitudeX: 0.45, amplitudeY: 0.35, amplitudeZ: 0.45, seed: 123 });
}

interface GalaxyAnchor {
  id: string;
  name: string;
  seed: number;
  position: THREE.Vector3;
  radius: number;
  accentHex: string;
}

/**
 * Generates a SpaceEngine-style procedural Star System (Spectral Host Star + 5–7 Detailed
 * Landable Procedural Planets with Cloud Spheres, Fresnel Atmospheres, Textured Multi-Band Rings & Moons)
 * inside ANY galaxy!
 */
function buildProceduralStarSystem(
  galaxy: GalaxyAnchor,
  moonTex: THREE.Texture
): {
  group: THREE.Group;
  starSystemName: string;
  planets: ProceduralSpacePlanetInfo[];
  cloudSpheres: THREE.Mesh[];
  dispose: () => void;
} {
  const rand = seededRand(galaxy.seed * 131 + 17);
  const group = new THREE.Group();
  group.name = `ProceduralStarSystem_${galaxy.id}`;
  group.position.copy(galaxy.position);

  const starPrefix = STAR_CATALOG[Math.floor(rand() * STAR_CATALOG.length)];
  const starNum = 100 + Math.floor(rand() * 8900);
  const starSystemName = `${starPrefix}-${starNum}`;

  const starTypes = [
    { core: '#dbeafe', corona: '#38bdf8' },
    { core: '#fffbeb', corona: '#f59e0b' },
    { core: '#ffedd5', corona: '#ea580c' },
    { core: '#fee2e2', corona: '#ef4444' },
    { core: '#f3e8ff', corona: '#c084fc' },
  ];
  const st = starTypes[Math.floor(rand() * starTypes.length)];
  const starRadius = Math.min(2600, Math.max(1200, galaxy.radius * 0.08));

  const starMesh = new THREE.Mesh(
    new THREE.SphereGeometry(starRadius, 28, 20),
    new THREE.MeshBasicMaterial({ color: st.core })
  );
  const corona = new THREE.Mesh(
    new THREE.SphereGeometry(starRadius * 1.48, 24, 18),
    createAtmosphereShaderMaterial(st.corona, 2.0, 1.15)
  );
  starMesh.add(corona);
  group.add(starMesh);

  const planetCount = 5 + Math.floor(rand() * 3);
  const planets: ProceduralSpacePlanetInfo[] = [];
  const cloudSpheres: THREE.Mesh[] = [];
  const createdTextures: THREE.Texture[] = [];

  for (let i = 0; i < planetCount; i++) {
    const pSeed = (galaxy.seed * 97 + (i + 1) * 541) >>> 0;
    const pRand = seededRand(pSeed);
    const biome = ALL_BIOMES[Math.floor(pRand() * ALL_BIOMES.length)];
    const pal = BIOME_PALETTES[biome];

    const orbitRadius = starRadius * 2.2 + (i + 1) * (galaxy.radius * 0.115);
    const pRadius = 820 + pRand() * 980;
    const orbitAngle = pRand() * Math.PI * 2;
    const orbitSpeed = (0.018 / Math.sqrt(i + 1)) * (i % 2 === 0 ? 1 : -1);
    const hasRings = pRand() < 0.42 || biome === 'gas-moon' || biome === 'crystalline' || biome === 'metallic-crust' || biome === 'aurora-ice' || biome === 'cloud-giant' || biome === 'glass-desert';

    const ALIEN_CIV_NAMES = [
      'Vexari Spire Collective',
      'Solari Luminous Enclave',
      'Aetheris Monolith Syndicate',
      'Xyloth Bio-Ark',
      'Kaelen Star-Weavers',
      'Zephira Quantum Citadel',
    ];
    const hasAliens = pRand() < 0.042;
    const alienCivName = hasAliens
      ? ALIEN_CIV_NAMES[Math.floor(pRand() * ALIEN_CIV_NAMES.length)]
      : null;

    const spec: ProceduralPlanetSpec = {
      id: `${galaxy.id}_p${i}`,
      seed: pSeed,
      name: `${starSystemName} ${ROMAN_NUMERALS[i] ?? i + 1}`,
      galaxyName: galaxy.name,
      starSystemName,
      biome,
      radius: pRadius,
      orbitRadius,
      orbitAngle,
      orbitSpeed,
      hasRings,
      ringColorHex: pal.accent,
      hasWater: pal.hasWater,
      waterLevel: pal.hasWater ? -4.0 : -120,
      waterColorHex: pal.waterColor,
      surfacePrimaryHex: pal.primary,
      surfaceSecondaryHex: pal.secondary,
      surfaceAccentHex: pal.accent,
      skyZenithHex: pal.skyZenith,
      skyHorizonHex: pal.skyHorizon,
      fogColorHex: pal.fog,
      sunColorHex: pal.sun,
      starColorHex: st.corona,
      gravityScale: 0.65 + pRand() * 0.7,
      terrainRoughness: 20 + pRand() * 34,
      craterDensity: 0.3 + pRand() * 0.7,
      floraDensity: biome === 'terrestrial' || biome === 'bioluminescent' ? 0.85 : 0.45,
      hasAliens,
      alienCivName,
    };

    const orbitGeo = new THREE.RingGeometry(orbitRadius - 24, orbitRadius + 24, 72);
    orbitGeo.rotateX(Math.PI / 2);
    const orbitLine = new THREE.Mesh(
      orbitGeo,
      new THREE.MeshBasicMaterial({
        color: st.corona,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    group.add(orbitLine);

    const pGroup = new THREE.Group();
    const tex = createProceduralPlanetTexture(spec);
    createdTextures.push(tex);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(pRadius, 96, 64),
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: biome === 'cryo' || biome === 'oceanic' ? 0.32 : 0.74,
        metalness: biome === 'crystalline' ? 0.42 : 0.1,
        emissive: pal.accent,
        emissiveIntensity: biome === 'volcanic' || biome === 'bioluminescent' ? 0.24 : 0.06,
      })
    );
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(pRadius * 1.07, 28, 20),
      createAtmosphereShaderMaterial(pal.skyHorizon, 3.0, 0.92)
    );
    body.userData.planetSurfaceBody = true;
    body.userData.planetBaseRadius = pRadius;
    pGroup.add(body, atmo);

    // Independent rotating cloud layer on atmospheric worlds!
    if (biome === 'terrestrial' || biome === 'oceanic' || biome === 'bioluminescent') {
      const cTex = createCloudLayerTexture(pSeed + 19, '#ffffff');
      createdTextures.push(cTex);
      const clouds = new THREE.Mesh(
        new THREE.SphereGeometry(pRadius * 1.018, 28, 20),
        new THREE.MeshStandardMaterial({
          map: cTex,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          roughness: 0.9,
        })
      );
      pGroup.add(clouds);
      cloudSpheres.push(clouds);
    }

    if (hasRings) {
      const ringTex = createPlanetaryRingTexture(spec.ringColorHex, pSeed + 43);
      createdTextures.push(ringTex);
      const ringGeo = new THREE.RingGeometry(pRadius * 1.32, pRadius * 2.24, 64);
      // Map radial UVs so multi-band ring texture stretches cleanly inner->outer!
      const posAttr = ringGeo.attributes.position as THREE.BufferAttribute;
      const uvAttr = ringGeo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < posAttr.count; k++) {
        const rx = posAttr.getX(k);
        const ry = posAttr.getY(k);
        const u = THREE.MathUtils.clamp((Math.hypot(rx, ry) - pRadius * 1.32) / (pRadius * 0.92), 0, 1);
        uvAttr.setXY(k, u, 0.5);
      }
      ringGeo.rotateX(Math.PI / 2 - (0.2 + pRand() * 0.35));
      const ringMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          map: ringTex,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      pGroup.add(ringMesh);
    }

    if (pRand() < 0.62) {
      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(pRadius * 0.22, 18, 14),
        new THREE.MeshStandardMaterial({ map: moonTex, roughness: 0.86 })
      );
      moon.position.set(pRadius * 2.55, pRadius * 0.32, 0);
      pGroup.add(moon);
    }

    const px = Math.cos(orbitAngle) * orbitRadius;
    const pz = Math.sin(orbitAngle) * orbitRadius;
    pGroup.position.set(px, 0, pz);
    group.add(pGroup);

    planets.push({
      spec,
      position: new THREE.Vector3(galaxy.position.x + px, galaxy.position.y, galaxy.position.z + pz),
      radius: pRadius,
      mesh: pGroup,
    });
  }

  const dispose = () => {
    createdTextures.forEach((t) => t.dispose());
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else if (m.material) (m.material as THREE.Material).dispose();
    });
  };

  return { group, starSystemName, planets, cloudSpheres, dispose };
}

/**
 * Revamped Deep-Space Cosmos System:
 * - High-detail procedural planets with rotating cloud decks, Fresnel limb atmospheres, multi-band Cassini rings & moons
 * - GPU-Instanced Spinning Asteroid Belt (180+ rocky asteroids)
 * - Volumetric Multi-Color Cosmic Nebulae
 * - Supermassive Black Holes with glowing Shader Accretion Disks inside every Spiral Galaxy!
 */
export function createCosmicSystem(): CosmicSystemHandle {
  const group = new THREE.Group();
  group.name = 'InfiniteContinuousCosmos';

  const spriteTex = createStarSpriteTexture();
  const moonTex = createPlanetTexture('moon');
  const nebulaTexA = createNebulaCloudTexture('#6366f1', '#ec4899');
  const nebulaTexB = createNebulaCloudTexture('#0ea5e9', '#10b981');
  const nebulaTexC = createNebulaCloudTexture('#f59e0b', '#a855f7');
  const disposableTextures: THREE.Texture[] = [spriteTex, moonTex, nebulaTexA, nebulaTexB, nebulaTexC];
  const rotatingCloudSpheres: THREE.Mesh[] = [];
  const accretionDiskMats: THREE.ShaderMaterial[] = [];

  // 1. Camera-Following 3D Deep-Space Starfield Shell (4,400 multi-spectral stars)
  const starCount = 14000;
  const starRand = seededRand(4400);
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const sColor = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    const theta = starRand() * Math.PI * 2;
    const phi = Math.acos(2 * starRand() - 1);
    const rad = 45000 + starRand() * 195000;
    starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = rad * Math.cos(phi);
    starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);

    const tint = starRand();
    sColor.set(tint < 0.25 ? '#93c5fd' : tint < 0.65 ? '#f8fafc' : tint < 0.88 ? '#fde68a' : '#fca5a5');
    starCol[i * 3] = sColor.r;
    starCol[i * 3 + 1] = sColor.g;
    starCol[i * 3 + 2] = sColor.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 260,
    map: spriteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  group.add(starField);

  // 1B. Deep-Space Volumetric Nebula Billboards (dramatic cosmic dust & ionized gas backdrop!)
  const nebulaGroup = new THREE.Group();
  const nebDefs = [
    { pos: [28000, 38000, -32000], scale: 52000, tex: nebulaTexA },
    { pos: [-34000, 52000, 26000], scale: 58000, tex: nebulaTexB },
    { pos: [14000, 96000, 38000], scale: 68000, tex: nebulaTexC },
    { pos: [-26000, 145000, -24000], scale: 72000, tex: nebulaTexA },
    { pos: [-52000, 28500, -18000], scale: 36000, tex: nebulaTexC },
    { pos: [54000, 72000, 42000], scale: 44000, tex: nebulaTexB },
    { pos: [-18000, 116000, 52000], scale: 56000, tex: nebulaTexA },
    { pos: [42000, 154000, -46000], scale: 62000, tex: nebulaTexC },
  ];
  for (const nd of nebDefs) {
    const spr = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: nd.tex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    spr.position.set(nd.pos[0], nd.pos[1], nd.pos[2]);
    spr.scale.set(nd.scale, nd.scale * 0.72, 1);
    nebulaGroup.add(spr);
  }
  group.add(nebulaGroup);

  // 2. High-Detail Receding Earth Globe (Cloud Layer + Fresnel Blue Limb Scattering + Orbiting Moon + Centrifuge Station!)
  const earthTex = createPlanetTexture('earth');
  const earthCloudTex = createCloudLayerTexture(77, '#ffffff');
  const earthHighCloudTex = createCloudLayerTexture(143, '#dbeafe');
  const earthCityLightsTex = createEarthCityLightsTexture(20261210);
  disposableTextures.push(earthTex, earthCloudTex, earthHighCloudTex, earthCityLightsTex);
  const earthGlobe = new THREE.Group();
  const earthSphere = new THREE.Mesh(
    new THREE.SphereGeometry(2800, 64, 48),
    new THREE.MeshStandardMaterial({ map: earthTex, roughness: 0.58, metalness: 0.14 })
  );
  const earthClouds = new THREE.Mesh(
    new THREE.SphereGeometry(2842, 56, 40),
    new THREE.MeshStandardMaterial({ map: earthCloudTex, transparent: true, opacity: 0.84, depthWrite: false, roughness: 0.9 })
  );
  const earthHighClouds = new THREE.Mesh(
    new THREE.SphereGeometry(2870, 48, 32),
    new THREE.MeshStandardMaterial({ map: earthHighCloudTex, transparent: true, opacity: 0.34, depthWrite: false, roughness: 1 })
  );
  const earthCityLightsMat = new THREE.ShaderMaterial({
    uniforms: {
      uCityLights: { value: earthCityLightsTex },
      uSunDirection: { value: new THREE.Vector3(0.82, 0.24, 0.52).normalize() },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocalNormal;
      void main() {
        vUv = uv;
        vLocalNormal = normalize(normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uCityLights;
      uniform vec3 uSunDirection;
      varying vec2 vUv;
      varying vec3 vLocalNormal;
      void main() {
        float daylight = dot(normalize(vLocalNormal), normalize(uSunDirection));
        float nightMask = 1.0 - smoothstep(-0.10, 0.16, daylight);
        vec4 lights = texture2D(uCityLights, vUv);
        float glow = lights.a * nightMask;
        gl_FragColor = vec4(lights.rgb * 1.35, glow);
${LEGACY_OUTPUT_GLSL}
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
  const earthCityLights = new THREE.Mesh(new THREE.SphereGeometry(2804, 64, 48), earthCityLightsMat);
  const earthAtmo = new THREE.Mesh(
    new THREE.SphereGeometry(2980, 48, 32),
    createAtmosphereShaderMaterial('#38bdf8', 3.4, 1.05)
  );
  // The landable Moon is rendered once as an independent body below; do not duplicate it
  // as a second child sphere on this camera-following Earth globe.
  earthGlobe.add(earthSphere, earthClouds, earthHighClouds, earthCityLights, earthAtmo);
  earthGlobe.position.set(0, -1650, 0);
  earthGlobe.visible = false;
  group.add(earthGlobe);
  rotatingCloudSpheres.push(earthClouds);

  // Upgraded Orbital Research Station with rotating Centrifuge Habitat Ring & Beacon Lights
  const station = new THREE.Group();
  const stMetal = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.28, metalness: 0.86 });
  const solarMat = new THREE.MeshStandardMaterial({
    color: '#1d4ed8',
    emissive: '#1e3a8a',
    emissiveIntensity: 0.52,
    roughness: 0.18,
    metalness: 0.78,
  });
  const truss = new THREE.Mesh(new THREE.BoxGeometry(280, 12, 12), stMetal);
  const hab = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 95, 14), stMetal);
  hab.rotation.x = Math.PI / 2;
  const centrifugeRing = new THREE.Mesh(new THREE.TorusGeometry(48, 6.5, 10, 32), stMetal);
  centrifugeRing.rotation.y = Math.PI / 2;
  const navLight = new THREE.Mesh(new THREE.SphereGeometry(4.5, 8, 6), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  navLight.position.set(0, 56, 0);
  station.add(truss, hab, centrifugeRing, navLight);
  const scienceModule = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 52, 16), stMetal);
  scienceModule.rotation.z = Math.PI / 2;
  scienceModule.position.set(-38, 22, 0);
  const dockingNode = new THREE.Mesh(new THREE.SphereGeometry(13, 16, 10), stMetal);
  dockingNode.position.set(151, 0, 0);
  const antennaMast = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.8, 30, 8), stMetal);
  antennaMast.position.set(-137, 22, 0);
  const antennaDish = new THREE.Mesh(new THREE.SphereGeometry(13, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), stMetal);
  antennaDish.rotation.x = Math.PI / 2;
  antennaDish.position.set(-137, 39, 0);
  station.add(scienceModule, dockingNode, antennaMast, antennaDish);
  for (const sx of [-105, -62, 62, 105]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(30, 125, 2), solarMat);
    wing.position.x = sx;
    station.add(wing);
  }
  station.position.set(620, 3800, -480);
  group.add(station);

  // Textured Sol with visible granulation and subtle sunspot breakup, not a featureless yellow sphere.
  const sunTex = createSunSurfaceTexture();
  disposableTextures.push(sunTex);
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2400, 64, 48),
    new THREE.MeshBasicMaterial({ map: sunTex, color: '#fff8dc', toneMapped: false })
  );
  const sunCorona = new THREE.Mesh(
    new THREE.SphereGeometry(3500, 42, 30),
    createAtmosphereShaderMaterial('#f59e0b', 1.8, 1.25)
  );
  sunMesh.add(sunCorona);
  const sunGroup = new THREE.Group();
  sunGroup.position.set(0, 3000, 14000);
  sunGroup.add(sunMesh);
  group.add(sunGroup);

  // 2B. GPU-Instanced Spinning Solar System Asteroid Belt (180 perturbed rocky asteroids — 1 draw call!)
  const ASTEROID_COUNT = 320;
  const astGeo = perturbGeometryWatertight(new THREE.DodecahedronGeometry(95, 1), {
    amplitudeX: 28,
    amplitudeY: 22,
    amplitudeZ: 28,
    seed: 515,
  });
  const astMat = new THREE.MeshStandardMaterial({ color: '#948b82', roughness: 0.92, metalness: 0.12 });
  const asteroidBelt = new THREE.InstancedMesh(astGeo, astMat, ASTEROID_COUNT);
  const astDummy = new THREE.Object3D();
  const astRand = seededRand(8821);
  for (let i = 0; i < ASTEROID_COUNT; i++) {
    const ang = (i / ASTEROID_COUNT) * Math.PI * 2 + astRand() * 0.25;
    const rad = 20500 + astRand() * 3800;
    astDummy.position.set(
      Math.cos(ang) * rad,
      3000 + (astRand() - 0.5) * 620,
      14000 + Math.sin(ang) * rad
    );
    astDummy.rotation.set(astRand() * 6, astRand() * 6, astRand() * 6);
    const s = 0.45 + astRand() * 1.95;
    astDummy.scale.set(s * (0.8 + astRand() * 0.5), s * (0.7 + astRand() * 0.4), s);
    astDummy.updateMatrix();
    asteroidBelt.setMatrixAt(i, astDummy.matrix);
    const rockTint = new THREE.Color().setHSL(0.075 + astRand() * 0.055, 0.10 + astRand() * 0.14, 0.34 + astRand() * 0.22);
    asteroidBelt.setColorAt(i, rockTint);
  }
  asteroidBelt.instanceMatrix.needsUpdate = true;
  if (asteroidBelt.instanceColor) asteroidBelt.instanceColor.needsUpdate = true;
  asteroidBelt.frustumCulled = false;
  group.add(asteroidBelt);

  // 3. Four Upgraded Classic Landable Planets in Solar System Zone
  const planetSpecs: Array<{
    id: FixedPlanetId;
    name: string;
    subtitle: string;
    pos: [number, number, number];
    radius: number;
    accent: string;
    rings?: boolean;
    clouds?: boolean;
    hasMoon?: boolean;
  }> = [
    { id: 'mercury', name: 'Mercury', subtitle: 'Cratered iron-rich inner planet', pos: [3900, 2850, 14500], radius: 520, accent: '#aaa49b' },
    { id: 'venus', name: 'Venus', subtitle: 'Cloud-covered volcanic world', pos: [2500, 3150, 21000], radius: 1080, accent: '#e4c18d', clouds: true },
    { id: 'mars', name: 'Mars', subtitle: 'Red Valles Canyon & Outpost', pos: [-14500, 3000, 26300], radius: 760, accent: '#f97316' },
    { id: 'jupiter', name: 'Jupiter', subtitle: 'Great Red Spot & turbulent cloud bands', pos: [-24000, 3000, 0], radius: 2350, accent: '#d8ad83', clouds: true },
    { id: 'saturn', name: 'Saturn', subtitle: 'Rings, Cassini Division & shepherd moons', pos: [0, 3000, -26000], radius: 2050, accent: '#e3c48e', rings: true, clouds: true },
    { id: 'uranus', name: 'Uranus', subtitle: 'Pale cyan ice giant', pos: [45900, 2850, -12500], radius: 1450, accent: '#8bd6d9', clouds: true },
    { id: 'neptune', name: 'Neptune', subtitle: 'Deep blue ice giant', pos: [52000, 3150, 66000], radius: 1500, accent: '#477bdc', clouds: true },
    { id: 'pluto', name: 'Pluto', subtitle: 'Nitrogen ice plains & rugged highlands', pos: [-40000, 2900, 83000], radius: 430, accent: '#b9a18d' },
    { id: 'europa', name: 'Europa', subtitle: 'Jupiter moon · fractured ice crust', pos: [-21800, 3900, 2500], radius: 430, accent: '#93d5f5' },
    { id: 'titan', name: 'Titan', subtitle: 'Saturn moon · methane lakes & dunes', pos: [3200, 3900, -26000], radius: 520, accent: '#df9d48' },
    { id: 'kepler', name: 'Kepler-442b', subtitle: 'Emerald exoplanet biosphere', pos: [120000, 3000, 30000], radius: 1580, accent: '#34d399', clouds: true },
  ];

  const planets: SpacePlanetInfo[] = planetSpecs.map((spec, idx) => {
    const tex = createPlanetTexture(spec.id);
    disposableTextures.push(tex);
    const pg = new THREE.Group();
    pg.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);

    const body = new THREE.Mesh(
      new THREE.SphereGeometry(spec.radius, 144, 96),
      new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: tex,
        bumpScale: spec.radius * 0.024,
        roughness: spec.id === 'europa' ? 0.32 : 0.78,
        metalness: spec.id === 'jupiter' || spec.id === 'saturn' ? 0.02 : 0.06,
        color: new THREE.Color(spec.accent).lerp(new THREE.Color('#ffffff'), 0.38),
      })
    );
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(spec.radius * 1.055, 56, 40),
      createAtmosphereShaderMaterial(spec.accent, 3.6, 0.48)
    );
    body.userData.planetSurfaceBody = true;
    body.userData.planetBaseRadius = spec.radius;
    pg.add(body, halo);

    if (spec.clouds) {
      const cTex = createCloudLayerTexture(303 + idx * 17, '#e0f7fa');
      disposableTextures.push(cTex);
      const cl = new THREE.Mesh(
        new THREE.SphereGeometry(spec.radius * 1.018, 48, 32),
        new THREE.MeshStandardMaterial({ map: cTex, transparent: true, opacity: 0.78, depthWrite: false, roughness: 0.9 })
      );
      pg.add(cl);
      rotatingCloudSpheres.push(cl);
    }

    if (spec.rings) {
      const ringTex = createPlanetaryRingTexture('#e6c589', 777);
      disposableTextures.push(ringTex);
      const ringGeo = new THREE.RingGeometry(spec.radius * 1.3, spec.radius * 2.32, 128);
      const posAttr = ringGeo.attributes.position as THREE.BufferAttribute;
      const uvAttr = ringGeo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < posAttr.count; k++) {
        const rx = posAttr.getX(k);
        const ry = posAttr.getY(k);
        const u = THREE.MathUtils.clamp((Math.hypot(rx, ry) - spec.radius * 1.3) / (spec.radius * 1.02), 0, 1);
        uvAttr.setXY(k, u, 0.5);
      }
      ringGeo.rotateX(Math.PI / 2 - 0.32);
      const ringMat = new THREE.MeshBasicMaterial({
        map: ringTex,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      pg.add(new THREE.Mesh(ringGeo, ringMat));
    }

    group.add(pg);
    return {
      id: spec.id,
      name: spec.name,
      subtitle: spec.subtitle,
      position: pg.position.clone(),
      radius: spec.radius,
      accentColor: spec.accent,
      mesh: pg,
    };
  });

  // Moons are independent landable bodies, not decorative child meshes.
  const moonSpecs: Array<{ id: FixedPlanetId; name: string; pos: [number, number, number]; radius: number; tint: string }> = [
    { id: 'moon', name: 'Earth’s Moon', pos: [0, 3200, -6500], radius: 480, tint: '#b7b4ae' },
    { id: 'phobos', name: 'Phobos', pos: [-13900, 3650, 25400], radius: 170, tint: '#9a8878' },
    { id: 'deimos', name: 'Deimos', pos: [-13000, 3400, 28000], radius: 120, tint: '#a18f80' },
    { id: 'io', name: 'Io', pos: [-27500, 3900, 0], radius: 510, tint: '#d9b94e' },
    { id: 'ganymede', name: 'Ganymede', pos: [-22000, 3500, -4000], radius: 650, tint: '#a89a87' },
    { id: 'callisto', name: 'Callisto', pos: [-20000, 4300, 4000], radius: 590, tint: '#85786c' },
    { id: 'enceladus', name: 'Enceladus', pos: [-3700, 3600, -24400], radius: 260, tint: '#d9e8ef' },
    { id: 'triton', name: 'Triton', pos: [54000, 3700, 68000], radius: 380, tint: '#c5b6a8' },
    { id: 'charon', name: 'Charon', pos: [-38600, 3400, 84000], radius: 260, tint: '#a89b90' },
  ];
  for (const moonSpec of moonSpecs) {
    const moonGroup = new THREE.Group();
    moonGroup.position.set(...moonSpec.pos);
    const moonSurfaceTex = createPlanetTexture(moonSpec.id);
    disposableTextures.push(moonSurfaceTex);
    const moonBody = new THREE.Mesh(
      new THREE.SphereGeometry(moonSpec.radius, 40, 28),
      new THREE.MeshStandardMaterial({
        map: moonSurfaceTex,
        bumpMap: moonSurfaceTex,
        bumpScale: moonSpec.radius * 0.035,
        color: moonSpec.tint,
        roughness: 0.94,
        metalness: 0.01,
      })
    );
    moonGroup.add(moonBody);
    group.add(moonGroup);
    planets.push({
      id: moonSpec.id,
      name: moonSpec.name,
      subtitle: 'Landable natural satellite',
      position: moonGroup.position.clone(),
      radius: moonSpec.radius,
      accentColor: moonSpec.tint,
      mesh: moonGroup,
    });
  }
  planets.push({
    id: 'sun',
    name: 'Sun',
    subtitle: 'Photosphere · simulated landing zone',
    position: sunGroup.position.clone(),
    radius: 2400,
    accentColor: '#ff9a3c',
    mesh: sunGroup,
  });

  // 4. Local Enterable Spiral Galaxies with Supermassive Black Hole Accretion Disks! (all-axis space)
  const galaxiesGroup = new THREE.Group();
  const galaxyDefs = [
    { id: 'andromeda', name: 'Andromeda Prime Galaxy', seed: 101, pos: [0, 3600, -108000] as [number, number, number], rad: 22000, arms: 4, inner: '#fff3c4', outer: '#60a5fa', tilt: [0.38, 0.2, 0.1] },
    { id: 'triangulum', name: 'Triangulum Vela Galaxy', seed: 202, pos: [112000, 5200, 12000] as [number, number, number], rad: 26000, arms: 5, inner: '#fde68a', outer: '#c084fc', tilt: [-0.48, 0.4, 0.25] },
    { id: 'sombrero', name: 'Sombrero Lyra Galaxy', seed: 303, pos: [-104000, 4200, -42000] as [number, number, number], rad: 24000, arms: 3, inner: '#fed7aa', outer: '#34d399', tilt: [0.55, -0.3, -0.2] },
    { id: 'whirlpool', name: 'Whirlpool Cygnus Galaxy', seed: 404, pos: [42000, 4700, 110000] as [number, number, number], rad: 28000, arms: 4, inner: '#fef08a', outer: '#f472b6', tilt: [0.22, 0.1, 0.45] },
  ];
  const galaxyMeshes: THREE.Points[] = [];
  const localGalaxyAnchors: GalaxyAnchor[] = [];
  for (const gd of galaxyDefs) {
    const pts = createSpiralGalaxyPoints(6400, gd.rad, gd.arms, gd.inner, gd.outer, spriteTex);
    pts.position.set(gd.pos[0], gd.pos[1], gd.pos[2]);
    pts.rotation.set(gd.tilt[0], gd.tilt[1], gd.tilt[2]);
    pts.frustumCulled = false;

    // Supermassive Black Hole Event Horizon + Relativistic Shader Accretion Disk!
    const eventHorizon = new THREE.Mesh(
      new THREE.SphereGeometry(gd.rad * 0.038, 18, 14),
      new THREE.MeshBasicMaterial({ color: '#000000' })
    );
    const diskMat = createAccretionDiskMaterial(gd.inner, gd.outer);
    accretionDiskMats.push(diskMat);
    const accretionDisk = new THREE.Mesh(new THREE.PlaneGeometry(gd.rad * 0.24, gd.rad * 0.24), diskMat);
    accretionDisk.rotation.x = -Math.PI / 2;
    pts.add(eventHorizon, accretionDisk);

    galaxiesGroup.add(pts);
    galaxyMeshes.push(pts);
    localGalaxyAnchors.push({
      id: gd.id,
      name: gd.name,
      seed: gd.seed,
      position: new THREE.Vector3(gd.pos[0], gd.pos[1], gd.pos[2]),
      radius: gd.rad,
      accentHex: gd.outer,
    });
  }
  group.add(galaxiesGroup);

  // 5. Prime Multiverse Web (Y: 165,000 .. 255,000)
  const multiverseGroup = new THREE.Group();
  const universeDefs = [
    { index: 1, name: 'Universe Prime (Alpha)', pos: [0, 4200, -190000], radius: 16500, tint: '#38bdf8' },
    { index: 2, name: 'Amber Solaris Universe', pos: [188000, 5200, -22000], radius: 18000, tint: '#f59e0b' },
    { index: 3, name: 'Emerald Genesis Universe', pos: [-180000, 3900, 68000], radius: 17500, tint: '#10b981' },
    { index: 4, name: 'Violet Quantum Universe', pos: [38000, 4700, 205000], radius: 19000, tint: '#a855f7' },
    { index: 5, name: 'Crimson Hypernova Universe', pos: [-156000, 5200, -162000], radius: 17000, tint: '#f43f5e' },
  ];

  const universes: UniverseBubbleInfo[] = universeDefs.map((ud) => {
    const uMesh = new THREE.Mesh(
      new THREE.SphereGeometry(ud.radius, 28, 20),
      createAtmosphereShaderMaterial(ud.tint, 2.2, 0.72)
    );
    uMesh.position.set(ud.pos[0], ud.pos[1], ud.pos[2]);

    const lattice = new THREE.Mesh(
      new THREE.IcosahedronGeometry(ud.radius * 1.02, 2),
      new THREE.MeshBasicMaterial({
        color: ud.tint,
        wireframe: true,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const innerSwirl = createSpiralGalaxyPoints(420, ud.radius * 0.72, 3, '#ffffff', ud.tint, spriteTex);
    uMesh.add(lattice, innerSwirl);
    multiverseGroup.add(uMesh);

    return {
      index: ud.index,
      name: ud.name,
      position: uMesh.position.clone(),
      radius: ud.radius,
      tintHex: ud.tint,
      mesh: uMesh,
    };
  });

  const filamentPts: THREE.Vector3[] = [];
  for (let i = 0; i < universes.length; i++) {
    for (let j = i + 1; j < universes.length; j++) {
      filamentPts.push(universes[i].position, universes[j].position);
    }
  }
  const filamentLines = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(filamentPts),
    new THREE.LineBasicMaterial({
      color: '#818cf8',
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
    })
  );
  multiverseGroup.add(filamentLines);
  group.add(multiverseGroup);

  // 6. INFINITE PROCEDURAL HYPER-COSMOS POOL (Y >= 240,000 to INFINITY)
  const SECTOR_SIZE = 140000;
  const hyperGroup = new THREE.Group();
  hyperGroup.name = 'InfiniteHyperCosmosPool';
  hyperGroup.visible = false;

  const hyperColors = ['#38bdf8', '#f59e0b', '#a855f7', '#10b981', '#f43f5e', '#fbbf24', '#60a5fa', '#e879f9'];
  const hyperSlots: Array<{
    root: THREE.Group;
    bubble: THREE.Mesh;
    lattice: THREE.Mesh;
    swirl: THREE.Points;
    anchor: GalaxyAnchor;
  }> = [];

  const sharedBubbleGeo = new THREE.SphereGeometry(1, 22, 16);
  const sharedLatticeGeo = new THREE.IcosahedronGeometry(1.03, 1);

  for (let i = 0; i < 18; i++) {
    const root = new THREE.Group();
    const tint = hyperColors[i % hyperColors.length];
    const bubble = new THREE.Mesh(
      sharedBubbleGeo,
      createAtmosphereShaderMaterial(tint, 2.4, i % 3 === 0 ? 0.65 : 0.35)
    );
    const lattice = new THREE.Mesh(
      sharedLatticeGeo,
      new THREE.MeshBasicMaterial({
        color: tint,
        wireframe: true,
        transparent: true,
        opacity: i % 3 === 0 ? 0.22 : 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const swirl = createSpiralGalaxyPoints(900, 1.0, 3 + (i % 3), '#fff7d6', tint, spriteTex);
    (swirl.material as THREE.PointsMaterial).size = 1100;
    swirl.frustumCulled = false;
    root.add(bubble, lattice, swirl);
    hyperGroup.add(root);
    hyperSlots.push({
      root,
      bubble,
      lattice,
      swirl,
      anchor: {
        id: `hyper_${i}`,
        name: `NGC-${1000 + i}`,
        seed: 1000 + i,
        position: new THREE.Vector3(),
        radius: 22000,
        accentHex: tint,
      },
    });
  }
  group.add(hyperGroup);

  // 7. DYNAMIC SPACEENGINE PROCEDURAL STAR SYSTEM STREAMER
  const activeSystemRoot = new THREE.Group();
  activeSystemRoot.name = 'ActiveProceduralStarSystemRoot';
  group.add(activeSystemRoot);

  let activeSystem: {
    galaxyId: string;
    galaxyName: string;
    starSystemName: string;
    group: THREE.Group;
    planets: ProceduralSpacePlanetInfo[];
    cloudSpheres: THREE.Mesh[];
    center: THREE.Vector3;
    dispose: () => void;
  } | null = null;

  let lastHyperSectorKey = '';

  const _planetImpactPoint = new THREE.Vector3();
  const _planetImpactCenter = new THREE.Vector3();
  const _planetLocalHit = new THREE.Vector3();
  const _planetSurfaceAxis = new THREE.Vector3(0, 0, 1);

  const damagePlanetAt = (x: number, y: number, z: number, impactRadius: number, seed = Math.floor(Math.abs(x * 13 + y * 7 + z * 3))): boolean => {
    _planetImpactPoint.set(x, y, z);
    let bestMesh: THREE.Group | null = null;
    let bestRadius = 0;
    let bestDistance = Infinity;
    // Avoid per-body/per-step candidate arrays and vector allocations. God Mode can
    // query this many times per second while debris is active near a planet.
    for (let i = 0; i < planets.length; i++) {
      const planet = planets[i];
      planet.mesh.updateWorldMatrix(true, false);
      planet.mesh.getWorldPosition(_planetImpactCenter);
      const distance = _planetImpactCenter.distanceTo(_planetImpactPoint);
      if (distance <= planet.radius + Math.max(1, impactRadius) && distance < bestDistance) {
        bestMesh = planet.mesh;
        bestRadius = planet.radius;
        bestDistance = distance;
      }
    }
    if (activeSystem) {
      for (let i = 0; i < activeSystem.planets.length; i++) {
        const planet = activeSystem.planets[i];
        planet.mesh.updateWorldMatrix(true, false);
        planet.mesh.getWorldPosition(_planetImpactCenter);
        const distance = _planetImpactCenter.distanceTo(_planetImpactPoint);
        if (distance <= planet.radius + Math.max(1, impactRadius) && distance < bestDistance) {
          bestMesh = planet.mesh;
          bestRadius = planet.radius;
          bestDistance = distance;
        }
      }
    }
    if (!bestMesh) return false;

    _planetLocalHit.copy(_planetImpactPoint);
    bestMesh.worldToLocal(_planetLocalHit);
    const normal = _planetLocalHit.normalize();
    const craterRadius = THREE.MathUtils.clamp(impactRadius * 1.85, 2.2, bestRadius * 0.075);
    const craterDepth = THREE.MathUtils.clamp(craterRadius * 0.16, bestRadius * 0.00018, bestRadius * 0.012);

    // Deform the actual planet surface, not just a floating decal. Planet bodies use
    // impact-ready sphere tessellation; each impact pushes a bowl inward and raises
    // an irregular ejecta rim. The operation is local to the hit hemisphere.
    const surfaceBodyCandidates: THREE.Mesh[] = [];
    bestMesh.traverse((object) => {
      if ((object as THREE.Mesh).isMesh && object.userData.planetSurfaceBody === true) {
        surfaceBodyCandidates.push(object as THREE.Mesh);
      }
    });
    const surfaceBody = surfaceBodyCandidates[0];
    if (surfaceBody) {
      const geometry = surfaceBody.geometry as THREE.BufferGeometry;
      const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
      const baseRadius = (surfaceBody.userData.planetBaseRadius as number) || bestRadius;
      const angularRadius = THREE.MathUtils.clamp(craterRadius / baseRadius, 0.002, 0.18);
      // Small meteor craters need a shallow wider deformation footprint so even a
      // moderate-resolution VR planet mesh has vertices inside the impact bowl.
      const deformationAngularRadius = Math.max(angularRadius, 0.035);
      const localCraterDepth = THREE.MathUtils.clamp(craterRadius * 0.16, baseRadius * 0.00018, baseRadius * 0.012);
      const rimWidth = deformationAngularRadius * 0.22;
      for (let vertex = 0; vertex < positions.count; vertex++) {
        const vx = positions.getX(vertex);
        const vy = positions.getY(vertex);
        const vz = positions.getZ(vertex);
        const length = Math.hypot(vx, vy, vz);
        if (length < 1e-5) continue;
        const dot = THREE.MathUtils.clamp((vx * normal.x + vy * normal.y + vz * normal.z) / length, -1, 1);
        const angle = Math.acos(dot);
        if (angle > deformationAngularRadius * 1.28) continue;
        const d = angle / deformationAngularRadius;
        const bowl = Math.pow(Math.max(0, 1 - (d / 0.82) ** 2), 1.35);
        const rim = Math.exp(-((angle - deformationAngularRadius * 0.94) ** 2) / Math.max(1e-8, 2 * rimWidth * rimWidth));
        const roughness = 1 + Math.sin(vertex * 12.9898 + seed * 0.017) * 0.055;
        const radialDelta = (-localCraterDepth * bowl + localCraterDepth * 0.22 * rim) * roughness;
        const nextRadius = Math.max(baseRadius * 0.94, length + radialDelta);
        positions.setXYZ(vertex, (vx / length) * nextRadius, (vy / length) * nextRadius, (vz / length) * nextRadius);
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      surfaceBody.userData.planetDamageRevision = ((surfaceBody.userData.planetDamageRevision as number) || 0) + 1;
    }

    const mark = new THREE.Group();
    mark.name = 'PlanetImpactCrater';
    mark.position.copy(normal).multiplyScalar(bestRadius);
    mark.quaternion.setFromUnitVectors(_planetSurfaceAxis, normal);

    // A curved bowl patch keeps small meteor craters visible between the sphere's
    // base-mesh vertices. It follows the planet's curvature and has a real depressed
    // floor plus a raised rim, rather than a flat black circle painted on the surface.
    const craterRings = 9;
    const craterSegments = 48;
    const craterPositions = new Float32Array((craterRings + 1) * craterSegments * 3);
    const craterIndices: number[] = [];
    for (let ringIndex = 0; ringIndex <= craterRings; ringIndex++) {
      const t = ringIndex / craterRings;
      const ringRadius = craterRadius * t;
      const bowlProfile = Math.pow(Math.max(0, 1 - (t / 0.82) ** 2), 1.35);
      const rimProfile = Math.exp(-((t - 0.94) ** 2) / 0.018);
      const sphericalSag = -(ringRadius * ringRadius) / Math.max(1, 2 * bestRadius);
      const localDepth = sphericalSag - craterDepth * bowlProfile + craterDepth * 0.22 * rimProfile + 0.025;
      for (let segment = 0; segment < craterSegments; segment++) {
        const angle = (segment / craterSegments) * Math.PI * 2;
        const index = (ringIndex * craterSegments + segment) * 3;
        craterPositions[index] = Math.cos(angle) * ringRadius;
        craterPositions[index + 1] = Math.sin(angle) * ringRadius;
        craterPositions[index + 2] = localDepth;
      }
    }
    for (let ringIndex = 0; ringIndex < craterRings; ringIndex++) {
      for (let segment = 0; segment < craterSegments; segment++) {
        const a = ringIndex * craterSegments + segment;
        const b = ringIndex * craterSegments + (segment + 1) % craterSegments;
        const c = (ringIndex + 1) * craterSegments + segment;
        const d = (ringIndex + 1) * craterSegments + (segment + 1) % craterSegments;
        craterIndices.push(a, c, b, b, c, d);
      }
    }
    const craterGeometry = new THREE.BufferGeometry();
    craterGeometry.setAttribute('position', new THREE.BufferAttribute(craterPositions, 3));
    craterGeometry.setIndex(craterIndices);
    craterGeometry.computeVertexNormals();
    craterGeometry.computeBoundingSphere();
    const craterBowl = new THREE.Mesh(
      craterGeometry,
      new THREE.MeshStandardMaterial({
        color: '#4c4238',
        roughness: 0.99,
        metalness: 0,
        side: THREE.DoubleSide,
      })
    );
    craterBowl.renderOrder = 2;
    mark.add(craterBowl);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(craterRadius * 0.88, Math.max(0.35, craterRadius * 0.095), 7, 32),
      new THREE.MeshStandardMaterial({ color: '#77716a', roughness: 0.98, side: THREE.DoubleSide })
    );
    rim.position.z = craterRadius * 0.045;
    rim.rotation.z = (seed % 628) / 100;
    mark.add(rim);

    const ejecta = new THREE.Mesh(
      new THREE.RingGeometry(craterRadius * 1.02, craterRadius * 1.32, 32),
      new THREE.MeshStandardMaterial({
        color: '#8a8074',
        roughness: 1,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    ejecta.position.z = craterRadius * 0.015;
    mark.add(ejecta);

    const marks = (bestMesh.userData.planetImpactMarks as THREE.Group[] | undefined) ?? [];
    marks.push(mark);
    bestMesh.userData.planetImpactMarks = marks;
    bestMesh.add(mark);
    if (marks.length > 32) {
      const oldest = marks.shift();
      if (oldest) {
        oldest.parent?.remove(oldest);
        oldest.traverse((object) => {
          const mesh = object as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
          else mesh.material?.dispose();
        });
      }
    }
    return true;
  };

  const repositionHyperCosmos = (camPos: THREE.Vector3) => {
    const sx0 = Math.round(camPos.x / SECTOR_SIZE);
    const sy0 = Math.round(camPos.y / SECTOR_SIZE);
    const sz0 = Math.round(camPos.z / SECTOR_SIZE);
    const key = `${sx0},${sy0},${sz0}`;
    if (key === lastHyperSectorKey) return;
    lastHyperSectorKey = key;

    let slotIdx = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (slotIdx >= hyperSlots.length) break;
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 2) continue;

          const sx = sx0 + dx;
          const sy = sy0 + dy;
          const sz = sz0 + dz;

          const rx = (hash3(sx, sy, sz) - 0.5) * SECTOR_SIZE * 0.72;
          const ry = (hash3(sx + 13, sy, sz + 7) - 0.5) * SECTOR_SIZE * 0.65;
          const rz = (hash3(sx + 29, sy + 5, sz) - 0.5) * SECTOR_SIZE * 0.72;
          const rad = 18000 + hash3(sx + 3, sy + 19, sz + 11) * 26000;

          const slot = hyperSlots[slotIdx++];
          slot.root.position.set(sx * SECTOR_SIZE + rx, sy * SECTOR_SIZE + ry, sz * SECTOR_SIZE + rz);
          slot.root.rotation.set(
            (hash3(sx, sy + 1, sz) - 0.5) * 1.4,
            hash3(sx + 2, sy, sz) * Math.PI * 2,
            (hash3(sx, sy, sz + 4) - 0.5) * 1.1
          );
          slot.root.scale.setScalar(rad);

          const gSeed = Math.floor(hash3(sx * 7 + 1, sy * 13 + 3, sz * 17 + 5) * 999999);
          const prefix = GALAXY_PREFIXES[gSeed % GALAXY_PREFIXES.length];
          slot.anchor.id = `hg_${sx}_${sy}_${sz}`;
          slot.anchor.name = `${prefix}-${(gSeed % 899) + 100} Galaxy`;
          slot.anchor.seed = gSeed;
          slot.anchor.position.copy(slot.root.position);
          slot.anchor.radius = rad;
        }
      }
    }
  };

  const update = (
    elapsed: number,
    cameraPos: THREE.Vector3,
    landedPlanet: PlanetId,
    playerScale?: number
  ) => {
    const y = Math.max(0, cameraPos.y);
    const spaceDistance = cameraPos.length();
    const scaleState = resolveCosmicScale(playerScale ?? 1);
    const scale = THREE.MathUtils.clamp(Number.isFinite(playerScale) ? (playerScale as number) : 1, 0.15, 35);
    // Atmospheric fade is altitude-based; cosmic navigation uses full XYZ distance.
    // Once in orbit, sideways travel reaches the same hierarchy as vertical travel.
    // Smooth logarithmic altitude curve from 0m ground -> 50,000m+ space (zero hard skybox swaps!)
    const logAlt = Math.log10(1 + y / 180) / Math.log10(1 + 50000 / 180);
    const spaceFactor =
      landedPlanet !== 'earth'
        ? THREE.MathUtils.clamp(Math.pow(THREE.MathUtils.clamp(logAlt, 0, 1), 1.35), 0, 1)
        : THREE.MathUtils.clamp(Math.pow(THREE.MathUtils.clamp(logAlt, 0, 1), 1.45), 0, 1);

    group.visible = true;
    starField.position.copy(cameraPos);
    nebulaGroup.rotation.y = elapsed * 0.00018;
    nebulaGroup.rotation.x = Math.sin(elapsed * 0.00007) * 0.012;
    // Keep stars, nebulas, planets, asteroid belt, and orbital station completely OUT of
    // Earth's daytime/low-altitude sky — reveal them smoothly as you ascend into space or scale up!
    starMat.opacity = Math.max(
      THREE.MathUtils.smoothstep(y, 1200, 4800),
      landedPlanet !== 'earth' ? (THICK_AIR.has(landedPlanet) ? THREE.MathUtils.smoothstep(spaceDistance, 900, 4200) : 0.8) : 0,
      THREE.MathUtils.smoothstep(scale, 3.5, 8)
    ) * 0.94;
    starField.visible = starMat.opacity > 0.01;
    nebulaGroup.visible = landedPlanet !== 'earth'
      ? spaceFactor > 0.08 || scale > 4
      : spaceFactor > 0.25 || y > 2800 || scale > 6;

    // Only show orbital solar-system bodies when off-Earth, in high altitude / orbit, or scaled out.
    // Standing on another world, only its own sky companions show until you climb away.
    const showOrbitalSpace = (landedPlanet !== 'earth' && (y > 1500 || scale > 4)) || spaceFactor > 0.14 || y > 1200 || scale > 4;
    const showGalaxies = scaleState.showGalaxies;
    const showMultiverse = scaleState.showUniverses;

    const earthOrbitalAltitude = cameraPos.y;
    earthGlobe.visible = landedPlanet === 'earth' && earthOrbitalAltitude > 2200 && earthOrbitalAltitude < 120000 && spaceFactor > 0.035;
    earthGlobe.position.x = cameraPos.x * 0.85;
    earthGlobe.position.z = cameraPos.z * 0.85;
    earthSphere.rotation.y = elapsed * 0.015;
    earthCityLights.rotation.y = earthSphere.rotation.y;
    earthHighClouds.rotation.y = elapsed * 0.0105;
    earthHighClouds.rotation.x = Math.sin(elapsed * 0.0017) * 0.012;
    // Slight seasonal circulation modulation keeps the two cloud decks from behaving
    // like rigid concentric shells while preserving their independent rotation.
    const earthSeason = getSeasonalState(elapsed, 0.35);
    earthClouds.rotation.z = Math.sin(earthSeason.phase * Math.PI * 2) * 0.008;
    earthHighClouds.rotation.z = -Math.sin(earthSeason.phase * Math.PI * 2) * 0.005;
    (earthCityLightsMat.uniforms.uSunDirection.value as THREE.Vector3).set(
      Math.cos(-elapsed * 0.015) * 0.82,
      0.24,
      Math.sin(-elapsed * 0.015) * 0.52
    ).normalize();
    station.visible = showOrbitalSpace;
    centrifugeRing.rotation.x = elapsed * 0.35;
    station.rotation.y = elapsed * 0.032;
    asteroidBelt.visible = showOrbitalSpace;
    asteroidBelt.rotation.y = elapsed * 0.008;
    galaxiesGroup.visible = showGalaxies;
    multiverseGroup.visible = showMultiverse;

    for (const cs of rotatingCloudSpheres) {
      cs.rotation.y = elapsed * 0.024;
    }
    for (const dm of accretionDiskMats) {
      dm.uniforms.uTime.value = elapsed;
    }

    let nearPlanet: SpacePlanetInfo | null = null;
    let bestPlanetMetric = Infinity;
    for (const p of planets) {
      // The landed body's orbital mesh must not remain floating in the sky above its own surface.
      // In orbit, show the physical Sun and suppress the sky shader's sun disk.
      // On a planetary surface, use the atmospheric sun disk instead; never render both.
      p.mesh.visible =
        showOrbitalSpace &&
        landedPlanet !== p.id &&
        !(p.id === 'sun' && landedPlanet !== 'earth');
      p.mesh.rotation.y = elapsed * 0.026;
      if (showOrbitalSpace && p.mesh.visible) {
        const normalizedDistanceSq = cameraPos.distanceToSquared(p.position) / Math.max(1, p.radius * p.radius);
        // Prefer the body the player is actually closest to, not whichever overlapping
        // parent/moon happened to be last in the array.
        if (normalizedDistanceSq < 2.35 * 2.35 && normalizedDistanceSq < bestPlanetMetric) {
          bestPlanetMetric = normalizedDistanceSq;
          nearPlanet = p;
        }
      }
    }

    if (showGalaxies) {
      for (let i = 0; i < galaxyMeshes.length; i++) {
        galaxyMeshes[i].rotation.y = elapsed * (0.012 + i * 0.004);
      }
    }

    let enteredUniverse: UniverseBubbleInfo | null = null;
    if (showMultiverse) {
      for (const u of universes) {
        u.mesh.rotation.y = elapsed * 0.018 * (u.index % 2 === 0 ? 1 : -1);
        if (cameraPos.distanceToSquared(u.position) < (u.radius * 1.15) ** 2) {
          enteredUniverse = u;
        }
      }
    }

    const inHyper = scaleState.showHypercosmos;
    hyperGroup.visible = inHyper;
    if (inHyper) {
      repositionHyperCosmos(cameraPos);
      for (let i = 0; i < hyperSlots.length; i++) {
        hyperSlots[i].swirl.rotation.y = elapsed * (0.014 + (i % 5) * 0.004);
      }
    }

    let closestGalaxy: GalaxyAnchor | null = null;
    let bestGalaxyDist = Infinity;

    if (scaleState.showGalaxies || enteredUniverse !== null) {
      for (const ga of localGalaxyAnchors) {
        const dSq = cameraPos.distanceToSquared(ga.position);
        if (dSq < (ga.radius * 1.35) ** 2 && dSq < bestGalaxyDist) {
          bestGalaxyDist = dSq;
          closestGalaxy = ga;
        }
      }
      if (inHyper) {
        for (const slot of hyperSlots) {
          const dSq = cameraPos.distanceToSquared(slot.anchor.position);
          if (dSq < (slot.anchor.radius * 1.35) ** 2 && dSq < bestGalaxyDist) {
            bestGalaxyDist = dSq;
            closestGalaxy = slot.anchor;
          }
        }
      }
      if (enteredUniverse && !closestGalaxy) {
        closestGalaxy = {
          id: `uni_${enteredUniverse.index}`,
          name: `${enteredUniverse.name} Core Galaxy`,
          seed: enteredUniverse.index * 7717,
          position: enteredUniverse.position.clone(),
          radius: enteredUniverse.radius,
          accentHex: enteredUniverse.tintHex,
        };
      }
    }

    if (closestGalaxy) {
      if (!activeSystem || activeSystem.galaxyId !== closestGalaxy.id) {
        if (activeSystem) {
          activeSystemRoot.remove(activeSystem.group);
          activeSystem.dispose();
          activeSystem = null;
        }
        const built = buildProceduralStarSystem(closestGalaxy, moonTex);
        activeSystemRoot.add(built.group);
        activeSystem = {
          galaxyId: closestGalaxy.id,
          galaxyName: closestGalaxy.name,
          starSystemName: built.starSystemName,
          group: built.group,
          planets: built.planets,
          cloudSpheres: built.cloudSpheres,
          center: closestGalaxy.position.clone(),
          dispose: built.dispose,
        };
      }
    } else if (activeSystem && cameraPos.distanceToSquared(activeSystem.center) > 55000 * 55000) {
      activeSystemRoot.remove(activeSystem.group);
      activeSystem.dispose();
      activeSystem = null;
    }

    let nearProceduralPlanet: ProceduralSpacePlanetInfo | null = null;
    let bestProceduralPlanetMetric = Infinity;
    if (activeSystem) {
      for (const cs of activeSystem.cloudSpheres) {
        cs.rotation.y = elapsed * 0.025;
      }
      for (const pp of activeSystem.planets) {
        const ang = pp.spec.orbitAngle + elapsed * pp.spec.orbitSpeed;
        const lx = Math.cos(ang) * pp.spec.orbitRadius;
        const lz = Math.sin(ang) * pp.spec.orbitRadius;
        pp.mesh.position.set(lx, 0, lz);
        pp.mesh.rotation.y = elapsed * 0.036;
        pp.position.set(activeSystem.center.x + lx, activeSystem.center.y, activeSystem.center.z + lz);

        const normalizedDistanceSq = cameraPos.distanceToSquared(pp.position) / Math.max(1, pp.radius * pp.radius);
        if (normalizedDistanceSq < 2.55 * 2.55 && normalizedDistanceSq < bestProceduralPlanetMetric) {
          bestProceduralPlanetMetric = normalizedDistanceSq;
          nearProceduralPlanet = pp;
        }
      }
    }

    const cosmicLayer = Math.max(1, Math.floor(Math.max(spaceDistance, scale * 12000) / SECTOR_SIZE));
    let realm: CosmicRealm = 'city';
    if (inHyper) realm = 'hypercosmos';
    else if (showMultiverse) realm = 'multiverse';
    else if (showGalaxies) realm = 'galaxies';
    else if (showOrbitalSpace) realm = 'planets';
    else if (y >= 1800) realm = 'orbit';

    return {
      realm,
      spaceFactor,
      cosmicLayer,
      nearPlanet,
      nearProceduralPlanet,
      activeGalaxyName: activeSystem?.galaxyName ?? null,
      activeStarSystemName: activeSystem?.starSystemName ?? null,
      enteredUniverse,
    };
  };

  const dispose = () => {
    if (activeSystem) {
      activeSystemRoot.remove(activeSystem.group);
      activeSystem.dispose();
      activeSystem = null;
    }
    disposableTextures.forEach((t) => t.dispose());
    sharedBubbleGeo.dispose();
    sharedLatticeGeo.dispose();
    astGeo.dispose();
    astMat.dispose();
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== sharedBubbleGeo && m.geometry !== sharedLatticeGeo && m.geometry !== astGeo) {
        m.geometry.dispose();
      }
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else if (m.material && m.material !== astMat) (m.material as THREE.Material).dispose();
    });
  };

  return { group, planets, universes, update, damagePlanetAt, dispose };
}

/**
 * Generates an INFINITE rolling chunk-streamed walkable & flyable planetary surface when you land on
 * Mars, Europa, Saturn's Moon Titan, or Kepler-442b — ZERO concrete grid seams, sculpted formations!
 */
/** Blends the ground map with a rotated, much larger copy of itself so no repeat is visible across a plain. */
/** `neutral` takes the tan cast out of the shared regolith, so grey worlds stay grey. */
function breakUpTiling(material: THREE.MeshStandardMaterial, neutral: boolean): void {
  if (!material.map) return;
  material.customProgramCacheKey = () => `tf-planet-ground-${neutral}`;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `vec3 groundNear = texture2D( map, vMapUv ).rgb;
      vec3 groundWide = texture2D( map, mat2( 0.139, 0.073, -0.073, 0.139 ) * vMapUv ).rgb;
      vec3 groundVast = texture2D( map, mat2( 0.021, -0.017, 0.017, 0.021 ) * vMapUv ).rgb;
      float tileFade = 1.0 - smoothstep( 14.0, 90.0, length( vViewPosition ) );
      vec3 groundMean = textureLod( map, vMapUv, 8.0 ).rgb;
      diffuseColor.rgb *= mix( groundMean, groundNear, 0.25 + 0.75 * tileFade ) * ( groundWide / groundMean ) * mix( vec3( 1.0 ), groundVast / groundMean, 0.8 );
      ${neutral ? 'diffuseColor.rgb *= dot( groundMean, vec3( 0.2126, 0.7152, 0.0722 ) ) / groundMean;' : ''}`
    );
  };
}

function addPlanetTerrainEdgeSkirts(geo: THREE.BufferGeometry, halfSize: number, depth: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const colors = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!geo.index || !pos || !uv) return;
  const positions = Array.from(pos.array as ArrayLike<number>);
  const uvs = Array.from(uv.array as ArrayLike<number>);
  const colorData = colors ? Array.from(colors.array as ArrayLike<number>) : null;
  const indices = Array.from(geo.index.array as ArrayLike<number>);
  const skirtIndices: number[] = [];
  const edges: Array<{ axis: 'x' | 'z'; value: number; reverse: boolean }> = [
    { axis: 'z', value: -halfSize, reverse: false },
    { axis: 'z', value: halfSize, reverse: true },
    { axis: 'x', value: -halfSize, reverse: true },
    { axis: 'x', value: halfSize, reverse: false },
  ];
  for (const edge of edges) {
    const points: Array<{ index: number; along: number }> = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      if (Math.abs((edge.axis === 'x' ? x : z) - edge.value) < 0.01) {
        points.push({ index: i, along: edge.axis === 'x' ? z : x });
      }
    }
    points.sort((a, b) => edge.reverse ? b.along - a.along : a.along - b.along);
    const topIndices: number[] = [];
    const bottomIndices: number[] = [];
    for (const point of points) {
      const i = point.index;
      const top = positions.length / 3;
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      positions.push(x, y, z, x, y - depth, z);
      const u = uv.getX(i), v = uv.getY(i);
      uvs.push(u, v, u, v + depth * 0.016);
      if (colorData && colors) {
        const shade = 0.7;
        colorData.push(colors.getX(i), colors.getY(i), colors.getZ(i), colors.getX(i) * shade, colors.getY(i) * shade, colors.getZ(i) * shade);
      }
      topIndices.push(top);
      bottomIndices.push(top + 1);
    }
    for (let i = 0; i < topIndices.length - 1; i++) {
      const a = topIndices[i], b = topIndices[i + 1], c = bottomIndices[i], d = bottomIndices[i + 1];
      skirtIndices.push(a, b, c, b, d, c);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (colorData) geo.setAttribute('color', new THREE.Float32BufferAttribute(colorData, 3));
  geo.setIndex([...indices, ...skirtIndices]);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

/** Worlds whose air hides the stars by day. */
const THICK_AIR: ReadonlySet<string> = new Set(['mars', 'venus', 'titan', 'kepler', 'jupiter', 'saturn', 'uranus', 'neptune', 'sun', 'procedural']);

/** What really hangs in each sky: kind, radius and position relative to the visitor. */
const SKY_COMPANIONS: Partial<Record<FixedPlanetId, ReadonlyArray<readonly [string, number, number, number, number]>>> = {
  moon: [['earth', 95, 420, 640, -1900]],
  mars: [['phobos', 13, 640, 1050, -1700], ['deimos', 5, -700, 1200, -1500]],
  phobos: [['mars', 720, 300, 520, -2000]],
  deimos: [['mars', 300, 420, 800, -1900]],
  io: [['jupiter', 400, -500, 760, -1900]],
  europa: [['jupiter', 260, -560, 820, -1850]],
  ganymede: [['jupiter', 180, -500, 860, -1850]],
  callisto: [['jupiter', 110, -420, 900, -1850]],
  titan: [['saturn', 190, -700, 900, -1750]],
  enceladus: [['saturn', 420, -500, 760, -1900]],
  triton: [['neptune', 200, 460, 840, -1850]],
  charon: [['pluto', 160, -380, 860, -1850]],
};

export function createPlanetarySurface(
  planetId: FixedPlanetId,
  textures: ProceduralTextureBundle
): PlanetarySurfaceHandle {
  const group = new THREE.Group();
  group.name = `PlanetSurface_${planetId}`;
  const solarSurfaceTexture = planetId === 'sun' ? createSunSurfaceTexture() : null;

  const configs: Partial<Record<
    FixedPlanetId,
    {
      name: string;
      seed: number;
      groundColor: string;
      secondaryColor: string;
      accentColor: string;
      skyZenith: string;
      skyHorizon: string;
      fogColor: string;
      sunColor: string;
      tex: THREE.Texture;
      ridgeScale: number;
    }
  >> = {
    mars: {
      name: 'Mars · Jezero Outpost',
      seed: 401,
      groundColor: '#c98a66',
      secondaryColor: '#94604a',
      accentColor: '#d97757',
      skyZenith: '#8a6a55',
      skyHorizon: '#d9b692',
      fogColor: '#cba585',
      sunColor: '#fff0dc',
      tex: textures.planetRegolith,
      ridgeScale: 58,
    },
    europa: {
      name: 'Europa · Cryo Ice Plains',
      seed: 509,
      groundColor: '#cfe4f7',
      secondaryColor: '#7ea8cc',
      accentColor: '#38bdf8',
      skyZenith: '#020612',
      skyHorizon: '#17375e',
      fogColor: '#1a385c',
      sunColor: '#e0f2fe',
      tex: textures.mountainRock, // Seamless fractured glacial granite/ice — ZERO concrete grid lines!
      ridgeScale: 34,
    },
    titan: {
      name: 'Titan · Saturn Ring Horizon',
      seed: 617,
      groundColor: '#c9974c',
      secondaryColor: '#8c612a',
      accentColor: '#f59e0b',
      skyZenith: '#4a3110',
      skyHorizon: '#e0a952',
      fogColor: '#cf9b4a',
      sunColor: '#ffe7b3',
      tex: textures.planetRegolith,
      ridgeScale: 46,
    },
    kepler: {
      name: 'Kepler-442b · Emerald Valley',
      seed: 733,
      groundColor: '#2d7a5e',
      secondaryColor: '#486e4c',
      accentColor: '#34d399',
      skyZenith: '#0d3b4c',
      skyHorizon: '#74d9c3',
      fogColor: '#56baa8',
      sunColor: '#f0fdf4',
      tex: textures.grass,
      ridgeScale: 62,
    },
  };

  const surfacePalette: Partial<Record<FixedPlanetId, { name: string; seed: number; ground: string; secondary: string; accent: string; sky: string; horizon: string; fog: string; sun: string }>> = {
    sun: { name: 'Sun · Photosphere', seed: 901, ground: '#e85a24', secondary: '#8e281b', accent: '#ffb347', sky: '#39120b', horizon: '#d94b22', fog: '#a6381c', sun: '#fff0c2' },
    mercury: { name: 'Mercury · Caloris Basin', seed: 911, ground: '#8c8984', secondary: '#4e4b48', accent: '#c1bbb2', sky: '#080a10', horizon: '#282a30', fog: '#202127', sun: '#fff2d6' },
    venus: { name: 'Venus · Volcanic Highlands', seed: 921, ground: '#b98b58', secondary: '#765039', accent: '#e0b777', sky: '#6c3f20', horizon: '#d9a66f', fog: '#bd8856', sun: '#ffe5b8' },
    jupiter: { name: 'Jupiter · Upper Cloud Deck', seed: 931, ground: '#b78d6b', secondary: '#765344', accent: '#e6c7a1', sky: '#49352e', horizon: '#b88c70', fog: '#98745e', sun: '#ffe8c8' },
    saturn: { name: 'Saturn · Upper Cloud Deck', seed: 941, ground: '#c5a878', secondary: '#806a4c', accent: '#e8d2a7', sky: '#55432d', horizon: '#d1b17b', fog: '#a88c60', sun: '#fff0cf' },
    uranus: { name: 'Uranus · Methane Haze', seed: 951, ground: '#70b7ba', secondary: '#386e79', accent: '#a8e1dc', sky: '#173d4b', horizon: '#6ab4bb', fog: '#4e969f', sun: '#e1fbff' },
    neptune: { name: 'Neptune · Storm Belt', seed: 961, ground: '#315cae', secondary: '#182e69', accent: '#6e9de8', sky: '#08142f', horizon: '#315cae', fog: '#254b9c', sun: '#d9e8ff' },
    pluto: { name: 'Pluto · Sputnik Planitia', seed: 971, ground: '#b6a391', secondary: '#74665e', accent: '#e1d2c2', sky: '#111522', horizon: '#716d77', fog: '#57545f', sun: '#f6e7d4' },
    moon: { name: 'Earth’s Moon · Lunar Highlands', seed: 981, ground: '#a6a39e', secondary: '#55535a', accent: '#d2d0ca', sky: '#030407', horizon: '#1b1c21', fog: '#111216', sun: '#f5f0df' },
    phobos: { name: 'Phobos · Stickney Crater', seed: 991, ground: '#8b7667', secondary: '#4d4039', accent: '#b99a83', sky: '#08080a', horizon: '#26201e', fog: '#1c1715', sun: '#f4dfc8' },
    deimos: { name: 'Deimos · Dusty Regolith', seed: 1001, ground: '#9b8879', secondary: '#594b43', accent: '#c2aa95', sky: '#08080a', horizon: '#28211d', fog: '#1d1916', sun: '#f4dfc8' },
    io: { name: 'Io · Sulfur Plains', seed: 1011, ground: '#c4a63d', secondary: '#77572b', accent: '#ead66a', sky: '#281d12', horizon: '#a27a32', fog: '#785a2a', sun: '#fff0c4' },
    ganymede: { name: 'Ganymede · Grooved Ice', seed: 1021, ground: '#9a9284', secondary: '#5c6570', accent: '#d0c8b6', sky: '#070b13', horizon: '#28313d', fog: '#1c2633', sun: '#e7efff' },
    callisto: { name: 'Callisto · Ancient Crater Fields', seed: 1031, ground: '#81776d', secondary: '#49433f', accent: '#b3a495', sky: '#07080d', horizon: '#28252a', fog: '#1c1a20', sun: '#e7e0d4' },
    enceladus: { name: 'Enceladus · Ice Geyser Plains', seed: 1041, ground: '#c9d8df', secondary: '#7895a7', accent: '#f1f7fa', sky: '#071525', horizon: '#2e536d', fog: '#1f4058', sun: '#e8f7ff' },
    triton: { name: 'Triton · Nitrogen Ice', seed: 1051, ground: '#b6a49c', secondary: '#726c78', accent: '#e1d3c9', sky: '#080d1c', horizon: '#3a4159', fog: '#292f47', sun: '#f3e8df' },
    charon: { name: 'Charon · Mordor Macula', seed: 1061, ground: '#9c8c82', secondary: '#5d504b', accent: '#c6b7a9', sky: '#090a12', horizon: '#34303a', fog: '#211f28', sun: '#f1e5d9' },
  };
  const fallback = configs.mars!;
  const palette = surfacePalette[planetId];
  const cfg = configs[planetId] ?? (palette ? {
    ...fallback,
    name: palette.name,
    seed: palette.seed,
    groundColor: palette.ground,
    secondaryColor: palette.secondary,
    accentColor: palette.accent,
    skyZenith: palette.sky,
    skyHorizon: palette.horizon,
    fogColor: palette.fog,
    sunColor: palette.sun,
    tex: solarSurfaceTexture ?? textures.planetRegolith,
    ridgeScale: planetId === 'sun' ? 8 : 24,
  } : fallback);
  const sampleHeight = (x: number, z: number): number => {
    const flatCenter = THREE.MathUtils.smoothstep(Math.hypot(x, z), 78, 240);
    if (planetId === 'sun') {
      // A gently undulating plasma photosphere: granulation cells and flowing convection,
      // with no terrestrial craters, cliffs, or loose-rock terrain.
      const granules = planetFbm(x * 0.022, z * 0.022, cfg.seed + 701, 3);
      const flow = planetFbm(x * 0.006, z * 0.006, cfg.seed + 733, 2);
      return ((granules - 0.5) * 4.8 + Math.sin(x * 0.018 + flow * 4.2) * 1.1) * flatCenter;
    }
    const cont = planetFbm(x * 0.00055, z * 0.00055, cfg.seed, 3);
    const ridgeN = 1.0 - Math.abs(planetFbm(x * 0.0014 + 4.1, z * 0.0014 - 3.2, cfg.seed + 71, 3) * 2 - 1);
    const detail = planetFbm(x * 0.0055, z * 0.0055, cfg.seed + 131, 2) * 10;
    const microRelief = planetFbm(x * 0.019, z * 0.019, cfg.seed + 307, 2) * 2.4;
    const mountains = Math.pow(ridgeN, 2.2) * cfg.ridgeScale * THREE.MathUtils.smoothstep(cont, 0.36, 0.78);
    const titanWarp = planetFbm(z * 0.00072, x * 0.00042, cfg.seed + 401, 2);
    const titanDunes = Math.sin((x + (titanWarp - 0.5) * 220) * 0.0032) * 6.8;
    const iceWarp = planetFbm(x * 0.00082, z * 0.00082, cfg.seed + 503, 2);
    const iceCrackA = Math.exp(-Math.abs(Math.sin((x + (iceWarp - 0.5) * 160) * 0.00175)) * 48);
    const iceCrackB = Math.exp(-Math.abs(Math.sin((z - (iceWarp - 0.5) * 130) * 0.00195 + 0.7)) * 48);
    const iceFissures = -Math.max(iceCrackA, iceCrackB) * 3.8;
    const planetaryRelief = planetId === 'titan' ? titanDunes : planetId === 'europa' ? iceFissures : 0;
    const cellX = Math.round(x / 680);
    const cellZ = Math.round(z / 680);
    const ch = planetHash2(cellX, cellZ, cfg.seed + 211);
    let crater = 0;
    if (ch > 0.56) {
      const cx = cellX * 680 + (planetHash2(cellX, cellZ, cfg.seed + 223) - 0.5) * 260;
      const cz = cellZ * 680 + (planetHash2(cellX, cellZ, cfg.seed + 229) - 0.5) * 260;
      const crR = 85 + ch * 115;
      const d = Math.hypot(x - cx, z - cz);
      if (d < crR * 1.45) {
        const rimD = d - crR;
        const rim = Math.exp(-(rimD * rimD) / (crR * crR * 0.09)) * 24;
        const bowl = d < crR ? -Math.cos((d / crR) * Math.PI * 0.5) * 18 : 0;
        crater = rim + bowl;
      }
    }
    return ((cont - 0.38) * 44 + mountains + detail + microRelief + crater + planetaryRelief) * flatCenter;
  };

  const CHUNK_SIZE = 380;
  const STREAM_RADIUS = 3;
  const EVICT_RADIUS = 4;

  const surfaceMat = new THREE.MeshStandardMaterial({
    map: cfg.tex,
    vertexColors: true,
    roughness: planetId === 'europa' ? 0.28 : planetId === 'sun' ? 0.62 : palette ? 1 : 0.88,
    metalness: planetId === 'europa' ? 0.26 : palette ? 0 : 0.05,
    emissive: planetId === 'sun' ? '#ff5a1f' : '#000000',
    emissiveIntensity: planetId === 'sun' ? 0.72 : 0,
  });

  breakUpTiling(surfaceMat, Boolean(palette) && planetId !== 'sun');

  // Sculpted multi-part geology & alien flora (ZERO plain single cones or spheres!)
  const propGeo =
    planetId === 'europa'
      ? buildCrystalClusterGeo()
      : planetId === 'kepler'
        ? buildAlienTreeGeo()
        : buildBasaltOutcropGeo();

  const propMat = new THREE.MeshStandardMaterial({
    map: planetId === 'kepler' ? textures.foliage : textures.mountainRock,
    color: planetId === 'europa' ? '#93dcff' : planetId === 'kepler' ? '#25a87a' : palette ? cfg.groundColor : cfg.accentColor,
    roughness: planetId === 'europa' ? 0.18 : palette ? 1 : 0.82,
    metalness: planetId === 'europa' ? 0.42 : palette ? 0 : 0.08,
    emissive: planetId === 'kepler' ? '#059669' : planetId === 'europa' ? '#0284c7' : '#000000',
    emissiveIntensity: planetId === 'kepler' ? 0.26 : planetId === 'europa' ? 0.22 : 0,
  });

  if (palette) {
    propMat.customProgramCacheKey = () => 'tf-planet-rock-neutral';
    propMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= dot( texture2D( map, vMapUv ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) );');
    };
  }

  const cPrim = new THREE.Color(cfg.groundColor);
  const cSec = new THREE.Color(cfg.secondaryColor);
  const cAcc = new THREE.Color(cfg.accentColor);
  const tmpC = new THREE.Color();
  const _tmpPlanetCrack = new THREE.Color();
  const dummy = new THREE.Object3D();

  interface PlanetChunk {
    cx: number;
    cz: number;
    group: THREE.Group;
    geo: THREE.BufferGeometry;
    detailScale: number;
  }
  const chunks = new Map<string, PlanetChunk>();

  const buildChunk = (cx: number, cz: number, detailScale: number): PlanetChunk => {
    const cg = new THREE.Group();
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;

    const segments = detailScale >= 0.9 ? 36 : detailScale >= 0.65 ? 24 : 16;
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const gx = wx0 + pos.getX(i);
      const gz = wz0 + pos.getZ(i);
      const y = sampleHeight(gx, gz);
      pos.setY(i, y);
      // Continuous world-space UVs eliminate EVERY chunk boundary texture seam!
      uv.setXY(i, gx * 0.016, gz * 0.016);
      const hT = THREE.MathUtils.clamp((y + 12) / 68, 0, 1);
      tmpC.copy(cPrim).lerp(cSec, hT);
      if (y > 38) tmpC.lerp(cAcc, THREE.MathUtils.clamp((y - 38) / 42, 0, 0.45));
      if (planetId === 'europa') {
        const crack = Math.max(
          Math.exp(-Math.abs(Math.sin((gx + planetFbm(gx * 0.00082, gz * 0.00082, cfg.seed + 503, 2) * 160) * 0.00175)) * 48),
          Math.exp(-Math.abs(Math.sin((gz + planetFbm(gx * 0.00082, gz * 0.00082, cfg.seed + 503, 2) * 130) * 0.00195 + 0.7)) * 48)
        );
        tmpC.lerp(_tmpPlanetCrack.set('#527f9c'), crack * 0.72);
      } else if (planetId === 'titan') {
        const duneBand = Math.sin((gx + planetFbm(gz * 0.00072, gx * 0.00042, cfg.seed + 401, 2) * 220) * 0.0032);
        tmpC.lerp(_tmpPlanetCrack.set('#e4b56d'), Math.max(0, duneBand) * 0.22);
      }
      const grain = planetFbm(gx * 0.012, gz * 0.012, cfg.seed + 401, 2);
      tmpC.offsetHSL((grain - 0.5) * 0.025, 0, (grain - 0.5) * 0.10);
      cols[i * 3] = tmpC.r;
      cols[i * 3 + 1] = tmpC.g;
      cols[i * 3 + 2] = tmpC.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    addPlanetTerrainEdgeSkirts(geo, CHUNK_SIZE * 0.5, 28);
    const mesh = new THREE.Mesh(geo, surfaceMat);
    mesh.position.set(wx0, 0, wz0);
    mesh.receiveShadow = true;
    cg.add(mesh);

    const cRand = seededRand((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ cfg.seed) >>> 0);
    const pCount = planetId === 'sun' ? 0 : detailScale >= 0.9 ? 24 : detailScale >= 0.65 ? 15 : 8;
    const inst = new THREE.InstancedMesh(propGeo, propMat, pCount);
    let placed = 0;
    for (let i = 0; i < pCount; i++) {
      const px = wx0 + (cRand() - 0.5) * (CHUNK_SIZE - 26);
      const pz = wz0 + (cRand() - 0.5) * (CHUNK_SIZE - 26);
      if (Math.hypot(px, pz) < 82) continue;
      const py = sampleHeight(px, pz);
      const s = 0.48 + cRand() * 1.55;
      dummy.position.set(px, py - 0.6, pz);
      dummy.rotation.set((cRand() - 0.5) * 0.16, cRand() * Math.PI * 2, (cRand() - 0.5) * 0.16);
      dummy.scale.set(s, s * (0.85 + cRand() * 0.55), s);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);
      tmpC.set('#ffffff').offsetHSL((cRand() - 0.5) * 0.06, 0, (cRand() - 0.5) * 0.18);
      inst.setColorAt(placed, tmpC);
      placed++;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    cg.add(inst);

    group.add(cg);
    return { cx, cz, group: cg, geo, detailScale };
  };

  let lastCx = Number.NaN;
  let lastCz = Number.NaN;
  const syncChunks = (px: number, pz: number) => {
    const pcx = Math.round(px / CHUNK_SIZE);
    const pcz = Math.round(pz / CHUNK_SIZE);
    if (pcx === lastCx && pcz === lastCz) return;
    lastCx = pcx;
    lastCz = pcz;
    for (const [k, ch] of chunks.entries()) {
      const dx = ch.cx - pcx;
      const dz = ch.cz - pcz;
      const distSq = dx * dx + dz * dz;
      const desiredScale = distSq <= 2 ? 1 : distSq <= 8 ? 0.7 : 0.4;
      const outside = Math.abs(dx) > EVICT_RADIUS || Math.abs(dz) > EVICT_RADIUS;
      const wrongLod = Math.abs(ch.detailScale - desiredScale) > 0.1;
      if (outside || wrongLod) {
        group.remove(ch.group);
        ch.geo.dispose();
        chunks.delete(k);
      }
    }
    for (let ox = -STREAM_RADIUS; ox <= STREAM_RADIUS; ox++) {
      for (let oz = -STREAM_RADIUS; oz <= STREAM_RADIUS; oz++) {
        const cx = pcx + ox;
        const cz = pcz + oz;
        const k = `${cx},${cz}`;
        if (!chunks.has(k)) {
          const distSq = ox * ox + oz * oz;
          const detailScale = distSq <= 2 ? 1 : distSq <= 8 ? 0.7 : 0.4;
          chunks.set(k, buildChunk(cx, cz, detailScale));
        }
      }
    }
  };
  syncChunks(0, 0);

  // Explorer Outpost Dome & Radar at Landing Origin
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.12,
    metalness: 0.25,
    clearcoat: 1,
    transparent: true,
    opacity: 0.62,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: textures.metal,
    color: '#cbd5e1',
    roughness: 0.3,
    metalness: 0.85,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: cfg.accentColor,
    emissive: cfg.accentColor,
    emissiveIntensity: 1.8,
  });

  const pad = new THREE.Mesh(new THREE.CylinderGeometry(28, 32, 3, 24), metalMat);
  pad.position.set(0, 1.5, -55);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
  dome.position.set(0, 3, -55);
  const coreLight = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 12, 12), glowMat);
  coreLight.position.set(0, 9, -55);
  const airlock = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 14), metalMat);
  airlock.position.set(0, 6, -34);
  const radar = new THREE.Mesh(new THREE.ConeGeometry(4, 2.5, 16, 1, true), metalMat);
  radar.position.set(22, 14, -55);
  radar.rotation.x = Math.PI * 0.35;
  if (planetId === 'sun') {
    // A photosphere is not a place for a glass habitat and metal landing pad.
    pad.visible = false;
    dome.visible = false;
    coreLight.visible = false;
    airlock.visible = false;
    radar.visible = false;
  }
  group.add(pad, dome, coreLight, airlock, radar);

  const createdTextures: THREE.Texture[] = [];
  if (solarSurfaceTexture) createdTextures.push(solarSurfaceTexture);
  // Neighbours hang in the sky at a fixed bearing, however far you walk.
  const skyBodies = new THREE.Group();
  for (const [kind, radius, x, y, z] of SKY_COMPANIONS[planetId] ?? []) {
    const tex = createPlanetTexture(kind);
    createdTextures.push(tex);
    const body = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 28), new THREE.MeshStandardMaterial({ map: tex, roughness: 1, fog: false }));
    body.position.set(x, y, z);
    body.rotation.set(0.3, 2.1, 0.2);
    if (kind === 'phobos' || kind === 'deimos') body.scale.set(1.25, 0.85, 1);
    skyBodies.add(body);
    if (kind === 'saturn') {
      const ringTex = createPlanetaryRingTexture('#f6d899', 909);
      createdTextures.push(ringTex);
      const inner = radius * 1.33, outer = radius * 2.33, ringGeo = new THREE.RingGeometry(inner, outer, 96);
      const at = ringGeo.attributes.position, uv = ringGeo.attributes.uv;
      for (let k = 0; k < at.count; k++) uv.setXY(k, THREE.MathUtils.clamp((Math.hypot(at.getX(k), at.getY(k)) - inner) / (outer - inner), 0, 1), 0.5);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }));
      ring.position.copy(body.position);
      ring.rotation.set(Math.PI / 2 - 0.35, 0.18, 0);
      skyBodies.add(ring);
    }
  }
  group.add(skyBodies);

  applyCosmicSurfaceNormals(group);

  return {
    planetId,
    name: cfg.name,
    group,
    skyZenith: cfg.skyZenith,
    skyHorizon: cfg.skyHorizon,
    fogColor: cfg.fogColor,
    sunColor: cfg.sunColor,
    hasWater: false,
    waterLevel: -100,
    hasAliens: false,
    alienCivilizationName: null,
    getGroundHeightAt: sampleHeight,
    update: (elapsed, playerPos) => {
      radar.rotation.y = elapsed * 0.45;
      if (playerPos) {
        syncChunks(playerPos.x, playerPos.z);
        skyBodies.position.set(playerPos.x, 0, playerPos.z);
        skyBodies.visible = playerPos.y < 1500;
      }
    },
    dispose: () => {
      createdTextures.forEach((t) => t.dispose());
      for (const ch of chunks.values()) {
        group.remove(ch.group);
        ch.geo.dispose();
      }
      chunks.clear();
      propGeo.dispose();
      propMat.dispose();
      surfaceMat.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else if (m.material) (m.material as THREE.Material).dispose();
      });
    },
  };
}

/**
 * SpaceEngine-Style INFINITE Earth-Like Procedural Planetary Surface Generator!
 * - Seamless regolith / alpine rock / alien grass textures (ZERO concrete tile grid seams!)
 * - Sculpted multi-spire crystal clusters, branching alien umbrella trees, and stratified basalt rock outcrops!
 * - Animated Fresnel + Wave Alien Ocean & Lava Shader!
 * - Rare (~4.2%) Alien Civilization settlements with monoliths, bio-citadel, hovering UFOs & walking aliens!
 */
export function createProceduralPlanetarySurface(
  spec: ProceduralPlanetSpec,
  textures: ProceduralTextureBundle
): PlanetarySurfaceHandle {
  const rand = seededRand(spec.seed * 19 + 5);
  const group = new THREE.Group();
  group.name = `ProceduralPlanetSurface_${spec.id}`;

  const hasAliens = Boolean(spec.hasAliens);
  const alienCivName = spec.alienCivName ?? null;
  const rough = Math.max(18, spec.terrainRoughness);

  const sampleHeight = (x: number, z: number): number => {
    const flatZone = THREE.MathUtils.smoothstep(Math.hypot(x, z), 78, 250);
    const cont = planetFbm(x * 0.00042, z * 0.00042, spec.seed, 3);
    const ridgeBase = 1.0 - Math.abs(planetFbm(x * 0.0012 + 7.3, z * 0.0012 - 5.1, spec.seed + 53, 3) * 2 - 1);
    const ridgeH = Math.pow(ridgeBase, 2.15) * rough * 2.1 * THREE.MathUtils.smoothstep(cont, 0.42, 0.8);
    const rollH = (planetFbm(x * 0.0028, z * 0.0028, spec.seed + 109, 2) - 0.45) * rough * 0.85;

    let h = ((cont - (spec.biome === 'oceanic' ? 0.56 : 0.4)) * 54 + ridgeH + rollH) * flatZone;

    const cellX = Math.round(x / 720);
    const cellZ = Math.round(z / 720);
    const ch = planetHash2(cellX, cellZ, spec.seed + 197);
    if (ch > 1.0 - spec.craterDensity * 0.55) {
      const cx = cellX * 720 + (planetHash2(cellX, cellZ, spec.seed + 211) - 0.5) * 280;
      const cz = cellZ * 720 + (planetHash2(cellX, cellZ, spec.seed + 227) - 0.5) * 280;
      const crR = 75 + ch * 125;
      const d = Math.hypot(x - cx, z - cz);
      if (d < crR * 1.45) {
        const rimDelta = d - crR;
        const rim = Math.exp(-(rimDelta * rimDelta) / (crR * crR * 0.085)) * (16 + rough * 0.35);
        const bowl = d < crR ? -Math.cos((d / crR) * Math.PI * 0.5) * (12 + rough * 0.28) : 0;
        h += (rim + bowl) * flatZone;
      }
    }
    return h;
  };

  const CHUNK_SIZE = 380;
  const STREAM_RADIUS = 3;
  const EVICT_RADIUS = 4;

  const cPrim = new THREE.Color(spec.surfacePrimaryHex);
  const cSec = new THREE.Color(spec.surfaceSecondaryHex);
  const cAcc = new THREE.Color(spec.surfaceAccentHex);
  const cSnow = new THREE.Color('#e8f2fc');
  const cBeach = new THREE.Color('#c8b896');
  const tmpC = new THREE.Color();
  const dummy = new THREE.Object3D();

  // Seamless planetary surface textures + richer multi-scale world-space breakup (fixes white tiled ground in 194613!)
  const surfaceTex =
    spec.biome === 'terrestrial'
      ? textures.grass
      : spec.biome === 'cryo' || spec.biome === 'crystalline' || spec.biome === 'bioluminescent'
        ? textures.mountainRock
        : textures.planetRegolith;

  const terrainMat = new THREE.MeshStandardMaterial({
    map: surfaceTex,
    vertexColors: true,
    roughness: spec.biome === 'cryo' || spec.biome === 'crystalline' ? 0.34 : 0.88,
    metalness: spec.biome === 'crystalline' ? 0.32 : 0.06,
  });

  breakUpTiling(terrainMat, false);

  // Dual-archetype Alien Flora & Geology so exoplanets NEVER look like cloned identical mushrooms!
  const propGeoA =
    spec.biome === 'crystalline' || spec.biome === 'cryo'
      ? buildCrystalClusterGeo()
      : spec.biome === 'bioluminescent' || spec.biome === 'terrestrial' || spec.biome === 'oceanic'
        ? buildAlienTreeGeo()
        : buildBasaltOutcropGeo();

  const propGeoB =
    spec.biome === 'bioluminescent'
      ? buildCrystalClusterGeo()
      : spec.biome === 'volcanic'
        ? buildCrystalClusterGeo()
        : buildBasaltOutcropGeo();

  const glowingProp = spec.biome === 'crystalline' || spec.biome === 'bioluminescent' || spec.biome === 'volcanic';
  const propMatA = new THREE.MeshStandardMaterial({
    map:
      spec.biome === 'bioluminescent' || spec.biome === 'terrestrial' || spec.biome === 'oceanic'
        ? textures.foliage
        : textures.mountainRock,
    color: spec.biome === 'volcanic' ? '#3d302d' : spec.surfaceAccentHex,
    emissive: glowingProp ? spec.surfaceAccentHex : '#000000',
    emissiveIntensity:
      spec.biome === 'bioluminescent' ? 0.62 : spec.biome === 'crystalline' ? 0.44 : spec.biome === 'volcanic' ? 0.16 : 0,
    roughness: spec.biome === 'crystalline' || spec.biome === 'cryo' ? 0.22 : 0.8,
    metalness: spec.biome === 'crystalline' ? 0.45 : 0.1,
  });

  const propMatB = new THREE.MeshStandardMaterial({
    map: textures.mountainRock,
    color: spec.biome === 'bioluminescent' ? '#3b2459' : spec.biome === 'volcanic' ? '#241d1c' : spec.surfaceSecondaryHex,
    emissive: spec.biome === 'bioluminescent' ? '#a855f7' : spec.biome === 'volcanic' ? '#ea580c' : '#000000',
    emissiveIntensity: spec.biome === 'bioluminescent' ? 0.38 : spec.biome === 'volcanic' ? 0.22 : 0,
    roughness: 0.72,
    metalness: 0.18,
  });

  const alienObsidianMat = new THREE.MeshStandardMaterial({
    map: textures.metal,
    color: '#171c28',
    roughness: 0.18,
    metalness: 0.88,
  });
  const alienGlowMat = new THREE.MeshStandardMaterial({
    color: '#5eead4',
    emissive: '#2dd4bf',
    emissiveIntensity: 2.1,
    roughness: 0.2,
  });
  const alienDomeMat = new THREE.MeshPhysicalMaterial({
    color: '#a5f3fc',
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1,
    transparent: true,
    opacity: 0.54,
  });

  interface ProcPlanetChunk {
    cx: number;
    cz: number;
    group: THREE.Group;
    geometries: THREE.BufferGeometry[];
  }
  const chunks = new Map<string, ProcPlanetChunk>();
  const pendingChunks: Array<{ cx: number; cz: number; key: string; distanceSq: number }> = [];

  const disposeChunk = (chunk: ProcPlanetChunk): void => {
    group.remove(chunk.group);
    for (const geometry of chunk.geometries) geometry.dispose();
  };

  const buildChunk = (cx: number, cz: number): ProcPlanetChunk => {
    const cg = new THREE.Group();
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, 28, 28);
    const ownedGeometries: THREE.BufferGeometry[] = [geo];
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const colArr = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const gx = wx0 + pos.getX(i);
      const gz = wz0 + pos.getZ(i);
      const y = sampleHeight(gx, gz);
      pos.setY(i, y);
      // Continuous non-repeating world-space UVs with subtle diagonal scale => ZERO grid seams!
      uv.setXY(i, gx * 0.0085 + gz * 0.002, gz * 0.0085 - gx * 0.002);

      const moisture = planetFbm(gx * 0.0014 + 19.4, gz * 0.0014 - 11.2, spec.seed + 313, 3);
      const vein = planetFbm(gx * 0.0045 - 7.1, gz * 0.0045 + 3.8, spec.seed + 419, 2);
      const hT = THREE.MathUtils.clamp((y + 14) / 68, 0, 1);

      if (spec.biome === 'bioluminescent') {
        // Rich dark alien moss, violet-indigo basalt soil, and glowing turquoise spore veins (NOT flat white!)
        tmpC.set('#1a243b').lerp(cSec, THREE.MathUtils.clamp(hT * 0.65 + (1 - moisture) * 0.35, 0, 1));
        if (vein > 0.58) tmpC.lerp(cAcc, (vein - 0.58) * 1.45);
      } else if (spec.biome === 'volcanic') {
        // Stratified dark charcoal basalt & rust-ash plains with glowing sulfur/ember ridges
        tmpC.set('#282220').lerp(cPrim, THREE.MathUtils.clamp(hT * 0.72 + vein * 0.32, 0, 1));
        if (spec.hasWater && y < spec.waterLevel + 3.2) {
          tmpC.lerp(new THREE.Color('#4a1f14'), 0.65);
        }
      } else {
        tmpC.copy(cPrim).lerp(cSec, THREE.MathUtils.clamp(hT * 0.75 + (1 - moisture) * 0.35, 0, 1));
        if (spec.hasWater && y < spec.waterLevel + 3.5) {
          tmpC.lerp(cBeach, 0.58);
        } else if (y > 42) {
          tmpC.lerp(
            spec.biome === 'terrestrial' || spec.biome === 'cryo' ? cSnow : cAcc,
            THREE.MathUtils.clamp((y - 42) / 38, 0, 0.72)
          );
        }
      }
      tmpC.offsetHSL((vein - 0.5) * 0.04, 0, (vein - 0.5) * 0.16);
      colArr[i * 3] = tmpC.r;
      colArr[i * 3 + 1] = tmpC.g;
      colArr[i * 3 + 2] = tmpC.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geo.computeVertexNormals();

    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.position.set(wx0, 0, wz0);
    terrain.receiveShadow = true;
    cg.add(terrain);

    const cRand = seededRand((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ spec.seed) >>> 0);
    const propCountA = Math.round(11 + spec.floraDensity * 14);
    const propCountB = Math.round(8 + spec.floraDensity * 9);
    const instA = new THREE.InstancedMesh(propGeoA, propMatA, propCountA);
    const instB = new THREE.InstancedMesh(propGeoB, propMatB, propCountB);

    let placedA = 0;
    for (let i = 0; i < propCountA; i++) {
      const px = wx0 + (cRand() - 0.5) * (CHUNK_SIZE - 24);
      const pz = wz0 + (cRand() - 0.5) * (CHUNK_SIZE - 24);
      if (Math.hypot(px, pz) < 84) continue;
      const py = sampleHeight(px, pz);
      if (spec.hasWater && py < spec.waterLevel + 1.4) continue;
      const s = 0.52 + cRand() * 1.45;
      dummy.position.set(px, py - 0.65, pz);
      dummy.rotation.set((cRand() - 0.5) * 0.22, cRand() * Math.PI * 2, (cRand() - 0.5) * 0.22);
      dummy.scale.set(s * (0.75 + cRand() * 0.5), s * (0.75 + cRand() * 0.72), s * (0.75 + cRand() * 0.5));
      dummy.updateMatrix();
      instA.setMatrixAt(placedA, dummy.matrix);
      tmpC.set('#ffffff').offsetHSL((cRand() - 0.5) * 0.14, (cRand() - 0.5) * 0.14, (cRand() - 0.5) * 0.24);
      instA.setColorAt(placedA, tmpC);
      placedA++;
    }
    instA.count = placedA;
    instA.instanceMatrix.needsUpdate = true;
    if (instA.instanceColor) instA.instanceColor.needsUpdate = true;
    instA.computeBoundingSphere();
    cg.add(instA);

    let placedB = 0;
    for (let i = 0; i < propCountB; i++) {
      const px = wx0 + (cRand() - 0.5) * (CHUNK_SIZE - 26);
      const pz = wz0 + (cRand() - 0.5) * (CHUNK_SIZE - 26);
      if (Math.hypot(px, pz) < 86) continue;
      const py = sampleHeight(px, pz);
      if (spec.hasWater && py < spec.waterLevel + 1.4) continue;
      const s = 0.48 + cRand() * 1.35;
      dummy.position.set(px, py - 0.55, pz);
      dummy.rotation.set((cRand() - 0.5) * 0.24, cRand() * Math.PI * 2, (cRand() - 0.5) * 0.24);
      dummy.scale.set(s * (0.8 + cRand() * 0.45), s * (0.7 + cRand() * 0.85), s * (0.8 + cRand() * 0.45));
      dummy.updateMatrix();
      instB.setMatrixAt(placedB, dummy.matrix);
      tmpC.set('#ffffff').offsetHSL((cRand() - 0.5) * 0.12, 0, (cRand() - 0.5) * 0.22);
      instB.setColorAt(placedB, tmpC);
      placedB++;
    }
    instB.count = placedB;
    instB.instanceMatrix.needsUpdate = true;
    if (instB.instanceColor) instB.instanceColor.needsUpdate = true;
    instB.computeBoundingSphere();
    cg.add(instB);

    if (hasAliens && cRand() < 0.38) {
      const ax = wx0 + (cRand() - 0.5) * 160;
      const az = wz0 + (cRand() - 0.5) * 160;
      const ay = sampleHeight(ax, az);
      if (!spec.hasWater || ay > spec.waterLevel + 2.5) {
        const monolithH = 26 + cRand() * 34;
        const spireGeo = new THREE.OctahedronGeometry(5.5, 0);
        const ringGeo = new THREE.TorusGeometry(8.2, 0.55, 8, 24);
        ownedGeometries.push(spireGeo, ringGeo);
        const spire = new THREE.Mesh(spireGeo, alienObsidianMat);
        spire.scale.set(0.85, monolithH / 10, 0.85);
        spire.position.set(ax, ay + monolithH * 0.45, az);
        const ring = new THREE.Mesh(ringGeo, alienGlowMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(ax, ay + monolithH * 0.58, az);
        cg.add(spire, ring);
      }
    }

    group.add(cg);
    return { cx, cz, group: cg, geometries: ownedGeometries };
  };

  let lastCx = Number.NaN;
  let lastCz = Number.NaN;
  const syncChunks = (px: number, pz: number) => {
    const pcx = Math.round(px / CHUNK_SIZE);
    const pcz = Math.round(pz / CHUNK_SIZE);
    if (pcx === lastCx && pcz === lastCz) return;
    lastCx = pcx;
    lastCz = pcz;
    pendingChunks.length = 0;

    for (const [key, chunk] of chunks.entries()) {
      if (Math.abs(chunk.cx - pcx) > EVICT_RADIUS || Math.abs(chunk.cz - pcz) > EVICT_RADIUS) {
        disposeChunk(chunk);
        chunks.delete(key);
      }
    }

    for (let ox = -STREAM_RADIUS; ox <= STREAM_RADIUS; ox++) {
      for (let oz = -STREAM_RADIUS; oz <= STREAM_RADIUS; oz++) {
        const cx = pcx + ox;
        const cz = pcz + oz;
        const key = `${cx},${cz}`;
        if (!chunks.has(key)) {
          pendingChunks.push({ cx, cz, key, distanceSq: ox * ox + oz * oz });
        }
      }
    }
    pendingChunks.sort((a, b) => a.distanceSq - b.distanceSq);

    // Keep the player's exact landing chunk immediately available; surrounding
    // terrain is uploaded incrementally so a planet transition cannot build a
    // complete 7x7 terrain ring in one VR frame.
    const centerKey = `${pcx},${pcz}`;
    if (!chunks.has(centerKey)) {
      chunks.set(centerKey, buildChunk(pcx, pcz));
      const centerIndex = pendingChunks.findIndex((chunk) => chunk.key === centerKey);
      if (centerIndex >= 0) pendingChunks.splice(centerIndex, 1);
    }
  };

  const buildPendingChunks = (budget: number): void => {
    let built = 0;
    while (built < budget && pendingChunks.length > 0) {
      const next = pendingChunks.shift()!;
      if (!chunks.has(next.key)) {
        chunks.set(next.key, buildChunk(next.cx, next.cz));
        built++;
      }
    }
  };

  syncChunks(0, 0);

  // Animated Alien Sea / Lava Plane Shader!
  let seaMesh: THREE.Mesh | null = null;
  let seaUniforms: { uTime: { value: number } } | null = null;
  if (spec.hasWater) {
    const isLava = spec.biome === 'volcanic';
    const isBio = spec.biome === 'bioluminescent' || spec.biome === 'crystalline';
    const sea = createAlienOceanMaterial(spec.waterColorHex, spec.surfaceAccentHex, isLava, isBio);
    seaUniforms = sea.uniforms;
    seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), sea.material);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.y = spec.waterLevel;
    group.add(seaMesh);
  }

  // Explorer Landing Outpost Pad + Beacon near origin
  const metalMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#cbd5e1', roughness: 0.3, metalness: 0.85 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: spec.surfaceAccentHex,
    emissive: spec.surfaceAccentHex,
    emissiveIntensity: 2.0,
  });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(22, 26, 2.2, 20), metalMat);
  pad.position.set(0, 1.1, -55);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.75, 16, 10), metalMat);
  mast.position.set(16, 8, -55);
  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 1), beaconMat);
  orb.position.set(16, 18.5, -55);
  group.add(pad, mast, orb);

  // ==================== RARE ALIEN CIVILIZATION SETTLEMENT, PATROLLING UFOS & WALKING ALIENS ====================
  const alienUfos: Array<{ mesh: THREE.Group; radius: number; speed: number; alt: number; phase: number }> = [];
  const alienBeings: Array<{
    group: THREE.Group;
    leftLeg: THREE.Mesh;
    rightLeg: THREE.Mesh;
    leftArm: THREE.Mesh;
    rightArm: THREE.Mesh;
    baseX: number;
    baseZ: number;
    wanderR: number;
    speed: number;
    phase: number;
  }> = [];

  if (hasAliens) {
    const citX = 68;
    const citZ = -105;
    const citY = sampleHeight(citX, citZ);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(28, 34, 3.2, 8), alienObsidianMat);
    plinth.position.set(citX, citY + 1.4, citZ);
    const mainBioDome = new THREE.Mesh(new THREE.SphereGeometry(22, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), alienDomeMat);
    mainBioDome.position.set(citX, citY + 3.0, citZ);
    const energySpire = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3.8, 42, 8), alienGlowMat);
    energySpire.position.set(citX, citY + 23, citZ);
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(24, 0.9, 10, 32), alienGlowMat);
    haloRing.rotation.x = Math.PI / 2;
    haloRing.position.set(citX, citY + 14, citZ);
    group.add(plinth, mainBioDome, energySpire, haloRing);

    for (let u = 0; u < 3; u++) {
      const ufo = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(11, 14, 2.6, 22), alienObsidianMat);
      const upperDome = new THREE.Mesh(new THREE.SphereGeometry(6.2, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), alienDomeMat);
      upperDome.position.y = 1.2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(12.8, 0.72, 8, 28), alienGlowMat);
      rim.rotation.x = Math.PI / 2;
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(7.5, 28, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#5eead4',
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      beam.position.y = -15;
      ufo.add(hull, upperDome, rim, beam);
      group.add(ufo);
      alienUfos.push({
        mesh: ufo,
        radius: 130 + u * 85,
        speed: 0.18 + u * 0.07,
        alt: 58 + u * 26,
        phase: u * 2.1,
      });
    }

    const alienSkinMat = new THREE.MeshStandardMaterial({
      color: '#4fd1c5',
      roughness: 0.25,
      metalness: 0.45,
      emissive: '#0d9488',
      emissiveIntensity: 0.22,
    });
    const alienEyeMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#facc15',
      emissiveIntensity: 2.2,
    });
    for (let a = 0; a < 10; a++) {
      const being = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 1.15, 10), alienSkinMat);
      torso.position.y = 1.55;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), alienSkinMat);
      head.scale.set(0.88, 1.32, 1.02);
      head.position.set(0, 2.42, 0.04);
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), alienEyeMat);
      eyeL.scale.set(1.3, 0.75, 0.6);
      eyeL.position.set(-0.12, 2.44, 0.28);
      const eyeR = eyeL.clone();
      eyeR.position.x = 0.12;

      const legGeo = new THREE.CylinderGeometry(0.085, 0.065, 1.05, 8);
      legGeo.translate(0, -0.52, 0);
      const leftLeg = new THREE.Mesh(legGeo, alienSkinMat);
      leftLeg.position.set(-0.14, 1.05, 0);
      const rightLeg = new THREE.Mesh(legGeo, alienSkinMat);
      rightLeg.position.set(0.14, 1.05, 0);

      const armGeo = new THREE.CylinderGeometry(0.065, 0.05, 0.95, 8);
      armGeo.translate(0, -0.46, 0);
      const leftArm = new THREE.Mesh(armGeo, alienSkinMat);
      leftArm.position.set(-0.34, 1.98, 0);
      const rightArm = new THREE.Mesh(armGeo, alienSkinMat);
      rightArm.position.set(0.34, 1.98, 0);

      being.add(torso, head, eyeL, eyeR, leftLeg, rightLeg, leftArm, rightArm);
      const ang = (a / 10) * Math.PI * 2;
      const dist = 26 + rand() * 34;
      const bx = citX + Math.cos(ang) * dist;
      const bz = citZ + Math.sin(ang) * dist;
      being.position.set(bx, sampleHeight(bx, bz), bz);
      group.add(being);
      alienBeings.push({
        group: being,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        baseX: bx,
        baseZ: bz,
        wanderR: 9 + rand() * 14,
        speed: 0.28 + rand() * 0.25,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  const skyStar = new THREE.Mesh(
    new THREE.SphereGeometry(220, 20, 16),
    new THREE.MeshBasicMaterial({ color: spec.sunColorHex })
  );
  skyStar.position.set(1400, 1250, -1800);
  const starHalo = new THREE.Mesh(
    new THREE.SphereGeometry(360, 18, 14),
    createAtmosphereShaderMaterial(spec.starColorHex, 1.9, 1.1)
  );
  skyStar.add(starHalo);
  group.add(skyStar);

  const createdTextures: THREE.Texture[] = [];
  let skyRing: THREE.Mesh | null = null;
  if (spec.hasRings) {
    const skyRingTex = createPlanetaryRingTexture(spec.ringColorHex, spec.seed + 83);
    createdTextures.push(skyRingTex);
    const skyRingGeo = new THREE.RingGeometry(1850, 2550, 72);
    const pA = skyRingGeo.attributes.position as THREE.BufferAttribute;
    const uA = skyRingGeo.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < pA.count; k++) {
      const u = THREE.MathUtils.clamp((Math.hypot(pA.getX(k), pA.getY(k)) - 1850) / 700, 0, 1);
      uA.setXY(k, u, 0.5);
    }
    skyRing = new THREE.Mesh(
      skyRingGeo,
      new THREE.MeshBasicMaterial({
        map: skyRingTex,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    skyRing.rotation.set(Math.PI * 0.34, 0.4, 0.2);
    skyRing.position.set(0, -150, 0);
    group.add(skyRing);
  }

  applyCosmicSurfaceNormals(group);

  return {
    planetId: 'procedural',
    name:
      hasAliens && alienCivName
        ? `${spec.name} · ${alienCivName}`
        : `${spec.name} · ${spec.biome.charAt(0).toUpperCase() + spec.biome.slice(1)} World`,
    group,
    skyZenith: spec.skyZenithHex,
    skyHorizon: spec.skyHorizonHex,
    fogColor: spec.fogColorHex,
    sunColor: spec.sunColorHex,
    hasWater: spec.hasWater,
    waterLevel: spec.waterLevel,
    hasAliens,
    alienCivilizationName: alienCivName,
    getGroundHeightAt: sampleHeight,
    update: (elapsed, playerPos) => {
      orb.rotation.y = elapsed * 1.2;
      orb.position.y = 18.5 + Math.sin(elapsed * 2.4) * 0.8;
      if (seaUniforms) seaUniforms.uTime.value = elapsed;
      if (playerPos) {
        syncChunks(playerPos.x, playerPos.z);
        if (seaMesh) seaMesh.position.set(playerPos.x, spec.waterLevel, playerPos.z);
        skyStar.position.set(playerPos.x + 1400, 1250, playerPos.z - 1800);
        if (skyRing) skyRing.position.set(playerPos.x, -150, playerPos.z);
      }
      buildPendingChunks(2);
      for (const u of alienUfos) {
        const ang = elapsed * u.speed + u.phase;
        const ux = 68 + Math.cos(ang) * u.radius;
        const uz = -105 + Math.sin(ang) * u.radius;
        u.mesh.position.set(ux, sampleHeight(ux, uz) + u.alt + Math.sin(elapsed * 1.6 + u.phase) * 5, uz);
        u.mesh.rotation.y = elapsed * 0.9;
      }
      for (const b of alienBeings) {
        const t = elapsed * b.speed + b.phase;
        const nx = b.baseX + Math.cos(t) * b.wanderR;
        const nz = b.baseZ + Math.sin(t * 0.85) * b.wanderR;
        const dx = -Math.sin(t) * b.wanderR * b.speed;
        const dz = Math.cos(t * 0.85) * b.wanderR * b.speed * 0.85;
        b.group.position.set(nx, sampleHeight(nx, nz), nz);
        b.group.rotation.y = Math.atan2(dx, dz);
        const swing = Math.sin(elapsed * 4.5 + b.phase) * 0.42;
        b.leftLeg.rotation.x = swing;
        b.rightLeg.rotation.x = -swing;
        b.leftArm.rotation.x = -swing * 0.7;
        b.rightArm.rotation.x = swing * 0.7;
      }
    },
    dispose: () => {
      createdTextures.forEach((t) => t.dispose());
      pendingChunks.length = 0;
      for (const ch of chunks.values()) disposeChunk(ch);
      chunks.clear();
      propGeoA.dispose();
      propGeoB.dispose();
      propMatA.dispose();
      propMatB.dispose();
      terrainMat.dispose();
      alienObsidianMat.dispose();
      alienGlowMat.dispose();
      alienDomeMat.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else if (m.material) (m.material as THREE.Material).dispose();
      });
    },
  };
}

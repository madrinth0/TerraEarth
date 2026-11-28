import * as THREE from 'three';
import type {
  CosmicRealm,
  PlanetId,
  ProceduralPlanetBiome,
  ProceduralPlanetSpec,
} from '../types';
import type { ProceduralTextureBundle } from './proceduralTextures';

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
  mesh: THREE.Mesh;
}

export interface CosmicSystemHandle {
  group: THREE.Group;
  planets: SpacePlanetInfo[];
  universes: UniverseBubbleInfo[];
  update: (
    elapsed: number,
    cameraPos: THREE.Vector3,
    landedPlanet: PlanetId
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
    primary: '#8f7e68',
    secondary: '#5c4e41',
    accent: '#fbbf24',
    skyZenith: '#1c1512',
    skyHorizon: '#9e7d56',
    fog: '#876b4b',
    sun: '#fde68a',
    hasWater: false,
    waterColor: '#92400e',
  },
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
];

function createProceduralPlanetTexture(spec: ProceduralPlanetSpec): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(spec.seed * 31 + 7);

  ctx.fillStyle = spec.hasWater ? spec.waterColorHex : spec.surfacePrimaryHex;
  ctx.fillRect(0, 0, w, h);

  // Continents / geological bands / craters
  if (spec.biome === 'gas-moon' || spec.biome === 'desert') {
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = rand() > 0.5 ? spec.surfacePrimaryHex : spec.surfaceSecondaryHex;
      ctx.globalAlpha = 0.25 + rand() * 0.35;
      ctx.fillRect(0, y, w, 4 + rand() * 6);
    }
    ctx.globalAlpha = 1;
  }

  const patchCount = spec.hasWater ? 44 : 68;
  for (let i = 0; i < patchCount; i++) {
    ctx.fillStyle = i % 3 === 0 ? spec.surfaceAccentHex : i % 2 === 0 ? spec.surfacePrimaryHex : spec.surfaceSecondaryHex;
    ctx.globalAlpha = spec.hasWater ? 0.85 : 0.48;
    ctx.beginPath();
    ctx.ellipse(
      rand() * w,
      18 + rand() * (h - 36),
      14 + rand() * 52,
      8 + rand() * 28,
      rand() * Math.PI,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Polar ice caps on cool worlds
  if (spec.biome === 'terrestrial' || spec.biome === 'oceanic' || spec.biome === 'cryo') {
    ctx.fillStyle = 'rgba(235, 246, 255, 0.82)';
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 14, w, 14);
  }

  // Atmospheric cloud swirls
  if (spec.biome !== 'volcanic' && spec.biome !== 'gas-moon') {
    for (let i = 0; i < 42; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 22 + rand() * 48, 4 + rand() * 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createPlanetTexture(
  kind: 'earth' | 'mars' | 'europa' | 'kepler' | 'titan'
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(kind.length * 1013 + 19);

  if (kind === 'earth') {
    ctx.fillStyle = '#0e3b6e';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 42; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#5c8c42' : i % 3 === 1 ? '#3b6b38' : '#b89f68';
      ctx.beginPath();
      ctx.ellipse(
        rand() * w,
        32 + rand() * (h - 64),
        18 + rand() * 58,
        12 + rand() * 32,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(240, 248, 255, 0.9)';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, h - 16, w, 16);
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 24 + rand() * 48, 5 + rand() * 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'mars') {
    ctx.fillStyle = '#a8472a';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 95; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(196, 98, 56, 0.45)' : 'rgba(98, 36, 20, 0.45)';
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, 8 + rand() * 34, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(62, 22, 12, 0.72)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(110, 128);
    ctx.bezierCurveTo(180, 114, 240, 146, 330, 124);
    ctx.stroke();
    ctx.fillStyle = 'rgba(240, 232, 226, 0.85)';
    ctx.fillRect(0, 0, w, 10);
  } else if (kind === 'europa') {
    ctx.fillStyle = '#d4e5f5';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) {
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(130, 92, 68, 0.48)' : 'rgba(80, 145, 205, 0.42)';
      ctx.lineWidth = 1.5 + rand() * 2.5;
      ctx.beginPath();
      ctx.moveTo(rand() * w, rand() * h);
      ctx.lineTo(rand() * w, rand() * h);
      ctx.stroke();
    }
  } else if (kind === 'kepler') {
    ctx.fillStyle = '#0c4f59';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 48; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1ea87a' : '#2dd4bf';
      ctx.beginPath();
      ctx.ellipse(
        rand() * w,
        24 + rand() * (h - 48),
        16 + rand() * 48,
        10 + rand() * 26,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else {
    for (let y = 0; y < h; y++) {
      const band = Math.sin(y * 0.14) * 18 + Math.cos(y * 0.05) * 22;
      const r = Math.min(245, Math.max(150, 212 + band));
      const g = Math.min(220, Math.max(115, 174 + band * 0.8));
      const b = Math.min(165, Math.max(70, 110 + band * 0.5));
      ctx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
      ctx.fillRect(0, y, w, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createStarSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.65, 'rgba(180,210,255,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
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
  const innerCol = new THREE.Color(innerHex);
  const outerCol = new THREE.Color(outerHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < starCount; i++) {
    const r = Math.pow(Math.random(), 1.45) * radius;
    const armIdx = i % arms;
    const branchAngle = (armIdx / arms) * Math.PI * 2;
    const spin = r * 0.00055 * (16000 / Math.max(4000, radius));
    const scatter = (Math.random() - 0.5) * radius * 0.16 * (0.25 + r / radius);
    const scatterY = (Math.random() - 0.5) * radius * 0.08 * (1 - (r / radius) * 0.5);

    positions[i * 3] = Math.cos(branchAngle + spin) * r + scatter;
    positions[i * 3 + 1] = scatterY;
    positions[i * 3 + 2] = Math.sin(branchAngle + spin) * r + (Math.random() - 0.5) * radius * 0.14;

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

interface GalaxyAnchor {
  id: string;
  name: string;
  seed: number;
  position: THREE.Vector3;
  radius: number;
  accentHex: string;
}

/**
 * Generates a SpaceEngine-style procedural Star System (Spectral Host Star + 5–7 Orbiting
 * Landable Procedural Planets with Atmospheres, Rings & Moons) inside ANY galaxy!
 */
function buildProceduralStarSystem(
  galaxy: GalaxyAnchor
): {
  group: THREE.Group;
  starSystemName: string;
  planets: ProceduralSpacePlanetInfo[];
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
    { core: '#dbeafe', corona: '#38bdf8' }, // Blue giant
    { core: '#fffbeb', corona: '#f59e0b' }, // Solar G-type
    { core: '#ffedd5', corona: '#ea580c' }, // Orange K-type
    { core: '#fee2e2', corona: '#ef4444' }, // Red dwarf
    { core: '#f3e8ff', corona: '#c084fc' }, // Violet pulsar star
  ];
  const st = starTypes[Math.floor(rand() * starTypes.length)];
  const starRadius = Math.min(2600, Math.max(1200, galaxy.radius * 0.08));

  const starMesh = new THREE.Mesh(
    new THREE.SphereGeometry(starRadius, 24, 18),
    new THREE.MeshBasicMaterial({ color: st.core })
  );
  const corona = new THREE.Mesh(
    new THREE.SphereGeometry(starRadius * 1.45, 20, 14),
    new THREE.MeshBasicMaterial({
      color: st.corona,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  starMesh.add(corona);
  group.add(starMesh);

  const planetCount = 5 + Math.floor(rand() * 3); // 5 to 7 landable worlds!
  const planets: ProceduralSpacePlanetInfo[] = [];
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
    const hasRings = pRand() < 0.38 || biome === 'gas-moon' || biome === 'crystalline';

    const ALIEN_CIV_NAMES = [
      'Vexari Spire Collective',
      'Solari Luminous Enclave',
      'Aetheris Monolith Syndicate',
      'Xyloth Bio-Ark',
      'Kaelen Star-Weavers',
      'Zephira Quantum Citadel',
    ];
    // Very low deterministic chance (~4.2%) for a procedural exoplanet to harbor an active Alien Civilization!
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

    // Subtle orbital path guide ring
    const orbitGeo = new THREE.RingGeometry(orbitRadius - 28, orbitRadius + 28, 72);
    orbitGeo.rotateX(Math.PI / 2);
    const orbitLine = new THREE.Mesh(
      orbitGeo,
      new THREE.MeshBasicMaterial({
        color: st.corona,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    group.add(orbitLine);

    const pGroup = new THREE.Group();
    const tex = createProceduralPlanetTexture(spec);
    createdTextures.push(tex);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(pRadius, 28, 20),
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: biome === 'cryo' || biome === 'oceanic' ? 0.35 : 0.78,
        metalness: biome === 'crystalline' ? 0.45 : 0.1,
        emissive: pal.accent,
        emissiveIntensity: biome === 'volcanic' || biome === 'bioluminescent' ? 0.22 : 0.08,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(pRadius * 1.09, 22, 16),
      new THREE.MeshBasicMaterial({
        color: pal.skyHorizon,
        transparent: true,
        opacity: 0.22,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pGroup.add(body, halo);

    if (hasRings) {
      const ringGeo = new THREE.RingGeometry(pRadius * 1.35, pRadius * 2.18, 56);
      ringGeo.rotateX(Math.PI / 2 - (0.2 + pRand() * 0.35));
      const ringMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: spec.ringColorHex,
          transparent: true,
          opacity: 0.56,
          side: THREE.DoubleSide,
        })
      );
      pGroup.add(ringMesh);
    }

    // Small orbiting moon on ~50% of procedural planets
    if (pRand() < 0.55) {
      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(pRadius * 0.22, 14, 10),
        new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.85 })
      );
      moon.position.set(pRadius * 2.55, pRadius * 0.35, 0);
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

  return { group, starSystemName, planets, dispose };
}

/**
 * SpaceEngine-Style Infinite Vertical & 3D Deep-Space Procedural Cosmos:
 * - Y: 1,800 .. 9,000     -> Low Earth Orbit
 * - Y: 9,000 .. 46,000    -> Local Solar System (Sun + Mars, Europa, Titan, Kepler-442b)
 * - Y: 46,000 .. 150,000  -> Enterable Local Spiral Galaxies (fly into ANY galaxy to reveal its Star System & 5–7 landable worlds!)
 * - Y: 150,000 .. 260,000 -> Prime Multiverse Bubble Web
 * - Y: 260,000 -> INFINITY -> Infinite Procedural Hyper-Cosmos Sectors (every galaxy you fly into streams its own Star System & landable procedural planets!)
 */
export function createCosmicSystem(): CosmicSystemHandle {
  const group = new THREE.Group();
  group.name = 'InfiniteContinuousCosmos';

  const spriteTex = createStarSpriteTexture();
  const disposableTextures: THREE.Texture[] = [spriteTex];

  // 1. Camera-Following 3D Deep-Space Starfield Shell
  const starCount = 3600;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const sColor = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const rad = 45000 + Math.random() * 195000;
    starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = rad * Math.cos(phi);
    starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);

    const tint = Math.random();
    sColor.set(tint < 0.3 ? '#93c5fd' : tint < 0.7 ? '#f8fafc' : '#fde68a');
    starCol[i * 3] = sColor.r;
    starCol[i * 3 + 1] = sColor.g;
    starCol[i * 3 + 2] = sColor.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 520,
    map: spriteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  group.add(starField);

  // 2. Receding Earth Globe + Orbital Research Station
  const earthTex = createPlanetTexture('earth');
  disposableTextures.push(earthTex);
  const earthGlobe = new THREE.Group();
  const earthSphere = new THREE.Mesh(
    new THREE.SphereGeometry(2800, 36, 24),
    new THREE.MeshStandardMaterial({ map: earthTex, roughness: 0.65, metalness: 0.1 })
  );
  const earthAtmo = new THREE.Mesh(
    new THREE.SphereGeometry(2920, 32, 20),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.22,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  earthGlobe.add(earthSphere, earthAtmo);
  earthGlobe.position.set(0, -1650, 0);
  earthGlobe.visible = false;
  group.add(earthGlobe);

  const station = new THREE.Group();
  const stMetal = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3, metalness: 0.85 });
  const solarMat = new THREE.MeshStandardMaterial({
    color: '#1d4ed8',
    emissive: '#1e3a8a',
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.75,
  });
  const truss = new THREE.Mesh(new THREE.BoxGeometry(260, 12, 12), stMetal);
  const hab = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 85, 12), stMetal);
  hab.rotation.x = Math.PI / 2;
  station.add(truss, hab);
  for (const sx of [-95, -55, 55, 95]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(28, 115, 2), solarMat);
    wing.position.x = sx;
    station.add(wing);
  }
  station.position.set(620, 3800, -480);
  group.add(station);

  // Glowing Sol
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2400, 28, 20),
    new THREE.MeshBasicMaterial({ color: '#fff7d6' })
  );
  const sunCorona = new THREE.Mesh(
    new THREE.SphereGeometry(3300, 24, 16),
    new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  sunMesh.add(sunCorona);
  sunMesh.position.set(-16000, 21000, -24000);
  group.add(sunMesh);

  // 3. Four Classic Landable Planets in Solar System Zone
  const planetSpecs: Array<{
    id: FixedPlanetId;
    name: string;
    subtitle: string;
    pos: [number, number, number];
    radius: number;
    accent: string;
    rings?: boolean;
  }> = [
    { id: 'mars', name: 'Mars', subtitle: 'Red Valles Canyon & Outpost', pos: [3200, 12800, -3400], radius: 1350, accent: '#f97316' },
    { id: 'europa', name: 'Europa', subtitle: 'Cryo-Ocean Ice Spire Moon', pos: [-4600, 18200, 2800], radius: 1120, accent: '#38bdf8' },
    { id: 'titan', name: 'Saturn & Titan', subtitle: 'Golden Ringed Giant & Methane Dunes', pos: [6200, 25500, 5200], radius: 2150, accent: '#fbbf24', rings: true },
    { id: 'kepler', name: 'Kepler-442b', subtitle: 'Emerald Exoplanet Biosphere', pos: [-5800, 33500, -5400], radius: 1580, accent: '#34d399' },
  ];

  const planets: SpacePlanetInfo[] = planetSpecs.map((spec) => {
    const tex = createPlanetTexture(spec.id);
    disposableTextures.push(tex);
    const pg = new THREE.Group();
    pg.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);

    const body = new THREE.Mesh(
      new THREE.SphereGeometry(spec.radius, 32, 24),
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.72,
        metalness: 0.08,
        emissive: spec.accent,
        emissiveIntensity: 0.08,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(spec.radius * 1.07, 24, 16),
      new THREE.MeshBasicMaterial({
        color: spec.accent,
        transparent: true,
        opacity: 0.18,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pg.add(body, halo);

    if (spec.rings) {
      const ringGeo = new THREE.RingGeometry(spec.radius * 1.32, spec.radius * 2.25, 64);
      ringGeo.rotateX(Math.PI / 2 - 0.32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#e6c589',
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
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

  // 4. Local Enterable Spiral Galaxies (Y: 54,000 .. 135,000)
  const galaxiesGroup = new THREE.Group();
  const galaxyDefs = [
    { id: 'andromeda', name: 'Andromeda Prime Galaxy', seed: 101, pos: [0, 66000, -4000] as [number, number, number], rad: 22000, arms: 4, inner: '#fff3c4', outer: '#60a5fa', tilt: [0.38, 0.2, 0.1] },
    { id: 'triangulum', name: 'Triangulum Vela Galaxy', seed: 202, pos: [26000, 88000, 14000] as [number, number, number], rad: 26000, arms: 5, inner: '#fde68a', outer: '#c084fc', tilt: [-0.48, 0.4, 0.25] },
    { id: 'sombrero', name: 'Sombrero Lyra Galaxy', seed: 303, pos: [-28000, 108000, -18000] as [number, number, number], rad: 24000, arms: 3, inner: '#fed7aa', outer: '#34d399', tilt: [0.55, -0.3, -0.2] },
    { id: 'whirlpool', name: 'Whirlpool Cygnus Galaxy', seed: 404, pos: [8000, 128000, -24000] as [number, number, number], rad: 28000, arms: 4, inner: '#fef08a', outer: '#f472b6', tilt: [0.22, 0.1, 0.45] },
  ];
  const galaxyMeshes: THREE.Points[] = [];
  const localGalaxyAnchors: GalaxyAnchor[] = [];
  for (const gd of galaxyDefs) {
    const pts = createSpiralGalaxyPoints(2200, gd.rad, gd.arms, gd.inner, gd.outer, spriteTex);
    pts.position.set(gd.pos[0], gd.pos[1], gd.pos[2]);
    pts.rotation.set(gd.tilt[0], gd.tilt[1], gd.tilt[2]);
    pts.frustumCulled = false;

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(gd.rad * 0.06, 16, 12),
      new THREE.MeshBasicMaterial({
        color: gd.inner,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pts.add(core);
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
    { index: 1, name: 'Universe Prime (Alpha)', pos: [0, 185000, 0], radius: 16500, tint: '#38bdf8' },
    { index: 2, name: 'Amber Solaris Universe', pos: [38000, 205000, -22000], radius: 18000, tint: '#f59e0b' },
    { index: 3, name: 'Emerald Genesis Universe', pos: [-42000, 212000, 18000], radius: 17500, tint: '#10b981' },
    { index: 4, name: 'Violet Quantum Universe', pos: [14000, 232000, 42000], radius: 19000, tint: '#a855f7' },
    { index: 5, name: 'Crimson Hypernova Universe', pos: [-26000, 245000, -38000], radius: 17000, tint: '#f43f5e' },
  ];

  const universes: UniverseBubbleInfo[] = universeDefs.map((ud) => {
    const uMesh = new THREE.Mesh(
      new THREE.SphereGeometry(ud.radius, 28, 20),
      new THREE.MeshBasicMaterial({
        color: ud.tint,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    uMesh.position.set(ud.pos[0], ud.pos[1], ud.pos[2]);

    const lattice = new THREE.Mesh(
      new THREE.IcosahedronGeometry(ud.radius * 1.02, 2),
      new THREE.MeshBasicMaterial({
        color: ud.tint,
        wireframe: true,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const innerSwirl = createSpiralGalaxyPoints(400, ud.radius * 0.72, 3, '#ffffff', ud.tint, spriteTex);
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
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
    })
  );
  multiverseGroup.add(filamentLines);
  group.add(multiverseGroup);

  // 6. INFINITE PROCEDURAL HYPER-COSMOS POOL (Y >= 240,000 to INFINITY — every galaxy is enterable!)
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
      new THREE.MeshBasicMaterial({
        color: tint,
        transparent: true,
        opacity: i % 3 === 0 ? 0.22 : 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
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

  // 7. DYNAMIC SPACEENGINE PROCEDURAL STAR SYSTEM STREAMER (Streams live inside whichever galaxy you enter!)
  const activeSystemRoot = new THREE.Group();
  activeSystemRoot.name = 'ActiveProceduralStarSystemRoot';
  group.add(activeSystemRoot);

  let activeSystem: {
    galaxyId: string;
    galaxyName: string;
    starSystemName: string;
    group: THREE.Group;
    planets: ProceduralSpacePlanetInfo[];
    center: THREE.Vector3;
    dispose: () => void;
  } | null = null;

  let lastHyperSectorKey = '';

  const repositionHyperCosmos = (camPos: THREE.Vector3) => {
    const sx0 = Math.round(camPos.x / SECTOR_SIZE);
    const sy0 = Math.max(2, Math.round(camPos.y / SECTOR_SIZE));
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
          const sy = Math.max(2, sy0 + dy);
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
    landedPlanet: PlanetId
  ) => {
    const y = cameraPos.y;
    const spaceFactor =
      landedPlanet !== 'earth'
        ? THREE.MathUtils.clamp((y - 1200) / 1400, 0, 1)
        : THREE.MathUtils.clamp((y - 1200) / 1600, 0, 1);

    group.visible = spaceFactor > 0.02;
    starField.position.copy(cameraPos);
    starMat.opacity = spaceFactor * 0.92;

    earthGlobe.visible = landedPlanet === 'earth' && y > 1700 && y < 120000;
    earthGlobe.position.x = cameraPos.x * 0.85;
    earthGlobe.position.z = cameraPos.z * 0.85;
    earthSphere.rotation.y = elapsed * 0.015;
    station.rotation.y = elapsed * 0.04;

    let nearPlanet: SpacePlanetInfo | null = null;
    for (const p of planets) {
      p.mesh.rotation.y = elapsed * 0.03;
      const dist = cameraPos.distanceTo(p.position);
      if (dist < p.radius * 2.35) {
        nearPlanet = p;
      }
    }

    for (let i = 0; i < galaxyMeshes.length; i++) {
      galaxyMeshes[i].rotation.y = elapsed * (0.012 + i * 0.004);
    }

    let enteredUniverse: UniverseBubbleInfo | null = null;
    for (const u of universes) {
      u.mesh.rotation.y = elapsed * 0.018 * (u.index % 2 === 0 ? 1 : -1);
      if (cameraPos.distanceTo(u.position) < u.radius * 1.15) {
        enteredUniverse = u;
      }
    }

    const inHyper = y >= 220000;
    hyperGroup.visible = inHyper;
    if (inHyper) {
      repositionHyperCosmos(cameraPos);
      for (let i = 0; i < hyperSlots.length; i++) {
        hyperSlots[i].swirl.rotation.y = elapsed * (0.014 + (i % 5) * 0.004);
      }
    }

    // SpaceEngine Galaxy -> Star System Streaming!
    // Check if player entered ANY local galaxy, multiverse bubble galaxy, or infinite hyper-cosmos galaxy
    let closestGalaxy: GalaxyAnchor | null = null;
    let bestGalaxyDist = Infinity;

    if (y > 38000) {
      for (const ga of localGalaxyAnchors) {
        const d = cameraPos.distanceTo(ga.position);
        if (d < ga.radius * 1.35 && d < bestGalaxyDist) {
          bestGalaxyDist = d;
          closestGalaxy = ga;
        }
      }
      if (inHyper) {
        for (const slot of hyperSlots) {
          const d = cameraPos.distanceTo(slot.anchor.position);
          if (d < slot.anchor.radius * 1.35 && d < bestGalaxyDist) {
            bestGalaxyDist = d;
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
        const built = buildProceduralStarSystem(closestGalaxy);
        activeSystemRoot.add(built.group);
        activeSystem = {
          galaxyId: closestGalaxy.id,
          galaxyName: closestGalaxy.name,
          starSystemName: built.starSystemName,
          group: built.group,
          planets: built.planets,
          center: closestGalaxy.position.clone(),
          dispose: built.dispose,
        };
      }
    } else if (activeSystem && cameraPos.distanceTo(activeSystem.center) > 55000) {
      activeSystemRoot.remove(activeSystem.group);
      activeSystem.dispose();
      activeSystem = null;
    }

    let nearProceduralPlanet: ProceduralSpacePlanetInfo | null = null;
    if (activeSystem) {
      for (const pp of activeSystem.planets) {
        const ang = pp.spec.orbitAngle + elapsed * pp.spec.orbitSpeed;
        const lx = Math.cos(ang) * pp.spec.orbitRadius;
        const lz = Math.sin(ang) * pp.spec.orbitRadius;
        pp.mesh.position.set(lx, 0, lz);
        pp.mesh.rotation.y = elapsed * 0.04;
        pp.position.set(activeSystem.center.x + lx, activeSystem.center.y, activeSystem.center.z + lz);

        const d = cameraPos.distanceTo(pp.position);
        if (d < pp.radius * 2.55) {
          nearProceduralPlanet = pp;
        }
      }
    }

    const cosmicLayer = Math.max(1, Math.floor(y / SECTOR_SIZE));
    let realm: CosmicRealm = 'city';
    if (y >= 265000) realm = 'hypercosmos';
    else if (y >= 152000) realm = 'multiverse';
    else if (y >= 46000) realm = 'galaxies';
    else if (y >= 8800) realm = 'planets';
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
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== sharedBubbleGeo && m.geometry !== sharedLatticeGeo) {
        m.geometry.dispose();
      }
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else if (m.material) (m.material as THREE.Material).dispose();
    });
  };

  return { group, planets, universes, update, dispose };
}

// Shared fast 2D procedural noise for infinite Earth-like exoplanet terrain streaming!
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

/**
 * Generates an INFINITE rolling chunk-streamed walkable & flyable planetary surface when you land on
 * Mars, Europa, Saturn's Moon Titan, or Kepler-442b! (Zero square edges or void drop-offs!)
 */
export function createPlanetarySurface(
  planetId: FixedPlanetId,
  textures: ProceduralTextureBundle
): PlanetarySurfaceHandle {
  const group = new THREE.Group();
  group.name = `PlanetSurface_${planetId}`;

  const configs: Record<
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
  > = {
    mars: {
      name: 'Mars · Jezero Outpost',
      seed: 401,
      groundColor: '#b55233',
      secondaryColor: '#7d3924',
      accentColor: '#d97757',
      skyZenith: '#421e14',
      skyHorizon: '#d98a5b',
      fogColor: '#c47b52',
      sunColor: '#ffdcb8',
      tex: textures.sand,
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
      tex: textures.concrete,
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
      tex: textures.sand,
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

  const cfg = configs[planetId];
  const sampleHeight = (x: number, z: number): number => {
    const flatCenter = THREE.MathUtils.smoothstep(Math.hypot(x, z), 78, 240);
    const cont = planetFbm(x * 0.00055, z * 0.00055, cfg.seed, 3);
    const ridgeN = 1.0 - Math.abs(planetFbm(x * 0.0014 + 4.1, z * 0.0014 - 3.2, cfg.seed + 71, 3) * 2 - 1);
    const detail = planetFbm(x * 0.0055, z * 0.0055, cfg.seed + 131, 2) * 10;
    const mountains = Math.pow(ridgeN, 2.2) * cfg.ridgeScale * THREE.MathUtils.smoothstep(cont, 0.36, 0.78);
    // Periodic infinite procedural craters everywhere across the world!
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
    return ((cont - 0.38) * 44 + mountains + detail + crater) * flatCenter;
  };

  const CHUNK_SIZE = 380;
  const STREAM_RADIUS = 3; // 7x7 infinite rolling chunks (~2,660m diameter)
  const EVICT_RADIUS = 4;

  const surfaceMat = new THREE.MeshStandardMaterial({
    map: cfg.tex,
    vertexColors: true,
    roughness: planetId === 'europa' ? 0.28 : 0.88,
    metalness: planetId === 'europa' ? 0.32 : 0.05,
  });

  const propGeo =
    planetId === 'europa'
      ? new THREE.ConeGeometry(4.2, 24, 6)
      : planetId === 'kepler'
        ? new THREE.DodecahedronGeometry(5.8, 1)
        : new THREE.DodecahedronGeometry(4.8, 0);
  const propMat = new THREE.MeshStandardMaterial({
    color: planetId === 'europa' ? '#7dd3fc' : planetId === 'kepler' ? '#10b981' : cfg.accentColor,
    roughness: planetId === 'europa' ? 0.18 : 0.84,
    metalness: planetId === 'europa' ? 0.4 : 0.08,
    emissive: planetId === 'kepler' ? '#059669' : '#000000',
    emissiveIntensity: planetId === 'kepler' ? 0.32 : 0,
  });

  const cPrim = new THREE.Color(cfg.groundColor);
  const cSec = new THREE.Color(cfg.secondaryColor);
  const cAcc = new THREE.Color(cfg.accentColor);
  const tmpC = new THREE.Color();
  const dummy = new THREE.Object3D();

  interface PlanetChunk {
    cx: number;
    cz: number;
    group: THREE.Group;
    geo: THREE.PlaneGeometry;
  }
  const chunks = new Map<string, PlanetChunk>();

  const buildChunk = (cx: number, cz: number): PlanetChunk => {
    const cg = new THREE.Group();
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, 22, 22);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const gx = wx0 + pos.getX(i);
      const gz = wz0 + pos.getZ(i);
      const y = sampleHeight(gx, gz);
      pos.setY(i, y);
      const hT = THREE.MathUtils.clamp((y + 12) / 68, 0, 1);
      tmpC.copy(cPrim).lerp(cSec, hT);
      if (y > 38) tmpC.lerp(cAcc, THREE.MathUtils.clamp((y - 38) / 42, 0, 0.45));
      cols[i * 3] = tmpC.r;
      cols[i * 3 + 1] = tmpC.g;
      cols[i * 3 + 2] = tmpC.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, surfaceMat);
    mesh.position.set(wx0, 0, wz0);
    mesh.receiveShadow = true;
    cg.add(mesh);

    // Scatter per-chunk rocks / ice spires / alien flora
    const cRand = seededRand((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ cfg.seed) >>> 0);
    const pCount = 12;
    const inst = new THREE.InstancedMesh(propGeo, propMat, pCount);
    let placed = 0;
    for (let i = 0; i < pCount; i++) {
      const px = wx0 + (cRand() - 0.5) * (CHUNK_SIZE - 26);
      const pz = wz0 + (cRand() - 0.5) * (CHUNK_SIZE - 26);
      if (Math.hypot(px, pz) < 80) continue;
      const py = sampleHeight(px, pz);
      const s = 0.55 + cRand() * 1.45;
      dummy.position.set(px, py + (planetId === 'europa' ? 7 * s : 1.8 * s), pz);
      dummy.rotation.set((cRand() - 0.5) * 0.28, cRand() * Math.PI * 2, (cRand() - 0.5) * 0.28);
      dummy.scale.set(s, s * (planetId === 'europa' ? 1.35 : 0.85 + cRand() * 0.45), s);
      dummy.updateMatrix();
      inst.setMatrixAt(placed++, dummy.matrix);
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    cg.add(inst);

    group.add(cg);
    return { cx, cz, group: cg, geo };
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
      if (Math.abs(ch.cx - pcx) > EVICT_RADIUS || Math.abs(ch.cz - pcz) > EVICT_RADIUS) {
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
        if (!chunks.has(k)) chunks.set(k, buildChunk(cx, cz));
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
  group.add(pad, dome, coreLight, airlock, radar);

  const createdTextures: THREE.Texture[] = [];
  let skySaturn: THREE.Group | null = null;
  if (planetId === 'titan') {
    const saturnTex = createPlanetTexture('titan');
    createdTextures.push(saturnTex);
    skySaturn = new THREE.Group();
    const sBall = new THREE.Mesh(new THREE.SphereGeometry(420, 28, 20), new THREE.MeshBasicMaterial({ map: saturnTex }));
    const sRing = new THREE.Mesh(
      new THREE.RingGeometry(560, 960, 48),
      new THREE.MeshBasicMaterial({ color: '#f6d899', transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    sRing.rotation.x = Math.PI / 2 - 0.35;
    skySaturn.add(sBall, sRing);
    skySaturn.position.set(-900, 950, -1800);
    group.add(skySaturn);
  }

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
        if (skySaturn) {
          skySaturn.position.set(playerPos.x - 900, 950, playerPos.z - 1800);
        }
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
 * Streams seamless 7x7 infinite multi-biome terrain chunks (continents, mountains, valleys, craters, oceans/lava)
 * AND has a rare (~4%) chance to harbor a living Alien Civilization (monoliths, bio-domes, hovering UFOs & walking aliens)!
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

  // Continuous infinite Earth-like planetary heightfield: continents + alpine ridges + river valleys + craters!
  const sampleHeight = (x: number, z: number): number => {
    const flatZone = THREE.MathUtils.smoothstep(Math.hypot(x, z), 78, 250);
    const cont = planetFbm(x * 0.00042, z * 0.00042, spec.seed, 3);
    const ridgeBase = 1.0 - Math.abs(planetFbm(x * 0.0012 + 7.3, z * 0.0012 - 5.1, spec.seed + 53, 3) * 2 - 1);
    const ridgeH = Math.pow(ridgeBase, 2.15) * rough * 2.1 * THREE.MathUtils.smoothstep(cont, 0.42, 0.80);
    const rollH = (planetFbm(x * 0.0028, z * 0.0028, spec.seed + 109, 2) - 0.45) * rough * 0.85;

    let h = ((cont - (spec.biome === 'oceanic' ? 0.56 : 0.40)) * 54 + ridgeH + rollH) * flatZone;

    // Infinite deterministic impact craters across every sector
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
  const STREAM_RADIUS = 3; // 7x7 infinite rolling terrain (~2,660m span, zero cutoff!)
  const EVICT_RADIUS = 4;

  const cPrim = new THREE.Color(spec.surfacePrimaryHex);
  const cSec = new THREE.Color(spec.surfaceSecondaryHex);
  const cAcc = new THREE.Color(spec.surfaceAccentHex);
  const cSnow = new THREE.Color('#e8f2fc');
  const cBeach = new THREE.Color('#c8b896');
  const tmpC = new THREE.Color();
  const dummy = new THREE.Object3D();

  const surfaceTex =
    spec.biome === 'terrestrial' || spec.biome === 'bioluminescent'
      ? textures.grass
      : spec.biome === 'cryo' || spec.biome === 'crystalline'
        ? textures.concrete
        : textures.sand;

  const terrainMat = new THREE.MeshStandardMaterial({
    map: surfaceTex,
    vertexColors: true,
    roughness: spec.biome === 'cryo' || spec.biome === 'crystalline' ? 0.32 : 0.88,
    metalness: spec.biome === 'crystalline' ? 0.35 : 0.06,
  });

  // Biome-Matched Procedural Surface Props (Crystals, Alien Flora, Basalt Spires, Ice Pillars, Boulders)
  const propGeo =
    spec.biome === 'crystalline'
      ? new THREE.OctahedronGeometry(4.8, 0)
      : spec.biome === 'cryo' || spec.biome === 'volcanic'
        ? new THREE.ConeGeometry(4.0, 22, 6)
        : spec.biome === 'bioluminescent'
          ? new THREE.CylinderGeometry(4.8, 1.3, 13, 9)
          : new THREE.DodecahedronGeometry(4.8, 1);

  const glowingProp = spec.biome === 'crystalline' || spec.biome === 'bioluminescent' || spec.biome === 'volcanic';
  const propMat = new THREE.MeshStandardMaterial({
    color: spec.biome === 'volcanic' ? '#3a2d2b' : spec.surfaceAccentHex,
    emissive: glowingProp ? spec.surfaceAccentHex : '#000000',
    emissiveIntensity: spec.biome === 'bioluminescent' ? 0.85 : spec.biome === 'crystalline' ? 0.55 : spec.biome === 'volcanic' ? 0.25 : 0,
    roughness: spec.biome === 'crystalline' || spec.biome === 'cryo' ? 0.16 : 0.78,
    metalness: spec.biome === 'crystalline' ? 0.55 : 0.1,
  });

  // Optional Alien Civilization shared materials (only used if hasAliens === true)
  const alienObsidianMat = new THREE.MeshStandardMaterial({
    color: '#171c28',
    roughness: 0.16,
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
    geo: THREE.PlaneGeometry;
  }
  const chunks = new Map<string, ProcPlanetChunk>();

  const buildChunk = (cx: number, cz: number): ProcPlanetChunk => {
    const cg = new THREE.Group();
    const wx0 = cx * CHUNK_SIZE;
    const wz0 = cz * CHUNK_SIZE;

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, 22, 22);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colArr = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const gx = wx0 + pos.getX(i);
      const gz = wz0 + pos.getZ(i);
      const y = sampleHeight(gx, gz);
      pos.setY(i, y);

      // Earth-like elevation + moisture biome banding on every planet!
      const moisture = planetFbm(gx * 0.0009 + 19.4, gz * 0.0009 - 11.2, spec.seed + 313, 2);
      const hT = THREE.MathUtils.clamp((y + 14) / 68, 0, 1);
      tmpC.copy(cPrim).lerp(cSec, THREE.MathUtils.clamp(hT * 0.78 + (1 - moisture) * 0.35, 0, 1));
      if (spec.hasWater && y < spec.waterLevel + 3.8) {
        tmpC.lerp(cBeach, 0.65);
      } else if (y > 42) {
        tmpC.lerp(spec.biome === 'terrestrial' || spec.biome === 'cryo' ? cSnow : cAcc, THREE.MathUtils.clamp((y - 42) / 38, 0, 0.72));
      }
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
    const propCount = Math.round(10 + spec.floraDensity * 14);
    const inst = new THREE.InstancedMesh(propGeo, propMat, propCount);
    let placed = 0;
    for (let i = 0; i < propCount; i++) {
      const px = wx0 + (cRand() - 0.5) * (CHUNK_SIZE - 24);
      const pz = wz0 + (cRand() - 0.5) * (CHUNK_SIZE - 24);
      if (Math.hypot(px, pz) < 82) continue;
      const py = sampleHeight(px, pz);
      if (spec.hasWater && py < spec.waterLevel + 1.0) continue;
      const s = 0.5 + cRand() * 1.45;
      dummy.position.set(px, py + (spec.biome === 'cryo' || spec.biome === 'volcanic' ? 7 * s : 2.5 * s), pz);
      dummy.rotation.set((cRand() - 0.5) * 0.32, cRand() * Math.PI * 2, (cRand() - 0.5) * 0.32);
      dummy.scale.set(s, s * (spec.biome === 'crystalline' ? 2.2 : 1.15), s);
      dummy.updateMatrix();
      inst.setMatrixAt(placed++, dummy.matrix);
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    cg.add(inst);

    // Rare Alien Civilization Outposts scattered naturally across dry flat sectors!
    if (hasAliens && cRand() < 0.38) {
      const ax = wx0 + (cRand() - 0.5) * 160;
      const az = wz0 + (cRand() - 0.5) * 160;
      const ay = sampleHeight(ax, az);
      if (!spec.hasWater || ay > spec.waterLevel + 2.5) {
        const monolithH = 26 + cRand() * 34;
        const spire = new THREE.Mesh(new THREE.OctahedronGeometry(5.5, 0), alienObsidianMat);
        spire.scale.set(0.85, monolithH / 10, 0.85);
        spire.position.set(ax, ay + monolithH * 0.45, az);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(8.2, 0.55, 8, 24), alienGlowMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(ax, ay + monolithH * 0.58, az);
        cg.add(spire, ring);
      }
    }

    group.add(cg);
    return { cx, cz, group: cg, geo };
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
      if (Math.abs(ch.cx - pcx) > EVICT_RADIUS || Math.abs(ch.cz - pcz) > EVICT_RADIUS) {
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
        if (!chunks.has(k)) chunks.set(k, buildChunk(cx, cz));
      }
    }
  };
  syncChunks(0, 0);

  // Infinite Sea / Lava Plane that follows the player smoothly!
  let seaMesh: THREE.Mesh | null = null;
  if (spec.hasWater) {
    const isLava = spec.biome === 'volcanic';
    const isBio = spec.biome === 'bioluminescent' || spec.biome === 'crystalline';
    seaMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(8000, 8000),
      new THREE.MeshStandardMaterial({
        color: spec.waterColorHex,
        emissive: isLava ? '#f97316' : isBio ? spec.surfaceAccentHex : '#000000',
        emissiveIntensity: isLava ? 1.35 : isBio ? 0.35 : 0,
        roughness: isLava ? 0.4 : 0.14,
        metalness: isLava ? 0.1 : 0.65,
        transparent: !isLava,
        opacity: isLava ? 1.0 : 0.84,
      })
    );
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
    // Central Crystalline Alien Bio-Citadel near landing ridge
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

    // 3 Patrolling Hovering Alien Saucer Craft with glowing plasma rims & tractor cones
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

    // 10 Articulated Tall Iridescent Alien Explorers walking around the citadel!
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

  // Alien Sky: Host Star + Optional Giant Planetary Ring Arc following player!
  const skyStar = new THREE.Mesh(
    new THREE.SphereGeometry(220, 20, 16),
    new THREE.MeshBasicMaterial({ color: spec.sunColorHex })
  );
  skyStar.position.set(1400, 1250, -1800);
  const starHalo = new THREE.Mesh(
    new THREE.SphereGeometry(340, 16, 12),
    new THREE.MeshBasicMaterial({
      color: spec.starColorHex,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  skyStar.add(starHalo);
  group.add(skyStar);

  let skyRing: THREE.Mesh | null = null;
  if (spec.hasRings) {
    skyRing = new THREE.Mesh(
      new THREE.RingGeometry(1850, 2450, 72),
      new THREE.MeshBasicMaterial({
        color: spec.ringColorHex,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    skyRing.rotation.set(Math.PI * 0.34, 0.4, 0.2);
    skyRing.position.set(0, -150, 0);
    group.add(skyRing);
  }

  return {
    planetId: 'procedural',
    name: hasAliens && alienCivName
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
      if (playerPos) {
        syncChunks(playerPos.x, playerPos.z);
        if (seaMesh) seaMesh.position.set(playerPos.x, spec.waterLevel, playerPos.z);
        skyStar.position.set(playerPos.x + 1400, 1250, playerPos.z - 1800);
        if (skyRing) skyRing.position.set(playerPos.x, -150, playerPos.z);
      }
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
      for (const ch of chunks.values()) {
        group.remove(ch.group);
        ch.geo.dispose();
      }
      chunks.clear();
      propGeo.dispose();
      propMat.dispose();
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

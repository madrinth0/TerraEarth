import * as THREE from 'three';
import type { CityArchTheme, InteriorArchetype } from '../types';
import type { InfiniteBiomeKind } from './infiniteWorld';
import type { ProceduralTextureBundle } from './proceduralTextures';

export type InteriorStyleFamily = 'hut' | 'industrial' | 'minimalist';

export type InteriorSubStyle =
  | 'adobe-earth'
  | 'bamboo-thatch'
  | 'timber-hearth'
  | 'brick-loft'
  | 'steel-workshop'
  | 'geothermal-lab'
  | 'kyoto-zen'
  | 'nordic-gallery'
  | 'modern-monolith';

export interface GeographicInteriorContext {
  worldX: number;
  worldZ: number;
  lat: number;
  lng: number;
  biomeKind: InfiniteBiomeKind;
  biomeName: string;
  nearestCityName?: string;
  nearestCityTheme?: CityArchTheme;
  distanceToCity?: number;
}

export interface ProceduralInteriorBlueprint {
  styleFamily: InteriorStyleFamily;
  subStyle: InteriorSubStyle;
  styleDisplayName: string;
  biomeKind: InfiniteBiomeKind;
  biomeName: string;
  geoSeed: number;
  floorCount: number;
  width: number;
  depth: number;
  floorHeight: number;
  isVernacularNoBillboard: boolean;
  palette: {
    floorKey: keyof ProceduralTextureBundle;
    floorColor: string;
    floorRoughness: number;
    wallKey: keyof ProceduralTextureBundle;
    wallColor: string;
    wallRoughness: number;
    accentWallKey: keyof ProceduralTextureBundle;
    accentWallColor: string;
    ceilingKey: keyof ProceduralTextureBundle;
    ceilingColor: string;
    trimColor: string;
    lightHex: string;
    accentHex: string;
  };
  modules: {
    seating: string;
    table: string;
    focal: string;
    storage: string;
    kitchenOrWork: string;
    upperZone: string;
    decor: string;
    botanical: string;
  };
}

function geoRand(seed: number): () => number {
  let a = (seed | 0) ^ 0x85ebca6b;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function coordHash(wx: number, wz: number, salt: number): number {
  const gx = Math.round(wx / 10);
  const gz = Math.round(wz / 10);
  let h = (Math.imul(gx, 374761393) ^ Math.imul(gz, 668265263) ^ Math.imul(salt, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Resolves a complete Procedural Interior Blueprint (Hut, Industrial, Minimalist + regional sub-variants
 * and modular furniture selections) purely from the current geographic coordinates and biome metadata.
 */
export function resolveProceduralInteriorBlueprint(
  type: InteriorArchetype,
  seed: number,
  geo?: GeographicInteriorContext,
  customLabel?: string
): ProceduralInteriorBlueprint {
  const biomeKind: InfiniteBiomeKind = geo?.biomeKind ?? 'suburbs';
  const biomeName = geo?.biomeName ?? 'Metro Suburbs & Parks';
  const wx = geo?.worldX ?? seed * 37;
  const wz = geo?.worldZ ?? seed * 53;
  const distCity = geo?.distanceToCity ?? 9999;
  const cityTheme = geo?.nearestCityTheme;
  const labelLow = (customLabel ?? '').toLowerCase();

  const geoSeed = coordHash(wx, wz, seed + type.length * 131);
  const rand = geoRand(geoSeed);

  // 1. Determine Style Family ('hut' | 'industrial' | 'minimalist') from Geographic Biome Metadata & Coordinates
  let styleFamily: InteriorStyleFamily;
  let subStyle: InteriorSubStyle;

  const isAridBiome =
    biomeKind === 'desert' ||
    biomeKind === 'savanna' ||
    biomeKind === 'badlands-mesa' ||
    biomeKind === 'canyon';
  const isTropicalBiome =
    biomeKind === 'rainforest' || biomeKind === 'coral-atoll' || biomeKind === 'ocean';
  const isTimberWilderness =
    biomeKind === 'forest' ||
    biomeKind === 'redwood-forest' ||
    biomeKind === 'mountains' ||
    biomeKind === 'alpine-meadow' ||
    biomeKind === 'tundra' ||
    biomeKind === 'farmland';

  const labelForcesHut =
    labelLow.includes('hut') ||
    labelLow.includes('nomad') ||
    labelLow.includes('adobe') ||
    labelLow.includes('oasis') ||
    labelLow.includes('cabin') ||
    labelLow.includes('shack') ||
    labelLow.includes('bamboo');

  const labelForcesIndustrial =
    labelLow.includes('factory') ||
    labelLow.includes('warehouse') ||
    labelLow.includes('workshop') ||
    labelLow.includes('loft') ||
    labelLow.includes('geothermal') ||
    labelLow.includes('power');

  const labelForcesMinimalist =
    labelLow.includes('zen') ||
    labelLow.includes('gallery') ||
    labelLow.includes('studio') ||
    labelLow.includes('penthouse') ||
    labelLow.includes('modern');

  const inUrbanCore = distCity < 1150;

  if (labelForcesHut) {
    styleFamily = 'hut';
    subStyle = isTropicalBiome ? 'bamboo-thatch' : isTimberWilderness ? 'timber-hearth' : 'adobe-earth';
  } else if (labelForcesIndustrial) {
    styleFamily = 'industrial';
    subStyle = biomeKind === 'volcanic' ? 'geothermal-lab' : rand() < 0.55 ? 'brick-loft' : 'steel-workshop';
  } else if (labelForcesMinimalist) {
    styleFamily = 'minimalist';
    subStyle = biomeKind === 'cherry-blossom' ? 'kyoto-zen' : rand() < 0.5 ? 'nordic-gallery' : 'modern-monolith';
  } else if (isAridBiome && (!inUrbanCore || cityTheme !== 'desert-modern')) {
    // Desert, savanna, badlands & canyon settlements outside modern Dubai-style skyscrapers -> Adobe Earth Hut!
    styleFamily = 'hut';
    subStyle = 'adobe-earth';
  } else if (isTropicalBiome && !inUrbanCore) {
    // Remote rainforest & coral atoll islands -> Bamboo & Palm Thatch Hut!
    styleFamily = 'hut';
    subStyle = 'bamboo-thatch';
  } else if (isTimberWilderness && (!inUrbanCore || type === 'chalet' || type === 'barn')) {
    // Remote forest, redwood, alpine, tundra & farmland -> Timber Hearth Hut!
    styleFamily = 'hut';
    subStyle = 'timber-hearth';
  } else if (biomeKind === 'volcanic') {
    // Volcanic highlands alternate between geothermal industrial outposts and basalt-stone timber huts
    if (rand() < 0.65 || type === 'office' || type === 'observatory' || type === 'shop') {
      styleFamily = 'industrial';
      subStyle = 'geothermal-lab';
    } else {
      styleFamily = 'hut';
      subStyle = 'timber-hearth';
    }
  } else if (biomeKind === 'cherry-blossom') {
    styleFamily = 'minimalist';
    subStyle = 'kyoto-zen';
  } else if (biomeKind === 'mediterranean') {
    styleFamily = rand() < 0.72 ? 'minimalist' : 'hut';
    subStyle = styleFamily === 'minimalist' ? 'nordic-gallery' : 'adobe-earth';
  } else {
    // Urban / Megacity / Suburbs — Coordinate-driven zoning mixes Industrial Lofts & Minimalist Studios
    // biased by city architectural theme + building archetype!
    const coordZoneNoise = ((Math.sin(wx * 0.0042 + wz * 0.0031) + Math.cos(wx * 0.0021 - wz * 0.0048)) * 0.25 + 0.5);
    const industrialBias =
      cityTheme === 'european-heritage' || cityTheme === 'nordic-harbor'
        ? 0.58
        : cityTheme === 'asian-neon' || cityTheme === 'glass-metropolis' || cityTheme === 'desert-modern'
          ? 0.34
          : 0.46;
    const typeBoost = type === 'office' || type === 'shop' ? 0.12 : type === 'penthouse' ? -0.22 : 0;

    if (coordZoneNoise < industrialBias + typeBoost) {
      styleFamily = 'industrial';
      subStyle = rand() < 0.56 ? 'brick-loft' : 'steel-workshop';
    } else {
      styleFamily = 'minimalist';
      subStyle =
        cityTheme === 'asian-neon'
          ? 'kyoto-zen'
          : cityTheme === 'nordic-harbor' || cityTheme === 'european-heritage'
            ? 'nordic-gallery'
            : 'modern-monolith';
    }
  }

  // 2. Style Display Name, Proportions & Surface Material Palette
  const styleDisplayMap: Record<InteriorSubStyle, string> = {
    'adobe-earth': 'Adobe Earth Hut',
    'bamboo-thatch': 'Bamboo Thatch Hut',
    'timber-hearth': 'Timber Hearth Hut',
    'brick-loft': 'Industrial Brick Loft',
    'steel-workshop': 'Industrial Steel Workshop',
    'geothermal-lab': 'Industrial Geothermal Station',
    'kyoto-zen': 'Minimalist Kyoto Zen',
    'nordic-gallery': 'Minimalist Nordic Studio',
    'modern-monolith': 'Minimalist Architectural Monolith',
  };

  const isHut = styleFamily === 'hut';
  const floorCount = isHut
    ? 1
    : type === 'office' || (type === 'penthouse' && rand() > 0.45)
      ? 3
      : 2;

  const width = isHut ? 12.0 + Math.round(rand() * 2) * 0.5 : 16.5 + Math.round(rand() * 6) * 0.5;
  const depth = isHut ? 11.0 + Math.round(rand() * 2) * 0.5 : 14.5 + Math.round(rand() * 6) * 0.5;
  const floorHeight = isHut ? 3.65 : styleFamily === 'industrial' ? 4.45 : 4.15;

  let palette: ProceduralInteriorBlueprint['palette'];
  if (subStyle === 'adobe-earth') {
    palette = {
      floorKey: 'sand',
      floorColor: '#c8a675',
      floorRoughness: 0.95,
      wallKey: 'sandstone',
      wallColor: '#c69769',
      wallRoughness: 0.94,
      accentWallKey: 'sandstone',
      accentWallColor: '#b07e52',
      ceilingKey: 'hay',
      ceilingColor: '#9c7a48',
      trimColor: '#5c3c24',
      lightHex: '#ffbe6b',
      accentHex: '#f59e0b',
    };
  } else if (subStyle === 'bamboo-thatch') {
    palette = {
      floorKey: 'woodFloor',
      floorColor: '#c7a472',
      floorRoughness: 0.82,
      wallKey: 'hay',
      wallColor: '#b99764',
      wallRoughness: 0.92,
      accentWallKey: 'bark',
      accentWallColor: '#7a5937',
      ceilingKey: 'hay',
      ceilingColor: '#8d6e3f',
      trimColor: '#4e3722',
      lightHex: '#ffd08a',
      accentHex: '#10b981',
    };
  } else if (subStyle === 'timber-hearth') {
    palette = {
      floorKey: 'woodFloor',
      floorColor: '#9a7450',
      floorRoughness: 0.78,
      wallKey: 'bark',
      wallColor: '#764f32',
      wallRoughness: 0.88,
      accentWallKey: 'mountainRock',
      accentWallColor: '#736c66',
      ceilingKey: 'woodFloor',
      ceilingColor: '#593d28',
      trimColor: '#3b2617',
      lightHex: '#ffbb6e',
      accentHex: '#ea580c',
    };
  } else if (subStyle === 'brick-loft') {
    palette = {
      floorKey: 'concrete',
      floorColor: '#8c949e',
      floorRoughness: 0.58,
      wallKey: 'brick',
      wallColor: '#c27b64',
      wallRoughness: 0.84,
      accentWallKey: 'corrugatedMetal',
      accentWallColor: '#334155',
      ceilingKey: 'concrete',
      ceilingColor: '#242b35',
      trimColor: '#1f2937',
      lightHex: '#ffdca8',
      accentHex: '#f97316',
    };
  } else if (subStyle === 'steel-workshop') {
    palette = {
      floorKey: 'concrete',
      floorColor: '#7a838e',
      floorRoughness: 0.52,
      wallKey: 'corrugatedMetal',
      wallColor: '#94a3b8',
      wallRoughness: 0.52,
      accentWallKey: 'brick',
      accentWallColor: '#9a5846',
      ceilingKey: 'corrugatedMetal',
      ceilingColor: '#1e293b',
      trimColor: '#0f172a',
      lightHex: '#e2f1ff',
      accentHex: '#eab308',
    };
  } else if (subStyle === 'geothermal-lab') {
    palette = {
      floorKey: 'asphalt',
      floorColor: '#475569',
      floorRoughness: 0.62,
      wallKey: 'corrugatedMetal',
      wallColor: '#64748b',
      wallRoughness: 0.45,
      accentWallKey: 'concrete',
      accentWallColor: '#1e293b',
      ceilingKey: 'corrugatedMetal',
      ceilingColor: '#111827',
      trimColor: '#0f172a',
      lightHex: '#d8f3ff',
      accentHex: '#22d3ee',
    };
  } else if (subStyle === 'kyoto-zen') {
    palette = {
      floorKey: 'woodFloor',
      floorColor: '#e4cc9f',
      floorRoughness: 0.58,
      wallKey: 'stuccoWall',
      wallColor: '#f0ebe1',
      wallRoughness: 0.84,
      accentWallKey: 'woodFloor',
      accentWallColor: '#b99364',
      ceilingKey: 'woodFloor',
      ceilingColor: '#d9be90',
      trimColor: '#4d3826',
      lightHex: '#fff5e0',
      accentHex: '#84cc16',
    };
  } else if (subStyle === 'nordic-gallery') {
    palette = {
      floorKey: 'woodFloor',
      floorColor: '#ebe0cc',
      floorRoughness: 0.52,
      wallKey: 'stuccoWall',
      wallColor: '#f5f6f8',
      wallRoughness: 0.82,
      accentWallKey: 'stuccoWall',
      accentWallColor: '#dce3eb',
      ceilingKey: 'stuccoWall',
      ceilingColor: '#eef1f5',
      trimColor: '#6f5c49',
      lightHex: '#fffaf0',
      accentHex: '#38bdf8',
    };
  } else {
    // modern-monolith
    palette = {
      floorKey: 'tileFloor',
      floorColor: '#e5e3de',
      floorRoughness: 0.36,
      wallKey: 'concrete',
      wallColor: '#eceae5',
      wallRoughness: 0.78,
      accentWallKey: 'concrete',
      accentWallColor: '#374151',
      ceilingKey: 'stuccoWall',
      ceilingColor: '#e5e7eb',
      trimColor: '#1f2937',
      lightHex: '#fff8ee',
      accentHex: '#f59e0b',
    };
  }

  // 3. Coordinate-Seeded Modular Furniture Selections (NEVER a static room preset!)
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
  const modules: ProceduralInteriorBlueprint['modules'] =
    styleFamily === 'hut'
      ? {
          seating: subStyle === 'bamboo-thatch' ? pick(['hammock-woven', 'rattan-floor-mats']) : subStyle === 'timber-hearth' ? pick(['log-bench', 'pelt-stools']) : pick(['majlis-cushions', 'low-woven-bench']),
          table: subStyle === 'bamboo-thatch' ? 'driftwood-table' : subStyle === 'timber-hearth' ? 'hewn-timber-trestle' : 'brass-tea-tray',
          focal: subStyle === 'bamboo-thatch' ? 'bamboo-tea-hearth' : subStyle === 'timber-hearth' ? 'masonry-hearth' : 'stone-fire-kettle',
          storage: subStyle === 'bamboo-thatch' ? 'woven-baskets-crates' : subStyle === 'timber-hearth' ? 'timber-cupboard' : 'amphorae-spice-sacks',
          kitchenOrWork: type === 'cafe' || type === 'shop' ? 'vernacular-market-counter' : 'hearth-prep-station',
          upperZone: subStyle === 'bamboo-thatch' ? 'bamboo-daybed' : subStyle === 'timber-hearth' ? 'fur-timber-bunk' : 'woven-rope-cot',
          decor: subStyle === 'bamboo-thatch' ? 'shells-and-gourds' : subStyle === 'timber-hearth' ? 'lanterns-and-pelts' : 'oud-and-niches',
          botanical: subStyle === 'bamboo-thatch' ? 'monstera-ferns' : subStyle === 'timber-hearth' ? 'firewood-pine' : 'dried-palms-herbs',
        }
      : styleFamily === 'industrial'
        ? {
            seating: pick(['chesterfield-leather', 'riveted-sectional']),
            table: pick(['pallet-coffee-table', 'riveted-steel-table']),
            focal: subStyle === 'geothermal-lab' ? 'geothermal-manifold' : pick(['factory-workbench', 'exposed-gear-hearth']),
            storage: pick(['red-tool-chest-pegboard', 'pipe-shelving-crates']),
            kitchenOrWork: type === 'cafe' || type === 'shop' ? 'industrial-espresso-bar' : 'steel-galley-kitchen',
            upperZone: pick(['mezzanine-drafting-loft', 'pipe-bed-vinyl-studio']),
            decor: 'exposed-conduit-gears',
            botanical: 'galvanized-planters',
          }
        : {
            seating: subStyle === 'kyoto-zen' ? 'tatami-floor-seating' : pick(['boucle-low-sofa', 'cantilever-lounge']),
            table: subStyle === 'kyoto-zen' ? 'chabudai-low-table' : pick(['travertine-plinth', 'cantilever-oak-table']),
            focal: subStyle === 'kyoto-zen' ? 'bonsai-tokonoma' : pick(['monolith-media-wall', 'sculptural-ikebana']),
            storage: pick(['floating-gallery-shelves', 'slatted-oak-console']),
            kitchenOrWork: type === 'cafe' || type === 'shop' ? 'minimal-pour-over-bar' : 'waterfall-stone-island',
            upperZone: subStyle === 'kyoto-zen' ? 'zen-futon-tatami' : 'minimalist-platform-bed',
            decor: subStyle === 'kyoto-zen' ? 'shoji-light-screens' : 'abstract-monolith-art',
            botanical: 'sculptural-olive-bonsai',
          };

  return {
    styleFamily,
    subStyle,
    styleDisplayName: styleDisplayMap[subStyle],
    biomeKind,
    biomeName,
    geoSeed,
    floorCount,
    width,
    depth,
    floorHeight,
    isVernacularNoBillboard: isHut,
    palette,
    modules,
  };
}

export interface ProceduralStyleBuildHooks {
  group: THREE.Group;
  textures: ProceduralTextureBundle;
  blueprint: ProceduralInteriorBlueprint;
  type: InteriorArchetype;
  W: number;
  D: number;
  FH: number;
  totalH: number;
  floorCount: number;
  f2Y: number;
  f3Y: number;
  stairSide: 1 | -1;
  mainCenterX: number;
  mainSpanW: number;
  darkWoodMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  disposableTextures: THREE.Texture[];
  flickeringLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }>;
  rotatingMeshes: Array<{ obj: THREE.Object3D; speed: number }>;
  spawnNpc: (
    x: number,
    y: number,
    z: number,
    rotY: number,
    seated: boolean,
    role: 'wave' | 'talk' | 'read' | 'type' | 'workout',
    shirtOverride?: string
  ) => void;
  makeArtworkTexture: (seed: number, style: 'painting' | 'hieroglyph' | 'blueprint' | 'cinema') => THREE.CanvasTexture;
}

/**
 * Adds style-specific ceiling & wall architectural features (timber vigas, bamboo rafters,
 * industrial steel I-beams + spiral HVAC ducts, or minimalist slatted timber walls + recessed LED coves).
 */
export function buildStyleArchitecturalDetails(hooks: ProceduralStyleBuildHooks): void {
  const { group, textures, blueprint, W, D, FH, totalH, floorCount, stairSide, mainCenterX, darkWoodMat, metalMat } = hooks;

  if (blueprint.styleFamily === 'hut') {
    const beamMat = new THREE.MeshStandardMaterial({
      map: blueprint.subStyle === 'bamboo-thatch' ? textures.hay : textures.bark,
      color: blueprint.subStyle === 'bamboo-thatch' ? '#9e7c44' : '#5c3c24',
      roughness: 0.92,
    });
    const spacing = blueprint.subStyle === 'bamboo-thatch' ? 1.65 : 2.15;
    for (let bz = -D * 0.4; bz <= D * 0.4; bz += spacing) {
      const r = blueprint.subStyle === 'bamboo-thatch' ? 0.08 : 0.14;
      const viga = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.12, W - 0.3, 8), beamMat);
      viga.rotation.z = Math.PI / 2;
      viga.position.set(0, totalH - 0.16, bz);
      group.add(viga);
    }
    // Corner timber structural support posts
    for (const px of [-W / 2 + 0.35, W / 2 - 0.35]) {
      for (const pz of [-D / 2 + 0.35, D / 2 - 0.35]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, totalH, 8), beamMat);
        post.position.set(px, totalH * 0.5, pz);
        group.add(post);
      }
    }
  } else if (blueprint.styleFamily === 'industrial') {
    // Exposed black-iron I-beam ceiling trusses + galvanized spiral HVAC ductwork + wall conduit pipes!
    const ironTrussMat = new THREE.MeshStandardMaterial({
      map: textures.metal,
      color: '#1e293b',
      roughness: 0.46,
      metalness: 0.82,
    });
    const ductMat = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      color: '#b8c4d0',
      roughness: 0.34,
      metalness: 0.86,
    });

    for (let fi = 0; fi < floorCount; fi++) {
      const ceilY = (fi + 1) * FH;
      for (let bz = -D * 0.36; bz <= D * 0.36; bz += 3.2) {
        const iBeam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.6, 0.28, 0.2), ironTrussMat);
        iBeam.position.set(0, ceilY - 0.24, bz);
        const flange = new THREE.Mesh(new THREE.BoxGeometry(W - 0.6, 0.05, 0.36), ironTrussMat);
        flange.position.set(0, ceilY - 0.37, bz);
        group.add(iBeam, flange);
      }
      // Cylindrical HVAC trunk duct running along Z
      const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, D - 1.4, 12), ductMat);
      duct.rotation.x = Math.PI / 2;
      duct.position.set(mainCenterX - 2.6, ceilY - 0.48, 0);
      group.add(duct);
      // Duct suspension straps
      for (const sz of [-D * 0.3, 0, D * 0.3]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.03, 6, 12), ironTrussMat);
        ring.position.set(mainCenterX - 2.6, ceilY - 0.48, sz);
        group.add(ring);
      }
    }
    // Exposed vertical iron conduit pipes & junction boxes on back wall
    for (const cx of [mainCenterX - 4.2, mainCenterX + 3.8]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, totalH - 0.4, 8), ironTrussMat);
      pipe.position.set(cx, totalH * 0.5, -D / 2 + 0.24);
      const jBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.16), metalMat);
      jBox.position.set(cx, 1.55, -D / 2 + 0.26);
      group.add(pipe, jBox);
    }
  } else {
    // Minimalist: Warm vertical timber acoustic slat feature wall + recessed warm architectural LED cove strips!
    const slatMat = new THREE.MeshStandardMaterial({
      map: textures.woodFloor,
      color: blueprint.subStyle === 'kyoto-zen' ? '#d4b282' : '#b8956a',
      roughness: 0.54,
    });
    const coveMat = new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fef3c7',
      emissiveIntensity: 1.45,
      roughness: 0.2,
    });

    // Slatted acoustic feature panel along the solid back wall
    const slatCount = 18;
    const slatSpan = Math.min(7.8, W * 0.46);
    for (let i = 0; i < slatCount; i++) {
      const sx = mainCenterX - slatSpan * 0.5 + (i / (slatCount - 1)) * slatSpan;
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.11, FH - 0.3, 0.09), slatMat);
      slat.position.set(sx, FH * 0.5, -D / 2 + 0.24);
      group.add(slat);
    }
    // Recessed perimeter linear LED coves on each floor
    for (let fi = 0; fi < floorCount; fi++) {
      const coveY = (fi + 1) * FH - 0.14;
      const coveBack = new THREE.Mesh(new THREE.BoxGeometry(W - 1.4, 0.07, 0.09), coveMat);
      coveBack.position.set(0, coveY, -D / 2 + 0.35);
      const coveSide = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, D - 1.4), coveMat);
      coveSide.position.set(-stairSide * (W / 2 - 0.38), coveY, 0);
      group.add(coveBack, coveSide);
    }
    // Minimalist matte-black slender ceiling light rings
    for (let fi = 0; fi < floorCount; fi++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 8, 28), coveMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(mainCenterX, (fi + 1) * FH - 0.52, -0.5);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 6), darkWoodMat);
      rod.position.set(mainCenterX, (fi + 1) * FH - 0.26, -0.5);
      group.add(ring, rod);
    }
  }
}

/**
 * Populates the entire interior with rich, modular, coordinate- & biome-selected furniture & props
 * for the resolved style ('hut', 'industrial', 'minimalist') across all floors!
 */
export function populateProceduralStyleInterior(hooks: ProceduralStyleBuildHooks): void {
  const {
    group,
    textures,
    blueprint,
    type,
    W,
    D,
    FH,
    totalH,
    floorCount,
    f2Y,
    f3Y,
    mainCenterX,
    darkWoodMat,
    stoneMat,
    goldMat,
    disposableTextures,
    flickeringLights,
    rotatingMeshes,
    spawnNpc,
    makeArtworkTexture,
  } = hooks;

  const rand = geoRand(blueprint.geoSeed + 77);

  // ============================================================================
  // STYLE 1: VERNACULAR BIOME HUT ('adobe-earth' | 'bamboo-thatch' | 'timber-hearth')
  // ============================================================================
  if (blueprint.styleFamily === 'hut') {
    const sub = blueprint.subStyle;
    const clayMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#b85d38', roughness: 0.88 });
    const terracottaMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#9c4221', roughness: 0.85 });
    const burlapMat = new THREE.MeshStandardMaterial({ map: textures.hay, color: '#a88454', roughness: 0.94 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.65, metalness: 0.72 });
    const emberMat = new THREE.MeshStandardMaterial({ color: '#ea580c', emissive: '#f97316', emissiveIntensity: 2.2, roughness: 0.4 });
    const timberMat = new THREE.MeshStandardMaterial({ map: textures.bark, color: '#5c3c24', roughness: 0.9 });
    const bambooMat = new THREE.MeshStandardMaterial({ map: textures.hay, color: '#b59352', roughness: 0.78 });
    const leafMat = new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#2e7d32', roughness: 0.86 });

    const rugPrimary = new THREE.MeshStandardMaterial({
      map: textures.officeCarpet,
      color: sub === 'bamboo-thatch' ? '#b89458' : sub === 'timber-hearth' ? '#7c2d12' : '#881337',
      roughness: 0.92,
    });
    const rugSecondary = new THREE.MeshStandardMaterial({
      map: textures.officeCarpet,
      color: sub === 'bamboo-thatch' ? '#0f766e' : sub === 'timber-hearth' ? '#d6cfc2' : '#b45309',
      roughness: 0.92,
    });
    const rugAccent = new THREE.MeshStandardMaterial({
      map: textures.officeCarpet,
      color: sub === 'bamboo-thatch' ? '#d97706' : sub === 'timber-hearth' ? '#3f6212' : '#1e3a8a',
      roughness: 0.92,
    });

    // 1. Focal Hearth / Fire Pit / Bamboo Tea Hearth
    if (sub === 'timber-hearth') {
      // River-Stone Masonry Fireplace + Glowing Logs + Firewood Stack + Cast-Iron Kettle
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(2.8, totalH, 1.35), stoneMat);
      chimney.position.set(0, totalH * 0.5, -D / 2 + 0.78);
      const firebox = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 0.8), new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.95 }));
      firebox.position.set(0, 0.56, -D / 2 + 1.15);
      const mantel = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.18, 0.48), timberMat);
      mantel.position.set(0, 1.48, -D / 2 + 1.48);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 7), emberMat);
      flame.position.set(0, 0.48, -D / 2 + 1.25);
      const hearthLight = new THREE.PointLight('#fb923c', 20, 14, 1.4);
      hearthLight.position.set(0, 0.85, -D / 2 + 1.75);
      group.add(chimney, firebox, mantel, flame, hearthLight);
      flickeringLights.push({ light: hearthLight, baseIntensity: 20, phase: 0.9 });

      // Stacked Split Firewood Rack beside Hearth
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
          const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.72, 7), timberMat);
          log.rotation.x = Math.PI / 2;
          log.position.set(1.85 + col * 0.23, 0.16 + row * 0.21, -D / 2 + 0.9);
          group.add(log);
        }
      }
      // Heavy Hewn-Timber Trestle Table & Split-Log Benches
      const tableTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 1.25), timberMat);
      tableTop.position.set(-1.6, 0.82, 0.4);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 1.05), timberMat);
      legL.position.set(-2.8, 0.39, 0.4);
      const legR = legL.clone();
      legR.position.x = -0.4;
      const benchN = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.12, 0.44), timberMat);
      benchN.position.set(-1.6, 0.48, -0.58);
      const benchS = benchN.clone();
      benchS.position.z = 1.38;
      // Ceramic stew pot + iron lantern on table
      const stewPot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.24, 12), ironMat);
      stewPot.position.set(-1.6, 0.98, 0.4);
      group.add(tableTop, legL, legR, benchN, benchS, stewPot);

      // Sheepskin Hearth Rug
      const peltRug = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.85, 0.04, 14), rugSecondary);
      peltRug.scale.set(1.25, 1, 0.82);
      peltRug.position.set(0, 0.02, -D / 2 + 2.8);
      group.add(peltRug);

      // Rustic Pine Cupboard + Cast-Iron Woodstove
      const cupboard = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.15, 0.72), darkWoodMat);
      cupboard.position.set(W / 2 - 1.2, 1.08, -2.2);
      const woodstove = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.05, 0.84), ironMat);
      woodstove.position.set(W / 2 - 1.3, 0.52, 0.6);
      const stovePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, totalH - 1.0, 8), ironMat);
      stovePipe.position.set(W / 2 - 1.3, 1.0 + (totalH - 1.0) * 0.5, 0.6);
      const copperKettle = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), goldMat);
      copperKettle.position.set(W / 2 - 1.3, 1.18, 0.6);
      group.add(cupboard, woodstove, stovePipe, copperKettle);
    } else if (sub === 'bamboo-thatch') {
      // Tropical Rainforest / Coral Atoll Bamboo Hut: Raised Woven Mats, Hanging Hammock, Driftwood Table, Tropical Tea Counter, Potted Ferns!
      const wovenMat1 = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.035, 3.8), rugPrimary);
      wovenMat1.position.set(-1.5, 0.02, -1.2);
      const wovenMat2 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.035, 2.8), rugSecondary);
      wovenMat2.position.set(2.4, 0.02, -1.6);
      group.add(wovenMat1, wovenMat2);

      // Woven Cotton Hammock slung between two sturdy Bamboo Posts
      for (const hx of [-4.4, -1.2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.35, 8), bambooMat);
        post.position.set(hx, 1.18, -3.5);
        group.add(post);
      }
      const hammockCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.5, 0.36, 0),
        new THREE.Vector3(0, -0.36, 0),
        new THREE.Vector3(1.5, 0.36, 0),
      ]);
      const hammockGeo = new THREE.TubeGeometry(hammockCurve, 18, 0.34, 8, false);
      hammockGeo.scale(1, 0.42, 1.45);
      const hammockMesh = new THREE.Mesh(hammockGeo, rugAccent);
      hammockMesh.position.set(-2.8, 1.12, -3.5);
      group.add(hammockMesh);

      // Driftwood Low Table + Coconut Bowls + Tropical Fruit Platter
      const driftTop = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.08, 0.12, 12), bambooMat);
      driftTop.scale.set(1.25, 1, 0.85);
      driftTop.position.set(-1.5, 0.44, -0.8);
      const driftBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.58, 0.42, 8), timberMat);
      driftBase.position.set(-1.5, 0.21, -0.8);
      group.add(driftTop, driftBase);
      for (let b = 0; b < 4; b++) {
        const ang = (b / 4) * Math.PI * 2 + 0.3;
        const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), timberMat);
        bowl.position.set(-1.5 + Math.cos(ang) * 0.58, 0.56, -0.8 + Math.sin(ang) * 0.42);
        group.add(bowl);
      }
      // Floor woven cushions around Driftwood Table
      for (let c = 0; c < 4; c++) {
        const a = (c / 4) * Math.PI * 2 + 0.7;
        const cush = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 0.18, 10), c % 2 === 0 ? rugSecondary : rugAccent);
        cush.position.set(-1.5 + Math.cos(a) * 1.65, 0.1, -0.8 + Math.sin(a) * 1.35);
        group.add(cush);
      }

      // Clay Brazier Hearth + Glowing Warm Coals
      const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.42, 0.48, 12), clayMat);
      brazier.position.set(1.8, 0.24, -0.6);
      const coals = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 6), emberMat);
      coals.scale.set(1, 0.32, 1);
      coals.position.set(1.8, 0.48, -0.6);
      const bLight = new THREE.PointLight('#ffb74d', 17, 13, 1.4);
      bLight.position.set(1.8, 0.9, -0.6);
      group.add(brazier, coals, bLight);
      flickeringLights.push({ light: bLight, baseIntensity: 17, phase: 2.1 });

      // Indoor Potted Tropical Monstera & Ferns + Woven Storage Baskets
      for (const [px, pz] of [[-4.5, 2.2], [4.4, -3.5], [4.2, 2.1]]) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.52, 10), burlapMat);
        pot.position.set(px, 0.26, pz);
        group.add(pot);
        for (let f = 0; f < 5; f++) {
          const fa = (f / 5) * Math.PI * 2;
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 5), leafMat);
          frond.position.set(px + Math.cos(fa) * 0.28, 0.85, pz + Math.sin(fa) * 0.28);
          frond.rotation.set(Math.sin(fa) * 0.55, fa, -Math.cos(fa) * 0.55);
          group.add(frond);
        }
      }
      // Hanging Gourd Lanterns
      for (const [lx, lz] of [[-1.8, -1.0], [2.4, -1.6]]) {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.92, 6), burlapMat);
        rope.position.set(lx, totalH - 0.5, lz);
        const gourd = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), emberMat);
        gourd.scale.set(0.95, 1.25, 0.95);
        gourd.position.set(lx, totalH - 1.08, lz);
        group.add(rope, gourd);
      }
    } else {
      // 'adobe-earth' — Authentic Vernacular Desert Adobe & Thatch Hut
      for (let s = 0; s < 12; s++) {
        const ang = (s / 12) * Math.PI * 2;
        const hearthStone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stoneMat);
        hearthStone.scale.set(1.2, 0.7, 1.0);
        hearthStone.position.set(Math.cos(ang) * 0.92, 0.12, -0.4 + Math.sin(ang) * 0.92);
        hearthStone.rotation.y = ang;
        group.add(hearthStone);
      }
      const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.09, 12), emberMat);
      emberBed.position.set(0, 0.05, -0.4);
      const flameCone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.55, 7), new THREE.MeshBasicMaterial({ color: '#fb923c' }));
      flameCone.position.set(0, 0.34, -0.4);
      const hearthLight = new THREE.PointLight('#fb923c', 18, 13, 1.4);
      hearthLight.position.set(0, 0.75, -0.4);
      group.add(emberBed, flameCone, hearthLight);
      flickeringLights.push({ light: hearthLight, baseIntensity: 18, phase: 1.3 });

      for (let l = 0; l < 3; l++) {
        const a = (l / 3) * Math.PI * 2 + 0.3;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 1.55, 6), ironMat);
        leg.position.set(Math.cos(a) * 0.48, 0.72, -0.4 + Math.sin(a) * 0.48);
        leg.rotation.z = Math.cos(a) * 0.36;
        leg.rotation.x = -Math.sin(a) * 0.36;
        group.add(leg);
      }
      const kettleChain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.48, 6), ironMat);
      kettleChain.position.set(0, 1.15, -0.4);
      const kettleBody = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), goldMat);
      kettleBody.scale.set(1.1, 0.85, 1.1);
      kettleBody.position.set(0, 0.82, -0.4);
      group.add(kettleChain, kettleBody);

      // Berber & Kilim Carpets + Majlis Cushions + Hammered Brass Tea Tray
      const rugMain = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.03, 3.4), rugPrimary);
      rugMain.position.set(-2.2, 0.015, -1.6);
      const rugBorder = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.035, 3.0), rugSecondary);
      rugBorder.position.set(-2.2, 0.02, -1.6);
      const rugSide = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.03, 2.6), rugAccent);
      rugSide.position.set(2.5, 0.015, -1.8);
      rugSide.rotation.y = 0.18;
      group.add(rugMain, rugBorder, rugSide);

      const cushionMats = [rugPrimary, rugSecondary, rugAccent];
      const cushionCoords: Array<[number, number, number]> = [
        [-3.5, -2.5, 0.3],
        [-2.2, -2.8, 0.0],
        [-0.9, -2.5, -0.3],
        [-3.6, -1.1, 1.4],
        [2.6, -2.5, -0.2],
        [3.5, -1.4, -1.2],
      ];
      cushionCoords.forEach(([cx, cz, rot], idx) => {
        const cush = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.22, 0.82), cushionMats[idx % cushionMats.length]);
        cush.position.set(cx, 0.12, cz);
        cush.rotation.y = rot;
        const bolster = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.78, 8), cushionMats[(idx + 1) % cushionMats.length]);
        bolster.rotation.z = Math.PI / 2;
        bolster.position.set(cx, 0.28, cz - 0.24);
        bolster.rotation.y = rot;
        group.add(cush, bolster);
      });

      const brassTray = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.52, 0.05, 16), goldMat);
      brassTray.position.set(-2.2, 0.06, -1.5);
      const teapot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.28, 10), goldMat);
      teapot.position.set(-2.2, 0.22, -1.5);
      group.add(brassTray, teapot);
      for (let c = 0; c < 4; c++) {
        const a = (c / 4) * Math.PI * 2 + 0.4;
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.09, 8), clayMat);
        cup.position.set(-2.2 + Math.cos(a) * 0.32, 0.12, -1.5 + Math.sin(a) * 0.32);
        group.add(cup);
      }

      // Terracotta Water Amphorae & Burlap Spice Sacks
      const amphoraCoords: Array<[number, number, number]> = [
        [4.4, -3.8, 1.0],
        [4.9, -3.2, 0.82],
        [4.1, -3.1, 0.72],
        [-4.6, 2.8, 0.95],
        [-4.9, 2.0, 0.78],
      ];
      for (const [ax, az, as] of amphoraCoords) {
        const belly = new THREE.Mesh(new THREE.SphereGeometry(0.34 * as, 10, 8), clayMat);
        belly.scale.set(1, 1.35, 1);
        belly.position.set(ax, 0.42 * as, az);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * as, 0.18 * as, 0.38 * as, 10), terracottaMat);
        neck.position.set(ax, 0.88 * as, az);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15 * as, 0.03 * as, 6, 12), terracottaMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(ax, 1.06 * as, az);
        group.add(belly, neck, rim);
      }

      const spiceColors = ['#d97706', '#dc2626', '#ca8a04', '#7c2d12', '#15803d'];
      for (let sp = 0; sp < 5; sp++) {
        const sx = 2.2 + (sp % 3) * 0.82;
        const sz = 1.8 + Math.floor(sp / 3) * 0.85;
        const sack = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.56, 10), burlapMat);
        sack.position.set(sx, 0.28, sz);
        const mound = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.18, 10), new THREE.MeshStandardMaterial({ color: spiceColors[sp], roughness: 0.9 }));
        mound.position.set(sx, 0.64, sz);
        group.add(sack, mound);
      }

      // Recessed Adobe Wall Niches + Wall-Hung Wooden Oud
      for (const nx of [-2.4, 2.2]) {
        const nicheVoid = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 0.18), new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.95 }));
        nicheVoid.position.set(nx, 1.75, -D / 2 + 0.22);
        const nichePot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 7), terracottaMat);
        nichePot.scale.set(1, 1.3, 1);
        nichePot.position.set(nx - 0.2, 1.6, -D / 2 + 0.26);
        const oilFlame = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), emberMat);
        oilFlame.position.set(nx + 0.22, 1.52, -D / 2 + 0.26);
        group.add(nicheVoid, nichePot, oilFlame);
      }
      const oudBody = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), timberMat);
      oudBody.scale.set(0.95, 1.25, 0.38);
      oudBody.position.set(0, 2.05, -D / 2 + 0.25);
      const oudNeck = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.72, 0.06), darkWoodMat);
      oudNeck.position.set(0, 2.58, -D / 2 + 0.26);
      group.add(oudBody, oudNeck);

      for (const [lx, lz] of [[-2.4, -1.6], [2.4, -1.6]]) {
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.95, 6), ironMat);
        chain.position.set(lx, totalH - 0.55, lz);
        const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 0.36, 6), emberMat);
        lantern.position.set(lx, totalH - 1.15, lz);
        group.add(chain, lantern);
      }
    }

    // If this wilderness hut is a Café or Shop, add a rustic vernacular tea/spice trading counter!
    if (type === 'cafe' || type === 'shop') {
      const counterMat = sub === 'bamboo-thatch' ? bambooMat : sub === 'timber-hearth' ? timberMat : clayMat;
      const counter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.98, 0.88), counterMat);
      counter.position.set(2.8, 0.49, 2.0);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 1.25), rugSecondary);
      awning.position.set(2.8, 2.45, 2.0);
      awning.rotation.x = 0.22;
      group.add(counter, awning);
      for (let j = 0; j < 4; j++) {
        const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8), j % 2 === 0 ? terracottaMat : goldMat);
        jar.position.set(1.55 + j * 0.78, 1.12, 1.92);
        group.add(jar);
      }
    } else {
      // Rustic Sleeping Cot / Bunk in Rear Corner
      const cotFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 1.15), sub === 'bamboo-thatch' ? bambooMat : timberMat);
      cotFrame.position.set(-4.1, 0.38, -3.9);
      const cotBlanket = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.14, 1.05), rugSecondary);
      cotBlanket.position.set(-4.1, 0.48, -3.9);
      const cotPillow = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.88, 8), rugPrimary);
      cotPillow.position.set(-4.85, 0.58, -3.9);
      group.add(cotFrame, cotBlanket, cotPillow);
    }

    spawnNpc(-2.2, 0, -2.55, 0, true, 'talk', sub === 'bamboo-thatch' ? '#0f766e' : '#b45309');
    spawnNpc(1.6, 0, -0.8, -0.7, false, 'wave', sub === 'timber-hearth' ? '#7c2d12' : '#92400e');
    return;
  }

  // ============================================================================
  // STYLE 2: INDUSTRIAL LOFT & WORKSHOP ('brick-loft' | 'steel-workshop' | 'geothermal-lab')
  // ============================================================================
  if (blueprint.styleFamily === 'industrial') {
    const steelMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#64748b', roughness: 0.32, metalness: 0.86 });
    const darkIronMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.44, metalness: 0.78 });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: rand() < 0.5 ? '#7c3a1f' : '#52251c',
      roughness: 0.46,
      metalness: 0.08,
    });
    const reclaimedWood = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#8a6242', roughness: 0.68 });
    const toolRedMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.32, metalness: 0.62 });
    const edisonMat = new THREE.MeshStandardMaterial({ color: '#fef3c7', emissive: '#f59e0b', emissiveIntensity: 1.9 });
    const rugMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#334155', roughness: 0.92 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.28, metalness: 0.85 });

    // 1. Industrial Lounge Zone: Cognac Leather Chesterfield Sofa + Freight Pallet / Riveted Steel Coffee Table + Worn Carpet
    const loungeX = mainCenterX - 1.8;
    const loungeZ = -0.6;
    const rug = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.03, 4.2), rugMat);
    rug.position.set(loungeX, 0.015, loungeZ);
    const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.46, 1.05), leatherMat);
    sofaSeat.position.set(loungeX, 0.28, loungeZ - 1.3);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.64, 0.28), leatherMat);
    sofaBack.position.set(loungeX, 0.72, loungeZ - 1.72);
    const sofaArmL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.68, 1.1), leatherMat);
    sofaArmL.position.set(loungeX - 1.72, 0.42, loungeZ - 1.3);
    const sofaArmR = sofaArmL.clone();
    sofaArmR.position.x = loungeX + 1.72;
    group.add(rug, sofaSeat, sofaBack, sofaArmL, sofaArmR);

    // Riveted Steel & Reclaimed Timber Coffee Table (or Stacked Shipping Pallet Table) with Blueprint & Coffee Mugs
    const ctTop = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.11, 1.08), reclaimedWood);
    ctTop.position.set(loungeX, 0.46, loungeZ + 0.05);
    const ctFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.07, 1.12), darkIronMat);
    ctFrame.position.set(loungeX, 0.4, loungeZ + 0.05);
    group.add(ctTop, ctFrame);
    for (const cx of [-0.92, 0.92]) {
      for (const cz of [-0.44, 0.44]) {
        const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.36, 8), darkIronMat);
        caster.position.set(loungeX + cx, 0.18, loungeZ + 0.05 + cz);
        group.add(caster);
      }
    }
    const bpTex = makeArtworkTexture(blueprint.geoSeed + 31, 'blueprint');
    disposableTextures.push(bpTex);
    const bpRoll = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.56), new THREE.MeshStandardMaterial({ map: bpTex, roughness: 0.6 }));
    bpRoll.rotation.x = -Math.PI / 2;
    bpRoll.position.set(loungeX - 0.32, 0.525, loungeZ + 0.05);
    const steelMug = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.12, 10), steelMat);
    steelMug.position.set(loungeX + 0.48, 0.57, loungeZ + 0.14);
    group.add(bpRoll, steelMug);

    // 2. Heavy Factory Workbench + Cast-Iron Vise + Rolling Red 5-Drawer Tool Chest + Pegboard with Hanging Wrenches
    const workX = mainCenterX + 2.55;
    const workZ = -D / 2 + 1.45;
    const benchTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 1.05), reclaimedWood);
    benchTop.position.set(workX, 0.94, workZ);
    for (const lx of [-1.45, 1.45]) {
      for (const lz of [-0.42, 0.42]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.92, 0.1), darkIronMat);
        leg.position.set(workX + lx, 0.46, workZ + lz);
        group.add(leg);
      }
    }
    // Cast-iron bench vise + articulated task lamp
    const vise = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.38), toolRedMat);
    vise.position.set(workX - 1.15, 1.1, workZ + 0.38);
    const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 6), darkIronMat);
    lampArm.position.set(workX + 1.12, 1.34, workZ - 0.28);
    lampArm.rotation.z = 0.24;
    const lampHead = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 10), edisonMat);
    lampHead.position.set(workX + 0.98, 1.62, workZ - 0.22);
    // Rolling Red Mechanic's Tool Chest
    const toolChest = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.12, 0.68), toolRedMat);
    toolChest.position.set(workX + 2.35, 0.56, workZ);
    for (let dr = 0; dr < 4; dr++) {
      const pull = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.04, 0.05), steelMat);
      pull.position.set(workX + 2.35, 0.28 + dr * 0.24, workZ + 0.36);
      group.add(pull);
    }
    // Wall Pegboard + 6 Hanging Steel Tools
    const pegBoard = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.15, 0.06), darkIronMat);
    pegBoard.position.set(workX, 1.75, -D / 2 + 0.24);
    for (let t = 0; t < 6; t++) {
      const wrench = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36 + (t % 3) * 0.14, 0.04), steelMat);
      wrench.position.set(workX - 1.05 + t * 0.42, 1.75, -D / 2 + 0.29);
      group.add(wrench);
    }
    group.add(benchTop, vise, lampArm, lampHead, toolChest, pegBoard);

    // 3. Industrial Iron-Pipe & Plank Open Shelving Unit (or Geothermal Manifold Cylinders) on Back/Side Wall
    const shelfX = mainCenterX - 3.6;
    const shelfZ = -D / 2 + 0.82;
    for (const px of [-1.2, 1.2]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.75, 8), darkIronMat);
      pipe.position.set(shelfX + px, 1.38, shelfZ);
      group.add(pipe);
    }
    for (let sh = 0; sh < 4; sh++) {
      const sy = 0.52 + sh * 0.68;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.07, 0.55), reclaimedWood);
      plank.position.set(shelfX, sy, shelfZ);
      group.add(plank);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 0.42), sh % 2 === 0 ? steelMat : brassMat);
      crate.position.set(shelfX - 0.65 + (sh % 3) * 0.65, sy + 0.21, shelfZ);
      group.add(crate);
    }

    // 4. Corrugated-Steel Espresso / Kitchen Island Bar + Swivel Cast-Iron Stools + Stainless Appliances
    const barX = mainCenterX + 1.4;
    const barZ = 2.8;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.02, 1.08), steelMat);
    barBase.position.set(barX, 0.51, barZ);
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.1, 1.26), reclaimedWood);
    barTop.position.set(barX, 1.06, barZ);
    const espresso = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.54, 0.56), brassMat);
    espresso.position.set(barX - 0.85, 1.38, barZ);
    const steelFridge = new THREE.Mesh(new THREE.BoxGeometry(1.12, 2.18, 0.85), steelMat);
    steelFridge.position.set(barX + 2.65, 1.09, barZ - 0.15);
    group.add(barBase, barTop, espresso, steelFridge);
    for (let s = -1; s <= 1; s++) {
      const sx = barX + s * 1.15;
      const stBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.24, 0.72, 8), darkIronMat);
      stBase.position.set(sx, 0.36, barZ - 0.92);
      const stSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12), reclaimedWood);
      stSeat.position.set(sx, 0.74, barZ - 0.92);
      group.add(stBase, stSeat);
    }

    // 5. Industrial Rotating Wall Gear Sculpture & Edison Cage Pendants (NEVER placed on window wall!)
    const gear = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.12, 8, 14), brassMat);
    gear.position.set(mainCenterX - 0.5, 2.45, -D / 2 + 0.28);
    group.add(gear);
    rotatingMeshes.push({ obj: gear, speed: 0.35 });

    for (let p = 0; p < 3; p++) {
      const px = mainCenterX - 2.4 + p * 2.4;
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6), darkIronMat);
      cord.position.set(px, FH - 0.58, barZ);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), edisonMat);
      bulb.position.set(px, FH - 1.18, barZ);
      group.add(cord, bulb);
    }

    // 6. Upper Floor Industrial Mezzanine Loft (Iron Pipe Bed + Drafting Studio + Vinyl Turntable)
    if (floorCount >= 2) {
      const bedX = mainCenterX - 2.2;
      const bedZ = -D * 0.26;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.32, 2.4), darkIronMat);
      frame.position.set(bedX, f2Y + 0.18, bedZ);
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.34, 2.25), new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.85 }));
      mattress.position.set(bedX, f2Y + 0.48, bedZ);
      const duvet = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.16, 1.55), leatherMat);
      duvet.position.set(bedX, f2Y + 0.66, bedZ + 0.32);
      group.add(frame, mattress, duvet);

      // Angled Architect's Drafting Desk + Blueprint + Dual Monitors
      const dX = mainCenterX + 2.2;
      const dZ = -1.2;
      const dTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 1.15), reclaimedWood);
      dTop.position.set(dX, f2Y + 0.92, dZ);
      dTop.rotation.x = 0.16;
      const dLegL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.9), darkIronMat);
      dLegL.position.set(dX - 0.95, f2Y + 0.45, dZ);
      const dLegR = dLegL.clone();
      dLegR.position.x = dX + 0.95;
      const dSheet = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.82), new THREE.MeshStandardMaterial({ map: bpTex }));
      dSheet.rotation.x = -Math.PI / 2 + 0.16;
      dSheet.position.set(dX, f2Y + 0.98, dZ);
      group.add(dTop, dLegL, dLegR, dSheet);

      // Geothermal / Industrial Cooling Cylinders if 3rd floor or geothermal-lab
      if (floorCount >= 3 || blueprint.subStyle === 'geothermal-lab') {
        const yLab = floorCount >= 3 ? f3Y : f2Y;
        const glowTankMat = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 1.25,
          roughness: 0.2,
          transparent: true,
          opacity: 0.78,
        });
        for (let k = 0; k < 3; k++) {
          const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.3, 14), glowTankMat);
          tank.position.set(mainCenterX - 2.4 + k * 2.4, yLab + 1.18, 2.2);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.22, 14), steelMat);
          cap.position.set(mainCenterX - 2.4 + k * 2.4, yLab + 2.38, 2.2);
          group.add(tank, cap);
        }
      }
      spawnNpc(dX, f2Y, dZ + 0.95, Math.PI, false, 'talk', '#334155');
    }

    spawnNpc(loungeX, 0, loungeZ - 1.15, 0, true, 'read', '#b45309');
    spawnNpc(barX, 0, barZ + 1.05, Math.PI, false, 'wave', '#0f172a');
    return;
  }

  // ============================================================================
  // STYLE 3: MINIMALIST STUDIO & ZEN GALLERY ('kyoto-zen' | 'nordic-gallery' | 'modern-monolith')
  // ============================================================================
  const isZen = blueprint.subStyle === 'kyoto-zen';
  const boucleMat = new THREE.MeshStandardMaterial({ color: isZen ? '#ede6d8' : '#f4f2ed', roughness: 0.92 });
  const travertineMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e6dfd3', roughness: 0.42 });
  const oakMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: isZen ? '#d9bc8c' : '#cfb082', roughness: 0.5 });
  const matteBlack = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.36, metalness: 0.45 });
  const ceramicMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.22 });
  const sageMat = new THREE.MeshStandardMaterial({ color: '#5c7a62', roughness: 0.78 });
  const linenRugMat = new THREE.MeshStandardMaterial({
    map: textures.officeCarpet,
    color: isZen ? '#d4c8a8' : '#dcd8d0',
    roughness: 0.94,
  });

  // 1. Minimalist Living Sanctuary (Floating Bouclé Sofa OR Tatami Zabuton Seating + Monolithic Travertine Table)
  const livX = mainCenterX - 1.6;
  const livZ = -0.8;
  const rug = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.025, 4.2), linenRugMat);
  rug.position.set(livX, 0.012, livZ);
  group.add(rug);

  if (isZen) {
    // Low Hinoki Chabudai Tea Table + 4 Zabuton Floor Cushions + Matcha Tea Set
    const chabudai = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.25), oakMat);
    chabudai.position.set(livX, 0.38, livZ);
    for (const lx of [-0.88, 0.88]) {
      for (const lz of [-0.46, 0.46]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.08), oakMat);
        leg.position.set(livX + lx, 0.18, livZ + lz);
        group.add(leg);
      }
    }
    const teaPot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), matteBlack);
    teaPot.scale.set(1.1, 0.78, 1.1);
    teaPot.position.set(livX, 0.52, livZ);
    group.add(chabudai, teaPot);
    for (const [zx, zz] of [[-0.55, -1.05], [0.55, -1.05], [-0.55, 1.05], [0.55, 1.05]]) {
      const zabuton = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.74), sageMat);
      zabuton.position.set(livX + zx, 0.07, livZ + zz);
      group.add(zabuton);
    }
  } else {
    // Low-profile Floating Bouclé Modular Sectional Sofa + Sculptural Accent Cushion
    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.38, 1.12), boucleMat);
    sofaBase.position.set(livX, 0.24, livZ - 1.32);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.48, 0.24), boucleMat);
    sofaBack.position.set(livX, 0.62, livZ - 1.76);
    const chaise = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.38, 2.2), boucleMat);
    chaise.position.set(livX - 1.32, 0.24, livZ - 0.78);
    const pillow1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.4, 0.14), sageMat);
    pillow1.position.set(livX + 0.9, 0.56, livZ - 1.56);
    pillow1.rotation.set(-0.18, -0.15, 0.08);
    // Monolithic Honed Travertine Plinth Coffee Table + Ceramic Ikebana Vase
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.34, 1.02), travertineMat);
    plinth.position.set(livX + 0.35, 0.17, livZ + 0.12);
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 0.36, 14), ceramicMat);
    vase.position.set(livX + 0.55, 0.52, livZ + 0.06);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.022, 0.55, 6), oakMat);
    stem.position.set(livX + 0.58, 0.85, livZ + 0.06);
    stem.rotation.z = -0.24;
    const artBook = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.28), matteBlack);
    artBook.position.set(livX - 0.18, 0.365, livZ + 0.18);
    group.add(sofaBase, sofaBack, chaise, pillow1, plinth, vase, stem, artBook);
  }

  // 2. Cantilevered Minimalist Oak Media Console + Frameless Ultra-Thin OLED Screen + Acoustic Bookshelf Speakers
  const tvZ = livZ + 1.65;
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.36, 0.48), oakMat);
  consoleBox.position.set(livX, 0.36, tvZ);
  const screenTex = makeArtworkTexture(blueprint.geoSeed + 109, 'cinema');
  disposableTextures.push(screenTex);
  const oledFrame = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.26, 0.04), matteBlack);
  oledFrame.position.set(livX, 1.32, tvZ);
  const oledFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.18, 1.19),
    new THREE.MeshStandardMaterial({ map: screenTex, emissiveMap: screenTex, emissive: '#ffffff', emissiveIntensity: 0.72 })
  );
  oledFace.rotation.y = Math.PI;
  oledFace.position.set(livX, 1.32, tvZ - 0.028);
  group.add(consoleBox, oledFrame, oledFace);

  // 3. Waterfall-Edge Monolith Stone Kitchen Island (or Pour-Over Cafe Bar) + Matte-Black Tap + Bentwood Stools
  const kX = mainCenterX + 2.2;
  const kZ = 2.4;
  const island = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.98, 1.12), travertineMat);
  island.position.set(kX, 0.49, kZ);
  const cooktop = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.02, 0.54), matteBlack);
  cooktop.position.set(kX - 0.75, 0.995, kZ);
  const tapStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.38, 8), matteBlack);
  tapStem.position.set(kX + 0.75, 1.18, kZ - 0.22);
  const tapSpout = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.22), matteBlack);
  tapSpout.position.set(kX + 0.75, 1.35, kZ - 0.12);
  const fruitVessel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.16, 0.12, 14), ceramicMat);
  fruitVessel.position.set(kX + 0.05, 1.05, kZ + 0.08);
  group.add(island, cooktop, tapStem, tapSpout, fruitVessel);

  for (let bs = -1; bs <= 1; bs++) {
    const sx = kX + bs * 1.08;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 14), oakMat);
    seat.position.set(sx, 0.72, kZ - 0.88);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.06, 0.7, 8), matteBlack);
    leg.position.set(sx, 0.35, kZ - 0.88);
    group.add(seat, leg);
  }

  // 4. Sculptural Indoor Olive / Bonsai Tree in Architectural Stone Planter
  const planX = mainCenterX + 3.4;
  const planZ = -D / 2 + 1.5;
  const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.48, 0.62, 16), travertineMat);
  planter.position.set(planX, 0.31, planZ);
  const bTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 1.55, 8), oakMat);
  bTrunk.position.set(planX, 1.25, planZ);
  bTrunk.rotation.z = 0.14;
  const bCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 1), sageMat);
  bCrown.scale.set(1.25, 0.72, 1.15);
  bCrown.position.set(planX - 0.14, 2.08, planZ);
  group.add(planter, bTrunk, bCrown);

  // 5. Large Serene Abstract Minimalist Artwork on Solid Back Wall (ZERO Window Overlap!)
  const artTex = makeArtworkTexture(blueprint.geoSeed + 55, 'painting');
  disposableTextures.push(artTex);
  const artFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.65, 0.07), oakMat);
  artFrame.position.set(mainCenterX - 1.2, 2.05, -D / 2 + 0.25);
  const artCanvas = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 1.45), new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.75 }));
  artCanvas.position.set(mainCenterX - 1.2, 2.05, -D / 2 + 0.3);
  group.add(artFrame, artCanvas);

  // 6. Upper Floor Minimalist Sanctuary (Platform Bed / Zen Futon, Slatted Wardrobe, Ultrawide Studio Desk, Arched Mirror)
  if (floorCount >= 2) {
    const bedX = mainCenterX - 2.1;
    const bedZ = -D * 0.25;
    const platform = new THREE.Mesh(new THREE.BoxGeometry(2.8, isZen ? 0.14 : 0.26, 2.6), oakMat);
    platform.position.set(bedX, f2Y + (isZen ? 0.07 : 0.13), bedZ);
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.26, 2.2), boucleMat);
    mattress.position.set(bedX, f2Y + (isZen ? 0.26 : 0.38), bedZ);
    const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.1, 1.25), sageMat);
    throwBlanket.position.set(bedX, f2Y + (isZen ? 0.41 : 0.52), bedZ + 0.44);
    group.add(platform, mattress, throwBlanket);

    // Floating Frosted-Glass Globe Nightstand Lamps
    for (const nx of [-1.72, 1.72]) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.07, 0.45), oakMat);
      shelf.position.set(bedX + nx, f2Y + 0.42, bedZ - 0.82);
      const globe = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 12, 10),
        new THREE.MeshStandardMaterial({ color: '#fffbeb', emissive: '#fef3c7', emissiveIntensity: 1.35, roughness: 0.2 })
      );
      globe.position.set(bedX + nx, f2Y + 0.62, bedZ - 0.82);
      group.add(shelf, globe);
    }

    // Minimalist Cantilevered Studio Desk + Ultrawide Curved Monitor + Arched Mirror
    const deskX = mainCenterX + 2.1;
    const deskZ = -0.8;
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.07, 0.92), oakMat);
    deskTop.position.set(deskX, f2Y + 0.76, deskZ);
    const monitor = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 0.48, 0.04),
      new THREE.MeshStandardMaterial({ color: '#0f172a', emissive: '#38bdf8', emissiveIntensity: 0.78 })
    );
    monitor.position.set(deskX, f2Y + 1.16, deskZ - 0.22);
    const archMirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 1.95, 0.05),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.06, metalness: 0.95 })
    );
    archMirror.position.set(mainCenterX + 3.4, f2Y + 1.0, -D / 2 + 0.28);
    group.add(deskTop, monitor, archMirror);

    spawnNpc(deskX, f2Y, deskZ + 0.85, Math.PI, true, 'type', '#334155');
  }

  spawnNpc(livX, 0, livZ - 1.15, 0, true, 'talk', '#0f766e');
  spawnNpc(kX, 0, kZ + 1.0, Math.PI, false, 'wave', '#475569');
}

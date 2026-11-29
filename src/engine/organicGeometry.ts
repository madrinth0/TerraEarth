import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ProceduralTextureBundle } from './proceduralTextures';

/**
 * Deterministic 3D spatial hash so coincident vertices on box/cylinder seams
 * always receive the EXACT same organic displacement (zero mesh cracks!).
 */
function hash3f(x: number, y: number, z: number, seed: number): number {
  const ix = Math.round(x * 100);
  const iy = Math.round(y * 100);
  const iz = Math.round(z * 100);
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(iz, 2147483647) ^
    Math.imul(seed, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Keep only consistent attributes so mergeGeometries never fails
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

export function safeMergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = geos.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    return new THREE.BoxGeometry(1, 1, 1);
  }
  merged.computeVertexNormals();
  return merged;
}

/**
 * Adds natural, real-world architectural or geological imperfection to any geometry:
 * subtle settled masonry waviness, slightly chipped edges, organic taper, and
 * non-flat hand-built surfaces — while preserving watertight shared seams!
 */
export function perturbGeometryWatertight(
  geo: THREE.BufferGeometry,
  opts: {
    amplitudeX: number;
    amplitudeY: number;
    amplitudeZ: number;
    seed?: number;
    keepBottomFlat?: boolean;
    bottomThreshold?: number;
    taperTop?: number;
  }
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const seed = opts.seed ?? 42;
  const bottomY = opts.bottomThreshold ?? 0.02;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const isBottom = opts.keepBottomFlat && y <= bottomY;
    const h1 = hash3f(x, y, z, seed) * 2 - 1;
    const h2 = hash3f(x + 11.7, y - 5.3, z + 3.1, seed + 17) * 2 - 1;
    const h3 = hash3f(x - 7.1, y + 9.4, z - 13.2, seed + 31) * 2 - 1;

    const taper = opts.taperTop ? 1 - opts.taperTop * THREE.MathUtils.clamp(y, 0, 1) : 1;

    pos.setXYZ(
      i,
      x * taper + h1 * opts.amplitudeX,
      isBottom ? y : y + h2 * opts.amplitudeY,
      z * taper + h3 * opts.amplitudeZ
    );
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a rich suite of imperfect, real-life architectural building geometries
 * (normalized to unit footprint ~1x1x1 with bottom-center pivot at y=0) so cities
 * NEVER look like sterile geometric cubes while keeping draw calls ultra-low via InstancedMesh!
 */
export interface ImperfectBuildingArchetypes {
  /** Stepped skyscraper shaft with chamfered bay recesses, cornice ledge & subtle hand-built settling */
  chamferedTower: THREE.BufferGeometry;
  /** Weathered masonry podium with recessed ground arcade & uneven limestone belt course */
  weatheredPodium: THREE.BufferGeometry;
  /** Asymmetric European/Brownstone townhouse with pitched gable roof, chimney & bay bump-out */
  gabledTownhouse: THREE.BufferGeometry;
  /** Industrial sawtooth-roof factory/warehouse with loading bay awning & vent stacks */
  sawtoothWarehouse: THREE.BufferGeometry;
  /** Imperfect rooftop mechanical clutter (asymmetrical cooling unit + offset water tank + vent) */
  rooftopClutter: THREE.BufferGeometry;
  /** Terracotta Mediterranean / Desert / Vernacular uneven stepped stucco dwelling */
  stuccoVilla: THREE.BufferGeometry;
  /** 3-tier setback Art Deco tower with fluted corner buttresses & stepped crown lantern */
  steppedArtDeco: THREE.BufferGeometry;
  /** Vernacular Desert Adobe & Thatch Hut with battered mud-brick walls, protruding vigas, reed shade porch & clay beehive oven */
  desertAdobeHut: THREE.BufferGeometry;
  dispose: () => void;
}

export function createImperfectBuildingArchetypes(): ImperfectBuildingArchetypes {
  // 1. Chamfered Tower Shaft (plumb structural walls with setback bay wing, projecting belt courses & rooftop parapet)
  const mainShaft = new THREE.BoxGeometry(0.94, 0.96, 0.92);
  mainShaft.translate(0, 0.48, 0);

  const bayWing = new THREE.BoxGeometry(0.44, 0.88, 0.98);
  bayWing.translate(0.16, 0.44, 0.0);

  const beltLower = new THREE.BoxGeometry(0.99, 0.028, 0.97);
  beltLower.translate(0, 0.34, 0);
  const beltUpper = new THREE.BoxGeometry(0.99, 0.028, 0.97);
  beltUpper.translate(0, 0.68, 0);

  const parapet = new THREE.BoxGeometry(1.01, 0.05, 0.99);
  parapet.translate(0, 0.975, 0);
  const crownCap = new THREE.BoxGeometry(0.68, 0.06, 0.66);
  crownCap.translate(-0.06, 1.02, -0.04);

  const chamferedTower = safeMergeGeometries([mainShaft, bayWing, beltLower, beltUpper, parapet, crownCap]);
  mainShaft.dispose();
  bayWing.dispose();
  beltLower.dispose();
  beltUpper.dispose();
  parapet.dispose();
  crownCap.dispose();

  // 2. Architectural Masonry Podium (granite plinth, corner pilasters, recessed entry bay & crisp molded cornice)
  const podBase = new THREE.BoxGeometry(1.02, 0.20, 1.02);
  podBase.translate(0, 0.10, 0);
  const podBody = new THREE.BoxGeometry(0.96, 0.72, 0.96);
  podBody.translate(0, 0.56, 0);
  const podCornice = new THREE.BoxGeometry(1.04, 0.075, 1.04);
  podCornice.translate(0, 0.96, 0);
  const podParts: THREE.BufferGeometry[] = [podBase, podBody, podCornice];
  for (const px of [-0.46, 0.46]) {
    for (const pz of [-0.46, 0.46]) {
      const pilaster = new THREE.BoxGeometry(0.11, 0.88, 0.11);
      pilaster.translate(px, 0.48, pz);
      podParts.push(pilaster);
    }
  }
  const weatheredPodium = safeMergeGeometries(podParts);
  podParts.forEach((p) => p.dispose());

  // 3. Detailed Gabled Townhouse / Brownstone (straight plumb masonry walls, projecting bay window, dormer, roof eaves, chimney cap & front stoop!)
  const houseBody = new THREE.BoxGeometry(0.94, 0.74, 0.90);
  houseBody.translate(0, 0.37, 0);
  const foundationPlinth = new THREE.BoxGeometry(0.98, 0.12, 0.94);
  foundationPlinth.translate(0, 0.06, 0);
  const frontBay = new THREE.BoxGeometry(0.36, 0.62, 0.12);
  frontBay.translate(-0.20, 0.37, 0.47);
  const eaveTrim = new THREE.BoxGeometry(1.02, 0.045, 0.98);
  eaveTrim.translate(0, 0.74, 0);

  // Clean pitched gabled roof with overhang eaves
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.53, 0);
  gableShape.lineTo(0.53, 0);
  gableShape.lineTo(0.0, 0.28);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, {
    depth: 0.98,
    bevelEnabled: false,
    steps: 1,
  });
  roofGeo.translate(0, 0.75, -0.49);

  // Cute architectural roof dormer + brick chimney with flue crown
  const dormer = new THREE.BoxGeometry(0.22, 0.16, 0.24);
  dormer.translate(0.18, 0.86, 0.28);
  const chimney = new THREE.BoxGeometry(0.14, 0.30, 0.14);
  chimney.translate(-0.26, 0.94, -0.14);
  const chimneyCap = new THREE.BoxGeometry(0.18, 0.035, 0.18);
  chimneyCap.translate(-0.26, 1.095, -0.14);

  // Stepped entry stoop & porch canopy
  const frontStoop = new THREE.BoxGeometry(0.28, 0.10, 0.16);
  frontStoop.translate(0.18, 0.05, 0.51);
  const porchCanopy = new THREE.BoxGeometry(0.32, 0.04, 0.18);
  porchCanopy.translate(0.18, 0.34, 0.51);

  const townhouseParts = [
    houseBody,
    foundationPlinth,
    frontBay,
    eaveTrim,
    roofGeo,
    dormer,
    chimney,
    chimneyCap,
    frontStoop,
    porchCanopy,
  ];
  const gabledTownhouse = safeMergeGeometries(townhouseParts);
  townhouseParts.forEach((p) => p.dispose());

  // 4. Industrial Sawtooth Warehouse (crisp brick/steel hall + 3 slanted sawtooth skylight ridges + loading dock + steel columns)
  const whBody = new THREE.BoxGeometry(0.98, 0.74, 0.94);
  whBody.translate(0, 0.37, 0);
  const whParts: THREE.BufferGeometry[] = [whBody];
  for (let i = -1; i <= 1; i++) {
    const tooth = new THREE.Shape();
    tooth.moveTo(-0.16, 0);
    tooth.lineTo(0.16, 0);
    tooth.lineTo(-0.11, 0.24);
    tooth.closePath();
    const tGeo = new THREE.ExtrudeGeometry(tooth, { depth: 0.92, bevelEnabled: false });
    tGeo.translate(i * 0.31, 0.74, -0.46);
    whParts.push(tGeo);
  }
  const awning = new THREE.BoxGeometry(0.48, 0.06, 0.22);
  awning.translate(0.15, 0.36, 0.52);
  const dock = new THREE.BoxGeometry(0.56, 0.12, 0.18);
  dock.translate(0.15, 0.06, 0.51);
  whParts.push(awning, dock);
  const sawtoothWarehouse = safeMergeGeometries(whParts);
  whParts.forEach((p) => p.dispose());

  // 5. Detailed Rooftop Mechanical Clutter (HVAC housing + offset water tank + elevator bulkhead + vent pipe)
  const bulkhead = new THREE.BoxGeometry(0.56, 0.72, 0.50);
  bulkhead.translate(-0.14, 0.36, -0.08);
  const bulkheadCap = new THREE.BoxGeometry(0.60, 0.05, 0.54);
  bulkheadCap.translate(-0.14, 0.73, -0.08);
  const tankLegs = new THREE.CylinderGeometry(0.12, 0.16, 0.35, 6);
  tankLegs.translate(0.28, 0.175, 0.22);
  const tankBody = new THREE.CylinderGeometry(0.17, 0.17, 0.42, 10);
  tankBody.translate(0.28, 0.52, 0.22);
  const tankRoof = new THREE.ConeGeometry(0.19, 0.16, 10);
  tankRoof.translate(0.28, 0.81, 0.22);
  const hvac = new THREE.BoxGeometry(0.32, 0.26, 0.26);
  hvac.translate(0.22, 0.13, -0.24);
  const rooftopParts = [bulkhead, bulkheadCap, tankLegs, tankBody, tankRoof, hvac];
  const rooftopClutter = safeMergeGeometries(rooftopParts);
  rooftopParts.forEach((p) => p.dispose());

  // 6. Crisp Mediterranean / Desert Vernacular Terraced Stucco Villa (plumb walls, rooftop terrace parapet, upper loggia & shade pergola)
  const vBase = new THREE.BoxGeometry(0.96, 0.66, 0.94);
  vBase.translate(0, 0.33, 0);
  const vUpper = new THREE.BoxGeometry(0.56, 0.34, 0.56);
  vUpper.translate(-0.16, 0.83, -0.14);
  const vParapet = new THREE.BoxGeometry(1.00, 0.08, 0.98);
  vParapet.translate(0, 0.69, 0);
  const vUpperCap = new THREE.BoxGeometry(0.60, 0.05, 0.60);
  vUpperCap.translate(-0.16, 1.01, -0.14);
  const vBalcony = new THREE.BoxGeometry(0.42, 0.05, 0.22);
  vBalcony.translate(0.20, 0.40, 0.51);
  const villaParts = [vBase, vUpper, vParapet, vUpperCap, vBalcony];
  const stuccoVilla = safeMergeGeometries(villaParts);
  villaParts.forEach((p) => p.dispose());

  // 7. 3-tier Setback Art Deco Skyscraper (classic Chrysler / Empire State / Rockefeller inspired massing)
  const decoTier1 = new THREE.BoxGeometry(0.96, 0.56, 0.94);
  decoTier1.translate(0, 0.28, 0);
  const decoCornice1 = new THREE.BoxGeometry(1.01, 0.035, 0.99);
  decoCornice1.translate(0, 0.56, 0);
  const decoTier2 = new THREE.BoxGeometry(0.76, 0.26, 0.74);
  decoTier2.translate(0, 0.70, 0);
  const decoCornice2 = new THREE.BoxGeometry(0.80, 0.03, 0.78);
  decoCornice2.translate(0, 0.83, 0);
  const decoCrown = new THREE.BoxGeometry(0.52, 0.14, 0.52);
  decoCrown.translate(0, 0.91, 0);
  const decoLantern = new THREE.CylinderGeometry(0.08, 0.19, 0.09, 6);
  decoLantern.translate(0, 1.02, 0);
  const decoParts = [decoTier1, decoCornice1, decoTier2, decoCornice2, decoCrown, decoLantern];
  const steppedArtDeco = safeMergeGeometries(decoParts);
  decoParts.forEach((p) => p.dispose());

  // 8. Vernacular Desert Adobe & Thatch Hut (hand-formed tapered mud-brick walls, corner buttresses, protruding timber roof vigas, woven reed awning & domed outdoor clay oven)
  const hutMain = new THREE.BoxGeometry(0.84, 0.72, 0.78, 3, 2, 3);
  hutMain.translate(0, 0.36, -0.04);
  perturbGeometryWatertight(hutMain, {
    amplitudeX: 0.025,
    amplitudeY: 0.018,
    amplitudeZ: 0.025,
    seed: 771,
    keepBottomFlat: true,
    taperTop: 0.08,
  });
  const hutParts: THREE.BufferGeometry[] = [hutMain];
  // Rounded adobe corner buttresses
  for (const bx of [-0.40, 0.40]) {
    for (const bz of [-0.41, 0.33]) {
      const buttress = new THREE.CylinderGeometry(0.06, 0.11, 0.76, 6);
      buttress.translate(bx, 0.38, bz);
      hutParts.push(buttress);
    }
  }
  // Low mud-plaster roof parapet & slightly domed earthen roof cap
  const hutRoofCap = new THREE.CylinderGeometry(0.36, 0.48, 0.12, 8);
  hutRoofCap.scale(1.05, 1.0, 0.95);
  hutRoofCap.translate(0, 0.76, -0.04);
  hutParts.push(hutRoofCap);
  // Protruding timber viga ceiling beams along front & sides
  for (let vx = -0.30; vx <= 0.30; vx += 0.20) {
    const viga = new THREE.CylinderGeometry(0.024, 0.028, 0.96, 5);
    viga.rotateX(Math.PI / 2);
    viga.translate(vx, 0.65, -0.03);
    hutParts.push(viga);
  }
  // Sloped woven-reed front shade ramada supported on 2 rustic wood poles
  const reedShade = new THREE.BoxGeometry(0.76, 0.04, 0.34);
  reedShade.rotateX(0.16);
  reedShade.translate(0, 0.56, 0.48);
  hutParts.push(reedShade);
  for (const px of [-0.32, 0.32]) {
    const pole = new THREE.CylinderGeometry(0.025, 0.032, 0.55, 5);
    pole.translate(px, 0.275, 0.61);
    hutParts.push(pole);
  }
  // Side domed clay beehive bread oven (horno) with smoke vent
  const hornoDome = new THREE.SphereGeometry(0.18, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hornoDome.translate(0.46, 0.06, 0.18);
  const hornoPlinth = new THREE.CylinderGeometry(0.19, 0.21, 0.12, 8);
  hornoPlinth.translate(0.46, 0.06, 0.18);
  hutParts.push(hornoDome, hornoPlinth);

  const desertAdobeHut = safeMergeGeometries(hutParts);
  hutParts.forEach((p) => p.dispose());

  return {
    chamferedTower,
    weatheredPodium,
    gabledTownhouse,
    sawtoothWarehouse,
    rooftopClutter,
    stuccoVilla,
    steppedArtDeco,
    desertAdobeHut,
    dispose: () => {
      chamferedTower.dispose();
      weatheredPodium.dispose();
      gabledTownhouse.dispose();
      sawtoothWarehouse.dispose();
      rooftopClutter.dispose();
      stuccoVilla.dispose();
      steppedArtDeco.dispose();
      desertAdobeHut.dispose();
    },
  };
}

/**
 * Creates a gnarled, asymmetrical organic tree trunk, multi-lobe sculpted canopies,
 * weeping willow, understory fern/shrub clusters, desert cacti/agave, wildflower patches,
 * and multi-cap woodland fungi/mushroom colonies (all Quest-3 instancing friendly!).
 */
export function createOrganicTreeGeometries(): {
  trunk: THREE.BufferGeometry;
  broadCanopy: THREE.BufferGeometry;
  pineCanopy: THREE.BufferGeometry;
  acaciaCanopy: THREE.BufferGeometry;
  palmTrunk: THREE.BufferGeometry;
  palmFronds: THREE.BufferGeometry;
  weepingWillowCanopy: THREE.BufferGeometry;
  fernShrubCluster: THREE.BufferGeometry;
  desertCactusAgave: THREE.BufferGeometry;
  wildflowerPatch: THREE.BufferGeometry;
  fungiMushroomCluster: THREE.BufferGeometry;
  dispose: () => void;
} {
  // Gnarled slightly leaning main trunk + 2 upper fork limbs
  const mainT = new THREE.CylinderGeometry(0.26, 0.56, 4.8, 7, 4);
  mainT.translate(0, 2.4, 0);
  const posT = mainT.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posT.count; i++) {
    const y = posT.getY(i);
    const bendX = Math.sin(y * 0.65) * 0.24;
    const bendZ = Math.cos(y * 0.52) * 0.16;
    posT.setX(i, posT.getX(i) + bendX);
    posT.setZ(i, posT.getZ(i) + bendZ);
  }
  const branchA = new THREE.CylinderGeometry(0.11, 0.22, 2.4, 5);
  branchA.rotateZ(-0.55);
  branchA.translate(0.75, 4.1, 0.2);
  const branchB = new THREE.CylinderGeometry(0.1, 0.2, 2.1, 5);
  branchB.rotateZ(0.48);
  branchB.rotateY(1.2);
  branchB.translate(-0.62, 3.85, -0.35);
  const trunk = safeMergeGeometries([mainT, branchA, branchB]);
  mainT.dispose();
  branchA.dispose();
  branchB.dispose();

  // Multi-lobe asymmetric broad deciduous canopy (4 clustered perturbed icosahedra)
  const lobeSpecs: Array<[number, number, number, number, number, number]> = [
    [0.15, 6.2, -0.1, 2.9, 2.4, 2.7],
    [-1.45, 5.4, 0.85, 2.2, 1.9, 2.1],
    [1.55, 5.6, -0.75, 2.3, 1.85, 2.2],
    [-0.25, 7.6, 0.35, 2.0, 1.65, 1.95],
  ];
  const lobes = lobeSpecs.map(([x, y, z, sx, sy, sz], idx) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return perturbGeometryWatertight(g, {
      amplitudeX: 0.38,
      amplitudeY: 0.32,
      amplitudeZ: 0.38,
      seed: 910 + idx * 23,
    });
  });
  const broadCanopy = safeMergeGeometries(lobes);
  lobes.forEach((l) => l.dispose());

  // Tiered ragged conifer/pine canopy (3 stacked uneven notched cones)
  const pineTiers = [
    { r: 3.4, h: 4.8, y: 4.9, seed: 941 },
    { r: 2.65, h: 4.4, y: 7.4, seed: 947 },
    { r: 1.75, h: 3.8, y: 9.8, seed: 953 },
  ].map((t) => {
    const g = new THREE.ConeGeometry(t.r, t.h, 7, 2);
    g.translate(0, t.y, 0);
    return perturbGeometryWatertight(g, {
      amplitudeX: 0.34,
      amplitudeY: 0.25,
      amplitudeZ: 0.34,
      seed: t.seed,
    });
  });
  const pineCanopy = safeMergeGeometries(pineTiers);
  pineTiers.forEach((p) => p.dispose());

  // Flat-topped African Savanna Acacia umbrella canopy
  const ac1 = new THREE.IcosahedronGeometry(1, 1);
  ac1.scale(4.8, 0.95, 4.2);
  ac1.translate(0.3, 5.8, -0.2);
  perturbGeometryWatertight(ac1, { amplitudeX: 0.45, amplitudeY: 0.18, amplitudeZ: 0.45, seed: 961 });
  const ac2 = new THREE.IcosahedronGeometry(1, 1);
  ac2.scale(2.9, 0.75, 2.7);
  ac2.translate(-2.4, 5.2, 1.3);
  perturbGeometryWatertight(ac2, { amplitudeX: 0.35, amplitudeY: 0.14, amplitudeZ: 0.35, seed: 967 });
  const acaciaCanopy = safeMergeGeometries([ac1, ac2]);
  ac1.dispose();
  ac2.dispose();

  // Curved Palm Tree Trunk + Drooping Arching Fronds
  const pCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.45, 3.6, 0.15),
    new THREE.Vector3(1.1, 7.6, -0.2),
    new THREE.Vector3(1.45, 11.2, -0.35),
  ]);
  const palmTrunk = new THREE.TubeGeometry(pCurve, 8, 0.34, 6, false);

  const frondParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.45, 11.2, -0.35),
      new THREE.Vector3(1.45 + Math.cos(a) * 2.1, 12.1, -0.35 + Math.sin(a) * 2.1),
      new THREE.Vector3(1.45 + Math.cos(a) * 4.4, 10.6, -0.35 + Math.sin(a) * 4.4),
    ]);
    const f2 = new THREE.TubeGeometry(fCurve, 5, 0.22, 4, false);
    frondParts.push(f2);
  }
  const palmFronds = safeMergeGeometries(frondParts);
  frondParts.forEach((f) => f.dispose());

  // Weeping Willow / Hanging Moss Curtain Canopy (dome crown + 8 cascading drooping foliage curtains)
  const willowParts: THREE.BufferGeometry[] = [];
  const willowDome = new THREE.IcosahedronGeometry(1, 1);
  willowDome.scale(3.2, 1.8, 3.1);
  willowDome.translate(0, 6.2, 0);
  perturbGeometryWatertight(willowDome, { amplitudeX: 0.3, amplitudeY: 0.24, amplitudeZ: 0.3, seed: 977 });
  willowParts.push(willowDome);
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + 0.15;
    const rad = 2.1 + (i % 2) * 0.65;
    const drape = new THREE.CylinderGeometry(0.28, 0.62, 4.4, 5);
    drape.translate(Math.cos(ang) * rad, 4.1, Math.sin(ang) * rad);
    perturbGeometryWatertight(drape, { amplitudeX: 0.18, amplitudeY: 0.14, amplitudeZ: 0.18, seed: 981 + i });
    willowParts.push(drape);
  }
  const weepingWillowCanopy = safeMergeGeometries(willowParts);
  willowParts.forEach((w) => w.dispose());

  // Understory Fern & Bushy Shrub Cluster (7 radiating arched fern fronds + textured center bush)
  const fernParts: THREE.BufferGeometry[] = [];
  const bushCore = new THREE.IcosahedronGeometry(0.95, 1);
  bushCore.scale(1.35, 0.72, 1.25);
  bushCore.translate(0, 0.55, 0);
  perturbGeometryWatertight(bushCore, { amplitudeX: 0.16, amplitudeY: 0.12, amplitudeZ: 0.16, seed: 1011 });
  fernParts.push(bushCore);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const blade = new THREE.BoxGeometry(0.36, 0.08, 1.65);
    blade.translate(0, 0, 0.75);
    blade.rotateX(0.45);
    blade.rotateY(a);
    blade.translate(0, 0.42, 0);
    fernParts.push(blade);
  }
  const fernShrubCluster = safeMergeGeometries(fernParts);
  fernParts.forEach((f) => f.dispose());

  // Desert Saguaro Cactus & Spiny Agave Succulent Cluster
  const cactusParts: THREE.BufferGeometry[] = [];
  const mainStem = new THREE.CylinderGeometry(0.34, 0.40, 4.8, 7);
  mainStem.translate(0, 2.4, 0);
  const arm1H = new THREE.CylinderGeometry(0.24, 0.26, 1.1, 6);
  arm1H.rotateZ(Math.PI / 2);
  arm1H.translate(0.65, 2.3, 0);
  const arm1V = new THREE.CylinderGeometry(0.22, 0.25, 1.8, 6);
  arm1V.translate(1.15, 3.1, 0);
  const arm2H = new THREE.CylinderGeometry(0.22, 0.25, 0.95, 6);
  arm2H.rotateZ(Math.PI / 2);
  arm2H.translate(-0.58, 1.75, 0.15);
  const arm2V = new THREE.CylinderGeometry(0.20, 0.23, 1.5, 6);
  arm2V.translate(-1.02, 2.45, 0.15);
  cactusParts.push(mainStem, arm1H, arm1V, arm2H, arm2V);
  // Spiny agave rosette at cactus base
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = new THREE.ConeGeometry(0.22, 1.15, 4);
    leaf.rotateX(0.95);
    leaf.rotateY(a);
    leaf.translate(1.1 + Math.cos(a) * 0.35, 0.38, 0.95 + Math.sin(a) * 0.35);
    cactusParts.push(leaf);
  }
  const desertCactusAgave = safeMergeGeometries(cactusParts);
  cactusParts.forEach((c) => c.dispose());

  // Meadow Wildflower & Botanical Blossom Patch (leafy ground cushion + 6 raised blossom heads)
  const flowerParts: THREE.BufferGeometry[] = [];
  const leafPad = new THREE.CylinderGeometry(1.35, 1.55, 0.28, 7);
  leafPad.translate(0, 0.14, 0);
  perturbGeometryWatertight(leafPad, { amplitudeX: 0.18, amplitudeY: 0.06, amplitudeZ: 0.18, seed: 1033 });
  flowerParts.push(leafPad);
  const blossomOffsets: Array<[number, number, number, number]> = [
    [0.0, 0.62, 0.0, 0.36],
    [-0.68, 0.52, 0.44, 0.30],
    [0.72, 0.56, -0.38, 0.32],
    [-0.45, 0.48, -0.66, 0.28],
    [0.54, 0.50, 0.62, 0.29],
    [0.12, 0.58, -0.78, 0.26],
  ];
  for (const [bx, by, bz, br] of blossomOffsets) {
    const bloom = new THREE.DodecahedronGeometry(br, 0);
    bloom.scale(1.15, 0.65, 1.15);
    bloom.translate(bx, by, bz);
    flowerParts.push(bloom);
  }
  const wildflowerPatch = safeMergeGeometries(flowerParts);
  flowerParts.forEach((fl) => fl.dispose());

  // Woodland Fungi & Mushroom Colony (4 clustered organic stalks + domed umbonate mushroom caps)
  const fungiParts: THREE.BufferGeometry[] = [];
  const mushroomSpecs: Array<[number, number, number, number, number]> = [
    [0.0, 0.0, 1.15, 0.68, 0.08],
    [-0.62, 0.42, 0.82, 0.48, -0.14],
    [0.58, -0.36, 0.68, 0.42, 0.16],
    [0.24, 0.64, 0.50, 0.32, -0.09],
  ];
  for (let i = 0; i < mushroomSpecs.length; i++) {
    const [mx, mz, stemH, capR, tilt] = mushroomSpecs[i];
    const stem = new THREE.CylinderGeometry(capR * 0.22, capR * 0.32, stemH, 6);
    stem.translate(0, stemH * 0.5, 0);
    stem.rotateZ(tilt);
    stem.translate(mx, 0, mz);
    const cap = new THREE.SphereGeometry(capR, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.58);
    cap.scale(1.08, 0.82, 1.08);
    cap.translate(0, stemH * 0.96, 0);
    cap.rotateZ(tilt);
    cap.translate(mx, 0, mz);
    perturbGeometryWatertight(cap, { amplitudeX: capR * 0.08, amplitudeY: capR * 0.05, amplitudeZ: capR * 0.08, seed: 1081 + i });
    fungiParts.push(stem, cap);
  }
  const fungiMushroomCluster = safeMergeGeometries(fungiParts);
  fungiParts.forEach((fn) => fn.dispose());

  return {
    trunk,
    broadCanopy,
    pineCanopy,
    acaciaCanopy,
    palmTrunk,
    palmFronds,
    weepingWillowCanopy,
    fernShrubCluster,
    desertCactusAgave,
    wildflowerPatch,
    fungiMushroomCluster,
    dispose: () => {
      trunk.dispose();
      broadCanopy.dispose();
      pineCanopy.dispose();
      acaciaCanopy.dispose();
      palmTrunk.dispose();
      palmFronds.dispose();
      weepingWillowCanopy.dispose();
      fernShrubCluster.dispose();
      desertCactusAgave.dispose();
      wildflowerPatch.dispose();
      fungiMushroomCluster.dispose();
    },
  };
}

/**
 * Creates a multi-lobed, billowing 3D volumetric cloud cluster geometry
 * (organic uneven cumulus profile, vertex-shaded for sunlit cream tops & cool shadow undersides!)
 */
export function createVolumetricCloudGeometry(seed = 123): THREE.BufferGeometry {
  const puffs: Array<[number, number, number, number, number, number]> = [
    [0, 0.16, 0, 1.05, 0.66, 0.82],
    [-0.78, -0.02, 0.16, 0.82, 0.54, 0.72],
    [0.82, -0.01, -0.12, 0.86, 0.56, 0.74],
    [-0.36, 0.42, -0.16, 0.72, 0.56, 0.64],
    [0.44, 0.36, 0.2, 0.74, 0.52, 0.64],
    [-1.34, -0.14, -0.06, 0.58, 0.38, 0.54],
    [1.38, -0.12, 0.14, 0.62, 0.4, 0.56],
    [0.08, 0.56, -0.04, 0.54, 0.42, 0.52],
    [-0.92, 0.24, -0.26, 0.56, 0.4, 0.5],
  ];
  const parts = puffs.map(([x, y, z, sx, sy, sz], idx) => {
    // Smooth subdivision=2 spheres eliminate jagged low-poly polygonal facets!
    const g = new THREE.IcosahedronGeometry(1, 2);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return perturbGeometryWatertight(g, {
      amplitudeX: 0.08,
      amplitudeY: 0.06,
      amplitudeZ: 0.08,
      seed: seed + idx * 19,
    });
  });

  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());

  // Bake vertical self-shadowing (bright sunlit tops, cool diffused cumulus base) + soft outward normals!
  const pos = merged.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < -0.18) {
      pos.setY(i, -0.18 + (y + 0.18) * 0.28);
    }
    const ny = pos.getY(i);
    const t = THREE.MathUtils.clamp((ny + 0.42) / 1.32, 0, 1);
    colors[i * 3] = THREE.MathUtils.lerp(0.68, 1.0, t);
    colors[i * 3 + 1] = THREE.MathUtils.lerp(0.74, 0.99, t);
    colors[i * 3 + 2] = THREE.MathUtils.lerp(0.84, 0.98, t);
  }
  pos.needsUpdate = true;
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeVertexNormals();
  return merged;
}

/**
 * ULTRA-DETAILED WEATHERED GREAT PYRAMID BUILDER (NO perfect geometric cone!):
 * - Constructed from 36–46 terraced, weathered limestone masonry courses
 * - Irregular stepped ridges, chipped/eroded corner notches & protruding individual limestone blocks
 * - Authentic flat truncated/eroded summit platform (Khufu's missing capstone!)
 * - Optional ragged, asymmetrically fractured white Tura limestone casing remnant at summit (Khafre!)
 * - Organic wind-blown sand talus drifts & fallen limestone rubble blocks piled around the base
 * - Recessed north-face chevron entrance niche & mortuary causeway paving
 */
export function createDetailedWeatheredPyramid(
  baseWidth: number,
  height: number,
  textures: ProceduralTextureBundle,
  opts: {
    seed: number;
    hasRemnantCasingCap?: boolean;
    truncatedTop?: boolean;
    hasEntranceNiche?: boolean;
  }
): THREE.Group {
  const pg = new THREE.Group();
  const seed = opts.seed;

  const courseCount = baseWidth > 160 ? 38 : baseWidth > 90 ? 28 : 16;
  const topFraction = opts.truncatedTop ? 0.048 : 0.016;
  const courseH = height / courseCount;

  // 1. Build terraced weathered masonry courses merged into ONE ultra-efficient BufferGeometry
  const courseParts: THREE.BufferGeometry[] = [];
  for (let c = 0; c < courseCount; c++) {
    const t0 = c / courseCount;
    const t1 = (c + 1) / courseCount;
    // Slight real-world inward concavity (the famous 8-sided subtle indentation of Khufu!) + erosion wobble
    const wBottom = THREE.MathUtils.lerp(baseWidth, baseWidth * topFraction, t0);
    const wTop = THREE.MathUtils.lerp(baseWidth, baseWidth * topFraction, t1);
    const courseW = (wBottom + wTop) * 0.5;
    const hVar = courseH * (1.03 + (hash3f(c, 1, 2, seed) - 0.5) * 0.14);

    // Subdivided course slab so each face has real uneven block recession & chipped corners!
    const segs = baseWidth > 140 ? 4 : 2;
    const slab = new THREE.BoxGeometry(courseW, hVar, courseW, segs, 1, segs);
    const pos = slab.getAttribute('position') as THREE.BufferAttribute;
    const halfW = courseW * 0.5;

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      // Subtle center-face concavity (authentic Giza architectural feature)
      const absX = Math.abs(x) / Math.max(1, halfW);
      const absZ = Math.abs(z) / Math.max(1, halfW);
      if (absX < 0.35 && absZ > 0.85) z *= 0.985;
      if (absZ < 0.35 && absX > 0.85) x *= 0.985;

      // Chipped & eroded pyramid corners (corners wear down faster over 4,500 years!)
      const isCorner = absX > 0.85 && absZ > 0.85;
      const chip = isCorner ? 0.965 + hash3f(x, c, z, seed + 7) * 0.035 : 1.0;

      // Per-block masonry jitter (protruding & recessed weathered limestone courses)
      const jitter = (hash3f(x * 0.2, c * 1.3, z * 0.2, seed + 19) - 0.5) * Math.min(2.6, courseW * 0.025);
      const yJitter = (hash3f(x * 0.15, c * 2.1, z * 0.15, seed + 41) - 0.5) * (courseH * 0.18);

      pos.setXYZ(i, x * chip + jitter, y + yJitter, z * chip + jitter);
    }

    slab.translate(
      (hash3f(c, 3, 5, seed) - 0.5) * 0.45,
      c * courseH + hVar * 0.5,
      (hash3f(c, 7, 11, seed) - 0.5) * 0.45
    );
    courseParts.push(slab);
  }

  const bodyGeo = safeMergeGeometries(courseParts);
  courseParts.forEach((p) => p.dispose());

  // Bake subtle warm-sunlit vs dusty-weathered limestone color variation per vertex!
  const bPos = bodyGeo.getAttribute('position') as THREE.BufferAttribute;
  const bCol = new Float32Array(bPos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < bPos.count; i++) {
    const vx = bPos.getX(i);
    const vy = bPos.getY(i);
    const vz = bPos.getZ(i);
    const courseIdx = Math.floor(vy / courseH);
    const bandTone = hash3f(courseIdx, Math.floor(vx * 0.12), Math.floor(vz * 0.12), seed + 99);
    const dustBase = THREE.MathUtils.smoothstep(vy, 0, height * 0.24);
    col.set('#d5b17a').offsetHSL(
      (bandTone - 0.5) * 0.022,
      (bandTone - 0.5) * 0.08,
      (bandTone - 0.5) * 0.14 - (1 - dustBase) * 0.05
    );
    bCol[i * 3] = col.r;
    bCol[i * 3 + 1] = col.g;
    bCol[i * 3 + 2] = col.b;
  }
  bodyGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));

  const stoneTex = textures.sandstone.clone();
  stoneTex.needsUpdate = true;
  stoneTex.repeat.set(Math.max(4, Math.round(baseWidth / 16)), Math.max(4, Math.round(height / 10)));
  const bodyMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.03,
  });

  const pyramidBody = new THREE.Mesh(bodyGeo, bodyMat);
  pyramidBody.castShadow = true;
  pyramidBody.receiveShadow = true;
  pg.add(pyramidBody);

  // 2. Scattered Protruding Weathered Masonry Blocks & Fallen Rubble Stones (1 InstancedMesh draw call!)
  const blockCount = baseWidth > 140 ? 150 : 65;
  const blockGeo = new THREE.BoxGeometry(1, 1, 1, 2, 1, 2);
  perturbGeometryWatertight(blockGeo, { amplitudeX: 0.12, amplitudeY: 0.08, amplitudeZ: 0.12, seed: seed + 303 });
  const blockMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone,
    color: '#cfaa74',
    roughness: 0.92,
  });
  const rubbleInst = new THREE.InstancedMesh(blockGeo, blockMat, blockCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < blockCount; i++) {
    const r0 = hash3f(i, 1, 0, seed + 501);
    const r1 = hash3f(i, 2, 0, seed + 502);
    const r2 = hash3f(i, 3, 0, seed + 503);
    const face = i % 4;

    if (i < blockCount * 0.55) {
      // Protruding / half-slipped limestone blocks on the stepped pyramid flanks
      const fracH = 0.04 + r0 * 0.86;
      const y = fracH * height;
      const halfSpan = THREE.MathUtils.lerp(baseWidth * 0.5, baseWidth * topFraction * 0.5, fracH);
      const along = (r1 * 2 - 1) * (halfSpan * 0.92);
      const px = face === 0 ? along : face === 1 ? along : face === 2 ? halfSpan : -halfSpan;
      const pz = face === 0 ? halfSpan : face === 1 ? -halfSpan : along;

      dummy.position.set(px, y, pz);
      dummy.rotation.set((r2 - 0.5) * 0.12, (r0 - 0.5) * 0.18, (r1 - 0.5) * 0.12);
      dummy.scale.set(
        2.4 + r1 * 4.2,
        courseH * (0.85 + r2 * 0.45),
        2.2 + r0 * 3.6
      );
    } else {
      // Fallen weathered rubble blocks & eroded masonry piled naturally around the pyramid base!
      const halfSpan = baseWidth * 0.5 + 1.5 + r0 * 14;
      const along = (r1 * 2 - 1) * (baseWidth * 0.52);
      const px = face === 0 ? along : face === 1 ? along : face === 2 ? halfSpan : -halfSpan;
      const pz = face === 0 ? halfSpan : face === 1 ? -halfSpan : along;
      const s = 1.6 + r2 * 3.8;
      dummy.position.set(px, s * 0.35, pz);
      dummy.rotation.set(r0 * 0.5, r1 * Math.PI * 2, r2 * 0.5);
      dummy.scale.set(s * 1.25, s * 0.72, s);
    }
    dummy.updateMatrix();
    rubbleInst.setMatrixAt(i, dummy.matrix);
    col.set('#d2ae76').offsetHSL((r2 - 0.5) * 0.03, 0, (r0 - 0.5) * 0.15);
    rubbleInst.setColorAt(i, col);
  }
  rubbleInst.instanceMatrix.needsUpdate = true;
  if (rubbleInst.instanceColor) rubbleInst.instanceColor.needsUpdate = true;
  rubbleInst.computeBoundingSphere();
  pg.add(rubbleInst);

  // 3. Wind-blown Sand Talus Apron hugging the lower courses asymmetrically
  const talusGeo = new THREE.CylinderGeometry(baseWidth * 0.52, baseWidth * 0.78, Math.min(18, height * 0.14), 16, 2);
  talusGeo.rotateY(Math.PI / 4);
  talusGeo.translate(0, Math.min(8, height * 0.06), 0);
  perturbGeometryWatertight(talusGeo, {
    amplitudeX: baseWidth * 0.035,
    amplitudeY: 3.4,
    amplitudeZ: baseWidth * 0.035,
    seed: seed + 613,
    keepBottomFlat: true,
    bottomThreshold: 0.5,
  });
  const talusMesh = new THREE.Mesh(
    talusGeo,
    new THREE.MeshStandardMaterial({ map: textures.sand, color: '#e2bf85', roughness: 0.96 })
  );
  talusMesh.receiveShadow = true;
  pg.add(talusMesh);

  // 4. Ragged Fractured Tura White Limestone Casing Remnant (authentic Khafre summit cap!)
  if (opts.hasRemnantCasingCap) {
    const capH = height * 0.25;
    const capBottomR = (baseWidth * 0.265) / Math.SQRT2;
    const capGeo = new THREE.ConeGeometry(capBottomR, capH, 4, 5);
    capGeo.rotateY(Math.PI / 4);
    const cPos = capGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      const cx = cPos.getX(i);
      const cy = cPos.getY(i);
      const cz = cPos.getZ(i);
      // Irregular jagged lower break line where centuries of quarrying stripped the outer casing!
      if (cy < -capH * 0.35) {
        const jag = Math.sin(Math.atan2(cz, cx) * 5.0 + seed) * 3.8 + (hash3f(cx, cy, cz, seed + 701) - 0.5) * 4.2;
        cPos.setY(i, cy + jag);
      } else {
        const wear = (hash3f(cx, cy, cz, seed + 709) - 0.5) * 0.9;
        cPos.setXYZ(i, cx + wear, cy, cz + wear);
      }
    }
    capGeo.computeVertexNormals();
    const capMesh = new THREE.Mesh(
      capGeo,
      new THREE.MeshStandardMaterial({
        map: textures.sandstone,
        color: '#ede2cb',
        roughness: 0.68,
        metalness: 0.04,
      })
    );
    capMesh.position.y = height - capH * 0.5 + 0.6;
    capMesh.castShadow = true;
    pg.add(capMesh);
  }

  // 5. Recessed North-Face Chevron Limestone Entrance Niche (Khufu's iconic entrance!)
  if (opts.hasEntranceNiche) {
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1b140d', roughness: 0.98 });
    const lintelMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#c49d65', roughness: 0.88 });
    const nicheY = height * 0.14;
    const nicheZ = THREE.MathUtils.lerp(baseWidth * 0.5, baseWidth * topFraction * 0.5, 0.14) + 0.8;

    const voidBox = new THREE.Mesh(new THREE.BoxGeometry(7.2, 8.5, 4.5), darkMat);
    voidBox.position.set(0, nicheY, nicheZ - 1.2);
    pg.add(voidBox);

    for (const side of [-1, 1]) {
      const gableBeam = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.2, 6.2), lintelMat);
      gableBeam.position.set(side * 2.6, nicheY + 5.6, nicheZ);
      gableBeam.rotation.z = side * -0.58;
      pg.add(gableBeam);
    }
  }

  return pg;
}

/**
 * Detailed Commercial Steel Dumpster (sloped front bin, corrugated side ribs, forklift pockets, caster wheels)
 * Replaces plain solid-green boxes from screenshot 194712!
 */
export function createDetailedDumpsterGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Main lower hopper body
  const body = new THREE.BoxGeometry(2.35, 1.38, 1.56);
  body.translate(0, 0.84, 0);
  parts.push(body);
  // Sloped upper rim collar
  const rim = new THREE.BoxGeometry(2.48, 0.12, 1.66);
  rim.translate(0, 1.56, 0);
  parts.push(rim);
  // Corrugated vertical steel stiffener ribs along front & back
  for (const rz of [-0.8, 0.8]) {
    for (const rx of [-0.85, -0.28, 0.28, 0.85]) {
      const rib = new THREE.BoxGeometry(0.08, 1.24, 0.06);
      rib.translate(rx, 0.86, rz);
      parts.push(rib);
    }
  }
  // Forklift side sleeve pockets
  for (const sx of [-1.24, 1.24]) {
    const pocket = new THREE.BoxGeometry(0.18, 0.24, 1.38);
    pocket.translate(sx, 0.92, 0);
    parts.push(pocket);
  }
  // Heavy caster wheels underneath
  for (const wx of [-0.92, 0.92]) {
    for (const wz of [-0.56, 0.56]) {
      const wheel = new THREE.CylinderGeometry(0.12, 0.12, 0.1, 8);
      wheel.rotateX(Math.PI / 2);
      wheel.translate(wx, 0.12, wz);
      parts.push(wheel);
    }
  }
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Slatted Wooden Shipping Crate with outer corner battens & diagonal brace (replaces plain cube!)
 */
export function createSlattedCrateGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.BoxGeometry(0.94, 0.94, 0.94);
  core.translate(0, 0.5, 0);
  parts.push(core);
  // Corner framing posts & top/bottom rails
  for (const sx of [-0.47, 0.47]) {
    for (const sz of [-0.47, 0.47]) {
      const post = new THREE.BoxGeometry(0.11, 1.0, 0.11);
      post.translate(sx, 0.5, sz);
      parts.push(post);
    }
  }
  for (const sy of [0.06, 0.5, 0.94]) {
    for (const sz of [-0.48, 0.48]) {
      const rail = new THREE.BoxGeometry(1.02, 0.1, 0.08);
      rail.translate(0, sy, sz);
      parts.push(rail);
    }
    for (const sx of [-0.48, 0.48]) {
      const rail = new THREE.BoxGeometry(0.08, 0.1, 1.02);
      rail.translate(sx, sy, 0);
      parts.push(rail);
    }
  }
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Real-World Slatted Park Bench with Cast-Iron Armrests & Legs (single draw call via instancing!)
 */
export function createParkBenchGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 3 seat slats
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.BoxGeometry(2.1, 0.055, 0.14);
    slat.translate(0, 0.46, -0.16 + i * 0.17);
    parts.push(slat);
  }
  // 2 backrest slats angled gently backward
  for (let i = 0; i < 2; i++) {
    const back = new THREE.BoxGeometry(2.1, 0.14, 0.055);
    back.rotateX(-0.18);
    back.translate(0, 0.72 + i * 0.18, -0.27 - i * 0.03);
    parts.push(back);
  }
  // Cast-iron side frames & legs
  for (const sx of [-0.88, 0.88]) {
    const legF = new THREE.BoxGeometry(0.07, 0.46, 0.07);
    legF.translate(sx, 0.23, 0.18);
    const legB = new THREE.BoxGeometry(0.07, 0.92, 0.07);
    legB.translate(sx, 0.46, -0.24);
    const arm = new THREE.BoxGeometry(0.07, 0.05, 0.48);
    arm.translate(sx, 0.64, -0.02);
    parts.push(legF, legB, arm);
  }
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Classic Cast-Iron Fire Hydrant (base flange, fluted barrel, side hose nozzles, domed bonnet)
 */
export function createFireHydrantGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.CylinderGeometry(0.22, 0.26, 0.12, 10);
  base.translate(0, 0.06, 0);
  const barrel = new THREE.CylinderGeometry(0.15, 0.17, 0.62, 10);
  barrel.translate(0, 0.42, 0);
  const collar = new THREE.CylinderGeometry(0.19, 0.19, 0.07, 10);
  collar.translate(0, 0.72, 0);
  const bonnet = new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  bonnet.translate(0, 0.75, 0);
  const nut = new THREE.CylinderGeometry(0.045, 0.045, 0.08, 6);
  nut.translate(0, 0.92, 0);
  const nozzle = new THREE.CylinderGeometry(0.065, 0.065, 0.44, 8);
  nozzle.rotateZ(Math.PI / 2);
  nozzle.translate(0, 0.58, 0);
  parts.push(base, barrel, collar, bonnet, nut, nozzle);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}


import * as THREE from 'three';
import { buildPyramid, limestone } from './landmarkForms';
import { createBroadCrown, createConiferCrown, createFernCluster, createPalmCrown, createWillowCrown, type CrownLobe } from './foliage';
import { blend, mould, solid, type P3, type Solid } from './skin';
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

function smoothNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n = (dx: number, dy: number, dz: number) =>
    hash3f((ix + dx) * 0.13, (iy + dy) * 0.13, (iz + dz) * 0.13, seed);

  const c00 = THREE.MathUtils.lerp(n(0, 0, 0), n(1, 0, 0), ux);
  const c10 = THREE.MathUtils.lerp(n(0, 1, 0), n(1, 1, 0), ux);
  const c01 = THREE.MathUtils.lerp(n(0, 0, 1), n(1, 0, 1), ux);
  const c11 = THREE.MathUtils.lerp(n(0, 1, 1), n(1, 1, 1), ux);
  const c0 = THREE.MathUtils.lerp(c00, c10, uy);
  const c1 = THREE.MathUtils.lerp(c01, c11, uy);
  return THREE.MathUtils.lerp(c0, c1, uz) * 2 - 1;
}

function fbm3(x: number, y: number, z: number, seed: number): number {
  return (
    smoothNoise3(x * 1.15, y * 1.15, z * 1.15, seed) * 0.62 +
    smoothNoise3(x * 2.45, y * 2.45, z * 2.45, seed + 29) * 0.28 +
    (hash3f(x, y, z, seed + 71) * 2 - 1) * 0.10
  );
}

/**
 * Adds natural, real-world architectural or geological organic sculpting to any geometry:
 * smooth multi-octave FBM undulation + fine surface relief while preserving watertight shared seams!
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
    const h1 = fbm3(x, y, z, seed);
    const h2 = fbm3(x + 11.7, y - 5.3, z + 3.1, seed + 17);
    const h3 = fbm3(x - 7.1, y + 9.4, z - 13.2, seed + 31);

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

/** Leaf masses of the broadleaf tree; the boughs of `createTreeTrunk` run into them. */
export const BROAD_LOBES: ReadonlyArray<CrownLobe> = [
  [0.12, 6.15, -0.08, 2.75, 2.25, 2.65],
  [-1.48, 5.35, 0.82, 2.15, 1.82, 2.05],
  [1.52, 5.55, -0.72, 2.25, 1.8, 2.15],
  [-0.22, 7.55, 0.32, 2.05, 1.65, 1.95],
  [0.85, 6.75, 1.15, 1.85, 1.55, 1.82],
  [-1.12, 6.45, -1.05, 1.92, 1.6, 1.85],
  [1.25, 4.95, 0.95, 1.72, 1.42, 1.68],
  [-0.65, 4.85, -1.18, 1.75, 1.45, 1.72],
];

/** Broadleaf trunk: boughs fork out of the stem and the foot flares into the ground, all in one skin. */
export function createTreeTrunk(): THREE.BufferGeometry {
  const limbs: Array<[P3, P3, number, number]> = [];
  const solids: Solid[] = [];
  const far: THREE.BufferGeometry[] = [];
  const path = (points: P3[], from: number, to: number) => {
    const start = limbs.length;
    for (let i = 1; i < points.length; i++) {
      const radius = (k: number) => THREE.MathUtils.lerp(from, to, k / (points.length - 1));
      limbs.push([points[i - 1], points[i], radius(i - 1), radius(i)]);
    }
    const own = limbs.slice(start).map((limb) => solid.limb(...limb));
    solids.push((x, y, z) => Math.min(...own.map((part) => part(x, y, z))));
    // From a distance each limb is one tapering stick.
    if (points.length < 4) return;
    const a = new THREE.Vector3(...points[0]), b = new THREE.Vector3(...points[points.length - 1]), along = b.clone().sub(a), length = along.length();
    far.push(new THREE.CylinderGeometry(to, from, length, 5, 1, true)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()))
      .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2).toNonIndexed());
  };
  path([[0, -0.4, 0], [0.05, 1.2, 0.03], [0.12, 2.5, 0.08], [0.05, 3.7, 0.02], [0.14, 5.1, -0.05], [0.02, 6.6, 0.16]], 0.34, 0.11);
  path([[0.1, 2.7, 0.07], [0.62, 3.7, 0.02], [1.2, 4.6, -0.4], [1.75, 5.7, -0.85]], 0.2, 0.1);
  path([[0.1, 2.4, 0.08], [-0.5, 3.4, 0.3], [-1.1, 4.3, 0.55], [-1.65, 5.5, 0.95]], 0.19, 0.1);
  path([[0.05, 3.6, 0.03], [-0.35, 4.4, -0.5], [-0.8, 5.3, -0.95], [-1.15, 6.4, -1.15]], 0.16, 0.1);
  path([[0.05, 3.9, 0], [0.4, 4.7, 0.55], [0.8, 5.6, 1.0], [0.95, 6.6, 1.2]], 0.15, 0.1);
  for (let i = 0; i < 5; i++) {
    const angle = i * 1.2566 + 0.4 * Math.sin(i * 2.7), reach = 0.62 + 0.16 * Math.sin(i * 5.1);
    path([[Math.cos(angle) * 0.1, 0.75, Math.sin(angle) * 0.1], [Math.cos(angle) * 0.36, 0.14, Math.sin(angle) * 0.36], [Math.cos(angle) * reach, -0.14, Math.sin(angle) * reach]], 0.2, 0.09);
  }
  const shape = blend(0.3, ...solids);
  const build = (cell: number) => {
    // Moulded squashed, then pulled out, so the triangles run long along the grain.
    const grain = 2.4;
    const skinned = mould((x, y, z) => shape(x, y * grain, z), [-2.1, -0.3 / grain, -1.6], [2.2, 6.9 / grain, 1.7], cell, () => 0xffffff).scale(1, grain, 1);
    skinned.deleteAttribute('color');
    const geometry = skinned.toNonIndexed(), p = geometry.attributes.position, uv = new Float32Array(p.count * 2);
    // Bark wraps once around whichever limb a face belongs to.
    for (let i = 0; i < p.count; i += 3) {
      const mean = (f: (v: number) => number) => (f(i) + f(i + 1) + f(i + 2)) / 3;
      const x = mean((v) => p.getX(v)), y = mean((v) => p.getY(v)), z = mean((v) => p.getZ(v));
      let nearest = limbs[0], best = Infinity;
      for (const limb of limbs) {
        const d = solid.limb(...limb)(x, y, z);
        if (d < best) { best = d; nearest = limb; }
      }
      const [a, b] = nearest;
      let first = 0;
      for (let v = i; v < i + 3; v++) {
        const t = (p.getY(v) - a[1]) / (b[1] - a[1]);
        let u = Math.atan2(p.getZ(v) - a[2] - (b[2] - a[2]) * t, p.getX(v) - a[0] - (b[0] - a[0]) * t) / (Math.PI * 2);
        if (v === i) first = u;
        else u -= Math.round(u - first);
        uv[v * 2] = u;
        uv[v * 2 + 1] = p.getY(v) / 3.2;
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    skinned.dispose();
    return geometry;
  };
  const trunk = build(0.125);
  trunk.userData.lod = mergeGeometries(far)!;
  return trunk;
}

/** Straight mast of a conifer, up through the whole crown, with the stubs of lost boughs below it. */
export function createPineTrunk(): THREE.BufferGeometry {
  const mast = new THREE.CylinderGeometry(0.03, 0.3, 12.2, 10, 9, true).translate(0, 5.7, 0), p = mast.attributes.position, uv = mast.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), angle = Math.atan2(z, x), foot = Math.exp(-Math.max(0, y + 0.2) * 1.6);
    const wide = 1 + foot * (0.75 + 0.55 * Math.cos(angle * 5 + 0.6)) + 0.06 * Math.sin(y * 1.7 + angle);
    p.setXYZ(i, x * wide + Math.sin(y * 0.55) * 0.05, y, z * wide + Math.cos(y * 0.4) * 0.05);
    uv.setY(i, y / 3.2);
  }
  const stubs = Array.from({ length: 8 }, (_, i) => new THREE.ConeGeometry(0.035, 0.45 + (i % 3) * 0.22, 4, 1, true).translate(0, 0.42, 0).rotateZ(-1.35).rotateY(i * 2.4).translate(0, 1.3 + i * 0.23, 0));
  const trunk = safeMergeGeometries([mast, ...stubs]);
  trunk.userData.lod = new THREE.CylinderGeometry(0.03, 0.34, 12.2, 5, 1, true).translate(0, 5.7, 0);
  return trunk;
}

/**
 * Creates a gnarled, asymmetrical organic tree trunk with root buttresses & curved limbs,
 * high-subdivision multi-lobe sculpted canopies, scalloped layered conifers, weeping willows,
 * curved fern fronds, ribbed saguaro cacti, multi-petal wildflowers, and woodland fungi colonies!
 */
export function createOrganicTreeGeometries(): {
  trunk: THREE.BufferGeometry;
  pineTrunk: THREE.BufferGeometry;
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
  // 1. Trunk, boughs and root flare in one skin
  const trunk = createTreeTrunk(), pineTrunk = createPineTrunk();

  // 2. Broad deciduous crown of leaf sprays
  const broadCanopy = createBroadCrown(BROAD_LOBES, 1.0, 910);

  // 3. Conifer with tiers of drooping boughs
  const pineCanopy = createConiferCrown(2.6, 9.2, 3.5, 941);

  // 4. Flat-topped savanna acacia
  const acaciaCanopy = createBroadCrown([
    [0.3, 5.95, -0.2, 4.4, 0.6, 3.9],
    [-1.8, 5.35, 1.0, 2.7, 0.5, 2.5],
    [2.0, 5.5, -1.1, 2.8, 0.5, 2.6],
    [0.2, 6.6, 0.4, 2.9, 0.5, 2.7],
  ], 0.95, 961, 26);

  // 5. Palm: a leaning ringed trunk with nuts under a head of feathered fronds
  const pCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.3, 0),
    new THREE.Vector3(0.45, 3.6, 0.15),
    new THREE.Vector3(1.1, 7.6, -0.2),
    new THREE.Vector3(1.45, 11.2, -0.35),
  ]);
  const palmTrunk = ((): THREE.BufferGeometry => {
    const rows = 44, around = 9, stem = new THREE.TubeGeometry(pCurve, rows, 1, around, false), p = stem.attributes.position, uv = stem.attributes.uv, at = new THREE.Vector3(), core = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const row = Math.floor(i / (around + 1)), t = row / rows;
      // Swollen foot, slim waist, and the scar of a fallen frond every hand's breadth.
      const wide = 0.2 + 0.1 * (1 - t) + 0.2 * Math.exp(-t * 16) + 0.07 * THREE.MathUtils.smoothstep(t, 0.93, 1) + (row % 2) * 0.022;
      core.copy(pCurve.getPointAt(t));
      at.fromBufferAttribute(p, i).sub(core).multiplyScalar(wide).add(core).toArray(p.array, i * 3);
      uv.setXY(i, uv.getY(i), t * 4);
    }
    const nuts = [0, 1, 2, 3, 4].map((i) => new THREE.SphereGeometry(0.15, 7, 5).scale(1, 1.2, 1).translate(1.43 + Math.cos(i * 1.26) * 0.3, 10.75 - (i % 2) * 0.16, -0.35 + Math.sin(i * 1.26) * 0.3));
    return safeMergeGeometries([stem, ...nuts]);
  })();
  const palmFronds = createPalmCrown(new THREE.Vector3(1.46, 11.2, -0.35), 4.6, 953);

  // 6. Weeping willow
  const weepingWillowCanopy = createWillowCrown(977);

  // 7. Understory fern cluster
  const fernShrubCluster = createFernCluster(991);

  // 8. Desert Saguaro Cactus (ribbed 16-segment columns with rounded dome caps & curved elbows) + Curved Agave Rosette
  const cactusParts: THREE.BufferGeometry[] = [];
  // Pleated flesh: every other column of vertices is pulled in to make ribs.
  const pleat = (g: THREE.BufferGeometry, columns: number, rows: number, depth: number, axis: (row: number) => THREE.Vector3) => {
    const p = g.attributes.position, at = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      if ((i % (columns + 1)) % 2 === 0) continue;
      at.fromBufferAttribute(p, i).lerp(axis(Math.floor(i / (columns + 1)) / rows), depth).toArray(p.array, i * 3);
    }
    return g;
  };
  const mainStem = pleat(new THREE.CylinderGeometry(0.34, 0.40, 4.6, 28, 4, true), 28, 4, 0.17, (t) => new THREE.Vector3(0, 2.3 - t * 4.6, 0));
  mainStem.translate(0, 2.3, 0);
  const mainCap = new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  mainCap.translate(0, 4.58, 0);

  const pleatTube = (curve: THREE.CatmullRomCurve3, r: number) => pleat(new THREE.TubeGeometry(curve, 10, r, 20, false), 20, 10, 0.17, (t) => curve.getPointAt(Math.min(1, t)));
  const arm1Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, 2.25, 0),
    new THREE.Vector3(0.95, 2.32, 0),
    new THREE.Vector3(1.15, 2.85, 0),
    new THREE.Vector3(1.15, 3.95, 0),
  ]);
  const arm1 = pleatTube(arm1Curve, 0.24);
  const arm1Cap = new THREE.SphereGeometry(0.24, 12, 8);
  arm1Cap.translate(1.15, 3.95, 0);

  const arm2Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 1.72, 0.12),
    new THREE.Vector3(-0.88, 1.78, 0.15),
    new THREE.Vector3(-1.04, 2.25, 0.15),
    new THREE.Vector3(-1.04, 3.22, 0.15),
  ]);
  const arm2 = pleatTube(arm2Curve, 0.22);
  const arm2Cap = new THREE.SphereGeometry(0.22, 12, 8);
  arm2Cap.translate(-1.04, 3.22, 0.15);
  cactusParts.push(mainStem, mainCap, arm1, arm1Cap, arm2, arm2Cap);

  // Curved succulent agave rosette at cactus base (10 smooth curved blades instead of 4-sided cones)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const leafLen = i % 2 === 0 ? 0.92 : 0.72;
    const leafH = i % 2 === 0 ? 0.58 : 0.78;
    const leafCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.1, 0.08, 0.95),
      new THREE.Vector3(1.1 + Math.cos(a) * (leafLen * 0.55), leafH * 0.65, 0.95 + Math.sin(a) * (leafLen * 0.55)),
      new THREE.Vector3(1.1 + Math.cos(a) * leafLen, leafH, 0.95 + Math.sin(a) * leafLen),
    ]);
    const leaf = new THREE.TubeGeometry(leafCurve, 6, 0.11, 8, false);
    cactusParts.push(leaf);
  }
  const desertCactusAgave = safeMergeGeometries(cactusParts);
  cactusParts.forEach((c) => c.dispose());

  // 9. Wildflower clump: grass blades, thin stems and small open blooms.
  // Blooms sit one whole tile along in U: the texture repeats, and the shader can tell them from the green.
  const flowerParts: THREE.BufferGeometry[] = [];
  const scatter = (i: number, reach: number) => {
    const angle = i * 2.39996, r = Math.sqrt((i + 0.5) / 30) * reach;
    return [Math.cos(angle) * r, Math.sin(angle) * r] as const;
  };
  for (let i = 0; i < 30; i++) {
    const [x, z] = scatter(i, 0.95);
    const tall = 0.2 + ((i * 37) % 11) * 0.021;
    flowerParts.push(new THREE.ConeGeometry(0.022, tall, 3, 1, true).translate(0, tall / 2, 0).rotateX(0.35 * Math.sin(i * 4.1)).rotateZ(0.35 * Math.cos(i * 2.7)).translate(x, 0, z));
  }
  for (let i = 0; i < 16; i++) {
    const [x, z] = scatter(i * 1.8 + 0.6, 0.86);
    const tall = 0.3 + ((i * 29) % 13) * 0.02;
    flowerParts.push(new THREE.CylinderGeometry(0.006, 0.009, tall, 3, 1, true).translate(x, tall / 2, z));
    const bloom = new THREE.ConeGeometry(0.075, 0.03, 10, 1, true).rotateX(Math.PI);
    const at = bloom.attributes.position;
    // Alternate rim points pull in to make five petals.
    for (let v = 0; v < at.count; v++) {
      const rim = Math.hypot(at.getX(v), at.getZ(v)) > 0.03;
      const pull = rim && Math.round((Math.atan2(at.getX(v), at.getZ(v)) / Math.PI) * 5 + 10) % 2 ? 0.55 : 1;
      at.setXYZ(v, at.getX(v) * pull, at.getY(v), at.getZ(v) * pull);
    }
    const underside = bloom.clone();
    const order = underside.index!;
    for (let k = 0; k < order.count; k += 3) {
      const swap = order.getX(k);
      order.setX(k, order.getX(k + 1));
      order.setX(k + 1, swap);
    }
    const tilt = 0.3 + (i % 4) * 0.12;
    for (const part of [bloom, underside, new THREE.IcosahedronGeometry(0.02, 0)]) {
      const uv = part.attributes.uv;
      for (let v = 0; v < uv.count; v++) uv.setX(v, uv.getX(v) + 8);
      flowerParts.push(part.rotateX(tilt).rotateY(i * 1.9).translate(x, tall, z));
    }
  }
  const wildflowerPatch = safeMergeGeometries(flowerParts);
  flowerParts.forEach((fl) => fl.dispose());

  // 10. Woodland Fungi & Mushroom Colony (5 curved organic stalks + smooth 16-segment domed umbonate mushroom caps)
  const fungiParts: THREE.BufferGeometry[] = [];
  const mushroomSpecs: Array<[number, number, number, number, number]> = [
    [0.0, 0.0, 1.15, 0.68, 0.08],
    [-0.62, 0.42, 0.82, 0.48, -0.14],
    [0.58, -0.36, 0.68, 0.42, 0.16],
    [0.24, 0.64, 0.50, 0.32, -0.09],
    [-0.28, -0.56, 0.58, 0.36, 0.11],
  ];
  for (let i = 0; i < mushroomSpecs.length; i++) {
    const [mx, mz, stemH, capR, tilt] = mushroomSpecs[i];
    const stem = new THREE.CylinderGeometry(capR * 0.21, capR * 0.33, stemH, 12, 3);
    stem.translate(0, stemH * 0.5, 0);
    stem.rotateZ(tilt);
    stem.translate(mx, 0, mz);
    const cap = new THREE.SphereGeometry(capR, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.60);
    cap.scale(1.08, 0.82, 1.08);
    cap.translate(0, stemH * 0.96, 0);
    cap.rotateZ(tilt);
    cap.translate(mx, 0, mz);
    perturbGeometryWatertight(cap, {
      amplitudeX: capR * 0.06,
      amplitudeY: capR * 0.04,
      amplitudeZ: capR * 0.06,
      seed: 1081 + i,
    });
    fungiParts.push(stem, cap);
  }
  const fungiMushroomCluster = safeMergeGeometries(fungiParts);
  fungiParts.forEach((fn) => fn.dispose());

  return {
    trunk,
    pineTrunk,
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
      (trunk.userData.lod as THREE.BufferGeometry).dispose();
      trunk.dispose();
      (pineTrunk.userData.lod as THREE.BufferGeometry).dispose();
      pineTrunk.dispose();
      (broadCanopy.userData.lod as THREE.BufferGeometry).dispose();
      broadCanopy.dispose();
      (pineCanopy.userData.lod as THREE.BufferGeometry).dispose();
      pineCanopy.dispose();
      (acaciaCanopy.userData.lod as THREE.BufferGeometry).dispose();
      acaciaCanopy.dispose();
      palmTrunk.dispose();
      (palmFronds.userData.lod as THREE.BufferGeometry).dispose();
      palmFronds.dispose();
      (weepingWillowCanopy.userData.lod as THREE.BufferGeometry).dispose();
      weepingWillowCanopy.dispose();
      (fernShrubCluster.userData.lod as THREE.BufferGeometry).dispose();
      fernShrubCluster.dispose();
      desertCactusAgave.dispose();
      wildflowerPatch.dispose();
      fungiMushroomCluster.dispose();
    },
  };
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

  const topFraction = opts.truncatedTop ? 0.048 : 0.016;
  const pyramidBody = new THREE.Mesh(buildPyramid(baseWidth, height, seed, { truncated: opts.truncatedTop, casing: opts.hasRemnantCasingCap }), limestone(textures));
  pyramidBody.castShadow = true;
  pyramidBody.receiveShadow = true;
  pg.add(pyramidBody);

  // Fallen blocks half buried around the foot.
  const blockCount = baseWidth > 140 ? 170 : 60;
  const blockGeo = perturbGeometryWatertight(new THREE.BoxGeometry(1, 1, 1, 2, 1, 2), { amplitudeX: 0.12, amplitudeY: 0.08, amplitudeZ: 0.12, seed: seed + 303 });
  const rubble = new THREE.InstancedMesh(blockGeo, new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#d8bb8a', roughness: 0.94 }), blockCount);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < blockCount; i++) {
    const r0 = hash3f(i, 1, 0, seed + 501), r1 = hash3f(i, 2, 0, seed + 502), r2 = hash3f(i, 3, 0, seed + 503);
    const face = i % 4, out = baseWidth * 0.5 + 0.5 + r0 * r0 * 16, along = (r1 * 2 - 1) * baseWidth * 0.52, s = 0.9 + r2 * 2.6;
    dummy.position.set(face < 2 ? along : face === 2 ? out : -out, s * 0.22, face === 0 ? out : face === 1 ? -out : along);
    dummy.rotation.set(r0 * 0.5, r1 * Math.PI * 2, r2 * 0.5);
    dummy.scale.set(s * 1.25, s * 0.72, s);
    dummy.updateMatrix();
    rubble.setMatrixAt(i, dummy.matrix);
    rubble.setColorAt(i, col.set('#ffffff').multiplyScalar(0.78 + r0 * 0.3));
  }
  rubble.computeBoundingSphere();
  pg.add(rubble);

  // 5. Recessed North-Face Chevron Limestone Entrance Niche (Khufu's iconic entrance!)
  if (opts.hasEntranceNiche) {
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1b140d', roughness: 0.98 });
    const lintelMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#d9b987', roughness: 0.88 });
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
 * Real-World Slatted Park Bench with Cast-Iron Armrests & Legs (single draw call via instancing!)
 */
export function createParkBenchGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Five spaced seat boards replace the old three-piece slab-like seat.
  for (let i = 0; i < 5; i++) {
    const slat = new THREE.BoxGeometry(2.08, 0.065, 0.105, 5, 1, 2);
    slat.translate(0, 0.48, -0.22 + i * 0.105);
    const shapedSlat = perturbGeometryWatertight(slat, {
      amplitudeX: 0.006, amplitudeY: 0.004, amplitudeZ: 0.006, seed: 1211 + i * 7,
    });
    parts.push(shapedSlat);
  }

  // Three reclined back boards with separate visible gaps.
  for (let i = 0; i < 3; i++) {
    const back = new THREE.BoxGeometry(2.08, 0.135, 0.065, 4, 1, 1);
    back.rotateX(-0.16);
    back.translate(0, 0.69 + i * 0.185, -0.34 - i * 0.045);
    const shapedBack = perturbGeometryWatertight(back, {
      amplitudeX: 0.005, amplitudeY: 0.004, amplitudeZ: 0.005, seed: 1277 + i * 11,
    });
    parts.push(shapedBack);
  }

  // Tubular cast-iron side frames have a curved rear support and a softened armrest.
  for (const sx of [-0.88, 0.88]) {
    const sideFrame = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.08, 0.20),
      new THREE.Vector3(sx, 0.44, 0.20),
      new THREE.Vector3(sx, 0.52, -0.04),
      new THREE.Vector3(sx, 0.84, -0.30),
      new THREE.Vector3(sx, 1.02, -0.43),
    ]);
    parts.push(new THREE.TubeGeometry(sideFrame, 16, 0.045, 8, false));
    const frontFoot = new THREE.CylinderGeometry(0.055, 0.07, 0.44, 8);
    frontFoot.translate(sx, 0.24, 0.19);
    parts.push(frontFoot);
    const armPad = new THREE.CapsuleGeometry(0.045, 0.32, 4, 8);
    armPad.rotateZ(Math.PI / 2);
    armPad.translate(sx, 0.68, -0.04);
    parts.push(armPad);
  }

  const seatRail = new THREE.BoxGeometry(1.72, 0.075, 0.13);
  seatRail.translate(0, 0.34, 0.0);
  const rearRail = new THREE.BoxGeometry(1.72, 0.07, 0.09);
  rearRail.translate(0, 0.55, -0.28);
  parts.push(seatRail, rearRail);

  // Small fasteners read as repeated fixings when viewed from walking height.
  for (let i = 0; i < 5; i++) {
    const z = -0.22 + i * 0.105;
    for (const x of [-0.78, 0.78]) {
      const bolt = new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8);
      bolt.translate(x, 0.52, z);
      parts.push(bolt);
    }
  }
  for (let i = 0; i < 3; i++) {
    const y = 0.69 + i * 0.185;
    for (const x of [-0.78, 0.78]) {
      const bolt = new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8);
      bolt.rotateX(Math.PI / 2);
      bolt.translate(x, y, -0.30 - i * 0.045);
      parts.push(bolt);
    }
  }

  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.userData.bench = true;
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
  for (const side of [-1, 1]) {
    const nozzle = new THREE.CylinderGeometry(0.065, 0.078, 0.28, 10);
    nozzle.rotateZ(side * Math.PI / 2);
    nozzle.translate(side * 0.19, 0.55, 0);
    const cap = new THREE.CylinderGeometry(0.09, 0.09, 0.045, 10);
    cap.rotateZ(Math.PI / 2);
    cap.translate(side * 0.34, 0.55, 0);
    const chainLink = new THREE.TorusGeometry(0.045, 0.012, 5, 10);
    chainLink.rotateY(Math.PI / 2);
    chainLink.translate(side * 0.28, 0.43, 0.10);
    parts.push(nozzle, cap, chainLink);
  }
  for (let bolt = 0; bolt < 8; bolt++) {
    const a = (bolt / 8) * Math.PI * 2;
    const fastener = new THREE.SphereGeometry(0.025, 6, 5);
    fastener.translate(Math.cos(a) * 0.205, 0.12, Math.sin(a) * 0.205);
    parts.push(fastener);
  }
  parts.push(base, barrel, collar, bonnet, nut);
  const merged = safeMergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Instance colour tints the blooms only; leaves and stems stay green. */
export function createWildflowerMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `#include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb = mix( vec3( 0.045, 0.11, 0.02 ) * ( 0.6 + position.y * 1.6 ), vColor.rgb, step( 6.0, uv.x ) );
      #endif`
    );
  };
  material.customProgramCacheKey = () => 'wildflower';
  return material;
}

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

/**
 * Generates a rich suite of architectural building geometries with fine structural relief
 * (normalized to unit footprint ~1x1x1 with bottom-center pivot at y=0) so cities
 * have deep mullions, colonnades, cornices, dormers, and setbacks while keeping draw calls ultra-low via InstancedMesh!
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
  /** Heavy stepped concrete tower with deep slab edges, vertical fins and recessed bays */
  brutalistTower: THREE.BufferGeometry;
  /** Setback mid-rise with layered terraces, roof gardens and pronounced floor plates */
  terracedMidrise: THREE.BufferGeometry;
  /** Gothic civic block with buttresses, lancet ribs and corner pinnacles */
  gothicCivic: THREE.BufferGeometry;
  /** Octagonal glass atrium tower with exposed vertical fins and floor bands */
  glassAtrium: THREE.BufferGeometry;
  /** Offset high-rise volumes with deep wraparound terrace plates */
  terraceTower: THREE.BufferGeometry;
  dispose: () => void;
}

function subdivideGeometryForSurfaceRelief(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = source.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position) return source.clone();
  const sourceIndex = source.index;
  const triangleCount = (sourceIndex ? sourceIndex.count : position.count) / 3;
  if (!Number.isInteger(triangleCount) || triangleCount <= 0) return source.clone();

  const attributes = Object.entries(source.attributes) as Array<[string, THREE.BufferAttribute]>;
  const output = new Map<string, number[]>();
  for (const [name] of attributes) output.set(name, []);

  const readIndex = (vertex: number) => sourceIndex ? sourceIndex.getX(vertex) : vertex;
  const midpoint = (a: number, b: number) => ({ a, b, t: 0.5 });
  type VertexRef = number | { a: number; b: number; t: number };
  const faces: Array<[VertexRef, VertexRef, VertexRef]> = [];
  for (let tri = 0; tri < triangleCount; tri++) {
    const a = readIndex(tri * 3);
    const b = readIndex(tri * 3 + 1);
    const c = readIndex(tri * 3 + 2);
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    faces.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
  }

  for (const face of faces) {
    for (const ref of face) {
      for (const [name, attr] of attributes) {
        const values = output.get(name)!;
        for (let component = 0; component < attr.itemSize; component++) {
          if (typeof ref === 'number') values.push(attr.getComponent(ref, component));
          else values.push(THREE.MathUtils.lerp(
            attr.getComponent(ref.a, component),
            attr.getComponent(ref.b, component),
            ref.t
          ));
        }
      }
    }
  }

  const result = new THREE.BufferGeometry();
  for (const [name, attr] of attributes) {
    result.setAttribute(name, new THREE.Float32BufferAttribute(output.get(name)!, attr.itemSize));
  }
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

export function applyModelSurfaceRelief(root: THREE.Object3D, seed: number): void {
  let index = 0;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || !mesh.geometry || !mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const hasRoughSurface = materials.some((material) => {
      const standard = material as THREE.MeshStandardMaterial;
      return standard.isMeshStandardMaterial && !standard.transparent && standard.roughness >= 0.48 && standard.metalness < 0.72;
    });
    if (!hasRoughSurface) return;
    const source = mesh.geometry;
    const positions = source.getAttribute('position');
    if (!positions || positions.count < 3 || source.groups.length > 0 || Object.keys(source.morphAttributes).length > 0) return;
    // Low-poly primitives such as boxes and simple furniture panels previously
    // skipped relief entirely. A single triangle split gives them enough vertices
    // for small, watertight weathering without turning dense meshes into heavy assets.
    let refined = positions.count < 72 ? subdivideGeometryForSurfaceRelief(source) : source.clone();
    refined.computeBoundingBox();
    const bounds = refined.boundingBox;
    if (!bounds) {
      refined.dispose();
      return;
    }
    const size = bounds.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z);
    if (span < 0.5) {
      refined.dispose();
      return;
    }
    // Relief scales with the asset rather than applying the same nearly invisible
    // displacement to every mesh. Small props retain fine edge wear; large masonry
    // and rock masses receive readable broad-form variation.
    const isLargeMass = span > 18;
    const relief = Math.min(isLargeMass ? 0.16 : 0.085, Math.max(0.0025, span * (isLargeMass ? 0.0028 : 0.00235)));
    perturbGeometryWatertight(refined, {
      amplitudeX: relief,
      amplitudeY: relief * 0.72,
      amplitudeZ: relief,
      seed: seed + index * 37,
      keepBottomFlat: true,
      bottomThreshold: bounds.min.y + Math.max(0.002, span * 0.003),
    });
    refined.userData.__terraSurfaceRelief = true;
    mesh.geometry = refined;
    index++;
  });
}

function addArchitecturalSurfaceRelief(
  geometry: THREE.BufferGeometry,
  floors: number,
  roofLine: number,
  profile: 'building' | 'industrial' | 'mechanical' = 'building'
): void {
  const top = roofLine;
  const detailParts: THREE.BufferGeometry[] = [];
  if (profile === 'mechanical') {
    for (const x of [-0.32, 0, 0.32]) {
      const pipe = new THREE.CylinderGeometry(0.012, 0.016, 0.72, 7);
      pipe.translate(x, 0.36, -0.34);
      detailParts.push(pipe);
    }
    for (const z of [-0.28, 0.28]) {
      const rail = new THREE.BoxGeometry(0.82, 0.022, 0.025);
      rail.translate(0, 0.12, z);
      detailParts.push(rail);
    }
    for (const x of [-0.24, 0.24]) {
      const vent = new THREE.BoxGeometry(0.18, 0.055, 0.16);
      vent.translate(x, top * 0.78, 0.16);
      detailParts.push(vent);
    }
  } else {
    for (let floor = 1; floor < floors; floor++) {
      const y = THREE.MathUtils.lerp(0.10, top - 0.07, floor / floors);
      detailParts.push(
        new THREE.BoxGeometry(1.035, 0.018, 0.034),
        new THREE.BoxGeometry(1.035, 0.018, 0.034),
        new THREE.BoxGeometry(0.034, 0.018, 1.035),
        new THREE.BoxGeometry(0.034, 0.018, 1.035)
      );
      detailParts[detailParts.length - 4].translate(0, y, 0.492);
      detailParts[detailParts.length - 3].translate(0, y, -0.492);
      detailParts[detailParts.length - 2].translate(0.492, y, 0);
      detailParts[detailParts.length - 1].translate(-0.492, y, 0);
      if (profile === 'building') {
        for (const x of [-0.28, 0, 0.28]) {
          const sillFront = new THREE.BoxGeometry(0.17, 0.012, 0.022);
          sillFront.translate(x, y + 0.055, 0.505);
          const sillSide = new THREE.BoxGeometry(0.022, 0.012, 0.17);
          sillSide.translate(0.505, y + 0.055, x);
          detailParts.push(sillFront, sillSide);
        }
        // Deep window reveals and lintels give the existing building archetypes
        // a readable facade profile instead of relying on a flat shader overlay.
        for (const x of [-0.25, 0.25]) {
          for (const face of [-1, 1]) {
            const jambA = new THREE.BoxGeometry(0.014, 0.13, 0.026);
            jambA.translate(x - 0.078, y + 0.11, face * 0.505);
            const jambB = new THREE.BoxGeometry(0.014, 0.13, 0.026);
            jambB.translate(x + 0.078, y + 0.11, face * 0.505);
            const lintel = new THREE.BoxGeometry(0.17, 0.014, 0.026);
            lintel.translate(x, y + 0.175, face * 0.505);
            detailParts.push(jambA, jambB, lintel);

            const sideJambA = new THREE.BoxGeometry(0.026, 0.13, 0.014);
            sideJambA.translate(face * 0.505, y + 0.11, x - 0.078);
            const sideJambB = new THREE.BoxGeometry(0.026, 0.13, 0.014);
            sideJambB.translate(face * 0.505, y + 0.11, x + 0.078);
            const sideLintel = new THREE.BoxGeometry(0.026, 0.014, 0.17);
            sideLintel.translate(face * 0.505, y + 0.175, x);
            detailParts.push(sideJambA, sideJambB, sideLintel);
          }
        }
      }
    }
    for (const x of [-0.47, 0.47]) {
      for (const z of [-0.47, 0.47]) {
        const pier = new THREE.BoxGeometry(0.028, top, 0.028);
        pier.translate(x, top * 0.5, z);
        detailParts.push(pier);
      }
    }
    if (profile === 'building') {
      const cornice = new THREE.BoxGeometry(1.045, 0.026, 1.045);
      cornice.translate(0, top - 0.012, 0);
      detailParts.push(cornice);
    }
  }
  if (detailParts.length === 0) return;
  const merged = safeMergeGeometries([geometry, ...detailParts]);
  geometry.copy(merged);
  merged.dispose();
  detailParts.forEach((part) => part.dispose());
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

export function createImperfectBuildingArchetypes(): ImperfectBuildingArchetypes {
  // 1. Chamfered Tower Shaft (deep facade mullions, corner chamfer piers, setback bay wings, spandrel ledges & crown spire)
  const towerParts: THREE.BufferGeometry[] = [];
  const mainShaft = new THREE.BoxGeometry(0.90, 0.94, 0.88);
  mainShaft.translate(0, 0.47, 0);
  const bayWingFront = new THREE.BoxGeometry(0.46, 0.88, 0.96);
  bayWingFront.translate(0.14, 0.44, 0.0);
  const bayWingSide = new THREE.BoxGeometry(0.96, 0.82, 0.42);
  bayWingSide.translate(0.0, 0.41, -0.12);
  towerParts.push(mainShaft, bayWingFront, bayWingSide);

  for (let m = -0.32; m <= 0.32; m += 0.16) {
    const finX = new THREE.BoxGeometry(0.032, 0.92, 0.94);
    finX.translate(m, 0.46, 0);
    const finZ = new THREE.BoxGeometry(0.94, 0.92, 0.032);
    finZ.translate(0, 0.46, m);
    towerParts.push(finX, finZ);
  }
  for (const cx of [-0.44, 0.44]) {
    for (const cz of [-0.43, 0.43]) {
      const col = new THREE.CylinderGeometry(0.055, 0.065, 0.95, 12);
      col.translate(cx, 0.475, cz);
      towerParts.push(col);
    }
  }
  for (const by of [0.24, 0.48, 0.72, 0.94]) {
    const belt = new THREE.BoxGeometry(0.99, 0.026, 0.97);
    belt.translate(0, by, 0);
    towerParts.push(belt);
  }
  const crownTier1 = new THREE.BoxGeometry(0.72, 0.07, 0.70);
  crownTier1.translate(-0.04, 0.985, -0.02);
  const crownDome = new THREE.CylinderGeometry(0.18, 0.28, 0.08, 14);
  crownDome.translate(-0.04, 1.05, -0.02);
  towerParts.push(crownTier1, crownDome);

  const chamferedTower = safeMergeGeometries(towerParts);
  towerParts.forEach((p) => p.dispose());

  // 2. Architectural Masonry Podium (granite plinth, colonnade pilasters, arched loggia piers, window hoods & dentil cornice)
  const podBase = new THREE.BoxGeometry(1.02, 0.18, 1.02);
  podBase.translate(0, 0.09, 0);
  const podBody = new THREE.BoxGeometry(0.92, 0.74, 0.92);
  podBody.translate(0, 0.55, 0);
  const podBelt = new THREE.BoxGeometry(1.00, 0.035, 1.00);
  podBelt.translate(0, 0.34, 0);
  const podCornice = new THREE.BoxGeometry(1.05, 0.065, 1.05);
  podCornice.translate(0, 0.95, 0);
  const podParapet = new THREE.BoxGeometry(0.98, 0.045, 0.98);
  podParapet.translate(0, 1.00, 0);
  const podParts: THREE.BufferGeometry[] = [podBase, podBody, podBelt, podCornice, podParapet];

  for (const px of [-0.45, -0.15, 0.15, 0.45]) {
    for (const pz of [-0.45, 0.45]) {
      const colA = new THREE.CylinderGeometry(0.042, 0.05, 0.90, 10);
      colA.translate(px, 0.47, pz);
      const colB = new THREE.CylinderGeometry(0.042, 0.05, 0.90, 10);
      colB.translate(pz, 0.47, px);
      podParts.push(colA, colB);
    }
  }
  const weatheredPodium = safeMergeGeometries(podParts);
  podParts.forEach((p) => p.dispose());

  // 3. Detailed Gabled Townhouse / Brownstone (molded bay windows, pitched gable roof, dual dormers, chimney pots & front stoop with railings)
  const houseBody = new THREE.BoxGeometry(0.92, 0.72, 0.88);
  houseBody.translate(0, 0.36, 0);
  const foundationPlinth = new THREE.BoxGeometry(0.98, 0.12, 0.94);
  foundationPlinth.translate(0, 0.06, 0);
  const frontBay = new THREE.CylinderGeometry(0.19, 0.20, 0.64, 8);
  frontBay.translate(-0.21, 0.36, 0.43);
  const bayCap = new THREE.ConeGeometry(0.22, 0.14, 8);
  bayCap.translate(-0.21, 0.75, 0.43);
  const eaveTrim = new THREE.BoxGeometry(1.02, 0.045, 0.98);
  eaveTrim.translate(0, 0.73, 0);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.54, 0);
  gableShape.lineTo(0.54, 0);
  gableShape.lineTo(0.0, 0.30);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, {
    depth: 0.98,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
    steps: 1,
  });
  roofGeo.translate(0, 0.74, -0.49);

  const dormer = new THREE.BoxGeometry(0.22, 0.16, 0.26);
  dormer.translate(0.18, 0.86, 0.26);
  const dormerRoof = new THREE.ConeGeometry(0.17, 0.11, 4);
  dormerRoof.rotateY(Math.PI * 0.25);
  dormerRoof.translate(0.18, 0.98, 0.26);

  // Recessed window openings with projecting stone sills and lintels on the street face.
  const townhouseWindowParts: THREE.BufferGeometry[] = [];
  for (const wx of [-0.30, 0.30]) {
    for (const wy of [0.27, 0.56]) {
      const recess = new THREE.BoxGeometry(0.22, 0.19, 0.035);
      recess.translate(wx, wy, 0.452);
      const sill = new THREE.BoxGeometry(0.28, 0.035, 0.075);
      sill.translate(wx, wy - 0.12, 0.465);
      const lintel = new THREE.BoxGeometry(0.28, 0.035, 0.075);
      lintel.translate(wx, wy + 0.12, 0.465);
      const mullion = new THREE.BoxGeometry(0.018, 0.19, 0.045);
      mullion.translate(wx, wy, 0.468);
      const transom = new THREE.BoxGeometry(0.22, 0.016, 0.045);
      transom.translate(wx, wy + 0.005, 0.468);
      townhouseWindowParts.push(recess, sill, lintel, mullion, transom);
    }
  }
  const entryDoor = new THREE.BoxGeometry(0.18, 0.34, 0.045);
  entryDoor.translate(0.18, 0.19, 0.466);
  const doorPanel = new THREE.BoxGeometry(0.12, 0.12, 0.02);
  doorPanel.translate(0.18, 0.25, 0.495);
  const doorKnob = new THREE.SphereGeometry(0.018, 6, 5);
  doorKnob.translate(0.24, 0.18, 0.50);
  townhouseWindowParts.push(entryDoor, doorPanel, doorKnob);

  // Paired cornice bands and roof edge fascia add a layered silhouette when viewed from above.
  const fasciaFront = new THREE.BoxGeometry(1.04, 0.035, 0.055);
  fasciaFront.translate(0, 0.765, 0.49);
  const fasciaBack = new THREE.BoxGeometry(1.04, 0.035, 0.055);
  fasciaBack.translate(0, 0.765, -0.49);
  townhouseWindowParts.push(fasciaFront, fasciaBack);

  const chimney = new THREE.BoxGeometry(0.14, 0.32, 0.14);
  chimney.translate(-0.26, 0.94, -0.14);
  const chimneyCap = new THREE.BoxGeometry(0.18, 0.035, 0.18);
  chimneyCap.translate(-0.26, 1.10, -0.14);
  const chimneyPot = new THREE.CylinderGeometry(0.035, 0.042, 0.09, 10);
  chimneyPot.translate(-0.26, 1.15, -0.14);

  const frontStoop = new THREE.BoxGeometry(0.30, 0.11, 0.18);
  frontStoop.translate(0.18, 0.055, 0.50);
  const porchCanopy = new THREE.CylinderGeometry(0.18, 0.18, 0.34, 12, 1, false, 0, Math.PI);
  porchCanopy.rotateZ(Math.PI / 2);
  porchCanopy.scale(1, 0.45, 0.65);
  porchCanopy.translate(0.18, 0.35, 0.49);

  const townhouseParts: THREE.BufferGeometry[] = [
    houseBody,
    foundationPlinth,
    frontBay,
    bayCap,
    eaveTrim,
    roofGeo,
    dormer,
    dormerRoof,
    chimney,
    chimneyCap,
    chimneyPot,
    frontStoop,
    porchCanopy,
    ...townhouseWindowParts,
  ];
  for (const px of [0.06, 0.30]) {
    const col = new THREE.CylinderGeometry(0.022, 0.026, 0.26, 10);
    col.translate(px, 0.22, 0.55);
    townhouseParts.push(col);
  }
  const gabledTownhouse = safeMergeGeometries(townhouseParts);
  townhouseParts.forEach((p) => p.dispose());

  // 4. Industrial Sawtooth Warehouse (brick hall with pilasters, 3 sawtooth skylight ridges, rooftop ventilator turbines & loading dock)
  const whBody = new THREE.BoxGeometry(0.96, 0.72, 0.92);
  whBody.translate(0, 0.36, 0);
  const whParts: THREE.BufferGeometry[] = [whBody];
  for (let p = -0.38; p <= 0.38; p += 0.253) {
    const pil = new THREE.BoxGeometry(0.045, 0.74, 0.96);
    pil.translate(p, 0.37, 0);
    whParts.push(pil);
  }
  for (let i = -1; i <= 1; i++) {
    const tooth = new THREE.Shape();
    tooth.moveTo(-0.16, 0);
    tooth.lineTo(0.16, 0);
    tooth.lineTo(-0.11, 0.24);
    tooth.closePath();
    const tGeo = new THREE.ExtrudeGeometry(tooth, {
      depth: 0.90,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    tGeo.translate(i * 0.31, 0.72, -0.45);
    whParts.push(tGeo);

    const turbine = new THREE.CylinderGeometry(0.055, 0.04, 0.11, 12);
    turbine.translate(i * 0.31 - 0.08, 0.97, 0.12 * i);
    whParts.push(turbine);
  }
  const awning = new THREE.BoxGeometry(0.50, 0.05, 0.24);
  awning.rotateX(0.12);
  awning.translate(0.15, 0.37, 0.52);
  const dock = new THREE.BoxGeometry(0.58, 0.12, 0.20);
  dock.translate(0.15, 0.06, 0.51);
  whParts.push(awning, dock);
  const sawtoothWarehouse = safeMergeGeometries(whParts);
  whParts.forEach((p) => p.dispose());

  // 5. Detailed Rooftop Mechanical Clutter (smooth 16-segment cedar water tank, steel trestle legs, twin HVAC fan shrouds & bulkhead)
  const bulkhead = new THREE.BoxGeometry(0.52, 0.68, 0.46);
  bulkhead.translate(-0.14, 0.34, -0.08);
  const bulkheadCap = new THREE.BoxGeometry(0.58, 0.05, 0.52);
  bulkheadCap.translate(-0.14, 0.70, -0.08);
  const tankLegs = new THREE.CylinderGeometry(0.12, 0.17, 0.36, 12);
  tankLegs.translate(0.28, 0.18, 0.22);
  const tankBody = new THREE.CylinderGeometry(0.18, 0.18, 0.42, 16);
  tankBody.translate(0.28, 0.53, 0.22);
  const tankRoof = new THREE.ConeGeometry(0.21, 0.18, 16);
  tankRoof.translate(0.28, 0.83, 0.22);
  const hvac = new THREE.BoxGeometry(0.34, 0.24, 0.28);
  hvac.translate(0.22, 0.12, -0.24);
  const fanShroud = new THREE.CylinderGeometry(0.11, 0.12, 0.08, 14);
  fanShroud.translate(0.22, 0.27, -0.24);
  const rooftopParts = [bulkhead, bulkheadCap, tankLegs, tankBody, tankRoof, hvac, fanShroud];
  const rooftopClutter = safeMergeGeometries(rooftopParts);
  rooftopParts.forEach((p) => p.dispose());

  // 6. Mediterranean / Desert Vernacular Terraced Stucco Villa (arched colonnade pillars, barrel-tile hip roof & loggia terrace)
  const vBase = new THREE.BoxGeometry(0.94, 0.64, 0.92);
  vBase.translate(0, 0.32, 0);
  const vUpper = new THREE.BoxGeometry(0.56, 0.34, 0.56);
  vUpper.translate(-0.15, 0.81, -0.13);
  const vParapet = new THREE.BoxGeometry(1.00, 0.06, 0.98);
  vParapet.translate(0, 0.66, 0);
  const vHipRoof = new THREE.ConeGeometry(0.46, 0.16, 4);
  vHipRoof.rotateY(Math.PI * 0.25);
  vHipRoof.translate(-0.15, 1.05, -0.13);
  const vBalcony = new THREE.BoxGeometry(0.46, 0.055, 0.24);
  vBalcony.translate(0.20, 0.38, 0.51);
  const villaParts: THREE.BufferGeometry[] = [vBase, vUpper, vParapet, vHipRoof, vBalcony];
  for (const cx of [-0.02, 0.20, 0.40]) {
    const pillar = new THREE.CylinderGeometry(0.032, 0.038, 0.36, 12);
    pillar.translate(cx, 0.18, 0.56);
    villaParts.push(pillar);
  }
  const stuccoVilla = safeMergeGeometries(villaParts);
  villaParts.forEach((p) => p.dispose());

  // 7. 4-tier Setback Art Deco Skyscraper (fluted vertical piers, stepped setbacks, cylindrical lantern & needle spire)
  const decoTier1 = new THREE.BoxGeometry(0.94, 0.52, 0.92);
  decoTier1.translate(0, 0.26, 0);
  const decoCornice1 = new THREE.BoxGeometry(1.00, 0.035, 0.98);
  decoCornice1.translate(0, 0.53, 0);
  const decoTier2 = new THREE.BoxGeometry(0.74, 0.26, 0.72);
  decoTier2.translate(0, 0.67, 0);
  const decoCornice2 = new THREE.BoxGeometry(0.79, 0.03, 0.77);
  decoCornice2.translate(0, 0.81, 0);
  const decoCrown = new THREE.BoxGeometry(0.50, 0.14, 0.50);
  decoCrown.translate(0, 0.89, 0);
  const decoLantern = new THREE.CylinderGeometry(0.12, 0.21, 0.11, 16);
  decoLantern.translate(0, 1.01, 0);
  const decoSpire = new THREE.ConeGeometry(0.06, 0.16, 14);
  decoSpire.translate(0, 1.14, 0);
  const decoParts: THREE.BufferGeometry[] = [
    decoTier1,
    decoCornice1,
    decoTier2,
    decoCornice2,
    decoCrown,
    decoLantern,
    decoSpire,
  ];
  for (const fx of [-0.28, 0.0, 0.28]) {
    const finA = new THREE.BoxGeometry(0.04, 0.80, 0.96);
    finA.translate(fx, 0.40, 0);
    const finB = new THREE.BoxGeometry(0.96, 0.80, 0.04);
    finB.translate(0, 0.40, fx);
    decoParts.push(finA, finB);
  }
  const steppedArtDeco = safeMergeGeometries(decoParts);
  decoParts.forEach((p) => p.dispose());

  // 8. Vernacular Desert Adobe & Thatch Hut (hand-formed rounded mud-brick walls, 12-segment corner buttresses, timber vigas & smooth horno oven)
  const hutMain = new THREE.BoxGeometry(0.84, 0.72, 0.78, 6, 4, 6);
  hutMain.translate(0, 0.36, -0.04);
  perturbGeometryWatertight(hutMain, {
    amplitudeX: 0.024,
    amplitudeY: 0.016,
    amplitudeZ: 0.024,
    seed: 771,
    keepBottomFlat: true,
    taperTop: 0.08,
  });
  const hutParts: THREE.BufferGeometry[] = [hutMain];
  for (const bx of [-0.40, 0.40]) {
    for (const bz of [-0.41, 0.33]) {
      const buttress = new THREE.CylinderGeometry(0.065, 0.115, 0.76, 12);
      buttress.translate(bx, 0.38, bz);
      hutParts.push(buttress);
    }
  }
  const hutRoofCap = new THREE.CylinderGeometry(0.36, 0.49, 0.12, 16);
  hutRoofCap.scale(1.05, 1.0, 0.95);
  hutRoofCap.translate(0, 0.76, -0.04);
  hutParts.push(hutRoofCap);
  for (let vx = -0.30; vx <= 0.30; vx += 0.20) {
    const viga = new THREE.CylinderGeometry(0.024, 0.028, 0.96, 8);
    viga.rotateX(Math.PI / 2);
    viga.translate(vx, 0.65, -0.03);
    hutParts.push(viga);
  }
  const reedShade = new THREE.BoxGeometry(0.76, 0.04, 0.34, 4, 1, 2);
  reedShade.rotateX(0.16);
  reedShade.translate(0, 0.56, 0.48);
  hutParts.push(reedShade);
  for (const px of [-0.32, 0.32]) {
    const pole = new THREE.CylinderGeometry(0.025, 0.032, 0.55, 10);
    pole.translate(px, 0.275, 0.61);
    hutParts.push(pole);
  }
  const hornoDome = new THREE.SphereGeometry(0.18, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hornoDome.translate(0.46, 0.06, 0.18);
  const hornoPlinth = new THREE.CylinderGeometry(0.19, 0.21, 0.12, 14);
  hornoPlinth.translate(0.46, 0.06, 0.18);
  hutParts.push(hornoDome, hornoPlinth);

  const desertAdobeHut = safeMergeGeometries(hutParts);
  hutParts.forEach((p) => p.dispose());

  // Brutalist tower: deep floor plates, vertical piers and inset facade bays.
  const brutalistParts: THREE.BufferGeometry[] = [];
  const brutalistCore = new THREE.BoxGeometry(0.82, 0.94, 0.82);
  brutalistCore.translate(0, 0.47, 0);
  brutalistParts.push(brutalistCore);
  for (const y of [0.12, 0.31, 0.50, 0.69, 0.88]) {
    const slab = new THREE.BoxGeometry(1.0, 0.045, 1.0);
    slab.translate(0, y, 0);
    brutalistParts.push(slab);
  }
  for (const x of [-0.43, -0.22, 0.22, 0.43]) {
    const fin = new THREE.BoxGeometry(0.055, 0.96, 0.94);
    fin.translate(x, 0.48, 0);
    brutalistParts.push(fin);
  }
  for (const z of [-0.43, 0.43]) {
    const spine = new THREE.BoxGeometry(0.94, 0.96, 0.055);
    spine.translate(0, 0.48, z);
    brutalistParts.push(spine);
  }
  const brutalistTower = safeMergeGeometries(brutalistParts);
  brutalistParts.forEach((part) => part.dispose());

  // Terraced mid-rise: offset upper volumes, roof decks and thick balcony bands.
  const terraceParts: THREE.BufferGeometry[] = [];
  const lowerWing = new THREE.BoxGeometry(0.96, 0.54, 0.96);
  lowerWing.translate(0, 0.27, 0);
  const upperWing = new THREE.BoxGeometry(0.72, 0.38, 0.74);
  upperWing.translate(0.08, 0.73, -0.04);
  const crown = new THREE.BoxGeometry(0.46, 0.12, 0.48);
  crown.translate(-0.06, 0.98, 0.05);
  terraceParts.push(lowerWing, upperWing, crown);
  for (const y of [0.16, 0.34, 0.52, 0.70, 0.88]) {
    const frontDeck = new THREE.BoxGeometry(1.04, 0.035, 0.16);
    frontDeck.translate(0, y, 0.49);
    const sideDeck = new THREE.BoxGeometry(0.16, 0.035, 0.96);
    sideDeck.translate(0.49, y, 0);
    terraceParts.push(frontDeck, sideDeck);
  }
  const terracedMidrise = safeMergeGeometries(terraceParts);
  terraceParts.forEach((part) => part.dispose());

  // Gothic civic archetype: deep buttresses, pointed roofline and corner pinnacles.
  const gothicParts: THREE.BufferGeometry[] = [];
  const gothicBody = new THREE.BoxGeometry(0.84, 0.78, 0.84, 4, 3, 4);
  gothicBody.translate(0, 0.39, 0);
  gothicParts.push(gothicBody);
  for (const x of [-0.43, 0.43]) for (const z of [-0.43, 0.43]) {
    const buttress = new THREE.BoxGeometry(0.13, 0.98, 0.13);
    buttress.translate(x, 0.49, z); gothicParts.push(buttress);
    const pinnacle = new THREE.ConeGeometry(0.10, 0.22, 4);
    pinnacle.translate(x, 1.08, z); gothicParts.push(pinnacle);
  }
  for (const z of [-0.445, 0.445]) {
    for (const x of [-0.28, 0, 0.28]) {
      const lancet = new THREE.BoxGeometry(0.10, 0.62, 0.035);
      lancet.translate(x, 0.48, z); gothicParts.push(lancet);
      const hood = new THREE.ConeGeometry(0.075, 0.16, 4);
      hood.rotateZ(Math.PI); hood.translate(x, 0.87, z); gothicParts.push(hood);
    }
  }
  const gothicCornice = new THREE.BoxGeometry(1.02, 0.055, 1.02);
  gothicCornice.translate(0, 0.91, 0); gothicParts.push(gothicCornice);
  const gothicCivic = safeMergeGeometries(gothicParts);
  gothicParts.forEach((part) => part.dispose());

  // Glass atrium archetype: tapered octagonal curtain wall, floor spandrels and external fins.
  const atriumParts: THREE.BufferGeometry[] = [];
  const atriumCore = new THREE.CylinderGeometry(0.42, 0.56, 0.94, 8, 3, false);
  atriumCore.translate(0, 0.47, 0); atriumParts.push(atriumCore);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const fin = new THREE.BoxGeometry(0.045, 0.98, 0.08);
    fin.rotateY(a);
    fin.translate(Math.sin(a) * 0.48, 0.49, Math.cos(a) * 0.48);
    atriumParts.push(fin);
  }
  for (const y of [0.12, 0.30, 0.48, 0.66, 0.84, 0.98]) {
    const band = new THREE.TorusGeometry(0.49 - y * 0.08, 0.025, 5, 8);
    band.rotateX(Math.PI / 2); band.translate(0, y, 0); atriumParts.push(band);
  }
  const atriumCrown = new THREE.CylinderGeometry(0.16, 0.30, 0.15, 8);
  atriumCrown.translate(0, 1.04, 0); atriumParts.push(atriumCrown);
  const glassAtrium = safeMergeGeometries(atriumParts);
  atriumParts.forEach((part) => part.dispose());

  // Offset terrace tower: three asymmetrical masses with projecting floor plates.
  const terraceTowerParts: THREE.BufferGeometry[] = [];
  const massA = new THREE.BoxGeometry(0.92, 0.42, 0.90); massA.translate(-0.02, 0.21, 0);
  const massB = new THREE.BoxGeometry(0.68, 0.34, 0.70); massB.translate(0.11, 0.59, -0.06);
  const massC = new THREE.BoxGeometry(0.42, 0.20, 0.46); massC.translate(-0.08, 0.86, 0.10);
  terraceTowerParts.push(massA, massB, massC);
  for (const y of [0.12, 0.34, 0.54, 0.73, 0.96]) {
    const front = new THREE.BoxGeometry(1.04, 0.035, 0.16); front.translate(0, y, 0.47);
    const side = new THREE.BoxGeometry(0.16, 0.035, 0.98); side.translate(0.48, y, 0);
    terraceTowerParts.push(front, side);
  }
  const terraceTower = safeMergeGeometries(terraceTowerParts);
  terraceTowerParts.forEach((part) => part.dispose());


  // Apply the same physical-detail pass to every existing model family. This improves the actual instanced meshes rather than adding new archetype names.
  addArchitecturalSurfaceRelief(chamferedTower, 7, 0.94);
  addArchitecturalSurfaceRelief(weatheredPodium, 3, 0.96);
  addArchitecturalSurfaceRelief(gabledTownhouse, 3, 0.72);
  addArchitecturalSurfaceRelief(sawtoothWarehouse, 4, 0.76, 'industrial');
  addArchitecturalSurfaceRelief(rooftopClutter, 2, 0.82, 'mechanical');
  addArchitecturalSurfaceRelief(stuccoVilla, 3, 0.78);
  addArchitecturalSurfaceRelief(steppedArtDeco, 7, 1.14);
  addArchitecturalSurfaceRelief(desertAdobeHut, 2, 0.72);
  addArchitecturalSurfaceRelief(brutalistTower, 7, 0.94);
  addArchitecturalSurfaceRelief(terracedMidrise, 5, 1.02);
  addArchitecturalSurfaceRelief(gothicCivic, 4, 0.91);
  addArchitecturalSurfaceRelief(glassAtrium, 7, 1.04);
  addArchitecturalSurfaceRelief(terraceTower, 6, 1.0);

  return {
    chamferedTower,
    weatheredPodium,
    gabledTownhouse,
    sawtoothWarehouse,
    rooftopClutter,
    stuccoVilla,
    steppedArtDeco,
    desertAdobeHut,
    brutalistTower,
    terracedMidrise,
    gothicCivic,
    glassAtrium,
    terraceTower,
    dispose: () => {
      chamferedTower.dispose();
      weatheredPodium.dispose();
      gabledTownhouse.dispose();
      sawtoothWarehouse.dispose();
      rooftopClutter.dispose();
      stuccoVilla.dispose();
      steppedArtDeco.dispose();
      desertAdobeHut.dispose();
      brutalistTower.dispose();
      terracedMidrise.dispose();
      gothicCivic.dispose();
      glassAtrium.dispose();
      terraceTower.dispose();
    },
  };
}

/**
 * Creates a gnarled, asymmetrical organic tree trunk with root buttresses & curved limbs,
 * high-subdivision multi-lobe sculpted canopies, scalloped layered conifers, weeping willows,
 * curved fern fronds, ribbed saguaro cacti, multi-petal wildflowers, and woodland fungi colonies!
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
  // 1. Organically curved trunk with flared root buttresses and 4 sinuous primary/secondary limbs
  const trunkParts: THREE.BufferGeometry[] = [];
  const mainT = new THREE.CylinderGeometry(0.24, 0.62, 5.0, 14, 8);
  mainT.translate(0, 2.5, 0);
  const posT = mainT.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posT.count; i++) {
    const x = posT.getX(i);
    const y = posT.getY(i);
    const z = posT.getZ(i);
    const rootFlare = y < 1.1 ? (1.1 - y) * 0.36 * (0.6 + 0.4 * Math.cos(Math.atan2(z, x) * 4)) : 0;
    const bendX = Math.sin(y * 0.62) * 0.22;
    const bendZ = Math.cos(y * 0.48) * 0.15;
    posT.setX(i, x * (1 + rootFlare) + bendX);
    posT.setZ(i, z * (1 + rootFlare) + bendZ);
  }
  mainT.computeVertexNormals();
  trunkParts.push(mainT);

  const limbCurves = [
    [
      new THREE.Vector3(0.08, 3.1, 0.04),
      new THREE.Vector3(0.62, 3.95, 0.18),
      new THREE.Vector3(1.38, 4.85, 0.36),
    ],
    [
      new THREE.Vector3(-0.06, 2.85, -0.05),
      new THREE.Vector3(-0.58, 3.65, -0.28),
      new THREE.Vector3(-1.26, 4.55, -0.58),
    ],
    [
      new THREE.Vector3(0.04, 3.45, -0.08),
      new THREE.Vector3(0.28, 4.25, -0.62),
      new THREE.Vector3(0.56, 5.05, -1.18),
    ],
    [
      new THREE.Vector3(-0.05, 3.6, 0.08),
      new THREE.Vector3(-0.34, 4.35, 0.58),
      new THREE.Vector3(-0.72, 5.15, 1.12),
    ],
  ];
  for (let i = 0; i < limbCurves.length; i++) {
    const curve = new THREE.CatmullRomCurve3(limbCurves[i]);
    const limb = new THREE.TubeGeometry(curve, 8, i < 2 ? 0.16 : 0.13, 10, false);
    trunkParts.push(limb);
  }
  // Broad surface roots radiate from the trunk and taper into the forest floor.
  // Each root follows a shallow curved path instead of ending as a blunt cylinder.
  for (let rootIndex = 0; rootIndex < 7; rootIndex++) {
    const angle = (rootIndex / 7) * Math.PI * 2 + 0.17;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const rootCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx * 0.16, 0.42, dz * 0.16),
      new THREE.Vector3(dx * 0.58, 0.25, dz * 0.58),
      new THREE.Vector3(dx * 1.22, 0.08, dz * 1.22),
      new THREE.Vector3(dx * 1.72, -0.02, dz * 1.72),
    ]);
    const root = new THREE.TubeGeometry(rootCurve, 9, 0.19, 7, false);
    const rootPos = root.getAttribute('position') as THREE.BufferAttribute;
    for (let vertex = 0; vertex < rootPos.count; vertex++) {
      const t = vertex / Math.max(1, rootPos.count - 1);
      const taper = 1 - Math.pow(t, 1.35) * 0.82;
      rootPos.setXYZ(vertex, rootPos.getX(vertex) * taper, rootPos.getY(vertex), rootPos.getZ(vertex) * taper);
    }
    root.computeVertexNormals();
    trunkParts.push(root);
  }

  const trunk = safeMergeGeometries(trunkParts);
  trunkParts.forEach((p) => p.dispose());

  // 2. Smooth high-subdivision multi-lobe broad deciduous canopy (8 overlapping rounded foliage crowns, subdivision=2)
  const lobeSpecs: Array<[number, number, number, number, number, number]> = [
    [0.12, 6.15, -0.08, 2.75, 2.25, 2.65],
    [-1.48, 5.35, 0.82, 2.15, 1.82, 2.05],
    [1.52, 5.55, -0.72, 2.25, 1.80, 2.15],
    [-0.22, 7.55, 0.32, 2.05, 1.65, 1.95],
    [0.85, 6.75, 1.15, 1.85, 1.55, 1.82],
    [-1.12, 6.45, -1.05, 1.92, 1.60, 1.85],
    [1.25, 4.95, 0.95, 1.72, 1.42, 1.68],
    [-0.65, 4.85, -1.18, 1.75, 1.45, 1.72],
  ];
  const lobes = lobeSpecs.map(([x, y, z, sx, sy, sz], idx) => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return perturbGeometryWatertight(g, {
      amplitudeX: 0.28,
      amplitudeY: 0.24,
      amplitudeZ: 0.28,
      seed: 910 + idx * 23,
    });
  });
  let broadCanopy = safeMergeGeometries(lobes);
  lobes.forEach((l) => l.dispose());

  // Add actual leaf forms to the existing deciduous crown. The old lobed silhouette
  // remains the structural canopy; these deterministic low-poly leaves break up its
  // smooth surface at close range without creating extra draw calls.
  const leafDetailParts: THREE.BufferGeometry[] = [];
  const leafAxis = new THREE.Vector3(0, 1, 0);
  for (let lobe = 0; lobe < lobeSpecs.length; lobe++) {
    const [cx, cy, cz, rx, ry, rz] = lobeSpecs[lobe];
    const leafCount = lobe === 0 ? 24 : 15;
    for (let leafIndex = 0; leafIndex < leafCount; leafIndex++) {
      const u = (leafIndex + 0.5) / leafCount;
      const azimuth = leafIndex * 2.399963229728653 + lobe * 0.73;
      const vertical = 1 - 2 * u;
      const radial = Math.sqrt(Math.max(0, 1 - vertical * vertical));
      const nx = Math.cos(azimuth) * radial;
      const ny = vertical;
      const nz = Math.sin(azimuth) * radial;
      const jitter = (hash3f(leafIndex, lobe, 3, 1103) - 0.5) * 0.28;
      const surface = new THREE.Vector3(
        cx + nx * rx * (0.88 + jitter),
        cy + ny * ry * (0.88 + jitter),
        cz + nz * rz * (0.88 + jitter)
      );
      const outward = new THREE.Vector3(nx, ny, nz).normalize();
      const tangent = new THREE.Vector3(-Math.sin(azimuth), 0.22 + (hash3f(leafIndex, lobe, 5, 1117) - 0.5) * 0.3, Math.cos(azimuth)).normalize();
      const leaf = new THREE.SphereGeometry(1, 6, 4);
      const length = 0.24 + hash3f(leafIndex, lobe, 7, 1129) * 0.22;
      leaf.scale(0.065 + hash3f(leafIndex, lobe, 9, 1151) * 0.025, length, 0.035);
      const rotation = new THREE.Quaternion().setFromUnitVectors(leafAxis, tangent);
      leaf.applyQuaternion(rotation);
      leaf.translate(
        surface.x + outward.x * 0.10,
        surface.y + outward.y * 0.10,
        surface.z + outward.z * 0.10
      );
      leafDetailParts.push(leaf);
    }
  }
  const leafDetail = safeMergeGeometries(leafDetailParts);
  leafDetailParts.forEach((part) => part.dispose());
  const detailedCanopy = safeMergeGeometries([broadCanopy, leafDetail]);
  broadCanopy.dispose();
  leafDetail.dispose();
  broadCanopy = detailedCanopy;

  // 3. Layered scalloped conifer/pine canopy (5 overlapping high-segment drooping bough skirts instead of 7-sided cones!)
  const pineTierSpecs = [
    { r: 3.55, h: 3.4, y: 4.1, lobes: 7, seed: 941 },
    { r: 3.05, h: 3.2, y: 5.8, lobes: 7, seed: 947 },
    { r: 2.45, h: 3.0, y: 7.4, lobes: 6, seed: 953 },
    { r: 1.82, h: 2.7, y: 8.9, lobes: 6, seed: 959 },
    { r: 1.15, h: 2.4, y: 10.3, lobes: 5, seed: 965 },
  ];
  const pineTiers = pineTierSpecs.map((t) => {
    const g = new THREE.ConeGeometry(t.r, t.h, 18, 4);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ang = Math.atan2(vz, vx);
      const dist = Math.hypot(vx, vz);
      const rimFactor = THREE.MathUtils.clamp(dist / Math.max(0.01, t.r), 0, 1);
      const scallop = Math.cos(ang * t.lobes + t.seed) * 0.18 * rimFactor;
      const droop = -rimFactor * rimFactor * 0.42 + scallop * 0.35;
      pos.setXYZ(i, vx * (1 + scallop), vy + droop, vz * (1 + scallop));
    }
    g.translate(0, t.y, 0);
    return perturbGeometryWatertight(g, {
      amplitudeX: 0.22,
      amplitudeY: 0.18,
      amplitudeZ: 0.22,
      seed: t.seed,
    });
  });

  // Individual tapered needle sprays break up the tiered silhouette at close range.
  // Everything is merged into the existing canopy, keeping the same instanced draw-call count.
  const pineDetailParts: THREE.BufferGeometry[] = [...pineTiers];
  const pineUp = new THREE.Vector3(0, 1, 0);
  for (let tierIndex = 0; tierIndex < pineTierSpecs.length; tierIndex++) {
    const tier = pineTierSpecs[tierIndex];
    const ringRadius = tier.r * 0.59;
    for (let branch = 0; branch < 9; branch++) {
      const angle = (branch / 9) * Math.PI * 2 + tierIndex * 0.27;
      const origin = new THREE.Vector3(
        Math.cos(angle) * ringRadius * (0.94 + 0.06 * Math.sin(branch * 2.31 + tier.seed)),
        tier.y - tier.h * 0.16 + 0.06 * Math.sin(branch * 1.7),
        Math.sin(angle) * ringRadius * (0.94 + 0.06 * Math.sin(branch * 2.31 + tier.seed))
      );
      for (let needle = -1; needle <= 1; needle++) {
        const sprayAngle = angle + needle * 0.13;
        const direction = new THREE.Vector3(
          Math.cos(sprayAngle) * 0.84,
          -0.45 - Math.abs(needle) * 0.06,
          Math.sin(sprayAngle) * 0.84
        ).normalize();
        const foliage = new THREE.ConeGeometry(0.075 + (needle === 0 ? 0.018 : 0), 0.48, 5, 1);
        foliage.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(pineUp, direction));
        foliage.translate(
          origin.x + direction.x * 0.20,
          origin.y + direction.y * 0.20,
          origin.z + direction.z * 0.20
        );
        foliage.rotateY((branch * 0.71 + tierIndex) * 0.17);
        pineDetailParts.push(foliage);
      }
    }
  }
  const pineCanopy = safeMergeGeometries(pineDetailParts);
  pineDetailParts.forEach((p) => p.dispose());

  // 4. Multi-pad flat-topped African Savanna Acacia umbrella canopy (subdivision=2 smooth foliage pads)
  const acaciaSpecs: Array<[number, number, number, number, number, number, number]> = [
    [0.3, 5.85, -0.2, 4.6, 0.88, 4.1, 961],
    [-2.3, 5.25, 1.25, 2.85, 0.72, 2.65, 967],
    [2.1, 5.45, 1.15, 2.65, 0.68, 2.45, 973],
    [-0.6, 6.25, -1.45, 2.75, 0.72, 2.55, 979],
  ];
  const acaciaPads = acaciaSpecs.map(([x, y, z, sx, sy, sz, seed]) => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return perturbGeometryWatertight(g, {
      amplitudeX: 0.32,
      amplitudeY: 0.14,
      amplitudeZ: 0.32,
      seed,
    });
  });
  let acaciaCanopy = safeMergeGeometries(acaciaPads);
  acaciaPads.forEach((a) => a.dispose());

  // Fine leaf clusters break the umbrella pads into readable botanical masses.
  // The deterministic surface scatter is baked into one merged canopy mesh.
  const acaciaLeafParts: THREE.BufferGeometry[] = [];
  const leafUp = new THREE.Vector3(0, 1, 0);
  for (let padIndex = 0; padIndex < acaciaSpecs.length; padIndex++) {
    const [cx, cy, cz, rx, ry, rz] = acaciaSpecs[padIndex];
    const leafCount = padIndex === 0 ? 30 : 18;
    for (let leafIndex = 0; leafIndex < leafCount; leafIndex++) {
      const u = (leafIndex + 0.5) / leafCount;
      const angle = leafIndex * 2.399963229728653 + padIndex * 0.91;
      const vertical = 1 - 2 * u;
      const radial = Math.sqrt(Math.max(0, 1 - vertical * vertical));
      const nx = Math.cos(angle) * radial;
      const ny = vertical;
      const nz = Math.sin(angle) * radial;
      const variation = 0.88 + hash3f(leafIndex, padIndex, 13, 1213) * 0.18;
      const leaf = new THREE.SphereGeometry(1, 6, 4);
      leaf.scale(
        0.055 + hash3f(leafIndex, padIndex, 17, 1223) * 0.025,
        0.16 + hash3f(leafIndex, padIndex, 19, 1231) * 0.10,
        0.035
      );
      const direction = new THREE.Vector3(
        Math.cos(angle + 0.6) * 0.78,
        -0.24 + (hash3f(leafIndex, padIndex, 23, 1237) - 0.5) * 0.5,
        Math.sin(angle + 0.6) * 0.78
      ).normalize();
      leaf.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(leafUp, direction));
      leaf.translate(
        cx + nx * rx * variation,
        cy + ny * ry * variation,
        cz + nz * rz * variation
      );
      acaciaLeafParts.push(leaf);
    }
  }
  const acaciaLeaves = safeMergeGeometries(acaciaLeafParts);
  acaciaLeafParts.forEach((leaf) => leaf.dispose());
  const layeredAcaciaCanopy = safeMergeGeometries([acaciaCanopy, acaciaLeaves]);
  acaciaCanopy.dispose();
  acaciaLeaves.dispose();
  acaciaCanopy = layeredAcaciaCanopy;

  // 5. Curved Palm Tree Trunk (14 tubular segments, 10 radial segments) + 10 Arching Tapered Fronds
  const pCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.45, 3.6, 0.15),
    new THREE.Vector3(1.1, 7.6, -0.2),
    new THREE.Vector3(1.45, 11.2, -0.35),
  ]);
  const palmTrunk = new THREE.TubeGeometry(pCurve, 14, 0.34, 10, false);

  const frondParts: THREE.BufferGeometry[] = [];
  const leafletUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.18;
    const reach = i % 2 === 0 ? 4.4 : 3.8;
    const lift = i % 2 === 0 ? 12.25 : 11.85;
    const drop = i % 2 === 0 ? 10.35 : 9.85;
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.45, 11.2, -0.35),
      new THREE.Vector3(1.45 + Math.cos(a) * (reach * 0.48), lift, -0.35 + Math.sin(a) * (reach * 0.48)),
      new THREE.Vector3(1.45 + Math.cos(a) * reach, drop, -0.35 + Math.sin(a) * reach),
    ]);
    const frond = new THREE.TubeGeometry(fCurve, 9, 0.24, 8, false);
    frond.scale(1, 0.55, 1);
    frond.translate(0, 11.2 * 0.45, 0);
    frondParts.push(frond);

    // Paired pinnae along each rachis create the characteristic feathered palm outline.
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const radial = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    for (let leafletIndex = 1; leafletIndex <= 5; leafletIndex++) {
      const t = leafletIndex / 6;
      const point = fCurve.getPoint(t);
      point.y = point.y * 0.55 + 11.2 * 0.45;
      for (const sign of [-1, 1]) {
        const direction = side.clone().multiplyScalar(sign * 0.82)
          .addScaledVector(radial, 0.34)
          .add(new THREE.Vector3(0, -0.18 - t * 0.10, 0))
          .normalize();
        const leaflet = new THREE.ConeGeometry(0.062 + t * 0.012, 0.62 - t * 0.12, 5, 1);
        leaflet.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(leafletUp, direction));
        leaflet.translate(
          point.x + direction.x * 0.27,
          point.y + direction.y * 0.27,
          point.z + direction.z * 0.27
        );
        frondParts.push(leaflet);
      }
    }
  }
  const palmFronds = safeMergeGeometries(frondParts);
  frondParts.forEach((f) => f.dispose());

  // 6. Weeping Willow / Hanging Moss Curtain Canopy (smooth dome crown + 12 gracefully curved foliage cascades)
  const willowParts: THREE.BufferGeometry[] = [];
  const willowDome = new THREE.IcosahedronGeometry(1, 2);
  willowDome.scale(3.25, 1.85, 3.15);
  willowDome.translate(0, 6.25, 0);
  perturbGeometryWatertight(willowDome, { amplitudeX: 0.25, amplitudeY: 0.20, amplitudeZ: 0.25, seed: 977 });
  willowParts.push(willowDome);
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2 + 0.15;
    const rad = 2.05 + (i % 3) * 0.42;
    const drapeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(ang) * (rad * 0.72), 6.2, Math.sin(ang) * (rad * 0.72)),
      new THREE.Vector3(Math.cos(ang) * rad, 4.2, Math.sin(ang) * rad),
      new THREE.Vector3(Math.cos(ang) * (rad * 1.08), 1.85, Math.sin(ang) * (rad * 1.08)),
    ]);
    const drape = new THREE.TubeGeometry(drapeCurve, 8, 0.42, 8, false);
    perturbGeometryWatertight(drape, { amplitudeX: 0.14, amplitudeY: 0.10, amplitudeZ: 0.14, seed: 981 + i });
    willowParts.push(drape);
  }
  let weepingWillowCanopy = safeMergeGeometries(willowParts);
  willowParts.forEach((w) => w.dispose());

  // Small overlapping leaf sprays follow the hanging curtains, creating a
  // broken, irregular edge instead of twelve smooth tubular ropes.
  const willowLeafParts: THREE.BufferGeometry[] = [];
  for (let branchIndex = 0; branchIndex < 12; branchIndex++) {
    const angle = (branchIndex / 12) * Math.PI * 2 + 0.15;
    const radius = 2.05 + (branchIndex % 3) * 0.42;
    const direction = new THREE.Vector3(Math.cos(angle), -0.16, Math.sin(angle)).normalize();
    for (let leafIndex = 0; leafIndex < 7; leafIndex++) {
      const t = 0.24 + leafIndex * 0.105;
      const spread = (leafIndex % 2 === 0 ? 1 : -1) * (0.16 + (leafIndex % 3) * 0.035);
      const position = new THREE.Vector3(
        Math.cos(angle) * radius * (0.72 + 0.36 * t) + -Math.sin(angle) * spread,
        THREE.MathUtils.lerp(6.2, 1.85, t),
        Math.sin(angle) * radius * (0.72 + 0.36 * t) + Math.cos(angle) * spread
      );
      const leafDirection = direction.clone()
        .add(new THREE.Vector3(-Math.sin(angle) * (spread >= 0 ? 0.34 : -0.34), -0.22, Math.cos(angle) * (spread >= 0 ? 0.34 : -0.34)))
        .normalize();
      const leaf = new THREE.SphereGeometry(1, 6, 4);
      leaf.scale(
        0.045 + hash3f(branchIndex, leafIndex, 2, 1289) * 0.025,
        0.18 + hash3f(branchIndex, leafIndex, 5, 1297) * 0.09,
        0.035
      );
      leaf.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(leafUp, leafDirection));
      leaf.translate(position.x, position.y, position.z);
      willowLeafParts.push(leaf);
    }
  }
  const willowLeaves = safeMergeGeometries(willowLeafParts);
  willowLeafParts.forEach((leaf) => leaf.dispose());
  const leafyWillowCanopy = safeMergeGeometries([weepingWillowCanopy, willowLeaves]);
  weepingWillowCanopy.dispose();
  willowLeaves.dispose();
  weepingWillowCanopy = leafyWillowCanopy;

  // 7. Understory Fern & Bushy Shrub Cluster (12 arching curved fern fronds + multi-lobe smooth shrub core)
  const fernParts: THREE.BufferGeometry[] = [];
  const bushCore = new THREE.IcosahedronGeometry(0.95, 2);
  bushCore.scale(1.32, 0.74, 1.26);
  bushCore.translate(0, 0.56, 0);
  perturbGeometryWatertight(bushCore, { amplitudeX: 0.14, amplitudeY: 0.10, amplitudeZ: 0.14, seed: 1011 });
  fernParts.push(bushCore);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.22;
    const r = i % 2 === 0 ? 1.68 : 1.36;
    const hMid = i % 2 === 0 ? 0.92 : 0.74;
    const frondCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.28, 0),
      new THREE.Vector3(Math.cos(a) * (r * 0.52), hMid, Math.sin(a) * (r * 0.52)),
      new THREE.Vector3(Math.cos(a) * r, 0.22, Math.sin(a) * r),
    ]);
    const frond = new THREE.TubeGeometry(frondCurve, 7, 0.13, 6, false);
    fernParts.push(frond);

    // Alternating pinnae along each rachis give the understory a true fern
    // silhouette instead of a cluster of smooth green tubes.
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    for (let leafletIndex = 0; leafletIndex < 4; leafletIndex++) {
      const t = 0.24 + leafletIndex * 0.17;
      const point = frondCurve.getPoint(t);
      const tangent = frondCurve.getTangent(t).normalize();
      for (const sign of [-1, 1]) {
        const direction = tangent.clone().multiplyScalar(0.48)
          .addScaledVector(side, sign * 0.82)
          .add(new THREE.Vector3(0, -0.12, 0))
          .normalize();
        const leaflet = new THREE.SphereGeometry(1, 5, 4);
        leaflet.scale(0.052, 0.19 - t * 0.045, 0.032);
        leaflet.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(leafUp, direction));
        leaflet.translate(
          point.x + direction.x * 0.12,
          point.y + direction.y * 0.12,
          point.z + direction.z * 0.12
        );
        fernParts.push(leaflet);
      }
    }
  }
  const fernShrubCluster = safeMergeGeometries(fernParts);
  fernParts.forEach((f) => f.dispose());

  // 8. Desert Saguaro Cactus (ribbed 16-segment columns with rounded dome caps & curved elbows) + Curved Agave Rosette
  const cactusParts: THREE.BufferGeometry[] = [];
  const mainStem = new THREE.CylinderGeometry(0.34, 0.40, 4.6, 16, 4);
  mainStem.translate(0, 2.3, 0);
  const mainCap = new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  mainCap.translate(0, 4.58, 0);

  const arm1Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, 2.25, 0),
    new THREE.Vector3(0.95, 2.32, 0),
    new THREE.Vector3(1.15, 2.85, 0),
    new THREE.Vector3(1.15, 3.95, 0),
  ]);
  const arm1 = new THREE.TubeGeometry(arm1Curve, 10, 0.24, 12, false);
  const arm1Cap = new THREE.SphereGeometry(0.24, 12, 8);
  arm1Cap.translate(1.15, 3.95, 0);

  const arm2Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 1.72, 0.12),
    new THREE.Vector3(-0.88, 1.78, 0.15),
    new THREE.Vector3(-1.04, 2.25, 0.15),
    new THREE.Vector3(-1.04, 3.22, 0.15),
  ]);
  const arm2 = new THREE.TubeGeometry(arm2Curve, 10, 0.22, 12, false);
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

  // 9. Meadow Wildflower & Botanical Blossom Patch (organic leafy cushion + 8 cupped multi-petal flower corollas)
  const flowerParts: THREE.BufferGeometry[] = [];
  const leafPad = new THREE.IcosahedronGeometry(1.38, 2);
  leafPad.scale(1.05, 0.22, 1.05);
  leafPad.translate(0, 0.16, 0);
  perturbGeometryWatertight(leafPad, { amplitudeX: 0.14, amplitudeY: 0.05, amplitudeZ: 0.14, seed: 1033 });
  flowerParts.push(leafPad);

  const blossomOffsets: Array<[number, number, number, number]> = [
    [0.0, 0.62, 0.0, 0.34],
    [-0.68, 0.52, 0.44, 0.29],
    [0.72, 0.56, -0.38, 0.31],
    [-0.45, 0.48, -0.66, 0.27],
    [0.54, 0.50, 0.62, 0.28],
    [0.12, 0.58, -0.78, 0.25],
    [-0.76, 0.54, -0.14, 0.26],
    [0.24, 0.55, 0.82, 0.27],
  ];
  for (const [bx, by, bz, br] of blossomOffsets) {
    const stem = new THREE.CylinderGeometry(0.035, 0.045, by, 8);
    stem.translate(bx, by * 0.5, bz);
    const corolla = new THREE.SphereGeometry(br * 0.42, 10, 7);
    corolla.scale(1.18, 0.72, 1.18);
    corolla.translate(bx, by + 0.015, bz);
    flowerParts.push(stem, corolla);

    // Five cupped petals radiate around each flower centre. Keeping the
    // corolla separate gives the blossom a layered, readable profile.
    for ( (let petalIndex = 0; petalIndex < 5; petalIndex++) {
      const angle = (petalIndex / 5) * Math.PI * 2 + 0.18;
      const petal = new THREE.SphereGeometry(1, 7, 5);
      petal.scale(br * 0.24, br * 0.66, br * 0.15);
      const direction = new THREE.Vector3(Math.cos(angle), 0.12, Math.sin(angle)).normalize();
      petal.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
      petal.translate(
        bx + Math.cos(angle) * br * 0.38,
        by + 0.025,
        bz + Math.sin(angle) * br * 0.38
      );
      flowerParts.push(petal);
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
 * (13 smooth cumulus puffs, vertex-shaded for sunlit cream tops & cool shadow undersides!)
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
    [0.96, 0.22, 0.28, 0.55, 0.42, 0.52],
    [-0.48, 0.12, 0.52, 0.62, 0.44, 0.56],
    [0.52, 0.08, -0.48, 0.60, 0.42, 0.54],
    [0.0, 0.32, 0.36, 0.64, 0.48, 0.58],
  ];
  const parts = puffs.map(([x, y, z, sx, sy, sz], idx) => {
    const g = new THREE.IcosahedronGeometry(1, 3);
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
  // Sloped upper rim collar and two overlapping, slightly crowned steel lid panels.
  const rim = new THREE.BoxGeometry(2.48, 0.12, 1.66);
  rim.translate(0, 1.56, 0);
  parts.push(rim);
  for (const sx of [-0.62, 0.62]) {
    const lid = new THREE.BoxGeometry(1.22, 0.105, 1.68, 3, 1, 2);
    lid.rotateZ(sx < 0 ? -0.018 : 0.018);
    lid.translate(sx, 1.68, 0);
    parts.push(lid);
    const handle = new THREE.BoxGeometry(0.24, 0.055, 0.095);
    handle.translate(sx, 1.77, 0.58);
    parts.push(handle);
  }
  const hingeBarrel = new THREE.CylinderGeometry(0.055, 0.055, 2.28, 10);
  hingeBarrel.rotateZ(Math.PI / 2);
  hingeBarrel.translate(0, 1.67, -0.74);
  parts.push(hingeBarrel);
  for (const hx of [-0.72, 0, 0.72]) {
    const hinge = new THREE.CylinderGeometry(0.075, 0.075, 0.18, 10);
    hinge.rotateZ(Math.PI / 2);
    hinge.translate(hx, 1.67, -0.74);
    parts.push(hinge);
  }
  // Front locking tabs and recessed lifting pockets.
  for (const sx of [-0.74, 0.74]) {
    const latch = new THREE.BoxGeometry(0.12, 0.22, 0.07);
    latch.translate(sx, 1.55, 0.82);
    parts.push(latch);
    const tab = new THREE.BoxGeometry(0.085, 0.055, 0.12);
    tab.translate(sx, 1.43, 0.86);
    parts.push(tab);
  }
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
  // Individual boards with narrow gaps; no solid cube hidden behind the slats.
  for (const y of [0.18, 0.38, 0.62, 0.82]) {
    for (const face of [-1, 1]) {
      const board = new THREE.BoxGeometry(0.82, 0.16, 0.035);
      board.translate(0, y, face * 0.475);
      parts.push(board);
      const sideBoard = new THREE.BoxGeometry(0.035, 0.16, 0.82);
      sideBoard.translate(face * 0.475, y, 0);
      parts.push(sideBoard);
    }
  }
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
  // Diagonal braces across both broad faces, with end grain caps.
  for (const face of [-1, 1]) {
    const brace = new THREE.BoxGeometry(0.095, 1.02, 0.045);
    brace.rotateZ(-Math.PI / 4);
    brace.translate(0, 0.5, face * 0.505);
    parts.push(brace);
    const cap = new THREE.BoxGeometry(0.98, 0.055, 0.98);
    cap.translate(0, 0.99, 0);
    parts.push(cap);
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


import * as THREE from 'three';
import { ALPS_ORIGIN, getAlpineMountainHeightAt, getGreatWallHeightAt, isNearGlobalHighway, sampleInfiniteGroundHeight } from './infiniteWorld';
import {
  createImperfectBuildingArchetypes,
  createOrganicTreeGeometries,
  perturbGeometryWatertight,
  safeMergeGeometries,
} from './organicGeometry';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { applyUrbanFidelityShader, type UrbanShaderUniforms } from './urbanShader';

function makeUrbanMat(
  color: string,
  uniforms: UrbanShaderUniforms,
  opts?: { roughness?: number; metalness?: number; style?: number; map?: THREE.Texture; normalMap?: THREE.Texture }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    map: opts?.map ?? null,
    normalMap: opts?.normalMap ?? getProceduralNormalMap(opts?.map),
    roughness: opts?.roughness ?? 0.62,
    metalness: opts?.metalness ?? 0.18,
  });
  return applyUrbanFidelityShader(mat, uniforms, {
    isPhotogrammetryTile: false,
    architecturalStyle: opts?.style ?? 0.0,
  });
}

function makeMetalMat(
  textures: ProceduralTextureBundle,
  color = '#cfd8e3',
  roughness = 0.24,
  metalness = 0.9
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: textures.metal,
    normalMap: getProceduralNormalMap(textures.metal),
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness,
    metalness,
  });
}

/**
 * 1. RIO DE JANEIRO — Corcovado Granite Peak + Christ the Redeemer + Sugarloaf Mountain
 */
export function createRioLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const graniteMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone,
    normalMap: textures.sandstoneNormal,
    color: '#6b675e',
    roughness: 0.94,
  });
  const jungleMat = new THREE.MeshStandardMaterial({
    map: textures.grass, normalMap: getProceduralNormalMap(textures.grass), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#255c2b',
    roughness: 0.9,
  });
  const soapstoneMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, normalMap: getProceduralNormalMap(textures.concrete), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#e5e0d5',
    roughness: 0.72,
  });

  // Corcovado Peak (jagged weathered granite dome + lush jungle skirt)
  const corcovado = new THREE.Group();
  const peakGeo = perturbGeometryWatertight(new THREE.CylinderGeometry(24, 135, 205, 36, 16), {
    amplitudeX: 16,
    amplitudeY: 12,
    amplitudeZ: 16,
    seed: 111,
    keepBottomFlat: true,
    bottomThreshold: -98,
  });
  const peak = new THREE.Mesh(peakGeo, graniteMat);
  peak.position.y = 98;
  peak.castShadow = true;
  peak.receiveShadow = true;
  const skirtGeo = perturbGeometryWatertight(new THREE.ConeGeometry(195, 115, 36, 12), {
    amplitudeX: 18,
    amplitudeY: 10,
    amplitudeZ: 18,
    seed: 119,
    keepBottomFlat: true,
    bottomThreshold: -54,
  });
  const skirt = new THREE.Mesh(skirtGeo, jungleMat);
  skirt.position.y = 52;
  corcovado.add(peak, skirt);

  // Compact summit plinth and viewing deck. The peak is truncated to a real rock plateau so the monument is structurally grounded, not balanced on a cone tip.
  const terraceBase = new THREE.Mesh(new THREE.CylinderGeometry(13, 17, 5, 20), graniteMat);
  terraceBase.position.y = 197.5;
  const terraceDeck = new THREE.Mesh(new THREE.CylinderGeometry(18.5, 19, 1.8, 20), soapstoneMat);
  terraceDeck.position.y = 200.9;
  const railingRing = new THREE.Mesh(new THREE.TorusGeometry(18.0, 0.38, 8, 28), soapstoneMat);
  railingRing.rotation.x = Math.PI / 2;
  railingRing.position.y = 202.1;

  // Stepped Art Deco Pedestal Chapel
  const pedLower = new THREE.Mesh(new THREE.BoxGeometry(12, 7.5, 12), soapstoneMat);
  pedLower.position.y = 205.6;
  const pedUpper = new THREE.Mesh(new THREE.BoxGeometry(9, 5.5, 9), soapstoneMat);
  pedUpper.position.y = 211.9;
  const pedCap = new THREE.Mesh(new THREE.BoxGeometry(10, 1.2, 10), soapstoneMat);
  pedCap.position.y = 215.0;

  // Multi-Part Sculpted Art Deco Christ the Redeemer Figure (pleated robe, draped mantle, tapered sleeves & hands, sculpted tilted head!)
  const statue = new THREE.Group();
  statue.position.y = 215.6;

  // Pleated Art Deco fluted robe skirt & torso
  const robeLower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.2, 18, 12), soapstoneMat);
  robeLower.position.y = 9;
  robeLower.castShadow = true;
  const robeTorso = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 3.4, 11, 12), soapstoneMat);
  robeTorso.position.y = 23;
  robeTorso.scale.set(1.18, 1.0, 0.72);
  robeTorso.castShadow = true;

  // Vertical Art Deco robe folds & diagonal cloak drape
  for (let f = -2; f <= 2; f++) {
    const pleat = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 25, 6), soapstoneMat);
    pleat.position.set(f * 1.15, 13.5, 2.2 + (2 - Math.abs(f)) * 0.45);
    statue.add(pleat);
  }
  const mantle = new THREE.Mesh(new THREE.BoxGeometry(6.8, 12, 1.6), soapstoneMat);
  mantle.position.set(0.4, 21, 2.3);
  mantle.rotation.z = -0.32;

  // Broad Art Deco shoulders + tapered outstretched draped sleeves + sculpted hands!
  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(10.5, 3.4, 4.4), soapstoneMat);
  shoulders.position.y = 27.2;

  for (const side of [-1, 1]) {
    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 2.15, 10.5, 10), soapstoneMat);
    upperArm.rotation.z = side * (Math.PI / 2 - 0.04);
    upperArm.position.set(side * 9.2, 27.1, 0);
    upperArm.castShadow = true;

    // Draped sleeve curtain hanging gracefully beneath the outstretched arm
    const sleeveDrape = new THREE.Mesh(new THREE.BoxGeometry(11.0, 2.8, 1.8), soapstoneMat);
    sleeveDrape.position.set(side * 9.0, 25.4, -0.1);
    sleeveDrape.rotation.z = side * 0.14;

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.4, 6.2, 8), soapstoneMat);
    forearm.rotation.z = side * (Math.PI / 2);
    forearm.position.set(side * 16.5, 26.8, 0.25);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 1.5), soapstoneMat);
    hand.position.set(side * 20.3, 26.7, 0.35);

    statue.add(upperArm, sleeveDrape, forearm, hand);
  }

  // Sculpted neck, flowing hair crown, bearded chin & gentle downward gaze over Rio
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 2.4, 10), soapstoneMat);
  neck.position.y = 29.8;
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 32.8, 0.35);
  headGroup.rotation.x = 0.22; // Slight serene downward tilt gazing upon Guanabara Bay
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(2.35, 14, 12), soapstoneMat);
  cranium.scale.set(0.92, 1.18, 0.98);
  const hairBack = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.55, 3.6, 10), soapstoneMat);
  hairBack.position.set(0, -0.6, -0.65);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.7, 1.6), soapstoneMat);
  brow.position.set(0, 0.55, 1.55);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.2, 8), soapstoneMat);
  beard.rotation.x = Math.PI;
  beard.position.set(0, -2.15, 0.95);
  headGroup.add(cranium, hairBack, brow, beard);

  statue.add(robeLower, robeTorso, mantle, shoulders, neck, headGroup);
  corcovado.add(terraceBase, terraceDeck, railingRing, pedLower, pedUpper, pedCap, statue);
  corcovado.position.set(-90, 0, -85);
  g.add(corcovado);

  // Sugarloaf Mountain monolith rising out of Guanabara Bay!
  const sugarBaseGeo = new THREE.CylinderGeometry(32, 108, 165, 36, 16);
  const sPos = sugarBaseGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < sPos.count; i++) {
    const yNorm = THREE.MathUtils.clamp((sPos.getY(i) + 82.5) / 165, 0, 1);
    const domeFactor = Math.sin(yNorm * Math.PI * 0.88) * 0.35 + (1 - yNorm * 0.65);
    sPos.setX(i, sPos.getX(i) * domeFactor);
    sPos.setZ(i, sPos.getZ(i) * domeFactor * 1.12);
  }
  const sugarGeo = perturbGeometryWatertight(sugarBaseGeo, {
    amplitudeX: 12,
    amplitudeY: 9,
    amplitudeZ: 12,
    seed: 139,
    keepBottomFlat: true,
    bottomThreshold: -78,
  });
  const sugarloaf = new THREE.Mesh(sugarGeo, graniteMat);
  sugarloaf.position.set(220, 78, -120);
  sugarloaf.castShadow = true;
  g.add(sugarloaf);
  return g;
}

/**
 * 2. ROME — Weathered Ruined Colosseum (with authentic collapsed southern outer wall!) + Pantheon Dome
 */
export function createRomeLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const travertine = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#d9c6a3',
    roughness: 0.88,
  });
  const brickCore = new THREE.MeshStandardMaterial({
    map: textures.brick,
    normalMap: textures.brickNormal,
    color: '#a86b51',
    roughness: 0.9,
  });
  const domeLead = new THREE.MeshStandardMaterial({
    map: textures.metal, normalMap: getProceduralNormalMap(textures.metal), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#6b7280',
    roughness: 0.62,
    metalness: 0.35,
  });

  // COLOSSEUM AMPHITHEATRE (imperfect weathered travertine arches + authentic broken outer ring!)
  const colosseum = new THREE.Group();
  const segCount = 34;
  const rx = 74;
  const rz = 60;

  // Inner elliptical arena wall (3 tiers), merged to one static draw call.
  const innerArenaParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < segCount; i++) {
    const a = (i / segCount) * Math.PI * 2;
    const x = Math.cos(a) * (rx * 0.8);
    const z = Math.sin(a) * (rz * 0.8);
    const pierGeo = perturbGeometryWatertight(new THREE.BoxGeometry(5.8, 30, 6.2, 2, 3, 2), {
      amplitudeX: 0.35,
      amplitudeY: 0.55,
      amplitudeZ: 0.35,
      seed: 200 + i,
      keepBottomFlat: true,
    });
    pierGeo.translate(x, 15, z);
    pierGeo.rotateY(-a);
    innerArenaParts.push(pierGeo);

    // Outer 4-story Roman Travertine Arcade — INTENTIONALLY collapsed on ~40% of ring like real Rome, with real open arch bays & cornices!
    const intact = i >= 2 && i <= 21;
    const partial = i === 1 || i === 22;
    if (intact || partial) {
      const stories = intact ? 4 : 2;
      const storyH = 11.2;
      const ox = Math.cos(a) * rx;
      const oz = Math.sin(a) * rz;
      const bayGroup = new THREE.Group();
      bayGroup.position.set(ox, 0, oz);
      bayGroup.rotation.y = -a + Math.PI / 2;

      for (let st = 0; st < stories; st++) {
        const y0 = st * storyH;
        // Left & right travertine arcade piers framing an OPEN Roman arch bay!
        for (const px of [-4.2, 4.2]) {
          const pierCol = new THREE.Mesh(new THREE.BoxGeometry(2.8, storyH - 2.6, 4.2), travertine);
          pierCol.position.set(px, y0 + (storyH - 2.6) * 0.5, 0);
          pierCol.castShadow = true;
          bayGroup.add(pierCol);
        }
        // Horizontal entablature cornice lintel spanning the arch bay
        const spandrel = new THREE.Mesh(new THREE.BoxGeometry(11.8, 2.8, 4.6), travertine);
        spandrel.position.set(0, y0 + storyH - 1.3, 0);
        spandrel.castShadow = true;
        bayGroup.add(spandrel);

        // True rounded Roman arch ring over the open bay, with a pronounced central keystone.
        const archRadius = 4.15;
        const archCenterY = y0 + 6.6;
        const archPoints: THREE.Vector3[] = [];
        for (let point = 0; point <= 14; point++) {
          const angle = Math.PI - (point / 14) * Math.PI;
          archPoints.push(new THREE.Vector3(
            Math.cos(angle) * archRadius,
            archCenterY + Math.sin(angle) * archRadius,
            2.42
          ));
        }
        const archCurve = new THREE.CatmullRomCurve3(archPoints);
        const archRing = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 20, 0.48, 8, false), travertine);
        archRing.castShadow = true;
        bayGroup.add(archRing);

        const rearArchPoints = archPoints.map((point) => new THREE.Vector3(point.x, point.y, -2.42));
        const rearArch = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rearArchPoints), 20, 0.42, 8, false),
          travertine
        );
        bayGroup.add(rearArch);

        const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 4.9), travertine);
        keystone.position.set(0, archCenterY + archRadius - 0.1, 0);
        bayGroup.add(keystone);
      }

      // Merge all travertine piers, arch rings and spandrels for this bay into one mesh.
      const bayParts: THREE.BufferGeometry[] = [];
      for (const child of [...bayGroup.children]) {
        const part = (child as THREE.Mesh).geometry.clone();
        child.updateMatrix();
        part.applyMatrix4(child.matrix);
        bayParts.push(part);
        (child as THREE.Mesh).geometry.dispose();
      }
      const bayGeo = safeMergeGeometries(bayParts);
      bayParts.forEach((part) => part.dispose());
      bayGroup.clear();
      const bayMesh = new THREE.Mesh(bayGeo, travertine);
      bayMesh.castShadow = true;
      bayMesh.receiveShadow = true;
      bayGroup.add(bayMesh);
      colosseum.add(bayGroup);
    }
  }
  const innerArenaGeo = safeMergeGeometries(innerArenaParts);
  innerArenaParts.forEach((part) => part.dispose());
  const innerArenaMesh = new THREE.Mesh(innerArenaGeo, brickCore);
  innerArenaMesh.castShadow = true;
  colosseum.add(innerArenaMesh);

  // Exposed Hypogeum arena labyrinth floor & subterranean walls
  const arenaFloor = new THREE.Mesh(new THREE.CylinderGeometry(rx * 0.68, rx * 0.68, 1.8, 28), travertine);
  arenaFloor.scale.set(1, 1, rz / rx);
  arenaFloor.position.y = 0.9;
  colosseum.add(arenaFloor);
  for (let w = -3; w <= 3; w++) {
    const hypoWall = new THREE.Mesh(new THREE.BoxGeometry(rx * 1.15 - Math.abs(w) * 14, 3.2, 1.4), brickCore);
    hypoWall.position.set(0, 2.4, w * 9.5);
    colosseum.add(hypoWall);
  }
  g.add(colosseum);

  // PANTHEON (Circular Rotunda + Coffered Dome + 8-Column Pediment Portico)
  const pantheon = new THREE.Group();
  const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(28, 28.5, 24, 36), brickCore);
  rotunda.position.y = 12;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(27.5, 48, 28, 0, Math.PI * 2, 0, Math.PI * 0.44),
    domeLead
  );
  dome.position.y = 22;

  // Concentric and meridian relief lines suggest the Pantheon's recessed coffer grid.
  for (const y of [28, 32, 36, 40, 44, 47]) {
    const radial = Math.sqrt(Math.max(0.5, 27.5 * 27.5 - (y - 22) * (y - 22)));
    const band = new THREE.Mesh(new THREE.TorusGeometry(radial, 0.12, 6, 48), domeLead);
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    pantheon.add(band);
  }
  const domeRibParts: THREE.BufferGeometry[] = [];
  for (let rib = 0; rib < 16; rib++) {
    const angle = (rib / 16) * Math.PI * 2;
    const meridian: THREE.Vector3[] = [];
    for (const y of [27.25, 29, 32, 36, 40, 44, 47.5, 49.3]) {
      const radius = Math.sqrt(Math.max(0.25, 27.5 * 27.5 - (y - 22) * (y - 22))) * 1.006;
      meridian.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
    }
    domeRibParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(meridian), 18, 0.11, 5, false));
  }
  const domeRibsGeo = safeMergeGeometries(domeRibParts);
  domeRibParts.forEach((part) => part.dispose());
  pantheon.add(new THREE.Mesh(domeRibsGeo, domeLead));

  const porticoRoof = new THREE.Mesh(new THREE.BoxGeometry(32, 5, 16), travertine);
  porticoRoof.position.set(0, 21, 32);
  const pShape = new THREE.Shape();
  pShape.moveTo(-16.8, 0);
  pShape.lineTo(16.8, 0);
  pShape.lineTo(0, 6.8);
  pShape.closePath();
  const pGeo = new THREE.ExtrudeGeometry(pShape, { depth: 16.4, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 2 });
  pGeo.translate(0, 0, -8.2);
  const pediment = new THREE.Mesh(pGeo, travertine);
  pediment.position.set(0, 23.5, 32);
  pantheon.add(rotunda, dome, porticoRoof, pediment);
  // Classical portico columns: fluted shafts, stepped bases and molded capitals.
  const columnDetailParts: THREE.BufferGeometry[] = [];
  for (let c = -3; c <= 3; c++) {
    const cx = c * 4.4;
    const colMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 19, 24, 4), travertine);
    colMesh.position.set(cx, 9.5, 38);
    pantheon.add(colMesh);

    const base = new THREE.CylinderGeometry(1.42, 1.48, 0.52, 24);
    base.translate(cx, 0.26, 38);
    const baseUpper = new THREE.CylinderGeometry(1.28, 1.42, 0.22, 24);
    baseUpper.translate(cx, 0.63, 38);
    const capital = new THREE.CylinderGeometry(1.42, 1.12, 0.66, 24);
    capital.translate(cx, 18.94, 38);
    const abacus = new THREE.BoxGeometry(2.9, 0.28, 2.9);
    abacus.translate(cx, 19.38, 38);
    columnDetailParts.push(base, baseUpper, capital, abacus);

    for (let flute = 0; flute < 20; flute++) {
      const angle = (flute / 20) * Math.PI * 2;
      const radius = 1.105;
      const points = [
        new THREE.Vector3(cx + Math.cos(angle) * radius, 1.05, 38 + Math.sin(angle) * radius),
        new THREE.Vector3(cx + Math.cos(angle) * radius, 5.4, 38 + Math.sin(angle) * radius),
        new THREE.Vector3(cx + Math.cos(angle) * radius, 13.6, 38 + Math.sin(angle) * radius),
        new THREE.Vector3(cx + Math.cos(angle) * radius, 17.95, 38 + Math.sin(angle) * radius),
      ];
      columnDetailParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 12, 0.035, 5, false));
    }
  }
  // Fine dentils beneath the portico cornice and a raised oculus rim finish the silhouette.
  for (let tooth = 0; tooth < 23; tooth++) {
    const dentil = new THREE.BoxGeometry(0.42, 0.38, 0.42);
    dentil.translate(-15.0 + tooth * 1.36, 18.2, 40.25);
    columnDetailParts.push(dentil);
  }
  const oculusRim = new THREE.TorusGeometry(2.85, 0.28, 10, 48);
  oculusRim.rotateX(Math.PI / 2);
  oculusRim.translate(0, 49.15, 0);
  columnDetailParts.push(oculusRim);
  const columnDetails = safeMergeGeometries(columnDetailParts);
  columnDetailParts.forEach((part) => part.dispose());
  pantheon.add(new THREE.Mesh(columnDetails, travertine));
  pantheon.position.set(-210, 0, -145);
  g.add(pantheon);
  return g;
}

/**
 * 3. ATHENS — Jagged Rocky Acropolis Citadel + Weathered Ruined Parthenon
 */
export function createAthensLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#9c9282',
    roughness: 0.95,
  });
  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#ebe2cf',
    roughness: 0.78,
  });

  // Rugged Steep Limestone Acropolis Mesa
  const hillGeo = perturbGeometryWatertight(new THREE.CylinderGeometry(118, 185, 76, 36, 12), {
    amplitudeX: 16,
    amplitudeY: 7.5,
    amplitudeZ: 16,
    seed: 401,
    keepBottomFlat: true,
    bottomThreshold: -36,
  });
  const hill = new THREE.Mesh(hillGeo, rockMat);
  hill.position.set(0, 36, -15);
  hill.receiveShadow = true;
  g.add(hill);

  // Ultra-Detailed Parthenon Temple: 3-tier stepped marble crepidoma, fluted Doric columns with echinus/abacus capitals,
  // triglyph entablature, PROPERLY ALIGNED triangular ExtrudeGeometry pediments & inner cella sanctuary!
  const parthenon = new THREE.Group();
  const darkMarble = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#d4cab5',
    roughness: 0.82,
  });

  // 3-Tier Stepped Marble Crepidoma & Stylobate
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(62, 1.8, 102), darkMarble);
  step1.position.y = 0.9;
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(59.6, 1.8, 99.6), marbleMat);
  step2.position.y = 2.7;
  const step3 = new THREE.Mesh(new THREE.BoxGeometry(57.2, 1.8, 97.2), marbleMat);
  step3.position.y = 4.5;
  parthenon.add(step1, step2, step3);

  const addDoricColumn = (cx: number, cz: number, fracH: number) => {
    const h = 21.5 * fracH;
    // Tapered 16-flute Doric shaft (classic entasis proportions!)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.66, h, 16), marbleMat);
    shaft.position.set(cx, 5.4 + h * 0.5, cz);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    parthenon.add(shaft);

    if (fracH > 0.95) {
      // Flared Echinus + Square Abacus Doric Capital
      const echinus = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 1.32, 0.95, 16), marbleMat);
      echinus.position.set(cx, 5.4 + h + 0.45, cz);
      const abacus = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.85, 3.9), marbleMat);
      abacus.position.set(cx, 5.4 + h + 1.3, cz);
      parthenon.add(echinus, abacus);
    }
  };

  // Front & back octastyle colonnades (8 full Doric columns each)
  for (let i = 0; i < 8; i++) {
    const x = -24.5 + i * 7.0;
    addDoricColumn(x, 44, 1.0);
    addDoricColumn(x, -44, 1.0);
  }
  // 17-column flank colonnades with authentic historical weathered gaps
  for (let j = 1; j < 13; j++) {
    const z = -44 + j * 7.33;
    const leftH = j === 6 || j === 7 ? 0.52 : 1.0;
    const rightH = j === 8 ? 0.46 : 1.0;
    addDoricColumn(-24.5, z, leftH);
    addDoricColumn(24.5, z, rightH);
  }

  // Inner Cella Sanctuary Walls (Naos) with Bronze-Framed Eastern Doorway
  const cellaL = new THREE.Mesh(new THREE.BoxGeometry(2.4, 18.5, 62), darkMarble);
  cellaL.position.set(-14.5, 14.6, 0);
  const cellaR = cellaL.clone();
  cellaR.position.x = 14.5;
  const cellaBack = new THREE.Mesh(new THREE.BoxGeometry(31.4, 18.5, 2.4), darkMarble);
  cellaBack.position.set(0, 14.6, -30);
  parthenon.add(cellaL, cellaR, cellaBack);

  // Full Architrave + Triglyph Frieze + Geison Cornice on Front, Rear & Intact Flanks
  const entY = 29.8;
  for (const zEnd of [-44, 44]) {
    const architrave = new THREE.Mesh(new THREE.BoxGeometry(54.4, 2.8, 4.4), marbleMat);
    architrave.position.set(0, entY, zEnd);
    const frieze = new THREE.Mesh(new THREE.BoxGeometry(55.2, 2.4, 4.8), darkMarble);
    frieze.position.set(0, entY + 2.6, zEnd);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(57.6, 1.2, 6.2), marbleMat);
    cornice.position.set(0, entY + 4.4, zEnd);
    parthenon.add(architrave, frieze, cornice);

    // Sculpted Triglyph blocks along the frieze!
    for (let t = -7; t <= 7; t++) {
      const triglyph = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.3, 5.15), marbleMat);
      triglyph.position.set(t * 3.5, entY + 2.6, zEnd);
      parthenon.add(triglyph);
    }

    // TRUE ALIGNED TRIANGULAR PEDIMENT (ExtrudeGeometry aligned squarely along the X width, thin along Z!)
    const pedShape = new THREE.Shape();
    pedShape.moveTo(-28.6, 0);
    pedShape.lineTo(28.6, 0);
    pedShape.lineTo(0, 8.8);
    pedShape.closePath();
    const pedGeo = new THREE.ExtrudeGeometry(pedShape, { depth: 4.8, bevelEnabled: false });
    pedGeo.translate(0, 0, -2.4);
    const pedMesh = new THREE.Mesh(pedGeo, marbleMat);
    pedMesh.position.set(0, entY + 5.0, zEnd);
    pedMesh.castShadow = true;
    parthenon.add(pedMesh);

    // Recessed Tympanum relief inset + raking cornice trim
    const tympShape = new THREE.Shape();
    tympShape.moveTo(-24.2, 0.8);
    tympShape.lineTo(24.2, 0.8);
    tympShape.lineTo(0, 7.3);
    tympShape.closePath();
    const tympGeo = new THREE.ExtrudeGeometry(tympShape, { depth: 5.15, bevelEnabled: false });
    tympGeo.translate(0, 0, -2.575);
    const tymp = new THREE.Mesh(tympGeo, darkMarble);
    tymp.position.set(0, entY + 5.0, zEnd);
    parthenon.add(tymp);
  }

  // Side flank entablature beams connecting front & rear colonnades (broken naturally over the ruined middle bay!)
  for (const [sx, segs] of [
    [-24.5, [[-44, -8], [16, 44]]],
    [24.5, [[-44, 6], [24, 44]]],
  ] as Array<[number, Array<[number, number]>]>) {
    for (const [z0, z1] of segs) {
      const len = z1 - z0;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(4.4, 5.2, len), marbleMat);
      beam.position.set(sx, entY + 1.2, (z0 + z1) * 0.5);
      beam.castShadow = true;
      parthenon.add(beam);
    }
  }

  parthenon.position.set(0, 73.2, -15);
  parthenon.rotation.y = 0.24;
  g.add(parthenon);
  return g;
}

/**
 * 4. SWISS ALPS / ZERMATT — Jagged Matterhorn Peak, Glacial Valley, Pine Slopes & Timber Chalets
 */
export function createSwissAlpsTerrainAndLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  // Continuous unified Alpine terrain is rendered seamlessly by infiniteWorld.ts (zero Z-fighting or seams!)

  // Iconic Jagged Matterhorn Alpine Horn (high-resolution 36x22 mesh with sculpted 4-ridge harmonic profile)
  const rawHorn = new THREE.ConeGeometry(245, 395, 36, 22);
  const rawPos = rawHorn.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < rawPos.count; i++) {
    const rx = rawPos.getX(i);
    const ry = rawPos.getY(i);
    const rz = rawPos.getZ(i);
    const rad = Math.hypot(rx, rz);
    if (rad > 0.01) {
      const ang = Math.atan2(rz, rx);
      const yFrac = THREE.MathUtils.clamp((ry + 197.5) / 395, 0, 1);
      // 4 natural arête ridges (Hörnli, Furggen, Zmutt, Leone) with concave glacial faces between them
      const arete = 1 + 0.16 * Math.cos(ang * 4 + 0.35) * (0.35 + 0.65 * yFrac);
      rawPos.setX(i, rx * arete);
      rawPos.setZ(i, rz * arete);
    }
  }
  const hornGeo = perturbGeometryWatertight(rawHorn, {
    amplitudeX: 22,
    amplitudeY: 14,
    amplitudeZ: 22,
    seed: 615,
    keepBottomFlat: true,
    bottomThreshold: -190,
  });
  const hPos = hornGeo.getAttribute('position') as THREE.BufferAttribute;
  const hCols = new Float32Array(hPos.count * 3);
  for (let i = 0; i < hPos.count; i++) {
    const y = hPos.getY(i) + 195;
    // Slight iconic Matterhorn eastward summit hook
    const hook = Math.pow(THREE.MathUtils.clamp(y / 395, 0, 1), 2.2) * 32;
    hPos.setX(i, hPos.getX(i) + hook);
    const snow = THREE.MathUtils.smoothstep(y, 110, 260) * 0.62 + 0.32;
    hCols[i * 3] = snow;
    hCols[i * 3 + 1] = snow * 0.99;
    hCols[i * 3 + 2] = Math.min(1, snow * 1.04);
  }
  hornGeo.setAttribute('color', new THREE.BufferAttribute(hCols, 3));
  hornGeo.computeVertexNormals();
  const matterhorn = new THREE.Mesh(
    hornGeo,
    new THREE.MeshStandardMaterial({ map: textures.mountainRock, normalMap: getProceduralNormalMap(textures.mountainRock), normalScale: new THREE.Vector2(0.24, 0.24), vertexColors: true, roughness: 0.86 })
  );
  matterhorn.position.set(-40, 195, -240);
  matterhorn.castShadow = true;
  g.add(matterhorn);

  // Cozy Gabled Swiss Timber Chalets in Zermatt Valley!
  const arch = createImperfectBuildingArchetypes();
  const chaletMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, normalMap: textures.woodFloorNormal, normalScale: new THREE.Vector2(0.24, 0.24), roughness: 0.88 });
  const chalets = new THREE.InstancedMesh(arch.gabledTownhouse, chaletMat, 75);
  const dummy = new THREE.Object3D();
  const [originX, originZ] = ALPS_ORIGIN;
  const onHorn = (x: number, z: number) => Math.hypot(x + 40, z + 240) < 275;
  const sites: Array<[number, number]> = [];
  const timber = ['#8f9a9c', '#b3bcba', '#6f7a7c', '#c3c8c2'];
  const tint = new THREE.Color();
  for (let i = 0; i < 240 && sites.length < 75; i++) {
    const a = i * 2.39996;
    const r = 30 + ((i * 37) % 250);
    const cx = 80 + Math.cos(a) * r;
    const cz = 140 + Math.sin(a) * r;
    const wx = originX + cx, wz = originZ + cz;
    // Chalets keep off the road, the rock face, steep ground and one another.
    if (onHorn(cx, cz) || isNearGlobalHighway(wx, wz, 24) || sites.some(([x, z]) => Math.hypot(x - cx, z - cz) < 24)) continue;
    const corners = [[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([dx, dz]) => sampleInfiniteGroundHeight(wx + dx, wz + dz));
    const low = Math.min(...corners);
    if (low < 1.5 || Math.max(...corners) - low > 4.5) continue;
    // Gables face down the slope, towards the view.
    const facing = Math.atan2(corners[0] + corners[2] - corners[1] - corners[3], corners[0] + corners[1] - corners[2] - corners[3]);
    dummy.position.set(cx, low - 0.4, cz);
    dummy.rotation.set(0, facing + ((i % 5) - 2) * 0.08, 0);
    dummy.scale.set(11 + (i % 5) * 1.4, 8 + (i % 4) * 1.5, 10 + (i % 3) * 1.8);
    dummy.updateMatrix();
    chalets.setMatrixAt(sites.length, dummy.matrix);
    chalets.setColorAt(sites.length, tint.set(timber[i % timber.length]));
    sites.push([cx, cz]);
  }
  chalets.count = sites.length;
  chalets.instanceMatrix.needsUpdate = true;
  chalets.computeBoundingSphere();
  g.add(chalets);

  // Alpine Conifer Forest on valley slopes
  const trees = createOrganicTreeGeometries();
  const pineCount = 220;
  const trunks = new THREE.InstancedMesh(
    trees.trunk,
    new THREE.MeshStandardMaterial({ color: '#4d3527', roughness: 0.92 }),
    pineCount
  );
  const pines = new THREE.InstancedMesh(
    trees.pineCanopy,
    new THREE.MeshStandardMaterial({ color: '#245234', roughness: 0.88 }),
    pineCount
  );
  let placed = 0;
  for (let i = 0; i < pineCount * 2 && placed < pineCount; i++) {
    const tx = -650 + ((i * 197) % 1300);
    const tz = -520 + ((i * 271) % 1040);
    const ty = getAlpineMountainHeightAt(tx, tz);
    if (ty > 105 || onHorn(tx, tz) || isNearGlobalHighway(originX + tx, originZ + tz, 14) || sites.some(([x, z]) => Math.hypot(x - tx, z - tz) < 14)) continue;
    const s = 0.85 + (i % 7) * 0.14;
    dummy.position.set(tx, ty - 0.3, tz);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);
    pines.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  trunks.count = placed;
  pines.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  pines.instanceMatrix.needsUpdate = true;
  trunks.computeBoundingSphere();
  pines.computeBoundingSphere();
  g.add(trunks, pines);
  return g;
}

/**
 * 5. DUBAI — Sculpted Spiraling Y-Plan Burj Khalifa Megatall Spire + Curved Sail Burj Al Arab
 */
export function createDubaiLandmarks(
  uniforms: UrbanShaderUniforms,
  textures: ProceduralTextureBundle
): THREE.Group {
  const g = new THREE.Group();
  const glassMat = makeUrbanMat('#b8d4ec', uniforms, { roughness: 0.14, metalness: 0.78, style: 0.9 });
  const silverMat = makeMetalMat(textures, '#e2e8f0', 0.2, 0.92);
  const sailWhite = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.38, metalness: 0.2 });

  // BURJ KHALIFA — Authentic Y-shaped 3-wing spiraling stepped setbacks up to 420m!
  const burj = new THREE.Group();
  const coreShaft = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 16, 335, 12), glassMat);
  coreShaft.position.y = 167.5;
  coreShaft.castShadow = true;
  burj.add(coreShaft);

  for (let wing = 0; wing < 3; wing++) {
    const a = (wing / 3) * Math.PI * 2;
    for (let tier = 0; tier < 6; tier++) {
      const tierH = 295 - tier * 42 - wing * 12;
      if (tierH < 30) continue;
      const radDist = 26 - tier * 3.4;
      const wRad = 11 - tier * 1.1;
      const lobe = new THREE.Mesh(new THREE.CylinderGeometry(wRad * 0.75, wRad, tierH, 10), glassMat);
      lobe.position.set(Math.cos(a) * radDist, tierH * 0.5, Math.sin(a) * radDist);
      lobe.castShadow = true;
      burj.add(lobe);
    }
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 3.8, 95, 10), silverMat);
  spire.position.y = 375;
  burj.add(spire);
  g.add(burj);

  // BURJ AL ARAB — Sculpted billowing curved sail hotel with white diagonal exoskeleton cross-bracing, sky restaurant & helipad!
  const sailGroup = new THREE.Group();
  const island = new THREE.Mesh(
    new THREE.CylinderGeometry(54, 64, 6.5, 20),
    new THREE.MeshStandardMaterial({ map: textures.sand, normalMap: getProceduralNormalMap(textures.sand), normalScale: new THREE.Vector2(0.24, 0.24), color: '#e6c78c', roughness: 0.88 })
  );
  island.position.y = 1;
  const seawallRing = new THREE.Mesh(new THREE.TorusGeometry(55, 2.2, 8, 28), silverMat);
  seawallRing.rotation.x = Math.PI / 2;
  seawallRing.position.y = 3.2;

  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(36, 0);
  sailShape.quadraticCurveTo(54, 72, 10, 148);
  sailShape.lineTo(0, 152);
  sailShape.closePath();
  const sailGeo = new THREE.ExtrudeGeometry(sailShape, { depth: 22, bevelEnabled: true, bevelSize: 1.4, bevelThickness: 1.4 });
  sailGeo.translate(-14, 4, -11);
  const sailMesh = new THREE.Mesh(sailGeo, sailWhite);
  sailMesh.castShadow = true;

  // Iconic steel X-frame diagonal exoskeleton struts & cantilevered Al Muntaha sky restaurant!
  for (let b = 0; b < 4; b++) {
    const by = 22 + b * 32;
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 30), silverMat);
    crossBar.position.set(-14, by, 0);
    sailGroup.add(crossBar);
    for (const s of [-1, 1]) {
      const diag = new THREE.Mesh(new THREE.BoxGeometry(2.0, 34, 2.0), silverMat);
      diag.position.set(-14, by + 16, s * 13.5);
      diag.rotation.x = s * 0.52;
      sailGroup.add(diag);
    }
  }
  const skyRestaurant = new THREE.Mesh(new THREE.BoxGeometry(10, 6.5, 58), glassMat);
  skyRestaurant.position.set(-16, 118, 0);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, 192, 10), silverMat);
  mast.position.set(-14, 98, 0);
  const helipad = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 8.2, 1.8, 20), silverMat);
  helipad.position.set(18, 128, 0);
  const heliSupport = new THREE.Mesh(new THREE.BoxGeometry(16, 2.4, 6), silverMat);
  heliSupport.position.set(8, 126.5, 0);

  // Curved causeway bridge connecting the private island cleanly toward mainland Dubai
  const causeway = new THREE.Mesh(new THREE.BoxGeometry(110, 3.2, 12), new THREE.MeshStandardMaterial({ map: textures.asphalt, normalMap: getProceduralNormalMap(textures.asphalt), normalScale: new THREE.Vector2(0.24, 0.24), roughness: 0.78 }));
  causeway.position.set(-92, 3.2, 0);

  sailGroup.add(island, seawallRing, sailMesh, skyRestaurant, mast, helipad, heliSupport, causeway);
  sailGroup.position.set(320, 0, 210);
  g.add(sailGroup);
  return g;
}

/**
 * 6. AGRA / TAJ MAHAL — Sculpted White Marble Mausoleum, Bulbous Onion Dome, 4 Minarets & Reflecting Pool
 */
export function createTajMahalLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const marble = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.08, 0.08),
    color: '#f5f7fa',
    roughness: 0.30,
    metalness: 0.06,
  });
  const redSandstone = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#a84b36',
    roughness: 0.82,
  });
  const goldMat = makeMetalMat(textures, '#fbbf24', 0.2, 0.95);
  const poolWater = new THREE.MeshPhysicalMaterial({
    color: '#2c7da0',
    roughness: 0.06,
    metalness: 0.25,
    clearcoat: 1,
  });

  // Elevated Marble Terrace Plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(108, 8, 108), marble);
  plinth.position.y = 4;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Chamfered Central Mausoleum Block
  const mainBlock = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 32, 8), marble);
  mainBlock.rotation.y = Math.PI / 8;
  mainBlock.position.y = 24;
  mainBlock.castShadow = true;
  g.add(mainBlock);

  // Sculpted Bulbous Mughal Onion Dome (LatheGeometry!)
  const domePts = [
    new THREE.Vector2(15.5, 0),
    new THREE.Vector2(16.2, 5),
    new THREE.Vector2(19.5, 14),
    new THREE.Vector2(17.8, 22),
    new THREE.Vector2(11.5, 29),
    new THREE.Vector2(4.2, 34),
    new THREE.Vector2(0.5, 39),
  ];
  const mainDome = new THREE.Mesh(new THREE.LatheGeometry(domePts, 32), marble);
  mainDome.position.y = 39;
  mainDome.castShadow = true;
  g.add(mainDome);

  // Eight fine raised marble ribs follow the actual onion profile instead of reading as a smooth sphere.
  const ribProfile = domePts.map(([radius, height]) =>
    new THREE.Vector3(radius * 1.012, height + 39, 0)
  );
  const ribCurve = new THREE.CatmullRomCurve3(ribProfile);
  for (let rib = 0; rib < 8; rib++) {
    const angle = (rib / 8) * Math.PI * 2;
    const points = ribCurve.getPoints(28).map((point) => new THREE.Vector3(
      point.x * Math.sin(angle),
      point.y,
      point.x * Math.cos(angle)
    ));
    const curve = new THREE.CatmullRomCurve3(points);
    const ribGeo = new THREE.TubeGeometry(curve, 28, 0.12, 5, false);
    g.add(new THREE.Mesh(ribGeo, marble));
  }
  const finialBase = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.12, 0.7, 12), goldMat);
  finialBase.position.y = 78.6;
  const finialNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.42, 3.1, 10), goldMat);
  finialNeck.position.y = 80.4;
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.1, 10), goldMat);
  finial.position.y = 83.0;
  g.add(finialBase, finialNeck, finial);

  // 4 Corner Chhatri Pavilion Domes
  for (const sx of [-20, 20]) {
    for (const sz of [-20, 20]) {
      const ch = new THREE.Mesh(new THREE.LatheGeometry(domePts, 18), marble);
      ch.scale.setScalar(0.32);
      ch.position.set(sx, 45.8, sz);
      g.add(ch);

      // The four corner kiosks sit visibly on slender columns resting on the y=40.0 roof slab.
      for (const cx of [-1, 1]) {
        for (const cz of [-1, 1]) {
          const column = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.34, 5.4, 10), marble);
          column.position.set(sx + cx * 3.15, 42.7, sz + cz * 3.15);
          const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.32, 0.34, 10), marble);
          capital.position.set(sx + cx * 3.15, 45.55, sz + cz * 3.15);
          g.add(column, capital);
        }
      }
      const kioskBase = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.5, 0.42, 16), marble);
      kioskBase.position.set(sx, 45.85, sz);
      g.add(kioskBase);
    }
  }

  // 4 Slightly Outward-Leaning Corner Minarets (real earthquake-safety architectural detail!)
  for (const sx of [-48, 48]) {
    for (const sz of [-48, 48]) {
      const min = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.2, 48, 14), marble);
      shaft.position.y = 24;
      const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(4.35, 4.45, 0.72, 16), marble);
      baseCollar.position.y = 1.0;
      min.add(baseCollar);

      // Three projecting octagonal balconies, each with a continuous rail and individual balusters.
      const balconyLevels = [
        { y: 14.5, radius: 4.05 },
        { y: 28.5, radius: 3.55 },
        { y: 41.0, radius: 3.12 },
      ];
      for (const level of balconyLevels) {
        const deck = new THREE.Mesh(
          new THREE.CylinderGeometry(level.radius, level.radius + 0.24, 0.48, 16),
          marble
        );
        deck.position.y = level.y;
        min.add(deck);

        const rail = new THREE.Mesh(
          new THREE.TorusGeometry(level.radius - 0.16, 0.105, 7, 24),
          marble
        );
        rail.rotation.x = Math.PI / 2;
        rail.position.y = level.y + 0.95;
        min.add(rail);

        for (let post = 0; post < 16; post++) {
          const a = (post / 16) * Math.PI * 2;
          const baluster = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.82, 7), marble);
          baluster.position.set(
            Math.cos(a) * (level.radius - 0.16),
            level.y + 0.52,
            Math.sin(a) * (level.radius - 0.16)
          );
          min.add(baluster);
        }
      }

      const topDrum = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 3.05, 1.05, 16), marble);
      topDrum.position.y = 47.3;
      const topDome = new THREE.Mesh(new THREE.SphereGeometry(2.8, 16, 10), marble);
      topDome.scale.y = 0.78;
      topDome.position.y = 49.9;
      const minaretFinial = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.1, 8), goldMat);
      minaretFinial.position.y = 52.4;
      min.add(shaft, topDrum, topDome, minaretFinial);

      // Bake the numerous same-material balcony pieces into one static mesh per minaret.
      // This keeps the added balustrade detail from multiplying draw calls across four towers.
      const marblePieces: THREE.BufferGeometry[] = [];
      for (const child of [...min.children]) {
        if (child === minaretFinial) continue;
        const part = (child as THREE.Mesh).geometry.clone();
        child.updateMatrix();
        part.applyMatrix4(child.matrix);
        marblePieces.push(part);
        (child as THREE.Mesh).geometry.dispose();
      }
      const minaretGeo = safeMergeGeometries(marblePieces);
      marblePieces.forEach((part) => part.dispose());
      min.clear();
      const minaretMesh = new THREE.Mesh(minaretGeo, marble);
      minaretMesh.castShadow = true;
      minaretMesh.receiveShadow = true;
      min.add(minaretMesh, minaretFinial);

      min.position.set(sx, 8, sz);
      min.rotation.z = sx > 0 ? -0.025 : 0.025;
      min.rotation.x = sz > 0 ? 0.025 : -0.025;
      g.add(min);
    }
  }

  // Recessed monumental iwans on all four faces of the mausoleum, with layered marble archivolts.
  const recessMat = new THREE.MeshStandardMaterial({
    color: '#51423d',
    roughness: 0.94,
    metalness: 0.0,
  });
  const pietraMat = new THREE.MeshStandardMaterial({ color: '#8f4a42', roughness: 0.52, metalness: 0.04 });
  const jadeInlayMat = new THREE.MeshStandardMaterial({ color: '#3f7767', roughness: 0.48, metalness: 0.04 });
  for (let face = 0; face < 4; face++) {
    const portal = new THREE.Group();
    const opening = new THREE.Shape();
    opening.moveTo(-5.8, 0);
    opening.lineTo(-5.8, 14.5);
    opening.quadraticCurveTo(-5.8, 22, 0, 22);
    opening.quadraticCurveTo(5.8, 22, 5.8, 14.5);
    opening.lineTo(5.8, 0);
    opening.closePath();
    const recess = new THREE.Mesh(
      new THREE.ExtrudeGeometry(opening, { depth: 0.22, bevelEnabled: false, curveSegments: 10 }),
      recessMat
    );
    recess.position.set(0, 8, 0);
    portal.add(recess);

    const frameCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.8, 8.2, 0.18),
      new THREE.Vector3(-6.8, 22.8, 0.18),
      new THREE.Vector3(-5.9, 28.0, 0.18),
      new THREE.Vector3(-3.5, 30.0, 0.18),
      new THREE.Vector3(0, 30.5, 0.18),
      new THREE.Vector3(3.5, 30.0, 0.18),
      new THREE.Vector3(5.9, 28.0, 0.18),
      new THREE.Vector3(6.8, 22.8, 0.18),
      new THREE.Vector3(6.8, 8.2, 0.18),
    ]);
    portal.add(new THREE.Mesh(new THREE.TubeGeometry(frameCurve, 28, 0.52, 8, false), marble));

    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.85, 14.5, 0.9), marble);
      jamb.position.set(side * 6.8, 15.25, 0.22);
      const capital = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.65, 1.05), marble);
      capital.position.set(side * 6.8, 22.65, 0.22);
      portal.add(jamb, capital);
    }

    const spandrel = new THREE.Mesh(new THREE.BoxGeometry(14.6, 1.0, 0.74), marble);
    spandrel.position.set(0, 30.85, 0.2);
    portal.add(spandrel);

    // Keep the dark recess separate, but merge all surrounding marble into one façade detail mesh.
    const portalMarble: THREE.BufferGeometry[] = [];
    for (const child of [...portal.children]) {
      if (child === recess) continue;
      const part = (child as THREE.Mesh).geometry.clone();
      child.updateMatrix();
      part.applyMatrix4(child.matrix);
      portalMarble.push(part);
      (child as THREE.Mesh).geometry.dispose();
    }
    const portalFrameGeo = safeMergeGeometries(portalMarble);
    portalMarble.forEach((part) => part.dispose());
    portal.clear();
    const portalFrame = new THREE.Mesh(portalFrameGeo, marble);
    portalFrame.castShadow = true;
    portal.add(recess, portalFrame);

    // Restrained pietra-dura rosette above each iwan, with radial stone petals and
    // a contrasting jade border so the marble elevations have more than plain white mass.
    const rosetteRing = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.075, 8, 32), pietraMat);
    rosetteRing.position.set(0, 26.0, 0.34);
    const rosetteInner = new THREE.Mesh(new THREE.CircleGeometry(0.88, 24), jadeInlayMat);
    rosetteInner.position.set(0, 26.0, 0.33);
    const rosetteParts: THREE.BufferGeometry[] = [];
    for (let petal = 0; petal < 8; petal++) {
      const angle = (petal / 8) * Math.PI * 2;
      const motif = new THREE.SphereGeometry(0.22, 8, 6);
      motif.scale(0.72, 1.42, 0.32);
      motif.rotateZ(angle);
      motif.translate(Math.cos(angle) * 0.48, 26.0 + Math.sin(angle) * 0.48, 0.38);
      rosetteParts.push(motif);
    }
    const rosettePetalsGeo = safeMergeGeometries(rosetteParts);
    rosetteParts.forEach((part) => part.dispose());
    portal.add(rosetteRing, rosetteInner, new THREE.Mesh(rosettePetalsGeo, pietraMat));

    portal.position.set(Math.sin(face * Math.PI / 2) * 34.0, 0, Math.cos(face * Math.PI / 2) * 34.0);
    portal.rotation.y = face * Math.PI / 2;
    g.add(portal);
  }

  // Charbagh Reflecting Pool & Red Sandstone Darwaza Gate
  const pool = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 210), poolWater);
  pool.position.set(0, 0.4, 168);
  const poolCurb = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.35, 212.5), marble);
  poolCurb.position.set(0, 0.18, 168);
  const gate = new THREE.Mesh(new THREE.BoxGeometry(44, 24, 22), redSandstone);
  gate.position.set(0, 12, 290);
  g.add(pool, poolCurb, gate);

  // The main gateway gains an inset pointed doorway and a high contrast stone surround.
  const gateDoor = new THREE.Mesh(new THREE.BoxGeometry(12, 17, 0.45), recessMat);
  gateDoor.position.set(0, 8.5, 278.8);
  const gateLintel = new THREE.Mesh(new THREE.BoxGeometry(15, 1.1, 1.0), marble);
  gateLintel.position.set(0, 17.4, 279.0);
  const gatePiers = [-1, 1].map((side) => {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.1, 18, 1.0), marble);
    pier.position.set(side * 7.0, 9, 279.0);
    return pier;
  });
  g.add(gateDoor, gateLintel, ...gatePiers);
  return g;
}

/**
 * 7. BEIJING / GREAT WALL OF CHINA — Winding Weathered Stone Wall over Mountain Ridges + Watchtowers
 */
export function createGreatWallTerrainAndLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  // Continuous unified Great Wall mountain ridge terrain is rendered by infiniteWorld.ts (zero floating cliff seams!)
  const wallRidgeHeight = getGreatWallHeightAt;

  // Winding Weathered Stone Great Wall segments + Watchtowers along the undulating dragon spine!
  const wallMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#b5afa2',
    roughness: 0.9,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.65 });

  const wallSegmentParts: THREE.BufferGeometry[] = [
    perturbGeometryWatertight(new THREE.BoxGeometry(24, 14, 9.5, 3, 2, 2), {
      amplitudeX: 0.45,
      amplitudeY: 0.55,
      amplitudeZ: 0.42,
      seed: 707,
      keepBottomFlat: true,
    }),
  ];

  // Build the wall walk, parapets and merlons once, then merge them into the repeated segment mesh.
  const walkway = new THREE.BoxGeometry(23.4, 0.34, 8.4);
  walkway.translate(0, 7.12, 0);
  wallSegmentParts.push(walkway);
  for (const side of [-1, 1]) {
    const parapet = new THREE.BoxGeometry(23.2, 0.82, 0.72);
    parapet.translate(0, 7.62, side * 4.15);
    wallSegmentParts.push(parapet);

    for (const merlonX of [-9.0, -3.0, 3.0, 9.0]) {
      const merlon = new THREE.BoxGeometry(2.05, 1.12, 0.94);
      merlon.translate(merlonX, 8.55, side * 4.12);
      wallSegmentParts.push(merlon);
    }

    const coping = new THREE.BoxGeometry(23.0, 0.16, 0.88);
    coping.translate(0, 8.12, side * 4.15);
    wallSegmentParts.push(coping);
  }
  const wallSegmentGeo = safeMergeGeometries(wallSegmentParts);
  wallSegmentParts.forEach((part) => part.dispose());

  const steps = 68;
  for (let i = 0; i < steps; i++) {
    const x0 = -780 + i * 23;
    const z0 = Math.sin(x0 * 0.0028) * 185 + Math.cos(x0 * 0.0065) * 65;
    const y0 = wallRidgeHeight(x0, z0);

    const x1 = x0 + 23;
    const z1 = Math.sin(x1 * 0.0028) * 185 + Math.cos(x1 * 0.0065) * 65;
    const y1 = wallRidgeHeight(x1, z1);

    const seg = new THREE.Mesh(wallSegmentGeo, wallMat);
    seg.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 3.5, (z0 + z1) * 0.5);
    seg.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    seg.rotation.z = Math.atan2(y1 - y0, Math.hypot(x1 - x0, z1 - z0));
    seg.castShadow = true;
    seg.receiveShadow = true;
    g.add(seg);

    // Every 8th segment gets a weathered square Stone Beacon Watchtower + Pagoda Roof!
    if (i % 8 === 3) {
      const tower = new THREE.Group();
      const tGeo = perturbGeometryWatertight(new THREE.BoxGeometry(17, 22, 17, 2, 3, 2), {
        amplitudeX: 0.45,
        amplitudeY: 0.4,
        amplitudeZ: 0.45,
        seed: 720 + i,
        keepBottomFlat: true,
      });
      const body = new THREE.Mesh(tGeo, wallMat);
      body.position.y = 8;
      body.castShadow = true;
      const lowerEave = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 12.6, 2.8, 16), roofMat);
      lowerEave.position.y = 20.4;
      const windowMat = new THREE.MeshStandardMaterial({
        color: '#282f39',
        roughness: 0.92,
        metalness: 0.02,
      });
      // Recessed arrow slits on each elevation and a deep entrance below the upper eave.
      for (let face = 0; face < 4; face++) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.72, 4.6, 0.16), windowMat);
        slit.position.set(0, 10.5, 8.58);
        slit.rotation.y = face * Math.PI / 2;
        tower.add(slit);
      }
      const doorway = new THREE.Mesh(new THREE.BoxGeometry(3.2, 5.8, 0.2), windowMat);
      doorway.position.set(0, 2.8, 8.62);
      tower.add(doorway);

      // Corner buttresses, framed arrow slits and a short processional stair give
      // the watchtower a constructed stone silhouette rather than a bare box.
      const towerDetailParts: THREE.BufferGeometry[] = [];
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pier = new THREE.BoxGeometry(0.62, 19.5, 0.62);
          pier.translate(sx * 7.85, 9.8, sz * 7.85);
          towerDetailParts.push(pier);
        }
      }
      for (const side of [-1, 1]) {
        const jamb = new THREE.BoxGeometry(0.16, 5.0, 0.34);
        jamb.translate(side * 0.52, 10.5, 8.72);
        towerDetailParts.push(jamb);
      }
      const slitHead = new THREE.BoxGeometry(1.18, 0.16, 0.38);
      slitHead.translate(0, 13.0, 8.72);
      const slitSill = new THREE.BoxGeometry(1.18, 0.16, 0.42);
      slitSill.translate(0, 8.0, 8.74);
      towerDetailParts.push(slitHead, slitSill);
      for (let step = 0; step < 4; step++) {
        const stair = new THREE.BoxGeometry(4.8, 0.12, 0.82);
        stair.translate(0, 0.06 + step * 0.12, 11.1 - step * 0.76);
        towerDetailParts.push(stair);
      }
      const doorJambL = new THREE.BoxGeometry(0.22, 5.9, 0.42);
      doorJambL.translate(-1.72, 2.85, 8.76);
      const doorJambR = new THREE.BoxGeometry(0.22, 5.9, 0.42);
      doorJambR.translate(1.72, 2.85, 8.76);
      const doorLintel = new THREE.BoxGeometry(3.7, 0.28, 0.46);
      doorLintel.translate(0, 5.72, 8.76);
      towerDetailParts.push(doorJambL, doorJambR, doorLintel);
      const towerDetailGeo = safeMergeGeometries(towerDetailParts);
      towerDetailParts.forEach((part) => part.dispose());
      const towerDetails = new THREE.Mesh(towerDetailGeo, wallMat);
      towerDetails.castShadow = true;
      towerDetails.receiveShadow = true;
      tower.add(towerDetails);

      const upperDrum = new THREE.Mesh(new THREE.CylinderGeometry(7.7, 9.6, 1.25, 16), roofMat);
      upperDrum.position.y = 22.3;
      const upperPagoda = new THREE.Mesh(new THREE.ConeGeometry(9.6, 4.8, 16), roofMat);
      upperPagoda.position.y = 25.1;
      const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 2.1, 0.9, 12), roofMat);
      roofCap.position.y = 27.75;
      const roofFinial = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.2, 8), roofMat);
      roofFinial.position.y = 29.3;
      tower.add(body, lowerEave, upperDrum, upperPagoda, roofCap, roofFinial);
      tower.position.set(x0, y0, z0);
      tower.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      g.add(tower);
    }
  }
  return g;
}

/**
 * 8. SYDNEY — Sculpted Multi-Shell Sydney Opera House + Steel Harbour Arch Bridge
 */
export function createSydneyLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: '#f5f1e6',
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.65,
  });
  const podiumMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#c7b8a3',
    roughness: 0.8,
  });
  const steelArchMat = makeMetalMat(textures, '#64748b', 0.42, 0.72);
  const pylonStone = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#a89f91',
    roughness: 0.85,
  });

  // SYDNEY OPERA HOUSE (Bennelong Point Podium + 8 Sweeping Curved Sail Shells!)
  const opera = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(92, 11, 66), podiumMat);
  base.position.y = 4;
  opera.add(base);

  // The opera shells sit on a working glass foyer, not a featureless concrete plinth.
  const foyerGlass = new THREE.MeshPhysicalMaterial({
    color: '#9fb9c8', roughness: 0.12, metalness: 0.24,
    transparent: true, opacity: 0.48, clearcoat: 1,
  });
  const foyerFrame = new THREE.MeshStandardMaterial({ color: '#64717b', roughness: 0.34, metalness: 0.78 });
  const foyerDoor = new THREE.MeshPhysicalMaterial({
    color: '#d7e4ea', roughness: 0.12, metalness: 0.3, clearcoat: 1,
  });
  // North-facing public entrance glazing, divided into tall, human-scale bays.
  for (let bay = 0; bay < 10; bay++) {
    const bx = -41.4 + bay * 9.2;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(8.72, 5.8, 0.16), foyerGlass);
    pane.position.set(bx, 4.9, 33.12);
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.16, 6.2, 0.22), foyerFrame);
    mullion.position.set(bx + 4.52, 4.9, 33.18);
    opera.add(pane, mullion);
  }
  for (const side of [-1, 1]) {
    for (let bay = 0; bay < 7; bay++) {
      const bz = -27 + bay * 8.8;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.8, 8.3), foyerGlass);
      pane.position.set(side * 46.12, 4.9, bz);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.22, 6.2, 0.14), foyerFrame);
      mullion.position.set(side * 46.18, 4.9, bz + 4.15);
      opera.add(pane, mullion);
    }
  }
  const entranceHeader = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.38, 0.48), foyerFrame);
  entranceHeader.position.set(0, 8.15, 33.25);
  const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(2.0, 5.6, 0.12), foyerDoor);
  leftDoor.position.set(-1.02, 4.8, 33.28);
  const rightDoor = leftDoor.clone();
  rightDoor.position.x = 1.02;
  opera.add(entranceHeader, leftDoor, rightDoor);
  // Broad approach stair and landing anchor the public entrance to the harbour promenade.
  for (let step = 0; step < 5; step++) {
    const stair = new THREE.Mesh(
      new THREE.BoxGeometry(24 + step * 2.2, 0.42, 1.25),
      podiumMat
    );
    stair.position.set(0, 0.22 + step * 0.42, 36.8 + step * 1.2);
    opera.add(stair);
  }
  const entryLanding = new THREE.Mesh(new THREE.BoxGeometry(29, 0.36, 3.0), podiumMat);
  entryLanding.position.set(0, 2.2, 43.0);
  opera.add(entryLanding);

  const shellSpecs: Array<[number, number, number, number, number]> = [
    [-22, 10, -10, 26, 0.25],
    [-4, 10, -10, 36, 0.18],
    [16, 10, -10, 28, -0.2],
    [-26, 10, 14, 21, 0.22],
    [-10, 10, 14, 30, 0.14],
    [10, 10, 14, 23, -0.18],
  ];
  shellMat.side = THREE.DoubleSide;
  for (const [sx, sy, sz, h, tilt] of shellSpecs) {
    const shellRadius = h * 0.58;
    const phiLength = Math.PI * 0.72;
    const thetaLength = Math.PI * 0.62;
    const shellGeo = new THREE.SphereGeometry(shellRadius, 24, 18, 0, phiLength, 0, thetaLength);
    shellGeo.scale(0.65, 1.35, 1.0);
    const shell = new THREE.Mesh(shellGeo, shellMat);
    shell.position.set(sx, sy, sz);
    shell.rotation.set(0, tilt > 0 ? 0.2 : Math.PI - 0.2, tilt);
    shell.castShadow = true;
    opera.add(shell);

    // Fine raised seam ribs follow the curved shell surface instead of floating as straight bars.
    const ribParts: THREE.BufferGeometry[] = [];
    for (let rib = 0; rib < 7; rib++) {
      const phi = 0.07 + (rib / 6) * (phiLength - 0.14);
      const points: THREE.Vector3[] = [];
      for (let sample = 0; sample <= 16; sample++) {
        const theta = 0.10 + (sample / 16) * (thetaLength - 0.10);
        const r = shellRadius * 1.006;
        points.push(new THREE.Vector3(
          r * Math.sin(theta) * Math.cos(phi),
          r * Math.cos(theta),
          r * Math.sin(theta) * Math.sin(phi)
        ));
      }
      ribParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 20, 0.12, 5, false));
    }
    const ribGeo = safeMergeGeometries(ribParts);
    ribParts.forEach((part) => part.dispose());
    ribGeo.scale(0.65, 1.35, 1.0);
    const ribs = new THREE.Mesh(ribGeo, shellMat);
    ribs.position.copy(shell.position);
    ribs.rotation.copy(shell.rotation);
    opera.add(ribs);
  }
  opera.position.set(115, 0, 45);
  g.add(opera);

  // SYDNEY HARBOUR BRIDGE ("The Coathanger" Steel Through-Arch + Twin Granite Pylons + Drivable Approach Ramps!)
  const bridge = new THREE.Group();
  const sBridgeSpan = 340;
  const sHalfSpan = sBridgeSpan * 0.5;
  const sDeckY = 32;
  const sDeckThick = 4;
  const sDeckTopY = sDeckY + sDeckThick * 0.5; // 34.0
  const sRoadTex = textures.asphalt.clone();
  sRoadTex.needsUpdate = true;
  sRoadTex.repeat.set(1, 14);
  const sRoadMat = new THREE.MeshStandardMaterial({ map: sRoadTex, roughness: 0.8 });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(22, sDeckThick, sBridgeSpan), sRoadMat);
  deck.position.y = sDeckY;
  deck.receiveShadow = true;
  bridge.add(deck);

  for (const sx of [-10.7, 10.7]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.35, sBridgeSpan), steelArchMat);
    rail.position.set(sx, sDeckTopY + 0.65, 0);
    bridge.add(rail);
  }

  // Smoothly graded 96m approach ramps on North & South ends touching down at y = 0.08
  const sRampLen = 96;
  const sDy = sDeckTopY - 0.08;
  const sHyp = Math.hypot(sRampLen, sDy);
  const sSlope = Math.atan2(sDy, sRampLen);
  const sRampThick = 1.6;
  for (const endDir of [-1, 1]) {
    const zMid = endDir * (sHalfSpan + sRampLen * 0.5);
    const yMid = (sDeckTopY + 0.08) * 0.5;
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(19.5, sRampThick, sHyp + 0.6), sRoadMat);
    ramp.position.set(
      0,
      yMid - sRampThick * 0.5 * Math.cos(sSlope),
      zMid - endDir * sRampThick * 0.5 * Math.sin(sSlope)
    );
    ramp.rotation.x = endDir * sSlope;
    ramp.receiveShadow = true;
    bridge.add(ramp);

    for (const sx of [-9.4, 9.4]) {
      const rBarrier = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, sHyp + 0.4), steelArchMat);
      rBarrier.position.set(sx, yMid + 0.62 * Math.cos(sSlope), zMid + endDir * 0.62 * Math.sin(sSlope));
      rBarrier.rotation.x = endDir * sSlope;
      bridge.add(rBarrier);
    }

    for (const rFrac of [0.25, 0.55, 0.8]) {
      const rz = endDir * (sHalfSpan + sRampLen * rFrac);
      const surfY = THREE.MathUtils.lerp(sDeckTopY, 0.08, rFrac);
      const underTopY = surfY - sRampThick / Math.cos(sSlope) - 0.65;
      if (underTopY > 2.2) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(17.5, 1.5, 3.0), pylonStone);
        cap.position.set(0, underTopY - 0.75, rz);
        bridge.add(cap);
        const colH = underTopY - 1.5 + 2.0;
        for (const px of [-6.8, 6.8]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(2.5, colH, 2.6), pylonStone);
          col.position.set(px, -2.0 + colH * 0.5, rz);
          bridge.add(col);
        }
      }
    }
  }

  for (const zP of [-148, 148]) {
    for (const xP of [-15, 15]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(10, 66, 16), pylonStone);
      pylon.position.set(xP, 33, zP);
      pylon.castShadow = true;
      bridge.add(pylon);
    }
  }
  // Dual parabolic steel arch ribs + vertical hanger struts
  for (const xSide of [-11, 11]) {
    const upperPts: THREE.Vector3[] = [];
    const lowerPts: THREE.Vector3[] = [];
    const hangerParts: THREE.BufferGeometry[] = [];
    for (let s = 0; s <= 18; s++) {
      const t = s / 18;
      const z = THREE.MathUtils.lerp(-144, 144, t);
      const parabola = 1 - Math.pow(t * 2 - 1, 2);
      upperPts.push(new THREE.Vector3(xSide, 34 + parabola * 74, z));
      lowerPts.push(new THREE.Vector3(xSide, 28 + parabola * 58, z));
      if (s > 1 && s < 17) {
        const h = 34 + parabola * 74 - 32;
        if (h > 4) {
          const hanger = new THREE.CylinderGeometry(0.45, 0.45, h, 5);
          hanger.translate(xSide, 32 + h * 0.5, z);
          hangerParts.push(hanger);
        }
      }
    }
    const hangerGeo = safeMergeGeometries(hangerParts);
    hangerParts.forEach((part) => part.dispose());
    bridge.add(
      new THREE.Mesh(hangerGeo, steelArchMat),
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(upperPts), 24, 1.9, 6, false), steelArchMat),
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lowerPts), 24, 1.6, 6, false), steelArchMat)
    );
  }
  bridge.position.set(-75, 0, -25);
  g.add(bridge);
  return g;
}

/**
 * 9. REYKJAVIK & ARCTIC FJORDS — Stepped Basalt Hallgrimskirkja, Volcanic Cliffs, Blue Lagoon & Icebergs
 */
export function createReykjavikLandmarks(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: getProceduralNormalMap(textures.concrete), normalScale: new THREE.Vector2(0.24, 0.24), color: '#dce1e8', roughness: 0.72 });
  const basaltMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24), color: '#373b42', roughness: 0.94 });
  const lagoonMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.45,
    roughness: 0.14,
    clearcoat: 1,
  });
  const iceMat = new THREE.MeshPhysicalMaterial({ color: '#dbeafe', roughness: 0.2, clearcoat: 0.9 });

  // Hallgrimskirkja — Stepped Organ-Pipe Basalt Concrete Church Spire!
  const church = new THREE.Group();
  for (let i = -5; i <= 5; i++) {
    const stepH = 74 - Math.abs(i) * 10.5;
    const colMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, stepH, 10 + (5 - Math.abs(i)) * 2.2), concreteMat);
    colMesh.position.set(i * 3.5, stepH * 0.5, 0);
    colMesh.castShadow = true;
    church.add(colMesh);
  }
  church.position.set(0, 0, -30);
  g.add(church);

  // Basalt Glacial Cliff Ridge overlooking the Fjord!
  const cliffGeo = perturbGeometryWatertight(new THREE.CylinderGeometry(115, 195, 138, 32, 14), {
    amplitudeX: 22,
    amplitudeY: 14,
    amplitudeZ: 22,
    seed: 809,
    keepBottomFlat: true,
    bottomThreshold: -66,
  });
  const cliff = new THREE.Mesh(cliffGeo, basaltMat);
  cliff.position.set(-250, 64, -220);
  g.add(cliff);

  // Glowing Turquoise Geothermal Blue Lagoon!
  const lagoon = new THREE.Mesh(new THREE.CylinderGeometry(72, 82, 1.2, 32), lagoonMat);
  lagoon.position.set(210, 0.6, -180);
  g.add(lagoon);

  // Floating Jagged Arctic Icebergs in the Fjord!
  for (let i = 0; i < 9; i++) {
    const bergGeo = perturbGeometryWatertight(new THREE.ConeGeometry(16 + (i % 4) * 6, 22 + (i % 3) * 10, 22, 8), {
      amplitudeX: 3.8,
      amplitudeY: 2.5,
      amplitudeZ: 3.8,
      seed: 840 + i,
    });
    const berg = new THREE.Mesh(bergGeo, iceMat);
    berg.position.set(-320 + i * 95, 4, 210 + Math.sin(i * 1.4) * 65);
    berg.rotation.y = i * 0.9;
    g.add(berg);
  }
  return g;
}

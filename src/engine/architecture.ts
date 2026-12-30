import * as THREE from 'three';
import type { InteriorArchetype } from '../types';
import type { StreetPortal } from './interiors';
import { CityArchitecture, streetEntrance, type ArchStyle, type BuildingSpec } from './cityArchitecture';
import { buildEntrance } from './entrance';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { applyUrbanFidelityShader, createCityFacadeMaterial, type UrbanShaderUniforms } from './urbanShader';

export interface StructuralEnvelope {
  podiumW: number;
  podiumD: number;
  podiumH: number;
  shaftW: number;
  shaftD: number;
  shaftH: number;
  setbackW: number;
  setbackD: number;
  setbackH: number;
  mechW: number;
  mechD: number;
  mechH: number;
  totalHeight: number;
}

/**
 * Computes an exact cylindrical strut spanning strictly between point A and point B
 * so structural trusses, A-frames, backstay cables, and cross-braces connect with zero gaps.
 */
export function createStrutBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusTop: number,
  radiusBottom: number,
  material: THREE.Material,
  radialSegments = 8
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const length = dir.length();
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function makeEngineeredMat(
  color: string,
  uniforms: UrbanShaderUniforms,
  opts?: { roughness?: number; metalness?: number; style?: number; map?: THREE.Texture; normalMap?: THREE.Texture; windows?: boolean }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    map: opts?.map ?? null,
    normalMap: opts?.normalMap ?? getProceduralNormalMap(opts?.map),
    roughness: opts?.roughness ?? 0.84,
    metalness: opts?.metalness ?? 0.14,
  });
  return applyUrbanFidelityShader(mat, uniforms, {
    isPhotogrammetryTile: false,
    architecturalStyle: opts?.style ?? 0.15,
    facadeWindows: opts?.windows ?? true,
  });
}

function makeBrushedMetal(
  textures: ProceduralTextureBundle,
  color: string,
  roughness = 0.28,
  metalness = 0.84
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

function addBridgeBeacon(parent: THREE.Object3D, x: number, y: number, z: number): void {
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(1.5, 10, 10),
    new THREE.MeshStandardMaterial({
      color: '#ff3b30',
      emissive: '#ff3b30',
      emissiveIntensity: 3.4,
      roughness: 0.2,
    })
  );
  beacon.position.set(x, y, z);
  parent.add(beacon);
}

export interface BridgeElevationProfile {
  /** Top road surface Y on the flat main span */
  deckY: number;
  /** Along-axis start of the flat main bridge deck */
  spanMin: number;
  /** Along-axis end of the flat main bridge deck */
  spanMax: number;
  /** Horizontal length of each smooth drivable approach ramp connecting ground (0.08) to deckY */
  rampLen: number;
}

/**
 * Exact elevation (m) and longitudinal slope (dY/dAlong) along any roadway with a bridge profile.
 * Shared by bridge geometry, road splitting, and AI vehicle climbing kinematics so tires stay flush.
 */
export function evaluateBridgeElevation(
  along: number,
  profile: BridgeElevationProfile,
  groundY = 0.08
): { y: number; slope: number; onBridge: boolean } {
  const rampStartMin = profile.spanMin - profile.rampLen;
  const rampEndMax = profile.spanMax + profile.rampLen;

  if (along <= rampStartMin || along >= rampEndMax) {
    return { y: groundY, slope: 0, onBridge: false };
  }
  if (along >= profile.spanMin && along <= profile.spanMax) {
    return { y: profile.deckY, slope: 0, onBridge: true };
  }
  if (along < profile.spanMin) {
    const t = THREE.MathUtils.clamp((along - rampStartMin) / Math.max(1, profile.rampLen), 0, 1);
    const slope = (profile.deckY - groundY) / Math.max(1, profile.rampLen);
    return { y: THREE.MathUtils.lerp(groundY, profile.deckY, t), slope, onBridge: true };
  }
  const t = THREE.MathUtils.clamp((rampEndMax - along) / Math.max(1, profile.rampLen), 0, 1);
  const slope = -(profile.deckY - groundY) / Math.max(1, profile.rampLen);
  return { y: THREE.MathUtils.lerp(groundY, profile.deckY, t), slope, onBridge: true };
}

/**
 * Structurally Realistic Suspension Bridge (Golden Gate / Brooklyn Bridge):
 * - Open-portal twin towers with cross-braced struts (traffic drives cleanly THROUGH the portal)
 * - Flanking shoreline cable anchorages positioned cleanly OUTSIDE the roadway (zero road-blocking walls!)
 * - Full vertical suspender hanger cables (InstancedMesh) carrying deck gravity load up to main cables
 * - Smooth drivable approach ramps touching down flush at ground y = 0.08 with strictly under-deck piers
 */
/** A masonry tower with two pointed arches for the carriageways, as on the Brooklyn Bridge. */
function gothicTower(height: number, deckY: number): THREE.BufferGeometry {
  const half = 14.2, foot = -14, spring = deckY + (height - deckY) * 0.52, crown = deckY + (height - deckY) * 0.8;
  const outline = new THREE.Shape([
    [-half, foot], [half, foot], [half, deckY - 5], [half - 0.9, deckY - 3.5], [half - 0.9, height - 5], [half + 0.4, height - 3.6], [half + 0.4, height],
    [-half - 0.4, height], [-half - 0.4, height - 3.6], [-half + 0.9, height - 5], [-half + 0.9, deckY - 3.5], [-half, deckY - 5],
  ].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const side of [-1, 1]) {
    const inner = side * 1.1, outer = side * 9.6, middle = (inner + outer) / 2;
    const arch = new THREE.Path().moveTo(inner, deckY - 1.6).lineTo(inner, spring);
    arch.quadraticCurveTo(inner, crown - 5, middle, crown);
    arch.quadraticCurveTo(outer, crown - 5, outer, spring);
    arch.lineTo(outer, deckY - 1.6);
    arch.closePath();
    outline.holes.push(arch);
  }
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: 8.4, bevelEnabled: true, bevelThickness: 0.45, bevelSize: 0.4, bevelOffset: -0.4, bevelSegments: 1, curveSegments: 8 });
  geometry.translate(0, 0, -4.2);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 5.2 / 14, uv.getY(i) / 5.2 / 14);
  return geometry;
}

export function createEngineeredSuspensionBridge(opts: {
  spanLength: number;
  towerHeight: number;
  deckHeight: number;
  rampLength?: number;
  towerColor: string;
  cableColor: string;
  deckColor: string;
  isStone?: boolean;
  uniforms: UrbanShaderUniforms;
  textures: ProceduralTextureBundle;
}): THREE.Group {
  const g = new THREE.Group();
  const towerMat = opts.isStone
    ? makeEngineeredMat(opts.towerColor, opts.uniforms, {
        roughness: 0.78,
        metalness: 0.08,
        windows: false,
        map: opts.textures.concrete,
      })
    : makeBrushedMetal(opts.textures, opts.towerColor, 0.36, 0.65);

  const concreteMat = new THREE.MeshStandardMaterial({
    map: opts.textures.concrete,
    color: '#b4b0a6',
    roughness: 0.88,
    metalness: 0.06,
  });

  const deckTex = opts.textures.roadLanes.clone();
  deckTex.needsUpdate = true;
  deckTex.repeat.set(1, Math.max(8, Math.round(opts.spanLength / 24)));
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    color: '#c8ccd0',
    roughness: 0.86,
  });
  const stoneMat = new THREE.MeshStandardMaterial({ map: opts.textures.sandstone, normalMap: opts.textures.sandstoneNormal, normalScale: new THREE.Vector2(0.5, 0.5), color: '#adc3f2', roughness: 0.92 });
  const cableMat = makeBrushedMetal(opts.textures, opts.isStone ? '#8f8d86' : opts.cableColor, 0.6, opts.isStone ? 0.15 : 0.4);
  const trussMat = makeBrushedMetal(opts.textures, opts.isStone ? '#8c8579' : opts.towerColor, 0.6, 0.2);

  const halfSpan = opts.spanLength * 0.5;
  const towerOffset = opts.spanLength * 0.24;
  const deckThick = 2.2;
  const deckTopY = opts.deckHeight + deckThick * 0.5;
  const rampLen = opts.rampLength ?? Math.max(76, Math.round(opts.deckHeight * 2.9));

  // 1. Roadway Deck + Under-Deck Steel Stiffening Truss Box Girder + Guardrails
  const deck = new THREE.Mesh(new THREE.BoxGeometry(17.5, deckThick, opts.spanLength), deckMat);
  deck.position.y = opts.deckHeight;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Under-deck stiffening girder (strictly beneath deck bottom)
  const stiffeningGirder = new THREE.Mesh(new THREE.BoxGeometry(15.6, 3.2, opts.spanLength - 6), trussMat);
  stiffeningGirder.position.y = opts.deckHeight - deckThick * 0.5 - 1.6;
  g.add(stiffeningGirder);

  // Side parapet barriers
  for (const sx of [-8.4, 8.4]) {
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.35, opts.spanLength), trussMat);
    barrier.position.set(sx, deckTopY + 0.65, 0);
    g.add(barrier);
  }

  // 2. Twin Main Towers + Submerged Concrete Caisson Foundations + High Cross-Braces (clear road portal!)
  for (const zPos of [-towerOffset, towerOffset]) {
    const caisson = new THREE.Mesh(new THREE.BoxGeometry(28, 22, 16), concreteMat);
    caisson.position.set(0, -5, zPos);
    caisson.receiveShadow = true;
    g.add(caisson);

    const footing = new THREE.Mesh(new THREE.BoxGeometry(25, 6, 13), concreteMat);
    footing.position.set(0, 8, zPos);
    g.add(footing);

    if (opts.isStone) {
      const tower = new THREE.Mesh(gothicTower(opts.towerHeight + 1.5, opts.deckHeight), stoneMat);
      tower.position.z = zPos;
      tower.castShadow = true;
      g.add(tower);
      addBridgeBeacon(g, 0, opts.towerHeight + 5, zPos);
      continue;
    }

    for (const xLeg of [-10.4, 10.4]) {
      const lowerLeg = new THREE.Mesh(new THREE.BoxGeometry(4.8, opts.towerHeight * 0.55, 6.8), towerMat);
      lowerLeg.position.set(xLeg, opts.towerHeight * 0.275 + 4, zPos);
      lowerLeg.castShadow = true;
      g.add(lowerLeg);

      const upperLeg = new THREE.Mesh(new THREE.BoxGeometry(3.9, opts.towerHeight * 0.45, 5.6), towerMat);
      upperLeg.position.set(xLeg, opts.towerHeight * 0.775 + 4, zPos);
      upperLeg.castShadow = true;
      g.add(upperLeg);
    }

    // Under-deck structural cross-beam strictly below girder
    const deckSupportBeam = new THREE.Mesh(new THREE.BoxGeometry(24, 3.8, 6.2), towerMat);
    deckSupportBeam.position.set(0, opts.deckHeight - 5.2, zPos);
    g.add(deckSupportBeam);

    // Overhead portal struts (well above road clearance)
    const portalClearY = deckTopY + 17;
    const braceHeights = [
      portalClearY,
      THREE.MathUtils.lerp(portalClearY, opts.towerHeight, 0.38),
      THREE.MathUtils.lerp(portalClearY, opts.towerHeight, 0.72),
      opts.towerHeight - 2,
    ];
    for (const by of braceHeights) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(21.5, 4.2, 4.8), towerMat);
      brace.position.set(0, by, zPos);
      g.add(brace);
    }
    addBridgeBeacon(g, 0, opts.towerHeight + 5, zPos);
  }

  // 3. Open-Portal Flanking Cable Anchorages & Smooth Drivable Approach Ramps (ZERO road obstructions!)
  const rampTex = opts.textures.roadLanes.clone();
  rampTex.needsUpdate = true;
  rampTex.repeat.set(1, Math.max(4, Math.round(rampLen / 18)));
  const rampMat = new THREE.MeshStandardMaterial({
    map: rampTex,
    color: '#c8ccd0',
    roughness: 0.86,
  });

  const groundJoinY = 0.08;
  const dy = deckTopY - groundJoinY;
  const hyp = Math.hypot(rampLen, dy);
  const slopeAngle = Math.atan2(dy, rampLen);
  const rampThick = 1.5;

  for (const endDir of [-1, 1]) {
    const anchorZ = endDir * (halfSpan - 6);

    // Twin flanking cable anchorage towers strictly OUTSIDE the 17.5m deck so traffic drives straight through!
    for (const ax of [-12.2, 12.2]) {
      const anchorH = deckTopY + 6.5;
      const anchorBlock = new THREE.Mesh(new THREE.BoxGeometry(5.2, anchorH, 16), concreteMat);
      anchorBlock.position.set(ax, anchorH * 0.5 - 2.0, anchorZ);
      anchorBlock.castShadow = true;
      anchorBlock.receiveShadow = true;
      g.add(anchorBlock);
    }
    // Under-deck abutment beam strictly below the roadway deck (NEVER protruding above!)
    const underAbutH = Math.max(2, opts.deckHeight - 2.4);
    const underAbut = new THREE.Mesh(new THREE.BoxGeometry(19.2, underAbutH, 10), concreteMat);
    underAbut.position.set(0, underAbutH * 0.5 - 2.0, anchorZ);
    g.add(underAbut);

    // Smoothly graded asphalt approach ramp whose TOP surface runs from (halfSpan, deckTopY) -> (halfSpan + rampLen, 0.08)
    const zMid = endDir * (halfSpan + rampLen * 0.5);
    const yMid = (deckTopY + groundJoinY) * 0.5;
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(16.6, rampThick, hyp + 0.6), rampMat);
    ramp.position.set(
      0,
      yMid - rampThick * 0.5 * Math.cos(slopeAngle),
      zMid - endDir * rampThick * 0.5 * Math.sin(slopeAngle)
    );
    ramp.rotation.x = endDir * slopeAngle;
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    g.add(ramp);

    // Sloped side guardrails flanking the approach ramp
    for (const sx of [-8.0, 8.0]) {
      const rBarrier = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, hyp + 0.4), trussMat);
      rBarrier.position.set(
        sx,
        yMid + 0.62 * Math.cos(slopeAngle),
        zMid + endDir * 0.62 * Math.sin(slopeAngle)
      );
      rBarrier.rotation.x = endDir * slopeAngle;
      g.add(rBarrier);
    }

    if (opts.isStone) {
      // The approach is solid masonry, like the warehouse vaults under the real one.
      const drop = rampThick / Math.cos(slopeAngle) + 0.05, foot = halfSpan + rampLen * (1 - (drop + 0.2) / deckTopY);
      const flank = new THREE.Shape([[halfSpan - 11, -2], [foot, -2], [foot, 0], [halfSpan, deckTopY - drop], [halfSpan - 11, deckTopY - drop - 0.4]].map(([x, y]) => new THREE.Vector2(x, y)));
      const vaults = new THREE.ExtrudeGeometry(flank, { depth: 15.8, bevelEnabled: false });
      vaults.rotateY(-Math.PI / 2 * endDir).translate(endDir * 7.9, 0, 0);
      const uv = vaults.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.8 / 14, uv.getY(i) / 2.8 / 14);
      const approach = new THREE.Mesh(vaults, stoneMat);
      approach.receiveShadow = true;
      g.add(approach);
    }

    // Strictly under-ramp twin concrete columns + cap beam (top capped well BELOW ramp underside!)
    for (const rFrac of opts.isStone ? [] : [0.22, 0.48, 0.72]) {
      const rz = endDir * (halfSpan + rampLen * rFrac);
      const surfY = THREE.MathUtils.lerp(deckTopY, groundJoinY, rFrac);
      const underTopY = surfY - rampThick / Math.cos(slopeAngle) - 0.65;
      if (underTopY > 2.2) {
        const capH = 1.4;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(15.2, capH, 2.8), concreteMat);
        cap.position.set(0, underTopY - capH * 0.5, rz);
        g.add(cap);

        const colH = underTopY - capH + 2.5;
        for (const px of [-5.8, 5.8]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(2.2, colH, 2.4), concreteMat);
          col.position.set(px, -2.5 + colH * 0.5, rz);
          g.add(col);
        }
      }
    }

    // Side-span viaduct piers strictly beneath the elevated main deck
    for (const frac of [0.64, 0.82]) {
      const pz = endDir * halfSpan * frac;
      const capTopY = opts.deckHeight - deckThick * 0.5 - 3.1;
      if (capTopY > 2.0) {
        const capBeam = new THREE.Mesh(new THREE.BoxGeometry(16.5, 2.2, 3.2), concreteMat);
        capBeam.position.set(0, capTopY - 1.1, pz);
        g.add(capBeam);
        const pierH = capTopY - 2.2 + 4.0;
        for (const px of [-6.2, 6.2]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, pierH, 2.8), concreteMat);
          pier.position.set(px, -4.0 + pierH * 0.5, pz);
          g.add(pier);
        }
      }
    }
  }

  // 4. Exact Parabolic Main Cables + Full Array of Vertical Suspender Hanger Cables (InstancedMesh)
  const cableHeightAtZ = (z: number): number => {
    const absZ = Math.abs(z);
    if (absZ <= towerOffset) {
      const u = z / towerOffset;
      return deckTopY + 4.5 + (opts.towerHeight - deckTopY - 4.5) * (u * u);
    }
    const u = Math.min(1, (absZ - towerOffset) / Math.max(1, halfSpan - 6 - towerOffset));
    return THREE.MathUtils.lerp(opts.towerHeight, deckTopY + 4.2, Math.pow(u, 0.92));
  };

  for (const xSide of [-10.4, 10.4]) {
    const pts: THREE.Vector3[] = [];
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const z = THREE.MathUtils.lerp(-halfSpan + 6, halfSpan - 6, i / steps);
      pts.push(new THREE.Vector3(xSide, cableHeightAtZ(z), z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.92, 8, false), cableMat);
    g.add(cable);
  }

  const hangerSpacing = 14;
  const hangerPositions: Array<{ x: number; z: number; h: number }> = [];
  for (let z = -halfSpan + 20; z <= halfSpan - 20; z += hangerSpacing) {
    if (Math.abs(Math.abs(z) - towerOffset) < 9) continue;
    const topY = cableHeightAtZ(z);
    const h = Math.max(1.2, topY - deckTopY);
    hangerPositions.push({ x: -10.0, z, h }, { x: 10.0, z, h });
  }

  const hangerGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 6);
  const hangers = new THREE.InstancedMesh(hangerGeo, cableMat, hangerPositions.length);
  const dummy = new THREE.Object3D();
  hangerPositions.forEach((hp, i) => {
    dummy.position.set(hp.x, deckTopY + hp.h * 0.5, hp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, hp.h, 1);
    dummy.updateMatrix();
    hangers.setMatrixAt(i, dummy.matrix);
  });
  hangers.instanceMatrix.needsUpdate = true;
  hangers.computeBoundingSphere();
  g.add(hangers);
  return g;
}

/**
 * Structurally Realistic Multi-Arch Masonry Stone Bridge (e.g., Parisian Seine Bridges)
 * with smooth built-in stone approach ramps so traffic drives flush up and over the river!
 */
export function createStoneArchBridge(opts: {
  spanLength: number;
  width: number;
  deckY: number;
  rampLength?: number;
  archCount: number;
  textures: ProceduralTextureBundle;
}): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: opts.textures.sandstone,
    color: '#d4cab6',
    roughness: 0.8,
    metalness: 0.06,
  });
  const roadTex = opts.textures.roadLanes.clone();
  roadTex.needsUpdate = true;
  roadTex.repeat.set(1, Math.max(4, Math.round(opts.spanLength / 18)));
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.76 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 1.8,
  });

  const halfLen = opts.spanLength * 0.5;
  const archSpan = opts.spanLength / opts.archCount;
  const archRadius = archSpan * 0.39;
  const pierDepth = 10;

  const shape = new THREE.Shape();
  shape.moveTo(-halfLen, opts.deckY);
  shape.lineTo(halfLen, opts.deckY);
  shape.lineTo(halfLen, -pierDepth);

  for (let i = opts.archCount - 1; i >= 0; i--) {
    const cx = -halfLen + (i + 0.5) * archSpan;
    const archRight = cx + archRadius;
    const archLeft = cx - archRadius;
    shape.lineTo(archRight, -pierDepth);
    shape.lineTo(archRight, opts.deckY - archRadius - 2.2);
    shape.absarc(cx, opts.deckY - archRadius - 2.2, archRadius, 0, Math.PI, false);
    shape.lineTo(archLeft, -pierDepth);
  }
  shape.lineTo(-halfLen, -pierDepth);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: opts.width,
    bevelEnabled: false,
    curveSegments: 14,
  });
  extrudeGeo.translate(0, 0, -opts.width * 0.5);
  extrudeGeo.rotateY(Math.PI / 2);
  const masonry = new THREE.Mesh(extrudeGeo, stoneMat);
  masonry.castShadow = true;
  masonry.receiveShadow = true;
  g.add(masonry);

  for (let i = 1; i < opts.archCount; i++) {
    const pz = -halfLen + i * archSpan;
    const cutwater = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, opts.deckY + 7, 6), stoneMat);
    cutwater.position.set(0, (opts.deckY - 7) * 0.5, pz);
    cutwater.scale.set((opts.width * 0.56) / 2.6, 1, 1.1);
    g.add(cutwater);
  }

  const deckTopY = opts.deckY + 0.3;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(opts.width - 3.6, 0.3, opts.spanLength + 1.0), roadMat);
  deck.position.y = opts.deckY + 0.15;
  g.add(deck);

  for (const sx of [-opts.width * 0.5 + 0.65, opts.width * 0.5 - 0.65]) {
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.45, opts.spanLength + 1.0), stoneMat);
    parapet.position.set(sx, opts.deckY + 0.72, 0);
    g.add(parapet);

    for (let lz = -halfLen + 12; lz <= halfLen - 12; lz += 28) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.22, 4.2, 6),
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.7 })
      );
      post.position.set(sx, opts.deckY + 3.2, lz);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), lampMat);
      globe.position.set(sx, opts.deckY + 5.5, lz);
      g.add(post, globe);
    }
  }

  // Smoothly graded stone & asphalt approach ramps on both banks connecting ground y = 0.08 to deckTopY
  const rampLen = opts.rampLength ?? 28;
  const groundJoinY = 0.08;
  const dy = deckTopY - groundJoinY;
  const hyp = Math.hypot(rampLen, dy);
  const slopeAngle = Math.atan2(dy, rampLen);
  const rampThick = 0.7;

  for (const endDir of [-1, 1]) {
    const zMid = endDir * (halfLen + rampLen * 0.5);
    const yMid = (deckTopY + groundJoinY) * 0.5;
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(opts.width - 3.6, rampThick, hyp + 0.4), roadMat);
    ramp.position.set(
      0,
      yMid - rampThick * 0.5 * Math.cos(slopeAngle),
      zMid - endDir * rampThick * 0.5 * Math.sin(slopeAngle)
    );
    ramp.rotation.x = endDir * slopeAngle;
    ramp.receiveShadow = true;
    g.add(ramp);

    // Tapered stone embankment walls on left & right of ramp (flush with parapet, strictly outside road!)
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(0, -1.5);
    wedgeShape.lineTo(rampLen, -1.5);
    wedgeShape.lineTo(rampLen, groundJoinY + 0.9);
    wedgeShape.lineTo(0, deckTopY + 1.15);
    wedgeShape.closePath();
    const wallGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: 1.4, bevelEnabled: false });
    wallGeo.translate(0, 0, -0.7);
    wallGeo.rotateY(endDir === 1 ? -Math.PI / 2 : Math.PI / 2);
    for (const sx of [-opts.width * 0.5 + 0.7, opts.width * 0.5 - 0.7]) {
      const wall = new THREE.Mesh(wallGeo, stoneMat);
      wall.position.set(sx, 0, endDir * halfLen);
      g.add(wall);
    }
  }
  return g;
}

/**
 * Adds grounded concrete river embankment seawalls along both sides of a river channel
 * so urban terrain terminates realistically above the water instead of raw box cutoffs.
 */
export function addWaterfrontSeawalls(
  parent: THREE.Group,
  textures: ProceduralTextureBundle,
  channel: { axis: 'x' | 'z'; center: number; halfWidth: number }
): void {
  const wallMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone, normalMap: getProceduralNormalMap(textures.sandstone), normalScale: new THREE.Vector2(0.24, 0.24),
    color: '#8c9fc8',
    roughness: 0.86,
    metalness: 0.08,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.4, 0.4),
    color: '#c4bfb4',
    roughness: 0.86,
  });

  const length = 2270;
  // A railing along the promenade: posts every 3 m, two rails.
  const railMat = new THREE.MeshStandardMaterial({ color: '#23282b', roughness: 0.5, metalness: 0.5 });
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1.05, 0.07), railMat, Math.floor(length / 3) * 2);
  const at = new THREE.Matrix4();
  for (const side of [-1, 1]) {
    const pos = channel.center + side * channel.halfWidth;
    const wall = new THREE.Mesh(
      channel.axis === 'z'
        ? new THREE.BoxGeometry(3.8, 12, length)
        : new THREE.BoxGeometry(length, 12, 3.8),
      wallMat
    );
    const coping = new THREE.Mesh(
      channel.axis === 'z'
        ? new THREE.BoxGeometry(4.8, 0.8, length)
        : new THREE.BoxGeometry(length, 0.8, 4.8),
      copingMat
    );
    if (channel.axis === 'z') {
      wall.position.set(pos, -4.8, 0);
      coping.position.set(pos, 0.4, 0);
    } else {
      wall.position.set(0, -4.8, pos);
      coping.position.set(0, 0.4, pos);
    }
    wall.receiveShadow = true;
    parent.add(wall, coping);
    for (const y of [1.28, 1.72]) {
      const rail = new THREE.Mesh(channel.axis === 'z' ? new THREE.BoxGeometry(0.06, 0.06, length) : new THREE.BoxGeometry(length, 0.06, 0.06), railMat);
      rail.position.set(channel.axis === 'z' ? pos : 0, y, channel.axis === 'z' ? 0 : pos);
      parent.add(rail);
    }
    const perSide = posts.count / 2;
    for (let i = 0; i < perSide; i++) {
      const along = (i + 0.5) * 3 - length / 2;
      posts.setMatrixAt((side > 0 ? perSide : 0) + i, channel.axis === 'z' ? at.makeTranslation(pos, 1.25, along) : at.makeTranslation(along, 1.25, pos));
    }
  }
  posts.name = 'QuayRailing';
  posts.computeBoundingSphere();
  parent.add(posts);
}

const PORTAL_BUILDING: Partial<Record<InteriorArchetype, [style: ArchStyle, width: number, depth: number, height: number, tint: string]>> = {
  shop: ['prewar', 16, 12.8, 15.4, '#a8604a'],
  cafe: ['prewar', 12.8, 12.8, 11.8, '#c9b08c'],
  office: ['modern', 19.2, 16, 46, '#b9c0c6'],
  museum: ['deco', 22.4, 19.2, 18, '#ddd3bf'],
  observatory: ['modern', 16, 16, 24, '#c3cbd1'],
};

/** A whole small building with a street door at the origin, facing +z. */
export function createGroundedPortalBuilding(
  id: InteriorArchetype,
  label: string,
  x: number,
  y: number,
  z: number,
  uniforms: UrbanShaderUniforms,
  seed = 101,
  /** For places where a tower would be out of keeping: two or three storeys in the local manner. */
  local?: ArchStyle
): StreetPortal {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, z);
  const usual = PORTAL_BUILDING[id] ?? PORTAL_BUILDING.shop!;
  const [style, width, depth, height, tint]: typeof usual = local ? [local, usual[1], usual[2], local === 'adobe' ? 7.5 : 14, '#d8bd92'] : usual;
  const spec: BuildingSpec = { x: 0, y: 0, z: -1.5 - depth / 2, rotation: 0, width, depth, height, style, seed, shop: id === 'shop' || id === 'cafe', foundation: 1.8, tint: new THREE.Color(tint).offsetHSL(((seed * 0.37) % 1 - 0.5) * 0.06, 0, ((seed * 0.61) % 1 - 0.5) * 0.12) };
  const door = streetEntrance(spec);
  spec.x = door ? -door.x : 0;
  const building = new CityArchitecture([spec], createCityFacadeMaterial(uniforms));
  building.group.userData.architecture = building;
  mesh.userData.solid = { x: x + spec.x, z: z + spec.z, width, depth, height: y + height, rotation: 0, kind: height > 42 ? 'tower' : 'residential' };
  mesh.add(building.group);
  if (!door) {
    const entrance = buildEntrance('glazed');
    entrance.position.z = -1.5;
    mesh.add(entrance);
  }
  return { id, label, position: new THREE.Vector3(x, y, z), mesh, seed };
}

const PORTAL_DOOR: Partial<Record<InteriorArchetype, Parameters<typeof buildEntrance>[0]>> = {
  house: 'panelled', library: 'panelled', museum: 'bronze', temple: 'bronze', chalet: 'plank', barn: 'plank', pyramid: 'plank',
};

/** A way into an existing building. With `ownDoor` the building's facade already shows the door. */
export function createLandmarkDoorPortal(
  id: InteriorArchetype,
  label: string,
  x: number,
  y: number,
  z: number,
  seed: number,
  rotY = 0,
  ownDoor = false
): StreetPortal {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;

  if (!ownDoor) mesh.add(buildEntrance(PORTAL_DOOR[id] ?? 'glazed'));

  return {
    id,
    label,
    position: new THREE.Vector3(x, y, z),
    mesh,
    seed,
  };
}

const seatRay = new THREE.Raycaster();
/**
 * Moves a door along the way it faces until its back meets the wall drawn there. Most rays have to agree
 * on where that wall is, so a fountain, a lamp or a parked van is not taken for one. False when there is none.
 */
export function seatDoor(portal: StreetPortal, walls: THREE.Object3D, back = 28): boolean {
  const { position: p, mesh } = portal, sin = Math.sin(mesh.rotation.y), cos = Math.cos(mesh.rotation.y), out = 14;
  walls.updateWorldMatrix(true, true);
  const solid: THREE.Object3D[] = [];
  walls.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && o.visible) solid.push(o); });
  seatRay.far = out + back;
  seatRay.ray.direction.set(-sin, 0, -cos);
  const rays = [[0.8, -1.2], [0.8, 1.2], [2, -0.4], [2, 0.6], [3.4, -1.1], [3.4, 1.1]].map(([up, side]) => {
    seatRay.ray.origin.set(p.x + sin * out + cos * side, p.y + up, p.z + cos * out - sin * side);
    return seatRay.intersectObjects(solid, false).map((h) => h.distance - out);
  });
  // The first plane that at least five of the six meet; a leaning wall gets some depth.
  const wall = rays.flat().sort((a, b) => a - b).find((d) => rays.filter((r) => r.some((h) => h >= d && h < d + 2)).length >= 5);
  if (wall === undefined) return false;
  const move = wall - 0.02;
  p.x -= sin * move;
  p.z -= cos * move;
  mesh.position.copy(p);
  mesh.userData.seated = true;
  return true;
}

/** Still garden water on a flat disc: sky in it, ripples, and a bed that shows near the edge. */
export function pondWater(uniforms: UrbanShaderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uUfTime, tfNoise: uniforms.tfNoise, uSunDir: uniforms.uUfSunDir, uNight: uniforms.uUfNightFactor,
      uHorizon: uniforms.uUfSkyHorizon, uZenith: uniforms.uUfSkyZenith,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      uniform vec3 uSunDir, uHorizon, uZenith;
      uniform sampler2D tfNoise;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        float shallow = smoothstep(0.62, 1.0, length(vUv - 0.5) * 2.0);
        vec2 p = vWorldPos.xz;
        vec4 a = texture2D(tfNoise, p * 0.045 + uTime * vec2(0.011, 0.007)), b = texture2D(tfNoise, p.yx * 0.13 - uTime * vec2(0.016, -0.012));
        vec3 toCam = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vec3((a.r - 0.5) * 0.16 + (b.g - 0.5) * 0.1, 1.0, (a.g - 0.5) * 0.16 + (b.r - 0.5) * 0.1));
        vec3 r = reflect(-toCam, n);
        // Low down a pond mirrors its banks and trees, not the bright horizon behind them.
        vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, abs(r.y))) * mix(vec3(0.26, 0.40, 0.42), vec3(1.0), smoothstep(0.04, 0.4, abs(r.y)));
        float fres = 0.03 + 0.72 * pow(1.0 - max(dot(n, toCam), 0.0), 4.0);
        vec3 bed = mix(vec3(0.018, 0.055, 0.05), vec3(0.13, 0.15, 0.09), shallow * 0.8) * (0.8 + 0.4 * a.b) * (1.0 - uNight * 0.85);
        vec3 col = mix(bed, sky, clamp(fres, 0.0, 0.9));
        col += vec3(1.0, 0.93, 0.8) * pow(max(dot(r, uSunDir), 0.0), 420.0) * 3.0 * (1.0 - uNight);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

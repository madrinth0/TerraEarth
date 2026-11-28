import * as THREE from 'three';
import type { InteriorArchetype } from '../types';
import type { StreetPortal } from './interiors';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { applyUrbanFidelityShader, type UrbanShaderUniforms } from './urbanShader';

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
 * Enforces real-world structural engineering & urban zoning laws:
 * - Maximum slenderness ratio (Height / MinWidth <= maxSlenderness) so towers never look top-heavy or unstable
 * - Grounded retail/lobby podium wider than the upper tower shaft to distribute foundation gravity & wind loads
 * - Sky-exposure-plane setback tier on tall towers (1916 NYC Zoning Resolution / wind vortex shedding reduction)
 * - Centered structural-core mechanical penthouse (strictly inset within the roof footprint, never overhanging)
 */
export function computeStructuralEnvelope(opts: {
  rawWidth: number;
  rawDepth: number;
  targetHeight: number;
  maxSlenderness?: number;
  haussmannMode?: boolean;
}): StructuralEnvelope {
  const maxSlenderness = opts.maxSlenderness ?? 6.8;

  if (opts.haussmannMode) {
    // Paris Haussmann Law: uniform 6-7 story stone facade (20–34m) + sloped slate mansard attic
    const h = THREE.MathUtils.clamp(opts.targetHeight, 18, 34);
    const w = Math.max(opts.rawWidth, 16);
    const d = Math.max(opts.rawDepth, 16);
    const podiumH = 5.2;
    const shaftH = h - podiumH;
    return {
      podiumW: w + 0.6,
      podiumD: d + 0.6,
      podiumH,
      shaftW: w,
      shaftD: d,
      shaftH,
      setbackW: w * 0.88,
      setbackD: d * 0.88,
      setbackH: 4.4, // Mansard roof volume
      mechW: w * 0.36,
      mechD: d * 0.36,
      mechH: 1.8,
      totalHeight: h + 4.4,
    };
  }

  // Enforce structural slenderness limit: minimum horizontal dimension >= height / maxSlenderness
  const requiredMinBase = opts.targetHeight / maxSlenderness;
  const shaftW = Math.max(opts.rawWidth, requiredMinBase);
  const shaftD = Math.max(opts.rawDepth, requiredMinBase * 0.92);

  // Wider grounded podium / foundation plinth on mid-rise and high-rise structures
  const isTall = opts.targetHeight > 58;
  const podiumScale = isTall ? 1.18 : 1.06;
  const podiumW = shaftW * podiumScale;
  const podiumD = shaftD * podiumScale;
  const podiumH = isTall ? THREE.MathUtils.clamp(opts.targetHeight * 0.14, 10, 24) : THREE.MathUtils.clamp(opts.targetHeight * 0.2, 5, 11);

  // Zoning setback tier for tall skyscrapers (tapers massing & reduces wind overturning moment)
  const hasSetback = opts.targetHeight > 72;
  const setbackH = hasSetback ? opts.targetHeight * 0.24 : 0;
  const shaftH = Math.max(8, opts.targetHeight - podiumH - setbackH);
  const setbackW = hasSetback ? shaftW * 0.74 : 0;
  const setbackD = hasSetback ? shaftD * 0.74 : 0;

  // Core-aligned mechanical penthouse (elevator overrun + HVAC chillers)
  const topW = hasSetback ? setbackW : shaftW;
  const topD = hasSetback ? setbackD : shaftD;
  const mechW = topW * 0.46;
  const mechD = topD * 0.46;
  const mechH = THREE.MathUtils.clamp(opts.targetHeight * 0.055, 3.2, 9.5);

  return {
    podiumW,
    podiumD,
    podiumH,
    shaftW,
    shaftD,
    shaftH,
    setbackW,
    setbackD,
    setbackH,
    mechW,
    mechD,
    mechH,
    totalHeight: podiumH + shaftH + setbackH + mechH,
  };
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
  opts?: { roughness?: number; metalness?: number; style?: number; map?: THREE.Texture }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    map: opts?.map ?? null,
    roughness: opts?.roughness ?? 0.65,
    metalness: opts?.metalness ?? 0.16,
  });
  return applyUrbanFidelityShader(mat, uniforms, {
    isPhotogrammetryTile: false,
    architecturalStyle: opts?.style ?? 0.15,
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

/**
 * Structurally Realistic Suspension Bridge (Golden Gate / Brooklyn Bridge):
 * - Deep concrete caisson foundations extending below riverbed
 * - Open-portal twin towers with cross-braced struts (traffic drives cleanly THROUGH the portal)
 * - Parabolic main suspension cables anchored into massive shoreline concrete anchor blocks
 * - Full vertical suspender hanger cables (InstancedMesh) carrying deck gravity load up to main cables
 * - Under-deck steel stiffening truss girder + concrete approach viaduct piers
 */
export function createEngineeredSuspensionBridge(opts: {
  spanLength: number;
  towerHeight: number;
  deckHeight: number;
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
        style: 0.1,
        map: opts.textures.sandstone,
      })
    : makeBrushedMetal(opts.textures, opts.towerColor, 0.36, 0.65);

  const concreteMat = new THREE.MeshStandardMaterial({
    map: opts.textures.sandstone,
    color: '#9ca3af',
    roughness: 0.88,
    metalness: 0.06,
  });

  const deckTex = opts.textures.asphalt.clone();
  deckTex.needsUpdate = true;
  deckTex.repeat.set(1, Math.max(8, Math.round(opts.spanLength / 24)));
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    color: opts.deckColor,
    roughness: 0.75,
  });
  const cableMat = makeBrushedMetal(opts.textures, opts.cableColor, 0.32, 0.8);
  const trussMat = makeBrushedMetal(opts.textures, opts.isStone ? '#64748b' : opts.towerColor, 0.42, 0.68);

  const halfSpan = opts.spanLength * 0.5;
  const towerOffset = opts.spanLength * 0.24;

  // 1. Roadway Deck + Under-Deck Steel Stiffening Truss Box Girder + Guardrails
  const deck = new THREE.Mesh(new THREE.BoxGeometry(17.5, 2.2, opts.spanLength), deckMat);
  deck.position.y = opts.deckHeight;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Under-deck stiffening girder (prevents aeroelastic flutter & distributes live traffic loads)
  const stiffeningGirder = new THREE.Mesh(new THREE.BoxGeometry(15.6, 3.6, opts.spanLength - 8), trussMat);
  stiffeningGirder.position.y = opts.deckHeight - 2.9;
  g.add(stiffeningGirder);

  // Side parapet barriers
  for (const sx of [-8.4, 8.4]) {
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.35, opts.spanLength), trussMat);
    barrier.position.set(sx, opts.deckHeight + 1.5, 0);
    g.add(barrier);
  }

  // 2. Twin Main Towers + Submerged Concrete Caisson Foundations + High Cross-Braces (clear road portal!)
  for (const zPos of [-towerOffset, towerOffset]) {
    // Deep riverbed concrete caisson pier
    const caisson = new THREE.Mesh(new THREE.BoxGeometry(28, 22, 16), concreteMat);
    caisson.position.set(0, -5, zPos);
    caisson.receiveShadow = true;
    g.add(caisson);

    // Pedestal footing above waterline
    const footing = new THREE.Mesh(new THREE.BoxGeometry(25, 6, 13), concreteMat);
    footing.position.set(0, 8, zPos);
    g.add(footing);

    // Left & right tower columns (spaced cleanly outside the 17.5m deck)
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

    // Under-deck structural cross-beam (supports road deck load directly onto tower piers!)
    const deckSupportBeam = new THREE.Mesh(new THREE.BoxGeometry(24, 4.4, 6.2), towerMat);
    deckSupportBeam.position.set(0, opts.deckHeight - 4.8, zPos);
    g.add(deckSupportBeam);

    // Overhead portal struts (well above road clearance: deckHeight + 18m minimum!)
    const portalClearY = opts.deckHeight + 18;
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

  // 3. Massive Concrete Cable Anchorages & Approach Viaduct Support Piers at both ends
  for (const endDir of [-1, 1]) {
    const anchorZ = endDir * (halfSpan - 8);
    const anchorage = new THREE.Mesh(new THREE.BoxGeometry(26, opts.deckHeight + 12, 24), concreteMat);
    anchorage.position.set(0, (opts.deckHeight - 4) * 0.5, anchorZ);
    anchorage.castShadow = true;
    anchorage.receiveShadow = true;
    g.add(anchorage);

    // Approach ramp abutment sloping down to grade beyond the main anchorage with grounded concrete support piers!
    const rampLen = 48;
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(17.2, 2.2, rampLen), deckMat);
    ramp.position.set(0, opts.deckHeight * 0.5, endDir * (halfSpan + rampLen * 0.46));
    ramp.rotation.x = endDir * Math.atan2(opts.deckHeight, rampLen);
    g.add(ramp);

    // Grounded concrete embankment piers under the approach ramp so it never appears floating!
    for (const rFrac of [0.28, 0.62, 0.90]) {
      const rz = endDir * (halfSpan + rampLen * rFrac);
      const rh = Math.max(2.5, opts.deckHeight * (1 - rFrac) + 2.0);
      const rPier = new THREE.Mesh(new THREE.BoxGeometry(15.6, rh, 4.2), concreteMat);
      rPier.position.set(0, rh * 0.5 - 2.0, rz);
      g.add(rPier);
    }

    // Approach viaduct piers supporting the side span & ramp
    for (const frac of [0.64, 0.82]) {
      const pz = endDir * halfSpan * frac;
      for (const px of [-6.2, 6.2]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(2.8, opts.deckHeight + 6, 3.2), concreteMat);
        pier.position.set(px, (opts.deckHeight - 6) * 0.5, pz);
        g.add(pier);
      }
      const capBeam = new THREE.Mesh(new THREE.BoxGeometry(16.5, 2.6, 3.6), concreteMat);
      capBeam.position.set(0, opts.deckHeight - 4.4, pz);
      g.add(capBeam);
    }
  }

  // 4. Exact Parabolic Main Cables + Full Array of Vertical Suspender Hanger Cables (InstancedMesh)
  const cableHeightAtZ = (z: number): number => {
    const absZ = Math.abs(z);
    if (absZ <= towerOffset) {
      const u = z / towerOffset;
      return opts.deckHeight + 5.5 + (opts.towerHeight - opts.deckHeight - 5.5) * (u * u);
    }
    const u = Math.min(1, (absZ - towerOffset) / Math.max(1, halfSpan - 8 - towerOffset));
    return THREE.MathUtils.lerp(opts.towerHeight, opts.deckHeight + 4.5, Math.pow(u, 0.92));
  };

  for (const xSide of [-10.4, 10.4]) {
    const pts: THREE.Vector3[] = [];
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const z = THREE.MathUtils.lerp(-halfSpan + 8, halfSpan - 8, i / steps);
      pts.push(new THREE.Vector3(xSide, cableHeightAtZ(z), z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.92, 8, false), cableMat);
    g.add(cable);
  }

  // Vertical Suspender Hangers connecting main cables directly to the deck edge truss
  const hangerSpacing = 14;
  const hangerPositions: Array<{ x: number; z: number; h: number }> = [];
  for (let z = -halfSpan + 22; z <= halfSpan - 22; z += hangerSpacing) {
    if (Math.abs(Math.abs(z) - towerOffset) < 9) continue; // skip inside towers
    const topY = cableHeightAtZ(z);
    const h = Math.max(1.2, topY - (opts.deckHeight + 0.5));
    hangerPositions.push({ x: -10.0, z, h }, { x: 10.0, z, h });
  }

  const hangerGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 6);
  const hangers = new THREE.InstancedMesh(hangerGeo, cableMat, hangerPositions.length);
  const dummy = new THREE.Object3D();
  hangerPositions.forEach((hp, i) => {
    dummy.position.set(hp.x, opts.deckHeight + 0.5 + hp.h * 0.5, hp.z);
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
 * so avenues crossing a river rest on genuine stone cutwater piers & compression arches.
 */
export function createStoneArchBridge(opts: {
  spanLength: number;
  width: number;
  deckY: number;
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
  const roadTex = opts.textures.asphalt.clone();
  roadTex.needsUpdate = true;
  roadTex.repeat.set(1, Math.max(4, Math.round(opts.spanLength / 18)));
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.76 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 1.8,
  });

  // Extruded masonry arch spandrel profile along X, spanning Z
  const halfLen = opts.spanLength * 0.5;
  const archSpan = opts.spanLength / opts.archCount;
  const archRadius = archSpan * 0.39;
  const pierDepth = 10; // extends below waterline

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
  extrudeGeo.rotateY(Math.PI / 2); // Align span along Z axis
  const masonry = new THREE.Mesh(extrudeGeo, stoneMat);
  masonry.castShadow = true;
  masonry.receiveShadow = true;
  g.add(masonry);

  // Cutwater stone pier noses between arches
  for (let i = 1; i < opts.archCount; i++) {
    const pz = -halfLen + i * archSpan;
    const cutwater = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, opts.deckY + 7, 6), stoneMat);
    cutwater.position.set(0, (opts.deckY - 7) * 0.5, pz);
    cutwater.scale.set(opts.width * 0.56 / 2.6, 1, 1.1);
    g.add(cutwater);
  }

  // Roadway asphalt surface + concrete sidewalks + stone parapet railings + Parisian lamps
  const deck = new THREE.Mesh(new THREE.BoxGeometry(opts.width - 3.6, 0.3, opts.spanLength + 4), roadMat);
  deck.position.y = opts.deckY + 0.15;
  g.add(deck);

  for (const sx of [-opts.width * 0.5 + 0.65, opts.width * 0.5 - 0.65]) {
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.45, opts.spanLength + 4), stoneMat);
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
    map: textures.sandstone,
    color: '#8e9399',
    roughness: 0.86,
    metalness: 0.08,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.72,
    metalness: 0.15,
  });

  const length = 2600;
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
  }
}

const ARCHETYPE_PORTAL_STYLE: Record<
  InteriorArchetype,
  { accent: string; facade: string; metal: string; w: number; d: number; h: number; glassTint: string }
> = {
  shop: { accent: '#f59e0b', facade: '#d6c8b4', metal: '#453428', w: 15, d: 13, h: 12, glassTint: '#fde68a' },
  cafe: { accent: '#fb923c', facade: '#c78c68', metal: '#3b2c23', w: 14, d: 12, h: 11, glassTint: '#fed7aa' },
  office: { accent: '#38bdf8', facade: '#7d8fa3', metal: '#cbd5e1', w: 18, d: 16, h: 46, glassTint: '#bae6fd' },
  penthouse: { accent: '#a855f7', facade: '#64748b', metal: '#e2e8f0', w: 20, d: 18, h: 64, glassTint: '#e9d5ff' },
  house: { accent: '#34d399', facade: '#b97b62', metal: '#334155', w: 13, d: 12, h: 10, glassTint: '#fef3c7' },
  apartment: { accent: '#60a5fa', facade: '#c4b5a3', metal: '#475569', w: 16, d: 14, h: 28, glassTint: '#fef08a' },
  museum: { accent: '#eab308', facade: '#e5dfd3', metal: '#78716c', w: 22, d: 18, h: 18, glassTint: '#fef9c3' },
  library: { accent: '#f59e0b', facade: '#cbbba4', metal: '#44403c', w: 20, d: 16, h: 16, glassTint: '#fde68a' },
  temple: { accent: '#fbbf24', facade: '#ebe2cf', metal: '#a8a29e', w: 18, d: 16, h: 14, glassTint: '#fef3c7' },
  observatory: { accent: '#22d3ee', facade: '#cbd5e1', metal: '#94a3b8', w: 16, d: 16, h: 24, glassTint: '#a5f3fc' },
  chalet: { accent: '#fb923c', facade: '#8f5e3e', metal: '#44403c', w: 14, d: 13, h: 10, glassTint: '#fed7aa' },
  barn: { accent: '#f97316', facade: '#9c362c', metal: '#64748b', w: 18, d: 14, h: 11, glassTint: '#fde68a' },
  pyramid: { accent: '#f59e0b', facade: '#d5b17a', metal: '#92400e', w: 14, d: 12, h: 10, glassTint: '#fbbf24' },
};

/**
 * Grounded Architectural Streetfront Entrance Building for Walkable Portals (all 13 interior archetypes!):
 * Real load-bearing architectural entrance with concrete plinth, columns, cantilevered awning,
 * warm illuminated glass doors, and subtle sky-guide beam.
 */
export function createGroundedPortalBuilding(
  id: InteriorArchetype,
  label: string,
  x: number,
  y: number,
  z: number,
  textures: ProceduralTextureBundle,
  uniforms: UrbanShaderUniforms,
  seed = 101
): StreetPortal {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, z);

  const st = ARCHETYPE_PORTAL_STYLE[id];
  const isGlassTower = id === 'office' || id === 'penthouse' || id === 'observatory';

  const facadeMat = makeEngineeredMat(st.facade, uniforms, {
    roughness: isGlassTower ? 0.34 : 0.7,
    metalness: isGlassTower ? 0.52 : 0.12,
    style: isGlassTower ? 0.78 : 0.22,
  });
  const metalMat = makeBrushedMetal(textures, st.metal, 0.28, 0.8);
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.sandstone,
    color: '#9ca3af',
    roughness: 0.86,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: st.glassTint,
    emissive: st.accent,
    emissiveIntensity: 0.42,
    roughness: 0.12,
    metalness: 0.35,
    clearcoat: 1.0,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: st.accent,
    emissive: st.accent,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.65,
  });

  const bW = st.w;
  const bD = st.d;
  const bH = st.h;

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(bW + 1.6, 3.6, bD + 1.6), concreteMat);
  plinth.position.set(0, -1.5, -bD * 0.5 - 1.5);
  mesh.add(plinth);

  const body = new THREE.Mesh(new THREE.BoxGeometry(bW, bH, bD), facadeMat);
  body.position.set(0, bH * 0.5, -bD * 0.5 - 1.5);
  body.castShadow = true;
  body.receiveShadow = true;
  mesh.add(body);

  const parapet = new THREE.Mesh(new THREE.BoxGeometry(bW + 0.9, 1.2, bD + 0.9), metalMat);
  parapet.position.set(0, bH + 0.6, -bD * 0.5 - 1.5);
  mesh.add(parapet);

  const awningW = Math.min(9.4, bW * 0.72);
  const awningH = 4.6;
  const awning = new THREE.Mesh(new THREE.BoxGeometry(awningW, 0.55, 3.6), metalMat);
  awning.position.set(0, awningH, 0.2);
  awning.castShadow = true;
  mesh.add(awning);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(awningW + 0.15, 0.24, 0.24), accentMat);
  trim.position.set(0, awningH, 2.02);
  mesh.add(trim);

  for (const px of [-awningW * 0.44, awningW * 0.44]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, awningH, 10), metalMat);
    col.position.set(px, awningH * 0.5, 1.55);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.35, 0.95), concreteMat);
    pad.position.set(px, 0.18, 1.55);
    mesh.add(col, pad);
  }

  const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(Math.min(6.2, awningW * 0.68), 4.1, 0.35), glassMat);
  lobbyGlass.position.set(0, 2.05, -1.45);
  mesh.add(lobbyGlass);

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 2.0, 68, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: st.accent,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  beam.position.set(0, bH + 34, -bD * 0.5 - 1.5);
  mesh.add(beam);

  return {
    id,
    label,
    position: new THREE.Vector3(x, y, z),
    mesh,
    seed,
  };
}

/**
 * Lightweight Portal Marker attached directly to an existing Landmark or City Building facade
 * (allows hundreds of enterable buildings per city at minimal draw-call cost!).
 */
export function createLandmarkDoorPortal(
  id: InteriorArchetype,
  label: string,
  x: number,
  y: number,
  z: number,
  seed: number,
  rotY = 0
): StreetPortal {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;

  const st = ARCHETYPE_PORTAL_STYLE[id];
  const frameMat = new THREE.MeshStandardMaterial({ color: st.metal, roughness: 0.35, metalness: 0.72 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: st.glassTint,
    emissive: st.accent,
    emissiveIntensity: 0.75,
    roughness: 0.18,
  });

  const frame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.2, 0.65), frameMat);
  frame.position.set(0, 2.1, 0);
  const door = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.6, 0.72), glowMat);
  door.position.set(0, 1.85, 0.04);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.34, 2.2), frameMat);
  canopy.position.set(0, 4.3, 0.9);
  mesh.add(frame, door, canopy);

  return {
    id,
    label,
    position: new THREE.Vector3(x, y, z),
    mesh,
    seed,
  };
}

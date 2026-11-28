import * as THREE from 'three';
import type { InteriorArchetype } from '../types';
import { createLandmarkDoorPortal } from './architecture';
import type { StreetPortal } from './interiors';
import type { ObstacleRect, ParkingSpotSpec } from './livingCity';
import type { ProceduralTextureBundle } from './proceduralTextures';
import type { UrbanShaderUniforms } from './urbanShader';

export type RealWorldVenueKind =
  | 'ikea'
  | 'tesco'
  | 'costco'
  | 'starbucks'
  | 'shopping-centre'
  | 'gym'
  | 'parking-garage'
  | 'petrol-station'
  | 'cinema'
  | 'hospital'
  | 'diner';

export interface RealWorldVenuePlacement {
  kind: RealWorldVenueKind;
  x: number;
  z: number;
  /** Rotation in radians: local +Z is the front entrance & parking lot facing the street! */
  rotY: number;
  /** Connecting street axis & centerline coordinate so live traffic can pull straight into the parking lot */
  roadAxis: 'x' | 'z';
  roadCoord: number;
  seed: number;
  cityTag?: string;
}

export interface RealWorldPlaceOutput {
  group: THREE.Group;
  portals: StreetPortal[];
  parkingSpots: ParkingSpotSpec[];
  obstacles: ObstacleRect[];
  clearCenter: { x: number; z: number; r: number };
}

const signTextureCache = new Map<string, THREE.CanvasTexture>();

function getVenueSignTexture(
  cacheKey: string,
  opts: {
    bg: string;
    fg: string;
    title: string;
    subtitle?: string;
    accentBar?: string;
    accentColor?: string;
    badge?: 'circle-green' | 'parking-p' | 'red-cross' | 'ikea-oval';
  }
): THREE.CanvasTexture {
  const cached = signTextureCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = opts.bg;
  ctx.fillRect(0, 0, 512, 160);

  if (opts.accentBar) {
    ctx.fillStyle = opts.accentBar;
    ctx.fillRect(0, 134, 512, 26);
  }

  if (opts.badge === 'ikea-oval') {
    ctx.fillStyle = '#ffda1a';
    ctx.beginPath();
    ctx.ellipse(256, 80, 212, 58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0051ba';
    ctx.font = '900 92px Impact, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IKEA', 256, 84);
  } else if (opts.badge === 'circle-green') {
    ctx.fillStyle = '#00704a';
    ctx.beginPath();
    ctx.arc(84, 80, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(84, 80, 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 84, 82);

    ctx.textAlign = 'left';
    ctx.fillStyle = opts.fg;
    ctx.font = '900 44px Arial Black, sans-serif';
    ctx.fillText(opts.title, 152, 66, 340);
    if (opts.subtitle) {
      ctx.fillStyle = '#a7f3d0';
      ctx.font = '700 22px Arial, sans-serif';
      ctx.fillText(opts.subtitle, 154, 114, 338);
    }
  } else if (opts.badge === 'parking-p') {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 140);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 104px Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('P', 88, 84);
    ctx.textAlign = 'left';
    ctx.font = '900 42px Arial Black, sans-serif';
    ctx.fillText('PARKING', 156, 62, 330);
    ctx.font = '700 22px Arial, sans-serif';
    ctx.fillStyle = '#bfdbfe';
    ctx.fillText('MULTI-LEVEL GARAGE • OPEN', 156, 110, 330);
  } else if (opts.badge === 'red-cross') {
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(58, 36, 26, 88);
    ctx.fillRect(27, 67, 88, 26);
    ctx.fillStyle = opts.fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '900 42px Arial Black, sans-serif';
    ctx.fillText(opts.title, 138, 64, 352);
    if (opts.subtitle) {
      ctx.fillStyle = '#dc2626';
      ctx.font = '800 22px Arial, sans-serif';
      ctx.fillText(opts.subtitle, 138, 110, 352);
    }
  } else {
    ctx.fillStyle = opts.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 58px Arial Black, Impact, sans-serif';
    ctx.fillText(opts.title, 256, opts.subtitle ? 64 : 80, 470);
    if (opts.subtitle) {
      ctx.fillStyle = opts.accentColor ?? '#e2e8f0';
      ctx.font = '800 25px Arial, sans-serif';
      ctx.fillText(opts.subtitle, 256, 118, 470);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  signTextureCache.set(cacheKey, tex);
  return tex;
}

/** Transforms a local point (lx, lz) inside a venue group placed at (px, pz, rotY) into city-local world XZ */
function toWorldXZ(px: number, pz: number, rotY: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [px + lx * c + lz * s, pz - lx * s + lz * c];
}

function makeObstacleBox(
  px: number,
  pz: number,
  rotY: number,
  localCenterX: number,
  localCenterZ: number,
  halfW: number,
  halfD: number
): ObstacleRect {
  const corners = [
    toWorldXZ(px, pz, rotY, localCenterX - halfW, localCenterZ - halfD),
    toWorldXZ(px, pz, rotY, localCenterX + halfW, localCenterZ - halfD),
    toWorldXZ(px, pz, rotY, localCenterX - halfW, localCenterZ + halfD),
    toWorldXZ(px, pz, rotY, localCenterX + halfW, localCenterZ + halfD),
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [cx, cz] of corners) {
    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cz < minZ) minZ = cz;
    if (cz > maxZ) maxZ = cz;
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Adds a painted asphalt surface parking lot in front of a venue (+Z local) and emits real ParkingSpotSpec bays!
 */
function addSurfaceParkingLot(
  parent: THREE.Group,
  placement: RealWorldVenuePlacement,
  textures: ProceduralTextureBundle,
  opts: {
    lotWidth: number;
    lotDepth: number;
    lotCenterZ: number;
    stallCount: number;
    venueName: string;
    parkingOut: ParkingSpotSpec[];
  }
): void {
  const asphaltTex = textures.asphalt.clone();
  asphaltTex.needsUpdate = true;
  asphaltTex.repeat.set(Math.max(2, Math.round(opts.lotWidth / 12)), Math.max(2, Math.round(opts.lotDepth / 12)));
  const lotMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    color: '#343b46',
    roughness: 0.82,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const lineMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const curbMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#cbd5e1', roughness: 0.85 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(opts.lotWidth, 0.14, opts.lotDepth), lotMat);
  pad.position.set(0, 0.07, opts.lotCenterZ);
  pad.receiveShadow = true;
  parent.add(pad);

  // Side curbs
  for (const sx of [-opts.lotWidth * 0.5, opts.lotWidth * 0.5]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.28, opts.lotDepth), curbMat);
    curb.position.set(sx, 0.14, opts.lotCenterZ);
    parent.add(curb);
  }

  // Painted parking stall lines + live ParkingSpotSpec entries facing the building!
  const stallSpacing = 3.6;
  const maxStalls = Math.min(opts.stallCount, Math.floor((opts.lotWidth - 6) / stallSpacing));
  const startX = -((maxStalls - 1) * stallSpacing) * 0.5;
  const stallZ = opts.lotCenterZ - opts.lotDepth * 0.16;
  const entryLocalZ = opts.lotCenterZ + opts.lotDepth * 0.5 + 3.0;
  const [entryWx, entryWz] = toWorldXZ(placement.x, placement.z, placement.rotY, 0, entryLocalZ);

  for (let i = 0; i <= maxStalls; i++) {
    const lx = startX - stallSpacing * 0.5 + i * stallSpacing;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 5.2), lineMat);
    stripe.position.set(lx, 0.155, stallZ);
    parent.add(stripe);
  }

  for (let i = 0; i < maxStalls; i++) {
    const lx = startX + i * stallSpacing;
    const [wx, wz] = toWorldXZ(placement.x, placement.z, placement.rotY, lx, stallZ);
    // Parked car faces inward toward building (-Z local => rotY + Math.PI)
    opts.parkingOut.push({
      x: wx,
      y: 0.09,
      z: wz,
      yaw: placement.rotY + Math.PI,
      roadAxis: placement.roadAxis,
      roadCoord: placement.roadCoord,
      entryX: entryWx,
      entryZ: entryWz,
      venue: opts.venueName,
    });
  }
}

/**
 * Builds recognizable real-world buildings with authentic branding signs, architectural detail,
 * attached parking lots/garages, obstacle bounds for pedestrians, and enterable doors!
 */
export function createRealWorldVenue(
  placement: RealWorldVenuePlacement,
  textures: ProceduralTextureBundle,
  _uniforms: UrbanShaderUniforms
): RealWorldPlaceOutput {
  const root = new THREE.Group();
  root.position.set(placement.x, 0, placement.z);
  root.rotation.y = placement.rotY;

  const portals: StreetPortal[] = [];
  const parkingSpots: ParkingSpotSpec[] = [];
  const obstacles: ObstacleRect[] = [];

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#93c5fd',
    roughness: 0.12,
    metalness: 0.35,
    clearcoat: 1.0,
    emissive: '#38bdf8',
    emissiveIntensity: 0.16,
  });
  const warmGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#fef3c7',
    roughness: 0.14,
    metalness: 0.22,
    emissive: '#fbbf24',
    emissiveIntensity: 0.42,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    color: '#475569',
    roughness: 0.48,
    metalness: 0.55,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    color: '#cbd5e1',
    roughness: 0.84,
    metalness: 0.06,
  });

  const addPortal = (archetype: InteriorArchetype, label: string, localDoorX: number, localDoorZ: number) => {
    const [wx, wz] = toWorldXZ(placement.x, placement.z, placement.rotY, localDoorX, localDoorZ);
    portals.push(createLandmarkDoorPortal(archetype, label, wx, 0, wz, placement.seed, placement.rotY));
  };

  let clearR = 32;

  if (placement.kind === 'ikea') {
    clearR = 40;
    const blueMat = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      color: '#0051ba',
      roughness: 0.52,
      metalness: 0.32,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      color: '#ffda1a',
      roughness: 0.44,
      metalness: 0.18,
    });

    // Main iconic blue IKEA showroom warehouse + rooftop HVAC skylights + yellow entrance accent band
    const mainBox = new THREE.Mesh(new THREE.BoxGeometry(36, 13.5, 22), blueMat);
    mainBox.position.set(0, 6.75, -7);
    mainBox.castShadow = true;
    mainBox.receiveShadow = true;
    root.add(mainBox);
    for (const hx of [-10, 0, 10]) {
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.4, 3.2), metalMat);
      hvac.position.set(hx, 14.2, -8);
      root.add(hvac);
    }

    const yellowStripe = new THREE.Mesh(new THREE.BoxGeometry(36.3, 1.8, 22.3), yellowMat);
    yellowStripe.position.set(0, 12.2, -7);
    root.add(yellowStripe);

    // Double-height glazed atrium entrance vestibule
    const atrium = new THREE.Mesh(new THREE.BoxGeometry(11, 7.2, 4.5), warmGlassMat);
    atrium.position.set(0, 3.6, 5.2);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.7, 6.2), yellowMat);
    canopy.position.set(0, 7.4, 6.2);
    root.add(atrium, canopy);

    // Iconic IKEA oval signage on front & roof pylon
    const signTex = getVenueSignTexture('ikea', { bg: '#0051ba', fg: '#ffda1a', title: 'IKEA', badge: 'ikea-oval' });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const frontSign = new THREE.Mesh(new THREE.BoxGeometry(12.5, 3.9, 0.45), signMat);
    frontSign.position.set(0, 10.6, 4.3);
    root.add(frontSign);

    // Tall IKEA roadside totem pylon
    const totemPole = new THREE.Mesh(new THREE.BoxGeometry(2.4, 18, 1.2), blueMat);
    totemPole.position.set(-16.5, 9, 14);
    const totemSign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 1.4), signMat);
    totemSign.position.set(-16.5, 16.5, 14);
    root.add(totemPole, totemSign);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 34,
      lotDepth: 15,
      lotCenterZ: 15.5,
      stallCount: 8,
      venueName: 'IKEA Showroom',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -6.5, 18.5, 12.2));
    addPortal('shop', `IKEA Furniture & Showroom${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 8.2);
  } else if (placement.kind === 'tesco') {
    clearR = 36;
    const wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#edf1f5', roughness: 0.72 });
    const blueTrim = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#00539f', roughness: 0.45, metalness: 0.22 });
    const redTrim = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#ee1c2e', roughness: 0.42, metalness: 0.18 });

    const store = new THREE.Mesh(new THREE.BoxGeometry(30, 8.8, 18), wallMat);
    store.position.set(0, 4.4, -6);
    store.castShadow = true;
    store.receiveShadow = true;
    root.add(store);

    const fasciaBlue = new THREE.Mesh(new THREE.BoxGeometry(30.4, 1.5, 18.4), blueTrim);
    fasciaBlue.position.set(0, 8.2, -6);
    const fasciaRed = new THREE.Mesh(new THREE.BoxGeometry(30.5, 0.55, 18.5), redTrim);
    fasciaRed.position.set(0, 7.2, -6);
    root.add(fasciaBlue, fasciaRed);

    const glassFront = new THREE.Mesh(new THREE.BoxGeometry(14, 4.6, 0.6), warmGlassMat);
    glassFront.position.set(0, 2.3, 3.15);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(16, 0.45, 3.6), blueTrim);
    awning.position.set(0, 4.8, 4.6);
    root.add(glassFront, awning);

    // Covered trolley bay shelter
    const trolleyRoof = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.25, 3.2), glassMat);
    trolleyRoof.position.set(11.5, 2.4, 6.2);
    root.add(trolleyRoof);

    const signTex = getVenueSignTexture('tesco', {
      bg: '#ffffff',
      fg: '#ee1c2e',
      title: 'TESCO',
      subtitle: 'EXTRA SUPERSTORE',
      accentBar: '#00539f',
      accentColor: '#00539f',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.42,
      roughness: 0.35,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.4, 0.45), signMat);
    signBoard.position.set(0, 9.6, 3.3);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 30,
      lotDepth: 14,
      lotCenterZ: 13.5,
      stallCount: 7,
      venueName: 'Tesco Extra',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -5.8, 15.5, 9.8));
    addPortal('shop', `Tesco Extra Superstore${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.0);
  } else if (placement.kind === 'costco') {
    clearR = 40;
    const steelWall = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      color: '#d4dce4',
      roughness: 0.56,
      metalness: 0.38,
    });
    const redMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#e31837', roughness: 0.42, metalness: 0.2 });
    const navyMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#005daa', roughness: 0.45, metalness: 0.2 });

    const warehouse = new THREE.Mesh(new THREE.BoxGeometry(36, 10.5, 22), steelWall);
    warehouse.position.set(0, 5.25, -7);
    warehouse.castShadow = true;
    warehouse.receiveShadow = true;
    root.add(warehouse);

    const redAwning = new THREE.Mesh(new THREE.BoxGeometry(14, 1.1, 4.4), redMat);
    redAwning.position.set(-4, 5.4, 5.6);
    const blueBand = new THREE.Mesh(new THREE.BoxGeometry(36.3, 0.85, 22.3), navyMat);
    blueBand.position.set(0, 9.8, -7);
    root.add(redAwning, blueBand);

    // Tire center roll-up bay doors on right wing
    for (const bx of [8, 13.5]) {
      const bayDoor = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.0, 0.4), metalMat);
      bayDoor.position.set(bx, 2.0, 4.1);
      root.add(bayDoor);
    }

    const signTex = getVenueSignTexture('costco', {
      bg: '#f8fafc',
      fg: '#e31837',
      title: 'COSTCO',
      subtitle: 'WHOLESALE',
      accentBar: '#005daa',
      accentColor: '#005daa',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.4,
      roughness: 0.35,
    });
    const signMesh = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.8, 0.45), signMat);
    signMesh.position.set(-2, 8.6, 4.35);
    root.add(signMesh);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 34,
      lotDepth: 15,
      lotCenterZ: 15.2,
      stallCount: 8,
      venueName: 'Costco Wholesale',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -6.8, 18.5, 11.8));
    addPortal('shop', `Costco Wholesale Warehouse${placement.cityTag ? ` (${placement.cityTag})` : ''}`, -4, 5.8);
  } else if (placement.kind === 'starbucks') {
    clearR = 22;
    const timberMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#6b4423', roughness: 0.78 });
    const darkBrick = new THREE.MeshStandardMaterial({ map: textures.brick, color: '#27272a', roughness: 0.8 });
    const sbGreen = new THREE.MeshStandardMaterial({ color: '#00704a', roughness: 0.42 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(15, 6.2, 12), darkBrick);
    body.position.set(0, 3.1, -3.5);
    body.castShadow = true;
    root.add(body);

    const timberClad = new THREE.Mesh(new THREE.BoxGeometry(15.3, 1.7, 12.3), timberMat);
    timberClad.position.set(0, 5.4, -3.5);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.45, 3.2), sbGreen);
    awning.position.set(0, 4.1, 3.8);
    const windowWall = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.6, 0.4), warmGlassMat);
    windowWall.position.set(0, 1.9, 2.55);
    root.add(timberClad, awning, windowWall);

    // Outdoor patio tables with Starbucks green umbrellas
    for (const tx of [-4.2, 4.2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), metalMat);
      pole.position.set(tx, 1.2, 5.4);
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.1, 10), timberMat);
      table.position.set(tx, 0.85, 5.4);
      const umb = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.55, 8), sbGreen);
      umb.position.set(tx, 2.45, 5.4);
      root.add(pole, table, umb);
    }

    const signTex = getVenueSignTexture('starbucks', {
      bg: '#1c1917',
      fg: '#ffffff',
      title: 'STARBUCKS',
      subtitle: 'COFFEE • ESPRESSO • BAKERY',
      badge: 'circle-green',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.6, 0.35), signMat);
    signBoard.position.set(0, 5.6, 2.8);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 16,
      lotDepth: 10,
      lotCenterZ: 12.2,
      stallCount: 4,
      venueName: 'Starbucks Coffee',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -3.2, 8.0, 6.8));
    addPortal('cafe', `Starbucks Coffee House${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.2);
  } else if (placement.kind === 'shopping-centre') {
    clearR = 42;
    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#dfd6c7', roughness: 0.74 });
    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 22), stoneMat);
    leftWing.position.set(-14, 7, -8);
    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 22), stoneMat);
    rightWing.position.set(14, 7, -8);
    const atrium = new THREE.Mesh(new THREE.BoxGeometry(16, 12.5, 20), warmGlassMat);
    atrium.position.set(0, 6.25, -7);
    const vault = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 20, 14, 1, false, 0, Math.PI), glassMat);
    vault.rotation.z = Math.PI / 2;
    vault.rotation.y = Math.PI / 2;
    vault.position.set(0, 12.5, -7);
    root.add(leftWing, rightWing, atrium, vault);

    // Sculpted Multi-Tier Marble Entrance Plaza Fountain (textured stone rim, upper bowl, rippling water & central spray!)
    const fountainStone = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#e2ddd4', roughness: 0.68 });
    const fountainWater = new THREE.MeshPhysicalMaterial({
      color: '#2691b8',
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
    });
    const sprayMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#bae6fd',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.76,
      roughness: 0.25,
    });
    const basinBase = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.72, 20), fountainStone);
    basinBase.position.set(0, 0.36, 8.2);
    const basinRim = new THREE.Mesh(new THREE.TorusGeometry(3.35, 0.28, 10, 24), fountainStone);
    basinRim.rotation.x = Math.PI / 2;
    basinRim.position.set(0, 0.74, 8.2);
    const poolWater = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.15, 0.14, 20), fountainWater);
    poolWater.position.set(0, 0.68, 8.2);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.75, 2.0, 14), fountainStone);
    pedestal.position.set(0, 1.45, 8.2);
    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 0.55, 0.52, 16), fountainStone);
    upperBowl.position.set(0, 2.35, 8.2);
    const upperWater = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.38, 0.1, 16), fountainWater);
    upperWater.position.set(0, 2.58, 8.2);
    const waterJet = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.52, 1.55, 10), sprayMat);
    waterJet.position.set(0, 3.25, 8.2);
    const waterRippleRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.08, 6, 20), sprayMat);
    waterRippleRing.rotation.x = Math.PI / 2;
    waterRippleRing.position.set(0, 0.77, 8.2);
    root.add(basinBase, basinRim, poolWater, pedestal, upperBowl, upperWater, waterJet, waterRippleRing);

    const signTex = getVenueSignTexture('mall', {
      bg: '#0f172a',
      fg: '#fbbf24',
      title: 'GRAND MALL',
      subtitle: 'SHOPPING CENTRE • FOOD COURT • RETAIL',
      accentBar: '#d97706',
      accentColor: '#f8fafc',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
    });
    const signMesh = new THREE.Mesh(new THREE.BoxGeometry(15, 3.8, 0.45), signMat);
    signMesh.position.set(0, 11.2, 3.4);
    root.add(signMesh);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 38,
      lotDepth: 14,
      lotCenterZ: 18.5,
      stallCount: 9,
      venueName: 'Grand Shopping Centre',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -7.5, 21.5, 12.0));
    addPortal('shop', `Grand Shopping Centre & Galleria${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.5);
  } else if (placement.kind === 'gym') {
    clearR = 26;
    const darkMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#1e293b', roughness: 0.52, metalness: 0.35 });
    const accentOrange = new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#ea580c', emissiveIntensity: 0.35 });

    const hall = new THREE.Mesh(new THREE.BoxGeometry(22, 9.6, 16), darkMat);
    hall.position.set(0, 4.8, -5);
    hall.castShadow = true;
    const glassCurtain = new THREE.Mesh(new THREE.BoxGeometry(18, 7.2, 0.45), warmGlassMat);
    glassCurtain.position.set(0, 4.0, 3.1);
    const neonStrip = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.55, 16.4), accentOrange);
    neonStrip.position.set(0, 9.4, -5);
    root.add(hall, glassCurtain, neonStrip);

    const signTex = getVenueSignTexture('gym', {
      bg: '#0f172a',
      fg: '#fb923c',
      title: '24/7 FITNESS',
      subtitle: 'ATHLETIC GYM • WEIGHTS • CARDIO',
      accentBar: '#f97316',
      accentColor: '#e2e8f0',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.55,
    });
    const signMesh = new THREE.Mesh(new THREE.BoxGeometry(11.2, 3.2, 0.4), signMat);
    signMesh.position.set(0, 8.3, 3.35);
    root.add(signMesh);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 22,
      lotDepth: 12,
      lotCenterZ: 12.0,
      stallCount: 5,
      venueName: '24/7 Fitness Gym',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -4.8, 11.5, 8.6));
    addPortal('office', `24/7 Fitness Gym & Athletic Club${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.4);
  } else if (placement.kind === 'parking-garage') {
    // REAL 3-STORY OPEN-DECK MULTI-LEVEL PARKING GARAGE — Cars actively drive IN and park on Ground & Level 2!
    clearR = 36;
    const deckMat = new THREE.MeshStandardMaterial({
      map: textures.asphalt,
      color: '#475569',
      roughness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const pillarMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#cbd5e1', roughness: 0.82 });
    const blueSignTrim = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#1d4ed8', roughness: 0.42 });

    const gW = 28;
    const gD = 22;
    const floorH = 4.5;
    const levels = 3;

    // Ground slab + 2 elevated open decks + roof deck (elevated cleanly above ground to eliminate Z-fighting!)
    for (let lv = 0; lv <= levels; lv++) {
      const y = lv * floorH;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(gW, 0.45, gD), lv === 0 ? deckMat : pillarMat);
      slab.position.set(0, y + 0.24, -2);
      slab.receiveShadow = true;
      slab.castShadow = lv > 0;
      root.add(slab);

      if (lv > 0) {
        // Perimeter concrete safety parapets (open airy multi-story look!)
        const backWall = new THREE.Mesh(new THREE.BoxGeometry(gW, 1.2, 0.45), pillarMat);
        backWall.position.set(0, y + 0.8, -2 - gD * 0.5 + 0.22);
        const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(gW * 0.34, 1.2, 0.45), pillarMat);
        frontLeft.position.set(-gW * 0.33, y + 0.8, -2 + gD * 0.5 - 0.22);
        const frontRight = new THREE.Mesh(new THREE.BoxGeometry(gW * 0.34, 1.2, 0.45), pillarMat);
        frontRight.position.set(gW * 0.33, y + 0.8, -2 + gD * 0.5 - 0.22);
        root.add(backWall, frontLeft, frontRight);
        for (const sx of [-gW * 0.5 + 0.22, gW * 0.5 - 0.22]) {
          const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.2, gD), pillarMat);
          sideWall.position.set(sx, y + 0.8, -2);
          root.add(sideWall);
        }
      }
    }

    // Corner & mid structural columns
    for (const cx of [-gW * 0.5 + 0.9, -4.5, 4.5, gW * 0.5 - 0.9]) {
      for (const cz of [-2 - gD * 0.5 + 0.9, -2, -2 + gD * 0.5 - 0.9]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, levels * floorH, 0.95), pillarMat);
        col.position.set(cx, (levels * floorH) * 0.5, cz);
        root.add(col);
      }
    }

    // Sloped interior vehicle ramps connecting Deck 0 -> Deck 1 -> Deck 2
    for (let lv = 0; lv < 2; lv++) {
      const rampSlope = Math.atan2(floorH, 12.5);
      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.35, 13.5), deckMat);
      rampMesh.position.set(9.8, lv * floorH + floorH * 0.5, -2.5);
      rampMesh.rotation.x = rampSlope;
      root.add(rampMesh);
    }

    // Glass exterior elevator & stairwell tower on left corner
    const stairTower = new THREE.Mesh(new THREE.BoxGeometry(4.4, levels * floorH + 2.4, 5.2), glassMat);
    stairTower.position.set(-gW * 0.5 - 2.0, (levels * floorH + 2.4) * 0.5, 4.2);
    const stairRoof = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.6, 5.6), blueSignTrim);
    stairRoof.position.set(-gW * 0.5 - 2.0, levels * floorH + 2.6, 4.2);
    root.add(stairTower, stairRoof);

    // Glowing blue "P PARKING" sign above the wide open vehicle portal
    const signTex = getVenueSignTexture('parking-garage', {
      bg: '#1d4ed8',
      fg: '#ffffff',
      title: 'PARKING',
      badge: 'parking-p',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(10.5, 3.0, 0.45), signMat);
    signBoard.position.set(0, floorH + 2.1, -2 + gD * 0.5 + 0.35);
    root.add(signBoard);

    // Driveway apron connecting street into the garage entrance (clean Y separation from street)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(11, 0.16, 8.5), deckMat);
    apron.position.set(0, 0.12, 13.0);
    root.add(apron);

    // Emit LIVE ParkingSpotSpec bays on BOTH Ground Deck (y=0.35) AND Level 2 (y=4.85 via interior ramp!)
    const [entryWx, entryWz] = toWorldXZ(placement.x, placement.z, placement.rotY, 0, 14.5);
    const [rampWx, rampWz] = toWorldXZ(placement.x, placement.z, placement.rotY, 9.8, -2.5);
    for (const lx of [-10.0, -6.5, -2.8, 1.0]) {
      // Ground floor stall
      const [gWx, gWz] = toWorldXZ(placement.x, placement.z, placement.rotY, lx, -7.2);
      parkingSpots.push({
        x: gWx,
        y: 0.34,
        z: gWz,
        yaw: placement.rotY + Math.PI,
        roadAxis: placement.roadAxis,
        roadCoord: placement.roadCoord,
        entryX: entryWx,
        entryZ: entryWz,
        isGarage: true,
        venue: 'Parking Garage (L1)',
      });
      // Level 2 stall (cars climb the interior ramp!)
      const [uWx, uWz] = toWorldXZ(placement.x, placement.z, placement.rotY, lx, -7.2);
      parkingSpots.push({
        x: uWx,
        y: floorH + 0.34,
        z: uWz,
        yaw: placement.rotY + Math.PI,
        roadAxis: placement.roadAxis,
        roadCoord: placement.roadCoord,
        entryX: entryWx,
        entryZ: entryWz,
        rampX: rampWx,
        rampY: floorH + 0.34,
        rampZ: rampWz,
        isGarage: true,
        venue: 'Parking Garage (L2)',
      });
    }

    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, -gW * 0.5 - 2.0, 4.2, 2.5, 3.0));
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -2, gW * 0.5, gD * 0.5));
  } else if (placement.kind === 'petrol-station') {
    clearR = 26;
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.35, metalness: 0.25 });
    const redStripe = new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#dc2626', emissiveIntensity: 0.3 });
    const shopWall = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#f1f5f9', roughness: 0.72 });

    // Convenience mini-mart at rear
    const mart = new THREE.Mesh(new THREE.BoxGeometry(14, 4.4, 8), shopWall);
    mart.position.set(0, 2.2, -8);
    const martGlass = new THREE.Mesh(new THREE.BoxGeometry(9.5, 2.8, 0.35), warmGlassMat);
    martGlass.position.set(0, 1.5, -3.9);
    root.add(mart, martGlass);

    // Forecourt fuel canopy + 4 pump islands
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(18, 0.9, 10), canopyMat);
    canopy.position.set(0, 5.2, 4);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(18.3, 0.35, 10.3), redStripe);
    rim.position.set(0, 4.85, 4);
    root.add(canopy, rim);

    for (const px of [-5.5, 5.5]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 5.1, 8), concreteMat);
      col.position.set(px, 2.55, 4);
      root.add(col);
      for (const pz of [2.2, 5.8]) {
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.85, 0.75), redStripe);
        pump.position.set(px, 0.92, pz);
        root.add(pump);
      }
    }

    const signTex = getVenueSignTexture('petrol', {
      bg: '#dc2626',
      fg: '#facc15',
      title: 'METRO FUEL',
      subtitle: '24H PETROL • EV CHARGE • MART',
      accentColor: '#ffffff',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.48,
    });
    const priceTotem = new THREE.Mesh(new THREE.BoxGeometry(3.8, 9.5, 0.65), signMat);
    priceTotem.position.set(-10.5, 4.75, 10);
    root.add(priceTotem);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 20,
      lotDepth: 11,
      lotCenterZ: 7.5,
      stallCount: 4,
      venueName: 'Metro Fuel Station',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -8, 7.5, 4.5));
    addPortal('shop', `24H Petrol Station & Mini-Mart${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, -2.5);
  } else if (placement.kind === 'cinema') {
    clearR = 28;
    const decoMat = new THREE.MeshStandardMaterial({ map: textures.brick, color: '#312e81', roughness: 0.65 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 0.45,
      metalness: 0.65,
    });

    const theater = new THREE.Mesh(new THREE.BoxGeometry(22, 12, 18), decoMat);
    theater.position.set(0, 6, -5);
    theater.castShadow = true;
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(16, 2.8, 3.8), goldMat);
    marquee.position.set(0, 5.4, 5.2);
    const foyer = new THREE.Mesh(new THREE.BoxGeometry(12, 4.0, 0.5), warmGlassMat);
    foyer.position.set(0, 2.0, 4.1);
    root.add(theater, marquee, foyer);

    const signTex = getVenueSignTexture('cinema', {
      bg: '#1e1b4b',
      fg: '#fde047',
      title: 'IMAX CINEMA',
      subtitle: 'NOW SHOWING • MULTIPLEX',
      accentBar: '#dc2626',
      accentColor: '#ffffff',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.6,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.4, 0.45), signMat);
    signBoard.position.set(0, 9.6, 4.3);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 22,
      lotDepth: 11,
      lotCenterZ: 13.0,
      stallCount: 5,
      venueName: 'Multiplex Cinema',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -5, 11.5, 9.5));
    addPortal('museum', `Grand Multiplex Cinema${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.5);
  } else if (placement.kind === 'hospital') {
    clearR = 34;
    const whiteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#f8fafc', roughness: 0.58 });
    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(28, 16, 18), whiteMat);
    mainBlock.position.set(0, 8, -6);
    mainBlock.castShadow = true;
    const portico = new THREE.Mesh(new THREE.BoxGeometry(12, 0.8, 6), whiteMat);
    portico.position.set(0, 4.8, 5.8);
    for (const px of [-5.2, 5.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 4.8, 8), whiteMat);
      col.position.set(px, 2.4, 8.2);
      root.add(col);
    }
    const lobby = new THREE.Mesh(new THREE.BoxGeometry(10, 4.4, 0.5), glassMat);
    lobby.position.set(0, 2.2, 3.15);
    root.add(mainBlock, portico, lobby);

    const signTex = getVenueSignTexture('hospital', {
      bg: '#ffffff',
      fg: '#0f172a',
      title: 'CITY HOSPITAL',
      subtitle: 'EMERGENCY • TRAUMA CENTER 24H',
      badge: 'red-cross',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.42,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.4, 0.45), signMat);
    signBoard.position.set(0, 12.6, 3.35);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 26,
      lotDepth: 12,
      lotCenterZ: 14.5,
      stallCount: 6,
      venueName: 'City Hospital',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -6, 14.5, 9.6));
    addPortal('office', `City General Hospital${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.8);
  } else {
    // 'diner' — Retro Chrome & Red Drive-Thru Burger Diner
    clearR = 24;
    const creamMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#fef3c7', roughness: 0.48 });
    const redMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#dc2626', emissive: '#b91c1c', emissiveIntensity: 0.22, roughness: 0.42 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(16, 4.8, 10), creamMat);
    body.position.set(0, 2.4, -3.5);
    const roofBand = new THREE.Mesh(new THREE.BoxGeometry(16.5, 1.0, 10.5), redMat);
    roofBand.position.set(0, 4.6, -3.5);
    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(13, 2.6, 0.4), warmGlassMat);
    frontGlass.position.set(0, 1.8, 1.65);
    root.add(body, roofBand, frontGlass);

    const signTex = getVenueSignTexture('diner', {
      bg: '#b91c1c',
      fg: '#fef08a',
      title: 'STAR DINER',
      subtitle: 'BURGERS • SHAKES • DRIVE-THRU',
      accentColor: '#ffffff',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(10.0, 2.6, 0.4), signMat);
    signBoard.position.set(0, 6.2, 1.6);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, {
      lotWidth: 16,
      lotDepth: 10,
      lotCenterZ: 10.0,
      stallCount: 4,
      venueName: 'Star Drive-Thru Diner',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -3.5, 8.5, 5.5));
    addPortal('cafe', `Star Burger Drive-Thru Diner${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 3.0);
  }

  return {
    group: root,
    portals,
    parkingSpots,
    obstacles,
    clearCenter: { x: placement.x, z: placement.z, r: clearR },
  };
}

/**
 * Real-Life Sandy Beach & Timber Boardwalk:
 * - Sloped golden sand beach meeting shimmering surf foam at the waterline
 * - Raised timber boardwalk promenade with handrails
 * - Iconic red-and-white Lifeguard Tower on stilts
 * - Colorful striped beach umbrellas, sun loungers, volleyball net, palm trees & wooden pier!
 */
export function createRealLifeBeach(
  textures: ProceduralTextureBundle,
  opts: {
    x: number;
    z: number;
    length: number;
    depth: number;
    rotY: number;
    tropical?: boolean;
    seed: number;
  }
): { group: THREE.Group; beachZone: { x: number; z: number; w: number; d: number }; obstacles: ObstacleRect[] } {
  const g = new THREE.Group();
  g.position.set(opts.x, 0, opts.z);
  g.rotation.y = opts.rotY;

  const obstacles: ObstacleRect[] = [];

  // Deterministic pseudo-random
  let s = opts.seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const sandTex = textures.sandstone.clone();
  sandTex.needsUpdate = true;
  sandTex.repeat.set(Math.max(4, Math.round(opts.length / 24)), 3);
  const sandMat = new THREE.MeshStandardMaterial({
    map: sandTex,
    color: '#ebd3a7',
    roughness: 0.92,
    metalness: 0.02,
  });
  const wetSandMat = new THREE.MeshStandardMaterial({
    map: sandTex,
    color: '#c2a679',
    roughness: 0.45,
    metalness: 0.08,
  });
  const foamMat = new THREE.MeshStandardMaterial({
    color: '#f0f9ff',
    roughness: 0.35,
    transparent: true,
    opacity: 0.82,
  });
  const boardMat = new THREE.MeshStandardMaterial({
    map: textures.woodFloor,
    color: '#b48a62',
    roughness: 0.84,
  });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.65 });
  const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.52 });

  // 1. Dry golden sand berm + gently sloping shoreline + white sea foam ribbon (local +Z faces water!)
  const drySand = new THREE.Mesh(new THREE.BoxGeometry(opts.length, 0.7, opts.depth * 0.72), sandMat);
  drySand.position.set(0, 0.05, -opts.depth * 0.14);
  drySand.receiveShadow = true;
  g.add(drySand);

  const wetSlope = new THREE.Mesh(new THREE.BoxGeometry(opts.length, 0.45, opts.depth * 0.34), wetSandMat);
  wetSlope.position.set(0, -0.32, opts.depth * 0.36);
  wetSlope.rotation.x = 0.055;
  wetSlope.receiveShadow = true;
  g.add(wetSlope);

  const foam = new THREE.Mesh(new THREE.BoxGeometry(opts.length, 0.08, 3.2), foamMat);
  foam.position.set(0, -0.58, opts.depth * 0.5);
  g.add(foam);

  // 2. Timber Boardwalk Promenade along the landward edge (-Z local)
  const boardwalk = new THREE.Mesh(new THREE.BoxGeometry(opts.length, 0.32, 6.2), boardMat);
  boardwalk.position.set(0, 0.42, -opts.depth * 0.46);
  boardwalk.receiveShadow = true;
  g.add(boardwalk);

  // 3. Iconic Red-and-White Lifeguard Tower on Stilts
  const tower = new THREE.Group();
  for (const lx of [-1.4, 1.4]) {
    for (const lz of [-1.4, 1.4]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.6, 0.24), whiteMat);
      leg.position.set(lx, 1.8, lz);
      tower.add(leg);
    }
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.24, 4.2), boardMat);
  deck.position.y = 3.5;
  const booth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.3, 2.6), whiteMat);
  booth.position.y = 4.75;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.0, 4), redMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 6.4;
  tower.add(deck, booth, roof);
  tower.position.set(0, 0.35, -opts.depth * 0.08);
  g.add(tower);
  obstacles.push(makeObstacleBox(opts.x, opts.z, opts.rotY, 0, -opts.depth * 0.08, 2.3, 2.3));

  // 4. Wooden Fishing / Strolling Pier extending out over the water
  const pierLen = 34;
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.35, pierLen), boardMat);
  pierDeck.position.set(opts.length * 0.3, 1.25, opts.depth * 0.35 + pierLen * 0.42);
  g.add(pierDeck);
  for (let pz = 0; pz <= pierLen; pz += 7.5) {
    for (const px of [-2.3, 2.3]) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 4.6, 6), boardMat);
      piling.position.set(opts.length * 0.3 + px, -0.9, opts.depth * 0.35 + pz * 0.85);
      g.add(piling);
    }
  }

  // 5. Colorful Beach Umbrellas & Sun Loungers (Instanced for 90fps!)
  const umbrellaCount = Math.min(24, Math.max(8, Math.floor(opts.length / 9)));
  const umbColors = ['#ef4444', '#0ea5e9', '#facc15', '#10b981', '#f97316', '#ec4899'];
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6);
  const canopyGeo = new THREE.ConeGeometry(1.75, 0.68, 8);
  const loungerGeo = new THREE.BoxGeometry(0.85, 0.26, 2.05);
  const poleInst = new THREE.InstancedMesh(poleGeo, whiteMat, umbrellaCount);
  const canopyInst = new THREE.InstancedMesh(
    canopyGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.72 }),
    umbrellaCount
  );
  const loungerInst = new THREE.InstancedMesh(loungerGeo, whiteMat, umbrellaCount);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  for (let i = 0; i < umbrellaCount; i++) {
    const ux = THREE.MathUtils.lerp(-opts.length * 0.42, opts.length * 0.42, (i + 0.5) / umbrellaCount) + (rand() - 0.5) * 3.5;
    if (Math.abs(ux) < 5.5) continue; // Keep lifeguard tower view clear
    const uz = -opts.depth * 0.22 + rand() * (opts.depth * 0.34);
    dummy.position.set(ux, 1.4, uz);
    dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(ux, 2.55, uz);
    dummy.updateMatrix();
    canopyInst.setMatrixAt(i, dummy.matrix);
    col.set(umbColors[i % umbColors.length]);
    canopyInst.setColorAt(i, col);

    dummy.position.set(ux + 1.15, 0.48, uz + 0.3);
    dummy.rotation.set(0, 0.15 * (rand() - 0.5), 0);
    dummy.updateMatrix();
    loungerInst.setMatrixAt(i, dummy.matrix);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  loungerInst.instanceMatrix.needsUpdate = true;
  g.add(poleInst, canopyInst, loungerInst);

  // 6. Swaying Coastal Palm Trees along the boardwalk
  if (opts.tropical !== false) {
    const palmTrunkMat = new THREE.MeshStandardMaterial({ color: '#785a3a', roughness: 0.9 });
    const frondMat = new THREE.MeshStandardMaterial({ color: '#2d7a47', roughness: 0.82 });
    const palmCount = Math.min(12, Math.max(4, Math.floor(opts.length / 22)));
    for (let i = 0; i < palmCount; i++) {
      const px = THREE.MathUtils.lerp(-opts.length * 0.44, opts.length * 0.44, (i + 0.5) / palmCount);
      const pz = -opts.depth * 0.35 + (rand() - 0.5) * 3.0;
      const palm = new THREE.Group();
      const h = 7.5 + rand() * 3.5;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.38, h, 7), palmTrunkMat);
      trunk.position.y = h * 0.5;
      trunk.rotation.z = (rand() - 0.5) * 0.18;
      palm.add(trunk);
      for (let f = 0; f < 6; f++) {
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.65, 3.6, 4), frondMat);
        const a = (f / 6) * Math.PI * 2 + rand() * 0.3;
        frond.position.set(Math.cos(a) * 1.35, h - 0.2, Math.sin(a) * 1.35);
        frond.rotation.set(Math.sin(a) * 1.15, a, -Math.cos(a) * 1.15);
        palm.add(frond);
      }
      palm.position.set(px, 0.3, pz);
      g.add(palm);
    }
  }

  return {
    group: g,
    beachZone: {
      x: opts.x,
      z: opts.z,
      w: Math.abs(Math.cos(opts.rotY)) > 0.5 ? opts.length * 0.8 : opts.depth * 0.7,
      d: Math.abs(Math.cos(opts.rotY)) > 0.5 ? opts.depth * 0.7 : opts.length * 0.8,
    },
    obstacles,
  };
}

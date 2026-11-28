import * as THREE from 'three';
import type { InteriorArchetype } from '../types';
import type { ProceduralTextureBundle } from './proceduralTextures';

export interface InteriorSceneHandle {
  type: InteriorArchetype;
  group: THREE.Group;
  spawnPos: THREE.Vector3;
  spawnYaw: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  floorHeights: number[];
  floorLabels: string[];
  getFloorHeightAt: (x: number, z: number, currentFloorY: number) => number;
  getFloorIndex: (y: number) => number;
  isAtExitDoor: (pos: THREE.Vector3) => boolean;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export interface StreetPortal {
  id: InteriorArchetype;
  label: string;
  position: THREE.Vector3;
  mesh: THREE.Group;
  seed?: number;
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

function makeSignTexture(
  title: string,
  subtitle: string,
  bg: string,
  accent: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 144);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title.slice(0, 26), 256, 74);

  ctx.fillStyle = accent;
  ctx.font = '600 20px monospace';
  ctx.fillText(subtitle.slice(0, 38), 256, 122);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeArtworkTexture(seed: number, style: 'painting' | 'hieroglyph' | 'blueprint'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(seed);

  if (style === 'hieroglyph') {
    ctx.fillStyle = '#c8a56e';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#6b4c24';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 236, 172);
    const glyphCols = ['#1e3a8a', '#991b1b', '#d97706', '#14532d'];
    for (let row = 0; row < 4; row++) {
      ctx.strokeStyle = '#7c5a2c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(16, 48 + row * 40);
      ctx.lineTo(240, 48 + row * 40);
      ctx.stroke();
      for (let col = 0; col < 7; col++) {
        ctx.fillStyle = glyphCols[(row + col + Math.floor(rand() * 4)) % glyphCols.length];
        const gx = 28 + col * 31;
        const gy = 22 + row * 40;
        if ((row + col) % 3 === 0) {
          ctx.beginPath();
          ctx.arc(gx + 9, gy + 10, 8, 0, Math.PI * 2);
          ctx.fill();
        } else if ((row + col) % 3 === 1) {
          ctx.beginPath();
          ctx.moveTo(gx + 9, gy);
          ctx.lineTo(gx + 18, gy + 20);
          ctx.lineTo(gx, gy + 20);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(gx + 3, gy + 2, 12, 18);
        }
      }
    }
  } else if (style === 'blueprint') {
    ctx.fillStyle = '#0c2340';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = 'rgba(56,189,248,0.22)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 256; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 192);
      ctx.stroke();
    }
    for (let y = 0; y < 192; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(128, 96, 56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 96, 30, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Rich painterly landscape / abstract canvas
    const grad = ctx.createLinearGradient(0, 0, 0, 192);
    const hue = Math.floor(rand() * 360);
    grad.addColorStop(0, `hsl(${hue}, 52%, 28%)`);
    grad.addColorStop(0.55, `hsl(${(hue + 35) % 360}, 62%, 52%)`);
    grad.addColorStop(1, `hsl(${(hue + 170) % 360}, 35%, 24%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = `hsl(${(hue + 50) % 360}, 85%, 74%)`;
    ctx.beginPath();
    ctx.arc(70 + rand() * 116, 48 + rand() * 32, 22, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = `hsla(${(hue + k * 24) % 360}, 45%, ${22 + k * 7}%, 0.72)`;
      ctx.beginPath();
      ctx.moveTo(0, 192);
      ctx.lineTo(k * 55, 110 + rand() * 48);
      ctx.lineTo(256, 192);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Detailed multi-part architectural indoor plant (terracotta/ceramic pot, soil bed,
 * woody stems, and layered broad botanical foliage leaves).
 */
function createDetailedIndoorPlant(
  textures: ProceduralTextureBundle,
  scale = 1.0,
  potColor = '#d6d3d1'
): THREE.Group {
  const g = new THREE.Group();
  const potMat = new THREE.MeshStandardMaterial({ color: potColor, roughness: 0.6, metalness: 0.08 });
  const soilMat = new THREE.MeshStandardMaterial({ map: textures.dirt, roughness: 0.96 });
  const stemMat = new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.88 });
  const leafDark = new THREE.MeshStandardMaterial({ color: '#1f5e32', roughness: 0.55, metalness: 0.05 });
  const leafBright = new THREE.MeshStandardMaterial({ color: '#348c48', roughness: 0.48, metalness: 0.06 });

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.25, 0.58, 14), potMat);
  pot.position.y = 0.29;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.04, 8, 18), potMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.57;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.05, 12), soilMat);
  soil.position.y = 0.55;
  g.add(pot, rim, soil);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.25;
    const h = 0.72 + (i % 3) * 0.26;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.032, h, 6), stemMat);
    stem.position.set(Math.cos(a) * 0.1, 0.55 + h * 0.45, Math.sin(a) * 0.1);
    stem.rotation.z = -Math.cos(a) * 0.26;
    stem.rotation.x = Math.sin(a) * 0.26;
    g.add(stem);

    const leaf = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.24 + (i % 2) * 0.07, 1),
      i % 2 === 0 ? leafDark : leafBright
    );
    leaf.scale.set(1.35, 0.42, 0.9);
    leaf.position.set(Math.cos(a) * 0.28, 0.62 + h * 0.78, Math.sin(a) * 0.28);
    leaf.rotation.set(0.3, -a, 0.2);
    g.add(leaf);
  }

  g.scale.setScalar(scale);
  return g;
}

/**
 * Multi-part Glass Water-Cooling Tower / Hydro-Chiller Unit with transparent
 * glowing cyan coolant reservoir, animated rising bubbles, copper pipes, and spinning fans.
 */
function createWaterCoolingUnit(
  textures: ProceduralTextureBundle
): { group: THREE.Group; bubbles: THREE.Mesh[]; fans: THREE.Group[] } {
  const g = new THREE.Group();
  const bubbles: THREE.Mesh[] = [];
  const fans: THREE.Group[] = [];

  const steelMat = new THREE.MeshStandardMaterial({
    map: textures.metal,
    color: '#cbd5e1',
    roughness: 0.26,
    metalness: 0.88,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    map: textures.metal,
    color: '#d97742',
    roughness: 0.24,
    metalness: 0.92,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.06,
    metalness: 0.12,
    transparent: true,
    opacity: 0.34,
    clearcoat: 1.0,
  });
  const waterCoreMat = new THREE.MeshStandardMaterial({
    color: '#0284c7',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.9,
    roughness: 0.15,
    transparent: true,
    opacity: 0.72,
  });
  const bubbleMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.9 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.42, 1.3), steelMat);
  base.position.y = 0.21;
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.32, 1.25), steelMat);
  topCap.position.y = 2.65;
  g.add(base, topCap);

  for (const cx of [-0.42, 0.42]) {
    const waterCore = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.02, 16), waterCoreMat);
    waterCore.position.set(cx, 1.44, 0);
    const glassTube = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 2.08, 18), glassMat);
    glassTube.position.set(cx, 1.44, 0);
    g.add(waterCore, glassTube);

    for (let b = 0; b < 5; b++) {
      const bub = new THREE.Mesh(new THREE.SphereGeometry(0.038 + (b % 2) * 0.015, 8, 8), bubbleMat);
      bub.position.set(cx + ((b % 3) - 1) * 0.08, 0.55 + b * 0.38, ((b % 2) - 0.5) * 0.1);
      bub.userData.baseX = bub.position.x;
      bub.userData.phase = b * 1.25 + (cx > 0 ? 2.1 : 0);
      g.add(bub);
      bubbles.push(bub);
    }
  }

  for (const px of [-0.72, 0.72]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.35, 10), copperMat);
    pipe.position.set(px, 1.45, -0.42);
    g.add(pipe);
  }
  const bridgePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.48, 10), copperMat);
  bridgePipe.rotation.z = Math.PI / 2;
  bridgePipe.position.set(0, 2.95, -0.42);
  g.add(bridgePipe);

  const bladeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4, metalness: 0.65 });
  for (const fx of [-0.42, 0.42]) {
    const fanGroup = new THREE.Group();
    fanGroup.position.set(fx, 0.22, 0.67);
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 16), copperMat);
    fanGroup.add(shroud);
    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 0.015), bladeMat);
      blade.rotation.z = (k / 4) * Math.PI;
      fanGroup.add(blade);
    }
    g.add(fanGroup);
    fans.push(fanGroup);
  }

  return { group: g, bubbles, fans };
}

/**
 * High-detail sculpted 3D interior person (seated or standing) with shoulders, collar,
 * neck, nose, sculpted hair, hands, and shoes.
 */
function createAnimatedPerson(opts: {
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
  seated: boolean;
}): { group: THREE.Group; head: THREE.Object3D; leftArm: THREE.Object3D; rightArm: THREE.Object3D } {
  const g = new THREE.Group();
  const shirtMat = new THREE.MeshStandardMaterial({ color: opts.shirtColor, roughness: 0.72, metalness: 0.05 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: opts.pantsColor, roughness: 0.82, metalness: 0.04 });
  const skinMat = new THREE.MeshStandardMaterial({ color: opts.skinColor, roughness: 0.65, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: opts.hairColor, roughness: 0.84, metalness: 0.05 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.6, metalness: 0.12 });

  const baseY = opts.seated ? 0.52 : 0.84;

  // Sculpted torso with shoulders & collar
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.18, 0.58, 10), shirtMat);
  torso.scale.set(1.12, 1.0, 0.68);
  torso.position.y = baseY + 0.29;
  const shL = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), shirtMat);
  shL.position.set(-0.23, baseY + 0.52, 0);
  const shR = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), shirtMat);
  shR.position.set(0.23, baseY + 0.52, 0);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.12, 8), skinMat);
  neck.position.set(0, baseY + 0.62, 0);
  g.add(torso, shL, shR, neck);

  // Sculpted head + hair + subtle nose
  const head = new THREE.Group();
  head.position.set(0, baseY + 0.74, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), skinMat);
  skull.scale.set(0.92, 1.06, 0.98);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.154, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.position.set(0, 0.02, -0.01);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 5), skinMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.01, 0.14);
  head.add(skull, hair, nose);
  g.add(head);

  // Sculpted arms with hands
  const makeArm = (x: number) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(x, baseY + 0.52, 0);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.048, 0.44, 8), shirtMat);
    sleeve.position.y = -0.22;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 7, 6), skinMat);
    hand.position.y = -0.46;
    armGroup.add(sleeve, hand);
    return armGroup;
  };
  const leftArm = makeArm(-0.27);
  const rightArm = makeArm(0.27);
  if (opts.seated) {
    leftArm.rotation.x = -1.05;
    rightArm.rotation.x = -1.05;
  }
  g.add(leftArm, rightArm);

  if (opts.seated) {
    for (const sx of [-0.12, 0.12]) {
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.072, 0.44, 8), pantsMat);
      thigh.rotation.x = Math.PI / 2;
      thigh.position.set(sx, 0.5, 0.18);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.46, 8), pantsMat);
      shin.position.set(sx, 0.25, 0.36);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.22), shoeMat);
      shoe.position.set(sx, 0.04, 0.41);
      g.add(thigh, shin, shoe);
    }
  } else {
    for (const sx of [-0.115, 0.115]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.058, 0.78, 8), pantsMat);
      leg.position.set(sx, 0.45, 0);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.23), shoeMat);
      shoe.position.set(sx, 0.04, 0.05);
      g.add(leg, shoe);
    }
  }

  return { group: g, head, leftArm, rightArm };
}

/**
 * Structurally Sound Walkable Staircase (ZERO floating handrails or steps!):
 * - Solid treads + full enclosed vertical risers
 * - Twin angled structural side stringer beams anchored floor-to-floor
 * - Anchored bottom & top newel posts + evenly spaced vertical balusters supporting every handrail
 */
function addWalkableStaircase(
  parent: THREE.Group,
  xCenter: number,
  zStart: number,
  zEnd: number,
  baseY: number,
  rise: number,
  width: number,
  stepMat: THREE.Material,
  railMat: THREE.Material
): void {
  const steps = 16;
  const run = zEnd - zStart;
  const stepH = rise / steps;
  const stepD = Math.abs(run) / steps;

  // Solid stepped treads + enclosed risers
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const zPos = zStart + run * t;
    const topY = baseY + (i + 1) * stepH;

    const tread = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, stepD + 0.06), stepMat);
    tread.position.set(xCenter, topY - 0.04, zPos);
    parent.add(tread);

    const riser = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, stepH, 0.06), stepMat);
    riser.position.set(xCenter, topY - stepH * 0.5, zPos - Math.sign(run) * (stepD * 0.46));
    parent.add(riser);
  }

  // Twin angled structural side stringers + continuous top handrails + solid vertical balusters
  const len = Math.hypot(run, rise);
  const pitch = Math.atan2(rise, Math.abs(run)) * (run < 0 ? 1 : -1);
  const railHeight = 0.96;

  for (const sx of [-width * 0.48, width * 0.48]) {
    // Structural carriage stringer directly under the steps
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, len), railMat);
    stringer.position.set(xCenter + sx, baseY + rise * 0.5 - 0.06, (zStart + zEnd) * 0.5);
    stringer.rotation.x = pitch;
    parent.add(stringer);

    // Top handrail parallel to stringer
    const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, len + 0.12), railMat);
    handrail.position.set(xCenter + sx, baseY + rise * 0.5 + railHeight, (zStart + zEnd) * 0.5);
    handrail.rotation.x = pitch;
    parent.add(handrail);

    // Bottom & top sturdy newel posts + vertical balusters along the entire flight
    const postCount = 9;
    for (let p = 0; p < postCount; p++) {
      const frac = p / (postCount - 1);
      const pz = zStart + run * frac;
      const floorHere = baseY + rise * frac;
      const isEndPost = p === 0 || p === postCount - 1;
      const thickness = isEndPost ? 0.095 : 0.042;
      const postH = railHeight + 0.06;
      const post = new THREE.Mesh(new THREE.BoxGeometry(thickness, postH, thickness), railMat);
      post.position.set(xCenter + sx, floorHere + postH * 0.5 - 0.04, pz);
      parent.add(post);
    }
  }
}

/** Shared glowing walk-out exit door marker */
function addExitDoorMarker(
  group: THREE.Group,
  D: number,
  disposableTextures: THREE.Texture[]
): void {
  const exitGlowMat = new THREE.MeshStandardMaterial({
    color: '#34d399',
    emissive: '#10b981',
    emissiveIntensity: 1.5,
  });
  const exitHeader = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 0.3), exitGlowMat);
  exitHeader.position.set(0, 2.85, D / 2 - 0.18);
  const exitSignTex = makeSignTexture('EXIT TO STREET', 'WALK THROUGH DOOR TO FLY OUTSIDE', '#052e16', '#34d399');
  disposableTextures.push(exitSignTex);
  const exitSign = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.65, 0.1),
    new THREE.MeshStandardMaterial({ map: exitSignTex, emissiveMap: exitSignTex, emissive: '#ffffff', emissiveIntensity: 0.6 })
  );
  exitSign.position.set(0, 3.35, D / 2 - 0.22);
  exitSign.rotation.y = Math.PI;
  group.add(exitHeader, exitSign);
}

function disposeGroup(group: THREE.Group, disposableTextures: THREE.Texture[]): void {
  disposableTextures.forEach((t) => t.dispose());
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry?.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else m.material?.dispose();
    }
  });
}

// ============================================================================
// 1. 2-FLOOR CORNER MARKET & BOTANICAL CAFÉ ('shop')
// ============================================================================
function buildShopInterior(
  textures: ProceduralTextureBundle,
  seed: number,
  customLabel?: string
): InteriorSceneHandle {
  const rand = seededRand(seed);
  const group = new THREE.Group();
  group.name = 'Interior_Shop_2Floor';
  const W = 18;
  const D = 16;
  const FH = 4.4;
  const totalH = FH * 2;
  const disposableTextures: THREE.Texture[] = [];
  const allBubbles: THREE.Mesh[] = [];
  const allFans: THREE.Group[] = [];

  const accentPalettes = ['#263445', '#3b2434', '#1d3b32', '#3f2e21', '#1e2f4d'];
  const accentHex = accentPalettes[Math.floor(rand() * accentPalettes.length)];
  const floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, roughness: 0.42, metalness: 0.08 });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#e7e0d3', roughness: 0.82, metalness: 0.04 });
  const accentWallMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.68, metalness: 0.12 });
  const metalMat = new THREE.MeshStandardMaterial({ map: textures.metal, roughness: 0.3, metalness: 0.82 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.26,
  });

  const floor1 = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor1.rotation.x = -Math.PI / 2;
  group.add(floor1);

  const f2Main = new THREE.Mesh(new THREE.BoxGeometry(W - 3.8, 0.24, D), floorMat);
  f2Main.position.set(-1.9, FH, 0);
  const f2NorthLanding = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 4.5), floorMat);
  f2NorthLanding.position.set(W / 2 - 1.9, FH, -D / 2 + 2.25);
  const f2SouthLanding = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 4.5), floorMat);
  f2SouthLanding.position.set(W / 2 - 1.9, FH, D / 2 - 2.25);
  group.add(f2Main, f2NorthLanding, f2SouthLanding);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.85 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = totalH;
  group.add(ceil);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.34), accentWallMat);
  backWall.position.set(0, totalH / 2, -D / 2);
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, totalH, D), wallMat);
  leftWall.position.set(-W / 2, totalH / 2, 0);
  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, totalH, D), wallMat);
  rightWall.position.set(W / 2, totalH / 2, 0);
  // Solid storefront facade with recessed sunlit framed window panes (NEVER transparent into empty sky!)
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.32), wallMat);
  frontWall.position.set(0, totalH / 2, D / 2);
  group.add(backWall, leftWall, rightWall, frontWall);

  // Warm backlit architectural display windows along the front wall + wood wainscoting trim
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: '#e8f1fa',
    emissive: '#dbeafe',
    emissiveIntensity: 0.42,
    roughness: 0.14,
    metalness: 0.18,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.72 });
  for (const wx of [-5.2, 5.2]) {
    for (const fy of [0, FH]) {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.3, 0.08), windowGlowMat);
      pane.position.set(wx, fy + 2.2, D / 2 - 0.18);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.16, 0.28), frameMat);
      sill.position.set(wx, fy + 1.0, D / 2 - 0.22);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.35, 0.14), frameMat);
      mullion.position.set(wx, fy + 2.2, D / 2 - 0.2);
      group.add(pane, sill, mullion);
    }
  }

  addExitDoorMarker(group, D, disposableTextures);
  addWalkableStaircase(group, 7.1, 3.4, -3.4, 0, FH, 2.7, floorMat, metalMat);

  const l1 = new THREE.PointLight('#ffebd2', 28, 28, 1.25);
  l1.position.set(0, 3.8, -1.5);
  const l2 = new THREE.PointLight('#e0f2fe', 28, 28, 1.25);
  l2.position.set(-1.5, FH + 3.6, 0);
  group.add(l1, l2);

  const titleText = (customLabel || 'METRO MARKET & CAFÉ').toUpperCase();
  const signTex = makeSignTexture(titleText, 'FLOOR 1: MARKET · FLOOR 2: BOTANICAL LOUNGE', '#0f172a', '#f59e0b');
  disposableTextures.push(signTex);
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 1.4, 0.14),
    new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: '#ffffff', emissiveIntensity: 0.55 })
  );
  signMesh.position.set(-0.5, 3.35, -D / 2 + 0.35);
  group.add(signMesh);

  const counterMat = new THREE.MeshStandardMaterial({ color: '#453224', roughness: 0.52 });
  const marbleTopMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, roughness: 0.24 });
  const counterBody = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.05, 1.15), counterMat);
  counterBody.position.set(-0.2, 0.525, -4.6);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.09, 1.3), marbleTopMat);
  counterTop.position.set(-0.2, 1.08, -4.6);
  const posScreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.34, 0.05),
    new THREE.MeshStandardMaterial({ color: '#0f172a', emissive: '#38bdf8', emissiveIntensity: 0.9 })
  );
  posScreen.position.set(-0.5, 1.46, -4.55);
  const espresso = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.65), metalMat);
  espresso.position.set(1.8, 1.42, -4.65);
  group.add(counterBody, counterTop, posScreen, espresso);

  const cashier = createAnimatedPerson({
    shirtColor: '#15803d',
    pantsColor: '#1e293b',
    skinColor: '#e0ac69',
    hairColor: '#1c1917',
    seated: false,
  });
  cashier.group.position.set(-0.45, 0, -5.85);
  group.add(cashier.group);

  const shelfMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.65 });
  const itemColors = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899', '#eab308'];
  const boxGeo = new THREE.BoxGeometry(0.28, 0.34, 0.24);
  const itemMats = itemColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));
  for (const ax of [-4.2, 1.4]) {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.0, 5.8), shelfMat);
    rack.position.set(ax, 1.0, 1.4);
    group.add(rack);
    for (let tier = 0; tier < 3; tier++) {
      for (let slot = 0; slot < 10; slot++) {
        const item = new THREE.Mesh(boxGeo, itemMats[(tier * 6 + slot + seed) % itemMats.length]);
        item.position.set(ax + (slot % 2 === 0 ? 0.34 : -0.34), 0.62 + tier * 0.56, -1.0 + slot * 0.52);
        group.add(item);
      }
    }
  }

  const shopper = createAnimatedPerson({
    shirtColor: '#2563eb',
    pantsColor: '#334155',
    skinColor: '#f1c27d',
    hairColor: '#451a03',
    seated: false,
  });
  shopper.group.position.set(-2.1, 0, 1.8);
  shopper.group.rotation.y = -Math.PI * 0.45;
  group.add(shopper.group);

  const impatientCustomer = createAnimatedPerson({
    shirtColor: '#dc2626',
    pantsColor: '#111827',
    skinColor: '#c68642',
    hairColor: '#09090b',
    seated: false,
  });
  impatientCustomer.group.position.set(-0.4, 0, -3.1);
  impatientCustomer.group.rotation.y = Math.PI;
  group.add(impatientCustomer.group);

  for (const [px, pz] of [[-7.6, 6.2], [4.2, 6.2], [-7.6, -6.2]]) {
    const plant = createDetailedIndoorPlant(textures, 1.15);
    plant.position.set(px, 0, pz);
    group.add(plant);
  }

  // Floor 2 Botanical Lounge + Water Cooling
  const f2SignTex = makeSignTexture('BOTANICAL LOUNGE · FL 2', 'HYDRO-COOLING CLIMATE & LIVING PLANTS', '#062c2b', '#2dd4bf');
  disposableTextures.push(f2SignTex);
  const f2Sign = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 1.2, 0.12),
    new THREE.MeshStandardMaterial({ map: f2SignTex, emissiveMap: f2SignTex, emissive: '#ffffff', emissiveIntensity: 0.5 })
  );
  f2Sign.position.set(-2.0, FH + 3.2, -D / 2 + 0.35);
  group.add(f2Sign);

  const guardRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 7.2), glassMat);
  guardRail.position.set(5.2, FH + 0.65, 0);
  group.add(guardRail);

  const cooler = createWaterCoolingUnit(textures);
  cooler.group.position.set(-6.4, FH + 0.12, -5.2);
  cooler.group.rotation.y = Math.PI * 0.25;
  group.add(cooler.group);
  allBubbles.push(...cooler.bubbles);
  allFans.push(...cooler.fans);

  for (const [px, pz, sc] of [[-7.4, 4.8, 1.35], [-4.2, 5.2, 1.1], [-1.2, -5.8, 1.4], [2.4, -5.8, 1.2], [2.8, 5.4, 1.25]]) {
    const p = createDetailedIndoorPlant(textures, sc, '#b45309');
    p.position.set(px, FH + 0.12, pz);
    group.add(p);
  }

  const loungeGuest = createAnimatedPerson({
    shirtColor: '#0d9488',
    pantsColor: '#1e293b',
    skinColor: '#ffdbac',
    hairColor: '#78350f',
    seated: false,
  });
  loungeGuest.group.position.set(-1.5, FH + 0.12, 1.2);
  group.add(loungeGuest.group);

  const update = (elapsed: number) => {
    cashier.head.rotation.y = Math.sin(elapsed * 1.1) * 0.28;
    cashier.rightArm.rotation.x = -0.65 + Math.sin(elapsed * 2.6) * 0.25;
    shopper.head.rotation.y = Math.sin(elapsed * 0.7 + 1.2) * 0.35;
    impatientCustomer.rightArm.rotation.x = -1.2 + Math.sin(elapsed * 5.2) * 0.42;
    impatientCustomer.head.rotation.y = Math.sin(elapsed * 3.4) * 0.22;
    loungeGuest.head.rotation.y = Math.sin(elapsed * 0.9) * 0.35;

    for (const b of allBubbles) {
      const ph = (b.userData.phase as number) || 0;
      const t = (elapsed * 0.65 + ph) % 1.0;
      b.position.y = 0.5 + t * 1.9;
      b.position.x = (b.userData.baseX as number) + Math.sin(elapsed * 4 + ph) * 0.03;
    }
    for (const f of allFans) f.rotation.z = elapsed * 10.5;
  };

  const getFloorHeightAt = (x: number, z: number, currentFloorY: number): number => {
    if (x >= 5.2 && z >= -3.8 && z <= 3.8) {
      const t = THREE.MathUtils.clamp((3.4 - z) / 6.8, 0, 1);
      return t * FH;
    }
    return currentFloorY > FH * 0.5 ? FH + 0.12 : 0;
  };

  return {
    type: 'shop',
    group,
    spawnPos: new THREE.Vector3(0, 1.68, 5.1),
    spawnYaw: 0,
    bounds: { minX: -W / 2 + 1.0, maxX: W / 2 - 1.0, minZ: -D / 2 + 1.0, maxZ: D / 2 - 0.6 },
    floorHeights: [0, FH + 0.12],
    floorLabels: ['Floor 1 · Market & Cashier', 'Floor 2 · Botanical Lounge & Water Cooling'],
    getFloorHeightAt,
    getFloorIndex: (y) => (y >= FH * 0.65 ? 2 : 1),
    isAtExitDoor: (pos) => pos.y < 2.8 && Math.abs(pos.x) < 2.1 && pos.z > D / 2 - 1.45,
    update,
    dispose: () => disposeGroup(group, disposableTextures),
  };
}

// ============================================================================
// 2. 3-FLOOR SKYSCRAPER OFFICE TOWER ('office')
// ============================================================================
function buildOfficeInterior(
  textures: ProceduralTextureBundle,
  seed: number,
  customLabel?: string
): InteriorSceneHandle {
  const group = new THREE.Group();
  group.name = 'Interior_Office_3Floor';
  const W = 24;
  const D = 20;
  const FH = 4.4;
  const totalH = FH * 3;
  const disposableTextures: THREE.Texture[] = [];
  const allBubbles: THREE.Mesh[] = [];
  const allFans: THREE.Group[] = [];

  const carpetMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, roughness: 0.88, metalness: 0.04 });
  const lobbyTileMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, roughness: 0.28, metalness: 0.12 });
  const metalMat = new THREE.MeshStandardMaterial({ map: textures.metal, roughness: 0.28, metalness: 0.85 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.22,
  });
  const coreWallMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.15 });

  const f1 = new THREE.Mesh(new THREE.PlaneGeometry(W, D), lobbyTileMat);
  f1.rotation.x = -Math.PI / 2;
  group.add(f1);

  for (const fy of [FH, FH * 2]) {
    const slabMat = fy === FH ? carpetMat : lobbyTileMat;
    const mainSlab = new THREE.Mesh(new THREE.BoxGeometry(W - 4.2, 0.26, D), slabMat);
    mainSlab.position.set(-2.1, fy, 0);
    const northL = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.26, 5.8), slabMat);
    northL.position.set(W / 2 - 2.1, fy, -D / 2 + 2.9);
    const southL = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.26, 5.8), slabMat);
    southL.position.set(W / 2 - 2.1, fy, D / 2 - 2.9);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 8.4), glassMat);
    rail.position.set(W / 2 - 4.2, fy + 0.68, 0);
    group.add(mainSlab, northL, southL, rail);
  }

  // Architectural coffered acoustic ceiling with recessed LED troffer light panels (ZERO sky void!)
  const ceilMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.78 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = totalH;
  group.add(ceil);

  // Solid architectural perimeter walls with illuminated high-rise curtain-wall window bays (ZERO empty void!)
  const curtainBackingMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    emissive: '#bfdbfe',
    emissiveIntensity: 0.36,
    roughness: 0.18,
    metalness: 0.28,
  });
  const wallSolidMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.74, metalness: 0.06 });
  const coreWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.36), coreWallMat);
  coreWall.position.set(0, totalH / 2, D / 2);
  const northWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.34), wallSolidMat);
  northWall.position.set(0, totalH / 2, -D / 2);
  const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, totalH, D), wallSolidMat);
  westWall.position.set(-W / 2, totalH / 2, 0);
  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, totalH, D), wallSolidMat);
  eastWall.position.set(W / 2, totalH / 2, 0);
  group.add(coreWall, northWall, westWall, eastWall);

  // Panoramic framed backlit skyscraper window bays across North & West facades
  for (let fi = 0; fi < 3; fi++) {
    const wy = fi * FH + 2.35;
    const northWindow = new THREE.Mesh(new THREE.BoxGeometry(W - 1.6, 2.8, 0.08), curtainBackingMat);
    northWindow.position.set(0, wy, -D / 2 + 0.2);
    const westWindow = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, D - 2.2), curtainBackingMat);
    westWindow.position.set(-W / 2 + 0.2, wy, 0);
    group.add(northWindow, westWindow);
  }

  for (let x = -W / 2; x <= W / 2; x += 4) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.24, totalH, 0.32), metalMat);
    col.position.set(x, totalH / 2, -D / 2 + 0.22);
    group.add(col);
  }

  addWalkableStaircase(group, 9.9, 4.0, -4.0, 0, FH, 3.0, metalMat, metalMat);
  addWalkableStaircase(group, 9.9, -4.0, 4.0, FH + 0.12, FH, 3.0, metalMat, metalMat);

  for (let fi = 0; fi < 3; fi++) {
    const pt = new THREE.PointLight(fi === 2 ? '#cffafe' : '#f8fafc', 30, 32, 1.25);
    pt.position.set(-1.5, fi * FH + 3.6, 0);
    group.add(pt);
  }

  const titleText = (customLabel || 'SKYLINE TOWER · ATRIUM').toUpperCase();
  const lobbySignTex = makeSignTexture(titleText, 'FL 1: LOBBY · FL 2: OFFICE · FL 3: WATER COOLING', '#0f172a', '#38bdf8');
  disposableTextures.push(lobbySignTex);
  const lobbySign = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 1.45, 0.12),
    new THREE.MeshStandardMaterial({ map: lobbySignTex, emissiveMap: lobbySignTex, emissive: '#ffffff', emissiveIntensity: 0.5 })
  );
  lobbySign.position.set(-1.5, 3.1, -6.2);
  group.add(lobbySign);

  addExitDoorMarker(group, D, disposableTextures);

  const recepDesk = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.08, 1.2), metalMat);
  recepDesk.position.set(-1.5, 0.54, -2.6);
  group.add(recepDesk);
  const receptionist = createAnimatedPerson({
    shirtColor: '#0284c7',
    pantsColor: '#0f172a',
    skinColor: '#f1c27d',
    hairColor: '#1c1917',
    seated: false,
  });
  receptionist.group.position.set(-1.5, 0, -3.7);
  group.add(receptionist.group);

  const mossWall = new THREE.Mesh(
    new THREE.BoxGeometry(0.35, 3.4, 8.6),
    new THREE.MeshStandardMaterial({ map: textures.grass, color: '#2e7d32', roughness: 0.9 })
  );
  mossWall.position.set(-W / 2 + 0.35, 1.9, -1.0);
  group.add(mossWall);
  for (const [px, pz] of [[-8.5, 6.4], [-8.5, -6.8], [5.2, -6.8], [5.2, 6.4]]) {
    const p = createDetailedIndoorPlant(textures, 1.45, '#e2e8f0');
    p.position.set(px, 0, pz);
    group.add(p);
  }

  // Floor 2: 8 Desks + Seated Staff
  const deskTopMat = new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.38 });
  const chairMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.72 });
  const monitorBezelMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4, metalness: 0.5 });
  const screenColors = ['#38bdf8', '#22d3ee', '#a78bfa', '#34d399', '#fbbf24'];
  const workers: Array<{ head: THREE.Object3D; leftArm: THREE.Object3D; rightArm: THREE.Object3D; phase: number }> = [];
  const outfits = [
    { shirt: '#2563eb', pants: '#1e293b', skin: '#f1c27d', hair: '#1c1917' },
    { shirt: '#e11d48', pants: '#334155', skin: '#c68642', hair: '#09090b' },
    { shirt: '#0d9488', pants: '#1f2937', skin: '#ffdbac', hair: '#78350f' },
    { shirt: '#6366f1', pants: '#0f172a', skin: '#8d5524', hair: '#18181b' },
    { shirt: '#f8fafc', pants: '#1e293b', skin: '#e0ac69', hair: '#451a03' },
    { shirt: '#ea580c', pants: '#334155', skin: '#f1c27d', hair: '#1e293b' },
  ];

  const deskCoords = [
    { x: -7.8, z: -5.4 }, { x: -3.2, z: -5.4 }, { x: 1.6, z: -5.4 },
    { x: -7.8, z: 0.2 }, { x: -3.2, z: 0.2 }, { x: 1.6, z: 0.2 },
    { x: -7.8, z: 5.4 }, { x: -3.2, z: 5.4 },
  ];

  const f2BaseY = FH + 0.13;
  deskCoords.forEach((dc, idx) => {
    const st = new THREE.Group();
    st.position.set(dc.x, f2BaseY, dc.z);
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.05), deskTopMat);
    top.position.y = 0.76;
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.92), metalMat);
    legL.position.set(-0.96, 0.38, 0);
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.92), metalMat);
    legR.position.set(0.96, 0.38, 0);
    st.add(top, legL, legR);

    const screenMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      emissive: screenColors[(idx + seed) % screenColors.length],
      emissiveIntensity: 0.78,
    });
    for (const mx of [-0.36, 0.36]) {
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.38, 0.04), monitorBezelMat);
      bezel.position.set(mx, 1.12, -0.22);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.32), screenMat);
      scr.position.set(mx, 1.12, -0.195);
      st.add(bezel, scr);
    }

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.09, 0.52), chairMat);
    seat.position.set(0, 0.46, 0.76);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.62, 0.08), chairMat);
    back.position.set(0, 0.82, 0.98);
    st.add(seat, back);

    const o = outfits[(idx + seed) % outfits.length];
    const p = createAnimatedPerson({
      shirtColor: o.shirt,
      pantsColor: o.pants,
      skinColor: o.skin,
      hairColor: o.hair,
      seated: true,
    });
    p.group.position.set(0, 0, 0.72);
    p.group.rotation.y = Math.PI;
    st.add(p.group);
    workers.push({ head: p.head, leftArm: p.leftArm, rightArm: p.rightArm, phase: idx * 1.2 });
    group.add(st);
  });

  for (const [px, pz] of [[-10.4, -8.0], [5.8, -8.0], [5.4, 7.2]]) {
    const p = createDetailedIndoorPlant(textures, 1.25);
    p.position.set(px, f2BaseY, pz);
    group.add(p);
  }

  // Floor 3: Water-Cooling Server Lab
  const f3BaseY = FH * 2 + 0.13;
  const f3SignTex = makeSignTexture('HYDRO-COOLING LAB · FL 3', 'LIQUID CHILLERS · SERVER CORES · BOTANICAL GARDEN', '#082f49', '#38bdf8');
  disposableTextures.push(f3SignTex);
  const f3Sign = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 1.35, 0.12),
    new THREE.MeshStandardMaterial({ map: f3SignTex, emissiveMap: f3SignTex, emissive: '#ffffff', emissiveIntensity: 0.6 })
  );
  f3Sign.position.set(-2.0, f3BaseY + 3.2, D / 2 - 0.3);
  f3Sign.rotation.y = Math.PI;
  group.add(f3Sign);

  const pipeMat = new THREE.MeshStandardMaterial({
    color: '#0ea5e9',
    emissive: '#0284c7',
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.65,
  });
  for (const [wx, wz] of [[-8.0, -5.8], [-3.2, -5.8], [1.6, -5.8], [-8.0, 2.2]]) {
    const unit = createWaterCoolingUnit(textures);
    unit.group.position.set(wx, f3BaseY, wz);
    group.add(unit.group);
    allBubbles.push(...unit.bubbles);
    allFans.push(...unit.fans);
  }

  const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 14, 12), pipeMat);
  mainPipe.rotation.z = Math.PI / 2;
  mainPipe.position.set(-3.2, f3BaseY + 3.15, -6.2);
  const crossPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 10, 12), pipeMat);
  crossPipe.rotation.x = Math.PI / 2;
  crossPipe.position.set(-8.0, f3BaseY + 3.15, -1.8);
  group.add(mainPipe, crossPipe);

  const rackMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.78 });
  const rackGlowMat = new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#06b6d4', emissiveIntensity: 1.6 });
  for (const rx of [-3.2, 0.4, 3.8]) {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.55, 1.1), rackMat);
    rack.position.set(rx, f3BaseY + 1.28, 2.2);
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 0.06), rackGlowMat);
    ledBar.position.set(rx, f3BaseY + 1.3, 2.77);
    group.add(rack, ledBar);
  }

  const tech = createAnimatedPerson({
    shirtColor: '#f59e0b',
    pantsColor: '#1e293b',
    skinColor: '#e0ac69',
    hairColor: '#1c1917',
    seated: false,
  });
  tech.group.position.set(-5.2, f3BaseY, -3.5);
  tech.group.rotation.y = Math.PI * 0.8;
  group.add(tech.group);

  for (const [px, pz] of [[-10.2, 7.0], [-5.2, 7.0], [5.0, -7.2], [5.0, 6.8]]) {
    const p = createDetailedIndoorPlant(textures, 1.5, '#cbd5e1');
    p.position.set(px, f3BaseY, pz);
    group.add(p);
  }

  const update = (elapsed: number) => {
    receptionist.head.rotation.y = Math.sin(elapsed * 0.9) * 0.32;
    receptionist.rightArm.rotation.x = -0.45 + Math.sin(elapsed * 1.8) * 0.16;
    tech.head.rotation.y = Math.sin(elapsed * 1.2) * 0.4;
    tech.rightArm.rotation.x = -0.8 + Math.sin(elapsed * 2.4) * 0.22;

    for (const w of workers) {
      w.head.rotation.y = Math.sin(elapsed * 0.9 + w.phase) * 0.28;
      w.leftArm.rotation.x = -1.08 + Math.sin(elapsed * 9.0 + w.phase) * 0.06;
      w.rightArm.rotation.x = -1.08 + Math.cos(elapsed * 9.5 + w.phase) * 0.06;
    }
    for (const b of allBubbles) {
      const ph = (b.userData.phase as number) || 0;
      const t = (elapsed * 0.72 + ph) % 1.0;
      b.position.y = 0.5 + t * 1.9;
      b.position.x = (b.userData.baseX as number) + Math.sin(elapsed * 4.5 + ph) * 0.03;
    }
    for (const f of allFans) f.rotation.z = elapsed * 12.0;
  };

  const getFloorHeightAt = (x: number, z: number, currentFloorY: number): number => {
    if (x >= 7.8 && z >= -4.2 && z <= 4.2) {
      if (currentFloorY < FH * 0.72 || (currentFloorY <= FH + 0.5 && z > 0.2)) {
        const t = THREE.MathUtils.clamp((4.0 - z) / 8.0, 0, 1);
        return t * (FH + 0.13);
      }
      const t = THREE.MathUtils.clamp((z + 4.0) / 8.0, 0, 1);
      return FH + 0.13 + t * FH;
    }
    if (currentFloorY >= FH * 1.55) return f3BaseY;
    if (currentFloorY >= FH * 0.55) return f2BaseY;
    return 0;
  };

  return {
    type: 'office',
    group,
    spawnPos: new THREE.Vector3(0, 1.68, 6.2),
    spawnYaw: 0,
    bounds: { minX: -W / 2 + 1.0, maxX: W / 2 - 1.0, minZ: -D / 2 + 1.0, maxZ: D / 2 - 0.65 },
    floorHeights: [0, f2BaseY, f3BaseY],
    floorLabels: [
      'Floor 1 · Grand Atrium & Living Plant Wall',
      'Floor 2 · Engineering Office & Staff at Desks',
      'Floor 3 · Water-Cooling Lab & Botanical Skylight',
    ],
    getFloorHeightAt,
    getFloorIndex: (y) => (y >= FH * 1.55 ? 3 : y >= FH * 0.55 ? 2 : 1),
    isAtExitDoor: (pos) => pos.y < 2.8 && Math.abs(pos.x) < 2.4 && pos.z > D / 2 - 1.5,
    update,
    dispose: () => disposeGroup(group, disposableTextures),
  };
}

// ============================================================================
// 3. PROCEDURAL SEEDED 2-FLOOR ARCHITECTURAL INTERIORS (ALL 11 OTHER ARCHETYPES!)
//    house | apartment | chalet | penthouse | cafe | museum | library |
//    temple | observatory | barn | pyramid
// ============================================================================
function buildProceduralArchetypeInterior(
  type: Exclude<InteriorArchetype, 'shop' | 'office'>,
  textures: ProceduralTextureBundle,
  seed: number,
  customLabel?: string
): InteriorSceneHandle {
  const rand = seededRand(seed * 73 + type.length * 19);
  const group = new THREE.Group();
  group.name = `Interior_${type}_${seed}`;

  const isGrand =
    type === 'museum' || type === 'temple' || type === 'library' || type === 'observatory' || type === 'pyramid';
  const W = isGrand ? 22 : 17;
  const D = isGrand ? 19 : 15;
  const FH = isGrand ? 4.8 : 4.2;
  const totalH = FH * 2;
  const disposableTextures: THREE.Texture[] = [];
  const animatedPeople: Array<{ head: THREE.Object3D; leftArm: THREE.Object3D; rightArm: THREE.Object3D; phase: number; role: 'wave' | 'talk' | 'read' }> = [];
  const flickeringLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  const rotatingMeshes: Array<{ obj: THREE.Object3D; speed: number }> = [];
  const allBubbles: THREE.Mesh[] = [];
  const allFans: THREE.Group[] = [];

  // Archetype Material & Color Themes
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, roughness: 0.48, metalness: 0.05 });
  const tileMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, roughness: 0.3, metalness: 0.1 });
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#d8d0c4', roughness: 0.82 });
  const sandStoneMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#d8bc8a', roughness: 0.88 });
  const brickMat = new THREE.MeshStandardMaterial({ map: textures.brick, roughness: 0.82 });
  const metalMat = new THREE.MeshStandardMaterial({ map: textures.metal, roughness: 0.3, metalness: 0.82 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.24, metalness: 0.88 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#452c1e', roughness: 0.62 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.08,
    metalness: 0.18,
    transparent: true,
    opacity: 0.24,
  });

  const wallColorByType: Record<Exclude<InteriorArchetype, 'shop' | 'office'>, string> = {
    house: ['#f2ebe1', '#e8e4dc', '#ebe5d8', '#e5e7eb'][Math.floor(rand() * 4)],
    apartment: ['#e2e8f0', '#dcd6cc', '#d4d4d8', '#e7e5e4'][Math.floor(rand() * 4)],
    chalet: '#7c5233',
    penthouse: '#1e293b',
    cafe: '#efe5d6',
    museum: '#f1ede6',
    library: '#3b261a',
    temple: '#dfd6c5',
    observatory: '#17253a',
    barn: '#6d4528',
    pyramid: '#c9a66b',
  };

  const floorMat =
    type === 'pyramid'
      ? sandStoneMat
      : type === 'temple' || type === 'museum' || type === 'penthouse' || type === 'observatory'
        ? tileMat
        : type === 'barn'
          ? new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#9c7852', roughness: 0.82 })
          : woodMat;

  const wallMat =
    type === 'pyramid'
      ? sandStoneMat
      : type === 'apartment' && rand() > 0.45
        ? brickMat
        : new THREE.MeshStandardMaterial({ color: wallColorByType[type], roughness: 0.78 });

  const accentColor =
    type === 'pyramid'
      ? '#eab308'
      : type === 'temple'
        ? '#f59e0b'
        : type === 'observatory' || type === 'penthouse'
          ? '#38bdf8'
          : type === 'cafe' || type === 'chalet' || type === 'barn'
            ? '#fb923c'
            : '#34d399';

  // --- SHELL: FLOOR 1, FLOOR 2 MEZZANINE, WALLS & CEILING ---
  const floor1 = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor1.rotation.x = -Math.PI / 2;
  group.add(floor1);

  const stairWidth = 2.8;
  const stairZoneW = 3.8;
  const f2Main = new THREE.Mesh(new THREE.BoxGeometry(W - stairZoneW, 0.24, D), floorMat);
  f2Main.position.set(-stairZoneW * 0.5, FH, 0);
  const landingD = (D - 7.0) * 0.5;
  const f2North = new THREE.Mesh(new THREE.BoxGeometry(stairZoneW, 0.24, landingD), floorMat);
  f2North.position.set(W / 2 - stairZoneW * 0.5, FH, -D / 2 + landingD * 0.5);
  const f2South = new THREE.Mesh(new THREE.BoxGeometry(stairZoneW, 0.24, landingD), floorMat);
  f2South.position.set(W / 2 - stairZoneW * 0.5, FH, D / 2 - landingD * 0.5);
  group.add(f2Main, f2North, f2South);

  // Guardrail along Floor 2 stairwell edge (anchored to slab with posts!)
  const railX = W / 2 - stairZoneW;
  const guardBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 7.2), darkWoodMat);
  guardBar.position.set(railX, FH + 1.05, 0);
  const guardGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 7.0), glassMat);
  guardGlass.position.set(railX, FH + 0.58, 0);
  group.add(guardBar, guardGlass);
  for (const gz of [-3.5, -1.75, 0, 1.75, 3.5]) {
    const gp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.02, 0.08), darkWoodMat);
    gp.position.set(railX, FH + 0.58, gz);
    group.add(gp);
  }

  // Solid architectural ceiling with warm cove/skylight recess (ZERO empty void!)
  const ceilMat = new THREE.MeshStandardMaterial({
    color:
      type === 'pyramid'
        ? '#9e7e4b'
        : type === 'chalet' || type === 'barn'
          ? '#4a311e'
          : type === 'observatory' || type === 'penthouse'
            ? '#17253a'
            : '#263042',
    roughness: 0.84,
  });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = totalH;
  group.add(ceil);

  // Solid architectural perimeter walls (ZERO transparent sky/void bleed-through!)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.36), wallMat);
  backWall.position.set(0, totalH / 2, -D / 2);
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, totalH, D), wallMat);
  leftWall.position.set(-W / 2, totalH / 2, 0);
  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, totalH, D), wallMat);
  rightWall.position.set(W / 2, totalH / 2, 0);
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.36), wallMat);
  frontWall.position.set(0, totalH / 2, D / 2);
  group.add(backWall, leftWall, rightWall, frontWall);

  // Add recessed framed architectural windows with mullions, sills & side drapes for bright real-life interiors!
  if (type !== 'pyramid' && type !== 'barn') {
    const dayViewMat = new THREE.MeshStandardMaterial({
      color: type === 'observatory' ? '#1e3a5f' : '#e0f2fe',
      emissive: type === 'observatory' ? '#38bdf8' : '#fef3c7',
      emissiveIntensity: type === 'observatory' ? 0.35 : 0.42,
      roughness: 0.14,
      metalness: 0.2,
    });
    const drapeColors = ['#475569', '#7c2d12', '#1e3a5f', '#3f6212', '#581c87', '#78350f'];
    const drapeMat = new THREE.MeshStandardMaterial({
      color: drapeColors[Math.floor(rand() * drapeColors.length)],
      roughness: 0.9,
    });
    const addFramedWindow = (wx: number, wy: number, wz: number, width: number, rotY: number) => {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, wz);
      wg.rotation.y = rotY;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(width, 2.25, 0.08), dayViewMat);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.32, 0.14, 0.28), darkWoodMat);
      sill.position.y = -1.16;
      const header = new THREE.Mesh(new THREE.BoxGeometry(width + 0.32, 0.14, 0.24), darkWoodMat);
      header.position.y = 1.16;
      const mulV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.25, 0.14), darkWoodMat);
      const mulH = new THREE.Mesh(new THREE.BoxGeometry(width, 0.09, 0.14), darkWoodMat);
      const drapeL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.55, 0.18), drapeMat);
      drapeL.position.set(-width * 0.5 - 0.12, 0, 0.08);
      const drapeR = drapeL.clone();
      drapeR.position.x = width * 0.5 + 0.12;
      wg.add(pane, sill, header, mulV, mulH, drapeL, drapeR);
      group.add(wg);
    };
    for (const fy of [0, FH]) {
      addFramedWindow(-W * 0.24, fy + 2.2, -D / 2 + 0.22, 3.8, 0);
      addFramedWindow(W * 0.24, fy + 2.2, -D / 2 + 0.22, 3.8, 0);
      addFramedWindow(-W / 2 + 0.22, fy + 2.2, -D * 0.2, 3.6, Math.PI / 2);
      addFramedWindow(-W / 2 + 0.22, fy + 2.2, D * 0.2, 3.6, Math.PI / 2);
    }
  }

  // Solid grounded walkable staircase on East wall
  const stairX = W / 2 - stairZoneW * 0.5;
  addWalkableStaircase(
    group,
    stairX,
    3.4,
    -3.4,
    0,
    FH,
    stairWidth,
    type === 'pyramid' || type === 'temple' ? stoneMat : floorMat,
    type === 'observatory' || type === 'penthouse' ? metalMat : darkWoodMat
  );

  // Warm ambient + floor lighting
  const lightColor =
    type === 'pyramid' || type === 'chalet' || type === 'barn'
      ? '#ffcf86'
      : type === 'observatory'
        ? '#bae6fd'
        : '#fff4e0';
  const l1 = new THREE.PointLight(lightColor, 30, 30, 1.2);
  l1.position.set(-1.2, 3.6, -1.0);
  const l2 = new THREE.PointLight(lightColor, 28, 30, 1.2);
  l2.position.set(-1.5, FH + 3.6, 0);
  group.add(l1, l2);

  addExitDoorMarker(group, D, disposableTextures);

  // Header signage
  const defaultTitles: Record<Exclude<InteriorArchetype, 'shop' | 'office'>, [string, string, string]> = {
    house: ['RESIDENTIAL TOWNHOUSE', 'FLOOR 1: LIVING & KITCHEN · FLOOR 2: BEDROOM SUITE', 'Floor 1 · Living Room & Kitchen'],
    apartment: ['METROPOLITAN LOFT', 'FLOOR 1: LOUNGE & STUDY · FLOOR 2: UPPER LOFT', 'Floor 1 · Living Loft & Kitchenette'],
    chalet: ['ALPINE TIMBER CHALET', 'FLOOR 1: HEARTH & LOUNGE · FLOOR 2: MOUNTAIN LOFT', 'Floor 1 · Fireplace Hearth & Lounge'],
    penthouse: ['SKYLINE PENTHOUSE', 'FLOOR 1: GRAND LOUNGE · FLOOR 2: SKY TERRACE', 'Floor 1 · Panoramic Lounge & Piano'],
    cafe: ['ARTISAN ROASTERY CAFÉ', 'FLOOR 1: ESPRESSO BAR · FLOOR 2: READING LOUNGE', 'Floor 1 · Espresso Bar & Bakery'],
    museum: ['NATIONAL ART MUSEUM', 'FLOOR 1: SCULPTURE HALL · FLOOR 2: FINE ART GALLERY', 'Floor 1 · Grand Sculpture Hall'],
    library: ['GRAND CITY LIBRARY', 'FLOOR 1: READING HALL · FLOOR 2: ARCHIVE GALLERY', 'Floor 1 · Grand Reading Hall'],
    temple: ['ANCIENT SANCTUARY', 'FLOOR 1: COLONNADE ALTAR · FLOOR 2: UPPER GALLERY', 'Floor 1 · Colonnade & Sanctuary'],
    observatory: ['SKYLINE OBSERVATORY', 'FLOOR 1: CELESTIAL HALL · FLOOR 2: VIEWING DECK', 'Floor 1 · Telescope & Orrery Hall'],
    barn: ['COUNTRYSIDE TIMBER BARN', 'FLOOR 1: STALLS & HAY · FLOOR 2: TIMBER HAYLOFT', 'Floor 1 · Timber Stalls & Hay'],
    pyramid: ['PHARAOH TOMB CHAMBER', 'FLOOR 1: BURIAL HALL · FLOOR 2: KING GALLERY', 'Floor 1 · Hieroglyphic Burial Hall'],
  };

  const titleMeta = defaultTitles[type];
  const signTex = makeSignTexture(
    (customLabel || titleMeta[0]).toUpperCase(),
    titleMeta[1],
    type === 'pyramid' ? '#291c0d' : '#0f172a',
    accentColor
  );
  disposableTextures.push(signTex);
  const signMesh = new THREE.Mesh(
    new THREE.BoxGeometry(6.4, 1.32, 0.12),
    new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: '#ffffff', emissiveIntensity: 0.52 })
  );
  signMesh.position.set(-1.4, 3.25, -D / 2 + 0.32);
  group.add(signMesh);

  const f2Y = FH + 0.12;
  const skinTones = ['#f5cba7', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  const hairTones = ['#1c1917', '#451a03', '#78350f', '#b4833e', '#64748b'];
  const shirtTones = ['#2563eb', '#0f766e', '#b91c1c', '#d97706', '#6366f1', '#1e293b', '#be123c'];

  const spawnNpc = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    seated: boolean,
    role: 'wave' | 'talk' | 'read',
    shirtOverride?: string
  ) => {
    const p = createAnimatedPerson({
      shirtColor: shirtOverride || shirtTones[Math.floor(rand() * shirtTones.length)],
      pantsColor: '#1e293b',
      skinColor: skinTones[Math.floor(rand() * skinTones.length)],
      hairColor: hairTones[Math.floor(rand() * hairTones.length)],
      seated,
    });
    p.group.position.set(x, y, z);
    p.group.rotation.y = rotY;
    group.add(p.group);
    animatedPeople.push({ head: p.head, leftArm: p.leftArm, rightArm: p.rightArm, phase: rand() * 6, role });
  };

  // --- ARCHETYPE-SPECIFIC FURNISHING & ARCHITECTURAL DETAIL ---
  if (type === 'house' || type === 'apartment' || type === 'chalet' || type === 'penthouse') {
    const sofaColor =
      type === 'penthouse'
        ? '#f8fafc'
        : type === 'chalet'
          ? '#7c2d12'
          : ['#334155', '#1d4ed8', '#0f766e', '#78350f'][Math.floor(rand() * 4)];
    const sofaMat = new THREE.MeshStandardMaterial({ color: sofaColor, roughness: 0.78 });
    const rugMat = new THREE.MeshStandardMaterial({
      color: type === 'chalet' ? '#991b1b' : type === 'penthouse' ? '#cbd5e1' : '#475569',
      roughness: 0.92,
    });

    // Living room rug, plush L-sofa & coffee table
    const rug = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.03, 4.4), rugMat);
    rug.position.set(-3.2, 0.015, -0.4);
    group.add(rug);

    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.52, 1.1), sofaMat);
    sofaBase.position.set(-3.2, 0.26, -2.0);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.65, 0.28), sofaMat);
    sofaBack.position.set(-3.2, 0.72, -2.42);
    const sofaArmL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, 1.1), sofaMat);
    sofaArmL.position.set(-5.0, 0.44, -2.0);
    const sofaArmR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, 1.1), sofaMat);
    sofaArmR.position.set(-1.4, 0.44, -2.0);
    const coffeeTbl = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.05), darkWoodMat);
    coffeeTbl.position.set(-3.2, 0.45, -0.4);
    group.add(sofaBase, sofaBack, sofaArmL, sofaArmR, coffeeTbl);

    // Kitchen island / bar counter on right-rear
    const island = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.98, 1.25), darkWoodMat);
    island.position.set(1.6, 0.49, -4.4);
    const islandTop = new THREE.Mesh(new THREE.BoxGeometry(3.75, 0.08, 1.38), tileMat);
    islandTop.position.set(1.6, 1.02, -4.4);
    group.add(island, islandTop);

    // Stone fireplace hearth for chalet/house OR Grand Piano / Water-Cooling Bar for penthouse
    if (type === 'chalet' || type === 'house') {
      const hearth = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.8, 0.9), stoneMat);
      hearth.position.set(-W / 2 + 0.65, 1.9, -0.4);
      const fireGlow = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.72, 7),
        new THREE.MeshBasicMaterial({ color: '#f97316' })
      );
      fireGlow.position.set(-W / 2 + 1.02, 0.55, -0.4);
      const fireLight = new THREE.PointLight('#fb923c', 14, 12, 1.5);
      fireLight.position.set(-W / 2 + 1.3, 0.85, -0.4);
      group.add(hearth, fireGlow, fireLight);
      flickeringLights.push({ light: fireLight, baseIntensity: 14, phase: 0.7 });
    } else if (type === 'penthouse') {
      const cooler = createWaterCoolingUnit(textures);
      cooler.group.position.set(-6.0, 0, -4.8);
      group.add(cooler.group);
      allBubbles.push(...cooler.bubbles);
      allFans.push(...cooler.fans);
    }

    // Framed wall art
    const artTex = makeArtworkTexture(seed + 11, 'painting');
    disposableTextures.push(artTex);
    const artFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.5, 2.2), darkWoodMat);
    artFrame.position.set(-W / 2 + 0.24, 2.2, 2.8);
    const artCanvas = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.32), new THREE.MeshStandardMaterial({ map: artTex }));
    artCanvas.rotation.y = Math.PI / 2;
    artCanvas.position.set(-W / 2 + 0.3, 2.2, 2.8);
    group.add(artFrame, artCanvas);

    // Floor 2: Master Bedroom Suite (Bed + pillows + nightstand lamps + bookshelf + plants)
    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.42, 3.2), darkWoodMat);
    bedFrame.position.set(-4.2, f2Y + 0.21, -2.6);
    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.28, 3.0),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.85 })
    );
    mattress.position.set(-4.2, f2Y + 0.54, -2.6);
    const duvet = new THREE.Mesh(new THREE.BoxGeometry(2.66, 0.16, 2.1), sofaMat);
    duvet.position.set(-4.2, f2Y + 0.65, -2.1);
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.35, 0.18), darkWoodMat);
    headboard.position.set(-4.2, f2Y + 0.72, -4.2);
    group.add(bedFrame, mattress, duvet, headboard);

    // Study desk upstairs
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.95), darkWoodMat);
    desk.position.set(1.2, f2Y + 0.76, -3.6);
    group.add(desk);

    // Indoor plants + Residents
    for (const [px, py, pz] of [[-6.8, 0, 5.2], [3.2, 0, 5.2], [-6.8, f2Y, 4.2], [2.6, f2Y, 4.2]]) {
      const plant = createDetailedIndoorPlant(textures, 1.15);
      plant.position.set(px, py, pz);
      group.add(plant);
    }
    spawnNpc(-3.2, 0, -1.85, 0, true, 'talk');
    spawnNpc(1.5, 0, -2.8, -0.5, false, 'wave');
    spawnNpc(1.2, f2Y, -2.85, Math.PI, true, 'read');
  } else if (type === 'cafe') {
    // Artisan Espresso Bar, Pastry Display, Bistro Tables & Seated Patrons
    const bar = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.08, 1.25), darkWoodMat);
    bar.position.set(-1.5, 0.54, -4.4);
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.08, 1.38), tileMat);
    barTop.position.set(-1.5, 1.1, -4.4);
    const espresso = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 0.68), metalMat);
    espresso.position.set(-0.2, 1.44, -4.45);
    const pastryCase = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.62, 0.76), glassMat);
    pastryCase.position.set(-2.8, 1.44, -4.35);
    group.add(bar, barTop, espresso, pastryCase);

    spawnNpc(-1.4, 0, -5.6, 0, false, 'wave', '#065f46');

    const bistroCoords: Array<[number, number, number]> = [
      [-5.2, 0, -0.4], [-1.2, 0, 0.6], [-5.2, 0, 3.6],
      [-4.6, f2Y, -2.6], [-0.4, f2Y, -2.6], [-3.2, f2Y, 2.2],
    ];
    bistroCoords.forEach(([tx, ty, tz], idx) => {
      const tblTop = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 14), darkWoodMat);
      tblTop.position.set(tx, ty + 0.76, tz);
      const tblLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.75, 10), metalMat);
      tblLeg.position.set(tx, ty + 0.375, tz);
      group.add(tblTop, tblLeg);
      if (idx % 2 === 0) {
        spawnNpc(tx, ty, tz + 0.72, Math.PI, true, 'talk');
      }
    });

    const cooler = createWaterCoolingUnit(textures);
    cooler.group.position.set(-6.4, f2Y, -4.8);
    group.add(cooler.group);
    allBubbles.push(...cooler.bubbles);
    allFans.push(...cooler.fans);

    for (const [px, py, pz] of [[-7.0, 0, 5.4], [3.4, 0, 5.4], [2.4, f2Y, 4.6]]) {
      const pl = createDetailedIndoorPlant(textures, 1.2);
      pl.position.set(px, py, pz);
      group.add(pl);
    }
  } else if (type === 'museum') {
    // Grand Art & Sculpture Gallery with Illuminated Exhibits & Rotating Artifact
    const plinthCoords: Array<[number, number, number]> = [
      [-5.5, 0, -2.2], [-0.5, 0, -2.2], [-5.5, 0, 3.2], [-0.5, 0, 3.2],
      [-5.2, f2Y, -2.0], [0.2, f2Y, -2.0],
    ];
    plinthCoords.forEach(([ex, ey, ez], idx) => {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 1.4), stoneMat);
      plinth.position.set(ex, ey + 0.575, ez);
      const vitrine = new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.25, 1.26), glassMat);
      vitrine.position.set(ex, ey + 1.78, ez);
      const artifact = new THREE.Mesh(
        idx % 2 === 0 ? new THREE.TorusKnotGeometry(0.32, 0.1, 48, 8) : new THREE.OctahedronGeometry(0.42, 1),
        idx % 3 === 0 ? goldMat : tileMat
      );
      artifact.position.set(ex, ey + 1.78, ez);
      group.add(plinth, vitrine, artifact);
      rotatingMeshes.push({ obj: artifact, speed: 0.45 + idx * 0.1 });
    });

    // Illuminated framed paintings along the West gallery wall (both floors!)
    for (let fl = 0; fl < 2; fl++) {
      for (let k = 0; k < 3; k++) {
        const artTex = makeArtworkTexture(seed * 13 + fl * 7 + k, 'painting');
        disposableTextures.push(artTex);
        const gz = -5.2 + k * 5.2;
        const gy = fl * FH + 2.25;
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.85, 2.65), goldMat);
        frame.position.set(-W / 2 + 0.24, gy, gz);
        const canvasMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(2.45, 1.65),
          new THREE.MeshStandardMaterial({ map: artTex, emissiveMap: artTex, emissive: '#ffffff', emissiveIntensity: 0.18 })
        );
        canvasMesh.rotation.y = Math.PI / 2;
        canvasMesh.position.set(-W / 2 + 0.31, gy, gz);
        group.add(frame, canvasMesh);
      }
    }

    spawnNpc(-3.0, 0, -4.6, 0, false, 'talk', '#1e3a5f');
    spawnNpc(-7.6, 0, 0.2, -Math.PI / 2, false, 'read');
    spawnNpc(-2.8, f2Y, 1.5, Math.PI, false, 'wave');
    for (const [px, py, pz] of [[-9.2, 0, 7.6], [4.5, 0, 7.6], [-8.8, f2Y, 7.2]]) {
      const pl = createDetailedIndoorPlant(textures, 1.35, '#e2e8f0');
      pl.position.set(px, py, pz);
      group.add(pl);
    }
  } else if (type === 'library') {
    // Grand 2-Floor Classical Library with towering bookshelves & reading tables
    const bookColors = ['#7f1d1d', '#1e3a8a', '#14532d', '#78350f', '#4c1d95', '#9a3412'];
    const bookMats = bookColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 }));

    for (let fl = 0; fl < 2; fl++) {
      const by = fl === 0 ? 0 : f2Y;
      for (let z = -6.0; z <= 5.0; z += 3.6) {
        const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.4, 2.8), darkWoodMat);
        caseMesh.position.set(-W / 2 + 0.55, by + 1.7, z);
        group.add(caseMesh);
        for (let shelf = 0; shelf < 4; shelf++) {
          const row = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 0.42, 2.45),
            bookMats[(fl * 4 + shelf + Math.abs(Math.round(z)) + seed) % bookMats.length]
          );
          row.position.set(-W / 2 + 0.68, by + 0.58 + shelf * 0.76, z);
          group.add(row);
        }
      }
    }

    // Long Mahogany Reading Tables with glowing green banker lamps
    const lampMat = new THREE.MeshStandardMaterial({ color: '#15803d', emissive: '#22c55e', emissiveIntensity: 1.4 });
    for (const [tx, ty, tz] of [[-3.2, 0, -2.5], [-3.2, 0, 2.5], [-2.5, f2Y, -1.5]]) {
      const tbl = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.1, 1.5), darkWoodMat);
      tbl.position.set(tx, ty + 0.78, tz);
      const base = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.76, 0.28), darkWoodMat);
      base.position.set(tx, ty + 0.38, tz);
      const lamp1 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.2, 0.24), lampMat);
      lamp1.position.set(tx - 1.4, ty + 1.08, tz);
      const lamp2 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.2, 0.24), lampMat);
      lamp2.position.set(tx + 1.4, ty + 1.08, tz);
      group.add(tbl, base, lamp1, lamp2);
      spawnNpc(tx - 1.2, ty, tz + 1.05, Math.PI, true, 'read');
      spawnNpc(tx + 1.2, ty, tz - 1.05, 0, true, 'read');
    }
  } else if (type === 'temple' || type === 'pyramid') {
    // Monumental Colonnade Sanctuary OR Pharaonic Burial Chamber
    const colMat = type === 'pyramid' ? sandStoneMat : stoneMat;
    for (const cx of [-6.8, 2.2]) {
      for (const cz of [-5.5, -1.2, 3.1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, totalH - 0.4, 14), colMat);
        col.position.set(cx, totalH * 0.5, cz);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.35, 1.45), colMat);
        cap.position.set(cx, totalH - 0.3, cz);
        group.add(col, cap);
      }
    }

    // Centerpiece: Golden Pharaonic Sarcophagus (pyramid) OR Marble Altar & Statue (temple)
    const dais = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.45, 3.6), colMat);
    dais.position.set(-2.3, 0.225, -4.6);
    group.add(dais);

    if (type === 'pyramid') {
      const sarcophagus = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 2.8), goldMat);
      sarcophagus.position.set(-2.3, 1.02, -4.6);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 2.65, 8), goldMat);
      lid.rotation.x = Math.PI / 2;
      lid.position.set(-2.3, 1.65, -4.6);
      group.add(sarcophagus, lid);

      // Hieroglyphic wall tablets
      for (let k = 0; k < 3; k++) {
        const hTex = makeArtworkTexture(seed + k * 5, 'hieroglyph');
        disposableTextures.push(hTex);
        const tablet = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), new THREE.MeshStandardMaterial({ map: hTex }));
        tablet.rotation.y = Math.PI / 2;
        tablet.position.set(-W / 2 + 0.25, 2.3, -4.5 + k * 4.5);
        group.add(tablet);
      }
    } else {
      const statueBase = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.0, 1.2, 12), stoneMat);
      statueBase.position.set(-2.3, 1.05, -4.6);
      const statue = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 2), goldMat);
      statue.position.set(-2.3, 2.55, -4.6);
      group.add(statueBase, statue);
      rotatingMeshes.push({ obj: statue, speed: 0.35 });
    }

    // Flickering golden flame braziers flanking the sanctuary
    for (const [bx, bz] of [[-5.2, -3.5], [0.6, -3.5], [-5.2, 3.5], [0.6, 3.5]]) {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.25, 1.1, 10), goldMat);
      bowl.position.set(bx, 0.55, bz);
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.65, 7),
        new THREE.MeshBasicMaterial({ color: '#fbbf24' })
      );
      flame.position.set(bx, 1.38, bz);
      const fl = new THREE.PointLight('#fb923c', 12, 12, 1.5);
      fl.position.set(bx, 1.65, bz);
      group.add(bowl, flame, fl);
      flickeringLights.push({ light: fl, baseIntensity: 12, phase: bx + bz });
    }
    spawnNpc(-2.3, 0, 1.2, Math.PI, false, 'talk', '#d97706');
    spawnNpc(-2.3, f2Y, -3.0, 0, false, 'wave');
  } else if (type === 'observatory') {
    // 2-Floor Landmark Observation Deck & Rotating Celestial Orrery + Brass Binoculars
    const orreryGroup = new THREE.Group();
    orreryGroup.position.set(-2.4, 1.85, -2.0);
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 16, 14),
      new THREE.MeshBasicMaterial({ color: '#fde047' })
    );
    orreryGroup.add(sunCore);
    for (let ring = 0; ring < 3; ring++) {
      const r = 1.25 + ring * 0.72;
      const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 8, 36), goldMat);
      orbitRing.rotation.x = Math.PI / 2 + ring * 0.14;
      const planet = new THREE.Mesh(
        new THREE.SphereGeometry(0.14 + ring * 0.04, 10, 8),
        new THREE.MeshStandardMaterial({ color: ['#38bdf8', '#f97316', '#a78bfa'][ring], roughness: 0.4 })
      );
      planet.position.set(Math.cos(ring * 2) * r, 0, Math.sin(ring * 2) * r);
      orreryGroup.add(orbitRing, planet);
    }
    group.add(orreryGroup);
    rotatingMeshes.push({ obj: orreryGroup, speed: 0.45 });

    // Blueprint display panels + Water-Cooling Chiller
    const bpTex = makeArtworkTexture(seed + 5, 'blueprint');
    disposableTextures.push(bpTex);
    const bpMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2.2),
      new THREE.MeshStandardMaterial({ map: bpTex, emissiveMap: bpTex, emissive: '#38bdf8', emissiveIntensity: 0.45 })
    );
    bpMesh.position.set(-2.4, 2.2, D / 2 - 0.25);
    bpMesh.rotation.y = Math.PI;
    group.add(bpMesh);

    const cooler = createWaterCoolingUnit(textures);
    cooler.group.position.set(-7.6, 0, -5.8);
    group.add(cooler.group);
    allBubbles.push(...cooler.bubbles);
    allFans.push(...cooler.fans);

    // Floor 2 Panoramic Brass Coin-Op Binoculars + Visitors
    for (const bx of [-7.0, -3.0, 1.0]) {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.35, 8), metalMat);
      stand.position.set(bx, f2Y + 0.675, -D / 2 + 1.4);
      const scope = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.55), goldMat);
      scope.position.set(bx, f2Y + 1.42, -D / 2 + 1.4);
      group.add(stand, scope);
    }
    spawnNpc(-3.0, f2Y, -D / 2 + 2.3, Math.PI, false, 'wave');
    spawnNpc(-0.5, 0, 1.4, -0.4, false, 'talk');
  } else if (type === 'barn') {
    // Rustic Timber Farmhouse Barn with Stacked Golden Hay Bales, Wooden Stalls & Hayloft
    const hayMat = new THREE.MeshStandardMaterial({ map: textures.hay, color: '#eab308', roughness: 0.94 });
    const baleGeo = new THREE.BoxGeometry(1.45, 0.72, 0.92);
    const baleCoords: Array<[number, number, number]> = [
      [-6.2, 0.36, -4.5], [-4.6, 0.36, -4.5], [-5.4, 1.08, -4.5],
      [-6.2, 0.36, 3.8], [-4.6, 0.36, 3.8],
      [-5.6, f2Y + 0.36, -3.5], [-4.0, f2Y + 0.36, -3.5], [-4.8, f2Y + 1.08, -3.5],
      [-5.6, f2Y + 0.36, 2.2], [-4.0, f2Y + 0.36, 2.2],
    ];
    for (const [hx, hy, hz] of baleCoords) {
      const bale = new THREE.Mesh(baleGeo, hayMat);
      bale.position.set(hx, hy, hz);
      bale.rotation.y = (rand() - 0.5) * 0.18;
      group.add(bale);
    }

    // Timber stall divider fences & rafters
    for (const sz of [-1.8, 1.2]) {
      const rail1 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 0.12), darkWoodMat);
      rail1.position.set(-5.8, 0.65, sz);
      const rail2 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 0.12), darkWoodMat);
      rail2.position.set(-5.8, 1.25, sz);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.5, 0.18), darkWoodMat);
      post.position.set(-3.6, 0.75, sz);
      group.add(rail1, rail2, post);
    }
    spawnNpc(0.4, 0, -1.6, -0.6, false, 'wave', '#b45309');
    spawnNpc(-1.6, f2Y, 0.4, 0.3, false, 'talk');
  }

  const update = (elapsed: number) => {
    for (const p of animatedPeople) {
      p.head.rotation.y = Math.sin(elapsed * 1.1 + p.phase) * 0.32;
      if (p.role === 'wave') {
        p.rightArm.rotation.x = -2.3;
        p.rightArm.rotation.z = -0.35 + Math.sin(elapsed * 6.5 + p.phase) * 0.25;
      } else if (p.role === 'talk') {
        p.rightArm.rotation.x = -0.78 + Math.sin(elapsed * 3.1 + p.phase) * 0.25;
        p.leftArm.rotation.x = -0.65 + Math.cos(elapsed * 2.8 + p.phase) * 0.2;
      } else {
        p.head.rotation.x = 0.22;
      }
    }
    for (const fl of flickeringLights) {
      fl.light.intensity = fl.baseIntensity + Math.sin(elapsed * 9.5 + fl.phase) * 2.2 + Math.cos(elapsed * 15 + fl.phase) * 1.1;
    }
    for (const r of rotatingMeshes) {
      r.obj.rotation.y = elapsed * r.speed;
    }
    for (const b of allBubbles) {
      const ph = (b.userData.phase as number) || 0;
      const t = (elapsed * 0.65 + ph) % 1.0;
      b.position.y = 0.5 + t * 1.9;
      b.position.x = (b.userData.baseX as number) + Math.sin(elapsed * 4 + ph) * 0.03;
    }
    for (const f of allFans) f.rotation.z = elapsed * 10.5;
  };

  const stairMinX = W / 2 - stairZoneW - 0.2;
  const getFloorHeightAt = (x: number, z: number, currentFloorY: number): number => {
    if (x >= stairMinX && z >= -3.8 && z <= 3.8) {
      const t = THREE.MathUtils.clamp((3.4 - z) / 6.8, 0, 1);
      return t * FH;
    }
    return currentFloorY > FH * 0.5 ? f2Y : 0;
  };

  return {
    type,
    group,
    spawnPos: new THREE.Vector3(0, 1.68, D / 2 - 2.6),
    spawnYaw: 0,
    bounds: { minX: -W / 2 + 1.0, maxX: W / 2 - 1.0, minZ: -D / 2 + 1.0, maxZ: D / 2 - 0.6 },
    floorHeights: [0, f2Y],
    floorLabels: [titleMeta[2], `Floor 2 · Upper ${type.charAt(0).toUpperCase() + type.slice(1)} Gallery`],
    getFloorHeightAt,
    getFloorIndex: (y) => (y >= FH * 0.65 ? 2 : 1),
    isAtExitDoor: (pos) => pos.y < 2.8 && Math.abs(pos.x) < 2.2 && pos.z > D / 2 - 1.5,
    update,
    dispose: () => disposeGroup(group, disposableTextures),
  };
}

export function createInteriorScene(
  type: InteriorArchetype,
  textures: ProceduralTextureBundle,
  seed = 1,
  customLabel?: string
): InteriorSceneHandle {
  if (type === 'shop') return buildShopInterior(textures, seed, customLabel);
  if (type === 'office') return buildOfficeInterior(textures, seed, customLabel);
  return buildProceduralArchetypeInterior(type, textures, seed, customLabel);
}

/**
 * Legacy helper kept for compatibility; architecture.ts createGroundedPortalBuilding is preferred.
 */
export function createStreetEntrancePortal(
  id: InteriorArchetype,
  label: string,
  x: number,
  y: number,
  z: number,
  seed = 1
): StreetPortal {
  const mesh = new THREE.Group();
  mesh.position.set(x, y, z);
  return { id, label, position: new THREE.Vector3(x, y, z), mesh, seed };
}

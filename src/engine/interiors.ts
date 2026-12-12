import * as THREE from 'three';
import type { InteriorArchetype } from '../types';
import {
  buildStyleArchitecturalDetails,
  populateProceduralStyleInterior,
  resolveProceduralInteriorBlueprint,
  type GeographicInteriorContext,
} from './proceduralInteriorGen';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';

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
  ctx.font = '700 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title.slice(0, 28), 256, 72, 470);

  ctx.fillStyle = accent;
  ctx.font = '600 19px monospace';
  ctx.fillText(subtitle.slice(0, 44), 256, 120, 470);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeArtworkTexture(seed: number, style: 'painting' | 'hieroglyph' | 'blueprint' | 'cinema'): THREE.CanvasTexture {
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
  } else if (style === 'cinema') {
    const grad = ctx.createRadialGradient(128, 86, 12, 128, 96, 145);
    grad.addColorStop(0, '#fde68a');
    grad.addColorStop(0.35, '#38bdf8');
    grad.addColorStop(0.75, '#312e81');
    grad.addColorStop(1, '#090d1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 45; i++) {
      ctx.fillRect(rand() * 256, rand() * 140, 2, 2);
    }
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(0, 192);
    ctx.lineTo(65, 118);
    ctx.lineTo(135, 152);
    ctx.lineTo(195, 108);
    ctx.lineTo(256, 192);
    ctx.closePath();
    ctx.fill();
  } else {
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

interface IndoorPlantKit {
  pot: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  soil: THREE.BufferGeometry;
  stem: THREE.BufferGeometry;
  leaf: THREE.BufferGeometry;
  potMat: THREE.MeshStandardMaterial;
  soilMat: THREE.MeshStandardMaterial;
  stemMat: THREE.MeshStandardMaterial;
  leafDark: THREE.MeshStandardMaterial;
  leafBright: THREE.MeshStandardMaterial;
}

const indoorPlantKits = new WeakMap<ProceduralTextureBundle, IndoorPlantKit>();

function getIndoorPlantKit(textures: ProceduralTextureBundle): IndoorPlantKit {
  const cached = indoorPlantKits.get(textures);
  if (cached) return cached;

  // These assets are shared by every indoor plant using this texture bundle.
  // Mark them persistent so disposing one interior cannot invalidate another.
  const keep = <T extends THREE.BufferGeometry | THREE.Material>(asset: T): T => {
    asset.userData.sharedInteriorAsset = true;
    return asset;
  };
  const kit: IndoorPlantKit = {
    pot: keep(new THREE.CylinderGeometry(0.36, 0.25, 0.58, 12)),
    rim: keep(new THREE.TorusGeometry(0.36, 0.04, 7, 14)),
    soil: keep(new THREE.CylinderGeometry(0.33, 0.33, 0.05, 10)),
    stem: keep(new THREE.CylinderGeometry(0.02, 0.032, 1, 5)),
    leaf: keep(new THREE.DodecahedronGeometry(0.31, 1)),
    potMat: keep(new THREE.MeshStandardMaterial({
      map: textures.stuccoWall, color: '#d6d3d1', roughness: 0.62, metalness: 0.08,
    })),
    soilMat: keep(new THREE.MeshStandardMaterial({ map: textures.dirt, roughness: 0.96 })),
    stemMat: keep(new THREE.MeshStandardMaterial({
      map: textures.bark, color: '#5c402c', roughness: 0.88,
    })),
    leafDark: keep(new THREE.MeshStandardMaterial({
      map: textures.foliage, color: '#2b7a42', roughness: 0.56, metalness: 0.04,
    })),
    leafBright: keep(new THREE.MeshStandardMaterial({
      map: textures.foliage, color: '#45a85b', roughness: 0.5, metalness: 0.05,
    })),
  };
  indoorPlantKits.set(textures, kit);
  return kit;
}

function createDetailedIndoorPlant(
  textures: ProceduralTextureBundle,
  scale = 1.0,
  potColor = '#d6d3d1'
): THREE.Group {
  const kit = getIndoorPlantKit(textures);
  const g = new THREE.Group();

  const potMaterial = potColor === '#d6d3d1' ? kit.potMat : kit.potMat.clone();
  const pot = new THREE.Mesh(kit.pot, potMaterial);
  pot.position.y = 0.29;

  const rim = new THREE.Mesh(kit.rim, kit.potMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.57;
  const soil = new THREE.Mesh(kit.soil, kit.soilMat);
  soil.position.y = 0.55;
  g.add(pot, rim, soil);

  const stemInstances = new THREE.InstancedMesh(kit.stem, kit.stemMat, 6);
  const leafInstances = new THREE.InstancedMesh(kit.leaf, kit.leafBright, 6);
  stemInstances.name = 'Indoor plant stems';
  leafInstances.name = 'Indoor plant foliage';
  stemInstances.castShadow = false;
  stemInstances.receiveShadow = true;
  leafInstances.castShadow = false;
  leafInstances.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const darkLeaf = new THREE.Color('#2b7a42');
  const brightLeaf = new THREE.Color('#45a85b');

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (i % 2) * 0.25;
    const h = 0.72 + (i % 3) * 0.26;
    dummy.position.set(Math.cos(a) * 0.1, 0.55 + h * 0.45, Math.sin(a) * 0.1);
    dummy.rotation.set(Math.sin(a) * 0.26, 0, -Math.cos(a) * 0.26);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    stemInstances.setMatrixAt(i, dummy.matrix);

    dummy.position.set(Math.cos(a) * 0.28, 0.62 + h * 0.78, Math.sin(a) * 0.28);
    dummy.rotation.set(0.3, -a, 0.2);
    const leafScale = i % 2 === 0 ? 0.24 / 0.31 : 1;
    dummy.scale.set(1.35 * leafScale, 0.42 * leafScale, 0.9 * leafScale);
    dummy.updateMatrix();
    leafInstances.setMatrixAt(i, dummy.matrix);
    leafInstances.setColorAt(i, i % 2 === 0 ? darkLeaf : brightLeaf);
  }
  stemInstances.instanceMatrix.needsUpdate = true;
  leafInstances.instanceMatrix.needsUpdate = true;
  if (leafInstances.instanceColor) leafInstances.instanceColor.needsUpdate = true;
  stemInstances.computeBoundingSphere();
  leafInstances.computeBoundingSphere();
  g.add(stemInstances, leafInstances);

  g.scale.setScalar(scale);
  return g;
}

function createWaterCoolingUnit(
  textures: ProceduralTextureBundle
): { group: THREE.Group; bubbles: THREE.Mesh[]; fans: THREE.Group[] } {
  const g = new THREE.Group();
  const bubbles: THREE.Mesh[] = [];
  const fans: THREE.Group[] = [];

  const steelMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#cbd5e1', roughness: 0.26, metalness: 0.88 });
  const copperMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#d97742', roughness: 0.24, metalness: 0.92 });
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
    const waterCore = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.02, 14), waterCoreMat);
    waterCore.position.set(cx, 1.44, 0);
    const glassTube = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 2.08, 16), glassMat);
    glassTube.position.set(cx, 1.44, 0);
    g.add(waterCore, glassTube);

    for (let b = 0; b < 4; b++) {
      const bub = new THREE.Mesh(new THREE.SphereGeometry(0.038 + (b % 2) * 0.015, 7, 6), bubbleMat);
      bub.position.set(cx + ((b % 3) - 1) * 0.08, 0.55 + b * 0.45, ((b % 2) - 0.5) * 0.1);
      bub.userData.baseX = bub.position.x;
      bub.userData.phase = b * 1.25 + (cx > 0 ? 2.1 : 0);
      g.add(bub);
      bubbles.push(bub);
    }
  }

  for (const px of [-0.72, 0.72]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.35, 8), copperMat);
    pipe.position.set(px, 1.45, -0.42);
    g.add(pipe);
  }
  const bridgePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.48, 8), copperMat);
  bridgePipe.rotation.z = Math.PI / 2;
  bridgePipe.position.set(0, 2.95, -0.42);
  g.add(bridgePipe);

  const bladeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4, metalness: 0.65 });
  for (const fx of [-0.42, 0.42]) {
    const fanGroup = new THREE.Group();
    fanGroup.position.set(fx, 0.22, 0.67);
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 7, 14), copperMat);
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

function createAnimatedPerson(opts: {
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
  hairStyle: 'short' | 'long' | 'curly' | 'bun';
  seated: boolean;
}): { group: THREE.Group; head: THREE.Object3D; leftArm: THREE.Object3D; rightArm: THREE.Object3D } {
  const g = new THREE.Group();
  const shirtMat = new THREE.MeshStandardMaterial({ color: opts.shirtColor, roughness: 0.72, metalness: 0.05 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: opts.pantsColor, roughness: 0.82, metalness: 0.04 });
  const skinMat = new THREE.MeshStandardMaterial({ color: opts.skinColor, roughness: 0.65, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: opts.hairColor, roughness: 0.84, metalness: 0.05 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.6, metalness: 0.12 });

  const baseY = opts.seated ? 0.52 : 0.84;

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.18, 0.58, 10), shirtMat);
  torso.scale.set(1.12, 1.0, 0.68);
  torso.position.y = baseY + 0.29;
  const shL = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), shirtMat);
  shL.position.set(-0.23, baseY + 0.52, 0);
  const shR = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), shirtMat);
  shR.position.set(0.23, baseY + 0.52, 0);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.12, 10), skinMat);
  neck.position.set(0, baseY + 0.62, 0);
  const collarMat = new THREE.MeshStandardMaterial({ color: opts.shirtColor, roughness: 0.74 });
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 6, 12), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, baseY + 0.57, 0.005);
  g.add(torso, shL, shR, neck, collar);

  const head = new THREE.Group();
  head.position.set(0, baseY + 0.74, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), skinMat);
  skull.scale.set(0.92, 1.06, 0.98);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.158, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.position.set(0, 0.025, -0.01);
  head.add(hair);
  if (opts.hairStyle === 'long') {
    const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), hairMat);
    backHair.scale.set(1.0, 1.35, 0.82);
    backHair.position.set(0, -0.075, -0.075);
    head.add(backHair);
    for (const side of [-1, 1]) {
      const lock = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), hairMat);
      lock.scale.set(0.78, 2.2, 0.92);
      lock.position.set(side * 0.12, -0.10, -0.005);
      head.add(lock);
    }
  } else if (opts.hairStyle === 'curly') {
    for (let curl = 0; curl < 7; curl++) {
      const angle = (curl / 7) * Math.PI * 2;
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), hairMat);
      lobe.position.set(Math.cos(angle) * 0.105, 0.085 + (curl % 2) * 0.025, Math.sin(angle) * 0.09 - 0.005);
      head.add(lobe);
    }
  } else if (opts.hairStyle === 'bun') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), hairMat);
    bun.position.set(0, 0.045, -0.15);
    head.add(bun);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 6), skinMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.01, 0.14);

  // Readable facial landmarks at normal conversation distance: ears, eyes, brows and mouth.
  const eyeWhite = new THREE.MeshStandardMaterial({ color: '#f7f4ed', roughness: 0.58 });
  const irisMat = new THREE.MeshStandardMaterial({ color: '#49382b', roughness: 0.48 });
  const browMat = new THREE.MeshStandardMaterial({ color: opts.hairColor, roughness: 0.82 });
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), skinMat);
    ear.position.set(side * 0.137, 0.005, -0.006);
    ear.scale.set(0.72, 1.15, 0.62);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeWhite);
    eye.position.set(side * 0.052, 0.025, 0.124);
    eye.scale.set(1.0, 0.76, 0.48);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.010, 7, 5), irisMat);
    iris.position.set(side * 0.052, 0.024, 0.136);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.018), browMat);
    brow.position.set(side * 0.052, 0.061, 0.12);
    brow.rotation.z = side * -0.08;
    head.add(ear, eye, iris, brow);
  }
  const mouthCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.032, -0.064, 0.126),
    new THREE.Vector3(0, -0.071, 0.137),
    new THREE.Vector3(0.032, -0.064, 0.126),
  ]);
  const mouth = new THREE.Mesh(new THREE.TubeGeometry(mouthCurve, 5, 0.006, 4, false), browMat);
  const sideburns: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.105, 0.09), hairMat);
    sideburn.position.set(side * 0.125, -0.035, -0.015);
    sideburns.push(sideburn);
  }
  head.add(skull, hair, nose, mouth, ...sideburns);
  g.add(head);

  const makeArm = (x: number) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(x, baseY + 0.52, 0);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.048, 0.44, 8), shirtMat);
    sleeve.position.y = -0.22;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.046, 9, 7), skinMat);
    palm.scale.set(0.84, 1.0, 0.82);
    palm.position.set(0, -0.46, 0.01);
    armGroup.add(sleeve, palm);
    for (let finger = 0; finger < 4; finger++) {
      const digit = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.010, 0.072, 7), skinMat);
      digit.position.set(-0.024 + finger * 0.016, -0.525, 0.025);
      armGroup.add(digit);
    }
    const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.012, 0.06, 7), skinMat);
    thumb.rotation.z = x < 0 ? -0.68 : 0.68;
    thumb.position.set(x < 0 ? -0.045 : 0.045, -0.49, 0.005);
    armGroup.add(thumb);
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

  const len = Math.hypot(run, rise);
  const pitch = Math.atan2(rise, Math.abs(run)) * (run < 0 ? 1 : -1);
  const railHeight = 0.96;

  // Solid architectural under-stair soffit slab so looking up from below shows clean solid finish instead of hollow step gaps
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.16, len - 0.15), railMat);
  soffit.position.set(xCenter, baseY + rise * 0.5 - 0.24, (zStart + zEnd) * 0.5);
  soffit.rotation.x = pitch;
  parent.add(soffit);

  for (const sx of [-width * 0.48, width * 0.48]) {
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, len), railMat);
    stringer.position.set(xCenter + sx, baseY + rise * 0.5 - 0.06, (zStart + zEnd) * 0.5);
    stringer.rotation.x = pitch;
    parent.add(stringer);

    const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, len + 0.12), railMat);
    handrail.position.set(xCenter + sx, baseY + rise * 0.5 + railHeight, (zStart + zEnd) * 0.5);
    handrail.rotation.x = pitch;
    parent.add(handrail);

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
      if (!m.geometry?.userData.sharedInteriorAsset) m.geometry?.dispose();
      if (Array.isArray(m.material)) {
        m.material.forEach((mt) => {
          if (!mt.userData.sharedInteriorAsset) mt.dispose();
        });
      } else if (m.material && !m.material.userData.sharedInteriorAsset) {
        m.material.dispose();
      }
    }
  });
}

/** Add an interior partition wall with a walkable open architectural archway */
function addPartitionWithArchway(
  group: THREE.Group,
  x: number,
  baseY: number,
  z: number,
  totalLen: number,
  wallH: number,
  rotY: number,
  wallMat: THREE.Material,
  trimMat: THREE.Material
): void {
  const pg = new THREE.Group();
  pg.position.set(x, baseY, z);
  pg.rotation.y = rotY;
  const doorW = 2.4;
  const sideLen = Math.max(0.8, (totalLen - doorW) * 0.5);
  const leftSeg = new THREE.Mesh(new THREE.BoxGeometry(sideLen, wallH, 0.22), wallMat);
  leftSeg.position.set(-(doorW * 0.5 + sideLen * 0.5), wallH * 0.5, 0);
  const rightSeg = new THREE.Mesh(new THREE.BoxGeometry(sideLen, wallH, 0.22), wallMat);
  rightSeg.position.set(doorW * 0.5 + sideLen * 0.5, wallH * 0.5, 0);
  const headerH = Math.max(0.5, wallH - 2.7);
  const header = new THREE.Mesh(new THREE.BoxGeometry(doorW, headerH, 0.22), wallMat);
  header.position.set(0, 2.7 + headerH * 0.5, 0);
  const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.72, 0.28), trimMat);
  jambL.position.set(-doorW * 0.5, 1.36, 0);
  const jambR = jambL.clone();
  jambR.position.x = doorW * 0.5;
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.24, 0.14, 0.28), trimMat);
  lintel.position.set(0, 2.72, 0);
  pg.add(leftSeg, rightSeg, header, jambL, jambR, lintel);
  group.add(pg);
}

/** Hanging architectural chandelier / pendant light fixture */
function addCeilingPendant(
  group: THREE.Group,
  x: number,
  ceilY: number,
  z: number,
  metalMat: THREE.Material,
  glowColor: string,
  style: number
): void {
  const rodH = 0.85;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, rodH, 6), metalMat);
  rod.position.set(x, ceilY - rodH * 0.5, z);
  group.add(rod);
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: glowColor,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  if (style % 3 === 0) {
    // Ring chandelier
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.055, 8, 22), metalMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, ceilY - rodH, z);
    const bulbRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.035, 6, 20), glowMat);
    bulbRing.rotation.x = Math.PI / 2;
    bulbRing.position.set(x, ceilY - rodH - 0.04, z);
    group.add(ring, bulbRing);
  } else if (style % 3 === 1) {
    // Modern dome pendant
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.36, 14, 1, true), metalMat);
    shade.position.set(x, ceilY - rodH, z);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), glowMat);
    bulb.position.set(x, ceilY - rodH - 0.08, z);
    group.add(shade, bulb);
  } else {
    // Architectural linear light bar
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 0.24), metalMat);
    bar.position.set(x, ceilY - rodH, z);
    const diff = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.04, 0.18), glowMat);
    diff.position.set(x, ceilY - rodH - 0.06, z);
    group.add(bar, diff);
  }
}

type SpecializedVenueTheme =
  | 'ikea'
  | 'apple-store'
  | 'supermarket'
  | 'coffee-chain'
  | 'diner'
  | 'fast-food'
  | 'restaurant'
  | 'gym'
  | 'cinema'
  | 'mall'
  | 'garage'
  | 'petrol'
  | 'electronics'
  | 'apparel'
  | 'bookstore'
  | 'pharmacy'
  | 'department-store'
  | 'convenience'
  | 'hardware'
  | 'auto-showroom'
  | 'transit-hub'
  | 'market'
  | 'hospital'
  | 'school'
  | 'hotel'
  | 'bank'
  | 'office'
  | 'arcade'
  | 'airport'
  | 'airplane-cabin'
  | 'desert-hut'
  | null;

function detectSpecializedVenueTheme(label?: string): SpecializedVenueTheme {
  if (!label) return null;
  const l = label.toLowerCase();
  if (
    l.includes('hut') ||
    l.includes('nomad') ||
    l.includes('adobe') ||
    l.includes('bedouin') ||
    l.includes('mud-brick') ||
    l.includes('oasis') ||
    l.includes('sahara') ||
    l.includes('kasbah')
  ) {
    return 'desert-hut';
  }
  if (l.includes('ikea')) return 'ikea';
  if (l.includes('apple') && (l.includes('store') || l.includes('shop') || l.includes('genius') || l.includes('flagship'))) return 'apple-store';
  if (l.includes('tesco') || l.includes('costco') || l.includes('wholesale') || l.includes('superstore')) return 'supermarket';
  if (l.includes('starbucks') || l.includes('roastery')) return 'coffee-chain';
  if (l.includes('mcdonald') || l.includes('burger king') || l.includes('wendy') || l.includes('kfc') || l.includes('taco bell') || l.includes('five guys') || l.includes('fast food') || l.includes('drive thru')) return 'fast-food';
  if (l.includes('restaurant') || l.includes('bistro') || l.includes('pizzeria') || l.includes('pizza')) return 'restaurant';
  if (l.includes('diner') || l.includes('burger') || l.includes('grill')) return 'diner';
  if (l.includes('gym') || l.includes('fitness')) return 'gym';
  if (l.includes('cinema') || l.includes('imax') || l.includes('theater')) return 'cinema';
  if (l.includes('mall') || l.includes('shopping centre') || l.includes('galleria')) return 'mall';
  if (l.includes('garage') || l.includes('parking')) return 'garage';
  if (l.includes('petrol') || l.includes('fuel') || l.includes('shell') || l.includes('gas station')) return 'petrol';
  if (l.includes('7-eleven') || l.includes('7 eleven') || l.includes('convenience') || l.includes('corner shop')) return 'convenience';
  if (l.includes('electronics') || l.includes('best buy') || l.includes('phone shop') || l.includes('computer store') || l.includes('tech store')) return 'electronics';
  if (l.includes('uniqlo') || l.includes('clothing') || l.includes('apparel') || l.includes('fashion') || l.includes('boutique')) return 'apparel';
  if (l.includes('bookstore') || l.includes('book shop') || l.includes('bookshop')) return 'bookstore';
  if (l.includes('pharmacy') || l.includes('drugstore') || l.includes('boots') || l.includes('walgreens') || l.includes('cvs')) return 'pharmacy';
  if (l.includes('department store') || l.includes('department-store') || l.includes('target') || l.includes('walmart') || l.includes('retail warehouse')) return 'department-store';
  if (l.includes('hardware') || l.includes('home depot') || l.includes('b&q') || l.includes('builders merchant')) return 'hardware';
  if (l.includes('car dealer') || l.includes('dealership') || l.includes('auto showroom')) return 'auto-showroom';
  if (l.includes('transit hub') || l.includes('train station') || l.includes('metro station') || l.includes('railway station') || l.includes('concourse')) return 'transit-hub';
  if (l.includes('farmers market') || l.includes('farmer market') || l.includes('bazaar') || l.includes('market hall')) return 'market';
  if (l.includes('hospital') || l.includes('medical centre') || l.includes('medical center') || l.includes('clinic')) return 'hospital';
  if (l.includes('school') || l.includes('university') || l.includes('college') || l.includes('academy')) return 'school';
  if (l.includes('hotel') || l.includes('resort') || l.includes('inn')) return 'hotel';
  if (l.includes('bank') || l.includes('credit union')) return 'bank';
  if (l.includes('office') || l.includes('headquarters') || l.includes('hq') || l.includes('business centre') || l.includes('business center')) return 'office';
  if (l.includes('arcade') || l.includes('gaming lounge') || l.includes('video games')) return 'arcade';
  if (l.includes('airport') || l.includes('terminal') || l.includes('departure lounge')) return 'airport';
  if (l.includes('airplane cabin') || l.includes('aircraft cabin') || l.includes('passenger cabin')) return 'airplane-cabin';
  return null;
}

// ============================================================================
// UNIVERSAL SEEDED ARCHITECTURAL INTERIOR ENGINE (ZERO REPETITIVE PRESETS!)
// Every building derives unique dimensions, staircase side, floorplan layout,
// wall/floor material palette, ceiling fixtures, furniture clusters & venue props.
// ============================================================================
function buildProceduralUniqueInterior(
  type: InteriorArchetype,
  textures: ProceduralTextureBundle,
  seed: number,
  customLabel?: string,
  geoContext?: GeographicInteriorContext
): InteriorSceneHandle {
  const labelHash = (customLabel || '').split('').reduce((acc, ch) => (Math.imul(acc, 31) + ch.charCodeAt(0)) | 0, 0);
  const uniqueSeed = (seed * 97 + type.length * 41 + labelHash) >>> 0;
  const rand = seededRand(uniqueSeed);
  const venueTheme = detectSpecializedVenueTheme(customLabel) ?? (
    type === 'supermarket' ? 'supermarket' :
    type === 'hospital' ? 'hospital' :
    type === 'tech-store' ? 'electronics' :
    type === 'arcade' ? 'arcade' :
    type === 'office' ? 'office' :
    type === 'airport' ? 'airport' :
    type === 'airplane-cabin' ? 'airplane-cabin' :
    type === 'school' ? 'school' :
    type === 'hotel' ? 'hotel' :
    type === 'bank' ? 'bank' :
    type === 'mall' ? 'mall' :
    type === 'cinema' ? 'cinema' :
    null
  );

  // Coordinate- & Biome-Driven Procedural Interior Blueprint (Hut, Industrial, Minimalist)
  const blueprint = resolveProceduralInteriorBlueprint(type, seed, geoContext, customLabel);
  const isNamedBrandChain =
    venueTheme === 'ikea' ||
    venueTheme === 'apple-store' ||
    venueTheme === 'supermarket' ||
    venueTheme === 'coffee-chain' ||
    venueTheme === 'diner' ||
    venueTheme === 'fast-food' ||
    venueTheme === 'restaurant' ||
    venueTheme === 'gym' ||
    venueTheme === 'cinema' ||
    venueTheme === 'mall' ||
    venueTheme === 'garage' ||
    venueTheme === 'petrol' ||
    venueTheme === 'electronics' ||
    venueTheme === 'apparel' ||
    venueTheme === 'bookstore' ||
    venueTheme === 'pharmacy' ||
    venueTheme === 'department-store' ||
    venueTheme === 'convenience' ||
    venueTheme === 'hardware' ||
    venueTheme === 'auto-showroom' ||
    venueTheme === 'transit-hub' ||
    venueTheme === 'market' ||
    venueTheme === 'hospital' ||
    venueTheme === 'school' ||
    venueTheme === 'hotel' ||
    venueTheme === 'bank' ||
    venueTheme === 'office' ||
    venueTheme === 'arcade' ||
    venueTheme === 'airport' ||
    venueTheme === 'airplane-cabin';
  const isMonumentLandmark =
    type === 'pyramid' || type === 'temple' || type === 'observatory' || type === 'museum' || type === 'library';
  // Activate full geographic procedural style generator for ALL non-chain, non-monument buildings (and any desert-hut portal)!
  const useGeoProceduralStyle = (!isNamedBrandChain && !isMonumentLandmark) || venueTheme === 'desert-hut';

  const group = new THREE.Group();
  group.name = `Interior_${type}_${blueprint.styleFamily}_${uniqueSeed}`;

  const isGrand =
    type === 'museum' ||
    type === 'temple' ||
    type === 'library' ||
    type === 'observatory' ||
    type === 'pyramid' ||
    type === 'office' ||
    venueTheme === 'mall' ||
    venueTheme === 'ikea' ||
    venueTheme === 'apple-store' ||
    venueTheme === 'supermarket' ||
    venueTheme === 'cinema' ||
    venueTheme === 'department-store' ||
    venueTheme === 'hardware' ||
    venueTheme === 'auto-showroom' ||
    venueTheme === 'transit-hub' ||
    venueTheme === 'market' ||
    venueTheme === 'hospital' ||
    venueTheme === 'school' ||
    venueTheme === 'hotel' ||
    venueTheme === 'office' ||
    venueTheme === 'airport';

  const floorCount = useGeoProceduralStyle
    ? blueprint.floorCount
    : venueTheme === 'cinema' || venueTheme === 'petrol' || venueTheme === 'apple-store' ||
      venueTheme === 'electronics' || venueTheme === 'apparel' || venueTheme === 'bookstore' ||
      venueTheme === 'pharmacy' || venueTheme === 'convenience' || venueTheme === 'hardware' ||
      venueTheme === 'auto-showroom' || venueTheme === 'transit-hub' || venueTheme === 'market' || venueTheme === 'bank' || venueTheme === 'arcade' || venueTheme === 'airplane-cabin'
      ? 1
      : type === 'office' || venueTheme === 'mall' || venueTheme === 'department-store' ||
        venueTheme === 'ikea' || venueTheme === 'hospital' || venueTheme === 'school' ||
        venueTheme === 'hotel' || venueTheme === 'office' || (type === 'penthouse' && rand() > 0.5)
        ? 3
        : 2;

  // Retail interiors use real building footprints, not the tiny generic-room
  // defaults. Dimensions are metres at the 1 unit = 1 metre world scale.
  const venueFootprint: Record<Exclude<SpecializedVenueTheme, null>, [number, number]> = {
    ikea: [112, 78], 'apple-store': [48, 34], supermarket: [92, 66],
    'coffee-chain': [28, 22], diner: [34, 26], 'fast-food': [30, 24],
    restaurant: [42, 30], gym: [62, 44], cinema: [74, 58], mall: [148, 112],
    garage: [76, 58], petrol: [38, 30], electronics: [78, 54],
    apparel: [58, 42], bookstore: [42, 32], pharmacy: [34, 26],
    'department-store': [108, 78], convenience: [28, 22],
    hardware: [96, 72], 'auto-showroom': [92, 64],
    'transit-hub': [116, 72], market: [58, 42],
    hospital: [118, 86], school: [96, 72], hotel: [104, 82],
    bank: [46, 34], office: [124, 88], arcade: [56, 38], airport: [180, 120], 'airplane-cabin': [18, 42], 'desert-hut': [18, 14],
  };
  const W = venueTheme
    ? venueFootprint[venueTheme][0]
    : useGeoProceduralStyle
      ? blueprint.width
      : Math.round((isGrand ? 36 + rand() * 10 : 22 + rand() * 8) * 2) / 2;
  const D = venueTheme
    ? venueFootprint[venueTheme][1]
    : useGeoProceduralStyle
      ? blueprint.depth
      : Math.round((isGrand ? 30 + rand() * 8 : 18 + rand() * 8) * 2) / 2;
  const FH = useGeoProceduralStyle
    ? blueprint.floorHeight
    : isGrand
      ? 4.5 + Math.round(rand() * 5) * 0.1
      : 4.0 + Math.round(rand() * 5) * 0.1;
  const totalH = FH * floorCount;

  // Seeded architectural variations: staircase side (+1 East OR -1 West), floorplan style (0..3)
  const stairSide: 1 | -1 = rand() < 0.5 ? 1 : -1;
  const layoutStyle = Math.floor(rand() * 4); // 0=Open Atrium, 1=Partitioned Suites, 2=Loft Beams, 3=Columned Skylight

  const disposableTextures: THREE.Texture[] = [];
  const animatedPeople: Array<{
    group: THREE.Group;
    head: THREE.Object3D;
    leftArm: THREE.Object3D;
    rightArm: THREE.Object3D;
    phase: number;
    role: 'wave' | 'talk' | 'read' | 'type' | 'workout' | 'eat' | 'serve' | 'cook' | 'customer-route' | 'venue-visitor';
    route?: Array<{ x: number; y: number; z: number; task: 'browse' | 'checkout' | 'service' | 'refuel' | 'exercise' | 'eat' }>;
    routeIndex: number;
    taskTimer: number;
    lastTaskTime?: number;
  }> = [];
  const flickeringLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  const rotatingMeshes: Array<{ obj: THREE.Object3D; speed: number }> = [];
  const allBubbles: THREE.Mesh[] = [];
  const allFans: THREE.Group[] = [];

  // 10 Rich Textured Architectural & Home Style Presets (ZERO flat untextured surfaces!)
  const palettes = [
    { name: 'Warm Oak & Stucco', wallTex: textures.stuccoWall, wallCol: '#ede5d8', accentCol: '#2b3d52', floorTex: textures.woodFloor, floorCol: '#ffffff', trimCol: '#4a3222', ceilCol: '#242c38', accentHex: '#f59e0b' },
    { name: 'Exposed Brick Loft', wallTex: textures.brick, wallCol: '#d9c5b8', accentCol: '#1f2937', floorTex: textures.woodFloor, floorCol: '#d4b896', trimCol: '#292524', ceilCol: '#1e242e', accentHex: '#fb923c' },
    { name: 'Marble & Brass', wallTex: textures.stuccoWall, wallCol: '#f1f0ec', accentCol: '#1e3a5f', floorTex: textures.tileFloor, floorCol: '#f5f4f0', trimCol: '#57422c', ceilCol: '#1c2434', accentHex: '#eab308' },
    { name: 'Nordic Birch Studio', wallTex: textures.stuccoWall, wallCol: '#eef2f6', accentCol: '#254d47', floorTex: textures.woodFloor, floorCol: '#efe0c4', trimCol: '#785a3a', ceilCol: '#2d3748', accentHex: '#34d399' },
    { name: 'Modern Slate & Glass', wallTex: textures.concrete, wallCol: '#d5dde6', accentCol: '#0f172a', floorTex: textures.officeCarpet, floorCol: '#e2e8f0', trimCol: '#334155', ceilCol: '#161f2e', accentHex: '#38bdf8' },
    { name: 'Terracotta Villa', wallTex: textures.stuccoWall, wallCol: '#f0dfd0', accentCol: '#7c2d12', floorTex: textures.tileFloor, floorCol: '#e6d3bd', trimCol: '#4a2e1d', ceilCol: '#2e221b', accentHex: '#f97316' },
    { name: 'Mid-Century Walnut & Olive', wallTex: textures.stuccoWall, wallCol: '#eae4d7', accentCol: '#3f4f3a', floorTex: textures.woodFloor, floorCol: '#c69c72', trimCol: '#3d2616', ceilCol: '#26231f', accentHex: '#eab308' },
    { name: 'Coastal Driftwood & Linen', wallTex: textures.stuccoWall, wallCol: '#f4f6f8', accentCol: '#1e4e68', floorTex: textures.woodFloor, floorCol: '#e5dac9', trimCol: '#6e5d4f', ceilCol: '#283645', accentHex: '#38bdf8' },
    { name: 'Bohemian Artisan Studio', wallTex: textures.brick, wallCol: '#e4cfc0', accentCol: '#6b2d5c', floorTex: textures.woodFloor, floorCol: '#cfa87e', trimCol: '#4a2c1d', ceilCol: '#2b1e28', accentHex: '#f472b6' },
    { name: 'Kyoto Hinoki & Zen', wallTex: textures.stuccoWall, wallCol: '#ebe6dc', accentCol: '#2c3e35', floorTex: textures.woodFloor, floorCol: '#e3c998', trimCol: '#4f3824', ceilCol: '#232924', accentHex: '#a3e635' },
  ];
  const pal = palettes[Math.floor(rand() * palettes.length)];

  const woodMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, roughness: 0.46, metalness: 0.06 });
  const tileMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, roughness: 0.28, metalness: 0.12 });
  const carpetMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, roughness: 0.88, metalness: 0.03 });
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.mountainRock, color: '#d8d0c4', roughness: 0.82 });
  const sandStoneMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#d8bc8a', roughness: 0.88 });
  const metalMat = new THREE.MeshStandardMaterial({ map: textures.metal, roughness: 0.28, metalness: 0.84 });
  const corrMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#cbd5e1', roughness: 0.42, metalness: 0.65 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.24, metalness: 0.88 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: pal.trimCol, roughness: 0.58 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.08,
    metalness: 0.18,
    transparent: true,
    opacity: 0.25,
  });

  // Override floor & wall materials for strongly themed buildings or real-world venues
  let floorMat: THREE.MeshStandardMaterial;
  let wallMat: THREE.MeshStandardMaterial;
  let accentWallMat: THREE.MeshStandardMaterial;
  let accentHex = pal.accentHex;

  if (useGeoProceduralStyle) {
    const bp = blueprint.palette;
    floorMat = new THREE.MeshStandardMaterial({
      map: textures[bp.floorKey] as THREE.Texture,
      color: bp.floorColor,
      roughness: bp.floorRoughness,
      metalness: blueprint.styleFamily === 'industrial' ? 0.14 : 0.04,
    });
    wallMat = new THREE.MeshStandardMaterial({
      map: textures[bp.wallKey] as THREE.Texture,
      color: bp.wallColor,
      roughness: bp.wallRoughness,
      metalness: blueprint.styleFamily === 'industrial' ? 0.22 : 0.03,
    });
    accentWallMat = new THREE.MeshStandardMaterial({
      map: textures[bp.accentWallKey] as THREE.Texture,
      color: bp.accentWallColor,
      roughness: bp.wallRoughness,
      metalness: blueprint.styleFamily === 'industrial' ? 0.28 : 0.05,
    });
    accentHex = bp.accentHex;
  } else if (venueTheme === 'apple-store') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#e7e9ec', roughness: 0.30, metalness: 0.05 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#f5f6f7', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#e1e6eb', roughness: 0.62 });
    accentHex = '#9bc9e8';
  } else if (venueTheme === 'ikea') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#cbd5e1', roughness: 0.55 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#1d4ed8', roughness: 0.48, metalness: 0.25 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#facc15', roughness: 0.55 });
    accentHex = '#facc15';
  } else if (venueTheme === 'supermarket' || venueTheme === 'department-store' || venueTheme === 'convenience') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#eef2f6', roughness: 0.3 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#f1f5f9', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#b91c1c', roughness: 0.45 });
    accentHex = '#ef4444';
  } else if (venueTheme === 'electronics') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#dfe5e9', roughness: 0.28 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#eef2f5', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#263b50', roughness: 0.34, metalness: 0.48 });
    accentHex = '#38bdf8';
  } else if (venueTheme === 'apparel') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#c9b99f', roughness: 0.52 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e9e5df', roughness: 0.78 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#6b7280', roughness: 0.7 });
    accentHex = '#c084fc';
  } else if (venueTheme === 'bookstore') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#9b7658', roughness: 0.72 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e4d7c6', roughness: 0.82 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#5b3927', roughness: 0.8 });
    accentHex = '#d6a56f';
  } else if (venueTheme === 'pharmacy') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#edf3f1', roughness: 0.32 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#f4f7f6', roughness: 0.76 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#d9e8e5', roughness: 0.66 });
    accentHex = '#14b8a6';
  } else if (venueTheme === 'hardware' || venueTheme === 'auto-showroom') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#aeb6bd', roughness: 0.78 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#d6dce1', roughness: 0.62, metalness: 0.18 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#475569', roughness: 0.7 });
    accentHex = '#f59e0b';
  } else if (venueTheme === 'airport') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#cbd5df', roughness: 0.26 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#edf2f6', roughness: 0.76 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#35536b', roughness: 0.34, metalness: 0.48 });
    accentHex = '#38bdf8';
  } else if (venueTheme === 'airplane-cabin') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#4b5563', roughness: 0.92 });
    wallMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.82 });
    accentWallMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.62 });
    accentHex = '#60a5fa';
  } else if (venueTheme === 'arcade') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#202334', roughness: 0.38 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#24283b', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#172033', roughness: 0.28, metalness: 0.42 });
    accentHex = '#ec4899';
  } else if (venueTheme === 'hospital' || venueTheme === 'school' || venueTheme === 'hotel' || venueTheme === 'bank' || venueTheme === 'office') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: venueTheme === 'hospital' ? '#e5eeeb' : '#d9dfe5', roughness: 0.36 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'hotel' ? '#e6d8c7' : '#edf0f2', roughness: 0.78 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: venueTheme === 'hotel' ? '#72533c' : '#607b89', roughness: 0.62 });
    accentHex = venueTheme === 'hospital' ? '#14b8a6' : venueTheme === 'school' ? '#eab308' : '#60a5fa';
  } else if (type === 'shop' || venueTheme === 'petrol') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#dce1e5', roughness: 0.38 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e8e9e7', roughness: 0.76 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#475569', roughness: 0.62 });
    accentHex = '#f59e0b';
  } else if (venueTheme === 'coffee-chain') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#b8946e', roughness: 0.45 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.brick, color: '#d4b8a8', roughness: 0.8 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#064e3b', roughness: 0.65 });
    accentHex = '#10b981';
  } else if (venueTheme === 'fast-food' || venueTheme === 'restaurant') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: venueTheme === 'fast-food' ? '#e7e5e4' : '#c8b6a6', roughness: 0.38 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'fast-food' ? '#f5f5f4' : '#e7d8c8', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'fast-food' ? '#b91c1c' : '#36534b', roughness: 0.58 });
    accentHex = venueTheme === 'fast-food' ? '#facc15' : '#d6a56f';
  } else if (venueTheme === 'diner') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#e2e8f0', roughness: 0.25 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#fef2f2', roughness: 0.65 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#dc2626', roughness: 0.5 });
    accentHex = '#f43f5e';
  } else if (venueTheme === 'gym') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.asphalt, color: '#334155', roughness: 0.85 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#475569', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#0f172a', roughness: 0.45 });
    accentHex = '#22d3ee';
  } else if (venueTheme === 'cinema') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#450a0a', roughness: 0.92 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#1e1b4b', roughness: 0.9 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#0f172a', roughness: 0.9 });
    accentHex = '#f59e0b';
  } else if (venueTheme === 'garage') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.asphalt, color: '#64748b', roughness: 0.82 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#94a3b8', roughness: 0.82 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#334155', roughness: 0.78 });
    accentHex = '#facc15';
  } else if (type === 'pyramid') {
    floorMat = sandStoneMat;
    wallMat = sandStoneMat;
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#b58d52', roughness: 0.86 });
    accentHex = '#eab308';
  } else if (type === 'chalet' || type === 'barn') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#b88f64', roughness: 0.65 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.bark, color: '#7c5233', roughness: 0.84 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.mountainRock, color: '#6b6560', roughness: 0.86 });
    accentHex = '#fb923c';
  } else if (type === 'office' || type === 'penthouse' || type === 'observatory') {
    floorMat = type === 'office' ? tileMat : new THREE.MeshStandardMaterial({ map: pal.floorTex, color: pal.floorCol, roughness: 0.34 });
    wallMat = new THREE.MeshStandardMaterial({ map: pal.wallTex, color: type === 'observatory' ? '#24354f' : pal.wallCol, roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: pal.accentCol, roughness: 0.64 });
    accentHex = '#38bdf8';
  } else {
    floorMat = new THREE.MeshStandardMaterial({ map: pal.floorTex, color: pal.floorCol, roughness: 0.45 });
    wallMat = new THREE.MeshStandardMaterial({ map: pal.wallTex, color: pal.wallCol, roughness: 0.78 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: pal.accentCol, roughness: 0.68 });
  }

  // ==================== ARCHITECTURAL SHELL (MULTI-FLOOR + SEEDED STAIRCASE SIDE + ATRIUM) ====================
  const floor1 = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor1.rotation.x = -Math.PI / 2;
  group.add(floor1);

  const stairZoneW = 3.8;
  const stairWidth = 2.75;
  const stairX = stairSide * (W / 2 - stairZoneW * 0.5);
  const mainSpanW = W - stairZoneW;
  const mainCenterX = -stairSide * (stairZoneW * 0.5);
  const railX = stairSide * (W / 2 - stairZoneW);
  const fHeights: number[] = [0];

  for (let fi = 1; fi < floorCount; fi++) {
    const fy = fi * FH;
    fHeights.push(fy + 0.13);
    const slabMat = type === 'office' && fi === 1 ? carpetMat : floorMat;

    if (layoutStyle === 0 && fi === 1 && !venueTheme) {
      // Open Double-Height Gallery Atrium: cut out a sunlit central balcony opening!
      const sideStrip = (mainSpanW - 5.2) * 0.5;
      const westWalk = new THREE.Mesh(new THREE.BoxGeometry(Math.max(2.4, sideStrip), 0.24, D), slabMat);
      westWalk.position.set(mainCenterX - mainSpanW * 0.5 + Math.max(2.4, sideStrip) * 0.5, fy, 0);
      const eastWalk = new THREE.Mesh(new THREE.BoxGeometry(Math.max(2.4, sideStrip), 0.24, D), slabMat);
      eastWalk.position.set(mainCenterX + mainSpanW * 0.5 - Math.max(2.4, sideStrip) * 0.5, fy, 0);
      const northDeck = new THREE.Mesh(new THREE.BoxGeometry(mainSpanW, 0.24, D * 0.36), slabMat);
      northDeck.position.set(mainCenterX, fy, -D * 0.32);
      const southDeck = new THREE.Mesh(new THREE.BoxGeometry(mainSpanW, 0.24, D * 0.28), slabMat);
      southDeck.position.set(mainCenterX, fy, D * 0.36);
      group.add(westWalk, eastWalk, northDeck, southDeck);

      // Glass atrium railing framing the central void
      const atriumRailN = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.0, 0.08), glassMat);
      atriumRailN.position.set(mainCenterX, fy + 0.62, -D * 0.14);
      const atriumRailS = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.0, 0.08), glassMat);
      atriumRailS.position.set(mainCenterX, fy + 0.62, D * 0.22);
      group.add(atriumRailN, atriumRailS);
    } else {
      const fMain = new THREE.Mesh(new THREE.BoxGeometry(mainSpanW, 0.24, D), slabMat);
      fMain.position.set(mainCenterX, fy, 0);
      group.add(fMain);
    }

    const landingD = Math.max(2.6, (D - 7.2) * 0.5);
    const fNorth = new THREE.Mesh(new THREE.BoxGeometry(stairZoneW, 0.24, landingD), slabMat);
    fNorth.position.set(stairX, fy, -D / 2 + landingD * 0.5);
    const fSouth = new THREE.Mesh(new THREE.BoxGeometry(stairZoneW, 0.24, landingD), slabMat);
    fSouth.position.set(stairX, fy, D / 2 - landingD * 0.5);
    group.add(fNorth, fSouth);

    // Anchored stairwell safety railing
    const guardBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 7.2), darkWoodMat);
    guardBar.position.set(railX, fy + 1.05, 0);
    const guardGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 7.0), glassMat);
    guardGlass.position.set(railX, fy + 0.58, 0);
    group.add(guardBar, guardGlass);
    for (const gz of [-3.5, -1.75, 0, 1.75, 3.5]) {
      const gp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.02, 0.08), darkWoodMat);
      gp.position.set(railX, fy + 0.58, gz);
      group.add(gp);
    }

    // Walkable Staircase (cleanly separated Z-flight bounds so multi-floor flights never clip each other!)
    const zStart = fi % 2 === 1 ? 3.2 : -3.2;
    const zEnd = fi % 2 === 1 ? -3.2 : 3.2;
    const stairRunX = fi % 2 === 1 ? stairX : stairX - stairSide * 0.25;
    addWalkableStaircase(
      group,
      stairRunX,
      zStart,
      zEnd,
      (fi - 1) * FH + (fi > 1 ? 0.13 : 0),
      FH,
      stairWidth - 0.15,
      type === 'office' || venueTheme === 'garage' || (useGeoProceduralStyle && blueprint.styleFamily === 'industrial') ? metalMat : floorMat,
      type === 'office' || type === 'observatory' || venueTheme === 'ikea' || (useGeoProceduralStyle && blueprint.styleFamily === 'industrial') ? metalMat : darkWoodMat
    );
  }

  // Solid architectural ceiling tailored to coordinate-selected style (Hut thatch/vigas, Industrial trusses/HVAC, Minimalist coves)
  const ceilMat = venueTheme === 'apple-store'
    ? new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.86 })
    : useGeoProceduralStyle
      ? new THREE.MeshStandardMaterial({
        map: textures[blueprint.palette.ceilingKey] as THREE.Texture,
        color: blueprint.palette.ceilingColor,
        roughness: blueprint.styleFamily === 'hut' ? 0.95 : 0.82,
      })
    : new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: pal.ceilCol, roughness: 0.85 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = totalH;
  group.add(ceil);

  if (useGeoProceduralStyle) {
    buildStyleArchitecturalDetails({
      group,
      textures,
      blueprint,
      type,
      W,
      D,
      FH,
      totalH,
      floorCount,
      f2Y: fHeights[1] ?? 0,
      f3Y: fHeights[2] ?? (fHeights[1] ?? 0),
      stairSide,
      mainCenterX,
      mainSpanW,
      darkWoodMat,
      stoneMat,
      metalMat,
      goldMat,
      glassMat,
      disposableTextures,
      flickeringLights,
      rotatingMeshes,
      spawnNpc: () => {},
      makeArtworkTexture,
    });
  } else if (layoutStyle === 2 || type === 'chalet' || type === 'barn' || venueTheme === 'ikea') {
    const beamMat = venueTheme === 'ikea' || venueTheme === 'supermarket' ? metalMat : darkWoodMat;
    for (let bz = -D * 0.35; bz <= D * 0.35; bz += 3.8) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.8, 0.34, 0.28), beamMat);
      beam.position.set(0, totalH - 0.18, bz);
      group.add(beam);
    }
  } else if (layoutStyle === 3 || venueTheme === 'mall' || type === 'museum') {
    const skyMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#bae6fd',
      emissiveIntensity: 0.9,
      roughness: 0.15,
    });
    const skylight = new THREE.Mesh(new THREE.BoxGeometry(W * 0.48, 0.12, D * 0.52), skyMat);
    skylight.position.set(mainCenterX * 0.5, totalH - 0.08, 0);
    group.add(skylight);
  }

  // Brand-specific shell: an Apple flagship is a transparent glass pavilion, not a
  // domestic room with opaque plaster walls and curtained windows.
  if (venueTheme === 'apple-store') {
    const pavilionGlass = new THREE.MeshPhysicalMaterial({
      color: '#dceaf4', roughness: 0.08, metalness: 0.18,
      transparent: true, opacity: 0.22, transmission: 0.32,
      thickness: 0.08, clearcoat: 1, side: THREE.DoubleSide,
    });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#aeb8c2', roughness: 0.28, metalness: 0.84 });
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.12), pavilionGlass);
    rearGlass.position.set(0, totalH / 2, -D / 2);
    const leftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, totalH, D), pavilionGlass);
    leftGlass.position.set(-W / 2, totalH / 2, 0);
    const rightGlass = leftGlass.clone();
    rightGlass.position.x = W / 2;
    const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5 - 1.25, totalH, 0.12), pavilionGlass);
    frontLeft.position.set(-W * 0.25 - 0.62, totalH / 2, D / 2);
    const frontRight = frontLeft.clone();
    frontRight.position.x = W * 0.25 + 0.62;
    group.add(rearGlass, leftGlass, rightGlass, frontLeft, frontRight);
    for (let x = -W / 2; x <= W / 2 + 0.01; x += 3.2) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.075, totalH, 0.16), frameMat);
      mullion.position.set(x, totalH / 2, D / 2);
      group.add(mullion);
    }
    for (const z of [-D / 2, D / 2]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(W, 0.14, 0.20), frameMat);
      beam.position.set(0, totalH - 0.07, z);
      group.add(beam);
    }
    for (const x of [-W / 2, W / 2]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.16, totalH, 0.16), frameMat);
      mullion.position.set(x, totalH / 2, 0);
      group.add(mullion);
    }
    // Paired automatic glass entrance leaves and slim pull handles.
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.12, Math.min(2.65, totalH * 0.68), 0.045), pavilionGlass);
      door.position.set(side * 0.57, Math.min(2.65, totalH * 0.68) * 0.5, D / 2 - 0.035);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), frameMat);
      handle.position.set(side * 0.15, 1.28, D / 2 + 0.025);
      group.add(door, handle);
    }
  } else {
    // Solid architectural perimeter walls for conventional enclosed buildings.
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.36), accentWallMat);
    backWall.position.set(0, totalH / 2, -D / 2);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, totalH, D), wallMat);
    leftWall.position.set(-W / 2, totalH / 2, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, totalH, D), wallMat);
    rightWall.position.set(W / 2, totalH / 2, 0);
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(W, totalH, 0.36), wallMat);
    frontWall.position.set(0, totalH / 2, D / 2);
    group.add(backWall, leftWall, rightWall, frontWall);
  }

  // Architectural framed backlit windows with drapes/blinds (skipped in museum/library so ZERO paintings or bookcases ever clip a window, and skipped in huts/cinemas/pyramids/garages!)
  const hideSideWindows =
    venueTheme === 'apple-store' ||
    type === 'pyramid' ||
    type === 'barn' ||
    type === 'museum' ||
    type === 'library' ||
    venueTheme === 'cinema' ||
    venueTheme === 'garage' ||
    venueTheme === 'desert-hut' ||
    (useGeoProceduralStyle && blueprint.styleFamily === 'hut');
  if (!hideSideWindows) {
    const dayViewMat = new THREE.MeshStandardMaterial({
      color: type === 'observatory' ? '#1e3a5f' : '#e0f2fe',
      emissive: type === 'observatory' ? '#38bdf8' : '#fef3c7',
      emissiveIntensity: 0.42,
      roughness: 0.14,
      metalness: 0.2,
    });
    const drapeColors = ['#475569', '#7c2d12', '#1e3a5f', '#3f6212', '#581c87', '#78350f'];
    const drapeMat = new THREE.MeshStandardMaterial({
      color: drapeColors[Math.floor(rand() * drapeColors.length)],
      roughness: 0.88,
    });
    const windowSide = -stairSide;
    for (let fi = 0; fi < floorCount; fi++) {
      const wy = fi * FH + 2.25;
      for (const wz of [-D * 0.24, D * 0.24]) {
        const wg = new THREE.Group();
        wg.position.set(windowSide * (W / 2 - 0.22), wy, wz);
        wg.rotation.y = windowSide > 0 ? -Math.PI / 2 : Math.PI / 2;
        const pane = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.25, 0.08), dayViewMat);
        const sill = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.14, 0.26), darkWoodMat);
        sill.position.y = -1.16;
        const mulV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.25, 0.14), darkWoodMat);
        const drapeL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.5, 0.16), drapeMat);
        drapeL.position.set(-2.0, 0, 0.08);
        const drapeR = drapeL.clone();
        drapeR.position.x = 2.0;
        wg.add(pane, sill, mulV, drapeL, drapeR);
        group.add(wg);
      }
    }
  }

  // Lighting + Seeded Ceiling Pendant Chandeliers per floor
  const lightHex = useGeoProceduralStyle
    ? blueprint.palette.lightHex
    : venueTheme === 'cinema'
      ? '#6366f1'
      : venueTheme === 'gym' || venueTheme === 'supermarket' || type === 'office'
        ? '#f0f9ff'
        : type === 'pyramid' || type === 'chalet' || type === 'barn'
          ? '#ffbe6b'
          : '#fff4e0';

  for (let fi = 0; fi < floorCount; fi++) {
    const isHutLit = (useGeoProceduralStyle && blueprint.styleFamily === 'hut') || venueTheme === 'desert-hut';
    const pt = new THREE.PointLight(
      lightHex,
      venueTheme === 'cinema' ? 16 : isHutLit ? 22 : 32,
      34,
      1.2
    );
    pt.position.set(isHutLit ? 0 : mainCenterX * 0.6, fi * FH + FH - 0.7, 0);
    group.add(pt);
    if (venueTheme !== 'cinema' && !isHutLit && type !== 'pyramid' && !(useGeoProceduralStyle && blueprint.styleFamily === 'minimalist')) {
      addCeilingPendant(group, mainCenterX * 0.6, (fi + 1) * FH, -D * 0.18, metalMat, lightHex, uniqueSeed + fi);
      addCeilingPendant(group, mainCenterX * 0.6, (fi + 1) * FH, D * 0.18, metalMat, lightHex, uniqueSeed + fi);
    }
  }

  addExitDoorMarker(group, D, disposableTextures);

  // Seeded Multi-Room Partition Wall for Layout Style 1 on residential/office/cafe floors
  if (layoutStyle === 1 && !venueTheme && (type === 'house' || type === 'apartment' || type === 'office' || type === 'penthouse')) {
    addPartitionWithArchway(group, mainCenterX, 0, -0.6, mainSpanW - 0.8, FH, 0, wallMat, darkWoodMat);
    if (floorCount >= 2) {
      addPartitionWithArchway(group, mainCenterX, fHeights[1], 0.5, mainSpanW - 0.8, FH - 0.15, 0, wallMat, darkWoodMat);
    }
  }

  // NPC Spawner Helper
  const skinTones = ['#f5cba7', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  const hairTones = ['#1c1917', '#451a03', '#78350f', '#b4833e', '#64748b'];
  const shirtTones = ['#2563eb', '#0f766e', '#b91c1c', '#d97706', '#6366f1', '#1e293b', '#be123c', '#059669'];

  const spawnNpc = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    seated: boolean,
    role: 'wave' | 'talk' | 'read' | 'type' | 'workout' | 'eat' | 'serve' | 'cook' | 'customer-route' | 'venue-visitor',
    shirtOverride?: string,
    route?: Array<{ x: number; y: number; z: number; task: 'browse' | 'checkout' | 'service' | 'refuel' | 'exercise' | 'eat' }>
  ) => {
    const p = createAnimatedPerson({
      shirtColor: shirtOverride || shirtTones[Math.floor(rand() * shirtTones.length)],
      pantsColor: '#1e293b',
      skinColor: skinTones[Math.floor(rand() * skinTones.length)],
      hairColor: hairTones[Math.floor(rand() * hairTones.length)],
      hairStyle: (['short', 'long', 'curly', 'bun'] as const)[Math.floor(rand() * 4)],
      seated,
    });
    p.group.position.set(x, y, z);
    p.group.rotation.y = rotY;
    group.add(p.group);
    animatedPeople.push({ group: p.group, head: p.head, leftArm: p.leftArm, rightArm: p.rightArm, phase: rand() * 6, role, route, routeIndex: 0, taskTimer: 1.4 });
  };

  // Header Signboard (skipped in vernacular huts so they have zero modern digital billboards!)
  const hideBillboard = venueTheme === 'desert-hut' || (useGeoProceduralStyle && blueprint.isVernacularNoBillboard);
  if (!hideBillboard) {
    const mainTitle = (
      customLabel ||
      (useGeoProceduralStyle ? `${blueprint.styleDisplayName} · ${type}` : `${type.toUpperCase()} · ${pal.name}`)
    ).toUpperCase();
    const subTitle =
      venueTheme === 'ikea'
        ? 'SHOWROOM VIGNETTES · MARKET HALL · SWEDISH BISTRO'
        : venueTheme === 'apple-store'
          ? 'FLAGSHIP TECHNOLOGY SHOWROOM · GENIUS BAR · PRODUCT TABLES'
          : venueTheme === 'supermarket'
            ? 'FRESH PRODUCE · WAREHOUSE AISLES · EXPRESS CHECKOUT'
          : venueTheme === 'coffee-chain'
            ? 'ESPRESSO ROASTERY · PASTRY BAR · UPPER LOUNGE'
            : venueTheme === 'diner'
              ? 'ALL-DAY GRILL · CHROME COUNTER · VINYL BOOTHS'
              : venueTheme === 'gym'
                ? 'CARDIO DECK · FREE WEIGHTS · POWER RACKS'
                : venueTheme === 'cinema'
                  ? 'IMAX AUDITORIUM · DOLBY SURROUND · CONCESSIONS'
                  : venueTheme === 'mall'
                    ? 'GRAND ATRIUM · BOUTIQUE GALLERIA · SKY BALCONY'
                    : venueTheme === 'garage'
                      ? 'MULTI-LEVEL STRUCTURAL PARKING DECK'
                      : useGeoProceduralStyle
                        ? `${blueprint.styleDisplayName.toUpperCase()} · ${blueprint.biomeName.toUpperCase()}`
                        : `${floorCount} FLOORS · ${pal.name.toUpperCase()}`;

    const signTex = makeSignTexture(mainTitle, subTitle, '#0f172a', accentHex);
    disposableTextures.push(signTex);
    const signMesh = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.38, 0.14),
      new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: '#ffffff', emissiveIntensity: 0.55 })
    );
    signMesh.position.set(mainCenterX, 3.25, -D / 2 + 0.34);
    group.add(signMesh);
  }

  const f2Y = fHeights[1] ?? 0;
  const f3Y = fHeights[2] ?? f2Y;

  // ==================== COORDINATE- & BIOME-DRIVEN PROCEDURAL INTERIOR SYSTEM (HUT / INDUSTRIAL / MINIMALIST) ====================
  if (useGeoProceduralStyle) {
    populateProceduralStyleInterior({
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
      stairSide,
      mainCenterX,
      mainSpanW,
      darkWoodMat,
      stoneMat,
      metalMat,
      goldMat,
      glassMat,
      disposableTextures,
      flickeringLights,
      rotatingMeshes,
      spawnNpc,
      makeArtworkTexture,
    });
  } else if (venueTheme === 'ikea') {
    // Winding Showroom Room Pods (Living Room, Bedroom, Kitchen) + Warehouse Flat-Pack Racks!
    const yellowMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 });
    const blueMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.45 });
    const birchMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#f5e6cc', roughness: 0.5 });

    // Guided floor arrows
    for (let a = 0; a < 4; a++) {
      const arrow = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.02, 0.45), yellowMat);
      arrow.position.set(mainCenterX - 4 + a * 2.6, 0.02, 2.5 - a * 1.4);
      arrow.rotation.y = 0.4;
      group.add(arrow);
    }
    // Display Pod 1: Nordic Sofa & Rug Showroom
    const podRug = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.03, 4.0), blueMat);
    podRug.position.set(mainCenterX - 4.2, 0.02, -3.5);
    const displaySofa = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 1.05), new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.8 }));
    displaySofa.position.set(mainCenterX - 4.2, 0.36, -4.6);
    const displayTbl = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.42, 0.9), birchMat);
    displayTbl.position.set(mainCenterX - 4.2, 0.21, -3.1);
    group.add(podRug, displaySofa, displayTbl);

    // Display Pod 2: Flat-pack Warehouse Racks with cardboard boxes
    const boxMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#c49a6c', roughness: 0.85 });
    for (const rx of [mainCenterX + 2.4, mainCenterX + 5.8]) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.6, 8.2), metalMat);
      rack.position.set(rx, 1.8, -1.2);
      group.add(rack);
      for (let t = 0; t < 3; t++) {
        for (let k = 0; k < 4; k++) {
          const pack = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.55, 1.6), boxMat);
          pack.position.set(rx, 0.6 + t * 1.1, -4.2 + k * 2.0);
          group.add(pack);
        }
      }
    }
    // Floor 2: Swedish Meatball Café & Bedroom Displays
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 3.0), birchMat);
    bed.position.set(mainCenterX - 3.5, f2Y + 0.28, -3.0);
    const duvet = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.22, 2.2), blueMat);
    duvet.position.set(mainCenterX - 3.5, f2Y + 0.62, -2.6);
    const bistroBar = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.05, 1.2), birchMat);
    bistroBar.position.set(mainCenterX + 2.2, f2Y + 0.52, -4.5);
    group.add(bed, duvet, bistroBar);

    spawnNpc(mainCenterX - 3.5, 0, -1.8, 0.4, false, 'talk', '#facc15');
    spawnNpc(mainCenterX + 0.4, 0, 1.2, -0.5, false, 'wave', '#1d4ed8');
    spawnNpc(mainCenterX + 2.2, f2Y, -5.6, 0, false, 'wave', '#facc15');
  } else if (venueTheme === 'supermarket') {
    // Wide Tesco / Costco Warehouse Aisles + Checkout Lanes + Produce Island
    const aisleColors = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#ec4899', '#14b8a6'];
    const prodMats = aisleColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));
    const rackMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.42, metalness: 0.72 });

    for (let a = 0; a < 3; a++) {
      const ax = mainCenterX - 5.4 + a * 4.8;
      const gondola = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.4, 8.6), rackMat);
      gondola.position.set(ax, 1.2, -1.8);
      group.add(gondola);
      for (let tier = 0; tier < 3; tier++) {
        for (let slot = 0; slot < 8; slot++) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.78), prodMats[(a * 5 + tier + slot + uniqueSeed) % prodMats.length]);
          box.position.set(ax + (slot % 2 === 0 ? 0.45 : -0.45), 0.62 + tier * 0.66, -5.2 + slot * 1.0);
          group.add(box);
        }
      }
    }
    // 3 Express Checkout Conveyor Lanes near front exit
    const beltMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.65 });
    for (let lane = 0; lane < 3; lane++) {
      const lx = mainCenterX - 4.5 + lane * 4.2;
      const desk = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.95, 2.8), accentWallMat);
      desk.position.set(lx, 0.48, 4.8);
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 2.4), beltMat);
      belt.position.set(lx, 0.99, 4.8);
      group.add(desk, belt);
      spawnNpc(lx + 0.75, 0, 4.6, -Math.PI / 2, false, 'talk', '#1d4ed8');
    }
    spawnNpc(mainCenterX - 2.8, 0, -0.5, 0.6, false, 'talk');
    spawnNpc(mainCenterX + 1.8, 0, -2.5, -0.8, false, 'wave');
    spawnNpc(mainCenterX - 4.5, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#2563eb', [
      { x: mainCenterX - 5.4, y: 0, z: -1.8, task: 'browse' },
      { x: mainCenterX - 0.6, y: 0, z: -1.8, task: 'browse' },
      { x: mainCenterX + 4.2, y: 0, z: 4.6, task: 'checkout' },
    ]);
    // Floor 2 Stockroom & Staff Breakroom
    const cooler = createWaterCoolingUnit(textures);
    cooler.group.position.set(mainCenterX - 5.5, f2Y, -4.5);
    group.add(cooler.group);
    allBubbles.push(...cooler.bubbles);
    allFans.push(...cooler.fans);
  } else if (venueTheme === 'gym') {
    // Cardio Treadmills, Squat Racks, Free Weight Benches & Mirrored Wall!
    const rubberMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.75 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.16, metalness: 0.95 });
    const screenMat = new THREE.MeshStandardMaterial({ color: '#082f49', emissive: '#22d3ee', emissiveIntensity: 1.2 });

    // Row of 5 Treadmills
    for (let t = 0; t < 5; t++) {
      const tx = mainCenterX - 6.0 + t * 2.8;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.24, 2.4), rubberMat);
      deck.position.set(tx, 0.12, -3.5);
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.35, 0.16), chromeMat);
      post.position.set(tx, 0.78, -4.5);
      const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.42, 0.18), screenMat);
      consoleBox.position.set(tx, 1.48, -4.45);
      consoleBox.rotation.x = -0.35;
      group.add(deck, post, consoleBox);
      if (t % 2 === 0) spawnNpc(tx, 0.24, -3.4, Math.PI, false, 'workout', '#0ea5e9');
    }
    // Squat Racks & Barbell Benches
    for (let r = 0; r < 3; r++) {
      const rx = mainCenterX - 4.5 + r * 4.5;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.52, 1.85), rubberMat);
      bench.position.set(rx, 0.26, 2.2);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 8), chromeMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(rx, 1.25, 1.5);
      const plateL = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 12), rubberMat);
      plateL.rotation.z = Math.PI / 2;
      plateL.position.set(rx - 1.0, 1.25, 1.5);
      const plateR = plateL.clone();
      plateR.position.x = rx + 1.0;
      group.add(bench, bar, plateL, plateR);
    }
    spawnNpc(mainCenterX, 0, 2.8, Math.PI, false, 'workout', '#f43f5e');
    spawnNpc(mainCenterX - 6.0, 0, -1.9, Math.PI, false, 'venue-visitor', '#0ea5e9', [
      { x: mainCenterX - 6.0, y: 0, z: -3.4, task: 'exercise' },
      { x: mainCenterX - 0.4, y: 0, z: -3.4, task: 'exercise' },
      { x: mainCenterX + 4.0, y: 0, z: 2.2, task: 'exercise' },
    ]);
    // Floor 2 Yoga Mats & Hydro-Cooling Juice Bar
    const matCols = ['#ec4899', '#8b5cf6', '#10b981', '#38bdf8'];
    for (let m = 0; m < 4; m++) {
      const ym = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: matCols[m], roughness: 0.85 }));
      ym.position.set(mainCenterX - 4.5 + m * 2.8, f2Y + 0.02, -1.5);
      group.add(ym);
    }
  } else if (venueTheme === 'cinema') {
    // Giant Glowing Cinema Screen + Tiered Stadium Crimson Velvet Seats!
    const screenTex = makeArtworkTexture(uniqueSeed + 51, 'cinema');
    disposableTextures.push(screenTex);
    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(W - 4.5, FH - 0.8),
      new THREE.MeshStandardMaterial({ map: screenTex, emissiveMap: screenTex, emissive: '#ffffff', emissiveIntensity: 0.95 })
    );
    screenMesh.position.set(0, FH * 0.52, -D / 2 + 0.45);
    group.add(screenMesh);

    const velvetMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.88 });
    const stepMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#1e1b4b', roughness: 0.92 });
    for (let row = 0; row < 4; row++) {
      const rz = -1.2 + row * 2.2;
      const ry = row * 0.32;
      const riser = new THREE.Mesh(new THREE.BoxGeometry(W - 4.0, ry + 0.16, 2.1), stepMat);
      riser.position.set(0, (ry + 0.16) * 0.5, rz);
      group.add(riser);
      for (let col = -4; col <= 4; col++) {
        if (col === 0) continue; // Center aisle!
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.95, 0.72), velvetMat);
        seat.position.set(col * 1.45, ry + 0.58, rz);
        group.add(seat);
        if ((row + col + uniqueSeed) % 5 === 0) {
          spawnNpc(col * 1.45, ry + 0.16, rz - 0.12, Math.PI, true, 'read');
        }
      }
    }
  } else if (venueTheme === 'fast-food' || venueTheme === 'restaurant') {
    // Full quick-service restaurant: visible menu boards, order counter, kitchen pass,
    // pickup shelf, queue rails, tables, seated customers and staff performing tasks.
    const quick = venueTheme === 'fast-food';
    const steel = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.24, metalness: 0.82 });
    const counterMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: quick ? '#b91c1c' : '#36534b', roughness: 0.52 });
    const menuCanvas = document.createElement('canvas'); menuCanvas.width = 768; menuCanvas.height = 384;
    const mctx = menuCanvas.getContext('2d')!;
    mctx.fillStyle = '#111827'; mctx.fillRect(0, 0, 768, 384);
    mctx.fillStyle = quick ? '#facc15' : '#d6a56f'; mctx.font = 'bold 46px sans-serif'; mctx.fillText(quick ? 'TODAYS MENU' : 'KITCHEN MENU', 34, 62);
    const menuLines = quick ? ['CLASSIC BURGER     8.50', 'CRISPY CHICKEN     7.90', 'FRIES + DRINK      3.50', 'VEGGIE STACK       7.20', 'MILKSHAKE          3.20'] : ['ROASTED VEGETABLES  12', 'HOUSE PASTA         15', 'GRILLED FISH        18', 'SEASONAL SPECIAL    16', 'DESSERT             7'];
    mctx.font = '600 29px sans-serif'; mctx.fillStyle = '#f8fafc'; menuLines.forEach((line, i) => mctx.fillText(line, 38, 126 + i * 48));
    const menuTex = new THREE.CanvasTexture(menuCanvas); menuTex.colorSpace = THREE.SRGBColorSpace; disposableTextures.push(menuTex);
    for (let board = 0; board < 3; board++) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.95, 0.16), steel);
      frame.position.set(mainCenterX - 3.8 + board * 3.8, FH * 0.78, -D * 0.43);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(3.28, 1.72), new THREE.MeshBasicMaterial({ map: menuTex }));
      face.position.set(frame.position.x, frame.position.y, frame.position.z + 0.095);
      group.add(frame, face);
    }
    const counter = new THREE.Mesh(new THREE.BoxGeometry(W * 0.76, 1.08, 1.2), counterMat);
    counter.position.set(mainCenterX, 0.54, -D * 0.24);
    const top = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.12, 1.34), steel);
    top.position.set(mainCenterX, 1.12, -D * 0.24);
    group.add(counter, top);
    const pass = new THREE.Mesh(new THREE.BoxGeometry(W * 0.52, 0.12, 0.9), steel);
    pass.position.set(mainCenterX, 2.25, -D * 0.38); group.add(pass);
    // Kitchen equipment, hot holding lamps and pickup cubbies.
    for (let k = 0; k < 3; k++) {
      const fryer = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.35, 0.95), steel);
      fryer.position.set(mainCenterX - 3.3 + k * 2.8, 0.68, -D * 0.42); group.add(fryer);
      const lamp = new THREE.PointLight('#fbbf24', 5, 5); lamp.position.set(fryer.position.x, 2.0, fryer.position.z + 0.3); group.add(lamp);
    }
    for (let q = 0; q < 3; q++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.0, 8), steel);
      pole.position.set(mainCenterX - 3.5 + q * 3.5, 0.5, D * 0.1); group.add(pole);
    }
    const pickup = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.9, 0.7), counterMat);
    pickup.position.set(mainCenterX + W * 0.29, 0.45, -D * 0.1); group.add(pickup);
    // Table clusters and customers actually seated with eating gestures.
    for (let t = 0; t < 4; t++) {
      const tx = mainCenterX - 4.5 + (t % 2) * 8.5;
      const tz = -D * 0.02 + Math.floor(t / 2) * 4.2;
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.12, 20), steel);
      table.position.set(tx, 0.78, tz); group.add(table);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.72, 10), steel);
      stem.position.set(tx, 0.38, tz); group.add(stem);
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.42), new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.42 }));
      tray.position.set(tx, 0.9, tz); group.add(tray);
      const food = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshStandardMaterial({ color: quick ? '#b45309' : '#a16207', roughness: 0.9 }));
      food.scale.set(1.35, 0.65, 1); food.position.set(tx - 0.12, 1.02, tz); group.add(food);
      spawnNpc(tx - 0.9, 0, tz + 0.75, Math.PI, true, 'eat');
      if (t % 2 === 0) spawnNpc(tx + 0.9, 0, tz - 0.75, 0, true, 'talk');
    }
    spawnNpc(mainCenterX - 1.8, 0, -D * 0.3, 0, false, 'serve', quick ? '#facc15' : '#36534b');
    spawnNpc(mainCenterX + 1.8, 0, -D * 0.3, 0, false, 'cook', '#f8fafc');
    spawnNpc(mainCenterX + W * 0.29, 0, -D * 0.02, Math.PI, false, 'wave', '#facc15');
    spawnNpc(mainCenterX - W * 0.24, 0, D * 0.39, 0, false, 'customer-route', '#2563eb');
    spawnNpc(mainCenterX + W * 0.24, 0, D * 0.39, Math.PI, false, 'customer-route', '#0f766e');
  } else if (venueTheme === 'diner') {
    // Classic Red-Vinyl Booths, Chrome Counter & Jukebox!
    const redVinyl = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.32, metalness: 0.12 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.15, metalness: 0.95 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.05, 1.15), redVinyl);
    bar.position.set(mainCenterX, 0.525, -4.4);
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.1, 1.32), chromeMat);
    barTop.position.set(mainCenterX, 1.08, -4.4);
    group.add(bar, barTop);
    for (let s = -2; s <= 2; s++) {
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.12, 12), redVinyl);
      stool.position.set(mainCenterX + s * 1.35, 0.72, -3.2);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.7, 8), chromeMat);
      leg.position.set(mainCenterX + s * 1.35, 0.35, -3.2);
      group.add(stool, leg);
    }
    // 3 Diner Booths along side wall
    for (let b = 0; b < 3; b++) {
      const bz = -3.2 + b * 3.4;
      const bx = mainCenterX - 4.4;
      const tbl = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 1.1), chromeMat);
      tbl.position.set(bx, 0.76, bz);
      const benchN = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.95, 0.55), redVinyl);
      benchN.position.set(bx, 0.48, bz - 0.95);
      const benchS = benchN.clone();
      benchS.position.z = bz + 0.95;
      group.add(tbl, benchN, benchS);
      if (b !== 1) spawnNpc(bx, 0, bz - 0.65, 0, true, 'talk');
    }
    spawnNpc(mainCenterX, 0, -5.5, 0, false, 'wave', '#ffffff');
  } else if (venueTheme === 'garage') {
    // Structural Concrete Pillars + Painted Bays + Parked Vehicles!
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
    const carCols = ['#dc2626', '#2563eb', '#f8fafc', '#0f766e', '#eab308'];
    for (let fl = 0; fl < floorCount; fl++) {
      const fy = fHeights[fl];
      for (let c = 0; c < 3; c++) {
        const px = mainCenterX - 5.0 + c * 4.5;
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.75, FH - 0.2, 0.75), wallMat);
        pillar.position.set(px, fy + (FH - 0.2) * 0.5, -2.5);
        group.add(pillar);
        // Parking bay line
        const line = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 4.6), stripeMat);
        line.position.set(px - 1.6, fy + 0.02, -4.6);
        group.add(line);
        if ((c + fl + uniqueSeed) % 2 === 0) {
          const carMat = new THREE.MeshStandardMaterial({ color: carCols[(c + fl + uniqueSeed) % carCols.length], roughness: 0.25, metalness: 0.65 });
          const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 4.2), carMat);
          body.position.set(px, fy + 0.55, -4.6);
          const cab = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.56, 2.2), new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.15, metalness: 0.8 }));
          cab.position.set(px, fy + 1.15, -4.8);
          group.add(body, cab);
        }
      }
    }
  } else if (venueTheme === 'mall') {
    // Grand 3-Level Shopping Centre Atrium with Marble Fountain, Boutique Fronts & Sky Gallery!
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.65, 20), tileMat);
    basin.position.set(mainCenterX, 0.325, -0.5);
    const waterDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(2.35, 2.35, 0.1, 18),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.45, roughness: 0.08 })
    );
    waterDisc.position.set(mainCenterX, 0.62, -0.5);
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 2.2, 10), glassMat);
    jet.position.set(mainCenterX, 1.72, -0.5);
    group.add(basin, waterDisc, jet);

    const shopCols = ['#1e3a8a', '#065f46', '#7f1d1d', '#581c87', '#92400e'];
    for (let fl = 0; fl < floorCount; fl++) {
      const fy = fHeights[fl];
      for (let b = 0; b < 3; b++) {
        const bz = -5.5 + b * 5.2;
        const bMat = new THREE.MeshStandardMaterial({ color: shopCols[(fl * 3 + b + uniqueSeed) % shopCols.length], roughness: 0.55 });
        const boutique = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.2, 4.2), bMat);
        boutique.position.set(mainCenterX - mainSpanW * 0.5 + 1.4, fy + 1.6, bz);
        const displayWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 3.4), glassMat);
        displayWin.position.set(mainCenterX - mainSpanW * 0.5 + 2.65, fy + 1.5, bz);
        group.add(boutique, displayWin);
      }
      spawnNpc(mainCenterX + (fl % 2 === 0 ? 2.4 : -2.2), fy, 2.4 - fl * 1.5, fl * 1.2, false, 'talk');
    }
    const cooler = createWaterCoolingUnit(textures);
    cooler.group.position.set(mainCenterX + 3.5, f3Y, -5.0);
    group.add(cooler.group);
    allBubbles.push(...cooler.bubbles);
    allFans.push(...cooler.fans);
  }
  // ==================== PROCEDURAL ARCHETYPE INTERIORS (FULLY VARIED PER SEED!) ====================
  else if (venueTheme === 'airport') {
    // Terminal concourse with check-in, security lanes, departure boards and gate seating.
    const counterMat = new THREE.MeshStandardMaterial({ color: '#d4dce4', roughness: 0.48, metalness: 0.18 });
    const screenMat = new THREE.MeshStandardMaterial({ color: '#10243a', emissive: '#0c2946', emissiveIntensity: 0.8, roughness: 0.22 });
    for (let i = 0; i < 12; i++) {
      const counter = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.2, 2.4), counterMat);
      counter.position.set(-W * 0.42 + i * W * 0.84 / 11, 0.6, -D * 0.34);
      const monitor = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.12), screenMat);
      monitor.position.set(counter.position.x, 1.65, -D * 0.34 - 0.2);
      group.add(counter, monitor);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(W * 0.58, 4.2, 0.2), screenMat);
    board.position.set(mainCenterX, 5.0, -D * 0.46);
    group.add(board);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 12; col++) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.62, 1.4), counterMat);
        seat.position.set(-W * 0.38 + col * W * 0.76 / 11, 0.42, -D * 0.05 + row * 4.0);
        group.add(seat);
      }
    }
    for (let lane = 0; lane < 4; lane++) {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.9, 7.0), darkWoodMat);
      belt.position.set(-W * 0.25 + lane * W * 0.17, 0.45, D * 0.27);
      group.add(belt);
    }
    spawnNpc(mainCenterX, 0, D * 0.38, Math.PI, false, 'talk', '#2563eb');
  }
  else if (venueTheme === 'airplane-cabin') {
    // Narrow passenger cabin with twin aisles, paired seats and overhead luggage bins.
    const seatMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.78 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.42, metalness: 0.24 });
    const seatGeo = new THREE.BoxGeometry(0.78, 1.05, 0.88);
    const seatCount = 24 * 6;
    const seats = new THREE.InstancedMesh(seatGeo, seatMat, seatCount);
    const dummy = new THREE.Object3D();
    let seatIndex = 0;
    for (let row = 0; row < 24; row++) {
      for (let col = 0; col < 6; col++) {
        const x = (col - 2.5) * 1.12 + (col >= 3 ? 0.65 : 0);
        dummy.position.set(x, 0.75, -D * 0.44 + row * (D * 0.88 / 23));
        dummy.rotation.y = Math.PI;
        dummy.updateMatrix();
        seats.setMatrixAt(seatIndex++, dummy.matrix);
      }
    }
    seats.instanceMatrix.needsUpdate = true;
    group.add(seats);
    for (const side of [-1, 1]) {
      const bin = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.62, D * 0.9), frameMat);
      bin.position.set(side * 4.7, 2.25, 0);
      group.add(bin);
    }
  }
  else if (venueTheme === 'arcade') {
    // Full-size arcade floor: cabinet rows, glowing screens, racing pods and a prize counter.
    const cabinetMat = new THREE.MeshStandardMaterial({ color: '#30394a', roughness: 0.32, metalness: 0.52 });
    const screenMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', emissive: '#2563eb', emissiveIntensity: 1.2, roughness: 0.2 });
    const neonMats = ['#ec4899', '#22d3ee', '#a78bfa', '#f59e0b'].map(
      (color) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, roughness: 0.28 })
    );
    const cabinetGeo = new THREE.BoxGeometry(1.15, 2.0, 0.9);
    const screenGeo = new THREE.BoxGeometry(0.88, 0.58, 0.07);
    const cabinets = new THREE.InstancedMesh(cabinetGeo, cabinetMat, 32);
    const screens = new THREE.InstancedMesh(screenGeo, screenMat, 32);
    const dummy = new THREE.Object3D();
    let index = 0;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 8; col++) {
        const x = -W * 0.36 + col * (W * 0.72 / 7);
        const z = -D * 0.28 + row * D * 0.5;
        dummy.position.set(x, 1.0, z);
        dummy.rotation.y = row === 0 ? 0 : Math.PI;
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cabinets.setMatrixAt(index, dummy.matrix);
        dummy.position.set(x, 1.65, z + (row === 0 ? 0.49 : -0.49));
        dummy.updateMatrix();
        screens.setMatrixAt(index, dummy.matrix);
        screens.setColorAt(index, new THREE.Color(neonMats[index % neonMats.length].color));
        index++;
      }
    }
    cabinets.count = index;
    screens.count = index;
    cabinets.instanceMatrix.needsUpdate = true;
    screens.instanceMatrix.needsUpdate = true;
    if (screens.instanceColor) screens.instanceColor.needsUpdate = true;
    group.add(cabinets, screens);
    const prizeCounter = new THREE.Mesh(new THREE.BoxGeometry(W * 0.38, 1.25, 2.0), cabinetMat);
    prizeCounter.position.set(mainCenterX, 0.62, D * 0.40);
    group.add(prizeCounter);
    for (let i = 0; i < 3; i++) {
      const racingPod = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.25, 3.2), neonMats[i]);
      racingPod.position.set(-W * 0.22 + i * W * 0.22, 0.62, 0);
      group.add(racingPod);
    }
    spawnNpc(mainCenterX, 0, D * 0.32, Math.PI, false, 'talk', '#ec4899');
  }
  else if (
    venueTheme === 'hospital' || venueTheme === 'school' || venueTheme === 'hotel' ||
    venueTheme === 'bank' || venueTheme === 'office'
  ) {
    // Large public and workplace interiors are built around their actual use.
    const isHospital = venueTheme === 'hospital';
    const isSchool = venueTheme === 'school';
    const isHotel = venueTheme === 'hotel';
    const isBank = venueTheme === 'bank';
    const baseMat = new THREE.MeshStandardMaterial({ color: isHotel ? '#9a795c' : '#c4cbd1', roughness: 0.72 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#34414d', roughness: 0.68 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#b7d8e6', roughness: 0.12, transparent: true, opacity: 0.38, transmission: 0.35 });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(Math.min(W * 0.32, 24), 1.12, 2.0), baseMat);
    counter.position.set(mainCenterX, 0.56, D * 0.36);
    group.add(counter);
    if (isHospital) {
      const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 4.1), darkMat);
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.34, 3.8), new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.92 }));
      for (let i = 0; i < 10; i++) {
        const x = -W * 0.32 + (i % 5) * W * 0.16;
        const z = -D * 0.25 + Math.floor(i / 5) * D * 0.42;
        const bed = new THREE.Group();
        const frame = bedFrame.clone();
        const pad = mattress.clone();
        frame.position.y = 0.62;
        pad.position.y = 0.88;
        const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 0.12), baseMat);
        headboard.position.set(0, 1.15, -1.95);
        bed.add(frame, pad, headboard);
        bed.position.set(x, 0, z);
        group.add(bed);
        const divider = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.3, 4.8), glass);
        divider.position.set(x + 1.55, 1.15, z);
        group.add(divider);
      }
      spawnNpc(mainCenterX, 0, D * 0.30, Math.PI, false, 'talk', '#0f766e');
    } else if (isSchool) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(W * 0.46, 2.4, 0.16), darkMat);
      board.position.set(mainCenterX, 2.2, -D * 0.42);
      group.add(board);
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 7; col++) {
          const x = mainCenterX - W * 0.30 + col * (W * 0.60 / 6);
          const z = -D * 0.20 + row * 5.8;
          const desk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 1.2), baseMat);
          desk.position.set(x, 0.82, z);
          const chair = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.8), darkMat);
          chair.position.set(x, 0.48, z + 1.1);
          group.add(desk, chair);
        }
      }
      spawnNpc(mainCenterX, 0, -D * 0.34, 0, false, 'talk', '#2563eb');
    } else if (isHotel) {
      const reception = new THREE.Mesh(new THREE.BoxGeometry(W * 0.26, 1.25, 2.2), darkMat);
      reception.position.set(mainCenterX, 0.62, -D * 0.28);
      group.add(reception);
      for (let i = 0; i < 6; i++) {
        const sofa = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 1.2), baseMat);
        sofa.position.set(-W * 0.28 + (i % 3) * W * 0.28, 0.38, D * 0.12 + Math.floor(i / 3) * 5);
        group.add(sofa);
      }
      for (let i = 0; i < 8; i++) {
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.12), darkMat);
        door.position.set(-W * 0.42 + i * W * 0.12, 1.2, -D * 0.44);
        group.add(door);
      }
      spawnNpc(mainCenterX, 0, -D * 0.22, Math.PI, false, 'talk', '#7c2d12');
    } else if (isBank) {
      for (let i = 0; i < 5; i++) {
        const teller = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 1.8), baseMat);
        teller.position.set(mainCenterX - 8.5 + i * 4.25, 0.6, -D * 0.24);
        const screen = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.55, 0.08), darkMat);
        screen.position.set(teller.position.x, 1.45, -D * 0.24 - 0.3);
        group.add(teller, screen);
      }
      for (let i = 0; i < 4; i++) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 8), baseMat);
        post.position.set(mainCenterX - 4.5 + i * 3.0, 0.5, D * 0.10);
        group.add(post);
      }
    } else {
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 9; col++) {
          const x = mainCenterX - W * 0.34 + col * (W * 0.68 / 8);
          const z = -D * 0.22 + row * 8.0;
          const desk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 1.8), baseMat);
          desk.position.set(x, 0.82, z);
          const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.62, 0.08), glass);
          monitor.position.set(x, 1.18, z - 0.42);
          group.add(desk, monitor);
        }
      }
      spawnNpc(mainCenterX, 0, D * 0.30, Math.PI, false, 'talk', '#475569');
    }
    const publicTaskRoute: Array<{ x: number; y: number; z: number; task: 'browse' | 'service' | 'eat' | 'checkout' }> =
      isHospital
        ? [
            { x: -W * 0.30, y: 0, z: -D * 0.25, task: 'service' },
            { x: W * 0.18, y: 0, z: -D * 0.25, task: 'service' },
            { x: mainCenterX, y: 0, z: D * 0.36, task: 'checkout' },
          ]
        : isSchool
          ? [
              { x: mainCenterX, y: 0, z: -D * 0.32, task: 'service' },
              { x: -W * 0.22, y: 0, z: -D * 0.12, task: 'browse' },
              { x: W * 0.22, y: 0, z: D * 0.12, task: 'browse' },
            ]
          : isHotel
            ? [
                { x: mainCenterX, y: 0, z: -D * 0.28 + 1.8, task: 'service' },
                { x: -W * 0.22, y: 0, z: D * 0.12, task: 'eat' },
                { x: W * 0.22, y: 0, z: D * 0.22, task: 'eat' },
              ]
            : isBank
              ? [
                  { x: mainCenterX - 8.5, y: 0, z: -D * 0.24 + 1.6, task: 'checkout' },
                  { x: mainCenterX, y: 0, z: -D * 0.24 + 1.6, task: 'checkout' },
                  { x: mainCenterX + 8.5, y: 0, z: -D * 0.24 + 1.6, task: 'checkout' },
                ]
              : [
                  { x: mainCenterX - W * 0.22, y: 0, z: -D * 0.22 + 1.8, task: 'service' },
                  { x: mainCenterX + W * 0.22, y: 0, z: -D * 0.22 + 1.8, task: 'service' },
                  { x: mainCenterX, y: 0, z: D * 0.12, task: 'browse' },
                ];
    spawnNpc(mainCenterX, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#477b78', publicTaskRoute);
  }
  else if (
    venueTheme === 'electronics' || venueTheme === 'apparel' || venueTheme === 'bookstore' ||
    venueTheme === 'pharmacy' || venueTheme === 'department-store' ||
    venueTheme === 'convenience' || venueTheme === 'hardware' || venueTheme === 'auto-showroom' ||
    venueTheme === 'transit-hub' || venueTheme === 'market'
  ) {
    // Category-correct retail floorplans: long aisles, realistic aisle widths,
    // perimeter shelving, checkout/service counters and product-specific displays.
    const isClothing = venueTheme === 'apparel';
    const isBook = venueTheme === 'bookstore';
    const isAuto = venueTheme === 'auto-showroom';
    const isTech = venueTheme === 'electronics';
    const isHome = venueTheme === 'hardware' || venueTheme === 'department-store';
    const isTransit = venueTheme === 'transit-hub';
    const isMarket = venueTheme === 'market';
    const shelfMat = new THREE.MeshStandardMaterial({
      color: isTech ? '#aeb8c2' : isClothing ? '#3b4149' : isBook ? '#76513a' : '#c4c8cc',
      roughness: 0.72, metalness: isTech ? 0.42 : 0.12,
    });
    const productMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 });
    const productColors = ['#d97706', '#2563eb', '#16a34a', '#dc6474', '#d6d3d1', '#7c3aed'];
    const shelfGeo = new THREE.BoxGeometry(0.72, 0.12, 5.2);
    const rackCount = isAuto || isTransit || isMarket ? 0 : Math.max(4, Math.floor(W / (isHome ? 10 : 8)));
    const aisleCount = isAuto || isTransit || isMarket ? 0 : Math.max(3, Math.floor(D / 12));
    const shelf = new THREE.InstancedMesh(shelfGeo, shelfMat, Math.max(1, rackCount * aisleCount * 5));
    const productGeo = new THREE.BoxGeometry(isBook ? 0.18 : isTech ? 0.42 : 0.5, isBook ? 0.28 : 0.42, isBook ? 0.7 : 0.55);
    const products = new THREE.InstancedMesh(productGeo, productMat, Math.max(1, rackCount * aisleCount * 18));
    const dummy = new THREE.Object3D();
    let shelfIndex = 0;
    let productIndex = 0;
    for (let aisle = 0; aisle < aisleCount; aisle++) {
      const z = -D * 0.32 + aisle * Math.min(12, D * 0.64 / Math.max(1, aisleCount - 1));
      for (let row = 0; row < rackCount; row++) {
        const x = -W * 0.34 + row * (W * 0.68 / Math.max(1, rackCount - 1));
        for (let level = 0; level < 5; level++) {
          dummy.position.set(x, 0.45 + level * 0.5, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          shelf.setMatrixAt(shelfIndex++, dummy.matrix);
        }
        for (let item = 0; item < 18; item++) {
          const col = item % 6;
          const rowInShelf = Math.floor(item / 6);
          dummy.position.set(x + (rowInShelf % 2 ? 0.5 : -0.5), 0.8 + rowInShelf * 0.66, z + (col - 2.5) * 0.58);
          dummy.scale.setScalar(0.82 + (item % 4) * 0.08);
          dummy.updateMatrix();
          products.setMatrixAt(productIndex, dummy.matrix);
          products.setColorAt(productIndex, new THREE.Color(productColors[item % productColors.length]));
          productIndex++;
        }
      }
    }
    shelf.count = shelfIndex;
    products.count = productIndex;
    shelf.instanceMatrix.needsUpdate = true;
    products.instanceMatrix.needsUpdate = true;
    if (products.instanceColor) products.instanceColor.needsUpdate = true;
    if (shelfIndex) group.add(shelf);
    if (productIndex) group.add(products);

    if (isClothing) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, W * 0.58, 10), shelfMat);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, 1.65, D * 0.36);
      group.add(rail);
      for (let i = 0; i < 14; i++) {
        const garment = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.25, 0.12), new THREE.MeshStandardMaterial({ color: productColors[i % productColors.length], roughness: 0.82 }));
        garment.position.set(-W * 0.26 + i * W * 0.52 / 13, 1.0, D * 0.36);
        group.add(garment);
      }
    } else if (isAuto) {
      const carPaints = ['#d7dde2', '#252a30', '#b3262d', '#244d76'].map(
        (color) => new THREE.MeshStandardMaterial({ color, metalness: 0.72, roughness: 0.22 })
      );
      for (let i = 0; i < 4; i++) {
        const car = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.25, 3.0), carPaints[i]);
        body.position.y = 0.72;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 2.65), new THREE.MeshPhysicalMaterial({ color: '#9bb8c7', roughness: 0.12, metalness: 0.28, transparent: true, opacity: 0.68 }));
        cabin.position.y = 1.72;
        car.add(body, cabin);
        car.position.set(-W * 0.28 + i * W * 0.18, 0, 0);
        group.add(car);
      }
    }

    if (isTransit) {
      // Station concourse: ticketing, fare gates, departure information and seating.
      const boardMat = new THREE.MeshStandardMaterial({ color: '#0b1d2b', emissive: '#0b3952', emissiveIntensity: 0.7, roughness: 0.3 });
      const board = new THREE.Mesh(new THREE.BoxGeometry(W * 0.42, 3.2, 0.24), boardMat);
      board.position.set(mainCenterX, FH * 0.78, -D * 0.43);
      group.add(board);
      for (let i = 0; i < 8; i++) {
        const gate = new THREE.Group();
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.05, 0.28), shelfMat);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: '#38bdf8', transparent: true, opacity: 0.55, roughness: 0.2 }));
        wing.position.set(0.58, 0.82, 0);
        gate.add(post, wing);
        gate.position.set(mainCenterX - 7 + i * 2, 0, -D * 0.12);
        group.add(gate);
      }
      for (let row = 0; row < 3; row++) {
        const bench = new THREE.Mesh(new THREE.BoxGeometry(W * 0.24, 0.42, 1.0), shelfMat);
        bench.position.set(mainCenterX - W * 0.27 + row * W * 0.27, 0.34, D * 0.24);
        group.add(bench);
      }
      for (let i = 0; i < 4; i++) {
        const kiosk = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.1, 0.8), productMat);
        kiosk.position.set(mainCenterX - 6 + i * 4, 1.05, D * 0.38);
        group.add(kiosk);
      }
    }
    if (isMarket) {
      // Open market hall with vendor counters and instanced produce, not supermarket aisles.
      const produceMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 });
      const produceGeo = new THREE.BoxGeometry(0.55, 0.42, 0.55);
      const produceInstances = new THREE.InstancedMesh(produceGeo, produceMat, 48);
      const produceDummy = new THREE.Object3D();
      let produceIndex = 0;
      for (let stall = 0; stall < 8; stall++) {
        const x = -W * 0.34 + (stall % 4) * W * 0.22;
        const z = -D * 0.24 + Math.floor(stall / 4) * D * 0.46;
        const counter = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.0, 3.2), shelfMat);
        counter.position.set(x, 0.5, z);
        group.add(counter);
        for (let crate = 0; crate < 6; crate++) {
          produceDummy.position.set(x - 1.8 + (crate % 3) * 1.8, 1.2, z - 0.65 + Math.floor(crate / 3) * 1.3);
          produceDummy.rotation.set(0, 0, 0);
          produceDummy.scale.setScalar(0.9 + (crate % 3) * 0.08);
          produceDummy.updateMatrix();
          produceInstances.setMatrixAt(produceIndex, produceDummy.matrix);
          produceInstances.setColorAt(produceIndex, new THREE.Color(productColors[crate % productColors.length]));
          produceIndex++;
        }
      }
      produceInstances.count = produceIndex;
      produceInstances.instanceMatrix.needsUpdate = true;
      if (produceInstances.instanceColor) produceInstances.instanceColor.needsUpdate = true;
      group.add(produceInstances);
    }

    if (!isTransit && !isMarket) {
      const serviceCounter = new THREE.Mesh(new THREE.BoxGeometry(Math.min(18, W * 0.22), 1.12, 1.6), darkWoodMat);
      serviceCounter.position.set(mainCenterX, 0.56, D * 0.40);
      group.add(serviceCounter);
      for (let i = 0; i < 4; i++) {
        const checkout = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 1.2), shelfMat);
        checkout.position.set(mainCenterX + (i - 1.5) * 3.4, 0.5, D * 0.44);
        group.add(checkout);
      }
    }
    spawnNpc(mainCenterX - W * 0.24, 0, D * 0.39, 0, false, 'customer-route', '#2563eb');
    spawnNpc(mainCenterX + W * 0.24, 0, D * 0.39, Math.PI, false, 'customer-route', '#0f766e');
    const retailTaskRoute: Array<{ x: number; y: number; z: number; task: 'browse' | 'service' | 'eat' | 'checkout' }> =
      isAuto
        ? [
            { x: -W * 0.28, y: 0, z: 1.8, task: 'browse' },
            { x: 0, y: 0, z: 1.8, task: 'browse' },
            { x: W * 0.28, y: 0, z: 1.8, task: 'browse' },
            { x: mainCenterX, y: 0, z: D * 0.40, task: 'service' },
          ]
        : isTransit
          ? [
              { x: mainCenterX - 5, y: 0, z: -D * 0.12, task: 'checkout' },
              { x: mainCenterX + 5, y: 0, z: -D * 0.12, task: 'checkout' },
              { x: mainCenterX, y: 0, z: D * 0.38, task: 'service' },
            ]
          : isMarket
            ? [
                { x: -W * 0.34, y: 0, z: -D * 0.24 + 2, task: 'browse' },
                { x: W * 0.10, y: 0, z: -D * 0.24 + 2, task: 'browse' },
                { x: -W * 0.12, y: 0, z: D * 0.22 + 2, task: 'checkout' },
              ]
            : [
                { x: -W * 0.30, y: 0, z: -D * 0.25, task: 'browse' },
                { x: 0, y: 0, z: -D * 0.25, task: 'browse' },
                { x: W * 0.30, y: 0, z: -D * 0.25, task: 'browse' },
                { x: mainCenterX, y: 0, z: D * 0.40, task: 'checkout' },
              ];
    spawnNpc(mainCenterX - W * 0.18, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#0f766e', retailTaskRoute);
  }
  else if (venueTheme === 'apple-store') {
    // Flagship technology showroom: no domestic sofas, kitchen counters or grocery shelving.
    const aluminum = new THREE.MeshStandardMaterial({
      color: '#c8cdd2', roughness: 0.27, metalness: 0.82,
      map: textures.metal, normalMap: getProceduralNormalMap(textures.metal),
    });
    const paleOak = new THREE.MeshStandardMaterial({
      color: '#d7bd98', roughness: 0.58, map: textures.woodFloor,
      normalMap: getProceduralNormalMap(textures.woodFloor),
    });
    const screen = new THREE.MeshPhysicalMaterial({
      color: '#162b40', emissive: '#183b5b', emissiveIntensity: 0.42,
      roughness: 0.12, metalness: 0.24, clearcoat: 1, clearcoatRoughness: 0.08,
    });
    const screenAccent = new THREE.MeshStandardMaterial({
      color: '#b9e7ff', emissive: '#54b8ff', emissiveIntensity: 0.65, roughness: 0.22,
    });
    const demoStandMat = new THREE.MeshStandardMaterial({ color: '#aab2ba', roughness: 0.28, metalness: 0.82 });
    const screenGlow = new THREE.MeshStandardMaterial({
      color: '#b7d9ef', emissive: '#6ab8ed', emissiveIntensity: 0.28,
      roughness: 0.28, metalness: 0.12,
    });
    const ceramic = new THREE.MeshStandardMaterial({ color: '#f4f5f6', roughness: 0.32, metalness: 0.12 });
    const graphite = new THREE.MeshStandardMaterial({ color: '#303943', roughness: 0.3, metalness: 0.7 });

    // Continuous pale stone floor with a subtle inlaid product-gallery grid.
    const inlayMat = new THREE.MeshStandardMaterial({ color: '#c9cdd0', roughness: 0.42, metalness: 0.18 });
    for (let x = -1; x <= 1; x++) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.008, D - 3), inlayMat);
      seam.position.set(mainCenterX + x * 5.2, 0.018, 0);
      group.add(seam);
    }

    // Four low, uninterrupted oak product tables with thin metal underframes.
    const tablePositions = [
      [mainCenterX - 5.4, -2.6], [mainCenterX + 5.4, -2.6],
      [mainCenterX - 5.4, 3.4], [mainCenterX + 5.4, 3.4],
    ] as const;
    const makeDevice = (
      x: number, z: number, kind: 'phone' | 'tablet' | 'laptop' | 'watch', variant: number
    ) => {
      const device = new THREE.Group();
      const bodyW = kind === 'phone' ? 0.34 : kind === 'tablet' ? 0.72 : kind === 'laptop' ? 1.18 : 0.34;
      const bodyD = kind === 'phone' ? 0.68 : kind === 'tablet' ? 0.92 : kind === 'laptop' ? 0.78 : 0.34;
      const bodyH = kind === 'watch' ? 0.11 : 0.055;
      const casing = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), variant % 2 ? aluminum : graphite);
      casing.position.y = 0.045;
      device.add(casing);

      if (kind === 'phone' || kind === 'tablet') {
        const glass = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.9, 0.018, bodyD * 0.91), screen);
        glass.position.y = 0.082;
        const cameraIsland = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.28, 0.009, 0.045), graphite);
        cameraIsland.position.set(0, 0.094, -bodyD * 0.40);
        const homeBar = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.24, 0.006, 0.018), ceramic);
        homeBar.position.set(0, 0.094, bodyD * 0.39);
        for (let tile = 0; tile < 4; tile++) {
          const tileMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.16, 0.008, bodyD * 0.10), screenAccent);
          tileMesh.position.set((tile % 2 ? 1 : -1) * bodyW * 0.22, 0.094, -bodyD * 0.08 + Math.floor(tile / 2) * bodyD * 0.18);
          device.add(tileMesh);
        }
        // Angled tethered stands lift each phone/tablet screen toward the visitor.
        const stand = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.72, 0.035, 0.12), demoStandMat);
        stand.position.set(0, 0.015, -bodyD * 0.28);
        stand.rotation.x = -0.16;
        device.add(glass, cameraIsland, homeBar, stand);
      } else if (kind === 'laptop') {
        const hinge = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.92, 0.035, 0.035), graphite);
        hinge.position.set(0, 0.12, -bodyD * 0.42);
        const display = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.94, 0.58, 0.045), aluminum);
        display.position.set(0, 0.39, -bodyD * 0.44);
        display.rotation.x = -0.12;
        const displayGlass = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.85, 0.49, 0.012), screen);
        displayGlass.position.set(0, 0.39, -bodyD * 0.405);
        displayGlass.rotation.x = -0.12;
        device.add(hinge, display, displayGlass);
      } else {
        const watchFace = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.25), screen);
        watchFace.position.y = 0.12;
        device.add(watchFace);
        for (const side of [-1, 1]) {
          const strap = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.18), graphite);
          strap.position.set(0, 0.09, side * 0.20);
          device.add(strap);
        }
      }
      device.position.set(x, 0.72, z);
      device.rotation.y = variant * 0.11;
      if (kind === 'phone' || kind === 'tablet') device.rotation.x = -0.12;
      group.add(device);
    };

    for (let i = 0; i < tablePositions.length; i++) {
      const [tx, tz] = tablePositions[i];
      const top = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.16, 2.35), paleOak);
      top.position.set(tx, 0.68, tz);
      top.castShadow = true;
      top.receiveShadow = true;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(4.25, 0.08, 2.1), aluminum);
      frame.position.set(tx, 0.53, tz);
      group.add(top, frame);
      for (const sx of [-1.95, 1.95]) {
        for (const sz of [-0.88, 0.88]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.54, 8), aluminum);
          leg.position.set(tx + sx, 0.27, tz + sz);
          group.add(leg);
        }
      }
      if (i % 2 === 0) {
        makeDevice(tx - 1.0, tz - 0.12, 'phone', i);
        makeDevice(tx, tz - 0.12, 'phone', i + 1);
        makeDevice(tx + 1.0, tz - 0.12, 'phone', i + 2);
        makeDevice(tx, tz + 0.62, 'watch', i);
      } else {
        makeDevice(tx - 0.92, tz, 'tablet', i);
        makeDevice(tx + 0.92, tz, 'laptop', i);
      }
      // Minimal product cards and charging pucks make the tables read as live demos.
      const card = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.025, 0.22), ceramic);
      card.position.set(tx, 0.79, tz + 0.91);
      group.add(card);
    }

    // Long rear Genius Bar with work bays, stools, service displays and staff.
    const barX = mainCenterX;
    const barZ = -D * 0.5 + 2.8;
    const barBody = new THREE.Mesh(new THREE.BoxGeometry(Math.min(13.5, W * 0.62), 1.05, 1.25), ceramic);
    barBody.position.set(barX, 0.55, barZ);
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(Math.min(13.8, W * 0.63), 0.10, 1.4), paleOak);
    barTop.position.set(barX, 1.12, barZ);
    group.add(barBody, barTop);
    for (let i = 0; i < 5; i++) {
      const bx = barX - 5.1 + i * 2.55;
      const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.52, 0.06), screen);
      monitor.position.set(bx, 1.48, barZ - 0.12);
      const monitorStand = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), aluminum);
      monitorStand.position.set(bx, 1.18, barZ - 0.12);
      group.add(monitor, monitorStand);
    }
    for (let i = 0; i < 4; i++) {
      const stool = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.10, 12), graphite);
      seat.position.y = 0.72;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.68, 10), aluminum);
      stem.position.y = 0.36;
      stool.add(seat, stem);
      stool.position.set(barX - 4.2 + i * 2.8, 0, barZ + 1.35);
      group.add(stool);
    }
    spawnNpc(barX - 2.8, 0, barZ - 0.62, 0, false, 'talk', '#334155');
    spawnNpc(barX + 2.8, 0, barZ - 0.62, 0, false, 'talk', '#475569');

    // Full-height rear feature wall with illuminated horizontal product niches.
    const featureWall = new THREE.Mesh(new THREE.BoxGeometry(W - 2.4, FH - 0.5, 0.38), ceramic);
    featureWall.position.set(mainCenterX, FH * 0.5, -D * 0.5 + 0.35);
    group.add(featureWall);
    for (let row = 0; row < 3; row++) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(W - 3.6, 0.07, 0.55), aluminum);
      shelf.position.set(mainCenterX, 1.45 + row * 1.22, -D * 0.5 + 0.58);
      group.add(shelf);
      for (let col = 0; col < 7; col++) {
        const px = mainCenterX - (W - 5.2) * 0.5 + col * ((W - 5.2) / 6);
        const display = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.055), screen);
        display.position.set(px, 1.78 + row * 1.22, -D * 0.5 + 0.64);
        const halo = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.60, 0.025), screenGlow);
        halo.position.set(px, 1.78 + row * 1.22, -D * 0.5 + 0.60);
        group.add(display, halo);
      }
    }

    // Clean ceiling light tracks and focused spots aimed at the products.
    const trackMat = new THREE.MeshStandardMaterial({ color: '#8b949d', roughness: 0.35, metalness: 0.76 });
    const spotMat = new THREE.MeshStandardMaterial({ color: '#fff8e8', emissive: '#fff1d6', emissiveIntensity: 0.75 });
    for (const x of [-W * 0.28, 0, W * 0.28]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.08, D - 3.0), trackMat);
      track.position.set(mainCenterX + x, FH - 0.24, 0);
      group.add(track);
      for (const z of [-4.2, 0.2, 4.6]) {
        const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.16, 0.18, 10), spotMat);
        spot.position.set(mainCenterX + x, FH - 0.42, z);
        group.add(spot);
      }
    }
    const appleVisitorRoute: Array<{ x: number; y: number; z: number; task: 'browse' | 'service' }> = [
      ...tablePositions.map(([tx, tz]) => ({ x: tx, y: 0, z: tz + 1.62, task: 'browse' as const })),
      { x: barX - 2.8, y: 0, z: barZ + 1.55, task: 'service' },
    ];
    spawnNpc(mainCenterX - 4.6, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#2563eb', appleVisitorRoute);
    spawnNpc(mainCenterX + 4.6, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#0f766e', [...appleVisitorRoute].reverse());
  }
  else if (type === 'shop' || type === 'cafe' || venueTheme === 'coffee-chain' || venueTheme === 'petrol') {
    const counterX = mainCenterX + (rand() - 0.5) * 2.2;
    const counterBody = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.05, 1.18), darkWoodMat);
    counterBody.position.set(counterX, 0.525, -D * 0.28);
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.09, 1.32), tileMat);
    counterTop.position.set(counterX, 1.08, -D * 0.28);
    const counterEquipment: THREE.Object3D[] = [];
    if (type === 'cafe' || venueTheme === 'coffee-chain') {
      const espresso = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.64, 0.65), metalMat);
      espresso.position.set(counterX + 1.6, 1.44, -D * 0.28);
      const pastryCase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.6, 0.78), glassMat);
      pastryCase.position.set(counterX - 1.6, 1.42, -D * 0.25);
      counterEquipment.push(espresso, pastryCase);
    } else {
      // General retail checkout: till, customer-facing display, card reader and receipt printer.
      const till = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.42, 0.48), metalMat);
      till.position.set(counterX + 1.55, 1.32, -D * 0.28);
      const tillScreen = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.30, 0.045), new THREE.MeshStandardMaterial({
        color: '#102536', emissive: '#1e749e', emissiveIntensity: 0.48, roughness: 0.18,
      }));
      tillScreen.position.set(counterX + 1.55, 1.62, -D * 0.49);
      const cardReader = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.22), metalMat);
      cardReader.position.set(counterX + 2.25, 1.24, -D * 0.18);
      const receiptPrinter = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.24), tileMat);
      receiptPrinter.position.set(counterX + 0.75, 1.22, -D * 0.28);
      counterEquipment.push(till, tillScreen, cardReader, receiptPrinter);
    }
    group.add(counterBody, counterTop, ...counterEquipment);

    spawnNpc(counterX, 0, -D * 0.28 - 1.2, 0, false, 'wave', venueTheme === 'coffee-chain' ? '#047857' : '#15803d');
    const storeVisitorRoute = type === 'cafe' || venueTheme === 'coffee-chain'
      ? [
          { x: counterX - 1.6, y: 0, z: -D * 0.25 + 1.0, task: 'browse' as const },
          { x: counterX + 1.6, y: 0, z: -D * 0.28 + 1.0, task: 'service' as const },
          { x: mainCenterX - 3.2, y: 0, z: 2.6, task: 'eat' as const },
        ]
      : [
          { x: mainCenterX - 3.6, y: 0, z: 1.4, task: 'browse' as const },
          { x: mainCenterX + 1.6, y: 0, z: 1.4, task: 'browse' as const },
          { x: counterX + 2.25, y: 0, z: -D * 0.28 + 1.15, task: 'checkout' as const },
        ];
    spawnNpc(mainCenterX - 4.2, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#2563eb', storeVisitorRoute);

    if (type === 'shop' || venueTheme === 'petrol') {
      const shelfMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.65 });
      const itemCols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899', '#eab308'];
      const itemMats = itemCols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));
      const aisleCount = 2 + (uniqueSeed % 2);
      for (let a = 0; a < aisleCount; a++) {
        const ax = mainCenterX - 3.6 + a * (aisleCount === 3 ? 3.5 : 5.2);
        const rack = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.0, 5.4), shelfMat);
        rack.position.set(ax, 1.0, 1.4);
        group.add(rack);
        for (let tier = 0; tier < 3; tier++) {
          for (let slot = 0; slot < 8; slot++) {
            const item = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.28), itemMats[(tier * 5 + slot + uniqueSeed) % itemMats.length]);
            item.position.set(ax + (slot % 2 === 0 ? 0.34 : -0.34), 0.58 + tier * 0.56, -0.8 + slot * 0.62);
            group.add(item);
          }
        }
      }
      // End-cap promotions and a compact impulse-buy rack make this read as retail, not a lounge.
      const endCap = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.1, 0.75), shelfMat);
      endCap.position.set(mainCenterX + 6.1, 1.05, 3.7);
      group.add(endCap);
      for (let tier = 0; tier < 4; tier++) {
        const product = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.32, 0.48), itemMats[(tier + uniqueSeed) % itemMats.length]);
        product.position.set(mainCenterX + 6.1, 0.48 + tier * 0.48, 3.7);
        group.add(product);
      }
      // Wall-mounted display shelves carry boxed stock above the checkout queue.
      for (let shelf = 0; shelf < 3; shelf++) {
        const wallShelf = new THREE.Mesh(new THREE.BoxGeometry(W * 0.48, 0.12, 0.42), shelfMat);
        wallShelf.position.set(mainCenterX, 1.1 + shelf * 0.78, -D * 0.43);
        group.add(wallShelf);
        for (let item = 0; item < 7; item++) {
          const stock = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.30), itemMats[(item + shelf * 3 + uniqueSeed) % itemMats.length]);
          stock.position.set(mainCenterX - W * 0.21 + item * (W * 0.42 / 6), 1.34 + shelf * 0.78, -D * 0.43);
          group.add(stock);
        }
      }
    } else {
      // Seeded Bistro Tables + Lounge Sofas
      const bistroCount = 4 + (uniqueSeed % 3);
      for (let b = 0; b < bistroCount; b++) {
        const bx = mainCenterX - 4.4 + (b % 3) * 3.8;
        const bz = 0.2 + Math.floor(b / 3) * 3.4;
        const tblTop = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.06, 14), darkWoodMat);
        tblTop.position.set(bx, 0.76, bz);
        const tblLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.75, 10), metalMat);
        tblLeg.position.set(bx, 0.375, bz);
        group.add(tblTop, tblLeg);
        if (b % 2 === 0) spawnNpc(bx, 0, bz + 0.72, Math.PI, true, 'talk');
      }
    }

    if (floorCount >= 2) {
      const cooler = createWaterCoolingUnit(textures);
      cooler.group.position.set(mainCenterX - 4.5, f2Y, -4.5);
      group.add(cooler.group);
      allBubbles.push(...cooler.bubbles);
      allFans.push(...cooler.fans);
      spawnNpc(mainCenterX + 1.2, f2Y, 0.6, -0.4, false, 'talk');
    }
  } else if (type === 'office') {
    // 3-Floor Corporate HQ with unique lobby layout, engineering desks, and water-cooling server floor
    const recep = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.08, 1.2), metalMat);
    recep.position.set(mainCenterX, 0.54, -2.6);
    group.add(recep);
    spawnNpc(mainCenterX, 0, -3.7, 0, false, 'wave', '#0284c7');

    // Living Moss Feature Wall
    const mossWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 3.4, 7.6),
      new THREE.MeshStandardMaterial({ map: textures.foliage, color: '#2e7d32', roughness: 0.9 })
    );
    mossWall.position.set(-stairSide * (W / 2 - 0.38), 1.9, -1.0);
    group.add(mossWall);

    // Floor 2: Seeded Workstation Pods (6–8 Desks + Typing Engineers)
    const deskTopMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#e5e7eb', roughness: 0.38 });
    const chairMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.72 });
    const screenColors = ['#38bdf8', '#22d3ee', '#a78bfa', '#34d399', '#fbbf24'];
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const dx = mainCenterX - 4.8 + c * 4.4;
        const dz = -3.8 + r * 5.2;
        const top = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.05), deskTopMat);
        top.position.set(dx, f2Y + 0.76, dz);
        const scrMat = new THREE.MeshStandardMaterial({
          color: '#0f172a',
          emissive: screenColors[(r * 3 + c + uniqueSeed) % screenColors.length],
          emissiveIntensity: 0.85,
        });
        const mon = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.05), scrMat);
        mon.position.set(dx, f2Y + 1.12, dz - 0.22);
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.45, 0.54), chairMat);
        seat.position.set(dx, f2Y + 0.24, dz + 0.74);
        group.add(top, mon, seat);
        spawnNpc(dx, f2Y, dz + 0.72, Math.PI, true, 'type');
      }
    }

    // Floor 3: Hydro-Cooling Server Lab
    for (let u = 0; u < 3; u++) {
      const unit = createWaterCoolingUnit(textures);
      unit.group.position.set(mainCenterX - 4.6 + u * 4.4, f3Y, -4.6);
      group.add(unit.group);
      allBubbles.push(...unit.bubbles);
      allFans.push(...unit.fans);
    }
    const rackMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#1e293b', roughness: 0.35, metalness: 0.78 });
    const ledMat = new THREE.MeshStandardMaterial({ color: '#22d3ee', emissive: '#06b6d4', emissiveIntensity: 1.6 });
    for (let r = 0; r < 3; r++) {
      const rx = mainCenterX - 3.6 + r * 3.6;
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.55, 1.1), rackMat);
      rack.position.set(rx, f3Y + 1.28, 2.2);
      const led = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.05, 0.06), ledMat);
      led.position.set(rx, f3Y + 1.3, 2.77);
      group.add(rack, led);
    }
    spawnNpc(mainCenterX - 1.5, f3Y, -1.8, 0.5, false, 'talk', '#f59e0b');
  } else if (type === 'house' || type === 'apartment' || type === 'chalet' || type === 'penthouse') {
    // ULTRA-DETAILED LIVED-IN HOME INTERIORS (25+ Household Appliances, Furniture Pieces & Personal Belongings!)
    const sofaColors = ['#334155', '#1d4ed8', '#0f766e', '#78350f', '#7c2d12', '#4c1d95', '#e2e8f0', '#3f6212'];
    const sofaColorHex = sofaColors[Math.floor(rand() * sofaColors.length)];
    const sofaMat = new THREE.MeshStandardMaterial({ color: sofaColorHex, roughness: 0.78 });
    const pillowCols = ['#f59e0b', '#ec4899', '#38bdf8', '#a3e635', '#f43f5e', '#f8fafc'];
    const rugColors = ['#991b1b', '#1e3a5f', '#475569', '#3f6212', '#78350f', '#cbd5e1', '#6b21a8'];
    const rugMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: rugColors[Math.floor(rand() * rugColors.length)], roughness: 0.92 });
    const applianceSteel = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#cbd5e1', roughness: 0.24, metalness: 0.85 });
    const matteBlack = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.35, metalness: 0.4 });
    const ceramicWhite = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.2, metalness: 0.1 });
    const copperPotMat = new THREE.MeshStandardMaterial({ color: '#d97742', roughness: 0.25, metalness: 0.88 });
    const burnerGlowMat = new THREE.MeshBasicMaterial({ color: '#f97316' });

    const livingZ = rand() < 0.5 ? -0.8 : 1.0;
    const kitchenZ = livingZ < 0 ? 3.2 : -4.2;

    // 1. Living Room Area Rug, Sofa with Armrests & 4 Throw Pillows, Coffee Table with Books/Mugs/Remote
    const rug = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.03, 4.4), rugMat);
    rug.position.set(mainCenterX - 1.4, 0.015, livingZ);
    group.add(rug);

    const sofaX = mainCenterX - 1.4;
    const sofaZ = livingZ - 1.35;
    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.48, 1.08), sofaMat);
    sofaBase.position.set(sofaX, 0.24, sofaZ);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.66, 0.26), sofaMat);
    sofaBack.position.set(sofaX, 0.7, sofaZ - 0.42);
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.64, 1.12), sofaMat);
    armL.position.set(sofaX - 1.82, 0.36, sofaZ);
    const armR = armL.clone();
    armR.position.x = sofaX + 1.82;
    group.add(sofaBase, sofaBack, armL, armR);

    // 4 Contrasting Throw Pillows on the Sofa
    for (let pi = 0; pi < 4; pi++) {
      const pMat = new THREE.MeshStandardMaterial({ color: pillowCols[(uniqueSeed + pi) % pillowCols.length], roughness: 0.82 });
      const throwPillow = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.16), pMat);
      throwPillow.position.set(sofaX - 1.35 + pi * 0.9, 0.64, sofaZ - 0.22);
      throwPillow.rotation.set(-0.22, (pi - 1.5) * 0.15, (pi % 2 === 0 ? 1 : -1) * 0.12);
      group.add(throwPillow);
    }

    // Coffee Table + Open Art Book + Ceramic Coffee Mugs + TV Remote
    const coffeeTbl = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.02), darkWoodMat);
    coffeeTbl.position.set(sofaX, 0.45, livingZ + 0.05);
    const tblShelf = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.86), darkWoodMat);
    tblShelf.position.set(sofaX, 0.18, livingZ + 0.05);
    const coffeeBook = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.05, 0.3),
      new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.6 })
    );
    coffeeBook.position.set(sofaX - 0.45, 0.515, livingZ + 0.08);
    const mug1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 10), ceramicWhite);
    mug1.position.set(sofaX + 0.25, 0.545, livingZ - 0.1);
    const mug2 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 10), copperPotMat);
    mug2.position.set(sofaX + 0.48, 0.545, livingZ + 0.14);
    const tvRemote = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.025, 0.22), matteBlack);
    tvRemote.position.set(sofaX - 0.05, 0.502, livingZ + 0.22);
    tvRemote.rotation.y = 0.35;
    group.add(coffeeTbl, tblShelf, coffeeBook, mug1, mug2, tvRemote);

    if (uniqueSeed % 2 === 0) {
      const chaise = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 2.3), sofaMat);
      chaise.position.set(sofaX - 1.4, 0.24, livingZ - 0.6);
      group.add(chaise);
    } else {
      const chair = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.76, 0.98), sofaMat);
      chair.position.set(sofaX + 2.35, 0.38, livingZ + 0.1);
      chair.rotation.y = -0.55;
      group.add(chair);
    }

    // 2. Widescreen 65" Flat-Panel TV Entertainment Unit + Soundbar + Game Console + Bookshelf Speakers
    const tvConsoleZ = livingZ + 1.55;
    const tvStand = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.52, 0.58), darkWoodMat);
    tvStand.position.set(sofaX, 0.26, tvConsoleZ);
    const tvScreenTex = makeArtworkTexture(uniqueSeed + 109, 'cinema');
    disposableTextures.push(tvScreenTex);
    const tvBezel = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.24, 0.07), matteBlack);
    tvBezel.position.set(sofaX, 1.26, tvConsoleZ);
    const tvDisplay = new THREE.Mesh(
      new THREE.PlaneGeometry(2.05, 1.14),
      new THREE.MeshStandardMaterial({ map: tvScreenTex, emissiveMap: tvScreenTex, emissive: '#ffffff', emissiveIntensity: 0.85 })
    );
    tvDisplay.rotation.y = Math.PI;
    tvDisplay.position.set(sofaX, 1.26, tvConsoleZ - 0.042);
    const soundbar = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.09, 0.12), matteBlack);
    soundbar.position.set(sofaX, 0.57, tvConsoleZ - 0.14);
    const gameConsole = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.28), ceramicWhite);
    gameConsole.position.set(sofaX + 0.92, 0.565, tvConsoleZ);
    const speakerL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.44, 0.24), matteBlack);
    speakerL.position.set(sofaX - 1.22, 0.74, tvConsoleZ);
    const speakerR = speakerL.clone();
    speakerR.position.x = sofaX + 1.22;
    group.add(tvStand, tvBezel, tvDisplay, soundbar, gameConsole, speakerL, speakerR);

    // Standing Arc Floor Lamp beside Sofa
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.05, 12), applianceSteel);
    lampBase.position.set(sofaX - 2.35, 0.025, sofaZ - 0.1);
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.05, 8), applianceSteel);
    lampPole.position.set(sofaX - 2.35, 1.05, sofaZ - 0.1);
    const lampShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.36, 0.38, 14),
      new THREE.MeshStandardMaterial({ color: '#fef3c7', emissive: '#fde68a', emissiveIntensity: 1.1, roughness: 0.4 })
    );
    lampShade.position.set(sofaX - 2.35, 2.05, sofaZ - 0.1);
    group.add(lampBase, lampPole, lampShade);

    // 3. Full Kitchen & Appliances: Refrigerator, 4-Burner Stove/Oven, Range Hood, Sink/Faucet, Microwave, Toaster, Kettle, Fruit Bowl & Barstools!
    const kCenterX = mainCenterX + 1.65;
    const island = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.96, 1.18), darkWoodMat);
    island.position.set(kCenterX, 0.48, kitchenZ);
    const islandTop = new THREE.Mesh(new THREE.BoxGeometry(3.96, 0.08, 1.34), tileMat);
    islandTop.position.set(kCenterX, 1.0, kitchenZ);
    group.add(island, islandTop);

    // Stainless Basin Sink + Gooseneck Chrome Faucet + Dish Rack on Island
    const sinkBasin = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.03, 0.56), applianceSteel);
    sinkBasin.position.set(kCenterX - 0.85, 1.045, kitchenZ);
    const faucetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.34, 8), applianceSteel);
    faucetStem.position.set(kCenterX - 0.85, 1.21, kitchenZ - 0.24);
    const faucetSpout = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.22), applianceSteel);
    faucetSpout.position.set(kCenterX - 0.85, 1.36, kitchenZ - 0.14);
    // Ceramic Fruit Bowl with Apples & Oranges + Cutting Board + Electric Kettle + Toaster
    const fruitBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.14, 0.12, 12), ceramicWhite);
    fruitBowl.position.set(kCenterX + 0.35, 1.1, kitchenZ + 0.1);
    const fruitCols = ['#dc2626', '#f97316', '#22c55e', '#eab308'];
    for (let fr = 0; fr < 4; fr++) {
      const fruit = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 8, 6),
        new THREE.MeshStandardMaterial({ color: fruitCols[fr], roughness: 0.35 })
      );
      fruit.position.set(kCenterX + 0.28 + (fr % 2) * 0.13, 1.17, kitchenZ + 0.04 + Math.floor(fr / 2) * 0.12);
      group.add(fruit);
    }
    const toaster = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.22), applianceSteel);
    toaster.position.set(kCenterX + 1.15, 1.15, kitchenZ - 0.18);
    const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.24, 10), matteBlack);
    kettle.position.set(kCenterX + 1.55, 1.16, kitchenZ - 0.15);
    group.add(sinkBasin, faucetStem, faucetSpout, fruitBowl, toaster, kettle);

    // 3 Kitchen Barstools along the island
    for (let bs = -1; bs <= 1; bs++) {
      const stX = kCenterX + bs * 1.05;
      const stZ = kitchenZ + (livingZ < 0 ? -0.92 : 0.92);
      const stSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12), sofaMat);
      stSeat.position.set(stX, 0.72, stZ);
      const stLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.14, 0.7, 8), applianceSteel);
      stLeg.position.set(stX, 0.35, stZ);
      group.add(stSeat, stLeg);
    }

    // Back-Wall Kitchen Appliance Bank: Double-Door Refrigerator + 4-Burner Stove/Oven + Range Hood + Microwave
    const appZ = livingZ < 0 ? D / 2 - 0.65 : -D / 2 + 0.65;
    const appSign = livingZ < 0 ? -1 : 1;
    // Double-Door Refrigerator
    const fridge = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.12, 0.88), applianceSteel);
    fridge.position.set(kCenterX + 1.55, 1.06, appZ);
    const dispenser = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.05), matteBlack);
    dispenser.position.set(kCenterX + 1.32, 1.28, appZ + appSign * 0.45);
    const handleL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.75, 6), matteBlack);
    handleL.position.set(kCenterX + 1.51, 1.38, appZ + appSign * 0.47);
    const handleR = handleL.clone();
    handleR.position.x = kCenterX + 1.59;
    group.add(fridge, dispenser, handleL, handleR);

    // 4-Burner Stove & Oven + Copper Pot + Range Hood + Microwave Cabinet
    const stove = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.94, 0.84), applianceSteel);
    stove.position.set(kCenterX + 0.25, 0.47, appZ);
    const ovenGlass = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.46, 0.04), matteBlack);
    ovenGlass.position.set(kCenterX + 0.25, 0.42, appZ + appSign * 0.43);
    const rangeHood = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.28, 0.68), applianceSteel);
    rangeHood.position.set(kCenterX + 0.25, 2.05, appZ);
    const potBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.18, 12), copperPotMat);
    potBody.position.set(kCenterX + 0.05, 1.04, appZ - appSign * 0.12);
    group.add(stove, ovenGlass, rangeHood, potBody);
    for (const [bx, bz] of [[-0.22, -0.16], [0.22, -0.16], [-0.22, 0.16], [0.22, 0.16]]) {
      const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 10), burnerGlowMat);
      burner.position.set(kCenterX + 0.25 + bx, 0.95, appZ + bz);
      group.add(burner);
    }
    // Microwave Cabinet beside Stove
    const microCab = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.94, 0.82), darkWoodMat);
    microCab.position.set(kCenterX - 0.88, 0.47, appZ);
    const microwave = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.38, 0.46), matteBlack);
    microwave.position.set(kCenterX - 0.88, 1.14, appZ);
    const microScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.26, 0.03),
      new THREE.MeshStandardMaterial({ color: '#052e16', emissive: '#34d399', emissiveIntensity: 1.2 })
    );
    microScreen.position.set(kCenterX - 0.66, 1.14, appZ + appSign * 0.24);
    group.add(microCab, microwave, microScreen);

    // 4. Full Dining Table + 4 High-Back Dining Chairs + Plates & Centerpiece
    const dineX = mainCenterX - 2.6;
    const dineZ = kitchenZ;
    const dineTbl = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.09, 1.25), darkWoodMat);
    dineTbl.position.set(dineX, 0.76, dineZ);
    const dinePed = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 0.45), darkWoodMat);
    dinePed.position.set(dineX, 0.36, dineZ);
    const centerpiece = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.28, 10), copperPotMat);
    centerpiece.position.set(dineX, 0.94, dineZ);
    group.add(dineTbl, dinePed, centerpiece);
    const chairOffsets: Array<[number, number, number]> = [
      [-0.62, -0.82, 0],
      [0.62, -0.82, 0],
      [-0.62, 0.82, Math.PI],
      [0.62, 0.82, Math.PI],
    ];
    for (const [cxOff, czOff, cRot] of chairOffsets) {
      const chSeat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.48), sofaMat);
      chSeat.position.set(dineX + cxOff, 0.46, dineZ + czOff);
      const chBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.07), darkWoodMat);
      chBack.position.set(dineX + cxOff, 0.74, dineZ + czOff + (czOff < 0 ? -0.22 : 0.22));
      chBack.rotation.y = cRot;
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.025, 12), ceramicWhite);
      plate.position.set(dineX + cxOff, 0.82, dineZ + (czOff < 0 ? -0.32 : 0.32));
      group.add(chSeat, chBack, plate);
    }

    // 5. Built-In Bookcase + Vintage Vinyl Record Turntable Station + Acoustic Guitar on Stand + Pet Cat Tree!
    const wallSideX = -stairSide * (W / 2 - 0.55);
    const bookcase = new THREE.Mesh(new THREE.BoxGeometry(0.58, 2.8, 2.4), darkWoodMat);
    bookcase.position.set(wallSideX, 1.4, livingZ - 2.6);
    group.add(bookcase);
    const bkColors = ['#991b1b', '#1e3a8a', '#14532d', '#d97706', '#581c87'];
    for (let sh = 0; sh < 4; sh++) {
      const books = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.36, 2.1),
        new THREE.MeshStandardMaterial({ color: bkColors[(sh + uniqueSeed) % bkColors.length], roughness: 0.75 })
      );
      books.position.set(wallSideX + stairSide * 0.1, 0.52 + sh * 0.64, livingZ - 2.6);
      group.add(books);
    }

    // Vinyl Turntable Credenza + Spinning LP Record + Acoustic Guitar on Stand + Cat Tree Scratching Post
    const credenza = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 1.65), darkWoodMat);
    credenza.position.set(wallSideX, 0.39, livingZ + 2.2);
    const turntablePlinth = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.54), copperPotMat);
    turntablePlinth.position.set(wallSideX, 0.825, livingZ + 1.95);
    const vinylDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.015, 14), matteBlack);
    vinylDisc.position.set(wallSideX, 0.88, livingZ + 1.95);
    const recordCrate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.44), new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.7 }));
    recordCrate.position.set(wallSideX, 0.96, livingZ + 2.65);
    group.add(credenza, turntablePlinth, vinylDisc, recordCrate);
    rotatingMeshes.push({ obj: vinylDisc, speed: 1.8 });

    // Acoustic Guitar on Stand
    const guitarBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 12), copperPotMat);
    guitarBody.rotation.z = Math.PI / 2;
    guitarBody.scale.set(1.3, 1.0, 0.95);
    guitarBody.position.set(wallSideX + stairSide * 0.42, 0.52, livingZ + 3.45);
    const guitarNeck = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.06), darkWoodMat);
    guitarNeck.position.set(wallSideX + stairSide * 0.42, 1.02, livingZ + 3.45);
    group.add(guitarBody, guitarNeck);

    // Cozy Pet Corner: Multi-Tier Cat Tree Scratching Post & Pet Bed
    const catMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#d6d3d1', roughness: 0.92 });
    const sisalMat = new THREE.MeshStandardMaterial({ map: textures.hay, color: '#c4a478', roughness: 0.95 });
    const catBase = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.75), catMat);
    catBase.position.set(mainCenterX + 2.8, 0.04, livingZ - 1.9);
    const sisalPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.25, 8), sisalMat);
    sisalPole.position.set(mainCenterX + 2.8, 0.66, livingZ - 1.9);
    const catPerch = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.09, 12), catMat);
    catPerch.position.set(mainCenterX + 2.8, 1.32, livingZ - 1.9);
    group.add(catBase, sisalPole, catPerch);

    // Seeded Hero Focal Point: Stone Fireplace OR Grand Piano OR Glowing Hydro-Cooler!
    const focalChoice = type === 'chalet' ? 0 : uniqueSeed % 3;
    const focalX = -stairSide * (W / 2 - 0.85);
    if (focalChoice === 0) {
      const hearth = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.8, 2.3), stoneMat);
      hearth.position.set(focalX, 1.9, livingZ);
      const fireGlow = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 7), burnerGlowMat);
      fireGlow.position.set(focalX + stairSide * 0.52, 0.55, livingZ);
      const fireLight = new THREE.PointLight('#fb923c', 14, 12, 1.5);
      fireLight.position.set(focalX + stairSide * 0.85, 0.85, livingZ);
      group.add(hearth, fireGlow, fireLight);
      flickeringLights.push({ light: fireLight, baseIntensity: 14, phase: rand() * 5 });
    } else if (focalChoice === 1) {
      const pianoMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.14, metalness: 0.35 });
      const pBody = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.42, 2.2), pianoMat);
      pBody.position.set(focalX + stairSide * 1.4, 0.96, livingZ);
      const keys = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.34), ceramicWhite);
      keys.position.set(focalX + stairSide * 1.4, 0.86, livingZ + 1.15);
      group.add(pBody, keys);
    } else {
      const cooler = createWaterCoolingUnit(textures);
      cooler.group.position.set(focalX + stairSide * 1.2, 0, -D * 0.3);
      group.add(cooler.group);
      allBubbles.push(...cooler.bubbles);
      allFans.push(...cooler.fans);
    }

    // Seeded Framed Gallery Paintings + Wall Clock
    for (let k = 0; k < 2; k++) {
      const artTex = makeArtworkTexture(uniqueSeed + k * 29, 'painting');
      disposableTextures.push(artTex);
      const artFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.45, 0.08), darkWoodMat);
      artFrame.position.set(mainCenterX - 3.0 + k * 4.8, 2.25, -D / 2 + 0.25);
      const artCanvas = new THREE.Mesh(new THREE.PlaneGeometry(1.92, 1.28), new THREE.MeshStandardMaterial({ map: artTex }));
      artCanvas.position.set(mainCenterX - 3.0 + k * 4.8, 2.25, -D / 2 + 0.31);
      group.add(artFrame, artCanvas);
    }
    const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 16), goldMat);
    clockRim.rotation.x = Math.PI / 2;
    clockRim.position.set(mainCenterX - 0.4, 2.65, -D / 2 + 0.24);
    const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.07, 16), ceramicWhite);
    clockFace.rotation.x = Math.PI / 2;
    clockFace.position.set(mainCenterX - 0.4, 2.65, -D / 2 + 0.245);
    group.add(clockRim, clockFace);

    // 6. Floor 2: Master Bedroom (4 Pillows, Nightstands, Lamps), Open Wardrobe Closet with Hanging Clothes & Mirror, Dual-Monitor PC Gaming/Study Desk, & Bath/Laundry Nook!
    if (floorCount >= 2) {
      const bedX = mainCenterX - 2.4;
      const bedZ = -2.8;
      const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.42, 3.2), darkWoodMat);
      bedFrame.position.set(bedX, f2Y + 0.21, bedZ);
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.28, 3.0), ceramicWhite);
      mattress.position.set(bedX, f2Y + 0.54, bedZ);
      const duvet = new THREE.Mesh(new THREE.BoxGeometry(2.66, 0.16, 2.1), sofaMat);
      duvet.position.set(bedX, f2Y + 0.65, bedZ + 0.45);
      const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.38, 0.18), darkWoodMat);
      headboard.position.set(bedX, f2Y + 0.72, bedZ - 1.6);
      group.add(bedFrame, mattress, duvet, headboard);

      // 4 Plumped Bed Pillows + Twin Nightstands & Warm Table Lamps
      for (const pxOff of [-0.68, 0.68]) {
        const sleepPillow = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.16, 0.46), ceramicWhite);
        sleepPillow.position.set(bedX + pxOff, f2Y + 0.74, bedZ - 1.15);
        sleepPillow.rotation.x = 0.22;
        const accentPillow = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 0.28, 0.18),
          new THREE.MeshStandardMaterial({ color: pillowCols[uniqueSeed % pillowCols.length], roughness: 0.8 })
        );
        accentPillow.position.set(bedX + pxOff, f2Y + 0.78, bedZ - 0.85);
        group.add(sleepPillow, accentPillow);
      }
      for (const nsSide of [-1.85, 1.85]) {
        const nStand = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.62, 0.58), darkWoodMat);
        nStand.position.set(bedX + nsSide, f2Y + 0.31, bedZ - 1.25);
        const nLamp = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.2, 0.28, 10),
          new THREE.MeshStandardMaterial({ color: '#fef3c7', emissive: '#fde68a', emissiveIntensity: 1.0 })
        );
        nLamp.position.set(bedX + nsSide, f2Y + 0.82, bedZ - 1.25);
        group.add(nStand, nLamp);
      }

      // Open Wardrobe Closet with Hanging Clothes Rail (7 Shirts/Coats) & Full-Length Mirror
      const closetX = mainCenterX - 3.6;
      const closetZ = 2.8;
      const wardrobeFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.35, 0.75), darkWoodMat);
      wardrobeFrame.position.set(closetX, f2Y + 1.18, closetZ);
      const clothesRod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.2, 8), applianceSteel);
      clothesRod.rotation.z = Math.PI / 2;
      clothesRod.position.set(closetX, f2Y + 2.02, closetZ - 0.1);
      group.add(wardrobeFrame, clothesRod);
      const garmentColors = ['#2563eb', '#dc2626', '#f8fafc', '#0f766e', '#d97706', '#4f46e5', '#1e293b'];
      for (let g = 0; g < 7; g++) {
        const garment = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.92, 0.48),
          new THREE.MeshStandardMaterial({ color: garmentColors[(g + uniqueSeed) % garmentColors.length], roughness: 0.78 })
        );
        garment.position.set(closetX - 0.84 + g * 0.28, f2Y + 1.48, closetZ - 0.12);
        group.add(garment);
      }
      const fullMirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 1.95, 0.08),
        new THREE.MeshStandardMaterial({ color: '#e0f2fe', roughness: 0.06, metalness: 0.92 })
      );
      fullMirror.position.set(closetX + 1.65, f2Y + 0.98, closetZ);
      group.add(fullMirror);

      // Dual-Monitor PC Gaming & Home Office Desk + Glowing RGB Tower
      const deskX = mainCenterX + 2.1;
      const deskZ = -2.8;
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 1.0), darkWoodMat);
      desk.position.set(deskX, f2Y + 0.76, deskZ);
      const monMat = new THREE.MeshStandardMaterial({ color: '#0f172a', emissive: '#38bdf8', emissiveIntensity: 0.95 });
      const mon1 = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.46, 0.05), monMat);
      mon1.position.set(deskX - 0.42, f2Y + 1.12, deskZ - 0.22);
      mon1.rotation.y = 0.18;
      const mon2 = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.46, 0.05), monMat);
      mon2.position.set(deskX + 0.42, f2Y + 1.12, deskZ - 0.22);
      mon2.rotation.y = -0.18;
      const pcTower = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.52, 0.5),
        new THREE.MeshStandardMaterial({ color: '#111827', emissive: '#a855f7', emissiveIntensity: 0.8, roughness: 0.2 })
      );
      pcTower.position.set(deskX + 0.88, f2Y + 1.06, deskZ - 0.12);
      const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.025, 0.16), matteBlack);
      keyboard.position.set(deskX, f2Y + 0.815, deskZ + 0.14);
      group.add(desk, mon1, mon2, pcTower, keyboard);
      spawnNpc(deskX, f2Y, deskZ + 0.75, Math.PI, true, 'type');

      // En-Suite Vanity Sink & Front-Loading Washer/Dryer Laundry Nook
      const laundryX = mainCenterX + 2.2;
      const laundryZ = 2.8;
      const washer = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.98, 0.82), ceramicWhite);
      washer.position.set(laundryX - 0.46, f2Y + 0.49, laundryZ);
      const dryer = washer.clone();
      dryer.position.x = laundryX + 0.46;
      const porthole1 = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.06, 14), matteBlack);
      porthole1.rotation.x = Math.PI / 2;
      porthole1.position.set(laundryX - 0.46, f2Y + 0.52, laundryZ - 0.41);
      const porthole2 = porthole1.clone();
      porthole2.position.x = laundryX + 0.46;
      const vanity = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.88, 0.65), darkWoodMat);
      vanity.position.set(laundryX - 1.65, f2Y + 0.44, laundryZ);
      const vanityBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.14, 12), ceramicWhite);
      vanityBasin.position.set(laundryX - 1.65, f2Y + 0.95, laundryZ);
      group.add(washer, dryer, porthole1, porthole2, vanity, vanityBasin);
    }

    spawnNpc(sofaX, 0, sofaZ + 0.15, 0, true, 'talk');
    spawnNpc(kCenterX, 0, kitchenZ + 1.15, Math.PI, false, 'wave');
  } else if (type === 'museum') {
    const plinthCoords: Array<[number, number, number]> = [
      [mainCenterX - 3.5, 0, -2.5], [mainCenterX + 2.2, 0, -2.5],
      [mainCenterX - 3.5, 0, 2.8], [mainCenterX + 2.2, 0, 2.8],
      [mainCenterX - 3.0, f2Y, -2.0], [mainCenterX + 2.0, f2Y, -2.0],
    ];
    plinthCoords.forEach(([ex, ey, ez], idx) => {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 1.4), stoneMat);
      plinth.position.set(ex, ey + 0.575, ez);
      const vitrine = new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.25, 1.26), glassMat);
      vitrine.position.set(ex, ey + 1.78, ez);
      const artifact = new THREE.Mesh(
        (idx + uniqueSeed) % 2 === 0 ? new THREE.TorusKnotGeometry(0.32, 0.1, 42, 8) : new THREE.OctahedronGeometry(0.42, 1),
        (idx + uniqueSeed) % 3 === 0 ? goldMat : tileMat
      );
      artifact.position.set(ex, ey + 1.78, ez);
      group.add(plinth, vitrine, artifact);
      rotatingMeshes.push({ obj: artifact, speed: 0.45 + idx * 0.1 });
    });
    for (let fl = 0; fl < Math.min(2, floorCount); fl++) {
      for (let k = 0; k < 3; k++) {
        const artTex = makeArtworkTexture(uniqueSeed + fl * 17 + k * 7, 'painting');
        disposableTextures.push(artTex);
        const gz = -5.0 + k * 5.0;
        const gy = fl * FH + 2.25;
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.85, 2.65), goldMat);
        frame.position.set(-stairSide * (W / 2 - 0.24), gy, gz);
        const canvasMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(2.45, 1.65),
          new THREE.MeshStandardMaterial({ map: artTex, emissiveMap: artTex, emissive: '#ffffff', emissiveIntensity: 0.18 })
        );
        canvasMesh.rotation.y = stairSide > 0 ? Math.PI / 2 : -Math.PI / 2;
        canvasMesh.position.set(-stairSide * (W / 2 - 0.32), gy, gz);
        group.add(frame, canvasMesh);
      }
    }
    spawnNpc(mainCenterX, 0, -4.4, 0, false, 'talk', '#1e3a5f');
    spawnNpc(mainCenterX - 1.2, f2Y, 1.5, Math.PI, false, 'wave');
  } else if (type === 'library') {
    const bookColors = ['#7f1d1d', '#1e3a8a', '#14532d', '#78350f', '#4c1d95', '#9a3412'];
    const bookMats = bookColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 }));
    for (let fl = 0; fl < Math.min(2, floorCount); fl++) {
      const by = fHeights[fl];
      for (let z = -5.4; z <= 4.6; z += 3.4) {
        const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.4, 2.8), darkWoodMat);
        caseMesh.position.set(-stairSide * (W / 2 - 0.55), by + 1.7, z);
        group.add(caseMesh);
        for (let shelf = 0; shelf < 4; shelf++) {
          const row = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 0.42, 2.45),
            bookMats[(fl * 4 + shelf + Math.abs(Math.round(z)) + uniqueSeed) % bookMats.length]
          );
          row.position.set(-stairSide * (W / 2 - 0.68), by + 0.58 + shelf * 0.76, z);
          group.add(row);
        }
      }
    }
    const lampMat = new THREE.MeshStandardMaterial({ color: '#15803d', emissive: '#22c55e', emissiveIntensity: 1.4 });
    for (const [tx, ty, tz] of [[mainCenterX, 0, -2.5], [mainCenterX, 0, 2.5], [mainCenterX, f2Y, -1.5]]) {
      const tbl = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.1, 1.45), darkWoodMat);
      tbl.position.set(tx, ty + 0.78, tz);
      const lamp1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.24), lampMat);
      lamp1.position.set(tx - 1.3, ty + 1.06, tz);
      const lamp2 = lamp1.clone();
      lamp2.position.x = tx + 1.3;
      group.add(tbl, lamp1, lamp2);
      spawnNpc(tx - 1.1, ty, tz + 1.0, Math.PI, true, 'read');
    }
  } else if (type === 'temple' || type === 'pyramid') {
    const colMat = type === 'pyramid' ? sandStoneMat : stoneMat;
    for (const cx of [mainCenterX - 4.5, mainCenterX + 4.5]) {
      for (const cz of [-5.2, -1.0, 3.2]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, totalH - 0.4, 14), colMat);
        col.position.set(cx, totalH * 0.5, cz);
        group.add(col);
      }
    }
    const dais = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.45, 3.6), colMat);
    dais.position.set(mainCenterX, 0.225, -4.6);
    group.add(dais);
    if (type === 'pyramid') {
      const sarc = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 2.8), goldMat);
      sarc.position.set(mainCenterX, 1.02, -4.6);
      group.add(sarc);
      for (let k = 0; k < 3; k++) {
        const hTex = makeArtworkTexture(uniqueSeed + k * 5, 'hieroglyph');
        disposableTextures.push(hTex);
        const tablet = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), new THREE.MeshStandardMaterial({ map: hTex }));
        tablet.rotation.y = stairSide > 0 ? Math.PI / 2 : -Math.PI / 2;
        tablet.position.set(-stairSide * (W / 2 - 0.25), 2.3, -4.5 + k * 4.5);
        group.add(tablet);
      }
    } else {
      const statue = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 2), goldMat);
      statue.position.set(mainCenterX, 2.25, -4.6);
      group.add(statue);
      rotatingMeshes.push({ obj: statue, speed: 0.35 });
    }
    for (const [bx, bz] of [[mainCenterX - 2.8, -3.5], [mainCenterX + 2.8, -3.5], [mainCenterX - 2.8, 3.2], [mainCenterX + 2.8, 3.2]]) {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.25, 1.1, 10), goldMat);
      bowl.position.set(bx, 0.55, bz);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.65, 7), new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
      flame.position.set(bx, 1.38, bz);
      const fl = new THREE.PointLight('#fb923c', 12, 12, 1.5);
      fl.position.set(bx, 1.65, bz);
      group.add(bowl, flame, fl);
      flickeringLights.push({ light: fl, baseIntensity: 12, phase: bx + bz });
    }
    spawnNpc(mainCenterX, 0, 1.2, Math.PI, false, 'talk', '#d97706');
  } else if (type === 'observatory') {
    const orreryGroup = new THREE.Group();
    orreryGroup.position.set(mainCenterX, 1.9, -1.8);
    orreryGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 14), new THREE.MeshBasicMaterial({ color: '#fde047' })));
    for (let ring = 0; ring < 3; ring++) {
      const r = 1.25 + ring * 0.72;
      const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 8, 32), goldMat);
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
    for (const bx of [mainCenterX - 3.6, mainCenterX, mainCenterX + 3.6]) {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.35, 8), metalMat);
      stand.position.set(bx, f2Y + 0.675, -D / 2 + 1.4);
      const scope = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.55), goldMat);
      scope.position.set(bx, f2Y + 1.42, -D / 2 + 1.4);
      group.add(stand, scope);
    }
    spawnNpc(mainCenterX, f2Y, -D / 2 + 2.3, Math.PI, false, 'wave');
  } else if (type === 'barn') {
    const hayMat = new THREE.MeshStandardMaterial({ map: textures.hay, color: '#eab308', roughness: 0.94 });
    const baleGeo = new THREE.BoxGeometry(1.45, 0.72, 0.92);
    for (let i = 0; i < 8; i++) {
      const bale = new THREE.Mesh(baleGeo, hayMat);
      bale.position.set(mainCenterX - 3.8 + (i % 3) * 1.65, i >= 6 ? 1.08 : 0.36, -3.5 + Math.floor(i / 3) * 3.8);
      bale.rotation.y = (rand() - 0.5) * 0.25;
      group.add(bale);
    }
    spawnNpc(mainCenterX + 1.2, 0, -1.2, -0.6, false, 'wave', '#b45309');
  }

  // Add lush corner indoor botanical plants (except cinema/garage/pyramid/desert-hut)
  if (
    type !== 'pyramid' &&
    venueTheme !== 'cinema' &&
    venueTheme !== 'garage' &&
    venueTheme !== 'desert-hut'
  ) {
    const plantCorners: Array<[number, number, number]> = [
      [mainCenterX - mainSpanW * 0.42, 0, D * 0.36],
      [mainCenterX + mainSpanW * 0.38, 0, D * 0.36],
      [mainCenterX - mainSpanW * 0.42, 0, -D * 0.38],
    ];
    if (floorCount >= 2) {
      plantCorners.push([mainCenterX - mainSpanW * 0.4, f2Y, D * 0.32]);
    }
    for (const [px, py, pz] of plantCorners) {
      const pl = createDetailedIndoorPlant(textures, 1.05 + rand() * 0.35, pal.trimCol);
      pl.position.set(px, py, pz);
      group.add(pl);
    }
  }

  // Every remaining interior gets a real visitor loop too. Named venues above supply
  // exact object-adjacent task points; generic homes, offices and public buildings use
  // clear circulation points beside their central furniture and service surfaces.
  if (!animatedPeople.some((person) => person.role === 'venue-visitor')) {
    const genericTaskRoute: Array<{ x: number; y: number; z: number; task: 'browse' | 'service' | 'eat' }> = [
      { x: mainCenterX - W * 0.22, y: 0, z: -D * 0.18, task: type === 'house' || type === 'apartment' ? 'eat' : 'browse' },
      { x: mainCenterX + W * 0.2, y: 0, z: D * 0.02, task: type === 'office' || type === 'observatory' ? 'service' : 'browse' },
      { x: mainCenterX, y: 0, z: -D * 0.32, task: 'browse' },
    ];
    spawnNpc(mainCenterX, 0, D / 2 - 2.8, Math.PI, false, 'venue-visitor', '#477b78', genericTaskRoute);
  }

  // Keep unused corrugated material disposed cleanly if not added to scene
  const extraMats = [woodMat, tileMat, carpetMat, stoneMat, sandStoneMat, metalMat, corrMat, goldMat, darkWoodMat, glassMat];

  const update = (elapsed: number) => {
    for (const p of animatedPeople) {
      if (p.role === 'venue-visitor' && p.route && p.route.length > 0) {
        const target = p.route[p.routeIndex % p.route.length];
        const taskDt = Math.min(0.05, Math.max(0, elapsed - (p.lastTaskTime ?? elapsed - 0.016)));
        const dx = target.x - p.group.position.x;
        const dz = target.z - p.group.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance > 0.72) {
          const step = Math.min(distance, 1.18 * taskDt);
          p.group.position.x += (dx / Math.max(0.001, distance)) * step;
          p.group.position.z += (dz / Math.max(0.001, distance)) * step;
          p.group.position.y = Math.abs(Math.sin(elapsed * 5.2 + p.phase)) * 0.035;
          p.group.rotation.y = Math.atan2(dx, dz);
          p.leftArm.rotation.x = -Math.sin(elapsed * 5.2 + p.phase) * 0.24;
          p.rightArm.rotation.x = Math.sin(elapsed * 5.2 + p.phase) * 0.24;
          p.head.rotation.x = 0;
        } else {
          p.group.position.y = 0;
          p.group.rotation.y = Math.atan2(dx, dz);
          p.taskTimer -= taskDt;
          const motion = Math.sin(elapsed * (target.task === 'exercise' ? 4.8 : 2.6) + p.phase);
          p.head.rotation.x = target.task === 'browse' || target.task === 'checkout' ? 0.24 : 0.08;
          if (target.task === 'browse' || target.task === 'service' || target.task === 'checkout' || target.task === 'refuel') {
            p.rightArm.rotation.x = -1.0 + motion * 0.12;
            p.rightArm.rotation.z = -0.16 + Math.sin(elapsed * 1.7 + p.phase) * 0.07;
            p.leftArm.rotation.x = -0.72 + Math.cos(elapsed * 1.4 + p.phase) * 0.08;
          } else if (target.task === 'exercise') {
            p.leftArm.rotation.x = -1.1 + motion * 0.58;
            p.rightArm.rotation.x = -1.1 - motion * 0.58;
            p.group.position.y = Math.abs(motion) * 0.045;
          } else {
            const bite = Math.max(0, motion);
            p.rightArm.rotation.x = -0.48 - bite * 0.62;
            p.leftArm.rotation.x = -0.28 + Math.sin(elapsed * 0.7 + p.phase) * 0.08;
          }
          if (p.taskTimer <= 0) {
            p.routeIndex = (p.routeIndex + 1) % p.route.length;
            p.taskTimer = 2.2 + ((p.phase * 17) % 2.4);
          }
        }
        p.lastTaskTime = elapsed;
        continue;
      }
      if (p.role === 'customer-route') {
        const t = (elapsed * 0.045 + p.phase * 0.037) % 1;
        const route = [
          [p.phase % 2 < 1 ? -W * 0.24 : W * 0.24, D * 0.39],
          [p.phase % 2 < 1 ? -W * 0.19 : W * 0.19, -D * 0.02],
          [p.phase % 2 < 1 ? -W * 0.19 : W * 0.19, -D * 0.24],
          [p.phase % 2 < 1 ? W * 0.22 : -W * 0.22, -D * 0.12],
          [p.phase % 2 < 1 ? W * 0.25 : -W * 0.25, D * 0.39],
        ];
        const scaled = t * (route.length - 1); const seg = Math.min(route.length - 2, Math.floor(scaled)); const f = scaled - seg;
        const a = route[seg]; const b = route[seg + 1];
        p.group.position.x = mainCenterX + a[0] + (b[0] - a[0]) * f;
        p.group.position.z = a[1] + (b[1] - a[1]) * f;
        p.group.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
        const walking = seg === 0 || seg === 3;
        p.group.position.y = walking ? Math.abs(Math.sin(elapsed * 5 + p.phase)) * 0.045 : 0;
        p.leftArm.rotation.x = -0.3 + Math.sin(elapsed * 4 + p.phase) * 0.16;
        p.rightArm.rotation.x = -0.28 - Math.sin(elapsed * 4 + p.phase) * 0.16;
        p.head.rotation.y = Math.sin(elapsed * 1.2 + p.phase) * 0.12;
        continue;
      }
      p.head.rotation.y = Math.sin(elapsed * 1.1 + p.phase) * 0.32;
      if (p.role === 'wave') {
        p.rightArm.rotation.x = -2.25;
        p.rightArm.rotation.z = -0.35 + Math.sin(elapsed * 6.5 + p.phase) * 0.25;
      } else if (p.role === 'type') {
        p.leftArm.rotation.x = -1.08 + Math.sin(elapsed * 9.0 + p.phase) * 0.07;
        p.rightArm.rotation.x = -1.08 + Math.cos(elapsed * 9.5 + p.phase) * 0.07;
      } else if (p.role === 'workout') {
        p.leftArm.rotation.x = -1.1 + Math.sin(elapsed * 5.2 + p.phase) * 0.65;
        p.rightArm.rotation.x = -1.1 - Math.sin(elapsed * 5.2 + p.phase) * 0.65;
      } else if (p.role === 'talk') {
        p.rightArm.rotation.x = -0.78 + Math.sin(elapsed * 3.1 + p.phase) * 0.25;
        p.leftArm.rotation.x = -0.65 + Math.cos(elapsed * 2.8 + p.phase) * 0.2;
      } else if (p.role === 'eat') {
        const bite = Math.max(0, Math.sin(elapsed * 1.8 + p.phase));
        p.rightArm.rotation.x = -0.5 - bite * 0.72; p.rightArm.rotation.z = -0.12;
        p.leftArm.rotation.x = -0.25 + Math.sin(elapsed * 0.8 + p.phase) * 0.08; p.head.rotation.x = 0.18 + bite * 0.18;
      } else if (p.role === 'serve' || p.role === 'cook') {
        p.leftArm.rotation.x = -0.8 + Math.sin(elapsed * 2.8 + p.phase) * 0.28;
        p.rightArm.rotation.x = -0.9 + Math.cos(elapsed * 2.4 + p.phase) * 0.3;
        p.head.rotation.x = 0.12 + Math.sin(elapsed * 1.4 + p.phase) * 0.12;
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
      const t = (elapsed * 0.68 + ph) % 1.0;
      b.position.y = 0.5 + t * 1.9;
      b.position.x = (b.userData.baseX as number) + Math.sin(elapsed * 4 + ph) * 0.03;
    }
    for (const f of allFans) f.rotation.z = elapsed * 10.8;
  };

  const getFloorHeightAt = (x: number, z: number, currentFloorY: number): number => {
    if (floorCount === 1) return 0;
    const inStairZone = stairSide > 0 ? x >= W / 2 - stairZoneW - 0.2 : x <= -W / 2 + stairZoneW + 0.2;
    if (inStairZone && z >= -3.9 && z <= 3.9) {
      if (floorCount >= 3 && (currentFloorY >= FH * 1.05 || (currentFloorY > FH * 0.72 && z < -0.2))) {
        const t = THREE.MathUtils.clamp((z + 3.5) / 7.0, 0, 1);
        return f2Y + t * FH;
      }
      const t = THREE.MathUtils.clamp((3.5 - z) / 7.0, 0, 1);
      return t * f2Y;
    }
    if (floorCount >= 3 && currentFloorY >= FH * 1.55) return f3Y;
    if (currentFloorY >= FH * 0.55) return f2Y;
    return 0;
  };

  const floorLabels: string[] = [];
  const styleTag = useGeoProceduralStyle ? `${blueprint.styleDisplayName} · ${blueprint.biomeName}` : pal.name;
  for (let fi = 0; fi < floorCount; fi++) {
    floorLabels.push(
      fi === 0
        ? `Floor 1 · ${customLabel || type.charAt(0).toUpperCase() + type.slice(1)} (${styleTag})`
        : fi === 1
          ? `Floor 2 · Upper Level (${styleTag})`
          : `Floor 3 · Penthouse & Mezzanine (${styleTag})`
    );
  }

  return {
    type,
    group,
    spawnPos: new THREE.Vector3(0, 1.68, D / 2 - 2.5),
    spawnYaw: 0,
    bounds: { minX: -W / 2 + 1.0, maxX: W / 2 - 1.0, minZ: -D / 2 + 1.0, maxZ: D / 2 - 0.6 },
    floorHeights: fHeights,
    floorLabels,
    getFloorHeightAt,
    getFloorIndex: (y) => (floorCount >= 3 && y >= FH * 1.55 ? 3 : floorCount >= 2 && y >= FH * 0.6 ? 2 : 1),
    isAtExitDoor: (pos) => pos.y < 2.8 && Math.abs(pos.x) < 2.2 && pos.z > D / 2 - 1.5,
    update,
    dispose: () => {
      extraMats.forEach((m) => m.dispose());
      disposeGroup(group, disposableTextures);
    },
  };
}

export function createInteriorScene(
  type: InteriorArchetype,
  textures: ProceduralTextureBundle,
  seed = 1,
  customLabel?: string,
  geoContext?: GeographicInteriorContext
): InteriorSceneHandle {
  return buildProceduralUniqueInterior(type, textures, seed, customLabel, geoContext);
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

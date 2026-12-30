import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dressHall, Furnisher, furnishVenue, type Ceiling, type HallStyle, type PublicVenue } from './interiorKit';
import { furnishShop, isShopKind } from './shopInteriors';
import { exitSignTexture } from './signage';
import { moverUniforms } from './moverGround';
import { menuBoards } from './adverts';
import { buildCarBody, buildCarCabin, cabinStyle } from './carBody';
import { forge } from './bodyForge';
import { personMaterial } from './bodySurface';
import { BODY, buildPersonGeometries } from './people';
import type { InteriorArchetype } from '../types';
import {
  buildStyleArchitecturalDetails,
  populateProceduralStyleInterior,
  resolveProceduralInteriorBlueprint,
  type GeographicInteriorContext,
} from './proceduralInteriorGen';
import type { Wall } from './grandVenue';
import { buildCastleHall } from './castleHall';
import { buildMall } from './mall';
import { buildMultiplex } from './multiplex';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';

export interface InteriorSceneHandle {
  type: InteriorArchetype;
  group: THREE.Group;
  spawnPos: THREE.Vector3;
  spawnYaw: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  floorHeights: number[];
  floorLabels: string[];
  /** Partitions the player cannot walk through, where the outer bounds are not enough. */
  walls?: readonly Wall[];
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

let personParts: ReturnType<typeof buildPersonGeometries> | null = null;

/** The same sculpted people as on the streets, folded into four meshes: body, head and two arms. */
export function createAnimatedPerson(opts: {
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
  hairStyle: 'short' | 'long' | 'curly' | 'bun';
  seated: boolean;
}): { group: THREE.Group; head: THREE.Object3D; leftArm: THREE.Object3D; rightArm: THREE.Object3D } {
  const parts = (personParts ??= buildPersonGeometries());
  const g = new THREE.Group();
  const cloth = personMaterial();
  const tint = new THREE.Color();
  const longHair = opts.hairStyle === 'long' || opts.hairStyle === 'bun';
  const take = (part: THREE.BufferGeometry, color?: string) => {
    const copy = part.clone(), shade = copy.attributes.color;
    copy.setAttribute('aRest', copy.attributes.position.clone());
    // Colours above 3 are nobody's to tint (humanForms.ts).
    if (color) {
      tint.set(color);
      for (let i = 0; i < shade.count; i++) if (shade.getX(i) <= 3) shade.setXYZ(i, shade.getX(i) * tint.r, shade.getY(i) * tint.g, shade.getZ(i) * tint.b);
    }
    return copy;
  };
  const weld = (pieces: THREE.BufferGeometry[]) => {
    const geometry = mergeGeometries(pieces)!;
    pieces.forEach((piece) => piece.dispose());
    return geometry;
  };
  const hip = opts.seated ? 0.5 : BODY.hip;
  type Name = 'torso' | 'thigh' | 'shin' | 'shoe' | 'head' | 'face' | 'hair' | 'upperArm' | 'forearm' | 'handL' | 'handR';
  const bodyOf = (of: Record<Name, THREE.BufferGeometry>) => {
    const pieces = [take(of.torso, opts.shirtColor).translate(0, hip, 0)];
    for (const side of [-1, 1]) {
      const x = side * (BODY.hipHalf + (opts.seated ? 0.02 : 0));
      const swing = opts.seated ? -Math.PI / 2 : 0;
      const knee = new THREE.Vector3(0, -BODY.thigh, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), swing);
      const place = (part: THREE.BufferGeometry, color: string) => take(part, color).translate(x + knee.x, hip + knee.y, knee.z);
      pieces.push(take(of.thigh, opts.pantsColor).rotateX(swing).translate(x, hip, 0), place(of.shin, opts.pantsColor), place(of.shoe, '#2a2420'));
    }
    return weld(pieces);
  };
  const headOf = (of: Record<Name, THREE.BufferGeometry>) => weld([take(of.head, opts.skinColor), take(of.face, of.face === parts.face ? undefined : opts.skinColor), take(of.hair, opts.hairColor)]);
  const bend = opts.seated ? -0.75 : -0.4;
  const armOf = (of: Record<Name, THREE.BufferGeometry>, side: number) => {
    const lower = (part: THREE.BufferGeometry, color: string) => take(part, color).rotateX(bend).translate(0, -BODY.upperArm, 0);
    return weld([take(of.upperArm, opts.shirtColor), lower(of.forearm, opts.shirtColor), lower(side < 0 ? of.handL : of.handR, opts.skinColor)]);
  };

  const simple = { ...parts, hair: longHair ? parts.hairLong : parts.hairShort, handL: parts.hand, handR: parts.hand };
  const body = new THREE.Mesh(bodyOf(simple), cloth);
  g.add(body);

  const head = new THREE.Group(), face = new THREE.Mesh(headOf(simple), cloth);
  head.position.set(0, hip + BODY.head, 0);
  head.add(face);
  g.add(head);

  const arms: THREE.Mesh[] = [];
  const makeArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * BODY.shoulderHalf, hip + BODY.shoulder, 0);
    const mesh = new THREE.Mesh(armOf(simple, side), cloth);
    mesh.rotation.z = side * 0.07;
    arm.add(mesh);
    arms.push(mesh);
    if (opts.seated) arm.rotation.x = -0.6;
    return arm;
  };
  const leftArm = makeArm(-1), rightArm = makeArm(1);
  g.add(leftArm, rightArm);

  void forge('people').then((f) => {
    // Gone again before the finer body was ready.
    if (!g.parent) return;
    const cut = { short: 'crop', curly: 'curls', long: 'loose', bun: 'tail' }[opts.hairStyle];
    const fine = { torso: longHair ? f.she : f.plain, thigh: f.fineThigh, shin: f.fineShin, shoe: f.fineShoe, head: longHair ? f.headShe : f.headHe, face: longHair ? f.eyesShe : f.eyesHe, hair: f[cut], upperArm: f.upper, forearm: f.fore, handL: f.handL, handR: f.handR };
    const swap = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry) => { mesh.geometry.dispose(); mesh.geometry = geometry; };
    swap(body, bodyOf(fine)); swap(face, headOf(fine)); swap(arms[0], armOf(fine, -1)); swap(arms[1], armOf(fine, 1));
  });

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

/** What stood outside the door the player came in by, photographed on the way in; null when there was no door. */
let doorstep: THREE.Texture | null = null;
/** How the picture was taken: height of the lens over the step, half angles of view, and how far off to hang it. */
export const DOORSTEP = { eye: 1.6, tanY: 1, aspect: 2, away: 14 } as const;
const DOORSTEP_VERTEX = `varying vec3 vSpot, vEye;
void main() { vSpot = position; vEye = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Each ray is carried on past the glass to a picture hung well beyond it, so the street shifts behind the frames as the player moves.
const DOORSTEP_FRAGMENT = `uniform sampler2D uView; uniform float uLift; varying vec3 vSpot, vEye;
void main() {
  vec3 ray = vSpot - vEye; vec2 at = vSpot.xy + ray.xy / max(ray.z, 0.02) * ${DOORSTEP.away.toFixed(1)};
  vec2 s = vec2(-at.x, at.y + uLift) / ${DOORSTEP.away.toFixed(1)} / vec2(${(DOORSTEP.tanY * DOORSTEP.aspect).toFixed(1)}, ${DOORSTEP.tanY.toFixed(1)});
  gl_FragColor = vec4(texture2D(uView, clamp(s, -0.995, 0.995) * 0.5 + 0.5).rgb * 0.92, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Street seen from inside: sky, house fronts out of focus, trees, kerb and pavement. */
function streetView(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const fill = (color: string, x: number, y: number, w: number, h: number) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  const sky = c.createLinearGradient(0, 0, 0, 120);
  sky.addColorStop(0, '#bcd6ea');
  sky.addColorStop(1, '#eaf0f1');
  c.fillStyle = sky;
  c.fillRect(0, 0, 1024, 256);
  c.filter = 'blur(0.6px)';
  const fronts = ['#b59a7f', '#8f6a58', '#cfc5b4', '#7d8790', '#a98a6a', '#c9b79a', '#94786a'];
  for (let x = -20, i = 0; x < 1040; i++) {
    const w = 96 + ((i * 53) % 70), top = 8 + ((i * 37) % 34);
    fill(fronts[i % 7], x, top, w, 170 - top);
    for (let wy = top + 12; wy < 108; wy += 30) for (let wx = x + 12; wx < x + w - 14; wx += 27) fill((wx + wy + i) % 4 ? '#5c6a75' : '#dfe3dc', wx, wy, 13, 19);
    fill('#3a3f44', x + 6, 124, w - 12, 42);
    fill(['#f3ddb0', '#dfe9ee', '#f0d2b8'][i % 3], x + 11, 130, w - 22, 32);
    fill(['#8c2f2a', '#2f5a4a', '#d9c9a3', '#2d4a63'][i % 4], x + 4, 116, w - 8, 9);
    x += w;
  }
  fill('#a9a69f', 0, 166, 1024, 14);
  fill('#5d6064', 0, 180, 1024, 30);
  for (const [x, color] of [[120, '#a8322c'], [420, '#e3e6e8'], [700, '#2f4f6e']] as const) {
    c.fillStyle = color;
    c.beginPath(); c.roundRect(x, 170, 104, 23, 8); c.roundRect(x + 22, 154, 60, 22, 10); c.fill();
    fill('#33414b', x + 28, 158, 48, 12);
    c.fillStyle = '#1c1e20';
    c.beginPath(); c.arc(x + 22, 193, 8, 0, 7); c.arc(x + 82, 193, 8, 0, 7); c.fill();
  }
  for (const x of [300, 610, 905]) {
    fill('#4d4034', x, 90, 7, 112);
    for (let i = 0; i < 16; i++) { c.fillStyle = ['#5d7a43', '#6f8f4f', '#4c6838'][i % 3]; c.beginPath(); c.arc(x + 3 + Math.cos(i * 2.4) * (12 + i * 1.6), 62 + Math.sin(i * 2.4) * (10 + i), 18, 0, 7); c.fill(); }
  }
  c.filter = 'none';
  const pavement = c.createLinearGradient(0, 206, 0, 256);
  pavement.addColorStop(0, '#b3afa6');
  pavement.addColorStop(1, '#d1cdc3');
  c.fillStyle = pavement;
  c.fillRect(0, 206, 1024, 50);
  fill('#8b887f', 0, 206, 1024, 3);
  for (let i = 0; i < 26; i++) { c.strokeStyle = 'rgba(80,76,68,.35)'; c.beginPath(); c.moveTo(512 + (i - 13) * 44, 209); c.lineTo(512 + (i - 13) * 66, 256); c.stroke(); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The street behind the glass of the +z wall, `half` metres either side of the middle. */
function lookOut(group: THREE.Group, half: number, top: number, at: number, textures: THREE.Texture[]): void {
  const outside = doorstep ?? streetView();
  textures.push(outside);
  const view = new THREE.PlaneGeometry(half * 2, top).rotateY(Math.PI), uv = view.attributes.uv;
  // Same scale whatever the width, centred on the door.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * (half / 7.4), uv.getY(i) * (top / 2.95));
  const pane = new THREE.Mesh(view, doorstep ? new THREE.ShaderMaterial({ uniforms: { uView: { value: outside }, uLift: { value: top / 2 - DOORSTEP.eye } }, vertexShader: DOORSTEP_VERTEX, fragmentShader: DOORSTEP_FRAGMENT }) : new THREE.MeshBasicMaterial({ map: outside, color: new THREE.Color().setScalar(1 - 0.85 * moverUniforms.uNight.value) }));
  pane.position.set(0, top / 2, at - 0.005);
  group.add(pane);
}

/**
 * The way back to the street: glazed doors with the pavement showing through them, shop windows on
 * either side where there would be some, and the running figure every public building hangs over its door.
 */
export function addWayOut(group: THREE.Group, f: Furnisher, W: number, D: number, o: { door: boolean; windows: boolean; exitSign: boolean; frame: string }, textures: THREE.Texture[]): void {
  const at = D / 2 - 0.19, half = o.windows ? Math.min(W / 2 - 1.2, 7.4) : 1.05, top = o.windows ? 2.95 : 2.4;
  if (o.door) {
    lookOut(group, half, top, at, textures);
    f.at(0, 0, at, Math.PI);
    for (const s of [-1, 1]) {
      f.box(0.09, 2.36, 0.16, s * 1, 1.18, 0.03, o.frame, 'metal').box(0.07, 2.2, 0.06, s * 0.05, 1.12, 0.05, o.frame, 'metal').box(0.9, 0.2, 0.06, s * 0.5, 0.12, 0.05, o.frame, 'metal').box(0.9, 0.09, 0.06, s * 0.5, 2.2, 0.05, o.frame, 'metal').box(0.86, 2, 0.015, s * 0.5, 1.16, 0.05, '#4d5a5e', 'glass');
      f.rod(0.016, 0.016, 0.7, s * 0.15, 1.1, 0.13, '#d3d9dd', 'metal', 10);
      for (const y of [0.8, 1.4]) f.box(0.02, 0.02, 0.07, s * 0.15, y, 0.1, '#d3d9dd', 'metal');
      if (o.windows) {
        const span = half - 1.05, mid = 1.05 + span / 2;
        f.box(span, 0.4, 0.2, s * mid, 0.2, 0.06, o.frame, 'polished').box(span, 0.05, 0.34, s * mid, 0.42, 0.13, '#cfc8bb', 'polished').box(span, 2.5, 0.015, s * mid, 1.68, 0.05, '#4d5a5e', 'glass');
        for (let i = 0; i <= 3; i++) f.box(0.06, 2.55, 0.12, s * (1.05 + (i / 3) * span), 1.68, 0.05, o.frame, 'metal');
      }
    }
    f.box(half * 2 + 0.1, 0.12, 0.16, 0, 2.36, 0.03, o.frame, 'metal');
    if (o.windows) f.box(half * 2 + 0.12, 0.12, 0.18, 0, 2.95, 0.03, o.frame, 'metal');
    f.box(2.1, 0.018, 1.3, 0, 0.01, 0.85, '#33363a', 'fabric').box(1.94, 0.02, 1.14, 0, 0.011, 0.85, '#44484d', 'fabric');
  }
  else lookOut(group, W / 2, 4.6, D / 2 + 0.3, textures);
  if (o.exitSign) {
    const map = exitSignTexture();
    textures.push(map);
    const y = top + 0.32;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.26).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map }));
    sign.position.set(0, y, at - 0.33);
    group.add(sign);
    f.at(0, 0, at - 0.3).box(0.56, 0.3, 0.05, 0, y, 0, '#e8ebec').rod(0.008, 0.008, 0.24, 0, y, 0.15, '#8d969c', 'metal', 6).box(0.12, 0.12, 0.02, 0, y, 0.28, '#8d969c', 'metal').box(0.02, 0.02, 0.28, 0, y, 0.14, '#8d969c', 'metal');
  }
}

export function disposeGroup(group: THREE.Group, disposableTextures: THREE.Texture[]): void {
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
    /\bhut\b/.test(l) ||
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
  if (/\bmall\b/.test(l) || l.includes('shopping centre') || l.includes('galleria')) return 'mall';
  if (l.includes('garage') || l.includes('parking')) return 'garage';
  if (l.includes('petrol') || l.includes('fuel') || /\bshell\b/.test(l) || l.includes('gas station')) return 'petrol';
  if (l.includes('7-eleven') || l.includes('7 eleven') || l.includes('convenience') || l.includes('corner shop')) return 'convenience';
  if (l.includes('electronics') || l.includes('best buy') || l.includes('phone shop') || l.includes('computer store') || l.includes('tech store')) return 'electronics';
  if (l.includes('uniqlo') || l.includes('clothing') || l.includes('apparel') || l.includes('fashion') || l.includes('boutique')) return 'apparel';
  if (l.includes('book')) return 'bookstore';
  if (l.includes('pharmacy') || l.includes('drugstore') || l.includes('boots') || l.includes('walgreens') || l.includes('cvs')) return 'pharmacy';
  if (l.includes('department store') || l.includes('department-store') || /\btarget\b/.test(l) || l.includes('walmart') || l.includes('retail warehouse')) return 'department-store';
  if (l.includes('hardware') || l.includes('home depot') || l.includes('b&q') || l.includes('builders merchant')) return 'hardware';
  if (l.includes('car dealer') || l.includes('dealership') || l.includes('auto showroom')) return 'auto-showroom';
  if (l.includes('transit hub') || l.includes('train station') || l.includes('metro station') || l.includes('railway station') || l.includes('concourse')) return 'transit-hub';
  if (l.includes('farmers market') || l.includes('farmer market') || l.includes('bazaar') || l.includes('market hall')) return 'market';
  if (l.includes('hospital') || l.includes('medical centre') || l.includes('medical center') || l.includes('clinic')) return 'hospital';
  if (l.includes('school') || l.includes('university') || l.includes('college') || l.includes('academy')) return 'school';
  if (l.includes('hotel') || l.includes('resort') || /\binn\b/.test(l)) return 'hotel';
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
    type === 'cafe' ? 'coffee-chain' :
    // A shop without a brand still sells something.
    type === 'shop' ? (['convenience', 'bookstore', 'apparel', 'pharmacy', 'electronics'] as const)[Math.abs(seed) % 5] :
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
      venueTheme === 'supermarket' || venueTheme === 'airport' || venueTheme === 'electronics' || venueTheme === 'apparel' || venueTheme === 'bookstore' ||
      venueTheme === 'pharmacy' || venueTheme === 'convenience' || venueTheme === 'hardware' ||
      venueTheme === 'coffee-chain' || venueTheme === 'fast-food' || venueTheme === 'restaurant' || venueTheme === 'diner' ||
      venueTheme === 'auto-showroom' || venueTheme === 'transit-hub' || venueTheme === 'market' || venueTheme === 'bank' || venueTheme === 'arcade' || venueTheme === 'airplane-cabin'
      ? 1
      : type === 'office' || venueTheme === 'mall' || venueTheme === 'department-store' ||
        venueTheme === 'hospital' || venueTheme === 'school' ||
        venueTheme === 'hotel' || venueTheme === 'office' || (type === 'penthouse' && rand() > 0.5)
        ? 3
        : 2;

  // Retail interiors use real building footprints, not the tiny generic-room
  // defaults. Dimensions are metres at the 1 unit = 1 metre world scale.
  const venueFootprint: Record<Exclude<SpecializedVenueTheme, null>, [number, number]> = {
    ikea: [72, 52], 'apple-store': [40, 28], supermarket: [34, 34],
    'coffee-chain': [20, 15.5], diner: [24, 17], 'fast-food': [22, 18],
    restaurant: [28, 19.5], gym: [40, 30], cinema: [50, 44], mall: [46, 40],
    garage: [56, 44], petrol: [26, 20], electronics: [48, 36],
    apparel: [38, 28], bookstore: [30, 24], pharmacy: [26, 20],
    'department-store': [54, 42], convenience: [22, 18],
    hardware: [62, 46], 'auto-showroom': [56, 40],
    'transit-hub': [76, 46], market: [44, 32],
    hospital: [32, 30], school: [24, 26], hotel: [34, 30],
    bank: [24, 24], office: [34, 30], arcade: [38, 28], airport: [70, 44], 'airplane-cabin': [18, 42], 'desert-hut': [18, 14],
  };
  // Single-storey halls need height in proportion to their span.
  const venueHeight: Partial<Record<Exclude<SpecializedVenueTheme, null>, number>> = {
    'apple-store': 7.5, supermarket: 5, cinema: 9, electronics: 5.6, apparel: 4.8, bookstore: 4.8, hardware: 8, 'auto-showroom': 7.5,
    'transit-hub': 11, market: 7.5, bank: 7.6, arcade: 5, airport: 12, mall: 5, hotel: 4.6, ikea: 5.4, hospital: 4.2, school: 4, office: 4.2,
  };
  const shopKind = isShopKind(venueTheme) ? venueTheme : venueTheme === 'petrol' ? 'convenience' : type === 'library' || type === 'museum' ? type : null;
  const W = venueTheme
    ? venueFootprint[venueTheme][0]
    : useGeoProceduralStyle
      ? blueprint.width
      : Math.round((shopKind ? 30 + rand() * 4 : isGrand ? 36 + rand() * 10 : 22 + rand() * 8) * 2) / 2;
  const D = venueTheme
    ? venueFootprint[venueTheme][1]
    : useGeoProceduralStyle
      ? blueprint.depth
      : Math.round((shopKind ? 27 + rand() * 2 : isGrand ? 30 + rand() * 8 : 18 + rand() * 8) * 2) / 2;
  const FH = venueTheme && venueHeight[venueTheme]
    ? venueHeight[venueTheme]!
    : useGeoProceduralStyle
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
    { name: 'Warm Oak & Stucco', wallTex: textures.stuccoWall, wallCol: '#ede5d8', accentCol: '#2b3d52', floorTex: textures.woodFloor, floorCol: '#ffffff', trimCol: '#4a3222', ceilCol: '#242c38' },
    { name: 'Exposed Brick Loft', wallTex: textures.brick, wallCol: '#d9c5b8', accentCol: '#1f2937', floorTex: textures.woodFloor, floorCol: '#d4b896', trimCol: '#292524', ceilCol: '#1e242e' },
    { name: 'Marble & Brass', wallTex: textures.stuccoWall, wallCol: '#f1f0ec', accentCol: '#1e3a5f', floorTex: textures.tileFloor, floorCol: '#f5f4f0', trimCol: '#57422c', ceilCol: '#1c2434' },
    { name: 'Nordic Birch Studio', wallTex: textures.stuccoWall, wallCol: '#eef2f6', accentCol: '#254d47', floorTex: textures.woodFloor, floorCol: '#efe0c4', trimCol: '#785a3a', ceilCol: '#2d3748' },
    { name: 'Modern Slate & Glass', wallTex: textures.concrete, wallCol: '#d5dde6', accentCol: '#0f172a', floorTex: textures.officeCarpet, floorCol: '#e2e8f0', trimCol: '#334155', ceilCol: '#161f2e' },
    { name: 'Terracotta Villa', wallTex: textures.stuccoWall, wallCol: '#f0dfd0', accentCol: '#7c2d12', floorTex: textures.tileFloor, floorCol: '#e6d3bd', trimCol: '#4a2e1d', ceilCol: '#2e221b' },
    { name: 'Mid-Century Walnut & Olive', wallTex: textures.stuccoWall, wallCol: '#eae4d7', accentCol: '#3f4f3a', floorTex: textures.woodFloor, floorCol: '#c69c72', trimCol: '#3d2616', ceilCol: '#26231f' },
    { name: 'Coastal Driftwood & Linen', wallTex: textures.stuccoWall, wallCol: '#f4f6f8', accentCol: '#1e4e68', floorTex: textures.woodFloor, floorCol: '#e5dac9', trimCol: '#6e5d4f', ceilCol: '#283645' },
    { name: 'Bohemian Artisan Studio', wallTex: textures.brick, wallCol: '#e4cfc0', accentCol: '#6b2d5c', floorTex: textures.woodFloor, floorCol: '#cfa87e', trimCol: '#4a2c1d', ceilCol: '#2b1e28' },
    { name: 'Kyoto Hinoki & Zen', wallTex: textures.stuccoWall, wallCol: '#ebe6dc', accentCol: '#2c3e35', floorTex: textures.woodFloor, floorCol: '#e3c998', trimCol: '#4f3824', ceilCol: '#232924' },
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
  } else if (venueTheme === 'apple-store') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#e7e9ec', roughness: 0.30, metalness: 0.05 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#f5f6f7', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#e1e6eb', roughness: 0.62 });
  } else if (venueTheme === 'ikea') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#cbd5e1', roughness: 0.55 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#1d4ed8', roughness: 0.48, metalness: 0.25 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#facc15', roughness: 0.55 });
  } else if (venueTheme === 'supermarket' || venueTheme === 'department-store' || venueTheme === 'convenience') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#eef2f6', roughness: 0.3 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#f1f5f9', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#a9564a', roughness: 0.45 });
  } else if (venueTheme === 'electronics') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#dfe5e9', roughness: 0.28 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#eef2f5', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#263b50', roughness: 0.34, metalness: 0.48 });
  } else if (venueTheme === 'apparel') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#c9b99f', roughness: 0.52 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e9e5df', roughness: 0.78 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#6b7280', roughness: 0.7 });
  } else if (venueTheme === 'bookstore') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#9b7658', roughness: 0.72 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e4d7c6', roughness: 0.82 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#5b3927', roughness: 0.8 });
  } else if (venueTheme === 'pharmacy') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#edf3f1', roughness: 0.32 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#f4f7f6', roughness: 0.76 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#d9e8e5', roughness: 0.66 });
  } else if (venueTheme === 'hardware' || venueTheme === 'auto-showroom') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#aeb6bd', roughness: 0.78 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#d6dce1', roughness: 0.62, metalness: 0.18 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#475569', roughness: 0.7 });
  } else if (venueTheme === 'airport') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#cbd5df', roughness: 0.26 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#edf2f6', roughness: 0.76 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#35536b', roughness: 0.34, metalness: 0.48 });
  } else if (venueTheme === 'airplane-cabin') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#4b5563', roughness: 0.92 });
    wallMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.82 });
    accentWallMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.62 });
  } else if (venueTheme === 'arcade') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#202334', roughness: 0.38 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#24283b', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#172033', roughness: 0.28, metalness: 0.42 });
  } else if (venueTheme === 'hospital' || venueTheme === 'school' || venueTheme === 'hotel' || venueTheme === 'bank' || venueTheme === 'office') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: venueTheme === 'hospital' ? '#e5eeeb' : '#d9dfe5', roughness: 0.36 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'hotel' ? '#e6d8c7' : '#edf0f2', roughness: 0.78 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: venueTheme === 'hotel' ? '#72533c' : '#607b89', roughness: 0.62 });
  } else if (venueTheme === 'petrol') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#dce1e5', roughness: 0.38 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#e8e9e7', roughness: 0.76 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#475569', roughness: 0.62 });
  } else if (venueTheme === 'coffee-chain') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#b8946e', roughness: 0.45 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.brick, color: '#d4b8a8', roughness: 0.8 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: ['#3f5a4e', '#b0775a', '#4d6275'][uniqueSeed % 3], roughness: 0.65 });
  } else if (venueTheme === 'fast-food' || venueTheme === 'restaurant') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: venueTheme === 'fast-food' ? '#e7e5e4' : '#c8b6a6', roughness: 0.38 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'fast-food' ? '#f5f5f4' : '#e7d8c8', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'fast-food' ? '#d9c3a0' : '#4d5f58', roughness: 0.58 });
  } else if (venueTheme === 'diner') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.tileFloor, color: '#e2e8f0', roughness: 0.25 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#fef2f2', roughness: 0.65 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#a9cfc8', roughness: 0.5 });
  } else if (venueTheme === 'gym') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.asphalt, color: '#334155', roughness: 0.85 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#475569', roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#0f172a', roughness: 0.45 });
  } else if (venueTheme === 'cinema') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#450a0a', roughness: 0.92 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#1e1b4b', roughness: 0.9 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.officeCarpet, color: '#0f172a', roughness: 0.9 });
  } else if (venueTheme === 'garage') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.asphalt, color: '#64748b', roughness: 0.82 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#94a3b8', roughness: 0.82 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#334155', roughness: 0.78 });
  } else if (type === 'pyramid') {
    floorMat = sandStoneMat;
    wallMat = sandStoneMat;
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.sandstone, color: '#b58d52', roughness: 0.86 });
  } else if (type === 'chalet' || type === 'barn') {
    floorMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, color: '#b88f64', roughness: 0.65 });
    wallMat = new THREE.MeshStandardMaterial({ map: textures.bark, color: '#7c5233', roughness: 0.84 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.mountainRock, color: '#6b6560', roughness: 0.86 });
  } else if (type === 'office' || type === 'penthouse' || type === 'observatory') {
    floorMat = type === 'office' ? tileMat : new THREE.MeshStandardMaterial({ map: pal.floorTex, color: pal.floorCol, roughness: 0.34 });
    wallMat = new THREE.MeshStandardMaterial({ map: pal.wallTex, color: type === 'observatory' ? '#24354f' : pal.wallCol, roughness: 0.72 });
    accentWallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: pal.accentCol, roughness: 0.64 });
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
  const publicVenue: PublicVenue | null = venueTheme === 'hotel' || venueTheme === 'bank' || venueTheme === 'hospital' || venueTheme === 'school' || venueTheme === 'office' || venueTheme === 'mall' || venueTheme === 'supermarket' || venueTheme === 'airport' ? venueTheme : null;
  const hasWell = publicVenue !== null && floorCount > 1;
  const wellX = hasWell ? mainSpanW * (venueTheme === 'mall' ? 0.36 : 0.32) : 0;
  const wellZ = hasWell ? D * (venueTheme === 'mall' ? 0.42 : 0.36) : 0;
  const furnisher = new Furnisher();

  for (let fi = 1; fi < floorCount; fi++) {
    const fy = fi * FH;
    fHeights.push(fy + 0.13);
    const slabMat = type === 'office' && fi === 1 ? carpetMat : floorMat;

    if (hasWell) {
      // Galleries around an open well, so the hall reads as one tall room.
      const sideW = (mainSpanW - wellX) / 2, endD = (D - wellZ) / 2;
      for (const s of [-1, 1]) {
        const gallery = new THREE.Mesh(new THREE.BoxGeometry(sideW, 0.24, D), slabMat);
        gallery.position.set(mainCenterX + s * (wellX + sideW) / 2, fy, 0);
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(wellX, 0.24, endD), slabMat);
        bridge.position.set(mainCenterX, fy, s * (wellZ + endD) / 2);
        group.add(gallery, bridge);
      }
    } else if (layoutStyle === 0 && fi === 1 && !venueTheme) {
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

  if (venueTheme === 'auto-showroom' || (shopKind && shopKind !== 'cinema' && shopKind !== 'ikea')) {
    // Shops have painted plaster walls, not the weathered cladding of the generic rooms.
    if (type === 'library' || type === 'museum') accentWallMat.color.set(type === 'library' ? '#6b7a68' : '#7d8a93');
    wallMat.map = null;
    accentWallMat.map = null;
    accentWallMat.metalness = 0;
    accentWallMat.roughness = 0.85;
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
    : new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: venueTheme === 'auto-showroom' || (shopKind && shopKind !== 'cinema') ? '#b9bfc4' : pal.ceilCol, roughness: 0.85 });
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
  } else if ((venueTheme && !['apple-store', 'airplane-cabin', 'garage', 'cinema', 'desert-hut', 'arcade'].includes(venueTheme)) || type === 'museum' || type === 'library') {
    const palettes: HallStyle[] = [
      { wall: '#f3efe6', trim: '#d9cfbd', column: '#ebe4d6', light: '#fff1d6', metal: '#b08a4e' },
      { wall: '#eef1f2', trim: '#cbd3d7', column: '#e3e8ea', light: '#f4faff', metal: '#8a959d' },
      { wall: '#f1e9dc', trim: '#8a6242', column: '#cfae88', light: '#ffeac8', metal: '#6b4a30' },
    ];
    // Halls with an open well keep the coffers, which leave the well clear.
    const ceiling: Ceiling = hasWell ? 'coffer' : ['pharmacy', 'convenience', 'petrol', 'supermarket', 'electronics', 'fast-food', 'department-store', 'hospital', 'school', 'office'].includes(venueTheme ?? '') ? 'tile'
      : ['coffee-chain', 'restaurant', 'apparel', 'bookstore', 'market', 'hardware', 'ikea', 'auto-showroom', 'gym'].includes(venueTheme ?? '') ? 'loft' : 'coffer';
    const cool = venueTheme === 'hospital' || venueTheme === 'office' || venueTheme === 'supermarket' || venueTheme === 'electronics' || venueTheme === 'airport';
    dressHall(furnisher, { W, D, floorHeight: FH, floors: floorCount, centerX: mainCenterX, spanX: mainSpanW, wellX, wellZ, floorY: fHeights }, palettes[venueTheme === 'hotel' || type === 'library' ? 2 : cool ? 1 : 0], { roofLight: hasWell && venueTheme !== 'hotel', columns: publicVenue !== null && venueTheme !== 'supermarket' && venueTheme !== 'airport', ceiling });
  } else if (layoutStyle === 2 || type === 'chalet' || type === 'barn') {
    const beamMat = darkWoodMat;
    for (let bz = -D * 0.35; bz <= D * 0.35; bz += 3.8) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.8, 0.34, 0.28), beamMat);
      beam.position.set(0, totalH - 0.18, bz);
      group.add(beam);
    }
  } else if (layoutStyle === 3 && venueTheme !== 'cinema') {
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
      transparent: true, opacity: 0.22,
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
    // Shops stand wall to wall and light themselves from the street front.
    shopKind !== null ||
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
        wg.add(pane, sill, mulV);
        if (!publicVenue || publicVenue === 'hotel') wg.add(drapeL, drapeR);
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
      venueTheme === 'cinema' ? 5 : isHutLit ? 7 : venueTheme ? 9 + Math.max(W, D) * 0.22 : 9,
      Math.max(34, Math.max(W, D) * 1.1),
      1.2
    );
    pt.position.set(isHutLit ? 0 : mainCenterX * 0.6, fi * FH + FH - 0.7, 0);
    group.add(pt);
    if (venueTheme !== 'cinema' && !publicVenue && !shopKind && !isHutLit && type !== 'pyramid' && !(useGeoProceduralStyle && blueprint.styleFamily === 'minimalist')) {
      addCeilingPendant(group, mainCenterX * 0.6, (fi + 1) * FH, -D * 0.18, metalMat, lightHex, uniqueSeed + fi);
      addCeilingPendant(group, mainCenterX * 0.6, (fi + 1) * FH, D * 0.18, metalMat, lightHex, uniqueSeed + fi);
    }
  }

  const dwelling = ['house', 'apartment', 'penthouse', 'chalet', 'barn'].includes(type) || venueTheme === 'desert-hut';
  if (venueTheme !== 'airplane-cabin') {
    const glazed = (publicVenue !== null || shopKind !== null) && venueTheme !== 'cinema' && venueTheme !== 'hardware' && venueTheme !== 'ikea';
    addWayOut(group, furnisher, W, D, { door: venueTheme !== 'apple-store', windows: glazed, exitSign: !dwelling, frame: dwelling || type === 'library' || type === 'pyramid' ? '#4a3222' : '#2b3036' }, disposableTextures);
  }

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
      pantsColor: ['#27303d', '#3b4a5e', '#5a5145', '#2b2b2f', '#6f6a5c'][Math.floor(rand() * 5)],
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
  } else if (publicVenue) {
    for (const o of furnishVenue(furnisher, publicVenue, { W, D, floorHeight: FH, floors: floorCount, centerX: mainCenterX, spanX: mainSpanW, wellX, wellZ, floorY: fHeights }, uniqueSeed)) {
      spawnNpc(o.x, o.y, o.z, o.yaw, o.seated, o.role, o.shirt);
    }
    // One visitor walks the open floor between the entrance and the desk.
    const lane = mainCenterX + (hasWell ? wellX * 0.3 : 0);
    spawnNpc(lane, 0, D / 2 - 3.4, Math.PI, false, 'venue-visitor', '#477b78', [
      { x: lane, y: 0, z: -D / 2 + 5.4 + (publicVenue === 'bank' || publicVenue === 'airport' ? 2.4 : 0), task: 'service' },
      { x: lane, y: 0, z: D / 2 - 4, task: 'browse' },
    ]);
  } else if (shopKind) {
    if (shopKind === 'cinema') {
      const screenTex = makeArtworkTexture(uniqueSeed + 51, 'cinema');
      disposableTextures.push(screenTex);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(W - 14, FH - 2), new THREE.MeshBasicMaterial({ map: screenTex }));
      screen.position.set(0, FH * 0.52, -D / 2 + 0.45);
      group.add(screen);
    }
    const hall = { W, D, floorHeight: FH, floors: floorCount, centerX: mainCenterX, spanX: mainSpanW, wellX, wellZ, floorY: fHeights };
    if (shopKind === 'coffee-chain' || shopKind === 'fast-food' || shopKind === 'restaurant') {
      // Menu over the counter; the restaurant keeps its slates beside the kitchen pass.
      const quick = shopKind === 'fast-food', wide = quick ? 9 : shopKind === 'restaurant' ? 5.6 : 7.4, tall = (wide * 384) / 2046;
      const map = menuBoards(quick, uniqueSeed);
      disposableTextures.push(map);
      const x = shopKind === 'restaurant' ? mainCenterX + (mainSpanW / 2 - 0.2) * 0.6 : mainCenterX - (quick ? 0 : 0.6), z = quick ? -D / 2 + 2.5 : -D / 2 + (shopKind === 'restaurant' ? 2.4 : 0.35), y = quick ? 2.75 : shopKind === 'restaurant' ? 3.2 : 3.05;
      const boards = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), quick ? new THREE.MeshBasicMaterial({ map }) : new THREE.MeshStandardMaterial({ map, roughness: 0.9 }));
      boards.position.set(x, y, z + 0.05);
      if (quick) boards.rotation.x = 0.12;
      group.add(boards);
      furnisher.at(x, 0, z).box(wide + 0.1, tall + 0.1, 0.05, 0, y, -0.03, quick ? '#23272b' : '#6b4a30', 'polished');
      for (const s of [-1, 0, 1]) furnisher.rod(0.012, 0.012, FH - y, s * wide * 0.4, (FH + y) / 2, -0.03, '#2b2f33', 'metal', 6);
    }
    if (shopKind === 'museum') {
      // Paintings hang upstairs in gilded frames, each its own size.
      for (let k = 0; k < 7; k++) {
        const map = makeArtworkTexture(uniqueSeed + k * 7, 'painting'), high = 1.3 + (k % 3) * 0.25, wide = high * (k % 2 ? 1.33 : 0.8), px = mainCenterX + (k - 3) * (mainSpanW / 8);
        disposableTextures.push(map);
        const canvas = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshStandardMaterial({ map, roughness: 0.6 }));
        canvas.position.set(px, f2Y + 1.95, -D / 2 + 0.3);
        group.add(canvas);
        furnisher.at(px, f2Y + 1.95, -D / 2 + 0.26);
        for (const s of [-1, 1]) furnisher.soft(wide + 0.24, 0.12, 0.1, 0, (s * high) / 2 + s * 0.05, 0, '#b98a35', 'metal', 0.03).soft(0.12, high + 0.24, 0.1, (s * wide) / 2 + s * 0.05, 0, 0, '#b98a35', 'metal', 0.03);
        furnisher.box(0.3, 0.1, 0.012, wide / 2 + 0.4, -0.55, 0, '#f3efe6');
      }
    }
    for (const o of furnishShop(furnisher, shopKind, hall, uniqueSeed % 997)) spawnNpc(o.x, o.y, o.z, o.yaw, o.seated, o.role, o.shirt);
    // One visitor crosses the clear lane inside the entrance.
    spawnNpc(mainCenterX - mainSpanW * 0.12, 0, D / 2 - 2.4, Math.PI / 2, false, 'venue-visitor', '#477b78', [
      { x: mainCenterX + mainSpanW * 0.12, y: 0, z: D / 2 - 2.4, task: 'browse' },
      { x: mainCenterX - mainSpanW * 0.12, y: 0, z: D / 2 - 2.4, task: 'browse' },
    ]);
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
  }
  // ==================== PROCEDURAL ARCHETYPE INTERIORS (FULLY VARIED PER SEED!) ====================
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
  else if (venueTheme === 'auto-showroom' || venueTheme === 'transit-hub') {
    const isAuto = venueTheme === 'auto-showroom', isTransit = !isAuto;
    const shelfMat = new THREE.MeshStandardMaterial({ color: '#c4c8cc', roughness: 0.72, metalness: 0.12 });
    const productMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 });
    if (isAuto) {
      // The street cars' own bodies, standing on lit turntables.
      const [bodyGeo, cabinGeo] = [buildCarBody(), buildCarCabin()];
      const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 24).rotateZ(Math.PI / 2);
      const hubGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.26, 10).rotateZ(Math.PI / 2);
      const standGeo = new THREE.CylinderGeometry(3.1, 3.2, 0.16, 48);
      const rimGeo = new THREE.TorusGeometry(3.12, 0.03, 6, 64).rotateX(Math.PI / 2);
      const tyreMat = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.85 });
      const hubMat = new THREE.MeshStandardMaterial({ color: '#c3c8cd', roughness: 0.3, metalness: 0.5 });
      const standMat = new THREE.MeshStandardMaterial({ color: '#8f969c', roughness: 0.4 });
      const glowMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#dcecff', emissiveIntensity: 1.2 });
      ['#d7dde2', '#30363d', '#b3262d', '#244d76', '#d8a22a', '#3d6b52'].forEach((color, i) => {
        const car = new THREE.Group();
        const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.position.set(x, y, z);
          car.add(mesh);
          return mesh;
        };
        const style = cabinStyle(i % 3 === 2 ? 'suv' : 'car', i);
        const [width, height, length] = [1.95, 1.12, 4.6];
        const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.2, metalness: 0.25, vertexColors: true });
        add(bodyGeo, paint, 0, 0.33).scale.set(width, height, length);
        const cabin = add(cabinGeo, paint, 0, 0.33 + height * 0.72, length * style.shift);
        cabin.scale.set(width * 0.88, height * style.height, length * style.length);
        for (const x of [-1, 1]) for (const z of [-0.31, 0.31]) {
          add(wheelGeo, tyreMat, x * 0.84, 0.5, z * length);
          add(hubGeo, hubMat, x * 0.84, 0.5, z * length);
        }
        add(standGeo, standMat, 0, 0.08);
        add(rimGeo, glowMat, 0, 0.15);
        car.position.set((i % 3 - 1) * W * 0.27, 0, i < 3 ? -D * 0.24 : D * 0.08);
        car.rotation.y = 0.6 + i * 0.5;
        group.add(car);
      });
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
    if (isAuto) {
      const serviceCounter = new THREE.Mesh(new THREE.BoxGeometry(Math.min(18, W * 0.22), 1.12, 1.6), darkWoodMat);
      serviceCounter.position.set(mainCenterX, 0.56, D * 0.40);
      group.add(serviceCounter);
    }
    spawnNpc(mainCenterX - W * 0.24, 0, D * 0.39, 0, false, 'customer-route', '#2563eb');
    spawnNpc(mainCenterX + W * 0.24, 0, D * 0.39, Math.PI, false, 'customer-route', '#0f766e');
    const retailTaskRoute: Array<{ x: number; y: number; z: number; task: 'browse' | 'service' | 'eat' | 'checkout' }> =
      isAuto
        ? [
            { x: -W * 0.28, y: 0, z: -D * 0.08, task: 'browse' },
            { x: 0, y: 0, z: -D * 0.08, task: 'browse' },
            { x: W * 0.28, y: 0, z: -D * 0.08, task: 'browse' },
            { x: mainCenterX, y: 0, z: D * 0.40, task: 'service' },
          ]
        : [
              { x: mainCenterX - 5, y: 0, z: -D * 0.12, task: 'checkout' },
              { x: mainCenterX + 5, y: 0, z: -D * 0.12, task: 'checkout' },
              { x: mainCenterX, y: 0, z: D * 0.38, task: 'service' },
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
  else if (type === 'office') {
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
    if (hasWell && Math.abs(x - mainCenterX) < wellX / 2 - 0.35 && Math.abs(z) < wellZ / 2 - 0.35) return 0;
    if (floorCount >= 3 && currentFloorY >= FH * 1.55) return f3Y;
    if (currentFloorY >= FH * 0.55) return f2Y;
    return 0;
  };

  furnisher.finish(group, disposableTextures);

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
  geoContext?: GeographicInteriorContext,
  outside: THREE.Texture | null = null
): InteriorSceneHandle {
  doorstep = outside;
  const theme = detectSpecializedVenueTheme(customLabel);
  if (theme === 'mall' || (!theme && type === 'mall')) return buildMall(customLabel, seed);
  if (/castle/i.test(customLabel ?? '')) return buildCastleHall(customLabel!);
  if (theme === 'cinema' || (!theme && type === 'cinema')) return buildMultiplex(customLabel);
  return buildProceduralUniqueInterior(type, textures, seed, customLabel, geoContext);
}


import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { venueSign } from './venueSigns';
import { createLandmarkDoorPortal, pondWater } from './architecture';
import { CityArchitecture, type ArchStyle, type BuildingSpec } from './cityArchitecture';
import { TILE_METRES } from './surfaceTextures';
import { buildCompleteAnimalGrabGeometry } from './wildlife';
import type { StreetPortal } from './interiors';
import type { ObstacleRect } from './livingCity';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { createCityFacadeMaterial, type UrbanShaderUniforms } from './urbanShader';

export interface ThemeParkBuildOptions {
  isDisneyland: boolean;
  centerX: number;
  centerZ: number;
  rotY?: number;
  textures: ProceduralTextureBundle;
  uniforms: UrbanShaderUniforms;
}

export interface ThemeParkInstance {
  group: THREE.Group;
  portals: StreetPortal[];
  obstacles: ObstacleRect[];
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

function toWorldXZ(cx: number, cz: number, rotY: number, lx: number, lz: number): [number, number] {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];
}

/** Lays the material's texture on any upright shape in metres, whatever the shape's own mapping. */
function inMetres(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): THREE.BufferGeometry {
  const { position, normal, uv } = geometry.attributes, map = material.map;
  if (!map) return geometry;
  const tile = (TILE_METRES[map.name] ?? 2.5) * map.repeat.x;
  const params = (geometry as THREE.CylinderGeometry).parameters as { radiusBottom?: number; thetaLength?: number } | undefined;
  for (let i = 0; i < uv.count; i++) {
    const flat = Math.abs(normal.getY(i)) > 0.8;
    const along = params?.radiusBottom && !flat ? uv.getX(i) * params.radiusBottom * Math.PI * 2 : Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i)) && !flat ? position.getZ(i) : position.getX(i);
    uv.setXY(i, along / tile, (flat ? position.getZ(i) : position.getY(i)) / tile);
  }
  return geometry;
}

/** Collects shapes by material, and adds each material's shapes to the scene as one mesh. */
class MasonsYard {
  private readonly parts = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();

  add(material: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0): void {
    const flat = inMetres(geometry.index ? geometry.toNonIndexed() : geometry, material);
    if (flat !== geometry) geometry.dispose();
    let list = this.parts.get(material);
    if (!list) this.parts.set(material, list = []);
    list.push(flat.translate(x, y, z));
  }

  build(into: THREE.Group, track: <T extends { dispose: () => void }>(res: T) => T): void {
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(track(mergeGeometries(list)!), material);
      for (const part of list) part.dispose();
      mesh.castShadow = mesh.receiveShadow = true;
      into.add(mesh);
    }
  }
}

interface CastleMaterials { stone: THREE.MeshStandardMaterial; plaster: THREE.MeshStandardMaterial; slate: THREE.MeshStandardMaterial; gold: THREE.MeshStandardMaterial; glass: THREE.MeshStandardMaterial }

/** A fairy-tale castle: gatehouse, curtain wall, steep-roofed keep and a crowd of slender towers. Faces +z. */
function buildCastle(yard: MasonsYard, m: CastleMaterials): void {
  const roof = (r: number, h: number, x: number, y: number, z: number) => {
    // Witch-hat profile: flared eaves, hollow sides.
    const line = [[1.32, 0], [1.3, 0.015], [1.02, 0.12], [0.62, 0.42], [0.27, 0.74], [0.05, 0.97], [0, 1]].map(([a, b]) => new THREE.Vector2(a * r, b * h));
    yard.add(m.slate, new THREE.LatheGeometry(line, 16), x, y, z);
    yard.add(m.gold, new THREE.CylinderGeometry(0.05, 0.09, 2.6, 6), x, y + h + 1.1, z);
    yard.add(m.gold, new THREE.SphereGeometry(0.24, 8, 6), x, y + h + 0.6, z);
    const flag = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.5, 0, 0, -0.5, 0, 2.1, 0, 0.25, 0, 0.5, 0, 2.1, 0, 0.25, 0, -0.5, 0], 3));
    flag.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
    flag.computeVertexNormals();
    yard.add(m.gold, flag, x, y + h + 1.8, z);
  };
  /** Pointed window with a stone surround, on a wall facing `yaw`. */
  const lancet = (x: number, y: number, z: number, yaw: number, w = 0.9, h = 2.6) => {
    const shape = (k: number) => {
      const a = w / 2 + k;
      return new THREE.Shape().moveTo(-a, -k).lineTo(a, -k).lineTo(a, h * 0.62).quadraticCurveTo(a, h * 0.88 + k, 0, h + k * 1.6).quadraticCurveTo(-a, h * 0.88 + k, -a, h * 0.62).closePath();
    };
    const surround = shape(0.22);
    surround.holes.push(new THREE.Path(shape(0).getPoints(4)));
    yard.add(m.stone, new THREE.ExtrudeGeometry(surround, { depth: 0.4, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -0.18).rotateY(yaw), x, y, z);
    yard.add(m.glass, new THREE.ShapeGeometry(shape(0), 4).translate(0, 0, 0.05).rotateY(yaw), x, y, z);
  };
  const merlons = (x0: number, z0: number, x1: number, z1: number, y: number) => {
    const length = Math.hypot(x1 - x0, z1 - z0), count = Math.round(length / 1.7), yaw = -Math.atan2(z1 - z0, x1 - x0);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      yard.add(m.stone, new THREE.BoxGeometry(0.95, 1.15, 0.55).rotateY(yaw), x0 + (x1 - x0) * t, y + 0.5, z0 + (z1 - z0) * t);
    }
  };
  const tower = (x: number, z: number, r: number, h: number, roofH: number, foot = 0, stone = false) => {
    const wall = stone ? m.stone : m.plaster;
    yard.add(wall, new THREE.CylinderGeometry(r * 0.94, r, h - foot, 18, 1, true), x, (h + foot) / 2, z);
    if (foot > 0) yard.add(m.stone, new THREE.CylinderGeometry(r, r * 0.15, r * 1.7, 18, 1, true), x, foot - r * 0.85, z);
    // Corbels carry a wider look-out storey under the roof.
    yard.add(m.stone, new THREE.CylinderGeometry(r * 1.2, r * 0.95, r * 0.55, 18, 1, true), x, h - r * 0.27, z);
    yard.add(wall, new THREE.CylinderGeometry(r * 1.2, r * 1.2, r * 1.15, 18, 1, true), x, h + r * 0.57, z);
    yard.add(m.gold, new THREE.CylinderGeometry(r * 1.27, r * 1.27, 0.22, 18), x, h + r * 1.15, z);
    roof(r, roofH, x, h + r * 1.2, z);
    const wide = Math.min(0.9, r * 0.42);
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; lancet(x + Math.sin(a) * r * 1.19, h + r * 0.08, z + Math.cos(a) * r * 1.19, a, wide * 0.8, r * 0.8); }
    for (let y = foot + 5; y < h - r * 2; y += 7.5) for (const a of [0, 2.1, -2.1]) lancet(x + Math.sin(a) * r * 0.965, y, z + Math.cos(a) * r * 0.965, a, wide, wide * 2.7);
  };
  /** A block with a steep hipped roof and rows of windows. */
  const hall = (x: number, z: number, w: number, d: number, y: number, h: number, roofH: number, bays: number) => {
    yard.add(m.plaster, new THREE.BoxGeometry(w, h, d), x, y + h / 2, z);
    yard.add(m.stone, new THREE.BoxGeometry(w + 0.7, 0.7, d + 0.7), x, y + h, z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) yard.add(m.stone, new THREE.BoxGeometry(1, h, 1), x + sx * (w / 2 - 0.3), y + h / 2, z + sz * (d / 2 - 0.3));
    const ridge = Math.max(0.05, w - d) / 2, a = w / 2 + 0.5, b = d / 2 + 0.5, t = y + h + 0.35, top = t + roofH;
    const p = [[-a, t, b], [a, t, b], [ridge, top, 0], [-ridge, top, 0], [a, t, -b], [-a, t, -b]];
    const cap = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3, 4, 5, 3, 4, 3, 2, 1, 4, 2, 5, 0, 3].flatMap((i) => p[i]), 3));
    cap.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(36), 2));
    cap.computeVertexNormals();
    yard.add(m.slate, cap, x, 0, z);
    for (let floor = y + 3; floor < y + h - 3; floor += 5.4) for (let i = 0; i < bays; i++) {
      const u = (i + 0.5) / bays - 0.5;
      lancet(x + u * w * 0.86, floor, z + d / 2 + 0.02, 0, 1.15, 3.1);
      lancet(x + w / 2 + 0.02, floor, z + u * d * 0.86, Math.PI / 2, 1.1, 3);
      lancet(x - w / 2 - 0.02, floor, z + u * d * 0.86, -Math.PI / 2, 1.1, 3);
    }
  };

  // Gatehouse with a pointed arch right through it.
  const gate = new THREE.Shape([[-7, 0], [7, 0], [7, 15], [-7, 15]].map(([x, y]) => new THREE.Vector2(x, y)));
  gate.holes.push(new THREE.Path().moveTo(-3.2, -0.01).lineTo(-3.2, 5).quadraticCurveTo(-3.1, 8.2, 0, 9.8).quadraticCurveTo(3.1, 8.2, 3.2, 5).lineTo(3.2, -0.01).closePath());
  yard.add(m.stone, new THREE.ExtrudeGeometry(gate, { depth: 6.5, bevelEnabled: false, curveSegments: 10 }), 0, 0, 11.5);
  merlons(-7, 18, 7, 18, 15);
  yard.add(m.gold, new THREE.TorusGeometry(1.5, 0.16, 6, 24), 0, 12.3, 18.05);
  yard.add(m.glass, new THREE.CircleGeometry(1.42, 24), 0, 12.3, 18.03);
  for (const s of [-1, 1]) {
    tower(s * 8, 16.5, 2.7, 17, 11, 0, true);
    // Curtain wall back to the corner towers.
    yard.add(m.stone, new THREE.BoxGeometry(12, 9.5, 2), s * 15.5, 4.75, 14);
    merlons(s * 10, 14.9, s * 21.5, 14.9, 9.5);
    yard.add(m.stone, new THREE.BoxGeometry(2, 9.5, 28), s * 22, 4.75, -1);
    merlons(s * 22.9, -14, s * 22.9, 13, 9.5);
    tower(s * 22, 14, 2.9, 14, 10, 0, true);
    tower(s * 22, -15, 3.1, 18, 12, 0, true);
    tower(s * 11.5, 2, 2.5, 29, 14);
    tower(s * 14, -11, 2.2, 25, 12);
    // Bartizans hang off the upper keep.
    tower(s * 7, 1.4, 1.35, 41, 9, 34);
    tower(s * 7.2, -9.2, 1.5, 44, 11, 33);
  }
  yard.add(m.stone, new THREE.BoxGeometry(44, 9.5, 2), 0, 4.75, -15);
  merlons(-21, -15.9, 21, -15.9, 9.5);
  hall(0, -4, 22, 13, 0, 21, 8, 4);
  hall(0, -4, 13, 10, 21, 15, 10, 3);
  tower(0, -5.5, 3.3, 52, 20, 30);
  tower(-3.8, -8.5, 1.4, 50, 12, 36);
  tower(4.6, -1.6, 1.2, 47, 10, 36);
}

/**
 * Procedural Disneyland Resort & City Theme Park Builder (Quest 3 90Hz-optimized, Zero-GC animation):
 * - Sleeping Beauty / Cinderella Fairy-Tale Castle (in Disneyland flagship mode)
 * - Giant Animated Ferris Wheel with 16 upright-swinging colorful passenger gondolas + rim fairy lights
 * - Animated Steel Roller Coaster with banked CatmullRom spline track, pylons & moving 4-car coaster train
 * - Spinning Circus Carousel with striped canopy & bobbing horses
 * - Space Mountain Geodesic Dome + Main Street U.S.A. colorful shops + Entry Arch + Kiosks
 */
export function createThemePark(opts: ThemeParkBuildOptions): ThemeParkInstance {
  const root = new THREE.Group();
  const rotY = opts.rotY ?? 0;
  root.position.set(opts.centerX, 0, opts.centerZ);
  root.rotation.y = rotY;

  const portals: StreetPortal[] = [];
  const obstacles: ObstacleRect[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const addLocalObstacle = (lx: number, lz: number, hw: number, hd: number) => {
    const pts = [
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx - hw, lz - hd),
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx + hw, lz - hd),
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx - hw, lz + hd),
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx + hw, lz + hd),
    ];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [wx, wz] of pts) {
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    obstacles.push({ minX, maxX, minZ, maxZ });
  };

  // Shared materials with crisp world-scaled UV tiling (zero stretched polka-dot surfaces!)
  const plazaW = opts.isDisneyland ? 250 : 145;
  const plazaD = opts.isDisneyland ? 260 : 155;
  const plazaTex = track(opts.textures.slabs.clone());
  plazaTex.wrapS = THREE.RepeatWrapping;
  plazaTex.wrapT = THREE.RepeatWrapping;
  plazaTex.repeat.set(Math.round(plazaW / 2.4), Math.round(plazaD / 2.4));
  plazaTex.needsUpdate = true;

  const brickTex = track(opts.textures.brick.clone());
  brickTex.wrapS = THREE.RepeatWrapping;
  brickTex.wrapT = THREE.RepeatWrapping;
  brickTex.repeat.set(opts.isDisneyland ? 13 : 8, Math.round(plazaD * 0.88 / 1.8));
  brickTex.needsUpdate = true;

  const plazaMat = track(
    new THREE.MeshStandardMaterial({
      map: plazaTex,
      color: opts.isDisneyland ? '#cdbfae' : '#b9bcc0',
      roughness: 0.9,
      metalness: 0.02,
    })
  );
  const brickPathMat = track(
    new THREE.MeshStandardMaterial({
      map: brickTex,
      color: '#c9a596',
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const whiteSteelMat = track(new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.36, metalness: 0.42 }));
  const darkSteelMat = track(new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.44, metalness: 0.62 }));
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.25,
      metalness: 0.78,
      emissive: '#d97706',
      emissiveIntensity: 0.18,
    })
  );
  const castleStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: opts.textures.sandstone, normalMap: opts.textures.sandstoneNormal,
      color: '#c3cdf2',
      roughness: 0.76,
      metalness: 0.04,
    })
  );
  const castlePlasterMat = track(new THREE.MeshStandardMaterial({ map: opts.textures.stuccoWall, normalMap: opts.textures.stuccoWallNormal, color: '#f0d3cf', roughness: 0.86 }));
  const castleSlateMat = track(new THREE.MeshStandardMaterial({ map: opts.textures.brick, normalMap: opts.textures.brickNormal, color: '#7f9fd8', roughness: 0.6, side: THREE.DoubleSide }));
  const castleGoldMat = track(new THREE.MeshStandardMaterial({ color: '#d8a83a', roughness: 0.35, metalness: 0.7, side: THREE.DoubleSide }));
  const castleGlassMat = track(new THREE.MeshStandardMaterial({ color: '#2a3550', emissive: '#ffb65a', emissiveIntensity: 0.12, roughness: 0.15, metalness: 0.4 }));
  const royalBlueRoofMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1d4ed8',
      roughness: 0.35,
      metalness: 0.22,
      emissive: '#1e3a8a',
      emissiveIntensity: 0.14,
    })
  );
  const fairyLightMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#fde047',
      emissiveIntensity: 1.65,
      roughness: 0.2,
    })
  );
  const redTrackMat = track(
    new THREE.MeshStandardMaterial({
      color: '#dc2626',
      roughness: 0.34,
      metalness: 0.58,
    })
  );
  const coasterCarMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.28,
      metalness: 0.45,
      emissive: '#b45309',
      emissiveIntensity: 0.18,
    })
  );

  // 1. Park Plaza Deck & Red-Brick Esplanade (grounded foundation skirt prevents edge floating)
  const plazaFoundation = new THREE.Mesh(
    track(new THREE.BoxGeometry(plazaW + 4, 1.8, plazaD + 4)),
    darkSteelMat
  );
  plazaFoundation.position.set(0, -0.92, 0);
  root.add(plazaFoundation);

  const plaza = new THREE.Mesh(track(new THREE.BoxGeometry(plazaW, 0.16, plazaD)), plazaMat);
  plaza.position.set(0, -0.07, 0);
  plaza.receiveShadow = true;
  root.add(plaza);

  const esplanade = new THREE.Mesh(
    track(new THREE.BoxGeometry(opts.isDisneyland ? 24 : 14, 0.08, plazaD * 0.88)),
    brickPathMat
  );
  esplanade.position.set(0, 0.03, opts.isDisneyland ? 18 : 6);
  root.add(esplanade);

  // Park Welcome Arch at +Z entrance
  const archZ = plazaD * 0.46;
  const archGroup = new THREE.Group();
  const pillarGeo = track(new THREE.CylinderGeometry(1.1, 1.35, 11.5, 10));
  for (const sx of [-11, 11]) {
    const pillar = new THREE.Mesh(pillarGeo, castleStoneMat);
    pillar.position.set(sx, 5.75, 0);
    archGroup.add(pillar);
    const finial = new THREE.Mesh(track(new THREE.ConeGeometry(1.6, 3.8, 10)), royalBlueRoofMat);
    finial.position.set(sx, 13.4, 0);
    archGroup.add(finial);
  }
  const archBeam = new THREE.Mesh(track(new THREE.BoxGeometry(24, 3.8, 1.8)), royalBlueRoofMat);
  archBeam.position.set(0, 10.6, 0);
  archGroup.add(archBeam);
  const signTex = venueSign(opts.isDisneyland ? 'disneyland' : 'theme-park');
  const signMat = track(
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
      roughness: 0.35,
    })
  );
  const signFront = new THREE.Mesh(track(new THREE.PlaneGeometry(21, 3.4)), signMat);
  signFront.position.set(0, 10.6, 0.94);
  const signBack = signFront.clone();
  signBack.position.set(0, 10.6, -0.94);
  signBack.rotation.y = Math.PI;
  archGroup.add(signFront, signBack);
  archGroup.position.set(0, 0.1, archZ);
  root.add(archGroup);

  // 2. FAIRY-TALE SLEEPING BEAUTY / CINDERELLA CASTLE (Disneyland Centerpiece!)
  if (opts.isDisneyland) {
    const castle = new THREE.Group();
    castle.position.set(0, 0.1, -24);

    // The moat is a ring with a low wall either side; the bridge crosses it to the gate.
    const moatIn = 28, moatOut = 36;
    const moat = new THREE.Mesh(track(new THREE.CircleGeometry(moatOut, 48).rotateX(-Math.PI / 2)), track(pondWater(opts.uniforms)));
    moat.position.y = 0.3;
    castle.add(moat);
    const yard = new MasonsYard();
    for (const [inner, outer] of [[moatIn - 0.7, moatIn], [moatOut, moatOut + 0.7]]) {
      const ring = new THREE.Shape().absarc(0, 0, outer, 0, Math.PI * 2, false);
      ring.holes.push(new THREE.Path().absarc(0, 0, inner, 0, Math.PI * 2, true));
      yard.add(castleStoneMat, new THREE.ExtrudeGeometry(ring, { depth: 0.85, bevelEnabled: false, curveSegments: 40 }).rotateX(-Math.PI / 2), 0, -0.1, 0);
    }
    const ward = new THREE.Mesh(track(inMetres(new THREE.CylinderGeometry(moatIn - 0.6, moatIn - 0.6, 0.5, 48), castleStoneMat)), castleStoneMat);
    ward.position.y = 0.3;
    castle.add(ward);
    // Humped bridge.
    const hump = new THREE.Shape().moveTo(-6, 0).lineTo(6, 0).lineTo(6, 0.55).quadraticCurveTo(0, 1.75, -6, 0.2).closePath();
    yard.add(castleStoneMat, new THREE.ExtrudeGeometry(hump, { depth: 9, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -4.5).rotateY(Math.PI / 2), 0, 0, 32);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const z = 26.6 + i * 2.2, y = 0.6 + Math.max(0, 1 - Math.abs(z - 32) / 6) * 0.6;
      yard.add(castleStoneMat, new THREE.BoxGeometry(0.4, 1.1, 0.4), s * 4.3, y + 0.5, z);
      yard.add(castleStoneMat, new THREE.BoxGeometry(0.5, 0.22, 2.3), s * 4.3, y + 1.1, z);
    }
    for (const s of [-1, 1]) for (const z of [26.2, 38]) {
      yard.add(castleStoneMat, new THREE.BoxGeometry(0.9, 2.2, 0.9), s * 4.4, 1.2, z);
      const lamp = new THREE.Mesh(track(new THREE.SphereGeometry(0.34, 10, 8)), fairyLightMat);
      lamp.position.set(s * 4.4, 2.6, z);
      castle.add(lamp);
    }
    buildCastle(yard, { stone: castleStoneMat, plaster: castlePlasterMat, slate: castleSlateMat, gold: castleGoldMat, glass: castleGlassMat });
    yard.build(castle, track);
    addLocalObstacle(0, -30, 13, 11);
    // Nobody walks on the water: boxes around the ring, open at the bridge.
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = Math.sin(a) * 32, z = Math.cos(a) * 32;
      if (k !== 0) addLocalObstacle(x + (Math.abs(x) < 14 && z > 0 ? Math.sign(x) * 1.5 : 0), z - 24, 6, 6);
    }

    // Walkable Portal inside the Castle Courtyard (opens into Grand Museum / Royal Hall)
    const [pWx, pWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, 0, -20.6);
    portals.push(
      createLandmarkDoorPortal('museum', 'Sleeping Beauty Castle Hall', pWx, 0, pWz, 1955, rotY)
    );

    root.add(castle);

    // 2B. Space Mountain Sculpted Ribbed White Dome (Tomorrowland — east flank!)
    const smX = 76;
    const smZ = -48;
    const smGroup = new THREE.Group();
    smGroup.position.set(smX, 0.1, smZ);
    const smBaseDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(28.5, 29.8, 5.2, 24)), whiteSteelMat);
    smBaseDrum.position.y = 2.6;
    smGroup.add(smBaseDrum);
    const domeGeo = track(new THREE.ConeGeometry(28.2, 32, 24, 3));
    const smMat = track(
      new THREE.MeshStandardMaterial({
        color: '#eef2f6',
        roughness: 0.34,
        metalness: 0.18,
      })
    );
    const smDome = new THREE.Mesh(domeGeo, smMat);
    smDome.position.y = 21.0;
    smGroup.add(smDome);
    // Exterior sculptural triangular fin buttresses accurately hugging the cone slope
    const slopeLen = Math.hypot(28.2, 32.0);
    const slopeTilt = Math.atan2(28.2, 32.0);
    for (let r = 0; r < 12; r++) {
      const a = (r / 12) * Math.PI * 2;
      const finPivot = new THREE.Group();
      finPivot.rotation.y = -a;
      const rib = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, slopeLen * 0.94, 1.8)), whiteSteelMat);
      rib.position.set(14.4, 20.6, 0);
      rib.rotation.z = slopeTilt;
      finPivot.add(rib);
      smGroup.add(finPivot);
    }
    const smAccentMat = track(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.95,
        roughness: 0.25,
      })
    );
    const smRing = new THREE.Mesh(track(new THREE.CylinderGeometry(29.9, 29.9, 0.75, 28, 1, true)), smAccentMat);
    smRing.position.y = 5.1;
    smGroup.add(smRing);
    const smCanopy = new THREE.Mesh(track(new THREE.BoxGeometry(14, 1.2, 9)), whiteSteelMat);
    smCanopy.position.set(0, 5.6, 28.5);
    smGroup.add(smCanopy);
    root.add(smGroup);
    addLocalObstacle(smX, smZ, 26, 26);

    const [smWx, smWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, smX, smZ + 30);
    portals.push(
      createLandmarkDoorPortal('observatory', 'Space Mountain Observatory', smWx, 0, smWz, 1977, rotY)
    );

    // 2C. Main Street U.S.A. Detailed Victorian Shops (pitched roofs, glowing storefronts, windows, & streetlamps!)
    const street: Array<[ArchStyle, number, string]> = [['haussmann', 13.5, '#e6b9b4'], ['prewar', 11.4, '#e8d3a0'], ['mediterranean', 10.6, '#a9c4e0'], ['haussmann', 12.6, '#b4d8c4'], ['prewar', 12.2, '#cfc4e6'], ['mediterranean', 11.2, '#ecc9a0'], ['haussmann', 13, '#f0e2c6'], ['prewar', 10.8, '#d9a79a']];
    const specs: BuildingSpec[] = [];
    const post = new THREE.LatheGeometry([[0.28, 0], [0.28, 0.35], [0.12, 0.6], [0.08, 3.4], [0.16, 3.6], [0.05, 3.8]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
    const lampSpots: Array<[number, number]> = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const [style, height, tint] = street[i + (side > 0 ? 4 : 0)];
        const sx = side * 24, sz = 28 + i * 20;
        specs.push({ x: sx, y: 0, z: sz, rotation: -side * Math.PI / 2, width: 19.2, depth: 15, height, style, seed: 700 + i * 13 + side * 5, tint: new THREE.Color(tint), shop: true, foundation: 1 });
        lampSpots.push([side * 13.2, sz - 5], [side * 13.2, sz + 5]);
        addLocalObstacle(sx, sz, 7.8, 9.8);
      }
    }
    const mainStreet = new CityArchitecture(specs, createCityFacadeMaterial(opts.uniforms));
    mainStreet.group.userData.architecture = mainStreet;
    root.add(mainStreet.group);
    const posts = new THREE.InstancedMesh(track(post), darkSteelMat, lampSpots.length);
    const globes = new THREE.InstancedMesh(track(new THREE.SphereGeometry(0.3, 12, 8)), fairyLightMat, lampSpots.length);
    lampSpots.forEach(([x, z], i) => {
      posts.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.05, z));
      globes.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 4.05, z));
    });
    root.add(posts, globes);
    // Main Street Cafe & Arcade Portals
    const [cafeWx, cafeWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, -16.2, 48);
    portals.push(
      createLandmarkDoorPortal('cafe', 'Main Street Bakery & Cafe', cafeWx, 0, cafeWz, 2011, rotY + Math.PI / 2)
    );
    const [arcWx, arcWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, 16.2, 48);
    portals.push(
      createLandmarkDoorPortal('arcade', 'Tomorrowland Arcade', arcWx, 0, arcWz, 2022, rotY - Math.PI / 2)
    );
  }

  // 3. GIANT ANIMATED FERRIS WHEEL (Present in BOTH Disneyland & City Theme Parks!)
  const wheelX = opts.isDisneyland ? -76 : -34;
  const wheelZ = opts.isDisneyland ? -32 : -14;
  const wheelRadius = opts.isDisneyland ? 26 : 19;
  const hubY = wheelRadius + 6.5;

  const ferrisGroup = new THREE.Group();
  ferrisGroup.position.set(wheelX, 0.1, wheelZ);
  root.add(ferrisGroup);
  addLocalObstacle(wheelX, wheelZ, 12, 7);

  // Twin A-frame steel support legs aligned precisely from ground to axle hub
  const legSpread = 11;
  const legLen = Math.hypot(hubY, legSpread);
  const legAngle = Math.atan2(legSpread, hubY);
  const legGeo = track(new THREE.CylinderGeometry(0.55, 0.85, legLen, 8));
  for (const sz of [-4.2, 4.2]) {
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, whiteSteelMat);
      leg.position.set(sx * legSpread * 0.5, hubY * 0.5, sz);
      leg.rotation.z = sx * legAngle;
      ferrisGroup.add(leg);
    }
  }
  const axle = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 1.1, 10.5, 12)), goldMat);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(0, hubY, 0);
  ferrisGroup.add(axle);

  // Rotating Wheel Rim + Spokes + Gondolas
  const ferrisRotor = new THREE.Group();
  ferrisRotor.position.set(0, hubY, 0);
  ferrisGroup.add(ferrisRotor);

  for (const rz of [-2.4, 2.4]) {
    const outerRim = new THREE.Mesh(track(new THREE.TorusGeometry(wheelRadius, 0.52, 8, 32)), whiteSteelMat);
    outerRim.position.z = rz;
    ferrisRotor.add(outerRim);
    const innerRim = new THREE.Mesh(track(new THREE.TorusGeometry(wheelRadius * 0.72, 0.34, 6, 24)), goldMat);
    innerRim.position.z = rz;
    ferrisRotor.add(innerRim);
    const lightRing = new THREE.Mesh(track(new THREE.TorusGeometry(wheelRadius - 0.6, 0.18, 6, 32)), fairyLightMat);
    lightRing.position.z = rz * 1.14;
    ferrisRotor.add(lightRing);
  }

  const gondolaCount = 16;
  const gondolaPivots: THREE.Group[] = [];
  const gondolaColors = ['#ef4444', '#3b82f6', '#facc15', '#10b981', '#ec4899', '#8b5cf6', '#f97316', '#06b6d4'];
  const spokeGeo = track(new THREE.CylinderGeometry(0.14, 0.14, wheelRadius * 2, 5));
  const cabGeo = track(new THREE.BoxGeometry(2.6, 2.4, 3.4));
  const cabRoofGeo = track(new THREE.ConeGeometry(2.1, 0.9, 4));
  const gondolaMats = gondolaColors.map((hex) =>
    track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.38, metalness: 0.25 }))
  );

  for (let i = 0; i < gondolaCount; i++) {
    const a = (i / gondolaCount) * Math.PI * 2;
    if (i < gondolaCount / 2) {
      for (const rz of [-2.3, 2.3]) {
        const spoke = new THREE.Mesh(spokeGeo, whiteSteelMat);
        spoke.rotation.z = a;
        spoke.position.z = rz;
        ferrisRotor.add(spoke);
      }
    }
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * wheelRadius, Math.sin(a) * wheelRadius, 0);
    const hanger = new THREE.Mesh(track(new THREE.CylinderGeometry(0.1, 0.1, 1.4, 5)), darkSteelMat);
    hanger.position.y = -0.7;
    const cabin = new THREE.Mesh(cabGeo, gondolaMats[i % gondolaMats.length]);
    cabin.position.y = -2.2;
    const roof = new THREE.Mesh(cabRoofGeo, whiteSteelMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = -0.95;
    pivot.add(hanger, cabin, roof);
    ferrisRotor.add(pivot);
    gondolaPivots.push(pivot);
  }

  // 4. ANIMATED STEEL ROLLER COASTER (Smooth closed banked spline + pylons + 4-car coaster train!)
  const coasterOffsetX = opts.isDisneyland ? 72 : 30;
  const coasterOffsetZ = opts.isDisneyland ? 34 : -4;
  const cScale = opts.isDisneyland ? 1.15 : 0.78;
  const coasterGroup = new THREE.Group();
  coasterGroup.position.set(coasterOffsetX, 0.1, coasterOffsetZ);
  root.add(coasterGroup);

  const coasterPts = [
    new THREE.Vector3(-24 * cScale, 4.5, 22 * cScale),
    new THREE.Vector3(-26 * cScale, 20 * cScale, 0),
    new THREE.Vector3(-12 * cScale, 32 * cScale, -22 * cScale),
    new THREE.Vector3(14 * cScale, 12 * cScale, -24 * cScale),
    new THREE.Vector3(28 * cScale, 24 * cScale, -4 * cScale),
    new THREE.Vector3(20 * cScale, 9 * cScale, 20 * cScale),
    new THREE.Vector3(0, 15 * cScale, 28 * cScale),
  ];
  const coasterCurve = new THREE.CatmullRomCurve3(coasterPts, true, 'centripetal', 0.45);
  // The track leans into its curves: `side`, `up` and `ahead` at any point along it.
  const ahead = new THREE.Vector3(), later = new THREE.Vector3(), lean = new THREE.Vector3(), sideways = new THREE.Vector3(), frame = new THREE.Matrix4();
  const trackFrame = (u: number, at: THREE.Vector3): THREE.Matrix4 => {
    coasterCurve.getPointAt(u, at);
    coasterCurve.getTangentAt(u, ahead);
    coasterCurve.getTangentAt((u + 0.02) % 1, later);
    lean.copy(later).sub(coasterCurve.getTangentAt((u + 0.98) % 1, sideways));
    lean.y = 0;
    lean.multiplyScalar(1.5).add(THREE.Object3D.DEFAULT_UP);
    sideways.crossVectors(lean, ahead).normalize();
    lean.crossVectors(ahead, sideways).normalize();
    return frame.makeBasis(sideways, lean, ahead).setPosition(at);
  };
  const railSteps = 150, rails: [THREE.Vector3[], THREE.Vector3[], THREE.Vector3[]] = [[], [], []];
  const ties = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1.25, 0.1, 0.16)), redTrackMat, railSteps);
  const on = new THREE.Vector3();
  for (let i = 0; i < railSteps; i++) {
    const at = trackFrame(i / railSteps, on);
    rails[0].push(new THREE.Vector3(-0.6, 0.1, 0).applyMatrix4(at));
    rails[1].push(new THREE.Vector3(0.6, 0.1, 0).applyMatrix4(at));
    rails[2].push(new THREE.Vector3(0, -0.5, 0).applyMatrix4(at));
    ties.setMatrixAt(i, at);
  }
  const rail = rails.map((points, i) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 260, i < 2 ? 0.09 : 0.27, i < 2 ? 6 : 10, true));
  coasterGroup.add(new THREE.Mesh(track(mergeGeometries(rail)!), redTrackMat), ties);
  for (const tube of rail) tube.dispose();

  // Steel support pylons (InstancedMesh — 1 draw call!)
  const pylonCount = 26;
  const pylonGeo = track(new THREE.CylinderGeometry(0.32, 0.45, 1.0, 6));
  pylonGeo.translate(0, 0.5, 0);
  const pylonInst = new THREE.InstancedMesh(pylonGeo, whiteSteelMat, pylonCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < pylonCount; i++) {
    const pt = coasterCurve.getPointAt(i / pylonCount);
    dummy.position.set(pt.x, 0, pt.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, Math.max(1, pt.y - 0.6), 1);
    dummy.updateMatrix();
    pylonInst.setMatrixAt(i, dummy.matrix);
  }
  pylonInst.instanceMatrix.needsUpdate = true;
  coasterGroup.add(pylonInst);

  // Animated 4-car Sculpted Open-Cockpit Roller Coaster Train with real seated riders
  const coasterCars: THREE.Group[] = [];
  const chassisGeo = track(new THREE.BoxGeometry(1.75, 0.42, 2.9));
  const sideCowlGeo = track(new THREE.BoxGeometry(0.18, 0.62, 2.75));
  const noseGeo = track(new THREE.CylinderGeometry(0.42, 0.86, 0.95, 8));
  noseGeo.rotateX(Math.PI / 2);
  const lapBarGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 1.38, 6));
  lapBarGeo.rotateZ(Math.PI / 2);
  const seatBackGeo = track(new THREE.BoxGeometry(1.42, 0.85, 0.22));
  const riderTorsoGeo = track(new THREE.BoxGeometry(0.42, 0.56, 0.26));
  const riderHeadGeo = track(new THREE.SphereGeometry(0.17, 7, 6));
  const seatMat = track(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.72 }));
  const skinMat = track(new THREE.MeshStandardMaterial({ color: '#e6b89c', roughness: 0.75 }));
  const riderShirtMats = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899'].map((hex) =>
    track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78 }))
  );
  for (let c = 0; c < 4; c++) {
    const car = new THREE.Group();
    const bodyMat = c === 0 ? redTrackMat : coasterCarMat;
    const chassis = new THREE.Mesh(chassisGeo, bodyMat);
    chassis.position.y = 0.55;
    const leftCowl = new THREE.Mesh(sideCowlGeo, bodyMat);
    leftCowl.position.set(-0.79, 0.96, 0);
    const rightCowl = new THREE.Mesh(sideCowlGeo, bodyMat);
    rightCowl.position.set(0.79, 0.96, 0);
    const frontCowl = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.65, 0.42)), bodyMat);
    frontCowl.position.set(0, 0.92, 1.24);
    const seatBack = new THREE.Mesh(seatBackGeo, seatMat);
    seatBack.position.set(0, 1.12, -0.78);
    const lapBar = new THREE.Mesh(lapBarGeo, darkSteelMat);
    lapBar.position.set(0, 1.16, 0.42);
    car.add(chassis, leftCowl, rightCowl, frontCowl, seatBack, lapBar);
    if (c === 0) {
      const nose = new THREE.Mesh(noseGeo, goldMat);
      nose.scale.set(1.0, 0.62, 1.0);
      nose.position.set(0, 0.84, 1.72);
      car.add(nose);
    }
    // Realistic seated riders inside the open cockpit!
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const rx = rIdx === 0 ? -0.36 : 0.36;
      const torso = new THREE.Mesh(riderTorsoGeo, riderShirtMats[(c * 2 + rIdx) % riderShirtMats.length]);
      torso.position.set(rx, 1.18, -0.18);
      const head = new THREE.Mesh(riderHeadGeo, skinMat);
      head.position.set(rx, 1.64, -0.16);
      car.add(torso, head);
    }
    coasterGroup.add(car);
    coasterCars.push(car);
  }

  // 5. SPINNING CAROUSEL WITH STRIPED CANOPY & BOBBING HORSES
  const carX = opts.isDisneyland ? -56 : 10;
  const carZ = opts.isDisneyland ? 44 : 26;
  const carouselGroup = new THREE.Group();
  carouselGroup.position.set(carX, 0.1, carZ);
  root.add(carouselGroup);
  addLocalObstacle(carX, carZ, 9.5, 9.5);

  const carBase = new THREE.Mesh(track(inMetres(new THREE.CylinderGeometry(9.2, 9.3, 0.6, 40), castleStoneMat)), castleStoneMat);
  carBase.position.y = 0.375;
  carouselGroup.add(carBase);


  const carTrim = new THREE.Mesh(track(new THREE.TorusGeometry(9.4, 0.09, 6, 48).rotateX(Math.PI / 2)), fairyLightMat);
  carTrim.position.y = 5.35;
  carouselGroup.add(carTrim);

  // Scalloped valance: every other panel hangs lower.
  const valance = new MasonsYard();
  const striped = [redTrackMat, whiteSteelMat];
  for (let i = 0; i < 32; i++) {
    const a = ((i + 0.5) / 32) * Math.PI * 2;
    valance.add(striped[i % 2], new THREE.BoxGeometry(1.9, i % 2 ? 0.8 : 1, 0.08).rotateY(a), Math.sin(a) * 9.35, i % 2 ? 5.75 : 5.65, Math.cos(a) * 9.35);
    valance.add(striped[i % 2], new THREE.ConeGeometry(9.45, 4.25, 1, 1, true, a - Math.PI / 32, Math.PI / 16), 0, 7.82, 0);
  }
  valance.build(carouselGroup, track);
  const ceiling = new THREE.Mesh(track(new THREE.CircleGeometry(9.3, 32).rotateX(Math.PI / 2)), castlePlasterMat);
  ceiling.position.y = 6.1;
  carouselGroup.add(ceiling);

  const carCore = new THREE.Mesh(track(inMetres(new THREE.CylinderGeometry(1.7, 1.9, 5.6, 12), castlePlasterMat)), castlePlasterMat);
  carCore.position.y = 3.3;
  carouselGroup.add(carCore);

  const carouselRotor = new THREE.Group();
  carouselGroup.add(carouselRotor);
  const horseMeshes: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  const horsePoleGeo = track(new THREE.CylinderGeometry(0.08, 0.08, 5.2, 5));
  const horse = buildCompleteAnimalGrabGeometry('horse'), horseBodyGeo = track(horse.geometry), horseCoats = ['#f4efe6', '#e8d9c0', '#d9dde2', '#f0cfa8', '#c9b7a6'].map((coat) => track(new THREE.MeshStandardMaterial({ color: coat, roughness: 0.35, vertexColors: Boolean(horse.geometry.attributes.color) })));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const rad = i % 2 === 0 ? 6.6 : 4.6;
    const hx = Math.cos(a) * rad;
    const hz = Math.sin(a) * rad;
    const pole = new THREE.Mesh(horsePoleGeo, goldMat);
    pole.position.set(hx, 3.2, hz);
    carouselRotor.add(pole);

    const steed = new THREE.Mesh(horseBodyGeo, horseCoats[i % horseCoats.length]);
    steed.position.set(hx, 2.2, hz);
    steed.rotation.y = -a;
    steed.scale.setScalar(0.72);
    carouselRotor.add(steed);
    horseMeshes.push({ mesh: steed, phase: i * 0.85 });
  }

  // 6. Colorful Food / Balloon / Churro Kiosks around plaza
  const kioskOffsets: Array<[number, number, string]> = opts.isDisneyland
    ? [
        [-28, 10, '#ec4899'],
        [28, 10, '#0ea5e9'],
        [-42, -8, '#f59e0b'],
        [42, -8, '#10b981'],
      ]
    : [
        [-14, 24, '#ec4899'],
        [30, 26, '#0ea5e9'],
      ];
  const stands = new MasonsYard();
  for (const [kx, kz, hex] of kioskOffsets) {
    const canvas = track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8 }));
    stands.add(castlePlasterMat, new THREE.BoxGeometry(4.2, 1.05, 2.8), kx, 0.55, kz);
    stands.add(darkSteelMat, new THREE.BoxGeometry(4.5, 0.08, 3.1), kx, 1.12, kz);
    stands.add(castlePlasterMat, new THREE.BoxGeometry(4.2, 1.7, 0.12), kx, 1.9, kz - 1.3);
    for (const px of [-2, 2]) for (const pz of [-1.3, 1.3]) stands.add(whiteSteelMat, new THREE.CylinderGeometry(0.05, 0.05, 1.8, 8), kx + px, 1.9, kz + pz);
    for (let i = 0; i < 8; i++) {
      // Striped canvas, gathered to a point.
      const cloth = i % 2 ? canvas : whiteSteelMat, a = (i * Math.PI) / 4;
      stands.add(cloth, new THREE.ConeGeometry(3.1, 1.3, 1, 1, true, a, Math.PI / 4), kx, 3.4, kz);
      stands.add(cloth, new THREE.BoxGeometry(2.38, 0.38, 0.04).rotateY(a + Math.PI / 8), kx + Math.sin(a + Math.PI / 8) * 2.87, 2.6, kz + Math.cos(a + Math.PI / 8) * 2.87);
    }
    addLocalObstacle(kx, kz, 2.5, 2.0);
  }
  stands.build(root, track);

  // Zero-GC scratch vectors for animated roller coaster
  const scratchPos = new THREE.Vector3();

  const update = (elapsed: number, _dt: number) => {
    // 1. Rotate Ferris wheel & counter-rotate gondolas so cabins hang vertically!
    const wheelAngle = elapsed * 0.22;
    ferrisRotor.rotation.z = wheelAngle;
    for (let i = 0; i < gondolaPivots.length; i++) {
      gondolaPivots[i].rotation.z = -wheelAngle + Math.sin(elapsed * 1.4 + i) * 0.04;
    }

    // 2. Spin Carousel & bob painted horses
    carouselRotor.rotation.y = elapsed * 0.55;
    for (let i = 0; i < horseMeshes.length; i++) {
      const h = horseMeshes[i];
      h.mesh.position.y = 2.25 + Math.sin(elapsed * 2.6 + h.phase) * 0.48;
    }

    // 3. Drive 4-car Roller Coaster Train smoothly along banked spline
    const baseU = (elapsed * 0.068) % 1;
    for (let c = 0; c < coasterCars.length; c++) {
      const u = (baseU - c * 0.014 + 1) % 1;
      coasterCars[c].quaternion.setFromRotationMatrix(trackFrame(u, scratchPos));
      coasterCars[c].position.copy(scratchPos);
    }
  };

  return {
    group: root,
    portals,
    obstacles,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

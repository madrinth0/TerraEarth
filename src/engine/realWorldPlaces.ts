import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { InteriorArchetype } from '../types';
import { createLandmarkDoorPortal } from './architecture';
import type { StreetPortal } from './interiors';
import type { ObstacleRect, ParkingSpotSpec } from './livingCity';
import { getProceduralNormalMap, type ProceduralTextureBundle } from './proceduralTextures';
import { applyWeatherSurfaceShader, type UrbanShaderUniforms } from './urbanShader';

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
  | 'diner'
  | 'mcdonalds'
  | 'apple-store'
  | 'walmart'
  | 'target'
  | '7-eleven'
  | 'uniqlo'
  | 'food-truck-meetup'
  | 'farmers-market'
  | 'skatepark-meetup'
  | 'street-concert'
  | 'transit-hub'
  | 'bakery'
  | 'bookshop'
  | 'florist'
  | 'hardware-store'
  | 'library'
  | 'museum'
  | 'hotel'
  | 'university'
  | 'fire-station'
  | 'police-station'
  | 'aquarium'
  | 'toy-store'
  | 'electronics-store'
  | 'post-office'
  | 'pharmacy'
  | 'pet-store'
  | 'garden-centre'
  | 'restaurant'
  | 'sports-centre'
  | 'art-gallery'
  | 'community-centre'
  | 'train-station'
  | 'observatory'
  | 'theatre';


type CommunityVenueProfile = {
  title: string;
  subtitle: string;
  interior: InteriorArchetype;
  wall: string;
  accent: string;
  glass: string;
  height: number;
  width: number;
  depth: number;
};

const COMMUNITY_VENUE_PROFILES: Partial<Record<RealWorldVenueKind, CommunityVenueProfile>> = {
  bakery: { title: 'CORNER BAKERY', subtitle: 'FRESH BREAD • PASTRIES', interior: 'cafe', wall: '#d8b58b', accent: '#a64b32', glass: '#f7d9a7', height: 7, width: 15, depth: 11 },
  bookshop: { title: 'THE READING ROOM', subtitle: 'BOOKS • MAPS • PRINT', interior: 'library', wall: '#8b6b50', accent: '#c49a62', glass: '#d8c4a1', height: 8, width: 16, depth: 12 },
  florist: { title: 'PETAL & STEM', subtitle: 'FLOWERS • PLANTS • GIFTS', interior: 'shop', wall: '#d6c9c2', accent: '#b85c86', glass: '#e9c9d8', height: 7, width: 14, depth: 11 },
  'hardware-store': { title: 'HARDWARE & TOOL CO.', subtitle: 'TOOLS • TIMBER • SUPPLIES', interior: 'shop', wall: '#9aa3a8', accent: '#e09b35', glass: '#c7d6dc', height: 8, width: 20, depth: 14 },
  library: { title: 'PUBLIC LIBRARY', subtitle: 'READ • LEARN • DISCOVER', interior: 'library', wall: '#c7c3b8', accent: '#3d6b78', glass: '#a9d0d6', height: 12, width: 22, depth: 16 },
  museum: { title: 'CITY MUSEUM', subtitle: 'HISTORY • ART • SCIENCE', interior: 'museum', wall: '#c9c1b2', accent: '#a77a45', glass: '#d6e0df', height: 13, width: 24, depth: 17 },
  hotel: { title: 'GRAND HOTEL', subtitle: 'LOBBY • ROOMS • ROOFTOP', interior: 'hotel', wall: '#b9b0a5', accent: '#b58a4b', glass: '#9fc3d4', height: 22, width: 20, depth: 15 },
  university: { title: 'CITY UNIVERSITY', subtitle: 'CAMPUS • STUDENT CENTRE', interior: 'school', wall: '#b7b1a4', accent: '#526c83', glass: '#a9c9d8', height: 15, width: 26, depth: 18 },
  'fire-station': { title: 'FIRE & RESCUE', subtitle: 'EMERGENCY RESPONSE • 24H', interior: 'office', wall: '#b9b8b2', accent: '#c83232', glass: '#b9d8e7', height: 9, width: 22, depth: 15 },
  'police-station': { title: 'POLICE STATION', subtitle: 'COMMUNITY SAFETY • 24H', interior: 'office', wall: '#aab6c2', accent: '#315b88', glass: '#b5d3e1', height: 10, width: 20, depth: 15 },
  aquarium: { title: 'OCEAN DISCOVERY', subtitle: 'AQUARIUM • MARINE LIFE', interior: 'museum', wall: '#245b70', accent: '#35b8c7', glass: '#65c6df', height: 12, width: 24, depth: 17 },
  'toy-store': { title: 'PLAYHOUSE TOYS', subtitle: 'GAMES • MODELS • TOYS', interior: 'shop', wall: '#e4c9a8', accent: '#e16c54', glass: '#f6d8b4', height: 8, width: 16, depth: 12 },
  'electronics-store': { title: 'ELECTRONICS LAB', subtitle: 'COMPUTERS • AUDIO • TECH', interior: 'tech-store', wall: '#727d8d', accent: '#42a6c8', glass: '#9bcbdc', height: 9, width: 18, depth: 13 },
  'post-office': { title: 'POST OFFICE', subtitle: 'MAIL • PARCELS • COLLECTION', interior: 'office', wall: '#d4c9b6', accent: '#c34b3d', glass: '#c2d5dd', height: 8, width: 17, depth: 12 },
  pharmacy: { title: 'COMMUNITY PHARMACY', subtitle: 'HEALTH • CARE • WELLBEING', interior: 'shop', wall: '#e1e5df', accent: '#398d79', glass: '#b9ddd5', height: 7, width: 15, depth: 11 },
  'pet-store': { title: 'PAWS & WHISKERS', subtitle: 'PETS • FOOD • SUPPLIES', interior: 'shop', wall: '#d7c4a6', accent: '#7c9b63', glass: '#c9dfc2', height: 7, width: 15, depth: 11 },
  'garden-centre': { title: 'GREENHOUSE GARDEN', subtitle: 'PLANTS • GARDEN • OUTDOORS', interior: 'shop', wall: '#8d9e80', accent: '#477c50', glass: '#b7d8b4', height: 8, width: 21, depth: 15 },
  restaurant: { title: 'THE CORNER TABLE', subtitle: 'RESTAURANT • OPEN DAILY', interior: 'cafe', wall: '#8d6551', accent: '#d6a45e', glass: '#e7c7a1', height: 8, width: 18, depth: 13 },
  'sports-centre': { title: 'COMMUNITY SPORTS', subtitle: 'COURTS • FITNESS • EVENTS', interior: 'office', wall: '#788694', accent: '#e18a42', glass: '#a9c6d5', height: 12, width: 24, depth: 18 },
  'art-gallery': { title: 'CONTEMPORARY GALLERY', subtitle: 'ART • DESIGN • EXHIBITIONS', interior: 'museum', wall: '#d0cbc1', accent: '#8b6da8', glass: '#c4d4d8', height: 10, width: 20, depth: 15 },
  'community-centre': { title: 'COMMUNITY HOUSE', subtitle: 'MEET • CREATE • CONNECT', interior: 'library', wall: '#c7bba6', accent: '#4d897c', glass: '#b5d7cf', height: 9, width: 20, depth: 15 },
  'train-station': { title: 'CENTRAL RAIL STATION', subtitle: 'LOCAL • REGIONAL • EXPRESS', interior: 'airport', wall: '#8997a3', accent: '#d0a64b', glass: '#a9d1df', height: 13, width: 27, depth: 18 },
  observatory: { title: 'CITY OBSERVATORY', subtitle: 'PLANETARIUM • NIGHT SKY', interior: 'observatory', wall: '#555d75', accent: '#8c83d8', glass: '#9eb8d8', height: 15, width: 19, depth: 16 },
  theatre: { title: 'GRAND THEATRE', subtitle: 'LIVE SHOWS • PERFORMANCES', interior: 'cinema', wall: '#6b4355', accent: '#d7a45e', glass: '#d9b6b1', height: 13, width: 22, depth: 16 },
};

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
  /** `plaza` marks open ground around a shop that the city may plant. */
  clearCenter: { x: number; z: number; r: number; plaza?: boolean };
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

/** Metres from the middle of a road to the back of its pavement. */
const ROAD_FRONTAGE = 13;

/**
 * Car park between a venue's frontage and its road, laid out in real metres. Where the road is too
 * close for the forecourt, the whole venue moves back from it, so call this before anything reads
 * the placement (doors, collision).
 */
function addSurfaceParkingLot(
  parent: THREE.Group,
  placement: RealWorldVenuePlacement,
  textures: ProceduralTextureBundle,
  uniforms: UrbanShaderUniforms,
  scale: number,
  opts: {
    lotWidth: number;
    lotDepth: number;
    lotCenterZ: number;
    stallCount: number;
    venueName: string;
    parkingOut: ParkingSpotSpec[];
  }
): void {
  const width = Math.min(opts.lotWidth * scale, 74);
  // Everything built so far decides where the forecourt ends; signs at the lot's edge stand beside it.
  let front = 0;
  const box = new THREE.Box3();
  parent.position.set(0, 0, 0);
  parent.rotation.y = 0;
  parent.updateMatrixWorld(true);
  for (const child of parent.children) {
    box.setFromObject(child);
    if (Math.abs(box.min.x + box.max.x) * 0.5 * scale < width * 0.42) front = Math.max(front, box.max.z * scale);
  }
  parent.rotation.y = placement.rotY;

  const facing: [number, number] = [Math.sin(placement.rotY), Math.cos(placement.rotY)];
  const toRoad = placement.roadAxis === 'x' ? (placement.roadCoord - placement.z) * facing[1] : (placement.roadCoord - placement.x) * facing[0];
  const hasRoad = toRoad > 0 && toRoad < 120;
  let depth = width > 50 ? 19 : 13.5;
  if (hasRoad) {
    const setback = THREE.MathUtils.clamp(front + 1 + depth + ROAD_FRONTAGE - toRoad, 0, 26);
    placement.x -= facing[0] * setback;
    placement.z -= facing[1] * setback;
    depth = Math.min(depth, toRoad + setback - ROAD_FRONTAGE - front - 1);
  }
  parent.position.set(placement.x, 0, placement.z);
  if (depth < 11.5) return;

  const near = front + 1, far = near + depth, middle = (near + far) / 2;
  const slab = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const finish = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!.scale(1 / scale, 1 / scale, 1 / scale), material);
    parts.forEach((part) => part.dispose());
    mesh.receiveShadow = true;
    mesh.userData.nonDestructibleBuilding = true;
    parent.add(mesh);
  };
  const surface = (color: string, roughness: number) =>
    applyWeatherSurfaceShader(new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, color, roughness }), uniforms, { puddleBias: 0.3, terrain: false });

  const tarmac = [slab(width, 0.08, depth, 0, 0.03, middle)];
  if (hasRoad) tarmac.push(slab(7, 0.08, ROAD_FRONTAGE - 4, 0, 0.03, far + (ROAD_FRONTAGE - 4) / 2));
  for (const part of tarmac) {
    const { position, uv } = part.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / 54, position.getZ(i) / 54);
  }
  finish(tarmac, surface('#74777b', 0.93));

  const kerbs = [-1, 1].map((side) => slab(0.3, 0.2, depth, (side * width) / 2, 0.08, middle));
  for (const side of [-1, 1]) kerbs.push(slab((width - 7) / 2, 0.2, 0.3, side * (width + 7) * 0.25, 0.08, far));
  finish(kerbs, surface('#c9c7c0', 0.88));

  // One row noses in to the building; a deep lot has a second row along the road.
  const paint: THREE.BufferGeometry[] = [];
  const bays: Array<{ x: number; z: number; yaw: number }> = [];
  const pitch = 2.8, count = Math.floor((width - 3) / pitch);
  for (const [z, yaw] of depth > 17 ? [[near + 3, Math.PI], [far - 3, 0]] as const : [[near + 3, Math.PI]] as const) {
    for (let i = 0; i <= count; i++) {
      const x = (i - count / 2) * pitch;
      if (yaw === 0 && Math.abs(x) < 4.5) continue;
      paint.push(slab(0.11, 0.012, 5, x, 0.074, z));
      const centre = x + pitch / 2;
      if (i < count && !(yaw === 0 && Math.abs(centre) < 6)) bays.push({ x: centre, z, yaw });
    }
  }
  for (const side of [-1, 1]) for (let x = 7; x < width / 2 - 4; x += 12) {
    const z = depth > 17 ? middle : far - 4;
    paint.push(slab(1.7, 0.012, 0.14, side * x, 0.074, z), new THREE.CylinderGeometry(0.42, 0.42, 0.012, 3).rotateY((side * Math.PI) / 2).translate(side * (x + 1.1), 0.074, z));
  }
  finish(paint, new THREE.MeshStandardMaterial({ color: '#e9ebea', roughness: 0.85 }));

  const posts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 0.9);
    posts.push(new THREE.CylinderGeometry(0.07, 0.1, 7, 8).translate(x, 3.5, middle), slab(1.5, 0.12, 0.34, x - side * 0.7, 7, middle), new THREE.CylinderGeometry(0.22, 0.24, 0.5, 10).translate(x, 0.3, middle));
  }
  finish(posts, new THREE.MeshStandardMaterial({ color: '#4b535a', roughness: 0.5, metalness: 0.4 }));

  // Live bays are spread over the lot. Positions are local units: the venue is scaled afterwards.
  const live = Math.min(opts.stallCount, bays.length);
  const [entryX, entryZ] = toWorldXZ(placement.x, placement.z, placement.rotY, 0, (far + 3) / scale);
  for (let i = 0; i < live; i++) {
    const bay = bays[Math.floor(((i + 0.5) * bays.length) / live)];
    const [x, z] = toWorldXZ(placement.x, placement.z, placement.rotY, bay.x / scale, bay.z / scale);
    opts.parkingOut.push({ x, y: 0.09 / scale, z, yaw: placement.rotY + bay.yaw, roadAxis: placement.roadAxis, roadCoord: placement.roadCoord, entryX, entryZ, venue: opts.venueName });
  }
}

/**
 * Builds recognizable real-world buildings with authentic branding signs, architectural detail,
 * attached parking lots/garages, obstacle bounds for pedestrians, and enterable doors!
 */
/** Near-black shells read as holes in the street; keep the brand hue but give walls a real albedo. */
function liftDarkWalls(root: THREE.Group): void {
  const size = new THREE.Vector3();
  const hsl = { h: 0, s: 0, l: 0 };
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !material.isMeshStandardMaterial || material.transparent) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox!.getSize(size);
    if (size.y < 2.4 || size.x < 5 || size.z < 3) return;
    material.color.getHSL(hsl);
    // Brand colours keep their saturation; dull dark walls are lightened.
    if (hsl.l < 0.36 || (hsl.l < 0.4 && hsl.s > 0.8)) material.color.setHSL(hsl.h, hsl.s > 0.8 ? hsl.s * 0.85 : Math.min(hsl.s, 0.24), hsl.s > 0.8 ? 0.4 : 0.36 + hsl.l * 0.4);
    material.metalness = Math.min(material.metalness, 0.1);
  });
}

/**
 * Glazing with something behind it. Shopfronts show shelving, people-height clutter and ceiling
 * lights between mullions; windows are dark by day and some of them are lit at night.
 */
function createVenueGlass(uniforms: UrbanShaderUniforms, kind: 'shopfront' | 'window'): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#2f3f4a', roughness: 0.12, metalness: 0.45 });
  const shop = kind === 'shopfront';
  material.customProgramCacheKey = () => `tf-venue-${kind}`;
  material.userData.tfVariant = kind;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uUfNightFactor = uniforms.uUfNightFactor;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVenuePos;\nvarying vec3 vVenueNormal;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vVenuePos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vVenueNormal = mat3( modelMatrix ) * objectNormal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uUfNightFactor;
        varying vec3 vVenuePos;
        varying vec3 vVenueNormal;
        float venueHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }`)
      .replace('#include <emissivemap_fragment>', shop ? `
        vec3 vn = normalize( vVenueNormal );
        float along = dot( vVenuePos.xz, vec2( vn.z, -vn.x ) );
        // Parallax: the display sits about a metre and a half behind the glass.
        vec3 ray = normalize( vVenuePos - cameraPosition );
        float slide = 1.5 / max( 0.35, abs( dot( ray, vn ) ) );
        vec2 deep = vec2( along + dot( ray.xz, vec2( vn.z, -vn.x ) ) * slide, vVenuePos.y + ray.y * slide );
        float soften = clamp( fwidth( along ) * 3.0, 0.0, 1.0 );
        // Tall glazing shows one floor above another.
        float storey = floor( vVenuePos.y / 5.2 );
        deep.y = clamp( deep.y - storey * 5.2, 0.0, 5.2 );
        vec2 bay = floor( deep / vec2( 0.62, 0.52 ) ) + storey * 37.0;
        vec2 inBay = fract( deep / vec2( 0.62, 0.52 ) );
        float item = venueHash( bay );
        float goods = step( 0.12, inBay.x ) * step( inBay.x, 0.35 + item * 0.6 ) * step( inBay.y, 0.35 + fract( item * 7.0 ) * 0.5 ) * step( deep.y, 2.3 ) * step( 0.25, item );
        vec3 stock = 0.35 + 0.5 * cos( 6.283 * ( item + vec3( 0.0, 0.3, 0.6 ) ) );
        float shelf = step( 0.92, inBay.y ) * step( deep.y, 2.3 );
        vec3 room = mix( vec3( 0.55, 0.42, 0.28 ), vec3( 1.0, 0.86, 0.64 ), smoothstep( 0.0, 3.4, deep.y ) );
        room = mix( room, stock * vec3( 0.9, 0.75, 0.55 ), goods * 0.8 * ( 1.0 - soften ) );
        room *= 1.0 - shelf * 0.55 * ( 1.0 - soften );
        room += vec3( 1.0, 0.9, 0.7 ) * smoothstep( 0.42, 0.5, abs( fract( deep.x / 2.4 ) - 0.5 ) ) * step( 3.0, deep.y ) * 0.9 * ( 1.0 - soften );
        // Mullions and transoms, never thinner than a pixel.
        vec2 grid = abs( fract( vec2( along / 1.9, vVenuePos.y / 2.6 ) + 0.5 ) - 0.5 ) * vec2( 1.9, 2.6 );
        vec2 blur = vec2( fwidth( along ), fwidth( vVenuePos.y ) );
        vec2 bars = ( 1.0 - smoothstep( vec2( 0.05 ), vec2( 0.05 ) + blur * 1.4, grid ) ) / ( 1.0 + blur * 2.5 );
        float frame = max( bars.x, bars.y );
        if ( abs( vn.y ) > 0.5 ) { room = vec3( 0.0 ); frame = 0.0; }
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05 ), frame );
        totalEmissiveRadiance += room * ( 1.0 - frame ) * mix( 0.22, 0.95, uUfNightFactor );` : `
        vec3 vn = normalize( vVenueNormal );
        vec2 cell = floor( vec2( dot( vVenuePos.xz, vec2( vn.z, -vn.x ) ) / 5.2, vVenuePos.y / 4.4 ) );
        float lit = step( 0.5, venueHash( cell + 17.0 ) );
        totalEmissiveRadiance += mix( vec3( 1.0, 0.74, 0.42 ), vec3( 0.85, 0.92, 1.0 ), step( 0.7, venueHash( cell + 3.0 ) ) ) * lit * uUfNightFactor * 0.75;`);
  };
  return material;
}

/** Box faces stretch their texture to fit by default; this lays it out at its real size instead. */
function tileVenueBoxes(root: THREE.Group, textures: ProceduralTextureBundle, scale: number): void {
  const library = new Set<unknown>(Object.values(textures));
  const metresPerTile = 11;
  for (const child of root.children) {
    const mesh = child as THREE.Mesh<THREE.BoxGeometry>;
    const map = (mesh.material as unknown as THREE.MeshStandardMaterial)?.map;
    if (!mesh.isMesh || mesh.geometry.type !== 'BoxGeometry' || !map || !library.has(map) || mesh.geometry.userData.tiled) continue;
    mesh.geometry.userData.tiled = true;
    const { width, height, depth } = mesh.geometry.parameters;
    const { uv, normal } = mesh.geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      const u = Math.abs(normal.getX(i)) > 0.5 ? depth : width;
      const v = Math.abs(normal.getY(i)) > 0.5 ? depth : height;
      uv.setXY(i, (uv.getX(i) * u * scale) / metresPerTile / map.repeat.x, (uv.getY(i) * v * scale) / metresPerTile / map.repeat.y);
    }
  }
}

/**
 * Gives the plain boxes venues are made of a back-of-house: plinth, piers, coping, windows and a
 * service door on the sides and rear. The front is left alone, that is where signs and glazing are.
 */
function dressVenueShells(root: THREE.Group, textures: ProceduralTextureBundle, uniforms: UrbanShaderUniforms, scale: number): void {
  const trim: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const steel: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const hsl = { h: 0, s: 0, l: 0 };
  const place = new THREE.Matrix4();
  for (const child of [...root.children]) {
    const mesh = child as THREE.Mesh<THREE.BoxGeometry>;
    const material = mesh.material as unknown as THREE.MeshStandardMaterial;
    if (!mesh.isMesh || mesh.geometry.type !== 'BoxGeometry' || material.transparent || material.emissiveMap) continue;
    if (mesh.rotation.x || mesh.rotation.y || mesh.rotation.z) continue;
    // Everything below is in real metres; the venue group is scaled up afterwards.
    const w = mesh.geometry.parameters.width * scale;
    const h = mesh.geometry.parameters.height * scale;
    const d = mesh.geometry.parameters.depth * scale;
    const base = mesh.position.y * scale - h / 2;
    // Brand colours belong on the fascia; seen from above, a roof is grey membrane.
    material.color.getHSL(hsl);
    if (w > 8 && d > 5 && base + h > 3.5 && (hsl.s > 0.4 || w > 40)) {
      roofs.push(new THREE.BoxGeometry(w - 0.5, 0.12, d - 0.5).translate(mesh.position.x * scale, base + h + 0.05, mesh.position.z * scale));
    }
    if (w < 12 || d < 10 || h < 5 || base > 1.5) continue;
    const cx = mesh.position.x * scale, cz = mesh.position.z * scale;
    const add = (list: THREE.BufferGeometry[], bw: number, bh: number, bd: number, x: number, y: number, z: number) =>
      list.push(new THREE.BoxGeometry(bw, bh, bd).applyMatrix4(place.makeTranslation(cx + x, base + y, cz + z)));
    // On a wall: `along` runs across it, `out` is depth from its face.
    const wall = (side: number, list: THREE.BufferGeometry[], along: number, y: number, width: number, height: number, out: number) => {
      if (side === 2) add(list, width, height, out * 2, along, y, -d / 2);
      else add(list, out * 2, height, width, (side ? 1 : -1) * (w / 2), y, along);
    };
    for (const x of [-1, 1]) add(trim, 0.45, 0.9, d + 0.5, x * (w / 2), h + 0.3, 0);
    for (const z of [-1, 1]) add(trim, w + 0.5, 0.9, 0.45, 0, h + 0.3, z * (d / 2));
    const storeys = Math.max(1, Math.floor((h - 1) / 4.4));
    for (let side = 0; side < 3; side++) {
      const length = side === 2 ? w : d;
      const bays = Math.max(2, Math.round(length / 5.2));
      const bay = length / bays;
      wall(side, trim, 0, 0.45, length + 0.3, 0.9, 0.14);
      for (let b = 0; b <= bays; b++) wall(side, trim, -length / 2 + b * bay, h / 2, 0.55, h, 0.2);
      for (let s = 1; s < storeys; s++) wall(side, trim, 0, 1 + (s * (h - 1)) / storeys, length, 0.3, 0.12);
      for (let s = 0; s < storeys; s++) {
        const tall = (h - 1) / storeys;
        const middle = 1 + (s + 0.55) * tall;
        for (let b = 0; b < bays; b++) {
          const along = -length / 2 + (b + 0.5) * bay;
          if (side === 2 && s === 0 && b === 0) {
            wall(side, steel, along, 1.5, 2.8, 3, 0.08);
            continue;
          }
          const height = tall * 0.44;
          wall(side, glass, along, middle, bay * 0.6, height, 0.06);
          wall(side, trim, along, middle - height / 2 - 0.08, bay * 0.66, 0.16, 0.2);
          wall(side, steel, along, middle, 0.09, height, 0.1);
        }
      }
    }
  }
  const finish = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    if (!parts.length) return;
    const merged = mergeGeometries(parts)!.scale(1 / scale, 1 / scale, 1 / scale);
    parts.forEach((part) => part.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.receiveShadow = true;
    mesh.userData.nonDestructibleBuilding = true;
    root.add(mesh);
  };
  finish(trim, new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#c9c3b8', roughness: 0.85 }));
  finish(roofs, new THREE.MeshStandardMaterial({ color: '#8b8a86', roughness: 0.95 }));
  finish(glass, createVenueGlass(uniforms, 'window'));
  finish(steel, new THREE.MeshStandardMaterial({ color: '#5d666d', roughness: 0.5, metalness: 0.5 }));
}

export function createRealWorldVenue(
  spec: RealWorldVenuePlacement,
  textures: ProceduralTextureBundle,
  uniforms: UrbanShaderUniforms
): RealWorldPlaceOutput {
  // A copy: the car park may set the venue further back from its road.
  const placement = { ...spec };
  const root = new THREE.Group();
  root.position.set(placement.x, 0, placement.z);
  root.rotation.y = placement.rotY;

  // The older venue shells were authored like tiny kiosks. Scale each building,
  // forecourt and entrance together so the exterior matches its full-size interior.
  const venueScaleByKind: Partial<Record<RealWorldVenueKind, number>> = {
    // Keep exterior shell dimensions aligned with the metre-scale interior footprint.
    ikea: 2.8, tesco: 3.0, costco: 3.0, walmart: 3.0, target: 3.0,
    'apple-store': 2.4, uniqlo: 2.7, '7-eleven': 1.9,
    starbucks: 1.8, 'shopping-centre': 3.2, gym: 2.5,
    'parking-garage': 2.0, 'petrol-station': 2.0, cinema: 3.0,
    hospital: 4.0, mcdonalds: 1.9,
    'food-truck-meetup': 1.0, 'farmers-market': 1.3,
    'skatepark-meetup': 1.2, 'street-concert': 1.2, 'transit-hub': 1.8,
    bakery: 1.9, bookshop: 1.9, florist: 1.8, 'hardware-store': 2.2,
    library: 2.7, museum: 3.0, hotel: 3.0, university: 3.0,
    'fire-station': 2.6, 'police-station': 2.6, aquarium: 3.0, 'toy-store': 1.9,
    'electronics-store': 2.1, 'post-office': 2.0, pharmacy: 1.8, 'pet-store': 1.8,
    'garden-centre': 2.4, restaurant: 2.1, 'sports-centre': 2.8,
    'art-gallery': 2.5, 'community-centre': 2.5, 'train-station': 3.0,
    observatory: 2.6, theatre: 2.8,
  };
  const venueScale = venueScaleByKind[placement.kind] ?? 1.8;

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
  const warmGlassMat = createVenueGlass(uniforms, 'shopfront');
  const metalMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22),
    color: '#475569',
    roughness: 0.48,
    metalness: 0.55,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22),
    color: '#cbd5e1',
    roughness: 0.84,
    metalness: 0.06,
  });

  const addPortal = (archetype: InteriorArchetype, label: string, localDoorX: number, localDoorZ: number) => {
    const [wx, wz] = toWorldXZ(placement.x, placement.z, placement.rotY, localDoorX * venueScale, localDoorZ * venueScale);
    portals.push(createLandmarkDoorPortal(archetype, label, wx, 0, wz, placement.seed, placement.rotY));
  };

  let clearR = 32;

  if (placement.kind === 'ikea') {
    clearR = 40;
    const blueMat = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32),
      color: '#0051ba',
      roughness: 0.52,
      metalness: 0.32,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32),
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
    totemPole.position.set(-16.5, 9, 7);
    const totemSign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 1.4), signMat);
    totemSign.position.set(-16.5, 16.5, 7);
    root.add(totemPole, totemSign);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
    const wallMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#edf1f5', roughness: 0.72 });
    const blueTrim = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#00539f', roughness: 0.45, metalness: 0.22 });
    const redTrim = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#ee1c2e', roughness: 0.42, metalness: 0.18 });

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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
      map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32),
      color: '#d4dce4',
      roughness: 0.56,
      metalness: 0.38,
    });
    const redMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#e31837', roughness: 0.42, metalness: 0.2 });
    const navyMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#005daa', roughness: 0.45, metalness: 0.2 });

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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
    const timberMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, normalMap: getProceduralNormalMap(textures.woodFloor), normalScale: new THREE.Vector2(0.24, 0.24), color: '#6b4423', roughness: 0.78 });
    const darkBrick = new THREE.MeshStandardMaterial({ map: textures.brick, normalMap: textures.brickNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#27272a', roughness: 0.8 });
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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#e4ddcf', roughness: 0.78 });
    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 22), stoneMat);
    leftWing.position.set(-14, 7, -8);
    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 22), stoneMat);
    rightWing.position.set(14, 7, -8);
    const atrium = new THREE.Mesh(new THREE.BoxGeometry(16, 12.5, 20), warmGlassMat);
    atrium.position.set(0, 6.25, -7);
    // Barrel vault over the atrium: panes between steel ribs, with a glazed lunette at each end.
    const vaultGlass = new THREE.MeshPhysicalMaterial({ color: '#c9dde4', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
    const vaultSteel = new THREE.MeshStandardMaterial({ color: '#e4e7e8', roughness: 0.45, metalness: 0.3 });
    const panes = new THREE.CylinderGeometry(8, 8, 20, 24, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).scale(1, 0.62, 1);
    const ribs: THREE.BufferGeometry[] = [];
    for (let i = 0; i <= 10; i++) ribs.push(new THREE.TorusGeometry(8, i % 5 ? 0.09 : 0.16, 5, 24, Math.PI).scale(1, 0.62, 1).translate(0, 0, -10 + i * 2));
    for (let i = 0; i <= 12; i++) {
      const angle = (i / 12) * Math.PI, x = Math.cos(angle) * 8, y = Math.sin(angle) * 4.96;
      ribs.push(new THREE.BoxGeometry(0.1, 0.1, 20).translate(x, y, 0));
      for (const z of [-10, 10]) if (i % 2 === 0 && i > 0 && i < 12) ribs.push(new THREE.BoxGeometry(0.09, y, 0.09).translate(x, y / 2, z));
    }
    const vault = new THREE.Group();
    vault.add(new THREE.Mesh(panes, vaultGlass), new THREE.Mesh(mergeGeometries(ribs)!, vaultSteel));
    ribs.forEach((rib) => rib.dispose());
    for (const z of [-10, 10]) {
      const lunette = new THREE.Mesh(new THREE.CircleGeometry(8, 24, 0, Math.PI).scale(1, 0.62, 1), vaultGlass);
      lunette.position.z = z;
      vault.add(lunette);
    }
    vault.position.set(0, 12.5, -7);
    root.add(leftWing, rightWing, atrium, vault);
    // Street front: display windows between stone piers, a string course and a coping.
    const piers: THREE.BufferGeometry[] = [], displays: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) piers.push(new THREE.BoxGeometry(0.5, 13.6, 0.5).translate(side * (7.35 + i * 3.3), 6.8, 3.15));
      for (const [y, h] of [[0.25, 0.5], [6.7, 0.6], [13.7, 0.7]]) piers.push(new THREE.BoxGeometry(14.2, h, 0.6).translate(side * 14, y, 3.15));
      for (let i = 0; i < 4; i++) for (const [y, h] of [[3.45, 5.8], [10, 5]]) displays.push(new THREE.BoxGeometry(2.8, h, 0.16).translate(side * (9 + i * 3.3), y, 3.05));
    }
    root.add(new THREE.Mesh(mergeGeometries(piers)!, new THREE.MeshStandardMaterial({ color: '#d3cabb', roughness: 0.8 })), new THREE.Mesh(mergeGeometries(displays)!, warmGlassMat));
    for (const part of [...piers, ...displays]) part.dispose();

    // Sculpted Multi-Tier Marble Entrance Plaza Fountain (textured stone rim, upper bowl, rippling water & central spray!)
    const fountainStone = new THREE.MeshStandardMaterial({ map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24), color: '#e2ddd4', roughness: 0.68 });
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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
    const darkMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#1e293b', roughness: 0.52, metalness: 0.35 });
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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
      map: textures.asphalt, normalMap: textures.asphaltNormal, normalScale: new THREE.Vector2(0.18, 0.18),
      color: '#475569',
      roughness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const pillarMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#cbd5e1', roughness: 0.82 });
    const blueSignTrim = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#1d4ed8', roughness: 0.42 });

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
    const shopWall = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#f1f5f9', roughness: 0.72 });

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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
    const decoMat = new THREE.MeshStandardMaterial({ map: textures.brick, normalMap: textures.brickNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#312e81', roughness: 0.65 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#a9782a',
      roughness: 0.4,
      metalness: 0.4,
    });

    const theater = new THREE.Mesh(new THREE.BoxGeometry(22, 12, 18), decoMat);
    theater.position.set(0, 6, -5);
    theater.castShadow = true;
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(16, 2.8, 3.8), goldMat);
    marquee.position.set(0, 5.4, 5.2);
    // Lit letter board inside the gold frame, edged with bulbs.
    const boardTex = getVenueSignTexture('cinema-marquee', { bg: '#f7efd8', fg: '#20180f', title: 'TONIGHT 7:15 9:40', subtitle: 'NEW FILMS EVERY FRIDAY', accentBar: '#b91c1c', accentColor: '#7f1d1d' });
    const letterBoard = new THREE.Mesh(new THREE.BoxGeometry(14.6, 1.9, 0.12), new THREE.MeshStandardMaterial({ map: boardTex, emissiveMap: boardTex, emissive: '#ffffff', emissiveIntensity: 0.35 }));
    letterBoard.position.set(0, 5.4, 7.12);
    const bulbs = Array.from({ length: 48 }, (_, i) => new THREE.SphereGeometry(0.1, 7, 5).translate(-7.6 + (i % 24) * 0.661, i < 24 ? 4.2 : 6.6, 7.14));
    const bulbRow = new THREE.Mesh(mergeGeometries(bulbs)!, new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffdf9e', emissiveIntensity: 1.1 }));
    bulbs.forEach((bulb) => bulb.dispose());
    root.add(letterBoard, bulbRow);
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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
    const whiteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#f8fafc', roughness: 0.58 });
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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 26,
      lotDepth: 12,
      lotCenterZ: 14.5,
      stallCount: 6,
      venueName: 'City Hospital',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -6, 14.5, 9.6));
    addPortal('office', `City General Hospital${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.8);
  } else if (placement.kind === 'mcdonalds') {
    clearR = 26;
    const darkClad = new THREE.MeshStandardMaterial({ map: textures.brick, normalMap: textures.brickNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#292524', roughness: 0.84 });
    const redAccent = new THREE.MeshStandardMaterial({ color: '#da291c', roughness: 0.55 });
    const goldArchMat = new THREE.MeshStandardMaterial({
      color: '#ffc72c',
      emissive: '#f59e0b',
      emissiveIntensity: 0.48,
      roughness: 0.35,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(17, 5.4, 12), darkClad);
    body.position.set(0, 2.7, -3.5);
    const roofVisor = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.9, 12.8), redAccent);
    roofVisor.position.set(0, 5.2, -3.5);
    const yellowBrow = new THREE.Mesh(new THREE.BoxGeometry(18.0, 0.35, 13.2), goldArchMat);
    yellowBrow.position.set(0, 5.7, -3.5);
    const glassFront = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.2, 0.4), warmGlassMat);
    glassFront.position.set(0, 1.8, 2.55);
    root.add(body, roofVisor, yellowBrow, glassFront);

    // Sculpted Golden Arches on roof & roadside pylon
    for (const ax of [-1.05, 1.05]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.24, 8, 16, Math.PI), goldArchMat);
      arch.position.set(ax, 6.4, 2.4);
      root.add(arch);
    }

    const signTex = getVenueSignTexture('mcdonalds', {
      bg: '#da291c',
      fg: '#ffc72c',
      title: "McDONALD'S",
      subtitle: 'DRIVE-THRU • McCAFÉ • 24H',
      accentBar: '#ffc72c',
      accentColor: '#ffffff',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(10.5, 2.7, 0.4), signMat);
    signBoard.position.set(0, 4.6, 2.8);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 18,
      lotDepth: 11,
      lotCenterZ: 11.2,
      stallCount: 5,
      venueName: "McDonald's Drive-Thru",
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -3.5, 9.0, 6.5));
    addPortal('cafe', `McDonald's & McCafé${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 3.6);
  } else if (placement.kind === 'apple-store') {
    clearR = 28;
    const silverRoofMat = new THREE.MeshStandardMaterial({
      map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22),
      color: '#e2e8f0',
      roughness: 0.35,
      metalness: 0.65,
    });
    const oakTableMat = new THREE.MeshStandardMaterial({
      map: textures.woodFloor, normalMap: getProceduralNormalMap(textures.woodFloor), normalScale: new THREE.Vector2(0.24, 0.24),
      color: '#d6b388',
      roughness: 0.72,
    });

    // Iconic Glass Cube & Cantilevered Carbon-Fiber Silver Roof Pavilion
    const glassPavilion = new THREE.Mesh(new THREE.BoxGeometry(20, 7.6, 14), glassMat);
    glassPavilion.position.set(0, 3.8, -3.0);
    const floatingRoof = new THREE.Mesh(new THREE.BoxGeometry(23.5, 0.55, 17.5), silverRoofMat);
    floatingRoof.position.set(0, 7.85, -3.0);
    const stonePlinth = new THREE.Mesh(new THREE.BoxGeometry(24, 0.24, 20), concreteMat);
    stonePlinth.position.set(0, 0.12, -1.0);
    root.add(glassPavilion, floatingRoof, stonePlinth);

    // Product tables are populated even when viewed from outside through the glass cube.
    const exteriorPhoneMat = new THREE.MeshPhysicalMaterial({
      color: '#172b3f', emissive: '#173b59', emissiveIntensity: 0.38,
      roughness: 0.12, metalness: 0.3, clearcoat: 1,
    });
    const exteriorAluminum = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.25, metalness: 0.84 });
    for (const tx of [-5.5, 0, 5.5]) {
      for (const tz of [-5.2, -1.2]) {
        const table = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 1.6), oakTableMat);
        table.position.set(tx, 0.55, tz);
        table.castShadow = true;
        table.receiveShadow = true;
        root.add(table);
        for (let product = 0; product < 3; product++) {
          const phone = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.055, 0.68), exteriorAluminum);
          phone.position.set(tx - 0.92 + product * 0.92, 1.04, tz);
          phone.rotation.x = -0.12;
          const display = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.012, 0.62), exteriorPhoneMat);
          display.position.set(phone.position.x, 1.075, tz);
          display.rotation.x = -0.12;
          root.add(phone, display);
        }
        const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.055, 0.9), exteriorAluminum);
        tablet.position.set(tx, 1.04, tz + 0.48);
        tablet.rotation.x = -0.12;
        const tabletScreen = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.012, 0.82), exteriorPhoneMat);
        tabletScreen.position.set(tx, 1.075, tz + 0.48);
        tabletScreen.rotation.x = -0.12;
        root.add(tablet, tabletScreen);
      }
    }

    const signTex = getVenueSignTexture('apple-store', {
      bg: '#0f172a',
      fg: '#f8fafc',
      title: 'APPLE STORE',
      subtitle: 'FLAGSHIP PAVILION • GENIUS BAR',
      accentBar: '#38bdf8',
      accentColor: '#bae6fd',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.55,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.4, 0.35), signMat);
    signBoard.position.set(0, 6.4, 4.15);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 20,
      lotDepth: 10,
      lotCenterZ: 13.0,
      stallCount: 5,
      venueName: 'Apple Flagship Store',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -3.0, 10.5, 7.5));
    addPortal('shop', `Apple Flagship Store & Genius Bar${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.8);
  } else if (placement.kind === 'walmart') {
    clearR = 40;
    const wmBlue = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#0071ce', roughness: 0.58 });
    const wmGray = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#cbd5e1', roughness: 0.82 });
    const wmSpark = new THREE.MeshStandardMaterial({ color: '#ffc220', emissive: '#f59e0b', emissiveIntensity: 0.35 });

    const supercenter = new THREE.Mesh(new THREE.BoxGeometry(36, 10.2, 21), wmGray);
    supercenter.position.set(0, 5.1, -6.5);
    const blueCenterFront = new THREE.Mesh(new THREE.BoxGeometry(16, 11.4, 2.2), wmBlue);
    blueCenterFront.position.set(0, 5.7, 3.6);
    const sparkBar = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.9, 21.4), wmSpark);
    sparkBar.position.set(0, 9.6, -6.5);
    root.add(supercenter, blueCenterFront, sparkBar);

    const signTex = getVenueSignTexture('walmart', {
      bg: '#0071ce',
      fg: '#ffffff',
      title: 'WALMART ★',
      subtitle: 'SUPERCENTER • GROCERY • PHARMACY',
      accentBar: '#ffc220',
      accentColor: '#fde047',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(13.5, 3.6, 0.45), signMat);
    signBoard.position.set(0, 8.8, 4.85);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 34,
      lotDepth: 14,
      lotCenterZ: 14.8,
      stallCount: 8,
      venueName: 'Walmart Supercenter',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -6.2, 18.5, 11.5));
    addPortal('shop', `Walmart Supercenter${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.5);
  } else if (placement.kind === 'target') {
    clearR = 36;
    const tgtWhite = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#f8fafc', roughness: 0.78 });
    const tgtRed = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#cc0000', roughness: 0.52 });

    const box = new THREE.Mesh(new THREE.BoxGeometry(30, 9.8, 19), tgtWhite);
    box.position.set(0, 4.9, -6.0);
    const redPortal = new THREE.Mesh(new THREE.BoxGeometry(12, 10.6, 2.4), tgtRed);
    redPortal.position.set(0, 5.3, 3.2);
    root.add(box, redPortal);

    // Iconic red concrete Target bollard spheres along the entrance walkway!
    for (const bx of [-6.5, -3.2, 3.2, 6.5]) {
      const bollard = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), tgtRed);
      bollard.position.set(bx, 0.55, 5.8);
      root.add(bollard);
    }

    const signTex = getVenueSignTexture('target', {
      bg: '#cc0000',
      fg: '#ffffff',
      title: '◎ TARGET',
      subtitle: 'EXPECT MORE • PAY LESS',
      accentBar: '#ffffff',
      accentColor: '#fecaca',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.4, 0.45), signMat);
    signBoard.position.set(0, 8.2, 4.55);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 28,
      lotDepth: 13,
      lotCenterZ: 14.0,
      stallCount: 7,
      venueName: 'Target Superstore',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -5.8, 15.5, 10.2));
    addPortal('shop', `Target Department Store${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.0);
  } else if (placement.kind === '7-eleven') {
    clearR = 22;
    const brickWall = new THREE.MeshStandardMaterial({ map: textures.brick, normalMap: textures.brickNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#d6c7b2', roughness: 0.84 });
    const greenBand = new THREE.MeshStandardMaterial({ color: '#008061', roughness: 0.5 });
    const orangeBand = new THREE.MeshStandardMaterial({ color: '#f58220', emissive: '#ea580c', emissiveIntensity: 0.28 });
    const redBand = new THREE.MeshStandardMaterial({ color: '#ee2737', emissive: '#dc2626', emissiveIntensity: 0.28 });

    const store = new THREE.Mesh(new THREE.BoxGeometry(15, 4.8, 10), brickWall);
    store.position.set(0, 2.4, -3.0);
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.42, 10.4), orangeBand);
    s1.position.set(0, 4.45, -3.0);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.42, 10.4), greenBand);
    s2.position.set(0, 4.0, -3.0);
    const s3 = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.42, 10.4), redBand);
    s3.position.set(0, 3.55, -3.0);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(11.5, 2.7, 0.4), warmGlassMat);
    glass.position.set(0, 1.6, 2.1);
    root.add(store, s1, s2, s3, glass);

    const signTex = getVenueSignTexture('7-eleven', {
      bg: '#008061',
      fg: '#ffffff',
      title: '7-ELEVEN',
      subtitle: '24 HOURS • COFFEE • KONBINI',
      accentBar: '#f58220',
      accentColor: '#fde047',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.52,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.4, 0.35), signMat);
    signBoard.position.set(0, 5.7, 2.2);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 15,
      lotDepth: 9,
      lotCenterZ: 9.5,
      stallCount: 4,
      venueName: '7-Eleven 24H Mart',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -3.0, 8.0, 5.5));
    addPortal('shop', `7-Eleven 24H Convenience Store${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 3.2);
  } else if (placement.kind === 'uniqlo') {
    clearR = 26;
    const facadeMat = new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22), color: '#f1f5f9', roughness: 0.72 });
    const uqRed = new THREE.MeshStandardMaterial({ color: '#e60012', emissive: '#dc2626', emissiveIntensity: 0.35 });

    const flagship = new THREE.Mesh(new THREE.BoxGeometry(20, 14, 15), facadeMat);
    flagship.position.set(0, 7, -4.5);
    const glassCurtain = new THREE.Mesh(new THREE.BoxGeometry(17.5, 11.5, 0.45), warmGlassMat);
    glassCurtain.position.set(0, 6.0, 3.1);
    const redCubeLogo = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.4, 0.9), uqRed);
    redCubeLogo.position.set(-6.4, 11.2, 3.4);
    root.add(flagship, glassCurtain, redCubeLogo);

    const signTex = getVenueSignTexture('uniqlo', {
      bg: '#e60012',
      fg: '#ffffff',
      title: 'UNIQLO • ZARA',
      subtitle: 'GLOBAL FASHION FLAGSHIP',
      accentBar: '#1e293b',
      accentColor: '#f8fafc',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.0, 0.4), signMat);
    signBoard.position.set(1.5, 11.2, 3.4);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 20,
      lotDepth: 10,
      lotCenterZ: 11.5,
      stallCount: 5,
      venueName: 'Uniqlo & Zara Flagship',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -4.5, 10.5, 8.0));
    addPortal('shop', `Uniqlo & Zara Fashion Flagship${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 4.2);
  } else if (placement.kind === 'food-truck-meetup') {
    // ACTIVE SOCIAL MEETUP: Street Food Truck Festival & String-Lit Picnic Plaza!
    clearR = 28;
    const plazaStone = new THREE.MeshStandardMaterial({
      map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22),
      color: '#d6d3d1',
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const timberMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, normalMap: getProceduralNormalMap(textures.woodFloor), normalScale: new THREE.Vector2(0.24, 0.24), color: '#92623a', roughness: 0.84 });
    const stringLightMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#f59e0b',
      emissiveIntensity: 0.85,
    });

    const plazaPad = new THREE.Mesh(new THREE.BoxGeometry(26, 0.1, 18), plazaStone);
    plazaPad.position.set(0, 0.01, -1.0);
    root.add(plazaPad);

    // 3 Gourmet Food Trucks parked in a semi-circle around the meetup tables
    const truckColors = ['#ef4444', '#0ea5e9', '#eab308'];
    const truckCoords: Array<[number, number, number]> = [
      [-8.5, -5.5, 0.25],
      [0, -7.2, 0],
      [8.5, -5.5, -0.25],
    ];
    truckCoords.forEach(([tx, tz, ry], idx) => {
      const tMat = new THREE.MeshStandardMaterial({ color: truckColors[idx], roughness: 0.55, metalness: 0.22 });
      const truck = new THREE.Group();
      truck.position.set(tx, 0, tz);
      truck.rotation.y = ry;
      const body = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.9, 2.5), tMat);
      body.position.y = 1.85;
      const window = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 0.2), warmGlassMat);
      window.position.set(0, 2.1, 1.28);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.12, 1.4), tMat);
      awning.position.set(0, 2.8, 1.85);
      truck.add(body, window, awning);
      root.add(truck);
    });

    // 4 Community Picnic Tables with colourful umbrellas & overhead festival string lights
    for (const px of [-5.2, 5.2]) {
      for (const pz of [-1.2, 3.6]) {
        const table = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.8, 1.6), timberMat);
        table.position.set(px, 0.45, pz);
        const umb = new THREE.Mesh(
          new THREE.ConeGeometry(1.7, 0.65, 8),
          new THREE.MeshStandardMaterial({ color: px < 0 ? '#f97316' : '#10b981', roughness: 0.78 })
        );
        umb.position.set(px, 2.45, pz);
        root.add(table, umb);
      }
    }
    const festivalArch = new THREE.Mesh(new THREE.BoxGeometry(20, 0.18, 0.18), stringLightMat);
    festivalArch.position.set(0, 4.4, 2.5);
    root.add(festivalArch);

    const signTex = getVenueSignTexture('food-truck-meetup', {
      bg: '#1c1917',
      fg: '#fbbf24',
      title: 'FOOD TRUCK MEETUP',
      subtitle: 'STREET TACOS • RAMEN • CRAFT COFFEE',
      accentBar: '#f97316',
      accentColor: '#fde68a',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.55,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.8, 2.4, 0.35), signMat);
    signBoard.position.set(0, 4.8, 6.8);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 22,
      lotDepth: 9,
      lotCenterZ: 12.8,
      stallCount: 5,
      venueName: 'Food Truck Meetup Plaza',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -6.5, 11.5, 3.2));
    addPortal('cafe', `Street Food Truck Meetup Plaza${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.2);
  } else if (placement.kind === 'farmers-market') {
    // ACTIVE SOCIAL MEETUP: Open-Air Artisan Farmers Market & Community Square
    clearR = 28;
    const cobbleMat = new THREE.MeshStandardMaterial({
      map: textures.sandstone, normalMap: textures.sandstoneNormal, normalScale: new THREE.Vector2(0.24, 0.24),
      color: '#c7baa8',
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, normalMap: getProceduralNormalMap(textures.woodFloor), normalScale: new THREE.Vector2(0.24, 0.24), color: '#855834', roughness: 0.86 });
    const canopyGreen = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.8 });
    const canopyCream = new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.8 });

    const pad = new THREE.Mesh(new THREE.BoxGeometry(26, 0.1, 18), cobbleMat);
    pad.position.set(0, 0.01, -1.0);
    root.add(pad);

    // 6 Open-Air Market Booths with pitched canvas canopies & harvest tables
    for (const sx of [-7.5, 0, 7.5]) {
      for (const [idx, sz] of [-4.5, 2.0].entries()) {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.0, 2.2), woodMat);
        counter.position.set(sx, 0.55, sz);
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(3.2, 1.2, 4),
          (idx + Math.round(sx)) % 2 === 0 ? canopyGreen : canopyCream
        );
        roof.rotation.y = Math.PI / 4;
        roof.position.set(sx, 3.1, sz);
        root.add(counter, roof);
      }
    }

    const signTex = getVenueSignTexture('farmers-market', {
      bg: '#14532d',
      fg: '#fef08a',
      title: 'FARMERS MARKET',
      subtitle: 'ORGANIC PRODUCE • BAKERY • MEETUP',
      accentBar: '#22c55e',
      accentColor: '#dcfce7',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(10.0, 2.4, 0.35), signMat);
    signBoard.position.set(0, 4.5, 6.8);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 22,
      lotDepth: 9,
      lotCenterZ: 12.8,
      stallCount: 5,
      venueName: 'Artisan Farmers Market',
      parkingOut: parkingSpots,
    });
    addPortal('shop', `Open-Air Farmers Market & Meetup${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.2);
  } else if (placement.kind === 'skatepark-meetup') {
    // ACTIVE SOCIAL MEETUP: Urban Skatepark Bowl & Streetball Court Meetup!
    clearR = 30;
    const courtMat = new THREE.MeshStandardMaterial({
      map: textures.asphalt, normalMap: textures.asphaltNormal, normalScale: new THREE.Vector2(0.18, 0.18),
      color: '#1d4ed8',
      roughness: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const skateConcrete = new THREE.MeshStandardMaterial({
      map: textures.concrete, normalMap: textures.concreteNormal, normalScale: new THREE.Vector2(0.22, 0.22),
      color: '#94a3b8',
      roughness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const orangeRim = new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#ea580c', emissiveIntensity: 0.3 });

    const deck = new THREE.Mesh(new THREE.BoxGeometry(28, 0.1, 18), skateConcrete);
    deck.position.set(0, 0.01, -1.0);
    const bballCourt = new THREE.Mesh(new THREE.BoxGeometry(12, 0.12, 14), courtMat);
    bballCourt.position.set(6.5, 0.02, -1.0);
    root.add(deck, bballCourt);

    // Basketball hoops at both ends of the streetball court
    for (const hz of [-7.4, 5.4]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.6, 8), metalMat);
      pole.position.set(6.5, 1.8, hz);
      const backboard = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.2, 0.12), warmGlassMat);
      backboard.position.set(6.5, 3.3, hz + (hz < 0 ? 0.3 : -0.3));
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 6, 14), orangeRim);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.set(6.5, 3.05, hz + (hz < 0 ? 0.65 : -0.65));
      root.add(pole, backboard, hoop);
    }

    // Concrete Quarter-Pipe Skate Ramps & Grind Rail on the left half
    for (const rx of [-11.5, -2.5]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 12), skateConcrete);
      ramp.position.set(rx, 0.9, -1.0);
      ramp.rotation.z = rx < -7 ? -0.35 : 0.35;
      root.add(ramp);
    }
    const grindRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.55, 7.5), orangeRim);
    grindRail.position.set(-7.0, 0.32, -1.0);
    root.add(grindRail);

    const signTex = getVenueSignTexture('skatepark-meetup', {
      bg: '#0f172a',
      fg: '#38bdf8',
      title: 'SKATE & STREETBALL',
      subtitle: 'COMMUNITY SPORTS PARK & MEETUP',
      accentBar: '#f97316',
      accentColor: '#fdba74',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.4, 0.35), signMat);
    signBoard.position.set(0, 4.4, 7.5);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 22,
      lotDepth: 9,
      lotCenterZ: 13.0,
      stallCount: 5,
      venueName: 'Skatepark & Streetball Meetup',
      parkingOut: parkingSpots,
    });
    addPortal('office', `Urban Skatepark & Streetball Clubhouse${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 5.8);
  } else if (placement.kind === 'street-concert') {
    // ACTIVE SOCIAL MEETUP: Outdoor Amphitheatre & Live Street Concert Stage
    clearR = 30;
    const stageDeckMat = new THREE.MeshStandardMaterial({ map: textures.woodFloor, normalMap: getProceduralNormalMap(textures.woodFloor), normalScale: new THREE.Vector2(0.24, 0.24), color: '#3f2e21', roughness: 0.82 });
    const shellMat = new THREE.MeshStandardMaterial({
      map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.28, 0.28),
      color: '#f8fafc',
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    const stageGlow = new THREE.MeshStandardMaterial({
      color: '#a855f7',
      emissive: '#9333ea',
      emissiveIntensity: 0.75,
    });

    const stageBase = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 8), stageDeckMat);
    stageBase.position.set(0, 0.6, -5.0);
    // Curve the acoustic bandshell cleanly BEHIND the stage (-Z) opening toward the audience (+Z) so it never blocks the sign!
    const acousticShell = new THREE.Mesh(
      new THREE.CylinderGeometry(7.8, 8.2, 8.2, 18, 1, true, Math.PI * 0.5, Math.PI),
      shellMat
    );
    acousticShell.position.set(0, 4.4, -3.2);
    const lightTruss = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.48, 0.48), stageGlow);
    lightTruss.position.set(0, 7.1, -1.35);
    const trussPostL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.2, 0.45), stageDeckMat);
    trussPostL.position.set(-7.4, 3.6, -1.35);
    const trussPostR = trussPostL.clone();
    trussPostR.position.x = 7.4;
    root.add(stageBase, acousticShell, lightTruss, trussPostL, trussPostR);

    // Audience amphitheatre benches facing the stage
    for (const bz of [0.5, 3.2, 5.8]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(14, 0.55, 0.9), stageDeckMat);
      bench.position.set(0, 0.3, bz);
      root.add(bench);
    }

    const signTex = getVenueSignTexture('street-concert', {
      bg: '#2e1065',
      fg: '#f0abfc',
      title: 'LIVE CONCERT PLAZA',
      subtitle: 'OUTDOOR AMPHITHEATRE • MUSIC MEETUP',
      accentBar: '#c084fc',
      accentColor: '#ffffff',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.58,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.4, 0.35), signMat);
    signBoard.position.set(0, 8.45, -1.25);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 20,
      lotDepth: 9,
      lotCenterZ: 12.2,
      stallCount: 5,
      venueName: 'Live Concert Amphitheatre',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -5.5, 8.5, 4.5));
    addPortal('museum', `Live Music Amphitheatre & Backstage${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, 1.5);
  } else if (placement.kind === 'transit-hub') {
    // ACTIVE SOCIAL MEETUP: Metro Subway Portal & City Bus Terminal Meetup
    clearR = 24;
    const metroBlue = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      emissive: '#0369a1',
      emissiveIntensity: 0.35,
      roughness: 0.45,
    });

    const canopyArch = new THREE.Mesh(new THREE.BoxGeometry(14, 0.5, 6.5), glassMat);
    canopyArch.position.set(-3.5, 3.8, -2.0);
    canopyArch.rotation.x = -0.12;
    const metroWalls = new THREE.Mesh(new THREE.BoxGeometry(8, 3.2, 5.5), concreteMat);
    metroWalls.position.set(-3.5, 1.6, -2.5);
    const busShelter = new THREE.Mesh(new THREE.BoxGeometry(8.5, 3.0, 3.2), warmGlassMat);
    busShelter.position.set(6.5, 1.5, 1.5);
    const totem = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.2, 0.8), metroBlue);
    totem.position.set(1.5, 3.1, 3.8);
    root.add(canopyArch, metroWalls, busShelter, totem);

    const signTex = getVenueSignTexture('transit-hub', {
      bg: '#0c4a6e',
      fg: '#38bdf8',
      title: 'METRO & BUS HUB',
      subtitle: 'CENTRAL TRANSIT STATION • EXPRESS LINES',
      accentBar: '#0284c7',
      accentColor: '#e0f2fe',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.0, 2.2, 0.35), signMat);
    signBoard.position.set(-3.5, 4.8, 1.2);
    root.add(signBoard);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: 18,
      lotDepth: 9,
      lotCenterZ: 10.5,
      stallCount: 4,
      venueName: 'Metro Transit Park & Ride',
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, -3.5, -2.5, 4.5, 3.2));
    addPortal('office', `Metro Station Concourse & Café${placement.cityTag ? ` (${placement.cityTag})` : ''}`, -3.5, 1.8);
  } else if (COMMUNITY_VENUE_PROFILES[placement.kind]) {
    // Modular civic and high-street venues: seeded facade details keep each instance distinct.
    const profile = COMMUNITY_VENUE_PROFILES[placement.kind]!;
    clearR = Math.max(profile.width, profile.depth) * 1.25;
    const wallMat = new THREE.MeshStandardMaterial({
      map: textures.stuccoWall,
      normalMap: textures.stuccoWallNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      color: profile.wall,
      roughness: 0.78,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      normalMap: textures.corrugatedMetalNormal,
      normalScale: new THREE.Vector2(0.3, 0.3),
      color: profile.accent,
      roughness: 0.46,
      metalness: 0.22,
    });
    const glassFacade = new THREE.MeshPhysicalMaterial({
      color: profile.glass,
      roughness: 0.12,
      metalness: 0.18,
      transparent: true,
      opacity: 0.72,
      clearcoat: 0.9,
    });
    const width = profile.width;
    const depth = profile.depth;
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, profile.height, depth), wallMat);
    body.position.set(0, profile.height * 0.5, -depth * 0.42);
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.65, 0.48, depth + 0.65), accentMat);
    roof.position.set(0, profile.height + 0.18, -depth * 0.42);
    // The brand colour is a fascia line; the roof itself is ordinary membrane and gravel.
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width - 0.5, 0.1, depth - 0.5), new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#8b8a86', roughness: 0.95 }));
    deck.position.set(0, profile.height + 0.43, -depth * 0.42);
    root.add(roof, deck);

    const windowCount = Math.max(3, Math.floor(width / 3.5));
    const windowGeo = new THREE.BoxGeometry(Math.min(3.1, width / windowCount - 0.45), Math.min(3.4, profile.height * 0.42), 0.18);
    const mullionMat = new THREE.MeshStandardMaterial({ color: '#d8e1e8', roughness: 0.38, metalness: 0.62 });
    for (let i = 0; i < windowCount; i++) {
      const x = (i - (windowCount - 1) * 0.5) * (width / windowCount);
      const windowMesh = new THREE.Mesh(windowGeo, glassFacade);
      windowMesh.position.set(x, Math.min(profile.height * 0.52, 4.4), depth * 0.085);
      root.add(windowMesh);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.075, windowGeo.parameters.height + 0.12, 0.12), mullionMat);
      mullion.position.set(x, windowMesh.position.y, depth * 0.19);
      root.add(mullion);
    }

    const entrance = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3.4, 0.28), warmGlassMat);
    entrance.position.set(0, 1.7, depth * 0.095);
    root.add(entrance);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.36, 2.4), accentMat);
    canopy.position.set(0, 3.65, depth * 0.55);
    root.add(canopy);

    // A handful of seed-driven roof units, planters and lights create real variation without extra draw-call-heavy clutter.
    let detailSeed = placement.seed >>> 0;
    const detailRand = () => {
      detailSeed = (detailSeed + 0x6d2b79f5) | 0;
      let value = Math.imul(detailSeed ^ (detailSeed >>> 15), 1 | detailSeed);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 2 + Math.floor(detailRand() * 4); i++) {
      const unit = new THREE.Mesh(new THREE.BoxGeometry(1.1 + detailRand() * 1.8, 0.55 + detailRand() * 0.55, 1.0 + detailRand() * 1.4), metalMat);
      unit.position.set((detailRand() - 0.5) * (width - 4), profile.height + 0.62, -depth * 0.42 + (detailRand() - 0.5) * (depth - 3));
      root.add(unit);
    }
    for (const side of [-1, 1]) {
      const planter = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 0.9), concreteMat);
      planter.position.set(side * (width * 0.36), 0.28, depth * 0.66);
      root.add(planter);
      const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 1), new THREE.MeshStandardMaterial({ color: '#4f8658', roughness: 0.88 }));
      shrub.position.set(planter.position.x, 1.05, planter.position.z);
      root.add(shrub);
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.9, 8), metalMat);
      bollard.position.set(side * 2.3, 0.45, depth * 0.78);
      root.add(bollard);
    }

    const signTex = getVenueSignTexture(placement.kind, {
      bg: profile.accent,
      fg: '#ffffff',
      title: profile.title,
      subtitle: profile.subtitle,
      accentBar: profile.wall,
      accentColor: '#ffffff',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.16,
      roughness: 0.52,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(Math.min(width * 0.72, 13), 1.8, 0.24), signMat);
    sign.position.set(0, profile.height - 1.15, depth * 0.1);
    root.add(sign);

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
      lotWidth: Math.min(24, width + 5),
      lotDepth: 9,
      lotCenterZ: depth * 0.9 + 6,
      stallCount: Math.max(3, Math.floor(width / 4)),
      venueName: profile.title,
      parkingOut: parkingSpots,
    });
    obstacles.push(makeObstacleBox(placement.x, placement.z, placement.rotY, 0, -depth * 0.42, width * 0.5, depth * 0.5));
    addPortal(profile.interior, `${profile.title} Interior${placement.cityTag ? ` (${placement.cityTag})` : ''}`, 0, depth * 0.56);
  } else {
    // 'diner' — Retro Chrome & Red Drive-Thru Burger Diner
    clearR = 24;
    const creamMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.28, 0.28), color: '#fef3c7', roughness: 0.48 });
    const redMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, normalMap: textures.corrugatedMetalNormal, normalScale: new THREE.Vector2(0.32, 0.32), color: '#dc2626', emissive: '#b91c1c', emissiveIntensity: 0.22, roughness: 0.42 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(16, 4.8, 10), creamMat);
    body.position.set(0, 2.4, -3.5);
    const roofBand = new THREE.Mesh(new THREE.BoxGeometry(16.5, 1.0, 10.5), redMat);
    roofBand.position.set(0, 4.6, -3.5);
    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(13, 2.6, 0.4), warmGlassMat);
    frontGlass.position.set(0, 1.8, 1.65);
    root.add(body, roofBand, frontGlass);

    const signTex = getVenueSignTexture('diner', {
      bg: '#b911c1',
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

    addSurfaceParkingLot(root, placement, textures, uniforms, venueScale, {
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
  root.scale.setScalar(venueScale);

  // Keep collision, parking and NPC entry metadata in sync with the enlarged
  // exterior. Uniform scaling preserves each entrance/parking yaw.
  const scaleWorldPoint = (x: number, z: number): [number, number] => [
    placement.x + (x - placement.x) * venueScale,
    placement.z + (z - placement.z) * venueScale,
  ];
  for (const obstacle of obstacles) {
    const corners = [
      scaleWorldPoint(obstacle.minX, obstacle.minZ),
      scaleWorldPoint(obstacle.maxX, obstacle.minZ),
      scaleWorldPoint(obstacle.maxX, obstacle.maxZ),
      scaleWorldPoint(obstacle.minX, obstacle.maxZ),
    ];
    obstacle.minX = Math.min(...corners.map((p) => p[0]));
    obstacle.maxX = Math.max(...corners.map((p) => p[0]));
    obstacle.minZ = Math.min(...corners.map((p) => p[1]));
    obstacle.maxZ = Math.max(...corners.map((p) => p[1]));
  }
  for (const spot of parkingSpots) {
    [spot.x, spot.z] = scaleWorldPoint(spot.x, spot.z);
    spot.y *= venueScale;
    [spot.entryX, spot.entryZ] = scaleWorldPoint(spot.entryX, spot.entryZ);
    if (spot.rampX !== undefined && spot.rampZ !== undefined) {
      [spot.rampX, spot.rampZ] = scaleWorldPoint(spot.rampX, spot.rampZ);
    }
    if (spot.rampY !== undefined) spot.rampY *= venueScale;
  }

  liftDarkWalls(root);
  tileVenueBoxes(root, textures, venueScale);
  dressVenueShells(root, textures, uniforms, venueScale);

  return {
    group: root,
    portals,
    parkingSpots,
    obstacles,
    clearCenter: { x: placement.x, z: placement.z, r: clearR * venueScale, plaza: true },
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
    map: textures.woodFloor, normalMap: getProceduralNormalMap(textures.woodFloor), normalScale: new THREE.Vector2(0.24, 0.24),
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

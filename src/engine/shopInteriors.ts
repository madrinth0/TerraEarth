import * as THREE from 'three';
import type { Furnisher, Hall, Occupant } from './interiorKit';
import { furnishServed, type ServedKind } from './servedInteriors';

/** Shop floors, a cinema and a furniture store, furnished from the shared interior kit. */
export type ShopKind = 'pharmacy' | 'convenience' | 'bookstore' | 'electronics' | 'apparel' | 'hardware' | 'department-store' | 'market' | 'ikea' | 'cinema' | ServedKind;

const REMEDIES = ['VITAMINS', 'COLD & FLU', 'SKIN CARE', 'BABY'], HARDWARE = ['FIXINGS', 'POWER TOOLS', 'PLUMBING', 'ELECTRICAL'];
const SERVED: readonly string[] = ['coffee-chain', 'restaurant', 'fast-food', 'diner', 'library', 'museum'];
const SHOPS: readonly string[] = ['pharmacy', 'convenience', 'bookstore', 'electronics', 'apparel', 'hardware', 'department-store', 'market', 'ikea', 'cinema', ...SERVED];
export const isShopKind = (theme: string | null): theme is ShopKind => theme !== null && SHOPS.includes(theme);

const CLOTH = ['#2e3b4e', '#b9553f', '#d8cfc0', '#52695a', '#8a93a0', '#c99a3f', '#6d3547', '#e9e6df'];
const BOOKS = ['#7d2f2b', '#2d4a63', '#c69a4b', '#355c48', '#e2d8c3', '#4b3a5e', '#a85a32', '#22303c'];
const MEDICINE = ['#f4f6f5', '#7cc3b5', '#e9eef0', '#5b9bd0', '#f1c1b4', '#dfe9e4', '#e98f6c', '#b9d8ea'];
const SNACKS = ['#c8372d', '#f0b429', '#2f6fb0', '#3f9254', '#7d4a9c', '#e2703a', '#efe9dc', '#22303c'];
const TOOLS = ['#d9a13a', '#3a4650', '#b5452f', '#7e8a92', '#2f6a8a', '#c7c1b4', '#4e6b47', '#e0762c'];

/** Garments on a floor rail along X, sorted into runs of one colour. */
function rail(f: Furnisher, x: number, y: number, z: number, yaw: number, seed: number): void {
  f.at(x, y, z, yaw).rod(0.018, 0.018, 1.45, -0.95, 0.72, 0, '#2f353b', 'metal', 8).rod(0.018, 0.018, 1.45, 0.95, 0.72, 0, '#2f353b', 'metal', 8).box(1.94, 0.03, 0.03, 0, 1.45, 0, '#2f353b', 'metal');
  for (const s of [-1, 1]) f.box(0.05, 0.03, 0.56, s * 0.95, 0.015, 0, '#2f353b', 'metal');
  for (let i = 0; i < 16; i++) {
    const cloth = CLOTH[(Math.floor(i / 4) + seed) % CLOTH.length], long = 0.72 + ((seed + Math.floor(i / 4)) % 3) * 0.12, gx = -0.86 + i * 0.115;
    f.add(new THREE.CylinderGeometry(0.17, 0.26, long, 10).scale(0.16, 1, 1).translate(gx, 1.3 - long / 2, 0), cloth, 'fabric').add(new THREE.CylinderGeometry(0.03, 0.17, 0.09, 8).scale(0.3, 1, 1).translate(gx, 1.345, 0), cloth, 'fabric').rod(0.004, 0.004, 0.08, gx, 1.42, 0, '#aeb8c0', 'metal', 4);
  }
}

/** Table of folded stacks. */
function foldedTable(f: Furnisher, x: number, y: number, z: number, seed: number): void {
  f.at(x, y, z).table(2.2, 1.1, 0.8, '#b08a60');
  for (let i = 0; i < 10; i++) for (let k = 0; k < 4 + ((i + seed) % 3); k++) f.soft(0.32, 0.045, 0.4, -0.84 + (i % 5) * 0.42, 0.825 + k * 0.046, i < 5 ? -0.27 : 0.27, CLOTH[(i + seed + (k > 3 ? 1 : 0)) % CLOTH.length], 'fabric', 0.015);
}

/** Steel pallet racking along Z, three beams high, loaded with cartons. */
function palletRack(f: Furnisher, x: number, y: number, z: number, run: number, height: number, seed: number): void {
  const bays = Math.max(1, Math.round(run / 2.8)), bay = run / bays, levels = Math.floor(height / 1.7);
  f.at(x, y, z);
  for (let b = 0; b <= bays; b++) for (const s of [-1, 1]) {
    f.box(0.1, height, 0.1, s * 0.52, height / 2, -run / 2 + b * bay, '#2c5d8f', 'metal');
    if (s > 0) for (let k = 0; k < levels * 2; k++) f.box(1, 0.04, 0.04, 0, 0.4 + k * 0.85, -run / 2 + b * bay, '#2c5d8f', 'metal');
  }
  for (let l = 0; l < levels; l++) {
    const base = l * 1.7 + 0.12;
    if (l) for (const s of [-1, 1]) f.box(0.06, 0.12, run, s * 0.52, base - 0.06, 0, '#e0762c', 'metal');
    for (let b = 0; b < bays; b++) for (const half of [-1, 1]) {
      const pz = -run / 2 + (b + 0.5) * bay + half * bay * 0.24, k = seed * 7 + l * 5 + b * 3 + half;
      for (let i = -1; i <= 1; i++) f.box(0.14, 0.1, 1.14, i * 0.42, base + 0.05, pz, '#a98357');
      f.box(1.04, 0.03, 1.16, 0, base + 0.115, pz, '#b9925f');
      const rows = 2 + (Math.abs(k) % 2), h = 1.12 / rows * 0.95, carton = ['#c19a6b', '#b48a5a', '#cda97b', '#d8d2c4'][Math.abs(k) % 4];
      for (let r = 0; r < rows; r++) for (const cx of [-0.26, 0.26]) for (const cz of [-0.28, 0.28]) {
        if (r === rows - 1 && (Math.abs(k) + (cx > 0 ? 1 : 0) + (cz > 0 ? 2 : 0)) % 5 === 0) continue;
        f.box(0.49, h, 0.53, cx, base + 0.13 + h * (r + 0.5) * 1.02, pz + cz, carton).box(0.004, h * 0.4, 0.26, cx + Math.sign(cx) * 0.247, base + 0.13 + h * (r + 0.5) * 1.02, pz + cz, r % 2 ? '#f4f1e8' : '#2f5d8c');
      }
    }
  }
}

const ROOMS = ['LIVING ROOM', 'BEDROOM', 'KITCHEN', 'DINING', 'HOME OFFICE'] as const;

/** Three-walled display room, 6.4 by 4.6 m, open toward +Z. */
function roomSet(f: Furnisher, x: number, y: number, z: number, yaw: number, kind: number, seed: number): void {
  const spot = (dx: number, dz: number, turn = 0) => f.at(x + Math.cos(yaw) * dx + Math.sin(yaw) * dz, y, z - Math.sin(yaw) * dx + Math.cos(yaw) * dz, yaw + turn);
  const wall = ['#dfe6e4', '#c9d6cf', '#e8dccb', '#cfd9e4', '#e6d3cb', '#b7c4b8'][seed % 6], wood = ['#c9a477', '#8a6546', '#e6d6bb'][seed % 3];
  spot(0, 0).box(6.4, 2.8, 0.12, 0, 1.4, -2.3, wall).box(6.4, 0.02, 4.6, 0, 0.012, 0, wood, 'polished').box(6.4, 0.42, 0.14, 0, 2.62, 2.22, '#f3f1ec').sign(ROOMS[kind], 1.9, 0.36, 0, 2.62, 2.3);
  for (const s of [-1, 1]) f.box(0.12, 2.8, 4.6, s * 3.2, 1.4, 0, wall).box(0.02, 0.1, 4.5, s * 3.13, 0.07, 0, '#f6f4ef');
  f.box(6.3, 0.1, 0.02, 0, 0.07, -2.23, '#f6f4ef').box(1.5, 1.05, 0.05, seed % 2 ? 1.9 : -1.9, 1.75, -2.22, '#f6f4ef').box(1.34, 0.89, 0.01, seed % 2 ? 1.9 : -1.9, 1.75, -2.19, ['#7f9f91', '#d08b5b', '#54718d', '#c9b25f'][seed % 4]);
  f.add(new THREE.CircleGeometry(0.27, 24).translate(seed % 2 ? 1.9 : -1.9, 1.85, -2.18), '#f1ead9').box(0.34, 0.24, 0.02, 2.9, 1.3, 2.31, '#f7d117').box(0.2, 0.05, 0.01, 2.9, 1.34, 2.325, '#1a1d21');
  if (kind === 0) {
    spot(0, 0.2).rug(3.4, 2.4, '#d9d3c5', '#8d9a94');
    spot(0, -1.5).sofa(3, ['#5c7382', '#a65f45', '#7b8a6b'][seed % 3]);
    spot(0, 0.15).table(1.1, 0.6, 0.42, wood);
    spot(-2.1, 0.4, Math.PI / 2).sofa(1, '#d4c5ab');
    spot(2.5, -1.7).floorLamp();
    spot(2.95, 0.3, -Math.PI / 2).shelves(1.6, 1.9, BOOKS, seed, wood);
    spot(-2.7, -1.8).plant(1.4, seed);
  } else if (kind === 1) {
    spot(0, 0.4).rug(3.2, 2.2, '#c9d3d6', '#5c7382');
    spot(0, -1.05).soft(1.84, 0.3, 2.1, 0, 0.2, 0, wood, 'polished', 0.03).soft(1.76, 0.22, 2, 0, 0.45, 0, '#f4f2ed', 'fabric', 0.07).soft(1.84, 0.12, 1.35, 0, 0.57, 0.36, ['#6e8ba0', '#b9705a', '#8c9b7a'][seed % 3], 'fabric', 0.05).soft(1.9, 1, 0.1, 0, 0.75, -1.1, wood, 'polished', 0.04);
    for (const s of [-1, 1]) f.soft(0.68, 0.16, 0.42, s * 0.44, 0.63, -0.72, '#ffffff', 'fabric', 0.07).soft(0.46, 0.5, 0.4, s * 1.3, 0.25, -0.85, wood, 'polished', 0.02).rod(0.05, 0.07, 0.2, s * 1.3, 0.6, -0.85, '#e8e2d6', 'polished', 12).rod(0.09, 0.14, 0.18, s * 1.3, 0.78, -0.85, '#ffe3b0', 'glow', 16);
    spot(2.85, 0.5, -Math.PI / 2).soft(2, 2.2, 0.58, 0, 1.1, 0, '#f1eee7', 'matte', 0.02).box(0.012, 2.1, 0.01, 0, 1.1, 0.295, '#a9a59b').box(0.02, 0.4, 0.03, -0.07, 1.1, 0.31, '#8d8a82', 'metal').box(0.02, 0.4, 0.03, 0.07, 1.1, 0.31, '#8d8a82', 'metal');
  } else if (kind === 2) {
    const front = ['#e9e6de', '#476257', '#3d5064'][seed % 3];
    spot(0, -1.93);
    for (let i = 0; i < 8; i++) f.soft(0.68, 0.84, 0.6, -2.45 + i * 0.7, 0.45, 0, front, 'polished', 0.012).box(0.3, 0.02, 0.03, -2.45 + i * 0.7, 0.8, 0.31, '#b9a36c', 'metal');
    f.soft(5.7, 0.05, 0.66, 0, 0.9, 0.02, '#e6dfd2', 'polished', 0.015).box(0.6, 0.012, 0.52, 0.7, 0.93, 0, '#16191d', 'polished').box(0.52, 0.4, 0.02, 0.7, 0.5, 0.31, '#16191d', 'polished').box(0.6, 0.02, 0.44, -1.4, 0.928, 0, '#aeb6bc', 'metal').box(0.5, 0.012, 0.34, -1.4, 0.936, 0, '#767f86', 'metal');
    f.add(new THREE.TorusGeometry(0.1, 0.014, 6, 14, Math.PI).translate(-1.4, 1.2, -0.16), '#c2c9ce', 'metal').rod(0.014, 0.014, 0.28, -1.5, 1.07, -0.16, '#c2c9ce', 'metal', 6).add(new THREE.CylinderGeometry(0.14, 0.42, 0.34, 4).rotateY(Math.PI / 4).translate(0.7, 1.85, -0.08), '#c2c9ce', 'metal');
    for (const [a, b] of [[-2.8, 4], [1.1, 2]] as const) for (let i = 0; i < b; i++) if (a + i * 0.7 + 0.35 < -0.1 || a > 0) f.soft(0.68, 0.7, 0.34, a + 0.35 + i * 0.7, 1.85, -0.14, front, 'polished', 0.012);
    spot(0, 0.5).soft(2.4, 0.86, 0.8, 0, 0.45, 0, wood, 'polished', 0.02).soft(2.6, 0.05, 1.1, 0, 0.92, 0.1, '#e6dfd2', 'polished', 0.015);
    for (let i = -1; i <= 1; i++) f.rod(0.17, 0.17, 0.05, i * 0.75, 0.66, 0.95, '#3a4046', 'fabric', 16).rod(0.02, 0.02, 0.6, i * 0.75, 0.34, 0.95, '#8d959c', 'metal', 6).rod(0.17, 0.19, 0.03, i * 0.75, 0.02, 0.95, '#8d959c', 'metal', 16);
    for (let i = 0; i < 5; i++) f.add(new THREE.SphereGeometry(0.05, 8, 6).translate(-0.5 + (i % 3) * 0.09, 1, (i > 2 ? 0.08 : 0) + 0.05), i % 2 ? '#e98b25' : '#7fb23c', 'polished');
  } else if (kind === 3) {
    spot(0, 0).rug(3.6, 2.8, '#b9a184', '#6b4b36');
    spot(0, 0).table(1.9, 0.95, 0.75, wood);
    for (const s of [-1, 1]) for (const t of [-1, 1]) spot(s * 0.5, t * 0.75, t > 0 ? Math.PI : 0).chair(['#c7743f', '#52695a', '#33475b'][seed % 3], wood);
    spot(0, 0);
    for (const s of [-1, 1]) for (const t of [-1, 1]) f.rod(0.13, 0.1, 0.015, s * 0.5, 0.76, t * 0.27, '#f6f4ef', 'polished', 18).rod(0.028, 0.02, 0.1, s * 0.5 + 0.17, 0.81, t * 0.27, '#cfe6ee', 'glass', 8);
    f.rod(0.006, 0.006, 0.9, 0, 2.3, 0, '#22262a', 'matte', 4).add(new THREE.SphereGeometry(0.28, 18, 9, 0, 6.283, 0, 1.6).translate(0, 1.62, 0), '#ffe2b0', 'glow');
    spot(0, -1.95).soft(2.2, 0.8, 0.45, 0, 0.42, 0, wood, 'polished', 0.02).box(0.012, 0.7, 0.01, 0, 0.42, 0.23, '#5b4632');
    spot(2.6, -1.7).plant(1.6, seed);
  } else {
    spot(0, 0).rug(3, 2.2, '#8d9a94', '#d9d3c5');
    spot(-0.4, -1.1, Math.PI).desk(wood);
    spot(-0.4, -0.2, Math.PI).officeChair('#3d4a57');
    spot(1.9, -2).shelves(1.7, 2, BOOKS, seed + 3, wood);
    spot(-2.95, 0, Math.PI / 2).shelves(2, 1.2, BOOKS, seed + 9, wood);
    spot(2.6, 0.9).plant(1.1, seed + 1);
  }
}

/** Trestle stall with a striped awning, facing +Z. */
function marketStall(f: Furnisher, x: number, z: number, yaw: number, seed: number): void {
  const stripe = ['#b93b32', '#2f6b56', '#2f5f8f', '#c98a2c'][seed % 4], dx = Math.cos(yaw), dz = -Math.sin(yaw);
  f.at(x, 0, z, yaw);
  for (const s of [-1, 1]) for (const t of [-1, 1]) f.rod(0.04, 0.04, t > 0 ? 2.25 : 2.75, s * 2.75, t > 0 ? 1.12 : 1.37, t * 0.95, '#7a5a3c', 'polished', 8);
  for (let i = 0; i < 12; i++) f.add(new THREE.BoxGeometry(0.475, 0.025, 2.35).rotateX(0.23).translate(-2.62 + i * 0.476, 2.52, 0.05), i % 2 ? '#f3ede0' : stripe, 'fabric').box(0.475, 0.24, 0.02, -2.62 + i * 0.476, 2.14, 1.2, i % 2 ? '#f3ede0' : stripe, 'fabric');
  f.rod(0.008, 0.008, 0.3, 0, 2.3, 0.3, '#22262a', 'matte', 4).add(new THREE.SphereGeometry(0.09, 10, 8).translate(0, 2.12, 0.3), '#ffe2b0', 'glow');
  const kind = seed % 4;
  if (kind === 0) for (const s of [-1, 1]) f.at(x + dx * s * 1.35, 0, z + dz * s * 1.35, yaw).produce(seed + (s > 0 ? 3 : 0));
  else {
    f.box(5.4, 0.8, 1.4, 0, 0.4, 0, '#8a6a48').box(5.5, 0.05, 1.5, 0, 0.82, 0, kind === 2 ? '#e8f1f4' : '#c7a477', 'polished');
    for (let i = 0; i < 40; i++) {
      const px = -2.45 + (i % 10) * 0.54, pz = -0.5 + Math.floor(i / 10) * 0.34;
      if (kind === 1) f.add(new THREE.SphereGeometry(0.14, 10, 7).scale(i % 3 ? 1.35 : 1, 0.7, i % 3 ? 0.75 : 1).translate(px, 0.93, pz), ['#b9793b', '#cf9550', '#8f5a2c'][i % 3]);
      else if (kind === 2) f.add(new THREE.SphereGeometry(0.1, 9, 6).scale(2.1, 0.4, 0.8).translate(px, 0.88, pz), ['#8fa2ad', '#d08a72', '#6f8591'][Math.floor(i / 10) % 3], 'polished').add(new THREE.ConeGeometry(0.07, 0.12, 5).rotateZ(-Math.PI / 2).scale(1, 0.3, 1).translate(px + 0.22, 0.88, pz), '#7c8f99', 'polished');
      else {
        f.rod(0.1, 0.075, 0.26, px, 0.96, pz, '#8d959c', 'metal', 10);
        for (let k = 0; k < 6; k++) f.add(new THREE.SphereGeometry(0.055, 7, 5).translate(px + Math.cos(k * 1.05) * 0.09, 1.27 + (k % 2) * 0.06, pz + Math.sin(k * 1.05) * 0.09), ['#d9486a', '#f2c23e', '#f3ecf4', '#9a5bb5', '#e8763a'][(i + (k ? 0 : 1)) % 5]).rod(0.006, 0.006, 0.24, px + Math.cos(k * 1.05) * 0.06, 1.13, pz + Math.sin(k * 1.05) * 0.06, '#4f7a3c', 'matte', 3);
      }
    }
  }
}

/** Fills a shop floor and returns the people in it. The lane inside the entrance (+Z) stays clear. */
export function furnishShop(f: Furnisher, kind: ShopKind, hall: Hall, seed: number): Occupant[] {
  if (SERVED.includes(kind)) return furnishServed(f, kind as ServedKind, hall, seed);
  const { D, floors, centerX: cx, spanX, floorY } = hall;
  const people: Occupant[] = [], back = -D / 2, side = spanX / 2;
  const person = (x: number, y: number, z: number, yaw: number, role: Occupant['role'], seated = false, shirt?: string) => people.push({ x, y, z, yaw, role, seated, shirt });
  const row = (count: number, gap: number, build: (x: number, i: number) => void) => { for (let i = 0; i < count; i++) build(cx + (i - (count - 1) / 2) * gap, i); };

  if (kind === 'pharmacy') {
    f.at(cx, 0, back + 3.3).reception(9, '#e8f2ef', '#2f8f7f');
    f.at(cx, 0, back + 0.55).box(11, 2.3, 0.5, 0, 1.15, 0, '#dfe9e6');
    for (let r = 0; r < 6; r++) for (let c = 0; c < 18; c++) f.box(0.56, 0.32, 0.02, -5.13 + c * 0.603, 0.25 + r * 0.36, 0.26, '#f7faf9').box(0.16, 0.02, 0.03, -5.13 + c * 0.603, 0.32 + r * 0.36, 0.28, '#8a959d', 'metal');
    f.box(11.2, 0.5, 0.1, 0, 2.95, 0, '#1f6f62').sign('PRESCRIPTIONS', 3.2, 0.5, 0, 2.95, 0.07);
    for (const s of [-1, 1]) f.box(0.66, 0.2, 0.06, s * 4.4, 2.95, 0.08, '#5cf2a6', 'glow').box(0.2, 0.66, 0.06, s * 4.4, 2.95, 0.08, '#5cf2a6', 'glow');
    for (const x of [-2.4, 2.2]) person(cx + x, 0, back + 2.4, 0, 'serve', false, '#f4f7f6');
    person(cx + 1.8, 0, back + 4.7, Math.PI, 'talk');
    row(4, 3.2, (x, i) => f.at(x, 0, 0.7).aisle(D - 11.5, MEDICINE, i + seed, ['#2f8f7f', '#3f78a8', '#b9705a', '#6a8f4f'][i], 3, 0.8, REMEDIES));
    for (const s of [-1, 1]) f.at(cx + s * (side - 0.8), 0, 0.2).aisle(D - 9, MEDICINE, 6 + s, '#2f8f7f', 4, 0.75, REMEDIES);
    for (let i = 0; i < 4; i++) f.at(cx - 9 + i * 0.62, 0, D / 2 - 1.2, Math.PI).chair('#7cc3b5', '#aeb8c0');
    person(cx - 9 + 0.62, 0, D / 2 - 1.2, Math.PI, 'read', true);
    f.at(cx + 6, 0, D / 2 - 3.8).till('#2f8f7f', MEDICINE, seed);
    person(cx + 6.85, 0, D / 2 - 4.6, -Math.PI / 2, 'serve', false, '#2f8f7f');
    f.at(cx + side - 1, 0, D / 2 - 1.2).plant(1.9, seed);
  } else if (kind === 'convenience') {
    for (let i = 0; i < Math.floor((spanX - 1) / 1.7); i++) f.at(cx - side + 1.4 + i * 1.7, 0, back + 0.75).fridge(SNACKS, i + seed);
    row(4, 3.1, (x, i) => f.at(x, 0, back + 6.6).aisle(8.4, SNACKS, i + seed, ['#c8372d', '#2c5b8c', '#2d6a4d', '#c27a1e'][i], 3));
    f.at(cx + side - 2.6, 0, D / 2 - 3.6, -Math.PI / 2).reception(3.6, '#d8dde1', '#2d6a4d').box(3.4, 0.9, 0.3, 0, 1.9, -1.75, '#e9eef1');
    for (let i = 0; i < 36; i++) f.box(0.085, 0.13, 0.1, -1.5 + (i % 12) * 0.27, 1.62 + Math.floor(i / 12) * 0.27, -1.56, SNACKS[(i * 5) % 8]);
    person(cx + side - 1.6, 0, D / 2 - 3.6, -Math.PI / 2, 'serve', false, '#2d6a4d');
    f.at(cx - side + 0.9, 0, D / 2 - 5, Math.PI / 2).soft(2.8, 0.9, 0.7, 0, 0.45, 0, '#3a4046', 'polished', 0.02).box(2.9, 0.05, 0.8, 0, 0.92, 0, '#e8e2d6', 'polished').sign('HOT DRINKS', 1.8, 0.4, 0, 2.15, 0);
    for (const x of [-0.8, 0.2]) f.soft(0.62, 0.7, 0.5, x, 1.3, 0, '#23282d', 'polished', 0.04).box(0.4, 0.22, 0.01, x, 1.45, 0.26, '#8fd0f5', 'glow').box(0.4, 0.03, 0.2, x, 1.02, 0.3, '#aeb8c0', 'metal').rod(0.04, 0.03, 0.1, x, 1.09, 0.3, '#f4f1ea', 'matte', 10);
    f.at(cx - side + 0.7, 0, D / 2 - 1.9, Math.PI / 2).shelves(1.6, 1.7, SNACKS, seed, '#5b636b');
    person(cx - 1.5, 0, back + 5, -Math.PI / 2, 'read');
  } else if (kind === 'bookstore') {
    const cases = Math.floor((D - 7) / 2.5), across = Math.floor((spanX - 2) / 2.5);
    for (let i = 0; i < across; i++) f.at(cx + (i - (across - 1) / 2) * 2.5, 0, back + 0.45).shelves(2.4, 2.8, BOOKS, seed + i * 31, '#5b3f2a');
    for (const s of [-1, 1]) for (let i = 0; i < cases; i++) f.at(cx + s * (side - 0.45), 0, back + 3 + i * 2.5, (-s * Math.PI) / 2).shelves(2.4, 2.8, BOOKS, seed + i * 17 + s * 7, '#5b3f2a');
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) for (const t of [-1, 1]) f.at(cx + s * (4.2 + (i % 2) * 3.4), 0, back + 4.6 + i * 3.4 + t * 0.19, t > 0 ? 0 : Math.PI).shelves(2.6, 1.35, BOOKS, seed + i * 9 + s + t * 5, '#6b4a30');
    f.at(cx, 0, 1).table(3.2, 1.6, 0.76, '#7a5234').sign('BESTSELLERS', 1.9, 0.42, 0, 1.55, 0).rod(0.012, 0.012, 0.6, 0, 1.06, -0.01, '#2f353b', 'metal', 6);
    for (let i = 0; i < 18; i++) for (let k = 0; k < 3 + ((i * 7) % 5); k++) f.box(0.2, 0.032, 0.28, -1.35 + (i % 6) * 0.54, 0.778 + k * 0.033, -0.5 + Math.floor(i / 6) * 0.5, BOOKS[(i + (k % 2 ? 0 : 3)) % 8]);
    f.loungeGroup('#4c6350', '#6d2f2a', cx - 6.5, 0, D / 2 - 4.6, Math.PI);
    f.at(cx + 7.5, 0, D / 2 - 4, -Math.PI / 2).reception(3.4, '#5b3f2a', '#d9c7a3');
    person(cx + 8.4, 0, D / 2 - 4, -Math.PI / 2, 'type', false, '#4c6350');
    person(cx - 6.5, 0, D / 2 - 3.2, Math.PI, 'read', true);
    person(cx + 1.1, 0, 2.4, Math.PI, 'read');
    person(cx - 2.2, 0, back + 1.7, Math.PI, 'read');
  } else if (kind === 'electronics') {
    f.at(cx, 0, back + 0.35);
    for (let i = 0; i < 20; i++) {
      const x = -13.5 + (i % 10) * 3, y = i < 10 ? 1.5 : 3.35, sky = ['#2d6fb5', '#d9793a', '#2f8f6b', '#6d4aa3', '#c23f5a'][(i * 3 + seed) % 5];
      f.box(2.7, 1.55, 0.08, x, y, 0, '#101317', 'polished').box(2.6, 0.85, 0.01, x, y + 0.3, 0.05, sky, 'glow').box(2.6, 0.6, 0.01, x, y - 0.42, 0.05, ['#14304a', '#3a2415', '#12352a', '#2a1d42', '#3f1724'][(i * 3 + seed) % 5], 'glow').add(new THREE.CircleGeometry(0.22, 20).translate(x + 0.6 - (i % 4) * 0.35, y + 0.3, 0.058), '#fff2c9', 'glow').add(new THREE.CircleGeometry(0.75, 3, Math.PI / 6).scale(1.2, 0.55, 1).translate(x - 0.4, y - 0.1, 0.059), '#1b2733', 'glow');
    }
    for (let r = 0; r < 4; r++) row(7, 5.6, (x, i) => {
      const z = back + 5.4 + r * 6.4;
      f.at(x, 0, z).table(3.6, 1.3, 0.9, '#c9a477');
      for (let k = 0; k < 4; k++) {
        const dx = -1.35 + k * 0.9, face = k % 2 ? 1 : -1, glow = ['#4d9be0', '#e0a24d', '#5fc08e', '#b57be0'][(k + i + r) % 4];
        if ((i + r) % 2) f.box(0.36, 0.015, 0.25, dx, 0.91, face * 0.28, '#b8bfc5', 'metal').box(0.36, 0.24, 0.012, dx, 1.03, face * 0.28 - face * 0.13, '#22272c', 'metal').box(0.33, 0.2, 0.004, dx, 1.03, face * 0.28 - face * 0.122, glow, 'glow');
        else f.box(0.09, 0.012, 0.17, dx, 0.99, face * 0.3, '#16191d', 'polished').box(0.08, 0.004, 0.155, dx, 0.998, face * 0.3, glow, 'glow').rod(0.03, 0.045, 0.08, dx, 0.94, face * 0.3, '#d5dadd', 'metal', 10);
      }
      if ((i + r * 2 + seed) % 5 === 0) person(x + 0.5, 0, z + 1.15, Math.PI, r % 2 ? 'read' : 'type');
    });
    for (const s of [-1, 1]) f.at(cx + s * (side - 1), 0, -1).aisle(D - 12, ['#e9edf0', '#2b3138', '#3f78a8', '#d9dcdf', '#c8643a'], seed + s, '#263b50', 4, 2.2, ['ELECTRICAL']);
    f.at(cx + 13, 0, D / 2 - 4).reception(6, '#263b50', '#e6ebee');
    for (const x of [11.4, 14.4]) person(cx + x, 0, D / 2 - 5, 0, 'type', false, '#2f6fb0');
  } else if (kind === 'apparel') {
    clothing(0);
    f.at(cx + side - 2.2, 0, D / 2 - 4.4, -Math.PI / 2).reception(3.8, '#e6e0d6', '#4a4038');
    person(cx + side - 1.3, 0, D / 2 - 4.4, -Math.PI / 2, 'serve', false, '#2b2b2f');
  } else if (kind === 'department-store') {
    clothing(0);
    for (let i = 0; i < 4; i++) f.at(cx + side - 3 - i * 3, 0, D / 2 - 4.6).till('#6d3547', SNACKS, i);
    person(cx + side - 2.15, 0, D / 2 - 5.4, -Math.PI / 2, 'serve', false, '#6d3547');
    if (floors > 1) for (const s of [-1, 1]) for (let i = 0; i < 5; i++) roomSet(f, cx + (i - 2) * 7.6, floorY[1], s * (D / 2 - 5.5), s > 0 ? Math.PI : 0, (i + (s > 0 ? 2 : 0)) % 5, seed + i + s * 2 + 4);
    if (floors > 2) {
      row(10, 3.8, (x, i) => f.at(x, floorY[2], -1).aisle(D - 14, i % 2 ? SNACKS : TOOLS, i + seed, ['#b93228', '#2c5b8c', '#c27a1e'][i % 3], 4, 1.5, i % 2 ? undefined : HARDWARE));
      person(cx - 1.9, floorY[2], 4, Math.PI / 2, 'read');
    }
    if (floors > 1) person(cx, floorY[1], 0, 0, 'talk');
  } else if (kind === 'hardware') {
    const racks = Math.floor((spanX - 14) / 6.4), run = D - 20;
    row(racks, 6.4, (x, i) => (i % 2 ? f.at(x, 0, back + 5 + run / 2).aisle(run, TOOLS, i + seed, '#e0762c', 5, 1.4, HARDWARE) : palletRack(f, x, 0, back + 5 + run / 2, run, 5.6, seed + i)));
    // Paint wall: tins in runs of one shade.
    f.at(cx, 0, back + 0.5).box(22, 0.7, 0.12, 0, 4, 0, '#e0762c').sign('PAINT & TOOLS', 4.4, 0.66, 0, 4, 0.08);
    for (let r = 0; r < 5; r++) {
      f.box(22, 0.05, 0.5, 0, 0.3 + r * 0.62, 0, '#dfe4e8', 'metal');
      for (let i = 0; i < 56; i++) {
        const ink = new THREE.Color().setHSL((Math.floor(i / 4) / 14 + r * 0.03) % 1, 0.42, 0.42 + r * 0.08);
        f.rod(0.15, 0.15, 0.32, -10.7 + i * 0.389, 0.49 + r * 0.62, 0.02, '#cfd5da', 'metal', 10).rod(0.153, 0.153, 0.2, -10.7 + i * 0.389, 0.48 + r * 0.62, 0.02, ink, 'polished', 10);
      }
    }
    for (const s of [-1, 1]) {
      f.at(cx + s * (side - 2.4), 0, 0).sign('TIMBER YARD', 3, 0.7, 0, 5, 0);
      for (let i = 0; i < 6; i++) for (let l = 0; l < 7; l++) for (let b = 0; b < 4; b++) f.box(0.24, 0.045, 3.9, -0.9 + b * 0.27 + (l % 2) * 0.02, 0.3 + l * 0.05 + (i % 2) * 0.62, -9 + Math.floor(i / 2) * 4.6, ['#d6b483', '#c89f6a', '#e0c396'][(i + l + b) % 3]);
    }
    for (let i = 0; i < 5; i++) {
      f.at(cx + 5 + i * 3.4, 0, D / 2 - 7).till('#e0762c', TOOLS, i);
      if (i % 2 === 0) person(cx + 5.85 + i * 3.4, 0, D / 2 - 7.8, -Math.PI / 2, 'serve', false, '#e0762c');
    }
    f.at(cx - 9, 0, D / 2 - 6);
    for (let i = 0; i < 10; i++) f.at(cx - 16 + (i % 5) * 2.2, 0, D / 2 - 8.5 + Math.floor(i / 5) * 2.4).plant(1.1 + (i % 3) * 0.3, seed + i, '#a5603f');
    person(cx - 3.2, 0, 2, Math.PI / 2, 'read');
  } else if (kind === 'market') {
    for (const z of [-D * 0.31, -D * 0.05, D * 0.21]) row(6, 6.6, (x, i) => {
      if (z > 5 && Math.abs(x - cx) < 8) return;
      const n = i + Math.round(z / 3) + 20 + seed;
      marketStall(f, x, z, 0, n);
      person(x + (i % 2 ? 0.9 : -0.8), 0, z - 1.35, 0, i % 2 ? 'serve' : 'wave', false, ['#7a5a3c', '#33475b', '#52695a'][i % 3]);
      if ((i + seed) % 3 === 0) person(x, 0, z + 1.7, Math.PI, 'talk');
    });
    f.at(cx, 0, back + 0.4).box(11, 1.3, 0.12, 0, 5.2, 0, '#2f4a3e').sign('FRESH MARKET', 6.4, 1.2, 0, 5.2, 0.08);
    for (const s of [-1, 1]) {
      f.at(cx + s * 4.6, 0, D * 0.2).table(1.6, 0.8, 0.75, '#9a6b43');
      for (const t of [-1, 1]) f.at(cx + s * 4.6, 0, D * 0.2 + t * 0.7).bench(1.5);
      person(cx + s * 4.6, 0, D * 0.2 - 0.7, 0, 'read', true);
    }
    // Festoon lights between the trusses.
    for (let r = 0; r < 4; r++) for (let i = 0; i < 26; i++) f.at(cx - side + 1 + i * ((spanX - 2) / 25), 4.7 + Math.cos((i / 25) * Math.PI * 6) * 0.22, back + 5 + r * 7.4).add(new THREE.SphereGeometry(0.055, 7, 5), '#ffdc9a', 'glow').box((spanX - 2) / 25, 0.012, 0.012, 0, 0.07, 0, '#22262a');
  } else if (kind === 'ikea') {
    // Showroom street on the left of the entrance, flat-pack warehouse on the right.
    for (let i = 0; i < 5; i++) {
      roomSet(f, cx - side + 4 + i * 7, 0, back + 2.7, 0, i, seed + i);
      roomSet(f, cx - side + 4 + i * 7, 0, back + 12.6, Math.PI, (i + 2) % 5, seed + i + 7);
      roomSet(f, cx - side + 4 + i * 7, 0, back + 17.6, 0, (i + 4) % 5, seed + i + 3);
    }
    for (let i = 0; i < 5; i++) palletRack(f, cx + 5.5 + i * 5.6, 0, -6, D - 20, 3.7, seed + i);
    // Painted route through the showroom.
    for (let i = 0; i < 10; i++) for (const z of [back + 7.6, back + 22.6]) f.at(cx - side + 3 + i * 3.4, 0, z).box(0.7, 0.008, 0.1, -0.2, 0.012, 0, '#f7d117').add(new THREE.CircleGeometry(0.22, 3).rotateX(-Math.PI / 2).translate(0.3, 0.014, 0), '#f7d117');
    for (let i = 0; i < 4; i++) foldedTable(f, cx - 26 + i * 4.4, 0, 6, seed + i);
    for (let i = 0; i < 6; i++) {
      f.at(cx + 6 + i * 3.6, 0, D / 2 - 7).till('#1a4f9c', ['#c19a6b', '#f7d117', '#1a4f9c', '#e9e6df'], i);
      if (i % 2 === 0) person(cx + 6.85 + i * 3.6, 0, D / 2 - 7.8, -Math.PI / 2, 'serve', false, '#f7d117');
    }
    for (let i = 0; i < 5; i++) f.at(cx - 24 + i * 4, 0, D / 2 - 8).plant(1.5 + (i % 3) * 0.4, seed + i);
    person(cx - 20, 0, back + 7.4, 0.6, 'talk');
    person(cx - 19, 0, back + 8, -2.2, 'talk');
    person(cx - 9, 0, back + 22, 2.8, 'read');
    if (floors > 1) {
      const y = floorY[1];
      f.at(cx, y, back + 3.4).reception(16, '#f3f1ec', '#c9a477').sign('RESTAURANT', 4.2, 0.9, 0, 3, -2.9);
      for (const x of [-5, 0.5, 5.5]) person(cx + x, y, back + 2.4, 0, 'serve', false, '#f7d117');
      for (let r = 0; r < 3; r++) row(7, 4.4, (x, i) => {
        const z = back + 9 + r * 4;
        f.at(x, y, z).table(1.7, 0.85, 0.75, '#c9a477');
        for (const s of [-1, 1]) for (const t of [-1, 1]) f.at(x + s * 0.42, y, z + t * 0.72, t > 0 ? Math.PI : 0).chair(['#1a4f9c', '#e9e6df', '#c7743f'][(i + r) % 3], '#c9a477');
        if ((i * 3 + r + seed) % 5 === 0) person(x + 0.42, y, z + 0.72, Math.PI, 'talk', true);
      });
      for (let i = 0; i < 8; i++) roomSet(f, cx - 27 + i * 7.6, y, D / 2 - 3, Math.PI, i % 5, seed + i + 11);
    }
  } else {
    // Cinema: raked seating, a wall behind it, and the foyer by the doors.
    const rows = 9, first = back + 11, seats = 26;
    for (let r = 0; r < rows; r++) {
      const z = first + r * 1.7, y = r * 0.32;
      f.at(0, 0, z).box(hall.W - 7, y + 0.04, 1.7, 0, (y + 0.04) / 2, 0, '#2a1b2c', 'fabric').box(hall.W - 7, 0.03, 0.03, 0, y + 0.04, -0.85, '#ffcf8a', 'glow');
      for (let c = 0; c < seats; c++) {
        const x = (c - (seats - 1) / 2) * 0.66 + (c < seats / 2 ? -0.8 : 0.8);
        f.at(x, y + 0.04, z + 0.2, Math.PI).soft(0.54, 0.14, 0.52, 0, 0.45, 0.02, '#8f1f2b', 'fabric', 0.05).soft(0.56, 0.72, 0.13, 0, 0.82, -0.3, '#a32633', 'fabric', 0.05, -0.12).box(0.07, 0.05, 0.46, 0.33, 0.66, 0, '#1b1d22').box(0.05, 0.6, 0.3, 0.33, 0.33, 0, '#1b1d22');
        if ((c * 7 + r * 5 + seed) % 23 === 0) person(x, y + 0.04, z + 0.2, Math.PI, 'read', true);
      }
    }
    const wall = first + rows * 1.7 - 0.6;
    f.at(0, 0, wall).box(hall.W - 7, 4.4, 0.3, 0, 2.2, 0, '#5a1a24').box(hall.W - 7, 0.08, 0.34, 0, 4.4, 0, '#c79a4b', 'metal');
    f.at(0, 0, wall + 2).reception(12, '#7c2530', '#e8ddc8').sign('POPCORN', 3.6, 0.8, 0, 3.4, -1.8);
    for (const s of [-1, 1]) {
      f.box(1.1, 0.9, 0.7, s * 4.4, 1.6, -0.1, '#cfe6ee', 'glass').box(1.16, 0.24, 0.76, s * 4.4, 2.15, -0.1, '#b93228', 'polished');
      for (let i = 0; i < 60; i++) f.add(new THREE.IcosahedronGeometry(0.05, 0).translate(s * 4.4 - 0.45 + (i % 10) * 0.1, 1.18 + (i % 3) * 0.045 + (i > 40 ? 0.07 : 0), -0.35 + Math.floor(i / 10) * 0.1), i % 4 ? '#fff3cf' : '#f3d27a');
      person(s * 2.2, 0, wall + 1.1, 0, 'serve', false, '#7c2530');
      // Drapes and sconces down the auditorium walls.
      for (let i = 0; i < 6; i++) {
        const z = back + 4 + i * 4;
        f.at(s * (hall.W / 2 - 0.4), 0, z, (-s * Math.PI) / 2).curtain(2.6, 6, '#5a1a24').box(0.18, 0.5, 0.14, 2, 3, 0, '#c79a4b', 'metal').box(0.12, 0.3, 0.16, 2, 3.05, 0.02, '#ffd08a', 'glow');
      }
      f.loungeGroup('#7c2530', '#3a2130', s * 15, 0, D / 2 - 4.4, Math.PI);
    }
  }
  return people;

  function clothing(y: number): void {
    const rows = Math.floor((D - 9) / 3.2);
    for (let r = 0; r < rows; r++) row(Math.floor((spanX - 4) / 4.2), 4.2, (x, i) => {
      const z = back + 5.2 + r * 3.2;
      if (z > D / 2 - 7 && x > cx + side - 7) return;
      if ((i + r * 2) % 3 === 0) foldedTable(f, x, y, z, seed + i + r);
      else if ((i + r) % 5 === 2) for (const s of [-1, 1]) f.at(x, y, z).mannequin(CLOTH[(i + r + s + 1 + seed) % 8], s * 0.45, 0);
      else for (const s of [-1, 1]) rail(f, x, y, z + s * 0.55, 0, seed + i * 3 + r + s + 1);
      if ((i * 3 + r + seed) % 7 === 0) person(x + 1.6, y, z, -Math.PI / 2, 'read');
    });
    f.at(cx, y, back + 0.5).box(12.6, 0.6, 0.1, 0, 2.75, 1.5, '#4a4038').sign('FITTING ROOMS', 2.8, 0.52, 0, 2.75, 1.56);
    for (let i = 0; i < 7; i++) f.box(0.08, 2.5, 1.6, -6.3 + i * 2.1, 1.25, 0.7, '#e6e0d6');
    for (let i = 0; i < 6; i++) f.at(cx - 5.25 + i * 2.1, y, back + 1.9).curtain(i % 3 === 1 ? 0.8 : 1.9, 2, '#8c5a4a');
  }
}

import type { AlienKind } from './alienModels';
import * as THREE from 'three';
import { createBuildingProxies } from './cityArchitecture';
import type { SkinPart } from './ruins';
import { limb } from './alienWorlds';
import { GRAIN_AT, GRAIN_HEAD, GRAIN_NORMAL, TILE_METRES } from './surfaceTextures';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { block, flat, lathe, Site, type Colors, type Made, type Rand } from './townParts';
import { createHolograms, buildCruiser, buildRail, buildWonder } from './wonders';
import { palette, stream, type AlienWorld, type WorldKind } from './galaxyMap';
import type { BuildingFootprintMeta } from './proceduralCrowdBehavior';

/**
 * Where somebody lives on a world made from a seed, and how they build there. The climate decides the
 * architecture: thick domes and wind towers against heat, pods on legs over ice, shells on stilts over
 * water, houses hung in trees, sealed tanks in bad air. The seed decides whether anyone is there at all.
 */

type Style = 'adobe' | 'terrace' | 'pod' | 'burrow' | 'canopy' | 'stilt' | 'cap' | 'prism' | 'forge' | 'tank' | 'raft';
export type Rank = 'camp' | 'town' | 'city' | 'ruin';
export interface SettlementPlan {
  rank: Rank; style: Style; people: AlienKind; seed: number;
  /** Metres from the middle to the last house. */
  radius: number;
  /** Streets in rings with spokes, in a grid, or none: paths between trees need no paving. */
  streets: 'rings' | 'grid' | 'none';
  spokes: number; turn: number;
}
/** Metres between streets, and from the middle to the first. */
const PITCH = 24, PLAZA = 14;

const HOMES: Partial<Record<WorldKind, { styles: Style[]; peoples: AlienKind[]; share: number }>> = {
  dunes: { styles: ['adobe', 'adobe', 'terrace'], peoples: ['threll', 'korrim'], share: 0.42 },
  mesa: { styles: ['terrace', 'terrace', 'adobe'], peoples: ['korrim', 'threll'], share: 0.45 },
  ice: { styles: ['pod', 'pod', 'prism'], peoples: ['threll', 'ombari'], share: 0.32 },
  barren: { styles: ['burrow'], peoples: ['ombari', 'korrim'], share: 0.2 },
  forest: { styles: ['canopy', 'canopy', 'stilt', 'terrace'], peoples: ['sporrel', 'ombari'], share: 0.5 },
  ocean: { styles: ['stilt', 'stilt', 'canopy'], peoples: ['vesh', 'ombari'], share: 0.5 },
  fungus: { styles: ['cap', 'cap', 'canopy'], peoples: ['sporrel', 'vesh'], share: 0.5 },
  crystal: { styles: ['prism'], peoples: ['korrim', 'vesh'], share: 0.42 },
  lava: { styles: ['forge'], peoples: ['korrim'], share: 0.28 },
  toxic: { styles: ['tank'], peoples: ['ombari'], share: 0.35 },
  cloud: { styles: ['raft'], peoples: ['vesh'], share: 0.4 },
  ruins: { styles: ['terrace', 'adobe', 'prism', 'pod'], peoples: ['threll'], share: 0 },
};

/** Who lives on a world, if anybody. In a galaxy that somebody rules, nearly every world is built on. */
export function settlementOf({ kind, seed, id }: Pick<AlienWorld, 'kind' | 'seed'> & { id?: string }, ruled = false): SettlementPlan | null {
  const homes = HOMES[kind];
  if (!homes || !id) return null;
  const rand = stream(seed ^ 0x71a3b5c9), roll = rand(), share = ruled ? 0.92 : homes.share;
  const style = homes.styles[Math.floor(rand() * homes.styles.length)], people = homes.peoples[Math.floor(rand() * homes.peoples.length)], size = rand();
  // Some worlds once had people and lost them.
  const rank: Rank | null = kind === 'ruins' || (roll > share && roll < share + 0.12) ? 'ruin' : roll > share ? null : kind === 'barren' && !ruled ? 'camp' : size < (ruled ? 0.55 : 0.2) ? 'city' : size < 0.72 ? 'town' : 'camp';
  if (!rank) return null;
  const loose = style === 'canopy' || style === 'stilt' || style === 'cap' || style === 'raft';
  return { rank, style, people, seed, radius: rank === 'city' ? 212 : rank === 'camp' ? 44 : 116, streets: loose || rank === 'camp' ? 'none' : rand() < 0.6 ? 'rings' : 'grid', spokes: 5 + Math.floor(rand() * 4), turn: rand() * 6.28 };
}

/** Ground paint for the streets, given `ground`, `w` in metres and the uniforms below. */
export const STREET_GLSL = /* glsl */ `{
  vec2 q = w - uTown.xy; float td = length( q ), c_ = cos( uTown.w ), s_ = sin( uTown.w ); q = mat2( c_, s_, -s_, c_ ) * q;
  float lane;
  if ( uStreets > 0.0 ) { float ring = abs( mod( td - ${PLAZA.toFixed(1)} + ${(PITCH / 2).toFixed(1)}, ${PITCH.toFixed(1)} ) - ${(PITCH / 2).toFixed(1)} ), step_ = 6.2831853 / uStreets;
    lane = min( ring, abs( mod( atan( q.y, q.x ) + step_ * 0.5, step_ ) - step_ * 0.5 ) * td ); }
  else { vec2 g = abs( mod( q, ${PITCH.toFixed(1)} ) - ${(PITCH / 2).toFixed(1)} ); lane = ${(PITCH / 2).toFixed(1)} - max( g.x, g.y ); }
  lane = td < ${PLAZA.toFixed(1)} ? 0.0 : lane;
  vec2 slab = cells( w * 0.85 ); float worn = n2( w * 0.13 ), town = smoothstep( uTown.z + 8.0, uTown.z - 14.0, td + worn * 22.0 );
  vec3 paving = uPave * ( 0.7 + slab.y * 0.35 ) * mix( 0.3 + 0.7 * smoothstep( 0.0, 0.07, slab.x ), 0.9, smoothstep( 0.12, 0.5, fwidth( w.x ) + fwidth( w.y ) ) ) * ( 0.75 + worn * 0.5 );
  ground = mix( ground, paving, smoothstep( 2.9, 2.4, lane + worn * 0.5 ) * town );
  ground *= mix( 1.0, 0.82 + 0.18 * smoothstep( 2.4, 7.0, lane ), town );
  // A thread of light along both kerbs.
  float thread = max( fwidth( lane ), 0.01 ); heat += tfLight * smoothstep( 0.05 + thread, 0.05, abs( lane - 2.55 ) ) * min( 1.0, 0.1 / thread ) * step( thread, 0.8 ) * town * ( 0.35 + 0.65 * smoothstep( 0.0, 0.35, abs( fract( td * 0.05 - tfTime * 0.25 ) - 0.5 ) ) ); }`;

type Builder = (s: Site, grand: boolean) => Made;
const BUILD: Record<Style, Builder> = {
  /** Thick mud walls, shallow domes, and a slotted tower that catches the wind. */
  adobe(s, grand) {
    const { rand, c } = s;
    if (grand) {
      const h = 34 + rand() * 14, tier = h / 5;
      for (let i = 0; i < 5; i++) { const r = 7.5 - i * 1.25, y = i * tier; s.add(lathe([[r * 1.06, y - (i ? 0 : 3)], [r, y + tier * 0.5], [r * 0.9, y + tier * 0.86], [r * 1.12, y + tier * 0.95], [r * 1.12, y + tier]], 18), c.wall, c.pale).panes(r * 0.99, y + tier * 0.5, 9 - i, 0.7, 1.7, 0, 0, 0.9); }
      s.add(lathe([[2.6, h], [2.5, h + 2], [1.7, h + 4], [0.4, h + 5.4], [0.12, h + 9], [0, h + 9.2]], 14), c.trim, c.pale);
      for (let i = 0; i < 6; i++) s.add(block(1.5, h * 0.42, 5, 0.3), c.wall, c.wall, Math.sin(i * 1.047) * 7.4, -2, Math.cos(i * 1.047) * 7.4, i * 1.047);
      return s.door(8).made(8, h);
    }
    const n = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const r = (i ? 2.6 : 4.2) + rand() * 1.2, h = 3 + rand() * 1.8 + (i ? 0 : 1), a = rand() * 6.28, d = i ? 4.6 : 0, x = Math.sin(a) * d, z = -Math.abs(Math.cos(a) * d), dome = 0.45 + rand() * 0.5;
      s.add(lathe([[r * 1.1, -3], [r * 1.04, 0.4], [r, h * 0.8], [r * 1.05, h], [r * 1.05, h + 0.5], [r * 0.9, h + 0.5], [r * 0.86, h + 0.2], [r * 0.7, h + r * dome * 0.6], [r * 0.4, h + r * dome * 0.88], [0, h + r * dome]], 16), c.wall, c.pale, x, 0, z);
      s.panes(r * 1.0, h * 0.6, 6, 0.55, 0.9, x, z, 0.5);
      for (let k = 0; k < 7; k++) { const b = k * 0.9; s.add(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 5).rotateX(Math.PI / 2), c.dark, c.dark, x + Math.sin(b) * r * 1.05, h * 0.86, z + Math.cos(b) * r * 1.05, b); }
    }
    if (rand() < 0.7) {
      const x = (rand() - 0.5) * 5, h = 9 + rand() * 4;
      s.add(block(2, h, 2, 0.86), c.wall, c.pale, x, 0, -3);
      for (let k = 0; k < 4; k++) for (const o of [-0.45, 0, 0.45]) s.add(new THREE.BoxGeometry(0.22, 1.7, 0.2), c.dark, c.dark, x + Math.sin(k * 1.571) * 0.86 + Math.cos(k * 1.571) * o, h - 1.3, -3 + Math.cos(k * 1.571) * 0.86 - Math.sin(k * 1.571) * o, k * 1.571);
      s.add(block(2.2, 0.35, 2.2), c.trim, c.trim, x, h, -3);
    }
    if (rand() < 0.6) s.add(flat(new THREE.ConeGeometry(3, 0.8, 4, 1, true).rotateY(0.785)), c.cloth, c.cloth, 2.6, 3.4, 5.2).add(new THREE.CylinderGeometry(0.07, 0.07, 3.6, 5), c.dark, c.dark, 4.4, 1.7, 7).add(new THREE.CylinderGeometry(0.07, 0.07, 3.6, 5), c.dark, c.dark, 0.8, 1.7, 7);
    return s.door(4.7).made(4.6, 6);
  },
  /** Storeys set back one above another, each roof a yard for the next. */
  terrace(s, grand) {
    const { rand, c } = s, storeys = grand ? 9 : 2 + Math.floor(rand() * 3), step = grand ? 4.4 : 3.3;
    let w = grand ? 27 : 9 + rand() * 4, d = grand ? 27 : 8 + rand() * 3, x = 0, z = 0;
    const solid = Math.max(w, d) / 2;
    for (let i = 0; i < storeys; i++) {
      const y = i * step;
      s.add(block(w, step + (i ? 0 : 3), d, 0.95), c.wall, i % 2 ? c.pale : c.wall, x, y - (i ? 0 : 3), z).add(block(w * 0.985, 0.5, d * 0.985), c.trim, c.trim, x, y + step, z);
      for (let k = 0; k < 4; k++) {
        const wide = k % 2 ? d : w, deep = (k % 2 ? w : d) * 0.485, n = Math.max(2, Math.floor(wide / (grand ? 3.4 : 2.6)));
        for (let j = 0; j < n; j++) {
          if (rand() < 0.4 || (!i && k === 0)) continue;
          const o = ((j + 0.5) / n - 0.5) * wide * 0.86, a = k * 1.571, px = x + Math.sin(a) * deep + Math.cos(a) * o, pz = z + Math.cos(a) * deep - Math.sin(a) * o;
          s.add(new THREE.BoxGeometry(0.95, 1.5, 0.24), c.dark, c.dark, px, y + step * 0.55, pz, a).add(new THREE.BoxGeometry(0.7, 1.2, 0.32), c.glow, c.glow, px, y + step * 0.55, pz, a, 0.4 + rand() * 0.7);
        }
      }
      if (rand() < 0.6) s.add(new THREE.BoxGeometry(2.4, 0.1, 1.8).rotateX(0.24), c.cloth, c.cloth, x + (rand() - 0.5) * w * 0.5, y + step * 0.85, z + d * 0.5 + 0.7);
      const shrink = grand ? 0.87 : 0.62 + rand() * 0.2, before = [w, d];
      w *= shrink; d *= shrink;
      if (!grand) { x += (rand() - 0.5) * (before[0] - w) * 0.9; z -= rand() * (before[1] - d) * 0.45; }
    }
    if (grand) {
      s.add(flat(new THREE.BoxGeometry(4.4, 0.6, 46).rotateX(0.76)), c.pale, c.pale, 0, 15, 21);
      for (let i = 0; i < 4; i++) s.add(lathe([[1.2, storeys * step], [0.8, storeys * step + 1], [0.8, storeys * step + 7], [1.3, storeys * step + 8]], 10), c.trim, c.pale, (i % 2 - 0.5) * 6, 0, (i > 1 ? 0.5 : -0.5) * 6);
      s.add(block(9, 1.2, 9, 0.7), c.trim, c.pale, 0, storeys * step + 8, 0).add(new THREE.OctahedronGeometry(1.6), c.glow, c.glow, 0, storeys * step + 4, 0, 0, 1.6);
    } else s.add(limb([[w * 1.1, 0, solid * 0.9], [w * 0.9, storeys * step * 0.6, solid * 0.55]], 0.08, 0.08, 4, 2), c.dark);
    return s.door(solid * (grand ? 1.02 : 0.93)).made(solid, storeys * step);
  },
  /** Hulls on legs, clear of the ice that would melt under a warm floor. */
  pod(s, grand) {
    const { rand, c } = s;
    if (grand) {
      const r = 15, shell = flat(new THREE.IcosahedronGeometry(r, 2)), at = shell.attributes.position;
      for (let i = 0; i < at.count; i++) at.setY(i, Math.max(at.getY(i), -1.5));
      s.add(shell, c.metal, c.pale, 0, 2).add(lathe([[r * 1.05, -3], [r * 1.05, 2.4], [r * 0.98, 3]], 24), c.wall, c.dark).panes(r * 1.05, 1.2, 22, 1.9, 1.1);
      for (let i = 0; i < 6; i++) s.add(new THREE.TorusGeometry(r * 1.005, 0.2, 5, 26, Math.PI), c.trim, c.trim, 0, 2, 0, i * 0.524);
      s.add(limb([[0, r + 1, 0], [0, r + 22, 0]], 0.7, 0.12, 6, 3), c.metal, c.trim).add(new THREE.SphereGeometry(0.8, 10, 8), c.glow, c.glow, 0, r + 23, 0, 0, 2.4);
      for (let i = 0; i < 3; i++) { const a = 1.2 + i * 1.9; s.add(new THREE.CylinderGeometry(2.1, 2.1, 13, 12).rotateX(Math.PI / 2), c.wall, c.pale, Math.sin(a) * 19, 1.4, Math.cos(a) * 19, a).add(new THREE.SphereGeometry(4.6, 14, 8, 0, 6.29, 0, 1.6), c.wall, c.pale, Math.sin(a) * 27, 0, Math.cos(a) * 27).panes(4.5, 1.6, 8, 0.9, 0.7, Math.sin(a) * 27, Math.cos(a) * 27); }
      return s.door(r * 1.05).made(16, r + 2);
    }
    const r = 3.4 + rand() * 1.6, long = 1 + rand() * 0.7, lift = 2.6 + rand(), hull = lathe([[0, -r * 0.5], [r * 0.7, -r * 0.46], [r * 0.97, -r * 0.16], [r, r * 0.12], [r * 0.86, r * 0.5], [r * 0.5, r * 0.74], [0, r * 0.82]], 18);
    s.add(hull.scale(long, 1, 1), c.wall, c.pale, 0, lift + r * 0.5);
    s.add(new THREE.TorusGeometry(r * 1.005, 0.13, 5, 28).rotateX(Math.PI / 2).scale(long, 1, 1), c.trim, c.trim, 0, lift + r * 0.62);
    for (let i = 0; i < 9; i++) { if (rand() < 0.2) continue; const a = i * 0.7 + 0.35, x = Math.sin(a) * r * long * 0.97, z = Math.cos(a) * r * 0.97; s.add(new THREE.SphereGeometry(0.42, 8, 6).scale(1, 1, 0.5), c.glow, c.glow, x, lift + r * 0.78, z, Math.atan2(x / long, z), 0.8 + rand() * 0.5); }
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) s.add(limb([[x * r * 0.55, lift + 0.4, z * r * 0.5], [x * r * 0.95, lift * 0.5, z * r * 0.8], [x * r * 0.9, -2.5, z * r * 0.8]], 0.22, 0.16, 6, 4), c.metal);
    s.add(new THREE.CylinderGeometry(1.05, 1.05, 2.6, 12).rotateX(Math.PI / 2), c.trim, c.trim, 0, lift + r * 0.3, r + 0.6).add(new THREE.CylinderGeometry(0.72, 0.72, 0.1, 12).rotateX(Math.PI / 2), c.glow, c.glow, 0, lift + r * 0.3, r + 1.92, 0, 0.9);
    s.add(flat(new THREE.BoxGeometry(1.1, 0.12, 4.6).rotateX(0.66)), c.metal, c.metal, 0, lift * 0.5 + 0.2, r + 3.4);
    if (rand() < 0.6) s.add(limb([[-r * 0.4, lift + r, 0], [-r * 0.4, lift + r + 4 + rand() * 3, 0]], 0.09, 0.03, 4, 2), c.metal).add(lathe([[0, 0], [0.7, 0.18], [1.1, 0.55]], 12).rotateX(0.7), c.pale, c.pale, -r * 0.4, lift + r + 2.4);
    return s.made(r * 0.95, lift + r * 1.4);
  },
  /** Rooms under heaped soil, which stops what the missing sky would have. */
  burrow(s, grand) {
    const { rand, c } = s, r = grand ? 11 : 4.5 + rand() * 1.8, h = r * (grand ? 0.62 : 0.52);
    s.add(lathe([[r * 1.9, -2], [r * 1.6, 0.25], [r * 1.2, h * 0.5], [r * 0.85, h * 0.86], [r * 0.45, h], [0, h * 1.03]], 20), c.wall, c.wall);
    s.add(new THREE.CylinderGeometry(r * 0.34, r * 0.4, 1.4, 14), c.metal, c.pale, 0, h + 0.3).panes(r * 0.37, h + 0.4, 8, 0.7, 0.5, 0, 0, 1);
    s.add(new THREE.CylinderGeometry(1.7, 1.7, r * 1.4, 14).rotateX(Math.PI / 2), c.metal, c.pale, 0, 1.1, r * 1.1).add(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 14).rotateX(Math.PI / 2), c.dark, c.dark, 0, 1.1, r * 1.8 + 0.05).add(new THREE.TorusGeometry(1.3, 0.09, 5, 20), c.glow, c.glow, 0, 1.1, r * 1.8 + 0.2, 0, 1.8);
    for (let i = 0; i < (grand ? 6 : 2); i++) {
      const x = -r * 1.5 - 1.5, z = -r * 0.6 - i * 3.6 + (grand ? 8 : 2);
      s.add(limb([[x, -1, z], [x, 3, z]], 0.1, 0.08, 5, 2), c.metal).add(new THREE.BoxGeometry(5, 0.1, 2.6).rotateX(0.7), '#16233f', '#24407a', x, 3.3, z);
    }
    if (grand) {
      s.add(limb([[9, 0, -9], [9, 24, -9]], 1.3, 0.8, 8, 3), c.metal, c.pale).add(lathe([[1, 0], [4.2, 1.2], [4.4, 3.4], [3, 4.4], [0, 4.7]], 16), c.metal, c.pale, 9, 23, -9).panes(4.35, 25.4, 12, 1.7, 1.2, 9, -9, 1);
      s.add(lathe([[0, 0], [2.4, 0.5], [4.4, 1.9]], 18).rotateX(0.8), c.pale, c.pale, -10, 9, -8).add(limb([[-10, 0, -8], [-10, 9, -8]], 0.6, 0.4, 6, 2), c.metal);
      s.add(new THREE.CylinderGeometry(13, 14, 1, 28), c.dark, c.metal, 0, 0, 38).add(new THREE.TorusGeometry(10, 0.25, 5, 36).rotateX(Math.PI / 2), c.glow, c.glow, 0, 0.55, 38, 0, 1.8);
    } else if (rand() < 0.5) s.add(limb([[r * 0.8, h * 0.6, -1], [r * 0.8, h + 6, -1]], 0.08, 0.03, 4, 2), c.metal).add(new THREE.SphereGeometry(0.16, 6, 5), '#ff4a30', '#ff4a30', r * 0.8, h + 6, -1, 0, 3);
    return s.made(r * 1.2, h);
  },
  /** Gourd houses grown on a living trunk, reached by a winding stair. */
  canopy(s, grand) {
    const { rand, c } = s, h = grand ? 44 : 13 + rand() * 8, r = grand ? 3.4 : 0.9 + rand() * 0.4, lean = (rand() - 0.5) * (grand ? 5 : 3), at = (t: number): [number, number, number] => [lean * t * t, h * t, lean * 0.4 * t];
    s.add(limb([[0, -3, 0], at(0.35), at(0.7), at(1)], r * 1.5, r * 0.6, 9, 9), '#4b3a2e', '#6b5641');
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + rand(); s.add(limb([[Math.sin(a) * r * 2.6, -1.4, Math.cos(a) * r * 2.6], [Math.sin(a) * r * 1.3, r * 1.1, Math.cos(a) * r * 1.3], [0, r * 3, 0]], r * 0.34, r * 0.2, 5, 5), '#4b3a2e'); }
    const n = grand ? 9 : 2 + Math.floor(rand() * 2);
    for (let i = 0; i < n; i++) {
      const [tx, y, tz] = at(0.3 + (i / n) * 0.62), a = i * 2.4 + rand() * 0.6, big = (grand ? 3.1 : 1.9) + rand() * 0.7, d = r + big * 0.9, x = tx + Math.sin(a) * d, z = tz + Math.cos(a) * d;
      s.add(lathe([[0, -big * 0.9], [big * 0.5, -big * 0.7], [big * 0.95, 0], [big * 0.84, big * 0.6], [big * 0.5, big]], 13), c.wall, c.pale, x, y, z).panes(big * 0.93, y + big * 0.12, 6, 0.6, 0.8, x, z, 0.7);
      s.add(lathe([[big * 1.5, big * 0.42], [big * 0.9, big * 0.95], [big * 0.3, big * 1.6], [0, big * 2.1]], 11), c.cloth, c.trim, x, y, z);
      s.add(new THREE.CylinderGeometry(d * 1.1, d * 1.02, 0.24, 18, 1, false, a - 1, 2), '#5d4a38', '#7b654c', tx, y - big * 0.8, tz);
      s.add(limb([[tx, y - big * 2, tz], [x * 0.6 + tx * 0.4, y - big * 1.5, z * 0.6 + tz * 0.4], [x, y - big * 0.85, z]], 0.2, 0.12, 5, 4), '#4b3a2e');
      if (rand() < 0.7) s.add(new THREE.SphereGeometry(0.24, 7, 6), c.glow, c.glow, x + Math.sin(a) * big * 1.2, y - big * 0.4, z + Math.cos(a) * big * 1.2, 0, 2);
    }
    const steps = grand ? 90 : 30;
    for (let i = 0; i < steps; i++) { const t = i / steps, a = t * (grand ? 25 : 9), [tx, , tz] = at(t * 0.72), out = r * (1.5 - t * 0.5) + 0.5; s.add(new THREE.BoxGeometry(1.1, 0.1, 0.4), '#7b654c', '#7b654c', tx + Math.sin(a) * out, t * 0.72 * h + 0.2, tz + Math.cos(a) * out, a + 1.571); }
    for (let i = 0; i < (grand ? 11 : 7); i++) {
      const [tx, y, tz] = at(1), a = i * 2.4, d = i ? (grand ? 7 : 3.2) : 0, big = (grand ? 6 : 2.8) * (0.7 + rand() * 0.5);
      const clump = new THREE.IcosahedronGeometry(big, 2), p = clump.attributes.position, off = i * 9;
      for (let k = 0; k < p.count; k++) { const u = p.getX(k) / big, v = p.getY(k) / big, w = p.getZ(k) / big, n = 0.8 + 0.42 * Math.abs(Math.sin(u * 5 + off) * Math.cos(w * 5.5 + off) * Math.sin(v * 4 + 1)) + 0.14 * Math.sin(u * 13 + w * 11 + off); p.setXYZ(k, u * big * n, v * big * n * (v < 0 ? 0.28 : 0.62), w * big * n); }
      s.add(flat(clump), ...c.leaf, tx + Math.sin(a) * d, y + rand() * 2 - (i ? 1 : 0), tz + Math.cos(a) * d);
    }
    return s.made(r * 1.5, h);
  },
  /** Decks on legs over the shallows, roofed with ribbed shells. */
  stilt(s, grand) {
    const { rand, c } = s, r = grand ? 13 : 4.6 + rand() * 1.4, y = grand ? 4.6 : 3 + rand() * 0.8;
    s.add(new THREE.CylinderGeometry(r, r * 0.96, 0.4, 22), '#6a5540', '#8b7355', 0, y).add(new THREE.TorusGeometry(r * 0.99, 0.09, 4, 30).rotateX(Math.PI / 2), c.trim, c.trim, 0, y + 1.25);
    for (let i = 0; i < 9; i++) { const a = i * 0.698; s.add(new THREE.CylinderGeometry(0.2, 0.26, y + 12, 6), '#4d3e30', '#6a5540', Math.sin(a) * r * 0.86, (y - 12) / 2, Math.cos(a) * r * 0.86).add(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 4), c.trim, c.trim, Math.sin(a) * r * 0.98, y + 0.7, Math.cos(a) * r * 0.98); }
    const tiers = grand ? 5 : 1;
    for (let t = 0; t < tiers; t++) {
      const k = r * 0.72 * (1 - t * 0.17), at = y + t * k * 1.02;
      s.add(lathe([[k * 0.86, at], [k * 0.92, at + k * 0.5], [k * 0.8, at + k * 0.62]], 16), c.wall, c.pale).panes(k * 0.91, at + k * 0.3, grand ? 11 : 7, 0.9, 1.1, 0, 0, 0.8);
      // A scalloped shell: eleven ribs rising to an off-centre point.
      const shell = lathe([[k * 1.28, 0], [k * 1.1, k * 0.32], [k * 0.72, k * 0.72], [k * 0.3, k * 0.98], [0, k * 1.08]], 33), p = shell.attributes.position;
      for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), h = p.getY(i) / k, w = 1 + 0.07 * Math.cos(a * 11) * (1 - h * 0.6); p.setXYZ(i, p.getX(i) * w + h * h * k * 0.35, p.getY(i) + Math.cos(a * 11) * 0.14 * (1 - h), p.getZ(i) * w); }
      shell.computeVertexNormals();
      s.add(shell, c.cloth, c.pale, 0, at + k * 0.5, 0, t * 1.9);
    }
    s.add(flat(new THREE.BoxGeometry(1.5, 0.12, 7).rotateX(0.5)), '#8b7355', '#8b7355', 0, y / 2 - 0.2, r + 2.6);
    for (let i = 0; i < 3; i++) { const a = 0.9 + i * 2; s.add(new THREE.SphereGeometry(0.26, 8, 6), c.glow, c.glow, Math.sin(a) * r * 0.98, y + 1.7, Math.cos(a) * r * 0.98, 0, 2.2); }
    if (grand) s.add(limb([[2, y + 26, 0], [4, y + 44, 0]], 0.6, 0.08, 6, 4), c.trim, c.pale).add(new THREE.SphereGeometry(0.9, 9, 7), c.glow, c.glow, 4, y + 44.5, 0, 0, 2.4);
    return s.door(r * 0.66, y + 0.2).made(r * 0.62, y + r);
  },
  /** Rooms cut into the stalk of something that was here first. */
  cap(s, grand) {
    const { rand, c } = s;
    for (let i = 0, n = grand ? 4 : 1 + Math.floor(rand() * 2); i < n; i++) {
      const h = (grand ? 26 - i * 5 : i ? 4.6 : 7.5) + rand() * 2.4, r = h * (grand ? 0.15 : 0.27), a = i * 2.1 + rand(), d = i ? r * 2.3 + (grand ? 6 : 2.4) : 0, x = Math.sin(a) * d, z = -Math.abs(Math.cos(a) * d), wide = r * (2.1 + rand() * 0.7);
      s.add(lathe([[r * 1.35, -2], [r * 1.05, h * 0.12], [r * 0.86, h * 0.5], [r * 0.74, h * 0.85], [r * 0.9, h]], 15), '#c9bda6', '#ded5c1', x, 0, z);
      s.add(lathe([[r * 0.8, h * 0.9], [wide * 0.6, h * 0.9 + wide * 0.04], [wide * 0.96, h * 0.86], [wide, h * 0.88], [wide * 0.93, h * 0.88 + wide * 0.2], [wide * 0.66, h * 0.88 + wide * 0.42], [0, h * 0.88 + wide * 0.56]], 20), c.cloth, c.trim, x, 0, z);
      s.add(new THREE.TorusGeometry(wide * 0.7, 0.12, 5, 26).rotateX(Math.PI / 2), c.glow, c.glow, x, h * 0.9, z, 0, 1.7);
      for (let k = 0, m = grand ? 16 : 7; k < m; k++) { const b = k * 1.1 + rand() * 0.3, y = h * (0.16 + 0.66 * (k / m)), at = r * (1.02 - (y / h) * 0.27); s.add(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 9).rotateX(Math.PI / 2), c.glow, c.glow, x + Math.sin(b) * at, y, z + Math.cos(b) * at, b, 0.6 + rand() * 0.7); }
      for (let k = 0; k < 6; k++) { const b = rand() * 6.28, q = rand() * wide * 0.72; s.add(new THREE.SphereGeometry(wide * (0.06 + rand() * 0.06), 7, 5).scale(1, 0.5, 1), c.pale, c.pale, x + Math.sin(b) * q, h * 0.88 + wide * 0.54 * (1 - (q / wide) ** 2) * 0.98, z + Math.cos(b) * q); }
    }
    return s.door(grand ? 4 : 2.5).made(grand ? 5 : 2.6, 9);
  },
  /** Faceted shafts with light running up their joints. */
  prism(s, grand) {
    const { rand, c } = s, n = grand ? 7 : 3 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const h = (i ? 4 + rand() * 7 : 9 + rand() * 7) * (grand ? 3.4 : 1), r = (i ? 1.3 + rand() * 0.8 : 2.2 + rand()) * (grand ? 1.9 : 1), a = i * 2.4 + rand() * 0.5, d = i ? r + (grand ? 5.4 : 2.7) : 0, x = Math.sin(a) * d, z = -Math.abs(Math.cos(a) * d) + (i ? 0 : 0.5), sides = 5 + (i % 2);
      const g = new THREE.CylinderGeometry(r * 0.82, r, h + 3, sides, 1), p = g.attributes.position, slant = (rand() - 0.5) * 1.3 + 0.5;
      for (let k = 0; k < p.count; k++) if (p.getY(k) > 0) p.setY(k, p.getY(k) + p.getX(k) * slant + p.getZ(k) * 0.4);
      s.add(flat(g), c.wall, c.pale, x, h / 2 - 1.5, z);
      for (let k = 0; k < sides; k++) { const b = (k / sides) * 6.28; if (rand() < 0.35) continue; s.add(limb([[Math.sin(b) * r * 0.99, 0, Math.cos(b) * r * 0.99], [Math.sin(b) * r * 0.86, h * 0.86, Math.cos(b) * r * 0.86]], 0.07, 0.05, 4, 1), c.glow, c.glow, x, 0, z, 0, 1.3); }
      s.panes(r * 0.84, h * 0.4, sides, 0.5, 1.8, x, z, 0.5);
    }
    if (grand) for (let i = 0; i < 3; i++) s.add(new THREE.TorusGeometry(8 + i * 2.6, 0.34, 4, 36).rotateX(Math.PI / 2 + (i - 1) * 0.16), c.trim, c.pale, 0, 26 + i * 7, 0).add(new THREE.TorusGeometry(8 + i * 2.6, 0.12, 4, 36).rotateX(Math.PI / 2 + (i - 1) * 0.16), c.glow, c.glow, 0, 26.4 + i * 7, 0, 0, 2);
    return s.door(grand ? 5.6 : 3).made(grand ? 7 : 3.6, 10);
  },
  /** Basalt on thick legs above the heat, venting what it cannot use. */
  forge(s, grand) {
    const { rand, c } = s, k = grand ? 2.7 : 0.95 + rand() * 0.3, w = 7 * k, lift = 2.4 * k, fire = '#ff7a24';
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) s.add(block(1.9 * k, lift + 4, 1.9 * k, 0.72), c.dark, c.wall, x * w * 0.4, -4, z * w * 0.4);
    s.add(block(w, 3.4 * k, w, 0.78), c.wall, c.wall, 0, lift).add(block(w * 0.66, 2.1 * k, w * 0.66, 0.7), c.wall, c.pale, 0, lift + 3.4 * k).add(block(w * 1.06, 0.4 * k, w * 1.06), c.metal, c.metal, 0, lift);
    for (let i = 0; i < 4; i++) { const a = i * 1.571; for (const o of [-0.26, 0, 0.26]) s.add(new THREE.BoxGeometry(w * 0.1, 1.3 * k, 0.3), fire, '#ffb45a', Math.sin(a) * w * 0.455 + Math.cos(a) * o * w, lift + 1.5 * k, Math.cos(a) * w * 0.455 - Math.sin(a) * o * w, a, 1.1); }
    for (let i = 0, n = grand ? 4 : 1 + Math.floor(rand() * 2); i < n; i++) { const x = (i % 2 - 0.5) * w * 0.55, z = (i > 1 ? 0.5 : -0.5) * w * 0.55, h = (5 + rand() * 4) * k; s.add(lathe([[0.85 * k, 0], [0.55 * k, h * 0.7], [0.75 * k, h], [0.5 * k, h], [0.4 * k, h * 0.92]], 10), c.dark, c.metal, x, lift + 3 * k, z).add(new THREE.CylinderGeometry(0.46 * k, 0.46 * k, 0.1, 10), fire, fire, x, lift + 3 * k + h * 0.95, z, 0, 2.6); }
    s.add(new THREE.CylinderGeometry(0.5 * k, 0.5 * k, lift + 1, 8), fire, '#ffcf80', 0, lift / 2 - 0.4, 0, 0, 1.6).add(flat(new THREE.BoxGeometry(1.7 * k, 0.2, lift * 2.3).rotateX(0.52)), c.metal, c.metal, 0, lift * 0.48, w * 0.5 + lift * 0.86);
    return s.door(w * 0.46, lift + 0.3).made(w * 0.5, lift + 5 * k);
  },
  /** Everything sealed: tanks, pipes and scrubbers, with galleries round them. */
  tank(s, grand) {
    const { rand, c } = s;
    if (grand || rand() < 0.45) {
      const r = grand ? 6.5 : 2.6 + rand(), h = grand ? 38 : 8 + rand() * 5;
      s.add(lathe([[r, -3], [r, h * 0.9], [r * 0.8, h * 0.97], [0, h]], 18), c.wall, c.pale);
      for (let y = 3; y < h * 0.9; y += grand ? 6 : 3.4) s.add(new THREE.CylinderGeometry(r * 1.28, r * 1.28, 0.16, 20), c.metal, c.metal, 0, y).add(new THREE.TorusGeometry(r * 1.27, 0.05, 4, 24).rotateX(Math.PI / 2), c.trim, c.trim, 0, y + 1.1).panes(r * 1.0, y + 1.5, grand ? 12 : 7, 0.8, 0.9, 0, 0, 0.7);
      for (let i = 0; i < (grand ? 7 : 3); i++) { const a = rand() * 6.28, d = r * 1.36; s.add(limb([[Math.sin(a) * d * 1.8, -1, Math.cos(a) * d * 1.8], [Math.sin(a) * d * 1.7, 1.2, Math.cos(a) * d * 1.7], [Math.sin(a) * d, 2.4, Math.cos(a) * d], [Math.sin(a) * d, h * 0.7, Math.cos(a) * d], [Math.sin(a) * r * 0.6, h * 0.95, Math.cos(a) * r * 0.6]], 0.3, 0.3, 7, 14), c.trim, c.metal); }
      if (grand) for (let i = 0; i < 3; i++) s.add(lathe([[2.2, 0], [1.3, 12], [1.7, 20], [1.4, 20]], 14), c.dark, c.metal, Math.sin(i * 2.1) * 13, -1, Math.cos(i * 2.1) * 13).add(new THREE.SphereGeometry(1.2, 10, 6), c.glow, c.glow, Math.sin(i * 2.1) * 13, 19, Math.cos(i * 2.1) * 13, 0, 1.4);
      return s.door(r + 0.1).made(r * 1.2, h);
    }
    const r = 2.8 + rand(), y = r + 1.6;
    s.add(new THREE.SphereGeometry(r, 18, 12), c.wall, c.pale, 0, y).add(new THREE.TorusGeometry(r * 1.02, 0.16, 5, 26).rotateX(Math.PI / 2), c.trim, c.trim, 0, y).panes(r * 0.95, y + r * 0.3, 8, 0.7, 0.6);
    for (let i = 0; i < 5; i++) { const a = i * 1.257; s.add(limb([[Math.sin(a) * r * 1.1, -2.5, Math.cos(a) * r * 1.1], [Math.sin(a) * r * 0.98, y, Math.cos(a) * r * 0.98]], 0.2, 0.17, 6, 2), c.metal); }
    s.add(new THREE.CylinderGeometry(1.2, 1.2, 4.4, 12), c.metal, c.wall, 0, 1.6, r + 0.8).add(new THREE.CylinderGeometry(r * 0.3, r * 0.3, 2.6, 10), c.dark, c.metal, 0, y + r + 0.8);
    return s.door(r + 2, 0).made(r * 1.1, y + r);
  },
  /** Decks hung from gasbags, for a world with no ground. */
  raft(s, grand) {
    const { rand, c } = s, r = grand ? 17 : 6 + rand() * 2.5;
    s.add(lathe([[0, -r * 0.5], [r * 0.3, -r * 0.42], [r * 0.75, -r * 0.12], [r, -0.2], [r, 0.1], [0, 0.1]], 24), c.dark, c.pale).add(new THREE.TorusGeometry(r, 0.12, 5, 36).rotateX(Math.PI / 2), c.glow, c.glow, 0, 0.1, 0, 0, 1.4);
    for (let i = 0, n = grand ? 7 : 2 + Math.floor(rand() * 2); i < n; i++) { const a = i * 2.4, d = i || grand ? r * 0.55 : r * 0.3, b = (grand ? 3.6 : 2) + rand(), x = Math.sin(a) * d, z = Math.cos(a) * d; s.add(lathe([[b, 0], [b * 1.02, b * 0.7], [b * 0.8, b * 1.2], [b * 0.4, b * 1.5], [0, b * 1.6]], 14), c.wall, c.pale, x, 0, z).panes(b * 1.01, b * 0.55, 7, 0.7, 1, x, z, 0.8); }
    const bags = grand ? 5 : 3, up = r * (grand ? 1.5 : 1.9);
    for (let i = 0; i < bags; i++) {
      const a = (i / bags) * 6.28, x = Math.sin(a) * r * 0.75, z = Math.cos(a) * r * 0.75, b = r * 0.52;
      s.add(new THREE.SphereGeometry(b, 14, 10).scale(1, 1.25, 1), c.cloth, c.pale, x, up + b, z).add(new THREE.TorusGeometry(b * 0.985, 0.1, 4, 20).rotateX(Math.PI / 2), c.trim, c.trim, x, up + b, z);
      for (const o of [-0.5, 0.5]) s.add(limb([[Math.sin(a + o) * r * 0.95, 0.1, Math.cos(a + o) * r * 0.95], [x + Math.sin(a + o) * b * 0.5, up + b * 0.1, z + Math.cos(a + o) * b * 0.5]], 0.06, 0.06, 4, 1), c.dark);
    }
    if (grand) s.add(limb([[0, 0, 0], [0, 40, 0]], 1.6, 0.3, 9, 4), c.trim, c.pale).add(new THREE.SphereGeometry(1.3, 10, 8), c.glow, c.glow, 0, 41, 0, 0, 2.2);
    return s.made(0, 6);
  },
};

/** Breaks a building off along a ragged line and puts its lights out. */
function wreck(shapes: THREE.BufferGeometry[], tall: number, rand: Rand, torn = 1): void {
  const cut = tall * (0.3 + rand() * 0.45), ax = rand() * 6, az = rand() * 6;
  for (const g of new Set(shapes)) {
    const at = g.attributes.position, glow = g.attributes.aGlow;
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), z = at.getZ(i), top = cut * (1 + torn * (0.45 * Math.sin(x * 0.7 + ax) * Math.cos(z * 0.6 + az) + 0.25 * Math.sin(x * 2.1 + z * 1.7)));
      if (at.getY(i) > top) at.setXYZ(i, x * 0.94, Math.max(0.1, top), z * 0.94);
      glow.setX(i, 0);
    }
    g.computeVertexNormals();
  }
}

/** What the walls are of, by the way they are built. */
const SKIN = {
  adobe: 'stuccoWall', burrow: 'stuccoWall', terrace: 'sandstone', forge: 'slabs', prism: 'concrete', pod: 'metal', tank: 'metal', raft: 'metal', canopy: 'planks', stilt: 'planks', cap: 'stuccoWall',
} as const satisfies Record<Style, string>;

/** `courses` is how plainly the walls show the layers they were laid in: 1 for blocks, 0 for shells and hulls. */
function townMaterial(uTime: { value: number }, courses: number, skin: (typeof SKIN)[Style], textures: ProceduralTextureBundle): THREE.MeshStandardMaterial {
  const hull = skin === 'metal', material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: hull ? 0.42 : 0.78, metalness: hull ? 0.35 : 0.08, side: THREE.DoubleSide });
  material.customProgramCacheKey = () => 'tf-town';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { tfTime: uTime, uCourses: { value: courses }, uSkin: { value: textures[skin] }, uSkinRelief: { value: textures[`${skin}Normal`] }, uTile: { value: 1 / (TILE_METRES[skin] ?? 2.5) } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow, vHome; varying vec3 vP, vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vP = position; vFace = normal; vHome = 0.0;\n#ifdef USE_INSTANCING\nvHome = fract( instanceMatrix[ 3 ].x * 0.37 + instanceMatrix[ 3 ].z * 0.73 );\n#endif');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying float vGlow, vHome; varying vec3 vP, vFace; uniform float tfTime, uCourses; ${GRAIN_HEAD}
      float t3( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
      float tn( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( mix( t3( i ), t3( i + vec3( 1, 0, 0 ) ), f.x ), mix( t3( i + vec3( 0, 1, 0 ) ), t3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( t3( i + vec3( 0, 0, 1 ) ), t3( i + vec3( 1, 0, 1 ) ), f.x ), mix( t3( i + vec3( 0, 1, 1 ) ), t3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`)
      // The wall's own grain, laid on from whichever side faces it; then joints between courses, rain streaks, and soil splashed up the foot.
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 lightOwn = diffuseColor.rgb; ${GRAIN_AT}
      if ( vGlow < 0.05 ) { float near_ = 1.0 - smoothstep( 20.0, 110.0, length( vViewPosition ) ), row = fract( vP.y * 1.18 );
        float joint = smoothstep( 0.0, 0.06, row ) * smoothstep( 1.0, 0.94, row );
        diffuseColor.rgb *= mix( 1.0, grain, 0.85 ) * mix( 1.0, 0.72 + 0.28 * joint, near_ * uCourses ) * ( 0.76 + 0.48 * tn( vP * vec3( 0.8, 0.22, 0.8 ) / max( 1.0, length( vP.xz ) * 0.12 ) + vHome * 40.0 ) );
        diffuseColor.rgb *= 0.58 + 0.42 * smoothstep( -0.4, 2.6, vP.y + tn( vP * 1.3 ) ); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GRAIN_NORMAL}`)
      // Rooms are not lit evenly.
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lightOwn * vGlow * ( 0.9 + 0.1 * sin( tfTime * 1.3 + vHome * 50.0 ) ) * ( vGlow > 1.26 ? 1.0 : 0.45 + 0.9 * tn( vP * 1.9 + vHome * 9.0 ) );');
  };
  return material;
}

/** Small craft of the people here, one smooth shell with a lit keel. */
const buildSkiff = (c: Colors): THREE.BufferGeometry => new Site(Math.random, c)
  .add(lathe([[0, -3], [0.9, -1.8], [1.25, 0], [0.9, 2], [0, 3.6]], 12).rotateX(Math.PI / 2).scale(1.3, 0.5, 1), c.wall, c.pale)
  .add(new THREE.SphereGeometry(0.7, 10, 7).scale(1, 0.7, 1.6), c.dark, c.dark, 0, 0.45, 1)
  .add(new THREE.BoxGeometry(5.6, 0.12, 1.4), c.trim, c.trim, 0, 0, -1).add(new THREE.BoxGeometry(0.5, 0.2, 4), c.glow, c.glow, 0, -0.6, 0, 0, 1.8).add(new THREE.CylinderGeometry(0.4, 0.5, 0.3, 10).rotateX(Math.PI / 2), c.glow, c.glow, 0, 0, -3, 0, 2.6)
  // The light it leaves behind.
  .add(limb([[0, 0, -3], [0, 0, -6], [0, 0, -10]], 0.13, 0.01, 5, 3), c.glow, c.glow, 0, 0, 0, 0, 0.9).whole();

export interface Settlement {
  group: THREE.Group;
  /** Walls a walker cannot pass; `height` is the top, from sea level. */
  solids: BuildingFootprintMeta[];
  /** Open spots where people stand and meet. */
  spots: Array<{ x: number; z: number; yaw: number }>;
  /** Decks high over the ground that can be stood on. */
  decks: Array<{ x: number; z: number; r: number; y: number }>;
  update: (elapsed: number, here: THREE.Vector3) => void;
}

export function buildSettlement(plan: SettlementPlan, world: Pick<AlienWorld, 'kind' | 'seed'>, at: readonly [number, number], height: (x: number, z: number) => number, level: number, uTime: { value: number }, textures: ProceduralTextureBundle): Settlement {
  const { rank, style, seed, radius, streets, spokes, turn } = plan, rand = stream(seed ^ 0x19f3a7), p = palette(world.kind, world.seed), [cx, cz] = at, ruin = rank === 'ruin';
  const shade = (color: string, to: string, t: number) => `#${new THREE.Color(color).lerp(new THREE.Color(to), t).getHexString()}`;
  // Built of what the ground gives; cloth and trim from the plants, light from what glows here.
  const local = shade(p.ground[1], p.ground[2], 0.35 + rand() * 0.4), paintwork = `#${new THREE.Color().setHSL(rand(), 0.35 + rand() * 0.3, 0.42).getHexString()}`;
  const wall = ['adobe', 'terrace', 'forge', 'burrow'].includes(style) ? local : shade(local, ['#d8d2c4', '#aeb8c0', '#e6dccb'][Math.floor(rand() * 3)], 0.42);
  const c: Colors = { leaf: [shade(p.life[0], '#000000', 0.45), shade(p.life[1], '#ffffff', 0.06)], wall, dark: shade(wall, '#14100e', 0.78), pale: shade(wall, '#ffffff', 0.13), trim: shade(paintwork, '#ffffff', 0.12), cloth: ruin ? shade(paintwork, '#5a5046', 0.7) : paintwork, glow: ['#ffd08a', '#ffe2b8', '#9fe8ff', p.life[2]][Math.floor(rand() * 4)], metal: '#8b9096' };

  const group = new THREE.Group(), material = townMaterial(uTime, { adobe: 0.25, terrace: 1, forge: 1, prism: 0, burrow: 0 }[style as string] ?? 0, SKIN[style], textures), solids: BuildingFootprintMeta[] = [], decks: Settlement['decks'] = [], spots: Settlement['spots'] = [];
  /** Whatever here is never still, told the time every frame. */
  const moving: Array<(t: number) => void> = [];
  const spotsFor: Array<[x: number, z: number, yaw: number]> = [];
  // The great houses of a city stand round its landmark, a town has one beside it.
  const great = rank === 'city' ? [0, 1, 2, 3].map((i) => [turn + i * 1.571 + 0.785, PLAZA + PITCH * 4.5]) : rank === 'camp' ? [] : [[turn + 0.785, PLAZA + PITCH * 1.5]];
  const around = great.map(([a, r]): [number, number, number, number] => [Math.cos(a) * r, Math.sin(a) * r, -a - Math.PI / 2, 0.75]);
  if (rank === 'camp') for (let i = 0; i < 7; i++) { const a = turn + i * 0.9, r = 21 + (i % 2) * 14; spotsFor.push([Math.sin(a) * r, Math.cos(a) * r, a + Math.PI]); }
  else if (streets === 'grid') { const n = Math.floor(radius / PITCH); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const x = i * PITCH, z = j * PITCH; if ((i || j) && Math.hypot(x, z) < radius - 8) spotsFor.push([x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn), -turn + Math.floor(rand() * 4) * 1.571]); } }
  else for (let r = PLAZA + PITCH / 2; r < radius - 4; r += PITCH) {
    const n = Math.floor((r * 6.28) / (streets === 'rings' ? 17 : 23));
    for (let i = 0; i < n; i++) {
      let a = turn + (i / n) * 6.28, d = r;
      if (streets === 'rings') { const step = 6.2832 / spokes, off = Math.abs((((a - turn) % step) + step * 1.5) % step - step / 2) * r; if (off < 8.5) continue; } else { a += (rand() - 0.5) * 0.3; d += (rand() - 0.5) * 13; }
      spotsFor.push([Math.cos(a) * d, Math.sin(a) * d, -a - Math.PI / 2]);
    }
  }
  // Walls break off in teeth; a soft cap only sinks.
  const torn = style === 'cap' ? 0.15 : 1;
  const kinds = rank === 'city' ? 7 : rank === 'camp' ? 3 : 5, dummy = new THREE.Object3D(), tint = new THREE.Color();
  /** Every group of like buildings is drawn twice over: in full near the visitor, plainly further off. */
  const crowds: Array<{ full: THREE.InstancedMesh; plain: THREE.InstancedMesh; at: THREE.Matrix4[]; tint: Float32Array; gone: Set<number> }> = [];
  /** Which building of which crowd each unseen stand-in belongs to. */
  const stood: Array<{ crowd: number; i: number }> = [], boxes: THREE.Matrix4[] = [];
  const stand = (made: Made, places: Array<[number, number, number, number]>) => {
    const mesh = new THREE.InstancedMesh(made.geometry, material, places.length), plain = new THREE.InstancedMesh(made.plain, material, places.length);
    places.forEach(([x, z, yaw, k], i) => {
      const gx = cx + x, gz = cz + z;
      const y = style === 'raft' ? 9 + ((i * 37 + Math.round(x)) & 31) * 0.8 : Math.max(height(gx, gz), level);
      dummy.position.set(gx, y, gz); dummy.rotation.set(0, yaw, ruin ? (rand() - 0.5) * 0.07 : 0); dummy.scale.setScalar(k); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, tint.setScalar(0.82 + rand() * 0.3));
      if (made.solid) solids.push({ x: gx, z: gz, width: made.solid * 2 * k, depth: made.solid * 2 * k, height: y + made.tall * k, rotation: yaw, kind: 'residential' });
      if (style === 'raft') { made.geometry.computeBoundingBox(); decks.push({ x: gx, z: gz, r: made.geometry.boundingBox!.max.x * k * 0.9, y: y + 0.1 * k }); }
    });
    mesh.userData.nonDestructibleBuilding = plain.userData.nonDestructibleBuilding = true;
    mesh.castShadow = mesh.receiveShadow = plain.castShadow = plain.receiveShadow = true;
    // Bounds cover all of them, whichever mesh each is in at the moment.
    mesh.computeBoundingSphere();
    plain.boundingSphere = mesh.boundingSphere;
    const at = places.map((_, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return m; });
    plain.setColorAt(0, tint);
    if (made.solid && !made.geometry.boundingBox) made.geometry.computeBoundingBox();
    if (made.solid) at.forEach((m, i) => {
      const { min, max } = made.geometry.boundingBox!;
      stood.push({ crowd: crowds.length, i });
      boxes.push(m.clone().multiply(new THREE.Matrix4().makeTranslation((min.x + max.x) / 2, 0, (min.z + max.z) / 2)).multiply(new THREE.Matrix4().makeScale(max.x - min.x, max.y, max.z - min.z)));
    });
    crowds.push({ full: mesh, plain, at, tint: (mesh.instanceColor!.array as Float32Array).slice(), gone: new Set() });
    group.add(mesh, plain);
  };
  const towers: Array<[number, number, number, number]> = [];
  const buckets: Array<Array<[number, number, number, number]>> = Array.from({ length: kinds }, () => []);
  for (const [x, z, yaw] of spotsFor) {
    if (ruin && rand() < 0.3) continue;
    if (around.some(([ax, az]) => Math.hypot(x - ax, z - az) < 15)) continue;
    // Taller toward the middle of a city.
    const middle = 1 - Math.hypot(x, z) / radius;
    // The inner streets of a city are towers.
    if (rank === 'city' && middle > 0.42 && rand() < 0.5) { towers.push([x, z, yaw, 0.42 + rand() * 0.3 + middle * 0.2]); continue; }
    buckets[Math.floor(rand() * kinds)].push([x, z, yaw + (streets === 'none' ? (rand() - 0.5) * 0.8 : 0), (0.86 + rand() * 0.26) * (rank === 'city' ? 1 + middle * middle * 0.9 : 1)]);
  }
  buckets.forEach((places) => { if (!places.length) return; const made = BUILD[style](new Site(rand, c), false); if (ruin) wreck([made.geometry, made.plain], made.tall, rand, torn); stand(made, places); });
  if (towers.length) stand(BUILD[style](new Site(rand, c), true), towers);
  if (rank !== 'camp') {
    const heart = BUILD[style](new Site(rand, c), true);
    if (ruin) wreck([heart.geometry, heart.plain], heart.tall, rand, torn);
    stand(heart, around);
    const wonder = buildWonder(plan.people, c, rand), size = rank === 'city' ? 1 : 0.5, tall = wonder.tall * size;
    if (ruin) wreck([wonder.geometry], wonder.tall, rand);
    stand({ geometry: wonder.geometry, plain: wonder.geometry, solid: 9, tall: wonder.tall }, [[0, 0, turn, size]]);
    // Of a landmark nobody keeps any more, whatever once hung in the air lies about its foot, or is gone.
    const own = crowds.length - 1, foot = Math.max(height(cx, cz), level) + (style === 'raft' ? 9 : 0);
    if (ruin) wonder.moving.forEach(({ geometry }) => geometry.dispose());
    else for (const { geometry, at: [x, y, z], axis, speed, bob } of wonder.moving) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.scale.setScalar(size);
      mesh.userData.nonDestructibleBuilding = true;
      group.add(mesh);
      moving.push((t) => { mesh.visible = !crowds[own].gone.size; mesh.position.set(cx + x * size, foot + (y + bob * Math.sin(t * 0.4)) * size, cz + z * size); mesh.quaternion.setFromAxisAngle(axis, (t * speed) % 6.2832); });
    }
    if (!ruin) {
      // Signs hang over the streets, the largest round the landmark.
      const signs: Array<[number, number, number, number, number]> = [];
      for (let i = 0; i < (rank === 'city' ? 34 : 12); i++) {
        const ring = 1 + (i % Math.min(5, Math.floor(radius / PITCH) - 1)), a = i * 2.4 + turn, big = i < 4, r = big ? 24 * (0.5 + size / 2) : PLAZA + ring * PITCH, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, tallness = big ? 11 * (0.4 + size * 0.6) : 3.4 + rand() * 2.6;
        signs.push([x, (style === 'raft' ? foot : Math.max(height(x, z), level)) + (big ? tall * 0.16 : 7.5) + tallness, z, -a + Math.PI / 2, tallness]);
      }
      group.add(createHolograms(signs, plan.people, [c.glow, shade(paintwork, '#ffffff', 0.35)], uTime));
    }
    if (rank === 'city' && !ruin) {
      if (style !== 'raft') {
        const r = PLAZA + PITCH * 6, top = Math.max(...Array.from({ length: 28 }, (_, i) => height(cx + Math.sin((i / 28) * 6.2832) * r, cz + Math.cos((i / 28) * 6.2832) * r)), level) + 17;
        const { track, car } = buildRail(r, c, (x, z) => Math.max(height(cx + x, cz + z), level - 6), top), line = new THREE.Mesh(track, material), cars = new THREE.InstancedMesh(car, material, 18);
        line.position.set(cx, 0, cz);
        line.castShadow = line.receiveShadow = cars.castShadow = true;
        line.userData.nonDestructibleBuilding = cars.userData.nonDestructibleBuilding = true;
        cars.frustumCulled = false;
        group.add(line, cars);
        moving.push((t) => {
          for (let i = 0; i < 18; i++) {
            // Three trains of six.
            const a = Math.floor(i / 6) * 2.0944 + ((i % 6) * 11.6 + t * 24) / r;
            dummy.position.set(cx + Math.sin(a) * r, top + 0.3, cz + Math.cos(a) * r); dummy.rotation.set(0, a + Math.PI / 2, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
            cars.setMatrixAt(i, dummy.matrix);
          }
          cars.instanceMatrix.needsUpdate = true;
        });
      }
      const ship = new THREE.Mesh(buildCruiser(plan.people, c), material);
      ship.castShadow = true;
      ship.userData.nonDestructibleBuilding = true;
      group.add(ship);
      moving.push((t) => { const a = t * 0.012 + turn, r = radius * 1.05; ship.position.set(cx + Math.sin(a) * r, foot + 128 + 3 * Math.sin(t * 0.17), cz + Math.cos(a) * r); ship.rotation.set(0, a + Math.PI / 2, 0.03 * Math.sin(t * 0.23)); });
    }
  }

  // Rays and blasts meet these boxes; whichever is hit is redrawn on its own, so that holes can be cut in it.
  const proxies = createBuildingProxies([]);
  if (boxes.length) {
    proxies.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(boxes.length * 16), 16);
    boxes.forEach((m, i) => proxies.setMatrixAt(i, m));
    proxies.count = boxes.length;
  }
  proxies.name = 'Building';
  proxies.userData.skinOf = (n: number): SkinPart[] => {
    const { crowd, i } = stood[n], { full, at, tint: own } = crowds[crowd];
    return [{ geometry: full.geometry, material, matrix: at[i].clone(), tint: new THREE.Color().fromArray(own, i * 3) }];
  };
  group.add(proxies);
  let seen = proxies.instanceMatrix.version;
  const syncRuins = () => {
    if (seen === proxies.instanceMatrix.version) return;
    seen = proxies.instanceMatrix.version;
    crowds.forEach(({ gone }) => gone.clear());
    stood.forEach(({ crowd, i }, n) => { if (Math.abs(proxies.instanceMatrix.array[n * 16 + 5]) < 1e-3) crowds[crowd].gone.add(i); });
    sorted.set(NaN, NaN);
  };
  const sorted = new THREE.Vector2(NaN, NaN);
  const sort = (here: THREE.Vector3) => {
    if (Math.hypot(here.x - sorted.x, here.z - sorted.y) < 12) return;
    sorted.set(here.x, here.z);
    for (const { full, plain, at, tint: own, gone } of crowds) {
      let a = 0, b = 0;
      at.forEach((m, i) => {
        if (gone.has(i)) return;
        const near = Math.hypot(m.elements[12] - here.x, m.elements[14] - here.z) < 105, into = near ? full : plain, k = near ? a++ : b++;
        into.setMatrixAt(k, m);
        into.instanceColor!.setXYZ(k, own[i * 3], own[i * 3 + 1], own[i * 3 + 2]);
      });
      full.count = a; plain.count = b;
      for (const mesh of [full, plain]) { mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true; }
    }
  };
  sort(new THREE.Vector3());

  let skiffs: THREE.InstancedMesh | null = null;
  if (!ruin) {
    const post = new Site(rand, c).add(limb([[0, -1, 0], [0, 2.6, 0], [0.5, 3.5, 0]], 0.09, 0.05, 6, 5), c.metal, c.trim).add(new THREE.SphereGeometry(0.24, 9, 7).scale(1, 1.3, 1), c.glow, c.glow, 0.6, 3.3, 0, 0, 2.6).made(0, 3);
    if (style !== 'raft') stand(post, Array.from({ length: rank === 'city' ? 90 : rank === 'town' ? 46 : 9 }, (_, i): [number, number, number, number] => { const ring = rank === 'camp' ? 0 : i % Math.floor(radius / PITCH), a = i * 2.4, r = PLAZA + ring * PITCH + 2.6; return [Math.cos(a) * r, Math.sin(a) * r, a, 1]; }));
    for (let i = 0; i < (rank === 'city' ? 96 : rank === 'town' ? 52 : 8); i++) { const a = i * 2.4 + 1, r = PLAZA + (rank === 'camp' ? -4 : Math.floor(rand() * Math.min(4, radius / PITCH)) * PITCH) + (rand() - 0.5) * 2; spots.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, yaw: rand() * 6.28 }); }
    if (rank !== 'camp' && world.kind !== 'barren') { skiffs = new THREE.InstancedMesh(buildSkiff(c), material, rank === 'city' ? 64 : 16); skiffs.frustumCulled = false; group.add(skiffs); }
  }
  return {
    group, solids, spots, decks,
    update(t, here) {
      syncRuins();
      sort(here);
      moving.forEach((run) => run(t));
      if (!skiffs) return;
      const base = Math.max(height(cx, cz), level);
      for (let i = 0; i < skiffs.count; i++) {
        const way = i % 2 ? 1 : -1;
        if (i % 3) {
          // Lanes round the city at a few heights; every other one runs the other way.
          const lane = i % 5, r = (0.42 + lane * 0.2) * radius + way * 5, a = way * t * (16 / r) + i * 2.4;
          dummy.position.set(cx + Math.cos(a) * r, base + 44 + lane * 11 + Math.sin(t * 0.3 + i) * 1.5, cz + Math.sin(a) * r);
          dummy.rotation.set(0, -a + (way > 0 ? 0 : Math.PI), way * -0.14);
        } else {
          // And two roads through the air to the horizon, clear of the landmark.
          const a = turn + (i % 2) * 1.9, u = ((((t * 34 * way + i * 173) % 2400) + 2400) % 2400) - 1200, side = 62 + way * 7;
          dummy.position.set(cx + Math.sin(a) * u + Math.cos(a) * side, base + 74 + (i % 2) * 15 + (u * u) / 26000, cz + Math.cos(a) * u - Math.sin(a) * side);
          dummy.rotation.set(0, a + (way > 0 ? 0 : Math.PI), 0);
        }
        dummy.scale.setScalar(1.5);
        dummy.updateMatrix();
        skiffs.setMatrixAt(i, dummy.matrix);
      }
      skiffs.instanceMatrix.needsUpdate = true;
    },
  };
}

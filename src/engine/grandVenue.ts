import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { InteriorArchetype } from '../types';
import { Figure } from './figure';
import { disposeGroup, type InteriorSceneHandle } from './interiors';
import { paintedTexture, type Ctx } from './signage';

/** What the three large set-piece interiors (mall, multiplex, castle) share: floors, walls you cannot walk through, and people. */
export type Wall = readonly [minX: number, minZ: number, maxX: number, maxZ: number, fromY: number, toY: number];

const REACH = 0.32;
/** Slides a step from (x0, z0) to (x1, z1) along any wall in the way. Writes the result to `out`. */
export function stopAtWalls(walls: readonly Wall[], x0: number, z0: number, x1: number, z1: number, y: number, out: { x: number; z: number }): void {
  let x = x1, z = z1;
  for (const [ax, az, bx, bz, low, high] of walls) {
    if (y + 1.2 < low || y + 0.3 > high) continue;
    if (x <= ax - REACH || x >= bx + REACH || z <= az - REACH || z >= bz + REACH) continue;
    // Undo the axis that carried the step in; standing inside already, let the player walk out.
    const wasX = x0 > ax - REACH && x0 < bx + REACH, wasZ = z0 > az - REACH && z0 < bz + REACH;
    if (wasX && wasZ) continue;
    if (!wasX) x = x0 <= ax - REACH ? ax - REACH : bx + REACH;
    else z = z0 <= az - REACH ? az - REACH : bz + REACH;
  }
  out.x = x;
  out.z = z;
}

type Route = ReadonlyArray<readonly [x: number, z: number]>;
interface Extra { figure: Figure; route?: Route; phase: number; y: number; manner: 'stand' | 'browse' | 'serve' | 'sit'; at: number; wait: number; last: number }
const SKIN = ['#f5cba7', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#5b3a22'], HAIR = ['#1c1917', '#451a03', '#78350f', '#b4833e', '#64748b', '#8a2f1d'];
const TOPS = ['#2f5d8c', '#c9523a', '#e8dfcf', '#3f6b4f', '#7a4a78', '#d9a441', '#2b2f36', '#8fb3c4'], LEGS = ['#27303d', '#3b4a5e', '#5a5145', '#2b2b2f', '#6f6a5c'];

/** A few people with somewhere to go. */
export class Crowd {
  private readonly people: Extra[] = [];
  constructor(private readonly group: THREE.Group) {}

  add(x: number, y: number, z: number, yaw: number, manner: Extra['manner'], o: { route?: Route; top?: string } = {}): void {
    const n = this.people.length;
    const figure = new Figure({ shirtColor: o.top ?? TOPS[(n * 5) % TOPS.length], pantsColor: LEGS[(n * 3) % LEGS.length], skinColor: SKIN[(n * 5 + 1) % SKIN.length], hairColor: HAIR[(n * 7) % HAIR.length], hairStyle: (['short', 'long', 'curly', 'bun'] as const)[n % 4], seated: manner === 'sit' });
    figure.group.position.set(x, y, z);
    figure.group.rotation.y = yaw;
    this.group.add(figure.group);
    this.people.push({ figure, route: o.route, phase: n * 1.7, y, manner, at: 0, wait: 0, last: 0 });
  }

  update(time: number): void {
    for (const p of this.people) {
      const { figure } = p, t = time + p.phase, dt = Math.min(0.05, Math.max(0, time - p.last));
      p.last = time;
      if (p.route) {
        const [tx, tz] = p.route[p.at];
        if (figure.walk(tx, tz, dt)) { figure.act('stand', t); continue; }
        p.wait += dt;
        if (p.wait > 5) { p.wait = 0; p.at = (p.at + 1) % p.route.length; }
      }
      figure.act(p.route ? 'browse' : p.manner === 'sit' ? (Math.floor(t / 6) % 2 ? 'talk' : 'watch') : p.manner, t);
    }
  }
}

/** Flat slabs in one texture, merged into one mesh with uv in metres. */
export class Slabs {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly tint = new THREE.Color();
  constructor(private readonly tile: number) {}
  /** `face`: up (floor), down (ceiling), or a wall facing +x, -x, +z, -z. */
  add(face: 'up' | 'down' | '+x' | '-x' | '+z' | '-z', w: number, h: number, x: number, y: number, z: number, color = '#ffffff'): this {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w + (face === 'up' || face === 'down' ? x - w / 2 : 0)) / this.tile, (uv.getY(i) * h + (face === 'up' || face === 'down' ? -z - h / 2 : 0)) / this.tile);
    if (face === 'up') g.rotateX(-Math.PI / 2);
    else if (face === 'down') g.rotateX(Math.PI / 2);
    else if (face !== '+z') g.rotateY(face === '-z' ? Math.PI : face === '+x' ? Math.PI / 2 : -Math.PI / 2);
    this.tint.set(color);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: uv.count }, () => this.tint.toArray()).flat()), 3));
    this.parts.push(g.translate(x, y, z));
    return this;
  }
  mesh(map: THREE.Texture, roughness: number): THREE.Mesh {
    const g = mergeGeometries(this.parts)!;
    this.parts.forEach((p) => p.dispose());
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness }));
  }
}

export function repeating(size: number, paint: (ctx: Ctx, size: number) => void): THREE.CanvasTexture {
  const texture = paintedTexture(size, size, [(ctx) => paint(ctx, size)]);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export interface Venue {
  type: InteriorArchetype;
  group: THREE.Group;
  W: number; D: number;
  labels: string[]; heights: number[];
  floorAt: (x: number, z: number, y: number) => number;
  walls: Wall[];
  textures: THREE.Texture[];
  update: (time: number) => void;
}

/** Wraps a finished room in the handle the engine walks the player through. The way out is always in the middle of the +z wall. */
export function venueHandle(v: Venue): InteriorSceneHandle {
  const { W, D, heights, group } = v;
  return {
    type: v.type, group,
    spawnPos: new THREE.Vector3(0, 1.68, D / 2 - 3), spawnYaw: 0,
    bounds: { minX: -W / 2 + 0.6, maxX: W / 2 - 0.6, minZ: -D / 2 + 0.6, maxZ: D / 2 - 0.6 },
    floorHeights: heights, floorLabels: v.labels, walls: v.walls,
    getFloorHeightAt: v.floorAt,
    getFloorIndex: (y) => heights.filter((h) => y >= h + 0.4).length || 1,
    isAtExitDoor: (pos) => pos.y < 2.8 && Math.abs(pos.x) < 2.2 && pos.z > D / 2 - 1.5,
    update: v.update,
    dispose: () => disposeGroup(group, v.textures),
  };
}

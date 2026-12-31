import * as THREE from 'three';
import { coarsen, merge, paint } from './alienWorlds';

/** Pieces that the buildings of other peoples are put together from. */

export type Rand = () => number;
export interface Colors { leaf: [string, string]; wall: string; dark: string; pale: string; trim: string; cloth: string; glow: string; metal: string }
export interface Made { geometry: THREE.BufferGeometry; /** Without what is too small to see from across the town. */ plain: THREE.BufferGeometry; /** Half-width of what stands in a walker's way. */ solid: number; tall: number }

export const lathe = (profile: Array<[r: number, y: number]>, sides = 14) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.01), y)), sides);
export const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); return n; };
/** A block whose top is `k` times as wide as its foot. */
export function block(w: number, h: number, d: number, k = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), at = g.attributes.position;
  for (let i = 0; i < at.count; i++) if (at.getY(i) > h / 2) { at.setX(i, at.getX(i) * k); at.setZ(i, at.getZ(i) * k); }
  return flat(g);
}

/** Collects the parts of one building. */
export class Site {
  readonly parts: THREE.BufferGeometry[] = [];
  constructor(readonly rand: Rand, readonly c: Colors) {}
  add(g: THREE.BufferGeometry, low: string, high = low, x = 0, y = 0, z = 0, yaw = 0, glow = 0): this {
    this.parts.push(paint(g.rotateY(yaw).translate(x, y, z), [low, glow], [high, glow]));
    return this;
  }
  /** Lit panes round a wall: `n` of them on a circle, or only those `keep` allows. */
  panes(r: number, y: number, n: number, w: number, h: number, x = 0, z = 0, keep = 0.75): this {
    const from = this.rand() * 6.28;
    for (let i = 0; i < n; i++) {
      if (this.rand() > keep) continue;
      const a = from + (i / n) * 6.28;
      this.add(new THREE.BoxGeometry(w + 0.22, h + 0.22, 0.16), this.c.dark, this.c.dark, x + Math.sin(a) * r, y, z + Math.cos(a) * r, a);
      this.add(new THREE.BoxGeometry(w, h, 0.24), this.c.glow, this.c.glow, x + Math.sin(a) * r, y, z + Math.cos(a) * r, a, 0.55 + this.rand() * 0.7);
    }
    return this;
  }
  door(z: number, y = 0, x = 0, yaw = 0, wide = 1.3): this {
    const out = (d: number): [number, number, number] => [x + Math.sin(yaw) * (z + d), y, Math.cos(yaw) * (z + d)];
    return this.add(block(wide + 0.8, 2.9, 0.7, 0.86), this.c.trim, this.c.trim, ...out(0), yaw).add(block(wide, 2.4, 0.76, 0.9), this.c.dark, this.c.dark, ...out(0.03), yaw)
      .add(new THREE.BoxGeometry(wide * 0.7, 0.1, 0.8), this.c.glow, this.c.glow, out(0.03)[0], y + 2.56, out(0.03)[2], yaw, 1.6);
  }
  whole(): THREE.BufferGeometry { return merge(this.parts); }
  made(solid: number, tall: number): Made {
    const big = this.parts.filter((g) => { g.computeBoundingSphere(); return g.boundingSphere!.radius > 1.15; }).map((g) => g.clone());
    return { plain: coarsen(merge(big), Math.max(0.9, tall / 14)), geometry: merge(this.parts), solid, tall };
  }
}

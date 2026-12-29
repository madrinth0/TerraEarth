import * as THREE from 'three';
import { goodsTexture, labelled, packet, plainUv, STOCK, type Cell, type PrintSheet } from './goods';
import { INDOOR_NAMES, INDOOR_ROWS, indoorSigns } from './venueSigns';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Furniture and architecture for interiors. Every piece is painted with vertex colours and
 * folded into a handful of meshes, so a fully furnished hall costs six or seven draw calls.
 */

type Finish = 'matte' | 'fabric' | 'polished' | 'metal' | 'glass' | 'glow' | 'sign' | 'goods' | 'print';
const FINISHES: readonly Finish[] = ['matte', 'fabric', 'polished', 'metal', 'glass', 'glow', 'sign', 'goods', 'print'];

export class Furnisher {
  private readonly buckets = new Map<Finish, THREE.BufferGeometry[]>();
  private readonly place = new THREE.Matrix4();
  private readonly ink = new THREE.Color();

  /** Signs and posters of one building, for `print`. */
  constructor(private readonly sheet?: PrintSheet) {}

  /** Moves the origin that later pieces are placed from. */
  at(x: number, y: number, z: number, yaw = 0): this {
    this.place.makeRotationY(yaw).setPosition(x, y, z);
    return this;
  }

  add(source: THREE.BufferGeometry, color: THREE.ColorRepresentation, finish: Finish = 'matte'): this {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.clearGroups();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    this.ink.set(color);
    const paint = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < paint.length; i += 3) this.ink.toArray(paint, i);
    g.setAttribute('color', new THREE.BufferAttribute(paint, 3));
    g.applyMatrix4(this.place);
    if (!this.buckets.has(finish)) this.buckets.set(finish, []);
    this.buckets.get(finish)!.push(g);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, finish: Finish = 'matte'): this {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, finish);
  }

  /** Box with softened edges, for upholstery and worktops. */
  soft(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, finish: Finish = 'fabric', radius = 0.06, tilt = 0): this {
    const g = new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, w / 2.01, h / 2.01, d / 2.01));
    if (tilt) g.rotateX(tilt);
    return this.add(g.translate(x, y, z), color, finish);
  }

  rod(r0: number, r1: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, finish: Finish = 'matte', segments = 12): this {
    return this.add(new THREE.CylinderGeometry(r0, r1, h, segments).translate(x, y, z), color, finish);
  }

  turned(profile: ReadonlyArray<readonly [number, number]>, x: number, y: number, z: number, color: THREE.ColorRepresentation, finish: Finish = 'matte', segments = 20): this {
    return this.add(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), segments).translate(x, y, z), color, finish);
  }

  sign(name: string, w: number, h: number, x: number, y: number, z: number): this {
    const size = Math.min(h, w / 4), i = INDOOR_NAMES.indexOf(name), g = new THREE.PlaneGeometry(size * 4, size).toNonIndexed(), uv = g.attributes.uv;
    if (i < 0) throw new Error(`No sign for ${name}`);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i % 2 + uv.getX(k)) / 2, 1 - (Math.floor(i / 2) + 1 - uv.getY(k)) / INDOOR_ROWS);
    return this.add(g.translate(x, y, z), '#ffffff', 'sign');
  }

  /** Flat print from the building's own sheet, lit from behind, facing +z. */
  print(cell: Cell, w: number, h: number, x: number, y: number, z: number, yaw = 0): this {
    const g = this.sheet!.map(new THREE.PlaneGeometry(w, h), cell);
    if (yaw) g.rotateY(yaw);
    return this.add(g.translate(x, y, z), '#ffffff', 'print');
  }

  /** Printed packet with its foot at x, y, z. */
  pack(cell: number, w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): this {
    const g = packet(cell, w, h, d);
    if (yaw) g.rotateY(yaw);
    return this.add(g.translate(x, y, z), '#ffffff', 'goods');
  }

  tin(cell: number, r: number, h: number, x: number, y: number, z: number): this {
    return this.add(labelled(cell, r, h).translate(x, y, z), '#ffffff', 'goods').add(plainUv(new THREE.CircleGeometry(r, 9).rotateX(-Math.PI / 2)).translate(x, y + h, z), '#cfd4d8', 'goods');
  }

  /** Bottle: shoulder, neck and cap in `glass`, label round the body. */
  bottle(cell: number, r: number, h: number, x: number, y: number, z: number, glass: string, cap = '#e9e6df'): this {
    this.add(labelled(cell, r, h * 0.62, 8).translate(x, y, z), '#ffffff', 'goods');
    this.add(plainUv(new THREE.CylinderGeometry(r * 0.36, r, h * 0.2, 8, 1, true)).translate(x, y + h * 0.72, z), glass, 'goods');
    return this.add(plainUv(new THREE.CylinderGeometry(r * 0.38, r * 0.36, h * 0.18, 7)).translate(x, y + h * 0.91, z), cap, 'goods');
  }

  /** A run of shelving along x with its back at z = 0, stocked from `cells`; goods face +z. */
  rack(run: number, levels: number, cells: readonly number[], o: { how?: 'pack' | 'tin' | 'bottle' | 'mixed'; size?: number; seed?: number; wood?: string; gap?: number; depth?: number; base?: number; lit?: boolean } = {}): this {
    const { how = 'pack', size = 1, seed = 0, wood = '#e9e6df', gap = 0.42, depth = 0.36, base = 0.18, lit = false } = o, top = base + levels * gap;
    this.box(run, top + 0.06, 0.03, 0, (top + 0.06) / 2, 0.015, wood);
    for (const s of [-1, 1]) this.box(0.04, top + 0.06, depth, (s * run) / 2, (top + 0.06) / 2, depth / 2, wood);
    this.box(run, base - 0.02, depth - 0.04, 0, (base - 0.02) / 2, depth / 2, wood);
    for (let l = 0; l < levels; l++) {
      const y = base + l * gap;
      this.box(run, 0.028, depth, 0, y - 0.014, depth / 2, wood).box(run - 0.06, 0.035, 0.008, 0, y - 0.014, depth + 0.004, '#fbfaf5');
      if (lit) this.box(run - 0.1, 0.012, 0.02, 0, y + gap - 0.035, depth - 0.04, '#fff3da', 'glow');
      for (let x = -run / 2 + 0.05, k = l * 5 + seed * 3; ; k++) {
        const kind = Math.floor(k / 3), cell = cells[(kind * 5 + l) % cells.length], t = ((kind * 37) % 11) / 11;
        const mode = how === 'mixed' ? (['pack', 'tin', 'bottle'] as const)[kind % 3] : how, w = (mode === 'pack' ? 0.15 + t * 0.07 : 0.085 + t * 0.03) * size, h = Math.min(gap - 0.07, (mode === 'pack' ? 0.2 + t * 0.1 : mode === 'tin' ? 0.12 + t * 0.05 : 0.27) * size);
        if (x + w > run / 2 - 0.04) break;
        if ((k * 13 + seed) % 19) {
          if (mode === 'pack') this.pack(cell, w - 0.012, h, 0.1 * size, x + w / 2, y, depth - 0.1);
          else if (mode === 'tin') this.tin(cell, w * 0.47, h, x + w / 2, y, depth - 0.1);
          else this.bottle(cell, w * 0.46, h, x + w / 2, y, depth - 0.1, ['#3f6b45', '#cfe6ee', '#7a4a22', '#e8f0f2'][kind % 4]);
        }
        x += w;
      }
    }
    return this;
  }

  finish(group: THREE.Group, textures: THREE.Texture[]): void {
    for (const kind of FINISHES) {
      const parts = this.buckets.get(kind);
      if (!parts) continue;
      const geometry = mergeGeometries(parts)!;
      parts.forEach((p) => p.dispose());
      let material: THREE.Material;
      if (kind === 'glow') material = new THREE.MeshBasicMaterial({ vertexColors: true });
      else if (kind === 'sign') {
        const map = indoorSigns();
        textures.push(map);
        material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
      } else if (kind === 'goods') material = new THREE.MeshStandardMaterial({ map: goodsTexture(), vertexColors: true, roughness: 0.5 });
      else if (kind === 'print') {
        const map = this.sheet!.texture();
        textures.push(map);
        material = new THREE.MeshBasicMaterial({ map });
      } else if (kind === 'glass') material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.24, roughness: 0.06, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
      else material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: { matte: 0.8, fabric: 0.96, polished: 0.28, metal: 0.32 }[kind], metalness: kind === 'metal' ? 0.45 : 0 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `Furnishings_${kind}`;
      group.add(mesh);
    }
    this.buckets.clear();
  }

  // ---- Seating -------------------------------------------------------------------------------

  /** Sofa facing +Z; the seat is 0.45 m high. */
  sofa(seats: number, color: string): this {
    const w = seats * 0.72 + 0.44;
    this.soft(w, 0.24, 0.92, 0, 0.24, 0, color).soft(w, 0.78, 0.22, 0, 0.49, -0.4, color, 'fabric', 0.09, -0.12);
    for (const s of [-1, 1]) this.soft(0.22, 0.52, 0.94, s * (w / 2 - 0.1), 0.38, 0, color, 'fabric', 0.09);
    for (let i = 0; i < seats; i++) {
      const x = (i - (seats - 1) / 2) * 0.72;
      this.soft(0.7, 0.17, 0.72, x, 0.42, 0.08, color, 'fabric', 0.07).soft(0.66, 0.44, 0.18, x, 0.7, -0.26, color, 'fabric', 0.08, -0.2);
    }
    this.soft(0.42, 0.42, 0.13, -w / 2 + 0.44, 0.66, -0.08, '#c9833f', 'fabric', 0.06, -0.35);
    for (const x of [-1, 1]) for (const z of [-0.36, 0.36]) this.rod(0.025, 0.018, 0.13, x * (w / 2 - 0.12), 0.065, z, '#4a3423', 'polished', 8);
    return this;
  }

  chair(color: string, frame = '#6b4a30'): this {
    this.soft(0.46, 0.07, 0.46, 0, 0.45, 0, color, 'fabric', 0.03).soft(0.44, 0.42, 0.05, 0, 0.78, -0.22, color, 'fabric', 0.025, -0.14);
    for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) this.rod(0.02, 0.015, 0.43, x, 0.215, z, frame, 'polished', 7);
    return this;
  }

  officeChair(color: string): this {
    this.soft(0.5, 0.09, 0.48, 0, 0.47, 0, color, 'fabric', 0.04).soft(0.46, 0.56, 0.07, 0, 0.84, -0.24, color, 'fabric', 0.03, -0.12);
    this.rod(0.028, 0.028, 0.3, 0, 0.29, 0, '#8b939b', 'metal', 8);
    for (let i = 0; i < 5; i++) this.add(new THREE.BoxGeometry(0.05, 0.035, 0.3).translate(0, 0.11, 0.15).rotateY((i / 5) * Math.PI * 2), '#30363c', 'metal');
    for (const s of [-1, 1]) this.box(0.05, 0.03, 0.26, s * 0.28, 0.68, 0, '#30363c').box(0.03, 0.2, 0.04, s * 0.28, 0.57, 0, '#30363c');
    return this;
  }

  bench(width: number, wood = '#9a6b43'): this {
    for (let i = 0; i < 4; i++) this.soft(width, 0.045, 0.1, 0, 0.45, -0.18 + i * 0.12, wood, 'polished', 0.015);
    for (const s of [-1, 1]) this.box(0.07, 0.42, 0.44, s * (width / 2 - 0.25), 0.21, 0, '#3a4046', 'metal');
    return this;
  }

  // ---- Tables and desks ----------------------------------------------------------------------

  table(w: number, d: number, h: number, color: string): this {
    this.soft(w, 0.05, d, 0, h - 0.025, 0, color, 'polished', 0.02).box(w - 0.2, 0.07, d - 0.2, 0, h - 0.085, 0, color);
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.rod(0.035, 0.024, h - 0.05, x * (w / 2 - 0.09), (h - 0.05) / 2, z * (d / 2 - 0.09), color, 'polished', 8);
    return this;
  }

  desk(color: string): this {
    this.soft(1.5, 0.045, 0.78, 0, 0.74, 0, color, 'polished', 0.015).box(0.04, 0.72, 0.7, -0.7, 0.36, 0, '#d5d9dd').box(0.42, 0.62, 0.66, 0.5, 0.4, 0, '#d5d9dd');
    for (let i = 0; i < 3; i++) this.box(0.4, 0.185, 0.02, 0.5, 0.2 + i * 0.2, -0.335, '#c2c8ce').box(0.14, 0.015, 0.03, 0.5, 0.25 + i * 0.2, -0.35, '#6f7881', 'metal');
    this.box(0.62, 0.37, 0.025, -0.08, 1.06, 0.16, '#14181d', 'polished').box(0.58, 0.33, 0.004, -0.08, 1.06, 0.145, '#9fc6ea', 'glow').box(0.05, 0.16, 0.03, -0.08, 0.84, 0.18, '#22282e').box(0.24, 0.015, 0.16, -0.08, 0.77, 0.17, '#22282e');
    for (let i = 0; i < 4; i++) this.box(0.18 + ((i * 7) % 4) * 0.07, 0.018, 0.005, -0.2 + (i % 2) * 0.1, 1.15 - i * 0.055, 0.142, ['#2f5d8c', '#ffffff', '#e0a13a', '#3f8f6b'][i], 'glow');
    this.box(0.4, 0.018, 0.13, -0.08, 0.772, -0.14, '#e6e9ec').soft(0.06, 0.025, 0.1, 0.2, 0.775, -0.14, '#e6e9ec', 'matte', 0.012);
    return this.rod(0.038, 0.032, 0.09, -0.54, 0.81, -0.08, '#c65b3e', 'polished').box(0.21, 0.02, 0.29, 0.42, 0.775, -0.1, '#f5f3ec');
  }

  /** Curved-front reception desk, staff side toward -Z. */
  reception(width: number, front: string, top: string): this {
    this.soft(width, 1.02, 0.62, 0, 0.51, 0, front, 'polished', 0.05).soft(width + 0.24, 0.06, 0.86, 0, 1.1, 0.03, top, 'polished', 0.025).box(width - 0.3, 0.04, 0.02, 0, 0.12, 0.33, '#ffd9a0', 'glow');
    const slats = Math.round(width / 0.22);
    for (let i = 0; i < slats; i++) this.box(0.05, 0.78, 0.035, (i - (slats - 1) / 2) * (width / slats), 0.56, 0.325, top, 'polished');
    for (const x of [-width * 0.26, width * 0.26]) this.box(0.54, 0.34, 0.03, x, 1.36, -0.16, '#171b20', 'polished').box(0.05, 0.12, 0.05, x, 1.17, -0.16, '#171b20').box(0.5, 0.3, 0.004, x, 1.36, -0.178, '#9fc6ea', 'glow');
    return this.turned([[0, 0], [0.09, 0], [0.1, 0.02], [0.05, 0.07], [0.012, 0.09]], 0, 1.13, 0.1, '#d8a63a', 'metal', 12);
  }

  // ---- Soft furnishing and decor -------------------------------------------------------------

  rug(w: number, d: number, field: string, border: string): this {
    this.box(w, 0.018, d, 0, 0.01, 0, border, 'fabric').box(w - 0.36, 0.02, d - 0.36, 0, 0.012, 0, field, 'fabric').box(w - 0.62, 0.021, d - 0.62, 0, 0.013, 0, border, 'fabric').box(w - 0.7, 0.022, d - 0.7, 0, 0.014, 0, field, 'fabric');
    for (let i = -1; i <= 1; i++) this.add(new THREE.CircleGeometry(Math.min(w, d) * 0.13, 4).rotateX(-Math.PI / 2).translate((i * w) / 4, 0.027, 0), border, 'fabric');
    return this;
  }

  floorLamp(): this {
    this.rod(0.15, 0.17, 0.03, 0, 0.015, 0, '#2b2f34', 'metal', 18).rod(0.014, 0.014, 1.5, 0, 0.77, 0, '#b88a45', 'metal', 8);
    return this.add(new THREE.CylinderGeometry(0.16, 0.24, 0.32, 20, 1, true).translate(0, 1.6, 0), '#ffe3b0', 'glow');
  }

  /** Broad-leaved plant in a turned pot. */
  plant(height: number, seed: number, pot = '#d8d2c6'): this {
    const r = height * 0.13;
    this.turned([[0, 0], [r * 0.72, 0], [r * 0.86, r * 0.3], [r, r * 1.5], [r * 1.08, r * 1.6], [r * 0.95, r * 1.62], [r * 0.9, r * 1.4], [0, r * 1.4]], 0, 0, 0, pot, 'polished');
    const rand = (k: number) => { const s = Math.sin(seed * 12.9 + k * 78.2) * 43758.5; return s - Math.floor(s); };
    const stems = 5 + Math.round(height * 2);
    for (let i = 0; i < stems; i++) {
      const yaw = i * 2.4 + rand(i), reach = height * (0.1 + rand(i + 9) * 0.22), top = height * (0.55 + rand(i + 20) * 0.45), base = r * 1.4;
      const stem = new THREE.CatmullRomCurve3([new THREE.Vector3(0, base, 0), new THREE.Vector3(reach * 0.4, (base + top) * 0.55, 0), new THREE.Vector3(reach, top, 0)]);
      this.add(new THREE.TubeGeometry(stem, 5, height * 0.008, 5).rotateY(yaw), '#5c6b38');
      for (let k = 0; k < 5; k++) {
        const p = stem.getPoint(0.45 + k * 0.137), leaf = new THREE.SphereGeometry(1, 7, 4), size = height * (0.13 - k * 0.012);
        leaf.scale(size * 0.42, size * 0.05, size).translate(0, 0, size * 0.85).rotateX(0.35 - rand(i * 5 + k) * 0.8).rotateY(k * 2.4 + rand(k + i)).translate(p.x, p.y, p.z).rotateY(yaw);
        this.add(leaf, ['#3f7a3a', '#4f8f45', '#35692f', '#6aa054'][(i + k) % 4]);
      }
    }
    return this;
  }

  pendant(drop: number, color = '#ffe2b0'): this {
    this.rod(0.008, 0.008, drop, 0, -drop / 2, 0, '#22262a', 'matte', 5);
    this.add(new THREE.SphereGeometry(0.19, 16, 10).translate(0, -drop - 0.15, 0), color, 'glow');
    return this.rod(0.05, 0.08, 0.1, 0, -drop + 0.03, 0, '#b88a45', 'metal', 12);
  }

  /** Tiered chandelier hanging from the current origin. */
  chandelier(radius: number, drop: number): this {
    this.rod(0.02, 0.02, drop, 0, -drop / 2, 0, '#c79a4b', 'metal', 6);
    for (const [k, y] of [[1, 0], [0.66, 0.5], [0.34, 0.95]] as const) {
      this.add(new THREE.TorusGeometry(radius * k, 0.035, 6, 40).rotateX(Math.PI / 2).translate(0, -drop + y, 0), '#c79a4b', 'metal');
      const count = Math.round(18 * k) + 4;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2, x = Math.cos(a) * radius * k, z = Math.sin(a) * radius * k;
        this.rod(0.022, 0.022, 0.12, x, -drop + y + 0.08, z, '#fffaf0', 'matte', 6).add(new THREE.SphereGeometry(0.045, 7, 6).scale(1, 1.5, 1).translate(x, -drop + y + 0.19, z), '#ffdf9e', 'glow');
        this.add(new THREE.OctahedronGeometry(0.05).scale(0.8, 1.8, 0.8).translate(x, -drop + y - 0.13, z), '#eaf6ff', 'glass');
      }
    }
    return this;
  }

  /** Column with a turned base and capital. */
  column(height: number, radius: number, color: string, trim: string): this {
    this.box(radius * 2.9, 0.18, radius * 2.9, 0, 0.09, 0, trim, 'polished');
    this.turned([[radius * 1.4, 0.18], [radius * 1.42, 0.27], [radius * 1.15, 0.33], [radius * 1.2, 0.41], [radius, 0.5], [radius * 1.02, height * 0.4], [radius * 0.88, height - 0.55], [radius * 1.05, height - 0.5], [radius * 0.92, height - 0.42], [radius * 1.35, height - 0.2]], 0, 0, 0, color, 'polished', 24);
    return this.box(radius * 2.9, 0.2, radius * 2.9, 0, height - 0.1, 0, trim, 'polished');
  }

  shelves(w: number, h: number, goods: readonly string[], seed: number, wood = '#7a553a'): this {
    this.box(w, h, 0.03, 0, h / 2, -0.17, wood);
    for (const s of [-1, 1]) this.box(0.04, h, 0.36, (s * w) / 2, h / 2, 0, wood);
    const rows = Math.round(h / 0.4);
    for (let r = 0; r <= rows; r++) {
      const y = (r / rows) * (h - 0.04) + 0.02;
      this.box(w, 0.035, 0.36, 0, y, 0, wood);
      if (r === rows) break;
      for (let x = -w / 2 + 0.06, k = r * 7 + seed; x < w / 2 - 0.1; k++) {
        const t = Math.sin(k * 91.7) * 0.5 + 0.5, bw = 0.035 + t * 0.045;
        if (t > 0.12) this.box(bw, 0.2 + ((k * 13) % 7) * 0.015, 0.22, x + bw / 2, y + 0.12 + ((k * 13) % 7) * 0.0075, 0.02, goods[k % goods.length]);
        x += bw + 0.004;
      }
    }
    return this;
  }

  doorway(color: string, plate: string): this {
    this.box(1.24, 2.28, 0.1, 0, 1.14, 0, '#efe8da').soft(1, 2.1, 0.07, 0, 1.06, 0.04, color, 'polished', 0.02);
    for (const y of [0.55, 1.5]) this.soft(0.72, 0.7, 0.03, 0, y, 0.075, color, 'polished', 0.012);
    this.box(0.16, 0.025, 0.05, 0.38, 1.02, 0.11, '#d3a548', 'metal').box(0.2, 0.12, 0.015, 0.8, 1.55, 0.03, plate, 'metal');
    return this.add(new THREE.CylinderGeometry(0.06, 0.1, 0.22, 12, 1, true).translate(-0.86, 1.8, 0.1), '#ffdca2', 'glow').box(0.04, 0.12, 0.08, -0.86, 1.74, 0.04, '#c79a4b', 'metal');
  }

  bed(): this {
    this.box(1, 0.1, 2.1, 0, 0.5, 0, '#c9d0d6', 'metal').soft(0.96, 0.2, 2, 0, 0.65, 0, '#f3f6f8', 'fabric', 0.06).soft(1, 0.08, 1.25, 0, 0.75, 0.36, '#6fb3c4', 'fabric', 0.035).soft(0.6, 0.14, 0.38, 0, 0.8, -0.74, '#ffffff', 'fabric', 0.06);
    for (const z of [-1.06, 1.06]) this.soft(1.02, 0.5, 0.05, 0, 0.8, z, '#dfe5ea', 'matte', 0.02);
    for (const x of [-0.42, 0.42]) for (const z of [-0.9, 0.9]) this.rod(0.02, 0.02, 0.42, x, 0.26, z, '#9aa4ad', 'metal', 6).add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10).rotateZ(Math.PI / 2).translate(x, 0.06, z), '#2a2f34');
    for (const s of [-1, 1]) for (const y of [0.86, 1]) this.box(0.02, 0.025, 1, s * 0.52, y, -0.2, '#b6c0c8', 'metal');
    // Bedside monitor and drip stand.
    this.rod(0.015, 0.015, 1.7, 0.82, 0.85, -0.85, '#aeb8c0', 'metal', 6).soft(0.13, 0.22, 0.06, 0.82, 1.62, -0.8, '#dff0f5', 'fabric', 0.03);
    this.box(0.4, 0.3, 0.06, -0.82, 1.4, -0.95, '#dfe5ea').box(0.35, 0.24, 0.004, -0.82, 1.4, -0.917, '#0d2b26', 'glow').box(0.02, 1.25, 0.04, -0.82, 0.63, -0.97, '#aeb8c0', 'metal');
    for (let i = 0; i < 9; i++) this.box(0.026, 0.014 + (i % 4 === 2 ? 0.1 : i % 4 === 3 ? 0.045 : 0), 0.004, -0.95 + i * 0.032, 1.42, -0.913, '#5cf2a6', 'glow');
    return this;
  }

  curtain(width: number, height: number, color: string): this {
    const g = new THREE.PlaneGeometry(width, height, Math.round(width * 14), 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 22) * 0.05);
    g.computeVertexNormals();
    const back = g.clone().rotateY(Math.PI);
    return this.add(g.translate(0, height / 2 + 0.25, 0), color, 'fabric').add(back.translate(0, height / 2 + 0.25, -0.01), color, 'fabric').rod(0.014, 0.014, 0.01, 0, height + 0.27, 0, '#aeb8c0', 'metal', 6).box(width, 0.03, 0.03, 0, height + 0.27, 0, '#aeb8c0', 'metal');
  }

  /** Double-sided shelving along Z, stocked by hand-sized packets. `size` scales the goods. */
  aisle(run: number, seed: number, header: string, levels = 4, size = 1, names: readonly string[] = ['CEREAL', 'BAKING', 'SNACKS', 'DRINKS', 'PASTA & RICE', 'HOUSEHOLD']): this {
    const top = levels * 0.45 + 0.1;
    this.box(0.06, top, run, 0, top / 2, 0, '#cfd5da').box(1.1, 0.16, run, 0, 0.08, 0, '#7d868e').box(1.2, 0.34, 0.06, 0, top + 0.3, run / 2 + 0.05, header).sign(names[Math.abs(seed) % names.length], 1.1, 0.275, 0, top + 0.3, run / 2 + 0.085);
    for (const s of [-1, 1]) for (let row = 0; row < levels; row++) {
      const y = 0.2 + row * 0.45;
      this.box(0.46, 0.03, run, s * 0.27, y, 0, '#dfe4e8', 'metal').box(0.012, 0.05, run, s * 0.505, y, 0, '#f2c84b');
      const cells = names.includes('VITAMINS') ? STOCK.care : names.includes('ELECTRICAL') ? STOCK.kit : [STOCK.boxes, STOCK.bags, STOCK.tins, STOCK.drinks][(Math.abs(seed) + row) % 4];
      for (let z = -run / 2 + 0.12, k = row * 11 + seed * 5 + (s > 0 ? 3 : 0); z < run / 2 - 0.15; k++) {
        // Facings repeat: a product fills several slots before the next begins.
        const kind = Math.floor(k / 4), h = (0.17 + (Math.abs(kind * 7) % 5) * 0.045) * Math.min(size, 1), d = (0.13 + (Math.abs(kind * 3) % 4) * 0.035) * size, cell = cells[Math.abs(kind + seed) % cells.length];
        if ((k * 13) % 17) {
          if (cells === STOCK.tins || cells === STOCK.drinks) this.tin(cell, d * 0.44, h, s * 0.36, y + 0.015, z + d / 2);
          else this.pack(cell, d * 0.94, h, 0.24, s * 0.36, y + 0.015, z + d / 2, (s * Math.PI) / 2);
        }
        z += d;
      }
    }
    return this;
  }

  /** Glass-door drinks fridge, 1.7 m wide. */
  fridge(packs: readonly string[], seed: number): this {
    this.box(1.66, 2.3, 0.7, 0, 1.15, -0.1, '#e9eef1').box(1.5, 1.95, 0.02, 0, 1.2, 0.26, '#dff3ff', 'glow').box(1.6, 2.1, 0.03, 0, 1.18, 0.42, '#cfe6ee', 'glass').box(0.04, 1.3, 0.05, 0.7, 1.2, 0.46, '#8a959d', 'metal');
    for (let r = 0; r < 4; r++) for (let k = 0; k < 7; k++) this.bottle(STOCK.drinks[Math.abs(seed + r * 3 + (k >> 1)) % 8], 0.07, 0.34, -0.62 + k * 0.2, 0.32 + r * 0.45, 0.33, packs[Math.abs(seed + r) % packs.length]);
    return this;
  }

  /** Tilted crates heaped with fruit and vegetables. */
  produce(seed: number): this {
    const fruit = ['#d13b2e', '#e98b25', '#7fb23c', '#f0cf3c', '#7a3f8e', '#4d8a3a'];
    this.box(2.6, 0.7, 1.5, 0, 0.35, 0, '#8a6a48');
    for (let c = 0; c < 3; c++) {
      this.add(new THREE.BoxGeometry(0.8, 0.14, 1.3).rotateX(0.22).translate((c - 1) * 0.85, 0.82, 0), '#b58d5e');
      for (let n = 0; n < 35; n++) {
        const z = Math.floor(n / 5) * 0.17 - 0.52;
        this.add(new THREE.SphereGeometry(0.085, 7, 5).translate((c - 1) * 0.85 - 0.3 + (n % 5) * 0.15 + (Math.floor(n / 5) % 2) * 0.05, 0.95 - z * 0.22, z), fruit[(c + seed) % 6], 'polished');
      }
    }
    return this;
  }

  /** Checkout with belt, screen and a lane light. */
  till(color: string, seed: number): this {
    this.soft(0.8, 0.86, 3, 0, 0.43, 0, color, 'polished', 0.05).box(0.56, 0.03, 2, 0, 0.88, 0.45, '#23272c').box(0.8, 0.05, 0.9, 0, 0.89, -1, '#dfe4e8', 'metal').box(0.34, 0.26, 0.04, 0.28, 1.25, -0.75, '#171b20', 'polished').box(0.03, 0.3, 0.03, 0.28, 1, -0.75, '#171b20').rod(0.02, 0.02, 2.1, -0.36, 1.05, -1.4, '#aeb8c0', 'metal', 6).box(0.34, 0.34, 0.12, -0.36, 2.2, -1.4, seed % 2 ? '#48c774' : '#fff4d8', 'glow');
    for (let k = 0; k < 5; k++) this.pack([...STOCK.boxes, ...STOCK.bags][Math.abs(seed * 3 + k * 5) % 16], 0.16, 0.16 + (k % 3) * 0.06, 0.12, -0.1 + (k % 2) * 0.2, 0.9, 1.2 - k * 0.32);
    return this;
  }

  mannequin(cloth: string, x: number, z: number): this {
    this.turned([[0.01, 0.1], [0.05, 0.12], [0.085, 0.45], [0.1, 0.78], [0.17, 0.95]], x, 0, z, '#efe7da', 'polished', 14);
    return this.turned([[0.23, 0.72], [0.165, 1.0], [0.14, 1.12], [0.19, 1.34], [0.175, 1.45], [0.06, 1.52], [0.045, 1.58]], x, 0, z, cloth, 'fabric', 16).add(new THREE.SphereGeometry(0.1, 12, 9).scale(0.85, 1.15, 1).translate(x, 1.68, z), '#efe7da', 'polished').rod(0.2, 0.22, 0.09, x, 0.09, z, '#c9c2b6', 'polished', 18);
  }

  /** Lit shop unit, opening toward +Z. */
  shopfront(w: number, h: number, name: string, hue: string, seed: number): this {
    const depth = 1.7, goods = ['#d9d2c5', hue, '#2f3a48', '#c7743f', '#8fa58a', '#e8c8c0'];
    this.box(w, h, 0.06, 0, h / 2, -depth, '#e9e4db').box(w, 0.05, depth, 0, 0.03, -depth / 2, '#a98e70', 'polished').box(w, 0.06, depth, 0, h - 0.62, -depth / 2, '#f4f1ea');
    for (const s of [-1, 1]) this.box(0.26, h, depth + 0.1, s * (w / 2 - 0.13), h / 2, -depth / 2 + 0.05, '#dcd6cb');
    for (let i = 0; i < 4; i++) this.add(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 12).translate((i - 1.5) * (w / 4.4), h - 0.66, -depth * 0.5), '#fff1d2', 'glow');
    this.box(w, 0.62, 0.14, 0, h - 0.31, 0.04, hue, 'polished').sign(name, Math.min(w * 0.72, 2.6), 0.5, 0, h - 0.31, 0.115);
    // Shelving, a display table and dressed mannequins inside.
    for (let r = 0; r < 4; r++) {
      this.box(w - 0.8, 0.035, 0.34, 0, 0.55 + r * 0.5, -depth + 0.22, '#8b6a4a', 'polished');
      for (let i = 0; i < Math.floor(w * 3); i++) if ((i * 7 + r * 5 + seed) % 6) this.box(0.2, 0.12 + ((i + r * 3 + seed) % 4) * 0.055, 0.2, -w / 2 + 0.62 + i * 0.31, 0.65 + r * 0.5 + ((i + r * 3 + seed) % 4) * 0.027, -depth + 0.24, goods[(i + r + seed) % goods.length]);
    }
    for (const x of [-w * 0.3, w * 0.3]) {
      const cloth = goods[(seed + (x > 0 ? 3 : 1)) % goods.length];
      this.mannequin(cloth, x, -0.5);
    }
    for (const s of [-1, 1]) {
      const pane = w / 2 - 0.95;
      this.box(pane, h - 0.7, 0.03, s * (0.7 + pane / 2), (h - 0.62) / 2, 0, '#bfe0ea', 'glass').box(0.06, h - 0.62, 0.08, s * 0.7, (h - 0.62) / 2, 0, '#2c3238', 'metal').box(pane, 0.14, 0.1, s * (0.7 + pane / 2), 0.07, 0, '#2c3238', 'metal');
    }
    return this;
  }

  loungeGroup(color: string, rugField: string, x: number, y: number, z: number, yaw: number): this {
    const spot = (dx: number, dz: number, turn: number) => this.at(x + Math.cos(yaw) * dx + Math.sin(yaw) * dz, y, z - Math.sin(yaw) * dx + Math.cos(yaw) * dz, yaw + turn);
    spot(0, 0, 0).rug(4.6, 3.6, rugField, '#d9c7a3');
    spot(0, -1.35, 0).sofa(3, color);
    spot(-1.75, 0.55, Math.PI / 2 - 0.25).sofa(1, '#7c8a86');
    spot(1.75, 0.55, -Math.PI / 2 + 0.25).sofa(1, '#7c8a86');
    spot(0, 0.25, 0).table(1.25, 0.7, 0.42, '#7a5234');
    spot(0, 0.25, 0).turned([[0, 0], [0.07, 0], [0.1, 0.1], [0.045, 0.22], [0.06, 0.27]], 0.3, 0.42, 0, '#e6e0d4', 'polished', 14).box(0.28, 0.03, 0.2, -0.3, 0.435, 0.05, '#46647e').box(0.24, 0.025, 0.18, -0.29, 0.463, 0.05, '#c9b28c');
    return spot(-1.95, -1.35, 0).floorLamp();
  }
}

export interface Hall {
  W: number; D: number; floorHeight: number; floors: number;
  /** Middle and width of the hall without its stair bay. */
  centerX: number; spanX: number;
  /** Open well through the upper floors; zero when there is none. */
  wellX: number; wellZ: number;
  floorY: readonly number[];
}

/** Plaster coffers, a lay-in tile grid, or bare joists with a duct and spotlights. */
export type Ceiling = 'coffer' | 'tile' | 'loft';
export interface HallStyle { wall: string; trim: string; column: string; light: string; metal: string }

/** Columns, cornices, coffered ceilings with lamps, skirtings, floor borders and well balustrades. */
export function dressHall(f: Furnisher, hall: Hall, style: HallStyle, options: { roofLight?: boolean; columns?: boolean; ceiling?: Ceiling }): void {
  const { roofLight = false, columns = true, ceiling: made = 'coffer' } = options;
  const { W, D, floorHeight, floors, centerX, spanX, wellX, wellZ } = hall;
  const top = floorHeight * floors;
  const open = wellX > 0 && floors > 1;
  const edgeX = open ? wellX / 2 + 0.5 : Math.min(spanX * 0.3, 8), reachZ = open ? wellZ / 2 + 0.5 : D * 0.3;
  const bays = Math.max(2, Math.round((reachZ * 2) / 6.5));
  if (columns) for (const side of [-1, 1]) for (let i = 0; i <= bays; i++) f.at(centerX + side * edgeX, 0, -reachZ + (i / bays) * reachZ * 2).column(open ? top : floorHeight, open ? 0.34 : Math.min(0.42, 0.2 + floorHeight * 0.03), style.column, style.trim);

  for (let fl = 0; fl < floors; fl++) {
    const y = hall.floorY[fl], ceiling = (fl + 1) * floorHeight - (fl === floors - 1 ? 0 : 0.12), last = fl === floors - 1;
    f.at(0, 0, 0);
    for (const [w, d, x, z] of [[W, 0.1, 0, -D / 2 + 0.24], [W, 0.1, 0, D / 2 - 0.24], [0.1, D, -W / 2 + 0.24, 0], [0.1, D, W / 2 - 0.24, 0]] as const) {
      f.box(w, 0.2, d, x, y + 0.1, z, style.trim, 'polished').box(w, 0.16, d + 0.08, x, ceiling - 0.1, z, style.trim).box(w, 0.1, d + 0.2, x, ceiling - 0.04, z, style.trim);
    }
    // Ceiling grid with recessed lamps. The well itself stays clear.
    const cells = Math.max(3, Math.round(spanX / 5)), rows = Math.max(3, Math.round(D / 5)), cw = spanX / cells, cd = D / rows;
    const inWell = (x: number, z: number) => open && !last && Math.abs(x - centerX) < wellX / 2 + 0.1 && Math.abs(z) < wellZ / 2 + 0.1;
    const skylit = (x: number, z: number) => roofLight && last && Math.abs(x - centerX) < wellX / 2 + 0.1 && Math.abs(z) < wellZ / 2 + 0.1;
    if (made === 'loft') {
      for (let i = 0, n = Math.round(D / 1.6); i < n; i++) f.at(centerX, ceiling, -D / 2 + ((i + 0.5) / n) * D).box(spanX, 0.26, 0.12, 0, -0.13, 0, style.column);
      const duct = centerX - spanX * 0.3;
      f.at(duct, ceiling - 0.62, 0).add(new THREE.CylinderGeometry(0.24, 0.24, D - 0.8, 16, 1, true).rotateX(Math.PI / 2), '#c3c9cd', 'metal');
      for (let i = 0, n = Math.round(D / 2.4); i < n; i++) f.at(duct, ceiling - 0.62, -D / 2 + 1 + (i / n) * (D - 1)).add(new THREE.TorusGeometry(0.25, 0.018, 6, 18), '#9ba3a8', 'metal').box(0.02, 0.4, 0.02, 0, 0.42, 0, '#4a4f54', 'metal').box(0.3, 0.05, 0.2, 0.1, -0.235, 0.7, '#8b9398', 'metal');
      for (let i = 0; i < cells; i++) {
        f.at(centerX - spanX / 2 + (i + 0.5) * cw, ceiling - 0.32, 0).box(0.04, 0.03, D - 1.6, 0, 0, 0, '#25282b', 'metal');
        for (let k = 0; k < rows; k++) f.at(centerX - spanX / 2 + (i + 0.5) * cw, ceiling - 0.42, -D / 2 + (k + 0.5) * cd).add(new THREE.CylinderGeometry(0.045, 0.07, 0.17, 12).rotateX(k % 2 ? 0.45 : -0.45), '#25282b', 'metal').add(new THREE.CircleGeometry(0.06, 12).rotateX(Math.PI / 2 + (k % 2 ? 0.45 : -0.45)).translate(0, -0.08, k % 2 ? -0.038 : 0.038), style.light, 'glow');
      }
    } else if (made === 'tile') {
      const tx = Math.round(spanX / 1.2), tz = Math.round(D / 1.2);
      f.at(centerX, ceiling - 0.05, 0).box(spanX, 0.02, D, 0, 0, 0, '#eceeed');
      for (let i = 1; i < tx; i++) f.box(0.03, 0.012, D, -spanX / 2 + (i / tx) * spanX, -0.012, 0, '#c9cdcf');
      for (let k = 1; k < tz; k++) f.box(spanX, 0.012, 0.03, 0, -0.012, -D / 2 + (k / tz) * D, '#c9cdcf');
      for (let i = 1; i < tx - 1; i++) for (let k = 1; k < tz - 1; k++) {
        const x = -spanX / 2 + ((i + 0.5) / tx) * spanX, z = -D / 2 + ((k + 0.5) / tz) * D;
        if (i % 3 === 1 && k % 3 === 1) f.box(1.08, 0.012, 1.08, x, -0.014, z, style.light, 'glow');
        else if ((i * 5 + k * 3) % 23 === 0) for (let v = 0; v < 4; v++) f.box(0.9 - v * 0.2, 0.012, 0.9 - v * 0.2, x, -0.014 - v * 0.004, z, v % 2 ? '#8e9598' : '#dfe3e4');
      }
    } else for (let i = 0; i < cells; i++) for (let k = 0; k < rows; k++) {
      const x = centerX - spanX / 2 + (i + 0.5) * cw, z = -D / 2 + (k + 0.5) * cd;
      if (inWell(x, z) || skylit(x, z)) continue;
      f.at(x, ceiling, z);
      for (const s of [-1, 1]) f.box(0.16, 0.2, cd, (s * cw) / 2, -0.1, 0, style.wall).box(cw, 0.2, 0.16, 0, -0.1, (s * cd) / 2, style.wall);
      for (const s of [-1, 1]) f.box(0.05, 0.06, cd - 0.5, s * (cw / 2 - 0.2), -0.03, 0, style.trim).box(cw - 0.5, 0.06, 0.05, 0, -0.03, s * (cd / 2 - 0.2), style.trim);
      f.box(cw * 0.42, 0.03, cd * 0.42, 0, -0.05, 0, style.light, 'glow').box(cw * 0.42 + 0.1, 0.05, cd * 0.42 + 0.1, 0, -0.024, 0, style.metal, 'metal');
    }
    // Contrasting stone border set into the floor.
    f.at(centerX, y, 0);
    for (const s of [-1, 1]) f.box(spanX - 2.6, 0.012, 0.22, 0, 0.007, s * (D / 2 - 1.4), style.metal, 'polished').box(0.22, 0.012, D - 2.6, s * (spanX / 2 - 1.4), 0.007, 0, style.metal, 'polished');
    if (open && fl > 0) {
      for (const s of [-1, 1]) {
        f.box(wellX, 1, 0.025, 0, 0.6, (s * wellZ) / 2, '#cfe6ee', 'glass').box(0.025, 1, wellZ, (s * wellX) / 2, 0.6, 0, '#cfe6ee', 'glass');
        f.box(wellX + 0.1, 0.05, 0.08, 0, 1.12, (s * wellZ) / 2, style.metal, 'metal').box(0.08, 0.05, wellZ, (s * wellX) / 2, 1.12, 0, style.metal, 'metal');
        f.box(wellX + 0.2, 0.5, 0.14, 0, -0.14, s * (wellZ / 2 - 0.02), style.trim).box(0.14, 0.5, wellZ + 0.2, s * (wellX / 2 - 0.02), -0.14, 0, style.trim);
        f.box(wellX, 0.05, 0.03, 0, -0.3, s * (wellZ / 2 - 0.1), style.light, 'glow').box(0.03, 0.05, wellZ, s * (wellX / 2 - 0.1), -0.3, 0, style.light, 'glow');
      }
      for (let x = -wellX / 2; x <= wellX / 2 + 0.01; x += wellX / 8) for (const s of [-1, 1]) f.box(0.05, 1.1, 0.05, x, 0.57, (s * wellZ) / 2, style.metal, 'metal');
      for (let z = -wellZ / 2; z <= wellZ / 2 + 0.01; z += wellZ / 8) for (const s of [-1, 1]) f.box(0.05, 1.1, 0.05, (s * wellX) / 2, 0.57, z, style.metal, 'metal');
    }
  }
  if (roofLight) {
    f.at(centerX, top, 0).box(wellX, 0.02, wellZ, 0, -0.02, 0, '#cfe8fb', 'glow');
    for (let i = 0; i <= 8; i++) f.box(0.09, 0.22, wellZ, -wellX / 2 + (i / 8) * wellX, -0.12, 0, '#e9edf0', 'metal').box(wellX, 0.18, 0.08, 0, -0.1, -wellZ / 2 + (i / 8) * wellZ, '#e9edf0', 'metal');
  }
}

export type PublicVenue = 'hotel' | 'bank' | 'hospital' | 'school' | 'office' | 'mall' | 'supermarket' | 'airport';
export interface Occupant { x: number; y: number; z: number; yaw: number; seated: boolean; role: 'talk' | 'read' | 'type' | 'serve' | 'wave'; shirt?: string }

/** Furnishes every floor of a public building and says who belongs where in it. */
export function furnishVenue(f: Furnisher, venue: PublicVenue, hall: Hall, seed: number): Occupant[] {
  const { D, floors, centerX: cx, spanX, wellX, wellZ, floorY } = hall;
  const people: Occupant[] = [], back = -D / 2, side = spanX / 2;
  const person = (x: number, y: number, z: number, yaw: number, role: Occupant['role'], seated = false, shirt?: string) => people.push({ x, y, z, yaw, role, seated, shirt });
  const corners = (y: number, inset: number, height: number) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.at(cx + sx * (side - inset), y, sz * (D / 2 - inset)).plant(height, seed + sx * 3 + sz * 7 + y); };
  const walkX = open(hall) ? (wellX / 2 + side) / 2 + 0.4 : side * 0.6;

  if (venue === 'hotel') {
    f.at(cx, 0, back + 3.4).reception(7.5, '#5b3b26', '#e8ddc8');
    f.at(cx, 0, back + 0.42).box(9, 3.4, 0.1, 0, 1.9, 0, '#4a2f1e', 'polished').sign('RECEPTION', 3, 0.75, 0, 2.9, 0.08);
    for (let i = 0; i < 28; i++) f.box(0.5, 0.3, 0.06, (i % 14) * 0.6 - 3.9, 1.35 + Math.floor(i / 14) * 0.42, 0.06, i % 5 ? '#6d4a31' : '#d8b26a', 'polished');
    for (const x of [-2.4, 2.4]) person(cx + x, 0, back + 2.5, 0, 'talk', false, '#3b2a3f');
    for (const sx of [-1, 1]) for (const z of [-D * 0.14, D * 0.2]) f.loungeGroup(sx > 0 ? '#3f6470' : '#8a4b3c', sx > 0 ? '#29424d' : '#6d2f2a', cx + sx * walkX, 0, z, (-sx * Math.PI) / 2);
    person(cx - walkX - 1.25, 0, -D * 0.14 + 0.1, Math.PI / 2, 'read', true);
    person(cx + walkX + 1.25, 0, D * 0.2, -Math.PI / 2, 'talk', true);
    // Round table with flowers under the chandelier.
    f.at(cx, 0, 0).add(new THREE.CylinderGeometry(2.9, 2.9, 0.02, 48).translate(0, 0.011, 0), '#7c2f35', 'fabric').add(new THREE.CylinderGeometry(2.6, 2.6, 0.022, 48).translate(0, 0.013, 0), '#c9a86a', 'fabric').add(new THREE.CylinderGeometry(2.45, 2.45, 0.024, 48).translate(0, 0.015, 0), '#7c2f35', 'fabric');
    f.turned([[0.55, 0], [0.5, 0.06], [0.12, 0.2], [0.1, 0.5], [0.2, 0.68], [0.85, 0.72], [0.87, 0.76], [0, 0.77]], 0, 0, 0, '#6b452b', 'polished', 32).turned([[0, 0.77], [0.16, 0.78], [0.24, 1], [0.13, 1.2], [0.17, 1.27]], 0, 0, 0, '#e9eef0', 'polished', 20);
    for (let i = 0; i < 34; i++) {
      const a = i * 2.4, r = Math.sqrt(i / 34) * 0.52, y = 1.75 - r * 0.75;
      f.add(new THREE.SphereGeometry(0.085, 8, 6).scale(1, 0.75, 1).translate(Math.cos(a) * r, y, Math.sin(a) * r), ['#f6d5dd', '#ffffff', '#e58ea3', '#fbe7b2', '#69904f'][i % 5]);
    }
    f.at(cx, floors * hall.floorHeight - 0.2, 0).chandelier(1.9, Math.max(1.5, (floors - 1) * hall.floorHeight - 0.4));
    for (let fl = 1; fl < floors; fl++) {
      for (let i = 0; i < 6; i++) f.at(cx - side + 3 + (i * (spanX - 6)) / 5, floorY[fl], back + 0.3).doorway('#6e4a30', '#d8b26a');
      f.at(cx, floorY[fl], back + 2.4).box(spanX - 4, 0.018, 1.8, 0, 0.01, 0, '#7c2f35', 'fabric').box(spanX - 4, 0.02, 0.08, 0, 0.012, -0.75, '#c9a86a', 'fabric').box(spanX - 4, 0.02, 0.08, 0, 0.012, 0.75, '#c9a86a', 'fabric');
      f.loungeGroup('#56704f', '#32452f', cx + walkX * (fl % 2 ? -1 : 1), floorY[fl], D * 0.24, fl % 2 ? Math.PI / 2 : -Math.PI / 2);
    }
    corners(0, 1.7, 2.5);
  } else if (venue === 'bank') {
    const tellers = Math.floor((spanX - 6) / 2.3);
    for (let i = 0; i < tellers; i++) {
      const x = cx + (i - (tellers - 1) / 2) * 2.3;
      f.at(x, 0, back + 4.4).box(2.3, 1.06, 0.7, 0, 0.53, 0, '#7a5a3c', 'polished').soft(1.8, 0.6, 0.04, 0, 0.55, 0.36, '#8f6b48', 'polished', 0.02).box(2.36, 0.07, 0.95, 0, 1.09, 0.05, '#e7e2d6', 'polished').box(2, 1.05, 0.03, 0, 1.75, 0.1, '#cfe6ee', 'glass').box(0.07, 1.2, 0.09, -1.12, 1.7, 0.1, '#c79a4b', 'metal').box(2.3, 0.08, 0.12, 0, 2.31, 0.1, '#c79a4b', 'metal').sign('CASHIER', 1.1, 0.27, 0, 2.52, 0.13);
      f.box(0.44, 0.3, 0.03, -0.5, 1.32, -0.25, '#171b20', 'polished').box(0.4, 0.26, 0.004, -0.5, 1.32, -0.268, '#9fc6ea', 'glow');
      if (i % 2 === 0) person(x, 0, back + 3.6, 0, 'serve', false, '#24405e');
    }
    // Vault door, bolts and all.
    f.at(cx, 0, back + 0.3).add(new THREE.CylinderGeometry(1.75, 1.75, 0.3, 48).rotateX(Math.PI / 2).translate(0, 2, 0.12), '#8d979f', 'metal').add(new THREE.TorusGeometry(1.75, 0.16, 12, 56).translate(0, 2, 0.26), '#c5ccd2', 'metal').add(new THREE.CylinderGeometry(1.25, 1.35, 0.14, 48).rotateX(Math.PI / 2).translate(0, 2, 0.32), '#b3bcc3', 'metal').add(new THREE.TorusGeometry(0.5, 0.045, 8, 32).translate(0, 2, 0.6), '#d8a63a', 'metal');
    for (let i = 0; i < 20; i++) f.add(new THREE.SphereGeometry(0.06, 8, 6).translate(Math.cos((i / 20) * 6.283) * 1.52, 2 + Math.sin((i / 20) * 6.283) * 1.52, 0.29), '#e3e8ec', 'metal');
    for (let i = 0; i < 5; i++) f.add(new THREE.BoxGeometry(0.05, 1, 0.05).rotateZ((i / 5) * Math.PI).translate(0, 2, 0.6), '#d8a63a', 'metal');
    // Rope queue.
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      f.at(cx - 3 + i * 2, 0, back + 7.4 + row * 1.5).turned([[0, 0], [0.17, 0], [0.17, 0.03], [0.03, 0.06], [0.025, 0.9], [0.05, 0.93], [0.05, 0.98], [0, 1.02]], 0, 0, 0, '#d8a63a', 'metal', 14);
      if (i < 3) f.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.88, 0), new THREE.Vector3(1, 0.62, 0), new THREE.Vector3(2, 0.88, 0)]), 10, 0.025, 6), '#7f1d2b', 'fabric');
    }
    for (const s of [-1, 1]) for (const z of [-0.5, 5]) {
      const x = cx + s * (side - 3);
      f.at(x, 0, z, (-s * Math.PI) / 2).rug(3.6, 3, '#2e4156', '#c9b48a').desk('#6d4a31');
      f.at(x + s * 0.95, 0, z, (-s * Math.PI) / 2).officeChair('#2f3a45');
      f.at(x - s * 1.05, 0, z, (s * Math.PI) / 2).chair('#8a4b3c');
      if (z < 0) person(x + s * 0.9, 0, z, (-s * Math.PI) / 2, 'type', true, '#33475b');
    }
    f.at(cx, hall.floorHeight - 0.2, 2).chandelier(1.7, Math.max(1, hall.floorHeight - 5.2));
    corners(0, 1.6, 2.4);
  } else if (venue === 'hospital') {
    f.at(cx, 0, back + 3.4).reception(7, '#e8eef0', '#4d9aa8').sign('PATIENT RECEPTION', 2.6, 0.65, 0, 2.9, -2.8);
    person(cx - 1.4, 0, back + 2.5, 0, 'talk', false, '#2f8f98');
    person(cx + 1.6, 0, back + 2.5, 0, 'type', false, '#2f8f98');
    for (let row = 0; row < 3; row++) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) f.at(cx + s * (1.1 + i * 0.62), 0, -1 + row * 2, Math.PI).chair('#4d9aa8', '#aeb8c0');
    person(cx + 1.72, 0, -1, Math.PI, 'read', true);
    person(cx - 2.34, 0, 1, Math.PI, 'talk', true);
    for (let fl = 0; fl < floors; fl++) for (const s of [-1, 1]) {
      const count = Math.floor((D - 9) / 3.1);
      for (let i = 0; i < count; i++) {
        const z = back + 6.4 + i * 3.1, x = cx + s * (side - 1.7);
        if (hall.W / 2 - Math.abs(x) > 4.8 && Math.abs(z) < 4.5) continue;
        f.at(x, floorY[fl], z, (-s * Math.PI) / 2).bed();
        f.at(x - s * 0.1, floorY[fl], z + 1.55, 0).curtain(2.9, 1.9, i % 2 ? '#a9d3cf' : '#cfe3ea');
        f.at(x + s * 1.2, floorY[fl], z, (-s * Math.PI) / 2).box(0.9, 0.12, 0.05, 0, 1.7, 0, '#fff4d8', 'glow').box(1.4, 0.24, 0.05, 0, 1.4, -0.02, '#dfe5ea');
      }
      if (fl) person(cx + s * walkX, floorY[fl], s * 2, (s * Math.PI) / 2, 'talk', false, s > 0 ? '#f4f7f8' : '#2f8f98');
    }
    corners(0, 1.4, 2);
  } else if (venue === 'school') {
    for (let fl = 0; fl < floors; fl++) {
      const y = floorY[fl];
      f.at(cx, y, back + 0.36).box(7.2, 1.7, 0.05, 0, 1.75, 0, '#1f4636').box(7.4, 0.08, 0.12, 0, 2.64, 0.02, '#8a623e', 'polished').box(7.4, 0.08, 0.18, 0, 0.87, 0.04, '#8a623e', 'polished');
      for (const s of [-1, 1]) f.box(0.08, 1.85, 0.12, s * 3.66, 1.76, 0.02, '#8a623e', 'polished');
      for (let i = 0; i < 26; i++) f.box(0.1 + ((i * 7) % 5) * 0.05, 0.025, 0.01, -3 + (i % 9) * 0.42, 2.35 - Math.floor(i / 9) * 0.22, 0.032, '#e7eee6');
      f.add(new THREE.TorusGeometry(0.4, 0.012, 4, 30).translate(2.3, 1.75, 0.034), '#f4e2a0').add(new THREE.CircleGeometry(0.42, 3).translate(2.3, 1.72, 0.03), '#2b5a47');
      f.at(cx - 2.2, y, back + 2.4, Math.PI).desk('#8a623e');
      f.at(cx + 3.4, y, back + 1.5).turned([[0, 0], [0.2, 0], [0.2, 0.04], [0.03, 0.1], [0.03, 0.75]], 0, 0, 0, '#6d4a31', 'polished', 16).add(new THREE.SphereGeometry(0.26, 20, 14).translate(0, 1.02, 0), '#3f7fb0', 'polished').add(new THREE.SphereGeometry(0.262, 10, 7, 0.4, 1.7, 0.7, 1.1).translate(0, 1.02, 0), '#6b9a52', 'polished');
      person(cx + 0.8, y, back + 1.7, 0, 'talk', false, '#35597e');
      const wide = open(hall) && fl > 0, columns = wide ? 2 : 6, rows = Math.floor((wide ? D / 2 - wellZ / 2 - 5 : D * 0.5) / 1.9);
      for (let r = 0; r < Math.max(1, rows); r++) for (let c = 0; c < (wide ? 6 : columns); c++) {
        const x = cx + (c - 2.5) * 1.9 + (c > 2 ? 0.7 : -0.7), z = back + 5 + r * 1.9;
        f.at(x, y, z).table(1.15, 0.58, 0.72, '#c39a68').box(0.2, 0.012, 0.28, -0.2, 0.735, 0, '#f7f5ee').box(0.24, 0.03, 0.18, 0.28, 0.74, 0.04, ['#b8433a', '#2f6a9a', '#d8a63a', '#4b8a5b'][(r * 3 + c) % 4]);
        f.at(x, y, z + 0.62, Math.PI).chair(['#c2553c', '#2f6a9a', '#4b8a5b'][(r + c) % 3], '#7f8891');
        if ((r * 5 + c * 3 + seed) % 4 === 0) person(x, y, z + 0.6, Math.PI, 'read', true);
      }
      for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
        const z = D / 2 - 2.6 - i * 0.95;
        if (z < 4.3) break;
        if (s > 0) f.at(cx + side - 0.55, y, z, -Math.PI / 2).box(0.9, 1.85, 0.42, 0, 0.93, 0, ['#c9803f', '#3b7a8c'][i % 2]).box(0.82, 1.75, 0.02, 0, 0.93, 0.22, ['#d9924e', '#4a8d9f'][i % 2], 'polished').box(0.4, 0.015, 0.01, 0, 1.6, 0.235, '#29333b').box(0.4, 0.015, 0.01, 0, 1.54, 0.235, '#29333b').box(0.03, 0.16, 0.04, 0.32, 1, 0.24, '#d7dde1', 'metal');
        else if (i % 2 === 0) f.at(cx - side + 0.55, y, z, Math.PI / 2).shelves(1.8, 1.9, ['#b8433a', '#2f6a9a', '#d8a63a', '#4b8a5b', '#7b5ea0', '#e9e1d0'], seed + i);
      }
    }
    corners(0, 1.3, 1.6);
  } else if (venue === 'office') {
    f.at(cx, 0, D / 2 - 8).reception(5, '#e3e7ea', '#3c556b');
    person(cx, 0, D / 2 - 8.9, 0, 'talk', false, '#33475b');
    for (let fl = 0; fl < floors; fl++) {
      const y = floorY[fl], clear = open(hall) && fl > 0;
      const cols = Math.floor((spanX - 4) / 3.7), rows = Math.floor((D - 13) / 3.6);
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
        const x = cx + (c - (cols - 1) / 2) * 3.7, z = back + 6.6 + r * 3.6;
        if (clear && Math.abs(x - cx) < wellX / 2 + 1.4 && Math.abs(z) < wellZ / 2 + 1.7) continue;
        if (!clear && open(hall) && Math.abs(Math.abs(x - cx) - wellX / 2 - 0.5) < 1.3 && Math.abs(z) < wellZ / 2 + 1.5) continue;
        for (const s of [-1, 1]) {
          f.at(x, y, z + s * 0.42, s > 0 ? Math.PI : 0).desk('#d9c3a0');
          f.at(x, y, z + s * 1.22, s > 0 ? Math.PI : 0).officeChair(['#2f3a45', '#46647e', '#5f7466'][(c + r) % 3]);
          if ((c * 5 + r * 3 + fl + (s > 0 ? 2 : 0) + seed) % 9 === 0) person(x, y, z + s * 1.18, s > 0 ? Math.PI : 0, 'type', true);
        }
        f.at(x, y, z).box(1.6, 0.5, 0.05, 0, 1, 0, '#8fa3ad', 'fabric');
      }
      // Glazed meeting room along the back wall.
      f.at(cx, y, back + 2.6).rug(6.4, 3.2, '#3f5160', '#8fa3ad').table(4.2, 1.3, 0.74, '#7a5a40').box(9, 2.7, 0.03, 0, 1.35, 1.95, '#cfe6ee', 'glass').box(9, 0.07, 0.07, 0, 2.7, 1.95, '#2c3238', 'metal').box(2.4, 1.35, 0.06, 0, 1.75, -2.2, '#15191e', 'polished').box(2.28, 1.23, 0.01, 0, 1.75, -2.165, '#2b5377', 'glow');
      for (let i = 0; i < 6; i++) f.box(0.2, 0.16 + ((i * 5) % 4) * 0.16, 0.01, -0.8 + i * 0.3, 1.32 + (0.16 + ((i * 5) % 4) * 0.16) / 2, -2.155, i % 2 ? '#ffd27a' : '#8fd0f5', 'glow');
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) f.at(cx - 1.65 + i * 1.1, y, back + 2.6 + s * 1, s > 0 ? Math.PI : 0).officeChair('#30363c');
      for (const s of [-1, 1]) f.at(cx + s * (side - 1.2), y, D / 2 - 1.6).plant(1.9, seed + fl * 5 + s).at(cx + s * 5.6, y, back + 1.2).plant(1.6, seed + fl + s * 2, '#3c4650');
    }
  } else if (venue === 'supermarket') {
    const packs = ['#c8372d', '#e8a52b', '#2f6fb0', '#3f9254', '#efe9dc', '#7d4a9c', '#e2703a', '#8fc3d8'];
    // Double-sided aisles, stocked by hand-sized packets.
    const aisles = Math.floor((spanX - 6) / 3.3), run = D - 15;
    for (let a = 0; a < aisles; a++) {
      f.at(cx + (a - (aisles - 1) / 2) * 3.3, 0, back + 4.5 + run / 2);
      f.aisle(run, a, ['#b93228', '#2d6a4d', '#2c5b8c', '#c27a1e'][a % 4]);
    }
    // Fridges along the back, produce stands by the door, then the tills.
    for (let i = 0; i < Math.floor((spanX - 2) / 1.7); i++) {
      f.at(cx - side + 1.9 + i * 1.7, 0, back + 0.75).fridge(packs, i);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      f.at(cx + s * (side - 3.4), 0, D / 2 - 9.4 + i * 3.4).produce(i * 3 + (s > 0 ? 2 : 0));
    }
    f.at(cx, 0, back + 0.36).sign('FRESH PRODUCE', 3.4, 0.85, 0, 3.4, 0);
    for (let i = 0; i < 4; i++) {
      const x = cx + (i - 1.5) * 3.1;
      f.at(x, 0, D / 2 - 7.6).till('#b93228', i);
      if (i !== 2) person(x + 0.85, 0, D / 2 - 8.4, -Math.PI / 2, 'serve', false, '#b93228');
      if (i % 2) person(x - 0.75, 0, D / 2 - 7.2, Math.PI / 2, 'talk');
    }
    for (let a = 0; a < aisles - 1; a++) if (a % 2 === 0) person(cx + (a - (aisles - 2) / 2) * 3.3, 0, back + 6 + ((a * 5 + seed) % 7) * 1.4, a % 4 ? Math.PI / 2 : -Math.PI / 2, 'read');
  } else if (venue === 'airport') {
    // Departures board drawn as rows of lit characters.
    f.at(cx, 0, back + 1.2).box(15, 3.6, 0.3, 0, 6.6, 0, '#12161b', 'polished');
    for (let r = 0; r < 9; r++) for (let c = 0, x = -7; x < 6.8; c++) {
      const w = [0.9, 2.6, 1.1, 0.7, 1.6][c % 5];
      if (c > 4) break;
      for (let k = 0; k < Math.floor(w / 0.17); k++) f.box(0.11, 0.2, 0.01, x + k * 0.17, 8.05 - r * 0.36, 0.16, c === 4 ? ['#58d68d', '#f5b041', '#58d68d', '#ec7063'][r % 4] : r % 2 ? '#ffd56a' : '#fff1c4', 'glow');
      x += w + 1.4;
    }
    const desks = Math.floor((spanX - 6) / 4.2);
    for (let i = 0; i < desks; i++) {
      const x = cx + (i - (desks - 1) / 2) * 4.2;
      f.at(x, 0, back + 5).reception(2.7, '#e8ecef', '#2c5b8c').sign('CHECK-IN', 2, 0.5, 0, 3, -0.4).box(2.1, 0.6, 0.06, 0, 3, -0.45, '#2c3238').box(0.9, 0.24, 2.6, 1.95, 0.24, -0.6, '#4a5259', 'metal').box(0.76, 0.03, 2.5, 1.95, 0.37, -0.6, '#15181b');
      if (i % 2 === 0) person(x, 0, back + 4.2, 0, 'type', false, '#23405f');
      if (i % 3 === 0) {
        person(x + 0.3, 0, back + 6.3, Math.PI, 'talk');
        f.at(x + 1, 0, back + 6.4).soft(0.44, 0.66, 0.26, 0, 0.42, 0, ['#b93228', '#2f6fb0', '#3f9254'][i % 3], 'matte', 0.05).box(0.26, 0.34, 0.02, 0, 0.92, -0.08, '#8a959d', 'metal');
      }
    }
    // Lounge seating in back-to-back rows on both sides of the concourse.
    for (const s of [-1, 1]) for (let r = 0; r < 3; r++) for (const face of [-1, 1]) {
      const z = 1 + r * 5.2;
      if (z > D / 2 - 4) continue;
      f.at(cx + s * side * 0.56, 0, z + face * 0.32, face > 0 ? 0 : Math.PI);
      for (let i = 0; i < 9; i++) f.soft(0.56, 0.08, 0.5, (i - 4) * 0.66, 0.45, 0, '#33475b', 'fabric', 0.03).soft(0.56, 0.5, 0.06, (i - 4) * 0.66, 0.78, -0.25, '#33475b', 'fabric', 0.03, -0.16).box(0.05, 0.2, 0.44, (i - 4.5) * 0.66, 0.56, 0, '#aeb8c0', 'metal');
      f.box(6, 0.06, 0.08, 0, 0.36, 0, '#aeb8c0', 'metal');
      for (const x of [-2.4, 0, 2.4]) f.box(0.06, 0.34, 0.4, x, 0.17, 0, '#aeb8c0', 'metal');
      const seat = (r * 5 + (face > 0 ? 3 : 0) + (s > 0 ? 2 : 0)) % 9 - 4;
      person(cx + s * side * 0.56 + (face > 0 ? 1 : -1) * seat * 0.66, 0, z + face * 0.32, face > 0 ? 0 : Math.PI, face > 0 ? 'read' : 'talk', true);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) f.at(cx + s * 6, 0, 1 + i * 5.2).plant(2.6, seed + i + s);
    const shops = Math.floor((D - 12) / 6);
    for (const s of [-1, 1]) for (let i = 0; i < shops; i++) f.at(cx + s * (side - 2), 0, back + 10 + i * 6, (-s * Math.PI) / 2).shopfront(5.6, 4.4, INDOOR_NAMES[(i + (s > 0 ? 4 : 0) + seed) % 12], ['#25445c', '#6e2f3a', '#2f5d4a', '#8a5a2b'][(i + seed) % 4], seed + i);
    // Roof trusses.
    for (let z = back + 4; z < D / 2 - 2; z += 6) {
      const h = hall.floorHeight;
      f.at(cx, 0, z).box(spanX, 0.16, 0.16, 0, h - 1.7, 0, '#e9edf0', 'metal');
      for (let k = 0; k < Math.floor(spanX / 3); k++) for (const t of [-1, 1]) f.add(new THREE.BoxGeometry(0.09, 2, 0.09).rotateZ(t * 0.72).translate(-spanX / 2 + 1.5 + k * 3, h - 0.95, 0), '#e9edf0', 'metal');
    }
  } else {
    // Fountain court with ring benches and trees.
    f.at(cx, 0, 0).turned([[2.7, 0], [2.75, 0.12], [2.6, 0.2], [2.6, 0.5], [2.8, 0.55], [2.8, 0.64], [2.35, 0.64], [2.3, 0.4], [0, 0.4]], 0, 0, 0, '#e4ddd0', 'polished', 56).add(new THREE.CylinderGeometry(2.33, 2.33, 0.02, 48).translate(0, 0.54, 0), '#5fb6cc', 'polished');
    f.turned([[0.55, 0.4], [0.35, 0.6], [0.22, 1.1], [0.3, 1.3], [1.15, 1.5], [1.2, 1.58], [0.2, 1.52], [0.14, 2], [0.55, 2.16], [0.58, 2.22], [0, 2.2]], 0, 0, 0, '#e4ddd0', 'polished', 32);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(Math.cos(a) * 1.15, 1.56, Math.sin(a) * 1.15), new THREE.Vector3(Math.cos(a) * 1.6, 1.7, Math.sin(a) * 1.6), new THREE.Vector3(Math.cos(a) * 1.85, 0.55, Math.sin(a) * 1.85));
      f.add(new THREE.TubeGeometry(arc, 8, 0.022, 5), '#dff4fb', 'glass');
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      f.at(cx + Math.cos(a) * 4.3, 0, Math.sin(a) * 4.3, -a + Math.PI / 2).bench(2.2);
      f.at(cx + Math.cos(a) * 6, 0, Math.sin(a) * 6).plant(3.6, seed + i);
    }
    person(cx + Math.cos(Math.PI / 4) * 4.3, 0, Math.sin(Math.PI / 4) * 4.3, Math.PI / 4, 'read', true);
    const names = INDOOR_NAMES.slice(0, 12), hues = ['#25445c', '#6e2f3a', '#2f5d4a', '#4b3a66', '#8a5a2b', '#30363c'];
    let n = seed % 12;
    for (let fl = 0; fl < floors; fl++) {
      const y = floorY[fl], unit = 5.2, h = Math.min(hall.floorHeight - 0.35, 3.9), across = Math.floor((spanX - 5) / unit), along = Math.floor((D - 9) / unit);
      for (let i = 0; i < across; i++) f.at(cx + (i - (across - 1) / 2) * unit, y, back + 2.1).shopfront(unit - 0.3, h, names[n++ % 12], hues[n % 6], n);
      for (const s of [-1, 1]) for (let i = 0; i < along; i++) {
        const z = back + 6 + i * unit;
        const stairSide = Math.abs(cx) > 0.1 && Math.sign(cx) !== s;
        if (stairSide && Math.abs(z) < 7) continue;
        f.at(cx + s * (side - 2.1), y, z, (-s * Math.PI) / 2).shopfront(unit - 0.3, h, names[n++ % 12], hues[n % 6], n);
      }
      if (fl) for (const s of [-1, 1]) {
        person(cx + s * (wellX / 2 + 1.1), y, -3 + fl * 2, (-s * Math.PI) / 2, s > 0 ? 'talk' : 'read');
        f.at(cx + s * (wellX / 2 + 1.5), y, wellZ / 2 + 1.6).plant(1.8, seed + fl + s);
      }
    }
    person(cx - 4, 0, 5.5, 2, 'talk');
    person(cx - 3.2, 0, 6.1, -2, 'talk');
    person(cx + 7, 0, -4, 1, 'wave');
  }
  return people;
}

function open(hall: Hall): boolean {
  return hall.wellX > 0 && hall.floors > 1;
}

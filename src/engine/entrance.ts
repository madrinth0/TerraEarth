import * as THREE from 'three';
import { join } from './skin';

type Leaf = 'glazed' | 'panelled' | 'plank' | 'bronze';

const LOOKS: Record<Leaf, { surround: string; frame: string; leaf: string; glass: boolean }> = {
  glazed: { surround: '#8d8a84', frame: '#2a2825', leaf: '#2a2825', glass: true },
  panelled: { surround: '#c9c1b1', frame: '#e8e3d8', leaf: '#23382f', glass: false },
  plank: { surround: '#5b4430', frame: '#4a3524', leaf: '#6b4a30', glass: false },
  bronze: { surround: '#cfc4ad', frame: '#7c6a45', leaf: '#6a5433', glass: false },
};

const cache = new Map<Leaf, [solid: THREE.BufferGeometry, glass: THREE.BufferGeometry]>();
let solidMaterial: THREE.MeshStandardMaterial | null = null;
let glassMaterial: THREE.MeshStandardMaterial | null = null;

function build(leaf: Leaf): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const look = LOOKS[leaf], solids: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  const box = (into: THREE.BufferGeometry[], color: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const part = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(), c = new THREE.Color(color);
    // Everything darkens a little toward the ground and into the recess.
    const p = part.attributes.position, colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = 0.72 + 0.28 * Math.min(1, p.getY(i) / 1.2) - (p.getZ(i) < 0.1 ? 0.14 : 0);
      c.toArray(colors, i * 3);
      for (let j = 0; j < 3; j++) colors[i * 3 + j] *= k;
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    into.push(part);
  };
  const add = (color: string, ...at: [number, number, number, number, number, number]) => box(solids, color, ...at);
  // Surround standing 0.5 m proud of the wall, so the leaves sit back in a real reveal.
  for (const s of [-1, 1]) {
    add(look.surround, 0.42, 3.5, 0.62, s * 1.59, 1.75, 0.21);
    add(look.surround, 0.52, 0.42, 0.72, s * 1.59, 0.21, 0.23);
    add(look.surround, 0.5, 0.16, 0.7, s * 1.59, 3.3, 0.23);
    add(look.frame, 0.1, 3.16, 0.14, s * 1.33, 1.58, 0.06);
  }
  add(look.surround, 3.6, 0.5, 0.62, 0, 3.63, 0.21);
  add(look.surround, 3.86, 0.13, 0.86, 0, 3.94, 0.3);
  add(look.surround, 3.0, 0.14, 1.1, 0, 0.07, 0.45);
  add(look.frame, 2.6, 0.11, 0.14, 0, 2.44, 0.06);
  add(look.frame, 2.6, 0.08, 0.14, 0, 3.14, 0.06);
  box(glass, '#ffffff', 2.56, 0.62, 0.03, 0, 2.8, 0.03);
  for (const x of [-0.43, 0.43]) add(look.frame, 0.05, 0.62, 0.09, x, 2.8, 0.06);
  for (const s of [-1, 1]) {
    const x = s * 0.64;
    if (look.glass) {
      box(glass, '#ffffff', 1.1, 2.1, 0.03, x, 1.27, 0.03);
      for (const e of [-1, 1]) add(look.leaf, 0.09, 2.25, 0.08, x + e * 0.57, 1.27, 0.06);
      add(look.leaf, 1.22, 0.24, 0.08, x, 0.27, 0.06);
      add(look.leaf, 1.22, 0.1, 0.08, x, 2.34, 0.06);
      add('#b9b4aa', 0.035, 0.9, 0.05, x - s * 0.44, 1.25, 0.15);
      for (const y of [0.88, 1.62]) add('#b9b4aa', 0.035, 0.035, 0.08, x - s * 0.44, y, 0.11);
      continue;
    }
    add(look.leaf, 1.25, 2.25, 0.07, x, 1.27, 0.03);
    if (leaf === 'plank') {
      for (let i = 0; i < 5; i++) add(look.leaf, 0.222, 2.2, 0.035, x + (i - 2) * 0.244, 1.27, 0.08);
      for (const y of [0.6, 1.95]) add('#201d1a', 1.05, 0.1, 0.03, x + s * 0.06, y, 0.11);
    } else for (const [y, h] of [[0.62, 0.66], [1.42, 0.62], [2.08, 0.42]]) {
      // Raised fielded panels inside a sunk moulding.
      add(look.leaf, 0.92, h, 0.02, x, y, 0.075);
      add(look.leaf, 0.72, h - 0.18, 0.035, x, y, 0.095);
    }
    add('#a98a4a', 0.07, 0.07, 0.09, x - s * 0.5, 1.12, 0.13);
  }
  const out: [THREE.BufferGeometry, THREE.BufferGeometry] = [join(solids), join(glass)];
  return out;
}

/** Double door in its surround, foot on the ground, facing +z. About 4 m tall. */
export function buildEntrance(leaf: Leaf): THREE.Group {
  let parts = cache.get(leaf);
  if (!parts) cache.set(leaf, (parts = build(leaf)));
  solidMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
  // Dark glass with the lobby lamps faintly behind it.
  glassMaterial ??= new THREE.MeshStandardMaterial({ color: '#2b3438', emissive: '#ffcf94', emissiveIntensity: 0.12, roughness: 0.08, metalness: 0.4 });
  const group = new THREE.Group();
  const [body, panes] = [new THREE.Mesh(parts[0], solidMaterial), new THREE.Mesh(parts[1], glassMaterial)];
  body.castShadow = body.receiveShadow = true;
  group.add(body, panes);
  return group;
}

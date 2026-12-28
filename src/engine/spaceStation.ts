import * as THREE from 'three';
import { assemble } from './landmarkForms';

/** Things you can fly right up to in space: a truss-built station and a field of asteroids. */

const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Square lattice beam along X with diagonals on all four faces. */
function truss(length: number, side: number, bays: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [], h = side / 2, bay = length / bays;
  for (const y of [-h, h]) for (const z of [-h, h]) parts.push(bar(length, 0.34, 0.34, 0, y, z));
  for (let i = 0; i <= bays; i++) {
    const x = -length / 2 + i * bay;
    for (const s of [-h, h]) parts.push(bar(0.24, side, 0.24, x, 0, s), bar(0.24, 0.24, side, x, s, 0));
    if (i === bays) continue;
    const turn = Math.atan2(side, bay) * (i % 2 ? 1 : -1), run = Math.hypot(side, bay);
    for (const s of [-h, h]) {
      parts.push(new THREE.BoxGeometry(run, 0.16, 0.16).rotateZ(turn).translate(x + bay / 2, 0, s));
      parts.push(new THREE.BoxGeometry(run, 0.16, 0.16).rotateY(turn).translate(x + bay / 2, s, 0));
    }
  }
  return parts;
}

function panelTexture(paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  paint(canvas.getContext('2d')!, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

export interface SpaceProps { group: THREE.Group; dispose: () => void }

function disposer(group: THREE.Group, textures: THREE.Texture[]): () => void {
  return () => {
    textures.forEach((t) => t.dispose());
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      if (mesh.material) (mesh.material as THREE.Material).dispose();
    });
  };
}

/** Laid out like the real International Space Station, in metres: truss along X, modules along Z. */
export function createSpaceStation(): SpaceProps {
  const group = new THREE.Group();
  const cells = panelTexture((ctx, w, h) => {
    ctx.fillStyle = '#b98a45'; ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
      ctx.fillStyle = (x + y) % 2 ? '#1b1c30' : '#20223a';
      ctx.fillRect(x * 32 + 2, y * 32 + 2, 28, 28);
      ctx.fillStyle = 'rgba(200,190,170,0.35)';
      for (let k = 1; k < 4; k++) ctx.fillRect(x * 32 + 2, y * 32 + 2 + k * 7, 28, 0.8);
    }
  }, 256, 256);
  const skin = panelTexture((ctx, w, h) => {
    ctx.fillStyle = '#dcd9cf'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const shade = 200 + Math.random() * 40;
      ctx.fillStyle = `rgba(${shade},${shade - 3},${shade - 12},0.6)`;
      ctx.fillRect(Math.floor(Math.random() * 8) * 32, Math.floor(Math.random() * 8) * 32, 32 * (1 + Math.floor(Math.random() * 2)), 32);
    }
    ctx.strokeStyle = 'rgba(90,88,80,0.55)';
    for (let i = 0; i <= 8; i++) { ctx.strokeRect(i * 32, -2, 0.5, h + 4); ctx.strokeRect(-2, i * 32, w + 4, 0.5); }
    ctx.fillStyle = 'rgba(70,68,62,0.8)';
    for (let i = 0; i < 26; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 4 + Math.random() * 12, 2 + Math.random() * 4);
  }, 256, 256);
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material) => { const mesh = new THREE.Mesh(assemble(parts), material); group.add(mesh); return mesh; };

  // Eight paired solar wings: each is two blankets either side of a mast.
  const blankets: THREE.BufferGeometry[] = [], frames: THREE.BufferGeometry[] = [], radiators: THREE.BufferGeometry[] = [];
  for (const x of [-49, -33, 33, 49]) for (const s of [-1, 1]) {
    for (const off of [-2.9, 2.9]) {
      const sheet = new THREE.BoxGeometry(5.1, 0.07, 33).rotateZ(0.42);
      const uv = sheet.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * 10);
      blankets.push(sheet.translate(x + off * Math.cos(0.42), off * Math.sin(0.42), s * 22));
    }
    frames.push(new THREE.CylinderGeometry(0.3, 0.3, 37, 8).rotateX(Math.PI / 2).translate(x, 0, s * 20.5));
    for (const z of [5.4, 38.6]) frames.push(new THREE.BoxGeometry(11.6, 0.35, 0.5).rotateZ(0.42).translate(x, 0, s * z));
  }
  const cellMat = new THREE.MeshStandardMaterial({ map: cells, roughness: 0.32, metalness: 0.25 });
  add(blankets, cellMat);

  frames.push(...truss(108, 4.4, 22));
  for (const x of [-26, 26]) frames.push(new THREE.CylinderGeometry(2.7, 2.7, 1.4, 20).rotateZ(Math.PI / 2).translate(x, 0, 0));
  // The robot arm reaches out from the truss.
  frames.push(new THREE.CylinderGeometry(0.22, 0.22, 8.5, 8).rotateZ(0.7).translate(-6.5, 5.4, 1.5), new THREE.CylinderGeometry(0.2, 0.2, 8.5, 8).rotateZ(-0.5).translate(-11.2, 9.2, 1.5));
  add(frames, new THREE.MeshStandardMaterial({ color: '#a7a69e', roughness: 0.5, metalness: 0.35 }));

  for (const x of [-15, 15]) for (let k = 0; k < 3; k++) radiators.push(...Array.from({ length: 7 }, (_, i) => new THREE.BoxGeometry(3.2, 0.12, 3.1).rotateX(i % 2 ? 0.1 : -0.1).translate(x + (k - 1) * 3.6, -1.6, 5 + i * 3.05)));
  add(radiators, new THREE.MeshStandardMaterial({ color: '#e9e9e6', roughness: 0.45, metalness: 0 }));

  // Pressurised modules hang below the truss.
  const modules: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const can = (r: number, length: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z') => {
    const profile = [[0.55 * r, -length / 2], [r, -length / 2 + r * 0.42], [r, length / 2 - r * 0.42], [0.55 * r, length / 2]].map(([a, b]) => new THREE.Vector2(a, b));
    const body = new THREE.LatheGeometry(profile, 28), ring = [-1, 1].map((e) => new THREE.TorusGeometry(r * 0.6, 0.22, 8, 24).rotateX(Math.PI / 2).translate(0, (e * length) / 2, 0));
    for (const e of [-0.28, 0.02, 0.3]) ring.push(new THREE.TorusGeometry(r + 0.03, 0.07, 6, 28).rotateX(Math.PI / 2).translate(0, e * length, 0));
    for (const g of [body, ...ring]) {
      if (axis === 'x') g.rotateZ(Math.PI / 2);
      if (axis === 'z') g.rotateX(Math.PI / 2);
      g.translate(x, y, z);
    }
    modules.push(body); dark.push(...ring);
  };
  can(2.15, 9.2, 0, -5.4, 0, 'z');
  can(2.15, 8.5, 0, -5.4, 9.6, 'z');
  can(2.15, 6.6, 0, -5.4, -8.3, 'z');
  can(2.2, 11.2, 9.4, -5.4, -8.6, 'x');
  can(2.15, 6.9, -7.2, -5.4, -8.6, 'x');
  can(2.05, 12.6, 0, -5.4, 20.6, 'z');
  can(1.5, 13, 0, -5.4, 34, 'z');
  can(2.15, 6.6, -6.6, -5.4, 2.4, 'x');
  can(2.1, 4.6, 0, -9.4, 9.2, 'y');
  // Docked capsules.
  for (const [x, y, z, up] of [[0, -14.4, 9.2, 0], [0, -5.4, 44.4, 1]] as const) {
    const parts = [new THREE.CylinderGeometry(0.9, 1.9, 3, 24), new THREE.CylinderGeometry(1.9, 1.9, 2.6, 24).translate(0, -2.8, 0)];
    parts.forEach((g) => modules.push((up ? g.rotateX(-Math.PI / 2) : g).translate(x, y, z)));
  }
  // Cupola: seven panes looking down at the Earth.
  dark.push(new THREE.CylinderGeometry(1.5, 0.95, 1.1, 6).translate(-6.6, -8, 2.4));
  glow.push(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 18).translate(-6.6, -8.58, 2.4));
  for (let i = 0; i < 6; i++) glow.push(new THREE.PlaneGeometry(0.75, 0.6).rotateX(Math.PI - 0.45).translate(0, -8.02, 1.13).rotateY((i / 6) * Math.PI * 2 + Math.PI / 6).translate(-6.6, 0, 2.4));
  for (const [x, z] of [[2.1, 9], [2.1, 11], [-2.1, 9], [2.05, 20], [2.05, 23], [-2.05, 21]] as const) glow.push(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 14).rotateZ(Math.PI / 2).translate(x * 1.01, -5.2, z));
  add(modules, new THREE.MeshStandardMaterial({ map: skin, roughness: 0.62, metalness: 0.05 }));
  add(dark, new THREE.MeshStandardMaterial({ color: '#6f6e69', roughness: 0.5, metalness: 0.3 }));
  add(glow, new THREE.MeshBasicMaterial({ color: '#ffe9bd' }));
  for (const [x, color] of [[-54.4, '#ff2b1c'], [54.4, '#22e05a']] as const) add([new THREE.SphereGeometry(0.35, 10, 8).translate(x, 0, 0)], new THREE.MeshBasicMaterial({ color }));
  group.rotation.set(0.12, 0.5, 0.05);
  return { group, dispose: disposer(group, [cells, skin]) };
}

/** Reach of the asteroid field around its centre. */
export const FIELD_RADIUS = 9000;

/** A cloud of rocks from boulders to small mountains. Mostly tiny, a few enormous, never evenly spaced. */
export function createAsteroidField(): SpaceProps & { update: (elapsed: number) => void } {
  const group = new THREE.Group();
  let seed = 77;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0xffffff; };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const sculpt = (kind: number, detail: number) => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const at = g.attributes.position, colors = new Float32Array(at.count * 3), p = new THREE.Vector3();
    const lumps = Array.from({ length: 5 }, () => new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize());
    const pits = Array.from({ length: 26 }, () => ({ at: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), r: 0.1 + rand() ** 2 * 0.42 }));
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i).normalize();
      let r = 0.8, shade = 1;
      lumps.forEach((l) => { r += 0.2 * Math.max(0, p.dot(l)) ** 2; });
      r += 0.05 * Math.sin(p.x * 7 + kind * 2) * Math.sin(p.y * 6 + 1) * Math.sin(p.z * 8);
      for (const pit of pits) {
        const d = p.distanceTo(pit.at) / pit.r;
        if (d < 1.5) { const bowl = d < 1 ? (d * d - 1) * 0.34 : 0, rim = Math.exp(-((d - 1) ** 2) * 30) * 0.09; r += (bowl + rim) * pit.r; shade += bowl * 0.7 + rim * 2; }
      }
      at.setXYZ(i, p.x * r * 1.25, p.y * r * 0.85, p.z * r);
      const tone = (0.13 + 0.03 * Math.sin(p.x * 23 + p.y * 17)) * shade;
      colors.set([tone * 1.08, tone, tone * 0.9], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Smooth normals need shared corners, and the icosahedron has none: take them from the bent sphere instead.
    smoothNormals(g);
    return g;
  };
  const shapes = [0, 1, 2].flatMap((kind) => [sculpt(kind, 2), sculpt(kind, 9)]);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3();
  shapes.forEach((shape, index) => {
    const large = index % 2 === 1, count = large ? 26 : 330;
    const rocks = new THREE.InstancedMesh(shape, material, count);
    for (let i = 0; i < count; i++) {
      const size = !large ? 2 + rand() ** 2 * 20 : i > 3 ? 25 + rand() * 60 : 110 + rand() * 220;
      do v.set(rand() * 2 - 1, (rand() * 2 - 1) * 0.35, rand() * 2 - 1); while (v.length() > 1);
      // Denser toward the middle, where visitors arrive.
      v.multiplyScalar(FIELD_RADIUS * (0.08 + rand() * 0.92));
      if (v.length() < size + 90) v.setLength(size + 90 + rand() * 400);
      q.set(rand() - 0.5, rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      rocks.setMatrixAt(i, m.compose(v, q, new THREE.Vector3(size, size * (0.7 + rand() * 0.4), size)));
    }
    group.add(rocks);
  });
  return { group, update: (elapsed) => { group.rotation.y = elapsed * 0.0004; }, dispose: () => { shapes.forEach((s) => s.dispose()); material.dispose(); } };
}

/** Averages face normals of coincident corners. */
function smoothNormals(g: THREE.BufferGeometry): void {
  g.computeVertexNormals();
  const at = g.attributes.position, normal = g.attributes.normal, sums = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(at.getX(i) * 4000)},${Math.round(at.getY(i) * 4000)},${Math.round(at.getZ(i) * 4000)}`;
  for (let i = 0; i < at.count; i++) {
    const k = key(i), sum = sums.get(k) ?? new THREE.Vector3();
    sum.x += normal.getX(i); sum.y += normal.getY(i); sum.z += normal.getZ(i);
    sums.set(k, sum);
  }
  sums.forEach((sum) => sum.normalize());
  for (let i = 0; i < at.count; i++) { const n = sums.get(key(i))!; normal.setXYZ(i, n.x, n.y, n.z); }
}

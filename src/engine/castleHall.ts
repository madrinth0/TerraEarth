import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Crowd, repeating, Slabs, venueHandle, type Wall } from './grandVenue';
import { PrintSheet } from './goods';
import { Furnisher } from './interiorKit';
import { addWayOut, type InteriorSceneHandle } from './interiors';
import { grade, letter, motif, panel, seeded, type Ctx, type Motif } from './signage';

/**
 * A storybook great hall: rib vaults over a blue-and-rose floor, stained glass that tells a tale, a
 * throne on a stepped dais, a feast laid ready, candles that hang in the air and dust that glitters.
 */
const W = 36, D = 58, SPRING = 7.2, AISLE = 9, BAYS = 6, BAY = 8, DAIS = -18, FRONT = D / 2, BACK = -D / 2;
const STONE = '#e9dfd2', TRIM = '#d8b36a', ROSE = '#b3436b', BLUE = '#3a4f9c';

/** The six windows each side, a story read down the hall. */
const TALES: Array<[title: string, ground: string, mark: Motif, tone: string]> = [
  ['The Lost Key', '#27408b', 'key', '#ffd66b'], ['The Kind Stag', '#2f6b4a', 'leaf', '#c9f29b'], ['The Winter Garden', '#8a2f5a', 'flower', '#ffc0d8'], ['The Glass Slipper', '#3d6fa8', 'drop', '#e6fbff'], ['The Midnight Bell', '#40307a', 'star', '#ffe48a'], ['Ever After', '#a63d3d', 'heart', '#ffdca8'],
  ['The Brave Baker', '#a8622a', 'bread', '#ffe9b8'], ['The Silver Fish', '#1f6f84', 'fish', '#d6fbff'], ['The Wishing Star', '#2a2f7c', 'star', '#fff3b0'], ['The Singing Harp', '#6b4aa0', 'note', '#f0d8ff'], ['The Clock Cat', '#b5802a', 'paw', '#fff0bf'], ['The Golden Book', '#2f5f4a', 'book', '#ffe08a'],
];

function lancet(ctx: Ctx, w: number, h: number, [title, ground, mark, tone]: (typeof TALES)[number], i: number): void {
  const rand = seeded(i * 97 + 3), lead = '#1c1826';
  ctx.fillStyle = '#1a1622'; ctx.fillRect(0, 0, w, h);
  const path = (m: number) => { ctx.beginPath(); ctx.moveTo(m, h - m); ctx.lineTo(m, h * 0.34); ctx.quadraticCurveTo(m + 4, h * 0.1, w / 2, m); ctx.quadraticCurveTo(w - m - 4, h * 0.1, w - m, h * 0.34); ctx.lineTo(w - m, h - m); ctx.closePath(); };
  ctx.save(); path(8); ctx.clip();
  ctx.fillStyle = grade(ctx, 0, 0, 0, h, tone, ground, ground); ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = lead; ctx.lineWidth = 2;
  // Quarries of coloured glass between leads.
  for (let y = -1; y < 30; y++) for (let x = -1; x < 9; x++) {
    const s = w / 7, cx = x * s + (y % 2) * s / 2, cy = y * s * 0.62;
    ctx.fillStyle = [ground, tone, '#ffffff', ground, ['#d84a6a', '#4aa0d8', '#e8b23c', '#58b27a'][(x + y + i + 8) % 4]][Math.floor(rand() * 5)];
    ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(cx, cy - s * 0.62); ctx.lineTo(cx + s / 2, cy); ctx.lineTo(cx, cy + s * 0.62); ctx.lineTo(cx - s / 2, cy); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
  }
  const medal = (y: number, r: number, fill: string | CanvasGradient) => {
    for (let k = 0; k < 12; k++) { ctx.fillStyle = k % 2 ? tone : ['#d84a6a', '#4aa0d8', '#58b27a'][i % 3]; ctx.beginPath(); ctx.arc(w / 2 + Math.cos(k * 0.5236) * r, y + Math.sin(k * 0.5236) * r, r * 0.24, 0, 7); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(w / 2, y, r, 0, 7); ctx.fill(); ctx.stroke();
  };
  medal(h * 0.36, w * 0.33, ground);
  motif(ctx, mark, w / 2, h * 0.36, w * 0.42, tone);
  medal(h * 0.68, w * 0.28, grade(ctx, 0, h * 0.58, 0, h * 0.78, '#ffd9a0', '#7fb6e0'));
  ctx.fillStyle = '#4f7f4a'; ctx.beginPath(); ctx.ellipse(w / 2, h * 0.77, w * 0.2, h * 0.02, 0, 0, 7); ctx.fill();
  for (const [x, y, a] of [[-26, 0.69, 12], [-7, 0.655, 14], [14, 0.69, 12]]) {
    ctx.fillStyle = '#fbeef4'; ctx.fillRect(w / 2 + x, h * y, a, h * 0.765 - h * y);
    ctx.fillStyle = BLUE; ctx.beginPath(); ctx.moveTo(w / 2 + x - 3, h * y); ctx.lineTo(w / 2 + x + a / 2, h * y - 22); ctx.lineTo(w / 2 + x + a + 3, h * y); ctx.fill();
  }
  panel(ctx, w * 0.12, h * 0.86, w * 0.76, h * 0.06, 6, '#fff3d6', lead, 3);
  letter(ctx, title, w / 2, h * 0.89, w * 0.68, h * 0.034, { face: 'cinzel', ink: '#5a2438' });
  ctx.restore();
  ctx.strokeStyle = '#14101a'; ctx.lineWidth = 7; path(8); ctx.stroke();
}

function rib(f: Furnisher, points: THREE.Vector3[], r: number, color: string): void {
  f.at(0, 0, 0).add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 14, r, 6), color, 'polished');
}
/** Height of a pointed tunnel vault across t = 0..1. */
const pointed = (t: number) => Math.sin((1 - Math.abs(t * 2 - 1)) * Math.PI / 2) ** 0.8;
const gothic = (a: THREE.Vector3, b: THREE.Vector3, rise: number): THREE.Vector3[] => Array.from({ length: 11 }, (_, i) => { const p = a.clone().lerp(b, i / 10); p.y += rise * pointed(i / 10); return p; });

const spriteVertex = /* glsl */ `
attribute vec3 aAt; attribute vec2 aKind; uniform float uTime; varying vec2 vUv; varying float vKind; varying float vGlow;
void main() {
  vUv = uv - 0.5; vKind = aKind.y; float f = fract(aKind.y * 7.13); vec3 p = aAt;
  if (aKind.y < 10.0) p.y += sin(uTime * 0.6 + aKind.y) * 0.16;
  else if (aKind.y > 19.0) { p.y = mod(p.y - uTime * (0.1 + f * 0.1), 11.0); p.x += sin(uTime * 0.3 + f * 40.0) * 0.5; }
  vGlow = aKind.y > 19.0 ? pow(0.5 + 0.5 * sin(uTime * (2.0 + f * 3.0) + f * 60.0), 4.0) : 0.86 + 0.14 * sin(uTime * 11.0 + aKind.y * 9.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec2 stretch = aKind.y > 9.5 && aKind.y < 19.0 ? vec2(0.7, 1.2 + 0.25 * sin(uTime * 8.0 + f * 20.0)) : vec2(1.0);
  mv.xy += position.xy * aKind.x * stretch;
  gl_Position = projectionMatrix * mv;
}`;
const spriteFragment = /* glsl */ `
varying vec2 vUv; varying float vKind; varying float vGlow; uniform float uTime;
void main() {
  float d = length(vUv) * 2.0, a; vec3 c;
  if (vKind > 19.0) { a = max(0.0, 1.0 - d) * vGlow * (1.0 + smoothstep(0.08, 0.0, min(abs(vUv.x), abs(vUv.y)))); c = vec3(1.0, 0.86, 0.6); }
  else {
    vec2 q = vUv * vec2(vKind < 10.0 ? 5.2 : 1.7, 1.7) + vec2(sin(uTime * 7.0 + vKind * 3.0 + vUv.y * 9.0) * 0.12 * (vUv.y + 0.5), 0.12);
    float core = smoothstep(0.62, 0.1, length(q * vec2(1.0 + max(0.0, q.y) * 2.2, 1.0)));
    a = core * vGlow + pow(max(0.0, 1.0 - d), 2.0) * 0.35; c = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.88, 0.5), core);
  }
  gl_FragColor = vec4(c * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildCastleHall(label: string): InteriorSceneHandle {
  const group = new THREE.Group();
  group.name = 'Castle hall';
  const textures: THREE.Texture[] = [], walls: Wall[] = [], sheet = new PrintSheet(2048, 2048), f = new Furnisher(sheet), fires: Array<[number, number, number]> = [], gold = TRIM;
  const panes = TALES.map((t, i) => sheet.add(256, 640, (ctx, w, h) => lancet(ctx, w, h, t, i)));
  const rose = sheet.add(640, 640, (ctx, w, h) => {
    ctx.fillStyle = '#14101a'; ctx.fillRect(0, 0, w, h);
    const m = w / 2;
    for (let ring = 0; ring < 4; ring++) for (let k = 0, n = 12 + ring * 6; k < n; k++) {
      const a = (k / n) * Math.PI * 2, R = 96 + ring * 62;
      ctx.save(); ctx.translate(m + Math.cos(a) * R, m + Math.sin(a) * R); ctx.rotate(a);
      ctx.fillStyle = [['#ffd66b', '#d84a6a'], ['#4a72d8', '#ffc0d8'], ['#8a4ad0', '#ffe9a8'], ['#2f8fb8', '#d84a6a']][ring][k % 2];
      ctx.beginPath(); ctx.ellipse(0, 0, 29, 25 - ring, 0, 0, 7); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(m, m, 58, 0, 7); ctx.fill();
    motif(ctx, 'heart', m, m, 74, ROSE);
  });
  const book = sheet.add(384, 256, (ctx, w, h) => {
    ctx.fillStyle = '#fbf0d8'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#c8a45a'; ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, w / 2 - 14, h - 16); ctx.strokeRect(w / 2 + 6, 8, w / 2 - 14, h - 16);
    letter(ctx, 'Once upon a time', w * 0.25, 44, 150, 26, { face: 'great-vibes', ink: '#7a2f4a' });
    ctx.fillStyle = '#8a7a66'; for (let i = 0; i < 9; i++) ctx.fillRect(24, 76 + i * 16, 118 + ((i * 37) % 30), 3);
    motif(ctx, 'star', w * 0.75, h * 0.42, 100, '#e0b04c');
    letter(ctx, 'and the bell began to ring', w * 0.75, h * 0.82, 150, 14, { face: 'cinzel', ink: '#5a4438' });
  });

  // ---- floor and walls
  const marble = repeating(512, (ctx, s) => {
    ctx.fillStyle = '#f3ece4'; ctx.fillRect(0, 0, s, s);
    for (const [x, y] of [[0, 0], [s, 0], [0, s], [s, s], [s / 2, s / 2]]) { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillStyle = '#7f97cc'; ctx.fillRect(-90, -90, 180, 180); ctx.fillStyle = '#f7f1e8'; ctx.fillRect(-72, -72, 144, 144); ctx.rotate(-Math.PI / 4); motif(ctx, 'flower', 0, 0, 92, '#cf7f9c'); ctx.restore(); }
  });
  const ashlar = repeating(512, (ctx, s) => {
    ctx.fillStyle = '#cfc4b6'; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < 8; y++) { const rand = seeded(y + 4), tones = Array.from({ length: 4 }, () => `hsl(${28 + rand() * 14} ${14 + rand() * 10}% ${82 + rand() * 9}%)`); for (let x = -1; x < 4; x++) { ctx.fillStyle = tones[(x + 4) % 4]; ctx.fillRect(x * 128 + (y % 2) * 64 + 2, y * 64 + 2, 124, 60); } }
  });
  textures.push(marble, ashlar);
  const floor = new Slabs(3), stone = new Slabs(3.2), top = 17;
  floor.add('up', W, D, 0, 0, 0, '#d9d0cc');
  stone.add('+x', D, top, -W / 2, top / 2, 0, '#e2d8d2').add('-x', D, top, W / 2, top / 2, 0, '#e2d8d2').add('+z', W, top, 0, top / 2, BACK, '#e2d8d2').add('-z', W, top, 0, top / 2, FRONT, '#e2d8d2');

  // ---- piers, ribs and vault cells
  const z0 = FRONT - 5, cells: THREE.BufferGeometry[] = [], clerestory: THREE.BufferGeometry[] = [];
  const vault = (x0: number, x1: number, za: number, zb: number, rise: number) => {
    // Groin vault: the higher of two crossed pointed tunnels, so the creases fall on the diagonals.
    const g = new THREE.PlaneGeometry(1, 1, 16, 16), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5; p.setXYZ(i, x0 + (x1 - x0) * u, SPRING + rise * Math.max(pointed(u), pointed(v)), za + (zb - za) * v); }
    g.computeVertexNormals();
    cells.push(g);
  };
  // Clerestory between the low aisle arch and the high nave vault.
  const lunette = (x: number, za: number, zb: number) => {
    const g = new THREE.PlaneGeometry(1, 1, 16, 1), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const t = p.getX(i) + 0.5, y = SPRING + (p.getY(i) > 0 ? 8 : 2.6) * pointed(t); p.setXYZ(i, x, y, za + (zb - za) * t); uv.setXY(i, t * 2.5, y / 3.2); }
    g.computeVertexNormals();
    clerestory.push(g);
  };
  vault(-W / 2, W / 2, z0, FRONT, 9); vault(-W / 2, W / 2, BACK, z0 - BAYS * BAY, 9);
  for (let i = 0; i <= BAYS; i++) {
    const z = z0 - i * BAY, zn = z - BAY, mid = z - BAY / 2, at = (x: number, zz = z) => new THREE.Vector3(x, SPRING, zz);
    rib(f, gothic(at(-AISLE), at(AISLE), 8), 0.2, STONE);
    if (i < BAYS) {
      rib(f, gothic(at(-AISLE), at(AISLE, zn), 8), 0.13, gold); rib(f, gothic(at(AISLE), at(-AISLE, zn), 8), 0.13, gold);
      f.at(0, SPRING + 7.86, mid).add(new THREE.SphereGeometry(0.42, 14, 8).scale(1, 0.5, 1), gold, 'metal').add(new THREE.TorusGeometry(0.62, 0.08, 6, 24).rotateX(Math.PI / 2), ROSE, 'polished');
      vault(-AISLE, AISLE, zn, z, 8);
    }
    for (const s of [-1, 1]) {
      // Clustered shafts round a core.
      f.at(s * AISLE, 0, z).column(SPRING, 0.42, STONE, gold).rod(0.62, 0.62, 0.12, 0, SPRING * 0.5, 0, gold, 'metal', 18);
      for (let k = 0; k < 6; k++) f.rod(0.11, 0.11, SPRING - 0.9, Math.cos(k * 1.047) * 0.44, SPRING / 2, Math.sin(k * 1.047) * 0.44, k % 2 ? '#f6e9ee' : STONE, 'polished', 8);
      walls.push([s * AISLE - 0.5, z - 0.5, s * AISLE + 0.5, z + 0.5, 0, 9]);
      rib(f, gothic(at(s * AISLE), at((s * W) / 2), 2.6), 0.13, STONE);
      f.at(s * (W / 2 - 0.15), 0, z).rod(0.24, 0.24, SPRING, 0, SPRING / 2, 0, STONE, 'polished', 12).rod(0.34, 0.24, 0.3, 0, SPRING, 0, gold, 'metal', 12).rod(0.3, 0.34, 0.4, 0, 0.2, 0, STONE, 'polished', 12);
      if (i === BAYS) continue;
      rib(f, gothic(at(s * AISLE), at(s * AISLE, zn), 2.6), 0.15, STONE);
      lunette(s * AISLE, zn, z);
      vault(s > 0 ? AISLE : -W / 2, s > 0 ? W / 2 : -AISLE, zn, z, 2.6);
      // Lancet, sill, and a pool of its colour on the floor.
      const k = (s > 0 ? 6 : 0) + i, wallX = s * (W / 2 - 0.2), hue = i % 2 ? BLUE : ROSE;
      f.at(s * (W / 2 - 0.12), 0, mid, (-s * Math.PI) / 2).print(panes[k], 2.6, 6.5, 0, 5.1, 0.02).box(3, 0.24, 0.5, 0, 1.7, 0.1, STONE, 'polished');
      rib(f, gothic(new THREE.Vector3(wallX, 6, mid - 1.42), new THREE.Vector3(wallX, 6, mid + 1.42), 2.6), 0.13, gold);
      for (const t of [-1.42, 1.42]) f.at(wallX, 0, mid + t).rod(0.1, 0.1, 4.3, 0, 3.95, 0, gold, 'metal', 8);
      f.at(s * (W / 2 - 3.4), 0.012, mid + 0.8).add(new THREE.PlaneGeometry(4.6, 1.9).rotateX(-Math.PI / 2).rotateY(s * 0.22), new THREE.Color(TALES[k][3]).lerp(new THREE.Color('#f3ece4'), 0.45));
      f.at(s * (AISLE - 0.75), 0, z).box(0.04, 3.3, 1.2, 0, 4.9, 0, hue, 'fabric').box(0.06, 0.08, 1.5, 0, 6.6, 0, gold, 'metal').box(0.05, 0.1, 1.2, 0, 3.4, 0, gold, 'metal');
      f.add(new THREE.CircleGeometry(0.6, 3).rotateZ(-Math.PI / 2).scale(1, 0.8, 1).rotateY((-s * Math.PI) / 2).translate(-s * 0.02, 2.96, 0), hue, 'fabric').add(new THREE.TorusGeometry(0.34, 0.05, 6, 24).rotateY(Math.PI / 2).translate(-s * 0.03, 5.1, 0), gold, 'metal').add(new THREE.OctahedronGeometry(0.2).scale(0.3, 1.4, 1).translate(-s * 0.04, 5.1, 0), '#fff3c4', 'polished');
    }
  }

  // ---- carpet, dais, throne
  f.at(0, 0, 4).box(3.4, 0.03, 42, 0, 0.015, 0, '#8e1f3a', 'fabric');
  for (const s of [-1, 1]) f.box(0.14, 0.035, 42, s * 1.5, 0.017, 0, gold, 'metal');
  for (let k = 0; k < 5; k++) {
    const w = 15 - k * 1.1, z = DAIS + 1 - k * 0.55;
    f.at(0, 0, (z + BACK) / 2).soft(w, 0.2, z - BACK, 0, k * 0.2 + 0.1, 0, k % 2 ? '#f4ece2' : '#e3d6e2', 'polished', 0.04);
    f.at(0, 0, 0).box(3.4, 0.02, 0.56, 0, k * 0.2 + 0.21, z - 0.28, '#8e1f3a', 'fabric').box(w, 0.04, 0.05, 0, k * 0.2 + 0.18, z + 0.01, gold, 'metal');
  }
  const seat = BACK + 4.2;
  f.at(0, 1, seat).soft(1.5, 0.3, 1.2, 0, 0.42, 0, gold, 'metal', 0.06).soft(1.24, 0.2, 1, 0, 0.62, 0.04, ROSE, 'fabric', 0.09).soft(1.3, 2.3, 0.22, 0, 1.6, -0.52, gold, 'metal', 0.08).soft(1.02, 1.7, 0.12, 0, 1.6, -0.4, ROSE, 'fabric', 0.05);
  for (const s of [-1, 1]) {
    f.soft(0.18, 0.16, 1.05, s * 0.7, 1.02, 0, gold, 'metal', 0.05).rod(0.06, 0.08, 0.42, s * 0.7, 0.78, 0.42, gold, 'metal', 10).add(new THREE.SphereGeometry(0.13, 12, 8).translate(s * 0.7, 1.06, 0.52), gold, 'metal').rod(0.07, 0.09, 2.7, s * 0.72, 1.6, -0.54, gold, 'metal', 10).add(new THREE.ConeGeometry(0.13, 0.5, 10).translate(s * 0.72, 3.18, -0.54), BLUE, 'polished');
    for (let k = 0; k < 7; k++) f.add(new THREE.SphereGeometry(0.035, 6, 5).translate(s * 0.45, 0.95 + k * 0.22, -0.33), gold, 'metal');
  }
  f.add(new THREE.ExtrudeGeometry(new THREE.Shape([[-0.65, 0], [-0.7, 0.5], [-0.35, 0.25], [0, 0.72], [0.35, 0.25], [0.7, 0.5], [0.65, 0]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.12, bevelEnabled: false }).translate(0, 2.72, -0.6), gold, 'metal');
  for (const [x, y, c] of [[0, 3, '#ff5f86'], [-0.4, 2.92, '#7fd0ff'], [0.4, 2.92, '#7fd0ff']] as const) f.add(new THREE.OctahedronGeometry(0.09).translate(x, y, -0.46), c, 'glow');
  // Canopy, and the rose window above it.
  f.at(0, 0, BACK + 0.12).box(5.2, 7, 0.1, 0, 4.4, 0.2, '#6d1c3a', 'fabric');
  for (const s of [-1, 1]) f.at(s * 2.7, 0, BACK + 0.6).curtain(1.4, 7.4, BLUE);
  f.at(0, 7.9, BACK + 1.5).add(new THREE.CylinderGeometry(0.4, 2.6, 1.5, 24, 1, true).scale(1, 1, 0.55), ROSE, 'fabric').add(new THREE.TorusGeometry(2.6, 0.09, 6, 40).rotateX(Math.PI / 2).scale(1, 1, 0.55).translate(0, -0.75, 0), gold, 'metal').add(new THREE.SphereGeometry(0.3, 14, 10).translate(0, 0.95, 0), gold, 'metal');
  const window = (y: number, z: number, yaw: number, r: number) => {
    f.at(0, y, z, yaw).add(sheet.map(new THREE.CircleGeometry(r, 48), rose), '#ffffff', 'print').add(new THREE.TorusGeometry(r + 0.1, 0.19, 8, 56), gold, 'metal');
    for (let k = 0; k < 12; k++) f.add(new THREE.CylinderGeometry(0.045, 0.045, r * 0.75, 6).translate(0, r * 0.62, 0.04).rotateZ((k * Math.PI) / 6), '#241c28');
  };
  window(12, BACK + 0.14, 0, 2.7); window(8.6, FRONT - 0.14, Math.PI, 2.2);

  // ---- the feast
  const feast = (x: number, z: number) => {
    f.at(x, 0, z).box(1.7, 0.1, 15, 0, 0.8, 0, '#6b4429', 'polished').box(1.8, 0.02, 13.6, 0, 0.86, 0, '#fbf5ea', 'fabric').box(0.5, 0.025, 13.8, 0, 0.862, 0, x < 0 ? ROSE : BLUE, 'fabric');
    for (const s of [-1, 1]) {
      f.at(x, 0, z); for (const e of [-6.6, 0, 6.6]) f.rod(0.1, 0.14, 0.76, s * 0.6, 0.38, e, '#54331d', 'polished', 10);
      f.at(x + s * 1.35, 0, z).box(0.42, 0.08, 14, 0, 0.46, 0, '#6b4429', 'polished').box(0.44, 0.06, 14, 0, 0.51, 0, s * x < 0 ? '#a83a58' : '#4a63b0', 'fabric').box(0.3, 0.44, 0.1, 0, 0.22, 5, '#54331d').box(0.3, 0.44, 0.1, 0, 0.22, -5, '#54331d');
      for (let i = 0; i < 9; i++) f.at(x + s * 0.6, 0.87, z - 6 + i * 1.5).rod(0.17, 0.13, 0.02, 0, 0.01, 0, gold, 'metal', 18).rod(0.13, 0.11, 0.022, 0, 0.012, 0, '#fdfaf4', 'polished', 18).turned([[0.045, 0], [0.012, 0.02], [0.012, 0.1], [0.05, 0.16], [0.055, 0.22]], -s * 0.02, 0, 0.27, gold, 'metal', 10).box(0.14, 0.006, 0.02, 0, 0.004, -0.24, '#dfe5ea', 'metal');
    }
    const dish = (dz: number) => f.at(x, 0.87, z + dz).rod(0.3, 0.2, 0.05, 0, 0.03, 0, '#dfe5ea', 'metal', 22);
    dish(-5.2); for (const [y, r, c] of [[0.12, 0.26, '#fbe6ee'], [0.27, 0.19, '#fff7e8'], [0.4, 0.12, '#fbe6ee']] as const) { f.rod(r, r, 0.14, 0, y, 0, c, 'matte', 24); for (let k = 0; k < 12; k++) f.add(new THREE.SphereGeometry(0.02, 6, 5).translate(Math.cos(k * 0.52) * r, y + 0.07, Math.sin(k * 0.52) * r), k % 2 ? ROSE : '#ffffff'); }
    f.add(new THREE.OctahedronGeometry(0.06).translate(0, 0.54, 0), '#ffd66b', 'glow');
    dish(-2.2); for (let k = 0; k < 18; k++) f.add(new THREE.SphereGeometry(0.07, 8, 6).translate(Math.cos(k * 2.4) * Math.sqrt(k) * 0.05, 0.12 + (18 - k) * 0.012, Math.sin(k * 2.4) * Math.sqrt(k) * 0.05), ['#c8202f', '#e8a427', '#7a3f8e', '#7fb23c'][k % 4], 'polished');
    dish(1.2).add(new THREE.SphereGeometry(0.22, 14, 9).scale(1.25, 0.75, 0.9).translate(0, 0.2, 0), '#a5602a', 'polished');
    for (const s of [-1, 1]) f.add(new THREE.SphereGeometry(0.08, 8, 6).scale(1.6, 1, 1).translate(0.2, 0.2, s * 0.15), '#a5602a', 'polished').rod(0.02, 0.02, 0.1, 0.36, 0.23, s * 0.17, '#f4ead2', 'matte', 6);
    dish(4.4); for (let k = 0; k < 7; k++) f.add(new THREE.TorusGeometry(0.09, 0.04, 6, 14).rotateX(Math.PI / 2).translate(Math.cos(k * 0.9) * 0.15, 0.1 + (k % 2) * 0.06, Math.sin(k * 0.9) * 0.15), '#c98a45');
    for (const dz of [-3.7, -0.5, 2.8, 6]) {
      f.at(x, 0.87, z + dz).rod(0.11, 0.13, 0.03, 0, 0.015, 0, gold, 'metal', 14).rod(0.018, 0.018, 0.36, 0, 0.2, 0, gold, 'metal', 8).box(0.32, 0.02, 0.02, 0, 0.33, 0, gold, 'metal');
      for (let k = 0; k < 3; k++) { const y = k === 1 ? 0.42 : 0.34; f.rod(0.016, 0.018, 0.14, (k - 1) * 0.15, y + 0.07, 0, '#fff6e2', 'matte', 7).add(new THREE.SphereGeometry(0.016, 6, 5).scale(1, 2.1, 1).translate((k - 1) * 0.15, y + 0.17, 0), '#ffd98a', 'glow'); }
    }
    walls.push([x - 1.6, z - 7.5, x + 1.6, z + 7.5, 0, 1]);
  };
  feast(-5.2, 6); feast(5.2, 6);

  // ---- a hearth in each aisle, seats drawn up to it, armour on guard
  for (const s of [-1, 1]) {
    const x = s * (W / 2 - 0.7), z = z0 - 3 * BAY, vase: Array<[number, number]> = [[0, 0], [0.09, 0], [0.13, 0.14], [0.05, 0.3], [0.08, 0.36]];
    f.at(x, 0, z, (-s * Math.PI) / 2).box(3.4, 0.24, 1.6, 0, 0.12, 0.5, '#d8cbbd', 'polished').box(0.6, 2, 1, -1.3, 1.1, 0, STONE, 'polished').box(0.6, 2, 1, 1.3, 1.1, 0, STONE, 'polished').box(3.6, 0.4, 1.2, 0, 2.3, 0.05, STONE, 'polished').box(3.8, 0.1, 1.35, 0, 2.55, 0.05, gold, 'metal').box(2, 1.9, 0.2, 0, 1.1, -0.35, '#1c1512').turned(vase, -1.2, 2.6, 0.2, BLUE, 'polished', 14).turned(vase, 1.2, 2.6, 0.2, BLUE, 'polished', 14);
    for (let k = 0; k < 4; k++) f.add(new THREE.CylinderGeometry(0.09, 0.09, 1.2, 8).rotateZ(Math.PI / 2 + (k - 1.5) * 0.18).translate(0, 0.36 + (k % 2) * 0.16, 0.05 + k * 0.1), '#3a241a');
    for (let k = 0; k < 8; k++) f.add(new THREE.OctahedronGeometry(0.06).translate(-0.4 + k * 0.12, 0.3, 0.2 + (k % 3) * 0.08), '#ff7a2c', 'glow');
    fires.push([x - s * 0.15, 0.55, z]);
    f.at(s * (W / 2 - 3.8), 0, z + 1.6, (-s * Math.PI) / 2 + Math.PI - 0.6 * s).sofa(1, ROSE); f.at(s * (W / 2 - 3.8), 0, z - 1.6, (-s * Math.PI) / 2 + Math.PI + 0.6 * s).sofa(1, BLUE); f.at(s * (W / 2 - 3.4), 0, z).rug(3, 3, '#54306a', gold);
    walls.push([Math.min(x - s, x + s), z - 1.8, Math.max(x - s, x + s), z + 1.8, 0, 3]);
    for (const dz of [8, -8]) armour(f, s * (W / 2 - 1.2), z + dz, (-s * Math.PI) / 2);
  }

  // ---- treasures on the way up: slipper, bell, crown, open book
  const plinth = (x: number, z: number) => {
    walls.push([x - 0.4, z - 0.4, x + 0.4, z + 0.4, 0, 2]);
    f.at(x, 0, z).turned([[0, 0], [0.42, 0], [0.42, 0.1], [0.3, 0.18], [0.26, 0.8], [0.36, 0.92], [0.4, 1], [0, 1]], 0, 0, 0, STONE, 'polished', 22).rod(0.4, 0.4, 0.03, 0, 1.01, 0, gold, 'metal', 24);
    return f.at(x, 1.03, z).add(new THREE.CylinderGeometry(0.33, 0.33, 0.5, 24, 1, true).translate(0, 0.25, 0), '#dff4ff', 'glass').add(new THREE.SphereGeometry(0.33, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.5, 0), '#dff4ff', 'glass').add(new THREE.SphereGeometry(0.04, 8, 6).translate(0, 0.86, 0), gold, 'metal');
  };
  plinth(-5.4, -8.5).soft(0.4, 0.1, 0.4, 0, 0.05, 0, ROSE, 'fabric', 0.05).add(new THREE.ExtrudeGeometry(new THREE.Shape([[-0.15, 0.1], [-0.13, 0], [-0.115, 0], [-0.1, 0.075], [0.04, 0], [0.16, 0], [0.17, 0.02], [0.06, 0.065], [-0.05, 0.12], [-0.12, 0.17]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.07, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 }).translate(0, 0.11, -0.035), '#cfeeff', 'polished').add(new THREE.OctahedronGeometry(0.018).translate(0.1, 0.17, 0), '#ffffff', 'glow');
  // The midnight bell, silver, with its ribbon.
  plinth(5.4, -8.5).soft(0.4, 0.1, 0.4, 0, 0.05, 0, BLUE, 'fabric', 0.05).turned([[0.17, 0], [0.16, 0.03], [0.11, 0.1], [0.085, 0.2], [0.05, 0.26], [0, 0.27]], 0, 0.12, 0, '#dfe6f2', 'metal', 26).add(new THREE.TorusGeometry(0.04, 0.012, 6, 14).translate(0, 0.43, 0), gold, 'metal').add(new THREE.TorusGeometry(0.135, 0.008, 5, 26).rotateX(Math.PI / 2).translate(0, 0.19, 0), gold, 'metal').add(new THREE.SphereGeometry(0.03, 8, 6).translate(0, 0.12, 0), gold, 'metal');
  for (const s of [-1, 1]) f.add(new THREE.TorusGeometry(0.045, 0.014, 5, 14).scale(1.5, 0.8, 1).rotateZ(s * 0.5).translate(s * 0.065, 0.4, 0.02), ROSE, 'fabric');
  plinth(-4, -13.5).soft(0.44, 0.14, 0.44, 0, 0.07, 0, BLUE, 'fabric', 0.07).add(new THREE.CylinderGeometry(0.15, 0.14, 0.07, 24, 1, true).translate(0, 0.19, 0), gold, 'metal');
  for (let k = 0; k < 8; k++) f.add(new THREE.ConeGeometry(0.03, 0.12, 5).translate(Math.cos(k * 0.785) * 0.15, 0.28, Math.sin(k * 0.785) * 0.15), gold, 'metal').add(new THREE.OctahedronGeometry(0.018).translate(Math.cos(k * 0.785) * 0.152, 0.35, Math.sin(k * 0.785) * 0.152), k % 2 ? '#ff5f86' : '#9fe0ff', 'glow');
  f.at(4, 0, -13.5).turned([[0, 0], [0.4, 0], [0.4, 0.08], [0.1, 0.16], [0.08, 0.9], [0.2, 1.02], [0, 1.02]], 0, 0, 0, gold, 'metal', 18).add(new THREE.BoxGeometry(0.86, 0.09, 0.6).rotateX(0.5).translate(0, 1.13, 0), '#7a2f4a', 'polished').add(sheet.map(new THREE.PlaneGeometry(0.8, 0.54), book).rotateX(-Math.PI / 2 + 0.5).translate(0, 1.185, 0.025), '#ffffff', 'print');
  walls.push([3.6, -13.9, 4.4, -13.1, 0, 2]);
  // Spinning wheel, and straw turning to gold beside it.
  f.at(-14.2, 0, 24, 0.7).add(new THREE.TorusGeometry(0.6, 0.05, 6, 30).translate(0, 0.95, 0), '#7a4a2a', 'polished').box(1.5, 0.08, 0.3, 0.3, 0.42, 0, '#7a4a2a', 'polished').rod(0.03, 0.03, 1, 1, 0.75, 0, '#7a4a2a', 'polished').add(new THREE.SphereGeometry(0.12, 8, 7).scale(1, 1.7, 1).translate(1, 1.3, 0), '#f2e3b8', 'fabric');
  for (let k = 0; k < 6; k++) f.add(new THREE.CylinderGeometry(0.02, 0.02, 1.16, 6).rotateZ((k * Math.PI) / 6).translate(0, 0.95, 0), '#8a5a34', 'polished');
  for (const [a, b] of [[-0.35, 0.12], [-0.35, -0.12], [1, 0]]) f.rod(0.03, 0.04, 0.42, a, 0.21, b, '#7a4a2a');
  for (let k = 0; k < 40; k++) f.add(new THREE.BoxGeometry(0.02, 0.02, 0.5).rotateX(Math.sin(k * 7) * 0.7).rotateY(k * 2.4).translate(1.7 + Math.cos(k) * 0.3, 0.1 + (k % 8) * 0.045, Math.sin(k * 1.7) * 0.3), k % 3 ? '#f2c94c' : '#d8a634', 'metal');
  for (const z of [16, 0]) f.at(0, SPRING + 7.4, z).chandelier(2.6, 5.6);

  for (const [x, y, z, c, power] of [[0, 8, 15, '#ffe2bd', 7], [0, 8, -4, '#ffe2bd', 7], [0, 6, -22, '#ffd3e0', 5], [-15, 2.2, 0, '#ff9a4a', 6], [15, 2.2, 0, '#ff9a4a', 6]] as const) { const l = new THREE.PointLight(c, power, 40, 1.2); l.position.set(x, y, z); group.add(l); }

  // ---- candles in the air, hearth fire and glitter: one instanced mesh of billboards moved by its shader
  const HUNG = 70, FIRE = 30, GLITTER = 260, count = HUNG + FIRE + GLITTER, rand = seeded(11), uniforms = { uTime: { value: 0 } };
  const hung = Array.from({ length: HUNG }, (_, i) => [(rand() - 0.5) * 14, 4.2 + rand() * 4.6, 22 - (i / HUNG) * 38, rand() * 6]);
  const quad = new THREE.PlaneGeometry(1, 1), motes = new THREE.InstancedBufferGeometry(), at = new Float32Array(count * 3), kind = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    if (i < HUNG) { const [x, y, z, p] = hung[i]; at.set([x, y + 0.27, z], i * 3); kind.set([0.2, p], i * 2); }
    else if (i < HUNG + FIRE) { const [x, y, z] = fires[i % 2]; at.set([x + (rand() - 0.5) * 0.4, y + rand() * 0.35, z + (rand() - 0.5) * 1.2], i * 3); kind.set([0.75, 10 + rand() * 6], i * 2); }
    else { at.set([(rand() - 0.5) * 30, rand() * 11, (rand() - 0.5) * 52], i * 3); kind.set([0.05 + rand() * 0.05, 20 + rand() * 6], i * 2); }
  }
  motes.index = quad.index; motes.setAttribute('position', quad.attributes.position); motes.setAttribute('uv', quad.attributes.uv);
  motes.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 3)); motes.setAttribute('aKind', new THREE.InstancedBufferAttribute(kind, 2));
  motes.instanceCount = count;
  const spark = new THREE.Mesh(motes, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: spriteVertex, fragmentShader: spriteFragment }));
  spark.name = 'Candle flames and glitter';
  spark.frustumCulled = false;
  const wax = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.04, 0.4, 8), new THREE.MeshStandardMaterial({ color: '#fff6e2', emissive: '#6b4a22', roughness: 0.6 }), HUNG), m = new THREE.Matrix4();
  wax.frustumCulled = false;
  group.add(spark, wax);

  const crowd = new Crowd(group);
  crowd.add(2.4, 1, BACK + 5.4, 0.3, 'stand', { top: BLUE }); crowd.add(-3.75, 0.05, 6, -Math.PI / 2, 'sit', { top: ROSE }); crowd.add(6.6, 0.05, 3, -Math.PI / 2, 'sit', { top: '#5a3f7a' });
  crowd.add(-13, 0, 12, 0, 'browse', { route: [[-12.4, 18], [-12, -6], [-6.8, -9], [-12, 8]] }); crowd.add(1.4, 0, 20, 2.6, 'stand', { top: '#d8a634' });

  addWayOut(group, f, W, D, { door: true, windows: false, exitSign: false, frame: '#5a3a24' }, textures);
  rib(f, gothic(new THREE.Vector3(-1.5, 2.6, FRONT - 0.2), new THREE.Vector3(1.5, 2.6, FRONT - 0.2), 1.9), 0.2, gold);
  for (const s of [-1, 1]) f.at(s * 1.5, 0, FRONT - 0.2).rod(0.2, 0.2, 2.6, 0, 1.3, 0, gold, 'metal', 12);
  f.finish(group, textures);
  const roof = mergeGeometries(cells)!;
  cells.forEach((c) => c.dispose());
  const lunettes = mergeGeometries(clerestory)!;
  clerestory.forEach((c) => c.dispose());
  const night = repeating(512, (ctx, s) => { ctx.fillStyle = '#24346f'; ctx.fillRect(0, 0, s, s); const r = seeded(9); for (let i = 0; i < 46; i++) motif(ctx, 'star', 14 + r() * (s - 28), 14 + r() * (s - 28), 7 + r() * 15, i % 3 ? '#e8c874' : '#fff3cf'); });
  textures.push(night);
  night.repeat.set(3, 3);
  group.add(floor.mesh(marble, 0.26), stone.mesh(ashlar, 0.9), new THREE.Mesh(lunettes, new THREE.MeshStandardMaterial({ map: ashlar, side: THREE.DoubleSide, roughness: 0.9 })), new THREE.Mesh(roof, new THREE.MeshStandardMaterial({ map: night, side: THREE.DoubleSide, roughness: 0.8, emissive: '#ffffff', emissiveMap: night, emissiveIntensity: 0.3 })));

  return venueHandle({
    type: 'museum', group, W, D, walls, textures, labels: [`Great hall · ${label}`], heights: [0],
    floorAt: (x, z) => { for (let k = 4; k >= 0; k--) if (z < DAIS + 1 - k * 0.55 && Math.abs(x) < (15 - k * 1.1) / 2) return (k + 1) * 0.2; return 0; },
    update: (time) => {
      uniforms.uTime.value = time;
      for (let i = 0; i < HUNG; i++) wax.setMatrixAt(i, m.makeTranslation(hung[i][0], hung[i][1] + Math.sin(time * 0.6 + hung[i][3]) * 0.16, hung[i][2]));
      wax.instanceMatrix.needsUpdate = true;
      crowd.update(time);
    },
  });
}

function armour(f: Furnisher, x: number, z: number, yaw: number): void {
  const steel = '#c3ccd6';
  f.at(x, 0, z, yaw).box(0.9, 0.2, 0.8, 0, 0.1, 0, STONE, 'polished');
  for (const s of [-1, 1]) f.turned([[0.08, 0], [0.09, 0.05], [0.065, 0.12], [0.08, 0.42], [0.1, 0.46], [0.085, 0.52], [0.105, 0.85]], s * 0.13, 0.2, 0, steel, 'metal', 12).soft(0.12, 0.08, 0.28, s * 0.13, 0.25, 0.07, steel, 'metal', 0.03).add(new THREE.SphereGeometry(0.13, 12, 8).scale(1, 0.85, 1.05).translate(s * 0.28, 1.62, 0), steel, 'metal').rod(0.06, 0.055, 0.34, s * 0.32, 1.42, 0, steel, 'metal').add(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 10).rotateX(-0.9).translate(s * 0.3, 1.2, 0.13), steel, 'metal');
  f.turned([[0.17, 1.02], [0.19, 1.08], [0.15, 1.16], [0.215, 1.42], [0.2, 1.6], [0.08, 1.68], [0.07, 1.74]], 0, 0, 0, steel, 'metal', 18).box(0.42, 0.28, 0.02, 0, 0.98, 0.12, ROSE, 'fabric');
  f.add(new THREE.SphereGeometry(0.14, 16, 12).scale(0.9, 1.15, 1.05).translate(0, 1.88, 0), steel, 'metal').box(0.2, 0.018, 0.02, 0, 1.9, 0.14, '#14161a').box(0.02, 0.12, 0.02, 0, 1.84, 0.147, '#14161a').add(new THREE.SphereGeometry(0.09, 8, 6).scale(0.5, 1.4, 1.5).translate(0, 2.1, -0.08), ROSE, 'fabric');
  f.rod(0.018, 0.018, 2.5, 0.3, 1.4, 0.3, '#6b4429', 'matte', 8).add(new THREE.ConeGeometry(0.06, 0.3, 4).translate(0.3, 2.78, 0.3), steel, 'metal');
}

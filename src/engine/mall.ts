import * as THREE from 'three';
import { Crowd, repeating, Slabs, venueHandle, type Wall } from './grandVenue';
import { PrintSheet, STOCK, type Cell } from './goods';
import { Furnisher } from './interiorKit';
import { addWayOut, type InteriorSceneHandle } from './interiors';
import { grade, letter, motif, paintSign, panel, type Ctx, type Making, type Motif, type SignLook } from './signage';

/**
 * A two-storey galleria: a glazed atrium with escalators and a bridge, twenty-eight shops you can walk
 * into, and a food hall at the far end. Shops are fitted out by trade and stocked from the goods sheet.
 */
const W = 48, D = 76, FLOOR = 5, UPPER = 5, HALL = 13, WELL = 8.4, UNIT = 8, DEEP = 11, FIRST = 26;

type Trade = 'fashion' | 'shoes' | 'books' | 'toys' | 'audio' | 'beauty' | 'outdoor' | 'jewels' | 'home' | 'sweets' | 'grocer' | 'pharmacy' | 'florist' | 'music' | 'optician' | 'cafe' | 'bakery' | 'arcade' | 'pets' | 'luggage';
interface Shop { name: string; trade: Trade; face: string; making: Making; ground: string; ink: string; trim: string; icon?: Motif; wall: string; floor: string; more?: Partial<SignLook> }
const shop = (name: string, trade: Trade, making: Making, face: string, ground: string, ink: string, trim: string, wall: string, floor: string, icon?: Motif, more?: Partial<SignLook>): Shop => ({ name, trade, making, face, ground, ink, trim, wall, floor, icon, more });
/** Seven to a side, ground floor then upper. */
const SHOPS: Shop[] = [
  shop('Alder & Wren', 'fashion', 'board', 'playfair-display', '#f4efe6', '#2b2a28', '#a88a5c', '#efe9dd', '#c9a27a'),
  shop('Page & Lantern', 'books', 'gilded', 'cinzel', '#23382f', '#f0d99a', '#b8893c', '#dcd0b6', '#8a5a38', 'book'),
  shop('Rosewater', 'beauty', 'letters', 'great-vibes', '#f6dfe1', '#8a2f4e', '#e2a3b0', '#fbeeee', '#eee3dc'),
  shop('Halden Audio', 'audio', 'steel', 'syncopate', '#22262b', '#f3f5f7', '#ff6a2b', '#3a3f45', '#777d83'),
  shop('Sugar Tram', 'sweets', 'stripes', 'shrikhand', '#ff8fb1', '#ffffff', '#7a1f4d', '#fff3d9', '#f2c9d3', undefined, { outline: '#7a1f4d' }),
  shop('Copper Kettle', 'cafe', 'enamel', 'lobster', '#7b3a1d', '#ffe5bf', '#d98a45', '#e6cfae', '#6f4a30', 'cup'),
  shop('Greenbasket', 'grocer', 'pill', 'fredoka-one', '#2f7a3c', '#ffffff', '#f3c63c', '#f2f4ea', '#d8d6cb', 'leaf', { ink: '#2f7a3c', trim: '#f7f3dc' }),
  shop('Strideway', 'shoes', 'split', 'anton', '#e03c22', '#ffffff', '#17191d', '#e7e8ea', '#a9adb2', undefined, { slant: 0.2 }),
  shop('Whistlestop Toys', 'toys', 'bulbs', 'titan-one', '#1f63b8', '#ffe24d', '#e8392f', '#cfe7f7', '#f0d58a', 'star'),
  shop('Garnet House', 'jewels', 'gilded', 'poiret-one', '#2a1018', '#f2d6a0', '#a8324a', '#43202a', '#1f1417'),
  shop('Summit Line', 'outdoor', 'wood', 'archivo-black', '#6b4a2e', '#fff6e0', '#e08a2e', '#cfc7b2', '#8c7355'),
  shop('Crumb & Co', 'bakery', 'chalk', 'permanent-marker', '#26302c', '#f6efdd', '#e6b65a', '#f3e4c8', '#c79a6b', 'bread'),
  shop('Oak & Linen', 'home', 'letters', 'josefin-sans', '#e6dfd0', '#40362b', '#8f7a5a', '#ece6da', '#b98f63', undefined, { track: 0.18 }),
  shop('Wellspring Pharmacy', 'pharmacy', 'lightbox', 'oswald', '#ffffff', '#0c7a4d', '#33b57a', '#f6faf8', '#dfe5e3', 'cross'),
  shop('Indigo Works', 'fashion', 'enamel', 'alfa-slab-one', '#1d3557', '#f7ead0', '#c86b3c', '#b9c4cf', '#7e5a3d'),
  shop('Fretboard', 'music', 'neon', 'monoton', '#141018', '#ffe9c9', '#ff4d6d', '#5a2f2b', '#4a3226', 'note'),
  shop('Bark Avenue', 'pets', 'ribbon', 'bangers', '#f4d35e', '#2a3d66', '#2a3d66', '#e8f1e4', '#cbb48c', 'paw', { ink: '#ffffff' }),
  shop('Clearview Optics', 'optician', 'bands', 'unica-one', '#0f7f8c', '#ffffff', '#bfeef0', '#f0f7f7', '#d5dadb'),
  shop('Petal Post', 'florist', 'board', 'pacifico', '#fdf5ee', '#c2476d', '#6b9a5b', '#f7efe4', '#b7a58b', 'flower'),
  shop('Joystick Junction', 'arcade', 'neon', 'rubik-mono-one', '#0d0b1e', '#e9f7ff', '#8a5bff', '#1d1838', '#1a1626'),
  shop('Little Acorns', 'fashion', 'tiles', 'fredoka-one', '#ffd97a', '#4b3a7a', '#ef6f5e', '#fff4d8', '#e7c998', 'leaf'),
  shop('Meridian Luggage', 'luggage', 'steel', 'bebas-neue', '#8b949b', '#1c232b', '#c3452f', '#d9dcde', '#8e8478', undefined, { track: 0.12 }),
  shop('Moth & Moon', 'fashion', 'letters', 'abril-fatface', '#17151f', '#d9c7ff', '#6c57a8', '#36304a', '#2c2736'),
  shop('Heel & Buckle', 'shoes', 'wood', 'special-elite', '#5a3018', '#ffdf9e', '#c98a3c', '#d9bd96', '#7a4a2c'),
  shop('The Quiet Room', 'home', 'chalk', 'dm-serif-display', '#3a4a44', '#f4efe0', '#c9b27a', '#d5ddd4', '#a88a66'),
  shop('Kestrel Cycles', 'outdoor', 'split', 'righteous', '#f2b705', '#1b1b1b', '#1f6f78', '#e9e5d8', '#8f9498', 'wheel'),
  shop('Glasshouse Tea', 'cafe', 'tiles', 'poiret-one', '#e3efe2', '#235a43', '#8fbf9b', '#eef5ea', '#b9a27c', 'leaf'),
  shop('Second Star Books', 'books', 'bulbs', 'righteous', '#2b2560', '#ffe9a8', '#f0a93c', '#d5d2ea', '#7b5a44', 'star'),
];
const KITCHENS: Shop[] = [
  shop('Noodle Parade', 'cafe', 'lightbox', 'bungee', '#c22a22', '#fff3c4', '#f0b72e', '#7a1f1a', '#333'),
  shop('Flat Iron Grill', 'cafe', 'steel', 'archivo-black', '#2b2b2d', '#ffb347', '#d9541e', '#3a302b', '#333'),
  shop('Tandoor Yard', 'cafe', 'tiles', 'titan-one', '#f39a1e', '#ffffff', '#1c6e63', '#1c5b54', '#333', undefined, { outline: '#8a3d0c' }),
];
/** Printed boards that stand about the concourse; every one says something. */
const NOTICES: Array<[head: string, line: string, face: string, ground: string, ink: string, mark: Motif]> = [
  ['WINTER LIGHTS', 'Atrium, every evening at six', 'dm-serif-display', '#15264a', '#ffe7a6', 'star'], ['STORY HOUR', 'Page & Lantern, Saturdays', 'lobster', '#b9472d', '#fff1d8', 'book'],
  ['BUY TWO GO THREE', 'Crumb & Co bakery', 'anton', '#f0c24a', '#4a2410', 'bread'], ['NEW SEASON', 'Alder & Wren, ground floor', 'playfair-display', '#e9e1d2', '#2e2a26', 'leaf'],
  ['FREE EYE TEST', 'Clearview Optics, level 1', 'oswald', '#0f7f8c', '#ffffff', 'drop'], ['OPEN STRINGS', 'Live music at Fretboard', 'monoton', '#2a1030', '#ff9ec4', 'note'],
  ['ADOPT A FRIEND', 'Bark Avenue, level 1', 'fredoka-one', '#7cc0a4', '#173a33', 'paw'], ['TEA FOR TWO', 'Glasshouse Tea, level 1', 'poiret-one', '#e6efe0', '#23513c', 'cup'],
];

const paintBoard = (ctx: Ctx, w: number, h: number, [head, line, face, ground, ink, mark]: (typeof NOTICES)[number], i: number) => {
  ctx.fillStyle = grade(ctx, 0, 0, w, h, ground, ground, ink); ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ground; ctx.globalAlpha = 0.85; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
  ctx.strokeStyle = ink; ctx.lineWidth = 3;
  for (let k = 0; k < 9; k++) { ctx.globalAlpha = 0.35 - k * 0.03; ctx.beginPath(); ctx.arc(w / 2, h * 0.45, 60 + k * 14, i + k * 0.4, i + k * 0.4 + 4); ctx.stroke(); }
  ctx.globalAlpha = 1;
  motif(ctx, mark, w / 2, h * 0.45, 104, ink);
  const words = head.split(' '), lines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : words;
  lines.forEach((word, k) => letter(ctx, word, w / 2, h * 0.11 + k * h * 0.1, w * 0.86, h * 0.085, { face, ink, stretch: 1.3 }));
  letter(ctx, line, w / 2, h * 0.86, w * 0.84, h * 0.045, { face: 'josefin-sans', ink });
};
const paintScreen = (ctx: Ctx, w: number, h: number, k: number) => {
  // Shop-floor displays: a hill picture, a waveform, a game, a photograph of a bay.
  const [a, b, c] = [['#12305c', '#3f7fb5', '#ffd08a'], ['#0d0f16', '#1c2440', '#ff5f7e'], ['#10203a', '#1b6b5c', '#ffe25a'], ['#f7b27a', '#7a3f6b', '#2a1f4a']][k];
  ctx.fillStyle = grade(ctx, 0, 0, 0, h, a, b, c); ctx.fillRect(0, 0, w, h);
  if (k === 1) for (let i = 0; i < 40; i++) { const y = 10 + Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)) * h * 0.6; ctx.fillStyle = `hsl(${330 + i * 2} 90% 66%)`; ctx.fillRect(8 + i * (w - 16) / 40, (h - y) / 2, 3, y); }
  else if (k === 2) { for (let i = 0; i < 9; i++) panel(ctx, 14 + (i * 47) % (w - 40), 20 + (i * 31) % (h - 50), 22, 12, 3, i % 2 ? '#ff7a59' : '#ffe25a'); motif(ctx, 'star', w / 2, h * 0.8, 24, '#ffffff'); }
  else for (let i = 0; i < 4; i++) { ctx.fillStyle = k ? '#2a1f4a' : '#0c2340'; ctx.globalAlpha = 0.4 + i * 0.2; ctx.beginPath(); ctx.moveTo(0, h); for (let x = 0; x <= w; x += 6) ctx.lineTo(x, h * (0.45 + i * 0.13) + Math.sin(x * 0.03 * (i + 1) + i * 2) * 12); ctx.lineTo(w, h); ctx.fill(); }
  ctx.globalAlpha = 1;
};

const CLOTH: Record<string, string[]> = {
  'Alder & Wren': ['#d8c9ae', '#7b8b74', '#b46a4c', '#33414f', '#efe6d6', '#8a5a4a'], 'Indigo Works': ['#2b4a78', '#1c2c49', '#6c8fb5', '#c9b18a', '#e9e2d2', '#93522f'],
  'Little Acorns': ['#f2a65a', '#6fb7a5', '#f6d55c', '#e6677a', '#7fa8dc', '#a5cf6b'], 'Moth & Moon': ['#2a2338', '#6c57a8', '#c9b6e8', '#8a2f57', '#d9d4e2', '#1c1a24'],
};

/** Garment on a hanger: shoulders, body and sleeves of one cut, seen edge-on along a rail. */
function garment(f: Furnisher, color: string, x: number, y: number, z: number, long: number, turn: number): void {
  const w = 0.2, shape = new THREE.Shape();
  shape.moveTo(-0.05, 0); shape.lineTo(-w, -0.06); shape.lineTo(-w - 0.09, -0.34); shape.lineTo(-w - 0.01, -0.37); shape.lineTo(-w + 0.03, -0.2); shape.lineTo(-w + 0.01 - (long > 0.8 ? 0.06 : 0), -long);
  shape.lineTo(w - 0.01 + (long > 0.8 ? 0.06 : 0), -long); shape.lineTo(w - 0.03, -0.2); shape.lineTo(w + 0.01, -0.37); shape.lineTo(w + 0.09, -0.34); shape.lineTo(w, -0.06); shape.lineTo(0.05, 0);
  f.add(new THREE.ExtrudeGeometry(shape, { depth: 0.045, bevelEnabled: false }).translate(0, 0, -0.022).rotateY(turn).translate(x, y - 0.07, z), color, 'fabric').box(0.012, 0.1, 0.012, x, y - 0.02, z, '#a9b0b5', 'metal');
}
function rail(f: Furnisher, run: number, colors: string[], x: number, z: number, seed: number, high = 1.45): void {
  f.box(run, 0.03, 0.03, x, high, z, '#b9bfc4', 'metal');
  for (const s of [-1, 1]) f.box(0.03, high, 0.03, x + (s * run) / 2, high / 2, z, '#b9bfc4', 'metal').box(0.04, 0.03, 0.5, x + (s * run) / 2, 0.02, z, '#b9bfc4', 'metal');
  for (let i = 0, n = Math.floor(run / 0.11); i < n; i++) if ((i + seed) % 9) garment(f, colors[(Math.floor(i / 3) + seed) % colors.length], x - run / 2 + 0.08 + i * 0.11, high, z, [0.62, 0.7, 1.02][(Math.floor(i / 3) + seed) % 3], Math.PI / 2 + Math.sin(i * 3 + seed) * 0.14);
}
/** Folded knitwear on a table. */
function folded(f: Furnisher, colors: string[], x: number, z: number, seed: number): void {
  f.soft(1.5, 0.06, 0.9, x, 0.78, z, '#a97c52', 'polished', 0.02);
  for (const sx of [-0.66, 0.66]) f.box(0.06, 0.76, 0.8, x + sx, 0.38, z, '#a97c52', 'polished');
  for (let i = 0; i < 8; i++) for (let k = 0; k < 2 + ((i + seed) % 4); k++) f.soft(0.29, 0.05, 0.34, x - 0.52 + (i % 4) * 0.345, 0.835 + k * 0.052, z - 0.21 + Math.floor(i / 4) * 0.42, colors[(i + (k >> 1) + seed) % colors.length], 'fabric', 0.02);
}
/** Five petals dished round their middle. */
function bloom(): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(0.075, 15), p = g.attributes.position;
  for (let i = 1; i < p.count; i++) { const k = i % 3 === 0 ? 0.62 : 1; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, k * 0.03); }
  g.computeVertexNormals();
  return g.rotateX(-Math.PI / 2);
}
/** Shoe cut from its side profile, toe toward +z. */
function shoe(f: Furnisher, color: string, x: number, y: number, z: number, boot: boolean): void {
  const cut = (points: number[][], wide: number) => new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([u, v]) => new THREE.Vector2(u, v))), { depth: wide, bevelEnabled: false }).translate(0, 0, -wide / 2).rotateY(-Math.PI / 2).translate(x, y, z);
  f.add(cut([[-0.14, 0], [0.13, 0], [0.145, 0.022], [0.13, 0.03], [-0.14, 0.03]], 0.094), boot ? '#3a2417' : '#f4f2ee');
  f.add(cut(boot ? [[-0.13, 0.03], [0.13, 0.03], [0.12, 0.075], [0.02, 0.11], [-0.01, 0.26], [-0.13, 0.27]] : [[-0.13, 0.03], [0.135, 0.03], [0.12, 0.07], [0.02, 0.115], [-0.02, 0.105], [-0.09, 0.095], [-0.135, 0.13]], 0.082), color, 'polished');
  if (!boot) f.add(new THREE.PlaneGeometry(0.04, 0.09).rotateX(-1.2).translate(x, y + 0.1, z + 0.06), '#ffffff');
}
function counter(f: Furnisher, w: number, x: number, z: number, front: string, top: string): void {
  f.soft(w, 0.98, 0.6, x, 0.49, z, front, 'polished', 0.03).soft(w + 0.12, 0.05, 0.72, x, 1.0, z, top, 'polished', 0.02);
  f.box(0.36, 0.26, 0.02, x + w * 0.25, 1.24, z - 0.05, '#171b20', 'polished').box(0.32, 0.22, 0.004, x + w * 0.25, 1.24, z - 0.063, '#bfe0f5', 'glow').box(0.04, 0.1, 0.04, x + w * 0.25, 1.07, z - 0.05, '#171b20').box(0.1, 0.03, 0.16, x + w * 0.05, 1.04, z + 0.12, '#2b3036');
}
/** Wall fitting: `rack` turned to stand against a side wall. */
const along = (f: Furnisher, X: number, Y: number, Z: number, yaw: number) => (x: number, z: number, turn = 0) => f.at(X + Math.cos(yaw) * x + Math.sin(yaw) * z, Y, Z - Math.sin(yaw) * x + Math.cos(yaw) * z, yaw + turn);

/** Fills one unit. Local frame: the shopfront is at z = 0, the shop runs back to z = -DEEP, x within 3.8 of the middle. */
function fitOut(f: Furnisher, go: ReturnType<typeof along>, s: Shop, seed: number, screens: Cell[], sign: Cell): void {
  const side = 3.62, back = -DEEP + 0.25;
  const flank = (draw: (turn: -1 | 1) => void) => { for (const t of [-1, 1] as const) { go(t * side, -5.6, -t * Math.PI / 2); draw(t); } };
  switch (s.trade) {
    case 'fashion': {
      const cloth = CLOTH[s.name];
      flank((t) => { rail(f, 3.4, cloth, -2, 0.4, seed + t); rail(f, 3.4, cloth, 2, 0.4, seed + 3 + t); f.box(7.6, 0.03, 0.4, 0, 1.85, 0.22, '#c8b08c', 'polished'); for (let i = 0; i < 12; i++) f.soft(0.36, 0.09, 0.3, -3.5 + i * 0.62, 1.92, 0.22, cloth[(i + seed) % cloth.length], 'fabric', 0.03); });
      go(0, -3.2); folded(f, cloth, 0, 0, seed); go(0, -5.6); folded(f, cloth, 0, 0, seed + 3);
      go(-2.6, -0.9, 0.3).mannequin(cloth[0], 0, 0); go(2.6, -0.9, -0.3).mannequin(cloth[2], 0, 0); go(1.9, -1.4, -0.2).mannequin(cloth[4], 0, 0);
      go(-1.4, back + 0.5); counter(f, 2, 0, 0.8, s.wall, '#6a4a30');
      go(1.9, back + 0.1); for (const x of [-0.75, 0.75]) { f.box(1.3, 2.5, 0.06, x, 1.25, 0, '#8f8577').box(0.05, 2.5, 1.1, x + 0.68, 1.25, 0.55, '#d8cfbf').rod(0.015, 0.015, 0.01, x, 2.2, 1.1, '#aaa', 'metal'); }
      for (const x of [-0.75, 0.75]) go(1.9 + x, back + 1.15).curtain(1.1, 1.9, cloth[3]);
      break;
    }
    case 'shoes': {
      const tones = s.name === 'Strideway' ? ['#e03c22', '#ffffff', '#2f6fd0', '#22252a', '#8bd15a', '#f3a72c'] : ['#5a3018', '#241a14', '#93522f', '#b98a55', '#401f22', '#6a6a5a'];
      flank((t) => { for (let r = 0; r < 5; r++) { f.box(7.4, 0.025, 0.3, 0, 0.5 + r * 0.4, 0.17, '#d8c8b0', 'polished').box(7.2, 0.012, 0.02, 0, 0.48 + r * 0.4, 0.3, '#fff1d6', 'glow'); for (let i = 0; i < 15; i++) if ((i * 7 + r * 3 + seed) % 8) { const c = tones[(i + r * 2 + seed + (t > 0 ? 1 : 0)) % tones.length]; for (const o of [-0.06, 0.06]) shoe(f, c, -3.4 + i * 0.48 + o, 0.515 + r * 0.4, 0.17, s.name !== 'Strideway' && (i + r) % 3 === 0); } } });
      for (const z of [-3.2, -5.8]) { go(0, z).soft(2.2, 0.42, 0.7, 0, 0.21, 0, s.ground, 'fabric', 0.08); go(0, z + 1).rug(2.6, 0.5, '#8d9196', '#6d7176'); }
      go(0, back).box(6, 2.4, 0.3, 0, 1.2, 0, s.wall); for (let i = 0; i < 48; i++) f.soft(0.44, 0.16, 0.3, -2.6 + (i % 12) * 0.47, 0.1 + Math.floor(i / 12) * 0.17, 0.32, ['#e9e2d2', s.ground, '#c9b18a'][(i * 5 + seed) % 3], 'matte', 0.01);
      go(0, back + 2.2); counter(f, 2.4, 0, 0, '#f0ece4', '#54402e');
      break;
    }
    case 'books':
      flank((t) => { f.rack(3.6, 5, STOCK.books, { seed: seed + t * 2, size: 1.05, wood: '#7a5236', gap: 0.44, lit: true }); });
      for (const t of [-1, 1]) go(t * side, -9.2, -t * Math.PI / 2).rack(2.4, 5, STOCK.books, { seed: seed + t + 9, wood: '#7a5236', gap: 0.44, lit: true });
      go(0, back).rack(4.4, 5, STOCK.books, { seed: seed + 4, wood: '#7a5236', gap: 0.44, lit: true });
      for (const z of [-2.6, -4.9]) { go(0, z).table(1.8, 1.1, 0.74, '#6b4429'); for (let i = 0; i < 10; i++) for (let k = 0; k < 2 + ((i * 3 + seed) % 5); k++) f.add(new THREE.BoxGeometry(0.2, 0.035, 0.28).rotateY(Math.sin(i * 7 + k * 5) * 0.12).translate(-0.72 + (i % 5) * 0.36, 0.76 + k * 0.036, -0.26 + Math.floor(i / 5) * 0.5), ['#7a2f2a', '#28475c', '#d9b46a', '#3b6a3a', '#5a4a7a'][(i + k) % 5], 'matte'); for (let i = 0; i < 5; i++) f.pack(STOCK.books[(i * 3 + seed) % 16], 0.2, 0.28, 0.03, -0.72 + i * 0.36, 0.95 + ((i * 3) % 4) * 0.03, 0.02); }
      go(-1.8, -7.6, 0.6).sofa(1, '#7c4a34'); go(1.8, -7.6, -0.6).sofa(1, '#4a6a5c'); go(0, -7.5).rug(3, 2, '#7a2f2a', '#d9b46a'); go(0, -7.5).floorLamp();
      break;
    case 'toys': {
      flank((t) => { f.rack(7.2, 4, STOCK.kit.slice(0, 4), { seed: seed + t, size: 1.5, wood: '#f6d04d', gap: 0.52 }); });
      go(0, back).rack(6, 4, STOCK.kit, { seed: seed + 5, size: 1.5, wood: '#e8392f', gap: 0.52 });
      const bear = (x: number, y: number, z: number, k: number, c: string) => { for (const [px, py, pz, r] of [[0, 0.3, 0, 0.24], [0, 0.68, 0.03, 0.19], [-0.15, 0.84, 0.03, 0.07], [0.15, 0.84, 0.03, 0.07], [-0.22, 0.4, 0.09, 0.09], [0.22, 0.4, 0.09, 0.09], [-0.15, 0.1, 0.19, 0.11], [0.15, 0.1, 0.19, 0.11]]) f.add(new THREE.SphereGeometry(r * k, 10, 8).translate(x + px * k, y + py * k, z + pz * k), c, 'fabric'); f.add(new THREE.SphereGeometry(0.09 * k, 8, 6).translate(x, y + 0.63 * k, z + 0.17 * k), '#f3dcb8', 'fabric'); for (const e of [-0.07, 0.07]) f.add(new THREE.SphereGeometry(0.022 * k, 6, 5).translate(x + e * k, y + 0.73 * k, z + 0.2 * k), '#1a1410', 'polished'); };
      go(-2.5, -1.2, 0.35); bear(0, 0, 0, 1.8, '#b07a45');
      go(0, -3.4).rod(1.2, 1.25, 0.5, 0, 0.25, 0, '#2f7fc4', 'polished', 28); for (let i = 0; i < 9; i++) bear(Math.cos(i * 0.7) * 0.85, 0.5, Math.sin(i * 0.7) * 0.85, 0.55, ['#b07a45', '#e6d2b5', '#6a4a34', '#d99ab0'][i % 4]);
      // Train running round a table.
      go(0, -6.6).table(2.6, 1.5, 0.6, '#d9b98a').add(new THREE.TorusGeometry(0.55, 0.02, 5, 40).rotateX(Math.PI / 2).scale(1.7, 1, 1).translate(0, 0.62, 0), '#6b7178', 'metal');
      for (let i = 0; i < 4; i++) { const a = i * 0.42, x = Math.cos(a) * 0.93, z = Math.sin(a) * 0.55; f.add(new THREE.BoxGeometry(0.13, 0.12, 0.26).rotateY(-a * 0.8).translate(x, 0.72, z), ['#e8392f', '#2f7fc4', '#f6d04d', '#4aa564'][i], 'polished'); }
      go(2.7, -1.1); for (let i = 0; i < 7; i++) f.add(new THREE.SphereGeometry(0.17, 12, 9).scale(1, 1.2, 1).translate(Math.sin(i * 2.4) * 0.28, 2.2 + (i % 3) * 0.24, Math.cos(i * 2.4) * 0.28), ['#ff5d5d', '#ffd23f', '#4ab5e8', '#8ad15a', '#c07ae0'][i % 5], 'polished').box(0.005, 1.9 + (i % 3) * 0.2, 0.005, Math.sin(i * 2.4) * 0.14, 1.05, Math.cos(i * 2.4) * 0.14, '#eee');
      f.rod(0.14, 0.18, 0.16, 0, 0.08, 0, '#e8392f', 'polished');
      go(0, back + 1.7); counter(f, 1.6, 1.7, 0, '#f6d04d', '#e8392f');
      break;
    }
    case 'audio':
      flank((t) => { for (let i = 0; i < 3; i++) { f.box(2, 1.16, 0.06, -2.5 + i * 2.5, 1.7, 0.06, '#0d0f12', 'polished').print(screens[(i + (t > 0 ? 2 : 0) + seed) % 4], 1.92, 1.08, -2.5 + i * 2.5, 1.7, 0.095); f.box(1.7, 0.4, 0.4, -2.5 + i * 2.5, 0.2, 0.22, '#1a1d21', 'polished').box(1, 0.07, 0.09, -2.5 + i * 2.5, 0.46, 0.25, '#30353b', 'fabric'); } });
      for (const z of [-2.6, -5.2, -7.8]) {
        go(0, z).table(3, 1, 0.9, '#c9a57c');
        for (let i = 0; i < 4; i++) { const x = -1.12 + i * 0.75; if ((i + seed + Math.round(z)) % 2) { f.box(0.36, 0.015, 0.25, x, 0.91, 0.12, '#c3c8cc', 'metal').add(new THREE.PlaneGeometry(0.34, 0.21).rotateX(-0.25), '#0c0f13'); go(0, z).print(screens[i], 0.34, 0.215, x, 1.03, -0.025).box(0.36, 0.235, 0.012, x, 1.03, -0.034, '#c3c8cc', 'metal'); } else f.rod(0.09, 0.09, 0.02, x, 0.91, 0, '#20242a', 'polished', 18).rod(0.012, 0.012, 0.26, x, 1.04, 0, '#aeb5ba', 'metal').add(new THREE.TorusGeometry(0.085, 0.014, 6, 18, Math.PI).translate(x, 1.13, 0), ['#e8e4dc', '#1c1e22', '#c3452f'][i % 3], 'polished').soft(0.05, 0.08, 0.06, x - 0.085, 1.12, 0, '#2a2d32', 'fabric', 0.02).soft(0.05, 0.08, 0.06, x + 0.085, 1.12, 0, '#2a2d32', 'fabric', 0.02); }
      }
      go(0, back).rack(6.6, 4, STOCK.kit.slice(4), { seed, size: 1.2, wood: '#2a2e33', gap: 0.46, lit: true });
      for (const x of [-3.2, 3.2]) go(x, -1).soft(0.36, 1.15, 0.36, 0, 0.58, 0, '#1f2226', 'polished', 0.03).add(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 20).rotateX(Math.PI / 2).translate(0, 0.45, 0.185), '#c98a4a', 'metal').add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16).rotateX(Math.PI / 2).translate(0, 0.85, 0.185), '#c98a4a', 'metal');
      break;
    case 'beauty':
      flank((t) => { f.rack(7, 4, STOCK.care, { how: 'mixed', seed: seed + t, wood: '#f7ece8', gap: 0.42, lit: true, base: 0.5 }); });
      for (const z of [-3, -6]) { go(0, z).soft(2.4, 0.84, 0.8, 0, 0.42, 0, '#fff7f4', 'polished', 0.05); for (let i = 0; i < 14; i++) f.bottle(STOCK.care[(i * 3 + seed) % 8], 0.045, 0.2 + (i % 3) * 0.05, -1.05 + i * 0.16, 0.84, 0.2 * Math.sin(i * 2), ['#f2b8c4', '#e9d6b0', '#c7dfe6'][i % 3], '#c9a05a'); for (let i = 0; i < 12; i++) f.rod(0.012, 0.012, 0.06, -0.9 + i * 0.16, 0.87, -0.28, ['#b01f3c', '#d9486a', '#7a1f3d', '#e58a7a'][i % 4], 'polished', 8); }
      for (const x of [-2.2, 0, 2.2]) { go(x, back + 0.05).box(1.3, 1.5, 0.05, 0, 1.65, 0, '#c9a05a', 'metal').box(1.1, 1.3, 0.02, 0, 1.65, 0.03, '#dbe7ea', 'metal').soft(1.4, 0.06, 0.5, 0, 0.8, 0.3, '#fff7f4', 'polished', 0.02); for (let i = 0; i < 10; i++) f.add(new THREE.SphereGeometry(0.035, 8, 6).translate(i < 5 ? -0.6 : 0.6, 1.1 + (i % 5) * 0.27, 0.05), '#fff0d0', 'glow'); f.rod(0.2, 0.2, 0.08, 0, 0.6, 0.95, '#e8a3b2', 'fabric', 20).rod(0.03, 0.03, 0.55, 0, 0.3, 0.95, '#c9a05a', 'metal').rod(0.18, 0.2, 0.02, 0, 0.02, 0.95, '#c9a05a', 'metal', 20); }
      break;
    case 'outdoor': {
      const bikes = s.name === 'Kestrel Cycles';
      const bike = (x: number, y: number, z: number, yaw: number, c: string) => {
        const parts: Array<[THREE.BufferGeometry, string, 'metal' | 'matte' | 'polished']> = [], tube = (x0: number, y0: number, x1: number, y1: number, r = 0.018) => { const l = Math.hypot(x1 - x0, y1 - y0); parts.push([new THREE.CylinderGeometry(r, r, l, 7).rotateZ(Math.atan2(x0 - x1, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0), c, 'polished']); };
        for (const wx of [-0.52, 0.52]) { parts.push([new THREE.TorusGeometry(0.33, 0.02, 6, 26).translate(wx, 0.35, 0), '#1b1c1e', 'matte']); for (let i = 0; i < 6; i++) parts.push([new THREE.BoxGeometry(0.64, 0.004, 0.004).rotateZ((i * Math.PI) / 6).translate(wx, 0.35, 0), '#c5cbd0', 'metal']); }
        tube(-0.52, 0.35, -0.08, 0.33); tube(-0.52, 0.35, -0.16, 0.78); tube(-0.08, 0.33, -0.18, 0.86); tube(-0.08, 0.33, 0.38, 0.78); tube(-0.16, 0.78, 0.36, 0.82); tube(0.52, 0.35, 0.36, 0.92, 0.015);
        parts.push([new THREE.BoxGeometry(0.24, 0.05, 0.13).translate(-0.19, 0.89, 0), '#22201e', 'matte'], [new THREE.BoxGeometry(0.03, 0.03, 0.46).translate(0.36, 0.95, 0), '#2a2c30', 'metal'], [new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16).rotateX(Math.PI / 2).translate(-0.08, 0.33, 0.04), '#b9bfc4', 'metal']);
        for (const [g, tint, finish] of parts) f.add(g.rotateY(yaw).translate(x, y, z), tint, finish);
      };
      if (bikes) {
        flank((t) => { for (let i = 0; i < 4; i++) { bike(-2.7 + i * 1.8, 1.7, 0.4, 0, ['#d9452b', '#1f6f78', '#f2b705', '#22252a', '#6b8f4e'][(i + seed + (t > 0 ? 2 : 0)) % 5]); bike(-2.7 + i * 1.8, 0, 0.7, 0.35, ['#22252a', '#f2b705', '#3f7fc0', '#d9d4c8'][(i + (t > 0 ? 1 : 0)) % 4]); } f.box(7.4, 0.05, 0.1, 0, 1.68, 0.1, '#5a6065', 'metal'); });
        go(0, -3.6).rod(1, 1.05, 0.25, 0, 0.12, 0, '#1f6f78', 'polished', 28); bike(0, 0.25, 0, 0.6, '#d9452b');
        go(0, back).rack(5, 4, STOCK.kit, { seed, wood: '#5a6065', size: 1.1 });
      } else {
        flank((t) => { if (t < 0) for (let i = 0; i < 7; i++) f.add(new THREE.SphereGeometry(0.5, 12, 8).scale(0.44, 2, 0.08).translate(-3 + i * 1, 1.15, 0.22), ['#e8593a', '#f4e6c2', '#2f8fa3', '#f2b705'][(i + seed) % 4], 'polished').add(new THREE.SphereGeometry(0.505, 12, 8).scale(0.1, 1.95, 0.085).translate(-3 + i * 1, 1.15, 0.22), '#ffffff', 'polished'); else for (let i = 0; i < 7; i++) { const c = ['#c3452f', '#3f6b4f', '#2f5d8c', '#d9a441'][(i + seed) % 4]; f.soft(0.4, 0.62, 0.26, -3 + i * 1, 1.75, 0.2, c, 'fabric', 0.11).soft(0.3, 0.26, 0.12, -3 + i * 1, 1.62, 0.36, '#2b2f34', 'fabric', 0.05).soft(0.42, 0.14, 0.28, -3 + i * 1, 2.1, 0.2, '#2b2f34', 'fabric', 0.06); rail(f, 0.9, [c, '#2b2f34', '#d9a441'], -3 + i * 1, 0.3, i, 1.2); } });
        // A pitched tent and a lit camp stove in the middle of the floor.
        go(0, -4.4).add(new THREE.ConeGeometry(1.5, 1.5, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 1.25).translate(0, 0.76, 0), '#e08a2e', 'fabric').add(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-0.6).translate(0, 0.5, 1.05), '#4a3426', 'fabric').box(2.6, 0.03, 3, 0, 0.02, 0, '#5f7a4a', 'fabric'); go(1.9, -2.6).rod(0.14, 0.16, 0.16, 0, 0.08, 0, '#3f6b4f', 'metal').add(new THREE.ConeGeometry(0.05, 0.12, 8).translate(0, 0.24, 0), '#6fb4ff', 'glow');
        go(0, back).rack(6.4, 4, [...STOCK.kit, ...STOCK.bags], { seed, wood: '#8a6a48', size: 1.2 });
      }
      go(2, back + 2); counter(f, 1.8, 0, 0, '#8a6a48', '#3a2c20');
      break;
    }
    case 'jewels':
      flank((t) => { for (let i = 0; i < 4; i++) { const x = -2.7 + i * 1.8; f.box(1.3, 1, 0.3, x, 1.65, 0.15, '#1c0d12', 'polished').box(1.16, 0.86, 0.02, x, 1.65, 0.31, '#4a2a34', 'glass').box(1.1, 0.02, 0.05, x, 2.07, 0.2, '#fff0cf', 'glow'); for (let k = 0; k < 3; k++) f.turned([[0.03, 0], [0.09, 0.02], [0.06, 0.2], [0.03, 0.26], [0, 0.27]], x - 0.36 + k * 0.36, 1.2, 0.2, '#f2e9dc', 'fabric', 12).add(new THREE.TorusGeometry(0.075, 0.008, 5, 18).rotateX(1.2).translate(x - 0.36 + k * 0.36, 1.38, 0.215), '#f0c659', 'metal').add(new THREE.OctahedronGeometry(0.024).translate(x - 0.36 + k * 0.36, 1.33, 0.29), ['#ff4d6d', '#6fd3ff', '#9dffb0', '#fff4d8'][(k + i + (t > 0 ? 1 : 0)) % 4], 'glow'); } });
      for (const [x, z] of [[-1.3, -3.2], [1.3, -3.2], [-1.3, -6], [1.3, -6]]) { go(x, z).soft(1.5, 0.8, 0.7, 0, 0.4, 0, '#5a1f2e', 'polished', 0.03).box(1.44, 0.24, 0.64, 0, 0.93, 0, '#dcebf0', 'glass').box(1.4, 0.02, 0.6, 0, 0.815, 0, '#f6ecdc', 'fabric').box(1.4, 0.015, 0.015, 0, 1.03, 0.3, '#fff0cf', 'glow'); for (let i = 0; i < 12; i++) f.add(new THREE.TorusGeometry(0.03, 0.006, 5, 14).translate(-0.58 + (i % 6) * 0.23, 0.86, -0.13 + Math.floor(i / 6) * 0.26), i % 3 ? '#f0c659' : '#dfe5ea', 'metal').add(new THREE.OctahedronGeometry(0.016).translate(-0.58 + (i % 6) * 0.23, 0.9, -0.13 + Math.floor(i / 6) * 0.26), ['#ff4d6d', '#d8f2ff', '#6fb4ff', '#8dffb0'][i % 4], 'glow'); }
      go(0, back).box(3, 2.2, 0.06, 0, 1.3, 0, '#7a2438', 'fabric'); go(0, back + 0.06).print(sign, 2.4, 0.6, 0, 1.9, 0.01); go(0, back + 1.4); counter(f, 2.4, 0, 0, '#2a1018', '#c9a05a');
      break;
    case 'home': {
      const [c, r] = s.name === 'Oak & Linen' ? ['#c7bda8', '#8f9b86'] : ['#54655c', '#c9b27a'];
      go(-1.4, -3).rug(3.4, 2.8, r, '#efe7d6'); go(-1.4, -3.9).sofa(3, c); go(-1.4, -2.6).table(1.1, 0.6, 0.4, '#8a5f3c').turned([[0, 0], [0.08, 0], [0.12, 0.12], [0.05, 0.25], [0.07, 0.3]], 0, 0.4, 0, '#d98b5f', 'polished', 16); go(0.9, -4.1).floorLamp();
      go(2.2, -2.2).table(1.3, 1.3, 0.74, '#a9794f'); for (const [x, z, y] of [[0, 1, Math.PI], [0, -1, 0], [1, 0, -Math.PI / 2], [-1, 0, Math.PI / 2]]) { go(2.2 + x * 0.85, -2.2 + z * 0.85, y).chair(c, '#a9794f'); go(2.2 + x * 0.4, -2.2 + z * 0.4).rod(0.13, 0.11, 0.015, 0, 0.75, 0, '#f3efe6', 'polished', 18); }
      go(-1.5, -8.4).soft(2, 0.34, 2.1, 0, 0.26, 0, '#8a5f3c', 'polished', 0.04).soft(1.9, 0.24, 2, 0, 0.52, 0, '#f6f2ea', 'fabric', 0.08).soft(1.98, 0.12, 1.3, 0, 0.64, 0.36, c, 'fabric', 0.05).soft(2.1, 1, 0.12, 0, 0.7, -1.06, '#8a5f3c', 'polished', 0.05); for (const x of [-0.48, 0.48]) f.soft(0.72, 0.18, 0.42, x, 0.72, -0.72, '#ffffff', 'fabric', 0.08);
      go(side, -5.4, -Math.PI / 2); for (let r2 = 0; r2 < 4; r2++) { f.box(5, 0.04, 0.34, 0, 0.5 + r2 * 0.46, 0.18, '#a9794f', 'polished'); for (let i = 0; i < 13; i++) { const x = -2.35 + i * 0.39, y = 0.52 + r2 * 0.46, k = (i * 5 + r2 * 3 + seed) % 5, tone = ['#d98b5f', '#f1ece0', '#5f7f86', '#c9a05a', '#7c8f6c'][(i + r2) % 5]; if (k < 2) f.turned([[0, 0], [0.07, 0], [0.1 + k * 0.02, 0.1], [0.04, 0.24], [0.06, 0.3]], x, y, 0.18, tone, 'polished', 12); else if (k === 2) f.rod(0.1, 0.07, 0.09, x, y + 0.045, 0.18, tone, 'polished', 16); else if (k === 3) f.rod(0.045, 0.045, 0.16, x, y + 0.08, 0.18, '#f4ead2', 'matte', 10).rod(0.05, 0.05, 0.01, x, y + 0.005, 0.18, tone); else f.soft(0.26, 0.24, 0.12, x, y + 0.13, 0.2, tone, 'fabric', 0.06); } }
      go(1.8, back + 0.6); counter(f, 1.8, 0, 0.6, '#ece6da', '#8a5f3c'); go(-3.1, -1.2).plant(1.6, seed); break;
    }
    case 'sweets': {
      const candy = ['#ff4f79', '#ffd23f', '#4ac4e8', '#8ad15a', '#ff8a3c', '#b56be0', '#ffffff'];
      flank((t) => { for (let r = 0; r < 4; r++) { f.box(7.3, 0.03, 0.34, 0, 0.55 + r * 0.48, 0.18, '#ffffff', 'polished'); for (let i = 0; i < 15; i++) { const c = candy[(i * 3 + r + seed + (t > 0 ? 2 : 0)) % 7], x = -3.36 + i * 0.48, y = 0.565 + r * 0.48; f.rod(0.13, 0.13, 0.34, x, y + 0.17, 0.18, '#eaf6fa', 'glass', 12).rod(0.12, 0.12, 0.22, x, y + 0.115, 0.18, c, 'polished', 12).rod(0.1, 0.13, 0.05, x, y + 0.365, 0.18, '#d8323f', 'polished', 12); for (let k = 0; k < 5; k++) f.add(new THREE.SphereGeometry(0.036, 6, 5).translate(x + Math.cos(k * 1.26) * 0.075, y + 0.24, 0.18 + Math.sin(k * 1.26) * 0.075), c, 'polished'); } } });
      for (const z of [-3, -5.8]) { go(0, z).soft(2.6, 0.7, 1.3, 0, 0.35, 0, '#ff8fb1', 'polished', 0.05); for (let i = 0; i < 8; i++) { const x = -0.96 + (i % 4) * 0.64, zz = -0.3 + Math.floor(i / 4) * 0.6; f.box(0.58, 0.12, 0.54, x, 0.75, zz, '#ffffff', 'polished'); for (let k = 0; k < 14; k++) f.add(new THREE.SphereGeometry(0.055, 6, 5).scale(1, 0.8, 1).translate(x + Math.cos(k * 2.4) * Math.sqrt(k) * 0.06, 0.84 + (k < 5 ? 0.03 : 0), zz + Math.sin(k * 2.4) * Math.sqrt(k) * 0.055), candy[(i * 2 + (k % 2)) % 7], 'polished'); } }
      for (const x of [-2.6, 2.6]) { go(x, -1.1).rod(0.03, 0.03, 1.4, 0, 0.7, 0, '#ffffff', 'polished').add(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 28).rotateX(Math.PI / 2).translate(0, 1.75, 0), '#ff4f79', 'polished'); for (let i = 0; i < 26; i++) f.add(new THREE.SphereGeometry(0.045, 6, 5).translate(Math.cos(i * 0.62) * i * 0.0145, 1.75 + Math.sin(i * 0.62) * i * 0.0145, 0.05), '#ffffff', 'polished'); }
      go(0, back + 1.8); counter(f, 3, 0, 0, '#7a1f4d', '#ffffff'); go(0, back).rack(6, 4, STOCK.bags, { seed, wood: '#ffffff' }); break;
    }
    case 'grocer':
      flank((t) => { if (t < 0) f.rack(7, 5, [...STOCK.tins, ...STOCK.drinks], { how: 'mixed', seed, gap: 0.4 }); else f.rack(7, 5, [...STOCK.boxes, ...STOCK.bags], { seed, gap: 0.4 }); });
      go(0, -5.2).aisle(4.6, seed, '#2f7a3c', 3); go(-1.95, -1.9, 0).produce(seed); for (const x of [-1.8, 0, 1.8]) go(x, back + 0.3).fridge(['#3f6b45', '#cfe6ee', '#7a4a22'], seed + x);
      go(2.3, -2).till('#2f7a3c', seed); break;
    case 'pharmacy':
      flank((t) => { f.rack(7, 5, STOCK.care, { seed: seed + t, how: 'mixed', gap: 0.4, wood: '#f1f5f3', lit: true }); });
      go(0, back).rack(6.8, 5, STOCK.care, { seed: seed + 6, gap: 0.4, wood: '#f1f5f3', lit: true }); go(0, back + 1.9); counter(f, 5, 0, 0, '#ffffff', '#33b57a');
      go(0, back + 0.42).box(0.9, 0.28, 0.06, 0, 2.6, 0, '#20c26f', 'glow').box(0.28, 0.9, 0.06, 0, 2.6, 0, '#20c26f', 'glow'); go(-1.2, -4.6).aisle(3.4, seed, '#0c7a4d', 3, 0.8, ['VITAMINS']); go(1.4, -4.6).aisle(3.4, seed + 1, '#0c7a4d', 3, 0.8, ['VITAMINS']);
      break;
    case 'florist': {
      const petals = ['#ff6f91', '#ffd23f', '#ffffff', '#c86be0', '#ff8a3c', '#e8364f', '#8fb8ff'];
      const bucket = (x: number, y: number, z: number, k: number) => { f.turned([[0, 0], [0.11, 0], [0.15, 0.3]], x, y, z, k % 2 ? '#8f9a9e' : '#54655c', 'metal', 12); for (let i = 0; i < 9; i++) { const a = i * 2.4, r = Math.sqrt(i) * 0.065, h = 0.62 + (i % 3) * 0.05; f.box(0.008, h - 0.2, 0.008, x + Math.cos(a) * r * 0.7, y + 0.2 + (h - 0.2) / 2, z + Math.sin(a) * r * 0.7, '#4f8f45'); f.add(bloom().translate(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r), petals[k % 7], 'fabric').add(new THREE.OctahedronGeometry(0.02).translate(x + Math.cos(a) * r, y + h + 0.012, z + Math.sin(a) * r), k % 7 === 1 ? '#8a4a1c' : '#f5c64f'); if (i % 3 === 0) f.add(new THREE.SphereGeometry(0.06, 6, 4).scale(1.4, 0.25, 0.7).rotateY(a).translate(x + Math.cos(a) * 0.15, y + 0.45, z + Math.sin(a) * 0.15), '#3f7a3a'); } };
      flank((t) => { for (let r = 0; r < 3; r++) { f.box(7.2, 0.05, 0.42, 0, 0.12 + r * 0.32, 1.1 - r * 0.42, '#a37c52', 'polished'); for (let i = 0; i < 9; i++) bucket(-3.2 + i * 0.8, 0.145 + r * 0.32, 1.1 - r * 0.42, i + r * 2 + seed + (t > 0 ? 3 : 0)); } });
      go(0, -4).table(2.2, 1, 0.86, '#a37c52'); for (let i = 0; i < 3; i++) bucket(-0.7 + i * 0.7, 0.86, 0, i + seed); go(0, back + 1.6); counter(f, 2.8, 0, 0, '#f7efe4', '#6b9a5b'); for (const x of [-2.2, 0, 2.2]) go(x, back + 0.4).plant(1.9, seed + x, '#c98a5f'); break;
    }
    case 'music': {
      const guitar = (x: number, y: number, z: number, c: string, electric: boolean) => { f.add(new THREE.SphereGeometry(0.19, 14, 8).scale(1, 0.9, electric ? 0.16 : 0.3).translate(x, y, z), c, 'polished').add(new THREE.SphereGeometry(0.15, 14, 8).scale(1, 0.85, electric ? 0.17 : 0.32).translate(x, y + 0.24, z), c, 'polished').box(0.05, 0.62, 0.025, x, y + 0.68, z + 0.05, '#3a2417', 'polished').box(0.08, 0.15, 0.02, x, y + 1.05, z + 0.045, c, 'polished').add(new THREE.CircleGeometry(0.055, 14).translate(x, y + 0.13, z + (electric ? 0.036 : 0.062)), '#140d08'); for (let i = -1; i < 2; i++) f.box(0.003, 1, 0.003, x + i * 0.012, y + 0.52, z + 0.068, '#e6e6e0', 'metal'); };
      flank((t) => { f.box(7.4, 2.2, 0.04, 0, 1.7, 0.04, '#6b4a34', 'polished'); for (let i = 0; i < 9; i++) guitar(-3.2 + i * 0.8, 1.35, 0.16, ['#c8641e', '#a62a1e', '#e3b36a', '#1c1e24', '#2f6f8c', '#f1e6cf'][(i + seed + (t > 0 ? 2 : 0)) % 6], t > 0); for (let i = 0; i < 5; i++) f.soft(0.6, 0.5, 0.3, -2.8 + i * 1.4, 0.25, 0.3, '#1d1b1a', 'fabric', 0.03).box(0.54, 0.06, 0.01, -2.8 + i * 1.4, 0.45, 0.455, '#c9a05a', 'metal'); });
      // Upright piano and a drum kit.
      go(-1.5, -8.6).soft(1.5, 1.2, 0.5, 0, 0.62, 0, '#1a1210', 'polished', 0.03).box(1.4, 0.05, 0.3, 0, 0.72, 0.36, '#1a1210', 'polished').box(1.24, 0.02, 0.16, 0, 0.755, 0.4, '#f7f3e8', 'polished'); for (let i = 0; i < 20; i++) if (![2, 6, 9, 13, 16].includes(i)) f.box(0.02, 0.02, 0.09, -0.58 + i * 0.061, 0.77, 0.365, '#141210', 'polished'); go(-1.5, -7.7).box(0.8, 0.06, 0.34, 0, 0.5, 0, '#3a2a22', 'fabric').box(0.06, 0.48, 0.3, -0.34, 0.24, 0, '#1a1210').box(0.06, 0.48, 0.3, 0.34, 0.24, 0, '#1a1210');
      go(1.7, -4.2).rod(0.9, 0.95, 0.12, 0, 0.06, 0, '#2a2220', 'fabric', 28); for (const [x, y, z, r, h, tilt] of [[0, 0.42, 0, 0.29, 0.38, Math.PI / 2], [-0.36, 0.75, 0, 0.16, 0.16, 0.25], [0.2, 0.85, -0.05, 0.14, 0.14, 0.25], [0.55, 0.58, 0.28, 0.2, 0.28, 0], [-0.5, 0.66, 0.35, 0.18, 0.12, 0]]) f.add(new THREE.CylinderGeometry(r, r, h, 22, 1, true).rotateX(tilt).translate(x, y, z), '#b3202c', 'polished').add(new THREE.CylinderGeometry(r * 0.98, r * 0.98, h * 1.02, 22).rotateX(tilt).translate(x, y, z), '#f2ede2', 'matte'); for (const [x, y, z] of [[-0.75, 1.25, 0], [0.7, 1.35, -0.2]]) f.add(new THREE.CylinderGeometry(0.02, 0.25, 0.03, 24).rotateX(0.2).translate(x, y, z), '#e0b04c', 'metal').rod(0.012, 0.012, y, x, y / 2, z, '#c5cbd0', 'metal');
      go(1.6, back + 1.6); counter(f, 2, 0, 0, '#3a2417', '#c8641e'); break;
    }
    case 'optician':
      flank((t) => { for (let r = 0; r < 6; r++) { f.box(7.2, 0.012, 0.16, 0, 0.75 + r * 0.26, 0.12, '#dfe9ea', 'polished'); for (let i = 0; i < 22; i++) { const x = -3.4 + i * 0.324, y = 0.8 + r * 0.26, c = ['#1c1e22', '#8a4a22', '#0f7f8c', '#c3452f', '#c9a05a', '#5a3f7a'][(i * 5 + r + seed + (t > 0 ? 1 : 0)) % 6]; for (const e of [-0.036, 0.036]) f.add(new THREE.TorusGeometry(0.029, 0.005, 5, 12).translate(x + e, y, 0.19), c, 'polished').box(0.004, 0.006, 0.12, x + e * 1.8, y + 0.01, 0.13, c, 'polished'); } } f.box(7.2, 0.03, 0.02, 0, 2.34, 0.2, '#ffffff', 'glow'); });
      for (const z of [-3, -5.6]) { go(0, z).table(1.4, 0.7, 0.74, '#ffffff'); f.box(0.4, 0.5, 0.02, 0, 1.02, 0, '#cfdde0', 'metal'); go(-1.1, z, Math.PI / 2).chair('#0f7f8c', '#c5cbd0'); go(1.1, z, -Math.PI / 2).chair('#0f7f8c', '#c5cbd0'); }
      go(0, back).box(1.3, 1.9, 0.05, 0, 1.6, 0, '#ffffff', 'glow'); for (let r = 0; r < 6; r++) for (let i = 0; i <= r; i++) { const k = 0.22 - r * 0.032; f.box(k, k * 0.22, 0.01, (i - r / 2) * k * 1.7, 2.35 - r * 0.27, 0.03, '#15181b').box(k * 0.22, k, 0.01, (i - r / 2) * k * 1.7 - k * 0.4 * ((i + r) % 3 - 1), 2.35 - r * 0.27, 0.03, '#15181b'); }
      go(2.4, back + 1.4); counter(f, 1.8, 0, 0, '#0f7f8c', '#ffffff'); break;
    case 'cafe': {
      const tea = s.name === 'Glasshouse Tea', wood = tea ? '#c9a878' : '#6b4429';
      go(0, back).rack(6.8, 4, tea ? STOCK.tins : STOCK.drinks, { how: tea ? 'tin' : 'bottle', seed, wood, lit: true, base: 1.1, gap: 0.42, size: 1.1 });
      go(0, back + 1.9).soft(5.4, 1.02, 0.7, 0, 0.51, 0, s.ground, 'polished', 0.04).soft(5.6, 0.06, 0.84, 0, 1.05, 0, wood, 'polished', 0.02).box(1.5, 0.42, 0.6, -1.7, 1.29, 0, '#dcebf0', 'glass').soft(0.8, 0.5, 0.5, 1.1, 1.33, -0.05, '#c9ced2', 'metal', 0.05).rod(0.06, 0.06, 0.2, 0.95, 1.7, -0.05, '#c98a4a', 'metal').rod(0.06, 0.06, 0.2, 1.25, 1.7, -0.05, '#c98a4a', 'metal');
      for (let i = 0; i < 12; i++) f.turned([[0, 0], [0.05, 0], [0.065, 0.03], [0.05, 0.075], [0, 0.09]], -2.25 + (i % 6) * 0.22, 1.09 + Math.floor(i / 6) * 0.18, 0.08, ['#c98a45', '#7a4322', '#e9b7a0', '#f3e2b8'][i % 4], 'matte', 10);
      for (let i = 0; i < 5; i++) f.rod(0.045, 0.035, 0.08, 0.1 + i * 0.12, 1.12, 0.2, '#ffffff', 'polished', 12);
      for (const [x, z] of [[-2.2, -2], [1.9, -2.2], [-2.3, -4.8], [0.1, -3.9], [2.2, -5.2]]) { go(x, z).rod(0.42, 0.42, 0.04, 0, 0.74, 0, wood, 'polished', 24).rod(0.03, 0.03, 0.72, 0, 0.37, 0, '#2b2f34', 'metal').rod(0.24, 0.26, 0.03, 0, 0.02, 0, '#2b2f34', 'metal', 20).rod(0.045, 0.035, 0.07, 0.14, 0.795, 0.05, '#ffffff', 'polished', 12).rod(0.08, 0.08, 0.01, 0.14, 0.766, 0.05, '#ffffff', 'polished', 16); go(x, z - 0.7).chair(s.trim, wood); go(x, z + 0.7, Math.PI).chair(s.trim, wood); }
      for (const x of [-2, 0, 2]) go(x, -3.4).rod(0.006, 0.006, 1, 0, 3.4, 0, '#22262a').add(new THREE.CylinderGeometry(0.06, 0.24, 0.2, 18, 1, true).translate(0, 2.85, 0), s.ground, 'metal').add(new THREE.SphereGeometry(0.07, 10, 8).translate(0, 2.77, 0), '#ffe2b0', 'glow');
      go(3.2, -0.9).plant(1.5, seed); break;
    }
    case 'bakery': {
      const loaf = (x: number, y: number, z: number, k: number) => { if (k % 3 === 0) f.add(new THREE.SphereGeometry(0.15, 9, 5).scale(1, 0.62, 1).translate(x, y + 0.08, z), '#b8763a').box(0.18, 0.012, 0.02, x, y + 0.172, z, '#ecd3a4').box(0.02, 0.012, 0.18, x, y + 0.172, z, '#ecd3a4'); else if (k % 3 === 1) f.add(new THREE.SphereGeometry(0.06, 8, 6).scale(1, 4.4, 1).rotateX(Math.PI / 2 - 0.2).translate(x, y + 0.09, z), '#d39a52'); else { for (let i = 0; i < 4; i++) f.add(new THREE.SphereGeometry(0.075, 6, 4).scale(1, 0.8, 1).translate(x - 0.08 + (i % 2) * 0.16, y + 0.06, z - 0.08 + (i >> 1) * 0.16), '#c98a45'); } };
      flank((t) => { for (let r = 0; r < 4; r++) { f.add(new THREE.BoxGeometry(7, 0.03, 0.44).rotateX(0.16).translate(0, 0.6 + r * 0.45, 0.26), '#a9794f', 'polished'); for (let i = 0; i < 17; i++) if ((i * 5 + r) % 9) loaf(-3.2 + i * 0.4, 0.62 + r * 0.45, 0.27, Math.floor(i / 4) + r + seed + (t > 0 ? 1 : 0)); } });
      go(0, -4.2).table(2.6, 1.2, 0.84, '#a9794f'); for (let i = 0; i < 18; i++) f.turned([[0, 0], [0.05, 0], [0.07, 0.05], [0.055, 0.1], [0, 0.13]], -1.1 + (i % 6) * 0.44, 0.84, -0.35 + Math.floor(i / 6) * 0.35, ['#e9b7a0', '#7a4322', '#f3e2b8'][Math.floor(i / 6)], 'matte', 10).add(new THREE.SphereGeometry(0.018, 5, 4).translate(-1.1 + (i % 6) * 0.44, 0.98, -0.35 + Math.floor(i / 6) * 0.35), '#c8202f', 'polished');
      go(0, back + 1.7); counter(f, 4.2, 0, 0, '#e6cfae', '#6b4429'); go(0, back + 0.1).soft(3.4, 1.9, 0.5, 0, 0.95, 0, '#8d4a32', 'matte', 0.1).add(new THREE.CircleGeometry(0.55, 20, 0, Math.PI).translate(0, 0.95, 0.26), '#ff9a3c', 'glow'); break;
    }
    case 'arcade': {
      const cab = (x: number, z: number, yaw: number, k: number) => { const c = ['#e8357a', '#2fb4ff', '#ffb01f', '#6fe07a', '#8a5bff'][k % 5]; go(x, z, yaw).soft(0.74, 1.05, 0.8, 0, 0.53, 0, '#17142a', 'polished', 0.03).soft(0.74, 0.8, 0.5, 0, 1.42, -0.14, '#17142a', 'polished', 0.03).box(0.66, 0.16, 0.04, 0, 1.9, 0.1, c, 'glow').box(0.02, 1.8, 0.82, 0.375, 0.95, 0, c, 'polished').box(0.02, 1.8, 0.82, -0.375, 0.95, 0, c, 'polished').print(screens[k % 4], 0.6, 0.48, 0, 1.45, 0.115).add(new THREE.BoxGeometry(0.68, 0.04, 0.34).rotateX(0.2).translate(0, 1.07, 0.28), '#2a2542', 'polished').rod(0.01, 0.01, 0.1, -0.18, 1.14, 0.28, '#d6d9dd', 'metal').add(new THREE.SphereGeometry(0.03, 8, 6).translate(-0.18, 1.2, 0.28), '#ff3344', 'polished'); for (let i = 0; i < 4; i++) f.rod(0.022, 0.022, 0.02, 0.05 + i * 0.07, 1.1, 0.27, ['#ffdf3f', '#4ac4e8', '#ff4f79', '#8ad15a'][i], 'glow', 10); };
      for (const t of [-1, 1]) for (let i = 0; i < 9; i++) cab(t * 3.2, -1.6 - i * 0.98, -t * Math.PI / 2, i + seed + (t > 0 ? 3 : 0));
      go(0, -2.6).box(1.6, 1.86, 0.06, 0, 0.93, 0, '#17142a', 'polished').print(sign, 1.5, 0.375, 0, 1.5, 0.035).print(screens[2], 1.2, 0.7, 0, 0.8, 0.035);
      for (let i = 0; i < 4; i++) { cab(-0.42, -3 - i * 1.5, -Math.PI / 2, i + 2); cab(0.42, -3 - i * 1.5, Math.PI / 2, i + 4); }
      flank(() => { for (const y of [3.2, 3.3]) f.box(10.4, 0.03, 0.03, 0, y, 0.06, y > 3.25 ? '#ff4fa3' : '#4ad8ff', 'glow'); }); break;
    }
    case 'pets':
      flank((t) => { if (t < 0) for (let i = 0; i < 8; i++) { const x = -2.7 + (i % 4) * 1.8, y = 0.7 + Math.floor(i / 4) * 0.9; f.box(1.6, 0.06, 0.55, x, y - 0.03, 0.3, '#3a4a46').box(1.5, 0.6, 0.02, x, y + 0.32, 0.06, '#2a8fb0', 'glow').box(1.54, 0.66, 0.5, x, y + 0.33, 0.31, '#bfe9f4', 'glass').box(1.5, 0.06, 0.46, x, y + 0.03, 0.31, '#d8c08a'); for (let k = 0; k < 6; k++) f.add(new THREE.SphereGeometry(0.05, 7, 5).scale(1.6, 0.9, 0.5).translate(x - 0.6 + k * 0.23, y + 0.18 + ((k * 7 + i) % 5) * 0.08, 0.25 + (k % 3) * 0.08), ['#ff8a3c', '#ffd23f', '#e8364f', '#e9f2ff'][(k + i) % 4], 'polished').add(new THREE.ConeGeometry(0.02, 0.18 + (k % 3) * 0.08, 5).translate(x - 0.5 + k * 0.24, y + 0.14, 0.14), '#3f8f4a'); } else f.rack(7, 4, [...STOCK.bags, ...STOCK.tins], { how: 'mixed', seed, size: 1.2, wood: '#a9794f', gap: 0.46 }); });
      for (const [x, z, c] of [[-1.4, -3.2, '#c3452f'], [0.4, -3.2, '#2f5d8c'], [-0.6, -6, '#6b9a5b']] as const) go(x, z).box(0.9, 0.6, 1, 0, 0.32, 0, '#e8d5b0').add(new THREE.CylinderGeometry(0.02, 0.74, 0.5, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.1).translate(0, 0.86, 0), c).add(new THREE.CircleGeometry(0.2, 18).scale(1, 1.2, 1).translate(0, 0.3, 0.506), '#2a1d14').rod(0.16, 0.13, 0.08, 0.6, 0.04, 0.6, c, 'polished', 16);
      go(1.6, -6).soft(0.9, 0.18, 0.7, 0, 0.1, 0, '#c9a78a', 'fabric', 0.09).soft(0.66, 0.1, 0.46, 0, 0.19, 0, '#f3ead8', 'fabric', 0.05); go(0, back + 1.6); counter(f, 3, 0, 0, '#2a3d66', '#f4d35e'); break;
    case 'luggage': {
      const bag = (x: number, y: number, z: number, k: number, c: string) => { f.soft(0.42 * k, 0.62 * k, 0.26 * k, x, y + 0.38 * k, z, c, 'polished', 0.05 * k); for (let i = -2; i <= 2; i++) f.box(0.012, 0.56 * k, 0.012, x + i * 0.075 * k, y + 0.38 * k, z + 0.131 * k, '#ffffff', 'polished'); for (const s2 of [-1, 1]) f.box(0.014, 0.3 * k, 0.014, x + s2 * 0.09 * k, y + 0.83 * k, z - 0.06 * k, '#c5cbd0', 'metal').rod(0.03 * k, 0.03 * k, 0.03, x + s2 * 0.15 * k, y + 0.03 * k, z, '#22252a', 'matte', 8); f.box(0.2 * k, 0.025, 0.03, x, y + 0.98 * k, z - 0.06 * k, '#22252a'); };
      flank((t) => { for (let r = 0; r < 3; r++) { f.box(7.3, 0.04, 0.5, 0, 0.1 + r * 0.92, 0.28, '#6d6558', 'polished'); for (let i = 0; i < 11; i++) bag(-3.3 + i * 0.66, 0.12 + r * 0.92, 0.3, 0.72 + ((i + r) % 3) * 0.08, ['#c3452f', '#2f5d8c', '#d9a441', '#3f6b4f', '#22252a', '#d8d2c6'][(i + r * 2 + seed + (t > 0 ? 3 : 0)) % 6]); } });
      for (const z of [-3, -5.8]) { go(0, z).rod(1, 1.05, 0.2, 0, 0.1, 0, '#d9dcde', 'polished', 28); for (let i = 0; i < 3; i++) bag(-0.5 + i * 0.5, 0.2, (i % 2) * 0.3, 0.8 + i * 0.16, ['#c3452f', '#d9a441', '#2f5d8c'][i]); }
      go(0, back + 1.5); counter(f, 2.6, 0, 0, '#22252a', '#c3452f'); break;
    }
  }
}

export function buildMall(label: string | undefined, seed: number): InteriorSceneHandle {
  const group = new THREE.Group();
  group.name = 'Mall';
  const textures: THREE.Texture[] = [], walls: Wall[] = [], sheet = new PrintSheet(2048, 2048);
  const signs = [...SHOPS, ...KITCHENS].map((s) => sheet.add(512, 128, (ctx, w, h) => {
    if (s.making === 'letters') { ctx.fillStyle = s.ground; ctx.fillRect(0, 0, w, h); }
    paintSign(ctx, w, h, s.name, { making: s.making, face: s.face, ground: s.ground, ink: s.ink, trim: s.trim, motif: s.icon, stretch: 1.2, ...s.more });
  }));
  const boards = NOTICES.map((n, i) => sheet.add(256, 384, (ctx, w, h) => paintBoard(ctx, w, h, n, i)));
  const screens = [0, 1, 2, 3].map((k) => sheet.add(256, 144, (ctx, w, h) => paintScreen(ctx, w, h, k)));
  const guide = sheet.add(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#f4f0e6'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#1d3b36'; ctx.fillRect(0, 0, w, 58);
    letter(ctx, 'YOU ARE HERE', w / 2, 30, w * 0.7, 26, { face: 'oswald', ink: '#f4f0e6', track: 0.1 });
    SHOPS.forEach((s, i) => { const x = i % 2 ? 268 : 14, y = 74 + Math.floor(i / 2) * 22; panel(ctx, x, y - 8, 16, 16, 3, i < 14 ? '#c86b3c' : '#2f6f8c'); letter(ctx, String(i + 1), x + 8, y, 12, 9, { face: 'oswald', ink: '#fff' }); letter(ctx, s.name, x + 24, y, 190, 12, { face: 'josefin-sans', ink: '#2a2a28', align: 'left' }); });
  });
  // Which shop stands where turns with the seed, so two malls are not the same mall.
  const order = SHOPS.map((_, i) => (i + seed * 5) % SHOPS.length);

  const tile = repeating(512, (ctx, size) => {
    ctx.fillStyle = '#e9e3d8'; ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) { const v = Math.sin(i * 91.7) * 43758.5, u = v - Math.floor(v); ctx.fillStyle = ['#cfc4b2', '#b9a88e', '#f7f3ea', '#a4988a', '#d9b99a'][i % 5]; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.arc((i * 137.5) % size, u * size, 1 + (i % 4) * 0.8, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.strokeStyle = '#b7ab98'; ctx.lineWidth = 3; ctx.strokeRect(0, 0, size, size); ctx.fillStyle = '#7f6a52';
    for (const [x, y] of [[0, 0], [size, 0], [0, size], [size, size]]) { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-34, -34, 68, 68); ctx.restore(); }
  });
  const boards2 = repeating(512, (ctx) => {
    for (let r = 0; r < 8; r++) for (let c = -1; c < 3; c++) { const x = c * 256 + ((r * 97) % 256), v = ((r * 7 + c * 13 + 30) % 9) / 9; ctx.fillStyle = `hsl(32 12% ${78 + v * 15}%)`; ctx.fillRect(x, r * 64, 254, 62); ctx.strokeStyle = 'rgba(70,45,25,.16)'; for (let g = 0; g < 7; g++) { ctx.beginPath(); ctx.moveTo(x, r * 64 + 6 + g * 8); ctx.bezierCurveTo(x + 80, r * 64 + 2 + g * 9, x + 160, r * 64 + 12 + g * 7, x + 254, r * 64 + 6 + g * 8); ctx.stroke(); } }
  });
  textures.push(tile, boards2);
  const stone = new Slabs(2), planks = new Slabs(1.6), plain = new Slabs(0.5);
  const back = -D / 2, front = D / 2, X = W / 2;
  stone.add('up', W, D, 0, 0, 0);
  for (const s of [-1, 1]) stone.add('up', HALL - WELL, D - 16, s * (HALL + WELL) / 2, UPPER, 0);
  stone.add('up', WELL * 2, 8, 0, UPPER, front - 4).add('up', WELL * 2, 4, 0, UPPER, 2);
  for (const s of [-1, 1]) stone.add('up', HALL - WELL, 8, s * (HALL + WELL) / 2, UPPER, front - 4).add('up', HALL - WELL, 8, s * (HALL + WELL) / 2, UPPER, back + 4);
  for (const s of [-1, 1]) for (const y of [0, UPPER]) plain.add(s > 0 ? '-x' : '+x', D, FLOOR, s * X, y + FLOOR / 2, 0, '#efe9de');
  plain.add('+z', W, FLOOR * 2 + 3, 0, FLOOR + 1.5, back, '#e8e0d0').add('-z', W, FLOOR * 2 + 3, 0, FLOOR + 1.5, front, '#efe9de');

  const shell = new Furnisher(sheet);
  const lights = [[0, 8.6, 22], [0, 8.6, 2], [0, 8.6, -20], [-18, 3.6, 14], [18, 3.6, -8]] as const;
  for (const [x, y, z] of lights) { const l = new THREE.PointLight('#fff1dc', 9, 46, 1.15); l.position.set(x, y, z); group.add(l); }

  // ---- shops: one furnisher for every run of two or three, so what is off screen is not drawn
  const crowd = new Crowd(group);
  for (let floor = 0; floor < 2; floor++) for (const s of [-1, 1] as const) {
    let f = new Furnisher(sheet);
    for (let i = 0; i < 7; i++) {
      const n = floor * 14 + (s > 0 ? 7 : 0) + i, id = order[n], it = SHOPS[id], z = FIRST - UNIT / 2 - i * UNIT, y = floor * UPPER, yaw = s > 0 ? -Math.PI / 2 : Math.PI / 2, go = along(f, s * HALL, y, z, yaw);
      const wood = /cafe|books|fashion|home|outdoor|music|bakery|florist|luggage/.test(it.trade);
      (wood ? planks : stone).add('up', DEEP, UNIT, s * (HALL + DEEP / 2), y + 0.015, z, it.floor);
      const high = FLOOR - 0.75;
      plain.add('down', DEEP, UNIT, s * (HALL + DEEP / 2), y + high, z, it.trade === 'arcade' || it.trade === 'jewels' ? '#201c2c' : '#f6f3ec');
      for (const t of [-1, 1] as const) plain.add(t > 0 ? '-z' : '+z', DEEP, high, s * (HALL + DEEP / 2), y + high / 2, z + t * (UNIT / 2 - 0.12), it.wall);
      plain.add(s > 0 ? '-x' : '+x', UNIT, high, s * (HALL + DEEP - 0.05), y + high / 2, z, it.wall);
      // Front: piers, fascia, glass and an open doorway.
      go(0, 0).box(UNIT, 1.25, 0.3, 0, high + 0.12, 0, it.ground, 'polished').print(signs[id], 4.6, 1.15, 0, high + 0.12, 0.16).box(UNIT, 0.05, 0.36, 0, high - 0.52, 0, it.trim, 'metal');
      for (const t of [-1, 1]) f.box(0.34, high, 0.42, t * (UNIT / 2 - 0.17), high / 2, 0, '#e9e2d4', 'polished').box(2.1, 0.34, 0.12, t * 2.5, 0.17, 0, it.trim, 'polished').box(2.1, high - 0.9, 0.02, t * 2.5, (high - 0.55) / 2 + 0.17, 0, '#d3e8ee', 'glass').box(0.06, high - 0.5, 0.1, t * 1.43, (high - 0.5) / 2, 0, '#30353a', 'metal');
      for (let k = 0; k < 6; k++) go(k % 2 ? 1.9 : -1.9, -2 - (k >> 1) * 3.2).rod(0.13, 0.13, 0.02, 0, high - 0.02, 0, '#fff3dc', 'glow', 14).rod(0.16, 0.16, 0.012, 0, high - 0.012, 0, '#c5cbd0', 'metal', 14);
      go(0, -DEEP + 0.07).print(signs[id], 3, 0.75, 0, high - 0.62, 0.012).box(3.1, 0.82, 0.02, 0, high - 0.62, 0, it.trim, 'metal').box(UNIT, 0.1, 0.05, 0, high - 0.05, 0, it.trim, 'polished');
      for (const t of [-1, 1]) { go(t * (UNIT / 2 - 0.14), -DEEP / 2, -t * Math.PI / 2).box(DEEP, 0.1, 0.05, 0, high - 0.05, 0, it.trim, 'polished').box(DEEP, 0.14, 0.03, 0, 0.07, 0, it.trim, 'polished').box(DEEP, 0.9, 0.02, 0, high - 0.62, 0, it.ground); for (const u of [-3.4, 0, 3.4]) f.print(signs[id], 2.4, 0.6, u, high - 0.62, 0.02); }
      fitOut(f, go, it, n + seed, screens, signs[id]);
      const a = s * HALL, b = s * (HALL + DEEP), lo = Math.min(a, b), hi = Math.max(a, b);
      walls.push([lo, z + UNIT / 2 - 0.12, hi, z + UNIT / 2 + 0.12, y, y + 4]);
      if (i === 6) walls.push([lo, z - UNIT / 2 - 0.12, hi, z - UNIT / 2 + 0.12, y, y + 4]);
      for (const t of [-1, 1]) walls.push([a - 0.1, Math.min(z + t * 1.43, z + t * 4), a + 0.1, Math.max(z + t * 1.43, z + t * 4), y, y + 4]);
      if (i === 2 || i === 4 || i === 6) { finish(f, `${floor}${s}${i}`); f = new Furnisher(sheet); }
      if ((i * 3 + floor * 2 + (s > 0 ? 1 : 0)) % 4 === 0) crowd.add(s * (HALL + DEEP - 1.9), y, z + 0.6, s > 0 ? -Math.PI / 2 : Math.PI / 2, 'serve', { top: it.ground });
    }
  }
  function finish(f: Furnisher, name: string) { const g = new THREE.Group(); g.name = `Shops ${name}`; f.finish(g, textures); group.add(g); }

  // ---- concourse
  const f = shell, brass = '#b88a45', pale = '#f4efe4';
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) f.at(s * WELL, 0, 29 - i * 8.4).column(UPPER * 2 + 0.9, 0.3, pale, brass);
    // Gallery edge, balustrade and handrail; a gap where the escalator lands.
    for (const [z0, z1] of s > 0 ? [[30, 4], [0, -9.4], [-13, -30]] : [[30, 14.4], [10.8, 4], [0, -30]]) {
      const l = z0 - z1, m = (z0 + z1) / 2;
      f.at(s * WELL, UPPER, m).box(0.02, 0.95, l, 0, 0.55, 0, '#cfe6ee', 'glass').box(0.07, 0.05, l, 0, 1.06, 0, brass, 'metal');
      walls.push([s * WELL - 0.05, z1, s * WELL + 0.05, z0, UPPER, UPPER + 2]);
    }
    f.at(s * WELL, UPPER, 0).box(0.3, 0.6, 60, 0, -0.3, 0, pale, 'polished').box(0.04, 0.06, 60, -s * 0.17, -0.5, 0, '#ffe3b0', 'glow');
    f.at(s * (HALL + WELL) / 2, UPPER, 0).box(HALL - WELL, 0.12, D, 0, -0.12, 0, pale);
    for (let i = 0; i < 15; i++) f.at(s * (HALL + WELL) / 2, UPPER - 0.19, 28 - i * 4).add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 20), '#fff1d6', 'glow').at(s * (HALL + WELL) / 2, UPPER * 2 - 0.02, 28 - i * 4).add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 20), '#fff1d6', 'glow');
    f.at(s * (HALL + WELL) / 2, UPPER * 2 + 0.06, 0).box(HALL - WELL + 0.6, 0.12, D, 0, 0, 0, pale);
    // Planters with seats round them down the middle.
    for (const z of [25, 9, -4, -17]) { f.at(s * 3.4, 0, z).soft(2.6, 0.5, 1.2, 0, 0.25, 0, '#d9cdb8', 'polished', 0.1).box(2.3, 0.06, 0.9, 0, 0.5, 0, '#4a3826'); for (const x of [-0.7, 0.1, 0.8]) f.at(s * 3.4 + x, 0.34, z).plant(1.5 + Math.abs(x) * 0.5, z + x * 7, '#d9cdb8'); f.at(s * 3.4, 0, z + 1.2).bench(2.2); walls.push([s * 3.4 - 1.3, z - 0.6, s * 3.4 + 1.3, z + 0.6, 0, 1]); }
    // Printed boards.
    for (let i = 0; i < 4; i++) { const z = 21 - i * 12, k = i + (s > 0 ? 4 : 0); f.at(s * 9.7, 0, z).box(1.16, 2, 0.14, 0, 1.12, 0, '#2b3036', 'metal').box(1.3, 0.1, 0.5, 0, 0.05, 0, '#2b3036', 'metal').print(boards[k], 1.06, 1.6, 0, 1.2, 0.075).print(boards[(k + 3) % 8], 1.06, 1.6, 0, 1.2, -0.075, Math.PI); walls.push([s * 9.7 - 0.6, z - 0.2, s * 9.7 + 0.6, z + 0.2, 0, 2]); }
    // Hanging banners.
    for (let i = 0; i < 4; i++) f.at(s * 5.2, 0, 26 - i * 12.5).print(boards[(i * 3 + (s > 0 ? 1 : 0)) % 8], 1.5, 2.3, 0, 8.4, 0.01).print(boards[(i * 3 + (s > 0 ? 1 : 0)) % 8], 1.5, 2.3, 0, 8.4, -0.01, Math.PI).box(1.6, 0.04, 0.04, 0, 9.57, 0, brass, 'metal');
  }
  // Bridges, front gallery and the glazed vault.
  for (const [z, d] of [[2, 4], [front - 4, 8]]) { f.at(0, UPPER, z).box(WELL * 2, 0.4, d - 0.1, 0, -0.23, 0, pale, 'polished'); for (const t of d > 6 ? [-1] : [-1, 1]) { f.box(WELL * 2, 0.95, 0.02, 0, 0.55, t * d / 2, '#cfe6ee', 'glass').box(WELL * 2, 0.05, 0.07, 0, 1.06, t * d / 2, brass, 'metal'); walls.push([-WELL, z + t * d / 2 - 0.05, WELL, z + t * d / 2 + 0.05, UPPER, UPPER + 2]); } }
  for (let i = 0; i <= 18; i++) {
    const z = 34 - i * 3.9;
    f.at(0, UPPER * 2 + 0.05, z).add(new THREE.TorusGeometry(WELL + 0.2, 0.1, 6, 28, Math.PI).scale(1, 0.36, 1), '#e9e6de', 'metal');
  }
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; f.at(Math.cos(a) * (WELL + 0.2), UPPER * 2 + 0.05 + Math.sin(a) * (WELL + 0.2) * 0.36, -1).box(0.06, 0.06, D - 2, 0, 0, 0, '#e9e6de', 'metal'); }
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(WELL + 0.35, WELL + 0.35, D, 24, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).scale(1, 0.36, 1).translate(0, UPPER * 2 + 0.05, 0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: skyTexture(textures) }));
  group.add(sky);

  // ---- escalators, treads carried by a moving texture
  const treads = repeating(64, (ctx, size) => { ctx.fillStyle = '#6d7379'; ctx.fillRect(0, 0, size, size); ctx.fillStyle = '#3d4247'; for (let x = 0; x < size; x += 8) ctx.fillRect(x, 0, 3, size); ctx.fillStyle = '#f2c84b'; ctx.fillRect(0, 0, size, 5); ctx.fillStyle = '#1b1e21'; ctx.fillRect(0, 5, size, 8); });
  textures.push(treads);
  const ramps = [{ x: 7.1, foot: 1, head: -9.4 }, { x: -7.1, foot: 24.8, head: 14.4 }], tread = new THREE.MeshStandardMaterial({ map: treads, roughness: 0.5, metalness: 0.3 });
  for (const { x, foot, head } of ramps) {
    const l = foot - head, slope = Math.hypot(l, UPPER), a = Math.atan2(UPPER, l), belt = new THREE.PlaneGeometry(1.1, slope), uv = belt.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * slope / 0.4);
    const mesh = new THREE.Mesh(belt.rotateX(-Math.PI / 2 + a), tread);
    mesh.position.set(x, UPPER / 2 + 0.03, (foot + head) / 2);
    group.add(mesh);
    for (const t of [-0.72, 0.72]) f.at(x + t, UPPER / 2, (foot + head) / 2).add(new THREE.BoxGeometry(0.22, 0.5, slope).rotateX(a).translate(0, -0.1, 0), '#c3c9cd', 'metal').add(new THREE.BoxGeometry(0.03, 0.8, slope).rotateX(a).translate(0, 0.6, 0), '#cfe6ee', 'glass').add(new THREE.BoxGeometry(0.09, 0.07, slope + 0.4).rotateX(a).translate(0, 1.02, 0), '#17191b').add(new THREE.BoxGeometry(0.02, 0.03, slope).rotateX(a).translate(t > 0 ? -0.12 : 0.12, 0.14, 0), '#ffe3b0', 'glow');
    f.at(x, UPPER / 2 - 0.45, (foot + head) / 2).add(new THREE.BoxGeometry(1.6, 0.4, slope - 0.5).rotateX(a), '#dcd6ca', 'polished');
    f.at((x + Math.sign(x) * WELL) / 2, UPPER, head - 1.8).box(WELL - Math.abs(x) + 1.7, 0.3, 3.6, -Math.sign(x) * 0.4, -0.14, 0, '#dcd6ca', 'polished').box(WELL - Math.abs(x) + 1.7, 0.95, 0.02, -Math.sign(x) * 0.4, 0.55, -1.8, '#cfe6ee', 'glass').box(0.02, 0.95, 3.6, -Math.sign(x) * 1.9, 0.55, 0, '#cfe6ee', 'glass');
    for (const t of [-0.82, 0.82]) walls.push([x + t - 0.08, head, x + t + 0.08, foot, 0, UPPER + 1.5]);
    walls.push([x - 0.8, head - 0.1, x + 0.8, head + 2, 0, 2.2]);
    // Rails of the landing at the top.
    walls.push([Math.min(x - 1.8, x + 1.8), head - 3.65, Math.max(x - 1.8, x + 1.8), head - 3.55, UPPER, UPPER + 1.5]);
    walls.push([Math.sign(x) * 5.4 - 0.05, head - 3.6, Math.sign(x) * 5.4 + 0.05, head, UPPER, UPPER + 1.5]);
  }

  // ---- information desk and guide boards
  f.at(0, 0, 17); f.reception(3, '#efe6d6', '#6b4a30'); f.at(0, 0, 17).print(guide, 2.2, 1.65, 0, 2.7, -0.3).print(guide, 2.2, 1.65, 0, 2.7, -0.34, Math.PI).box(2.3, 1.75, 0.03, 0, 2.7, -0.32, '#1d3b36', 'polished').box(0.06, 1.9, 0.06, -0.9, 0.95, -0.32, brass, 'metal').box(0.06, 1.9, 0.06, 0.9, 0.95, -0.32, brass, 'metal');
  walls.push([-1.6, 16.6, 1.6, 17.4, 0, 1.2]);
  crowd.add(0, 0, 15.9, 0, 'stand', { top: '#1d3b36' });

  // ---- food hall under the far gallery
  KITCHENS.forEach((k, i) => {
    const x = (i - 1) * 14;
    f.at(x, 0, back + 0.1).box(13, 4.6, 0.1, 0, 2.3, 0, k.wall).box(12.6, 1.4, 1.2, 0, 3.7, 1.4, k.ground, 'polished').print(signs[SHOPS.length + i], 5.2, 1.3, 0, 3.7, 2.02);
    f.at(x, 0, back + 3).soft(11, 1.05, 0.8, 0, 0.53, 0, k.ground, 'polished', 0.05).soft(11.2, 0.06, 0.95, 0, 1.08, 0, '#e9e2d4', 'polished', 0.02).box(4, 0.5, 0.6, -2.6, 1.36, 0, '#dcebf0', 'glass');
    for (let m = 0; m < 4; m++) f.box(1.5, 0.9, 0.05, -3 + m * 2, 2.45, -1.2, '#1c1f22', 'polished').add(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 20).rotateX(Math.PI / 2).translate(-3.3 + m * 2, 2.45, -1.16), '#f7f3ea', 'glow').add(new THREE.SphereGeometry(0.2, 12, 8).scale(1, 0.8, 0.3).translate(-3.3 + m * 2, 2.45, -1.13), ['#c8641e', '#e9b54a', '#7a4322', '#a62a1e'][(m + i) % 4], 'glow').box(0.5, 0.05, 0.02, -2.65 + m * 2, 2.6, -1.16, '#ffffff', 'glow').box(0.36, 0.04, 0.02, -2.72 + m * 2, 2.48, -1.16, k.trim, 'glow');
    for (let m = 0; m < 10; m++) f.turned([[0, 0], [0.09, 0], [0.15, 0.07]], -4.3 + m * 0.38, 1.12, 0, '#ffffff', 'polished', 12).add(new THREE.SphereGeometry(0.11, 8, 5).scale(1, 0.4, 1).translate(-4.3 + m * 0.38, 1.18, 0), ['#c8641e', '#e9b54a', '#6b9a3c', '#a62a1e'][(m + i) % 4]);
    f.box(3, 0.9, 0.7, 2.6, 0.45, -1.6, '#b9bfc4', 'metal').box(3.2, 0.5, 0.9, 2.6, 2.1, -1.6, '#c9ced2', 'metal').rod(0.24, 0.2, 0.3, 2, 1.05, -1.6, '#3a3f45', 'metal').rod(0.28, 0.2, 0.12, 3, 0.96, -1.6, '#22252a', 'metal');
    crowd.add(x + (i - 1) * 1.5, 0, back + 2, 0, 'serve', { top: k.trim });
  });
  walls.push([-X, back, X, back + 3.5, 0, 4]);
  for (let i = 0; i < 12; i++) { const x = -16.5 + (i % 6) * 6.6, z = back + 6 + Math.floor(i / 6) * 3; f.at(x, 0, z).soft(1.6, 0.05, 0.8, 0, 0.74, 0, '#d9b98a', 'polished', 0.02).rod(0.05, 0.05, 0.72, 0, 0.37, 0, '#2b2f34', 'metal').box(0.7, 0.03, 0.5, 0, 0.02, 0, '#2b2f34', 'metal'); for (const [dx, dz] of [[-0.42, -0.72], [0.42, -0.72], [-0.42, 0.72], [0.42, 0.72]]) f.at(x + dx, 0, z + dz, dz > 0 ? Math.PI : 0).chair(['#c86b3c', '#2f6f8c', '#6b9a5b'][(i + (dx > 0 ? 1 : 0)) % 3], '#d9b98a'); }
  crowd.add(-9.9 + 0.42, 0, back + 5.28, 0, 'sit'); crowd.add(3.3 - 0.42, 0, back + 6.72, Math.PI, 'sit'); crowd.add(3.3 + 0.42, 0, back + 5.28, 0, 'sit');

  const loop = (dx: number, dz: number): Array<[number, number]> => [[dx - 1, 27 + dz], [dx, 8 + dz], [-dx * 0.2, -11 + dz], [-dx, -24 + dz], [-dx, 6 + dz]];
  crowd.add(5.4, 0, 20, 0, 'browse', { route: loop(5.6, 0) }); crowd.add(-6, 0, 5, 0, 'browse', { route: loop(-5.6, 1.5) });
  for (const s of [-1, 1]) crowd.add(s * 11, UPPER, 8 * s, 0, 'browse', { route: [[s * 11, 24], [s * 11.6, 4], [s * 10.4, -22]] });
  crowd.add(1.2, 0, 28, 2.5, 'stand'); crowd.add(2, 0, 27.4, -0.8, 'stand');

  addWayOut(group, f, W, D, { door: true, windows: true, exitSign: true, frame: '#2b3036' }, textures);
  finish(f, 'concourse');
  group.add(stone.mesh(tile, 0.32), planks.mesh(boards2, 0.6), plain.mesh(plainTexture(textures), 0.9));

  return venueHandle({
    type: 'mall', group, W, D, walls, textures,
    labels: [`Ground floor · ${label || 'Galleria'}`, 'Level 1 · Galleries'], heights: [0, UPPER],
    floorAt: (x, z, y) => {
      for (const { x: rx, foot, head } of ramps) if (Math.abs(x - rx) < 0.8) {
        if (z <= foot && z >= head) { const h = ((foot - z) / (foot - head)) * UPPER; if (y > h - 1.3) return h; }
        else if (z < head && z > head - 3.6 && y > UPPER * 0.6) return UPPER;
      }
      if (y < UPPER * 0.55) return 0;
      if (Math.abs(x) >= WELL - 0.3 || (z > 0 && z < 4) || z > front - 8) return UPPER;
      for (const { x: rx, head } of ramps) if (Math.sign(x) === Math.sign(rx) && Math.abs(x) > 5.2 && z < head && z > head - 3.6) return UPPER;
      return 0;
    },
    update: (time) => { crowd.update(time); treads.offset.y = (time * 1.1) % 1; },
  });
}

function skyTexture(textures: THREE.Texture[]): THREE.Texture {
  const t = repeating(256, (ctx, s) => { ctx.fillStyle = grade(ctx, 0, 0, s, 0, '#a9cbe6', '#e3eef4', '#a9cbe6'); ctx.fillRect(0, 0, s, s); ctx.fillStyle = 'rgba(255,255,255,.5)'; for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.ellipse((i * 83) % s, (i * 47) % s, 34, 9, 0.3, 0, 7); ctx.fill(); } });
  textures.push(t);
  return t;
}
function plainTexture(textures: THREE.Texture[]): THREE.Texture {
  const t = repeating(64, (ctx, s) => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, s, s); for (let i = 0; i < 220; i++) { ctx.fillStyle = `rgba(90,80,70,${0.006 + (i % 3) * 0.004})`; ctx.fillRect((i * 37) % s, (i * 53) % s, 2, 2); } });
  textures.push(t);
  return t;
}

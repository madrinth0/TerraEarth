import * as THREE from 'three';
import { grade, inCell, letter, motif, paintedTexture, panel, seeded, type Ctx, type Motif } from './signage';

/**
 * The things shops sell. One sheet holds the printed front of every packet, tin, bottle, book and
 * box, so a shelf of a few hundred different-looking goods is still a single draw call.
 */
const COLUMNS = 8, CELL = 128;
type Design = readonly [name: string, face: string, ground: string, ink: string, accent: string];

const BOXES: Design[] = [
  ['Harvest Hoops', 'shrikhand', '#e8a427', '#5b2210', '#fff1c9'], ['Oat Orchard', 'zilla-slab', '#f0e6cf', '#4c5b2b', '#b7472a'], ['Cocoa Comets', 'bangers', '#3d2016', '#ffd35a', '#c8662b'], ['Morning Mill', 'dm-serif-display', '#2f5d7c', '#fff6e3', '#f0b94a'],
  ['Butter Snaps', 'lobster', '#c73a2e', '#fff0c4', '#f5c64f'], ['Ginger Rounds', 'abril-fatface', '#8a4a22', '#ffe9c2', '#e59a45'], ['Rice Pillows', 'fredoka-one', '#cfe6f2', '#24557c', '#ffffff'], ['Honey Clusters', 'righteous', '#f6cf4b', '#6a3510', '#fff7dc'],
];
const BAGS: Design[] = [
  ['Crackle Creek', 'anton', '#1e6b4a', '#ffffff', '#f4c93f'], ['Salt Harbour', 'oswald', '#2a6fb0', '#ffffff', '#cfe8f7'], ['Chilli Kites', 'bungee', '#c0261e', '#ffe15a', '#ff8a2a'], ['Cheddar Puffs', 'titan-one', '#f08a1c', '#ffffff', '#ffd95e'],
  ['Nut Parade', 'alfa-slab-one', '#6a4526', '#ffe8b8', '#d79b4d'], ['Pop Lantern', 'monoton', '#5a2f86', '#ffe9ff', '#ff9ed4'], ['Sour Loops', 'rubik-mono-one', '#7ac231', '#20340d', '#f7ff6d'], ['Toffee Drift', 'pacifico', '#e6c79a', '#6b2f13', '#fff4e0'],
];
const TINS: Design[] = [
  ['Vine Tomatoes', 'dm-serif-display', '#b9271f', '#fff4dc', '#5f8f34'], ['Garden Peas', 'josefin-sans', '#3f7d3a', '#f6fbe8', '#a9d46a'], ['Sweetcorn', 'fredoka-one', '#f3c531', '#2e5a2a', '#fff3b8'], ['Baked Beans', 'archivo-black', '#1c7f86', '#ffffff', '#e8803a'],
  ['Peach Halves', 'lobster', '#f6b27a', '#7d2a24', '#fff0de'], ['Tuna Flakes', 'oswald', '#16406b', '#ffffff', '#8fc4dc'], ['Coconut Milk', 'poiret-one', '#f4f1e8', '#3c4a3a', '#7b5a3c'], ['Olive Grove', 'cinzel', '#5b6a2c', '#f2ecd0', '#c9b458'],
];
const DRINKS: Design[] = [
  ['Fizzmoor', 'righteous', '#d4263a', '#ffffff', '#ffb8bd'], ['Lemon Pier', 'shrikhand', '#ffe14d', '#1f6b52', '#ffffff'], ['Black Cherry', 'abril-fatface', '#4a1230', '#ffd9e6', '#c33a68'], ['Ginger Root', 'special-elite', '#c98b3a', '#2b1a0c', '#f7e0b0'],
  ['Alpine Still', 'josefin-sans', '#cbe6f3', '#1d4d78', '#ffffff'], ['Orange Press', 'titan-one', '#f5861f', '#ffffff', '#ffd27a'], ['Iced Tea', 'great-vibes', '#8a5a2c', '#fff0d2', '#7fae4a'], ['Cold Brew', 'bebas-neue', '#17181b', '#e8d3b0', '#8c5a35'],
];
const BOOKS: Design[] = [
  ['The Salt Road', 'cinzel', '#c89a5b', '#2d1c10', '#7a3b22'], ['Night Orchard', 'playfair-display', '#1b2748', '#f1e3b4', '#5d86b8'], ['A Map of Rain', 'poiret-one', '#a9c0cb', '#1f3340', '#ffffff'], ['Small Engines', 'bebas-neue', '#d8452f', '#fff3df', '#24201e'],
  ['The Ninth Bell', 'abril-fatface', '#3c1f3f', '#f3c56a', '#a14e78'], ['Paper Harbour', 'dm-serif-display', '#f1e4d0', '#28475c', '#d1694a'], ['Winter Bees', 'zilla-slab', '#e6eef0', '#a56a15', '#f0b838'], ['Letters to Mars', 'orbitron', '#9a3b22', '#ffe6c9', '#f09b5a'],
  ['The Clockmaker', 'cinzel', '#223530', '#d9b46a', '#6d8f7e'], ['Quiet Rivers', 'josefin-sans', '#5f8f94', '#ffffff', '#c7e0dc'], ['Bread & Stone', 'special-elite', '#d7bd92', '#3e2a1c', '#8c5b36'], ['Under Glass', 'unica-one', '#2c6a58', '#e8fff2', '#8ed3a6'],
  ['The Long Ferry', 'oswald', '#284d7a', '#ffffff', '#f2a65a'], ['Wild Tables', 'permanent-marker', '#f4efe2', '#3b6a3a', '#dd5b3c'], ['Owl & Ember', 'lobster', '#5a2618', '#ffcf87', '#e36a2c'], ['Last Tram Home', 'anton', '#f2b632', '#1a1c22', '#c73a30'],
];
const CARE: Design[] = [
  ['Calm Balm', 'pacifico', '#d9ead8', '#335c46', '#8cc0a0'], ['Sea Mineral', 'josefin-sans', '#e6f3f6', '#1c6a86', '#62b5c9'], ['Daily C', 'fredoka-one', '#ffb52e', '#ffffff', '#ff7a1a'], ['Cold Relief', 'oswald', '#ffffff', '#14529c', '#e2342c'],
  ['Soft Soap', 'lobster', '#f8d5de', '#8c2b53', '#ffffff'], ['Rose Water', 'great-vibes', '#fbeeee', '#a33a58', '#e7a0b0'], ['Sun Milk', 'righteous', '#ffd65a', '#c4501c', '#fff4c8'], ['Mint Paste', 'archivo-black', '#e9fbf5', '#0b7d6b', '#46c9a8'],
];
const KIT: Design[] = [
  ['Robo Blocks', 'bungee', '#e3342f', '#ffffff', '#ffd23f'], ['Star Racer', 'orbitron', '#14204a', '#8ff0ff', '#ff4f8b'], ['Puzzle 500', 'fredoka-one', '#38a6a5', '#ffffff', '#f7d65a'], ['Sky Drone', 'syncopate', '#eef1f4', '#1e2a38', '#3f8fe0'],
  ['Aria Buds', 'poiret-one', '#1a1a1f', '#f3e3cf', '#c99a6b'], ['Pocket Cam', 'josefin-sans', '#f3f0ea', '#25282d', '#e0563b'], ['Smart Lamp', 'unica-one', '#33404d', '#ffe9ad', '#ffc94a'],
];
const SHEET: ReadonlyArray<readonly [Design[], 'box' | 'bag' | 'tin' | 'drink' | 'book' | 'care' | 'kit']> = [[BOXES, 'box'], [BAGS, 'bag'], [TINS, 'tin'], [DRINKS, 'drink'], [BOOKS, 'book'], [CARE, 'care'], [KIT, 'kit']];
const all = SHEET.flatMap(([list, how]) => list.map((design) => [design, how] as const));
const ROWS = Math.ceil((all.length + 1) / COLUMNS), PLAIN = ROWS * COLUMNS - 1;
const span = (list: Design[]): number[] => list.map((d) => all.findIndex(([x]) => x === d));
/** Which cells of the sheet each department stocks. */
export const STOCK = { boxes: span(BOXES), bags: span(BAGS), tins: span(TINS), drinks: span(DRINKS), books: span(BOOKS), care: span(CARE), kit: span(KIT) };
const MARKS: Record<string, readonly Motif[]> = { box: ['leaf', 'star', 'drop', 'flower'], bag: ['bolt', 'star', 'leaf', 'heart'], tin: ['leaf', 'flower', 'drop', 'fish'], drink: ['drop', 'star', 'leaf', 'flower'], book: ['key', 'star', 'drop', 'leaf', 'heart', 'flower', 'wheel', 'note'], care: ['flower', 'drop', 'leaf', 'cross'], kit: ['star', 'bolt', 'wheel', 'note'] };

function paintGoods(ctx: Ctx, w: number, h: number, [name, face, ground, ink, accent]: Design, how: string, k: number): void {
  const rand = seeded(k * 71 + 5), words = name.split(' '), marks = MARKS[how];
  ctx.fillStyle = grade(ctx, 0, 0, 0, h, ground, ground, how === 'book' ? ground : accent);
  ctx.fillRect(0, 0, w, h);
  const title = (y: number, tall: number, wide = w * 0.86) => words.forEach((word, i) => letter(ctx, word, w / 2, y + (i - (words.length - 1) / 2) * tall * 1.06, wide, tall * 0.9, { face, ink, stretch: 1.25, outline: how === 'bag' || how === 'box' ? accent : undefined }));
  if (how === 'book') {
    // Covers: a landscape of bands, or one emblem in a field.
    if (k % 3 === 0) for (let i = 0; i < 6; i++) { ctx.fillStyle = i % 2 ? accent : ink; ctx.globalAlpha = 0.28 + i * 0.05; ctx.beginPath(); ctx.moveTo(0, h); for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * (0.55 + i * 0.075) + Math.sin(x * 0.045 + i * 1.8 + k) * 9); ctx.lineTo(w, h); ctx.fill(); }
    else { ctx.globalAlpha = 0.9; if (k % 3 === 1) { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(w / 2, h * 0.68, 30, 0, 7); ctx.fill(); } motif(ctx, marks[k % marks.length], w / 2, h * 0.68, 38, k % 3 === 1 ? ground : accent); }
    ctx.globalAlpha = 1;
    title(h * 0.27, words.length > 2 ? 17 : 24);
    panel(ctx, 5, 5, w - 10, h - 10, 2, null, ink, 1.5);
    letter(ctx, ['I. HALLORAN', 'M. ADEYEMI', 'R. VOSS', 'T. LINDQVIST', 'S. MARCHETTI', 'J. OKORO'][k % 6], w / 2, h * 0.92, w * 0.6, 8, { face: 'josefin-sans', ink, track: 0.1 });
    return;
  }
  if (how === 'bag') for (let i = 0; i < 14; i++) { ctx.fillStyle = accent; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(18 + rand() * 92, 78 + rand() * 40, 11, 6, rand() * 3, 0, 7); ctx.fill(); }
  else if (how === 'box' || how === 'kit') { ctx.globalAlpha = 0.35; ctx.fillStyle = accent; for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.moveTo(w / 2, h * 0.72); ctx.arc(w / 2, h * 0.72, 120, i * 0.5236, i * 0.5236 + 0.26); ctx.fill(); } }
  else if (how === 'tin' || how === 'drink') { panel(ctx, -4, h * 0.14, w + 8, h * 0.72, 0, ground, accent, 3); }
  else { ctx.fillStyle = accent; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(0, h * 0.62); ctx.bezierCurveTo(w * 0.3, h * 0.45, w * 0.7, h * 0.8, w, h * 0.58); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill(); }
  ctx.globalAlpha = 1;
  title(h * (how === 'care' ? 0.3 : 0.32), words.length > 1 ? 25 : 32);
  if (how === 'box') { panel(ctx, w * 0.22, h * 0.62, w * 0.56, h * 0.27, 40, '#fbf6ea', ink, 2); for (let i = 0; i < 13; i++) { ctx.strokeStyle = ctx.fillStyle = i % 2 ? accent : ground; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(w * 0.32 + (i % 6) * 9.5, h * (0.7 + Math.floor(i / 6) * 0.06), 4, 0, 7); ctx.stroke(); } }
  else if (how !== 'bag') { ctx.fillStyle = how === 'kit' ? ink : ground; if (how === 'kit') { panel(ctx, w * 0.2, h * 0.56, w * 0.6, h * 0.34, 6, ink); } motif(ctx, marks[k % marks.length], w / 2, h * 0.73, 34, how === 'kit' ? ground : how === 'care' ? ink : accent); }
  letter(ctx, ['NEW', '500 g', '330 ml', 'FAMILY SIZE', 'ORIGINAL'][k % 5], w * 0.5, h * 0.95, w * 0.4, 7, { face: 'oswald', ink });
}

let sheet: THREE.CanvasTexture | null = null;
/** Drawn once and kept: every shop in the world stocks from it. */
export function goodsTexture(): THREE.CanvasTexture {
  return (sheet ??= paintedTexture(COLUMNS * CELL, ROWS * CELL, [
    (ctx) => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, COLUMNS * CELL, ROWS * CELL); },
    ...all.map(([design, how], k) => inCell((k % COLUMNS) * CELL, Math.floor(k / COLUMNS) * CELL, CELL, CELL, (ctx, w, h) => paintGoods(ctx, w, h, design, how, k))),
  ]));
}

/** Moves a geometry's 0..1 uv onto one cell. `edge` draws from its border only, for the sides of a box. */
function onto(g: THREE.BufferGeometry, cell: number, from: number, to: number, edge = false): void {
  const uv = g.attributes.uv, c = cell % COLUMNS, r = Math.floor(cell / COLUMNS), m = 0.02;
  for (let i = from; i < to; i++) {
    const u = edge ? 0.03 : m + uv.getX(i) * (1 - m * 2), v = m + uv.getY(i) * (1 - m * 2);
    uv.setXY(i, (c + u) / COLUMNS, 1 - (r + 1 - v) / ROWS);
  }
}

/** A printed packet standing at the origin, front toward +z. */
export function packet(cell: number, w: number, h: number, d: number): THREE.BufferGeometry {
  // Sides, top and front only: nobody sees the back or the bottom of what stands on a shelf.
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), index = Array.from(g.index!.array);
  onto(g, cell, 0, 12, true); onto(g, cell, 16, 20);
  g.setIndex([...index.slice(0, 18), ...index.slice(24, 30)]);
  return g;
}
/** A tin or bottle body with its label round it. */
export function labelled(cell: number, r: number, h: number, sides = 9): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, sides, 1, true).rotateY(Math.PI).translate(0, h / 2, 0), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, Math.abs(((uv.getX(i) * 2 + 0.5) % 2) - 1) < 0.001 ? 0 : (uv.getX(i) * 2 + 0.5) % 1);
  onto(g, cell, 0, uv.count);
  return g;
}
/** Anything else, in one flat colour given when it is added. */
export function plainUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = g.attributes.uv, c = PLAIN % COLUMNS, r = Math.floor(PLAIN / COLUMNS);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (c + 0.5) / COLUMNS, 1 - (r + 0.5) / ROWS);
  return g;
}

export type Cell = readonly [x: number, y: number, w: number, h: number];
/** A sheet of signs, posters and notices drawn for one building. */
export class PrintSheet {
  private readonly jobs: Array<(ctx: Ctx) => void> = [];
  private x = 0; private y = 0; private row = 0;
  constructor(readonly width: number, readonly height: number) {}
  add(w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): Cell {
    if (this.x + w > this.width) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > this.height) throw new Error('Print sheet is full');
    const cell: Cell = [this.x, this.y, w, h];
    this.jobs.push(inCell(this.x, this.y, w, h, draw));
    this.x += w; this.row = Math.max(this.row, h);
    return cell;
  }
  private drawn?: THREE.CanvasTexture;
  texture(): THREE.CanvasTexture { return (this.drawn ??= paintedTexture(this.width, this.height, this.jobs)); }
  /** Maps a 0..1 uv geometry onto a cell. */
  map(g: THREE.BufferGeometry, [x, y, w, h]: Cell): THREE.BufferGeometry {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + 1 + uv.getX(i) * (w - 2)) / this.width, 1 - (y + h - 1 - uv.getY(i) * (h - 2)) / this.height);
    return g;
  }
}

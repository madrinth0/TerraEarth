import type * as THREE from 'three';
import { inCell, letter, lookFor, motif, paintSign, paintedTexture, panel, type Ctx, type Motif, type SignLook } from './signage';

/** The boards over named places. Each is drawn as that place would have it, and says its name once. */

type Drawn = (ctx: Ctx, w: number, h: number) => void;
const W = 1024, H = 320;
const flat = (ctx: Ctx, color: string) => {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
};
const disc = (ctx: Ctx, x: number, y: number, r: number, color: string) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
};
const look = (making: SignLook['making'], face: string, ground: string, ink: SignLook['ink'], trim: string, more: Partial<SignLook> = {}): SignLook => ({ making, face, ground, ink, trim, ...more });

const DRAWN: Record<string, Drawn> = {
  ikea: (ctx) => {
    flat(ctx, '#0058a3');
    ctx.fillStyle = '#ffdb00';
    ctx.beginPath();
    ctx.ellipse(W / 2, H / 2, 470, 138, 0, 0, 7);
    ctx.fill();
    letter(ctx, 'IKEA', W / 2, H / 2, 620, 168, { face: 'archivo-black', ink: '#0058a3', stretch: 1.4 });
  },
  tesco: (ctx) => {
    flat(ctx, '#ffffff');
    letter(ctx, 'TESCO', W / 2, 122, 700, 142, { face: 'zilla-slab', ink: '#ee1c2e', track: 0.05, stretch: 1.3 });
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = '#00539f';
      ctx.beginPath();
      ctx.moveTo(175 + i * 140, 226);
      ctx.lineTo(290 + i * 140, 226);
      ctx.lineTo(255 + i * 140, 262);
      ctx.lineTo(140 + i * 140, 262);
      ctx.fill();
    }
  },
  costco: (ctx) => {
    flat(ctx, '#ffffff');
    letter(ctx, 'COSTCO', W / 2, 122, 760, 150, { face: 'archivo-black', ink: '#e31837', slant: 0.24, stretch: 1.2 });
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = '#005daa';
      ctx.fillRect(120, 216 + i * 9, 230 - i * 14, 5);
    }
    letter(ctx, 'WHOLESALE', 640, 238, 520, 44, { face: 'archivo-black', ink: '#005daa', slant: 0.24, track: 0.1 });
  },
  starbucks: (ctx) => {
    flat(ctx, '#1e3932');
    disc(ctx, 170, 160, 112, '#00754a');
    disc(ctx, 170, 160, 96, '#ffffff');
    disc(ctx, 170, 160, 90, '#00754a');
    motif(ctx, 'star', 170, 158, 104, '#ffffff');
    letter(ctx, 'STARBUCKS', 640, 160, 640, 96, { face: 'josefin-sans', ink: '#ffffff', track: 0.08 });
  },
  mcdonalds: (ctx) => {
    flat(ctx, '#c8102e');
    ctx.strokeStyle = '#ffc72c';
    ctx.lineWidth = 34;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      ctx.moveTo(190 + s * 100, 262);
      ctx.bezierCurveTo(190 + s * 96, 20, 190 + s * 8, 20, 190, 236);
    }
    ctx.stroke();
    letter(ctx, "McDonald's", 660, 160, 620, 110, { face: 'fredoka-one', ink: '#ffffff' });
  },
  'apple-store': (ctx) => {
    flat(ctx, '#f5f5f7');
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(7.4, 7.4);
    ctx.fillStyle = '#1d1d1f';
    ctx.fill(new Path2D('M0 -7C3 -9 10 -8.6 12.4 -4.6C7.6 -1.6 8.4 5 13.4 7C11.8 11.6 8.6 16 5.4 16C3 16 2.4 14.6 0 14.6S-3 16 -5.4 16C-9.6 16 -14 8 -14 1.6C-14 -8 -5 -10 0 -7ZM-.4 -9C-.8 -13 2.6 -16.6 6 -17C6.4 -13 3.4 -9.2 -.4 -9Z'));
    ctx.restore();
  },
  walmart: (ctx) => {
    flat(ctx, '#0053e2');
    letter(ctx, 'Walmart', 430, 160, 640, 140, { face: 'fredoka-one', ink: '#ffffff' });
    ctx.save();
    ctx.translate(870, 160);
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      panel(ctx, -14, -92, 28, 58, 14, '#ffc220');
    }
    ctx.restore();
  },
  target: (ctx) => {
    flat(ctx, '#ffffff');
    [['#cc0000', 112], ['#ffffff', 76], ['#cc0000', 40]].forEach(([c, r]) => disc(ctx, 170, 160, r as number, c as string));
    letter(ctx, 'target', 640, 160, 560, 120, { face: 'archivo-black', ink: '#cc0000' });
  },
  '7-eleven': (ctx) => {
    flat(ctx, '#ffffff');
    [['#ff6c00', 20], ['#e60012', 116], ['#007c44', 212]].forEach(([c, y]) => {
      ctx.fillStyle = c as string;
      ctx.fillRect(0, y as number, W, 88);
    });
    panel(ctx, 392, 6, 240, 308, 28, '#ffffff', '#007c44', 10);
    letter(ctx, '7', 512, 160, 170, 240, { face: 'archivo-black', ink: ['#ff6c00', '#e60012'] });
    letter(ctx, 'ELEVEN', 512, 178, 214, 44, { face: 'archivo-black', ink: '#007c44', outline: '#ffffff' });
  },
  uniqlo: (ctx) => {
    flat(ctx, '#ffffff');
    [['UNI', 250], ['QLO', 520]].forEach(([t, x]) => {
      ctx.fillStyle = '#ff0000';
      ctx.fillRect((x as number) - 122, 38, 244, 244);
      letter(ctx, t as string, x as number, 160, 190, 150, { face: 'anton', ink: '#ffffff', stretch: 1.6 });
    });
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(660, 38, 244, 244);
    letter(ctx, 'ユニ', 782, 104, 190, 86, { face: 'anton', ink: '#ffffff' });
    letter(ctx, 'クロ', 782, 214, 190, 86, { face: 'anton', ink: '#ffffff' });
  },
  'parking-garage': (ctx) => {
    flat(ctx, '#23272b');
    panel(ctx, 40, 40, 240, 240, 26, '#0b5bd3', '#ffffff', 10);
    letter(ctx, 'P', 160, 160, 150, 160, { face: 'archivo-black', ink: '#ffffff' });
    letter(ctx, 'Mercer Street', 620, 116, 560, 84, { face: 'oswald', ink: '#ffffff' });
    letter(ctx, '214 SPACES', 620, 222, 420, 62, { face: 'press-start-2p', ink: '#5dff7a' });
  },
  'cinema-marquee': (ctx) => {
    flat(ctx, '#f6efdc');
    ctx.strokeStyle = 'rgba(60,50,40,.28)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) ctx.strokeRect(-9, i * 80, W + 18, 80);
    letter(ctx, 'EMBERFALL  7.15  9.40', W / 2, 80, 900, 88, { face: 'bebas-neue', ink: '#15120e', track: 0.06 });
    letter(ctx, 'THE LONG HOUR  8.00', W / 2, 238, 820, 88, { face: 'bebas-neue', ink: '#a1121f', track: 0.06 });
  },
  hospital: (ctx) => {
    flat(ctx, '#ffffff');
    panel(ctx, 40, 50, 220, 220, 34, '#d6202c');
    motif(ctx, 'cross', 150, 160, 170, '#ffffff');
    letter(ctx, 'St Brigid’s', 620, 118, 600, 100, { face: 'dm-serif-display', ink: '#123a5c' });
    letter(ctx, 'Hospital', 620, 224, 420, 68, { face: 'josefin-sans', ink: '#123a5c' });
  },
  'transit-hub': (ctx) => {
    flat(ctx, '#ffffff');
    ctx.lineWidth = 44;
    ctx.strokeStyle = '#d5122a';
    ctx.beginPath();
    ctx.arc(170, 160, 88, 0, 7);
    ctx.stroke();
    ctx.fillStyle = '#17348c';
    ctx.fillRect(40, 132, 260, 56);
    letter(ctx, 'Central', 640, 160, 560, 130, { face: 'righteous', ink: '#17348c' });
  },
};

const LOOKS: Record<string, [name: string, look: SignLook]> = {
  mall: ['Westfield Court', look('steel', 'unica-one', '#c9cfd4', '#7a1230', '#7a1230', { track: 0.08 })],
  gym: ['IRON WORKS', look('split', 'anton', '#101214', '#f4f4f2', '#d7ff1f', { slant: 0.2, motif: 'bolt', stretch: 1.4 })],
  petrol: ['Halo', look('bands', 'righteous', '#ffffff', '#e2231a', '#f7b500', { slant: 0.16, motif: 'drop' })],
  cinema: ['ORPHEUM', look('bulbs', 'monoton', '#5a0f1b', '#ffe6a6', '#d8a23a')],
  'food-truck-meetup': ['Street Eats', look('stripes', 'bangers', '#fff3d6', '#d8371f', '#1d8f86', { slant: 0.1 })],
  'farmers-market': ['Saturday Market', look('wood', 'permanent-marker', '#7c5a38', '#fdf3da', '#4f7a2e', { motif: 'leaf' })],
  'skatepark-meetup': ['BONELESS', look('tiles', 'bungee', '#f06bb2', '#fff36b', '#141414', { outline: '#141414' })],
  'street-concert': ['LIVE TONIGHT', look('neon', 'monoton', '#0d0d14', '#fff6ff', '#ff3bd4')],
  diner: ['Star Diner', look('neon', 'lobster', '#1b2430', '#fff4e0', '#ff4b3e', { motif: 'star' })],
  bakery: ['Corner Bakery', look('ribbon', 'pacifico', '#f3dfc0', '#fff8ea', '#8f3b24')],
  bookshop: ['The Reading Room', look('gilded', 'playfair-display', '#1f3a33', ['#fbe7ad', '#c99a45'], '#d0a24e')],
  florist: ['Petal & Stem', look('board', 'great-vibes', '#f7e8ea', '#7d2347', '#7d2347')],
  'hardware-store': ['HARDWARE', look('enamel', 'alfa-slab-one', '#f2a900', '#1b1b1b', '#1b1b1b', { motif: 'key' })],
  library: ['PUBLIC LIBRARY', look('letters', 'cinzel', '#d8d3c4', '#3b3a36', '#3b3a36', { track: 0.12 })],
  museum: ['CITY MUSEUM', look('letters', 'poiret-one', '#d8d3c4', '#5a4322', '#5a4322', { track: 0.1 })],
  hotel: ['The Alderney', look('gilded', 'abril-fatface', '#14181f', ['#fff0c4', '#c79638'], '#c79638')],
  university: ['UNIVERSITY', look('board', 'cinzel', '#1b2f52', '#f3ead2', '#c9a227', { track: 0.1 })],
  'fire-station': ['ENGINE 14', look('board', 'zilla-slab', '#b3161b', '#ffffff', '#f7c948', { track: 0.1 })],
  'police-station': ['POLICE', look('lightbox', 'oswald', '#12408f', '#ffffff', '#ffffff', { track: 0.22 })],
  aquarium: ['Deep Blue', look('pill', 'fredoka-one', '#06405a', '#ffffff', '#0fa3b1', { motif: 'fish' })],
  'toy-store': ['PLAYHOUSE', look('stripes', 'titan-one', '#ffe14d', '#e0322b', '#2f6fd6')],
  'electronics-store': ['CIRCUIT', look('lightbox', 'orbitron', '#0b1a2a', '#6ff2ff', '#6ff2ff', { track: 0.12 })],
  'post-office': ['Post Office', look('enamel', 'josefin-sans', '#c8102e', '#ffd94a', '#ffd94a')],
  pharmacy: ['Pharmacy', look('enamel', 'zilla-slab', '#ffffff', '#0b7a53', '#0b7a53', { motif: 'cross' })],
  'pet-store': ['Paws & Whiskers', look('board', 'shrikhand', '#f2c14e', '#3c2a1e', '#3c2a1e', { motif: 'paw' })],
  'garden-centre': ['Greenhouse', look('chalk', 'caveat', '#26352b', '#e9f5d5', '#a8d08d', { motif: 'flower' })],
  restaurant: ['The Corner Table', look('gilded', 'dm-serif-display', '#4a1f1b', '#f6dfb7', '#cf9c52')],
  'sports-centre': ['SPORTS HALL', look('split', 'bebas-neue', '#ff6a2b', '#ffffff', '#16324f', { track: 0.06, motif: 'star' })],
  'art-gallery': ['gallery', look('board', 'archivo-black', '#ffffff', '#111111', '#111111', { track: -0.03 })],
  'community-centre': ['Community House', look('wood', 'righteous', '#5b7a4a', '#fff8e0', '#fff8e0')],
  'train-station': ['CENTRAL STATION', look('tiles', 'unica-one', '#f1ead7', '#17324d', '#17324d', { track: 0.06 })],
  observatory: ['Observatory', look('neon', 'poiret-one', '#101431', '#eef0ff', '#8c83ff')],
  theatre: ['GRAND THEATRE', look('bulbs', 'cinzel', '#2a0d12', '#ffe7ad', '#d6a13a')],
  'theme-park': ['Starlight Park', look('bulbs', 'shrikhand', '#1b2f86', '#ffe36e', '#ff5a8a', { outline: '#0c1744' })],
  disneyland: ['DISNEYLAND', look('gilded', 'righteous', '#f7c9dc', '#2a3f9d', '#d9a63a', { track: 0.06 })],
};

const sheets = new Map<string, THREE.CanvasTexture>();

export function venueSign(key: string): THREE.CanvasTexture {
  let sheet = sheets.get(key);
  if (!sheet) {
    const drawn = DRAWN[key], [name, style] = LOOKS[key] ?? [key, lookFor(key.length * 7)];
    sheet = paintedTexture(W, H, [(ctx) => {
      if (drawn) drawn(ctx, W, H);
      else {
        // Carved names sit on the stone of the building.
        if (style.making === 'letters') flat(ctx, style.ground);
        paintSign(ctx, W, H, name, style);
      }
    }]);
    sheets.set(key, sheet);
  }
  return sheet;
}

// ---- Signs indoors -----------------------------------------------------------------------------

const p = (making: SignLook['making'], face: string, ground: string, ink: SignLook['ink'], trim: string, icon?: Motif, more: Partial<SignLook> = {}): SignLook => ({ making, face, ground, ink, trim, motif: icon, ...more });
/** Signs inside shops and offices: names over shops in a mall, and the wayfinding people work with. */
export const INDOOR: Record<string, SignLook> = {
  AURORA: p('letters', 'poiret-one', '', '#f3e6ff', '#fff', undefined, { track: 0.14 }),
  'NORTH & CO': p('letters', 'cinzel', '', '#f2ead9', '#fff', undefined, { track: 0.08 }),
  BLOOM: p('letters', 'pacifico', '', '#ffd0dc', '#fff', 'flower'),
  PIXEL: p('letters', 'press-start-2p', '', '#8cff9e', '#fff'),
  'SOLE STUDIO': p('letters', 'anton', '', '#ffffff', '#fff', undefined, { slant: 0.2, track: 0.04 }),
  'KINFOLK BOOKS': p('gilded', 'dm-serif-display', '#22382e', '#f3dfad', '#c79a4b'),
  LUMEN: p('neon', 'unica-one', '#101216', '#fffdf0', '#ffc23d'),
  TIDE: p('pill', 'fredoka-one', '#e9f6f8', '#ffffff', '#0d8ba1'),
  'MAISON 9': p('letters', 'playfair-display', '', '#f5efe6', '#fff'),
  VOLT: p('split', 'rubik-mono-one', '#16181c', '#f6ff4d', '#ff4d2e', 'bolt'),
  GREENHOUSE: p('wood', 'special-elite', '#6d4a2c', '#eef6df', '#fff', 'leaf'),
  ORBIT: p('letters', 'orbitron', '', '#b8e4ff', '#fff', undefined, { track: 0.18 }),
  RECEPTION: p('letters', 'josefin-sans', '', '#d9b36c', '#fff', undefined, { track: 0.2 }),
  'CHECK-IN': p('board', 'oswald', '#f6c200', '#17191c', '#17191c'),
  'FRESH PRODUCE': p('chalk', 'caveat', '#2a332d', '#f4f0e0', '#9ed36a', 'leaf'),
  CASHIER: p('enamel', 'zilla-slab', '#1f3d36', '#f5e7c3', '#f5e7c3'),
  PHARMACY: p('letters', 'righteous', '', '#ffffff', '#fff', 'cross'),
  PRESCRIPTIONS: p('letters', 'zilla-slab', '', '#f2fff8', '#fff'),
  BESTSELLERS: p('ribbon', 'abril-fatface', '#f3e9d6', '#ffffff', '#a62b2b'),
  'FITTING ROOMS': p('letters', 'josefin-sans', '', '#f3ece0', '#fff', undefined, { track: 0.12 }),
  'PAINT & TOOLS': p('letters', 'alfa-slab-one', '', '#ffffff', '#fff'),
  'TIMBER YARD': p('wood', 'permanent-marker', '#9a6b3f', '#2a1a0e', '#fff'),
  'LIVING ROOM': p('letters', 'archivo-black', '', '#1d1d1b', '#fff'),
  BEDROOM: p('letters', 'archivo-black', '', '#1d1d1b', '#fff'),
  KITCHEN: p('letters', 'archivo-black', '', '#1d1d1b', '#fff'),
  DINING: p('letters', 'archivo-black', '', '#1d1d1b', '#fff'),
  'HOME OFFICE': p('letters', 'archivo-black', '', '#1d1d1b', '#fff'),
  RESTAURANT: p('letters', 'lobster', '', '#ffe2a8', '#fff'),
  'HOT DRINKS': p('chalk', 'permanent-marker', '#2b2521', '#ffe9c9', '#e58b4a', 'cup'),
  POPCORN: p('bulbs', 'shrikhand', '#a3182a', '#ffe58a', '#f2c14e'),
  'FRESH MARKET': p('letters', 'titan-one', '', '#e9f6c9', '#fff', 'leaf'),
  'NEW IN': p('board', 'bebas-neue', '#ffffff', '#111111', '#111111', undefined, { track: 0.1 }),
  'PATIENT RECEPTION': p('board', 'oswald', '#0b6e8a', '#ffffff', '#ffffff'),
  COFFEE: p('letters', 'dm-serif-display', '', '#f6e6cc', '#fff', 'cup'),
  'ORDER HERE': p('pill', 'fredoka-one', '#20242a', '#1b1b1b', '#ffc72c'),
  // Over the aisles: groceries, medicine, tools.
  ...Object.fromEntries(['CEREAL', 'BAKING', 'SNACKS', 'DRINKS', 'PASTA & RICE', 'HOUSEHOLD'].map((name) => [name, p('letters', 'archivo-black', '', '#ffffff', '#fff')])),
  ...Object.fromEntries(['VITAMINS', 'COLD & FLU', 'SKIN CARE', 'BABY'].map((name) => [name, p('letters', 'josefin-sans', '', '#ffffff', '#fff', undefined, { track: 0.1 })])),
  ...Object.fromEntries(['FIXINGS', 'POWER TOOLS', 'PLUMBING', 'ELECTRICAL'].map((name) => [name, p('letters', 'oswald', '', '#ffffff', '#fff', undefined, { track: 0.05 })])),
  'QUIET PLEASE': p('gilded', 'special-elite', '#5b3a24', '#f5e2b8', '#c79a4b'),
};
export const INDOOR_NAMES = Object.keys(INDOOR);
export const INDOOR_ROWS = 25;

export function indoorSigns(): THREE.CanvasTexture {
  return paintedTexture(1024, INDOOR_ROWS * 128, INDOOR_NAMES.map((name, i) => inCell((i % 2) * 512, Math.floor(i / 2) * 128, 512, 128, (ctx, w, h) => paintSign(ctx, w, h, name, INDOOR[name]))));
}

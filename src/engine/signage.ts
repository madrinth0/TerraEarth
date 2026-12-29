import * as THREE from 'three';

/**
 * Lettering for every sign in the world. Each sign has its own typeface, colours and making
 * (painted board, neon, lightbox, carved wood...), the way real streets look, where no two
 * shops hired the same sign maker.
 */

const FILES = import.meta.glob<string>('../assets/fonts/*.woff2', { query: '?url', import: 'default', eager: true });
export const FACES = Object.keys(FILES).map((path) => path.split('/').pop()!.replace('.woff2', ''));
export type Ctx = CanvasRenderingContext2D;

let fonts: Promise<unknown> | null = null;
function loadFonts(): Promise<unknown> {
  return (fonts ??= Promise.allSettled(
    Object.entries(FILES).map(([path, url]) => {
      const face = new FontFace(`tf-${path.split('/').pop()!.replace('.woff2', '')}`, `url(${url})`);
      document.fonts.add(face);
      return face.load();
    })
  ));
}

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash = (text: string): number => [...text].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

/**
 * Texture drawn once the typefaces are in. `jobs` are painted a few at a time, so a sheet of a
 * hundred signs does not hold up a frame.
 */
export function paintedTexture(width: number, height: number, jobs: Array<(ctx: Ctx) => void>, onReady?: () => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  let gone = false;
  texture.addEventListener('dispose', () => (gone = true));
  const ctx = canvas.getContext('2d')!;
  let at = 0;
  const work = () => {
    if (gone && at === 0) return;
    const until = performance.now() + 5;
    do {
      ctx.save();
      jobs[at++]?.(ctx);
      ctx.restore();
    } while (at < jobs.length && performance.now() < until);
    if (at < jobs.length) setTimeout(work, 12);
    else {
      texture.needsUpdate = true;
      onReady?.();
    }
  };
  void loadFonts().then(work);
  return texture;
}

/** Runs `draw` inside a cell of a sheet, with the cell's corner as origin and nothing spilling out. */
export function inCell(x: number, y: number, w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): (ctx: Ctx) => void {
  return (ctx) => {
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draw(ctx, w, h);
  };
}

export interface Lettering {
  face: string;
  ink: string | [string, string];
  /** Extra space between letters, in ems. */
  track?: number;
  /** Lean, 0.2 is a brisk italic. */
  slant?: number;
  /** Widest the letters may be stretched to fill the space; 1 keeps their shape. */
  stretch?: number;
  outline?: string;
  shadow?: string;
  glow?: string;
  align?: 'left' | 'center' | 'right';
  /** Curve of the baseline: height of the bow relative to the width. */
  bow?: number;
}

/** Sets a line of text as large as fits in the box centred on x, y. Returns the size used. */
export function letter(ctx: Ctx, text: string, x: number, y: number, maxW: number, maxH: number, o: Lettering): { w: number; h: number } {
  ctx.save();
  ctx.font = `100px "tf-${o.face}", "Noto Sans CJK JP", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = `${(o.track ?? 0) * 100}px`;
  const m = ctx.measureText(text);
  const width = m.width - (o.track ?? 0) * 100, rise = m.actualBoundingBoxAscent, drop = m.actualBoundingBoxDescent;
  const k = Math.min(maxW / width, maxH / (rise + drop));
  const kx = Math.min(maxW / width, k * (o.stretch ?? 1));
  const w = width * kx, h = (rise + drop) * k;
  const left = o.align === 'left' ? x : o.align === 'right' ? x - w : x - w / 2;
  const paint = (dx: number, dy: number, how: 'fill' | 'line', style: string | CanvasGradient) => {
    ctx.save();
    ctx.translate(left + dx, y + ((rise - drop) / 2) * k + dy);
    ctx.transform(kx, 0, -(o.slant ?? 0) * k, k, 0, 0);
    ctx.fillStyle = ctx.strokeStyle = style;
    if (!o.bow) {
      if (how === 'fill') ctx.fillText(text, 0, 0);
      else ctx.strokeText(text, 0, 0);
    } else {
      let at = 0;
      for (const c of text) {
        const cw = ctx.measureText(c).width, t = ((at + cw / 2) / width) * 2 - 1;
        ctx.save();
        ctx.translate(at + cw / 2, t * t * o.bow * width);
        ctx.rotate(Math.atan(4 * t * o.bow));
        if (how === 'fill') ctx.fillText(c, -cw / 2, 0);
        else ctx.strokeText(c, -cw / 2, 0);
        ctx.restore();
        at += cw;
      }
    }
    ctx.restore();
  };
  ctx.lineJoin = 'round';
  if (o.glow) {
    ctx.shadowColor = o.glow;
    ctx.shadowBlur = h * 0.35;
    paint(0, 0, 'fill', o.glow);
    ctx.shadowBlur = h * 0.12;
  }
  if (o.shadow) for (let i = 4; i > 0; i--) paint(h * 0.018 * i, h * 0.022 * i, 'fill', o.shadow);
  if (o.outline) {
    ctx.lineWidth = 13;
    paint(0, 0, 'line', o.outline);
  }
  let ink: string | CanvasGradient;
  if (typeof o.ink === 'string') ink = o.ink;
  else {
    ink = ctx.createLinearGradient(0, -rise, 0, drop);
    ink.addColorStop(0, o.ink[0]);
    ink.addColorStop(1, o.ink[1]);
  }
  paint(0, 0, 'fill', ink);
  ctx.restore();
  return { w, h };
}

export function grade(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, ...stops: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
}

export function panel(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill?: string | CanvasGradient | null, line?: string, width = 3): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** Uneven wear, so a painted surface is never one flat colour. */
export function weather(ctx: Ctx, w: number, h: number, seed: number, amount = 0.05): void {
  const rand = seeded(seed);
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${amount * rand()})` : `rgba(255,255,255,${amount * rand()})`;
    const s = h * (0.1 + rand() * 0.7);
    ctx.fillRect(rand() * w - s / 2, rand() * h - s / 2, s * (1 + rand() * 3), s * 0.35);
  }
}

export type Motif = 'cup' | 'scissors' | 'flower' | 'fish' | 'book' | 'wheel' | 'leaf' | 'key' | 'drop' | 'star' | 'bread' | 'heart' | 'note' | 'paw' | 'cross' | 'bolt';

/** Small pictures that sign writers put next to a name, drawn in a square of `s` around x, y. */
export function motif(ctx: Ctx, kind: Motif, x: number, y: number, s: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 20, s / 20);
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = 1.7;
  ctx.lineCap = ctx.lineJoin = 'round';
  const path = (d: string, fill = true) => (fill ? ctx.fill(new Path2D(d), 'evenodd') : ctx.stroke(new Path2D(d)));
  const dot = (cx: number, cy: number, r: number, fill = true) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 7);
    if (fill) ctx.fill();
    else ctx.stroke();
  };
  if (kind === 'cup') {
    path('M-7 -2H5V3A5 5 0 0 1 0 8H-2A5 5 0 0 1 -7 3Z');
    path('M5 0H6.5A2.5 2.5 0 0 1 6.5 5H4.6', false);
    path('M-4 -8C-2 -6.5 -6 -6 -4 -4M0 -8C2 -6.5 -2 -6 0 -4', false);
  } else if (kind === 'scissors') {
    dot(-5, 6, 2.4, false);
    dot(5, 6, 2.4, false);
    path('M-3.6 4L5 -9M3.6 4L-5 -9', false);
  } else if (kind === 'flower') {
    for (let i = 0; i < 6; i++) dot(Math.cos(i * 1.047) * 4.8, Math.sin(i * 1.047) * 4.8, 3);
    ctx.globalCompositeOperation = 'destination-out';
    dot(0, 0, 2);
  } else if (kind === 'fish') path('M-9 0C-5 -6 2 -6 5 -1L9 -5V5L5 1C2 6 -5 6 -9 0ZM-5 -1.2A.9 .9 0 1 0 -5 .6A.9 .9 0 1 0 -5 -1.2Z');
  else if (kind === 'book') path('M-9 -6C-6 -8 -2 -7 -.6 -5.6V7C-3 5.4 -6 5.4 -9 6.6ZM9 -6C6 -8 2 -7 .6 -5.6V7C3 5.4 6 5.4 9 6.6Z');
  else if (kind === 'wheel') {
    dot(0, 0, 8, false);
    dot(0, 0, 1.6);
    for (let i = 0; i < 8; i++) path(`M0 0L${Math.cos(i * 0.785) * 8} ${Math.sin(i * 0.785) * 8}`, false);
  } else if (kind === 'leaf') path('M-8 8C-9 -4 0 -9 9 -9C9 0 5 8 -4 6.4L2 -2L-6.4 8Z');
  else if (kind === 'key') {
    dot(-5, 0, 3.4, false);
    path('M-1.6 0H9V4M5 0V3', false);
  } else if (kind === 'drop') path('M0 -9C4 -3 6.5 0 6.5 3A6.5 6.5 0 0 1 -6.5 3C-6.5 0 -4 -3 0 -9Z');
  else if (kind === 'star') path('M0 -9L2.6 -3.4L8.6 -2.8L4 1.4L5.4 7.4L0 4.2L-5.4 7.4L-4 1.4L-8.6 -2.8L-2.6 -3.4Z');
  else if (kind === 'bread') path('M-9 1C-9 -5 -4 -6 0 -6S9 -5 9 1C9 4 7 5 0 5S-9 4 -9 1ZM-4 -3L-2 2L-1 2L-3 -3.4ZM1 -3.4L3 2L4 1.6L2 -3.4Z');
  else if (kind === 'heart') path('M0 8C-9 1 -9 -7 -4.6 -7C-2 -7 0 -5 0 -3C0 -5 2 -7 4.6 -7C9 -7 9 1 0 8Z');
  else if (kind === 'note') path('M-3 -8L7 -9.6V4A3 2.4 0 1 1 5 1.8V-5.6L-1 -4.6V6A3 2.4 0 1 1 -3 3.8Z');
  else if (kind === 'paw') {
    for (const [px, py] of [[-6, -1], [-2.4, -5.4], [2.4, -5.4], [6, -1]]) dot(px, py, 2);
    path('M0 -1.6C3 -1.6 6 3 4.6 5.8C3.4 8 1.6 6.6 0 6.6S-3.4 8 -4.6 5.8C-6 3 -3 -1.6 0 -1.6Z');
  } else if (kind === 'cross') path('M-3 -9H3V-3H9V3H3V9H-3V3H-9V-3H-3Z');
  else path('M2 -9L-6 1.4H-.6L-2 9L6 -1.4H.6Z');
  ctx.restore();
}

export type Making =
  | 'letters' | 'board' | 'gilded' | 'wood' | 'lightbox' | 'neon' | 'pill' | 'bands' | 'chalk'
  | 'steel' | 'enamel' | 'bulbs' | 'tiles' | 'split' | 'stripes' | 'ribbon';

export interface SignLook extends Lettering {
  making: Making;
  ground: string;
  /** Second colour: borders, bands, motif. */
  trim: string;
  motif?: Motif;
}

/** Paints one complete sign into a w by h panel. `letters` leaves the ground clear, for lettering fixed straight to a wall. */
export function paintSign(ctx: Ctx, w: number, h: number, text: string, o: SignLook): void {
  const seed = hash(text);
  let x = w / 2, y = h / 2, maxW = w * 0.86, maxH = h * 0.56;
  let ink: Lettering = o;
  const ground = (fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
  };
  if (o.making !== 'letters') ground(o.ground);
  switch (o.making) {
    case 'letters':
      maxW = w * 0.96;
      maxH = h * 0.8;
      break;
    case 'board':
      weather(ctx, w, h, seed);
      break;
    case 'gilded':
      weather(ctx, w, h, seed, 0.03);
      panel(ctx, h * 0.09, h * 0.09, w - h * 0.18, h * 0.82, h * 0.05, null, o.trim, h * 0.02);
      panel(ctx, h * 0.14, h * 0.14, w - h * 0.28, h * 0.72, h * 0.12, null, o.trim, h * 0.01);
      ink = { shadow: 'rgba(0,0,0,.55)', ...o };
      maxW = w * 0.8;
      maxH = h * 0.46;
      break;
    case 'wood': {
      const rand = seeded(seed);
      for (let p = 0; p < 4; p++) {
        ctx.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,220,170'},${0.05 + rand() * 0.1})`;
        ctx.fillRect(0, (p * h) / 4, w, h / 4 - h * 0.015);
        ctx.strokeStyle = 'rgba(40,20,8,.22)';
        ctx.lineWidth = 1;
        for (let g = 0; g < 7; g++) {
          const gy = (p * h) / 4 + rand() * h * 0.22;
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(w * 0.3, gy + rand() * 5, w * 0.6, gy - rand() * 5, w, gy + rand() * 3);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(20,10,4,.6)';
        ctx.fillRect(0, ((p + 1) * h) / 4 - h * 0.015, w, h * 0.015);
      }
      break;
    }
    case 'lightbox': {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.6);
      g.addColorStop(0, 'rgba(255,255,255,.28)');
      g.addColorStop(1, 'rgba(0,0,0,.22)');
      ground(g);
      panel(ctx, 0, 0, w, h, 0, null, '#4b5158', h * 0.07);
      break;
    }
    case 'neon':
      for (let i = 0; i < w; i += h * 0.13) {
        ctx.fillStyle = 'rgba(255,255,255,.035)';
        ctx.fillRect(i, 0, h * 0.02, h);
      }
      ink = { glow: o.trim, ...o };
      maxH = h * 0.5;
      break;
    case 'pill':
      panel(ctx, h * 0.08, h * 0.1, w - h * 0.16, h * 0.8, h, o.trim);
      maxW = w - h * 0.9;
      maxH = h * 0.44;
      break;
    case 'bands':
      ctx.fillStyle = o.trim;
      ctx.fillRect(0, h * 0.84, w, h * 0.09);
      ctx.globalAlpha = 0.55;
      ctx.fillRect(0, h * 0.74, w, h * 0.06);
      ctx.globalAlpha = 1;
      y = h * 0.38;
      maxH = h * 0.5;
      break;
    case 'chalk': {
      const rand = seeded(seed);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = `rgba(255,255,255,${rand() * 0.035})`;
        ctx.beginPath();
        ctx.ellipse(rand() * w, rand() * h, h * rand(), h * 0.2 * rand(), rand(), 0, 7);
        ctx.fill();
      }
      panel(ctx, 0, 0, w, h, 0, null, '#7a5432', h * 0.1);
      maxH = h * 0.48;
      break;
    }
    case 'steel':
      ground(grade(ctx, 0, 0, 0, h, '#e3e7ea', o.ground, '#eceff1', '#9aa3aa'));
      for (let i = 0; i < h; i += 2) {
        ctx.fillStyle = `rgba(${i % 4 ? '255,255,255' : '0,0,0'},.05)`;
        ctx.fillRect(0, i, w, 1);
      }
      ink = { shadow: 'rgba(0,0,0,.3)', ...o };
      break;
    case 'enamel':
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      ctx.fillRect(0, 0, w, h * 0.48);
      ctx.fillStyle = o.trim;
      ctx.beginPath();
      ctx.arc(h * 0.55, h / 2, h * 0.36, 0, 7);
      ctx.fill();
      if (!o.motif) letter(ctx, text[0], h * 0.55, h / 2, h * 0.4, h * 0.4, { ...o, ink: o.ground, outline: undefined, shadow: undefined });
      x = (w + h * 0.95) / 2;
      maxW = w - h * 1.35;
      break;
    case 'bulbs': {
      panel(ctx, h * 0.03, h * 0.03, w - h * 0.06, h * 0.94, h * 0.1, null, o.trim, h * 0.05);
      const step = h * 0.17, dot = (bx: number, by: number) => {
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, h * 0.075);
        g.addColorStop(0, '#fffbe6');
        g.addColorStop(0.45, '#ffdf87');
        g.addColorStop(1, 'rgba(255,190,70,0)');
        ctx.fillStyle = g;
        ctx.fillRect(bx - h * 0.08, by - h * 0.08, h * 0.16, h * 0.16);
      };
      for (let i = h * 0.1; i < w; i += step) for (const by of [h * 0.1, h * 0.9]) dot(i, by);
      for (let i = h * 0.27; i < h * 0.8; i += step) for (const bx of [h * 0.1, w - h * 0.1]) dot(bx, i);
      maxW = w * 0.82;
      maxH = h * 0.44;
      break;
    }
    case 'tiles': {
      const s = h / 7, rand = seeded(seed);
      for (let i = 0; i * s < w; i++) for (let j = 0; j < 7; j++) {
        ctx.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${rand() * 0.12})`;
        ctx.fillRect(i * s, j * s, s - 1.5, s - 1.5);
      }
      ctx.fillStyle = o.trim;
      ctx.fillRect(0, 0, w, s - 1.5);
      ctx.fillRect(0, h - s, w, s);
      maxH = h * 0.46;
      break;
    }
    case 'split':
      ctx.fillStyle = o.trim;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(h * 1.15, 0);
      ctx.lineTo(h * 0.85, h);
      ctx.lineTo(0, h);
      ctx.fill();
      x = (w + h * 1.05) / 2;
      maxW = w - h * 1.35;
      break;
    case 'stripes':
      for (let i = 0; i < w / h * 6; i += 2) {
        ctx.fillStyle = o.trim;
        ctx.fillRect((i * h) / 6, 0, h / 6, h);
      }
      panel(ctx, w * 0.09, h * 0.15, w * 0.82, h * 0.7, h * 0.08, o.ground, o.trim, h * 0.025);
      maxW = w * 0.72;
      maxH = h * 0.44;
      break;
    case 'ribbon':
      weather(ctx, w, h, seed, 0.03);
      ctx.fillStyle = o.trim;
      ctx.beginPath();
      for (const [px, py] of [[0.03, 0.2], [0.97, 0.2], [0.93, 0.5], [0.97, 0.8], [0.03, 0.8], [0.07, 0.5]]) ctx.lineTo(px * w, py * h);
      ctx.fill();
      maxW = w * 0.78;
      maxH = h * 0.4;
      break;
  }
  if (o.motif) {
    const inBadge = o.making === 'enamel', inSplit = o.making === 'split';
    if (inBadge || inSplit) motif(ctx, o.motif, inBadge ? h * 0.55 : h * 0.48, h / 2, h * 0.46, o.ground);
    else if (w / h > 2.6) {
      const size = letter(ctx, text, x + h * 0.36, y, maxW - h * 0.8, maxH, ink);
      motif(ctx, o.motif, x + h * 0.36 - size.w / 2 - h * 0.42, y, h * 0.5, o.making === 'neon' ? o.trim : typeof o.ink === 'string' ? o.ink : o.ink[1]);
      return;
    }
  }
  letter(ctx, text, x, y, maxW, maxH, ink);
}

// ---- Shop names on streets ---------------------------------------------------------------------

const TRADES: Array<[Motif | null, string[]]> = [
  ['cup', ['Kettle & Crumb', 'Second Cup', 'daily grind', 'Moka', 'Little Owl Coffee', 'BREW 42']],
  ['scissors', ['Sharp', "Tony's Barbers", 'Hair by Noor', 'The Fade Room', 'Curl Up & Dye']],
  ['flower', ['Petal', 'Wildflower & Co', 'Bloom Street', 'The Potting Shed']],
  ['fish', ['Salt & Scale', "Captain's Catch", 'Sushi Kai', 'The Codfather']],
  ['book', ['Dog-Eared Books', 'Chapter One', 'Inkwell', 'Page Turner']],
  ['wheel', ['Spokes', 'Freewheel Cycles', 'TYRE CITY']],
  ['leaf', ['Green Bowl', 'Herb & Root', 'Vita Organic', 'Matcha Lab']],
  ['key', ['Keys Cut Here', 'Lock & Latch', 'Homes & Lets']],
  ['drop', ['Suds Laundrette', 'Bubble Wash', 'Ink Drop Tattoo']],
  ['bread', ['Flour Power', 'The Upper Crust', 'Boulangerie Martin', 'Rye Smile']],
  ['note', ['Vinyl Exchange', 'Loud Noises', 'Strings Attached']],
  ['paw', ['Paws & Claws', 'City Vets', 'Muddy Paws']],
  ['cross', ['Pharmacie', 'Wellbeing Chemist', 'Dental Studio']],
  ['bolt', ['Phone Fix', 'VOLT', 'Spark Electrical', 'Gadget Hut']],
  ['heart', ['Love Vintage', 'Charity Shop', 'Date Night']],
  ['star', ['Star Kebab', 'Lucky Star', 'All-Star Gym']],
  [null, ['Pho Real', 'WOK THIS WAY', 'Pizzeria Napoli', "Mario's Trattoria", 'La Taqueria', 'Curry Leaf', 'Burger Joint', 'Falafel House', 'Dim Sum Palace', 'Ramen Bar', 'Gelato!', 'Donut Time', 'Cheese Please', 'The Wine Cellar', 'Bottle Shop', 'Antiques', 'Tailor & Sons', 'Denim Dept.', 'KICKS', 'Atelier 9', 'Optic', 'Toys & Games', 'News & Tobacco', 'Mini Mart', 'Corner Shop', 'Fresh Fruit', 'HARDWARE', 'Paint Spot', 'Rug Gallery', 'Lamp Light', 'Frame It', 'Camera Exchange', 'Comics', 'Print & Copy', 'Travel Bureau', 'Bank of the City', 'Yoga Loft', 'The Red Lion', 'Night Owl Bar', 'Jazz Cellar', 'Karaoke Box', 'Nail Bar', 'Beauty Room', 'Spice Market', 'Butcher & Block', 'Deli', 'Bagels', 'Juice', 'Smoke House', 'Noodle Bar']],
];
const MAKINGS: readonly Making[] = ['board', 'gilded', 'wood', 'lightbox', 'neon', 'pill', 'bands', 'chalk', 'steel', 'enamel', 'bulbs', 'tiles', 'split', 'stripes', 'ribbon'];
/** ground, ink, trim */
const SCHEMES: ReadonlyArray<[string, string, string]> = [
  ['#1c3b2f', '#f1e3bd', '#c8a24a'], ['#f3ede0', '#22262b', '#b3392c'], ['#7c1f24', '#f7e7c8', '#e0b04c'], ['#16202e', '#ffffff', '#ff5f45'], ['#f4c430', '#1d1a16', '#b3261e'], ['#e9e4d8', '#2c4a6b', '#d98b3a'],
  ['#24425f', '#fff4dd', '#e7a23c'], ['#ffffff', '#c8102e', '#1f4e9c'], ['#2a2320', '#f0c987', '#a8512f'], ['#dfe9e4', '#1e5a4b', '#e27d60'], ['#5b2a4a', '#ffd9c7', '#f39c6b'], ['#0f1013', '#ffe9b0', '#ff2e88'],
  ['#f7d9d3', '#7a1f3d', '#2f6f6a'], ['#e4572e', '#fff8e7', '#17324d'], ['#3a5a40', '#fefae0', '#dda15e'], ['#f2f2ef', '#111111', '#8d9499'], ['#2b1b4d', '#c6f7ff', '#29d3ff'], ['#c9b28f', '#3a2417', '#7b3f1d'], ['#0b5563', '#fdf0d5', '#ffb703'],
];
const CARVED = new Set<Making>(['wood', 'gilded', 'ribbon']);

/** A look no neighbour shares: typeface, making and colours all step at different rates through their lists. */
export function lookFor(index: number, icon?: Motif | null): SignLook {
  const making = MAKINGS[(index * 7) % MAKINGS.length], face = FACES[(index * 11 + Math.floor(index / FACES.length) * 5) % FACES.length];
  const [ground, ink, trim] = SCHEMES[(index * 5 + Math.floor(index / 7)) % SCHEMES.length], rand = seeded(index * 977 + 13);
  const light = Number.parseInt(ground.slice(1, 3), 16) > 150;
  const look: SignLook = { making, face, ground, ink, trim, track: face === 'cinzel' || face === 'josefin-sans' || face === 'poiret-one' ? 0.1 : 0, slant: rand() < 0.12 ? 0.18 : 0, stretch: 1 + rand() * 0.35, motif: icon && rand() < 0.7 ? icon : undefined };
  if (making === 'neon') Object.assign(look, { ground: '#14151a', ink: '#fffaf2', trim: ['#ff2e63', '#19d3ff', '#ffb01f', '#4dff9b', '#c77dff'][index % 5] });
  if (making === 'chalk') Object.assign(look, { ground: '#26302c', ink: '#f3efe2', trim: '#e8c46a' });
  if (making === 'steel') Object.assign(look, { ground: '#b9c1c7', ink: light ? ink : ground });
  if (making === 'wood') Object.assign(look, { ground: '#8a5a34', ink: '#fbf0d9' });
  if (making === 'pill' || making === 'ribbon') look.ink = light ? '#ffffff' : ground;
  if ((making === 'pill' || making === 'ribbon') && /^#(e|f|d)/.test(trim) && look.ink === '#ffffff') look.ink = '#1a1a1a';
  if (!CARVED.has(making) && rand() < 0.2 && making !== 'neon' && making !== 'pill') look.shadow = trim;
  return look;
}

export const STREET = { size: 2048, columns: 5, rows: 20, rowHeight: 72, uprights: 24, uprightTop: 1440, uprightHeight: 304 } as const;
const UPRIGHTS = ['ラーメン', '居酒屋', 'カラオケ', '寿司', '薬局', 'ホテル', '喫茶店', '焼肉', '酒場', '本屋', '写真館', 'うどん', '電気店', '花屋', 'ゲーム', '歯科', '天ぷら', '銭湯', '質屋', '美容室', '不動産', '占い', '珈琲', '餃子'];

let street: THREE.MeshStandardMaterial | null = null;

/** One sheet of shop names for all the streets of the world; adverts for rooftops fill the space left over. */
export function streetSignMaterial(roofAdverts: Array<(ctx: Ctx, w: number, h: number) => void>): THREE.MeshStandardMaterial {
  if (street) return street;
  const jobs: Array<(ctx: Ctx) => void> = [];
  // Neighbouring cells should not hold the same trade, so names are dealt out by stride.
  const names = TRADES.flatMap(([icon, list]) => list.map((name) => [name, icon] as const));
  const cw = STREET.size / STREET.columns, count = STREET.columns * STREET.rows;
  for (let i = 0; i < count; i++) {
    const [name, icon] = names[(i * 37) % names.length];
    jobs.push(inCell((i % STREET.columns) * cw, Math.floor(i / STREET.columns) * STREET.rowHeight, cw, STREET.rowHeight, (ctx, w, h) => paintSign(ctx, w, h, name, lookFor(i, icon))));
  }
  const uw = STREET.size / STREET.uprights;
  UPRIGHTS.forEach((word, i) => jobs.push(inCell(i * uw, STREET.uprightTop, uw, STREET.uprightHeight, (ctx, w, h) => {
    const look = lookFor(i * 3 + 1);
    ctx.fillStyle = look.ground;
    ctx.fillRect(0, 0, w, h);
    panel(ctx, 4, 4, w - 8, h - 8, i % 3 ? 4 : 30, null, look.trim, 4);
    const step = (h - 40) / word.length;
    [...word].forEach((c, k) => letter(ctx, c === 'ー' ? '|' : c, w / 2, 20 + (k + 0.5) * step, w * 0.68, step * 0.8, { ...look, track: 0, motif: undefined } as Lettering));
  })));
  const top = STREET.uprightTop + STREET.uprightHeight, aw = STREET.size / roofAdverts.length;
  roofAdverts.forEach((draw, i) => jobs.push(inCell(i * aw, top, aw, STREET.size - top, draw)));
  const material = (street = new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.3, visible: false }));
  material.name = 'StreetSigns';
  material.userData.shared = true;
  const map = paintedTexture(STREET.size, STREET.size, jobs, () => (material.visible = true));
  material.map = material.emissiveMap = map;
  return material;
}

/** The sign every building must have over its way out: a running figure and an open door. */
export function exitSignTexture(): THREE.CanvasTexture {
  return paintedTexture(512, 256, [(ctx) => {
    ctx.fillStyle = '#00864b';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(292, 30, 150, 196);
    ctx.fillStyle = '#00864b';
    ctx.fillRect(308, 46, 118, 180);
    ctx.strokeStyle = ctx.fillStyle = '#ffffff';
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = 27;
    ctx.stroke(new Path2D('M252 96L222 150'));
    ctx.lineWidth = 21;
    ctx.stroke(new Path2D('M222 152L262 172L250 214M220 152L190 190L146 190'));
    ctx.lineWidth = 17;
    ctx.stroke(new Path2D('M252 92L292 118L322 104M246 90L200 92L180 124'));
    ctx.beginPath();
    ctx.arc(280, 60, 20, 0, 7);
    ctx.fill();
    ctx.lineWidth = 15;
    ctx.stroke(new Path2D('M112 128H40M64 100L38 128L64 156'));
  }]);
}

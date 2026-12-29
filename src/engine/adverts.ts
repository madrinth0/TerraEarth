import type * as THREE from 'three';
import { grade, inCell, letter, paintedTexture, panel, seeded, type Ctx } from './signage';

/**
 * Posters for city walls. Every campaign is composed on its own terms: a quiet product shot, a film
 * poster, a gig bill, a bank that only says one line. Nothing here shares a layout.
 */

type Rand = () => number;
/** Draws into w by h; `u` is the short side, the unit every size hangs on. */
type Campaign = (ctx: Ctx, w: number, h: number, u: number, rand: Rand) => void;

const pick = <T,>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)];
const fill = (ctx: Ctx, w: number, h: number, style: string | CanvasGradient) => {
  ctx.fillStyle = style;
  ctx.fillRect(0, 0, w, h);
};
const shape = (ctx: Ctx, d: string, x: number, y: number, s: number, style: string | CanvasGradient, line = 0) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (line) {
    ctx.strokeStyle = style;
    ctx.lineWidth = line;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(d));
  } else {
    ctx.fillStyle = style;
    ctx.fill(new Path2D(d), 'evenodd');
  }
  ctx.restore();
};
const orb = (ctx: Ctx, x: number, y: number, r: number, ...stops: string[]) => {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x, y, r);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
};
const softShadow = (ctx: Ctx, x: number, y: number, rx: number, ry: number, alpha = 0.4) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(0,0,0,${alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
};
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;
const ridge = (ctx: Ctx, w: number, base: number, height: number, rough: number, rand: Rand, style: string | CanvasGradient, bottom: number) => {
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  const a = rand() * 9, b = rand() * 9;
  for (let x = 0; x <= w + 4; x += 4) {
    const t = (x / w) * rough;
    ctx.lineTo(x, base - height * (0.5 + 0.3 * Math.sin(t + a) + 0.16 * Math.sin(t * 2.7 + b) + 0.06 * Math.sin(t * 9 + a) + 0.03 * Math.sin(t * 23 + b)));
  }
  ctx.lineTo(w, bottom);
  ctx.fillStyle = style;
  ctx.fill();
};

// ---- Things for sale ---------------------------------------------------------------------------

function bottle(ctx: Ctx, x: number, y: number, s: number, hue: number, label: (ctx: Ctx, w: number) => void): void {
  softShadow(ctx, x, y + s * 0.5, s * 0.3, s * 0.05, 0.5);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 100, s / 100);
  const body = new Path2D('M-6 -50H6V-32C6 -24 16 -20 16 -8V46Q16 50 12 50H-12Q-16 50 -16 46V-8C-16 -20 -6 -24 -6 -32Z');
  ctx.fillStyle = grade(ctx, -16, 0, 16, 0, hsl(hue, 70, 16), hsl(hue, 75, 44), hsl(hue, 80, 62), hsl(hue, 75, 38), hsl(hue, 70, 14));
  ctx.fill(body);
  ctx.clip(body);
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.fillRect(-11, -20, 2.6, 66);
  ctx.fillStyle = 'rgba(255,255,255,.16)';
  ctx.fillRect(7, -40, 4, 86);
  ctx.fillStyle = grade(ctx, -16, 0, 16, 0, '#b9b2a4', '#fffdf6', '#fffdf6', '#a49c8c');
  ctx.fillRect(-16, 2, 32, 30);
  label(ctx, 28);
  ctx.fillStyle = grade(ctx, -7, 0, 7, 0, '#6f4c12', '#ffe39a', '#7f5a18');
  ctx.fillRect(-7, -50, 14, 9);
  ctx.restore();
}

function can(ctx: Ctx, x: number, y: number, s: number, tilt: number, hue: number, name: string, face: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(s / 100, s / 100);
  const body = new Path2D('M-22 -46Q0 -52 22 -46L26 -40V40L21 47Q0 53 -21 47L-26 40V-40Z');
  ctx.fillStyle = grade(ctx, -26, 0, 26, 0, hsl(hue, 85, 22), hsl(hue, 88, 48), hsl(hue, 92, 60), hsl(hue, 88, 42), hsl(hue, 85, 18));
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = hsl(hue + 40, 95, 62);
  ctx.fill(new Path2D('M-30 24C-10 2 8 34 30 8V26C10 48 -8 18 -30 42Z'));
  letter(ctx, name, 0, -8, 40, 24, { face, ink: '#ffffff', outline: hsl(hue, 85, 18), slant: 0.12 });
  ctx.fillStyle = 'rgba(255,255,255,.42)';
  ctx.fillRect(-17, -50, 4, 104);
  const rand = seeded(Math.round(hue * 7) + 3);
  for (let i = 0; i < 90; i++) {
    const dx = rand() * 52 - 26, dy = rand() * 96 - 48, r = 0.4 + rand() * 1.1;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = grade(ctx, -22, 0, 22, 0, '#8d949b', '#f7f9fa', '#99a1a8');
  ctx.beginPath();
  ctx.ellipse(0, -46, 21, 4.4, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#6d757c';
  ctx.beginPath();
  ctx.ellipse(0, -46, 5, 1.6, 0, 0, 7);
  ctx.fill();
  ctx.restore();
}

function burger(ctx: Ctx, x: number, y: number, s: number): void {
  softShadow(ctx, x, y + s * 0.36, s * 0.62, s * 0.09, 0.55);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 100, s / 100);
  const layer = (d: string, ...c: string[]) => {
    ctx.fillStyle = grade(ctx, 0, -40, 0, 38, ...c);
    ctx.fill(new Path2D(d));
  };
  ctx.fillStyle = grade(ctx, 0, 18, 0, 36, '#d98d3c', '#9b5317');
  ctx.fill(new Path2D('M-46 20H46Q48 36 34 36H-34Q-48 36 -46 20Z'));
  ctx.fillStyle = grade(ctx, 0, 6, 0, 22, '#7a4022', '#3c1a0c');
  ctx.fill(new Path2D('M-50 13Q-50 6 -44 7Q-30 4 -14 7Q4 4 20 7Q36 4 46 7Q51 8 50 14Q50 22 42 21H-42Q-50 21 -50 13Z'));
  ctx.fillStyle = grade(ctx, 0, 0, 0, 16, '#ffce3f', '#f29b16');
  ctx.fill(new Path2D('M-48 3H48L38 8L30 17L20 8H-8L-18 14L-28 8Z'));
  ctx.fillStyle = '#c8281e';
  ctx.fill(new Path2D('M-44 -3Q-24 -7 -4 -3Q18 -7 45 -3V3H-44Z'));
  layer('M-52 -4Q-46 -14 -38 -7Q-30 -15 -21 -7Q-12 -15 -3 -7Q6 -15 14 -7Q23 -15 31 -7Q40 -14 52 -5Q44 2 34 -2Q24 3 14 -2Q4 3 -6 -2Q-16 3 -26 -2Q-38 3 -52 -4Z', '#a7d64b', '#6cab2a', '#3f7c18');
  ctx.fillStyle = grade(ctx, 0, -46, 0, -8, '#f4bd66', '#d98632', '#a85a1b');
  ctx.fill(new Path2D('M-46 -10C-46 -36 -24 -46 0 -46S46 -36 46 -10Q0 -4 -46 -10Z'));
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fill(new Path2D('M-32 -26C-26 -38 -10 -42 4 -41C-10 -36 -24 -32 -32 -26Z'));
  const rand = seeded(5);
  ctx.fillStyle = '#fff0cf';
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI, r = rand() * 0.85;
    ctx.save();
    ctx.translate(Math.cos(a) * 42 * r, -14 - Math.sin(a) * 30 * r);
    ctx.rotate(rand() * 3);
    ctx.beginPath();
    ctx.ellipse(0, 0, 2.1, 1.1, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function sneaker(ctx: Ctx, x: number, y: number, s: number, main: string, accent: string): void {
  softShadow(ctx, x, y + s * 0.27, s * 0.55, s * 0.05, 0.45);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 100, s / 100);
  ctx.fillStyle = grade(ctx, 0, 12, 0, 27, '#ffffff', '#c9ced3');
  ctx.fill(new Path2D('M-50 14C-50 26 -46 27 -36 27H40C52 27 54 20 50 13C30 17 -30 17 -50 14Z'));
  ctx.fillStyle = accent;
  ctx.fill(new Path2D('M-50 20C-30 24 30 24 52 19L51 23C30 27 -30 27 -49 24Z'));
  ctx.fillStyle = main;
  ctx.fill(new Path2D('M-50 15C-52 0 -50 -14 -46 -26C-38 -22 -28 -24 -20 -29C-12 -14 4 -6 20 -2C40 2 50 4 51 14C30 18 -30 18 -50 15Z'));
  ctx.fillStyle = grade(ctx, 0, -28, 0, 16, 'rgba(255,255,255,.3)', 'rgba(255,255,255,0)', 'rgba(0,0,0,.35)');
  ctx.fill(new Path2D('M-50 15C-52 0 -50 -14 -46 -26C-38 -22 -28 -24 -20 -29C-12 -14 4 -6 20 -2C40 2 50 4 51 14C30 18 -30 18 -50 15Z'));
  ctx.fillStyle = accent;
  ctx.fill(new Path2D('M-34 6C-20 10 0 6 14 -4C4 8 -14 16 -34 12ZM-50 2L-49 -14L-41 -12L-42 4Z'));
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) ctx.stroke(new Path2D(`M${-17 + i * 6.4} ${-20 + i * 3.9}L${-9 + i * 6.4} ${-24 + i * 4.3}`));
  ctx.restore();
}

function watch(ctx: Ctx, x: number, y: number, r: number, dial: string, metal: string[]): void {
  const strap = grade(ctx, x - r * 0.6, 0, x + r * 0.6, 0, '#17100c', '#5a3a26', '#6d4a31', '#3a2416', '#120c08');
  ctx.fillStyle = strap;
  ctx.fillRect(x - r * 0.56, y - r * 2.6, r * 1.12, r * 5.2);
  ctx.strokeStyle = 'rgba(255,225,180,.45)';
  ctx.setLineDash([r * 0.07, r * 0.05]);
  ctx.lineWidth = r * 0.025;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + s * r * 0.48, y - r * 2.6);
    ctx.lineTo(x + s * r * 0.48, y + r * 2.6);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = grade(ctx, x - r, y - r, x + r, y + r, ...metal);
  ctx.fillRect(x + r * 0.95, y - r * 0.12, r * 0.22, r * 0.24);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
  orb(ctx, x, y, r * 0.84, dial, dial, '#05070a');
  ctx.strokeStyle = metal[1];
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, long = i % 5 === 0;
    ctx.lineWidth = r * (long ? 0.045 : 0.012);
    ctx.beginPath();
    ctx.moveTo(x + Math.sin(a) * r * 0.78, y - Math.cos(a) * r * 0.78);
    ctx.lineTo(x + Math.sin(a) * r * (long ? 0.62 : 0.72), y - Math.cos(a) * r * (long ? 0.62 : 0.72));
    ctx.stroke();
  }
  for (const [a, l, t] of [[-0.92, 0.42, 0.06], [0.96, 0.64, 0.042], [2.5, 0.68, 0.014]] as const) {
    ctx.lineWidth = r * t;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(a) * r * l, y - Math.cos(a) * r * l);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,.13)';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.84, 3.4, 5.3);
  ctx.fill();
}

function car(ctx: Ctx, x: number, y: number, s: number, hue: number, glass = '#0b1118'): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 100, s / 100);
  softShadow(ctx, 0, 15, 58, 5, 0.8);
  const body = new Path2D('M-51 10C-53 2 -52 -3 -46 -5C-38 -7 -31 -8 -25 -10C-16 -18 -8 -21 6 -21C18 -21 26 -16 33 -9C42 -8 49 -5 51 0C52 5 52 8 50 11H42A9 9 0 0 0 24 11H-22A9 9 0 0 0 -40 11Z');
  ctx.fillStyle = grade(ctx, 0, -22, 0, 12, hsl(hue, 75, 72), hsl(hue, 80, 46), hsl(hue, 85, 24), hsl(hue, 80, 10));
  ctx.fill(body);
  ctx.fillStyle = grade(ctx, 0, -20, 0, -8, glass, '#6e8aa3', glass);
  ctx.fill(new Path2D('M-20 -10C-13 -16 -7 -18.6 3 -18.8V-9.4ZM6 -18.8C15 -18.6 21 -15 27 -9L6 -9.4Z'));
  ctx.strokeStyle = 'rgba(255,255,255,.55)';
  ctx.lineWidth = 0.7;
  ctx.stroke(new Path2D('M-47 -2C-20 -8 20 -8 49 -1'));
  ctx.fillStyle = '#fff6d8';
  ctx.fill(new Path2D('M-51 0C-48 -2 -44 -3 -41 -3L-44 1Z'));
  ctx.fillStyle = '#ff3b30';
  ctx.fill(new Path2D('M51 0L44 -4L45 -1Z'));
  for (const wx of [-31, 33]) {
    orb(ctx, wx, 11, 8, '#30353a', '#111417', '#050607');
    orb(ctx, wx, 11, 5.4, '#f1f4f6', '#a3abb2', '#4c5359');
    ctx.strokeStyle = '#2a2f34';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 5; i++) ctx.stroke(new Path2D(`M${wx} 11L${wx + Math.cos(i * 1.257) * 5} ${11 + Math.sin(i * 1.257) * 5}`));
  }
  ctx.restore();
}

function phone(ctx: Ctx, x: number, y: number, s: number, tilt: number, hue: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.shadowColor = 'rgba(0,0,0,.4)';
  ctx.shadowBlur = s * 0.1;
  ctx.shadowOffsetY = s * 0.04;
  panel(ctx, -s * 0.25, -s * 0.5, s * 0.5, s, s * 0.07, grade(ctx, -s * 0.25, 0, s * 0.25, 0, '#dfe3e6', '#8b9299', '#e9ecee', '#6d747b'));
  ctx.shadowColor = 'transparent';
  panel(ctx, -s * 0.235, -s * 0.485, s * 0.47, s * 0.97, s * 0.058, '#050607');
  ctx.beginPath();
  ctx.roundRect(-s * 0.222, -s * 0.472, s * 0.444, s * 0.944, s * 0.05);
  ctx.clip();
  fill(ctx, 0, 0, '#000');
  ctx.fillStyle = grade(ctx, -s * 0.2, -s * 0.5, s * 0.2, s * 0.5, hsl(hue, 90, 66), hsl(hue + 50, 90, 52), hsl(hue + 110, 80, 30));
  ctx.fillRect(-s, -s, s * 2, s * 2);
  for (let i = 0; i < 4; i++) orb(ctx, Math.sin(i * 2.1 + hue) * s * 0.16, (i - 1.5) * s * 0.22, s * (0.16 - i * 0.02), hsl(hue + i * 34, 95, 78, 0.95), hsl(hue + i * 34 + 20, 90, 50, 0.85));
  panel(ctx, -s * 0.06, -s * 0.45, s * 0.12, s * 0.03, s * 0.02, '#050607');
  ctx.restore();
}

// ---- Campaigns ---------------------------------------------------------------------------------

const quietProduct: Campaign = (ctx, w, h, u, rand) => {
  const hue = rand() * 360;
  fill(ctx, w, h, grade(ctx, 0, 0, 0, h, '#ffffff', '#eceef0'));
  const wide = w > h * 1.3;
  phone(ctx, wide ? w * 0.72 : w / 2, h * (wide ? 0.62 : 0.68), u * 0.94, wide ? -0.18 : 0.08, hue);
  const face = pick(rand, ['josefin-sans', 'zilla-slab', 'unica-one']);
  letter(ctx, pick(rand, ['Hello again.', 'Light. Years ahead.', 'It just folds.', 'Seen in a new light.']), wide ? w * 0.28 : w / 2, h * (wide ? 0.44 : 0.14), w * (wide ? 0.42 : 0.8), u * 0.13, { face, ink: '#1b1d1f' });
  letter(ctx, pick(rand, ['nova 9', 'aria one', 'halo mini']), wide ? w * 0.28 : w / 2, h * (wide ? 0.58 : 0.22), w * 0.3, u * 0.055, { face, ink: '#7b8188' });
};

const burgerHero: Campaign = (ctx, w, h, u, rand) => {
  const warm = pick(rand, [['#ffc21a', '#f28a00', '#7d1a10'], ['#e8261c', '#a00f12', '#ffe9b8'], ['#184d3a', '#0c2b20', '#ffcf4a']]);
  const g = ctx.createRadialGradient(w * 0.35, h * 0.55, 0, w * 0.35, h * 0.55, Math.max(w, h) * 0.8);
  g.addColorStop(0, warm[0]);
  g.addColorStop(1, warm[1]);
  fill(ctx, w, h, g);
  const wide = w > h * 1.3;
  burger(ctx, wide ? w * 0.3 : w / 2, wide ? h * 0.52 : h * 0.62, u * (wide ? 0.86 : 0.84));
  const x = wide ? w * 0.74 : w / 2;
  const face = pick(rand, ['titan-one', 'bangers', 'alfa-slab-one', 'shrikhand']);
  letter(ctx, pick(rand, ['STACKED.', 'Go BIG', 'MELT DOWN', 'Messy? Good.']), x, wide ? h * 0.36 : h * 0.17, wide ? w * 0.42 : w * 0.86, u * 0.3, { face, ink: warm[2], stretch: 1.2 });
  ctx.save();
  ctx.translate(x, wide ? h * 0.72 : h * 0.33);
  ctx.rotate(-0.08);
  panel(ctx, -u * 0.27, -u * 0.09, u * 0.54, u * 0.18, u * 0.03, warm[2]);
  letter(ctx, pick(rand, ['only 5.99', '2 for 9', 'till 4am']), 0, 0, u * 0.46, u * 0.1, { face: 'permanent-marker', ink: warm[0] });
  ctx.restore();
};

const filmPoster: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [18, 195, 265, 345]);
  fill(ctx, w, h, grade(ctx, 0, 0, 0, h, hsl(hue + 190, 60, 7), hsl(hue + 10, 70, 24), hsl(hue, 90, 58), hsl(hue + 25, 95, 78), '#0a0b0e'));
  orb(ctx, w / 2, h * 0.52, u * 0.3, hsl(hue + 30, 100, 92), hsl(hue + 20, 100, 72), hsl(hue + 5, 95, 58));
  ridge(ctx, w, h * 0.72, h * 0.16, 7, rand, hsl(hue + 180, 35, 13), h);
  ridge(ctx, w, h * 0.82, h * 0.1, 11, rand, '#07080a', h);
  // A lone figure against the sun.
  shape(ctx, 'M0 -10A3 3 0 1 1 .1 -10ZM-3 -9.4Q0 -11 3 -9.4L5 1L3.4 1.4L2.6 -3V13H.6L0 3L-.6 13H-2.6V-3L-3.4 1.4L-5 1Z', w / 2, h * 0.67, u * 0.0095, '#07080a');
  letter(ctx, pick(rand, ['THE LONG HOUR', 'EMBERFALL', 'NO ONE LEFT TO CALL', 'SOUTH OF NOWHERE', 'VESPER']), w / 2, h * 0.2, w * 0.86, h * 0.13, { face: pick(rand, ['cinzel', 'bebas-neue', 'unica-one', 'special-elite']), ink: '#f8f1e4', track: 0.14 });
  letter(ctx, pick(rand, ['SOME LIGHTS SHOULD STAY OFF', 'EVERY MINUTE COSTS', 'HOME IS THE LAST PLACE TO LOOK']), w / 2, h * 0.08, w * 0.6, h * 0.022, { face: 'oswald', ink: '#d9cbb4', track: 0.25 });
  letter(ctx, 'A FILM BY ILSE MARCHETTI   ·   ORIN VALE   DAGNY OKORO   TAM RUIZ', w / 2, h * 0.9, w * 0.8, h * 0.02, { face: 'bebas-neue', ink: '#a79f90', track: 0.08 });
  letter(ctx, 'IN CINEMAS FRIDAY', w / 2, h * 0.95, w * 0.5, h * 0.028, { face: 'oswald', ink: '#f8f1e4', track: 0.12 });
};

const mountainTrip: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [200, 28, 320]);
  fill(ctx, w, h, grade(ctx, 0, 0, 0, h * 0.75, hsl(hue, 70, 52), hsl(hue + 15, 70, 78), '#fff3df'));
  for (let i = 0; i < 4; i++) ridge(ctx, w, h * (0.62 + i * 0.11), h * (0.36 - i * 0.05), 5 + i * 2, rand, grade(ctx, 0, h * 0.3, 0, h, hsl(hue + 20, 40 - i * 4, 76 - i * 17), hsl(hue + 25, 36, 60 - i * 15)), h);
  letter(ctx, pick(rand, ['Norway', 'Patagonia', 'Nepal', 'Iceland']), w * 0.06, h * 0.2, w * 0.6, h * 0.24, { face: pick(rand, ['great-vibes', 'pacifico', 'playfair-display', 'lobster']), ink: '#ffffff', align: 'left', shadow: 'rgba(20,40,70,.25)' });
  letter(ctx, pick(rand, ['from 89 one way', 'four flights a day', 'you have the leave. take it.']), w * 0.065, h * 0.4, w * 0.4, u * 0.055, { face: 'josefin-sans', ink: '#17324d', align: 'left' });
  shape(ctx, 'M-10 0L-3 -1L1 -8H3L1.6 -1L8 -.6Q10 0 8 .6L1.6 1L3 8H1L-3 1L-10 0L-12 -3H-11L-9 -.6Z', w * 0.82, h * 0.2, u * 0.011, '#ffffff');
  letter(ctx, 'meridian air', w * 0.94, h * 0.92, w * 0.26, u * 0.06, { face: 'righteous', ink: '#ffffff', align: 'right' });
};

const swissType: Campaign = (ctx, w, h, u, rand) => {
  const [ground, ink, mark] = pick(rand, [['#e63022', '#ffffff', '#111111'], ['#f2eee3', '#111111', '#1746d1'], ['#ffd400', '#111111', '#e4002b']] as const);
  fill(ctx, w, h, ground);
  ctx.fillStyle = mark;
  ctx.save();
  ctx.translate(w * 0.78, h * 0.42);
  ctx.rotate(-0.5);
  for (let i = 0; i < 9; i++) ctx.fillRect(-u * 0.5 + i * u * 0.12, -u * (0.2 + i * 0.05), u * 0.055, u * (0.4 + i * 0.1));
  ctx.restore();
  const lines = pick(rand, [['modern', 'art', 'museum'], ['design', 'week', '24'], ['form', 'follows', 'fun']]);
  lines.forEach((line, i) => letter(ctx, line, w * 0.05, h * (0.36 + i * 0.22), w * 0.62, h * 0.18, { face: 'archivo-black', ink, align: 'left', track: -0.04 }));
  letter(ctx, 'until 12 october · open late thursdays', w * 0.05, h * 0.08, w * 0.4, u * 0.04, { face: 'archivo-black', ink, align: 'left' });
};

const sodaSplash: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [348, 205, 95, 28]);
  const g = ctx.createRadialGradient(w / 2, h * 0.55, 0, w / 2, h * 0.55, Math.max(w, h) * 0.7);
  g.addColorStop(0, hsl(hue + 30, 100, 84));
  g.addColorStop(0.5, hsl(hue + 12, 95, 60));
  g.addColorStop(1, hsl(hue, 90, 34));
  fill(ctx, w, h, g);
  for (let i = 0; i < 26; i++) {
    const a = rand() * 6.28, r = u * (0.3 + rand() * 0.7), s = u * (0.01 + rand() * 0.05);
    orb(ctx, w / 2 + Math.cos(a) * r * (w / u) * 0.7, h * 0.55 + Math.sin(a) * r * 0.75, s, 'rgba(255,255,255,.95)', hsl(hue + 25, 95, 80, 0.55), hsl(hue, 90, 50, 0.7));
  }
  const name = pick(rand, ['ZAPPO', 'Fizz!', 'KIKI', 'Bolt']), face = pick(rand, ['bangers', 'fredoka-one', 'lobster', 'righteous']);
  can(ctx, w / 2, h * 0.52, u * 0.86, 0.16, hue, name, face);
  for (let i = 0; i < 5; i++) orb(ctx, w / 2 + (i - 2) * u * 0.17, h * 0.95 + (i % 2) * u * 0.03, u * 0.12, 'rgba(255,255,255,.95)', 'rgba(205,235,255,.7)', 'rgba(150,200,235,.55)');
  if (w > h * 1.3) {
    letter(ctx, pick(rand, ['Ice', 'Wake', 'Loud']), w * 0.17, h * 0.5, w * 0.27, u * 0.3, { face, ink: '#ffffff', slant: 0.1 });
    letter(ctx, pick(rand, ['cold.', 'up!', 'taste']), w * 0.84, h * 0.5, w * 0.25, u * 0.3, { face, ink: '#ffffff', slant: 0.1 });
  } else letter(ctx, pick(rand, ['ice cold', 'zero sugar', 'shake it']), w / 2, h * 0.09, w * 0.7, u * 0.13, { face, ink: '#ffffff' });
};

const watchStill: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [215, 150, 20]);
  fill(ctx, w, h, grade(ctx, 0, 0, w, h, hsl(hue, 30, 5), hsl(hue, 34, 15), hsl(hue, 30, 4)));
  const wide = w > h * 1.3, metal = pick(rand, [['#fff1c4', '#d9a441', '#6e4a12', '#f7d98c'], ['#ffffff', '#b9c0c6', '#5a6168', '#eef1f3']]);
  watch(ctx, wide ? w * 0.7 : w / 2, h * (wide ? 0.5 : 0.42), u * (wide ? 0.34 : 0.33), hsl(hue, 45, 22), metal);
  const x = wide ? w * 0.27 : w / 2, y = wide ? h * 0.48 : h * 0.86;
  if (!wide) fill(ctx, 0, 0, '#000');
  letter(ctx, pick(rand, ['Halvorsen', 'Delacourt', 'Marchetti']), x, y, w * (wide ? 0.36 : 0.62), u * 0.1, { face: 'playfair-display', ink: ['#fbeecb', '#cda75a'] });
  letter(ctx, pick(rand, ['GENÈVE  ·  1881', 'MAKERS OF FEW WATCHES', 'SINCE 1904']), x, y + u * 0.1, w * 0.3, u * 0.026, { face: 'josefin-sans', ink: '#c5b893', track: 0.3 });
};

const gigBill: Campaign = (ctx, w, h, _u, rand) => {
  const hue = rand() * 360;
  fill(ctx, w, h, hsl(hue, 80, 60));
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = i % 2 ? hsl(hue + 150, 75, 45) : hsl(hue + 40, 95, 68);
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.36);
    const a = (i / 40) * Math.PI * 2;
    ctx.arc(w / 2, h * 0.36, w + h, a, a + Math.PI / 40);
    ctx.fill();
  }
  letter(ctx, pick(rand, ['SOLAR FAIR', 'MUD & MUSIC', 'LOW TIDE FEST']), w / 2, h * 0.17, w * 0.9, h * 0.16, { face: pick(rand, ['shrikhand', 'bungee', 'monoton', 'rubik-mono-one']), ink: '#fff7e0', outline: hsl(hue + 200, 70, 16), bow: 0.05 });
  const acts = ['THE MILDEW', 'Ana Kestrel', 'BRASS KNEES', 'Otter Radio', 'dj vacuum', 'TIN CATHEDRAL', 'Little Sirens', 'MOSS', 'Wax Ghost', 'PAPERWEIGHT', 'Halogen Kids', 'Bruno & The Ferries'];
  const faces = ['anton', 'alfa-slab-one', 'oswald', 'zilla-slab'], start = Math.floor(rand() * 12);
  let y = h * 0.36;
  [1, 1, 2, 3, 3].forEach((count, row) => {
    const size = h * (0.1 - row * 0.014);
    const line = Array.from({ length: count }, (_, k) => acts[(start + row * 2 + k * 5) % 12]).join('  ★  ');
    letter(ctx, line, w / 2, y, w * 0.86, size * 0.75, { face: faces[row % 4], ink: hsl(hue + 200, 70, 14) });
    y += size * 1.12;
  });
  letter(ctx, pick(rand, ['14–16 JUNE · RIVER MEADOW', '3 DAYS · 40 BANDS · 1 FIELD']), w / 2, h * 0.93, w * 0.8, h * 0.045, { face: 'anton', ink: '#fff7e0', outline: hsl(hue + 200, 70, 16) });
};

const oneLineBank: Campaign = (ctx, w, h, u, rand) => {
  const [ground, ink] = pick(rand, [['#0b3b2e', '#e9f5d8'], ['#ff6a4d', '#2a0f0a'], ['#ded3f7', '#2a1558'], ['#102a56', '#ffd9a0']] as const);
  fill(ctx, w, h, ground);
  const copy = pick(rand, [['Your money', 'called. It', 'misses you.'], ['Rent day', 'should be', 'boring.'], ['Fees?', 'We forgot', 'to add any.']]);
  copy.forEach((line, i) => letter(ctx, line, w * 0.07, h * (0.25 + i * 0.2), w * 0.84, h * 0.17, { face: pick(seeded(w), ['dm-serif-display', 'zilla-slab', 'josefin-sans']), ink, align: 'left' }));
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(w * 0.07 + u * 0.05, h * 0.88, u * 0.05, 0, 7);
  ctx.fill();
  letter(ctx, pick(rand, ['pebble', 'plainbank', 'tuppence']), w * 0.07 + u * 0.13, h * 0.88, w * 0.3, u * 0.08, { face: 'fredoka-one', ink, align: 'left' });
};

const nightDrive: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [355, 210, 40]);
  fill(ctx, w, h, grade(ctx, 0, 0, 0, h, '#05070d', '#1c1a33', '#d4622d', '#0b0b0f'));
  ridge(ctx, w, h * 0.66, h * 0.14, 8, rand, '#0b0c14', h);
  ctx.fillStyle = grade(ctx, 0, h * 0.64, 0, h, '#2b2d34', '#08090b');
  ctx.fillRect(0, h * 0.66, w, h);
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,80,50' : '255,220,170'},${0.1 + rand() * 0.4})`;
    ctx.fillRect(rand() * w * 0.4, h * (0.68 + rand() * 0.26), w * (0.2 + rand() * 0.6), u * 0.005);
  }
  car(ctx, w / 2, h * 0.68, Math.min(w * 0.72, h * 1.5), hue);
  letter(ctx, pick(rand, ['VANTE', 'KESTREL', 'ORYX']), w / 2, h * 0.17, w * 0.6, h * 0.1, { face: pick(rand, ['syncopate', 'orbitron', 'unica-one']), ink: '#ffffff', track: 0.35 });
  letter(ctx, pick(rand, ['The quiet way to arrive.', 'Zero to elsewhere.', 'Take the long way.']), w / 2, h * 0.29, w * 0.42, h * 0.045, { face: 'josefin-sans', ink: '#ffd7b5' });
};

const shoeDrop: Campaign = (ctx, w, h, u, rand) => {
  const hue = rand() * 360;
  fill(ctx, w, h, hsl(hue, 85, 55));
  const big = pick(rand, ['RUN', 'FAST', 'GO', 'MOVE']);
  for (let i = 0; i < 3; i++) letter(ctx, big, w / 2, h * (0.18 + i * 0.33), w * 0.98, h * 0.3, { face: 'anton', ink: i === 1 ? hsl(hue, 90, 72) : hsl(hue, 85, 48), stretch: 5 });
  ctx.save();
  ctx.translate(w / 2, h * 0.52);
  ctx.rotate(-0.2);
  sneaker(ctx, 0, 0, Math.min(w * 0.8, h * 1.25), '#f7f7f4', hsl(hue + 180, 90, 45));
  ctx.restore();
  letter(ctx, pick(rand, ['tempo 3 — out now', 'made for monday', 'no days off']), w * 0.95, h * 0.94, w * 0.5, u * 0.06, { face: 'oswald', ink: '#ffffff', align: 'right', slant: 0.2 });
};

const perfume: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [340, 40, 280, 170]);
  fill(ctx, w, h, grade(ctx, 0, 0, w, h, hsl(hue, 45, 86), hsl(hue + 15, 50, 70), hsl(hue - 20, 45, 52)));
  // Folds of silk.
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(-10, h * (i / 8));
    ctx.bezierCurveTo(w * 0.3, h * (i / 8 - 0.25), w * 0.6, h * (i / 8 + 0.3), w + 10, h * (i / 8 - 0.05));
    ctx.lineWidth = u * 0.07;
    ctx.strokeStyle = i % 2 ? 'rgba(255,255,255,.16)' : hsl(hue - 15, 45, 38, 0.14);
    ctx.stroke();
  }
  const wide = w > h * 1.3;
  bottle(ctx, wide ? w * 0.26 : w / 2, h * (wide ? 0.52 : 0.6), u * 0.78, hue, (c, lw) => letter(c, 'N°7', 0, 17, lw * 0.7, 12, { face: 'playfair-display', ink: '#3a2a22' }));
  letter(ctx, pick(rand, ['Soirée', 'Velours', 'Minuit', 'Encore']), wide ? w * 0.68 : w / 2, h * (wide ? 0.46 : 0.12), w * (wide ? 0.5 : 0.8), u * 0.3, { face: pick(rand, ['great-vibes', 'abril-fatface', 'poiret-one']), ink: hsl(hue - 20, 50, 20) });
  letter(ctx, 'EAU DE PARFUM', wide ? w * 0.68 : w / 2, h * (wide ? 0.68 : 0.21), w * 0.34, u * 0.03, { face: 'josefin-sans', ink: hsl(hue - 20, 50, 20), track: 0.35 });
};

const pixelGame: Campaign = (ctx, w, h, u, rand) => {
  const hue = rand() * 360, s = u / 28;
  fill(ctx, w, h, hsl(hue, 60, 14));
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.fillRect(Math.floor((rand() * w) / s) * s, Math.floor((rand() * h * 0.6) / s) * s, s * 0.5, s * 0.5);
  }
  for (let x = 0; x < w / s; x++) {
    const top = Math.round(20 + Math.sin(x * 0.4 + hue) * 2 + Math.sin(x * 0.13) * 2) + Math.round((h - u) / s);
    for (let y = top; y < h / s; y++) {
      ctx.fillStyle = y === top ? hsl(hue + 110, 70, 55) : hsl(hue + 20 + ((x * 7 + y * 13) % 5) * 3, 45, 30 - ((x + y) % 2) * 4);
      ctx.fillRect(x * s, y * s, s, s);
    }
  }
  const beast = ['0011100', '0111110', '1101011', '1111111', '0111110', '0100010', '1100011'];
  for (let n = 0; n < 5; n++) beast.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === '0') return;
    ctx.fillStyle = hsl(hue + 60 * n, 90, 62);
    ctx.fillRect(w * (0.12 + n * 0.19) + (x - 3) * s, h * 0.5 + ((n % 2) * 2 + y) * s, s * 0.96, s * 0.96);
  }));
  letter(ctx, pick(rand, ['BLOB HEIST', 'DUNGEON TAX', 'CAVE & SAVE']), w / 2, h * 0.22, w * 0.88, h * 0.15, { face: 'press-start-2p', ink: ['#fff27a', '#ff8a2b'], outline: '#20050f' });
  letter(ctx, 'PRESS START', w / 2, h * 0.38, w * 0.3, h * 0.04, { face: 'press-start-2p', ink: '#ffffff' });
};

const coffeeCup: Campaign = (ctx, w, h, u, rand) => {
  const tone = pick(rand, [['#efe3cf', '#4a2c1a'], ['#c7d6c4', '#23392b'], ['#e9b9a0', '#4f1f1a']]);
  fill(ctx, w, h, tone[0]);
  const wide = w > h * 1.3, x = wide ? w * 0.3 : w / 2, y = h * (wide ? 0.5 : 0.64), r = u * 0.34;
  // Looking straight down into a cup.
  softShadow(ctx, x + r * 0.25, y + r * 0.3, r * 1.7, r * 1.6, 0.35);
  orb(ctx, x, y, r * 1.42, '#ffffff', '#f4f1ea', '#cfc8ba');
  orb(ctx, x, y, r * 1.12, '#e5dfd2', '#f9f7f2', '#d8d2c5');
  orb(ctx, x, y, r, '#ffffff', '#fdfcf8', '#e2dccf');
  orb(ctx, x, y, r * 0.9, '#c98a4e', '#a2622d', '#5a2e12');
  for (let i = 4; i > 0; i--) shape(ctx, 'M0 10C-13 1 -12 -9 -6 -9C-2 -9 0 -6 0 -4C0 -6 2 -9 6 -9C12 -9 13 1 0 10Z', x, y, (r / 17) * (i / 4), i % 2 ? '#a8672f' : '#f6e4c6');
  panel(ctx, x + r * 1.02, y - r * 0.12, r * 0.55, r * 0.24, r * 0.1, '#f1ede4', '#d8d2c5', 2);
  letter(ctx, pick(rand, ['slow down.', 'first, coffee', 'same again?', 'five more minutes']), wide ? w * 0.72 : w / 2, h * (wide ? 0.42 : 0.17), w * (wide ? 0.44 : 0.86), u * 0.17, { face: pick(rand, ['pacifico', 'lobster', 'dm-serif-display', 'special-elite']), ink: tone[1] });
  letter(ctx, pick(rand, ['Ember & Oak roasters', 'Tern Street Coffee']), wide ? w * 0.72 : w / 2, h * (wide ? 0.62 : 0.29), w * 0.36, u * 0.05, { face: 'zilla-slab', ink: tone[1] });
};

const cityHomes: Campaign = (ctx, w, h, u, rand) => {
  fill(ctx, w, h, '#f4f1ea');
  const top = h * 0.12, H = h * 0.64;
  ctx.fillStyle = grade(ctx, 0, top, 0, top + H, '#274b7a', '#e69a7a', '#ffd9a8');
  ctx.fillRect(w * 0.04, top, w * 0.92, H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(w * 0.04, top, w * 0.92, H);
  ctx.clip();
  for (let x = 0; x < w; ) {
    const bw = u * (0.06 + rand() * 0.12), bh = H * (0.25 + rand() * 0.6);
    ctx.fillStyle = grade(ctx, x, 0, x + bw, 0, '#1b2436', '#33415e', '#141b2a');
    ctx.fillRect(x, top + H - bh, bw, bh);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(255,215,140,${rand() < 0.45 ? 0.85 : 0.1})`;
      ctx.fillRect(x + bw * (0.12 + 0.2 * (i % 4)), top + H - bh + u * 0.015 + Math.floor(i / 4) * u * 0.026, bw * 0.12, u * 0.013);
    }
    x += bw + u * 0.008;
  }
  ctx.restore();
  letter(ctx, pick(rand, ['The Foundry Quarter', 'Harbour Row', 'Lantern Yard']), w * 0.04, h * 0.85, w * 0.52, h * 0.09, { face: pick(rand, ['poiret-one', 'cinzel', 'abril-fatface']), ink: '#22303f', align: 'left' });
  letter(ctx, pick(rand, ['1–3 bed homes. Show flat open.', 'Last 12 apartments']), w * 0.96, h * 0.86, w * 0.32, u * 0.045, { face: 'josefin-sans', ink: '#8a5a34', align: 'right' });
};

const freshProduce: Campaign = (ctx, w, h, u, rand) => {
  fill(ctx, w, h, pick(rand, ['#fdf8ec', '#e8f3dc', '#fff0d6']));
  const cols = Math.ceil(w / (u * 0.2)), rows = Math.ceil(h / (u * 0.2));
  const kinds = [['#ff9d3b', '#e0620e', '#8f3405'], ['#ff6b5b', '#c81e1e', '#5f0808'], ['#d5ec6a', '#86b51e', '#3f6a0b'], ['#ffe56b', '#f2b705', '#9a6500']];
  for (let i = 0; i < cols * rows; i++) {
    const c = i % cols, r = Math.floor(i / cols), x = (c + 0.5 + (r % 2) * 0.5) * u * 0.2, y = (r + 0.5) * u * 0.2;
    if (y > h * 0.26 && y < h * 0.74 && x > w * 0.12 && x < w * 0.88) continue;
    softShadow(ctx, x + u * 0.01, y + u * 0.02, u * 0.1, u * 0.09, 0.3);
    orb(ctx, x, y, u * 0.082, '#fffbe8', ...kinds[(c * 3 + r * 5) % 4]);
    shape(ctx, 'M0 0C2 -6 8 -7 10 -5C9 -1 4 2 0 0Z', x, y - u * 0.055, u * 0.005, '#3f7d22');
  }
  letter(ctx, pick(rand, ['Ripe now.', 'Picked at 5am', 'Wonky & proud']), w / 2, h * 0.44, w * 0.68, h * 0.22, { face: pick(rand, ['permanent-marker', 'titan-one', 'pacifico']), ink: '#2c4a17' });
  letter(ctx, pick(rand, ['Oranges 6 for 2', 'From farms within 40 miles']), w / 2, h * 0.63, w * 0.44, h * 0.07, { face: 'zilla-slab', ink: '#c2410c' });
};

const theatreBill: Campaign = (ctx, w, h, u, rand) => {
  const [a, b] = pick(rand, [['#7a0f1c', '#f7d78a'], ['#0f2f4a', '#ffd9a8'], ['#1d1d1f', '#ff5a3c']] as const);
  fill(ctx, w, h, a);
  // Curtain, parted.
  for (let i = 0; i < 24; i++) for (const s of [0, 1]) {
    const x = s ? w - (i * w) / 60 : (i * w) / 60;
    ctx.strokeStyle = i % 2 ? 'rgba(0,0,0,.28)' : 'rgba(255,255,255,.08)';
    ctx.lineWidth = w / 70;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + (s ? 1 : -1) * w * 0.02, h * 0.6, x + (s ? 1 : -1) * i * w * 0.012, h);
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, u * 0.5);
  g.addColorStop(0, 'rgba(255,240,205,.42)');
  g.addColorStop(1, 'rgba(255,240,205,0)');
  fill(ctx, w, h, g);
  letter(ctx, pick(rand, ['the', 'a new']), w / 2, h * 0.24, w * 0.2, h * 0.06, { face: 'great-vibes', ink: b });
  letter(ctx, pick(rand, ['Understudy', 'Night Cleaner', 'Sea Captain']), w / 2, h * 0.42, w * 0.66, h * 0.22, { face: pick(rand, ['abril-fatface', 'playfair-display', 'monoton']), ink: b, shadow: 'rgba(0,0,0,.5)' });
  letter(ctx, '★★★★★  “I missed my train and did not care”', w / 2, h * 0.62, w * 0.6, h * 0.045, { face: 'special-elite', ink: '#fff6e2' });
  letter(ctx, pick(rand, ['ORPHEUM THEATRE', 'THE OLD PALACE', 'ROYAL COURT']), w / 2, h * 0.84, w * 0.42, h * 0.055, { face: 'cinzel', ink: b, track: 0.16 });
};

const publicNotice: Campaign = (ctx, w, h, u, rand) => {
  const hue = pick(rand, [190, 145, 255, 12]);
  fill(ctx, w, h, hsl(hue, 45, 90));
  // Flat cut-paper scene: hills, sun, cyclists' path.
  orb(ctx, w * 0.78, h * 0.3, u * 0.14, hsl(45, 95, 70), hsl(40, 95, 62));
  ridge(ctx, w, h * 0.72, h * 0.3, 4, rand, hsl(hue, 40, 68), h);
  ridge(ctx, w, h * 0.88, h * 0.3, 5, rand, hsl(hue, 45, 48), h);
  ridge(ctx, w, h * 1.02, h * 0.24, 3, rand, hsl(hue, 50, 28), h);
  const bx = w * 0.7, by = h * 0.78, k = u * 0.011;
  shape(ctx, 'M-9 6A6 6 0 1 1 -9.1 6M9 6A6 6 0 1 1 9.1 6M-9 6L-3 -4H6L9 6M-3 -4L0 6L6 -4M-5 -5H-1M6 -4L5 -8H9', bx, by, k, '#ffffff', 1.4);
  letter(ctx, pick(rand, ['Leave the car.', 'Ride together.', 'Two wheels, one city.']), w * 0.06, h * 0.2, w * 0.58, h * 0.15, { face: pick(rand, ['fredoka-one', 'righteous', 'josefin-sans']), ink: hsl(hue, 55, 22), align: 'left' });
  letter(ctx, 'City Transport Office', w * 0.06, h * 0.93, w * 0.3, u * 0.045, { face: 'oswald', ink: '#ffffff', align: 'left' });
};

const CAMPAIGNS: Campaign[] = [
  quietProduct, burgerHero, gigBill, mountainTrip, nightDrive, filmPoster, swissType, sodaSplash, perfume,
  oneLineBank, shoeDrop, coffeeCup, pixelGame, watchStill, cityHomes, theatreBill, freshProduce, publicNotice,
];
/** Campaigns made for a tall sheet, and those that only work wide. */
const TALL = new Set<Campaign>([filmPoster, gigBill, watchStill, perfume, quietProduct, sodaSplash, coffeeCup, burgerHero]);

export interface AdSlot { x: number; y: number; w: number; h: number }
export const AD_SHEET: [number, number] = [2048, 1536];
/** Sites come in different shapes, as they do on real walls. */
export const AD_SLOTS: AdSlot[] = [
  { x: 0, y: 0, w: 1024, h: 512 }, { x: 0, y: 512, w: 512, h: 768 }, { x: 1024, y: 512, w: 1024, h: 384 }, { x: 1024, y: 0, w: 1024, h: 512 }, { x: 512, y: 512, w: 512, h: 768 },
  { x: 1024, y: 896, w: 1024, h: 384 }, { x: 0, y: 1280, w: 512, h: 256 }, { x: 512, y: 1280, w: 512, h: 256 }, { x: 1024, y: 1280, w: 512, h: 256 }, { x: 1536, y: 1280, w: 512, h: 256 },
];

/** `count` campaigns that differ from each other, starting from a point that depends on the place. */
function booking(seed: number, slots: AdSlot[]): Campaign[] {
  const free = CAMPAIGNS.map((_, i) => CAMPAIGNS[(seed + i * 7) % CAMPAIGNS.length]);
  return slots.map((slot) => {
    const tall = slot.h > slot.w;
    const at = free.findIndex((c) => TALL.has(c) === tall);
    return free.splice(Math.max(0, at), 1)[0];
  });
}

export function advertSheet(seed: number): THREE.CanvasTexture {
  const jobs = booking(seed, AD_SLOTS).map((draw, i) => {
    const { x, y, w, h } = AD_SLOTS[i];
    return inCell(x, y, w, h, (ctx) => draw(ctx, w, h, Math.min(w, h), seeded(seed * 131 + i * 17 + 5)));
  });
  return paintedTexture(AD_SHEET[0], AD_SHEET[1], jobs);
}

/** Loose adverts for the sheet of street signs. */
export const roofAdverts = [sodaSplash, pixelGame, nightDrive, theatreBill].map((draw, i) => (ctx: Ctx, w: number, h: number) => draw(ctx, w, h, Math.min(w, h), seeded(900 + i)));

// ---- Menus -------------------------------------------------------------------------------------

/** Three boards over a counter that belong together but each do their own job. */
export function menuBoards(quick: boolean, seed: number): THREE.CanvasTexture {
  const rand = seeded(seed), face = quick ? pick(rand, ['titan-one', 'archivo-black', 'oswald', 'righteous']) : pick(rand, ['permanent-marker', 'special-elite', 'zilla-slab', 'pacifico']);
  const list = (ctx: Ctx, rows: Array<[string, string]>, x: number, y: number, w: number, step: number, ink: string, price: string, body: string) => rows.forEach(([name, cost], i) => {
    letter(ctx, name, x, y + i * step, w * 0.72, step * 0.5, { face: body, ink, align: 'left' });
    letter(ctx, cost, x + w, y + i * step, w * 0.2, step * 0.48, { face: body, ink: price, align: 'right' });
  });
  const board = (n: number, draw: (ctx: Ctx, w: number, h: number) => void) => inCell(n * 682, 0, 682, 384, draw);
  if (quick) {
    const hot = pick(rand, ['#c8102e', '#e4572e', '#0b6b4a']);
    return paintedTexture(2046, 384, [
      board(0, (ctx, w, h) => {
        fill(ctx, w, h, '#fffaf0');
        burger(ctx, w * 0.24, h * 0.56, h * 0.52);
        letter(ctx, 'Burgers', w * 0.24, h * 0.14, w * 0.4, h * 0.15, { face, ink: hot });
        list(ctx, [['Classic', '6.50'], ['Double', '8.20'], ['Smoky bacon', '8.90'], ['Halloumi', '7.40'], ['Crispy chicken', '7.90']], w * 0.5, h * 0.16, w * 0.44, h * 0.17, '#241a14', hot, 'zilla-slab');
      }),
      board(1, (ctx, w, h) => {
        fill(ctx, w, h, hot);
        burger(ctx, w * 0.3, h * 0.6, h * 0.56);
        can(ctx, w * 0.62, h * 0.58, h * 0.6, 0.08, 8, 'cola', 'lobster');
        letter(ctx, 'MEAL DEAL', w * 0.38, h * 0.14, w * 0.6, h * 0.16, { face, ink: '#ffffff' });
        orb(ctx, w * 0.86, h * 0.36, h * 0.2, '#fff3a8', '#ffd21f', '#ffbe00');
        letter(ctx, '9.99', w * 0.86, h * 0.36, h * 0.3, h * 0.14, { face, ink: hot });
      }),
      board(2, (ctx, w, h) => {
        fill(ctx, w, h, '#2a1c16');
        letter(ctx, 'Sides & Shakes', w * 0.5, h * 0.14, w * 0.8, h * 0.13, { face, ink: '#ffd21f' });
        list(ctx, [['Fries', '2.90'], ['Onion rings', '3.40'], ['Slaw', '2.20'], ['Vanilla shake', '4.10']], w * 0.08, h * 0.36, w * 0.84, h * 0.17, '#fff3e0', '#ffd21f', 'zilla-slab');
      }),
    ]);
  }
  const chalk = ['#f4efe2', '#f0c96a', '#e99a85', '#a9d3bd'], ground = pick(rand, ['#232a28', '#2b2622', '#1f2833']);
  const slate = (title: string, ink: string, rows: Array<[string, string]>, foot: string) => (ctx: Ctx, w: number, h: number) => {
    fill(ctx, w, h, ground);
    for (let i = 0; i < 20; i++) softShadow(ctx, rand() * w, rand() * h, h * 0.4, h * 0.12, 0.12);
    letter(ctx, title, w / 2, h * 0.15, w * 0.6, h * 0.16, { face, ink });
    shape(ctx, 'M-40 0C-20 -6 -10 6 0 0C10 -6 20 6 40 0', w / 2, h * 0.28, w / 190, ink, 1);
    list(ctx, rows, w * 0.1, h * 0.41, w * 0.8, h * 0.145, chalk[0], ink, 'zilla-slab');
    letter(ctx, foot, w / 2, h * 0.92, w * 0.6, h * 0.05, { face: 'special-elite', ink: chalk[0] });
  };
  return paintedTexture(2046, 384, [
    board(0, slate('Small plates', chalk[1], [['Burrata, peach, basil', '9'], ['Charred leeks', '7'], ['Salt cod fritters', '8'], ['Bread & brown butter', '4']], 'ask us about allergies')),
    board(1, slate('Mains', chalk[2], [['Sea bream, fennel', '19'], ['Short rib, polenta', '21'], ['Mushroom pappardelle', '16'], ['Today’s pie', '17']], 'the pie runs out by eight')),
    board(2, slate('After', chalk[3], [['Lemon tart', '7'], ['Affogato', '5'], ['Two cheeses', '9'], ['House red / white', '6']], 'good night, get home safe')),
  ]);
}


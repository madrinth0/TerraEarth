import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Crowd, repeating, Slabs, venueHandle, type Wall } from './grandVenue';
import { PrintSheet, STOCK } from './goods';
import { Furnisher } from './interiorKit';
import { addWayOut, type InteriorSceneHandle } from './interiors';
import { grade, letter, motif, paintSign, panel, seeded, type Ctx, type Motif } from './signage';

/**
 * A twenty-five screen cinema: a tall lobby, two corridors of twelve auditoria each, and the big one at
 * the end. Every screen shows its own film; all of them are one mesh and one shader.
 */
const W = 58, FRONT = 57, LOBBY = 29, REAR = -27, BACK = -57, UPPER = 7, HALL = 3.5, BAY = (LOBBY - REAR) / 6, ROWS = 8, PITCH = 1.6, STEP = 0.32, NOSE = 20.6;

/** scene: 0 space, 1 sea, 2 city drive, 3 forest, 4 cartoon, 5 desert chase, 6 deep water, 7 two faces, 8 storm castle, 9 snow peaks */
type Film = readonly [name: string, scene: number, face: string, sky: string, land: string, glow: string, line: string];
const FILMS: Film[] = [
  ['The Last Lighthouse', 1, 'cinzel', '#243b5a', '#0d1f33', '#ffd98a', 'Someone has to keep the light'], ['Orbit of Ash', 0, 'orbitron', '#0a0a1c', '#7a3a26', '#ff9d5c', 'No one goes home the same'],
  ['Neon Courier', 2, 'monoton', '#1a0b33', '#0d0818', '#ff3fa4', 'One parcel. One night.'], ['Fernwood', 3, 'pacifico', '#bcd9a4', '#2d5a34', '#fff3b0', 'The trees remember'],
  ['Biscuit & Bolt', 4, 'titan-one', '#7fd3f2', '#6cc04a', '#ffd23f', 'Two tails, one treasure'], ['Dust Line', 5, 'anton', '#f0a35c', '#a4532a', '#ffe9b8', 'Nine hundred miles. No brakes.'],
  ['Below the Glass Sea', 6, 'poiret-one', '#0f5a78', '#062a40', '#8ff5e2', 'Hold your breath'], ['The Quiet Hour', 7, 'great-vibes', '#c98a5e', '#3a2430', '#ffe3bd', 'A love story in four letters'],
  ['Thornkeep', 8, 'abril-fatface', '#3a4058', '#12131f', '#c9d6ff', 'The gate opens at midnight'], ['North Face', 9, 'bebas-neue', '#9cc4e4', '#eef5fb', '#ffb27a', 'The mountain does not wait'],
  ['Comet Summer', 0, 'righteous', '#1c1450', '#3f6fae', '#9fe8ff', 'Look up'], ['Harbour of Thieves', 1, 'alfa-slab-one', '#e07a4a', '#5a2a3a', '#ffe08a', 'Honest work is for daylight'],
  ['Midnight Ring Road', 2, 'syncopate', '#0b1a2e', '#060b14', '#4ad8ff', 'Fourteen exits. No way off.'], ['The Bear in the Orchard', 3, 'lobster', '#f0c27a', '#7a5a2a', '#fff0c0', 'He only wanted the apples'],
  ['Professor Teapot', 4, 'fredoka-one', '#ffc4d8', '#b48ae0', '#fff27a', 'Short, stout and unstoppable'], ['Scorpion Pass', 5, 'special-elite', '#e9c98f', '#8a4a34', '#fff6d8', 'Ride before noon'],
  ['The Kelp Garden', 6, 'zilla-slab', '#1d7a6b', '#0a332f', '#d8ff9a', 'Life, very slowly'], ['Dear Marguerite', 7, 'playfair-display', '#7a93ad', '#22304a', '#ffd4c4', 'She answered every one'],
  ['Night Bell', 8, 'dm-serif-display', '#4a1d2a', '#14060c', '#ff6f5a', 'It rings by itself'], ['Winter Post', 9, 'josefin-sans', '#c8b8e0', '#f3eefc', '#ffd59a', 'Forty dogs. One letter.'],
  ['Saturn Hotel', 0, 'unica-one', '#241430', '#d8b070', '#ffe6ae', 'Checkout is not at eleven'], ['Rain on Fifth', 2, 'oswald', '#27323c', '#12181d', '#ffc46b', 'Everyone has an umbrella but her'],
  ['Captain Pickle', 4, 'bangers', '#ff9f5a', '#2f9fb8', '#fff9d8', 'The sea is NOT ready'], ['The Glassblower', 7, 'cinzel', '#b5532e', '#2a1410', '#ffc06a', 'Breath made solid'],
  ['The Longest Drop', 9, 'archivo-black', '#3b5a8c', '#d8e4f4', '#ff8a5a', 'The biggest screen. The smallest rope.'],
];

const poster = (ctx: Ctx, w: number, h: number, [name, scene, face, sky, land, glow, line]: Film, i: number) => {
  const rand = seeded(i * 31 + 7), sun = { x: w * (0.3 + rand() * 0.4), y: h * 0.42 };
  ctx.fillStyle = grade(ctx, 0, 0, 0, h, sky, sky, glow); ctx.fillRect(0, 0, w, h);
  const hill = (base: number, rough: number, color: string, k: number) => { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, h); for (let x = 0; x <= w; x += 4) ctx.lineTo(x, h * base - Math.abs(Math.sin(x * rough + k)) * h * 0.11 - Math.sin(x * rough * 2.7 + k * 3) * h * 0.02); ctx.lineTo(w, h); ctx.fill(); };
  const orb = (x: number, y: number, r: number, a: string, b: string) => { const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, a); g.addColorStop(1, b); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  if (scene === 0) { ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h); for (let k = 0; k < 130; k++) { ctx.fillStyle = `rgba(255,255,255,${rand()})`; ctx.fillRect(rand() * w, rand() * h, 1.6, 1.6); } orb(w * 0.5, h * 0.62, w * 0.42, glow, land); ctx.strokeStyle = glow; ctx.lineWidth = 5; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.62, w * 0.62, w * 0.12, -0.3, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
  else if (scene === 1) { orb(sun.x, sun.y, 40, '#fff', glow); ctx.fillStyle = land; ctx.fillRect(0, h * 0.62, w, h); ctx.fillStyle = glow; for (let k = 0; k < 24; k++) ctx.fillRect(sun.x - 40 + rand() * 80 - k, h * (0.63 + k * 0.012), 20 + rand() * 50, 1.6); ctx.fillStyle = '#0b0f18'; ctx.fillRect(w * 0.72, h * 0.32, 22, h * 0.32); ctx.fillRect(w * 0.7, h * 0.29, 31, 14); hill(0.7, 0.012, '#0b0f18', 5); }
  else if (scene === 2) { ctx.fillStyle = land; ctx.fillRect(0, h * 0.66, w, h); for (let k = 0; k < 14; k++) { const bw = 16 + rand() * 22, bh = h * (0.18 + rand() * 0.34), x = k * 19 - 8; ctx.fillStyle = '#07060f'; ctx.fillRect(x, h * 0.66 - bh, bw, bh); ctx.fillStyle = k % 2 ? glow : '#ffe9a8'; for (let q = 0; q < 12; q++) ctx.fillRect(x + 3 + (q % 3) * 6, h * 0.66 - bh + 8 + Math.floor(q / 3) * 14, 3, 6); } ctx.strokeStyle = glow; ctx.lineWidth = 3; for (const t of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(w / 2, h * 0.66); ctx.lineTo(w / 2 + t * 90, h); ctx.stroke(); } }
  else if (scene === 3) { orb(sun.x, sun.y, 34, '#fff', glow); for (let k = 0; k < 4; k++) for (let t = 0; t < 7; t++) { const x = rand() * w, s = 40 + k * 36; ctx.fillStyle = land; ctx.globalAlpha = 0.35 + k * 0.2; for (let q = 0; q < 4; q++) { ctx.beginPath(); ctx.moveTo(x, h * 0.86 - s * (1 + q * 0.32)); ctx.lineTo(x - s * (0.4 - q * 0.08), h * 0.9 - s * q * 0.34); ctx.lineTo(x + s * (0.4 - q * 0.08), h * 0.9 - s * q * 0.34); ctx.fill(); } } ctx.globalAlpha = 1; hill(0.92, 0.01, land, 2); }
  else if (scene === 4) { hill(0.72, 0.012, land, i); for (const [x, y, r, c] of [[0.36, 0.6, 54, glow], [0.68, 0.66, 40, '#ff6f5e']] as const) { orb(w * x, h * y, r, '#fff', c); for (const e of [-1, 1]) { orb(w * x + e * r * 0.35, h * y - r * 0.2, r * 0.25, '#fff', '#fff'); orb(w * x + e * r * 0.32, h * y - r * 0.16, r * 0.12, '#222', '#111'); } ctx.strokeStyle = '#222'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(w * x, h * y + r * 0.1, r * 0.35, 0.3, 2.8); ctx.stroke(); } }
  else if (scene === 5) { orb(sun.x, h * 0.36, 52, '#fff', glow); ctx.fillStyle = land; for (const [x, bw, t] of [[0, 70, 0.4], [170, 100, 0.34], [96, 40, 0.5]]) { ctx.fillRect(x, h * t, bw, h * 0.4); } ctx.fillRect(0, h * 0.68, w, h); ctx.fillStyle = '#26120c'; ctx.beginPath(); ctx.moveTo(w * 0.46, h * 0.68); ctx.lineTo(w * 0.54, h * 0.68); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill(); panel(ctx, w * 0.38, h * 0.72, w * 0.24, h * 0.07, 8, '#c8281e'); }
  else if (scene === 6) { ctx.fillStyle = grade(ctx, 0, 0, 0, h, glow, sky, land); ctx.fillRect(0, 0, w, h); ctx.strokeStyle = land; for (let k = 0; k < 16; k++) { ctx.lineWidth = 5 + rand() * 9; ctx.beginPath(); const x = rand() * w; ctx.moveTo(x, h); ctx.bezierCurveTo(x + 30, h * 0.8, x - 30, h * 0.6, x + 14, h * (0.35 + rand() * 0.3)); ctx.stroke(); } motif(ctx, 'fish', w * 0.5, h * 0.48, 110, '#eafff8'); }
  else if (scene === 7) { for (const [x, f] of [[0.3, 1], [0.7, -1]]) { ctx.fillStyle = f > 0 ? land : '#1a1016'; ctx.save(); ctx.translate(w * x, h * 0.55); ctx.scale(f * 1.15, 1.15); ctx.beginPath(); ctx.moveTo(-60, 150); ctx.bezierCurveTo(-64, 60, -20, 66, -22, 34); ctx.bezierCurveTo(-56, 0, -40, -70, 6, -66); ctx.bezierCurveTo(34, -62, 36, -30, 36, -18); ctx.lineTo(48, 4); ctx.lineTo(37, 9); ctx.lineTo(39, 22); ctx.lineTo(32, 36); ctx.bezierCurveTo(24, 42, 10, 36, 10, 50); ctx.bezierCurveTo(14, 76, 50, 70, 56, 150); ctx.fill(); ctx.restore(); } }
  else if (scene === 8) { orb(sun.x, h * 0.3, 40, '#fff', glow); ctx.fillStyle = '#0a0a12'; for (const [x, bw, t] of [[60, 40, 0.42], [104, 60, 0.36], [168, 34, 0.46], [40, 170, 0.56]]) { ctx.fillRect(x, h * t, bw, h * 0.4); if (bw < 100) { ctx.beginPath(); ctx.moveTo(x - 5, h * t); ctx.lineTo(x + bw / 2, h * t - bw * 1.4); ctx.lineTo(x + bw + 5, h * t); ctx.fill(); } } hill(0.86, 0.014, land, 4); ctx.fillStyle = '#ffcf6a'; for (const [x, y] of [[76, 0.5], [130, 0.45], [182, 0.52]]) ctx.fillRect(x, h * y, 6, 12); }
  else { orb(sun.x, h * 0.3, 32, '#fff', glow); for (let k = 0; k < 3; k++) { ctx.fillStyle = k === 1 ? land : sky; ctx.globalAlpha = 0.6 + k * 0.2; ctx.beginPath(); const x = w * (0.2 + k * 0.3), t = h * (0.32 + k * 0.06); ctx.moveTo(x, t); ctx.lineTo(x + 170, h * 0.8); ctx.lineTo(x - 170, h * 0.8); ctx.fill(); ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x, t); ctx.lineTo(x + 40, t + 46); ctx.lineTo(x + 16, t + 38); ctx.lineTo(x, t + 56); ctx.lineTo(x - 18, t + 40); ctx.lineTo(x - 40, t + 46); ctx.fill(); } ctx.fillStyle = land; ctx.fillRect(0, h * 0.78, w, h); }
  ctx.fillStyle = grade(ctx, 0, h * 0.7, 0, h, 'rgba(0,0,0,0)', 'rgba(5,5,10,.85)'); ctx.fillRect(0, h * 0.7, w, h * 0.3);
  ctx.fillStyle = grade(ctx, 0, 0, 0, h * 0.35, 'rgba(5,5,10,.7)', 'rgba(0,0,0,0)'); ctx.fillRect(0, 0, w, h * 0.35);
  const words = name.toUpperCase() === name || face === 'great-vibes' || face === 'pacifico' || face === 'lobster' ? name : name.toUpperCase(), parts = words.split(' '), cut = Math.ceil(parts.length / 2), lines = parts.length > 2 ? [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')] : parts;
  lines.forEach((t, k) => letter(ctx, t, w / 2, h * 0.1 + k * h * 0.095, w * 0.88, h * 0.082, { face, ink: ['#ffffff', glow], stretch: 1.25 }));
  letter(ctx, line, w / 2, h * 0.89, w * 0.84, 13, { face: 'josefin-sans', ink: '#ffffff' });
  letter(ctx, ['L. ARDEN   M. OYELARAN   J. STRAND', 'P. VALE   S. IBARRA   K. HOLM', 'T. MERCER   A. DUNE   R. CASTELLANE'][i % 3], w / 2, h * 0.94, w * 0.8, 8, { face: 'oswald', ink: glow, track: 0.1 });
};

const vertex = /* glsl */ `
attribute vec4 aFilm; attribute vec4 aTitle; attribute vec3 aSky; attribute vec3 aLand; attribute vec3 aGlow;
varying vec2 vUv; varying vec4 vFilm; varying vec4 vTitle; varying vec3 vSky; varying vec3 vLand; varying vec3 vGlow;
void main() { vUv = uv; vFilm = aFilm; vTitle = aTitle; vSky = aSky; vLand = aLand; vGlow = aGlow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Each film cuts every few seconds: the shot number moves the camera, the sun and the actors.
const fragment = /* glsl */ `
precision highp float;
uniform float uTime; uniform sampler2D uPrint;
varying vec2 vUv; varying vec4 vFilm; varying vec4 vTitle; varying vec3 vSky; varying vec3 vLand; varying vec3 vGlow;
float h1(float n) { return fract(sin(n * 91.7) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float ridge(float x) { return ns(vec2(x, 3.0)) * 0.6 + ns(vec2(x * 2.7, 9.0)) * 0.28 + ns(vec2(x * 7.0, 1.0)) * 0.12; }
float disc(vec2 p, float r) { return smoothstep(r + 0.008, r - 0.008, length(p)); }
float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return smoothstep(0.006, -0.006, max(d.x, d.y)); }
void main() {
  float id = floor(vFilm.x + 0.5), kind = vFilm.y, len = 4.0 + h1(id) * 3.0, at = uTime / len + h1(id + 5.0) * 40.0, shot = floor(at), t = fract(at) * len, r = h1(shot * 1.7 + id * 13.0), q = h1(shot * 3.1 + id);
  vec2 p = (vUv - 0.5) * vec2(1.78, 1.0) * mix(1.12, 0.82, r) + vec2((q - 0.5) * 0.3, 0.0) + vec2(t * 0.012 * (r - 0.5), t * 0.006 * (q - 0.5));
  vec3 c = mix(mix(vSky, vGlow, 0.55), vSky, smoothstep(-0.1, 0.5, p.y));
  float sun = length(p - vec2(q - 0.5, 0.16 + r * 0.12));
  if (kind < 0.5) {
    c = vSky * 0.35 + vGlow * 0.12 * ns(p * 3.0 + shot);
    vec2 s = p * 38.0 + vec2(t * 0.4, 0.0); c += step(0.975, h2(floor(s))) * disc(fract(s) - 0.5, 0.16);
    vec2 o = p - vec2(0.42 - r * 0.8, -0.12); float R = 0.24 + q * 0.2, d = length(o);
    if (d < R) { vec3 n = vec3(o / R, sqrt(1.0 - d * d / (R * R))); float l = max(0.04, dot(n, normalize(vec3(0.6, 0.5, 0.4)))); c = mix(vLand, vGlow, ns(vec2(n.x * 2.0 + t * 0.04, n.y * 7.0) + id) * 0.8) * l * 1.5; }
    float e = length(o * vec2(1.0, 3.6) - vec2(0.0, o.x * 0.7)); if (q > 0.4 && (d > R || o.y < 0.0)) c = mix(c, vGlow * (0.6 + 0.4 * sin(e * 90.0)), smoothstep(0.02, 0.0, abs(e - R * 1.7) - R * 0.22) * 0.8);
    vec2 a = p - vec2(-1.0 + t * 0.32, 0.1 - t * 0.03); c = mix(c, vec3(0.75), max(box(a, vec2(0.09, 0.012)), box(a + vec2(0.03, 0.0), vec2(0.025, 0.035)))); c += vec3(0.4, 0.8, 1.0) * smoothstep(0.05, 0.0, length((a + vec2(0.13, 0.0)) * vec2(0.5, 2.0)));
  } else if (kind < 1.5) {
    c += vGlow * smoothstep(0.5, 0.0, sun) * 0.6; c = mix(c, vec3(1.0, 0.95, 0.85), disc(p - vec2(q - 0.5, 0.16 + r * 0.12), 0.07));
    c = mix(c, vec3(1.0), 0.3 * smoothstep(0.55, 0.8, ns(p * vec2(3.0, 9.0) + vec2(t * 0.06, shot))));
    float z = -0.02 - p.y; if (z > 0.0) { float w = ns(vec2(p.x * 6.0 / (z + 0.12), 3.0 / (z + 0.05) + t * 1.4)); c = mix(vLand, vSky, w * 0.6); c += vGlow * smoothstep(0.1 + z * 0.4, 0.0, abs(p.x - q + 0.5)) * step(0.55, w) * 0.9; }
    vec2 b = p - vec2(-0.5 + r * 0.7 + t * 0.03, 0.0 + sin(t * 1.3) * 0.008); c = mix(c, vec3(0.05, 0.04, 0.06), max(box(b, vec2(0.13 - b.y * -0.6, 0.022)), step(abs(b.x), 0.1 - b.y * 0.42) * step(0.03, b.y) * step(b.y, 0.23)));
    c = mix(c, vec3(0.03), step(p.y, -0.34 + 0.12 * ridge(p.x * 3.0 + shot)) * step(0.5, q));
  } else if (kind < 2.5) {
    c = mix(vSky, vGlow * 0.5, smoothstep(0.35, 0.0, p.y) * 0.6); float side = abs(p.x), depth = 0.16 / max(0.02, side), col = floor(depth * 5.0 + t * 1.5 + 0.001);
    float hh = (0.25 + h1(col + (p.x > 0.0 ? 40.0 : 0.0) + shot) * 0.9) * side * 1.3; if (p.y > -0.03 * side && p.y < hh) { vec2 w = vec2(fract(depth * 25.0 + t * 7.5), p.y / side * 14.0); c = vLand * 1.4 + step(0.35, w.x) * step(0.4, fract(w.y)) * step(0.45, h2(vec2(floor(depth * 25.0 + t * 7.5), floor(w.y) + shot))) * mix(vGlow, vec3(1.0, 0.85, 0.55), 0.5) * 0.9; if (h1(col + 3.0) > 0.6) c += vGlow * box(vec2(fract(depth * 5.0 + t * 1.5) - 0.5, p.y / side - 0.3), vec2(0.3, 0.05)); }
    if (p.y < 0.0) { float z = -0.12 / p.y; c = vLand * (0.8 + 0.4 * ns(vec2(p.x * z * 9.0, z * 2.0 + t * 9.0))); c += vec3(1.0, 0.9, 0.6) * step(abs(p.x * z), 0.012) * step(0.5, fract(z * 1.5 + t * 6.0)); c += vGlow * 0.35 * smoothstep(0.3, 0.0, side); for (int i = 0; i < 3; i++) { float zz = fract(h1(float(i) + shot) + t * 0.3 * (i == 1 ? -1.0 : 1.0)); vec2 b = vec2((i == 1 ? -0.16 : 0.18) * zz * 1.6, -0.12 * zz * 1.6); c += (i == 1 ? vec3(1.0, 0.95, 0.8) : vec3(1.0, 0.1, 0.06)) * smoothstep(0.03 * zz + 0.004, 0.0, min(length(p - b - vec2(0.03 * zz, 0.0)), length(p - b + vec2(0.03 * zz, 0.0)))) * 1.6; } }
    if (q > 0.5) c += 0.12 * step(0.985, h2(floor(vec2(p.x * 160.0 + p.y * 20.0, p.y * 9.0 + t * 22.0))));
  } else if (kind < 3.5) {
    c += vGlow * smoothstep(0.6, 0.0, sun) * 0.5;
    for (int i = 0; i < 4; i++) { float k = float(i), sc = 5.5 - k * 1.2, x = p.x * sc + t * (0.12 + k * 0.1) + shot * 7.0 + k * 3.0, cell = floor(x), f = fract(x) - 0.5, w = 0.05 + 0.05 * h1(cell + k); vec3 tree = mix(mix(vSky, vGlow, 0.4), vLand * 0.55, (k + 1.0) / 4.0); c = mix(c, tree, smoothstep(w + 0.02, w, abs(f + (h1(cell) - 0.5) * 0.5))); c = mix(c, tree, smoothstep(0.0, 0.03, p.y - 0.2 + k * 0.02 - 0.28 * ns(vec2(x * 2.0, p.y * 6.0 + k)))); c = mix(c, tree, smoothstep(0.0, 0.02, -0.18 - k * 0.07 + 0.09 * ns(vec2(x * 3.0, k)) - p.y)); }
    c += vGlow * 0.18 * smoothstep(0.4, 0.9, ns(vec2((p.x + p.y * 0.6) * 5.0, t * 0.2))) ; vec2 a = p - vec2(-0.6 + t * 0.12, -0.27 + abs(sin(t * 5.0)) * 0.012); if (r > 0.4) c = mix(c, vec3(0.16, 0.09, 0.05), max(max(disc(a * vec2(1.0, 1.5), 0.07), disc(a - vec2(0.09, 0.05), 0.035)), max(box(a + vec2(0.035, 0.07), vec2(0.009, 0.04)), box(a - vec2(0.04, -0.07), vec2(0.009, 0.04)))));
  } else if (kind < 4.5) {
    c = mix(vSky, vec3(1.0), 0.25); c = mix(c, vec3(1.0), 0.85 * smoothstep(0.5, 0.56, ns(p * vec2(4.0, 8.0) + vec2(t * 0.15 + shot, 0.0)) * step(0.08, p.y))); c = mix(c, vLand, step(p.y, -0.14 + 0.07 * sin(p.x * 3.0 + shot + t * 0.3))); c = mix(c, vLand * 0.75, step(p.y, -0.26 + 0.05 * sin(p.x * 5.0 + shot * 2.0 + t * 0.8)));
    for (int i = 0; i < 2; i++) { float k = float(i), b = abs(sin(t * (3.2 + k) + k)), R = 0.17 - k * 0.05; vec2 a = p - vec2(-0.24 + k * 0.5 + sin(t * 0.8 + k) * 0.08, -0.14 + b * 0.13), s = a * vec2(1.0 - 0.14 * (1.0 - b), 1.0 + 0.2 * (1.0 - b)); vec3 body = i == 0 ? vGlow : vec3(1.0, 0.42, 0.34); c = mix(c, vec3(0.12), disc(s, R + 0.012)); c = mix(c, body * (0.82 + 0.5 * (s.y + s.x) / R * 0.4), disc(s, R)); for (int e = 0; e < 2; e++) { vec2 y = s - vec2((e == 0 ? -0.36 : 0.36) * R, 0.22 * R); c = mix(c, vec3(1.0), disc(y, R * 0.27)); c = mix(c, vec3(0.05), disc(y - vec2(sin(t * 1.7) * 0.05 * R, 0.0), R * 0.12)); } vec2 m = s + vec2(0.0, R * 0.3); c = mix(c, vec3(0.45, 0.06, 0.08), disc(m * vec2(1.0, 1.0 + step(0.0, m.y) * 4.0), R * (0.2 + 0.12 * abs(sin(t * 6.0 + k * 2.0))))); }
  } else if (kind < 5.5) {
    c += vGlow * smoothstep(0.5, 0.0, sun) * 0.5; float m = step(0.52, ns(vec2(p.x * 2.6 + shot + t * 0.05, 2.0))); c = mix(c, vLand * 1.15 * (0.85 + 0.25 * sin(p.y * 60.0)), step(p.y, 0.2 * m + 0.02) * m); if (p.y < 0.0) { float z = -0.14 / p.y; c = mix(vLand, vGlow, 0.35) * (0.75 + 0.4 * ns(vec2(p.x * z * 10.0 + t * 0.0, z * 3.0 + t * 12.0))); c = mix(c, vec3(0.2, 0.17, 0.16), step(abs(p.x * z), 0.17)); c = mix(c, vGlow, step(abs(p.x * z), 0.007) * step(0.5, fract(z + t * 5.0))); }
    vec2 a = p - vec2(sin(t * 1.1 + shot) * 0.17, -0.2 + 0.006 * sin(t * 30.0)); vec3 dust = mix(vLand, vGlow, 0.6); c = mix(c, dust, 0.85 * smoothstep(0.35, 0.75, ns(a * 9.0 + vec2(0.0, -t * 4.0))) * smoothstep(0.42, 0.05, length(a * vec2(1.0, 1.5) - vec2(0.0, 0.03)))); c = mix(c, vec3(0.7, 0.1, 0.07), box(a, vec2(0.11, 0.035))); c = mix(c, vec3(0.1, 0.13, 0.17), box(a - vec2(0.0, 0.052), vec2(0.07, 0.025))); c = mix(c, vec3(0.04), max(box(a + vec2(0.085, 0.045), vec2(0.018, 0.028)), box(a + vec2(-0.085, 0.045), vec2(0.018, 0.028)))); c += vec3(1.0, 0.2, 0.1) * max(box(a - vec2(0.09, 0.005), vec2(0.014, 0.008)), box(a + vec2(0.09, -0.005), vec2(0.014, 0.008)));
  } else if (kind < 6.5) {
    c = mix(vLand, vSky, smoothstep(-0.5, 0.5, p.y)); c += vGlow * 0.35 * smoothstep(0.45, 0.8, ns(vec2(p.x * 5.0 + p.y * 1.5 + shot, t * 0.35))) * smoothstep(-0.4, 0.5, p.y);
    for (int i = 0; i < 6; i++) { float k = float(i), y = h1(k + shot) * 0.7 - 0.35, x = fract(h1(k * 3.0 + shot) + t * (0.05 + 0.05 * h1(k))) * 2.4 - 1.2; vec2 a = (p - vec2(x, y + sin(t * 2.0 + k) * 0.015)) / (0.5 + h1(k + 9.0)); a.y += 0.012 * sin(a.x * 30.0 - t * 9.0); float body = max(disc(a * vec2(0.55, 1.4), 0.05), step(abs(a.y), (-a.x - 0.07) * 0.8) * step(-0.13, a.x)); c = mix(c, mix(vGlow, vec3(1.0, 0.55, 0.2), h1(k + 2.0)), body); c = mix(c, vec3(0.02), disc(a - vec2(0.055, 0.008), 0.006)); }
    float kelp = smoothstep(0.03, 0.0, abs(fract(p.x * 5.0 + 0.25 * sin(p.y * 6.0 + t * 0.9 + floor(p.x * 5.0))) - 0.5) - 0.07) * step(p.y, h1(floor(p.x * 5.0) + shot) * 0.5 - 0.2); c = mix(c, vLand * 0.6, kelp); vec2 b = vec2(p.x * 14.0, p.y * 14.0 - t * 2.0); c += 0.4 * smoothstep(0.05, 0.0, abs(length(fract(b) - 0.5) - 0.22)) * step(0.9, h2(floor(b)));
  } else if (kind < 7.5) {
    c = mix(vLand, vGlow, 0.35 + 0.45 * ns(p * 2.0 + shot)); vec2 bk = p * 5.0 + vec2(t * 0.05, shot); c += vGlow * 0.3 * disc(fract(bk) - 0.5, 0.22 + 0.15 * h2(floor(bk))) * step(0.5, h2(floor(bk) + 3.0));
    for (int i = 0; i < 2; i++) { float s = i == 0 ? 1.0 : -1.0, near = mix(0.36, 0.25, smoothstep(0.0, 6.0, t) * r); vec2 a = (p - vec2(-s * near, -0.03 + 0.006 * sin(t * 1.3 + s))) * vec2(s, 1.0); vec3 skin = i == 0 ? vec3(0.72, 0.47, 0.34) : vec3(0.42, 0.26, 0.19); float lit = 0.55 + 0.7 * smoothstep(-0.16, 0.16, a.x); float talk = step(0.5, fract(t * 0.23 + (i == 0 ? 0.0 : 0.5))) * abs(sin(t * 9.0)) * 0.012;
      float head = disc(a * vec2(1.0, 0.82), 0.155), nose = step(abs(a.y + 0.005) - 0.035 + (a.x - 0.14) * 0.9, 0.0) * step(0.1, a.x) * step(a.x, 0.185), neck = box(a + vec2(0.03, 0.2), vec2(0.055, 0.1)), coat = disc((a + vec2(0.06, 0.52)) * vec2(0.8, 1.0), 0.29);
      c = mix(c, skin * lit * 0.8, neck); c = mix(c, (i == 0 ? vLand : vSky) * lit, coat); c = mix(c, skin * lit, max(head, nose)); c = mix(c, vec3(0.08, 0.05, 0.05) + 0.1 * lit * vGlow, max(disc((a - vec2(-0.05, 0.06)) * vec2(0.95, 0.9), 0.165) * step(a.x * 0.8, a.y - 0.02 + (i == 0 ? 0.0 : -0.03)), 0.0)); c = mix(c, vec3(0.95), disc((a - vec2(0.092, 0.025)) * vec2(1.0, 1.7), 0.02) * step(0.06, fract(t * 0.31 + r + s * 0.2))); c = mix(c, vec3(0.05), disc(a - vec2(0.1, 0.025), 0.009)); c = mix(c, vec3(0.45, 0.13, 0.12), box(a - vec2(0.115, -0.075 - talk * 0.5), vec2(0.026, 0.006 + talk))); }
  } else if (kind < 8.5) {
    float bolt = step(0.93, h1(floor(t * 7.0) + shot)); c = mix(vLand, vSky, 0.5 + p.y) * (0.6 + 0.5 * ns(p * vec2(3.0, 6.0) + vec2(t * 0.3, 0.0))) + bolt * 0.45; c = mix(c, vGlow, 0.8 * disc(p - vec2(q - 0.5, 0.26), 0.08)); float cx = p.x + (r - 0.5) * 0.4, tower = 0.0;
    for (int i = 0; i < 5; i++) { float k = float(i) - 2.0, w = 0.05 + 0.02 * h1(k + 7.0), top = 0.14 - abs(k) * 0.05 + 0.05 * h1(k); vec2 a = vec2(cx - k * 0.13, p.y); tower = max(tower, step(abs(a.x), w) * step(a.y, top)); tower = max(tower, step(abs(a.x), (top + 0.15 - a.y) * 0.42) * step(top, a.y)); } tower = max(tower, step(abs(cx), 0.36) * step(p.y, -0.06)); c = mix(c, vLand * 0.35, tower); vec2 w = vec2(cx * 15.4, p.y * 12.0); c = mix(c, vec3(1.0, 0.72, 0.32), tower * box(fract(w) - 0.5, vec2(0.1, 0.17)) * step(0.72, h2(floor(w) + floor(t * 0.7)))); c = mix(c, vLand * 0.25, step(p.y, -0.26 + 0.16 * ridge(p.x * 2.5 + shot))); c += 0.1 * step(0.98, h2(floor(vec2(p.x * 170.0 + p.y * 30.0, p.y * 7.0 + t * 26.0)))); c = mix(c, vLand * 0.5 + 0.2 * vSky, 0.6 * smoothstep(0.3, 0.8, ns(vec2(p.x * 3.0 - t * 0.2, p.y * 7.0))) * smoothstep(0.0, -0.4, p.y));
  } else {
    c += vGlow * smoothstep(0.5, 0.0, sun) * 0.6; for (int i = 0; i < 3; i++) { float k = float(i), x = p.x * (1.5 + k * 0.5) + shot * 3.0 + k * 5.0 + t * 0.03 * (k + 1.0), y = 0.42 * ridge(x) + 0.1 - k * 0.17, sn = ridge(x + 0.03) - ridge(x); vec3 m = mix(mix(vLand, vSky, 0.5 - k * 0.2), vSky * 0.45, smoothstep(-0.006, 0.02, sn + 0.03 * (ns(vec2(x * 7.0, p.y * 9.0)) - 0.5))); c = mix(c, m, step(p.y, y)); }
    vec2 a = p - vec2(-0.5 + t * 0.1, -0.24 + t * 0.012); for (int i = 0; i < 3; i++) { vec2 f = a + vec2(float(i) * 0.09, float(i) * 0.012); c = mix(c, i == 0 ? vec3(0.8, 0.2, 0.12) : vec3(0.1, 0.12, 0.2), max(box(f, vec2(0.011, 0.024)), disc(f - vec2(0.0, 0.034), 0.011))); } vec2 s = p * 26.0 + vec2(t * 3.0, t * 5.0); c += 0.8 * disc(fract(s) - 0.5, 0.12) * step(0.86, h2(floor(s)));
  }
  // Every sixth shot is the title card; dips to black on the cut.
  if (mod(shot + id, 6.0) < 1.0) { vec2 u = (vUv - vec2(0.12, 0.36)) / vec2(0.76, 0.28); if (u.x > 0.0 && u.x < 1.0 && u.y > 0.0 && u.y < 1.0) { float a = texture2D(uPrint, vTitle.xy + u * vTitle.zw).r * smoothstep(0.3, 1.2, t); c = mix(c * (1.0 - 0.25 * a), vec3(1.0), a); } }
  c *= smoothstep(0.0, 0.12, t) * smoothstep(0.0, 0.12, len - t) * (0.94 + 0.06 * ns(vUv * 300.0 + fract(uTime) * 50.0));
  c *= 1.0 - 0.35 * dot(vUv - 0.5, vUv - 0.5);
  gl_FragColor = vec4(c * vFilm.z, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildMultiplex(label?: string): InteriorSceneHandle {
  const group = new THREE.Group();
  group.name = 'Multiplex';
  const textures: THREE.Texture[] = [], walls: Wall[] = [], sheet = new PrintSheet(2048, 2048);
  const posters = FILMS.map((film, i) => sheet.add(256, 384, (ctx, w, h) => poster(ctx, w, h, film, i)));
  const name = sheet.add(1024, 160, (ctx, w, h) => paintSign(ctx, w, h, 'The Paper Moon', { making: 'bulbs', face: 'righteous', ground: '#5a1026', ink: '#ffe6a8', trim: '#ffbe4a', stretch: 1.2 }));
  const times = sheet.add(512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#0c0d14'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#c8283c'; ctx.fillRect(0, 0, w, 26);
    letter(ctx, 'NOW SHOWING', w / 2, 13, 200, 15, { face: 'oswald', ink: '#fff', track: 0.12 });
    FILMS.forEach(([title], i) => { const x = i % 2 ? 262 : 8, y = 40 + Math.floor(i / 2) * 21.5; panel(ctx, x, y - 8, 20, 16, 3, '#ffbe4a'); letter(ctx, String(i + 1), x + 10, y, 15, 10, { face: 'oswald', ink: '#111' }); letter(ctx, title, x + 26, y, 150, 12, { face: 'josefin-sans', ink: '#f4efe2', align: 'left' }); letter(ctx, `${12 + ((i * 5) % 10)}:${['05', '20', '35', '50'][i % 4]}`, x + 238, y, 42, 11, { face: 'orbitron', ink: '#7ff0a8', align: 'right' }); });
  });
  const icons = sheet.add(256, 160, (ctx, w, h) => { ctx.fillStyle = '#c8283c'; ctx.fillRect(0, 0, w, h); letter(ctx, 'POPCORN', w / 2, 34, 210, 34, { face: 'titan-one', ink: '#fff3c4' }); (['cup', 'heart', 'star'] as Motif[]).forEach((m, i) => motif(ctx, m, 56 + i * 72, 86, 46, '#ffd35a')); letter(ctx, 'small 4  ·  large 6  ·  bucket 9', w / 2, 138, 220, 16, { face: 'josefin-sans', ink: '#fff' }); });
  const titles = FILMS.map(([title, , face]) => sheet.add(256, 64, (ctx, w, h) => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); letter(ctx, title, w / 2, h / 2, w * 0.94, h * 0.6, { face, ink: '#fff', stretch: 1.2 }); }));

  // ---- the screens
  const panes: THREE.BufferGeometry[] = [], tint = new THREE.Color();
  const screen = (i: number, w: number, h: number, x: number, y: number, z: number, yaw: number, bright = 0.95) => {
    const g = new THREE.PlaneGeometry(w, h).rotateY(yaw).translate(x, y, z), n = g.attributes.position.count, [, scene, , sky, land, glow] = FILMS[i], [tx, ty, tw, th] = titles[i];
    const put = (key: string, values: number[]) => g.setAttribute(key, new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => values).flat()), values.length));
    put('aFilm', [i, scene, bright, 0]); put('aTitle', [tx / 2048, 1 - (ty + th) / 2048, tw / 2048, th / 2048]);
    put('aSky', tint.set(sky).toArray()); put('aLand', tint.set(land).toArray()); put('aGlow', tint.set(glow).toArray());
    panes.push(g);
  };

  const carpet = repeating(512, (ctx, s) => {
    ctx.fillStyle = '#4a1226'; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < 4; y++) for (let x = -1; x < 5; x++) { const cx = x * 128 + (y % 2) * 64, cy = y * 128 + 64; ctx.strokeStyle = '#c98a3a'; ctx.lineWidth = 7; for (const a of [0, 1, 2]) { ctx.beginPath(); ctx.arc(cx, cy, 16 + a * 17, Math.PI, 0); ctx.stroke(); } ctx.fillStyle = '#2b6a78'; ctx.beginPath(); ctx.arc(cx + 64, cy + 22, 9, 0, 7); ctx.fill(); }
  });
  textures.push(carpet);
  const rug = new Slabs(2.4), paint = new Slabs(2.4), wall = '#2c2038', dark = '#17131f', length = LOBBY - REAR;
  rug.add('up', W, FRONT - LOBBY, 0, 0, (FRONT + LOBBY) / 2).add('up', W, 7, 0, UPPER, LOBBY + 3.5);
  for (const y of [0, UPPER]) rug.add('up', W, length, 0, y, 1);
  rug.add('up', W, REAR - BACK, 0, 0, (REAR + BACK) / 2, '#8a7a8c');
  const f = new Furnisher(sheet), top = UPPER * 2;
  for (const s of [-1, 1]) paint.add(s > 0 ? '-x' : '+x', FRONT - LOBBY, top, (s * W) / 2, top / 2, (FRONT + LOBBY) / 2, '#6a2438').add(s > 0 ? '-x' : '+x', REAR - BACK, top, (s * W) / 2, top / 2, (REAR + BACK) / 2, dark);
  paint.add('-z', W, top, 0, top / 2, FRONT, '#6a2438').add('+z', W, top, 0, top / 2, BACK, dark).add('down', W, FRONT - LOBBY, 0, top, (FRONT + LOBBY) / 2, '#241a30').add('down', W, REAR - BACK, 0, top, (REAR + BACK) / 2, '#0f0d14');
  for (const y of [UPPER, top]) paint.add('down', W, length, 0, y - 0.25, 1, '#1a1622');
  for (const s of [-1, 1]) for (const y of [0, UPPER]) paint.add('+z', W / 2 - HALL, UPPER, s * (W / 4 + HALL / 2), y + UPPER / 2, LOBBY, '#7a2a40').add('-z', W / 2 - HALL, UPPER, s * (W / 4 + HALL / 2), y + UPPER / 2, REAR, dark);
  paint.add('-z', HALL * 2, UPPER, 0, UPPER * 1.5, REAR, dark).add('+z', HALL * 2, UPPER, 0, UPPER * 1.5, REAR + 0.02, wall);

  // ---- auditoria
  const seats: THREE.Matrix4[] = [], seat = new THREE.Matrix4(), turn = new THREE.Matrix4(), watchers: THREE.Matrix4[] = [];
  const sit = (x: number, y: number, z: number, yaw: number, chance: number) => { seat.makeTranslation(x, y, z).multiply(turn.makeRotationY(yaw)); seats.push(seat.clone()); if (chance) watchers.push(seat.clone()); };
  for (let floor = 0; floor < 2; floor++) for (const s of [-1, 1] as const) for (let i = 0; i < 6; i++) {
    const n = floor * 12 + (s > 0 ? 6 : 0) + i, y = floor * UPPER, zt = LOBBY - i * BAY - 0.15, zb = zt - BAY + 0.3, zc = (zt + zb) / 2, room = W / 2 - HALL, mid = s * (HALL + room / 2), high = UPPER - 0.3;
    const lane = zt - 1.6, tone = ['#1c2436', '#2a1a2e', '#1c2c2a', '#2e211a'][n % 4];
    paint.add('+z', room, high, mid, y + high / 2, zb, tone).add('-z', room, high, mid, y + high / 2, zt, tone).add(s > 0 ? '-x' : '+x', BAY, high, (s * W) / 2, y + high / 2, zc, '#0c0b10');
    // Corridor wall either side of the door, seen from both sides.
    for (const [z0, z1, low] of [[zb - 0.15, lane, 0], [lane, zt + 0.15, 2.3]]) for (const d of [-1, 1]) paint.add(d > 0 ? '+x' : '-x', z1 - z0, high - low, s * HALL + d * 0.08, y + (high + low) / 2, (z0 + z1) / 2, d * s < 0 ? wall : tone);
    walls.push([s * HALL - 0.1, zb - 0.15, s * HALL + 0.1, lane, y, y + high]);
    walls.push([Math.min(s * HALL, (s * W) / 2), zt - 0.05, Math.max(s * HALL, (s * W) / 2), zt + 0.35, y, y + high]);
    if (i === 5) walls.push([Math.min(s * HALL, (s * W) / 2), REAR - 0.1, Math.max(s * HALL, (s * W) / 2), REAR + 0.2, y, y + high]);
    walls.push([Math.min(s * HALL, s * NOSE), lane - 0.12, Math.max(s * HALL, s * NOSE), lane + 0.02, y, y + high]);
    const run = NOSE - HALL;
    f.at(s * (HALL + run / 2), y, lane - 0.05).box(run, 3.1, 0.12, 0, 1.55, 0, tone).box(run, 0.05, 0.16, 0, 3.1, 0, '#c98a3a', 'metal');
    for (let r = 0; r < ROWS; r++) {
      const x = NOSE - (r + 0.5) * PITCH, h = r * STEP;
      if (r) { f.at(s * x, y, (lane + zb) / 2).box(PITCH, h, lane - zb, 0, h / 2, 0, '#241c26').box(0.05, 0.02, 1, (s * PITCH) / 2, h + 0.005, (lane - zb) / 2 - 0.6, '#ffb54a', 'glow').box(0.03, 0.02, lane - zb, (s * PITCH) / 2, h - 0.01, 0, '#8a5a3a', 'metal'); }
      for (let k = 0; k < 9; k++) sit(s * (x - 0.15), y + h, zb + 0.55 + k * 0.67, s > 0 ? Math.PI / 2 : -Math.PI / 2, Number((n * 7 + r * 13 + k * 5) % 11 === 0 && !(n === 0 && r === 0)));
    }
    screen(n, 8.2, 4.61, s * (W / 2 - 0.35), y + 3.55, zc, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    // Black masking, side curtains and a lip under the picture.
    for (const t of [-4.25, 4.25]) f.at(s * (W / 2 - 0.6), y, zc + t, s > 0 ? -Math.PI / 2 : Math.PI / 2).curtain(0.7, 5.8, ['#7a1f34', '#1f4a6a', '#2f5a3c', '#6a4a1f'][n % 4]);
    f.at(s * (W / 2 - 0.5), y, zc, s > 0 ? -Math.PI / 2 : Math.PI / 2).box(8.6, 1, 0.5, 0, 0.5, 0, '#15121a', 'polished');
    for (const x of [8, 14, 20, 25]) for (const [z, t] of [[zt - 0.06, -1], [zb + 0.06, 1]]) f.at(s * x, y, z).box(1.8, 3.4, 0.08, 0, 2.9, 0, '#3a2a3c', 'fabric').box(0.16, 0.5, 0.1, 0, 4.2, t * 0.08, '#c98a3a', 'metal').box(0.1, 0.04, 0.12, 0, 4.48, t * 0.08, '#ffd9a0', 'glow').box(0.1, 0.04, 0.12, 0, 3.92, t * 0.08, '#ffd9a0', 'glow');
    // The corridor side: number over the door, the film's poster in a lit frame beside it.
    f.at(s * HALL, y, lane + 0.72, -s * Math.PI / 2).box(1.75, 0.12, 0.3, 0, 2.36, 0, '#c98a3a', 'metal').box(0.1, 2.36, 0.3, -0.84, 1.18, 0, '#c98a3a', 'metal').box(0.1, 2.36, 0.3, 0.84, 1.18, 0, '#c98a3a', 'metal').box(1.5, 0.5, 0.1, 0, 2.8, 0.14, '#15121a');
    const digits = String(n + 1); [...digits].forEach((d, k) => numeral(f, Number(d), (k - (digits.length - 1) / 2) * 0.34, 2.8, 0.2));
    f.at(s * (HALL - 0.1), y, zc - 1.2, -s * Math.PI / 2).box(2.1, 2.98, 0.08, 0, 2.05, 0, '#c98a3a', 'metal').print(posters[n], 1.84, 2.76, 0, 2.05, 0.05).box(1.9, 0.05, 0.12, 0, 3.6, 0.05, '#ffe6b5', 'glow');
  }
  // ---- the big one
  for (const s of [-1, 1]) {
    for (let r = 0; r < 10; r++) {
      const z = -45 + (r + 0.5) * 1.65, h = r * 0.36;
      if (r) f.at(s * 14.9, 0, z).box(25.8, h, 1.65, 0, h / 2, 0, '#1c1722').box(1, 0.02, 0.05, -s * 12.2, h + 0.005, -0.82, '#ffb54a', 'glow').box(25.8, 0.02, 0.03, 0, h - 0.01, -0.83, '#8a5a3a', 'metal');
      for (let k = 0; k < 33; k++) sit(s * (3.9 + k * 0.7), h, z + 0.15, Math.PI, Number((r * 13 + k * 7 + (s > 0 ? 3 : 0)) % 9 === 0));
    }
    f.at(s * 1.98, 0, -36.7).box(0.12, 4.2, 16.6, 0, 2.1, 0, '#241c2a').box(0.18, 0.06, 16.6, 0, 4.2, 0, '#c98a3a', 'metal');
    walls.push([s * 2 - 0.08, -45, s * 2 + 0.08, REAR, 0, 5], [Math.min(s * 2, (s * W) / 2), REAR - 0.1, Math.max(s * 2, (s * W) / 2), REAR + 0.1, 0, UPPER]);
    for (let k = 0; k < 4; k++) f.at(s * (W / 2 - 0.1), 0, -32 - k * 6).box(0.12, 9, 2.6, 0, 6, 0, '#4a1a2e', 'fabric').box(0.3, 0.1, 0.5, -s * 0.1, 10.7, 0, '#ffd9a0', 'glow');
    f.at(s * 22.6, 0, BACK + 1).curtain(8, 12.6, '#7a1f34');
  }
  f.at(0, 0, BACK + 1.2).box(44, 1.4, 1.6, 0, 0.7, 0, '#15121a', 'polished').box(44, 0.05, 0.05, 0, 1.42, 0.8, '#c98a3a', 'metal');
  screen(24, 21.4, 12.04, 0, 7.6, BACK + 0.7, 0);

  // ---- lobby
  const brass = '#c98a3a';
  f.at(0, 0, LOBBY + 0.12).print(name, 13, 2.03, 0, 11.6, 0.15).box(13.4, 2.3, 0.12, 0, 11.6, 0, brass, 'metal');
  for (const s of [-1, 1]) {
    screen(s > 0 ? 9 : 4, 8.2, 4.61, s * 15.5, 10.6, LOBBY + 0.12, 0); f.at(s * 15.5, 0, LOBBY + 0.03).box(8.6, 5, 0.12, 0, 10.6, 0, '#15121a', 'polished');
    f.at(s * 8.3, 0, LOBBY + 1).column(top, 0.34, '#d8c8b8', brass).at(s * 10, 0, LOBBY + 6.4).column(UPPER, 0.28, '#d8c8b8', brass);
    // Stairs to the upper corridor and the gallery rail.
    const x = s * 21, foot = LOBBY + 21, head = LOBBY + 7;
    for (let i = 0; i < 28; i++) f.at(x, (i + 1) * 0.25 - 0.13, foot - (i + 0.5) * 0.5).box(4, 0.26, 0.52, 0, 0, 0, i % 2 ? '#5a1730' : '#631a35', 'fabric').box(4, 0.03, 0.04, 0, 0.12, 0.26, brass, 'metal');
    const slope = Math.hypot(14, 7), a = Math.atan2(7, 14); for (const t of [-2.05, 2.05]) f.at(x + t, 3.5, (foot + head) / 2).add(new THREE.BoxGeometry(0.1, 0.5, slope).rotateX(a).translate(0, -0.1, 0), '#d8c8b8', 'polished').add(new THREE.BoxGeometry(0.03, 0.9, slope).rotateX(a).translate(0, 0.6, 0), '#cfe6ee', 'glass').add(new THREE.BoxGeometry(0.09, 0.07, slope).rotateX(a).translate(0, 1.08, 0), brass, 'metal');
    f.at(x, 3.2, (foot + head) / 2).add(new THREE.BoxGeometry(3.9, 0.2, slope - 0.3).rotateX(a), '#241a30');
    walls.push([x - 2.15, head, x - 1.95, foot, 0, 9], [x + 1.95, head, x + 2.15, foot, 0, 9], [x - 2, head - 0.1, x + 2, head + 4, 0, 1.9]);
    for (let k = 0; k < 7; k++) { const p = (k * 3 + (s > 0 ? 12 : 0)) % 25; f.at(s * (W / 2 - 0.08), 0, LOBBY + 3 + k * 3.6, -s * Math.PI / 2).box(2.1, 2.98, 0.08, 0, 2.1, 0, brass, 'metal').print(posters[p], 1.84, 2.76, 0, 2.1, 0.05).box(1.9, 0.05, 0.12, 0, 3.66, 0.05, '#ffe6b5', 'glow'); }
    // Ticket machines, arcade-bright.
    for (let k = 0; k < 3; k++) { f.at(s * 6.5 + s * k * 1.5, 0, FRONT - 7, Math.PI).soft(0.8, 1.9, 0.5, 0, 0.95, 0, '#c8283c', 'polished', 0.05).print(posters[(k + (s > 0 ? 3 : 0)) * 4], 0.6, 0.9, 0, 1.35, 0.26).box(0.4, 0.05, 0.06, 0, 0.72, 0.25, '#17131f'); }
    walls.push([Math.min(s * 6, s * 10), FRONT - 7.3, Math.max(s * 6, s * 10), FRONT - 6.7, 0, 2]);
    f.loungeGroup('#a5354c', '#2b1a30', s * 13, 0, LOBBY + 13, s > 0 ? -Math.PI / 2 : Math.PI / 2);
  }
  for (let k = -2; k <= 2; k++) f.at(k * 5.6, 0, FRONT - 0.1, Math.PI).box(3.5, 5.1, 0.1, 0, 8.4, 0, brass, 'metal').print(posters[24 - ((k + 2) * 5) % 25], 3.2, 4.8, 0, 8.4, 0.06);
  // Gallery front and rail, with gaps for the stairs.
  f.at(0, UPPER, LOBBY + 7).box(W, 0.5, 0.25, 0, -0.26, 0, '#d8c8b8', 'polished').box(W, 0.05, 0.03, 0, -0.45, 0.15, '#ffbe4a', 'glow');
  for (const [a, b] of [[-29, -23.1], [-18.9, 18.9], [23.1, 29]]) { f.at((a + b) / 2, UPPER, LOBBY + 7).box(b - a, 0.95, 0.02, 0, 0.55, 0, '#cfe6ee', 'glass').box(b - a, 0.05, 0.07, 0, 1.06, 0, brass, 'metal'); walls.push([a, LOBBY + 6.95, b, LOBBY + 7.05, UPPER, UPPER + 2]); }
  // Concession island.
  const bar = LOBBY + 14;
  f.at(0, 0, bar).soft(9, 1.05, 0.9, 0, 0.53, 1.6, '#c8283c', 'polished', 0.06).soft(9.2, 0.07, 1.1, 0, 1.09, 1.6, '#f4e8d4', 'polished', 0.03).soft(9, 1.05, 0.9, 0, 0.53, -1.6, '#c8283c', 'polished', 0.06).soft(9.2, 0.07, 1.1, 0, 1.09, -1.6, '#f4e8d4', 'polished', 0.03);
  for (const s of [-1, 1]) f.at(0, 0, bar).soft(0.9, 1.05, 3.4, s * 4.1, 0.53, 0, '#c8283c', 'polished', 0.06).soft(1.1, 0.07, 3.6, s * 4.1, 1.09, 0, '#f4e8d4', 'polished', 0.03);
  for (const x of [-2.6, 2.6]) { f.at(x, 1.12, bar + 1.5).box(1.4, 0.1, 0.7, 0, 0.05, 0, brass, 'metal').box(1.4, 0.24, 0.7, 0, 1.22, 0, '#c8283c', 'polished').box(1.36, 1, 0.66, 0, 0.6, 0, '#eaf6fa', 'glass').box(1.2, 0.03, 0.5, 0, 1.08, 0, '#ffe6a8', 'glow'); for (let i = 0; i < 90; i++) { const u = Math.sin(i * 12.9) * 43758.5, v = u - Math.floor(u); f.add(new THREE.OctahedronGeometry(0.05).rotateY(i).translate(-0.6 + ((i * 0.618) % 1) * 1.2, 0.14 + v * 0.38 * (1 - Math.abs(((i * 0.618) % 1) - 0.5)), -0.24 + ((i * 0.37) % 1) * 0.5), i % 4 ? '#fff0b8' : '#ffd87a'); } }
  for (let i = 0; i < 9; i++) f.at(-0.95 + i * 0.24, 1.12, bar + 1.75).add(new THREE.CylinderGeometry(0.1, 0.075, 0.24, 12, 1, true).translate(0, 0.12, 0), i % 2 ? '#ffffff' : '#c8283c').add(new THREE.SphereGeometry(0.1, 8, 5).scale(1, 0.5, 1).translate(0, 0.24, 0), '#fff0b8');
  f.at(0, 0, bar - 0.55).rack(5, 4, [...STOCK.bags, ...STOCK.kit.slice(0, 3)], { seed: 3, wood: '#241a30', lit: true }); f.at(0, 0, bar - 0.56, Math.PI).rack(5, 4, STOCK.drinks, { how: 'bottle', seed: 1, wood: '#241a30', lit: true });
  for (const [t, yaw] of [[1, 0], [-1, Math.PI]]) { f.at(0, 0, bar + t * 1.6, yaw).box(9.6, 1.7, 0.1, 0, 3.7, -0.02, '#17131f', 'polished').print(icons, 2.4, 1.5, -3.4, 3.7, 0.04).print(times, 2.5, 1.56, 0, 3.7, 0.04).print(icons, 2.4, 1.5, 3.4, 3.7, 0.04); for (const x of [-4.6, 4.6]) f.rod(0.05, 0.05, 2, x, 2.05, -0.02, brass, 'metal'); }
  walls.push([-4.7, bar - 2.2, 4.7, bar + 2.2, 0, 3]);
  f.at(0, top, bar).chandelier(2.6, 3.2);
  for (const s of [-1, 1]) f.at(s * 12, top, bar).chandelier(1.6, 3);
  // Corridors: poster at the end, strips of light, dado rail.
  for (const y of [0, UPPER]) for (const s of [-1, 1]) f.at(s * (HALL - 0.12), y, 1).box(0.05, 0.04, length, 0, UPPER - 0.55, 0, '#ffb54a', 'glow').box(0.05, 0.1, length, 0, 0.05, 0, brass, 'metal');
  for (const y of [0, UPPER]) for (let i = 0; i < 11; i++) f.at(0, y + UPPER - 0.28, LOBBY - 3 - i * 5).rod(0.6, 0.6, 0.05, 0, 0, 0, '#ffdca8', 'glow', 24).rod(0.68, 0.68, 0.04, 0, 0.015, 0, brass, 'metal', 24);
  f.at(0, UPPER, REAR + 0.1).box(3.9, 5.6, 0.1, 0, 3.05, 0, brass, 'metal').print(posters[24], 3.5, 5.25, 0, 3.05, 0.06);
  for (const s of [-1, 1]) f.at(s * 2.75, 0, REAR + 0.1).box(1.5, UPPER, 0.2, 0, UPPER / 2, 0, '#5a1026', 'polished').print(posters[24], 1.2, 1.8, 0, 2, 0.12);
  f.at(0, 0, REAR + 0.1).box(4, UPPER - 3.2, 0.2, 0, UPPER / 2 + 1.6, 0, '#5a1026', 'polished'); for (const [d, x] of [[2, -0.18], [5, 0.18]]) numeral(f, d, x, 3.8, 0.12);
  walls.push([-HALL, REAR - 0.1, -2, REAR + 0.2, 0, UPPER], [2, REAR - 0.1, HALL, REAR + 0.2, 0, UPPER]);
  for (const s of [-1, 1]) walls.push([Math.min(s * HALL, (s * W) / 2), LOBBY - 0.1, Math.max(s * HALL, (s * W) / 2), LOBBY + 0.2, 0, top]);

  for (const [x, y, z, power, reach] of [[0, 9, LOBBY + 14, 14, 40], [0, 4, 14, 5, 24], [0, 4, -12, 5, 24], [0, 11, 8, 5, 30], [0, 9, -44, 3, 30]]) { const l = new THREE.PointLight('#ffd9b0', power, reach, 1.2); l.position.set(x, y, z); group.add(l); }

  // ---- people
  const crowd = new Crowd(group);
  crowd.add(-2, 0, bar + 0.8, 0, 'serve', { top: '#c8283c' }); crowd.add(2.2, 0, bar + 0.8, 0, 'serve', { top: '#c8283c' }); crowd.add(-1.9, 0, bar + 2.8, Math.PI, 'browse');
  crowd.add(7.4, 0, FRONT - 8, 0, 'browse'); crowd.add(-6, 0, FRONT - 12, 0, 'browse', { route: [[-6, 46], [-1.5, 31], [0.8, 10], [-1, -18], [-7, 33]] }); crowd.add(1.5, UPPER, 20, 0, 'browse', { route: [[1.5, 26], [-1.4, 4], [1.2, -20]] });

  const cushion = mergeGeometries([new THREE.BoxGeometry(0.5, 0.13, 0.5).translate(0, 0.42, 0.02), new THREE.BoxGeometry(0.52, 0.72, 0.12).rotateX(-0.16).translate(0, 0.78, -0.25), new THREE.BoxGeometry(0.07, 0.08, 0.46).translate(0.3, 0.62, 0), new THREE.BoxGeometry(0.1, 0.4, 0.3).translate(0, 0.2, -0.05)])!;
  const viewer = mergeGeometries([new THREE.SphereGeometry(0.11, 8, 6).scale(0.9, 1.15, 1).translate(0, 1.22, -0.06), new THREE.CylinderGeometry(0.12, 0.2, 0.55, 8).translate(0, 0.78, -0.06), new THREE.BoxGeometry(0.34, 0.14, 0.42).translate(0, 0.53, 0.14)])!;
  const plush = new THREE.MeshStandardMaterial({ roughness: 0.92 }), cloth = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  // One batch per floor and side, so the rooms behind the player are not drawn.
  const batch = (geometry: THREE.BufferGeometry, material: THREE.Material, all: THREE.Matrix4[], tones: string[]) => {
    const bins = new Map<string, THREE.Matrix4[]>();
    for (const m of all) { const [x, y, z] = [m.elements[12], m.elements[13], m.elements[14]], key = z < REAR ? `big${x > 0}` : `${y >= UPPER}${x > 0}${z > 1}`; if (!bins.has(key)) bins.set(key, []); bins.get(key)!.push(m); }
    for (const list of bins.values()) { const mesh = new THREE.InstancedMesh(geometry, material, list.length); list.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, tint.set(tones[tones.length > 4 ? (i * 7) % tones.length : Math.floor((LOBBY - m.elements[14]) / BAY + 40) % tones.length])); }); mesh.computeBoundingSphere(); group.add(mesh); }
  };
  batch(cushion, plush, seats, ['#8a1f34', '#274a7a', '#3a3f46', '#6a4a24']);
  batch(viewer, cloth, watchers, ['#2f3a4a', '#5a4438', '#3f4a3c', '#6a5a4a', '#2a2430']);

  addWayOut(group, f, W, FRONT * 2, { door: true, windows: true, exitSign: true, frame: '#2b1420' }, textures);
  f.finish(group, textures);
  group.add(rug.mesh(carpet, 0.95), paint.mesh(blank(textures), 0.92));
  const uniforms = { uTime: { value: 0 }, uPrint: { value: sheet.texture() } }, picture = mergeGeometries(panes)!;
  panes.forEach((p) => p.dispose());
  const film = new THREE.Mesh(picture, new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment }));
  film.name = 'Films';
  group.add(film);

  return venueHandle({
    type: 'cinema', group, W, D: FRONT * 2, walls, textures,
    labels: [`Lobby and screens 1 to 12 · ${label || 'The Paper Moon'}`, 'Screens 13 to 24'], heights: [0, UPPER],
    floorAt: (x, z, y) => {
      const a = Math.abs(x);
      if (z > LOBBY) {
        if (a > 19 && a < 23 && z > LOBBY + 7 && z < LOBBY + 21) { const h = ((LOBBY + 21 - z) / 14) * UPPER; return y > h - 1.4 ? h : 0; }
        return z <= LOBBY + 7 && y > UPPER * 0.6 ? UPPER : 0;
      }
      if (z < REAR) return a > 2 && z > -45 ? Math.min(9, Math.floor((z + 45) / 1.65)) * 0.36 : 0;
      const base = y > UPPER * 0.6 ? UPPER : 0;
      if (a < HALL + 0.3 || a > NOSE) return base;
      const lane = LOBBY - Math.floor((LOBBY - z) / BAY) * BAY - 1.75;
      return z > lane ? base : base + Math.min(ROWS - 1, Math.floor((NOSE - a) / PITCH)) * STEP;
    },
    update: (time) => { uniforms.uTime.value = time; crowd.update(time); },
  });
}

/** Seven-segment style number in lit tube, 0.4 m high. */
function numeral(f: Furnisher, digit: number, x: number, y: number, z: number): void {
  const on = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011'][digit];
  const bars: Array<[number, number, boolean]> = [[0, 0.17, true], [0.09, 0.085, false], [0.09, -0.085, false], [0, -0.17, true], [-0.09, -0.085, false], [-0.09, 0.085, false], [0, 0, true]];
  bars.forEach(([dx, dy, flat], k) => { if (on[k] === '1') f.box(flat ? 0.16 : 0.035, flat ? 0.035 : 0.15, 0.02, x + dx, y + dy, z, '#ffcf6a', 'glow'); });
}
function blank(textures: THREE.Texture[]): THREE.Texture {
  const t = repeating(128, (ctx, s) => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, s, s); for (let i = 0; i < 500; i++) { ctx.fillStyle = `rgba(0,0,0,${0.02 + (i % 4) * 0.012})`; ctx.fillRect((i * 37.3) % s, (i * 53.7) % s, 1, 5); } });
  textures.push(t);
  return t;
}

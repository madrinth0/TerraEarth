import * as THREE from 'three';
import { bakeSurfaces, SURFACES, type SurfaceTextures } from './surfaceTextures';

// Texture detail is generated from a fixed seed so the same material atlas is
// reproduced between launches. This avoids flickering-looking surface changes
// after reloads and makes screenshots / bug reports reproducible.
let textureRandomState = 0x54455252;
function textureRandom(): number {
  textureRandomState = (textureRandomState + 0x6d2b79f5) >>> 0;
  let value = textureRandomState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}


const proceduralNormalMaps = new WeakMap<THREE.Texture['source'], THREE.Texture>();

/** The relief map that goes with a surface, tiled the way the given colour map is. */
export function getProceduralNormalMap(texture?: THREE.Texture | null): THREE.Texture | null {
  const normal = texture && proceduralNormalMaps.get(texture.source);
  if (!normal || normal.repeat.equals(texture.repeat)) return normal || null;
  const tiled = normal.clone();
  tiled.repeat.copy(texture.repeat);
  // Marks the copy ready to bind; the pixels are already on the graphics chip.
  tiled.version = 1;
  return tiled;
}

const DECALS = ['grimeDecal', 'bloodSplatter', 'scorchDecal', 'fireballVolumetric', 'sparkEmber', 'smokeVolumetric', 'shockwaveBlast', 'accretionDisk'] as const;

export type ProceduralTextureBundle = SurfaceTextures & Record<(typeof DECALS)[number], THREE.Texture> & { dispose: () => void };

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  clamp = false,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (!clamp) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createGrimeDecalCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Organic multi-lobe dirt/oil stain decal with transparent feathered edge
  const blobs = [
    { x: 128, y: 128, r: 92, a: 0.56 },
    { x: 96, y: 112, r: 64, a: 0.44 },
    { x: 162, y: 146, r: 58, a: 0.42 },
    { x: 120, y: 164, r: 52, a: 0.36 },
  ];
  for (const b of blobs) {
    const grad = ctx.createRadialGradient(b.x, b.y, b.r * 0.1, b.x, b.y, b.r);
    grad.addColorStop(0, `rgba(28, 22, 16, ${b.a})`);
    grad.addColorStop(0.55, `rgba(52, 42, 30, ${b.a * 0.55})`);
    grad.addColorStop(1, 'rgba(52, 42, 30, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 550; i++) {
    const a = textureRandom() * Math.PI * 2;
    const rad = textureRandom() * 98;
    ctx.fillStyle = 'rgba(20, 16, 12, 0.35)';
    ctx.fillRect(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad, 2.5, 2.5);
  }

  return canvas;
}

function createBloodSplatterCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Deterministic pseudo-random organic crimson splatter core + satellite droplets
  let seed = 41927;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Soft outer stain halo
  const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.42);
  grad.addColorStop(0, 'rgba(138, 12, 16, 0.96)');
  grad.addColorStop(0.45, 'rgba(112, 10, 14, 0.85)');
  grad.addColorStop(0.75, 'rgba(84, 8, 12, 0.35)');
  grad.addColorStop(1, 'rgba(60, 4, 8, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // Organic pooled lobes
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * size * 0.22;
    const rx = 10 + rnd() * 24;
    const ry = 8 + rnd() * 20;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    ctx.rotate(a);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(92, 6, 10, 0.92)' : 'rgba(148, 14, 20, 0.88)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Radial spray streaks & micro-droplets
  for (let i = 0; i < 42; i++) {
    const a = rnd() * Math.PI * 2;
    const d0 = size * (0.14 + rnd() * 0.14);
    const d1 = d0 + 10 + rnd() * 44;
    ctx.strokeStyle = 'rgba(132, 11, 16, 0.86)';
    ctx.lineWidth = 1.5 + rnd() * 3.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * d0, cy + Math.sin(a) * d0);
    ctx.lineTo(cx + Math.cos(a) * d1, cy + Math.sin(a) * d1);
    ctx.stroke();

    const dropD = d1 + 4 + rnd() * 14;
    if (dropD < size * 0.47) {
      ctx.fillStyle = 'rgba(128, 10, 14, 0.9)';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * dropD, cy + Math.sin(a) * dropD, 1.5 + rnd() * 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvas;
}

function createScorchDecalCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  let seed = 88213;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Soft wide soot & ash blast halo (smooth feathered falloff, ZERO spiky lines!)
  const outerHalo = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.47);
  outerHalo.addColorStop(0, 'rgba(14, 12, 12, 0.94)');
  outerHalo.addColorStop(0.32, 'rgba(26, 22, 20, 0.84)');
  outerHalo.addColorStop(0.58, 'rgba(44, 38, 34, 0.52)');
  outerHalo.addColorStop(0.8, 'rgba(38, 34, 30, 0.18)');
  outerHalo.addColorStop(1, 'rgba(20, 18, 16, 0)');
  ctx.fillStyle = outerHalo;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.47, 0, Math.PI * 2);
  ctx.fill();

  // Organic irregular charred soot blotches around crater perimeter
  for (let i = 0; i < 24; i++) {
    const a = rnd() * Math.PI * 2;
    const dist = size * (0.08 + rnd() * 0.24);
    const rx = 14 + rnd() * 26;
    const ry = 10 + rnd() * 22;
    const bx = cx + Math.cos(a) * dist;
    const by = cy + Math.sin(a) * dist;
    const g = ctx.createRadialGradient(bx, by, 2, bx, by, Math.max(rx, ry));
    g.addColorStop(0, 'rgba(18, 16, 15, 0.48)');
    g.addColorStop(0.65, 'rgba(34, 30, 27, 0.22)');
    g.addColorStop(1, 'rgba(20, 18, 16, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, Math.max(rx, ry), 0, Math.PI * 2);
    ctx.fill();
  }

  // Cracked raised crater rim ring (weathered grey-brown upturned concrete/tarmac)
  ctx.strokeStyle = 'rgba(72, 66, 60, 0.52)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = size * (0.21 + (rnd() - 0.5) * 0.045);
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  // Deep dark recessed blast pit center with subtle warm ember glow specks
  const pitGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.22);
  pitGrad.addColorStop(0, 'rgba(6, 5, 5, 0.96)');
  pitGrad.addColorStop(0.65, 'rgba(18, 15, 14, 0.88)');
  pitGrad.addColorStop(1, 'rgba(28, 24, 22, 0)');
  ctx.fillStyle = pitGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
  ctx.fill();

  // Short subtle natural asphalt micro-cracks (confined near rim, soft dark alpha)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
    let px = cx + Math.cos(a) * (size * 0.16);
    let py = cy + Math.sin(a) * (size * 0.16);
    ctx.strokeStyle = 'rgba(10, 9, 9, 0.55)';
    ctx.lineWidth = 1.1 + rnd() * 1.1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let seg = 0; seg < 4; seg++) {
      const step = 5 + rnd() * 7;
      const jitter = (rnd() - 0.5) * 0.6;
      px += Math.cos(a + jitter) * step;
      py += Math.sin(a + jitter) * step;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Fine charred gravel & ash specks
  for (let i = 0; i < 420; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * size * 0.42;
    const bright = rnd() > 0.72;
    ctx.fillStyle = bright ? 'rgba(92, 84, 76, 0.36)' : 'rgba(12, 10, 10, 0.46)';
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.5 + rnd() * 2, 1.5 + rnd() * 2);
  }

  return canvas;
}

function withSeededRandom<T>(seed: number, build: () => T): T {
  // Texture authoring is synchronous. Scope the seeded stream to one canvas builder
  // and restore Math.random immediately so the rest of the application is untouched.
  const originalRandom = Math.random;
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return build();
  } finally {
    Math.random = originalRandom;
  }
}

function createEffectTexture(kind: 'fire' | 'spark' | 'smoke' | 'shockwave' | 'accretion'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const c = size * 0.5;
  if (kind === 'fire' || kind === 'spark') {
    const radius = kind === 'fire' ? 126 : 116;
    const gradient = ctx.createRadialGradient(c, c, 2, c, c, radius);
    if (kind === 'fire') {
      gradient.addColorStop(0, 'rgba(255,255,226,1)');
      gradient.addColorStop(0.16, 'rgba(255,231,112,0.98)');
      gradient.addColorStop(0.42, 'rgba(255,111,25,0.78)');
      gradient.addColorStop(0.72, 'rgba(220,42,8,0.28)');
      gradient.addColorStop(1, 'rgba(120,12,0,0)');
    } else {
      gradient.addColorStop(0, 'rgba(255,255,245,1)');
      gradient.addColorStop(0.22, 'rgba(255,231,150,0.92)');
      gradient.addColorStop(0.55, 'rgba(255,140,35,0.42)');
      gradient.addColorStop(1, 'rgba(255,90,10,0)');
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    if (kind === 'fire') {
      for (let i = 0; i < 80; i++) {
        const a = textureRandom() * Math.PI * 2;
        const r = 18 + textureRandom() * 94;
        ctx.strokeStyle = `rgba(255, ${120 + Math.floor(textureRandom() * 110)}, 40, ${0.08 + textureRandom() * 0.2})`;
        ctx.lineWidth = 1 + textureRandom() * 3;
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
        ctx.lineTo(c + Math.cos(a + 0.12) * (r + 20), c + Math.sin(a + 0.12) * (r + 20));
        ctx.stroke();
      }
    }
  } else if (kind === 'smoke') {
    for (let i = 0; i < 24; i++) {
      const x = c + (textureRandom() - 0.5) * 126;
      const y = c + (textureRandom() - 0.5) * 126;
      const r = 18 + textureRandom() * 42;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, 'rgba(220,218,214,0.32)');
      g.addColorStop(0.62, 'rgba(145,145,145,0.18)');
      g.addColorStop(1, 'rgba(70,72,76,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'shockwave') {
    const g = ctx.createRadialGradient(c, c, 70, c, c, 126);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.52, 'rgba(255,255,255,0)');
    g.addColorStop(0.7, 'rgba(255,239,205,0.8)');
    g.addColorStop(0.82, 'rgba(255,172,92,0.36)');
    g.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.save();
    ctx.translate(c, c);
    ctx.scale(1, 0.42);
    const g = ctx.createRadialGradient(0, 0, 34, 0, 0, 126);
    g.addColorStop(0, 'rgba(5,3,12,0)');
    g.addColorStop(0.38, 'rgba(5,3,12,0)');
    g.addColorStop(0.48, 'rgba(255,224,160,0.96)');
    g.addColorStop(0.58, 'rgba(255,112,48,0.76)');
    g.addColorStop(0.72, 'rgba(120,55,180,0.28)');
    g.addColorStop(1, 'rgba(70,30,100,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-128, -128, 256, 256);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(4, 8);
  texture.needsUpdate = true;
  return texture;
}

export function createProceduralTextureBundle(renderer: THREE.WebGLRenderer, size: number): ProceduralTextureBundle {
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  const surfaces = bakeSurfaces(renderer, size);
  for (const name of SURFACES) proceduralNormalMaps.set(surfaces[name].source, surfaces[`${name}Normal`]);
  const all = {
    ...surfaces,
    grimeDecal: finalizeTexture(withSeededRandom(2314, createGrimeDecalCanvas), 1, 1, maxAnisotropy, true),
    bloodSplatter: finalizeTexture(withSeededRandom(2112, createBloodSplatterCanvas), 1, 1, maxAnisotropy, true),
    scorchDecal: finalizeTexture(withSeededRandom(2213, createScorchDecalCanvas), 1, 1, maxAnisotropy, true),
    fireballVolumetric: createEffectTexture('fire'),
    sparkEmber: createEffectTexture('spark'),
    smokeVolumetric: createEffectTexture('smoke'),
    shockwaveBlast: createEffectTexture('shockwave'),
    accretionDisk: createEffectTexture('accretion'),
  };
  return { ...all, dispose: () => Object.values(all).forEach((texture) => texture.dispose()) };
}

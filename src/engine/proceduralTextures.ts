import * as THREE from 'three';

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


const proceduralNormalMaps = new WeakMap<THREE.Texture, THREE.Texture>();

/** Resolve the authored tangent-space normal map paired with a procedural albedo. */
export function getProceduralNormalMap(texture?: THREE.Texture | null): THREE.Texture | null {
  return texture ? (proceduralNormalMaps.get(texture) ?? null) : null;
}

export interface ProceduralTextureBundle {
  grass: THREE.CanvasTexture;
  dirt: THREE.CanvasTexture;
  hay: THREE.CanvasTexture;
  brick: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  alleyCobble: THREE.CanvasTexture;
  metal: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  sandstone: THREE.CanvasTexture;
  sand: THREE.CanvasTexture;
  woodFloor: THREE.CanvasTexture;
  officeCarpet: THREE.CanvasTexture;
  tileFloor: THREE.CanvasTexture;
  grimeDecal: THREE.CanvasTexture;
  mountainRock: THREE.CanvasTexture;
  planetRegolith: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  foliage: THREE.CanvasTexture;
  stuccoWall: THREE.CanvasTexture;
  corrugatedMetal: THREE.CanvasTexture;
  animalHide: THREE.CanvasTexture;
  bloodSplatter: THREE.CanvasTexture;
  scorchDecal: THREE.CanvasTexture;
  fireballVolumetric: THREE.CanvasTexture;
  sparkEmber: THREE.CanvasTexture;
  smokeVolumetric: THREE.CanvasTexture;
  shockwaveBlast: THREE.CanvasTexture;
  accretionDisk: THREE.CanvasTexture;
  grassNormal: THREE.CanvasTexture;
  dirtNormal: THREE.CanvasTexture;
  hayNormal: THREE.CanvasTexture;
  alleyCobbleNormal: THREE.CanvasTexture;
  metalNormal: THREE.CanvasTexture;
  woodFloorNormal: THREE.CanvasTexture;
  officeCarpetNormal: THREE.CanvasTexture;
  tileFloorNormal: THREE.CanvasTexture;
  planetRegolithNormal: THREE.CanvasTexture;
  animalHideNormal: THREE.CanvasTexture;
  brickNormal: THREE.CanvasTexture;
  sandstoneNormal: THREE.CanvasTexture;
  stuccoWallNormal: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  mountainRockNormal: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  foliageNormal: THREE.CanvasTexture;
  corrugatedMetalNormal: THREE.CanvasTexture;
  dispose: () => void;
}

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

function createNormalTexture(
  source: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  strength = 4.2
): THREE.CanvasTexture {
  // Build a compact tangent-space normal map from the same authored surface texture.
  // Keeping these at 256px adds real light response without shipping external assets.
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, size, size);
  const sourcePixels = ctx.getImageData(0, 0, size, size).data;
  const output = ctx.createImageData(size, size);
  const heightAt = (x: number, y: number): number => {
    const wrappedX = (x + size) % size;
    const wrappedY = (y + size) % size;
    const px = (wrappedY * size + wrappedX) * 4;
    return (sourcePixels[px] * 0.2126 + sourcePixels[px + 1] * 0.7152 + sourcePixels[px + 2] * 0.0722) / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel gradients retain pores and chips without turning every pixel
      // into a hard plastic-looking normal discontinuity.
      const dx = (
        heightAt(x + 1, y - 1) + 2 * heightAt(x + 1, y) + heightAt(x + 1, y + 1) -
        heightAt(x - 1, y - 1) - 2 * heightAt(x - 1, y) - heightAt(x - 1, y + 1)
      ) * (strength * 0.25);
      const dy = (
        heightAt(x - 1, y + 1) + 2 * heightAt(x, y + 1) + heightAt(x + 1, y + 1) -
        heightAt(x - 1, y - 1) - 2 * heightAt(x, y - 1) - heightAt(x + 1, y - 1)
      ) * (strength * 0.25);
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const i = (y * size + x) * 4;
      output.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      output.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      output.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      output.data[i + 3] = 255;
    }
  }

  ctx.putImageData(output, 0, 0);
  return finalizeTexture(canvas, repeatX, repeatY, maxAnisotropy, false, THREE.NoColorSpace);
}

function createGrassCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#345c2b';
  ctx.fillRect(0, 0, size, size);

  // Soil underlayer & organic clover/moss patches
  for (let i = 0; i < 480; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const r = 8 + textureRandom() * 34;
    const shade = textureRandom();
    ctx.fillStyle =
      shade < 0.25
        ? 'rgba(54, 46, 30, 0.22)'
        : shade < 0.55
          ? 'rgba(40, 80, 32, 0.28)'
          : shade < 0.85
            ? 'rgba(76, 128, 50, 0.24)'
            : 'rgba(116, 152, 62, 0.18)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dense multi-tone grass blades & wildflower specks
  for (let i = 0; i < 8200; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const len = 3 + textureRandom() * 8;
    const angle = (textureRandom() - 0.5) * 1.05;
    const g = 88 + Math.floor(textureRandom() * 72);
    const r = 38 + Math.floor(textureRandom() * 44);
    const b = 22 + Math.floor(textureRandom() * 26);
    ctx.strokeStyle = `rgba(${r},${g},${b},0.68)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(angle) * len, y - Math.cos(angle) * len);
    ctx.stroke();
  }

  return canvas;
}

function createDirtCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5e4934';
  ctx.fillRect(0, 0, size, size);

  // Damp soil patches, wheel ruts, & packed earth variation
  for (let i = 0; i < 380; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const r = 10 + textureRandom() * 38;
    const dark = textureRandom() > 0.45;
    ctx.fillStyle = dark ? 'rgba(46, 33, 21, 0.28)' : 'rgba(126, 98, 68, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pebbles, grit, and dry root specks
  for (let i = 0; i < 6200; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const sz = 1 + textureRandom() * 3;
    const v = textureRandom();
    ctx.fillStyle =
      v < 0.4
        ? 'rgba(34, 24, 15, 0.55)'
        : v < 0.78
          ? 'rgba(138, 108, 76, 0.48)'
          : 'rgba(168, 150, 124, 0.55)';
    ctx.fillRect(x, y, sz, sz);
  }

  return canvas;
}

function createHayCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c9a24b';
  ctx.fillRect(0, 0, size, size);

  // Interwoven golden straw stalks
  for (let i = 0; i < 5400; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const len = 12 + textureRandom() * 26;
    const angle = (textureRandom() - 0.5) * 0.85;
    const lum = textureRandom();
    ctx.strokeStyle =
      lum < 0.3
        ? 'rgba(128, 92, 32, 0.72)'
        : lum < 0.7
          ? 'rgba(218, 178, 78, 0.75)'
          : 'rgba(244, 218, 128, 0.78)';
    ctx.lineWidth = 1.2 + textureRandom() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }

  // Twine baling straps
  ctx.fillStyle = 'rgba(84, 58, 28, 0.75)';
  ctx.fillRect(0, 124, size, 8);
  ctx.fillRect(0, 380, size, 8);

  return canvas;
}

function createBrickCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#9e978e'; // Mortar base
  ctx.fillRect(0, 0, size, size);

  const brickH = 24;
  const brickW = 64;
  for (let row = 0; row < size / brickH; row++) {
    const y = row * brickH;
    const offset = (row % 2) * (brickW * 0.5);
    for (let x = -brickW; x < size + brickW; x += brickW) {
      const shade = (textureRandom() - 0.5) * 34;
      const r = Math.min(190, Math.max(90, 146 + shade));
      const g = Math.min(110, Math.max(48, 76 + shade * 0.5));
      const b = Math.min(90, Math.max(38, 60 + shade * 0.4));
      ctx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
      ctx.fillRect(x + offset + 2, y + 2, brickW - 4, brickH - 4);
    }
  }

  // Weathering rain streaks & soot near top/bottom edges
  for (let i = 0; i < 140; i++) {
    const x = textureRandom() * size;
    const h = 40 + textureRandom() * 160;
    const grad = ctx.createLinearGradient(x, 0, x, h);
    grad.addColorStop(0, 'rgba(22, 18, 16, 0.24)');
    grad.addColorStop(1, 'rgba(22, 18, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, textureRandom() * size * 0.6, 4 + textureRandom() * 10, h);
  }

  return canvas;
}

function createConcreteCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#9aa0a8';
  ctx.fillRect(0, 0, size, size);

  // Subtle weathered concrete aggregate & water-stain blotches
  for (let i = 0; i < 360; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const r = 12 + textureRandom() * 44;
    ctx.fillStyle = textureRandom() > 0.5 ? 'rgba(62, 68, 76, 0.14)' : 'rgba(210, 215, 222, 0.12)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Expansion joint lines & dirt seepage
  ctx.strokeStyle = 'rgba(42, 46, 52, 0.45)';
  ctx.lineWidth = 2;
  for (let p = 0; p < size; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Gritty surface pores
  for (let i = 0; i < 4500; i++) {
    const v = 90 + Math.floor(textureRandom() * 75);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.35)`;
    ctx.fillRect(textureRandom() * size, textureRandom() * size, 2, 2);
  }

  return canvas;
}

function createAlleyCobbleCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#26292e';
  ctx.fillRect(0, 0, size, size);

  // Gritty concrete alley blocks with dark oil puddles & edge grime
  for (let y = 0; y < size; y += 32) {
    const shift = ((y / 32) % 2) * 24;
    for (let x = -48; x < size + 48; x += 48) {
      const v = 54 + Math.floor(textureRandom() * 26);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      ctx.fillRect(x + shift + 2, y + 2, 44, 28);
    }
  }

  // Oil stains & damp dirt gutter streaks
  for (let i = 0; i < 32; i++) {
    const gx = textureRandom() * size;
    const gy = textureRandom() * size;
    const r = 18 + textureRandom() * 52;
    const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, r);
    grad.addColorStop(0, 'rgba(10, 12, 14, 0.65)');
    grad.addColorStop(0.6, 'rgba(38, 30, 22, 0.32)');
    grad.addColorStop(1, 'rgba(10, 12, 14, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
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

function createBrushedMetalCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#9faab8');
  grad.addColorStop(0.5, '#bcc6d4');
  grad.addColorStop(1, '#929fae');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1600; i++) {
    const y = textureRandom() * size;
    const alpha = 0.035 + textureRandom() * 0.07;
    ctx.fillStyle = textureRandom() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(28,36,48,${alpha})`;
    ctx.fillRect(0, y, size, 1 + textureRandom() * 1.5);
  }

  // Subtle architectural panel seams (no harsh dark diamond/checker grid)
  ctx.strokeStyle = 'rgba(25, 34, 46, 0.16)';
  ctx.lineWidth = 1.5;
  const step = 128;
  for (let p = 0; p < size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  return canvas;
}

function createAsphaltCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#262b34';
  ctx.fillRect(0, 0, size, size);

  // Aggregate tarmac grain
  for (let i = 0; i < 8500; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const v = 26 + Math.floor(textureRandom() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Dirty curb gutters & dark tire oil tracks
  const leftDirt = ctx.createLinearGradient(0, 0, 56, 0);
  leftDirt.addColorStop(0, 'rgba(68, 56, 40, 0.55)');
  leftDirt.addColorStop(1, 'rgba(68, 56, 40, 0)');
  ctx.fillStyle = leftDirt;
  ctx.fillRect(0, 0, 56, size);

  const rightDirt = ctx.createLinearGradient(size - 56, 0, size, 0);
  rightDirt.addColorStop(0, 'rgba(68, 56, 40, 0)');
  rightDirt.addColorStop(1, 'rgba(68, 56, 40, 0.55)');
  ctx.fillStyle = rightDirt;
  ctx.fillRect(size - 56, 0, 56, size);

  ctx.fillStyle = 'rgba(10, 12, 16, 0.34)';
  ctx.fillRect(92, 0, 56, size);
  ctx.fillRect(size - 148, 0, 56, size);

  // Tar repair cracks
  ctx.strokeStyle = 'rgba(12, 14, 18, 0.72)';
  ctx.lineWidth = 2;
  for (let c = 0; c < 10; c++) {
    let cx = 60 + textureRandom() * (size - 120);
    let cy = textureRandom() * size;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (textureRandom() - 0.5) * 34;
      cy += (textureRandom() - 0.5) * 44;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Double yellow center line + weathered outer lane lines
  ctx.fillStyle = '#d9a734';
  ctx.fillRect(size / 2 - 7, 0, 4, size);
  ctx.fillRect(size / 2 + 3, 0, 4, size);

  ctx.fillStyle = 'rgba(232, 238, 245, 0.76)';
  for (let y = 16; y < size; y += 64) {
    ctx.fillRect(30, y, 5, 34);
    ctx.fillRect(size - 35, y, 5, 34);
  }

  return canvas;
}

function createSandstoneCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d3b27e';
  ctx.fillRect(0, 0, size, size);

  const rowH = 32;
  for (let row = 0; row < size / rowH; row++) {
    const y = row * rowH;
    const offset = (row % 2) * 32;
    for (let x = -32; x < size + 32; x += 64) {
      const shade = (textureRandom() - 0.5) * 26;
      const r = Math.min(240, Math.max(155, 212 + shade));
      const g = Math.min(215, Math.max(125, 178 + shade * 0.85));
      const b = Math.min(170, Math.max(85, 126 + shade * 0.7));
      ctx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
      ctx.fillRect(x + offset + 1, y + 1, 62, rowH - 2);

      ctx.strokeStyle = 'rgba(92, 68, 40, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + offset + 0.5, y + 0.5, 63, rowH - 1);
    }
  }

  for (let i = 0; i < 3600; i++) {
    ctx.fillStyle =
      textureRandom() > 0.5 ? 'rgba(255, 244, 218, 0.14)' : 'rgba(96, 68, 36, 0.15)';
    ctx.fillRect(textureRandom() * size, textureRandom() * size, 2, 2);
  }

  return canvas;
}

function createDesertSandCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d8b47c';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 6) {
    const wave = Math.sin((y / size) * Math.PI * 16) * 14;
    ctx.strokeStyle =
      y % 12 === 0 ? 'rgba(246, 224, 178, 0.25)' : 'rgba(150, 108, 58, 0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + wave, size * 0.66, y - wave, size, y);
    ctx.stroke();
  }

  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle =
      textureRandom() > 0.5 ? 'rgba(255, 240, 200, 0.16)' : 'rgba(130, 92, 48, 0.14)';
    ctx.fillRect(textureRandom() * size, textureRandom() * size, 2, 2);
  }

  return canvas;
}

function createWoodFloorCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b623c';
  ctx.fillRect(0, 0, size, size);

  const plankH = 32;
  for (let row = 0; row < size / plankH; row++) {
    const y = row * plankH;
    const shift = (row % 3) * 85;
    for (let x = -128; x < size + 128; x += 256) {
      const tone = (textureRandom() - 0.5) * 24;
      ctx.fillStyle = `rgb(${Math.round(145 + tone)},${Math.round(102 + tone * 0.8)},${Math.round(64 + tone * 0.5)})`;
      ctx.fillRect(x + shift, y + 1, 254, plankH - 2);
      ctx.strokeStyle = 'rgba(48, 30, 14, 0.45)';
      ctx.strokeRect(x + shift, y, 256, plankH);
    }
  }
  return canvas;
}

function createOfficeCarpetCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 64) {
    for (let x = 0; x < size; x += 64) {
      ctx.fillStyle = (x + y) % 128 === 0 ? '#374559' : '#2f3d50';
      ctx.fillRect(x + 1, y + 1, 62, 62);
    }
  }
  for (let i = 0; i < 3500; i++) {
    ctx.fillStyle = textureRandom() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.12)';
    ctx.fillRect(textureRandom() * size, textureRandom() * size, 2, 1);
  }
  return canvas;
}

function createTileFloorCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Refined honed travertine / veined marble slabs (replaces stark checkerboard!)
  ctx.fillStyle = '#cfc9be';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 64) {
    for (let x = 0; x < size; x += 64) {
      const tone = (textureRandom() - 0.5) * 10;
      const r = Math.round(220 + tone);
      const g = Math.round(215 + tone);
      const b = Math.round(206 + tone);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + 1, y + 1, 62, 62);
    }
  }
  // Delicate natural mineral veining
  ctx.strokeStyle = 'rgba(148, 138, 124, 0.22)';
  ctx.lineWidth = 1.2;
  for (let v = 0; v < 26; v++) {
    let vx = textureRandom() * size;
    let vy = textureRandom() * size;
    ctx.beginPath();
    ctx.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (textureRandom() - 0.3) * 28;
      vy += (textureRandom() - 0.5) * 18;
      ctx.lineTo(vx, vy);
    }
    ctx.stroke();
  }
  return canvas;
}

function createMountainRockCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#b4b2ac';
  ctx.fillRect(0, 0, size, size);

  // Seamless periodic stratified sedimentary/alpine bands (no grid seams!)
  for (let y = 0; y < size; y++) {
    const t = (y / size) * Math.PI * 2;
    const band =
      Math.sin(t * 3) * 14 +
      Math.sin(t * 7 + 1.2) * 8 +
      Math.cos(t * 15 - 0.5) * 4;
    const v = Math.max(125, Math.min(228, Math.round(178 + band)));
    ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
    ctx.fillRect(0, y, size, 1);
  }

  // Tileable organic mineral mottling, rock strata & moss/scree variations (wrapped across edges!)
  const drawWrappedDisc = (cx: number, cy: number, r: number, color: string) => {
    ctx.fillStyle = color;
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const x = cx + ox;
        const y = cy + oy;
        if (x + r < 0 || x - r > size || y + r < 0 || y - r > size) continue;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  for (let i = 0; i < 420; i++) {
    const cx = textureRandom() * size;
    const cy = textureRandom() * size;
    const r = 8 + textureRandom() * 34;
    const shade = textureRandom();
    const col =
      shade < 0.35
        ? 'rgba(65, 68, 72, 0.22)'
        : shade < 0.7
          ? 'rgba(232, 230, 224, 0.22)'
          : 'rgba(130, 122, 108, 0.20)';
    drawWrappedDisc(cx, cy, r, col);
  }

  // Crisp fractured rock fissures & pebble grain
  ctx.strokeStyle = 'rgba(42, 46, 52, 0.28)';
  for (let i = 0; i < 160; i++) {
    let x = textureRandom() * size;
    let y = textureRandom() * size;
    ctx.lineWidth = 0.8 + textureRandom() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (textureRandom() - 0.35) * 28;
      y += (textureRandom() - 0.5) * 14;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  for (let i = 0; i < 7500; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const light = textureRandom() > 0.5;
    ctx.fillStyle = light ? 'rgba(245,243,238,0.34)' : 'rgba(52,55,60,0.34)';
    ctx.fillRect(x, y, 1 + textureRandom() * 2.5, 1 + textureRandom() * 2);
  }

  return canvas;
}

function createPlanetRegolithCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Neutral bright base so vertex colors & planet tints multiply cleanly without darkening or grid lines!
  ctx.fillStyle = '#c8c6c2';
  ctx.fillRect(0, 0, size, size);

  const drawWrapped = (cx: number, cy: number, r: number, drawFn: (x: number, y: number) => void) => {
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const x = cx + ox;
        const y = cy + oy;
        if (x + r < 0 || x - r > size || y + r < 0 || y - r > size) continue;
        drawFn(x, y);
      }
    }
  };

  // Organic wind-carved dust swirls & porous mineral patches (100% seamless wrap!)
  for (let i = 0; i < 360; i++) {
    const cx = textureRandom() * size;
    const cy = textureRandom() * size;
    const r = 10 + textureRandom() * 38;
    const col = textureRandom() > 0.5 ? 'rgba(242,240,236,0.18)' : 'rgba(88,86,92,0.18)';
    drawWrapped(cx, cy, r, (x, y) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Micro-impact craters with subtle rim highlight & interior shadow (wrapped seamlessly)
  for (let i = 0; i < 42; i++) {
    const cx = textureRandom() * size;
    const cy = textureRandom() * size;
    const r = 6 + textureRandom() * 20;
    drawWrapped(cx, cy, r + 4, (x, y) => {
      ctx.fillStyle = 'rgba(72, 70, 76, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 244, 240, 0.24)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x - 1, y - 1, r * 1.04, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  // Fine regolith basalt gravel & crystalline mineral speckles
  for (let i = 0; i < 8200; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const v = textureRandom();
    ctx.fillStyle =
      v < 0.45
        ? 'rgba(60, 58, 64, 0.32)'
        : v < 0.88
          ? 'rgba(242, 240, 235, 0.30)'
          : 'rgba(255, 255, 255, 0.48)';
    ctx.fillRect(x, y, 1 + textureRandom() * 2, 1 + textureRandom() * 2);
  }

  return canvas;
}

function createBarkCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5a4232';
  ctx.fillRect(0, 0, size, size);

  // Vertical fibrous bark ridges & deep dark fissures
  for (let x = 0; x < size; x += 4) {
    const ridge = Math.sin((x / size) * Math.PI * 16) * 18 + (textureRandom() - 0.5) * 20;
    const r = Math.max(45, Math.min(130, Math.round(92 + ridge)));
    const g = Math.max(32, Math.min(100, Math.round(68 + ridge * 0.78)));
    const b = Math.max(24, Math.min(78, Math.round(50 + ridge * 0.6)));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, 0, 4, size);
  }

  for (let i = 0; i < 240; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const h = 18 + textureRandom() * 52;
    ctx.fillStyle = textureRandom() > 0.38 ? 'rgba(28, 18, 12, 0.46)' : 'rgba(138, 108, 82, 0.32)';
    ctx.fillRect(x, y, 1.5 + textureRandom() * 2.5, h);
  }

  // Lichen knots & moss flecks
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = 'rgba(104, 126, 78, 0.25)';
    ctx.beginPath();
    ctx.arc(textureRandom() * size, textureRandom() * size, 2 + textureRandom() * 5, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

function createFoliageCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Bright leafy base so per-instance HSL colors tint lushly without turning muddy
  ctx.fillStyle = '#8fa87e';
  ctx.fillRect(0, 0, size, size);

  // Layered overlapping leaf clusters (deep shadow pockets + sunlit tips)
  for (let i = 0; i < 1600; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    const rx = 3 + textureRandom() * 7;
    const ry = 2 + textureRandom() * 4;
    const ang = textureRandom() * Math.PI * 2;
    const tone = textureRandom();
    ctx.fillStyle =
      tone < 0.28
        ? 'rgba(42, 68, 34, 0.55)'
        : tone < 0.66
          ? 'rgba(132, 168, 108, 0.58)'
          : 'rgba(196, 224, 152, 0.55)';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return canvas;
}

function createStuccoWallCanvas(): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#e5e2dc';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural panel seams & rain-streaked weathering
  ctx.strokeStyle = 'rgba(110, 108, 104, 0.16)';
  ctx.lineWidth = 1.5;
  for (let y = 0; y < size; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 0; x < size; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  for (let i = 0; i < 320; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    ctx.fillStyle = textureRandom() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(120,116,108,0.12)';
    ctx.beginPath();
    ctx.arc(x, y, 8 + textureRandom() * 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine plaster trowel stipple
  for (let i = 0; i < 7000; i++) {
    ctx.fillStyle = textureRandom() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(90,88,82,0.18)';
    ctx.fillRect(textureRandom() * size, textureRandom() * size, 2, 2);
  }

  return canvas;
}

function createCorrugatedMetalCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cfd5dc';
  ctx.fillRect(0, 0, size, size);

  // Vertical ribbed architectural metal cladding (warehouses, IKEA, Costco, garages)
  for (let x = 0; x < size; x++) {
    const wave = Math.sin((x / 16) * Math.PI * 2);
    const v = Math.round(202 + wave * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, 0, 1, size);
  }

  // Horizontal bolt seams & subtle weather streaks
  ctx.fillStyle = 'rgba(55, 65, 81, 0.25)';
  ctx.fillRect(0, 126, size, 3);
  for (let x = 8; x < size; x += 32) {
    ctx.fillStyle = 'rgba(40, 48, 58, 0.42)';
    ctx.fillRect(x, 122, 3, 3);
    ctx.fillRect(x, 130, 3, 3);
  }
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = textureRandom() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(40,48,58,0.1)';
    ctx.fillRect(textureRandom() * size, textureRandom() * size, 1, 6 + textureRandom() * 16);
  }

  return canvas;
}

function createAnimalHideCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dcd7ce';
  ctx.fillRect(0, 0, size, size);

  // Organic mottled fur/hide shading + fine directional hair strokes
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = textureRandom() > 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(92,82,70,0.16)';
    ctx.beginPath();
    ctx.arc(textureRandom() * size, textureRandom() * size, 6 + textureRandom() * 20, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 4500; i++) {
    const x = textureRandom() * size;
    const y = textureRandom() * size;
    ctx.strokeStyle = textureRandom() > 0.48 ? 'rgba(252,248,242,0.28)' : 'rgba(72,62,52,0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 3 + textureRandom() * 4, y + (textureRandom() - 0.5) * 2);
    ctx.stroke();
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


/**
 * Material-specific microstructure pass. The old surfaces relied on broad,
 * low-frequency blotches; this adds layered grain, pores, edge wear and
 * directional marks before normal maps are derived from the height signal.
 * Seeded output keeps the same world/material stable between launches.
 */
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

function applySurfaceMicrodetail(canvas: HTMLCanvasElement, seed: number, family: 'masonry' | 'concrete' | 'metal' | 'road' | 'stone' | 'organic' | 'sand'): void {
  const size = canvas.width;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  let state = seed >>> 0;
  const rnd = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pixels = ctx.getImageData(0, 0, size, size);
  const data = pixels.data;
  const hashGrid = (x: number, y: number): number => {
    let h = Math.imul(x + seed * 17, 374761393) ^ Math.imul(y - seed * 31, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const tileNoise = (x: number, y: number, cell: number): number => {
    const cells = Math.max(1, Math.ceil(size / cell));
    const gx = x / cell, gy = y / cell;
    const ix = Math.floor(gx), iy = Math.floor(gy);
    const fx0 = gx - ix, fy0 = gy - iy;
    const fx = fx0 * fx0 * (3 - 2 * fx0), fy = fy0 * fy0 * (3 - 2 * fy0);
    const a = hashGrid(((ix % cells) + cells) % cells, ((iy % cells) + cells) % cells);
    const b = hashGrid(((ix + 1) % cells + cells) % cells, ((iy % cells) + cells) % cells);
    const c = hashGrid(((ix % cells) + cells) % cells, ((iy + 1) % cells + cells) % cells);
    const d = hashGrid(((ix + 1) % cells + cells) % cells, ((iy + 1) % cells + cells) % cells);
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, fx), THREE.MathUtils.lerp(c, d, fx), fy);
  };
  // Tileable multi-scale variation creates broad natural mottling beneath fine grain.
  for (let y = 0; y < size; y++) {
    const band = Math.sin(y * (family === 'metal' ? 0.19 : 0.071) + seed) * (family === 'metal' ? 4.2 : 1.8);
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n = (rnd() - 0.5) * (family === 'organic' ? 14 : family === 'sand' ? 11 : 13);
      const broad = (tileNoise(x, y, 128) - 0.5) * (family === 'metal' ? 2.2 : 10.5);
      const medium = (tileNoise(x, y, 32) - 0.5) * (family === 'metal' ? 1.5 : 5.2);
      const fine = (tileNoise(x, y, 8) - 0.5) * 2.0;
      const coarse = Math.sin(x * 0.037 + seed * 0.13) * Math.cos(y * 0.029 - seed * 0.07) * 1.8;
      const v = n + broad + medium + fine + coarse + band;
      data[i] = Math.max(0, Math.min(255, data[i] + v));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + v * 0.92));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + v * 0.82));
    }
  }
  ctx.putImageData(pixels, 0, 0);
  // Pores, mineral flecks and scratches are deliberately material-specific.
  const count = family === 'road' ? 5200 : family === 'concrete' ? 3900 : family === 'masonry' ? 2600 : 1800;
  for (let i = 0; i < count; i++) {
    const x = rnd() * size, y = rnd() * size;
    if (family === 'metal') {
      const alpha = 0.035 + rnd() * 0.09;
      ctx.strokeStyle = rnd() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(18,25,34,${alpha})`;
      ctx.lineWidth = 0.35 + rnd() * 1.15;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 5 + rnd() * 46, y + (rnd() - 0.5) * 0.8); ctx.stroke();
    } else {
      const r = family === 'stone' || family === 'concrete' ? 0.5 + rnd() * 2.2 : 0.45 + rnd() * 1.3;
      const bright = rnd() > 0.52;
      ctx.fillStyle = bright ? `rgba(245,238,222,${0.035 + rnd() * 0.13})` : `rgba(15,18,22,${0.035 + rnd() * 0.14})`;
      ctx.fillRect(x, y, r, r);
    }
  }
  if (family === 'masonry' || family === 'stone' || family === 'concrete') {
    // Fine hairline fissures and chipped aggregate, never a repeated checker pattern.
    for (let i = 0; i < 34; i++) {
      let x = rnd() * size, y = rnd() * size;
      ctx.strokeStyle = family === 'masonry' ? 'rgba(38,24,20,0.22)' : 'rgba(35,38,42,0.19)';
      ctx.lineWidth = 0.45 + rnd() * 0.7;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) { x += (rnd() - 0.5) * 13; y += 3 + rnd() * 12; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  if (family === 'organic') {
    // Broken leaf-like flecks and irregular fibers.
    for (let i = 0; i < 900; i++) {
      const x = rnd() * size, y = rnd() * size;
      ctx.strokeStyle = rnd() > 0.5 ? 'rgba(205,220,155,0.18)' : 'rgba(22,48,24,0.2)';
      ctx.lineWidth = 0.5 + rnd() * 1.1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 5, y - 1 - rnd() * 7); ctx.stroke();
    }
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

export function createProceduralTextureBundle(
  maxAnisotropy: number
): ProceduralTextureBundle {
  const grassCanvas = withSeededRandom(101, createGrassCanvas);
  // Authored surface finish pass: each material gets a distinct microstructure.
  applySurfaceMicrodetail(grassCanvas, 101, 'organic');

  const concreteCanvas = withSeededRandom(505, createConcreteCanvas);
  applySurfaceMicrodetail(concreteCanvas, 202, 'concrete');
  const asphaltCanvas = withSeededRandom(808, createAsphaltCanvas);
  applySurfaceMicrodetail(asphaltCanvas, 303, 'road');
  const sandCanvas = withSeededRandom(1001, createDesertSandCanvas);
  applySurfaceMicrodetail(sandCanvas, 404, 'sand');
  const mountainRockCanvas = withSeededRandom(1405, createMountainRockCanvas);
  applySurfaceMicrodetail(mountainRockCanvas, 505, 'stone');
  const grass = finalizeTexture(grassCanvas, 24, 24, maxAnisotropy);
  const dirtCanvas = withSeededRandom(202, createDirtCanvas);
  applySurfaceMicrodetail(dirtCanvas, 1203, 'organic');
  const dirt = finalizeTexture(dirtCanvas, 18, 18, maxAnisotropy);
  const hayCanvas = withSeededRandom(303, createHayCanvas);
  applySurfaceMicrodetail(hayCanvas, 1204, 'organic');
  const hay = finalizeTexture(hayCanvas, 3, 3, maxAnisotropy);
  const brickCanvas = withSeededRandom(404, createBrickCanvas);
  applySurfaceMicrodetail(brickCanvas, 606, 'masonry');
  const brick = finalizeTexture(brickCanvas, 4, 4, maxAnisotropy);
  const concrete = finalizeTexture(concreteCanvas, 6, 6, maxAnisotropy);
  const alleyCanvas = withSeededRandom(606, createAlleyCobbleCanvas);
  applySurfaceMicrodetail(alleyCanvas, 1205, 'stone');
  const alleyCobble = finalizeTexture(alleyCanvas, 4, 18, maxAnisotropy);
  const metalCanvas = withSeededRandom(707, createBrushedMetalCanvas);
  applySurfaceMicrodetail(metalCanvas, 1206, 'metal');
  const metal = finalizeTexture(metalCanvas, 4, 8, maxAnisotropy);
  const asphalt = finalizeTexture(asphaltCanvas, 1, 28, maxAnisotropy);
  const sandstoneCanvas = withSeededRandom(909, createSandstoneCanvas);
  applySurfaceMicrodetail(sandstoneCanvas, 707, 'stone');
  const sandstone = finalizeTexture(sandstoneCanvas, 14, 14, maxAnisotropy);
  const sand = finalizeTexture(sandCanvas, 36, 36, maxAnisotropy);
  const woodCanvas = withSeededRandom(1102, createWoodFloorCanvas);
  applySurfaceMicrodetail(woodCanvas, 1207, 'organic');
  const woodFloor = finalizeTexture(woodCanvas, 6, 6, maxAnisotropy);
  const carpetCanvas = withSeededRandom(1203, createOfficeCarpetCanvas);
  applySurfaceMicrodetail(carpetCanvas, 1208, 'organic');
  const officeCarpet = finalizeTexture(carpetCanvas, 10, 10, maxAnisotropy);
  const tileCanvas = withSeededRandom(1304, createTileFloorCanvas);
  applySurfaceMicrodetail(tileCanvas, 1209, 'stone');
  const tileFloor = finalizeTexture(tileCanvas, 8, 8, maxAnisotropy);
  const grimeDecal = finalizeTexture(withSeededRandom(2314, createGrimeDecalCanvas), 1, 1, maxAnisotropy, true);
  const mountainRock = finalizeTexture(mountainRockCanvas, 10, 10, maxAnisotropy);
  const grassNormal = createNormalTexture(grassCanvas, 24, 24, maxAnisotropy, 3.2);
  const dirtNormal = createNormalTexture(dirtCanvas, 18, 18, maxAnisotropy, 3.4);
  const hayNormal = createNormalTexture(hayCanvas, 3, 3, maxAnisotropy, 2.6);
  const alleyCobbleNormal = createNormalTexture(alleyCanvas, 4, 18, maxAnisotropy, 5.0);
  const metalNormal = createNormalTexture(metalCanvas, 4, 8, maxAnisotropy, 2.8);
  const woodFloorNormal = createNormalTexture(woodCanvas, 6, 6, maxAnisotropy, 3.2);
  const officeCarpetNormal = createNormalTexture(carpetCanvas, 10, 10, maxAnisotropy, 1.8);
  const tileFloorNormal = createNormalTexture(tileCanvas, 8, 8, maxAnisotropy, 3.4);
  const concreteNormal = createNormalTexture(concreteCanvas, 6, 6, maxAnisotropy, 4.0);
  const asphaltNormal = createNormalTexture(asphaltCanvas, 1, 28, maxAnisotropy, 5.0);
  const sandNormal = createNormalTexture(sandCanvas, 36, 36, maxAnisotropy, 3.6);
  const mountainRockNormal = createNormalTexture(mountainRockCanvas, 10, 10, maxAnisotropy, 5.2);
  const brickNormal = createNormalTexture(brickCanvas, 4, 4, maxAnisotropy, 3.8);
  const sandstoneNormal = createNormalTexture(sandstoneCanvas, 14, 14, maxAnisotropy, 3.4);

  const stuccoCanvas = withSeededRandom(1809, createStuccoWallCanvas);
  applySurfaceMicrodetail(stuccoCanvas, 808, 'concrete');
  const stuccoWall = finalizeTexture(stuccoCanvas, 3, 3, maxAnisotropy);
  const stuccoWallNormal = createNormalTexture(stuccoCanvas, 3, 3, maxAnisotropy, 4.2);

  const planetRegolithCanvas = withSeededRandom(1506, createPlanetRegolithCanvas);
  applySurfaceMicrodetail(planetRegolithCanvas, 1301, 'stone');
  const planetRegolith = finalizeTexture(planetRegolithCanvas, 16, 16, maxAnisotropy);
  const planetRegolithNormal = createNormalTexture(planetRegolithCanvas, 16, 16, maxAnisotropy, 4.8);

  const barkCanvas = withSeededRandom(1607, createBarkCanvas);
  applySurfaceMicrodetail(barkCanvas, 909, 'organic');
  const foliageCanvas = withSeededRandom(1708, createFoliageCanvas);
  applySurfaceMicrodetail(foliageCanvas, 1001, 'organic');
  const corrugatedMetalCanvas = withSeededRandom(1910, createCorrugatedMetalCanvas);
  applySurfaceMicrodetail(corrugatedMetalCanvas, 1102, 'metal');
  const bark = finalizeTexture(barkCanvas, 2, 3, maxAnisotropy);
  const foliage = finalizeTexture(foliageCanvas, 2, 2, maxAnisotropy);
  const corrugatedMetal = finalizeTexture(corrugatedMetalCanvas, 4, 2, maxAnisotropy);
  const barkNormal = createNormalTexture(barkCanvas, 2, 3, maxAnisotropy, 4.8);
  const foliageNormal = createNormalTexture(foliageCanvas, 2, 2, maxAnisotropy, 2.4);
  const corrugatedMetalNormal = createNormalTexture(corrugatedMetalCanvas, 4, 2, maxAnisotropy, 4.2);

  const animalHideCanvas = withSeededRandom(2011, createAnimalHideCanvas);
  applySurfaceMicrodetail(animalHideCanvas, 1401, 'organic');
  const animalHide = finalizeTexture(animalHideCanvas, 2, 2, maxAnisotropy);
  const animalHideNormal = createNormalTexture(animalHideCanvas, 2, 2, maxAnisotropy, 2.2);
  const bloodSplatter = finalizeTexture(withSeededRandom(2112, createBloodSplatterCanvas), 1, 1, maxAnisotropy, true);
  const scorchDecal = finalizeTexture(withSeededRandom(2213, createScorchDecalCanvas), 1, 1, maxAnisotropy, true);
  const fireballVolumetric = createEffectTexture('fire');
  const sparkEmber = createEffectTexture('spark');
  const smokeVolumetric = createEffectTexture('smoke');
  const shockwaveBlast = createEffectTexture('shockwave');
  const accretionDisk = createEffectTexture('accretion');

  const normalPairs: Array<[THREE.Texture, THREE.Texture]> = [
    [grass, grassNormal], [dirt, dirtNormal], [hay, hayNormal], [brick, brickNormal],
    [concrete, concreteNormal], [alleyCobble, alleyCobbleNormal], [metal, metalNormal],
    [asphalt, asphaltNormal], [sandstone, sandstoneNormal], [sand, sandNormal],
    [woodFloor, woodFloorNormal], [officeCarpet, officeCarpetNormal], [tileFloor, tileFloorNormal],
    [mountainRock, mountainRockNormal], [planetRegolith, planetRegolithNormal],
    [bark, barkNormal], [foliage, foliageNormal], [stuccoWall, stuccoWallNormal],
    [corrugatedMetal, corrugatedMetalNormal], [animalHide, animalHideNormal],
  ];
  for (const [albedo, normal] of normalPairs) proceduralNormalMaps.set(albedo, normal);

  return {
    grass,
    dirt,
    hay,
    brick,
    concrete,
    alleyCobble,
    metal,
    asphalt,
    sandstone,
    sand,
    woodFloor,
    officeCarpet,
    tileFloor,
    grimeDecal,
    mountainRock,
    planetRegolith,
    bark,
    foliage,
    stuccoWall,
    corrugatedMetal,
    animalHide,
    bloodSplatter,
    scorchDecal,
    fireballVolumetric,
    sparkEmber,
    smokeVolumetric,
    shockwaveBlast,
    accretionDisk,
    grassNormal,
    dirtNormal,
    hayNormal,
    alleyCobbleNormal,
    metalNormal,
    woodFloorNormal,
    officeCarpetNormal,
    tileFloorNormal,
    planetRegolithNormal,
    animalHideNormal,
    brickNormal,
    sandstoneNormal,
    stuccoWallNormal,
    concreteNormal,
    asphaltNormal,
    sandNormal,
    mountainRockNormal,
    barkNormal,
    foliageNormal,
    corrugatedMetalNormal,
    dispose: () => {
      grass.dispose();
      dirt.dispose();
      hay.dispose();
      brick.dispose();
      concrete.dispose();
      alleyCobble.dispose();
      metal.dispose();
      asphalt.dispose();
      sandstone.dispose();
      sand.dispose();
      woodFloor.dispose();
      officeCarpet.dispose();
      tileFloor.dispose();
      grimeDecal.dispose();
      mountainRock.dispose();
      planetRegolith.dispose();
      bark.dispose();
      foliage.dispose();
      stuccoWall.dispose();
      corrugatedMetal.dispose();
      animalHide.dispose();
      bloodSplatter.dispose();
      scorchDecal.dispose();
      fireballVolumetric.dispose();
      sparkEmber.dispose();
      smokeVolumetric.dispose();
      shockwaveBlast.dispose();
      accretionDisk.dispose();
      grassNormal.dispose();
      dirtNormal.dispose();
      hayNormal.dispose();
      alleyCobbleNormal.dispose();
      metalNormal.dispose();
      woodFloorNormal.dispose();
      officeCarpetNormal.dispose();
      tileFloorNormal.dispose();
      planetRegolithNormal.dispose();
      animalHideNormal.dispose();
      brickNormal.dispose();
      sandstoneNormal.dispose();
      stuccoWallNormal.dispose();
      concreteNormal.dispose();
      asphaltNormal.dispose();
      sandNormal.dispose();
      mountainRockNormal.dispose();
      barkNormal.dispose();
      foliageNormal.dispose();
      corrugatedMetalNormal.dispose();
    },
  };
}

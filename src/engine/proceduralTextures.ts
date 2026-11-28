import * as THREE from 'three';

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
  dispose: () => void;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  clamp = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (!clamp) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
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
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 8 + Math.random() * 34;
    const shade = Math.random();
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
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 3 + Math.random() * 8;
    const angle = (Math.random() - 0.5) * 1.05;
    const g = 88 + Math.floor(Math.random() * 72);
    const r = 38 + Math.floor(Math.random() * 44);
    const b = 22 + Math.floor(Math.random() * 26);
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
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 10 + Math.random() * 38;
    const dark = Math.random() > 0.45;
    ctx.fillStyle = dark ? 'rgba(46, 33, 21, 0.28)' : 'rgba(126, 98, 68, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pebbles, grit, and dry root specks
  for (let i = 0; i < 6200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const sz = 1 + Math.random() * 3;
    const v = Math.random();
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
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 12 + Math.random() * 26;
    const angle = (Math.random() - 0.5) * 0.85;
    const lum = Math.random();
    ctx.strokeStyle =
      lum < 0.3
        ? 'rgba(128, 92, 32, 0.72)'
        : lum < 0.7
          ? 'rgba(218, 178, 78, 0.75)'
          : 'rgba(244, 218, 128, 0.78)';
    ctx.lineWidth = 1.2 + Math.random() * 1.4;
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
      const shade = (Math.random() - 0.5) * 34;
      const r = Math.min(190, Math.max(90, 146 + shade));
      const g = Math.min(110, Math.max(48, 76 + shade * 0.5));
      const b = Math.min(90, Math.max(38, 60 + shade * 0.4));
      ctx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
      ctx.fillRect(x + offset + 2, y + 2, brickW - 4, brickH - 4);
    }
  }

  // Weathering rain streaks & soot near top/bottom edges
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * size;
    const h = 40 + Math.random() * 160;
    const grad = ctx.createLinearGradient(x, 0, x, h);
    grad.addColorStop(0, 'rgba(22, 18, 16, 0.24)');
    grad.addColorStop(1, 'rgba(22, 18, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, Math.random() * size * 0.6, 4 + Math.random() * 10, h);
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
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 12 + Math.random() * 44;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(62, 68, 76, 0.14)' : 'rgba(210, 215, 222, 0.12)';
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
    const v = 90 + Math.floor(Math.random() * 75);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.35)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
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
      const v = 54 + Math.floor(Math.random() * 26);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      ctx.fillRect(x + shift + 2, y + 2, 44, 28);
    }
  }

  // Oil stains & damp dirt gutter streaks
  for (let i = 0; i < 32; i++) {
    const gx = Math.random() * size;
    const gy = Math.random() * size;
    const r = 18 + Math.random() * 52;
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
    const a = Math.random() * Math.PI * 2;
    const rad = Math.random() * 98;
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
    const y = Math.random() * size;
    const alpha = 0.035 + Math.random() * 0.07;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(28,36,48,${alpha})`;
    ctx.fillRect(0, y, size, 1 + Math.random() * 1.5);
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
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 26 + Math.floor(Math.random() * 34);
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
    let cx = 60 + Math.random() * (size - 120);
    let cy = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (Math.random() - 0.5) * 34;
      cy += (Math.random() - 0.5) * 44;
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
      const shade = (Math.random() - 0.5) * 26;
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
      Math.random() > 0.5 ? 'rgba(255, 244, 218, 0.14)' : 'rgba(96, 68, 36, 0.15)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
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
      Math.random() > 0.5 ? 'rgba(255, 240, 200, 0.16)' : 'rgba(130, 92, 48, 0.14)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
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
      const tone = (Math.random() - 0.5) * 24;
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
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.12)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 1);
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
      const tone = (Math.random() - 0.5) * 10;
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
    let vx = Math.random() * size;
    let vy = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (Math.random() - 0.3) * 28;
      vy += (Math.random() - 0.5) * 18;
      ctx.lineTo(vx, vy);
    }
    ctx.stroke();
  }
  return canvas;
}

export function createProceduralTextureBundle(
  maxAnisotropy: number
): ProceduralTextureBundle {
  const grass = finalizeTexture(createGrassCanvas(), 24, 24, maxAnisotropy);
  const dirt = finalizeTexture(createDirtCanvas(), 18, 18, maxAnisotropy);
  const hay = finalizeTexture(createHayCanvas(), 3, 3, maxAnisotropy);
  const brick = finalizeTexture(createBrickCanvas(), 4, 4, maxAnisotropy);
  const concrete = finalizeTexture(createConcreteCanvas(), 6, 6, maxAnisotropy);
  const alleyCobble = finalizeTexture(createAlleyCobbleCanvas(), 4, 18, maxAnisotropy);
  const metal = finalizeTexture(createBrushedMetalCanvas(), 4, 8, maxAnisotropy);
  const asphalt = finalizeTexture(createAsphaltCanvas(), 1, 28, maxAnisotropy);
  const sandstone = finalizeTexture(createSandstoneCanvas(), 14, 14, maxAnisotropy);
  const sand = finalizeTexture(createDesertSandCanvas(), 36, 36, maxAnisotropy);
  const woodFloor = finalizeTexture(createWoodFloorCanvas(), 6, 6, maxAnisotropy);
  const officeCarpet = finalizeTexture(createOfficeCarpetCanvas(), 10, 10, maxAnisotropy);
  const tileFloor = finalizeTexture(createTileFloorCanvas(), 8, 8, maxAnisotropy);
  const grimeDecal = finalizeTexture(createGrimeDecalCanvas(), 1, 1, maxAnisotropy, true);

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
    },
  };
}

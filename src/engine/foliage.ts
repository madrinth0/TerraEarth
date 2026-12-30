import * as THREE from 'three';
import type { UrbanShaderUniforms } from './urbanShader';

/** Cells of the leaf atlas, three across and two down, as (u, v) offsets. */
const SPRAY = { broadleaf: [0, 0.5], conifer: [1 / 3, 0.5], fern: [0, 0], strand: [1 / 3, 0], palm: [2 / 3, 0.5], twig: [2 / 3, 0] } as const;
type SprayKind = keyof typeof SPRAY;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let atlas: THREE.CanvasTexture | null = null;

/** Leaf sprays with coverage in alpha. Near-neutral greens so instance colours can tint them. */
function leafAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const half = 512, width = half * 3, height = half * 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry(77);
  const tone = (light: number) => `rgb(${Math.round(150 * light)},${Math.round(182 * light)},${Math.round(112 * light)})`;
  const leaf = (x: number, y: number, length: number, width: number, angle: number, light: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = tone(light);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(length * 0.45, -width, length, 0);
    ctx.quadraticCurveTo(length * 0.45, width, 0, 0);
    ctx.fill();
    // One half of the blade catches more light than the other.
    ctx.fillStyle = tone(light * 0.8);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(length * 0.45, width, length, 0);
    ctx.fill();
    ctx.strokeStyle = tone(light * 1.22);
    ctx.lineWidth = Math.max(1, width * 0.16);
    ctx.beginPath();
    ctx.moveTo(length * 0.05, 0);
    ctx.lineTo(length * 0.9, 0);
    ctx.stroke();
    ctx.restore();
  };
  const twig = (x0: number, y0: number, x1: number, y1: number, width: number) => {
    ctx.strokeStyle = 'rgb(96,84,62)';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const clipped = (qx: number, qy: number, draw: () => void) => {
    ctx.save();
    ctx.translate(qx * half, qy * half);
    ctx.beginPath();
    ctx.rect(6, 6, half - 12, half - 12);
    ctx.clip();
    draw();
    ctx.restore();
  };

  /** A branchlet that forks on its way, leaves on both sides. */
  const branchlet = (x: number, y: number, angle: number, length: number, leafSize: number, light: number, forks: number) => {
    const steps = Math.max(4, Math.round(length / (leafSize * 0.42)));
    let px = x, py = y, bend = angle;
    const leaves: Array<() => void> = [];
    for (let i = 0; i < steps; i++) {
      bend += (rand() - 0.5) * 0.22;
      const nx = px + (Math.cos(bend) * length) / steps, ny = py + (Math.sin(bend) * length) / steps, share = i / steps;
      twig(px, py, nx, ny, 1.2 + 4 * (1 - share) * (length / half));
      if (forks && i % 2 === 1 && share < 0.75) for (const side of [-1, 1]) branchlet(nx, ny, bend + side * (0.55 + rand() * 0.35), length * (0.5 - share * 0.2) * (0.8 + rand() * 0.4), leafSize, light - 0.08, forks - 1);
      const own = light + (rand() - 0.5) * 0.3, at = bend;
      for (const side of [-1, 1]) leaves.push(() => leaf(nx, ny, leafSize * (0.75 + rand() * 0.5), leafSize * 0.3, at + side * (0.6 + rand() * 0.6), own));
      px = nx;
      py = ny;
    }
    leaves.forEach((draw) => draw());
    leaf(px, py, leafSize, leafSize * 0.28, bend, light + 0.15);
  };
  // Broadleaf cluster seen from outside the crown, painted back to front so upper leaves catch the light.
  clipped(0, 0, () => {
    const c = half / 2;
    // Twigs start all over and lean one way, so that no card reads as a rosette.
    for (let i = 0; i < 34; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * half * 0.3, x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
      const lean = Math.atan2(y - c - half * 0.22, x - c) + (rand() - 0.5) * 1.3;
      branchlet(x, y, lean, Math.min(half * 0.24, half * 0.46 - r) * (0.8 + rand() * 0.4), 34, 0.5 + (i / 34) * 0.5, i % 3 ? 0 : 1);
    }
  });
  // The same twigs from the side, stem at the bottom.
  clipped(2, 1, () => {
    for (let i = 0; i < 5; i++) branchlet(half / 2, half - 6, -Math.PI / 2 + (i - 2) * 0.3 + (rand() - 0.5) * 0.15, half * (0.86 - Math.abs(i - 2) * 0.1), 38, 0.62 + (i % 3) * 0.14, 1);
  });
  // Palm frond: a rib along +x, long leaflets swept towards the tip.
  clipped(2, 0, () => {
    const mid = half / 2;
    for (let i = 0; i < 74; i++) {
      const s = i / 74, x = 26 + s * (half - 70), reach = half * 0.47 * Math.pow(Math.sin(Math.PI * (0.1 + s * 0.86)), 0.55);
      for (const side of [-1, 1]) leaf(x, mid, reach * (0.86 + rand() * 0.2), 5.4, side * (1.12 - s * 0.72 + (rand() - 0.5) * 0.12), 0.62 + rand() * 0.42);
    }
    ctx.strokeStyle = 'rgb(168,166,104)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(4, mid);
    ctx.lineTo(half - 40, mid);
    ctx.stroke();
  });
  // Conifer bough: a spine along +x with needles swept forward.
  clipped(1, 0, () => {
    const bough = (x: number, y: number, angle: number, length: number, scale: number, depth: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      twig(0, 0, length, 0, 4 * scale);
      const needles = Math.round(length / 3.2);
      for (let i = 0; i < needles; i++) {
        const t = i / needles;
        const reach = (30 * scale) * (1 - t * 0.55);
        for (const side of [-1, 1]) leaf(t * length, 0, reach * (0.8 + rand() * 0.4), 2.6, side * (0.75 + rand() * 0.35), 0.45 + depth * 0.4 + rand() * 0.3);
      }
      ctx.restore();
    };
    for (let i = 0; i < 11; i++) {
      const t = i / 11;
      for (const side of [-1, 1]) bough(20 + t * half * 0.8, half / 2, side * (0.95 - t * 0.35), half * 0.42 * (1 - t * 0.75), 0.9, 0.5);
    }
    bough(10, half / 2, 0, half * 0.94, 1.2, 1);
  });
  // Fern frond rising from the bottom centre.
  clipped(0, 1, () => {
    for (let f = -3; f <= 3; f++) {
      ctx.save();
      ctx.translate(half / 2 + f * 5, half - 8);
      ctx.rotate(-Math.PI / 2 + f * 0.27);
      const length = half * (0.94 - Math.abs(f) * 0.07);
      twig(0, 0, length, 0, 4);
      for (let i = 2; i < 30; i++) {
        const t = i / 30;
        for (const side of [-1, 1]) leaf(t * length, 0, 78 * Math.sin(Math.PI * (0.12 + t * 0.86)) * 0.8, 6.5, side * 1.1, 0.62 + rand() * 0.42);
      }
      ctx.restore();
    }
  });
  // Hanging willow strands.
  clipped(1, 1, () => {
    for (let i = 0; i < 17; i++) {
      const x = 26 + (i / 16) * (half - 52);
      const length = half * (0.62 + rand() * 0.34);
      twig(x, 4, x, length, 2);
      for (let y = 8; y < length; y += 9) for (const side of [-1, 1]) leaf(x, y, 25 + rand() * 12, 4.4, Math.PI / 2 - side * (0.4 + rand() * 0.3), 0.6 + rand() * 0.45);
    }
  });

  // Bleed colour under transparent texels so mipmaps do not pick up dark fringes.
  const image = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] < 8) {
      image.data[i] = 104;
      image.data[i + 1] = 126;
      image.data[i + 2] = 78;
      image.data[i + 3] = 1;
    }
  }
  const pixels = new Uint8Array(image.data.buffer.slice(0));
  // Uploaded as raw data: canvases premultiply and would discard the bled colour.
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat) as unknown as THREE.CanvasTexture;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = true;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  atlas = texture;
  return texture;
}

/** Collects leaf cards whose normals follow the crown rather than the card. */
class CardWriter {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly leaf: number[] = [];
  private readonly index: number[] = [];

  card(center: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, kind: SprayKind, shade: number): void {
    this.sheet(kind, 1, 1, (u, v, p) => p.copy(center).addScaledVector(right, u * 2 - 1).addScaledVector(up, v * 2 - 1), (_, n) => n.copy(normal), () => shade);
  }

  /** A bent leaf card: `across` by `along` faces over one cell of the atlas. */
  sheet(kind: SprayKind, across: number, along: number, place: (u: number, v: number, p: THREE.Vector3) => void, facing: (p: THREE.Vector3, n: THREE.Vector3) => void, shade: (p: THREE.Vector3) => number): void {
    const base = this.position.length / 3, [u0, v0] = SPRAY[kind], p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) {
      place(i / across, j / along, p);
      facing(p, n);
      this.position.push(p.x, p.y, p.z);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(u0 + i / across / 3, v0 + j / along / 2);
      this.leaf.push(shade(p));
    }
    for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) {
      const a = base + j * (across + 1) + i, b = a + across + 1;
      this.index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('aLeaf', new THREE.Float32BufferAttribute(this.leaf, 1));
    geometry.setIndex(this.index);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

export type CrownLobe = readonly [x: number, y: number, z: number, rx: number, ry: number, rz: number];

function crown(lobes: ReadonlyArray<CrownLobe>, perLobe: number, size: number, seed: number, fold = false): THREE.BufferGeometry {
  const kind = 'broadleaf';
  const rand = mulberry(seed);
  const writer = new CardWriter();
  const heart = new THREE.Vector3();
  let low = Infinity, high = -Infinity;
  for (const [x, y, z, , ry] of lobes) {
    heart.add(new THREE.Vector3(x, y, z));
    low = Math.min(low, y - ry);
    high = Math.max(high, y + ry);
  }
  heart.divideScalar(lobes.length);
  for (const [x, y, z, rx, ry, rz] of lobes) {
    const middle = new THREE.Vector3(x, y, z);
    for (let i = 0; i < perLobe; i++) {
      const cosine = 1 - 2 * ((i + 0.5) / perLobe);
      const sine = Math.sqrt(1 - cosine * cosine);
      const angle = i * 2.39996 + rand() * 0.8;
      const direction = new THREE.Vector3(Math.cos(angle) * sine, cosine, Math.sin(angle) * sine);
      // Some twigs stick out of the mass, which breaks up its outline.
      const side = fold && i % 3 === 0, depth = side ? 0.9 + rand() * 0.22 : 0.6 + rand() * 0.38;
      const center = new THREE.Vector3(x + direction.x * rx * depth, y + direction.y * ry * depth, z + direction.z * rz * depth);
      const loose = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
      const scale = size * (side ? 0.7 + rand() * 0.35 : 0.8 + rand() * 0.45);
      let facing: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3;
      if (side) {
        up = direction.clone().addScaledVector(loose, 1.1).add(new THREE.Vector3(0, 0.3, 0)).normalize();
        right = new THREE.Vector3(up.z, 0.0001, -up.x).normalize().applyAxisAngle(up, rand() * 6.28);
        facing = new THREE.Vector3().crossVectors(right, up);
      } else {
        facing = direction.clone().addScaledVector(loose, 1.4).normalize();
        right = new THREE.Vector3(facing.z, 0.0001, -facing.x).normalize().applyAxisAngle(facing, rand() * 6.28);
        up = new THREE.Vector3().crossVectors(facing, right);
      }
      // Lit as one rounded mass of leaves, each lobe standing out a little from the whole.
      const normal = (p: THREE.Vector3, n: THREE.Vector3) => n.copy(p).sub(heart).normalize().multiplyScalar(0.55).add(new THREE.Vector3().copy(p).sub(middle).normalize().multiplyScalar(0.6)).add(new THREE.Vector3(0, 0.22, 0)).normalize();
      const shade = (p: THREE.Vector3) => {
        const out = Math.hypot((p.x - x) / rx, (p.y - y) / ry, (p.z - z) / rz);
        return THREE.MathUtils.clamp(0.3 + 0.36 * ((p.y - low) / (high - low)) + 0.42 * THREE.MathUtils.clamp(out - 0.3, 0, 0.9), 0.25, 1);
      };
      writer.sheet(side ? 'twig' : kind, fold ? 2 : 1, 1, (u, v, p) => {
        const s = u * 2 - 1;
        p.copy(center).addScaledVector(right, s * scale).addScaledVector(up, (v * 2 - 1) * scale).addScaledVector(facing, -Math.abs(s) * scale * 0.42 * (fold ? 1 : 0));
      }, normal, shade);
    }
  }
  return writer.build();
}

function withLod(near: THREE.BufferGeometry, far: THREE.BufferGeometry): THREE.BufferGeometry {
  near.userData.lod = far;
  return near;
}

export function createBroadCrown(lobes: ReadonlyArray<CrownLobe>, size: number, seed: number, density = 24): THREE.BufferGeometry {
  return withLod(crown(lobes, density, size, seed, true), crown(lobes, Math.max(4, Math.round(density * 0.36)), size * 1.5, seed + 1));
}

/** Whorls of boughs around a leader: each hangs from the trunk like a roof, lifts again at its tip and sheds its load of needles to both sides. */
export function createConiferCrown(baseY: number, height: number, radius: number, seed: number): THREE.BufferGeometry {
  const build = (tiers: number, boughs: number, widen: number, near: boolean) => {
    const rand = mulberry(seed);
    const writer = new CardWriter();
    for (let t = 0; t < tiers; t++) {
      // Tiers close up towards the top so the tapering boughs still overlap.
      const f = 1 - Math.pow(1 - t / (tiers - 0.4), 1.12);
      const reach = radius * Math.pow(1 - f, 0.82) + 0.45;
      const count = Math.max(4, Math.round(boughs * (1 - f * 0.5)));
      for (let b = 0; b < count; b++) {
        const angle = (b / count) * Math.PI * 2 + t * 1.1 + (rand() - 0.5) * 0.5;
        const length = reach * (0.78 + rand() * 0.34), y = baseY + height * f + (rand() - 0.5) * (height / tiers) * 1.5;
        // Young boughs at the top point up, old ones at the foot hang.
        const droop = 0.62 - f * 1.05 + (rand() - 0.5) * 0.12, half = length * 0.36 * widen, roll = (rand() - 0.5) * 0.35;
        const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x);
        writer.sheet('conifer', near ? 3 : 1, 2, (u, v, p) => {
          const s = v * 2 - 1;
          p.copy(out).multiplyScalar(u * length).addScaledVector(side, s * half);
          p.y = y - droop * length * (u * 1.25 - u * u * 0.55) - Math.abs(s) * half * (near ? 0.95 : 1.15) + s * roll * half;
        }, (p, n) => n.set(p.x, 0, p.z).normalize().setY(0.8).normalize(),
        // Dark next to the trunk and under the skirts, fresh at the tips.
        (p) => THREE.MathUtils.clamp(0.22 + 0.5 * (Math.hypot(p.x, p.z) / reach) + 0.26 * f, 0.2, 1));
      }
    }
    for (const side of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]) {
      writer.card(new THREE.Vector3(0, baseY + height * 0.98, 0), new THREE.Vector3(0, height * 0.09, 0), side.multiplyScalar(radius * 0.13), new THREE.Vector3(0, 1, 0), 'conifer', 0.95);
    }
    return writer.build();
  };
  return withLod(build(19, 8, 1.05, true), build(9, 5, 1.7, false));
}

/** Arching feathered fronds around the head of a palm, the oldest hanging down against the trunk. */
export function createPalmCrown(top: THREE.Vector3, reach: number, seed: number): THREE.BufferGeometry {
  const build = (count: number, near: boolean) => {
    const rand = mulberry(seed), writer = new CardWriter();
    for (let i = 0; i < count; i++) {
      const old = i / count, angle = i * 2.39996 + (rand() - 0.5) * 0.3, length = reach * (0.82 + rand() * 0.3);
      // From nearly upright spears in the middle to brown skirts below.
      const rise = 1.25 - old * 1.75, half = length * (near ? 0.23 : 0.3), twist = (rand() - 0.5) * 0.5;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x);
      writer.sheet('palm', near ? 5 : 2, near ? 2 : 1, (u, v, p) => {
        const s = v * 2 - 1, along = u * length, bow = Math.cos(Math.max(-1.2, rise * (1 - u * 0.7)));
        p.copy(top).addScaledVector(out, along * (0.35 + 0.65 * bow) * (1 - u * u * 0.18)).addScaledVector(side, s * half);
        p.y += along * Math.sin(rise) * 0.85 - u * u * length * (0.42 + old * 0.28) - Math.abs(s) * half * (0.35 + u * 0.5) + s * twist * half * u;
      }, (p, n) => n.copy(p).sub(top).normalize().add(new THREE.Vector3(0, 0.9, 0)).normalize(),
      (p) => THREE.MathUtils.clamp(0.95 - old * 0.4 + (p.y - top.y) * 0.05, 0.3, 1));
    }
    return writer.build();
  };
  return withLod(build(24, true), build(12, false));
}

export function createWillowCrown(seed: number): THREE.BufferGeometry {
  const build = (count: number, widen: number) => {
    const rand = mulberry(seed);
    const writer = new CardWriter();
    for (let i = 0; i < count; i++) {
      const angle = i * 2.39996;
      const ring = Math.sqrt((i + 0.5) / count);
      const radius = ring * 3.6;
      const drop = 0.95 + ring * 1.15 + rand() * 0.65;
      // Several boughs' worth of humps, not one bowl.
      const top = 8.5 - Math.pow(ring, 1.7) * 3.1 + 0.55 * Math.sin(angle * 5) * ring + (rand() - 0.5) * 0.5;
      const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const across = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).applyAxisAngle(new THREE.Vector3(0, 1, 0), (rand() - 0.5) * 1.6);
      writer.card(
        outward.clone().multiplyScalar(radius).setY(top - drop), across.multiplyScalar(1.25 * widen), new THREE.Vector3(0, drop, 0),
        outward.clone().setY(0.55).normalize(), 'strand', 0.55 + ring * 0.4
      );
    }
    return writer.build();
  };
  return withLod(build(96, 0.85), build(28, 1.7));
}

export function createFernCluster(seed: number): THREE.BufferGeometry {
  const build = (count: number) => {
    const rand = mulberry(seed);
    const writer = new CardWriter();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI + rand() * 0.4;
      const lean = (rand() - 0.5) * 0.5;
      const height = 0.55 + rand() * 0.35;
      const right = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(height);
      const up = new THREE.Vector3(-Math.sin(angle) * lean, 1, Math.cos(angle) * lean).multiplyScalar(height);
      const center = new THREE.Vector3((rand() - 0.5) * 0.7, height, (rand() - 0.5) * 0.7);
      writer.card(center, right, up, new THREE.Vector3(0, 1, 0), 'fern', 0.85 + rand() * 0.15);
    }
    return writer.build();
  };
  return withLod(build(8), build(3));
}

/**
 * Foliage shading: alpha-tested leaf cards with anti-aliased coverage, light bleeding through
 * the crown and wind. Geometry without the `aLeaf` attribute (palm fronds, cacti) reads the
 * default attribute value of zero and keeps its ordinary opaque map.
 */
export function applyFoliageShader(material: THREE.MeshStandardMaterial, uniforms: UrbanShaderUniforms, multisampled = true): THREE.MeshStandardMaterial {
  if (material.userData.tfSurface) return material;
  material.userData.tfSurface = true;
  material.side = THREE.DoubleSide;
  material.alphaToCoverage = multisampled;
  material.defines = { ...material.defines, TF_CURVE: '' };
  const leafMap = { value: leafAtlas() };
  material.customProgramCacheKey = () => `tf-foliage-${multisampled}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tfLeafMap = leafMap;
    for (const name of ['uUfTime', 'uUfWetness', 'uUfSnowCover', 'uUfSunDir', 'uUfNightFactor'] as const) shader.uniforms[name] = uniforms[name];
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLeaf;\nvarying float vLeaf;\nvarying vec2 vLeafUv;\nuniform float uUfTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLeaf = aLeaf; vLeafUv = uv;
        #ifdef USE_INSTANCING
          vec2 tfPhase = instanceMatrix[3].xz * 0.13;
        #else
          vec2 tfPhase = modelMatrix[3].xz * 0.13;
        #endif
        float tfGust = 0.6 + 0.4 * sin( uUfTime * 0.37 + tfPhase.x );
        transformed.xz += vec2( sin( uUfTime * 1.1 + tfPhase.x + position.y * 0.5 ), cos( uUfTime * 0.9 + tfPhase.y + position.x ) ) * 0.012 * position.y * tfGust;
        transformed += normal * sin( uUfTime * 3.1 + position.x * 2.7 + position.z * 3.3 ) * 0.022 * step( 0.01, aLeaf );`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLeaf;\nvarying vec2 vLeafUv;\nuniform sampler2D tfLeafMap;\nuniform float uUfWetness, uUfSnowCover, uUfNightFactor;\nuniform vec3 uUfSunDir;')
      .replace(
        '#include <map_fragment>',
        `if ( vLeaf > 0.01 ) {
          vec4 leaf = texture2D( tfLeafMap, vLeafUv );
          vec2 texel = vLeafUv * vec2( 1536.0, 1024.0 );
          float level = max( 0.0, 0.5 * log2( max( dot( dFdx( texel ), dFdx( texel ) ), dot( dFdy( texel ), dFdy( texel ) ) ) ) );
          // Sharpen coverage to one pixel and compensate for alpha lost to mipmapping.
          float cover = leaf.a * ( 1.0 + level * 0.25 );
          cover = ( cover - 0.45 ) / max( fwidth( cover ), 1e-4 ) + 0.5;
          if ( cover < ${multisampled ? '0.08' : '0.5'} ) discard;
          diffuseColor.a = clamp( cover, 0.0, 1.0 );
          // Blossom and autumn tints would turn muddy if multiplied by a green leaf.
          vec3 leafTone = mix( leaf.rgb, vec3( dot( leaf.rgb, vec3( 0.3, 0.6, 0.1 ) ) * 1.35 ), smoothstep( 0.0, 0.12, diffuse.r - diffuse.g ) );
          diffuseColor.rgb = diffuse * leafTone * 2.3 * mix( 0.45, 1.0, vLeaf );
          diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.33, 0.55, 0.12 ) ) ), diffuseColor.rgb, 0.60 );
        } else {
          #include <map_fragment>
        }
        diffuseColor.rgb *= 1.0 - uUfWetness * 0.22;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.95 ), uUfSnowCover * 0.7 * smoothstep( 0.55, 1.0, vLeaf ) );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `if ( vLeaf > 0.01 ) { normal = normalize( vNormal ); } else {
          #include <normal_fragment_maps>
        }`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        if ( vLeaf > 0.01 ) {
          reflectedLight.indirectDiffuse *= mix( 0.35, 1.0, vLeaf );
          reflectedLight.indirectSpecular *= 0.35;
          // Sun shining through leaves seen against the light.
          vec3 sunView = normalize( ( viewMatrix * vec4( uUfSunDir, 0.0 ) ).xyz );
          float through = pow( clamp( dot( normalize( vViewPosition ), -sunView ) * 0.5 + 0.5, 0.0, 1.0 ), 4.0 );
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3( 1.0, 1.05, 0.45 ) * through * 0.55 * vLeaf * ( 1.0 - uUfNightFactor );
        }`
      );
  };
  material.needsUpdate = true;
  return material;
}

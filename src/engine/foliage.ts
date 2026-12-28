import * as THREE from 'three';
import type { UrbanShaderUniforms } from './urbanShader';

/** Quadrants of the leaf atlas, as (u, v) offsets. */
const SPRAY = { broadleaf: [0, 0.5], conifer: [0.5, 0.5], fern: [0, 0], strand: [0.5, 0] } as const;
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
  const size = 1024;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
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

  // Broadleaf cluster, painted back to front so upper leaves catch the light.
  clipped(0, 0, () => {
    const c = half / 2;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand();
      twig(c, c, c + Math.cos(a) * half * 0.36, c + Math.sin(a) * half * 0.36, 4);
    }
    for (let i = 0; i < 230; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * half * 0.39;
      const depth = i / 230;
      leaf(c + Math.cos(a) * r, c + Math.sin(a) * r, 34 + rand() * 30, 9 + rand() * 7, a + (rand() - 0.5) * 2.2, 0.5 + depth * 0.62 + (rand() - 0.5) * 0.16);
    }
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
  const image = ctx.getImageData(0, 0, size, size);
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
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat) as unknown as THREE.CanvasTexture;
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
    const base = this.position.length / 3;
    const [u, v] = SPRAY[kind];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.position.push(center.x + right.x * sx + up.x * sy, center.y + right.y * sx + up.y * sy, center.z + right.z * sx + up.z * sy);
      this.normal.push(normal.x, normal.y, normal.z);
      this.uv.push(u + (sx + 1) * 0.25, v + (sy + 1) * 0.25);
      this.leaf.push(shade);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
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

function crown(lobes: ReadonlyArray<CrownLobe>, perLobe: number, size: number, seed: number, kind: SprayKind = 'broadleaf'): THREE.BufferGeometry {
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
    for (let i = 0; i < perLobe; i++) {
      const cosine = 1 - 2 * ((i + 0.5) / perLobe);
      const sine = Math.sqrt(1 - cosine * cosine);
      const angle = i * 2.39996 + rand() * 0.8;
      const direction = new THREE.Vector3(Math.cos(angle) * sine, cosine, Math.sin(angle) * sine);
      const depth = 0.62 + rand() * 0.4;
      const center = new THREE.Vector3(x + direction.x * rx * depth, y + direction.y * ry * depth, z + direction.z * rz * depth);
      const facing = direction.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.5)).normalize();
      const right = new THREE.Vector3(facing.z, 0.0001, -facing.x).normalize().applyAxisAngle(facing, rand() * 6.28);
      const up = new THREE.Vector3().crossVectors(facing, right);
      const scale = size * (0.8 + rand() * 0.45);
      const normal = center.clone().sub(heart).normalize().lerp(direction, 0.35).add(new THREE.Vector3(0, 0.25, 0)).normalize();
      const shade = THREE.MathUtils.clamp(0.42 + 0.34 * ((center.y - low) / (high - low)) + 0.34 * (depth - 0.6) / 0.4, 0.35, 1);
      writer.card(center, right.multiplyScalar(scale), up.multiplyScalar(scale), normal, kind, shade);
    }
  }
  return writer.build();
}

function withLod(near: THREE.BufferGeometry, far: THREE.BufferGeometry): THREE.BufferGeometry {
  near.userData.lod = far;
  return near;
}

export function createBroadCrown(lobes: ReadonlyArray<CrownLobe>, size: number, seed: number, density = 20): THREE.BufferGeometry {
  return withLod(crown(lobes, density, size, seed), crown(lobes, Math.max(4, Math.round(density * 0.28)), size * 1.6, seed + 1));
}

/** Tiers of drooping boughs around a leader. */
export function createConiferCrown(baseY: number, height: number, radius: number, seed: number): THREE.BufferGeometry {
  const build = (tiers: number, boughs: number, widen: number) => {
    const rand = mulberry(seed);
    const writer = new CardWriter();
    for (let t = 0; t < tiers; t++) {
      // Tiers close up towards the top so the tapering boughs still overlap.
      const f = 1 - Math.pow(1 - t / (tiers - 1), 1.35);
      const y = baseY + height * f;
      const reach = radius * Math.pow(1 - f, 0.8) + 0.6;
      const count = Math.max(3, Math.round(boughs * (1 - f * 0.55)));
      for (let b = 0; b < count; b++) {
        const angle = (b / count) * Math.PI * 2 + t * 1.1 + rand() * 0.5;
        const droop = -0.32 - (1 - f) * 0.18 + rand() * 0.16;
        const out = new THREE.Vector3(Math.cos(angle), droop, Math.sin(angle)).normalize();
        const side = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
        const roll = (rand() - 0.5) * 0.9;
        const lift = new THREE.Vector3().crossVectors(side, out);
        const across = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(lift, Math.sin(roll));
        const half = reach * (0.5 + rand() * 0.08);
        const center = out.clone().multiplyScalar(half).add(new THREE.Vector3(0, y, 0));
        const normal = new THREE.Vector3(Math.cos(angle), 0.75, Math.sin(angle)).normalize();
        writer.card(center, out.multiplyScalar(half), across.multiplyScalar(half * 0.62 * widen), normal, 'conifer', 0.5 + 0.4 * f + rand() * 0.12);
      }
    }
    for (const side of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]) {
      writer.card(new THREE.Vector3(0, baseY + height * 0.98, 0), new THREE.Vector3(0, height * 0.12, 0), side.multiplyScalar(radius * 0.16), new THREE.Vector3(0, 1, 0), 'conifer', 0.95);
    }
    return writer.build();
  };
  return withLod(build(13, 9, 1), build(6, 5, 1.7));
}

export function createWillowCrown(seed: number): THREE.BufferGeometry {
  const build = (count: number, widen: number) => {
    const rand = mulberry(seed);
    const writer = new CardWriter();
    for (let i = 0; i < count; i++) {
      const angle = i * 2.39996;
      const ring = Math.sqrt((i + 0.5) / count);
      const radius = ring * 3.6;
      const drop = 1.1 + ring * 1.7 + rand() * 0.5;
      const top = 8.1 - ring * ring * 1.9;
      const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const across = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).applyAxisAngle(new THREE.Vector3(0, 1, 0), (rand() - 0.5) * 1.6);
      writer.card(
        outward.clone().multiplyScalar(radius).setY(top - drop), across.multiplyScalar(1.25 * widen), new THREE.Vector3(0, drop, 0),
        outward.clone().setY(0.55).normalize(), 'strand', 0.55 + ring * 0.4
      );
    }
    return writer.build();
  };
  return withLod(build(74, 1), build(24, 1.8));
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
          vec2 texel = vLeafUv * 1024.0;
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

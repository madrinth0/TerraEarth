import * as THREE from 'three';
import type { ProceduralTextureBundle } from './proceduralTextures';

/** Mountains, tors and mesas as real height fields: ridges, gullies, cliffs and ground cover by slope. */

function lattice(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in -1..1. */
export function noise2(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = lattice(ix, iz, seed), b = lattice(ix + 1, iz, seed), c = lattice(ix, iz + 1, seed), d = lattice(ix + 1, iz + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

export function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0, amplitude = 0.5, scale = 1;
  for (let i = 0; i < octaves; i++) { sum += noise2(x * scale, z * scale, seed + i * 17) * amplitude; amplitude *= 0.5; scale *= 2.07; }
  return sum;
}

/** Sharp-crested noise in 0..1, for eroded ridges. */
export function ridged(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0, amplitude = 0.55, scale = 1;
  for (let i = 0; i < octaves; i++) { sum += (1 - Math.abs(noise2(x * scale, z * scale, seed + i * 31))) ** 2 * amplitude; amplitude *= 0.48; scale *= 2.13; }
  return sum;
}

export interface LandformOptions {
  radius: number;
  rings: number;
  sectors: number;
  /** Ground height at a point relative to the form's centre. */
  height: (x: number, z: number) => number;
  /** Cover colour; `slope` is the upward part of the surface normal, 1 flat to 0 vertical. */
  cover: (x: number, y: number, z: number, slope: number, out: THREE.Color) => void;
  /** Over 1 gathers detail towards the summit. */
  focus?: number;
  /** Metres covered by one repeat of the rock texture. */
  grain?: number;
}

export function buildLandform({ radius, rings, sectors, height, cover, focus = 1.35, grain = 26 }: LandformOptions): THREE.BufferGeometry {
  const row = sectors + 1, count = (rings + 1) * row;
  const position = new Float32Array(count * 3), uv = new Float32Array(count * 2), color = new Float32Array(count * 3);
  const index: number[] = [];
  const around = Math.max(4, Math.round((Math.PI * radius) / grain));
  for (let s = 0; s <= sectors; s++) {
    const angle = ((s % sectors) / sectors) * Math.PI * 2, cos = Math.cos(angle), sin = Math.sin(angle);
    let run = 0, lastR = 0, lastY = 0;
    for (let r = 0; r <= rings; r++) {
      const distance = radius * Math.pow(r / rings, focus), i = r * row + s;
      const x = cos * distance, z = sin * distance, y = height(x, z);
      if (r) run += Math.hypot(distance - lastR, y - lastY);
      lastR = distance; lastY = y;
      position.set([x, y, z], i * 3);
      uv.set([(s / sectors) * around, run / grain], i * 2);
      if (r && s < sectors) index.push(i - row, i - row + 1, i, i, i - row + 1, i + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.attributes.normal;
  for (let r = 0; r <= rings; r++) { // the first and last sector are the same line
    const a = r * row, b = a + sectors;
    const n = new THREE.Vector3(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b)).normalize();
    normal.setXYZ(a, n.x, n.y, n.z);
    normal.setXYZ(b, n.x, n.y, n.z);
  }
  const summit = new THREE.Vector3();
  for (let s = 0; s < sectors; s++) summit.add(new THREE.Vector3(normal.getX(row + s), normal.getY(row + s), normal.getZ(row + s)));
  summit.normalize();
  for (let s = 0; s <= sectors; s++) normal.setXYZ(s, summit.x, summit.y, summit.z);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    cover(position[i * 3], position[i * 3 + 1], position[i * 3 + 2], normal.getY(i), tint);
    tint.multiplyScalar(1.7).toArray(color, i * 3); // the rock texture itself averages well under white
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.userData.landform = { radius, rings, sectors, focus };
  return geometry;
}

export function landformMaterial(textures: ProceduralTextureBundle, roughness = 0.94): THREE.MeshStandardMaterial {
  const rock = new THREE.MeshStandardMaterial({
    map: textures.mountainRock, normalMap: textures.mountainRockNormal, normalScale: new THREE.Vector2(0.55, 0.55), vertexColors: true, roughness, metalness: 0,
  });
  // One texture at three unrelated scales, so its repeat never lines up into a grid.
  rock.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 fineRock = texture2D( map, vMapUv ).rgb;
      vec3 midRock = texture2D( map, mat2( 0.24, 0.13, -0.13, 0.24 ) * vMapUv + 0.31 ).rgb;
      vec3 broadRock = texture2D( map, mat2( 0.05, -0.03, 0.03, 0.05 ) * vMapUv + 0.67 ).rgb;
      vec3 stone = mix( midRock, fineRock, 0.34 ) * ( 0.62 + broadRock * 0.9 );
      // Snow is painted brighter than any rock and hides the stone beneath it.
      float snow = smoothstep( 0.95, 1.35, min( vColor.r, min( vColor.g, vColor.b ) ) );
      diffuseColor.rgb *= mix( stone, vec3( 0.5 ) + midRock * 0.12, snow );`);
  };
  rock.customProgramCacheKey = () => 'landform-rock';
  return rock;
}

export function landformMesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const smooth = THREE.MathUtils.smoothstep;
const c = (hex: string) => new THREE.Color(hex);

/** Four-faced horn whose skirts settle onto the surrounding valley floor. */
export function buildMatterhorn(floor: (x: number, z: number) => number): THREE.BufferGeometry {
  const rock = c('#8d8983'), dark = c('#5d5a58'), snow = c('#ffffff'), scree = c('#9b958a'), meadow = c('#4d6a3c');
  return buildLandform({
    radius: 330, rings: 84, sectors: 128, focus: 1.3, grain: 102,
    height: (x, z) => {
      const d = Math.hypot(x, z), t = Math.min(1, d / 330);
      const summit = Math.exp(-d / 70);
      const px = x - summit * 26, turn = 0.42;
      const u = px * Math.cos(turn) + z * Math.sin(turn), v = -px * Math.sin(turn) + z * Math.cos(turn);
      // Mostly the square metric, so four faces meet along sharp arêtes.
      const square = Math.max(Math.abs(u), Math.abs(v) * 0.92), face = THREE.MathUtils.lerp(d, square * 1.08, 0.82);
      const q = Math.min(1, face / 330);
      const profile = 0.34 * Math.exp(-q * 7) + 0.66 * (1 - q) ** 1.75;
      const erosion = (ridged(x * 0.0085, z * 0.0085, 5, 3) - 0.55) * 52 + (ridged(x * 0.05, z * 0.05, 9, 3) - 0.5) * 11;
      const weight = smooth(t, 0.015, 0.16) * (1 - smooth(t, 0.7, 1));
      return floor(x, z) - 5 + (400 * profile + erosion * weight) * (1 - smooth(t, 0.8, 1));
    },
    cover: (x, y, z, slope, out) => {
      const patch = fbm(x * 0.03, z * 0.03, 21), ledge = Math.sin(y * 0.2 + patch * 5);
      out.copy(rock).lerp(dark, smooth(ledge, 0.1, 0.9) * 0.55 + smooth(-slope, -0.5, -0.25) * 0.3);
      if (y < 105) out.lerp(slope > 0.7 ? meadow : scree, 1 - smooth(y + patch * 30, 45, 105));
      out.lerp(snow, smooth(slope + patch * 0.3 + (y - 150) * 0.0009, 0.36, 0.5) * smooth(y + patch * 60, 95, 180));
    },
  });
}

/** Perfectly graded volcano with a crater, radial gullies and a ragged snow cap. */
export function buildFuji(height: number, radius: number): THREE.BufferGeometry {
  const forest = c('#38503a'), ash = c('#5a5560'), red = c('#6d5550'), snow = c('#ffffff');
  const gully = (x: number, z: number) => {
    const a = Math.atan2(z, x);
    return Math.abs(Math.sin(a * 9 + noise2(Math.cos(a) * 3, Math.sin(a) * 3, 3) * 2.4)) * 0.6 + Math.abs(Math.sin(a * 23 + 1.3)) * 0.4;
  };
  return buildLandform({
    radius, rings: 52, sectors: 112, focus: 1.2, grain: 180,
    height: (x, z) => {
      const d = Math.hypot(x, z), t = Math.min(1, d / radius), rim = 34;
      const cone = height * Math.pow(1 - t, 2.35) * (1 + 0.16 * t);
      const crater = d < rim ? -20 * (1 - (d / rim) ** 2) : 0;
      return cone + crater + noise2(x * 0.07, z * 0.07, 2) * 3 * smooth(d, 10, 40) * (1 - t) - gully(x, z) * 15 * smooth(t, 0.08, 0.3) * (1 - smooth(t, 0.5, 0.95));
    },
    cover: (x, y, z, _slope, out) => {
      const t = y / height, g = gully(x, z), edge = 0.52 + (g - 0.5) * 0.34 + noise2(x * 0.03, z * 0.03, 8) * 0.05;
      out.copy(forest).lerp(ash, smooth(t, 0.12, 0.3)).lerp(red, smooth(t, 0.3, 0.6) * 0.5);
      out.lerp(snow, smooth(t, edge - 0.03, edge + 0.05));
    },
  });
}

/** Granite dome rising from rainforest: Corcovado when it carries a summit terrace, Sugarloaf when smooth. */
export function buildRioPeak(options: { height: number; summit: number; shoulder: number; radius: number; squash?: number; seed: number; loaf?: boolean }): THREE.BufferGeometry {
  const { height, summit, shoulder, radius, seed, loaf } = options, squash = options.squash ?? 1;
  const granite = c('#8c8378'), stain = c('#4f4a45'), leaf = c('#3c6a2c'), light = c('#5d8a3c');
  return buildLandform({
    radius, rings: 58, sectors: 96, focus: 1.12, grain: 90,
    height: (x, z) => {
      const d = Math.hypot(x, z / squash), wobble = 1 + fbm(x * 0.012, z * 0.012, seed) * 0.42 * smooth(d, summit, shoulder);
      const e = d * wobble, t = Math.min(1, Math.hypot(x, z) / radius);
      const dome = loaf ? Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, e / shoulder), 3)), 0.55) : 1 - smooth(e, summit, shoulder) * 0.96;
      const skirt = (1 - t) ** 1.25;
      const base = height * (loaf ? Math.max(dome, skirt * 0.27) : dome * 0.6 + skirt * 0.4 * (1 - smooth(-e, -summit * 1.6, -summit) * 0) );
      const flat = loaf ? 1 : smooth(d, summit * 0.9, summit * 1.7);
      const craggy = (ridged(x * 0.03, z * 0.03, seed + 3, 3) - 0.5) * 12 * flat;
      const canopy = noise2(x * 0.16, z * 0.16, seed + 7) * 3.2 * smooth(t, 0.3, 0.5);
      const top = loaf ? base : THREE.MathUtils.lerp(height, base, flat);
      return top + (craggy + canopy) * (1 - smooth(t, 0.86, 1)) - 10 * smooth(t, 0.9, 1);
    },
    cover: (x, y, z, slope, out) => {
      const patch = fbm(x * 0.05, z * 0.05, seed + 11);
      out.copy(granite).lerp(stain, smooth(noise2(Math.atan2(z, x) * 9, y * 0.012, seed + 5), 0, 0.7) * 0.7);
      const green = smooth(slope + patch * 0.35, 0.5, 0.68);
      out.lerp(noise2(x * 0.16, z * 0.16, seed + 7) > 0.1 ? light : leaf, loaf ? green * (1 - smooth(y, height * 0.45, height * 0.75) * 0.85) : green * smooth(Math.hypot(x, z), summit * 1.3, summit * 2.2));
    },
  });
}

/** Flat limestone rock with sheer sides above scrubby slopes. */
export function buildAcropolis(height: number, top: number, radius: number): THREE.BufferGeometry {
  const stone = c('#c9bda5'), shade = c('#8f8571'), scrub = c('#7f8450'), dust = c('#cdbd97');
  return buildLandform({
    radius, rings: 60, sectors: 120, focus: 0.9, grain: 66,
    height: (x, z) => {
      const a = Math.atan2(z, x), d = Math.hypot(x, z);
      const edge = top + (noise2(Math.cos(a) * 3.4, Math.sin(a) * 3.4, 4) * 9 + ridged(Math.cos(a) * 9, Math.sin(a) * 9, 6, 2) * 7);
      const cliff = 1 - smooth(d, edge, edge + 11), run = THREE.MathUtils.clamp((d - edge) / (radius - edge), 0, 1);
      const slope = height * 0.56 * (1 - run) ** 1.35;
      const rough = noise2(x * 0.06, z * 0.06, 9) * 2.6 * smooth(run, 0.02, 0.2) * (1 - smooth(run, 0.8, 1));
      return THREE.MathUtils.lerp(slope + rough, height, cliff) - 5 * smooth(run, 0.92, 1);
    },
    cover: (x, y, z, slope, out) => {
      const patch = fbm(x * 0.06, z * 0.06, 12);
      out.copy(stone).lerp(shade, smooth(Math.sin(y * 0.55 + patch * 4), 0.2, 1) * 0.6);
      if (y < height * 0.7) out.lerp(patch > 0.02 ? scrub : dust, smooth(slope, 0.6, 0.8));
    },
  });
}

/** Stepped lava tableland with snow lying on every bench, like Esja across the bay. */
export function buildBasaltRidge(height: number, radius: number): THREE.BufferGeometry {
  const basalt = c('#5b5a5c'), dark = c('#333438'), moss = c('#6a7446'), snow = c('#ffffff');
  return buildLandform({
    radius, rings: 60, sectors: 120, focus: 1, grain: 90,
    height: (x, z) => {
      const d = Math.hypot(x * 0.72, z * 1.35), t = Math.min(1, Math.hypot(x, z) / radius);
      const cut = ridged(x * 0.011, z * 0.011, 15, 3) * 0.55;
      const raw = height * (1 - smooth(d / radius + cut * 0.5, 0.42, 1.02));
      const step = 14, bench = Math.floor(raw / step) * step + step * smooth((raw / step) % 1, 0.45, 0.95);
      return THREE.MathUtils.lerp(raw, bench, 0.75) * (1 - smooth(t, 0.86, 1)) + noise2(x * 0.08, z * 0.08, 3) * 1.6 * (1 - t) - 4 * smooth(t, 0.9, 1);
    },
    cover: (x, y, z, slope, out) => {
      const patch = fbm(x * 0.04, z * 0.04, 22);
      out.copy(basalt).lerp(dark, smooth(-slope, -0.7, -0.35));
      out.lerp(moss, smooth(slope, 0.6, 0.85) * (1 - smooth(y + patch * 30, height * 0.3, height * 0.55)));
      out.lerp(snow, smooth(slope + patch * 0.3, 0.6, 0.78) * smooth(y + patch * 34, height * 0.5, height * 0.72));
    },
  });
}

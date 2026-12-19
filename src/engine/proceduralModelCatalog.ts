import * as THREE from 'three';

export type ModelCategory = 'architecture' | 'nature' | 'vehicles' | 'props';

export type ModelArchetypeRecipe =
  | 'pagoda'
  | 'torii'
  | 'windmill'
  | 'lighthouse'
  | 'barn'
  | 'silo'
  | 'chalet'
  | 'pueblo'
  | 'dome'
  | 'castle'
  | 'tower'
  | 'mosque'
  | 'pyramid'
  | 'stilt_hut'
  | 'modern_house'
  | 'warehouse'
  | 'bridge'
  | 'archway'
  | 'stadium'
  | 'tree_deciduous'
  | 'tree_conifer'
  | 'tree_palm'
  | 'tree_acacia'
  | 'tree_bamboo'
  | 'tree_cypress'
  | 'tree_cactus'
  | 'flora_cluster'
  | 'rock_spire'
  | 'rock_arch'
  | 'rock_hex'
  | 'rock_crystal'
  | 'rock_boulder'
  | 'car_sedan'
  | 'car_truck'
  | 'car_bus'
  | 'machinery'
  | 'boat_sail'
  | 'boat_hull'
  | 'aircraft'
  | 'lamp_post'
  | 'shelter'
  | 'fountain'
  | 'tent'
  | 'wind_turbine'
  | 'solar_panel'
  | 'container'
  | 'pylon'
  | 'playground'
  | 'monument';

export interface ProceduralModelSpec {
  id: string;
  label: string;
  category: ModelCategory;
  recipe: ModelArchetypeRecipe;
  primaryHex: string;
  accentHex: string;
  textureId: string;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  roughness: number;
  metalness: number;
  grabbableKind: 'building' | 'tree' | 'boulder' | 'car' | 'prop';
  seed: number;
}

const _partColor = new THREE.Color();

/**
 * Bakes a per-part vertex color (with optional gentle vertical AO/gradient shading) onto a geometry before merging.
 * Eliminates monochrome red trunks, solid white trees, and single-color vehicles while keeping 1 draw call per InstancedMesh!
 */
function tint(
  g: THREE.BufferGeometry,
  hex: string,
  topBrighten = 0.08
): THREE.BufferGeometry {
  _partColor.set(hex);
  const pos = g.getAttribute('position');
  const count = pos.count;
  const cols = new Float32Array(count * 3);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < count; i++) {
    const t = (pos.getY(i) - minY) / span;
    const mul = 1 - topBrighten + t * topBrighten * 1.85;
    cols[i * 3] = Math.min(1, _partColor.r * mul);
    cols[i * 3 + 1] = Math.min(1, _partColor.g * mul);
    cols[i * 3 + 2] = Math.min(1, _partColor.b * mul);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

/**
 * Normalizes and merges an array of BufferGeometries into a single grounded BufferGeometry
 * with guaranteed `position`, `normal`, `uv`, and `color` attributes (1 draw call per InstancedMesh!).
 */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i];
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    if (!g.getAttribute('color')) {
      const defCols = new Float32Array(pos.count * 3);
      defCols.fill(1.0);
      g.setAttribute('color', new THREE.BufferAttribute(defCols, 3));
    }
    totalVerts += pos.count;
    nonIndexed.push(g);
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    const g = nonIndexed[i];
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const colAttr = g.getAttribute('color');
    const count = pos.count;
    for (let v = 0; v < count; v++) {
      const i3 = (offset + v) * 3;
      const i2 = (offset + v) * 2;
      positions[i3] = pos.getX(v);
      positions[i3 + 1] = pos.getY(v);
      positions[i3 + 2] = pos.getZ(v);
      normals[i3] = norm.getX(v);
      normals[i3 + 1] = norm.getY(v);
      normals[i3 + 2] = norm.getZ(v);
      uvs[i2] = uv.getX(v);
      uvs[i2 + 1] = uv.getY(v);
      colors[i3] = colAttr.getX(v);
      colors[i3 + 1] = colAttr.getY(v);
      colors[i3 + 2] = colAttr.getZ(v);
    }
    offset += count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function cyl(rt: number, rb: number, h: number, segs: number, x = 0, y = 0, z = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function cone(r: number, h: number, segs: number, x = 0, y = 0, z = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, segs);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function sphere(r: number, ws: number, hs: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, ws, hs);
  if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}

function makeRng(seed: number): () => number {
  let s = (seed ^ 0x85ebca6b) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildGeometryForSpec(spec: ProceduralModelSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = makeRng(spec.seed);
  const v = 0.88 + rnd() * 0.24;
  const P = spec.primaryHex;
  const A = spec.accentHex;
  const DARK_TIRE = '#1e232a';
  const GLASS_TINT = '#23384d';
  const STONE_BASE = '#78756e';

  switch (spec.recipe) {
    case 'pagoda': {
      const tiers = spec.scaleY > 1.3 ? 5 : 3;
      parts.push(tint(box(4.6, 0.7, 4.6, 0, 0.35, 0), STONE_BASE));
      let y = 0.7;
      for (let t = 0; t < tiers; t++) {
        const s = 1 - t * 0.14;
        const w = 3.4 * s;
        const h = 2.0;
        parts.push(tint(box(w, h, w, 0, y + h * 0.5, 0), P));
        parts.push(tint(cone(w * 0.98, 0.95, 4, 0, y + h + 0.42, 0, Math.PI / 4), A));
        y += h + 0.55;
      }
      parts.push(tint(cyl(0.08, 0.16, 2.2, 6, 0, y + 1.0, 0), '#d4a644'));
      break;
    }

    case 'torii': {
      parts.push(tint(cyl(0.28, 0.34, 5.4, 8, -2.1, 2.7, 0), P));
      parts.push(tint(cyl(0.28, 0.34, 5.4, 8, 2.1, 2.7, 0), P));
      parts.push(tint(box(6.4, 0.42, 0.65, 0, 5.35, 0), A));
      parts.push(tint(box(5.6, 0.32, 0.45, 0, 4.45, 0), P));
      parts.push(tint(box(0.45, 0.8, 0.35, 0, 4.9, 0), A));
      break;
    }

    case 'windmill': {
      parts.push(tint(cyl(1.4, 2.4, 8.2, 8, 0, 4.1, 0), P));
      parts.push(tint(cone(1.8, 2.1, 8, 0, 9.2, 0), A));
      parts.push(tint(cyl(0.26, 0.26, 1.4, 6, 0, 7.2, 1.4, Math.PI / 2, 0), '#4a3c30'));
      for (let b = 0; b < 4; b++) {
        const ang = (b * Math.PI) / 2 + 0.35;
        const blade = box(0.65, 4.2, 0.12, 0, 2.1, 0);
        blade.rotateZ(ang);
        blade.translate(0, 7.2, 2.1);
        parts.push(tint(blade, A));
      }
      break;
    }

    case 'lighthouse': {
      parts.push(tint(box(5.2, 2.6, 4.2, 2.4, 1.3, 0), P));
      parts.push(tint(cyl(1.75, 2.1, 5.0, 10, 0, 2.5, 0), P));
      parts.push(tint(cyl(1.55, 1.75, 4.5, 10, 0, 7.25, 0), A));
      parts.push(tint(cyl(1.35, 1.55, 4.5, 10, 0, 11.75, 0), P));
      parts.push(tint(cyl(1.9, 1.9, 0.45, 10, 0, 14.1, 0), '#334155'));
      parts.push(tint(cyl(1.15, 1.15, 2.0, 8, 0, 15.2, 0), '#fef3c7'));
      parts.push(tint(cone(1.5, 1.9, 8, 0, 17.1, 0), A));
      break;
    }

    case 'barn': {
      parts.push(tint(box(9.6, 4.6, 13.0, 0, 2.3, 0), P));
      // Proper extruded gable/gambrel roof aligned with the walls instead of a 45-deg diamond cylinder
      const gableShape = new THREE.Shape();
      gableShape.moveTo(-5.25, 0);
      gableShape.lineTo(-3.6, 2.5);
      gableShape.lineTo(0, 4.3);
      gableShape.lineTo(3.6, 2.5);
      gableShape.lineTo(5.25, 0);
      gableShape.closePath();
      const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 13.5, bevelEnabled: false });
      roofGeo.translate(0, 4.6, -6.75);
      parts.push(tint(roofGeo, A));
      parts.push(tint(box(2.2, 2.0, 2.2, 0, 9.2, 0), A));
      parts.push(tint(box(3.2, 3.6, 0.28, 0, 1.8, 6.55), '#f8fafc'));
      break;
    }

    case 'silo': {
      parts.push(tint(cyl(2.4, 2.4, 12.5, 12, 0, 6.25, 0), P));
      parts.push(tint(sphere(2.4, 10, 6, 0, 12.5, 0, 1, 0.72, 1), A));
      parts.push(tint(box(1.1, 11.5, 1.0, 2.4, 5.75, 0), A));
      break;
    }

    case 'chalet': {
      parts.push(tint(box(7.8, 3.8, 9.2, 0, 1.9, 0), P));
      parts.push(tint(box(8.6, 0.45, 2.2, 0, 3.6, 4.8), '#5e4028'));
      const roofL = box(5.4, 0.4, 10.6, -2.3, 5.1, 0, 0, 0, 0.48);
      const roofR = box(5.4, 0.4, 10.6, 2.3, 5.1, 0, 0, 0, -0.48);
      parts.push(tint(roofL, A), tint(roofR, A), tint(box(0.9, 2.6, 0.9, 2.1, 6.4, -2.2), STONE_BASE));
      break;
    }

    case 'pueblo': {
      parts.push(tint(box(8.4, 3.4, 7.6, 0, 1.7, 0), P));
      parts.push(tint(box(5.6, 2.8, 5.2, -0.8, 4.8, -0.5), P));
      parts.push(tint(box(3.0, 2.2, 3.0, -1.2, 7.1, -0.8), A));
      parts.push(tint(box(0.45, 3.8, 0.25, 2.2, 2.2, 3.9, -0.25, 0, 0), '#6b4c32'));
      break;
    }

    case 'dome': {
      parts.push(tint(cyl(5.2, 5.5, 1.6, 12, 0, 0.8, 0), A));
      const dome = new THREE.SphereGeometry(5.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
      dome.translate(0, 1.5, 0);
      parts.push(tint(dome, P));
      parts.push(tint(box(2.4, 2.4, 2.8, 0, 1.2, 5.2), A));
      break;
    }

    case 'castle': {
      parts.push(tint(box(10.5, 8.8, 10.5, 0, 4.4, 0), P));
      parts.push(tint(box(6.2, 4.6, 6.2, 0, 10.8, 0), P));
      for (const sx of [-5.2, 5.2]) {
        for (const sz of [-5.2, 5.2]) {
          parts.push(tint(cyl(1.6, 1.75, 11.4, 8, sx, 5.7, sz), P));
          parts.push(tint(cone(1.9, 3.2, 8, sx, 13.0, sz), A));
        }
      }
      break;
    }

    case 'tower': {
      const h = 16.0 * v;
      parts.push(tint(box(5.6, h * 0.45, 5.6, 0, h * 0.225, 0), P));
      parts.push(tint(box(4.4, h * 0.38, 4.4, 0, h * 0.62, 0), P));
      parts.push(tint(box(3.0, h * 0.18, 3.0, 0, h * 0.88, 0), A));
      parts.push(tint(cone(1.6, 4.2, 4, 0, h + 1.8, 0, Math.PI / 4), A));
      break;
    }

    case 'mosque': {
      parts.push(tint(box(10.0, 4.8, 10.0, 0, 2.4, 0), P));
      parts.push(tint(sphere(4.1, 12, 8, 0, 5.0, 0, 1, 0.92, 1), A));
      parts.push(tint(cyl(0.1, 0.2, 2.4, 6, 0, 9.6, 0), '#d4a644'));
      for (const sx of [-5.4, 5.4]) {
        parts.push(tint(cyl(0.62, 0.78, 12.6, 8, sx, 6.3, 5.4), P));
        parts.push(tint(cone(0.85, 2.6, 8, sx, 13.9, 5.4), A));
      }
      break;
    }

    case 'pyramid': {
      const steps = 5;
      for (let i = 0; i < steps; i++) {
        const w = 13.0 - i * 2.1;
        parts.push(tint(box(w, 1.7, w, 0, 0.85 + i * 1.7, 0), i % 2 === 0 ? P : A));
      }
      parts.push(tint(box(3.4, 2.2, 3.4, 0, steps * 1.7 + 1.1, 0), A));
      break;
    }

    case 'stilt_hut': {
      for (const sx of [-2.2, 2.2]) {
        for (const sz of [-2.4, 2.4]) {
          parts.push(tint(cyl(0.18, 0.22, 3.2, 6, sx, 1.6, sz), '#6b4d34'));
        }
      }
      parts.push(tint(box(5.6, 0.35, 6.0, 0, 3.2, 0), '#7a5838'));
      parts.push(tint(box(4.6, 2.6, 4.8, 0, 4.6, 0), P));
      parts.push(tint(cone(4.4, 2.8, 4, 0, 7.2, 0, Math.PI / 4), A));
      break;
    }

    case 'modern_house': {
      parts.push(tint(box(8.4, 3.4, 6.6, 0, 1.7, 0), P));
      parts.push(tint(box(6.4, 3.0, 5.8, 1.4, 4.9, 0.8), P));
      parts.push(tint(box(9.2, 0.35, 7.2, 0.4, 3.45, 0.2), A));
      parts.push(tint(box(4.6, 1.8, 0.2, 1.2, 4.8, 3.72), GLASS_TINT));
      parts.push(tint(cyl(0.2, 0.2, 3.3, 6, -3.4, 1.65, 3.1), A));
      break;
    }

    case 'warehouse': {
      parts.push(tint(box(12.0, 5.6, 16.0, 0, 2.8, 0), P));
      parts.push(tint(cyl(0.85, 1.15, 12.0, 8, 4.6, 8.8, -5.0), A));
      parts.push(tint(cyl(0.85, 1.15, 10.5, 8, 4.6, 8.0, -1.8), A));
      parts.push(tint(box(12.6, 0.5, 16.4, 0, 5.8, 0), A));
      break;
    }

    case 'bridge': {
      parts.push(tint(box(5.4, 3.6, 16.0, 0, 2.8, 0), P));
      parts.push(tint(box(6.0, 0.6, 16.6, 0, 0.8, 0), STONE_BASE));
      const r1 = box(3.6, 0.35, 16.4, -1.4, 5.1, 0, 0, 0, 0.45);
      const r2 = box(3.6, 0.35, 16.4, 1.4, 5.1, 0, 0, 0, -0.45);
      parts.push(tint(r1, A), tint(r2, A));
      break;
    }

    case 'archway': {
      parts.push(tint(box(2.6, 9.2, 3.2, -3.4, 4.6, 0), P));
      parts.push(tint(box(2.6, 9.2, 3.2, 3.4, 4.6, 0), P));
      parts.push(tint(box(10.0, 3.4, 3.6, 0, 10.8, 0), P));
      parts.push(tint(box(10.6, 0.7, 4.0, 0, 12.8, 0), A));
      break;
    }

    case 'stadium': {
      parts.push(tint(cyl(13.0, 14.5, 5.2, 16, 0, 2.6, 0), P));
      parts.push(tint(cyl(14.2, 13.6, 1.1, 16, 0, 5.6, 0), '#475569'));
      parts.push(tint(cyl(10.8, 10.8, 0.4, 16, 0, 0.25, 0), A));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        parts.push(tint(cyl(0.35, 0.45, 10.5, 6, Math.cos(a) * 13.5, 5.25, Math.sin(a) * 13.5), '#94a3b8'));
      }
      break;
    }

    case 'tree_deciduous': {
      // Natural brown/birch bark trunk + distinct leafy canopy (ZERO solid-red monochrome trees!)
      const trunkHex = A;
      parts.push(tint(cyl(0.28, 0.48, 4.2, 6, 0, 2.1, 0), trunkHex, 0.04));
      parts.push(tint(sphere(2.35 * v, 8, 6, 0, 5.3, 0, 1.05, 0.9, 1.05), P, 0.14));
      parts.push(tint(sphere(1.65 * v, 7, 5, 1.4, 4.6, 0.8, 1, 0.85, 1), P, 0.12));
      parts.push(tint(sphere(1.55 * v, 7, 5, -1.3, 4.9, -0.9, 1, 0.88, 1), P, 0.12));
      parts.push(tint(sphere(1.45 * v, 7, 5, 0.2, 6.4, -0.4, 0.95, 0.85, 0.95), P, 0.16));
      break;
    }

    case 'tree_conifer': {
      // Snowy spruce gets brown trunk + dark evergreen lower tiers + snow-dusted upper tips!
      const isSnowPine = spec.id === 'tree_pine_snow';
      const trunkHex = isSnowPine ? '#543c2a' : A;
      const lowerNeedle = isSnowPine ? '#285036' : P;
      const upperNeedle = isSnowPine ? '#b8d0de' : P;
      parts.push(tint(cyl(0.22, 0.4, 3.2, 6, 0, 1.6, 0), trunkHex, 0.04));
      parts.push(tint(cone(2.4, 3.8, 7, 0, 4.1, 0), lowerNeedle, 0.14));
      parts.push(tint(cone(1.9, 3.4, 7, 0, 6.2, 0), isSnowPine ? '#4c7668' : lowerNeedle, 0.15));
      parts.push(tint(cone(1.3, 2.9, 7, 0, 8.2, 0), upperNeedle, 0.16));
      break;
    }

    case 'tree_palm': {
      parts.push(tint(cyl(0.24, 0.42, 3.4, 6, 0, 1.7, 0, 0, 0.08), A, 0.06));
      parts.push(tint(cyl(0.18, 0.25, 3.6, 6, -0.22, 5.0, 0, 0, -0.06), A, 0.06));
      for (let f = 0; f < 6; f++) {
        const a = (f / 6) * Math.PI * 2;
        const frond = box(0.62, 0.12, 3.2, 0, 0, 1.45, 0.35, 0, 0);
        frond.rotateY(a);
        frond.translate(-0.1, 6.7, 0);
        parts.push(tint(frond, P, 0.12));
      }
      break;
    }

    case 'tree_acacia': {
      const isBaobab = spec.id === 'tree_baobab_ancient';
      const trunkHex = isBaobab ? P : A;
      const crownHex = isBaobab ? A : P;
      parts.push(tint(cyl(0.32, 0.54, 4.6, 6, 0, 2.3, 0), trunkHex, 0.05));
      parts.push(tint(cyl(0.16, 0.26, 2.4, 5, 1.0, 4.8, 0.3, 0, -0.6), trunkHex, 0.05));
      parts.push(tint(cyl(0.16, 0.26, 2.4, 5, -1.0, 4.8, -0.3, 0, 0.6), trunkHex, 0.05));
      parts.push(tint(cyl(3.8, 2.6, 1.05, 9, 0, 6.1, 0), crownHex, 0.14));
      parts.push(tint(cyl(2.6, 1.8, 0.85, 8, 1.4, 5.6, 0.5), crownHex, 0.12));
      break;
    }

    case 'tree_bamboo': {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 0.45 + (i % 2) * 0.35;
        const h = 6.2 + (i % 3) * 1.8;
        parts.push(tint(cyl(0.1, 0.14, h, 5, Math.cos(a) * r, h * 0.5, Math.sin(a) * r), A, 0.08));
        parts.push(tint(sphere(0.95, 6, 4, Math.cos(a) * r, h, Math.sin(a) * r, 1.2, 0.6, 1.2), P, 0.14));
      }
      break;
    }

    case 'tree_cypress': {
      parts.push(tint(cyl(0.22, 0.32, 1.8, 6, 0, 0.9, 0), A, 0.04));
      parts.push(tint(cone(1.1, 8.6, 7, 0, 5.6, 0), P, 0.14));
      parts.push(tint(sphere(1.05, 7, 6, 0, 2.9, 0, 1, 1.6, 1), P, 0.1));
      break;
    }

    case 'tree_cactus': {
      parts.push(tint(cyl(0.36, 0.42, 4.8, 7, 0, 2.4, 0), P, 0.1));
      parts.push(tint(sphere(0.36, 6, 5, 0, 4.8, 0), P, 0.1));
      parts.push(tint(cyl(0.24, 0.28, 1.3, 6, 0.72, 2.5, 0, 0, Math.PI / 2), P, 0.08));
      parts.push(tint(cyl(0.24, 0.26, 1.7, 6, 1.25, 3.35, 0), P, 0.1));
      parts.push(tint(cyl(0.24, 0.28, 1.1, 6, -0.68, 2.1, 0, 0, Math.PI / 2), P, 0.08));
      parts.push(tint(cyl(0.24, 0.26, 1.4, 6, -1.15, 2.8, 0), P, 0.1));
      break;
    }

    case 'flora_cluster': {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 0.65 + (i % 2) * 0.45;
        parts.push(tint(sphere(0.55 + (i % 3) * 0.18, 6, 5, Math.cos(a) * r, 0.45, Math.sin(a) * r, 1.15, 0.8, 1.15), i % 2 === 0 ? P : A, 0.14));
      }
      parts.push(tint(sphere(0.82, 6, 5, 0, 0.72, 0, 1.2, 0.85, 1.2), P, 0.16));
      break;
    }

    case 'rock_spire': {
      parts.push(tint(cone(3.6, 14.0 * v, 7, 0, 7.0 * v, 0), P, 0.18));
      parts.push(tint(cone(2.4, 9.5 * v, 6, 2.1, 4.7 * v, 1.2), A, 0.14));
      parts.push(tint(cone(2.0, 7.8 * v, 6, -1.8, 3.9 * v, -1.4), P, 0.14));
      break;
    }

    case 'rock_arch': {
      parts.push(tint(box(2.8, 8.2, 3.4, -4.6, 4.1, 0, 0, 0, -0.14), A, 0.12));
      parts.push(tint(box(2.8, 8.2, 3.4, 4.6, 4.1, 0, 0, 0, 0.14), A, 0.12));
      parts.push(tint(box(10.4, 2.4, 3.2, 0, 8.6, 0), P, 0.14));
      break;
    }

    case 'rock_hex': {
      const offsets: Array<[number, number, number]> = [
        [0, 0, 5.2],
        [1.45, 0.4, 3.8],
        [-1.35, 0.6, 4.4],
        [0.4, -1.35, 3.2],
        [-0.5, 1.45, 2.6],
        [1.2, -1.1, 2.1],
      ];
      for (let oi = 0; oi < offsets.length; oi++) {
        const [ox, oz, h] = offsets[oi];
        parts.push(tint(cyl(0.88, 0.92, h * v, 6, ox, (h * v) * 0.5, oz), oi % 2 === 0 ? P : A, 0.14));
      }
      break;
    }

    case 'rock_crystal': {
      // Faceted natural mineral/glacial crystal cluster anchored in dark host rock (never a bright neon pipe!)
      const host = new THREE.DodecahedronGeometry(1.75, 0);
      host.scale(1.3, 0.55, 1.2);
      host.translate(0, 0.65, 0);
      parts.push(tint(host, '#5d6876', 0.1));
      parts.push(tint(cone(0.95, 4.6, 6, 0, 2.6, 0), P, 0.22));
      const shard1 = cone(0.68, 3.4, 5, 0, 1.7, 0);
      shard1.rotateZ(-0.34);
      shard1.translate(0.85, 0.6, 0.35);
      parts.push(tint(shard1, A, 0.2));
      const shard2 = cone(0.62, 3.0, 5, 0, 1.5, 0);
      shard2.rotateZ(0.38);
      shard2.translate(-0.82, 0.55, -0.35);
      parts.push(tint(shard2, P, 0.2));
      break;
    }

    case 'rock_boulder': {
      const g1 = new THREE.DodecahedronGeometry(2.2 * v, 1);
      g1.scale(1.25, 0.72, 1.05);
      g1.translate(0, 1.15, 0);
      const g2 = new THREE.DodecahedronGeometry(1.4 * v, 1);
      g2.scale(1.1, 0.72, 1.0);
      g2.translate(1.5, 0.72, 0.7);
      parts.push(tint(g1, P, 0.15), tint(g2, A, 0.14));
      break;
    }

    case 'car_sedan': {
      parts.push(tint(box(1.9, 0.72, 4.4, 0, 0.68, 0), P, 0.08));
      parts.push(tint(box(1.65, 0.62, 2.2, 0, 1.28, -0.2), GLASS_TINT, 0.06));
      for (const sx of [-0.92, 0.92]) {
        for (const sz of [-1.35, 1.35]) {
          parts.push(tint(cyl(0.36, 0.36, 0.24, 8, sx, 0.36, sz, 0, Math.PI / 2), DARK_TIRE, 0.04));
        }
      }
      break;
    }

    case 'car_truck': {
      parts.push(tint(box(2.3, 1.6, 2.2, 0, 1.2, 2.2), P, 0.08));
      parts.push(tint(box(2.1, 0.65, 0.18, 0, 1.55, 3.28), GLASS_TINT, 0.05));
      parts.push(tint(box(2.4, 2.4, 5.2, 0, 1.65, -1.55), A, 0.08));
      for (const sx of [-1.1, 1.1]) {
        for (const sz of [-2.8, -0.8, 2.2]) {
          parts.push(tint(cyl(0.46, 0.46, 0.3, 8, sx, 0.46, sz, 0, Math.PI / 2), DARK_TIRE, 0.04));
        }
      }
      break;
    }

    case 'car_bus': {
      const h = spec.scaleY > 1.2 ? 3.9 : 2.6;
      parts.push(tint(box(2.55, h, 9.8, 0, 0.55 + h * 0.5, 0), P, 0.08));
      parts.push(tint(box(2.6, h * 0.32, 9.0, 0, 0.55 + h * 0.68, 0.1), GLASS_TINT, 0.04));
      for (const sx of [-1.22, 1.22]) {
        for (const sz of [-3.2, 3.2]) {
          parts.push(tint(cyl(0.48, 0.48, 0.32, 8, sx, 0.48, sz, 0, Math.PI / 2), DARK_TIRE, 0.04));
        }
      }
      break;
    }

    case 'machinery': {
      parts.push(tint(box(2.4, 0.75, 3.6, 0, 0.55, 0), DARK_TIRE, 0.06));
      parts.push(tint(box(2.0, 1.5, 2.2, 0, 1.65, -0.4), P, 0.08));
      parts.push(tint(box(0.42, 0.42, 3.4, 0, 2.3, 1.9, -0.45, 0, 0), P, 0.08));
      parts.push(tint(box(1.5, 0.85, 0.85, 0, 1.2, 3.5), A, 0.08));
      break;
    }

    case 'boat_sail': {
      parts.push(tint(box(2.4, 0.95, 7.6, 0, 0.48, 0), P, 0.08));
      parts.push(tint(cone(1.2, 2.2, 4, 0, 0.48, 4.6, Math.PI / 4), A, 0.08));
      parts.push(tint(cyl(0.08, 0.1, 7.8, 6, 0, 4.4, 0.3), '#cbd5e1', 0.04));
      parts.push(tint(box(0.08, 6.2, 3.2, 0, 4.6, -1.2), '#f8fafc', 0.06));
      break;
    }

    case 'boat_hull': {
      parts.push(tint(box(3.4, 1.2, 9.6, 0, 0.6, 0), P, 0.08));
      parts.push(tint(box(2.6, 1.6, 4.2, 0, 1.95, -0.6), A, 0.08));
      parts.push(tint(cyl(0.28, 0.32, 1.6, 6, 0, 3.2, -1.6), '#475569', 0.06));
      break;
    }

    case 'aircraft': {
      parts.push(tint(cyl(0.62, 0.48, 9.2, 8, 0, 1.5, 0, Math.PI / 2, 0), P, 0.1));
      parts.push(tint(box(10.6, 0.16, 1.6, 0, 1.65, 0.6), P, 0.08));
      parts.push(tint(box(3.4, 0.14, 0.9, 0, 1.65, -3.9), A, 0.08));
      parts.push(tint(box(0.14, 1.8, 1.2, 0, 2.4, -3.9), A, 0.08));
      break;
    }

    case 'lamp_post': {
      parts.push(tint(cyl(0.2, 0.28, 0.6, 6, 0, 0.3, 0), P));
      parts.push(tint(cyl(0.08, 0.12, 5.2, 6, 0, 2.9, 0), P));
      parts.push(tint(box(1.1, 0.12, 0.16, 0.45, 5.45, 0), P));
      parts.push(tint(sphere(0.26, 6, 5, 0.95, 5.32, 0), A, 0.04));
      break;
    }

    case 'shelter': {
      parts.push(tint(box(4.2, 0.18, 2.2, 0, 2.65, 0), P));
      parts.push(tint(box(4.0, 2.4, 0.14, 0, 1.25, -0.95), A));
      parts.push(tint(cyl(0.08, 0.08, 2.6, 6, -1.9, 1.3, 0.9), '#475569'));
      parts.push(tint(cyl(0.08, 0.08, 2.6, 6, 1.9, 1.3, 0.9), '#475569'));
      parts.push(tint(box(2.6, 0.45, 0.55, 0, 0.45, -0.45), '#8c6239'));
      break;
    }

    case 'fountain': {
      parts.push(tint(cyl(2.8, 3.0, 0.75, 12, 0, 0.38, 0), P));
      parts.push(tint(cyl(2.45, 2.45, 0.14, 12, 0, 0.72, 0), A));
      parts.push(tint(cyl(0.45, 0.62, 2.2, 8, 0, 1.4, 0), P));
      parts.push(tint(cyl(1.45, 0.45, 0.4, 10, 0, 2.3, 0), P));
      parts.push(tint(sphere(0.35, 6, 5, 0, 2.8, 0), A));
      break;
    }

    case 'tent': {
      parts.push(tint(cone(2.2, 2.3, 4, 0, 1.15, 0, Math.PI / 4), P, 0.14));
      break;
    }

    case 'wind_turbine': {
      parts.push(tint(cyl(0.42, 0.92, 24.0, 8, 0, 12.0, 0), P));
      parts.push(tint(box(1.1, 1.2, 2.8, 0, 24.1, 0.2), A));
      for (let b = 0; b < 3; b++) {
        const ang = (b / 3) * Math.PI * 2;
        const blade = box(0.48, 10.2, 0.18, 0, 5.1, 0);
        blade.rotateZ(ang);
        blade.translate(0, 24.1, 1.65);
        parts.push(tint(blade, P));
      }
      break;
    }

    case 'solar_panel': {
      parts.push(tint(cyl(0.12, 0.14, 1.2, 6, 0, 0.6, 0), A));
      parts.push(tint(box(3.8, 0.12, 2.4, 0, 1.35, 0, 0.48, 0, 0), P));
      break;
    }

    case 'container': {
      parts.push(tint(box(2.5, 2.6, 6.2, 0, 1.3, 0), P, 0.1));
      break;
    }

    case 'pylon': {
      // Open 4-leg steel truss lattice tower (replaces the solid bright-red cone seen in snow biome!)
      const h = 18.0;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = cyl(0.11, 0.18, h, 5, 0, 0, 0);
          leg.rotateZ(sx * 0.08);
          leg.rotateX(-sz * 0.08);
          leg.translate(sx * 1.1, h * 0.5, sz * 1.1);
          parts.push(tint(leg, '#8d99a8', 0.08));
        }
      }
      for (let tier = 0; tier < 4; tier++) {
        const ty = 3.5 + tier * 3.8;
        const span = 2.8 - tier * 0.42;
        const barCol = tier % 2 === 0 ? A : P;
        parts.push(tint(box(span, 0.22, 0.22, 0, ty, span * 0.45), barCol));
        parts.push(tint(box(span, 0.22, 0.22, 0, ty, -span * 0.45), barCol));
        parts.push(tint(box(0.22, 0.22, span, span * 0.45, ty, 0), barCol));
        parts.push(tint(box(0.22, 0.22, span, -span * 0.45, ty, 0), barCol));
      }
      parts.push(tint(box(6.8, 0.28, 0.34, 0, 15.2, 0), '#94a3b8'));
      parts.push(tint(box(5.0, 0.26, 0.32, 0, 12.2, 0), '#94a3b8'));
      break;
    }

    case 'playground': {
      parts.push(tint(box(2.2, 2.6, 2.2, 0, 1.3, 0), P));
      parts.push(tint(cone(1.8, 1.4, 4, 0, 3.3, 0, Math.PI / 4), A));
      parts.push(tint(box(0.85, 0.18, 3.6, 0, 1.2, 2.4, 0.55, 0, 0), A));
      break;
    }

    case 'monument': {
      parts.push(tint(box(2.8, 1.4, 2.8, 0, 0.7, 0), A));
      parts.push(tint(cyl(0.42, 0.72, 6.8, 4, 0, 4.8, 0), P));
      parts.push(tint(cone(0.44, 1.1, 4, 0, 8.75, 0), A));
      break;
    }
  }

  const merged = mergeParts(parts);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  // Normalize pivot so minimum Y sits cleanly at y = 0 (grounded on terrain!)
  if (merged.boundingBox && merged.boundingBox.min.y !== 0) {
    merged.translate(0, -merged.boundingBox.min.y, 0);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
  }
  return merged;
}

type RawModelRow = [
  id: string,
  label: string,
  category: ModelCategory,
  recipe: ModelArchetypeRecipe,
  primaryHex: string,
  accentHex: string,
  textureId: string,
  sx: number,
  sy: number,
  sz: number,
  rough: number,
  metal: number,
];

const RAW_MODELS: RawModelRow[] = [
  // ===================== 1. ARCHITECTURE & LANDMARKS (66) =====================
  ['arch_pagoda_five_tier', 'Five-Tier Imperial Pagoda', 'architecture', 'pagoda', '#a83c32', '#3a4048', 'roof_kawara_grey', 1.3, 1.5, 1.3, 0.76, 0.08],
  ['arch_pagoda_three_tier', 'Three-Tier Temple Pagoda', 'architecture', 'pagoda', '#8e4434', '#464c54', 'wood_cedar_red', 1.0, 1.05, 1.0, 0.78, 0.06],
  ['arch_pagoda_gold', 'Golden Pavilion Pagoda', 'architecture', 'pagoda', '#d8a434', '#7a5818', 'metal_gold_leaf', 1.1, 1.15, 1.1, 0.34, 0.42],
  ['arch_torii_gate', 'Vermilion Torii Gate', 'architecture', 'torii', '#c83428', '#222428', 'wood_barn_red', 1.1, 1.1, 1.1, 0.72, 0.06],
  ['arch_torii_stone', 'Ancient Stone Torii', 'architecture', 'torii', '#949088', '#68645c', 'stone_castle_ashlar', 1.0, 1.0, 1.0, 0.9, 0.03],
  ['arch_shrine_pavilion', 'Shinto Shrine Pavilion', 'architecture', 'stilt_hut', '#b84232', '#4c525a', 'brick_japanese_shikkui', 1.25, 1.1, 1.25, 0.78, 0.05],
  ['arch_tea_house', 'Zen Cedar Tea House', 'architecture', 'chalet', '#8a623c', '#3c4248', 'wood_bamboo_slat', 0.85, 0.82, 0.85, 0.8, 0.04],
  ['arch_windmill_dutch', 'Dutch Heritage Windmill', 'architecture', 'windmill', '#8a523c', '#e6e2d6', 'brick_red_classic', 1.1, 1.25, 1.1, 0.82, 0.06],
  ['arch_windmill_greek', 'Cycladic White Windmill', 'architecture', 'windmill', '#f0f2f5', '#3c78b8', 'brick_stucco_white', 0.95, 1.05, 0.95, 0.84, 0.04],
  ['arch_windmill_farm', 'Prairie Timber Windmill', 'architecture', 'windmill', '#8c765e', '#6c747e', 'wood_barn_weathered', 0.78, 1.2, 0.78, 0.86, 0.14],
  ['arch_lighthouse_coastal', 'Coastal Striped Lighthouse', 'architecture', 'lighthouse', '#eceef2', '#c8342c', 'brick_whitewash', 1.0, 1.15, 1.0, 0.76, 0.08],
  ['arch_lighthouse_stone', 'Granite Headland Lighthouse', 'architecture', 'lighthouse', '#8e9298', '#3c444e', 'stone_granite_grey', 1.05, 1.2, 1.05, 0.84, 0.08],
  ['arch_barn_red', 'Classic Red Timber Barn', 'architecture', 'barn', '#9e342a', '#eceae2', 'wood_barn_red', 1.0, 1.0, 1.0, 0.84, 0.04],
  ['arch_barn_stone', 'European Stone Farm Barn', 'architecture', 'barn', '#aba290', '#646a72', 'stone_drywall', 0.95, 0.92, 0.95, 0.9, 0.03],
  ['arch_barn_timber', 'Weathered Hay Barn', 'architecture', 'barn', '#7c6e5e', '#5a5046', 'wood_barn_weathered', 0.92, 0.95, 0.92, 0.88, 0.04],
  ['arch_grain_silo', 'Steel Grain Silo', 'architecture', 'silo', '#b8c0c8', '#7e8690', 'ind_silo_steel', 1.0, 1.1, 1.0, 0.44, 0.62],
  ['arch_grain_silo_brick', 'Historic Brick Grain Silo', 'architecture', 'silo', '#a25442', '#7a6e64', 'brick_aged_soot', 0.95, 1.0, 0.95, 0.86, 0.06],
  ['arch_chalet_swiss', 'Swiss Alpine Chalet', 'architecture', 'chalet', '#8c603a', '#e4dfd4', 'wood_log_cabin', 1.05, 1.0, 1.05, 0.82, 0.03],
  ['arch_timber_cabin', 'Backcountry Log Cabin', 'architecture', 'chalet', '#7a5232', '#523822', 'wood_log_cabin', 0.85, 0.82, 0.85, 0.86, 0.02],
  ['arch_nordic_turf_house', 'Icelandic Turf Farmhouse', 'architecture', 'chalet', '#4e783c', '#3c3e44', 'roof_green_turf', 0.9, 0.72, 0.95, 0.9, 0.03],
  ['arch_cottage_stone', 'Cotswold Stone Cottage', 'architecture', 'chalet', '#c4b698', '#525862', 'stone_drywall', 0.9, 0.88, 0.9, 0.88, 0.03],
  ['arch_mud_pueblo', 'Adobe Terraced Pueblo', 'architecture', 'pueblo', '#cfa072', '#a8784c', 'brick_adobe', 1.05, 1.0, 1.05, 0.92, 0.02],
  ['arch_market_bazaar', 'Desert Covered Bazaar', 'architecture', 'pueblo', '#d8b484', '#c84834', 'stone_sandstone_gold', 1.25, 0.92, 1.25, 0.88, 0.03],
  ['arch_geodesic_dome', 'Geodesic Bio-Dome', 'architecture', 'dome', '#b8dce8', '#687888', 'ind_greenhouse_glass', 1.15, 1.1, 1.15, 0.24, 0.34],
  ['arch_observatory_dome', 'Astronomical Observatory', 'architecture', 'dome', '#e4e8ee', '#98a2ae', 'metal_aluminum_white', 1.05, 1.25, 1.05, 0.36, 0.42],
  ['arch_yurt_nomad', 'Steppe Nomad Yurt', 'architecture', 'dome', '#ece6d8', '#b84232', 'int_linen_warm', 0.62, 0.55, 0.62, 0.9, 0.01],
  ['arch_greenhouse_glass', 'Botanical Glasshouse', 'architecture', 'barn', '#c2e4ee', '#7894a2', 'ind_greenhouse_glass', 0.82, 0.72, 0.9, 0.22, 0.28],
  ['arch_castle_keep', 'Medieval Fortress Keep', 'architecture', 'castle', '#7e8286', '#4a5058', 'stone_castle_ashlar', 1.2, 1.2, 1.2, 0.9, 0.05],
  ['arch_castle_fairytale', 'Bavarian Spire Castle', 'architecture', 'castle', '#ece8dc', '#38629c', 'stone_limestone', 1.15, 1.35, 1.15, 0.78, 0.08],
  ['arch_watchtower_stone', 'Stone Signal Watchtower', 'architecture', 'tower', '#8c887e', '#585650', 'stone_castle_moss', 0.72, 0.85, 0.72, 0.92, 0.03],
  ['arch_watchtower_wood', 'Forest Fire Lookout', 'architecture', 'stilt_hut', '#8a603c', '#583e26', 'wood_oak_natural', 0.82, 1.45, 0.82, 0.86, 0.04],
  ['arch_ranger_tower', 'National Park Ranger Tower', 'architecture', 'stilt_hut', '#7c5838', '#46643c', 'wood_cedar_red', 0.86, 1.35, 0.86, 0.84, 0.05],
  ['arch_clock_tower', 'Civic Stone Clock Tower', 'architecture', 'tower', '#d2c6ae', '#465262', 'stone_limestone', 0.9, 1.25, 0.9, 0.8, 0.08],
  ['arch_artdeco_tower', 'Art Deco Setback Tower', 'architecture', 'tower', '#d6c6a2', '#d8b254', 'facade_artdeco_gold', 1.45, 1.85, 1.45, 0.48, 0.24],
  ['arch_brutalist_block', 'Brutalist Concrete Tower', 'architecture', 'tower', '#92969c', '#585e66', 'facade_brutalist_rib', 1.55, 1.45, 1.35, 0.86, 0.06],
  ['arch_radio_tower', 'Broadcast Relay Tower', 'architecture', 'pylon', '#d63e34', '#f0f2f5', 'metal_oxidized_iron', 0.95, 1.65, 0.95, 0.52, 0.58],
  ['arch_water_tower_wood', 'Rooftop Timber Water Tower', 'architecture', 'stilt_hut', '#8c6848', '#524438', 'wood_barn_weathered', 0.65, 1.15, 0.65, 0.86, 0.08],
  ['arch_water_tower_steel', 'Municipal Steel Water Tower', 'architecture', 'silo', '#98b4cc', '#6c8296', 'metal_galvanized', 0.88, 1.25, 0.88, 0.48, 0.54],
  ['arch_mosque_dome', 'Grand Domed Mosque', 'architecture', 'mosque', '#e6dec8', '#3c84a8', 'stone_travertine', 1.15, 1.15, 1.15, 0.78, 0.08],
  ['arch_minaret_tower', 'Carved Stone Minaret', 'architecture', 'lighthouse', '#dec696', '#b89454', 'stone_sandstone_gold', 0.65, 1.25, 0.65, 0.84, 0.05],
  ['arch_chapel_white', 'Countryside White Chapel', 'architecture', 'tower', '#f0f2f4', '#465260', 'wood_clapboard_white', 0.88, 0.82, 1.15, 0.78, 0.04],
  ['arch_chapel_dome', 'Santorini Blue-Dome Chapel', 'architecture', 'mosque', '#f4f6fa', '#2868b8', 'brick_stucco_white', 0.78, 0.76, 0.78, 0.76, 0.06],
  ['arch_gothic_chapel', 'Gothic Stone Abbey', 'architecture', 'castle', '#b4ac9c', '#4a525c', 'facade_gothic_tracery', 0.95, 1.25, 1.15, 0.84, 0.05],
  ['arch_mayan_pyramid', 'Stepped Jungle Pyramid', 'architecture', 'pyramid', '#9a9688', '#4e6c42', 'stone_castle_moss', 1.25, 1.25, 1.25, 0.92, 0.02],
  ['arch_ziggurat_stepped', 'Mesopotamian Ziggurat', 'architecture', 'pyramid', '#cfa46e', '#a47846', 'stone_sandstone_gold', 1.3, 1.15, 1.3, 0.9, 0.02],
  ['arch_glass_pyramid', 'Louvre Glass Pyramid', 'architecture', 'pyramid', '#96cce4', '#4a6678', 'facade_glass_sky', 1.1, 1.05, 1.1, 0.16, 0.42],
  ['arch_stilt_hut', 'Coastal Bamboo Stilt Hut', 'architecture', 'stilt_hut', '#b8945c', '#8c6c3c', 'wood_bamboo_slat', 0.95, 0.95, 0.95, 0.88, 0.02],
  ['arch_tiki_pavilion', 'Tropical Tiki Pavilion', 'architecture', 'stilt_hut', '#c6a264', '#987640', 'roof_thatch_reed', 1.05, 0.88, 1.05, 0.9, 0.02],
  ['arch_boat_shed', 'Harbor Timber Boathouse', 'architecture', 'barn', '#5c7894', '#eceef2', 'wood_clapboard_blue', 0.72, 0.68, 0.82, 0.82, 0.05],
  ['arch_villa_mediterranean', 'Tuscan Courtyard Villa', 'architecture', 'modern_house', '#e2b678', '#c05e3c', 'brick_stucco_ochre', 1.1, 1.0, 1.1, 0.84, 0.03],
  ['arch_winery_hall', 'Hillside Winery Estate', 'architecture', 'barn', '#dcd0b4', '#b85c3a', 'stone_travertine', 1.15, 0.92, 1.15, 0.84, 0.04],
  ['arch_villa_modern', 'Cantilever Modern Villa', 'architecture', 'modern_house', '#eef0f4', '#465260', 'facade_modern_white', 1.1, 1.05, 1.1, 0.56, 0.14],
  ['arch_rowhouse_victorian', 'Victorian Townhouse', 'architecture', 'modern_house', '#a45646', '#e8e4da', 'facade_georgian_brick', 0.85, 1.25, 0.95, 0.8, 0.05],
  ['arch_rowhouse_canal', 'Amsterdam Canal House', 'architecture', 'modern_house', '#7a3c32', '#eceae4', 'brick_clinker', 0.76, 1.35, 0.92, 0.76, 0.06],
  ['arch_rowhouse_brownstone', 'NYC Brownstone Walkup', 'architecture', 'modern_house', '#7c5444', '#563c30', 'facade_brownstone_win', 0.88, 1.3, 0.98, 0.84, 0.04],
  ['arch_factory_smokestack', 'Smokestack Foundry', 'architecture', 'warehouse', '#864234', '#525860', 'brick_industrial', 1.15, 1.15, 1.15, 0.84, 0.14],
  ['arch_warehouse_hangar', 'Aviation Steel Hangar', 'architecture', 'warehouse', '#98a2ac', '#58626c', 'metal_corrugated_silver', 1.3, 0.95, 1.3, 0.52, 0.58],
  ['arch_covered_bridge', 'New England Covered Bridge', 'architecture', 'bridge', '#96362c', '#5c4a3c', 'wood_barn_red', 1.0, 1.0, 1.0, 0.86, 0.03],
  ['arch_triumphal_arch', 'Grand Triumphal Arch', 'architecture', 'archway', '#dfd6c2', '#b8ae98', 'stone_limestone', 1.15, 1.15, 1.15, 0.84, 0.04],
  ['arch_obelisk_stone', 'Ancient Granite Obelisk', 'architecture', 'monument', '#c8b490', '#9c8664', 'stone_sandstone_gold', 1.25, 1.85, 1.25, 0.84, 0.04],
  ['arch_stadium_arena', 'Open-Air Sports Stadium', 'architecture', 'stadium', '#cbd2da', '#3c8452', 'stone_concrete_precast', 1.35, 1.15, 1.35, 0.72, 0.16],
  ['arch_glass_conservatory', 'Royal Palm Conservatory', 'architecture', 'dome', '#d4eef6', '#4a7c66', 'ind_greenhouse_glass', 1.3, 1.05, 1.3, 0.2, 0.34],
  ['arch_alpine_lodge', 'Timber Ski Resort Lodge', 'architecture', 'chalet', '#7c5032', '#dce6f0', 'wood_log_cabin', 1.35, 1.15, 1.35, 0.82, 0.04],
  ['arch_solar_station', 'Solar Thermal Tower', 'architecture', 'tower', '#e2e8f0', '#38bdf8', 'metal_aluminum_white', 0.85, 1.55, 0.85, 0.36, 0.48],
  ['arch_harbor_crane', 'Port Container Crane', 'architecture', 'pylon', '#d85428', '#384048', 'metal_oxidized_iron', 1.35, 1.45, 1.35, 0.56, 0.54],
  ['arch_marina_club', 'Waterfront Marina Club', 'architecture', 'modern_house', '#e8ecf0', '#2e689c', 'wood_clapboard_white', 1.15, 0.95, 1.15, 0.76, 0.06],

  // ===================== 2. FLORA, TREES & GEOLOGY (66) =====================
  ['tree_oak_grand', 'Grand Temperate Oak', 'nature', 'tree_deciduous', '#447c36', '#5e4632', 'foliage_oak', 1.15, 1.15, 1.15, 0.88, 0.01],
  ['tree_oak_gnarled', 'Ancient Gnarled Oak', 'nature', 'tree_deciduous', '#3a6c2e', '#4c3828', 'foliage_oak', 1.35, 1.05, 1.35, 0.9, 0.01],
  ['tree_maple_crimson', 'Crimson Autumn Maple', 'nature', 'tree_deciduous', '#c83e26', '#604230', 'foliage_autumn_red', 1.1, 1.12, 1.1, 0.86, 0.01],
  ['tree_maple_amber', 'Amber Sugar Maple', 'nature', 'tree_deciduous', '#df7628', '#604230', 'foliage_autumn_red', 1.08, 1.1, 1.08, 0.86, 0.01],
  ['tree_aspen_gold', 'Golden Quaking Aspen', 'nature', 'tree_deciduous', '#e2ae2c', '#dedad0', 'foliage_autumn_gold', 0.88, 1.28, 0.88, 0.84, 0.01],
  ['tree_birch_silver', 'Silver White Birch', 'nature', 'tree_deciduous', '#649a42', '#e6e2da', 'bark_birch', 0.86, 1.18, 0.86, 0.86, 0.01],
  ['tree_sakura_bloom', 'Blooming Sakura Cherry', 'nature', 'tree_deciduous', '#f6aac4', '#5c4238', 'foliage_sakura', 1.12, 1.0, 1.12, 0.84, 0.01],
  ['tree_sakura_white', 'Snow-White Cherry Tree', 'nature', 'tree_deciduous', '#fae6ee', '#5c4238', 'foliage_sakura', 1.05, 0.96, 1.05, 0.84, 0.01],
  ['tree_willow_weeping', 'Weeping River Willow', 'nature', 'tree_deciduous', '#62a046', '#5e4a38', 'foliage_oak', 1.32, 1.05, 1.32, 0.86, 0.01],
  ['tree_olive_gnarled', 'Mediterranean Olive Tree', 'nature', 'tree_deciduous', '#7c9258', '#6c5a46', 'foliage_acacia', 0.92, 0.82, 0.92, 0.88, 0.01],
  ['tree_kapok_giant', 'Rainforest Giant Kapok', 'nature', 'tree_acacia', '#2b7438', '#524030', 'foliage_oak', 1.65, 1.85, 1.65, 0.86, 0.01],
  ['tree_baobab_ancient', 'Madagascar Giant Baobab', 'nature', 'tree_acacia', '#7e6650', '#6a843c', 'bark_oak', 1.55, 1.5, 1.55, 0.92, 0.01],
  ['tree_acacia_umbrella', 'Savanna Umbrella Acacia', 'nature', 'tree_acacia', '#7e9644', '#5c4834', 'foliage_acacia', 1.25, 1.05, 1.25, 0.88, 0.01],
  ['tree_dragonblood', 'Socotra Dragonblood Tree', 'nature', 'tree_acacia', '#4e7c44', '#866c56', 'foliage_acacia', 1.05, 0.95, 1.05, 0.88, 0.01],
  ['tree_pine_tall', 'Alpine Douglas Fir', 'nature', 'tree_conifer', '#2a5c38', '#543c2a', 'foliage_pine', 1.05, 1.35, 1.05, 0.88, 0.01],
  ['tree_pine_snow', 'Snow-Laden Spruce', 'nature', 'tree_conifer', '#c8dce8', '#2a5238', 'terrain_snow_powder', 1.05, 1.3, 1.05, 0.8, 0.02],
  ['tree_redwood_colossal', 'Colossal Coastal Redwood', 'nature', 'tree_conifer', '#265434', '#7c422c', 'bark_redwood', 1.75, 2.8, 1.75, 0.9, 0.01],
  ['tree_cedar_blue', 'Blue Atlas Cedar', 'nature', 'tree_conifer', '#4c7c78', '#5a4434', 'foliage_pine', 1.15, 1.22, 1.15, 0.88, 0.01],
  ['tree_cypress_italian', 'Tuscan Tall Cypress', 'nature', 'tree_cypress', '#365c34', '#523c2c', 'foliage_cypress', 0.95, 1.25, 0.95, 0.88, 0.01],
  ['tree_cypress_bald', 'Swamp Bald Cypress', 'nature', 'tree_cypress', '#4a6c3c', '#624c38', 'foliage_cypress', 1.2, 1.35, 1.2, 0.88, 0.01],
  ['tree_palm_coconut', 'Tropical Coconut Palm', 'nature', 'tree_palm', '#4a8e36', '#887056', 'foliage_palm', 1.1, 1.2, 1.1, 0.84, 0.02],
  ['tree_palm_date', 'Desert Oasis Date Palm', 'nature', 'tree_palm', '#5a8a40', '#8c7252', 'foliage_palm', 1.05, 1.12, 1.05, 0.86, 0.02],
  ['tree_palm_royal', 'Boulevard Royal Palm', 'nature', 'tree_palm', '#3e8432', '#9e9688', 'foliage_palm', 1.0, 1.4, 1.0, 0.84, 0.02],
  ['tree_bamboo_clump', 'Jade Bamboo Clump', 'nature', 'tree_bamboo', '#5c9c42', '#7cb854', 'foliage_bamboo', 1.0, 1.05, 1.0, 0.82, 0.02],
  ['tree_bamboo_tall', 'Giant Moso Bamboo Grove', 'nature', 'tree_bamboo', '#4e8e38', '#74b04e', 'foliage_bamboo', 1.25, 1.55, 1.25, 0.82, 0.02],
  ['tree_mangrove_arch', 'Stilt-Root Mangrove', 'nature', 'tree_acacia', '#386e34', '#64503c', 'foliage_oak', 1.15, 0.92, 1.15, 0.88, 0.01],
  ['flora_dead_snag', 'Weathered Dead Snag', 'nature', 'tree_cactus', '#7c6e60', '#584c40', 'wood_driftwood', 0.95, 1.25, 0.95, 0.94, 0.01],
  ['flora_cactus_saguaro', 'Giant Saguaro Cactus', 'nature', 'tree_cactus', '#488246', '#325c30', 'foliage_cactus', 1.0, 1.15, 1.0, 0.82, 0.02],
  ['flora_cactus_barrel', 'Golden Barrel Cactus', 'nature', 'flora_cluster', '#528c44', '#d8c454', 'foliage_cactus', 0.65, 0.72, 0.65, 0.84, 0.02],
  ['flora_cactus_prickly', 'Prickly Pear Patch', 'nature', 'flora_cluster', '#568c4a', '#df6c48', 'foliage_cactus', 0.82, 0.65, 0.82, 0.84, 0.02],
  ['flora_agave_rosette', 'Blue Desert Agave', 'nature', 'flora_cluster', '#5e8c84', '#3c625c', 'foliage_cactus', 0.85, 0.62, 0.85, 0.82, 0.02],
  ['flora_fern_giant', 'Woodland Giant Fern', 'nature', 'flora_cluster', '#3c7e38', '#285a26', 'foliage_oak', 1.05, 0.78, 1.05, 0.86, 0.01],
  ['flora_mushroom_grove', 'Forest Mushroom Cluster', 'nature', 'flora_cluster', '#d8523e', '#f0e6d2', 'stone_travertine', 0.72, 0.85, 0.72, 0.78, 0.02],
  ['flora_mushroom_biolum', 'Glowing Spore Mushrooms', 'nature', 'flora_cluster', '#38d8c8', '#1c7c9c', 'alien_biolum_soil', 0.85, 0.95, 0.85, 0.42, 0.12],
  ['flora_lavender_row', 'Provence Lavender Hedge', 'nature', 'flora_cluster', '#7e5cb8', '#527842', 'terrain_lavender_rows', 1.4, 0.65, 0.9, 0.88, 0.01],
  ['flora_tulip_cluster', 'Vibrant Tulip Bed', 'nature', 'flora_cluster', '#e0485c', '#f0c038', 'terrain_tulip_stripes', 1.15, 0.55, 1.15, 0.84, 0.01],
  ['flora_sunflower_patch', 'Golden Sunflower Patch', 'nature', 'flora_cluster', '#e8b82e', '#4c7c34', 'foliage_autumn_gold', 1.1, 0.95, 1.1, 0.84, 0.01],
  ['flora_reeds_cluster', 'Marsh Cattail Reeds', 'nature', 'tree_bamboo', '#6c8844', '#5c422c', 'terrain_cypress_bayou', 0.75, 0.45, 0.75, 0.9, 0.01],
  ['flora_hedgerow_box', 'Trimmed Garden Hedgerow', 'nature', 'container', '#3c7434', '#285224', 'foliage_oak', 0.65, 0.48, 0.95, 0.88, 0.01],
  ['flora_wildflower_tuft', 'Alpine Wildflower Tuft', 'nature', 'flora_cluster', '#e8c448', '#5c9442', 'terrain_alpine_grass', 0.9, 0.48, 0.9, 0.86, 0.01],
  ['geo_moss_boulder', 'Mossy Woodland Boulder', 'nature', 'rock_boulder', '#687460', '#4a6440', 'stone_castle_moss', 1.1, 1.0, 1.1, 0.94, 0.02],
  ['geo_granite_outcrop', 'Granite Crag Outcrop', 'nature', 'rock_boulder', '#84888e', '#62666c', 'stone_granite_grey', 1.45, 1.3, 1.45, 0.9, 0.04],
  ['geo_limestone_outcrop', 'Karst Limestone Tor', 'nature', 'rock_boulder', '#c4bca8', '#9c9482', 'stone_limestone', 1.35, 1.25, 1.35, 0.9, 0.02],
  ['geo_zen_rock_cluster', 'Zen Garden Stone Trio', 'nature', 'rock_boulder', '#74787a', '#585c5e', 'stone_slate_dark', 0.82, 0.78, 0.82, 0.88, 0.04],
  ['geo_river_cobble_pile', 'Smooth Riverbank Stones', 'nature', 'rock_boulder', '#7c807e', '#5e6260', 'terrain_riverbed', 0.88, 0.52, 0.88, 0.74, 0.06],
  ['geo_cairn_stack', 'Alpine Trail Stone Cairn', 'nature', 'monument', '#8c8a84', '#686660', 'stone_granite_grey', 0.55, 0.45, 0.55, 0.92, 0.03],
  ['geo_driftwood_log', 'Bleached Driftwood Trunk', 'nature', 'container', '#a8a094', '#867e72', 'wood_driftwood', 0.42, 0.35, 0.9, 0.92, 0.01],
  ['geo_basalt_hex_cluster', 'Hexagonal Basalt Columns', 'nature', 'rock_hex', '#3c4048', '#262a30', 'stone_basalt_hex', 1.45, 1.65, 1.45, 0.84, 0.12],
  ['geo_karst_spire', 'Guilin Limestone Spire', 'nature', 'rock_spire', '#6c7668', '#466c3e', 'stone_karst_grey', 1.75, 2.25, 1.75, 0.9, 0.03],
  ['geo_hoodoo_spire', 'Painted Badlands Hoodoo', 'nature', 'rock_spire', '#c86c44', '#df9c62', 'stone_canyon_red', 1.25, 1.45, 1.25, 0.9, 0.02],
  ['geo_terrace_mesa_rock', 'Layered Red-Rock Butte', 'nature', 'pyramid', '#bc5a38', '#df8e56', 'stone_canyon_ochre', 1.55, 1.35, 1.55, 0.92, 0.02],
  ['geo_natural_arch', 'Natural Sandstone Arch', 'nature', 'rock_arch', '#c86c42', '#9e4a28', 'stone_canyon_red', 1.45, 1.45, 1.45, 0.9, 0.02],
  ['geo_sea_stack', 'Coastal Basalt Sea Stack', 'nature', 'rock_spire', '#585c62', '#3c4046', 'stone_slate_dark', 1.6, 1.8, 1.6, 0.88, 0.06],
  ['geo_chalk_pillar', 'White Chalk Sea Needle', 'nature', 'rock_spire', '#ecebe4', '#d0cec4', 'stone_chalk_white', 1.35, 1.9, 1.35, 0.9, 0.01],
  ['geo_crystal_quartz', 'Amethyst Crystal Cluster', 'nature', 'rock_crystal', '#9466de', '#d8bcff', 'stone_quartz_crystal', 1.25, 1.45, 1.25, 0.22, 0.26],
  ['geo_crystal_emerald', 'Emerald Geode Spire', 'nature', 'rock_crystal', '#28be84', '#94f8d2', 'stone_emerald_crystal', 1.2, 1.4, 1.2, 0.22, 0.26],
  ['geo_crystal_ice', 'Glacial Blue Crystal', 'nature', 'rock_crystal', '#88d4f4', '#dcf4ff', 'terrain_glacier_ice', 1.3, 1.55, 1.3, 0.18, 0.16],
  ['geo_iceberg_jagged', 'Tabular Arctic Iceberg', 'nature', 'rock_spire', '#d4ecfa', '#84c0e4', 'terrain_pack_ice', 2.2, 1.6, 2.2, 0.28, 0.1],
  ['geo_glacier_serac', 'Blue Glacier Ice Serac', 'nature', 'rock_hex', '#8ecce8', '#d4f0fc', 'terrain_glacier_ice', 1.6, 1.85, 1.6, 0.22, 0.12],
  ['geo_volcanic_vent', 'Sulfur Geyser Cone', 'nature', 'rock_spire', '#c8be5c', '#58524a', 'terrain_sulfur_crust', 1.15, 0.85, 1.15, 0.86, 0.06],
  ['geo_lava_fumarole', 'Glowing Magma Fumarole', 'nature', 'rock_spire', '#3a3638', '#ff5a1f', 'terrain_lava_crust', 1.25, 1.05, 1.25, 0.84, 0.12],
  ['geo_coral_reef_fan', 'Coral Atoll Reef Mound', 'nature', 'flora_cluster', '#e87872', '#68d4c8', 'terrain_coral_sand', 1.45, 0.95, 1.45, 0.82, 0.04],
  ['geo_termite_mound', 'Savanna Clay Spire', 'nature', 'rock_spire', '#b6683c', '#8e4c28', 'terrain_red_clay', 0.65, 0.55, 0.65, 0.94, 0.01],
  ['geo_obsidian_shard', 'Obsidian Volcanic Shard', 'nature', 'rock_crystal', '#22242c', '#5a6680', 'stone_obsidian', 1.35, 1.65, 1.35, 0.18, 0.28],
  ['geo_meteor_crater_rock', 'Meteorite Iron Boulder', 'nature', 'rock_boulder', '#4c4848', '#8a5c46', 'metal_corten_rust', 1.2, 1.0, 1.2, 0.72, 0.48],
  ['geo_standing_stone', 'Ancient Megalith Ring', 'nature', 'rock_hex', '#888a86', '#626460', 'stone_castle_moss', 1.3, 1.4, 1.3, 0.92, 0.03],

  // ===================== 3. VEHICLES, BOATS & MACHINERY (46) =====================
  ['veh_sedan_modern', 'Modern Electric Sedan', 'vehicles', 'car_sedan', '#e2e8f0', '#1e293b', 'metal_aluminum_white', 1.0, 1.0, 1.0, 0.26, 0.62],
  ['veh_sedan_vintage', 'Classic Vintage Sedan', 'vehicles', 'car_sedan', '#3b749c', '#dce2e8', 'metal_chrome', 1.02, 1.08, 1.05, 0.3, 0.58],
  ['veh_hatchback_compact', 'Compact City Hatchback', 'vehicles', 'car_sedan', '#ef4444', '#1e293b', 'metal_aluminum_white', 0.92, 1.04, 0.84, 0.28, 0.55],
  ['veh_coupe_sport', 'Aerodynamic Sports Coupe', 'vehicles', 'car_sedan', '#eab308', '#111827', 'metal_chrome', 1.06, 0.86, 1.02, 0.18, 0.72],
  ['veh_suv_explorer', 'All-Terrain Safari SUV', 'vehicles', 'car_sedan', '#3f6246', '#1e293b', 'metal_matte_black', 1.08, 1.25, 1.1, 0.34, 0.48],
  ['veh_pickup_classic', 'Rural Utility Pickup', 'vehicles', 'car_truck', '#2563eb', '#94a3b8', 'metal_galvanized', 0.86, 0.78, 0.74, 0.36, 0.52],
  ['veh_van_delivery', 'Urban Delivery Van', 'vehicles', 'car_truck', '#f1f5f9', '#334155', 'metal_aluminum_white', 0.88, 0.88, 0.78, 0.38, 0.42],
  ['veh_van_camper', 'Overland Camper Van', 'vehicles', 'car_bus', '#e8dec8', '#3c7a62', 'metal_aluminum_white', 0.84, 0.86, 0.62, 0.4, 0.36],
  ['veh_police_cruiser', 'Metro Police Cruiser', 'vehicles', 'car_sedan', '#1e293b', '#f8fafc', 'metal_aluminum_dark', 1.02, 1.04, 1.04, 0.24, 0.64],
  ['veh_taxi_yellow', 'Yellow City Cab', 'vehicles', 'car_sedan', '#facc15', '#18181b', 'metal_brass_gold', 1.0, 1.02, 1.02, 0.28, 0.52],
  ['veh_ambulance', 'Emergency Ambulance', 'vehicles', 'car_truck', '#f8fafc', '#dc2626', 'metal_aluminum_white', 0.94, 0.96, 0.82, 0.34, 0.42],
  ['veh_fire_engine', 'Ladder Fire Engine', 'vehicles', 'car_truck', '#dc2626', '#cbd5e1', 'metal_oxidized_iron', 1.05, 1.12, 1.15, 0.32, 0.56],
  ['veh_truck_box', 'Logistics Box Truck', 'vehicles', 'car_truck', '#e2e8f0', '#475569', 'metal_aluminum_white', 1.04, 1.1, 1.06, 0.42, 0.44],
  ['veh_truck_semi', 'Long-Haul Semi Tractor', 'vehicles', 'car_truck', '#b91c1c', '#cbd5e1', 'metal_brushed_steel', 1.12, 1.24, 1.35, 0.36, 0.62],
  ['veh_truck_dump', 'Quarry Dump Truck', 'vehicles', 'car_truck', '#d97706', '#374151', 'ind_hazard_stripe', 1.15, 1.18, 1.05, 0.52, 0.48],
  ['veh_truck_tanker', 'Fuel Tanker Truck', 'vehicles', 'car_truck', '#cbd5e1', '#1e293b', 'metal_chrome', 1.06, 1.12, 1.25, 0.24, 0.78],
  ['veh_bus_school', 'Yellow School Bus', 'vehicles', 'car_bus', '#eab308', '#18181b', 'metal_brass_gold', 1.0, 1.02, 1.05, 0.38, 0.44],
  ['veh_bus_city', 'Articulated City Bus', 'vehicles', 'car_bus', '#2563eb', '#e2e8f0', 'metal_aluminum_white', 1.02, 1.04, 1.15, 0.36, 0.46],
  ['veh_bus_double_decker', 'London Double-Decker Bus', 'vehicles', 'car_bus', '#dc2626', '#1e293b', 'metal_oxidized_iron', 1.02, 1.42, 1.02, 0.36, 0.48],
  ['veh_bus_coach', 'Intercity Tour Coach', 'vehicles', 'car_bus', '#f8fafc', '#0284c7', 'metal_aluminum_white', 1.02, 1.18, 1.18, 0.3, 0.52],
  ['veh_tram_city', 'Historic Streetcar Tram', 'vehicles', 'car_bus', '#d97706', '#fef3c7', 'metal_brass_gold', 0.95, 1.12, 1.12, 0.38, 0.48],
  ['veh_train_freight', 'Freight Rail Boxcar', 'vehicles', 'container', '#8c3c2e', '#3c4048', 'ind_container_red', 1.2, 1.35, 2.2, 0.62, 0.42],
  ['veh_tractor_red', 'Farm Utility Tractor', 'vehicles', 'machinery', '#c82e26', '#18181b', 'metal_oxidized_iron', 0.85, 0.88, 0.88, 0.44, 0.48],
  ['veh_harvester_combine', 'Grain Combine Harvester', 'vehicles', 'machinery', '#16a34a', '#facc15', 'metal_corrugated_green', 1.28, 1.25, 1.35, 0.46, 0.46],
  ['veh_excavator', 'Hydraulic Excavator', 'vehicles', 'machinery', '#eab308', '#27272a', 'ind_hazard_stripe', 1.15, 1.2, 1.2, 0.48, 0.54],
  ['veh_bulldozer', 'Tracked Bulldozer', 'vehicles', 'machinery', '#d97706', '#27272a', 'ind_hazard_stripe', 1.2, 1.05, 1.1, 0.52, 0.56],
  ['veh_forklift', 'Warehouse Forklift', 'vehicles', 'machinery', '#f97316', '#1e293b', 'ind_hazard_stripe', 0.62, 0.72, 0.65, 0.48, 0.52],
  ['veh_snowmobile', 'Arctic Tracked Snowmobile', 'vehicles', 'car_sedan', '#ef4444', '#18181b', 'metal_matte_black', 0.58, 0.62, 0.68, 0.38, 0.46],
  ['veh_atv_dune', 'Desert Dune Buggy', 'vehicles', 'car_sedan', '#f97316', '#1e293b', 'metal_matte_black', 0.68, 0.68, 0.62, 0.42, 0.46],
  ['veh_boat_sailboat', 'White Sloop Sailboat', 'vehicles', 'boat_sail', '#f8fafc', '#1d4ed8', 'metal_turbine_white', 1.0, 1.05, 1.0, 0.38, 0.16],
  ['veh_boat_catamaran', 'Twin-Hull Catamaran', 'vehicles', 'boat_sail', '#f1f5f9', '#0ea5e9', 'metal_turbine_white', 1.45, 1.15, 1.1, 0.36, 0.18],
  ['veh_boat_yacht', 'Luxury Motor Yacht', 'vehicles', 'boat_hull', '#f8fafc', '#0f172a', 'metal_turbine_white', 1.35, 1.35, 1.55, 0.24, 0.34],
  ['veh_boat_fishing', 'Coastal Fishing Trawler', 'vehicles', 'boat_hull', '#2e5c8a', '#d85038', 'metal_riveted_hull', 1.05, 1.1, 1.12, 0.62, 0.36],
  ['veh_boat_trawler', 'Deep-Sea Cargo Trawler', 'vehicles', 'boat_hull', '#3d4c5c', '#c83e2c', 'metal_riveted_hull', 1.4, 1.3, 1.65, 0.64, 0.44],
  ['veh_boat_tugboat', 'Harbor Salvage Tugboat', 'vehicles', 'boat_hull', '#b91c1c', '#facc15', 'metal_oxidized_iron', 1.05, 1.2, 0.92, 0.58, 0.42],
  ['veh_boat_barge', 'River Container Barge', 'vehicles', 'boat_hull', '#475569', '#b4342c', 'ind_container_red', 1.6, 0.85, 2.2, 0.66, 0.48],
  ['veh_boat_speedboat', 'Offshore Speedboat', 'vehicles', 'boat_hull', '#0ea5e9', '#f8fafc', 'metal_chrome', 0.72, 0.62, 0.78, 0.22, 0.48],
  ['veh_boat_kayak', 'Expedition River Kayak', 'vehicles', 'boat_hull', '#f59e0b', '#1e293b', 'ind_tarp_blue', 0.32, 0.26, 0.48, 0.46, 0.14],
  ['veh_boat_houseboat', 'Bayou Timber Houseboat', 'vehicles', 'boat_hull', '#a87c52', '#4c7864', 'wood_teak_deck', 1.12, 1.25, 1.15, 0.78, 0.08],
  ['veh_seaplane', 'Floatplane Bush Seaplane', 'vehicles', 'aircraft', '#facc15', '#1d4ed8', 'metal_aircraft_skin', 1.0, 1.0, 1.0, 0.34, 0.58],
  ['veh_plane_bush', 'Single-Prop Bush Plane', 'vehicles', 'aircraft', '#dc2626', '#f8fafc', 'metal_aircraft_skin', 0.95, 0.92, 0.95, 0.36, 0.54],
  ['veh_plane_biplane', 'Vintage Stunt Biplane', 'vehicles', 'aircraft', '#d97706', '#7c2d12', 'metal_aircraft_skin', 0.88, 0.98, 0.85, 0.42, 0.46],
  ['veh_jet_business', 'Private Business Jet', 'vehicles', 'aircraft', '#f8fafc', '#1e3a8a', 'metal_aircraft_skin', 1.35, 1.15, 1.45, 0.22, 0.68],
  ['veh_helicopter_utility', 'Twin-Blade Utility Chopper', 'vehicles', 'aircraft', '#334155', '#f59e0b', 'metal_aluminum_dark', 0.92, 1.05, 0.88, 0.38, 0.56],
  ['veh_airship_gondola', 'Scenic Dirigible Blimp', 'vehicles', 'boat_hull', '#e2e8f0', '#2563eb', 'metal_turbine_white', 1.6, 1.8, 2.1, 0.44, 0.22],
  ['veh_rv_motorhome', 'Highway Touring Motorhome', 'vehicles', 'car_bus', '#f8fafc', '#b45309', 'metal_aluminum_white', 0.96, 1.04, 0.96, 0.38, 0.34],

  // ===================== 4. STREET, RURAL & SCENIC PROPS (50) =====================
  ['prop_lamp_victorian', 'Victorian Cast-Iron Lamp', 'props', 'lamp_post', '#272b30', '#fef08a', 'metal_cast_iron', 0.95, 0.95, 0.95, 0.54, 0.62],
  ['prop_lamp_modern', 'Modern LED Streetlight', 'props', 'lamp_post', '#64748b', '#e0f2fe', 'metal_brushed_steel', 1.0, 1.15, 1.0, 0.4, 0.68],
  ['prop_lantern_stone', 'Japanese Stone Toro Lantern', 'props', 'monument', '#949088', '#fde68a', 'stone_granite_grey', 0.48, 0.32, 0.48, 0.9, 0.04],
  ['prop_bus_shelter', 'Glass Transit Bus Shelter', 'props', 'shelter', '#475569', '#bae6fd', 'metal_brushed_steel', 1.0, 1.0, 1.0, 0.36, 0.58],
  ['prop_phone_booth_red', 'Red Telephone Kiosk', 'props', 'container', '#c82424', '#1e293b', 'metal_oxidized_iron', 0.45, 0.95, 0.18, 0.38, 0.48],
  ['prop_vending_machine', 'Illuminated Vending Kiosk', 'props', 'container', '#e2e8f0', '#38bdf8', 'metal_aluminum_white', 0.48, 0.82, 0.16, 0.34, 0.42],
  ['prop_bike_rack', 'Municipal Bicycle Rack', 'props', 'solar_panel', '#475569', '#94a3b8', 'metal_galvanized', 0.82, 0.55, 0.65, 0.42, 0.72],
  ['prop_park_fountain', 'Tiered Stone Park Fountain', 'props', 'fountain', '#d4cec2', '#38bdf8', 'stone_limestone', 1.05, 1.05, 1.05, 0.72, 0.08],
  ['prop_statue_classical', 'Classical Plinth Statue', 'props', 'monument', '#88948a', '#c8c2b4', 'metal_copper_patina', 0.72, 0.62, 0.72, 0.64, 0.38],
  ['prop_sculpture_modern', 'Modern Steel Plaza Sculpture', 'props', 'rock_crystal', '#c84a28', '#e2e8f0', 'metal_corten_rust', 0.85, 1.1, 0.85, 0.52, 0.58],
  ['prop_picnic_table', 'Timber Park Picnic Table', 'props', 'shelter', '#9c6e44', '#6e4c2e', 'wood_oak_natural', 0.62, 0.38, 0.72, 0.84, 0.03],
  ['prop_bbq_grill', 'Park Charcoal Grill Stand', 'props', 'fountain', '#2c3036', '#747a82', 'metal_cast_iron', 0.32, 0.42, 0.32, 0.62, 0.64],
  ['prop_camp_tent_dome', 'Expedition Dome Tent', 'props', 'dome', '#f59e0b', '#1e293b', 'ind_tarp_blue', 0.42, 0.36, 0.42, 0.78, 0.04],
  ['prop_camp_tent_aframe', 'Canvas A-Frame Tent', 'props', 'tent', '#d8ccb4', '#8c6844', 'int_linen_warm', 0.92, 0.88, 1.15, 0.88, 0.02],
  ['prop_campfire_stone', 'Stone Ring Campfire', 'props', 'fountain', '#686660', '#f97316', 'stone_castle_ashlar', 0.36, 0.24, 0.36, 0.92, 0.04],
  ['prop_hay_bale_round', 'Rolled Golden Hay Bale', 'props', 'silo', '#d4ae54', '#a88432', 'terrain_farmland_crop', 0.45, 0.16, 0.45, 0.96, 0.01],
  ['prop_wooden_fence', 'Split-Rail Ranch Fence', 'props', 'container', '#8c6844', '#684a2e', 'wood_barn_weathered', 0.14, 0.45, 1.35, 0.9, 0.02],
  ['prop_stone_wall', 'Dry-Stone Field Wall', 'props', 'container', '#a69e8c', '#7c7464', 'stone_drywall', 0.35, 0.48, 1.35, 0.94, 0.02],
  ['prop_power_pylon', 'High-Voltage Grid Pylon', 'props', 'pylon', '#94a3b8', '#64748b', 'metal_galvanized', 1.0, 1.15, 1.0, 0.48, 0.72],
  ['prop_wind_turbine', 'Modern Wind Power Turbine', 'props', 'wind_turbine', '#eef2f6', '#cbd5e1', 'ind_turbine_white', 1.15, 1.25, 1.15, 0.36, 0.22],
  ['prop_solar_array', 'Utility Photovoltaic Array', 'props', 'solar_panel', '#1d3b6b', '#cbd5e1', 'ind_solar_panel', 1.35, 1.1, 1.35, 0.2, 0.56],
  ['prop_shipping_container', 'Intermodal Cargo Container', 'props', 'container', '#b4342c', '#88241c', 'ind_container_red', 1.0, 1.0, 1.0, 0.58, 0.46],
  ['prop_container_blue', 'Blue Intermodal Container', 'props', 'container', '#2a6ca0', '#1c4c74', 'ind_container_blue', 1.0, 1.0, 1.0, 0.58, 0.46],
  ['prop_container_green', 'Green Intermodal Container', 'props', 'container', '#286c4c', '#1a4a34', 'ind_container_green', 1.0, 1.0, 1.0, 0.58, 0.46],
  ['prop_container_orange', 'Orange Intermodal Container', 'props', 'container', '#d46a24', '#9e4c16', 'ind_container_orange', 1.0, 1.0, 1.0, 0.58, 0.46],
  ['prop_oil_pumpjack', 'Nodding Oil Pumpjack', 'props', 'machinery', '#334155', '#eab308', 'metal_cast_iron', 1.25, 1.45, 1.35, 0.56, 0.62],
  ['prop_satellite_dish', 'Deep-Space Telemetry Dish', 'props', 'fountain', '#e2e8f0', '#64748b', 'metal_aluminum_white', 1.35, 1.65, 1.35, 0.38, 0.52],
  ['prop_radio_mast_small', 'Weather Telemetry Mast', 'props', 'pylon', '#cbd5e1', '#ef4444', 'metal_galvanized', 0.45, 0.72, 0.45, 0.48, 0.68],
  ['prop_playground_slide', 'Park Playground Slide', 'props', 'playground', '#ef4444', '#facc15', 'metal_aluminum_white', 1.0, 1.0, 1.0, 0.48, 0.24],
  ['prop_playground_swing', 'Park Swing Frame', 'props', 'torii', '#2563eb', '#facc15', 'metal_galvanized', 0.72, 0.62, 0.72, 0.46, 0.48],
  ['prop_market_stall', 'Striped Market Stall', 'props', 'shelter', '#c83e34', '#f4efe6', 'ind_tarp_canvas', 0.95, 0.95, 0.95, 0.86, 0.04],
  ['prop_gazebo_park', 'Octagonal Garden Gazebo', 'props', 'stilt_hut', '#eceae2', '#4c5e4e', 'wood_clapboard_white', 0.92, 0.78, 0.92, 0.8, 0.04],
  ['prop_wooden_dock', 'Lakeside Timber Pier', 'props', 'bridge', '#947e66', '#6c5a46', 'wood_boardwalk', 0.72, 0.28, 0.85, 0.88, 0.02],
  ['prop_lifeguard_tower', 'Beach Lifeguard Stand', 'props', 'stilt_hut', '#f8fafc', '#ef4444', 'wood_clapboard_white', 0.62, 0.78, 0.62, 0.78, 0.06],
  ['prop_mailbox_street', 'Blue Street Postbox', 'props', 'container', '#1d4ed8', '#1e293b', 'metal_corrugated_blue', 0.24, 0.48, 0.12, 0.42, 0.52],
  ['prop_totem_pole', 'Carved Cedar Totem Pole', 'props', 'monument', '#8c5a38', '#c83e2c', 'wood_cedar_red', 0.52, 0.95, 0.52, 0.86, 0.02],
  ['prop_stone_shrine', 'Roadside Mossy Shrine', 'props', 'monument', '#989488', '#526c44', 'stone_castle_moss', 0.58, 0.42, 0.58, 0.9, 0.03],
  ['prop_kiosk_news', 'City Newsstand Kiosk', 'props', 'shelter', '#2e5848', '#e8d8b0', 'metal_corrugated_green', 0.88, 0.95, 0.88, 0.72, 0.18],
  ['prop_billboard_highway', 'Highway Steel Billboard', 'props', 'torii', '#334155', '#f8fafc', 'metal_galvanized', 1.45, 1.55, 1.0, 0.46, 0.54],
  ['prop_traffic_gantry', 'Overhead Highway Gantry', 'props', 'torii', '#64748b', '#16a34a', 'metal_galvanized', 2.2, 1.35, 1.0, 0.48, 0.64],
  ['prop_water_fountain', 'Plaza Drinking Fountain', 'props', 'fountain', '#94a3b8', '#cbd5e1', 'stone_granite_grey', 0.32, 0.45, 0.32, 0.56, 0.24],
  ['prop_clock_pillar', 'Street Heritage Clock', 'props', 'lamp_post', '#272b30', '#fef9c3', 'metal_cast_iron', 1.15, 0.88, 1.15, 0.48, 0.62],
  ['prop_planter_concrete', 'Concrete Boulevard Planter', 'props', 'fountain', '#9ca2a8', '#447c38', 'stone_concrete_precast', 0.62, 0.36, 0.62, 0.88, 0.04],
  ['prop_dumpster_alley', 'Industrial Steel Dumpster', 'props', 'container', '#286446', '#1e293b', 'metal_corrugated_green', 0.68, 0.52, 0.38, 0.64, 0.44],
  ['prop_generator_unit', 'Diesel Backup Generator', 'props', 'container', '#d97706', '#334155', 'ind_hazard_stripe', 0.72, 0.68, 0.52, 0.52, 0.54],
  ['prop_water_tank_farm', 'Galvanized Ranch Tank', 'props', 'silo', '#9ca6b0', '#6c747e', 'metal_galvanized', 0.85, 0.32, 0.85, 0.48, 0.64],
  ['prop_scarecrow', 'Farmland Straw Scarecrow', 'props', 'lamp_post', '#b88e48', '#2563eb', 'wood_oak_natural', 0.75, 0.48, 0.75, 0.9, 0.02],
  ['prop_well_stone', 'Village Wishing Well', 'props', 'fountain', '#8c887e', '#7c5234', 'stone_drywall', 0.55, 0.62, 0.55, 0.9, 0.03],
  ['prop_bench_wood', 'Slatted Promenade Bench', 'props', 'container', '#8c5c34', '#272b30', 'wood_oak_natural', 0.32, 0.3, 0.36, 0.82, 0.08],
  ['prop_lantern_festive', 'Festival Paper Lantern Arch', 'props', 'torii', '#dc2626', '#facc15', 'ind_tarp_canvas', 0.95, 0.88, 0.95, 0.76, 0.04],
];

export const MODEL_CATALOG: readonly ProceduralModelSpec[] = RAW_MODELS.map((row, idx) => ({
  id: row[0],
  label: row[1],
  category: row[2],
  recipe: row[3],
  primaryHex: row[4],
  accentHex: row[5],
  textureId: row[6],
  scaleX: row[7],
  scaleY: row[8],
  scaleZ: row[9],
  roughness: row[10],
  metalness: row[11],
  grabbableKind:
    row[2] === 'architecture'
      ? 'building'
      : row[2] === 'vehicles'
        ? 'car'
        : row[0].startsWith('geo_')
          ? 'boulder'
          : row[2] === 'nature'
            ? 'tree'
            : 'prop',
  seed: 31337 + idx * 4219,
}));

export const CATALOG_MODEL_COUNT = MODEL_CATALOG.length; // 228 distinct procedural 3D models!

const SPEC_MAP = new Map<string, ProceduralModelSpec>(MODEL_CATALOG.map((m) => [m.id, m]));
const GEO_CACHE = new Map<string, THREE.BufferGeometry>();

export function getCatalogModelSpec(modelId: string): ProceduralModelSpec {
  return SPEC_MAP.get(modelId) ?? MODEL_CATALOG[0];
}

/**
 * Lazy-cached merged BufferGeometry getter for any of the 228+ catalog models.
 * Zero startup cost — geometries are synthesized once on first use and shared across all InstancedMeshes!
 */
export function getCatalogModelGeometry(modelId: string): THREE.BufferGeometry {
  const cached = GEO_CACHE.get(modelId);
  if (cached) return cached;
  const spec = getCatalogModelSpec(modelId);
  const geo = buildGeometryForSpec(spec);
  GEO_CACHE.set(modelId, geo);
  return geo;
}

export function listCatalogModelsByCategory(category: ModelCategory): readonly ProceduralModelSpec[] {
  return MODEL_CATALOG.filter((m) => m.category === category);
}

export function disposeModelCatalog(): void {
  for (const g of GEO_CACHE.values()) g.dispose();
  GEO_CACHE.clear();
}

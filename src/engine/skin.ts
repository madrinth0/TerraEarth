import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Builders for one-piece bodies: surfaces drawn through cross-sections, and shapes blended into each other. */
export type P3 = [x: number, y: number, z: number];
type Shade = (row: number, column: number, x: number, y: number, z: number) => THREE.ColorRepresentation;

const palette = new Map<THREE.ColorRepresentation, THREE.Color>();
function tone(value: THREE.ColorRepresentation): THREE.Color {
  let color = palette.get(value);
  if (!color) palette.set(value, (color = new THREE.Color(value)));
  return color;
}

/** Turns the surface the right way out, whichever way its sections were listed. */
function faceOut(index: number[], points: number[][]): void {
  let volume = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [points[index[i]], points[index[i + 1]], points[index[i + 2]]];
    volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  if (volume < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
}

/** Closed skin through sections of equal length, smooth-shaded, one colour per panel. End sections are capped. */
export function skin(sections: P3[][], shade: Shade | THREE.ColorRepresentation, caps = true): THREE.BufferGeometry {
  const columns = sections[0].length, points: number[][] = sections.flat(), index: number[] = [], colors: number[] = [];
  const paint = (r: number, c: number, ids: number[]) => {
    const p = [0, 0, 0];
    for (const id of ids) for (let k = 0; k < 3; k++) p[k] += points[id][k] / ids.length;
    const { r: red, g, b } = tone(typeof shade === 'function' ? shade(r, c, p[0], p[1], p[2]) : shade);
    colors.push(red, g, b);
  };
  for (let r = 0; r < sections.length - 1; r++) for (let c = 0; c < columns; c++) {
    const a = r * columns + c, b = r * columns + ((c + 1) % columns);
    index.push(a, b, b + columns, a, b + columns, a + columns);
    paint(r, c, [a, b, b + columns, a + columns]);
    colors.push(...colors.slice(-3));
  }
  if (caps) for (const r of [0, sections.length - 1]) {
    const ring = sections[r], centre = [0, 1, 2].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / columns);
    const at = points.push(centre) - 1;
    for (let c = 0; c < columns; c++) {
      const a = r * columns + c, b = r * columns + ((c + 1) % columns);
      index.push(...(r ? [a, b, at] : [b, a, at]));
      paint(r ? r - 1 : 0, c, [a, b, at]);
    }
  }
  faceOut(index, points);
  const smooth = new THREE.BufferGeometry();
  smooth.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  smooth.setIndex(index);
  smooth.computeVertexNormals();
  const flat = smooth.toNonIndexed();
  smooth.dispose();
  const each = new Float32Array(colors.length * 3);
  for (let i = 0; i < colors.length; i += 3) for (let k = 0; k < 3; k++) each.set([colors[i], colors[i + 1], colors[i + 2]], i * 3 + k * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(each, 3));
  return flat;
}

/** Section across Z. `square` 2 is an ellipse, more flattens the sides. `up` and `down` are its reach from `y`. */
export function ring(z: number, half: number, up: number, down: number, columns: number, y = 0, x = 0, square = 2): P3[] {
  return Array.from({ length: columns }, (_, c) => {
    const a = (c / columns) * Math.PI * 2, s = Math.sin(a), k = Math.cos(a), power = 2 / square;
    return [x + Math.sign(s) * Math.abs(s) ** power * half, y + Math.sign(k) * Math.abs(k) ** power * (k > 0 ? up : down), z];
  });
}

/** Aerofoil section standing at `at`, its nose there and its tail `chord` behind (-Z). `side` tilts it from flat (0) to a fin (1). */
export function foil(at: P3, chord: number, thickness: number, columns = 12, side = 0): P3[] {
  return Array.from({ length: columns }, (_, c) => {
    const a = (c / columns) * Math.PI * 2, back = (1 - Math.cos(a)) / 2;
    const t = Math.sign(Math.sin(a)) * thickness * chord * 2.6 * (0.2969 * Math.sqrt(back) - 0.126 * back - 0.3516 * back ** 2 + 0.2843 * back ** 3 - 0.1036 * back ** 4);
    return [at[0] + t * side, at[1] + t * (1 - side), at[2] - back * chord];
  });
}

/** Round bar through a list of points, bent smoothly at each. */
export function bar(points: P3[], radius: number, color: THREE.ColorRepresentation, sides = 6, steps = Math.max(1, (points.length - 1) * 5)): THREE.BufferGeometry {
  const v = points.map((p) => new THREE.Vector3(...p));
  const path = v.length === 2 ? new THREE.LineCurve3(v[0], v[1]) : new THREE.CatmullRomCurve3(v, false, 'catmullrom', 0.4);
  const tube = new THREE.TubeGeometry(path, v.length === 2 ? 1 : steps, radius, sides).toNonIndexed();
  return dye(tube, color);
}

/** Gives a plain geometry one colour, ready to join with skins. */
export function dye(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
  const { r, g, b } = tone(color), colors = new Float32Array(flat.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  return merged;
}

/** Mirrors a part across the X axis. */
export function mirrored(part: THREE.BufferGeometry): THREE.BufferGeometry {
  const copy = part.clone().scale(-1, 1, 1);
  for (const attribute of Object.values(copy.attributes)) {
    const { array, itemSize } = attribute as THREE.BufferAttribute;
    for (let i = 0; i < attribute.count; i += 3) for (let k = 0; k < itemSize; k++) {
      const b = (i + 1) * itemSize + k, c = (i + 2) * itemSize + k, held = array[b];
      array[b] = array[c]; array[c] = held;
    }
  }
  return copy;
}

/** A solid as a signed distance: negative inside. */
export type Solid = (x: number, y: number, z: number) => number;
export const solid = {
  ball: (c: P3, r: number): Solid => (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r,
  /** Box with rounded edges. */
  block: (c: P3, half: P3, round: number): Solid => (x, y, z) => {
    const a = Math.abs(x - c[0]) - half[0] + round, b = Math.abs(y - c[1]) - half[1] + round, d = Math.abs(z - c[2]) - half[2] + round;
    return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - round;
  },
  /** Bar that may taper from `ra` to `rb`. */
  limb: (a: P3, b: P3, ra: number, rb = ra): Solid => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], long = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    return (x, y, z) => {
      const t = THREE.MathUtils.clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / long, 0, 1);
      return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - ra - (rb - ra) * t;
    };
  },
};

/** Joins solids so that each flows into the next with a fillet of about `soft` metres. */
export function blend(soft: number, ...parts: Solid[]): Solid {
  return (x, y, z) => {
    let d = parts[0](x, y, z);
    for (let i = 1; i < parts.length; i++) {
      const e = parts[i](x, y, z), h = Math.max(0, soft - Math.abs(d - e)) / soft;
      d = Math.min(d, e) - h * h * soft * 0.25;
    }
    return d;
  };
}

/** Skins a solid with one closed mesh (surface nets): each cell the surface crosses holds one vertex. */
export function mould(shape: Solid, min: P3, max: P3, cell: number, color: (x: number, y: number, z: number) => THREE.ColorRepresentation): THREE.BufferGeometry {
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((max[k] - min[k]) / cell) + 1);
  const field = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[at(i, j, k)] = shape(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  const vertex = new Int32Array(field.length).fill(-1), position: number[] = [], normal: number[] = [], colors: number[] = [], index: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let axis = 0; axis < 3; axis++) for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) {
      const o = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0];
      const a = field[at(i + o[0], j + o[1], k + o[2])], b = field[at(i + o[0] + +(axis === 0), j + o[1] + +(axis === 1), k + o[2] + +(axis === 2))];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += o[0] + (axis === 0 ? t : 0); sy += o[1] + (axis === 1 ? t : 0); sz += o[2] + (axis === 2 ? t : 0); n++;
    }
    if (!n) continue;
    const x = min[0] + (i + sx / n) * cell, y = min[1] + (j + sy / n) * cell, z = min[2] + (k + sz / n) * cell, e = cell * 0.5;
    vertex[at(i, j, k)] = position.length / 3;
    position.push(x, y, z);
    const gx = shape(x + e, y, z) - shape(x - e, y, z), gy = shape(x, y + e, z) - shape(x, y - e, z), gz = shape(x, y, z + e) - shape(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
    normal.push(gx / l, gy / l, gz / l);
    const c = tone(color(x, y, z));
    colors.push(c.r, c.g, c.b);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = field[at(i, j, k)] < 0;
    for (let axis = 0; axis < 3; axis++) {
      if (here === field[at(i + +(axis === 0), j + +(axis === 1), k + +(axis === 2))] < 0) continue;
      const [a, b, c, d] = axis === 0 ? [at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k)]
        : axis === 1 ? [at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1)]
          : [at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k)];
      const q = [vertex[a], vertex[b], vertex[c], vertex[d]];
      if (!here) q.reverse();
      index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
}

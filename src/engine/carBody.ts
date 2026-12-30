import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Car bodies in a unit box: X is width and Z length in [-0.5, 0.5], Y is height from 0 to 1.
 * Vertex colours multiply the paint, so trim and glass share the paint's draw call.
 */
const PAINT = 1;
const TRIM = 0.05;
const GLASS = 0.1;

const smooth = THREE.MathUtils.smoothstep;

/** Skins a grid of points, smooth-shaded, with one shade per quad. */
function skin(rows: number[][][], shade: (row: number, column: number) => number, closed: boolean): THREE.BufferGeometry {
  const columns = rows[0].length;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  const index: number[] = [];
  const shades: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < (closed ? columns : columns - 1); c++) {
      const a = r * columns + c;
      const b = r * columns + ((c + 1) % columns);
      index.push(a, b, b + columns, a, b + columns, a + columns);
      const s = shade(r, c);
      shades.push(s, s, s, s, s, s);
    }
  }
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  flat.setAttribute('color', new THREE.Float32BufferAttribute(shades.flatMap((s) => [s, s, s]), 3));
  return flat;
}

function block(w: number, h: number, d: number, x: number, y: number, z: number, shade: number): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
  box.deleteAttribute('uv');
  const count = box.attributes.position.count * 3;
  box.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count).fill(shade), 3));
  return box;
}

function finish(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  const position = merged.attributes.position;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getZ(i) + 0.5;
    uv[i * 2 + 1] = position.getY(i);
  }
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return merged;
}

/** From across the street a car needs its outline and its colours, not its trim. */
function withFar(near: THREE.BufferGeometry, far: THREE.BufferGeometry): THREE.BufferGeometry {
  near.userData.lod = far;
  return near;
}

export const buildCarBody = (): THREE.BufferGeometry => withFar(carBody(false), carBody(true));

function carBody(far: boolean): THREE.BufferGeometry {
  const AXLE = 0.31;
  const ARCH = 0.098;
  const stations = far ? [-0.5, -0.47] : [-0.5, -0.494, -0.478, -0.45, -0.425];
  for (const axle of [-AXLE, AXLE]) for (const t of far ? [-1, -0.7, 0, 0.7, 1] : [-1, -0.92, -0.7, -0.38, 0, 0.38, 0.7, 0.92, 1]) stations.push(axle + t * ARCH);
  stations.push(...(far ? [0, 0.47, 0.5] : [-0.14, -0.05, 0.05, 0.14, 0.425, 0.45, 0.478, 0.494, 0.5]));
  stations.sort((a, b) => a - b);

  const beltline = (z: number) => {
    const bonnet = THREE.MathUtils.lerp(0.9, 0.7, smooth(z, 0.14, 0.46));
    const boot = THREE.MathUtils.lerp(0.82, 0.92, smooth(z, -0.48, -0.22));
    const end = Math.max(0, Math.abs(z) - 0.45) / 0.05;
    return Math.min(bonnet, boot) - end * end * (z > 0 ? 0.2 : 0.14);
  };
  const halfWidth = (z: number) => {
    const end = Math.max(0, Math.abs(z) - 0.36) / 0.14;
    const flare = Math.max(0, 1 - Math.abs(Math.abs(z) - AXLE) / 0.14);
    return 0.476 + flare * 0.016 - end * end * end * 0.075;
  };
  const sill = (z: number) => {
    const t = (Math.abs(z) - AXLE) / ARCH;
    const arch = Math.abs(t) < 1 ? 0.13 + 0.47 * Math.sqrt(1 - t * t) : 0;
    const overhang = 0.1 + smooth(Math.abs(z), 0.42, 0.5) * 0.12;
    return Math.max(arch, overhang);
  };
  // Half a cross-section, sill to centreline: tumblehome, shoulder crease, crowned bonnet.
  const section: Array<[number, number]> = far ? [[0.955, 0], [0.985, 0.14], [1, 0.55], [0.9, 0.93], [0, 1.03]] : [[0.955, 0], [0.985, 0.14], [1, 0.42], [0.985, 0.66], [0.965, 0.8], [0.9, 0.93], [0.72, 0.99], [0.36, 1.02], [0, 1.03]];
  const ring = [...section, ...section.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
  const rows = stations.map((z) => {
    const bottom = sill(z), top = beltline(z), width = halfWidth(z);
    return ring.map(([x, y]) => [x * width, bottom + (top - bottom) * y, z]);
  });
  const last = ring.length - 2;
  const parts = [skin(rows, (_, c) => (c === 0 || c === last ? TRIM : PAINT), false)];
  // Closed nose and tail, and a dark floor so the arches read as deep.
  for (const [row, order] of [[rows[0], 1], [rows[rows.length - 1], -1]] as Array<[number[][], number]>) {
    const low = row.map(([x, , z]) => [x, sill(z), z]);
    parts.push(skin(order > 0 ? [low, row] : [row, low], () => PAINT, false));
  }
  parts.push(block(0.8, 0.5, 0.88, 0, 0.36, 0, TRIM));
  if (far) return finish(parts);
  // Grille, lower intake, bumper strips and plates.
  parts.push(block(0.46, 0.13, 0.02, 0, 0.42, 0.498, TRIM), block(0.62, 0.07, 0.02, 0, 0.27, 0.498, TRIM));
  parts.push(block(0.64, 0.12, 0.02, 0, 0.27, -0.498, TRIM));
  parts.push(block(0.25, 0.085, 0.024, 0, 0.29, 0.502, 1.6), block(0.25, 0.085, 0.024, 0, 0.47, -0.502, 1.6));
  // Shut lines and handles.
  for (const side of [-1, 1]) {
    for (const z of [0.15, -0.045, -0.2]) parts.push(block(0.008, 0.52, 0.004, side * 0.4735, 0.53, z, TRIM));
    for (const z of [-0.012, -0.165]) parts.push(block(0.014, 0.03, 0.034, side * 0.478, 0.72, z, 0.55));
  }
  return finish(parts);
}

export const buildCarCabin = (): THREE.BufferGeometry => withFar(carCabin(false), carCabin(true));

function carCabin(far: boolean): THREE.BufferGeometry {
  // Rounded plan outlines stacked from the beltline up to the crowned roof.
  const levels: Array<[y: number, halfWidth: number, rear: number, front: number]> = [
    [-0.12, 0.505, -0.52, 0.5], [0.1, 0.49, -0.475, 0.43], [0.16, 0.485, -0.46, 0.41],
    [0.76, 0.415, -0.33, 0.215], ...(far ? [] : [[0.86, 0.395, -0.3, 0.175]] as Array<[number, number, number, number]>), [0.93, 0.35, -0.25, 0.13], ...(far ? [] : [[0.965, 0.2, -0.14, 0.05]] as Array<[number, number, number, number]>), [0.97, 0.001, -0.046, -0.044],
  ];
  // Points around one side, front centre to rear centre; z runs 1 (front) to 0 (rear).
  const half: Array<[number, number]> = far ? [[0, 1], [0.86, 0.95], [1, 0.79], [1, 0.16], [0.86, 0.035], [0, 0]] : [
    [0, 1], [0.55, 0.99], [0.86, 0.95], [0.97, 0.87], [1, 0.79], [1, 0.5], [1, 0.45], [1, 0.16], [0.965, 0.09], [0.86, 0.035], [0.55, 0.006], [0, 0],
  ];
  const outline = [...half, ...half.slice(1, -1).reverse().map(([x, z]) => [-x, z] as [number, number])];
  const rows = levels.map(([y, width, rear, front]) => outline.map(([x, z]) => [x * width, y, THREE.MathUtils.lerp(rear, front, z)]));
  const segments = outline.length;
  const pillar = (c: number) => {
    const s = c < half.length - 1 ? c : segments - 1 - c;
    return far ? s === 1 || s === 3 : s === 2 || s === 3 || s === 5 || s === 7 || s === 8;
  };
  const parts = [skin(rows, (r, c) => (r === 2 && !pillar(c) ? GLASS : r === 1 ? TRIM : PAINT), true)];
  if (!far) for (const side of [-1, 1]) {
    parts.push(block(0.1, 0.13, 0.05, side * 0.545, 0.2, 0.34, PAINT));
    parts.push(block(0.07, 0.03, 0.03, side * 0.49, 0.15, 0.345, TRIM));
  }
  return finish(parts);
}

/** A tall box with rounded corners and one shade per panel, for buses and lorries. */
function tallShell(
  levels: Array<[y: number, inset: number]>,
  side: number[],
  rear: number,
  front: number,
  shade: (level: number, panel: 'front' | 'rear' | 'side', index: number) => number
): THREE.BufferGeometry {
  // Down the right-hand side from the nose, across the tail and back up the left.
  const right: Array<[number, number]> = [[0.2, 0], [0.42, 0.002], [0.49, 0.012], [0.5, 0.03], ...side.map((z) => [0.5, z] as [number, number]), [0.5, 0.97], [0.49, 0.988], [0.42, 0.998], [0.2, 1]];
  const outline = [...right, ...right.slice().reverse().map(([x, z]) => [-x, z] as [number, number])];
  const rows = levels.map(([y, inset]) => outline.map(([x, z]) => {
    const along = THREE.MathUtils.lerp(front, rear, z);
    return [x * (1 - inset * 2), y, along - Math.sign(z - 0.5) * -inset * (front - rear) * -0.12];
  }));
  const n = right.length;
  const flat = skin(rows, (r, c) => {
    if (c === n - 1) return shade(r, 'rear', 0);
    if (c === outline.length - 1) return shade(r, 'front', 0);
    const s = c < n ? c : outline.length - 2 - c;
    if (s < 2) return shade(r, 'front', 1);
    if (s > n - 4) return shade(r, 'rear', 1);
    return s < 4 || s > n - 6 ? shade(r, 'side', -1) : shade(r, 'side', s - 4);
  }, true);
  return flat;
}

/** Dark half-discs over the wheels, sized in the body's own unit box. */
const wheelArch = (z: number, reach: number, rise: number): THREE.BufferGeometry[] =>
  [-1, 1].map((side) => {
    const disc = new THREE.CircleGeometry(1, 12, 0, Math.PI).rotateY((side * Math.PI) / 2).scale(1, rise, reach).translate(side * 0.503, -0.02, z).toNonIndexed();
    disc.deleteAttribute('uv');
    disc.setAttribute('color', new THREE.BufferAttribute(new Float32Array(disc.attributes.position.count * 3).fill(TRIM), 3));
    return disc;
  });

/** Single- or double-deck city bus in the same unit box as the cars. */
export function buildBusBody(decks: 1 | 2, kerb: 1 | -1 = -1): THREE.BufferGeometry {
  // Windows alternate with narrow pillars along the side.
  const side: number[] = [];
  for (let i = 0; i < 6; i++) side.push(0.075 + i * 0.145, 0.075 + i * 0.145 + 0.128);
  side.push(0.945);
  const glazed = decks === 1 ? [2] : [2, 5];
  const levels: Array<[number, number]> = decks === 1
    ? [[-0.02, 0.012], [0.08, 0], [0.36, 0], [0.8, 0.008], [0.93, 0.012], [0.985, 0.05], [1, 0.16], [1.001, 0.49]]
    : [[-0.02, 0.012], [0.05, 0], [0.22, 0], [0.44, 0], [0.5, 0], [0.58, 0], [0.86, 0.008], [0.95, 0.014], [0.99, 0.06], [1, 0.49]];
  const shell = tallShell(levels, side, -0.5, 0.5, (level, panel, index) => {
    if (level === 0) return TRIM;
    if (panel === 'front') return glazed.includes(level) || (decks === 1 && level === 3) ? GLASS : PAINT;
    if (panel === 'rear') return glazed[glazed.length - 1] === level && index === 0 ? GLASS : PAINT;
    if (glazed.includes(level)) return index >= 0 && index % 2 === 0 ? GLASS : PAINT;
    return PAINT;
  });
  const parts = [shell, block(0.96, 0.1, 0.94, 0, 0, 0, TRIM), ...wheelArch(0.31, 0.048, 0.2 / decks ** 0.45), ...wheelArch(-0.31, 0.048, 0.2 / decks ** 0.45)];
  // Destination sign, doors on the kerb side, bumpers, mirrors and roof units.
  const signY = decks === 1 ? 0.87 : 0.47;
  parts.push(block(0.56, decks === 1 ? 0.075 : 0.05, 0.006, 0, signY, 0.5, 0.02), block(0.36, decks === 1 ? 0.035 : 0.024, 0.008, 0, signY, 0.501, 2.4));
  const doorTop = decks === 1 ? 0.8 : 0.43;
  for (const z of [0.43, 0.02]) {
    parts.push(block(0.012, doorTop - 0.02, 0.085, kerb * 0.497, doorTop / 2 + 0.02, z, GLASS));
    parts.push(block(0.016, doorTop - 0.02, 0.004, kerb * 0.499, doorTop / 2 + 0.02, z, 0.5));
  }
  parts.push(block(0.94, 0.09, 0.014, 0, 0.05, 0.502, TRIM), block(0.94, 0.09, 0.014, 0, 0.05, -0.502, TRIM));
  for (const s of [-1, 1]) parts.push(block(0.05, 0.13 / decks, 0.012, s * 0.56, 0.72 / decks, 0.5, TRIM));
  if (decks === 1) parts.push(block(0.62, 0.07, 0.2, 0, 1.02, -0.22, 0.7), block(0.5, 0.05, 0.12, 0, 1.01, 0.2, 0.7));
  return finish(parts);
}

/** Rigid box lorry: glazed cab, load box, chassis rails, tail-lift and underrun bars. */
export function buildLorryBody(): THREE.BufferGeometry {
  const cab = tallShell(
    [[-0.02, 0.01], [0.1, 0], [0.38, 0], [0.66, 0.03], [0.74, 0.06], [0.76, 0.49]],
    [0.12, 0.55, 0.62], 0.235, 0.5,
    (level, panel, index) => (level === 0 ? TRIM : level === 2 && (panel === 'front' || (panel === 'side' && index === 0)) ? GLASS : PAINT)
  );
  const parts = [cab];
  // The load box is always a pale panel van body, whatever colour the cab is.
  parts.push(block(1, 0.86, 0.715, 0, 0.57, -0.1425, 0.92));
  for (const s of [-1, 1]) {
    parts.push(block(0.012, 0.05, 0.72, s * 0.5, 0.985, -0.1425, 0.45), block(0.012, 0.05, 0.72, s * 0.5, 0.15, -0.1425, 0.45));
    for (const z of [-0.5, 0.215]) parts.push(block(0.03, 0.88, 0.006, s * 0.49, 0.57, z, 0.45));
    parts.push(block(0.02, 0.11, 0.3, s * 0.47, 0.03, -0.03, 0.3), block(0.07, 0.14, 0.014, s * 0.56, 0.52, 0.47, TRIM));
  }
  parts.push(block(0.008, 0.8, 0.004, 0, 0.57, -0.502, TRIM), block(0.5, 0.12, 0.92, 0, 0.06, 0, TRIM));
  parts.push(block(0.96, 0.06, 0.012, 0, 0.02, -0.495, 0.3), block(0.6, 0.11, 0.008, 0, 0.2, 0.5, TRIM), block(0.96, 0.08, 0.016, 0, 0.04, 0.5, 0.25));
  parts.push(...wheelArch(0.31, 0.066, 0.21), ...wheelArch(-0.31, 0.066, 0.21));
  return finish(parts);
}

/** Greenhouse length and set-back that turn one saloon body into several models. */
export function cabinStyle(kind: string, index: number): { length: number; shift: number; height: number } {
  if (kind === 'suv') return index % 2 ? { length: 0.66, shift: -0.1, height: 0.62 } : { length: 0.6, shift: -0.08, height: 0.58 };
  const styles = [
    { length: 0.54, shift: -0.05, height: 0.64 },
    { length: 0.62, shift: -0.105, height: 0.66 },
    { length: 0.55, shift: -0.055, height: 0.6 },
    { length: 0.68, shift: -0.12, height: 0.63 },
  ];
  return styles[index % styles.length];
}

/** Tyre, dished rim and five spokes in one piece, axle along X, radius 0.36. */
export function buildWheel(segments = 18): THREE.BufferGeometry {
  const near = wheel(segments, false);
  if (segments >= 12) near.userData.lod = wheel(8, true);
  // By then the arch over it is all there is to see.
  near.userData.vanish = 170;
  return near;
}

function wheel(segments: number, far: boolean): THREE.BufferGeometry {
  // From the hub out over the tread and back in on the other side: [radius, along the axle, shade].
  const half = far ? [[0.001, 0.12, 0.5], [0.235, 0.12, 0.03], [0.36, 0.115, 0.022]] : [[0.001, 0.105, 0.55], [0.055, 0.11, 0.5], [0.07, 0.085, 0.2], [0.2, 0.05, 0.62], [0.235, 0.115, 0.72], [0.25, 0.135, 0.03], [0.315, 0.145, 0.03], [0.35, 0.118, 0.022], [0.36, 0.07, 0.022]];
  const outline = [...half, ...half.map(([r, x, shade]) => [r, -x, shade]).reverse()].reverse();
  const rows = outline.map(([r, x]) => Array.from({ length: segments }, (_, i) => [x, Math.cos((i / segments) * Math.PI * 2) * r, Math.sin((i / segments) * Math.PI * 2) * r]));
  // Openings between the spokes show the dark drum behind.
  const parts = [skin(rows, (row) => (!far && (row === 2 || row === outline.length - 4) ? 0.09 : Math.min(outline[row][2], outline[row + 1][2])), true)];
  if (!far) for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, at = (r: number, x: number, turn: number) => [s * x, Math.cos(a + turn) * r, Math.sin(a + turn) * r];
    const spoke = [at(0.05, 0.112, -0.5), at(0.05, 0.112, 0.5), at(0.225, 0.1, 0.14), at(0.225, 0.1, -0.14)];
    parts.push(skin(s > 0 ? [[spoke[0], spoke[3]], [spoke[1], spoke[2]]] : [[spoke[1], spoke[2]], [spoke[0], spoke[3]]], () => 0.66, false));
  }
  return finish(parts);
}

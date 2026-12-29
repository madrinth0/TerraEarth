import * as THREE from 'three';
import { noise2 } from './rockForms';
import { bar, blend, dye, join, mirrored, mould, ring, skin, solid, type P3 } from './skin';

/** Machines people left on other worlds. Each is one vertex-coloured mesh standing on y = 0, facing -Z. */
const { cos, sin, PI, hypot } = Math;
const GOLD = ['#cf9a3c', '#c79236', '#d6a448', '#bd8830'], SILVER = '#b9bbb9', BLACK = '#1d1d20', WHITE = '#dedbd2', GREY = '#77787a';

export const relicMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.32 });

/** Upright solid of revolution or prism: [height, radius] pairs, crumpled by `crease` metres like loosely wrapped foil. */
function turned(profile: Array<[y: number, r: number]>, sides: number, color: Parameters<typeof skin>[1], crease = 0, at: P3 = [0, 0, 0], spin = 0): THREE.BufferGeometry {
  return skin(profile.map(([y, r], row) => Array.from({ length: sides }, (_, i): P3 => {
    const a = (i / sides) * PI * 2 + spin, k = r + noise2(i * 0.9, row * 1.3 + r * 7, 5) * crease;
    return [at[0] + cos(a) * k, at[1] + y, at[2] + sin(a) * k];
  })), color);
}
/** Eight-sided box with softened corners. */
const octagon = (y: number, r: number, columns: number, crease: number): P3[] => Array.from({ length: columns }, (_, i) => {
  const a = (i / columns) * PI * 2, near = ((a + PI / 8) % (PI / 4)) - PI / 8;
  const k = Math.min(r / cos(near), r * 1.05) + noise2(i * 0.8, y * 11, 3) * crease;
  return [cos(a) * k, y, sin(a) * k];
});
const moved = (g: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0) => g.rotateY(yaw).translate(x, y, z);
const block = (w: number, h: number, d: number, at: P3, color: string, soft = 0.03) =>
  skin([-0.5, -0.5 + soft / d, 0.5 - soft / d, 0.5].map((t, i) => ring(at[2] + t * d, w / 2 - (i % 3 ? 0 : soft), h / 2 - (i % 3 ? 0 : soft), h / 2 - (i % 3 ? 0 : soft), 16, at[1], at[0], 9)), color);

/** Apollo lunar module, both stages, as it stood on the ground. */
export function buildLunarModule(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Descent stage: foil blankets laced over an eight-sided frame, black panels between.
  const rows = [1.35, 1.4, 1.62, 1.85, 2.08, 2.3, 2.52, 2.75, 2.98, 3.05];
  parts.push(skin(rows.map((y, i) => octagon(y, i === 0 || i === 9 ? 1.98 : 2.1, 72, 0.05)), (row, column) => {
    const face = Math.floor(((column + 4.5) % 72) / 9), odd = face % 2;
    if (row === 4 && odd) return '#8d6a2c';
    return odd ? (row > 5 ? BLACK : GOLD[(column * 7 + row * 3) % 4]) : GOLD[(column * 5 + row * 11) % 4];
  }));
  parts.push(turned([[0.55, 0.78], [0.8, 0.66], [1.05, 0.5], [1.4, 0.3]], 28, (row) => (row ? '#5b5552' : '#3a3635')));
  for (let i = 0; i < 4; i++) {
    const turn = (i * PI) / 2, out = (r: number, y: number, side = 0): P3 => [sin(turn) * r + cos(turn) * side, y, -cos(turn) * r + sin(turn) * side];
    parts.push(bar([out(1.9, 2.95), out(3.0, 1.7), out(3.95, 0.5)], 0.11, GOLD[2], 10));
    parts.push(bar([out(3.55, 0.95), out(4.1, 0.16)], 0.07, SILVER, 8));
    for (const s of [-1, 1]) {
      parts.push(bar([out(1.95, 1.5, s * 0.95), out(3.35, 1.25)], 0.05, GOLD[0]), bar([out(1.95, 2.8, s * 0.8), out(2.75, 1.98)], 0.045, GOLD[1]));
    }
    const foot = out(4.13, 0);
    parts.push(turned([[0.02, 0.32], [0.05, 0.42], [0.16, 0.5], [0.18, 0.47], [0.12, 0.2]], 24, (row) => (row > 2 ? '#8f7a4c' : GOLD[0]), 0.015, [foot[0], 0, foot[2]]));
    if (i !== 0) parts.push(bar([out(4.13, 0.05), out(4.2, -0.02), out(4.6, 0.03, 0.5)], 0.012, GREY)); // the snapped contact probe
  }
  // Ladder and porch on the front leg.
  for (const s of [-0.23, 0.23]) parts.push(bar([[s, 2.98, -2.35], [s, 0.85, -3.62]], 0.026, SILVER));
  for (let k = 0; k < 9; k++) parts.push(bar([[-0.23, 0.95 + k * 0.23, -3.56 + k * 0.137], [0.23, 0.95 + k * 0.23, -3.56 + k * 0.137]], 0.018, SILVER));
  parts.push(block(0.86, 0.06, 1.0, [0, 3.06, -2.2], GREY));
  for (const s of [-0.42, 0.42]) parts.push(bar([[s, 3.1, -2.6], [s, 3.55, -2.4], [s, 3.6, -1.9]], 0.02, SILVER));
  parts.push(block(0.5, 0.34, 0.03, [0, 1.62, -3.42], '#c9ccd0', 0.01));

  // Ascent stage: cabin, engine cover, side tanks and tunnel flow into one hull.
  const hull = blend(0.22,
    solid.limb([0, 4.35, -1.15], [0, 4.35, 0.15], 1.12), solid.block([0, 4.5, 0.75], [1.05, 1.0, 0.85], 0.2),
    solid.ball([1.5, 4.05, 0.35], 0.62), solid.ball([-1.5, 4.05, 0.35], 0.62), solid.block([0, 4.15, 1.75], [0.85, 0.62, 0.35], 0.12), solid.limb([0, 5.3, 0.2], [0, 5.95, 0.2], 0.46));
  // Flat facets cut the front, where the two windows look down at the landing point.
  const cut = (x: number, y: number, z: number) => Math.max(hull(x, y, z), -z - 1.62, (-z - 1.5) * 0.8 + Math.abs(x) * 0.6 - 0.42, (-z - 1.5) * 0.75 + (4.2 - y) * 0.66 - 0.55);
  parts.push(mould(cut, [-2.3, 3.0, -2.4], [2.3, 6.2, 2.4], 0.075, (x, y, z) => {
    const side = Math.abs(x);
    if (z < -1.05 && side > 0.32 && side < 0.92 && y > 4.5 + (0.92 - side) * 0.15 && y < 4.98 - (side - 0.32) * 0.1) return '#0c0f14';
    if (z < -1.4 && side < 0.42 && y > 3.45 && y < 4.25) return side > 0.36 || y > 4.18 || y < 3.52 ? SILVER : '#85888c';
    if (y > 5.85) return '#4b4c50';
    if (z > 1.35) return GOLD[Math.abs(Math.round(x * 9 + y * 13)) % 4];
    if (side > 1.25 && z < 0.8) return y > 4.1 ? '#8c8e90' : BLACK;
    if (z < -0.6 && y > 5.12) return BLACK;
    return Math.floor((z + 4) * 1.6 + y * 0.9) % 2 ? '#a3a5a7' : '#8f9194';
  }).toNonIndexed());
  // Thruster quads on their outriggers.
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const at: P3 = [x * 1.95, 4.75, z * 1.35 + 0.2];
    parts.push(bar([[x * 1.05, 4.7, z * 0.8 + 0.2], at], 0.05, GREY), block(0.26, 0.26, 0.26, at, '#55575b', 0.05));
    for (const [dx, dy, dz] of [[0, 1, 0], [0, -1, 0], [x, 0, 0], [0, 0, z]]) {
      const bell = turned([[0.1, 0.03], [0.2, 0.05], [0.32, 0.09]], 12, '#3c3b3c').applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz)));
      parts.push(bell.translate(...at));
    }
  }
  // Rendezvous radar, steerable dish, whip aerials and docking target.
  parts.push(bar([[0, 5.3, -1.2], [0, 5.75, -1.55]], 0.06, GREY), dish(0.42, [0, 5.85, -1.62], -0.5, WHITE), bar([[1.2, 5.3, 0.4], [1.9, 6.1, 0.5]], 0.03, SILVER), dish(0.36, [1.95, 6.15, 0.45], 0.9, '#c9b98d'));
  for (const s of [-1, 1]) parts.push(bar([[s * 0.8, 5.5, 1.2], [s * 0.95, 6.6, 1.45]], 0.012, SILVER));
  return join(parts);
}

/** Shallow bowl aerial with its feed, tipped back from straight up by `tilt` towards -Z. */
function dish(r: number, at: P3, tilt: number, color: string): THREE.BufferGeometry {
  const bowl = skin([[0, 0.05], [0.02, 0.4], [0.1, 0.8], [0.2, 1], [0.21, 1], [0.13, 0.8], [0.05, 0.4], [0.035, 0.05]].map(([y, k]) => Array.from({ length: 28 }, (_, i): P3 => [cos((i / 28) * PI * 2) * r * k, y * r * 1.4, sin((i / 28) * PI * 2) * r * k])), color);
  const feed = [0, 1, 2].map((i) => bar([[cos(i * 2.09) * r * 0.8, r * 0.14, sin(i * 2.09) * r * 0.8], [0, r * 0.75, 0]], 0.009, GREY, 5));
  return join([bowl, ...feed, turned([[r * 0.68, 0.03], [r * 0.82, 0.035]], 10, GREY)]).rotateX(-tilt).translate(...at);
}

/** Woven-wire wheel with chevron treads, axle along X. */
function wireWheel(r: number, width: number, x: number, z: number): THREE.BufferGeometry {
  const band = skin([-0.5, -0.42, -0.2, 0.2, 0.42, 0.5].map((t) => Array.from({ length: 40 }, (_, i): P3 => {
    const a = (i / 40) * PI * 2, k = r - (Math.abs(t) > 0.45 ? 0.05 : Math.abs(t) > 0.3 ? 0.012 : 0);
    return [t * width, cos(a) * k, sin(a) * k];
  })), (row, column) => ((column + Math.abs(row - 2) * 2) % 5 < 2 ? '#7f7d79' : '#6a6866'), false);
  const hub = dye(new THREE.CylinderGeometry(r * 0.42, r * 0.34, width * 0.86, 24).rotateZ(PI / 2), '#a9a7a1');
  const rim = [-1, 1].map((s) => dye(new THREE.CylinderGeometry(r * 0.96, r * 0.42, 0.03, 32, 1, true).rotateZ((s * PI) / 2).translate(s * width * 0.38, 0, 0), '#6d6c6a'));
  return join([band, hub, ...rim]).translate(x, r, z);
}

/** Lunar roving vehicle, parked. */
export function buildLunarRover(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], half: THREE.BufferGeometry[] = [];
  for (const z of [-1.14, 1.14]) {
    half.push(wireWheel(0.41, 0.23, 0.92, z));
    // Fender: a thin curved sheet over the wheel.
    half.push(skin(Array.from({ length: 14 }, (_, i): P3[] => ([[0.76, 0.54], [1.09, 0.52], [1.09, 0.535], [0.76, 0.555]] as const).map(([x, r]) => [x, 0.41 + cos(-1.25 + i * 0.19) * r, z + sin(-1.25 + i * 0.19) * r])), GOLD[1]));
    half.push(bar([[0.45, 0.55, z * 0.72], [0.66, 0.5, z * 0.9], [0.8, 0.41, z]], 0.035, SILVER), bar([[0.45, 0.42, z * 0.72], [0.8, 0.38, z]], 0.028, SILVER));
  }
  half.push(bar([[0.46, 0.5, -1.45], [0.5, 0.5, 0], [0.46, 0.5, 1.5]], 0.035, SILVER, 8));
  // Tube-framed seats with nylon webbing, footrests and armrest.
  half.push(block(0.46, 0.05, 0.46, [0.3, 0.82, 0.12], WHITE, 0.02), block(0.46, 0.5, 0.05, [0.3, 1.1, 0.37], WHITE, 0.02));
  half.push(bar([[0.07, 0.52, 0.3], [0.07, 0.86, 0.36], [0.07, 1.38, 0.42], [0.53, 1.38, 0.42], [0.53, 0.86, 0.36], [0.53, 0.52, 0.3]], 0.016, SILVER, 6, 40), block(0.4, 0.03, 0.3, [0.3, 0.6, -0.6], GREY, 0.01));
  for (const part of half) parts.push(mirrored(part), part);
  parts.push(block(0.86, 0.04, 3.0, [0, 0.52, 0], '#8c8c88', 0.01), block(0.84, 0.3, 0.6, [0, 0.72, -1.18], GOLD[0], 0.06), block(0.3, 0.22, 0.3, [0.05, 0.98, -1.2], WHITE, 0.04));
  // Console, hand controller, tool pallet with bags and rake.
  parts.push(bar([[0, 0.54, -0.55], [0, 1.0, -0.42]], 0.035, GREY), block(0.34, 0.24, 0.12, [0, 1.12, -0.42], '#3d3f42', 0.02), bar([[0, 0.86, 0.0], [0, 1.0, -0.12]], 0.02, BLACK));
  parts.push(block(0.95, 0.6, 0.1, [0, 0.98, 1.36], '#9b9b98', 0.02));
  for (const x of [-0.3, 0, 0.3]) parts.push(block(0.24, 0.32, 0.2, [x, 0.86, 1.5], x ? WHITE : '#cfc9b6', 0.05));
  parts.push(bar([[0.42, 0.7, 1.45], [0.5, 1.75, 1.6]], 0.014, SILVER), bar([[-0.42, 0.7, 1.45], [-0.36, 1.6, 1.55]], 0.014, SILVER));
  // Umbrella aerial and television camera on the nose.
  parts.push(bar([[0.36, 0.6, -1.4], [0.36, 1.9, -1.42]], 0.02, SILVER), dish(0.48, [0.36, 1.95, -1.42], 0.55, '#c8a552'), bar([[-0.34, 0.6, -1.42], [-0.34, 1.3, -1.45]], 0.022, SILVER), block(0.14, 0.16, 0.3, [-0.34, 1.38, -1.45], WHITE, 0.02));
  return join(parts);
}

/** The flag, creased from its packing, held out by a rod. */
export function buildFlag(): THREE.BufferGeometry {
  const cols = 38, rows = 26, wave = (x: number, y: number) => sin(x * 8.5 + y * 2.2) * 0.05 * (1 - y / 1.1) + sin(x * 21 + y) * 0.012;
  const cloth = new THREE.PlaneGeometry(1.5, 0.9, cols, rows).toNonIndexed(), at = cloth.attributes.position, colors = new Float32Array(at.count * 3), c = new THREE.Color();
  for (let i = 0; i < at.count; i += 6) {
    let u = 0, v = 0;
    for (let k = 0; k < 6; k++) { u += at.getX(i + k) / 9 + 1 / 12; v += (0.45 - at.getY(i + k)) / 5.4; }
    const canton = u < 0.4 && v < 7 / 13, star = canton && Math.floor(u * cols) % 2 === 1 && Math.floor(v * rows) % 2 === 1;
    c.set(star ? '#f2efe8' : canton ? '#25305f' : Math.floor(v * 13) % 2 ? '#f2efe8' : '#a3202f');
    for (let k = 0; k < 6; k++) c.toArray(colors, (i + k) * 3);
  }
  for (let i = 0; i < at.count; i++) at.setZ(i, wave(at.getX(i), 0.45 - at.getY(i)));
  cloth.deleteAttribute('uv');
  cloth.computeVertexNormals();
  cloth.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const back = cloth.clone().rotateY(PI);
  for (let i = 0; i < at.count; i++) back.attributes.position.setX(i, at.getX(i)), back.attributes.position.setZ(i, at.getZ(i) - 0.004);
  for (let i = 0; i < at.count; i += 3) for (const name of ['position', 'normal', 'color']) {
    const a = back.attributes[name], b = [a.getX(i), a.getY(i), a.getZ(i)];
    a.setXYZ(i, a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)); a.setXYZ(i + 1, b[0], b[1], b[2]);
  }
  return join([cloth.translate(0.77, 1.85, 0), back.translate(0.77, 1.85, 0), bar([[0, -0.1, 0], [0, 2.38, 0]], 0.017, SILVER), bar([[0, 2.31, 0], [1.54, 2.31, 0.02]], 0.011, SILVER)]);
}

/** Six-wheeled science rover of the Curiosity and Perseverance kind. */
export function buildMarsRover(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], half: THREE.BufferGeometry[] = [], DUST = '#b08a6c';
  for (const z of [-1.15, 0.02, 1.15]) {
    // Machined wheel: curved spokes inside a treaded drum.
    half.push(skin([-0.5, -0.46, 0.46, 0.5, 0.46, -0.46].map((t, k) => Array.from({ length: 48 }, (_, i): P3 => { const a = (i / 48) * PI * 2, r = k > 3 ? 0.235 : i % 4 ? 0.25 : 0.264; return [1.16 + t * 0.4, 0.262 + cos(a) * r, z + sin(a) * r]; })), (row) => (row > 3 ? '#4c4a49' : '#7f7a75'), false));
    for (let k = 0; k < 6; k++) { const a = k * 1.047; half.push(bar([[1.24, 0.262 + cos(a) * 0.05, z + sin(a) * 0.05], [1.26, 0.262 + cos(a + 0.35) * 0.15, z + sin(a + 0.35) * 0.15], [1.22, 0.262 + cos(a + 0.2) * 0.24, z + sin(a + 0.2) * 0.24]], 0.012, '#8f8b86', 5, 6)); }
    half.push(dye(new THREE.CylinderGeometry(0.075, 0.085, 0.34, 16).rotateZ(PI / 2).translate(1.12, 0.262, z), '#3f3f42'));
  }
  // Rocker and bogie, one bent tube flowing into the next.
  half.push(bar([[0.72, 1.0, 0.1], [1.0, 0.98, 0.3], [1.0, 0.82, 0.95], [1.0, 0.66, 1.15], [1.0, 0.3, 1.15]], 0.045, WHITE, 10, 24), bar([[0.8, 1.0, 0.1], [0.98, 0.92, -0.3], [0.98, 0.72, -0.58]], 0.05, WHITE, 10), bar([[1.0, 0.3, -1.15], [1.0, 0.66, -1.12], [0.98, 0.74, -0.58], [1.0, 0.58, -0.05], [1.0, 0.3, 0.02]], 0.04, WHITE, 10, 26));
  for (const z of [-1.15, 1.15]) half.push(turned([[0.5, 0.05], [0.54, 0.075], [0.74, 0.075], [0.78, 0.05]], 14, '#4a4a4d', 0, [1.0, 0, z]));
  for (const part of half) parts.push(mirrored(part), part);
  // Warm electronics box with its deck and instruments.
  parts.push(block(1.3, 0.46, 1.75, [0, 0.98, 0.05], WHITE, 0.07), block(1.46, 0.05, 1.9, [0, 1.23, 0.02], '#cbc6bb', 0.02), block(1.1, 0.1, 1.5, [0, 0.72, 0.05], GREY, 0.04));
  for (const [x, y, z, w, h, d, c] of [[-0.42, 1.31, -0.5, 0.3, 0.12, 0.36, GOLD[1]], [0.1, 1.29, 0.1, 0.42, 0.08, 0.3, DUST], [0.48, 1.32, 0.35, 0.22, 0.14, 0.42, '#9d9a94'], [-0.1, 1.3, 0.55, 0.36, 0.1, 0.24, WHITE], [-0.5, 1.29, 0.1, 0.18, 0.09, 0.5, '#8a8782']] as const) parts.push(block(w, h, d, [x, y, z], c, 0.02));
  for (let k = 0; k < 7; k++) parts.push(bar([[-0.6 + k * 0.1, 1.27, -0.15], [-0.55 + k * 0.1, 1.3, 0.25], [-0.35 + k * 0.12, 1.27, 0.75]], 0.009, k % 2 ? '#c9853c' : '#55565a', 5));
  // Six-sided high-gain aerial, low-gain can, sundial.
  parts.push(turned([[1.62, 0.24], [1.65, 0.25], [1.66, 0.23]], 6, (row) => (row ? '#c2b7a0' : '#6a655d'), 0, [0.42, 0, 0.62]).rotateX(0.0), bar([[0.42, 1.25, 0.62], [0.42, 1.63, 0.62]], 0.03, GREY), turned([[1.25, 0.05], [1.6, 0.05], [1.64, 0.03]], 14, WHITE, 0, [-0.5, 0, 0.78]));
  // Power source: a finned drum slung at the back.
  const fins = Array.from({ length: 48 }, (_, i) => i);
  parts.push(skin([0, 0.03, 0.6, 0.64].map((t) => fins.map((i): P3 => { const a = (i / 48) * PI * 2, r = i % 6 === 0 && t > 0.01 && t < 0.62 ? 0.33 : 0.15 + (i % 6 === 1 || i % 6 === 5 ? 0.01 : 0); return [cos(a) * r, sin(a) * r, t]; })), (_, c) => (c % 6 < 1 || c % 6 > 4 ? '#8c8a86' : '#5a5856')).rotateX(-0.6).translate(0, 1.05, 0.95));
  // Mast and camera head: the face.
  parts.push(turned([[1.24, 0.09], [1.3, 0.07], [1.95, 0.05], [2.02, 0.075], [2.12, 0.075]], 16, WHITE, 0, [0.46, 0, -0.68]), bar([[0.52, 1.3, -0.62], [0.55, 1.7, -0.63], [0.5, 2.05, -0.62]], 0.012, '#c9853c'));
  parts.push(mould(blend(0.05, solid.block([0.46, 2.27, -0.72], [0.31, 0.12, 0.15], 0.045), solid.limb([0.46, 2.29, -0.7], [0.46, 2.29, -0.93], 0.13)), [0.05, 2.05, -1.1], [0.87, 2.5, -0.5], 0.024, (x, y, z) => {
    if (z < -0.915 && hypot(x - 0.46, y - 2.29) < 0.095) return '#10141b';
    if (z < -0.855 && Math.min(hypot(Math.abs(x - 0.46) - 0.235, y - 2.24)) < 0.045) return '#10141b';
    return y > 2.36 ? '#c8bfae' : WHITE;
  }).toNonIndexed());
  // Arm, folded out with its turret of tools over a rock.
  parts.push(bar([[-0.45, 0.95, -0.85], [-0.5, 1.02, -1.05]], 0.07, WHITE, 12), bar([[-0.5, 1.02, -1.05], [-0.38, 1.42, -1.5], [-0.3, 1.45, -1.62]], 0.05, WHITE, 12), bar([[-0.3, 1.45, -1.62], [-0.18, 0.95, -2.02], [-0.15, 0.8, -2.08]], 0.042, WHITE, 12), bar([[-0.36, 1.5, -1.5], [-0.22, 1.05, -1.9]], 0.012, '#55565a'));
  for (const [x, y, z] of [[-0.5, 1.02, -1.05], [-0.3, 1.45, -1.62], [-0.15, 0.8, -2.08]]) parts.push(dye(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 18).rotateZ(PI / 2).translate(x, y, z), '#4a4a4d'));
  parts.push(mould(blend(0.05, solid.limb([-0.15, 0.62, -2.14], [-0.15, 0.78, -2.14], 0.15), solid.limb([-0.15, 0.66, -2.14], [-0.38, 0.6, -2.2], 0.075), solid.limb([-0.15, 0.66, -2.14], [0.06, 0.58, -2.24], 0.085, 0.05), solid.limb([-0.15, 0.62, -2.2], [-0.12, 0.42, -2.32], 0.06, 0.03)), [-0.55, 0.3, -2.5], [0.25, 1.0, -1.9], 0.03, (x, y) => (y < 0.5 ? '#6d6d70' : x < -0.3 ? GOLD[0] : '#b7b2a8')).toNonIndexed());
  // Dust settles on every upward face.
  const dusted = join(parts), n = dusted.attributes.normal, color = dusted.attributes.color, at = dusted.attributes.position, dust = new THREE.Color(DUST), c = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    const cover = THREE.MathUtils.clamp(n.getY(i), 0, 1) * 0.5 + THREE.MathUtils.clamp(0.6 - at.getY(i), 0, 0.5) * 0.7;
    c.fromBufferAttribute(color, i).lerp(dust, Math.min(cover, 0.75)).toArray(color.array, i * 3);
  }
  return dusted;
}

/** Venera lander, scorched and half corroded: ring, pressure sphere, disc brake and helical aerial. */
export function buildVenera(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], RUST = '#7a5534', METAL = '#8d8272';
  const worn = (x: number, y: number, z: number) => (noise2(x * 5 + z * 3, y * 6 - z * 4, 21) > 0.12 ? RUST : METAL);
  parts.push(mould(blend(0.16, solid.ball([0, 1.2, 0], 0.5), solid.limb([0, 1.5, 0], [0, 1.95, 0], 0.27), solid.limb([0, 0.62, 0], [0, 0.8, 0], 0.3)), [-0.7, 0.3, -0.7], [0.7, 2.2, 0.7], 0.05, worn).toNonIndexed());
  parts.push(turned([[2.0, 0.3], [1.96, 1.02], [2.0, 1.07], [2.05, 1.02], [2.09, 0.3]], 48, (row, column) => (row === 1 || row === 2 ? METAL : column % 6 ? '#6d5b45' : '#4f4030')));
  parts.push(turned([[2.05, 0.4], [2.1, 0.43], [2.75, 0.43], [2.82, 0.38], [2.84, 0.1]], 32, (_, column, x, y, z) => (column % 4 ? worn(x, y, z) : '#4f4030')));
  parts.push(bar(Array.from({ length: 73 }, (_, i): P3 => [cos(i * 0.52) * 0.47, 2.1 + i * 0.0105, sin(i * 0.52) * 0.47]), 0.018, '#b9a679', 6, 220));
  // Crushable landing ring with its teeth.
  parts.push(skin(Array.from({ length: 49 }, (_, i) => Array.from({ length: 14 }, (_, k): P3 => { const a = (i / 48) * PI * 2, b = (k / 14) * PI * 2, r = 0.95 + cos(b) * 0.19; return [cos(a) * r, 0.2 + sin(b) * 0.17, sin(a) * r]; })), (_, __, x, y, z) => worn(x, y, z), false));
  for (let i = 0; i < 24; i++) { const a = (i / 24) * PI * 2; parts.push(moved(block(0.05, 0.22, 0.14, [0, 0, 0], '#5d4a36', 0.012), cos(a) * 1.18, 0.2, sin(a) * 1.18, -a)); }
  for (let i = 0; i < 16; i++) { const a = (i / 16) * PI * 2, b = a + (i % 2 ? 0.3 : -0.3); parts.push(bar([[cos(a) * 0.95, 0.34, sin(a) * 0.95], [cos(b) * 0.42, 0.98, sin(b) * 0.42]], 0.021, METAL)); }
  for (let i = 0; i < 6; i++) { const a = i * 1.047; parts.push(bar([[cos(a) * 0.34, 1.6, sin(a) * 0.34], [cos(a) * 0.8, 1.97, sin(a) * 0.8]], 0.018, METAL)); }
  // Camera ports, their dropped covers, the soil arm and a tool ring.
  for (const s of [-1, 1]) parts.push(dye(new THREE.CylinderGeometry(0.075, 0.09, 0.16, 18).rotateX(PI / 2 - 0.5).translate(s * 0.22, 1.12, -0.47), '#3a332c'), moved(turned([[0, 0.12], [0.06, 0.11], [0.1, 0.04]], 20, METAL), s * 0.55, 0.0, -1.75, 0));
  parts.push(bar([[0.45, 1.0, -0.3], [0.9, 0.55, -0.95], [1.15, 0.12, -1.35]], 0.026, METAL), bar([[0.45, 0.85, -0.32], [1.15, 0.1, -1.35]], 0.014, METAL), turned([[0, 0.09], [0.07, 0.1], [0.13, 0.05]], 14, RUST, 0, [1.16, 0, -1.37]));
  for (const s of [-1, 1]) parts.push(bar([[s * 0.4, 2.8, 0], [s * 0.5, 3.15, 0]], 0.012, METAL));
  return join(parts);
}

/** Boot prints as shallow ridged marks: a unit print, to be scaled and set along a path. */
export function buildPrint(bars = 5): THREE.BufferGeometry {
  return join(Array.from({ length: bars }, (_, i) => dye(new THREE.PlaneGeometry(1, 0.55 / bars).rotateX(-PI / 2).translate(0, 0, (i + 0.5) / bars - 0.5), '#ffffff')));
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Figure } from './figure';
import type { Furnisher } from './interiorKit';
import { JOINT, type Move } from './motion';

const { PI } = Math, TAU = PI * 2;

export interface Trainee { x: number; y: number; z: number; yaw: number; move: Move; seated?: boolean; shirt?: string; own?: number; bare?: boolean; seat?: number; props?: Figure['props'] }
type Placed = (piece: THREE.BufferGeometry, color: string, x?: number, y?: number, z?: number) => THREE.BufferGeometry;

const ink = new THREE.Color();
const tinted: Placed = (piece, color, x = 0, y = 0, z = 0) => {
  const g = (piece.index ? piece.toNonIndexed() : piece).translate(x, y, z), n = g.attributes.position.count;
  ink.set(color);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => ink.toArray()).flat()), 3));
  return g;
};
const along = (r: number, long: number, axis: 'x' | 'z', sides = 14) => { const g = new THREE.CylinderGeometry(r, r, long, sides); return axis === 'x' ? g.rotateZ(PI / 2) : g.rotateX(PI / 2); };
const STEEL = '#c3c9ce', RUBBER = '#1b1d20', PLATES = ['#b3262b', '#2456a8', '#d9a420', '#2f7a45'];

/** A bar along x with `pairs` of plates on its ends. */
function barbell(pairs: number, first = 0): THREE.BufferGeometry {
  const parts = [tinted(along(0.014, 1.34, 'x', 10), STEEL)];
  for (const s of [-1, 1]) {
    parts.push(tinted(along(0.025, 0.43, 'x', 12), STEEL, s * 0.885), tinted(along(0.034, 0.02, 'x', 12), STEEL, s * 0.665));
    for (let k = 0; k < pairs; k++) {
      const r = k && k === pairs - 1 ? 0.16 : 0.225, x = s * (0.71 + k * 0.062);
      parts.push(tinted(along(r, 0.05, 'x', 26), PLATES[(first + k) % 4], x), tinted(along(r * 0.86, 0.056, 'x', 22), RUBBER, x), tinted(along(0.05, 0.062, 'x', 14), STEEL, x));
    }
    parts.push(tinted(along(0.036, 0.03, 'x', 10), '#2a2d31', s * (0.71 + pairs * 0.062)));
  }
  return mergeGeometries(parts)!;
}

/** Lies along z, as a closed hand holds it. */
function dumbbell(r = 0.062): THREE.BufferGeometry {
  const parts = [tinted(along(0.014, 0.16, 'z', 8), STEEL)];
  for (const s of [-1, 1]) for (const [k, size] of [[0, 1], [1, 0.86]]) parts.push(tinted(along(r * size, 0.036, 'z', 6), RUBBER, 0, 0, s * (0.095 + k * 0.036)));
  return mergeGeometries(parts)!;
}

function kettlebell(color: string): THREE.BufferGeometry {
  const handle = new THREE.TorusGeometry(0.052, 0.013, 7, 14, PI * 1.35).rotateZ(-PI * 0.175);
  return mergeGeometries([tinted(new THREE.SphereGeometry(0.098, 18, 12), RUBBER), tinted(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 18), color), tinted(handle, STEEL, 0, 0.115, 0), tinted(new THREE.CylinderGeometry(0.066, 0.06, 0.02, 14), '#101214', 0, -0.09, 0)])!;
}

/** Everything in the training hall, and who is on it. Returns the people; `tick` moves belts and bags. */
export function furnishGym(f: Furnisher, group: THREE.Group, hall: { D: number; centerX: number; spanX: number; high: number; upper: number }): { people: Trainee[]; tick: (time: number) => void } {
  const { D, centerX: cx, spanX, high, upper } = hall, half = spanX / 2, back = -D / 2 + 0.25;
  const people: Trainee[] = [], ticks: Array<(time: number) => void> = [];
  const iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  const loose = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0) => {
    const holder = new THREE.Group(), mesh = new THREE.Mesh(geometry, iron);
    holder.position.set(x, y, z);
    holder.rotation.y = yaw;
    holder.add(mesh);
    group.add(holder);
    return mesh;
  };
  const cord = (x: number, y: number, z: number, yaw = 0, r = 0.005) => {
    const mesh = loose(tinted(new THREE.CylinderGeometry(r, r, 1, 6).rotateX(PI / 2), '#17191c'), x, y, z, yaw), from = new THREE.Vector3(), to = new THREE.Vector3();
    return (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      mesh.scale.z = from.set(ax, ay, az).distanceTo(to.set(bx, by, bz));
      mesh.lookAt(mesh.parent!.localToWorld(to));
    };
  };
  const held = (x: number, y: number, z: number, yaw: number, geometry: THREE.BufferGeometry): Figure['props'] => {
    const bar = loose(geometry, x, y, z, yaw);
    return (now) => { bar.position.set(now.barX, now.barY, now.barZ); bar.rotation.x = now.barTurn; };
  };
  const turn = new THREE.Matrix4();
  const pair = (x: number, y: number, z: number, yaw: number, r?: number): Figure['props'] => {
    const bells = [0, 1].map(() => loose(dumbbell(r), x, y, z, yaw));
    return (_now, rig) => bells.forEach((bell, i) => {
      const palm = rig.parts[JOINT.hand + i];
      bell.position.set(-0.022, -0.31, 0).applyMatrix4(palm);
      bell.quaternion.setFromRotationMatrix(turn.extractRotation(palm));
    });
  };

  // ---- Free weights, facing the mirrors on the end wall ----
  for (let k = 0; k < 8; k++) {
    const w = (spanX - 5) / 8, x = cx - half + 2.5 + (k + 0.5) * w;
    f.at(x, 0, back + 0.06).box(w - 0.03, 2.3, 0.02, 0, 1.45, 0, '#a9bcc6', 'metal').box(w - 0.03, 0.02, 0.05, 0, 0.29, 0.01, '#4c5258', 'metal');
  }
  f.at(cx - 4, 0, back + 0.62);
  for (const y of [0.42, 0.78, 1.12]) {
    f.box(9, 0.05, 0.34, 0, y, (0.9 - y) * 0.3, '#2b2f34', 'metal');
    for (let k = 0; k < 22; k++) f.add(dumbbell(0.045 + (y < 0.6 ? 0.03 : y < 0.9 ? 0.02 : 0.005) + k * 0.0006).translate(-4.25 + k * 0.405, y + 0.08, (0.9 - y) * 0.3), k % 2 ? '#25282c' : '#303439', 'matte');
  }
  for (const x of [-4.4, 0, 4.4]) f.box(0.08, 1.2, 0.5, x, 0.6, 0, '#d7ff1f', 'polished');
  const lift = back + 2.6;
  (['curl', 'press', 'raise'] as const).forEach((move, k) => people.push({ x: cx - 7 + k * 2.9, y: 0, z: lift, yaw: PI, move, own: 0.13 + k * 0.29, bare: k !== 2, props: pair(cx - 7 + k * 2.9, 0, lift, PI, [0.066, 0.075, 0.048][k]) }));
  people.push({ x: cx + 3.2, y: 0, z: lift, yaw: PI, move: 'swing', own: 0.41, bare: true, props: held(cx + 3.2, 0, lift, PI, kettlebell('#d7ff1f')) });
  for (let k = 0; k < 7; k++) f.at(cx + 5.4 + k * 0.42, 0.1, back + 0.6).add(new THREE.SphereGeometry(0.08 + k * 0.006, 14, 10), '#222529', 'matte').add(new THREE.TorusGeometry(0.05, 0.013, 6, 12, PI * 1.35).rotateZ(-PI * 0.175).translate(0, 0.108, 0), PLATES[k % 4], 'polished');

  // ---- Squat racks, platforms and benches ----
  const racks = back + 6.4;
  for (let k = 0; k < 3; k++) {
    const x = cx - half + 4.2 + k * 3.5;
    f.at(x, 0, racks, PI).box(2.9, 0.012, 2.6, 0, 0.006, -0.1, '#25282c').box(1.5, 0.014, 1.9, 0, 0.007, -0.1, '#8d6b48', 'polished');
    for (const s of [-1, 1]) {
      f.box(0.075, 2.35, 0.075, s * 0.58, 1.175, 0.14, '#d7ff1f', 'polished').box(0.075, 2.35, 0.075, s * 0.58, 1.175, 1.1, '#2b2f34', 'polished').box(0.06, 0.06, 0.96, s * 0.58, 2.3, 0.62, '#2b2f34', 'polished').box(0.06, 0.06, 1.1, s * 0.58, 0.05, 0.6, '#2b2f34', 'polished');
      f.box(0.05, 0.03, 0.17, s * 0.58, 1.367, 0.03, '#8d969c', 'metal').box(0.05, 0.07, 0.02, s * 0.58, 1.4, -0.055, '#8d969c', 'metal').box(0.05, 0.05, 0.7, s * 0.58, 0.62, -0.22, '#8d969c', 'metal');
      for (const [y, c] of [[0.5, 0], [0.98, 1], [1.46, 2]] as const) f.add(along(0.225, 0.06, 'x', 22).translate(s * 0.69, y, 1.1), PLATES[c], 'matte').add(along(0.02, 0.24, 'x', 8).translate(s * 0.72, y, 1.1), STEEL, 'metal');
    }
    f.box(1.16, 0.07, 0.07, 0, 2.3, 0.14, '#d7ff1f', 'polished').box(1.16, 0.07, 0.07, 0, 2.3, 1.1, '#2b2f34', 'polished');
    if (k !== 1) people.push({ x, y: 0, z: racks, yaw: PI, move: 'squat', own: 0.2 + k * 0.31, props: held(x, 0, racks, PI, barbell(k ? 2 : 3, k)) });
    else loose(barbell(1), x, 1.405, racks + 0.02);
  }
  people.push({ x: cx - half + 6, y: 0, z: racks + 1.1, yaw: 2.5, move: 'towel', own: 0.7 });
  for (let k = 0; k < 2; k++) {
    const x = cx + 4.2 + k * 3.8;
    f.at(x, 0, racks, PI).box(2.9, 0.014, 2.2, 0, 0.007, 0, '#25282c').box(1.25, 0.016, 2.2, 0, 0.008, 0, '#a07b52', 'polished');
    if (!k) people.push({ x, y: 0, z: racks, yaw: PI, move: 'deadlift', own: 0.55, bare: true, props: held(x, 0, racks, PI, barbell(4, 2)) });
    else loose(barbell(2, 1), x, 0.235, racks);
  }
  const press = racks + 4.6;
  for (let k = 0; k < 3; k++) {
    const x = cx - half + 4.2 + k * 3.1;
    f.at(x, 0, press, PI).soft(0.29, 0.09, 1.2, 0, 0.405, -0.3, '#1c1e22', 'fabric', 0.035).soft(0.27, 0.05, 1.16, 0, 0.35, -0.3, '#d7ff1f', 'polished', 0.02);
    for (const z of [-0.78, 0.18]) f.box(0.06, 0.34, 0.06, 0, 0.17, z, '#2b2f34', 'polished').box(0.5, 0.05, 0.06, 0, 0.025, z, '#2b2f34', 'polished');
    for (const s of [-1, 1]) f.box(0.06, 1.22, 0.06, s * 0.52, 0.61, -0.66, '#2b2f34', 'polished').box(0.05, 0.03, 0.17, s * 0.52, 1.17, -0.59, '#8d969c', 'metal').box(0.05, 0.07, 0.02, s * 0.52, 1.2, -0.51, '#8d969c', 'metal');
    f.box(1.1, 0.05, 0.05, 0, 0.3, -0.72, '#2b2f34', 'polished');
    if (k !== 1) people.push({ x, y: 0, z: press, yaw: PI, move: 'bench', own: 0.1 + k * 0.23, props: held(x, 0, press, PI, barbell(k ? 1 : 2, k + 1)) });
    else loose(barbell(1, 2), x, 1.2, press + 0.56);
  }
  // Somebody watching over the heavier bench.
  people.push({ x: cx - half + 4.2, y: 0, z: press + 1.25, yaw: PI, move: 'watch', own: 0.3, shirt: '#d7ff1f' });

  // ---- Cardio, looking out towards the front ----
  const belt = (() => {
    const c = document.createElement('canvas'); c.width = 8; c.height = 64;
    const g = c.getContext('2d')!; g.fillStyle = '#1c1e21'; g.fillRect(0, 0, 8, 64); g.fillStyle = '#34383d'; g.fillRect(0, 0, 8, 3); g.fillStyle = '#26292d'; g.fillRect(0, 30, 8, 5);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const running = D / 2 - 7.6;
  for (let k = 0; k < 5; k++) {
    const x = cx - half + 2.3 + k * 1.75, busy = k !== 2, jog = k % 2 === 0;
    f.at(x, 0, running).box(0.82, 0.13, 1.9, 0, 0.075, 0, '#2b2f34', 'polished').box(0.1, 0.03, 1.8, -0.35, 0.155, -0.02, '#4a5057', 'polished').box(0.1, 0.03, 1.8, 0.35, 0.155, -0.02, '#4a5057', 'polished').soft(0.86, 0.2, 0.36, 0, 0.12, 0.92, '#1c1e22', 'polished', 0.05);
    for (const s of [-1, 1]) f.box(0.06, 1.2, 0.1, s * 0.4, 0.72, 0.86, '#c3c9ce', 'metal').soft(0.05, 0.05, 0.62, s * 0.4, 1.06, 0.58, RUBBER, 'matte', 0.02);
    f.soft(0.86, 0.52, 0.07, 0, 1.45, 0.88, '#16181b', 'polished', 0.03, 0.3).at(x, 0, running, PI).box(0.7, 0.3, 0.01, 0, 1.49, -0.83, '#5cd3ff', 'glow').box(0.5, 0.03, 0.012, -0.06, 1.42, -0.827, '#d7ff1f', 'glow');
    const map = belt.clone(), run = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.78).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.9 }));
    map.repeat.set(1, 3); map.needsUpdate = true;
    run.position.set(x, 0.142, running);
    group.add(run);
    if (!busy) continue;
    ticks.push((time) => { map.offset.y = (time * (jog ? 2.9 : 1.35) * 3 / 1.78) % 1; });
    people.push({ x, y: 0.142, z: running, yaw: 0, move: jog ? 'run' : 'march', own: 0.15 + k * 0.2, bare: jog });
  }
  const bikes = running - 3.4;
  for (let k = 0; k < 4; k++) {
    const x = cx - half + 2.3 + k * 1.6, own = 0.2 + k * 0.24;
    f.at(x, 0, bikes).box(0.09, 0.07, 1.25, 0, 0.09, 0.2, '#2b2f34', 'polished').box(0.52, 0.05, 0.08, 0, 0.025, -0.36, RUBBER).box(0.52, 0.05, 0.08, 0, 0.025, 0.78, RUBBER);
    f.add(new THREE.CylinderGeometry(0.035, 0.035, 0.86, 10).rotateX(-0.24).translate(0, 0.52, -0.06), '#d7ff1f', 'polished').soft(0.17, 0.07, 0.27, 0, 0.945, -0.17, '#1c1e22', 'fabric', 0.03);
    f.add(new THREE.CylinderGeometry(0.032, 0.032, 1.06, 10).rotateX(-0.16).translate(0, 0.62, 0.47), '#d7ff1f', 'polished').add(along(0.018, 0.5, 'x', 8).translate(0, 1.15, 0.42), RUBBER, 'matte').box(0.2, 0.13, 0.02, 0, 1.24, 0.54, '#16181b', 'polished').at(x, 0, bikes, PI).box(0.16, 0.09, 0.006, 0, 1.24, -0.526, '#5cd3ff', 'glow');
    const wheel = loose(mergeGeometries([tinted(along(0.235, 0.028, 'x', 30), '#8d969c'), tinted(along(0.2, 0.034, 'x', 30), '#2b2f34'), tinted(new THREE.BoxGeometry(0.036, 0.4, 0.04), '#d7ff1f')])!, x, 0.32, bikes + 0.62);
    const crank = loose(mergeGeometries([tinted(along(0.075, 0.03, 'x', 18), STEEL), ...[-1, 1].flatMap((s) => [tinted(new THREE.BoxGeometry(0.02, 0.17, 0.03), STEEL, s * 0.05, -s * 0.085, 0), tinted(new THREE.BoxGeometry(0.1, 0.02, 0.08), RUBBER, s * 0.1, -s * 0.17, 0)])])!, x, 0.28, bikes + 0.17);
    if (k === 2) continue;
    ticks.push((time) => { const a = (time * TAU * (1.25 + own * 0.35)) % TAU; crank.rotation.x = a; wheel.rotation.x = (time * 14) % TAU; });
    people.push({ x, y: 0, z: bikes, yaw: 0, move: 'cycle', own, bare: k === 1 });
  }
  // Rowers beside the bikes.
  for (let k = 0; k < 2; k++) {
    const x = cx - half + 9.2 + k * 1.7;
    f.at(x, 0, bikes).box(0.09, 0.07, 1.6, 0, 0.3, -0.1, '#c3c9ce', 'metal').box(0.5, 0.05, 0.07, 0, 0.025, -0.86, RUBBER).box(0.06, 0.26, 0.06, 0, 0.16, -0.84, '#2b2f34', 'polished').box(0.5, 0.05, 0.07, 0, 0.025, 1.15, RUBBER);
    f.add(along(0.25, 0.14, 'x', 28).translate(0, 0.36, 1.05), '#2b2f34', 'polished').add(along(0.18, 0.15, 'x', 24).translate(0, 0.36, 1.05), '#14161a', 'matte').box(0.04, 0.6, 0.04, 0, 0.8, 0.98, '#2b2f34', 'polished').box(0.24, 0.17, 0.03, 0, 1.12, 0.94, '#16181b', 'polished');
    for (const s of [-1, 1]) f.soft(0.12, 0.03, 0.3, s * 0.11, 0.24, 0.66, RUBBER, 'matte', 0.012, -0.8);
    const seat = loose(tinted(new THREE.BoxGeometry(0.24, 0.05, 0.22), '#1c1e22'), x, 0, bikes), handle = loose(tinted(along(0.016, 0.44, 'x', 8), RUBBER), x, 0, bikes), chain = cord(x, 0, bikes);
    seat.position.set(0, 0.36, 0.2); handle.position.set(0, 0.62, 0.84); chain(0, 0.62, 0.84, 0, 0.46, 1);
    if (!k) people.push({ x, y: 0, z: bikes, yaw: 0, move: 'row', own: 0.35, bare: true, props: (now) => { seat.position.z = now.hipZ - 0.03; handle.position.set(0, now.barY, now.barZ); chain(0, now.barY, now.barZ, 0, 0.46, 1); } });
  }

  // ---- Bars, cables, bags and mats on the other side ----
  const side = cx + half - 3.4;
  f.at(side, 0, press - 0.6, -PI / 2);
  for (const x of [-1.9, 0, 1.9]) for (const z of [0, 1.5]) f.box(0.08, 2.75, 0.08, x, 1.375, z, z ? '#2b2f34' : '#d7ff1f', 'polished');
  for (const z of [0, 1.5]) f.box(3.9, 0.08, 0.08, 0, 2.72, z, '#2b2f34', 'polished').add(along(0.017, 3.8, 'x', 10).translate(0, 2.32, z), STEEL, 'metal');
  for (const x of [-1.9, 0, 1.9]) f.box(0.08, 0.08, 1.5, x, 2.72, 0.75, '#2b2f34', 'polished');
  people.push({ x: side, y: 0, z: press - 0.6 - 0.95, yaw: -PI / 2, move: 'pullup', own: 0.62, bare: true });

  const cable = press + 3;
  f.at(side, 0, cable, -PI / 2).soft(0.42, 0.09, 0.4, 0, 0.4, -0.02, '#1c1e22', 'fabric', 0.03).box(0.07, 0.36, 0.07, 0, 0.18, 0, '#2b2f34', 'polished').box(0.09, 2.5, 0.12, 0, 1.25, 0.86, '#2b2f34', 'polished').box(0.1, 0.1, 0.9, 0, 2.45, 0.5, '#2b2f34', 'polished').box(0.5, 0.05, 1.3, 0, 0.025, 0.4, '#2b2f34', 'polished').soft(0.4, 0.1, 0.12, 0, 0.62, 0.27, '#1c1e22', 'fabric', 0.04).box(0.05, 0.6, 0.05, 0, 0.34, 0.4, '#2b2f34', 'polished');
  for (const s of [-1, 1]) f.box(0.03, 2.3, 0.03, s * 0.16, 1.2, 0.98, STEEL, 'metal');
  const lat = loose(mergeGeometries([tinted(along(0.016, 0.76, 'x', 10), STEEL), ...[-1, 1].map((s) => tinted(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8).rotateZ(PI / 2 + s * 0.45), RUBBER, s * 0.48, -0.05, 0))])!, side, 0, cable, -PI / 2), stack = loose(tinted(new THREE.BoxGeometry(0.38, 0.5, 0.1), '#202327'), side, 0, cable, -PI / 2), line = cord(side, 0, cable, -PI / 2);
  people.push({ x: side, y: 0, z: cable, yaw: -PI / 2, move: 'pulldown', seated: true, seat: 0.44, own: 0.25, props: (now) => { lat.position.set(0, now.barY, now.barZ); line(0, now.barY, now.barZ, 0, 2.4, 0.2); stack.position.set(0, 0.45 + Math.max(0, 1.55 - now.barY), 0.98); } });

  for (let k = 0; k < 2; k++) {
    const x = cx + 2.8 + k * 2.6, z = press + 0.4;
    const top = high - 0.35, bag = loose(mergeGeometries([tinted(new THREE.CapsuleGeometry(0.17, 0.86, 5, 20), k ? '#2a2d31' : '#8e2a25', 0, -(top - 1.22), 0), tinted(new THREE.CylinderGeometry(0.173, 0.173, 0.1, 20), '#e8e4da', 0, -(top - 1.42), 0), tinted(new THREE.CylinderGeometry(0.008, 0.008, top - 1.84, 5), STEEL, 0, -(top - 1.84) / 2, 0)])!, x, top, z, PI);
    f.at(x, 0, z).box(0.5, 0.06, 0.5, 0, high - 0.33, 0, '#2b2f34', 'polished');
    if (k) continue;
    // Pushed by the fist that lands on it, then left to swing itself still.
    let lean = 0, speed = 0, last = 0;
    const fist = new THREE.Vector3();
    people.push({ x, y: 0, z: z + 0.92, yaw: PI, move: 'box', own: 0.4, bare: true, props: (_now, rig, time) => {
      const dt = Math.min(0.04, Math.max(0, time - last)); last = time;
      for (let i = 0; i < 2; i++) { fist.set(0, -0.34, 0).applyMatrix4(rig.parts[JOINT.hand + i]); if (fist.z > 0.6) speed += (fist.z - 0.6) * 26 * dt; }
      speed += (-lean * 9 - speed * 1.1) * dt; lean += speed * dt;
      bag.rotation.x = -lean;
    } });
  }
  const mats = running - 0.4;
  (['pushup', 'plank', 'crunch', 'lunge', 'rope', 'jacks'] as const).forEach((move, k) => {
    const x = cx + 4.6 + (k % 3) * 3.1, z = mats - 3.2 + Math.floor(k / 3) * 3.1;
    f.at(x, 0, z).soft(k > 2 ? 1.5 : 0.8, 0.024, k > 2 ? 1.5 : 2.1, 0, 0.012, 0, ['#3d6f8f', '#7a4a78', '#3f7a5a', '#33373c', '#33373c', '#33373c'][k], 'fabric', 0.01);
    const o: Trainee = { x, y: 0.024, z: k > 2 ? z : z + 0.05, yaw: k > 2 ? 0 : PI, move, own: 0.1 + k * 0.17, bare: k % 2 === 0 };
    if (move === 'lunge') o.props = pair(x, 0.024, z, 0, 0.055);
    if (move === 'rope') {
      const loop = Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * PI; return new THREE.Vector3(-Math.cos(a) * 0.36 * (1 + Math.sin(a) * 0.25), Math.sin(a) ** 0.7 * 0.97, 0); });
      o.props = held(x, 0.024, z, 0, tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop), 32, 0.005, 5), '#d7ff1f'));
    }
    people.push(o);
  });

  // ---- The desk by the door, water and towels ----
  const desk = cx + half - 4.6, front = D / 2 - 2.6;
  f.at(desk, 0, front, -PI / 2).soft(3.4, 1.04, 0.62, 0, 0.52, 0, '#23262a', 'polished', 0.04).soft(3.6, 0.06, 0.74, 0, 1.07, 0, '#b98d5e', 'polished', 0.02).box(3.3, 0.04, 0.02, 0, 0.16, 0.32, '#d7ff1f', 'glow').box(0.5, 0.32, 0.03, 0.8, 1.32, -0.1, '#16181b', 'polished').box(0.06, 0.12, 0.06, 0.8, 1.14, -0.1, '#16181b', 'polished');
  for (let k = 0; k < 5; k++) f.soft(0.3, 0.07, 0.22, -1.2, 1.14 + k * 0.07, 0, k % 2 ? '#f0ece2' : '#e3ded2', 'fabric', 0.03);
  people.push({ x: desk + 0.75, y: 0, z: front, yaw: -PI / 2, move: 'serve', own: 0.5, shirt: '#d7ff1f' });
  f.at(cx - half + 0.7, 0, bikes - 3, PI / 2).soft(0.4, 1.05, 0.36, 0, 0.525, 0, '#dfe5e8', 'polished', 0.03).rod(0.14, 0.14, 0.34, 0, 1.24, 0, '#7fb7d6', 'glass', 20).rod(0.14, 0.07, 0.05, 0, 1.07, 0, '#7fb7d6', 'glass', 20);
  people.push({ x: cx - half + 1.5, y: 0, z: bikes - 2.6, yaw: 0.6, move: 'drink', own: 0.8, bare: true }, { x: cx - half + 2.4, y: 0, z: bikes - 1.9, yaw: -2.6, move: 'talk', own: 0.2 });
  // Rubber underfoot wherever iron is set down.
  f.at(cx, 0, 0).box(spanX - 1.6, 0.006, 8.4, 0, 0.003, racks - 0.9, '#1d1f22');

  // ---- Upstairs, a yoga class ----
  const shades = ['#7a4a78', '#3d6f8f', '#3f7a5a', '#b0763a', '#8b3f4d', '#4f5a8c'];
  f.at(cx, upper, back + 0.05).box(9, 2.3, 0.02, 0, 1.4, 0, '#a9bcc6', 'metal');
  for (let k = 0; k < 7; k++) {
    const lead = k === 6, x = lead ? cx : cx - 3.4 + (k % 3) * 3.4, z = lead ? back + 2.4 : back + 5.6 + Math.floor(k / 3) * 3;
    f.at(x, upper, z).soft(0.72, 0.014, 1.95, 0, 0.007, 0, lead ? '#d8cdb8' : shades[k], 'fabric', 0.006);
    people.push({ x, y: upper + 0.014, z, yaw: lead ? 0 : PI, move: 'yoga', own: 0.5, bare: true, shirt: lead ? '#e8dfcf' : undefined });
  }
  return { people, tick: (time) => ticks.forEach((tick) => tick(time)) };
}

import * as THREE from 'three';
import { bar, dye, foil, join, mirrored, ring, skin, type P3 } from './skin';

/** Aircraft in metres, nose towards +Z, each one continuous skin with its colours in the vertices. */
const GLASS = '#10161c', RUBBER = '#1c1c1d', STEEL = '#8d9298';
const { smoothstep, lerp } = THREE.MathUtils;

export function aircraftMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.08 });
}

/** Twin-engined airliner, 38 m long: about the size of an A320. */
export function buildAirliner(livery: string, belly = '#c9ccd0'): THREE.BufferGeometry {
  const white = '#eef0f1', columns = 28, rows: P3[][] = [];
  for (let i = 0; i <= 78; i++) {
    const z = 18.8 - (i / 78) * 37.6, nose = Math.sqrt(Math.max(0, 1 - ((z - 12.6) / 6.25) ** 2)), tail = smoothstep(z, -20.5, -7);
    const r = 1.98 * (z > 12.6 ? Math.max(0.03, nose) : lerp(0.16, 1, tail ** 0.75));
    // The nose droops and the tail sweeps up, as they do on the real thing.
    const y = (z > 12.6 ? -0.42 * (1 - nose) : 0) + (1 - tail) * 1.15;
    const hump = 0.55 * Math.exp(-((z + 0.6) ** 2) / 22);
    rows.push(ring(z, r + hump * 0.25, r, r + hump * 0.45, columns, y));
  }
  const parts = [skin(rows, (row, c, _x, y, z) => {
    const side = Math.min(c, columns - 1 - c);
    if (z > 15.6 && z < 17.1 && side >= 1 && side <= 4 && y > 0.05) return GLASS;
    if (side === 6 && z < 13.5 && z > -11.5 && row % 2 === 0) return '#26303a';
    if (z < -9 - (y - 1) * 1.6) return livery;
    return y < -0.75 ? belly : white;
  })];
  const wing = skin([
    foil([1.0, -1.35, 5.6], 8.2, 0.13), foil([2.1, -1.2, 4.2], 6.4, 0.15), foil([3, -1.08, 3.5], 5.5, 0.14), foil([6.4, -0.72, 1.35], 3.9, 0.12),
    foil([11, -0.28, -1.2], 2.7, 0.11), foil([15.8, 0.2, -3.8], 1.75, 0.1), foil([16.7, 0.45, -4.4], 1.5, 0.1, 12, 0.35), foil([17.15, 1.2, -5.0], 1.15, 0.09, 12, 0.85), foil([17.35, 2.35, -5.75], 0.6, 0.09, 12, 1),
  ], (r) => (r >= 5 ? livery : '#c3c8cd'));
  const nacelle = skin([[5.4, 0.92], [5.28, 1.08], [4.6, 1.18], [3.2, 1.16], [1.9, 0.9], [1.15, 0.62]].map(([z, r]) => ring(z, r, r, r, 18, -2.35, 5.75)), (r) => (r === 0 ? STEEL : r === 4 ? '#5d6166' : livery), false);
  const intake = skin([[5.3, 0.95], [4.75, 0.86], [4.74, 0.3], [5.02, 0.02]].map(([z, r]) => ring(z, r, r, r, 18, -2.35, 5.75)), (r) => (r === 2 ? STEEL : '#22262a'), false);
  const exhaust = skin([[1.5, 0.58], [0.6, 0.34], [0.1, 0.05]].map(([z, r]) => ring(z, r, r, r, 14, -2.35, 5.75)), '#4a4d50', false);
  const pylon = skin([foil([5.75, -1.35, 4.4], 4.2, 0.06, 10, 1), foil([5.75, -0.72, 2.2], 3.2, 0.06, 10, 1)], '#c3c8cd');
  const stabiliser = skin([foil([0.1, 1.1, -13.4], 4.6, 0.1), foil([1, 1.2, -14.1], 3.6, 0.11), foil([6.2, 1.75, -17.2], 1.5, 0.09)], '#c3c8cd');
  const half = join([wing, nacelle, intake, exhaust, pylon, stabiliser]);
  const fin = skin([foil([0, 1.2, -9.2], 8.6, 0.05, 12, 1), foil([0, 2.4, -11.6], 6.2, 0.09, 12, 1), foil([0, 3.4, -13], 5, 0.1, 12, 1), foil([0, 7.9, -16.6], 2.1, 0.09, 12, 1)], livery);
  return join([...parts, mirrored(half), half, fin]);
}

/** Five-seat helicopter, 11 m long. The rotors are separate because they spin. */
export function buildHelicopter(paint: string, trim = '#e6e8ea'): THREE.BufferGeometry {
  const columns = 24;
  // z, half width, reach up, reach down, centre height, squareness
  const line: number[][] = [
    [2.75, 0.05, 0.05, 0.05, -0.32, 2], [2.62, 0.34, 0.26, 0.24, -0.3, 2], [2.3, 0.62, 0.52, 0.42, -0.24, 2.1], [1.8, 0.84, 0.86, 0.58, -0.16, 2.2], [1.25, 0.95, 1.12, 0.68, -0.12, 2.3],
    [0.6, 0.99, 1.24, 0.74, -0.1, 2.4], [-0.1, 0.98, 1.27, 0.76, -0.08, 2.5], [-0.8, 0.9, 1.22, 0.72, 0, 2.4], [-1.4, 0.72, 1.02, 0.58, 0.12, 2.2], [-1.95, 0.48, 0.72, 0.36, 0.3, 2],
    [-2.6, 0.27, 0.36, 0.24, 0.46, 2], [-3.6, 0.2, 0.22, 0.2, 0.55, 2], [-5.2, 0.16, 0.17, 0.16, 0.66, 2], [-6.8, 0.12, 0.13, 0.12, 0.78, 2], [-7.15, 0.03, 0.03, 0.03, 0.8, 2],
  ];
  const fine: P3[][] = [];
  for (let r = 0; r < line.length - 1; r++) for (let k = 0; k < (r < 9 ? 3 : 1); k++) {
    const t = k / (r < 9 ? 3 : 1), at = (i: number) => {
      const p = (n: number) => line[THREE.MathUtils.clamp(n, 0, line.length - 1)][i], [a, b, c, d] = [p(r - 1), p(r), p(r + 1), p(r + 2)];
      return i === 0 ? lerp(b, c, t) : Math.max(0.03, b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))));
    };
    fine.push(ring(at(0), at(1), at(2), at(3), columns, line[r][4] + (line[r + 1][4] - line[r][4]) * t, 0, at(5)));
  }
  fine.push(ring(line[14][0], 0.03, 0.03, 0.03, columns, 0.8));
  const body = skin(fine, (_r, c, _x, y, z) => {
    const side = Math.min(c, columns - 1 - c);
    // Windscreen, then two doors a side with a post between them.
    if (z > 1.05 && z < 2.5 && side <= 6) return GLASS;
    if (side >= 2 && side <= 5 && ((z < 0.95 && z > 0.05) || (z < -0.2 && z > -1.1))) return GLASS;
    return y < 0.02 + Math.max(0, -z - 1.4) * 0.14 ? trim : paint;
  });
  const cowl = skin([[0.75, 0.1, 0.1, 1.05], [0.5, 0.36, 0.34, 1.1], [0, 0.48, 0.5, 1.12], [-0.8, 0.46, 0.46, 1.08], [-1.5, 0.3, 0.32, 0.98], [-2.1, 0.12, 0.14, 0.86]].map(([z, w, h, y]) => ring(z, w, h, 0.5, 16, y)), (r) => (r === 1 ? '#2c3033' : paint));
  const mast = skin([[0, 0.17], [0.12, 0.11], [0.42, 0.075], [0.5, 0.2], [0.58, 0.16], [0.62, 0.02]].map(([y, r]) => Array.from({ length: 12 }, (_, c): P3 => [Math.sin((c / 12) * 6.2832) * r, 1.5 + y, -0.1 + Math.cos((c / 12) * 6.2832) * r])), '#3a3e42');
  const skid = join([
    bar([[0.95, -1.0, 2.35], [1.02, -1.38, 2.05], [1.03, -1.43, 1.6], [1.03, -1.43, -1.5]], 0.05, '#34383b', 8),
    bar([[0.35, -0.72, 1.0], [0.85, -0.95, 1.02], [1.03, -1.42, 1.05]], 0.05, '#34383b', 8), bar([[0.35, -0.72, -0.85], [0.85, -0.95, -0.87], [1.03, -1.42, -0.9]], 0.05, '#34383b', 8),
  ]);
  const tail = [
    skin([foil([0, 0.05, -6.35], 0.75, 0.12, 10, 1), foil([0, 0.75, -6.1], 1.25, 0.16, 10, 1), foil([0, 2.0, -6.95], 0.6, 0.12, 10, 1)], paint),
    skin([foil([-1.15, 0.68, -4.95], 0.5, 0.12, 10), foil([0, 0.66, -4.75], 0.75, 0.16, 10), foil([1.15, 0.68, -4.95], 0.5, 0.12, 10)], paint),
    bar([[0.1, 0.8, -6.75], [0.42, 0.8, -6.75]], 0.05, '#3a3e42'),
  ];
  return join([body, cowl, mast, mirrored(skid), skid, ...tail]);
}

/** Main and tail rotor: `blades` read when slow, `disc` when they blur at speed. */
export function buildRotor(radius: number, blades: number): { blades: THREE.BufferGeometry; disc: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < blades; i++) {
    const droop = (x: number) => -0.05 * radius * (x / radius) ** 2;
    parts.push(skin([0.06, 0.2, 0.6, 1].map((t) => foil([t * radius, droop(t * radius), t < 0.1 ? 0.04 : 0.1], t < 0.1 ? 0.09 : 0.24, 0.12, 6)), (r) => (r === 2 ? '#3b3f43' : '#26292c')).rotateY((i / blades) * Math.PI * 2));
  }
  return { blades: join(parts), disc: new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2) };
}

/** A spinning rotor as the eye sees it: a faint disc with a bright rim and passing streaks. */
export function rotorBlurMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; vec4 at = vec4( position, 1.0 );
      #ifdef USE_INSTANCING
        at = instanceMatrix * at;
      #endif
      gl_Position = projectionMatrix * modelViewMatrix * at; }`,
    fragmentShader: `varying vec2 vAt; uniform float uTime; void main() { float r = length( vAt ), a = atan( vAt.y, vAt.x );
      float streak = pow( 0.5 + 0.5 * cos( a * 4.0 - uTime * 9.0 ), 6.0 );
      gl_FragColor = vec4( vec3( 0.05 ), ( 0.10 + 0.22 * streak + 0.12 * smoothstep( 0.9, 0.97, r ) ) * smoothstep( 0.08, 0.2, r ) * smoothstep( 1.0, 0.985, r ) ); }`,
  });
}

/** Non-rigid airship, 60 m long: panelled envelope, four fins growing out of it, cabin with windows underneath. */
export function buildBlimp(stripe: string): THREE.BufferGeometry {
  const columns = 36, silver = '#cfd4d8', rows: P3[][] = [], half = 30;
  for (let i = 0; i <= 46; i++) {
    const t = i / 46, z = half - (1 - Math.cos(t * Math.PI)) * half, s = (half - z) / (2 * half);
    const r = Math.max(0.05, 7.6 * 2.02 * Math.sqrt(s) * (1 - s) ** 0.72);
    rows.push(ring(z, r, r, r, columns).map(([x, y, at], c): P3 => { const pull = c % 3 === 0 ? 0.992 : 1.004; return [x * pull, y * pull, at]; }));
  }
  const envelope = skin(rows, (row, c, _x, _y, z) => (row < 2 ? '#6b7278' : [8, 9].includes(Math.min(c, columns - 1 - c)) && z < 24 && z > -16 ? stripe : silver));
  const fins: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) fins.push(skin([foil([0, 1.6, -14.5], 13, 0.06, 14, 1), foil([0, 4.4, -17], 9.6, 0.075, 14, 1), foil([0, 9.2, -20.6], 5.6, 0.07, 14, 1), foil([0, 9.7, -21.4], 4, 0.04, 14, 1)], (r) => (r >= 1 ? stripe : silver)).rotateZ(Math.PI / 4 + (i * Math.PI) / 2));
  const cabin = skin([[7.4, 0.2, 0.15], [7.1, 0.85, 0.75], [6.3, 1.25, 1.2], [5, 1.4, 1.45], [4, 1.42, 1.5], [3, 1.42, 1.5], [2, 1.42, 1.5], [1, 1.42, 1.5], [0, 1.4, 1.45], [-1.6, 1.15, 1.1], [-2.8, 0.5, 0.5], [-3.2, 0.1, 0.1]].map(([z, w, d]) => ring(z, w, 1.7, d, 20, -8, 0, 2.8)), (r, c, x, y) => {
    const side = Math.min(c, 19 - c);
    return y < -7.35 && y > -8.7 && side >= 3 && (r < 3 || Math.abs(x) > 1.1) && r < 8 ? GLASS : y < -8.9 ? stripe : '#e4e7ea';
  });
  const engine = join([
    skin([[1.5, 0.1], [1.25, 0.42], [0.5, 0.52], [-0.6, 0.46], [-1.3, 0.2]].map(([z, r]) => ring(z, r, r, r, 14, -8.1, 2.9)), (r) => (r === 0 ? STEEL : '#e4e7ea')),
    bar([[1.2, -8.2, 0], [2.6, -8.1, 0]], 0.13, STEEL),
    dye(new THREE.TorusGeometry(1.15, 0.09, 8, 28).translate(2.9, -8.1, -1.35), '#e4e7ea'),
    dye(new THREE.BoxGeometry(2.1, 0.13, 0.05).rotateZ(0.5).translate(2.9, -8.1, -1.35), RUBBER),
  ]);
  return join([envelope, ...fins, cabin, mirrored(engine), engine, bar([[0, -9.4, 1.5], [0, -10.2, 1.5]], 0.1, STEEL), dye(new THREE.TorusGeometry(0.26, 0.12, 8, 16).rotateY(Math.PI / 2).translate(0, -10.4, 1.5), RUBBER)]);
}

export const BALLOON_PATTERNS: Array<(gore: number, height: number) => string> = [
  (g) => ['#c8372d', '#efe6d2'][g % 2],
  (g, h) => (h > 0.36 && h < 0.6 ? (g % 4 < 2 ? '#f0c23c' : '#274b8f') : '#274b8f'),
  (g, h) => ['#d9542b', '#e98b2e', '#f1bd43', '#4a9a6d', '#2f6ea8', '#65408f'][(g + Math.floor(h * 14)) % 6],
];

/** Hot-air balloon, 25 m tall with its basket on the ground at y 0: a gathered envelope of 24 gores. */
export function buildBalloon(pattern: (gore: number, height: number) => string): THREE.BufferGeometry {
  const gores = 24, columns = gores * 3, rows: P3[][] = [];
  // Near-straight cone below, round crown above: the shape hot air pulls the cloth into.
  const profile = new THREE.SplineCurve([[1.7, 0], [3.7, 0.15], [5.7, 0.3], [7.45, 0.45], [8.4, 0.57], [8.62, 0.67], [8.2, 0.78], [6.8, 0.88], [4.3, 0.955], [2, 0.99], [0.05, 1]].map(([r, h]) => new THREE.Vector2(r, h)));
  for (let i = 0; i <= 34; i++) {
    const { x: r, y: h } = profile.getPoint(i / 34), y = 6.6 + 18.4 * h;
    rows.push(Array.from({ length: columns }, (_, c) => { const a = (c / columns) * Math.PI * 2, puff = c % 3 === 0 ? 1 - 0.022 * smoothstep(h, 0, 0.3) : 1.006; return [Math.sin(a) * r * puff, y, Math.cos(a) * r * puff]; }));
  }
  const envelope = skin(rows, (r, c) => pattern(Math.floor(c / 3), r / 34), false);
  const square = (y: number, half: number): P3[] => ring(0, half, half, half, 44, 0, 0, 6).map(([x, z]) => [x, y, z]);
  const wicker = ['#8a6136', '#7c5630'];
  const basket = skin([square(0.02, 0.5), square(0.02, 0.68), ...Array.from({ length: 16 }, (_, i) => square(0.1 + i * 0.062, 0.7 + (i % 2) * 0.014)), square(1.08, 0.77), square(1.13, 0.77), square(1.16, 0.7), square(1.1, 0.63), square(0.14, 0.62), square(0.12, 0.02)], (r, c) => (r >= 17 && r <= 20 ? '#4b2f1c' : wicker[(r + (c >> 1)) % 2]), false);
  const rig: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, x = Math.sin(a), z = Math.cos(a);
    rig.push(bar([[x * 0.9, 1.1, z * 0.9], [x * 0.62, 2.35, z * 0.62]], 0.03, STEEL), bar([[x * 0.62, 2.35, z * 0.62], [x * 1.68, 6.65, z * 1.68]], 0.014, '#5b5f63', 4));
    for (const turn of [-0.4, 0.4]) rig.push(bar([[x * 0.62, 2.35, z * 0.62], [Math.sin(a + turn) * 1.7, 6.65, Math.cos(a + turn) * 1.7]], 0.012, '#5b5f63', 4));
  }
  rig.push(dye(new THREE.TorusGeometry(0.62, 0.035, 8, 24).rotateX(Math.PI / 2).translate(0, 2.35, 0), STEEL));
  for (const x of [-0.18, 0.18]) rig.push(dye(new THREE.CylinderGeometry(0.13, 0.1, 0.4, 14, 1, true).translate(x, 2.5, 0), STEEL), dye(new THREE.CylinderGeometry(0.12, 0.12, 0.7, 12).translate(x * 2.2, 0.5, -0.42), '#a8adb1'));
  // Two passengers and a pilot, shoulders above the rim.
  const people = ([[-0.28, 0.2, '#b0452f', '#d9a57f'], [0.3, 0.25, '#2f5d7c', '#8a5a3c'], [0.05, -0.3, '#4c6b3c', '#e0b392']] as const).flatMap(([x, z, coat, face]) => {
    const across = (y: number, w: number, d: number) => ring(0, w, d, d, 12).map(([px, pz]): P3 => [x + px, y, z + pz]);
    return [skin([across(0.15, 0.15, 0.12), across(1, 0.17, 0.12), across(1.36, 0.21, 0.12), across(1.46, 0.15, 0.09), across(1.5, 0.06, 0.06), across(1.58, 0.055, 0.055), across(1.62, 0.07, 0.085), across(1.7, 0.078, 0.095), across(1.78, 0.07, 0.088), across(1.83, 0.03, 0.04)], (r) => (r < 4 ? coat : r < 7 ? face : '#33241a')), bar([[x + 0.19, 1.38, z], [x + 0.3, 1.15, z + 0.12], [x + 0.2, 1.16, z + 0.32]], 0.045, coat)];
  });
  return join([envelope, basket, ...rig, ...people]);
}

/** Tower crane: lattice mast and jib, cab, counterweights. The jib turns about its own origin on top of the mast. */
export function buildTowerCrane(height: number, reach: number): { mast: THREE.BufferGeometry; jib: THREE.BufferGeometry } {
  const yellow = '#d9a21c', mast: THREE.BufferGeometry[] = [], jib: THREE.BufferGeometry[] = [], stick = (into: THREE.BufferGeometry[], a: P3, b: P3, r: number, color = yellow) => into.push(bar([a, b], r, color, 4));
  const corner: Array<[number, number]> = [[-0.95, -0.95], [0.95, -0.95], [0.95, 0.95], [-0.95, 0.95]], bay = 2.8, bays = Math.round(height / bay);
  for (const [x, z] of corner) stick(mast, [x, 0, z], [x, bays * bay, z], 0.11);
  for (let i = 0; i < bays; i++) corner.forEach(([x, z], k) => {
    const [u, w] = corner[(k + 1) % 4], y = i * bay;
    stick(mast, [x, y, z], [u, y, w], 0.05);
    stick(mast, i % 2 ? [x, y, z] : [u, y, w], i % 2 ? [u, y + bay, w] : [x, y + bay, z], 0.05);
  });
  mast.push(dye(new THREE.BoxGeometry(5.4, 1.2, 5.4).translate(0, 0.45, 0), '#8f8e89'), skin([0, 0.3, 0.9, 1.2].map((y, i) => ring(0, i % 3 ? 1.35 : 1.1, i % 3 ? 1.35 : 1.1, i % 3 ? 1.35 : 1.1, 20).map(([x, z]): P3 => [x, bays * bay + y - 0.2, z])), '#4a4d50'));
  // Triangular section: two rails below, one above.
  const beam = (from: number, to: number) => {
    const count = Math.round(Math.abs(to - from) / 2.4), step = (to - from) / count;
    for (const [x, y] of [[-0.65, 0], [0.65, 0], [0, 1.25]]) stick(jib, [x, y, from], [x, y, to], 0.08);
    for (let i = 0; i < count; i++) { const z = from + i * step, m = z + step / 2; stick(jib, [-0.65, 0, z], [0.65, 0, z], 0.045); for (const x of [-0.65, 0.65]) { stick(jib, [x, 0, z], [0, 1.25, m], 0.045); stick(jib, [0, 1.25, m], [x, 0, z + step], 0.045); } }
  };
  beam(1, reach); beam(-1, -14);
  for (const x of [-0.6, 0.6]) stick(jib, [x, 0, 0], [0, 7.5, 0], 0.11);
  stick(jib, [0, 0, 1.2], [0, 7.5, 0], 0.08);
  stick(jib, [0, 7.5, 0], [0, 1.25, reach * 0.62], 0.05, '#55595d');
  stick(jib, [0, 7.5, 0], [0, 1.25, -13], 0.05, '#55595d');
  for (let i = 0; i < 4; i++) jib.push(dye(new THREE.BoxGeometry(1.5, 2.6, 0.62).translate(0, -0.7, -13.4 + i * 0.7), '#8f8e89'));
  jib.push(skin([[1.5, 0.75, 0.8], [1.3, 0.85, 1], [-0.2, 0.85, 1], [-0.4, 0.75, 0.9]].map(([z, w, h]) => ring(z, w, h, h, 20, -1.1, 1.7, 5)), (r, _c, _x, y) => (y > -1.25 && r < 2 ? GLASS : '#e4e2da')));
  const trolley = reach * 0.68;
  jib.push(dye(new THREE.BoxGeometry(1.5, 0.25, 1.2).translate(0, -0.15, trolley), '#4a4d50'));
  for (const x of [-0.25, 0.25]) stick(jib, [x, -0.2, trolley], [x * 0.5, -19, trolley], 0.03, '#2d3033');
  jib.push(skin([[0, 0.12], [-0.25, 0.3], [-0.9, 0.3], [-1.15, 0.1]].map(([y, r]) => ring(0, r, r, r, 10).map(([x, z]): P3 => [x, y - 18.9, trolley + z])), yellow));
  for (const x of [-1.5, 1.5]) stick(jib, [0, -20, trolley], [x, -22, trolley], 0.025, '#2d3033');
  for (let k = 0; k < 5; k++) jib.push(dye(new THREE.CylinderGeometry(0.09, 0.09, 7, 6).rotateZ(Math.PI / 2).translate(0, -22.1 + (k % 2) * 0.16, trolley - 0.4 + k * 0.2), '#7b4a33'));
  return { mast: join(mast), jib: join(jib) };
}

/** Four-seat high-wing light aircraft, 8.3 m long. */
export function buildLightPlane(stripe = '#b3322c'): THREE.BufferGeometry {
  const columns = 24, white = '#eceeef';
  const line = [[2.55, 0.12, 0.12, 0.12, -0.12], [2.5, 0.4, 0.36, 0.36, -0.1], [2.1, 0.5, 0.42, 0.5, -0.08], [1.35, 0.55, 0.48, 0.58, -0.05], [1.1, 0.56, 0.62, 0.6, -0.04], [0.75, 0.56, 0.92, 0.6, -0.04], [0.45, 0.56, 1.02, 0.6, -0.04], [-0.1, 0.56, 1.03, 0.6, -0.04], [-0.5, 0.55, 1.02, 0.59, -0.03], [-1.1, 0.5, 0.92, 0.52, 0], [-1.7, 0.42, 0.62, 0.42, 0.05], [-3, 0.27, 0.32, 0.26, 0.18], [-4.5, 0.14, 0.16, 0.14, 0.3], [-5.6, 0.03, 0.06, 0.05, 0.4]];
  const body = skin(line.map(([z, w, up, down, y]) => ring(z, w, up, down, columns, y, 0, 2.7)), (r, c, _x, y, z) => {
    const side = Math.min(c, columns - 1 - c);
    if ((r === 3 || r === 4) && side <= 4) return GLASS;
    if (r >= 5 && r <= 8 && r !== 7 && side >= 2 && side <= 4) return GLASS;
    return side === 6 || side === 7 ? stripe : y < -0.4 && z > -3 ? '#d5d8db' : white;
  });
  const half = join([
    skin([foil([0, 0.98, 0.95], 1.6, 0.13), foil([0.6, 1.0, 0.95], 1.6, 0.13), foil([3, 1.05, 0.92], 1.55, 0.13), foil([5.4, 1.13, 0.72], 1.1, 0.12), foil([5.52, 1.15, 0.6], 0.8, 0.05)], (r) => (r === 3 ? stripe : white)),
    bar([[0.52, -0.42, 0.45], [2.6, 0.98, 0.4]], 0.035, white),
    skin([foil([0, 0.32, -4.35], 1.15, 0.1, 10), foil([1.65, 0.36, -4.65], 0.75, 0.1, 10)], white),
    bar([[0.4, -0.5, -0.1], [0.95, -1.05, -0.12], [1.12, -1.12, -0.12]], 0.05, white),
    dye(new THREE.TorusGeometry(0.17, 0.08, 10, 20).rotateY(Math.PI / 2).translate(1.18, -1.15, -0.12), RUBBER),
  ]);
  return join([body, mirrored(half), half,
    skin([foil([0, 0.35, -3.4], 2.3, 0.05, 12, 1), foil([0, 0.75, -4.1], 1.5, 0.09, 12, 1), foil([0, 1.75, -4.75], 0.8, 0.09, 12, 1)], stripe),
    skin([[2.5, 0.2], [2.68, 0.17], [2.85, 0.02]].map(([z, r]) => ring(z, r, r, r, 14, -0.1)), stripe),
    dye(new THREE.BoxGeometry(1.85, 0.12, 0.03).rotateZ(0.7).translate(0, -0.1, 2.62), '#2a2c2e'),
    bar([[0, -0.55, 1.9], [0, -1.15, 1.95]], 0.05, white), dye(new THREE.TorusGeometry(0.14, 0.07, 10, 18).rotateY(Math.PI / 2).translate(0, -1.17, 1.95), RUBBER),
  ]);
}

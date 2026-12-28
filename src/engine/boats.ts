import * as THREE from 'three';
import { bar, dye, join, mirrored, ring, skin, type P3 } from './skin';

/** Vessels in metres, bow towards +Z, waterline at y 0. Paint is in the vertices. */

/** One slice of an open hull: outside plating, bulwark, then the deck between them. */
function frame(z: number, beam: number, rail: number, keel: number, deck: number, fullness: number): P3[] {
  const outside: Array<[number, number]> = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; outside.push([beam * (1 - (1 - fullness) * t) * Math.cos(t * Math.PI / 2) ** (0.35 + 0.4 * (1 - fullness)), THREE.MathUtils.lerp(rail, keel, t)]); }
  const inner = Math.max(0.01, beam - Math.min(0.18, beam * 0.4));
  const right: P3[] = outside.map(([x, y]) => [x, y, z]);
  return [[0, deck, z], [inner, deck, z], [inner, rail, z], ...right, ...right.slice(0, -1).reverse().map(([x, y]): P3 => [-x, y, z]), [-inner, rail, z], [-inner, deck, z]];
}

const hull = (rows: number[][], topside: string, bottom: string, deck: string) =>
  skin(rows.map(([z, beam, rail, keel, floor, full]) => frame(z, beam, rail, keel, floor, full)), (_r, c, _x, y) => {
    const n = rows.length ? 19 : 0;
    if (c <= 1 || c >= n - 2) return deck;
    if (c === 2 || c === n - 3) return '#e8e6df';
    return y < 0.02 * rows[0][2] ? bottom : topside;
  });

/** Working boat, 11 m: high bow, wheelhouse forward, net drum and gantry aft. */
export function buildHarbourBoat(): THREE.BufferGeometry {
  const body = hull([
    [-5.2, 1.5, 0.95, -0.5, 0.55, 0.9], [-5.0, 1.62, 0.95, -0.7, 0.55, 0.9], [-3, 1.75, 0.92, -0.85, 0.55, 0.85], [-0.5, 1.8, 1.0, -0.9, 0.6, 0.75], [1.5, 1.72, 1.18, -0.85, 0.66, 0.62],
    [3.2, 1.36, 1.48, -0.7, 0.8, 0.45], [4.5, 0.86, 1.78, -0.42, 1.05, 0.3], [5.4, 0.36, 2.0, 0.1, 1.45, 0.2], [5.85, 0.03, 2.1, 0.9, 1.95, 0.2],
  ], '#ffffff', '#6d2a22', '#7a6a55');
  const across = (y: number, w: number, back: number, front: number): P3[] => ring(0, w, (front - back) / 2, (front - back) / 2, 24, (front + back) / 2, 0, 5).map(([x, z]) => [x, y, z]);
  const house = skin([across(0.6, 1.16, 0.2, 2.75), across(1.55, 1.14, 0.2, 2.72), across(1.62, 1.13, 0.2, 2.7), across(2.3, 1.06, 0.24, 2.5), across(2.36, 1.06, 0.24, 2.48), across(2.44, 1.2, 0.05, 2.72), across(2.52, 1.2, 0.05, 2.72), across(2.6, 0.9, 0.3, 2.4)], (r) => (r === 2 ? '#141a20' : r >= 5 ? '#d8dad8' : '#efeee8'));
  const rig = [
    bar([[-1.35, 0.6, -4], [-1.2, 2.7, -4.1], [0, 3.05, -4.1], [1.2, 2.7, -4.1], [1.35, 0.6, -4]], 0.07, '#c9c6bb', 8),
    bar([[0, 3.05, -4.1], [0, 4.2, 0.9]], 0.018, '#4d5154', 4), bar([[0, 2.55, 0.9], [0, 4.4, 0.8]], 0.05, '#c9c6bb'),
    dye(new THREE.CylinderGeometry(0.42, 0.42, 1.5, 18).rotateZ(Math.PI / 2).translate(0, 1.05, -2.9), '#2f5f52'),
    ...[-0.8, 0.8].map((x) => dye(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 20).rotateZ(Math.PI / 2).translate(x, 1.05, -2.9), '#8d9298')),
    dye(new THREE.BoxGeometry(0.95, 0.5, 0.7).translate(-0.9, 0.82, -0.7), '#3f6c94'), dye(new THREE.BoxGeometry(0.95, 0.5, 0.7).translate(-0.85, 1.3, -0.72), '#c7cbc8'),
    dye(new THREE.TorusGeometry(0.28, 0.07, 8, 20).rotateY(Math.PI / 2).translate(1.2, 1.95, 0.6), '#d8542c'),
  ];
  const rails = join([bar([[1.68, 1.25, 1.6], [1.35, 1.95, 3.2], [0.85, 2.25, 4.5], [0.1, 2.55, 5.7]], 0.025, '#d5d7d8', 5), ...[[1.35, 1.48, 1.95, 3.2], [0.85, 1.78, 2.25, 4.5], [0.4, 2.0, 2.42, 5.3]].map(([x, a, b, z]) => bar([[x, a, z], [x, b, z]], 0.02, '#d5d7d8', 5)),
    ...[-2.6, -1, 0.8].map((z) => dye(new THREE.TorusGeometry(0.2, 0.1, 8, 14).rotateY(Math.PI / 2).translate(1.84, 0.55, z), '#1b1c1d'))]);
  return join([body, house, mirrored(rails), rails, ...rig]);
}

/** Container feeder ship, 128 m long. */
export function buildCargoShip(): THREE.BufferGeometry {
  const body = hull([
    [-64, 8.6, 8.2, 1.2, 7, 0.75], [-62, 10.2, 8.2, -2, 7, 0.85], [-54, 11, 8.2, -5, 7, 0.92], [0, 11, 8.2, -6, 7, 0.95], [36, 10.8, 8.4, -6, 7, 0.9], [48, 9, 9.6, -6, 7.6, 0.65], [57, 5.6, 11.2, -5.4, 9.6, 0.4], [63, 2.2, 12.2, -3, 11.2, 0.25], [66, 0.12, 12.6, 2, 12.3, 0.2],
  ], '#26435e', '#7a2d24', '#6b4a3e');
  const across = (y: number, w: number, back: number, front: number): P3[] => ring(0, w, (front - back) / 2, (front - back) / 2, 28, (front + back) / 2, 0, 7).map(([x, z]) => [x, y, z]);
  const levels: P3[][] = [], shades: string[] = [];
  for (let i = 0; i < 6; i++) { const y = 7 + i * 2.9, w = 9.6 - i * 0.25, f = -44.5 - i * 0.18; levels.push(across(y, w, -56, f), across(y + 1.2, w, -56, f), across(y + 2.2, w, -56, f), across(y + 2.75, w, -56, f)); shades.push('#eceae2', i === 5 ? '#141a20' : '#55616b', '#eceae2', '#d9d7cf'); }
  levels.push(across(24.5, 11, -52, -44), across(25, 11, -52, -44)); shades.push('#eceae2', '#eceae2');
  const funnel = skin([across(7, 2.6, -62, -57.5), across(23, 2.3, -61.5, -58), across(25.5, 2.2, -61.4, -58.1), across(27, 2.1, -61.3, -58.2), across(27, 1.4, -60.8, -58.7)], (r) => (r === 1 ? '#c8372d' : r === 3 ? '#1d1e1f' : '#26435e'));
  const paint = ['#9c3b2c', '#2f5f8a', '#c7742c', '#4c6e54', '#8d9197', '#6f2f3a', '#d7d3c6', '#275a63'], boxes: THREE.BufferGeometry[] = [];
  for (let bay = 0; bay < 7; bay++) for (let row = 0; row < 8; row++) {
    const hash = (n: number) => { const s = Math.sin((bay * 31 + row * 7 + n * 13) * 12.9898) * 43758.5453; return s - Math.floor(s); }, high = 2 + Math.floor(hash(1) * 3);
    for (let k = 0; k < high; k++) boxes.push(dye(new THREE.BoxGeometry(2.42, 2.55, 11.9).translate((row - 3.5) * 2.5, 8.6 + k * 2.6, -36 + bay * 12.6), paint[Math.floor(hash(k + 3) * paint.length)]));
  }
  const cranes = [bar([[0, 24.8, -46], [0, 32, -46]], 0.25, '#e8e6df'), dye(new THREE.BoxGeometry(5, 0.3, 0.5).translate(0, 30, -46), '#e8e6df'), bar([[0, 12, 60], [0, 20, 60]], 0.22, '#e8e6df')];
  return join([body, skin(levels, (r) => shades[r] ?? '#d9d7cf'), funnel, ...boxes, ...cranes]);
}

/** Foam trailing behind a vessel: unit strip from the stern (z 0) back to z -1. */
export function wakeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uNight: { value: 0 } },
    vertexShader: 'varying vec2 vAt; varying vec3 vWorld; void main() { vAt = vec2( position.x * 2.0, - position.z ); vec4 w = modelMatrix * instanceMatrix * vec4( position, 1.0 ); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 vAt; varying vec3 vWorld; uniform float uTime, uNight;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.99, 78.23 ) ) ) * 43758.5 ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + 1.0 ), f.x ), f.y ); }
      void main() { float spread = 0.16 + vAt.y * 0.8, across = abs( vAt.x ) / spread, churn = n( vWorld.xz * 0.9 + uTime * 0.3 ) * 0.6 + n( vWorld.xz * 2.7 ) * 0.4;
        float arms = exp( - pow( ( across - 0.92 ) / 0.13, 2.0 ) ) * 0.7, middle = smoothstep( 0.5, 0.0, across * ( 0.6 + vAt.y ) ) * ( 1.0 - vAt.y );
        float a = ( arms + middle ) * smoothstep( 0.32, 0.62, churn ) * pow( 1.0 - vAt.y, 1.4 );
        gl_FragColor = vec4( vec3( 0.82, 0.88, 0.9 ) * ( 1.0 - uNight * 0.85 ), a * 0.8 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

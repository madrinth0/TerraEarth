import * as THREE from 'three';
import type { PlanetarySurfaceHandle } from './planetSurface';
import type { BuildingFootprintMeta } from './proceduralCrowdBehavior';
import { dye, join } from './skin';

/**
 * The hall of the Orrery. A floor of black stone and columns that go up out of sight, in rows that
 * have no end, and in the middle the machine: rings within rings, each carrying lamps, and each lamp a
 * world. Those named are the ones the player has met; whether they burn is the player's doing.
 */
const STEP = 17, ROWS = 11, HEART = new THREE.Vector3(0, 13.5, -38), CLEAR = 32, LAMPS = 84, SMALL = new THREE.Vector3(3.4, 1.42, 19);
const NAMED: ReadonlyArray<readonly [id: string, name: string, color: string]> = [
  ['home', 'Your Earth', '#9fd0ff'], ['ember', 'Ember Earth', '#ff7a35'], ['chorus', 'Chorus Earth', '#8dffc9'],
  ['patchwork', 'Patchwork Earth', '#ff9ad8'], ['minute', 'The Last Minute', '#ffc46b'], ['hollow', 'Hollow Earth', '#c9b4ff'],
];
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
/** All the light there is comes from the lamps, so one term serves everything made of stone or brass. */
const LIGHT = /* glsl */ `
uniform vec3 uEye; uniform float uLit, uSmall, uTime; varying vec3 vAt, vN;
vec3 lamplight( vec3 p, vec3 n ) {
  vec3 way = vec3( ${HEART.toArray().map((v) => v.toFixed(1)).join(', ')} ) - p; float d2 = dot( way, way ), breath = 0.94 + 0.06 * sin( uTime * 1.3 );
  vec3 c = vec3( 1.0, 0.7, 0.4 ) * uLit * breath * ( 0.25 + 0.75 * max( dot( n, way ) / sqrt( d2 ), 0.0 ) ) * 620.0 / ( 260.0 + d2 );
  way = vec3( ${SMALL.toArray().map((v) => v.toFixed(2)).join(', ')} ) - p; d2 = dot( way, way );
  return c + vec3( 1.0, 0.75, 0.42 ) * uSmall * max( dot( n, way ) / sqrt( d2 ) + 0.2, 0.0 ) * 9.0 / ( 1.0 + d2 ) + vec3( 0.06, 0.075, 0.11 ) * ( 0.6 + 0.4 * n.y );
}
float dark( vec3 p ) { float d = distance( p, uEye ); return exp( -d * d / 4200.0 ); }`;
const VERTEX = `varying vec3 vAt, vN; void main() { vec4 at = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
  at = instanceMatrix * at;
  #endif
  at = modelMatrix * at; vAt = at.xyz; vN = normalize( normal ); gl_Position = projectionMatrix * viewMatrix * at; }`;

function plate(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!;
  canvas.width = 512; canvas.height = 80;
  g.font = '500 46px Georgia, serif'; g.textAlign = 'center'; g.fillStyle = '#e9d3a6';
  g.fillText(text, 256, 54);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
  sprite.scale.set(5.2, 0.81, 1);
  return sprite;
}

/** `burns` says of a named world, of a number up to `LAMPS` or of the `small` lamp whether it is lit. */
export function createUnlitHall(burns: (lamp: string) => boolean): PlanetarySurfaceHandle {
  const group = new THREE.Group(), own: Array<{ dispose(): void }> = [];
  const uniforms = { uEye: { value: new THREE.Vector3() }, uLit: { value: 1 }, uSmall: { value: 0 }, uTime: { value: 0 } };
  const stone = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: `${LIGHT}
    void main() { vec3 n = normalize( vN ); float flute = abs( vN.y ) < 0.5 ? 0.72 + 0.28 * cos( atan( vN.z, vN.x ) * 14.0 ) : 1.0;
      gl_FragColor = vec4( vec3( 0.16, 0.15, 0.155 ) * lamplight( vAt, n ) * flute * dark( vAt ), 1.0 ); ${OUT} }` });
  const brass = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: `${LIGHT}
    void main() { gl_FragColor = vec4( vec3( 0.75, 0.47, 0.2 ) * ( lamplight( vAt, normalize( vN ) ) * 0.5 + 0.06 ) * dark( vAt ), 1.0 ); ${OUT} }` });
  // The floor lets a little of what stands on it through: the columns and the machine go on below it.
  const floorMat = new THREE.ShaderMaterial({ uniforms, transparent: true, vertexShader: VERTEX, fragmentShader: `${LIGHT}
    void main() {
      vec2 w = vAt.xz, slab = abs( fract( w / 4.25 ) - 0.5 ); float d = distance( vAt, uEye ), r = length( w - vec2( ${HEART.x.toFixed(1)}, ${HEART.z.toFixed(1)} ) );
      float seam = smoothstep( 0.494, 0.5, max( slab.x, slab.y ) ) * ( 1.0 - smoothstep( 20.0, 45.0, d ) );
      float line = 0.0; for ( int i = 0; i < 4; i++ ) line += smoothstep( 0.14 + d * 0.003, 0.04, abs( r - 14.0 - float( i ) * 5.0 ) );
      vec3 light = lamplight( vAt, vec3( 0.0, 1.0, 0.0 ) );
      vec3 c = vec3( 0.045, 0.043, 0.05 ) * light * ( 1.0 - seam * 0.8 ) + vec3( 0.5, 0.31, 0.13 ) * light * line * 0.5;
      float graze = pow( 1.0 - abs( normalize( uEye - vAt ).y ), 3.0 );
      gl_FragColor = vec4( c * dark( vAt ), mix( 0.93, 0.66, graze ) ); ${OUT} }` });
  own.push(stone, brass, floorMat);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), floorMat);
  floor.renderOrder = 1;
  // Each column is one with its own reflection.
  const shaft = (up: number) => [new THREE.CylinderGeometry(1.25, 1.45, 90, 20, 1, true).translate(0, up * 47, 0), new THREE.CylinderGeometry(2.1, 2.3, 0.9, 20).translate(0, up * 0.45, 0), new THREE.CylinderGeometry(1.7, 2, 1.1, 20).translate(0, up * 1.45, 0)].map((g) => dye(g, '#ffffff'));
  const columnShape = join([...shaft(1), ...shaft(-1)]), columns = new THREE.InstancedMesh(columnShape, stone, ROWS * ROWS);
  columns.frustumCulled = false;
  own.push(floor.geometry, columnShape, columns);

  const ringShape = new THREE.TorusGeometry(1, 0.011, 8, 160), rings = new THREE.InstancedMesh(ringShape, brass, 7);
  const lampShape = new THREE.SphereGeometry(1, 14, 10), lampMat = new THREE.MeshBasicMaterial({ fog: false }), lamps = new THREE.InstancedMesh(lampShape, lampMat, LAMPS + NAMED.length);
  const foot = dye(new THREE.CylinderGeometry(0.5, 1.6, HEART.y - 3, 16).translate(0, (HEART.y - 3) / 2, 0), '#ffffff');
  const works = join([foot, dye(new THREE.CylinderGeometry(3.4, 4.6, 0.7, 40).translate(0, 0.35, 0), '#ffffff'), dye(new THREE.CylinderGeometry(2.6, 3.2, 0.7, 40).translate(0, 1.05, 0), '#ffffff'), dye(new THREE.IcosahedronGeometry(1.5, 2).translate(0, HEART.y, 0), '#ffffff'), ...Array.from({ length: 5 }, (_, i) => dye(new THREE.TorusGeometry(1.1 + i * 0.32, 0.16, 6, 28).rotateX(Math.PI / 2).translate(0, 4 + i * 1.3, 0), '#ffffff'))]);
  const base = new THREE.Mesh(works, brass);
  base.position.set(HEART.x, 0, HEART.z);
  for (const m of [rings, lamps]) { m.frustumCulled = false; m.position.copy(HEART); }
  // The same machine again, upside down under the floor.
  const below = new THREE.Group(), again = [rings, lamps].map((m) => { const copy = new THREE.InstancedMesh(m.geometry, m.material, m.count); copy.instanceMatrix = m.instanceMatrix; copy.frustumCulled = false; copy.position.copy(HEART); return copy; });
  const glow = new Float32Array((LAMPS + NAMED.length) * 3);
  lamps.instanceColor = again[1].instanceColor = new THREE.InstancedBufferAttribute(glow, 3);
  const under = new THREE.Mesh(works, brass);
  under.position.copy(base.position);
  below.scale.y = -1;
  below.add(...again, under);
  own.push(ringShape, lampShape, lampMat, works, rings, lamps, ...again);

  // By the door: a small lamp on a stand, and the tall frame that the player came in by.
  const [sx, sy, sz] = SMALL.toArray();
  const wick = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8).scale(1, 1.5, 1), new THREE.MeshBasicMaterial({ fog: false }));
  wick.position.copy(SMALL);
  const stand = new THREE.Mesh(join([
    new THREE.CylinderGeometry(0.24, 0.3, 0.06, 16).translate(sx, 0.03, sz), new THREE.CylinderGeometry(0.03, 0.045, sy - 0.2, 8).translate(sx, (sy - 0.2) / 2, sz), new THREE.CylinderGeometry(0.15, 0.09, 0.09, 14).translate(sx, sy - 0.17, sz),
    new THREE.TorusGeometry(0.17, 0.014, 6, 20).rotateX(Math.PI / 2).translate(sx, sy + 0.2, sz), ...[0, 1, 2, 3].map((i) => new THREE.CylinderGeometry(0.01, 0.01, 0.42, 5).translate(sx + Math.sin(i * 1.571) * 0.16, sy + 0.02, sz + Math.cos(i * 1.571) * 0.16)), new THREE.ConeGeometry(0.2, 0.16, 14).translate(sx, sy + 0.29, sz),
  ].map((g) => dye(g, '#ffffff'))), brass);
  const frame = new THREE.Mesh(join([[-2.1, 4, 0.7, 8], [2.1, 4, 0.7, 8], [0, 8.3, 5.6, 0.8]].map(([x, y, w, h]) => dye(new THREE.BoxGeometry(w, h, 0.9).translate(x, y, 24), '#ffffff'))), stone);
  own.push(wick.geometry, wick.material as THREE.Material, stand.geometry, frame.geometry);
  // The outdoor sky, with the glow round its sun, must not show between the columns.
  const night = new THREE.Mesh(new THREE.SphereGeometry(900, 16, 10), new THREE.MeshBasicMaterial({ color: '#000000', side: THREE.BackSide, fog: false }));
  own.push(night.geometry, night.material);
  group.add(night, floor, columns, rings, lamps, base, below, stand, wick, frame);
  const plates = NAMED.map(([, name]) => { const p = plate(name); group.add(p); own.push(p.material.map!, p.material); return p; });

  const dummy = new THREE.Object3D(), color = new THREE.Color(), at = new THREE.Vector3(), tilt = Array.from({ length: 7 }, (_, i) => new THREE.Euler(Math.PI / 2 + Math.sin(i * 2.4) * 0.5, 0, i * 0.9)), turn = tilt.map(() => new THREE.Quaternion());
  const solids: BuildingFootprintMeta[] = [{ x: HEART.x, z: HEART.z, width: 8, depth: 8, height: 14, kind: 'tower' }];
  let cx = NaN, cz = NaN, polled = -1;
  /** Columns stand wherever the player goes, except round the machine. */
  const sync = (x: number, z: number) => {
    const i0 = Math.round(x / STEP), j0 = Math.round(z / STEP);
    if (i0 === cx && j0 === cz) return;
    cx = i0; cz = j0;
    solids.length = 1;
    dummy.rotation.set(0, 0, 0);
    for (let n = 0; n < ROWS * ROWS; n++) {
      const px = (i0 + (n % ROWS) - 5 + 0.5) * STEP, pz = (j0 + Math.floor(n / ROWS) - 5 + 0.5) * STEP, gone = Math.hypot(px - HEART.x, pz - HEART.z) < CLEAR;
      dummy.position.set(px, 0, pz); dummy.scale.setScalar(gone ? 0 : 1); dummy.updateMatrix();
      columns.setMatrixAt(n, dummy.matrix);
      if (!gone && Math.abs(px - x) < 45 && Math.abs(pz - z) < 45) solids.push({ x: px, z: pz, width: 3.4, depth: 3.4, height: 60, kind: 'tower' });
    }
    columns.instanceMatrix.needsUpdate = true;
  };
  const poll = () => {
    let lit = 0;
    for (let i = 0; i < LAMPS + NAMED.length; i++) {
      const named = i < NAMED.length, on = burns(named ? NAMED[i][0] : String(i));
      if (on) lit += named ? 3 : 1;
      color.set(named ? NAMED[i][2] : i % 3 ? '#ffb765' : '#ffd9a0').multiplyScalar(on ? (named ? 3.2 : 2) : 0.035).toArray(glow, i * 3);
    }
    lamps.instanceColor!.needsUpdate = true;
    uniforms.uLit.value = 0.25 + (1.1 * lit) / (LAMPS + NAMED.length * 3);
    const small = burns('small');
    uniforms.uSmall.value = small ? 1 : 0;
    (wick.material as THREE.MeshBasicMaterial).color.set(small ? '#ffc46b' : '#0b0907').multiplyScalar(small ? 4 : 1);
  };
  const move = (t: number) => {
    for (let r = 0; r < 7; r++) {
      const size = 5.5 + r * 2.6;
      turn[r].setFromEuler(tilt[r]);
      dummy.rotation.set(0, t * 0.02 * (r % 2 ? 1 : -1), 0);
      turn[r].premultiply(dummy.quaternion);
      dummy.position.set(0, 0, 0); dummy.quaternion.copy(turn[r]); dummy.scale.setScalar(size); dummy.updateMatrix();
      rings.setMatrixAt(r, dummy.matrix);
    }
    for (let i = 0; i < LAMPS + NAMED.length; i++) {
      const named = i < NAMED.length, r = named ? 1 + i : i % 7, a = i * 2.39996 + t * (0.09 - r * 0.009), size = 5.5 + r * 2.6;
      at.set(Math.cos(a) * size, Math.sin(a) * size, 0).applyQuaternion(turn[r]);
      dummy.position.copy(at); dummy.quaternion.identity(); dummy.scale.setScalar(named ? 0.62 : 0.17 + ((i * 0.618) % 1) * 0.14); dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);
      if (named) plates[i].position.copy(at).add(HEART).setY(at.y + HEART.y - 1.25);
    }
    rings.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
  };
  sync(0, 0); poll(); move(0);

  return {
    planetId: 'hall', name: 'The Unlit Hall', group, airless: false,
    skyZenith: '#000000', skyHorizon: '#000000', fogColor: '#000000', sunColor: '#3a3f55', fog: [0, 0.00001, 0.00001, 9000],
    spawn: { x: 0.4, z: 20, yaw: 0 },
    getGroundHeightAt: () => 0, solids, people: null,
    update(elapsed, here) {
      uniforms.uEye.value.copy(here);
      uniforms.uTime.value = elapsed % 3600;
      floor.position.set(here.x, 0, here.z);
      night.position.copy(here);
      sync(here.x, here.z);
      if (elapsed - polled > 0.7 || elapsed < polled) { polled = elapsed; poll(); }
      move(elapsed % 36000);
    },
    dispose() { own.forEach((o) => o.dispose()); },
  };
}

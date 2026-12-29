import * as THREE from 'three';
import type { PlanetarySurfaceHandle } from './planetSurface';

/**
 * Inside the black hole: time laid out as a place. One small room, repeated along every direction with
 * every moment it has had, its shelves and floor drawn out into threads of light. The lattice has a
 * fourth axis; it slowly turns through it, so rooms swell out of nothing and fold away again. All of it
 * wraps around the player in the shaders, so it has no edge and costs the same wherever they are.
 */
const CELL = 34, SIDE = 7, SPAN = CELL * SIDE;
const HEART = new THREE.Vector3(0, 6, -330);

/** Turns the lattice through its fourth axis and looks at it from three dimensions. */
const FOURTH = /* glsl */ `
uniform vec3 uHere; uniform float uTurn, uTime; varying float vFar, vW;
vec4 place( vec3 home, vec3 own, float w ) {
  vec3 at = mod( home - uHere + ${(SPAN / 2).toFixed(1)}, ${SPAN.toFixed(1)} ) - ${(SPAN / 2).toFixed(1)};
  vec4 p = vec4( at + own, w * ${(CELL * 0.8).toFixed(1)} );
  float a = uTurn, c = cos( a ), s = sin( a );
  p.xw = vec2( c * p.x - s * p.w, s * p.x + c * p.w );
  c = cos( a * 0.6 ); s = sin( a * 0.6 );
  p.zw = vec2( c * p.z - s * p.w, s * p.z + c * p.w );
  float near = 150.0 / max( 150.0 - p.w, 30.0 );
  vW = p.w; p.xyz *= near; vFar = length( p.xyz );
  return vec4( uHere + p.xyz, 1.0 );
}`;
const FADE = `float fade = ( 1.0 - smoothstep( ${(SPAN * 0.28).toFixed(1)}, ${(SPAN * 0.46).toFixed(1)}, vFar ) ) * ( 1.0 - smoothstep( 60.0, 120.0, abs( vW ) ) );`;
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** Four views into the room: two walls of books with light coming between them, a window, a desk. */
function momentAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  let seed = 7;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };
  const shelves = (ox: number, oy: number) => {
    const back = g.createRadialGradient(ox + 256, oy + 256, 20, ox + 256, oy + 256, 360);
    back.addColorStop(0, '#ffdf9e'); back.addColorStop(0.5, '#e08a34'); back.addColorStop(1, '#5c2a0c');
    g.fillStyle = back; g.fillRect(ox, oy, 512, 512);
    for (let row = 0; row < 5; row++) {
      const base = oy + 102 * row + 94;
      for (let x = ox + 10; x < ox + 500; ) {
        const w = 9 + rand() * 17, h = 58 + rand() * 28;
        if (rand() < 0.16) { x += w * (1 + rand() * 2.4); continue; }
        const hue = [14, 24, 34, 205, 74, 355][Math.floor(rand() * 6)], light = 9 + rand() * 13, spine = g.createLinearGradient(x, 0, x + w, 0);
        spine.addColorStop(0, `hsl(${hue} 45% ${light * 2.6}%)`); spine.addColorStop(0.18, `hsl(${hue} 45% ${light}%)`); spine.addColorStop(0.85, `hsl(${hue} 45% ${light}%)`); spine.addColorStop(1, `hsl(${hue} 60% ${light * 3}%)`);
        g.save(); g.translate(x, base); if (rand() < 0.08) g.rotate(0.16); g.fillStyle = spine; g.fillRect(0, -h, w - 1.4, h);
        g.fillStyle = 'rgba(255,214,150,0.35)'; g.fillRect(2, -h + 9, w - 5.4, 2); g.fillRect(2, -15, w - 5.4, 1.5);
        g.restore();
        x += w;
      }
      g.fillStyle = '#1c0f07'; g.fillRect(ox, base, 512, 9); g.fillStyle = '#b0743a'; g.fillRect(ox, base, 512, 1.5);
    }
    g.fillStyle = '#160c06'; for (const x of [0, 502, 250]) g.fillRect(ox + x, oy, 11, 512);
  };
  shelves(0, 0); shelves(512, 0);
  // The window: dusk over fields, a dust cloud coming.
  const dusk = g.createLinearGradient(0, 512, 0, 1024);
  dusk.addColorStop(0, '#41506e'); dusk.addColorStop(0.5, '#e8a55c'); dusk.addColorStop(0.62, '#ffd894'); dusk.addColorStop(0.66, '#3a2a16'); dusk.addColorStop(1, '#0d0906');
  g.fillStyle = '#120a05'; g.fillRect(0, 512, 512, 512); g.fillStyle = dusk; g.fillRect(60, 560, 392, 420);
  for (let i = 0; i < 60; i++) { const y = 850 + i * 2.2; g.fillStyle = `rgba(190,130,60,${0.25 - i * 0.003})`; g.fillRect(60, y, 392, 1); }
  for (let i = 0; i < 9; i++) { g.fillStyle = 'rgba(150,92,46,0.28)'; g.beginPath(); g.arc(90 + i * 45, 828 - rand() * 40, 26 + rand() * 30, 0, 7); g.fill(); }
  g.fillStyle = '#1a0e07'; g.fillRect(248, 560, 16, 420); g.fillRect(60, 756, 392, 14); g.lineWidth = 20; g.strokeStyle = '#24140a'; g.strokeRect(60, 560, 392, 420);
  // The desk by lamplight, somebody bent over it.
  const lamp = g.createRadialGradient(700, 700, 8, 720, 740, 330);
  lamp.addColorStop(0, '#fff2c8'); lamp.addColorStop(0.15, '#ffbe62'); lamp.addColorStop(0.6, '#7a3a12'); lamp.addColorStop(1, '#170b05');
  g.fillStyle = lamp; g.fillRect(512, 512, 512, 512);
  g.fillStyle = '#100805'; g.fillRect(560, 850, 420, 18); g.fillRect(580, 868, 14, 156); g.fillRect(944, 868, 14, 156);
  g.beginPath(); g.arc(850, 706, 34, 0, 7); g.fill(); g.beginPath(); g.moveTo(800, 1000); g.quadraticCurveTo(806, 742, 852, 742); g.quadraticCurveTo(914, 748, 912, 1000); g.fill();
  g.lineWidth = 22; g.strokeStyle = '#100805'; g.lineCap = 'round'; g.beginPath(); g.moveTo(838, 776); g.quadraticCurveTo(772, 830, 744, 842); g.stroke();
  g.fillRect(694, 716, 8, 134); g.beginPath(); g.moveTo(668, 722); g.lineTo(728, 722); g.lineTo(712, 676); g.lineTo(684, 676); g.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function createTesseract(onExit: () => void): PlanetarySurfaceHandle {
  const group = new THREE.Group();
  group.name = 'Tesseract';
  const uHere = { value: new THREE.Vector3() }, uTurn = { value: 0 }, uTime = { value: 0 }, map = momentAtlas();
  const own: Array<{ dispose: () => void }> = [map];

  // Threads of light along each axis, in the bundles the edges of the rooms are drawn out into.
  const BUNDLE = 10, threads = SIDE ** 3 * 3 * BUNDLE, beam = new THREE.InstancedBufferGeometry(), box = new THREE.BoxGeometry(1, 1, 1);
  beam.index = box.index; beam.setAttribute('position', box.attributes.position);
  const home = new Float32Array(threads * 4), shape = new Float32Array(threads * 4);
  let seed = 31;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };
  for (let n = 0, i = 0; i < SIDE; i++) for (let j = 0; j < SIDE; j++) for (let k = 0; k < SIDE; k++) for (let axis = 0; axis < 3; axis++) for (let b = 0; b < BUNDLE; b++, n++) {
    const at = [i * CELL, j * CELL, k * CELL], u = (axis + 1) % 3, v = (axis + 2) % 3;
    // Mostly drawn from the corners of the room, a few from the things in it.
    const corner = b < 7 ? [Math.round(rand()) * 11 - 5.5 + (rand() - 0.5) * 1.6, Math.round(rand()) * 11 - 5.5 + (rand() - 0.5) * 1.6] : [(rand() - 0.5) * 11, (rand() - 0.5) * 11];
    at[u] += corner[0]; at[v] += corner[1];
    home.set([...at, ((i + j * 2 + k * 3) % 3) - 1], n * 4);
    shape.set([axis, 0.02 + rand() ** 5 * 0.26, rand(), b < 7 ? 1 : 0.5], n * 4);
  }
  beam.setAttribute('aHome', new THREE.InstancedBufferAttribute(home, 4));
  beam.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uHere, uTurn, uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 aHome, aShape; varying float vAlong, vTone; ${FOURTH}
      void main() { vec3 axis = aShape.x < 0.5 ? vec3( 1, 0, 0 ) : aShape.x < 1.5 ? vec3( 0, 1, 0 ) : vec3( 0, 0, 1 );
        vec3 own = position * mix( vec3( aShape.y ), vec3( ${CELL.toFixed(1)} ), axis ); vAlong = dot( position, axis ) * ${CELL.toFixed(1)} + dot( aHome.xyz, axis ); vTone = aShape.z;
        gl_Position = projectionMatrix * viewMatrix * place( aHome.xyz, own, aHome.w ); vTone += step( 0.9, aShape.w ); }`,
    fragmentShader: `uniform float uTime; varying float vAlong, vTone, vFar, vW;
      void main() { ${FADE} float tone = fract( vTone ), run = vAlong * ( 0.05 + tone * 0.1 ) - uTime * ( 0.15 + tone * 0.5 );
        float pulse = pow( 0.5 + 0.5 * sin( run * 6.28 ), 10.0 ) * 2.2 + 0.22 + 0.3 * sin( vAlong * 2.3 + tone * 40.0 );
        vec3 c = mix( vec3( 1.0, 0.42, 0.12 ), vec3( 0.95, 0.86, 0.72 ), step( 0.55, tone ) * 0.8 + pulse * 0.1 );
        gl_FragColor = vec4( c * max( pulse, 0.03 ) * fade * ( vTone >= 1.0 ? 0.75 : 0.35 ), 1.0 ); ${OUT} }`,
  });
  beam.instanceCount = threads;
  const beams = new THREE.Mesh(beam, beamMat);

  // The room itself, looked into from behind its shelves on all four sides.
  const wall = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(11, 11, 6, 1), rooms = SIDE ** 3 * 4;
  wall.index = plane.index; wall.setAttribute('position', plane.attributes.position); wall.setAttribute('uv', plane.attributes.uv);
  const wallHome = new Float32Array(rooms * 4), wallShape = new Float32Array(rooms * 2);
  for (let n = 0, i = 0; i < SIDE; i++) for (let j = 0; j < SIDE; j++) for (let k = 0; k < SIDE; k++) for (let side = 0; side < 4; side++, n++) {
    wallHome.set([i * CELL, j * CELL, k * CELL, ((i + j * 2 + k * 3) % 3) - 1], n * 4);
    wallShape.set([side, side < 2 ? side : rand() < 0.5 ? 2 : 3], n * 2);
  }
  wall.setAttribute('aHome', new THREE.InstancedBufferAttribute(wallHome, 4));
  wall.setAttribute('aShape', new THREE.InstancedBufferAttribute(wallShape, 2));
  const wallMat = new THREE.ShaderMaterial({
    uniforms: { uHere, uTurn, uTime, uMap: { value: map } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aHome; attribute vec2 aShape; varying vec2 vUv, vCell; varying float vRoom; ${FOURTH}
      void main() { float a = aShape.x * 1.5707963, c = cos( a ), s = sin( a ); vec3 own = vec3( position.x, position.y, 5.5 );
        own.xz = vec2( c * own.x + s * own.z, c * own.z - s * own.x ); vUv = uv; vCell = vec2( mod( aShape.y, 2.0 ), 1.0 - floor( aShape.y / 2.0 ) ); vRoom = aHome.x * 0.13 + aHome.y * 0.29 + aHome.z * 0.41;
        gl_Position = projectionMatrix * viewMatrix * place( aHome.xyz, own, aHome.w ); }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uTime; varying vec2 vUv, vCell; varying float vRoom, vFar, vW;
      void main() { ${FADE} if ( fade < 0.01 ) discard;
        vec3 c = texture2D( uMap, ( clamp( vUv, 0.004, 0.996 ) + vCell ) * 0.5 ).rgb;
        // Each room is another moment: some bright, some nearly gone, light passing over them in waves.
        float when = 0.5 + 0.5 * sin( vRoom * 9.0 + uTime * 0.35 ), sweep = pow( 0.5 + 0.5 * sin( vUv.y * 5.0 + vRoom * 5.0 - uTime * 1.6 ), 14.0 );
        gl_FragColor = vec4( c * c * ( 0.25 + 1.5 * when + sweep * 0.9 ) * fade, 1.0 ); ${OUT} }`,
  });
  wall.instanceCount = rooms;
  const walls = new THREE.Mesh(wall, wallMat);
  beams.frustumCulled = walls.frustumCulled = false;
  beams.renderOrder = 1;

  // The way out: a hypercube, its inner and outer cube changing places as it turns.
  const corners = Array.from({ length: 16 }, (_, i) => new THREE.Vector4(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1)), edges: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) for (const bit of [1, 2, 4, 8]) if (!(i & bit)) edges.push([i, i | bit]);
  const rod = new THREE.CylinderGeometry(1, 1, 1, 8, 1), rodMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.5, 1.7) });
  const cube = new THREE.InstancedMesh(rod, rodMat, edges.length), knots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), rodMat, 16);
  const faces = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  const quads: number[] = [];
  for (let i = 0; i < 16; i++) for (const [a, b] of [[1, 2], [1, 4], [1, 8], [2, 4], [2, 8], [4, 8]]) if (!(i & a) && !(i & b)) quads.push(i, i | a, i | b, i | a, i | a | b, i | b);
  const shown = new Float32Array(48);
  faces.geometry.setAttribute('position', new THREE.BufferAttribute(shown, 3)).setIndex(quads);
  const heart = new THREE.Group();
  heart.position.copy(HEART);
  heart.add(cube, knots, faces);
  for (const o of [cube, knots, faces]) o.frustumCulled = false;
  group.add(walls, beams, heart);
  own.push(beam, beamMat, box, wall, wallMat, plane, rod, rodMat, knots.geometry, faces.geometry, faces.material as THREE.Material);

  const points = corners.map(() => new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3(), dummy = new THREE.Object3D();
  let left = false;
  return {
    planetId: 'tesseract', name: 'The Fourth Dimension', group, airless: false,
    skyZenith: '#040201', skyHorizon: '#0e0703', fogColor: '#0a0502', sunColor: '#ffce8a', fog: [0, 0.00001, 0.00001, 9000],
    spawn: { x: 0.7, z: 0.4, yaw: 0 },
    getGroundHeightAt: () => -1e5,
    update(elapsed, here) {
      uHere.value.copy(here);
      uTime.value = elapsed % 3600;
      uTurn.value = 0.42 * Math.sin(elapsed * 0.09) + here.z * 0.0009;
      const a = elapsed * 0.45, b = elapsed * 0.27, size = 15;
      corners.forEach((c, i) => {
        const x = c.x * Math.cos(a) - c.w * Math.sin(a), w0 = c.x * Math.sin(a) + c.w * Math.cos(a), y = c.y * Math.cos(b) - c.z * Math.sin(b), z = c.y * Math.sin(b) + c.z * Math.cos(b), k = (size * 1.7) / (3 - w0);
        points[i].set(x * k, y * k, z * k);
        points[i].toArray(shown, i * 3);
        dummy.position.copy(points[i]); dummy.quaternion.identity(); dummy.scale.setScalar(0.42); dummy.updateMatrix();
        knots.setMatrixAt(i, dummy.matrix);
      });
      edges.forEach(([from, to], i) => {
        way.subVectors(points[to], points[from]);
        dummy.position.copy(points[from]).addScaledVector(way, 0.5);
        dummy.scale.set(0.16, way.length(), 0.16);
        dummy.quaternion.setFromUnitVectors(up, way.normalize());
        dummy.updateMatrix();
        cube.setMatrixAt(i, dummy.matrix);
      });
      cube.instanceMatrix.needsUpdate = knots.instanceMatrix.needsUpdate = faces.geometry.attributes.position.needsUpdate = true;
      if (!left && here.distanceTo(HEART) < 13) { left = true; onExit(); }
    },
    dispose() { own.forEach((o) => o.dispose()); cube.dispose(); knots.dispose(); },
  };
}

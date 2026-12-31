import * as THREE from 'three';
import type { PlanetarySurfaceHandle } from './planetSurface';

/**
 * Inside the black hole: time laid out as a place. One small room, repeated along every direction with
 * every moment it has had. The boards and book spines of its shelves are drawn out into long square shafts
 * that run from one moment to the next, with light leaking between them. The lattice has a fourth axis:
 * a slow wave runs through it, so that shafts swell and lean without ever breaking. All of it wraps
 * around the player in the shaders, so it has no edge and costs the same wherever they are.
 */
const CELL = 34, SIDE = 7, SPAN = CELL * SIDE, HALF = 5.5, SHELF = 2.2;
/** The middle of a corridor, with a shaft at each corner and the way out at its end. */
const START = new THREE.Vector3(CELL / 2, CELL / 2, CELL / 2), HEART = new THREE.Vector3(CELL / 2, CELL / 2, -182);

/** Puts a point of the lattice into the three dimensions around the player. The wave repeats with the lattice, so neighbours always meet. */
const FOURTH = /* glsl */ `
uniform vec3 uHere; uniform float uTime; varying vec3 vRay;
vec4 place( vec3 home, vec3 own ) {
  vec3 p = mod( home - uHere + ${(SPAN / 2).toFixed(1)}, ${SPAN.toFixed(1)} ) - ${(SPAN / 2).toFixed(1)} + own, at = ( home + own ) * ${((Math.PI * 2) / SPAN).toFixed(7)};
  float w = 22.0 * sin( at.x + at.y + at.z * 2.0 + uTime * 0.09 ), a = 0.17 * sin( uTime * 0.05 ) + 0.12, c = cos( a ), s = sin( a );
  p.x = c * p.x - s * w; w = s * p.x + c * w;
  p.y = c * p.y - s * w * 0.6;
  p *= 170.0 / ( 170.0 - w );
  vRay = p;
  return vec4( uHere + p, 1.0 );
}`;
/** Lamplit dust: dim overhead and below, gold towards the way out. */
const HAZE = /* glsl */ `
uniform vec3 uGate;
vec3 haze( vec3 dir ) { float to = max( dot( dir, uGate ), 0.0 );
  return mix( vec3( 0.006, 0.005, 0.006 ), vec3( 0.022, 0.013, 0.008 ), 1.0 - abs( dir.y ) ) + vec3( 0.075, 0.040, 0.017 ) * pow( to, 6.0 ) + vec3( 0.42, 0.26, 0.12 ) * pow( to, 90.0 ); }
vec3 through( vec3 c, vec3 ray ) { float far = length( ray );
  return mix( haze( ray / far ), c, exp( -far * 0.013 ) * ( 1.0 - smoothstep( ${(SPAN * 0.3).toFixed(1)}, ${(SPAN * 0.46).toFixed(1)}, far ) ) ); }
float hash( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }`;
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

const seeded = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };

/** Two walls of shelves seen from behind, side by side, with nothing painted where there is a gap to look through. */
function shelfTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), W = 1024;
  canvas.width = W * 2; canvas.height = W;
  const g = canvas.getContext('2d')!, rand = seeded(7), row = W / 5;
  const leather = [[14, 34, 15], [22, 30, 20], [8, 38, 17], [32, 22, 26], [38, 26, 44], [205, 20, 17], [150, 14, 16], [28, 12, 11]];
  const block = (w: number, h: number, [hue, sat, light]: number[], tilt = 0) => {
    const l = light * (0.75 + rand() * 0.5), round = g.createLinearGradient(0, 0, w, 0);
    round.addColorStop(0, `hsl(${hue} ${sat}% ${l * 0.45}%)`); round.addColorStop(0.3, `hsl(${hue} ${sat}% ${l * 1.35}%)`); round.addColorStop(0.7, `hsl(${hue} ${sat}% ${l}%)`); round.addColorStop(1, `hsl(${hue} ${sat}% ${l * 0.35}%)`);
    g.save(); g.rotate(tilt); g.fillStyle = round; g.beginPath(); g.roundRect(0, -h, w, h, [3, 3, 0, 0]); g.fill();
    // Raised bands, a label and gilt lettering.
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (const y of [0.12, 0.3, 0.78]) g.fillRect(0, -h * (1 - y), w, 2);
    if (w > 16) { g.fillStyle = rand() < 0.5 ? 'rgba(222,190,128,0.5)' : 'rgba(20,10,6,0.6)'; g.fillRect(4, -h * 0.82, w - 8, h * 0.13); g.fillStyle = 'rgba(232,200,136,0.6)'; for (let y = 0.42; y < 0.68; y += 0.055) if (rand() < 0.8) g.fillRect(w * 0.36, -h * (1 - y), w * 0.28, 3); }
    g.restore();
  };
  for (const ox of [0, W]) for (let r = 0; r < 5; r++) {
    const base = (r + 1) * row - 12;
    for (let x = ox + 24; x < ox + W - 60; ) {
      const kind = rand();
      if (kind < 0.13) { x += 18 + rand() * 74; continue; }
      g.save(); g.translate(x, base);
      if (kind < 0.2) {
        // A few lying flat, and something kept on top of them.
        const w = 84 + rand() * 40; let y = 0;
        for (let k = 0; k < 2 + rand() * 3; k++) { const h = 13 + rand() * 9, [hue, sat, light] = leather[Math.floor(rand() * leather.length)]; g.fillStyle = `hsl(${hue} ${sat}% ${light}%)`; g.fillRect(rand() * 8, y - h, w - rand() * 14, h - 1.5); y -= h; }
        g.fillStyle = '#1b120d'; g.beginPath(); if (rand() < 0.5) g.arc(w / 2, y - 21, 21, 0, 7); else g.roundRect(w * 0.3, y - 48, 40, 48, 6); g.fill();
        x += w + 5;
      } else {
        const w = 13 + rand() ** 1.5 * 34, h = 112 + rand() * 62, lean = rand() < 0.07 ? 0.14 : 0;
        block(w, h, leather[Math.floor(rand() * leather.length)], lean);
        x += w + 1 + lean * h;
      }
      g.restore();
    }
    // The board: dark underneath, with a worn edge.
    const wood = g.createLinearGradient(0, base, 0, base + 16);
    wood.addColorStop(0, '#8a5a30'); wood.addColorStop(0.2, '#4a2d18'); wood.addColorStop(1, '#170d07');
    g.fillStyle = wood; g.fillRect(ox, base, W, 16);
  }
  g.fillStyle = '#1f130b'; for (const ox of [0, W]) { g.fillRect(ox, 0, 22, W); g.fillRect(ox + W - 22, 0, 22, W); g.fillRect(ox + W / 2 - 9, 0, 18, W); g.fillRect(ox, 0, W, 10); }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** What lies behind the shelves, side by side: the window at dusk with a bed under it, and the desk by lamplight. */
function roomTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), W = 512;
  canvas.width = W * 2; canvas.height = W;
  const g = canvas.getContext('2d')!, rand = seeded(19);
  const wash = (ox: number, x: number, y: number, r: number, ...stops: Array<[number, string]>) => { const c = g.createRadialGradient(ox + x, y, 6, ox + x, y, r); for (const [at, color] of stops) c.addColorStop(at, color); g.fillStyle = c; g.fillRect(ox, 0, W, W); };
  wash(0, 256, 190, 420, [0, '#ffe6b0'], [0.35, '#c98d4e'], [1, '#2c1a10']);
  // Dusk over the fields, and the dust coming.
  const dusk = g.createLinearGradient(0, 70, 0, 320);
  dusk.addColorStop(0, '#8fa6c8'); dusk.addColorStop(0.45, '#ffd59a'); dusk.addColorStop(0.72, '#fff3cf'); dusk.addColorStop(0.76, '#8a6234'); dusk.addColorStop(1, '#4a3018');
  g.fillStyle = dusk; g.fillRect(136, 70, 240, 250);
  for (let i = 0; i < 12; i++) { g.fillStyle = 'rgba(186,122,66,0.3)'; g.beginPath(); g.arc(140 + i * 21, 246 - rand() * 34, 16 + rand() * 22, 0, 7); g.fill(); }
  g.strokeStyle = '#e9d7b4'; g.lineWidth = 11; g.strokeRect(136, 70, 240, 250); g.lineWidth = 6; g.beginPath(); g.moveTo(256, 70); g.lineTo(256, 320); g.moveTo(136, 192); g.lineTo(376, 192); g.stroke();
  g.fillStyle = 'rgba(240,214,170,0.5)'; g.fillRect(96, 54, 48, 300); g.fillRect(368, 54, 48, 300);
  g.fillStyle = '#6d4630'; g.beginPath(); g.roundRect(70, 372, 380, 90, 18); g.fill(); g.fillStyle = '#d8bf98'; g.beginPath(); g.roundRect(86, 350, 110, 46, 16); g.fill(); g.fillStyle = '#2a1810'; g.fillRect(0, 462, 512, 50);
  // Somebody bent over a desk.
  wash(W, 180, 220, 430, [0, '#fff8e2'], [0.14, '#ffdca0'], [0.5, '#a8713e'], [1, '#26150c']);
  g.fillStyle = '#1a0e08'; g.fillRect(W + 70, 366, 380, 18); g.fillRect(W + 88, 384, 14, 128); g.fillRect(W + 420, 384, 14, 128);
  g.beginPath(); g.arc(W + 322, 226, 34, 0, 7); g.fill(); g.beginPath(); g.moveTo(W + 268, 512); g.quadraticCurveTo(W + 276, 262, W + 326, 262); g.quadraticCurveTo(W + 388, 268, W + 384, 512); g.fill();
  g.lineWidth = 24; g.lineCap = 'round'; g.strokeStyle = '#1a0e08'; g.beginPath(); g.moveTo(W + 310, 298); g.quadraticCurveTo(W + 246, 348, W + 214, 358); g.stroke();
  g.fillRect(W + 176, 236, 8, 132); g.beginPath(); g.moveTo(W + 146, 242); g.lineTo(W + 214, 242); g.lineTo(W + 196, 190); g.lineTo(W + 164, 190); g.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function createTesseract(onExit: () => void): PlanetarySurfaceHandle {
  const group = new THREE.Group();
  group.name = 'Tesseract';
  const uHere = { value: START.clone() }, uGate = { value: new THREE.Vector3(0, 0, -1) }, uTime = { value: 0 }, shelves = shelfTexture(), scenes = roomTexture();
  const own: Array<{ dispose: () => void }> = [shelves, scenes], rand = seeded(31), shared = { uHere, uGate, uTime };
  const add = (geometry: THREE.BufferGeometry, material: THREE.ShaderMaterial): void => { const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; group.add(mesh); own.push(geometry, material); };
  const each = (visit: (x: number, y: number, z: number) => void) => { for (let i = 0; i < SIDE; i++) for (let j = 0; j < SIDE; j++) for (let k = 0; k < SIDE; k++) visit(i * CELL, j * CELL, k * CELL); };
  /** One shape many times over, with four numbers for its place in the lattice and four for what it is. */
  const many = (shape: THREE.BufferGeometry, homes: number[], kinds: number[]): THREE.InstancedBufferGeometry => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = shape.index; for (const name of Object.keys(shape.attributes)) g.setAttribute(name, shape.attributes[name]);
    g.setAttribute('aHome', new THREE.InstancedBufferAttribute(new Float32Array(homes), 4)); g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(kinds), 4));
    g.instanceCount = homes.length / 4;
    own.push(shape);
    return g;
  };

  // The shelf boards, drawn out along each axis: five to a side of each square shaft, edge on to its middle.
  const boards: number[] = [], boardKinds: number[] = [], sheets: number[] = [], sheetKinds: number[] = [];
  /** Two numbers that stay the same along the whole of one line, however many cells it runs through. */
  const lines = new Map<string, [number, number]>(), line = (...key: number[]): [number, number] => { const id = key.join(); let l = lines.get(id); if (!l) lines.set(id, (l = [rand(), rand()])); return l; };
  each((x, y, z) => {
    for (let axis = 0; axis < 3; axis++) for (let side = 0; side < 4; side++) for (let n = 0; n < 5; n++) {
      const [tone, wide] = line(axis, side, n, axis === 0 ? -1 : x, axis === 1 ? -1 : y, axis === 2 ? -1 : z);
      if (rand() > 0.08) { boards.push(x, y, z, tone); boardKinds.push(axis, side, -HALF + n * SHELF, axis === 1 ? 0.3 : 0.4 + wide * 0.8); }
      // The spines between two boards: nearly all of them next to a room, elsewhere in about half of the gaps, to look through.
      if (rand() < (axis === 1 ? 0.9 : 0.2 + wide * 0.5)) { sheets.push(x, y, z, tone); sheetKinds.push(axis, side, -HALF + (n + 0.5) * SHELF, axis === 1 ? 1 : 0.45 + tone * 0.55); }
    }
  });
  /** Turns (along the shaft, across its side, out from its middle) to the side and the axis it belongs to. */
  const SHAFT = /* glsl */ `attribute vec4 aHome, aKind; ${FOURTH}
    vec3 shaft( vec3 v ) { float a = aKind.y * 1.5707963, c = cos( a ), s = sin( a ); v.yz = vec2( c * v.y - s * v.z, s * v.y + c * v.z ); return aKind.x < 0.5 ? v : aKind.x < 1.5 ? v.zxy : v.yzx; }
    // The upright shafts stop where a room stands in them, and are lit by it; the level ones run on and on.
    bool upright() { return aKind.x > 0.5 && aKind.x < 1.5; }
    float reach() { return upright() ? ${(CELL - HALF * 2).toFixed(1)} : ${CELL.toFixed(1)}; }
    float lamp( float along ) { return upright() ? exp( -( ${(CELL / 2 - HALF).toFixed(1)} - abs( along ) ) * 0.28 ) : 0.0; }`;
  // A board without its ends, which are never seen.
  const plank = new THREE.BoxGeometry(1, 1, 1);
  plank.setIndex(Array.from(plank.index!.array).slice(12));
  plank.deleteAttribute('uv');
  add(many(plank, boards, boardKinds), new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `${SHAFT} varying vec3 vOwn; varying float vTone, vLamp, vFace;
      void main() { vec3 v = vec3( position.x * reach(), aKind.z + position.y * 0.1, ${HALF.toFixed(1)} + ( position.z + 0.3 ) * aKind.w );
        vOwn = vec3( v.x, position.yz ); vTone = aHome.w; vLamp = lamp( v.x ); vFace = abs( normal.y );
        gl_Position = projectionMatrix * viewMatrix * place( aHome.xyz, shaft( v ) ); }`,
    fragmentShader: `uniform float uTime; varying vec3 vOwn, vRay; varying float vTone, vLamp, vFace; ${HAZE}
      void main() {
        // Drawn out like taffy: every fibre keeps one colour along its whole length.
        float line = vOwn.z * 34.0 + vTone * 91.0, fine = smoothstep( 0.2, 0.7, fwidth( line ) );
        float fibre = mix( mix( hash( floor( line ) ), hash( floor( line ) + 1.0 ), smoothstep( 0.2, 0.8, fract( line ) ) ), 0.5, fine );
        vec3 wood = mix( vec3( 0.050, 0.026, 0.014 ), vec3( 0.32, 0.18, 0.085 ), fibre * ( 0.45 + 0.55 * vTone ) );
        // Lit by the room at either end, and by what leaks out between the spines behind it.
        float near = 0.5 - vOwn.z;
        vec3 c = wood * vec3( 1.0, 0.82, 0.60 ) * ( 0.10 + vLamp * 0.75 + near * near * 0.35 * vFace );
        // Its outer edge has been worn pale.
        c += vec3( 0.30, 0.18, 0.09 ) * smoothstep( 0.42, 0.5, vOwn.z ) * ( 0.25 + vLamp );
        gl_FragColor = vec4( through( c, vRay ), 1.0 ); ${OUT} }`,
  }));
  add(many(new THREE.PlaneGeometry(1, 1, 1, 1), sheets, sheetKinds), new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.DoubleSide,
    vertexShader: `${SHAFT} varying vec2 vOwn; varying float vTone, vLamp;
      void main() { vec3 v = vec3( position.x * reach(), aKind.z + position.y * ${(SHELF - 0.1).toFixed(2)} * aKind.w, ${HALF.toFixed(1)} );
        vOwn = v.xy; vTone = aHome.w; vLamp = lamp( v.x );
        gl_Position = projectionMatrix * viewMatrix * place( aHome.xyz, shaft( v ) ); }`,
    fragmentShader: `uniform float uTime; varying vec2 vOwn; varying vec3 vRay; varying float vTone, vLamp; ${HAZE}
      void main() {
        // Spines of uneven width, each a single long streak.
        float q = vOwn.y * 6.5 + vTone * 57.0; q += 0.32 * sin( q * 2.3 ) + 0.18 * sin( q * 5.1 );
        float id = floor( q ), f = fract( q ), foot = fwidth( q ), h = hash( id ), k = hash( id + 31.7 ), fine = smoothstep( 0.16, 0.5, foot );
        vec3 spine = mix( vec3( 0.16, 0.055, 0.028 ), vec3( 0.36, 0.21, 0.10 ), k );
        spine = mix( spine, vec3( 0.50, 0.40, 0.27 ), step( 0.84, h ) ); spine = mix( spine, vec3( 0.07, 0.095, 0.12 ), step( h, 0.16 ) );
        spine *= 0.3 + 0.6 * sin( f * 3.14159 );
        spine = mix( spine, vec3( 0.17, 0.10, 0.055 ), fine );
        // Between them the light of other moments gets through, and runs along.
        float slot = max( 0.07, foot ), crack = mix( ( 1.0 - smoothstep( 0.0, slot, min( f, 1.0 - f ) ) ) * 0.07 / slot, 0.05, fine ), slit = hash( floor( q + 0.5 ) + 7.3 );
        // Whole waves to a cell, so that no light jumps at a joint.
        float run = 0.5 + 0.5 * sin( vOwn.x * ${((Math.PI * 2) / CELL).toFixed(5)} * floor( 1.0 + slit * 2.0 ) - uTime * ( 0.35 + slit * 0.6 ) + slit * 40.0 );
        vec3 c = spine * vec3( 1.0, 0.84, 0.64 ) * ( 0.10 + vLamp * 0.7 ) + vec3( 0.95, 0.52, 0.20 ) * crack * ( 0.03 + pow( run, 5.0 ) * 1.1 + vLamp * 0.35 );
        gl_FragColor = vec4( through( c, vRay ), 1.0 ); ${OUT} }`,
  }));

  // The room itself, half way up each upright shaft, looked into from behind its shelves on all four sides.
  const rooms: number[] = [], roomKinds: number[] = [];
  each((x, y, z) => { for (let side = 0; side < 4; side++) { rooms.push(x, y + CELL / 2, z, rand()); roomKinds.push(side, rand() < 0.5 ? 0 : 1, rand() < 0.5 ? 0 : 1, 0); } });
  add(many(new THREE.PlaneGeometry(HALF * 2, HALF * 2, 1, 1), rooms, roomKinds), new THREE.ShaderMaterial({
    uniforms: { ...shared, uShelves: { value: shelves }, uScenes: { value: scenes } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aHome, aKind; varying vec2 vUv; varying vec3 vSight; varying float vWhen; varying vec2 vPick; ${FOURTH}
      void main() { float a = aKind.x * 1.5707963, c = cos( a ), s = sin( a ); vec3 own = vec3( position.xy, ${(HALF - 0.05).toFixed(2)} );
        own.xz = vec2( c * own.x + s * own.z, c * own.z - s * own.x );
        vec4 world = place( aHome.xyz, own );
        vSight = vec3( c * vRay.x - s * vRay.z, vRay.y, s * vRay.x + c * vRay.z );
        vUv = uv; vPick = aKind.yz; vWhen = 0.5 + 0.5 * sin( dot( aHome.xyz, vec3( 0.31, 0.47, 0.73 ) ) + uTime * 0.3 );
        gl_Position = projectionMatrix * viewMatrix * world; }`,
    fragmentShader: `uniform sampler2D uShelves, uScenes; varying vec2 vUv, vPick; varying vec3 vSight, vRay; varying float vWhen; ${HAZE}
      void main() {
        vec2 at = clamp( vUv, 0.003, 0.997 ), page = vec2( ( at.x + vPick.x ) * 0.5, at.y );
        vec4 books = texture2D( uShelves, page );
        // Through the gaps one sees the far side of the room, which moves against the shelves as one passes.
        vec2 far = clamp( ( vUv - 0.5 + vSight.xy / max( abs( vSight.z ), 0.2 ) * 0.42 ) * 0.62 + 0.5, 0.01, 0.99 );
        vec3 room = texture2D( uScenes, vec2( ( far.x + vPick.y ) * 0.5, far.y ) ).rgb; room = room * ( 0.35 + room * 0.75 ) * ( 0.6 + vWhen * 0.9 );
        // Its light spills round the books that stand next to a gap.
        float spill = 1.0 - texture2D( uShelves, page, 4.5 ).a;
        vec3 c = mix( room, books.rgb * ( vec3( 0.9, 0.72, 0.52 ) * ( 0.22 + vWhen * 0.2 ) + vec3( 1.5, 0.9, 0.45 ) * spill * ( 0.5 + vWhen ) ), books.a );
        gl_FragColor = vec4( through( c, vRay ), 1.0 ); ${OUT} }`,
  }));

  // The dust everything fades into, and motes of it close by.
  add(new THREE.SphereGeometry(300, 32, 20), new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.BackSide, depthWrite: false,
    vertexShader: `uniform vec3 uHere; varying vec3 vRay; void main() { vRay = position; gl_Position = projectionMatrix * viewMatrix * vec4( uHere + position, 1.0 ); }`,
    fragmentShader: `varying vec3 vRay; ${HAZE} void main() { gl_FragColor = vec4( haze( normalize( vRay ) ), 1.0 ); ${OUT} }`,
  }));
  const motes = new THREE.BufferGeometry();
  motes.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Array.from({ length: 1500 }, () => rand() * 40)), 3));
  const mote = new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform vec3 uHere; uniform float uTime; varying float vLight;
      void main() { vec3 p = mod( position + vec3( sin( uTime * 0.11 + position.y ), uTime * 0.12, cos( uTime * 0.09 + position.x ) ) - uHere, 40.0 ) - 20.0; float far = length( p );
        vLight = smoothstep( 20.0, 9.0, far ) * smoothstep( 0.5, 2.5, far ) * ( 0.4 + 0.6 * fract( position.x * 7.3 ) );
        gl_Position = projectionMatrix * viewMatrix * vec4( uHere + p, 1.0 ); gl_PointSize = clamp( 34.0 / far, 1.5, 7.0 ); }`,
    fragmentShader: `varying float vLight; void main() { vec2 p = gl_PointCoord - 0.5; gl_FragColor = vec4( vec3( 1.0, 0.72, 0.42 ) * vLight * smoothstep( 0.25, 0.0, dot( p, p ) ), 1.0 ); ${OUT} }`,
  });
  const dust = new THREE.Points(motes, mote);
  dust.frustumCulled = false;
  group.add(dust);
  own.push(motes, mote);

  // The way out: a hypercube, its inner and outer cube changing places as it turns.
  const corners = Array.from({ length: 16 }, (_, i) => new THREE.Vector4(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1)), edges: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) for (const bit of [1, 2, 4, 8]) if (!(i & bit)) edges.push([i, i | bit]);
  const rod = new THREE.CylinderGeometry(1, 1, 1, 8, 1), rodMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.05, 0.6) });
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
  group.add(heart);
  own.push(rod, rodMat, knots.geometry, faces.geometry, faces.material as THREE.Material);

  const points = corners.map(() => new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3(), dummy = new THREE.Object3D();
  let left = false;
  return {
    planetId: 'tesseract', name: 'The Fourth Dimension', group, airless: false,
    skyZenith: '#1c130d', skyHorizon: '#1c130d', fogColor: '#1c130d', sunColor: '#ffce8a', fog: [0, 0.00001, 0.00001, 9000],
    spawn: { x: START.x, z: START.z, yaw: 0 },
    drift: 7,
    getGroundHeightAt: () => -1e5, solids: [], people: null,
    update(elapsed, here) {
      uHere.value.copy(here);
      uGate.value.subVectors(HEART, here).normalize();
      uTime.value = elapsed % 3600;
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

import * as THREE from 'three';
import { CORE_FOG_GLSL, coreUniforms } from './renderCore';
import { moverUniforms } from './moverGround';

const MAX = 340;
const EMITTERS = 8, STREAMERS = 14;

export interface PuffSpec {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  /** Radius when it appears, and how many times larger it ends up. */
  size: number;
  grow?: number;
  life: number;
  alpha?: number;
  /** Above 1 is white hot, 0 is cold smoke. */
  heat?: number;
  /** Heat lost per second. */
  cool?: number;
  color?: THREE.ColorRepresentation;
  /** Upward pull is negative, as for something that floats. */
  gravity?: number;
  drag?: number;
  /** Falls back into water and makes a ring there. */
  wet?: boolean;
}

interface Puff extends Required<Omit<PuffSpec, 'color'>> {
  age: number; spin: number; turn: number; seed: number; far: number;
  r: number; g: number; b: number;
  floor: number;
}

/** A burning scrap in flight, drawing a tail of fire and smoke behind it. */
interface Streamer { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; left: number; life: number; due: number; weight: number }

interface Emitter { kind: 'fire' | 'smoke' | 'dust'; x: number; y: number; z: number; size: number; left: number; due: number }

/** Tiling noise: height in red, its slope in green and blue. */
export function createPuffNoise(): THREE.DataTexture {
  const size = 128, height = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number, o: number) => { const n = Math.sin(x * 127.1 + y * 311.7 + o * 74.7) * 43758.5453; return n - Math.floor(n); };
  for (let octave = 0; octave < 5; octave++) {
    const cells = 4 << octave, weight = 0.55 ** octave;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x / size) * cells, v = (y / size) * cells, i = Math.floor(u), j = Math.floor(v);
      const a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
      const n = (hash(i, j, octave) * (1 - s) + hash(i1, j, octave) * s) * (1 - t) + (hash(i, j1, octave) * (1 - s) + hash(i1, j1, octave) * s) * t;
      height[y * size + x] += (n - 0.5) * weight;
    }
  }
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([
    128 + at(x, y) * 170, 128 + (at(x - 1, y) - at(x + 1, y)) * 620, 128 + (at(x, y - 1) - at(x, y + 1)) * 620, 255,
  ].map((v) => THREE.MathUtils.clamp(v, 0, 255)), (y * size + x) * 4);
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Fire, smoke, dust and spray: soft lit billows, one quad each, all in a single draw. */
export class Puffs {
  readonly mesh: THREE.Mesh;
  readonly live: Puff[] = [];
  private readonly emitters: Emitter[] = [];
  private readonly streamers: Streamer[] = [];
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly color = new THREE.Color();

  constructor(noise: THREE.Texture) {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geometry.setIndex(quad.index);
    this.geometry.setAttribute('position', quad.attributes.position);
    this.geometry.setAttribute('aAt', this.at);
    this.geometry.setAttribute('aLook', this.look);
    this.geometry.setAttribute('aTint', this.tint);
    this.geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...coreUniforms, uNoise: { value: noise }, uNight: moverUniforms.uNight },
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aLook; attribute vec4 aTint;
        varying vec2 vAt; varying vec4 vLook; varying vec3 vTint, vWorld, vSun; varying float vClear;
        uniform vec4 tfSun;
        void main() {
          vAt = position.xy; vLook = aLook; vTint = aTint.rgb;
          vec4 view = viewMatrix * vec4( aAt.xyz, 1.0 );
          float c = cos( aLook.z ), s = sin( aLook.z );
          // The light is turned with the picture, so that a spinning puff stays lit from the sun's side.
          vec3 sun = mat3( viewMatrix ) * tfSun.xyz;
          vSun = vec3( mat2( c, -s, s, c ) * sun.xy, sun.z );
          // Fades before it can fill the eye of someone standing in it.
          vLook.x *= smoothstep( 1.0, 5.0 + aAt.w * 0.6, - view.z );
          view.xy += mat2( c, s, -s, c ) * position.xy * aAt.w;
          vWorld = ( vec4( view.xyz - viewMatrix[3].xyz, 0.0 ) * viewMatrix ).xyz;
          // Thins out where it meets the ground instead of being cut off by it.
          vClear = ( vWorld.y - aTint.w ) / ( aAt.w * 0.55 );
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uNight;
        varying vec2 vAt; varying vec4 vLook; varying vec3 vTint, vWorld, vSun; varying float vClear;
        ${CORE_FOG_GLSL}
        void main() {
          float r = length( vAt );
          if ( r > 1.0 ) discard;
          vec3 a = texture2D( uNoise, vAt * 0.21 + vLook.w ).rgb;
          // The coarse billows push the fine ones about, which curls them over instead of laying grain on top.
          vec3 b = texture2D( uNoise, vAt.yx * 0.47 + ( a.gb - 0.5 ) * 0.22 - vLook.w * 2.3 ).rgb;
          vec3 e = texture2D( uNoise, vAt * 1.25 + ( b.gb - 0.5 ) * 0.2 + vLook.w * 5.1 ).rgb;
          float n = a.r * 0.58 + b.r * 0.3 + e.r * 0.12;
          float body = smoothstep( 1.0, 0.38, r + ( 0.5 - n ) * 1.7 ) * smoothstep( 1.0, 0.78, r );
          float cover = body * vLook.x * smoothstep( 0.0, 1.0, vClear );
          if ( cover < 0.004 ) discard;
          vec2 slope = ( a.gb - 0.5 ) * 1.6 + ( b.gb - 0.5 ) * 1.2 + ( e.gb - 0.5 ) * 0.5;
          vec3 normal = normalize( vec3( vAt * 0.9 + slope, 0.75 ) );
          // How much smoke stands between here and the sun: folds that face away from it go dark.
          float before = texture2D( uNoise, ( vAt + vSun.xy * 0.55 ) * 0.21 + vLook.w ).r;
          float shade = exp( - max( 0.0, before - a.r + 0.06 ) * 3.6 );
          float lit = clamp( dot( normal, vSun ) * 0.5 + 0.5, 0.0, 1.0 ) * shade;
          vec3 color = vTint * mix( vec3( 0.36, 0.37, 0.41 ), vec3( 1.5, 1.36, 1.16 ), lit * lit ) * ( 0.7 + n * 0.55 );
          // Thin edges glow when the sun is behind them.
          color += vTint * vec3( 1.5, 1.2, 0.85 ) * pow( max( - vSun.z, 0.0 ), 3.0 ) * ( 1.0 - body ) * 0.9;
          color *= mix( 1.0, 0.12, uNight );
          color = tfApplyFog( color, vWorld );
          // Fire sits in the folds, with soot riding over it.
          float h = vLook.y * ( 0.2 + n * 1.35 + ( 0.5 - e.r ) * 0.5 ) * ( 1.2 - r * 0.75 );
          vec3 glow = mix( vec3( 0.0 ), vec3( 0.30, 0.03, 0.004 ), smoothstep( 0.08, 0.3, h ) );
          glow = mix( glow, vec3( 2.6, 0.42, 0.04 ), smoothstep( 0.25, 0.6, h ) );
          glow = mix( glow, vec3( 5.5, 2.1, 0.42 ), smoothstep( 0.55, 0.95, h ) );
          glow = mix( glow, vec3( 7.5, 5.2, 2.6 ), smoothstep( 0.95, 1.6, h ) );
          float hot = smoothstep( 0.12, 0.6, h );
          gl_FragColor = vec4( mix( color, glow, hot ), 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4( gl_FragColor.rgb * cover, cover * mix( 1.0, 0.45, hot ) );
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.raycast = () => {};
  }

  add(spec: PuffSpec): void {
    // When full, the one closest to its end makes room.
    if (this.live.length >= MAX) {
      let old = 0;
      for (let i = 1; i < MAX; i++) if (this.live[i].age / this.live[i].life > this.live[old].age / this.live[old].life) old = i;
      this.live.splice(old, 1);
    }
    const { r, g, b } = this.color.set(spec.color ?? '#6f6a63');
    this.live.push({
      vx: 0, vy: 0, vz: 0, grow: 1.5, alpha: 0.7, heat: 0, cool: 1.4, gravity: 0, drag: 1.6, wet: false,
      ...spec,
      age: 0, spin: Math.random() * 6.28, turn: (Math.random() - 0.5) * 0.7, seed: Math.random(), far: 0, r, g, b, floor: -1e4,
    });
  }

  /** Something that goes on after a hit: a fire in the hole, a smoke column, or dust trickling out. */
  linger(kind: Emitter['kind'], x: number, y: number, z: number, size: number, seconds: number): void {
    if (this.emitters.length >= EMITTERS) this.emitters.shift();
    this.emitters.push({ kind, x, y, z, size, left: seconds, due: 0 });
  }

  /** Throws a burning scrap that leaves a trail. */
  stream(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, seconds: number, weight = 15): void {
    if (this.streamers.length >= STREAMERS) this.streamers.shift();
    this.streamers.push({ x, y, z, vx, vy, vz, size, left: seconds, life: seconds, due: 0, weight });
  }

  private fly(s: Streamer, dt: number): void {
    s.left -= dt;
    s.vy -= s.weight * dt;
    const slow = Math.exp(-0.35 * dt);
    s.vx *= slow; s.vy *= slow; s.vz *= slow;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    if ((s.due -= dt) > 0) return;
    s.due = 0.055;
    const fresh = s.left / s.life;
    this.add({
      x: s.x, y: s.y, z: s.z, vx: s.vx * 0.12, vy: s.vy * 0.12 + 0.6, vz: s.vz * 0.12, size: s.size * (0.45 + 0.55 * fresh),
      grow: 1.7, life: 0.7 + 1.1 * fresh, alpha: 0.75 * Math.min(1, fresh * 2), heat: 1.5 * fresh, cool: 2.6, color: '#4c443d', gravity: -0.4, drag: 1.4,
    });
  }

  /** The nearest fire that is still burning. */
  nearestFire(x: number, y: number, z: number): { x: number; y: number; z: number; size: number } | null {
    let best: Emitter | null = null, gap = 160;
    for (const e of this.emitters) if (e.kind === 'fire') {
      const d = Math.hypot(e.x - x, e.y - y, e.z - z);
      if (d < gap) { gap = d; best = e; }
    }
    return best;
  }

  /** Dust pushed out low along the ground from something that has come down. */
  skirt(x: number, y: number, z: number, radius: number, speed: number, count: number, color: THREE.ColorRepresentation = '#b8a797'): void {
    for (let i = 0; i < count; i++) {
      const a = ((i + Math.random()) / count) * Math.PI * 2, pace = speed * (0.6 + Math.random() * 0.6);
      this.add({
        x: x + Math.cos(a) * radius, y: y + 1 + Math.random() * 2, z: z + Math.sin(a) * radius,
        vx: Math.cos(a) * pace, vy: 0.8 + Math.random() * 2, vz: Math.sin(a) * pace,
        size: 2.5 + radius * 0.12 + Math.random() * 2, grow: 2.6, life: 3.5 + Math.random() * 3.5, alpha: 0.62, color, gravity: -0.12, drag: 1.1,
      });
    }
  }

  private burn(e: Emitter, dt: number): void {
    e.left -= dt;
    e.due -= dt;
    if (e.due > 0) return;
    const spread = (Math.random() - 0.5) * e.size * 1.2, across = (Math.random() - 0.5) * e.size * 1.2, fading = Math.min(1, e.left / 6);
    if (e.kind === 'dust') {
      e.due = 0.22;
      this.add({ x: e.x + spread, y: e.y, z: e.z + across, vy: -1.5, size: e.size * 0.35, grow: 2.2, life: 3, alpha: 0.4 * fading, color: '#b9ae9a', gravity: 1.6, drag: 0.9 });
      return;
    }
    e.due = e.kind === 'fire' ? 0.13 : 0.26;
    if (e.kind === 'fire') this.add({ x: e.x + spread * 0.7, y: e.y, z: e.z + across * 0.7, vy: 2.2 + e.size * 0.6, size: e.size * 0.42, grow: 0.7, life: 0.75, alpha: 0.75 * fading, heat: 1.1, cool: 0.9, color: '#5b524a', gravity: -2 });
    if (e.kind === 'smoke' || Math.random() < 0.4) this.add({
      x: e.x + spread * 0.5, y: e.y + e.size * 0.6, z: e.z + across * 0.5, vx: 1.4, vy: 4 + e.size * 0.5, vz: 0.6,
      size: e.size * 0.5, grow: 3.4, life: 5.5, alpha: 0.34 * fading, color: '#8d857c', gravity: -0.9, drag: 0.5,
    });
  }

  update(dt: number, eye: THREE.Vector3, ground: (x: number, z: number) => number, land: (p: { x: number; y: number; z: number; size: number; vy: number }) => boolean): void {
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      this.burn(this.emitters[i], dt);
      if (this.emitters[i].left <= 0) this.emitters.splice(i, 1);
    }
    for (let i = this.streamers.length - 1; i >= 0; i--) {
      const s = this.streamers[i];
      this.fly(s, dt);
      if (s.left <= 0 || (s.weight > 0 && s.vy < 0 && s.y < ground(s.x, s.z))) this.streamers.splice(i, 1);
    }
    let kept = 0;
    for (const p of this.live) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow;
      p.vy = (p.vy - p.gravity * dt) * slow;
      p.vz *= slow;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.spin += p.turn * dt;
      p.heat = Math.max(0, p.heat - p.cool * dt);
      // Looking up the ground is the costly part, so each does it only now and then.
      if (p.floor === -1e4 || Math.random() < 0.12) p.floor = ground(p.x, p.z);
      if (p.vy < 0) {
        if (p.wet && (land(p) || p.y < p.floor)) continue;
        const low = p.floor + p.size * 0.35;
        if (!p.wet && p.y < low) {
          p.y = low;
          p.vy = 0;
        }
      }
      p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
      this.live[kept++] = p;
    }
    this.live.length = kept;
    this.geometry.instanceCount = kept;
    this.mesh.visible = kept > 0;
    if (!kept) return;
    this.live.sort((a, b) => b.far - a.far);
    this.live.forEach((p, i) => {
      const life = p.age / p.life;
      this.at.setXYZW(i, p.x, p.y, p.z, p.size * (1 + p.grow * (1 - Math.exp(-p.age / 0.7))));
      this.look.setXYZW(i, p.alpha * Math.min(1, p.age * 14 + 0.3) * (1 - THREE.MathUtils.smoothstep(life, 0.35, 1)), p.heat, p.spin, p.seed + p.age * 0.022);
      this.tint.setXYZW(i, p.r, p.g, p.b, p.floor);
    });
    for (const attribute of [this.at, this.look, this.tint]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, kept * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  clear(): void {
    this.live.length = this.streamers.length = this.emitters.length = this.geometry.instanceCount = 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** One unbroken funnel of dust, its foot at the origin. */
export function createFunnel(noise: THREE.Texture): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 40, 36, true).translate(0, 0.5, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...coreUniforms, uNoise: { value: noise }, uNight: moverUniforms.uNight, uTime: { value: 0 }, uShare: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uShare; uniform vec4 tfSun;
      varying vec2 vUv2; varying vec3 vWorld, vNormal2; varying float vUp;
      void main() {
        float up = position.y;
        vUp = up;
        vUv2 = vec2( uv.x, up );
        float wide = ( 3.2 + 30.0 * pow( up, 1.7 ) + 4.0 * exp( - up * 26.0 ) ) * uShare;
        wide *= 1.0 + 0.07 * sin( uv.x * 12.566 + up * 23.0 - uTime * 5.0 );
        vec3 p = vec3( position.x * wide, up * 140.0, position.z * wide );
        p.x += ( sin( uTime * 0.8 + up * 3.6 ) - sin( uTime * 0.8 ) ) * 11.0 * up;
        p.z += ( cos( uTime * 0.65 + up * 3.1 ) - cos( uTime * 0.65 ) ) * 11.0 * up;
        vNormal2 = normalize( vec3( position.x, -0.2, position.z ) );
        vec4 world = modelMatrix * vec4( p, 1.0 );
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime, uNight, uShare;
      varying vec2 vUv2; varying vec3 vWorld, vNormal2; varying float vUp;
      ${CORE_FOG_GLSL}
      void main() {
        // Whole turns only, so the noise meets itself at the seam. The foot spins faster than the top.
        vec2 q = vec2( vUv2.x * 2.0, vUp * 2.4 );
        float turn = uTime * 0.85;
        vec3 a = texture2D( uNoise, q + vec2( turn + vUp * 1.3, - uTime * 0.16 ) ).rgb;
        vec3 b = texture2D( uNoise, q * vec2( 2.0, 2.3 ) + vec2( turn * 1.9 + vUp * 2.6, - uTime * 0.3 ) ).rgb;
        float n = a.r * 0.6 + b.r * 0.4;
        vec3 toEye = normalize( cameraPosition - vWorld );
        float edge = abs( dot( vNormal2, toEye ) );
        float cover = smoothstep( 0.02, 0.55, edge ) * smoothstep( 0.18, 0.62, n + 0.25 * ( 1.0 - vUp ) );
        cover *= smoothstep( 1.0, 0.72, vUp ) * uShare * 0.8;
        float lit = clamp( dot( normalize( vNormal2 + vec3( a.g - 0.5, 0.0, a.b - 0.5 ) * 2.2 ), tfSun.xyz ) * 0.5 + 0.5, 0.0, 1.0 );
        vec3 color = mix( vec3( 0.24, 0.19, 0.14 ), vec3( 0.2, 0.2, 0.2 ), smoothstep( 0.1, 0.7, vUp ) ) * mix( 0.4, 1.7, lit ) * ( 0.55 + n * 0.9 ) * mix( 1.0, 0.15, uNight );
        gl_FragColor = vec4( tfApplyFog( color, vWorld ), cover );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 19;
  mesh.visible = false;
  mesh.raycast = () => {};
  return mesh;
}

/** Reach of the lens, in radii of the shadow's horizon. */
const LENS = 15;
/**
 * A black hole on one card: every ray is bent on its way past, so the far side of the disc stands up over the top
 * and the sky wraps round the shadow. The land behind cannot be read back in a headset, so rays bent hard see haze and ground instead.
 */
export function createBlackHole(noise: THREE.Texture): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...coreUniforms, uNoise: { value: noise }, uNight: moverUniforms.uNight, uTime: { value: 0 }, uAxis: { value: new THREE.Vector3(0.28, 0.94, 0.2).normalize() } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vEye; varying float vSize;
      void main() {
        vec3 at = modelMatrix[3].xyz, away = cameraPosition - at;
        vSize = length( modelMatrix[0].xyz );
        vEye = away / vSize;
        float far = length( vEye ); away = normalize( away );
        vec3 side = normalize( cross( abs( away.y ) > 0.99 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 ), away ) ), up = cross( away, side );
        // Drawn a little to the near side, where what circles it can still pass in front; larger when close, to cover the lens.
        float lift = min( 3.0, far * 0.6 ), wide = ${LENS.toFixed(1)} * ( far - lift ) / sqrt( max( far * far - ${(LENS * LENS).toFixed(1)}, far * far * 0.12 ) );
        vWorld = at + ( away * lift + ( side * position.x + up * position.y ) * wide ) * vSize;
        gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime, uNight; uniform vec3 uAxis;
      varying vec3 vWorld; varying vec3 vEye; varying float vSize;
      ${CORE_FOG_GLSL}
      float gas( vec2 q, float d, float t ) {
        // Whole turns of noise only, so it meets itself at the seam.
        float a = atan( q.y, q.x ) / 6.2831853 - t * 0.42 / pow( d, 1.5 );
        return textureLod( uNoise, vec2( a * 3.0, d * 0.21 ), 0.0 ).r * 0.6 + textureLod( uNoise, vec2( a * 7.0, d * 0.63 + 0.4 ), 0.0 ).r * 0.4;
      }
      void main() {
        vec3 v = normalize( vWorld - cameraPosition ), first = v, p = vEye;
        float b = dot( p, v ), away = length( p - v * b );
        if ( away > ${LENS.toFixed(1)} ) { gl_FragColor = vec4( 0.0 ); return; }
        p += v * max( -b - sqrt( max( 0.0, 210.0 - away * away ) ), 0.0 );
        vec3 turn = cross( p, v ), side = normalize( cross( uAxis, vec3( 0.3, 0.1, 1.0 ) ) ), up = cross( side, uAxis ), light = vec3( 0.0 );
        float h2 = dot( turn, turn ), through = 1.0, eaten = 0.0, near = 99.0, f = fract( uTime * 0.09 ), g = fract( uTime * 0.09 + 0.5 );
        for ( int i = 0; i < 64; i ++ ) {
          float r = length( p );
          near = min( near, r );
          if ( r < 1.0 ) { eaten = 1.0; break; }
          if ( r > 14.6 && dot( p, v ) > 0.0 ) break;
          float dt = clamp( ( r - 0.75 ) * 0.17, 0.045, 1.5 );
          v += -1.5 * h2 * p / pow( r, 5.0 ) * dt;
          vec3 next = p + v * dt;
          float s0 = dot( p, uAxis ), s1 = dot( next, uAxis );
          if ( s0 * s1 < 0.0 ) {
            vec3 hit = mix( p, next, s0 / ( s0 - s1 ) ); float d = length( hit );
            if ( d > 2.4 && d < 11.5 ) {
              vec2 q = vec2( dot( hit, side ), dot( hit, up ) );
              // Two copies hand over to each other, so the winding never builds up.
              float n = mix( gas( q, d, f * 11.0 ), gas( q, d, g * 11.0 + 3.7 ), abs( f * 2.0 - 1.0 ) );
              float streak = smoothstep( 0.24, 0.78, n ), edge = smoothstep( 2.4, 3.0, d ) * smoothstep( 11.5, 6.5, d );
              // The side coming towards the eye is brighter.
              float beam = pow( 1.0 + 0.5 * dot( normalize( cross( uAxis, hit ) ), - normalize( v ) ), 3.0 ), hot = pow( 2.6 / d, 1.9 );
              light += through * mix( vec3( 1.0, 0.27, 0.05 ), vec3( 1.0, 0.88, 0.7 ), clamp( hot * beam * 1.4, 0.0, 1.0 ) ) * hot * beam * ( 0.12 + streak ) * edge * 1.9;
              through *= 1.0 - edge * clamp( 0.15 + streak, 0.0, 0.93 );
            }
          }
          p = next;
        }
        v = normalize( v );
        float bent = 1.0 - dot( v, first ), rim = smoothstep( ${LENS.toFixed(1)}, 9.0, away );
        // Light that went round almost for ever makes a thin bright line at the edge of the shadow.
        light += through * ( 1.0 - eaten ) * vec3( 1.5, 1.2, 0.9 ) * exp( - max( near - 1.5, 0.0 ) * 9.0 );
        vec3 round = mix( vec3( 0.07, 0.065, 0.06 ) * mix( 1.0, 0.2, uNight ), tfHazeColor( v ), smoothstep( -0.12, 0.08, v.y ) );
        float seen = ( 1.0 - eaten ) * through * smoothstep( 0.015, 0.22, bent );
        gl_FragColor = vec4( light * rim + round * seen * rim, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = max( max( eaten, 1.0 - through ), seen * rim );
        // Light falls away into it well outside the lens itself.
        gl_FragColor.a = max( gl_FragColor.a, 0.4 * smoothstep( ${LENS.toFixed(1)}, 3.0, away ) );
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  mesh.visible = false;
  mesh.raycast = () => {};
  return mesh;
}

/** A jagged bolt drawn as glowing ribbon that always faces the eye; `points` holds its corners, three numbers each. */
export function createBolt(points: Float32Array, color: THREE.ColorRepresentation, wide: number): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const buffer = new THREE.InstancedInterleavedBuffer(points, 3).setUsage(THREE.DynamicDrawUsage), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)).setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('aFrom', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geometry.setAttribute('aTo', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  geometry.instanceCount = points.length / 3 - 1;
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uWide: { value: wide } },
    vertexShader: /* glsl */ `
      attribute vec3 aFrom, aTo; uniform float uWide; varying float vAcross;
      void main() {
        vec4 a = viewMatrix * vec4( aFrom, 1.0 ), b = viewMatrix * vec4( aTo, 1.0 );
        vec3 along = normalize( b.xyz - a.xyz + vec3( 0.0, 0.0, 1e-4 ) ), p = mix( a.xyz, b.xyz, position.x );
        // Never thinner than a few pixels, however far off it strikes.
        float w = max( uWide, - p.z * 0.006 );
        p += normalize( cross( along, normalize( p ) ) ) * position.y * w + along * ( position.x - 0.5 ) * w * 0.25;
        vAcross = position.y;
        gl_Position = projectionMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; varying float vAcross;
      void main() {
        float d = abs( vAcross );
        gl_FragColor = vec4( uColor * pow( 1.0 - d, 2.5 ) * 1.6 + vec3( 5.0, 5.5, 6.0 ) * smoothstep( 0.2, 0.06, d ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 22;
  mesh.raycast = () => {};
  mesh.userData.points = buffer;
  return mesh;
}

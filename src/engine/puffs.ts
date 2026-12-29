import * as THREE from 'three';
import { CORE_FOG_GLSL, coreUniforms } from './renderCore';
import { moverUniforms } from './moverGround';

const MAX = 340;
const EMITTERS = 8;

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
  private readonly live: Puff[] = [];
  private readonly emitters: Emitter[] = [];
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
          vec3 a = texture2D( uNoise, vAt * 0.21 + vLook.w ).rgb;
          vec3 b = texture2D( uNoise, vAt.yx * 0.47 + vLook.w * 3.7 ).rgb;
          float n = a.r * 0.65 + b.r * 0.35, r = length( vAt );
          float body = smoothstep( 1.0, 0.3, r + ( 0.5 - n ) * 1.5 ) * smoothstep( 1.0, 0.8, r );
          float cover = body * vLook.x * smoothstep( 0.0, 1.0, vClear );
          if ( cover < 0.004 ) discard;
          vec2 slope = ( a.gb - 0.5 ) * 1.5 + ( b.gb - 0.5 );
          vec3 normal = normalize( vec3( vAt * 0.9 + slope, 0.75 ) );
          float lit = clamp( dot( normal, vSun ) * 0.5 + 0.5, 0.0, 1.0 );
          vec3 color = vTint * mix( vec3( 0.42, 0.41, 0.42 ), vec3( 1.3, 1.2, 1.06 ), lit * lit ) * ( 0.75 + n * 0.5 ) * mix( 1.0, 0.12, uNight );
          color = tfApplyFog( color, vWorld );
          float h = vLook.y * ( 0.35 + n * 1.3 ) * ( 1.15 - r * 0.6 );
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
      this.look.setXYZW(i, p.alpha * Math.min(1, p.age * 14 + 0.3) * (1 - THREE.MathUtils.smoothstep(life, 0.35, 1)), p.heat, p.spin, p.seed);
      this.tint.setXYZW(i, p.r, p.g, p.b, p.floor);
    });
    for (const attribute of [this.at, this.look, this.tint]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, kept * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  clear(): void {
    this.live.length = this.emitters.length = this.geometry.instanceCount = 0;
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

/** A black hole on one card that faces the eye: shadow, light ring, and a disc whose far side is bent up over the top. */
export function createBlackHole(noise: THREE.Texture): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: noise }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vAt; varying float vTilt;
      void main() {
        vAt = position.xy * 5.2;
        vec3 at = modelMatrix[3].xyz, away = normalize( cameraPosition - at );
        // Kept upright in the world, so that a tilted head does not turn the disc.
        vec3 side = normalize( cross( abs( away.y ) > 0.99 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 ), away ) );
        vTilt = clamp( abs( away.y ), 0.13, 1.0 );
        vec3 up = cross( away, side );
        float size = length( modelMatrix[0].xyz );
        gl_Position = projectionMatrix * viewMatrix * vec4( at + ( side * vAt.x + up * vAt.y ) * size, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime;
      varying vec2 vAt; varying float vTilt;
      float tfNoise( vec2 p ) { return textureLod( uNoise, p, 1.0 ).r; }
      vec3 disc( vec2 q, float inner, float outer ) {
        float r = length( q ), a = atan( q.y, q.x ) / 6.28318;
        // Inner gas goes round faster. Two offset copies fade into each other, so the winding never builds up.
        float pace = 0.5 / ( 0.4 + r * 0.45 ), t = uTime * 0.25, f = fract( t ), g = fract( t + 0.5 );
        float n1 = tfNoise( vec2( a * 3.0 + f * pace * 4.0, r * 0.55 ) );
        float n2 = tfNoise( vec2( a * 3.0 + g * pace * 4.0, r * 0.55 + 0.37 ) );
        float n = mix( n1, n2, abs( f * 2.0 - 1.0 ) );
        float band = smoothstep( inner, inner + 0.35, r ) * smoothstep( outer, inner + 0.6, r );
        float heat = band * smoothstep( 0.22, 0.75, n );
        return mix( vec3( 1.5, 0.28, 0.05 ), vec3( 2.6, 1.7, 0.9 ), smoothstep( outer, inner, r ) * n * 1.3 ) * heat * 1.9;
      }
      void main() {
        float r = length( vAt );
        float edge = smoothstep( 5.2, 3.4, r );
        // The side coming towards the eye is brighter.
        float beam = 1.0 - 0.45 * vAt.x / max( r, 0.6 );
        float shadow = smoothstep( 1.06, 0.98, r );
        vec3 light = vec3( 2.4, 1.7, 1.0 ) * exp( - pow( ( r - 1.1 ) * 13.0, 2.0 ) );
        light += disc( vAt, 1.12, 1.95 ) * ( 1.0 - vTilt ) * 0.9 * smoothstep( -1.3, 0.4, vAt.y );
        light += vec3( 0.5, 0.2, 0.07 ) * exp( - max( r - 1.0, 0.0 ) * 1.5 ) * 0.5;
        light *= 1.0 - shadow;
        vec2 flat_ = vec2( vAt.x, vAt.y / vTilt );
        // The near half passes in front of the shadow, the far half behind it.
        light += disc( flat_, 1.35, 4.4 ) * ( vAt.y < 0.0 ? 1.0 : 1.0 - shadow );
        gl_FragColor = vec4( light * beam, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4( gl_FragColor.rgb * edge, max( shadow, clamp( max( light.r, light.g ) * 0.5, 0.0, 0.85 ) * edge ) );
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

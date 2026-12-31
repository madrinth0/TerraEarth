import * as THREE from 'three';
import { FIRE_GLSL, newStrain, placeFar, sharedReach, PAINTED, type SpaceBody, type Strain } from './spaceBodies';

/**
 * Two worlds falling into each other.
 *
 * The globes themselves stretch, crack, dent and melt in their own shader (`Strain`); this adds what
 * flies off them. Fragments are real point masses under the pull of both bodies, so arcs, fall-back and
 * the ring that settles afterwards are not drawn by hand. Lengths are in radii of the finished body.
 */
const SPLASH = 2600;
const CHUNKS = 44;
const CLOUDS = 150;
/** Pull of the finished body in radii cubed per second squared: a close orbit takes about sixteen seconds. */
const GM = 0.15;
/** How many times harder the black hole pulls. */
const HOLE = 16;
const { clamp, lerp, smoothstep } = THREE.MathUtils;

const DEBRIS_VERTEX = /* glsl */ `
attribute vec4 aAt, aRun; varying vec3 vN, vAt, vR; varying float vHeat;
uniform float uTime;
float h1( float n ) { return fract( sin( n * 91.7 ) * 4375.5 ); }
void main() {
  float seed = float( gl_InstanceID );
  vec3 p = position;
  #ifdef CHUNK
    // Broken off, not grown: a ball cleft along nine planes, no two pieces alike, then chipped.
    for ( float i = 0.0; i < 9.0; i++ ) {
      vec3 cut = normalize( vec3( h1( seed * 1.3 + i * 5.1 ), h1( seed * 2.1 + i * 3.7 ), h1( seed * 0.7 + i * 8.3 ) ) - 0.5 );
      p -= cut * max( dot( p, cut ) - mix( 0.34, 0.8, h1( seed + i * 2.9 ) ), 0.0 );
    }
    p *= 1.0 + 0.05 * sin( p.x * 17.0 + seed ) * sin( p.y * 15.0 + p.z * 13.0 + seed );
  #endif
  vec3 axis = normalize( vec3( h1( seed ) - 0.5, h1( seed + 3.0 ) - 0.5, h1( seed + 7.0 ) - 0.5 ) + 1e-4 );
  float t = uTime * ( 0.2 + h1( seed + 11.0 ) ) + seed, c = cos( t ), s = sin( t );
  vec3 r = p * c + cross( axis, p ) * s + axis * dot( axis, p ) * ( 1.0 - c );
  vec3 n = normal * c + cross( axis, normal ) * s + axis * dot( axis, normal ) * ( 1.0 - c );
  // Hot melt pulls out into threads along its path; as it cools it breaks into round drops and rock.
  #ifndef CHUNK
    float speed = length( aRun.xyz ); vec3 d = aRun.xyz / max( speed, 1e-4 );
    r += d * dot( r, d ) * min( speed * 14.0, 9.0 ) * aRun.w * aRun.w;
  #endif
  vN = n; vR = r; vAt = p * 3.0 + seed; vHeat = aRun.w;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( aAt.xyz + r * aAt.w, 1.0 );
}`;
const DEBRIS_FRAGMENT = /* glsl */ `
varying vec3 vN, vAt, vR; varying float vHeat; uniform vec3 uSun, uTone;
${FIRE_GLSL}
float h3( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float n3( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( h3( i ), h3( i + vec3( 1, 0, 0 ) ), f.x ), mix( h3( i + vec3( 0, 1, 0 ) ), h3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( h3( i + vec3( 0, 0, 1 ) ), h3( i + vec3( 1, 0, 1 ) ), f.x ), mix( h3( i + vec3( 0, 1, 1 ) ), h3( i + 1.0 ), f.x ), f.y ), f.z );
}
void main() {
  #ifdef CHUNK
    vec3 n = normalize( cross( dFdx( vR ), dFdy( vR ) ) );
    float broad = n3( vAt * 1.1 ), grain = n3( vAt * 3.1 ) * 0.6 + n3( vAt * 8.3 ) * 0.4;
    // Melt shows where two folds of the rock pull apart.
    float seam = smoothstep( 0.05, 0.0, abs( broad + grain * 0.16 - 0.58 ) );
  #else
    vec3 n = normalize( vN );
    float grain = 0.5 + 0.5 * sin( vAt.x * 7.0 + sin( vAt.y * 5.0 ) ) * sin( vAt.z * 6.0 );
    float seam = pow( 1.0 - abs( sin( vAt.x * 2.1 + sin( vAt.z * 1.7 ) * 1.4 ) * cos( vAt.y * 1.9 ) ), 5.0 );
  #endif
  vec3 c = uTone * ( 0.5 + grain * 0.6 ) * ( 0.03 + max( dot( n, uSun ), 0.0 ) * 2.2 );
  gl_FragColor = vec4( c + fire( vHeat * ( 0.75 + grain * 0.25 ) + seam * min( vHeat * 1.6, 0.8 ) ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const CLOUD_VERTEX = /* glsl */ `
attribute vec4 aAt, aRun; varying vec2 vUv; varying vec2 vLife; varying float vSeed;
void main() {
  vUv = position.xy; vLife = aRun.xy; vSeed = aRun.z;
  vec3 right = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), up = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( aAt.xyz + ( right * position.x + up * position.y ) * aAt.w, 1.0 );
}`;
const CLOUD_FRAGMENT = /* glsl */ `
varying vec2 vUv, vLife; varying float vSeed; uniform vec3 uTone;
${FIRE_GLSL}
float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5 ); }
float n2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
void main() {
  float r = length( vUv );
  vec2 q = vUv * 2.2 + vSeed * 19.0;
  float w = n2( q + n2( q * 1.9 ) ) * 0.65 + n2( q * 3.1 ) * 0.35;
  float body = smoothstep( 0.95, 0.15, r + ( w - 0.5 ) * 1.3 ) * ( 0.25 + w );
  float a = body * vLife.y;
  vec3 c = fire( vLife.x * w * w * 1.9 ) * 0.7 + uTone * 0.12 * w;
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4( gl_FragColor.rgb * a, a * mix( 0.9, 0.2, min( vLife.x, 1.0 ) ) );
}`;
/** The first light. */
const FLASH_FRAGMENT = /* glsl */ `
varying vec2 vUv; uniform float uGain;
void main() {
  float r = length( vUv ), a = atan( vUv.y, vUv.x );
  float rays = 0.75 + 0.25 * sin( a * 9.0 + 0.7 ) * sin( a * 5.0 );
  float core = exp( -r * r * 90.0 ) * 6.0 + pow( max( 1.0 - r, 0.0 ), 4.0 ) * 0.7 * rays;
  gl_FragColor = vec4( vec3( 1.0, 0.86, 0.68 ) * core * uGain, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _toward = new THREE.Vector3();

class Swarm {
  readonly at: Float32Array;
  readonly run: Float32Array;
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  constructor(shape: THREE.BufferGeometry, readonly count: number, material: THREE.ShaderMaterial) {
    this.at = new Float32Array(count * 4);
    this.run = new Float32Array(count * 4);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = shape.index;
    geometry.setAttribute('position', shape.attributes.position);
    if (shape.attributes.normal) geometry.setAttribute('normal', shape.attributes.normal);
    geometry.setAttribute('aAt', new THREE.InstancedBufferAttribute(this.at, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aRun', new THREE.InstancedBufferAttribute(this.run, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }
  flush(used: number): void {
    const { geometry } = this.mesh;
    geometry.instanceCount = used;
    this.mesh.visible = used > 0;
    if (!used) return;
    geometry.attributes.aAt.needsUpdate = geometry.attributes.aRun.needsUpdate = true;
  }
}

export type CrashEvent = 'touch' | 'burst';

export class PlanetCrash {
  readonly group = new THREE.Group();
  /** Seconds since the bodies touched; negative while they still fall. */
  age = -1;
  readonly strainA: Strain = newStrain();
  readonly strainB: Strain = newStrain();
  private readonly speed = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly orbit = new THREE.Vector3();
  private readonly drops: Swarm;
  private readonly chunks: Swarm;
  private readonly clouds: Swarm;
  private readonly flash: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly uSun = { value: new THREE.Vector3(1, 0, 0) };
  private readonly uTone = { value: new THREE.Color('#5a4a40') };
  private readonly uTime = { value: 0 };
  private readonly rA: number;
  private readonly rB: number;
  /** Radius of what is left, the unit of length for everything in here. */
  private readonly unit: number;
  /** How hard they meet: 1 is a plain fall, above 2 nothing holds together. */
  violence = 1;
  private readonly cloudVel = new Float32Array(CLOUDS * 3);
  private readonly cloudLife = new Float32Array(CLOUDS);
  private shadow: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null = null;
  private made = 0;
  private broken = 0;
  private puffed = 0;
  private clock = 0;
  /** Share of a world the black hole has pulled off. */
  private lost = 0;

  /** The lighter of the two, which breaks up, and the heavier one it falls on. */
  readonly a: SpaceBody;
  readonly b: SpaceBody;
  /** Set when the body that was thrown is the heavier one: then it does the travelling. */
  private readonly heavyMoves: boolean;

  constructor(thrown: SpaceBody, target: SpaceBody, velocity: THREE.Vector3, private readonly onEvent: (what: CrashEvent, crash: PlanetCrash) => void, private readonly hole = false) {
    this.heavyMoves = !target.star && thrown.radius > target.radius;
    const a = (this.a = this.heavyMoves ? target : thrown), b = (this.b = this.heavyMoves ? thrown : target);
    this.rA = a.radius;
    this.rB = b.radius;
    this.unit = b.star ? b.radius : Math.cbrt(this.rA ** 3 + this.rB ** 3);
    // Speed of the light body as the heavy one sees it.
    this.speed.copy(velocity).multiplyScalar(this.heavyMoves ? -1 : 1);
    // A world that is still glowing from the last time stays so.
    for (const [body, mine] of [[a, this.strainA], [b, this.strainB]] as const) {
      if (body.strain && body.strain.melt > 0.5) Object.assign(mine, { front: body.strain.front, melt: 1, cool: body.strain.cool, churn: body.strain.churn, veil: body.strain.veil });
      if (!body.star) body.strain = mine;
    }
    const uniforms = { uSun: this.uSun, uTone: this.uTone, uTime: this.uTime };
    const solid = { ...PAINTED, depthTest: true, depthWrite: true, uniforms, vertexShader: DEBRIS_VERTEX, fragmentShader: DEBRIS_FRAGMENT };
    this.drops = new Swarm(new THREE.IcosahedronGeometry(1, 0), SPLASH, new THREE.ShaderMaterial(solid));
    this.chunks = new Swarm(new THREE.IcosahedronGeometry(1, 3), CHUNKS, new THREE.ShaderMaterial({ ...solid, defines: { CHUNK: '' } }));
    const card = new THREE.PlaneGeometry(2, 2);
    this.clouds = new Swarm(card, CLOUDS, new THREE.ShaderMaterial({ ...PAINTED, depthTest: true, uniforms, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: CLOUD_VERTEX, fragmentShader: CLOUD_FRAGMENT }));
    this.flash = new THREE.Mesh(card, new THREE.ShaderMaterial({ ...PAINTED, blending: THREE.AdditiveBlending, uniforms: { uGain: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: FLASH_FRAGMENT }));
    this.flash.frustumCulled = false;
    if (hole) {
      // The shadow is only painted, so something solid has to hide what passes behind it.
      this.shadow = new THREE.Mesh(new THREE.SphereGeometry(2.3, 40, 24), new THREE.MeshBasicMaterial({ colorWrite: false }));
      this.shadow.frustumCulled = false;
      this.group.add(this.shadow);
    }
    this.group.add(this.drops.mesh, this.chunks.mesh, this.clouds.mesh, this.flash);
  }

  update(dt: number, eye: THREE.Vector3, sun: THREE.Vector3, camera: THREE.Quaternion, order: number): void {
    const { a, b } = this;
    this.clock += dt;
    // Small steps keep the close passes honest when a frame runs long.
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / 0.02)));
    for (let i = 0; i < steps; i++) this.step(dt / steps);
    const pair = eye.distanceTo(b.position);
    this.strainA.pair = this.strainB.pair = pair;
    placeFar(this.group, b.position, eye, this.unit, sharedReach(pair, pair));
    this.uSun.value.subVectors(sun, b.position).normalize();
    this.uTime.value = this.clock % 3000;
    this.drops.flush(this.made);
    this.chunks.flush(this.broken);
    this.clouds.flush(this.puffed);
    if (this.shadow) this.shadow.renderOrder = order + 0.01;
    this.drops.mesh.renderOrder = this.chunks.mesh.renderOrder = order + 0.07;
    this.clouds.mesh.renderOrder = order + 0.08;
    this.flash.renderOrder = order + 0.09;
    const t = this.age;
    const gain = t < 0 || this.hole ? 0 : Math.min(1, t * 9) * (Math.exp(-t * 2.4) * 1.3 + Math.exp(-t * 0.3) * 0.14);
    this.flash.material.uniforms.uGain.value = gain;
    this.flash.visible = gain > 0.004;
    this.flash.quaternion.copy(camera);
    this.flash.scale.setScalar(9 * Math.max(0.35, Math.min(1.4, this.rA / this.unit + 0.3)));
    this.flash.position.copy(this.axis).multiplyScalar((this.rB / this.unit) * 0.8);
    a.mesh.visible &&= !a.gone;
    b.mesh.visible &&= !b.gone;
  }

  private step(dt: number): void {
    if (this.hole) this.unravel(dt);
    else if (this.age < 0) this.fall(dt); else this.crush(dt);
    if (this.made || this.puffed) this.fly(dt);
  }

  private fall(dt: number): void {
    const { a, b, strainA, strainB } = this, touch = this.rA + this.rB;
    _toward.subVectors(b.position, a.position);
    const d = _toward.length();
    _toward.divideScalar(d);
    this.speed.addScaledVector(_toward, ((GM * touch ** 3) / Math.max(d * d, touch * touch)) * dt);
    const pull = Math.min(0.8, (touch / d) ** 2);
    if (this.heavyMoves) {
      b.position.addScaledVector(this.speed, -dt * (1 - pull));
      a.position.addScaledVector(this.speed, dt * pull);
    } else a.position.addScaledVector(this.speed, dt);
    // Tides grow with the inverse cube of the distance, and the smaller body feels them more.
    // From far out it comes in at a pace worth watching, not over a week.
    const pace = Math.max((d - touch * 4) * 0.5, touch * 0.2), now = this.speed.dot(_toward);
    if (now < pace) this.speed.addScaledVector(_toward, pace - now);
    // The light one is soon dragged to meet the heavy one.
    const near = (touch / d) ** 3, share = this.rA ** 3 / (this.rA ** 3 + this.rB ** 3);
    strainA.toward.copy(_toward);
    strainB.toward.copy(_toward).negate();
    const hold = b.star ? 1.1 : 0.42;
    strainA.stretch = Math.min(b.star ? 0.8 : 0.4, near * hold * (1 - share * 0.75));
    strainB.stretch = b.star ? 0 : near * 0.42 * (0.12 + share * 0.75);
    strainA.veil = strainB.veil = 1 - smoothstep(near, 0.1, 0.6);
    // Rock starts to boil off the near side just before they meet.
    if (near > 0.45 && this.made < 260 && Math.random() < dt * 90) this.throwDrop(_c.copy(_toward).multiplyScalar(-1), 0.12, 0.75);
    if (d > touch * 0.97) return;
    this.age = 0;
    this.axis.copy(_toward).negate();
    this.violence = this.speed.length() / (touch * Math.sqrt(GM * 2));
    // The plane of the later ring comes from how far off centre they met.
    this.orbit.crossVectors(this.axis, this.speed);
    if (this.orbit.lengthSq() < (this.speed.length() * 0.05) ** 2) this.orbit.set(0.25, 1, 0.12).cross(this.axis).cross(this.axis).negate();
    this.orbit.normalize();
    strainA.hit.copy(_toward);
    strainB.hit.copy(this.axis);
    this.onEvent('touch', this);
  }

  /** Nothing hits a black hole. A world is drawn into a thread on the way in, wound round and swallowed. */
  private unravel(dt: number): void {
    const { a, b, strainA } = this;
    if (a.gone) return;
    _toward.subVectors(b.position, a.position).divideScalar(this.unit);
    const d = _toward.length();
    _toward.divideScalar(d);
    this.speed.addScaledVector(_toward, ((GM * HOLE) / (d * d)) * this.unit * dt);
    // Losing its outer layers slows it, so the circle closes into a spiral.
    this.speed.multiplyScalar(1 - dt * 0.07);
    a.position.addScaledVector(this.speed, dt);
    this.orbit.crossVectors(_toward, this.speed).normalize();
    const pull = 1 - smoothstep(d, 3.2, 8.5);
    strainA.toward.copy(_toward).addScaledVector(_c.copy(this.speed).normalize(), 0.7 * pull).normalize();
    strainA.stretch = pull * 1.5;
    strainA.hit.copy(_toward);
    strainA.front = pull * 4;
    strainA.melt = smoothstep(pull, 0.15, 0.7);
    strainA.cool = 0.35 * (1 - pull);
    strainA.churn += dt * 0.4;
    strainA.veil = Math.max(0, strainA.veil - pull * dt);
    const left = 1 - smoothstep(this.lost, 0, 1);
    a.radius = this.rA * Math.cbrt(Math.max(0.0001, left));
    this.lost += pull * dt * 0.1;
    // Matter streams off both ends: the near side runs ahead, the far side trails.
    const size = a.radius / this.unit, count = Math.min(SPLASH - this.made, Math.floor(pull * dt * 420 + Math.random()));
    for (let n = 0; n < count; n++) {
      const i = this.made++ * 4, end = Math.random() < 0.6 ? 1 : -1, { at, run } = this.drops;
      _b.randomDirection().multiplyScalar(size * 0.45).addScaledVector(strainA.toward, size * (1 + strainA.stretch * 0.8) * end);
      _c.copy(a.position).sub(b.position).divideScalar(this.unit).add(_b);
      at[i] = _c.x; at[i + 1] = _c.y; at[i + 2] = _c.z; at[i + 3] = 0.014 + 0.07 * Math.random() ** 4;
      _a.copy(this.speed).divideScalar(this.unit).multiplyScalar(1 + (Math.random() - 0.5) * 0.12).addScaledVector(_b, 0.12);
      run[i] = _a.x; run[i + 1] = _a.y; run[i + 2] = _a.z; run[i + 3] = 0.8 + Math.random() * 0.3;
    }
    if (this.age < 0 && pull > 0.05) { this.age = 0; this.onEvent('burst', this); }
    if (this.lost >= 1 || d < 1.6) { a.gone = true; this.onEvent('touch', this); }
  }

  private crush(dt: number): void {
    const { a, b, strainA, strainB } = this;
    const before = this.age, t = (this.age += dt);
    const ratio = this.rA / this.rB, touch = this.rA + this.rB;
    const sink = 1 - Math.exp(-t * 0.62 * Math.max(1, this.violence * 0.8));
    if (!a.gone) {
      // The falling body sinks in while the part still outside smears round along its old course.
      _a.copy(this.axis).multiplyScalar(touch * 0.97 * (1 - sink * 0.93));
      _b.copy(this.speed).addScaledVector(this.axis, -this.speed.dot(this.axis)).clampLength(0, touch * 0.3).multiplyScalar(sink * 1.4);
      a.position.copy(b.position).add(_a).add(_b);
      a.radius = this.rA * lerp(1, b.star ? 0.2 : 0.62, sink);
      strainA.dent = Math.min(0.5, t * 0.35) * (b.star ? 0 : 1);
      strainA.stretch = b.star ? 0.8 : lerp(strainA.stretch, -0.3, 1 - Math.exp(-dt * 0.8));
      strainA.front = t * 1.5;
      strainA.melt = Math.min(1, t * 1.6);
      strainA.shock = Math.exp(-t * 0.8);
      strainA.veil = Math.max(0, strainA.veil - dt * 0.7);
      if (sink > 0.94) { a.gone = true; this.onEvent('burst', this); }
    }
    strainA.churn += dt * 0.25;
    if (!b.star) {
      // A small body only melts the country round the crater; a big one melts the world.
      const limit = ratio < 0.35 ? 0.3 + ratio * 4.2 : 4;
      strainB.front = Math.max(strainB.front, limit * (1 - Math.exp((-t * 0.62) / Math.max(1, limit * 0.8))));
      strainB.melt = Math.max(strainB.melt, Math.min(1, t * 1.4));
      strainB.shock = Math.exp(-t * 0.42);
      strainB.dent = Math.min(0.55, ratio * 0.7) * Math.sin(Math.min(1, t / 1.6) * Math.PI * 0.5) * Math.exp(-Math.max(0, t - 1.6) * 0.55);
      // Then it rings like a drop: flat, long, flat again, a little less each time.
      strainB.toward.copy(this.axis);
      strainB.stretch = Math.min(0.32, ratio * 0.36) * Math.cos(t * 1.25 + 0.5) * Math.exp(-t * 0.14);
      if (ratio > 0.35) strainB.veil = Math.max(0, strainB.veil - dt * 0.35);
      strainB.churn += dt * 0.22 * (0.15 + Math.exp(-t * 0.06));
      strainB.cool = smoothstep(t, 3, 48) * 0.9;
      b.radius = lerp(this.rB, this.unit, smoothstep(t, 0.5, 5));
      if (this.violence > 1.9 && ratio > 0.3 && t > 2.4 && !b.gone) {
        for (let i = this.broken; i < CHUNKS; i++) this.throwChunk(true);
        for (let i = this.made; i < SPLASH; i++) this.throwDrop(_c.randomDirection(), 1, 1);
        for (let i = this.puffed; i < CLOUDS; i++) this.throwCloud(_c.randomDirection(), 0.8);
        b.gone = true;
        this.onEvent('burst', this);
      }
    }
    // The splash leaves from the ring where the surfaces close on each other, widest just after contact.
    const rate = Math.exp(-t * 0.75) * 2200 * clamp(ratio * 1.6, 0.25, 1), rim = Math.min(1.25, 0.25 + Math.sqrt(t) * 0.5) * Math.min(1, ratio + 0.3);
    if (t < 5) {
      const count = Math.floor(rate * t) - Math.floor(rate * before) > 0 ? Math.ceil(rate * dt) : 0;
      for (let i = 0; i < count && this.made < SPLASH; i++) this.throwDrop(this.onRim(rim), 1, 1);
      if (this.broken < CHUNKS * 0.7 && ratio > 0.12 && Math.random() < dt * 14) this.throwChunk(false);
      if (this.puffed < CLOUDS && Math.random() < dt * 60) this.throwCloud(this.onRim(rim * 0.8), 0.45);
    }
  }

  /** A direction from the centre of the target to somewhere on the closing rim. */
  private onRim(angle: number): THREE.Vector3 {
    _b.crossVectors(this.axis, this.orbit).normalize();
    const turn = Math.random() * Math.PI * 2, spread = angle * (0.8 + Math.random() * 0.4);
    _c.copy(this.orbit).multiplyScalar(Math.cos(turn)).addScaledVector(_b, Math.sin(turn));
    return _c.multiplyScalar(Math.sin(spread)).addScaledVector(this.axis, Math.cos(spread));
  }

  private launch(from: THREE.Vector3, at: Float32Array, run: Float32Array, i: number, force: number): void {
    const surface = this.b.gone ? 0.2 + Math.random() * 0.8 : this.rB / this.unit;
    const p = _b.copy(from).normalize();
    at[i * 4] = p.x * surface; at[i * 4 + 1] = p.y * surface; at[i * 4 + 2] = p.z * surface;
    // Outward and up like the crown of a splash, plus the sideways push the falling body brought along.
    const escape = Math.sqrt((2 * GM) / Math.max(0.4, surface)), pace = escape * (0.55 + Math.random() ** 2 * 0.75) * force * Math.min(1.5, this.violence);
    const lean = 0.35 + Math.random() * 0.5;
    const out = _a.copy(p).addScaledVector(this.axis, -p.dot(this.axis)).normalize().multiplyScalar(lean).addScaledVector(p, 1 - lean * 0.4).normalize();
    out.multiplyScalar(pace);
    p.crossVectors(this.orbit, from).normalize();
    out.addScaledVector(p, escape * (0.25 + Math.random() * 0.45) * Math.min(1, force));
    run[i * 4] = out.x; run[i * 4 + 1] = out.y; run[i * 4 + 2] = out.z;
  }

  private throwDrop(from: THREE.Vector3, force: number, heat: number): void {
    const i = this.made++;
    this.launch(from, this.drops.at, this.drops.run, i, force);
    this.drops.at[i * 4 + 3] = 0.005 + 0.024 * Math.random() ** 4;
    this.drops.run[i * 4 + 3] = heat * (0.75 + Math.random() * 0.4);
  }

  private throwChunk(all: boolean): void {
    const i = this.broken++;
    this.launch(all ? _c.randomDirection() : this.onRim(0.7), this.chunks.at, this.chunks.run, i, all ? 0.75 : 0.85);
    this.chunks.at[i * 4 + 3] = (all ? 0.06 : 0.025) + Math.random() ** 2 * (all ? 0.24 : 0.07);
    this.chunks.run[i * 4 + 3] = 1;
  }

  private throwCloud(from: THREE.Vector3, force: number): void {
    const i = this.puffed++, { at, run } = this.clouds;
    this.launch(from, at, run, i, force);
    this.cloudVel.set([run[i * 4], run[i * 4 + 1], run[i * 4 + 2]], i * 3);
    at[i * 4 + 3] = 0.12;
    run.set([1.1, 0, Math.random(), 0], i * 4);
    this.cloudLife[i] = 0;
  }

  private fly(dt: number): void {
    const core = this.hole ? HOLE : this.b.gone ? 0.02 : 1, floor = this.hole ? 1.7 : this.b.gone ? 0 : (this.b.radius / this.unit) * 0.985, settle = this.hole ? 1 : smoothstep(this.age, 8, 30);
    const ringed = settle > 0 && core === 1 && !this.b.star && this.rA > this.rB * 0.2;
    const { x: ox, y: oy, z: oz } = this.orbit;
    for (const [swarm, used, cooling] of [[this.drops, this.made, 0.075], [this.chunks, this.broken, 0.03]] as const) {
      const { at, run } = swarm, chill = Math.exp(-dt * cooling);
      for (let i = 0; i < used * 4; i += 4) {
        if (at[i + 3] <= 0 && !ringed) continue;
        const x = at[i], y = at[i + 1], z = at[i + 2], r2 = x * x + y * y + z * z, r = Math.sqrt(r2);
        const g = (-GM * core * dt) / Math.max(r2 * r, 0.05);
        let vx = run[i] + x * g, vy = run[i + 1] + y * g, vz = run[i + 2] + z * g;
        if (this.hole) {
          // Friction in the disc: hotter and lower with every turn.
          const drag = 1 - dt * 0.035;
          vx *= drag; vy *= drag; vz *= drag;
          run[i + 3] += dt * (r < 4 ? 0.12 : 0);
        } else if (settle > 0 && r < 5 && core === 1) {
          // Countless bumps between fragments flatten the cloud into a ring and round off the orbits.
          const up = vx * ox + vy * oy + vz * oz, off = x * ox + y * oy + z * oz, k = settle * dt * 0.35;
          vx -= ox * (up + off * 0.5) * k; vy -= oy * (up + off * 0.5) * k; vz -= oz * (up + off * 0.5) * k;
          const radial = ((vx * x + vy * y + vz * z) / r2) * k;
          vx -= x * radial; vy -= y * radial; vz -= z * radial;
        }
        run[i] = vx; run[i + 1] = vy; run[i + 2] = vz;
        at[i] = x + vx * dt; at[i + 1] = y + vy * dt; at[i + 2] = z + vz * dt;
        run[i + 3] *= chill;
        // Back into the melt, or gone for good.
        if ((r < floor && x * vx + y * vy + z * vz < 0) || r > 16) at[i + 3] = 0;
        // What fell short feeds the ring a grain at a time.
        if (at[i + 3] === 0 && ringed && swarm === this.drops) {
          const far = 1.5 + Math.random() * 0.75, turn = Math.random() * Math.PI * 2, lap = Math.sqrt(GM / far);
          _b.crossVectors(this.axis, this.orbit).normalize();
          _a.crossVectors(this.orbit, _b);
          _c.copy(_a).multiplyScalar(Math.cos(turn)).addScaledVector(_b, Math.sin(turn)).multiplyScalar(far).addScaledVector(this.orbit, (Math.random() - 0.5) * 0.05);
          at[i] = _c.x; at[i + 1] = _c.y; at[i + 2] = _c.z; at[i + 3] = 0.005 + 0.015 * Math.random() ** 3;
          _c.crossVectors(this.orbit, _c).setLength(lap);
          run[i] = _c.x; run[i + 1] = _c.y; run[i + 2] = _c.z; run[i + 3] *= 0.8;
        }
      }
    }
    const { at, run } = this.clouds;
    for (let i = 0; i < this.puffed; i++) {
      const life = (this.cloudLife[i] += dt), j = i * 4, k = i * 3, slow = Math.exp(-dt * 0.22);
      for (let c = 0; c < 3; c++) at[j + c] += (this.cloudVel[k + c] *= slow) * dt;
      at[j + 3] = Math.min(1.5, at[j + 3] + dt * 0.16 * Math.exp(-life * 0.12));
      // Beside a star the smoke stays lit and is soon blown away.
      run[j] = 1.1 * Math.exp(-life * (this.b.star ? 0.09 : 0.22));
      run[j + 1] = Math.min(1, life * 1.4) * 0.34 * Math.exp(-life * (this.b.star ? 0.4 : 0.055));
    }
  }

  dispose(): void {
this.group.removeFromParent();
    for (const swarm of [this.drops, this.chunks, this.clouds]) { swarm.mesh.geometry.dispose(); swarm.mesh.material.dispose(); }
    this.shadow?.geometry.dispose();
    this.shadow?.material.dispose();
    this.flash.geometry.dispose();
    this.flash.material.dispose();
  }
}

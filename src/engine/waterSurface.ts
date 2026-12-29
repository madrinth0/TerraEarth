import * as THREE from 'three';
import { CORE_FOG_GLSL } from './renderCore';

/** Cells per side, and metres per cell, of the patch of water that is really simulated. */
const N = 192;
const CELL = 1.25;
export const WAVE_SPAN = N * CELL;
const GRAVITY = 9.8;
/** Shallow-water depth behind the wave speed: c = sqrt(g * depth), about 9 m/s. */
const DEPTH = 8;
const STEP = 1 / 60;
const SPOUTS = 10;
/** Rings too fine for the grid, drawn in the shader; the array size is in WATER_FRAGMENT_SHADER too. */
const RINGS = 8;
const RING = 56, RISE = 10;

/** Shared by the open water and by the simulated patch laid into it. */
export const waveUniforms = {
  tfWave: { value: null as THREE.DataTexture | null },
  /** Centre x, z; span; 1 while anything is moving. */
  tfWaveWindow: { value: new THREE.Vector4(0, 0, WAVE_SPAN, 0) },
  /** x, z, age and wavelength of each fine ring; no wavelength, no ring. */
  tfRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4()) },
};

const SPOUT_VERTEX = /* glsl */ `
attribute vec4 iPlace; // x, y, z, seed
attribute vec4 iShape; // cavity radius, launch speed, age, 0 crown | 1 jet
uniform sampler2D tfNoise;
varying vec3 vWorldPos;
varying vec4 vSheet;
void main() {
  float around = position.x, s = position.y, age = iShape.z, jet = iShape.w;
  float n = texture2D( tfNoise, vec2( around * 2.0 + iPlace.w, iPlace.w * 1.7 ) ).r;
  float fingers = texture2D( tfNoise, vec2( around * 7.0 + iPlace.w * 3.1, 0.37 ) ).g;
  // Every ring of the sheet is water thrown at its own speed, falling freely since.
  float v = iShape.y * s * mix( 0.72 + 0.4 * n + 0.35 * ( fingers - 0.5 ) * s, 0.9 + 0.2 * n, jet );
  float y = v * age - 4.9 * age * age * ( 0.15 + 0.85 * s );
  float open = 1.0 - exp( -age * 5.0 );
  float r = mix( iShape.x * ( 0.45 + 0.55 * open ) + v * 0.42 * age, iShape.x * ( 0.26 * ( 1.0 - s * 0.72 ) + 0.5 * exp( -s * 9.0 ) ) * ( 0.7 + 0.6 * fingers ), jet );
  float a = around * 6.2831853;
  vec3 wp = iPlace.xyz + vec3( cos( a ) * r, max( y, -0.6 ), sin( a ) * r );
  vWorldPos = wp;
  float flight = iShape.y * 2.0 / 9.8;
  vSheet = vec4( around, s, clamp( age / flight, 0.0, 1.0 ), y / iShape.x );
  gl_Position = iShape.x > 0.0 ? projectionMatrix * viewMatrix * vec4( wp, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;

const SPOUT_FRAGMENT = /* glsl */ `
uniform sampler2D tfNoise;
uniform vec3 uSunDir, uHorizonColor, uSunColor;
uniform float uNightFactor;
varying vec3 vWorldPos;
varying vec4 vSheet;
${CORE_FOG_GLSL}
void main() {
  float streaks = texture2D( tfNoise, vec2( vSheet.x * 9.0, vSheet.y * 0.9 - vSheet.z * 1.4 ) ).r;
  float beads = texture2D( tfNoise, vec2( vSheet.x * 23.0, vSheet.y * 4.0 - vSheet.z * 2.0 ) ).g;
  // The sheet thins toward its lip and tears into beads as it comes down.
  float torn = -0.12 + vSheet.y * 0.42 + vSheet.z * 0.55;
  float a = smoothstep( torn, torn + 0.4, streaks * 0.45 + beads * 0.55 ) * ( 1.0 - smoothstep( 0.8, 1.0, vSheet.z ) ) * smoothstep( -0.02, 0.22, vSheet.w );
  if ( a < 0.02 ) discard;
  vec3 V = normalize( cameraPosition - vWorldPos );
  float through = pow( max( dot( -V, uSunDir ), 0.0 ), 4.0 );
  vec3 col = mix( uHorizonColor * 0.75 + 0.18, vec3( 0.85, 0.92, 0.95 ), 0.55 ) * mix( 0.08, 0.85, 1.0 - uNightFactor ) * ( 0.75 + 0.35 * beads );
  col += uSunColor * through * 0.8 * ( 1.0 - uNightFactor );
  gl_FragColor = vec4( tfApplyFog( col, vWorldPos ), a * 0.86 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Water that answers what is thrown into it.
 *
 * Around the last splash the surface is a height field obeying the wave equation: rings spread,
 * cross, bounce off banks and die away. Things dropped in open a cavity sized by the energy they
 * bring, and everything afloat rides `heightAt`.
 */
export class WaterSurface {
  readonly group = new THREE.Group();
  readonly height = new Float32Array(N * N);
  private readonly speed = new Float32Array(N * N);
  /** 1 where there is water, 0 on land: waves reflect from the difference. */
  private readonly open = new Float32Array(N * N).fill(1);
  private readonly keep = new Float32Array(N * N);
  private readonly texels = new Float32Array(N * N * 2);
  private readonly patch: THREE.Mesh;
  private readonly spouts: THREE.Mesh;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(SPOUTS * 4), 4);
  private readonly shape = new THREE.InstancedBufferAttribute(new Float32Array(SPOUTS * 4), 4);
  private nextSpout = 0;
  private nextRing = 0;
  private later: Array<{ at: number; run: () => void }> = [];
  private clock = 0;
  private owed = 0;
  private level = 0;
  private stir = 0;

  constructor(waterMaterial: THREE.ShaderMaterial, private readonly groundAt: (x: number, z: number) => number) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      // The rim swallows waves, as if the water went on.
      const rim = Math.min(i, j, N - 1 - i, N - 1 - j) / 18;
      this.keep[j * N + i] = Math.exp(-STEP * (0.22 + 9 * Math.pow(Math.max(0, 1 - rim), 2)));
    }
    const texture = new THREE.DataTexture(this.texels, N, N, THREE.RGFormat, THREE.FloatType);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    waveUniforms.tfWave.value = texture;

    const uniforms = waterMaterial.uniforms;
    const patchMaterial = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uPatch: { value: 1 } },
      vertexShader: waterMaterial.vertexShader,
      fragmentShader: waterMaterial.fragmentShader,
      transparent: true,
      depthWrite: false,
    });
    this.patch = new THREE.Mesh(new THREE.PlaneGeometry(WAVE_SPAN, WAVE_SPAN, 144, 144).rotateX(-Math.PI / 2), patchMaterial);
    this.patch.name = 'WaterWaves';
    this.patch.renderOrder = 1;
    this.patch.frustumCulled = false;

    const sheet = new THREE.PlaneGeometry(1, 1, RING, RISE).translate(0.5, 0.5, 0);
    const spout = new THREE.InstancedBufferGeometry();
    spout.index = sheet.index;
    spout.setAttribute('position', sheet.attributes.position);
    spout.setAttribute('iPlace', this.place.setUsage(THREE.DynamicDrawUsage));
    spout.setAttribute('iShape', this.shape.setUsage(THREE.DynamicDrawUsage));
    spout.instanceCount = SPOUTS;
    this.spouts = new THREE.Mesh(spout, new THREE.ShaderMaterial({ uniforms, vertexShader: SPOUT_VERTEX, fragmentShader: SPOUT_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.spouts.name = 'WaterSpouts';
    this.spouts.renderOrder = 2;
    this.spouts.frustumCulled = false;
    this.group.add(this.patch, this.spouts);
    this.patch.visible = this.spouts.visible = false;
  }

  get active(): boolean {
    return waveUniforms.tfWaveWindow.value.w > 0;
  }

  isWaterAt(x: number, z: number): boolean {
    return this.groundAt(x, z) < this.level - 0.4;
  }

  /** How far the surface stands above still water. */
  heightAt(x: number, z: number): number {
    const window = waveUniforms.tfWaveWindow.value;
    if (!window.w) return 0;
    const u = (x - window.x) / CELL + N / 2 - 0.5, v = (z - window.y) / CELL + N / 2 - 0.5;
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) return 0;
    const a = u - i, b = v - j, k = j * N + i, h = this.height;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + N] * (1 - a) + h[k + N + 1] * a) * b;
  }

  /** Pushes the surface down into a bowl with a raised rim; no water is made or lost. */
  disturb(x: number, z: number, radius: number, depth: number): void {
    if (!this.aim(x, z, depth * radius * radius)) return;
    if (radius < 9) waveUniforms.tfRings.value[this.nextRing++ % RINGS].set(x, z, 0, THREE.MathUtils.clamp(radius * 0.9, 0.55, 4));
    // Bowls smaller than the grid can carry are spread out, moving the same amount of water.
    const wide = Math.max(radius, CELL * 2.2), deep = depth * (radius / wide) * (radius / wide);
    const window = waveUniforms.tfWaveWindow.value;
    const ci = (x - window.x) / CELL + N / 2 - 0.5, cj = (z - window.y) / CELL + N / 2 - 0.5, reach = Math.ceil((wide * 2.6) / CELL);
    for (let j = Math.max(1, Math.floor(cj - reach)); j <= Math.min(N - 2, cj + reach); j++) {
      for (let i = Math.max(1, Math.floor(ci - reach)); i <= Math.min(N - 2, ci + reach); i++) {
        const k = j * N + i, q = (((i - ci) ** 2 + (j - cj) ** 2) * CELL * CELL) / (wide * wide);
        if (!this.open[k]) continue;
        this.height[k] = THREE.MathUtils.clamp(this.height[k] - deep * (1 - q) * Math.exp(-q), -DEPTH * 0.9, 14);
        this.texels[k * 2 + 1] = Math.min(1, this.texels[k * 2 + 1] + Math.min(1, deep * 0.6) * Math.exp(-q * 1.4));
      }
    }
    this.stir = Math.max(this.stir, deep);
  }

  /**
   * Something of `radius` metres hits the surface at `speed`, `density` times as heavy as water.
   * Returns the radius of the cavity it opens: r * (density * Froude number)^(1/4).
   */
  strike(x: number, z: number, radius: number, speed: number, density: number): number {
    const cavity = Math.min(22, radius * 1.05 * Math.pow((density * speed * speed) / (GRAVITY * Math.max(0.05, radius)), 0.25));
    const depth = Math.min(DEPTH * 0.85, cavity * 0.5);
    this.disturb(x, z, cavity, depth);
    if (cavity < 1.1) return cavity;
    const crown = Math.sqrt(2 * GRAVITY * cavity * 1.15);
    this.spout(x, z, cavity, crown, 0);
    if (cavity < 2.2) return cavity;
    // The cavity slams shut and throws a column out of its middle.
    const shut = 0.95 * Math.sqrt(cavity / GRAVITY), column = Math.sqrt(2 * GRAVITY * cavity * 2.1);
    this.later.push({ at: this.clock + shut, run: () => this.spout(x, z, cavity, column, 1) });
    // What went up comes down, round the rim first and then in the middle.
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + x, out = cavity * (1.3 + 0.9 * ((i * 0.618) % 1));
      this.later.push({ at: this.clock + ((2 * crown) / GRAVITY) * (0.7 + 0.35 * ((i * 0.38) % 1)), run: () => this.disturb(x + Math.cos(a) * out, z + Math.sin(a) * out, cavity * 0.16, cavity * 0.09) });
    }
    this.later.push({ at: this.clock + shut + (2 * column) / GRAVITY, run: () => this.disturb(x, z, cavity * 0.42, depth * 0.45) });
    return cavity;
  }

  private spout(x: number, z: number, radius: number, speed: number, jet: 0 | 1): void {
    const at = this.nextSpout++ % SPOUTS;
    this.place.setXYZW(at, x, this.level, z, (x * 0.37 + z * 0.73 + at * 0.19) % 1);
    this.shape.setXYZW(at, radius, speed, 0, jet);
    this.place.needsUpdate = this.shape.needsUpdate = true;
    this.spouts.visible = true;
  }

  /** Makes sure the window covers this spot; false when something bigger is still going on elsewhere. */
  private aim(x: number, z: number, size: number): boolean {
    const window = waveUniforms.tfWaveWindow.value;
    if (window.w && Math.max(Math.abs(x - window.x), Math.abs(z - window.y)) < WAVE_SPAN * 0.4) return true;
    if (window.w && size < 12 && this.stir > 0.15) return false;
    window.set(Math.round(x / CELL) * CELL, Math.round(z / CELL) * CELL, WAVE_SPAN, 1);
    this.height.fill(0);
    this.speed.fill(0);
    this.texels.fill(0);
    this.stir = 0;
    for (const ring of waveUniforms.tfRings.value) ring.w = 0;
    // shortcut: banks are sampled every 7.5 m; refine if narrow canals are ever added.
    const coarse = N / 6 + 1, bank = new Float32Array(coarse * coarse);
    for (let j = 0; j < coarse; j++) for (let i = 0; i < coarse; i++) bank[j * coarse + i] = this.groundAt(window.x + (i * 6 - N / 2) * CELL, window.y + (j * 6 - N / 2) * CELL);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = i / 6, v = j / 6, a = u % 1, b = v % 1, k = Math.floor(v) * coarse + Math.floor(u);
      const ground = (bank[k] * (1 - a) + bank[k + 1] * a) * (1 - b) + (bank[k + coarse] * (1 - a) + bank[k + coarse + 1] * a) * b;
      this.open[j * N + i] = ground < this.level - 0.2 ? 1 : 0;
    }
    return true;
  }

  /** One fixed step of h_tt = c^2 * laplacian(h), damped. Returns the liveliest cell. */
  step(): number {
    const { height: h, speed, open, keep, texels } = this;
    const k2 = (GRAVITY * DEPTH * STEP) / (CELL * CELL), fade = Math.exp(-STEP / 5);
    let most = 0;
    for (let j = 1; j < N - 1; j++) {
      for (let k = j * N + 1, end = k + N - 2; k < end; k++) {
        if (!open[k]) continue;
        const c = h[k];
        const pull = (h[k - 1] - c) * open[k - 1] + (h[k + 1] - c) * open[k + 1] + (h[k - N] - c) * open[k - N] + (h[k + N] - c) * open[k + N];
        speed[k] = (speed[k] + pull * k2) * keep[k];
      }
    }
    for (let k = N; k < N * (N - 1); k++) {
      if (!open[k]) continue;
      const v = speed[k];
      h[k] += v * STEP;
      const lively = v < 0 ? -v : v;
      if (lively > most) most = lively;
      texels[k * 2] = h[k];
      // Fast-moving water breaks and whitens, and the froth lingers.
      const froth = lively > 0.9 ? Math.min(1, (lively - 0.9) * 0.3) : 0, was = texels[k * 2 + 1] * fade;
      texels[k * 2 + 1] = froth > was ? froth : was;
    }
    return most;
  }

  /** Call before anything is thrown in this frame. */
  setLevel(level: number): void {
    if (Math.abs(level - this.level) > 0.01) this.settle();
    this.level = level;
  }

  settle(): void {
    waveUniforms.tfWaveWindow.value.w = 0;
    this.patch.visible = this.spouts.visible = false;
    this.later.length = 0;
    this.shape.array.fill(0);
    this.shape.needsUpdate = true;
  }

  update(dt: number, shown: boolean): void {
    this.clock += dt;
    if (this.later.length) {
      const due = this.later.filter((event) => event.at <= this.clock);
      if (due.length) {
        this.later = this.later.filter((event) => event.at > this.clock);
        for (const event of due) event.run();
      }
    }
    if (this.spouts.visible) {
      let left = false;
      for (let i = 0; i < SPOUTS; i++) {
        if (this.shape.getX(i) <= 0) continue;
        const age = this.shape.getZ(i) + dt;
        this.shape.setZ(i, age);
        if (age > (this.shape.getY(i) * 2) / GRAVITY) this.shape.setX(i, 0);
        else left = true;
      }
      this.shape.needsUpdate = true;
      this.spouts.visible = left && shown;
    }
    if (this.active) {
      this.owed = Math.min(this.owed + dt, STEP * 3);
      let stepped = false;
      while (this.owed >= STEP) {
        this.stir = this.step();
        this.owed -= STEP;
        stepped = true;
      }
      if (stepped) waveUniforms.tfWave.value!.needsUpdate = true;
      let ringing = false;
      for (const ring of waveUniforms.tfRings.value) {
        if (!ring.w) continue;
        ring.z += dt;
        if (ring.z > 5 + ring.w * 3) ring.w = 0;
        else ringing = true;
      }
      if (this.stir < 0.012 && !ringing && !this.later.length) waveUniforms.tfWaveWindow.value.w = 0;
    }
    const window = waveUniforms.tfWaveWindow.value;
    this.patch.visible = this.active && shown;
    this.patch.position.set(window.x, this.level, window.y);
  }

  dispose(): void {
    waveUniforms.tfWave.value?.dispose();
    for (const mesh of [this.patch, this.spouts]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}

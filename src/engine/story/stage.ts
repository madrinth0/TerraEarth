import * as THREE from 'three';

/** What the story puts into the world besides its people: a guiding light, marks, sparks and lanterns. */

const FOG_FREE = { fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

/** A shaft of light over the next goal, with a small sign that turns to the player. */
export class Beacon {
  readonly group = new THREE.Group();
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private readonly sign: THREE.Sprite;
  private readonly shaft: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private shown = '';

  constructor() {
    this.canvas.width = 1024; this.canvas.height = 384;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, fog: false, transparent: true, depthTest: false, depthWrite: false }));
    this.sign.renderOrder = 20;
    this.sign.center.set(0.5, 0.1);
    const tube = new THREE.CylinderGeometry(0.55, 0.55, 60, 16, 1, true).translate(0, 30, 0), fade = new Float32Array(tube.attributes.position.count * 3);
    for (let i = 0; i < fade.length / 3; i++) fade.fill(tube.attributes.position.getY(i) > 1 ? 0 : 1, i * 3, i * 3 + 3);
    tube.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    this.shaft = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ ...FOG_FREE, color: '#ffd9a0', opacity: 0.34, side: THREE.DoubleSide, vertexColors: true }));
    this.group.add(this.shaft, this.sign);
    this.group.visible = false;
  }

  /** `lift` is the height of the sign; without a shaft it only labels something that can already be seen. */
  show(text: string, x: number, y: number, z: number, eye: THREE.Vector3, shaft: boolean, lift = 2.5): void {
    this.group.visible = true;
    this.shaft.visible = shaft;
    this.group.position.set(x, y, z);
    this.sign.position.y = lift;
    // The same size to the eye from anywhere, and never in the face.
    const size = Math.max(1.6, Math.hypot(eye.x - x, eye.y - y - lift, eye.z - z) * 0.36);
    this.sign.scale.set(size, size * 0.375, 1);
    if (text === this.shown) return;
    this.shown = text;
    const ctx = this.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 1024, 384);
    const parts = text.split('\n');
    let letter = 88, lines: Array<[text: string, part: number]> = [];
    // Long goals break in two; only what is still too much for the plate gets smaller letters.
    for (; letter > 48; letter -= 8) {
      ctx.font = `600 ${letter}px system-ui, sans-serif`;
      lines = parts.flatMap((part, i) => {
        const words = part.split(' '), out: Array<[string, number]> = [];
        for (const word of words) { const last = out[out.length - 1]; if (last && ctx.measureText(`${last[0]} ${word}`).width <= 950) last[0] += ` ${word}`; else out.push([word, i]); }
        return out;
      });
      if (lines.length * letter * 1.15 <= 340 && lines.length <= parts.length + 1) break;
    }
    const step = letter * 1.15, high = lines.length * step + 34, wide = Math.min(1016, Math.max(...lines.map(([l]) => ctx.measureText(l).width)) + 60);
    ctx.fillStyle = 'rgba(10,10,18,0.72)';
    ctx.beginPath(); ctx.roundRect(512 - wide / 2, 382 - high, wide, high, 28); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach(([l, part], i) => { ctx.fillStyle = part ? '#c9d2e6' : '#ffe9c8'; ctx.fillText(l, 512, 382 - high + 17 + step * (i + 0.53), 970); });
    this.texture.needsUpdate = true;
  }
  hide(): void { this.group.visible = false; }
  dispose(): void { this.texture.dispose(); this.sign.material.dispose(); this.shaft.geometry.dispose(); this.shaft.material.dispose(); }
}

/** Any number of glowing things in one draw call. */
export class Glows {
  readonly mesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  constructor(shape: THREE.BufferGeometry, private readonly most: number) {
    this.mesh = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({ fog: false }), most);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, this.color.set('#ffffff'));
    this.clear();
  }
  clear(): void { this.mesh.count = 0; this.mesh.visible = false; }
  put(x: number, y: number, z: number, size: number, color: string, power = 1, turn = 0): void {
    if (this.mesh.count >= this.most) return;
    const i = this.mesh.count++;
    this.dummy.position.set(x, y, z); this.dummy.rotation.y = turn; this.dummy.scale.setScalar(size); this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.setColorAt(i, this.color.set(color).multiplyScalar(power));
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; left: number; mine: boolean }
/** Sparks thrown by the player and coals thrown back. */
export class Sparks {
  readonly glows = new Glows(new THREE.IcosahedronGeometry(1, 1), 64);
  readonly live: Spark[] = [];
  throwAt(from: THREE.Vector3, x: number, y: number, z: number, speed: number, mine: boolean): void {
    if (this.live.length >= 64) return;
    const dx = x - from.x, dy = y - from.y, dz = z - from.z, d = Math.hypot(dx, dy, dz) || 1;
    this.live.push({ x: from.x, y: from.y, z: from.z, vx: (dx / d) * speed, vy: (dy / d) * speed, vz: (dz / d) * speed, left: mine ? 1.6 : 5, mine });
  }
  /** `meets` says whether a spark has struck something. */
  update(dt: number, meets: (s: Spark) => boolean): void {
    if (!this.live.length) { if (this.glows.mesh.visible) this.glows.clear(); return; }
    this.glows.clear();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i];
      let struck = false;
      // Fast ones go in short steps, so that they cannot pass through anybody between two frames.
      const steps = Math.max(1, Math.ceil((Math.hypot(s.vx, s.vy, s.vz) * dt) / 0.8));
      for (let k = 0; k < steps && !struck; k++) { s.x += (s.vx * dt) / steps; s.y += (s.vy * dt) / steps; s.z += (s.vz * dt) / steps; struck = meets(s); }
      s.left -= dt;
      if (struck || s.left <= 0) { this.live[i] = this.live[this.live.length - 1]; this.live.pop(); continue; }
      this.glows.put(s.x, s.y, s.z, s.mine ? 0.1 : 0.22, s.mine ? '#ffe2a8' : '#ff5a24', 3);
    }
  }
  clear(): void { this.live.length = 0; this.glows.clear(); }
}

/** Three rockets for something well done. */
export class Cheer {
  readonly glows = new Glows(new THREE.OctahedronGeometry(1, 0), 72);
  private readonly bits: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; color: string }> = [];
  go(x: number, y: number, z: number, colors: readonly string[]): void {
    this.bits.length = 0;
    for (let i = 0; i < 72; i++) {
      const rocket = i % 3, k = Math.floor(i / 3), up = 1 - (2 * (k + 0.5)) / 24, r = Math.sqrt(1 - up * up), a = k * 2.4;
      this.bits.push({ x: x + (rocket - 1) * 3.4, y: y + 3.6 + rocket * 0.9, z, vx: Math.cos(a) * r * 5.5, vy: up * 5.5, vz: Math.sin(a) * r * 5.5, t: -rocket * 0.4, color: colors[i % colors.length] });
    }
  }
  update(dt: number): void {
    if (!this.bits.length) return;
    this.glows.clear();
    let live = false;
    for (const b of this.bits) {
      if ((b.t += dt) > 1.7) continue;
      live = true;
      if (b.t < 0) continue;
      const slow = Math.exp(-dt * 1.6);
      b.vx *= slow; b.vy = b.vy * slow - 3 * dt; b.vz *= slow;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      this.glows.put(b.x, b.y, b.z, 0.13 * (1 - b.t / 1.7), b.color, 3, b.t * 6);
    }
    if (!live) this.bits.length = 0;
  }
  dispose(): void { this.glows.dispose(); }
}

const LANTERNS = 180;
/** Those who have been put out: each rises as a paper lantern and hangs over the place until it is called back. */
export class Lanterns {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms = { uRise: { value: 0 }, uTime: { value: 0 } };
  private target = 0;
  constructor() {
    const shape = new THREE.CylinderGeometry(0.26, 0.17, 0.62, 7, 1, true);
    const seed = new THREE.InstancedBufferAttribute(new Float32Array(LANTERNS), 1);
    for (let i = 0; i < LANTERNS; i++) seed.setX(i, (i * 0.618034) % 1);
    shape.setAttribute('aSeed', seed);
    this.mesh = new THREE.InstancedMesh(shape, new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `attribute float aSeed; uniform float uRise, uTime; varying float vGlow;
        void main() {
          float rise = smoothstep( aSeed * 0.45, 0.55 + aSeed * 0.45, uRise ), size = smoothstep( 0.0, 0.06, rise );
          vec4 at = instanceMatrix * vec4( position * size, 1.0 );
          at.y += rise * ( 14.0 + aSeed * 46.0 ) + sin( uTime * 0.6 + aSeed * 40.0 ) * 0.7 * rise;
          at.x += sin( uTime * 0.21 + aSeed * 90.0 ) * 5.0 * rise; at.z += cos( uTime * 0.17 + aSeed * 70.0 ) * 5.0 * rise;
          vGlow = ( 1.0 - uv.y * 0.65 ) * ( 0.8 + 0.2 * sin( uTime * 5.0 + aSeed * 60.0 ) );
          gl_Position = projectionMatrix * viewMatrix * at;
        }`,
      fragmentShader: `varying float vGlow; void main() { gl_FragColor = vec4( vec3( 1.0, 0.62, 0.28 ) * vGlow * 2.2, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }), LANTERNS);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  get up(): boolean { return this.target > 0; }
  /** Starts one from each spot given, and more round about if there are few. */
  rise(spots: readonly number[], x: number, z: number, ground: (x: number, z: number) => number, thirds: number): void {
    const at = new THREE.Matrix4(), n = (LANTERNS / 3) * thirds;
    // Those already up stay where they are.
    for (let i = this.target ? this.mesh.count : 0; i < n; i++) {
      const known = i < spots.length / 2, a = i * 2.4, r = 14 + ((i * 0.618034) % 1) * 90;
      const lx = known ? spots[i * 2] : x + Math.sin(a) * r, lz = known ? spots[i * 2 + 1] : z + Math.cos(a) * r;
      this.mesh.setMatrixAt(i, at.makeTranslation(lx, ground(lx, lz) + 1, lz));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = true;
    if (!this.target) this.uniforms.uRise.value = 0;
    this.target = 1;
  }
  fall(): void { this.target = 0; }
  /** Drops them at once, for when the place itself is left behind. */
  clear(): void { this.target = this.uniforms.uRise.value = 0; this.mesh.visible = false; }
  update(elapsed: number, dt: number): void {
    if (!this.mesh.visible) return;
    this.uniforms.uTime.value = elapsed % 1000;
    const rise = this.uniforms.uRise, step = dt / 5;
    rise.value = this.target > rise.value ? Math.min(this.target, rise.value + step) : Math.max(this.target, rise.value - step);
    if (rise.value <= 0 && !this.target) this.mesh.visible = false;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

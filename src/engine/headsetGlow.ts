import * as THREE from 'three';
import { coreUniforms } from './renderCore';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
/** Both eyes share one image side by side; light must not leak from one into the other. */
const EYE = /* glsl */ `
uniform float uEyes; uniform vec2 uTexel;
vec2 inEye( vec2 uv ) { float eye = floor( vUv.x * uEyes ); return vec2( clamp( uv.x, eye / uEyes + uTexel.x, ( eye + 1.0 ) / uEyes - uTexel.x ), uv.y ); }`;
const LEVELS = 5;
const SHRINK = 8;

/**
 * Bloom for the headset. The eye buffer holds finished, display-ready colour, and drawing over it a second
 * time is what a tiled GPU does worst. So opaque surfaces note how far beyond white they are in the alpha
 * channel, which the display ignores; after each frame that is gathered into a small image and blurred, and
 * the next frame adds it as its last, screen-filling draw, turned to follow the head.
 */
export class HeadsetGlow {
  private readonly scene = new THREE.Scene();
  private readonly lens = new THREE.Camera();
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly gather: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly overlay: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly facing = new THREE.Quaternion();
  private readonly turned = new THREE.Quaternion();
  private readonly turn = new THREE.Matrix4();
  private checked = false;
  private broken = false;
  private fresh = false;
  strength = 1;
  /** The quality governor switches it off when frames run late. */
  allowed = true;

  constructor() {
    for (let i = 0; i < LEVELS; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const pass = (fragmentShader: string, extra: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: `varying vec2 vUv; uniform sampler2D tMap; ${EYE}\n${fragmentShader}`,
      uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uEyes: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
    });
    this.gather = pass(/* glsl */ `
      void main() {
        vec3 sum = vec3( 0.0 );
        for ( int y = 0; y < 4; y++ ) for ( int x = 0; x < 4; x++ ) {
          vec4 c = texture2D( tMap, inEye( vUv + ( vec2( x, y ) * 2.0 - 3.0 ) * uTexel ) );
          float top = max( c.r, max( c.g, c.b ) ), low = min( c.r, min( c.g, c.b ) );
          // Leaves write their coverage to alpha, which never averages below 0.75: only less than 0.7 is light.
          float past = max( 0.0, 1.0 - c.a / 0.7 );
          // Flames, beams and glows blend over the picture and cannot use alpha: vivid and near full scale gives them away.
          float vivid = smoothstep( 0.84, 1.0, top ) * smoothstep( 0.25, 0.75, ( top - low ) / max( top, 0.01 ) );
          sum += c.rgb * c.rgb * ( past * 8.0 + vivid * 1.1 );
        }
        gl_FragColor = vec4( sum / 16.0, 1.0 );
      }`);
    this.down = pass(/* glsl */ `
      vec3 s( vec2 o ) { return texture2D( tMap, inEye( vUv + o * uTexel ) ).rgb; }
      void main() {
        gl_FragColor = vec4( s( vec2( 0.0 ) ) * 0.25
          + ( s( vec2( -1.0, -1.0 ) ) + s( vec2( 1.0, -1.0 ) ) + s( vec2( -1.0, 1.0 ) ) + s( vec2( 1.0, 1.0 ) ) ) * 0.125
          + ( s( vec2( -2.0, 0.0 ) ) + s( vec2( 2.0, 0.0 ) ) + s( vec2( 0.0, -2.0 ) ) + s( vec2( 0.0, 2.0 ) ) ) * 0.0625, 1.0 );
      }`);
    this.up = pass(/* glsl */ `
      void main() {
        vec3 c = vec3( 0.0 );
        for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) c += texture2D( tMap, inEye( vUv + vec2( x, y ) * uTexel ) ).rgb * ( ( x == 0 ? 2.0 : 1.0 ) * ( y == 0 ? 2.0 : 1.0 ) );
        gl_FragColor = vec4( c / 16.0 * 0.85, 1.0 );
      }`, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2) as THREE.BufferGeometry, this.gather as THREE.Material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.overlay = new THREE.Mesh(this.quad.geometry, new THREE.ShaderMaterial({
      uniforms: { tMap: { value: this.mips[0].texture }, uTurn: { value: this.turn }, uSize: { value: new THREE.Vector2(1, 1) }, uEyes: { value: 1 }, uStrength: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec3 vWas; uniform mat4 uTurn;
        void main() {
          // Where this corner of the view was looking when the light was gathered.
          vec3 ray = vec3( ( position.x + projectionMatrix[ 2 ].x ) / projectionMatrix[ 0 ].x, ( position.y + projectionMatrix[ 2 ].y ) / projectionMatrix[ 1 ].y, -1.0 );
          vWas = ( projectionMatrix * vec4( mat3( uTurn ) * ray, 0.0 ) ).xyw;
          gl_Position = vec4( position.xy, 0.0, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWas; uniform sampler2D tMap; uniform vec2 uSize; uniform float uEyes, uStrength;
        void main() {
          vec2 uv = clamp( vWas.xy / max( vWas.z, 0.01 ) * 0.5 + 0.5, 0.004, 0.996 );
          float eye = floor( gl_FragCoord.x / uSize.x * uEyes );
          vec3 c = texture2D( tMap, vec2( ( eye + uv.x ) / uEyes, uv.y ) ).rgb * uStrength;
          // The same filmic curve as the scene, so faint light stays out of the shadows.
          c = 0.18 * pow( c / 0.18 + 1e-5, vec3( 1.08 ) );
          c = c * ( 2.51 * c + 0.03 ) / ( c * ( 2.43 * c + 0.59 ) + 0.14 );
          gl_FragColor = vec4( sqrt( clamp( c, 0.0, 1.0 ) ), 1.0 );
        }`,
      // Screened over the finished picture, which cannot get brighter than white.
      blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }));
    this.overlay.name = 'HeadsetGlow';
    this.overlay.frustumCulled = false;
    this.overlay.renderOrder = 900;
  }

  /** The eye buffer can only be read back when the headset hands out textures for it. */
  private readable(renderer: THREE.WebGLRenderer): boolean {
    return !this.broken && this.allowed && Boolean(renderer.xr.getSession()?.renderState.layers?.length);
  }

  /** Whether light sources get their halo from here this frame. */
  active(renderer: THREE.WebGLRenderer): boolean {
    return renderer.xr.isPresenting && this.readable(renderer);
  }

  /** Draws the scene with last frame's glow, then gathers the light for the next one. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const target = renderer.getRenderTarget();
    if (!target || !this.active(renderer)) {
      this.fresh = false;
      renderer.render(scene, camera);
      return;
    }
    this.draw(renderer, scene, camera, target, renderer.xr.getCamera().cameras.length || 1);
  }

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget, eyes: number): void {
    const view = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    if (renderer.xr.isPresenting) renderer.xr.updateCamera(camera as THREE.PerspectiveCamera);
    view.getWorldQuaternion(this.turned);
    const { uniforms } = this.overlay.material;
    uniforms.uSize.value.set(target.width, target.height);
    uniforms.uEyes.value = eyes;
    uniforms.uStrength.value = this.strength;
    this.turn.makeRotationFromQuaternion(this.facing.invert().multiply(this.turned));
    this.facing.copy(this.turned);
    if (this.fresh) scene.add(this.overlay);
    coreUniforms.tfShadowTint.value.w = 1;
    renderer.render(scene, camera);
    coreUniforms.tfShadowTint.value.w = 0;
    scene.remove(this.overlay);

    const { calls, triangles } = renderer.info.render, xr = renderer.xr.enabled, shadows = renderer.shadowMap.autoUpdate, clear = renderer.autoClear;
    renderer.xr.enabled = renderer.shadowMap.autoUpdate = renderer.autoClear = false;
    const w = Math.ceil(target.width / SHRINK), h = Math.ceil(target.height / SHRINK);
    if (this.mips[0].width !== w || this.mips[0].height !== h) this.mips.forEach((mip, i) => mip.setSize(Math.max(2, w >> i), Math.max(2, h >> i)));
    this.pass(renderer, this.gather, target, this.mips[0], eyes);
    for (let i = 1; i < LEVELS; i++) this.pass(renderer, this.down, this.mips[i - 1], this.mips[i], eyes);
    for (let i = LEVELS - 1; i > 0; i--) this.pass(renderer, this.up, this.mips[i], this.mips[i - 1], eyes);
    renderer.setRenderTarget(target);
    renderer.xr.enabled = xr;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.autoClear = clear;
    renderer.info.render.calls = calls;
    renderer.info.render.triangles = triangles;
    this.fresh = true;
    if (!this.checked) {
      // Asked once, as it stalls: a headset that refuses the read-back goes on without.
      this.checked = true;
      this.broken = renderer.getContext().getError() !== 0;
    }
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, eyes: number): void {
    material.uniforms.tMap.value = from.texture;
    material.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
    material.uniforms.uEyes.value = eyes;
    this.quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.scene, this.lens);
  }

  dispose(): void {
    this.mips.forEach((mip) => mip.dispose());
    for (const material of [this.gather, this.down, this.up, this.overlay.material]) material.dispose();
    this.quad.geometry.dispose();
  }
}

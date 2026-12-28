import * as THREE from 'three';
import { coreUniforms } from './renderCore';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

/**
 * Flat-screen HDR pipeline: multisampled half-float scene, energy-preserving mip bloom, then one
 * composite that tone maps and grades. Headset frames skip it; there the same grading runs in
 * the forward pass and light sources carry their own halos.
 */
export class PostPipeline {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly hdr: THREE.WebGLRenderTarget;
  private readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly composite: THREE.ShaderMaterial;
  private readonly size = new THREE.Vector2();
  enabled = true;
  bloom = 0.6;

  constructor(samples: number, private readonly levels = 5) {
    this.hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    for (let i = 0; i < levels; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    this.down = pass(
      `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst;
      vec3 s( vec2 o ) { vec3 c = min( texture2D( tMap, vUv + o * uTexel ).rgb, vec3( 40.0 ) );
        if ( uFirst > 0.5 ) { float l = max( c.r, max( c.g, c.b ) ); c *= smoothstep( 0.9, 2.2, l ) / ( 1.0 + l * 0.08 ); } return c; }
      void main() {
        vec3 c = s( vec2( 0.0 ) ) * 0.25;
        c += ( s( vec2( -1.0, -1.0 ) ) + s( vec2( 1.0, -1.0 ) ) + s( vec2( -1.0, 1.0 ) ) + s( vec2( 1.0, 1.0 ) ) ) * 0.125;
        c += ( s( vec2( -2.0, 0.0 ) ) + s( vec2( 2.0, 0.0 ) ) + s( vec2( 0.0, -2.0 ) ) + s( vec2( 0.0, 2.0 ) ) ) * 0.0625;
        gl_FragColor = vec4( c, 1.0 ); }`,
      { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }
    );
    this.up = pass(
      `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
      void main() {
        vec3 c = vec3( 0.0 );
        for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) c += texture2D( tMap, vUv + vec2( x, y ) * uTexel ).rgb * ( ( x == 0 ? 2.0 : 1.0 ) * ( y == 0 ? 2.0 : 1.0 ) );
        gl_FragColor = vec4( c / 16.0 * 0.85, 1.0 ); }`,
      { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } },
      { blending: THREE.AdditiveBlending, transparent: true }
    );
    this.composite = pass(
      `varying vec2 vUv; uniform sampler2D tMap; uniform sampler2D tBloom; uniform float uBloom; uniform float uTime;
      void main() {
        vec3 c = texture2D( tMap, vUv ).rgb + texture2D( tBloom, vUv ).rgb * uBloom;
        vec2 v = vUv - 0.5;
        c *= 1.0 - dot( v, v ) * 0.42;
        gl_FragColor = vec4( c, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Break up 8-bit banding in skies and fog.
        gl_FragColor.rgb += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) + uTime ) * 43758.5453 ) - 0.5 ) / 255.0;
      }`,
      { tMap: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uTime: { value: 0 }, ...coreUniforms },
      { toneMapped: true }
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2) as THREE.BufferGeometry, this.composite as THREE.Material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }

  /** Warm up shaders for the target the scene is really drawn to; output encoding is part of the program. */
  compile(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    renderer.setRenderTarget(this.enabled ? this.hdr : null);
    renderer.compile(scene, camera);
    renderer.setRenderTarget(null);
  }

  /** Compiles an object's shaders in the background, against the lights of the scene it is about to join. */
  compileAsync(renderer: THREE.WebGLRenderer, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<unknown> {
    const target = renderer.getRenderTarget();
    if (this.enabled && !renderer.xr.isPresenting) renderer.setRenderTarget(this.hdr);
    const ready = renderer.compileAsync(object, camera, scene);
    renderer.setRenderTarget(target);
    return ready;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.enabled || renderer.xr.isPresenting) {
      renderer.render(scene, camera);
      return;
    }
    renderer.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    if (this.hdr.width !== w || this.hdr.height !== h) {
      this.hdr.setSize(w, h);
      this.mips.forEach((mip, i) => mip.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    }
    renderer.setRenderTarget(this.hdr);
    renderer.clear();
    renderer.render(scene, camera);
    const { calls, triangles } = renderer.info.render;
    const autoClear = renderer.autoClear;
    const autoShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = false;
    let source: THREE.WebGLRenderTarget = this.hdr;
    this.mips.forEach((mip, i) => {
      this.down.uniforms.tMap.value = source.texture;
      this.down.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(renderer, this.down, mip);
      source = mip;
    });
    for (let i = this.levels - 1; i > 0; i--) {
      this.up.uniforms.tMap.value = this.mips[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.pass(renderer, this.up, this.mips[i - 1]);
    }
    this.composite.uniforms.tMap.value = this.hdr.texture;
    this.composite.uniforms.tBloom.value = this.mips[0].texture;
    this.composite.uniforms.uBloom.value = this.bloom * 0.35;
    this.composite.uniforms.uTime.value = performance.now() % 1000;
    this.pass(renderer, this.composite, null);
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = autoShadow;
    // Report the scene's own cost, not the blits.
    renderer.info.render.calls = calls;
    renderer.info.render.triangles = triangles;
  }

  dispose(): void {
    this.hdr.dispose();
    this.mips.forEach((mip) => mip.dispose());
    this.down.dispose();
    this.up.dispose();
    this.composite.dispose();
    this.quad.geometry.dispose();
  }
}

import * as THREE from 'three';
import { craterTile } from './craterTile';
import { DESTINATIONS } from '../data/destinations';
import earthDay from '../assets/earth-day.webp?url';
import earthData from '../assets/earth-data.webp?url';

/**
 * Planets, moons, stars and their air.
 *
 * Every body is drawn as if the camera stood at the centre of the scene: anything further than
 * `SHOWN_AT` is moved in along its own line of sight and shrunk by the same factor. The picture is
 * identical, and real distances of any size fit in front of the far plane. Bodies are convex and
 * painted back to front, so none of them needs the depth buffer.
 */
const SHOWN_AT = 60_000;
/** Bodies never shrink below this angular radius, so a far planet is still a bright dot. */
const MIN_ANGLE = 0.0011;

export type BodyLook = 'rock' | 'gas' | 'ice' | 'desert' | 'earth' | 'sulphur' | 'garden' | 'plasma';

export interface BodyStyle {
  look: BodyLook;
  /** Dark, light and accent colour. */
  colors: [string, string, string];
  seed: number;
  /** Tint, thickness in radii and density of the air. */
  air?: [tint: string, height: number, density: number];
  /** Inner and outer ring radius in body radii. */
  rings?: [inner: number, outer: number, tint: string];
  /** Stretch for small moons that never became round. */
  lumpy?: boolean;
  bands?: number;
}

const NOISE_GLSL = /* glsl */ `
float h31( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
vec3 h33( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.xxy + p.yxx ) * p.zyx ); }
float vnoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  return mix( mix( mix( h31( i ), h31( i + vec3( 1, 0, 0 ) ), f.x ), mix( h31( i + vec3( 0, 1, 0 ) ), h31( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( h31( i + vec3( 0, 0, 1 ) ), h31( i + vec3( 1, 0, 1 ) ), f.x ), mix( h31( i + vec3( 0, 1, 1 ) ), h31( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float fbm( vec3 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i++ ) { s += a * vnoise( p ); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float ridged( vec3 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 5; i++ ) { s += a * ( 1.0 - abs( vnoise( p ) * 2.0 - 1.0 ) ); p = p * 2.1 + 9.7; a *= 0.5; } return s; }
// One size of crater: a bowl with a raised rim. Returns height.
float craters( vec3 p, float keep ) {
  vec3 i = floor( p ); float h = 0.0;
  for ( int x = -1; x <= 1; x++ ) for ( int y = -1; y <= 1; y++ ) for ( int z = -1; z <= 1; z++ ) {
    vec3 c = i + vec3( x, y, z ), r = h33( c );
    if ( r.x * 0.77 + r.y * 0.23 > keep ) continue;
    float R = 0.18 + 0.3 * r.z * r.z, d = length( p - c - 0.25 - r * 0.5 ) / R;
    if ( d < 1.6 ) h += ( smoothstep( 0.35, 0.95, d ) - 1.0 ) * step( d, 1.0 ) + 0.45 * exp( -pow( ( d - 1.0 ) * 5.0, 2.0 ) );
  }
  return h;
}`;

const BAKE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform int uLook, uPass;
uniform vec3 uDark, uLight, uAccent;
uniform float uSeed, uBands;
uniform sampler2D uMask, uData;
${NOISE_GLSL}
void main() {
  float phi = vUv.x * 6.2831853, theta = ( 1.0 - vUv.y ) * 3.14159265;
  vec3 n = vec3( -cos( phi ) * sin( theta ), cos( theta ), sin( phi ) * sin( theta ) );
  vec3 s = n + uSeed * 0.713 + 11.0;
  float lat = abs( n.y );
  vec3 c = uLight; float height = 0.5;
  float big = fbm( s * 2.1 ), mid = fbm( s * 6.3 + big * 1.5 ), fine = fbm( s * 24.0 );
  if ( uLook == 0 ) {
    float maria = smoothstep( 0.42, 0.56, big );
    height = 0.5 + ( mid - 0.5 ) * 0.35 + ( fine - 0.5 ) * 0.16;
    height += craters( s * 5.0, 0.42 ) * 0.20 + craters( s * 12.0, 0.5 ) * 0.13 + craters( s * 31.0, 0.6 ) * 0.07 + craters( s * 70.0, 0.6 ) * 0.04;
    c = mix( uDark, uLight, maria * 0.75 + ( mid - 0.5 ) * 0.7 + 0.1 );
    float ray = craters( s * 5.0 + 40.0, 0.12 );
    c = mix( c, uAccent, clamp( ray * 0.6 + ( height - 0.52 ) * 0.9, 0.0, 0.6 ) );
    c *= 0.82 + height * 0.36;
  } else if ( uLook == 7 ) {
    height = 0.5 + ( mid - 0.5 ) * 0.9 + ( fine - 0.5 ) * 0.7 + ( big - 0.5 ) * 0.5;
  } else if ( uLook == 1 ) {
    float warp = fbm( vec3( s.x * 3.0, s.y * 9.0, s.z * 3.0 ) ) - 0.5;
    float eddy = fbm( vec3( s.x * 7.0, s.y * 26.0, s.z * 7.0 ) + warp * 3.0 ) - 0.5;
    float y = n.y + warp * 0.055 + eddy * 0.022;
    float band = fbm( vec3( 3.0, y * uBands, uSeed ) );
    float thin = fbm( vec3( 9.0, y * uBands * 3.7, uSeed + 4.0 ) );
    c = mix( uDark, uLight, smoothstep( 0.32, 0.64, band ) );
    c = mix( c, uAccent, smoothstep( 0.52, 0.72, thin ) * 0.7 );
    if ( uBands < 4.0 ) {
      // Deep, slow air has no belts: veils swept back into arrowheads by the wind along the equator.
      float turn = lat * lat * 2.6; vec3 v = vec3( n.x * cos( turn ) - n.z * sin( turn ), n.y * 2.6, n.x * sin( turn ) + n.z * cos( turn ) ) * 1.7 + uSeed;
      float veil = fbm( v + fbm( v * 1.9 ) * 1.3 );
      c = mix( mix( uDark, uLight, smoothstep( 0.25, 0.6, veil ) ), uAccent, smoothstep( 0.5, 0.7, fbm( v * 2.6 + veil * 2.0 ) ) * 0.6 );
    }
    c *= 0.9 + eddy * 0.55;
    if ( uBands > 12.0 ) {
      vec2 d = vec2( atan( n.z, n.x ) - 0.7, n.y + 0.37 ) * vec2( 1.0, 2.1 );
      float r = length( d ) / 0.30, a = atan( d.y, d.x );
      float swirl = fbm( vec3( cos( a + r * 5.0 ), sin( a + r * 5.0 ), r * 3.0 ) * 1.6 + 5.0 );
      c = mix( c, mix( vec3( 0.62, 0.24, 0.13 ), vec3( 0.86, 0.50, 0.33 ), swirl ), smoothstep( 1.0, 0.72, r ) );
      c = mix( c, uLight * 1.08, smoothstep( 0.28, 0.0, abs( r - 1.12 ) ) * 0.6 );
    }
    c *= mix( 1.0, 0.72, smoothstep( 0.72, 1.0, lat ) );
  } else if ( uLook == 2 ) {
    float crack = pow( ridged( s * 3.2 + mid * 0.6 ), 5.0 ), crack2 = pow( ridged( s * 9.0 + 7.0 ), 6.0 );
    height = 0.5 + ( fine - 0.5 ) * 0.2 - crack * 0.25 - crack2 * 0.12 + craters( s * 18.0, 0.16 ) * 0.08;
    c = mix( uLight, uDark, smoothstep( 0.42, 0.7, big ) * 0.45 );
    c = mix( c, uAccent, clamp( crack * 1.7 + crack2 * 0.7, 0.0, 0.85 ) );
  } else if ( uLook == 3 ) {
    float dune = fbm( vec3( s.x * 8.0, s.y * 40.0, s.z * 8.0 ) );
    height = 0.5 + ( mid - 0.5 ) * 0.5 + ( fine - 0.5 ) * 0.22 + craters( s * 9.0, 0.24 ) * 0.10 + craters( s * 26.0, 0.3 ) * 0.05;
    float rift = exp( -pow( ( n.y + 0.13 + ( mid - 0.5 ) * 0.10 ) * 22.0, 2.0 ) ) * smoothstep( 0.45, 0.6, n.x + 0.2 );
    height -= rift * 0.5;
    c = mix( uLight, uDark, smoothstep( 0.40, 0.62, big + ( fine - 0.5 ) * 0.25 ) );
    c = mix( c, uAccent, smoothstep( 0.5, 0.75, dune ) * 0.35 ) * ( 1.0 - rift * 0.45 );
    if ( uBands > 0.0 ) c = mix( c, vec3( 0.92, 0.90, 0.88 ), smoothstep( 0.90, 0.95, lat + ( mid - 0.5 ) * 0.12 ) );
  } else if ( uLook == 4 ) {
    // Earth is a photograph. The second picture stacks clouds, city lights and heights, seas at zero.
    float clouds = texture2D( uData, vec2( vUv.x, ( 2.0 + clamp( vUv.y, 0.001, 0.999 ) ) / 3.0 ) ).r;
    float lamps = texture2D( uData, vec2( vUv.x, ( 1.0 + clamp( vUv.y, 0.001, 0.999 ) ) / 3.0 ) ).r;
    float rise = texture2D( uData, vec2( vUv.x, clamp( vUv.y, 0.001, 0.999 ) / 3.0 ) ).r, land = smoothstep( 0.04, 0.15, rise );
    if ( uPass == 1 ) { gl_FragColor = vec4( clamp( clouds * 1.15 + ( fine - 0.5 ) * 0.3 * clouds, 0.0, 1.0 ), 1.0 - land, lamps, 1.0 ); return; }
    vec3 photo = pow( texture2D( uMask, vUv ).rgb, vec3( 2.2 ) );
    c = mix( mix( photo * 0.75, vec3( 0.004, 0.022, 0.055 ), 0.45 ), photo * ( 0.8 + fine * 0.4 ), land );
    height = 0.42 + land * ( max( rise - 0.19, 0.0 ) * 0.66 + ( fine - 0.5 ) * 0.05 );
  } else if ( uLook == 5 ) {
    float spots = craters( s * 6.0, 0.4 );
    height = 0.5 + ( mid - 0.5 ) * 0.3 + spots * 0.12;
    c = mix( uLight, uAccent, smoothstep( 0.42, 0.62, mid ) );
    c = mix( c, vec3( 0.93, 0.90, 0.76 ), smoothstep( 0.55, 0.7, big ) * 0.6 );
    c = mix( c, uDark, clamp( -spots * 1.1, 0.0, 0.9 ) );
    c = mix( c, uDark, smoothstep( 0.72, 1.0, lat ) * 0.45 );
  } else {
    // Other worlds invent their oceans and continents.
    float land = smoothstep( 0.50, 0.515, fbm( s * 1.7 + mid * 0.35 ) ), shelf = smoothstep( 0.44, 0.5, fbm( s * 1.7 + mid * 0.35 ) );
    if ( uPass == 1 ) {
      // Clouds, water mask and city lights.
      vec3 w = s * 2.6 + vec3( fbm( s * 3.0 ), fbm( s * 3.0 + 9.0 ), fbm( s * 3.0 + 21.0 ) ) * 1.7;
      float wet = 0.10 * cos( lat * 9.4 ) + 0.05 * smoothstep( 0.7, 0.9, lat );
      float cloud = smoothstep( 0.52, 0.74, fbm( w ) + wet * 0.7 + ( fbm( s * 30.0 + w ) - 0.5 ) * 0.22 );
      gl_FragColor = vec4( cloud, 1.0 - land, 0.0, 1.0 );
      return;
    }
    float range = ridged( s * 5.0 );
    float dry = smoothstep( 0.45, 0.6, mid );
    vec3 green = mix( uAccent, uAccent * vec3( 1.7, 1.45, 1.3 ), smoothstep( 0.25, 0.75, mid ) );
    vec3 ground = mix( green, uLight, smoothstep( 0.35, 0.75, dry ) );
    ground = mix( ground, vec3( 0.34, 0.33, 0.24 ), smoothstep( 0.80, 0.92, lat ) );
    ground = mix( ground, vec3( 0.36, 0.30, 0.25 ), smoothstep( 0.68, 0.86, range ) * 0.6 );
    ground *= 0.75 + fine * 0.5;
    vec3 sea = mix( uDark, uDark * 1.6 + vec3( 0.0, 0.045, 0.05 ), smoothstep( 0.05, 0.6, shelf ) );
    c = mix( sea, ground, land );
    float cap = smoothstep( 0.88, 0.92, lat + ( mid - 0.5 ) * 0.1 );
    c = mix( c, vec3( 0.88, 0.92, 0.96 ), clamp( cap, 0.0, 1.0 ) );
    height = 0.45 + land * ( 0.05 + range * 0.28 );
  }
  // Stored as a square root; the reader squares it.
  gl_FragColor = vec4( sqrt( clamp( c, 0.0, 1.0 ) ), clamp( height, 0.0, 1.0 ) );
}`;

const loadPhoto = (url: string): Promise<THREE.Texture> => new Promise((done, fail) => new THREE.TextureLoader().load(url, (map) => {
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  map.wrapS = THREE.RepeatWrapping;
  // Decoded off the main thread, so the first upload does not hold up a frame.
  void (map.image as HTMLImageElement).decode().catch(() => {}).then(() => done(map));
}, undefined, fail));

const LOOKS: BodyLook[] = ['rock', 'gas', 'ice', 'desert', 'earth', 'sulphur', 'garden', 'plasma'];

/** Paints planet surfaces once on the GPU, so no body costs CPU time or noise at run time. */
export class SurfaceBaker {
  /** Lowered after each surface, so at most one is painted per frame. */
  budget = 1;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  private readonly targets: THREE.WebGLRenderTarget[] = [];
  private earthAsked: Promise<void> | null = null;
  private earthPhotos: THREE.Texture[] | null = null;
  private earthSkin: { map: THREE.WebGLRenderTarget; aux: THREE.WebGLRenderTarget } | undefined;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.none.needsUpdate = true;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uLook: { value: 0 }, uPass: { value: 0 }, uDark: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }, uAccent: { value: new THREE.Color() }, uSeed: { value: 0 }, uBands: { value: 0 }, uMask: { value: this.none }, uData: { value: this.none } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: BAKE_FRAGMENT,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    }));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Renders a pass of any material and keeps the result as a texture. A costly one goes strip by strip: give the target back with the next share. */
  paint(material: THREE.ShaderMaterial, width: number, height: number, into?: THREE.WebGLRenderTarget, strip = 0, strips = 1): THREE.WebGLRenderTarget {
    const target = into ?? new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
    const { renderer } = this, before = renderer.getRenderTarget(), xr = renderer.xr.enabled, own = this.quad.material;
    renderer.xr.enabled = false;
    this.quad.material = material;
    target.scissorTest = strips > 1;
    target.scissor.set(0, Math.floor((height * strip) / strips), width, Math.ceil(height / strips));
    const clears = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.autoClear = clears;
    renderer.xr.enabled = xr;
    this.quad.material = own;
    if (!into) this.targets.push(target);
    return target;
  }

  surface(style: BodyStyle, pass: 0 | 1 = 0, width = 1024): THREE.WebGLRenderTarget {
    const { uniforms } = this.quad.material;
    uniforms.uLook.value = LOOKS.indexOf(style.look);
    uniforms.uPass.value = pass;
    uniforms.uDark.value.set(style.colors[0]);
    uniforms.uLight.value.set(style.colors[1]);
    uniforms.uAccent.value.set(style.colors[2]);
    uniforms.uSeed.value = style.seed % 97;
    uniforms.uBands.value = style.bands ?? 0;
    const target = this.paint(this.quad.material, width, width / 2);
    return target;
  }

  /** Earth's own two maps, shared by every Earth in the sky. Undefined until the pictures have arrived. */
  earth(): { map: THREE.WebGLRenderTarget; aux: THREE.WebGLRenderTarget } | undefined {
    if (this.earthSkin || !this.earthAsked) {
      this.earthAsked ??= Promise.all([loadPhoto(earthDay), loadPhoto(earthData)]).then((photos) => { this.earthPhotos = photos; }, () => { window.setTimeout(() => { this.earthAsked = null; }, 5000); });
      return this.earthSkin;
    }
    if (!this.earthPhotos || this.budget < 1) return undefined;
    this.budget--;
    const { uniforms } = this.quad.material, style: BodyStyle = { look: 'earth', colors: ['#000', '#fff', '#fff'], seed: 3 };
    [uniforms.uMask.value, uniforms.uData.value] = this.earthPhotos;
    this.earthSkin = { map: this.surface(style, 0, 4096), aux: this.surface(style, 1, 2048) };
    uniforms.uMask.value = uniforms.uData.value = this.none;
    this.earthPhotos.forEach((photo) => photo.dispose());
    this.earthPhotos = null;
    return this.earthSkin;
  }

  release(target: THREE.WebGLRenderTarget): void {
    const at = this.targets.indexOf(target);
    if (at >= 0) this.targets.splice(at, 1);
    target.dispose();
  }

  dispose(): void {
    this.targets.forEach((target) => target.dispose());
    this.quad.geometry.dispose();
    this.quad.material.dispose();
    this.none.dispose();
  }
}

const OUTPUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';
/** Drawn with the solid objects but over whatever lies further away. */
export const PAINTED = { depthTest: false, depthWrite: false, transparent: false } as const;
const MAX_SCARS = 6;

const WORLD_VERTEX = /* glsl */ `
varying vec2 vUv; varying vec3 vN, vWorld, vLocal;
void main() {
  vUv = uv; vLocal = position; vN = mat3( modelMatrix ) * normal;
  vec4 w = modelMatrix * vec4( position, 1.0 ); vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** The globe itself can be pulled out of shape, dented and melted; all directions are in its own frame. */
const GLOBE_VERTEX = /* glsl */ `
varying vec2 vUv; varying vec3 vN, vWorld, vLocal;
uniform vec4 uTide, uHit, uBlow;
uniform float uCool;
${NOISE_GLSL}
vec3 shape( vec3 n ) {
  float c = dot( n, uTide.xyz ), s = uTide.w;
  vec3 p = n * ( 1.0 - 0.4 * s ) + uTide.xyz * ( c * s * 1.25 + max( s, 0.0 ) * 0.7 * pow( max( c, 0.0 ), 6.0 ) );
  float a = acos( clamp( dot( n, uHit.xyz ), -1.0, 1.0 ) );
  float w = ( a - uBlow.x ) * 7.0;
  // The bowl of the impact, the wave running away from it, and the churned melt behind the wave.
  float swell = -uHit.w * exp( -a * a * 3.2 ) + uBlow.z * exp( -w * w ) * 0.09;
  float churn = uBlow.y * smoothstep( uBlow.x + 0.1, uBlow.x - 0.5, a );
  return p * ( 1.0 + swell + churn * ( 1.0 - uCool * 0.85 ) * ( ( vnoise( n * 3.1 + uBlow.w ) - 0.5 ) * 0.14 + ( vnoise( n * 8.0 - uBlow.w ) - 0.5 ) * 0.05 ) );
}
void main() {
  vUv = uv; vLocal = position; vec3 p = position, n = normal;
  if ( abs( uTide.w ) + uHit.w + uBlow.y > 0.0005 ) {
    vec3 t = normalize( cross( position, abs( position.y ) < 0.9 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ) ) ), b = cross( position, t );
    p = shape( position );
    n = normalize( cross( shape( normalize( position + t * 0.03 ) ) - p, shape( normalize( position + b * 0.03 ) ) - p ) );
    if ( dot( n, position ) < 0.0 ) n = -n;
  }
  vN = mat3( modelMatrix ) * n;
  vec4 w = modelMatrix * vec4( p, 1.0 ); vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Colour of glowing rock from dull red through orange to white. */
export const FIRE_GLSL = 'vec3 fire( float t ) { t = max( t, 0.0 ); return vec3( pow( t, 1.6 ) * 3.0, pow( t, 2.9 ) * 1.5, pow( t, 5.0 ) * 0.75 ); }';

const SURFACE_FRAGMENT = /* glsl */ `
varying vec2 vUv; varying vec3 vN, vWorld, vLocal;
uniform sampler2D uMap, uAux, uRingMap;
uniform vec3 uSun, uRingAxis;
uniform vec4 uScars[ ${MAX_SCARS} ];
uniform float uNear, uTime, uBump, uFade;
uniform vec2 uRing;
uniform vec4 uTide, uHit, uBlow;
uniform float uCool, uPitted;
uniform mat4 modelMatrix;
uniform sampler2D uPits;
${NOISE_GLSL}
${FIRE_GLSL}
float relief( vec2 uv ) { return texture2D( uMap, uv ).a; }
// Noise and its slope in one go: x, then how fast it climbs along each axis.
vec4 noised( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ), u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ), du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
  float a = h31( i ), b = h31( i + vec3( 1, 0, 0 ) ), c = h31( i + vec3( 0, 1, 0 ) ), d = h31( i + vec3( 1, 1, 0 ) ), e = h31( i + vec3( 0, 0, 1 ) ), g = h31( i + vec3( 1, 0, 1 ) ), h = h31( i + vec3( 0, 1, 1 ) ), k = h31( i + 1.0 );
  float x = b - a, y = c - a, z = e - a, xy = a - b - c + d, yz = a - c - e + h, zx = a - b - e + g, xyz = -a + b + c - d + e - g - h + k;
  return vec4( a + x * u.x + y * u.y + z * u.z + xy * u.x * u.y + yz * u.y * u.z + zx * u.z * u.x + xyz * u.x * u.y * u.z,
    du * vec3( x + xy * u.y + zx * u.z + xyz * u.y * u.z, y + yz * u.z + xy * u.x + xyz * u.z * u.x, z + zx * u.x + yz * u.y + xyz * u.x * u.y ) );
}
// Small craters: every corner of a net of triangles takes its own piece of the picture, so no field of them comes round twice.
vec4 pits( vec2 p, vec2 dx, vec2 dy ) {
  vec2 t = mat2( 1.0, 0.0, -0.57735, 1.1547 ) * p * 1.3, base = floor( t ), f = t - base;
  float z = 1.0 - f.x - f.y, far = step( z, 0.0 );
  vec3 w = mix( vec3( z, f.y, f.x ), vec3( -z, 1.0 - f.y, 1.0 - f.x ), far );
  w *= w; w *= w; w /= w.x + w.y + w.z;
  return textureGrad( uPits, p + h33( vec3( base + far, 1.0 ) ).xy, dx, dy ) * w.x + textureGrad( uPits, p + h33( vec3( base + vec2( far, 1.0 - far ), 1.0 ) ).xy, dx, dy ) * w.y + textureGrad( uPits, p + h33( vec3( base + vec2( 1.0 - far, far ), 1.0 ) ).xy, dx, dy ) * w.z;
}
void main() {
  vec3 view = normalize( cameraPosition - vWorld );
  vec2 at_ = vUv;
  #ifndef CLOUDS
  if ( uNear > 0.0 && uBump == 0.0 ) {
    // Close in, the edges of a gas giant's bands curl over one another.
    vec3 q = normalize( vLocal ) * vec3( 26.0, 60.0, 26.0 );
    float a = vnoise( q ), b = vnoise( q * 2.7 + a * 3.0 ), c = vnoise( q * vec3( 7.0, 9.0, 7.0 ) + b * 4.0 );
    at_ += vec2( b - 0.5, ( a - 0.5 ) * 0.9 + ( b - 0.5 ) * 0.5 + ( c - 0.5 ) * 0.22 ) * 0.016 * uNear;
  } else if ( uNear > 0.0 ) {
    // The same trick, much smaller, breaks up the straight edges of the map's dots.
    vec3 q = normalize( vLocal );
    at_ += ( vec2( vnoise( q * 150.0 ), vnoise( q * 150.0 + 40.0 ) ) + vec2( vnoise( q * 420.0 ), vnoise( q * 420.0 + 40.0 ) ) * 0.5 - 0.75 ) * vec2( 0.0035, 0.007 ) * uNear;
  }
  #endif
  vec4 map = texture2D( uMap, at_ );
  vec3 color = map.rgb * map.rgb;
  float height = map.a;
  // Close in, finer ground is made up on the spot: solid noise, which neither repeats nor stretches at the poles.
  vec3 pitted = vec3( 0.0 );
  #ifdef EARTH
  if ( uNear > 0.0 ) {
    // Country finer than the photograph: valleys, fields and woods, only on land.
    vec3 q = normalize( vLocal ) * 90.0; float dry = 1.0 - texture2D( uAux, vUv ).g;
    float a = vnoise( q ), b = vnoise( q * 5.3 + 7.0 ), d = vnoise( q * 27.0 + a * 2.0 );
    color *= 1.0 + ( ( a - 0.5 ) * 0.35 + ( b - 0.5 ) * 0.4 + ( d - 0.5 ) * 0.4 ) * uNear * mix( 0.12, 1.0, dry );
  }
  #else
  if ( uNear > 0.0 ) {
    vec3 q = normalize( vLocal ); float dry = 1.0, detail = 0.0, foot = length( fwidth( vLocal ) );
    #ifdef CLOUDS
      dry = 1.0 - texture2D( uAux, vUv ).g;
    #endif
    if ( uBump > 0.0 ) {
      vec4 a = noised( q * 41.0 ), b = noised( q * 173.0 + a.x * 1.5 ), c = noised( q * 830.0 + 5.0 ) * smoothstep( 0.0009, 0.0003, foot );
      vec3 climb = a.yzw * 0.10 + b.yzw * 0.13 + c.yzw * 0.10;
      pitted = -( climb - q * dot( climb, q ) ) * uNear * dry;
      detail = ( a.x - 0.5 ) * 0.4 + ( b.x - 0.5 ) * 0.4 + ( c.x - 0.5 * step( 0.0001, c.x ) ) * 0.35;
    } else {
      detail = ( vnoise( q * vec3( 90.0, 260.0, 90.0 ) + vnoise( q * 60.0 ) * 5.0 ) - 0.5 ) * 0.09;
    }
    color *= 1.0 + detail * uNear * dry;
    if ( uPitted > 0.0 ) {
      // Craters below the size of the map, laid on from three sides so that nothing stretches at the
      // poles. Thinned out here and there.
      vec3 side = pow( abs( q ), vec3( 6.0 ) ); side /= side.x + side.y + side.z;
      vec3 qx = dFdx( q ), qy = dFdy( q ), side_ = step( 0.02, side ); vec4 none = vec4( 0.5, 0.5, 0.6, 0.0 );
      float some = smoothstep( 0.3, 0.6, vnoise( q * 5.0 + 3.0 ) );
      for ( int i = 0; i < 2; i++ ) {
        float size = i == 0 ? 3.1 : 17.0, k = ( i == 0 ? some : 1.0 - some * 0.6 ) * uNear * uPitted;
        vec4 a = none, b = none, c = none;
        if ( side_.x > 0.0 ) a = pits( q.yz * size, qx.yz * size, qy.yz * size );
        if ( side_.y > 0.0 ) b = pits( q.zx * size + 0.3, qx.zx * size, qy.zx * size );
        if ( side_.z > 0.0 ) c = pits( q.xy * size + 0.6, qx.xy * size, qy.xy * size );
        vec2 sa = a.xy * 2.0 - 1.0, sb = b.xy * 2.0 - 1.0, sc = c.xy * 2.0 - 1.0;
        pitted += ( vec3( 0.0, sa ) * side.x + vec3( sb.y, 0.0, sb.x ) * side.y + vec3( sc, 0.0 ) * side.z ) * k;
        vec4 mean = a * side.x + b * side.y + c * side.z;
        color *= 1.0 + ( ( mean.z - 0.6 ) * 0.6 + mean.w * 0.16 ) * k;
      }
    }
  }
  #endif
  vec3 local = normalize( vLocal );
  for ( int i = 0; i < ${MAX_SCARS}; i++ ) if ( uScars[ i ].w > 0.0 ) {
    float r = acos( clamp( dot( local, uScars[ i ].xyz ), -1.0, 1.0 ) ) / uScars[ i ].w;
    color = mix( color, vec3( 0.05, 0.035, 0.03 ), smoothstep( 1.0, 0.55, r ) * 0.85 );
    color += vec3( 0.25, 0.2, 0.16 ) * exp( -pow( ( r - 1.05 ) * 6.0, 2.0 ) );
  }
  vec3 n = normalize( vN );
  // Slopes taken from the map itself: differences between screen pixels come in blocks of four and show.
  // Never finer than the dots of the map, which would show as squares.
  #ifdef EARTH
    float step_ = clamp( fwidth( vUv.y ) * 1.5, 0.0006, 0.02 );
  #else
    float step_ = clamp( fwidth( vUv.y ) * 1.5, mix( 0.0006, 0.0045, uNear ), 0.02 );
  #endif
  vec3 east = normalize( vec3( local.z, 1e-5, -local.x ) ), north = cross( local, east );
  float here = relief( at_ );
  vec2 slope = vec2( ( relief( at_ + vec2( step_ * 0.5, 0.0 ) ) - here ) / max( 0.12, length( local.xz ) ), relief( at_ + vec2( 0.0, step_ ) ) - here ) / ( step_ * 3.1416 );
  vec3 bumped = normalize( n - normalize( mat3( modelMatrix ) * ( east * slope.x + north * slope.y ) + n * 1e-4 ) * min( length( slope ) * uBump * 0.085, 1.4 ) );
  if ( uNear > 0.0 ) bumped = normalize( bumped - normalize( mat3( modelMatrix )[ 0 ] ) * pitted.x - normalize( mat3( modelMatrix )[ 1 ] ) * pitted.y - normalize( mat3( modelMatrix )[ 2 ] ) * pitted.z );
  float day = dot( n, uSun ), lit = clamp( dot( bumped, uSun ), 0.0, 1.0 ) * smoothstep( -0.06, 0.12, day );
  #ifdef CLOUDS
    vec4 aux = texture2D( uAux, vUv );
    vec2 drift = vec2( uTime * 0.00008, 0.0 );
    float cloud = texture2D( uAux, vUv + drift ).r;
    if ( uNear > 0.0 ) cloud = clamp( cloud + ( vnoise( local * 34.0 + vnoise( local * 90.0 ) * 1.4 ) * 0.6 + vnoise( local * 150.0 ) * 0.4 - 0.45 ) * 1.3 * uNear * cloud, 0.0, 1.0 );
    // Cloud tops lean toward the sun: lit in front, grey behind, with a shadow thrown on the ground.
    mat3 turn = mat3( modelMatrix ); vec2 toSun = vec2( dot( normalize( turn * east ), uSun ), dot( normalize( turn * north ), uSun ) );
    float ahead = texture2D( uAux, vUv + drift + toSun * 0.0011 ).r, shade = texture2D( uAux, vUv + drift + toSun * 0.0024 ).r;
    lit = mix( lit, clamp( day, 0.0, 1.0 ), 0.35 ) * ( 1.0 - shade * 0.6 * ( 1.0 - cloud ) );
    vec3 h = normalize( uSun + view );
    float shine = max( dot( n, h ), 0.0 ), facing = max( dot( n, view ), 0.0 );
    vec3 gloss = vec3( 1.0, 0.84, 0.62 ) * ( pow( shine, 260.0 ) * 2.2 + pow( shine, 40.0 ) * 0.10 ) * aux.g * ( 1.0 - cloud ) * smoothstep( 0.0, 0.15, day );
    vec3 night = vec3( 1.0, 0.66, 0.34 ) * ( aux.b + aux.b * aux.b * 3.0 ) * 1.3 * smoothstep( 0.06, -0.14, day ) * ( 1.0 - cloud * 0.8 );
    float top = clamp( day * 1.15 + 0.03, 0.0, 1.0 ) * clamp( 1.0 + ( cloud - ahead ) * 1.6, 0.45, 1.35 );
    vec3 sunset = mix( vec3( 1.0, 0.42, 0.18 ), vec3( 1.0 ), smoothstep( -0.02, 0.26, day ) );
    // Air over the ground, thickest where the view skims it.
    vec3 veil = vec3( 0.10, 0.22, 0.46 ) * ( 0.10 + 0.55 * pow( 1.0 - facing, 3.0 ) ) * clamp( day * 1.4 + 0.1, 0.0, 1.0 );
    color = mix( color * lit * 2.5 + gloss, vec3( 0.95, 0.97, 1.0 ) * top * 1.9, smoothstep( 0.02, 0.85, cloud ) ) * sunset + veil + night;
  #else
    if ( uRing.x > 0.0 ) {
      // Shadow the rings throw on the globe.
      float slope = dot( uSun, uRingAxis );
      float t = -dot( n, uRingAxis ) / ( abs( slope ) < 1e-3 ? 1e-3 : slope );
      float at = ( length( n + uSun * t ) - uRing.x ) / ( uRing.y - uRing.x );
      if ( t > 0.0 && at > 0.0 && at < 1.0 ) lit *= 1.0 - texture2D( uRingMap, vec2( at, 0.5 ) ).a * 0.8;
    }
    // Snow and pale cloud keep their colour instead of burning out.
    color *= lit * 2.1 / ( 1.0 + 0.9 * max( color.r, max( color.g, color.b ) ) );
  #endif
  color += map.rgb * map.rgb * 0.004;
  if ( uBlow.y + max( uTide.w, 0.0 ) > 0.01 ) {
    float a = acos( clamp( dot( local, uHit.xyz ), -1.0, 1.0 ) ), melt = uBlow.y * smoothstep( uBlow.x + 0.05, uBlow.x - 0.35, a );
    vec3 q = local * 5.0 + uBlow.w * 0.6;
    float flow = vnoise( q + vnoise( q * 1.7 ) * 1.3 ), fine = vnoise( q * 4.3 + flow * 2.0 );
    // Cracks open where the pull is strongest, long before anything touches.
    float seam = 1.0 - abs( 2.0 * vnoise( local * 7.0 + flow ) - 1.0 ), vein = 1.0 - abs( 2.0 * vnoise( local * 19.0 + fine ) - 1.0 );
    float near = max( dot( local, uTide.xyz ), 0.0 ), strain = max( uTide.w, 0.0 ) * 2.6 * near * near;
    float cracks = pow( seam, 14.0 ) + pow( vein, 18.0 ) * 0.6;
    float crust = smoothstep( uCool - 0.25, uCool + 0.2, flow * 0.75 + fine * 0.35 );
    float heat = mix( 0.12 + cracks * 0.75, 0.3 + flow * 0.55 + fine * 0.3, crust ) * ( 1.0 - uCool * 0.35 );
    vec3 slag = vec3( 0.05, 0.035, 0.03 ) * ( 0.4 + fine ) * ( 0.05 + clamp( dot( n, uSun ), 0.0, 1.0 ) * 2.0 );
    color = mix( color, slag + fire( heat ), melt );
    color += fire( cracks * strain ) * ( 1.0 - melt );
    float w = ( a - uBlow.x ) * 14.0;
    color += vec3( 3.0, 2.2, 1.5 ) * exp( -w * w ) * uBlow.z;
  }
  gl_FragColor = vec4( color, 1.0 );
  ${OUTPUT}
  gl_FragColor.a = uFade;
}`;

/** Light scattered along the view ray through a shell of air, thinning with height. */
const AIR_FRAGMENT = /* glsl */ `
varying vec3 vWorld;
uniform vec3 uEye, uSun, uTint;
uniform float uHeight, uDensity, uFade;
void main() {
  vec3 dir = normalize( vWorld - cameraPosition );
  float outer = 1.0 + uHeight, b = dot( uEye, dir ), e = dot( uEye, uEye );
  float disc = b * b - e + outer * outer;
  if ( disc <= 0.0 ) discard;
  float root = sqrt( disc ), t0 = max( -b - root, 0.0 ), t1 = -b + root;
  float ground = b * b - e + 1.0;
  if ( ground > 0.0 && b < 0.0 ) t1 = min( t1, max( -b - sqrt( ground ), 0.0 ) );
  if ( t1 <= t0 ) discard;
  // Steps bunch toward the eye, where a low camera has nearly all of its air.
  vec3 sum = vec3( 0.0 ); float column = 0.0, last = t0;
  for ( int i = 0; i < 10; i++ ) {
    float f = ( float( i ) + 1.0 ) / 10.0, t = mix( t0, t1, f * f ), m = ( last + t ) * 0.5;
    vec3 p = uEye + dir * m; float r = length( p );
    float d = exp( -max( r - 1.0, 0.0 ) / ( uHeight * 0.17 ) ) * ( t - last ) / uHeight;
    float day = dot( p / r, uSun );
    vec3 light = mix( vec3( 1.0, 0.36, 0.12 ), vec3( 1.0 ), smoothstep( -0.02, 0.24, day ) ) * smoothstep( -0.16, 0.10, day );
    column += d; sum += light * d * exp( -column * uDensity * 0.5 ); last = t;
  }
  float mu = dot( dir, uSun );
  float alpha = 1.0 - exp( -column * uDensity );
  vec3 glow = mix( uTint, vec3( 1.0, 0.92, 0.8 ), pow( max( mu, 0.0 ), 12.0 ) * 0.6 );
  gl_FragColor = vec4( glow * sum * uDensity * ( 0.85 + 0.5 * mu * mu ), 1.0 );
  ${OUTPUT}
  gl_FragColor.a = alpha * 0.85 * smoothstep( 0.0, 0.05, dot( gl_FragColor.rgb, vec3( 1.0 ) ) + 0.01 );
  gl_FragColor *= uFade;
}`;

const RING_FRAGMENT = /* glsl */ `
varying vec3 vWorld, vLocal;
uniform vec3 uEye, uSun, uAxis;
uniform vec2 uRing;
uniform sampler2D uRingMap;
uniform float uVeil;
void main() {
  float r = length( vLocal ), at = ( r - uRing.x ) / ( uRing.y - uRing.x );
  if ( at < 0.0 || at > 1.0 ) discard;
  vec3 dir = normalize( vWorld - cameraPosition );
  // The globe hides the far side of its own rings.
  float slope = dot( dir, uAxis ), t = -dot( uEye, uAxis ) / ( abs( slope ) < 1e-5 ? 1e-5 : slope );
  float b = dot( uEye, dir ), g = b * b - dot( uEye, uEye ) + 1.0;
  if ( g > 0.0 && b < 0.0 && -b - sqrt( g ) < t ) discard;
  vec4 ring = texture2D( uRingMap, vec2( at, 0.5 ) );
  vec3 p = uEye + dir * t;
  float ps = dot( p, uSun ), off = length( p - uSun * ps );
  float shadow = ps < 0.0 ? smoothstep( 0.97, 1.02, off ) : 1.0;
  float sides = dot( uSun, uAxis ) * dot( uEye, uAxis ) > 0.0 ? 1.0 : 0.45;
  gl_FragColor = vec4( ring.rgb * 1.9 * sides * ( 0.03 + shadow ), 1.0 );
  ${OUTPUT}
  gl_FragColor.a = ring.a * uVeil;
}`;

const STAR_FRAGMENT = /* glsl */ `
varying vec2 vUv; varying vec3 vN, vWorld;
uniform sampler2D uMap; uniform vec3 uTint; uniform float uTime, uClose;
// Repeats the middle of the map back and forth: its poles are smeared and do not join.
float tap( vec2 p ) { return texture2D( uMap, vec2( p.x, 0.22 + 0.56 * abs( fract( p.y * 0.5 ) * 2.0 - 1.0 ) ) ).a; }
void main() {
  float mu = max( dot( normalize( vN ), normalize( cameraPosition - vWorld ) ), 0.0 );
  // Two layers sliding against each other, bent by a third, boil without ever repeating.
  vec2 bend = vec2( tap( vUv * vec2( 3.0, 5.0 ) + uTime * 0.0004 ), tap( vUv * vec2( 3.0, 5.0 ) + uTime * 0.0004 + 0.5 ) ) - 0.5;
  float broad = tap( vUv * vec2( 6.0, 11.0 ) + bend * 0.09 + uTime * 0.0006 );
  float cells = tap( vUv * vec2( 28.0, 50.0 ) + bend * vec2( 0.25, 0.45 ) - uTime * 0.0021 );
  float fine = tap( vUv.yx * vec2( 30.0, 216.0 ) - bend * 0.5 + uTime * 0.004 );
  float grain = 0.72 + ( broad - 0.5 ) * 1.1 + ( cells - 0.5 ) * 1.2;
  vec3 far = mix( uTint * uTint, vec3( 1.0, 0.95, 0.84 ), clamp( mu * 0.75 + grain * 0.25, 0.0, 1.0 ) ) * ( 0.35 + 0.65 * mu ) * grain * 5.0;
  // Close by, the eye adapts: a dimmer picture that shows the granules, the bright network and the spots.
  float heat = 0.42 + ( cells - 0.5 ) * 0.62 + ( fine - 0.5 ) * 0.4 + ( broad - 0.5 ) * 0.5;
  float zone = abs( vUv.y - 0.5 );
  float spot = smoothstep( 0.66, 0.8, tap( vUv * vec2( 5.0, 9.0 ) + 0.37 + bend * 0.03 ) ) * smoothstep( 0.04, 0.09, zone ) * smoothstep( 0.28, 0.2, zone );
  float arc = 1.0 - smoothstep( 0.0, 0.045, abs( broad - 0.62 ) );
  heat = clamp( heat + arc * 0.3, 0.0, 1.15 ) * ( 1.0 - spot * 0.9 );
  vec3 close = mix( vec3( 0.2, 0.018, 0.002 ), vec3( 1.05, 0.26, 0.03 ), smoothstep( 0.0, 0.5, heat ) );
  close = mix( close, vec3( 2.1, 1.25, 0.42 ), smoothstep( 0.45, 1.1, heat ) );
  close = close * ( 0.55 + 0.45 * mu ) + vec3( 1.3, 0.34, 0.05 ) * pow( 1.0 - mu, 5.0 );
  gl_FragColor = vec4( mix( far, close, uClose ), 1.0 );
  ${OUTPUT}
}`;

const GLOW_FRAGMENT = /* glsl */ `
varying vec2 vUv; uniform vec3 uTint; uniform float uCore, uClose;
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length( p );
  float halo = pow( max( 1.0 - r, 0.0 ), 2.0 ) * uCore / max( r, uCore ) * 1.5;
  float a = atan( p.y, p.x );
  // Uneven streamers, longer in some directions than in others, rather than a regular star.
  float rays = sin( a * 3.0 + 0.7 ) * 0.5 + sin( a * 7.0 + 2.1 ) * 0.3 + sin( a * 17.0 + sin( a * 5.0 ) * 2.0 ) * 0.2;
  halo *= 0.9 + 0.22 * rays * smoothstep( uCore, uCore * 4.0, r );
  vec3 c = mix( mix( uTint, vec3( 1.0, 0.86, 0.68 ), 0.6 ), vec3( 1.0 ), exp( -r * 9.0 ) );
  gl_FragColor = vec4( mix( c, vec3( 1.0, 0.5, 0.2 ), uClose * 0.6 ) * halo * mix( 1.0, 0.16, uClose ), 1.0 );
  ${OUTPUT}
}`;

function ringTexture(tint: string, seed: number): THREE.DataTexture {
  const width = 1024, data = new Uint8Array(width * 4), base = new THREE.Color(tint).convertLinearToSRGB();
  const wave = (u: number, f: number) => Math.sin(u * f + seed) * Math.sin(u * f * 1.618 + seed * 2);
  for (let x = 0; x < width; x++) {
    const u = x / width;
    const grain = 0.5 + wave(u, 23) * 0.2 + wave(u, 97) * 0.16 + wave(u, 331) * 0.13;
    // C ring, bright B ring, the Cassini gap, then the A ring with its narrow Encke gap.
    const part = u < 0.24 ? 0.25 : u < 0.64 ? 0.98 : u < 0.71 ? 0.05 : Math.abs(u - 0.89) < 0.006 ? 0.04 : u < 0.97 ? 0.72 : 0;
    const shade = 0.62 + grain * 0.5;
    data.set([base.r * 255 * shade, base.g * 255 * shade, base.b * 255 * shade, 255 * part * (0.55 + grain * 0.45)].map((v) => Math.min(255, v)), x * 4);
  }
  const texture = new THREE.DataTexture(data, width, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const BALL = new THREE.SphereGeometry(1, 128, 80);
/** For anything small in the view; swapped by distance. */
const BALL_FAR = new THREE.SphereGeometry(1, 40, 24);
const SHELL = new THREE.SphereGeometry(1, 48, 32);
const CARD = new THREE.PlaneGeometry(2, 2);
const _toBody = new THREE.Vector3();
const _spin = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _side = new THREE.Vector3();

/** Where to show one of two bodies so that both shrink alike about the eye. */
export const sharedReach = (distance: number, pair: number) => (SHOWN_AT * distance) / Math.max(pair, 1);

/** Places an object by its true position: far things are pulled in and shrunk in proportion. */
export function placeFar(object: THREE.Object3D, position: THREE.Vector3, eye: THREE.Vector3, size: number, shownAt = SHOWN_AT): number {
  _toBody.subVectors(position, eye);
  const distance = _toBody.length(), shrink = Math.min(1, shownAt / Math.max(distance, 1));
  object.position.copy(eye).addScaledVector(_toBody, shrink);
  object.scale.setScalar(size * shrink);
  return distance;
}

/** What a passing or colliding body does to a globe. Directions are in the world. */
export interface Strain {
  toward: THREE.Vector3; stretch: number;
  hit: THREE.Vector3; dent: number;
  /** Angle the shock front has reached, how molten the ground behind it is, and strength of the front itself. */
  front: number; melt: number; shock: number;
  churn: number; cool: number;
  /** Air and rings left, 1 to 0. */
  veil: number;
  /** Distance of the pair: both bodies must shrink by the same factor to meet properly. */
  pair: number;
}
export const newStrain = (): Strain => ({ toward: new THREE.Vector3(0, 1, 0), stretch: 0, hit: new THREE.Vector3(0, 1, 0), dent: 0, front: 0, melt: 0, shock: 0, churn: 0, cool: 0, veil: 1, pair: 0 });

export interface SpaceBody {
  readonly name: string;
  /** Changes when the body is fed or broken up. */
  radius: number;
  /** True centre in world metres. */
  readonly position: THREE.Vector3;
  readonly mesh: THREE.Group;
  readonly star: boolean;
  /** Direction from the globe's axis frame to the world. */
  readonly spin: THREE.Quaternion;
  distance: number;
  /** How far the body has faded in over whatever was drawn before it. */
  fade: number;
  /** Set while the body is being pulled apart or hit, and for as long as it shows the marks. */
  strain: Strain | null;
  /** Swallowed or blown to pieces. */
  gone: boolean;
  update(elapsed: number, eye: THREE.Vector3, sun: THREE.Vector3, camera: THREE.Quaternion, order: number): void;
  scar(point: THREE.Vector3, size: number): void;
  dispose(): void;
}

/** Beyond this many radii a body is a few pixels wide and one flat colour will do. */
const PAINT_WITHIN = 90;

function flatColor(hex: string, height = 128): THREE.DataTexture {
  const c = new THREE.Color(hex);
  const texture = new THREE.DataTexture(new Uint8Array([Math.sqrt(c.r) * 255, Math.sqrt(c.g) * 255, Math.sqrt(c.b) * 255, height]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

export function createStar(baker: SurfaceBaker, name: string, radius: number, tint: string): SpaceBody {
  const plain = flatColor('#ffffff'), uMap: { value: THREE.Texture } = { value: plain };
  let map: THREE.WebGLRenderTarget | null = null;
  const uTint = { value: new THREE.Color(tint) }, uTime = { value: 0 }, uClose = { value: 0 };
  const face = new THREE.ShaderMaterial({ ...PAINTED, uniforms: { uMap, uTint, uTime, uClose }, vertexShader: WORLD_VERTEX, fragmentShader: STAR_FRAGMENT });
  const halo = new THREE.ShaderMaterial({ ...PAINTED, blending: THREE.AdditiveBlending, uniforms: { uTint, uClose, uCore: { value: 1 / 9 } }, vertexShader: WORLD_VERTEX, fragmentShader: GLOW_FRAGMENT });
  const mesh = new THREE.Group(), ball = new THREE.Mesh(BALL, face), glow = new THREE.Mesh(CARD, halo);
  mesh.add(ball, glow);
  mesh.traverse((o) => { o.frustumCulled = false; });
  return {
    name, radius, position: new THREE.Vector3(), mesh, star: true, spin: new THREE.Quaternion(), distance: 0, fade: 1, strain: null, gone: false,
    update(elapsed, eye, _sun, camera, order) {
      const { distance } = this;
      if (!map && baker.budget > 0 && distance < radius * PAINT_WITHIN) {
        baker.budget--;
        map = baker.surface({ look: 'plasma', colors: ['#000', '#fff', '#fff'], seed: 5 }, 0, 512);
        uMap.value = map.texture;
      }
      placeFar(mesh, this.position, eye, radius * Math.max(1, (distance * MIN_ANGLE) / radius));
      uTime.value = elapsed % 5000;
      uClose.value = 1 - THREE.MathUtils.smoothstep(distance / radius, 3, 11);
      glow.quaternion.copy(camera);
      // Far off, a star is mostly glare.
      glow.scale.setScalar(9 * Math.max(1, (distance * 0.012) / Math.max(radius, distance * MIN_ANGLE)));
      glow.renderOrder = order; ball.renderOrder = order + 0.04;
    },
    scar() {},
    dispose() { face.dispose(); halo.dispose(); plain.dispose(); if (map) baker.release(map); },
  };
}

export function createWorld(baker: SurfaceBaker, name: string, radius: number, style: BodyStyle): SpaceBody {
  const earth = style.look === 'earth', cloudy = earth || style.look === 'garden';
  const plain = flatColor(style.colors[1]), uMap: { value: THREE.Texture } = { value: plain }, uAux: { value: THREE.Texture | null } = { value: null };
  let map: THREE.WebGLRenderTarget | null = null, aux: THREE.WebGLRenderTarget | null = null;
  const uSun = { value: new THREE.Vector3(1, 0, 0) }, uEye = { value: new THREE.Vector3() }, uTime = { value: 0 }, uNear = { value: 0 }, uAxis = { value: new THREE.Vector3(0, 1, 0) }, uFade = { value: 1 };
  const rings = style.rings ? ringTexture(style.rings[2], style.seed) : null;
  const uTide = { value: new THREE.Vector4(0, 1, 0, 0) }, uHit = { value: new THREE.Vector4(0, 1, 0, 0) }, uBlow = { value: new THREE.Vector4() }, uCool = { value: 0 }, uVeil = { value: 1 };
  const uRing = { value: new THREE.Vector2(style.rings?.[0] ?? 0, style.rings?.[1] ?? 0) }, uRingMap = { value: rings };
  const scars = Array.from({ length: MAX_SCARS }, () => new THREE.Vector4());
  let scarred = 0;
  const materials: THREE.ShaderMaterial[] = [];
  const material = (options: THREE.ShaderMaterialParameters) => { const m = new THREE.ShaderMaterial({ ...PAINTED, vertexShader: WORLD_VERTEX, ...options }); materials.push(m); return m; };
  const mesh = new THREE.Group();
  const ball = new THREE.Mesh(BALL, material({
    defines: earth ? { CLOUDS: '', EARTH: '' } : cloudy ? { CLOUDS: '' } : {},
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: GLOBE_VERTEX,
    uniforms: { uPits: { value: craterTile() }, uPitted: { value: { rock: 1, ice: 0.35, desert: 0.4 }[style.look as string] ?? 0 }, uTide, uHit, uBlow, uCool, uMap, uAux, uSun, uTime, uNear, uBump: { value: style.look === 'gas' ? 0 : 1 }, uScars: { value: scars }, uRing, uRingMap, uRingAxis: uAxis, uFade },
    fragmentShader: SURFACE_FRAGMENT,
  }));
  if (style.lumpy) ball.scale.set(1.3, 0.86, 0.98);
  mesh.add(ball);
  const blend = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;
  let air: THREE.Mesh | null = null, ring: THREE.Mesh | null = null;
  if (style.air) {
    const [tint, height, density] = style.air;
    air = new THREE.Mesh(SHELL, material({ ...blend, side: THREE.BackSide, uniforms: { uEye, uSun, uTint: { value: new THREE.Color(tint) }, uHeight: { value: height }, uDensity: { value: density }, uFade: uVeil }, fragmentShader: AIR_FRAGMENT }));
    air.scale.setScalar((1 + height) * 1.004);
    mesh.add(air);
  }
  if (style.rings) {
    ring = new THREE.Mesh(new THREE.RingGeometry(style.rings[0], style.rings[1] * 1.002, 160, 1).rotateX(-Math.PI / 2), material({ blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide, uniforms: { uEye, uSun, uAxis, uRing, uRingMap, uVeil }, fragmentShader: RING_FRAGMENT }));
    mesh.add(ring);
  }
  mesh.traverse((o) => { o.frustumCulled = false; });
  const spin = new THREE.Quaternion();
  return {
    name, radius, position: new THREE.Vector3(), mesh, star: false, spin, distance: 0, fade: 1, strain: null, gone: false,
    update(elapsed, eye, sun, _camera, order) {
      const { distance, radius, strain } = this;
      ball.geometry = distance > radius * 26 ? BALL_FAR : BALL;
      if (earth && !uAux.value && distance < radius * PAINT_WITHIN) {
        const skin = baker.earth();
        if (skin) { uMap.value = skin.map.texture; uAux.value = skin.aux.texture; }
      } else if (!earth && !map && baker.budget > 0 && distance < radius * PAINT_WITHIN) {
        baker.budget--;
        map = baker.surface(style);
        aux = cloudy ? baker.surface(style, 1) : null;
        uMap.value = map.texture;
        uAux.value = aux?.texture ?? null;
      }
      placeFar(mesh, this.position, eye, radius * Math.max(1, (distance * MIN_ANGLE) / radius), strain ? sharedReach(distance, strain.pair) : SHOWN_AT);
      mesh.quaternion.copy(spin);
      const face = ball.material as THREE.ShaderMaterial;
      // Bodies in contact cut into one another, which painting them in order cannot show.
      face.depthTest = face.depthWrite = strain !== null;
      if (strain) {
        _spin.copy(spin).invert();
        _side.copy(strain.toward).applyQuaternion(_spin);
        uTide.value.set(_side.x, _side.y, _side.z, strain.stretch);
        _side.copy(strain.hit).applyQuaternion(_spin);
        uHit.value.set(_side.x, _side.y, _side.z, strain.dent);
        uBlow.value.set(strain.front, strain.melt, strain.shock, strain.churn);
        uCool.value = strain.cool;
      } else { uTide.value.w = uHit.value.w = 0; uBlow.value.set(0, 0, 0, 0); }
      uSun.value.subVectors(sun, this.position).normalize();
      uEye.value.subVectors(eye, this.position).divideScalar(radius);
      uAxis.value.copy(_up).applyQuaternion(spin);
      uTime.value = elapsed % 12_000;
      uFade.value = this.fade;
      uVeil.value = this.fade * (strain?.veil ?? 1);
      uNear.value = 1 - THREE.MathUtils.smoothstep(distance / radius, 1.15, 2.2);
      ball.renderOrder = order;
      if (air) { air.renderOrder = order + 0.03; air.visible = radius / distance > 0.004 && uVeil.value > 0.01; }
      if (ring) { ring.renderOrder = order + 0.06; ring.visible = uVeil.value > 0.01; }
    },
    scar(point, size) {
      _side.subVectors(point, this.position).normalize().applyQuaternion(_spin.copy(spin).invert());
      scars[scarred++ % MAX_SCARS].set(_side.x, _side.y, _side.z, THREE.MathUtils.clamp(size / this.radius, 0.012, 0.12));
    },
    dispose() {
      materials.forEach((m) => m.dispose());
      ring?.geometry.dispose();
      rings?.dispose();
      plain.dispose();
      if (map) baker.release(map);
      if (aux) baker.release(aux);
    },
  };
}

const _east = new THREE.Vector3();
const _north = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/** Unit vector for a place on a globe whose texture runs from 180 W to 180 E. */
export function latLonToLocal(lat: number, lon: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(lon + 180), theta = THREE.MathUtils.degToRad(90 - lat);
  return out.set(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
}

/** Turns a globe so that the given place faces straight up with north along -Z, like the flat map. */
export function turnToPlace(lat: number, lon: number, out: THREE.Quaternion): THREE.Quaternion {
  const up = latLonToLocal(lat, lon, _toBody);
  _east.crossVectors(_up, up).normalize();
  _north.crossVectors(up, _east);
  return out.setFromRotationMatrix(_basis.makeBasis(_east, up, _north.negate())).invert();
}

/** The destination nearest to a point on the globe, given as a direction in the globe's own frame. */
export function destinationUnder(local: THREE.Vector3): (typeof DESTINATIONS)[number] {
  let best = DESTINATIONS[0], bestDot = -2;
  for (const dest of DESTINATIONS) {
    const dot = latLonToLocal(dest.lat, dest.lng, _side).dot(local);
    if (dot > bestDot) { bestDot = dot; best = dest; }
  }
  return best;
}

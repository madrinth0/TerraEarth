import * as THREE from 'three';

/** Filled in by the engine with the noise and clock every other surface uses. */
export const bodyUniforms: { tfNoise: { value: THREE.Texture | null }; uUfTime: { value: number } } = { tfNoise: { value: null }, uUfTime: { value: 0 } };

/** Reads a surface a second time, a hair to the side, to tilt the light by its small relief. */
export const RELIEF = /* glsl */ `
vec3 relief( vec3 n, float h, float strength ) {
  vec3 sx = dFdx( -vViewPosition ), sy = dFdy( -vViewPosition ), r1 = cross( sy, n ), r2 = cross( n, sx );
  float det = dot( sx, r1 );
  vec3 slope = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 ) * strength, bent = abs( det ) * n - slope;
  return normalize( bent );
}`;

/**
 * Everything people are made of, told apart by `uv.x` (`FABRIC` in humanForms.ts): cloth with a weave
 * and creases, denim, skin with pores, a face with lips and brows, hair in strands, wet eyes. All of
 * it is worked out per pixel from the resting shape, so it stays sharp however close you come.
 */
export function personMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  material.customProgramCacheKey = () => 'person';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tfNoise = bodyUniforms.tfNoise;
    shader.uniforms.uUfTime = bodyUniforms.uUfTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest; varying vec3 vFab; uniform float uUfTime;
// Only heads carry this: breadth of the jaw, fullness of the cheeks, length of the chin, and 1 + size of the nose.
attribute vec4 aLook;
#if ! defined( USE_INSTANCING ) && ! defined( USE_SKINNING )
attribute vec3 aRest;
#endif`)
      .replace('#include <color_vertex>', `vColor = vec4( 1.0 );
#ifdef USE_INSTANCING_COLOR
vColor.rgb = instanceColor.rgb;
#endif
vColor.rgb = color.r > 3.0 ? color - 4.0 : color * vColor.rgb;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vRest = position; float who = float( gl_InstanceID ), hue = fract( aLook.x * 13.7 + aLook.y * 7.1 );
#ifdef USE_INSTANCING_COLOR
hue = fract( hue + instanceColor.r * 91.7 + instanceColor.b * 53.3 );
#endif
#elif defined( USE_SKINNING )
vRest = position; float who = modelMatrix[ 3 ].x, hue = fract( aLook.x * 13.7 + modelMatrix[ 3 ].x * 7.3 + modelMatrix[ 3 ].z * 3.1 );
#else
vRest = aRest; float who = modelMatrix[ 3 ].x, hue = fract( who * 7.3 + modelMatrix[ 3 ].z * 3.1 );
#endif
vFab = vec3( uv, hue );
{
  float low = smoothstep( 0.0, -0.085, vRest.y ) * smoothstep( -0.17, -0.115, vRest.y ), mid = exp( -pow( ( vRest.y + 0.035 ) / 0.034, 2.0 ) ), fore = smoothstep( 0.0, 0.05, vRest.z );
  float nose = exp( -pow( vRest.x / 0.016, 2.0 ) - pow( ( vRest.y + 0.018 ) / 0.02, 2.0 ) ) * smoothstep( 0.078, 0.098, vRest.z ) * ( aLook.w - 1.0 );
  transformed.x *= 1.0 + aLook.x * 0.13 * low + aLook.y * 0.09 * mid + nose * 0.3;
  transformed.y -= aLook.z * 0.011 * low * fore;
  transformed.z += nose * 0.0055 + aLook.z * 0.003 * low * fore + aLook.y * 0.003 * mid * fore;
}
if ( uv.y > 0.5 && uv.x > 0.5 && uv.x < 4.5 ) {
  // Lids drop for a tenth of a second every few seconds, each pair in its own time.
  float t = fract( uUfTime / 4.3 + who * 0.381 ), shut = smoothstep( 0.0, 0.012, t ) * smoothstep( 0.04, 0.02, t ) * 0.6;
  #if defined( USE_INSTANCING ) || defined( USE_SKINNING )
  vec3 hub = vec3( sign( position.x ) * 0.0312, 0.0085, 0.066 ), d = position - hub;
  transformed.yz = hub.yz + vec2( d.y * cos( shut ) - d.z * sin( shut ), d.y * sin( shut ) + d.z * cos( shut ) );
  #endif
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest; varying vec3 vFab; uniform sampler2D tfNoise;
${RELIEF}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
int fab = int( vFab.x + 0.5 );
float px = length( fwidth( vRest ) ), near1 = smoothstep( 0.0016, 0.0005, px ), near2 = smoothstep( 0.012, 0.003, px ), bump = 0.0, shine = 0.8, soft = 0.0;
vec3 gn = abs( cross( dFdx( vRest ), dFdy( vRest ) ) ); gn = pow( gn / ( length( gn ) + 1e-12 ), vec3( 4.0 ) ); gn /= gn.x + gn.y + gn.z;
#define LOOK( s ) ( texture2D( tfNoise, vRest.zy * ( s ) ) * gn.x + texture2D( tfNoise, vRest.xz * ( s ) ) * gn.y + texture2D( tfNoise, vRest.xy * ( s ) ) * gn.z )
if ( fab == 0 || fab == 5 ) {
  vec4 n1 = LOOK( 1.7 ), n2 = LOOK( 9.0 );
  float across = gn.x > gn.z ? vRest.z : vRest.x, thread = fab == 5 ? sin( ( across + vRest.y ) * 3600.0 ) : sin( across * 3000.0 ) * sin( vRest.y * 3000.0 );
  diffuseColor.rgb *= 0.86 + 0.28 * n1.r + ( n2.g - 0.5 ) * ( fab == 5 ? 0.3 : 0.14 ) * near2;
  if ( fab == 5 ) diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.015, smoothstep( 0.5, 0.75, n1.b ) * 0.35 );
  diffuseColor.rgb *= 1.0 + thread * 0.16 * near1;
  bump = ( n1.g * 0.010 + n2.r * 0.0016 ) * near2 + thread * 0.00012 * near1;
  shine = 0.86 - n2.b * 0.1;
  if ( vFab.y > 0.5 && vRest.z > 0.02 ) {
    // The jacket's V, with shirt, tie, lapels and front edge.
    float side = abs( vRest.x ), v = 0.018 + ( vRest.y - 0.2 ) * 0.24, w = max( px, 0.0006 ), up = step( 0.2, vRest.y );
    float shirt = up * smoothstep( w, -w, side - v ), knot = smoothstep( 0.505, 0.515, vRest.y ), tie = smoothstep( w, -w, side - mix( 0.012 + ( 0.52 - vRest.y ) * 0.04, 0.017, knot ) );
    vec3 silk = 0.5 + 0.5 * cos( 6.2832 * ( vFab.z * 3.0 + vec3( 0.0, 0.33, 0.67 ) ) ); silk = silk * silk * 0.16 + 0.012; silk *= 0.8 + 0.5 * step( 0.6, fract( ( vRest.x + vRest.y ) * 42.0 ) );
    float lapel = up * smoothstep( w, -w, side - v - 0.036 ) * ( 1.0 - shirt );
    diffuseColor.rgb *= 1.0 + lapel * 0.22 - up * 0.6 * smoothstep( 0.0022, 0.0, abs( side - v - 0.036 ) ) - ( 1.0 - up ) * 0.6 * smoothstep( 0.0025, 0.0, abs( vRest.x - 0.012 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.72, 0.71, 0.68 ) * ( 0.86 + 0.2 * n1.r ), silk, tie ) * ( 1.0 - 0.45 * smoothstep( 0.012, 0.0, v - side ) ), shirt );
    shine = mix( shine, mix( 0.8, 0.42, tie ), shirt );
  }
} else if ( fab == 1 || fab == 6 ) {
  vec4 n1 = LOOK( 5.0 ), n2 = LOOK( 34.0 );
  soft = 1.0;
  vec3 base = diffuseColor.rgb;
  diffuseColor.rgb *= mix( vec3( 1.02, 0.985, 0.97 ), vec3( 0.99, 1.0, 1.0 ), n1.r );
  diffuseColor.rgb *= 1.0 + ( n2.g - 0.5 ) * 0.07 * near2;
  bump = n2.r * 0.00022 * near2;
  shine = 0.52 + n1.g * 0.12;
  if ( fab == 6 ) {
    vec3 p = vRest; float side = abs( p.x ), front = smoothstep( 0.045, 0.06, p.z ), she = vFab.y;
    // Warmer where the blood runs close: cheeks, nose, chin and ears.
    float warm = exp( -dot( vec2( side - 0.036, p.y + 0.026 ), vec2( side - 0.036, p.y + 0.026 ) ) * 2200.0 ) + exp( -dot( vec2( side, p.y + 0.027 ), vec2( side, p.y + 0.027 ) ) * 5000.0 );
    diffuseColor.rgb = mix( diffuseColor.rgb, base * vec3( 1.06, 0.82, 0.79 ), clamp( warm, 0.0, 1.0 ) * front * 0.42 );
    // Shade in the hollows about the eyes.
    float hollow = exp( -( pow( ( side - 0.0305 ) / 0.019, 2.0 ) + pow( ( p.y - 0.009 ) / 0.014, 2.0 ) ) );
    diffuseColor.rgb *= 1.0 - vec3( 0.03, 0.08, 0.08 ) * hollow * front;
    if ( she < 0.5 ) {
      // A clean shave, stubble or a full beard.
      float line = p.y - side * 0.42 + ( n2.b - 0.5 ) * 0.008, jaw = smoothstep( -0.048, -0.056, line ) * smoothstep( -0.128, -0.108, p.y ) * smoothstep( -0.012, 0.004, p.z ) + front * smoothstep( 0.0065, 0.004, abs( p.y + 0.0505 ) ) * step( side, 0.026 );
      float grown = smoothstep( 0.6, 0.72, vFab.z ), dots = texture2D( tfNoise, vec2( atan( p.x, p.z ) * 3.0, p.y * 9.0 ) ).b, whisk = 0.6 + 0.8 * texture2D( tfNoise, vec2( atan( p.x, p.z ) * 11.0, p.y * 5.0 ) ).g;
      jaw = clamp( jaw, 0.0, 1.0 );
      diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - jaw * 0.13 * ( 0.7 + 0.6 * dots ) ), base * base * vec3( 0.2, 0.17, 0.15 ) * whisk + 0.004, jaw * grown * 0.9 );
      bump += jaw * grown * whisk * 0.0006 * near2;
    }
    // Lips, with the line between them.
    float my = p.y + 0.0672 - side * side * 3.4, u = side / 0.0222, bow = 0.0088 + she * 0.0012 - 0.0022 * exp( -side * side * 60000.0 );
    float lip = front * smoothstep( 0.0014, 0.0, my - bow * ( 1.0 - u * u ) ) * smoothstep( 0.0014, 0.0, -my - ( 0.0105 + she * 0.0015 ) * ( 1.0 - u * u ) ) * step( u, 1.0 );
    diffuseColor.rgb = mix( diffuseColor.rgb, base * mix( vec3( 0.88, 0.6, 0.56 ), vec3( 0.9, 0.42, 0.42 ), she * vFab.z ), lip * 0.9 );
    diffuseColor.rgb *= 1.0 - 0.55 * front * smoothstep( 0.0011, 0.0002, abs( my ) ) * smoothstep( 1.06, 0.9, u );
    shine = mix( shine, 0.36, lip ); bump += lip * sin( p.x * 2600.0 ) * 0.00008 * near1;
    // Brows, hair by hair.
    float t = clamp( ( side - 0.0125 ) / 0.037, 0.0, 1.0 ), arch = 0.0315 + ( 1.0 - t ) * 0.0016 + she * 0.0016 + ( 0.0034 + she * 0.0024 ) * sin( t * 2.4 ), thick = mix( 0.0038, 0.0023, she ) * ( 1.0 - 0.75 * t * t );
    float hairs = 0.62 + 0.38 * sin( ( side * 1.0 - p.y * 0.8 ) * 5200.0 + n2.r * 6.0 );
    float brow = front * smoothstep( thick, thick * 0.35, abs( p.y - arch ) ) * smoothstep( 0.0095, 0.014, side ) * smoothstep( 0.052, 0.046, side );
    diffuseColor.rgb = mix( diffuseColor.rgb, base * base * 0.12 + 0.004, brow * mix( 0.75, hairs, near1 ) );
    bump += brow * hairs * 0.0002 * near1;
  }
} else if ( fab == 2 ) {
  float a = atan( vRest.x, vRest.z + 0.014 ), lock = texture2D( tfNoise, vec2( a * 0.55, vRest.y * 0.7 ) ).r, strand = texture2D( tfNoise, vec2( a * 5.0 + lock * 0.4, vRest.y * 1.5 ) ).g, fine = texture2D( tfNoise, vec2( a * 19.0 + lock, vRest.y * 3.0 ) ).b;
  diffuseColor.rgb *= 0.62 + 0.42 * lock + ( strand - 0.4 ) * 0.75 * near2 + ( fine - 0.5 ) * 0.6 * near1;
  diffuseColor.rgb = max( diffuseColor.rgb, 0.0 );
  bump = ( strand * 0.0019 * near2 + fine * 0.0007 * near1 );
  shine = 0.5 - strand * 0.12;
} else if ( fab == 3 ) {
  vec4 n1 = LOOK( 6.0 ); diffuseColor.rgb *= 0.86 + 0.28 * n1.r; bump = n1.g * 0.0009 * near2; shine = 0.34 + n1.b * 0.3;
} else { shine = 0.05; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( shine, 0.04, 1.0 );')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif ( near2 > 0.0 ) normal = relief( normal, bump, 1.0 );')
      // Light goes a little way into skin and comes out redder, past where the shade begins.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
if ( soft > 0.0 ) { float to = dot( normal, directionalLights[ 0 ].direction ), past = clamp( ( to + 0.4 ) / 1.4, 0.0, 1.0 ) - clamp( to, 0.0, 1.0 );
  reflectedLight.indirectDiffuse += directionalLights[ 0 ].color * diffuseColor.rgb * vec3( 1.0, 0.42, 0.3 ) * past * 0.09; }
#endif`);
  };
  return material;
}

import * as THREE from 'three';

/**
 * Global shading core shared by every material in the world.
 *
 * Three's fog, tone mapping and projection chunks are replaced once, before any program is
 * compiled, so height fog, sun in-scattering and colour grading run inside the normal forward
 * pass. That matters on Quest: a WebXR frame has no cheap place for full-screen passes, and this
 * needs none.
 *
 * Uniform values are deliberately plain `{x, y, z, w}` objects. Three deep-clones uniforms per
 * material but copies plain objects by reference, so one write here reaches every material.
 */
interface Vec4Like { x: number; y: number; z: number; w: number }
const v4 = (x = 0, y = 0, z = 0, w = 0): Vec4Like => ({ x, y, z, w });

export const coreUniforms = {
  /** xyz: direction to the sun, w: forward-scattering strength */
  tfSun: { value: v4(0.6, 0.35, 0.7, 0.6) },
  /** rgb: linear sunlight colour in haze */
  tfSunColor: { value: v4(1, 0.8, 0.6, 0) },
  /** rgb: haze colour toward the horizon, w: distance at which streamed land ends (0: never) */
  tfHazeLow: { value: v4(0.55, 0.62, 0.72, 0) },
  /** rgb: haze colour looking up/down through the air column, w: how fully haze hides that edge */
  tfHazeHigh: { value: v4(0.25, 0.4, 0.68, 0) },
  /** x: ground fog density, y: height falloff, z: ground level, w: uniform aerial density */
  tfFog: { value: v4(0.0004, 0.012, 0, 0.0001) },
  /** x: enabled, y: contrast, z: saturation, w: vibrance/highlight roll-off */
  tfGrade: { value: v4(1, 1.06, 1.08, 0.25) },
  /** rgb: tint pushed into shadows, w: 1 while the headset's glow reads the alpha channel */
  tfShadowTint: { value: v4(0, 0, 0, 0) },
  /** Where two worlds grind together (incursion.ts). x: height of the plane, y: how ragged, z: how hot, w: 1 while it matters */
  tfCrush: { value: v4(0, 0, 0, 0) },
  /** rgb: multiplier applied to highlights */
  tfHighlightTint: { value: v4(1, 1, 1, 0) },
};

export const CORE_FOG_GLSL = /* glsl */ `
#ifndef TF_FOG_FN
#define TF_FOG_FN
uniform vec4 tfSun;
uniform vec4 tfSunColor;
uniform vec4 tfHazeLow;
uniform vec4 tfHazeHigh;
uniform vec4 tfFog;
vec3 tfHazeColor( vec3 dir ) {
  float mu = max( dot( dir, tfSun.xyz ), 0.0 );
  float m2 = mu * mu, m8 = m2 * m2 * m2 * m2;
  float up = clamp( abs( dir.y ) * 1.6, 0.0, 1.0 );
  return mix( tfHazeLow.rgb, tfHazeHigh.rgb, up * ( 2.0 - up ) * 0.75 )
    + tfSunColor.rgb * ( m2 * 0.10 + m8 * 0.55 ) * tfSun.w;
}
// Closed-form integral of exponential height fog along the view ray.
vec3 tfApplyFog( vec3 color, vec3 worldPos ) {
  vec3 ray = worldPos - cameraPosition;
  float len = length( ray );
  vec3 dir = ray / max( len, 1e-4 );
  float slope = ray.y * tfFog.y;
  float column = abs( slope ) > 1e-3 ? ( 1.0 - exp( -clamp( slope, -30.0, 30.0 ) ) ) / slope : 1.0;
  float ground = tfFog.x * exp( -clamp( ( cameraPosition.y - tfFog.z ) * tfFog.y, -1.0, 40.0 ) );
  float transmittance = exp( -min( len * ( ground * column + tfFog.w ), 40.0 ) );
  // Land is only streamed so far; let the air close over it before it runs out.
  if ( tfHazeLow.w > 0.0 ) transmittance *= 1.0 - tfHazeHigh.w * smoothstep( tfHazeLow.w * 0.62, tfHazeLow.w * 0.97, length( ray.xz ) );
  return mix( tfHazeColor( dir ), color, transmittance );
}
#endif
`;

const CORE_TONEMAP_GLSL = /* glsl */ `
uniform vec4 tfGrade;
uniform vec4 tfShadowTint;
uniform vec4 tfHighlightTint;
vec3 CustomToneMapping( vec3 color ) {
  color = max( color * toneMappingExposure, vec3( 0.0 ) );
  bool graded = tfGrade.x > 0.5;
  if ( graded ) color = 0.18 * pow( color / 0.18 + 1e-5, vec3( tfGrade.y ) );
  // Filmic curve on a partially luminance-preserving signal, so saturated lights roll off
  // to white instead of clipping to neon primaries.
  float peak = max( color.r, max( color.g, color.b ) );
  color = mix( color, vec3( peak ), smoothstep( 1.0, 9.0, peak ) * ( graded ? tfGrade.w : 0.0 ) );
  color = ( color * ( 2.51 * color + 0.03 ) ) / ( color * ( 2.43 * color + 0.59 ) + 0.14 );
  if ( graded ) {
    float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
    float shadow = ( 1.0 - l ) * ( 1.0 - l );
    color = mix( vec3( l ), color, tfGrade.z );
    color = color * mix( vec3( 1.0 ), tfHighlightTint.rgb, smoothstep( 0.15, 0.85, l ) ) + tfShadowTint.rgb * shadow;
  }
  return clamp( color, 0.0, 1.0 );
}
`;

/** Subtle planetary curvature for far terrain, opted into with the TF_CURVE define. */
export const CURVATURE_GLSL = /* glsl */ `
#ifdef TF_CURVE
if ( cameraPosition.y > 240.0 && mvPosition.z < -1000.0 ) {
  vec3 tfRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
  float tfFar = max( length( tfRel.xz ) - 1680.0, 0.0 );
  mvPosition.xyz -= mat3( viewMatrix )[ 1 ] * ( tfFar * tfFar * 0.0000048 * smoothstep( 240.0, 2800.0, cameraPosition.y ) );
}
#endif
`;

/** Presses whatever stands past the plane down to it; a mirrored object hangs from the other side. */
const CRUSH_GLSL = /* glsl */ `
float tfCrushed = 0.0;
if ( tfCrush.w > 0.5 ) {
  vec3 tfRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
  vec3 tfAt = tfRel + cameraPosition;
  float tfSide = modelMatrix[ 1 ][ 1 ] < 0.0 ? -1.0 : 1.0;
  float tfRag = fract( sin( dot( floor( tfAt.xz * 0.23 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float tfOver = ( tfAt.y - tfCrush.x ) * tfSide + tfRag * tfCrush.y;
  // What the viewer holds or wears is left alone.
  if ( tfOver > 0.0 && dot( tfRel, tfRel ) > 36.0 ) {
    tfCrushed = tfOver;
    tfRel.y -= tfOver * tfSide;
    tfRel.xz += ( vec2( tfRag, fract( tfRag * 7.31 ) ) - 0.5 ) * min( tfOver, 5.0 );
    mvPosition.xyz = mat3( viewMatrix ) * tfRel;
  }
}
`;

/** Append to raw ShaderMaterials authored in display space so they share the output transform. */
export const LEGACY_OUTPUT_GLSL = /* glsl */ `
  gl_FragColor.rgb = gl_FragColor.rgb * gl_FragColor.rgb * 1.15;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

/**
 * Depth inside a flat surface, for materials given `defines.TF_RELIEF` (metres from the lowest
 * point to the highest) and a surface map. The view ray is walked down through the height field,
 * then everything after this chunk reads its textures where the ray landed.
 */
const RELIEF_GLSL = /* glsl */ `
#ifdef TF_RELIEF
 vec2 tfFlatUv = vNormalMapUv, tfColorUv = vMapUv, tfReliefUv = vNormalMapUv;
 {
  float dist = length( vViewPosition );
  float near = 1.0 - smoothstep( 9.0, 20.0, dist );
  #ifdef TF_RELIEF_MASK
  near *= TF_RELIEF_MASK;
  #endif
  vec2 dx = dFdx( tfFlatUv ), dy = dFdy( tfFlatUv );
  vec3 px = dFdx( vViewPosition ), py = dFdy( vViewPosition );
  if ( near > 0.0 ) {
   // How far the texture slides per metre moved along any direction across the surface.
   vec3 n = normalize( cross( px, py ) ), a = cross( py, n ), b = cross( n, px );
   float det = dot( px, a );
   vec3 gu = -( a * dx.x + b * dy.x ) / det, gv = -( a * dx.y + b * dy.y ) / det;
   vec3 v = vViewPosition / dist;
   float facing = max( abs( dot( n, v ) ), 0.22 );
   float steps = mix( 12.0, 6.0, smoothstep( 3.0, 14.0, dist ) );
   vec2 stride = -vec2( dot( gu, v ), dot( gv, v ) ) / facing * float( TF_RELIEF ) * near / steps;
   float level = 1.0, h = textureGrad( normalMap, tfReliefUv, dx, dy ).b, wasLevel = 1.0, was = h;
   for ( int i = 0; i < 12; i++ ) {
    if ( h >= level ) break;
    wasLevel = level; was = h;
    tfReliefUv += stride; level -= 1.0 / steps;
    h = textureGrad( normalMap, tfReliefUv, dx, dy ).b;
   }
   float under = h - level, over = wasLevel - was;
   tfReliefUv -= stride * clamp( under / max( under + over, 1e-4 ), 0.0, 1.0 );
   level = textureGrad( normalMap, tfReliefUv, dx, dy ).b;
   float shade = mix( 1.0, 0.62 + 0.38 * level, near );
   #ifdef USE_FOG
   // Bumps throw their own small shadows.
   vec3 sun = ( viewMatrix * vec4( tfSun.xyz, 0.0 ) ).xyz;
   vec2 toSun = vec2( dot( gu, sun ), dot( gv, sun ) ) / max( abs( dot( n, sun ) ), 0.25 ) * float( TF_RELIEF ) * 0.6;
   float block = 0.0;
   for ( int i = 1; i <= 4; i++ ) {
    float t = float( i ) * 0.25;
    block = max( block, textureGrad( normalMap, tfReliefUv + toSun * t, dx, dy ).b - level - t * 0.6 );
   }
   shade *= 1.0 - smoothstep( 0.02, 0.24, block ) * 0.5 * near;
   #endif
   diffuseColor.rgb *= shade;
   // The colour map may be tiled at another scale.
   mat2 toMap = mat2( dFdx( tfColorUv ), dFdy( tfColorUv ) );
   mat2 flat2 = mat2( dx, dy );
   float size = determinant( flat2 );
   if ( abs( size ) > 1e-20 ) tfColorUv += toMap * ( inverse( flat2 ) * ( tfReliefUv - tfFlatUv ) );
  }
 }
 #define vMapUv tfColorUv
 #define vNormalMapUv tfReliefUv
#endif
`;

let installed = false;

export function installRenderCore(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;

  chunk.common = `${chunk.common}\n#ifndef TF_CRUSH_PARS\n#define TF_CRUSH_PARS\nuniform vec4 tfCrush;\n#endif`;
  chunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vTfWorld;\n#endif';
  chunk.fog_vertex =
    '#ifdef USE_FOG\n vTfWorld = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif';
  chunk.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vTfWorld;\n${CORE_FOG_GLSL}\n#endif`;
  // Stock three fogs after sRGB encoding. Haze is light, so it belongs before tone mapping.
  chunk.fog_fragment = '';
  chunk.tonemapping_fragment =
    // Broken walls are sooty near the plane and still glow along it.
    '#if defined( USE_FOG ) && defined( STANDARD )\n if ( tfCrush.w > 0.5 ) {\n  float tfGap = abs( vTfWorld.y - tfCrush.x + tfCrush.y * 0.5 ) - tfCrush.y * 0.4;\n  vec3 q = vTfWorld * 0.9 + 1.7 * sin( vTfWorld.zxy * 0.37 );\n  float ember = ( sin( q.x + 1.9 * sin( q.y * 1.3 ) ) * sin( q.y + 1.3 * sin( q.z * 1.7 ) ) * sin( q.z + 1.6 * sin( q.x * 0.9 ) ) ) * 0.5 + 0.5;\n  ember *= smoothstep( 2.5, 8.0, vTfWorld.y );\n  gl_FragColor.rgb *= mix( 0.3, 1.0, max( smoothstep( 0.0, 38.0, tfGap ), smoothstep( 4.0, 0.0, vTfWorld.y ) ) );\n  gl_FragColor.rgb += vec3( 4.0, 0.85, 0.1 ) * tfCrush.z * exp( -max( tfGap, 0.0 ) / 3.5 ) * smoothstep( 0.6, 0.9, ember );\n }\n#endif\n' +
    '#ifdef USE_FOG\n gl_FragColor.rgb = tfApplyFog( gl_FragColor.rgb, vTfWorld );\n#endif\n' +
    // Straight to the display: how far past white goes into alpha, for the headset's glow (headsetGlow.ts).
    '#if defined( TONE_MAPPING ) && defined( OPAQUE )\n float tfPeak = max( gl_FragColor.r, max( gl_FragColor.g, gl_FragColor.b ) ) * toneMappingExposure;\n if ( tfShadowTint.w > 0.5 && tfPeak > 0.9 ) gl_FragColor.a = 0.7 - 0.7 * smoothstep( 0.9, 2.2, tfPeak ) * min( tfPeak, 8.0 ) / 8.0;\n#endif\n' + chunk.tonemapping_fragment;

  chunk.tonemapping_pars_fragment = chunk.tonemapping_pars_fragment.replace(
    /vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/,
    CORE_TONEMAP_GLSL
  );
  if (!chunk.tonemapping_pars_fragment.includes('tfGrade')) {
    throw new Error('renderCore: three.js tone-mapping chunk changed; colour grading could not be installed');
  }
  // Shadows cover a moving box around the viewer; fade them out before its edge.
  const lit = 'return mix( 1.0, shadow, shadowIntensity );';
  if (!chunk.shadowmap_pars_fragment.includes(lit)) throw new Error('renderCore: three.js shadow chunk changed');
  chunk.shadowmap_pars_fragment = chunk.shadowmap_pars_fragment.replace(
    lit,
    `vec2 tfEdge = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
    return mix( 1.0, shadow, shadowIntensity * clamp( min( tfEdge.x, tfEdge.y ) * 9.0, 0.0, 1.0 ) );`
  );
  chunk.project_vertex = chunk.project_vertex.replace(
    'gl_Position = projectionMatrix * mvPosition;',
    `${CURVATURE_GLSL}\n${CRUSH_GLSL}\ngl_Position = projectionMatrix * mvPosition;`
  );

  // Surface maps carry slope, height and roughness together; see surfaceTextures.ts.
  const swap = (name: string, from: string, to: string) => {
    if (!chunk[name].includes(from)) throw new Error(`renderCore: three.js ${name} changed`);
    chunk[name] = chunk[name].replace(from, to);
  };
  chunk.roughnessmap_fragment += `
#ifdef USE_NORMALMAP_TANGENTSPACE
 #define TF_SURFACE
 vec4 tfSurface = texture2D( normalMap, vNormalMapUv );
 roughnessFactor = clamp( roughnessFactor + ( tfSurface.a - 0.5 ) * 0.75, 0.04, 1.0 );
#endif
`;
  swap('normal_fragment_maps', 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `
#ifndef TF_SURFACE
 vec4 tfSurface = texture2D( normalMap, vNormalMapUv );
#endif
 vec3 mapN = vec3( tfSurface.xy * 2.0 - 1.0, 0.0 );
 mapN.z = sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) );
`);
  swap('normal_fragment_begin', `#if defined( USE_NORMALMAP )
			vNormalMapUv`, `#if defined( TF_RELIEF )
			tfFlatUv
		#elif defined( USE_NORMALMAP )
			vNormalMapUv`);
  chunk.clipping_planes_fragment += RELIEF_GLSL;

  for (const lib of Object.values(THREE.ShaderLib)) Object.assign(lib.uniforms, coreUniforms);
}

export function setCoreColor(target: { value: Vec4Like }, c: THREE.Color, scale = 1): void {
  target.value.x = c.r * scale;
  target.value.y = c.g * scale;
  target.value.z = c.b * scale;
}

export type GradeLook = 'natural' | 'cinematic' | 'vivid' | 'off';

/** Base looks; time of day and weather are layered on top in the atmosphere system. */
export function applyGradeLook(look: GradeLook, night: number, golden: number, gloom: number): void {
  const g = coreUniforms.tfGrade.value;
  const s = coreUniforms.tfShadowTint.value;
  const h = coreUniforms.tfHighlightTint.value;
  g.x = look === 'off' ? 0 : 1;
  const k = look === 'cinematic' ? 1 : look === 'vivid' ? 0.55 : 0.3;
  g.y = (look === 'cinematic' ? 1.1 : look === 'vivid' ? 1.08 : 1.03) - gloom * 0.03;
  g.z = (look === 'cinematic' ? 1.02 : look === 'vivid' ? 1.22 : 1.05) - gloom * 0.18 - night * 0.06;
  g.w = 0.45;
  // Teal/blue shadows against warm highlights, strongest at golden hour and night.
  const cool = k * (0.4 + golden * 0.6 + night * 0.7);
  s.x = -0.006 * cool;
  s.y = 0.004 * cool;
  s.z = 0.009 * cool;
  h.x = 1 + k * (0.02 + golden * 0.05) - night * 0.02;
  h.y = 1 + k * golden * 0.01;
  h.z = 1 - k * (0.02 + golden * 0.07) + gloom * 0.03;
}

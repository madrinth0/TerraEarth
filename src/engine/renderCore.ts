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
  /** rgb: tint pushed into shadows */
  tfShadowTint: { value: v4(0, 0, 0, 0) },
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

/** Append to raw ShaderMaterials authored in display space so they share the output transform. */
export const LEGACY_OUTPUT_GLSL = /* glsl */ `
  gl_FragColor.rgb = gl_FragColor.rgb * gl_FragColor.rgb * 1.15;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

let installed = false;

export function installRenderCore(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;

  chunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vTfWorld;\n#endif';
  chunk.fog_vertex =
    '#ifdef USE_FOG\n vTfWorld = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif';
  chunk.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vTfWorld;\n${CORE_FOG_GLSL}\n#endif`;
  // Stock three fogs after sRGB encoding. Haze is light, so it belongs before tone mapping.
  chunk.fog_fragment = '';
  chunk.tonemapping_fragment =
    '#ifdef USE_FOG\n gl_FragColor.rgb = tfApplyFog( gl_FragColor.rgb, vTfWorld );\n#endif\n' + chunk.tonemapping_fragment;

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
    `${CURVATURE_GLSL}\ngl_Position = projectionMatrix * mvPosition;`
  );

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

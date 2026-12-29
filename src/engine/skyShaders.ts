import { CORE_FOG_GLSL } from './renderCore';

export const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = position;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( position, 1.0 );
  gl_Position.z = gl_Position.w * 0.999999;
}
`;

/** Scattering-shaped sky with sunlit cloud layers sampled from a tiling noise texture. */
export const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSunDir, uZenithColor, uHorizonColor, uGroundColor;
uniform float uSunDiskMask, uNightFactor, uSpaceFactor, uOvercast, uTurbidity, uScatterStrength, uCameraAltitude, uLightning, uTime, uCloudCover, uAirBlue, uAir;
uniform vec3 uCloudLit, uCloudShade;
uniform sampler2D uNoise;
uniform float uCapture;
varying vec3 vWorldDir;

${CORE_FOG_GLSL}
float cloudShape( vec2 p, float cover ) {
  vec4 a = texture2D( uNoise, p * 0.11 );
  vec4 b = texture2D( uNoise, p * 0.43 + 0.37 );
  float c = texture2D( uNoise, p * 1.9 + 0.11 ).b;
  float n = a.r * 0.58 + b.g * 0.29 + c * 0.13;
  return smoothstep( 1.0 - cover, 1.0 - cover + 0.34, n );
}
float starHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ) * 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }

void main() {
  vec3 dir = normalize( vWorldDir );
  float mu = clamp( dot( dir, uSunDir ), -1.0, 1.0 );
  float up = max( dir.y, 0.0 );
  float thin = clamp( log( 1.0 + max( 0.0, uCameraAltitude ) / 180.0 ) / 5.63, 0.0, 1.0 );
  float day = 1.0 - uNightFactor;

  // Orange blended straight into blue turns mauve; real skies pass through a pale band instead.
  float lowSun = clamp( 1.0 - abs( uSunDir.y - 0.10 ) * 3.6, 0.0, 1.0 ) * uAirBlue * ( 1.0 - uNightFactor );
  float glow01 = dot( uHorizonColor, vec3( 0.30, 0.59, 0.11 ) );
  vec3 pale = mix( mix( uHorizonColor, uZenithColor, 0.5 ), glow01 * vec3( 0.80, 0.98, 1.24 ), lowSun );
  float climb = pow( up, mix( 0.55, 0.36, thin ) );
  vec3 sky = climb < 0.34 ? mix( uHorizonColor, pale, climb / 0.34 ) : mix( pale, uZenithColor, ( climb - 0.34 ) / 0.66 );
  // Warm band that hugs the horizon beneath a low sun, and the cool anti-solar belt opposite it.
  float low = clamp( 1.0 - abs( uSunDir.y - 0.10 ) * 3.6, 0.0, 1.0 ) * uAir;
  float band = exp( -up * 7.0 );
  sky += vec3( 1.0, 0.40, 0.13 ) * band * pow( mu * 0.5 + 0.5, 3.0 ) * low * 0.75 * uScatterStrength;
  sky += vec3( 0.30, 0.14, 0.26 ) * exp( -abs( dir.y - 0.12 ) * 11.0 ) * pow( max( -mu, 0.0 ), 2.0 ) * low * 0.5;
  sky = mix( sky, uZenithColor * 0.16, thin * smoothstep( 0.02, 0.6, up ) * 0.8 );
  vec3 deck = mix( vec3( 0.30, 0.33, 0.37 ), vec3( 0.012, 0.015, 0.024 ), uNightFactor );
  sky = mix( sky, deck * ( 0.75 + 0.5 * band ), uOvercast * 0.85 );

  vec3 sunTint = mix( vec3( 1.0, 0.52, 0.22 ), vec3( 1.0, 0.95, 0.86 ), max( clamp( uSunDir.y * 2.6, 0.0, 1.0 ), 1.0 - uAir ) );
  float g = 0.76, glow = ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * mu, 1.5 );
  float clear = ( 1.0 - uOvercast * 0.92 ) * day;
  sky += sunTint * glow * 0.030 * uAir * ( 0.6 + 0.4 * uTurbidity ) * clear;
  float disk = smoothstep( 0.99985, 0.99995, mu ) * 38.0 + pow( max( mu, 0.0 ), 900.0 ) * 1.6;
  sky += sunTint * disk * clear * uSunDiskMask;

  // Nothing overhead but space: only the sun, the stars and a faint lens glow remain.
  sky = mix( ( sunTint * disk * day * uSunDiskMask + 0.0016 ), sky, uAir );

  float starVis = max( uNightFactor * ( 1.0 - uOvercast ), uSpaceFactor );
  if ( starVis > 0.05 && dir.y > -0.05 ) {
    vec3 sd = dir * 210.0, cell = floor( sd );
    float s = starHash( cell );
    float point = smoothstep( 0.34, 0.0, length( fract( sd ) - 0.5 ) );
    sky += mix( vec3( 1.0, 0.82, 0.66 ), vec3( 0.72, 0.84, 1.0 ), fract( s * 91.0 ) ) * step( 0.988, s ) * point * starVis * smoothstep( 0.0, 0.22, dir.y ) * ( 0.4 + 2.4 * fract( s * 517.0 ) );
    // Moon opposite the sun.
    vec3 moon = normalize( vec3( -uSunDir.x, 0.62, -uSunDir.z ) );
    float md = dot( dir, moon );
    sky += vec3( 0.82, 0.88, 1.0 ) * ( smoothstep( 0.99972, 0.99980, md ) * 2.6 + pow( max( md, 0.0 ), 420.0 ) * 0.09 ) * uNightFactor * ( 1.0 - uOvercast );
  }

  // Cloud deck: planar projection with two sunward density taps for self-shadowing.
  float below = smoothstep( 2300.0, 900.0, uCameraAltitude );
  if ( dir.y > 0.015 && uCloudCover > 0.01 && below > 0.0 ) {
    float t = 1.0 / ( dir.y + 0.10 );
    vec2 p = dir.xz * t * 1.25 + vec2( uTime * 0.0021, uTime * 0.0009 );
    float d = cloudShape( p, uCloudCover );
    if ( d > 0.004 ) {
      vec2 s = uSunDir.xz * 0.16 / ( abs( uSunDir.y ) + 0.35 );
      float occl = cloudShape( p + s, uCloudCover ) * 0.6 + cloudShape( p + s * 2.2, uCloudCover ) * 0.4;
      float light = exp( -occl * 1.9 ) * ( 0.55 + 0.45 * ( 1.0 - d ) );
      vec3 c = mix( uCloudShade, uCloudLit, light );
      c += sunTint * pow( max( mu, 0.0 ), 10.0 ) * ( 1.0 - d ) * 1.4 * clear;
      c += vec3( 0.7, 0.8, 1.0 ) * uLightning * d;
      float fade = smoothstep( 0.015, 0.20, dir.y ) * below;
      sky = mix( sky, c, d * fade * 0.96 );
    }
  }
  sky += vec3( 0.55, 0.7, 1.0 ) * uLightning * 0.35 * smoothstep( -0.05, 0.4, dir.y );
  // Past the last land there is only more air; reflections and airless worlds see ground instead.
  vec3 under = mix( uGroundColor, tfHazeColor( dir ), uAir * ( 1.0 - uCapture ) );
  sky = mix( sky, under, uAir * ( 1.0 - uCapture ) > 0.5 ? smoothstep( 0.035, -0.012, dir.y ) : smoothstep( 0.0, -0.10, dir.y ) );
  sky = mix( sky, vec3( 0.0015, 0.002, 0.005 ) + max( sky - 0.05, 0.0 ) * 0.02, uSpaceFactor );

  gl_FragColor = vec4( max( sky, 0.0 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const WATER_VERTEX_SHADER = /* glsl */ `
uniform float uTime, uWaveScale, uPatch;
uniform sampler2D tfWave;
uniform vec4 tfWaveWindow;
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  if ( uPatch > 0.5 ) wp.y += texture2D( tfWave, ( wp.xz - tfWaveWindow.xy ) / tfWaveWindow.z + 0.5 ).r;
  float near = smoothstep( 900.0, 200.0, distance( wp.xz, cameraPosition.xz ) );
  wp.y += ( sin( wp.x * 0.045 + uTime * 0.85 ) * 0.22 + cos( wp.z * 0.038 - uTime * 0.7 ) * 0.18 ) * uWaveScale * near;
  vWorldPos = wp.xyz;
  float far = max( distance( wp.xz, cameraPosition.xz ) - 1680.0, 0.0 );
  if ( cameraPosition.y > 240.0 ) wp.y -= far * far * 0.0000048 * smoothstep( 240.0, 2800.0, cameraPosition.y );
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WATER_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime, uNightFactor, uWaveScale, uRainIntensity;
uniform vec3 uSunDir, uHorizonColor, uZenithColor, uSunColor;
uniform sampler2D tfNoise;
uniform sampler2D tfReflMap;
uniform mat4 tfReflMatrix;
uniform vec2 tfReflPlane;
uniform sampler2D tfWave;
uniform vec4 tfWaveWindow;
uniform float uPatch;
uniform vec4 tfRings[ 8 ];
varying vec3 vWorldPos;
${CORE_FOG_GLSL}
vec2 slope( vec2 p, vec2 drift, float scale ) { return texture2D( tfNoise, p * scale + drift * uTime ).rg - 0.5; }

void main() {
  vec2 waveUv = ( vWorldPos.xz - tfWaveWindow.xy ) / tfWaveWindow.z + 0.5;
  vec2 fromMiddle = abs( waveUv - 0.5 );
  // The simulated patch lies in a hole in the open water.
  if ( uPatch < 0.5 && tfWaveWindow.w > 0.5 && max( fromMiddle.x, fromMiddle.y ) < 0.49 ) discard;
  vec3 ray = vWorldPos - cameraPosition;
  float dist = length( ray );
  vec3 V = -ray / max( dist, 0.001 );
  vec2 xz = vWorldPos.xz;
  float fine = exp( -dist * 0.006 ), mid = exp( -dist * 0.0014 );
  vec2 g = slope( xz, vec2( 0.006, 0.004 ), 0.0045 ) * 0.10
    + slope( xz.yx, vec2( -0.011, 0.008 ), 0.021 ) * 0.20 * mid
    + slope( xz, vec2( 0.021, -0.017 ), 0.083 ) * 0.22 * fine
    + slope( xz.yx, vec2( 0.05, 0.043 ), 0.31 ) * ( 0.12 + 0.35 * uRainIntensity ) * fine;
  g *= uWaveScale;
  float froth = 0.0;
  if ( uPatch > 0.5 ) {
    float px = 1.0 / 192.0;
    vec2 here = texture2D( tfWave, waveUv ).rg;
    g -= vec2( texture2D( tfWave, waveUv + vec2( px, 0.0 ) ).r - texture2D( tfWave, waveUv - vec2( px, 0.0 ) ).r,
      texture2D( tfWave, waveUv + vec2( 0.0, px ) ).r - texture2D( tfWave, waveUv - vec2( 0.0, px ) ).r ) * 192.0 / ( 2.0 * tfWaveWindow.z );
    froth = here.g;
    // Deep-water ripples: crests run at the phase speed and fade out at the front of a packet going half as fast.
    for ( int i = 0; i < 8; i ++ ) {
      vec4 ring = tfRings[ i ];
      if ( ring.w <= 0.0 ) continue;
      vec2 out2 = xz - ring.xy;
      float r = length( out2 ), k = 6.2832 / ring.w, w = sqrt( 9.8 * k );
      float wide = ring.w * ( 1.3 + 0.5 * ring.z ), off = ( r - 0.5 * w / k * ring.z - ring.w * 0.5 ) / wide;
      if ( abs( off ) > 2.5 ) continue;
      float steep = 0.55 * exp( -off * off - ring.z / ( 1.2 + ring.w ) ) / sqrt( 1.0 + r / ring.w * 0.35 );
      g -= out2 / max( r, 0.05 ) * steep * cos( k * r - w * ring.z ) * smoothstep( 260.0, 40.0, dist );
    }
  }
  vec3 N = normalize( vec3( g.x, 1.0, g.y ) );
  float NoV = max( dot( N, V ), 0.02 );
  // Waves turn towards a low eye, so choppy water never becomes a perfect mirror of the horizon:
  // with a mirror's fresnel a river seen along its surface vanished into the haze.
  float fresnel = 0.02 + 0.46 * pow( 1.0 - NoV, 4.0 );
  vec3 R = reflect( -V, N );
  R.y = abs( R.y ) + 0.16 * ( 1.0 - NoV );

  vec3 sky = mix( uHorizonColor, uZenithColor, pow( clamp( R.y, 0.0, 1.0 ), 0.45 ) );
  if ( tfReflPlane.y > 0.01 && abs( vWorldPos.y - tfReflPlane.x ) < 3.0 ) {
    vec4 rp = tfReflMatrix * vec4( vWorldPos.x, tfReflPlane.x, vWorldPos.z, 1.0 );
    vec2 uv = rp.xy / rp.w + g * vec2( 0.16, 0.34 );
    vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.06 ), uv ) * smoothstep( vec2( 0.0 ), vec2( 0.06 ), 1.0 - uv );
    sky = mix( sky, texture2D( tfReflMap, clamp( uv, 0.002, 0.998 ), 0.6 ).rgb, e.x * e.y * min( tfReflPlane.y, 1.0 ) );
  }
  float day = 1.0 - uNightFactor;
  float crest = clamp( 0.5 + ( g.x + g.y ) * 2.2, 0.0, 1.0 );
  vec3 body = mix( vec3( 0.006, 0.030, 0.045 ), vec3( 0.020, 0.105, 0.115 ), crest ) * mix( 0.05, 1.0, day );
  body += vec3( 0.02, 0.10, 0.09 ) * pow( max( dot( V, -uSunDir ), 0.0 ), 3.0 ) * crest * day;
  vec3 col = mix( body, sky, fresnel );
  vec3 H = normalize( uSunDir + V );
  float gloss = mix( 90.0, 700.0, fine );
  col += uSunColor * pow( max( dot( N, H ), 0.0 ), gloss ) * ( gloss + 8.0 ) * 0.0125 * day * step( 0.0, uSunDir.y );
  // Two scales at different angles, so the specks never line up into a grid.
  float foam = smoothstep( 0.36, 0.62, texture2D( tfNoise, xz * 0.05 + uTime * 0.01 ).a * texture2D( tfNoise, mat2( 0.8, 0.6, -0.6, 0.8 ) * xz * 0.0137 - uTime * 0.004 ).a ) * smoothstep( 1.1, 2.1, uWaveScale ) * mid;
  if ( froth > 0.01 ) {
    // Lace that opens into holes as it dies.
    float lace = texture2D( tfNoise, xz * 0.11 + g * 0.05 ).r * 0.6 + texture2D( tfNoise, xz * 0.43 ).g * 0.4;
    foam = max( foam, smoothstep( 0.72 - froth * 0.7, 1.04 - froth * 0.6, lace ) * min( 1.0, froth * 3.0 ) * 1.4 );
  }
  col = mix( col, vec3( 0.65, 0.70, 0.72 ) * ( 0.06 + 0.94 * day ), min( foam * 0.7, 1.0 ) );

  gl_FragColor = vec4( tfApplyFog( col, vWorldPos ), mix( 0.90, 1.0, smoothstep( 15.0, 90.0, dist ) ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Soft cumulus built from camera-facing puffs; you can fly between and through them. */
export const CLOUD_VERTEX_SHADER = /* glsl */ `
attribute vec4 aPuff;
varying vec2 vUv;
varying vec4 vPuff;
varying vec3 vWorldPos;
varying float vFade;
void main() {
  vec3 center = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  float sx = length( instanceMatrix[0].xyz ), sy = length( instanceMatrix[1].xyz );
  vec3 look = normalize( cameraPosition - center );
  vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), look ) + vec3( 1e-4, 0.0, 0.0 ) );
  vec3 top = cross( look, right );
  vec3 wp = center + right * position.x * sx + top * position.y * mix( sy, sx, abs( look.y ) );
  float d = distance( cameraPosition, center );
  vFade = smoothstep( sx * 0.25, sx * 1.1, d ) * smoothstep( 3300.0, 2300.0, d );
  vUv = uv; vPuff = aPuff; vWorldPos = wp;
  gl_Position = vFade > 0.004 ? projectionMatrix * viewMatrix * vec4( wp, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;

export const CLOUD_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSunDir, uCloudTopColor, uCloudBaseColor;
uniform float uOpacity, uNightFactor;
uniform sampler2D uNoise;
varying vec2 vUv;
varying vec4 vPuff;
varying vec3 vWorldPos;
varying float vFade;
${CORE_FOG_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length( p );
  float n = texture2D( uNoise, vUv * 0.55 + vPuff.xy ).r * 0.65 + texture2D( uNoise, vUv * 1.7 + vPuff.yx ).g * 0.35;
  float body = smoothstep( 1.0, 0.25, r + ( n - 0.5 ) * 0.95 );
  float a = body * body * uOpacity * vFade * vPuff.w;
  if ( a < 0.012 ) discard;
  float bulk = clamp( vPuff.z * 0.6 + ( p.y * 0.5 + 0.5 ) * 0.4 + ( n - 0.5 ) * 0.7, 0.0, 1.0 );
  vec3 toFrag = normalize( vWorldPos - cameraPosition );
  float rim = pow( max( dot( toFrag, uSunDir ), 0.0 ), 8.0 ) * ( 1.0 - body ) * ( 1.0 - uNightFactor );
  vec3 col = mix( uCloudBaseColor, uCloudTopColor, bulk ) + uCloudTopColor * rim * 1.6;
  gl_FragColor = vec4( tfApplyFog( col, vWorldPos ), a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

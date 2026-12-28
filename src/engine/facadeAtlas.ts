import * as THREE from 'three';

/**
 * Facade material library, baked once on the GPU into two mip-mapped texture arrays.
 *
 * One tile is exactly one window bay wide and one storey tall, so a wall whose UVs run over
 * whole bays and whole storeys can never cut a window in half or let glazing drift off the
 * masonry around it.
 *
 *   albedo.rgb  square-root encoded base colour
 *   albedo.a    0 = tintable wall, 0.25 = untinted trim, 0.5 = window frame, 1 = glass
 *   detail.rg   tangent-space normal, detail.b roughness, detail.a ambient occlusion
 */
export const FACADE = {
  BRICK_SINGLE: 0,
  BRICK_WIDE: 1,
  LIMESTONE: 2,
  DECO: 3,
  CURTAIN: 4,
  FIN: 5,
  CONCRETE_GRID: 6,
  RIBBON: 7,
  STUCCO: 8,
  HAUSSMANN: 9,
  SASH: 10,
  TILE_PANEL: 11,
  SHOPFRONT: 12,
  STONE_ARCH: 13,
  LOBBY: 14,
  ENTRANCE: 15,
  PLAIN_BRICK: 16,
  PLAIN_RENDER: 17,
  TRIM: 18,
  ROOF: 19,
  METAL: 20,
  SLATE: 21,
  CLAY_TILE: 22,
  SHUTTER: 23,
} as const;
export type FacadeLayer = (typeof FACADE)[keyof typeof FACADE];
export const FACADE_LAYER_COUNT = 24;

/** Physical size in metres of one tile. */
export const BAY_WIDTH = 3.2;
export const STOREY_HEIGHT = 3.6;

const BAKE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform int uLayer;
uniform int uMode;
uniform float uTexel;
varying vec2 vUv;

struct S { vec3 c; float h; float r; float a; float o; };

float h11( float p ) { p = fract( p * 0.1031 ); p *= p + 33.33; p *= p + p; return fract( p ); }
float h21( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
// Tileable value noise with integer period n.
float vn( vec2 uv, float n ) {
  vec2 p = uv * n, i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  vec2 a = mod( i, n ), b = mod( i + 1.0, n );
  return mix( mix( h21( a ), h21( vec2( b.x, a.y ) ), f.x ), mix( h21( vec2( a.x, b.y ) ), h21( b ), f.x ), f.y );
}
float fb( vec2 uv, float n ) { return vn( uv, n ) * 0.5 + vn( uv + 0.37, n * 2.0 ) * 0.27 + vn( uv + 0.71, n * 4.0 ) * 0.15 + vn( uv, n * 8.0 ) * 0.08; }
float box( vec2 p, vec2 c, vec2 half_ ) { vec2 d = abs( p - c ) - half_; return max( d.x, d.y ); } // <0 inside
float ss( float e, float x ) { return smoothstep( -e, e, x ); }

const vec2 M = vec2( 3.2, 3.6 ); // metres per tile

void grime( inout S s, vec2 uv, float amt ) {
  float streak = fb( vec2( uv.x, uv.y * 0.12 + 0.3 ), 24.0 ) * 0.6 + fb( uv, 5.0 ) * 0.4;
  s.c *= 1.0 - amt * smoothstep( 0.42, 0.85, streak );
}
S brick( vec2 uv, float courses, float perRow ) {
  S s; float row = floor( uv.y * courses );
  vec2 g = vec2( uv.x * perRow + 0.5 * mod( row, 2.0 ), uv.y * courses );
  vec2 id = vec2( mod( floor( g.x ), perRow ), row ), f = fract( g );
  float ar = ( M.x / perRow ) / ( M.y / courses );
  float e = min( min( f.x, 1.0 - f.x ) * ar, min( f.y, 1.0 - f.y ) );
  float face = smoothstep( 0.05, 0.17, e );
  float t = h21( id ), n = fb( uv, 32.0 );
  vec3 b = mix( vec3( 0.60, 0.58, 0.56 ), vec3( 0.86, 0.80, 0.76 ), t ) * ( 0.82 + 0.34 * n );
  b = mix( b, b * vec3( 0.62, 0.58, 0.60 ), step( 0.90, h21( id + 7.7 ) ) );
  s.c = mix( vec3( 0.70, 0.71, 0.70 ) * ( 0.8 + 0.3 * n ), b, face );
  s.h = face * ( 0.75 + 0.25 * t ) * 0.010 + n * 0.003;
  s.r = mix( 0.95, 0.82, face ); s.a = 0.0; s.o = mix( 0.72, 1.0, face );
  grime( s, uv, 0.22 ); return s;
}
S ashlar( vec2 uv, float courses, float perRow, float joint ) {
  S s; float row = floor( uv.y * courses );
  vec2 g = vec2( uv.x * perRow + 0.5 * mod( row, 2.0 ), uv.y * courses ), f = fract( g );
  vec2 id = vec2( mod( floor( g.x ), perRow ), row );
  float ex = min( f.x, 1.0 - f.x ) * M.x / perRow, ey = min( f.y, 1.0 - f.y ) * M.y / courses;
  float face = smoothstep( joint * 0.4, joint, min( ex, ey ) );
  float n = fb( uv, 16.0 ), t = h21( id + 3.1 );
  s.c = vec3( 0.86, 0.84, 0.80 ) * ( 0.84 + 0.10 * t + 0.16 * n ) * mix( 0.68, 1.0, face );
  s.h = face * 0.014 + n * 0.003; s.r = 0.86; s.a = 0.0; s.o = mix( 0.65, 1.0, face );
  grime( s, uv, 0.25 ); return s;
}
S render_( vec2 uv ) {
  S s; float n = fb( uv, 40.0 ), m = fb( uv + 0.2, 4.0 );
  s.c = vec3( 0.88, 0.87, 0.85 ) * ( 0.86 + 0.12 * m + 0.08 * n ); s.h = n * 0.004; s.r = 0.93; s.a = 0.0; s.o = 1.0;
  grime( s, uv, 0.28 ); return s;
}
S concrete( vec2 uv ) {
  S s; float n = fb( uv, 28.0 ), m = fb( uv + 0.6, 3.0 );
  s.c = vec3( 0.80, 0.80, 0.79 ) * ( 0.78 + 0.22 * m + 0.10 * n );
  vec2 hole = abs( fract( uv * vec2( 2.0, 2.0 ) ) - 0.5 );
  s.h = n * 0.003 - 0.012 * ( 1.0 - smoothstep( 0.010, 0.016, length( hole ) ) );
  s.r = 0.88; s.a = 0.0; s.o = 1.0; grime( s, uv, 0.34 ); return s;
}
S metal( vec3 c, float r ) { S s; s.c = c; s.h = 0.0; s.r = r; s.a = 0.25; s.o = 1.0; return s; }

// Glazed opening: c/half in tile units, frame width in metres, panes across/up.
void window( inout S s, vec2 uv, vec2 c, vec2 hs, float fw, vec2 panes, float bar, vec3 fcol, float depth, float arch ) {
  vec2 p = ( uv - c ) * M, H = hs * M;
  float d = max( abs( p.x ) - H.x, abs( p.y ) - H.y );
  if ( arch > 0.0 ) {
    float ry = p.y - ( H.y - H.x * arch );
    if ( ry > 0.0 ) d = length( vec2( p.x, ry / arch ) ) - H.x;
  }
  // Contact shade on the wall around the reveal.
  s.o *= mix( 0.74, 1.0, smoothstep( 0.0, 0.10, d ) );
  if ( d > 0.0 ) return;
  vec2 cell = fract( ( p + H ) / ( 2.0 * H ) * panes );
  vec2 cs = 2.0 * H / panes;
  float muntin = min( min( cell.x, 1.0 - cell.x ) * cs.x, min( cell.y, 1.0 - cell.y ) * cs.y );
  float glass = smoothstep( fw * 0.85, fw, -d ) * smoothstep( bar * 0.42, bar * 0.55, muntin );
  float hd = smoothstep( 0.0, 0.35, H.y - p.y );                       // shadow under the head
  s.c = mix( fcol * mix( 0.62, 1.0, hd ), vec3( 0.62, 0.70, 0.74 ), glass );
  s.h = -depth + ( 1.0 - glass ) * 0.035;
  s.r = mix( 0.52, 0.06, glass ); s.a = mix( 0.5, 1.0, glass );
  s.o = mix( 0.50, 1.0, hd );
}
void slab( inout S s, vec2 uv, vec2 c, vec2 hs, vec3 col, float h, float r, float a ) {
  float d = max( ( abs( uv.x - c.x ) - hs.x ) * M.x, ( abs( uv.y - c.y ) - hs.y ) * M.y );
  // Drop shadow beneath anything that projects.
  float below = max( ( abs( uv.x - c.x ) - hs.x ) * M.x, abs( ( uv.y - ( c.y - hs.y - 0.025 ) ) * M.y ) - 0.09 );
  if ( h > 0.0 && d > 0.0 ) s.o *= mix( 0.55, 1.0, smoothstep( -0.05, 0.05, below ) );
  if ( d > 0.0 ) return;
  float bevel = smoothstep( 0.0, 0.03, -d );
  s.c = col * ( 0.86 + 0.18 * fb( uv, 20.0 ) ); s.h = h * bevel; s.r = r; s.a = a; s.o = 1.0;
}

S sampleLayer( vec2 uv ) {
  uv = fract( uv );
  S s; vec3 stone = vec3( 0.80, 0.77, 0.71 ), white = vec3( 0.86, 0.86, 0.84 ), dark = vec3( 0.10, 0.11, 0.12 );
  if ( uLayer == 0 || uLayer == 16 ) {
    s = brick( uv, 48.0, 14.0 );
    if ( uLayer == 0 ) {
      slab( s, uv, vec2( 0.5, 0.835 ), vec2( 0.245, 0.034 ), stone, 0.05, 0.85, 0.25 );
      slab( s, uv, vec2( 0.5, 0.232 ), vec2( 0.250, 0.018 ), stone, 0.08, 0.85, 0.25 );
      window( s, uv, vec2( 0.5, 0.525 ), vec2( 0.200, 0.275 ), 0.075, vec2( 1.0, 2.0 ), 0.075, white, 0.16, 0.0 );
    }
  } else if ( uLayer == 1 ) {
    s = brick( uv, 48.0, 14.0 );
    slab( s, uv, vec2( 0.5, 0.030 ), vec2( 0.5, 0.030 ), stone * 0.92, 0.04, 0.86, 0.25 );
    slab( s, uv, vec2( 0.5, 0.262 ), vec2( 0.405, 0.016 ), stone, 0.08, 0.85, 0.25 );
    window( s, uv, vec2( 0.5, 0.560 ), vec2( 0.380, 0.280 ), 0.07, vec2( 3.0, 1.0 ), 0.06, dark, 0.18, 0.0 );
  } else if ( uLayer == 2 ) {
    s = ashlar( uv, 6.0, 2.0, 0.018 );
    slab( s, uv, vec2( 0.5, 0.115 ), vec2( 0.235, 0.075 ), stone * 0.94, 0.03, 0.85, 0.0 );
    slab( s, uv, vec2( 0.5, 0.215 ), vec2( 0.260, 0.016 ), stone, 0.09, 0.85, 0.0 );
    slab( s, uv, vec2( 0.5, 0.905 ), vec2( 0.260, 0.030 ), stone, 0.07, 0.85, 0.0 );
    window( s, uv, vec2( 0.5, 0.555 ), vec2( 0.215, 0.315 ), 0.07, vec2( 2.0, 2.0 ), 0.06, vec3( 0.20, 0.19, 0.18 ), 0.22, 0.0 );
  } else if ( uLayer == 3 ) {
    s = ashlar( uv, 4.0, 1.0, 0.012 );
    float rib = abs( uv.x - 0.5 );
    if ( rib < 0.30 ) {
      float chev = abs( fract( uv.x * 5.0 + 0.5 ) - 0.5 );
      s = metal( vec3( 0.23, 0.22, 0.20 ) * ( 0.8 + 0.5 * step( 0.5, fract( uv.y * 16.0 + chev * 2.0 ) ) ), 0.42 );
      s.h = -0.10 + 0.02 * step( 0.5, fract( uv.y * 16.0 + chev * 2.0 ) ); s.o = 0.85;
      window( s, uv, vec2( 0.5, 0.600 ), vec2( 0.270, 0.330 ), 0.06, vec2( 2.0, 1.0 ), 0.06, vec3( 0.17, 0.16, 0.15 ), 0.20, 0.0 );
    }
    float pil = smoothstep( 0.46, 0.38, rib ) * smoothstep( 0.29, 0.31, rib );
    s.h += pil * 0.05;
  } else if ( uLayer == 4 ) {
    s = metal( vec3( 0.42, 0.45, 0.48 ), 0.36 );
    window( s, uv, vec2( 0.5, 0.610 ), vec2( 0.5, 0.385 ), 0.030, vec2( 2.0, 1.0 ), 0.075, vec3( 0.50, 0.53, 0.56 ), 0.03, 0.0 );
    if ( uv.y < 0.215 && uv.y > 0.012 ) { float m2 = min( fract( uv.x * 2.0 ), 1.0 - fract( uv.x * 2.0 ) ) * 1.6; if ( m2 > 0.036 ) { s.c = vec3( 0.26, 0.31, 0.35 ); s.r = 0.14; s.a = 0.5; s.h = -0.02; } }
  } else if ( uLayer == 5 ) {
    s = metal( vec3( 0.66, 0.68, 0.70 ), 0.34 );
    window( s, uv, vec2( 0.5, 0.535 ), vec2( 0.5, 0.445 ), 0.02, vec2( 2.0, 1.0 ), 0.03, vec3( 0.34, 0.36, 0.38 ), 0.05, 0.0 );
    float fin = min( fract( uv.x * 2.0 ), 1.0 - fract( uv.x * 2.0 ) ) * 1.6;
    if ( fin < 0.07 ) { s = metal( vec3( 0.80, 0.81, 0.82 ), 0.30 ); s.h = 0.10 * smoothstep( 0.07, 0.05, fin ); }
    else s.o *= mix( 0.7, 1.0, smoothstep( 0.07, 0.20, fin ) );
  } else if ( uLayer == 6 ) {
    s = concrete( uv );
    s.h += 0.02 * smoothstep( 0.40, 0.46, abs( uv.x - 0.5 ) );
    window( s, uv, vec2( 0.5, 0.540 ), vec2( 0.385, 0.330 ), 0.06, vec2( 2.0, 1.0 ), 0.06, dark * 1.3, 0.34, 0.0 );
  } else if ( uLayer == 7 ) {
    float seam = min( fract( uv.x * 2.0 ), 1.0 - fract( uv.x * 2.0 ) ) * 1.6;
    s = metal( vec3( 0.84, 0.85, 0.86 ) * ( 0.94 + 0.08 * fb( uv, 8.0 ) ), 0.42 ); s.a = 0.0;
    float j = smoothstep( 0.0, 0.012, seam ); s.c *= mix( 0.5, 1.0, j ); s.h = -0.012 * ( 1.0 - j );
    window( s, uv, vec2( 0.5, 0.620 ), vec2( 0.5, 0.235 ), 0.05, vec2( 2.0, 1.0 ), 0.05, dark * 1.4, 0.10, 0.0 );
  } else if ( uLayer == 8 ) {
    s = render_( uv );
    slab( s, uv, vec2( 0.5, 0.195 ), vec2( 0.200, 0.016 ), stone, 0.07, 0.85, 0.25 );
    for ( float k = -1.0; k < 2.0; k += 2.0 ) {
      vec2 c = vec2( 0.5 + k * 0.265, 0.505 );
      slab( s, uv, c, vec2( 0.088, 0.292 ), vec3( 0.25, 0.36, 0.33 ), 0.04, 0.62, 0.25 );
      if ( box( uv, c, vec2( 0.070, 0.270 ) ) < 0.0 ) { float l = fract( uv.y * 44.0 ); s.c *= 0.62 + 0.5 * l; s.h += 0.012 * l; }
    }
    window( s, uv, vec2( 0.5, 0.505 ), vec2( 0.165, 0.292 ), 0.07, vec2( 2.0, 3.0 ), 0.045, white, 0.20, 0.0 );
  } else if ( uLayer == 9 ) {
    s = ashlar( uv, 8.0, 2.0, 0.020 );
    slab( s, uv, vec2( 0.5, 0.945 ), vec2( 0.260, 0.026 ), stone, 0.10, 0.85, 0.0 );
    slab( s, uv, vec2( 0.5, 0.500 ), vec2( 0.225, 0.415 ), stone * 1.03, 0.035, 0.85, 0.0 );
    window( s, uv, vec2( 0.5, 0.480 ), vec2( 0.180, 0.390 ), 0.075, vec2( 2.0, 4.0 ), 0.045, white, 0.20, 0.0 );
    if ( uv.y < 0.330 && uv.y > 0.075 && abs( uv.x - 0.5 ) < 0.200 ) {
      float x = ( uv.x - 0.5 ) * M.x, y = ( uv.y - 0.075 ) * M.y;
      float bars = abs( fract( x * 9.0 ) - 0.5 ), scroll = abs( length( fract( vec2( x * 4.5, y * 2.2 ) ) - 0.5 ) - 0.33 );
      if ( bars > 0.42 || scroll < 0.05 || y > 0.86 || y < 0.05 ) { s = metal( vec3( 0.045 ), 0.48 ); s.h = 0.06; s.a = 0.5; }
    }
  } else if ( uLayer == 10 ) {
    s = brick( uv, 48.0, 14.0 );
    if ( abs( uv.x - 0.5 ) < 0.215 && uv.y > 0.805 && uv.y < 0.885 ) {
      float v = fract( ( uv.x - 0.5 ) * 26.0 / ( 0.75 + ( uv.y - 0.4 ) * 0.5 ) ); s.c = vec3( 0.72, 0.42, 0.34 ) * ( v < 0.14 ? 1.2 : 0.95 ); s.a = 0.25;
    }
    slab( s, uv, vec2( 0.5, 0.205 ), vec2( 0.215, 0.016 ), white, 0.08, 0.80, 0.25 );
    window( s, uv, vec2( 0.5, 0.510 ), vec2( 0.180, 0.290 ), 0.085, vec2( 3.0, 4.0 ), 0.036, vec3( 0.90, 0.90, 0.88 ), 0.14, 0.0 );
  } else if ( uLayer == 11 ) {
    vec2 g = uv * vec2( 32.0, 72.0 ), f = fract( g ); vec2 q = min( f, 1.0 - f ) * vec2( 0.1, 0.05 );
    float face = smoothstep( 0.002, 0.007, min( q.x, q.y ) );
    s.c = mix( vec3( 0.55 ), vec3( 0.88, 0.87, 0.84 ) * ( 0.88 + 0.16 * h21( floor( g ) ) ), face );
    s.h = face * 0.006; s.r = mix( 0.9, 0.34, face ); s.a = 0.0; s.o = mix( 0.8, 1.0, face ); grime( s, uv, 0.30 );
    window( s, uv, vec2( 0.42, 0.540 ), vec2( 0.300, 0.250 ), 0.055, vec2( 2.0, 1.0 ), 0.06, vec3( 0.62, 0.64, 0.66 ), 0.12, 0.0 );
    vec2 ac = vec2( 0.850, 0.170 );
    slab( s, uv, ac, vec2( 0.115, 0.085 ), vec3( 0.78, 0.78, 0.75 ), 0.16, 0.6, 0.25 );
    float fan = length( ( uv - ac ) * M + vec2( 0.08, 0.0 ) );
    if ( fan < 0.21 ) { s.c *= fract( fan * 26.0 ) < 0.5 ? 0.35 : 0.72; s.h -= 0.03; }
    slab( s, uv, vec2( 0.955, 0.5 ), vec2( 0.012, 0.5 ), vec3( 0.66, 0.66, 0.63 ), 0.06, 0.6, 0.25 );
  } else if ( uLayer == 12 ) {
    s = metal( vec3( 0.12, 0.125, 0.13 ), 0.44 );
    float seam = abs( uv.x - 0.5 );
    if ( uv.y > 0.795 ) { s.c = vec3( 0.80 ) * ( 0.94 + 0.08 * fb( uv, 12.0 ) ); s.a = 0.0; s.r = 0.5; s.h = 0.06; if ( uv.y < 0.815 || uv.y > 0.985 ) { s.c *= 0.55; } }
    else {
      window( s, uv, vec2( 0.5, 0.705 ), vec2( 0.470, 0.080 ), 0.045, vec2( 3.0, 1.0 ), 0.04, vec3( 0.13 ), 0.16, 0.0 );
      window( s, uv, vec2( 0.5, 0.370 ), vec2( 0.470, 0.245 ), 0.055, vec2( 2.0, 1.0 ), 0.05, vec3( 0.13 ), 0.20, 0.0 );
      if ( uv.y < 0.120 ) { s.c = vec3( 0.17, 0.17, 0.18 ) * ( uv.y > 0.105 ? 1.8 : 1.0 ); s.r = 0.6; s.h = 0.02; s.a = 0.25; }
    }
  } else if ( uLayer == 13 ) {
    s = ashlar( uv, 7.0, 2.0, 0.035 );
    window( s, uv, vec2( 0.5, 0.450 ), vec2( 0.330, 0.400 ), 0.08, vec2( 3.0, 3.0 ), 0.05, vec3( 0.13, 0.12, 0.11 ), 0.30, 0.55 );
  } else if ( uLayer == 14 ) {
    s = metal( vec3( 0.36, 0.34, 0.31 ), 0.32 );
    window( s, uv, vec2( 0.5, 0.470 ), vec2( 0.485, 0.450 ), 0.05, vec2( 2.0, 2.0 ), 0.05, vec3( 0.40, 0.37, 0.32 ), 0.22, 0.0 );
  } else if ( uLayer == 15 ) {
    s = metal( vec3( 0.30, 0.27, 0.23 ), 0.40 );
    window( s, uv, vec2( 0.5, 0.830 ), vec2( 0.400, 0.110 ), 0.05, vec2( 4.0, 1.0 ), 0.04, vec3( 0.24, 0.21, 0.17 ), 0.25, 0.0 );
    window( s, uv, vec2( 0.5, 0.345 ), vec2( 0.400, 0.335 ), 0.09, vec2( 2.0, 1.0 ), 0.16, vec3( 0.24, 0.21, 0.17 ), 0.25, 0.0 );
    float hx = abs( abs( uv.x - 0.5 ) - 0.052 );
    if ( hx < 0.008 && abs( uv.y - 0.34 ) < 0.09 ) { s = metal( vec3( 0.80, 0.68, 0.42 ), 0.22 ); s.h = 0.0; }
  } else if ( uLayer == 17 ) { s = render_( uv ); }
  else if ( uLayer == 18 ) { s = render_( uv ); s.c = vec3( 0.86, 0.84, 0.80 ) * ( 0.86 + 0.18 * fb( uv, 10.0 ) ); s.h *= 0.6; grime( s, uv, 0.25 ); }
  else if ( uLayer == 19 ) {
    float n = fb( uv, 48.0 ), m = fb( uv + 0.4, 3.0 );
    s.c = vec3( 0.62, 0.61, 0.59 ) * ( 0.55 + 0.45 * n + 0.30 * m ); s.h = n * 0.012; s.r = 0.96; s.a = 0.0; s.o = 0.8 + 0.2 * n;
    float seam = min( fract( uv.x * 1.0 ), 1.0 - fract( uv.x * 1.0 ) ); s.c *= mix( 0.7, 1.0, smoothstep( 0.0, 0.012, seam ) );
    s.c *= mix( 1.0, 0.62, smoothstep( 0.60, 0.80, fb( uv + 0.9, 2.0 ) ) );
  } else if ( uLayer == 20 ) {
    float w = 0.5 + 0.5 * cos( uv.x * 6.28318 * 16.0 );
    s = metal( vec3( 0.78, 0.79, 0.80 ) * ( 0.74 + 0.26 * w ), 0.46 ); s.a = 0.0; s.h = w * 0.03; s.o = 0.65 + 0.35 * w; grime( s, uv, 0.42 );
  } else if ( uLayer == 21 || uLayer == 22 ) {
    float rows = uLayer == 21 ? 14.0 : 11.0, cols = uLayer == 21 ? 12.0 : 14.0, row = floor( uv.y * rows );
    vec2 g = vec2( uv.x * cols + ( uLayer == 21 ? 0.5 * mod( row, 2.0 ) : 0.0 ), uv.y * rows ), f = fract( g );
    float t = h21( vec2( mod( floor( g.x ), cols ), row ) ), n = fb( uv, 24.0 );
    float curve = uLayer == 22 ? sin( f.x * 3.14159 ) : smoothstep( 0.0, 0.06, min( f.x, 1.0 - f.x ) );
    s.c = ( uLayer == 21 ? vec3( 0.62, 0.65, 0.70 ) : vec3( 0.86, 0.80, 0.76 ) ) * ( 0.62 + 0.34 * t + 0.16 * n ) * ( 0.55 + 0.45 * curve ) * mix( 0.6, 1.0, smoothstep( 0.0, 0.10, 1.0 - f.y ) );
    s.h = curve * 0.02 + ( 1.0 - f.y ) * 0.02; s.r = uLayer == 21 ? 0.55 : 0.85; s.a = 0.0; s.o = 0.6 + 0.4 * curve;
  } else {
    float l = fract( uv.y * 34.0 );
    s = metal( vec3( 0.72, 0.73, 0.74 ) * ( 0.55 + 0.45 * sin( l * 3.14159 ) ), 0.48 ); s.a = 0.0; s.h = sin( l * 3.14159 ) * 0.012; grime( s, uv, 0.35 );
    if ( uv.y > 0.93 || abs( uv.x - 0.5 ) > 0.47 ) { s.c = vec3( 0.40 ); s.h = 0.03; }
  }
  return s;
}

void main() {
  S s = sampleLayer( vUv );
  if ( uMode == 0 ) { gl_FragColor = vec4( sqrt( clamp( s.c, 0.0, 1.0 ) ), s.a ); return; }
  float hx = sampleLayer( vUv + vec2( uTexel, 0.0 ) ).h, hy = sampleLayer( vUv + vec2( 0.0, uTexel ) ).h;
  vec2 slope = clamp( vec2( s.h - hx, s.h - hy ) / ( uTexel * M ), -2.0, 2.0 );
  vec3 n = normalize( vec3( slope, 1.0 ) );
  gl_FragColor = vec4( n.xy * 0.5 + 0.5, s.r, clamp( s.o, 0.0, 1.0 ) );
}
`;

export interface FacadeAtlas {
  albedo: THREE.Texture;
  detail: THREE.Texture;
  dispose: () => void;
}

export function bakeFacadeAtlas(renderer: THREE.WebGLRenderer, resolution: number): FacadeAtlas {
  const makeTarget = () => {
    const rt = new THREE.WebGLArrayRenderTarget(resolution, resolution, FACADE_LAYER_COUNT, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
    });
    rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return rt;
  };
  const albedo = makeTarget();
  const detail = makeTarget();
  const material = new THREE.ShaderMaterial({
    uniforms: { uLayer: { value: 0 }, uMode: { value: 0 }, uTexel: { value: 1 / resolution } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: BAKE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const camera = new THREE.Camera();
  const previous = renderer.getRenderTarget();
  for (const [mode, target] of [albedo, detail].entries()) {
    material.uniforms.uMode.value = mode;
    for (let layer = 0; layer < FACADE_LAYER_COUNT; layer++) {
      material.uniforms.uLayer.value = layer;
      // Mips for the whole array are built once, after the final layer lands.
      target.texture.generateMipmaps = layer === 0 || layer === FACADE_LAYER_COUNT - 1;
      renderer.setRenderTarget(target, layer);
      renderer.render(scene, camera);
    }
  }
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  material.dispose();
  return {
    albedo: albedo.texture,
    detail: detail.texture,
    dispose: () => {
      albedo.dispose();
      detail.dispose();
    },
  };
}

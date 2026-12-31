import * as THREE from 'three';

/**
 * Every tiling surface in the world, drawn once on the GPU at start-up.
 *
 * Each surface is two textures. The colour map is ordinary sRGB. The relief map packs what the
 * lighting needs into one read: RG slope, B height (0 low, 1 high), A roughness, stored as a
 * difference around 0.5 so that a material's own `roughness` stays its average.
 * `renderCore` unpacks it for any material that uses it as `normalMap`.
 */
export const SURFACES = [
  'grass', 'dirt', 'hay', 'brick', 'concrete', 'alleyCobble', 'metal', 'asphalt', 'sandstone', 'sand',
  'woodFloor', 'officeCarpet', 'tileFloor', 'mountainRock', 'planetRegolith', 'bark', 'foliage', 'stuccoWall',
  'corrugatedMetal', 'animalHide', 'roadLanes', 'planks', 'slabs', 'cracked',
] as const;
export type SurfaceName = (typeof SURFACES)[number];

const REPEAT: Record<SurfaceName, [number, number]> = {
  grass: [24, 24], dirt: [18, 18], hay: [3, 3], brick: [4, 4], concrete: [6, 6], alleyCobble: [4, 18], metal: [4, 8], asphalt: [5, 5],
  sandstone: [14, 14], sand: [36, 36], woodFloor: [6, 6], officeCarpet: [10, 10], tileFloor: [8, 8], mountainRock: [10, 10],
  planetRegolith: [16, 16], bark: [2, 3], foliage: [2, 2], stuccoWall: [3, 3], corrugatedMetal: [4, 2], animalHide: [2, 2],
  roadLanes: [1, 28], planks: [2, 2], slabs: [6, 6], cracked: [16, 16],
};

/** How many metres one tile of a surface covers on something built. Ground cover and road markings are laid by hand. */
export const TILE_METRES: Partial<Record<string, number>> = {
  brick: 1.8, concrete: 3, alleyCobble: 1.4, metal: 2.4, sandstone: 2.8, woodFloor: 2.2, tileFloor: 1.2, mountainRock: 4,
  stuccoWall: 2.6, corrugatedMetal: 1.3, planks: 1.3, slabs: 2.4, asphalt: 3,
};

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
in vec2 vUv;
uniform int uKind;
uniform float uTexel;
layout( location = 0 ) out vec4 oColor;
layout( location = 1 ) out vec4 oRelief;

struct S { vec3 c; float h; float r; };

uint mixBits( uvec2 q ) {
  q = q * uvec2( 1597334673u, 3812015801u );
  uint n = ( q.x ^ q.y ) * 1597334673u;
  n ^= n >> 15; n *= 2246822519u; n ^= n >> 13;
  return n;
}
float hash( vec2 p, float salt ) { return float( mixBits( uvec2( ivec2( floor( p + 0.5 ) ) + ivec2( int( salt ) * 131 + 4096 ) ) ) ) / 4294967295.0; }
vec2 hash2( vec2 p, float salt ) { return vec2( hash( p, salt ), hash( p, salt + 17.0 ) ); }

// Gradient noise that repeats every "per" cells, in -1..1.
float noise( vec2 p, vec2 per, float salt ) {
  vec2 i = floor( p ), f = p - i, u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  float v[4];
  for ( int k = 0; k < 4; k++ ) {
    vec2 o = vec2( float( k & 1 ), float( k >> 1 ) );
    float a = hash( mod( i + o, per ), salt ) * 6.2831853;
    v[k] = dot( vec2( cos( a ), sin( a ) ), f - o );
  }
  return mix( mix( v[0], v[1], u.x ), mix( v[2], v[3], u.x ), u.y ) * 1.45;
}
float fbm( vec2 uv, vec2 freq, int octaves, float salt ) {
  float sum = 0.0, amp = 0.5;
  for ( int i = 0; i < 6; i++ ) {
    if ( i >= octaves ) break;
    sum += noise( uv * freq, freq, salt + float( i ) ) * amp;
    freq *= 2.0; amp *= 0.5;
  }
  return sum;
}
float ridged( vec2 uv, vec2 freq, int octaves, float salt ) {
  float sum = 0.0, amp = 0.5;
  for ( int i = 0; i < 6; i++ ) {
    if ( i >= octaves ) break;
    float n = 1.0 - abs( noise( uv * freq, freq, salt + float( i ) ) );
    sum += n * n * amp;
    freq *= 2.0; amp *= 0.5;
  }
  return sum;
}
// Nearest and second-nearest cell distance, and that cell's number.
vec3 cells( vec2 uv, vec2 freq, float salt, float jitter ) {
  vec2 p = uv * freq, i = floor( p );
  vec3 best = vec3( 9.0, 9.0, 0.0 );
  for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
    vec2 c = i + vec2( x, y ), id = mod( c, freq );
    float d = length( c + 0.5 + ( hash2( id, salt ) - 0.5 ) * jitter - p );
    if ( d < best.x ) best = vec3( d, best.x, hash( id, salt + 5.0 ) );
    else if ( d < best.y ) best.y = d;
  }
  return best;
}
// Broken stones lying about: x height, y stone number, z how much of a stone is here.
vec3 stones( vec2 uv, float freq, float salt, float share, float size ) {
  vec2 p = uv * freq, i = floor( p );
  vec3 best = vec3( 0.0 );
  for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
    vec2 c = i + vec2( x, y ), id = mod( c, vec2( freq ) );
    float n = hash( id, salt );
    if ( n > share ) continue;
    vec2 at = c + 0.5 + ( hash2( id, salt + 3.0 ) - 0.5 ) * 0.7, d = p - at;
    float r = size * ( 0.45 + 0.75 * pow( hash( id, salt + 7.0 ), 2.0 ) );
    float a = hash( id, salt + 9.0 ) * 6.2831853;
    d = mat2( cos( a ), sin( a ), -sin( a ), cos( a ) ) * d;
    d.y *= 1.0 + hash( id, salt + 11.0 ) * 0.7;
    // A lump cut by flat faces, so stones are angular rather than round.
    float edge = length( d );
    float top = 1.0;
    for ( int k = 0; k < 5; k++ ) {
      float fa = ( float( k ) + hash( id, salt + 20.0 + float( k ) ) ) * 1.2566;
      vec2 fn = vec2( cos( fa ), sin( fa ) );
      edge = max( edge, dot( d, fn ) * 1.18 );
      top = min( top, 1.25 - dot( d, fn ) / r * ( 0.55 + 0.7 * hash( id, salt + 30.0 + float( k ) ) ) );
    }
    float in01 = smoothstep( r, r * 0.8, edge );
    float h = in01 * clamp( top, 0.0, 1.0 ) * min( 1.0, r * 1.6 );
    if ( h > best.x ) best = vec3( h, hash( id, salt + 13.0 ), in01 );
  }
  return best;
}
// Courses of bricks, boards or slabs: xy position in the unit, z its number, w distance to its edge in tile units.
vec4 courses( vec2 uv, vec2 count, float shift, float salt ) {
  vec2 p = uv * count;
  float row = floor( p.y );
  p.x += shift < 0.0 ? floor( hash( vec2( mod( row, count.y ), 3.0 ), salt ) * count.x * 4.0 ) / 4.0 + hash( vec2( mod( row, count.y ), 9.0 ), salt ) * 0.6 : mod( row, 2.0 ) * shift;
  vec2 f = fract( p ), d = min( f, 1.0 - f ) / count;
  return vec4( f, hash( vec2( mod( floor( p.x ), count.x ), mod( row, count.y ) ), salt ), min( d.x, d.y ) );
}
vec3 px( float r, float g, float b ) { return vec3( r, g, b ) / 255.0; }
float sat( float v ) { return clamp( v, 0.0, 1.0 ); }

S surface( vec2 uv ) {
  uv = fract( uv );
  S s;
  float broad = fbm( uv, vec2( 3.0 ), 4, 1.0 ), mid = fbm( uv, vec2( 12.0 ), 4, 2.0 ), fine = fbm( uv, vec2( 64.0 ), 3, 3.0 );
  float grain = hash( floor( uv / uTexel ), 40.0 ) - 0.5;
  s.r = 0.5; s.h = 0.5; s.c = vec3( 0.5 );
  if ( uKind == 0 ) { // grass: blades lying over one another in tufts
    float h = 0.0, tint = 0.0;
    for ( int k = 0; k < 5; k++ ) {
      float fk = float( k );
      vec2 freq = vec2( 40.0 + fk * 3.0, 11.0 + fk );
      vec2 w = uv + vec2( noise( uv * 6.0, vec2( 6.0 ), 50.0 + fk ), noise( uv * 6.0, vec2( 6.0 ), 60.0 + fk ) ) * 0.05;
      // Whole-number shears turn each layer its own way and still tile.
      w = k == 0 ? w : k == 1 ? vec2( w.x + w.y, w.y ) : k == 2 ? vec2( w.x - w.y, -w.y ) : k == 3 ? vec2( w.y + w.x, w.y - w.x ) : vec2( w.y, w.x + w.y );
      vec2 p = w * freq, c = floor( p ), f = fract( p );
      vec2 id = mod( c, freq );
      float bend = ( hash( id, 70.0 + fk ) - 0.5 ) * 0.5, half_ = 0.34 * ( 1.0 - f.y * 0.8 );
      float blade = smoothstep( half_, half_ * 0.35, abs( f.x - 0.5 - bend * f.y * f.y ) ) * ( 0.35 + 0.65 * f.y ) * ( 0.55 + 0.45 * hash( id, 80.0 + fk ) );
      if ( blade > h ) { h = blade; tint = hash( id, 90.0 + fk ); }
    }
    float soil = smoothstep( 0.18, 0.42, broad - h * 0.5 + 0.02 );
    vec3 green = mix( px( 50.0, 90.0, 34.0 ), px( 98.0, 142.0, 56.0 ), h );
    green = mix( green, px( 138.0, 142.0, 70.0 ), smoothstep( 0.78, 1.0, tint ) * 0.6 );
    green *= 0.82 + 0.3 * tint + broad * 0.35;
    s.c = mix( green * ( 0.58 + 0.62 * h ), px( 78.0, 62.0, 42.0 ) * ( 0.8 + fine ), soil * 0.7 );
    s.h = h * ( 1.0 - soil * 0.6 ); s.r = 0.62 - h * 0.35;
  } else if ( uKind == 1 ) { // dirt: crumbs and small stones
    vec3 a = stones( uv, 26.0, 11.0, 0.42, 0.5 ), b = stones( uv, 60.0, 12.0, 0.6, 0.5 );
    float h = 0.35 + mid * 0.45 + fine * 0.22;
    s.c = mix( px( 74.0, 55.0, 37.0 ), px( 106.0, 83.0, 58.0 ), sat( h + broad * 0.8 ) );
    float st = max( a.x, b.x * 0.55 );
    s.c = mix( s.c, mix( px( 104.0, 92.0, 78.0 ), px( 142.0, 128.0, 108.0 ), a.x > b.x * 0.55 ? a.y : b.y ), max( a.z, b.z * 0.7 ) * 0.5 );
    vec3 gap = cells( uv + vec2( mid, fine ) * 0.02, vec2( 15.0 ), 13.0, 1.0 ); float split_ = smoothstep( 0.05, 0.0, gap.y - gap.x ) * smoothstep( -0.1, 0.25, broad ) * ( 1.0 - max( a.z, b.z ) );
    s.c *= 1.0 - split_ * 0.45; h -= split_ * 0.6;
    s.c *= 0.94 + grain * 0.14; s.h = h * 0.5 + st * 0.55; s.r = 0.62 - st * 0.2;
  } else if ( uKind == 2 ) { // hay: straws at odd angles
    float h = 0.0, t = 0.0;
    for ( int k = 0; k < 6; k++ ) {
      float fk = float( k );
      vec2 w = uv + vec2( 0.0, noise( uv * 5.0, vec2( 5.0 ), 21.0 + fk ) * 0.06 );
      vec2 freq = vec2( 5.0 + fk, 84.0 - fk * 5.0 );
      if ( k == 4 ) { w = vec2( w.y, w.x + w.y ); }
      vec2 p = w * freq, id = mod( floor( p ), freq );
      p.x += hash( vec2( id.y, fk ), 30.0 );
      id = mod( floor( p ), freq );
      float on = step( 0.3, hash( id, 31.0 + fk ) ), y = fract( p.y ) - 0.5;
      float straw = on * sqrt( max( 0.0, 1.0 - y * y * 6.0 ) ) * ( 0.4 + 0.6 * hash( id, 41.0 + fk ) );
      if ( straw > h ) { h = straw; t = hash( id, 51.0 + fk ); }
    }
    s.c = mix( px( 148.0, 112.0, 46.0 ), px( 226.0, 194.0, 108.0 ), t ) * ( 0.42 + 0.68 * h ); s.h = h; s.r = 0.55 - h * 0.15;
  } else if ( uKind == 3 ) { // brick: 215 x 65 mm with a 10 mm joint, 8 bricks to the tile
    vec4 b = courses( uv, vec2( 8.0, 24.0 ), 0.5, 7.0 );
    float edge = b.w + fine * 0.0012, face = smoothstep( 0.0018, 0.0048, edge );
    vec3 clay = mix( px( 122.0, 56.0, 42.0 ), px( 172.0, 90.0, 68.0 ), b.z );
    clay = mix( clay, px( 92.0, 50.0, 46.0 ), step( 0.88, hash( vec2( b.z * 991.0, 1.0 ), 8.0 ) ) );
    clay *= 0.92 + mid * 0.3 + fine * 0.28;
    vec3 mortar = px( 176.0, 166.0, 152.0 ) * ( 0.86 + fine * 0.5 + broad * 0.15 );
    s.c = mix( mortar, clay, face ); s.c *= 1.0 + broad * 0.12;
    s.h = face * ( 0.8 + ( b.z - 0.5 ) * 0.12 + fine * 0.22 ) + ( 1.0 - face ) * ( 0.18 + fine * 0.2 );
    s.r = mix( 0.72, 0.42 + b.z * 0.14 - fine * 0.2, face );
  } else if ( uKind == 4 ) { // concrete: cast, with pin holes, stains and no grid
    float holes = 0.0;
    vec3 a = cells( uv, vec2( 34.0 ), 14.0, 1.0 ), b = cells( uv, vec2( 80.0 ), 15.0, 1.0 );
    holes = smoothstep( 0.15, 0.06, a.x ) * step( 0.72, a.z ) + smoothstep( 0.16, 0.06, b.x ) * step( 0.8, b.z ) * 0.7;
    float streak = fbm( uv, vec2( 18.0, 2.0 ), 4, 16.0 );
    float tone = 1.0 + broad * 0.13 + streak * 0.08 + fine * 0.09 + grain * 0.035;
    s.c = px( 157.0, 153.0, 145.0 ) * tone * ( 1.0 - holes * 0.32 );
    s.h = 0.6 + fine * 0.14 + mid * 0.14 - holes * 0.5; s.r = 0.5 + broad * 0.32 + fine * 0.2 + holes * 0.2;
  } else if ( uKind == 5 ) { // cobbles: worn setts, rounded, sunk in grit
    vec4 b = courses( uv + vec2( mid, broad ) * 0.004, vec2( 6.0, 8.0 ), 0.5, 23.0 );
    float e = b.w - 0.0055 + fine * 0.004, dome = sqrt( sat( e / 0.03 ) );
    vec3 stone = mix( px( 74.0, 74.0, 78.0 ), px( 112.0, 108.0, 102.0 ), b.z ) * ( 0.9 + mid * 0.4 + fine * 0.3 );
    float on = smoothstep( 0.0, 0.004, e );
    s.c = mix( px( 48.0, 44.0, 38.0 ) * ( 0.9 + fine ), stone, on ); s.h = dome * ( 0.82 + b.z * 0.14 ) + fine * 0.07;
    s.r = mix( 0.75, 0.36 + fine * 0.3, on );
  } else if ( uKind == 6 ) { // metal: fine brushing, smudges
    float brush = fbm( uv, vec2( 3.0, 180.0 ), 2, 24.0 ), smudge = smoothstep( 0.0, 0.5, broad + mid * 0.5 );
    s.c = px( 172.0, 177.0, 184.0 ) * ( 1.0 + brush * 0.09 + broad * 0.05 ); s.h = 0.5 + brush * 0.14; s.r = 0.42 + smudge * 0.26 + brush * 0.1;
  } else if ( uKind == 7 || uKind == 20 ) { // asphalt: 5-15 mm chippings in bitumen; 20 adds a painted two-lane road
    vec2 w = uKind == 20 ? fract( vec2( uv.x * 3.0, uv.y ) ) : uv;
    vec3 a = cells( w, vec2( 54.0 ), 25.0, 0.95 ), b = cells( w, vec2( 110.0 ), 26.0, 0.95 );
    float chip = smoothstep( 0.5, 0.2, a.x ), dust = smoothstep( 0.5, 0.2, b.x );
    float wear = fbm( w, vec2( 4.0 ), 4, 27.0 ), crack = smoothstep( 0.035, 0.0, abs( noise( ( w + mid * 0.03 ) * 3.0, vec2( 3.0 ), 28.0 ) ) ) * smoothstep( 0.05, 0.3, wear );
    vec3 stone = mix( px( 62.0, 62.0, 63.0 ), px( 112.0, 109.0, 104.0 ), a.z * a.z );
    s.c = mix( px( 47.0, 47.0, 49.0 ), stone, chip * 0.62 ) * ( 0.94 + dust * ( b.z - 0.35 ) * 0.32 ) * ( 1.0 + wear * 0.28 );
    s.c *= 1.0 - crack * 0.5;
    s.h = 0.35 + chip * 0.45 * ( 0.6 + 0.4 * a.z ) + dust * 0.16 - crack * 0.3; s.r = 0.58 - chip * 0.16 + wear * 0.16;
    if ( uKind == 20 ) {
      float worn = smoothstep( -0.25, 0.1, fine + s.h * 0.4 );
      float yellow = step( abs( abs( uv.x - 0.5 ) - 0.012 ), 0.0055 ), white = step( abs( abs( uv.x - 0.5 ) - 0.43 ), 0.006 );
      s.c = mix( s.c, px( 206.0, 158.0, 44.0 ), yellow * worn * 0.9 ); s.c = mix( s.c, px( 214.0, 212.0, 204.0 ), white * worn * 0.9 );
      s.r -= ( yellow + white ) * 0.12;
    }
  } else if ( uKind == 8 ) { // sandstone: sawn ashlar, bedded and pitted
    vec4 b = courses( uv, vec2( 4.0, 8.0 ), 0.5, 32.0 );
    float face = smoothstep( 0.0015, 0.006, b.w + fine * 0.0015 );
    float bed = noise( vec2( uv.x * 4.0, uv.y * 90.0 + mid * 3.0 ), vec2( 4.0, 90.0 ), 33.0 );
    vec3 c = mix( px( 196.0, 162.0, 112.0 ), px( 228.0, 198.0, 148.0 ), b.z ) * ( 1.0 + broad * 0.14 + fine * 0.18 + bed * 0.05 );
    s.c = mix( px( 158.0, 134.0, 98.0 ) * ( 0.9 + fine * 0.4 ), c, face );
    s.h = face * ( 0.76 + fine * 0.3 + bed * 0.05 + ( b.z - 0.5 ) * 0.08 ) + ( 1.0 - face ) * 0.2; s.r = 0.5 + fine * 0.3 + ( 1.0 - face ) * 0.15;
  } else if ( uKind == 9 ) { // sand: ripples that split and wander
    float warp = fbm( uv, vec2( 4.0 ), 4, 34.0 );
    float ph = ( uv.y * 14.0 + warp * 1.5 ) * 6.2831853, rip = 0.5 + 0.5 * sin( ph + 0.55 * sin( ph ) );
    float fade = smoothstep( -0.35, 0.25, broad );
    s.c = px( 211.0, 177.0, 126.0 ) * ( 0.95 + rip * 0.07 * fade + broad * 0.08 + grain * 0.1 + fine * 0.05 );
    s.h = 0.25 + rip * 0.6 * fade + grain * 0.05 + mid * 0.08; s.r = 0.52 + grain * 0.12;
  } else if ( uKind == 10 || uKind == 21 ) { // boards: 10 varnished floor, 21 weathered planks
    bool old_ = uKind == 21;
    vec2 n = old_ ? vec2( 1.0, 8.0 ) : vec2( 2.0, 16.0 );
    vec4 b = courses( uv, n, -1.0, 35.0 );
    float o = b.z * 40.0;
    vec2 g = vec2( uv.x * 2.0, uv.y * 40.0 + floor( o ) );
    float knot = 0.0;
    float grainW = noise( g + vec2( 0.0, noise( uv * vec2( 3.0, 6.0 ), vec2( 3.0, 6.0 ), 36.0 ) * 3.0 ), vec2( 2.0, 4096.0 ), 37.0 );
    float ring = sin( ( grainW * 3.0 + b.x * 0.6 ) * 9.0 ) * 0.5 + 0.5, pore = fbm( uv, vec2( 8.0, 230.0 ), 2, 38.0 );
    vec3 c = old_ ? mix( px( 112.0, 94.0, 74.0 ), px( 148.0, 128.0, 102.0 ), b.z ) : mix( px( 126.0, 84.0, 50.0 ), px( 170.0, 122.0, 78.0 ), b.z );
    c *= 0.86 + ring * 0.2 + pore * 0.22;
    float gap = smoothstep( old_ ? 0.004 : 0.0009, old_ ? 0.008 : 0.0026, b.w );
    s.c = c * mix( 0.22, 1.0, gap ); s.h = gap * ( 0.8 + ( ring - 0.5 ) * ( old_ ? 0.22 : 0.05 ) + pore * ( old_ ? 0.3 : 0.08 ) );
    s.r = mix( 0.95, ( old_ ? 0.55 : 0.42 ) + pore * 0.25 + broad * 0.18, gap );
  } else if ( uKind == 11 ) { // carpet: looped pile in quarter-turned squares
    vec2 sq = floor( uv * 4.0 ); float turn = mod( sq.x + sq.y, 2.0 );
    vec2 p = ( turn > 0.5 ? uv.yx : uv ) * vec2( 128.0, 64.0 ), id = floor( p ), f = fract( p ) - 0.5;
    float loop = sqrt( sat( 1.0 - dot( f, f ) * 3.4 ) ), t = hash( id, 43.0 );
    s.c = mix( px( 44.0, 58.0, 76.0 ), px( 74.0, 92.0, 114.0 ), t ) * ( 0.62 + 0.5 * loop ) * ( 1.0 - turn * 0.06 ); s.h = loop; s.r = 0.6 - loop * 0.12;
  } else if ( uKind == 12 ) { // tiles: 30 cm glazed stone, faint veins, grout
    vec4 b = courses( uv, vec2( 4.0 ), 0.0, 44.0 );
    float face = smoothstep( 0.0022, 0.0045, b.w ), vein = smoothstep( 0.05, 0.0, abs( fbm( uv + b.z * 7.0, vec2( 4.0 ), 4, 45.0 ) ) );
    s.c = mix( px( 150.0, 144.0, 134.0 ), px( 224.0, 219.0, 210.0 ) * ( 0.97 + b.z * 0.05 + broad * 0.04 - vein * 0.07 ), face );
    s.h = face * ( 0.85 + smoothstep( 0.0045, 0.012, b.w ) * 0.1 ); s.r = mix( 0.95, 0.4 + fine * 0.1 + mid * 0.12, face );
  } else if ( uKind == 13 ) { // rock: ridges, joints and lichen
    vec2 w = uv + vec2( broad, fbm( uv, vec2( 3.0 ), 3, 46.0 ) ) * 0.09;
    float r = ridged( w, vec2( 4.0 ), 6, 47.0 ), j = cells( w, vec2( 5.0 ), 48.0, 1.0 ).y - cells( w, vec2( 5.0 ), 48.0, 1.0 ).x;
    float joint = smoothstep( 0.07, 0.0, j );
    s.h = sat( r * 0.9 + fine * 0.14 - joint * 0.35 );
    s.c = mix( px( 104.0, 103.0, 101.0 ), px( 184.0, 181.0, 174.0 ), s.h ) * ( 1.0 + mid * 0.18 + grain * 0.06 );
    s.c = mix( s.c, px( 150.0, 142.0, 118.0 ), smoothstep( 0.12, 0.34, fbm( uv, vec2( 7.0 ), 4, 49.0 ) ) * 0.35 );
    s.r = 0.62 - s.h * 0.25;
  } else if ( uKind == 14 ) { // regolith: dust strewn with angular rubble of every size
    // Big stones are real ones; what is painted here is what a boot would turn over.
    vec3 a = stones( uv, 19.0, 60.0, 0.24, 0.5 ), b = stones( uv, 47.0, 61.0, 0.4, 0.52 ), c = stones( uv, 110.0, 62.0, 0.55, 0.5 );
    vec3 pit = cells( uv, vec2( 23.0 ), 59.0, 0.9 ), dent = cells( uv, vec2( 61.0 ), 58.0, 0.9 );
    float bowl = smoothstep( 0.34, 0.0, pit.x ) * step( 0.7, pit.z ) - smoothstep( 0.1, 0.0, abs( pit.x - 0.38 ) ) * step( 0.7, pit.z ) * 0.4;
    float small = smoothstep( 0.3, 0.0, dent.x ) * step( 0.6, dent.z );
    float dust = 0.36 + mid * 0.3 + broad * 0.18 + fine * 0.13 - bowl * 0.2 - small * 0.09;
    float h = dust; float n = 0.5, on = 0.0;
    if ( a.x * 0.45 + dust * 0.5 > h ) { h = a.x * 0.45 + dust * 0.5; n = a.y; on = a.z; }
    if ( b.x * 0.3 + dust * 0.66 > h ) { h = b.x * 0.3 + dust * 0.66; n = b.y; on = b.z; }
    if ( c.x * 0.16 + dust * 0.8 > h ) { h = c.x * 0.16 + dust * 0.8; n = c.y; on = c.z * 0.8; }
    vec3 soil = px( 186.0, 183.0, 180.0 ) * ( 0.95 + mid * 0.34 + broad * 0.2 + fine * 0.25 + grain * 0.16 - bowl * 0.12 - small * 0.08 );
    s.c = mix( soil, mix( px( 138.0, 136.0, 134.0 ), px( 214.0, 210.0, 206.0 ), n ) * ( 0.88 + fine * 0.5 ), on * 0.8 );
    s.h = h; s.r = 0.6 - on * 0.16;
  } else if ( uKind == 15 ) { // bark: plates split by deep furrows
    vec2 w = uv + vec2( noise( uv * vec2( 4.0, 6.0 ), vec2( 4.0, 6.0 ), 63.0 ) * 0.05, 0.0 );
    vec3 p = cells( w, vec2( 9.0, 4.0 ), 64.0, 0.95 ); float plate = smoothstep( 0.02, 0.32, p.y - p.x );
    float fib = fbm( w, vec2( 60.0, 8.0 ), 3, 65.0 );
    s.h = plate * ( 0.72 + fib * 0.4 ); s.c = mix( px( 40.0, 28.0, 20.0 ), mix( px( 92.0, 70.0, 52.0 ), px( 124.0, 102.0, 82.0 ), p.z ), plate ) * ( 0.95 + fib * 0.5 );
    s.c = mix( s.c, px( 86.0, 96.0, 58.0 ), smoothstep( 0.2, 0.45, broad ) * 0.3 ); s.r = 0.6 - plate * 0.12;
  } else if ( uKind == 16 ) { // foliage: overlapping leaves, each with its midrib
    float h = 0.0; vec3 c = px( 52.0, 74.0, 42.0 );
    for ( int k = 0; k < 4; k++ ) {
      float fk = float( k ), fr = 9.0 + fk * 3.0; vec2 q = uv * fr, i = floor( q );
      for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
        vec2 g = i + vec2( x, y ), id = mod( g, vec2( fr ) ), d = q - g - 0.5 - ( hash2( id, 66.0 + fk ) - 0.5 );
        float a = hash( id, 70.0 + fk ) * 6.2831853; d = mat2( cos( a ), sin( a ), -sin( a ), cos( a ) ) * d;
        float leaf = 1.0 - length( vec2( d.x / 0.62, d.y / ( 0.27 * ( 1.0 - d.x * 0.6 ) ) ) );
        float lift = ( 0.3 + 0.7 * hash( id, 74.0 + fk ) ) * ( 0.55 + fk * 0.15 );
        if ( leaf > 0.0 && lift > h ) { h = lift; c = mix( px( 108.0, 140.0, 82.0 ), px( 172.0, 198.0, 136.0 ), hash( id, 78.0 + fk ) ) * ( 0.8 + 0.25 * lift ) * ( 0.88 + 0.16 * smoothstep( 0.0, 0.05, abs( d.y ) ) ); }
      }
    }
    s.c = c; s.h = h; s.r = 0.5 - h * 0.2;
  } else if ( uKind == 17 ) { // stucco: trowelled plaster
    float swirl = fbm( uv + vec2( mid, broad ) * 0.12, vec2( 9.0 ), 5, 80.0 ), nub = ridged( uv, vec2( 40.0 ), 2, 81.0 );
    s.c = px( 222.0, 219.0, 212.0 ) * ( 0.985 + broad * 0.045 + swirl * 0.05 ); s.h = 0.5 + swirl * 0.42 + nub * 0.16; s.r = 0.52 + swirl * 0.2;
  } else if ( uKind == 18 ) { // corrugated sheet: rolled ribs, laps, runs of dirt
    float a = uv.x * 16.0 * 6.2831853, rib = 0.5 + 0.5 * sin( a ), lap = smoothstep( 0.008, 0.0, abs( uv.y - 0.5 ) );
    float run = sat( fbm( uv, vec2( 32.0, 2.0 ), 4, 82.0 ) + 0.1 );
    s.c = px( 200.0, 202.0, 206.0 ) * ( 0.97 + broad * 0.06 + fine * 0.03 ) * ( 1.0 - run * 0.24 ) * ( 0.8 + rib * 0.22 ); s.c *= 1.0 - lap * 0.3; s.h = rib; s.r = 0.42 + run * 0.4 + broad * 0.12;
  } else if ( uKind == 19 ) { // hide: short hair lying one way
    vec2 w = uv + vec2( broad * 0.05, 0.0 );
    float hair = fbm( w, vec2( 120.0, 14.0 ), 3, 83.0 );
    s.c = px( 203.0, 198.0, 190.0 ) * ( 0.96 + hair * 0.34 + broad * 0.12 ); s.h = 0.5 + hair * 0.7; s.r = 0.55 - hair * 0.3;
  } else if ( uKind == 22 ) { // paving slabs, 60 cm, set by hand
    vec4 b = courses( uv, vec2( 4.0 ), 0.5, 84.0 );
    float edge = b.w + fine * 0.0012, face = smoothstep( 0.0022, 0.0062, edge );
    vec3 c = px( 160.0, 156.0, 148.0 ) * ( 0.9 + b.z * 0.2 + mid * 0.12 + fine * 0.16 + grain * 0.05 );
    s.c = mix( px( 84.0, 79.0, 70.0 ) * ( 0.9 + fine * 0.6 ), c, face ); s.h = face * ( 0.8 + ( b.z - 0.5 ) * 0.16 + fine * 0.09 ); s.r = mix( 0.8, 0.44 + mid * 0.24 + fine * 0.16, face );
  } else { // cracked plates: lava, ice and dried mud
    vec2 w = uv + vec2( mid, broad ) * 0.03;
    vec3 p = cells( w, vec2( 5.0 ), 85.0, 0.9 ), q = cells( w, vec2( 16.0 ), 86.0, 0.95 );
    float plate = smoothstep( 0.0, 0.09, p.y - p.x ), small = smoothstep( 0.0, 0.1, q.y - q.x );
    vec3 chips = stones( uv, 70.0, 87.0, 0.35, 0.5 ), hole = cells( uv, vec2( 90.0 ), 88.0, 1.0 ); float pore = smoothstep( 0.3, 0.05, hole.x ) * step( 0.6, hole.z );
    s.h = plate * ( 0.62 + p.z * 0.26 ) * ( 0.88 + small * 0.12 ) + fine * 0.1 + mid * 0.1 + chips.x * 0.12 - pore * 0.05;
    s.c = px( 182.0, 179.0, 176.0 ) * ( 0.5 + 0.5 * plate ) * ( 0.84 + p.z * 0.24 + fine * 0.42 + mid * 0.22 + small * 0.05 - pore * 0.16 + chips.z * ( chips.y - 0.4 ) * 0.4 + grain * 0.08 ); s.r = 0.62 - plate * 0.18;
  }
  return s;
}

void main() {
  S s = surface( vUv );
  oColor = vec4( clamp( s.c, 0.0, 1.0 ), 1.0 );
  oRelief = vec4( clamp( s.h, 0.0, 1.0 ), clamp( s.r, 0.0, 1.0 ), 0.0, 1.0 );
}
`;

// Steepness is per texel, so every surface answers the same normalScale alike.
const RELIEF_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D tRelief;
uniform float uTexel;
out vec4 oRelief;
float h( float x, float y ) { return texture( tRelief, vUv + vec2( x, y ) * uTexel ).r; }
void main() {
  vec2 d = vec2( h( 1.0, 0.0 ) - h( -1.0, 0.0 ), h( 0.0, 1.0 ) - h( 0.0, -1.0 ) );
  vec3 n = normalize( vec3( -d * 2.6, 1.0 ) );
  oRelief = vec4( n.xy * 0.5 + 0.5, texture( tRelief, vUv ).rg );
}
`;

export type SurfaceTextures = Record<SurfaceName, THREE.Texture> & Record<`${SurfaceName}Normal`, THREE.Texture>;

/** Draws every surface and reads it back, so materials may clone and re-tile the results like any image. */
export function bakeSurfaces(renderer: THREE.WebGLRenderer, size: number): SurfaceTextures {
  const plain = { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
  const drawn = new THREE.WebGLRenderTarget(size, size, { ...plain, count: 2 });
  drawn.textures[1].type = THREE.HalfFloatType;
  const relief = new THREE.WebGLRenderTarget(size, size, plain);
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...uniforms, uTexel: { value: 1 / size } },
    vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const draw = pass(FRAGMENT, { uKind: { value: 0 } });
  const emboss = pass(RELIEF_FRAGMENT, { tRelief: { value: drawn.textures[1] } });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), draw as THREE.Material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const camera = new THREE.Camera();
  const previous = renderer.getRenderTarget();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const out = {} as Record<string, THREE.Texture>;
  SURFACES.forEach((name, kind) => {
    draw.uniforms.uKind.value = kind;
    for (const [mode, target] of [drawn, relief].entries()) {
      quad.material = mode ? emboss : draw;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      const data = new Uint8Array(size * size * 4);
      renderer.readRenderTargetPixels(target, 0, 0, size, size, data);
      const texture = new THREE.DataTexture(data, size, size);
      texture.colorSpace = mode ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = anisotropy;
      texture.repeat.set(...REPEAT[name]);
      texture.name = mode ? `${name}Normal` : name;
      texture.needsUpdate = true;
      out[texture.name] = texture;
    }
  });
  renderer.setRenderTarget(previous);
  for (const used of [drawn, relief, draw, emboss]) used.dispose();
  quad.geometry.dispose();
  return out as SurfaceTextures;
}

/** Gives a surface real depth close up: `metres` from its lowest point to its highest. */
export function deepen(material: THREE.MeshStandardMaterial, metres: number): THREE.MeshStandardMaterial {
  material.defines = { ...material.defines, TF_RELIEF: metres.toFixed(3) };
  return material;
}

/**
 * Lays a surface on a shape that has no texture coordinates, from whichever side faces it. `GRAIN_AT` goes
 * into the colour, given `vP` (place), `vFace` (which way it faces) and `uTile` (copies to a metre); it
 * leaves `grain`, one on average. `GRAIN_NORMAL` then makes it stand out.
 */
export const GRAIN_HEAD = 'uniform float uTile; uniform sampler2D uSkin, uSkinRelief; vec2 skinSlope = vec2( 0.0 ), skinAt, gx, gy;';
export const GRAIN_AT = /* glsl */ `
  vec3 side_ = abs( vFace ), px = dFdx( vP ) * uTile, py = dFdy( vP ) * uTile, pt = vP * uTile;
  if ( side_.y > max( side_.x, side_.z ) ) { skinAt = pt.xz; gx = px.xz; gy = py.xz; } else if ( side_.x > side_.z ) { skinAt = pt.zy; gx = px.zy; gy = py.zy; } else { skinAt = pt.xy; gx = px.xy; gy = py.xy; }
  const vec3 grey = vec3( 0.2126, 0.7152, 0.0722 );
  float grain = dot( textureGrad( uSkin, skinAt, gx, gy ).rgb, grey ) / max( 0.02, dot( textureLod( uSkin, skinAt, 9.0 ).rgb, grey ) );
  skinSlope = textureGrad( uSkinRelief, skinAt, gx, gy ).xy * 2.0 - 1.0;`;
export const GRAIN_NORMAL = /* glsl */ `{ // Its two directions, as seen from here.
  vec3 dx = dFdx( -vViewPosition ), dy = dFdy( -vViewPosition ), ax = cross( dy, normal ), ay = cross( normal, dx );
  vec3 along = ax * gx.x + ay * gy.x, up_ = ax * gx.y + ay * gy.y; float size_ = inversesqrt( max( max( dot( along, along ), dot( up_, up_ ) ), 1e-12 ) );
  normal = normalize( normal + ( along * skinSlope.x + up_ * skinSlope.y ) * size_ * 0.9 ); }`;

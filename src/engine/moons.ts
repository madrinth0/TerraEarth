import * as THREE from 'three';
import { stream } from './galaxyMap';
import { CORE_FOG_GLSL, coreUniforms } from './renderCore';

/** Other worlds in the sky of a world: one to three round discs, shaded as the globes they are, some of them ringed. */
export function createMoons(seed: number, ground: readonly [string, string, string], airless: boolean): THREE.Mesh {
  const rand = stream(seed ^ 0x41c64e6d), n = 1 + Math.floor(rand() * 3), at: number[] = [], corner: number[] = [], look: number[] = [], tint: number[] = [], index: number[] = [], color = new THREE.Color();
  for (let i = 0; i < n; i++) {
    // The first is the great one: at times a planet that fills a good part of the sky.
    const giant = i === 0 && rand() < 0.55, size = i ? 0.012 + rand() * 0.03 : giant ? 0.16 + rand() * 0.16 : 0.05 + rand() * 0.05, yaw = rand() * 6.28, high = giant ? 0.2 + rand() * 0.3 : 0.3 + rand() * 0.6;
    const dir = [Math.sin(yaw) * Math.cos(high), Math.sin(high), Math.cos(yaw) * Math.cos(high)];
    color.set(ground[1]).offsetHSL(rand() * 0.5 - 0.25, 0.05, 0).lerp(new THREE.Color('#b8b0a4'), giant ? 0.25 : 0.6);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { at.push(...dir); corner.push(x, y); look.push(size, giant ? 1 : 0, giant && seed % 2 ? 1 : 0, seed % 97 + i * 11); tint.push(color.r, color.g, color.b); }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2)).setAttribute('aLook', new THREE.Float32BufferAttribute(look, 4)).setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 3)).setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    // Not marked transparent: that would draw it after the houses, and over them.
    depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide, uniforms: { ...coreUniforms, uAir: { value: airless ? 0 : 1 } },
    vertexShader: `attribute vec2 aCorner; attribute vec4 aLook; attribute vec3 aTint; varying vec2 vAt; varying vec4 vLook; varying vec3 vTint, vRight, vTop, vDir;
      void main() { vDir = position; vRight = normalize( cross( position, vec3( 0.0, 1.0, 0.0 ) ) ); vTop = cross( vRight, position ); vAt = aCorner * ( aLook.z > 0.5 ? 2.5 : 1.03 ); vLook = aLook; vTint = aTint;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( ( position + ( vRight * vAt.x + vTop * vAt.y ) * aLook.x ) * 20000.0, 1.0 ); }`,
    fragmentShader: `varying vec2 vAt; varying vec4 vLook; varying vec3 vTint, vRight, vTop, vDir; uniform float uAir;
      ${CORE_FOG_GLSL}
      float h3( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
      float n3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( mix( h3( i ), h3( i + vec3( 1, 0, 0 ) ), f.x ), mix( h3( i + vec3( 0, 1, 0 ) ), h3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( h3( i + vec3( 0, 0, 1 ) ), h3( i + vec3( 1, 0, 1 ) ), f.x ), mix( h3( i + vec3( 0, 1, 1 ) ), h3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
      float f3( vec3 p ) { return n3( p ) * 0.5 + n3( p * 2.07 + 3.0 ) * 0.27 + n3( p * 4.3 + 7.0 ) * 0.15 + n3( p * 8.9 ) * 0.08; }
      // A floor, a bright rim and a shadowed wall for each of many bowls.
      vec2 bowls( vec3 p ) { vec3 i = floor( p ), f = fract( p ); float best = 9.0, own = 0.0; for ( int k = 0; k < 8; k++ ) { vec3 g = vec3( k & 1, ( k >> 1 ) & 1, k >> 2 ), c = g + 0.2 + 0.6 * vec3( h3( i + g ), h3( i + g + 19.0 ), h3( i + g + 47.0 ) ) - 0.5; float d = length( c - f ) / ( 0.16 + 0.3 * h3( i + g + 5.0 ) ); if ( d < best ) { best = d; own = h3( i + g + 9.0 ); } }
        return vec2( smoothstep( 1.0, 0.75, best ) * -0.22 + smoothstep( 0.25, 0.0, abs( best - 1.05 ) ) * 0.3, own ); }
      void main() {
        float r2 = dot( vAt, vAt ), edge = fwidth( vAt.x ) * 1.2; vec3 sun = tfSun.xyz, lit = vec3( 0.0 ); float cover = 0.0, body = smoothstep( 1.0, 1.0 - edge * 2.0, r2 );
        float seed = vLook.w; vec3 pole = normalize( vec3( 0.35, 1.0, -0.2 + fract( seed * 0.37 ) * 0.5 ) );
        // Light comes from far behind the eye's horizon too: a disc near the sun is a crescent, one opposite it is full.
        vec3 light = normalize( sun - vDir * 0.35 );
        if ( body > 0.0 ) {
          vec3 n = normalize( vRight * vAt.x + vTop * vAt.y - vDir * sqrt( max( 0.0, 1.0 - r2 ) ) ), p = n * 2.2 + seed; vec3 c; float bump = 0.0;
          if ( vLook.y > 0.5 ) { float lat = dot( n, pole ), swirl = f3( vec3( n.x * 3.0, lat * 13.0, n.z * 3.0 ) + seed ), belt = sin( lat * 21.0 + swirl * 4.6 + seed ) * 0.5 + 0.5;
            c = mix( vTint * 0.5, mix( vTint, vec3( 0.95, 0.9, 0.82 ), 0.55 ), belt ) * ( 0.8 + 0.4 * f3( vec3( n.xz * 9.0, lat * 46.0 ).xzy + swirl * 2.0 ) );
            vec3 eye_ = normalize( vRight * 0.35 + vTop * -0.28 - vDir * 0.85 ); float storm = length( ( n - eye_ ) * vec3( 1.0, 2.0, 1.0 ) ); c = mix( c, vTint * vec3( 1.5, 0.75, 0.5 ), smoothstep( 0.2, 0.12, storm ) * 0.8 ); }
          else { float seas = smoothstep( 0.44, 0.58, f3( p * 1.3 ) ); vec2 a = bowls( p * 2.4 ), b = bowls( p * 6.1 + 3.0 ); bump = a.x + b.x * 0.6;
            c = vTint * mix( 0.55, 1.15, seas ) * ( 0.8 + 0.4 * f3( p * 7.0 ) ) * ( 1.0 + bump ); }
          float day = dot( n, light ) + bump * 0.12, lamb = smoothstep( -0.03, 1.0, day ) * 1.15;
          vec3 air = tfHazeColor( vDir ) * uAir;
          lit = c * lamb * vec3( 1.0, 0.95, 0.88 ) * 0.85 + ( vLook.y > 0.5 ? vTint * pow( 1.0 - sqrt( max( 0.0, 1.0 - r2 ) ), 3.0 ) * smoothstep( -0.2, 0.4, day ) * 0.5 : vec3( 0.0 ) );
          // By day the air in front washes a disc out, and its dark side is simply sky.
          cover = body * mix( 1.0, clamp( lamb * 1.6, 0.0, 1.0 ) * 0.85, uAir * smoothstep( 0.02, 0.2, dot( air, vec3( 0.33 ) ) ) );
          lit = mix( lit, air, uAir * ( 0.22 + 0.5 * exp( -max( vDir.y, 0.0 ) * 6.0 ) ) ) * cover;
        }
        if ( vLook.z > 0.5 ) {
          // The plane of the rings, met by the line of sight; the near half passes in front.
          vec3 ray = vRight * vAt.x + vTop * vAt.y; float s = -dot( ray, pole ) / dot( vDir, pole ); vec3 hit = ray + vDir * s; float d = length( hit );
          bool front = s < 0.0; float band = smoothstep( 1.3, 1.36, d ) * smoothstep( 2.4, 2.3, d ) * ( 0.35 + 0.65 * n3( vec3( d * 23.0, seed, 1.0 ) ) ) * ( 1.0 - 0.85 * smoothstep( 0.03, 0.0, abs( d - 1.92 ) ) );
          float along = dot( hit, light ), shade = along < 0.0 ? mix( 0.14, 1.0, smoothstep( 0.94, 1.06, length( hit - light * along ) ) ) : 1.0; float a = band * 0.8 * ( front ? 1.0 : 1.0 - body ) * mix( 1.0, 0.6, uAir );
          vec3 c = mix( vTint, vec3( 0.92, 0.86, 0.76 ), 0.6 ) * shade * 0.7; c = mix( c, tfHazeColor( vDir ), uAir * 0.3 ); lit = lit * ( 1.0 - a ) + c * a; cover = cover + a * ( 1.0 - cover );
        }
        if ( cover < 0.002 ) discard;
        // Settles behind the haze of the horizon.
        float rise = mix( 1.0, smoothstep( -0.01, 0.12, normalize( vDir + ( vRight * vAt.x + vTop * vAt.y ) * vLook.x ).y ), uAir );
        gl_FragColor = vec4( lit / max( cover, 1e-3 ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4( gl_FragColor.rgb, 1.0 ) * cover * rise;
      }`,
  }));
  mesh.renderOrder = -9.5;
  mesh.frustumCulled = false;
  mesh.name = 'Moons';
  return mesh;
}

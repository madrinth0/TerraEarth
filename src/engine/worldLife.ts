import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { GRAIN_AT, GRAIN_HEAD, GRAIN_NORMAL } from './surfaceTextures';
import { rng } from './worldRelief';

type Clock = { value: number };

const ROCK_NOISE = `float r3( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
      float rn( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( mix( r3( i ), r3( i + vec3( 1, 0, 0 ) ), f.x ), mix( r3( i + vec3( 0, 1, 0 ) ), r3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( r3( i + vec3( 0, 0, 1 ) ), r3( i + vec3( 1, 0, 1 ) ), f.x ), mix( r3( i + vec3( 0, 1, 1 ) ), r3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`;

/** Painted growth and stonework: vertex colours, light of its own (`aGlow`), tops that move with the air. */
export function growthMaterial(uTime: Clock, sway: number, textures: ProceduralTextureBundle, stone = false): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
  const skin = stone ? 'mountainRock' : 'stuccoWall';
  material.customProgramCacheKey = () => (stone ? 'tf-outcrop' : 'tf-growth');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { tfTime: uTime, uSway: { value: sway }, uSkin: { value: textures[skin] }, uSkinRelief: { value: textures[`${skin}Normal`] }, uTile: { value: stone ? 0.2 : 0.9 } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow; uniform float tfTime, uSway; varying vec3 vP, vFace;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlow = aGlow;
${stone ? 'vP = ( instanceMatrix * vec4( position, 1.0 ) ).xyz; vFace = mat3( instanceMatrix ) * normal;' : 'vP = position; vFace = normal;'}
      #ifdef USE_INSTANCING
        vec2 stand = instanceMatrix[ 3 ].xz; float bend = uSway * min( position.y * position.y * 0.05 + position.y * 0.1, 3.0 );
        transformed.xz += bend * vec2( sin( tfTime * 1.1 + stand.x * 0.09 + stand.y * 0.05 ) + 0.4 * sin( tfTime * 2.7 + stand.y * 0.6 ), cos( tfTime * 0.9 + stand.x * 0.07 ) );
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying float vGlow; uniform float tfTime; varying vec3 vP, vFace; ${GRAIN_HEAD}
${ROCK_NOISE}`)
      .replace('#include <color_fragment>', stone ? `#include <color_fragment>
      ${GRAIN_AT}
      float beds = rn( vec3( vP.x * 0.05, vP.y * 0.9 + rn( vP * 0.13 ) * 2.4, vP.z * 0.05 ) );
      diffuseColor.rgb *= ( 0.5 + beds * 0.75 ) * mix( 1.0, grain, 0.8 );` : `#include <color_fragment>
      ${GRAIN_AT}
      // Fibres along the stems, darker blotches and pale flecks on what spreads out.
      float spread = smoothstep( 0.35, 0.8, normalize( vFace ).y ), fleck = smoothstep( 0.66, 0.74, rn( vP * 4.3 + 7.0 ) );
      diffuseColor.rgb *= mix( 1.0, grain, 0.7 ) * mix( 0.62 + 0.76 * rn( vP * vec3( 9.0, 0.7, 9.0 ) ), 0.7 + 0.6 * rn( vP * 1.7 ), spread );
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.5 + 0.35, fleck * spread * 0.7 );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GRAIN_NORMAL}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * ( 0.8 + 0.2 * sin( tfTime * 0.8 ) );');
  };
  return material;
}

interface Strewn { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; count: number; span: number; seed: number; size: (u: number) => number; squash: number; sink: number; ground: (x: number, z: number) => number | null }

/**
 * Small things around the visitor's feet. Each keeps its place until it is left behind, then takes one
 * ahead; it shrinks away in the shader before that, so only the few that jumped cost anything.
 */
export function strew({ geometry, material, count, span, seed, size, squash, sink, ground }: Strewn): { mesh: THREE.InstancedMesh; follow: (x: number, z: number) => void } {
  const mesh = new THREE.InstancedMesh(geometry, material, count), rand = rng(seed), own = new Float32Array(count * 4).map(rand);
  const at = new Float64Array(count * 2).fill(NaN), here = { value: new THREE.Vector2() }, dummy = new THREE.Object3D(), tint = new THREE.Color(), earlier = material.onBeforeCompile, key = material.customProgramCacheKey();
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  material.customProgramCacheKey = () => `${key}-strewn`;
  material.onBeforeCompile = (shader, renderer) => {
    earlier.call(material, shader, renderer);
    Object.assign(shader.uniforms, { uHere: here, uSpan: { value: span } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uHere; uniform float uSpan;')
      .replace('#include <project_vertex>', 'transformed *= 1.0 - smoothstep( uSpan * 0.34, uSpan * 0.47, distance( instanceMatrix[ 3 ].xz, uHere ) );\n#include <project_vertex>');
  };
  for (let i = 0; i < count; i++) mesh.setColorAt(i, tint.setScalar(0.65 + own[i * 4 + 3] * 0.6));
  let lastX = NaN, lastZ = NaN;
  return {
    mesh,
    follow(px, pz) {
      here.value.set(px, pz);
      if (Math.hypot(px - lastX, pz - lastZ) < 3) return;
      lastX = px; lastZ = pz;
      let moved = false;
      for (let i = 0; i < count; i++) {
        const u = own[i * 4] * span, v = own[i * 4 + 1] * span, x = u + span * Math.round((px - u) / span), z = v + span * Math.round((pz - v) / span);
        if (x === at[i * 2] && z === at[i * 2 + 1]) continue;
        at[i * 2] = x; at[i * 2 + 1] = z;
        moved = true;
        const h = ground(x, z), turn = own[i * 4 + 3], s = h === null ? 0 : size(own[i * 4 + 2]);
        dummy.position.set(x, (h ?? 0) - s * sink, z);
        dummy.rotation.set(0, turn * 6.28, 0);
        dummy.scale.set(s, s * squash * (0.8 + turn * 0.5), s * (squash === 1 ? 1 : 0.8 + turn * 0.4));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Seas of other worlds: small waves near by, a sky-coloured sheen far off, light within if they have it. */
export function waterMaterial(uTime: Clock, color: string, light: string, glow: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.93 });
  material.customProgramCacheKey = () => 'tf-alien-sea';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { tfTime: uTime, tfLight: { value: new THREE.Color(light) }, uGlow: { value: glow } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSea;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSea = ( modelMatrix * vec4( position, 1.0 ) ).xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vSea; uniform float tfTime, uGlow; uniform vec3 tfLight;
      ${ROCK_NOISE}
      vec2 wave( vec2 d, float k, float s, float a ) { return d * k * a * cos( dot( d, vSea ) * k + tfTime * s ); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      float far_ = length( vViewPosition ), near_ = 1.0 - smoothstep( 30.0, 260.0, far_ );
      vec2 lap = wave( vec2( 0.8, 0.6 ), 0.21, 0.9, 0.22 ) + wave( vec2( -0.35, 0.94 ), 0.37, 1.3, 0.11 )
        + near_ * ( wave( vec2( 0.96, -0.28 ), 1.3, 2.2, 0.022 ) + wave( vec2( -0.7, -0.71 ), 2.1, 2.9, 0.014 ) + wave( vec2( 0.2, 0.98 ), 3.7, 3.8, 0.008 ) );
      normal = normalize( normal - ( viewMatrix * vec4( lap.x, 0.0, lap.y, 0.0 ) ).xyz * mix( 0.25, 1.0, 1.0 - smoothstep( 200.0, 1500.0, far_ ) ) );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float streak = sin( vSea.x * 0.05 + sin( vSea.y * 0.07 + tfTime * 0.2 ) * 2.0 ) * sin( vSea.y * 0.043 + sin( vSea.x * 0.06 - tfTime * 0.15 ) * 2.0 );
      // A lake with light in it carries scum: dark rafts with a pale rim, torn by the drift.
      if ( uGlow > 0.0 ) { vec2 q = vSea + vec2( tfTime * 0.25, 0.0 ); float raft = 0.0, a = 0.55, k = 0.045; for ( int i = 0; i < 4; i ++ ) { raft += a * rn( vec3( q * k + float( i ) * 9.0, tfTime * 0.03 ) ); a *= 0.5; k *= 2.3; }
        float skin_ = smoothstep( 0.52, 0.56, raft ), rim = skin_ * smoothstep( 0.64, 0.56, raft ); diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.45 + 0.02, skin_ ) + rim * vec3( 0.11, 0.1, 0.06 ); roughnessFactor = mix( roughnessFactor, 0.8, skin_ ); }
      totalEmissiveRadiance += tfLight * uGlow * ( 0.35 + 0.65 * smoothstep( 0.1, 0.9, streak ) );`);
  };
  return material;
}

/** Soft-bodied creatures that float over living worlds, pulsing as they go. */
export function createDrifters(uTime: Clock, body: string, light: string): { mesh: THREE.InstancedMesh; update: (elapsed: number, here: THREE.Vector3, height: (x: number, z: number) => number) => void } {
  const COUNT = 26, bell = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(1, 0.72, 1), parts = [bell.toNonIndexed()];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.28, strip = new THREE.PlaneGeometry(0.1, 3 + (i % 3) * 0.8, 1, 9);
    parts.push(strip.translate(0, -strip.parameters.height / 2 - 0.05, 0).rotateY(a).translate(Math.sin(a) * 0.7, 0, Math.cos(a) * 0.7).toNonIndexed());
  }
  const geometry = mergeGeometries(parts)!;
  const material = new THREE.MeshStandardMaterial({ color: body, emissive: light, emissiveIntensity: 0.45, roughness: 0.35, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false });
  material.customProgramCacheKey = () => 'tf-drifter';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tfTime = uTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float tfTime; varying float vRim;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float beat = tfTime * 1.5 + float( gl_InstanceID ) * 2.4, low = max( -position.y, 0.0 ); vRim = low > 0.0 ? 0.6 : 1.0 - position.y;
      transformed.xz *= 1.0 + 0.16 * sin( beat ) * ( 1.0 - clamp( position.y, 0.0, 1.0 ) ) * step( low, 0.4 );
      transformed.xz += vec2( sin( beat * 0.6 - low * 1.5 ), cos( beat * 0.5 - low * 1.2 ) ) * low * 0.13;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRim;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vRim * vRim * 1.6;');
  };
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT), rand = rng(55), own = Array.from({ length: COUNT }, () => [rand(), rand(), rand(), rand()]), dummy = new THREE.Object3D(), SPAN = 420;
  mesh.frustumCulled = false;
  return {
    mesh,
    update(t, here, height) {
      own.forEach(([u, v, w, s], i) => {
        const lane = u * SPAN + t * (0.6 + s), across = v * SPAN + Math.sin(t * 0.07 + w * 6) * 12;
        const x = lane + SPAN * Math.round((here.x - lane) / SPAN), z = across + SPAN * Math.round((here.z - across) / SPAN);
        const rim = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - here.x, z - here.z), SPAN * 0.36, SPAN * 0.48), size = (0.6 + s * s * 4.2) * rim;
        dummy.position.set(x, height(x, z) + 9 + w * 34 + size * 2 + Math.sin(t * 1.5 + i * 2.4) * 0.4, z);
        dummy.rotation.set(0.16 * Math.sin(t * 0.3 + i), i, -0.16);
        dummy.scale.setScalar(Math.max(size, 1e-3));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Loops of fire standing over the face of a star. */
export function createProminences(uTime: Clock): THREE.Group {
  const group = new THREE.Group(), rand = rng(23);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { tfTime: uTime },
    vertexShader: `uniform float tfTime; varying vec2 vUv; varying float vFace;
      void main() { vUv = uv; vec3 n = normalize( normalMatrix * normal ); vec3 p = position; float girth = 30.0 + 150.0 * pow( abs( uv.x - 0.5 ) * 2.0, 2.0 );
        p += vec3( sin( uv.x * 9.0 + tfTime * 0.21 + modelMatrix[ 3 ].x ), cos( uv.x * 7.0 - tfTime * 0.17 ), sin( uv.x * 11.0 + tfTime * 0.13 ) ) * girth * 0.22 + normal * girth * 0.12;
        vec4 mv = modelViewMatrix * vec4( p, 1.0 ); vFace = abs( dot( n, normalize( mv.xyz ) ) ); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float tfTime; varying vec2 vUv; varying float vFace;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5 ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
      void main() { vec2 p = vec2( vUv.x * 26.0 - tfTime * 0.7, vUv.y * 6.0 ); float s = n( p ) * 0.6 + n( p * vec2( 2.6, 3.0 ) + 7.0 ) * 0.4;
        float a = pow( vFace, 3.0 ) * smoothstep( 0.4, 0.95, s ) * 0.55;
        gl_FragColor = vec4( mix( vec3( 1.0, 0.16, 0.02 ), vec3( 1.0, 0.72, 0.3 ), s ) * a * 1.5, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.28, r = 620 + rand() * 2100, high = 130 + rand() * 420, turn = rand() * 6.28;
    for (let k = 0; k < 4; k++) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(high * (0.8 + k * 0.09), high * (0.05 + rand() * 0.07), 10, 56, Math.PI), material);
      arc.scale.set(0.8 + k * 0.1, 1.1, 1);
      arc.position.set(Math.sin(a) * r, -60, -Math.cos(a) * r);
      arc.rotation.set((rand() - 0.5) * 0.5, turn + (rand() - 0.5) * 0.35, 0);
      group.add(arc);
    }
  }
  return group;
}

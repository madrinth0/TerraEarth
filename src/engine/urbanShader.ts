import * as THREE from 'three';
import type { ShaderEnhancementConfig } from '../types';
import { FACADE, type FacadeLayer } from './facadeAtlas';

/**
 * Surface shading for the built world.
 *
 * Facades read pre-baked PBR texture arrays (see facadeAtlas.ts): two fetches per pixel, plus one
 * more pair and a single ray/box test for glass close to the viewer. Ground surfaces use one small
 * tiling noise texture. Nothing here evaluates procedural noise per pixel.
 */
export interface UrbanShaderUniforms {
  uUfEnabled: { value: number };
  uUfParallaxDepth: { value: number };
  uUfFacadeRelief: { value: number };
  uUfGlassReflectivity: { value: number };
  uUfMicroDetail: { value: number };
  uUfWindowGlow: { value: number };
  uUfNightFactor: { value: number };
  /** 1 in a headset without HeadsetGlow, where sprites stand in for it. */
  uUfLampHalo: { value: number };
  uUfSunDir: { value: THREE.Vector3 };
  uUfSkyHorizon: { value: THREE.Color };
  uUfSkyZenith: { value: THREE.Color };
  uUfTime: { value: number };
  uUfWetness: { value: number };
  uUfRainIntensity: { value: number };
  uUfSnowCover: { value: number };
  uUfScatterStrength: { value: number };
  uUfSpaceFactor: { value: number };
  tfFacadeAlbedo: { value: THREE.Texture | null };
  tfFacadeDetail: { value: THREE.Texture | null };
  tfNoise: { value: THREE.Texture | null };
  /** Planar reflection: texture, world -> reflection-clip matrix, and x: plane height, y: strength. */
  tfReflMap: { value: THREE.Texture | null };
  tfReflMatrix: { value: THREE.Matrix4 };
  tfReflPlane: { value: THREE.Vector2 };
}

/** 256² tiling RGBA value noise: four independent octave mixes. */
function createNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 90210;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(size * size);
    let amplitude = 0.5;
    for (let period = 4 << (channel & 1); period <= 128; period *= 2) {
      const lattice = Float32Array.from({ length: period * period }, rand);
      for (let y = 0; y < size; y++) {
        const gy = (y / size) * period;
        const y0 = Math.floor(gy);
        const fy = (gy - y0) * (gy - y0) * (3 - 2 * (gy - y0));
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * period;
          const x0 = Math.floor(gx);
          const fx = (gx - x0) * (gx - x0) * (3 - 2 * (gx - x0));
          const x1 = (x0 + 1) % period;
          const y1 = (y0 + 1) % period;
          const top = lattice[y0 * period + x0] * (1 - fx) + lattice[y0 * period + x1] * fx;
          const bottom = lattice[y1 * period + x0] * (1 - fx) + lattice[y1 * period + x1] * fx;
          sum[y * size + x] += (top * (1 - fy) + bottom * fy) * amplitude;
        }
      }
      amplitude *= 0.55;
    }
    let min = Infinity;
    let max = -Infinity;
    for (const v of sum) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = ((sum[i] - min) / (max - min)) * 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createUrbanShaderUniforms(config: ShaderEnhancementConfig): UrbanShaderUniforms {
  const uniforms: UrbanShaderUniforms = {
    uUfEnabled: { value: 1 },
    uUfParallaxDepth: { value: 0 },
    uUfFacadeRelief: { value: 0 },
    uUfGlassReflectivity: { value: 0 },
    uUfMicroDetail: { value: 0 },
    uUfWindowGlow: { value: 0 },
    uUfNightFactor: { value: 0.15 },
    uUfLampHalo: { value: 0 },
    uUfSunDir: { value: new THREE.Vector3(0.6, 0.35, 0.7).normalize() },
    uUfSkyHorizon: { value: new THREE.Color('#f6b97a') },
    uUfSkyZenith: { value: new THREE.Color('#1d4b8f') },
    uUfTime: { value: 0 },
    uUfWetness: { value: 0.08 },
    uUfRainIntensity: { value: 0 },
    uUfSnowCover: { value: 0 },
    uUfScatterStrength: { value: 0.78 },
    uUfSpaceFactor: { value: 0 },
    tfFacadeAlbedo: { value: null },
    tfFacadeDetail: { value: null },
    tfNoise: { value: createNoiseTexture() },
    tfReflMap: { value: null },
    tfReflMatrix: { value: new THREE.Matrix4() },
    tfReflPlane: { value: new THREE.Vector2(0, 0) },
  };
  syncUrbanShaderUniforms(uniforms, config);
  return uniforms;
}

export function syncUrbanShaderUniforms(uniforms: UrbanShaderUniforms, config: ShaderEnhancementConfig): void {
  uniforms.uUfEnabled.value = config.enabled ? 1 : 0;
  uniforms.uUfParallaxDepth.value = config.enabled ? config.parallaxDepth : 0;
  uniforms.uUfFacadeRelief.value = config.facadeRelief;
  uniforms.uUfGlassReflectivity.value = config.glassReflectivity;
  uniforms.uUfMicroDetail.value = config.microDetailBlend;
  uniforms.uUfWindowGlow.value = config.windowGlow;
}

const WORLD_VARYINGS_VERTEX = /* glsl */ `
  vec4 tfWorld = vec4( transformed, 1.0 );
  vec3 tfObjN = objectNormal;
  #ifdef USE_INSTANCING
    tfWorld = instanceMatrix * tfWorld;
    // Inverse-scale the normal so stretched instances still shade correctly.
    vec3 tfS2 = vec3( dot( instanceMatrix[0].xyz, instanceMatrix[0].xyz ), dot( instanceMatrix[1].xyz, instanceMatrix[1].xyz ), dot( instanceMatrix[2].xyz, instanceMatrix[2].xyz ) );
    tfObjN = mat3( instanceMatrix ) * ( tfObjN / max( tfS2, vec3( 1e-8 ) ) );
  #endif
  vTfPos = ( modelMatrix * tfWorld ).xyz;
  vTfNormal = normalize( mat3( modelMatrix ) * tfObjN );
`;

const FACADE_FRAGMENT_PARS = /* glsl */ `
uniform sampler2DArray tfFacadeAlbedo;
uniform sampler2DArray tfFacadeDetail;
uniform sampler2D tfNoise;
uniform float uUfEnabled, uUfParallaxDepth, uUfFacadeRelief, uUfGlassReflectivity, uUfMicroDetail, uUfWindowGlow;
uniform float uUfNightFactor, uUfWetness, uUfSnowCover, uUfTime;
varying vec3 vTfPos;
varying vec3 vTfNormal;
varying vec2 vFacadeUv;
flat varying vec4 vFacade;
vec4 tfHash4( vec2 p ) {
  vec4 q = fract( vec4( p.xyxy ) * vec4( 0.1031, 0.1030, 0.0973, 0.1099 ) );
  q += dot( q, q.wzxy + 33.33 );
  return fract( ( q.xxyz + q.yzzw ) * q.zywx );
}
`;

const FACADE_MAP_FRAGMENT = /* glsl */ `
  vec2 tfDx = dFdx( vFacadeUv ), tfDy = dFdy( vFacadeUv );
  float tfFoot = max( length( tfDx ), length( tfDy ) );
  vec3 tfRay = vTfPos - cameraPosition;
  float tfDist = length( tfRay );
  vec3 tfV = -tfRay / max( tfDist, 1e-3 );
  vec3 tfN = normalize( vTfNormal );
  vec3 tfT = abs( tfN.y ) > 0.995 ? vec3( 1.0, 0.0, 0.0 ) : normalize( vec3( tfN.z, 0.0, -tfN.x ) );
  vec3 tfB = cross( tfN, tfT );
  float tfLayer = vFacade.x;
  vec2 tfUv = vFacadeUv;
  vec4 tfA = textureGrad( tfFacadeAlbedo, vec3( tfUv, tfLayer ), tfDx, tfDy );
  vec4 tfD = textureGrad( tfFacadeDetail, vec3( tfUv, tfLayer ), tfDx, tfDy );
  vec3 tfVt = vec3( dot( tfV, tfT ), dot( tfV, tfB ), max( dot( tfV, tfN ), 0.12 ) );
  float tfReveal = 0.0;

  // Real window depth: slide the glass plane back into the wall and show the masonry reveal
  // wherever the shifted ray lands outside the opening.
  float tfInset = uUfParallaxDepth * smoothstep( 95.0, 45.0, tfDist );
  if ( tfA.a > 0.37 && tfInset > 0.01 ) {
    float depth = ( tfLayer > 3.5 && tfLayer < 5.5 ) ? 0.05 : 0.30;
    vec2 slid = tfUv - tfVt.xy / tfVt.z * depth * tfInset / vec2( 3.2, 3.6 );
    vec4 a1 = textureGrad( tfFacadeAlbedo, vec3( slid, tfLayer ), tfDx, tfDy );
    if ( a1.a < 0.37 ) {
      tfReveal = 1.0;
      tfA = vec4( a1.rgb, 0.0 );
      tfD = vec4( 0.5, 0.5, 0.9, 0.55 );
    } else {
      tfA = a1;
      tfD = textureGrad( tfFacadeDetail, vec3( slid, tfLayer ), tfDx, tfDy );
      tfUv = slid;
    }
  }

  float tfGlass = smoothstep( 0.62, 0.96, tfA.a );
  float tfTint = 1.0 - smoothstep( 0.04, 0.20, tfA.a );
  vec3 tfWall = tfA.rgb * tfA.rgb;
  vec4 tfMacro = texture2D( tfNoise, vec2( vTfPos.x + vTfPos.z, vTfPos.y * 0.45 ) * 0.021 );
  tfWall *= 0.84 + 0.32 * tfMacro.r;
  if ( tfDist < 14.0 ) {
    float micro = texture2D( tfNoise, vFacadeUv * 2.7 ).g - 0.5;
    tfWall *= 1.0 + micro * 0.5 * uUfMicroDetail * smoothstep( 14.0, 4.0, tfDist ) * ( 1.0 - tfGlass );
  }
  #ifdef TF_FACADE_MESH
    vec3 tfTintColor = vTfTint.rgb;
    float tfVertexAo = vTfTint.a;
  #else
    vec3 tfTintColor = diffuse;
    float tfVertexAo = 1.0;
  #endif
  tfWall *= mix( vec3( 1.0 ), tfTintColor, tfTint );

  // Glass: one deterministic room per bay per storey.
  vec3 tfGlow = vec3( 0.0 );
  vec3 tfPane = vec3( 0.0 );
  vec4 tfRoom = vec4( 0.5 );
  float tfRetail = step( 11.5, tfLayer ) * step( tfLayer, 15.5 );
  if ( tfGlass > 0.01 ) {
    float far = smoothstep( 0.30, 1.1, tfFoot );
    tfRoom = tfHash4( floor( tfUv ) + vFacade.y * vec2( 7.0, 13.0 ) + 3.0 );
    vec2 p = fract( tfUv );
    vec3 wallTone = mix( vec3( 0.50, 0.44, 0.36 ), vec3( 0.42, 0.47, 0.52 ), tfRoom.x );
    vec3 room = wallTone * 0.42;
    if ( uUfEnabled > 0.5 && tfDist < 130.0 ) {
      vec3 rd = vec3( -tfVt.x / 3.2, -tfVt.y / 3.6, tfVt.z / 5.2 );
      vec3 inv = 1.0 / ( abs( rd ) + 1e-4 );
      vec3 t = vec3( ( rd.x > 0.0 ? 1.0 - p.x : p.x ) * inv.x, ( rd.y > 0.0 ? 1.0 - p.y : p.y ) * inv.y, inv.z );
      float hit = min( t.x, min( t.y, t.z ) );
      vec3 q = vec3( p, 0.0 ) + rd * hit;
      vec3 inside = t.y <= hit + 1e-4 ? ( rd.y > 0.0 ? vec3( 0.78 ) : wallTone * 0.35 ) : wallTone;
      // Furniture and ceiling-light silhouettes on the back wall.
      if ( t.z <= hit + 1e-4 ) inside *= q.y < 0.30 + 0.22 * step( 0.5, fract( q.x * 2.0 + tfRoom.w ) ) ? 0.42 : 1.0;
      inside += vec3( 0.9 ) * step( 0.93, q.y ) * step( abs( q.x - 0.5 ), 0.22 ) * step( abs( q.z - 0.5 ), 0.32 );
      room = mix( inside * mix( 1.0, 0.5, q.z ), room, smoothstep( 70.0, 130.0, tfDist ) );
    }
    float blind = tfRetail > 0.5 ? 0.0 : step( 0.52, tfRoom.z ) * tfRoom.w * 0.62;
    float covered = smoothstep( -0.01, 0.01, p.y - ( 0.92 - blind ) ) * step( 0.02, blind );
    covered = mix( covered, 0.22, far );
    float litShare = mix( 0.05, 0.46, uUfNightFactor ) * uUfWindowGlow * 1.3;
    float lit = max( mix( step( tfRoom.y, litShare ), litShare, far ), tfRetail * mix( 0.5, 1.0, uUfNightFactor ) );
    vec3 lamp = mix( vec3( 1.0, 0.62, 0.30 ), vec3( 0.86, 0.93, 1.0 ), step( 0.62, tfRoom.x ) );
    float daylight = 1.0 - uUfNightFactor;
    vec3 screened = mix( room, vec3( 0.55, 0.52, 0.47 ), covered );
    tfGlow = screened * ( lamp * lit * mix( 0.35, 1.5, uUfNightFactor ) * ( 0.5 + 0.8 * uUfWindowGlow ) + vec3( 0.13, 0.15, 0.17 ) * daylight );
    tfPane = vec3( 0.55, 0.52, 0.47 ) * covered * 0.45 + 0.012;
    // Coated glass: each building gets its own tint family.
    float kind = fract( vFacade.y * 0.37 );
    vec3 coat = kind < 0.35 ? vec3( 0.60, 0.74, 0.86 ) : kind < 0.6 ? vec3( 0.70, 0.78, 0.78 ) : kind < 0.8 ? vec3( 0.78, 0.70, 0.60 ) : vec3( 0.56, 0.70, 0.66 );
    tfWall = mix( tfWall, coat, tfGlass );
  }
  float tfUp = smoothstep( 0.6, 0.9, tfN.y );
  float tfSnow = tfUp * smoothstep( 0.25, 0.65, tfMacro.g + uUfSnowCover * 0.6 - 0.15 ) * uUfSnowCover;
  tfWall *= mix( 1.0, 0.72, uUfWetness * ( 1.0 - tfGlass ) );
  tfWall = mix( tfWall, vec3( 0.88, 0.92, 0.97 ), tfSnow );
  diffuseColor.rgb = tfWall;
`;

function injectFacade(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: UrbanShaderUniforms, perVertex: boolean, layer: number, seed: number): void {
  Object.assign(shader.uniforms, uniforms, { TF_FACADE: { value: new THREE.Vector4(layer, seed, 0, 0) } });
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vTfPos;
      varying vec3 vTfNormal;
      varying vec2 vFacadeUv;
      flat varying vec4 vFacade;
      ${perVertex ? 'attribute vec4 aFacade;\nattribute vec4 aTint;\nvarying vec4 vTfTint;' : 'uniform vec4 TF_FACADE;'}`
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      ${WORLD_VARYINGS_VERTEX}
      ${perVertex
        ? 'vFacade = aFacade; vTfTint = vec4( aTint.rgb * aTint.rgb, aTint.a ); vFacadeUv = uv; if ( abs( normal.y ) < 0.5 ) vFacadeUv.y -= tfCrushed / 3.6;'
        : `vFacade = TF_FACADE; vFacadeUv = uv;
        if ( abs( normal.y ) < 0.5 ) vFacadeUv.y -= tfCrushed / 3.6;
        #ifdef USE_INSTANCING
          // Unit archetypes: derive whole bays and storeys from the instance scale.
          vec3 tfScale = sqrt( tfS2 );
          vec3 tfAbs = abs( normal );
          float tfSpan = tfAbs.x > tfAbs.z ? tfScale.z : tfScale.x;
          float tfAlong = tfAbs.x > tfAbs.z ? position.z : position.x;
          vFacadeUv = tfAbs.y > 0.7 ? position.xz * tfScale.xz / 4.0
            : vec2( ( tfAlong + 0.5 ) * max( 1.0, floor( tfSpan / 3.2 + 0.5 ) ), position.y * max( 1.0, floor( tfScale.y / 3.6 + 0.5 ) ) );
          vFacade.y = mod( floor( abs( instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 7.7 ) ), 251.0 );
        #endif`}`
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\n${perVertex ? 'varying vec4 vTfTint;' : ''}\n${FACADE_FRAGMENT_PARS}`
    )
    .replace('#include <map_fragment>', FACADE_MAP_FRAGMENT)
    .replace(
      '#include <roughnessmap_fragment>',
      `float roughnessFactor = mix( tfD.b, tfD.b * 0.55, uUfWetness * ( 1.0 - tfGlass ) );
       roughnessFactor = mix( roughnessFactor, 0.85, tfSnow );`
    )
    .replace(
      '#include <metalnessmap_fragment>',
      `float metalnessFactor = max( tfGlass * mix( 0.05, 0.62, uUfGlassReflectivity ) * ( tfRetail > 0.5 ? 0.35 : 1.0 ), ${perVertex ? 'step( 19.5, tfLayer ) * step( tfLayer, 20.5 ) * 0.55' : 'metalness * tfTint'} );`
    )
    .replace(
      '#include <normal_fragment_maps>',
      `vec2 tfNt = ( tfD.rg * 2.0 - 1.0 ) * ( 0.35 + 1.1 * uUfFacadeRelief ) * ( 1.0 - tfReveal );
       // No pane is hung perfectly flat; the tiny per-window tilt is what breaks up reflections.
       tfNt = mix( tfNt, ( tfRoom.xy - 0.5 ) * 0.022, tfGlass );
       vec3 tfWn = normalize( tfT * tfNt.x + tfB * tfNt.y + tfN );
       if ( tfReveal > 0.5 ) tfWn = normalize( tfN * 0.3 - tfT * sign( tfVt.x ) * 0.7 );
       normal = normalize( mat3( viewMatrix ) * tfWn );`
    )
    .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += tfGlow * tfGlass;
      ${perVertex ? `if ( vFacade.z > 0.5 ) {
        // Lit signage: one character per UV unit, drawn from strokes on a coloured light box.
        // The highest values are beacons.
        vec2 cell = ( fract( vFacadeUv ) - vec2( 0.2, 0.16 ) ) / vec2( 0.6, 0.68 );
        vec2 stroke = fwidth( vFacadeUv ) / vec2( 0.6, 0.68 );
        float blur = max( stroke.x, stroke.y );
        vec4 pickA = tfHash4( floor( vFacadeUv ) + vFacade.y );
        vec4 pickB = tfHash4( floor( vFacadeUv ) * 1.7 + vFacade.y + 31.0 );
        vec2 inside = smoothstep( vec2( -0.02 ) - blur, vec2( -0.02 ) + blur, cell ) * smoothstep( vec2( -0.02 ) - blur, vec2( -0.02 ) + blur, 1.0 - cell );
        vec3 rows = 1.0 - smoothstep( vec3( 0.075 - blur ), vec3( 0.075 + blur ), abs( cell.yyy - vec3( 0.07, 0.5, 0.93 ) ) );
        vec3 cols = 1.0 - smoothstep( vec3( 0.1 - blur ), vec3( 0.1 + blur ), abs( cell.xxx - vec3( 0.09, 0.5, 0.91 ) ) );
        rows *= vec3( step( 0.45, pickA.x ), step( 0.35, pickA.y ), step( 0.3, pickA.z ) );
        cols *= vec3( step( 0.12, pickA.w ), step( 0.78, pickB.x ), step( cell.y, 0.5 ) * step( 0.3, pickB.y ) + step( 0.5, cell.y ) * step( 0.3, pickB.z ) );
        float glyph = min( 1.0, max( max( max( rows.x, rows.y ), rows.z ), max( max( cols.x, cols.y ), cols.z ) ) ) * inside.x * inside.y;
        // Too small to read from here: settle on the average instead of sparkling.
        glyph = mix( glyph, 0.3, smoothstep( 0.35, 0.9, blur ) );
        vec3 lit = mix( vTfTint.rgb * vTfTint.rgb * 0.5, mix( vTfTint.rgb, vec3( 1.0 ), 0.72 ), glyph );
        float flicker = 0.94 + 0.06 * sin( uUfTime * 9.0 + vFacade.y );
        float power = vFacade.z / 100.0 * mix( 0.55, 1.9, uUfNightFactor ) * flicker;
        totalEmissiveRadiance += ( vFacade.z > 180.0 ? vTfTint.rgb * 3.0 : lit ) * power;
      }` : ''}`)
    .replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
       material.diffuseContribution = mix( material.diffuseContribution, tfPane, tfGlass );`
    )
    .replace(
      '#include <aomap_fragment>',
      `float tfAo = tfD.a * tfVertexAo;
       reflectedLight.indirectDiffuse *= tfAo;
       reflectedLight.directDiffuse *= mix( 1.0, tfAo, 0.45 );
       reflectedLight.indirectSpecular *= mix( tfAo, tfVertexAo, tfGlass );`
    );
}

/** Shared material for batched city geometry carrying per-vertex `aFacade` and `aTint`. */
export function createCityFacadeMaterial(uniforms: UrbanShaderUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  material.name = 'CityFacade';
  material.defines = { ...material.defines, TF_FACADE_MESH: '', TF_CURVE: '' };
  material.userData.tfSurface = true;
  material.userData.shared = true;
  material.customProgramCacheKey = () => 'tf-city-facade';
  material.onBeforeCompile = (shader) => injectFacade(shader, uniforms, true, 0, 0);
  return material;
}

/** Picks the library layer that best matches how a landmark material was described. */
function layerForStyle(material: THREE.MeshStandardMaterial, style: number): FacadeLayer {
  if (material.metalness > 0.5 || material.roughness < 0.32) return style > 0.8 ? FACADE.FIN : FACADE.CURTAIN;
  const { r, g, b } = material.color;
  if (r > b * 1.9 && r > g * 1.35) return FACADE.BRICK_SINGLE;
  if (style < 0.16) return FACADE.LIMESTONE;
  if (style < 0.3) return FACADE.DECO;
  if (style < 0.6) return FACADE.CONCRETE_GRID;
  return FACADE.LIMESTONE;
}

/** Facade shading for individually modelled landmarks. Pair with {@link fitFacadeUVs}. */
export function applyUrbanFidelityShader(
  material: THREE.MeshStandardMaterial,
  uniforms: UrbanShaderUniforms,
  options: { isPhotogrammetryTile: boolean; architecturalStyle?: number; facadeWindows?: boolean; layer?: FacadeLayer }
): THREE.MeshStandardMaterial {
  if (material.userData.tfSurface || options.isPhotogrammetryTile) return material;
  if (options.facadeWindows === false) return applyWeatherSurfaceShader(material, uniforms, { puddleBias: 0.2 });
  const layer = options.layer ?? layerForStyle(material, options.architecturalStyle ?? 0);
  material.userData.tfSurface = true;
  material.userData.tfFacadeLayer = layer;
  material.map = null;
  material.normalMap = null;
  material.defines = { ...material.defines, TF_CURVE: '' };
  const seed = Math.floor((material.color.r * 97 + material.color.g * 57 + material.color.b * 31) * 1.7) % 251;
  material.userData.tfVariant = `${layer}/${seed}`;
  material.customProgramCacheKey = () => 'tf-facade';
  material.onBeforeCompile = (shader) => injectFacade(shader, uniforms, false, layer, seed);
  material.needsUpdate = true;
  return material;
}

const _size = new THREE.Vector3();
const _scale = new THREE.Vector3();

/**
 * Re-maps the UVs of landmark meshes so each face holds a whole number of window bays and
 * storeys at real-world size. Works on boxes, prisms, cylinders and cones.
 */
export function fitFacadeUVs(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (material?.userData.tfFacadeLayer === undefined || mesh.geometry.userData.tfFitted) return;
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    if (!normal) return;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    box.getSize(_size);
    mesh.getWorldScale(_scale);
    const storeys = Math.max(1, Math.round((_size.y * _scale.y) / 3.6));
    const params = (geometry as THREE.CylinderGeometry).parameters as { radiusTop?: number; radiusBottom?: number; radialSegments?: number } | undefined;
    const oldUv = geometry.attributes.uv;
    const uv = new Float32Array(position.count * 2);
    const radial = params?.radiusBottom !== undefined && oldUv && (params.radialSegments ?? 0) > 4;
    const around = radial
      ? Math.max(3, Math.round((Math.PI * 2 * Math.max(params!.radiusTop ?? 0, params!.radiusBottom ?? 0) * _scale.x) / 3.2))
      : 0;
    for (let i = 0; i < position.count; i++) {
      const nx = Math.abs(normal.getX(i));
      const ny = Math.abs(normal.getY(i));
      const nz = Math.abs(normal.getZ(i));
      if (ny > 0.8) {
        uv[i * 2] = (position.getX(i) * _scale.x) / 4;
        uv[i * 2 + 1] = (position.getZ(i) * _scale.z) / 4;
      } else {
        const v = _size.y > 0 ? (position.getY(i) - box.min.y) / _size.y : 0;
        uv[i * 2 + 1] = v * storeys;
        if (radial) uv[i * 2] = oldUv.getX(i) * around;
        else {
          const alongZ = nx > nz;
          const span = alongZ ? _size.z : _size.x;
          const t = alongZ ? position.getZ(i) - box.min.z : position.getX(i) - box.min.x;
          uv[i * 2] = span > 0 ? (t / span) * Math.max(1, Math.round((span * (alongZ ? _scale.z : _scale.x)) / 3.2)) : 0;
        }
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.userData.tfFitted = true;
  });
}

/** The material's own map covers level ground; `rock` shows on slopes, and `soil` (if given) wherever no grass is painted. */
export interface GroundLayers { rock: THREE.Texture; rockRelief: THREE.Texture; soil?: THREE.Texture; soilRelief?: THREE.Texture }

/** Painted greens are purer than living ones: grass is yellower, greyer and lighter. Shared by the ground and the blades on it. */
export const MEADOW_GLSL = /* glsl */ `
vec3 tfMeadow( vec3 c ) {
  float green = smoothstep( 0.02, 0.16, ( c.g - max( c.r, c.b ) ) / max( c.g, 0.02 ) );
  return mix( c * 0.62, mix( c, c.g * vec3( 0.74, 0.86, 0.32 ), 0.72 ) * 0.95, green );
}`;

const GROUND_GLSL = /* glsl */ `${MEADOW_GLSL}
uniform sampler2D tfRock, tfRockRelief;
#ifdef TF_SOIL
uniform sampler2D tfSoil, tfSoilRelief;
float tfGreen( vec3 c ) { return smoothstep( 0.02, 0.16, ( c.g - max( c.r, c.b ) ) / max( c.g, 0.02 ) ); }
#else
float tfGreen( vec3 c ) { return 1.0; }
#endif
vec3 tfGroundMix;
float tfSand = 0.0;
uniform mat3 mapTransform;
/** Beds of a red-rock wall by height, in linear colour. */
vec3 tfBeds( float y ) {
  vec3 c = mix( vec3( 0.085, 0.062, 0.055 ), vec3( 0.21, 0.155, 0.09 ), smoothstep( 36.0, 42.0, y ) );
  c = mix( c, vec3( 0.36, 0.125, 0.065 ), smoothstep( 50.0, 55.0, y ) );
  c = mix( c, vec3( 0.29, 0.098, 0.056 ), smoothstep( 93.0, 98.0, y ) );
  c = mix( c, vec3( 0.46, 0.21, 0.115 ), smoothstep( 109.0, 111.0, y ) * smoothstep( 126.0, 123.0, y ) );
  c = mix( c, vec3( 0.23, 0.066, 0.038 ), smoothstep( 136.0, 142.0, y ) );
  c = mix( c, vec3( 0.58, 0.44, 0.29 ), smoothstep( 166.0, 171.0, y ) );
  return mix( c, vec3( 0.40, 0.31, 0.21 ), smoothstep( 192.0, 198.0, y ) );
}`;

/**
 * Terrain, roads, paving and general props: weathering, wetness, puddles with planar
 * reflections, snow cover and de-tiled ground textures.
 */
export function applyWeatherSurfaceShader(
  material: THREE.MeshStandardMaterial,
  uniforms: UrbanShaderUniforms,
  options?: { puddleBias?: number; allowSnow?: boolean; isRoad?: boolean; terrain?: boolean; ground?: GroundLayers }
): THREE.MeshStandardMaterial {
  if (material.userData.tfSurface) return material;
  material.userData.tfSurface = true;
  const puddle = options?.puddleBias ?? 0.55;
  const snow = options?.allowSnow !== false;
  const road = Boolean(options?.isRoad);
  const terrain = options?.terrain ?? material.vertexColors;
  const ground = options?.ground;
  const key = `tf-surface-${snow}-${road}-${terrain}-${ground ? (ground.soil ? 2 : 1) : 0}`;
  material.defines = { ...material.defines, TF_CURVE: '' };
  if (ground) material.defines.TF_RELIEF_MASK = 'tfGreen( vColor.rgb ) * smoothstep( 0.80, 0.92, normalize( vTfNormal ).y )';
  material.userData.tfVariant = puddle;
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { TF_PUDDLE: { value: puddle } });
    if (ground) Object.assign(shader.uniforms, { tfRock: { value: ground.rock }, tfRockRelief: { value: ground.rockRelief }, tfSoil: { value: ground.soil }, tfSoilRelief: { value: ground.soilRelief } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTfPos;\nvarying vec3 vTfNormal;\nvarying vec2 vRoadUv;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${WORLD_VARYINGS_VERTEX}\nvRoadUv = uv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float TF_PUDDLE;
        ${road ? '#define TF_ROAD' : ''}
        ${terrain ? '#define TF_TERRAIN' : ''}
        ${snow ? '#define TF_SNOW' : ''}
        uniform sampler2D tfNoise;
        uniform sampler2D tfReflMap;
        uniform mat4 tfReflMatrix;
        uniform vec2 tfReflPlane;
        uniform float uUfNightFactor, uUfWetness, uUfRainIntensity, uUfSnowCover, uUfTime;
        varying vec3 vTfPos;
        varying vec3 vTfNormal;
        varying vec2 vRoadUv;
        ${ground ? `#define TF_GROUND${ground.soil ? '\n#define TF_SOIL' : ''}\n${GROUND_GLSL}` : ''}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 tfN = normalize( vTfNormal );
        float tfDist = length( vTfPos - cameraPosition );
        float tfFlat = smoothstep( 0.90, 0.985, tfN.y );
        vec4 tfLow = texture2D( tfNoise, vTfPos.xz * 0.0031 );
        vec4 tfMid = texture2D( tfNoise, vTfPos.zx * 0.037 + 0.31 );
        #if defined( TF_GROUND )
          // Ragged borders: each layer creeps into the next along its own noise.
          float tfSteep = smoothstep( 0.90, 0.78, tfN.y + ( tfMid.g - 0.5 ) * 0.16 + ( tfLow.r - 0.5 ) * 0.10 );
          float tfGrown = smoothstep( 0.30, 0.62, tfGreen( vColor.rgb ) + ( tfMid.r - 0.5 ) * 0.5 );
          tfGroundMix = vec3( tfGrown * ( 1.0 - tfSteep ), tfSteep, ( 1.0 - tfGrown ) * ( 1.0 - tfSteep ) );
          float tfFar = smoothstep( 25.0, 160.0, tfDist );
          mat2 tfTurn = mat2( 0.79, 0.61, -0.61, 0.79 ) * 0.137;
          // On a wall the texture is laid against the wall, not dropped from above.
          vec2 tfRockUv = vMapUv * 0.42;
          vec2 tfWallUv = ( abs( tfN.x ) > abs( tfN.z ) ? vec2( -sign( tfN.x ) * vTfPos.y, vTfPos.z ) : vec2( vTfPos.x, -sign( tfN.z ) * vTfPos.y ) ) * mapTransform[ 0 ][ 0 ] * 0.01;
          float tfUpright = step( tfN.y, 0.76 );
          vec2 tfRockDx = dFdx( vTfPos.xz ) * mapTransform[ 0 ][ 0 ] * 0.01 * ( 1.0 + tfUpright ), tfRockDy = dFdy( vTfPos.xz ) * mapTransform[ 0 ][ 0 ] * 0.01 * ( 1.0 + tfUpright );
          tfRockUv = mix( tfRockUv, tfWallUv, tfUpright );
          // Every texture is divided by its own average, so the painted ground colour stays in charge.
          vec3 tfLayer = tfGroundMix.x * mix( sampledDiffuseColor.rgb, texture2D( map, tfTurn * vMapUv + 0.37 ).rgb, 0.12 + 0.6 * tfFar ) / textureLod( map, vMapUv, 9.0 ).rgb;
          tfLayer += tfGroundMix.y * mix( textureGrad( tfRock, tfRockUv, tfRockDx, tfRockDy ).rgb, textureGrad( tfRock, tfTurn * tfRockUv + 0.37, tfTurn * tfRockDx, tfTurn * tfRockDy ).rgb, 0.3 + 0.5 * tfFar ) / textureLod( tfRock, tfRockUv, 9.0 ).rgb;
          #ifdef TF_SOIL
            tfLayer += tfGroundMix.z * mix( texture2D( tfSoil, vMapUv ).rgb, texture2D( tfSoil, tfTurn * vMapUv + 0.37 ).rgb, 0.08 + 0.7 * tfFar ) / textureLod( tfSoil, vMapUv, 9.0 ).rgb;
            // Pale, warm ground is sand: few stones, and ripples the wind has laid across it.
            tfSand = smoothstep( 0.50, 0.66, vColor.r ) * smoothstep( 0.12, 0.3, ( vColor.r - vColor.b ) / max( vColor.r, 0.02 ) ) * tfGroundMix.z;
            tfLayer = mix( tfLayer, vec3( 1.0 ) * ( 0.94 + 0.12 * tfMid.b ), tfSand * 0.8 );
          #endif
          // Meadows are never one green: straw where it is dry, deeper where water lies.
          vec3 tfRaw = max( vColor.rgb, 0.004 ), tfPaint = tfMeadow( tfRaw );
          tfPaint = mix( tfPaint, tfPaint.g * vec3( 1.12, 0.92, 0.42 ), tfGroundMix.x * smoothstep( 0.5, 0.78, tfMid.b * 0.6 + tfLow.b * 0.5 ) * 0.6 );
          diffuseColor.rgb = diffuse * mix( vec3( 0.29 ), tfPaint / tfRaw * 0.68, tfGroundMix.x ) * tfLayer; // the painted colour itself is multiplied in further down
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * 0.5 * tfLayer, tfSand );
        #elif defined( USE_MAP ) && defined( TF_TERRAIN )
          // Second, rotated read at an unrelated scale removes the visible texture grid.
          vec3 tfAlt = texture2D( map, mat2( 0.79, 0.61, -0.61, 0.79 ) * vMapUv * 0.231 + 0.37 ).rgb;
          diffuseColor.rgb = diffuse * mix( sampledDiffuseColor.rgb, tfAlt, 0.35 + 0.45 * tfMid.g );
        #endif
        diffuseColor.rgb *= 0.84 + 0.20 * tfLow.r + 0.12 * tfMid.r;
        float tfBare = 0.0;
        vec3 tfBedTone = vec3( 0.0 );
        #ifdef TF_TERRAIN
          float tfCliff = 1.0 - smoothstep( 0.55, 0.82, tfN.y );
          float tfStrata = texture2D( tfNoise, vec2( tfLow.b * 0.4, vTfPos.y * 0.021 ) ).b;
          #ifdef TF_GROUND
            tfBare = smoothstep( 0.28, 0.42, ( vColor.r - vColor.g ) / max( vColor.r, 0.02 ) ) * smoothstep( 0.965, 0.80, tfN.y );
            if ( tfBare > 0.0 ) {
              float bed = vTfPos.y + ( tfLow.r - 0.5 ) * 9.0 + ( tfMid.g - 0.5 ) * 0.7;
              float fine = texture2D( tfNoise, vec2( 0.17, bed * 0.031 ) ).r * 0.5 + texture2D( tfNoise, vec2( 0.63, bed * 0.117 ) ).g * 0.5;
              fine = smoothstep( 0.28, 0.72, fine );
              // Seams of shadow under the harder beds, and dark streaks where rain runs down.
              float streak = texture2D( tfNoise, vec2( ( vTfPos.x + vTfPos.z ) * 0.0113, vTfPos.y * 0.0007 ) ).b;
              tfBedTone = tfBeds( bed ) * ( 0.58 + 0.72 * fine ) * mix( 1.0, 0.8 + 0.34 * streak, tfCliff ) * diffuseColor.rgb / ( diffuse * 0.29 );
            }
          #endif
          diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.21, 0.19, 0.16 ), vec3( 0.42, 0.37, 0.30 ), tfStrata ), tfCliff * 0.7 * ( 1.0 - tfBare ) );
        #endif
        float tfWet = uUfWetness * mix( 0.35, 1.0, tfFlat ) * smoothstep( 420.0, 200.0, tfDist );
        float tfPool = 0.0;
        #ifdef TF_ROAD
          float tfLane = 1.0 - smoothstep( 160.0, 380.0, tfDist );
          if ( tfLane > 0.01 && vRoadUv.x > 0.02 && vRoadUv.x < 0.98 ) {
            float aa = fwidth( vRoadUv.x ) + 0.002;
            float centre = ( 1.0 - smoothstep( 0.006, 0.006 + aa, abs( vRoadUv.x - 0.5 ) ) ) * step( 0.42, fract( vRoadUv.y * 3.0 ) );
            float edge = 1.0 - smoothstep( 0.006, 0.006 + aa, abs( abs( vRoadUv.x - 0.5 ) - 0.455 ) );
            float worn = 0.55 + 0.45 * tfMid.b;
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78, 0.76, 0.70 ), max( centre, edge ) * worn * tfLane );
          }
          // Tyre-polished wheel paths.
          diffuseColor.rgb *= 1.0 - 0.14 * smoothstep( 0.10, 0.0, abs( abs( abs( vRoadUv.x - 0.5 ) - 0.23 ) - 0.07 ) );
        #endif
        if ( tfWet > 0.02 ) {
          float bias = 0.86 - TF_PUDDLE * 0.42 - uUfWetness * 0.20;
          #ifdef TF_TERRAIN
            tfFlat *= smoothstep( 0.990, 0.9985, tfN.y ); // water runs off slopes and soaks into soil
            bias += 0.10;
          #endif
          tfPool = tfFlat * smoothstep( bias, bias + 0.13, tfMid.a * 0.7 + tfLow.g * 0.3 ) * smoothstep( 0.10, 0.45, uUfWetness ) * smoothstep( 0.18, 0.40, TF_PUDDLE );
          diffuseColor.rgb *= mix( 1.0, 0.55, tfWet );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.35, tfPool );
        }
        float tfSnow = 0.0;
        #ifdef TF_SNOW
          tfSnow = smoothstep( 0.62, 0.9, tfN.y ) * smoothstep( 0.24, 0.62, tfMid.r + uUfSnowCover * 0.62 - 0.15 ) * uUfSnowCover;
          #ifdef TF_TERRAIN
            tfSnow = max( tfSnow, smoothstep( 146.0, 162.0, vTfPos.y + ( tfMid.r - 0.5 ) * 30.0 + ( tfLow.g - 0.5 ) * 44.0 ) * smoothstep( 0.55, 0.88, tfN.y ) );
          #endif
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.88, 0.92, 0.97 ), tfSnow * 0.92 );
        #endif`
      )
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix( diffuseColor.rgb, tfBedTone, tfBare );')
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        #if defined( TF_GROUND ) && defined( TF_SURFACE )
          tfSurface = tfSurface * tfGroundMix.x + textureGrad( tfRockRelief, tfRockUv, tfRockDx, tfRockDy ) * tfGroundMix.y;
          #ifdef TF_SOIL
            tfSurface += texture2D( tfSoilRelief, vMapUv ) * tfGroundMix.z;
          #endif
        #endif
        roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.42, tfWet * ( 1.0 - tfSnow ) );
        roughnessFactor = mix( roughnessFactor, 0.05, tfPool * ( 1.0 - tfSnow ) );`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        #ifdef TF_GROUND
          float tfWind = tfSand * smoothstep( 70.0, 12.0, tfDist ) * smoothstep( 0.86, 0.97, tfN.y );
          if ( tfWind > 0.01 ) {
            vec2 along = vec2( 0.86, 0.51 );
            float phase = dot( vTfPos.xz, along ) * 26.0 + ( texture2D( tfNoise, vTfPos.xz * 0.011 ).r * 40.0 + texture2D( tfNoise, vTfPos.zx * 0.05 ).g * 9.0 );
            // Steep on the lee side, gentle to the wind.
            float slope = cos( phase ) + 0.4 * cos( phase * 2.0 + 0.8 );
            normal = normalize( normal - mat3( viewMatrix ) * vec3( along.x, 0.0, along.y ) * slope * 0.24 * tfWind * smoothstep( 0.35, 0.7, tfMid.r * 0.6 + texture2D( tfNoise, vTfPos.zx * 0.017 ).b * 0.6 ) );
          }
        #endif
        vec2 tfRipple = vec2( 0.0 );
        if ( tfPool > 0.02 ) {
          vec3 up = mat3( viewMatrix )[ 1 ];
          if ( uUfRainIntensity > 0.05 && tfDist < 45.0 ) {
            vec2 cell = vTfPos.xz * 2.4, id = floor( cell ), f = fract( cell ) - 0.5;
            float phase = fract( uUfTime * 1.3 + texture2D( tfNoise, ( id + 0.5 ) / 256.0 ).r * 9.0 );
            float d = length( f );
            tfRipple = f / max( d, 0.01 ) * sin( ( d - phase * 0.45 ) * 34.0 ) * smoothstep( 0.09, 0.0, abs( d - phase * 0.45 ) ) * ( 1.0 - phase ) * uUfRainIntensity * 0.12;
          }
          normal = normalize( mix( normal, up + mat3( viewMatrix ) * vec3( tfRipple.x, 0.0, tfRipple.y ), tfPool ) );
        }`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        if ( tfReflPlane.y > 0.01 && tfWet > 0.03 && abs( vTfPos.y - tfReflPlane.x ) < 0.9 ) {
          vec4 rp = tfReflMatrix * vec4( vTfPos, 1.0 );
          vec2 ruv = rp.xy / rp.w + tfRipple * 0.5 + ( tfMid.rg - 0.5 ) * 0.02 * ( 1.0 - tfPool );
          float grazing = 1.0 - clamp( ( cameraPosition.y - vTfPos.y ) / max( tfDist, 0.1 ), 0.0, 1.0 );
          float fres = 0.03 + 0.97 * pow( grazing, 4.0 );
          float amount = clamp( tfReflPlane.y * fres * ( tfPool + 0.55 * tfWet * ( 1.0 - tfPool ) ) * ( 1.0 - tfSnow ), 0.0, 0.92 );
          vec3 mirrored = texture2D( tfReflMap, clamp( ruv, 0.002, 0.998 ), ( 1.0 - tfPool ) * 3.5 ).rgb;
          reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, mirrored, amount );
          reflectedLight.indirectDiffuse *= 1.0 - amount;
          reflectedLight.directDiffuse *= 1.0 - amount;
        }`
      );
  };
  material.needsUpdate = true;
  return material;
}


import * as THREE from 'three';
import type { ShaderEnhancementConfig } from '../types';

export interface UrbanShaderUniforms {
  uUfEnabled: { value: number };
  uUfSplitMode: { value: number };
  uUfSplitPos: { value: number };
  uUfResolution: { value: THREE.Vector2 };
  uUfParallaxDepth: { value: number };
  uUfFacadeRelief: { value: number };
  uUfGlassReflectivity: { value: number };
  uUfMicroDetail: { value: number };
  uUfWindowGlow: { value: number };
  uUfSharpen: { value: number };
  uUfNightFactor: { value: number };
  uUfSunDir: { value: THREE.Vector3 };
  uUfSkyHorizon: { value: THREE.Color };
  uUfSkyZenith: { value: THREE.Color };
  uUfTime: { value: number };
  // Procedural Weather Surface Reflections & Atmospheric Scattering Uniforms
  uUfWetness: { value: number };
  uUfRainIntensity: { value: number };
  uUfSnowCover: { value: number };
  uUfScatterStrength: { value: number };
  uUfFogColor: { value: THREE.Color };
  uUfFogDensity: { value: number };
  uUfSpaceFactor: { value: number };
  uUfFacadeWindows: { value: number };
}

export function createUrbanShaderUniforms(
  config: ShaderEnhancementConfig
): UrbanShaderUniforms {
  return {
    uUfEnabled: { value: config.enabled ? 1.0 : 0.0 },
    uUfSplitMode: { value: config.splitCompare ? 1.0 : 0.0 },
    uUfSplitPos: { value: config.splitPosition },
    uUfResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
    uUfParallaxDepth: { value: config.parallaxDepth },
    uUfFacadeRelief: { value: config.facadeRelief },
    uUfGlassReflectivity: { value: config.glassReflectivity },
    uUfMicroDetail: { value: config.microDetailBlend },
    uUfWindowGlow: { value: config.windowGlow },
    uUfSharpen: { value: config.sharpenPhotogrammetry },
    uUfNightFactor: { value: 0.15 },
    uUfSunDir: { value: new THREE.Vector3(0.6, 0.35, 0.7).normalize() },
    uUfSkyHorizon: { value: new THREE.Color('#f6b97a') },
    uUfSkyZenith: { value: new THREE.Color('#1d4b8f') },
    uUfTime: { value: 0 },
    uUfWetness: { value: 0.08 },
    uUfRainIntensity: { value: 0.0 },
    uUfSnowCover: { value: 0.0 },
    uUfScatterStrength: { value: 0.78 },
    uUfFogColor: { value: new THREE.Color('#c89c7e') },
    uUfFogDensity: { value: 0.00038 },
    uUfSpaceFactor: { value: 0.0 },
    uUfFacadeWindows: { value: 1.0 },
  };
}

export function syncUrbanShaderUniforms(
  uniforms: UrbanShaderUniforms,
  config: ShaderEnhancementConfig
): void {
  uniforms.uUfEnabled.value = config.enabled ? 1.0 : 0.0;
  uniforms.uUfSplitMode.value = config.splitCompare ? 1.0 : 0.0;
  uniforms.uUfSplitPos.value = config.splitPosition;
  uniforms.uUfParallaxDepth.value = config.parallaxDepth;
  uniforms.uUfFacadeRelief.value = config.facadeRelief;
  uniforms.uUfGlassReflectivity.value = config.glassReflectivity;
  uniforms.uUfMicroDetail.value = config.microDetailBlend;
  uniforms.uUfWindowGlow.value = config.windowGlow;
  uniforms.uUfSharpen.value = config.sharpenPhotogrammetry;
}

const SHARED_WEATHER_SCATTER_GLSL = /* glsl */ `
uniform float uUfNightFactor;
uniform vec3 uUfSunDir;
uniform vec3 uUfSkyHorizon;
uniform vec3 uUfSkyZenith;
uniform float uUfTime;
uniform float uUfWetness;
uniform float uUfRainIntensity;
uniform float uUfSnowCover;
uniform float uUfScatterStrength;
uniform vec3 uUfFogColor;
uniform float uUfFogDensity;
uniform float uUfSpaceFactor;

varying vec3 vUfWorldPos;
varying vec3 vUfWorldNormal;

float ufHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 ufHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float ufNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = ufHash21(i);
  float b = ufHash21(i + vec2(1.0, 0.0));
  float c = ufHash21(i + vec2(0.0, 1.0));
  float d = ufHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Fast 2-octave FBM tuned for high-FPS Quest 3 VR & busy city skylines
float ufFbm2(vec2 p) {
  float v = 0.64 * ufNoise(p);
  p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.07;
  v += 0.36 * ufNoise(p);
  return v;
}

// Single fast tiled raindrop ripple layer (returns xy analytic normal gradient, z wave height)
vec3 ufRainRipplesFast(vec2 worldXZ, float t) {
  vec2 uv = worldXZ * 2.55;
  vec2 cell = floor(uv);
  vec2 local = fract(uv) - 0.5;
  vec2 rnd = ufHash22(cell);
  vec2 center = (rnd - 0.5) * 0.44;
  float phase = fract(t * (1.15 + rnd.x * 0.55) + rnd.y * 7.31);
  vec2 dVec = local - center;
  float dist = length(dVec);
  float radius = phase * 0.40;
  float ringBand = 1.0 - smoothstep(0.0, 0.085, abs(dist - radius));
  float wave = sin((dist - radius) * 32.0) * ringBand * (1.0 - phase) * (1.0 - phase);
  vec2 grad = (dist > 0.001) ? (dVec / dist) * wave : vec2(0.0);
  return vec3(grad, wave);
}

// Physically inspired Rayleigh + Mie flight-view aerial perspective scattering
vec3 ufApplyAtmosphericScattering(vec3 baseCol, vec3 worldPos, vec3 camPos) {
  float spaceFade = clamp(1.0 - uUfSpaceFactor, 0.0, 1.0);
  if (spaceFade < 0.01) return baseCol;

  vec3 toFrag = worldPos - camPos;
  float dist = length(toFrag);
  if (dist < 18.0) return baseCol;
  vec3 viewDir = toFrag / dist;

  float avgH = max(0.0, 0.5 * (worldPos.y + camPos.y));
  float heightFalloff = exp(-avgH * 0.00165);
  float opticalDepth = dist * uUfFogDensity * mix(0.65, 1.45, heightFalloff);
  float transmittance = exp(-opticalDepth * mix(0.9, 1.45, uUfScatterStrength));
  float scatterAmt = clamp((1.0 - transmittance) * spaceFade, 0.0, 0.96);

  vec3 sunDir = normalize(uUfSunDir);
  float cosTheta = clamp(dot(viewDir, sunDir), -1.0, 1.0);
  float mieBase = max(0.0, cosTheta * 0.5 + 0.5);
  float mieTerm = pow(mieBase, 7.0) * 0.85 * (1.0 - uUfNightFactor * 0.88);

  float elevBias = clamp(viewDir.y * 0.7 + 0.35, 0.0, 1.0);
  vec3 rayleighCol = mix(uUfFogColor, mix(uUfSkyHorizon, uUfSkyZenith, elevBias * 0.55), 0.46 * uUfScatterStrength);
  vec3 sunWarmth = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.95, 0.86), clamp(sunDir.y * 2.5, 0.0, 1.0));
  vec3 inScatter = rayleighCol + sunWarmth * mieTerm * (0.40 + 0.45 * uUfScatterStrength) * (1.0 - uUfWetness * 0.35);

  return mix(baseCol, inScatter, scatterAmt);
}
`;

const URBAN_SHADER_GLSL_HELPERS = /* glsl */ `
uniform float uUfEnabled;
uniform float uUfSplitMode;
uniform float uUfSplitPos;
uniform vec2 uUfResolution;
uniform float uUfParallaxDepth;
uniform float uUfFacadeRelief;
uniform float uUfGlassReflectivity;
uniform float uUfMicroDetail;
uniform float uUfWindowGlow;
uniform float uUfSharpen;
${SHARED_WEATHER_SCATTER_GLSL}

// Analytical Ray-Box Interior Parallax Occlusion Mapping (ultra-fast single-pass, zero loops)
void ufComputeParallaxInterior(
  vec2 cellUv,
  vec2 cellId,
  vec3 viewTan,
  float depthScale,
  float nightFactor,
  float windowGlow,
  float warmBias,
  out vec3 roomColor,
  out vec3 roomEmissive
) {
  float roomSeed = ufHash21(cellId + vec2(17.3, 9.1));
  float floorSeed = ufHash21(vec2(cellId.y, floor(cellId.x * 0.25)));
  float roomDepth = mix(0.45, 0.95, roomSeed) * max(0.08, depthScale);

  vec3 ro = vec3(cellUv * 2.0 - 1.0, 0.0);
  vec3 rd = normalize(vec3(viewTan.x, viewTan.y, -max(0.20, abs(viewTan.z))));

  vec3 invRd = 1.0 / (rd + sign(rd) * 1e-4 + vec3(1e-5));
  vec3 tSide = (sign(rd) - ro) * invRd;
  float tBack = (-roomDepth - ro.z) * invRd.z;
  float tHit = min(min(tSide.x, tSide.y), tBack);
  vec3 hit = ro + rd * tHit;

  bool isBack = (tBack <= tSide.x && tBack <= tSide.y);
  bool isCeilOrFloor = (!isBack && tSide.y <= tSide.x);
  bool isCeiling = isCeilOrFloor && (rd.y > 0.0);

  vec3 wallTint = mix(vec3(0.62, 0.58, 0.52), vec3(0.42, 0.49, 0.58), floorSeed * (1.0 - warmBias * 0.45));
  vec3 floorTint = vec3(0.24, 0.20, 0.17);
  vec3 ceilTint = vec3(0.78, 0.78, 0.80);

  float depthAO = clamp(1.0 + hit.z / max(roomDepth, 0.16) * 0.55, 0.36, 1.0);
  vec3 baseInterior = wallTint * 0.82;
  if (isBack) {
    float backStripe = 0.78 + 0.20 * step(0.5, fract(hit.x * 2.5 + roomSeed));
    baseInterior = wallTint * backStripe;
  } else if (isCeiling) {
    vec2 lightGrid = abs(fract(hit.xz * 1.4) - 0.5);
    float panel = smoothstep(0.28, 0.18, max(lightGrid.x, lightGrid.y));
    baseInterior = mix(ceilTint * 0.78, vec3(1.15, 1.10, 1.02), panel);
  } else if (isCeilOrFloor) {
    baseInterior = floorTint;
  }

  // Realistic blinds / drapes drawn on ~38% of rooms
  float blindMask = step(0.62, roomSeed) * smoothstep(0.40, 0.54, cellUv.y);
  float blindSlats = 0.74 + 0.26 * sin(cellUv.y * 78.0);
  baseInterior = mix(baseInterior, vec3(0.76, 0.74, 0.70) * blindSlats, blindMask * 0.72);

  float litChance = mix(0.20, 0.76, clamp(nightFactor * 1.18 + 0.10, 0.0, 1.0)) * windowGlow;
  float isLit = step(1.0 - litChance, ufHash21(cellId * 1.37 + vec2(3.1, 7.7)));

  vec3 warmLight = vec3(1.0, 0.76, 0.44);
  vec3 neutralLight = vec3(0.96, 0.94, 0.88);
  vec3 coolLight = vec3(0.70, 0.85, 1.0);
  vec3 lightCol = (roomSeed < 0.52 + warmBias * 0.22) ? warmLight : (roomSeed < 0.84 ? neutralLight : coolLight);

  float ambientShade = mix(0.34, 0.12, nightFactor);
  roomColor = baseInterior * depthAO * ambientShade;
  roomEmissive = baseInterior * lightCol * isLit * mix(0.32, 1.72, nightFactor) * depthAO * (isCeiling ? 1.32 : 0.88);
}
`;

/**
 * Photogrammetry-Grade Urban Fidelity + Weather Shader (Ultra-Optimized for Quest 3 90Hz & Busy Skylines):
 * - 3-tier distance-adaptive Fragment LOD (<160m full photogrammetry, 160-380m mid bays, >380m fast skyline)
 * - 6 real-world architectural material classes deterministically per building block:
 *   (0) Art Deco ribbed limestone, (1) European ashlar stonework, (2) Low-E glass curtain wall,
 *   (3) Historic running-bond brick & sandstone lintels, (4) Contemporary precast concrete & louvers,
 *   (5) Weathered Mediterranean/desert lime stucco
 * - Zero dFdx/dFdy quad-stall bump ops (pure analytic tangent-space relief)
 * - Branch-gated surface paths (facade vs roof vs plaza vs foliage)
 * - Wet-surface porosity darkening, puddles, near-camera raindrop ripples, snow & Rayleigh/Mie scattering
 */
export function applyUrbanFidelityShader(
  material: THREE.MeshStandardMaterial,
  uniforms: UrbanShaderUniforms,
  options?: { isPhotogrammetryTile?: boolean; architecturalStyle?: number; facadeWindows?: boolean }
): THREE.MeshStandardMaterial {
  if (material.userData.__ufEnhanced) {
    return material;
  }

  const isTile = options?.isPhotogrammetryTile ? 1.0 : 0.0;
  const styleBias = options?.architecturalStyle ?? 0.0;
  const facadeWindows = options?.facadeWindows === false ? 0.0 : 1.0;

  material.userData.__ufEnhanced = true;
  material.customProgramCacheKey = () =>
    `terraflight-urban-photogrammetry-v7-${isTile}-${facadeWindows}`;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uUfIsTile = { value: isTile };
    shader.uniforms.uUfStyleBias = { value: styleBias };
    shader.uniforms.uUfFacadeWindows = { value: facadeWindows };

    // --- Vertex Shader Injection ---
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vUfWorldPos;
      varying vec3 vUfWorldNormal;
      varying vec3 vUfBuildingOrigin;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 ufWorldPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        ufWorldPosition = instanceMatrix * ufWorldPosition;
      #endif
      ufWorldPosition = modelMatrix * ufWorldPosition;
      vUfWorldPos = ufWorldPosition.xyz;
      vec4 ufBuildingOrigin = vec4(0.0, 0.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        ufBuildingOrigin = instanceMatrix * ufBuildingOrigin;
      #endif
      vUfBuildingOrigin = (modelMatrix * ufBuildingOrigin).xyz;

      // Subtle Planetary Horizon Curvature past 1680m when flying high (zero near-field sag on city ground slabs)
      vec2 ufHorizDelta = ufWorldPosition.xz - cameraPosition.xz;
      float ufHorizDist = length(ufHorizDelta);
      if (ufHorizDist > 1680.0 && cameraPosition.y > 240.0) {
        float ufCurveDist = ufHorizDist - 1680.0;
        float ufAltScale = smoothstep(240.0, 2800.0, cameraPosition.y);
        ufWorldPosition.y -= (ufCurveDist * ufCurveDist) * 0.0000048 * ufAltScale;
        gl_Position = projectionMatrix * viewMatrix * ufWorldPosition;
      }

      vec3 ufObjNormal = objectNormal;
      #ifdef USE_INSTANCING
        ufObjNormal = mat3( instanceMatrix ) * ufObjNormal;
      #endif
      vUfWorldNormal = normalize( mat3( modelMatrix ) * ufObjNormal );`
    );

    // --- Fragment Shader Injection ---
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uUfIsTile;
      uniform float uUfStyleBias;
      varying vec3 vUfBuildingOrigin;
      uniform float uUfFacadeWindows;
      ${URBAN_SHADER_GLSL_HELPERS}`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float ufGlassMask = 0.0;
      float ufRoughMod = 0.78;
      float ufMetalMod = 0.04;
      vec3 ufEmissiveAdd = vec3(0.0);
      float ufSplitLine = 0.0;
      float ufPuddleMask = 0.0;
      float ufWetSurfaceMask = 0.0;
      vec3 ufAnalyticNudge = vec3(0.0);

      float ufApplyMask = uUfEnabled;
      if (uUfSplitMode > 0.5) {
        float ufScreenX = gl_FragCoord.x / max(uUfResolution.x, 1.0);
        ufSplitLine = 1.0 - smoothstep(0.0, 0.0022, abs(ufScreenX - uUfSplitPos));
        ufApplyMask *= step(uUfSplitPos, ufScreenX);
      }

      vec3 ufToCam = cameraPosition - vUfWorldPos;
      float ufCamDist = length(ufToCam);
      vec3 ufViewWorld = ufToCam / max(ufCamDist, 0.001);

      if (ufApplyMask > 0.5) {
        vec3 ufN = normalize(vUfWorldNormal);
        vec3 ufAbsN = abs(ufN);

        // 3-Tier Distance-Adaptive Shader LOD for silky Quest 3 / busy-city FPS!
        float ufNearLod = 1.0 - smoothstep(92.0, 168.0, ufCamDist);
        float ufMidLod  = 1.0 - smoothstep(260.0, 440.0, ufCamDist);
        float ufParallaxLod = 1.0 - smoothstep(42.0, 78.0, ufCamDist);

        float ufFacadeMask = 1.0 - smoothstep(0.32, 0.58, ufAbsN.y);
        float ufUpMask = smoothstep(0.62, 0.86, ufN.y);
        float ufRoofMask = ufUpMask * smoothstep(6.5, 19.0, vUfWorldPos.y);
        float ufStreetMask = ufUpMask * (1.0 - smoothstep(4.0, 12.0, vUfWorldPos.y));

        float ufGreenHue = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 5.0, 0.0, 1.0);
        float ufBlueWater = clamp((diffuseColor.b - diffuseColor.r) * 3.5, 0.0, 1.0) * (1.0 - smoothstep(2.0, 8.0, vUfWorldPos.y));
        float ufUrbanValid = clamp(1.0 - ufGreenHue * 1.4 - ufBlueWater * 1.6, 0.0, 1.0);
        // Use world height above ground (vUfWorldPos.y) instead of subtracting centered mesh origin.y,
        // otherwise centered BoxGeometry skyscrapers (like Chrysler/Empire State) lose windows on their lower 50%!
        ufFacadeMask *= ufUrbanValid * smoothstep(2.0, 4.5, vUfWorldPos.y);

        // Subtle photogrammetry contrast & micro-tone sharpening
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 finalRgb = mix(
          diffuseColor.rgb,
          (diffuseColor.rgb - vec3(lum)) * 1.15 + vec3(pow(max(lum, 0.001), 0.96)),
          uUfSharpen * 0.48
        );

        // Per-building deterministic architectural identity (18m spatial cells for rich variety!)
        vec2 ufBlockId = floor(vUfBuildingOrigin.xz / 18.0);
        float ufBldSeed = ufHash21(ufBlockId + vec2(3.7, 11.3));
        float ufStyleHash = fract(ufBldSeed + uUfStyleBias);
        // 6 distinct real-world photogrammetry material archetypes (0..5)
        float ufArchClass = floor(ufStyleHash * 6.0);
        float isCurtainWall = step(1.5, ufArchClass) * step(ufArchClass, 2.5);
        float isBrick = step(2.5, ufArchClass) * step(ufArchClass, 3.5);
        float isArtDeco = step(ufArchClass, 0.5);
        float isAshlar = step(0.5, ufArchClass) * step(ufArchClass, 1.5);
        float isStucco = step(4.5, ufArchClass);

        // Subtle per-building natural weathering & soot gradient (photogrammetry realism)
        float groundWeather = mix(0.84, 1.0, smoothstep(0.0, 22.0, vUfWorldPos.y));
        float corniceAO = mix(0.88, 1.0, smoothstep(0.0, 0.14, fract(vUfWorldPos.y * 0.075)));

        vec2 ufWallCoord = vec2(0.0);
        float inWindow = 0.0;

        // ==================== BRANCH 1: BUILDING FACADES ====================
        if (ufFacadeMask > 0.02) {
          vec3 ufWallT;
          vec3 ufWallB = vec3(0.0, 1.0, 0.0);
          if (ufAbsN.x > ufAbsN.z) {
            ufWallT = vec3(0.0, 0.0, sign(ufN.x));
            ufWallCoord = vec2(dot(vUfWorldPos - vUfBuildingOrigin, ufWallT), vUfWorldPos.y - vUfBuildingOrigin.y);
          } else {
            ufWallT = vec3(-sign(ufN.z), 0.0, 0.0);
            ufWallCoord = vec2(dot(vUfWorldPos - vUfBuildingOrigin, ufWallT), vUfWorldPos.y - vUfBuildingOrigin.y);
          }

          // Far-distance fast skyline path (>520m): clean glowing skyline & glass sheen at 1/10th GPU cost!
          if (ufMidLod < 0.02) {
            float farRow = step(0.32, fract(ufWallCoord.y * 0.26));
            float farCol = step(0.24, fract(ufWallCoord.x * 0.28 + ufBldSeed));
            float farWin = farRow * farCol * uUfFacadeWindows;
            float farLit = step(1.0 - mix(0.14, 0.68, uUfNightFactor) * uUfWindowGlow, ufHash21(floor(ufWallCoord * 0.25)));
            vec3 skyMix = mix(uUfSkyHorizon, uUfSkyZenith, 0.45);
            vec3 farFacade = mix(finalRgb * groundWeather, mix(vec3(0.12, 0.18, 0.26), skyMix, 0.42 * uUfGlassReflectivity), farWin * (0.45 + 0.42 * isCurtainWall));
            finalRgb = mix(finalRgb, farFacade, ufFacadeMask * 0.85);
            ufEmissiveAdd += mix(vec3(1.0, 0.78, 0.48), vec3(0.76, 0.88, 1.0), ufBldSeed) * farWin * farLit * uUfNightFactor * 0.95 * ufFacadeMask;
            ufGlassMask = ufFacadeMask * farWin;
            ufRoughMod = mix(0.84, 0.14, ufGlassMask * uUfGlassReflectivity);
            ufMetalMod = mix(0.05, 0.45 * uUfGlassReflectivity, ufGlassMask);
          } else {
            // Mid + Close Photogrammetry Facade Path
            float bayW = mix(2.6, 4.3, fract(ufStyleHash * 5.3));
            float bayH = mix(3.3, 4.4, fract(ufStyleHash * 3.7));
            vec2 gridCoord = vec2(ufWallCoord.x / bayW, ufWallCoord.y / bayH);
            vec2 cellId = floor(gridCoord) + ufBlockId * 13.0;
            vec2 cellUv = fract(gridCoord);

            // Style-specific window proportions (wide curtain glass vs tall Parisian/brick windows vs recessed stucco)
            vec2 frameBorder = isCurtainWall > 0.5
              ? vec2(0.06, 0.12)
              : isStucco > 0.5
                ? vec2(0.24, 0.22)
                : isBrick > 0.5
                  ? vec2(0.20, 0.19)
                  : vec2(0.16, 0.18);

            vec2 winUv = (cellUv - frameBorder) / max(vec2(0.05), 1.0 - 2.0 * frameBorder);
            // Smooth anti-aliased window borders prevent sub-pixel black/white flickering moiré
            float winEdge = clamp(0.03 + (1.0 - ufNearLod) * 0.08, 0.03, 0.12);
            inWindow = smoothstep(-winEdge, winEdge, winUv.x) * smoothstep(1.0 + winEdge, 1.0 - winEdge, winUv.x)
                     * smoothstep(-winEdge, winEdge, winUv.y) * smoothstep(1.0 + winEdge, 1.0 - winEdge, winUv.y);
            inWindow *= uUfFacadeWindows;
            // Architectural double-pane window muntin bar on historic brick & ashlar buildings
            float muntin = (isBrick + isAshlar) * smoothstep(0.045, 0.015, abs(winUv.x - 0.5)) * inWindow;
            inWindow *= (1.0 - muntin * 0.85);
            // Mechanical louver floors every ~17 stories on tall towers
            float isMechFloor = step(0.94, fract(floor(gridCoord.y) / 17.0));
            inWindow *= (1.0 - isMechFloor);

            // Photogrammetry surface masonry / cladding micro-detail (only full detail at near LOD)
            float fineGrain = ufNearLod > 0.05 ? ufFbm2(ufWallCoord * 0.72) : ufNoise(ufWallCoord * 0.42);
            float mortarLine = 0.0;
            float fluteRidge = 0.0;

            if (isBrick > 0.5 && ufNearLod > 0.05) {
              // Real running-bond heritage brick courses + recessed mortar + sandstone window sills
              float brickRow = floor(ufWallCoord.y * 5.5);
              float brickX = fract(ufWallCoord.x * 2.4 + mod(brickRow, 2.0) * 0.5);
              float brickY = fract(ufWallCoord.y * 5.5);
              mortarLine = max(smoothstep(0.08, 0.0, min(brickX, 1.0 - brickX)), smoothstep(0.12, 0.0, min(brickY, 1.0 - brickY))) * ufNearLod;
              float brickVar = ufHash21(vec2(floor(ufWallCoord.x * 2.4 + mod(brickRow, 2.0) * 0.5), brickRow));
              fineGrain = mix(fineGrain, 0.35 + 0.65 * brickVar, 0.62);
            } else if (isArtDeco > 0.5) {
              // Vertical Art Deco limestone ribs & fluted pilasters
              fluteRidge = sin(cellUv.x * 18.8495) * 0.5 + 0.5;
            } else if (isAshlar > 0.5 && ufNearLod > 0.05) {
              // Cut Parisian/London ashlar limestone block seams + horizontal string courses
              float ashX = smoothstep(0.04, 0.0, min(fract(ufWallCoord.x * 0.65), 1.0 - fract(ufWallCoord.x * 0.65)));
              float ashY = smoothstep(0.05, 0.0, min(fract(ufWallCoord.y * 1.15), 1.0 - fract(ufWallCoord.y * 1.15)));
              mortarLine = max(ashX, ashY) * 0.72 * ufNearLod;
            }

            float spandrelLedge = smoothstep(0.15, 0.05, cellUv.y) * 0.72;
            float lintelBand = smoothstep(0.86, 0.95, cellUv.y) * (isBrick + isAshlar) * 0.55;
            float panelSeam = smoothstep(0.035, 0.0, min(cellUv.x, 1.0 - cellUv.x)) * (1.0 - isStucco);

            // Interior Parallax (only computed in near/mid window pixels!)
            vec3 roomCol = vec3(0.10, 0.14, 0.19);
            vec3 roomEmit = vec3(0.0);
            if (inWindow > 0.5) {
              if (ufParallaxLod > 0.04) {
                vec3 ufViewTan = vec3(
                  dot(ufViewWorld, ufWallT),
                  dot(ufViewWorld, ufWallB),
                  dot(ufViewWorld, ufN)
                );
                ufComputeParallaxInterior(
                  clamp(winUv, 0.001, 0.999),
                  cellId,
                  ufViewTan,
                  uUfParallaxDepth * ufParallaxLod,
                  uUfNightFactor,
                  uUfWindowGlow,
                  isBrick + isStucco,
                  roomCol,
                  roomEmit
                );
              } else {
                // Fast mid-range lit window approximation
                float midSeed = ufHash21(cellId + vec2(5.1, 13.7));
                float midLit = step(1.0 - mix(0.20, 0.72, uUfNightFactor) * uUfWindowGlow, midSeed);
                vec3 midCol = midSeed < 0.6 ? vec3(1.0, 0.78, 0.46) : vec3(0.75, 0.88, 1.0);
                roomCol = vec3(0.12, 0.16, 0.22) * (0.65 + 0.35 * midSeed);
                roomEmit = midCol * midLit * mix(0.28, 1.45, uUfNightFactor);
              }
            }

            // Realistic Fresnel low-E architectural glass sky reflection (fast multiply + safe pow)
            float ufNdotV = clamp(dot(ufN, ufViewWorld), 0.0, 1.0);
            float ufOneMinus = 1.0 - ufNdotV;
            float ufFresnel = ufOneMinus * ufOneMinus * ufOneMinus;
            vec3 ufReflectDir = reflect(-ufViewWorld, ufN);
            float ufSkyGrad = clamp(ufReflectDir.y * 0.5 + 0.5, 0.0, 1.0);
            vec3 ufSkyRefl = mix(uUfSkyHorizon, uUfSkyZenith, pow(max(ufSkyGrad, 1e-4), 0.65));
            float ufSunSpec = pow(max(dot(ufReflectDir, normalize(uUfSunDir)), 1e-4), 32.0);
            ufSkyRefl += vec3(1.0, 0.88, 0.68) * ufSunSpec * (1.0 - uUfNightFactor) * 0.85;

            vec3 glassTint = mix(vec3(0.10, 0.19, 0.28), vec3(0.16, 0.23, 0.24), ufStyleHash);
            vec3 windowComposite = mix(
              roomCol + glassTint * 0.32,
              ufSkyRefl,
              clamp((0.20 + 0.70 * ufFresnel) * uUfGlassReflectivity, 0.0, 0.92)
            );

            // Real-life photographic architectural palette modulation per class
            vec3 archTint = isCurtainWall > 0.5
              ? vec3(0.28, 0.34, 0.41)
              : isBrick > 0.5
                ? mix(vec3(0.60, 0.32, 0.24), vec3(0.76, 0.70, 0.60), lintelBand)
                : isArtDeco > 0.5
                  ? vec3(0.76, 0.72, 0.64) * (0.90 + 0.14 * fluteRidge)
                  : isAshlar > 0.5
                    ? vec3(0.82, 0.79, 0.72)
                    : isStucco > 0.5
                      ? vec3(0.84, 0.76, 0.64)
                      : vec3(0.64, 0.66, 0.68);

            // Natural horizontal rain-wash weathering streak under ledges
            float stainNoise = ufNoise(vec2(ufWallCoord.x * 0.35, ufWallCoord.y * 0.06));
            float weatherMask = mix(0.86, 1.04, stainNoise) * (1.0 - 0.18 * mortarLine) * (1.0 - 0.14 * panelSeam);

            vec3 cladDetail = archTint * (0.82 + 0.30 * fineGrain) * weatherMask;
            // Subtle shadow under sills & cornices
            cladDetail *= (1.0 - 0.18 * spandrelLedge);
            vec3 blendedClad = mix(
              finalRgb * (0.88 + 0.24 * fineGrain) * weatherMask,
              cladDetail * (0.58 + 0.62 * finalRgb),
              0.58 * uUfMicroDetail
            );

            // Mechanical floor louvers
            if (isMechFloor > 0.5) {
              float louver = 0.62 + 0.38 * sin(cellUv.y * 55.0);
              blendedClad *= louver * 0.72;
            }

            vec3 enhancedFacade = mix(blendedClad, windowComposite, inWindow * 0.93);
            enhancedFacade *= mix(1.0, groundWeather * corniceAO, uUfFacadeRelief * 0.55);

            finalRgb = mix(finalRgb, enhancedFacade, ufFacadeMask * mix(0.68, 0.96, uUfMicroDetail));
            ufGlassMask = ufFacadeMask * inWindow;
            ufEmissiveAdd += roomEmit * ufGlassMask;

            // Analytic tangent-space facade relief (zero dFdx/dFdy stalls!)
            if (ufNearLod > 0.05 && uUfFacadeRelief > 0.01) {
              float edgeX = (smoothstep(0.08, 0.0, cellUv.x) - smoothstep(0.92, 1.0, cellUv.x)) * (1.0 - inWindow);
              float edgeY = (spandrelLedge - lintelBand) * (1.0 - inWindow);
              ufAnalyticNudge += (ufWallT * edgeX + ufWallB * edgeY) * 0.12 * uUfFacadeRelief * ufFacadeMask * ufNearLod;
            }

            ufRoughMod = mix(isBrick > 0.5 ? 0.90 : 0.84, 0.07, ufGlassMask * uUfGlassReflectivity);
            ufMetalMod = mix(0.05, 0.58 * uUfGlassReflectivity, ufGlassMask) + (1.0 - inWindow) * ufFacadeMask * isCurtainWall * 0.28;
          }
        }
        // ==================== BRANCH 2: ROOFTOPS ====================
        else if (ufRoofMask > 0.05) {
          float roofGrain = ufNearLod > 0.05 ? ufFbm2(vUfWorldPos.xz * 0.42) : ufNoise(vUfWorldPos.xz * 0.24);
          vec2 roofCell = fract(vUfWorldPos.xz * 0.09);
          float hvac = step(0.74, roofCell.x) * step(0.74, roofCell.y) * step(0.58, ufHash21(floor(vUfWorldPos.xz * 0.09)));
          float gravelBorder = smoothstep(0.06, 0.0, min(min(roofCell.x, 1.0 - roofCell.x), min(roofCell.y, 1.0 - roofCell.y)));
          vec3 roofDetail = mix(finalRgb * (0.78 + 0.36 * roofGrain) * (1.0 - 0.14 * gravelBorder), vec3(0.50, 0.54, 0.58), hvac * 0.45);
          finalRgb = mix(finalRgb, roofDetail, ufRoofMask * uUfMicroDetail * 0.78);
          ufRoughMod = 0.88;
          ufMetalMod = hvac * 0.28;
        }
        // ==================== BRANCH 3: STREETS / PLAZAS ====================
        else if (ufStreetMask > 0.05 && ufUrbanValid > 0.35) {
          // Clean photogrammetry asphalt / stone plaza aggregate (NO fake repeating dot-grid!)
          float stoneGrain = ufNearLod > 0.05 ? ufFbm2(vUfWorldPos.xz * 0.38) : ufNoise(vUfWorldPos.xz * 0.20);
          vec3 streetDetail = finalRgb * (0.84 + 0.30 * stoneGrain);
          finalRgb = mix(finalRgb, streetDetail, ufStreetMask * uUfMicroDetail * 0.68);
          ufRoughMod = 0.82 + 0.12 * stoneGrain;
          ufMetalMod = 0.02;
        }
        // ==================== BRANCH 4: NATURAL FOLIAGE ====================
        else if (ufGreenHue > 0.15) {
          float leafGrain = ufNoise(vUfWorldPos.xz * 0.85 + vUfWorldPos.y * 0.55);
          finalRgb = mix(finalRgb, finalRgb * (0.84 + 0.32 * leafGrain), ufGreenHue * uUfMicroDetail * 0.58);
          ufRoughMod = 0.88;
          ufMetalMod = 0.0;
        }

        // ==================== DYNAMIC WET WEATHER REFLECTIONS & PUDDLES ====================
        if (uUfWetness > 0.16 && ufCamDist < 160.0) {
          float flatSurface = smoothstep(0.92, 0.985, ufN.y) * ufUrbanValid;
          float puddleNoise = ufFbm2(vUfWorldPos.xz * 0.08);
          ufPuddleMask = flatSurface * smoothstep(0.56 - uUfWetness * 0.28, 0.74 - uUfWetness * 0.20, puddleNoise) * uUfWetness;

          float wetFacadeFilm = 0.0;
          if (ufFacadeMask > 0.05 && ufNearLod > 0.04) {
            float wallStreak = ufNoise(vec2(ufWallCoord.x * 1.6, ufWallCoord.y * 0.20 + uUfTime * 1.35));
            wetFacadeFilm = ufFacadeMask * uUfWetness * (0.42 + 0.52 * smoothstep(0.45, 0.82, wallStreak)) * ufNearLod;
          }
          ufWetSurfaceMask = clamp(max(flatSurface * uUfWetness, wetFacadeFilm), 0.0, 1.0);

          float nonGlass = 1.0 - ufGlassMask;
          finalRgb *= mix(1.0, 0.62, ufWetSurfaceMask * nonGlass * (0.48 + 0.42 * ufPuddleMask));

          vec3 ufRippleData = vec3(0.0);
          float ufRippleFade = smoothstep(54.0, 14.0, ufCamDist);
          if (uUfRainIntensity > 0.08 && ufPuddleMask > 0.06 && ufRippleFade > 0.01) {
            ufRippleData = ufRainRipplesFast(vUfWorldPos.xz, uUfTime) * uUfRainIntensity * ufPuddleMask * ufRippleFade * 0.48;
            ufAnalyticNudge += vec3(ufRippleData.x, 0.0, ufRippleData.y) * 0.16;
          }

          vec3 wetN = normalize(ufN + vec3(ufRippleData.x, 0.0, ufRippleData.y) * 0.14);
          float wetNdotV = clamp(dot(wetN, ufViewWorld), 0.0, 1.0);
          float wetFresnel = 0.04 + 0.96 * pow(1.0 - wetNdotV, 4.0);
          vec3 wetReflDir = reflect(-ufViewWorld, wetN);
          vec3 wetSkyRefl = mix(uUfSkyHorizon, uUfSkyZenith, pow(clamp(wetReflDir.y * 0.65 + 0.25, 0.0, 1.0), 0.6));
          float wetSunGlint = pow(max(dot(wetReflDir, normalize(uUfSunDir)), 0.0), mix(36.0, 130.0, ufPuddleMask)) * (1.0 - uUfNightFactor * 0.85);
          vec3 cityNightRefl = vec3(1.0, 0.72, 0.36) * (0.28 + 0.40 * ufNoise(vUfWorldPos.xz * 0.24)) * uUfNightFactor;
          vec3 wetReflCol = wetSkyRefl + vec3(1.0, 0.92, 0.78) * wetSunGlint * 1.25 + cityNightRefl;

          float reflMix = clamp((ufPuddleMask * 0.72 + ufWetSurfaceMask * 0.22) * (0.22 + 0.78 * wetFresnel), 0.0, 0.84) * nonGlass;
          finalRgb = mix(finalRgb, wetReflCol, reflMix);
          ufEmissiveAdd += cityNightRefl * 0.38 * ufPuddleMask;

          ufRoughMod = mix(ufRoughMod, 0.18, ufWetSurfaceMask * 0.72);
          ufRoughMod = mix(ufRoughMod, 0.04, ufPuddleMask * 0.92);
          ufMetalMod = max(ufMetalMod, ufPuddleMask * 0.30);
        }

        // ==================== DYNAMIC SNOW DUSTING ====================
        if (uUfSnowCover > 0.01 && ufUpMask > 0.05) {
          float snowNoise = ufNoise(vUfWorldPos.xz * 0.08 + 5.2);
          float snowMask = ufUpMask * smoothstep(0.30, 0.70, snowNoise + uUfSnowCover * 0.58 - 0.16) * uUfSnowCover;
          vec3 snowCol = vec3(0.91, 0.95, 0.99);
          finalRgb = mix(finalRgb, snowCol, snowMask * 0.84);
          ufRoughMod = mix(ufRoughMod, 0.84, snowMask * 0.55);
        }

        diffuseColor.rgb = finalRgb;
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      if (ufApplyMask > 0.5) {
        float minRough = mix(0.80, 0.05, max(ufGlassMask, max(ufPuddleMask, ufWetSurfaceMask * 0.85)));
        roughnessFactor = clamp(mix(roughnessFactor, ufRoughMod, 0.86), minRough, 0.95);
      } else if (uUfSplitMode > 0.5) {
        roughnessFactor = 0.90;
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
      if (ufApplyMask > 0.5) {
        metalnessFactor = clamp(max(metalnessFactor, ufMetalMod), 0.0, 0.92);
      } else if (uUfSplitMode > 0.5) {
        metalnessFactor = 0.02;
      }`
    );

    // Analytic normal nudge in view-space (ZERO dFdx/dFdy stalls & zero sparkle noise!)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      if (ufApplyMask > 0.5 && dot(ufAnalyticNudge, ufAnalyticNudge) > 1e-6) {
        vec3 ufViewNudge = (viewMatrix * vec4(ufAnalyticNudge, 0.0)).xyz;
        normal = normalize(normal + ufViewNudge);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += ufEmissiveAdd;
      if (ufSplitLine > 0.01) {
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(1.0, 0.65, 0.08) * 2.2, ufSplitLine);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `if (ufCamDist > 70.0) { vec3 ufScatRgb = ufApplyAtmosphericScattering(gl_FragColor.rgb, vUfWorldPos, cameraPosition); gl_FragColor.rgb = mix(gl_FragColor.rgb, ufScatRgb, smoothstep(70.0, 180.0, ufCamDist)); }`
    );
  };

  material.needsUpdate = true;
  return material;
}

/**
 * Ultra-Fast Weather Surface Shader for roads, sidewalks, plazas, bridges, and infinite biome terrain!
 * Uses 2-octave FBM, distance-gated ripples, and analytic normal perturbation (zero dFdx/dFdy GPU stalls).
 */
export function applyWeatherSurfaceShader(
  material: THREE.MeshStandardMaterial,
  uniforms: UrbanShaderUniforms,
  options?: { puddleBias?: number; allowSnow?: boolean; isRoad?: boolean }
): THREE.MeshStandardMaterial {
  if (material.userData.__ufWeatherSurface || material.userData.__ufEnhanced) {
    return material;
  }

  const puddleBias = options?.puddleBias ?? 0.55;
  const allowSnow = options?.allowSnow === false ? 0.0 : 1.0;
  const isRoad = options?.isRoad ? 1.0 : 0.0;

  material.userData.__ufWeatherSurface = true;
  material.customProgramCacheKey = () =>
    `terraflight-weather-surface-v3-${allowSnow}-${isRoad}`;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uWsPuddleBias = { value: puddleBias };
    shader.uniforms.uWsAllowSnow = { value: allowSnow };
    shader.uniforms.uWsIsRoad = { value: isRoad };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vUfWorldPos;
      varying vec3 vUfWorldNormal;
      varying vec2 vWsUv;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vWsUv = uv;
      vec4 wsWorldPos = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        wsWorldPos = instanceMatrix * wsWorldPos;
      #endif
      wsWorldPos = modelMatrix * wsWorldPos;
      vUfWorldPos = wsWorldPos.xyz;

      // Subtle Planetary Horizon Curvature past 1680m when flying high (zero near-field sag on city ground slabs)
      vec2 wsHorizDelta = wsWorldPos.xz - cameraPosition.xz;
      float wsHorizDist = length(wsHorizDelta);
      if (wsHorizDist > 1680.0 && cameraPosition.y > 240.0) {
        float wsCurveDist = wsHorizDist - 1680.0;
        float wsAltScale = smoothstep(240.0, 2800.0, cameraPosition.y);
        wsWorldPos.y -= (wsCurveDist * wsCurveDist) * 0.0000048 * wsAltScale;
        gl_Position = projectionMatrix * viewMatrix * wsWorldPos;
      }

      vec3 wsObjNormal = objectNormal;
      #ifdef USE_INSTANCING
        wsObjNormal = mat3( instanceMatrix ) * wsObjNormal;
      #endif
      vUfWorldNormal = normalize( mat3( modelMatrix ) * wsObjNormal );`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uWsPuddleBias;
      uniform float uWsAllowSnow;
      uniform float uWsIsRoad;
      varying vec2 vWsUv;
      ${SHARED_WEATHER_SCATTER_GLSL}`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float wsPuddleMask = 0.0;
      float wsWetMask = 0.0;
      float wsSnowMask = 0.0;
      vec3 wsRipple = vec3(0.0);
      vec3 wsEmissiveBoost = vec3(0.0);

      vec3 wsN = normalize(vUfWorldNormal);
      float wsUp = smoothstep(0.55, 0.88, wsN.y);
      float wsFlat = smoothstep(0.93, 0.99, wsN.y);
      vec3 wsToCam = cameraPosition - vUfWorldPos;
      float wsCamDist = length(wsToCam);
      vec3 wsView = wsToCam / max(wsCamDist, 0.001);

      float wsDetailClose = smoothstep(260.0, 28.0, wsCamDist);
      vec2 wsDiag = vec2(vUfWorldPos.x * 0.866 + vUfWorldPos.z * 0.5, -vUfWorldPos.x * 0.5 + vUfWorldPos.z * 0.866);
      float wsMacroField = (ufFbm2(vUfWorldPos.xz * 0.0042) - 0.5) * 0.20;
      float wsMidMottle = (ufNoise(wsDiag * 0.029) - 0.5) * 0.12;
      float wsCloseGrain = wsDetailClose > 0.01 ? (ufNoise(wsDiag * 0.24) - 0.5) * 0.10 * wsDetailClose : 0.0;
      float wsSlopeAccent = (1.0 - wsUp) * (ufNoise(vUfWorldPos.xz * 0.07 + vUfWorldPos.y * 0.05) - 0.45) * 0.14;
      float wsMacroDetail = wsMacroField + wsMidMottle + wsCloseGrain + wsSlopeAccent;
      diffuseColor.rgb *= clamp(1.0 + wsMacroDetail * (1.0 - uWsIsRoad * 0.72), 0.78, 1.22);

      // Slope-based cliff rock strata & high-altitude alpine scree/snow transitions on natural terrain
      if (uWsIsRoad < 0.5) {
        float cliffMask = clamp(1.0 - smoothstep(0.45, 0.86, wsN.y), 0.0, 1.0);
        if (cliffMask > 0.04) {
          float strata = sin(vUfWorldPos.y * 0.42 + ufNoise(vUfWorldPos.xz * 0.035) * 4.5) * 0.5 + 0.5;
          vec3 cliffRockCol = mix(vec3(0.42, 0.39, 0.35), vec3(0.58, 0.52, 0.45), strata);
          diffuseColor.rgb = mix(diffuseColor.rgb, cliffRockCol, cliffMask * 0.62);
        }
        if (uWsAllowSnow > 0.5 && vUfWorldPos.y > 110.0) {
          float altSnow = smoothstep(110.0, 175.0, vUfWorldPos.y + (ufNoise(vUfWorldPos.xz * 0.03) - 0.5) * 28.0) * wsUp;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), altSnow * 0.82);
        }
      } else {
        // Continuous UV-mapped road markings (dashed center line & crisp outer shoulder edge lines) on highway ribbons
        float roadDistFade = 1.0 - smoothstep(180.0, 420.0, wsCamDist);
        if (roadDistFade > 0.02 && vWsUv.x > 0.02 && vWsUv.x < 0.98) {
          float centerLine = (1.0 - smoothstep(0.0, 0.022, abs(vWsUv.x - 0.5))) * step(0.38, fract(vWsUv.y * 3.0));
          float edgeLine = (1.0 - smoothstep(0.0, 0.018, abs(abs(vWsUv.x - 0.5) - 0.43)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.76, 0.22), centerLine * 0.82 * roadDistFade);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.96), edgeLine * 0.72 * roadDistFade);
        }
      }

      float wsWetDistFade = smoothstep(240.0, 120.0, wsCamDist);
      if (uUfWetness > 0.08 && wsWetDistFade > 0.01) {
        float canPool = max(uWsIsRoad, smoothstep(0.50, 0.62, uWsPuddleBias));
        float pNoise = ufNoise(vUfWorldPos.xz * (uWsIsRoad > 0.5 ? 0.09 : 0.05));
        float thresh = mix(0.68, 0.38, uWsPuddleBias) - uUfWetness * 0.22;
        wsPuddleMask = wsFlat * canPool * smoothstep(thresh, thresh + 0.20, pNoise) * uUfWetness * wsWetDistFade;
        wsWetMask = clamp(uUfWetness * mix(0.42, 0.92, wsUp), 0.0, 1.0) * wsWetDistFade;

        diffuseColor.rgb *= mix(1.0, uWsIsRoad > 0.5 ? 0.50 : 0.76, wsWetMask * (0.45 + 0.45 * wsPuddleMask));

        float rippleDistFade = smoothstep(52.0, 14.0, wsCamDist);
        if (uUfRainIntensity > 0.08 && wsPuddleMask > 0.06 && rippleDistFade > 0.01) {
          wsRipple = ufRainRipplesFast(vUfWorldPos.xz, uUfTime) * uUfRainIntensity * wsPuddleMask * rippleDistFade * 0.45;
        }

        vec3 wetN = normalize(wsN + vec3(wsRipple.x, 0.0, wsRipple.y) * 0.16);
        float nDotV = clamp(dot(wetN, wsView), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - nDotV, 4.0);
        vec3 reflDir = reflect(-wsView, wetN);
        vec3 skyRefl = mix(uUfSkyHorizon, uUfSkyZenith, pow(clamp(reflDir.y * 0.65 + 0.22, 0.0, 1.0), 0.58));
        float sunGlint = pow(max(dot(reflDir, normalize(uUfSunDir)), 0.0), mix(32.0, 135.0, wsPuddleMask)) * (1.0 - uUfNightFactor * 0.85);
        vec3 lampGlow = mix(vec3(1.0, 0.70, 0.32), vec3(0.42, 0.76, 1.0), ufHash21(floor(vUfWorldPos.xz * 0.08)))
          * (0.25 + 0.50 * ufNoise(vUfWorldPos.xz * 0.20)) * uUfNightFactor * uWsIsRoad;

        vec3 reflCol = skyRefl + vec3(1.0, 0.93, 0.80) * sunGlint * 1.35 + lampGlow;
        float mixAmt = clamp((wsPuddleMask * 0.80 + wsWetMask * 0.18 * uWsIsRoad) * (0.20 + 0.80 * fresnel), 0.0, 0.86) * wsWetDistFade;
        diffuseColor.rgb = mix(diffuseColor.rgb, reflCol, mixAmt);
        wsEmissiveBoost = lampGlow * 0.44 * wsPuddleMask;
      }

      if (uUfSnowCover > 0.01 && uWsAllowSnow > 0.5) {
        float sNoise = ufNoise(vUfWorldPos.xz * 0.045 + 9.4);
        wsSnowMask = wsUp * smoothstep(0.28, 0.68, sNoise + uUfSnowCover * 0.64 - 0.16) * uUfSnowCover;
        vec3 snowTint = vec3(0.91, 0.95, 0.99);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowTint, wsSnowMask * (uWsIsRoad > 0.5 ? 0.62 : 0.86));
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor, 0.80, 0.95);
      if (wsWetMask > 0.01) {
        roughnessFactor = mix(roughnessFactor, uWsIsRoad > 0.5 ? 0.18 : 0.32, wsWetMask * 0.72);
        roughnessFactor = mix(roughnessFactor, 0.045, wsPuddleMask * 0.90);
      }
      if (wsSnowMask > 0.01) {
        roughnessFactor = mix(roughnessFactor, 0.85, wsSnowMask * 0.6);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
      if (wsPuddleMask > 0.01) {
        metalnessFactor = max(metalnessFactor, wsPuddleMask * (uWsIsRoad > 0.5 ? 0.40 : 0.24));
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      if (wsPuddleMask > 0.02 && uUfRainIntensity > 0.06) {
        vec3 wsViewNudge = (viewMatrix * vec4(wsRipple.x * 0.18, 0.0, wsRipple.y * 0.18, 0.0)).xyz;
        normal = normalize(normal + wsViewNudge);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += wsEmissiveBoost;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `gl_FragColor.rgb = ufApplyAtmosphericScattering(gl_FragColor.rgb, vUfWorldPos, cameraPosition);`
    );
  };

  material.needsUpdate = true;
  return material;
}

/**
 * Upgrades any glTF mesh loaded from Google Photorealistic 3D Tiles so it receives
 * full PBR lighting, shadows, and our Urban Fidelity Parallax + Wet Weather + Scattering shader.
 */
export function enhancePhotogrammetryTileScene(
  tileScene: THREE.Object3D,
  uniforms: UrbanShaderUniforms,
  maxAnisotropy: number
): void {
  tileScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    mesh.castShadow = false;
    mesh.receiveShadow = true;

    const upgradeSingleMaterial = (mat: THREE.Material): THREE.Material => {
      if (mat.userData.__ufEnhanced) return mat;

      let stdMat: THREE.MeshStandardMaterial;
      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        stdMat = mat as THREE.MeshStandardMaterial;
      } else {
        const basic = mat as THREE.MeshBasicMaterial;
        stdMat = new THREE.MeshStandardMaterial({
          color: basic.color ? basic.color.clone() : new THREE.Color(0xffffff),
          map: basic.map ?? null,
          vertexColors: basic.vertexColors ?? false,
          roughness: 0.85,
          metalness: 0.05,
        });
        basic.dispose();
      }

      if (stdMat.map) {
        stdMat.map.colorSpace = THREE.SRGBColorSpace;
        stdMat.map.anisotropy = Math.min(8, maxAnisotropy);
      }

      return applyUrbanFidelityShader(stdMat, uniforms, {
        isPhotogrammetryTile: true,
        architecturalStyle: 0.25,
      });
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(upgradeSingleMaterial);
    } else if (mesh.material) {
      mesh.material = upgradeSingleMaterial(mesh.material);
    }
  });
}

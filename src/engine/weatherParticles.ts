import { LEGACY_OUTPUT_GLSL } from './renderCore';
import * as THREE from 'three';

export interface BiomeWeatherTargets {
  rain: number; // 0..1
  storm: number; // 0..1
  snow: number; // 0..1
  fog: number; // 0..1
  sand: number; // 0..1
  wetness: number; // 0..1
  snowCover: number; // 0..1
  windStrength: number; // 0.3..3.0
  fogTintHex?: string;
}

export interface LiveWeatherState {
  rain: number;
  storm: number;
  snow: number;
  fog: number;
  sand: number;
  wetness: number;
  snowCover: number;
}

export interface WeatherParticleSystemHandle {
  group: THREE.Group;
  setTargets: (targets: BiomeWeatherTargets) => void;
  update: (
    elapsed: number,
    dt: number,
    cameraPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    sunDir: THREE.Vector3,
    horizonColor: THREE.Color,
    zenithColor: THREE.Color,
    nightFactor: number,
    lightningFlash: number,
    spaceFactor: number,
    altitudeFloorY: number
  ) => LiveWeatherState;
  dispose: () => void;
}

// ============================================================================
// 1. GPU VELOCITY-STRETCHED RAIN STREAK RIBBONS (1 DRAW CALL, 2,400 DROPS)
// ============================================================================
const RAIN_VERTEX_SHADER = /* glsl */ `
attribute vec3 aSeedPos;
attribute vec3 aRandom; // x: speedMult, y: lengthMult, z: phase
attribute vec2 aCorner; // x: -1..1 width, y: 0..1 top->bottom

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uPlayerVel;
uniform vec3 uWind;
uniform vec3 uBoxSize;
uniform float uRainIntensity;
uniform float uStormFactor;

varying vec2 vCorner;
varying float vAlpha;
varying vec3 vWorldPos;

void main() {
  vCorner = aCorner;

  float fallSpeed = mix(42.0, 68.0, uStormFactor) * aRandom.x;
  vec3 drift = vec3(uWind.x * aRandom.x, -fallSpeed, uWind.z * aRandom.x);

  // Seamless 3D torus wrap around camera in GPU — zero CPU updates!
  vec3 halfBox = uBoxSize * 0.5;
  vec3 rel = mod(aSeedPos + drift * uTime - uCameraPos + halfBox, uBoxSize) - halfBox;
  vec3 dropOrigin = uCameraPos + rel;

  // Streak aligns with relative velocity (rain fall + wind - player flight airspeed!)
  vec3 relVel = drift - clamp(uPlayerVel, vec3(-95.0), vec3(95.0)) * 0.28;
  vec3 streakDir = normalize(relVel + vec3(0.0, -0.001, 0.0));
  float streakLen = mix(1.9, 4.4, uStormFactor) * aRandom.y * (1.0 + length(uPlayerVel) * 0.0045);

  vec3 toCam = normalize(cameraPosition - dropOrigin);
  vec3 sideAxis = normalize(cross(toCam, streakDir) + vec3(0.0001, 0.0, 0.0));

  float dropWidth = mix(0.032, 0.052, uStormFactor);
  vec3 worldPos = dropOrigin
    + sideAxis * (aCorner.x * dropWidth)
    + streakDir * (aCorner.y * streakLen);
  vWorldPos = worldPos;

  // Fade near box boundaries & very close to near clip plane
  vec3 edgeDist = abs(rel) / halfBox;
  float edgeFade = 1.0 - smoothstep(0.68, 1.0, max(max(edgeDist.x, edgeDist.y), edgeDist.z));
  float nearFade = smoothstep(2.2, 8.5, length(rel));
  vAlpha = edgeFade * nearFade * uRainIntensity;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const RAIN_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHorizonColor;
uniform float uNightFactor;
uniform float uLightning;

varying vec2 vCorner;
varying float vAlpha;
varying vec3 vWorldPos;

void main() {
  if (vAlpha < 0.01) discard;

  // Tapered droplet core: bright leading drop at bottom, fine mist tail at top
  float across = 1.0 - abs(vCorner.x);
  float along = smoothstep(0.0, 0.25, vCorner.y) * smoothstep(1.0, 0.12, vCorner.y);
  float headGlow = smoothstep(0.65, 1.0, vCorner.y) * across;
  float shape = (across * across * along * 0.72 + headGlow * 0.45);

  // Mie forward-scattering glint when looking toward sun or during lightning flash!
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float sunAlign = max(dot(viewDir, normalize(uSunDir)), 0.0);
  float mieGlint = pow(sunAlign, 6.0) * 0.65 * (1.0 - uNightFactor * 0.85);

  vec3 baseCol = mix(vec3(0.76, 0.84, 0.92), uHorizonColor * 0.95 + vec3(0.18), 0.35);
  baseCol = mix(baseCol, vec3(0.32, 0.42, 0.56), uNightFactor * 0.65);
  baseCol += vec3(1.0, 0.94, 0.84) * mieGlint + vec3(0.78, 0.88, 1.0) * uLightning * 1.1;

  float alpha = clamp(shape * vAlpha * 0.62, 0.0, 0.78);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(baseCol, alpha);
${LEGACY_OUTPUT_GLSL}
}
`;

// ============================================================================
// 2. GPU CRYSTALLINE TUMBLING SNOWFLAKES (1 DRAW CALL, 2,200 FLAKES)
// ============================================================================
const SNOW_VERTEX_SHADER = /* glsl */ `
attribute vec4 aSeed; // xyz: base offset in box, w: phase/style seed

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uWind;
uniform vec3 uBoxSize;
uniform float uSnowIntensity;
uniform float uPixelRatio;

varying float vAlpha;
varying float vSeed;
varying vec3 vWorldPos;

void main() {
  vSeed = aSeed.w;
  float fallSpeed = 4.6 + fract(aSeed.w * 13.7) * 4.2;
  float swayX = sin(uTime * (0.9 + fract(aSeed.w * 7.3) * 0.9) + aSeed.w * 6.2831) * 4.8;
  float swayZ = cos(uTime * (0.75 + fract(aSeed.w * 5.1) * 0.8) + aSeed.w * 12.566) * 4.2;

  vec3 drift = vec3(uWind.x * 0.55 * uTime + swayX, -fallSpeed * uTime, uWind.z * 0.55 * uTime + swayZ);
  vec3 halfBox = uBoxSize * 0.5;
  vec3 rel = mod(aSeed.xyz + drift - uCameraPos + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;
  vWorldPos = worldPos;

  vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
  float dist = max(1.0, -mvPos.z);

  float flakeRadius = mix(0.45, 1.15, fract(aSeed.w * 29.3));
  gl_PointSize = clamp((flakeRadius * 280.0 * uPixelRatio) / dist, 1.5, 24.0);

  vec3 edgeDist = abs(rel) / halfBox;
  float edgeFade = 1.0 - smoothstep(0.65, 1.0, max(max(edgeDist.x, edgeDist.y), edgeDist.z));
  float nearFade = smoothstep(1.8, 6.5, length(rel));
  vAlpha = edgeFade * nearFade * uSnowIntensity;

  gl_Position = projectionMatrix * mvPos;
}
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHorizonColor;
uniform float uNightFactor;
uniform float uTime;

varying float vAlpha;
varying float vSeed;
varying vec3 vWorldPos;

void main() {
  if (vAlpha < 0.01) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  // Rotating 6-arm crystalline snowflake blended with soft powder halo
  float angle = atan(p.y, p.x) + uTime * (0.6 + fract(vSeed * 4.7)) * (vSeed > 0.5 ? 1.0 : -1.0);
  float star = 0.72 + 0.28 * cos(angle * 6.0);
  float crystal = smoothstep(star, star * 0.18, r);
  float softDisc = pow(1.0 - r, 1.8);
  float mask = mix(softDisc, crystal, 0.55);

  // Subtle sunlit ice-crystal glint
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float glint = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 8.0) * 0.45 * (1.0 - uNightFactor);
  float sparkle = 0.85 + 0.15 * sin(uTime * 5.0 + vSeed * 50.0);

  vec3 col = mix(vec3(0.92, 0.96, 1.0), uHorizonColor * 0.35 + vec3(0.72), 0.28);
  col = mix(col, vec3(0.45, 0.56, 0.72), uNightFactor * 0.55);
  col += vec3(1.0, 0.97, 0.92) * glint;

  float alpha = clamp(mask * vAlpha * sparkle * 0.88, 0.0, 0.92);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
${LEGACY_OUTPUT_GLSL}
}
`;

// ============================================================================
// 3. GPU VOLUMETRIC DRIFTING FOG & FLIGHT MIST BILLBOARDS (340 PUFFS, 1 DRAW)
// ============================================================================
const FOG_VERTEX_SHADER = /* glsl */ `
attribute vec4 aSeed; // xyz: spatial seed, w: size/layer seed (0..0.65 ground valley fog, 0.65..1.0 flight-altitude mist)

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uWind;
uniform float uFogIntensity;
uniform float uGroundFloorY;
uniform float uPixelRatio;

varying float vAlpha;
varying float vSeed;
varying vec3 vWorldPos;

void main() {
  vSeed = aSeed.w;
  float isHighMist = step(0.62, aSeed.w);

  float spanXZ = mix(540.0, 320.0, isHighMist);
  float halfXZ = spanXZ * 0.5;

  vec2 driftXZ = vec2(uWind.x, uWind.z) * (0.35 + fract(aSeed.w * 7.1) * 0.45) * uTime;
  float rx = mod(aSeed.x + driftXZ.x - uCameraPos.x + halfXZ, spanXZ) - halfXZ;
  float rz = mod(aSeed.z + driftXZ.y - uCameraPos.z + halfXZ, spanXZ) - halfXZ;

  // Low valley/canopy/coastal fog hugs terrain while flight-mist wisps surround the camera in flight!
  float groundY = uGroundFloorY + 12.0 + fract(aSeed.y * 0.031) * 68.0 + sin(uTime * 0.35 + aSeed.w * 20.0) * 6.0;
  float flightY = uCameraPos.y + mod(aSeed.y - uCameraPos.y + 85.0, 170.0) - 85.0;
  float wy = mix(groundY, flightY, isHighMist);

  vec3 worldPos = vec3(uCameraPos.x + rx, wy, uCameraPos.z + rz);
  vWorldPos = worldPos;

  vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
  float dist = max(6.0, -mvPos.z);

  float puffSize = mix(115.0, 82.0, isHighMist) * (0.7 + fract(aSeed.w * 19.3) * 0.75);
  gl_PointSize = clamp((puffSize * 340.0 * uPixelRatio) / dist, 12.0, 420.0);

  float radial = length(vec2(rx, rz)) / halfXZ;
  float edgeFade = 1.0 - smoothstep(0.58, 1.0, radial);
  float nearFade = smoothstep(14.0, 52.0, length(worldPos - cameraPosition));
  float altFade = 1.0 - smoothstep(520.0, 960.0, uCameraPos.y);

  vAlpha = edgeFade * nearFade * altFade * uFogIntensity * mix(1.0, 0.65, isHighMist);
  gl_Position = projectionMatrix * mvPos;
}
`;

const FOG_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uHorizonColor;
uniform vec3 uZenithColor;
uniform vec3 uFogTint;
uniform float uNightFactor;
uniform float uLightning;

varying float vAlpha;
varying float vSeed;
varying vec3 vWorldPos;

float fHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float fNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x),
    mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (vAlpha < 0.006) discard;
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r = length(uv);
  if (r > 1.0) discard;

  // Slowly billowing procedural cloud-wisp density inside each fog billboard
  vec2 nUv = uv * 2.1 + vec2(vSeed * 17.3 + uTime * 0.08, vSeed * 9.7 - uTime * 0.05);
  float n = fNoise(nUv) * 0.65 + fNoise(nUv * 2.15 + 3.1) * 0.35;
  float radialSoft = pow(1.0 - r, 2.25);
  float density = radialSoft * smoothstep(0.18, 0.85, n);

  // Henyey-Greenstein Mie forward scattering so sun-facing fog glows warmly!
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float cosTheta = dot(viewDir, normalize(uSunDir));
  float g = 0.62;
  float miePhase = (1.0 - g * g) / (4.0 * 3.14159 * pow(max(0.08, 1.0 + g * g - 2.0 * g * cosTheta), 1.5));
  float mieGlow = clamp(miePhase * 0.55, 0.0, 1.2) * (1.0 - uNightFactor * 0.85);

  vec3 fogBase = mix(uFogTint, uHorizonColor, 0.42);
  fogBase = mix(fogBase, uZenithColor * 0.55 + vec3(0.08), uNightFactor * 0.72);
  vec3 sunScatter = mix(vec3(1.0, 0.68, 0.38), vec3(1.0, 0.96, 0.88), clamp(uSunDir.y * 2.4, 0.0, 1.0));
  vec3 col = fogBase + sunScatter * mieGlow * 0.52 + vec3(0.65, 0.78, 1.0) * uLightning * 0.65;

  float alpha = clamp(density * vAlpha * 0.34, 0.0, 0.42);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
${LEGACY_OUTPUT_GLSL}
}
`;

// ============================================================================
// 4. GPU BLOWING DESERT SANDSTORM PLUMES (1,400 PARTICLES, 1 DRAW)
// ============================================================================
const SAND_VERTEX_SHADER = /* glsl */ `
attribute vec4 aSeed;

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uBoxSize;
uniform float uSandIntensity;
uniform float uPixelRatio;

varying float vAlpha;
varying float vSeed;

void main() {
  vSeed = aSeed.w;
  float speed = 32.0 + fract(aSeed.w * 11.3) * 26.0;
  vec3 drift = vec3(speed * uTime, sin(uTime * 2.2 + aSeed.w * 18.0) * 5.5, speed * 0.32 * uTime);
  vec3 halfBox = uBoxSize * 0.5;
  vec3 rel = mod(aSeed.xyz + drift - uCameraPos + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
  float dist = max(1.0, -mvPos.z);
  float sz = mix(1.4, 4.2, fract(aSeed.w * 17.9));
  gl_PointSize = clamp((sz * 240.0 * uPixelRatio) / dist, 2.0, 48.0);

  vec3 edgeDist = abs(rel) / halfBox;
  float edgeFade = 1.0 - smoothstep(0.65, 1.0, max(max(edgeDist.x, edgeDist.y), edgeDist.z));
  float nearFade = smoothstep(2.0, 8.0, length(rel));
  vAlpha = edgeFade * nearFade * uSandIntensity;

  gl_Position = projectionMatrix * mvPos;
}
`;

const SAND_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uHorizonColor;
uniform float uNightFactor;

varying float vAlpha;
varying float vSeed;

void main() {
  if (vAlpha < 0.01) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  // Wind-sheared dust mote silhouette
  p.y *= 1.8;
  float r = length(p);
  if (r > 1.0) discard;
  float soft = pow(1.0 - r, 2.0);
  vec3 sandCol = mix(vec3(0.86, 0.68, 0.42), uHorizonColor, 0.3);
  sandCol = mix(sandCol, vec3(0.24, 0.19, 0.14), uNightFactor * 0.72);
  gl_FragColor = vec4(sandCol, clamp(soft * vAlpha * 0.48, 0.0, 0.55));
${LEGACY_OUTPUT_GLSL}
}
`;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createWeatherParticleSystem(pixelRatio = 1): WeatherParticleSystemHandle {
  const group = new THREE.Group();
  group.name = 'ProceduralGpuWeatherParticles';

  const rand = seededRand(90210);
  const clampedPr = Math.min(2, Math.max(1, pixelRatio));

  // ---- 1. Rain Streak Ribbon Mesh (2,400 drops, 4 verts & 6 indices per drop) ----
  const RAIN_COUNT = 2400;
  const rainBox = new THREE.Vector3(165, 110, 165);
  const rainVerts = RAIN_COUNT * 4;
  const rainPos = new Float32Array(rainVerts * 3);
  const rainSeed = new Float32Array(rainVerts * 3);
  const rainRand = new Float32Array(rainVerts * 3);
  const rainCorner = new Float32Array(rainVerts * 2);
  const rainIndices = new Uint32Array(RAIN_COUNT * 6);

  const corners: Array<[number, number]> = [
    [-1, 0],
    [1, 0],
    [1, 1],
    [-1, 1],
  ];

  for (let i = 0; i < RAIN_COUNT; i++) {
    const sx = (rand() - 0.5) * rainBox.x;
    const sy = (rand() - 0.5) * rainBox.y;
    const sz = (rand() - 0.5) * rainBox.z;
    const rx = 0.78 + rand() * 0.52;
    const ry = 0.72 + rand() * 0.65;
    const rz = rand();

    const vBase = i * 4;
    for (let c = 0; c < 4; c++) {
      const vi = vBase + c;
      rainPos[vi * 3] = 0;
      rainPos[vi * 3 + 1] = 0;
      rainPos[vi * 3 + 2] = 0;

      rainSeed[vi * 3] = sx;
      rainSeed[vi * 3 + 1] = sy;
      rainSeed[vi * 3 + 2] = sz;

      rainRand[vi * 3] = rx;
      rainRand[vi * 3 + 1] = ry;
      rainRand[vi * 3 + 2] = rz;

      rainCorner[vi * 2] = corners[c][0];
      rainCorner[vi * 2 + 1] = corners[c][1];
    }

    const iBase = i * 6;
    rainIndices[iBase] = vBase;
    rainIndices[iBase + 1] = vBase + 1;
    rainIndices[iBase + 2] = vBase + 2;
    rainIndices[iBase + 3] = vBase;
    rainIndices[iBase + 4] = vBase + 2;
    rainIndices[iBase + 5] = vBase + 3;
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  rainGeo.setAttribute('aSeedPos', new THREE.BufferAttribute(rainSeed, 3));
  rainGeo.setAttribute('aRandom', new THREE.BufferAttribute(rainRand, 3));
  rainGeo.setAttribute('aCorner', new THREE.BufferAttribute(rainCorner, 2));
  rainGeo.setIndex(new THREE.BufferAttribute(rainIndices, 1));

  const rainUniforms = {
    uTime: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uPlayerVel: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector3(6, 0, 2) },
    uBoxSize: { value: rainBox },
    uRainIntensity: { value: 0 },
    uStormFactor: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.6, 0.3, 0.7).normalize() },
    uHorizonColor: { value: new THREE.Color('#c8d8e8') },
    uNightFactor: { value: 0 },
    uLightning: { value: 0 },
  };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    vertexShader: RAIN_VERTEX_SHADER,
    fragmentShader: RAIN_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rainMesh = new THREE.Mesh(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 6;
  rainMesh.visible = false;
  group.add(rainMesh);

  // ---- 2. Crystalline Snowflakes (2,200 points) ----
  const SNOW_COUNT = 2200;
  const snowBox = new THREE.Vector3(175, 110, 175);
  const snowPos = new Float32Array(SNOW_COUNT * 3);
  const snowSeeds = new Float32Array(SNOW_COUNT * 4);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowSeeds[i * 4] = (rand() - 0.5) * snowBox.x;
    snowSeeds[i * 4 + 1] = (rand() - 0.5) * snowBox.y;
    snowSeeds[i * 4 + 2] = (rand() - 0.5) * snowBox.z;
    snowSeeds[i * 4 + 3] = rand();
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeeds, 4));
  const snowUniforms = {
    uTime: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector3(4, 0, 2) },
    uBoxSize: { value: snowBox },
    uSnowIntensity: { value: 0 },
    uPixelRatio: { value: clampedPr },
    uSunDir: { value: new THREE.Vector3(0.6, 0.3, 0.7).normalize() },
    uHorizonColor: { value: new THREE.Color('#dbeafe') },
    uNightFactor: { value: 0 },
  };
  const snowMat = new THREE.ShaderMaterial({
    uniforms: snowUniforms,
    vertexShader: SNOW_VERTEX_SHADER,
    fragmentShader: SNOW_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.renderOrder = 6;
  snowPoints.visible = false;
  group.add(snowPoints);

  // ---- 3. Volumetric Drifting Fog & Flight Mist Billboards (340 puffs) ----
  const FOG_COUNT = 340;
  const fogPos = new Float32Array(FOG_COUNT * 3);
  const fogSeeds = new Float32Array(FOG_COUNT * 4);
  for (let i = 0; i < FOG_COUNT; i++) {
    fogSeeds[i * 4] = (rand() - 0.5) * 540;
    fogSeeds[i * 4 + 1] = (rand() - 0.5) * 240;
    fogSeeds[i * 4 + 2] = (rand() - 0.5) * 540;
    fogSeeds[i * 4 + 3] = rand();
  }
  const fogGeo = new THREE.BufferGeometry();
  fogGeo.setAttribute('position', new THREE.BufferAttribute(fogPos, 3));
  fogGeo.setAttribute('aSeed', new THREE.BufferAttribute(fogSeeds, 4));
  const fogUniforms = {
    uTime: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector3(5, 0, 2) },
    uFogIntensity: { value: 0 },
    uGroundFloorY: { value: 0 },
    uPixelRatio: { value: clampedPr },
    uSunDir: { value: new THREE.Vector3(0.6, 0.3, 0.7).normalize() },
    uHorizonColor: { value: new THREE.Color('#cbd5e1') },
    uZenithColor: { value: new THREE.Color('#475569') },
    uFogTint: { value: new THREE.Color('#cfdbe6') },
    uNightFactor: { value: 0 },
    uLightning: { value: 0 },
  };
  const fogMat = new THREE.ShaderMaterial({
    uniforms: fogUniforms,
    vertexShader: FOG_VERTEX_SHADER,
    fragmentShader: FOG_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const fogPoints = new THREE.Points(fogGeo, fogMat);
  fogPoints.frustumCulled = false;
  fogPoints.renderOrder = 5;
  fogPoints.visible = false;
  group.add(fogPoints);

  // ---- 4. Blowing Sandstorm Plumes (1,400 motes) ----
  const SAND_COUNT = 1400;
  const sandBox = new THREE.Vector3(180, 95, 180);
  const sandPos = new Float32Array(SAND_COUNT * 3);
  const sandSeeds = new Float32Array(SAND_COUNT * 4);
  for (let i = 0; i < SAND_COUNT; i++) {
    sandSeeds[i * 4] = (rand() - 0.5) * sandBox.x;
    sandSeeds[i * 4 + 1] = (rand() - 0.5) * sandBox.y;
    sandSeeds[i * 4 + 2] = (rand() - 0.5) * sandBox.z;
    sandSeeds[i * 4 + 3] = rand();
  }
  const sandGeo = new THREE.BufferGeometry();
  sandGeo.setAttribute('position', new THREE.BufferAttribute(sandPos, 3));
  sandGeo.setAttribute('aSeed', new THREE.BufferAttribute(sandSeeds, 4));
  const sandUniforms = {
    uTime: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uBoxSize: { value: sandBox },
    uSandIntensity: { value: 0 },
    uPixelRatio: { value: clampedPr },
    uHorizonColor: { value: new THREE.Color('#e2b87d') },
    uNightFactor: { value: 0 },
  };
  const sandMat = new THREE.ShaderMaterial({
    uniforms: sandUniforms,
    vertexShader: SAND_VERTEX_SHADER,
    fragmentShader: SAND_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const sandPoints = new THREE.Points(sandGeo, sandMat);
  sandPoints.frustumCulled = false;
  sandPoints.renderOrder = 6;
  sandPoints.visible = false;
  group.add(sandPoints);

  // Smoothly damped runtime weather targets & live state (no abrupt biome weather cuts!)
  const targets: BiomeWeatherTargets = {
    rain: 0,
    storm: 0,
    snow: 0,
    fog: 0.14,
    sand: 0,
    wetness: 0.08,
    snowCover: 0,
    windStrength: 1.0,
  };
  const live: LiveWeatherState = {
    rain: 0,
    storm: 0,
    snow: 0,
    fog: 0.14,
    sand: 0,
    wetness: 0.08,
    snowCover: 0,
  };
  const targetFogTint = new THREE.Color('#d2dde8');
  const currentFogTint = new THREE.Color('#d2dde8');
  const windVec = new THREE.Vector3(6, 0, 2);

  const setTargets = (next: BiomeWeatherTargets) => {
    targets.rain = THREE.MathUtils.clamp(next.rain, 0, 1);
    targets.storm = THREE.MathUtils.clamp(next.storm, 0, 1);
    targets.snow = THREE.MathUtils.clamp(next.snow, 0, 1);
    targets.fog = THREE.MathUtils.clamp(next.fog, 0, 1);
    targets.sand = THREE.MathUtils.clamp(next.sand, 0, 1);
    targets.wetness = THREE.MathUtils.clamp(next.wetness, 0, 1);
    targets.snowCover = THREE.MathUtils.clamp(next.snowCover, 0, 1);
    targets.windStrength = THREE.MathUtils.clamp(next.windStrength, 0.2, 3.5);
    if (next.fogTintHex) {
      targetFogTint.set(next.fogTintHex);
    } else {
      targetFogTint.set('#d2dde8');
    }
  };

  const update = (
    elapsed: number,
    dt: number,
    cameraPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    sunDir: THREE.Vector3,
    horizonColor: THREE.Color,
    zenithColor: THREE.Color,
    nightFactor: number,
    lightningFlash: number,
    spaceFactor: number,
    altitudeFloorY: number
  ): LiveWeatherState => {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.1);
    const dampRate = 2.2;

    live.rain = THREE.MathUtils.damp(live.rain, targets.rain, dampRate, safeDt);
    live.storm = THREE.MathUtils.damp(live.storm, targets.storm, dampRate, safeDt);
    live.snow = THREE.MathUtils.damp(live.snow, targets.snow, dampRate, safeDt);
    live.fog = THREE.MathUtils.damp(live.fog, targets.fog, dampRate * 0.85, safeDt);
    live.sand = THREE.MathUtils.damp(live.sand, targets.sand, dampRate, safeDt);

    // Surfaces get wet fairly quickly in rain/fog and dry slightly more gradually for realism
    const wetRate = targets.wetness > live.wetness ? 1.5 : 0.75;
    live.wetness = THREE.MathUtils.damp(live.wetness, targets.wetness, wetRate, safeDt);
    live.snowCover = THREE.MathUtils.damp(live.snowCover, targets.snowCover, 1.1, safeDt);
    currentFogTint.lerp(targetFogTint, 1 - Math.exp(-2.0 * safeDt));

    // Gently fade precipitation above cloud deck or in space
    const altAtten = (1.0 - THREE.MathUtils.smoothstep(cameraPos.y, 440, 820)) * (1.0 - spaceFactor);
    const fogAltAtten = (1.0 - THREE.MathUtils.smoothstep(cameraPos.y, 580, 1080)) * (1.0 - spaceFactor);

    const gust = 1.0 + Math.sin(elapsed * 0.42) * 0.28 + Math.cos(elapsed * 1.13) * 0.14;
    windVec.set(
      (5.5 + live.storm * 12.0) * targets.windStrength * gust,
      0,
      (2.4 + live.storm * 5.0) * targets.windStrength * gust
    );

    const effRain = live.rain * altAtten;
    rainMesh.visible = effRain > 0.015;
    if (rainMesh.visible) {
      rainUniforms.uTime.value = elapsed;
      rainUniforms.uCameraPos.value.copy(cameraPos);
      rainUniforms.uPlayerVel.value.copy(playerVelocity);
      rainUniforms.uWind.value.copy(windVec);
      rainUniforms.uRainIntensity.value = effRain;
      rainUniforms.uStormFactor.value = live.storm;
      rainUniforms.uSunDir.value.copy(sunDir);
      rainUniforms.uHorizonColor.value.copy(horizonColor);
      rainUniforms.uNightFactor.value = nightFactor;
      rainUniforms.uLightning.value = lightningFlash;
    }

    const effSnow = live.snow * altAtten;
    snowPoints.visible = effSnow > 0.015;
    if (snowPoints.visible) {
      snowUniforms.uTime.value = elapsed;
      snowUniforms.uCameraPos.value.copy(cameraPos);
      snowUniforms.uWind.value.copy(windVec);
      snowUniforms.uSnowIntensity.value = effSnow;
      snowUniforms.uSunDir.value.copy(sunDir);
      snowUniforms.uHorizonColor.value.copy(horizonColor);
      snowUniforms.uNightFactor.value = nightFactor;
    }

    const effFog = live.fog * fogAltAtten;
    fogPoints.visible = effFog > 0.02;
    if (fogPoints.visible) {
      fogUniforms.uTime.value = elapsed;
      fogUniforms.uCameraPos.value.copy(cameraPos);
      fogUniforms.uWind.value.copy(windVec);
      fogUniforms.uFogIntensity.value = effFog;
      fogUniforms.uGroundFloorY.value = altitudeFloorY;
      fogUniforms.uSunDir.value.copy(sunDir);
      fogUniforms.uHorizonColor.value.copy(horizonColor);
      fogUniforms.uZenithColor.value.copy(zenithColor);
      fogUniforms.uFogTint.value.copy(currentFogTint);
      fogUniforms.uNightFactor.value = nightFactor;
      fogUniforms.uLightning.value = lightningFlash;
    }

    const effSand = live.sand * altAtten;
    sandPoints.visible = effSand > 0.015;
    if (sandPoints.visible) {
      sandUniforms.uTime.value = elapsed;
      sandUniforms.uCameraPos.value.copy(cameraPos);
      sandUniforms.uSandIntensity.value = effSand;
      sandUniforms.uHorizonColor.value.copy(horizonColor);
      sandUniforms.uNightFactor.value = nightFactor;
    }

    return live;
  };

  const dispose = () => {
    rainGeo.dispose();
    rainMat.dispose();
    snowGeo.dispose();
    snowMat.dispose();
    fogGeo.dispose();
    fogMat.dispose();
    sandGeo.dispose();
    sandMat.dispose();
  };

  return {
    group,
    setTargets,
    update,
    dispose,
  };
}

import * as THREE from 'three';
import type { AtmosphereConfig, TimeOfDayPreset, WeatherPreset } from '../types';
import { createVolumetricCloudGeometry } from './organicGeometry';
import type { UrbanShaderUniforms } from './urbanShader';
import {
  createWeatherParticleSystem,
  type BiomeWeatherTargets,
  type LiveWeatherState,
} from './weatherParticles';

export const TIME_OF_DAY_PRESETS: Record<
  TimeOfDayPreset,
  {
    sunElevation: number;
    sunAzimuth: number;
    hazeDensity: number;
  }
> = {
  'golden-hour': { sunElevation: 11, sunAzimuth: 242, hazeDensity: 0.42 },
  'crisp-noon': { sunElevation: 56, sunAzimuth: 195, hazeDensity: 0.22 },
  twilight: { sunElevation: 3.5, sunAzimuth: 268, hazeDensity: 0.55 },
  night: { sunElevation: -6, sunAzimuth: 280, hazeDensity: 0.48 },
};

export type ResolvedWeather = Exclude<WeatherPreset, 'auto'>;

export interface PlanetAtmosphereOverride {
  skyZenith: string;
  skyHorizon: string;
  fogColor: string;
  sunColor: string;
  /** Suppress the atmospheric sun disk when the player is already on the Sun. */
  hideSunDisk?: boolean;
}

export interface AtmosphereSystem {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  waterMesh: THREE.Mesh;
  cloudGroup: THREE.InstancedMesh;
  updateConfig: (config: AtmosphereConfig, urbanUniforms: UrbanShaderUniforms) => void;
  setPlanetOverride: (override: PlanetAtmosphereOverride | null) => void;
  setAtmosphereVeil: (intensity: number, tintHex?: string) => void;
  setEffectiveWeather: (weather: ResolvedWeather, biomeTargets?: BiomeWeatherTargets) => void;
  getLiveWeather: () => LiveWeatherState;
  updateFrame: (
    elapsed: number,
    dt: number,
    cameraPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    waterLevel: number,
    hasWater: boolean,
    spaceFactor?: number,
    groundFloorY?: number
  ) => void;
  setCloudCount: (count: number) => void;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

/**
 * Physically-inspired Rayleigh + Henyey-Greenstein Mie Atmospheric Scattering Sky Dome:
 * - Wavelength-dependent Rayleigh extinction & optical air mass curve
 * - Dynamic Mie aerosol scattering scaled by fog, humidity & storm turbidity
 * - Flight-altitude stratospheric zenith deepening & curved horizon limb glow
 * - Opposite-sun Belt of Venus / Earth-shadow band during golden hour & twilight
 */
const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSunDir;
uniform float uSunDiskMask;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform float uNightFactor;
uniform float uSpaceFactor;
uniform float uOvercast;
uniform float uTurbidity;
uniform float uScatterStrength;
uniform float uCameraAltitude;
uniform float uLightning;
uniform float uTime;

varying vec3 vWorldDir;

float starHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 sunDir = normalize(uSunDir);
  float elev = dir.y;
  float cosTheta = clamp(dot(dir, sunDir), -1.0, 1.0);

  // Logarithmic flight-altitude atmospheric thinning (0m ground -> 50,000m+ space, zero hard skybox swaps)
  float logAlt = clamp(log(1.0 + max(0.0, uCameraAltitude) / 180.0) / log(1.0 + 50000.0 / 180.0), 0.0, 1.0);
  float altThin = clamp(mix(logAlt, uSpaceFactor, 0.5), 0.0, 1.0);

  // Optical air mass approximation along view ray
  float posElev = max(elev, 0.0);
  float airMass = 1.0 / (posElev + 0.11 * pow(posElev + 0.18, 1.25));
  float rayleighPhase = 0.75 * (1.0 + cosTheta * cosTheta);

  // Wavelength-dependent Rayleigh scattering tint (blue scatters strongly, red survives at horizon)
  vec3 betaR = vec3(0.24, 0.56, 1.0);
  vec3 rayleighTrans = exp(-betaR * clamp(airMass * 0.24, 0.0, 4.5));
  vec3 rayleighSky = mix(uHorizonColor, uZenithColor * (0.82 + 0.28 * rayleighPhase), pow(clamp(posElev, 0.0, 1.0), mix(0.46, 0.62, altThin)));
  rayleighSky += betaR * (1.0 - rayleighTrans) * 0.18 * uScatterStrength * (1.0 - uNightFactor) * (1.0 - uOvercast * 0.7);

  // Opposite-sun Belt of Venus (soft rose/violet twilight band on anti-solar horizon)
  float antiSolar = pow(max(-cosTheta, 0.0), 2.4);
  float lowSunBand = clamp(1.0 - abs(sunDir.y - 0.16) * 4.0, 0.0, 1.0) * (1.0 - uNightFactor * 0.75);
  float horizonBand = exp(-abs(elev - 0.04) * 14.0);
  rayleighSky += vec3(0.32, 0.16, 0.26) * antiSolar * lowSunBand * horizonBand * uScatterStrength * (1.0 - uOvercast * 0.8);

  // Stratospheric high-altitude zenith darkening + bright curved horizon scattering limb
  rayleighSky = mix(rayleighSky, uZenithColor * 0.22, altThin * smoothstep(0.05, 0.68, posElev) * 0.65);
  rayleighSky += vec3(0.38, 0.64, 0.98) * exp(-abs(elev) * 18.0) * altThin * 0.42 * (1.0 - uNightFactor * 0.75);

  // Overcast & storm cloud-deck dampening
  vec3 stormTint = mix(vec3(0.34, 0.38, 0.45), vec3(0.06, 0.08, 0.12), uNightFactor);
  vec3 skyCol = mix(rayleighSky, stormTint, uOvercast * 0.72 * (1.0 - uSpaceFactor));

  // Ground hemisphere reflection below horizon
  float groundT = smoothstep(0.0, -0.18, elev);
  skyCol = mix(skyCol, uGroundColor, groundT);

  // True Henyey-Greenstein Mie forward aerosol scattering + crisp solar disk
  float gBroad = mix(0.68, 0.82, clamp(uTurbidity * 0.35, 0.0, 1.0));
  float mieBroad = (1.0 - gBroad * gBroad) / (4.0 * 3.14159 * pow(max(0.05, 1.0 + gBroad * gBroad - 2.0 * gBroad * cosTheta), 1.5));
  float gTight = 0.955;
  float mieTight = (1.0 - gTight * gTight) / (4.0 * 3.14159 * pow(max(0.015, 1.0 + gTight * gTight - 2.0 * gTight * cosTheta), 1.5));
  float sunDisk = smoothstep(0.9991, 0.99975, cosTheta);

  vec3 sunTint = mix(vec3(1.0, 0.56, 0.24), vec3(1.0, 0.96, 0.88), clamp(sunDir.y * 2.5, 0.0, 1.0));
  float sunMask = (1.0 - uOvercast * 0.84) * (1.0 - smoothstep(0.05, 0.30, uSpaceFactor)) * uSunDiskMask;
  float mieGain = (0.35 + 0.65 * uScatterStrength) * (0.7 + 0.35 * uTurbidity);
  skyCol += sunTint * (
    clamp(mieBroad * 0.42, 0.0, 1.2) * mieGain * (1.0 - uNightFactor * 0.88) +
    clamp(mieTight * 0.08, 0.0, 1.8) * (1.0 - uNightFactor * 0.9) +
    sunDisk * 3.2 * (1.0 - uNightFactor)
  ) * sunMask;

  // Sheet lightning glow in storm skies
  skyCol += vec3(0.62, 0.78, 1.0) * uLightning * smoothstep(-0.05, 0.45, elev) * (1.0 - uSpaceFactor);

  // Seamless transition to deep space
  vec3 deepSpaceCol = vec3(0.008, 0.011, 0.024);
  skyCol = mix(skyCol, deepSpaceCol, uSpaceFactor);

  float starVis = max(uNightFactor * (1.0 - uOvercast * 0.85), uSpaceFactor);
  if (starVis > 0.12 && (elev > 0.02 || uSpaceFactor > 0.45)) {
    vec3 starCell = floor(dir * 280.0);
    float s = starHash(starCell);
    float twinkle = 0.78 + 0.22 * sin(uTime * 2.4 + s * 40.0);
    float elevMask = mix(smoothstep(0.02, 0.24, elev), 1.0, uSpaceFactor);
    float starMask = smoothstep(0.9942, 0.9995, s) * elevMask;
    skyCol += vec3(0.86, 0.92, 1.0) * starMask * twinkle * starVis * 1.45;
  }

  gl_FragColor = vec4(skyCol, 1.0);
}
`;

const WATER_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uWaveScale;
varying vec3 vWorldPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += (sin(wp.x * 0.045 + uTime * 0.85) * 0.25 + cos(wp.z * 0.038 - uTime * 0.7) * 0.2) * uWaveScale;
  vWorldPos = wp.xyz;

  // Subtle Planetary Horizon Curvature matching terrain/urban vertex shaders
  vec2 horizDelta = wp.xz - cameraPosition.xz;
  float horizDist = length(horizDelta);
  if (horizDist > 1680.0 && cameraPosition.y > 240.0) {
    float curveDist = horizDist - 1680.0;
    float altScale = smoothstep(240.0, 2800.0, cameraPosition.y);
    wp.y -= (curveDist * curveDist) * 0.0000048 * altScale;
  }

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uHorizonColor;
uniform vec3 uZenithColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNightFactor;
uniform float uWaveScale;
uniform float uRainIntensity;
uniform float uScatterStrength;

varying vec3 vWorldPos;

// Non-orthogonal multi-directional wave swell & analytical gradient (zero Cartesian checkerboard moiré!)
vec3 directionalWaveSum(vec2 xz, float t, float detailAtten) {
  vec2 d1 = vec2(0.932, 0.362);
  vec2 d2 = vec2(0.371, 0.928);
  vec2 d3 = vec2(-0.487, 0.873);
  vec2 d4 = vec2(-0.921, -0.389);

  float p1 = dot(xz, d1) * 0.085 + t * 0.92;
  float p2 = dot(xz, d2) * 0.135 - t * 0.78;
  float p3 = dot(xz, d3) * 0.235 + t * 1.24;
  float p4 = dot(xz, d4) * 0.390 - t * 1.55;

  float w1 = sin(p1) * 0.44;
  float w2 = sin(p2) * 0.30;
  float w3 = sin(p3) * 0.17 * detailAtten;
  float w4 = sin(p4) * 0.09 * detailAtten * detailAtten;

  vec2 grad =
    d1 * (cos(p1) * 0.085 * 0.44) +
    d2 * (cos(p2) * 0.135 * 0.30) +
    d3 * (cos(p3) * 0.235 * 0.17 * detailAtten) +
    d4 * (cos(p4) * 0.390 * 0.09 * detailAtten * detailAtten);

  return vec3(grad * 1.45, w1 + w2 + w3 + w4);
}

float waterHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 waterRainRipple(vec2 xz, float t) {
  vec2 cell = floor(xz);
  vec2 loc = fract(xz) - 0.5;
  float h = waterHash(cell);
  float phase = fract(t * (1.15 + h * 0.5) + h * 6.28);
  float d = length(loc);
  float r = phase * 0.44;
  float ring = (1.0 - smoothstep(0.0, 0.09, abs(d - r))) * (1.0 - phase);
  float wave = sin((d - r) * 34.0) * ring;
  return (d > 0.001) ? (loc / d) * wave : vec2(0.0);
}

void main() {
  vec3 toFrag = vWorldPos - cameraPosition;
  float dist = length(toFrag);
  vec3 viewDir = toFrag / max(dist, 0.001);
  vec3 V = -viewDir;

  // Smooth distance filtering eliminates all distant wave aliasing / moiré sparkles!
  float detailAtten = exp(-dist * 0.0016);
  float normalAtten = exp(-dist * 0.00085);

  vec3 wave = directionalWaveSum(vWorldPos.xz, uTime, detailAtten);
  vec2 waveGrad = wave.xy * uWaveScale * normalAtten;

  // Close-range raindrop impact ripples on ocean & river surface
  vec2 rainGrad = vec2(0.0);
  float rainFade = smoothstep(85.0, 15.0, dist);
  if (uRainIntensity > 0.08 && rainFade > 0.01) {
    rainGrad = (waterRainRipple(vWorldPos.xz * 1.45, uTime * 1.35) + waterRainRipple(vWorldPos.xz * 2.25 + 7.1, uTime * 1.65)) * uRainIntensity * rainFade * 0.14;
  }

  vec3 N = normalize(vec3(waveGrad.x + rainGrad.x, 1.0, waveGrad.y + rainGrad.y));
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);

  // Rich oceanic turquoise-to-cobalt water with sunlit subsurface scattering (never pitch-black!)
  vec3 L = normalize(uSunDir);
  float dayLight = clamp(1.0 - uNightFactor * 0.85, 0.15, 1.0);
  vec3 deepWater = mix(vec3(0.025, 0.075, 0.13), vec3(0.06, 0.24, 0.36), dayLight);
  vec3 shallowTint = mix(vec3(0.04, 0.12, 0.18), vec3(0.11, 0.44, 0.50), dayLight);
  float sss = pow(clamp(dot(V, -L + N * 0.55), 0.0, 1.0), 3.0) * 0.32 * dayLight;
  vec3 waterBody = mix(deepWater, shallowTint, clamp(0.32 + wave.z * 0.22 + sss, 0.0, 1.0)) + vec3(0.04, 0.24, 0.28) * sss;

  vec3 reflDir = reflect(-V, N);
  vec3 reflSkyFloor = max(uHorizonColor, vec3(0.18, 0.32, 0.48) * dayLight);
  vec3 skyRefl = mix(reflSkyFloor, max(uZenithColor, vec3(0.08, 0.18, 0.34) * dayLight), clamp(reflDir.y * 0.65 + 0.25, 0.0, 1.0));

  vec3 H = normalize(L + V);
  float specSharp = pow(max(dot(N, H), 0.0), mix(42.0, 175.0, detailAtten)) * (1.0 - uNightFactor * 0.85);
  float broadSpec = pow(max(dot(N, H), 0.0), 14.0) * 0.24 * dayLight;
  vec3 sunColor = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.96, 0.88), clamp(uSunDir.y * 2.5, 0.0, 1.0));

  // Animated cellular wave-crest whitecaps & shoreline surf lace
  float foamLace = sin(vWorldPos.x * 0.38 + uTime * 1.4 + wave.z * 3.2) * cos(vWorldPos.z * 0.34 - uTime * 1.1);
  float crestFoam = smoothstep(0.46, 0.84, wave.z + foamLace * 0.18) * (0.14 + 0.28 * max(0.0, uWaveScale - 0.85)) * detailAtten;
  float foam = crestFoam + length(rainGrad) * 0.14;
  vec3 col = mix(waterBody, skyRefl, clamp(0.16 + fresnel * 0.76, 0.0, 0.92));
  col += sunColor * (specSharp * 1.9 + broadSpec) + vec3(0.92, 0.97, 1.0) * foam * dayLight;

  // Flight-view Rayleigh + Mie aerial perspective over distant ocean
  float cosT = clamp(dot(viewDir, L), -1.0, 1.0);
  float mie = pow(max(0.0, cosT), 6.0) * 0.42 * uScatterStrength * (1.0 - uNightFactor * 0.85);
  float fogFactor = 1.0 - exp(-dist * uFogDensity * mix(0.95, 1.4, uScatterStrength));
  vec3 scatterCol = mix(uFogColor, uHorizonColor, 0.38 * uScatterStrength) + sunColor * mie;
  col = mix(col, scatterCol, clamp(fogFactor, 0.0, 0.96));

  gl_FragColor = vec4(col, 0.95);
}
`;

export function createAtmosphereSystem(
  scene: THREE.Scene,
  isSoftwareGl: boolean
): AtmosphereSystem {
  const group = new THREE.Group();
  group.name = 'AtmosphereSystem';

  const skyUniforms = {
    uSunDir: { value: new THREE.Vector3(0.6, 0.22, 0.75).normalize() },
    uSunDiskMask: { value: 1.0 },
    uZenithColor: { value: new THREE.Color('#1a3d7c') },
    uHorizonColor: { value: new THREE.Color('#f4a66a') },
    uGroundColor: { value: new THREE.Color('#1c2432') },
    uNightFactor: { value: 0.1 },
    uSpaceFactor: { value: 0.0 },
    uOvercast: { value: 0.0 },
    uTurbidity: { value: 1.2 },
    uScatterStrength: { value: 0.78 },
    uCameraAltitude: { value: 180.0 },
    uLightning: { value: 0.0 },
    uTime: { value: 0 },
  };
  const skyGeo = new THREE.SphereGeometry(95000, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  group.add(skyMesh);

  // Smooth Planetary Atmospheric Entry / Exit Cloud Veil Sphere
  const veilGeo = new THREE.SphereGeometry(24, 18, 12);
  const veilMat = new THREE.MeshBasicMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const veilMesh = new THREE.Mesh(veilGeo, veilMat);
  veilMesh.visible = false;
  veilMesh.renderOrder = 990;
  veilMesh.frustumCulled = false;
  group.add(veilMesh);

  // Quest 3-Safe Lighting: warm directional sun (#ffeedd) + warm HemisphereLight (#fff5e4 sky / #4a4238 ground), no real-time shadow maps
  const sunLight = new THREE.DirectionalLight('#ffe5ca', 2.55);
  sunLight.position.set(420, 260, 480);
  sunLight.castShadow = false;
  group.add(sunLight);

  const hemiLight = new THREE.HemisphereLight('#dce8f2', '#403a34', 0.86);
  group.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#8baecb', 0.34);
  rimLight.position.set(-380, 160, -420);
  group.add(rimLight);

  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.6, 0.22, 0.75).normalize() },
    uHorizonColor: { value: new THREE.Color('#f4a66a') },
    uZenithColor: { value: new THREE.Color('#1a3d7c') },
    uFogColor: { value: new THREE.Color('#c89c7e') },
    uFogDensity: { value: 0.00045 },
    uNightFactor: { value: 0.1 },
    uWaveScale: { value: 1.0 },
    uRainIntensity: { value: 0.0 },
    uScatterStrength: { value: 0.78 },
  };
  const waterGeo = new THREE.PlaneGeometry(12000, 12000, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = -2.0;
  waterMesh.renderOrder = 1;
  group.add(waterMesh);

  // ==================== REALISTIC SOFT VOLUMETRIC 3D MULTI-LAYER CLOUD SYSTEM ====================
  const MAX_CLOUDS = 165;
  const cloudGeo = createVolumetricCloudGeometry(314);
  const cloudUniforms = {
    uSunDir: { value: new THREE.Vector3(0.6, 0.22, 0.75).normalize() },
    uCloudTopColor: { value: new THREE.Color('#fffaf2') },
    uCloudBaseColor: { value: new THREE.Color('#7f94b2') },
    uFogColor: { value: new THREE.Color('#c89c7e') },
    uOpacity: { value: 0.84 },
    uNightFactor: { value: 0.1 },
  };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vColor;
      varying float vLocalY;
      void main() {
        vColor = color;
        vLocalY = position.y;
        vec4 wp = vec4(position, 1.0);
        vec3 wn = normal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * wn);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uCloudTopColor;
      uniform vec3 uCloudBaseColor;
      uniform vec3 uFogColor;
      uniform float uOpacity;
      uniform float uNightFactor;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vColor;
      varying float vLocalY;

      float cHash2(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float cNoise2(vec2 x) {
        vec2 i = floor(x);
        vec2 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(cHash2(i), cHash2(i + vec2(1.0, 0.0)), f.x),
          mix(cHash2(i + vec2(0.0, 1.0)), cHash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.001);
        vec3 L = normalize(uSunDir);

        // Fast soft wispy 2D noise puff breakup (8x fewer hashes than double 3D noise)
        float wisp = cNoise2(vWorldPos.xz * 0.015 + vWorldPos.y * 0.008);
        float ndotv = abs(dot(N, V));
        float softEdge = smoothstep(0.08, 0.70, ndotv + (wisp - 0.5) * 0.34);

        // Wrapped solar lighting + forward-scattering silver lining
        float sunWrap = clamp(dot(N, L) * 0.55 + 0.55, 0.0, 1.0);
        float forwardScatter = pow(clamp(dot(-V, L), 0.0, 1.0), 5.0) * (1.0 - uNightFactor * 0.9) * 0.55;
        float heightGrad = clamp((vLocalY + 0.35) * 0.85, 0.0, 1.0);

        vec3 baseShade = mix(uCloudBaseColor, uCloudTopColor, clamp(heightGrad * 0.62 + sunWrap * 0.48, 0.0, 1.0));
        baseShade *= mix(0.86, 1.08, vColor.r * 0.6 + wisp * 0.4);
        baseShade += uCloudTopColor * forwardScatter * (0.45 + 0.55 * (1.0 - ndotv));

        // Seamless distance horizon dissolve (and smooth close-range fade to avoid clipping seams)
        float distFade = smoothstep(2850.0, 1550.0, dist) * smoothstep(55.0, 165.0, dist);
        float fogMix = smoothstep(750.0, 2650.0, dist) * 0.72;
        vec3 col = mix(baseShade, uFogColor, fogMix);

        float alpha = uOpacity * softEdge * distFade;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const cloudGroup = new THREE.InstancedMesh(cloudGeo, cloudMat, MAX_CLOUDS);
  cloudGroup.frustumCulled = false;
  cloudGroup.renderOrder = 3;

  const cloudData: Array<{
    x: number;
    y: number;
    z: number;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
    speed: number;
    rotY: number;
    layer: 0 | 1 | 2;
  }> = [];
  let lastCloudMatrixElapsed = -999;

  const dummy = new THREE.Object3D();
  const cColor = new THREE.Color();
  for (let i = 0; i < MAX_CLOUDS; i++) {
    const layer: 0 | 1 | 2 = i < 95 ? 0 : i < 140 ? 1 : 2;
    const angle = Math.random() * Math.PI * 2;
    const radius = 140 + Math.random() * 2700;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y =
      layer === 0
        ? 300 + Math.random() * 140
        : layer === 1
          ? 490 + Math.random() * 180
          : 760 + Math.random() * 200;

    const scaleX =
      layer === 0
        ? 75 + Math.random() * 110
        : layer === 1
          ? 125 + Math.random() * 145
          : 185 + Math.random() * 190;
    const scaleY =
      layer === 0
        ? 26 + Math.random() * 34
        : layer === 1
          ? 20 + Math.random() * 24
          : 8 + Math.random() * 10;
    const scaleZ = scaleX * (0.58 + Math.random() * 0.42);
    const speed = (layer === 2 ? 7.5 : layer === 1 ? 4.4 : 2.6) + Math.random() * 2.5;
    const rotY = Math.random() * Math.PI * 2;

    cloudData.push({ x, y, z, scaleX, scaleY, scaleZ, speed, rotY, layer });
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(scaleX, scaleY, scaleZ);
    dummy.updateMatrix();
    cloudGroup.setMatrixAt(i, dummy.matrix);

    const tint = 0.88 + Math.random() * 0.12;
    cColor.setRGB(tint, tint * 0.99, tint * 0.98);
    cloudGroup.setColorAt(i, cColor);
  }
  cloudGroup.instanceMatrix.needsUpdate = true;
  if (cloudGroup.instanceColor) cloudGroup.instanceColor.needsUpdate = true;
  group.add(cloudGroup);

  // ==================== GPU PROCEDURAL PARTICLE WEATHER SYSTEM (RAIN, SNOW, FOG, SAND) ====================
  const weatherParticles = createWeatherParticleSystem(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
  );
  group.add(weatherParticles.group);

  scene.add(group);
  const fog = new THREE.FogExp2('#c89c7e', 0.00042);
  scene.fog = fog;

  const _sunVec = new THREE.Vector3();
  const _zenith = new THREE.Color();
  const _horizon = new THREE.Color();
  const _ground = new THREE.Color();
  const _fogCol = new THREE.Color();
  const _sunCol = new THREE.Color();
  const _hemiSky = new THREE.Color();
  const _hemiGnd = new THREE.Color();
  const _cloudTint = new THREE.Color();
  const _tmpCol = new THREE.Color();
  const _tmpColB = new THREE.Color();

  let currentCloudsEnabled = true;
  let currentWaterEnabled = true;
  let activeCloudCount = 125;
  let baseFogDensity = 0.00036;
  let baseSunIntensity = 2.4;
  let baseHemiIntensity = 1.05;
  let baseScatterStrength = 0.78;
  let planetOverride: PlanetAtmosphereOverride | null = null;
  let lastConfig: AtmosphereConfig | null = null;
  let lastUniforms: UrbanShaderUniforms | null = null;
  let effectiveWeather: ResolvedWeather = 'partly-cloudy';
  let veilIntensity = 0;
  let lightningFlash = 0;
  let nextLightningAt = 4.0;
  let lastLiveWeather: LiveWeatherState = {
    rain: 0,
    storm: 0,
    snow: 0,
    fog: 0.14,
    sand: 0,
    wetness: 0.08,
    snowCover: 0,
  };

  const defaultTargetsForWeather = (w: ResolvedWeather): BiomeWeatherTargets => {
    switch (w) {
      case 'clear':
        return { rain: 0, storm: 0, snow: 0, fog: 0.04, sand: 0, wetness: 0.0, snowCover: 0, windStrength: 0.6 };
      case 'partly-cloudy':
        return { rain: 0, storm: 0, snow: 0, fog: 0.16, sand: 0, wetness: 0.08, snowCover: 0, windStrength: 0.9 };
      case 'overcast':
        return { rain: 0, storm: 0, snow: 0, fog: 0.42, sand: 0, wetness: 0.34, snowCover: 0, windStrength: 1.15 };
      case 'fog':
        return { rain: 0, storm: 0, snow: 0, fog: 0.96, sand: 0, wetness: 0.58, snowCover: 0, windStrength: 0.55, fogTintHex: '#d4e0eb' };
      case 'rain':
        return { rain: 0.84, storm: 0.12, snow: 0, fog: 0.52, sand: 0, wetness: 0.92, snowCover: 0, windStrength: 1.35, fogTintHex: '#8da0b5' };
      case 'storm':
        return { rain: 1.0, storm: 1.0, snow: 0, fog: 0.72, sand: 0, wetness: 1.0, snowCover: 0, windStrength: 2.35, fogTintHex: '#596b80' };
      case 'snow':
        return { rain: 0, storm: 0, snow: 0.92, fog: 0.48, sand: 0, wetness: 0.25, snowCover: 0.9, windStrength: 1.1, fogTintHex: '#dde7f2' };
      case 'sandstorm':
        return { rain: 0, storm: 0, snow: 0, fog: 0.58, sand: 0.95, wetness: 0.0, snowCover: 0, windStrength: 2.4, fogTintHex: '#d9ae72' };
    }
  };

  const applyWeatherVisuals = () => {
    const isStorm = effectiveWeather === 'storm';
    const isRain = effectiveWeather === 'rain';
    const isFog = effectiveWeather === 'fog';
    const isOvercast = effectiveWeather === 'overcast';
    const isSnow = effectiveWeather === 'snow';
    const isSand = effectiveWeather === 'sandstorm';
    const isClear = effectiveWeather === 'clear';

    const overcastAmt = isStorm
      ? 0.96
      : isRain
        ? 0.78
        : isFog
          ? 0.62
          : isOvercast || isSnow
            ? 0.66
            : isSand
              ? 0.54
              : isClear
                ? 0.0
                : 0.14;
    skyUniforms.uOvercast.value = overcastAmt;
    skyUniforms.uTurbidity.value = isSand
      ? 3.2
      : isFog
        ? 2.8
        : isStorm || isRain
          ? 2.2
          : isSnow
            ? 1.9
            : isClear
              ? 0.85
              : 1.35;
    waterUniforms.uWaveScale.value = isStorm ? 2.15 : isRain ? 1.48 : isOvercast ? 1.2 : 1.0;

    const nightF = skyUniforms.uNightFactor.value;
    cloudUniforms.uNightFactor.value = nightF;
    cloudUniforms.uSunDir.value.copy(_sunVec);
    cloudUniforms.uFogColor.value.copy(_fogCol);
    if (isStorm) {
      _cloudTint.set('#5b6a80').lerp(_tmpCol.set('#1e293b'), nightF);
      cloudUniforms.uCloudTopColor.value.copy(_cloudTint).multiplyScalar(1.12);
      cloudUniforms.uCloudBaseColor.value.set('#283344').lerp(_tmpCol.set('#0f172a'), nightF);
      cloudUniforms.uOpacity.value = 0.9;
    } else if (isRain || isOvercast) {
      _cloudTint.set('#9aa8bc').lerp(_tmpCol.set('#283344'), nightF);
      cloudUniforms.uCloudTopColor.value.copy(_cloudTint).multiplyScalar(1.08);
      cloudUniforms.uCloudBaseColor.value.set('#55657c').lerp(_tmpCol.set('#151f30'), nightF);
      cloudUniforms.uOpacity.value = 0.84;
    } else if (isFog) {
      _cloudTint.set('#dce5f0').lerp(_tmpCol.set('#334155'), nightF);
      cloudUniforms.uCloudTopColor.value.copy(_cloudTint);
      cloudUniforms.uCloudBaseColor.value.set('#9bb0c7').lerp(_tmpCol.set('#1e293b'), nightF);
      cloudUniforms.uOpacity.value = 0.74;
    } else if (isSand) {
      _cloudTint.set('#e5c393').lerp(_tmpCol.set('#4a3c28'), nightF);
      cloudUniforms.uCloudTopColor.value.copy(_cloudTint);
      cloudUniforms.uCloudBaseColor.value.set('#a8865c').lerp(_tmpCol.set('#292014'), nightF);
      cloudUniforms.uOpacity.value = 0.7;
    } else {
      _cloudTint.copy(_horizon).lerp(_tmpCol.set('#ffffff'), 0.72 * (1 - nightF));
      cloudUniforms.uCloudTopColor.value.copy(_cloudTint);
      cloudUniforms.uCloudBaseColor.value
        .copy(_zenith)
        .lerp(_tmpCol.set('#8ea5c4'), 0.62 * (1 - nightF))
        .lerp(_tmpColB.set('#10192b'), nightF);
      cloudUniforms.uOpacity.value = THREE.MathUtils.lerp(0.82, 0.34, nightF);
    }
  };

  const updateConfig = (config: AtmosphereConfig, urbanUniforms: UrbanShaderUniforms) => {
    lastConfig = config;
    lastUniforms = urbanUniforms;
    currentCloudsEnabled = config.cloudsEnabled;
    currentWaterEnabled = config.waterEnabled;
    if (config.weather !== 'auto') {
      effectiveWeather = config.weather;
      weatherParticles.setTargets(defaultTargetsForWeather(config.weather));
    }

    const scatter = THREE.MathUtils.clamp(config.scatteringIntensity ?? 0.78, 0, 1);
    skyUniforms.uScatterStrength.value = scatter;
    waterUniforms.uScatterStrength.value = scatter;
    urbanUniforms.uUfScatterStrength.value = scatter;

    const elevRad = THREE.MathUtils.degToRad(config.sunElevation);
    const azimRad = THREE.MathUtils.degToRad(config.sunAzimuth);
    _sunVec
      .set(
        Math.cos(elevRad) * Math.sin(azimRad),
        Math.sin(elevRad),
        Math.cos(elevRad) * Math.cos(azimRad)
      )
      .normalize();

    const nightFactor = THREE.MathUtils.clamp(
      THREE.MathUtils.mapLinear(config.sunElevation, 8, -4, 0, 1),
      0,
      1
    );
    const goldenFactor = THREE.MathUtils.clamp(1.0 - Math.abs(config.sunElevation - 10) / 18, 0, 1);

    if (planetOverride) {
      _zenith.set(planetOverride.skyZenith);
      _horizon.set(planetOverride.skyHorizon);
      _ground.set(planetOverride.fogColor).multiplyScalar(0.5);
      _fogCol.set(planetOverride.fogColor);
      _sunCol.set(planetOverride.sunColor);
    } else {
      _zenith.set('#1c5bb5');
      _zenith.lerp(_tmpCol.set('#1d3a75'), goldenFactor * 0.75);
      _zenith.lerp(_tmpCol.set('#040814'), nightFactor);

      _horizon.set('#a8d1f2');
      _horizon.lerp(_tmpCol.set('#f49f5e'), goldenFactor * 0.92);
      _horizon.lerp(_tmpCol.set('#0d1629'), nightFactor);

      _ground.set('#384454');
      _ground.lerp(_tmpCol.set('#2d252b'), goldenFactor * 0.7);
      _ground.lerp(_tmpCol.set('#060911'), nightFactor);

      _fogCol.copy(_horizon).lerp(_zenith, 0.16);
      if (effectiveWeather === 'sandstorm') {
        _fogCol.lerp(_tmpCol.set('#d2a467'), 0.72);
      } else if (effectiveWeather === 'storm' || effectiveWeather === 'rain') {
        _fogCol.lerp(_tmpCol.set('#475569'), 0.64);
      } else if (effectiveWeather === 'fog') {
        _fogCol.lerp(_tmpCol.set('#c8d5e3'), 0.68);
      } else if (effectiveWeather === 'snow') {
        _fogCol.lerp(_tmpCol.set('#cbd5e1'), 0.58);
      }

      _sunCol.set('#ffeedd');
      _sunCol.lerp(_tmpCol.set('#ffb56b'), goldenFactor * 0.72);
      _sunCol.lerp(_tmpCol.set('#3b5a94'), nightFactor);
    }

    _hemiSky.set('#fff5e4').lerp(_zenith, 0.22).lerp(_tmpCol.set('#1a2844'), nightFactor);
    _hemiGnd.set('#4a4238').lerp(_ground, 0.25).lerp(_tmpCol.set('#0b0f19'), nightFactor);

    skyUniforms.uSunDir.value.copy(_sunVec);
    skyUniforms.uSunDiskMask.value = planetOverride?.hideSunDisk ? 0 : 1;
    skyUniforms.uZenithColor.value.copy(_zenith);
    skyUniforms.uHorizonColor.value.copy(_horizon);
    skyUniforms.uGroundColor.value.copy(_ground);
    skyUniforms.uNightFactor.value = planetOverride ? 0.25 : nightFactor;

    waterUniforms.uSunDir.value.copy(_sunVec);
    waterUniforms.uZenithColor.value.copy(_zenith);
    waterUniforms.uHorizonColor.value.copy(_horizon);
    waterUniforms.uFogColor.value.copy(_fogCol);
    waterUniforms.uNightFactor.value = nightFactor;

    const weatherFogMult =
      effectiveWeather === 'fog'
        ? 2.55
        : effectiveWeather === 'sandstorm'
          ? 2.25
          : effectiveWeather === 'storm'
            ? 2.0
            : effectiveWeather === 'rain' || effectiveWeather === 'snow'
              ? 1.58
              : effectiveWeather === 'overcast'
                ? 1.28
                : effectiveWeather === 'clear'
                  ? 0.72
                  : 1.0;

    baseFogDensity = THREE.MathUtils.lerp(0.00014, 0.00062, config.hazeDensity) * weatherFogMult;
    fog.color.copy(_fogCol);
    fog.density = baseFogDensity;
    waterUniforms.uFogDensity.value = baseFogDensity;

    const sunWeatherDim =
      effectiveWeather === 'storm'
        ? 0.45
        : effectiveWeather === 'rain' || effectiveWeather === 'overcast'
          ? 0.65
          : effectiveWeather === 'fog'
            ? 0.72
            : effectiveWeather === 'snow'
              ? 0.75
              : 1.0;

    baseScatterStrength = scatter;
    sunLight.position.copy(_sunVec).multiplyScalar(750);
    sunLight.color.copy(_sunCol);
    baseSunIntensity =
      THREE.MathUtils.lerp(2.55, 0.45, planetOverride ? 0.1 : nightFactor) * sunWeatherDim;
    sunLight.intensity = baseSunIntensity;

    hemiLight.color.copy(_hemiSky);
    hemiLight.groundColor.copy(_hemiGnd);
    baseHemiIntensity = THREE.MathUtils.lerp(0.9, 0.34, planetOverride ? 0.15 : nightFactor);
    hemiLight.intensity = baseHemiIntensity;

    rimLight.intensity = THREE.MathUtils.lerp(0.36, 0.18, nightFactor);

    urbanUniforms.uUfSunDir.value.copy(_sunVec);
    urbanUniforms.uUfSkyHorizon.value.copy(_horizon);
    urbanUniforms.uUfSkyZenith.value.copy(_zenith);
    urbanUniforms.uUfNightFactor.value = nightFactor;
    urbanUniforms.uUfFogColor.value.copy(_fogCol);
    urbanUniforms.uUfFogDensity.value = baseFogDensity;

    applyWeatherVisuals();
  };

  const setEffectiveWeather = (weather: ResolvedWeather, biomeTargets?: BiomeWeatherTargets) => {
    const targets = biomeTargets ?? defaultTargetsForWeather(weather);
    weatherParticles.setTargets(targets);
    if (effectiveWeather === weather) return;
    effectiveWeather = weather;
    if (lastConfig && lastUniforms) {
      updateConfig(lastConfig, lastUniforms);
    } else {
      applyWeatherVisuals();
    }
  };

  const setPlanetOverride = (override: PlanetAtmosphereOverride | null) => {
    planetOverride = override;
    if (lastConfig && lastUniforms) {
      updateConfig(lastConfig, lastUniforms);
    }
  };

  const setAtmosphereVeil = (intensity: number, tintHex?: string) => {
    veilIntensity = THREE.MathUtils.clamp(intensity, 0, 1);
    if (tintHex) veilMat.color.set(tintHex);
    veilMat.opacity = veilIntensity * 0.94;
    veilMesh.visible = veilIntensity > 0.01;
  };

  const _camDummy = new THREE.Object3D();

  const updateFrame = (
    elapsed: number,
    dt: number,
    cameraPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    waterLevel: number,
    hasWater: boolean,
    spaceFactor = 0,
    groundFloorY = 0
  ) => {
    // Continuous logarithmic altitude curve (0m ground -> 50,000m+ space)
    const camAlt = Math.max(0, cameraPos.y);
    const logAltCurve = THREE.MathUtils.clamp(
      Math.log10(1 + camAlt / 180) / Math.log10(1 + 50000 / 180),
      0,
      1
    );
    const smoothSpace = THREE.MathUtils.clamp(Math.max(spaceFactor, Math.pow(logAltCurve, 1.4)), 0, 1);

    skyMesh.position.copy(cameraPos);
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uSpaceFactor.value = smoothSpace;
    skyUniforms.uCameraAltitude.value = camAlt;

    // Smoothly interpolate Rayleigh/Mie sky scattering & sun/hemisphere intensity across logarithmic altitude curve
    const altScatter = baseScatterStrength * (1.0 - smoothSpace * 0.88);
    skyUniforms.uScatterStrength.value = altScatter;
    waterUniforms.uScatterStrength.value = altScatter;

    const spaceSunBoost = THREE.MathUtils.lerp(1.0, 1.18, smoothSpace);
    const spaceHemiAtten = THREE.MathUtils.lerp(1.0, 0.32, smoothSpace);
    hemiLight.intensity = baseHemiIntensity * spaceHemiAtten;

    if (veilMesh.visible) {
      veilMesh.position.copy(cameraPos);
    }

    // Dynamic thunderstorm sheet lightning!
    if (effectiveWeather === 'storm' && smoothSpace < 0.4 && !planetOverride) {
      if (elapsed >= nextLightningAt) {
        lightningFlash = 0.85 + Math.random() * 0.35;
        nextLightningAt = elapsed + 3.2 + Math.random() * 5.8;
      }
      lightningFlash = Math.max(0, lightningFlash - 0.08);
      skyUniforms.uLightning.value = lightningFlash;
      sunLight.intensity = baseSunIntensity * spaceSunBoost + lightningFlash * 2.6;
    } else {
      lightningFlash = 0;
      skyUniforms.uLightning.value = 0;
      sunLight.intensity = baseSunIntensity * spaceSunBoost;
    }

    // Update GPU Procedural Particle Weather System (Rain, Snow, Volumetric Fog, Sand)
    lastLiveWeather = weatherParticles.update(
      elapsed,
      dt,
      cameraPos,
      playerVelocity,
      _sunVec,
      _horizon,
      _zenith,
      skyUniforms.uNightFactor.value,
      lightningFlash,
      smoothSpace,
      groundFloorY
    );

    // Smoothly interpolate scene.fog density across the logarithmic altitude curve (0m -> 50,000m+ space)
    const veilFogBoost = 1 + veilIntensity * 4.5;
    const logFogAtten = Math.pow(1 - logAltCurve, 2.35);
    const dynamicFogDensity =
      baseFogDensity * (0.82 + lastLiveWeather.fog * 0.72) * logFogAtten * veilFogBoost;
    fog.density = dynamicFogDensity;
    waterUniforms.uFogDensity.value = dynamicFogDensity;
    waterUniforms.uRainIntensity.value = lastLiveWeather.rain;

    if (lastUniforms) {
      lastUniforms.uUfWetness.value = lastLiveWeather.wetness;
      lastUniforms.uUfRainIntensity.value = lastLiveWeather.rain;
      lastUniforms.uUfSnowCover.value = lastLiveWeather.snowCover;
      lastUniforms.uUfFogDensity.value = dynamicFogDensity;
      lastUniforms.uUfScatterStrength.value = altScatter;
      lastUniforms.uUfSpaceFactor.value = smoothSpace;
    }

    waterMesh.visible = currentWaterEnabled && hasWater && smoothSpace < 0.88 && !planetOverride;
    skyMesh.visible = smoothSpace < 0.72;
    waterMesh.position.set(cameraPos.x, waterLevel, cameraPos.z);
    waterUniforms.uTime.value = elapsed;

    // Multi-Layer Volumetric 3D Clouds
    const cloudFactor =
      effectiveWeather === 'clear'
        ? 0.22
        : effectiveWeather === 'partly-cloudy'
          ? 0.68
          : 1.0;
    const desiredClouds = Math.min(MAX_CLOUDS, Math.max(12, Math.round(activeCloudCount * cloudFactor)));
    const cloudYShift =
      effectiveWeather === 'storm' || effectiveWeather === 'rain'
        ? -75
        : effectiveWeather === 'overcast' || effectiveWeather === 'fog'
          ? -55
          : 0;

    cloudGroup.visible = currentCloudsEnabled && spaceFactor < 0.75;
    if (cloudGroup.visible && (elapsed - lastCloudMatrixElapsed >= 0.05 || lastCloudMatrixElapsed > elapsed)) {
      lastCloudMatrixElapsed = elapsed;
      cloudGroup.count = desiredClouds;
      const windMult = effectiveWeather === 'storm' ? 2.4 : effectiveWeather === 'rain' ? 1.6 : 1.0;
      for (let i = 0; i < desiredClouds; i++) {
        const c = cloudData[i];
        let cx = c.x + elapsed * c.speed * windMult;
        cx = ((((cx - cameraPos.x + 2800) % 5600) + 5600) % 5600) - 2800 + cameraPos.x;
        const cz = ((((c.z - cameraPos.z + 2800) % 5600) + 5600) % 5600) - 2800 + cameraPos.z;
        const thickness = effectiveWeather === 'storm' || effectiveWeather === 'overcast' ? 1.38 : 1.0;
        _camDummy.position.set(cx, c.y + cloudYShift, cz);
        _camDummy.rotation.set(0, c.rotY, 0);
        _camDummy.scale.set(c.scaleX * thickness, c.scaleY * thickness, c.scaleZ * thickness);
        _camDummy.updateMatrix();
        cloudGroup.setMatrixAt(i, _camDummy.matrix);
      }
      cloudGroup.instanceMatrix.needsUpdate = true;
    }
  };

  const setCloudCount = (count: number) => {
    activeCloudCount = Math.min(MAX_CLOUDS, Math.max(24, count));
  };

  const dispose = () => {
    skyGeo.dispose();
    skyMat.dispose();
    veilGeo.dispose();
    veilMat.dispose();
    waterGeo.dispose();
    waterMat.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    weatherParticles.dispose();
    scene.remove(group);
  };

  return {
    group,
    sunLight,
    hemiLight,
    rimLight,
    waterMesh,
    cloudGroup,
    updateConfig,
    setPlanetOverride,
    setAtmosphereVeil,
    setEffectiveWeather,
    getLiveWeather: () => lastLiveWeather,
    updateFrame,
    setCloudCount,
    dispose,
  };
}

import * as THREE from 'three';
import type { AtmosphereConfig, TimeOfDayPreset, WeatherPreset } from '../types';
import { REFLECTION_LAYER } from './planarReflection';
import { WaterSurface, waveUniforms } from './waterSurface';
import { applyGradeLook, coreUniforms, setCoreColor, type GradeLook } from './renderCore';
import {
  CLOUD_FRAGMENT_SHADER,
  CLOUD_VERTEX_SHADER,
  SKY_FRAGMENT_SHADER,
  SKY_VERTEX_SHADER,
  WATER_FRAGMENT_SHADER,
  WATER_VERTEX_SHADER,
} from './skyShaders';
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
  /** 0 for airless bodies; omitted uses the weather's own cover. */
  cloudCover?: number;
  /** No air to scatter light: the sky stays black right down to the horizon. */
  airless?: boolean;
  /** Haze: density at the ground, thinning with height, density of the whole column, metres to where the ground dissolves. */
  fog?: readonly [number, number, number, number];
  /** Degrees the sun stands above the horizon; omitted, it is mid-morning. */
  sunHeight?: number;
}

export interface AtmosphereSystem {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  /** Towards the sun by day, the moon by night. */
  keyLightDir: THREE.Vector3;
  /** Towards the sun itself, wherever it stands. */
  sunDir: THREE.Vector3;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  waterMesh: THREE.Mesh;
  waves: WaterSurface;
  cloudGroup: THREE.InstancedMesh;
  updateConfig: (config: AtmosphereConfig, urbanUniforms: UrbanShaderUniforms) => void;
  setLook: (look: GradeLook) => void;
  /** Increments whenever sky lighting changes enough to need a new environment map. */
  getEnvironmentVersion: () => number;
  /** Renders the live sky, minus the sun disk, into a prefiltered environment map. */
  captureEnvironment: (pmrem: THREE.PMREMGenerator) => THREE.WebGLRenderTarget;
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
  /** Raw sunlight and nothing else, for objects beyond the air. Call after `updateFrame`. */
  lightSpace: (eye: THREE.Vector3, toSun: THREE.Vector3) => void;
  setCloudCount: (count: number) => void;
  dispose: () => void;
}

export function createAtmosphereSystem(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  urban: UrbanShaderUniforms,
  waterBedAt: (x: number, z: number) => number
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
    uCloudCover: { value: 0.45 },
    uAirBlue: { value: 1 },
    uAir: { value: 1 },
    uCloudLit: { value: new THREE.Color('#ffffff') },
    uCloudShade: { value: new THREE.Color('#8194ad') },
    uNoise: urban.tfNoise,
    uCapture: { value: 0 },
    ...coreUniforms,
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
  const captureGeo = new THREE.SphereGeometry(10, 32, 20);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  skyMesh.layers.enable(REFLECTION_LAYER);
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
  sunLight.layers.enable(REFLECTION_LAYER);
  group.add(sunLight);

  const hemiLight = new THREE.HemisphereLight('#dce8f2', '#403a34', 0.86);
  hemiLight.layers.enable(REFLECTION_LAYER);
  group.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#8baecb', 0.34);
  // The mirror pass must see every light, or each material compiles a second variant for it.
  rimLight.layers.enable(REFLECTION_LAYER);
  rimLight.position.set(-380, 160, -420);
  group.add(rimLight);

  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.6, 0.22, 0.75).normalize() },
    uHorizonColor: { value: new THREE.Color('#f4a66a') },
    uZenithColor: { value: new THREE.Color('#1a3d7c') },
    uSunColor: { value: new THREE.Color('#ffe5ca') },
    uNightFactor: { value: 0.1 },
    uWaveScale: { value: 1.0 },
    uRainIntensity: { value: 0.0 },
    tfNoise: urban.tfNoise,
    tfReflMap: urban.tfReflMap,
    tfReflMatrix: urban.tfReflMatrix,
    tfReflPlane: urban.tfReflPlane,
    ...coreUniforms,
    ...waveUniforms,
    uPatch: { value: 0 },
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
  const waves = new WaterSurface(waterMat, waterBedAt);
  group.add(waves.group);

  // Fly-through cumulus: each cloud is a cluster of soft puffs with a flat, shaded base.
  const PUFFS = 7;
  const MAX_CLOUDS = 60;
  const cloudGeo = new THREE.PlaneGeometry(2, 2) as THREE.BufferGeometry;
  const puffData = new Float32Array(MAX_CLOUDS * PUFFS * 4);
  const cloudUniforms = {
    uSunDir: skyUniforms.uSunDir,
    uCloudTopColor: { value: new THREE.Color('#fffaf2') },
    uCloudBaseColor: { value: new THREE.Color('#7f94b2') },
    uOpacity: { value: 0.84 },
    uNightFactor: skyUniforms.uNightFactor,
    uNoise: urban.tfNoise,
    ...coreUniforms,
  };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: CLOUD_VERTEX_SHADER,
    fragmentShader: CLOUD_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cloudGroup = new THREE.InstancedMesh(cloudGeo, cloudMat, MAX_CLOUDS * PUFFS);
  cloudGroup.name = 'CumulusPuffs';
  cloudGroup.frustumCulled = false;
  cloudGroup.renderOrder = 3;
  const CLOUD_SPAN = 6400;
  const cloudData = Array.from({ length: MAX_CLOUDS }, (_, i) => ({
    x: Math.random() * CLOUD_SPAN,
    z: Math.random() * CLOUD_SPAN,
    y: 560 + Math.random() * 420,
    speed: 3 + Math.random() * 3,
    puffs: Array.from({ length: PUFFS }, (_unused, k) => {
      const spread = 70 + Math.random() * 90;
      const angle = Math.random() * Math.PI * 2;
      const reach = k === 0 ? 0 : (0.35 + Math.random() * 0.75) * spread * 1.6;
      const lift = k === 0 ? 0.55 : Math.random() * 0.9 * (1 - reach / (spread * 2.4));
      puffData.set([Math.random(), Math.random(), lift, 0.75 + Math.random() * 0.25], (i * PUFFS + k) * 4);
      return { dx: Math.cos(angle) * reach, dz: Math.sin(angle) * reach, dy: lift * 75, sx: spread * (1.35 - reach / (spread * 3.2)), sy: spread * (0.62 + lift * 0.25) };
    }),
  }));
  cloudGeo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(puffData, 4));
  let lastCloudMatrixElapsed = -999;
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
  let activeCloudCount = 40;
  let baseFogDensity = 0.00036;
  let baseSunIntensity = 2.4;
  let baseRimIntensity = 0.34;
  let baseHemiIntensity = 1.05;
  let baseScatterStrength = 0.78;
  let planetOverride: PlanetAtmosphereOverride | null = null;
  let lastConfig: AtmosphereConfig | null = null;
  let lastUniforms: UrbanShaderUniforms | null = null;
  let effectiveWeather: ResolvedWeather = 'partly-cloudy';
  let veilIntensity = 0;
  let lightningFlash = 0;
  let environmentVersion = 0;
  let look: GradeLook = 'cinematic';
  let hazeStrength = 0.4;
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
    skyUniforms.uOvercast.value = planetOverride ? 0 : overcastAmt;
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
    // Moonlit cloud is dim; the palette above is authored as if fully lit.
    cloudUniforms.uCloudTopColor.value.multiplyScalar(THREE.MathUtils.lerp(1.05, 0.10, nightF));
    cloudUniforms.uCloudBaseColor.value.multiplyScalar(THREE.MathUtils.lerp(0.8, 0.10, nightF));
    cloudUniforms.uCloudBaseColor.value.lerp(_fogCol, 0.55);
    skyUniforms.uAirBlue.value = planetOverride ? 0 : 1;
    skyUniforms.uAir.value = planetOverride?.airless ? 0 : 1;
    if (planetOverride) {
      // Foreign clouds take the colour of the air they hang in.
      cloudUniforms.uCloudTopColor.value.copy(_horizon).multiplyScalar(1.12);
      cloudUniforms.uCloudBaseColor.value.copy(_horizon).lerp(_zenith, 0.6);
    }
    skyUniforms.uCloudLit.value.copy(cloudUniforms.uCloudTopColor.value);
    skyUniforms.uCloudShade.value.copy(cloudUniforms.uCloudBaseColor.value);
    skyUniforms.uCloudCover.value = !currentCloudsEnabled ? 0 : planetOverride?.cloudCover !== undefined ? planetOverride.cloudCover : isClear ? 0.24 : isStorm || isRain || isOvercast || isSnow ? 0.86 : isFog || isSand ? 0.55 : 0.47;
    environmentVersion++;
  };

  const keyLightDir = new THREE.Vector3(0, 1, 0);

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
    urbanUniforms.uUfScatterStrength.value = scatter;

    // Other worlds are always met in raking daylight, coming from behind the visitor's shoulder.
    const elevation = planetOverride ? planetOverride.sunHeight ?? 27 : config.sunElevation;
    const elevRad = THREE.MathUtils.degToRad(elevation);
    const azimRad = THREE.MathUtils.degToRad(planetOverride ? 62 : config.sunAzimuth);
    _sunVec
      .set(
        Math.cos(elevRad) * Math.sin(azimRad),
        Math.sin(elevRad),
        Math.cos(elevRad) * Math.cos(azimRad)
      )
      .normalize();

    const nightFactor = THREE.MathUtils.clamp(
      THREE.MathUtils.mapLinear(elevation, 8, -4, 0, 1),
      0,
      1
    );
    // Cloud hides the low sun, so grey weather keeps only a hint of the gold.
    const overcast = ['rain', 'storm', 'fog', 'snow', 'overcast'].includes(effectiveWeather);
    const goldenFactor = THREE.MathUtils.clamp(1.0 - Math.abs(elevation - 10) / 18, 0, 1) * (overcast ? 0.22 : 1);

    if (planetOverride) {
      _zenith.set(planetOverride.skyZenith);
      _horizon.set(planetOverride.skyHorizon);
      _ground.set(planetOverride.fogColor).multiplyScalar(0.5);
      _fogCol.set(planetOverride.fogColor);
      _sunCol.set(planetOverride.sunColor);
      // Toward evening the air overhead goes dark first, and what light is left is warm.
      const late = planetOverride.airless ? 0 : 1 - THREE.MathUtils.smoothstep(elevation, 3, 17);
      _zenith.multiplyScalar(1 - 0.84 * late);
      _horizon.multiplyScalar(1 - 0.5 * late).lerp(_tmpCol.set('#c8643a'), 0.24 * late);
      _fogCol.multiplyScalar(1 - 0.66 * late);
      _ground.multiplyScalar(1 - 0.6 * late);
      _sunCol.lerp(_tmpCol.set('#ff9a4e'), 0.6 * late);
    } else {
      _zenith.set('#1c5bb5');
      _zenith.lerp(_tmpCol.set('#27528f'), goldenFactor * 0.75);
      _zenith.lerp(_tmpCol.set('#0a1530'), nightFactor);

      _horizon.set('#a8d1f2');
      _horizon.lerp(_tmpCol.set('#e9b184'), goldenFactor * 0.85);
      _horizon.lerp(_tmpCol.set('#24344f'), nightFactor);

      _ground.set('#5c5850');
      _ground.lerp(_tmpCol.set('#4c4038'), goldenFactor * 0.7);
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
      _sunCol.lerp(_tmpCol.set('#7f9cd0'), nightFactor);
    }

    _hemiSky.set('#fff5e4').lerp(_zenith, 0.12).lerp(_tmpCol.set('#5870a0'), nightFactor);
    _hemiGnd.set('#8a7f70').lerp(_ground, 0.25).lerp(_tmpCol.set('#57493c'), nightFactor);

    skyUniforms.uSunDir.value.copy(_sunVec);
    skyUniforms.uSunDiskMask.value = 1;
    skyUniforms.uZenithColor.value.copy(_zenith);
    skyUniforms.uHorizonColor.value.copy(_horizon);
    skyUniforms.uGroundColor.value.copy(_ground);
    skyUniforms.uNightFactor.value = nightFactor;

    waterUniforms.uSunDir.value.copy(_sunVec);
    waterUniforms.uZenithColor.value.copy(_zenith);
    waterUniforms.uHorizonColor.value.copy(_horizon);
    waterUniforms.uSunColor.value.copy(_sunCol);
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
    hazeStrength = config.hazeDensity * weatherFogMult;
    urbanUniforms.tfReflPlane.value.y = 0;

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
    // After dark the key light is the moon the sky draws, never a sun below the ground.
    if (nightFactor > 0.6 && !planetOverride) keyLightDir.set(-_sunVec.x, 0.62, -_sunVec.z).normalize();
    else keyLightDir.copy(_sunVec).setY(Math.max(_sunVec.y, 0.06)).normalize();
    sunLight.position.copy(keyLightDir).multiplyScalar(750);
    sunLight.color.copy(_sunCol);
    baseSunIntensity =
      THREE.MathUtils.lerp(3.0, 0.85, nightFactor) * sunWeatherDim;
    sunLight.intensity = baseSunIntensity;

    hemiLight.color.copy(_hemiSky);
    hemiLight.groundColor.copy(_hemiGnd);
    baseHemiIntensity = planetOverride?.airless ? 0.16 : THREE.MathUtils.lerp(planetOverride ? 0.95 : 1.55, 3.2, nightFactor);
    hemiLight.intensity = baseHemiIntensity;

    baseRimIntensity = planetOverride?.airless ? 0 : THREE.MathUtils.lerp(0.36, 0.18, nightFactor);

    urbanUniforms.uUfSunDir.value.copy(_sunVec);
    urbanUniforms.uUfSkyHorizon.value.copy(_horizon);
    urbanUniforms.uUfSkyZenith.value.copy(_zenith);
    urbanUniforms.uUfNightFactor.value = nightFactor;

    // Haze is lit by the same sky it hides, with sunlight scattered forward through it.
    const gloom = skyUniforms.uOvercast.value;
    setCoreColor(coreUniforms.tfHazeLow, _tmpCol.copy(_fogCol).lerp(_horizon, 0.35), THREE.MathUtils.lerp(0.92, 1.25, nightFactor));
    setCoreColor(coreUniforms.tfHazeHigh, _tmpCol.copy(_zenith).lerp(_fogCol, 0.35 + gloom * 0.5));
    setCoreColor(coreUniforms.tfSunColor, _sunCol, (1 - nightFactor * 0.96) * (1 - gloom * 0.75));
    Object.assign(coreUniforms.tfSun.value, { x: _sunVec.x, y: _sunVec.y, z: _sunVec.z, w: scatter * 1.1 });
    applyGradeLook(look, nightFactor, goldenFactor, gloom);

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

  const _cloudMatrix = new THREE.Matrix4();
  const puffSource = puffData.slice();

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
    const beyond = spaceFactor >= 1;
    const camAlt = beyond ? 60_000 : Math.max(0, cameraPos.y);
    const logAltCurve = THREE.MathUtils.clamp(
      Math.log10(1 + camAlt / 180) / Math.log10(1 + 50000 / 180),
      0,
      1
    );
    // The sky only turns black, and the stars only come out, just below the edge of space.
    const smoothSpace = beyond ? 1 : planetOverride ? 0 : THREE.MathUtils.smoothstep(camAlt, 2280, 2580);
    rimLight.intensity = baseRimIntensity;
    sunLight.shadow.intensity = 1;

    skyMesh.position.copy(cameraPos);
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uSpaceFactor.value = smoothSpace;
    skyUniforms.uCameraAltitude.value = camAlt;

    // Smoothly interpolate Rayleigh/Mie sky scattering & sun/hemisphere intensity across logarithmic altitude curve
    const altScatter = baseScatterStrength * (1.0 - smoothSpace * 0.88);
    skyUniforms.uScatterStrength.value = altScatter;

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
    waterUniforms.uRainIntensity.value = lastLiveWeather.rain;

    // Ground fog hugs the streets and pools in valleys; aerial haze fills the whole column.
    const pooled = Math.max(0, lastLiveWeather.fog - 0.2) + lastLiveWeather.sand * 0.6;
    const thinning = logFogAtten * veilFogBoost;
    Object.assign(coreUniforms.tfFog.value, {
      x: (0.00005 + hazeStrength * 0.00042 + pooled * 0.0032) * thinning,
      y: THREE.MathUtils.lerp(0.0062, 0.017, Math.min(1, pooled * 1.4)),
      z: groundFloorY,
      w: (0.00002 + hazeStrength * 0.00009 + pooled * 0.0003 + lastLiveWeather.rain * 0.00025 + lastLiveWeather.snow * 0.0004) * thinning,
    });

    if (planetOverride?.fog) Object.assign(coreUniforms.tfFog.value, { x: planetOverride.fog[0], y: planetOverride.fog[1], w: planetOverride.fog[2] });
    coreUniforms.tfHazeLow.value.w = planetOverride?.fog ? planetOverride.fog[3] : planetOverride ? (planetOverride.airless ? 0 : 1140) : 2880;
    coreUniforms.tfHazeHigh.value.w = 1 - THREE.MathUtils.smoothstep(camAlt, 2500, 6000);

    if (lastUniforms) {
      lastUniforms.uUfWetness.value = lastLiveWeather.wetness;
      lastUniforms.uUfRainIntensity.value = lastLiveWeather.rain;
      lastUniforms.uUfSnowCover.value = lastLiveWeather.snowCover;
      lastUniforms.uUfScatterStrength.value = altScatter;
      lastUniforms.uUfSpaceFactor.value = smoothSpace;
    }

    waterMesh.visible = currentWaterEnabled && hasWater && smoothSpace < 0.88 && !planetOverride;
    skyMesh.visible = smoothSpace < 0.72;
    // Off centre, so that no row of vertices lies exactly in the eye's own plane, where clipping loses its depth.
    waterMesh.position.set(cameraPos.x + 31, waterLevel, cameraPos.z + 53);
    waves.group.visible = waterMesh.visible;
    waves.setLevel(waterLevel);
    waterUniforms.uTime.value = elapsed;

    const cloudFactor = effectiveWeather === 'clear' ? 0.25 : effectiveWeather === 'partly-cloudy' ? 0.7 : 1.0;
    const desiredClouds = Math.min(MAX_CLOUDS, Math.round(activeCloudCount * cloudFactor));
    cloudGroup.visible = currentCloudsEnabled && spaceFactor < 0.75 && !planetOverride;
    if (cloudGroup.visible && (elapsed - lastCloudMatrixElapsed >= 0.1 || lastCloudMatrixElapsed > elapsed)) {
      lastCloudMatrixElapsed = elapsed;
      const windMult = effectiveWeather === 'storm' ? 2.4 : effectiveWeather === 'rain' ? 1.6 : 1.0;
      const drop = effectiveWeather === 'storm' || effectiveWeather === 'rain' ? -120 : 0;
      const wrap = (value: number, center: number) => ((((value - center) % CLOUD_SPAN) + CLOUD_SPAN * 1.5) % CLOUD_SPAN) - CLOUD_SPAN / 2 + center;
      const order = cloudData
        .slice(0, desiredClouds)
        .map((c, i) => ({ c, i, x: wrap(c.x + elapsed * c.speed * windMult, cameraPos.x), z: wrap(c.z, cameraPos.z) }))
        .sort((a, b) => Math.hypot(b.x - cameraPos.x, b.z - cameraPos.z) - Math.hypot(a.x - cameraPos.x, a.z - cameraPos.z));
      const sorted = cloudGeo.attributes.aPuff as THREE.InstancedBufferAttribute;
      let n = 0;
      for (const { c, i, x, z } of order) {
        c.puffs.forEach((puff, k) => {
          _cloudMatrix.makeScale(puff.sx, puff.sy, 1).setPosition(x + puff.dx, c.y + drop + puff.dy, z + puff.dz);
          cloudGroup.setMatrixAt(n, _cloudMatrix);
          const source = (i * PUFFS + k) * 4;
          sorted.setXYZW(n, puffSource[source], puffSource[source + 1], puffSource[source + 2], puffSource[source + 3]);
          n++;
        });
      }
      cloudGroup.count = n;
      sorted.needsUpdate = true;
      cloudGroup.instanceMatrix.needsUpdate = true;
    }
  };

  const lightSpace = (eye: THREE.Vector3, toSun: THREE.Vector3) => {
    sunLight.position.copy(eye).addScaledVector(toSun, 1000);
    sunLight.target.position.copy(eye);
    sunLight.target.updateMatrixWorld();
    sunLight.color.set('#fff6ea');
    sunLight.intensity = 3.4;
    // The shadow map still belongs to the ground left behind.
    sunLight.shadow.intensity = 0;
    hemiLight.intensity = 0.07;
    rimLight.intensity = 0;
  };

  const setCloudCount = (count: number) => {
    activeCloudCount = Math.min(MAX_CLOUDS, Math.max(8, count));
  };

  const dispose = () => {
    skyGeo.dispose();
    captureGeo.dispose();
    skyMat.dispose();
    veilGeo.dispose();
    veilMat.dispose();
    waterGeo.dispose();
    waterMat.dispose();
    waves.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    weatherParticles.dispose();
    scene.remove(group);
  };

  return {
    group,
    sunLight,
    keyLightDir,
    sunDir: _sunVec,
    lightSpace,
    hemiLight,
    rimLight,
    waterMesh,
    waves,
    cloudGroup,
    updateConfig,
    setLook: (next) => {
      look = next;
      if (lastConfig && lastUniforms) updateConfig(lastConfig, lastUniforms);
    },
    getEnvironmentVersion: () => environmentVersion,
    captureEnvironment: (pmrem) => {
      const scene = new THREE.Scene();
      const dome = new THREE.Mesh(captureGeo, skyMat);
      scene.add(dome);
      const mask = skyUniforms.uSunDiskMask.value;
      const lightning = skyUniforms.uLightning.value;
      // The directional light already supplies the sun; a captured disk would double it.
      skyUniforms.uSunDiskMask.value = 0;
      skyUniforms.uLightning.value = 0;
      skyUniforms.uCapture.value = 1;
      const target = pmrem.fromScene(scene, 0, 1, 100);
      skyUniforms.uSunDiskMask.value = mask;
      skyUniforms.uLightning.value = lightning;
      skyUniforms.uCapture.value = 0;
      return target;
    },
    setPlanetOverride,
    setAtmosphereVeil,
    setEffectiveWeather,
    getLiveWeather: () => lastLiveWeather,
    updateFrame,
    setCloudCount,
    dispose,
  };
}

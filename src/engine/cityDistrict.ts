import * as THREE from 'three';
import { deepen } from './surfaceTextures';
import { CityArchitecture, type ArchStyle } from './cityArchitecture';
import type { CityPlan, Rect } from './cityLayout';
import { applyFoliageShader } from './foliage';
import { manageInstances } from './instanceLod';
import { createOrganicTreeGeometries, safeMergeGeometries } from './organicGeometry';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { applyWeatherSurfaceShader, createCityFacadeMaterial, type UrbanShaderUniforms } from './urbanShader';

/** Architectural character of each regional theme. */
export const THEME_STYLES: Record<string, ReadonlyArray<readonly [ArchStyle, number]>> = {
  'new-york': [['prewar', 5], ['deco', 2], ['glass', 1.6], ['modern', 1.4], ['residential', 1]],
  london: [['georgian', 5], ['modern', 1.4], ['glass', 1.2], ['residential', 1], ['prewar', 1]],
  paris: [['haussmann', 9], ['modern', 0.5], ['georgian', 0.4]],
  rome: [['mediterranean', 7], ['haussmann', 2.4]],
  athens: [['mediterranean', 6], ['residential', 1.6]],
  'taj-mahal': [['mediterranean', 7], ['residential', 0.8]],
  reykjavik: [['nordic', 8], ['modern', 0.6]],
  rio: [['residential', 4], ['mediterranean', 2.6], ['modern', 1.4]],
  disneyland: [['mediterranean', 4], ['residential', 1.6], ['modern', 0.8]],
  village: [['mediterranean', 7], ['nordic', 1]],
  'european-heritage': [['haussmann', 4], ['georgian', 2], ['mediterranean', 1.5], ['modern', 0.8]],
  mediterranean: [['mediterranean', 7], ['haussmann', 1], ['modern', 0.7], ['residential', 0.8]],
  'alpine-valley': [['nordic', 4], ['mediterranean', 2], ['haussmann', 1]],
  'nordic-harbor': [['nordic', 6], ['georgian', 1.2], ['modern', 1.2]],
  'desert-modern': [['glass', 3], ['modern', 2.6], ['residential', 2.2], ['mediterranean', 1]],
  'asian-neon': [['tokyo', 6], ['modern', 1.6], ['glass', 1.4], ['residential', 1.4]],
  'tropical-coastal': [['residential', 3], ['mediterranean', 2.6], ['modern', 2], ['glass', 1]],
  'glass-metropolis': [['glass', 2.6], ['modern', 2.4], ['prewar', 2], ['residential', 2], ['deco', 0.8]],
};

/** Flat-shaded quads and kerbed slabs merged into a single draw call. */
class SurfaceWriter {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: number[] = [];

  quad(p: ReadonlyArray<readonly [number, number, number]>, uv: ReadonlyArray<readonly [number, number]>, n: readonly [number, number, number]): void {
    const base = this.position.length / 3;
    p.forEach((v, i) => {
      this.position.push(...v);
      this.normal.push(...n);
      this.uv.push(...uv[i]);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  top(r: Rect, y: number, scale: number): void {
    this.quad(
      [[r.x0, y, r.z1], [r.x1, y, r.z1], [r.x1, y, r.z0], [r.x0, y, r.z0]],
      [[r.x0 / scale, r.z1 / scale], [r.x1 / scale, r.z1 / scale], [r.x1 / scale, r.z0 / scale], [r.x0 / scale, r.z0 / scale]],
      [0, 1, 0]
    );
  }

  slab(r: Rect, y0: number, y1: number, scale: number): void {
    this.top(r, y1, scale);
    const side = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
      const u = Math.hypot(bx - ax, bz - az) / scale;
      this.quad([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], [[0, 0], [u, 0], [u, 0.06], [0, 0.06]], [nx, 0, nz]);
    };
    side(r.x0, r.z1, r.x1, r.z1, 0, 1);
    side(r.x1, r.z1, r.x1, r.z0, 1, 0);
    side(r.x1, r.z0, r.x0, r.z0, 0, -1);
    side(r.x0, r.z0, r.x0, r.z1, -1, 0);
  }

  mesh(name: string, material: THREE.Material): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Roads, kerbs, paving, crossings and gardens in four draw calls. */
export function buildStreetSurfaces(plan: CityPlan, textures: ProceduralTextureBundle, uniforms: UrbanShaderUniforms): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CityStreets';
  const offset = (factor: number) => ({ polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor });

  const roads = new SurfaceWriter();
  const Y = 0.06;
  for (const s of plan.strips) {
    const v0 = s.min / 13.5, v1 = s.max / 13.5;
    if (s.axis === 'z') {
      roads.quad([[s.center - s.half, Y, s.max], [s.center + s.half, Y, s.max], [s.center + s.half, Y, s.min], [s.center - s.half, Y, s.min]], [[0, v1], [1, v1], [1, v0], [0, v0]], [0, 1, 0]);
    } else {
      roads.quad([[s.min, Y, s.center + s.half], [s.max, Y, s.center + s.half], [s.max, Y, s.center - s.half], [s.min, Y, s.center - s.half]], [[1, v0], [1, v1], [0, v1], [0, v0]], [0, 1, 0]);
    }
  }
  for (const j of plan.junctions) {
    // U beyond 1 opts out of lane paint while the asphalt keeps tiling.
    roads.quad([[j.x0, Y, j.z1], [j.x1, Y, j.z1], [j.x1, Y, j.z0], [j.x0, Y, j.z0]], [[2, 0], [3, 0], [3, 1], [2, 1]], [0, 1, 0]);
  }
  const roadMaterial = applyWeatherSurfaceShader(
    new THREE.MeshStandardMaterial({ map: textures.asphalt, normalMap: textures.asphaltNormal, normalScale: new THREE.Vector2(0.35, 0.35), color: '#ffffff', roughness: 0.9, ...offset(-3) }),
    uniforms, { isRoad: true, puddleBias: 0.72 }
  );
  roadMaterial.color.multiplyScalar(1.7);
  group.add(roads.mesh('CityRoads', roadMaterial));

  const slabs = new SurfaceWriter();
  for (const r of plan.slabs) slabs.slab(r, -0.1, 0.16, 14.4);
  const slabMaterial = applyWeatherSurfaceShader(
    deepen(new THREE.MeshStandardMaterial({ map: textures.slabs, normalMap: textures.slabsNormal, normalScale: new THREE.Vector2(0.8, 0.8), color: '#a3a19b', roughness: 0.9, ...offset(-2) }), 0.015),
    uniforms, { puddleBias: 0.5 }
  );
  slabMaterial.color.multiplyScalar(2.1);
  for (const r of plan.apron) slabs.top(r, 0.025, 14.4);
  group.add(slabs.mesh('CitySidewalks', slabMaterial));

  // In areas, so that those behind the viewer are skipped.
  const paints = new Map<string, SurfaceWriter>();
  for (const c of plan.crossings) {
    const area = `${Math.floor(c.x / 700)},${Math.floor(c.z / 700)}`;
    const paint = paints.get(area) ?? new SurfaceWriter();
    paints.set(area, paint);
    for (let o = -c.span / 2 + 0.35; o < c.span / 2 - 0.3; o += 1.1) {
      const r: Rect = c.axis === 'z' ? { x0: c.x + o, x1: c.x + o + 0.55, z0: c.z - 1.5, z1: c.z + 1.5 } : { x0: c.x - 1.5, x1: c.x + 1.5, z0: c.z + o, z1: c.z + o + 0.55 };
      paint.top(r, 0.075, 4);
    }
  }
  const paintMaterial = applyWeatherSurfaceShader(new THREE.MeshStandardMaterial({ map: textures.concrete, color: '#d9d8d2', roughness: 0.75, ...offset(-5) }), uniforms, { puddleBias: 0.3 });
  for (const paint of paints.values()) group.add(paint.mesh('CityCrossings', paintMaterial));

  const grass = new SurfaceWriter();
  for (const r of plan.gardens) grass.slab(r, 0.1, 0.3, 36);
  const grassMaterial = applyWeatherSurfaceShader(deepen(new THREE.MeshStandardMaterial({ map: textures.grass, normalMap: textures.grassNormal, color: '#ffffff', roughness: 0.95, ...offset(-4) }), 0.07), uniforms, { puddleBias: 0.1 });
  group.add(grass.mesh('CityGardens', grassMaterial));
  return group;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function addStreetFurniture(group: THREE.Group, plan: CityPlan, textures: ProceduralTextureBundle, uniforms: UrbanShaderUniforms): void {
  const dummy = new THREE.Object3D();
  const instanced = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, items: CityPlan['trees'], max: number, lod?: number, tint?: (i: number, c: THREE.Color) => void) => {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = name;
    const color = new THREE.Color();
    items.forEach((item, i) => {
      dummy.position.set(item.x, 0.14, item.z);
      dummy.rotation.set(0, item.yaw, 0);
      dummy.scale.setScalar(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (tint) {
        tint(i, color);
        mesh.setColorAt(i, color);
      }
    });
    group.add(mesh);
    manageInstances(mesh, { static: true, maxDistance: max, lodDistance: lod });
  };

  const trees = createOrganicTreeGeometries();
  const bark = new THREE.MeshStandardMaterial({ map: textures.bark, normalMap: textures.barkNormal, color: '#8a7460', roughness: 0.95 });
  const leaves = new THREE.MeshStandardMaterial({ map: textures.foliage, normalMap: textures.foliageNormal, color: '#7fa25c', roughness: 0.9 });
  applyFoliageShader(leaves, uniforms);
  instanced('StreetTreeTrunks', trees.trunk, bark, plan.trees, 260, 30);
  instanced('StreetTreeCanopies', trees.broadCanopy, leaves, plan.trees, 520, 38, (i, c) => c.setHSL(0.24 + ((i * 37) % 11) * 0.008, 0.36, 0.55 + ((i * 13) % 7) * 0.03));
  for (const unused of [trees.pineTrunk, trees.pineCanopy, trees.acaciaCanopy, trees.palmTrunk, trees.palmFronds, trees.weepingWillowCanopy, trees.fernShrubCluster, trees.desertCactusAgave, trees.wildflowerPatch, trees.fungiMushroomCluster]) unused.dispose();

  const iron = new THREE.MeshStandardMaterial({ color: '#2b3035', roughness: 0.5, metalness: 0.7 });
  const pole = safeMergeGeometries([
    new THREE.CylinderGeometry(0.17, 0.2, 0.7, 8).translate(0, 0.35, 0),
    new THREE.CylinderGeometry(0.06, 0.09, 6.6, 7).translate(0, 3.9, 0),
    box(0.07, 0.07, 1.9, 0, 7.15, -0.85),
    box(0.26, 0.1, 0.7, 0, 7.12, -1.85),
  ]);
  instanced('StreetLampPoles', pole, iron, plan.lamps, 320);
  const lampMaterial = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffcf8a', emissiveIntensity: 0.1, roughness: 0.4 });
  lampMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uUfNightFactor = uniforms.uUfNightFactor;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uUfNightFactor;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = emissive * mix( 0.05, 9.0, smoothstep( 0.25, 0.75, uUfNightFactor ) );');
  };
  lampMaterial.userData.tfSurface = true;
  instanced('StreetLampHeads', box(0.2, 0.05, 0.6, 0, 7.05, -1.85), lampMaterial, plan.lamps, 700);

  // Light pools on the pavement: additive decals instead of hundreds of real lights.
  const pool = new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2).translate(0, 0.06, -2.2);
  const poolMaterial = new THREE.ShaderMaterial({
    uniforms: { uUfNightFactor: uniforms.uUfNightFactor },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `varying vec2 vUv; uniform float uUfNightFactor;
      void main() { float f = max( 0.0, 1.0 - length( vUv ) ); float a = f * f * smoothstep( 0.25, 0.75, uUfNightFactor ) * 0.34; if ( a < 0.003 ) discard; gl_FragColor = vec4( vec3( 1.0, 0.66, 0.34 ) * a, 1.0 ); }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -8,
  });
  instanced('StreetLightPools', pool, poolMaterial, plan.lamps, 280);

  // Headsets that cannot run HeadsetGlow have lamps bring their own camera-facing glow there.
  const halo = new THREE.PlaneGeometry(1, 1).translate(0, 7.05, -1.85);
  const haloMaterial = new THREE.ShaderMaterial({
    uniforms: { uUfNightFactor: uniforms.uUfNightFactor, uUfLampHalo: uniforms.uUfLampHalo },
    vertexShader: `varying vec2 vUv; uniform float uUfLampHalo;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec4 lamp = modelViewMatrix * instanceMatrix * vec4( 0.0, 7.05, -1.85, 1.0 );
        lamp.xy += vUv * uUfLampHalo * 1.9;
        lamp.z += uUfLampHalo * 0.6;
        gl_Position = projectionMatrix * lamp;
      }`,
    fragmentShader: `varying vec2 vUv; uniform float uUfNightFactor;
      void main() { float f = max( 0.0, 1.0 - length( vUv ) ); float a = ( f * f * 0.22 + pow( f, 7.0 ) * 0.7 ) * smoothstep( 0.25, 0.75, uUfNightFactor ); if ( a < 0.003 ) discard; gl_FragColor = vec4( vec3( 1.0, 0.72, 0.42 ) * a, 1.0 ); }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  instanced('StreetLampHalos', halo, haloMaterial, plan.lamps, 420);

  const bin = safeMergeGeometries([
    new THREE.CylinderGeometry(0.3, 0.26, 0.95, 10).translate(-0.9, 0.48, 0),
    new THREE.CylinderGeometry(0.33, 0.33, 0.06, 10).translate(-0.9, 0.98, 0),
    box(1.7, 0.06, 0.42, 0.75, 0.46, 0),
    box(1.7, 0.4, 0.05, 0.75, 0.74, 0.2),
    box(0.06, 0.46, 0.4, 0.05, 0.23, 0),
    box(0.06, 0.46, 0.4, 1.45, 0.23, 0),
  ]);
  instanced('StreetBenchesAndBins', bin, new THREE.MeshStandardMaterial({ color: '#4c5a50', roughness: 0.65, metalness: 0.25 }), plan.furniture, 150);
}

export interface CityDistrict {
  group: THREE.Group;
  update: (viewer: THREE.Vector3) => void;
  dispose: () => void;
}

export function* buildCityDistrict(plan: CityPlan, textures: ProceduralTextureBundle, uniforms: UrbanShaderUniforms): Generator<void, CityDistrict> {
  const group = new THREE.Group();
  group.name = 'CityDistrict';
  group.userData.streets = { strips: plan.strips, junctions: plan.junctions };
  const architecture = new CityArchitecture(plan.buildings, createCityFacadeMaterial(uniforms), 190, true);
  yield* architecture.buildCells();
  group.add(architecture.group, buildStreetSurfaces(plan, textures, uniforms));
  yield;
  addStreetFurniture(group, plan, textures, uniforms);
  return { group, update: (viewer) => architecture.update(viewer), dispose: () => architecture.dispose() };
}

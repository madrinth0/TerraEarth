import { LEGACY_OUTPUT_GLSL } from './renderCore';
import * as THREE from 'three';

/** Shared instanced detail kit. Geometry and materials are created once per world. */
export function createWorldDetailKit() {
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0,0,0, -0.18,0.65,0, 0.02,0.52,0,
    0,0,0, 0.18,0.72,0, 0.02,0.52,0,
    0,0,0, 0,0.84,-0.12, 0.02,0.52,0,
    0,0,0, -0.12,0.58,0.13, 0.02,0.52,0,
  ]), 3));
  bladeGeo.computeVertexNormals();
  const grassMat = new THREE.MeshStandardMaterial({ color: '#6f9851', roughness: 0.96, side: THREE.DoubleSide });
  const pebbleGeo = new THREE.IcosahedronGeometry(0.55, 1);
  const pebbleMat = new THREE.MeshStandardMaterial({ color: '#817c70', roughness: 0.97 });
  const flowerGeo = new THREE.SphereGeometry(0.13, 6, 5);
  const flowerMat = new THREE.MeshStandardMaterial({ color: '#e8d9b7', roughness: 0.78 });
  const leafGeo = new THREE.DodecahedronGeometry(0.24, 0);
  const leafMat = new THREE.MeshStandardMaterial({ color: '#8b6844', roughness: 0.96 });
  const contactGeo = new THREE.PlaneGeometry(1, 1);
  const contactMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: `varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPosition;
  #ifdef USE_INSTANCING
    mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    mvPosition = modelViewMatrix * vec4(position, 1.0);
  #endif
  gl_Position = projectionMatrix * mvPosition;
}`,
    fragmentShader: `varying vec2 vUv; void main(){ float d=length(vUv-0.5)*2.0; float a=1.0-smoothstep(0.12,1.0,d); gl_FragColor=vec4(0.025,0.028,0.03,a*0.32);
${LEGACY_OUTPUT_GLSL} }`,
  });
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  function addGroundDetails(parent: THREE.Group, opts: {
    x: number; z: number; seed: number; biome: string; size: number;
    sampleHeight: (x: number, z: number) => number;
    isClear?: (x: number, z: number) => boolean;
    vegetationDensity?: number;
  }): void {
    const natural = /forest|meadow|savanna|rainforest|tundra|mountain|canyon|badlands|mediterranean|cherry|redwood|farmland|suburbs|wetlands|mangrove|steppe|fjord/.test(opts.biome);
    const desert = /desert|volcanic|canyon|badlands|salt-flat|steppe/.test(opts.biome);
    let seed = opts.seed >>> 0;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const vegetationDensity = THREE.MathUtils.clamp(opts.vegetationDensity ?? 1, 0, 1);
    const grassCount = natural ? Math.round(48 * vegetationDensity) : 0;
    const pebbleCount = natural
      ? Math.round(32 * (0.3 + vegetationDensity * 0.7))
      : 22;
    const flowerCount = natural && !desert ? Math.round(16 * vegetationDensity) : 0;
    const leafCount = /forest|wood|cherry|mediterranean/.test(opts.biome)
      ? Math.round(28 * vegetationDensity)
      : 0;
    const grass = grassCount ? new THREE.InstancedMesh(bladeGeo, grassMat, grassCount) : null;
    const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
    const flowers = flowerCount ? new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount) : null;
    const leafLitter = leafCount ? new THREE.InstancedMesh(leafGeo, leafMat, leafCount) : null;
    const contacts = new THREE.InstancedMesh(contactGeo, contactMat, 24);
    let g = 0, p = 0, f = 0, l = 0, c = 0;
    const stonePalette = /volcanic/.test(opts.biome) ? ['#403c39', '#6b625b', '#8a7867']
      : /desert|canyon|badlands|salt-flat|steppe/.test(opts.biome) ? ['#b99a70', '#92785b', '#d1b78e']
      : /alpine|tundra|fjord|mountain/.test(opts.biome) ? ['#8b9294', '#b0b5b4', '#666f73']
      : /wetland|mangrove|rainforest/.test(opts.biome) ? ['#5d6250', '#827b65', '#a09478']
      : ['#77796f', '#a19b8d', '#5e665f'];
    const leafPalette = /cherry/.test(opts.biome) ? ['#b76e79', '#d19a9b', '#8e596b']
      : /mediterranean/.test(opts.biome) ? ['#9b7847', '#b49a67', '#68794f']
      : ['#92764d', '#6f7543', '#a18b5d'];
    for (let i = 0; i < 360 && (p < pebbleCount || g < grassCount || f < flowerCount || l < leafCount || c < 24); i++) {
      const x = opts.x + (rand() - 0.5) * opts.size * 0.88;
      const z = opts.z + (rand() - 0.5) * opts.size * 0.88;
      if (opts.isClear && !opts.isClear(x, z)) continue;
      const y = opts.sampleHeight(x, z) + 0.045;
      if (Math.abs(opts.sampleHeight(x + 2, z) - opts.sampleHeight(x - 2, z)) > 1.2) continue;
      if (c < 24 && i % 3 === 0) {
        const scale = 4 + rand() * 8;
        dummy.position.set(x, y - 0.025, z);
        dummy.rotation.set(-Math.PI / 2, 0, rand() * Math.PI);
        dummy.scale.set(scale, scale * (0.7 + rand() * 0.6), 1);
        dummy.updateMatrix();
        contacts.setMatrixAt(c++, dummy.matrix);
      }
      if (grass && g < grassCount && rand() > 0.32) {
        const scale = 0.55 + rand() * 0.9;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        grass.setMatrixAt(g, dummy.matrix);
        color.set(/tundra|alpine|fjord/.test(opts.biome) ? '#a5a995' : /savanna|steppe/.test(opts.biome) ? '#a99a5d' : /wetland|mangrove/.test(opts.biome) ? '#607b4c' : '#ffffff');
        color.offsetHSL((rand() - 0.5) * 0.07, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.18);
        grass.setColorAt(g++, color);
      }
      if (p < pebbleCount && rand() > 0.4) {
        const scale = (desert ? 0.9 : 0.25) + rand() * (desert ? 1.5 : 0.75);
        dummy.position.set(x, y + scale * 0.18, z);
        dummy.rotation.set(rand(), rand() * Math.PI, rand());
        dummy.scale.set(scale * (0.8 + rand() * 0.7), scale * 0.55, scale * (0.8 + rand() * 0.7));
        dummy.updateMatrix();
        pebbles.setMatrixAt(p, dummy.matrix);
        color.set(stonePalette[Math.floor(rand() * stonePalette.length)]).offsetHSL((rand() - 0.5) * 0.025, 0, (rand() - 0.5) * 0.12);
        pebbles.setColorAt(p++, color);
      }
      if (flowers && f < flowerCount && rand() > 0.75) {
        dummy.position.set(x, y + 0.62, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.8 + rand() * 0.9);
        dummy.updateMatrix();
        flowers.setMatrixAt(f, dummy.matrix);
        color.set(/savanna|steppe/.test(opts.biome) ? ['#d9b75e', '#e0c78b', '#c98d65'][Math.floor(rand() * 3)] : ['#e9d5b0', '#d7b6bd', '#e2c66f', '#d5d9e5'][Math.floor(rand() * 4)]);
        flowers.setColorAt(f++, color);
      }
      if (leafLitter && l < leafCount && rand() > 0.42) {
        const scale = 0.45 + rand() * 0.9;
        dummy.position.set(x, y + 0.025, z);
        dummy.rotation.set(-Math.PI / 2 + (rand() - 0.5) * 0.18, 0, rand() * Math.PI * 2);
        dummy.scale.set(scale * 1.25, scale * 0.62, scale * 0.18);
        dummy.updateMatrix();
        leafLitter.setMatrixAt(l, dummy.matrix);
        color.set(leafPalette[Math.floor(rand() * leafPalette.length)]);
        leafLitter.setColorAt(l++, color);
      }
    }
    for (const [mesh, count] of [[grass, g], [pebbles, p], [flowers, f], [leafLitter, l], [contacts, c]] as const) {
      if (!mesh || !count) continue;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }

  return {
    addGroundDetails,
    dispose() {
      bladeGeo.dispose(); pebbleGeo.dispose(); flowerGeo.dispose(); leafGeo.dispose(); contactGeo.dispose();
      grassMat.dispose(); pebbleMat.dispose(); flowerMat.dispose(); leafMat.dispose(); contactMat.dispose();
    },
  };
}

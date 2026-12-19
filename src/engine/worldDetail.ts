import * as THREE from 'three';

export interface FacadeBuildingSpec {
  x: number; y: number; z: number;
  width: number; depth: number; height: number;
  rotation: number; tower: boolean; seed: number;
}

/** Shared instanced detail kit. Geometry and materials are created once per world. */
export function createWorldDetailKit() {
  const windowGeo = new THREE.BoxGeometry(1.12, 1.42, 0.13);
  windowGeo.translate(0, 0, -0.02);
  const frameShape = new THREE.Shape();
  frameShape.moveTo(-0.74, -0.89); frameShape.lineTo(0.74, -0.89);
  frameShape.lineTo(0.74, 0.89); frameShape.lineTo(-0.74, 0.89); frameShape.closePath();
  const frameHole = new THREE.Path();
  frameHole.moveTo(-0.56, -0.71); frameHole.lineTo(-0.56, 0.71);
  frameHole.lineTo(0.56, 0.71); frameHole.lineTo(0.56, -0.71); frameHole.closePath();
  frameShape.holes.push(frameHole);
  const frameGeo = new THREE.ExtrudeGeometry(frameShape, { depth: 0.19, bevelEnabled: false, curveSegments: 1 });
  frameGeo.translate(0, 0, -0.095);
  const sillGeo = new THREE.BoxGeometry(1.62, 0.12, 0.28);
  const corniceGeo = new THREE.BoxGeometry(1, 1, 1);
  const pilasterGeo = new THREE.BoxGeometry(1, 1, 1);
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#7895a8', roughness: 0.26, metalness: 0.28,
    emissive: '#172b3a', emissiveIntensity: 0.16,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#c5b9a4', roughness: 0.82, metalness: 0.04 });
  const sillMat = new THREE.MeshStandardMaterial({ color: '#746f68', roughness: 0.88, metalness: 0.02 });
  const corniceMat = new THREE.MeshStandardMaterial({ color: '#b9ad9a', roughness: 0.78 });
  const pilasterMat = new THREE.MeshStandardMaterial({ color: '#b9ad9a', roughness: 0.86 });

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
    fragmentShader: 'varying vec2 vUv; void main(){ float d=length(vUv-0.5)*2.0; float a=1.0-smoothstep(0.12,1.0,d); gl_FragColor=vec4(0.025,0.028,0.03,a*0.32); }',
  });
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  function addFacadeDetails(parent: THREE.Group, buildings: FacadeBuildingSpec[]): void {
    if (!buildings.length) return;
    const maxWindows = buildings.reduce((sum, b) => {
      const floors = Math.max(2, Math.min(b.tower ? 8 : 4, Math.floor(b.height / (b.tower ? 5.2 : 4.1))));
      return sum + floors * (b.tower ? 3 : 2) * 4;
    }, 0);
    const glazing = new THREE.InstancedMesh(windowGeo, glassMat, maxWindows);
    const frames = new THREE.InstancedMesh(frameGeo, frameMat, maxWindows);
    const sills = new THREE.InstancedMesh(sillGeo, sillMat, maxWindows);
    const cornices = new THREE.InstancedMesh(corniceGeo, corniceMat, buildings.length * 4);
    const pilasters = new THREE.InstancedMesh(pilasterGeo, pilasterMat, buildings.length * 4);
    glazing.name = 'Architectural glazing';
    frames.name = 'Recessed window surrounds';
    sills.name = 'Stone window sills';
    cornices.name = 'Roofline cornices';
    pilasters.name = 'Facade corner pilasters';
    let count = 0, trimCount = 0, pilasterCount = 0;
    const hash = (seed: number, index: number) => {
      let n = (seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
      n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
      n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const place = (b: FacadeBuildingSpec, lx: number, ly: number, lz: number, face: number, tint: string, windowIndex: number) => {
      const c = Math.cos(b.rotation), sn = Math.sin(b.rotation);
      const wx = b.x + lx * c + lz * sn;
      const wz = b.z - lx * sn + lz * c;
      const widthScale = 0.88 + hash(b.seed, windowIndex * 3) * 0.2;
      const heightScale = 0.9 + hash(b.seed, windowIndex * 3 + 1) * 0.16;
      dummy.position.set(wx, b.y + ly, wz);
      dummy.rotation.set(0, b.rotation + face, 0);
      dummy.scale.set(widthScale, heightScale, 0.92 + hash(b.seed, windowIndex * 3 + 2) * 0.16);
      dummy.updateMatrix();
      frames.setMatrixAt(count, dummy.matrix);
      glazing.setMatrixAt(count, dummy.matrix);
      color.set(tint).offsetHSL((hash(b.seed, windowIndex + 71) - 0.5) * 0.025, 0, (hash(b.seed, windowIndex + 91) - 0.5) * 0.16);
      frames.setColorAt(count, color);
      // A restrained mix of cool reflective panes and warm occupied rooms breaks the
      // repeated "every window is identical blue glass" look without random flicker.
      const occupied = hash(b.seed, windowIndex + 131) > 0.58;
      color.set(occupied ? '#e7c99a' : '#a7c0ce');
      color.multiplyScalar(0.72 + hash(b.seed, windowIndex + 151) * 0.38);
      glazing.setColorAt(count, color);
      dummy.position.y = b.y + ly - 0.88 * heightScale;
      dummy.scale.set(widthScale, 1, 0.92);
      dummy.updateMatrix();
      sills.setMatrixAt(count, dummy.matrix);
      count++;
    };
    for (const b of buildings) {
      const floors = Math.max(2, Math.min(b.tower ? 8 : 4, Math.floor(b.height / (b.tower ? 5.2 : 4.1))));
      const columns = b.tower ? 3 : 2;
      const xSpacing = Math.max(1.25, Math.min(3.5, (b.width - 3.6) / columns));
      const zSpacing = Math.max(1.25, Math.min(3.5, (b.depth - 3.6) / columns));
      const base = b.tower ? 4.1 : 2.65;
      const front = b.depth * 0.5 + 0.13;
      const side = b.width * 0.5 + 0.13;
      const tint = b.tower ? '#8293a2' : (b.seed % 2 ? '#d0c2a9' : '#b9ad9a');
      let windowIndex = 0;
      for (let floor = 0; floor < floors; floor++) {
        const y = base + floor * (b.tower ? 4.65 : 3.5);
        if (y > b.height - 1.8) break;
        for (let col = 0; col < columns; col++) {
          const x = (col - (columns - 1) / 2) * xSpacing;
          const z = (col - (columns - 1) / 2) * zSpacing;
          place(b, x, y, front, 0, tint, windowIndex++);
          place(b, x, y, -front, Math.PI, tint, windowIndex++);
          place(b, side, y, z, Math.PI / 2, tint, windowIndex++);
          place(b, -side, y, z, -Math.PI / 2, tint, windowIndex++);
        }
      }

      const trimColor = b.tower ? '#9da9b2' : tint;
      const trimY = b.y + b.height - 0.12;
      const c = Math.cos(b.rotation), sn = Math.sin(b.rotation);
      const edges = [
        { x: 0, z: b.depth * 0.5, w: b.width + 0.3, d: 0.28, rot: 0 },
        { x: 0, z: -b.depth * 0.5, w: b.width + 0.3, d: 0.28, rot: 0 },
        { x: b.width * 0.5, z: 0, w: b.depth + 0.3, d: 0.28, rot: Math.PI / 2 },
        { x: -b.width * 0.5, z: 0, w: b.depth + 0.3, d: 0.28, rot: Math.PI / 2 },
      ];
      for (const edge of edges) {
        dummy.position.set(b.x + edge.x * c + edge.z * sn, trimY, b.z - edge.x * sn + edge.z * c);
        dummy.rotation.set(0, b.rotation + edge.rot, 0);
        dummy.scale.set(edge.w, 0.24, edge.d);
        dummy.updateMatrix();
        cornices.setMatrixAt(trimCount, dummy.matrix);
        color.set(trimColor);
        cornices.setColorAt(trimCount++, color);
      }
      for (const corner of [-1, 1]) {
        for (const sideSign of [-1, 1]) {
          const lx = corner * (b.width * 0.5 - 0.16);
          const lz = sideSign * (b.depth * 0.5 - 0.16);
          dummy.position.set(b.x + lx * c + lz * sn, b.y + b.height * 0.5, b.z - lx * sn + lz * c);
          dummy.rotation.set(0, b.rotation, 0);
          dummy.scale.set(0.22, b.height * 0.94, 0.22);
          dummy.updateMatrix();
          pilasters.setMatrixAt(pilasterCount, dummy.matrix);
          color.set(trimColor);
          pilasters.setColorAt(pilasterCount++, color);
        }
      }
    }
    glazing.count = frames.count = sills.count = count;
    cornices.count = trimCount;
    pilasters.count = pilasterCount;
    for (const mesh of [glazing, frames, sills, cornices, pilasters]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }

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
    addFacadeDetails, addGroundDetails,
    dispose() {
      windowGeo.dispose(); frameGeo.dispose(); sillGeo.dispose(); corniceGeo.dispose(); pilasterGeo.dispose();
      bladeGeo.dispose(); pebbleGeo.dispose(); flowerGeo.dispose(); leafGeo.dispose(); contactGeo.dispose();
      glassMat.dispose(); frameMat.dispose(); sillMat.dispose(); corniceMat.dispose(); pilasterMat.dispose();
      grassMat.dispose(); pebbleMat.dispose(); flowerMat.dispose(); leafMat.dispose(); contactMat.dispose();
    },
  };
}

import * as THREE from 'three';

export interface FacadeBuildingSpec {
  x: number; y: number; z: number;
  width: number; depth: number; height: number;
  rotation: number; tower: boolean; seed: number;
}

/** Shared instanced detail kit. Geometry and materials are created once per world. */
export function createWorldDetailKit() {
  const windowGeo = new THREE.BoxGeometry(1.12, 1.42, 0.13);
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
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#7895a8', roughness: 0.26, metalness: 0.28,
    emissive: '#172b3a', emissiveIntensity: 0.16,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#c5b9a4', roughness: 0.82, metalness: 0.04 });
  const sillMat = new THREE.MeshStandardMaterial({ color: '#746f68', roughness: 0.88, metalness: 0.02 });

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
  const contactGeo = new THREE.PlaneGeometry(1, 1);
  const contactMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: 'varying vec2 vUv;\\nvoid main(){\\n vUv=uv;\\n vec4 mvPosition;\\n#ifdef USE_INSTANCING\\n mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.0);\\n#else\\n mvPosition=modelViewMatrix*vec4(position,1.0);\\n#endif\\n gl_Position=projectionMatrix*mvPosition;\\n}',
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
    glazing.name = 'Architectural glazing';
    frames.name = 'Recessed window surrounds';
    sills.name = 'Stone window sills';
    let count = 0;
    const place = (b: FacadeBuildingSpec, lx: number, ly: number, lz: number, face: number, tint: string) => {
      const c = Math.cos(b.rotation), s = Math.sin(b.rotation);
      const wx = b.x + lx * c + lz * s;
      const wz = b.z - lx * s + lz * c;
      dummy.position.set(wx, b.y + ly, wz);
      dummy.rotation.set(0, b.rotation + face, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frames.setMatrixAt(count, dummy.matrix);
      glazing.setMatrixAt(count, dummy.matrix);
      dummy.position.y = b.y + ly - 0.88;
      dummy.updateMatrix();
      sills.setMatrixAt(count, dummy.matrix);
      color.set(tint);
      frames.setColorAt(count, color);
      count++;
    };
    for (const b of buildings) {
      const floors = Math.max(2, Math.min(b.tower ? 8 : 4, Math.floor(b.height / (b.tower ? 5.2 : 4.1))));
      const columns = b.tower ? 3 : 2;
      const xSpacing = Math.min(3.5, (b.width - 3.6) / columns);
      const zSpacing = Math.min(3.5, (b.depth - 3.6) / columns);
      const base = b.tower ? 4.1 : 2.65;
      const front = b.depth * 0.5 + 0.13;
      const side = b.width * 0.5 + 0.13;
      const tint = b.tower ? '#8293a2' : (b.seed % 2 ? '#d0c2a9' : '#b9ad9a');
      for (let floor = 0; floor < floors; floor++) {
        const y = base + floor * (b.tower ? 4.65 : 3.5);
        if (y > b.height - 1.8) break;
        for (let col = 0; col < columns; col++) {
          const x = (col - (columns - 1) / 2) * xSpacing;
          const z = (col - (columns - 1) / 2) * zSpacing;
          place(b, x, y, front, 0, tint);
          place(b, x, y, -front, Math.PI, tint);
          place(b, side, y, z, Math.PI / 2, tint);
          place(b, -side, y, z, -Math.PI / 2, tint);
        }
      }
    }
    glazing.count = frames.count = sills.count = count;
    for (const mesh of [glazing, frames, sills]) {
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
    const grassCount = natural ? 48 : 0;
    const pebbleCount = natural ? 32 : 22;
    const flowerCount = natural && !desert ? 16 : 0;
    const grass = grassCount ? new THREE.InstancedMesh(bladeGeo, grassMat, grassCount) : null;
    const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
    const flowers = flowerCount ? new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount) : null;
    const contacts = new THREE.InstancedMesh(contactGeo, contactMat, 24);
    let g = 0, p = 0, f = 0, c = 0;
    for (let i = 0; i < 260 && (p < pebbleCount || g < grassCount || f < flowerCount || c < 24); i++) {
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
        color.set('#ffffff').offsetHSL((rand() - 0.5) * 0.08, 0, (rand() - 0.5) * 0.22);
        grass.setColorAt(g++, color);
      }
      if (p < pebbleCount && rand() > 0.4) {
        const scale = (desert ? 0.9 : 0.25) + rand() * (desert ? 1.5 : 0.75);
        dummy.position.set(x, y + scale * 0.18, z);
        dummy.rotation.set(rand(), rand() * Math.PI, rand());
        dummy.scale.set(scale * (0.8 + rand() * 0.7), scale * 0.55, scale * (0.8 + rand() * 0.7));
        dummy.updateMatrix();
        pebbles.setMatrixAt(p++, dummy.matrix);
      }
      if (flowers && f < flowerCount && rand() > 0.75) {
        dummy.position.set(x, y + 0.62, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.8 + rand() * 0.9);
        dummy.updateMatrix();
        flowers.setMatrixAt(f, dummy.matrix);
        color.set(['#e9d5b0', '#d7b6bd', '#e2c66f', '#d5d9e5'][Math.floor(rand() * 4)]);
        flowers.setColorAt(f++, color);
      }
    }
    for (const [mesh, count] of [[grass, g], [pebbles, p], [flowers, f], [contacts, c]] as const) {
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
      windowGeo.dispose(); frameGeo.dispose(); sillGeo.dispose();
      bladeGeo.dispose(); pebbleGeo.dispose(); flowerGeo.dispose(); contactGeo.dispose();
      glassMat.dispose(); frameMat.dispose(); sillMat.dispose();
      grassMat.dispose(); pebbleMat.dispose(); flowerMat.dispose(); contactMat.dispose();
    },
  };
}

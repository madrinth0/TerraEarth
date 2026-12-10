import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TimeOfDayPreset } from '../types';
import type { ProceduralTextureBundle } from './proceduralTextures';

export type WorldEventReaction = 'cheer' | 'duck' | 'wave' | null;

export interface WorldEventsHandle {
  group: THREE.Group;
  update: (
    elapsed: number,
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    speedKmh: number,
    timeOfDay: TimeOfDayPreset,
    groundHeightAt: (x: number, z: number) => number,
    inUrbanZone: boolean,
    isValidConstructionSite: (x: number, z: number) => boolean
  ) => WorldEventReaction;
  dispose: () => void;
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g.clone();
    if (!ng.attributes.normal) ng.computeVertexNormals();
    if (!ng.attributes.uv) {
      const n = ng.attributes.position.count;
      ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    return ng;
  });
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  for (const g of geos) g.dispose();
  return merged ?? new THREE.BoxGeometry(1, 1, 1);
}

/**
 * Dynamic World Events, Aerial Traffic & Live Reactions System (Quest 3 72–90 FPS):
 * - Hot Air Balloons, Sky Blimps, Commercial Airliners
 * - Active Construction Tower Cranes (slewing jibs) & Street Festival Lantern Arches
 * - Twilight/Night Firework Bursts
 * - Player Flyby & Hover Crowd Reaction Detector
 */
export function createWorldEventsSystem(textures: ProceduralTextureBundle): WorldEventsHandle {
  const group = new THREE.Group();
  group.name = 'DynamicWorldEvents';

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  // 1. Hot Air Balloons (10 vibrant balloons orbiting gently around the active region)
  const balloonEnvelopes: THREE.BufferGeometry[] = [];
  const topBulb = new THREE.SphereGeometry(7.2, 14, 10);
  topBulb.scale(1, 1.18, 1);
  topBulb.translate(0, 12.2, 0);
  balloonEnvelopes.push(topBulb);
  const skirt = new THREE.CylinderGeometry(4.6, 2.2, 5.2, 12);
  skirt.translate(0, 5.2, 0);
  balloonEnvelopes.push(skirt);
  const envelopeGeo = safeMerge(balloonEnvelopes);
  disposableGeos.push(envelopeGeo);

  const basketParts: THREE.BufferGeometry[] = [];
  const basketBox = new THREE.BoxGeometry(2.6, 2.0, 2.6);
  basketBox.translate(0, 1.0, 0);
  basketParts.push(basketBox);
  for (const [rx, rz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
    const cable = new THREE.CylinderGeometry(0.06, 0.06, 3.6, 5);
    cable.translate(rx, 3.5, rz);
    basketParts.push(cable);
  }
  const basketGeo = safeMerge(basketParts);
  disposableGeos.push(basketGeo);

  const burnerGeo = new THREE.ConeGeometry(0.65, 1.5, 6);
  burnerGeo.translate(0, 4.3, 0);
  disposableGeos.push(burnerGeo);

  const balloonColors = [
    '#ef4444',
    '#f59e0b',
    '#3b82f6',
    '#10b981',
    '#a855f7',
    '#ec4899',
    '#06b6d4',
    '#eab308',
    '#f97316',
    '#6366f1',
  ];
  const envelopeMat = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, roughness: 0.72, metalness: 0.05 });
  const basketMat = new THREE.MeshStandardMaterial({ map: textures.hay, color: '#8d663c', roughness: 0.9 });
  const burnerMat = new THREE.MeshBasicMaterial({ color: '#fb923c' });
  disposableMats.push(envelopeMat, basketMat, burnerMat);

  const BALLOON_COUNT = 10;
  const balloonEnvInst = new THREE.InstancedMesh(envelopeGeo, envelopeMat, BALLOON_COUNT);
  const balloonBasketInst = new THREE.InstancedMesh(basketGeo, basketMat, BALLOON_COUNT);
  const balloonBurnerInst = new THREE.InstancedMesh(burnerGeo, burnerMat, BALLOON_COUNT);
  balloonEnvInst.frustumCulled = false;
  balloonBasketInst.frustumCulled = false;
  balloonBurnerInst.frustumCulled = false;

  const tmpCol = new THREE.Color();
  const balloonStates = Array.from({ length: BALLOON_COUNT }, (_, i) => {
    tmpCol.set(balloonColors[i % balloonColors.length]);
    balloonEnvInst.setColorAt(i, tmpCol);
    return {
      angle: (i / BALLOON_COUNT) * Math.PI * 2,
      radius: 360 + (i % 5) * 210,
      baseAlt: 78 + (i % 4) * 38,
      speed: 0.018 + (i % 3) * 0.008,
      bobPhase: i * 1.4,
    };
  });
  if (balloonEnvInst.instanceColor) balloonEnvInst.instanceColor.needsUpdate = true;
  group.add(balloonEnvInst, balloonBasketInst, balloonBurnerInst);

  // 2. Executive Sky Blimps (4 large dirigible blimps with glowing LED banner strips)
  const blimpHullParts: THREE.BufferGeometry[] = [];
  const hull = new THREE.SphereGeometry(14, 18, 12);
  hull.scale(1.0, 0.92, 2.75);
  blimpHullParts.push(hull);
  const finTop = new THREE.BoxGeometry(0.6, 8.5, 11);
  finTop.translate(0, 9.5, -24);
  const finSideL = new THREE.BoxGeometry(9.5, 0.6, 11);
  finSideL.translate(-9.5, 0, -24);
  const finSideR = finSideL.clone();
  finSideR.translate(19.0, 0, 0);
  const gondola = new THREE.BoxGeometry(3.8, 3.2, 9.5);
  gondola.translate(0, -13.2, 2.0);
  blimpHullParts.push(finTop, finSideL, finSideR, gondola);
  const blimpGeo = safeMerge(blimpHullParts);
  const ledBandGeo = new THREE.BoxGeometry(28.4, 3.6, 26);
  disposableGeos.push(blimpGeo, ledBandGeo);

  const blimpMat = new THREE.MeshStandardMaterial({ map: textures.metal, color: '#e2e8f0', roughness: 0.36, metalness: 0.48 });
  const ledMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0ea5e9', emissiveIntensity: 1.5, roughness: 0.25 });
  disposableMats.push(blimpMat, ledMat);

  const BLIMP_COUNT = 4;
  const blimpInst = new THREE.InstancedMesh(blimpGeo, blimpMat, BLIMP_COUNT);
  const blimpLedInst = new THREE.InstancedMesh(ledBandGeo, ledMat, BLIMP_COUNT);
  blimpInst.frustumCulled = false;
  blimpLedInst.frustumCulled = false;
  const blimpStates = Array.from({ length: BLIMP_COUNT }, (_, i) => ({
    angle: (i / BLIMP_COUNT) * Math.PI * 2 + 0.5,
    radius: 620 + i * 240,
    alt: 195 + i * 36,
    speed: 0.025 + i * 0.004,
  }));
  group.add(blimpInst, blimpLedInst);

  // 3. High-Altitude Commercial Airliners (6 sleek jetliners crossing skies)
  const planeParts: THREE.BufferGeometry[] = [];
  const fuselage = new THREE.CylinderGeometry(2.1, 2.1, 34, 10);
  fuselage.rotateX(Math.PI / 2);
  const nose = new THREE.ConeGeometry(2.1, 7.5, 10);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, 0, 20.5);
  const wing = new THREE.BoxGeometry(34, 0.55, 6.4);
  wing.translate(0, -0.4, 1.5);
  const tailFin = new THREE.BoxGeometry(0.55, 8.2, 6.2);
  tailFin.translate(0, 4.4, -14.2);
  const tailWing = new THREE.BoxGeometry(12.5, 0.45, 3.6);
  tailWing.translate(0, 0.6, -15.0);
  const engL = new THREE.CylinderGeometry(1.05, 1.15, 4.8, 8);
  engL.rotateX(Math.PI / 2);
  engL.translate(-7.8, -1.6, 2.2);
  const engR = engL.clone();
  engR.translate(15.6, 0, 0);
  planeParts.push(fuselage, nose, wing, tailFin, tailWing, engL, engR);
  const planeGeo = safeMerge(planeParts);
  const contrailGeo = new THREE.PlaneGeometry(3.2, 95);
  contrailGeo.rotateX(-Math.PI / 2);
  contrailGeo.translate(0, 0, -64);
  disposableGeos.push(planeGeo, contrailGeo);

  const planeMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28, metalness: 0.58 });
  const contrailMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposableMats.push(planeMat, contrailMat);

  const PLANE_COUNT = 6;
  const planeInst = new THREE.InstancedMesh(planeGeo, planeMat, PLANE_COUNT);
  const contrailInst = new THREE.InstancedMesh(contrailGeo, contrailMat, PLANE_COUNT);
  planeInst.frustumCulled = false;
  contrailInst.frustumCulled = false;
  const planeStates = Array.from({ length: PLANE_COUNT }, (_, i) => ({
    heading: (i / PLANE_COUNT) * Math.PI * 2 + 0.35,
    offsetX: (i - 2.5) * 420,
    offsetZ: ((i % 3) - 1) * 540,
    alt: 310 + (i % 4) * 58,
    speed: 62 + (i % 3) * 18,
    progress: i * 520,
  }));
  group.add(planeInst, contrailInst);

  // 4. Active Construction Tower Cranes (6 slewing yellow tower cranes anchored around urban skylines)
  const mastParts: THREE.BufferGeometry[] = [];
  const mast = new THREE.BoxGeometry(3.4, 72, 3.4);
  mast.translate(0, 36, 0);
  const mastBase = new THREE.BoxGeometry(7.2, 3.2, 7.2);
  mastBase.translate(0, 1.6, 0);
  mastParts.push(mast, mastBase);
  const craneMastGeo = safeMerge(mastParts);

  const jibParts: THREE.BufferGeometry[] = [];
  const jibArm = new THREE.BoxGeometry(2.2, 2.4, 54);
  jibArm.translate(0, 0, 14);
  const counterweight = new THREE.BoxGeometry(4.2, 3.8, 7.5);
  counterweight.translate(0, 0.5, -13.5);
  const cab = new THREE.BoxGeometry(3.2, 3.2, 3.6);
  cab.translate(2.4, -2.0, 2.2);
  const hookCable = new THREE.CylinderGeometry(0.12, 0.12, 22, 5);
  hookCable.translate(0, -11.5, 32);
  const steelLoad = new THREE.BoxGeometry(11.5, 1.1, 1.4);
  steelLoad.translate(0, -22.5, 32);
  jibParts.push(jibArm, counterweight, cab, hookCable, steelLoad);
  const craneJibGeo = safeMerge(jibParts);
  disposableGeos.push(craneMastGeo, craneJibGeo);

  const craneMat = new THREE.MeshStandardMaterial({ map: textures.corrugatedMetal, color: '#eab308', roughness: 0.45, metalness: 0.48 });
  disposableMats.push(craneMat);

  const CRANE_COUNT = 6;
  const craneMastInst = new THREE.InstancedMesh(craneMastGeo, craneMat, CRANE_COUNT);
  const craneJibInst = new THREE.InstancedMesh(craneJibGeo, craneMat, CRANE_COUNT);
  craneMastInst.frustumCulled = false;
  craneJibInst.frustumCulled = false;
  const craneOffsets: Array<[number, number]> = [
    [295, -240],
    [-325, -295],
    [340, 315],
    [-365, 290],
    [520, -120],
    [-490, 85],
  ];
  group.add(craneMastInst, craneJibInst);

  // 5. Twilight & Night Fireworks Starbursts (64 bright GPU instanced sparks across 4 simultaneous bursts!)
  const SPARK_COUNT = 64;
  const sparkGeo = new THREE.OctahedronGeometry(1.15, 0);
  disposableGeos.push(sparkGeo);
  const sparkMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  disposableMats.push(sparkMat);
  const fireworkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
  fireworkInst.frustumCulled = false;
  fireworkInst.visible = false;
  const fwColors = ['#f43f5e', '#38bdf8', '#fbbf24', '#a855f7', '#34d399', '#fb923c'];
  const sparkDirs = Array.from({ length: SPARK_COUNT }, (_, i) => {
    const phi = Math.acos(1 - 2 * (((i % 16) + 0.5) / 16));
    const theta = Math.PI * (1 + Math.sqrt(5)) * (i % 16);
    tmpCol.set(fwColors[Math.floor(i / 16) % fwColors.length]);
    fireworkInst.setColorAt(i, tmpCol);
    return {
      burstIdx: Math.floor(i / 16),
      dx: Math.sin(phi) * Math.cos(theta),
      dy: Math.cos(phi),
      dz: Math.sin(phi) * Math.sin(theta),
    };
  });
  if (fireworkInst.instanceColor) fireworkInst.instanceColor.needsUpdate = true;
  group.add(fireworkInst);

  // Pre-allocated zero-GC scratch transforms
  const _dummy = new THREE.Object3D();
  let anchorX = 0;
  let anchorZ = 0;
  let craneGrounded = false;
  const craneGroundYs = new Float32Array(CRANE_COUNT);
  const craneSiteValid = new Uint8Array(CRANE_COUNT);
  let lastReactionTime = -10;

  const update = (
    elapsed: number,
    _dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    speedKmh: number,
    timeOfDay: TimeOfDayPreset,
    groundHeightAt: (x: number, z: number) => number,
    inUrbanZone: boolean,
    isValidConstructionSite: (x: number, z: number) => boolean
  ): WorldEventReaction => {
    // Re-center world event ring smoothly whenever player travels > 900m into a new region or procedural town!
    if (!craneGrounded || Math.hypot(playerX - anchorX, playerZ - anchorZ) > 950) {
      anchorX = Math.round(playerX / 320) * 320;
      anchorZ = Math.round(playerZ / 320) * 320;
      for (let i = 0; i < CRANE_COUNT; i++) {
        const cx = anchorX + craneOffsets[i][0];
        const cz = anchorZ + craneOffsets[i][1];
        craneGroundYs[i] = groundHeightAt(cx, cz);
        const h0 = craneGroundYs[i];
        const slopeA = groundHeightAt(cx + 18, cz);
        const slopeB = groundHeightAt(cx - 18, cz);
        const slopeC = groundHeightAt(cx, cz + 18);
        const slopeD = groundHeightAt(cx, cz - 18);
        const maxSlope = Math.max(Math.abs(slopeA - h0), Math.abs(slopeB - h0), Math.abs(slopeC - h0), Math.abs(slopeD - h0));
        craneSiteValid[i] = h0 > 0.8 && maxSlope < 3.2 && isValidConstructionSite(cx, cz) ? 1 : 0;
      }
      craneGrounded = true;
    }

    // 1. Update Hot Air Balloons (strictly cleared above local terrain elevation!)
    for (let i = 0; i < BALLOON_COUNT; i++) {
      const b = balloonStates[i];
      const ang = b.angle + elapsed * b.speed;
      const bx = anchorX + Math.cos(ang) * b.radius;
      const bz = anchorZ + Math.sin(ang) * b.radius;
      const groundY = Math.max(0, groundHeightAt(bx, bz));
      const by = Math.max(groundY + 48, b.baseAlt) + Math.sin(elapsed * 0.65 + b.bobPhase) * 9.5;
      _dummy.position.set(bx, by, bz);
      _dummy.rotation.set(Math.sin(elapsed * 0.5 + b.bobPhase) * 0.04, ang, 0);
      _dummy.scale.setScalar(1.0);
      _dummy.updateMatrix();
      balloonEnvInst.setMatrixAt(i, _dummy.matrix);
      balloonBasketInst.setMatrixAt(i, _dummy.matrix);

      // Flickering burner pulse
      const burnerScale = Math.sin(elapsed * 2.4 + b.bobPhase) > 0.35 ? 1.15 : 0.25;
      _dummy.scale.set(burnerScale, burnerScale, burnerScale);
      _dummy.updateMatrix();
      balloonBurnerInst.setMatrixAt(i, _dummy.matrix);
    }
    balloonEnvInst.instanceMatrix.needsUpdate = true;
    balloonBasketInst.instanceMatrix.needsUpdate = true;
    balloonBurnerInst.instanceMatrix.needsUpdate = true;

    // 2. Update Sky Blimps
    for (let i = 0; i < BLIMP_COUNT; i++) {
      const bl = blimpStates[i];
      const ang = bl.angle + elapsed * bl.speed;
      const bx = anchorX + Math.cos(ang) * bl.radius;
      const bz = anchorZ + Math.sin(ang) * bl.radius;
      const groundY = Math.max(0, groundHeightAt(bx, bz));
      const by = Math.max(groundY + 115, bl.alt) + Math.sin(elapsed * 0.4 + i) * 4.0;
      _dummy.position.set(bx, by, bz);
      _dummy.rotation.set(0, -ang, 0);
      _dummy.scale.setScalar(1.0);
      _dummy.updateMatrix();
      blimpInst.setMatrixAt(i, _dummy.matrix);
      blimpLedInst.setMatrixAt(i, _dummy.matrix);
    }
    blimpInst.instanceMatrix.needsUpdate = true;
    blimpLedInst.instanceMatrix.needsUpdate = true;

    // 3. Update Commercial Airliners
    for (let i = 0; i < PLANE_COUNT; i++) {
      const p = planeStates[i];
      const travel = ((elapsed * p.speed + p.progress) % 4200) - 2100;
      const dirX = Math.sin(p.heading);
      const dirZ = Math.cos(p.heading);
      const px = anchorX + p.offsetX + dirX * travel;
      const pz = anchorZ + p.offsetZ + dirZ * travel;
      const groundY = Math.max(0, groundHeightAt(px, pz));
      _dummy.position.set(px, Math.max(groundY + 185, p.alt), pz);
      _dummy.rotation.set(0, p.heading, 0);
      _dummy.scale.setScalar(1.0);
      _dummy.updateMatrix();
      planeInst.setMatrixAt(i, _dummy.matrix);
      contrailInst.setMatrixAt(i, _dummy.matrix);
    }
    planeInst.instanceMatrix.needsUpdate = true;
    contrailInst.instanceMatrix.needsUpdate = true;

    // 4. Update Slewing Construction Tower Cranes (only visible in urban/metro zones & dry ground)
    craneMastInst.visible = inUrbanZone;
    craneJibInst.visible = inUrbanZone;
    if (inUrbanZone) {
      for (let i = 0; i < CRANE_COUNT; i++) {
        const gy = craneGroundYs[i];
        const cx = anchorX + craneOffsets[i][0];
        const cz = anchorZ + craneOffsets[i][1];
        if (!craneSiteValid[i] || gy < -0.5) {
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          craneMastInst.setMatrixAt(i, _dummy.matrix);
          craneJibInst.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        _dummy.position.set(cx, gy, cz);
        _dummy.rotation.set(0, i * 1.1, 0);
        _dummy.scale.setScalar(1.0);
        _dummy.updateMatrix();
        craneMastInst.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(cx, gy + 72, cz);
        _dummy.rotation.set(0, Math.sin(elapsed * 0.22 + i * 1.7) * 1.35 + i, 0);
        _dummy.updateMatrix();
        craneJibInst.setMatrixAt(i, _dummy.matrix);
      }
      craneMastInst.instanceMatrix.needsUpdate = true;
      craneJibInst.instanceMatrix.needsUpdate = true;
    }

    // 5. Twilight & Night Sky Fireworks Starbursts
    const showFireworks = inUrbanZone && (timeOfDay === 'night' || timeOfDay === 'twilight');
    fireworkInst.visible = showFireworks;
    if (showFireworks) {
      for (let i = 0; i < SPARK_COUNT; i++) {
        const sp = sparkDirs[i];
        const cycle = (elapsed * 0.45 + sp.burstIdx * 0.27) % 1.0;
        const bx = anchorX + Math.cos(sp.burstIdx * 1.7 + 0.5) * 340;
        const bz = anchorZ + Math.sin(sp.burstIdx * 1.7 + 0.5) * 340;
        const baseH = 120 + (sp.burstIdx % 3) * 35;
        if (cycle < 0.22) {
          // Rising mortar shell trail
          const riseT = cycle / 0.22;
          _dummy.position.set(bx, 12 + riseT * (baseH - 12), bz);
          _dummy.scale.setScalar(0.75);
        } else {
          // Expanding spherical starburst with gentle gravity droop
          const expT = (cycle - 0.22) / 0.78;
          const radius = Math.pow(expT, 0.58) * 54;
          const droop = expT * expT * 24;
          const fade = Math.max(0.001, (1 - expT) * 1.35);
          _dummy.position.set(bx + sp.dx * radius, baseH + sp.dy * radius - droop, bz + sp.dz * radius);
          _dummy.scale.setScalar(fade);
        }
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        fireworkInst.setMatrixAt(i, _dummy.matrix);
      }
      fireworkInst.instanceMatrix.needsUpdate = true;
    }

    // 6. Player Flyby / Hover Crowd Reaction Evaluator
    let reaction: WorldEventReaction = null;
    if (inUrbanZone && elapsed - lastReactionTime > 5.5) {
      const agl = playerY - groundHeightAt(playerX, playerZ);
      if (agl > 4 && agl < 36 && speedKmh > 68) {
        reaction = 'duck'; // Fast low-altitude buzz makes street crowds duck & react!
        lastReactionTime = elapsed;
      } else if (agl > 5 && agl < 28 && speedKmh >= 12 && speedKmh <= 68) {
        reaction = 'cheer'; // Low scenic flyover makes crowds wave & cheer!
        lastReactionTime = elapsed;
      } else if (agl <= 4 && speedKmh < 8) {
        reaction = 'wave';
        lastReactionTime = elapsed;
      }
    }
    return reaction;
  };

  return {
    group,
    update,
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
    },
  };
}

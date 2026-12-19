import * as THREE from 'three';
import { createLandmarkDoorPortal } from './architecture';
import type { StreetPortal } from './interiors';
import type { ObstacleRect } from './livingCity';
import type { ProceduralTextureBundle } from './proceduralTextures';
import type { UrbanShaderUniforms } from './urbanShader';

export interface ThemeParkBuildOptions {
  isDisneyland: boolean;
  centerX: number;
  centerZ: number;
  rotY?: number;
  textures: ProceduralTextureBundle;
  uniforms: UrbanShaderUniforms;
}

export interface ThemeParkInstance {
  group: THREE.Group;
  portals: StreetPortal[];
  obstacles: ObstacleRect[];
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

function makeParkSignTex(title: string, subtitle: string, bg: string, fg: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 54px Georgia, serif';
  ctx.fillText(title, 256, 62, 460);
  ctx.fillStyle = accent;
  ctx.font = '800 24px Arial, sans-serif';
  ctx.fillText(subtitle, 256, 114, 460);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function toWorldXZ(cx: number, cz: number, rotY: number, lx: number, lz: number): [number, number] {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos];
}

/**
 * Procedural Disneyland Resort & City Theme Park Builder (Quest 3 90Hz-optimized, Zero-GC animation):
 * - Sleeping Beauty / Cinderella Fairy-Tale Castle (in Disneyland flagship mode)
 * - Giant Animated Ferris Wheel with 16 upright-swinging colorful passenger gondolas + rim fairy lights
 * - Animated Steel Roller Coaster with banked CatmullRom spline track, pylons & moving 4-car coaster train
 * - Spinning Circus Carousel with striped canopy & bobbing horses
 * - Space Mountain Geodesic Dome + Main Street U.S.A. colorful shops + Entry Arch + Kiosks
 */
export function createThemePark(opts: ThemeParkBuildOptions): ThemeParkInstance {
  const root = new THREE.Group();
  const rotY = opts.rotY ?? 0;
  root.position.set(opts.centerX, 0, opts.centerZ);
  root.rotation.y = rotY;

  const portals: StreetPortal[] = [];
  const obstacles: ObstacleRect[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const addLocalObstacle = (lx: number, lz: number, hw: number, hd: number) => {
    const pts = [
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx - hw, lz - hd),
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx + hw, lz - hd),
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx - hw, lz + hd),
      toWorldXZ(opts.centerX, opts.centerZ, rotY, lx + hw, lz + hd),
    ];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [wx, wz] of pts) {
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    obstacles.push({ minX, maxX, minZ, maxZ });
  };

  // Shared materials with crisp world-scaled UV tiling (zero stretched polka-dot surfaces!)
  const plazaW = opts.isDisneyland ? 250 : 145;
  const plazaD = opts.isDisneyland ? 260 : 155;
  const plazaTex = track(opts.textures.concrete.clone());
  plazaTex.wrapS = THREE.RepeatWrapping;
  plazaTex.wrapT = THREE.RepeatWrapping;
  plazaTex.repeat.set(Math.max(8, Math.round(plazaW / 12)), Math.max(8, Math.round(plazaD / 12)));
  plazaTex.needsUpdate = true;

  const brickTex = track(opts.textures.brick.clone());
  brickTex.wrapS = THREE.RepeatWrapping;
  brickTex.wrapT = THREE.RepeatWrapping;
  brickTex.repeat.set(opts.isDisneyland ? 6 : 4, Math.max(10, Math.round(plazaD / 8)));
  brickTex.needsUpdate = true;

  const plazaMat = track(
    new THREE.MeshStandardMaterial({
      map: plazaTex,
      color: opts.isDisneyland ? '#e2d9ce' : '#cbd5e1',
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const brickPathMat = track(
    new THREE.MeshStandardMaterial({
      map: brickTex,
      color: '#b86852',
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const whiteSteelMat = track(new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.36, metalness: 0.42 }));
  const darkSteelMat = track(new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.44, metalness: 0.62 }));
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.25,
      metalness: 0.78,
      emissive: '#d97706',
      emissiveIntensity: 0.18,
    })
  );
  const castleStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: opts.textures.sandstone,
      color: '#f3e7e3',
      roughness: 0.76,
      metalness: 0.04,
    })
  );
  const castleWallUpperMat = track(
    new THREE.MeshStandardMaterial({
      map: opts.textures.concrete,
      color: '#fce7f3',
      roughness: 0.68,
    })
  );
  const royalBlueRoofMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1d4ed8',
      roughness: 0.35,
      metalness: 0.22,
      emissive: '#1e3a8a',
      emissiveIntensity: 0.14,
    })
  );
  const moatWaterMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#0284c7',
      roughness: 0.12,
      metalness: 0.15,
      clearcoat: 1.0,
      emissive: '#0369a1',
      emissiveIntensity: 0.12,
    })
  );
  const fairyLightMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#fde047',
      emissiveIntensity: 1.65,
      roughness: 0.2,
    })
  );
  const redTrackMat = track(
    new THREE.MeshStandardMaterial({
      color: '#dc2626',
      roughness: 0.34,
      metalness: 0.58,
    })
  );
  const coasterCarMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.28,
      metalness: 0.45,
      emissive: '#b45309',
      emissiveIntensity: 0.18,
    })
  );

  // 1. Park Plaza Deck & Red-Brick Esplanade (grounded foundation skirt prevents edge floating)
  const plazaFoundation = new THREE.Mesh(
    track(new THREE.BoxGeometry(plazaW + 4, 1.8, plazaD + 4)),
    darkSteelMat
  );
  plazaFoundation.position.set(0, -0.92, 0);
  root.add(plazaFoundation);

  const plaza = new THREE.Mesh(track(new THREE.BoxGeometry(plazaW, 0.16, plazaD)), plazaMat);
  plaza.position.set(0, 0.02, 0);
  plaza.receiveShadow = true;
  root.add(plaza);

  const esplanade = new THREE.Mesh(
    track(new THREE.BoxGeometry(opts.isDisneyland ? 24 : 14, 0.08, plazaD * 0.88)),
    brickPathMat
  );
  esplanade.position.set(0, 0.08, opts.isDisneyland ? 18 : 6);
  root.add(esplanade);

  // Park Welcome Arch at +Z entrance
  const archZ = plazaD * 0.46;
  const archGroup = new THREE.Group();
  const pillarGeo = track(new THREE.CylinderGeometry(1.1, 1.35, 11.5, 10));
  for (const sx of [-11, 11]) {
    const pillar = new THREE.Mesh(pillarGeo, castleStoneMat);
    pillar.position.set(sx, 5.75, 0);
    archGroup.add(pillar);
    const finial = new THREE.Mesh(track(new THREE.ConeGeometry(1.6, 3.8, 10)), royalBlueRoofMat);
    finial.position.set(sx, 13.4, 0);
    archGroup.add(finial);
  }
  const archBeam = new THREE.Mesh(track(new THREE.BoxGeometry(24, 3.8, 1.8)), royalBlueRoofMat);
  archBeam.position.set(0, 10.6, 0);
  archGroup.add(archBeam);
  const signTex = track(
    makeParkSignTex(
      opts.isDisneyland ? 'DISNEYLAND' : 'STARLIGHT PARK',
      opts.isDisneyland ? 'MAGIC KINGDOM RESORT • EST. 1955' : 'FERRIS WHEEL • HYPER COASTER • CAROUSEL',
      '#1e3a8a',
      '#fef08a',
      '#facc15'
    )
  );
  const signMat = track(
    new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.45,
      roughness: 0.35,
    })
  );
  const signFront = new THREE.Mesh(track(new THREE.PlaneGeometry(21, 3.4)), signMat);
  signFront.position.set(0, 10.6, 0.94);
  const signBack = signFront.clone();
  signBack.position.set(0, 10.6, -0.94);
  signBack.rotation.y = Math.PI;
  archGroup.add(signFront, signBack);
  archGroup.position.set(0, 0.1, archZ);
  root.add(archGroup);

  // 2. FAIRY-TALE SLEEPING BEAUTY / CINDERELLA CASTLE (Disneyland Centerpiece!)
  if (opts.isDisneyland) {
    const castle = new THREE.Group();
    castle.position.set(0, 0.1, -24);

    // Moat & Drawbridge
    const moat = new THREE.Mesh(track(new THREE.CylinderGeometry(36, 36, 0.18, 28)), moatWaterMat);
    moat.position.set(0, 0.02, 0);
    castle.add(moat);

    const moatRim = new THREE.Mesh(track(new THREE.TorusGeometry(36, 1.1, 8, 32)), castleStoneMat);
    moatRim.rotation.x = Math.PI / 2;
    moatRim.position.set(0, 0.35, 0);
    castle.add(moatRim);

    const drawbridge = new THREE.Mesh(track(new THREE.BoxGeometry(10.5, 0.65, 23)), brickPathMat);
    drawbridge.position.set(0, 0.48, 29);
    castle.add(drawbridge);
    // Drawbridge stone balustrades & bridge lanterns
    for (const bx of [-5.1, 5.1]) {
      const rail = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 1.35, 22)), castleStoneMat);
      rail.position.set(bx, 1.4, 29);
      castle.add(rail);
      for (const lz of [20, 29, 38]) {
        const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.85, 2.2, 0.85)), castleStoneMat);
        post.position.set(bx, 1.85, lz);
        const lamp = new THREE.Mesh(track(new THREE.SphereGeometry(0.38, 8, 6)), fairyLightMat);
        lamp.position.set(bx, 3.15, lz);
        castle.add(post, lamp);
      }
    }

    // Stone Keep Base (left + right wings leaving grand walkable central archway)
    for (const sx of [-12.5, 12.5]) {
      const wing = new THREE.Mesh(track(new THREE.BoxGeometry(15, 18, 22)), castleStoneMat);
      wing.position.set(sx, 9, 0);
      castle.add(wing);
      // Crenellated stone battlements along top parapet
      for (let m = -6; m <= 6; m += 3) {
        const merlon = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 1.5, 1.2)), castleStoneMat);
        merlon.position.set(sx + m, 18.75, 10.6);
        castle.add(merlon);
      }
      addLocalObstacle(sx, -24, 7.6, 11.2);
    }
    // Arch bridge over central passageway
    const gateBridge = new THREE.Mesh(track(new THREE.BoxGeometry(12, 8.5, 18)), castleStoneMat);
    gateBridge.position.set(0, 14.2, 0);
    castle.add(gateBridge);

    // Upper Pastel Palace Tier + arched gothic window accents
    const upperKeep = new THREE.Mesh(track(new THREE.BoxGeometry(24, 16, 17)), castleWallUpperMat);
    upperKeep.position.set(0, 26, -1.5);
    castle.add(upperKeep);
    const gothicWinMat = track(
      new THREE.MeshStandardMaterial({
        color: '#1e3a8a',
        emissive: '#60a5fa',
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.3,
      })
    );
    for (const wx of [-8.2, 8.2]) {
      const gWin = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 4.6, 0.35)), gothicWinMat);
      gWin.position.set(wx, 25.2, 7.12);
      const gTrim = new THREE.Mesh(track(new THREE.BoxGeometry(2.5, 5.0, 0.2)), goldMat);
      gTrim.position.set(wx, 25.2, 7.04);
      castle.add(gWin, gTrim);
    }

    // Glowing Rose Stained-Glass Medallion above archway
    const roseMat = track(
      new THREE.MeshStandardMaterial({
        color: '#fde047',
        emissive: '#f59e0b',
        emissiveIntensity: 0.85,
        roughness: 0.22,
      })
    );
    const roseWindow = new THREE.Mesh(track(new THREE.CylinderGeometry(3.2, 3.2, 0.4, 16)), roseMat);
    roseWindow.rotation.x = Math.PI / 2;
    roseWindow.position.set(0, 25.5, 7.2);
    castle.add(roseWindow);

    // 9 Iconic Castle Spires & Turrets (Central grand spire reaches ~74m!)
    const spireSpecs: Array<[number, number, number, number, number]> = [
      [0, -2.5, 34, 4.4, 26],       // Central tallest spire
      [-9.5, 5.5, 22, 3.0, 16],     // Front-left tower
      [9.5, 5.5, 22, 3.0, 16],      // Front-right tower
      [-18.5, 8.5, 16, 2.8, 12],    // Outer front-left turret
      [18.5, 8.5, 16, 2.8, 12],     // Outer front-right turret
      [-16.5, -8.5, 19, 3.1, 14],   // Rear-left turret
      [16.5, -8.5, 19, 3.1, 14],    // Rear-right turret
      [-6.5, -9.5, 27, 2.6, 17],    // Rear inner-left spire
      [6.5, -9.5, 27, 2.6, 17],     // Rear inner-right spire
    ];
    for (const [tx, tz, baseH, r, roofH] of spireSpecs) {
      const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(r * 0.88, r, baseH, 12)), castleWallUpperMat);
      shaft.position.set(tx, baseH * 0.5, tz);
      castle.add(shaft);

      const goldRing = new THREE.Mesh(track(new THREE.CylinderGeometry(r * 1.05, r * 1.05, 0.9, 12)), goldMat);
      goldRing.position.set(tx, baseH + 0.3, tz);
      castle.add(goldRing);

      const roof = new THREE.Mesh(track(new THREE.ConeGeometry(r * 1.18, roofH, 12)), royalBlueRoofMat);
      roof.position.set(tx, baseH + roofH * 0.5 + 0.5, tz);
      castle.add(roof);

      const flagpole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 5)), goldMat);
      flagpole.position.set(tx, baseH + roofH + 2.4, tz);
      castle.add(flagpole);

      const pennant = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 1.0, 0.08)), goldMat);
      pennant.position.set(tx + 1.2, baseH + roofH + 3.6, tz);
      castle.add(pennant);
    }

    // Walkable Portal inside the Castle Courtyard (opens into Grand Museum / Royal Hall)
    const [pWx, pWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, 0, -14);
    portals.push(
      createLandmarkDoorPortal('museum', 'Sleeping Beauty Castle Hall', pWx, 0, pWz, 1955, rotY)
    );

    root.add(castle);

    // 2B. Space Mountain Sculpted Ribbed White Dome (Tomorrowland — east flank!)
    const smX = 76;
    const smZ = -48;
    const smGroup = new THREE.Group();
    smGroup.position.set(smX, 0.1, smZ);
    const smBaseDrum = new THREE.Mesh(track(new THREE.CylinderGeometry(28.5, 29.8, 5.2, 24)), whiteSteelMat);
    smBaseDrum.position.y = 2.6;
    smGroup.add(smBaseDrum);
    const domeGeo = track(new THREE.ConeGeometry(28.2, 32, 24, 3));
    const smMat = track(
      new THREE.MeshStandardMaterial({
        color: '#eef2f6',
        roughness: 0.34,
        metalness: 0.18,
      })
    );
    const smDome = new THREE.Mesh(domeGeo, smMat);
    smDome.position.y = 21.0;
    smGroup.add(smDome);
    // Exterior sculptural triangular fin buttresses accurately hugging the cone slope
    const slopeLen = Math.hypot(28.2, 32.0);
    const slopeTilt = Math.atan2(28.2, 32.0);
    for (let r = 0; r < 12; r++) {
      const a = (r / 12) * Math.PI * 2;
      const finPivot = new THREE.Group();
      finPivot.rotation.y = -a;
      const rib = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, slopeLen * 0.94, 1.8)), whiteSteelMat);
      rib.position.set(14.4, 20.6, 0);
      rib.rotation.z = slopeTilt;
      finPivot.add(rib);
      smGroup.add(finPivot);
    }
    const smAccentMat = track(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.95,
        roughness: 0.25,
      })
    );
    const smRing = new THREE.Mesh(track(new THREE.CylinderGeometry(29.9, 29.9, 0.75, 28, 1, true)), smAccentMat);
    smRing.position.y = 5.1;
    smGroup.add(smRing);
    const smCanopy = new THREE.Mesh(track(new THREE.BoxGeometry(14, 1.2, 9)), whiteSteelMat);
    smCanopy.position.set(0, 5.6, 28.5);
    smGroup.add(smCanopy);
    root.add(smGroup);
    addLocalObstacle(smX, smZ, 26, 26);

    const [smWx, smWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, smX, smZ + 30);
    portals.push(
      createLandmarkDoorPortal('observatory', 'Space Mountain Observatory', smWx, 0, smWz, 1977, rotY)
    );

    // 2C. Main Street U.S.A. Detailed Victorian Shops (pitched roofs, glowing storefronts, windows, & streetlamps!)
    const shopColors = ['#e8a4ae', '#ebd594', '#93b9e6', '#98d6be', '#c9bfe8', '#ecc498'];
    const storeWinMat = track(
      new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#f59e0b',
        emissiveIntensity: 0.55,
        roughness: 0.18,
        metalness: 0.25,
      })
    );
    const upperWinMat = track(
      new THREE.MeshStandardMaterial({
        color: '#334155',
        emissive: '#fef08a',
        emissiveIntensity: 0.22,
        roughness: 0.22,
        metalness: 0.45,
      })
    );
    const victorianRoofMat = track(
      new THREE.MeshStandardMaterial({
        color: '#3b4252',
        roughness: 0.78,
        metalness: 0.12,
      })
    );
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const sx = side * 24;
        const sz = 28 + i * 20;
        const colMat = track(
          new THREE.MeshStandardMaterial({
            map: opts.textures.brick,
            color: shopColors[(i + (side > 0 ? 3 : 0)) % shopColors.length],
            roughness: 0.78,
          })
        );
        const shop = new THREE.Mesh(track(new THREE.BoxGeometry(15, 10.6, 15.8)), colMat);
        shop.position.set(sx, 5.4, sz);
        root.add(shop);
        const cornice = new THREE.Mesh(track(new THREE.BoxGeometry(15.8, 0.85, 16.5)), whiteSteelMat);
        cornice.position.set(sx, 10.95, sz);
        root.add(cornice);
        // Pitched Victorian mansard / hip roof + decorative ridge crest
        const hipRoof = new THREE.Mesh(track(new THREE.CylinderGeometry(4.8, 10.8, 3.8, 4)), victorianRoofMat);
        hipRoof.rotation.y = Math.PI / 4;
        hipRoof.position.set(sx, 13.2, sz);
        root.add(hipRoof);
        // Front face facing the esplanade (inner side = -side)
        const faceX = sx - side * 7.56;
        // Ground-floor glowing storefront display windows + recessed center door
        for (const wz of [-4.1, 4.1]) {
          const dispFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 3.2, 4.4)), whiteSteelMat);
          dispFrame.position.set(faceX, 2.25, sz + wz);
          const dispGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 2.7, 3.9)), storeWinMat);
          dispGlass.position.set(faceX - side * 0.04, 2.25, sz + wz);
          root.add(dispFrame, dispGlass);
        }
        const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 3.3, 2.4)), darkSteelMat);
        doorFrame.position.set(faceX, 1.75, sz);
        const doorGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.34, 2.4, 1.7)), storeWinMat);
        doorGlass.position.set(faceX - side * 0.04, 2.0, sz);
        root.add(doorFrame, doorGlass);
        // Second-floor framed Victorian windows (3 across)
        for (const wz of [-4.4, 0, 4.4]) {
          const uFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 2.6, 1.9)), whiteSteelMat);
          uFrame.position.set(faceX, 7.6, sz + wz);
          const uGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 2.1, 1.4)), upperWinMat);
          uGlass.position.set(faceX - side * 0.04, 7.6, sz + wz);
          root.add(uFrame, uGlass);
        }
        // Striped entrance awning
        const awning = new THREE.Mesh(
          track(new THREE.BoxGeometry(3.2, 0.35, 13.5)),
          i % 2 === 0 ? redTrackMat : royalBlueRoofMat
        );
        awning.position.set(sx - side * 8.6, 4.25, sz);
        awning.rotation.z = side * 0.24;
        root.add(awning);
        // Victorian lamp post on sidewalk curb
        const lampPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.2, 4.6, 7)), darkSteelMat);
        lampPost.position.set(side * 13.2, 2.4, sz);
        const lampGlobe = new THREE.Mesh(track(new THREE.SphereGeometry(0.42, 8, 6)), fairyLightMat);
        lampGlobe.position.set(side * 13.2, 4.95, sz);
        root.add(lampPost, lampGlobe);

        addLocalObstacle(sx, sz, 7.8, 8.0);
      }
    }
    // Main Street Cafe & Arcade Portals
    const [cafeWx, cafeWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, -15, 48);
    portals.push(
      createLandmarkDoorPortal('cafe', 'Main Street Bakery & Cafe', cafeWx, 0, cafeWz, 2011, rotY + Math.PI / 2)
    );
    const [arcWx, arcWz] = toWorldXZ(opts.centerX, opts.centerZ, rotY, 15, 48);
    portals.push(
      createLandmarkDoorPortal('arcade', 'Tomorrowland Arcade', arcWx, 0, arcWz, 2022, rotY - Math.PI / 2)
    );
  }

  // 3. GIANT ANIMATED FERRIS WHEEL (Present in BOTH Disneyland & City Theme Parks!)
  const wheelX = opts.isDisneyland ? -76 : -34;
  const wheelZ = opts.isDisneyland ? -32 : -14;
  const wheelRadius = opts.isDisneyland ? 26 : 19;
  const hubY = wheelRadius + 6.5;

  const ferrisGroup = new THREE.Group();
  ferrisGroup.position.set(wheelX, 0.1, wheelZ);
  root.add(ferrisGroup);
  addLocalObstacle(wheelX, wheelZ, 12, 7);

  // Twin A-frame steel support legs aligned precisely from ground to axle hub
  const legSpread = 11;
  const legLen = Math.hypot(hubY, legSpread);
  const legAngle = Math.atan2(legSpread, hubY);
  const legGeo = track(new THREE.CylinderGeometry(0.55, 0.85, legLen, 8));
  for (const sz of [-4.2, 4.2]) {
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, whiteSteelMat);
      leg.position.set(sx * legSpread * 0.5, hubY * 0.5, sz);
      leg.rotation.z = sx * legAngle;
      ferrisGroup.add(leg);
    }
  }
  const axle = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 1.1, 10.5, 12)), goldMat);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(0, hubY, 0);
  ferrisGroup.add(axle);

  // Rotating Wheel Rim + Spokes + Gondolas
  const ferrisRotor = new THREE.Group();
  ferrisRotor.position.set(0, hubY, 0);
  ferrisGroup.add(ferrisRotor);

  for (const rz of [-2.4, 2.4]) {
    const outerRim = new THREE.Mesh(track(new THREE.TorusGeometry(wheelRadius, 0.52, 8, 32)), whiteSteelMat);
    outerRim.position.z = rz;
    ferrisRotor.add(outerRim);
    const innerRim = new THREE.Mesh(track(new THREE.TorusGeometry(wheelRadius * 0.72, 0.34, 6, 24)), goldMat);
    innerRim.position.z = rz;
    ferrisRotor.add(innerRim);
    const lightRing = new THREE.Mesh(track(new THREE.TorusGeometry(wheelRadius - 0.6, 0.18, 6, 32)), fairyLightMat);
    lightRing.position.z = rz * 1.14;
    ferrisRotor.add(lightRing);
  }

  const gondolaCount = 16;
  const gondolaPivots: THREE.Group[] = [];
  const gondolaColors = ['#ef4444', '#3b82f6', '#facc15', '#10b981', '#ec4899', '#8b5cf6', '#f97316', '#06b6d4'];
  const spokeGeo = track(new THREE.CylinderGeometry(0.14, 0.14, wheelRadius * 2, 5));
  const cabGeo = track(new THREE.BoxGeometry(2.6, 2.4, 3.4));
  const cabRoofGeo = track(new THREE.ConeGeometry(2.1, 0.9, 4));
  const gondolaMats = gondolaColors.map((hex) =>
    track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.38, metalness: 0.25 }))
  );

  for (let i = 0; i < gondolaCount; i++) {
    const a = (i / gondolaCount) * Math.PI * 2;
    if (i < gondolaCount / 2) {
      for (const rz of [-2.3, 2.3]) {
        const spoke = new THREE.Mesh(spokeGeo, whiteSteelMat);
        spoke.rotation.z = a;
        spoke.position.z = rz;
        ferrisRotor.add(spoke);
      }
    }
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * wheelRadius, Math.sin(a) * wheelRadius, 0);
    const hanger = new THREE.Mesh(track(new THREE.CylinderGeometry(0.1, 0.1, 1.4, 5)), darkSteelMat);
    hanger.position.y = -0.7;
    const cabin = new THREE.Mesh(cabGeo, gondolaMats[i % gondolaMats.length]);
    cabin.position.y = -2.2;
    const roof = new THREE.Mesh(cabRoofGeo, whiteSteelMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = -0.95;
    pivot.add(hanger, cabin, roof);
    ferrisRotor.add(pivot);
    gondolaPivots.push(pivot);
  }

  // 4. ANIMATED STEEL ROLLER COASTER (Smooth closed banked spline + pylons + 4-car coaster train!)
  const coasterOffsetX = opts.isDisneyland ? 72 : 30;
  const coasterOffsetZ = opts.isDisneyland ? 34 : -4;
  const cScale = opts.isDisneyland ? 1.15 : 0.78;
  const coasterGroup = new THREE.Group();
  coasterGroup.position.set(coasterOffsetX, 0.1, coasterOffsetZ);
  root.add(coasterGroup);

  const coasterPts = [
    new THREE.Vector3(-24 * cScale, 4.5, 22 * cScale),
    new THREE.Vector3(-26 * cScale, 20 * cScale, 0),
    new THREE.Vector3(-12 * cScale, 32 * cScale, -22 * cScale),
    new THREE.Vector3(14 * cScale, 12 * cScale, -24 * cScale),
    new THREE.Vector3(28 * cScale, 24 * cScale, -4 * cScale),
    new THREE.Vector3(20 * cScale, 9 * cScale, 20 * cScale),
    new THREE.Vector3(0, 15 * cScale, 28 * cScale),
  ];
  const coasterCurve = new THREE.CatmullRomCurve3(coasterPts, true, 'centripetal', 0.45);
  const trackGeo = track(new THREE.TubeGeometry(coasterCurve, 96, 0.62, 6, true));
  const coasterTrackMesh = new THREE.Mesh(trackGeo, redTrackMat);
  coasterGroup.add(coasterTrackMesh);

  // Steel support pylons (InstancedMesh — 1 draw call!)
  const pylonCount = 26;
  const pylonGeo = track(new THREE.CylinderGeometry(0.32, 0.45, 1.0, 6));
  pylonGeo.translate(0, 0.5, 0);
  const pylonInst = new THREE.InstancedMesh(pylonGeo, whiteSteelMat, pylonCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < pylonCount; i++) {
    const pt = coasterCurve.getPointAt(i / pylonCount);
    dummy.position.set(pt.x, 0, pt.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, Math.max(1, pt.y - 0.3), 1);
    dummy.updateMatrix();
    pylonInst.setMatrixAt(i, dummy.matrix);
  }
  pylonInst.instanceMatrix.needsUpdate = true;
  coasterGroup.add(pylonInst);

  // Animated 4-car Sculpted Open-Cockpit Roller Coaster Train with real seated riders
  const coasterCars: THREE.Group[] = [];
  const chassisGeo = track(new THREE.BoxGeometry(1.75, 0.42, 2.9));
  const sideCowlGeo = track(new THREE.BoxGeometry(0.18, 0.62, 2.75));
  const noseGeo = track(new THREE.CylinderGeometry(0.42, 0.86, 0.95, 8));
  noseGeo.rotateX(Math.PI / 2);
  const lapBarGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 1.38, 6));
  lapBarGeo.rotateZ(Math.PI / 2);
  const seatBackGeo = track(new THREE.BoxGeometry(1.42, 0.85, 0.22));
  const riderTorsoGeo = track(new THREE.BoxGeometry(0.42, 0.56, 0.26));
  const riderHeadGeo = track(new THREE.SphereGeometry(0.17, 7, 6));
  const seatMat = track(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.72 }));
  const skinMat = track(new THREE.MeshStandardMaterial({ color: '#e6b89c', roughness: 0.75 }));
  const riderShirtMats = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899'].map((hex) =>
    track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78 }))
  );
  for (let c = 0; c < 4; c++) {
    const car = new THREE.Group();
    const bodyMat = c === 0 ? redTrackMat : coasterCarMat;
    const chassis = new THREE.Mesh(chassisGeo, bodyMat);
    chassis.position.y = 0.55;
    const leftCowl = new THREE.Mesh(sideCowlGeo, bodyMat);
    leftCowl.position.set(-0.79, 0.96, 0);
    const rightCowl = new THREE.Mesh(sideCowlGeo, bodyMat);
    rightCowl.position.set(0.79, 0.96, 0);
    const frontCowl = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.65, 0.42)), bodyMat);
    frontCowl.position.set(0, 0.92, 1.24);
    const seatBack = new THREE.Mesh(seatBackGeo, seatMat);
    seatBack.position.set(0, 1.12, -0.78);
    const lapBar = new THREE.Mesh(lapBarGeo, darkSteelMat);
    lapBar.position.set(0, 1.16, 0.42);
    car.add(chassis, leftCowl, rightCowl, frontCowl, seatBack, lapBar);
    if (c === 0) {
      const nose = new THREE.Mesh(noseGeo, goldMat);
      nose.scale.set(1.0, 0.62, 1.0);
      nose.position.set(0, 0.84, 1.72);
      car.add(nose);
    }
    // Realistic seated riders inside the open cockpit!
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const rx = rIdx === 0 ? -0.36 : 0.36;
      const torso = new THREE.Mesh(riderTorsoGeo, riderShirtMats[(c * 2 + rIdx) % riderShirtMats.length]);
      torso.position.set(rx, 1.18, -0.18);
      const head = new THREE.Mesh(riderHeadGeo, skinMat);
      head.position.set(rx, 1.64, -0.16);
      car.add(torso, head);
    }
    coasterGroup.add(car);
    coasterCars.push(car);
  }

  // 5. SPINNING CAROUSEL WITH STRIPED CANOPY & BOBBING HORSES
  const carX = opts.isDisneyland ? -56 : 10;
  const carZ = opts.isDisneyland ? 44 : 26;
  const carouselGroup = new THREE.Group();
  carouselGroup.position.set(carX, 0.1, carZ);
  root.add(carouselGroup);
  addLocalObstacle(carX, carZ, 9.5, 9.5);

  const carBase = new THREE.Mesh(track(new THREE.CylinderGeometry(8.8, 9.2, 0.75, 18)), castleStoneMat);
  carBase.position.y = 0.375;
  carouselGroup.add(carBase);

  const carRoof = new THREE.Mesh(track(new THREE.ConeGeometry(9.4, 4.2, 16)), redTrackMat);
  carRoof.position.y = 7.8;
  carouselGroup.add(carRoof);

  const carTrim = new THREE.Mesh(track(new THREE.CylinderGeometry(9.45, 9.45, 0.85, 16)), fairyLightMat);
  carTrim.position.y = 5.6;
  carouselGroup.add(carTrim);

  const carCore = new THREE.Mesh(track(new THREE.CylinderGeometry(1.6, 1.8, 5.8, 12)), goldMat);
  carCore.position.y = 3.2;
  carouselGroup.add(carCore);

  const carouselRotor = new THREE.Group();
  carouselGroup.add(carouselRotor);
  const horseMeshes: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  const horsePoleGeo = track(new THREE.CylinderGeometry(0.08, 0.08, 5.2, 5));
  const horseBodyGeo = track(new THREE.BoxGeometry(0.65, 0.85, 1.65));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const rad = i % 2 === 0 ? 6.6 : 4.6;
    const hx = Math.cos(a) * rad;
    const hz = Math.sin(a) * rad;
    const pole = new THREE.Mesh(horsePoleGeo, goldMat);
    pole.position.set(hx, 3.2, hz);
    carouselRotor.add(pole);

    const horse = new THREE.Mesh(horseBodyGeo, gondolaMats[i % gondolaMats.length]);
    horse.position.set(hx, 2.2, hz);
    horse.rotation.y = -a;
    carouselRotor.add(horse);
    horseMeshes.push({ mesh: horse, phase: i * 0.85 });
  }

  // 6. Colorful Food / Balloon / Churro Kiosks around plaza
  const kioskOffsets: Array<[number, number, string]> = opts.isDisneyland
    ? [
        [-28, 10, '#ec4899'],
        [28, 10, '#0ea5e9'],
        [-42, -8, '#f59e0b'],
        [42, -8, '#10b981'],
      ]
    : [
        [-14, 24, '#ec4899'],
        [30, 26, '#0ea5e9'],
      ];
  const kioskBodyGeo = track(new THREE.BoxGeometry(4.4, 3.2, 3.2));
  const kioskTopGeo = track(new THREE.ConeGeometry(3.4, 1.6, 4));
  for (const [kx, kz, hex] of kioskOffsets) {
    const kMat = track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.45 }));
    const kb = new THREE.Mesh(kioskBodyGeo, whiteSteelMat);
    kb.position.set(kx, 1.7, kz);
    const kt = new THREE.Mesh(kioskTopGeo, kMat);
    kt.rotation.y = Math.PI / 4;
    kt.position.set(kx, 4.1, kz);
    root.add(kb, kt);
    addLocalObstacle(kx, kz, 2.5, 2.0);
  }

  // Zero-GC scratch vectors for animated roller coaster
  const scratchPos = new THREE.Vector3();
  const scratchNext = new THREE.Vector3();

  const update = (elapsed: number, _dt: number) => {
    // 1. Rotate Ferris wheel & counter-rotate gondolas so cabins hang vertically!
    const wheelAngle = elapsed * 0.22;
    ferrisRotor.rotation.z = wheelAngle;
    for (let i = 0; i < gondolaPivots.length; i++) {
      gondolaPivots[i].rotation.z = -wheelAngle + Math.sin(elapsed * 1.4 + i) * 0.04;
    }

    // 2. Spin Carousel & bob painted horses
    carouselRotor.rotation.y = elapsed * 0.55;
    for (let i = 0; i < horseMeshes.length; i++) {
      const h = horseMeshes[i];
      h.mesh.position.y = 2.25 + Math.sin(elapsed * 2.6 + h.phase) * 0.48;
    }

    // 3. Drive 4-car Roller Coaster Train smoothly along banked spline
    const baseU = (elapsed * 0.068) % 1;
    for (let c = 0; c < coasterCars.length; c++) {
      const u = (baseU - c * 0.014 + 1) % 1;
      const uNext = (u + 0.006) % 1;
      coasterCurve.getPointAt(u, scratchPos);
      coasterCurve.getPointAt(uNext, scratchNext);
      coasterCars[c].position.copy(scratchPos);
      coasterCars[c].lookAt(
        coasterGroup.position.x + scratchNext.x,
        coasterGroup.position.y + scratchNext.y,
        coasterGroup.position.z + scratchNext.z
      );
    }
  };

  return {
    group: root,
    portals,
    obstacles,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

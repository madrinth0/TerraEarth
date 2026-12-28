import * as THREE from 'three';
import type { TimeOfDayPreset, WeatherPreset } from '../types';
import { BALLOON_PATTERNS, aircraftMaterial, buildAirliner, buildBalloon, buildBlimp, buildTowerCrane } from './aircraft';

export type WorldEventReaction = 'cheer' | 'duck' | null;

export interface WorldEventContext {
  elapsed: number;
  player: THREE.Vector3;
  speedKmh: number;
  timeOfDay: TimeOfDayPreset;
  weather: WeatherPreset;
  /** Streets and buildings around the player. */
  urban: boolean;
  /** Place whose sky lights up every night. */
  nightlyShow: boolean;
  groundHeightAt: (x: number, z: number) => number;
  /** Open country, fit for balloons to lift off from. */
  isOpenCountry: (x: number, z: number) => boolean;
  isBuildingSite: (x: number, z: number) => boolean;
}

export interface WorldEventsHandle {
  group: THREE.Group;
  update: (ctx: WorldEventContext) => WorldEventReaction;
  /** Fireworks near a point for a few seconds, whatever the hour. */
  celebrate: (x: number, z: number, seconds: number) => void;
  dispose: () => void;
}

const BALLOON_CELL = 3200, CRANE_CELL = 1000, SLOT = 600;
const FAIR: readonly WeatherPreset[] = ['clear', 'partly-cloudy'];

export function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Balloons rise in one stretch of open country out of twenty-five; a cell never changes its mind. */
export const balloonMeet = (cx: number, cz: number): boolean => hash3(cx, cz, 7) < 0.04;
/** One ten-minute spell in sixteen brings an airship over a city. */
export const blimpSlot = (slot: number): boolean => hash3(slot, 3, 11) < 0.06;
const fireworkSlot = (slot: number): boolean => hash3(slot, 5, 23) < 0.05;

const BURSTS = 5, SPARKS = 130;

function createFireworks(): { points: THREE.Points; bursts: THREE.Vector4[]; colors: THREE.Color[]; time: { value: number } } {
  const count = BURSTS * SPARKS, dir = new Float32Array(count * 3), seed = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * Math.random(), a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y), speed = 0.82 + Math.random() * 0.22;
    dir.set([Math.cos(a) * r * speed, y * speed, Math.sin(a) * r * speed], i * 3);
    seed.set([Math.floor(i / SPARKS), Math.random()], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dir, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
  const bursts = Array.from({ length: BURSTS }, () => new THREE.Vector4(0, 0, 0, -99)), colors = bursts.map(() => new THREE.Color());
  const time = { value: 0 };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: time, uBurst: { value: bursts }, uColor: { value: colors } },
    vertexShader: `attribute vec2 aSeed; uniform float uTime; uniform vec4 uBurst[ ${BURSTS} ]; uniform vec3 uColor[ ${BURSTS} ]; varying vec3 vC;
      void main() { int b = int( aSeed.x + 0.5 ); vec4 at = uBurst[ b ]; float t = uTime - at.w; vec3 p = at.xyz; float glow = 0.0;
        if ( t > 0.0 && t < 1.6 ) { // The shell climbs, trailing sparks.
          float up = 1.0 - pow( 1.0 - t / 1.6, 2.0 ); p.y = mix( at.y - 150.0, at.y, max( 0.0, up - aSeed.y * 0.10 ) ); p.xz += position.xz * aSeed.y * 1.5; glow = ( 1.0 - aSeed.y ) * 0.35; vC = vec3( 1.0, 0.75, 0.4 ) * glow;
        } else if ( t >= 1.6 && t < 5.2 ) {
          float s = t - 1.6; p += position * 62.0 * ( 1.0 - exp( - s * 1.9 ) ); p.y -= 4.2 * s * s;
          glow = pow( max( 0.0, 1.0 - s / ( 2.4 + aSeed.y * 1.2 ) ), 1.3 ) * ( s > 1.6 ? 0.55 + 0.45 * sin( s * 60.0 + aSeed.y * 90.0 ) : 1.0 ) + exp( - s * 9.0 ) * 2.0; vC = mix( vec3( 1.0, 0.95, 0.85 ), uColor[ b ], smoothstep( 0.0, 0.35, s ) ) * glow;
        }
        vec4 mv = viewMatrix * vec4( p, 1.0 ); gl_PointSize = glow <= 0.0 ? 0.0 : clamp( 2600.0 / - mv.z, 2.0, 14.0 ); gl_Position = glow <= 0.0 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * mv; }`,
    fragmentShader: 'varying vec3 vC; void main() { float d = 1.0 - length( gl_PointCoord - 0.5 ) * 2.0; gl_FragColor = vec4( vC * max( d, 0.0 ) * 2.2, 1.0 ); }',
  }));
  points.frustumCulled = false;
  points.visible = false;
  return { points, bursts, colors, time };
}

/** Rare sights in the sky and over the rooftops. Everything keeps its own place or course; nothing follows the player. */
export function createWorldEventsSystem(onFirework: (distance: number) => void): WorldEventsHandle {
  const group = new THREE.Group();
  group.name = 'DynamicWorldEvents';
  const material = aircraftMaterial();
  const make = (geometry: THREE.BufferGeometry, mat: THREE.Material = material) => { const mesh = new THREE.Mesh(geometry, mat); mesh.visible = false; group.add(mesh); return mesh; };

  // Aircraft that most visits never show are only modelled once one is due.
  let balloons: THREE.Mesh[] | null = null, flames: THREE.Mesh[] = [], blimp: THREE.Mesh | null = null, cranes: Array<{ mast: THREE.Mesh; jib: THREE.Mesh; phase: number }> | null = null;
  const cloths = BALLOON_PATTERNS.map(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide, emissive: '#ff8a3c', emissiveIntensity: 0 }));
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb35c' });
  const airliners = ['#1d4f86', '#a62b30'].map((livery) => make(buildAirliner(livery)));
  const trailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: 'varying vec2 vAt; void main() { float edge = 1.0 - abs( vAt.x * 2.0 - 1.0 ); gl_FragColor = vec4( vec3( 0.95 ), smoothstep( 0.0, 0.9, edge ) * smoothstep( 1.0, 0.97, vAt.y ) * vAt.y * vAt.y * 0.4 ); }',
  });
  // Two ribbons that begin behind the engines and widen as they age.
  const ribbon = new THREE.BufferGeometry();
  ribbon.setAttribute('position', new THREE.Float32BufferAttribute([-5.75, 5.75].flatMap((x) => [x - 9, 0, -700, x + 9, 0, -700, x - 0.5, 0, -14, x + 0.5, 0, -14]), 3));
  ribbon.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1], 2));
  ribbon.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  airliners.forEach((plane) => plane.add(new THREE.Mesh(ribbon, trailMat)));

  const fireworks = createFireworks();
  group.add(fireworks.points);
  const palette = ['#ff5a4a', '#5ab8ff', '#ffd25a', '#b78cff', '#6bffb0', '#ff9a4a'];
  let show = { x: 0, z: 0, until: -1 }, nextBurst = 0, nextSlot = 0;
  const heard = new Float32Array(BURSTS).fill(-1);

  let cellX = NaN, cellZ = NaN, meet: { x: number; z: number; ground: number } | null = null;
  let craneX = NaN, craneZ = NaN, lastReaction = -60;

  const setMeet = (ctx: WorldEventContext) => {
    const cx = Math.floor(ctx.player.x / BALLOON_CELL), cz = Math.floor(ctx.player.z / BALLOON_CELL);
    if (cx === cellX && cz === cellZ) return;
    cellX = cx; cellZ = cz; meet = null;
    let best = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (!balloonMeet(cx + i, cz + j)) continue;
      const x = (cx + i + 0.3 + 0.4 * hash3(cx + i, cz + j, 8)) * BALLOON_CELL, z = (cz + j + 0.3 + 0.4 * hash3(cx + i, cz + j, 9)) * BALLOON_CELL, d = Math.hypot(x - ctx.player.x, z - ctx.player.z);
      const ground = ctx.groundHeightAt(x, z);
      if (d < best && ground > 0 && ctx.isOpenCountry(x, z)) { best = d; meet = { x, z, ground }; }
    }
  };

  const updateBalloons = (ctx: WorldEventContext, fair: boolean) => {
    setMeet(ctx);
    const shown = fair && meet !== null;
    if (shown && !balloons) {
      balloons = BALLOON_PATTERNS.map((pattern, i) => make(buildBalloon(pattern), cloths[i]));
      flames = balloons.map((balloon) => { const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 2.4, 10).translate(0, 3.9, 0), flameMat); balloon.add(flame); return flame; });
    }
    balloons?.forEach((balloon, i) => {
      balloon.visible = shown && i < 1 + Math.floor(hash3(cellX, cellZ, 12) * 3);
      if (!balloon.visible || !meet) return;
      const t = ctx.elapsed * 0.012 + i * 2.1, burn = Math.sin(ctx.elapsed * 0.5 + i * 2.4) > 0.72;
      balloon.position.set(meet.x + Math.sin(t * 0.7 + i) * 260 + i * 90, meet.ground + 95 + i * 45 + Math.sin(t * 1.9) * 26, meet.z + Math.cos(t * 0.6 + i * 1.3) * 240);
      balloon.rotation.y = t * 0.5;
      flames[i].visible = burn;
      flames[i].scale.setScalar(0.85 + 0.15 * Math.sin(ctx.elapsed * 31));
      cloths[i].emissiveIntensity += ((burn ? 0.16 : 0) - cloths[i].emissiveIntensity) * 0.12;
    });
  };

  const updateBlimp = (ctx: WorldEventContext, fair: boolean) => {
    const slot = Math.floor(ctx.elapsed / SLOT), due = fair && ctx.urban && blimpSlot(slot);
    if (due && !blimp) { blimp = make(buildBlimp('#a62b30')); blimp.userData.slot = -1; }
    if (!blimp) return;
    if (due && blimp.userData.slot !== slot) {
      // One straight pass across the city, begun and ended out in the haze.
      const heading = hash3(slot, 1, 2) * Math.PI * 2, side = (hash3(slot, 1, 3) - 0.5) * 900;
      Object.assign(blimp.userData, { slot, heading, x: Math.round(ctx.player.x) + Math.cos(heading) * side, z: Math.round(ctx.player.z) - Math.sin(heading) * side, ground: Math.max(0, ctx.groundHeightAt(ctx.player.x, ctx.player.z)) });
    }
    blimp.visible = fair && blimp.userData.slot === slot;
    if (!blimp.visible) return;
    const { heading, x, z, ground } = blimp.userData, along = (ctx.elapsed % SLOT) * 12 - 3600;
    blimp.position.set(x + Math.sin(heading) * along, ground + 470 + Math.sin(ctx.elapsed * 0.21) * 5, z + Math.cos(heading) * along);
    blimp.rotation.set(Math.sin(ctx.elapsed * 0.17) * 0.03, heading, 0);
  };

  const updateAirliners = (ctx: WorldEventContext) => {
    airliners.forEach((plane, i) => {
      const run = 26000, speed = 165 + i * 20, turn = Math.floor((ctx.elapsed * speed + i * 15000) / run), along = ((ctx.elapsed * speed + i * 15000) % run) - run / 2;
      if (plane.userData.turn !== turn) Object.assign(plane.userData, { turn, heading: hash3(turn, i, 41) * Math.PI * 2, x: ctx.player.x + (hash3(turn, i, 42) - 0.5) * 5000, z: ctx.player.z + (hash3(turn, i, 43) - 0.5) * 5000 });
      const { heading, x, z } = plane.userData;
      plane.visible = true;
      plane.position.set(x + Math.sin(heading) * along, 1350 + i * 260, z + Math.cos(heading) * along);
      plane.rotation.y = heading;
    });
  };

  const updateCranes = (ctx: WorldEventContext) => {
    const cx = Math.floor(ctx.player.x / CRANE_CELL), cz = Math.floor(ctx.player.z / CRANE_CELL);
    if (cx !== craneX || cz !== craneZ) {
      craneX = cx; craneZ = cz;
      const sites: Array<[number, number, number]> = [];
      for (let i = -1; i <= 1 && sites.length < 2; i++) for (let j = -1; j <= 1 && sites.length < 2; j++) {
        const x = (cx + i + 0.2 + 0.6 * hash3(cx + i, cz + j, 61)) * CRANE_CELL, z = (cz + j + 0.2 + 0.6 * hash3(cx + i, cz + j, 62)) * CRANE_CELL, y = ctx.groundHeightAt(x, z);
        if (hash3(cx + i, cz + j, 60) < 0.4 && y > 0.8 && Math.abs(ctx.groundHeightAt(x + 14, z) - y) < 2 && Math.abs(ctx.groundHeightAt(x, z + 14) - y) < 2 && ctx.isBuildingSite(x, z)) sites.push([x, y, z]);
      }
      if (sites.length && !cranes) {
        const { mast, jib } = buildTowerCrane(92, 46);
        cranes = [0, 1].map((phase) => ({ mast: make(mast), jib: make(jib), phase }));
      }
      cranes?.forEach((crane, i) => {
        crane.mast.visible = crane.jib.visible = i < sites.length;
        if (i < sites.length) { crane.mast.position.set(...sites[i]); crane.jib.position.set(sites[i][0], sites[i][1] + 93.4, sites[i][2]); }
      });
    }
    cranes?.forEach(({ jib, phase }) => { jib.rotation.y = Math.sin(ctx.elapsed * 0.05 + phase * 1.7) * 1.5 + phase; });
  };

  const updateFireworks = (ctx: WorldEventContext, clear: boolean) => {
    const { elapsed } = ctx, dark = ctx.timeOfDay === 'night' || ctx.timeOfDay === 'twilight', slot = Math.floor(elapsed / SLOT);
    if (dark && clear && ctx.urban && slot !== nextSlot - 1 && (ctx.nightlyShow || fireworkSlot(slot))) {
      nextSlot = slot + 1;
      const a = hash3(slot, 2, 77) * Math.PI * 2;
      show = { x: ctx.player.x + Math.sin(a) * 420, z: ctx.player.z + Math.cos(a) * 420, until: elapsed + 90 };
    }
    fireworks.time.value = elapsed;
    let live = false;
    fireworks.bursts.forEach((burst, i) => {
      if (elapsed < show.until && elapsed > nextBurst && elapsed - burst.w > 5.4) {
        burst.set(show.x + (Math.random() - 0.5) * 190, Math.max(0, ctx.groundHeightAt(show.x, show.z)) + 170 + Math.random() * 70, show.z + (Math.random() - 0.5) * 190, elapsed);
        fireworks.colors[i].set(palette[Math.floor(Math.random() * palette.length)]);
        heard[i] = elapsed + 1.6 + Math.hypot(burst.x - ctx.player.x, burst.y - ctx.player.y, burst.z - ctx.player.z) / 343;
        nextBurst = elapsed + 0.5 + Math.random() * 1.7;
      }
      if (heard[i] > 0 && elapsed > heard[i]) { heard[i] = -1; onFirework(Math.hypot(burst.x - ctx.player.x, burst.y - ctx.player.y, burst.z - ctx.player.z)); }
      live ||= elapsed - burst.w < 5.4;
    });
    fireworks.points.visible = live;
  };

  return {
    group,
    update: (ctx) => {
      const clear = FAIR.includes(ctx.weather), day = ctx.timeOfDay === 'golden-hour' || ctx.timeOfDay === 'crisp-noon';
      updateBalloons(ctx, clear && day);
      updateBlimp(ctx, clear && day);
      updateAirliners(ctx);
      updateCranes(ctx);
      updateFireworks(ctx, clear);
      if (!ctx.urban || ctx.elapsed - lastReaction < 6) return null;
      const above = ctx.player.y - ctx.groundHeightAt(ctx.player.x, ctx.player.z);
      const reaction = above > 4 && above < 36 && ctx.speedKmh > 68 ? 'duck' : above > 5 && above < 28 && ctx.speedKmh >= 12 && ctx.speedKmh <= 68 && ctx.elapsed - lastReaction > 60 ? 'cheer' : null;
      if (reaction) lastReaction = ctx.elapsed;
      return reaction;
    },
    celebrate: (x, z, seconds) => { show = { x, z, until: fireworks.time.value + seconds }; nextBurst = 0; },
    dispose: () => {
      group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      [material, flameMat, trailMat, ...cloths, fireworks.points.material as THREE.Material].forEach((m) => m.dispose());
    },
  };
}

import * as THREE from 'three';
import { createAlien, createAlienCrowd, type Alien, type AlienKind } from './alienModels';
import type { BuildingFootprintMeta } from './proceduralCrowdBehavior';

/** Full figures at once; everybody further off is part of one plain crowd. */
const FULL = 9, CLOSE = 38;
interface Person { x: number; z: number; yaw: number; to: { x: number; z: number } | null; seed: number }

export interface Inhabitants {
  group: THREE.Group;
  update(elapsed: number, dt: number, eye: THREE.Vector3): void;
  /** Whoever is within talking distance, or nobody. */
  near(eye: THREE.Vector3, reach?: number): { kind: AlienKind; seed: number; x: number; y: number; z: number } | null;
  dispose(): void;
}

/** The people of a town: some stand and talk, some walk between two places, all look up when a stranger comes near. */
export function createInhabitants(kind: AlienKind, spots: ReadonlyArray<{ x: number; z: number; yaw: number }>, solids: BuildingFootprintMeta[], ground: (x: number, z: number) => number, seed: number): Inhabitants {
  const group = new THREE.Group(), radius = (b: BuildingFootprintMeta) => b.width * 0.5 + 0.8;
  const clear = (ax: number, az: number, bx: number, bz: number) => solids.every((b) => {
    const dx = bx - ax, dz = bz - az, t = THREE.MathUtils.clamp(((b.x - ax) * dx + (b.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.hypot(ax + dx * t - b.x, az + dz * t - b.z) > radius(b);
  });
  const people: Person[] = [];
  spots.forEach((s, i) => {
    if (!clear(s.x, s.z, s.x, s.z)) return;
    const other = i % 5 < 2 ? spots.find((o, k) => k !== i && Math.hypot(o.x - s.x, o.z - s.z) < 46 && clear(s.x, s.z, o.x, o.z)) : undefined;
    people.push({ ...s, to: other ?? null, seed: seed + i * 13 });
    // Every third stands with somebody.
    if (!other && i % 3 === 0) people.push({ x: s.x + Math.sin(s.yaw) * 1.9, z: s.z + Math.cos(s.yaw) * 1.9, yaw: s.yaw + Math.PI, to: null, seed: seed + i * 13 + 5 });
  });
  const crowd = createAlienCrowd(kind, people.map((p) => ({ ...p, y: ground(p.x, p.z) })), seed), rest = (crowd.group.instanceMatrix.array as Float32Array).slice(), none = new THREE.Matrix4().makeScale(0, 0, 0), m = new THREE.Matrix4();
  group.add(crowd.group);
  const full: Array<{ alien: Alien; who: number }> = [], at = new THREE.Vector3();
  const show = (who: number, on: boolean) => { crowd.group.setMatrixAt(who, on ? m.fromArray(rest, who * 16) : none); crowd.group.instanceMatrix.needsUpdate = true; };
  let look = 0;
  const swap = (eye: THREE.Vector3) => {
    const near = people.map((p, i) => [Math.hypot(p.x - eye.x, p.z - eye.z), i]).filter(([d]) => d < CLOSE).sort((a, b) => a[0] - b[0]).slice(0, FULL).map(([, i]) => i);
    for (let i = full.length - 1; i >= 0; i--) if (!near.includes(full[i].who)) { show(full[i].who, true); full[i].alien.dispose(); full.splice(i, 1); }
    // One newcomer at a time keeps the step short.
    const next = near.find((i) => !full.some((f) => f.who === i));
    if (next === undefined) return;
    const alien = createAlien(kind, people[next].seed), p = people[next];
    alien.group.position.set(p.x, ground(p.x, p.z), p.z);
    alien.group.rotation.y = p.yaw;
    group.add(alien.group);
    full.push({ alien, who: next });
    show(next, false);
  };
  return {
    group,
    update(elapsed, dt, eye) {
      crowd.update(elapsed);
      if ((look -= dt) <= 0) { look = 0.12; swap(eye); }
      for (const { alien, who } of full) {
        const p = people[who], g = alien.group, gap = Math.hypot(eye.x - g.position.x, eye.z - g.position.z), met = gap < 5.5;
        let yaw = p.yaw, mood: 'idle' | 'talk' | 'walk' = p.to || p.seed % 3 ? 'idle' : 'talk';
        if (met) { yaw = Math.atan2(eye.x - g.position.x, eye.z - g.position.z); mood = 'talk'; } else if (p.to) {
          // There, a pause, and back again.
          const long = Math.hypot(p.to.x - p.x, p.to.z - p.z), trip = long / 1.1 + 7, t = (elapsed + p.seed * 3.7) % (trip * 2), out = t < trip, s = Math.min(1, ((t % trip) * 1.1) / long);
          const k = out ? s : 1 - s, x = p.x + (p.to.x - p.x) * k, z = p.z + (p.to.z - p.z) * k;
          at.set(x - g.position.x, 0, z - g.position.z);
          // Caught up at walking pace after stopping to look at somebody.
          const step = Math.min(at.length(), 1.7 * dt);
          if (step > 1e-4) { yaw = Math.atan2(at.x, at.z); g.position.add(at.setLength(step)); mood = 'walk'; } else yaw = g.rotation.y;
        }
        g.position.y = ground(g.position.x, g.position.z);
        const turn = Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y));
        g.rotation.y += turn * (1 - Math.exp(-dt * 5));
        alien.update(elapsed + p.seed, dt, mood);
      }
    },
    near(eye, reach = 4.5) {
      let best = null, least = reach;
      for (const { alien, who } of full) { const { x, y, z } = alien.group.position, d = Math.hypot(eye.x - x, eye.z - z); if (d < least) { least = d; best = { kind, seed: people[who].seed, x, y, z }; } }
      return best;
    },
    dispose() { crowd.dispose(); full.forEach((f) => f.alien.dispose()); group.removeFromParent(); },
  };
}

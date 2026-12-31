import type { Group } from 'three';
import { buildBody, type Body } from './bodies';
import type { Glows, Sparks } from './stage';
import type { Step, StoryWorld } from './types';

/** A step that is a game of its own. */
export interface Trial {
  /** What has got past the player so far. */
  readonly missed: number;
  /** 'won', 'lost', or null while it lasts. */
  update(elapsed: number, dt: number): 'won' | 'lost' | null;
  /** What to write over what. */
  sign(): { text: string; x: number; y: number; z: number };
  dispose(): void;
}

/** Ways to turn when the way ahead is shut, the nearest first. */
const TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.6, -2.6, 3.1];

/** Somebody who runs from the player. Faster than a walk, but short of breath, and a spark trips them up. */
export class Chase implements Trial {
  readonly missed = 0;
  private readonly body: Body;
  private caught = 0;
  private way: number;
  private turned = 0;
  /** Seconds left of slipping away, of running, of getting their breath back, of seeing stars. */
  private dash = 1; private run = 5; private rest = 0; private dizzy = 0;
  constructor(private readonly step: Extract<Step, { kind: 'chase' }>, readonly at: { x: number; y: number; z: number }, private readonly world: StoryWorld, root: Group, private readonly sparks: Sparks) {
    this.body = buildBody(step.who, 41);
    this.way = world.facing();
    root.add(this.body.group);
  }
  sign(): ReturnType<Trial['sign']> {
    const { x, y, z } = this.at, state = this.dizzy > 0 ? 'Now!' : this.dash > 0 && this.caught ? 'Slipped away' : this.rest > 0 ? 'Out of breath' : this.step.goal;
    return { text: this.step.catches > 1 ? `${state}\n${this.caught} of ${this.step.catches}` : state, x, y, z };
  }
  update(elapsed: number, dt: number): 'won' | null {
    const { at, world } = this, { eye, free, ground, sound } = world, dx = at.x - eye.x, dz = at.z - eye.z, far = Math.hypot(dx, dz);
    this.sparks.update(dt, (s) => {
      if (world.wall(s.x, s.y, s.z) || s.y < ground(s.x, s.z)) return true;
      if (Math.abs(s.y - at.y - 1) > 1.4 || Math.hypot(s.x - at.x, s.z - at.z) > 0.95) return false;
      if (this.dash <= 0) { this.dizzy = 1.4; sound.near(at.x, at.y, at.z).playMetalCrunch(0.4); }
      return true;
    });
    if (this.dash <= 0 && far < 1.9 && Math.abs(eye.y - at.y - 1.6) < 3) {
      world.burst(at.x, at.y + 1.1, at.z, 0.5);
      world.buzz(0.6);
      sound.playRingChime(this.caught);
      if (++this.caught >= this.step.catches) return 'won';
      this.dash = 1.7; this.dizzy = this.rest = 0; this.run = 5;
    }
    this.dash -= dt; this.dizzy -= dt;
    if (this.rest > 0) { if ((this.rest -= dt) <= 0) this.run = 5; } else if ((this.run -= dt) <= 0) this.rest = 3;
    // They wait for whoever has lost sight of them: it is no fun otherwise.
    const pace = this.dizzy > 0 || (far > 34 && this.dash <= 0) ? 0 : this.dash > 0 ? 8 : this.rest > 0 ? 1.8 : 4.9;
    if (pace && (this.turned -= dt) <= 0) {
      this.turned = 0.15;
      const away = Math.atan2(-dx, -dz) + Math.sin(elapsed * 0.9) * 0.7;
      this.way = away + (TURNS.find((t) => [1.3, 3.6].every((r) => free(at.x - Math.sin(away + t) * r, at.z - Math.cos(away + t) * r))) ?? 0);
    }
    const x = at.x - Math.sin(this.way) * pace * dt, z = at.z - Math.cos(this.way) * pace * dt;
    // Whoever has ended up in a tight spot may walk out of it.
    if (free(x, z) || !free(at.x, at.z)) { at.x = x; at.z = z; }
    at.y += (ground(at.x, at.z) - at.y) * Math.min(1, dt * 8);
    const { group } = this.body, look = pace ? this.way : Math.atan2(dx, dz), turn = Math.atan2(Math.sin(look - group.rotation.y), Math.cos(look - group.rotation.y));
    group.position.set(at.x, at.y, at.z);
    group.rotation.y += turn * Math.min(1, dt * 9);
    // Running is walking with more steps in it.
    this.body.act(elapsed, dt * Math.max(1, pace / 2.4), this.dizzy > 0 ? 'hurt' : pace ? 'walk' : 'stand');
    return null;
  }
  dispose(): void { this.body.dispose(); this.sparks.clear(); }
}

/** How many coals the lamp survives. */
const LAMP = 4;
/** Coals fall out of the sky towards a lamp; the player shoots them down. */
export class Rain implements Trial {
  missed = 0;
  private readonly rocks: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number }> = [];
  private wave = 0;
  private sent = 0;
  private wait = 2.2;
  private run = 0;
  private readonly from: number;
  constructor(private readonly step: Extract<Step, { kind: 'rain' }>, private readonly at: { x: number; y: number; z: number }, private readonly world: StoryWorld, private readonly glows: Glows, private readonly sparks: Sparks) { this.from = world.facing(); }
  sign(): ReturnType<Trial['sign']> {
    const { waves } = this.step, left = waves.slice(this.wave).reduce((a, b) => a + b, 0) - this.sent + this.rocks.length;
    return { text: `${this.sent || this.wave ? `${left} still to fall` : this.step.goal}\nlamp ${'●'.repeat(Math.max(0, LAMP - this.missed))}${'○'.repeat(Math.min(LAMP, this.missed))}`, ...this.at };
  }
  update(elapsed: number, dt: number): 'won' | 'lost' | null {
    const { at, rocks, world, glows, step: { waves } } = this, { sound } = world;
    if (this.wave < waves.length && (this.wait -= dt) <= 0) {
      if (this.sent < waves[this.wave]) {
        // All from ahead, so that nobody has to spin round on the spot.
        const r = 20 + Math.random() * 24, y = at.y + 46 + Math.random() * 18;
        let x = 0, z = 0;
        // Not out of a building, as long as there is a way round it.
        for (let k = 0; k < 12; k++) {
          const a = this.from + (Math.random() - 0.5) * 1.9, sx = -Math.sin(a) * r, sz = -Math.cos(a) * r;
          x = at.x + sx; z = at.z + sz;
          if ([1, 0.75, 0.5, 0.25].every((f) => world.free(at.x + sx * f, at.z + sz * f))) break;
        }
        const last = Math.max(3.4, 6.2 - this.wave * 0.8);
        rocks.push({ x, y, z, vx: (at.x + (Math.random() - 0.5) * 4 - x) / last, vy: (at.y + 0.5 - y) / last, vz: (at.z + (Math.random() - 0.5) * 4 - z) / last, size: 0.7 + Math.random() * 0.5 });
        this.sent++;
        this.wait = Math.max(0.55, 1.6 - this.wave * 0.35);
      } else if (!rocks.length) { this.wave++; this.sent = 0; this.wait = 2; }
    }
    this.sparks.update(dt, (s) => {
      const i = rocks.findIndex((r) => (r.x - s.x) ** 2 + (r.y - s.y) ** 2 + (r.z - s.z) ** 2 < (r.size + 1.7) ** 2);
      if (i < 0) return world.wall(s.x, s.y, s.z);
      const [r] = rocks.splice(i, 1);
      world.burst(r.x, r.y, r.z, 0.7);
      world.buzz(0.35);
      sound.playRingChime(Math.min(6, this.run++));
      return true;
    });
    for (let i = rocks.length - 1; i >= 0; i--) {
      const r = rocks[i];
      r.x += r.vx * dt; r.y += r.vy * dt; r.z += r.vz * dt;
      if (r.y > at.y + 0.6) continue;
      rocks.splice(i, 1);
      this.missed++; this.run = 0;
      world.burst(r.x, at.y + 0.5, r.z, 1);
      world.buzz(0.8);
      sound.near(r.x, r.y, r.z).playExplosion(0.4);
    }
    glows.clear();
    glows.put(at.x, at.y + 1.3 + Math.sin(elapsed * 1.6) * 0.08, at.z, 0.42, '#ffd9a0', 0.8 + (LAMP - this.missed) * 0.6, elapsed);
    for (const r of rocks) for (let k = 0; k < 4; k++) glows.put(r.x - r.vx * k * 0.13, r.y - r.vy * k * 0.13, r.z - r.vz * k * 0.13, r.size * (1 - k * 0.2), k ? '#ff4a18' : '#ff9a40', 2.4 - k * 0.5, elapsed * 3 + k);
    return this.missed >= LAMP ? 'lost' : this.wave >= waves.length ? 'won' : null;
  }
  dispose(): void { this.sparks.clear(); }
}

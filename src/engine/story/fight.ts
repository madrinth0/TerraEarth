import * as THREE from 'three';
import { buildBody, type Act, type Body } from './bodies';
import { Sparks } from './stage';
import type { Step, StoryWorld } from './types';

interface Foe { body: Body; life: number; full: number; boss: boolean; turn: number; wait: number; cast: number; hurt: number; gone: number; x: number; y: number; z: number }
const LIFE: Record<string, number> = { puppet: 3, regent: 26 };

/** A fight: waves of foes who circle the player and throw coals, and perhaps somebody larger at the end. */
export class Fight {
  private readonly foes: Foe[] = [];
  private wave = -1;
  private calls = 0;
  private lull = 1.5;
  private quietFor = 0;
  /** The player's own light: the fight starts over when it is out. */
  light: number;

  constructor(private readonly step: Extract<Step, { kind: 'fight' }>, private readonly most: number, private readonly mending: number, private readonly world: StoryWorld, private readonly root: THREE.Group, private readonly sparks: Sparks) { this.light = most; }

  get boss(): Foe | undefined { return this.foes.find((f) => f.boss && f.life > 0); }
  /** While others stand, the halo keeps their master from harm. */
  private guarded(foe: Foe): boolean { return foe.boss && this.foes.some((f) => !f.boss && f.life > 0); }
  /** What to write over whom. */
  sign(): { text: string; x: number; y: number; z: number } | null {
    const { eye } = this.world, up = this.foes.filter((f) => f.life > 0);
    if (!up.length) return null;
    const boss = this.boss, foe = boss ?? up.reduce((a, b) => (Math.hypot(a.x - eye.x, a.z - eye.z) < Math.hypot(b.x - eye.x, b.z - eye.z) ? a : b));
    const state = boss ? (this.guarded(boss) ? 'guarded: put out the others' : `${'▮'.repeat(Math.ceil((boss.life / boss.full) * 10))}`) : `${up.length} left`;
    return { text: `${state}\nyour light ${'●'.repeat(Math.max(0, this.light))}${'○'.repeat(this.most - this.light)}`, x: foe.x, y: foe.y, z: foe.z };
  }

  private call(who: string, boss: boolean): void {
    const { eye, ground } = this.world, a = this.world.facing() + (this.foes.length % 2 ? 1 : -1) * 0.35 * this.foes.length + (Math.random() - 0.5) * 0.3, r = boss ? 13 : 11 + Math.random() * 5;
    const x = eye.x - Math.sin(a) * r, z = eye.z - Math.cos(a) * r, y = ground(x, z), body = buildBody(who as 'puppet', this.calls++), full = boss && who !== 'regent' ? 14 : LIFE[who] ?? 5;
    body.group.position.set(x, y, z);
    this.root.add(body.group);
    this.world.burst(x, y + 1, z, 0.35);
    this.foes.push({ body, life: full, full, boss, turn: Math.random() < 0.5 ? 1 : -1, wait: 1.5 + Math.random() * 2.5, cast: 0, hurt: 0, gone: 0, x, y, z });
  }

  private hit(foe: Foe, by: number): void {
    if (foe.life <= 0 || this.guarded(foe)) { this.world.sound.near(foe.x, foe.y, foe.z).playFreezeChime(); return; }
    const before = foe.life / foe.full;
    foe.life -= by; foe.hurt = 0.28; foe.cast = 0;
    this.world.sound.near(foe.x, foe.y, foe.z).playMetalCrunch(0.5);
    const now = foe.life / foe.full;
    if (foe.life <= 0) { this.world.burst(foe.x, foe.y + 1.2, foe.z, foe.boss ? 1.1 : 0.45); return; }
    // At two thirds and at one third he calls for help.
    if (foe.boss) for (const mark of [2 / 3, 1 / 3]) if (before > mark && now <= mark) for (let k = 0; k < 3; k++) this.call(this.step.foe, false);
  }

  /** Harm from the player's powers near a point. */
  harm(x: number, z: number, reach: number): void {
    for (const foe of [...this.foes]) if (foe.life > 0 && foe.hurt <= 0 && Math.hypot(foe.x - x, foe.z - z) < reach) this.hit(foe, 2);
  }

  /** 'won', 'lost', or null while it lasts. */
  update(elapsed: number, dt: number): 'won' | 'lost' | null {
    const { eye, ground } = this.world, standing = this.foes.filter((f) => f.life > 0).length;
    if (!standing && (this.lull -= dt) <= 0) {
      this.wave++; this.lull = 2.6;
      if (this.wave < this.step.waves.length) for (let k = 0; k < this.step.waves[this.wave]; k++) this.call(this.step.foe, false);
      else if (this.wave === this.step.waves.length && this.step.boss) this.call(this.step.boss, true);
      else return 'won';
    }
    if ((this.quietFor += dt) > this.mending && this.light < this.most) { this.light++; this.quietFor = 0; }

    for (let i = this.foes.length - 1; i >= 0; i--) {
      const foe = this.foes[i], { group } = foe.body, dx = foe.x - eye.x, dz = foe.z - eye.z, far = Math.hypot(dx, dz) || 1;
      let act: Act = 'walk';
      if (foe.life <= 0) {
        act = 'down';
        foe.y += (ground(foe.x, foe.z) - foe.y) * Math.min(1, dt * 4);
        if ((foe.gone += dt) > 2.6) { foe.body.dispose(); this.foes.splice(i, 1); continue; }
      } else {
        foe.hurt -= dt;
        const floor = ground(foe.x, foe.z), aloft = eye.y - floor > 7 || foe.boss, hold = foe.boss ? 11 : 8.5;
        if (foe.cast > 0) {
          act = 'cast';
          if ((foe.cast -= dt) <= 0) this.shoot(foe);
        } else if (foe.hurt > 0) act = 'hurt';
        else {
          // Round the player and slowly in, keeping apart from the others.
          const pace = Math.min(14, 2.4 + Math.max(0, far - 24) * 0.5) * (foe.boss ? 1.3 : 1), inward = THREE.MathUtils.clamp((hold - far) * 0.35, -1, 1);
          let mx = (dx / far) * inward + (dz / far) * foe.turn * 0.7, mz = (dz / far) * inward - (dx / far) * foe.turn * 0.7;
          for (const o of this.foes) { const ox = foe.x - o.x, oz = foe.z - o.z, d = Math.hypot(ox, oz); if (o !== foe && d < 2.4 && d > 0) { mx += ox / d; mz += oz / d; } }
          const d = Math.hypot(mx, mz) || 1;
          foe.x += (mx / d) * pace * dt; foe.z += (mz / d) * pace * dt;
          if (Math.random() < dt * 0.12) foe.turn *= -1;
          act = aloft ? 'fly' : 'walk';
          if ((foe.wait -= dt) <= 0 && far < 40) { foe.cast = 0.7; foe.wait = (foe.boss ? 1.5 : 2.6) + Math.random() * 1.8; }
        }
        const level = aloft ? Math.max(floor, Math.min(eye.y - 1.6, 1e4) + (foe.boss ? 1.2 + Math.sin(elapsed * 0.9) * 0.5 : 0)) : floor;
        foe.y += (level - foe.y) * Math.min(1, dt * 2.5);
      }
      group.position.set(foe.x, foe.y, foe.z);
      group.rotation.y = Math.atan2(dx, dz);
      foe.body.act(elapsed, dt, act);
    }

    let out = false;
    this.sparks.update(dt, (s) => {
      if (s.mine) {
        const foe = this.foes.find((f) => f.life > 0 && Math.abs(s.y - f.y - 1) < 1.25 && Math.hypot(s.x - f.x, s.z - f.z) < (f.boss ? 0.95 : 0.8));
        if (foe) this.hit(foe, 1);
        return !!foe;
      }
      if (s.y < ground(s.x, s.z)) return true;
      if (Math.hypot(s.x - eye.x, s.z - eye.z) > 0.5 || s.y > eye.y + 0.35 || s.y < eye.y - 1.5) return false;
      this.light--; this.quietFor = 0;
      this.world.buzz(0.7);
      this.world.sound.near(eye.x, eye.y, eye.z).playMetalCrunch(0.7);
      out ||= this.light <= 0;
      return true;
    });
    return out ? 'lost' : null;
  }

  private readonly from = new THREE.Vector3();
  private shoot(foe: Foe): void {
    const { eye } = this.world, fan = foe.boss ? (foe.life < foe.full / 3 ? 3 : 2) : 0, dx = eye.x - foe.x, dz = eye.z - foe.z;
    this.from.set(foe.x, foe.y + 1.5, foe.z);
    for (let k = -fan; k <= fan; k++) {
      const a = k * 0.16, c = Math.cos(a), s = Math.sin(a);
      this.sparks.throwAt(this.from, foe.x + dx * c + dz * s, eye.y - 0.35, foe.z + dz * c - dx * s, foe.boss ? 12 : 10, false);
    }
    this.world.sound.near(foe.x, foe.y, foe.z).playLaserPulse();
  }

  dispose(): void { this.foes.forEach((f) => f.body.dispose()); this.foes.length = 0; this.sparks.clear(); }
}

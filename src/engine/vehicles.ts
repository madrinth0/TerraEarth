import * as THREE from 'three';
import { aircraftMaterial, buildHelicopter, buildLightPlane, buildRotor, rotorBlurMaterial } from './aircraft';
import { buildBusBody, buildCarBody, buildCarCabin, buildLorryBody, buildWheel, cabinStyle } from './carBody';
import type { GrabbableEntitySpec } from './godModeEffects';
import { bar, dye, foil, join, mirrored, ring, skin, type P3 } from './skin';

/** Vehicles the player drives, sails and flies. Metres, front towards +Z, position at the lowest point. */
export type VehicleKind = 'car' | 'suv' | 'van' | 'truck' | 'bus' | 'boat' | 'helicopter' | 'plane' | 'spaceship';
type Way = 'wheels' | 'boat' | 'heli' | 'plane' | 'ship';
interface Make {
  label: string; way: Way; half: readonly [x: number, z: number]; height: number; eye: P3;
  top: number; push: number; grip: number; mass: number; wheel?: readonly [radius: number, x: number, z: number]; far: number;
}
export const MAKES: Record<VehicleKind, Make> = {
  car: { label: 'Car', way: 'wheels', half: [0.95, 2.3], height: 1.45, eye: [0.38, 1.16, -0.1], top: 58, push: 9, grip: 7, mass: 1.4, wheel: [0.34, 0.8, 1.42], far: 6.6 },
  suv: { label: 'SUV', way: 'wheels', half: [1, 2.4], height: 1.8, eye: [0.42, 1.42, 0], top: 50, push: 7.5, grip: 6.5, mass: 2, wheel: [0.39, 0.84, 1.48], far: 7.4 },
  van: { label: 'Van', way: 'wheels', half: [1.02, 2.8], height: 2.35, eye: [0.45, 1.72, 1.55], top: 42, push: 5.5, grip: 6, mass: 2.6, wheel: [0.36, 0.86, 1.75], far: 8.6 },
  truck: { label: 'Truck', way: 'wheels', half: [1.25, 4.1], height: 3.4, eye: [0.55, 2.15, 2.75], top: 33, push: 3.8, grip: 5.5, mass: 9, wheel: [0.5, 1.08, 2.55], far: 13 },
  bus: { label: 'Bus', way: 'wheels', half: [1.27, 5.6], height: 3.1, eye: [0.62, 1.95, 4.7], top: 30, push: 3.4, grip: 5.5, mass: 11, wheel: [0.5, 1.1, 3.47], far: 15 },
  boat: { label: 'Speedboat', way: 'boat', half: [1.15, 3.3], height: 1.6, eye: [-0.4, 1.86, -0.62], top: 27, push: 6, grip: 1.7, mass: 1.6, far: 9 },
  helicopter: { label: 'Helicopter', way: 'heli', half: [1.15, 3.4], height: 3.2, eye: [-0.42, 2.0, 0.95], top: 75, push: 9, grip: 0.5, mass: 2.2, far: 13 },
  plane: { label: 'Light plane', way: 'plane', half: [1.2, 2.8], height: 2.4, eye: [0.25, 1.92, 0.35], top: 85, push: 8, grip: 3, mass: 1.1, wheel: [0.25, 1.18, 1], far: 13 },
  spaceship: { label: 'Spaceship', way: 'ship', half: [2.3, 4.2], height: 2.3, eye: [0, 1.62, 1.75], top: 0, push: 0, grip: 2.2, mass: 7, far: 15 },
};
export const VEHICLE_KINDS = Object.keys(MAKES) as VehicleKind[];

/** What the driver asks for, each from -1 to 1. */
export interface Controls { steer: number; gas: number; lift: number; pitch: number; roll: number; boost: boolean; brake: boolean }

export interface VehicleWorld {
  scene: THREE.Object3D;
  /** The top of whatever a wheel or a hull can rest on. */
  ground(x: number, z: number): number;
  /** Height of the water here, or null on dry land. */
  water(x: number, z: number): number | null;
  wall(x: number, y: number, z: number, radius: number): { x: number; z: number; depth: number } | null;
  /** Hits a wall hard enough to break it. */
  smash(at: THREE.Vector3, velocity: THREE.Vector3, mass: number): void;
  /** Runs into whoever and whatever stands within reach; true if something was there. */
  strike(at: THREE.Vector3, reach: number, velocity: THREE.Vector3): boolean;
  wreck(at: THREE.Vector3, v: Vehicle): void;
  /** It has been cleared away. */
  gone?(v: Vehicle): void;
  scrape(at: THREE.Vector3, force: number): void;
  smoke(at: THREE.Vector3): void;
  spray(at: THREE.Vector3, size: number): void;
  shake(amount: number): void;
  inSpace(): boolean;
  /** Speed a ship may cruise at from here. */
  cruise(boost: boolean): number;
  gravity(): number;
}

const { clamp, damp } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);

export class Vehicle {
  readonly at = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  yaw = 0; pitch = 0; roll = 0;
  steer = 0; rolled = 0; throttle = 0; spin = 0; health = 1; grounded = true;
  stolen = false;
  /** Which of the player's cars it is, if any. */
  owned: string | null = null;
  /** Which world it stands on. */
  place = 'earth';
  private lean = 0; private dip = 0; private bump = 0;
  constructor(readonly kind: VehicleKind, readonly color: string) {}
  get make(): Make { return MAKES[this.kind]; }
  get speed(): number { return this.velocity.length(); }

  /** One step of motion. Free of drawing, so that it can be checked on its own. */
  step(dt: number, c: Controls | null, w: VehicleWorld): void {
    const { make, velocity: v, at } = this, way = make.way;
    this.steer = damp(this.steer, c?.steer ?? 0, way === 'wheels' ? 6 : 4, dt);
    const alive = this.health > 0;
    if (way === 'ship') this.fly(dt, alive ? c : null, w);
    else if (way === 'heli') this.hover(dt, alive ? c : null, w);
    else if (way === 'plane') this.wing(dt, alive ? c : null, w);
    else if (way === 'boat') this.sail(dt, alive ? c : null, w);
    else this.drive(dt, alive ? c : null, w);
    at.addScaledVector(v, dt);
    if (!w.inSpace()) this.rest(dt, w);
    this.turn.setFromEuler(_euler.set(this.pitch + this.dip, this.yaw, this.roll + this.lean, 'YXZ'));
  }

  private drive(dt: number, c: Controls | null, w: VehicleWorld): void {
    const { make, velocity: v } = this, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let ahead = v.x * sin + v.z * cos, across = v.x * cos - v.z * sin;
    if (this.grounded) {
      const depth = (w.water(this.at.x, this.at.z) ?? -1e9) - this.at.y, wet = depth > 0.3, gas = depth > 1.3 ? 0 : c?.gas ?? 0, top = wet ? 3 : make.top * (c?.boost ? 1.25 : 1);
      const against = gas * ahead < -0.4;
      ahead += against ? gas * 16 * dt : gas * make.push * (c?.boost ? 1.5 : 1) * Math.max(0, 1 - Math.abs(ahead) / (gas < 0 ? 11 : top)) * dt;
      // Rolling on with the foot off, or left standing.
      ahead *= Math.exp(-dt * (c?.brake ? 1.1 : c ? 0.1 + (gas ? 0 : 0.25) : 1.6) * (wet ? 8 : 1));
      if (!gas && Math.abs(ahead) < 0.25) ahead = 0;
      ahead -= Math.sin(this.pitch) * -9.8 * dt * (ahead || gas ? 1 : 0);
      across *= Math.exp(-dt * (c?.brake ? 1.3 : make.grip));
      const angle = this.steer * 0.62 / (1 + (ahead * ahead) / 190), swing = (ahead * Math.tan(angle)) / (make.half[1] * 1.25) * (c?.brake ? 1.5 : 1);
      this.yaw -= swing * dt;
      this.lean = damp(this.lean, clamp(-swing * ahead * 0.006, -0.09, 0.09), 6, dt);
      this.dip = damp(this.dip, clamp((against || c?.brake ? 0.03 : -gas * 0.02) * Math.min(1, Math.abs(ahead) / 6), -0.05, 0.05), 5, dt);
      // The push goes where the car now points; what it was sliding with stays.
      const s = Math.sin(this.yaw), k = Math.cos(this.yaw);
      v.x = s * ahead + cos * across; v.z = k * ahead - sin * across;
    }
    this.rolled += (ahead * dt) / (make.wheel?.[0] ?? 0.35);
    this.throttle = Math.abs(c?.gas ?? 0);
  }

  private sail(dt: number, c: Controls | null, w: VehicleWorld): void {
    const { make, velocity: v } = this, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), afloat = w.water(this.at.x, this.at.z) !== null;
    let ahead = v.x * sin + v.z * cos, across = v.x * cos - v.z * sin;
    const gas = afloat ? c?.gas ?? 0 : 0, top = make.top * (c?.boost ? 1.4 : 1);
    ahead += gas * make.push * (gas < 0 ? 0.5 : 1) * Math.max(0, 1 - Math.abs(ahead) / (gas < 0 ? 6 : top)) * dt;
    ahead *= Math.exp(-dt * (afloat ? (gas ? 0.08 : 0.45) : 3));
    across *= Math.exp(-dt * (afloat ? make.grip : 6));
    this.yaw -= this.steer * Math.min(1, Math.abs(ahead) / 5) * Math.sign(ahead || 1) * 0.85 * dt;
    v.x = Math.sin(this.yaw) * ahead + cos * across; v.z = Math.cos(this.yaw) * ahead - sin * across;
    this.lean = damp(this.lean, this.steer * Math.min(0.32, ahead * 0.016), 3, dt);
    // The bow comes up as she starts to plane.
    this.dip = damp(this.dip, -Math.min(0.13, Math.max(0, ahead) * 0.013) + (ahead > 18 ? 0.05 : 0), 2, dt);
    this.throttle = Math.abs(gas);
    if (afloat && ahead > 6 && Math.random() < dt * 22) w.spray(_a.set(this.at.x - Math.sin(this.yaw) * make.half[1], this.at.y, this.at.z - Math.cos(this.yaw) * make.half[1]), Math.min(1, ahead / 24));
  }

  private hover(dt: number, c: Controls | null, w: VehicleWorld): void {
    const { make, velocity: v } = this;
    this.spin = damp(this.spin, c ? 1 : 0, c ? 1.1 : 0.4, dt);
    this.throttle = this.spin;
    const lift = clamp((this.spin - 0.6) / 0.4, 0, 1);
    if (this.grounded && (c?.lift ?? 0) <= 0.05) { this.pitch = damp(this.pitch, 0, 4, dt); this.roll = damp(this.roll, 0, 4, dt); v.multiplyScalar(Math.exp(-dt * 4)); return; }
    this.pitch = damp(this.pitch, (c?.gas ?? 0) * 0.42 + (c?.pitch ?? 0) * 0.3, 2.2, dt);
    this.roll = damp(this.roll, this.steer * 0.42, 2.2, dt);
    const ahead = v.x * Math.sin(this.yaw) + v.z * Math.cos(this.yaw);
    this.yaw -= (this.steer * (0.9 - Math.min(0.45, Math.abs(ahead) * 0.01)) + (c?.roll ?? 0)) * dt;
    const g = 9.8, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), tilt = Math.tan(this.pitch) * g * 1.9, side = -Math.tan(this.roll) * g * 0.5;
    v.x += (sin * tilt + cos * side) * lift * dt; v.z += (cos * tilt - sin * side) * lift * dt;
    const drag = Math.exp(-dt * (c?.boost ? 0.11 : 0.17 + (c?.gas ? 0 : 0.25)));
    v.x *= drag; v.z *= drag;
    // Thin air: the climb dies away near the top.
    const climb = (c?.lift ?? 0) * 13 * (c && c.lift > 0 ? clamp((2400 - this.at.y) / 400, 0, 1) : 1);
    v.y += (climb - v.y) * (1 - Math.exp(-dt * 1.7)) * lift - w.gravity() * (1 - lift) * dt;
    v.clampLength(0, make.top * 1.3);
  }

  private wing(dt: number, c: Controls | null, w: VehicleWorld): void {
    const { make, velocity: v } = this;
    this.throttle = clamp(this.throttle + (c?.gas ?? -0.3) * dt * 0.55, 0, 1);
    this.spin = damp(this.spin, c ? 0.25 + this.throttle * 0.75 : 0, 1.5, dt);
    _f.set(0, 0, 1).applyEuler(_euler.set(this.pitch, this.yaw, this.roll, 'YXZ'));
    let pace = v.dot(_f);
    const air = clamp((pace - 13) / 17, 0, 1), top = make.top * (c?.boost ? 1.35 : 1);
    pace += (this.throttle * make.push * 1.25 * (c?.boost ? 1.4 : 1) * Math.max(0, 1 - pace / top) - pace * 0.018 - (c?.brake ? 7 : 0) - (this.grounded && this.throttle < 0.1 ? 3 * Math.sign(pace) : 0)) * dt;
    pace = Math.max(0, pace - w.gravity() * _f.y * 0.75 * dt);
    if (this.grounded) {
      this.roll = damp(this.roll, 0, 5, dt);
      this.yaw -= this.steer * Math.min(1, pace / 4) * (0.9 - air * 0.6) * dt;
      this.pitch = damp(this.pitch, -Math.max(0, c?.lift ?? 0) * 0.24 * air, 2.4, dt);
      this.rolled += (pace * dt) / 0.25;
    } else {
      // Bank to turn; hands off, it levels itself.
      const want = this.steer * 1.05 + (c?.roll ?? 0) * 1.6;
      this.roll = damp(this.roll, clamp(want, -2.6, 2.6), 1.9, dt);
      this.yaw -= Math.sin(this.roll) * (0.35 + 9 / Math.max(18, pace)) * dt * air;
      const nose = -(c?.lift ?? 0) + (c?.pitch ?? 0);
      this.pitch += nose * 0.95 * air * dt;
      if (Math.abs(nose) < 0.05) this.pitch = damp(this.pitch, 0, 0.55, dt);
      // Too slow to fly: the nose drops until it is fast enough again.
      this.pitch = clamp(this.pitch + (1 - air) * 0.7 * dt, -1.35, 1.35);
    }
    // It goes where it points; sideslip dies away, faster the faster the air goes by.
    _f.set(0, 0, 1).applyEuler(_euler.set(this.pitch, this.yaw, this.roll, 'YXZ'));
    v.addScaledVector(_f, -v.dot(_f)).multiplyScalar(Math.exp(-dt * (this.grounded ? 8 : 0.4 + 5 * air))).addScaledVector(_f, pace);
    if (!this.grounded) v.y -= w.gravity() * (1 - air) * dt;
    if (this.at.y > 2300 && v.y > 0) v.y *= Math.exp(-dt * 3);
  }

  private fly(dt: number, c: Controls | null, w: VehicleWorld): void {
    const { velocity: v } = this;
    this.spin = damp(this.spin, c ? 1 : 0, 1.5, dt);
    this.throttle = damp(this.throttle, c ? Math.max(Math.abs(c.gas), Math.abs(c.lift) * 0.5, c.boost ? 1 : 0) : 0, 5, dt);
    if (!c) {
      if (w.inSpace()) v.multiplyScalar(Math.exp(-dt * 2)); else { v.x *= Math.exp(-dt * 2); v.z *= Math.exp(-dt * 2); v.y = Math.max(-6, v.y - 5 * dt); }
      this.pitch = damp(this.pitch, 0, 2, dt); this.roll = damp(this.roll, 0, 2, dt);
      return;
    }
    this.yaw -= this.steer * 1.15 * dt;
    this.roll = damp(this.roll, this.steer * 0.5 + c.roll * 2, 2.5, dt);
    this.pitch = clamp(this.pitch + c.pitch * 1.1 * dt, -1.45, 1.45);
    const pace = w.cruise(c.boost);
    _f.set(0, 0, 1).applyEuler(_euler.set(this.pitch, this.yaw, 0, 'YXZ')).multiplyScalar(c.gas * pace).addScaledVector(UP, c.lift * pace * 0.6);
    if (c.brake) _f.set(0, 0, 0);
    v.lerp(_f, 1 - Math.exp(-dt * (c.brake ? 4 : MAKES.spaceship.grip)));
  }

  /** Ground, water, walls and whoever is in the way. */
  private rest(dt: number, w: VehicleWorld): void {
    const { make, at, velocity: v } = this, [hx, hz] = make.half, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const rolls = make.way === 'wheels', high = (x: number, z: number) => w.ground(at.x + cos * x + sin * z, at.z - sin * x + cos * z);
    const water = w.water(at.x, at.z), floats = make.way === 'boat' && water !== null;
    let floor: number, nose = 0, side = 0;
    if (floats) {
      const bow = w.water(at.x + sin * hz, at.z + cos * hz) ?? water!, stern = w.water(at.x - sin * hz, at.z - cos * hz) ?? water!;
      floor = (bow + stern) / 2 - 0.42; nose = Math.atan2(stern - bow, hz * 2);
    } else {
      const fl = high(-hx, hz * 0.62), fr = high(hx, hz * 0.62), bl = high(-hx, -hz * 0.62), br = high(hx, -hz * 0.62);
      floor = rolls ? (fl + fr + bl + br) / 4 : Math.max(fl, fr, bl, br);
      nose = Math.atan2((bl + br - fl - fr) / 2, hz * 1.24); side = Math.atan2((fr + br - fl - bl) / 2, hx * 2);
      if (water !== null && !rolls) floor = Math.max(floor, water - 0.3);
    }
    const was = this.grounded, drop = v.y;
    if (floats) {
      v.y += ((floor - at.y) * 9 - v.y * 3) * dt * 2;
      this.grounded = true;
    } else if (rolls && was && at.y - floor < 0.35 && v.y < 3) {
      // Follows the road; a crest taken fast enough throws it clear.
      const rise = clamp((floor - at.y) / Math.max(dt, 1 / 120), -14, 26);
      at.y += (floor - at.y) * (1 - Math.exp(-dt * 26));
      v.y = rise < -11 ? -1 : 0;
      this.grounded = rise >= -11;
    } else if (at.y <= floor) {
      at.y = floor;
      if (drop < -3) {
        this.bump = Math.min(0.3, -drop * 0.02);
        w.shake(Math.min(0.9, -drop * 0.05));
        if (drop < (rolls ? -13 : -7)) this.hurt((-drop - 5) * 0.045, w);
      }
      v.y = Math.max(0, v.y);
      this.grounded = true;
    } else {
      this.grounded = make.way === 'heli' || make.way === 'ship' || make.way === 'plane' ? at.y - floor < 0.12 && v.y <= 0.1 : false;
      if (rolls || (make.way === 'boat')) v.y -= w.gravity() * dt;
    }
    if ((rolls || floats) && this.grounded) {
      this.pitch = damp(this.pitch, clamp(nose, -0.7, 0.7), rolls ? 9 : 3, dt);
      this.roll = damp(this.roll, clamp(side, -0.6, 0.6), rolls ? 9 : 3, dt);
    }
    this.bump *= Math.exp(-dt * 6);

    const pace = v.length();
    if (pace > 0.3) for (const end of [0.72, -0.72]) {
      const push = w.wall(at.x + sin * hz * end, at.y + 0.6, at.z + cos * hz * end, hx);
      if (!push) continue;
      const into = -(v.x * push.x + v.z * push.z);
      at.x += push.x * push.depth; at.z += push.z * push.depth;
      if (into <= 0) continue;
      const hit = _a.set(at.x + sin * hz * Math.sign(end), at.y + make.height * 0.4, at.z + cos * hz * Math.sign(end));
      if (into > 11) {
        w.smash(hit, v, make.mass);
        this.hurt((into - 8) * 0.014 / Math.sqrt(make.mass), w);
      } else if (into > 2.5) w.scrape(hit, into / 11);
      w.shake(Math.min(1, into * 0.03));
      v.x += push.x * into * 1.18; v.z += push.z * into * 1.18;
      if (rolls) this.yaw += clamp((push.x * cos - push.z * sin) * end, -1, 1) * Math.min(0.25, into * 0.012);
    }
    // A quay or a cliff face is no road: only as much of a step as a slope would give.
    if (rolls || make.way === 'boat') for (const end of [1, -1]) {
      const ex = sin * end, ez = cos * end, into = v.x * ex + v.z * ez;
      if (into <= 0 || w.ground(at.x + ex * hz, at.z + ez * hz) - at.y < 0.6 + (rolls ? hz * 1.1 : 0)) continue;
      at.x -= ex * into * dt; at.z -= ez * into * dt;
      if (into > 2.5) { w.scrape(_a.set(at.x + ex * hz, at.y + 0.5, at.z + ez * hz), into / 11); w.shake(Math.min(1, into * 0.03)); }
      if (into > 11) this.hurt((into - 8) * 0.014 / Math.sqrt(make.mass), w);
      v.x -= ex * into * 1.2; v.z -= ez * into * 1.2;
    }
    this.strikeIn -= dt;
    if (pace > 3.5 && this.strikeIn <= 0) {
      this.strikeIn = 0.07;
      const ahead = Math.sign(v.x * sin + v.z * cos) || 1;
      if (w.strike(_a.set(at.x + sin * hz * ahead, at.y + 0.8, at.z + cos * hz * ahead), hx + 0.5, v)) { v.multiplyScalar(1 - 0.12 / Math.sqrt(make.mass)); w.shake(0.12); this.hurt(pace * 0.0006, w); }
    }
    if (this.health < 0.45 && Math.random() < dt * 9 * (1 - this.health)) w.smoke(_a.set(at.x + sin * hz * 0.7, at.y + make.height * 0.6, at.z + cos * hz * 0.7));
  }
  private strikeIn = 0;

  private hurt(amount: number, w: VehicleWorld): void {
    if (this.health <= 0 || amount <= 0) return;
    this.health -= amount;
    if (this.health <= 0) { this.health = 0; w.wreck(_a.copy(this.at).setY(this.at.y + 1), this); }
  }
  get sink(): number { return this.bump; }
}
const _euler = new THREE.Euler(), _a = new THREE.Vector3(), _f = new THREE.Vector3();

// --- Looks ---------------------------------------------------------------------------------------

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation) => dye(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** Bodies made for the street carry a shade; white is where the paint goes. */
function painted(part: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  if (part.attributes.uv) part.deleteAttribute('uv');
  const shade = part.attributes.color, paint = new THREE.Color(color);
  for (let i = 0; i < shade.count; i++) if (Math.abs(shade.getX(i) - 1) < 0.02) shade.setXYZ(i, paint.r, paint.g, paint.b);
  return part;
}

function buildSpeedboat(paint: string): THREE.BufferGeometry {
  const slice = (z: number, beam: number, rail: number, keel: number): P3[] => {
    const right: P3[] = [[beam, rail, z], [beam * 0.98, rail - 0.16, z], [beam * 0.86, keel + (rail - keel) * 0.32, z], [beam * 0.4, keel + (rail - keel) * 0.09, z], [0, keel, z]];
    return [[0, 0.52, z], [Math.max(0.01, beam - 0.16), 0.52, z], [Math.max(0.01, beam - 0.14), rail, z], ...right, ...right.slice(0, -1).reverse().map(([x, y]): P3 => [-x, y, z]), [-Math.max(0.01, beam - 0.14), rail, z], [-Math.max(0.01, beam - 0.16), 0.52, z]];
  };
  const hull = skin([[-3.2, 1.02, 0.98, 0.1], [-2, 1.12, 1, 0.02], [-0.4, 1.15, 1.04, 0], [1, 1.02, 1.12, 0.04], [2.1, 0.72, 1.22, 0.2], [2.8, 0.36, 1.3, 0.5], [3.3, 0.03, 1.36, 1]].map(([z, b, r, k]) => slice(z, b, r, k)),
    (_r, c, _x, y) => (c <= 1 || c >= 13 ? '#b98d58' : c === 2 || c === 12 ? '#f3f1ea' : y < 0.42 ? '#eceae4' : paint));
  const deck = skin([[1, 0.95, 1.1], [2.1, 0.66, 1.2], [2.8, 0.3, 1.28], [3.25, 0.02, 1.34]].map(([z, w, y]): P3[] => [[-w, y, z], [0, y + 0.09, z], [w, y, z], [w, y - 0.05, z], [-w, y - 0.05, z]]), (r) => (r === 0 ? '#c69a63' : '#f3f1ea'));
  const screen = skin([0, 1, 2].map((i): P3[] => { const y = 1.12 + i * 0.17, b = 1.05 - i * 0.16; return [[-0.92 + i * 0.08, y, b - 0.55], [-0.6, y, b], [0.6, y, b], [0.92 - i * 0.08, y, b - 0.55], [0.88 - i * 0.08, y, b - 0.6], [0.56, y, b - 0.05], [-0.56, y, b - 0.05], [-0.88 + i * 0.08, y, b - 0.6]]; }), '#1b2a33');
  const seats = [-0.42, 0.42].flatMap((x) => [box(0.52, 0.16, 0.5, x, 0.86, -0.55, '#f0ebe0'), box(0.52, 0.55, 0.12, x, 1.15, -0.84, paint)]);
  return join([hull, deck, screen, ...seats, box(1.75, 0.3, 0.55, 0, 0.72, -2.1, '#f0ebe0'), box(1.75, 0.4, 0.12, 0, 0.98, -2.42, paint),
    box(0.42, 0.62, 0.44, 0, 1.1, -3.25, '#202428'), box(0.34, 0.12, 0.36, 0, 1.45, -3.25, paint), box(0.16, 0.85, 0.2, 0, 0.42, -3.35, '#2c3136'),
    bar([[-0.75, 1.3, 1.9], [-0.42, 1.42, 2.6], [0, 1.52, 3.15], [0.42, 1.42, 2.6], [0.75, 1.3, 1.9]], 0.022, '#c9ced2')]);
}

/** Two-seat star runabout: lifting body, bubble canopy, two drive pods on stub wings. */
function buildSpaceship(paint: string): THREE.BufferGeometry {
  const pale = '#dfe3e6', dark = '#23282e', columns = 28;
  const body = skin([[4.2, 0.04, 0.03, 0.03, 0.85], [3.9, 0.34, 0.12, 0.13, 0.85], [3.2, 0.66, 0.26, 0.26, 0.88], [2.3, 0.92, 0.42, 0.36, 0.92], [1.2, 1.12, 0.52, 0.42, 0.95], [-0.2, 1.24, 0.6, 0.45, 0.97], [-1.6, 1.2, 0.66, 0.44, 1], [-2.8, 0.96, 0.6, 0.38, 1.02], [-3.5, 0.7, 0.44, 0.3, 1.04], [-3.6, 0.5, 0.3, 0.2, 1.04]]
    .map(([z, w, up, down, y]) => ring(z, w, up, down, columns, y, 0, 2.4)), (r, c, x, y, z) => {
    const s = Math.min(c, columns - 1 - c);
    if (r === 8) return dark;
    if (Math.abs(x) < 0.28 && y > 1.1 && z < 0) return paint;
    return s === 7 || s === 6 ? paint : y < 0.8 ? '#8f979e' : pale;
  });
  const canopy = skin([[2.75, 0.06, 0.03, 1.22], [2.4, 0.38, 0.24, 1.28], [1.8, 0.56, 0.48, 1.34], [1.1, 0.62, 0.6, 1.38], [0.4, 0.56, 0.52, 1.44], [-0.2, 0.34, 0.24, 1.52], [-0.5, 0.05, 0.03, 1.6]].map(([z, w, h, y]) => ring(z, w, h, 0.12, 20, y)), '#0d1a24');
  const half = join([
    skin([foil([1.0, 0.86, 1.4], 3.6, 0.1), foil([1.8, 0.8, 0.8], 2.9, 0.1), foil([2.3, 0.78, 0.5], 2.5, 0.1)], (r) => (r === 1 ? paint : pale)),
    skin([[1.5, 0.05, 0.05], [1.2, 0.3, 0.3], [0.5, 0.42, 0.42], [-1.6, 0.44, 0.44], [-2.5, 0.36, 0.36], [-2.9, 0.3, 0.3], [-2.75, 0.22, 0.22]].map(([z, w, h]) => ring(z, w, h, h, 18, 0.78, 2.3)), (r) => (r === 0 ? dark : r === 2 ? paint : r >= 4 ? dark : pale)),
    skin([foil([2.3, 1.15, -0.9], 1.7, 0.08, 12, 1), foil([2.5, 2.15, -2.1], 0.7, 0.08, 12, 1)], (r) => (r === 0 ? paint : pale)),
    bar([[1.1, 0.7, 0.9], [1.45, 0.16, 1.0]], 0.05, dark), box(0.42, 0.06, 0.8, 1.45, 0.05, 1.0, dark), bar([[1.1, 0.7, -1.6], [1.45, 0.16, -1.7]], 0.05, dark), box(0.42, 0.06, 0.8, 1.45, 0.05, -1.7, dark),
  ]);
  return join([body, canopy, mirrored(half), half]);
}

/** Panel van: one sloping line from bumper to roof, glass at the front and none behind. */
function buildVan(paint: string): THREE.BufferGeometry {
  const columns = 40, glass = '#141b21', dark = '#1a1d20', high = (z: number) => (z > 2.35 ? 1.02 : z > 1.15 ? 1.02 + (2.35 - z) * 0.98 : 2.2 + Math.min(0.12, (1.15 - z) * 0.2));
  const stations = [2.8, 2.74, 2.6, 2.35, 2.1, 1.8, 1.5, 1.15, 0.95, 0.4, 0.28, -1.2, -2.6, -2.76, -2.8];
  const body = skin(stations.map((z, i) => {
    const top = high(z), low = 0.3, mid = 0.85, w = i === 0 || i === stations.length - 1 ? 0.9 : 1.0;
    return ring(z, w, top - mid, mid - low, columns, mid, 0, 5);
  }), (row, _c, x, y, z) => {
    if (y < 0.46) return dark;
    if (y > 1.12 && z > 1.15 && Math.abs(x) < 0.86) return glass;
    if (y > 1.2 && y < 1.88 && Math.abs(x) > 0.9 && z > 0.4 && z < 2) return glass;
    return row === 9 ? dark : paint;
  });
  return join([body, ...[-1, 1].flatMap((s) => [box(0.34, 0.15, 0.06, s * 0.74, 0.86, 2.79, '#e6ecef'), box(0.13, 0.62, 0.05, s * 0.9, 1.15, -2.8, '#7d1010'), box(0.1, 0.26, 0.16, s * 1.12, 1.3, 1.7, dark)]),
    box(1.7, 0.16, 0.1, 0, 0.46, 2.8, dark), box(1.8, 0.16, 0.1, 0, 0.46, -2.8, dark), box(0.9, 0.12, 0.04, 0, 0.74, 2.81, dark), box(0.02, 1.7, 0.02, 0, 1.3, -2.81, dark), box(0.5, 0.12, 0.02, 0.35, 0.72, -2.81, '#e8e6d8')]);
}

function buildBody(kind: VehicleKind, color: string): THREE.BufferGeometry {
  const { half: [hx, hz], height } = MAKES[kind], W = hx * 2, L = hz * 2;
  if (kind === 'boat') return buildSpeedboat(color);
  if (kind === 'spaceship') return buildSpaceship(color);
  if (kind === 'helicopter') return buildHelicopter(color).translate(0, 1.48, 0);
  if (kind === 'plane') return buildLightPlane(color).translate(0, 1.4, 0);
  if (kind === 'bus') return painted(buildBusBody(1).scale(W, height - 0.35, L).translate(0, 0.35, 0), color);
  if (kind === 'truck') return painted(buildLorryBody().scale(W, height - 0.5, L).translate(0, 0.5, 0), color);
  if (kind === 'van') return buildVan(color);
  const style = cabinStyle(kind, 0), low = kind === 'suv' ? 0.95 : 0.8;
  return join([painted(buildCarBody().scale(W, low, L).translate(0, 0.28, 0), color), painted(buildCarCabin().scale(W * 0.92, height - 0.28 - low * 0.9, L * style.length).translate(0, 0.28 + low * 0.9, L * style.shift), color)]);
}

/** Dashboard, seats and window frame, seen from the driver's place only. */
function buildCockpit(make: Make, open: boolean, paint: string): THREE.BufferGeometry {
  const [ex, ey, ez] = make.eye, w = make.half[0] * 0.94, dash = ey - 0.42, front = ez + 0.82, back = '#1b1d20', trim = '#33373c';
  const parts = [
    skin([[-w, 0], [w, 0]].map(([x]): P3[] => [[x, dash, front - 0.16], [x, dash + 0.09, front - 0.04], [x, dash + 0.07, front + 0.3], [x, dash - 0.4, front + 0.3], [x, dash - 0.34, front - 0.1]]), back),
    box(0.44, 0.17, 0.07, ex, dash + 0.14, front - 0.06, '#121417'), box(w * 1.9, 0.02, 0.02, 0, dash - 0.02, front - 0.165, '#8b9299'),
    box(0.5, 0.13, 0.52, ex, ey - 0.86, ez - 0.02, trim), box(0.5, 0.72, 0.13, ex, ey - 0.5, ez - 0.33, trim), box(0.27, 0.19, 0.1, ex, ey - 0.02, ez - 0.36, back),
    box(w * 2, 0.04, 2.2, 0, ey - 1.06, ez, '#141618'),
  ];
  if (Math.abs(ex) > 0.1) parts.push(box(0.5, 0.13, 0.52, -ex, ey - 0.86, ez - 0.02, trim), box(0.5, 0.72, 0.13, -ex, ey - 0.5, ez - 0.33, trim), box(0.2, 0.2, 0.8, 0, ey - 0.85, ez + 0.2, back));
  // The bonnet, or as much of it as shows over the dash.
  const nose = make.half[1] - 0.05;
  if ((make.way === 'wheels' || make.way === 'ship') && nose - front > 0.5) parts.push(skin([front + 0.25, front + (nose - front) * 0.6, nose].map((z, i): P3[] => { const y = dash - 0.05 - i * 0.07, b = w * (1 - i * 0.06); return [[-b, y - 0.12, z], [-b * 0.86, y, z], [0, y + 0.05, z], [b * 0.86, y, z], [b, y - 0.12, z], [b, y - 0.4, z], [-b, y - 0.4, z]]; }), paint));
  if (!open) for (const s of [-1, 1]) {
    // Pillars, roof edge and door tops: enough to feel inside something.
    parts.push(bar([[s * w, dash, front + 0.12], [s * w * 0.88, ey + 0.3, front - 0.5]], 0.035, back, 6, 4), bar([[s * w * 0.88, ey + 0.3, front - 0.5], [s * w * 0.88, ey + 0.33, ez - 0.9]], 0.03, back, 6, 3));
    parts.push(box(0.05, 0.5, 1.7, s * w, dash - 0.3, ez - 0.05, back));
  }
  // Not over a bubble canopy: nose down, it would cross the view of a level head.
  if (!open && make.way !== 'heli' && make.way !== 'ship') parts.push(bar([[-w * 0.88, ey + 0.3, front - 0.5], [w * 0.88, ey + 0.3, front - 0.5]], 0.03, back, 6, 2));
  return join(parts);
}

function buildSteeringWheel(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [dye(new THREE.TorusGeometry(0.18, 0.017, 10, 30), '#3b4046'), dye(new THREE.CylinderGeometry(0.055, 0.06, 0.04, 16).rotateX(Math.PI / 2), '#24272b')];
  for (const a of [0, Math.PI, -Math.PI / 2]) parts.push(dye(new THREE.BoxGeometry(0.14, 0.03, 0.014).translate(0.105, 0, 0).rotateZ(a), '#7a8289'));
  return join(parts);
}

/** What a helicopter or a ship is flown with. */
function buildStick(): THREE.BufferGeometry {
  return join([bar([[0, -0.4, 0], [0, -0.16, 0.03], [0, 0, 0]], 0.014, '#7a8289', 8), dye(new THREE.CapsuleGeometry(0.026, 0.1, 6, 12).translate(0, 0.05, 0), '#2b2f34'), dye(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 10).translate(0, 0.13, 0), '#c1121c'), box(0.014, 0.03, 0.02, 0, 0.06, 0.03, '#c9a24a')]);
}

class Look {
  readonly group = new THREE.Group();
  readonly wheel: THREE.Mesh;
  readonly cockpit = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly rotors: Array<{ hub: THREE.Object3D; blades: THREE.Object3D; disc: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; tail: boolean }> = [];
  private readonly flames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly trash: Array<{ dispose(): void }> = [];
  private readonly dial: { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture };
  private shown = '';
  private readonly body: THREE.Mesh;

  constructor(readonly of: Vehicle) {
    const { kind, make, color } = of, paint = aircraftMaterial(), [ex, ey, ez] = make.eye;
    const add = <G extends THREE.BufferGeometry, M extends THREE.Material>(geometry: G, material: M, to: THREE.Object3D = this.group) => { const mesh = new THREE.Mesh(geometry, material); to.add(mesh); this.trash.push(geometry, material); return mesh; };
    paint.roughness = 0.28; paint.metalness = 0.2;
    this.body = add(buildBody(kind, color), paint);
    this.body.castShadow = true; this.body.receiveShadow = true;
    if (make.way === 'wheels') {
      const [r, x, z] = make.wheel!, geometry = buildWheel(16).scale(r / 0.36, r / 0.36, r / 0.36), rubber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
      this.trash.push(geometry, rubber);
      for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(geometry, rubber); w.rotation.order = 'YXZ'; w.position.set(i % 2 ? x : -x, r, i < 2 ? z : -z); this.wheels.push(w); this.group.add(w); }
    }
    const rotor = (radius: number, blades: number, at: P3, tail: boolean, upright: boolean) => {
      const made = buildRotor(radius, blades), hub = new THREE.Group(), blade = add(made.blades, aircraftMaterial(), hub), disc = add(made.disc, rotorBlurMaterial(), hub);
      hub.position.set(...at);
      if (tail) hub.rotation.z = Math.PI / 2;
      if (upright) hub.rotation.x = Math.PI / 2;
      this.group.add(hub); this.rotors.push({ hub, blades: blade, disc, tail });
    };
    if (kind === 'helicopter') { rotor(5.1, 4, [0, 3.56, -0.1], false, false); rotor(0.9, 3, [0.42, 2.28, -6.75], true, false); }
    if (kind === 'plane') rotor(0.95, 2, [0, 1.3, 2.68], false, true);
    if (kind === 'spaceship') for (const x of [-2.3, 2.3]) {
      const flame = add(new THREE.ConeGeometry(0.24, 1, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.5, 3), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      flame.position.set(x, 0.78, -2.8); this.flames.push(flame);
    }
    const inside = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    add(buildCockpit(make, kind === 'boat', color), inside, this.cockpit);
    const stick = make.way === 'heli' || make.way === 'ship';
    this.wheel = add(stick ? buildStick() : buildSteeringWheel(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), this.cockpit);
    this.wheel.position.set(ex, ey - (stick ? 0.5 : 0.36), ez + (stick ? 0.42 : 0.6));
    this.wheel.rotation.order = 'YXZ';
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 96;
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    this.dial = { ctx: canvas.getContext('2d')!, texture }; this.trash.push(texture);
    const dial = add(new THREE.PlaneGeometry(0.4, 0.15).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), this.cockpit);
    dial.position.set(ex, ey - 0.28, ez + 0.82 - 0.1);
    this.cockpit.visible = false;
    this.group.add(this.cockpit);
  }

  draw(elapsed: number, dt: number, inside: boolean): void {
    const { of } = this, { make } = of;
    this.group.position.copy(of.at); this.group.position.y -= of.sink * 0.4;
    this.group.quaternion.copy(of.turn);
    this.cockpit.visible = inside;
    this.body.visible = !inside || (make.way !== 'wheels' && make.way !== 'ship');
    this.wheels.forEach((w, i) => w.rotation.set(of.rolled, i < 2 ? -of.steer * 0.5 : 0, 0));
    if (make.way === 'heli' || make.way === 'ship') this.wheel.rotation.set(of.pitch * 0.5, 0, of.steer * 0.3);
    else this.wheel.rotation.set(0.42, Math.PI, make.way === 'wheels' || make.way === 'boat' ? -of.steer * 2.2 : -of.steer * 0.9);
    for (const { hub, blades, disc, tail } of this.rotors) {
      const blur = of.spin > 0.45;
      hub.children[0].rotation.y += of.spin * dt * (tail ? 60 : 34);
      blades.visible = !blur || !tail; disc.visible = blur; disc.material.uniforms.uTime.value = elapsed;
    }
    for (const f of this.flames) { f.visible = of.spin > 0.1; f.scale.set(1, 1, 0.5 + of.throttle * 3.4 + Math.sin(elapsed * 50) * 0.12); }
    if (!inside) return;
    const kmh = Math.round(of.speed * 3.6), pace = kmh > 99_999 ? `${Math.round(kmh / 3600).toLocaleString('en')} km/s` : `${kmh.toLocaleString('en')} km/h`;
    const text = `${pace}|${make.way === 'wheels' || make.way === 'boat' ? (of.speed < 0.3 ? 'P' : of.velocity.x * Math.sin(of.yaw) + of.velocity.z * Math.cos(of.yaw) < 0 ? 'R' : 'D') : `${Math.round(of.at.y)} m`}`;
    // The figures change a few times a second at most, and only then is anything uploaded.
    if (text === this.shown || (this.wait -= dt) > 0) return;
    this.shown = text; this.wait = 0.15;
    const { ctx, texture } = this.dial, [a, b] = text.split('|');
    ctx.fillStyle = '#07090b'; ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = '#eef3f6'; ctx.font = '700 36px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(a, 12, 48, 148);
    ctx.fillStyle = of.health < 0.45 ? '#ff6b4a' : '#f0b24a'; ctx.textAlign = 'right'; ctx.font = '700 32px sans-serif'; ctx.fillText(b, 246, 48, 74);
    ctx.fillRect(12, 72, 232 * Math.max(0.02, of.throttle), 7);
    texture.needsUpdate = true;
  }
  private wait = 0;
  dispose(): void { this.group.removeFromParent(); for (const t of this.trash) t.dispose(); }
}

const STREET: Record<string, VehicleKind> = { bus: 'bus', truck: 'truck', suv: 'suv', van: 'van' };
const PAINTS = ['#b3261e', '#1f4e8c', '#e3e5e6', '#23272b', '#d98a1f', '#2f6b4f', '#6d4a8c'];

/** Everything parked, moving or being driven by the player. */
export class Vehicles {
  /** The one the player sits in. */
  mine: Vehicle | null = null;
  readonly all: Vehicle[] = [];
  readonly group = new THREE.Group();
  place = 'earth';
  private readonly looks = new Map<Vehicle, Look>();
  constructor(private readonly world: VehicleWorld) { this.group.name = 'Vehicles'; world.scene.add(this.group); }

  add(kind: VehicleKind, x: number, y: number, z: number, yaw: number, color = PAINTS[Math.floor(Math.random() * PAINTS.length)]): Vehicle {
    // The one longest left behind goes when there are too many.
    if (this.all.length >= 8) { const old = this.all.find((v) => v !== this.mine); if (old) this.remove(old); }
    const v = new Vehicle(kind, color), look = new Look(v);
    v.at.set(x, y, z); v.yaw = yaw; v.turn.setFromAxisAngle(UP, yaw);
    this.all.push(v); this.looks.set(v, look); this.group.add(look.group); v.place = this.place;
    return v;
  }
  /** Takes over a car that was driving down the street. */
  take(spec: GrabbableEntitySpec): Vehicle {
    const v = this.add(STREET[spec.subKind ?? ''] ?? 'car', spec.x, this.world.ground(spec.x, spec.z), spec.z, spec.yaw, spec.colorHex);
    v.owned = spec.owned ?? null; v.stolen = !v.owned;
    return v;
  }
  remove(v: Vehicle): void {
    this.looks.get(v)?.dispose(); this.looks.delete(v);
    this.all.splice(this.all.indexOf(v), 1);
    this.world.gone?.(v);
    if (this.mine === v) this.mine = null;
  }
  clear(): void { while (this.all.length) this.remove(this.all[0]); }

  near(p: { x: number; y: number; z: number }, reach = 3.5): Vehicle | null {
    let best: Vehicle | null = null, least = reach;
    for (const v of this.all) {
      const d = Math.hypot(v.at.x - p.x, v.at.z - p.z) - v.make.half[1];
      if (v !== this.mine && v.place === this.place && v.health > 0 && d < least && Math.abs(v.at.y - p.y) < 5) { least = d; best = v; }
    }
    return best;
  }
  wheelOf(v: Vehicle): THREE.Object3D { return this.looks.get(v)!.wheel; }

  update(dt: number, elapsed: number, controls: Controls | null, inside: boolean, eye: { x: number; z: number }): void {
    for (const v of [...this.all]) {
      if (v !== this.mine && v.place !== this.place) { this.looks.get(v)!.group.visible = false; continue; }
      const mine = v === this.mine, far = Math.hypot(v.at.x - eye.x, v.at.z - eye.z);
      if (!mine && far > 2500) { this.remove(v); continue; }
      const look = this.looks.get(v)!;
      if (mine || v.speed > 0.05 || !v.grounded || v.spin > 0.02) {
        // Fast things in short steps, so they do not pass through walls.
        const steps = Math.min(4, Math.max(1, Math.ceil(Math.max(dt * 60, this.world.inSpace() ? 1 : (v.speed * dt) / 1.5))));
        for (let i = 0; i < steps; i++) v.step(dt / steps, mine ? controls : null, this.world);
      }
      look.group.visible = mine || far < 900;
      if (look.group.visible) look.draw(elapsed, dt, mine && inside);
    }
  }
  dispose(): void { this.clear(); this.group.removeFromParent(); }
}

import * as THREE from 'three';
import type { GrabbableEntitySpec } from './godModeEffects';
import { Vehicles, MAKES, type Controls, type Vehicle, type VehicleKind, type VehicleWorld } from './vehicles';

/** What the driver's seat needs of the player and the world around them. */
export interface DriverHost extends VehicleWorld {
  rig: THREE.Object3D;
  camera: THREE.Camera;
  keys: Set<string>;
  velocity: THREE.Vector3;
  look: { yaw: number; pitch: number; targetYaw: number; targetPitch: number };
  /** The headset's controllers, left and right hand first; null when playing on a screen. */
  pads(): { left: Gamepad | null; right: Gamepad | null; hands: THREE.Object3D[] } | null;
  gamepad(): Gamepad | null;
  place(): string;
  /** The nearest car in traffic; taken off the street unless only looking. */
  street(at: THREE.Vector3, reach: number, take: boolean): GrabbableEntitySpec | null;
  /** Puts the player on their feet, or in the air. */
  stand(x: number, y: number, z: number, yaw: number, flying: boolean): void;
  seated(): void;
  /** A car has been taken from the street, or from where the player keeps theirs. */
  taken(v: Vehicle, spec: GrabbableEntitySpec): void;
  buzz(strength: number): void;
  engine(kind: VehicleKind | null, effort: number, speed: number): void;
}

const { damp, clamp } = THREE.MathUtils;
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const past = (v: number, dead: number) => (Math.abs(v) > dead ? (v - Math.sign(v) * dead) / (1 - dead) : 0);

/** The player at the wheel: getting in and out, the controls, and where the eye goes. */
export class Driver {
  readonly fleet: Vehicles;
  /** What could be got into from here. */
  offer: { label: string; vehicle: Vehicle | null } | null = null;
  inside = false;
  private readonly left = new THREE.Vector3();
  private leftYaw = 0;
  private leftLook = new THREE.Vector2();
  private vehicleYaw = 0;
  private looked = 0;
  private wrecked = 0;
  private asked = 0;
  private readonly head = new THREE.Vector3();
  private headYaw = 0;
  private readonly grips: Array<number | null> = [null, null];
  private wheelTurn = 0;
  private recentred = false;
  private readonly controls: Controls = { steer: 0, gas: 0, lift: 0, pitch: 0, roll: 0, boost: false, brake: false };

  constructor(private readonly host: DriverHost) { this.fleet = new Vehicles(host); }
  get mine(): Vehicle | null { return this.fleet.mine; }

  /** Gets in or out, whichever makes sense; false if there was nothing to do. */
  use(): boolean {
    if (this.mine) { this.getOut(); return true; }
    const { host } = this, own = this.fleet.near(host.rig.position);
    if (own) { this.getIn(own); return true; }
    const spec = host.street(host.rig.position, 4.5, true);
    if (!spec) return false;
    const v = this.fleet.take(spec);
    this.getIn(v);
    host.taken(v, spec);
    return true;
  }

  /** A new vehicle in front of the player, who is put in it. */
  spawn(kind: VehicleKind, color?: string): Vehicle | null {
    const { host } = this, make = MAKES[kind], from = host.rig.position, space = host.inSpace();
    if (space && make.way !== 'ship') return null;
    if (this.mine) { const old = this.mine; this.fleet.mine = null; if (old.at.distanceTo(from) < 40) this.fleet.remove(old); }
    const face = new THREE.Vector3(); host.camera.getWorldDirection(face);
    let yaw = Math.atan2(face.x, face.z), x = from.x + Math.sin(yaw) * (make.half[1] + 3), z = from.z + Math.cos(yaw) * (make.half[1] + 3);
    let y = space ? from.y - 2 : host.ground(x, z);
    if (make.way === 'boat') {
      let found = false;
      // Out in rings until there is water deep and wide enough.
      for (let k = 0; k < 900 && !found; k++) {
        const r = 6 + k * 0.9, a = k * 2.4, wx = from.x + Math.sin(a) * r, wz = from.z + Math.cos(a) * r;
        found = [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]].every(([ox, oz]) => host.water(wx + ox, wz + oz) !== null);
        if (found) { x = wx; z = wz; y = host.water(wx, wz)! - 0.4; }
      }
      if (!found) return null;
    }
    const v = this.fleet.add(kind, x, y, z, yaw, color);
    if (make.way === 'plane' && !space && [20, 50, 90, 140].some((d) => host.wall(x + Math.sin(yaw) * d, y + 2, z + Math.cos(yaw) * d, 7))) {
      // No room for a run-up between buildings.
      v.at.y += 260; v.throttle = 0.8; v.grounded = false; v.velocity.set(Math.sin(yaw) * 48, 0, Math.cos(yaw) * 48);
    }
    this.getIn(v);
    return v;
  }

  getIn(v: Vehicle): void {
    const { host } = this;
    this.fleet.mine = v;
    this.offer = null;
    host.velocity.copy(v.velocity);
    host.seated();
    this.inside = host.pads() !== null;
    this.wheelTurn = 0; this.grips[0] = this.grips[1] = null;
    host.look.yaw = host.look.targetYaw = v.yaw + Math.PI;
    host.look.pitch = host.look.targetPitch = this.inside ? 0 : -0.16;
    this.recentre();
    this.vehicleYaw = v.yaw;
    this.seat(1);
  }

  private recentre(): void {
    const { camera } = this.host, facing = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    this.head.copy(camera.position);
    this.headYaw = facing.y;
  }

  getOut(): void {
    const { host, mine: v } = this;
    if (!v) return;
    this.fleet.mine = null;
    host.engine(null, 0, 0);
    const space = host.inSpace(), high = space || (v.at.y - host.ground(v.at.x, v.at.z) > 5 && host.water(v.at.x, v.at.z) === null);
    let side = v.make.half[0] + 0.9;
    const spot = (s: number) => _p.set(v.at.x + Math.cos(v.yaw) * s, v.at.y, v.at.z - Math.sin(v.yaw) * s);
    if (!space && host.wall(spot(side).x, v.at.y + 1, spot(side).z, 0.4)) side = -side;
    spot(side);
    host.stand(_p.x, high ? v.at.y : host.ground(_p.x, _p.z), _p.z, v.yaw + Math.PI, high);
  }

  /** Lets go without moving the player: they have been taken elsewhere. */
  private leave(): void { this.fleet.remove(this.mine!); this.host.engine(null, 0, 0); }

  /** The map has been slid under the player: the ship slides with them before the next picture is drawn. */
  carry(): void {
    if (!this.mine) return;
    const moved = _p.subVectors(this.host.rig.position, this.left);
    this.mine.at.add(moved);
    this.left.add(moved);
    this.fleet.wheelOf(this.mine)?.parent?.parent?.position.add(moved);
  }

  update(dt: number, elapsed: number, busy: boolean): void {
    const { host, fleet } = this, v = this.mine, place = host.place();
    fleet.place = place;
    if (!v) {
      host.rig.rotation.x = host.rig.rotation.z = 0;
      fleet.update(dt, elapsed, null, false, host.rig.position);
      if ((this.asked -= dt) < 0) {
        this.asked = 0.3;
        const own = fleet.near(host.rig.position), car = own || host.inSpace() ? null : host.street(host.rig.position, 4.5, false);
        this.offer = own ? { label: own.make.label, vehicle: own } : car ? { label: car.label, vehicle: null } : null;
      }
      return;
    }
    // Whatever moved the player since the last frame carries the vehicle along with them.
    const xr = host.pads() !== null, moved = _p.subVectors(host.rig.position, this.left), jump = moved.length();
    if (jump > 60 && v.make.way !== 'ship') { this.leave(); return; }
    if (jump > 1e-3) v.at.add(moved);
    if (jump > 1) {
      const turned = xr ? turnBetween(this.leftYaw, host.rig.rotation.y) : host.look.targetYaw - this.leftLook.x;
      v.yaw += turned; this.vehicleYaw = v.yaw;
      if (host.velocity.lengthSq() === 0) { v.pitch = v.roll = 0; }
    }
    v.velocity.copy(host.velocity);
    if (host.inSpace() && v.make.way !== 'ship') { this.leave(); return; }
    v.place = place;
    if (xr !== this.inside && xr) { this.inside = true; this.recentre(); }

    if (v.health <= 0 && (this.wrecked += dt) > 1.2) { this.wrecked = 0; this.getOut(); return; }
    if (v.health > 0) this.wrecked = 0;
    fleet.update(dt, elapsed, busy ? IDLE : this.read(v, xr), this.inside, host.rig.position);
    host.engine(v.health > 0 ? v.kind : null, Math.max(v.throttle, v.spin * 0.5), v.speed);
    host.velocity.copy(v.velocity);
    this.seat(dt);
  }

  private read(v: Vehicle, xr: boolean): Controls {
    const { host } = this, c = this.controls, way = v.make.way, { keys } = host;
    const key = (...codes: string[]) => (codes.some((k) => keys.has(k)) ? 1 : 0);
    Object.assign(c, IDLE);
    if (!xr) {
      c.gas = key('KeyW') - key('KeyS');
      c.steer = key('KeyD') - key('KeyA');
      c.lift = key('KeyE', 'Space') - key('KeyQ', 'KeyC');
      c.pitch = key('ArrowUp') - key('ArrowDown');
      c.roll = key('ArrowRight') - key('ArrowLeft');
      c.boost = key('ShiftLeft', 'ShiftRight') > 0;
      c.brake = key(way === 'wheels' ? 'Space' : 'KeyX') > 0;
      const gp = host.gamepad();
      if (gp) {
        c.steer += past(gp.axes[0] ?? 0, 0.14);
        c.gas += (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
        if (way !== 'wheels' && way !== 'boat') { c.pitch -= past(gp.axes[1] ?? 0, 0.16); c.lift += Number(gp.buttons[0]?.pressed ?? 0) - Number(gp.buttons[1]?.pressed ?? 0); c.roll += Number(gp.buttons[5]?.pressed ?? 0) - Number(gp.buttons[4]?.pressed ?? 0); }
        else c.brake ||= gp.buttons[0]?.pressed ?? false;
        c.boost ||= gp.buttons[10]?.pressed ?? false;
      }
    } else {
      const { left, right, hands } = host.pads()!, value = (p: Gamepad | null, i: number) => p?.buttons[i]?.value ?? 0;
      const lx = past(left?.axes[2] ?? 0, 0.14), ly = past(left?.axes[3] ?? 0, 0.14), rx = past(right?.axes[2] ?? 0, 0.16), ry = past(right?.axes[3] ?? 0, 0.16);
      c.steer = lx; c.gas = value(right, 0) - value(left, 0);
      c.boost = right?.buttons[3]?.pressed ?? false;
      const pressed = left?.buttons[3]?.pressed ?? false;
      if (pressed && !this.recentred) this.recentre();
      this.recentred = pressed;
      if (way === 'wheels' || way === 'boat') {
        const held = this.holdWheel(v, [left, right], hands);
        if (held !== null) c.steer = held;
        c.brake = right?.buttons[5]?.pressed ?? false;
      } else if (way === 'heli') { c.gas = -ly; c.lift = -ry + value(right, 0) - value(left, 0); c.roll = rx; }
      else if (way === 'plane') { c.lift = ly; c.roll = rx; }
      else { c.gas = -ly + value(right, 0); c.brake = value(left, 0) > 0.5; c.pitch = -ry; c.roll = rx; c.lift = value(right, 1) - value(left, 1); }
    }
    for (const k of ['steer', 'gas', 'lift', 'pitch', 'roll'] as const) c[k] = clamp(c[k], -1, 1);
    return c;
  }

  /** Hands closed on the steering wheel turn it. */
  private holdWheel(v: Vehicle, pads: Array<Gamepad | null>, hands: THREE.Object3D[]): number | null {
    const wheel = this.fleet.wheelOf(v), rim = wheel.parent!;
    let held = 0, turned = 0;
    pads.forEach((pad, i) => {
      if ((pad?.buttons[1]?.value ?? 0) < 0.5 || !hands[i]) { this.grips[i] = null; return; }
      rim.worldToLocal(hands[i].getWorldPosition(_p)).sub(wheel.position);
      const was = this.grips[i];
      if (was === null && _p.length() > 0.42) return;
      // Seen from the seat, which looks along +Z with +X to its left.
      const angle = Math.atan2(_p.y, _p.x);
      if (was === null) this.host.buzz(0.35); else turned += turnBetween(was, angle);
      this.grips[i] = angle; held++;
    });
    if (!held) { this.wheelTurn = 0; return null; }
    this.wheelTurn = clamp(this.wheelTurn + turned / held, -2.2, 2.2);
    return this.wheelTurn / 2.2;
  }

  /** Puts the eye in the seat, or behind. */
  private seat(dt: number): void {
    const { host, mine: v } = this;
    if (!v) return;
    const { look, rig, camera } = host, { eye, far, height } = v.make, turned = turnBetween(this.vehicleYaw, v.yaw);
    this.vehicleYaw = v.yaw;
    if (host.pads()) {
      // The horizon stays level in a headset; the cabin tilts around the player instead.
      // Only a ship, which can point straight up, takes its pilot round with it.
      rig.rotation.order = 'YXZ';
      _q.setFromAxisAngle(_up, Math.PI - this.headYaw);
      if (v.make.way === 'ship') rig.quaternion.copy(v.turn).multiply(_q);
      else rig.rotation.set(0, v.yaw + Math.PI - this.headYaw, 0);
      _q.copy(rig.quaternion);
      rig.position.set(...eye).applyQuaternion(v.turn).add(v.at).sub(_p.copy(this.head).multiplyScalar(rig.scale.x).applyQuaternion(_q));
    } else {
      this.looked = look.targetYaw !== this.leftLook.x || look.targetPitch !== this.leftLook.y ? 1.8 : this.looked - dt;
      look.targetYaw += turned; look.yaw += this.inside ? turned : turned * 0.35;
      if (this.looked <= 0 && (v.speed > 2 || this.inside)) {
        const pull = 1 - Math.exp(-dt * 2.5);
        look.targetYaw += turnBetween(look.targetYaw, v.yaw + Math.PI) * pull;
        look.targetPitch = damp(look.targetPitch, this.inside ? 0 : -0.14 - (v.make.way === 'wheels' || v.make.way === 'boat' ? 0 : v.pitch * 0.75), 2.5, dt);
      }
      look.yaw = damp(look.yaw, look.targetYaw, 8.5, dt); look.pitch = damp(look.pitch, look.targetPitch, 8.5, dt);
      if (this.inside) {
        rig.position.set(...eye).applyQuaternion(v.turn).add(v.at);
        camera.quaternion.copy(v.turn).multiply(_q.setFromEuler(_e.set(look.pitch, look.yaw - v.yaw, 0, 'YXZ')));
      } else {
        const cp = Math.cos(look.pitch), back = _p.set(Math.sin(look.yaw) * cp, -Math.sin(look.pitch), Math.cos(look.yaw) * cp);
        let reach = far;
        if (!host.inSpace()) while (reach > 3 && host.wall(v.at.x + back.x * reach, v.at.y + height + back.y * reach, v.at.z + back.z * reach, 0.5)) reach -= 1.2;
        rig.position.copy(v.at).addScaledVector(back, reach); rig.position.y += height * 1.05;
        if (!host.inSpace()) rig.position.y = Math.max(rig.position.y, host.ground(rig.position.x, rig.position.z) + 0.6, (host.water(rig.position.x, rig.position.z) ?? -1e9) + 0.5);
        camera.quaternion.setFromEuler(_e.set(look.pitch, look.yaw, 0, 'YXZ'));
      }
      this.leftLook.set(look.targetYaw, look.targetPitch);
    }
    this.left.copy(rig.position); this.leftYaw = rig.rotation.y;
  }
}
const IDLE: Controls = { steer: 0, gas: 0, lift: 0, pitch: 0, roll: 0, boost: false, brake: false };
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _up = new THREE.Vector3(0, 1, 0);

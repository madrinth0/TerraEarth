import * as THREE from 'three';
import { bar, dye, join, ring, skin, type P3 } from './skin';

/** Small things to pick up, use and throw. Metres; held the way a hand would hold them, pointing along -Z. */
export type ItemKind = 'basketball' | 'football' | 'bat' | 'hammer' | 'torch' | 'cone' | 'can' | 'bottle' | 'coffee' | 'suitcase' | 'radio' | 'rocket' | 'extinguisher' | 'umbrella' | 'camera' | 'wrench';

interface Make {
  label: string; half: P3; mass: number; bounce: number; grip: number;
  /** Rolls instead of coming to rest on a face. */
  round?: boolean;
  /** What the trigger does, for the hint. */
  use?: string;
  /** How it lies in the hand. */
  hold?: { at?: P3; turn?: P3 };
  build(): THREE.BufferGeometry;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => dye(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const tube = (top: number, bottom: number, h: number, y: number, color: string, sides = 18, open = false) => dye(new THREE.CylinderGeometry(top, bottom, h, sides, 1, open).translate(0, y, 0), color);
/** A turned shape: radius and height pairs from the bottom up. */
const turned = (profile: Array<[number, number]>, color: string, sides = 20) => dye(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), color);
const great = (radius: number, tiltX: number, tiltZ: number, color: string, width = 0.0022) => dye(new THREE.TorusGeometry(radius, width, 5, 36).rotateX(tiltX).rotateZ(tiltZ), color);

export const ITEMS: Record<ItemKind, Make> = {
  basketball: { label: 'Basketball', half: [0.12, 0.12, 0.12], mass: 0.6, bounce: 0.78, grip: 0.6, round: true, build: () => join([dye(new THREE.SphereGeometry(0.12, 28, 20), '#c8642a'), great(0.1195, 0, 0, '#1a1512'), great(0.1195, Math.PI / 2, 0, '#1a1512'), great(0.1195, 0, Math.PI / 2, '#1a1512'), dye(new THREE.TorusGeometry(0.098, 0.0022, 5, 30).translate(0, 0, 0.069), '#1a1512'), dye(new THREE.TorusGeometry(0.098, 0.0022, 5, 30).translate(0, 0, -0.069), '#1a1512')]) },
  football: { label: 'Football', half: [0.11, 0.11, 0.11], mass: 0.43, bounce: 0.68, grip: 0.6, round: true, build: () => {
    const parts = [dye(new THREE.SphereGeometry(0.11, 28, 20), '#eeeeea')], ico = new THREE.IcosahedronGeometry(1).attributes.position, seen = new Set<string>();
    for (let i = 0; i < ico.count; i++) {
      const n = new THREE.Vector3().fromBufferAttribute(ico, i).normalize(), key = n.toArray().map((v) => v.toFixed(2)).join();
      if (seen.has(key)) continue;
      seen.add(key);
      parts.push(dye(new THREE.CircleGeometry(0.036, 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)).translate(n.x * 0.106, n.y * 0.106, n.z * 0.106), '#17181a'));
    }
    return join(parts);
  } },
  bat: { label: 'Baseball bat', half: [0.034, 0.034, 0.43], mass: 0.9, bounce: 0.3, grip: 0.5, use: 'swing it', hold: { at: [0, 0, -0.32] }, build: () => join([turned([[0.0, -0.43], [0.026, -0.43], [0.026, -0.41], [0.013, -0.395], [0.013, -0.12], [0.024, 0.08], [0.033, 0.26], [0.033, 0.4], [0.024, 0.425], [0, 0.43]], '#b9854a').rotateX(-Math.PI / 2), turned([[0.0145, -0.39], [0.0145, -0.16]], '#1c1d20').rotateX(-Math.PI / 2)]) },
  hammer: { label: 'Sledgehammer', half: [0.075, 0.045, 0.42], mass: 4, bounce: 0.12, grip: 0.7, use: 'swing it', hold: { at: [0, 0, -0.28] }, build: () => join([turned([[0.018, -0.42], [0.016, 0], [0.019, 0.4]], '#8a5a30').rotateX(-Math.PI / 2), box(0.2, 0.076, 0.076, 0, 0, -0.38, '#4a4f55'), box(0.02, 0.08, 0.08, 0.1, 0, -0.38, '#8d949a'), box(0.02, 0.08, 0.08, -0.1, 0, -0.38, '#8d949a')]) },
  wrench: { label: 'Wrench', half: [0.03, 0.01, 0.13], mass: 0.7, bounce: 0.25, grip: 0.5, use: 'swing it', hold: { at: [0, 0, -0.07] }, build: () => join([box(0.024, 0.011, 0.19, 0, 0, 0.01, '#9aa2a8'), dye(new THREE.TorusGeometry(0.021, 0.0075, 8, 18).rotateX(Math.PI / 2).translate(0, 0, 0.115), '#9aa2a8'), ...[-1, 1].map((s) => box(0.012, 0.012, 0.045, s * 0.02, 0, -0.115, '#9aa2a8')), box(0.05, 0.012, 0.022, 0, 0, -0.085, '#9aa2a8')]) },
  torch: { label: 'Torch', half: [0.028, 0.028, 0.11], mass: 0.4, bounce: 0.25, grip: 0.4, use: 'switch it on', hold: { at: [0, 0, -0.04] }, build: () => join([turned([[0, -0.11], [0.017, -0.11], [0.017, 0.04], [0.028, 0.075], [0.028, 0.11], [0.024, 0.11]], '#23262a').rotateX(-Math.PI / 2), dye(new THREE.CircleGeometry(0.024, 18).rotateY(Math.PI).translate(0, 0, -0.108), '#f6f1dc'), box(0.012, 0.006, 0.022, 0, 0.018, -0.01, '#d23b2a')]) },
  cone: { label: 'Traffic cone', half: [0.17, 0.25, 0.17], mass: 1.6, bounce: 0.35, grip: 0.8, hold: { at: [0, -0.1, -0.12] }, build: () => join([box(0.34, 0.03, 0.34, 0, -0.235, 0, '#e2541f'), turned([[0.13, -0.22], [0.095, -0.08]], '#e2541f'), turned([[0.0955, -0.08], [0.066, 0.05]], '#f1efe8'), turned([[0.0655, 0.05], [0.026, 0.25], [0.018, 0.25], [0.018, 0.2]], '#e2541f')]) },
  can: { label: 'Soda', half: [0.033, 0.06, 0.033], mass: 0.35, bounce: 0.3, grip: 0.35, use: 'open it', build: () => join([turned([[0, -0.057], [0.024, -0.06], [0.033, -0.05], [0.033, 0.045], [0.027, 0.058], [0.026, 0.056], [0, 0.056]], '#c4c9cd'), turned([[0.0334, -0.046], [0.0334, 0.043]], '#c1121c'), box(0.012, 0.002, 0.02, 0, 0.058, 0.004, '#8d949a')]) },
  bottle: { label: 'Bottle', half: [0.036, 0.13, 0.036], mass: 0.6, bounce: 0.2, grip: 0.35, build: () => join([turned([[0, -0.13], [0.034, -0.13], [0.036, -0.12], [0.036, 0.02], [0.014, 0.075], [0.013, 0.12], [0.015, 0.122], [0.015, 0.13], [0, 0.13]], '#2f5a34'), turned([[0.0366, -0.09], [0.0366, -0.01]], '#e9e2cb')]) },
  coffee: { label: 'Coffee', half: [0.04, 0.06, 0.04], mass: 0.3, bounce: 0.15, grip: 0.4, build: () => join([turned([[0, -0.06], [0.029, -0.06], [0.039, 0.045]], '#f2efe8'), turned([[0.0345, -0.02], [0.0385, 0.02]], '#8a5b35'), turned([[0.041, 0.044], [0.041, 0.052], [0.035, 0.06], [0, 0.058]], '#26282b')]) },
  suitcase: { label: 'Suitcase', half: [0.09, 0.28, 0.19], mass: 7, bounce: 0.15, grip: 0.7, hold: { at: [0, -0.3, 0] }, build: () => join([skin([-0.19, -0.17, 0.17, 0.19].map((z, i) => ring(z, i % 3 ? 0.09 : 0.075, i % 3 ? 0.26 : 0.24, i % 3 ? 0.26 : 0.24, 24, -0.01, 0, 6)), '#2d4f74'), ...[-0.14, -0.05, 0.05, 0.14].map((z) => box(0.186, 0.44, 0.012, 0, -0.01, z, '#24425f')), bar([[0, 0.25, -0.06], [0, 0.285, -0.05], [0, 0.285, 0.05], [0, 0.25, 0.06]], 0.009, '#17191b'), ...[-0.15, 0.15].flatMap((z) => [-0.06, 0.06].map((x) => box(0.03, 0.02, 0.035, x, -0.275, z, '#17191b')))]) },
  radio: { label: 'Radio', half: [0.21, 0.12, 0.06], mass: 2.4, bounce: 0.15, grip: 0.6, use: 'play music', hold: { at: [0, -0.15, 0], turn: [0, Math.PI, 0] }, build: () => join([box(0.42, 0.22, 0.11, 0, -0.01, 0, '#2b2e33'), ...[-0.13, 0.13].flatMap((x) => [dye(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 24).rotateX(Math.PI / 2).translate(x, -0.03, 0.058), '#8d949a'), dye(new THREE.CylinderGeometry(0.064, 0.05, 0.014, 24).rotateX(Math.PI / 2).translate(x, -0.03, 0.06), '#111315'), dye(new THREE.SphereGeometry(0.022, 12, 8).translate(x, -0.03, 0.058), '#6b7278')]), box(0.1, 0.05, 0.01, 0, 0.0, 0.056, '#0d1519'), box(0.16, 0.022, 0.012, 0, 0.07, 0.056, '#c9a24a'), bar([[-0.16, 0.09, 0], [-0.15, 0.13, 0], [0.15, 0.13, 0], [0.16, 0.09, 0]], 0.009, '#8d949a'), bar([[0.18, 0.1, -0.03], [0.24, 0.32, -0.03]], 0.0025, '#c4c9cd')]) },
  rocket: { label: 'Firework', half: [0.03, 0.03, 0.3], mass: 0.3, bounce: 0.15, grip: 0.5, use: 'light it', hold: { at: [0, 0, -0.08] }, build: () => join([dye(new THREE.CylinderGeometry(0.028, 0.028, 0.18, 18).rotateX(-Math.PI / 2).translate(0, 0, -0.15), '#2458b8'), dye(new THREE.ConeGeometry(0.032, 0.07, 18).rotateX(-Math.PI / 2).translate(0, 0, -0.272), '#d8b13a'), ...[-0.09, -0.15, -0.21].map((z) => dye(new THREE.TorusGeometry(0.0285, 0.003, 6, 20).translate(0, 0, z), '#d8b13a')), box(0.007, 0.007, 0.4, 0.03, 0, 0.1, '#c79f63')]) },
  extinguisher: { label: 'Fire extinguisher', half: [0.075, 0.24, 0.075], mass: 6, bounce: 0.12, grip: 0.6, use: 'spray', hold: { at: [0, -0.21, -0.02] }, build: () => join([turned([[0, -0.24], [0.07, -0.24], [0.075, -0.22], [0.075, 0.09], [0.05, 0.14], [0.022, 0.155], [0.022, 0.18], [0, 0.18]], '#b5170f'), turned([[0.0756, -0.12], [0.0756, 0.02]], '#eeeae0'), box(0.03, 0.03, 0.06, 0, 0.185, 0, '#1b1d20'), box(0.02, 0.01, 0.13, 0, 0.225, 0.04, '#1b1d20'), box(0.02, 0.01, 0.12, 0, 0.2, 0.045, '#1b1d20'), bar([[0, 0.185, -0.03], [0.02, 0.18, -0.1], [0.05, 0.02, -0.11], [0.05, -0.08, -0.09]], 0.009, '#1b1d20')]) },
  umbrella: { label: 'Umbrella', half: [0.03, 0.4, 0.03], mass: 0.5, bounce: 0.15, grip: 0.5, use: 'open it', hold: { at: [0, 0.3, 0] }, build: () => join([tube(0.006, 0.006, 0.8, 0, '#8d949a', 8), turned([[0.008, 0.36], [0.02, 0.28], [0.03, 0.06], [0.034, -0.02], [0.02, -0.02]], '#1d3a5c', 8), bar([[0, -0.36, 0], [0, -0.4, 0.01], [0, -0.42, 0.045], [0, -0.39, 0.075]], 0.011, '#6b4526')]) },
  camera: { label: 'Camera', half: [0.07, 0.05, 0.045], mass: 0.7, bounce: 0.1, grip: 0.6, use: 'take a picture', hold: { at: [0, 0.02, -0.03] }, build: () => join([box(0.14, 0.085, 0.05, 0, -0.005, 0.01, '#1b1d20'), box(0.05, 0.03, 0.045, 0, 0.05, 0.01, '#1b1d20'), box(0.142, 0.02, 0.051, 0, 0.03, 0.01, '#9aa2a8'), dye(new THREE.CylinderGeometry(0.032, 0.034, 0.055, 24).rotateX(Math.PI / 2).translate(0, -0.005, -0.035), '#26292d'), dye(new THREE.CircleGeometry(0.025, 20).rotateY(Math.PI).translate(0, -0.005, -0.0635), '#27405e'), box(0.018, 0.01, 0.018, 0.05, 0.043, 0.01, '#c1121c')]) },
};
export const ITEM_KINDS = Object.keys(ITEMS) as ItemKind[];
const SWUNG = new Set<ItemKind>(['bat', 'hammer', 'wrench']);

export interface ItemWorld {
  scene: THREE.Object3D;
  ground(x: number, y: number, z: number): number;
  water(x: number, z: number): number | null;
  wall(x: number, y: number, z: number, radius: number): { x: number; z: number; depth: number } | null;
  gravity(): number;
  /** Somebody or something knocked by a thrown or swung thing. */
  strike(at: THREE.Vector3, reach: number, velocity: THREE.Vector3, mass: number): boolean;
  sound(at: THREE.Vector3, what: 'thud' | 'clang' | 'bounce' | 'smash' | 'splash' | 'click' | 'fizz' | 'spray' | 'boom', force: number): void;
  spray(at: THREE.Vector3, direction: THREE.Vector3): void;
  trail(at: THREE.Vector3): void;
  burst(at: THREE.Vector3): void;
  shards(at: THREE.Vector3): void;
  music(on: boolean, at: THREE.Vector3): void;
  shine(from: THREE.Vector3, direction: THREE.Vector3): void;
  photo(): void;
  buzz(hand: 0 | 1 | 2, strength: number): void;
}

export class Item {
  readonly at = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  hand: 0 | 1 | 2 | -1 = -1;
  resting = false; on = false; fuse = -1; gone = false; place = 'earth'; still = 0;
  /** Laid out by the street, not brought by the player. */
  found = false;
  constructor(readonly kind: ItemKind) {}
  get make(): Make { return ITEMS[this.kind]; }

  /** A rigid box, or ball, falling, sliding, tumbling and coming to rest. */
  step(dt: number, w: ItemWorld): void {
    const { make, at, velocity: v, spin } = this, [hx, hy, hz] = make.half, g = w.gravity();
    if (this.fuse >= 0) this.burn(dt, w);
    if (this.resting || this.gone) return;
    v.y -= g * dt;
    const water = w.water(at.x, at.z), size = Math.max(hx, hy, hz);
    if (water !== null && at.y < water) {
      // Hollow things float, heavy ones go down slowly.
      if (v.y < -2) { w.sound(at, 'splash', Math.min(1, -v.y / 9)); }
      v.multiplyScalar(Math.exp(-dt * 3)); spin.multiplyScalar(Math.exp(-dt * 2.5));
      v.y += g * dt * (make.mass < 3 ? 1.5 + Math.min(1, (water - at.y) * 4) : 0.7);
    } else { v.multiplyScalar(Math.exp(-dt * (make.round ? 0.12 : 0.05))); }
    at.addScaledVector(v, dt);
    const turning = spin.length();
    if (turning > 1e-4) this.turn.premultiply(_q.setFromAxisAngle(_a.copy(spin).divideScalar(turning), turning * dt)).normalize();

    const push = v.lengthSq() > 0.01 ? w.wall(at.x, at.y, at.z, size) : null;
    if (push && push.depth < 1.5) {
      const into = -(v.x * push.x + v.z * push.z);
      at.x += push.x * push.depth; at.z += push.z * push.depth;
      if (into > 0) { v.x += push.x * into * (1 + make.bounce); v.z += push.z * into * (1 + make.bounce); this.knock(into, w); }
    }
    const pace = v.length();
    if (pace > 4 && g >= 0 && w.strike(at, size + 0.25, v, make.mass)) v.multiplyScalar(-0.2);
    if (g < 0.05) return;

    const floor = w.ground(at.x, at.y, at.z);
    let hit = 0;
    if (make.round) {
      if (at.y - hy < floor) {
        at.y = floor + hy; hit = -v.y;
        v.y = hit > 0.5 ? hit * make.bounce : 0;
        // Friction at the skin turns sliding into rolling.
        const sx = v.x + spin.z * hy, sz = v.z - spin.x * hy, take = Math.min(1, dt * 40 + (hit > 0.5 ? 0.4 : 0)) * 0.285;
        v.x -= sx * take; v.z -= sz * take; spin.z -= (sx * take * 2.5) / hy; spin.x += (sz * take * 2.5) / hy;
        const roll = Math.exp(-dt * 0.45); v.x *= roll; v.z *= roll; spin.multiplyScalar(roll);
      }
    } else for (let i = 0, deep = 0; i < 8; i++) {
      // Each corner under the floor is pushed out of it, and that push turns the thing over.
      const r = _r.set(i & 1 ? hx : -hx, i & 2 ? hy : -hy, i & 4 ? hz : -hz).applyQuaternion(this.turn), under = floor - at.y - r.y;
      if (under <= 0) continue;
      if (under > deep) { at.y += (under - deep) * 0.7; deep = under; }
      _s.copy(spin).cross(r).add(v);
      const inertia = (make.mass * (hx * hx + hy * hy + hz * hz)) / 2.2, along = (n: THREE.Vector3) => 1 / make.mass + _t.copy(r).cross(n).lengthSq() / inertia;
      if (_s.y < 0) {
        const j = (-_s.y * (1 + (-_s.y > 1 ? make.bounce : 0))) / along(_up);
        hit = Math.max(hit, -_s.y);
        this.shove(r, _n.copy(_up).multiplyScalar(j), inertia);
        const slip = _n.set(_s.x, 0, _s.z), rate = slip.length();
        if (rate > 1e-3) { slip.divideScalar(rate); this.shove(r, slip.multiplyScalar(-Math.min(rate / along(slip), make.grip * j + make.mass * 0.02)), inertia); }
      }
    }
    if (hit > 1.2) this.knock(hit, w);
    // Nearly still: settle, instead of trembling from corner to corner.
    if (hit > 0) { const calm = v.lengthSq() < 0.2 ? 14 : 3; spin.multiplyScalar(Math.exp(-dt * calm)); if (calm > 3) { v.x *= Math.exp(-dt * 6); v.z *= Math.exp(-dt * 6); } }
    this.still = v.lengthSq() < 0.05 && spin.lengthSq() < 1.2 && at.y - floor < size + 0.1 ? this.still + dt : Math.max(0, this.still - dt);
    if (this.still > 0.5) { this.resting = true; v.set(0, 0, 0); spin.set(0, 0, 0); }
  }
  private shove(r: THREE.Vector3, impulse: THREE.Vector3, inertia: number): void {
    this.velocity.addScaledVector(impulse, 1 / this.make.mass);
    this.spin.addScaledVector(_t.copy(r).cross(impulse), 1 / inertia);
  }
  private knock(speed: number, w: ItemWorld): void {
    const { kind } = this, force = Math.min(1, speed / 10);
    if (kind === 'bottle' && speed > 4.5) { w.shards(this.at); w.sound(this.at, 'smash', force); this.gone = true; return; }
    w.sound(this.at, this.make.round ? 'bounce' : SWUNG.has(kind) || kind === 'can' || kind === 'extinguisher' ? 'clang' : 'thud', force);
  }

  private burn(dt: number, w: ItemWorld): void {
    this.fuse -= dt;
    w.trail(_a.set(0, 0, 0.3).applyQuaternion(this.turn).add(this.at));
    if (this.fuse > 1.5) return;
    // Lit: off it goes, the way it was pointing.
    this.resting = false;
    if (this.hand === -1) {
      this.velocity.addScaledVector(_a.set(0, 0, -1).applyQuaternion(this.turn), 62 * dt).y += (w.gravity() + 14) * dt;
      this.spin.multiplyScalar(0.8);
      // Its tail stick swings it upright.
      this.turn.slerp(_q.setFromAxisAngle(_n.set(1, 0, 0), Math.PI / 2), 1 - Math.exp(-dt * 3.5));
    }
    if (this.fuse <= 0) { w.burst(this.at); this.gone = true; }
  }
}
const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _r = new THREE.Vector3(), _s = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

interface Hand { item: Item | null; at: THREE.Vector3; turn: THREE.Quaternion; path: Array<{ at: THREE.Vector3; turn: THREE.Quaternion; dt: number }>; struck: number; grab: THREE.Vector3; grabTurn: THREE.Quaternion }

/** Everything loose that can be held, in the player's hands or lying about. */
export class Items {
  readonly all: Item[] = [];
  readonly group = new THREE.Group();
  place = 'earth';
  private readonly meshes = new Map<Item, THREE.Mesh>();
  private readonly shapes = new Map<ItemKind, THREE.BufferGeometry>();
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.08, side: THREE.DoubleSide });
  private readonly canopy: THREE.Mesh;
  private readonly hands: Hand[] = [0, 1, 2].map(() => ({ item: null, at: new THREE.Vector3(), turn: new THREE.Quaternion(), path: [], struck: 0, grab: new THREE.Vector3(), grabTurn: new THREE.Quaternion() }));

  constructor(private readonly world: ItemWorld) {
    this.group.name = 'Items';
    const dome = new THREE.SphereGeometry(0.62, 16, 8, 0, Math.PI * 2, 0, 0.95).translate(0, -0.24, 0);
    this.canopy = new THREE.Mesh(dye(dome, '#1d3a5c'), this.material);
    world.scene.add(this.group);
  }

  add(kind: ItemKind, x: number, y: number, z: number, yaw = 0): Item {
    if (this.all.length >= 40) { const old = this.all.find((i) => i.hand === -1); if (old) this.remove(old); }
    const item = new Item(kind);
    item.at.set(x, y, z); item.turn.setFromAxisAngle(_up, yaw); item.place = this.place;
    let shape = this.shapes.get(kind);
    if (!shape) this.shapes.set(kind, (shape = ITEMS[kind].build()));
    const mesh = new THREE.Mesh(shape, this.material);
    mesh.castShadow = true;
    this.all.push(item); this.meshes.set(item, mesh); this.group.add(mesh);
    return item;
  }
  remove(item: Item): void {
    this.meshes.get(item)?.removeFromParent(); this.meshes.delete(item);
    this.all.splice(this.all.indexOf(item), 1);
    if (item.on && item.kind === 'radio') this.world.music(false, item.at);
    for (const h of this.hands) if (h.item === item) h.item = null;
  }
  held(hand: 0 | 1 | 2): Item | null { return this.hands[hand].item; }

  /** What the hand would close on: right beside it, or further off along the way it points. */
  reach(at: THREE.Vector3, dir: THREE.Vector3, near: number, far: number): Item | null {
    let best: Item | null = null, least = 1;
    for (const item of this.all) {
      if (item.hand !== -1 || item.place !== this.place) continue;
      const d = _a.subVectors(item.at, at), size = Math.max(...item.make.half), along = d.dot(dir), off = Math.sqrt(Math.max(0, d.lengthSq() - along * along));
      const score = d.length() < near + size ? 0.1 * d.length() : along > 0 && along < far ? 0.2 + off / (size + 0.12 + along * 0.09) : 9;
      if (score < least) { least = score; best = item; }
    }
    return best;
  }
  take(hand: 0 | 1 | 2, item: Item, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const h = this.hands[hand], { hold } = item.make;
    h.item = item; h.path.length = 0; h.at.copy(at); h.turn.copy(turn);
    h.grab.set(...(hold?.at ?? [0, 0, -0.05] as P3));
    h.grabTurn.setFromEuler(new THREE.Euler(...(hold?.turn ?? [0, 0, 0] as P3)));
    item.hand = hand; item.resting = false; item.still = 0; item.found = false;
    this.world.buzz(hand, 0.4);
  }
  /** Opens the hand: the thing leaves with the speed and twist it had. */
  drop(hand: 0 | 1 | 2, thrown?: THREE.Vector3): void {
    const h = this.hands[hand], { item, path } = h;
    if (!item) return;
    h.item = null; item.hand = -1;
    if (thrown) { item.velocity.copy(thrown); item.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6); return; }
    const first = path[0], last = path[path.length - 1], time = path.reduce((s, p) => s + p.dt, 0);
    item.velocity.set(0, 0, 0); item.spin.set(0, 0, 0);
    if (!first || path.length < 2) return;
    item.velocity.subVectors(last.at, first.at).divideScalar(time).multiplyScalar(1.25).clampLength(0, 32);
    _q.copy(last.turn).multiply(first.turn.clone().invert());
    if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    item.spin.set(_q.x, _q.y, _q.z).multiplyScalar(2 / time).clampLength(0, 30);
  }

  /** The trigger, or a click. */
  use(hand: 0 | 1 | 2): void {
    const item = this.hands[hand].item, w = this.world;
    if (!item) return;
    switch (item.kind) {
      case 'torch': item.on = !item.on; w.sound(item.at, 'click', 0.5); break;
      case 'umbrella': item.on = !item.on; w.sound(item.at, 'thud', 0.3); break;
      case 'radio': item.on = !item.on; w.sound(item.at, 'click', 0.5); w.music(item.on, item.at); break;
      case 'can': if (!item.on) { item.on = true; w.sound(item.at, 'fizz', 0.6); } break;
      case 'rocket': if (item.fuse < 0) { item.fuse = 3.2; w.sound(item.at, 'fizz', 1); } break;
      case 'camera': w.sound(item.at, 'click', 1); w.photo(); break;
    }
    w.buzz(hand, 0.3);
  }
  /** While the trigger is held. */
  squeeze(hand: 0 | 1 | 2): void {
    const item = this.hands[hand].item;
    if (item?.kind !== 'extinguisher') return;
    this.world.spray(_a.set(0, 0.16, -0.14).applyQuaternion(item.turn).add(item.at), _t.set(0, 0, -1).applyQuaternion(item.turn));
    this.world.sound(item.at, 'spray', 0.7);
  }

  move(hand: 0 | 1 | 2, at: THREE.Vector3, turn: THREE.Quaternion, dt: number): void {
    const h = this.hands[hand], { item } = h;
    if (!item) return;
    // Settles into the hand over a few frames instead of jumping there.
    h.turn.copy(turn); h.at.copy(at);
    const want = _t.copy(h.grab).applyQuaternion(turn).add(at), ease = 1 - Math.exp(-dt * 26);
    item.at.distanceToSquared(want) > 4 ? item.at.lerp(want, Math.min(1, ease * 0.6)) : item.at.lerp(want, item.at.distanceToSquared(want) < 0.01 ? 1 : ease);
    item.turn.slerp(_q.copy(turn).multiply(h.grabTurn), item.turn.angleTo(_q) < 0.15 ? 1 : ease);
    h.path.push({ at: item.at.clone(), turn: item.turn.clone(), dt });
    if (h.path.length > 7) h.path.shift();
    h.struck -= dt;
    if (!SWUNG.has(item.kind) || h.path.length < 3 || h.struck > 0) return;
    const tip = _r.set(0, 0, -item.make.half[2]), a = h.path[h.path.length - 3], b = h.path[h.path.length - 1];
    const end = _n.copy(tip).applyQuaternion(b.turn).add(b.at), was = _s.copy(tip).applyQuaternion(a.turn).add(a.at), swing = _t.subVectors(end, was).divideScalar(b.dt + h.path[h.path.length - 2].dt);
    if (swing.length() < 4.5) return;
    if (this.world.strike(end, 0.35, swing, item.make.mass * 2.5)) { h.struck = 0.35; this.world.sound(end, 'thud', 0.8); this.world.buzz(hand, 1); }
  }

  update(dt: number, eye: THREE.Vector3): void {
    let lamp: Item | null = null, shade: Item | null = null;
    for (const item of [...this.all]) {
      const mesh = this.meshes.get(item)!, here = item.place === this.place || item.hand !== -1;
      mesh.visible = here;
      if (item.hand !== -1) item.place = this.place;
      if (!here) continue;
      const far = item.at.distanceTo(eye);
      if (item.hand === -1) {
        if (far > (item.found ? 130 : 400)) { this.remove(item); continue; }
        // Quick things in short steps, so that they land on the ground and not under it.
        const steps = item.resting && item.fuse < 0 ? 1 : 3;
        for (let i = 0; i < steps; i++) item.step(dt / steps, this.world);
      } else if (item.fuse >= 0) item.step(dt, this.world);
      if (item.gone) { this.remove(item); continue; }
      mesh.position.copy(item.at); mesh.quaternion.copy(item.turn);
      if (item.on && item.kind === 'torch') lamp = item;
      if (item.on && item.kind === 'umbrella') shade = item;
      if (item.on && item.kind === 'radio') this.world.music(true, item.at);
    }
    if (lamp) this.world.shine(lamp.at, _a.set(0, 0, -1).applyQuaternion(lamp.turn));
    if (shade) { this.meshes.get(shade)!.add(this.canopy); this.canopy.position.y = 0; } else this.canopy.removeFromParent();
  }
  dispose(): void {
    while (this.all.length) this.remove(this.all[0]);
    for (const shape of this.shapes.values()) shape.dispose();
    this.canopy.geometry.dispose(); this.material.dispose(); this.group.removeFromParent();
  }
}

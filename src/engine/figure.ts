import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { forge } from './bodyForge';
import { personMaterial } from './bodySurface';
import { Ease, HELD, JOINT, MOVES, Rig, mix, rest, sit, stance, stride, type Move, type Stance } from './motion';
import { buildPersonGeometries, carried, CARRIED_TINT, type CarriedThing } from './people';

type Parts = Record<string, THREE.BufferGeometry>;
let simple: Parts | null = null, fine: Parts | null = null, cloth: THREE.MeshStandardMaterial | null = null;
const block = new THREE.BoxGeometry(1, 1, 1), BONES = 16, FIST = 14;
block.userData.sharedInteriorAsset = true;

export interface FigureLook { shirtColor: string; pantsColor: string; skinColor: string; hairColor: string; hairStyle: 'short' | 'long' | 'curly' | 'bun'; seated: boolean; bare?: boolean }

/**
 * Someone indoors: the same sculpted, jointed people as on the street, drawn whole in one go. The
 * finest shape is made the first time anybody comes close enough to tell.
 */
export class Figure {
  readonly group = new THREE.Group();
  /** Moves what the hands are holding, once the body is posed. */
  props?: (now: Stance, rig: Rig, time: number) => void;
  seat = 0.44;
  readonly now = stance();
  private readonly rig = new Rig();
  private readonly ease = new Ease();
  private readonly mesh: THREE.SkinnedMesh;
  private readonly plain: THREE.BufferGeometry;
  private near?: THREE.BufferGeometry;
  private held?: THREE.Mesh;
  private last = 0;
  private gait = 0;
  private pace = 0;
  private walking = false;
  private readonly own: number;
  private readonly skull: [number, number];
  private readonly build: number;

  constructor(private readonly look: FigureLook, own = Math.random()) {
    this.own = own;
    const long = this.long, odd = (n: number) => (own * n) % 1;
    this.skull = [0.95 + odd(17) * 0.1, 0.96 + odd(31) * 0.08];
    this.build = (long ? 0.9 : 0.98) + odd(43) * 0.14;
    simple ??= buildPersonGeometries();
    cloth ??= personMaterial();
    cloth.userData.sharedInteriorAsset = true;
    this.plain = this.weld(simple, false);
    this.plain.userData.sharedInteriorAsset = true;
    const mesh = (this.mesh = new THREE.SkinnedMesh(this.plain, cloth)), bones = Array.from({ length: BONES }, () => new THREE.Bone());
    bones.forEach((bone, i) => { bone.matrixWorld = i < 14 ? this.rig.parts[i] : new THREE.Matrix4(); });
    // The joints are placed by `Rig`, in the figure's own space.
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    mesh.userData.figure = this;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
    this.group.add(mesh);
    void forge('people').then((parts) => { fine = parts; });
    const eye = new THREE.Vector3(), at = new THREE.Vector3();
    mesh.onBeforeRender = (_r, _s, camera) => {
      if (!fine) return;
      const far = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(at.setFromMatrixPosition(mesh.matrixWorld));
      // Drawn from the next frame on; shapes cannot change halfway through one.
      if (far < 4.2) mesh.geometry = this.near ??= this.weld(fine, true);
      else if (far > 5) mesh.geometry = this.plain;
    };
  }

  private get long() { return this.look.hairStyle === 'long' || this.look.hairStyle === 'bun'; }

  private weld(of: Parts, close: boolean): THREE.BufferGeometry {
    const { look, long, own } = this, tint = new THREE.Color(), odd = (n: number) => ((own * n) % 1) * 2 - 1;
    const take = (name: string, bone: number, color?: string, face = false) => {
      const copy = of[name].clone(), n = copy.attributes.position.count, shade = copy.attributes.color;
      const joints = new Uint8Array(n * 4), share = new Uint8Array(n * 4), looks = new Float32Array(n * 4);
      const own4 = face ? [odd(7.3) * 0.7, odd(13.1) * 0.7, odd(19.7) * 0.7, 1 + odd(29.3) * 0.7] : [0, 0, 0, 1];
      for (let i = 0; i < n; i++) { joints[i * 4] = bone; share[i * 4] = 255; looks.set(own4, i * 4); }
      copy.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
      copy.setAttribute('skinWeight', new THREE.BufferAttribute(share, 4, true));
      copy.setAttribute('aLook', new THREE.BufferAttribute(looks, 4));
      if (color) {
        tint.set(color);
        // Colours above 3 are nobody's to tint (humanForms.ts).
        for (let i = 0; i < n; i++) if (shade.getX(i) <= 3) shade.setXYZ(i, shade.getX(i) * tint.r, shade.getY(i) * tint.g, shade.getZ(i) * tint.b);
      }
      return copy;
    };
    const { shirtColor: shirt, pantsColor: trousers, skinColor: skin, hairColor: hair } = look, cut = { short: 'crop', curly: 'curls', long: 'loose', bun: 'tail' }[look.hairStyle];
    const pieces = [
      take(close ? (long ? 'she' : 'plain') : 'torso', JOINT.torso, shirt),
      take(close ? 'hips' : 'seat', JOINT.torso, trousers),
      take(close ? (long ? 'headShe' : 'headHe') : 'head', JOINT.head, skin, true),
      take(close ? (long ? 'eyesShe' : 'eyesHe') : 'face', JOINT.head, close ? skin : undefined, true),
      take(close ? cut : long ? 'hairLong' : 'hairShort', JOINT.head, hair, true),
    ];
    for (let i = 0; i < 2; i++) {
      pieces.push(take(close ? 'fineThigh' : 'thigh', JOINT.thigh + i, trousers), take(close ? (look.bare ? 'calf' : 'fineShin') : 'shin', JOINT.shin + i, look.bare ? skin : trousers), take(close ? 'fineShoe' : 'shoe', JOINT.foot + i, '#2a2420'),
        take(close ? 'upper' : 'upperArm', JOINT.upper + i, shirt), take(close ? (look.bare ? 'bare' : 'fore') : 'forearm', JOINT.fore + i, look.bare ? skin : shirt),
        take(close ? (i ? 'handR' : 'handL') : 'hand', JOINT.hand + i, skin));
      if (close) pieces.push(take(i ? 'fistR' : 'fistL', FIST + i, skin));
    }
    const whole = mergeGeometries(pieces)!;
    pieces.forEach((piece) => piece.dispose());
    return whole;
  }

  /** A step towards (x, z); false once within `near` of it. */
  walk(x: number, z: number, dt: number, near = 0.25, speed = 1.18): boolean {
    const at = this.group.position, dx = x - at.x, dz = z - at.z, far = Math.hypot(dx, dz);
    if (far <= near) return false;
    const step = Math.min(far, speed * dt), turn = Math.atan2(dx, dz) - this.group.rotation.y;
    at.x += (dx / far) * step;
    at.z += (dz / far) * step;
    this.group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 6);
    // Two steps to 1.35 m.
    this.gait += (step / 1.35) * Math.PI * 2;
    return (this.walking = true);
  }

  /** Doing `move` at `time`, on the way somewhere if `walk` moved them. */
  act(move: Move, time: number): void {
    const { now, rig, own, look, gait } = this, dt = Math.min(0.1, Math.max(0, time - this.last)), seated = look.seated ? 1 : 0;
    this.last = time;
    this.pace += ((this.walking ? 0.42 : 0) - this.pace) * Math.min(1, dt * 7);
    const pace = this.pace < 0.03 ? 0 : this.pace;
    this.walking = false;
    rest(now);
    if (seated) sit(now, this.seat, 1, own > 0.62 && move !== 'type' && move !== 'pulldown');
    if (pace > 0) {
      // Hands may be busy on the way; the legs are not.
      MOVES[move](now, time, own);
      const kept = mix(rest(spare), now, 1);
      rest(now);
      stride(now, gait, pace);
      if (move !== 'stand' && move !== 'wait') for (let i = 0; i < 2; i++) Object.assign(now.arms[i], kept.arms[i]);
      now.headPitch = kept.headPitch; now.headYaw += kept.headYaw;
    } else MOVES[move](now, time, own);
    this.ease.settle(now, move, dt);
    rig.solve(now, this.build, this.long ? 0.86 : 1, this.skull, this.long && this.mesh.geometry !== this.plain ? 0.89 : 1);
    const { bones } = this.mesh.skeleton;
    if (this.mesh.geometry !== this.plain) for (let i = 0; i < 2; i++) {
      // Of the open hand and the closed one, the other shrinks to nothing.
      bones[FIST + i].matrixWorld.copy(rig.shut[i] ? rig.parts[JOINT.hand + i] : NOWHERE);
      bones[JOINT.hand + i].matrixWorld = rig.shut[i] ? NOWHERE : rig.parts[JOINT.hand + i];
    } else for (let i = 0; i < 2; i++) bones[JOINT.hand + i].matrixWorld = rig.parts[JOINT.hand + i];

    const holds = HELD[move] as CarriedThing | undefined;
    if (holds) {
      this.held ??= new THREE.Mesh(block, new THREE.MeshStandardMaterial({ roughness: 0.5 }));
      if (!this.held.parent) { this.held.matrixAutoUpdate = false; this.group.add(this.held); }
      (this.held.material as THREE.MeshStandardMaterial).color.copy(CARRIED_TINT[holds]);
      carried(this.held.matrix, holds, rig);
      this.held.matrixWorldNeedsUpdate = true;
    }
    if (this.held) this.held.visible = !!holds;
    this.props?.(now, rig, time);
  }

  dispose(): void {
    this.plain.dispose();
    this.near?.dispose();
    this.mesh.skeleton.dispose();
  }
}
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0), spare = stance();

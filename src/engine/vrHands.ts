import * as THREE from 'three';
import { dye, join, type P3 } from './skin';

/** A round-ended limb between two points. */
const limb = (from: P3, to: P3, radius: number, color: string): THREE.BufferGeometry => {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), along = b.clone().sub(a);
  const g = new THREE.CapsuleGeometry(radius, along.length(), 5, 12);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
  return dye(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
};
const lump = (at: P3, size: P3, color: string, turn = 0) => dye(new THREE.SphereGeometry(1, 18, 12).scale(...size).rotateY(turn).translate(...at), color);

const LEATHER = '#3b3f46', PALM = '#26292e', SEAM = '#565c66';
/** Knuckles across the hand: how far out, how far forward, and the two lengths and the thickness beyond. */
const FINGERS: Array<[x: number, z: number, near: number, tip: number, thick: number]> = [
  [-0.031, 0, 0.041, 0.037, 0.0098], [-0.0105, -0.004, 0.045, 0.042, 0.0102], [0.0105, -0.001, 0.042, 0.038, 0.0097], [0.0305, 0.008, 0.033, 0.03, 0.0086],
];

/** The back, palm, thumb and cuff of a right hand, palm down, fingers toward -Z, knuckles at the origin. */
function palmGeometry(accent: string): THREE.BufferGeometry {
  const parts = FINGERS.map(([x, z, , , thick]) => limb([x * 0.62, 0, 0.078], [x, 0.001, z], thick * 1.28, LEATHER));
  parts.push(
    lump([0, -0.004, 0.044], [0.04, 0.0145, 0.046], LEATHER), lump([0.002, -0.011, 0.042], [0.036, 0.011, 0.04], PALM),
    lump([-0.028, -0.012, 0.058], [0.017, 0.0145, 0.03], LEATHER, 0.45),
    limb([-0.033, -0.012, 0.045], [-0.052, -0.016, 0.014], 0.0118, LEATHER), limb([-0.052, -0.016, 0.014], [-0.051, -0.02, -0.014], 0.0104, LEATHER),
    // Wrist and cuff.
    dye(new THREE.CylinderGeometry(0.027, 0.0265, 0.03, 20).rotateX(Math.PI / 2).scale(1.05, 0.78, 1).translate(0, -0.002, 0.092), LEATHER),
    dye(new THREE.CylinderGeometry(0.031, 0.036, 0.052, 24).rotateX(-Math.PI / 2).scale(1.05, 0.82, 1).translate(0, -0.002, 0.128), PALM),
    dye(new THREE.TorusGeometry(0.0325, 0.0028, 8, 28).scale(1.05, 0.82, 1).translate(0, -0.002, 0.105), accent),
    dye(new THREE.TorusGeometry(0.0362, 0.0024, 8, 28).scale(1.05, 0.82, 1).translate(0, -0.002, 0.152), SEAM),
    ...FINGERS.map(([x, z]) => lump([x, 0.0105, z + 0.003], [0.0075, 0.0042, 0.0095], SEAM)),
  );
  return join(parts);
}

const bone = (fingers: number[], part: 0 | 1): THREE.BufferGeometry => join(fingers.flatMap((i) => {
  const [x, z, near, tip, thick] = FINGERS[i], long = part ? tip : near;
  // Each piece is made about its own joint.
  const [dx, dz] = fingers.length > 1 ? [x, part ? z + BEND - near : z] : [0, 0];
  return [limb([dx, 0, dz], [dx, 0, dz - long + thick * 0.6], thick * (part ? 0.93 : 1), LEATHER), ...(part ? [lump([dx, 0.0035, dz - long + thick * 0.8], [thick * 0.62, thick * 0.6, thick * 0.9], SEAM)] : [])];
}));
/** Where the three outer fingers bend together. */
const BEND = 0.041;

/** A gloved hand that opens, points and closes with the trigger and grip. */
export class VrHand {
  readonly group = new THREE.Group();
  private readonly joints: THREE.Object3D[] = [];
  private pull = 0;
  private grip = 0;
  private holding = 0;

  constructor(left: boolean, accent: string) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
    const wrist = new THREE.Group();
    wrist.add(new THREE.Mesh(palmGeometry(accent), material));
    for (const fingers of [[0], [1, 2, 3]]) {
      const near = new THREE.Mesh(bone(fingers, 0), material), tip = new THREE.Mesh(bone(fingers, 1), material);
      const [x, z, length] = FINGERS[0];
      if (fingers.length === 1) near.position.set(x, 0, z);
      tip.position.z = fingers.length === 1 ? -length : -BEND;
      near.add(tip);
      wrist.add(near);
      this.joints.push(near, tip);
    }
    this.group.add(wrist);
    this.group.scale.x = left ? -1 : 1;
    this.group.traverse((o) => { o.raycast = () => {}; });
  }

  update(dt: number, trigger: number, squeeze: number, holding: boolean): void {
    const k = 1 - Math.exp(-dt * 18);
    this.pull += (Math.max(trigger, holding ? 0.75 : 0) - this.pull) * k;
    this.grip += (Math.max(squeeze, holding ? 1 : 0) - this.grip) * k;
    this.holding += ((holding ? 1 : 0) - this.holding) * k;
    const { joints, pull, grip, holding: h } = this, wrist = this.group.children[0];
    joints[0].rotation.x = -0.16 - pull * 1.05;
    joints[1].rotation.x = -0.22 - pull * 1.45;
    joints[2].rotation.x = -0.42 - grip * 0.95;
    joints[3].rotation.x = -0.6 - grip * 1.15;
    // Empty, it points where the ray goes. Holding, the fist turns until what it holds lies along the ray.
    wrist.rotation.set(0, h * -1.35, -0.95 + h * 2.75, 'ZYX');
    wrist.position.set(h * 0.012, -0.012 - h * 0.022, 0.05 - h * 0.05);
  }
}

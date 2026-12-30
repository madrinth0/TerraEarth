import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { forge } from './bodyForge';
import { personMaterial } from './bodySurface';
import { inView, simplifyGeometry } from './instanceLod';
import { BODY, Ease, HELD, JOINT, MOVES, Rig, mix, rest, sit, stance, stride, type Move } from './motion';
import { FABRIC, wear, type Cut, type FinePart, type Top } from './humanForms';

/** Height, half width, front reach (+Z), back reach (-Z), optional shift in X, optional shade. */
type Ring = [y: number, width: number, front: number, back: number, shift?: number, shade?: number];

/** Lofts a closed, smooth-shaded skin through elliptical rings listed top to bottom or bottom to top. */
function loft(rings: Ring[], segments: number, tint?: THREE.ColorRepresentation): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], index: number[] = [];
  const base = new THREE.Color(tint ?? '#ffffff');
  const rising = rings[rings.length - 1][0] > rings[0][0];
  rings.forEach(([y, width, front, back, shift = 0, shade = 1], r) => {
    for (let s = 0; s <= segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      positions.push(shift + Math.sin(angle) * width, y, (front + back) / 2 + Math.cos(angle) * (front - back) / 2);
      uvs.push(s / segments, r / (rings.length - 1));
      colors.push(base.r * shade, base.g * shade, base.b * shade);
      if (r > 0 && s < segments) {
        const a = (r - 1) * (segments + 1) + s, b = a + segments + 1;
        if (rising) index.push(a, a + 1, b, b, a + 1, b + 1);
        else index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Close the shading seam where the ring meets itself.
  const normal = geometry.attributes.normal;
  for (let r = 0; r < rings.length; r++) {
    const a = r * (segments + 1), b = a + segments;
    const x = normal.getX(a) + normal.getX(b), y = normal.getY(a) + normal.getY(b), z = normal.getZ(a) + normal.getZ(b);
    const length = Math.hypot(x, y, z) || 1;
    normal.setXYZ(a, x / length, y / length, z / length);
    normal.setXYZ(b, x / length, y / length, z / length);
  }
  return geometry;
}

function tinted(geometry: THREE.BufferGeometry, tint: THREE.ColorRepresentation): THREE.BufferGeometry {
  const color = new THREE.Color(tint);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

const ball = (radius: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, tint: string) =>
  tinted(new THREE.SphereGeometry(radius, 7, 5).scale(sx, sy, sz).translate(x, y, z), tint);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, tint: string) =>
  tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), tint);

function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  return merged;
}

export function buildPersonGeometries() {
  // Vertex shades multiply the garment colour: belt, hem, placket and pockets come out darker.
  const torso = join([
    loft([
      [-0.024, 0.12, 0.08, -0.1, 0, 0.4], [-0.02, 0.165, 0.108, -0.128, 0, 0.8], [0.03, 0.166, 0.11, -0.128, 0, 0.62],
      [0.05, 0.168, 0.114, -0.128], [0.16, 0.15, 0.108, -0.108], [0.26, 0.157, 0.116, -0.112], [0.37, 0.176, 0.126, -0.122], [0.46, 0.19, 0.112, -0.122],
      [0.515, 0.182, 0.082, -0.108], [0.55, 0.125, 0.06, -0.085], [0.59, 0.07, 0.05, -0.07, 0, 0.8], [0.6, 0.055, 0.04, -0.055, 0, 0.6],
    ], 12),
    box(0.012, 0.42, 0.008, 0, 0.26, 0.116, '#6a6a6a'),
    box(0.075, 0.012, 0.012, 0.085, 0.38, 0.115, '#777777'),
    box(0.09, 0.014, 0.012, 0.1, 0.12, 0.098, '#777777'), box(0.09, 0.014, 0.012, -0.1, 0.12, 0.098, '#777777'),
  ]);

  const seat = join([loft([[-0.1, 0.05, 0.05, -0.05, 0, 0.5], [-0.075, 0.13, 0.09, -0.1, 0, 0.8], [-0.01, 0.16, 0.104, -0.124]], 12)]);

  const head = join([
    loft([
      [-0.118, 0.026, 0.084, 0.022], [-0.1, 0.05, 0.097, -0.012], [-0.066, 0.064, 0.099, -0.05], [-0.03, 0.071, 0.099, -0.078], [0.012, 0.0765, 0.093, -0.096],
      [0.036, 0.0775, 0.1, -0.1], [0.07, 0.074, 0.096, -0.1], [0.1, 0.062, 0.078, -0.086], [0.122, 0.036, 0.046, -0.054], [0.13, 0.002, 0, -0.004],
    ], 12),
    loft([[-0.22, 0.075, 0.045, -0.08], [-0.15, 0.054, 0.034, -0.066], [-0.05, 0.05, 0.03, -0.066]], 9),
    loft([[-0.036, 0.0165, 0.118, 0.08], [-0.027, 0.0155, 0.125, 0.08], [0.004, 0.0085, 0.109, 0.08], [0.032, 0.006, 0.098, 0.08]], 6),
    ball(0.026, -0.078, -0.004, -0.008, 0.38, 1.15, 0.72, '#f2e2dc'), ball(0.026, 0.078, -0.004, -0.008, 0.38, 1.15, 0.72, '#f2e2dc'),
  ]);

  // Face paint keeps its own colours whatever the skin tone.
  const faceParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    faceParts.push(
      ball(0.0125, side * 0.031, 0.012, 0.083, 1.1, 0.62, 0.8, '#e9e4dc'),
      ball(0.0058, side * 0.031, 0.012, 0.0915, 1, 1, 0.6, '#2a1b12')
    );
  }
  const face = join(faceParts);

  const crown: Ring[] = [[0.062, 0.084, 0.106, -0.114], [0.098, 0.076, 0.099, -0.108], [0.128, 0.053, 0.069, -0.082], [0.144, 0.004, 0.004, -0.012]];
  const hairShort = join([loft([[-0.06, 0.062, -0.045, -0.094, 0, 0.7], [-0.02, 0.081, -0.012, -0.108, 0, 0.8], [0.03, 0.084, 0.012, -0.114, 0, 0.9], ...crown], 12)]);
  const hairLong = join([
    loft([
      [-0.25, 0.03, -0.075, -0.1, 0, 0.65], [-0.225, 0.082, -0.05, -0.122, 0, 0.7], [-0.12, 0.092, -0.016, -0.13, 0, 0.8], [0, 0.09, 0.018, -0.126, 0, 0.92],
      [0.035, 0.088, 0.036, -0.122], ...crown,
    ], 12),
  ]);
  const cap = join([
    loft([[0.045, 0.087, 0.108, -0.114, 0, 0.75], [0.07, 0.088, 0.11, -0.116], [0.115, 0.076, 0.094, -0.1], [0.148, 0.044, 0.05, -0.06], [0.158, 0.004, 0, -0.008]], 12),
    loft([[0.052, 0.066, 0.185, 0.05, 0, 0.7], [0.06, 0.068, 0.19, 0.05, 0, 0.9]], 10),
    tinted(new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2).scale(0.068, 1, 0.07).translate(0, 0.06, 0.12), '#e0e0e0'),
  ]);

  const thigh = join([loft([[0.05, 0.045, 0.05, -0.06], [0.01, 0.084, 0.082, -0.1], [-0.12, 0.081, 0.082, -0.094], [-0.28, 0.067, 0.071, -0.074], [-0.42, 0.055, 0.063, -0.058], [-0.475, 0.03, 0.04, -0.035]], 9)]);
  const shin = join([loft([[0.035, 0.034, 0.045, -0.04], [0, 0.055, 0.062, -0.06], [-0.12, 0.056, 0.052, -0.076], [-0.27, 0.048, 0.046, -0.06], [-0.4, 0.05, 0.056, -0.058, 0, 0.85], [-0.405, 0.03, 0.035, -0.035, 0, 0.4]], 9)]);
  const shoe = join([
    loft([[-0.467, 0.044, 0.172, -0.075, 0, 0.35], [-0.448, 0.046, 0.178, -0.079, 0, 0.45], [-0.446, 0.043, 0.172, -0.074], [-0.42, 0.043, 0.14, -0.07], [-0.395, 0.04, 0.075, -0.062], [-0.365, 0.036, 0.045, -0.05, 0, 0.8]], 10),
    tinted(new THREE.CircleGeometry(1, 10).rotateX(Math.PI / 2).scale(0.044, 1, 0.124).translate(0, -0.467, 0.049), '#555555'),
  ]);

  const upperArm = join([loft([[0.052, 0.022, 0.028, -0.032], [0.03, 0.052, 0.055, -0.062], [-0.05, 0.055, 0.056, -0.06], [-0.18, 0.045, 0.047, -0.047], [-0.29, 0.039, 0.041, -0.041], [-0.32, 0.02, 0.022, -0.022]], 8)]);
  const forearm = join([loft([[0.025, 0.02, 0.022, -0.022], [0, 0.039, 0.041, -0.04], [-0.09, 0.041, 0.043, -0.04], [-0.22, 0.032, 0.034, -0.032, 0, 0.9], [-0.225, 0.018, 0.02, -0.018, 0, 0.5]], 8)]);
  const hand = join([
    loft([[-0.205, 0.02, 0.026, -0.024], [-0.245, 0.0165, 0.032, -0.026], [-0.3, 0.017, 0.043, -0.036], [-0.335, 0.0145, 0.045, -0.032], [-0.38, 0.0115, 0.046, -0.016], [-0.41, 0.006, 0.036, 0]], 7),
    loft([[-0.255, 0.01, 0.04, 0.02], [-0.3, 0.0095, 0.062, 0.042], [-0.335, 0.005, 0.066, 0.054]], 5),
  ]);

  /** Coat tails, or a skirt: an open flare from the waist. */
  const skirt = join([loft([[-0.4, 0.195, 0.165, -0.175, 0, 0.7], [-0.2, 0.188, 0.152, -0.16, 0, 0.92], [0.02, 0.172, 0.12, -0.135], [0.14, 0.153, 0.111, -0.112]], 14)]);
  const backpack = join([
    loft([[0.08, 0.09, -0.12, -0.19, 0, 0.7], [0.1, 0.135, -0.105, -0.235], [0.3, 0.14, -0.1, -0.245], [0.45, 0.125, -0.1, -0.215], [0.5, 0.06, -0.11, -0.15]], 10),
    box(0.17, 0.13, 0.03, 0, 0.2, -0.24, '#c8c8c8'),
    box(0.035, 0.36, 0.014, -0.11, 0.35, 0.115, '#909090'), box(0.035, 0.36, 0.014, 0.11, 0.35, 0.115, '#909090'),
  ]);
  const prop = tinted(new THREE.BoxGeometry(1, 1, 1), '#ffffff');

  const parts = { torso, seat, head, face, hairShort, hairLong, cap, thigh, shin, shoe, upperArm, forearm, hand, skirt, backpack, prop };
  for (const [name, part] of Object.entries(parts)) wear(part, MADE_OF[name as PersonPart] ?? 'cloth');
  return parts;
}

/** What each part is made of; the rest is cloth. */
const MADE_OF: Partial<Record<PersonPart, keyof typeof FABRIC>> = { head: 'face', face: 'eye', hand: 'skin', hairShort: 'hair', hairLong: 'hair', thigh: 'denim', shin: 'denim', shoe: 'leather', prop: 'leather' };

export type PersonPart = keyof ReturnType<typeof buildPersonGeometries>;

export interface PersonLook {
  jacket: THREE.Color;
  sleeves: THREE.Color;
  trousers: THREE.Color;
  shoes: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  accent: THREE.Color;
  /** Coat tails in the jacket colour, a skirt in the trouser colour, or nothing. */
  lower: 'coat' | 'skirt' | 'none';
  longHair: boolean;
  cap: boolean;
  backpack: boolean;
  /** Shoulder and waist breadth, about 1. */
  build: number;
  /** Seen from close by: how the hair is worn, what is worn on top, bare forearms, and the head's own breadth and length. */
  cut: Cut;
  top: Top;
  bare: boolean;
  skull: [breadth: number, length: number];
  /** Jaw breadth, fullness, chin length and nose size, each about 0. */
  face: [number, number, number, number];
}

/** Tilt, size and tint of whatever is in the right hand. */
const CARRIED = {
  phone: { tilt: 0.5, at: [-0.012, -0.345, 0.045], size: [0.072, 0.145, 0.009], tint: '#15171b' },
  cup: { tilt: 1.45, at: [-0.012, -0.345, 0.045], size: [0.07, 0.105, 0.07], tint: '#ffffff' },
  bag: { tilt: 0, at: [0, -0.56, 0.02], size: [0.1, 0.32, 0.27], tint: '#c8b48e' },
  parcel: { tilt: 1.2, at: [-0.2, -0.33, 0.16], size: [0.42, 0.3, 0.3], tint: '#a57a4c' },
  book: { tilt: 1.3, at: [-0.1, -0.345, 0.05], size: [0.22, 0.03, 0.17], tint: '#7a3b32' },
  broom: { tilt: 0.95, at: [-0.05, -0.62, 0.3], size: [0.035, 1.5, 0.035], tint: '#8a6a42' },
} as const;
export const CARRIED_TINT = Object.fromEntries(Object.entries(CARRIED).map(([k, v]) => [k, new THREE.Color(v.tint)])) as Record<CarriedThing, THREE.Color>;
const CARRIED_KEYS = Object.keys(CARRIED);
export type CarriedThing = keyof typeof CARRIED;

export interface PersonPose {
  x: number; y: number; z: number; yaw: number; scale: number;
  /** Gait phase in radians, and stride amplitude in radians (0 stands still). */
  gait: number;
  stride: number;
  /** Over and above what `move` does. */
  lean: number;
  headPitch: number;
  headYaw: number;
  /** 0 standing, 1 seated on something `seat` metres high. */
  sit?: number;
  seat?: number;
  holds?: CarriedThing;
  /** What they are doing, over and above walking or sitting, and the clock it runs by. */
  move?: Move;
  clock?: number;
  /** 0 to 1, theirs for good: decides who folds their arms and who fidgets. */
  own?: number;
  /** Seconds since they were last posed, for easing from one thing into the next. */
  dt?: number;
}

const businessCoats = ['#1e293b', '#334155', '#1e3a5f', '#3f3f46', '#475569', '#27272a', '#2c3e50', '#4a3525', '#1f2937', '#263746', '#5a5148', '#303b52', '#6a5948', '#38433f', '#222b38', '#4a4d58', '#5c4140', '#293d48', '#77736b', '#26302f', '#3d3448', '#51463e', '#182b44', '#665a50'];
const leisureJackets = ['#2f4d86', '#9c2f2c', '#1f5a55', '#a8702f', '#d9dce0', '#57467e', '#8a2a3d', '#3a6d8f', '#3f6b4a', '#b0603a', '#444a80', '#a3a3a3', '#64748b', '#c08457', '#365c4b', '#8b5e83', '#d4a373', '#496a81', '#a64b3c', '#6b705c', '#e9c46a', '#5b6478', '#a3b18a', '#bc6c25', '#606c80', '#8d6e63', '#c0a8a0', '#466b74', '#b56576', '#778da9', '#6c584c', '#588157', '#e07a5f', '#3d405b', '#81b29a'];
const beachColors = ['#f43f5e', '#06b6d4', '#facc15', '#fb923c', '#38bdf8', '#a855f7', '#2dd4bf', '#fda4af', '#fdba74', '#93c5fd', '#bef264', '#c4b5fd', '#f9a8d4', '#67e8f9'];
const trouserColors = ['#1e293b', '#27272a', '#334155', '#243b55', '#3b2f2f', '#475569', '#57534e', '#2f4766', '#6b6258', '#3f4c5c', '#8b8178', '#293241', '#4a4e69', '#5c677d', '#7f6a55', '#36454f'];
const shoeColors = ['#d9d9d6', '#15171c', '#4a2c1a', '#1c1c20', '#26303f', '#6b4a2f', '#3a3f47', '#2a2a2d'];
const hatColors = ['#1e293b', '#78350f', '#d6c3a5', '#dc2626', '#1d4ed8', '#3f3f46', '#b45309', '#0f766e'];
const backpackColors = ['#263746', '#7c3f32', '#315b4c', '#39465c', '#5c4a3a', '#343b46'];
const skinColors = ['#e9c5ab', '#dfb395', '#cf9c7a', '#b07f5e', '#87593f', '#684431', '#4d3226'];
const hairColors = [
  '#1c1411', // espresso
  '#3b2316', // dark chestnut
  '#5c3820', // warm walnut
  '#c69244', // honey blonde
  '#e6d2a8', // platinum blonde
  '#9a3b20', // copper auburn
  '#c24d28', // ginger red
  '#121318', // jet black
  '#a8b0ba', // silver grey
  '#d98a82', // rose gold
  '#1e3a6e', // midnight blue
  '#581c3c', // burgundy plum
  '#a87338', // caramel balayage
  '#bfa36f', // sandy blonde
  '#471f1a', // dark mahogany
  '#6e5a4b', // ash brown
];

/** Clothes, hair and build for one person. */
export function citizenLook(rand: () => number, dressed: 'business' | 'leisure' | 'beach'): PersonLook {
  const pick = (list: string[]) => new THREE.Color(list[Math.floor(rand() * list.length)]);
  const jacket = pick(dressed === 'beach' ? beachColors : dressed === 'business' ? businessCoats : leisureJackets);
  // Hair greys with age; dyed colours are rare.
  const longHair = rand() < 0.46;
  const hair = rand() < 0.14 ? new THREE.Color('#a8a9ab') : pick(rand() < 0.94 ? hairColors.slice(0, 8) : hairColors.slice(8));
  const roll = rand(), style = rand();
  return {
    jacket,
    sleeves: dressed !== 'business' && rand() < 0.25 ? jacket.clone().offsetHSL(0, -0.1, 0.12) : jacket,
    trousers: pick(trouserColors),
    shoes: pick(shoeColors),
    skin: pick(skinColors),
    hair,
    accent: pick(rand() < 0.5 ? hatColors : backpackColors),
    lower: longHair && roll < 0.3 ? 'skirt' : dressed === 'business' && roll < 0.62 ? 'coat' : 'none',
    longHair,
    cap: !longHair && dressed === 'leisure' && rand() < 0.22,
    backpack: dressed !== 'beach' && rand() < 0.17,
    build: (longHair ? 0.9 : 0.98) + rand() * 0.14,
    cut: longHair ? (style < 0.5 ? 'loose' : style < 0.75 ? 'tail' : 'bob') : style < 0.5 ? 'crop' : style < 0.82 ? 'quiff' : 'curls',
    top: longHair ? 'she' : dressed === 'business' ? 'suit' : 'plain',
    bare: dressed === 'beach' || (dressed === 'leisure' && rand() < 0.45),
    skull: [0.95 + rand() * 0.1, 0.96 + rand() * 0.08],
    // Two throws each, so most are ordinary and a few are not.
    face: [rand() + rand() - 1, rand() + rand() - 0.9, rand() + rand() - 1, rand() + rand() - 1],
  };
}

const PAIRED: ReadonlySet<string> = new Set<PersonPart | FinePart>(['thigh', 'shin', 'shoe', 'upperArm', 'forearm', 'hand', 'upper', 'fore', 'bare', 'fineThigh', 'fineShin', 'bareThigh', 'calf', 'fineShoe']);
/** How many people at a time are drawn as they look from arm's length. */
const CLOSE = 8;

const WHITE = new THREE.Color('#ffffff');
const _in = new THREE.Matrix4(), _spin = new THREE.Euler(), _turned = new THREE.Quaternion(), _spot = new THREE.Vector3(), _big = new THREE.Vector3(), _end = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
/** Where something held goes: in the hand of side 1, or along the line between both hands for a broom. */
export function carried(out: THREE.Matrix4, what: CarriedThing, rig: Rig): THREE.Matrix4 {
  const { tilt, at: [ax, ay, az], size: [w, h, d] } = CARRIED[what], hand = rig.parts[JOINT.hand + 1];
  if (what === 'broom') {
    _spot.set(0, -0.33, 0.01).applyMatrix4(hand);
    _end.set(0, -0.33, 0.01).applyMatrix4(rig.parts[JOINT.hand]).sub(_spot).normalize();
    return out.compose(_spot.addScaledVector(_end, 0.12), _turned.setFromUnitVectors(UP, _end), _big.set(w, h, d));
  }
  _in.compose(_spot.set(ax, ay, az), _turned.setFromEuler(_spin.set(tilt, 0, 0)), _big.set(w, h, d));
  return out.multiplyMatrices(hand, _in);
}
interface Batch { mesh: THREE.InstancedMesh; owners: Int32Array; used: number; faces?: THREE.InstancedBufferAttribute }
const HEADS: ReadonlySet<string> = new Set(['head', 'face', 'headHe', 'headShe', 'eyesHe', 'eyesShe', 'crop', 'quiff', 'curls', 'loose', 'tail', 'bob', 'hairShort', 'hairLong', 'fineCap', 'cap']);

/** Draws a crowd of jointed people, one instanced mesh per body part. */
export class PeopleRenderer {
  readonly group = new THREE.Group();
  private readonly batches = {} as Record<PersonPart | FinePart, Batch>;
  /** Coarser copies of the everyday parts, for people down the street. */
  private readonly distant = {} as Record<PersonPart | FinePart, Batch>;
  private readonly material = personMaterial();
  private readonly looks: PersonLook[] = [];
  private readonly body = new THREE.Matrix4();
  private readonly rig = new Rig();
  private readonly now = stance();
  private readonly next = stance();
  /** Where everybody's hands, head and back were last time. */
  private readonly kept: Ease[] = [];
  private readonly joint = new THREE.Matrix4();
  private readonly part = new THREE.Matrix4();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly quaternion = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private fine = false;
  private close = 0;
  private afar = false;
  private readonly origin = new THREE.Vector3();
  private gone = false;

  constructor(count: number) {
    const add = (parts: object, crowd: number, into = this.batches) => {
      for (const [name, geometry] of Object.entries(parts) as Array<[PersonPart | FinePart, THREE.BufferGeometry]>) {
        const slots = Math.max(1, crowd * (PAIRED.has(name) ? 2 : 1));
        let faces: THREE.InstancedBufferAttribute | undefined, shape = geometry;
        if (HEADS.has(name)) {
          // A view of its own on the shared shape, to hang this crowd's faces on.
          shape = new THREE.BufferGeometry().copy(geometry);
          shape.setAttribute('aLook', (faces = new THREE.InstancedBufferAttribute(new Float32Array(slots * 4), 4)));
          geometry.dispose();
        }
        const mesh = new THREE.InstancedMesh(shape, this.material, slots);
        mesh.name = `People-${name}`;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.userData.placesItself = true;
        into[name] = { mesh, owners: new Int32Array(mesh.count).fill(-1), used: 0, faces };
        mesh.setColorAt(0, WHITE);
        mesh.visible = false;
        this.group.add(mesh);
      }
    };
    const mid = buildPersonGeometries();
    add(Object.fromEntries(Object.entries(mid).flatMap(([name, geometry]) => { const low = SMALL.has(name) ? null : simplifyGeometry(geometry, 7, 60); return low ? [[name, low]] : []; })), count, this.distant);
    add(mid, count);
    this.group.visible = count > 0;
    if (count > 0) forge('people').then((parts) => {
      if (this.gone) return;
      add(parts, Math.min(count, CLOSE));
      this.fine = true;
    });
  }

  dress(index: number, look: PersonLook): void {
    this.looks[index] = look;
  }

  /** Starts a frame; only the people posed before `end` are drawn. */
  begin(): void {
    for (const batch of this.all()) batch.used = 0;
    this.origin.setFromMatrixPosition(this.group.matrixWorld);
    this.close = 0;
  }

  private put(name: PersonPart | FinePart, index: number, matrix: THREE.Matrix4, tint: THREE.Color): void {
    const batch = (this.afar && this.distant[name]) || this.batches[name], { mesh, owners } = batch, slot = batch.used++;
    mesh.setMatrixAt(slot, matrix);
    // Slots are handed out in crowd order, so a slot rarely changes hands and colours rarely move.
    if (owners[slot] === index) return;
    owners[slot] = index;
    mesh.setColorAt(slot, tint);
    mesh.instanceColor!.needsUpdate = true;
    if (batch.faces) {
      const [jaw, cheeks, chin, nose] = this.looks[index].face;
      batch.faces.setXYZW(slot, jaw, cheeks, chin, 1 + nose);
      batch.faces.needsUpdate = true;
    }
  }

  /** From `distance` metres away. Faces, hands and carried things cannot be made out from afar; the finest bodies are for those within reach. */
  pose(index: number, pose: PersonPose, distance: number): void {
    if (!inView(pose.x + this.origin.x, pose.y + this.origin.y + 1, pose.z + this.origin.z, 1.6)) return;
    this.afar = distance > 26;
    const near = distance < 45, fine = this.fine && distance < 9 && this.close < CLOSE;
    if (fine) this.close++;
    const look = this.looks[index], { body, part, rig } = this, now = this.now;
    const dt = pose.dt ?? 0.016, sits = pose.sit ?? 0, own = pose.own ?? 0.5, move = pose.move ?? 'stand';
    rest(now);
    stride(now, pose.gait, pose.stride);
    sit(now, (pose.seat ?? 0.46) / pose.scale, sits, own > 0.62 && move !== 'type');
    const still = 1 - Math.min(1, pose.stride * 4);
    if (pose.move) {
      const next = MOVES[move];
      mix(this.next, now, 1);
      next(this.next, pose.clock ?? 0, own);
      // Legs keep walking, or sitting, under whatever the hands are up to.
      if (still < 1 || sits > 0) for (const f of ['hipX', 'hipY', 'hipZ', 'turn', 'tip', 'hop'] as const) this.next[f] += (now[f] - this.next[f]) * Math.max(1 - still, sits);
      if (still < 0.5 || sits > 0.5) { this.next.grounded = now.grounded; for (let i = 0; i < 2; i++) Object.assign(this.next.legs[i], now.legs[i]); }
      mix(now, this.next, 1);
      now.grounded = this.next.grounded;
    }
    now.lean += pose.lean; now.headPitch += pose.headPitch; now.headYaw += pose.headYaw;
    (this.kept[index] ??= new Ease()).settle(now, move, dt);

    this.at.set(pose.x, pose.y, pose.z);
    body.compose(this.at, this.quaternion.setFromEuler(this.euler.set(0, pose.yaw, 0)), this.size.setScalar(pose.scale));
    const slim = look.longHair ? 0.86 : 1;
    rig.solve(now, look.build, slim, look.skull, fine && look.longHair ? 0.89 : 1);
    const show = (name: PersonPart | FinePart, bone: number, tint: THREE.Color) => this.put(name, index, part.multiplyMatrices(body, rig.parts[bone]), tint);

    show(fine ? look.top : 'torso', JOINT.torso, look.jacket);
    if (look.top !== 'suit' || !fine) show(fine ? 'hips' : 'seat', JOINT.torso, look.trousers);
    if (look.lower !== 'none') show(fine ? 'hang' : 'skirt', JOINT.torso, look.lower === 'coat' ? look.jacket : look.trousers);
    if (look.backpack && sits < 0.5) show(fine ? 'pack' : 'backpack', JOINT.torso, look.accent);
    show(fine ? (look.longHair ? 'headShe' : 'headHe') : 'head', JOINT.head, look.skin);
    if (near) show(fine ? (look.longHair ? 'eyesShe' : 'eyesHe') : 'face', JOINT.head, fine ? look.skin : WHITE);
    show(fine ? (look.cap ? 'crop' : look.cut) : look.longHair ? 'hairLong' : 'hairShort', JOINT.head, look.hair);
    if (look.cap) show(fine ? 'fineCap' : 'cap', JOINT.head, look.accent);
    const skirted = look.lower === 'skirt', legs = skirted ? look.skin : look.trousers;
    for (let side = 0; side < 2; side++) {
      show(fine ? (skirted ? 'bareThigh' : 'fineThigh') : 'thigh', JOINT.thigh + side, legs);
      show(fine ? (skirted ? 'calf' : 'fineShin') : 'shin', JOINT.shin + side, legs);
      show(fine ? 'fineShoe' : 'shoe', JOINT.foot + side, look.shoes);
      show(fine ? 'upper' : 'upperArm', JOINT.upper + side, look.sleeves);
      show(fine ? (look.bare ? 'bare' : 'fore') : 'forearm', JOINT.fore + side, look.bare ? look.skin : look.sleeves);
      if (near) show(fine ? (rig.shut[side] ? (side ? 'fistR' : 'fistL') : side ? 'handR' : 'handL') : 'hand', JOINT.hand + side, look.skin);
    }
    const holds = pose.holds ?? (pose.move && (HELD[pose.move] as CarriedThing | undefined));
    if (near && holds) {
      // Numbered by what it is as well as by whom, so a phone does not keep the colour of a cup.
      this.put('prop', index * 8 + CARRIED_KEYS.indexOf(holds), part.multiplyMatrices(body, carried(this.joint, holds, rig)), CARRIED_TINT[holds]);
    }
  }

  private all() { return [...Object.values(this.batches), ...Object.values(this.distant)]; }

  end(): void {
    for (const { mesh, used } of this.all()) {
      mesh.count = used;
      mesh.visible = used > 0;
      if (!used) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, used * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.gone = true;
    for (const { mesh } of Object.values(this.distant)) { mesh.geometry.dispose(); mesh.dispose(); }
    for (const [name, { mesh }] of Object.entries(this.batches)) {
      // The fine parts are shared and stay.
      if (name in MID || HEADS.has(name)) mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}
/** Never drawn far off, or too plain to simplify. */
const SMALL = new Set(['face', 'hand', 'prop']);
const MID: Record<PersonPart, 1> = { torso: 1, seat: 1, head: 1, face: 1, hairShort: 1, hairLong: 1, cap: 1, thigh: 1, shin: 1, shoe: 1, upperArm: 1, forearm: 1, hand: 1, skirt: 1, backpack: 1, prop: 1 };

/** A whole relaxed person in four rigid pieces, each about its own joint, for bodies thrown by physics. */
export function buildRagdollParts() {
  const parts = buildPersonGeometries();
  const paint = (geometry: THREE.BufferGeometry, tint: string) => {
    const color = geometry.attributes.color, c = new THREE.Color(tint);
    for (let i = 0; i < color.count; i++) color.setXYZ(i, color.getX(i) * c.r, color.getY(i) * c.g, color.getZ(i) * c.b);
    return geometry;
  };
  const skin = '#cf9c7a', trousers = '#2e3a4c';
  const lower = (geometry: THREE.BufferGeometry, joint: number, bend: number) => geometry.rotateX(bend).translate(0, -joint, 0);
  const torso = join([parts.torso, paint(parts.seat, trousers)]);
  const head = join([paint(parts.head, skin), parts.face, paint(parts.hairShort, '#2b1d14')]);
  const arm = join([parts.upperArm, lower(parts.forearm, BODY.upperArm, -0.45), lower(paint(parts.hand, skin), BODY.upperArm, -0.45)]);
  const leg = join([paint(parts.thigh, trousers), lower(paint(parts.shin, trousers), BODY.thigh, 0.35), lower(paint(parts.shoe, '#1c1c20'), BODY.thigh, 0.35)]);
  for (const unused of [parts.hairLong, parts.cap, parts.skirt, parts.backpack, parts.prop]) unused.dispose();
  return { torso, head, arm, leg };
}

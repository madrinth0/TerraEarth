import * as THREE from 'three';
import { GroundShadows } from './moverGround';
import { citizenLook, PeopleRenderer, type PersonLook, type PersonPose } from './people';

/** Someone on a pavement. The place along the road is the truth; x, y, z and yaw follow from it. */
export interface Walker {
  kind: 'pedestrian';
  label: string;
  x: number; y: number; z: number; yaw: number;
  scaleX: number; scaleY: number; scaleZ: number;
  colorHex: string; accentHex: string;
  radius: number; mass: number; organic: true;
  instanceIdx: number; hijacked: boolean;
  axis: 'x' | 'z'; corridor: number; along: number; lateral: number;
  /** The stretch of pavement between two crossings. */
  lo: number; hi: number;
  dir: 1 | -1;
  pace: number;
  /** How much of its pace it is doing, so nobody starts or stops dead. */
  going: number;
  gait: number;
  /** Seconds left of what it is doing. */
  until: number;
  doing: 'walk' | 'phone' | 'wait';
  turn: number;
  /** 0 to 1; the later in the evening, the fewer are out. */
  keen: number;
}

const LOOKS = 192;
const SIGHT = 130;

/** The people of the streamed suburbs: the nearest few dozen, drawn like those in the cities. */
export class OutskirtsCrowd {
  static readonly CAPACITY = 44;
  private readonly people = new PeopleRenderer(OutskirtsCrowd.CAPACITY);
  private readonly shadows = new GroundShadows(OutskirtsCrowd.CAPACITY);
  readonly group = new THREE.Group();
  private readonly looks: PersonLook[] = [];
  private readonly shown: Walker[] = [];
  private readonly pose: PersonPose = {
    x: 0, y: 0, z: 0, yaw: 0, scale: 1, gait: 0, stride: 0, lean: 0, headPitch: 0, headYaw: 0, armL: 0, armR: 0, spreadL: 0, spreadR: 0,
  };
  private viewerX = 0;
  private viewerZ = 0;
  private volume = 1;
  private time = 0;

  constructor(private readonly place: (walker: Walker) => void) {
    this.group.add(this.people.group, this.shadows.mesh);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < LOOKS; i++) this.people.dress(i, (this.looks[i] = citizenLook(rand, i % 3 === 0 ? 'business' : 'leisure')));
  }

  create(rand: () => number, at: Pick<Walker, 'axis' | 'corridor' | 'along' | 'lateral' | 'lo' | 'hi'>): Walker {
    const index = Math.floor(rand() * LOOKS), look = this.looks[index], size = 0.93 + rand() * 0.13;
    const walker: Walker = {
      ...at, kind: 'pedestrian', label: 'City Pedestrian', x: 0, y: 0, z: 0, yaw: 0, scaleX: size, scaleY: size, scaleZ: size,
      colorHex: `#${look.jacket.getHexString()}`, accentHex: `#${look.skin.getHexString()}`, radius: 0.9, mass: 0.75, organic: true,
      instanceIdx: index, hijacked: false, dir: rand() < 0.5 ? 1 : -1, pace: 1.05 + rand() * 0.5, going: 1, gait: rand() * 6,
      until: rand() * 40, doing: rand() < 0.75 ? 'walk' : rand() < 0.6 ? 'phone' : 'wait', turn: 0, keen: rand(),
    };
    this.place(walker);
    return walker;
  }

  begin(x: number, z: number, volume: number, dt: number): void {
    this.time += dt;
    this.viewerX = x;
    this.viewerZ = z;
    this.volume = volume;
    this.shown.length = 0;
  }

  walk(walkers: Walker[], dt: number): void {
    for (const w of walkers) {
      if (w.hijacked || w.keen > this.volume + 0.08) continue;
      if (Math.abs(w.x - this.viewerX) > SIGHT || Math.abs(w.z - this.viewerZ) > SIGHT) continue;
      w.until -= dt;
      if (w.until <= 0) {
        const roll = Math.random();
        w.doing = w.doing !== 'walk' || roll < 0.6 ? 'walk' : roll < 0.85 ? 'phone' : 'wait';
        w.until = w.doing === 'walk' ? 20 + Math.random() * 50 : 5 + Math.random() * 14;
      }
      w.going += ((w.doing === 'walk' && w.turn < 0.7 ? 1 : 0) - w.going) * Math.min(1, dt * 3.5);
      const step = w.pace * w.going * dt;
      w.along += step * w.dir;
      w.gait += step * 4.1;
      if ((w.dir > 0 && w.along > w.hi) || (w.dir < 0 && w.along < w.lo)) {
        w.dir = w.dir > 0 ? -1 : 1;
        w.turn = Math.PI;
      }
      w.turn = Math.max(0, w.turn - dt * 2.6);
      this.place(w);
      // Someone standing still looks out at the road, not along it.
      w.yaw += w.turn + (1 - w.going) * 0.9 * Math.sign(w.lateral) * w.dir * (w.axis === 'z' ? -1 : 1);
      this.shown.push(w);
    }
  }

  end(): void {
    const { shown, shadows, pose, viewerX, viewerZ } = this;
    if (shown.length > OutskirtsCrowd.CAPACITY) {
      const far = (w: Walker) => (w.x - viewerX) ** 2 + (w.z - viewerZ) ** 2;
      shown.sort((a, b) => far(a) - far(b)).length = OutskirtsCrowd.CAPACITY;
    }
    this.people.begin();
    shadows.begin();
    for (const w of shown) {
      const swing = Math.sin(w.gait) * w.going, still = 1 - w.going, breath = Math.sin(this.time * 1.7 + w.keen * 20);
      pose.x = w.x; pose.y = w.y; pose.z = w.z; pose.yaw = w.yaw; pose.scale = w.scaleY;
      pose.gait = w.gait;
      pose.stride = 0.42 * w.going * (w.pace / 1.3);
      pose.lean = 0.03 * w.going + breath * 0.008 * still;
      const phone = w.doing === 'phone' ? still : 0;
      pose.headPitch = 0.42 * phone + breath * 0.02;
      pose.headYaw = Math.sin(this.time * 0.6 + w.keen * 30) * 0.45 * (still - phone);
      pose.armL = swing * 0.5;
      pose.armR = -swing * 0.5 * (1 - phone) - 1.15 * phone;
      pose.spreadL = 0.07; pose.spreadR = 0.07;
      pose.holds = phone > 0.4 ? 'phone' : undefined;
      this.people.pose(w.instanceIdx, pose, Math.abs(w.x - viewerX) + Math.abs(w.z - viewerZ) < 55);
      shadows.add(w.x, w.y - 0.02, w.z, w.yaw, 0.24, 0.2, 1.7);
    }
    this.people.end();
    shadows.end();
  }

  dispose(): void {
    this.people.dispose();
    this.shadows.dispose();
  }
}

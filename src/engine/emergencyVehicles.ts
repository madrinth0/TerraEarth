import * as THREE from 'three';
import { buildCarBody, buildCarCabin, buildLorryBody, buildWheel } from './carBody';
import type { EmergencyUnit } from './emergency';
import { dye, join, mirrored } from './skin';

/** Patrol cars and fire engines: liveried bodies, turning wheels and light bars, four draws in all. */
const CAR = { width: 1.92, height: 0.8, length: 4.95, wheel: 0.36, track: 0.84, axle: 1.53 };
const ENGINE = { width: 2.5, height: 2.75, length: 8.4, wheel: 0.52, track: 1.1, axle: 2.6 };
const WHEELS = 4;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation) =>
  dye(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

const GLYPHS: Record<string, string> = {
  P: '11110100011000111110100001000010000', O: '01110100011000110001100011000101110', L: '10000100001000010000100001000011111', I: '01110001000010000100001000010001110',
  C: '01110100011000010000100001000101110', E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000', R: '11110100011000111110101001001010001',
};

/** Painted lettering on the right-hand side, reading front to back or back to front as that side needs. */
function lettering(text: string, size: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry[] {
  const cell = size / 7, parts: THREE.BufferGeometry[] = [], start = z + (text.length * 6 - 1) * cell * 0.5;
  [...text].forEach((letter, n) => [...GLYPHS[letter]].forEach((on, i) => {
    if (on !== '1') return;
    const across = n * 6 + (i % 5), down = Math.floor(i / 5);
    parts.push(dye(new THREE.PlaneGeometry(cell, cell).rotateY(Math.PI / 2).translate(x, y - (down - 3) * cell, start - across * cell), color));
  }));
  return parts;
}
/** The same words on the left-hand side: moved over and turned round, not mirrored. */
const bothSides = (parts: THREE.BufferGeometry[], middle: number) => {
  const right = join(parts), left = right.clone().translate(0, 0, -middle).rotateY(Math.PI).translate(0, 0, middle);
  return [right, left];
};

/** Turns the shade a car part was built with into its own paint: bright faces take the livery. */
export function paint(part: THREE.BufferGeometry, livery: (x: number, y: number, z: number) => string): THREE.BufferGeometry {
  part.deleteAttribute('uv');
  const { position, color } = part.attributes, tint = new THREE.Color();
  for (let i = 0; i < position.count; i += 3) {
    if (Math.abs(color.getX(i) - 1) > 0.02) continue;
    const mid = (axis: 'getX' | 'getY' | 'getZ') => (position[axis](i) + position[axis](i + 1) + position[axis](i + 2)) / 3;
    tint.set(livery(mid('getX'), mid('getY'), mid('getZ')));
    for (let k = 0; k < 3; k++) color.setXYZ(i + k, tint.r, tint.g, tint.b);
  }
  return part;
}

function buildPatrolCar(country: string): THREE.BufferGeometry {
  const { width, height, length } = CAR, american = country === 'United States', british = country === 'United Kingdom', japanese = country === 'Japan';
  const doors = (z: number) => Math.abs(z) < 1.06;
  const livery = american
    ? (x: number, y: number, z: number) => ((doors(z) && Math.abs(x) > 0.6) || y > 1.02 ? '#e9ebec' : '#0b0c0f')
    : japanese ? (_x: number, y: number) => (y < 0.66 ? '#0b0c0f' : '#eef0f0') : () => '#eceeee';
  const cabin = buildCarCabin().scale(width * 0.92, 0.62, length * 0.56).translate(0, 0.3 + height * 0.9, -length * 0.055);
  const parts = [paint(buildCarBody().scale(width, height, length).translate(0, 0.3, 0), livery), paint(cabin, livery)];
  const side = width * 0.488, signs: THREE.BufferGeometry[] = [];
  if (british) {
    for (let i = 0; i < 10; i++) for (let row = 0; row < 2; row++) signs.push(box(0.012, 0.15, 0.4, side, 0.72 + row * 0.15, -1.8 + i * 0.4, (i + row) % 2 ? '#123a8c' : '#d9e021'));
  } else if (!american && !japanese) signs.push(box(0.012, 0.09, 4.1, side, 0.68, 0, '#14458f'), box(0.012, 0.03, 4.1, side, 0.6, 0, '#c22a2a'));
  signs.push(...lettering('POLICE', british ? 0.13 : 0.2, side + 0.012, british ? 0.94 : 0.86, 0, american ? '#0b0c0f' : '#14458f'));
  parts.push(...bothSides(signs, 0));
  // Push bar, light-bar base, aerials.
  parts.push(box(0.9, 0.05, 0.05, 0, 0.72, 2.56, '#14161a'), box(0.9, 0.05, 0.05, 0, 0.5, 2.56, '#14161a'));
  for (const s of [-1, 1]) parts.push(box(0.05, 0.36, 0.07, s * 0.36, 0.6, 2.53, '#14161a'));
  parts.push(box(1.2, 0.05, 0.3, 0, 1.63, -0.42, '#1a1c20'), box(0.02, 0.6, 0.02, 0.4, 1.4, -2.1, '#14161a'));
  parts.push(...[-1, 1].flatMap((s) => [box(0.34, 0.1, 0.04, s * 0.66, 0.78, 2.4, '#dfe7ee'), box(0.36, 0.1, 0.04, s * 0.64, 0.83, -2.44, '#7d1010')]));
  return join(parts);
}

function buildFireEngine(): THREE.BufferGeometry {
  const { width, height, length } = ENGINE, half = width / 2, RED = '#a3130f', parts: THREE.BufferGeometry[] = [];
  // The lorry's cab, with a crew body in place of the box.
  const lorry = paint(buildLorryBody().scale(width, height, length).translate(0, 0.55, 0), () => RED), { position, color } = lorry.attributes;
  for (let i = 0; i < position.count; i++) if (Math.abs(color.getX(i) - 0.92) < 0.01) color.setXYZ(i, 0.36, 0.012, 0.008);
  parts.push(lorry);
  const right: THREE.BufferGeometry[] = [];
  // Roller shutters with their slats, treadplate step, reflective bands.
  for (let i = 0; i < 3; i++) {
    const z = 1.1 - i * 1.95;
    right.push(box(0.03, 1.35, 1.7, half + 0.01, 1.95, z, '#8d9398'));
    for (let k = 0; k < 9; k++) right.push(box(0.012, 0.03, 1.66, half + 0.03, 1.37 + k * 0.145, z, '#5d6368'));
    right.push(box(0.03, 0.05, 0.3, half + 0.045, 1.36, z, '#1a1c20'));
  }
  right.push(box(0.2, 0.05, 5.6, half + 0.06, 0.72, -1.1, '#8d9398'), box(0.016, 0.12, 8.1, half + 0.014, 1.08, 0, '#e8d93a'), box(0.016, 0.05, 8.1, half + 0.014, 1.2, 0, '#e9ebec'));
  right.push(box(0.04, 0.55, 0.3, half + 0.2, 1.9, 3.85, '#14161a'));
  parts.push(...bothSides(lettering('FIRE', 0.42, half + 0.03, 2.95, -1.1, '#f0e6c8'), -1.1), ...right.map(mirrored), ...right);
  // Ladder on its gantry, with a turntable drum behind the cab.
  for (const s of [-1, 1]) parts.push(box(0.07, 0.14, 7.2, s * 0.34, 3.62, -0.4, '#b9bec2'));
  for (let i = 0; i < 22; i++) parts.push(box(0.66, 0.04, 0.05, 0, 3.62, -3.85 + i * 0.33, '#b9bec2'));
  for (const z of [-3.2, 0.6]) parts.push(box(1.1, 0.24, 0.16, 0, 3.44, z, '#3b3f44'));
  parts.push(dye(new THREE.CylinderGeometry(0.42, 0.5, 0.3, 14).translate(0, 3.45, -3.2), '#8d9398'));
  parts.push(box(2.3, 0.16, 0.2, 0, 0.72, 4.26, '#8d9398'), box(1.7, 0.05, 0.36, 0, 2.72, 3.5, '#1a1c20'));
  for (const s of [-1, 1]) parts.push(box(0.36, 0.2, 0.05, s * 0.85, 1.0, 4.23, '#dfe7ee'), box(0.2, 0.4, 0.05, s * 1.05, 1.1, -4.24, '#7d1010'));
  return join(parts);
}

export class EmergencyFleet {
  public readonly group = new THREE.Group();
  private readonly cars: THREE.InstancedMesh;
  private readonly engines: THREE.InstancedMesh;
  private readonly wheels: THREE.InstancedMesh;
  private readonly lamps: THREE.InstancedMesh;
  private readonly at = new THREE.Object3D();
  private readonly part = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private country = '';
  private drawn = false;

  constructor(private readonly units: EmergencyUnit[]) {
    const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2 });
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.cars = make(buildPatrolCar(''), body, units.length);
    this.engines = make(buildFireEngine(), body, units.length);
    this.wheels = make(buildWheel(16), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), units.length * WHEELS);
    this.lamps = make(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), units.length * 2);
    this.cars.castShadow = this.engines.castShadow = true;
    for (let i = 0; i < units.length * 2; i++) this.lamps.setColorAt(i, this.tint);
    this.group.visible = false;
  }

  public setCountry(country: string): void {
    if (country === this.country) return;
    this.country = country;
    this.cars.geometry.dispose();
    this.cars.geometry = buildPatrolCar(country);
  }

  public draw(elapsed: number): number {
    let cars = 0, engines = 0, count = 0;
    const { at, part } = this;
    this.units.forEach((u) => {
      if (!u.active || u.hijacked) return;
      const truck = u.kind === 'firetruck', size = truck ? ENGINE : CAR;
      at.position.set(u.x, u.y, u.z);
      // The body leans out of bends and dips under braking; the wheels stay flat on the road.
      at.rotation.set(-u.pull * 0.006, u.yaw, u.steer * u.speed * (truck ? 0.006 : 0.004), 'YXZ');
      at.updateMatrix();
      (truck ? this.engines : this.cars).setMatrixAt(truck ? engines++ : cars++, at.matrix);
      // Two quick flashes one side, two the other.
      const beat = (elapsed * 2.2 + count * 0.37) % 1;
      for (const s of [-1, 1]) {
        const phase = (beat + (s > 0 ? 0.5 : 0)) % 1, lit = phase < 0.1 || (phase > 0.17 && phase < 0.27);
        part.position.set(s * (truck ? 0.55 : 0.33), truck ? 2.82 : 1.7, truck ? 3.5 : -0.42);
        part.rotation.set(0, 0, 0);
        part.scale.set(truck ? 0.7 : 0.5, 0.12, 0.26);
        part.updateMatrix();
        const lamp = count * 2 + (s > 0 ? 1 : 0);
        this.lamps.setMatrixAt(lamp, part.matrix.premultiply(at.matrix));
        const red = truck || (s < 0 && ['United States', 'Japan', 'Brazil'].includes(this.country));
        this.lamps.setColorAt(lamp, this.tint.set(red ? '#ff1c10' : '#1e55ff').multiplyScalar(lit ? 4 : 0.16));
      }
      at.rotation.set(0, u.yaw, 0);
      at.updateMatrix();
      for (let w = 0; w < WHEELS; w++) {
        part.position.set((w % 2 ? 1 : -1) * size.track, size.wheel, (w < 2 ? 1 : -1) * size.axle);
        part.rotation.set(u.rolled / size.wheel, w < 2 ? u.steer : 0, 0, 'YXZ');
        part.scale.setScalar(size.wheel / 0.36);
        part.updateMatrix();
        this.wheels.setMatrixAt(count * WHEELS + w, part.matrix.premultiply(at.matrix));
      }
      count++;
    });
    this.group.visible = count > 0;
    if (count || this.drawn) {
      this.cars.count = cars;
      this.engines.count = engines;
      this.wheels.count = count * WHEELS;
      this.lamps.count = count * 2;
      for (const mesh of [this.cars, this.engines, this.wheels, this.lamps]) mesh.instanceMatrix.needsUpdate = true;
      this.lamps.instanceColor!.needsUpdate = true;
    }
    this.drawn = count > 0;
    return count;
  }

  public dispose(): void {
    for (const mesh of [this.cars, this.engines, this.wheels, this.lamps]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}

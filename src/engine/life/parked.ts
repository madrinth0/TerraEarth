import * as THREE from 'three';
import { buildCarBody, buildCarCabin, buildWheel, cabinStyle } from '../carBody';
import { paint } from '../emergencyVehicles';
import { join } from '../skin';
import type { OwnedCar, Spot } from './ledger';

/** The player's cars at home: one mesh, however many there are, built again only when they change. */
export class ParkedCars {
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2 }));
  constructor() { this.mesh.visible = false; this.mesh.castShadow = true; this.mesh.name = 'OwnedCars'; }
  show(cars: ReadonlyArray<{ car: OwnedCar; at: Spot }>): void {
    this.mesh.visible = cars.length > 0;
    if (!cars.length) return;
    // Near the origin of the mesh, so that far cities do not cost precision.
    const [{ at: { x: ox, y: oy, z: oz } }] = cars, parts: THREE.BufferGeometry[] = [];
    for (const { car, at } of cars) {
      const [width, height, length] = car.kind === 'suv' ? [2.0, 1.1, 4.7] : [1.9, 0.86, 4.5], style = cabinStyle(car.kind, car.name.length), livery = () => car.color, turn = new THREE.Matrix4().makeRotationY(at.yaw).setPosition(at.x - ox, at.y - oy, at.z - oz);
      const own = [
        paint(buildCarBody().scale(width, height, length).translate(0, 0.3, 0), livery),
        paint(buildCarCabin().scale(width * 0.9, height * style.height, length * style.length).translate(0, 0.3 + height * 0.8, length * style.shift), livery),
      ];
      for (const s of [-1, 1]) for (const z of [-0.31, 0.31]) { const wheel = buildWheel(12); wheel.deleteAttribute('uv'); own.push(wheel.translate(s * width * 0.43, 0.36, z * length)); }
      parts.push(...own.map((g) => g.applyMatrix4(turn)));
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = join(parts);
    this.mesh.position.set(ox, oy, oz);
  }
  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

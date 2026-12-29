import * as THREE from 'three';

/** Clamp combined keyboard/gamepad input so diagonals never get a free speed boost. */
export function clampMovementVector(vector: THREE.Vector3, maxSpeed: number): THREE.Vector3 {
  const limit = Math.max(0, Number.isFinite(maxSpeed) ? maxSpeed : 0);
  const lengthSq = vector.lengthSq();
  if (lengthSq > limit * limit && lengthSq > 1e-8) vector.multiplyScalar(limit / Math.sqrt(lengthSq));
  return vector;
}

/**
 * Flying speed in metres per second. It follows the room around the player: a stroll beside a wall, half
 * the remaining gap each second in the open, so a street and the way to Neptune are both easy to steer.
 */
export function cruiseSpeed(inSpace: boolean, room: number, multiplier: number): number {
  if (inSpace) return Math.min(Math.max(40, room * 0.5) * multiplier, Math.max(200, room * 3));
  return Math.min((22 + Math.max(0, room) * 0.5) * multiplier, 4000);
}

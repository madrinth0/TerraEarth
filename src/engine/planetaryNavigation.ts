import * as THREE from 'three';
import type { CosmicRealm } from '../types';

/**
 * Scale, rather than altitude, selects the visible cosmic hierarchy.
 * Avatar scale remains independent: this value is the user's chosen navigation scale.
 */
export interface CosmicScaleState {
  realm: CosmicRealm;
  layer: number;
  showSolarSystem: boolean;
  showGalaxies: boolean;
  showUniverses: boolean;
  showHypercosmos: boolean;
}

export function resolveCosmicScale(playerScale: number): CosmicScaleState {
  const scale = Math.max(0.15, Number.isFinite(playerScale) ? playerScale : 1);
  if (scale >= 24) return { realm: 'hypercosmos', layer: 4, showSolarSystem: true, showGalaxies: true, showUniverses: true, showHypercosmos: true };
  if (scale >= 12) return { realm: 'multiverse', layer: 3, showSolarSystem: true, showGalaxies: true, showUniverses: true, showHypercosmos: false };
  if (scale >= 4) return { realm: 'galaxies', layer: 2, showSolarSystem: true, showGalaxies: true, showUniverses: false, showHypercosmos: false };
  return { realm: 'planets', layer: 1, showSolarSystem: true, showGalaxies: false, showUniverses: false, showHypercosmos: false };
}

/** Clamp combined keyboard/gamepad input so diagonals never get a free speed boost. */
export function clampMovementVector(vector: THREE.Vector3, maxSpeed: number): THREE.Vector3 {
  const limit = Math.max(0, Number.isFinite(maxSpeed) ? maxSpeed : 0);
  const lengthSq = vector.lengthSq();
  if (lengthSq > limit * limit && lengthSq > 1e-8) vector.multiplyScalar(limit / Math.sqrt(lengthSq));
  return vector;
}

/** A stable speed curve independent of altitude: altitude must not secretly accelerate the player. */
export function getSpaceTravelSpeed(speedMultiplier: number, wheelBoost: number, boost: number): number {
  const multiplier = THREE.MathUtils.clamp(Number.isFinite(speedMultiplier) ? speedMultiplier : 1, 0.15, 25);
  const wheel = THREE.MathUtils.clamp(Number.isFinite(wheelBoost) ? wheelBoost : 1, 0.25, 4);
  return 220 * multiplier * wheel * Math.max(1, boost);
}

import * as THREE from 'three';
import { STONE_COLOR, type StoneKind } from './story/types';

/**
 * The people and things of the story. Everything stands on y = 0 facing -z, in metres, and may be
 * animated through the `update` it returns. `dispose` frees what the model made.
 */
export interface StoryModel { group: THREE.Group; update(elapsed: number, dt: number): void; dispose(): void }

function standIn(geometry: THREE.BufferGeometry, color: string, glow = 0): StoryModel {
  const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.4 });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material));
  return { group, update() {}, dispose() { geometry.dispose(); material.dispose(); } };
}

/** About 0.1 m across, centred on the origin. */
export const buildStone = (kind: StoneKind): StoryModel => standIn(new THREE.OctahedronGeometry(0.05), STONE_COLOR[kind], 3);

/** A left-hand gauntlet around the origin, fingers toward -z, knuckles up. `setStones` fills its sockets; `clench` runs from 0 (open) to 1 (fist). */
export interface Gauntlet extends StoryModel { setStones(held: ReadonlySet<StoneKind>): void; clench(amount: number): void }
export const buildGauntlet = (): Gauntlet => ({ ...standIn(new THREE.BoxGeometry(0.12, 0.08, 0.26), '#c9962e'), setStones() {}, clench() {} });

/** An armoured figure 2 m tall. `pose` blends over a few tenths of a second. */
export type FigurePose = 'stand' | 'walk' | 'fly' | 'cast' | 'hurt' | 'down';
export interface Figure extends StoryModel { pose(next: FigurePose): void }
const figure = (color: string): Figure => ({ ...standIn(new THREE.CapsuleGeometry(0.35, 1.3).translate(0, 1, 0), color), pose() {} });
export const buildDoom = (): Figure => figure('#3f5a45');
export const buildDoombot = (): Figure => figure('#7c8790');

/** An upright ring of torn space, `radius` metres, standing on the ground. `open` runs from 0 to 1. */
export interface Portal extends StoryModel { open(amount: number): void }
export const buildPortal = (color: string, radius: number): Portal => {
  const model = standIn(new THREE.TorusGeometry(radius, 0.12, 8, 48).translate(0, radius, 0), color, 2);
  return { ...model, open(amount) { model.group.scale.setScalar(Math.max(0.001, amount)); } };
};

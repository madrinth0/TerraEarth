import * as THREE from 'three';
import { createAlien } from '../alienModels';
import { buildPuppet, buildRegent, type FigurePose } from '../storyModels';
import type { Person } from './types';

export type Act = FigurePose | 'talk';
/** Anyone the story puts on stage. Yaw 0 looks along -z, whoever it is. */
export interface Body { group: THREE.Group; act(elapsed: number, dt: number, act: Act): void; dispose(): void }

export function buildBody(figure: Exclude<Person['figure'], 'voice'>, seed = 1): Body {
  if (figure === 'regent' || figure === 'puppet') {
    const model = figure === 'regent' ? buildRegent() : buildPuppet();
    let now: Act | null = null;
    return {
      group: model.group,
      act(elapsed, dt, act) { if (act !== now) { now = act; model.pose(act === 'talk' ? 'stand' : act); } model.update(elapsed, dt); },
      dispose: () => { model.group.removeFromParent(); model.dispose(); },
    };
  }
  const alien = createAlien(figure, seed), group = new THREE.Group();
  // These were built facing the other way.
  alien.group.rotation.y = Math.PI;
  group.add(alien.group);
  let fallen = 0;
  return {
    group,
    act(elapsed, dt, act) {
      fallen += ((act === 'down' ? 1 : 0) - fallen) * Math.min(1, dt * 5);
      alien.group.rotation.x = -fallen * 1.5;
      alien.update(elapsed, dt, act === 'talk' ? 'talk' : act === 'walk' || act === 'fly' ? 'walk' : act === 'stand' || act === 'down' ? 'idle' : 'alarm');
    },
    dispose: () => { group.removeFromParent(); alien.dispose(); },
  };
}

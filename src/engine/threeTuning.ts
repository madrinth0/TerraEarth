import * as THREE from 'three';

/**
 * Two habits of three.js that cost a headset dearly, changed for the whole game.
 *
 * Glass, smoke and beams seen from both sides are drawn in one pass. By default they are drawn twice, and
 * switching between the two sides makes three look up the shader anew, twice an object every frame.
 */
Object.defineProperty(THREE.Material.prototype, 'forceSinglePass', { get: () => true, set: () => undefined, configurable: true });

/** Where an object was when its matrix was last worked out: position, quaternion, scale. */
type Placed = THREE.Object3D & { tfPlace?: Float64Array; tfParent?: THREE.Object3D | null };

function moved(o: Placed): boolean {
  const { position: p, quaternion: q, scale: s } = o, was = o.tfPlace, at = o.matrix.elements;
  if (was && o.tfParent === o.parent && was[0] === p.x && was[1] === p.y && was[2] === p.z && was[3] === q.x && was[4] === q.y && was[5] === q.z && was[6] === q.w
    && was[7] === s.x && was[8] === s.y && was[9] === s.z && at[12] === p.x && at[13] === p.y && at[14] === p.z) return false;
  const now = was ?? (o.tfPlace = new Float64Array(10));
  now[0] = p.x; now[1] = p.y; now[2] = p.z;
  now[3] = q.x; now[4] = q.y; now[5] = q.z; now[6] = q.w;
  now[7] = s.x; now[8] = s.y; now[9] = s.z;
  o.tfParent = o.parent;
  return true;
}

/** As in three.js, except that whatever stands still keeps its matrices. Nearly everything does. */
THREE.Object3D.prototype.updateMatrixWorld = function (this: Placed, force?: boolean): void {
  if (this.matrixAutoUpdate && moved(this)) this.updateMatrix();
  if (this.matrixWorldNeedsUpdate || force) {
    if (this.matrixWorldAutoUpdate) {
      if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      else this.matrixWorld.copy(this.matrix);
    }
    this.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const { children } = this;
  for (let i = 0; i < children.length; i++) children[i].updateMatrixWorld(force);
};

// Taken out and put back later, its parent may have gone elsewhere in between.
const { remove } = THREE.Object3D.prototype;
THREE.Object3D.prototype.remove = function <T extends THREE.Object3D>(this: T, ...objects: THREE.Object3D[]): T {
  for (const object of objects) if (object) (object as Placed).tfPlace = undefined;
  return remove.apply(this, objects) as T;
};

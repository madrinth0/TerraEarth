// Checks what makes a building stand or fall: node scripts/check-collapse.mjs
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
// The only browser feature needed is a canvas nobody looks at.
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => new Proxy({}, { get: (_, k) => (/ImageData/.test(String(k)) ? (x, y, w, h) => ({ data: new Uint8ClampedArray((w ?? x) * (h ?? y) * 4) }) : () => ({ addColorStop() {} })) }) }) };
const { BuildingDestructionSystem } = await vite.ssrLoadModule('/src/engine/buildingDestruction.ts');
const ok = (name, pass, value) => { console.log(pass ? 'ok  ' : 'FAIL', name, value); if (!pass) process.exitCode = 1; };
const viewer = new THREE.Vector3(0, 2, 60);

/** A 24 x 24 m tower, hit once, then left to itself for `seconds`. */
function strike(height, hit, seconds = 25) {
  const texture = new THREE.Texture();
  const system = new BuildingDestructionSystem(new Proxy({}, { get: () => texture }));
  const tower = new THREE.Mesh(new THREE.BoxGeometry(24, height, 24).translate(0, height / 2, 0), new THREE.MeshStandardMaterial());
  tower.name = 'Tower';
  const scene = new THREE.Group().add(tower);
  scene.updateMatrixWorld(true);
  system.setDestructibleRoots([scene]);
  const result = system.carveAtImpact(...hit);
  const kinds = { crack: 0, storey: 0, rest: 0 };
  let landed = 0, fastest = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    system.syncIfDirty();
    for (const event of system.update(1 / 60, viewer)) {
      kinds[event.kind]++;
      fastest = Math.max(fastest, event.speed);
      if (event.kind === 'rest') landed = t;
    }
  }
  const vb = system.buildings[0];
  return { result, vb, kinds, landed, fastest, left: vb ? vb.aliveCells / vb.totalCells : 1 };
}

const nick = strike(90, [12, 45, 0, 5]);
ok('a hole in the side leaves the tower up', nick.result.hit && nick.left > 0.9 && nick.kinds.rest === 0, `${(nick.left * 100).toFixed(0)}% standing`);
const cut = strike(90, [13, 4, 0, 26]);
ok('with its foot gone it comes down', cut.kinds.rest > 0 && cut.left < 0.25, `${(cut.left * 100).toFixed(0)}% standing`);
ok('storey by storey', cut.kinds.storey >= 4, `${cut.kinds.storey} storeys heard`);
ok('no faster than free fall', cut.landed > Math.sqrt((2 * 60) / 9.81) && cut.fastest < Math.sqrt(2 * 9.81 * 90), `${cut.landed.toFixed(1)} s, ${cut.fastest.toFixed(0)} m/s`);
ok('leaves a heap', cut.vb.heap > 0.4, cut.vb.heap.toFixed(2));
const top = strike(90, [11, 88, 0, 12]);
ok('losing its top does not bring it down', top.left > 0.75, `${(top.left * 100).toFixed(0)}% standing`);
await vite.close();

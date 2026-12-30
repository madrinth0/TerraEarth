/** Drives every vehicle and drops every item on a flat field, without drawing. Run: npx -y tsx scripts/check-rides.mts */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Item, ITEM_KINDS, type ItemWorld } from '../src/engine/items';
import { Vehicle, VEHICLE_KINDS, type Controls, type VehicleWorld } from '../src/engine/vehicles';

const quiet = () => {};
let sea = false, walled = false, wrecks = 0;
const field = { ground: () => (sea ? -9 : 0), water: () => (sea ? 0 : null), wall: (_x: number, _y: number, z: number, r: number) => (walled && z > 400 - r && z < 405 ? { x: 0, z: -1, depth: z - 400 + r } : null), gravity: () => 9.8, strike: () => false };
const road = { ...field, scene: new THREE.Group(), smash: quiet, wreck: () => { wrecks++; }, scrape: quiet, smoke: quiet, spray: quiet, shake: quiet, inSpace: () => false, cruise: (boost: boolean) => (boost ? 300 : 60) } as VehicleWorld;
const idle: Controls = { steer: 0, gas: 0, lift: 0, pitch: 0, roll: 0, boost: false, brake: false };
const go = (v: Vehicle, seconds: number, c: Partial<Controls>) => { for (let i = 0; i < seconds * 72; i++) v.step(1 / 72, { ...idle, ...c }, road); };

for (const kind of VEHICLE_KINDS) {
  sea = kind === 'boat';
  const v = new Vehicle(kind, '#fff'), way = v.make.way;
  if (sea) v.at.y = -0.4;
  if (way === 'plane') { go(v, 9, { gas: 1 }); assert(v.grounded, 'plane stays down until pulled up'); go(v, 3, { gas: 1, lift: 0.5 }); go(v, 3, { gas: 1 }); }
  else go(v, 6, { gas: 1, lift: way === 'heli' || way === 'ship' ? 0.5 : 0 });
  const turned = v.yaw;
  if (way === 'wheels' || way === 'boat') { assert(v.at.z > 15 && Math.abs(v.at.x) < 0.5, `${kind} goes straight on: ${v.at.toArray()}`); assert(Math.abs(v.at.y) < 0.8, `${kind} stays on the surface: ${v.at.y}`); }
  else assert(v.at.y > 8, `${kind} leaves the ground: ${v.at.y}`);
  go(v, 1.2, { gas: 1, steer: 1 });
  // Facing +Z, right is -X.
  assert(v.yaw < turned - 0.1, `${kind} turns right: ${v.yaw - turned}`);
  if (way === 'wheels') { go(v, 9, { brake: true }); assert(v.speed < 0.5, `${kind} stops: ${v.speed}`); }
  assert(v.at.toArray().every(Number.isFinite));
  console.log(kind.padEnd(11), v.at.toArray().map((n) => n.toFixed(1)).join(' '), `${(v.speed * 3.6).toFixed(0)} km/h`);
}
sea = false; walled = true;
const crash = new Vehicle('car', '#fff'); crash.velocity.z = 55; crash.at.z = 380; go(crash, 1, { gas: 1 });
assert(crash.at.z < 400 && crash.health < 0.6, `a wall stops a car and breaks it: ${crash.at.z} ${crash.health}`);

const harbour = { ...road, ground: (_x: number, z: number) => (z > 60 ? 3 : -9), water: (_x: number, z: number) => (z > 60 ? null : 0) } as VehicleWorld;
const boat = new Vehicle('boat', '#fff'); boat.at.y = -0.4;
for (let i = 0; i < 72 * 15; i++) boat.step(1 / 72, { ...idle, gas: 1 }, harbour);
assert(boat.at.z < 60 && boat.at.y < 0.5, `a boat stays in the water: ${boat.at.toArray()}`);

const loose = { ...field, scene: new THREE.Group(), sound: quiet, spray: quiet, trail: quiet, burst: () => { wrecks++; }, shards: quiet, music: quiet, shine: quiet, photo: quiet, buzz: quiet } as ItemWorld;
for (const kind of ITEM_KINDS) {
  const item = new Item(kind), half = item.make.half;
  item.at.y = 1.5; item.velocity.set(2, 1, 3); item.spin.set(3, -2, 5);
  let t = 0;
  while (!item.resting && !item.gone && t < 40) { item.step(1 / 216, loose); t += 1 / 216; }
  assert(item.gone || item.resting, `${kind} comes to rest: ${item.velocity.length()} ${item.spin.length()}`);
  if (!item.gone) assert(item.at.y > Math.min(...half) * 0.5 && item.at.y < Math.max(...half) * 1.15, `${kind} lies on the floor: ${item.at.y}`);
  console.log(kind.padEnd(13), item.gone ? 'broke' : `rest after ${t.toFixed(1)} s at ${item.at.toArray().map((n) => n.toFixed(2)).join(' ')}`);
}
const rocket = new Item('rocket'); rocket.turn.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); rocket.fuse = 3.2; rocket.at.y = 1; let top = 0;
const before = wrecks; for (let i = 0; i < 216 * 4 && !rocket.gone; i++) { rocket.step(1 / 216, loose); top = Math.max(top, rocket.at.y); }
assert(wrecks === before + 1 && top > 30, `the firework flies and bursts: ${top}`);
console.log(`rocket burst at ${top.toFixed(0)} m\nall good`);

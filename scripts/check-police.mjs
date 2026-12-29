// Checks the emergency crews on a plain street grid: node scripts/check-police.mjs
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { EmergencyService } = await vite.ssrLoadModule('/src/engine/emergency.ts');
const ok = (name, pass, value = '') => { console.log(pass ? 'ok  ' : 'FAIL', name, value); if (!pass) process.exitCode = 1; };
const lines = [-600, -480, -360, -240, -120, 0, 120, 240, 360, 480, 600];
const grid = [...lines.map((center) => ({ axis: 'x', center, min: -600, max: 600 })), ...lines.map((center) => ({ axis: 'z', center, min: -600, max: 600 }))];
const run = (service, seconds, each = () => {}) => { for (let i = 0; i < seconds * 60; i++) { service.update(1 / 60, 0, 0, () => false); each(i / 60); } };

const wild = new EmergencyService();
wild.report(0, 0, 1, true);
run(wild, 60);
ok('no streets, no police', wild.units.every((u) => !u.active));

const s = new EmergencyService();
s.setCity(grid, 0, 0, (axis, dir) => (axis === 'z' ? -dir : dir));
s.report(30, 20, 0.6, true);
run(s, 5);
ok('nobody before the call', s.units.every((u) => !u.active));
let off = 0, jump = 0, near = Infinity, fastTurn = 0, clash = Infinity;
const last = s.units.map(() => null);
run(s, 38, () => s.units.forEach((u, i) => {
  if (!u.active) return;
  off = Math.max(off, Math.min(...lines.map((l) => Math.min(Math.abs(u.x - l), Math.abs(u.z - l)))));
  if (last[i]) { jump = Math.max(jump, Math.hypot(u.x - last[i].x, u.z - last[i].z)); fastTurn = Math.max(fastTurn, Math.abs(u.yaw - last[i].yaw) * 60); }
  else near = Math.min(near, Math.hypot(u.x, u.z));
  last[i] = { x: u.x, z: u.z, yaw: u.yaw };
}));
const here = s.units.filter((u) => u.active);
ok('police and fire engines come', here.some((u) => u.kind === 'police') && here.some((u) => u.kind === 'firetruck'), here.length);
ok('start out of sight', near > 180, near.toFixed(0));
ok('stay on the street (m off the centre line)', off < 5, off.toFixed(2));
ok('never jump or spin', jump < 0.45 && fastTurn < 2.2, `${jump.toFixed(2)} m, ${fastTurn.toFixed(2)} rad/s`);
run(s, 22);
for (const u of here) for (const o of here) if (o !== u) clash = Math.min(clash, Math.hypot(o.x - u.x, o.z - u.z));
ok('reach the place', here.filter((u) => Math.hypot(u.x - 30, u.z - 20) < 90).length >= here.length - 1, here.map((u) => Math.hypot(u.x - 30, u.z - 20).toFixed(0)).join(' '));
ok('parked crews keep apart', clash > 4, clash.toFixed(1));
run(s, 220);
ok('give up and leave', s.units.every((u) => !u.active), s.units.filter((u) => u.active).length);
await vite.close();

// Checks the simulated water: node scripts/check-water.mjs
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { WaterSurface, waveUniforms } = await vite.ssrLoadModule('/src/engine/waterSurface.ts');
const make = (ground) => {
  const w = new WaterSurface(new THREE.ShaderMaterial({ uniforms: {} }), ground);
  w.setLevel(-2.2);
  return w;
};
const ok = (name, pass, value) => { console.log(pass ? 'ok  ' : 'FAIL', name, value); if (!pass) process.exitCode = 1; };
let w = make(() => -9);
const c = w.strike(0, 0, 5.4, 135, 3);
ok('meteor cavity 10-22 m', c > 10 && c <= 22, c.toFixed(1));
const sum = () => w.height.reduce((a, b) => a + b, 0) * 1.25 * 1.25;
ok('bowl moves water, makes none (m3 of thousands)', Math.abs(sum()) < 60, sum().toFixed(1));
let high = 0, ring = 0;
for (let i = 0; i < 60 * 40; i++) {
  w.update(1 / 60, true);
  for (const h of w.height) high = Math.max(high, Math.abs(h));
  if (i === 60 * 8) { let best = 0; for (let r = 5; r < 110; r++) { const h = Math.abs(w.heightAt(r, 0)); if (h > best && r > 45) { best = h; ring = r; } } console.log('height at 8 s', best.toFixed(2), 'm at', ring); }
}
ok('stable', Number.isFinite(high) && high < 15, high.toFixed(2));
ok('front ~ 8.9 m/s after 8 s', ring > 55 && ring < 100, ring);
ok('calms and sleeps in 40 s', !w.active, waveUniforms.tfWaveWindow.value.w);
// A bank at x > 30: water never climbs onto it, and the wave comes back stronger than in the open.
w = make((x) => (x > 30 ? 1 : -9));
w.disturb(0, 0, 6, 2);
let near = 0, far = 0;
for (let i = 0; i < 60 * 7; i++) { w.update(1 / 60, true); if (i > 250) { near = Math.max(near, Math.abs(w.heightAt(20, 0))); far = Math.max(far, Math.abs(w.heightAt(-20, 0))); } }
ok('dry land stays dry', w.heightAt(60, 0) === 0, w.heightAt(60, 0));
ok('echo off the bank', near > far * 1.5, [near.toFixed(3), far.toFixed(3)]);
const t = performance.now(); w.disturb(0, 0, 6, 2); for (let i = 0; i < 600; i++) w.step();
console.log('ms per step', ((performance.now() - t) / 600).toFixed(3));
await vite.close();

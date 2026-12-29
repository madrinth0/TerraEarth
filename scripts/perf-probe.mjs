// Renders fixed camera positions in a built copy of the game and reports what each frame costs.
//
//   npm run build && npm run preview -- --port 4200 &
//   npm run perf                       every view
//   npm run perf -- street night       just these
//
// Needs Playwright with Chromium (npm i --no-save playwright). Set URL to probe another address and
// SHOTS=dir to save screenshots. Draw calls and triangles are exact; times depend on the machine.
import { mkdirSync, writeFileSync } from 'node:fs';

const { chromium } = await import('playwright');
const url = process.env.URL ?? 'http://localhost:4200';
const shots = process.env.SHOTS;

// Per-eye targets for a Quest 3 at 72-90 Hz.
const BUDGET = { calls: 450, triangles: 1_000_000 };

const VIEWS = {
  street: { at: [40, 8, 60], look: [-0.6, 0.12] },
  pavement: { at: [60, 1.7, 66], look: [-0.9, 0.1] },
  skyline: { at: [310, 220, 390], look: [0.67, -0.25] },
  night: { at: [60, 30, 66], look: [-0.7, -0.12], sky: ['night', 'rain'] },
  london: { at: [4400, 70, -1140], look: [0.66, 0.06] },
  tokyo: { at: [20600, 90, 1660], look: [0.66, 0] },
  paris: { at: [4800, 70, 2460], look: [0.66, 0.06] },
  countryside: { at: [1500, 60, 2600], look: [0.4, -0.12], sky: ['crisp-noon', 'clear'] },
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VIEWS);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
let failed = false;
page.on('pageerror', (error) => {
  failed = true;
  console.error('page error:', error.message);
});
await page.goto(`${url}/?debug`);
await page.waitForFunction(() => window.__terra && !window.__terra.warming, null, { timeout: 90_000 });

const rows = {};
for (const name of names) {
  const view = VIEWS[name];
  if (!view) throw new Error(`Unknown view "${name}". Try: ${Object.keys(VIEWS).join(', ')}`);
  const result = await page.evaluate(async ({ at, look, sky }) => {
    const engine = window.__terra;
    // Take over the loop so every run sees the same number of identical steps.
    engine.disposedLoop = true;
    clearTimeout(engine.frameId);
    cancelAnimationFrame(engine.frameId);
    engine.startDesktopLoop = () => {};
    engine.afterDraw = () => {};
    let clock = engine.clock.getElapsed();
    engine.clock.update = () => { clock += 1 / 60; };
    engine.clock.getDelta = () => 1 / 60;
    engine.clock.getElapsed = () => clock;
    const [preset, weather] = sky ?? ['golden-hour', 'partly-cloudy'];
    engine.updateAtmosphereConfig({ ...engine.atmosphereConfig, preset, weather });
    engine.manualOverride = true;
    const step = () => {
      engine.flightRig.position.set(...at);
      engine.velocity.set(0, 0, 0);
      [engine.yaw, engine.pitch] = [engine.targetYaw, engine.targetPitch] = look;
      engine.doorCooldown = 5;
      const start = performance.now();
      engine.tick();
      return performance.now() - start;
    };
    const draw = engine.post.render;
    engine.post.render = () => {};
    const times = [];
    // Cities stream in, with shaders compiled in the background between frames.
    while (times.length < 90 || (engine.heroLoad && times.length < 1200)) {
      times.push(step());
      if (engine.heroLoad) await new Promise((resolve) => setTimeout(resolve, 1));
    }
    const settledFrom = times.length;
    while (times.length < settledFrom + 90) times.push(step());
    engine.post.render = draw;
    step();
    step();
    const { calls, triangles } = engine.renderer.info.render;
    const settled = times.slice(settledFrom).sort((a, b) => a - b);
    return {
      calls,
      triangles,
      simulationMs: +settled[45].toFixed(2),
      worstLoadingMs: Math.round(Math.max(...times)),
      image: engine.renderer.domElement.toDataURL('image/png'),
    };
  }, view);
  const { image, ...row } = result;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    writeFileSync(`${shots}/${name}.png`, Buffer.from(image.split(',')[1], 'base64'));
  }
  row.withinBudget = row.calls <= BUDGET.calls && row.triangles <= BUDGET.triangles;
  failed ||= !row.withinBudget;
  rows[name] = row;
}
console.table(rows);
await browser.close();
process.exit(failed ? 1 : 0);

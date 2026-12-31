/**
 * Checks the story without a browser: every line leads somewhere, every order is known, and every quest
 * can be played to its end, whichever way the talks go.
 *
 *   npx esbuild scripts/check-story.mts --bundle --platform=node --format=esm --log-level=error | node --input-type=module
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ENOUGH, FINDS } from '../src/engine/story/finds';
import { Fight } from '../src/engine/story/fight';
import { FOLK, isPeople, street } from '../src/engine/story/peoples';
import { PEOPLE, questOf, QUESTS, readSave, Story } from '../src/engine/story/story';
import { KEPT, WORLDS } from '../src/engine/story/tale';
import { Sparks } from '../src/engine/story/stage';
import { STONES, type StoryWorld, type Talk } from '../src/engine/story/types';

const VERBS = new Set(['next', 'step', 'set', 'clear', 'relic', 'like', 'start', 'quit', 'go', 'lamp', 'deed', 'more', 'if', 'not']);
/** What fits the headset's panel. */
const LINE = 270, LABEL = 66;
let talks = 0, lines = 0;
const kinds = Object.keys(FOLK).filter(isPeople), errands = kinds.flatMap((k) => [`seize:${k}`, `aid:${k}`]);
const quests = [...QUESTS, ...KEPT.flatMap((w) => (['guard', 'rule', 'end'] as const).map((d) => questOf(`deed:${w}:${d}`)!)), ...errands.map((id) => questOf(id)!)];

function checkTalk(where: string, talk: Talk): void {
  talks++;
  const seen = new Set<string>(), todo = ['start'];
  while (todo.length) {
    const at = todo.pop()!;
    if (seen.has(at)) continue;
    seen.add(at);
    const node = talk[at];
    assert(node, `${where}: no line called ${at}`);
    for (const say of [node.say].flat()) { lines++; assert(say.length <= LINE, `${where}/${at}: ${say.length} characters`); }
    assert(node.picks.length >= 1 && node.picks.length <= 4, `${where}/${at}: ${node.picks.length} answers`);
    assert(node.picks.some((p) => !p.slice(2).some((d) => String(d).startsWith('if '))), `${where}/${at}: could be left without an answer`);
    if (node.by) assert(PEOPLE[node.by], `${where}: nobody called ${node.by}`);
    for (const [label, to, ...doings] of node.picks) {
      assert(label.length <= LABEL, `${where}/${at}: answer too long: ${label}`);
      doings.forEach((d) => assert(VERBS.has(d.split(' ')[0]), `${where}/${at}: cannot do "${d}"`));
      if (to !== null) todo.push(to);
    }
  }
  for (const k of Object.keys(talk)) assert(seen.has(k), `${where}: ${k} is never reached`);
}
for (const q of quests) {
  for (const need of q.needs ?? []) if (!need.includes(':')) assert(QUESTS.some((o) => o.id === need), `${q.id} waits for ${need}`);
  for (const step of q.steps) {
    if (step.kind === 'talk') { assert(PEOPLE[step.who], `${q.id}: ${step.who}`); checkTalk(`${q.id}/${step.who}`, step.talk); }
    // A race can be won by somebody who walks at 4.2 m/s and does not keep to a straight line.
    if (step.kind === 'race') assert(((step.marks - 1) * step.gap) / step.seconds < 3.6, `${q.id}: too far for a walker`);
    if (step.kind === 'door') assert(step.to === 'home' || WORLDS[step.to], `${q.id}: ${step.to}`);
  }
}
for (const kind of kinds) for (const like of [-5, 0, 5]) for (const ruled of [true, false]) for (const busy of [true, false]) for (const seed of [0, 1, 2]) checkTalk(`street/${kind}`, street(kind, seed, like, ruled, busy));
assert.equal(new Set(FINDS.map((f) => f.id)).size, FINDS.length);
for (const f of FINDS) assert(f.text.length <= LINE && f.title.length <= 40, f.id);

// A world of nothing but flat ground, with a player who does as the story asks.
const canvas = { width: 0, height: 0, getContext: () => new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true }) };
Object.assign(globalThis, { document: { createElement: () => canvas, createElementNS: () => canvas } });
const still = (): never => new Proxy({}, { get: (_, k) => (k === 'near' ? still : () => {}) }) as never;

function play(choose: (labels: string[], turn: number) => number, kept: Record<string, string> = {}): { story: Story; run(id: string): void; kept: Record<string, string>; paid(): number } {
  const eye = new THREE.Vector3(0, 1.7, 0);
  let incursions = 0, hall = false, paid = 0;
  const world: StoryWorld = {
    scene: { add() {}, remove() {} }, eye, sound: still(), facing: () => 0, ground: () => 0, free: () => true, wall: () => false, buzz() {}, burst() {}, blast() {}, show() {}, wear(dress) { hall = Boolean(dress?.hall); }, mend() {},
    where: () => ({ on: 'earth', place: 'Nowhere', hub: 'x', spot: hall ? 'hall' : 'new-york', kind: null, from: { x: 0, z: 0 }, folk: null }), fade: (_l, change) => change(), put: (x, y, z) => { eye.set(x, y + 1.7, z); }, go() {}, corner: () => null, crowd: () => [],
    incursion: () => { incursions++; }, still: () => true, swap: () => null, follow: () => 0, raise: () => 0, pay: (sum) => { paid += sum; },
  };
  const story = new Story(world, { get: (k) => kept[k] ?? null, set: (k, v) => { kept[k] = v; } });
  const inner = story as never as { scene: { x: number; y: number; z: number; marks: THREE.Vector3[]; at: number; run: number[]; clock: number; spoke: boolean; fight: { foes: Array<{ x: number; z: number }>; light: number } | null; trial: { rocks: THREE.Vector3[] } | null } | null; save: { active: string | null; step: number }; session: { choices: Array<{ id: string; label: string }> } | null };
  let t = 0, turn = 0;
  const run = (id: string) => {
    assert(story.start(id), `${id} does not start`);
    for (let n = 0; inner.save.active; n++) {
      assert(n < 60_000, `${id} stops at step ${inner.save.step}: ${JSON.stringify(story.list().find((q) => q.state === 'active'))}`);
      story.update((t += 0.05), 0.05);
      const step = questOf(id)!.steps[inner.save.step], s = inner.scene;
      if (inner.session) { const { choices } = inner.session; story.choose(choices[choose(choices.map((c) => c.label), turn++) % choices.length].id); continue; }
      if (!inner.save.active || !s) continue;
      if (step.kind === 'event') {
        // The end of an Earth has to be started by the story itself.
        if (step.on === 'incursion-over') { assert(incursions > 0, `${id}: nothing ends`); incursions = 0; }
        story.event(step.on, step.detail);
      }
      else if (step.kind === 'race') { const m = s.marks[s.at]; if (m) eye.set(m.x, 1.7, m.z); }
      else if (step.kind === 'gather') { const m = s.marks[0]; if (m) eye.set(m.x, 1.7, m.z); }
      else if (step.kind === 'order') { if (s.clock > s.run.length * 0.75) { const m = s.marks[s.run[s.at]]; if (n % 2 && m) eye.set(m.x, 1.7, m.z); else eye.set(s.x, 1.7, s.z); } }
      else if (step.kind === 'fight') { if (s.fight && n % 8 === 0) { s.fight.light = 4; for (const f of s.fight.foes) story.harm(f.x, f.z, 2); } }
      else if (step.kind === 'chase') eye.set(s.x, 1.7, s.z);
      else if (step.kind === 'rain') { const m = s.trial?.rocks[0]; if (m && n % 6 === 0) story.strike(eye, new THREE.Vector3(m.x, m.y, m.z).sub(eye).normalize()); }
      else if (step.kind === 'talk' && s.spoke) { if (PEOPLE[step.who].figure === 'voice') story.greet(); else eye.set(s.x, 1.7, s.z + 20); }
      else eye.set(s.x, Math.max(1.7, s.y), s.z + (step.kind === 'talk' ? 2 : 0.2));
    }
  };
  return { story, run, kept, paid: () => paid };
}
const six = ['lamps', 'waystar', 'coal', 'knot', 'seam', 'glass', 'breath'];
// Many players who answer at random, so that every branch is met.
let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const endings = new Set<string>();
const any = (labels: string[]) => Math.floor(random() * labels.length);
/** Takes the wanted answer whenever it is offered, and otherwise any. */
const wanting = (...wanted: string[]) => (labels: string[]) => { const i = labels.findIndex((l) => wanted.includes(l)); return i < 0 ? any(labels) : i; };
const ledger = 'Tell him, when I see him.', against = 'No offers. Fight me.', serve = ['What offer?', 'What are you offering?', 'I will stand with you.', 'Send me.', 'Then I will go round you.', 'Move, Ishenne.'];
const enough = (labels: string[]) => { const i = labels.indexOf('Enough for now.'); return i < 0 ? any(labels) : i; };
const players: Record<string, (labels: string[]) => number> = {
  ended: wanting('Stop putting out lamps.', against, 'Quickly, then.', 'It is time.', 'Put him out.'),
  spared: wanting('Stop putting out lamps.', against, 'Not at all. Get up.', 'Get up, Regent.'),
  with: wanting(...serve),
  peace: wanting(ledger, 'It came unfolded.', 'Read page one.', 'I know about page one.', 'Why do it at all?', 'What offer?', 'I need time.', 'Your lamp was no accident. It was a mistake, and it was filed.', 'She was young. She has kept the list ever since.'),
  any,
};
for (const [ending, choose] of Object.entries(players)) {
  const player = play(choose);
  for (const id of [...six, 'tally', 'post', 'concord', 'vote', 'hour', 'choir']) player.run(id);
  assert.equal(player.story.stones.size, STONES.length);
  player.run('regent');
  const { flags } = JSON.parse(player.kept['terraearth:story']) as { flags: string[] }, got = ['peace', 'spared', 'ended', 'with'].find((f) => flags.includes(f)) ?? '?';
  if (ending !== 'any') assert.equal(got, ending);
  endings.add(got);
  for (const id of errands) player.run(id);
  if (ending === 'any') for (const w of KEPT) for (const d of ['guard', 'rule', 'end']) player.run(`deed:${w}:${d}`);
}
// Every job can be done, pays, and remembers the best score only.
{
  const player = play(enough), jobs = QUESTS.filter((q) => q.job), best = () => (JSON.parse(player.kept['terraearth:story']) as { best: Record<string, number> }).best;
  let before = 0;
  for (const q of jobs) {
    player.run(q.id);
    assert(player.paid() > before && q.job!.gold < q.job!.silver, q.id);
    before = player.paid();
    const first = best()[q.id];
    assert(first >= 0, q.id);
    player.story.choose('1');
    player.run(q.id);
    assert(best()[q.id] <= first, q.id);
    player.story.choose('1');
  }
  assert.equal(readSave(JSON.stringify({ active: jobs[0].id })).active, null);
}
// The tale on no list opens once enough has been read, and not before.
const read = (n: number) => play(any, { 'terraearth:story': JSON.stringify({ found: FINDS.slice(0, n).map((f) => f.id), flags: n >= ENOUGH ? ['reader'] : [] }) });
assert(!read(ENOUGH - 1).story.list().some((q) => q.id === 'nought'));
read(ENOUGH).run('nought');

// A step begun on another world waits there, however the game is taken up again.
{
  const eye = new THREE.Vector3(0, 1.7, 0), kept: Record<string, string> = {}, went: string[] = [];
  let on: 'earth' | 'world' = 'world';
  const world = { scene: { add() {}, remove() {} }, eye, sound: still(), facing: () => 0, ground: () => 0, free: () => true, wall: () => false, buzz() {}, burst() {}, show() {}, wear() {}, corner: () => null, crowd: () => [], fade: (_l: string, change: () => void) => change(), go: (p: string) => went.push(p), where: () => ({ on, place: on === 'world' ? 'Mars' : 'New York', hub: null, spot: on === 'world' ? 'mars' : 'new-york', kind: null, from: { x: 0, z: 0 }, folk: null }) } as never as StoryWorld;
  const store = { get: (k: string) => kept[k] ?? null, set: (k: string, v: string) => { kept[k] = v; } }, first = new Story(world, store);
  assert(first.start('lamps'));
  on = 'earth';
  const again = new Story(world, store), stage = again as never as { scene: unknown };
  again.update(1, 0.5);
  assert(!stage.scene && again.goal === 'Go back to Mars');
  again.choose('offer');
  assert.deepEqual(went, ['world:mars']);
  on = 'world';
  again.update(2, 0.5);
  assert(stage.scene && again.goal !== 'Go back to Mars');
}

// Fights: standing about loses, moving and aiming fairly well wins.
{
  const bout = (step: ConstructorParameters<typeof Fight>[0], moves: boolean, every: number, aim: number, light: number): boolean => {
    const eye = new THREE.Vector3(0, 1.7, 0), world = { eye, sound: still(), facing: () => 0, ground: () => 0, free: () => true, wall: () => false, buzz() {}, burst() {} } as never as StoryWorld;
    const sparks = new Sparks(), fight = new Fight(step, light, 2, world, new THREE.Group(), sparks), inner = fight as never as { foes: Array<{ x: number; y: number; z: number; life: number }> }, from = new THREE.Vector3();
    let shot = 0;
    for (let t = 0; t < 400; t += 0.05) {
      if (moves) { const a = Math.sin(t * 0.37) * 5 + t * 0.2; eye.x += Math.sin(a) * 4.2 * 0.05; eye.z += Math.cos(a) * 4.2 * 0.05; }
      if (every && (shot += 0.05) > every) {
        const foe = inner.foes.filter((f) => f.life > 0).sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z))[0];
        shot = 0;
        if (foe) sparks.throwAt(from.copy(eye), foe.x + (Math.random() < aim ? 0 : 3), foe.y + 1, foe.z, 48, true);
      }
      const how = fight.update(t, 0.05);
      if (how) return how === 'won';
    }
    return false;
  };
  const share = (...a: Parameters<typeof bout>) => Array.from({ length: 40 }, () => bout(...a)).filter(Boolean).length / 40;
  const regent = { kind: 'fight', goal: '', foe: 'puppet', waves: [4], boss: 'regent' } as const, coal = { kind: 'fight', goal: '', foe: 'puppet', waves: [3, 4, 5] } as const;
  const table = { 'stands, never shoots': share(regent, false, 0, 0, 6), 'stands and shoots, regent': share(regent, false, 0.6, 0.6, 6), 'moves and shoots, regent': share(regent, true, 0.6, 0.6, 6), 'stands and shoots, dolls': share(coal, false, 0.6, 0.6, 6), 'moves and shoots, dolls': share(coal, true, 0.6, 0.6, 6) };
  console.log(table);
  assert.equal(table['stands, never shoots'], 0);
  assert(table['stands and shoots, regent'] < 0.4 && table['moves and shoots, regent'] > 0.45 && table['moves and shoots, dolls'] > 0.8);
}

// Nothing that can be in the store may stop the game.
for (const bad of [null, '', 'null', '[]', '{', '{"done":5,"flags":[1,null],"stones":["space","moon"],"active":"nothing","step":-4,"like":[],"kept":{"x":1}}', '{"active":"coal","step":999,"world":"??"}']) {
  const save = readSave(bad);
  assert(Array.isArray(save.done) && (save.active === null || questOf(save.active)!.steps[save.step]));
}
console.log(`${quests.length} quests, ${talks} talks, ${lines} lines, endings: ${[...endings].join(', ')}`);

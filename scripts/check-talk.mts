// npx esbuild scripts/check-talk.mts --bundle --platform=node --format=esm --log-level=error | node --input-type=module
import assert from 'node:assert/strict';
import { Acquaintances, advanceNpcDialogue, createNpcDialogueRuntime, type NpcDialogueContext } from '../src/engine/npcDialogue';
import { BLUNT, JOKES, KINDNESS, SECRETS, SIGHTS, TASTES, THREADS, TRADES } from '../src/engine/smallTalk';

/** What fits the headset's panel. */
const LINE = 270, LABEL = 66;
for (const { id, hook, talk } of THREADS) {
  assert(hook.length <= LABEL, id);
  const seen = new Set<string>(), todo = ['start'];
  while (todo.length) {
    const at = todo.pop()!;
    if (seen.has(at)) continue;
    seen.add(at);
    assert(talk[at], `${id}: no line called ${at}`);
    assert(talk[at].say.length <= LINE && talk[at].picks.length > 0 && talk[at].picks.length < 5, `${id}/${at}`);
    for (const [label, to, ...doings] of talk[at].picks) {
      assert(label.length <= LABEL, `${id}/${at}: ${label}`);
      doings.forEach((d) => assert(/^(up|down|tip) \d+$|^(walk|show)$/.test(d), `${id}/${at}: ${d}`));
      if (to) todo.push(to);
    }
  }
  assert.equal(seen.size, Object.keys(talk).length, `${id}: a line is never reached`);
}
for (const line of [...Object.values(TRADES).flat(), ...Object.values(SIGHTS).flat(), ...SECRETS, ...Object.values(TASTES).flatMap((t) => [t.joke[1], t.kind[1], t.blunt[1]])]) assert(line.length <= LINE, line);
for (const label of [...JOKES, ...KINDNESS, ...BLUNT]) assert(label.length <= 80, label);

// A thousand talks with whatever answer comes to hand: none gets stuck, none ends without a way out.
const kept: Record<string, string> = {}, store = { get: (k: string) => kept[k] ?? null, set: (k: string, v: string) => { kept[k] = v; } };
const friends = new Acquaintances(store), told = new Set<string>();
let chance = 1;
const roll = (n: number) => (chance = (chance * 48271) % 2147483647) % n;
for (let i = 0; i < 1000; i++) {
  const context: NpcDialogueContext = {
    destinationId: ['new-york', 'paris', 'giza'][roll(3)], cityLabel: 'Here', npcId: roll(40), archetype: roll(2) ? 'business' : 'leisure', mood: (['calm', 'nervous', 'chatting'] as const)[roll(3)], wasBumped: roll(6) === 0,
    weatherLabel: ['Clear', 'Rain', 'Storm'][roll(3)], timeOfDay: 'night', news: roll(3) ? null : ['a', 'b'], errand: roll(2) === 0, along: roll(8) === 0, sight: roll(4) ? null : Object.keys(SIGHTS)[roll(8)],
  } as NpcDialogueContext;
  const { runtime, session } = createNpcDialogueRuntime(context, friends);
  let now: typeof session | null = session;
  for (let k = 0; now && k < 40; k++) {
    assert(now.line && now.line.length <= LINE && now.choices.length > 0 && now.choices.length <= 5, JSON.stringify(now).slice(0, 300));
    assert.equal(new Set(now.choices.map((c) => c.id)).size, now.choices.length);
    now.choices.forEach((c) => assert(c.label.length <= 80, c.label));
    const c = now.choices[roll(now.choices.length)];
    if (c.id === 'errand') break;
    const next = advanceNpcDialogue(runtime, c.id, friends);
    next.doings.forEach((d) => told.add(d.split(' ')[0]));
    now = next.session;
  }
}
assert.deepEqual([...told].sort(), ['part', 'rob', 'show', 'tip', 'walk']);
const again = new Acquaintances(store).of('new-york:3');
assert(again.like >= -4 && again.like <= 5 && again.met > 0);
for (const bad of ['', '{', '7', '[[1,2]]', '[["a",null]]', '[["a",{"like":"x"}]]']) assert.equal(new Acquaintances({ get: () => bad, set() {} }).of('a').like, 0);
console.log(`talk: ${THREADS.length} stories, 1000 talks, nobody stuck`);

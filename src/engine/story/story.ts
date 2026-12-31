import * as THREE from 'three';
import type { NearNpcInfo, NpcDialogueSession } from '../../types';
import { buildOrreryGlove, buildPortal, buildRelic, RELICS, type Portal, type StoryModel } from '../storyModels';
import { buildBody, type Body } from './bodies';
import { Fight } from './fight';
import { Beacon, Cheer, Glows, Lanterns, Sparks } from './stage';
import { ENOUGH, FINDS, type Find } from './finds';
import { JOBS } from './jobs';
import { ELDERS, errand, FOLK, isPeople, street } from './peoples';
import { SIDE, SIDE_PEOPLE } from './side';
import { deed, GREETINGS, KEPT, MAIN, PEOPLE as CAST, RELIC_LORE, WORLDS, type Deed } from './tale';
import { Chase, Rain, type Trial } from './trials';
import { heldRelics, STONES, type Dress, type People, type Person, type Quest, type QuestView, type Step, type StoneKind, type StoryWorld, type Talk } from './types';

const KEY = 'terraearth:story';
/** Where the step in hand began, for places that a city street cannot stand in for. */
interface Begun { on: 'world' | 'space'; spot: string; place: string }
interface Save { begun?: Begun | null; done: string[]; flags: string[]; stones: StoneKind[]; active: string | null; step: number; world: string; light: number; like: Record<string, number>; found: string[]; kept: Record<string, Deed>; /** The best score of each job. */ best: Record<string, number> }
const fresh = (): Save => ({ done: [], flags: [], stones: [], active: null, step: 0, world: 'home', light: 6, like: {}, found: [], kept: {}, best: {} });

/** Whatever was stored, made safe: anything unknown or of the wrong kind falls back to a new start. */
export function readSave(text: string | null): Save {
  const save = fresh();
  let raw: Partial<Record<keyof Save, unknown>>;
  try { raw = JSON.parse(text ?? '') as typeof raw; } catch { return save; }
  if (!raw || typeof raw !== 'object') return save;
  const words = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string'))] : []);
  save.done = words(raw.done); save.flags = words(raw.flags); save.found = words(raw.found);
  save.stones = words(raw.stones).filter((s): s is StoneKind => (STONES as readonly string[]).includes(s));
  save.found = save.found.filter((id) => FINDS.some((f) => f.id === id));
  if (raw.light === 6 || raw.light === 4) save.light = raw.light;
  if (raw.like && typeof raw.like === 'object') for (const [k, v] of Object.entries(raw.like)) if (Number.isFinite(v)) save.like[k] = THREE.MathUtils.clamp(v as number, -5, 5);
  if (raw.kept && typeof raw.kept === 'object') for (const [k, v] of Object.entries(raw.kept)) if (k in WORLDS && (v === 'guard' || v === 'rule' || v === 'end')) save.kept[k] = v;
  if (raw.best && typeof raw.best === 'object') for (const [k, v] of Object.entries(raw.best)) if (JOBS.some((j) => j.id === k) && Number.isFinite(v) && (v as number) >= 0) save.best[k] = v as number;
  // A job is timed, so it is not taken up again half way.
  if (typeof raw.active === 'string' && questOf(raw.active) && !questOf(raw.active)!.job) {
    save.active = raw.active;
    save.step = Number.isInteger(raw.step) ? THREE.MathUtils.clamp(raw.step as number, 0, questOf(raw.active)!.steps.length - 1) : 0;
    if (typeof raw.world === 'string' && raw.world in WORLDS) save.world = raw.world;
    const b = raw.begun as Partial<Begun> | null | undefined;
    if (b && (b.on === 'world' || b.on === 'space') && typeof b.spot === 'string' && typeof b.place === 'string') save.begun = { on: b.on, spot: b.spot, place: b.place };
  }
  return save;
}

export const QUESTS: readonly Quest[] = [...MAIN, ...SIDE, ...JOBS];
export const PEOPLE: Readonly<Record<string, Person>> = { ...CAST, ...SIDE_PEOPLE, ...Object.fromEntries(Object.entries(ELDERS).map(([kind, person]) => [`elder-${kind}`, person])) };
/** A quest by its name, including the errands that are made up as they are asked for. */
export function questOf(id: string): Quest | null {
  const [kind, world, what] = id.split(':');
  if (kind === 'deed' && (KEPT as readonly string[]).includes(world) && (what === 'guard' || what === 'rule' || what === 'end')) return deed(world, what, world.length);
  if ((kind === 'aid' || kind === 'seize') && isPeople(world)) return errand(world, kind);
  return QUESTS.find((q) => q.id === id) ?? null;
}

/** What stands on stage for the step in hand. */
interface Scene { x: number; y: number; z: number; body: Body | null; portal: Portal | null; relic: StoryModel | null; fight: Fight | null; trial: Trial | null; marks: Array<{ x: number; y: number; z: number }>; at: number; clock: number; run: number[]; shown: number; near: number; spoke: boolean; time: number }

/** Somebody who can be met without a quest. */
interface Standing { who: string; body: Body; x: number; y: number; z: number; talk: () => Talk }

const NEAR = 5.5;
const MEDALS = { Gold: ['#ffd27a', '#fff2c4'], Silver: ['#dfe8f5', '#9fb8ff'], Bronze: ['#ff9d5c', '#ffd9a0'] } as const;
const medal = ({ gold, silver }: NonNullable<Quest['job']>, score: number): keyof typeof MEDALS => (score <= gold ? 'Gold' : score <= silver ? 'Silver' : 'Bronze');
const tell = (by: 'time' | 'missed', score: number): string => (by === 'missed' ? (score ? `${score} missed` : 'none missed') : `${Math.floor(score / 60)}:${String(Math.floor(score % 60)).padStart(2, '0')}`);
const event = (name: string, detail?: string): string | null => (detail && (name === 'megastructure' || name === 'megastructure-destroyed') ? `${name}-${detail}` : null);

export class Story {
  readonly stones = heldRelics;
  /** Shares of the usual people and traffic, and the pull of the ground, where the player now is. */
  people = 1; traffic = 1; gravity = 1;
  private save: Save;
  private session: NpcDialogueSession | null = null;
  private talk: { talk: Talk; node: string; who: string; step: boolean } | null = null;
  private scene: Scene | null = null;
  private readonly root = new THREE.Group();
  private readonly beacon = new Beacon();
  private readonly glows = new Glows(new THREE.OctahedronGeometry(1, 0), 48);
  private readonly sparks = new Sparks();
  private readonly cheer = new Cheer();
  /** Seconds the job in hand has taken. */
  private taken = 0;
  private readonly lanterns = new Lanterns();
  private readonly standing: Standing[] = [];
  private readonly portals: Array<{ model: Portal; x: number; y: number; z: number }> = [];
  private portalRest = 0;
  private quieted = 0;
  private glove: { model: ReturnType<typeof buildOrreryGlove>; left: number } | null = null;
  private scan = 0;
  private worn = 'home';
  /** Left the hall by some other way than its door. */
  private strayed = false;
  /** The last thing said in each place where there is a choice, so that it is not said twice running. */
  private readonly lastSaid = new Map<string, number>();
  private asked = 0;
  /** Somebody from the street of another world, while they are near or being spoken to. */
  private stranger: (Person & { kind: People; seed: number }) | null = null;
  private readonly lights = new Glows(new THREE.OctahedronGeometry(1, 0), 2);
  private find: { find: Find; x: number; y: number; z: number } | null = null;

  constructor(private readonly world: StoryWorld, private readonly store: { get(key: string): string | null; set(key: string, text: string): void }) {
    this.save = readSave(store.get(KEY));
    this.stones.clear();
    this.save.stones.forEach((s) => this.stones.add(s));
    this.root.add(this.beacon.group, this.glows.mesh, this.sparks.glows.mesh, this.cheer.glows.mesh, this.lanterns.mesh, this.lights.mesh);
    world.scene.add(this.root);
  }

  // --- What the menus see ---------------------------------------------------------------------

  list(): QuestView[] {
    const views: QuestView[] = [];
    for (const q of QUESTS) {
      const state = this.stateOf(q);
      if (q.hidden && state === 'locked') continue;
      const best = this.save.best[q.id], score = q.job && `${best === undefined ? '' : ` Best: ${tell(q.job.by, best)}, ${medal(q.job, best).toLowerCase()}.`} Gold: ${q.job.by === 'missed' ? tell(q.job.by, q.job.gold) : `within ${tell(q.job.by, q.job.gold)}`}.`;
      views.push({ id: q.id, title: q.title, summary: q.summary + (score ?? ''), ...(q.job ? { verb: best === undefined ? 'Go' : 'Again' } : {}), state, ...(state === 'active' ? this.progress(q) : {}) });
    }
    const { found } = this.save, last = FINDS.find((f) => f.id === found[found.length - 1]);
    if (last) views.push({ id: 'finds', title: 'Things Nobody Mentioned', summary: `${found.length} found. The last: ${last.title.toLowerCase()}. "${last.text}"`, state: 'done' });
    const active = this.quest();
    if (active && !QUESTS.includes(active) && !views.some((v) => v.id === active.id)) views.unshift({ id: active.id, title: active.title, summary: active.summary, state: 'active', ...this.progress(active) });
    // What can be done now comes first, and only the next of what cannot.
    const rank = (v: QuestView) => (v.state === 'active' ? 0 : v.state === 'open' ? (v.id.startsWith('job:') ? 2 : 1) : v.state === 'locked' ? 3 : 4), next = views.find((v) => v.state === 'locked');
    return views.filter((v) => v.state !== 'locked' || v === next).sort((a, b) => rank(a) - rank(b));
  }
  private stateOf(q: Quest): QuestView['state'] {
    if (this.save.active === q.id) return 'active';
    if (this.save.done.includes(q.id) && !q.again) return 'done';
    return this.meets(q.needs ?? []) ? 'open' : 'locked';
  }
  /** Conditions name a finished quest or a flag; `set:` and `done:` say which, `!` turns one round. */
  private meets(needs: readonly string[]): boolean {
    return needs.every((n) => {
      if (n[0] === '!') return !this.meets([n.slice(1)]);
      const [kind, name] = n.includes(':') ? n.split(':') : ['', n];
      return (kind !== 'set' && this.save.done.includes(name)) || (kind !== 'done' && this.save.flags.includes(name));
    });
  }
  /** The line for the player to follow now, or null without a quest. */
  get goal(): string | null {
    const q = this.quest();
    return q && (this.indoors() ?? this.elsewhere()?.goal ?? (q.steps[this.save.step].goal || null));
  }
  /** Most things need open ground. */
  private indoors(): string | null {
    const step = this.quest()?.steps[this.save.step];
    return step && this.world.where().on === 'inside' && step.kind !== 'event' ? 'Step outside first' : null;
  }
  /** Where the player has to go before the step in hand can go on. */
  private elsewhere(): { goal: string; place: string } | null {
    const step = this.quest()?.steps[this.save.step], here = this.world.where(), { begun, world } = this.save;
    if (!step || here.on === null || here.on === 'inside') return null;
    if (this.strayed && world === 'dark') return { goal: 'Go back to the Unlit Hall', place: 'hall' };
    if (begun && (begun.on !== here.on || (begun.on === 'world' && begun.spot !== here.spot))) return { goal: `Go back to ${begun.place}`, place: `${begun.on}:${begun.spot}` };
    const voice = step.kind === 'talk' && PEOPLE[step.who].figure === 'voice', event = step.kind === 'event';
    if (here.on !== 'earth' && (step.kind === 'door' || (event ? step.on === 'incursion-over' : world !== 'home') || (here.on === 'space' && !voice && !event))) return { goal: 'Go back to Earth', place: 'city' };
    return null;
  }
  private progress(q: Quest): Partial<QuestView> {
    const step = q.steps[this.save.step], away = this.elsewhere(), picks = this.session?.choices.map(({ id, label }) => ({ id, label }));
    const offer = away ? [{ id: 'offer', label: `${away.goal}.` }] : step.kind === 'event' && step.offer ? [{ id: 'offer', label: step.offer[0] }] : undefined;
    // Branches lie one after another, so the count runs only to the end of the present one.
    const end = q.steps.findIndex((s, i) => i >= this.save.step && s.kind === 'event' && s.on === 'never');
    return { objective: this.indoors() ?? away?.goal ?? step.goal, progress: [this.save.step, end < 0 ? q.steps.length : end], ...(picks?.length ? { choices: picks } : offer ? { choices: offer } : {}) };
  }

  start(id: string): boolean {
    const q = questOf(id);
    if (!q || this.save.active === id) return false;
    const state = this.stateOf(q);
    if (state !== 'open') return false;
    this.hush();
    if (this.save.active) this.abandon();
    Object.assign(this.save, { active: id, step: 0, world: 'home', begun: null });
    this.taken = 0;
    this.keep();
    this.lay();
    return true;
  }

  /** Lets the quest go. Nothing is lost but the place in it. */
  abandon(): void {
    if (!this.save.active) return;
    this.hush();
    this.clearStage();
    const away = this.worn !== 'home';
    Object.assign(this.save, { active: null, step: 0, world: 'home', begun: null });
    this.keep();
    if (away) this.world.fade('Back to our own Earth', () => this.wear('home'));
  }

  /** An answer in a talk, or an offer on the quest list. */
  choose(id: string): void {
    if (this.session) { this.pick(id); return; }
    const step = this.quest()?.steps[this.save.step];
    const back = this.elsewhere();
    if (id === 'offer' && back?.place === 'hall') { this.strayed = false; this.lay(); }
    else if (id === 'offer' && back) this.world.go(back.place);
    else if (id === 'offer' && step?.kind === 'event' && step.offer) this.world.go(step.offer[1]);
  }

  /** Something happened that the story may be waiting for. */
  event(name: string, detail?: string): void {
    // The great works are remembered, so that one already seen or already gone need not be looked for again.
    const mark = event(name, detail);
    if (mark && !this.save.flags.includes(mark)) {
      this.save.flags.push(mark);
      if (name === 'megastructure-destroyed') for (const kind of ['korrim', 'threll', 'ombari', 'sporrel']) this.act(`like ${kind} -1`);
      this.keep();
    }
    const step = this.quest()?.steps[this.save.step];
    if (step?.kind !== 'event' || step.on !== name || (step.detail && step.detail !== detail)) return;
    if (this.scene && step.count && ++this.scene.at < step.count) return;
    this.next();
  }

  // --- Talk -----------------------------------------------------------------------------------

  get speaking(): boolean { return this.session !== null; }
  /** Somebody of the story's own within reach of a word. */
  company: NearNpcInfo | null = null;
  private nearest(): NearNpcInfo | null {
    const { eye } = this.world;
    let best: NearNpcInfo | null = null;
    const step = this.quest()?.steps[this.save.step], s = this.scene;
    const look = (who: string, x: number, z: number, y?: number) => { if (y !== undefined && !this.level(y)) return; const d = Math.hypot(x - eye.x, z - eye.z); if (d < NEAR && (!best || d < best.distance)) best = { npcId: -1, name: this.person(who).name, occupation: this.person(who).role, distance: Math.max(1, Math.round(d)), mood: 'chatting', wasBumped: false }; };
    if (s && step?.kind === 'talk') { if (s.body) look(step.who, s.x, s.z, s.y); else if (s.spoke && !this.session) look(step.who, eye.x, eye.z); }
    for (const p of this.standing) look(p.who, p.x, p.z, p.y);
    if (this.stranger && !best) look('stranger', eye.x, eye.z);
    return best;
  }
  /** Whether the eyes are near enough to the height of somebody standing at `y` to speak with them. */
  private level(y: number): boolean { return Math.abs(this.world.eye.y - 1.7 - y) < 4; }
  private person(who: string): Person {
    if (who === 'card') return { name: 'Quest finished', role: 'Written down', figure: 'voice' };
    if (who === 'find') return { name: FINDS.find((f) => f.id === this.save.found[this.save.found.length - 1])!.title, role: 'Nobody mentioned this', figure: 'voice' };
    return who === 'stranger' && this.stranger ? this.stranger : PEOPLE[who];
  }
  /** Speaks to whoever is nearest. */
  greet(): boolean {
    const { eye } = this.world, step = this.quest()?.steps[this.save.step], s = this.scene;
    if (s && step?.kind === 'talk' && (!s.body || (Math.hypot(s.x - eye.x, s.z - eye.z) < NEAR && this.level(s.y)))) { this.open(step.who, step.talk, true); return true; }
    const p = this.standing.filter((o) => Math.hypot(o.x - eye.x, o.z - eye.z) < NEAR && this.level(o.y))[0];
    if (!p && this.stranger) { const { kind, seed } = this.stranger; this.open('stranger', street(kind, seed, this.save.like[kind] ?? 0, this.save.flags.includes(`rule-${kind}`), this.save.active !== null), false); return true; }
    if (!p) return false;
    this.open(p.who, p.talk(), false);
    return true;
  }
  private open(who: string, talk: Talk, step: boolean): void { this.talk = { talk, node: 'start', who, step }; this.speak([]); }
  private speak(before: NpcDialogueSession['history']): void {
    const t = this.talk!, node = t.talk[t.node], who: Person = this.person(node.by ?? t.who), line = typeof node.say === 'string' ? node.say : this.vary(`${t.who === 'stranger' ? who.figure : t.who}/${t.node}`, node.say);
    const history = [...before, { speaker: 'npc' as const, text: line }].slice(-6);
    this.session = {
      npcId: -1, name: who.name, occupation: who.role, mood: 'chatting', ...(who.figure in FOLK ? { voice: -1 - Object.keys(FOLK).indexOf(who.figure) } : {}), cityLabel: this.worn === 'home' ? this.world.where().place : WORLDS[this.worn].name, line, history, canEnd: true,
      choices: node.picks.flatMap(([label, to, ...doings], i) => (doings.every((d) => (d.startsWith('if ') ? this.meets([d.slice(3)]) : d.startsWith('not ') ? !this.meets([d.slice(4)]) : true)) ? [{ id: String(i), label, tone: to === null && !doings.length ? ('goodbye' as const) : ('curious' as const) }] : [])),
    };
    this.world.show(this.session);
  }
  private vary(key: string, lines: readonly string[]): string {
    const last = this.lastSaid.get(key) ?? -1;
    let i = Math.floor(Math.random() * lines.length);
    if (i === last) i = (i + 1) % lines.length;
    this.lastSaid.set(key, i);
    return lines[i];
  }
  private pick(id: string): void {
    const t = this.talk, choice = t?.talk[t.node].picks[Number(id)];
    if (!t || !choice || !this.session?.choices.some((c) => c.id === id)) return;
    const [label, to, ...doings] = choice, history = [...this.session.history, { speaker: 'player' as const, text: label }];
    if (to) { t.node = to; for (const d of doings) this.act(d); if (this.talk === t) this.speak(history); return; }
    this.hush();
    for (const d of doings) this.act(d);
  }
  /** Ends the talk in hand. */
  hush(): void {
    if (!this.session) return;
    this.session = null; this.talk = null;
    if (this.scene) this.scene.spoke = true;
    this.world.show(null);
  }

  private act(doing: string): void {
    const [verb, a, b] = doing.split(' '), { save } = this;
    switch (verb) {
      case 'next': this.next(); break;
      case 'step': this.to(this.quest()!.steps.findIndex((s) => s.label === a)); break;
      case 'set': if (!save.flags.includes(a)) save.flags.push(a); this.keep(); break;
      case 'clear': save.flags = save.flags.filter((f) => f !== a); this.keep(); break;
      case 'relic': this.gain(a as StoneKind); break;
      case 'like': save.like[a] = THREE.MathUtils.clamp((save.like[a] ?? 0) + Number(b), -5, 5); this.keep(); break;
      case 'start': this.start(a); break;
      case 'deed': this.start(`deed:${a}:${b}`); break;
      case 'quit': this.abandon(); break;
      case 'more': this.open('ishenne', this.office(), false); break;
      case 'go': this.world.go(a); break;
      case 'lamp': save.light = Number(a) === 2 ? 4 : 6; this.keep(); break;
    }
  }
  private gain(kind: StoneKind): void {
    if (this.stones.has(kind)) return;
    this.stones.add(kind);
    this.save.stones = [...this.stones];
    this.keep();
    this.world.sound.playRingChime(this.stones.size);
    this.world.buzz(0.6);
  }

  // --- Steps ----------------------------------------------------------------------------------

  private quest(): Quest | null { return this.save.active ? questOf(this.save.active) : null; }
  private keep(): void { this.save.stones = [...this.stones]; this.store.set(KEY, JSON.stringify(this.save)); }
  private next(): void { this.to(this.save.step + 1); }
  private to(step: number): void {
    const q = this.quest();
    if (!q) return;
    // Standing still in the glove's circle puts out the lamp of that Earth.
    if (q.id === 'regent' && q.steps[this.save.step].kind === 'still' && step === this.save.step + 1) this.act(`set out-${this.worn}`);
    const missed = this.scene?.trial?.missed ?? 0, { eye } = this.world, a = this.world.facing();
    this.clearStage();
    let at = q.steps[step];
    while (at?.kind === 'event' && this.save.flags.includes(event(at.on, at.detail) ?? '')) at = q.steps[++step];
    if (!at || (at.kind === 'event' && at.on === 'never')) {
      const [kind, world, what] = q.id.split(':'), before = QUESTS.filter((o) => this.stateOf(o) === 'open');
      if (kind === 'deed') this.save.kept[world] = what as Deed;
      else if (!this.save.done.includes(q.id)) this.save.done.push(q.id);
      Object.assign(this.save, { active: null, step: 0, world: 'home', begun: null });
      this.keep();
      this.world.sound.playRingChime(6);
      const score = q.job && (q.job.by === 'missed' ? missed : Math.round(this.taken * 10) / 10), won = q.job && medal(q.job, score!);
      if (!kind.startsWith('deed')) this.cheer.go(eye.x - Math.sin(a) * 11, eye.y, eye.z - Math.cos(a) * 11, MEDALS[won ?? 'Gold']);
      if (q.job && won) { this.settle(q, q.job, score!, won); return; }
      const relic = q.steps.map((s) => (s.kind === 'reach' ? s.relic : undefined)).find(Boolean) ?? null, opened = QUESTS.filter((o) => this.stateOf(o) === 'open' && !before.includes(o) && o !== q);
      const card = () => {
        if (this.session || this.save.active) return;
        const won = [relic ? `You carry ${RELICS[relic].name}: ${this.stones.size} of ${STONES.length} tools.` : '', opened.length ? `New on the list: ${opened.slice(0, 3).map((o) => o.title).join(', ')}${opened.length > 3 ? `, and ${opened.length - 3} more` : ''}.` : ''].filter(Boolean).join(' ');
        this.talk = { talk: { start: { say: `${q.title}. ${won || 'Somebody will remember it.'}`, picks: [['Good.', null]] } }, node: 'start', who: 'card', step: false };
        this.speak([]);
      };
      if (this.worn !== 'home') this.world.fade('Back to our own Earth', () => { this.wear('home'); card(); }); else card();
      return;
    }
    this.save.step = step;
    this.save.begun = null;
    if (at.world) this.save.world = at.world;
    this.keep();
    this.lay();
  }
  /** Pays for a job and says how it went. */
  private settle(q: Quest, { by, gold, pay }: NonNullable<Quest['job']>, score: number, won: keyof typeof MEDALS): void {
    const { best } = this.save, was = best[q.id], sum = Math.round((pay * (won === 'Gold' ? 2 : won === 'Silver' ? 1.5 : 1)) / 5) * 5;
    if (was === undefined || score < was) { best[q.id] = score; this.keep(); }
    this.world.pay(sum, `${q.title}: ${won.toLowerCase()}.`);
    const line = `${won}! ${by === 'missed' ? tell(by, score)[0].toUpperCase() + tell(by, score).slice(1) : tell(by, score)}. $${sum}.${was === undefined ? '' : score < was ? ' Your best yet.' : ` Your best is ${tell(by, was)}.`}${won === 'Gold' ? '' : ` Gold is ${by === 'missed' ? tell(by, gold) : `within ${tell(by, gold)}`}.`}`;
    this.talk = { talk: { start: { say: line, picks: [['Once more.', null, `start ${q.id}`], ['Enough for now.', null]] } }, node: 'start', who: 'card', step: false };
    this.speak([]);
  }
  /** Clears the stage. */
  private clearStage(): void {
    const s = this.scene;
    this.scene = null;
    this.beacon.hide(); this.glows.clear(); this.sparks.clear();
    if (!s) return;
    s.body?.dispose(); s.fight?.dispose(); s.trial?.dispose();
    for (const m of [s.portal, s.relic]) if (m) { m.group.removeFromParent(); m.dispose(); }
  }
  private wear(name: string): void {
    this.worn = name;
    const dress: Dress | null = WORLDS[name] ?? null;
    this.gravity = dress?.gravity ?? 1;
    this.lanterns.clear();
    this.quieted = 0;
    this.count();
    this.strayed = false;
    this.world.wear(dress, (lamp) => this.burns(lamp));
  }
  /** Which lamps on the Orrery are lit. The Regent has put out half of those nobody has asked after. */
  private burns(lamp: string): boolean {
    const { flags, kept, done } = this.save, mended = flags.includes('peace') || flags.includes('spared');
    if (lamp === 'home') return true;
    if (lamp === 'small') return flags.includes('peace');
    if (!(lamp in WORLDS)) return mended || Number(lamp) % 2 === 0;
    const tool = ({ ember: 'coal', chorus: 'knot', patchwork: 'seam', minute: 'glass', hollow: 'breath' } as Record<string, string>)[lamp];
    return kept[lamp] !== 'end' && !flags.includes(`out-${lamp}`) && done.includes(tool);
  }
  private count(): void {
    const dress = WORLDS[this.worn];
    this.people = (dress?.people ?? 1) * (1 - this.quieted);
    this.traffic = (dress?.traffic ?? 1) * (1 - this.quieted);
  }

  /** The nearest place to stand to a point `far` metres ahead, `turn` radians to the side. */
  private spot(far: number, turn = 0, from: { x: number; z: number } = this.world.eye): { x: number; y: number; z: number } {
    const { world } = this, a = world.facing() + turn;
    let x = from.x - Math.sin(a) * far, z = from.z - Math.cos(a) * far, found = false;
    for (let k = 0; k < 60; k++) {
      const b = a + (k % 2 ? 1 : -1) * k * 0.11, r = k ? Math.max(2.5, far + ((k * 7) % 11) - 3) : far, px = from.x - Math.sin(b) * r, pz = from.z - Math.cos(b) * r;
      if (!world.free(px, pz)) continue;
      const seen = this.sees(from.x, from.z, px, pz);
      // Open ground behind a corner will do when nothing in sight is open.
      if (seen || !found) { x = px; z = pz; found = true; }
      if (seen) break;
    }
    const ground = world.ground(x, z);
    // In places without ground, things hang at the level of the eyes.
    return { x, y: ground < world.eye.y - 5000 ? world.eye.y - 1.4 : ground, z };
  }

  /** Whether nothing stands between two points on the ground. */
  private sees(ax: number, az: number, bx: number, bz: number): boolean {
    const { wall, eye } = this.world, n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5);
    for (let i = 1; i < n; i++) if (wall(ax + ((bx - ax) * i) / n, eye.y, az + ((bz - az) * i) / n)) return false;
    return true;
  }

  /** Sets the stage for the step in hand, in front of the player. */
  private lay(): void {
    this.clearStage();
    const step = this.quest()?.steps[this.save.step], here = this.world.where();
    // Out in space there is nowhere to stand, but a voice still carries.
    if (!step || here.on === null || here.on === 'inside' || this.elsewhere()) return;
    // Coming back to a tale left in another Earth, or one that says where it wants to be.
    if (here.on === 'earth' && this.save.world !== this.worn && step.kind !== 'event') { this.world.fade(WORLDS[this.save.world]?.name ?? 'Home', () => { this.wear(this.save.world); this.lay(); }); return; }
    if (!this.save.begun && here.on !== 'earth' && step.kind !== 'event') { this.save.begun = { on: here.on, spot: here.spot ?? 'orbit', place: here.place || 'where you were' }; this.keep(); }
    if (step.kind === 'event' && step.on === 'incursion-over') this.world.incursion();
    const far = step.kind === 'talk' ? step.far ?? 6 : step.kind === 'door' ? 9 : step.kind === 'reach' ? step.far : step.kind === 'order' ? 13 : step.kind === 'still' ? 11 : step.kind === 'chase' ? 12 : step.kind === 'rain' ? 9 : 0;
    const at = this.spot(far), s: Scene = (this.scene = { ...at, body: null, portal: null, relic: null, fight: null, trial: null, marks: [], at: 0, clock: 0, run: [], shown: 0, near: -1, spoke: false, time: 0 });
    if (step.kind === 'talk') {
      const { figure, seed } = PEOPLE[step.who];
      if (figure !== 'voice') { s.body = buildBody(figure, seed); s.body.group.position.set(s.x, s.y, s.z); this.root.add(s.body.group); }
    } else if (step.kind === 'door') {
      s.portal = buildPortal(step.color, 1.7);
      s.portal.group.position.set(s.x, s.y, s.z);
      s.portal.group.rotation.y = Math.atan2(this.world.eye.x - s.x, this.world.eye.z - s.z);
      s.portal.open(0);
      this.root.add(s.portal.group);
      this.world.sound.playTeleportWhoosh();
    } else if (step.kind === 'reach' && step.relic) {
      s.relic = buildRelic(step.relic);
      s.relic.group.scale.setScalar(5);
      s.y += step.up ?? 1.3;
      s.relic.group.position.set(s.x, s.y, s.z);
      this.root.add(s.relic.group);
    } else if (step.kind === 'fight') s.fight = new Fight(step, this.save.light, this.save.flags.includes('pell') ? 3 : 2, this.world, this.root, this.sparks);
    else if (step.kind === 'chase') s.trial = new Chase(step, s, this.world, this.root, this.sparks);
    else if (step.kind === 'rain') s.trial = new Rain(step, s, this.world, this.glows, this.sparks);
    else if (step.kind === 'race') {
      let from: { x: number; z: number } = this.world.eye, turn = 0;
      for (let i = 0; i < step.marks; i++) {
        turn += Math.sin(i * 2.7) * 0.55;
        const p = this.spot(i ? step.gap : 22, turn, from);
        s.marks.push({ x: p.x, y: p.y + 2.2, z: p.z });
        from = p;
      }
      // Enough for somebody who walks and has to go round things.
      let way = 0;
      for (let i = 1; i < s.marks.length; i++) way += Math.hypot(s.marks[i].x - s.marks[i - 1].x, s.marks[i].z - s.marks[i - 1].z);
      s.time = Math.max(step.seconds, Math.ceil(way / 3.4));
    } else if (step.kind === 'order') {
      for (let i = 0; i < step.marks; i++) { const a = (i / step.marks) * Math.PI * 2, x = at.x + Math.sin(a) * 6, z = at.z + Math.cos(a) * 6; s.marks.push({ x, y: this.world.ground(x, z) + 1.5, z }); }
      this.lengthen(s, 3);
    } else if (step.kind === 'gather') for (let i = 0; i < step.count; i++) { const p = this.spot(12 + ((i * 0.618034) % 1) * step.spread, (i / step.count) * Math.PI * 2); s.marks.push({ x: p.x, y: p.y + 1.1, z: p.z }); }
  }
  private lengthen(s: Scene, length: number): void {
    s.run = Array.from({ length }, () => Math.floor(Math.random() * s.marks.length));
    for (let i = 1; i < length; i++) if (s.run[i] === s.run[i - 1]) s.run[i] = (s.run[i] + 1) % s.marks.length;
    s.shown = 0; s.at = 0; s.clock = -1;
  }

  // --- Every frame ----------------------------------------------------------------------------

  update(elapsed: number, dt: number): void {
    if ((this.scan += dt) > 0.4) { this.scan = 0; this.lookAbout(); }
    for (const p of this.standing) { p.body.group.rotation.y = this.toward(p.x, p.z); p.body.act(elapsed, dt, this.session && this.talk?.who === p.who ? 'talk' : 'stand'); }
    this.lanterns.update(elapsed, dt);
    this.updateTears(elapsed, dt);
    this.updateGlove(elapsed, dt);
    this.cheer.update(dt);
    const s = this.scene, step = s && this.quest()?.steps[this.save.step];
    if (s && step) this.run(s, step, elapsed, dt);
  }

  /** A few times a second: who should be standing about, and whether the stage has been left behind. */
  private lookAbout(): void {
    const { eye } = this.world, here = this.world.where(), settled = here.on === 'earth' || here.on === 'world' || here.on === 'space';
    if (!(this.session && this.talk?.who === 'stranger')) {
      const { folk } = here;
      this.stranger = !folk ? null : this.stranger?.kind === folk.kind && this.stranger.seed === folk.seed ? this.stranger : { ...folk, name: FOLK[folk.kind].names[folk.seed % FOLK[folk.kind].names.length], role: FOLK[folk.kind].role, figure: folk.kind };
    }
    this.lookDown(here);
    this.company = this.nearest();
    if (this.worn !== 'home' && here.on !== 'earth' && !this.save.active) this.wear('home');
    if (WORLDS[this.worn]?.hall && here.on !== null && here.spot !== 'hall') { this.wear('home'); this.strayed = true; }
    if (this.save.active && settled) {
      const s = this.scene;
      if (this.elsewhere()) this.clearStage();
      else if (!s) this.lay();
      // Flown off, or set down somewhere else: it comes along. A race is meant to cover ground.
      else if (this.quest()!.steps[this.save.step].kind !== 'race' && !s.fight && Math.hypot(s.x - eye.x, s.z - eye.z) > 420) this.lay();
    } else if (this.scene) this.clearStage();
    const corner = here.on === 'earth' && this.worn === 'home' && this.quest()?.steps[this.save.step].kind !== 'talk' ? this.world.corner() : null;
    const ishenne = this.standing.find((p) => p.who === 'ishenne'), wanted = corner && Math.hypot(corner.x - eye.x, corner.z - eye.z) < 130;
    if (ishenne && (!wanted || Math.hypot(corner.x - ishenne.x, corner.z - ishenne.z) > 1)) this.dismiss();
    if (wanted && !this.standing.length) {
      this.stand('ishenne', corner.x, corner.z, () => this.office());
      if (this.save.flags.includes('pell')) this.stand('pell', corner.x + 1.7, corner.z + 0.6, () => PELL);
    }
  }
  /** Whether something lies here that nobody has mentioned. */
  private lookDown(here: ReturnType<StoryWorld['where']>): void {
    const { eye, ground, free, sound } = this.world, { find } = this, { found } = this.save;
    const at = here.on === 'earth' && this.worn !== 'home' ? null : here.on === 'earth' || here.on === 'world' ? here.spot : null;
    const fits = (f: Find) => f.place === at || (f.place.startsWith('x:') && !!at?.startsWith('x:') && (f.place === 'x:any' || f.place === `x:${here.kind}`));
    this.lights.clear();
    // One at a time: whichever is nearest and unread.
    let best: Find | null = null, least = 90;
    if (at) for (const f of FINDS) if (!found.includes(f.id) && fits(f)) {
      const d = Math.hypot(here.from.x + Math.sin(f.turn * 6.283) * f.far - eye.x, here.from.z + Math.cos(f.turn * 6.283) * f.far - eye.z);
      if (d < least) { least = d; best = f; }
    }
    if (!best) { this.find = null; return; }
    if (find?.find !== best) {
      let x = 0, z = 0;
      // The nearest open ground to where it was left.
      for (let k = 0; k < 40; k++) { const a = k * 2.4, r = k * 0.45; x = here.from.x + Math.sin(best.turn * 6.283) * best.far + Math.sin(a) * r; z = here.from.z + Math.cos(best.turn * 6.283) * best.far + Math.cos(a) * r; if (free(x, z)) break; }
      const y = ground(x, z);
      // In places without ground it hangs in the air.
      this.find = { find: best, x, y: y < eye.y - 5000 ? eye.y - 1.2 : y, z };
    }
    const f = this.find!, gap = Math.hypot(f.x - eye.x, f.z - eye.z);
    if (gap < 60) this.lights.put(f.x, f.y + 0.16, f.z, 0.075, '#fff2c4', 1.6, gap);
    if (gap > 2.2 || Math.abs(eye.y - f.y) > 5 || this.session) return;
    found.push(best.id);
    if (found.length >= ENOUGH && !this.save.flags.includes('reader')) this.save.flags.push('reader');
    this.keep();
    sound.playFreezeChime();
    this.read(best);
  }
  private read(find: Find): void {
    this.talk = { talk: { start: { say: find.text, picks: [[this.save.found.length === ENOUGH ? 'Somewhere, a door has opened.' : 'Leave it as it was.', null]] } }, node: 'start', who: 'find', step: false };
    this.speak([]);
  }
  private stand(who: string, x: number, z: number, talk: () => Talk): void {
    const { figure, seed } = PEOPLE[who];
    if (figure === 'voice') return;
    const body = buildBody(figure, seed), y = this.world.ground(x, z);
    body.group.position.set(x, y, z);
    this.root.add(body.group);
    this.standing.push({ who, body, x, y, z, talk });
  }
  private dismiss(): void {
    if (this.talk && !this.talk.step) this.hush();
    this.standing.forEach((p) => p.body.dispose());
    this.standing.length = 0;
  }
  private toward(x: number, z: number): number { const { eye } = this.world; return Math.atan2(x - eye.x, z - eye.z); }

  /** What Ishenne can be asked at any time: the open tales, a few at once, and how the present one stands. */
  private office(): Talk {
    const line = GREETINGS.find(([when]) => this.meets(when)), hello = line ? (line.slice(1) as string[]) : null, active = this.quest();
    if (!this.save.done.includes('lamps') && !active) return { start: { say: hello ?? 'You can see me. Most people here look at my coat and decide that it is an advertisement.', picks: [['Who are you?', null, 'start lamps'], ['Nice coat.', 'coat'], ['Excuse me.', null]] }, coat: { say: 'It is a shell. It is several shells. I grew them. Thank you.', picks: [['Who are you?', null, 'start lamps'], ['You are welcome.', null]] } };
    if (active) return { start: { say: active.steps[this.save.step].goal ? `You are in the middle of something. Item: ${active.title}. Next: ${active.steps[this.save.step].goal.toLowerCase()}.` : 'You are in the middle of something.', picks: [['I am on my way.', null], ['I want to let it go.', 'drop']] }, drop: { say: 'Then I shall put it back on the shelf. It does not spoil.', picks: [['Put it back.', null, 'quit'], ['No, I will finish it.', null]] } };
    const open = QUESTS.filter((q) => !q.job && this.stateOf(q) === 'open'), page = open.length ? Array.from({ length: Math.min(2, open.length) }, (_, i) => open[(this.asked + i) % open.length]) : [];
    const picks: Talk[string]['picks'] = [...page.map((q) => [`${q.title}?`, q.id] as const), ...(open.length > 2 ? [['What else is on the list?', null, 'more'] as const] : []), ...(this.save.done.includes('regent') && open.length <= 2 ? [['The other Earths.', 'earths'] as const] : []), ['Nothing now, thank you.', null]];
    const talk: Record<string, Talk[string]> = { start: { say: hello!, picks } };
    for (const q of page) talk[q.id] = { say: q.summary, picks: [['Open the door.', null, `start ${q.id}`], ['Something else.', 'start']] };
    this.asked += 2;
    const left = KEPT.filter((w) => this.save.kept[w] !== 'end');
    talk.earths = { say: left.length ? 'Which page?' : 'There are no pages left but yours. I would take care of it.', picks: [...left.slice(0, 3).map((w) => [`${WORLDS[w].name}${this.save.kept[w] === 'rule' ? ', which is mine' : this.save.kept[w] === 'guard' ? ', under guard' : ''}`, w] as const), ['Close the book.', null]] };
    // shortcut: three Earths a visit fill the headset's panel; the book turns by itself each time she is asked.
    if (left.length > 3) talk.earths = { say: 'Which page?', picks: [...Array.from({ length: 3 }, (_, i) => left[(this.asked / 2 + i) % left.length]).map((w) => [WORLDS[w].name, w] as const), ['Close the book.', null]] };
    for (const w of left) talk[w] = { say: `${WORLDS[w].name}. Guard it, rule it, or put it out? I write down whatever is said, so say it clearly.`, picks: [['Guard it.', null, `deed ${w} guard`], ['Rule it.', null, `deed ${w} rule`], ['Put it out.', null, `deed ${w} end`], ['Close the book.', null]] };
    return talk;
  }

  /** One frame of the step in hand. */
  private run(s: Scene, step: Step, elapsed: number, dt: number): void {
    const { eye, sound } = this.world, dx = s.x - eye.x, dz = s.z - eye.z, away = Math.hypot(dx, dz), sign = (text: string, x = s.x, y = s.y, z = s.z, shaft = away > 14, lift = 2.6) => this.beacon.show(away > 25 ? `${text}\n${Math.round(away / 10) * 10} m` : text, x, y, z, eye, shaft, lift);
    s.clock += dt;
    if (step.kind !== 'race' || s.at) this.taken += dt;
    if (step.kind !== 'talk' && step.kind !== 'event' && step.kind !== 'fight' && this.session) this.beacon.hide();
    switch (step.kind) {
      case 'talk': {
        if (s.body) { s.body.group.rotation.y = this.toward(s.x, s.z); s.body.act(elapsed, dt, step.pose ?? (this.session ? 'talk' : 'stand')); }
        // A voice keeps up with whoever hears it.
        if (!s.body) { s.x = eye.x; s.z = eye.z; }
        if (this.session || !s.body) this.beacon.hide(); else sign(PEOPLE[step.who].name, s.x, s.y, s.z, away > 14, 2.75);
        // They speak first, once; walking off and coming back starts it again.
        if (s.body && away > 13) s.spoke = false;
        if (!this.session && !s.spoke && (!s.body || (away < NEAR - 0.5 && this.level(s.y))) && s.clock > (s.body ? 0.3 : 1.2)) this.open(step.who, step.talk, true);
        break;
      }
      case 'door': {
        s.portal!.open(Math.min(1, s.clock / 0.9));
        s.portal!.update(elapsed, dt);
        sign(step.goal, s.x, s.y, s.z, away > 30, 3.9);
        if (s.clock > 1 && away < 1.7 && Math.abs(eye.y - s.y - 1.7) < 2.6) {
          s.clock = -1e9;
          this.world.fade(WORLDS[step.to]?.name ?? 'Home', () => { this.save.world = step.to; this.wear(step.to); this.next(); });
        }
        break;
      }
      case 'reach':
        s.relic?.update(elapsed, dt);
        sign(step.goal, s.x, s.y, s.z, !s.relic, s.relic ? 1.2 : 2.6);
        if (away < 2.6 && Math.abs(eye.y - s.y) < 4) { if (step.relic) this.gain(step.relic); this.next(); }
        break;
      case 'fight': case 'chase': case 'rain': {
        const game = s.fight ?? s.trial!, how = game.update(elapsed, dt), over = game.sign();
        if (over) this.beacon.show(over.text, over.x, over.y, over.z, eye, step.kind === 'chase' && away > 22, 2.7); else this.beacon.hide();
        if (how === 'won') this.next();
        else if (how === 'lost') { sound.playShockwaveSlam(); this.world.fade('Your light goes out. Someone lights it again.', () => this.lay()); this.clearStage(); }
        break;
      }
      case 'race': {
        if (s.at) { if ((s.run[0] = (s.run[0] ?? s.time) - dt) <= 0) { this.world.fade('The minute begins again', () => { const [a] = s.marks; this.world.put(a.x, a.y, a.z); this.lay(); }); this.clearStage(); return; } }
        this.glows.clear();
        for (let i = s.at; i < Math.min(s.marks.length, s.at + 3); i++) { const m = s.marks[i]; this.glows.put(m.x, m.y + Math.sin(elapsed * 2 + i) * 0.2, m.z, i === s.at ? 0.8 : 0.4, '#ffc46b', i === s.at ? 2.4 : 0.8, elapsed); }
        const m = s.marks[s.at];
        this.beacon.show(s.at ? `${Math.ceil(s.run[0])} seconds\n${s.at} of ${s.marks.length}` : step.goal, m.x, m.y - 2, m.z, eye, true, 4);
        if (Math.hypot(m.x - eye.x, m.z - eye.z) < 9 && eye.y - m.y < 45) { sound.playRingChime(s.at); if (++s.at >= s.marks.length) this.next(); }
        break;
      }
      case 'order': this.stitches(s, step, elapsed); if (this.scene === s && !this.session) sign(s.clock < 0 || s.shown < s.run.length ? 'Watch' : `Now touch them\n${s.at} of ${s.run.length}`, s.x, s.y, s.z, false, 3.6); break;
      case 'gather':
        this.glows.clear();
        for (let i = s.marks.length - 1; i >= 0; i--) {
          const m = s.marks[i];
          const wind = step.drift ?? 0, x = m.x + Math.sin(elapsed * 0.5 + m.z) * wind, z = m.z + Math.cos(elapsed * 0.37 + m.x) * wind;
          this.glows.put(x, m.y + Math.sin(elapsed * 1.7 + i) * (0.12 + wind * 0.08), z, 0.22, '#ffd9a0', 2, elapsed + i);
          if (Math.hypot(x - eye.x, z - eye.z) < 2.6 && Math.abs(eye.y - m.y) < 6) { s.marks.splice(i, 1); sound.playRingChime(step.count - s.marks.length); }
        }
        if (!s.marks.length) this.next();
        else { const m = s.marks.reduce((a, b) => (Math.hypot(a.x - eye.x, a.z - eye.z) < Math.hypot(b.x - eye.x, b.z - eye.z) ? a : b)); this.beacon.show(`${step.goal}\n${step.count - s.marks.length} of ${step.count}`, m.x, m.y - 1, m.z, eye, true); }
        break;
      case 'still': {
        const moved = Math.hypot(eye.x - (s.run[0] ?? eye.x), eye.z - (s.run[1] ?? eye.z)) / Math.max(dt, 1e-3), held = away < 3 && moved < 0.6;
        s.run[0] = eye.x; s.run[1] = eye.z;
        s.at = held ? s.at + dt : Math.max(0, s.at - dt * 2);
        this.glows.clear();
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; this.glows.put(s.x + Math.sin(a) * 3, s.y + 0.35, s.z + Math.cos(a) * 3, 0.13, '#ffd9a0', i / 16 < s.at / step.seconds ? 3 : 0.3, a); }
        sign(held ? `${Math.ceil(step.seconds - s.at)}` : step.goal);
        if (s.at >= step.seconds) this.next();
        break;
      }
      case 'event': break;
    }
  }

  /** The stitches: they light in turn, then wait to be touched in the same turn. */
  private stitches(s: Scene, step: Extract<Step, { kind: 'order' }>, elapsed: number): void {
    const { eye, sound } = this.world, beat = Math.floor(s.clock / 0.75), lit = s.clock >= 0 && s.shown < s.run.length && s.clock % 0.75 < 0.5 ? s.run[beat] : -1;
    if (s.clock >= 0 && beat >= s.shown && s.shown < s.run.length) { sound.near(s.marks[s.run[s.shown]].x, s.marks[0].y, s.marks[s.run[s.shown]].z).playRingChime(s.run[s.shown]); s.shown++; }
    this.glows.clear();
    s.marks.forEach((m, i) => this.glows.put(m.x, m.y, m.z, i === s.near ? 0.62 : 0.5, STITCH[i % STITCH.length], i === lit || i === s.near ? 3.2 : 0.5, elapsed * 0.6 + i));
    // Still being shown.
    if (s.clock < s.run.length * 0.75) return;
    let near = -1;
    s.marks.forEach((m, i) => { if (Math.hypot(m.x - eye.x, m.z - eye.z) < 1.9) near = i; });
    if (near !== s.near && near >= 0) this.touch(s, step, near);
    if (this.scene === s) s.near = near;
  }
  private touch(s: Scene, step: Extract<Step, { kind: 'order' }>, mark: number): void {
    const { sound } = this.world, m = s.marks[mark];
    if (mark !== s.run[s.at]) { sound.near(m.x, m.y, m.z).playMetalCrunch(0.4); this.world.buzz(0.4); this.lengthen(s, s.run.length); return; }
    sound.near(m.x, m.y, m.z).playRingChime(mark);
    if (++s.at < s.run.length) return;
    if (s.run.length >= step.length) this.next(); else this.lengthen(s, s.run.length + 1);
  }

  // --- The player's own hand --------------------------------------------------------------------

  /** Whether a click or a trigger throws a spark just now. */
  get armed(): boolean { const step = this.scene && this.quest()?.steps[this.save.step].kind; return !this.session && (step === 'fight' || step === 'order' || step === 'chase' || step === 'rain'); }
  strike(from: THREE.Vector3, dir: THREE.Vector3): void {
    const s = this.scene, step = this.quest()?.steps[this.save.step];
    if (!s || !this.armed) return;
    if (step?.kind === 'order') {
      if (s.clock < s.run.length * 0.75) return;
      let best = -1, least = 1.1;
      s.marks.forEach((m, i) => { const x = m.x - from.x, y = m.y - from.y, z = m.z - from.z, along = x * dir.x + y * dir.y + z * dir.z, off = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)); if (along > 0 && off < least) { least = off; best = i; } });
      if (best >= 0) this.touch(s, step, best);
      return;
    }
    this.sparks.throwAt(from, from.x + dir.x * 50, from.y + dir.y * 50, from.z + dir.z * 50, 48, true);
    this.world.sound.playLaserPulse();
  }
  /** Any blast or bolt of the player's reaches the story's people too. */
  harm(x: number, z: number, reach: number): void { this.scene?.fight?.harm(x, z, Math.min(reach, 16)); }

  /** What each tool does when used on a point in the world. */
  use(kind: StoneKind | 'quiet', aim: THREE.Vector3): void {
    const { world } = this, { sound, eye } = world;
    if (kind === 'quiet' ? this.stones.size < STONES.length : !this.stones.has(kind)) return;
    switch (kind) {
      case 'star': {
        this.shut();
        const near = this.spot(5);
        for (const at of [near, { x: aim.x, y: aim.y, z: aim.z }]) {
          const model = buildPortal(RELICS.star.color, 1.7);
          model.group.position.set(at.x, at.y, at.z);
          model.group.rotation.y = Math.atan2(eye.x - at.x, eye.z - at.z);
          this.root.add(model.group);
          this.portals.push({ model, ...at });
        }
        this.portalRest = 0.6;
        sound.playTeleportWhoosh();
        break;
      }
      case 'glass': if (!world.still()) world.mend(); sound.playFreezeChime(); break;
      case 'seam': if (world.swap(aim.x, aim.y, aim.z)) { world.burst(aim.x, aim.y + 0.6, aim.z, 0.3); sound.playFreezeChime(); } break;
      case 'coal': world.blast(aim.x, aim.y, aim.z); this.harm(aim.x, aim.z, 16); break;
      case 'knot': if (world.follow(aim.x, aim.z)) sound.playRingChime(4); break;
      case 'breath': if (world.raise(aim.x, aim.z)) sound.playRingChime(5); break;
      case 'quiet': this.quiet(); break;
    }
    world.buzz(0.4);
  }

  /** The keeper's hand on the wick: each turn puts another third of the world up in lanterns; the fourth brings everyone home. */
  private quiet(): void {
    const { world } = this, turns = Math.round(this.quieted * 3), to = turns === 3 ? 0 : (turns + 1) / 3, spots = to ? world.crowd(world.eye.x, world.eye.z, 140) : [];
    this.quieted = to;
    this.count();
    if (to) this.lanterns.rise(spots, world.eye.x, world.eye.z, world.ground, Math.ceil(to * 3));
    else this.lanterns.fall();
    world.sound.playShockwaveSlam();
    this.glove?.model.group.removeFromParent(); this.glove?.model.dispose();
    const model = buildOrreryGlove();
    model.setStones(this.stones);
    model.group.scale.setScalar(2.2);
    this.root.add(model.group);
    this.glove = { model, left: 3 };
  }
  private updateGlove(elapsed: number, dt: number): void {
    const { glove } = this;
    if (!glove) return;
    const { eye } = this.world, a = this.world.facing(), t = 3 - (glove.left -= dt);
    if (glove.left <= 0) { glove.model.group.removeFromParent(); glove.model.dispose(); this.glove = null; return; }
    glove.model.group.position.set(eye.x - Math.sin(a) * 1.5 - Math.cos(a) * 0.35, eye.y - 0.35 - Math.max(0, t - 2.4), eye.z - Math.cos(a) * 1.5 + Math.sin(a) * 0.35);
    glove.model.group.rotation.set(1.1, a, 0, 'YXZ');
    const shut = Math.min(1, t / 0.5);
    glove.model.clench(this.quieted ? shut : 1 - shut);
    glove.model.update(elapsed, dt);
  }

  private shut(): void { for (const p of this.portals) { p.model.group.removeFromParent(); p.model.dispose(); } this.portals.length = 0; }
  /** The two tears of the Waystar: in at one, out at the other. */
  private updateTears(elapsed: number, dt: number): void {
    if (!this.portals.length) return;
    this.portalRest -= dt;
    const { eye } = this.world;
    for (let i = 0; i < 2; i++) {
      const p = this.portals[i], out = this.portals[1 - i];
      p.model.update(elapsed, dt);
      if (this.portalRest > 0 || Math.hypot(p.x - eye.x, p.z - eye.z) > 1.5 || Math.abs(eye.y - p.y - 1.7) > 2.4) continue;
      this.portalRest = 1.5;
      const yaw = out.model.group.rotation.y;
      this.world.put(out.x + Math.sin(yaw) * 2.6, out.y, out.z + Math.cos(yaw) * 2.6);
      this.world.sound.playTeleportWhoosh();
      break;
    }
    if (this.world.where().on === null) this.shut();
  }

  /** What is known of a relic in hand. */
  about(kind: StoneKind): string { return RELIC_LORE[kind]; }

  dispose(): void {
    this.hush(); this.clearStage(); this.dismiss(); this.shut();
    this.glove?.model.dispose();
    this.beacon.dispose(); this.glows.dispose(); this.lights.dispose(); this.sparks.glows.dispose(); this.cheer.dispose(); this.lanterns.dispose();
    this.world.scene.remove(this.root);
  }
}

const STITCH = ['#ff9ad8', '#7fe8ff', '#ffd27a', '#9dff9a', '#c9b4ff', '#ff8a5a'];

const PELL: Talk = {
  start: { say: ['I have looked inside one of your parking meters. It is lonely work.', 'Somebody sold me a bridge. I have the receipt. It is that one, over there.', 'Warning of the week: if a door is already open, ask who opened it.', 'I fixed your bus stop. It was not broken. Now it is excellent.', 'I tried a pigeon for conversation. All opinion, no evidence.'], picks: [['Stay close, Pell.', null], ['How do you like Earth?', 'earth']] },
  earth: { say: ['Everything has a lid. I have never been so happy.', 'Too much sky, very good chips.', 'You throw away the best parts of everything and call it a bin.'], picks: [['See you, Pell.', null]] },
};

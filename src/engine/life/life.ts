import * as THREE from 'three';
import type { ActiveInterior, NearNpcInfo, NpcDialogueSession } from '../../types';
import { Beacon, Glows } from '../story/stage';
import type { QuestView, StoryWorld } from '../story/types';
import { CARS, dollars, Garage, isHome, Ledger, MOST_CARS, type CarSpec, type Home, type NewsKind, type OwnedCar, type Spot } from './ledger';
import { gossip, headline, landmarkAt, paintHoardings, sights } from './news';
import { ParkedCars } from './parked';
import { REMARKS } from '../smallTalk';

export interface Door extends Spot { type: ActiveInterior; label: string; seed: number }
/** What the menus and both displays show. */
export interface LifeView { money: number; fine: number; note: string | null; breaking: string | null; job: string | null }

/** What everyday life may ask of the engine. */
export interface LifeWorld extends Pick<StoryWorld, 'scene' | 'eye' | 'sound' | 'free' | 'ground' | 'where' | 'show' | 'fade' | 'buzz'> {
  /** Somebody else has the player's ear. */
  busy(): boolean;
  /** Powers that no police officer cares to discuss. */
  god(): boolean;
  night(): boolean;
  doors(): Door[];
  enter(door: Door): void;
  /** Room for `count` cars at the kerb outside a door. */
  kerb(door: Spot, count: number): Spot[];
  /** Whether anybody in the street saw it. */
  witnessed(x: number, z: number): boolean;
  report(x: number, z: number, severity: number): void;
  /** Whether a patrol car stands beside the player, and whether the police are still looking at all. */
  police(): { near: boolean; looking: boolean };
  panic(x: number, z: number, reach: number): void;
  sleep(): void;
  travel(to: Spot): void;
  /** Has one person of the crowd walk after the player and nobody else; null lets them go. */
  bring(npc: number | null): void;
  city(): { root: THREE.Object3D; hub: string; x: number; z: number; known?: string } | null;
  /** Vehicles wrecked since the world was built. */
  wrecked(): number;
}

type Pick4 = readonly [label: string, act: () => void];
interface Job { kind: 'parcel' | 'lost' | 'ride' | 'sight'; /** How near is near enough. */ reach?: number; what: string; who: string; at: Spot; back: Spot | null; goal: string; pay: number; until: number; npc: number }

const STAFF: Partial<Record<ActiveInterior, string>> = { shop: 'Behind the till', cafe: 'Barista', 'tech-store': 'Shop floor', supermarket: 'On the tills', arcade: 'Prize counter', hotel: 'Reception', bank: 'Cashier', mall: 'Information desk', cinema: 'Box office', hospital: 'Reception', museum: 'Ticket desk', library: 'Librarian' };
const NO_TILL = new Set<ActiveInterior>(['hospital', 'museum', 'library']);
const SHUT_AT_NIGHT = new Set<ActiveInterior>(['shop', 'tech-store', 'bank', 'library', 'school']);
const PARCELS = ['a cake', 'a box marked "not a cake"', 'three umbrellas', 'a sleeping cat', 'a very small piano', 'somebody’s sourdough'];
const THANKS = ['The cake arrived round. Nobody expected that.', 'It was a cake.', 'It has started to rain, somewhere.', 'The cat is awake and has opinions.', 'It is in tune.', 'It is alive, and they are delighted.'];
const LOST = ['wedding ring', 'left glove', 'front-door key', 'lucky coin', 'only good pen'];
const CELL = 45;
const cellOf = (v: number): number => Math.floor(v / CELL);
const chance = (a: number, b: number, n = 0): number => { const h = Math.sin(a * 127.1 + b * 311.7 + n * 74.7) * 43758.5453; return h - Math.floor(h); };
const some = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** Money, a home, cars, small jobs, and a town that notices. */
export class Life {
  readonly ledger: Ledger;
  readonly garage: Garage;
  /** Somebody or something to speak to, beside the crowd's own people. */
  company: NearNpcInfo | null = null;
  view: LifeView;
  private session: NpcDialogueSession | null = null;
  private picks: readonly Pick4[] = [];
  private readonly spoke = new THREE.Vector3();
  private spokeIn: ActiveInterior = 'none';
  private inside: { type: ActiveInterior; door: Door | null; broken: boolean } | null = null;
  private entering: { key: string; broken: boolean } | null = null;
  /** Tills and drawers already emptied, with the time. */
  private readonly emptied = new Map<string, number>();
  private job: Job | null = null;
  private readonly beacon = new Beacon();
  private readonly notes = new Glows(new THREE.BoxGeometry(0.36, 0.05, 0.18), 12);
  private readonly cash: Array<{ key: string; x: number; y: number; z: number; worth: number }> = [];
  private readonly spots = new Map<string, { x: number; y: number; z: number } | null>();
  private readonly taken = new Set<string>();
  private readonly parked = new ParkedCars();
  private parkedFor = '';
  private scan = 0;
  private note: string | null = null;
  private noteLeft = 0;
  private breaking: string | null = null;
  private breakLeft = 0;
  private readonly press: Array<{ wait: number; line: string }> = [];
  private readonly fallen: Array<{ x: number; z: number }> = [];
  private readonly spree: number[] = [];
  private wrecks = 0;
  private wreckAt = 0;
  private hub: string | null = null;
  private officerRest = 0;
  /** Whoever walks beside the player for the pleasure of it. */
  companion: { name: string; npc: number; voice: number; rest: number } | null = null;
  walkWith(name: string, npc: number | null, voice = 0): void { this.world.bring(npc); this.companion = npc === null ? null : { name, npc, voice, rest: 9 }; }

  constructor(private readonly world: LifeWorld, store: { get(key: string): string | null; set(key: string, text: string): void }) {
    this.ledger = new Ledger(store);
    this.garage = new Garage(this.ledger, () => world.where().place);
    this.garage.onChange = () => { this.parkedFor = ''; };
    world.scene.add(this.beacon.group);
    world.scene.add(this.notes.mesh);
    world.scene.add(this.parked.mesh);
    this.view = this.look();
  }

  // --- For the engine -----------------------------------------------------------------------

  get speaking(): boolean { return this.session !== null; }
  /** Where the game should start, if the player has said so. */
  get start(): Spot | null { return this.ledger.save.spawn; }

  /** What a door says for itself: whose it is, what it costs, whether it is shut. */
  sign(door: Door): string | null {
    if (isHome(door.type)) {
      const mine = this.ledger.homeAt(keyOf(door));
      return mine ? (mine.how === 'bought' ? 'your home' : 'yours, more or less') : `for sale, ${dollars(this.price(door))}`;
    }
    return this.shut(door) ? 'closed until morning' : null;
  }
  /** Whether the player may simply walk in. If not, the door has something to say first. */
  mayEnter(door: Door): boolean {
    const key = keyOf(door);
    if (this.entering?.key === key || this.ledger.homeAt(key)) return true;
    const home = isHome(door.type);
    if (!home && !this.shut(door)) return true;
    if (this.session) return false;
    if (home) {
      const price = this.price(door);
      this.say(door.label, `For sale, ${dollars(price)}`, some(['Two rooms, one previous owner, no questions about the smell of soup.', 'The agent has left the key under a mat that says "NOT HERE".', 'Quiet neighbours. Good light. The last people left in a hurry, but smiling.']), [
        [`Buy it for ${dollars(price)}`, () => this.buy(door)],
        ['Have a look round first', () => this.go(door, false)],
        ['Force the lock', () => this.force(door, 'The lock gives up at once. It was never a very committed lock.')],
        ['Not today', () => {}],
      ]);
    } else this.say(door.label, 'Closed', 'The lights are off and the sign is turned round. They open in the morning, like sensible people.', [['Force the lock', () => this.force(door, 'You are in. It is much bigger in the dark.')], ['Come back tomorrow', () => {}]]);
    return false;
  }
  entered(type: ActiveInterior, door: Door | null): void {
    this.inside = { type, door, broken: Boolean(door && this.entering?.broken && this.entering.key === keyOf(door)) };
    this.entering = null;
    this.hush();
  }
  left(): void { this.inside = null; this.hush(); }
  /** Speaks to whoever is nearest. */
  greet(): boolean {
    if (!this.company) return false;
    if (this.inside) this.indoors(this.inside);
    return this.speaking;
  }
  choose(id: string): void {
    const pick = this.picks[Number(id)], was = this.session;
    if (!pick || !was) return;
    pick[1]();
    if (this.session === was) this.hush();
  }
  hush(): void {
    if (!this.session) return;
    this.session = null;
    this.picks = [];
    if (!this.world.busy()) this.world.show(null);
  }

  /** The menu's page about all this. */
  list(): QuestView[] {
    const { save } = this.ledger, { job } = this, on = this.world.where().on, views: QuestView[] = [];
    if (job) views.push({ id: 'life:job', title: `${job.what[0].toUpperCase()}${job.what.slice(1)}, for ${job.who}`, summary: job.goal, state: 'active', objective: `${job.goal}. Pays ${dollars(job.pay)}, more if quick.` });
    views.push({ id: 'life:wallet', title: `Wallet: ${dollars(save.money)}`, summary: `${save.jobs} job${save.jobs === 1 ? '' : 's'} done. ${job ? 'One thing at a time.' : 'People in the street and behind counters often need something carried, found or brought home. Ask them.'}${save.fine ? ` The police would like ${dollars(save.fine)} from you.` : ''}`, state: 'done', verb: save.fine ? 'Wanted' : 'Saved' });
    if (on === 'earth') views.push({ id: 'life:here', title: 'Start from this spot', summary: save.spawn ? `The game now starts at: ${save.spawn.place}.` : 'The game starts wherever you stand now, the next time you open it.', state: 'open', verb: 'Set' });
    for (const h of save.homes) views.push({ id: `life:home:${h.key}`, title: h.label, summary: `${h.how === 'bought' ? `Bought for ${dollars(h.price)}` : 'You simply live here'}, ${h.place}.${save.home === h.key ? ' You start here, and your cars stand outside.' : ''}`, state: 'open', verb: 'Go there' });
    if (save.spawn) views.push({ id: 'life:nospawn', title: 'Start over the city again', summary: 'Forgets the saved starting place. Homes and cars stay yours.', state: 'open', verb: 'Forget' });
    if (save.cars.length) views.push({ id: 'life:cars', title: `${save.cars.length} car${save.cars.length === 1 ? '' : 's'}`, summary: save.cars.map((c) => `${c.name}${c.stolen ? ' (not from a shop)' : ''}`).join(', ') + (save.home ? '. Parked at home.' : '. They need somewhere to stand: get a home.'), state: 'done', verb: 'Yours' });
    for (const n of [...save.news].reverse().slice(0, 4)) views.push({ id: `life:news:${n.at}`, title: 'In the news', summary: n.line, state: 'done', verb: n.place });
    return views;
  }
  act(act: 'start' | 'drop' | 'choose', id: string): void {
    const { world, ledger } = this;
    if (id === 'life:job' && act === 'drop') this.drop('Job handed back.');
    else if (id === 'life:here' && world.where().on === 'earth') {
      const { x, z } = world.eye;
      ledger.setSpawn({ x, y: world.ground(x, z), z, yaw: 0, place: world.where().place });
      this.tell('The game will start here from now on.');
    } else if (id === 'life:nospawn') { ledger.setSpawn(null); this.tell('Starting place forgotten.'); }
    else if (id.startsWith('life:home:')) { const h = ledger.homeAt(id.slice(10)); if (h) { ledger.liveAt(h.key); world.travel(ledger.save.spawn!); } }
  }

  /** What somebody in the street has to say about the news, if there is any here. */
  talkOfTheTown(): [string, string] | null { const n = this.ledger.recent(this.world.where().place); return n.length ? gossip(n[n.length - 1]) : null; }
  get jobless(): boolean { return this.job === null; }
  /** Money pressed into the player's hand. */
  gift(amount: number, why: string): void { this.pay(amount, why); }
  /** Money taken from somebody in the street, who will not keep it to themselves. */
  mug(amount: number): void {
    const { x, z } = this.world.eye, seen = this.crime(x, z, 0.22, 90);
    this.pay(amount, seen ? 'Somebody is already on the telephone.' : 'Nobody saw. You did, though.');
    this.world.panic(x, z, 14);
  }
  /** A light over something worth seeing, for a player with nothing else to do. */
  show(): void {
    const { world } = this, { eye } = world, city = world.city();
    if (!city || this.job) return;
    const seen = sights(city.hub, city.known).map(([name, x, z, reach]) => ({ name, x: x + city.x, z: z + city.z, reach, far: Math.hypot(x + city.x - eye.x, z + city.z - eye.z) })).filter((s) => s.far > s.reach + 30);
    if (!seen.length) return;
    const { name, x, z, reach, far } = some(seen);
    this.take({ kind: 'sight', what: name, who: 'yourself', at: { x, y: world.ground(x, z), z, yaw: 0 }, back: null, goal: `Go and see ${name}`, pay: 15, until: this.ledger.save.clock + far / 4, npc: -1, reach });
  }

  // --- Crime --------------------------------------------------------------------------------

  /** Something against the law. Only what somebody sees has consequences. Says whether anybody did. */
  crime(x: number, z: number, severity: number, fine: number, sure = false): boolean {
    if (!sure && !this.world.witnessed(x, z)) return false;
    const { save } = this.ledger;
    // The police take a town that has had enough more seriously.
    this.world.report(x, z, severity * (this.ledger.recent(this.world.where().place).some((n) => n.kind === 'crime') ? 1.6 : 1));
    save.fine += fine;
    this.ledger.keep();
    this.seen();
    return true;
  }
  /** One more thing somebody will tell the police about; many in a short time are a spree. */
  seen(): void {
    const { clock } = this.ledger.save, { spree } = this;
    if (spree.length && clock - spree[spree.length - 1] < 2) return;
    spree.push(clock);
    while (clock - spree[0] > 90) spree.shift();
    if (spree.length >= 8) { spree.length = 0; this.report('crime', 'a crime spree'); }
  }
  /** For whoever drives: the car is the player's now, and if it was seen, a matter for the police. */
  stealCar(spec: CarSpec): OwnedCar | null {
    const car = this.garage.steal(spec), { eye } = this.world;
    if (car) this.tell(this.crime(spec.x ?? eye.x, spec.z ?? eye.z, 0.18, 250) ? 'Somebody saw you take it.' : 'Nobody saw. It is yours, in a manner of speaking.');
    return car;
  }

  // --- News ---------------------------------------------------------------------------------

  /** Something worth a headline. Told again within a few minutes, it is no longer news. */
  report(kind: NewsKind, what: string, place = this.world.where().place): void {
    const { save } = this.ledger;
    if (save.news.some((n) => n.kind === kind && n.what === what && n.place === place && save.clock - n.at < 300)) return;
    const line = headline(kind, what, place, save.made++);
    save.news.push({ kind, what, place, line, at: save.clock });
    save.news = save.news.slice(-8);
    this.ledger.keep();
    this.press.push({ wait: 3.5, line });
  }
  /** A building has come to rest on the ground. */
  fell(x: number, z: number, volume: number): void {
    const city = this.world.city();
    if (!city || volume < 60) return;
    const name = landmarkAt(city.hub, x - city.x, z - city.z, city.known);
    if (name) this.report('landmark', name);
    if (this.fallen.some((f) => Math.hypot(f.x - x, f.z - z) < 14)) return;
    this.fallen.push({ x, z });
    if ([6, 20, 60].includes(this.fallen.length)) this.report('ruins', ['six', 'twenty', 'sixty'][[6, 20, 60].indexOf(this.fallen.length)]);
  }
  /** Everything has been put back. The papers have not forgotten. */
  mended(): void { this.fallen.length = 0; this.wrecks = this.world.wrecked(); }

  // --- Every frame --------------------------------------------------------------------------

  update(dt: number): void {
    const { eye } = this.world;
    if ((this.scan += dt) > 0.4) { this.lookAbout(this.scan); this.scan = 0; }
    for (let i = 0; i < this.cash.length; i++) {
      const c = this.cash[i];
      if (Math.abs(c.x - eye.x) > 1.9 || Math.abs(c.z - eye.z) > 1.9 || Math.abs(eye.y - c.y) > 3.5) continue;
      this.taken.add(c.key);
      this.cash.splice(i, 1);
      this.lay();
      this.pay(c.worth, c.worth > 40 ? 'Somebody will be sorry about that.' : 'Finders, keepers.');
      break;
    }
    if (this.job) this.run(this.job);
  }

  /** A few times a second: who is about, what lies about, and what the papers say. */
  private lookAbout(dt: number): void {
    const { world, ledger } = this, { eye } = world, { save } = ledger, here = world.where(), out = here.on === 'earth';
    save.clock += dt;
    if (this.session && ((this.world.busy()) || (this.inside?.type ?? 'none') !== this.spokeIn || this.spoke.distanceTo(eye) > 7)) this.hush();
    if ((this.noteLeft -= dt) <= 0) this.note = null;
    if ((this.breakLeft -= dt) <= 0) this.breaking = null;
    for (const p of this.press) p.wait -= dt;
    if (!this.breaking && this.press[0]?.wait <= 0) {
      const { line } = this.press.shift()!, city = world.city();
      this.breaking = line;
      this.breakLeft = 9;
      world.sound.playRingChime(2);
      if (city) paintHoardings(city.root, line);
    }
    this.company = this.inside && here.on === 'inside' && !this.session ? this.host(this.inside) : null;
    if (here.hub !== this.hub) {
      this.hub = here.hub;
      this.spots.clear();
      this.fallen.length = 0;
      this.parkedFor = '';
      const city = world.city(), last = city && ledger.recent(here.place).pop();
      if (city && last) paintHoardings(city.root, last.line);
      if (this.job) this.drop('Too far away for that job now.');
    }
    this.scatter(out);
    this.park(out);
    const wrecked = world.wrecked();
    if (save.clock - this.wreckAt > 25 || wrecked < this.wrecks) { this.wreckAt = save.clock; this.wrecks = wrecked; }
    else if (wrecked - this.wrecks >= 6) { this.report('crash', String(wrecked - this.wrecks)); this.wreckAt = -1e9; }
    if (save.fine > 0) {
      const { near, looking } = world.police();
      this.officerRest -= dt;
      // Given time and nothing new, the file ends up under other files.
      if (!looking) save.fine = Math.max(0, save.fine - dt * 0.4);
      if (near && out && !world.god() && !this.session && !world.busy() && this.officerRest <= 0) this.officer();
    }
    if (this.companion && !out) this.walkWith('', null);
    if (this.companion && !this.session && !world.busy() && (this.companion.rest -= dt) <= 0) {
      const line = some(REMARKS);
      this.companion.rest = 24 + Math.random() * 20;
      this.tell(`${this.companion.name}: ${line}`);
      world.sound.speak(line, this.companion.voice);
    }
    this.view = this.look();
  }
  private look(): LifeView { const { money, fine } = this.ledger.save; return { money, fine: Math.ceil(fine), note: this.note, breaking: this.breaking, job: this.job?.goal ?? null }; }

  private tell(text: string): void { this.note = text; this.noteLeft = 4.5; this.view = this.look(); }
  private pay(amount: number, why: string): void { this.ledger.earn(amount); this.paid(amount, why); }
  /** Says what came in, once it is in the wallet. */
  private paid(amount: number, why: string): void {
    this.world.sound.playRingChime(5);
    this.world.buzz(0.4);
    this.tell(`+${dollars(amount)}  ${why}`);
  }

  // --- Talk ---------------------------------------------------------------------------------

  private say(name: string, role: string, line: string, picks: readonly Pick4[]): void {
    this.picks = picks;
    this.spoke.copy(this.world.eye);
    this.spokeIn = this.inside?.type ?? 'none';
    this.company = null;
    this.session = {
      npcId: -1, name, occupation: role, mood: 'chatting', cityLabel: this.world.where().place, line, history: [{ speaker: 'npc', text: line }], canEnd: true,
      choices: picks.map(([label], i) => ({ id: String(i), label, tone: i === picks.length - 1 ? 'goodbye' : 'curious' })),
    };
    this.world.show(this.session);
  }

  private host({ type, door, broken }: NonNullable<Life['inside']>): NearNpcInfo | null {
    const at = (name: string, occupation: string): NearNpcInfo => ({ npcId: -1, name, occupation, distance: 1, mood: 'chatting', wasBumped: false });
    if (isHome(type)) return door && at(door.label, this.ledger.homeAt(keyOf(door)) ? 'Home' : broken ? 'Nobody is in' : `For sale, ${dollars(this.price(door))}`);
    const role = STAFF[type];
    if (!role) return null;
    return broken || (door && this.shut(door)) ? at('The empty shop', 'Nobody is in') : this.dealer() ? at('The car dealer', 'Cars, bought and sold') : at('The person on duty', role);
  }
  private dealer(): boolean { return /dealership/i.test(this.inside?.door?.label ?? ''); }

  private indoors(place: NonNullable<Life['inside']>): void {
    const { type, door, broken } = place;
    if (isHome(type)) {
      if (!door) return;
      const mine = this.ledger.homeAt(keyOf(door)), price = this.price(door);
      if (mine) this.athome(mine, price);
      else if (broken) this.say(door.label, 'Nobody is in', 'Three weeks of post behind the door, and a plant that has seen things. Whoever lives here is not coming back soon.', [
        ['Move in. Who would know?', () => { this.tell(this.ledger.squat(this.deed(door, price)) ? 'Home. You start here from now on. Water the plant.' : 'You have enough homes.'); this.parkedFor = ''; }],
        ['Go through the drawers', () => this.empty(door, 20, 140, false)],
        ['Leave everything as it was', () => {}],
      ]);
      else this.say(door.label, `For sale, ${dollars(price)}`, 'Take your time. Try the chairs. The agent is outside, pretending to be on the telephone.', [[`Buy it for ${dollars(price)}`, () => this.buy(door)], ['Keep looking', () => {}]]);
      return;
    }
    const role = STAFF[type]!, name = this.dealer() ? 'The car dealer' : 'The person on duty';
    if (broken || (door && this.shut(door))) { this.say('The empty shop', 'Nobody is in', 'It is dark. The till is not.', [['Empty the till', () => this.empty(door, 60, type === 'bank' ? 1800 : 320, false)], ['Leave it alone', () => {}]]); return; }
    if (this.dealer()) { this.deal(0); return; }
    this.say(name, role, some(['Hello. If you are only here for the warmth, that is fine too.', 'What can I do for you?', 'Take a basket. Or do not, I am not your mother.']), [
      ...(this.job ? [] : [['Any work going?', () => this.offer('the shop', -1, true)] as const]),
      ...(NO_TILL.has(type) ? [] : [['Empty the till. Now.', () => this.empty(door, 120, type === 'bank' ? 1800 : 480, true)] as const]),
      ['Only looking, thank you', () => {}],
    ]);
  }

  private athome(home: Home, price: number): void {
    const { ledger, world } = this, start = ledger.save.home === home.key;
    this.say(home.label, 'Home', home.how === 'bought' ? 'Everything is where you left it, which is the point of the whole arrangement.' : 'Still nobody. The plant looks better.', [
      ['Lie down for a while', () => { world.sleep(); this.tell('You slept. The day has moved on without you.'); }],
      ...(start ? [] : [['Live here from now on', () => { ledger.liveAt(home.key); this.parkedFor = ''; this.tell('You start here from now on.'); }] as const]),
      home.how === 'bought' ? [`Sell it for ${dollars(home.price * 0.85)}`, () => { this.paid(ledger.leaveHome(home.key), 'Sold. The new people hate the curtains.'); this.parkedFor = ''; }]
        : [`Buy it properly, ${dollars(price)}`, () => { if (this.inside?.door) this.buy(this.inside.door); }],
      ['Just being at home', () => {}],
    ]);
  }

  // --- Doors --------------------------------------------------------------------------------

  private shut(door: Door): boolean { return SHUT_AT_NIGHT.has(door.type) && this.world.night() && !/petrol|24|farmers|food truck|dealership/i.test(door.label); }
  private price(door: Door): number { return this.ledger.homePrice(door.type, door.seed, this.world.where().place); }
  private deed(door: Door, price: number): Omit<Home, 'how'> { const { x, y, z, yaw, label, type, seed } = door; return { x, y, z, yaw, label, type, seed, price, key: keyOf(door), place: this.world.where().place }; }
  private buy(door: Door): void {
    const price = this.price(door);
    if (!this.ledger.buyHome(this.deed(door, price))) { this.tell(this.ledger.money < price ? `You have ${dollars(this.ledger.money)}. The agent looks at your shoes.` : 'You have enough homes.'); return; }
    this.parkedFor = '';
    this.world.sound.playRingChime(6);
    this.tell('It is yours. You start here from now on.');
  }
  private go(door: Door, broken: boolean): void { this.entering = { key: keyOf(door), broken }; this.world.enter(door); }
  private force(door: Door, line: string): void {
    const seen = this.crime(door.x, door.z, 0.14, 120);
    this.world.sound.near(door.x, door.y + 1, door.z).playMetalCrunch(0.3);
    this.tell(seen ? 'Somebody across the street is on the telephone.' : line);
    this.go(door, true);
  }
  /** Takes what is in a till or a drawer. With somebody standing behind it, they do not keep it to themselves. */
  private empty(door: Door | null, least: number, most: number, staffed: boolean): void {
    const { eye } = this.world, { clock } = this.ledger.save, key = door ? keyOf(door) : 'somewhere', x = door?.x ?? eye.x, z = door?.z ?? eye.z;
    if (clock - (this.emptied.get(key) ?? -1e9) < 900) { this.tell('Empty. Somebody has been here already. You, for instance.'); return; }
    this.emptied.set(key, clock);
    const got = Math.round(least + Math.random() * (most - least)), seen = this.crime(x, z, staffed ? 0.35 : 0.14, got * 1.5, staffed);
    this.pay(got, seen ? 'The police have been told.' : 'Nobody saw a thing.');
    if (staffed) this.world.panic(x, z, 30);
  }
  private officer(): void {
    const { save } = this.ledger, fine = Math.ceil(save.fine), can = Math.min(fine, save.money);
    this.officerRest = 25;
    this.say('The officer', 'Police', `(An officer jogs over from the car.) We have had calls about somebody of your general shape. That comes to ${dollars(fine)}, or a long conversation at the station.`, [
      [can < fine ? `Pay what you have, ${dollars(can)}` : `Pay the ${dollars(fine)}`, () => { this.ledger.spend(can); save.fine = 0; this.ledger.keep(); this.tell('Paid. You get a receipt and a look.'); }],
      ['It was somebody else', () => { if (Math.random() < 0.4) { save.fine = 0; this.tell('It works. You must have that sort of face.'); } else { save.fine *= 1.3; this.tell('The officer writes something down, slowly.'); } }],
      ['Look, behind you! (run)', () => { const { x, z } = this.world.eye; this.crime(x, z, 0.3, 100, true); this.tell('They looked. Go!'); }],
    ]);
  }

  // --- Cars ---------------------------------------------------------------------------------

  private deal(page: number): void {
    const { garage } = this, two = [0, 1].map((i) => CARS[(page * 2 + i) % CARS.length]), mine = garage.list();
    this.say('The car dealer', `${CARS.length} on the floor`, page ? 'This one was owned by a librarian. This one was owned by a man who said he was a librarian.' : 'Welcome! Kick the tyres, they like it. Everything is parked at your home the moment you sign.', [
      ...two.map((m) => [`${m.name}, ${dollars(garage.priceOf(m))}`, () => {
        if (garage.list().length >= MOST_CARS) this.tell('That is enough cars for one person.');
        else if (garage.buy(m.id)) { this.world.sound.playRingChime(6); this.tell(this.ledger.home ? `The ${m.name} is parked outside your home.` : `The ${m.name} is yours. Get a home, so it has somewhere to stand.`); }
        else this.tell(`You have ${dollars(this.ledger.money)}. The dealer remembers another customer.`);
      }] as const),
      mine.length ? ['I have one to sell', () => this.trade(0)] : ['Show me others', () => this.deal(page + 1)],
      mine.length ? ['Show me others', () => this.deal(page + 1)] : ['Only dreaming', () => {}],
    ]);
  }
  private trade(from: number): void {
    const { garage } = this, mine = garage.list(), shown = mine.slice(from, from + 2);
    this.say('The car dealer', 'Buying', shown.some((c) => c.stolen) ? 'No papers? Then I have no questions, and also less money.' : 'Lovely. I will be honest with you, briefly.', [
      ...shown.map((c) => [`${c.name}${c.stolen ? ', no papers' : ''}: ${dollars(garage.worth(c))}`, () => this.paid(garage.sell(c.id), 'Sold.')] as const),
      ...(mine.length > from + 2 ? [['Another one', () => this.trade(from + 2)] as const] : []),
      ['I will keep them', () => {}],
    ]);
  }
  private park(out: boolean): void {
    const { home } = this.ledger, { eye } = this.world;
    this.parked.mesh.visible = false;
    if (!home || !out || Math.hypot(home.x - eye.x, home.z - eye.z) > 260) return;
    const cars = this.garage.parked().slice(0, 6), wanted = `${home.key}/${cars.length}`;
    if (wanted !== this.parkedFor) { this.parkedFor = wanted; this.standing = this.world.kerb(home, cars.length).map((at, i) => ({ car: cars[i], at })); this.parked.show(this.standing); }
    this.parked.mesh.visible = this.standing.length > 0;
  }
  /** Where each car stands at home, while the player is near enough for it to matter. */
  standing: Array<{ car: OwnedCar; at: Spot }> = [];

  // --- Money lying about --------------------------------------------------------------------

  private scatter(out: boolean): void {
    const { world, cash } = this, { eye } = world;
    cash.length = 0;
    if (out && eye.y - world.ground(eye.x, eye.z) < 40) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      const cx = cellOf(eye.x) + i, cz = cellOf(eye.z) + k, key = `${cx},${cz}`;
      if (chance(cx, cz) > 0.3 || this.taken.has(key)) continue;
      let at = this.spots.get(key);
      if (at === undefined) {
        at = null;
        for (let n = 1; n < 7 && !at; n++) { const x = (cx + chance(cx, cz, n)) * CELL, z = (cz + chance(cx, cz, n + 9)) * CELL; if (world.free(x, z)) at = { x, y: world.ground(x, z) + 0.05, z }; }
        if (this.spots.size > 300) this.spots.clear();
        this.spots.set(key, at);
      }
      if (at) cash.push({ key, ...at, worth: chance(cx, cz, 30) > 0.93 ? 50 : 5 + Math.floor(chance(cx, cz, 31) * 4) * 5 });
    }
    this.lay();
  }
  private lay(): void { this.notes.clear(); for (const c of this.cash) this.notes.put(c.x, c.y, c.z, 1, c.worth > 40 ? '#e8c65a' : '#7fd08a', 1, c.x); }

  // --- Jobs ---------------------------------------------------------------------------------

  /** Somebody has something for the player to do. */
  offer(who: string, npc: number, indoors = false): void {
    const { world } = this, { eye } = world, from: Spot = this.inside?.door ?? { x: eye.x, y: world.ground(eye.x, eye.z), z: eye.z, yaw: 0 };
    const kind = indoors ? 'parcel' : some(['parcel', 'lost', 'ride'] as const), role = indoors ? 'Has a job for you' : 'Needs a hand';
    if (kind === 'lost') {
      const what = some(LOST);
      let at: Spot | null = null;
      for (let n = 0; n < 40 && !at; n++) { const a = Math.random() * 6.283, r = 50 + Math.random() * 110, x = from.x + Math.sin(a) * r, z = from.z + Math.cos(a) * r; if (world.free(x, z)) at = { x, y: world.ground(x, z), z, yaw: 0 }; }
      if (at) {
        const far = Math.hypot(at.x - from.x, at.z - from.z), spot = at, pay = this.fee(far * 2);
        this.say(who, role, `I have lost my ${what}. I had it, then I did not, and there was a walk in between. ${dollars(pay)} if you bring it back to this very spot.`, [['I will find it', () => this.take({ kind, what: `the ${what}`, who, at: spot, back: from, goal: `Find the ${what}`, pay, npc: -1, until: this.ledger.save.clock + far })], ['Good luck with that', () => {}]]);
        return;
      }
    }
    const doors = world.doors().filter((d) => { const r = Math.hypot(d.x - from.x, d.z - from.z); return r > 110 && r < 800 && d.y < from.y + 12; });
    if (!doors.length) { this.say(who, role, 'I did have something, but it is much too far from anywhere. Ask me again in town.', [['Another time', () => {}]]); return; }
    const to = some(doors), far = Math.hypot(to.x - from.x, to.z - from.z), pay = this.fee(far), until = this.ledger.save.clock + far / 4;
    if (kind === 'ride') this.say(who, role, `I have to be at ${to.label} and I am hopeless with maps. Take me there and it is ${dollars(pay)}. I will keep up. I do step classes.`, [['Follow me', () => { this.walkWith('', null); this.world.bring(npc); this.take({ kind, what: 'a guide', who, at: to, back: null, goal: `Bring ${who.split(' ')[0]} to ${to.label}`, pay, npc, until }); }], ['I am lost myself', () => {}]]);
    else {
      const what = some(PARCELS);
      this.say(who, role, `Could you take ${what} to ${to.label}? ${dollars(pay)}, and a bit on top if you hurry. Do not shake it.`, [['Give it here', () => this.take({ kind: 'parcel', what, who, at: to, back: null, goal: `Take ${what} to ${to.label}`, pay, npc: -1, until })], ['Not today', () => {}]]);
    }
  }
  private fee(far: number): number { return Math.round((60 + far * 0.35) / 5) * 5; }
  private take(job: Job): void { if (this.job) this.drop(''); this.job = job; this.world.sound.playRingChime(3); this.tell(job.goal); }
  private drop(why: string): void { if (this.job?.kind === 'ride') this.world.bring(null); this.job = null; this.beacon.hide(); if (why) this.tell(why); }
  private run(job: Job): void {
    const { eye, where } = this.world, { at } = job;
    if (this.inside || where().on !== 'earth') { this.beacon.hide(); return; }
    const away = Math.hypot(at.x - eye.x, at.z - eye.z);
    this.beacon.show(`${job.goal.length > 34 ? `${job.goal.slice(0, 33)}…` : job.goal}\n${Math.max(25, Math.round(away / 25) * 25)} m`, at.x, at.y, at.z, eye, away > 12, 3);
    if (away > (job.reach ?? (job.kind === 'lost' && job.back ? 2.6 : 5)) || (!job.reach && Math.abs(eye.y - at.y) > 9)) return;
    if (job.back) { Object.assign(job, { at: job.back, back: null, goal: `Take ${job.what} back` }); this.world.sound.playFreezeChime(); this.tell(`Found ${job.what}. Now back to where you met.`); return; }
    const quick = this.ledger.save.clock < job.until, line = job.kind === 'parcel' ? THANKS[PARCELS.indexOf(job.what)] : job.kind === 'lost' ? 'There were tears. Mostly theirs.' : job.kind === 'sight' ? 'It is even better from here. Somebody has dropped some change, too.' : '"I would never have found it." They were standing next to it.';
    this.ledger.save.jobs++;
    this.drop('');
    this.pay(Math.round(job.pay * (quick ? 1.25 : 1)), `${quick ? 'Quick, too. ' : ''}${line}`);
  }

  dispose(): void {
    this.ledger.keep();
    this.beacon.dispose(); this.notes.dispose(); this.parked.dispose();
    for (const o of [this.beacon.group, this.notes.mesh, this.parked.mesh]) this.world.scene.remove(o);
  }
}

/** A door is known by where it stands. */
export const keyOf = (door: { x: number; z: number }): string => `${Math.round(door.x)},${Math.round(door.z)}`;

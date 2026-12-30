/** What the player has: money, homes, cars, and what the town remembers of them. No engine in here, so it can be checked on its own. */
export const LIFE_KEY = 'terraearth:life:1';

export interface Spot { x: number; y: number; z: number; yaw: number }
export interface Home extends Spot { key: string; label: string; place: string; type: string; seed: number; how: 'bought' | 'squat'; price: number }
export interface SpawnPoint extends Spot { place: string }
export interface CarModel { id: string; name: string; color: string; kind: 'car' | 'suv'; price: number }
export interface OwnedCar { id: string; name: string; color: string; kind: 'car' | 'suv'; stolen: boolean; price: number }
/** The parts of a street car that matter to its new owner; a GrabbableEntitySpec fits. */
export interface CarSpec { colorHex: string; label?: string; subKind?: string; x?: number; z?: number }
export type NewsKind = 'landmark' | 'ruins' | 'incursion' | 'space' | 'crash' | 'crime';
/** `at` is the player's own clock, in seconds of play. */
export interface NewsItem { kind: NewsKind; place: string; what: string; line: string; at: number }

/** The six on the turntables, in the colours they have there. */
export const CARS: readonly CarModel[] = [
  { id: 'pebble', name: 'Pebble', color: '#d7dde2', kind: 'car', price: 900 },
  { id: 'marlow', name: 'Marlow Saloon', color: '#30363d', kind: 'car', price: 2400 },
  { id: 'bramble', name: 'Bramble 4x4', color: '#b3262d', kind: 'suv', price: 4200 },
  { id: 'tern', name: 'Tern Estate', color: '#244d76', kind: 'car', price: 3100 },
  { id: 'comet', name: 'Comet GT', color: '#d8a22a', kind: 'car', price: 9800 },
  { id: 'moor', name: 'Moorland', color: '#3d6b52', kind: 'suv', price: 6500 },
];
const HOME_PRICE: Record<string, number> = { apartment: 1800, house: 4200, chalet: 5600, penthouse: 24000 };
export const isHome = (type: string): boolean => type in HOME_PRICE;
export const dollars = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
export const PURSE = 120, MOST_CARS = 12, MOST_HOMES = 12;
/** How long the town talks about something, in seconds of play. */
export const MEMORY = 1500;

export interface Save { money: number; clock: number; fine: number; jobs: number; home: string | null; spawn: SpawnPoint | null; homes: Home[]; cars: OwnedCar[]; news: NewsItem[]; made: number }
const fresh = (): Save => ({ money: PURSE, clock: 0, fine: 0, jobs: 0, home: null, spawn: null, homes: [], cars: [], news: [], made: 0 });

const num = (v: unknown, low = -1e9, high = 1e9): v is number => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;
const text = (v: unknown): v is string => typeof v === 'string' && v.length < 300;
const color = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((r) => r && typeof r === 'object') : []);
const spot = (v: Record<string, unknown>): boolean => num(v.x) && num(v.y, -500, 9000) && num(v.z) && num(v.yaw, -100, 100);
const once = <T>(list: T[], key: (t: T) => string): T[] => list.filter((a, i) => list.findIndex((b) => key(a) === key(b)) === i);

/** Whatever was stored, made safe: rows that make no sense are left out, the rest is kept. */
export function readLife(stored: string | null): Save {
  const save = fresh();
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(stored ?? '') as typeof raw; } catch { return save; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return save;
  for (const k of ['money', 'clock', 'fine', 'jobs', 'made'] as const) if (num(raw[k], 0)) save[k] = Math.floor(raw[k]);
  save.homes = once(rows(raw.homes).filter((h) => spot(h) && text(h.key) && text(h.label) && text(h.place) && text(h.type) && isHome(h.type) && num(h.seed) && num(h.price, 0) && (h.how === 'bought' || h.how === 'squat')) as unknown as Home[], (h) => h.key).slice(0, MOST_HOMES);
  save.cars = once(rows(raw.cars).filter((c) => text(c.id) && text(c.name) && color(c.color) && num(c.price, 0) && (c.kind === 'car' || c.kind === 'suv')).map((c) => ({ ...c, stolen: c.stolen === true })) as unknown as OwnedCar[], (c) => c.id).slice(0, MOST_CARS);
  save.news = (rows(raw.news).filter((n) => ['landmark', 'ruins', 'incursion', 'space', 'crash', 'crime'].includes(n.kind as string) && text(n.place) && text(n.what) && text(n.line) && num(n.at, 0)) as unknown as NewsItem[]).slice(-8);
  const [s] = rows([raw.spawn]);
  if (s && spot(s) && text(s.place)) save.spawn = { x: s.x as number, y: s.y as number, z: s.z as number, yaw: s.yaw as number, place: s.place };
  if (save.homes.some((h) => h.key === raw.home)) save.home = raw.home as string;
  return save;
}

export class Ledger {
  readonly save: Save;
  constructor(private readonly store: { get(key: string): string | null; set(key: string, text: string): void }) { this.save = readLife(store.get(LIFE_KEY)); }
  keep(): void { this.store.set(LIFE_KEY, JSON.stringify(this.save)); }

  // --- Money ---
  get money(): number { return this.save.money; }
  earn(amount: number): void { if (amount > 0) { this.save.money += Math.round(amount); this.keep(); } }
  /** False, and nothing taken, when there is not enough. */
  spend(amount: number): boolean {
    const cost = Math.round(amount);
    if (!(cost >= 0) || cost > this.save.money) return false;
    this.save.money -= cost;
    this.keep();
    return true;
  }

  // --- What the town remembers ---
  recent(place?: string): NewsItem[] { return this.save.news.filter((n) => this.save.clock - n.at < MEMORY && (!place || n.place === place || n.kind === 'space')); }
  /** Nobody pays full price beside a crater. */
  homePrice(type: string, seed: number, place: string): number {
    const base = (HOME_PRICE[type] ?? 3000) * (0.8 + (((seed * 2654435761) >>> 0) % 41) / 100), hurt = this.recent(place).filter((n) => n.kind !== 'crash').length;
    return Math.round((base * Math.max(0.55, 1 - hurt * 0.15)) / 50) * 50;
  }
  /** Everybody wants a car on the day there is something to drive away from. */
  carPrice(model: CarModel, place: string): number { return Math.round((model.price * (this.recent(place).some((n) => n.kind === 'landmark' || n.kind === 'ruins' || n.kind === 'incursion') ? 1.2 : 1)) / 10) * 10; }

  // --- Homes ---
  homeAt(key: string): Home | undefined { return this.save.homes.find((h) => h.key === key); }
  get home(): Home | null { return this.save.homes.find((h) => h.key === this.save.home) ?? null; }
  buyHome(home: Omit<Home, 'how'>): boolean {
    const had = this.homeAt(home.key);
    if (had?.how === 'bought' || (!had && this.save.homes.length >= MOST_HOMES) || !this.spend(home.price)) return false;
    this.leaveHome(home.key);
    this.moveIn({ ...home, how: 'bought' });
    return true;
  }
  squat(home: Omit<Home, 'how'>): boolean {
    if (this.homeAt(home.key) || this.save.homes.length >= MOST_HOMES) return false;
    this.moveIn({ ...home, how: 'squat' });
    return true;
  }
  private moveIn(home: Home): void { this.save.homes.push(home); this.liveAt(home.key); }
  /** Makes one of the player's homes the one they wake up at. */
  liveAt(key: string): void {
    const home = this.homeAt(key);
    if (!home) return;
    this.save.home = key;
    this.save.spawn = { x: home.x + Math.sin(home.yaw) * 4, y: home.y, z: home.z + Math.cos(home.yaw) * 4, yaw: home.yaw + Math.PI, place: home.label };
    this.keep();
  }
  /** Sells it, or simply walks out of one that was never paid for. Gives what it brought in. */
  leaveHome(key: string): number {
    const { save } = this, home = this.homeAt(key);
    if (!home) return 0;
    save.homes = save.homes.filter((h) => h !== home);
    if (save.home === key) { save.home = save.spawn = null; if (save.homes.length) this.liveAt(save.homes[save.homes.length - 1].key); }
    const back = home.how === 'bought' ? Math.round(home.price * 0.85) : 0;
    save.money += back;
    this.keep();
    return back;
  }
  setSpawn(spawn: SpawnPoint | null): void { this.save.spawn = spawn; this.keep(); }
}

/** Whose cars are whose. Driving connects here and nowhere else. */
export class Garage {
  /** Called when the cars at home may have changed. */
  onChange: () => void = () => {};
  private readonly out = new Set<string>();
  constructor(private readonly ledger: Ledger, private readonly place: () => string) {}
  stock(): readonly CarModel[] { return CARS; }
  priceOf(model: CarModel): number { return this.ledger.carPrice(model, this.place()); }
  list(): readonly OwnedCar[] { return this.ledger.save.cars; }
  /** Those standing at home: everything the player owns that is not being driven. */
  parked(): OwnedCar[] { return this.ledger.save.cars.filter((c) => !this.out.has(c.id)); }

  buy(modelId: string): OwnedCar | null {
    const model = CARS.find((c) => c.id === modelId);
    if (!model || this.ledger.save.cars.length >= MOST_CARS) return null;
    const price = this.priceOf(model);
    return this.ledger.spend(price) ? this.add({ name: model.name, color: model.color, kind: model.kind, stolen: false, price }) : null;
  }
  /** The car becomes the player's, and stays stolen. The caller says whether anybody saw; see Life.stealCar. */
  steal(spec: CarSpec): OwnedCar | null {
    if (this.ledger.save.cars.length >= MOST_CARS) return null;
    const suv = spec.subKind === 'suv';
    return this.add({ name: suv ? 'Somebody’s 4x4' : 'Somebody’s car', color: color(spec.colorHex) ? spec.colorHex : '#8a9096', kind: suv ? 'suv' : 'car', stolen: true, price: suv ? 1600 : 1100 });
  }
  /** What a dealer gives: 60% with papers, 30% without. */
  worth(car: OwnedCar): number { return Math.round((car.price * (car.stolen ? 0.3 : 0.6)) / 10) * 10; }
  /** Gives what it brought in, or 0 for a car that is not the player's. */
  sell(id: string): number {
    const car = this.ledger.save.cars.find((c) => c.id === id);
    if (!car) return 0;
    const back = this.worth(car);
    this.lose(id);
    this.ledger.earn(back);
    return back;
  }
  /** Wrecked, towed or taken back. */
  lose(id: string): void { this.ledger.save.cars = this.ledger.save.cars.filter((c) => c.id !== id); this.out.delete(id); this.ledger.keep(); this.onChange(); }
  /** Takes a parked car out for a drive, or brings it home. */
  drive(id: string, away: boolean): void { if (away) this.out.add(id); else this.out.delete(id); this.onChange(); }

  private add(car: Omit<OwnedCar, 'id'>): OwnedCar {
    const { save } = this.ledger, made = { ...car, id: `car${++save.made}` };
    save.cars.push(made);
    this.ledger.keep();
    this.onChange();
    return made;
  }
}

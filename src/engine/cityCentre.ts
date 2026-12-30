import type { CityArchTheme, DestinationId } from '../types';
import type { ParkZoneRect, RoadLaneSpec } from './livingCity';
import type { CentreForm } from './monuments';
import type { RiverChannel } from './worldRegions';

/** Street plan of a city without a hand-made one: avenues, river bank, park, shops and centrepiece all follow from its name. */

/** Villages and old walled towns: two or three storeys, no towers. */
export const SMALL_TOWNS: ReadonlySet<DestinationId> = new Set<DestinationId>([
  'bora-bora', 'santorini', 'zanzibar', 'petra', 'victoria-falls', 'queenstown', 'dubrovnik', 'cusco', 'luxor', 'bali', 'phuket',
]);

const DOMES = new Set(['Morocco', 'Tunisia', 'Turkey', 'Qatar', 'United Arab Emirates', 'Saudi Arabia', 'India', 'Egypt', 'Jordan', 'Tanzania', 'Indonesia', 'Malaysia']);
const PAGODAS = new Set(['Japan', 'China', 'Taiwan', 'South Korea', 'Vietnam', 'Thailand', 'Nepal']);

export interface Slot { x: number; z: number; rotY: number; roadAxis: 'x' | 'z'; roadCoord: number }

export interface CityCentre {
  roads: RoadLaneSpec[];
  park: ParkZoneRect;
  farm: { x: number; z: number };
  slots: Slot[];
  bridge?: { x: number; z: number; rotY: number; length: number; corridor: { xMin: number; xMax: number; zMin: number; zMax: number } };
  beach?: { x: number; z: number; length: number; depth: number; rotY: number };
  form: CentreForm;
  title: string;
  interior: 'museum' | 'observatory' | 'temple';
}

const TITLES: Record<CentreForm, readonly [CityCentre['interior'], ...string[]]> = {
  cathedral: ['temple', 'Old Cathedral', 'Abbey Church', 'Church of the Holy Cross'],
  chapel: ['temple', 'Parish Church', 'Harbour Chapel'],
  cityhall: ['museum', 'City Hall', 'Old Town Hall', 'Exchange Hall'],
  tower: ['observatory', 'Observation Tower', 'Sky Tower', 'Television Tower'],
  concert: ['museum', 'Concert Hall', 'Festival Hall'],
  pagoda: ['temple', 'Five Winds Temple', 'Old Temple'],
  palace: ['museum', 'Palace Museum', 'Old Palace'],
};

export function cityHash(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash;
}

export function planCentre(id: DestinationId, country: string, theme: CityArchTheme, river: RiverChannel | undefined): CityCentre {
  let state = cityHash(id) ^ 0x5bd1e995;
  const rand = () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
  rand();
  const span = (low: number, high: number) => Math.round(low + rand() * (high - low));
  const small = SMALL_TOWNS.has(id);

  // Everything is laid out with the water toward +v and turned to the river's real side at the end.
  const turned = river?.axis === 'z', toward = river ? Math.sign(river.center) : rand() < 0.5 ? 1 : -1;
  const at = (u: number, v: number) => (turned ? { x: v * toward, z: u } : { x: u, z: v * toward });
  const facing = (u: number, v: number) => {
    const d = at(u, v);
    return Math.atan2(d.x, d.z);
  };
  const along = (v: number, min = -780, max = 780): RoadLaneSpec => ({ axis: turned ? 'z' : 'x', center: v * toward, min, max });
  const across = (u: number, min: number, max: number): RoadLaneSpec => ({ axis: turned ? 'x' : 'z', center: u, min: toward > 0 ? min : -max, max: toward > 0 ? max : -min });

  const water = river ? Math.abs(river.center) : 0, bank = river ? water - river.halfWidth : 9999;
  const front = span(80, river ? Math.max(84, bank - 100) : 120), rear = -span(82, 150);
  const side = rand() < 0.5 ? 1 : -1, bridgeAt = side * span(80, 128), otherAt = -side * span(92, 176);
  const roads = [along(front), along(rear)];
  if (!small && rand() < 0.6) roads.push(along(-span(330, 430)));
  if (!small && rand() < 0.5) roads.push(across(otherAt - side * span(230, 330), -780, river ? front : 780));
  const centre: Partial<CityCentre> = {};
  if (river) {
    const spanMin = bank - 4, spanMax = water + river.halfWidth + 4, ramp = 32;
    const road = across(bridgeAt, -780, 780);
    road.bridgeProfile = { deckY: 6.7, spanMin: toward > 0 ? spanMin : -spanMax, spanMax: toward > 0 ? spanMax : -spanMin, rampLen: ramp };
    roads.push(road, across(otherAt, -780, front));
    const a = at(bridgeAt - 22, spanMin - ramp - 5), b = at(bridgeAt + 22, spanMax + ramp + 5);
    centre.bridge = { ...at(bridgeAt, water), rotY: turned ? Math.PI / 2 : 0, length: spanMax - spanMin, corridor: { xMin: Math.min(a.x, b.x), xMax: Math.max(a.x, b.x), zMin: Math.min(a.z, b.z), zMax: Math.max(a.z, b.z) } };
    centre.beach = { ...at(-side * span(150, 250), bank - 19), length: span(130, 220), depth: 36, rotY: facing(0, 1) };
  } else roads.push(across(bridgeAt, -780, 780), across(otherAt, -780, 780));

  // The park fills the corner behind both avenues, so it cuts neither.
  const width = span(110, 180), depth = span(100, 165);
  const middle = at(otherAt - side * (15 + width / 2), rear - 15 - depth / 2);
  const park: ParkZoneRect = { ...middle, w: turned ? depth : width, d: turned ? width : depth };

  const candidates: Array<[u: number, v: number, du: number, dv: number]> = [];
  for (const u of [-420, -330, -245, -165, 165, 245, 330, 420]) candidates.push([u, front + 47, 0, -1], [u, front - 47, 0, 1], [u, rear - 46, 0, 1], [u, rear + 47, 0, -1]);
  for (const v of [-420, -330, -250]) candidates.push([bridgeAt + 47, v, -1, 0], [bridgeAt - 47, v, 1, 0], [otherAt + side * 47, v, -side, 0]);
  const order = candidates.map((c) => [rand(), c] as const).sort((a, b) => a[0] - b[0]);
  const slots: Slot[] = [], taken: Array<{ x: number; z: number }> = [], wanted = small ? 4 : 7 + span(0, 2);
  const beachU = centre.beach && (turned ? centre.beach.z : centre.beach.x);
  for (const [, [u, v, du, dv]] of order) {
    if (slots.length === wanted) break;
    if (v > 0 && v + 44 > bank - 18) continue;
    if (beachU !== undefined && v > front && Math.abs(u - beachU) < centre.beach!.length / 2 + 46 && v + 44 > bank - 40) continue;
    if (Math.hypot(u, v) < 108) continue;
    const spot = at(u, v), own = dv ? along(v + dv * 46) : across(u + du * 46, 0, 0);
    // Clear of every other avenue, the park and the shops already placed.
    if (roads.some((r) => Math.abs(r.center - own.center) + (r.axis === own.axis ? 0 : 999) > 6 && Math.abs((r.axis === 'x' ? spot.z : spot.x) - r.center) < 45 && (r.axis === 'x' ? spot.x : spot.z) > r.min - 40 && (r.axis === 'x' ? spot.x : spot.z) < r.max + 40)) continue;
    if (Math.abs(spot.x - park.x) < park.w / 2 + 42 && Math.abs(spot.z - park.z) < park.d / 2 + 42) continue;
    if (taken.some((t) => Math.abs(t.x - spot.x) < 86 && Math.abs(t.z - spot.z) < 86)) continue;
    const road = roads.find((r) => r.axis === own.axis && Math.abs(r.center - own.center) < 6);
    if (!road) continue;
    taken.push(spot);
    slots.push({ ...spot, rotY: facing(du, dv), roadAxis: road.axis, roadCoord: road.center });
  }

  const forms: CentreForm[] = small
    ? DOMES.has(country) || PAGODAS.has(country) ? [DOMES.has(country) ? 'palace' : 'pagoda'] : ['chapel']
    : PAGODAS.has(country) ? ['pagoda', 'tower', 'concert'] : DOMES.has(country) ? ['palace', 'tower', 'palace']
      : theme === 'glass-metropolis' ? ['tower', 'cityhall', 'concert'] : theme === 'tropical-coastal' ? ['cityhall', 'cathedral', 'concert', 'tower']
        : theme === 'nordic-harbor' ? ['concert', 'cityhall', 'cathedral'] : theme === 'desert-modern' ? ['palace', 'tower'] : ['cathedral', 'cityhall', 'cathedral', 'palace'];
  const form = forms[Math.floor(rand() * forms.length)], [interior, ...names] = TITLES[form];
  return { ...centre, roads, park, farm: at(-side * 640, -540), slots, form, title: names[Math.floor(rand() * names.length)], interior } as CityCentre;
}

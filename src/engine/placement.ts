import type { CityArchTheme, DestinationConfig, TimeOfDayPreset, WorldContinent } from '../types';
import type { InfiniteBiomeKind } from './infiniteWorld';
import type { RealWorldVenueKind } from './realWorldPlaces';
import type { WildlifeSpeciesId } from './wildlife';

/**
 * What belongs where, and when. Shops trade only in countries where they trade, protected places
 * have none, animals live with their real neighbours, and everybody keeps sensible hours.
 */

// ======================= Shops =======================

const AMERICAS = ['United States', 'Canada'];
const LATIN = ['Mexico', 'Brazil', 'Chile', 'Argentina', 'Colombia', 'Peru', 'Uruguay', 'Panama', 'Puerto Rico', 'Ecuador'];
const WEST_EUROPE = [
  'United Kingdom', 'Ireland', 'France', 'Germany', 'Spain', 'Italy', 'Netherlands', 'Belgium', 'Austria', 'Switzerland',
  'Sweden', 'Denmark', 'Norway', 'Finland', 'Portugal',
];
const EAST_EUROPE = ['Czech Republic', 'Hungary', 'Poland', 'Greece', 'Croatia', 'Monaco', 'Turkey'];
const GULF = ['United Arab Emirates', 'Qatar', 'Saudi Arabia'];
const EAST_ASIA = ['Japan', 'South Korea', 'China', 'Taiwan', 'Singapore', 'Thailand', 'Malaysia', 'Indonesia', 'Philippines', 'Vietnam'];

/** Countries where each chain has shops. */
const CHAIN_COUNTRIES: Partial<Record<RealWorldVenueKind, readonly string[]>> = {
  mcdonalds: [...AMERICAS, ...LATIN, ...WEST_EUROPE, ...EAST_EUROPE, ...GULF, ...EAST_ASIA, 'Israel', 'Jordan', 'Morocco', 'South Africa', 'Egypt', 'India', 'Australia', 'New Zealand'],
  starbucks: [...AMERICAS, ...LATIN, ...WEST_EUROPE, ...EAST_EUROPE.filter((c) => c !== 'Croatia'), ...GULF, ...EAST_ASIA, 'Jordan', 'Morocco', 'South Africa', 'Egypt', 'India', 'Australia', 'New Zealand'],
  ikea: [...AMERICAS, 'Mexico', 'Chile', 'Colombia', 'Puerto Rico', ...WEST_EUROPE, 'Czech Republic', 'Hungary', 'Poland', 'Greece', 'Croatia', 'Turkey', ...GULF, ...EAST_ASIA.filter((c) => c !== 'Vietnam'), 'Israel', 'Jordan', 'Morocco', 'Egypt', 'India', 'Australia', 'New Zealand'],
  costco: [...AMERICAS, 'Mexico', 'Puerto Rico', 'United Kingdom', 'France', 'Spain', 'Sweden', 'Iceland', 'Japan', 'South Korea', 'China', 'Taiwan', 'Australia', 'New Zealand'],
  walmart: [...AMERICAS, 'Mexico', 'Chile', 'Puerto Rico', 'China', 'South Africa'],
  target: ['United States'],
  tesco: ['United Kingdom', 'Ireland', 'Czech Republic', 'Hungary'],
  '7-eleven': [...AMERICAS, 'Mexico', 'Sweden', 'Denmark', 'Norway', 'Israel', 'Japan', 'South Korea', 'China', 'Taiwan', 'Singapore', 'Thailand', 'Malaysia', 'Philippines', 'Vietnam', 'India', 'Australia'],
  uniqlo: [...AMERICAS, 'United Kingdom', 'France', 'Germany', 'Spain', 'Italy', 'Netherlands', 'Belgium', 'Sweden', 'Denmark', 'Poland', ...EAST_ASIA, 'India', 'Australia'],
  'apple-store': [...AMERICAS, 'Mexico', 'Brazil', 'United Kingdom', 'France', 'Germany', 'Spain', 'Italy', 'Netherlands', 'Belgium', 'Austria', 'Switzerland', 'Sweden', 'Turkey', 'United Arab Emirates', 'Japan', 'South Korea', 'China', 'Taiwan', 'Singapore', 'Thailand', 'Malaysia', 'India', 'Australia'],
  diner: [...AMERICAS, 'Puerto Rico'],
};

/** Protected or historic places: local traders only, and no big sheds. */
const HERITAGE_PLACES = new Set([
  'petra', 'victoria-falls', 'santorini', 'venice', 'dubrovnik', 'luxor', 'bora-bora', 'zanzibar', 'cusco', 'giza', 'reykjavik',
]);
const NATURE_PLACES = new Set(['grand-canyon', 'swiss-alps', 'great-wall', 'giza', 'petra', 'victoria-falls', 'bora-bora']);

const LOCAL_TRADERS: readonly RealWorldVenueKind[] = [
  'restaurant', 'farmers-market', 'bakery', 'art-gallery', 'hotel', 'museum', 'bookshop', 'florist',
];

function tradesIn(kind: RealWorldVenueKind, country: string): boolean {
  const countries = CHAIN_COUNTRIES[kind];
  return !countries || countries.includes(country);
}

/** Shops and services a city centre can plausibly hold, most characteristic first. */
export function venuesForCity(id: string, country: string, theme?: CityArchTheme): RealWorldVenueKind[] {
  if (HERITAGE_PLACES.has(id)) return [...LOCAL_TRADERS];
  const pool: RealWorldVenueKind[] = [
    'mcdonalds', 'restaurant', 'starbucks', 'transit-hub', 'apple-store', 'cinema', 'farmers-market', 'uniqlo',
    'hospital', '7-eleven', 'shopping-centre', 'street-concert', 'tesco', 'bookshop', 'gym', 'food-truck-meetup',
    'target', 'hotel', 'diner', 'theatre',
  ];
  // Warehouse shops need the land that old, dense centres do not have.
  if (theme === 'glass-metropolis' || theme === 'tropical-coastal' || theme === 'desert-modern') pool.push('ikea', 'costco', 'walmart', 'petrol-station');
  return pool.filter((kind) => tradesIn(kind, country));
}

export interface DistrictContext {
  nearestId: string;
  nearestDistance: number;
  country: string;
  /** 0 at the outer edge of a suburb, 1 in the middle of a city. */
  density: number;
  commercialShare: number;
  civicShare: number;
}

/** Shop or public building for one block outside the authored centres, or null where none belongs. */
export function venueForDistrict(ctx: DistrictContext, random: () => number): RealWorldVenueKind | null {
  if (NATURE_PLACES.has(ctx.nearestId) && ctx.nearestDistance < 4200) return null;
  const { density } = ctx;
  let kinds: RealWorldVenueKind[];
  const roll = random();
  if (roll < ctx.commercialShare) {
    kinds = density < 0.3
      ? ['petrol-station', 'bakery', 'restaurant', 'pharmacy', 'garden-centre', 'hardware-store', 'diner', 'tesco']
      : density < 0.62
        ? ['tesco', 'walmart', 'costco', 'ikea', 'target', 'mcdonalds', 'petrol-station', 'hardware-store', 'pharmacy', 'pet-store', 'diner', 'restaurant', 'electronics-store']
        : ['starbucks', 'mcdonalds', 'uniqlo', '7-eleven', 'shopping-centre', 'cinema', 'bakery', 'bookshop', 'florist', 'toy-store', 'pharmacy', 'restaurant'];
  } else if (roll < ctx.commercialShare + ctx.civicShare) {
    kinds = density < 0.3
      ? ['community-centre', 'post-office', 'library']
      : density < 0.62
        ? ['library', 'fire-station', 'police-station', 'post-office', 'community-centre', 'sports-centre', 'hospital']
        : ['library', 'museum', 'hotel', 'university', 'police-station', 'art-gallery', 'train-station', 'theatre', 'hospital'];
  } else {
    kinds = density < 0.3
      ? ['farmers-market', 'garden-centre']
      : density < 0.62
        ? ['farmers-market', 'skatepark-meetup', 'gym', 'petrol-station', 'garden-centre']
        : ['food-truck-meetup', 'street-concert', 'transit-hub', 'gym', 'parking-garage', 'skatepark-meetup'];
  }
  if (HERITAGE_PLACES.has(ctx.nearestId)) kinds = kinds.filter((kind) => !CHAIN_COUNTRIES[kind]);
  kinds = kinds.filter((kind) => tradesIn(kind, ctx.country));
  return kinds.length ? kinds[Math.floor(random() * kinds.length)] : null;
}

// ======================= Animals =======================

const COUNTRY_CONTINENT: Record<string, WorldContinent> = {
  'United States': 'North America', Brazil: 'South America', Iceland: 'Europe', 'United Kingdom': 'Europe', France: 'Europe',
  Switzerland: 'Europe', Italy: 'Europe', Greece: 'Europe', Egypt: 'Middle East & Africa', 'United Arab Emirates': 'Middle East & Africa',
  India: 'Asia', China: 'Asia', Japan: 'Asia', Australia: 'Oceania',
};

export function continentOf(dest: DestinationConfig): WorldContinent {
  return dest.continent ?? COUNTRY_CONTINENT[dest.country] ?? 'Europe';
}

type Community = { in?: readonly WorldContinent[]; species: readonly WildlifeSpeciesId[] };

/**
 * Animals that really share a landscape, by biome and continent. The first entry whose continent
 * matches is used; the last one of each list is the fallback. Repeats make a species commoner.
 */
const COMMUNITIES: Partial<Record<InfiniteBiomeKind, readonly Community[]>> = {
  savanna: [
    { in: ['Oceania'], species: ['kangaroo'] },
    { in: ['North America', 'South America'], species: ['bison', 'bison', 'deer', 'wolf', 'rabbit'] },
    { in: ['Asia'], species: ['elephant', 'deer', 'deer', 'boar', 'tiger'] },
    { species: ['zebra', 'zebra', 'giraffe', 'elephant', 'lion', 'rhino', 'meerkat', 'flamingo', 'crocodile'] },
  ],
  forest: [
    { in: ['North America'], species: ['deer', 'deer', 'bear', 'moose', 'wolf', 'raccoon', 'squirrel', 'fox'] },
    { in: ['Asia'], species: ['deer', 'boar', 'panda', 'squirrel', 'fox'] },
    { in: ['Oceania'], species: ['kangaroo', 'rabbit'] },
    { species: ['deer', 'deer', 'fox', 'boar', 'squirrel', 'rabbit', 'lynx', 'wolf'] },
  ],
  wetlands: [
    { in: ['North America'], species: ['otter', 'raccoon', 'deer', 'moose'] },
    { in: ['Middle East & Africa', 'South America'], species: ['flamingo', 'crocodile'] },
    { species: ['otter', 'boar', 'deer', 'rabbit'] },
  ],
  mangrove: [{ in: ['North America', 'South America'], species: ['flamingo', 'crocodile'] }, { species: ['crocodile', 'otter'] }],
  steppe: [
    { in: ['North America', 'South America'], species: ['bison', 'bison', 'horse', 'rabbit', 'wolf'] },
    { in: ['Oceania'], species: ['kangaroo', 'rabbit'] },
    { species: ['horse', 'horse', 'wolf', 'fox', 'rabbit'] },
  ],
  'salt-flat': [{ in: ['Middle East & Africa', 'South America'], species: ['flamingo'] }, { species: ['fox'] }],
  'cloud-forest': [{ in: ['Asia'], species: ['panda', 'deer', 'boar'] }, { species: ['deer', 'squirrel', 'bear'] }],
  fjord: [{ species: ['seal', 'otter', 'deer', 'moose', 'fox'] }],
  'cherry-blossom': [{ species: ['deer', 'deer', 'boar', 'fox', 'squirrel'] }],
  'redwood-forest': [{ species: ['deer', 'deer', 'bear', 'squirrel', 'fox', 'raccoon'] }],
  mediterranean: [{ in: ['Oceania'], species: ['kangaroo', 'rabbit'] }, { species: ['horse', 'boar', 'rabbit', 'fox', 'deer', 'flamingo'] }],
  'coral-atoll': [{ in: ['North America', 'South America'], species: ['flamingo'] }, { species: ['seal'] }],
  'alpine-meadow': [
    { in: ['North America'], species: ['bison', 'moose', 'deer', 'bighorn-sheep', 'bear'] },
    { species: ['cow', 'cow', 'deer', 'bighorn-sheep', 'fox', 'rabbit', 'horse'] },
  ],
  'badlands-mesa': [
    { in: ['Oceania'], species: ['kangaroo'] },
    { in: ['Middle East & Africa'], species: ['camel', 'fox', 'meerkat'] },
    { species: ['bison', 'bighorn-sheep', 'horse', 'wolf', 'rabbit'] },
  ],
  rainforest: [
    { in: ['Asia'], species: ['tiger', 'elephant', 'boar', 'deer', 'crocodile'] },
    { in: ['South America', 'North America'], species: ['deer', 'otter', 'crocodile'] },
    { in: ['Oceania'], species: ['boar', 'crocodile'] },
    { species: ['gorilla', 'elephant', 'boar', 'crocodile'] },
  ],
  farmland: [{ species: ['cow', 'cow', 'cow', 'horse', 'horse', 'rabbit', 'fox', 'deer'] }],
  desert: [
    { in: ['Oceania'], species: ['kangaroo'] },
    { in: ['North America', 'South America'], species: ['bighorn-sheep', 'rabbit', 'wolf'] },
    { species: ['camel', 'camel', 'fox', 'meerkat'] },
  ],
  mountains: [
    { in: ['North America'], species: ['bighorn-sheep', 'deer', 'bear', 'wolf', 'moose'] },
    { species: ['bighorn-sheep', 'deer', 'wolf', 'lynx'] },
  ],
  tundra: [
    { in: ['Oceania', 'South America', 'Middle East & Africa'], species: ['penguin', 'penguin', 'seal'] },
    { species: ['bear', 'wolf', 'fox', 'moose', 'seal'] },
  ],
  canyon: [{ species: ['bighorn-sheep', 'bighorn-sheep', 'deer', 'wolf', 'rabbit'] }],
  suburbs: [{ in: ['North America'], species: ['squirrel', 'rabbit', 'raccoon', 'deer'] }, { species: ['squirrel', 'rabbit', 'fox'] }],
  volcanic: [{ species: ['fox', 'bighorn-sheep'] }],
};

/** Only met beside water. */
export const SHORE_SPECIES: ReadonlySet<WildlifeSpeciesId> = new Set(['crocodile', 'flamingo', 'seal', 'otter', 'penguin']);
const NIGHT_ONLY: ReadonlySet<WildlifeSpeciesId> = new Set(['raccoon', 'boar', 'lynx']);
const DAY_ONLY: ReadonlySet<WildlifeSpeciesId> = new Set(['squirrel', 'meerkat', 'flamingo']);
const NIGHT_HUNTERS: ReadonlySet<WildlifeSpeciesId> = new Set(['wolf', 'lion', 'tiger', 'fox', 'raccoon', 'boar', 'lynx']);

export function resolveCommunitySpecies(
  biome: InfiniteBiomeKind,
  continent: WorldContinent,
  roll: number,
  night: boolean,
  besideWater: () => boolean
): WildlifeSpeciesId | null {
  const community = COMMUNITIES[biome]?.find((entry) => !entry.in || entry.in.includes(continent));
  if (!community) return null;
  const awake = community.species.filter((s) => !(night ? DAY_ONLY : NIGHT_ONLY).has(s));
  if (!awake.length) return null;
  const first = awake[Math.floor(roll * awake.length)];
  if (!SHORE_SPECIES.has(first) || besideWater()) return first;
  const dry = awake.filter((s) => !SHORE_SPECIES.has(s));
  return dry.length ? dry[Math.floor(roll * dry.length)] : null;
}

/** Every biome a species is placed in, so habitat rules cannot disagree with the communities. */
export function biomesOf(species: WildlifeSpeciesId): InfiniteBiomeKind[] {
  return (Object.keys(COMMUNITIES) as InfiniteBiomeKind[]).filter((biome) => COMMUNITIES[biome]!.some((c) => c.species.includes(species)));
}

/** Whether a species spends this part of the day lying up rather than moving about. */
export function isSleepy(species: WildlifeSpeciesId, night: boolean): boolean {
  return night !== NIGHT_HUNTERS.has(species);
}

// ======================= People and traffic =======================

/** Clock time that matches the sky on show. */
export function hourOf(preset: TimeOfDayPreset): number {
  return preset === 'crisp-noon' ? 12.6 : preset === 'golden-hour' ? 17.4 : preset === 'twilight' ? 19.8 : 23.4;
}

export interface StreetLife {
  hour: number;
  /** Share of pedestrians, workers and cars that are out, 0..1. */
  people: number;
  workers: number;
  traffic: number;
  /** Beaches and parks. */
  leisure: number;
}

export function streetLifeAt(preset: TimeOfDayPreset, wetness: number): StreetLife {
  const wet = Math.min(1, Math.max(0, wetness));
  const base = {
    'crisp-noon': { people: 0.9, workers: 0.8, traffic: 0.8, leisure: 1 },
    'golden-hour': { people: 1, workers: 1, traffic: 1, leisure: 0.75 },
    twilight: { people: 0.8, workers: 0.45, traffic: 0.85, leisure: 0.2 },
    night: { people: 0.42, workers: 0.12, traffic: 0.42, leisure: 0 },
  }[preset];
  return {
    hour: hourOf(preset),
    people: base.people * (1 - wet * 0.5),
    workers: base.workers * (1 - wet * 0.3),
    traffic: base.traffic,
    leisure: base.leisure * (1 - Math.min(1, wet * 2)),
  };
}

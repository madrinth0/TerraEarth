import type { CosmicRealm, PlanetId } from '../types';

/** Places offered by both the desktop dock and the headset menu, going outwards from home. */
export const SPACE_VIEWS: ReadonlyArray<{ id: CosmicRealm; label: string }> = [
  { id: 'city', label: 'Earth surface' },
  { id: 'ocean', label: 'Open ocean' },
  { id: 'orbit', label: 'Space station' },
  { id: 'planets', label: 'Earth from space' },
  { id: 'asteroids', label: 'Asteroid belt' },
  { id: 'stars', label: 'TRAPPIST-1' },
  { id: 'random-world', label: 'Any world' },
  { id: 'galaxies', label: 'Milky Way' },
  { id: 'andromeda', label: 'Andromeda' },
  { id: 'empire', label: "Hoag's Object" },
  { id: 'blackhole', label: 'Black hole' },
  { id: 'tesseract', label: '4th dimension' },
];

type Smashable = PlanetId | 'blackhole';
/** Worlds that can be thrown, then those that can only be hit. */
export const SMASH_THROW: ReadonlyArray<{ id: Smashable; label: string }> = [
  ['mercury', 'Mercury'], ['venus', 'Venus'], ['earth', 'Earth'], ['moon', 'Moon'], ['mars', 'Mars'],
  ['jupiter', 'Jupiter'], ['saturn', 'Saturn'], ['uranus', 'Uranus'], ['neptune', 'Neptune'], ['pluto', 'Pluto'],
].map(([id, label]) => ({ id: id as Smashable, label }));
export const SMASH_INTO: ReadonlyArray<{ id: Smashable; label: string }> = [...SMASH_THROW, { id: 'sun', label: 'Sun' }, { id: 'blackhole', label: 'Black hole' }];

/** Every one of them has a landing site, if only on its cloud tops. */
export const SPACE_WORLDS: ReadonlyArray<{ id: Exclude<PlanetId, 'earth'>; label: string; land: boolean }> = ([
  ['moon', 'Moon'], ['mercury', 'Mercury'], ['venus', 'Venus'], ['mars', 'Mars'], ['phobos', 'Phobos'], ['deimos', 'Deimos'],
  ['jupiter', 'Jupiter'], ['io', 'Io'], ['europa', 'Europa'], ['ganymede', 'Ganymede'], ['callisto', 'Callisto'],
  ['saturn', 'Saturn'], ['titan', 'Titan'], ['enceladus', 'Enceladus'], ['uranus', 'Uranus'],
  ['neptune', 'Neptune'], ['triton', 'Triton'], ['pluto', 'Pluto'], ['charon', 'Charon'], ['sun', 'Sun'],
] as const).map(([id, label]) => ({ id, label, land: true }));

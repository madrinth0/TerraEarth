import type { CosmicRealm, PlanetId } from '../types';

/** Places offered by both the desktop dock and the headset menu, going outwards from home. */
export const SPACE_VIEWS: ReadonlyArray<{ id: CosmicRealm; label: string }> = [
  { id: 'city', label: 'Earth surface' },
  { id: 'ocean', label: 'Open ocean' },
  { id: 'orbit', label: 'Space station' },
  { id: 'planets', label: 'Earth from space' },
  { id: 'asteroids', label: 'Asteroid belt' },
  { id: 'galaxies', label: 'Milky Way' },
  { id: 'blackhole', label: 'Black hole' },
];

/** Worlds with ground to stand on come with a landing site; the rest are looked at from nearby. */
export const SPACE_WORLDS: ReadonlyArray<{ id: Exclude<PlanetId, 'earth'>; label: string; land: boolean }> = [
  { id: 'moon', label: 'Moon', land: true },
  { id: 'mercury', label: 'Mercury', land: true },
  { id: 'venus', label: 'Venus', land: true },
  { id: 'mars', label: 'Mars', land: true },
  { id: 'io', label: 'Io', land: true },
  { id: 'europa', label: 'Europa', land: true },
  { id: 'titan', label: 'Titan', land: true },
  { id: 'sun', label: 'Sun', land: false },
  { id: 'jupiter', label: 'Jupiter', land: false },
  { id: 'saturn', label: 'Saturn', land: false },
  { id: 'uranus', label: 'Uranus', land: false },
  { id: 'neptune', label: 'Neptune', land: false },
  { id: 'pluto', label: 'Pluto', land: false },
];

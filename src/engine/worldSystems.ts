/**
 * Shared deterministic world clocks and environmental signals.
 * These functions are deliberately pure so terrain, wildlife, cities and planets
 * agree on season and time-of-day without maintaining competing clocks.
 */

export type WorldSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonalState {
  season: WorldSeason;
  phase: number;
  warmth: number;
  foliage: number;
  snow: number;
}

/** One simulated year is 40 real-time minutes. Latitude flips seasons by hemisphere. */
export function getSeasonalState(elapsedSeconds: number, latitude: number): SeasonalState {
  const yearPhase = ((elapsedSeconds / 2400) % 1 + 1) % 1;
  const hemispherePhase = (yearPhase + (latitude < 0 ? 0.5 : 0)) % 1;
  const seasonIndex = Math.floor(hemispherePhase * 4);
  const phase = (hemispherePhase * 4) % 1;
  const seasons: WorldSeason[] = ['spring', 'summer', 'autumn', 'winter'];
  const warmth =
    seasonIndex === 0 ? -0.18 + phase * 0.88 :
    seasonIndex === 1 ? 0.70 + phase * 0.30 :
    seasonIndex === 2 ? 1.0 - phase * 1.18 :
    -0.18 - phase * 0.42;
  const foliage =
    seasonIndex === 0 ? 0.18 + phase * 0.76 :
    seasonIndex === 1 ? 0.94 :
    seasonIndex === 2 ? 0.94 - phase * 0.82 :
    0.12;
  return {
    season: seasons[seasonIndex],
    phase,
    warmth,
    foliage: Math.max(0, Math.min(1, foliage)),
    snow: Math.max(0, Math.min(1, (0.22 - warmth) * 0.92 + (seasonIndex === 3 ? 0.22 : 0))),
  };
}

export interface CityScheduleState {
  hour: number;
  commute: number;
  leisure: number;
  nightlife: number;
}

/** A full 24-hour city day lasts 24 simulated minutes. */
export function getCitySchedule(elapsedSeconds: number): CityScheduleState {
  const hour = (((elapsedSeconds / 60) % 24) + 24) % 24;
  const bell = (center: number, width: number) => {
    const d = Math.abs(hour - center);
    return Math.max(0, 1 - Math.min(d, 24 - d) / width);
  };
  const commute = Math.max(bell(8, 1.8), bell(17.2, 2.1));
  const lunch = bell(12.5, 2.2);
  const evening = bell(19.5, 3.8);
  const nightlife = Math.max(bell(22.3, 2.6), bell(1.0, 2.2));
  return { hour, commute, leisure: Math.max(lunch, evening), nightlife };
}

/** Smooth multi-order channel hierarchy. Tributaries are constrained to basin corridors
 * and become wider/stronger with moisture, while the trunk channel remains continuous. */
export function composeWatershedNetwork(
  trunkDistance: number,
  tributaryDistance: number,
  feederDistance: number,
  moisture: number
): { network: number; floodplain: number; flow: number } {
  const smooth = (v: number, a: number, b: number) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const trunkWidth = 0.012 + moisture * 0.018;
  const trunk = 1 - smooth(trunkDistance, trunkWidth, trunkWidth + 0.028);
  const basinReach = 1 - smooth(trunkDistance, 0.045, 0.205);
  const tributary = (1 - smooth(tributaryDistance, 0.012 + moisture * 0.009, 0.045)) * basinReach * 0.58;
  const feeder = (1 - smooth(feederDistance, 0.008, 0.026)) * basinReach * 0.30;
  const network = Math.max(trunk, tributary, feeder);
  const floodplain = 1 - smooth(trunkDistance, trunkWidth + 0.02, trunkWidth + 0.12);
  const flow = Math.max(trunk, tributary * 0.62, feeder * 0.34);
  return { network, floodplain, flow };
}


export type WorldSimulationTier = 'near' | 'local' | 'regional' | 'distant';

/**
 * Distance-based update cadence for ambient simulation. Close interactions stay
 * full-rate; background traffic accumulates elapsed time and catches up in larger,
 * bounded steps instead of spending the same CPU budget on every visible agent.
 */
export function getWorldSimulationInterval(distance: number): number {
  if (distance < 180) return 0;
  if (distance < 520) return 1 / 30;
  if (distance < 1100) return 0.1;
  return 0.25;
}

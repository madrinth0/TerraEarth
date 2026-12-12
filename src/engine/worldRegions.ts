import { DESTINATIONS } from '../data/destinations';
import type { DestinationId } from '../types';

/**
 * Shared continuous land-use field for the streamed world and authored city templates.
 *
 * Distances are measured in world metres. The returned weights deliberately overlap:
 * callers blend roads, buildings, terrain and vegetation instead of switching entire
 * subsystems at a single radius.
 */
export interface UrbanRegionSample {
  nearestDestinationId: DestinationId | null;
  distance: number;
  coreDensity: number;
  suburbDensity: number;
  fringeDensity: number;
  urbanDensity: number;
  buildingDensity: number;
  highRiseDensity: number;
  roadDensity: number;
  populationDensity: number;
  vegetationDensity: number;
}

const NON_URBAN_DESTINATIONS = new Set<DestinationId>([
  'grand-canyon',
  'giza',
  'dubai',
  'rio',
  'swiss-alps',
  'great-wall',
  'reykjavik',
]);

const CORE_START = 760;
const CORE_END = 1160;
const SUBURB_START = 900;
const SUBURB_END = 1360;
const SUBURB_FADE_START = 1900;
const SUBURB_FADE_END = 2500;
const FRINGE_START = 1900;
const FRINGE_END = 2500;
const FRINGE_FADE_START = 2700;
const FRINGE_FADE_END = 3400;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createUrbanRegionSample(): UrbanRegionSample {
  return {
    nearestDestinationId: null,
    distance: Number.POSITIVE_INFINITY,
    coreDensity: 0,
    suburbDensity: 0,
    fringeDensity: 0,
    urbanDensity: 0,
    buildingDensity: 0,
    highRiseDensity: 0,
    roadDensity: 0,
    populationDensity: 0,
    vegetationDensity: 1,
  };
}

/**
 * Samples the nearest urban destination without allocating when a reusable output
 * object is supplied. Natural landmarks are excluded because their own terrain
 * systems define the surrounding land use.
 */
export function sampleUrbanRegion(
  worldX: number,
  worldZ: number,
  out: UrbanRegionSample = createUrbanRegionSample()
): UrbanRegionSample {
  let nearestId: DestinationId | null = null;
  let nearestDistanceSq = Number.POSITIVE_INFINITY;

  for (let i = 0; i < DESTINATIONS.length; i++) {
    const destination = DESTINATIONS[i];
    if (NON_URBAN_DESTINATIONS.has(destination.id)) continue;

    const dx = worldX - destination.worldOrigin[0];
    const dz = worldZ - destination.worldOrigin[1];
    if (Math.abs(dx) > FRINGE_FADE_END || Math.abs(dz) > FRINGE_FADE_END) continue;

    const distanceSq = dx * dx + dz * dz;
    if (distanceSq < nearestDistanceSq) {
      nearestDistanceSq = distanceSq;
      nearestId = destination.id;
    }
  }

  const distance = Math.sqrt(nearestDistanceSq);
  const coreDensity = nearestId ? 1 - smoothstep(CORE_START, CORE_END, distance) : 0;
  const suburbDensity = nearestId
    ? smoothstep(SUBURB_START, SUBURB_END, distance) *
      (1 - smoothstep(SUBURB_FADE_START, SUBURB_FADE_END, distance))
    : 0;
  const fringeDensity = nearestId
    ? smoothstep(FRINGE_START, FRINGE_END, distance) *
      (1 - smoothstep(FRINGE_FADE_START, FRINGE_FADE_END, distance))
    : 0;

  out.nearestDestinationId = nearestId;
  out.distance = distance;
  out.coreDensity = coreDensity;
  out.suburbDensity = suburbDensity;
  out.fringeDensity = fringeDensity;
  out.urbanDensity = Math.min(1, coreDensity + suburbDensity * 0.82);
  out.buildingDensity = Math.min(1, coreDensity + suburbDensity * 0.76 + fringeDensity * 0.12);
  out.highRiseDensity = Math.min(1, coreDensity + suburbDensity * 0.46);
  out.roadDensity = Math.min(1, coreDensity * 0.96 + suburbDensity * 0.72 + fringeDensity * 0.2);
  out.populationDensity = Math.min(1, coreDensity + suburbDensity * 0.58 + fringeDensity * 0.08);
  out.vegetationDensity = Math.max(0, Math.min(1, 1 - coreDensity * 0.96 - suburbDensity * 0.5 - fringeDensity * 0.12));

  return out;
}

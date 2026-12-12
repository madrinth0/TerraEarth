import { DESTINATIONS } from '../data/destinations';
import type { DestinationId } from '../types';

/**
 * Shared continuous land-use field for the streamed world and authored city templates.
 *
 * Distances are measured in world metres. The returned weights deliberately overlap:
 * callers blend roads, buildings, terrain and vegetation instead of switching entire
 * subsystems at a single radius.
 */
export const CITY_TEMPLATE_RADIUS = 1200;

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
  residentialDensity: number;
  commercialDensity: number;
  industrialDensity: number;
  civicDensity: number;
  parkDensity: number;
}

const NON_URBAN_DESTINATIONS = new Set<DestinationId>([
  'grand-canyon',
  'giza',
  'swiss-alps',
  'great-wall',
]);

const CORE_START = 980;
const CORE_END = 1240;
const SUBURB_START = 1100;
const SUBURB_FADE_END = 2500;
const FRINGE_START = 1900;
const FRINGE_END = 2500;
const FRINGE_FADE_START = 2700;
const FRINGE_FADE_END = 3400;

const URBAN_GRID_CELL_SIZE = 4096;
interface UrbanGridEntry {
  cellX: number;
  cellZ: number;
  destination: (typeof DESTINATIONS)[number];
}

const urbanDestinationGrid = new Map<number, UrbanGridEntry[]>();
const urbanGridKey = (cellX: number, cellZ: number): number =>
  (Math.imul(cellX, 73856093) ^ Math.imul(cellZ, 19349663)) | 0;

for (const destination of DESTINATIONS) {
  if (NON_URBAN_DESTINATIONS.has(destination.id)) continue;
  const cellX = Math.floor(destination.worldOrigin[0] / URBAN_GRID_CELL_SIZE);
  const cellZ = Math.floor(destination.worldOrigin[1] / URBAN_GRID_CELL_SIZE);
  const key = urbanGridKey(cellX, cellZ);
  const bucket = urbanDestinationGrid.get(key);
  const entry = { cellX, cellZ, destination };
  if (bucket) bucket.push(entry);
  else urbanDestinationGrid.set(key, [entry]);
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function landUseHash(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix ^ salt, 374761393) ^ Math.imul(iz + salt * 17, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function landUseNoise(worldX: number, worldZ: number, scale: number, salt: number): number {
  const x = worldX * scale;
  const z = worldZ * scale;
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = landUseHash(ix, iz, salt);
  const b = landUseHash(ix + 1, iz, salt);
  const c = landUseHash(ix, iz + 1, salt);
  const d = landUseHash(ix + 1, iz + 1, salt);
  return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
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
    residentialDensity: 0,
    commercialDensity: 0,
    industrialDensity: 0,
    civicDensity: 0,
    parkDensity: 0,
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
  let coreDensity = 0;
  let suburbDensity = 0;
  let fringeDensity = 0;
  const cellX = Math.floor(worldX / URBAN_GRID_CELL_SIZE);
  const cellZ = Math.floor(worldZ / URBAN_GRID_CELL_SIZE);

  // Only inspect the 3x3 spatial neighbourhood that can contain destinations
  // within the 3.4km influence radius. This replaces a full atlas scan for every
  // terrain vertex and keeps the shared field cheap enough for streamed VR chunks.
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const candidateCellX = cellX + ox;
      const candidateCellZ = cellZ + oz;
      const bucket = urbanDestinationGrid.get(urbanGridKey(candidateCellX, candidateCellZ));
      if (!bucket) continue;

      for (let i = 0; i < bucket.length; i++) {
        const entry = bucket[i];
        if (entry.cellX !== candidateCellX || entry.cellZ !== candidateCellZ) continue;
        const destination = entry.destination;
        const dx = worldX - destination.worldOrigin[0];
        const dz = worldZ - destination.worldOrigin[1];
        if (Math.abs(dx) > FRINGE_FADE_END || Math.abs(dz) > FRINGE_FADE_END) continue;

        const distanceSq = dx * dx + dz * dz;
        if (distanceSq < nearestDistanceSq) {
          nearestDistanceSq = distanceSq;
          nearestId = destination.id;
        }

        const distance = Math.sqrt(distanceSq);
        const candidateCore = 1 - smoothstep(CORE_START, CORE_END, distance);
        const candidateSuburb = 1 - smoothstep(SUBURB_START, SUBURB_FADE_END, distance);
        const candidateFringe =
          smoothstep(FRINGE_START, FRINGE_END, distance) *
          (1 - smoothstep(FRINGE_FADE_START, FRINGE_FADE_END, distance));

        // Probabilistic union keeps overlapping city influence continuous rather
        // than switching abruptly at the nearest-city Voronoi boundary.
        coreDensity = 1 - (1 - coreDensity) * (1 - candidateCore);
        suburbDensity = 1 - (1 - suburbDensity) * (1 - candidateSuburb);
        fringeDensity = 1 - (1 - fringeDensity) * (1 - candidateFringe);
      }
    }
  }

  const distance = Math.sqrt(nearestDistanceSq);


  out.nearestDestinationId = nearestId;
  out.distance = distance;
  out.coreDensity = coreDensity;
  out.suburbDensity = suburbDensity;
  out.fringeDensity = fringeDensity;
  out.urbanDensity = Math.min(1, Math.max(coreDensity, suburbDensity * 0.82));
  out.buildingDensity = Math.min(1, Math.max(coreDensity, suburbDensity * 0.76 + fringeDensity * 0.12));
  out.highRiseDensity = Math.min(1, Math.max(coreDensity, suburbDensity * 0.62));
  out.roadDensity = Math.min(1, Math.max(coreDensity * 0.96, suburbDensity * 0.72 + fringeDensity * 0.2));
  out.populationDensity = Math.min(1, Math.max(coreDensity, suburbDensity * 0.58 + fringeDensity * 0.08));
  out.vegetationDensity = Math.max(0, Math.min(1, 1 - Math.max(coreDensity * 0.96, suburbDensity * 0.5 + fringeDensity * 0.12)));

  // Land use is a continuous, deterministic field rather than a per-chunk random
  // choice. Neighbouring chunks agree on broad districts regardless of stream order.
  const urbanStrength = out.urbanDensity;
  const commercialSignal = landUseNoise(worldX + 318, worldZ - 941, 0.00155, 17);
  const industrialSignal = landUseNoise(worldX - 1270, worldZ + 443, 0.00105, 43);
  const civicSignal = landUseNoise(worldX + 2111, worldZ + 87, 0.0021, 71);
  const greenSignal = landUseNoise(worldX - 503, worldZ - 1703, 0.0018, 109);
  const rawResidential = 0.34 + (1 - commercialSignal) * 0.2 + (1 - industrialSignal) * 0.12;
  const rawCommercial = 0.12 + smoothstep(0.42, 0.78, commercialSignal) * 0.72;
  const rawIndustrial = 0.04 + smoothstep(0.58, 0.88, industrialSignal) * 0.82;
  const rawCivic = 0.04 + smoothstep(0.62, 0.9, civicSignal) * 0.48;
  const landUseTotal = rawResidential + rawCommercial + rawIndustrial + rawCivic;

  // Green districts are real land-use exclusions, not just extra grass painted
  // over the same building density. This leaves connected breathing room inside
  // dense cities and gives park areas a stronger vegetation budget.
  out.parkDensity = urbanStrength * smoothstep(0.48, 0.84, greenSignal) * 0.72;
  const parkSuppression = out.parkDensity * 0.78;
  const built = out.buildingDensity * (1 - parkSuppression);
  out.buildingDensity = built;
  out.highRiseDensity *= 1 - out.parkDensity * 0.92;
  out.populationDensity *= 1 - out.parkDensity * 0.58;
  out.vegetationDensity = Math.max(out.vegetationDensity, out.parkDensity * 0.94);
  out.residentialDensity = built * rawResidential / landUseTotal;
  out.commercialDensity = built * rawCommercial / landUseTotal;
  out.industrialDensity = built * rawIndustrial / landUseTotal;
  out.civicDensity = built * rawCivic / landUseTotal;

  return out;
}


/**
 * Shared exact chunk-footprint test used by both authored city terrain and the
 * infinite streamer. Keeping ownership in one place prevents overlap and holes
 * where the two render paths meet, including when the city origin is off-grid.
 */
export function isCityTerrainChunkOwned(
  chunkX: number,
  chunkZ: number,
  worldOriginX: number,
  worldOriginZ: number,
  chunkSize: number,
  radius: number
): boolean {
  const half = chunkSize * 0.5;
  const nearestX = Math.max(0, Math.abs(chunkX * chunkSize - worldOriginX) - half);
  const nearestZ = Math.max(0, Math.abs(chunkZ * chunkSize - worldOriginZ) - half);
  return nearestX * nearestX + nearestZ * nearestZ < radius * radius;
}

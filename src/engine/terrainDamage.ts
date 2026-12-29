export interface TerrainCrater {
  x: number;
  z: number;
  radius: number;
  depth: number;
}

const craters: TerrainCrater[] = [];
const craterBins = new Map<string, TerrainCrater[]>();
const MAX_CRATERS = 72;
const BIN_SIZE = 256;

function craterBinsFor(crater: TerrainCrater): string[] {
  const reach = crater.radius * 1.18;
  const maxX = Math.floor((crater.x + reach) / BIN_SIZE);
  const maxZ = Math.floor((crater.z + reach) / BIN_SIZE);
  const keys: string[] = [];
  for (let x = Math.floor((crater.x - reach) / BIN_SIZE); x <= maxX; x++) {
    for (let z = Math.floor((crater.z - reach) / BIN_SIZE); z <= maxZ; z++) keys.push(`${x},${z}`);
  }
  return keys;
}

/** Fills every crater in and returns them, so the ground around each can be redrawn. */
export function clearTerrainDamage(): TerrainCrater[] {
  craterBins.clear();
  return craters.splice(0);
}

/** Persistent, deterministic heightfield deformation shared by terrain and collision queries. */
export function getTerrainDamageOffset(x: number, z: number): number {
  if (craters.length === 0) return 0;
  const bin = craterBins.get(`${Math.floor(x / BIN_SIZE)},${Math.floor(z / BIN_SIZE)}`);
  if (!bin) return 0;
  let offset = 0;
  for (const crater of bin) {
    const far = Math.hypot(x - crater.x, z - crater.z) / crater.radius;
    if (far >= 1.18) continue;
    const bowl = Math.pow(Math.max(0, 1 - (far / 0.86) ** 2), 1.15);
    const rim = Math.exp(-((far - 0.91) ** 2) / 0.012) * 0.19;
    offset += crater.depth * (rim - bowl);
  }
  return offset;
}

/** Digs a crater and returns every one whose ground changed: this one, and the oldest if it was filled in to make room. */
export function createTerrainCrater(x: number, z: number, radius: number, depth: number): TerrainCrater[] {
  const crater = { x, z, radius: Math.min(180, Math.max(3.5, radius)), depth };
  craters.push(crater);
  for (const key of craterBinsFor(crater)) {
    const bin = craterBins.get(key);
    if (bin) bin.push(crater);
    else craterBins.set(key, [crater]);
  }
  if (craters.length <= MAX_CRATERS) return [crater];
  const oldest = craters.shift()!;
  for (const key of craterBinsFor(oldest)) {
    const bin = craterBins.get(key);
    if (bin) bin.splice(bin.indexOf(oldest), 1);
  }
  return [crater, oldest];
}

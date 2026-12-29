import * as THREE from 'three';

const SIZE = 512;
let tile: THREE.DataTexture | null = null;

/**
 * A square of cratered ground that repeats without a seam: red and green hold the slope along x and
 * z (0.5 is level), blue the height, alpha the freshness of the nearest rim. Laid over itself at
 * several sizes it stands in for all the craters too small or too far off to be modelled. Shared by
 * every world and kept for the life of the page.
 */
export function craterTile(): THREE.DataTexture {
  if (tile) return tile;
  const height = new Float32Array(SIZE * SIZE), rim = new Float32Array(SIZE * SIZE);
  let seed = 9;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };
  const COUNT = 620;
  for (let i = 0; i < COUNT; i++) {
    // Big ones first; the small ones that came later sit on top of them.
    const share = i / COUNT, r = Math.max(2.2, 58 * (0.035 + 0.965 * (1 - share) ** 16) * (0.6 + 0.6 * rand()));
    const x = rand() * SIZE, z = rand() * SIZE, wear = 0.25 + 0.75 * rand() ** 1.5, reach = Math.ceil(r * 2.1);
    const wobble = rand() * 6.28;
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const px = Math.floor(x) + dx, pz = Math.floor(z) + dz, ax = px - x, az = pz - z, turn = Math.atan2(az, ax);
      const d = (Math.hypot(ax, az) / r) * (1 + 0.05 * Math.sin(turn * 3 + wobble) + 0.03 * Math.sin(turn * 7 + wobble * 2));
      if (d > 2.1) continue;
      const at = (((pz % SIZE) + SIZE) % SIZE) * SIZE + (((px % SIZE) + SIZE) % SIZE);
      const lip = Math.exp(-((d - 1) ** 2) * (d < 1 ? 40 : 8));
      if (d < 1) height[at] = height[at] * (0.35 + 0.65 * d * d) + Math.max(d * d - 1, -0.82) * r * 0.32 * wear;
      height[at] += lip * r * 0.1 * wear;
      rim[at] = Math.max(rim[at] * (d < 1 ? 0.6 : 1), lip * wear);
    }
  }
  const data = new Uint8Array(SIZE * SIZE * 4), wrap = (v: number) => (v + SIZE) % SIZE;
  const byte = (v: number) => THREE.MathUtils.clamp(Math.round(v * 255), 0, 255);
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    const i = z * SIZE + x;
    const sx = (height[z * SIZE + wrap(x + 1)] - height[z * SIZE + wrap(x - 1)]) * 0.5, sz = (height[wrap(z + 1) * SIZE + x] - height[wrap(z - 1) * SIZE + x]) * 0.5;
    data.set([byte(sx * 0.5 + 0.5), byte(sz * 0.5 + 0.5), byte(0.6 + height[i] / 40), byte(rim[i])], i * 4);
  }
  tile = new THREE.DataTexture(data, SIZE, SIZE);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.magFilter = THREE.LinearFilter;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.anisotropy = 4;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}

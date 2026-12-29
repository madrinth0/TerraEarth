import { fbm as signedFbm, noise2 as signedNoise } from './rockForms';

/** Noise and craters every world's height is made of; all in [0, 1] unless said otherwise. */
export const fbm = (x: number, z: number, seed: number, octaves: number) => signedFbm(x, z, seed, octaves) * 0.5 + 0.5;
export const noise2 = (x: number, z: number, seed: number) => signedNoise(x, z, seed) * 0.5 + 0.5;

export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return ((a >>> 8) & 0xffffff) / 0x1000000; };
}
function cell(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One size class of impact craters: bowls with a raised rim, overlapping at random. */
export function craters(x: number, z: number, size: number, share: number, seed: number): number {
  const cx = Math.floor(x / size), cz = Math.floor(z / size);
  let h = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = cx + i, b = cz + j;
    if (cell(a, b, seed) > share) continue;
    const r = size * (0.16 + 0.3 * cell(a, b, seed + 5) ** 2);
    const d = Math.hypot(x - (a + 0.2 + 0.6 * cell(a, b, seed + 1)) * size, z - (b + 0.2 + 0.6 * cell(a, b, seed + 2)) * size) / r;
    if (d > 2.2) continue;
    const depth = r * (r > 60 ? 0.2 : 0.3);
    if (d < 1) h += (d * d - 1) * depth + (r > 70 ? Math.exp(-d * d * 60) * depth * 0.5 : 0);
    h += Math.exp(-((d - 1) ** 2) * (d < 1 ? 40 : 7)) * depth * 0.28;
  }
  return h;
}

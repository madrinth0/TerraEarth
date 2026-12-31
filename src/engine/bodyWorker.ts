import type { BufferGeometry } from 'three';
import { buildAlienParts, type AlienKind } from './alienModels';
import { buildFineAnimal } from './animalForms';
import { buildFineParts } from './humanForms';

/** Sculpts bodies away from the frame: each takes far longer than a frame lasts. */
self.onmessage = ({ data }: MessageEvent<string>) => {
  const parts: Record<string, BufferGeometry> = data === 'people' ? buildFineParts() : data.startsWith('alien-') ? buildAlienParts(data.slice(6) as AlienKind) : buildFineAnimal(data);
  const out = Object.entries(parts).map(([name, g]) => ({
    name, userData: g.userData, index: new Uint32Array(g.index!.array),
    attributes: Object.entries(g.attributes).map(([key, a]) => ({ key, size: a.itemSize, array: new Float32Array(a.array) })),
  }));
  (self as unknown as Worker).postMessage({ job: data, out }, out.flatMap((p) => [p.index.buffer, ...p.attributes.map((a) => a.array.buffer)]));
};
export type Forged = Array<{ name: string; userData: Record<string, unknown>; index: Uint32Array; attributes: Array<{ key: string; size: number; array: Float32Array }> }>;

import * as THREE from 'three';
import type { Forged } from './bodyWorker';

let worker: Worker | null = null;
const jobs = new Map<string, Promise<Record<string, THREE.BufferGeometry>>>(), waiting = new Map<string, (parts: Record<string, THREE.BufferGeometry>) => void>();

/**
 * Finely sculpted parts, made once in the background: 'people', 'alien-' and its kind, or the name of an animal. Until
 * they come, and for good where workers are not to be had, the simple figures stand in.
 * The geometries are kept for the whole visit and shared; never dispose of them.
 */
export function forge(job: string): Promise<Record<string, THREE.BufferGeometry>> {
  let made = jobs.get(job);
  if (made) return made;
  if (!worker) {
    worker = new Worker(new URL('./bodyWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ job: string; out: Forged }>) => {
      const parts: Record<string, THREE.BufferGeometry> = {};
      for (const { name, userData, index, attributes } of data.out) {
        const g = (parts[name] = new THREE.BufferGeometry());
        for (const { key, size, array } of attributes) g.setAttribute(key, new THREE.BufferAttribute(array, size));
        g.userData = userData;
        g.setIndex(new THREE.BufferAttribute(index, 1));
      }
      waiting.get(data.job)?.(parts);
      waiting.delete(data.job);
    };
    worker.onerror = (event) => console.warn('Body worker failed; simple figures stay.', event.message);
  }
  jobs.set(job, (made = new Promise((done) => waiting.set(job, done))));
  worker.postMessage(job);
  return made;
}

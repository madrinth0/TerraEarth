import type * as THREE from 'three';
import type { NewsItem, NewsKind } from './ledger';

/** Where the famous things stand, from the middle of their city: name, x, z, reach. */
const LANDMARKS: Record<string, ReadonlyArray<readonly [name: string, x: number, z: number, reach: number]>> = {
  'new-york': [['the Empire State Building', 0, 0, 40], ['One World Trade Center', -262, 160, 45], ['the Chrysler Building', 150, -135, 38], ['the Brooklyn Bridge', 390, 70, 130]],
  'san-francisco': [['the Golden Gate Bridge', 0, 15, 150], ['the Transamerica Pyramid', 185, -265, 40], ['Alcatraz', 345, -25, 60]],
  london: [['the Shard', 115, -68, 40], ['the Gherkin', 20, -210, 36], ['Big Ben', -265, -135, 70], ['Tower Bridge', -10, 38, 100], ['the London Eye', -225, 92, 60]],
  paris: [['the Eiffel Tower', 0, 0, 70], ['the Arc de Triomphe', -215, -275, 40], ['the Louvre', 245, -215, 70]],
  tokyo: [['Tokyo Tower', 0, 0, 55], ['the Skytree', -250, -320, 50]],
  dubai: [['the Burj Khalifa', 0, 0, 60], ['the Burj Al Arab', 306, 200, 55]],
  giza: [['the Great Pyramid', 0, 0, 115], ['the Sphinx', 195, 150, 50]],
  rome: [['the Colosseum', 0, 0, 75], ['the Pantheon', -210, -130, 45]],
  athens: [['the Parthenon', 0, 0, 60]],
  'taj-mahal': [['the Taj Mahal', 0, 0, 90]],
  sydney: [['the Opera House', 115, 50, 75], ['the Harbour Bridge', 60, 225, 130]],
  rio: [['Christ the Redeemer', -90, -90, 40]],
  reykjavik: [['Hallgrímskirkja', 0, -40, 50]],
  disneyland: [['the fairy-tale castle', 0, 0, 45]],
};
/** The well-known thing at this point of a city. `first` is what the place is known for, when nobody has mapped it. */
export function landmarkAt(hub: string, x: number, z: number, first?: string): string | null {
  const known = LANDMARKS[hub];
  if (known) return known.find(([, lx, lz, reach]) => Math.hypot(x - lx, z - lz) < reach)?.[0] ?? null;
  return first && Math.hypot(x, z) < 34 ? (/^the /i.test(first) ? first : `the ${first}`) : null;
}
/** What there is to see in a city, from its middle. */
export const sights = (hub: string, first?: string): ReadonlyArray<readonly [name: string, x: number, z: number, reach: number]> => LANDMARKS[hub] ?? (first ? [[/^the /i.test(first) ? first : `the ${first}`, 0, 0, 40]] : []);
const capital = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** What the headline says. `what` is the thing it happened to. */
const HEADLINES: Record<NewsKind, ReadonlyArray<(what: string, place: string) => string>> = {
  landmark: [(w, p) => `${capital(w)} has come down. ${p} looks up, and there is only sky`, (w, p) => `${capital(w)} is gone. Postcards in ${p} sell out by noon`],
  ruins: [(w, p) => `${capital(w)} buildings down in ${p}. Mayor asks everybody to stop leaning on things`, (w, p) => `Whole streets of ${p} are rubble: ${w} buildings, and counting`],
  incursion: [(_, p) => `Second Earth seen over ${p}. Experts recommend not being here`],
  space: [(w) => `${capital(w)} has been destroyed. Astronomers say it was there this morning`, (w) => `${capital(w)}, gone. Insurers check the small print for "planetary"`],
  crash: [(w, p) => `${capital(w)} vehicles wrecked in ${p}. Police: "We counted twice"`, (w, p) => `Pile-up in ${p}: ${w} vehicles, no two of them the right way up`],
  crime: [(_, p) => `Crime spree in ${p}. Police want to speak to somebody who looks exactly like you`],
};
/** What people in the street say about it, first and when asked. */
const TALK: Record<NewsKind, readonly [string, string]> = {
  landmark: ['Did you hear about WHAT? I keep looking up at the place where it was.', 'They say it came down in minutes. My mother has a fridge magnet of it. She has not put it away.'],
  ruins: ['Half the street is on the floor. I walked to work over somebody’s bathroom.', 'The rents have dropped, so there is that. Mind the glass.'],
  incursion: ['There was another Earth in the sky. I waved. I think I waved back.', 'I have decided it was a very large balloon. Please do not correct me.'],
  space: ['Have you looked up lately? WHAT is gone. Gone!', 'It is a long way off, they say. So was the last one.'],
  crash: ['Did you see that pile-up? I am walking everywhere from now on.', 'WHAT cars, all at once. The tow truck driver cried. With joy, I think.'],
  crime: ['Careful round here. Somebody has been robbing the place blind.', 'The police gave out a description. Tall-ish. Two arms. Hold on, turn round a moment.'],
};
export const headline = (kind: NewsKind, what: string, place: string, turn: number): string => HEADLINES[kind][turn % HEADLINES[kind].length](what, place);
export const gossip = (item: NewsItem): [string, string] => TALK[item.kind].map((t) => t.replace('WHAT', t.startsWith('WHAT') ? capital(item.what) : item.what)) as [string, string];

/** Puts the headline on the two largest hoardings of a city. The rest go on selling fizzy drinks. */
export function paintHoardings(city: THREE.Object3D, line: string): void {
  const map = ((city.getObjectByName('CityAdScreens') as THREE.Mesh | undefined)?.material as THREE.MeshBasicMaterial | undefined)?.map;
  const canvas = map?.image as HTMLCanvasElement | undefined, ctx = canvas?.getContext('2d');
  if (!map || !ctx) return;
  for (const x of [0, 1024]) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.fillStyle = '#10131c'; ctx.fillRect(0, 0, 1024, 512);
    ctx.fillStyle = '#c8102e'; ctx.fillRect(0, 0, 1024, 112);
    ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle';
    ctx.font = '800 64px system-ui, sans-serif'; ctx.fillText('BREAKING NEWS', 44, 60, 940);
    wrap(ctx, line, 44, 190, 936, 66, 5, '600 54px system-ui, sans-serif');
    ctx.restore();
  }
  map.needsUpdate = true;
}

export function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, step: number, most: number, font: string): void {
  ctx.font = font;
  let line = '', n = 1;
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width && n < most) { ctx.fillText(line, x, y); y += step; n++; line = word; } else line = next;
  }
  ctx.fillText(line, x, y, width);
}

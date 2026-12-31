import type { Object3D, Vector3 } from 'three';
import type { NpcDialogueSession } from '../../types';

/** The six tools left over from building the Orrery. */
export type StoneKind = 'star' | 'glass' | 'seam' | 'coal' | 'knot' | 'breath';
export const STONES: readonly StoneKind[] = ['star', 'glass', 'seam', 'coal', 'knot', 'breath'];
/** The one list of their colours: the models take theirs from here. */
export const STONE_COLOR: Record<StoneKind, string> = { star: '#bfeeff', glass: '#ffc46b', seam: '#ff9ad8', coal: '#ff6a2a', knot: '#8dffc9', breath: '#c9b4ff' };

/** What the quest list shows for one quest. */
export interface QuestView {
  id: string;
  title: string;
  /** One or two sentences for somebody deciding whether to start. */
  summary: string;
  state: 'locked' | 'open' | 'active' | 'done';
  /** The current step, when active. */
  objective?: string;
  /** Steps done and steps in all. */
  progress?: readonly [number, number];
  /** Paths to pick between, when the story waits for a decision. */
  choices?: readonly { id: string; label: string }[];
  /** What stands on its button, or in place of "Done", when the usual word does not fit. */
  verb?: string;
}

/** Relics in the player's hands. The god-tool menus read it to show the powers that come with them. */
export const heldRelics = new Set<StoneKind>();

// --- How a tale is written down ---------------------------------------------------------------

export type People = 'vesh' | 'korrim' | 'threll' | 'ombari' | 'sporrel';
/** Somebody to talk to. A `voice` has no body and is heard wherever the player stands. */
export interface Person { name: string; role: string; figure: 'regent' | 'puppet' | People | 'voice'; seed?: number }

/**
 * An answer the player can give: what it says, the line it leads to (null ends the talk), and what it does.
 * Doings: `next`, `set f`, `clear f`, `relic kind`, `drop kind`, `like people n`, `step label`, `start quest`, `quit`,
 * `quiet share`, `go place`, `deed world deed`, `incursion`, `lamp n`; and the conditions `if f` and `not f`, which hide the answer.
 */
export type Pick = readonly [label: string, to: string | null, ...doings: string[]];
export type Talk = Readonly<Record<string, { say: string | readonly string[]; by?: string; picks: readonly Pick[] }>>;

/** Another Earth: the one we have, under other rules. */
export interface Dress {
  name: string;
  preset: 'golden-hour' | 'crisp-noon' | 'twilight' | 'night';
  weather: 'clear' | 'partly-cloudy' | 'overcast' | 'fog' | 'rain' | 'storm' | 'snow' | 'sandstorm';
  haze: number;
  look: 'natural' | 'cinematic' | 'vivid' | 'off';
  /** Pull of the ground, and share of the usual people and traffic. */
  gravity: number; people: number; traffic: number;
  /** Not a city at all, but the hall of the Orrery. */
  hall?: boolean;
}

interface Common { goal: string; /** For `step label`. */ label?: string; /** Another Earth to be in, or home; the last one lasts until changed. */ world?: string }
export type Step = Common & (
  /** Someone stands ahead and speaks when the player comes near. */
  | { kind: 'talk'; who: string; talk: Talk; far?: number; pose?: 'down' }
  /** A tear to walk through. */
  | { kind: 'door'; to: string; color: string }
  /** A place, or a relic lying there. */
  | { kind: 'reach'; far: number; up?: number; relic?: StoneKind }
  /** Something the engine reports. */
  | { kind: 'event'; on: string; detail?: string; count?: number; offer?: readonly [label: string, place: string] }
  | { kind: 'fight'; foe: 'puppet' | People; waves: readonly number[]; boss?: 'regent' | People }
  | { kind: 'race'; marks: number; gap: number; seconds: number }
  /** Marks that light one after another, to be touched in the same order; `length` of the longest run. */
  | { kind: 'order'; marks: number; length: number }
  /** `drift` is how far each of them wanders on the wind. */
  | { kind: 'gather'; count: number; spread: number; drift?: number }
  /** Somebody who runs away, to be caught `catches` times. */
  | { kind: 'chase'; who: 'puppet' | People; catches: number }
  /** Coals that fall on a lamp, so many in each wave. */
  | { kind: 'rain'; waves: readonly number[] }
  /** Stand quite still inside the circle. */
  | { kind: 'still'; seconds: number });

export interface Quest {
  id: string; title: string; summary: string;
  /** Flags or finished quests it waits for; any starting with `!` must be absent. */
  needs?: readonly string[];
  /** Left out of the list until it can be started. */
  hidden?: boolean;
  /** Can be done again. */
  again?: boolean;
  /** Paid and scored: by seconds taken or by how many were missed, up to so many for gold and for silver. */
  job?: { by: 'time' | 'missed'; gold: number; silver: number; pay: number };
  steps: readonly Step[];
}

/** Everything the story may ask of the engine. */
export interface StoryWorld {
  scene: { add(o: Object3D): unknown; remove(o: Object3D): unknown };
  eye: Vector3;
  /** The way the player looks, level with the ground. */
  facing(): number;
  ground(x: number, z: number): number;
  /** Room to stand: not in a wall, not under water. */
  free(x: number, z: number): boolean;
  /** Whether a point is inside a building. */
  wall(x: number, y: number, z: number): boolean;
  /**
   * Where the player is. `on` is null on the way somewhere. `spot` names the city or the world, `kind` the sort
   * of world, `from` the place where visitors arrive, and `folk` whoever of a town stands within a word's reach.
   */
  where(): { on: 'earth' | 'world' | 'space' | 'inside' | null; place: string; hub: string | null; spot: string | null; kind: string | null; from: { x: number; z: number }; folk: { kind: People; seed: number } | null };
  show(session: NpcDialogueSession | null): void;
  fade(label: string, change: () => void): void;
  /** `burns` says of each lamp in the hall of the Orrery whether it is lit. */
  wear(dress: Dress | null, burns: (lamp: string) => boolean): void;
  /** Sets the player down, at the height they were above the ground. */
  put(x: number, y: number, z: number): void;
  go(place: string): void;
  /** Where somebody might wait for the player in this city, if they are near it. */
  corner(): { x: number; z: number } | null;
  incursion(): void;
  /** People in the street within reach, as x, z pairs. */
  crowd(x: number, z: number, reach: number): number[];
  burst(x: number, y: number, z: number, size: number): void;
  // What the six tools do to the world.
  blast(x: number, y: number, z: number): void;
  /** Slows everything to a stop, or lets it go on. Says which it now is. */
  still(): boolean;
  /** Puts back what was broken. */
  mend(): void;
  /** Turns the nearest thing to a point into something else, and says what. */
  swap(x: number, y: number, z: number): string | null;
  /** People round a point walk after the player; again, and they go their ways. Gives how many. */
  follow(x: number, z: number): number;
  /** Raises everybody lying within reach. */
  raise(x: number, z: number): number;
  sound: StorySound;
  buzz(strength: number): void;
  /** Money for the player, and what for. */
  pay(amount: number, why: string): void;
}
export interface StorySound {
  near(x: number, y: number, z: number): StorySound;
  /** Says a line in the voice of `who`; an empty line stops it. */
  speak(line: string, who: number): void;
  playRingChime(combo: number): void; playFreezeChime(): void; playLaserPulse(): void; playShockwaveSlam(): void;
  playMetalCrunch(intensity?: number): void; playTeleportWhoosh(): void; playExplosion(intensity?: number): void;
}

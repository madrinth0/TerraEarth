export type StoneKind = 'space' | 'time' | 'reality' | 'power' | 'mind' | 'soul';
export const STONES: readonly StoneKind[] = ['space', 'time', 'reality', 'power', 'mind', 'soul'];
export const STONE_COLOR: Record<StoneKind, string> = { space: '#2f7bff', time: '#2fe07a', reality: '#ff2b3a', power: '#a63cff', mind: '#ffd42e', soul: '#ff8a1f' };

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
}

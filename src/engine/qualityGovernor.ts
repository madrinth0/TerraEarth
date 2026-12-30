/** Shared by every level-of-detail system: 1 is full detail, smaller pulls their distances in. */
export const detailBudget = { scale: 1 };

export interface QualityStep {
  /** Multiplies the distances at which props, crowds and building ornament are drawn. */
  detail: number;
  /** Frames between planar reflection updates. */
  reflectionInterval: number;
  /** 0 keeps the profile's foveation, 1 is the strongest the headset offers. */
  foveation: number;
  /** Ask the headset for its 72 Hz mode. */
  lowRefresh: boolean;
  grass: boolean;
  /** Desktop only, where resolution can change at any time. */
  pixelRatio: number;
  /** Headset only: share of each eye's width and height that is drawn, where the browser allows it. */
  viewport: number;
}

/** Cheapest visual loss first. */
export const QUALITY_STEPS: ReadonlyArray<QualityStep> = [
  { detail: 1, reflectionInterval: 2, foveation: 0, lowRefresh: false, grass: true, pixelRatio: 1, viewport: 1 },
  { detail: 0.85, reflectionInterval: 3, foveation: 0.6, lowRefresh: false, grass: true, pixelRatio: 0.9, viewport: 1 },
  { detail: 0.7, reflectionInterval: 4, foveation: 1, lowRefresh: true, grass: true, pixelRatio: 0.8, viewport: 0.85 },
  { detail: 0.52, reflectionInterval: 6, foveation: 1, lowRefresh: true, grass: false, pixelRatio: 0.7, viewport: 0.75 },
  { detail: 0.38, reflectionInterval: 10, foveation: 1, lowRefresh: true, grass: false, pixelRatio: 0.6, viewport: 0.66 },
];

const WINDOW_SECONDS = 1.5;

/**
 * Decides how much quality the machine can afford from the frame rate it actually delivers.
 *
 * It gives quality up quickly and takes it back slowly. A step that had to be undone soon after it
 * was regained waits twice as long next time, so the picture settles instead of flickering between two levels.
 */
export class QualityGovernor {
  level = 0;
  private frames = 0;
  private time = 0;
  private slow = 0;
  private steady = 0;
  private hold = 6;
  private sinceRaise = Infinity;

  reset(): void {
    this.level = this.frames = this.time = this.slow = this.steady = 0;
    this.hold = 6;
    this.sinceRaise = Infinity;
  }

  /** Feed every frame; returns true when the level changed. */
  update(frameSeconds: number, targetFps: number): boolean {
    // A pause (tab hidden, headset off) says nothing about rendering cost.
    if (frameSeconds > 1) return false;
    this.frames++;
    this.time += frameSeconds;
    if (this.time < WINDOW_SECONDS) return false;
    const ratio = this.frames / this.time / targetFps;
    this.sinceRaise += this.time;
    this.frames = this.time = 0;
    if (ratio < 0.92) {
      this.steady = 0;
      // One bad window can be a loading hitch; a collapse or a second one is not.
      if (++this.slow < 2 && ratio > 0.6) return false;
      this.slow = 0;
      if (this.level >= QUALITY_STEPS.length - 1) return false;
      if (this.sinceRaise < 20) this.hold = Math.min(80, this.hold * 2);
      this.level++;
      return true;
    }
    this.slow = 0;
    if (ratio < 0.97 || this.level === 0 || ++this.steady < this.hold) return false;
    this.steady = 0;
    this.sinceRaise = 0;
    this.level--;
    return true;
  }
}

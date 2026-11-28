/**
 * 100% procedural Web Audio API sound engine for flight slipstream,
 * altitude harmonic drone, checkpoint ring chimes, and UI interaction cues.
 */
export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private enabled = false;
  private initialized = false;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled && !this.initialized) {
      this.init();
    }
    if (this.ctx && this.masterGain) {
      if (enabled && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(enabled ? 0.35 : 0.0, now, 0.12);
    }
  }

  private init(): void {
    if (this.initialized) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0.0;
      master.connect(ctx.destination);

      // Procedural pink-ish noise buffer for aerodynamic airflow
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        output[i] = (b0 + b1 + b2 + white * 0.015) * 1.4;
      }

      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 260;
      windFilter.Q.value = 1.2;

      const windGain = ctx.createGain();
      windGain.gain.value = 0.12;

      noiseSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      noiseSource.start();

      // Subtle atmospheric glide harmonic
      const droneOsc = ctx.createOscillator();
      droneOsc.type = 'sine';
      droneOsc.frequency.value = 72;

      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.04;

      droneOsc.connect(droneGain);
      droneGain.connect(master);
      droneOsc.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.windFilter = windFilter;
      this.windGain = windGain;
      this.droneOsc = droneOsc;
      this.droneGain = droneGain;
      this.initialized = true;
    } catch {
      // Ignore audio initialization errors if blocked by browser autoplay policy
    }
  }

  public updateFlight(speedKmh: number, altitudeMeters: number): void {
    if (!this.enabled || !this.ctx || !this.windFilter || !this.windGain || !this.droneOsc || !this.droneGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, speedKmh / 650);
    const altNorm = Math.min(1, Math.max(0, altitudeMeters / 900));

    this.windFilter.frequency.setTargetAtTime(180 + speedNorm * 1400, now, 0.08);
    this.windFilter.Q.setTargetAtTime(0.8 + speedNorm * 2.2, now, 0.08);
    this.windGain.gain.setTargetAtTime(0.06 + speedNorm * 0.42, now, 0.08);

    this.droneOsc.frequency.setTargetAtTime(62 + speedNorm * 58 + altNorm * 24, now, 0.1);
    this.droneGain.gain.setTargetAtTime(0.02 + speedNorm * 0.055, now, 0.1);
  }

  public playRingChime(combo: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const baseFreq = 440 * Math.pow(1.05946, Math.min(combo * 2, 14));
    const notes = [baseFreq, baseFreq * 1.25, baseFreq * 1.5];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.045 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.45);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.5);
    });
  }

  public playTeleportWhoosh(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.45);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}

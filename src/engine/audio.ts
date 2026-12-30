/**
 * 100% procedural Web Audio API sound engine for flight slipstream,
 * altitude harmonic drone, checkpoint ring chimes, and UI interaction cues.
 */
/** Sounds that must be heard even when the street is full of small ones. */
const GREAT = new Set(['playExplosion', 'playCollapse', 'playShockwaveSlam', 'playSonicBoom', 'playIncoming', 'playLightningCrack']);

/** What the place sounds like, each from 0 to 1. */
export interface Surroundings { people: number; traffic: number; birds: number; surf: number; room: number }
const BEDS: Record<Exclude<keyof Surroundings, 'birds'>, { type: BiquadFilterType; hz: number; q: number; level: number; rate: number; sway: number; every: number }> = {
  people: { type: 'bandpass', hz: 520, q: 1.1, level: 0.16, rate: 1.31, sway: 0.4, every: 2.7 },
  traffic: { type: 'lowpass', hz: 190, q: 0.6, level: 0.3, rate: 0.62, sway: 0.3, every: 7.3 },
  surf: { type: 'lowpass', hz: 780, q: 0.5, level: 0.2, rate: 0.87, sway: 0.75, every: 8.9 },
  room: { type: 'lowpass', hz: 240, q: 0.7, level: 0.13, rate: 0.74, sway: 0.1, every: 11 },
};
type Lasting = 'siren0' | 'siren1' | 'hole' | 'tornado' | 'fire';
interface LastingVoice { gain: GainNode; side: StereoPannerNode; dull: BiquadFilterNode; notes: OscillatorNode[]; level: number; heldAt: number; far: number }

export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private slowMoFilter: BiquadFilterNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private tkOsc: OscillatorNode | null = null;
  private tkGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;
  private weatherGain: GainNode | null = null;
  private spaceOscA: OscillatorNode | null = null;
  private spaceOscB: OscillatorNode | null = null;
  private spaceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private initialized = false;
  private timeScale = 1.0;
  /** When each kind of sound last began, so that one never silences another. */
  private readonly lastPlayed = new Map<string, number>();
  private readonly voiceEnds: number[] = [];
  /** World matrix of the listener's head. */
  public ear: { elements: ArrayLike<number> } | null = null;
  private spot: [number, number, number] | null = null;
  private voice: AudioNode | null = null;
  private lastStepTime = 0;

  private volume = 1;
  public setVolume(volume: number): void {
    this.volume = volume;
  }

  private talking: { gain: GainNode; tone: OscillatorNode } | null = null;
  /**
   * Says a line aloud, or stops with an empty one. `who` keeps each to one voice; below nought they are not human.
   * The device's own voices are used where it has any; otherwise a murmur that follows the words.
   */
  public speak(line: string, who: number): void {
    const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis, ctx = this.ctx;
    synth?.cancel();
    if (this.talking && ctx) { this.talking.gain.gain.cancelScheduledValues(ctx.currentTime); this.talking.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02); this.talking.tone.stop(ctx.currentTime + 0.1); this.talking = null; }
    // What stands in brackets is done, not said.
    const text = line.replace(/\([^)]*\)/g, '').trim();
    if (!text || !this.enabled) return;
    // Only voices that live on the device: the others send what is said to somebody's server.
    const voices = who < 0 ? [] : synth?.getVoices().filter((v) => v.localService && v.lang.startsWith('en')) ?? [], turn = (Math.abs(who) * 0.618034) % 1;
    if (synth && voices.length) {
      const said = new SpeechSynthesisUtterance(text);
      said.voice = voices[who % voices.length]; said.pitch = 0.75 + turn * 0.6; said.rate = 0.96 + ((who * 0.37) % 1) * 0.2; said.volume = Math.min(1, this.volume);
      synth.speak(said);
      return;
    }
    if (!ctx || !this.slowMoFilter) return;
    const tone = ctx.createOscillator(), gain = ctx.createGain(), low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter(), base = who < 0 ? [62, 540, 330, 180, 88][-1 - who] ?? 140 : 95 + turn * 135;
    tone.type = who === -3 ? 'sine' : 'sawtooth';
    low.type = high.type = 'bandpass'; low.Q.value = 5; high.Q.value = 8;
    tone.connect(low).connect(gain); tone.connect(high).connect(gain); gain.connect(this.slowMoFilter);
    gain.gain.value = 0;
    // Two resonances wander from vowel to vowel, as those of a mouth do.
    const vowels = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [640, 1190]], wide = who < 0 ? 0.6 + turn : 0.9 + turn * 0.3;
    let at = ctx.currentTime + 0.05;
    for (const [i, word] of text.split(/\s+/).slice(0, 60).entries()) {
      const beats = Math.max(1, Math.min(4, Math.round(word.replace(/[^aeiouy]/gi, '').length * 0.8)));
      for (let k = 0; k < beats; k++) {
        const v = vowels[(word.charCodeAt(k % word.length) + k * 5) % vowels.length], long = 0.085 + ((word.length * 7 + k * 3) % 5) * 0.012, lift = 1 + Math.sin(i * 1.7 + k) * 0.09 + (/\?$/.test(word) ? 0.18 : 0);
        tone.frequency.setTargetAtTime(base * lift, at, 0.02);
        low.frequency.setTargetAtTime(v[0] * wide, at, 0.018); high.frequency.setTargetAtTime(v[1] * wide, at, 0.018);
        gain.gain.setTargetAtTime(0.5, at, 0.012); gain.gain.setTargetAtTime(0.06, at + long * 0.7, 0.014);
        at += long;
      }
      gain.gain.setTargetAtTime(0, at, 0.012);
      at += /[.!?]$/.test(word) ? 0.26 : /[,;:]$/.test(word) ? 0.14 : 0.035;
    }
    tone.start(); tone.stop(at + 0.2);
    this.talking = { gain, tone };
  }

  /** Under a menu button or a step of turning; never held back by busier sounds. */
  public playTick(): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
    this.voice = this.slowMoFilter;
    this.playNoiseBurst('bandpass', 2600, 1700, 0.035, 0.3, 2.5, 0.003);
  }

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
      this.masterGain.gain.setTargetAtTime(enabled ? 0.38 * this.volume : 0.0, now, 0.12);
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
      const slowMoFilter = ctx.createBiquadFilter();
      slowMoFilter.type = 'lowpass';
      slowMoFilter.frequency.value = 18000;
      slowMoFilter.Q.value = 0.7;

      const master = ctx.createGain();
      master.gain.value = 0.0;
      slowMoFilter.connect(master);
      master.connect(ctx.destination);

      // Procedural pink-ish noise buffer reused for airflow + weather + destruction SFX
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
      windGain.connect(slowMoFilter);
      noiseSource.start();

      // Dynamic weather ambient layer (rain hiss, storm rumble, snow/sandstorm wind)
      const weatherSource = ctx.createBufferSource();
      weatherSource.buffer = noiseBuffer;
      weatherSource.loop = true;

      const weatherFilter = ctx.createBiquadFilter();
      weatherFilter.type = 'bandpass';
      weatherFilter.frequency.value = 900;
      weatherFilter.Q.value = 0.7;

      const weatherGain = ctx.createGain();
      weatherGain.gain.value = 0.0;

      weatherSource.connect(weatherFilter);
      weatherFilter.connect(weatherGain);
      weatherGain.connect(slowMoFilter);
      weatherSource.start(0, 0.7);

      // Subtle atmospheric glide harmonic
      const droneOsc = ctx.createOscillator();
      droneOsc.type = 'sine';
      droneOsc.frequency.value = 72;

      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.04;

      droneOsc.connect(droneGain);
      droneGain.connect(slowMoFilter);
      droneOsc.start();

      // Deep-space orbital harmonic shimmer (fades in smoothly above 1,800m altitude)
      const spaceOscA = ctx.createOscillator();
      spaceOscA.type = 'sine';
      spaceOscA.frequency.value = 110;
      const spaceOscB = ctx.createOscillator();
      spaceOscB.type = 'triangle';
      spaceOscB.frequency.value = 165.3;
      const spaceFilter = ctx.createBiquadFilter();
      spaceFilter.type = 'lowpass';
      spaceFilter.frequency.value = 420;
      const spaceGain = ctx.createGain();
      spaceGain.gain.value = 0.0;
      spaceOscA.connect(spaceFilter);
      spaceOscB.connect(spaceFilter);
      spaceFilter.connect(spaceGain);
      spaceGain.connect(slowMoFilter);
      spaceOscA.start();
      spaceOscB.start();

      // Telekinetic grab hum oscillator (muted until holding objects in God Mode)
      const tkOsc = ctx.createOscillator();
      tkOsc.type = 'sawtooth';
      tkOsc.frequency.value = 88;
      const tkFilter = ctx.createBiquadFilter();
      tkFilter.type = 'bandpass';
      tkFilter.frequency.value = 240;
      tkFilter.Q.value = 2.6;
      const tkGain = ctx.createGain();
      tkGain.gain.value = 0.0;
      tkOsc.connect(tkFilter);
      tkFilter.connect(tkGain);
      tkGain.connect(slowMoFilter);
      tkOsc.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.slowMoFilter = slowMoFilter;
      this.windFilter = windFilter;
      this.windGain = windGain;
      this.weatherFilter = weatherFilter;
      this.weatherGain = weatherGain;
      this.droneOsc = droneOsc;
      this.droneGain = droneGain;
      this.spaceOscA = spaceOscA;
      this.spaceOscB = spaceOscB;
      this.spaceGain = spaceGain;
      this.tkOsc = tkOsc;
      this.tkGain = tkGain;
      this.noiseBuffer = noiseBuffer;
      this.initialized = true;
    } catch {
      // Ignore audio initialization errors if blocked by browser autoplay policy
    }
  }

  public setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.15, Math.min(1.0, scale));
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const cutoff = this.timeScale < 0.92 ? 650 + this.timeScale * 5400 : 18000;
    this.slowMoFilter.frequency.setTargetAtTime(cutoff, now, 0.08);
  }

  public updateTelekineticHum(active: boolean, intensity = 0.5): void {
    if (!this.enabled || !this.ctx || !this.tkOsc || !this.tkGain) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.55 + this.timeScale * 0.45;
    this.tkOsc.frequency.setTargetAtTime((78 + intensity * 72) * pitchScale, now, 0.06);
    this.tkGain.gain.setTargetAtTime(active ? 0.045 + intensity * 0.065 : 0.0, now, 0.07);
  }

  public updateFlight(speedKmh: number, altitudeMeters: number): void {
    if (!this.enabled || !this.ctx || !this.windFilter || !this.windGain || !this.droneOsc || !this.droneGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, speedKmh / 650);
    const altNorm = Math.min(1, Math.max(0, altitudeMeters / 900));
    const atmoDensity = Math.max(0, Math.min(1, 1 - (altitudeMeters - 1600) / 1400));
    const pitchScale = 0.5 + this.timeScale * 0.5;

    this.windFilter.frequency.setTargetAtTime((180 + speedNorm * 1400) * pitchScale, now, 0.08);
    this.windFilter.Q.setTargetAtTime(0.8 + speedNorm * 2.2, now, 0.08);
    this.windGain.gain.setTargetAtTime((0.06 + speedNorm * 0.42) * atmoDensity, now, 0.08);

    this.droneOsc.frequency.setTargetAtTime((62 + speedNorm * 58 + altNorm * 24) * pitchScale, now, 0.1);
    this.droneGain.gain.setTargetAtTime((0.02 + speedNorm * 0.055) * atmoDensity, now, 0.1);
  }

  private engine: { low: OscillatorNode; high: OscillatorNode; tone: BiquadFilterNode; gain: GainNode } | null = null;
  /** The note of whatever is being driven; null switches it off. */
  public updateEngine(kind: string | null, effort: number, speed: number): void {
    if (!this.ctx || !this.slowMoFilter || (!this.engine && !kind)) return;
    if (!this.engine) {
      const low = this.ctx.createOscillator(), high = this.ctx.createOscillator(), tone = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
      low.type = 'sawtooth'; high.type = 'square'; tone.type = 'lowpass'; gain.gain.value = 0;
      low.connect(tone); high.connect(tone); tone.connect(gain); gain.connect(this.slowMoFilter);
      low.start(); high.start();
      this.engine = { low, high, tone, gain };
    }
    const now = this.ctx.currentTime, { low, high, tone, gain } = this.engine, set = (p: AudioParam, v: number) => p.setTargetAtTime(v, now, 0.07);
    // Five gears on the road: the note climbs, then drops back at each change.
    const gear = kind === 'helicopter' || kind === 'plane' || kind === 'spaceship' ? 0 : Math.min(4, Math.floor(speed / 11));
    const note = kind === 'helicopter' ? 21 + effort * 5 : kind === 'plane' ? 48 + effort * 52 : kind === 'spaceship' ? 52 + effort * 90 : (kind === 'truck' || kind === 'bus' ? 26 : 36) + (speed - gear * 11) * (5.2 - gear * 0.7) + effort * 10;
    set(low.frequency, note); set(high.frequency, note * (kind === 'spaceship' ? 1.498 : 0.503));
    set(tone.frequency, 150 + effort * 420 + Math.min(500, speed * 5));
    set(gain.gain, kind && this.enabled ? 0.045 + effort * 0.06 : 0);
  }

  public playHorn(): void {
    if (!this.canTriggerSfx('playHorn', 0.4) || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime, gain = this.ctx.createGain(), tone = this.ctx.createBiquadFilter();
    tone.type = 'lowpass'; tone.frequency.value = 1900;
    gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(0.14, now + 0.02); gain.gain.setValueAtTime(0.14, now + 0.32); gain.gain.linearRampToValueAtTime(0, now + 0.4);
    for (const f of [415, 498]) { const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(tone); o.start(now); o.stop(now + 0.42); }
    tone.connect(gain); gain.connect(this.voice ?? this.slowMoFilter);
  }

  public updateEnvironment(weatherLabel: string, altitudeMeters: number, isInside: boolean): void {
    if (
      !this.enabled ||
      !this.ctx ||
      !this.weatherFilter ||
      !this.weatherGain ||
      !this.spaceOscA ||
      !this.spaceOscB ||
      !this.spaceGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const spaceBlend = isInside ? 0 : Math.max(0, Math.min(1, (altitudeMeters - 1800) / 2800));
    const atmoFade = isInside ? 0.12 : 1 - spaceBlend;

    let targetWeatherGain = 0;
    let targetWeatherFreq = 900;
    let targetWeatherQ = 0.7;

    if (weatherLabel.includes('Thunderstorm') || weatherLabel.includes('Storm')) {
      targetWeatherGain = 0.2;
      targetWeatherFreq = 520;
      targetWeatherQ = 0.6;
    } else if (weatherLabel.includes('Rain')) {
      targetWeatherGain = 0.14;
      targetWeatherFreq = 1650;
      targetWeatherQ = 0.85;
    } else if (weatherLabel.includes('Sandstorm')) {
      targetWeatherGain = 0.18;
      targetWeatherFreq = 420;
      targetWeatherQ = 1.4;
    } else if (weatherLabel.includes('Snow')) {
      targetWeatherGain = 0.08;
      targetWeatherFreq = 680;
      targetWeatherQ = 1.6;
    } else if (weatherLabel.includes('Fog')) {
      targetWeatherGain = 0.04;
      targetWeatherFreq = 310;
      targetWeatherQ = 1.0;
    }

    this.weatherFilter.frequency.setTargetAtTime(targetWeatherFreq, now, 0.25);
    this.weatherFilter.Q.setTargetAtTime(targetWeatherQ, now, 0.25);
    this.weatherGain.gain.setTargetAtTime(targetWeatherGain * atmoFade, now, 0.25);

    const cosmicDepth = Math.min(1, Math.max(0, (altitudeMeters - 2000) / 80000));
    this.spaceOscA.frequency.setTargetAtTime(98 + cosmicDepth * 34, now, 0.4);
    this.spaceOscB.frequency.setTargetAtTime(147.2 + cosmicDepth * 51, now, 0.4);
    this.spaceGain.gain.setTargetAtTime(spaceBlend * 0.065, now, 0.35);
  }

  private beds: Record<keyof typeof BEDS, GainNode> | null = null;
  private ambientAt = 0;
  private birdAt = 0;

  /** Starts a loop of the shared noise through one filter into a gain that begins silent. */
  private noiseBed(type: BiquadFilterType, hz: number, q: number, rate: number, into: AudioNode): GainNode {
    const ctx = this.ctx!, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noiseBuffer; source.loop = true; source.playbackRate.value = rate;
    filter.type = type; filter.frequency.value = hz; filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(into);
    source.start(0, Math.random() * 1.9);
    return gain;
  }

  /** The hum of the place itself. Called every frame; the levels change ten times a second. */
  public updateSurroundings(place: Surroundings): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    if (now - this.ambientAt < 0.1) return;
    this.ambientAt = now;
    if (!this.beds) {
      const bed = (kind: keyof typeof BEDS) => this.noiseBed(BEDS[kind].type, BEDS[kind].hz, BEDS[kind].q, BEDS[kind].rate, this.slowMoFilter!);
      this.beds = { people: bed('people'), traffic: bed('traffic'), surf: bed('surf'), room: bed('room') };
    }
    for (const kind in BEDS) {
      const { level, sway, every } = BEDS[kind as keyof typeof BEDS], turn = now / every;
      // Two slow turns that never line up, so that no rhythm can be heard.
      const swell = 1 - sway * (0.5 + 0.25 * Math.sin(turn * 6.283) + 0.25 * Math.sin(turn * 2.61 * 6.283));
      this.beds[kind as keyof typeof BEDS].gain.setTargetAtTime(place[kind as keyof typeof BEDS] * level * swell, now, 0.25);
    }
    if (place.birds > 0.05 && now > this.birdAt) {
      this.birdAt = now + 0.6 + Math.random() * 5 / place.birds;
      this.chirp(now, place.birds);
    }
    for (const voice of Object.values(this.lasting)) if (voice.level > 0 && now - voice.heldAt > 0.25) {
      voice.level = 0;
      voice.gain.gain.setTargetAtTime(0, now, 0.3);
    }
  }

  private chirp(now: number, level: number): void {
    const osc = this.ctx!.createOscillator(), gain = this.ctx!.createGain(), side = this.ctx!.createStereoPanner(), high = 2300 + Math.random() * 1900, notes = 2 + Math.floor(Math.random() * 4);
    side.pan.value = Math.random() * 1.6 - 0.8;
    gain.gain.setValueAtTime(0.0001, now);
    for (let i = 0; i < notes; i++) {
      const at = now + i * 0.13;
      osc.frequency.setValueAtTime(high * (0.9 + Math.random() * 0.3), at);
      osc.frequency.exponentialRampToValueAtTime(high * (1.05 + Math.random() * 0.4), at + 0.07);
      gain.gain.exponentialRampToValueAtTime(0.03 * level * (0.4 + Math.random() * 0.6), at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
    }
    osc.connect(gain).connect(side).connect(this.slowMoFilter!);
    osc.start(now);
    osc.stop(now + notes * 0.13 + 0.05);
  }

  private readonly lasting: Partial<Record<Lasting, LastingVoice>> = {};

  private beginLasting(kind: Lasting): LastingVoice {
    const ctx = this.ctx!, gain = ctx.createGain(), side = ctx.createStereoPanner(), dull = ctx.createBiquadFilter(), notes: OscillatorNode[] = [];
    gain.gain.value = 0;
    dull.type = 'lowpass';
    dull.connect(gain).connect(side).connect(this.slowMoFilter!);
    const note = (type: OscillatorType, hz: number, into: AudioNode | AudioParam, level: number) => {
      const osc = ctx.createOscillator(), amount = ctx.createGain();
      osc.type = type; osc.frequency.value = hz; amount.gain.value = level;
      osc.connect(amount);
      if (into instanceof AudioParam) amount.connect(into); else amount.connect(into);
      osc.start();
      return osc;
    };
    if (kind === 'siren0' || kind === 'siren1') {
      const two = note('triangle', 545, dull, 0.5);
      // A slow square wave on the pitch gives the two tones.
      note('square', kind === 'siren0' ? 0.83 : 0.9, two.frequency, 90);
      notes.push(two);
    } else if (kind === 'hole') {
      const low = note('sawtooth', 41, dull, 0.5);
      note('sine', 0.7, low.frequency, 5);
      notes.push(low, note('sine', 61.5, dull, 0.6));
      this.noiseBed('bandpass', 130, 1.6, 0.5, dull).gain.value = 1.2;
    } else if (kind === 'tornado') {
      this.noiseBed('bandpass', 210, 0.9, 0.7, dull).gain.value = 1.3;
      this.noiseBed('bandpass', 620, 2.2, 1.2, dull).gain.value = 0.35;
    } else {
      this.noiseBed('bandpass', 420, 0.6, 1, dull).gain.value = 0.6;
      this.noiseBed('highpass', 3200, 0.6, 1.6, dull).gain.value = 0.35;
    }
    return { gain, side, dull, notes, level: 0, heldAt: 0, far: -1 };
  }

  /** Keeps a sound going at a place; it dies away as soon as nobody calls this any more. */
  public hold(kind: Lasting, x: number, y: number, z: number, level: number): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter || !this.ear) return;
    const now = this.ctx.currentTime, voice = (this.lasting[kind] ??= this.beginLasting(kind)), since = now - voice.heldAt;
    if (since < 0.05) return;
    const m = this.ear.elements, dx = x - m[12], dy = y - m[13], dz = z - m[14], far = Math.hypot(dx, dy, dz);
    // Coming nearer raises the note and going away lowers it, unless this is another car altogether.
    const away = voice.far < 0 || since > 0.25 ? 0 : (far - voice.far) / since;
    if (Math.abs(away) < 60) for (const note of voice.notes) note.detune.setTargetAtTime(-1200 * Math.log2(1 + away / 343), now, 0.12);
    voice.heldAt = now; voice.far = far; voice.level = level;
    voice.gain.gain.setTargetAtTime((level * 45) / (45 + far), now, 0.12);
    voice.dull.frequency.setTargetAtTime(Math.max(260, 9000 * Math.exp(-far / 170)), now, 0.12);
    voice.side.pan.setTargetAtTime(far > 1 ? Math.max(-0.85, Math.min(0.85, (dx * m[0] + dy * m[1] + dz * m[2]) / far)) : 0, now, 0.08);
  }

  /** Puts the next sound at a place in the world: later, duller and quieter the further off it is. */
  public near(x: number, y: number, z: number): this {
    this.spot = [x, y, z];
    return this;
  }

  private canTriggerSfx(kind: string, minGapSec: number): boolean {
    const spot = this.spot;
    this.spot = null;
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return false;
    const now = this.ctx.currentTime;
    if (now - (this.lastPlayed.get(kind) ?? -9) < minGapSec) return false;
    while (this.voiceEnds.length && this.voiceEnds[0] < now) this.voiceEnds.shift();
    if (this.voiceEnds.length >= (GREAT.has(kind) ? 24 : 12)) return false;
    this.lastPlayed.set(kind, now);
    this.voiceEnds.push(now + 0.7);
    this.voice = this.slowMoFilter;
    if (!spot || !this.ear) return true;
    const m = this.ear.elements, dx = spot[0] - m[12], dy = spot[1] - m[13], dz = spot[2] - m[14], far = Math.hypot(dx, dy, dz);
    const level = this.ctx.createGain(), dull = this.ctx.createBiquadFilter(), late = this.ctx.createDelay(2), side = this.ctx.createStereoPanner();
    level.gain.value = 45 / (45 + far);
    dull.type = 'lowpass';
    dull.frequency.value = Math.max(260, 16000 * Math.exp(-far / 170));
    late.delayTime.value = Math.min(1.9, far / 343);
    side.pan.value = far > 1 ? Math.max(-0.85, Math.min(0.85, (dx * m[0] + dy * m[1] + dz * m[2]) / far)) : 0;
    dull.connect(late).connect(level).connect(side).connect(this.slowMoFilter);
    this.voice = dull;
    return true;
  }

  private playNoiseBurst(
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    q = 1.2,
    attack = 0.012
  ): void {
    if (!this.ctx || !this.slowMoFilter || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.45 + this.timeScale * 0.55;
    const dur = duration / Math.max(0.35, this.timeScale);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = pitchScale;
    src.loop = true;

    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(40, freqStart * pitchScale), now);
    filt.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd * pitchScale), now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.min(0.65, volume), now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    src.start(now, Math.random() * 0.8, dur + 0.05);
  }

  public playTreeUproot(): void {
    if (!this.canTriggerSfx('playTreeUproot', 0.06)) return;
    this.playNoiseBurst('bandpass', 420, 120, 0.28, 0.34, 1.8);
    if (!this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.5 + this.timeScale * 0.5;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(52 * pitchScale, now + 0.16);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playMetalCrunch(intensity = 0.8): void {
    if (!this.canTriggerSfx('playMetalCrunch', 0.05)) return;
    const v = Math.min(1, Math.max(0.25, intensity));
    this.playNoiseBurst('bandpass', 1400, 260, 0.26, 0.32 * v, 2.2);
    if (!this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.48 + this.timeScale * 0.52;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(240 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(58 * pitchScale, now + 0.22);
    g.gain.setValueAtTime(0.18 * v, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playExplosion(intensity = 1.0): void {
    if (!this.canTriggerSfx('playExplosion', 0.07)) return;
    const v = Math.min(1.2, Math.max(0.35, intensity));
    this.playNoiseBurst('lowpass', 620, 75, 0.85, 0.52 * v, 0.9);
    if (!this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.45 + this.timeScale * 0.55;
    const dur = 0.65 / Math.max(0.4, this.timeScale);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(26 * pitchScale, now + dur);
    g.gain.setValueAtTime(0.42 * v, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  /** Masonry breaking or landing: a dry crack over a thud. `size` from 0 to 1. */
  public playConcrete(size = 0.6): void {
    if (!this.canTriggerSfx('playConcrete', 0.05)) return;
    this.playNoiseBurst('bandpass', 1500 - size * 700, 320, 0.1 + size * 0.12, 0.3 + size * 0.25, 0.9);
    this.playNoiseBurst('lowpass', 420 - size * 200, 45, 0.25 + size * 0.5, 0.25 + size * 0.4, 0.8);
  }

  /** The groan and crack of a building about to go. */
  public playCreak(): void {
    if (!this.canTriggerSfx('playCreak', 0.4)) return;
    this.playNoiseBurst('bandpass', 260, 90, 0.9, 0.5, 9, 0.2);
    this.playNoiseBurst('bandpass', 2100, 700, 0.12, 0.35, 1);
  }

  /** The long roar of floors coming down. */
  public playCollapse(size = 1): void {
    if (!this.canTriggerSfx('playCollapse', 0.55)) return;
    this.playNoiseBurst('lowpass', 520, 50, 2 + size * 2.5, 0.35 + size * 0.3, 0.7, 0.12);
    this.playNoiseBurst('bandpass', 900, 240, 1.2 + size * 1.5, 0.12 + size * 0.12, 0.6, 0.2);
  }

  /** Something heavy falling out of the sky, louder until it lands. */
  public playIncoming(seconds: number): void {
    if (!this.canTriggerSfx('playIncoming', 0.3)) return;
    this.playNoiseBurst('bandpass', 1500, 330, seconds + 0.25, 0.5, 5, seconds);
  }

  public playGlassShatter(): void {
    if (!this.canTriggerSfx('playGlassShatter', 0.06)) return;
    this.playNoiseBurst('highpass', 3200, 1400, 0.22, 0.24, 1.4);
  }

  /** A deep whump for the cavity, then the hiss of falling water; `size` in metres. */
  public playSplash(size: number): void {
    if (!this.canTriggerSfx('playSplash', 0.08)) return;
    const big = Math.min(1, size / 14);
    this.playNoiseBurst('lowpass', 900 - big * 520, 120 - big * 70, 0.35 + big * 0.9, 0.2 + big * 0.4, 0.8);
    this.playNoiseBurst('highpass', 2400 - big * 900, 700, 0.6 + big * 2.2, 0.08 + big * 0.14, 0.6);
  }

  public playWetSplat(intensity = 0.8): void {
    if (!this.canTriggerSfx('playWetSplat', 0.05)) return;
    const v = Math.min(1, Math.max(0.3, intensity));
    this.playNoiseBurst('bandpass', 580, 160, 0.16, 0.34 * v, 1.5);
    if (!this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.5 + this.timeScale * 0.5;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(48 * pitchScale, now + 0.12);
    g.gain.setValueAtTime(0.22 * v, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playLightningCrack(): void {
    if (!this.canTriggerSfx('playLightningCrack', 0.08)) return;
    this.playNoiseBurst('highpass', 2400, 420, 0.22, 0.38, 1.1);
    this.playNoiseBurst('lowpass', 320, 55, 0.72, 0.34, 0.8);
  }

  public playShockwaveSlam(): void {
    if (!this.canTriggerSfx('playShockwaveSlam', 0.1)) return;
    this.playNoiseBurst('lowpass', 480, 60, 0.95, 0.55, 1.1);
    if (!this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.45 + this.timeScale * 0.55;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(22 * pitchScale, now + 0.75);
    g.gain.setValueAtTime(0.48, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.85);
  }

  public playPanicSiren(): void {
    if (!this.canTriggerSfx('playPanicSiren', 1.2) || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.55 + this.timeScale * 0.45;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640 * pitchScale, now);
    osc.frequency.linearRampToValueAtTime(980 * pitchScale, now + 0.32);
    osc.frequency.linearRampToValueAtTime(640 * pitchScale, now + 0.64);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.08);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.68);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.72);
  }

  public playRingChime(combo: number): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const baseFreq = 440 * Math.pow(1.05946, Math.min(combo * 2, 14));
    const notes = [baseFreq, baseFreq * 1.25, baseFreq * 1.5];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.slowMoFilter) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.045 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.45);

      osc.connect(gain);
      gain.connect(this.slowMoFilter);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.5);
    });
  }

  public playTeleportWhoosh(): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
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
    gain.connect(this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  public playFootstep(scale = 1.0): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    if (now - this.lastStepTime < 0.22) return;
    this.lastStepTime = now;

    const pitchScale = Math.max(0.35, Math.min(1.4, 1.0 / Math.cbrt(Math.max(0.25, scale))));
    this.playNoiseBurst('bandpass', 360 * pitchScale, 120 * pitchScale, 0.08, 0.12, 1.8);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(42 * pitchScale, now + 0.075);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(g);
    g.connect(this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playJump(): void {
    if (!this.canTriggerSfx('playJump', 0.15) || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playLand(impactStrength = 0.6): void {
    if (!this.canTriggerSfx('playLand', 0.12) || !this.ctx || !this.slowMoFilter) return;
    const v = Math.max(0.25, Math.min(1.0, impactStrength));
    this.playNoiseBurst('lowpass', 340, 80, 0.14, 0.22 * v, 1.0);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.13);
    g.gain.setValueAtTime(0.18 * v, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playSonicBoom(): void {
    if (!this.canTriggerSfx('playSonicBoom', 1.2) || !this.ctx || !this.slowMoFilter) return;
    this.playNoiseBurst('lowpass', 780, 65, 0.65, 0.48, 0.9);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.48);
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  public playLaserPulse(): void {
    if (!this.canTriggerSfx('playLaserPulse', 0.08) || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.55 + this.timeScale * 0.45;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(140 * pitchScale, now + 0.11);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playFreezeChime(): void {
    if (!this.canTriggerSfx('playFreezeChime', 0.09) || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const pitchScale = 0.65 + this.timeScale * 0.35;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(2240 * pitchScale, now + 0.12);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playTornadoRoar(): void {
    if (!this.canTriggerSfx('playTornadoRoar', 0.35)) return;
    this.playNoiseBurst('bandpass', 320, 140, 1.4, 0.42, 1.1);
  }

  public playUfoWarble(): void {
    if (!this.canTriggerSfx('playUfoWarble', 0.35) || !this.ctx || !this.slowMoFilter) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.linearRampToValueAtTime(690, now + 0.15);
    osc.frequency.linearRampToValueAtTime(380, now + 0.32);
    osc.frequency.linearRampToValueAtTime(640, now + 0.48);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.16, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    osc.connect(g);
    g.connect(this.voice ?? this.slowMoFilter);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  /** Something small landing, knocking or being worked. */
  public playItem(what: 'thud' | 'clang' | 'bounce' | 'smash' | 'splash' | 'click' | 'fizz' | 'spray' | 'boom', force: number): void {
    if (what === 'smash') { this.playGlassShatter(); return; }
    if (what === 'splash') { this.playSplash(force * 0.3); return; }
    if (what === 'boom') { this.playFireworkBurst(force); return; }
    if (!this.canTriggerSfx(`item-${what}`, what === 'spray' ? 0.16 : 0.07) || !this.ctx || !this.slowMoFilter) return;
    const v = 0.05 + force * 0.25;
    if (what === 'thud') this.playNoiseBurst('lowpass', 420, 90, 0.12, v, 0.8);
    else if (what === 'click') this.playNoiseBurst('bandpass', 3400, 2600, 0.03, 0.14, 3);
    else if (what === 'fizz') this.playNoiseBurst('highpass', 5200, 3000, 0.7, 0.08, 0.6);
    else if (what === 'spray') this.playNoiseBurst('bandpass', 2600, 2200, 0.24, 0.12, 0.5);
    else {
      const now = this.ctx.currentTime, tones = what === 'bounce' ? [94] : [1310, 2143, 3370], long = what === 'bounce' ? 0.13 : 0.32;
      for (const f of tones) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.frequency.setValueAtTime(f * (0.94 + Math.random() * 0.12), now);
        if (what === 'bounce') o.frequency.exponentialRampToValueAtTime(f * 0.6, now + long);
        g.gain.setValueAtTime(v / tones.length * (what === 'bounce' ? 1.6 : 0.7), now); g.gain.exponentialRampToValueAtTime(0.0008, now + long);
        o.connect(g); g.connect(this.voice ?? this.slowMoFilter); o.start(now); o.stop(now + long);
      }
    }
  }

  private tune = { next: 0, step: 0 };
  /** The radio: a slow four-chord loop, written a little ahead of the clock. Call it every frame while it plays. */
  public playRadio(x: number, y: number, z: number): void {
    if (!this.enabled || !this.ctx || !this.slowMoFilter) return;
    const { ctx, tune } = this, m = this.ear?.elements, far = m ? Math.hypot(x - m[12], y - m[13], z - m[14]) : 0, level = 0.1 / (1 + (far / 6) ** 2);
    if (tune.next < ctx.currentTime) tune.next = ctx.currentTime + 0.03;
    while (tune.next < ctx.currentTime + 0.2) {
      const at = tune.next, step = tune.step % 64, chord = [[45, 60, 64, 67], [41, 57, 60, 64], [48, 55, 60, 64], [43, 55, 59, 62]][Math.floor(step / 16)];
      const note = (midi: number, long: number, gain: number, type: OscillatorType) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
        g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain * level, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + long);
        o.connect(g); g.connect(this.slowMoFilter!); o.start(at); o.stop(at + long + 0.02);
      };
      if ([0, 3, 6, 10].includes(step % 16)) note(chord[0] - 12, 0.3, 1.1, 'triangle');
      if (step % 4 === 2) chord.slice(1).forEach((n) => note(n, 0.34, 0.3, 'triangle'));
      if ([0, 3, 5, 8, 11, 14].includes((step * 5) % 16)) note(chord[1 + ((step * 7) % 3)] + 12, 0.24, 0.42, 'sine');
      if (step % 8 === 0) note(28, 0.14, 1.6, 'sine');
      tune.step++; tune.next += 0.145;
    }
  }

  public playFireworkBurst(near = 1): void {
    if (!this.canTriggerSfx('playFireworkBurst', 0.08)) return;
    this.playNoiseBurst('bandpass', 1100, 180, 0.38, 0.28 * near, 1.0);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}


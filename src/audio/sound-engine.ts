import manifestJson from "../art/asset-manifest.json";
import type { AssetManifest } from "../art/AssetArt.tsx";

export type SoundEffect =
  | "tap"
  | "shake"
  | "rustle"
  | "clunk"
  | "thud"
  | "peel"
  | "pop"
  | "snatch"
  | "cursed"
  | "chase"
  | "star"
  | "tick"
  | "point"
  | "fanfare";

export type HapticPattern = "tap" | "shake" | "peel" | "snatch" | "win";

const MUTE_STORAGE_KEY = "peelsteal:muted";
const manifest = manifestJson as unknown as AssetManifest;

const HAPTIC_PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 12,
  shake: [18, 35, 22, 30, 16],
  peel: [12, 20, 15, 20, 28],
  snatch: [45, 35, 65],
  win: [24, 30, 24, 30, 60],
};

type MuteListener = (muted: boolean) => void;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sampleCache = new Map<SoundEffect, AudioBuffer>();
  private loadingSamples = new Set<SoundEffect>();
  private muted: boolean;
  private listeners = new Set<MuteListener>();
  private unlockBound = false;

  constructor() {
    this.muted = this.readStoredMute();
    this.bindAutoUnlock();
  }

  private readStoredMute(): boolean {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  }

  private writeStoredMute(muted: boolean): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? "1" : "0");
    } catch {
      // Ignore storage failures (private browsing / restricted storage).
    }
  }

  private bindAutoUnlock(): void {
    if (this.unlockBound || typeof window === "undefined") return;
    this.unlockBound = true;
    // iOS Safari only lets audio start on touchend or click, not pointerdown,
    // so listen for all of them and stay bound until the context really runs.
    const events = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;
    const handleUnlock = () => {
      this.unlock();
      if (this.ctx?.state === "running") {
        for (const name of events) window.removeEventListener(name, handleUnlock, true);
      }
    };
    for (const name of events) window.addEventListener(name, handleUnlock, true);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-16, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.15, ctx.currentTime);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.82, ctx.currentTime);
      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
    }
    return this.ctx;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 1.0);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.preloadAllSamples(ctx);
  }

  /** Decode every sampled effect up front, so even the first tap plays the recording, not the synth. */
  private preloadAllSamples(ctx: AudioContext): void {
    for (const [effect, url] of Object.entries(manifest.sfx ?? {})) {
      if (url && !this.sampleCache.has(effect as SoundEffect)) {
        this.preloadSample(ctx, effect as SoundEffect, url);
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.writeStoredMute(muted);
    for (const listener of this.listeners) {
      listener(this.muted);
    }
  }

  public toggleMute(): boolean {
    const next = !this.muted;
    this.setMuted(next);
    if (!next) {
      this.unlock();
      this.play("tap");
    }
    return next;
  }

  public subscribe(listener: MuteListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public haptic(pattern: HapticPattern): void {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
      return;
    }
    try {
      navigator.vibrate(HAPTIC_PATTERNS[pattern]);
    } catch {
      // Ignore vibrate rejection on unsupported browsers.
    }
  }

  /** One fibre of the seal giving way; the pitch climbs as the tear nears its end. */
  public tear(progress: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const t = ctx.currentTime;
    const f = 480 + Math.min(1, Math.max(0, progress)) * 960;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09 + progress * 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.036);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  public play(effect: SoundEffect): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const sfxUrl = manifest.sfx?.[effect];
    if (sfxUrl) {
      const cached = this.sampleCache.get(effect);
      if (cached) {
        this.playBuffer(ctx, cached);
        return;
      }
      this.preloadSample(ctx, effect, sfxUrl);
      // Fall back to procedural synthesis on first trigger so latency is always 0ms.
    }

    this.synthesize(ctx, this.masterGain, effect);
  }

  private playBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    { delay = 0, gain = 1, rate = 1 }: { delay?: number; gain?: number; rate?: number } = {},
  ): void {
    if (!this.masterGain) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    if (gain === 1) {
      src.connect(this.masterGain);
    } else {
      const level = ctx.createGain();
      level.gain.value = gain;
      src.connect(level);
      level.connect(this.masterGain);
    }
    src.start(ctx.currentTime + delay);
  }

  /**
   * One seat's shake of the box, harder each time: the first is a single
   * gentle rattle, the second a firmer double, the last three hard jolts.
   * The table hears who is digging, never what they heard.
   */
  public shake(level: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const n = Math.max(1, Math.min(3, Math.round(level)));
    const jolts = [
      [{ delay: 0, gain: 0.62, rate: 1.08 }],
      [{ delay: 0, gain: 0.82, rate: 1.02 }, { delay: 0.17, gain: 0.7, rate: 1.1 }],
      [{ delay: 0, gain: 1.05, rate: 0.94 }, { delay: 0.13, gain: 0.9, rate: 1.0 }, { delay: 0.27, gain: 1.1, rate: 0.9 }],
    ][n - 1];
    const sample = this.sampleCache.get("shake");
    if (sample) {
      for (const jolt of jolts) this.playBuffer(ctx, sample, jolt);
      return;
    }
    const url = manifest.sfx?.shake;
    if (url) this.preloadSample(ctx, "shake", url);
    for (const jolt of jolts) {
      const level = ctx.createGain();
      level.gain.value = jolt.gain;
      level.connect(this.masterGain);
      this.synthShake(ctx, level, ctx.currentTime + jolt.delay);
    }
  }

  private preloadSample(ctx: AudioContext, effect: SoundEffect, url: string): void {
    if (this.loadingSamples.has(effect)) return;
    this.loadingSamples.add(effect);
    void fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.sampleCache.set(effect, decoded);
      })
      .catch(() => {
        // Silent fallback to procedural Web Audio synthesis.
      })
      .finally(() => {
        this.loadingSamples.delete(effect);
      });
  }

  private synthesize(ctx: AudioContext, dest: AudioNode, effect: SoundEffect): void {
    const now = ctx.currentTime;
    switch (effect) {
      case "tap":
        this.synthTap(ctx, dest, now);
        break;
      case "shake":
        this.synthShake(ctx, dest, now);
        break;
      case "rustle":
        this.synthRustle(ctx, dest, now);
        break;
      case "clunk":
        this.synthClunk(ctx, dest, now);
        break;
      case "thud":
        this.synthThud(ctx, dest, now);
        break;
      case "peel":
        this.synthPeel(ctx, dest, now);
        break;
      case "pop":
        this.synthPop(ctx, dest, now);
        break;
      case "snatch":
        this.synthSnatch(ctx, dest, now);
        break;
      case "cursed":
        this.synthCursed(ctx, dest, now);
        break;
      case "chase":
        this.synthChase(ctx, dest, now);
        break;
      case "star":
        this.synthStar(ctx, dest, now);
        break;
      case "tick":
        this.synthTick(ctx, dest, now);
        break;
      case "point":
        this.synthPoint(ctx, dest, now);
        break;
      case "fanfare":
        this.synthFanfare(ctx, dest, now);
        break;
    }
  }

  private synthTap(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Tactile cardboard/wood button tap
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(380, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.038);
    gain.gain.setValueAtTime(0.24, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.042);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.045);

    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1900, t);
    bp.Q.setValueAtTime(2.5, t);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.11, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.024);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(dest);
    noise.start(t);
    noise.stop(t + 0.03);
  }

  /** A burst of filtered noise: the body of every inside-the-box sound. */
  private noiseHit(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    amp: number,
    length: number,
  ): void {
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, start);
    filter.Q.setValueAtTime(q, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(amp, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, start + length);
    noise.connect(filter);
    filter.connect(g);
    g.connect(dest);
    noise.start(start);
    noise.stop(start + length + 0.01);
  }

  /** A pitched knock that drops as it dies away. */
  private knock(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    type: OscillatorType,
    from: number,
    to: number,
    amp: number,
    length: number,
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + length);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + length + 0.01);
  }

  // Something light and soft inside: tissue paper and a little give.
  private synthRustle(ctx: AudioContext, dest: AudioNode, t: number): void {
    const bursts = [0, 0.06, 0.13, 0.19];
    bursts.forEach((offset, i) => {
      this.noiseHit(ctx, dest, t + offset, "highpass", 3200 + i * 500, 0.7, 0.13 - i * 0.02, 0.07);
    });
  }

  // Something hard and solid: two firm knocks on the box wall.
  private synthClunk(ctx: AudioContext, dest: AudioNode, t: number): void {
    for (const [offset, pitch, amp] of [
      [0, 260, 0.32],
      [0.11, 220, 0.24],
    ] as const) {
      this.knock(ctx, dest, t + offset, "triangle", pitch, pitch * 0.62, amp, 0.09);
      this.noiseHit(ctx, dest, t + offset, "bandpass", 1100, 2.4, 0.18, 0.04);
    }
  }

  // Something heavy and dull: a slide, then a low thump you feel.
  private synthThud(ctx: AudioContext, dest: AudioNode, t: number): void {
    this.noiseHit(ctx, dest, t, "lowpass", 520, 0.8, 0.12, 0.12);
    this.knock(ctx, dest, t + 0.1, "sine", 92, 48, 0.55, 0.3);
    this.noiseHit(ctx, dest, t + 0.1, "lowpass", 280, 1, 0.22, 0.16);
  }

  private synthShake(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Bandpass-filtered box rattle bursts + hollow woody/ceramic resonant pings
    const hits = [
      { offset: 0.0, pitch: 520, noiseFreq: 1350, amp: 0.24 },
      { offset: 0.085, pitch: 690, noiseFreq: 1750, amp: 0.28 },
      { offset: 0.175, pitch: 460, noiseFreq: 1200, amp: 0.2 },
    ];
    for (const hit of hits) {
      const start = t + hit.offset;

      const noise = ctx.createBufferSource();
      noise.buffer = this.ensureNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(hit.noiseFreq, start);
      bp.Q.setValueAtTime(3.2, start);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, start);
      nGain.gain.linearRampToValueAtTime(hit.amp, start + 0.012);
      nGain.gain.exponentialRampToValueAtTime(0.001, start + 0.07);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(dest);
      noise.start(start);
      noise.stop(start + 0.075);

      // Ceramic/wood knock ping inside blind box
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(hit.pitch, start + 0.008);
      osc.frequency.exponentialRampToValueAtTime(hit.pitch * 0.72, start + 0.065);
      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.18, start + 0.008);
      oGain.gain.exponentialRampToValueAtTime(0.001, start + 0.072);
      osc.connect(oGain);
      oGain.connect(dest);
      osc.start(start + 0.008);
      osc.stop(start + 0.08);
    }
  }

  private synthPeel(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Realistic rising-frequency filtered white-noise paper tear + serrated perforation micro-clicks
    const duration = 0.29;
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensureNoiseBuffer(ctx);

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(950, t);
    bp.frequency.exponentialRampToValueAtTime(3600, t + duration);
    bp.Q.setValueAtTime(2.0, t);

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(420, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.32, t + 0.03);
    gain.gain.setValueAtTime(0.28, t + duration - 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    noise.connect(bp);
    bp.connect(hp);
    hp.connect(gain);
    gain.connect(dest);
    noise.start(t);
    noise.stop(t + duration + 0.02);

    // 7 tiny serrated cardboard tear micro-clicks
    for (let i = 0; i < 7; i++) {
      const ct = t + 0.022 + i * 0.035;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1100 + i * 240, ct);
      osc.frequency.exponentialRampToValueAtTime(380, ct + 0.015);
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.11, ct);
      cGain.gain.exponentialRampToValueAtTime(0.001, ct + 0.018);
      osc.connect(cGain);
      cGain.connect(dest);
      osc.start(ct);
      osc.stop(ct + 0.02);
    }
  }

  private synthPop(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Crisp pitch-swept cork / blind-box lid pop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(780, t + 0.048);
    osc.frequency.exponentialRampToValueAtTime(260, t + 0.11);
    gain.gain.setValueAtTime(0.38, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.125);

    const puff = ctx.createBufferSource();
    puff.buffer = this.ensureNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(2400, t);
    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.18, t + 0.01);
    pGain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    puff.connect(hp);
    hp.connect(pGain);
    pGain.connect(dest);
    puff.start(t + 0.01);
    puff.stop(t + 0.065);
  }

  private synthSnatch(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Heavy rubber-stamp low thump + punchy brassy alert sting
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = "sine";
    thump.frequency.setValueAtTime(145, t);
    thump.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    tGain.gain.setValueAtTime(0.55, t);
    tGain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    thump.connect(tGain);
    tGain.connect(dest);
    thump.start(t);
    thump.stop(t + 0.19);

    // Stamp slap noise burst
    const slap = ctx.createBufferSource();
    slap.buffer = this.ensureNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, t);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.28, t);
    sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    slap.connect(lp);
    lp.connect(sGain);
    sGain.connect(dest);
    slap.start(t);
    slap.stop(t + 0.06);

    // Punchy brassy alert sting (F4 -> C5)
    const notes = [
      { freq: 349.23, offset: 0.05, dur: 0.12 },
      { freq: 523.25, offset: 0.14, dur: 0.24 },
    ];
    for (const note of notes) {
      const start = t + note.offset;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2200, start);
      filter.frequency.exponentialRampToValueAtTime(900, start + note.dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.18, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, start + note.dur);
      filter.connect(g);
      g.connect(dest);

      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(note.freq, start);
        osc.detune.setValueAtTime(detune, start);
        osc.connect(filter);
        osc.start(start);
        osc.stop(start + note.dur + 0.02);
      }
    }
  }

  private synthCursed(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Comedic descending muted wah-wah trombone slide
    const steps = [
      { freq: 233.08, endFreq: 228, offset: 0.0, dur: 0.2 }, // Bb3
      { freq: 220.0, endFreq: 215, offset: 0.22, dur: 0.2 }, // A3
      { freq: 207.65, endFreq: 203, offset: 0.44, dur: 0.2 }, // Ab3
      { freq: 196.0, endFreq: 164.81, offset: 0.66, dur: 0.48 }, // G3 -> E3 comedic slide
    ];
    for (const step of steps) {
      const start = t + step.offset;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(step.freq, start);
      osc.frequency.exponentialRampToValueAtTime(step.endFreq, start + step.dur);

      const wah = ctx.createBiquadFilter();
      wah.type = "bandpass";
      wah.Q.setValueAtTime(4.2, start);
      wah.frequency.setValueAtTime(520, start);
      wah.frequency.linearRampToValueAtTime(1150, start + step.dur * 0.35);
      wah.frequency.exponentialRampToValueAtTime(420, start + step.dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.26, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, start + step.dur);

      osc.connect(wah);
      wah.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + step.dur + 0.03);
    }
  }

  private synthChase(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Sparkling ascending arpeggio metallic foil chime
    const freqs = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
    freqs.forEach((freq, idx) => {
      const start = t + idx * 0.055;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      osc.type = "triangle";
      overtone.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      overtone.frequency.setValueAtTime(freq * 2.01, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.18, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.42);

      const og = ctx.createGain();
      og.gain.setValueAtTime(0.07, start);
      og.gain.exponentialRampToValueAtTime(0.001, start + 0.25);

      osc.connect(g);
      overtone.connect(og);
      og.connect(g);
      g.connect(dest);

      osc.start(start);
      overtone.start(start);
      osc.stop(start + 0.45);
      overtone.stop(start + 0.3);
    });
  }

  private synthStar(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Warm golden bell ping
    const partials = [
      { freq: 880, amp: 0.22, dur: 0.38 },
      { freq: 1318.51, amp: 0.14, dur: 0.3 },
      { freq: 2637.02, amp: 0.06, dur: 0.18 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(p.amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t + p.dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + p.dur + 0.02);
    }
  }

  private synthTick(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Subtle wooden metronome tick
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1420, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.022);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.026);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.03);
  }

  private synthPoint(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Pleasant two-tone riso chime (E5 -> A5)
    const notes = [
      { freq: 659.25, offset: 0.0, dur: 0.14 },
      { freq: 880.0, offset: 0.085, dur: 0.24 },
    ];
    for (const n of notes) {
      const start = t + n.offset;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(n.freq, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.2, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, start + n.dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(start);
      osc.stop(start + n.dur + 0.02);
    }
  }

  private synthFanfare(ctx: AudioContext, dest: AudioNode, t: number): void {
    // Joyful 4-note holiday brass/marimba chord flourish
    const melody = [
      { freq: 523.25, offset: 0.0, dur: 0.16 }, // C5
      { freq: 659.25, offset: 0.11, dur: 0.16 }, // E5
      { freq: 783.99, offset: 0.22, dur: 0.16 }, // G5
      { freq: 1046.5, offset: 0.34, dur: 0.65 }, // C6
    ];
    for (const n of melody) {
      const start = t + n.offset;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(n.freq, start);

      const harm = ctx.createOscillator();
      harm.type = "sine";
      harm.frequency.setValueAtTime(n.freq * 2, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.22, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, start + n.dur);

      const hg = ctx.createGain();
      hg.gain.setValueAtTime(0.08, start);
      hg.gain.exponentialRampToValueAtTime(0.001, start + n.dur * 0.6);

      osc.connect(g);
      harm.connect(hg);
      hg.connect(g);
      g.connect(dest);

      osc.start(start);
      harm.start(start);
      osc.stop(start + n.dur + 0.04);
      harm.stop(start + n.dur + 0.04);
    }

    // Warm final triad shimmer chord under C6
    for (const chordFreq of [523.25, 659.25, 783.99]) {
      const start = t + 0.34;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(chordFreq, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.11, start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.68);
      osc.connect(g);
      g.connect(dest);
      osc.start(start);
      osc.stop(start + 0.72);
    }
  }
}

export const soundEngine = new SoundEngine();

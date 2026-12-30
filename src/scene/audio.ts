/**
 * Procedural Web Audio soundscape for TOKYO — AFTER MIDNIGHT.
 * Zero external audio assets needed; cleanly unlocked on user gesture.
 */
export class TokyoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private patterGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private neonBuzzGain: GainNode | null = null;
  private enabled = false;
  private initialized = false;
  private rainIntensity = 0.85;
  private dropletTimer = 0;
  private thunderTimer = 18;
  private lastWhooshTime = 0;

  public async setEnabled(on: boolean): Promise<boolean> {
    this.enabled = on;
    if (on && !this.initialized) {
      try {
        await this.init();
      } catch {
        this.enabled = false;
        return false;
      }
    }
    if (!this.ctx || !this.masterGain) return this.enabled;

    if (on) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.68, now, 0.25);
    } else {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.2);
    }
    return this.enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private async init(): Promise<void> {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) throw new Error('Web Audio unavailable');

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Generate 3s looping pink-ish stereo noise buffer for lush rain bed
    const length = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = noiseBuffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
      }
    }

    // Rain main wash
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;

    const rainHP = ctx.createBiquadFilter();
    rainHP.type = 'highpass';
    rainHP.frequency.value = 260;

    const rainLP = ctx.createBiquadFilter();
    rainLP.type = 'lowpass';
    rainLP.frequency.value = 3400;
    this.rainFilter = rainLP;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.42;
    this.rainGain = rainGain;

    rainSrc.connect(rainHP);
    rainHP.connect(rainLP);
    rainLP.connect(rainGain);
    rainGain.connect(master);
    rainSrc.start();

    // High-frequency crisp drizzle hiss
    const patterSrc = ctx.createBufferSource();
    patterSrc.buffer = noiseBuffer;
    patterSrc.loop = true;
    patterSrc.playbackRate.value = 1.45;

    const patterBP = ctx.createBiquadFilter();
    patterBP.type = 'bandpass';
    patterBP.frequency.value = 5200;
    patterBP.Q.value = 0.9;

    const patterGain = ctx.createGain();
    patterGain.gain.value = 0.14;
    this.patterGain = patterGain;

    patterSrc.connect(patterBP);
    patterBP.connect(patterGain);
    patterGain.connect(master);
    patterSrc.start();

    // Distant Tokyo city hum / highway rumble
    const humOsc = ctx.createOscillator();
    humOsc.type = 'sawtooth';
    humOsc.frequency.value = 56;
    const humLP = ctx.createBiquadFilter();
    humLP.type = 'lowpass';
    humLP.frequency.value = 108;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.045;
    this.humGain = humGain;

    humOsc.connect(humLP);
    humLP.connect(humGain);
    humGain.connect(master);
    humOsc.start();

    // Subtle neon transformer buzz (120Hz + 240Hz harmonics)
    const buzzOsc = ctx.createOscillator();
    buzzOsc.type = 'triangle';
    buzzOsc.frequency.value = 120;
    const buzzBP = ctx.createBiquadFilter();
    buzzBP.type = 'bandpass';
    buzzBP.frequency.value = 240;
    buzzBP.Q.value = 3.2;
    const buzzGain = ctx.createGain();
    buzzGain.gain.value = 0.012;
    this.neonBuzzGain = buzzGain;

    buzzOsc.connect(buzzBP);
    buzzBP.connect(buzzGain);
    buzzGain.connect(master);
    buzzOsc.start();

    this.initialized = true;
  }

  public update(dt: number, elapsed: number, rainIntensity: number, neonFactor: number): void {
    this.rainIntensity = rainIntensity;
    if (!this.enabled || !this.ctx || !this.initialized) return;

    const now = this.ctx.currentTime;
    const gust = 0.88 + 0.12 * Math.sin(elapsed * 0.43) + 0.06 * Math.sin(elapsed * 1.13);

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(Math.max(0.0001, rainIntensity * 0.56 * gust), now, 0.15);
    }
    if (this.rainFilter) {
      this.rainFilter.frequency.setTargetAtTime(900 + rainIntensity * 3200 * gust, now, 0.2);
    }
    if (this.patterGain) {
      this.patterGain.gain.setTargetAtTime(Math.max(0.0001, rainIntensity * rainIntensity * 0.22), now, 0.15);
    }
    if (this.neonBuzzGain) {
      this.neonBuzzGain.gain.setTargetAtTime(0.0001 + neonFactor * 0.014, now, 0.18);
    }
    if (this.humGain) {
      this.humGain.gain.setTargetAtTime(0.042 + 0.01 * Math.sin(elapsed * 0.27), now, 0.4);
    }

    // Occasional soft droplet splashes
    if (rainIntensity > 0.12) {
      this.dropletTimer -= dt;
      if (this.dropletTimer <= 0) {
        this.playDroplet();
        this.dropletTimer = (0.08 + Math.random() * 0.22) / (0.3 + rainIntensity);
      }
    }

    // Occasional distant muffled thunder during heavy rain
    if (rainIntensity > 0.72) {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.playDistantThunder();
        this.thunderTimer = 26 + Math.random() * 34;
      }
    }
  }

  public triggerCarWhoosh(speedFactor = 1, pan = 0): void {
    if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhooshTime < 2.2) return;
    this.lastWhooshTime = now;

    const dur = 1.45;
    const bufLen = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(220 * speedFactor, now);
    filter.frequency.exponentialRampToValueAtTime(640 * speedFactor, now + dur * 0.42);
    filter.frequency.exponentialRampToValueAtTime(170 * speedFactor, now + dur);

    const gain = this.ctx.createGain();
    const peak = 0.09 + 0.07 * this.rainIntensity;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + dur * 0.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, -pan)), now);
      panner.pan.linearRampToValueAtTime(Math.max(-0.85, Math.min(0.85, pan)), now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(panner);
      panner.connect(this.masterGain);
    } else {
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
    }

    src.start(now);
    src.stop(now + dur + 0.05);
  }

  public playClick(pitch = 620): void {
    if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.55, now + 0.045);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private playDroplet(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = 1100 + Math.random() * 2100;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.42, now + 0.035);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.008 * this.rainIntensity, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  private playDistantThunder(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = 4.2;
    const bufLen = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      data[i] = last * 3.5;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, now);
    lp.frequency.linearRampToValueAtTime(75, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.1);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}

import { WeaponCategory } from '../types/game';

class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private volume = 0.65;
  private sfxVolume = 0.85;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume * this.sfxVolume;
      this.masterGain.connect(this.ctx.destination);
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildNoiseBuffer() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  public setVolumes(master: number, sfx: number) {
    this.volume = master;
    this.sfxVolume = sfx;
    if (this.masterGain) {
      this.masterGain.gain.value = master * sfx;
    }
  }

  public playGunshot(category: WeaponCategory, distance = 0) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = ctx.currentTime;
    const atten = Math.max(0.06, Math.min(1, 1 - distance / 130));
    if (atten < 0.08 && distance > 110) return;

    // Noise burst (supersonic crack + muzzle blast)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = category === 'smg' ? 'bandpass' : 'lowpass';
    const baseFreq =
      category === 'dmr'
        ? 2600
        : category === 'shotgun'
          ? 1800
          : category === 'smg'
            ? 1450
            : category === 'pistol'
              ? 2200
              : 2400;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.frequency.exponentialRampToValueAtTime(category === 'smg' ? 420 : 240, now + 0.16);

    const nGain = ctx.createGain();
    const peak = (category === 'shotgun' ? 0.85 : category === 'dmr' ? 0.78 : category === 'smg' ? 0.42 : 0.62) * atten;
    const decay = category === 'dmr' ? 0.34 : category === 'shotgun' ? 0.28 : category === 'smg' ? 0.09 : 0.16;
    nGain.gain.setValueAtTime(peak, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + decay);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + decay + 0.03);

    // Low punch oscillator
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const startHz = category === 'shotgun' ? 140 : category === 'dmr' ? 165 : category === 'smg' ? 210 : 185;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.45 * atten, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(oGain);
    oGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playEmptyClick() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playReload() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    [0, 0.24, 0.56].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(idx === 2 ? 760 : 520 + idx * 80, now + offset);
      osc.frequency.exponentialRampToValueAtTime(220, now + offset + 0.045);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    });
  }

  public playPickup() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    [520, 740].forEach((hz, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, now + i * 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.14);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.15);
    });
  }

  public playHitMarker(headshot = false, kill = false) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = headshot ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(kill ? 1480 : headshot ? 1850 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(kill ? 520 : 420, now + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(headshot ? 0.24 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (kill ? 0.14 : 0.065));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playMetalPing() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650 + Math.random() * 250, now);
    osc.frequency.exponentialRampToValueAtTime(1120, now + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playFootstep(sprinting = false) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = sprinting ? 480 : 340;
    const g = ctx.createGain();
    g.gain.setValueAtTime(sprinting ? 0.11 : 0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.075);
  }

  public playHeal() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    [400, 560, 720].forEach((hz, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, now + i * 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.22);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.23);
    });
  }

  public playUiClick() {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }
}

export const audioEngine = new TacticalAudioEngine();

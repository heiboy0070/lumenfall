export type SfxName =
  | 'shoot'
  | 'hit'
  | 'kill'
  | 'hurt'
  | 'dash'
  | 'pulse'
  | 'levelup'
  | 'relic'
  | 'chest'
  | 'portal'
  | 'boss'
  | 'victory'
  | 'gameover'
  | 'ui';

const MUTE_KEY = 'lumenfall.muted.v1';

/** 完全基于 WebAudio 的合成音效与环境声，不依赖外部音频文件。 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStarted = false;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  async start(): Promise<void> {
    if (!this.ctx) this.createContext();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // 某些浏览器拒绝自动恢复，下一次用户手势会重试。
      }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // 忽略隐私模式下的 localStorage 错误。
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.025);
    }
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  play(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    switch (name) {
      case 'shoot':
        this.noise(0.045, 0.055, 1900, 0.002, now);
        this.tone(520, 0.055, 'sawtooth', 0.035, now, 240);
        break;
      case 'hit':
        this.tone(880, 0.035, 'triangle', 0.04, now, 620);
        break;
      case 'kill':
        this.noise(0.12, 0.07, 840, 0.004, now);
        this.tone(170, 0.16, 'sawtooth', 0.08, now, 55);
        break;
      case 'hurt':
        this.tone(150, 0.18, 'square', 0.11, now, 55);
        this.noise(0.08, 0.05, 320, 0.002, now);
        break;
      case 'dash':
        this.noise(0.18, 0.06, 2600, 0.004, now);
        this.tone(260, 0.16, 'triangle', 0.035, now, 760);
        break;
      case 'pulse':
        this.tone(85, 0.55, 'sine', 0.17, now, 32);
        this.tone(220, 0.32, 'triangle', 0.05, now, 90);
        this.noise(0.4, 0.1, 420, 0.006, now);
        break;
      case 'levelup':
        this.arp([523.25, 659.25, 783.99, 1046.5], 0.085, 0.07, now, 'triangle');
        this.tone(1568, 0.35, 'sine', 0.035, now + 0.32);
        break;
      case 'relic':
        this.arp([880, 1174.66, 1567.98], 0.06, 0.05, now, 'sine');
        this.tone(1760, 0.4, 'sine', 0.025, now + 0.2);
        break;
      case 'chest':
        this.tone(120, 0.18, 'square', 0.06, now, 70);
        this.noise(0.22, 0.05, 700, 0.01, now + 0.06);
        this.arp([659.25, 987.77, 1318.5], 0.07, 0.045, now + 0.2, 'sine');
        break;
      case 'portal':
        this.tone(110, 1.8, 'sawtooth', 0.055, now, 220);
        this.tone(164.81, 1.6, 'sine', 0.07, now, 329.63);
        this.arp([392, 523.25, 659.25, 783.99], 0.16, 0.055, now + 0.25, 'triangle');
        this.noise(1.2, 0.045, 1200, 0.02, now);
        break;
      case 'boss':
        this.tone(52, 1.1, 'sawtooth', 0.17, now, 38);
        this.tone(78, 0.9, 'square', 0.055, now, 44);
        this.noise(1.1, 0.1, 190, 0.012, now);
        break;
      case 'victory':
        this.arp([392, 523.25, 659.25, 783.99, 1046.5, 1318.5], 0.14, 0.075, now, 'triangle');
        this.tone(196, 1.6, 'sine', 0.08, now, 196);
        break;
      case 'gameover':
        this.tone(196, 1.6, 'sawtooth', 0.045, now, 49);
        this.arp([293.66, 261.63, 220, 164.81], 0.2, 0.055, now + 0.15, 'triangle');
        break;
      case 'ui':
        this.tone(740, 0.028, 'square', 0.02, now, 560);
        break;
    }
  }

  startAmbient(): void {
    if (this.musicStarted) return;
    if (!this.ctx) this.createContext();
    if (!this.ctx || !this.musicGain) return;
    this.musicStarted = true;
    const now = this.ctx.currentTime;
    const drone = this.ctx.createOscillator();
    drone.type = 'sawtooth';
    drone.frequency.setValueAtTime(55, now);
    const drone2 = this.ctx.createOscillator();
    drone2.type = 'triangle';
    drone2.frequency.setValueAtTime(82.41, now);
    drone2.detune.setValueAtTime(7, now);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(190, now);
    filter.Q.setValueAtTime(0.7, now);
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.075, now);
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.setValueAtTime(105, now);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    const droneGain = this.ctx.createGain();
    droneGain.gain.setValueAtTime(0.06, now);
    drone.connect(filter);
    drone2.connect(filter);
    filter.connect(droneGain);
    droneGain.connect(this.musicGain);
    drone.start(now);
    drone2.start(now);
    lfo.start(now);

    const scale = [220, 261.63, 293.66, 329.63, 392, 440, 523.25];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.muted) return;
      const note = scale[Math.floor(Math.random() * scale.length)] as number;
      const start = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note, start);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.018, start + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.8);
      osc.connect(gain);
      gain.connect(this.musicGain);
      osc.start(start);
      osc.stop(start + 1.9);
    }, 2600);
  }

  dispose(): void {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }

  private createContext(): void {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    this.ctx = new AudioCtor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.95;
    this.sfxGain.connect(this.master);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.24;
    this.musicGain.connect(this.master);
    const bufferLength = Math.floor(this.ctx.sampleRate * 1.2);
    const buffer = this.ctx.createBuffer(1, bufferLength, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferLength; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
  }

  private tone(
    frequency: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startAt: number,
    slideTo?: number,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const oscillator = this.ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startAt);
    if (slideTo !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), startAt + duration);
    }
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startAt + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    oscillator.connect(gain);
    gain.connect(this.sfxGain);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.03);
  }

  private noise(
    duration: number,
    volume: number,
    filterFrequency: number,
    attack: number,
    startAt: number,
  ): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFrequency, startAt);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startAt + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    source.start(startAt, Math.random() * 0.25, duration + 0.02);
  }

  private arp(
    notes: number[],
    step: number,
    volume: number,
    startAt: number,
    type: OscillatorType,
  ): void {
    notes.forEach((note, index) => {
      this.tone(note, step * 2.3, type, volume, startAt + index * step);
    });
  }
}

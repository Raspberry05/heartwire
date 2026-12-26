// Compact procedural audio. Same idea as TIDELIGHT — oscillators only, no samples —
// sized for a boss fight instead of a whole town.

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private muted = false;
  private musicVol = 0.7;
  private sfxVol = 0.9;
  private drone: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private intensity = 0.2;

  get isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.8;
        this.music = this.ctx.createGain();
        this.music.gain.value = this.musicVol;
        this.sfxBus = this.ctx.createGain();
        this.sfxBus.gain.value = this.sfxVol;
        this.music.connect(this.master);
        this.sfxBus.connect(this.master);
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.ensureDrone();
    } catch {
      /* audio must never break the fight */
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  setMix(music: number, sfx: number): void {
    this.musicVol = Math.max(0, Math.min(1, music));
    this.sfxVol = Math.max(0, Math.min(1, sfx));
    if (this.ctx && this.music && this.sfxBus) {
      this.music.gain.setTargetAtTime(this.musicVol, this.ctx.currentTime, 0.04);
      this.sfxBus.gain.setTargetAtTime(this.sfxVol, this.ctx.currentTime, 0.04);
    }
  }

  /** 0 calm, 1 the cord is about to snap. */
  setIntensity(v: number): void {
    this.intensity = Math.max(0, Math.min(1, v));
    if (!this.ctx || !this.drone || !this.droneGain) return;
    const now = this.ctx.currentTime;
    this.drone.frequency.setTargetAtTime(46 + this.intensity * 18, now, 0.2);
    this.droneGain.gain.setTargetAtTime(0.04 + this.intensity * 0.05, now, 0.2);
  }

  play(name: 'dash' | 'hurt' | 'cut' | 'join' | 'click' | 'win' | 'snap' | 'heal' | 'phase'): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.connect(g);
    g.connect(this.sfxBus);
    const tone = {
      dash: [520, 0.12, 'sine'],
      hurt: [140, 0.18, 'triangle'],
      cut: [680, 0.07, 'square'],
      join: [440, 0.16, 'sine'],
      click: [700, 0.04, 'sine'],
      win: [523, 0.4, 'sine'],
      snap: [90, 0.35, 'sawtooth'],
      heal: [880, 0.12, 'sine'],
      phase: [220, 0.28, 'triangle'],
    } as const;
    const [freq, dur, type] = tone[name];
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (name === 'dash') o.frequency.exponentialRampToValueAtTime(180, t + dur);
    if (name === 'win') o.frequency.exponentialRampToValueAtTime(880, t + dur);
    if (name === 'cut') o.frequency.setValueAtTime(freq + Math.random() * 180, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(name === 'cut' ? 0.05 : 0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private ensureDrone(): void {
    if (!this.ctx || !this.music || this.drone) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 52;
    g.gain.value = 0.045;
    o.connect(g);
    g.connect(this.music);
    o.start();
    this.drone = o;
    this.droneGain = g;
  }
}

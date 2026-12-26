import { AudioEngine } from './audio';
import { Controls } from './controls';
import { Fight } from './fight';
import { Input } from './input';
import { applyRenderTune, loadPrefs, savePrefs, type GamePrefs } from './settings';
import { UI } from '../ui/ui';
import { clamp } from './util';

type SceneName = 'title' | 'fight';

export class Game {
  scene: SceneName = 'title';
  input: Input;
  audio: AudioEngine;
  controls: Controls;
  prefs: GamePrefs;
  ui: UI;
  fight: Fight | null = null;
  time = 0;
  titleT = 0;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private stage: HTMLElement;
  private quality = 1;
  private lastTs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsClock = 0;

  constructor() {
    this.canvas = document.getElementById('game') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.stage = document.getElementById('stage') as HTMLElement;
    this.input = new Input();
    this.prefs = loadPrefs();
    applyRenderTune(this.prefs);
    this.controls = new Controls(this.prefs);
    this.audio = new AudioEngine();
    this.audio.setMix(this.prefs.musicVolume, this.prefs.sfxVolume);
    this.ui = new UI(this);
    this.input.attach(this.stage, this.canvas, (code) => this.onKeyDown(code));
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('fullscreenchange', () => {
      this.prefs.fullscreen = !!document.fullscreenElement;
      savePrefs(this.prefs);
      this.onResize();
    });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    window.addEventListener('keydown', () => this.audio.unlock(), { capture: true });
    this.onResize();
    this.ui.showTitle();
    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this.frame(ts));
  }

  startFight(): void {
    this.audio.unlock();
    this.audio.play('click');
    if (this.scene === 'fight' && this.fight && this.fight.mode !== 'won' && this.fight.mode !== 'lost') return;
    this.scene = 'fight';
    this.fight = new Fight(this);
    this.ui.showFight();
    this.input.clear();
  }

  backToTitle(): void {
    this.audio.play('click');
    this.scene = 'title';
    this.fight = null;
    this.ui.showTitle();
    this.input.clear();
  }

  retry(): void {
    this.audio.unlock();
    if (!this.fight) this.startFight();
    else {
      this.fight.retry();
      this.ui.clearResult();
    }
  }

  updatePrefs(patch: Partial<GamePrefs>): void {
    Object.assign(this.prefs, patch);
    this.controls.setPrefs(this.prefs);
    applyRenderTune(this.prefs);
    this.audio.setMix(this.prefs.musicVolume, this.prefs.sfxVolume);
    savePrefs(this.prefs);
    this.onResize();
    if (this.prefs.fullscreen && !document.fullscreenElement) {
      document.getElementById('viewport')?.requestFullscreen?.().catch(() => undefined);
    } else if (!this.prefs.fullscreen && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }
  }

  toggleSound(): void {
    const next = this.audio.isMuted;
    this.audio.unlock();
    this.audio.setMuted(!next);
    if (!next) this.audio.play('click');
    this.ui.updateSound();
  }

  private onResize(): void {
    const mode = this.prefs?.resolution ?? 'auto';
    const box = mode === 'auto' ? { w: window.innerWidth, h: window.innerHeight } : { w: Math.min(window.innerWidth, Number(mode.split('x')[0])), h: Math.min(window.innerHeight, Number(mode.split('x')[1])) };
    const s = Math.min(box.w / 1600, box.h / 900);
    const left = (window.innerWidth - 1600 * s) / 2;
    const top = (window.innerHeight - 900 * s) / 2;
    this.stage.style.transform = `translate(${left}px, ${top}px) scale(${s})`;
    const dprCap = this.prefs?.graphics === 'performance' ? 1 : this.prefs?.graphics === 'beautiful' ? 2 : 1.5;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    this.quality = clamp(s * dpr, 0.7, dprCap);
    const w = Math.round(1600 * this.quality);
    const h = Math.round(900 * this.quality);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private onKeyDown(code: string): void {
    if (this.controls.consumeCaptureKey(code)) {
      this.ui.refreshSettings();
      return;
    }
    if (this.ui.isOpen()) {
      this.ui.onKey(code);
      return;
    }
    if (this.scene === 'title' && code === 'Enter') this.startFight();
    if (this.controls.matches('pause', code) && this.scene === 'fight') this.ui.openSettings(false);
    if (this.controls.matches('help', code)) this.ui.openHelp();
  }

  private frame(ts: number): void {
    const raw = clamp((ts - this.lastTs) / 1000, 0, 0.05);
    this.lastTs = ts;
    const cap = this.prefs.fpsCap;
    if (cap > 0) {
      this.fpsAccum += raw;
      if (this.fpsAccum < (1 / cap) * 0.9) {
        requestAnimationFrame((t) => this.frame(t));
        return;
      }
      const dt = Math.min(this.fpsAccum, 0.05);
      this.fpsAccum = 0;
      this.step(dt);
    } else this.step(raw);
    requestAnimationFrame((t) => this.frame(t));
  }

  private step(dt: number): void {
    this.fpsFrames += 1;
    this.fpsClock += dt;
    if (this.fpsClock >= 0.4) {
      this.ui.setFps(this.prefs.showFps ? Math.round(this.fpsFrames / this.fpsClock) : 0);
      this.fpsFrames = 0;
      this.fpsClock = 0;
    }
    try {
      this.tick(dt);
      this.render();
    } catch (err) {
      console.error('[Heartwire] frame error', err);
    }
  }

  private tick(dt: number): void {
    this.time += dt;
    this.controls.poll(this.input, dt);
    for (const ev of this.controls.takeEvents()) {
      if (this.scene === 'fight') this.ui.toast(ev.text);
    }
    this.ui.pumpController();
    this.ui.updatePadLive(dt);
    if (this.scene === 'title') this.titleT += dt;
    else if (this.fight && !this.ui.isOpen()) this.fight.update(dt);
    if (this.scene === 'fight' && this.fight) this.ui.updateHud(this.fight.hud());
    if (!this.ui.isOpen() && this.scene === 'fight' && this.controls.pauseEdge()) this.ui.openSettings(false);
    this.input.endFrame();
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.quality, 0, 0, this.quality, 0, 0);
    ctx.clearRect(0, 0, 1600, 900);
    if (this.scene === 'fight' && this.fight) {
      ctx.save();
      if (this.prefs.screenShake && this.fight.shake > 0.4) {
        ctx.translate((Math.random() - 0.5) * this.fight.shake, (Math.random() - 0.5) * this.fight.shake);
      }
      this.fight.render(ctx);
      ctx.restore();
    }
    else this.drawTitle(ctx);
  }

  private drawTitle(ctx: CanvasRenderingContext2D): void {
    const t = this.titleT;
    const g = ctx.createRadialGradient(800, 420, 40, 800, 450, 760);
    g.addColorStop(0, '#241433');
    g.addColorStop(1, '#07060f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1600, 900);
    const ax = 430 + Math.sin(t * 0.8) * 18;
    const ay = 168;
    const bx = 1170 + Math.cos(t * 0.7) * 16;
    const by = 188;
    ctx.strokeStyle = 'rgba(255, 214, 120, 0.85)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.fillStyle = '#fff8e8';
    ctx.beginPath();
    ctx.arc((ax + bx) / 2, (ay + by) / 2, 8, 0, Math.PI * 2);
    ctx.fill();
    for (const [x, y, c] of [
      [ax, ay, '#ffd27a'],
      [bx, by, '#7fe9ff'],
    ] as const) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

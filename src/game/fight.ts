// HEARTWIRE fight. The only weapon is the cord between players.
// An enemy takes damage when it sits on that cord — hardest at the middle.
// Health is shared. The lower it falls, the hotter the cord cuts.

import type { AudioEngine } from './audio';
import { rumblePad, type Controls } from './controls';
import { renderTune, type GamePrefs } from './settings';
import { TAU, angleTo, clamp, damp, dist, lerp, mixHex, rand, rgba } from './util';

interface FightHost {
  controls: Controls;
  audio: AudioEngine;
  prefs: GamePrefs;
}

const CX = 800;
const CY = 450;
const ARENA_R = 392;
const SPEED = 268;
const DASH_SPEED = 760;
const DASH_TIME = 0.15;
const DASH_CD = 0.46;
const DASH_INV = 0.2;
const HURT_INV = 0.45;
const BOSS_HP = 3960;

/** Named acts of the fight. Each opens as the health bar crosses its mark; the difficulty itself ramps continuously. */
const ACTS: { at: number; name: string; coach: string }[] = [
  { at: 0, name: 'WEAVE', coach: 'The Spindle will not sit still. It gets bolder as its health bar falls — keep one body each side and mirror each other. Every pattern opens somewhere.' },
  { at: 0.16, name: 'SNARE', coach: 'Snare. Cross beams join the weave. Every volley still opens somewhere — mirror across the middle and slide through.' },
  { at: 0.34, name: 'TANGLE', coach: 'Tangle. It blooms now, and the spirals come in pairs. Wait for the quiet beat, then cut.' },
  { at: 0.5, name: 'UNRAVEL', coach: 'Unravel. It dives and the rings come twice. The openings are still there. Mirror, slide, cut.' },
  { at: 0.64, name: 'SEVER', coach: 'Sever. Curtains sweep the arena — step through the window at your own height.' },
  { at: 0.82, name: 'UNSPOOL', coach: 'Unspool. The last threads are the fastest: diagonal beams, double curtains, three arms. Every opening is still there.' },
];

export interface Fighter {
  slot: number;
  name: string;
  color: string;
  x: number;
  y: number;
  facing: number;
  dashT: number;
  dashCd: number;
  dashX: number;
  dashY: number;
  iframes: number;
  brace: boolean;
  blink: number;
}

interface Knot {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  r: number;
  vx: number;
  vy: number;
  tick: number;
  flash: number;
}

interface Mote {
  x: number;
  y: number;
  life: number;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  life: number;
  color: string;
}

interface Beam {
  angle: number;
  delay: number;
  active: number;
  width: number;
  dmg: number;
  spin: number;
  /** Arms drawn through the Spindle. The basic cross has four; the late diagonal has two. */
  arms?: number;
}

interface RingTell {
  delay: number;
  count: number;
  speed: number;
  margin: number;
  dmg: number;
}

interface FanTell {
  delay: number;
  angle: number;
  count: number;
  spread: number;
  speed: number;
  dmg: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

export interface BossTune {
  heat: number;
  phase: number;
  rest: number;
  trickle: number;
  trickleSpeed: number;
  ringCount: number;
  ringSpeed: number;
  ringMargin: number;
  secondRing: boolean;
  fanCount: number;
  fanSpeed: number;
  petals: number;
  petalSpeed: number;
  spiralArm: number;
  spiralRate: number;
  spiralOn: number;
  spiralSpeed: number;
  beamSpin: number;
  beamWidth: number;
  doubleCurtain: boolean;
  doubleCross: boolean;
  pool: string[];
}

export interface FightHud {
  hp: number;
  maxHp: number;
  mult: number;
  wounded: boolean;
  bossHp: number;
  bossMax: number;
  bossName: string;
  phaseLabel: string;
  coach: string;
  mode: 'teach' | 'boss' | 'won' | 'lost';
  time: number;
  hits: number;
  peak: number;
  lowest: number;
  players: { name: string; color: string; bracing: boolean }[];
}

export function cordMultiplier(hpPct: number): number {
  const missing = 1 - clamp(hpPct, 0, 1);
  return 1 + missing * 0.55 + missing * missing * 2.7;
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): { dist: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const ab2 = abx * abx + aby * aby || 1;
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / ab2, 0, 1);
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return { dist: Math.hypot(px - cx, py - cy), t };
}

export function sweetFactor(t: number): number {
  return clamp(1 - Math.abs(t - 0.5) * 1.35, 0.32, 1);
}

type Anchor = { x: number; y: number; color: string; name: string; brace?: boolean };

export class Fight {
  t = 0;
  mode: 'teach' | 'boss' | 'won' | 'lost' = 'teach';
  hp = 100;
  maxHp = 100;
  players: Fighter[] = [];
  echo = { x: 800, y: 230, on: true };
  knots: Knot[] = [];
  motes: Mote[] = [];
  bullets: Bullet[] = [];
  beams: Beam[] = [];
  rings: RingTell[] = [];
  fans: FanTell[] = [];
  floats: FloatText[] = [];
  boss = {
    x: CX,
    y: CY,
    hp: BOSS_HP,
    maxHp: BOSS_HP,
    phase: 0,
    pattern: 'rest',
    timer: 1.2,
    angle: 0,
    flash: 0,
    lockX: CX,
    lockY: CY,
    diveT: 0,
    diveX: 0,
    diveY: 0,
    r: 36,
    tick: 0,
    wanderX: CX,
    wanderY: CY,
    wanderT: 0.4,
  };
  shake = 0;
  banner = 'WASD AND ARROWS, TOGETHER';
  bannerT = 2.8;
  coach = 'WASD moves Lux. Arrows move Nyx. Move both at once so the diamond crosses a knot.';
  hits = 0;
  peak = 1;
  lowest = 1;
  quiet = 0;
  teachTime = 0;
  spiralAngle = 0;
  spiralOn = 0;
  spiralArm = 1;
  spiralRate = 0.12;
  curtainSide = 1;
  trickle = 0.8;
  curtainPending = 0;
  pendingRest = 0.45;
  lastPattern = '';
  private nextDrop = 0.92;
  resultTime = 0;
  private taught = false;

  constructor(private game: FightHost) {
    this.syncPlayers(true);
    this.boss.maxHp = this.bossMaxHp();
    this.boss.hp = this.boss.maxHp;
    this.spawnTeach();
  }

  /** More bodies swing more cords, so the Spindle's bar grows with the party. */
  private bossMaxHp(): number {
    return Math.round(BOSS_HP * (1 + this.extra() * 0.35));
  }

  /** Which named act the health bar is in: 0..ACTS.length-1. */
  private actIndex(h: number): number {
    let idx = 0;
    for (let i = 0; i < ACTS.length; i++) if (h >= ACTS[i].at) idx = i;
    return idx;
  }

  get multiplier(): number {
    return cordMultiplier(this.hp / this.maxHp);
  }

  hud(): FightHud {
    const phaseLabel = this.mode === 'teach' ? 'THE KNOTS' : this.mode === 'won' ? 'THE CORD HELD' : this.mode === 'lost' ? 'THE CORD SNAPPED' : ACTS[this.boss.phase]?.name ?? 'WEAVE';
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      mult: this.multiplier,
      wounded: this.hp / this.maxHp < 0.45,
      bossHp: Math.max(0, this.boss.hp),
      bossMax: this.boss.maxHp,
      bossName: 'THE SPINDLE',
      phaseLabel,
      coach: this.coach,
      mode: this.mode,
      time: this.t,
      hits: this.hits,
      peak: this.peak,
      lowest: this.lowest,
      players: this.players.map((p) => ({ name: p.name, color: p.color, bracing: p.brace })),
    };
  }

  /** How far the Spindle's health bar has dropped: 0 fresh, 1 nearly cut through. */
  private heat(): number {
    return clamp(1 - this.boss.hp / this.boss.maxHp, 0, 1);
  }

  /** Every knob that ramps with the boss's health bar, in one place. */
  bossTune(): BossTune {
    const h = this.heat();
    const extra = this.extra();
    const phase = this.actIndex(h);
    return {
      heat: h,
      phase,
      rest: this.restBeat(),
      trickle: (1.05 - h * 0.55) / (1 + extra * 0.4),
      trickleSpeed: 135 + h * 55,
      ringCount: Math.round(11 + h * 12) + extra * 4,
      ringSpeed: 190 + h * 40,
      ringMargin: 0.5 - h * 0.12,
      secondRing: phase >= 3,
      fanCount: Math.round(3 + h * 2) + extra,
      fanSpeed: 280 + h * 50,
      petals: Math.round(9 + h * 5) + extra * 4,
      petalSpeed: 90 + h * 26,
      spiralArm: phase === 0 && extra === 0 ? 1 : 2 + (extra >= 2 || phase >= 5 ? 1 : 0),
      spiralRate: (0.16 - h * 0.06) / (1 + extra * 0.25),
      spiralOn: 1.3 + h * 1.1,
      spiralSpeed: 160 + h * 25,
      beamSpin: 0.28 + h * 0.44,
      beamWidth: 22 + h * 4,
      doubleCurtain: phase >= 5,
      doubleCross: phase >= 5,
      pool: this.patternPool(phase),
    };
  }

  retry(): void {
    this.mode = this.taught ? 'boss' : 'teach';
    this.hp = this.maxHp;
    this.bullets = [];
    this.beams = [];
    this.rings = [];
    this.fans = [];
    this.knots = [];
    this.motes = [];
    this.floats = [];
    this.boss.maxHp = this.bossMaxHp();
    this.boss.hp = this.boss.maxHp;
    this.boss.phase = 0;
    this.boss.pattern = 'rest';
    this.boss.timer = 1.1;
    this.boss.x = CX;
    this.boss.y = CY;
    this.boss.flash = 0;
    this.boss.tick = 0;
    this.boss.wanderT = 0.3;
    this.trickle = 0.6;
    this.curtainPending = 0;
    this.pendingRest = 0.45;
    this.lastPattern = '';
    this.nextDrop = 0.92;
    this.quiet = 0;
    this.shake = 0;
    this.resultTime = 0;
    this.bannerT = 2.2;
    if (this.mode === 'teach') {
      this.teachTime = 0;
      this.spawnTeach();
      this.banner = 'PUT THEM BETWEEN YOU';
      this.coach = 'The bright diamond is the blade. Stand so it crosses a knot.';
    } else {
      this.banner = 'THE SPINDLE REFORMS';
      this.coach = 'Same heart. Same cord. Cut it where the diamond sits.';
      this.game.audio.play('phase');
    }
  }

  private spawnTeach(): void {
    this.knots = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.4;
      this.knots.push({
        x: CX + Math.cos(a) * 250,
        y: CY + Math.sin(a) * 180,
        hp: 42,
        maxHp: 42,
        r: 22,
        vx: Math.cos(a + Math.PI) * 28,
        vy: Math.sin(a + Math.PI) * 22,
        tick: 0,
        flash: 0,
      });
    }
  }

  syncPlayers(initial = false): void {
    const want = this.game.controls.joined();
    const keep = new Set(want.map((s) => s.slot));
    this.players = this.players.filter((p) => keep.has(p.slot));
    want.forEach((s, i) => {
      if (this.players.some((p) => p.slot === s.slot)) {
        const p = this.players.find((x) => x.slot === s.slot)!;
        p.name = s.name;
        p.color = s.color;
        return;
      }
      const seats = [
        { x: 800, y: 640 },
        { x: 800, y: 260 },
        { x: 600, y: 450 },
        { x: 1000, y: 450 },
      ];
      const seat = seats[s.slot] ?? { x: CX + Math.cos(i) * 140, y: CY + Math.sin(i) * 100 };
      this.players.push({
        slot: s.slot,
        name: s.name,
        color: s.color,
        x: seat.x,
        y: seat.y,
        facing: 1,
        dashT: 0,
        dashCd: 0,
        dashX: 0,
        dashY: 0,
        iframes: initial ? 0.4 : 0.8,
        brace: false,
        blink: 1 + i,
      });
    });
    this.echo.on = this.players.length < 2;
  }

  update(dt: number): void {
    if (this.mode === 'won' || this.mode === 'lost') {
      this.resultTime += dt;
      this.floats.forEach((f) => (f.life -= dt));
      this.floats = this.floats.filter((f) => f.life > 0);
      return;
    }
    this.t += dt;
    this.bannerT = Math.max(0, this.bannerT - dt);
    this.shake = Math.max(0, this.shake - dt * 28);
    this.peak = Math.max(this.peak, this.multiplier);
    this.lowest = Math.min(this.lowest, this.hp / this.maxHp);
    this.syncPlayers();
    this.updatePlayers(dt);
    this.updateEcho(dt);
    this.updateKnots(dt);
    this.updateMotes(dt);
    this.applyCords(dt);
    if (this.mode === 'teach') this.updateTeach(dt);
    else this.updateBoss(dt);
    this.updateBullets(dt);
    this.updateBeams(dt);
    this.floats.forEach((f) => {
      f.life -= dt;
      f.y -= 28 * dt;
    });
    this.floats = this.floats.filter((f) => f.life > 0);
    if (this.mode === 'boss' && this.boss.hp <= 0) this.win();
    if (this.hp <= 0) this.lose();
    this.game.audio.setIntensity(1 - this.hp / this.maxHp);
  }

  private updatePlayers(dt: number): void {
    for (const p of this.players) {
      const frame = this.game.controls.frame(p.slot);
      p.dashCd = Math.max(0, p.dashCd - dt);
      p.iframes = Math.max(0, p.iframes - dt);
      p.blink -= dt;
      if (p.blink < -0.12) p.blink = rand(2.2, 4.2);
      p.brace = frame.attackHeld && p.dashT <= 0;
      if (frame.dashPressed && p.dashCd <= 0) {
        let dx = frame.moveX;
        let dy = frame.moveY;
        if (dx === 0 && dy === 0) {
          dx = p.facing;
          dy = 0;
        }
        const m = Math.hypot(dx, dy) || 1;
        p.dashX = dx / m;
        p.dashY = dy / m;
        p.dashT = DASH_TIME;
        p.dashCd = DASH_CD;
        p.iframes = Math.max(p.iframes, DASH_INV);
        this.game.audio.play('dash');
      }
      if (p.dashT > 0) {
        p.dashT -= dt;
        const stretch = this.stretchSpeed(p);
        p.x += p.dashX * DASH_SPEED * stretch * dt;
        p.y += p.dashY * DASH_SPEED * stretch * dt;
      } else if (frame.moveX || frame.moveY) {
        const slow = p.brace ? 0.5 : 1;
        const stretch = this.stretchSpeed(p);
        p.x += frame.moveX * SPEED * slow * stretch * dt;
        p.y += frame.moveY * SPEED * slow * stretch * dt;
        if (frame.moveX) p.facing = Math.sign(frame.moveX);
      }
      this.clampArena(p);
    }
  }

  /** Far end of a solo cord hurries. Close together, both walk normally. */
  private stretchSpeed(p: Fighter): number {
    if (this.players.length < 2) return 1;
    if (!this.game.controls.soloDualStick() && this.game.controls.slots[1]?.scheme !== 'buddy') return 1;
    if (this.game.controls.slots.some((s) => s.slot > 1 && s.joined && s.padIndex != null && s.padIndex >= 0)) return 1;
    const lead = this.players.find((x) => x.slot === 0) ?? this.players[0];
    const other = this.players.find((x) => x.slot !== lead.slot);
    if (!other || p === lead) return 1;
    const gap = dist(lead.x, lead.y, other.x, other.y);
    const stretch = clamp((gap - 84) / 230, 0, 1);
    const top = clamp(this.game.prefs.stretchSpeed || 2, 1, 4);
    return 1 + stretch * (top - 1);
  }

  private clampArena(p: { x: number; y: number }): void {
    const dx = p.x - CX;
    const dy = p.y - CY;
    const d = Math.hypot(dx, dy);
    const max = ARENA_R - 18;
    if (d > max) {
      p.x = CX + (dx / d) * max;
      p.y = CY + (dy / d) * max;
    }
  }

  private updateEcho(dt: number): void {
    if (!this.echo.on || !this.players[0]) return;
    const p = this.players[0];
    const focus = this.mode === 'boss' ? this.boss : this.knots[0] ?? { x: CX, y: CY };
    const ang = angleTo(focus.x, focus.y, p.x, p.y) + Math.PI;
    const tx = focus.x + Math.cos(ang) * 210;
    const ty = focus.y + Math.sin(ang) * 160;
    this.echo.x = damp(this.echo.x, tx, 7, dt);
    this.echo.y = damp(this.echo.y, ty, 7, dt);
    this.clampArena(this.echo);
  }

  private anchors(): Anchor[] {
    const humans: Anchor[] = this.players.map((p) => ({ x: p.x, y: p.y, color: p.color, name: p.name, brace: p.brace }));
    if (humans.length >= 2) return humans;
    if (!humans[0]) return [];
    return [humans[0], { x: this.echo.x, y: this.echo.y, color: '#d7c4ff', name: 'Echo', brace: false }];
  }

  private cords(): [Anchor, Anchor][] {
    const a = this.anchors();
    const out: [Anchor, Anchor][] = [];
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) out.push([a[i], a[j]]);
    return out;
  }

  private applyCords(dt: number): void {
    const cords = this.cords();
    if (!cords.length) return;
    const mult = this.multiplier;
    let bossHits: number[] = [];
    const cut = (ent: { x: number; y: number; r: number; hp: number; tick: number }, kind: 'knot' | 'boss') => {
      let best = 0;
      const extras: number[] = [];
      for (const [a, b] of cords) {
        const hit = distToSegment(ent.x, ent.y, a.x, a.y, b.x, b.y);
        const width = 20 + (a.brace || b.brace ? 12 : 0) + ent.r * 0.35;
        if (hit.dist > width) continue;
        const sweet = sweetFactor(hit.t);
        const brace = a.brace || b.brace ? 1.32 : 1;
        const dmg = 16 * sweet * brace * mult;
        extras.push(dmg);
        if (dmg > best) best = dmg;
      }
      if (best <= 0) return 0;
      extras.sort((x, y) => y - x);
      const total = kind === 'boss' ? extras[0] + extras.slice(1).reduce((s, n) => s + n * 0.35, 0) : extras[0];
      ent.tick -= dt;
      if (ent.tick > 0) return 0;
      ent.tick = 0.15;
      ent.hp -= total;
      this.quiet = 0;
      if (kind === 'boss') bossHits.push(total);
      if (renderTune.density > 0.5 && Math.random() < renderTune.density) {
        this.floats.push({ x: ent.x + rand(-10, 10), y: ent.y - 20, text: `${Math.round(total)}`, color: mult > 1.8 ? '#ff8f84' : '#ffe08a', life: 0.45 });
      }
      return total;
    };
    for (const k of this.knots) {
      const dealt = cut(k, 'knot');
      if (dealt) k.flash = 0.12;
    }
    if (this.mode === 'boss') {
      const dealt = cut(this.boss, 'boss');
      if (dealt) {
        this.boss.flash = 0.1;
        this.game.audio.play('cut');
      }
    }
    void bossHits;
    this.knots = this.knots.filter((k) => {
      if (k.hp > 0) return true;
      this.game.audio.play('cut');
      this.motes.push({ x: k.x, y: k.y, life: 8 });
      this.floats.push({ x: k.x, y: k.y - 30, text: 'cut', color: '#fff4d6', life: 0.6 });
      return false;
    });
  }

  private updateKnots(dt: number): void {
    for (const k of this.knots) {
      k.flash = Math.max(0, k.flash - dt);
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      const dx = CX - k.x;
      const dy = CY - k.y;
      const d = Math.hypot(dx, dy) || 1;
      k.vx = damp(k.vx, (dx / d) * 36, 1.5, dt);
      k.vy = damp(k.vy, (dy / d) * 36, 1.5, dt);
    }
  }

  private updateMotes(dt: number): void {
    for (const m of this.motes) {
      m.life -= dt;
      for (const p of this.players) {
        if (dist(p.x, p.y, m.x, m.y) < 30 && this.hp < this.maxHp) {
          const heal = Math.min(12, this.maxHp - this.hp);
          this.hp += heal;
          m.life = 0;
          this.floats.push({ x: p.x, y: p.y - 40, text: `+${heal}`, color: '#8be08a', life: 0.7 });
          this.game.audio.play('heal');
          break;
        }
      }
    }
    this.motes = this.motes.filter((m) => m.life > 0);
  }

  private updateTeach(dt: number): void {
    this.teachTime += dt;
    if (this.knots.length === 0 || this.teachTime > 24) {
      this.taught = true;
      this.mode = 'boss';
      this.banner = 'THE SPINDLE WAKES';
      this.bannerT = 2.4;
      this.coach = 'The Spindle will not sit still. It gets bolder as its health bar falls — keep one body each side and mirror each other. Every pattern opens somewhere.';
      this.boss.timer = 1.3;
      this.game.audio.play('phase');
    }
  }

  private updateBoss(dt: number): void {
    const b = this.boss;
    b.flash = Math.max(0, b.flash - dt);
    const h = this.heat();
    b.angle += dt * (0.32 + h * 0.5);
    const pct = b.hp / b.maxHp;
    const phase = this.actIndex(h);
    if (phase !== b.phase) {
      b.phase = phase;
      const act = ACTS[phase];
      this.banner = act.name;
      this.bannerT = 1.9;
      this.coach = act.coach;
      this.game.audio.play('phase');
      this.bullets = this.bullets.filter((bl) => bl.life < 1.2);
      this.boss.pattern = 'rest';
      this.boss.timer = 0.85;
    }
    // Every 8% of health lost, the Spindle sheds a green mote. Walk into it to heal — there is no button.
    if (b.hp > 0 && pct <= this.nextDrop) {
      const a = Math.random() * TAU;
      const r = 50 + Math.random() * 100;
      const mote = { x: b.x + Math.cos(a) * r, y: b.y + Math.sin(a) * r, life: 10 };
      this.clampArena(mote);
      this.motes.push(mote);
      this.nextDrop = pct - 0.08;
    }
    b.timer -= dt;
    if (b.pattern === 'rest' && b.timer <= 0) this.beginPattern();
    else if (b.pattern === 'spiral') this.tickSpiral(dt);
    else if (b.pattern === 'dive' || b.pattern === 'shift') this.tickDive(dt);
    else if (b.pattern !== 'rest' && b.timer <= 0) b.pattern = 'rest';
    this.driftBoss(dt);
    this.tickTrickle(dt);
    if (this.curtainPending > 0) {
      this.curtainPending -= dt;
      if (this.curtainPending <= 0) {
        this.curtainSide *= -1;
        this.fireCurtain();
      }
    }

    this.rings = this.rings.filter((r) => {
      r.delay -= dt;
      if (r.delay > 0) return true;
      this.fireRing(r);
      return false;
    });
    this.fans = this.fans.filter((f) => {
      f.delay -= dt;
      if (f.delay > 0) return true;
      this.fireFan(f);
      return false;
    });
    if (b.pattern !== 'dive' && b.pattern !== 'shift') {
      const leash = dist(b.x, b.y, CX, CY);
      if (leash > 210) {
        b.x = damp(b.x, CX, 1.2, dt);
        b.y = damp(b.y, CY, 1.2, dt);
      }
    }
    this.quiet += dt;
    if (this.quiet > 5.5 && this.bannerT <= 0) this.coach = 'Keep one body each side of the Spindle and mirror each other. Every pattern opens — wait for the window, then cut.';
  }

  /** More bodies, less mercy. One or two bodies (solo) get the readable windows. */
  private extra(): number {
    return Math.max(0, this.players.length - 2);
  }

  /** Quiet beat after a pattern, so there is a real window to reposition. Shrinks as the boss's health drops. */
  private restBeat(): number {
    const base = 0.85 - this.heat() * 0.43;
    return base / (1 + this.extra() * 0.3);
  }

  private toRest(add = 0): void {
    this.boss.pattern = 'rest';
    this.boss.timer = this.restBeat() + add;
  }

  /** Patterns unlock one act at a time; the nastiest get weighted up in the last act. */
  private patternPool(phase: number): string[] {
    const pool = ['ring', 'fan', 'shift', 'spiral'];
    if (phase >= 1) pool.push('cross');
    if (phase >= 2) pool.push('bloom');
    if (phase >= 3) pool.push('dive');
    if (phase >= 4) pool.push('curtain');
    if (phase >= 5) pool.push('curtain', 'cross', 'dive', 'fan');
    return pool;
  }

  private beginPattern(): void {
    const b = this.boss;
    const tune = this.bossTune();
    const h = tune.heat;
    const extra = this.extra();
    const pool = tune.pool;
    let pick = pool[Math.floor(Math.random() * pool.length)];
    for (let tries = 0; pick === this.lastPattern && tries < 4 && pool.length > 1; tries++) {
      pick = pool[Math.floor(Math.random() * pool.length)];
    }
    this.lastPattern = pick;
    b.pattern = pick;
    if (pick === 'ring') {
      // Windows open toward both bodies when the ring fires: step into them.
      this.rings.push({ delay: 0.62, count: tune.ringCount, speed: tune.ringSpeed, margin: tune.ringMargin, dmg: 8 });
      if (tune.secondRing) {
        this.rings.push({ delay: 1.08, count: Math.round(8 + (h - 0.5) * 8) + extra * 3, speed: 145 + h * 20, margin: 0.56 - h * 0.14, dmg: 7 });
      }
      this.toRest();
    } else if (pick === 'spiral') {
      // Opposite arms: the same shape either side of the Spindle, so mirroring works.
      this.spiralOn = tune.spiralOn;
      this.spiralAngle = Math.random() * TAU;
      this.spiralArm = tune.spiralArm;
      this.spiralRate = tune.spiralRate;
      this.pendingRest = this.restBeat();
      b.timer = this.spiralOn;
    } else if (pick === 'fan') {
      // Small fans aimed where each body stands: one step sideways is the window.
      for (const p of this.players) {
        this.fans.push({ delay: 0.55 - h * 0.1, angle: angleTo(b.x, b.y, p.x, p.y), count: tune.fanCount, spread: 0.5 + extra * 0.12, speed: tune.fanSpeed, dmg: 7 });
      }
      this.toRest();
    } else if (pick === 'cross') {
      this.beams.push({ angle: b.angle, delay: 0.8 - h * 0.14, active: 0.55, width: tune.beamWidth, dmg: 13, spin: tune.beamSpin });
      if (tune.doubleCross) {
        // Late in the cut the cross grows a slower diagonal pair.
        this.beams.push({ angle: b.angle + Math.PI / 4, delay: 0.95, active: 0.45, width: 21, dmg: 11, spin: -0.32, arms: 2 });
      }
      this.toRest();
    } else if (pick === 'bloom') {
      // An even, quiet flower. No randomness: wide lanes between the petals.
      const petals = tune.petals;
      const spin = Math.random() * TAU;
      const sp = tune.petalSpeed;
      for (let i = 0; i < petals; i++) {
        const a = spin + (i / petals) * TAU;
        this.bullets.push({
          x: b.x + Math.cos(a) * 30,
          y: b.y + Math.sin(a) * 30,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          r: 8,
          dmg: 6,
          life: 6.5,
          color: '#ff9ad0',
        });
      }
      this.toRest();
    } else if (pick === 'curtain') {
      this.curtainSide *= -1;
      this.fireCurtain();
      this.curtainPending = tune.doubleCurtain ? 0.95 : 0;
      this.toRest(this.curtainPending > 0 ? 1.0 : 0.85);
    } else if (pick === 'dive') {
      const p = this.nearestPlayer();
      b.lockX = clamp(p.x + rand(-20, 20), CX - 180, CX + 180);
      b.lockY = clamp(p.y + rand(-16, 16), CY - 140, CY + 140);
      b.diveT = 0.58;
      b.timer = 1.1;
      b.pattern = 'dive';
      this.pendingRest = this.restBeat();
    } else if (pick === 'shift') {
      const a = Math.random() * TAU;
      const r = 90 + Math.random() * 110;
      b.lockX = clamp(CX + Math.cos(a) * r, CX - 200, CX + 200);
      b.lockY = clamp(CY + Math.sin(a) * r * 0.72, CY - 160, CY + 160);
      b.diveT = 0.52;
      b.timer = 1.05;
      b.pattern = 'shift';
      this.pendingRest = this.restBeat();
    }
  }

  private driftBoss(dt: number): void {
    const b = this.boss;
    if (b.pattern === 'dive' || b.pattern === 'shift') return;
    const h = this.heat();
    b.wanderT -= dt;
    if (b.wanderT <= 0) {
      const a = Math.random() * TAU;
      const r = 55 + Math.random() * (105 + h * 45) + h * 14;
      b.wanderX = CX + Math.cos(a) * r;
      b.wanderY = CY + Math.sin(a) * r * 0.7;
      b.wanderT = (1.1 + Math.random() * 1.3) * (1 - h * 0.3);
    }
    const dx = b.wanderX - b.x;
    const dy = b.wanderY - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const spd = 70 + h * 85;
    if (d > 8) {
      b.x += (dx / d) * spd * dt;
      b.y += (dy / d) * spd * dt;
    }
    this.clampArena(b);
  }

  /** Slow aimed pairs at where each body is standing. Move and they miss; paused while a pattern runs. */
  private tickTrickle(dt: number): void {
    if (this.mode !== 'boss' || this.boss.pattern !== 'rest') return;
    this.trickle -= dt;
    if (this.trickle > 0 || this.players.length === 0) return;
    const tune = this.bossTune();
    this.trickle = tune.trickle;
    if (this.bullets.length > 200) return;
    const sp = tune.trickleSpeed;
    for (const p of this.players) {
      const a = angleTo(this.boss.x, this.boss.y, p.x, p.y);
      this.bullets.push({
        x: this.boss.x + Math.cos(a) * 36,
        y: this.boss.y + Math.sin(a) * 36,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: 7,
        dmg: 5,
        life: 5,
        color: '#ff8ec8',
      });
    }
  }

  /** A crescent wall from one side, with a window cut at every body's height. */
  private fireCurtain(): void {
    const h = this.heat();
    const gapHalf = this.extra() > 0 ? 46 : 68 - h * 10;
    const gaps = this.players.map((p) => p.y);
    const step = 46;
    for (let y = 110; y <= 790; y += step) {
      if (gaps.some((g) => Math.abs(y - g) < gapHalf)) continue;
      const dy = y - CY;
      const half = Math.sqrt(Math.max(0, ARENA_R * ARENA_R - dy * dy));
      this.bullets.push({
        x: this.curtainSide < 0 ? CX - half + 6 : CX + half - 6,
        y,
        vx: this.curtainSide * (200 + h * 40),
        vy: 0,
        r: 10,
        dmg: 8,
        life: 6.5,
        color: '#ff7eb6',
      });
    }
    this.game.audio.play('phase');
  }

  private tickSpiral(dt: number): void {
    this.spiralOn -= dt;
    this.spiralAngle += dt * 2.0;
    if (Math.random() < dt / this.spiralRate) {
      for (let arm = 0; arm < this.spiralArm; arm++) {
        const a = this.spiralAngle + (arm * TAU) / this.spiralArm;
        const sp = this.bossTune().spiralSpeed;
        this.bullets.push({
          x: this.boss.x + Math.cos(a) * 40,
          y: this.boss.y + Math.sin(a) * 40,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          r: 9,
          dmg: 6,
          life: 5,
          color: '#e28bff',
        });
      }
    }
    if (this.spiralOn <= 0) {
      this.boss.pattern = 'rest';
      this.boss.timer = this.pendingRest;
    }
  }

  private tickDive(dt: number): void {
    const b = this.boss;
    b.diveT -= dt;
    if (b.diveT > 0) return;
    const dx = b.lockX - b.x;
    const dy = b.lockY - b.y;
    const d = Math.hypot(dx, dy) || 1;
    b.x += (dx / d) * 480 * dt;
    b.y += (dy / d) * 480 * dt;
    for (const p of this.players) {
      if (dist(p.x, p.y, b.x, b.y) < 48) this.hurtPlayer(p, 10);
    }
    if (dist(b.x, b.y, b.lockX, b.lockY) < 16 || b.timer <= 0) {
      if (b.pattern === 'shift') {
        // Slow even petals with lanes between them.
        const h = this.heat();
        const n = Math.round(7 + h * 3) + this.extra() * 2;
        const sp = 170 + h * 20;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          this.bullets.push({ x: b.x + Math.cos(a) * 30, y: b.y + Math.sin(a) * 30, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 8, dmg: 6, life: 3.6, color: '#ffb0d0' });
        }
      }
      b.pattern = 'rest';
      b.timer = this.pendingRest;
    }
  }

  private fireRing(r: RingTell): void {
    // Windows point at where each body stands when the ring leaves the Spindle.
    const gaps = this.players.map((p) => angleTo(this.boss.x, this.boss.y, p.x, p.y));
    for (let i = 0; i < r.count; i++) {
      const a = (i / r.count) * TAU;
      if (gaps.some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < r.margin)) continue;
      this.bullets.push({
        x: this.boss.x + Math.cos(a) * 36,
        y: this.boss.y + Math.sin(a) * 36,
        vx: Math.cos(a) * r.speed,
        vy: Math.sin(a) * r.speed,
        r: 10,
        dmg: r.dmg,
        life: 5.5,
        color: '#ff8fbf',
      });
    }
    this.game.audio.play('phase');
  }

  private fireFan(f: FanTell): void {
    for (let i = 0; i < f.count; i++) {
      const a = f.angle + (i - (f.count - 1) / 2) * (f.spread / f.count);
      this.bullets.push({
        x: this.boss.x + Math.cos(a) * 34,
        y: this.boss.y + Math.sin(a) * 34,
        vx: Math.cos(a) * f.speed,
        vy: Math.sin(a) * f.speed,
        r: 9,
        dmg: f.dmg,
        life: 4.5,
        color: '#ffb0d0',
      });
    }
  }

  private updateBullets(dt: number): void {
    const next: Bullet[] = [];
    for (const b of this.bullets) {
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.life <= 0 || dist(b.x, b.y, CX, CY) > ARENA_R + 50) continue;
      let hit = false;
      for (const p of this.players) {
        if (dist(p.x, p.y, b.x, b.y) < b.r + 14) {
          hit = true;
          this.hurtPlayer(p, b.dmg);
        }
      }
      if (!hit) next.push(b);
    }
    this.bullets = next;
  }

  private updateBeams(dt: number): void {
    this.beams = this.beams.filter((beam) => {
      beam.angle += beam.spin * dt;
      if (beam.delay > 0) {
        beam.delay -= dt;
        return true;
      }
      beam.active -= dt;
      if (beam.active <= 0) return false;
      for (const p of this.players) {
        const rel = Math.atan2(p.y - this.boss.y, p.x - this.boss.x);
        const arms = beam.arms ?? 4;
        for (let k = 0; k < arms; k++) {
          const a = beam.angle + (k * TAU) / arms;
          const diff = Math.atan2(Math.sin(rel - a), Math.cos(rel - a));
          const along = dist(p.x, p.y, this.boss.x, this.boss.y);
          if (Math.abs(diff) < 0.09 && along < 430 && along > 36) this.hurtPlayer(p, beam.dmg * dt * 3.2);
        }
      }
      return true;
    });
  }

  private hurtPlayer(p: Fighter, amount: number): void {
    if (p.iframes > 0 || this.hp <= 0 || this.mode === 'won' || this.mode === 'lost') return;
    const dmg = Math.max(1, Math.round(amount));
    this.hp = Math.max(0, this.hp - dmg);
    p.iframes = HURT_INV;
    this.hits += 1;
    this.shake = Math.min(10, this.shake + 5);
    this.floats.push({ x: p.x, y: p.y - 46, text: `-${dmg}`, color: '#ffb0a6', life: 0.6 });
    this.game.audio.play('hurt');
    if (renderTune.rumble) {
      const pad = p.slot === 0 ? this.game.controls.lumiPad : this.game.controls.slots[p.slot]?.padIndex ?? null;
      rumblePad(pad, 90, 0.45, 0.6);
    }
  }

  private win(): void {
    this.mode = 'won';
    this.boss.hp = 0;
    this.banner = 'THE CORD HELD';
    this.bannerT = 99;
    this.coach = 'You cut it from the inside.';
    this.game.audio.play('win');
    this.saveBest();
  }

  private lose(): void {
    this.mode = 'lost';
    this.hp = 0;
    this.banner = 'THE CORD SNAPPED';
    this.bannerT = 99;
    this.coach = 'The heart broke before the Spindle did. The cut is still yours to finish.';
    this.game.audio.play('snap');
  }

  private saveBest(): void {
    try {
      const prev = Number(localStorage.getItem('heartwire_best') || 0);
      if (!prev || this.t < prev) localStorage.setItem('heartwire_best', String(Math.round(this.t)));
    } catch {
      /* ignore */
    }
  }

  private nearestPlayer(): Fighter {
    let best = this.players[0];
    let bd = Infinity;
    for (const p of this.players) {
      const d = dist(p.x, p.y, this.boss.x, this.boss.y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  private farthestPlayer(): Fighter {
    let best = this.players[0];
    let bd = -1;
    for (const p of this.players) {
      const d = dist(p.x, p.y, this.boss.x, this.boss.y);
      if (d > bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  render(ctx: CanvasRenderingContext2D): void {
    const t = this.t;
    this.drawArena(ctx, t);
    this.drawTelegraphs(ctx, t);
    this.drawCords(ctx, t, false);
    if (this.mode !== 'teach') this.drawBoss(ctx, t);
    for (const k of this.knots) this.drawKnot(ctx, k, t);
    for (const m of this.motes) this.drawMote(ctx, m, t);
    if (this.echo.on && this.players.length < 2) this.drawEcho(ctx, t);
    for (const p of this.players) this.drawFighter(ctx, p, t);
    this.drawCords(ctx, t, true);
    this.drawBullets(ctx);
    this.drawFloats(ctx);
    if (this.hp / this.maxHp < 0.34 && this.mode === 'boss') {
      const pulse = 0.16 + 0.1 * Math.sin(t * 7);
      const g = ctx.createRadialGradient(CX, CY, 180, CX, CY, 620);
      g.addColorStop(0, 'rgba(255,70,90,0)');
      g.addColorStop(1, `rgba(255,60,80,${pulse})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1600, 900);
    }
    if (this.bannerT > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(this.bannerT, 0, 1);
      ctx.font = '700 42px Fredoka, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff4d6';
      ctx.strokeStyle = 'rgba(6,10,24,0.8)';
      ctx.lineWidth = 8;
      ctx.strokeText(this.banner, 800, 148);
      ctx.fillText(this.banner, 800, 148);
      ctx.restore();
    }
  }

  private drawArena(ctx: CanvasRenderingContext2D, t: number): void {
    const g = ctx.createRadialGradient(CX, CY, 80, CX, CY, 700);
    g.addColorStop(0, '#1a1030');
    g.addColorStop(0.55, '#120a22');
    g.addColorStop(1, '#07060f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1600, 900);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 210, 140, 0.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(CX, CY, ARENA_R, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(127, 233, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(CX, CY, ARENA_R - 28, 0, TAU);
    ctx.stroke();
    ctx.restore();
    if (renderTune.density > 0.4) {
      for (let i = 0; i < 18; i++) {
        const a = t * 0.15 + i;
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.beginPath();
        ctx.arc(CX + Math.cos(a) * (120 + (i % 5) * 40), CY + Math.sin(a * 1.3) * (80 + (i % 4) * 30), 1.4, 0, TAU);
        ctx.fill();
      }
    }
  }

  private drawTelegraphs(ctx: CanvasRenderingContext2D, t: number): void {
    for (const r of this.rings) {
      const prog = clamp(1 - r.delay / 0.62, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 180, 90, ${0.35 + prog * 0.45})`;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -t * 40;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.boss.x, this.boss.y, 70 + prog * 40, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    for (const f of this.fans) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 90, 110, 0.75)';
      ctx.lineWidth = 3;
      for (let i = 0; i < f.count; i++) {
        const a = f.angle + (i - (f.count - 1) / 2) * (f.spread / f.count);
        ctx.beginPath();
        ctx.moveTo(this.boss.x, this.boss.y);
        ctx.lineTo(this.boss.x + Math.cos(a) * 280, this.boss.y + Math.sin(a) * 280);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const beam of this.beams) {
      if (beam.delay <= 0) continue;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 70, 90, 0.45)';
      ctx.lineWidth = beam.width;
      const arms = beam.arms ?? 4;
      for (let k = 0; k < arms; k++) {
        const a = beam.angle + (k * TAU) / arms;
        ctx.beginPath();
        ctx.moveTo(this.boss.x, this.boss.y);
        ctx.lineTo(this.boss.x + Math.cos(a) * 460, this.boss.y + Math.sin(a) * 460);
        ctx.stroke();
      }
      ctx.restore();
    }
    if ((this.boss.pattern === 'dive' || this.boss.pattern === 'shift') && this.boss.diveT > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 80, 90, 0.8)';
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(this.boss.x, this.boss.y);
      ctx.lineTo(this.boss.lockX, this.boss.lockY);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCords(ctx: CanvasRenderingContext2D, t: number, gemsOnly: boolean): void {
    const mult = this.multiplier;
    const hot = clamp((mult - 1) / 2.4, 0, 1);
    const color = hot < 0.45 ? mixHex('#7fe9ff', '#ffe08a', hot / 0.45) : mixHex('#ffe08a', '#ff6d7a', (hot - 0.45) / 0.55);
    const width = lerp(14, 5, 1 - this.hp / this.maxHp);
    for (const [a, b] of this.cords()) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (!gemsOnly) {
        ctx.save();
        ctx.strokeStyle = rgba(color, 0.35);
        ctx.lineWidth = width + 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      } else {
        const pulse = 1 + Math.sin(t * (4 + hot * 6)) * 0.08;
        ctx.save();
        ctx.fillStyle = '#fff8e8';
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(mx, my - 16 * pulse);
        ctx.lineTo(mx + 11 * pulse, my);
        ctx.lineTo(mx, my + 16 * pulse);
        ctx.lineTo(mx - 11 * pulse, my);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawBoss(ctx: CanvasRenderingContext2D, t: number): void {
    const b = this.boss;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    ctx.strokeStyle = b.flash > 0 ? '#fff' : 'rgba(255, 180, 210, 0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, TAU);
    ctx.stroke();
    ctx.rotate(-b.angle * 1.7);
    ctx.strokeStyle = 'rgba(192, 164, 255, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 40, 0, TAU);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#1a0c18';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 26, 0, TAU);
    ctx.fill();
    const look = this.players[0] ? angleTo(b.x, b.y, this.players[0].x, this.players[0].y) : 0;
    ctx.fillStyle = '#ffd0e0';
    ctx.beginPath();
    ctx.arc(b.x + Math.cos(look) * 6, b.y + Math.sin(look) * 6, 7, 0, TAU);
    ctx.fill();
    const pct = clamp(b.hp / b.maxHp, 0, 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 74, -Math.PI / 2, -Math.PI / 2 + TAU);
    ctx.stroke();
    ctx.strokeStyle = pct < 0.38 ? '#ff6d7a' : '#ffe08a';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 74, -Math.PI / 2, -Math.PI / 2 + TAU * pct);
    ctx.stroke();
    void t;
  }

  private drawKnot(ctx: CanvasRenderingContext2D, k: Knot, t: number): void {
    ctx.save();
    ctx.translate(k.x, k.y);
    ctx.rotate(t + k.x);
    ctx.fillStyle = k.flash > 0 ? '#fff' : '#c9a6ff';
    ctx.beginPath();
    ctx.moveTo(0, -k.r);
    ctx.lineTo(k.r * 0.7, 0);
    ctx.lineTo(0, k.r);
    ctx.lineTo(-k.r * 0.7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawMote(ctx: CanvasRenderingContext2D, m: Mote, t: number): void {
    const y = m.y + Math.sin(t * 4) * 3;
    ctx.save();
    if (m.life < 1.6) ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 12));
    ctx.fillStyle = 'rgba(139, 224, 138, 0.22)';
    ctx.beginPath();
    ctx.arc(m.x, y, 15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#8be08a';
    ctx.beginPath();
    ctx.arc(m.x, y, 8, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  private drawEcho(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#d7c4ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = -t * 20;
    ctx.beginPath();
    ctx.arc(this.echo.x, this.echo.y, 16, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#d7c4ff';
    ctx.font = '700 13px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ECHO', this.echo.x, this.echo.y - 26);
    ctx.restore();
  }

  private drawFighter(ctx: CanvasRenderingContext2D, p: Fighter, t: number): void {
    ctx.save();
    if (p.iframes > 0 && p.dashT <= 0) ctx.globalAlpha = Math.floor(p.iframes * 18) % 2 === 0 ? 0.45 : 1;
    if (p.dashT > 0) {
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x - p.dashX * 18, p.y - p.dashY * 18, 12, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 16, 16, 6, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y + (p.brace ? 4 : 0), p.brace ? 13 : 15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#1a1020';
    ctx.beginPath();
    ctx.arc(p.x - 4, p.y - 1, 1.7, 0, TAU);
    ctx.arc(p.x + 4, p.y - 1, 1.7, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff4d6';
    ctx.font = '700 13px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.name, p.x, p.y - 28);
    ctx.restore();
    void t;
  }

  private drawBullets(ctx: CanvasRenderingContext2D): void {
    for (const b of this.bullets) {
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.arc(b.x - 2, b.y - 2, b.r * 0.35, 0, TAU);
      ctx.fill();
    }
    for (const beam of this.beams) {
      if (beam.delay > 0 || beam.active <= 0) continue;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 80, 110, 0.85)';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      const arms = beam.arms ?? 4;
      for (let k = 0; k < arms; k++) {
        const a = beam.angle + (k * TAU) / arms;
        ctx.beginPath();
        ctx.moveTo(this.boss.x, this.boss.y);
        ctx.lineTo(this.boss.x + Math.cos(a) * 460, this.boss.y + Math.sin(a) * 460);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawFloats(ctx: CanvasRenderingContext2D): void {
    ctx.font = '700 16px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    for (const f of this.floats) {
      ctx.globalAlpha = clamp(f.life * 2, 0, 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }
}



// Couch controls: keyboard schemes + any standard gamepad (Xbox labels).
// Player 1 is always Lumi (keyboard + mouse, and the first controller).
// Extra controllers press Menu to join as their own tidekeeper, up to 4.

import type { Input } from './input';
import {
  ACTION_ORDER,
  PARTY_LOOK,
  type ActionId,
  type GamePrefs,
  defaultBuddyKeys,
  defaultKeys,
  defaultPad,
} from './settings';

export interface ControlFrame {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  aimActive: boolean;
  attackHeld: boolean;
  attackPressed: boolean;
  powerPressed: boolean;
  dashPressed: boolean;
  interactPressed: boolean;
  interactHeld: boolean;
  snackPressed: boolean;
  pausePressed: boolean;
  confirmPressed: boolean;
  cancelPressed: boolean;
  menuX: number;
  menuY: number;
  utilityPressed: boolean;
}

export interface PartySlot {
  slot: number;
  joined: boolean;
  name: string;
  title: string;
  species: 'otter' | 'crab' | 'puffer' | 'jelly' | 'bunny';
  color: string;
  padIndex: number | null;
  scheme: 'lumi' | 'buddy' | 'pad' | 'virtual';
}

export interface PadInfo {
  index: number;
  id: string;
  mapping: string;
}

export interface PadLive {
  index: number;
  id: string;
  mapping: string;
  axes: number[];
  buttons: number;
  held: number[];
  role: string;
  left: string;
  right: string;
}

export interface ControlEvent {
  type: 'join' | 'leave' | 'pad-lumi';
  slot: number;
  name: string;
  text: string;
}

const DEAD = 0.22;
const EMPTY = (): ControlFrame => ({
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  aimActive: false,
  attackHeld: false,
  attackPressed: false,
  powerPressed: false,
  dashPressed: false,
  interactPressed: false,
  interactHeld: false,
  snackPressed: false,
  pausePressed: false,
  confirmPressed: false,
  cancelPressed: false,
  menuX: 0,
  menuY: 0,
  utilityPressed: false,
});

interface PadLatch {
  buttons: boolean[];
  menuHold: number;
  leaveHold: number;
  navX: number;
  navY: number;
}

export class Controls {
  frames: ControlFrame[] = [EMPTY(), EMPTY(), EMPTY(), EMPTY()];
  slots: PartySlot[] = PARTY_LOOK.map((look, slot) => ({
    slot,
    joined: slot === 0,
    name: look.name,
    title: look.title,
    species: look.species,
    color: look.color,
    padIndex: null,
    scheme: slot === 0 ? 'lumi' : 'pad',
  }));
  lumiPad: number | null = null;
  pads: PadInfo[] = [];
  lastDevice: 'keys' | 'pad' = 'keys';
  capture: { device: 'key' | 'pad'; action: ActionId; who: 'lumi' | 'buddy' } | null = null;
  captureLabel = '';

  private events: ControlEvent[] = [];
  private latches = new Map<number, PadLatch>();
  private menuCooldown = 0;
  private virtual: ControlFrame | null = null;
  private swallowed = false;

  constructor(private prefs: GamePrefs) {
    this.syncBuddySlot();
  }

  setPrefs(prefs: GamePrefs): void {
    this.prefs = prefs;
    this.syncBuddySlot();
  }

  frame(slot: number): ControlFrame {
    return this.frames[slot] ?? EMPTY();
  }

  joined(): PartySlot[] {
    return this.slots.filter((s) => s.joined);
  }

  takeEvents(): ControlEvent[] {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  matches(action: ActionId, code: string): boolean {
    return this.prefs.keys[action]?.includes(code) ?? false;
  }

  beginCapture(device: 'key' | 'pad', action: ActionId, who: 'lumi' | 'buddy' = 'lumi'): void {
    this.capture = { device, action, who };
    this.captureLabel = device === 'key' ? 'Press a key…' : 'Press a button…';
  }

  cancelCapture(): void {
    this.capture = null;
    this.captureLabel = '';
  }

  /** Test / debug: drop a tidekeeper in without a physical pad. */
  debugJoin(slot: number): void {
    if (slot < 1 || slot > 3) return;
    this.joinSlot(slot, -1, 'virtual', `${PARTY_LOOK[slot].name} slipped in beside you.`);
  }

  /** Test hook: override slot 1+ movement for one poll. */
  debugNudge(slot: number, moveX: number, moveY: number): void {
    this.virtual = EMPTY();
    this.virtual.moveX = moveX;
    this.virtual.moveY = moveY;
    const s = this.slots[slot];
    if (s) s.scheme = 'virtual';
    void slot;
    this.virtualSlot = slot;
  }

  private virtualSlot = 1;

  consumeCaptureKey(code: string): boolean {
    if (!this.capture || this.capture.device !== 'key') return false;
    if (code === 'Escape') {
      this.cancelCapture();
      return true;
    }
    const bag = this.capture.who === 'buddy' ? this.prefs.buddyKeys : this.prefs.keys;
    bag[this.capture.action] = [code];
    this.cancelCapture();
    return true;
  }

  setKeyboardBuddy(on: boolean): void {
    this.prefs.keyboardBuddy = on;
    this.syncBuddySlot();
  }

  leave(slot: number): void {
    if (slot <= 0 || slot > 3) return;
    const s = this.slots[slot];
    if (!s.joined) return;
    if (this.lumiPad === s.padIndex) this.lumiPad = null;
    s.joined = false;
    s.padIndex = null;
    s.scheme = 'pad';
    this.events.push({ type: 'leave', slot, name: s.name, text: `${s.name} let go of the cord.` });
  }

  /** Give a connected pad to Lumi (solo controller) instead of its own body. */
  assignPadToLumi(index: number): void {
    // Leave any own body first: leave() clears lumiPad when it matches the pad.
    for (const s of this.slots) {
      if (s.slot > 0 && s.padIndex === index) this.leave(s.slot);
    }
    this.lumiPad = index;
    this.events.push({ type: 'pad-lumi', slot: 0, name: 'Lux', text: 'That controller is on Lux: left stick moves Lux, right stick moves Nyx.' });
  }

  /** Turn a pad into its own tidekeeper. */
  splitPad(index: number): void {
    if (this.lumiPad === index) this.lumiPad = null;
    const existing = this.slots.find((s) => s.padIndex === index && s.joined);
    if (existing) return;
    const free = this.slots.find((s) => s.slot > 0 && !s.joined);
    if (!free) return;
    this.joinSlot(free.slot, index, 'pad', `${free.name} grabbed a controller. ${free.name} has this pad alone — the right stick no longer steers Nyx.`);
  }

  resetBindings(): void {
    this.prefs.keys = defaultKeys();
    this.prefs.buddyKeys = defaultBuddyKeys();
    this.prefs.pad = defaultPad();
    this.cancelCapture();
  }

  poll(input: Input, dt: number): void {
    this.menuCooldown = Math.max(0, this.menuCooldown - dt);
    const gamepads = readGamepads();
    this.pads = gamepads.map((g) => ({ index: g.index, id: g.id || `Controller ${g.index + 1}`, mapping: g.mapping || 'standard' }));
    this.dropMissingPads();

    if (this.capture?.device === 'pad') {
      for (const gp of gamepads) {
        const btn = firstNewButton(gp, this.latch(gp.index));
        if (btn >= 0) {
          this.prefs.pad[this.capture.action] = [btn];
          this.cancelCapture();
          this.swallowed = true;
          break;
        }
      }
    }

    const buddy = this.prefs.keyboardBuddy;
    this.frames[0] = this.readLumi(input, gamepads, buddy);
    for (let i = 1; i < 4; i++) this.frames[i] = this.readExtra(i, input, gamepads);

    if (this.virtual) {
      const f = this.frames[this.virtualSlot];
      if (f) {
        f.moveX = this.virtual.moveX;
        f.moveY = this.virtual.moveY;
      }
      this.virtual = null;
    }

    this.watchJoins(gamepads);
    this.watchLeaves(gamepads, dt);
    this.applySoloRightStick(gamepads);
    if (this.frames[0].moveX || this.frames[0].moveY || this.frames[0].attackHeld) {
      if (!this.padActive(gamepads, this.lumiPad)) this.lastDevice = 'keys';
    }
  }

  /** Menu navigation from any connected pad, or Lumi's pad. */
  menuFrame(): ControlFrame {
    if (this.swallowed) {
      this.swallowed = false;
      return EMPTY();
    }
    const merged = EMPTY();
    for (const f of this.frames) {
      if (f.confirmPressed) merged.confirmPressed = true;
      if (f.cancelPressed) merged.cancelPressed = true;
      if (f.pausePressed) merged.pausePressed = true;
      if (f.menuX) merged.menuX = f.menuX;
      if (f.menuY) merged.menuY = f.menuY;
    }
    return merged;
  }

  pauseEdge(): boolean {
    return this.frames.some((f) => f.pausePressed);
  }

  private syncBuddySlot(): void {
    const buddy = this.slots[1];
    if (!buddy) return;
    if (this.prefs.keyboardBuddy && buddy.padIndex == null && !buddy.joined) {
      buddy.joined = true;
      buddy.scheme = 'buddy';
      buddy.padIndex = null;
      this.events.push({ type: 'join', slot: 1, name: buddy.name, text: `${buddy.name} is on the arrow keys. Num 1 braces, Num 0 dashes.` });
    } else if (!this.prefs.keyboardBuddy && buddy.scheme === 'buddy') {
      this.leave(1);
    } else if (this.prefs.keyboardBuddy && buddy.joined && buddy.scheme !== 'pad' && buddy.scheme !== 'virtual') {
      buddy.scheme = 'buddy';
    }
  }

  private joinSlot(slot: number, padIndex: number, scheme: PartySlot['scheme'], text: string): void {
    const s = this.slots[slot];
    if (!s || s.joined) return;
    s.joined = true;
    s.padIndex = padIndex;
    s.scheme = scheme;
    this.events.push({ type: 'join', slot, name: s.name, text });
  }

  private dropMissingPads(): void {
    const live = new Set(this.pads.map((p) => p.index));
    if (this.lumiPad != null && this.lumiPad >= 0 && !live.has(this.lumiPad)) this.lumiPad = null;
    for (const s of this.slots) {
      if (s.padIndex != null && s.padIndex >= 0 && !live.has(s.padIndex)) this.leave(s.slot);
    }
  }

  private watchJoins(gamepads: Gamepad[]): void {
    for (const gp of gamepads) {
      const latch = this.latch(gp.index);
      const start = edgeButton(gp, latch, 9);
      const claimed = this.lumiPad === gp.index || this.slots.some((s) => s.joined && s.padIndex === gp.index);
      if (!claimed && anyInput(gp)) {
        if (this.lumiPad == null) {
          this.lumiPad = gp.index;
          this.lastDevice = 'pad';
          this.events.push({ type: 'pad-lumi', slot: 0, name: 'Lux', text: 'That controller is on Lux: left stick moves Lux, right stick moves Nyx.' });
        }
      }
      if (start && this.lumiPad !== gp.index && !this.slots.some((s) => s.padIndex === gp.index)) {
        const free = this.slots.find((s) => s.slot > 0 && !s.joined);
        if (free) this.joinSlot(free.slot, gp.index, 'pad', `${free.name} joined the cord. Left stick moves, B dashes, X braces.`);
      }
    }
  }

  private watchLeaves(gamepads: Gamepad[], dt: number): void {
    for (const s of this.slots) {
      if (s.slot === 0 || !s.joined || s.padIndex == null || s.padIndex < 0) continue;
      const gp = gamepads.find((g) => g.index === s.padIndex);
      if (!gp) continue;
      const view = buttonDown(gp, 8);
      if (view) {
        const latch = this.latch(gp.index);
        latch.leaveHold += dt;
        if (latch.leaveHold > 1.05) {
          latch.leaveHold = 0;
          this.leave(s.slot);
        }
      } else {
        this.latch(gp.index).leaveHold = 0;
      }
    }
  }

  private readLumi(input: Input, gamepads: Gamepad[], buddyOn: boolean): ControlFrame {
    const f = this.readKeys(input, this.prefs.keys, true);
    if (!buddyOn) {
      if (input.isDown('ArrowLeft')) f.moveX -= 1;
      if (input.isDown('ArrowRight')) f.moveX += 1;
      if (input.isDown('ArrowUp')) f.moveY -= 1;
      if (input.isDown('ArrowDown')) f.moveY += 1;
    }
    if (input.mousePressed || input.mouse.down) {
      f.attackPressed = f.attackPressed || input.mousePressed;
      f.attackHeld = f.attackHeld || input.mouse.down;
      this.lastDevice = 'keys';
    }
    if (input.mouseRPressed) f.powerPressed = true;
    const pad = this.padByIndex(gamepads, this.lumiPad);
    if (pad) {
      this.mergePad(f, pad, true, this.soloDualStick());
      this.lastDevice = 'pad';
    }
    this.normalize(f);
    return f;
  }

  private readExtra(slot: number, input: Input, gamepads: Gamepad[]): ControlFrame {
    const s = this.slots[slot];
    const f = EMPTY();
    if (!s?.joined) return f;
    if (s.scheme === 'buddy') {
      const keys = this.readKeys(input, this.prefs.buddyKeys, false);
      Object.assign(f, keys);
    }
    const pad = this.padByIndex(gamepads, s.padIndex);
    if (pad) this.mergePad(f, pad, false);
    this.normalize(f);
    return f;
  }

  private readKeys(input: Input, map: GamePrefs['keys'], primary: boolean): ControlFrame {
    const f = EMPTY();
    const down = (a: ActionId) => (map[a] ?? []).some((c) => input.isDown(c));
    const edge = (a: ActionId) => (map[a] ?? []).some((c) => input.wasPressed(c));
    if (down('moveLeft')) f.moveX -= 1;
    if (down('moveRight')) f.moveX += 1;
    if (down('moveUp')) f.moveY -= 1;
    if (down('moveDown')) f.moveY += 1;
    f.attackHeld = down('attack');
    f.attackPressed = edge('attack');
    f.powerPressed = edge('power');
    f.dashPressed = edge('dash');
    f.interactHeld = down('interact');
    f.interactPressed = edge('interact');
    f.snackPressed = edge('snack');
    f.pausePressed = edge('pause');
    if (primary && (f.moveX || f.moveY || f.attackHeld)) this.lastDevice = 'keys';
    return f;
  }

  /** Live controller readout for Settings → Controllers, so a silent stick is visible. */
  livePads(): PadLive[] {
    return readGamepads().map((gp) => {
      const isLux = this.lumiPad === gp.index;
      const own = this.slots.find((s) => s.slot > 0 && s.joined && s.padIndex === gp.index);
      const duel = isLux && this.soloDualStick();
      let role = 'free — press a button to claim it';
      let left = '—';
      let right = '—';
      if (own) {
        role = `own body: ${own.name}`;
        left = own.name;
        right = 'idle (right stick does not steer Nyx)';
      } else if (isLux) {
        role = duel ? 'Lux + Nyx on one pad' : 'Lux only — right stick is not steering Nyx';
        left = 'Lux';
        right = duel ? 'Nyx' : 'not steering Nyx';
      }
      const axes = Array.from(gp.axes, (v) => Math.round(v * 100) / 100);
      const held: number[] = [];
      for (let i = 0; i < gp.buttons.length; i++) if (buttonDown(gp, i)) held.push(i);
      return { index: gp.index, id: gp.id, mapping: gp.mapping, axes, buttons: gp.buttons.length, held, role, left, right };
    });
  }

  /** Right stick steers Nyx while one pad holds Lux and no separate pad holds Nyx. */
  soloDualStick(): boolean {
    if (this.lumiPad == null) return false;
    const nyx = this.slots[1];
    const nyxOnPad = !!nyx && nyx.joined && nyx.padIndex != null && nyx.padIndex >= 0 && nyx.padIndex !== this.lumiPad;
    return !nyxOnPad;
  }

  private applySoloRightStick(gamepads: Gamepad[]): void {
    if (!this.soloDualStick()) return;
    const gp = this.padByIndex(gamepads, this.lumiPad);
    if (!gp) return;
    const rx = axis(gp, 2);
    const ry = axis(gp, 3);
    const nyx = this.slots[1];
    if (nyx && !nyx.joined && Math.hypot(rx, ry) > 0.45) {
      this.joinSlot(1, -1, 'buddy', 'Right stick moves Nyx. Left stick moves Lux.');
    }
    if (!nyx?.joined || (nyx.padIndex != null && nyx.padIndex >= 0)) return;
    const f = this.frames[1];
    if (Math.hypot(rx, ry) > DEAD) {
      f.moveX = rx;
      f.moveY = ry;
    }
    const latch = this.latch(gp.index);
    if (edgeButton(gp, latch, 5)) f.dashPressed = true;
    if (buttonDown(gp, 7)) f.attackHeld = true;
    if (edgeButton(gp, latch, 7)) f.attackPressed = true;
    this.frames[0].aimActive = false;
    this.frames[0].aimX = 0;
    this.frames[0].aimY = 0;
    this.normalize(f);
  }

  private mergePad(f: ControlFrame, gp: Gamepad, lumi: boolean, splitSticks = false): void {
    const lx = axis(gp, 0);
    const ly = axis(gp, 1);
    const rx = axis(gp, 2);
    const ry = axis(gp, 3);
    if (Math.abs(lx) > DEAD) f.moveX += lx;
    if (Math.abs(ly) > DEAD) f.moveY += ly;
    const skip = splitSticks ? new Set([5, 7]) : new Set<number>();
    const padMap = this.prefs.pad;
    const down = (a: ActionId) => (padMap[a] ?? []).some((b) => !skip.has(b) && buttonDown(gp, b));
    const edge = (a: ActionId) => (padMap[a] ?? []).some((b) => !skip.has(b) && edgeButton(gp, this.latch(gp.index), b));
    if (down('moveLeft')) f.moveX -= 1;
    if (down('moveRight')) f.moveX += 1;
    if (down('moveUp')) f.moveY -= 1;
    if (down('moveDown')) f.moveY += 1;
    if (down('attack')) f.attackHeld = true;
    if (edge('attack')) f.attackPressed = true;
    if (edge('power')) f.powerPressed = true;
    if (edge('dash')) f.dashPressed = true;
    if (down('interact')) f.interactHeld = true;
    if (edge('interact')) f.interactPressed = true;
    if (edge('snack')) f.snackPressed = true;
    if (edge('pause')) f.pausePressed = true;
    if (edge('map')) f.utilityPressed = true;
    if (!splitSticks && Math.hypot(rx, ry) > 0.38) {
      f.aimX = rx;
      f.aimY = ry;
      f.aimActive = true;
    }
    const latch = this.latch(gp.index);
    const nx = stickNav(lx) || (edgeButton(gp, latch, 14) ? -1 : 0) || (edgeButton(gp, latch, 15) ? 1 : 0);
    const ny = stickNav(ly) || (edgeButton(gp, latch, 12) ? -1 : 0) || (edgeButton(gp, latch, 13) ? 1 : 0);
    if (this.menuCooldown <= 0 && (nx || ny)) {
      f.menuX = nx;
      f.menuY = ny;
      this.menuCooldown = 0.18;
    }
    if (edgeButton(gp, latch, 0)) f.confirmPressed = true;
    if (edgeButton(gp, latch, 1)) f.cancelPressed = true;
    void lumi;
  }

  private normalize(f: ControlFrame): void {
    const m = Math.hypot(f.moveX, f.moveY);
    if (m > 1) {
      f.moveX /= m;
      f.moveY /= m;
    }
    const a = Math.hypot(f.aimX, f.aimY);
    if (a > 1) {
      f.aimX /= a;
      f.aimY /= a;
    }
  }

  private latch(index: number): PadLatch {
    let l = this.latches.get(index);
    if (!l) {
      l = { buttons: [], menuHold: 0, leaveHold: 0, navX: 0, navY: 0 };
      this.latches.set(index, l);
    }
    return l;
  }

  private padByIndex(gamepads: Gamepad[], index: number | null): Gamepad | null {
    if (index == null || index < 0) return null;
    return gamepads.find((g) => g.index === index) ?? null;
  }

  private padActive(gamepads: Gamepad[], index: number | null): boolean {
    const gp = this.padByIndex(gamepads, index);
    if (!gp) return false;
    return Math.hypot(axis(gp, 0), axis(gp, 1)) > DEAD || faceDown(gp);
  }
}

function readGamepads(): Gamepad[] {
  const nav = navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
  if (typeof nav.getGamepads !== 'function') return [];
  try {
    return Array.from(nav.getGamepads() ?? []).filter((g): g is Gamepad => !!g && g.connected);
  } catch {
    return [];
  }
}

function axis(gp: Gamepad, i: number): number {
  const v = gp.axes[i] ?? 0;
  return Math.abs(v) < DEAD ? 0 : v;
}

function buttonDown(gp: Gamepad, index: number): boolean {
  const b = gp.buttons[index];
  if (!b) return false;
  return b.pressed || b.value > 0.55;
}

function edgeButton(gp: Gamepad, latch: PadLatch, index: number): boolean {
  const down = buttonDown(gp, index);
  const prev = !!latch.buttons[index];
  latch.buttons[index] = down;
  return down && !prev;
}

function firstNewButton(gp: Gamepad, latch: PadLatch): number {
  for (let i = 0; i < gp.buttons.length; i++) {
    if (edgeButton(gp, latch, i)) return i;
  }
  return -1;
}

function faceDown(gp: Gamepad): boolean {
  return [0, 1, 2, 3, 4, 5, 9].some((i) => buttonDown(gp, i));
}

/** Any real input at all: either stick pushed, or any button held. */
function anyInput(gp: Gamepad): boolean {
  if (Math.hypot(axis(gp, 0), axis(gp, 1)) > 0.45) return true;
  if (Math.hypot(axis(gp, 2), axis(gp, 3)) > 0.45) return true;
  for (let i = 0; i < gp.buttons.length; i++) if (buttonDown(gp, i)) return true;
  return false;
}

function stickNav(v: number): number {
  if (v > 0.62) return 1;
  if (v < -0.62) return -1;
  return 0;
}

export function rumblePad(index: number | null, ms = 90, strong = 0.35, weak = 0.5): void {
  if (index == null || index < 0) return;
  try {
    const gp = readGamepads().find((g) => g.index === index);
    const actuator = (gp as Gamepad & { vibrationActuator?: { playEffect: (t: string, p: object) => Promise<void> } })?.vibrationActuator;
    actuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak });
  } catch {
    /* haptics are optional */
  }
}

export { ACTION_ORDER };

import type { Game } from '../game/game';
import type { FightHud } from '../game/fight';
import { ACTION_LABEL, ACTION_ORDER, labelKeys, labelPad, type ActionId } from '../game/settings';

export class UI {
  private panel: HTMLElement;
  private hud: HTMLElement;
  private title: HTMLElement;
  private result: HTMLElement;
  private toasts: HTMLElement;
  private open: 'settings' | 'help' | null = null;
  private tab: 'display' | 'audio' | 'controls' | 'players' = 'display';
  private focusIdx = 0;
  private liveClock = 0;
  private fromTitle = true;
  private resultShown = false;

  constructor(private game: Game) {
    this.panel = document.getElementById('panel')!;
    this.hud = document.getElementById('hud')!;
    this.title = document.getElementById('title-screen')!;
    this.result = document.getElementById('result')!;
    this.toasts = document.getElementById('toasts')!;
    document.getElementById('btn-start')!.addEventListener('click', () => this.game.startFight());
    document.getElementById('btn-how')!.addEventListener('click', () => this.openHelp());
    document.getElementById('btn-settings')!.addEventListener('click', () => this.openSettings(true));
    document.getElementById('btn-sound')!.addEventListener('click', () => this.game.toggleSound());
    this.panel.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
      if (!el) return;
      this.act(el.dataset.action || '', el);
    });
    document.getElementById('stage')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      if (btn) btn.blur();
    });
    this.updateSound();
  }

  isOpen(): boolean {
    return this.open !== null;
  }

  showTitle(): void {
    this.title.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.result.classList.add('hidden');
    this.close();
  }

  showFight(): void {
    this.resultShown = false;
    this.title.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.result.classList.add('hidden');
  }

  clearResult(): void {
    this.resultShown = false;
    this.result.classList.add('hidden');
  }

  openHelp(): void {
    this.fromTitle = this.game.scene === 'title';
    this.open = 'help';
    this.render();
  }

  openSettings(fromTitle: boolean): void {
    this.fromTitle = fromTitle || this.game.scene === 'title';
    this.open = 'settings';
    this.game.audio.play('click');
    this.render();
  }

  refreshSettings(): void {
    if (this.open === 'settings') this.render();
  }

  /** Redraw the live stick readout in Settings → Controllers without rebuilding the modal. */
  updatePadLive(dt: number): void {
    if (this.open !== 'settings' || this.tab !== 'players') return;
    this.liveClock -= dt;
    if (this.liveClock > 0) return;
    this.liveClock = 0.08;
    const el = document.getElementById('pad-live');
    if (!el) return;
    const live = this.game.controls.livePads();
    if (!live.length) {
      el.innerHTML = '<p class="note">No controller browser-visible right now. Plug it in and press any button — browsers only reveal a pad after an input.</p>';
      return;
    }
    el.innerHTML = live
      .map((p) => {
        const fmt = (v: number | undefined) => (v == null ? '—' : v.toFixed(2));
        const L = p.axes.slice(0, 2);
        const R = p.axes.slice(2, 4);
        const few = p.axes.length < 4 ? ' <span class="warn">This browser/controller exposes fewer than 4 axes, so there is no right stick to read.</span>' : '';
        return `<div class="pad-live-row">
          <div><b>Pad ${p.index + 1}</b> · <span class="${p.role.startsWith('free') ? 'warn' : 'ok'}">${p.role}</span> · mapping ${p.mapping || 'unknown'} · ${p.axes.length} axes, ${p.buttons} buttons</div>
          <div class="stick">Left stick <b>[${fmt(L[0])}, ${fmt(L[1])}]</b> → ${p.left} · Right stick <b>[${fmt(R[0])}, ${fmt(R[1])}]</b> → ${p.right}${few}</div>
          <div class="stick">Held buttons: ${p.held.length ? p.held.join(', ') : 'none'} · ${p.id || 'no name'}</div>
        </div>`;
      })
      .join('');
  }

  onKey(code: string): void {
    if (code === 'Escape') this.close();
  }

  pumpController(): void {
    const menu = this.game.controls.menuFrame();
    if (!this.open && this.game.scene === 'title' && (menu.confirmPressed || menu.pausePressed)) {
      this.game.startFight();
      return;
    }
    if (!this.open && this.game.fight && (this.game.fight.mode === 'won' || this.game.fight.mode === 'lost') && menu.confirmPressed) {
      this.game.retry();
      return;
    }
    if (!this.open) return;
    if (menu.cancelPressed) this.close();
    const buttons = [...this.panel.querySelectorAll('button')].filter((b) => !b.disabled);
    if (!buttons.length) return;
    if (menu.menuY || menu.menuX) {
      const dir = (menu.menuY || menu.menuX) > 0 ? 1 : -1;
      this.focusIdx = (this.focusIdx + dir + buttons.length) % buttons.length;
      buttons.forEach((b, i) => b.classList.toggle('pad-focus', i === this.focusIdx));
    }
    if (menu.confirmPressed) buttons[Math.min(this.focusIdx, buttons.length - 1)]?.click();
  }

  updateHud(h: FightHud): void {
    const fill = document.getElementById('heart-fill')!;
    const text = document.getElementById('heart-text')!;
    const mult = document.getElementById('mult')!;
    const boss = document.getElementById('boss-fill')!;
    const bossName = document.getElementById('boss-name')!;
    const coach = document.getElementById('coach')!;
    const phase = document.getElementById('phase')!;
    const party = document.getElementById('party')!;
    fill.style.width = `${(h.hp / h.maxHp) * 100}%`;
    fill.style.background = h.wounded ? '#ff6d7a' : '#7fe9ff';
    text.textContent = `${Math.ceil(h.hp)} / ${h.maxHp}`;
    mult.textContent = h.wounded ? `WOUNDED CORD ×${h.mult.toFixed(1)}` : `STEADY CORD ×${h.mult.toFixed(1)}`;
    mult.classList.toggle('hot', h.wounded);
    boss.style.width = `${(h.bossHp / h.bossMax) * 100}%`;
    bossName.textContent = h.mode === 'teach' ? 'KNOTS' : h.bossName;
    phase.textContent = h.phaseLabel;
    coach.textContent = h.coach;
    party.innerHTML = h.players.map((p) => `<span style="color:${p.color}">${p.name}${p.bracing ? ' · brace' : ''}</span>`).join('');
    document.getElementById('boss-wrap')!.classList.toggle('hidden', h.mode === 'teach');
    if ((h.mode === 'won' || h.mode === 'lost') && !this.resultShown) {
      this.resultShown = true;
      this.showResult(h);
    }
  }

  private showResult(h: FightHud): void {
    this.result.classList.remove('hidden');
    const best = Number(localStorage.getItem('heartwire_best') || 0);
    this.result.innerHTML = `
      <div class="result-card">
        <div class="kicker">${h.mode === 'won' ? 'THE CORD HELD' : 'THE CORD SNAPPED'}</div>
        <h2>${h.mode === 'won' ? 'You cut the Spindle from the inside.' : 'The heart broke first.'}</h2>
        <p>${h.mode === 'won' ? 'Shared blood, shared blade. The middle of the cord did the work.' : 'Nothing is kept but the lesson. Stand so the diamond crosses it, then dash the pink.'}</p>
        <div class="stats">
          <div><b>${formatTime(h.time)}</b><span>time</span></div>
          <div><b>×${h.peak.toFixed(1)}</b><span>hottest cut</span></div>
          <div><b>${Math.round(h.lowest * 100)}%</b><span>lowest heart</span></div>
          <div><b>${h.hits}</b><span>hits taken</span></div>
        </div>
        ${best ? `<p class="best">Best clear ${formatTime(best)}</p>` : ''}
        <div class="row">
          <button class="btn primary" id="btn-retry">${h.mode === 'won' ? 'Rematch' : 'Try again'}</button>
          <button class="btn ghost" id="btn-title">Title</button>
        </div>
      </div>`;
    document.getElementById('btn-retry')!.onclick = () => this.game.retry();
    document.getElementById('btn-title')!.onclick = () => this.game.backToTitle();
  }

  toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    this.toasts.appendChild(el);
    window.setTimeout(() => el.remove(), 3200);
  }

  setFps(n: number): void {
    const el = document.getElementById('fps')!;
    el.classList.toggle('hidden', !n);
    if (n) el.textContent = `${n} FPS`;
  }

  updateSound(): void {
    const btn = document.getElementById('btn-sound')!;
    btn.textContent = this.game.audio.isMuted ? 'Sound off' : 'Sound on';
  }

  private close(): void {
    this.open = null;
    this.panel.innerHTML = '';
    this.panel.classList.add('hidden');
    this.game.controls.cancelCapture();
  }

  private act(action: string, el: HTMLElement): void {
    const p = this.game.prefs;
    if (action === 'close') this.close();
    else if (action === 'tab') {
      this.tab = (el.dataset.tab as 'display' | 'audio' | 'controls' | 'players') || 'display';
      this.render();
    } else if (action === 'graphics') this.game.updatePrefs({ graphics: el.dataset.value as Game['prefs']['graphics'] });
    else if (action === 'res') this.game.updatePrefs({ resolution: el.dataset.value as Game['prefs']['resolution'] });
    else if (action === 'fps') this.game.updatePrefs({ fpsCap: Number(el.dataset.value) as Game['prefs']['fpsCap'] });
    else if (action === 'shake') this.game.updatePrefs({ screenShake: !p.screenShake });
    else if (action === 'showfps') this.game.updatePrefs({ showFps: !p.showFps });
    else if (action === 'full') this.game.updatePrefs({ fullscreen: !p.fullscreen });
    else if (action === 'rumble') this.game.updatePrefs({ rumble: !p.rumble });
    else if (action === 'buddy') {
      this.game.controls.setKeyboardBuddy(!p.keyboardBuddy);
      this.game.updatePrefs({ keyboardBuddy: this.game.prefs.keyboardBuddy });
    } else if (action === 'sound') this.game.toggleSound();
    else if (action === 'bind-key') this.game.controls.beginCapture('key', el.dataset.id as ActionId, 'lumi');
    else if (action === 'bind-pad') this.game.controls.beginCapture('pad', el.dataset.id as ActionId);
    else if (action === 'reset') {
      this.game.controls.resetBindings();
      this.game.updatePrefs({});
    } else if (action === 'pad-lumi') this.game.controls.assignPadToLumi(Number(el.dataset.index));
    else if (action === 'pad-split') this.game.controls.splitPad(Number(el.dataset.index));
    else if (action === 'leave') this.game.controls.leave(Number(el.dataset.slot));
    if (this.open) this.render();
  }

  private render(): void {
    this.panel.classList.remove('hidden');
    if (this.open === 'help') {
      this.panel.innerHTML = `<div class="modal">
        <h2>How the cord works</h2>
        <ul>
          <li><b>The diamond is the blade.</b> Damage happens on the line between players, hardest in the middle. Put the Spindle between you — it roams, shifts, and dives, so keep chasing it.</li>
          <li><b>Patterns open for you.</b> Volleys are built, not random: rings and walls open where each body stands, fans aim where you are, and spirals and bursts are mirrored either side of the Spindle. There is a quiet beat between every pattern. Mirror the two bodies across the middle and slide through the window.</li>
          <li><b>It warms up as the bar drops.</b> The Spindle starts gentle and ramps continuously as its health falls: more bullets, quicker cadence, shorter pauses, and new patterns unlock. The pace never jumps, and the windows stay.</li>
          <li><b>Six acts.</b> The health bar is long and marked by named acts — <b>WEAVE</b> (warm-up), <b>SNARE</b> (cross beams), <b>TANGLE</b> (bloom and twin spirals), <b>UNRAVEL</b> (dives and double rings), <b>SEVER</b> (curtains), <b>UNSPOOL</b> (diagonal beams, double curtains, three arms). Each act opens with a banner and a short breath.</li>
          <li><b>Three or four bodies</b> (extra pads on Vex and Sol) get a taller Spindle bar and denser volleys. With just Lux and Nyx the bar is shortest and the windows are widest.</li>
          <li><b>One heart.</b> A hit on anyone drains the shared cord. The lower it falls, the harder every cut.</li>
          <li><b>Dash the pink.</b> Space, Shift, or B. You are briefly untouchable. Hold attack or X to brace — slower, wider cord. That is every button: move, dash, brace. Nothing to eat, power or interact with.</li>
          <li><b>One keyboard, two bodies.</b> WASD moves Lux. Arrow keys move Nyx. You can move both at the same time. Right Shift dashes Nyx. U braces Nyx.</li>
          <li><b>One controller, two sticks.</b> Left stick is Lux. Right stick is Nyx. RB dashes Nyx, RT braces Nyx. A pad given its own body (Own body in Settings) drives only that keeper and stops steering Nyx.</li>
          <li><b>Right stick silent?</b> Settings → Controllers has a live readout of every stick and button the browser sees. If the right stick numbers move there but Nyx stays still, press <b>Play as Lux</b> for that pad — a pad on <b>Own body</b> drives only its own keeper.</li>
          <li><b>The long end is a little quicker.</b> While you puppet both, the body farther from Lux moves faster — up to ×2 by default, adjustable from ×1 to ×4 under Settings → Display → Far-body speed. Close together, both walk at normal speed.</li>
          <li><b>Up to four.</b> A controller plays as Lux. Menu on another pad joins Vex or Sol. Hold View to let go. Turn the arrow body off in Settings if you want the Echo instead.</li>
          <li><b>Green motes are the food.</b> Walk into one — no button — and the shared heart heals 12. Every cut knot drops one, and the Spindle sheds one at every 8% of its health lost; they fade after about ten seconds. Leave them if you want the cord to stay vicious: a low heart cuts harder.</li>
          <li>Online needs a relay this page does not have. This is couch co-op on one screen.</li>
        </ul>
        <button class="btn primary" data-action="close">Got it</button>
      </div>`;
      return;
    }
    const p = this.game.prefs;
    const chip = (action: string, value: string, label: string, on: boolean) => `<button class="chip ${on ? 'on' : ''}" data-action="${action}" data-value="${value}">${label}</button>`;
    let body = '';
    if (this.tab === 'display') {
      body = `<h3>Graphics</h3><div class="chips">
        ${chip('graphics', 'performance', 'Performance', p.graphics === 'performance')}
        ${chip('graphics', 'balanced', 'Balanced', p.graphics === 'balanced')}
        ${chip('graphics', 'beautiful', 'Beautiful', p.graphics === 'beautiful')}
      </div><h3>Resolution</h3><div class="chips">
        ${chip('res', 'auto', 'Fit window', p.resolution === 'auto')}
        ${chip('res', '1280x720', '1280×720', p.resolution === '1280x720')}
        ${chip('res', '1600x900', '1600×900', p.resolution === '1600x900')}
        ${chip('res', '1920x1080', '1920×1080', p.resolution === '1920x1080')}
      </div><h3>Frame rate</h3><div class="chips">
        ${chip('fps', '30', '30', p.fpsCap === 30)}
        ${chip('fps', '60', '60', p.fpsCap === 60)}
        ${chip('fps', '120', '120', p.fpsCap === 120)}
        ${chip('fps', '0', 'Uncapped', p.fpsCap === 0)}
      </div>
      <div class="slider-row"><span>Far-body speed</span><input type="range" min="1" max="4" step="0.05" value="${p.stretchSpeed}" data-stretch><b id="stretch-val">×${p.stretchSpeed.toFixed(2)}</b></div>
      <div class="chips">
        <button class="chip" data-action="shake">Shake: ${p.screenShake ? 'On' : 'Off'}</button>
        <button class="chip" data-action="showfps">FPS: ${p.showFps ? 'On' : 'Off'}</button>
        <button class="chip" data-action="full">Fullscreen: ${p.fullscreen ? 'On' : 'Off'}</button>
      </div>`;
    } else if (this.tab === 'audio') {
      body = `<button class="chip" data-action="sound">${this.game.audio.isMuted ? 'Sound off' : 'Sound on'}</button>
        <label>Music <input type="range" min="0" max="100" value="${Math.round(p.musicVolume * 100)}" data-mix="music"></label>
        <label>Effects <input type="range" min="0" max="100" value="${Math.round(p.sfxVolume * 100)}" data-mix="sfx"></label>`;
    } else if (this.tab === 'controls') {
      const cap = this.game.controls.capture;
      body = `<p class="note">Keyboard left, controller right. Xbox names — any pad works. Attack braces the cord; eating and pickups need no button. Esc cancels a rebind.</p>
        ${ACTION_ORDER.filter((id) => !['build', 'citizens', 'map', 'power', 'interact', 'snack'].includes(id)).map((id) => `<div class="bind">
          <span>${ACTION_LABEL[id]}</span>
          <button data-action="bind-key" data-id="${id}">${cap?.device === 'key' && cap.action === id ? 'Press a key…' : labelKeys(p.keys[id])}</button>
          <button data-action="bind-pad" data-id="${id}">${cap?.device === 'pad' && cap.action === id ? 'Press a button…' : labelPad(p.pad[id])}</button>
        </div>`).join('')}
        <div class="chips"><button class="chip" data-action="rumble">Rumble: ${p.rumble ? 'On' : 'Off'}</button><button class="chip" data-action="reset">Reset bindings</button></div>`;
    } else {
      const ctl = this.game.controls;
      const free = ctl.slots.find((s) => s.slot > 0 && !s.joined);
      const pads = ctl.pads.map((gp) => {
        const own = ctl.slots.find((s) => s.slot > 0 && s.joined && s.padIndex === gp.index);
        const isLux = ctl.lumiPad === gp.index;
        const status = own ? `own body: ${own.name} — right stick does not steer Nyx` : isLux ? (ctl.soloDualStick() ? 'Lux + Nyx on one pad' : 'Lux only') : 'free';
        return `<div class="pad"><b>Pad ${gp.index + 1}</b> <span class="pad-status">${status}</span>
          <button class="chip ${isLux ? 'on' : ''}" data-action="pad-lumi" data-index="${gp.index}">Play as Lux</button>${free ? `<button class="chip ${own ? 'on' : ''}" data-action="pad-split" data-index="${gp.index}">Own body (${free.name})</button>` : ''}</div>`;
      }).join('') || '<p class="note">Plug in a controller and press any button — it shows up here and in the live check below.</p>';
      const members = ctl.slots.filter((s) => s.joined).map((s) => `<div class="pad"><b style="color:${s.color}">${s.name}</b> ${s.slot ? `<button class="chip" data-action="leave" data-slot="${s.slot}">Let go</button>` : 'always here'}</div>`).join('');
      body = `<p class="note">One controller plays the whole cord: <b>left stick moves Lux, right stick moves Nyx</b>; RB dashes Nyx, RT braces Nyx. <b>Own body</b> is for a second person — it gives the pad its own keeper and stops the right stick steering Nyx.</p>
        <h3>Live controller check</h3>
        <div id="pad-live" class="pad-live"></div>
        <h3>Players</h3>${members}
        <div class="chips"><button class="chip" data-action="buddy">Arrow-key buddy: ${this.game.prefs.keyboardBuddy ? 'On' : 'Off'}</button></div>
        <h3>Controllers</h3>${pads}
        <p class="note">Four people, one heart, one screen. Menu on a second pad joins. Hold View to leave.</p>`;
    }
    this.panel.innerHTML = `<div class="modal wide">
      <div class="tabs">
        ${(['display', 'audio', 'controls', 'players'] as const).map((id) => `<button class="chip ${this.tab === id ? 'on' : ''}" data-action="tab" data-tab="${id}">${id}</button>`).join('')}
      </div>
      ${body}
      <button class="btn primary" data-action="close">${this.fromTitle ? 'Done' : 'Back to the fight'}</button>
    </div>`;
    const stretchInput = this.panel.querySelector<HTMLInputElement>('input[data-stretch]');
    stretchInput?.addEventListener('input', () => {
      const v = Math.max(1, Math.min(4, Number(stretchInput.value)));
      this.game.updatePrefs({ stretchSpeed: v });
      const out = document.getElementById('stretch-val');
      if (out) out.textContent = `×${v.toFixed(2)}`;
    });
    this.panel.querySelectorAll<HTMLInputElement>('input[data-mix]').forEach((input) => {
      input.addEventListener('input', () => {
        const v = Number(input.value) / 100;
        if (input.dataset.mix === 'music') this.game.updatePrefs({ musicVolume: v });
        else this.game.updatePrefs({ sfxVolume: v });
      });
    });
  }
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, '0')}`;
}

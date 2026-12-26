import { test, expect, type Page } from '@playwright/test';

async function boot(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!(window as any).__heartwire);
}

test.describe('HEARTWIRE', () => {
  test('title, settings, and a cord that cuts what sits between you', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await boot(page);
    await expect(page.locator('h1')).toContainText('HEART');
    await page.locator('#btn-settings').click();
    await expect(page.locator('.modal')).toContainText('Graphics');
    await page.locator('[data-action="fps"][data-value="60"]').click();
    await page.locator('[data-action="close"]').click();
    const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('heartwire_prefs_v1') || '{}'));
    expect(prefs.fpsCap).toBe(60);

    await page.locator('#btn-start').click();
    await page.waitForFunction(() => (window as any).__heartwire.scene === 'fight' && (window as any).__heartwire.fight.players.length >= 2);
    const start = await page.evaluate(() => (window as any).__heartwire.fight.players.map((p: any) => ({ name: p.name, x: p.x, y: p.y })));
    await page.keyboard.down('KeyD');
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyD');
    await page.keyboard.up('ArrowLeft');
    const moved = await page.evaluate(() => (window as any).__heartwire.fight.players.map((p: any) => ({ name: p.name, x: p.x })));
    const lux0 = start.find((p: any) => p.name === 'Lux');
    const nyx0 = start.find((p: any) => p.name === 'Nyx');
    const lux1 = moved.find((p: any) => p.name === 'Lux');
    const nyx1 = moved.find((p: any) => p.name === 'Nyx');
    expect(lux1.x).toBeGreaterThan(lux0.x + 20);
    expect(nyx1.x).toBeLessThan(nyx0.x - 20);
    await page.evaluate(() => {
      const g = (window as any).__heartwire;
      g.controls.debugJoin(1);
    });
    await page.waitForFunction(() => (window as any).__heartwire.fight.players.length >= 2);
    const before = await page.evaluate(() => {
      const f = (window as any).__heartwire.fight;
      f.players[0].x = 620;
      f.players[0].y = 450;
      f.players[1].x = 980;
      f.players[1].y = 450;
      f.knots = [{ x: 800, y: 450, hp: 30, maxHp: 30, r: 22, vx: 0, vy: 0, tick: 0, flash: 0 }];
      f.mode = 'teach';
      return f.knots[0].hp;
    });
    await page.waitForFunction(() => {
      const knots = (window as any).__heartwire.fight.knots;
      return knots.length === 0 || knots[0].hp < 30;
    });
    const after = await page.evaluate(() => {
      const f = (window as any).__heartwire.fight;
      return { hp: f.knots[0]?.hp ?? 0, mult: f.multiplier };
    });
    expect(after.hp).toBeLessThan(before);

    await page.evaluate(() => {
      const f = (window as any).__heartwire.fight;
      f.hp = 40;
      f.players[0].iframes = 0;
      f.players[0].x = 700;
      f.players[0].y = 500;
      f.bullets.push({ x: 700, y: 500, vx: 0, vy: 0, r: 18, dmg: 8, life: 2, color: '#ff8fbf' });
    });
    await page.waitForFunction(() => (window as any).__heartwire.fight.hp < 40);
    const wounded = await page.evaluate(() => {
      const f = (window as any).__heartwire.fight;
      return { hp: f.hp, mult: f.multiplier };
    });
    expect(wounded.mult).toBeGreaterThan(2);
    expect(errors, 'no page errors').toEqual([]);
  });

  test('one controller drives both bodies with its sticks, and the far end hurries', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      const buttons = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
      const axes = [0, 0, 0, 0];
      const pad = { index: 0, id: 'Fake Xbox Pad (standard)', mapping: 'standard', connected: true, timestamp: 0, axes, buttons };
      (window as any).__fakePad = { pad, axes, buttons };
      Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => [(window as any).__fakePad.pad],
      });
    });
    await boot(page);
    await page.locator('#btn-start').click();
    await page.waitForFunction(() => (window as any).__heartwire.scene === 'fight' && (window as any).__heartwire.fight.players.length >= 2);

    const setStick = (lx: number, ly: number, rx: number, ry: number) =>
      page.evaluate(
        ([a, b, c, d]) => {
          const p = (window as any).__fakePad;
          p.axes[0] = a;
          p.axes[1] = b;
          p.axes[2] = c;
          p.axes[3] = d;
          p.pad.timestamp = performance.now();
        },
        [lx, ly, rx, ry],
      );
    const setButton = (i: number, on: boolean) =>
      page.evaluate(
        ([i, on]) => {
          const b = (window as any).__fakePad.buttons[i];
          b.pressed = on;
          b.value = on ? 1 : 0;
        },
        [i, on],
      );
    const xs = () =>
      page.evaluate(() => {
        const ps = (window as any).__heartwire.fight.players;
        return {
          lux: ps.find((p: any) => p.slot === 0)?.x ?? 0,
          nyx: ps.find((p: any) => p.slot === 1)?.x ?? 0,
        };
      });

    // Left stick claims the pad for Lux and moves Lux alone.
    const p0 = await xs();
    await setStick(1, 0, 0, 0);
    await page.waitForTimeout(320);
    const p1 = await xs();
    const lumiPad = await page.evaluate(() => (window as any).__heartwire.controls.lumiPad);
    expect(lumiPad).toBe(0);
    expect(p1.lux).toBeGreaterThan(p0.lux + 15);
    expect(Math.abs(p1.nyx - p0.nyx)).toBeLessThan(6);

    // Right stick moves Nyx alone.
    await setStick(0, 0, 0, 0);
    await page.waitForTimeout(90);
    const p2 = await xs();
    await setStick(0, 0, -1, 0);
    await page.waitForTimeout(320);
    const p3 = await xs();
    expect(p3.nyx).toBeLessThan(p2.nyx - 15);
    expect(Math.abs(p3.lux - p2.lux)).toBeLessThan(6);

    // RT braces Nyx, not Lux.
    await setStick(0, 0, 0, 0);
    await setButton(7, true);
    await page.waitForTimeout(140);
    const brace = await page.evaluate(() => {
      const g = (window as any).__heartwire;
      const nyx = g.fight.players.find((p: any) => p.slot === 1);
      return { luxHeld: g.controls.frame(0).attackHeld, nyxHeld: g.controls.frame(1).attackHeld, nyxBrace: !!nyx?.brace };
    });
    expect(brace.nyxHeld).toBe(true);
    expect(brace.luxHeld).toBe(false);
    expect(brace.nyxBrace).toBe(true);
    await setButton(7, false);
    await page.waitForTimeout(90);

    // Solo stretch: Nyx goes faster when the cord is long than when they are close.
    const measureNyx = async (luxX: number, nyxX: number, dir: number) => {
      await setStick(0, 0, 0, 0);
      await page.waitForTimeout(110);
      await page.evaluate(
        ([lx, nx]) => {
          const f = (window as any).__heartwire.fight;
          const lux = f.players.find((p: any) => p.slot === 0);
          const nyx = f.players.find((p: any) => p.slot === 1);
          lux.x = lx;
          lux.y = 450;
          nyx.x = nx;
          nyx.y = 450;
          lux.dashT = 0;
          nyx.dashT = 0;
        },
        [luxX, nyxX],
      );
      await page.waitForTimeout(60);
      // Measure inside the page so both runs share the same frame-timed window.
      return page.evaluate(
        (dir) =>
          new Promise<number>((res) => {
            const f = (window as any).__heartwire.fight;
            const nyx = f.players.find((p: any) => p.slot === 1);
            const pad = (window as any).__fakePad;
            const x0 = nyx.x;
            const t0 = performance.now();
            pad.axes[2] = dir;
            const tick = () => {
              const ms = performance.now() - t0;
              if (ms < 220) {
                requestAnimationFrame(tick);
                return;
              }
              pad.axes[2] = 0;
              res(Math.abs(nyx.x - x0) / (ms / 1000));
            };
            requestAnimationFrame(tick);
          }),
        dir,
      );
    };
    const near = await measureNyx(700, 724, 1);
    const far = await measureNyx(1140, 470, 1);
    expect(near).toBeGreaterThan(200);
    expect(far).toBeGreaterThan(near * 1.6);
    expect(far).toBeLessThan(near * 2.4);

    // The stretch multiplier is adjustable for testing.
    await page.evaluate(() => (window as any).__heartwire.updatePrefs({ stretchSpeed: 3 }));
    const far3 = await measureNyx(1140, 470, 1);
    expect(far3).toBeGreaterThan(far * 1.25);
    expect(errors, 'no page errors').toEqual([]);
  });

  test('right stick claims the pad on its own, survives a second pad, and Settings shows live sticks', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript(() => {
      const make = (index: number) => ({
        index,
        id: `Fake Pad ${index + 1} (standard)`,
        mapping: 'standard',
        connected: true,
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
      });
      (window as any).__fakePads = [make(0), make(1)];
      Object.defineProperty(navigator, 'getGamepads', {
        configurable: true,
        value: () => (window as any).__fakePads,
      });
    });
    await boot(page);
    await page.locator('#btn-start').click();
    await page.waitForFunction(() => (window as any).__heartwire.scene === 'fight' && (window as any).__heartwire.fight.players.length >= 2);

    const axes = (i: number, x: number, y: number, rx = 0, ry = 0) =>
      page.evaluate(
        ([i, x, y, rx, ry]) => {
          const p = (window as any).__fakePads[i];
          p.axes = [x, y, rx, ry];
          p.timestamp = performance.now();
        },
        [i, x, y, rx, ry],
      );
    const btn = (i: number, b: number, on: boolean) =>
      page.evaluate(
        ([i, b, on]) => {
          const p = (window as any).__fakePads[i];
          p.buttons[b].pressed = on;
          p.buttons[b].value = on ? 1 : 0;
          p.timestamp = performance.now();
        },
        [i, b, on],
      );
    const xs = () =>
      page.evaluate(() => {
        const ups = (window as any).__heartwire.fight.players;
        return {
          lux: ups.find((p: any) => p.name === 'Lux')?.x ?? 0,
          nyx: ups.find((p: any) => p.name === 'Nyx')?.x ?? 0,
        };
      });

    // Right stick is the very first thing touched: it claims the pad and moves Nyx.
    const a = await xs();
    await axes(0, 0, 0, -1, 0);
    await page.waitForTimeout(320);
    const b = await xs();
    const claimed = await page.evaluate(() => (window as any).__heartwire.controls.lumiPad);
    expect(claimed).toBe(0);
    expect(b.nyx).toBeLessThan(a.nyx - 15);
    expect(Math.abs(b.lux - a.lux)).toBeLessThan(6);
    await axes(0, 1, 0, 0, 0);
    await page.waitForTimeout(280);
    const c = await xs();
    expect(c.lux).toBeGreaterThan(b.lux + 15);
    await axes(0, 0, 0, 0, 0);
    await page.waitForTimeout(100);

    // A second pad presses Menu and joins as Vex. Pad 1 must keep both sticks.
    await btn(1, 9, true);
    await page.waitForTimeout(140);
    await btn(1, 9, false);
    await page.waitForTimeout(120);
    const joined = await page.evaluate(() => {
      const g = (window as any).__heartwire;
      return {
        solo: g.controls.soloDualStick(),
        slots: g.controls.slots.map((s: any) => ({ slot: s.slot, joined: s.joined, scheme: s.scheme, pad: s.padIndex, name: s.name })),
        names: g.fight.players.map((p: any) => p.name),
        settingsOpen: g.ui.isOpen(),
      };
    });
    expect(joined.solo).toBe(true);
    expect(joined.settingsOpen).toBe(false);
    expect(joined.slots.find((s: any) => s.name === 'Vex')).toMatchObject({ joined: true, scheme: 'pad', pad: 1 });
    expect(joined.slots.find((s: any) => s.name === 'Nyx')).toMatchObject({ joined: true, scheme: 'buddy' });
    expect(joined.names).toEqual(expect.arrayContaining(['Lux', 'Nyx', 'Vex']));

    const d = await xs();
    await axes(0, 0, 0, 1, 0);
    await axes(1, -1, 0, 0, 0);
    await page.waitForTimeout(300);
    const e = await page.evaluate(() => {
      const g = (window as any).__heartwire;
      const by = (n: string) => g.fight.players.find((p: any) => p.name === n);
      return { nyx: by('Nyx')?.x ?? 0, lux: by('Lux')?.x ?? 0, vex: by('Vex')?.x ?? 0 };
    });
    expect(e.nyx).toBeGreaterThan(d.nyx + 12);
    expect(Math.abs(e.lux - d.lux)).toBeLessThan(6);
    expect(e.vex).toBeLessThan(588);
    await axes(0, 0, 0, 0, 0);
    await axes(1, 0, 0, 0, 0);

    // Settings → Controllers shows the live sticks and can take a pad back from Own body.
    await page.keyboard.press('Escape');
    await page.locator('[data-action="tab"][data-tab="players"]').click();
    await axes(0, 0.75, 0, -0.5, 0);
    await page.waitForFunction(() => {
      const el = document.getElementById('pad-live');
      return !!el && el.textContent!.includes('Lux + Nyx on one pad') && el.textContent!.includes('0.75') && el.textContent!.includes('-0.50');
    });
    const liveText = await page.locator('#pad-live').innerText();
    expect(liveText).toContain('Pad 1');
    expect(liveText).toContain('Pad 2');
    expect(liveText).toContain('own body: Vex');
    await axes(0, 0, 0, 0, 0);

    await page.locator('.pad [data-action="pad-split"][data-index="0"]').click();
    await page.waitForFunction(() => !(window as any).__heartwire.controls.soloDualStick());
    await expect(page.locator('#panel')).toContainText('own body: Sol');
    await page.locator('.pad [data-action="pad-lumi"][data-index="0"]').click();
    await page.waitForFunction(() => (window as any).__heartwire.controls.lumiPad === 0 && (window as any).__heartwire.controls.soloDualStick());
    await expect(page.locator('#panel')).toContainText('Lux + Nyx on one pad');
    await page.locator('[data-action="close"]').click();

    const f = await xs();
    await axes(0, 0, 0, -1, 0);
    await page.waitForTimeout(300);
    const g = await xs();
    expect(g.nyx).toBeLessThan(f.nyx - 12);
    expect(errors, 'no page errors').toEqual([]);
  });

  test('the Spindle roams and fills the arena in phase two', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await page.locator('#btn-start').click();
    await page.waitForFunction(() => (window as any).__heartwire.scene === 'fight' && (window as any).__heartwire.fight.players.length >= 2);
    await page.evaluate(() => {
      const f = (window as any).__heartwire.fight;
      f.knots = [];
      f.mode = 'boss';
      f.taught = true;
      f.maxHp = 999_999;
      f.hp = 999_999;
      f.bullets = [];
      f.rings = [];
      f.fans = [];
      f.beams = [];
      f.boss.maxHp = 999_999;
      f.boss.hp = 240_000;
      f.boss.x = 800;
      f.boss.y = 450;
      const sample = { xs: [] as number[], ys: [] as number[], maxBullets: 0, patterns: {} as Record<string, number> };
      (window as any).__sample = sample;
      (window as any).__sampler = window.setInterval(() => {
        const bb = f.boss;
        sample.xs.push(bb.x);
        sample.ys.push(bb.y);
        const load = f.bullets.length + f.rings.length * 14 + f.fans.length * 5 + f.beams.length * 8;
        sample.maxBullets = Math.max(sample.maxBullets, load);
        sample.patterns[bb.pattern] = (sample.patterns[bb.pattern] || 0) + 1;
      }, 25);
    });
    await page.waitForTimeout(10_000);
    const result = await page.evaluate(() => {
      const w = (window as any);
      window.clearInterval(w.__sampler);
      const f = w.__heartwire.fight;
      const s = w.__sample;
      return {
        phase: f.boss.phase,
        mode: f.mode,
        patterns: Object.keys(s.patterns),
        spreadX: Math.max(...s.xs) - Math.min(...s.xs),
        spreadY: Math.max(...s.ys) - Math.min(...s.ys),
        offCentre: Math.max(...s.xs.map((x: number, i: number) => Math.hypot(x - 800, s.ys[i] - 450))),
        maxBullets: s.maxBullets,
      };
    });
    expect(result.phase).toBe(2);
    expect(result.mode).toBe('boss');
    expect(result.offCentre).toBeGreaterThan(70);
    expect(result.spreadX).toBeGreaterThan(80);
    expect(result.spreadY).toBeGreaterThan(40);
    expect(result.maxBullets).toBeGreaterThan(18);
    expect(errors, 'no page errors').toEqual([]);
  });
});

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
});

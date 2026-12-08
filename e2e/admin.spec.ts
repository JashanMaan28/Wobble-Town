// Admin powers in a real browser: log in, the Powers tab, fly, the admin keys (free camera, teleport to the mouse),
// game speed, and powers over another player (freeze, a world event). Screenshots go to SHOT_DIR.
import { expect, test, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/admin-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

async function open(browser: Browser): Promise<Page> {
    const ip = `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${1 + ((Math.random() * 250) | 0)}`;
    const page = await (await browser.newContext({ extraHTTPHeaders: { 'CF-Connecting-IP': ip } })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as any).errors = errors;
    await page.goto('/?autoplay');
    await page.waitForFunction(() => { const w = (window as any).__wt; return w?.ui && w.net.status === 'on' && w.engine.frames > 5; }, null, { timeout: 45_000 });
    return page;
}

const me = (page: Page) => page.evaluate(() => { const m = (window as any).__wt.me; return { x: m.x, y: m.y, z: m.z, flying: m.flying }; });

test('admin powers: the Powers tab, fly, free camera, teleport, game speed, freeze and a world event', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser), b = await open(browser);

    // log in: the panel opens on Powers
    await a.keyboard.press('Enter');
    await a.keyboard.type('/admin');
    await a.keyboard.press('Enter');
    await a.locator('#admPw').fill('test-admin-pw');
    await a.keyboard.press('Enter');
    await expect(a.locator('.admpowers')).toBeVisible({ timeout: 10_000 });
    await a.waitForTimeout(600);
    await shot(a, 'powers');

    // fly: switch it on, close the panel, hold Space to climb
    await a.locator('[role=switch][aria-labelledby="admpow-fly"]').click();
    await a.keyboard.press('Escape');
    await expect(a.locator('.pwhud__chip--adm')).toContainText('Fly');
    await a.evaluate(() => (window as any).__wt.town.teleport(68, 0.5, 130));
    const y0 = (await me(a)).y;
    await a.keyboard.down('Space'); await a.waitForTimeout(700); await a.keyboard.up('Space');
    const up = await me(a);
    expect(up.flying).toBe(true);
    expect(up.y).toBeGreaterThan(y0 + 5);
    // it holds you there: no falling while flying
    await a.waitForTimeout(400);
    expect((await me(a)).y).toBeGreaterThan(up.y - 1);
    // F turns it off again, and you fall
    await a.keyboard.press('KeyF');
    await a.waitForFunction(() => (window as any).__wt.me.grounded, null, { timeout: 5000 });

    // the free camera (F2): the game draws from it, and your character stays put
    await a.keyboard.press('F2');
    await a.waitForFunction(() => (window as any).__wt.engine.freecam.active);
    const before = await me(a);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(400); await a.keyboard.up('KeyW');
    const after = await me(a);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.5);
    await shot(a, 'freecam');
    await a.keyboard.press('F2');
    await a.waitForFunction(() => !(window as any).__wt.engine.freecam.active);

    // T: teleport to where the mouse points (the ground near the middle-bottom of the screen)
    const p0 = await me(a);
    await a.mouse.move(640, 600);
    await a.keyboard.press('KeyT');
    await a.waitForTimeout(150);
    const p1 = await me(a);
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeGreaterThan(0.5);

    // game speed: slow motion
    await a.keyboard.press('Backquote');
    await expect(a.locator('.admpowers')).toBeVisible();
    await a.locator('[aria-labelledby="admts"] button', { hasText: /^0\.5x$/ }).click();
    expect(await a.evaluate(() => (window as any).__wt.engine.timeScale)).toBe(0.5);
    await a.locator('[aria-labelledby="admts"] button', { hasText: /^1x$/ }).click();

    // powers over everyone: freeze, then a world event
    await a.getByRole('button', { name: 'Freeze everyone', exact: true }).click();
    await expect(b.locator('.pwhud__chip--ice')).toBeVisible();
    await a.getByRole('button', { name: 'Unfreeze everyone', exact: true }).click();
    await expect(b.locator('.pwhud__chip--ice')).toHaveCount(0);
    await a.getByRole('button', { name: 'Moon', exact: true }).click();
    await a.getByRole('button', { name: 'Start it for everyone' }).click();
    await expect(b.locator('.pwhud__chip--ev')).toContainText('gravity 0.25x');
    await shot(b, 'world-event');
    await a.getByRole('button', { name: 'Back to normal' }).click();
    await expect(b.locator('.pwhud__chip--ev')).toHaveCount(0);

    // logging out turns every power off
    await a.locator('#admOut').click();
    await expect(a.locator('.admpowers')).toHaveCount(0);
    await expect(a.locator('.pwhud__chip--adm')).toHaveCount(0);
    expect((a as any).errors).toEqual([]);
    expect((b as any).errors).toEqual([]);
});

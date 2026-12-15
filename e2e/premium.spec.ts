// Wobble Gum's premium eggs in a real browser against the real Worker: the event's banner in town and its ribbon in
// Game Select, the shop's Premium tab (six tabs, none running off the panel, wide or narrow), buying three eggs with
// Wobux (the server rolls them; they land in the save and stop waiting on the server), and the World 2 egg's lock.
// Screenshots go to SHOT_DIR.
import { expect, test, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/premium-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

async function open(browser: Browser, vp = { width: 1280, height: 720 }): Promise<Page> {
    const ip = `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${1 + ((Math.random() * 250) | 0)}`;
    const page = await (await browser.newContext({ viewport: vp, extraHTTPHeaders: { 'CF-Connecting-IP': ip } })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as any).errors = errors;
    await page.goto('/?autoplay');
    await page.waitForFunction(() => { const w = (window as any).__wt; return w?.ui && w.net.status === 'on' && w.engine.frames > 5; }, null, { timeout: 45_000 });
    return page;
}

async function signUp(p: Page): Promise<string> {
    for (let i = 0; i < 20; i++) {
        const u = 'egg' + Date.now().toString(36).slice(-5) + i;
        const e = await p.evaluate((u) => (window as any).__wt.net.accounts.signup(u, 'secret123', '', true), u);
        if (e === '') return u;
        if (!/isn.t allowed/.test(e)) throw new Error(e);
    }
    throw new Error('no username got through the filter');
}
const api = (p: Page, name: string, body: Record<string, unknown> = {}) =>
    p.evaluate(([n, b]) => { const a = (window as any).__wt.net.accounts; return a.call(n, { ...b, tok: a.token }); }, [name, body] as const);
const admin = (p: Page, what: ['login', string] | [string, Record<string, unknown>]) =>
    p.evaluate(([k, x]) => new Promise<any>((res) => {
        const net = (window as any).__wt.net, off = net.on('admin', (m: any) => { if (k !== 'login' && m.note === undefined && !m.e) return; off(); res(m); });
        if (k === 'login') net.adminLogin(x); else net.adminAct(k, x);
        setTimeout(() => { off(); res({ timeout: true }); }, 8000);
    }), what);

/** the Wobble Gum match and its HUD store */
const gum = (p: Page) => p.evaluate(async () => { (window as any).__gs = await import('/src/client/games/gum/store.ts' as string); });
const inv = (p: Page) => p.evaluate(() => (window as any).__gum.save.inv.map((q: any) => q.k) as string[]);

test('premium eggs: banner, ribbon, the Premium tab, buying three with Wobux, and the World 2 lock', async ({ browser }) => {
    test.setTimeout(180_000);
    const a = await open(browser);
    const u = await signUp(a);
    await expect.poll(async () => (await admin(a, ['login', 'test-admin-pw'])).ok, { timeout: 20_000, intervals: [2000] }).toBe(true);
    expect((await admin(a, ['wobux', { u, n: 500 }])).note).toMatch(/^Gave 500 Wobux/);
    await expect.poll(() => a.evaluate(() => (window as any).__wt.net.accounts.current?.wobux)).toBe(500);

    // the event is on: its banner hangs on the gumball machine
    const ev = await api(a, 'events');
    expect(ev.ok && ev.list.some((v: any) => v.id === 'cyber' && v.start <= ev.now && ev.now < v.end)).toBe(true);
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(62, 1, 180); });
    await a.waitForTimeout(1500);
    await shot(a, '1-town-banner');

    // Game Select: the event mark on Wobble Gum's tile and the note in its booth
    await a.keyboard.press('KeyG');
    await a.locator('.gmcard[data-game="gum"] button').click();
    await expect(a.locator('.gmcard[data-game="gum"] .gp-mark--event')).toBeVisible();
    await expect(a.locator('.gp-event')).toContainText('Cyber Eggs');
    await shot(a, '2-game-select');
    await a.keyboard.press('Escape');

    // into Wobble Gum, the shop's Premium tab
    await a.evaluate(() => (window as any).__wt.games.playSolo('gum', {}, {}));
    await a.waitForFunction(() => !!(window as any).__gum?.me, null, { timeout: 30_000 });
    await gum(a);
    await a.evaluate(() => (window as any).__gs.gumActions.shop('premium'));
    await expect(a.locator('.gum-prem')).toHaveCount(2);
    await a.waitForTimeout(400);
    await shot(a, '3-premium-tab');
    // the tabs fit
    const fits = (p: Page) => p.evaluate(() => [...document.querySelectorAll('.gum-shop__tabs .wk-tab')].every((t) => t.scrollWidth <= t.clientWidth + 1)
        && (() => { const r = document.querySelector('.gum-shop__tabs')!.getBoundingClientRect(), s = document.querySelector('.gum-shop')!.getBoundingClientRect(); return r.right <= s.right && r.left >= s.left; })());
    expect(await fits(a)).toBe(true);
    // World 2's egg is locked for a new player
    await expect(a.locator('.gum-prem').nth(1)).toContainText('Open World 2 first');

    // buy three: 150 Wobux, three cyber pets in the save, none left waiting on the server
    await a.locator('.gum-prem').first().getByRole('button', { name: /×3/ }).click();
    await a.waitForFunction(() => !!(window as any).__gs.gumHud.getState().hatch, null, { timeout: 15_000 });
    await a.waitForTimeout(1400);
    await shot(a, '4-hatch');
    const got = await inv(a);
    expect(got.filter((k) => ['glitchpup', 'packetcat', 'bitowl', 'cobaltcore', 'overclock', 'nullwin'].includes(k))).toHaveLength(3);
    await expect.poll(() => a.evaluate(() => (window as any).__wt.net.accounts.current?.wobux)).toBe(350);
    await expect.poll(async () => (await api(a, 'gwait')).pets.length, { timeout: 15_000 }).toBe(0);
    // the shop comes back when the show ends
    await expect(a.locator('.gum-prem').first()).toBeVisible({ timeout: 15_000 });

    // every cyber pet, lined up in front of the camera
    await a.evaluate(async () => {
        const g = (window as any).__gum, { makePet } = await import('/src/client/games/gum/petMesh.ts' as string), { PREMIUM_PETS } = await import('/src/client/games/gum/pets.ts' as string);
        (window as any).__gs.gumActions.shop(null);
        const me = g.me, yaw = me.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        PREMIUM_PETS.forEach((p: any, i: number) => {
            const m = makePet(p, 0), col = i % 6, row = Math.floor(i / 6);
            m.position.set(me.x + fx * 12 + rx * (col - 2.5) * 3.4, me.y + 2 + row * 3.6, me.z + fz * 12 + rz * (col - 2.5) * 3.4);
            m.rotation.y = yaw + Math.PI; m.scale.setScalar(1.3);
            g.scene.add(m);
        });
        g.rig.yaw = yaw + Math.PI; g.rig.pitch = 0.15;
    });
    await a.waitForTimeout(1500);
    await shot(a, '5-pets');

    // narrow: the six tabs go in two rows of three, and still fit
    await a.setViewportSize({ width: 390, height: 780 });
    await a.evaluate(() => (window as any).__gs.gumActions.shop('premium'));
    await a.waitForTimeout(500);
    expect(await fits(a)).toBe(true);
    await shot(a, '6-premium-narrow');

    expect((a as any).errors).toEqual([]);
});

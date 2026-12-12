// Wobble RNG in real browsers against the real Worker: the server rolls (server/rng.ts). A guest rolls for fun and
// keeps nothing; an account's rolls are kept across a reconnect, a potion costs exactly its Wobux, asking for more
// rolls than the bank holds gets no more, and wearing an aura you don't have or making a charm you can't is refused.
// Screenshots go to SHOT_DIR.
import { expect, test, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/rng-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

async function open(browser: Browser): Promise<Page> {
    const ip = `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${1 + ((Math.random() * 250) | 0)}`;
    const page = await (await browser.newContext({ extraHTTPHeaders: { 'CF-Connecting-IP': ip } })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as any).errors = errors;
    await page.goto('/?autoplay');
    await ready(page);
    return page;
}
const ready = (p: Page) => p.waitForFunction(() => { const w = (window as any).__wt; return w?.ui && w.net.status === 'on' && w.engine.frames > 5; }, null, { timeout: 45_000 });
const errorsOf = (p: Page): string[] => (p as any).errors;

/** stand by the Lucky Shrine with the roll bar open (the state module is the app's own: Vite serves one copy) */
async function atShrine(p: Page): Promise<void> {
    await p.evaluate(() => (window as any).__wt.town.teleport(-12, 0.5, 104, Math.PI));
    await p.evaluate(async () => { const m = await import('/src/client/state/rng.ts'); (window as any).__rngm = m; m.openRng(); });
    await p.waitForFunction(() => !!(window as any).__rngm.rngStore.getState().view, null, { timeout: 15_000 });
}
const rng = (p: Page) => p.evaluate(() => {
    const s = (window as any).__rngm.rngStore.getState();
    return { rolls: s.view?.s.rolls as number, guest: s.view?.guest as boolean, last: s.last?.a as string | undefined, eq: s.view?.s.eq as string, p: s.view?.s.p as Record<string, number>, fx: s.view?.s.fx as Record<string, number>, ch: s.view?.s.ch as string[], tok: s.tok as number };
});
const ask = (p: Page, k: string, id?: string, n?: number) => p.evaluate(([k, id, n]) => (window as any).__wt.net.rng(k, id ?? undefined, n ?? undefined), [k, id ?? null, n ?? null] as const);

async function signUp(p: Page): Promise<string> {
    for (let i = 0; i < 20; i++) {
        const u = 'rng' + Date.now().toString(36).slice(-5) + i;
        const e = await p.evaluate((u) => (window as any).__wt.net.accounts.signup(u, 'secret123', '', true), u);
        if (e === '') return u;
        if (!/isn.t allowed/.test(e)) throw new Error(e);
    }
    throw new Error('no username got through the filter');
}
const admin = (p: Page, what: ['login', string] | [string, Record<string, unknown>]) =>
    p.evaluate(([k, x]) => new Promise<any>((res) => {
        const net = (window as any).__wt.net, off = net.on('admin', (m: any) => { if (k !== 'login' && m.note === undefined && !m.e) return; off(); res(m); });
        if (k === 'login') net.adminLogin(x); else net.adminAct(k, x);
        setTimeout(() => { off(); res({ timeout: true }); }, 8000);
    }), what);
/** my Wobux as the server has them now */
const wobux = (p: Page) => p.evaluate(async () => { const a = (window as any).__wt.net.accounts; await a.refresh(); return a.current?.wobux ?? 0; });

test('a guest rolls at the Lucky Shrine for fun', async ({ browser }) => {
    const a = await open(browser);
    await atShrine(a);
    expect((await rng(a)).guest).toBe(true);
    await a.evaluate(() => (window as any).__rngm.rollNow());
    // the server answers, the reel spins and lands
    await expect.poll(async () => (await rng(a)).last, { timeout: 10_000 }).toBeTruthy();
    expect((await rng(a)).rolls).toBe(1);
    await expect(a.locator('.rng-dock')).toBeVisible();
    await expect(a.locator('.rng-dock__foot')).toContainText('1 rolls');
    await shot(a, 'guest-dock');
    // the panel's tabs open, and Esc closes the panel
    await a.evaluate(() => (window as any).__rngm.openRng('index'));
    await expect(a.locator('.rng-panel')).toBeVisible();
    await expect(a.locator('.rng-index .rng-ix')).toHaveCount(59);
    await shot(a, 'guest-index');
    await a.getByRole('tab', { name: 'Drops' }).click();
    await expect(a.locator('.rng-drop img')).toHaveCount(32, { timeout: 20_000 });
    await expect(a.locator('.rng-drop .rng-ix__biome')).toHaveCount(5);
    await shot(a, 'guest-drops');
    await a.keyboard.press('Escape');
    await expect(a.locator('.rng-panel')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

test('an account keeps its rolls, pays for potions, and the server holds the line', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    const u = await signUp(a);
    await ready(a);
    await expect.poll(async () => (await admin(a, ['login', 'test-admin-pw'])).ok, { timeout: 20_000, intervals: [2000] }).toBe(true);
    expect((await admin(a, ['wobux', { u, n: 500 }])).note).toMatch(/^Gave 500 Wobux/);
    await atShrine(a);
    expect((await rng(a)).guest).toBe(false);

    // asking for far more rolls than the bank holds, all at once: the server rolls only what's banked
    for (let i = 0; i < 8; i++) await ask(a, 'roll', undefined, 3);
    await a.waitForTimeout(1500);
    const after = (await rng(a)).rolls;
    expect(after).toBeGreaterThanOrEqual(1);
    expect(after).toBeLessThanOrEqual(2);

    // a Clover Tonic costs 40 Wobux, lands in the bag, and drinking it starts its clock
    await expect.poll(() => wobux(a), { timeout: 10_000 }).toBe(500);
    await a.evaluate(() => (window as any).__rngm.buyPotion('lucky', 1));
    await expect.poll(async () => (await rng(a)).p?.lucky ?? 0, { timeout: 10_000 }).toBe(1);
    await expect.poll(() => wobux(a), { timeout: 10_000 }).toBe(460);
    await a.evaluate(() => (window as any).__rngm.drinkPotion('lucky'));
    await expect.poll(async () => (await rng(a)).fx?.lucky ?? 0, { timeout: 10_000 }).toBeGreaterThan(Date.now());
    expect((await rng(a)).p?.lucky ?? 0).toBe(0);

    // wearing an aura you never rolled, or making a charm without its auras: refused
    await ask(a, 'eq', 'everything');
    await ask(a, 'craft', 'clover');
    await a.waitForTimeout(1500);
    expect((await rng(a)).eq).not.toBe('everything');
    expect((await rng(a)).ch).toEqual([]);

    // a reconnect: the rolls are still there (saved when the connection went)
    const kept = (await rng(a)).rolls;
    await a.reload();
    await ready(a);
    await atShrine(a);
    await expect.poll(async () => (await rng(a)).rolls, { timeout: 15_000 }).toBe(kept);
    await shot(a, 'account-dock');
    expect(errorsOf(a)).toEqual([]);
});

// The Wobble Arena (the casino's betting room) end to end, in real browsers against the real Worker: two people walk
// into the room and get the same screen from the server; one bets at a window (E, pick a fighter, Back), the other sees
// the pot move; the bet is refused past kickoff; the match streams to both screens in Wobbly Soccer's frames; at the
// end the winner's credits are paid by the server (2:1 less the rake) and a loser's stay lost.
// ARENA_SHOTS=<folder> saves screenshots.
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.ARENA_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> {
    if (!SHOTS) return;
    await p.screenshot({ path: join(SHOTS, name + '.png') });
    // and the big screen's own picture, whichever way the camera faces
    const url = await p.evaluate(() => (window as any).__arena?.texture.image.toDataURL('image/png') as string | undefined);
    if (url) writeFileSync(join(SHOTS, name + '-screen.png'), Buffer.from(url.split(',')[1]!, 'base64'));
}

const contexts: BrowserContext[] = [];
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => {}); });

async function open(browser: Browser): Promise<Page> {
    const ip = `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${1 + ((Math.random() * 250) | 0)}`;
    const ctx = await browser.newContext({ extraHTTPHeaders: { 'CF-Connecting-IP': ip } });
    contexts.push(ctx);
    const page = await ctx.newPage();
    // today's daily-reward card has been seen (it would cover the betting window after signing up)
    await page.addInitScript(() => { try { localStorage.setItem('wobbleTown.dailySeen.v1', String(Math.floor(Date.now() / 86_400_000))); } catch { /* no storage */ } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected */ });
    await page.goto('/?autoplay');
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 45_000 });
    await page.evaluate(async () => { (window as any).__arenaStore = (await import('/src/client/state/arena.ts' as string)).arenaStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;

async function signUp(p: Page): Promise<string> {
    for (let i = 0; i < 20; i++) {
        const u = 'bet' + Math.random().toString(36).slice(2, 8) + i;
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

/** the betting room as this browser has it */
const arena = (p: Page) => p.evaluate(() => {
    const s = (window as any).__arenaStore.getState(), scr = (window as any).__arena;
    return { inside: s.inside as boolean, pub: s.pub, mine: s.mine, paid: s.paid, frames: (scr?.stats.frames ?? 0) as number, draws: (scr?.stats.draws ?? 0) as number };
});
/** walk (teleport) to a spot in town, facing +x */
const goTo = (p: Page, x: number, z: number) => p.evaluate(([x, z]) => (window as any).__wt.town.teleport(x, 0.7, z, Math.PI / 2), [x, z] as const);

test('the betting room: one screen for everyone, a bet at the window, the match streams, the server pays', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await open(browser), b = await open(browser);
    const ua = await signUp(a);
    await expect.poll(async () => (await admin(a, ['login', 'test-admin-pw'])).ok, { timeout: 20_000, intervals: [2000] }).toBe(true);
    expect((await admin(a, ['wobux', { u: ua, n: 100 }])).note).toMatch(/^Gave 100 Wobux/);
    expect(await api(a, 'czx', { dir: 'in', n: 50 })).toMatchObject({ ok: true });

    // both walk into the room: the server sends the same screen to both
    await goTo(a, 238, -59); await goTo(b, 242, -63);
    await expect.poll(async () => (await arena(a)).inside, { timeout: 10_000 }).toBe(true);
    await expect.poll(async () => (await arena(b)).pub?.m ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
    // a match may be on already: wait for betting to open (with time left to bet through the window)
    await expect.poll(() => a.evaluate(() => { const s = (window as any).__arenaStore.getState(); return s.pub?.ph === 'bet' && s.endsAt - performance.now() > 14_000; }),
        { timeout: 120_000, intervals: [250] }).toBe(true);
    const m = (await arena(a)).pub.m;
    await expect.poll(async () => (await arena(b)).pub?.m, { timeout: 5000 }).toBe(m);
    await expect.poll(async () => (await arena(a)).draws, { timeout: 10_000 }).toBeGreaterThan(3);   // the screen is drawing
    await shot(b, 'arena-betting');

    // A goes to a betting window and backs fighter 0 for CR 10 with the UI
    await goTo(a, 235.5, -66.2);
    await a.waitForTimeout(400);
    await a.keyboard.press('KeyE');
    const dlg = a.getByRole('dialog', { name: 'Wobble Arena betting window' });
    await expect(dlg).toBeVisible({ timeout: 5000 });
    await dlg.getByTestId('arena-fighter-0').click();
    const box = dlg.locator('input').first();
    await box.fill('10.00');
    await dlg.getByTestId('arena-bet').click();
    await expect(dlg.getByTestId('arena-mine')).toContainText('on', { timeout: 5000 });
    expect((await arena(a)).mine).toMatchObject({ m, f: 0, amt: 1000 });
    await shot(a, 'arena-bet-placed');
    // B sees the pot move
    await expect.poll(async () => (await arena(b)).pub?.pot?.[0], { timeout: 5000 }).toBe(1000);
    expect((await api(a, 'cz')).v.credits).toBe(5000 - 1000);

    // kickoff: sides drawn, betting closed (a bet sent straight to the server now is refused there)
    await expect.poll(async () => (await arena(b)).pub?.ph, { timeout: 30_000, intervals: [300] }).toBe('play');
    await a.evaluate(() => (window as any).__wt.net.arena({ k: 'bet', f: 0, c: 100 }));
    await a.waitForTimeout(800);
    expect((await api(a, 'cz')).v.credits).toBe(4000);
    // the match streams to both screens
    await expect.poll(async () => (await arena(b)).frames, { timeout: 10_000 }).toBeGreaterThan(20);
    await expect.poll(async () => (await arena(a)).frames, { timeout: 10_000 }).toBeGreaterThan(20);
    await goTo(b, 236, -61.5);
    await b.waitForTimeout(1500);
    await shot(b, 'arena-match');

    // the result: the server settles; A's credits move by exactly what the bet earned
    await expect.poll(async () => (await arena(a)).pub?.ph, { timeout: 150_000, intervals: [1000] }).toBe('res');
    const res = (await arena(a)).pub;
    await shot(b, 'arena-result');
    const want = res.off ? 5000 : res.win === 0 ? 4000 + 1000 + 950 : 4000;
    await expect.poll(async () => (await api(a, 'cz')).v.credits, { timeout: 10_000 }).toBe(want);
    await expect.poll(async () => (await arena(a)).paid?.m, { timeout: 10_000 }).toBe(m);

    // walking out stops the stream
    await goTo(b, 180, -40);
    await expect.poll(async () => (await arena(b)).inside, { timeout: 5000 }).toBe(false);
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

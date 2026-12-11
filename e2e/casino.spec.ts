// The casino tables online, in real browsers against the real Worker: the server deals (server/tables.ts), so two
// players at the roulette table see the same spins, the server holds their stacks, a bet bigger than the stack is
// refused there, and standing up pays back exactly what the server says is on the table. Screenshots go to SHOT_DIR.
import { expect, test, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/casino-shots';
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
const errorsOf = (p: Page): string[] => (p as any).errors;

/** a new account, signed in on this page; returns its username (the name filter is strict: try again if it says no) */
async function signUp(p: Page): Promise<string> {
    for (let i = 0; i < 20; i++) {
        const u = "tbl" + Date.now().toString(36).slice(-5) + i;
        const e = await p.evaluate((u) => (window as any).__wt.net.accounts.signup(u, "secret123", "", true), u);
        if (e === "") return u;
        if (!/isn.t allowed/.test(e)) throw new Error(e);
    }
    throw new Error("no username got through the filter");
}
const api = (p: Page, name: string, body: Record<string, unknown> = {}) =>
    p.evaluate(([n, b]) => { const a = (window as any).__wt.net.accounts; return a.call(n, { ...b, tok: a.token }); }, [name, body] as const);

/** an admin login or power from this page; resolves with the server's answer */
const admin = (p: Page, what: ['login', string] | [string, Record<string, unknown>]) =>
    p.evaluate(([k, x]) => new Promise<any>((res) => {
        const net = (window as any).__wt.net, off = net.on('admin', (m: any) => { if (k !== 'login' && m.note === undefined && !m.e) return; off(); res(m); });
        if (k === 'login') net.adminLogin(x); else net.adminAct(k, x);
        setTimeout(() => { off(); res({ timeout: true }); }, 8000);
    }), what);

/** the newest public state this browser draws, and its seat */
const view = (p: Page) => p.evaluate(() => {
    const m = (window as any).__roulette; if (!m?.P) return null;
    const P = m.P;
    return { rd: P.rd as number, ph: P.ph as string, me: m.mySeat as number, seats: P.seats.map((s: any) => s && { id: s.id, stack: s.stack }), bets: P.bets, res: P.res, hist: P.hist as number[] };
});

test('online roulette: the server deals, both see the same spin, a too-big bet is refused, standing up pays what the table holds', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser), b = await open(browser);
    const ua = await signUp(a), ub = await signUp(b);
    // Wobux from an admin, then swapped for credits at the cashier (CR 100 each = 10,000 cents)
    // signing up reconnects with the account: log in as admin once the new connection is up
    await expect.poll(async () => (await admin(a, ['login', 'test-admin-pw'])).ok, { timeout: 20_000, intervals: [2000] }).toBe(true);
    for (const u of [ua, ub]) expect((await admin(a, ['wobux', { u, n: 500 }])).note).toMatch(/^Gave 500 Wobux/);
    expect(await api(a, 'czx', { dir: 'in', n: 100 })).toMatchObject({ ok: true });
    expect(await api(b, 'czx', { dir: 'in', n: 100 })).toMatchObject({ ok: true });
    expect((await api(a, 'cz')).v.credits).toBe(10_000);

    // A opens the table online; B sits down at the game that's on (drop in)
    await a.evaluate(() => (window as any).__wt.net.rooms.join('roulette', 'main', {}));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'roulette');
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await a.waitForFunction(() => !!(window as any).__roulette?.P && (window as any).__roulette.mySeat >= 0, null, { timeout: 20_000 });
    await b.evaluate(() => (window as any).__wt.net.rooms.join('roulette', 'main', {}));
    await b.waitForFunction(() => !!(window as any).__roulette?.P && (window as any).__roulette.mySeat >= 0, null, { timeout: 20_000 });
    expect(await a.evaluate(() => (window as any).__roulette.link.online)).toBe(true);

    // every credit is on the table, and the server holds it (the account says so)
    const czA = await api(a, 'cz');
    expect(czA.v.table).toBe('roulette');
    const va = (await view(a))!, vb = (await view(b))!;
    expect(va.seats[va.me].stack).toBe(10_000);
    await expect.poll(async () => (await view(a))!.seats[vb.me]?.stack).toBe(10_000);   // A sees B sit down with B's credits

    // a bet bigger than the stack, sent straight to the server (past the client's own check): refused there
    await a.evaluate(() => (window as any).__wt.net.table('act', { a: 'put', b: { red: 5_000_000 } }));
    await a.waitForTimeout(800);
    expect(Object.keys((await view(a))!.bets[va.me] ?? {})).toEqual([]);
    expect((await view(a))!.seats[va.me].stack).toBe(10_000);

    // honest bets: A CR 5 on red, B CR 2 on black; both press Spin
    const rd0 = va.rd;
    await a.evaluate(() => (window as any).__roulette.place({ red: 500 }, true));
    await b.evaluate(() => (window as any).__roulette.place({ black: 200 }, true));
    await expect.poll(async () => (await view(b))!.bets[va.me]?.red, { timeout: 5000 }).toBe(500);   // B sees A's chips
    await a.evaluate(() => (window as any).__wt.net.table('act', { a: 'go' }));
    await b.evaluate(() => (window as any).__wt.net.table('act', { a: 'go' }));
    await expect.poll(async () => { const v = (await view(a))!; return v.ph === "res" && v.rd === rd0 ? v.res!.n : -1; }, { timeout: 40_000, intervals: [200] }).toBeGreaterThanOrEqual(0);
    await shot(a, 'roulette-result-a');
    const ra = (await view(a))!, rb = (await view(b))!;
    expect(rb.res?.n).toBe(ra.res!.n);   // one wheel, one number, the same on both screens
    // the stacks moved by exactly what the result says, on both screens
    const want = 10_000 - 500 + ra.res!.ret[va.me]!;
    expect(ra.seats[va.me].stack).toBe(want);
    await expect.poll(async () => (await view(b))!.seats[va.me]?.stack).toBe(want);

    // A stands up: back in town, and the account holds exactly the stack the server had
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(async () => { const c = await api(a, 'cz'); return c.ok && !c.v.table ? c.v.credits : -1; }, { timeout: 15_000 }).toBe(want);
    // B is still dealt to after A goes: A's seat empties on B's screen
    await expect.poll(async () => (await view(b))!.seats[va.me], { timeout: 10_000 }).toBeNull();
    await b.evaluate(() => (window as any).__wt.games.leave());
    const backB = 10_000 - 200 + rb.res!.ret[vb.me]!;
    await expect.poll(async () => { const c = await api(b, 'cz'); return c.ok && !c.v.table ? c.v.credits : -1; }, { timeout: 15_000 }).toBe(backB);
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('blackjack "Play solo": the server deals it, so a lost bet stays lost when I stand up', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    const ua = await signUp(a);
    await expect.poll(async () => (await admin(a, ['login', 'test-admin-pw'])).ok, { timeout: 20_000, intervals: [2000] }).toBe(true);
    expect((await admin(a, ['wobux', { u: ua, n: 500 }])).note).toMatch(/^Gave 500 Wobux/);
    expect(await api(a, 'czx', { dir: 'in', n: 100 })).toMatchObject({ ok: true });

    // the lobby's Play solo, with no bots: the table opens on the server and I'm dealt by it, not by this browser
    await a.evaluate(() => (window as any).__wt.games.playSolo('blackjack', { bots: 0 }, {}));
    await a.waitForFunction(() => { const m = (window as any).__blackjack; return !!m?.P && m.mySeat >= 0; }, null, { timeout: 20_000 });
    expect(await a.evaluate(() => (window as any).__blackjack.link.online)).toBe(true);
    expect((await api(a, 'cz')).v.table).toBe('blackjack');

    // bet CR 5: it comes off what the server holds for me
    await a.evaluate(() => (window as any).__wt.net.table('act', { k: 'bet', c: 500 }));
    await expect.poll(() => a.evaluate(() => { const b = (window as any).__blackjack; return b.P.s[b.mySeat]?.stack; }), { timeout: 10_000 }).toBe(9_500);

    // stand up with the hand still out (the bet is lost): the account gets back CR 95, not the CR 100 I sat down with
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(async () => { const c = await api(a, 'cz'); return c.ok && !c.v.table ? c.v.credits : -1; }, { timeout: 15_000 }).toBe(9_500);
    expect(errorsOf(a)).toEqual([]);
});

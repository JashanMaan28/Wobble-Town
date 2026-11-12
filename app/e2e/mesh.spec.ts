// The mesh in real browsers with real WebRTC, no server: each page is one player, and a
// BroadcastChannel carries what the server would (`sig` and `rel`). See e2e/harness/net/mesh.ts.
import { expect, test, type Browser, type Page } from '@playwright/test';

type H = {
    me: string;
    got: { from: string; json?: unknown; bin?: number[] }[];
    states: Record<string, string>;
    stats: { sig: number; rel: number; relBytes: number; maxRel: number };
    start(): void;
    ready(): Promise<void>;
    links(): Record<string, string>;
    send(data: unknown, to?: string | string[], reliable?: boolean): void;
    sendBin(bytes: number[], to?: string | string[], reliable?: boolean): void;
    sendBigBin(n: number, to?: string): void;
    ping(id: string): number;
    kill(): void;
};
declare const H: H;

let run = 0;

/** open one page per player (all in one browser context, so they share the BroadcastChannel) */
async function room(browser: Browser, ids: string[], fail: string[] = []): Promise<Record<string, Page>> {
    const ctx = await browser.newContext();
    const r = `r${Date.now()}-${run++}`;
    const pages: Record<string, Page> = {};
    for (const id of ids) {
        const page = await ctx.newPage();
        page.on('pageerror', e => console.log(`[${id}] pageerror`, e.message));
        await page.goto(`/e2e/harness/net/mesh.html?me=${id}&peers=${ids.join(',')}&run=${r}${fail.includes(id) ? '&fail=1' : ''}`);
        await page.waitForFunction(() => typeof (window as unknown as { H?: unknown }).H === 'object');
        pages[id] = page;
    }
    for (const id of ids) await pages[id]!.evaluate(() => H.start());
    return pages;
}

const links = (p: Page) => p.evaluate(() => H.links());
const got = (p: Page) => p.evaluate(() => H.got);
const json = <T>(g: { json?: unknown }) => g.json as T | undefined;

test('direct links come up and carry reliable, unreliable, binary and big messages', async ({ browser }) => {
    const p = await room(browser, ['aa', 'bb', 'cc']);
    for (const page of Object.values(p)) await page.evaluate(() => H.ready());
    await expect.poll(() => links(p.aa!)).toEqual({ bb: 'direct', cc: 'direct' });
    await expect.poll(() => links(p.bb!)).toEqual({ aa: 'direct', cc: 'direct' });
    await expect.poll(() => links(p.cc!)).toEqual({ aa: 'direct', bb: 'direct' });

    await p.aa!.evaluate(() => {
        for (let i = 0; i < 50; i++) H.send({ n: i });
        H.send({ pos: 1 }, undefined, false);
        H.sendBin([1, 2, 3, 250, 0], 'bb');
        H.sendBin([9, 9], 'cc', false);
    });
    await expect.poll(async () => (await got(p.bb!)).length).toBe(52);
    const bb = await got(p.bb!);
    expect(bb.filter(g => json<{ n?: number }>(g)?.n !== undefined).map(g => json<{ n: number }>(g)!.n)).toEqual([...Array(50).keys()]);
    expect(bb.some(g => json<{ pos?: number }>(g)?.pos === 1)).toBe(true);
    expect(bb.some(g => g.bin?.join() === '1,2,3,250,0')).toBe(true);
    await expect.poll(async () => (await got(p.cc!)).some(g => g.bin?.join() === '9,9')).toBe(true);

    // a watcher's snapshot: far bigger than one data channel message
    const big = { snap: 'x'.repeat(200_000), list: Array.from({ length: 2000 }, (_, i) => ({ i, s: 'é"\\\u{1F600}' })) };
    await p.cc!.evaluate(b => { H.send(b, 'aa'); H.sendBigBin(100_000, 'aa'); }, big);
    await expect.poll(async () => (await got(p.aa!)).filter(g => g.from === 'cc').length, { timeout: 15000 }).toBe(2);
    const fromCc = (await got(p.aa!)).filter(g => g.from === 'cc');
    expect(fromCc[0]!.json).toEqual(big);
    expect(fromCc[1]!.bin!.length).toBe(100_000);
    expect(fromCc[1]!.bin!.every((v, i) => v === ((i * 31) & 255))).toBe(true);

    // nothing went through the pretend server but signaling
    for (const page of Object.values(p)) expect((await page.evaluate(() => H.stats)).rel).toBe(0);
    await expect.poll(() => p.aa!.evaluate(() => H.ping('bb')), { timeout: 5000 }).toBeGreaterThan(0);
    await p.aa!.context().close();
});

test('with WebRTC failing, links fall back to relay and still deliver', async ({ browser }) => {
    const p = await room(browser, ['aa', 'bb', 'cc'], ['cc']);
    const t0 = Date.now();
    await p.cc!.evaluate(() => H.ready());
    const waited = Date.now() - t0;
    expect(waited).toBeGreaterThan(3000);
    expect(waited).toBeLessThan(9000);
    expect(await links(p.cc!)).toEqual({ aa: 'relay', bb: 'relay' });
    await expect.poll(() => links(p.aa!)).toEqual({ bb: 'direct', cc: 'relay' });

    const before = (await p.cc!.evaluate(() => H.stats)).rel;
    await p.cc!.evaluate(() => {
        H.send({ hello: 'everyone' });                 // two relay peers, two messages: one `rel`
        H.sendBin([4, 5, 6]);
        for (let i = 0; i < 40; i++) H.send({ x: i }, undefined, false);
    });
    await expect.poll(async () => (await got(p.aa!)).some(g => g.bin?.join() === '4,5,6')).toBe(true);
    await expect.poll(async () => (await got(p.bb!)).some(g => json<{ hello?: string }>(g)?.hello === 'everyone')).toBe(true);
    await p.cc!.waitForTimeout(300);
    const st = await p.cc!.evaluate(() => H.stats);
    // the two reliable sends went together; 40 unreliable sends in one moment became one or two
    expect(st.rel - before).toBeLessThanOrEqual(3);
    const xs = (await got(p.bb!)).filter(g => json<{ x?: number }>(g)?.x !== undefined).map(g => json<{ x: number }>(g)!.x);
    expect(xs.at(-1)).toBe(39);
    expect(xs.length).toBeLessThanOrEqual(2);

    // a big reliable message over the relay arrives whole, in pieces the server would take
    const big = { snap: 'z'.repeat(60_000) };
    await p.cc!.evaluate(b => { H.send(b, 'aa'); H.sendBigBin(30_000, 'aa'); }, big);
    await expect.poll(async () => (await got(p.aa!)).filter(g => g.from === 'cc' && (g.bin?.length === 30_000 || json<{ snap?: string }>(g)?.snap === big.snap)).length).toBe(2);
    expect((await p.cc!.evaluate(() => H.stats)).maxRel).toBeLessThan(16 * 1024);
    // and the reply comes back the same way
    await p.aa!.evaluate(() => H.send({ back: true }, 'cc'));
    await expect.poll(async () => (await got(p.cc!)).some(g => json<{ back?: boolean }>(g)?.back === true)).toBe(true);
    await p.aa!.context().close();
});

test('a direct link that dies falls back to relay and keeps delivering in order', async ({ browser }) => {
    const p = await room(browser, ['aa', 'bb']);
    await expect.poll(() => links(p.aa!)).toEqual({ bb: 'direct' });
    await p.aa!.evaluate(() => H.send({ n: 0 }));
    await expect.poll(async () => (await got(p.bb!)).length).toBe(1);
    await p.aa!.evaluate(() => { H.kill(); for (let i = 1; i <= 5; i++) H.send({ n: i }); });
    await expect.poll(() => links(p.aa!), { timeout: 8000 }).toEqual({ bb: 'relay' });
    await expect.poll(() => links(p.bb!), { timeout: 8000 }).toEqual({ aa: 'relay' });
    await p.aa!.evaluate(() => H.send({ n: 6 }));
    await expect.poll(async () => (await got(p.bb!)).map(g => json<{ n: number }>(g)!.n)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // a new connection comes up a few seconds later, and the order still holds
    await expect.poll(() => links(p.bb!), { timeout: 20000 }).toEqual({ aa: 'direct' });
    await expect.poll(() => links(p.aa!), { timeout: 5000 }).toEqual({ bb: 'direct' });
    await p.aa!.evaluate(() => { for (let i = 7; i <= 9; i++) H.send({ n: i }); });
    await expect.poll(async () => (await got(p.bb!)).map(g => json<{ n: number }>(g)!.n)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect((await p.aa!.evaluate(() => H.stats)).rel).toBeGreaterThan(0);
    await p.aa!.context().close();
});

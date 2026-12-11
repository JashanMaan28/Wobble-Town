// The whole thing together: two browsers, the real Worker + Durable Object + D1, the real client.
import { expect, test, type Browser, type Page } from '@playwright/test';

async function open(browser: Browser): Promise<Page> {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as any).errors = errors;
    await page.goto('/?autoplay');
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    return page;
}

const remoteOf = (page: Page, id: string) => page.evaluate((id) => {
    const r = (window as any).__wt.town.remotes.list.get(id);
    return r ? { x: r.ch.x, z: r.ch.z, name: r.ch.name, visible: r.ch.av.root.visible } : null;
}, id);

test('two players see each other walk, chat and change zone', async ({ browser }) => {
    const a = await open(browser), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string);
    const idB = await b.evaluate(() => (window as any).__wt.net.id as string);

    // each has the other in the player list and as a character in town
    await a.waitForFunction((id) => (window as any).__wt.net.players.has(id) && (window as any).__wt.town.remotes.list.has(id), idB);
    await b.waitForFunction((id) => (window as any).__wt.net.players.has(id) && (window as any).__wt.town.remotes.list.has(id), idA);
    expect((await remoteOf(b, idA))!.name).toMatch(/^Wobbler\d{4}$/);

    // A walks somewhere else: B sees A's character arrive there
    await a.evaluate(() => (window as any).__wt.town.teleport(40, 0.5, 30));
    await a.bringToFront();
    await a.keyboard.down('KeyW'); await a.waitForTimeout(1200); await a.keyboard.up('KeyW');
    const at = await a.evaluate(() => { const me = (window as any).__wt.me; return { x: me.x, z: me.z }; });
    await expect.poll(async () => { const r = await remoteOf(b, idA); return r ? Math.hypot(r.x - at.x, r.z - at.z) : 999; }, { timeout: 8000 }).toBeLessThan(1.5);

    // with accounts, chat reaches the other player
    const name = 'e2e_' + Math.random().toString(36).slice(2, 8);
    const err = await a.evaluate((u) => (window as any).__wt.net.accounts.signup(u, 'secret-pw-1', undefined, true), name);
    expect(err).toBe('');
    await a.waitForFunction((u) => (window as any).__wt.net.status === 'on' && (window as any).__wt.net.you?.acct === u, name, { timeout: 15_000 });
    const idA2 = await a.evaluate(() => (window as any).__wt.net.id as string);
    expect(idA2).not.toBe(idA);
    await b.waitForFunction((id) => (window as any).__wt.town.remotes.list.has(id), idA2);
    await b.evaluate(() => { const w = (window as any).__wt; w.heard = []; w.net.on('chat', (from: string, text: string) => w.heard.push([from, text])); });
    await a.evaluate(() => (window as any).__wt.town.say('hello from A'));
    await expect.poll(() => b.evaluate(() => (window as any).__wt.heard)).toEqual([[idA2, 'hello from A']]);
    await expect.poll(async () => (await remoteOf(b, idA2))?.name).toBe(name);

    // A goes into a minigame zone: hidden in town for B; back in town: visible again
    await a.evaluate(() => (window as any).__wt.net.setZone('kart'));
    await expect.poll(async () => (await remoteOf(b, idA2))?.visible).toBe(false);
    await a.evaluate(() => { const w = (window as any).__wt; w.net.setZone('town'); w.town.remotes.resend(); });
    await expect.poll(async () => (await remoteOf(b, idA2))?.visible).toBe(true);

    // a room, and a direct peer-to-peer link between the two browsers
    await a.evaluate(() => (window as any).__wt.net.rooms.join('kart', 'new'));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'kart');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('kart', room), room);
    await b.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await b.evaluate(() => { const w = (window as any).__wt; w.got = []; w.net.rooms.mesh.on('message', (from: string, d: unknown) => w.got.push([from, d])); });
    await a.waitForFunction((id) => (window as any).__wt.net.rooms.mesh?.links.get(id) === 'direct', idB, { timeout: 20_000 });
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.send({ hi: 1 }));
    await expect.poll(() => b.evaluate(() => (window as any).__wt.got)).toEqual([[idA2, { hi: 1 }]]);

    // B leaves the page: A sees them go
    await b.context().close();
    await a.waitForFunction((id) => !(window as any).__wt.net.players.has(id), idB, { timeout: 10_000 });
    expect((a as any).errors).toEqual([]);
});

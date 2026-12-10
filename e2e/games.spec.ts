// The minigame framework end to end with a tiny test game (e2e/harness/games/walkabout.ts):
// solo play, an online match between two browsers over the real server, the sim ending it.
import { expect, test, type Browser, type Page } from '@playwright/test';

async function open(browser: Browser): Promise<Page> {
    const page = await (await browser.newContext()).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as any).errors = errors;
    await page.goto('/?autoplay');
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    // register the test game in place of a real one (only in this page)
    await page.evaluate(async () => {
        const [{ def }, reg, store] = await Promise.all([
            import('/e2e/harness/games/walkabout.ts' as string), import('/src/client/games/registry.ts' as string), import('/src/client/state/game.ts' as string),
        ]);
        reg.GAME_DEFS.smash = def;
        (window as any).__game = store.gameStore;
    });
    return page;
}
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });

test('solo: play alone, walk to the finish, come back to town', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.games.playSolo('smash', { size: 3 }));
    await expect.poll(() => phase(a)).toBe('playing');
    expect(await inTown(a)).toBe(false);
    expect(await a.evaluate(() => (window as any).__match.chars.size)).toBe(3);
    await a.evaluate(() => { const m = (window as any).__match; m.me.place(25, 0.5, 0, 0); });
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect((a as any).errors).toEqual([]);
});

test('online: host starts, both play, positions cross the mesh, the sim ends it, both return to the lobby', async ({ browser }) => {
    const a = await open(browser), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('smash', 'new', { colour: 'blue' }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'smash');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('smash', room), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());

    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a)).toBe('playing');
    await expect.poll(() => phase(b)).toBe('playing');
    expect(await inTown(b)).toBe(false);
    expect(await b.evaluate(() => [...(window as any).__match.chars.keys()])).toEqual([idA, idB]);
    // both are out of the town zone for everyone else
    await expect.poll(() => b.evaluate((id) => (window as any).__wt.net.players.get(id)?.zone, idA)).toBe('smash');

    // A moves: B sees A's character there
    await a.evaluate(() => (window as any).__match.me.place(10, 0.5, 3, 0));
    await expect.poll(() => b.evaluate((id) => Math.round((window as any).__match.chars.get(id).x), idA), { timeout: 8000 }).toBe(10);

    // whoever is the sim ends it when someone crosses the line
    await b.evaluate(() => (window as any).__match.me.place(25, 0.5, 6, 0));
    await expect.poll(() => phase(a), { timeout: 8000 }).toBe('town');
    await expect.poll(() => phase(b)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    await expect.poll(() => a.evaluate((id) => (window as any).__wt.net.players.get(id)?.zone, idB)).toBe('town');

    // second match, and this time B walks away mid-game: A is told and plays on
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(b)).toBe('playing');
    await b.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(b)).toBe('town');
    await expect.poll(() => a.evaluate(() => (window as any).__match.left)).toEqual([idB]);
    expect(await phase(a)).toBe('playing');
    expect((a as any).errors).toEqual([]);
    expect((b as any).errors).toEqual([]);
});

// Wobble Bluff end to end: the Bluff chairs open the game and seat you; a solo game against bots (turns played
// with real keys and clicks, a bluff called, a round ending, the game finishing and you standing up back in town);
// two browsers online (each only ever gets their own hand, plays and calls agree on both screens, the game ends for
// both); the sim leaving mid-game while the game goes on; a third browser watching (the table, never a hand); someone
// walking past seeing the table; low
// quality; a touch phone in landscape and portrait.
// Driven through window.__wt (and the match's own window.__cards), with real keys, clicks and taps where it matters.
// CARDS_SHOTS=<folder> saves screenshots along the way.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CSY, SEATS } from '../src/client/games/cards/consts';

const SHOTS = process.env.CARDS_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}, query = '?autoplay'): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a game
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    // games still being written elsewhere can't break the app for this test: a def.ts that doesn't compile yet is left out
    await page.route(/\/src\/client\/games\/[a-z]+\/def\.ts/, async (r) => {
        const res = await r.fetch();
        if (res.status() >= 400) await r.fulfill({ contentType: 'text/javascript', body: 'export const def = undefined;' }); else await r.fulfill({ response: res });
    });
    await page.goto('/' + query);
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
/** the public table as this screen sees it */
const pub = (p: Page) => p.evaluate(() => { const P = (window as any).__cards?.P; return P ? { ph: P.ph as string, rd: P.rd as number, turn: P.turn as number, pile: P.pile as number, v: P.v as number, last: P.last as { s: number; n: number } | null, pl: P.pl.map((q: any) => q && { n: q.n, out: q.out, left: q.left, dk: q.dk, id: q.id }), win: P.win as number } : null; });
const tablePh = (p: Page) => pub(p).then((s) => s?.ph);
const mySeat = (p: Page) => p.evaluate(() => (window as any).__cards.mySeat as number);
const myHand = (p: Page) => p.evaluate(() => (window as any).__cards.hand.slice() as number[]);
const press = async (p: Page, key: string) => { await p.keyboard.down(key); await p.waitForTimeout(60); await p.keyboard.up(key); await p.waitForTimeout(40); };
/** wait until it's this seat's turn */
const waitTurn = (p: Page, seat: number, timeout = 30_000) => expect.poll(async () => { const s = await pub(p); return s?.ph === 'turn' && s.turn === seat; }, { timeout }).toBe(true);

async function solo(p: Page, cfg: Record<string, unknown> = { bots: 3 }): Promise<void> {
    await p.evaluate((c) => (window as any).__wt.games.playSolo('cards', c), cfg as any);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => tablePh(p), { timeout: 10_000 }).toBe('turn');
}

test.describe.configure({ mode: 'serial' });

test('town: the Bluff chairs open Wobble Bluff and seat you in the chair you picked', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    // walk up to the teal chair (east side)
    const teal = SEATS[1]!;
    await a.evaluate(({ seat, floor }) => (window as any).__wt.town.teleport(seat.x + 2.9, floor, seat.z + 2, seat.yaw), { seat: teal, floor: CSY });
    await a.waitForTimeout(600);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Wobble Bluff');
    await expect(a.locator('.wt-prompt')).toContainText('Sit & play');
    await shot(a, 'cafe-prompt');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('cards');
    await a.locator('#lbSolo').click();
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    expect(await mySeat(a)).toBe(1);
    expect(await a.evaluate((seat) => { const { me } = (window as any).__wt.town; return !!me.seat && Math.abs(me.x - seat.x) < 0.1 && Math.abs(me.z - seat.z) < 0.1; }, teal)).toBe(true);
    await expect(a.locator('.cards-dock')).toBeVisible();
    await expect.poll(() => tablePh(a), { timeout: 10_000 }).toBe('turn');
    await a.waitForTimeout(1500);
    await shot(a, 'cafe-seated');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(await a.evaluate(() => !(window as any).__wt.town.me.seat)).toBe(true);
    // the Bluff table from the casino floor
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(212, 0.5, -36, Math.PI); w.town.rig.yaw = 0; w.town.rig.pitch = 0.32; w.town.rig.distT = 26; w.town.rig.snap?.(); });
    await a.waitForTimeout(900);
    await shot(a, 'cafe-street');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: turns with keys and clicks, a bluff called, a round ends, the game finishes and you stand up in town', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await open(browser);
    await solo(a, { bots: 3 });
    const me = await mySeat(a);
    const s0 = await pub(a);
    expect(s0!.pl.filter((q: any) => q).length).toBe(4);
    expect(s0!.pl.every((q: any) => q.n === 5)).toBe(true);
    expect(await myHand(a)).toHaveLength(5);
    await expect(a.locator('.cards-hand .cards-card')).toHaveCount(5);
    await expect(a.locator('.cards-tag')).toHaveCount(3);
    // my turn: pick a card with the keyboard and play it with Enter
    await waitTurn(a, me, 40_000);
    await shot(a, 'solo-my-turn');
    const pile0 = (await pub(a))!.pile;
    await press(a, 'Digit1');
    await expect(a.locator('.cards-card.is-on')).toHaveCount(1);
    await expect(a.locator('#cardsPlay')).toBeEnabled();
    await shot(a, 'solo-picked');
    await press(a, 'Enter');
    await expect.poll(async () => (await pub(a))!.pile).toBeGreaterThan(pile0);
    expect((await myHand(a)).length).toBe(4);
    // keep playing (now with the mouse) until it's my turn after someone else played: then call BLUFF with B
    let called = false;
    for (let i = 0; i < 12 && !called; i++) {
        await expect.poll(async () => { const s = await pub(a); return s && (s.ph === 'turn' && s.turn === me || s.ph === 'reveal'); }, { timeout: 40_000 }).toBe(true);
        const s = (await pub(a))!;
        if (s.ph === 'reveal') { await expect.poll(() => tablePh(a), { timeout: 20_000 }).toBe('turn'); continue; }
        if (s.last && s.last.s !== me) {
            await shot(a, 'solo-before-call');
            await press(a, 'KeyB');
            called = true;
        } else {
            await a.locator('.cards-hand .cards-card').first().click();
            await expect(a.locator('#cardsPlay')).toBeEnabled();
            await a.locator('#cardsPlay').click();
            await expect.poll(async () => { const t = await pub(a); return t!.v > s.v; }).toBe(true);
        }
    }
    expect(called).toBe(true);
    const rd = (await pub(a))!.rd;
    await expect.poll(() => tablePh(a)).toBe('reveal');
    await expect(a.locator('.cards-banner')).toContainText('BLUFF');
    await a.waitForTimeout(1600);
    await shot(a, 'solo-bluff-reveal');
    await expect.poll(() => tablePh(a), { timeout: 10_000 }).toBe('spin');
    await expect(a.locator('.cards-dial')).toBeVisible();
    await a.waitForTimeout(1500);
    await shot(a, 'solo-dial');
    // the dial lands, then the round is over and a new one is dealt (or the game ended)
    await expect.poll(async () => { const s = await pub(a); return s!.rd > rd || s!.ph === 'over' || s!.ph === 'res'; }, { timeout: 20_000 }).toBe(true);
    // the end: two bots get up, then the next wrong guess is a sure SPLAT
    await a.evaluate((me) => { const T = (window as any).__cards.T; const bots = T.players.filter((p: any) => p.bot && !p.out); for (const b of bots.slice(0, -1)) T.leave(b.s); for (const p of T.players) p.dk = 5; void me; }, me);
    for (let i = 0; i < 20; i++) {
        const s = (await pub(a))!;
        if (s.ph === 'over' || s.ph === 'res') break;
        if (s.ph === 'turn' && s.turn === me) { if (s.last && s.last.s !== me) await press(a, 'KeyB'); else { await press(a, 'Digit1'); await press(a, 'Enter'); } }
        await a.waitForTimeout(700);
    }
    await expect.poll(() => tablePh(a), { timeout: 40_000 }).toBe('over');
    await expect(a.locator('.cards-banner')).toContainText(/WIN|GAME OVER/);
    await a.waitForTimeout(800);
    await shot(a, 'solo-over');
    await expect(a.locator('.cards-res')).toBeVisible({ timeout: 10_000 });
    await expect(a.locator('.cards-res .cards-row')).toHaveCount(4);
    await shot(a, 'solo-results');
    // stand up: back in town, on my feet behind the chair
    await a.locator('#cardsAlt').click();
    await expect.poll(() => phase(a)).toBe('town');
    const after = await a.evaluate(() => { const w = (window as any).__wt; return { seat: !!w.town.me.seat, x: w.town.me.x, z: w.town.me.z }; });
    expect(after.seat).toBe(false);
    expect(Math.hypot(after.x - 212, after.z + 63)).toBeGreaterThan(5);
    await expect(a.locator('.cards-hud')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

/** record every match message this page receives (to check nobody ever gets someone else's hand) */
const spy = (p: Page) => p.evaluate(() => { const w = window as any; w.__got = []; w.__wt.net.rooms.mesh.on('message', (from: string, d: any) => w.__got.push({ from, d: d instanceof Uint8Array ? null : JSON.parse(JSON.stringify(d)) })); });
const got = (p: Page) => p.evaluate(() => (window as any).__got as { from: string; d: any }[]);
/** count what this page sends over the mesh */
const countSends = (p: Page) => p.evaluate(() => { const w = window as any, m = w.__wt.net.rooms.mesh; w.__sent = 0; const s = m.send.bind(m); m.send = (...x: unknown[]) => { w.__sent++; return s(...x); }; });

async function onlineGame(browser: Browser, bots: number, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('cards', 'new', {}));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'cards');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    expect(room).toBe('main');   // one shared table for everyone
    await a.evaluate((n) => (window as any).__wt.net.rooms.setCfg({ bots: n }), bots);
    await b.evaluate(() => (window as any).__wt.net.rooms.join('cards', 'new', {}));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await spy(a); await spy(b);
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    for (const p of [a, b]) await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    for (const p of [a, b]) await expect.poll(() => tablePh(p), { timeout: 15_000 }).toBe('turn');
    return { a, b, idA, idB, room };
}
/** [the page whose game is the sim right now, the other one] */
async function simOf(a: Page, b: Page): Promise<[Page, Page]> {
    const s = await a.evaluate(() => !!(window as any).__cards.T);
    return s ? [a, b] : [b, a];
}
/** whoever's turn it is among these pages plays one card (or calls, if `call` and they can) with real keys */
async function humanMove(pages: Page[], call: boolean): Promise<Page | null> {
    for (const p of pages) {
        const s = await pub(p), me = await mySeat(p);
        if (!s || s.ph !== 'turn' || s.turn !== me || s.pl[me]?.out) continue;
        if (call && s.last && s.last.s !== me) await press(p, 'KeyB');
        else { await press(p, 'Digit1'); await press(p, 'Enter'); }
        return p;
    }
    return null;
}
const same = async (a: Page, b: Page) => JSON.stringify(await pub(a)) === JSON.stringify(await pub(b));

test('online: each player only ever gets their own hand; plays and calls agree on both screens; the game ends for both', async ({ browser }) => {
    test.setTimeout(240_000);
    const { a, b, idA, idB } = await onlineGame(browser, 1);
    const [sim, other] = await simOf(a, b);
    const simId = sim === a ? idA : idB;
    // the same table on both screens: 2 people and a bot
    const sa = (await pub(a))!, sb = (await pub(b))!;
    expect(sa.pl.map((q: any) => q?.id ?? null)).toEqual(sb.pl.map((q: any) => q?.id ?? null));
    expect(sa.pl.filter((q: any) => q).map((q: any) => q.id).sort()).toEqual([idA, idB, 'bot1'].sort());
    const seatA = await mySeat(a), seatB = await mySeat(b);
    expect(seatA).not.toBe(seatB);
    expect(await myHand(a)).toHaveLength(5); expect(await myHand(b)).toHaveLength(5);
    // the other player's hand: what they hold is what the sim holds for them, and it's in no message to me
    const otherSeat = await mySeat(other), otherHand = await myHand(other);
    expect(await sim.evaluate((s) => (window as any).__cards.T.d.pl[s].hand.slice(), otherSeat)).toEqual(otherHand);
    await shot(a, 'online-a'); await shot(b, 'online-b');
    // play on with real keys on whichever screen's turn it is; both screens agree after every move; until a BLUFF call
    let called = false;
    for (let i = 0; i < 60 && !called; i++) {
        const s = (await pub(a))!;
        if (s.ph === 'reveal' || s.ph === 'spin') { called = true; break; }
        const v = s.v;
        const who = await humanMove([a, b], true);
        if (!who) { await a.waitForTimeout(400); continue; }
        await expect.poll(async () => (await pub(a))!.v, { timeout: 10_000 }).toBeGreaterThan(v);
        await expect.poll(() => same(a, b), { timeout: 5000 }).toBe(true);
        if ((await pub(a))!.ph === 'reveal') called = true;
    }
    expect(called).toBe(true);
    await expect.poll(() => same(a, b), { timeout: 5000 }).toBe(true);
    await expect(a.locator('.cards-banner')).toBeVisible({ timeout: 10_000 });
    await expect(b.locator('.cards-banner')).toBeVisible({ timeout: 10_000 });
    await expect(a.locator('.cards-log')).toContainText('BLUFF');
    await expect(b.locator('.cards-log')).toContainText('BLUFF');
    await shot(b, 'online-call');
    // nobody ever got anyone else's cards: hands come only from the sim, only to their owner; the public news has none
    expect((await got(sim)).some((m) => m.d?.k === 'h')).toBe(false);
    const hs = (await got(other)).filter((m) => m.d?.k === 'h');
    expect(hs.length).toBeGreaterThan(0);
    expect(hs.every((m) => m.from === simId)).toBe(true);
    for (const p of [a, b]) {
        const l = await got(p);
        expect(l.filter((m) => m.d?.k === 's').every((m) => !/"(hand|cards)"/.test(JSON.stringify(m.d)))).toBe(true);
    }
    // the sim's own hand never appears in anything the other player received
    const simHand = await myHand(sim);
    expect((await got(other)).filter((m) => m.d?.k === 'h').some((m) => JSON.stringify(m.d.h) === JSON.stringify(simHand) && simHand.length > 1)).toBe(false);
    // the end: everyone's next wrong guess is a sure SPLAT; play until somebody wins
    await sim.evaluate(() => { const T = (window as any).__cards.T; for (const p of T.players) p.dk = 5; });
    for (let i = 0; i < 150; i++) {
        const s = (await pub(a))!;
        if (s.ph === 'over' || s.ph === 'res') break;
        await humanMove([a, b], true);
        await a.waitForTimeout(500);
    }
    await expect.poll(() => tablePh(a), { timeout: 60_000 }).toMatch(/over|res/);
    await expect(a.locator('.cards-res')).toBeVisible({ timeout: 15_000 });
    await expect(b.locator('.cards-res')).toBeVisible({ timeout: 15_000 });
    const rows = (p: Page) => p.locator('.cards-res .cards-rname').allInnerTexts().then((x) => x.map((t) => t.replace(' (you)', '')));
    expect(await rows(a)).toEqual(await rows(b));
    await expect(other.locator('#cardsMain')).toContainText(/Stand up \(\d+\)/);
    await shot(a, 'online-results-a'); await shot(b, 'online-results-b');
    // the sim closes the table: both back in town, the room back in its lobby
    await sim.locator('#cardsMain').click();
    await expect.poll(() => phase(a), { timeout: 10_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 10_000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    for (const p of [a, b]) expect(await p.evaluate(() => !(window as any).__wt.town.me.seat)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
    // leave the one shared room empty for the next test
    for (const p of [a, b]) await p.context().close();
});

test('online: a watcher sees the table but no hands; the sim leaves mid-game and the game goes on', async ({ browser }) => {
    test.setTimeout(240_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B (the table itself is on no one's clock)
    const { a, b, idA, idB } = await onlineGame(browser, 2, TEN_MINUTES);
    // a third browser watches
    const c = await open(browser);
    await c.evaluate(() => (window as any).__wt.net.rooms.watch('cards'));
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    await spy(c); await countSends(c);
    expect(await c.evaluate(() => (window as any).__cards.watching)).toBe(true);
    await expect.poll(() => tablePh(c), { timeout: 10_000 }).toBe('turn');
    await expect(c.locator('.cards-watch')).toBeVisible();
    await expect(c.locator('.cards-hand')).toHaveCount(0);
    await expect(c.locator('.cards-tag')).toHaveCount(4);
    // the watcher's table matches the players'
    await humanMove([a, b], false);
    await expect.poll(() => same(a, c), { timeout: 8000 }).toBe(true);
    await c.waitForTimeout(1200);
    await shot(c, 'watch');
    // someone walking past (not in the room) sees the game too: the bots in their chairs, the cards on the table
    const d = await open(browser);
    await d.evaluate(() => { const w = (window as any).__wt; w.town.teleport(212, 0.5, -45, Math.PI); w.town.rig.yaw = 0; w.town.rig.pitch = 0.45; w.town.rig.distT = 14; });
    const busy = () => d.evaluate(async () => (await import('/src/client/games/cards/spot.ts' as string)).CAFE.busy.filter(Boolean).length as number);
    await expect.poll(busy, { timeout: 20_000 }).toBe(4);
    expect(await d.evaluate(async () => (await import('/src/client/games/cards/spot.ts' as string)).CAFE.seats.filter((x: any) => x.by).length)).toBeGreaterThanOrEqual(2);
    await d.waitForTimeout(800);
    await shot(d, 'passerby');
    const [sim, stayer] = await simOf(a, b);
    expect(sim === a, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(true);
    const simId = sim === a ? idA : idB, stayerId = sim === a ? idB : idA;
    // the sim is jellied (out for the game) while the round goes on, then walks away: the round carries on under the other player
    await expect.poll(async () => { const s = await pub(sim); return s!.ph === 'turn' && s!.turn !== (await mySeat(sim)); }, { timeout: 30_000 }).toBe(true);
    await sim.evaluate(() => { const m = (window as any).__cards, T = m.T, p = T.d.pl[m.mySeat]; p.out = 1; p.hand = []; T.d.order.push(p.nm); T.dirty = true; });
    await expect.poll(async () => (await pub(stayer))!.pl[await mySeat(sim)].out, { timeout: 5000 }).toBe(1);
    const before = (await pub(stayer))!;
    const myCards = await myHand(stayer);
    await sim.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(sim)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => !!(window as any).__cards.T), { timeout: 8000 }).toBe(true);
    // the same round, the same claims, my own cards still mine
    const after = (await pub(stayer))!;
    expect(after.rd).toBe(before.rd);
    expect(after.pl.map((q: any) => q?.dk)).toEqual(before.pl.map((q: any) => q?.dk));
    expect(await myHand(stayer)).toEqual(myCards);
    expect(await stayer.evaluate(() => { const T = (window as any).__cards.T; return T.d.pile.reduce((a: number, q: any) => a + q.cards.length, 0); })).toBe(before.pile);
    await expect(stayer.locator('.cards-log')).toContainText('dealing now');
    // the game goes on: turns move, the watcher follows the new sim
    const v0 = (await pub(c))!.v;
    for (let i = 0; i < 20; i++) { await humanMove([stayer], true); await stayer.waitForTimeout(500); if ((await pub(c))!.v > v0 + 2) break; }
    await expect.poll(async () => (await pub(c))!.v, { timeout: 15_000 }).toBeGreaterThan(v0 + 1);
    await expect.poll(() => same(stayer, c), { timeout: 8000 }).toBe(true);
    await shot(c, 'watch-after-sim-left');
    // the watcher never got a hand and never sent anything
    expect((await got(c)).some((m) => m.d?.k === 'h')).toBe(false);
    expect(await c.evaluate(() => (window as any).__cards.hand.length)).toBe(0);
    expect(await c.evaluate(() => (window as any).__sent)).toBe(0);
    void simId;
    // the watcher stops watching
    await c.locator('#cardsLeaveWatch').click();
    await expect.poll(() => phase(c)).toBe('town');
    for (const p of [a, b, c, d]) expect(errorsOf(p)).toEqual([]);
    for (const p of [a, b, c, d]) await p.context().close();
});

test('low quality: the table plays the same, with less around it', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await a.waitForTimeout(300);
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await solo(a, { bots: 2 });
    const me = await mySeat(a);
    await waitTurn(a, me, 40_000);
    const pile = (await pub(a))!.pile;
    await a.locator('.cards-hand .cards-card').nth(1).click();
    await a.locator('#cardsPlay').click();
    await expect.poll(async () => (await pub(a))!.pile).toBeGreaterThan(pile);
    await a.waitForTimeout(800);
    await shot(a, 'low');
    await press(a, 'Space');
    await expect.poll(() => phase(a)).toBe('playing');   // the first press only asks
    await press(a, 'Space');
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

async function phone(browser: Browser, w: number, h: number, name: string): Promise<void> {
    const a = await open(browser, { viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '?autoplay&touch');
    expect(await a.evaluate(() => (window as any).__wt.engine.input.touch.visible)).toBe(true);
    await solo(a, { bots: 3 });
    const me = await mySeat(a);
    // the jump and run buttons go away while seated
    await expect(a.locator('.wt-btn[data-action="jump"]')).toBeHidden();
    await waitTurn(a, me, 40_000);
    const pile = (await pub(a))!.pile;
    await a.locator('.cards-hand .cards-card').first().tap();
    await expect(a.locator('.cards-card.is-on')).toHaveCount(1);
    await a.locator('.cards-hand .cards-card').nth(1).tap();
    await expect(a.locator('.cards-card.is-on')).toHaveCount(2);
    await shot(a, name + '-picked');
    await a.locator('#cardsPlay').tap();
    await expect.poll(async () => (await pub(a))!.pile).toBe(pile + 2);
    await a.waitForTimeout(900);
    await shot(a, name);
    // the hand and the buttons fit on screen
    for (const sel of ['#cardsPlay', '#cardsCall', '#cardsStand']) {
        const r = await a.locator(sel).boundingBox();
        expect(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= w && r.y + r.height <= h, sel).toBe(true);
    }
    await a.locator('#cardsStand').tap();
    await a.locator('#cardsStand').tap();
    await expect.poll(() => phase(a)).toBe('town');
    await expect(a.locator('.wt-btn[data-action="jump"]')).toBeVisible();
    expect(errorsOf(a)).toEqual([]);
}

test('phone (?touch): tap cards and buttons, landscape', async ({ browser }) => { test.setTimeout(120_000); await phone(browser, 844, 390, 'phone-landscape'); });
test('phone (?touch): tap cards and buttons, portrait', async ({ browser }) => { test.setTimeout(120_000); await phone(browser, 390, 844, 'phone-portrait'); });

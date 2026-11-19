// TEMPORARY (HUD redesign screenshots; deleted afterwards). GAME=kart|brawl|smash|soccer OUT=<folder>
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const GAME = process.env.GAME ?? 'kart';
const OUT = process.env.OUT ?? 'shots';
mkdirSync(OUT, { recursive: true });

const VIEWS: [string, { width: number; height: number }, boolean][] = [
    ['desk', { width: 1280, height: 720 }, false],
    ['land', { width: 844, height: 390 }, true],
    ['port', { width: 390, height: 844 }, true],
];
const ONLY = process.env.VIEW ?? '';

async function open(browser: import('@playwright/test').Browser, vp: { width: number; height: number }, touch: boolean): Promise<Page> {
    const ctx = await browser.newContext(touch ? { viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: vp });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* no hot reload */ });
    await page.goto('/?autoplay' + (touch ? '&touch' : ''));
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const shot = (p: Page, view: string, name: string) => p.screenshot({ path: join(OUT, `${GAME}-${view}-${name}.png`) });
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);

const CFG: Record<string, Record<string, unknown>> = {
    kart: { track: 'sunset', laps: 3, racers: 8 },
    brawl: { mode: 'solo', count: 4, stage: 'temple' },
    smash: { size: 2, target: 11 },
    soccer: { mode: 'classic', target: 5, size: 1 },
};

for (const [view, vp, touch] of VIEWS) {
    if (ONLY && ONLY !== view) continue;
    test(`${GAME} ${view}`, async ({ browser }) => {
        test.setTimeout(180_000);
        const a = await open(browser, vp, touch);
        await a.evaluate(([g, c]) => (window as any).__wt.games.playSolo(g, c, {}), [GAME, CFG[GAME]] as const);
        await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
        if (touch) await a.touchscreen.tap(vp.width * 0.7, vp.height * 0.3);
        await a.waitForTimeout(1300);
        await shot(a, view, '1-countdown');
        await a.waitForTimeout(GAME === 'smash' ? 4500 : 3500);
        await shot(a, view, '2-play');
        // the special states, set straight in the game's store
        await a.evaluate(async (g) => { (window as any).__hs = await import(`/src/client/games/${g}/store.ts` as string); }, GAME);
        const steps: string[] = await a.evaluate((g) => (window as any).__hudSteps?.[g] ?? [], GAME);
        void steps;
        if (GAME === 'kart') {
            await a.evaluate(() => { const k = (window as any).__kart; k.race.me.item = 'turbo'; k.race.me.drifting = true; k.race.me.charge = 1.6; k.race.me.tier = 2; });
            await a.waitForTimeout(150);
            await a.evaluate(() => (window as any).__hs.kartHud.setState({ msg: { id: 99, text: 'FINAL LAP!', sub: 'Best lap 0:41.220' } }));
            await a.waitForTimeout(600);
            await shot(a, view, '3-item-msg');
            await a.evaluate(() => (window as any).__hs.kartHud.setState({ msg: null, wrong: true }));
            await a.waitForTimeout(300);
            await shot(a, view, '4-wrong');
            const rows = ['Blaze', 'You', 'Pip', 'Mo', 'Zed', 'Ana', 'Kit', 'Lu'].map((name, i) => ({ n: i + 1, img: '', name, time: i === 0 ? '2:01.334' : '+' + (i * 1.7).toFixed(3), me: i === 1, human: i < 2, color: ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#ec407a', '#263238'][i] }));
            await a.evaluate((rows) => (window as any).__hs.kartHud.setState({ wrong: false, results: { title: '2nd PLACE', sub: 'Sunset Circuit · Blaze won · your time 2:03.010 · best lap 0:40.110', rows, again: true, back: null, watch: false } }), rows);
            await a.waitForTimeout(700);
            await shot(a, view, '5-results');
            await a.evaluate((rows) => (window as any).__hs.kartHud.setState({ results: null, watching: true, who: { place: 3, name: 'Pip the Great', color: '#43a047', human: true, status: 'lap 2/3' }, cam: 'Chase', onNext: () => {} }), rows);
            await a.waitForTimeout(500);
            await shot(a, view, '6-watch');
            await a.evaluate((rows) => (window as any).__hs.kartHud.setState({ results: { title: 'Blaze WINS', sub: 'Sunset Circuit · 3 laps', rows: rows.map((r: any) => ({ ...r, me: false })), again: false, back: 12, watch: true } }), rows);
            await a.waitForTimeout(700);
            await shot(a, view, '7-watch-results');
        }
        if (GAME === 'brawl') {
            await a.evaluate(() => { const S = (window as any).__hs; const st = S.brawlStore.getState(); S.brawlStore.setState({ msg: { text: 'KO!', sub: [{ t: '2 lives left' }], key: 991 }, feed: [{ id: 1, segs: [{ t: 'Blaze', c: '#ff6a2b' }, { t: ' ' }, { t: st.cards[1]?.icon ?? '', c: '#ff4f8b' }, { t: ' ' }, { t: 'Frost', c: '#6fd8ff' }] }, { id: 2, segs: [{ t: 'Volt', c: '#ffe24a' }, { t: ' fell off' }] }] }); });
            await a.waitForTimeout(1500);
            await a.evaluate(() => { (window as any).__hs.brawlStore.setState({ msg: { text: 'KO!', sub: [{ t: '2 lives left' }], key: 993 } }); });
            await a.waitForTimeout(500);
            await shot(a, view, '3-ko-feed');
            await a.evaluate(() => { const B = (window as any).__brawl ?? null; void B; });
            if (!touch) { await a.keyboard.press('Digit1'); await a.waitForTimeout(250); await a.keyboard.press('Digit3'); await a.waitForTimeout(250); await a.keyboard.press('KeyQ'); await a.keyboard.press('Space'); }
            await a.waitForTimeout(500);
            await a.evaluate(() => { (window as any).__hs.brawlStore.setState({ msg: { text: 'GAME!', sub: [], key: 992 } }); });
            await shot(a, view, '4-cooldowns');
            await a.evaluate(() => { const S = (window as any).__hs; const cards = S.brawlStore.getState().cards; const rows = cards.map((c: any, i: number) => ({ idx: c.idx, thumb: c.thumb, name: c.name, champ: c.champ, icon: c.icon, el: c.el, kos: 3 - i, falls: i, dmg: 220 - i * 40, me: i === 0, team: null, win: i === 0, human: i === 0 })); S.brawlStore.setState({ results: { cls: '', title: 'VICTORY!', sub: 'Blaze wins as Blaze', rows, main: 'Rematch', alt: 'Back to Town', left: null } }); });
            await a.waitForTimeout(700);
            await shot(a, view, '5-results');
            await a.evaluate(() => { const S = (window as any).__hs; const c = S.brawlStore.getState().cards[1]; S.brawlStore.setState({ results: null, watching: true, moves: null, watch: { who: [{ t: c.icon, c: c.el }, { t: ' ' }, { t: c.name, c: c.color }, { t: ` · ${c.champ} · 42%` }], cam: 'Follow', i: 1, lives: 2 } }); });
            await a.waitForTimeout(500);
            await shot(a, view, '6-watch');
        }
        if (GAME === 'smash') {
            await a.evaluate(() => { const S = (window as any).__hs; S.smashLive.cd = [0.55, 0.4, 0, 0]; S.smashLive.ult = 64; S.smashStore.setState({ banner: { big: 'POINT!', small: 'HOME scores · 4 – 2', color: '#00d2ff', dur: 3, key: 991 }, msg: { text: 'Your serve', sub: 'Aim with the mouse · press F or click to serve' }, touches: 2 }); });
            await a.waitForTimeout(80);
            await a.evaluate(() => { const S = (window as any).__hs; S.smashLive.cd = [0.55, 0.4, 0, 0]; S.smashLive.ult = 64; });
            await a.waitForTimeout(500);
            await a.evaluate(() => { const S = (window as any).__hs; S.smashLive.cd = [0.55, 0.4, 0, 0]; });
            await shot(a, view, '3-banner-cd');
            await a.evaluate(() => { const m = (window as any).__smash; const e = m.game.me; e.meter = 100; e.frozenT = 3; e.powerCD = 9; e.dashCD = 1.2; (window as any).__hs.smashStore.setState({ banner: null }); });
            await a.waitForTimeout(400);
            await shot(a, view, '4-frozen-ult');
            const rows = [{ i: 0, name: 'You', t: 0, h: 22, s: 4, st: 3, w: 5, me: true, gone: false }, { i: 1, name: 'Ace', t: 0, h: 18, s: 2, st: 6, w: 3, me: false, gone: false }, { i: 2, name: 'Bolt', t: 1, h: 20, s: 5, st: 1, w: 4, me: false, gone: false }, { i: 3, name: 'Zed', t: 1, h: 9, s: 1, st: 2, w: 1, me: false, gone: true }];
            await a.evaluate((rows) => (window as any).__hs.smashStore.setState({ frozen: false, msg: null, results: { title: 'VICTORY', color: '#f1c40f', sc: [11, 7], rows, sub: '6:12 · +215 XP · Smash level 3', main: 'Rematch', alt: 'Back to Town', left: null } }), rows);
            await a.waitForTimeout(700);
            await shot(a, view, '5-results');
            await a.evaluate(() => (window as any).__hs.smashStore.setState({ results: null, watching: true, watch: { name: 'Ace the Ace', color: '#00d2ff' } }));
            await a.waitForTimeout(500);
            await shot(a, view, '6-watch');
        }
        if (GAME === 'soccer') {
            await a.evaluate(() => (window as any).__hs.soccerStore.setState({ sc: [2, 1], low: true, info: '0:09' }));
            await a.waitForTimeout(300);
            await shot(a, view, '3-low');
            await a.evaluate(() => { const g = (window as any).__soccer.game; g.disp.fx.banner = { text: 'GOAL!', sub: 'YOU scores · 2 in a row', color: '#00d2ff', dur: 400, t: 20, small: false }; });
            await a.waitForTimeout(300);
            await shot(a, view, '4-goal');
            await a.evaluate(() => (window as any).__hs.soccerStore.setState({ results: { title: 'Blue Team Wins!', team: 1, sc: [3, 1], sub: 'Classic · first to 3', won: true, main: 'Rematch', alt: 'Back to town', left: null } }));
            await a.waitForTimeout(700);
            await shot(a, view, '5-results');
            await a.evaluate(() => (window as any).__hs.soccerStore.setState({ results: null, watching: true }));
            await a.waitForTimeout(300);
            await shot(a, view, '6-watch');
        }
        await a.evaluate(() => (window as any).__wt.games.leave());
    });
}

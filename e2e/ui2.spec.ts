// The UI follow-ups in a real browser against the real server: the vehicle HUD (speedometer, car hint, plane HUD),
// the Vehicles button and its car colours, my own name after signing up, logging out and logging in (in my browser
// and another), inspecting someone and trying on their outfit, asking to join a friend whose game has started
// (declined, then accepted), and the same pieces on a phone held sideways and upright. Screenshots go to SHOT_DIR.
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/ui2-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

const PHONE_WIDE: BrowserContextOptions = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const PHONE_TALL: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

// games other people are still writing (a def.ts with no index.ts yet) would stop the page from loading: leave them out
const UNFINISHED = fs.readdirSync('src/client/games', { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(`src/client/games/${d.name}/def.ts`) && !fs.existsSync(`src/client/games/${d.name}/index.ts`))
    .map((d) => d.name);

async function open(browser: Browser, ctx: BrowserContextOptions = {}): Promise<Page> {
    // each browser looks like its own computer to the server (its limits on new accounts are per address)
    const ip = `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${1 + ((Math.random() * 250) | 0)}`;
    const page = await (await browser.newContext({ ...ctx, extraHTTPHeaders: { 'CF-Connecting-IP': ip } })).newPage();
    // today's daily-reward card has been seen (it would catch the Esc these tests press after logging in)
    await page.addInitScript(() => { try { localStorage.setItem('wobbleTown.dailySeen.v1', String(Math.floor(Date.now() / 86_400_000))); } catch { /* no storage */ } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    if (process.env.UI_LOG) page.on('console', (m) => console.log('[page]', m.type(), m.text()));
    (page as any).errors = errors;
    for (const g of UNFINISHED) await page.route(`**/src/client/games/${g}/def.ts*`, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const def = undefined;' }));
    await page.goto('/?autoplay');
    await page.waitForFunction(() => { const w = (window as any).__wt; return w?.ui && w.net.status === 'on' && w.engine.frames > 5 && w.town.vehicles.townCars.length === 3; }, null, { timeout: 45_000 });
    return page;
}
const errorsOf = (p: Page): string[] => (p as any).errors;
const name = () => 'ui_' + Math.random().toString(36).slice(2, 9);
const kind = (p: Page) => p.evaluate(() => (window as any).__wt.town.vehicles.kind as string | null);
const prompt = (p: Page) => p.evaluate(() => { const q = (window as any).__wt.town.prompt; return q ? q.text as string : null; });
const myId = (p: Page) => p.evaluate(() => (window as any).__wt.net.id as string);
const hold = async (p: Page, keys: string[], ms: number) => { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); for (const k of keys) await p.keyboard.up(k); };

/** Esc until every menu is closed (a screen goes back to the pause screen first) */
async function closeMenu(page: Page): Promise<void> {
    for (let i = 0; i < 3 && (await page.locator('#menu').count()); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); }
    await expect(page.locator('#menu')).toHaveCount(0);
}
/** open one of the pause screen's screens (Esc opens the pause screen) */
async function screen(page: Page, t: string): Promise<void> {
    if (!(await page.locator('#menu .pane-pause').count())) {
        await closeMenu(page);
        await page.keyboard.press('Escape');
    }
    await page.locator(`#menu [data-screen="${t}"]`).click();
    await expect(page.locator(`#menu .pane-${t}`)).toBeVisible();
}

async function signup(page: Page, u: string): Promise<void> {
    await screen(page, 'account');
    const f = page.locator('#menu .authform');
    await f.getByRole('tab', { name: 'Sign up' }).click();
    await f.locator('input[name=u]').fill(u);
    await f.locator('input[name=p]').fill('secret-pw-1');
    await f.locator('input[name=p2]').fill('secret-pw-1');
    await f.locator('input[name=agree]').check();
    await f.getByRole('button', { name: 'Create account' }).click();
    await page.waitForFunction((u) => { const w = (window as any).__wt; return w.net.status === 'on' && w.net.you?.acct === u; }, u, { timeout: 20_000 });
    await closeMenu(page);
}

async function registerTestGame(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const { def } = await import('/e2e/harness/games/walkabout.ts' as string);
        (window as any).__wt.gameDefs.smash = def;
    });
}
/** Game Select: a game's lobby (show it in the side panel with its card, then its PLAY button) */
async function playFromGames(page: Page, g: string): Promise<void> {
    if (!(await page.locator(`#gmSide[data-game="${g}"]`).count())) await page.locator(`.gmcard[data-game="${g}"] button`).first().click();
    await page.locator(`#gmSide[data-game="${g}"] .gs-play`).click();
}

/** get into the car I spawned (from wherever it is) */
async function driveOwnCar(page: Page): Promise<void> {
    await page.evaluate(() => {
        const w = (window as any).__wt, c = w.town.vehicles.ownCar.body;
        w.town.teleport(c.x - Math.cos(c.yaw) * 5, c.y + 0.5, c.z + Math.sin(c.yaw) * 5, 0);
    });
    await expect.poll(() => prompt(page)).toBe('Drive');
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('car');
}

/** the vehicle HUD doesn't sit on any touch button that's showing */
async function clearOfTouchButtons(page: Page, sel: string): Promise<void> {
    const hit = await page.evaluate((sel) => {
        const box = document.querySelector(sel)!.getBoundingClientRect();
        const over = (r: DOMRect) => !(r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom);
        return [...document.querySelectorAll<HTMLElement>('.wt-btn, #topbar button, .wt-clock')]
            .filter((b) => b.offsetParent !== null && getComputedStyle(b).display !== 'none' && over(b.getBoundingClientRect()))
            .map((b) => b.dataset.action || b.id || b.className);
    }, sel);
    expect(hit).toEqual([]);
    const inView = await page.evaluate((sel) => { const r = document.querySelector(sel)!.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }, sel);
    expect(inView).toBe(true);
}

test('the vehicle HUD and the phone\'s Cars app', async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await open(browser);
    await page.evaluate(() => (window as any).__wt.town.teleport(-20, 0.5, 30, 0));
    await expect(page.locator('#vehHud, #plHud')).toHaveCount(0);

    // the phone's Cars app and its colours; a colour spawns that car and puts the phone away
    await page.locator('#phoneSlot').click();
    await expect(page.locator('#phone')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__wt.me.held)).toBe(1);
    await page.locator('#app-cars').click();
    await expect(page.locator('#phoneCars button')).toHaveText(['Red', 'Blue', 'Black', 'White', 'Yellow', 'Green']);
    await shot(page, 'vehicles-pop');
    // back home, then the Emotes app
    await page.locator('.ph-app__back').click();
    await page.locator('#app-emotes').click();
    await expect(page.locator('#phoneEmotes')).toBeVisible();
    await page.locator('.ph-app__back').click();
    await page.locator('#app-cars').click();
    await page.locator('#phoneCars button', { hasText: 'Blue' }).click();
    await expect(page.locator('#phone')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as any).__wt.town.vehicles.ownCar?.color)).toBe('#1e88e5');
    await expect(page.locator('.wt-toast')).toContainText('Car spawned');
    // when the town says no, say why
    await page.evaluate(() => { const t = (window as any).__wt.town; t.__spawn = t.spawnCar; t.spawnCar = () => false; });
    await page.keyboard.press('KeyP');
    await page.locator('#app-cars').click();
    await page.locator('#phoneCars button', { hasText: 'Green' }).click();
    await expect(page.locator('.wt-toast')).toContainText('Can\'t spawn a car right now');
    await expect(page.locator('#phoneCars')).toBeVisible();
    await page.evaluate(() => { const t = (window as any).__wt.town; t.spawnCar = t.__spawn; delete t.__spawn; });
    await page.locator('#phoneCars button', { hasText: 'Red' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__wt.town.vehicles.ownCar?.color)).toBe('#e53935');

    // driving: the speedometer and the car hint
    await driveOwnCar(page);
    await expect(page.locator('#speedo')).toHaveText('0 mph');
    await expect(page.locator('#carHint')).toHaveText('W/S drive · A/D steer · H horn · E get out');
    await page.keyboard.down('KeyW');
    await expect.poll(async () => parseInt(await page.locator('#speedo').innerText(), 10)).toBeGreaterThan(10);
    await shot(page, 'driving');
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(1200);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    await expect(page.locator('#vehHud')).toHaveCount(0);

    // the plane: speed, altitude and throttle
    await page.evaluate(() => (window as any).__wt.town.teleport(243, 0.5, 246, Math.PI / 2));   // beside the parked plane
    await expect.poll(() => prompt(page)).toBe('Fly');
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('plane');
    await expect(page.locator('#plHud')).toBeVisible();
    await expect(page.locator('#plHud b')).toHaveText('0 mph');   // (after a plane icon)
    await expect(page.locator('#plHud span')).toHaveText('altitude 0');
    await expect(page.locator('#plHud small')).toHaveText('W to speed up · take off at 70 mph');
    await hold(page, ['KeyW'], 1500);
    await expect.poll(async () => parseInt((await page.locator('#plHud b').innerText()).replace(/\D/g, ''), 10)).toBeGreaterThan(5);
    const thr = await page.locator('#plHud i').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--t'));
    expect(parseInt(thr, 10)).toBeGreaterThan(30);
    await shot(page, 'plane');
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    await expect(page.locator('#plHud')).toHaveCount(0);
    expect(errorsOf(page)).toEqual([]);
    await page.context().close();
});

for (const [label, ctx] of [['sideways', PHONE_WIDE], ['upright', PHONE_TALL]] as const) {
    test(`a phone held ${label}: the phone's Cars app, the speedometer and the plane HUD clear of the buttons`, async ({ browser }) => {
        test.setTimeout(90_000);
        const page = await open(browser, ctx);
        await page.evaluate(() => (window as any).__wt.town.teleport(-20, 0.5, 30, 0));
        await expect(page.locator('#hud.touch #phoneSlot')).toBeVisible();
        await page.locator('#phoneSlot').tap();
        await page.locator('#app-cars').tap();
        await expect(page.locator('#phoneCars')).toBeVisible();
        await shot(page, `phone-${label}-vehicles`);
        await page.locator('#phoneCars button', { hasText: 'Yellow' }).tap();
        await expect.poll(() => page.evaluate(() => (window as any).__wt.town.vehicles.ownCar?.color)).toBe('#fdd835');
        await driveOwnCar(page);
        await expect(page.locator('#speedo')).toBeVisible();
        await expect(page.locator('#carHint')).toHaveText(/^Stick to drive and steer · +horn · +get out$/);   // (the horn and door are icons)
        await expect(page.locator('.wt-btn[data-action="vehExit"]')).toBeVisible();
        await clearOfTouchButtons(page, '#vehHud');
        await shot(page, `phone-${label}-driving`);
        await page.keyboard.press('KeyE');
        await expect.poll(() => kind(page)).toBe(null);
        await page.evaluate(() => (window as any).__wt.town.boardPlane());
        await expect.poll(() => kind(page)).toBe('plane');
        await expect(page.locator('#plHud')).toBeVisible();
        await expect(page.locator('#plHud small')).toHaveText('Stick up to speed up · take off at 70 mph');
        await clearOfTouchButtons(page, '#plHud');
        await shot(page, `phone-${label}-plane`);
        expect(errorsOf(page)).toEqual([]);
        await page.context().close();
    });
}

test('my name after signing up, logging out and logging in, everywhere and in another browser', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser), b = await open(browser);
    const ua = name();
    await signup(a, ua);
    const idA = await myId(a);
    await registerTestGame(a);

    /** every place my own name shows, in my browser */
    const mine = async (n: string) => {
        await expect(a.locator('#players .me')).toHaveText(n);
        await a.keyboard.press('Escape');
        await expect(a.locator('#menu .mhead .mhn b')).toHaveText(n);
        await screen(a, 'people');
        await expect(a.locator('#menu .prow.me .nm b')).toHaveText(n + ' (you)');
        await closeMenu(a);
    };
    /** how the other browser sees me: on its People screen */
    const theirs = async (id: string, n: string) => {
        await expect.poll(() => b.evaluate((id) => (window as any).__wt.net.players.get(id)?.name, id)).toBe(n);
        await screen(b, 'people');
        await expect(b.locator('#menu .prow .pick', { hasText: n })).toBeVisible();
        await closeMenu(b);
    };
    const say = async (text: string) => { await a.keyboard.press('Enter'); await a.keyboard.type(text); await a.keyboard.press('Enter'); };

    // right after signing up: the username everywhere, and in what I say
    await mine(ua);
    await theirs(idA, ua);
    await say('hello as ' + ua);
    await expect(a.locator('#chatLog')).toContainText(`${ua}: hello as ${ua}`);
    await expect(b.locator('#chatLog')).toContainText(`${ua}: hello as ${ua}`);
    // the lobby
    await a.keyboard.press('KeyG');
    await playFromGames(a, 'smash');
    await a.locator('#lbOnline').click();
    await expect(a.locator('.panel.lobby .mpchip.me b')).toHaveText(`${ua} (you)`);
    await expect(a.locator('.panel.lobby .mpchip.me .crown')).toBeVisible();
    await shot(a, 'name-lobby');
    await a.locator('#lbLeave').click();
    await expect(a.locator('.panel.lobby')).toHaveCount(0);

    // log out: a guest name, everywhere
    await screen(a, 'account');
    await a.locator('#acOut').click();
    await a.waitForFunction(() => { const w = (window as any).__wt; return w.net.status === 'on' && w.net.you?.guest === true; }, null, { timeout: 20_000 });
    await closeMenu(a);
    const guest = await a.evaluate(() => (window as any).__wt.net.you.name as string);
    expect(guest).toMatch(/^Wobbler\d{4}$/);
    const idA2 = await myId(a);
    await mine(guest);
    await theirs(idA2, guest);

    // log in again: the username is back
    await screen(a, 'account');
    const f = a.locator('#menu .authform');
    await f.getByRole('tab', { name: 'Log in' }).click();
    await f.locator('input[name=u]').fill(ua);
    await f.locator('input[name=p]').fill('secret-pw-1');
    await f.getByRole('button', { name: 'Log in' }).click();
    await a.waitForFunction((u) => { const w = (window as any).__wt; return w.net.status === 'on' && w.net.you?.acct === u; }, ua, { timeout: 20_000 });
    await closeMenu(a);
    const idA3 = await myId(a);
    await mine(ua);
    await theirs(idA3, ua);
    await say('back again');
    await expect(b.locator('#chatLog')).toContainText(`${ua}: back again`);
    await shot(a, 'name-after-login');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
    await a.context().close(); await b.context().close();
});

test('inspect someone and try on their outfit; ask to join a friend mid-game, declined and accepted', async ({ browser }) => {
    test.setTimeout(180_000);
    const a = await open(browser), b = await open(browser);
    const ua = name(), ub = name();
    await signup(a, ua);
    await signup(b, ub);
    const idA = await myId(a), idB = await myId(b);
    await a.waitForFunction((u) => [...(window as any).__wt.net.players.values()].some((p: any) => p.user === u), ub);
    // B wears something A doesn't
    const look = await b.evaluate(() => {
        const w = (window as any).__wt, cfg = JSON.parse(JSON.stringify(w.me.cfg));
        cfg.hat = w.me.cfg.hat === 'crown' ? 'tophat' : 'crown'; cfg.shirt.color = '#123456';
        w.app.setAvatar(cfg);
        return { hat: cfg.hat, shirt: cfg.shirt.color };
    });
    await expect.poll(() => a.evaluate((id) => (window as any).__wt.net.players.get(id)?.av?.hat, idB)).toBe(look.hat);

    // inspect B from the People screen: the preview, name, where, what they wear
    await screen(a, 'people');
    const rowB = a.locator('#menu .prow', { hasText: ub });
    await rowB.locator('.pick').click();
    await expect(a.locator('.panel.inspect')).toBeVisible();
    await expect(a.locator('#inName')).toContainText(ub);
    await expect(a.locator('.inwhere')).toContainText('In town');
    // face, hair, hat, shirt, pants and back, and Extras when the random avatar wears any
    await expect.poll(() => a.locator('#inItems .kv').count()).toBeGreaterThanOrEqual(6);
    expect(await a.locator('#inItems .kv').count()).toBeLessThanOrEqual(7);
    await expect(a.locator('.panel.inspect')).toContainText('Add Friend');
    await a.waitForTimeout(600);
    await shot(a, 'inspect');
    // Esc closes it (back to the menu); the magnifier opens it again
    await a.keyboard.press('Escape');
    await expect(a.locator('.panel.inspect')).toHaveCount(0);
    await expect(a.locator('#menu')).toBeVisible();
    await rowB.getByRole('button', { name: `Inspect ${ub}` }).click();
    // try on: my look is theirs, my name stays mine; B sees it too
    await a.locator('#inTry').click();
    await expect(a.locator('.panel.inspect')).toHaveCount(0);
    await expect(a.locator('.wt-toast')).toContainText('Outfit copied!');
    const mine = await a.evaluate(() => { const c = (window as any).__wt.me.cfg; return { hat: c.hat, shirt: c.shirt.color, name: c.name, user: c.user }; });
    expect(mine).toEqual({ hat: look.hat, shirt: look.shirt, name: ua, user: ua });
    await expect.poll(() => b.evaluate((id) => { const p = (window as any).__wt.net.players.get(id); return [p?.av?.hat, p?.av?.shirt?.color, p?.name]; }, idA)).toEqual([look.hat, look.shirt, ua]);

    // friends, so A can ask to join B
    await rowB.getByRole('button', { name: 'Add Friend' }).click();
    await b.locator('.socnote', { hasText: 'wants to be friends' }).getByRole('button', { name: 'Accept' }).click();
    await expect(rowB.locator('.fbtn.done')).toHaveText('Friends');   // (with a check icon)
    await expect(rowB.getByRole('button', { name: 'Ask to join' })).toHaveCount(0);   // B is in town: just Go to
    await closeMenu(a);

    // B starts a match on their own (an online room)
    await registerTestGame(a); await registerTestGame(b);
    await b.keyboard.press('KeyG');
    await playFromGames(b, 'smash');
    await b.locator('#lbOnline').click();
    await b.locator('#lbStart').click();
    await expect.poll(() => b.evaluate(() => ((window as any).__wt.games.playing ? 'playing' : 'town')), { timeout: 15_000 }).toBe('playing');
    const roomB = await b.evaluate(() => (window as any).__wt.net.rooms.current.id as string);

    // A asks; B says no thanks
    await screen(a, 'people');
    await expect(rowB).toContainText('Playing');
    const ask = rowB.getByRole('button', { name: 'Ask to join' });
    await ask.click();
    await expect(rowB.getByRole('button', { name: 'Asked…' })).toBeDisabled();
    const noteB = b.locator('.socnote.ask', { hasText: `${ua} wants to join you` });
    await expect(noteB).toBeVisible();
    await b.waitForTimeout(400);
    await shot(b, 'ask-note');
    await noteB.getByRole('button', { name: 'No thanks' }).click();
    await expect(noteB).toHaveCount(0);
    await closeMenu(a);
    await expect(a.locator('#chatLog')).toContainText(`${ub} can't take you right now`);
    expect(await a.evaluate((id) => (window as any).__wt.net.rooms.current?.id ?? null, idB)).toBeNull();

    // asked again (after the wait), B lets A in: A joins B's party and B's room, for the next round
    await a.evaluate(async () => { const m = await import('/src/client/ui/social/ask.ts'); m.askStore.setState({ asked: {} }); });
    await screen(a, 'people');
    await rowB.getByRole('button', { name: 'Ask to join' }).click();
    await b.locator('.socnote.ask').getByRole('button', { name: 'Let them in' }).click();
    await expect(a.locator('#chatLog')).toContainText(`${ub} said yes!`);
    await expect.poll(() => a.evaluate(() => (window as any).__wt.net.party.current?.members.length ?? 0)).toBe(2);
    await expect.poll(() => a.evaluate(() => (window as any).__wt.net.rooms.current?.id ?? null)).toBe(roomB);
    expect(await a.evaluate((id) => (window as any).__wt.net.rooms.current.waiting.includes(id), idA)).toBe(true);
    await expect(a.locator('.panel.lobby')).toContainText('You\'ll be in the next one');
    await expect(a.locator('.wt-toast')).toContainText('you\'re in the next');
    await shot(a, 'ask-accepted');

    // party chat and the Friends screen show my own name
    await a.locator('#lbLeave').click();
    await expect.poll(() => a.evaluate(() => (window as any).__wt.net.rooms.current)).toBeNull();
    await a.keyboard.press('Enter');
    await a.keyboard.type('/p see you next round');
    await a.keyboard.press('Enter');
    await expect(a.locator('#chatLog .pchat')).toContainText(`${ua}: see you next round`);
    await expect.poll(() => b.evaluate(async () => { const s = await import('/src/client/state/session.ts'); return s.sessionStore.getState().chat.filter((l) => l.kind === 'party').map((l) => `${l.name}: ${l.text}`); })).toContain(`${ua}: see you next round`);
    await screen(a, 'friends');
    await expect(a.locator('#menu .prow.party', { hasText: '(you)' })).toContainText(`${ua} (you)`);

    // a phone-sized window: the inspect panel and the People screen fit
    await a.setViewportSize({ width: 390, height: 844 });
    await screen(a, 'people');
    await a.waitForTimeout(500);
    await shot(a, 'phone-people');
    await rowB.locator('.pick').click();
    await expect(a.locator('#inTry')).toBeInViewport();
    await expect(a.locator('#inClose')).toBeInViewport();
    await a.waitForTimeout(400);
    await shot(a, 'phone-inspect');
    await a.setViewportSize({ width: 844, height: 390 });
    await expect(a.locator('#inTry')).toBeInViewport();
    await a.waitForTimeout(400);
    await shot(a, 'phone-wide-inspect');
    await a.locator('#inClose').click();
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
    await a.context().close(); await b.context().close();
});

// Pictures of the old game's pieces to compare with (only when asked: WT_OLD=1). Its WebSocket is blocked, so it stays offline.
test('old game reference', async ({ browser }) => {
    test.skip(!process.env.WT_OLD, 'set WT_OLD=1 to take the old game screenshots');
    test.setTimeout(120_000);
    for (const [label, ctx] of [['desk', {}], ['phone-wide', PHONE_WIDE], ['phone-tall', PHONE_TALL]] as const) {
        const page = await (await browser.newContext(ctx)).newPage();
        await page.addInitScript(() => {
            class Dead { readyState = 3; constructor() { /* never opens */ } send() { /* offline */ } close() { /* offline */ } addEventListener() { /* offline */ } }
            (window as any).WebSocket = Dead;
            try { localStorage.setItem('wobbleTown.tour.v1', '1'); } catch { /* file page */ }
        });
        await page.goto('file:///E:/Beau-Games/wobble-town.html');
        await page.waitForTimeout(4000);
        await page.locator('#tGuest').click({ timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(800);
        await page.locator('#tPlay').click({ timeout: 5_000 }).catch(() => {});
        await page.waitForTimeout(1500);
        await page.locator('#tourSkip').click({ timeout: 3_000 }).catch(() => {});
        await page.waitForTimeout(1500);
        await page.locator('#sbCar').click({ timeout: 3_000 }).catch(() => {});
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOT_DIR, `old-${label}-vehicles.png`) });
        // the old game keeps everything inside one closure: drive it with keys and clicks only
        await page.locator('#carGrid button').first().click({ timeout: 3_000 }).catch(() => {});
        await page.keyboard.down('KeyW'); await page.waitForTimeout(700); await page.keyboard.up('KeyW');
        await page.keyboard.press('KeyE');
        await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
        await page.screenshot({ path: path.join(SHOT_DIR, `old-${label}-driving.png`) });
        await page.keyboard.press('KeyE');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        await page.locator('#peopleList .ibtn[title="Inspect"]').first().click({ timeout: 3_000 }).catch(() => {});
        await page.waitForTimeout(900);
        await page.screenshot({ path: path.join(SHOT_DIR, `old-${label}-inspect.png`) });
        await page.context().close();
    }
});

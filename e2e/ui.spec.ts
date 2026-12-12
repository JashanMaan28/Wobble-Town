// The React UI in a real browser against the real server: the main menu, chat, the pause screen and every screen
// it opens, accounts, the Locker, settings, friends and parties, the Games screen and a lobby with the test game,
// the in-match pause, solo play, the admin panel, and a phone-sized touch screen. Screenshots go to SHOT_DIR.
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/ui-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png'), animations: 'disabled' });
const soundScene = (page: Page) => page.evaluate(() => (window as any).__wt.engine.sound.scene);

// games other people are still writing (a def.ts with no index.ts yet) would stop the page from loading: leave them out
const UNFINISHED = fs.readdirSync('src/client/games', { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(`src/client/games/${d.name}/def.ts`) && !fs.existsSync(`src/client/games/${d.name}/index.ts`))
    .map((d) => d.name);

async function open(browser: Browser, url = '/?autoplay', ctx: BrowserContextOptions = {}): Promise<Page> {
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
    await page.goto(url);
    await page.waitForFunction(() => { const w = (window as any).__wt; return w?.ui && w.net.status === 'on' && w.engine.frames > 5; }, null, { timeout: 45_000 });
    return page;
}

const name = () => 'ui_' + Math.random().toString(36).slice(2, 9);

/** open one of the pause screen's screens (Esc opens the pause screen; Back goes back to it) */
async function screen(page: Page, t: string): Promise<void> {
    if (!(await page.locator('#menu .pane-pause').count())) {
        await closeMenu(page);
        await page.keyboard.press('Escape');
    }
    await page.locator(`#menu [data-screen="${t}"]`).click();
    await expect(page.locator(`#menu .pane-${t}`)).toBeVisible();
}
/** Esc until every menu is closed (a screen goes back to the pause screen first) */
async function closeMenu(page: Page): Promise<void> {
    for (let i = 0; i < 3 && (await page.locator('#menu').count()); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(80); }
    await expect(page.locator('#menu')).toHaveCount(0);
}

/** sign up through the Account screen */
async function signup(page: Page, u: string): Promise<void> {
    await screen(page, 'account');
    const f = page.locator('#menu .authform');
    await f.locator('input[name=u]').fill(u);
    await f.locator('input[name=p]').fill('secret-pw-1');
    await f.locator('input[name=p2]').fill('secret-pw-1');
    await f.locator('input[name=agree]').check();
    await f.getByRole('button', { name: 'Create account' }).click();
    await page.waitForFunction((u) => { const w = (window as any).__wt; return w.net.status === 'on' && w.net.you?.acct === u && w.me.cfg.name === u; }, u, { timeout: 20_000 });
    await expect(page.locator('#menu .accard h3').first()).toHaveText('@' + u);
    await closeMenu(page);
}

async function registerTestGame(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const { def } = await import('/e2e/harness/games/walkabout.ts' as string);
        (window as any).__wt.gameDefs.smash = def;
    });
}
const phase = (p: Page) => p.evaluate(() => (window as any).__wt.games.playing ? 'playing' : 'town');

/** Game Select: show a game in the side panel (its card; picking the shown one again would open its lobby) */
async function pickGame(page: Page, g: string): Promise<void> {
    if (!(await page.locator(`#gmSide[data-game="${g}"]`).count())) await page.locator(`.gmcard[data-game="${g}"] button`).first().click();
    await expect(page.locator(`#gmSide[data-game="${g}"]`)).toBeVisible();
}
/** Game Select: a game's lobby (its PLAY button) */
async function playFromGames(page: Page, g: string): Promise<void> {
    await pickGame(page, g);
    await page.locator(`#gmSide[data-game="${g}"] .gs-play`).click();
}

test('main menu, playing as a guest, the tour, guest chat, the pause screen and its screens, settings', async ({ browser }) => {
    const page = await open(browser, '/');
    await expect(page.locator('#title')).toBeVisible();
    expect(await soundScene(page)).toBe('title');
    expect(await page.evaluate(() => (window as any).__wt.engine.input.enabled)).toBe(false);
    await expect(page.locator('#tAuth')).toHaveCount(0);
    await shot(page, 'title');
    await page.locator('#tAccount').click();
    await expect(page.locator('#tAuth')).toContainText('Guests are Wobbler and a number');
    await shot(page, 'title-login');
    await page.locator('#tGuest').click();
    await expect(page.locator('#tAuth')).toHaveCount(0);
    await shot(page, 'title-menu');
    // the Locker from the main menu: Back returns to it
    await page.locator('#tAvatar').click();
    await expect(page.locator('#menu .pane-avatar')).toBeVisible();
    expect(await soundScene(page)).toBe('menu');
    await page.locator('#menuBack').click();
    await expect(page.locator('#menu')).toHaveCount(0);
    await expect(page.locator('#tPlay')).toBeVisible();
    // Log in brings the panel back; ✕ puts it away
    await page.locator('#tAccount').click();
    await expect(page.locator('#tAuth')).toBeVisible();
    await page.locator('#tAuth .wt-close').click();
    await expect(page.locator('#tAuth')).toHaveCount(0);
    await page.locator('#tPlay').click();
    await expect(page.locator('#title')).toHaveCount(0);
    // the tour for a first-time player; Esc skips it and it's remembered
    await expect(page.locator('#tourBox')).toBeVisible();
    await expect(page.locator('#tourBox .tourbar i')).toHaveCount(4);
    await page.locator('#tourNext').click();
    await expect(page.locator('#tourBox h3')).toContainText('Getting around');
    await page.keyboard.press('Escape');
    await expect(page.locator('#tourBox')).toHaveCount(0);
    expect(await soundScene(page)).toBe('town');
    expect(await page.evaluate(() => localStorage.getItem('wobbleTown.tour.v1'))).toBe('done');
    expect(await page.evaluate(() => (window as any).__wt.engine.input.enabled)).toBe(true);
    await expect(page.locator('.wt-clock b')).toHaveText(/AM|PM/);
    await expect(page.locator('#netChip')).toContainText('online');

    // a guest's chat: the notice, not a message
    await page.keyboard.press('Slash');
    await expect(page.locator('#chatIn')).toBeFocused();
    expect(await page.evaluate(() => (window as any).__wt.engine.input.enabled)).toBe(false);
    await page.keyboard.type('hello everyone');
    await page.keyboard.press('Enter');
    await expect(page.locator('#chatLog')).toContainText('Guests can\'t chat');
    expect(await page.evaluate(() => (window as any).__wt.engine.input.enabled)).toBe(true);
    // emotes still work
    await page.keyboard.press('Enter');
    await page.keyboard.type('/e wave');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => (window as any).__wt.me.emote)).toBe('wave');
    await shot(page, 'hud');

    // Esc opens the pause screen (the town HUD hides under it); Resume closes it
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu .pane-pause')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__wt.town.ambienceDuck)).toBeLessThan(1);
    await expect(page.locator('#menu .mhead')).toContainText('Guest');
    await expect(page.locator('#hud')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__wt.engine.input.enabled)).toBe(false);
    await shot(page, 'pause-town');
    await page.locator('#btnResume').click();
    expect(await page.evaluate(() => (window as any).__wt.town.ambienceDuck)).toBe(1);
    await expect(page.locator('#menu')).toHaveCount(0);
    await expect(page.locator('#hud #menuBtn')).toBeVisible();
    // every screen opens from it; Esc (or Back) goes back to it
    for (const t of ['people', 'friends', 'games', 'avatar', 'lb', 'account', 'settings', 'help']) {
        await screen(page, t);
        await shot(page, 'menu-' + t);
        await page.keyboard.press('Escape');
        await expect(page.locator('#menu .pane-pause')).toBeVisible();
    }
    // G opens Games straight away; Back closes it
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu')).toHaveCount(0);
    await page.keyboard.press('KeyG');
    await expect(page.locator('#menu .pane-games')).toBeVisible();
    await page.locator('#menuBack').click();
    await expect(page.locator('#menu')).toHaveCount(0);

    await screen(page, 'lb');
    await expect(page.locator('.lbhead')).toBeVisible();
    await expect(page.locator('.lbme')).toContainText('Guests aren\'t on the leaderboards');
    await screen(page, 'account');
    await expect(page.locator('.acguest')).toContainText('You\'re playing as a guest');

    // settings: quality, the FPS switch, the volume slider
    await screen(page, 'settings');
    await page.getByRole('radio', { name: 'Low', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await page.getByRole('radio', { name: 'Auto', exact: true }).click();
    await page.getByRole('radio', { name: 'Medium', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__wt.engine.quality)).toBe('medium');
    const fps = page.locator('.setrow', { hasText: 'Show FPS' }).getByRole('switch');
    await expect(fps).toHaveAttribute('aria-checked', 'false');
    await fps.click();
    await expect(fps).toHaveAttribute('aria-checked', 'true');
    const music = page.getByRole('slider', { name: 'Music' });
    await expect(music).toHaveValue('0.3');
    await music.press('Home');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('wobbleTown.settings.v1') ?? '{}').musicVolume)).toBe(0);
    const ambience = page.getByRole('slider', { name: 'Town ambience' });
    await expect(ambience).toHaveValue('0.65');
    await ambience.press('Home');
    await expect.poll(() => page.evaluate(() => (window as any).__wt.engine.sound.ambienceVolume)).toBe(0);
    await expect(page.getByRole('slider', { name: 'Volume', exact: true })).toHaveValue('0.7');
    await ambience.press('End');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('wobbleTown.settings.v1') ?? '{}').ambienceVolume)).toBe(1);
    await closeMenu(page);
    await expect(page.locator('.wt-fps')).toContainText('FPS');
    expect((page as any).errors).toEqual([]);
});

test('accounts: chat between two browsers, the avatar editor, friends and parties, account screens, admin', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser), b = await open(browser);
    const ua = name(), ub = name();
    await signup(a, ua);
    await signup(b, ub);
    await a.waitForFunction((u) => [...(window as any).__wt.net.players.values()].some((p: any) => p.user === u), ub);
    await b.waitForFunction((u) => [...(window as any).__wt.net.players.values()].some((p: any) => p.user === u), ua);

    // chat: in both logs
    await a.keyboard.press('Enter');
    await a.keyboard.type('hello from the ui');
    await a.keyboard.press('Enter');
    await expect(a.locator('#chatLog')).toContainText(`${ua}: hello from the ui`);
    await expect(b.locator('#chatLog')).toContainText(`${ua}: hello from the ui`);

    // the Locker: a crown, and B sees it
    await screen(a, 'avatar');
    await a.locator('.cats button', { hasText: 'Hats' }).click();
    const hat = await a.evaluate(() => ((window as any).__wt.me.cfg.hat === 'crown' ? 'tophat' : 'crown'));
    await a.locator(`.item[data-item="${hat}"]`).click();
    await expect(a.locator(`.item[data-item="${hat}"]`)).toHaveClass(/on/);
    await shot(a, 'avatar-editor');
    await a.locator('#edDone').click();
    await expect(a.locator('#menu')).toHaveCount(0);
    const idA = await a.evaluate(() => (window as any).__wt.net.id);
    await expect.poll(() => b.evaluate((id) => (window as any).__wt.net.players.get(id)?.av?.hat, idA)).toBe(hat);

    // friends: A asks, B accepts from the pop-up
    await screen(a, 'people');
    const rowB = a.locator('#menu .prow', { hasText: ub });
    await rowB.getByRole('button', { name: 'Add Friend' }).click();
    await expect(b.locator('.socnote', { hasText: 'wants to be friends' })).toBeVisible();
    await b.locator('.socnote').getByRole('button', { name: 'Accept' }).click();
    await expect(rowB.locator('.fbtn.done')).toHaveText('Friends');   // (with a check icon)
    // party: A invites, B joins
    await rowB.getByRole('button', { name: 'Invite to Party' }).click();
    await expect(b.locator('.socnote', { hasText: 'invited you to their party' })).toBeVisible();
    await b.locator('.socnote').getByRole('button', { name: 'Join' }).click();
    await screen(a, 'friends');
    await expect(a.locator('#menu .partybox')).toContainText('2/8');
    await expect(a.locator('#menu .prow.friend', { hasText: ub })).toBeVisible();
    await shot(a, 'friends');
    // party chat: Tab switches the channel
    await closeMenu(a);
    await a.keyboard.press('Enter');
    await a.keyboard.press('Tab');
    await expect(a.locator('#chatChan')).toHaveText('Party');
    await a.keyboard.type('party only');
    await a.keyboard.press('Enter');
    await expect(b.locator('#chatLog .pchat')).toContainText('party only');

    // account screens: stats, change password; leaderboards with my rank
    await a.keyboard.press('Escape');
    await screen(a, 'account');
    await expect(a.locator('#menu .accard h3').first()).toHaveText('@' + ua);
    await a.locator('input[name=old]').fill('secret-pw-1');
    await a.locator('input[name=p]').fill('secret-pw-2');
    await a.getByRole('button', { name: 'Change password' }).click();
    await expect(a.locator('.acmsg.ok')).toHaveText('Password changed');
    await screen(a, 'lb');
    await expect(a.locator('.lbhead')).toBeVisible();
    await closeMenu(a);

    // admin: /admin, the password, an announcement everyone sees
    await a.keyboard.press('Enter');
    await a.keyboard.type('/admin');
    await a.keyboard.press('Enter');
    await expect(a.locator('#admPw')).toBeVisible();
    await a.locator('#admPw').fill('test-admin-pw');
    await a.keyboard.press('Enter');
    await a.getByRole('radio', { name: 'Manage', exact: true }).click({ timeout: 10_000 });
    await expect(a.locator('#admPlayers')).toBeVisible({ timeout: 10_000 });
    await expect(a.locator('#admPlayers .admrow', { hasText: ub })).toBeVisible();
    await a.locator('#admAnn').fill('Pizza party at noon');
    await a.locator('#admAnnGo').click();
    await expect(b.locator('#xAnn')).toContainText('Pizza party at noon');
    await shot(a, 'admin');
    await a.locator('#admOut').click();
    await expect(a.locator('#admPlayers')).toHaveCount(0);
    expect((a as any).errors).toEqual([]);
    expect((b as any).errors).toEqual([]);
});

test('games: the Games menu, an online lobby with the test game, ready up, pause and leave; solo from the lobby', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser), b = await open(browser);
    await registerTestGame(a);
    await registerTestGame(b);

    // A: G → the test game → open an online lobby
    await a.keyboard.press('KeyG');
    await expect(a.locator('#menu .pane-games')).toBeVisible();
    await playFromGames(a, 'smash');
    await expect(a.locator('.panel.lobby')).toBeVisible();
    expect(await soundScene(a)).toBe('menu');
    await a.locator('#lbOnline').click();
    await expect(a.locator('#lbStart')).toBeVisible();
    // B finds A's room in the Games menu and joins it
    await b.keyboard.press('KeyG');
    const nameA = await a.evaluate(() => (window as any).__wt.me.cfg.name as string);
    await pickGame(b, 'smash');
    const room = b.locator('#gmSide[data-game="smash"] .xrrow', { hasText: nameA });
    await expect(room).toContainText('Lobby');
    await room.getByRole('button', { name: 'Join' }).click();
    await expect(b.locator('.panel.lobby .mpchip')).toHaveCount(2);
    await expect(a.locator('.panel.lobby .mpchip')).toHaveCount(2);
    // the host wears the crown
    await expect(a.locator('.panel.lobby .mpchip.me .crown')).toBeVisible();
    await expect(b.locator('.panel.lobby .mpchip.me .crown')).toHaveCount(0);
    // the host's setting shows read-only for B
    await expect(b.locator('.setrow.opt[data-opt="size"] input[type=range]')).toBeDisabled();
    await shot(a, 'lobby-online');
    // both ready: it starts by itself
    await a.locator('#xRdyB').click();
    await b.locator('#xRdyB').click();
    if (process.env.UI_LOG) console.log(await a.evaluate(() => JSON.stringify({ r: (window as any).__wt.net.rooms.current, host: (window as any).__wt.net.rooms.isHost })));
    await expect(a.locator('#xRdy')).toContainText('starting in');
    await expect(a.locator('.lobby__count .wk-count')).toBeVisible();
    await expect.poll(() => phase(a), { timeout: 15_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 15_000 }).toBe('playing');
    await expect(a.locator('.panel.lobby')).toHaveCount(0);
    expect(await soundScene(a)).toBe('smash');
    // Esc: the pause screen; Settings opens over it and Back returns; Leave match goes back to town
    await a.keyboard.press('Escape');
    await expect(a.locator('#pLeave')).toBeVisible();
    await a.waitForTimeout(300);
    await shot(a, 'pause');
    await a.locator('#pSettings').click();
    await expect(a.locator('#menu .pane-settings')).toBeVisible();
    await a.locator('#menuBack').click();
    await expect(a.locator('#menu')).toHaveCount(0);
    await expect(a.locator('#pLeave')).toBeVisible();
    await a.locator('#pLeave').click();
    await expect.poll(() => phase(a)).toBe('town');
    // the server's answer to leaving the room arrives a moment later
    await expect.poll(() => a.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town && w.net.rooms.current === null; })).toBe(true);
    await expect(a.locator('#menuBtn')).toBeVisible();
    expect(await soundScene(a)).toBe('town');
    await b.evaluate(() => (window as any).__wt.games.leave());

    // solo from the lobby
    await a.keyboard.press('KeyG');
    await playFromGames(a, 'smash');
    await a.locator('#lbSolo').click();
    await expect.poll(() => phase(a)).toBe('playing');
    expect(await a.evaluate(() => (window as any).__match.chars.size)).toBe(2);
    await a.keyboard.press('Escape');
    await a.locator('#pLeave').click();
    await expect.poll(() => phase(a)).toBe('town');
    expect((a as any).errors).toEqual([]);
    expect((b as any).errors).toEqual([]);
});

test('a phone: touch buttons open the pause screen, a screen from it, and the chat', async ({ browser }) => {
    const page = await open(browser, '/?autoplay', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await expect(page.locator('#hud.touch #menuBtn')).toBeVisible();
    await page.locator('#menuBtn').tap();
    await expect(page.locator('#menu .pane-pause')).toBeVisible();
    await shot(page, 'phone-menu');
    await page.locator('#menu [data-screen="settings"]').tap();
    await expect(page.locator('#menu .pane-settings')).toBeVisible();
    await shot(page, 'phone-settings');
    await page.locator('#menuBack').tap();
    await page.locator('#btnResume').tap();
    await expect(page.locator('#menu')).toHaveCount(0);
    await page.locator('#chatBtn').tap();
    await expect(page.locator('#chatIn')).toBeVisible();
    await expect(page.locator('#chatIn')).toBeFocused();
    await shot(page, 'phone-chat');
    await page.locator('#phoneSlot').tap();
    await page.locator('#app-games').tap();
    await expect(page.locator('#menu .pane-games')).toBeVisible();
    expect((page as any).errors).toEqual([]);
});

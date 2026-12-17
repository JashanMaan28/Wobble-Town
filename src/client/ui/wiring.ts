// The UI's glue outside React: keys (Esc, /, G, Tab), turning the game's input off while a menu or text field
// is open, and the network events that open things (party follow, kicked, a match ending, the message of the day).

import { phone, phoneStore } from '../state/phone';
import { rewardStore } from './phone/reward';
import type { App } from '../app';
import type { Off } from '../net/types';
import { gameStore, openLobby } from '../state/game';
import { sessionStore, systemLine } from '../state/session';
import { toast } from '../state/hud';
import { casinoStore, closeCasino } from '../state/casino';
import { closeRngPanel, rngStore, skipCut } from '../state/rng';
import { GAMES } from '../../shared/games';
import { gameDef } from '../games/registry';
import { uiStore, uiBlocks, ui } from './store';
import { bindSocial } from './social/friends';
import { bindAsk } from './social/ask';
import { bindAdmin, closeAdmin } from './admin/admin';
import { bindPowers } from './admin/powers';
import { bindSupport } from './support/bind';
import { bindWeekly } from './menu/weekly';
import { closeThanks } from './support/Moments';
import { powersStore } from '../state/powers';
import { leaveLobby, myPick, hopTo } from './flow';
import { skipTour } from './tour/Tour';
import { isTouchDevice } from '../engine';
import { isGameId } from '../../shared/games';
import { addCommunityCenter } from '../town/community';
import { addFundBanner } from '../town/fundBanner';
import { addFundHolo } from '../town/fundHolo';
import { addJobs, bindJobTools } from '../town/jobs';
import { bindJobs, jobStore } from '../state/jobs';
import { bindPass, passStore } from '../state/pass';
import { addWobuxRain } from '../town/wobuxRain';
import { bindTownLive } from '../state/townLive';
import { LOUNGE, LOUNGE_ARRIVAL, PORTAL_ARRIVAL, addPremium } from '../town/premium';
import { loadPresent, openPresent, supportStore } from '../state/support';
import { adminStore } from './admin/admin';
import { PREMIUM_LEVEL, levelOf } from '../../shared/support';
import { openCommunity } from './community/board';
import { newGames } from './common/changelog';
import { isKeyFor } from './common/keys';
import { settingsStore } from '../state/settings';
import { gameArt, gameTone } from './games/meta';
import type { Hue } from './kit';

const isField = (el: Element | null): boolean => {
    if (!el) return false;
    const t = el.tagName;
    if (t === 'TEXTAREA' || t === 'SELECT' || (el as HTMLElement).isContentEditable) return true;
    if (t !== 'INPUT') return false;
    const type = (el as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button', 'submit'].includes(type);
};

/** towns that have the New Server Fund's banner up */
const fundBanners = new WeakSet<object>();

/** the colours of the New Games posters in the Community Center (the kit's hues) */
const POSTER: Record<Hue, string> = { sun: '#f5a800', sky: '#1f8ff0', leaf: '#2fb52f', berry: '#ff4f8b', grape: '#8a45f0', tang: '#ff7a1a' };

/** Esc closes the top layer (a sub-screen goes back to the pause screen); with nothing open it opens the pause screen */
export function escape(app: App): void {
    const u = uiStore.getState(), g = gameStore.getState();
    if (u.chatOpen) { ui.closeChat(); return; }
    if (u.boot) { uiStore.setState({ boot: null }); return; }
    if (u.wobux) { uiStore.setState({ wobux: false }); return; }
    if (u.supThanks) { closeThanks(); return; }
    if (u.admin) { closeAdmin(); return; }
    if (u.inspect) { ui.inspect(null); return; }
    if (casinoStore.getState().panel && !u.menu && !u.title) { closeCasino(); return; }
    if (rngStore.getState().cut && !u.menu && !u.title) { skipCut(); return; }
    if (rngStore.getState().panel && !u.menu && !u.title) { closeRngPanel(); return; }
    if (u.tour !== null) { skipTour(app); return; }
    if (u.menu) { ui.back(); return; }
    if (u.title) return;
    if (rewardStore.getState().popup) { rewardStore.setState({ popup: false }); return; }
    const ph = phoneStore.getState();
    if (ph.out && !g.lobby && g.phase === 'town') { if (ph.app) phone.home(); else phone.away(); return; }
    if (g.lobby) { leaveLobby(app); return; }
    if (u.pause) { uiStore.setState({ pause: false }); return; }
    if (g.phase === 'playing') { uiStore.setState({ pause: true }); return; }
    if (g.phase === 'loading') return;
    ui.openMenu('pause');
}

export function wire(app: App, opts: { autoplay: boolean }): Off {
    const { engine, net } = app;
    const offs: Off[] = [bindSocial(net), bindAsk(app), bindAdmin(net), bindPowers(app), bindSupport(app), bindWeekly(app)];
    offs.push(bindTownLive(net));   // town events and Wobux rain (the admins')
    if (opts.autoplay) uiStore.setState({ title: false, chatShown: !isTouchDevice() });

    // the Community Center in town: its boards open the Community Center screen, its posters the newest games
    if (!fundBanners.has(app.town)) {   // once per town, however often the UI is wired
        fundBanners.add(app.town);
        app.town.addBuilder((c) => { addFundBanner(c, () => { if (gameStore.getState().phase === 'town') ui.openMenu('support'); }); });
        app.town.addBuilder((c) => { addFundHolo(c); });
        // jobs around town: the job board, the beam over the next stop, and telling the World I've reached it
        app.town.addBuilder((c) => addJobs(c));
        bindPass(app.net);
        bindJobs(app.net, () => (gameStore.getState().phase === 'town' ? app.town.me.body : null));
        // the tools in workers' hands: mine and everyone else's
        bindJobTools(app.net, (id) => (id === app.net.id ? app.town.me : app.town.remotes.list.get(id)?.ch ?? null));
        // a Wobux rain an admin started: the coins falling in town, and picking them up
        app.town.addBuilder((c) => {
            addWobuxRain(c, {
                myPos: () => (gameStore.getState().phase === 'town' ? app.town.myPos() : null),
                serverNow: () => app.net.serverNow(),
                pick: (id) => app.net.coinPick(id),
                guest: () => !app.net.accounts.current,
                say: (text) => toast(text, 2600),
                got: () => { app.engine.sound.tone(988, 0.09, 'square', 0.05, 1480); app.engine.sound.tone(1480, 0.16, 'sine', 0.05, 1976, 0.07); },
            });
        });
        // Wobble Premium: the supporters' sky lounge and its daily present
        app.town.addBuilder((c) => {
            addPremium(c, {
                enter: () => {
                    if (levelOf(supportStore.getState().mine) < PREMIUM_LEVEL && !adminStore.getState().on) {
                        toast('Wobble Premium is for supporters (VIP and up). See Supporters in the menu', 3000);
                        return;
                    }
                    hopTo(app, LOUNGE_ARRIVAL.x, LOUNGE_ARRIVAL.y, LOUNGE_ARRIVAL.z, 'Welcome to Wobble Premium!');
                    void loadPresent(app.net);
                },
                leave: () => hopTo(app, PORTAL_ARRIVAL.x, PORTAL_ARRIVAL.y, PORTAL_ARRIVAL.z),
                open: () => {
                    const p = supportStore.getState().present;
                    if (p && !p.ready) { toast('You opened today\'s present. Come back tomorrow!', 2400); return; }
                    void openPresent(app.net).then((why) => {
                        if (why) { toast(why, 2800); return; }
                        app.town.fireworks(LOUNGE.x, LOUNGE.y + 22, LOUNGE.z - 4, ['#c99bff', '#ffd66b', '#ffffff'], 3, 1.3);
                    });
                },
            });
        });
    }
    addCommunityCenter(app.town, {
        open: openCommunity,
        play: (id) => { const g = gameStore.getState(); if (isGameId(id) && g.phase === 'town' && !g.lobby) openLobby(id); },
        posters: newGames(6).flatMap(({ g }) => (isGameId(g) && gameDef(g) ? [{ id: g, name: GAMES[g].name, art: gameArt(g), color: POSTER[gameTone(g)] }] : [])).slice(0, 3),
    });

    // ---------- the game reads the keyboard and mouse only when nothing is open ----------
    // (the admin free camera reads the keys itself, so the game doesn't move under it)
    const blocked = () => uiBlocks(uiStore.getState()) || !!gameStore.getState().lobby || !!casinoStore.getState().panel || !!rngStore.getState().panel || passStore.getState().open || jobStore.getState().board || (powersStore.getState().on && powersStore.getState().freecam);
    let was = engine.input.enabled;
    const sync = () => {
        const layer = uiStore.getState(), game = gameStore.getState();
        const overlay = layer.menu || layer.admin || layer.boot || layer.inspect || layer.wobux || casinoStore.getState().panel || rngStore.getState().panel || passStore.getState().open || jobStore.getState().board || game.lobby;
        const scene = game.phase !== 'town' && game.g ? game.g : overlay ? 'menu' : layer.title ? 'title' : 'town';
        if (scene !== engine.sound.scene) engine.sound.setScene(scene);
        // on the title screen (and anything opened over it, like the settings) you hear the music and nothing else
        engine.sound.musicOnly = layer.title && !(game.phase !== 'town' && game.g);
        app.town.ambienceDuck = overlay || layer.pause ? 0.2 : 1;
        const on = !blocked();
        if (on === was) return;
        was = on;
        engine.input.enabled = on;
        if (!on) { engine.input.clear(); if (document.pointerLockElement) document.exitPointerLock(); }
    };
    offs.push(uiStore.subscribe(sync), gameStore.subscribe(sync), casinoStore.subscribe(sync), powersStore.subscribe(sync));
    // the Wobble Pass and the job board are screens too (only opening and closing them matters)
    offs.push(passStore.subscribe((n, p) => { if (n.open !== p.open) sync(); }), jobStore.subscribe((n, p) => { if (n.board !== p.board) sync(); }));
    // (the RNG store ticks ten times a second while rolling: only its panel matters here)
    offs.push(rngStore.subscribe((next, previous) => { if (next.panel !== previous.panel) sync(); }));
    offs.push(phoneStore.subscribe((next, previous) => {
        if (next.out === previous.out || engine.sound.scene !== 'town') return;
        engine.sound.noise(0.075, 0.035, next.out ? 1600 : 820, 0.8);
        engine.sound.tone(next.out ? 330 : 495, 0.085, 'sine', 0.046, next.out ? 495 : 220, 0.022);
    }));
    sync();

    const focus = () => { const t = isField(document.activeElement); if (t !== uiStore.getState().typing) uiStore.setState({ typing: t }); };
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', () => setTimeout(focus, 0));
    offs.push(() => { document.removeEventListener('focusin', focus); });

    // the touch controls hide behind the title screen
    const syncTitle = () => {
        app.town.titleBackdrop = uiStore.getState().title;
        if (app.town.titleBackdrop && engine.input.touch.visible) engine.input.touch.show(false);
    };
    offs.push(uiStore.subscribe(syncTitle));
    syncTitle();

    // ---------- keys ----------
    const key = (e: KeyboardEvent) => {
        // a game can claim Esc for a moment (a results card: Esc = back); otherwise it closes the top layer
        if (e.key === 'Escape') { if (engine.input.isCaptured('Escape')) return; e.preventDefault(); escape(app); return; }
        // a shortcut with Ctrl, Alt or the Windows/Cmd key is the browser's (unless that key itself is the binding)
        const mod = (on: boolean, name: string) => on && !e.code.startsWith(name);
        if (isField(e.target as Element) || e.repeat || mod(e.ctrlKey, 'Control') || mod(e.metaKey, 'Meta') || mod(e.altKey, 'Alt')) return;
        // a '/' on any keyboard layout opens chat too, while chat has its default keys
        if (menuKey(e.code, e.key === '/' && !settingsStore.getState().keys.chat)) e.preventDefault();
    };
    /** the town's menu keys (Settings → Keys): true if the key did something */
    const menuKey = (code: string, slash = false): boolean => {
        const u = uiStore.getState(), g = gameStore.getState();
        // in a match the game owns the keys (except Esc); with a menu open, the menu does
        if (g.phase !== 'town' || uiBlocks(u) || g.lobby) return false;
        if (slash || isKeyFor('chat', code)) { ui.openChat(); return true; }
        if (isKeyFor('games', code)) { ui.openMenu('games'); return true; }
        if (isKeyFor('phone', code)) { phone.toggle(); return true; }
        if (isKeyFor('map', code)) { const p = phoneStore.getState(); if (p.out && p.app === 'map') phone.away(); else phone.open('map'); return true; }
        if (isKeyFor('players', code)) { uiStore.setState({ people: !u.people }); return true; }
        return false;
    };
    // a menu key can be a mouse button too (a side button for the phone)
    const mouseKey = (e: MouseEvent) => { if (menuKey('Mouse' + e.button)) e.preventDefault(); };
    addEventListener('keydown', key);
    engine.input.canvas.addEventListener('mousedown', mouseKey);
    offs.push(() => { removeEventListener('keydown', key); engine.input.canvas.removeEventListener('mousedown', mouseKey); });

    // Esc while the mouse is locked: the browser takes that Esc to unlock it, so open the menu here
    let lockedByGame = false;
    const lockChange = () => {
        if (document.pointerLockElement) { lockedByGame = engine.input.wantLock; return; }
        const want = lockedByGame;
        lockedByGame = false;
        if (!want || blocked() || !engine.input.wantLock) return;
        if (gameStore.getState().phase === 'playing') uiStore.setState({ pause: true });
    };
    document.addEventListener('pointerlockchange', lockChange);
    offs.push(() => document.removeEventListener('pointerlockchange', lockChange));

    // ---------- network events ----------
    let motdSeen = '';
    const motd = () => {
        const m = net.motd;
        if (m && m !== motdSeen) { motdSeen = m; systemLine('Message of the day: ' + m); uiStore.setState({ banner: { head: 'Message of the day', text: m, until: Date.now() + 7000 } }); }
    };
    if (net.status === 'on') motd();
    offs.push(
        // my party leader went into a lobby: go with them
        net.on('partyFollow', (g, from, room) => {
            const who = net.nameOf(from), name = GAMES[g].name;
            if (gameStore.getState().phase !== 'town' || uiStore.getState().title) { toast(`${who} went to ${name} · join them from Friends & Party when you're done`, 3500); return; }
            if (!gameDef(g)) { toast(`${who} went to ${name}, which isn't in this version yet`); return; }
            uiStore.setState({ menu: null, tour: null, pause: false });
            net.rooms.join(g, room, myPick(g));
            openLobby(g);
            toast(`Following ${who} to ${name}`, 2200);
        }),
        // a match ended and I'm still in its room: back to its lobby for the next one
        net.on('matchEnd', () => {
            const r = net.rooms.current;
            if (r && net.id && (r.members.includes(net.id) || r.waiting.includes(net.id))) setTimeout(() => {
                const now = net.rooms.current;
                if (now && now.id === r.id && now.state === 'lobby' && gameStore.getState().phase === 'town') openLobby(now.g);
            }, 0);
        }),
        net.on('kicked', (banned, reason, until) => {
            const when = until ? new Date(until) : null;
            uiStore.setState({
                boot: {
                    title: banned ? 'You\'re banned from online play' : 'You were removed from the server',
                    text: (reason ? `Reason: ${reason}. ` : '') + (banned ? (when ? `Until ${when.toLocaleString()}. ` : '') : 'You can come back online in a couple of minutes. ') + 'You can still play on your own.',
                },
            });
        }),
        net.on('welcome', motd),
        net.on('announce', (text) => { systemLine('Announcement: ' + text); engine.sound.horn(); }),
        net.on('clearChat', () => systemLine('An admin cleared the chat')),
        net.on('renamed', (name, _u, filter) => {
            // (an approved username comes with its own thank-you from the server)
            if (!filter && name === net.you?.acct) return;   // (a changed username comes with its own note too)
            systemLine(filter ? `Your name isn't allowed online, so you're now ${name}` : `An admin changed your name to ${name}`);
        }),
        net.on('teleport', () => { systemLine('An admin brought you to them'); engine.sound.spawn(); }),
        net.on('afkOut', () => { systemLine('You were away, so you left the lobby'); if (gameStore.getState().lobby && !net.rooms.current) gameStore.setState({ lobby: null }); }),
    );

    // failed party and room requests
    offs.push(sessionStore.subscribe((s, p) => { if (s.error && s.error !== p.error) toast(s.error.text, 2600); }));
    // chat lines while the log is hidden light up the chat button
    offs.push(sessionStore.subscribe((s, p) => {
        if (s.chat.length <= p.chat.length && s.chat[s.chat.length - 1]?.id === p.chat[p.chat.length - 1]?.id) return;
        const u = uiStore.getState();
        if (!u.chatShown && !u.chatOpen) uiStore.setState({ unread: u.unread + 1 });
    }));
    // leaving a match: close the pause menu
    offs.push(gameStore.subscribe((s, p) => { if (s.phase !== 'playing' && p.phase === 'playing' && uiStore.getState().pause) uiStore.setState({ pause: false }); }));

    // ---------- away: 3 minutes without input marks you away ----------
    let lastIn = performance.now(), afk = false;
    const active = () => { lastIn = performance.now(); if (afk) { afk = false; net.setAfk(false); systemLine('Welcome back'); } };
    for (const ev of ['keydown', 'pointerdown', 'mousemove', 'wheel', 'touchstart']) addEventListener(ev, active, { passive: true, capture: true });
    const afkT = setInterval(() => {
        if (afk || uiStore.getState().title || net.status !== 'on' || performance.now() - lastIn < 180_000) return;
        afk = true; net.setAfk(true); systemLine('You\'re marked as away · move or press a key to come back');
    }, 5000);
    offs.push(() => { clearInterval(afkT); for (const ev of ['keydown', 'pointerdown', 'mousemove', 'wheel', 'touchstart']) removeEventListener(ev, active, { capture: true }); });

    return () => { for (const f of offs) f(); };
}

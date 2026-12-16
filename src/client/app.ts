// Puts the pieces together: the engine, the town, the network and the minigame runner.
// The React UI gets this one object and the stores in state/.

import { createEngine, type Engine, type AvatarConfig } from './engine';
import { TownScene } from './town/town';
import { createNet } from './net';
import type { NetClient } from './net/types';
import { GameRunner } from './games/runner';
import { gameList } from './games/registry';
import { isGameId } from '../shared/games';
import { bindNetToStores, pushChat, sessionStore, setMe, systemLine } from './state/session';
import { bindDaily } from './state/daily';
import { openLobby } from './state/game';
import { AVATAR_KEY, parseAvatar, profileStore, setProfileAvatar } from './state/profile';
import { bindCredits, reloadCredits } from './state/credits';
import { bindEvents } from './state/events';
import { bindServer } from './state/server';
import { bindRng } from './state/rng';
import { addCasino } from './town/casino';
import { stripUnowned } from '../shared/shop';
import { avatarDiff, track } from './analytics';

export interface App {
    engine: Engine;
    town: TownScene;
    net: NetClient;
    games: GameRunner;
    /** wear a new look: shows on you, is saved, and is sent to everyone */
    setAvatar(cfg: AvatarConfig): void;
    /** the avatar shop items I own (none for guests) */
    owned(): readonly string[];
    /** buy a shop item with Wobux: null when it worked, else what went wrong */
    buy(item: string): Promise<string | null>;
}

export function createApp(canvas: HTMLCanvasElement, opts: { touchRoot?: HTMLElement } = {}): App {
    const engine = createEngine(canvas, opts);
    const net = createNet();
    const avatar = () => profileStore.getState().avatar;

    const town = new TownScene({ avatar: avatar(), onGameSpot: (id) => { if (isGameId(id)) openLobby(id); } });
    addCasino(town);
    const games = new GameRunner(engine, town, net, avatar);
    // each game adds its own spot to the town (a cabinet, a court, a table) before the town is built
    for (const def of gameList()) def.addToTown?.(town, () => openLobby(def.info.id));
    engine.setScene(town);
    town.attachNet(net);
    bindNetToStores(net);
    bindDaily(net);
    // Wobux live in the saved progress (the account's, or this browser's for a guest)
    // casino credits live on the server, behind the account (the token goes with every request)
    bindCredits({
        call: (name, body) => net.accounts.call(name, { ...body, tok: net.accounts.token } as never),
        signedIn: () => !!net.accounts.current && !!net.accounts.token,
        wobuxChanged: () => { const a = net.accounts as { refresh?: () => Promise<void> }; void a.refresh?.(); },
    });
    // Wobble RNG: the server rolls; potions cost Wobux, and a drop is a new shop item (both are on the account)
    const refreshAccount = () => { const a = net.accounts as { refresh?: () => Promise<void> }; void a.refresh?.(); };
    bindRng(net, { wobuxChanged: refreshAccount, ownedChanged: refreshAccount });

    // timed events (shared/events.ts): anyone may ask, so guests see the banners too
    bindEvents(() => net.accounts.call('events', {}));
    // the games' own requests (Wobble Gum's premium eggs)
    bindServer({
        call: (name, body) => net.accounts.call(name, { ...body, tok: net.accounts.token } as never),
        signedIn: () => !!net.accounts.current && !!net.accounts.token,
        flush: () => (net.accounts as { flush?: () => Promise<void> }).flush?.() ?? Promise.resolve(),
        refresh: () => (net.accounts as { refresh?: () => Promise<void> }).refresh?.() ?? Promise.resolve(),
    });

    // shop items I own: the account's list (guests own none). The server strips the rest from what others see too.
    const owned = (): readonly string[] => (net.accounts.token ? net.accounts.current?.owned ?? [] : []);
    // every change to my look or name goes through here, so my name in sessionStore.me is never a step behind
    const wear = (cfg0: AvatarConfig, keep: boolean) => {
        const cfg = stripUnowned(cfg0, owned());
        setProfileAvatar(cfg, keep); town.setAvatar(cfg); setMe(cfg.name, cfg.user);
    };
    // a look saved in this browser may wear items this account (or a guest) doesn't own
    { const av = avatar(), ok = stripUnowned(av, owned()); if (ok !== av) { setProfileAvatar(ok, true); town.setAvatar(ok); } }

    // what I say goes in the chat log (other players' lines come from the server)
    town.events.on('chat', (m) => { const sup = m.me ? net.you?.sup : undefined; pushChat({ from: m.me ? net.id : null, name: m.me ? sessionStore.getState().me.name : m.name, text: m.text, kind: 'chat', ...(sup ? { sup } : {}) }); });
    town.events.on('system', (text) => systemLine(text));

    // the server decides names: guests are Wobbler####, accounts use their username, bad names are swapped.
    // What it decided goes into my look (and so into sessionStore.me, which every screen shows).
    const GUEST_NAME = /^Wobbler\d{4}$/;
    const takeName = () => {
        const you = net.you, av = avatar();
        if (!you) return;
        // a fresh account still carries its guest name: show the username instead
        if (!you.guest && GUEST_NAME.test(you.name) && you.name !== you.user) {
            const cfg = { ...av, name: you.user, user: you.user };
            wear(cfg, true); net.setAvatar(cfg);
            return;
        }
        if (av.name !== you.name || av.user !== you.user) wear({ ...av, name: you.name, user: you.user }, !you.guest);
        else setMe(av.name, av.user);
    };
    net.on('welcome', takeName);
    net.on('renamed', takeName);
    net.on('teleport', (x, y, z) => town.teleport(x, y, z));
    // logging in brings the look you saved on your account
    net.on('account', (acct) => {
        void reloadCredits();
        const saved = acct ? parseAvatar(acct.save[AVATAR_KEY] ?? null) : null;
        if (saved) wear(saved, true);
        else { const av = avatar(); if (stripUnowned(av, owned()) !== av) wear(av, true); }   // logged out: shop items come off
    });

    net.connect(() => ({ name: avatar().name, av: avatar(), tier: engine.device.tier }));

    return {
        engine, town, net, games,
        setAvatar(cfg0) {
            const cfg = stripUnowned(cfg0, owned());
            track('avatar_changed', avatarDiff(avatar() as unknown as Record<string, unknown>, cfg as unknown as Record<string, unknown>));
            wear(cfg, true);
            net.accounts.saveKey(AVATAR_KEY, JSON.stringify(cfg));
            if (net.status === 'on') net.setAvatar(cfg);
        },
        owned,
        async buy(item) {
            const tok = net.accounts.token;
            if (!tok || !net.accounts.current) return 'Make a free account to buy items';
            try {
                const r = await net.accounts.call('buy', { tok, item });
                if (!r.ok) return r.e;
                const a = net.accounts as { refresh?: () => Promise<void> };
                await a.refresh?.();
                return null;
            } catch { return 'Couldn\'t reach the server · try again'; }
        },
    };
}

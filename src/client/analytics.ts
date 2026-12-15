// Product analytics (PostHog): who plays, which games they open and finish, where matches fail to start,
// and the browser errors players hit. Off unless the build has a project key (VITE_POSTHOG_KEY), so dev
// servers, tests and forks send nothing. posthog-js is its own chunk, loaded after the first paint.
//
// What goes out: anonymous events, plus the account's player key (pid) once someone logs in. Never the
// username, the email or chat. Plenty of players are kids on school Chromebooks, so session replay stays off
// and Do Not Track is respected.
//
// Events: game_lobby_opened, game_started, game_ended, game_failed, signed_up, logged_in, logged_out,
// item_bought, plus PostHog's own pageviews, UI clicks ($autocapture) and errors ($exception).
// Add one anywhere with track('name', { ... }).

import type { PostHog } from 'posthog-js';
import type { AccountView } from '../shared/api';
import { accountStore } from './state/account';
import { gameStore, type GameState } from './state/game';
import type { App } from './app';

type Props = Record<string, string | number | boolean | null>;
type Event = [name: string, props: Props];

let ph: PostHog | null = null;
/** events tracked before posthog-js arrived (dropped if analytics turns out to be off) */
let queue: Event[] | null = [];

export function track(name: string, props: Props = {}): void {
    if (ph) ph.capture(name, props);
    else if (queue && queue.length < 100) queue.push([name, props]);
}

export function initAnalytics(app: App): void {
    const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
    if (!key || (import.meta.env.DEV && !import.meta.env.VITE_POSTHOG_DEV)) { queue = null; return; }

    watchGames();
    const startPid = watchAccount();

    void import('posthog-js').then(({ default: posthog }) => {
        posthog.init(key, {
            api_host: (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || 'https://us.i.posthog.com',
            defaults: '2026-08-30',
            person_profiles: 'identified_only',
            capture_pageview: 'history_change',
            capture_exceptions: true,
            disable_session_recording: true,
            respect_dnt: true,
            // the canvas has no DOM to click, and menu text can hold other players' names
            mask_all_text: true,
            mask_all_element_attributes: true,
        });
        const d = app.engine.device;
        posthog.register({ device_tier: d.tier, quality: d.quality, touch: matchMedia('(pointer: coarse)').matches, host: location.hostname });
        const pid = accountStore.getState().acct?.pid ?? startPid;
        if (pid) posthog.identify(pid);
        ph = posthog;
        for (const [name, props] of queue ?? []) posthog.capture(name, props);
        queue = null;
    }).catch(() => { queue = null; });
}

// ---------- minigames ----------

function watchGames(): void {
    let started = 0;
    gameStore.subscribe((next, prev) => {
        const r = gameEvents(prev, next, started, Date.now());
        started = r.started;
        for (const [name, props] of r.events) track(name, props);
    });
}

/** the events one gameStore change means; `started` is when the running match began (0 = none) */
export function gameEvents(prev: GameState, next: GameState, started: number, now: number): { events: Event[]; started: number } {
    const events: Event[] = [];
    if (next.lobby && next.lobby !== prev.lobby) events.push(['game_lobby_opened', { game: next.lobby }]);
    if (next.phase === 'playing' && prev.phase !== 'playing' && next.g) {
        events.push(['game_started', { game: next.g, online: next.online, watching: next.watching }]);
        started = now;
    } else if (prev.phase === 'playing' && next.phase !== 'playing' && prev.g) {
        events.push(['game_ended', { game: prev.g, online: prev.online, watching: prev.watching, seconds: started ? Math.round((now - started) / 1000) : null }]);
        started = 0;
    }
    if (next.error && next.error !== prev.error) events.push(['game_failed', { game: next.g ?? prev.g ?? next.lobby, error: next.error.slice(0, 120) }]);
    return { events, started };
}

// ---------- accounts ----------

/** follows logins and logouts; returns the account already logged in at startup (no event for that one) */
function watchAccount(): string | null {
    let pid = accountStore.getState().acct?.pid ?? null;
    const startPid = pid;
    accountStore.subscribe(({ acct }) => {
        const r = accountEvents(pid, acct, Date.now());
        pid = r.pid;
        for (const [name, props] of r.events) track(name, props);
        if (!ph || !r.events.length) return;
        if (r.pid) ph.identify(r.pid);
        else ph.reset();
    });
    return startPid;
}

/** the events one account change means: a refresh of the same account is none */
export function accountEvents(prevPid: string | null, acct: AccountView | null, now: number): { events: Event[]; pid: string | null } {
    const pid = acct?.pid ?? null;
    if (pid === prevPid) return { events: [], pid };
    const events: Event[] = [];
    if (prevPid) events.push(['logged_out', {}]);
    // a brand-new account comes back from signup within a few seconds of being made
    if (acct && pid) events.push([now - acct.created < 60_000 ? 'signed_up' : 'logged_in', {}]);
    return { events, pid };
}

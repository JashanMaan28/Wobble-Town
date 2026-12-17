// Product analytics (PostHog), the browser's half. The server's half (src/server/analytics.ts) captures what the
// server decides: casino plays, Wobble RNG rolls and purchases, rewards, challenges, shop buys, sessions, parties.
// This half captures what only the browser sees: menus and panels, the tour, settings, the phone, Festival Dash,
// minigame lobbies and matches, connection quality, load time and frame rate. Plus PostHog's own pageviews,
// clicks, rage and dead clicks, heatmaps, web vitals and errors.
//
// Off unless the build has a project key (VITE_POSTHOG_KEY), so dev servers, tests and forks send nothing.
// posthog-js is its own chunk, loaded after the first paint.
//
// Who: the device key (wobbleTown.pid.v2) until someone logs in, then the account's player key (pid). The server
// sends with the same ids, so a person in PostHog has both halves, and a guest's history joins the account
// they make. Never a username, an email or chat. Plenty of players are kids on school Chromebooks: session
// replay stays off, Do Not Track is respected, and the text on clicked elements is masked.
//
// Ad blockers: PostHog is tried directly first. If that's blocked, events go through the Worker (/ingest), which
// costs Worker requests, so only for those players.
//
// Add an event anywhere with track('name', { ... }).

import type { PostHog } from 'posthog-js';
import type { AccountView } from '../shared/api';
import { PID_KEY } from './net/client';
import { accountStore } from './state/account';
import { casinoStore } from './state/casino';
import { gameStore, type GameState } from './state/game';
import { phoneStore } from './state/phone';
import { rngStore } from './state/rng';
import { sessionStore } from './state/session';
import { settingsStore, type Settings } from './state/settings';
import { trialStore } from './town/trial/store';
import type { App } from './app';

type Props = Record<string, string | number | boolean | null | undefined>;
type Event = [name: string, props: Props];

const HOST = 'https://us.i.posthog.com';

let ph: PostHog | null = null;
/** events tracked before posthog-js arrived (dropped if analytics turns out to be off) */
let queue: Event[] | null = [];

export function track(name: string, props: Props = {}): void {
    if (ph) ph.capture(name, props);
    else if (queue && queue.length < 200) queue.push([name, props]);
}

/** ms from page start to each loading step: sent with the first connection as app_loaded */
const loadMs: Record<string, number> = {};
/** the menus are up (main.tsx) */
export function uiLoaded(): void { loadMs.ui = Math.round(performance.now()); }

export function initAnalytics(app: App): void {
    const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
    if (!key || (import.meta.env.DEV && !import.meta.env.VITE_POSTHOG_DEV)) { queue = null; return; }
    loadMs.app = Math.round(performance.now());

    const startPid = watchAccount();
    watchGames();
    watchStores();
    watchConnection();
    sampleFps();

    const host = ((import.meta.env.VITE_POSTHOG_HOST as string | undefined) || HOST).replace(/\/+$/, '');
    void Promise.all([import('posthog-js'), reachable(host)]).then(([{ default: posthog }, direct]) => {
        posthog.init(key, {
            api_host: direct ? host : '/ingest',
            ui_host: host.replace('.i.posthog.com', '.posthog.com'),
            defaults: '2026-08-30',
            person_profiles: 'identified_only',
            // a guest is their device key from the start, so the server's events for them line up
            bootstrap: { distinctID: deviceKey(), isIdentifiedID: false },
            capture_pageview: 'history_change',
            capture_pageleave: true,
            capture_exceptions: true,
            capture_performance: { web_vitals: true, network_timing: false },
            capture_dead_clicks: true,
            enable_heatmaps: true,
            disable_session_recording: true,
            respect_dnt: true,
            // the canvas has no DOM to click, and menu text can hold other players' names
            mask_all_text: true,
            mask_all_element_attributes: true,
        });
        const d = app.engine.device;
        posthog.register({
            build: (import.meta.env.VITE_BUILD as string | undefined)?.slice(0, 7) || 'local',
            device_tier: d.tier, start_quality: d.quality, gpu: d.gpu.slice(0, 80),
            touch: matchMedia('(pointer: coarse)').matches, standalone: matchMedia('(display-mode: standalone)').matches,
            proxied: !direct, host: location.hostname,
        });
        const pid = accountStore.getState().acct?.pid ?? startPid;
        if (pid) posthog.identify(pid);
        ph = posthog;
        for (const [name, props] of queue ?? []) posthog.capture(name, props);
        queue = null;
    }).catch(() => { queue = null; });
}

const deviceKey = (): string | null => { try { return localStorage.getItem(PID_KEY); } catch { return null; } };

/** can this browser reach PostHog itself (no ad blocker in the way)? */
async function reachable(host: string): Promise<boolean> {
    try {
        await fetch(`${host}/flags/?v=2`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(3000) });
        return true;
    } catch { return false; }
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
        // a shared Chromebook: the next person on it must not be merged into this account
        if (!r.pid) ph.reset();
        else ph.identify(r.pid);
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

// ---------- menus, panels and town activities ----------

/** settings that change by themselves, not by the player */
const AUTO_SETTINGS = new Set<keyof Settings>(['perfPR', 'qualityAuto', 'qualityUser']);

function watchStores(): void {
    // the ui store comes with the UI chunk: watched once it's there (uiWatch, from mount.tsx)
    casinoStore.subscribe((s, p) => {
        if (s.panel && s.panel.k !== p.panel?.k) track(s.panel.k === 'signup' ? 'casino_signup_wall' : 'casino_panel_opened', { panel: s.panel.k });
        if (s.inside && !p.inside) track('casino_entered');
    });
    rngStore.subscribe((s, p) => {
        if (s.panel && s.panel !== p.panel) track('rng_panel_opened', { panel: s.panel });
        if (s.dock && !p.dock) track('rng_shrine_opened');
        if (s.auto !== p.auto) track('rng_auto_roll', { on: s.auto });
        if (s.quick !== p.quick) track('rng_setting_changed', { setting: 'quick', on: s.quick });
        if (s.autoWear !== p.autoWear) track('rng_setting_changed', { setting: 'autoWear', on: s.autoWear });
    });
    phoneStore.subscribe((s, p) => {
        if (s.out && !p.out) track('phone_opened');
        if (s.app && s.app !== p.app) track('phone_app_opened', { app: s.app });
    });
    trialStore.subscribe((s, p) => {
        if (s.phase === p.phase) return;
        if (s.phase === 'countdown') track('festival_dash_started', { best: s.best });
        else if (s.phase === 'finished' && s.result) track('festival_dash_finished', { seconds: Math.round(s.result.time * 100) / 100, new_best: s.result.newBest, assisted: s.result.assisted });
        else if (p.phase === 'running' || p.phase === 'countdown') track('festival_dash_quit', { gates: p.passed, of: p.total, seconds: Math.round(p.t) });
    });
    // settings: one event per setting once the player stops dragging it
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    settingsStore.subscribe((s, p) => {
        if (s.quality !== p.quality && s.qualityMode === 'auto' && p.qualityMode === 'auto') { track('quality_lowered_auto', { quality: s.quality }); return; }
        for (const k of Object.keys(s) as (keyof Settings)[]) {
            // the keybinds are a fresh object on every change: compare what's in them, and say which actions are rebound
            if ((k === 'keys' ? JSON.stringify(s.keys) === JSON.stringify(p.keys) : s[k] === p[k]) || AUTO_SETTINGS.has(k)) continue;
            clearTimeout(timers.get(k));
            timers.set(k, setTimeout(() => {
                timers.delete(k);
                const v = settingsStore.getState()[k];
                track('setting_changed', { setting: k, value: typeof v === 'number' ? Math.round(v * 100) / 100 : typeof v === 'object' ? Object.keys(v).join(',') || 'defaults' : v });
            }, 1500));
        }
    });
}

/** the UI's own store (menus, the tour, the title screen): mount.tsx hands it over once the UI chunk is in */
export function watchUi(ui: { subscribe(fn: (s: UiLike, p: UiLike) => void): unknown }): void {
    ui.subscribe((s, p) => {
        if (!s.title && p.title) track('title_play', { ms_since_load: Math.round(performance.now()) });
        if (s.menu && s.menu !== p.menu) track('menu_opened', { menu: s.menu });
        if (s.tour !== null && p.tour === null) track('tour_started');
        else if (s.tour !== null && p.tour !== null && s.tour > p.tour) track('tour_step', { step: s.tour });
        if (s.boot && !p.boot) track('booted', { kind: s.boot.title.slice(0, 40) });
        if (s.inspect && !p.inspect) track('player_inspected');
        if (s.wobux && !p.wobux) track('wobux_info_opened');
        if (s.people && !p.people) track('people_list_opened');
    });
}
/** what changed between two looks: which parts (never the name itself) */
export function avatarDiff(a: Record<string, unknown>, b: Record<string, unknown>): Props {
    const parts = [...new Set([...Object.keys(a), ...Object.keys(b)])]
        .filter((k) => k !== 'name' && k !== 'user' && JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
    return { parts: parts.join(',').slice(0, 200), n: parts.length, name_changed: a.name !== b.name };
}

interface UiLike { title: boolean; menu: string | null; tour: number | null; boot: { title: string } | null; inspect: string | null; wobux: boolean; people: boolean }

// ---------- connection ----------

function watchConnection(): void {
    let first = true, lostAt = 0;
    const linkSince = new Map<string, number>();
    sessionStore.subscribe((s, p) => {
        if (s.status !== p.status) {
            if (s.status === 'on' && first) {
                first = false;
                track('app_loaded', { ms_app: loadMs.app, ms_ui: loadMs.ui, ms_online: Math.round(performance.now()), ...navTiming() });
            } else if (s.status === 'on' && lostAt) {
                track('reconnected', { seconds_down: Math.round((Date.now() - lostAt) / 1000) });
                lostAt = 0;
            } else if (p.status === 'on' && s.status !== 'on') {
                lostAt = Date.now();
                track('disconnected', { online: navigator.onLine, hidden: document.hidden });
            }
        }
        if (s.ping && s.ping !== p.ping && Math.random() < 0.02) track('ping_sample', { ms: Math.round(s.ping) });
        // matches run peer to peer: did the direct link come up, or fall back to the relay?
        if (s.links !== p.links) {
            for (const [id, st] of Object.entries(s.links)) {
                const was = p.links[id];
                if (st === 'connecting' && was !== 'connecting') linkSince.set(id, Date.now());
                if (st !== was && st !== 'connecting') {
                    const since = linkSince.get(id);
                    track('p2p_link', { result: st, after: was ?? null, ms: since ? Date.now() - since : null });
                    linkSince.delete(id);
                }
            }
        }
    });
}

/** the browser's own page-load numbers */
function navTiming(): Props {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return n ? { ms_dom: Math.round(n.domContentLoadedEventEnd), ms_ttfb: Math.round(n.responseStart), transfer_kb: Math.round(n.transferSize / 1024) } : {};
}

// ---------- frame rate ----------

/** frames per second over 10 s, at 1 and 5 minutes in (only while the tab is in view) */
function sampleFps(): void {
    const sample = (label: string) => {
        if (document.hidden) return;
        let frames = 0;
        const start = performance.now();
        const tick = () => {
            frames++;
            if (performance.now() - start < 10_000) requestAnimationFrame(tick);
            else if (!document.hidden) {
                const s = settingsStore.getState(), g = gameStore.getState();
                track('fps_sample', { at: label, fps: Math.round(frames / ((performance.now() - start) / 1000)), quality: s.quality, quality_mode: s.qualityMode, place: g.phase === 'playing' ? g.g : 'town' });
            }
        };
        requestAnimationFrame(tick);
    };
    setTimeout(() => sample('1m'), 60_000);
    setTimeout(() => sample('5m'), 300_000);
}

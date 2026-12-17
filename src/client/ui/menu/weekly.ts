// The showdown's featured boards on the client (shared/weekly.ts): this season's boards for the leaderboard screen, and
// telling me about prizes I won (they're paid into the wallet already, even while I was away) when I log in, when a
// season ends while I'm on, and when I open the leaderboards.

import { createStore } from 'zustand/vanilla';
import type { App } from '../../app';
import type { Off } from '../../net/types';
import { accountStore } from '../../state/account';
import { toast } from '../../state/hud';
import { prizeText, lbSeasonEnd, lbSeasonOf, type WeekPrize, type WeekView } from '../../../shared/weekly';

export interface WeekState {
    v: WeekView | null;
    at: number;
    err: string;
    /** prizes I just heard about (the screen celebrates them) */
    won: WeekPrize[];
}
export const weekStore = createStore<WeekState>(() => ({ v: null, at: 0, err: '', won: [] }));

/** this week's boards (cached for 30 seconds unless `force`) */
export async function loadWeek(app: App, force = false): Promise<void> {
    const s = weekStore.getState();
    if (!force && s.v && Date.now() - s.at < 30_000 && s.v.wk === lbSeasonOf(Date.now())) return;
    const tok = app.net.accounts.token;
    try {
        const r = await app.net.accounts.call('lbweek', tok ? { tok } : {});
        weekStore.setState(r.ok ? { v: r.v, at: Date.now(), err: '' } : { err: r.e });
    } catch { weekStore.setState({ err: 'Couldn\'t reach the server · try again' }); }
}

let asking = false;
/** prizes I haven't heard about: a toast for each, and the wallet refreshed */
export async function checkPrizes(app: App): Promise<void> {
    const tok = app.net.accounts.token;
    if (!tok || !app.net.accounts.current || asking) return;
    asking = true;
    try {
        const r = await app.net.accounts.call('lbprizes', { tok });
        if (!r.ok || !r.got.length) return;
        weekStore.setState({ won: r.got });
        r.got.slice(0, 4).forEach((p, i) => setTimeout(() => toast(prizeText(p), 6000), i * 900));
        await (app.net.accounts as { refresh?: () => Promise<void> }).refresh?.();
    } catch { /* offline: next time */ }
    finally { asking = false; }
}

/** checks for prizes at login and when a week ends while I'm on */
export function bindWeekly(app: App): Off {
    let who = '', timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
        if (timer) clearTimeout(timer);
        const ms = lbSeasonEnd(lbSeasonOf(Date.now())) - Date.now() + 15_000;
        timer = setTimeout(() => { void checkPrizes(app); void loadWeek(app, true); arm(); }, Math.min(ms, 2 ** 31 - 1));
    };
    const off = accountStore.subscribe((s) => {
        const u = s.acct?.u ?? '';
        if (u === who) return;
        who = u;
        if (u) setTimeout(() => void checkPrizes(app), 4000);   // after the welcome and the daily reward card
    });
    const first = accountStore.getState().acct?.u ?? '';
    if (first) { who = first; setTimeout(() => void checkPrizes(app), 4000); }
    arm();
    return () => { off(); if (timer) clearTimeout(timer); };
}

// The daily login reward on the client: what the server says about my streak (shared/reward.ts), collecting today's,
// and whether to pop the reward card up (once a day, when there's one waiting).

import { loadPass } from '../../state/pass';
import { createStore } from 'zustand/vanilla';
import type { App } from '../../app';
import type { RewardView } from '../../../shared/reward';
import { dayOf } from '../../../shared/reward';

export interface RewardState {
    /** my streak, or null for guests (and before the server answers) */
    v: RewardView | null;
    busy: boolean;
    /** the reward card is up */
    popup: boolean;
    /** what the last claim paid, for the card to celebrate */
    got: number;
}

export const rewardStore = createStore<RewardState>(() => ({ v: null, busy: false, popup: false, got: 0 }));

const SEEN_KEY = 'wobbleTown.dailySeen.v1';
let timer: ReturnType<typeof setTimeout> | null = null;

/** ask the server where my streak stands; `pop` = show the card if today's is waiting (at most once a day) */
export async function loadReward(app: App, pop: boolean): Promise<void> {
    const tok = app.net.accounts.token;
    if (!tok || !app.net.accounts.current) { rewardStore.setState({ v: null, popup: false }); return; }
    try {
        const r = await app.net.accounts.call('reward', { tok });
        if (!r.ok) return;
        const today = String(dayOf(Date.now()));
        let seen = '';
        try { seen = localStorage.getItem(SEEN_KEY) ?? ''; } catch { /* private window */ }
        const popup = pop && !r.v.claimed && seen !== today;
        if (popup) try { localStorage.setItem(SEEN_KEY, today); } catch { /* private window */ }
        rewardStore.setState({ v: r.v, popup: popup || rewardStore.getState().popup });
        // a new day starts: ask again (and pop the card up again)
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void loadReward(app, true), Math.min(r.v.next + 2000, 2 ** 31 - 1));
    } catch { /* offline: try again next time */ }
}

/** collect today's reward. '' when done, else what went wrong. */
export async function claimReward(app: App): Promise<string> {
    const tok = app.net.accounts.token;
    if (!tok || !app.net.accounts.current) return 'Make a free account to collect daily rewards';
    if (rewardStore.getState().busy) return '';
    rewardStore.setState({ busy: true });
    try {
        const r = await app.net.accounts.call('reward', { tok, claim: true });
        if (!r.ok) return r.e;
        rewardStore.setState({ v: r.v, got: r.got });
        if (r.got) await (app.net.accounts as { refresh?: () => Promise<void> }).refresh?.();
        if (r.got) void loadPass();   // the daily login gives Wobble Pass XP too
        return r.got ? '' : 'Already collected today · come back tomorrow!';
    } catch { return 'Couldn\'t reach the server · try again'; }
    finally { rewardStore.setState({ busy: false }); }
}

/** "5h 12m" until the next reward */
export function untilText(ms: number): string {
    const m = Math.max(1, Math.ceil(ms / 60000)), h = Math.floor(m / 60);
    return h ? `${h}h ${m % 60}m` : `${m}m`;
}

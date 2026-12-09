// Daily challenges, for the UI: today's three, my streak, and the last payout to celebrate. The server keeps them
// (src/server/challenges.ts; the rules are in shared/challenges.ts). Every stats report a match sends is answered
// with where they stand, so this fills in as you play; the Challenges screen also asks when it opens.

import { createStore } from 'zustand/vanilla';
import type { DailyView, Payout } from '../../shared/challenges';
import type { NetClient } from '../net/types';
import { toast } from './hud';

export interface DailyState {
    /** what the server last said (null: not asked yet, or a guest) */
    d: DailyView | null;
    /** the last time a challenge paid, for the screen to celebrate: what it paid and a counter that goes up each time */
    got: { pay: Payout; n: number } | null;
    /** the last request failed: what went wrong */
    error: string;
}

export const dailyStore = createStore<DailyState>(() => ({ d: null, got: null, error: '' }));

/** a payout as the toast says it: "+50 Wobux · Challenge complete" */
export const payText = (p: Payout): string => `+${p.n} Wobux · ${p.lines.map((l) => l.why).join(' · ')}`;

/** the server said where today's challenges stand (and maybe paid some) */
export function takeDaily(d: DailyView, got: Payout | null): void {
    dailyStore.setState((s) => ({ d, error: '', got: got ? { pay: got, n: (s.got?.n ?? 0) + 1 } : s.got }));
    if (got) toast(payText(got), 4500);
}

/** ask the server for today's challenges (logged in only) */
export async function loadDaily(net: NetClient): Promise<void> {
    const tok = net.accounts.token;
    if (!tok || !net.accounts.current) { dailyStore.setState({ d: null, error: '' }); return; }
    const r = await net.accounts.call('daily', { tok });
    if (net.accounts.token !== tok) return;
    if (r.ok) takeDaily(r.d, null);
    else dailyStore.setState({ error: r.e });
}

/** follow the net client: stats answers fill the store, and logging out empties it */
export function bindDaily(net: NetClient): () => void {
    let who = '';
    const asked = new Set<string>();
    const offs = [
        net.on('daily', (d, got) => takeDaily(d, got)),
        net.on('account', (a) => {
            const u = a?.u ?? '';
            if (u !== who || (u && !dailyStore.getState().d)) {
                if (u !== who) dailyStore.setState({ d: null, got: null, error: '' });
                who = u;
                // logged in: fetch today's set so the pause screen can show it (once per login, not per stats report)
                if (u && !asked.has(u)) { asked.add(u); void loadDaily(net); }
            }
        }),
    ];
    return () => { for (const off of offs) off(); };
}

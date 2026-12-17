// The Wobble Pass on this side (shared/pass.ts has the rules and rewards; the server keeps the XP and the claims):
// the pass as the server last said, the screen being open, and what a claim just paid. XP comes in from stat reports
// (`px`), finished job shifts and the daily login; going up a level says so with a toast.

import { createStore } from 'zustand/vanilla';
import type { NetClient } from '../net/types';
import { claimable, levelOfXp, type PassGot, type PassTrack, type PassView } from '../../shared/pass';
import { toast } from './hud';
import { accountStore, setAccount } from './account';
import { reloadCredits } from './credits';
import { onJobPaid } from './jobs';

export interface PassState {
    v: PassView | null;
    open: boolean;
    busy: boolean;
    /** what the last claim paid (for the reveal) and a counter */
    got: { list: PassGot[]; n: number } | null;
}

export const passStore = createStore<PassState>(() => ({ v: null, open: false, busy: false, got: null }));

let net: NetClient | null = null;

export const openPass = (): void => { passStore.setState({ open: true }); void loadPass(); };
export const closePass = (): void => passStore.setState({ open: false });

/** how many rewards are ready to claim */
export const readyCount = (v: PassView | null): number => (v ? claimable(v).length : 0);

export async function loadPass(): Promise<void> {
    const tok = net?.accounts.token;
    if (!net || !tok) { passStore.setState({ v: null }); return; }
    const r = await net.accounts.call('pass', { tok });
    if (r.ok) setView(r.v);
}

/** claim one level's reward, or (no lv) everything ready */
export async function claimPass(lv?: number, track?: PassTrack): Promise<string> {
    const tok = net?.accounts.token;
    if (!net || !tok || passStore.getState().busy) return '';
    passStore.setState({ busy: true });
    const r = await net.accounts.call('pass', { tok, claim: true, ...(lv !== undefined ? { lv, track } : {}) });
    passStore.setState({ busy: false });
    if (!r.ok) return r.e;
    setView(r.v);
    if (r.acct) setAccount(r.acct);
    if (r.got?.some((g) => g.r.k === 'chips')) void reloadCredits();
    if (r.got?.length) passStore.setState((s) => ({ got: { list: r.got!, n: (s.got?.n ?? 0) + 1 } }));
    return '';
}

/** a new view: say so if it went up a level */
function setView(v: PassView): void {
    const was = passStore.getState().v;
    passStore.setState({ v });
    if (was && was.season === v.season) {
        const a = levelOfXp(was.xp).lv, b = levelOfXp(v.xp).lv;
        if (b > a) toast(`Wobble Pass level ${b}! Rewards are waiting`, 3200);
    }
}

/** XP went up somewhere: show it (and go up a level if it did) */
function xpNow(xp: number): void {
    const v = passStore.getState().v;
    if (v) setView({ ...v, xp });
    else void loadPass();
}

/** app wiring: read the pass on log in, and follow XP as it comes in */
export function bindPass(n: NetClient): () => void {
    net = n;
    const offs = [
        n.on('px', (xp) => xpNow(xp)),
        onJobPaid(() => { void loadPass(); }),
        n.on('status', (st) => { if (st === 'on') void loadPass(); }),
        accountStore.subscribe((s, p) => { if (s.acct?.u !== p.acct?.u) void loadPass(); }),
    ];
    void loadPass();
    return () => offs.forEach((f) => f());
}

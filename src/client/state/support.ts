// Supporters and the New Server Fund, for the UI (the ranks and perks are in shared/support.ts; the server keeps who
// gave what). ui/support/bind.ts keeps this in step with the World; the Supporters screen reads the Wall of Thanks
// over HTTP (loadSupport).

import { createStore } from 'zustand/vanilla';
import type { NetClient } from '../net/types';
import type { FundView, SupEvent, SupMe, SupTag, SupThanks, SupportView } from '../../shared/support';

/** a moment shown big on screen for a few seconds: a public supporter event, or a fund milestone */
export type SupMomentIn = { k: 'ev'; e: SupEvent } | { k: 'ms'; ms: number; fund: FundView } | { k: 'join'; name: string; sup: SupTag };
export type SupMoment = { id: number; at: number } & SupMomentIn;

export interface SupportState {
    /** the New Server Fund (null until the server says) */
    fund: FundView | null;
    /** my own support (accounts only) */
    me: SupMe | null;
    /** my tag, as everyone sees it */
    mine: SupTag | null;
    /** the Supporters screen's data (the Wall of Thanks), and whether it's loading */
    view: SupportView | null;
    loading: boolean;
    loadErr: string;
    /** a thank-you waiting to be shown to me */
    thanks: SupThanks | null;
    /** moments waiting to be shown, oldest first */
    moments: SupMoment[];
    /** when I last launched fireworks (my own clock), for the countdown on the button */
    fwAt: number;
}

export const supportStore = createStore<SupportState>(() => ({
    fund: null, me: null, mine: null, view: null, loading: false, loadErr: '', thanks: null, moments: [], fwAt: 0,
}));

let momentId = 0;
/** queue a moment (at most a few wait, so a burst of gifts doesn't keep the screen busy for a minute) */
export function pushMoment(m: SupMomentIn): void {
    const next: SupMoment[] = [...supportStore.getState().moments, { ...m, id: ++momentId, at: Date.now() }];
    supportStore.setState({ moments: next.slice(-4) });
}
export function dropMoment(id: number): void {
    supportStore.setState(s => ({ moments: s.moments.filter(m => m.id !== id) }));
}

/** fetch the Supporters screen's data (anyone; with a login it includes mine) */
export async function loadSupport(net: NetClient): Promise<void> {
    supportStore.setState({ loading: true, loadErr: '' });
    const tok = net.accounts.token;
    const r = await net.accounts.call('support', tok ? { tok } : {});
    if (!r.ok) { supportStore.setState({ loading: false, loadErr: r.e }); return; }
    supportStore.setState(s => ({ loading: false, view: r.v, fund: r.v.fund, me: r.v.me ?? s.me }));
}

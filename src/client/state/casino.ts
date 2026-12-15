// Which casino machine's screen is open (a slot machine, a Plinko cabinet, a Mines cabinet, the cashier), for the UI. The town's
// machines open it; the UI draws it and closes it. While one is open the town takes no keys (ui/wiring.ts).

import { createStore } from 'zustand/vanilla';
import { accountStore } from './account';
import type { CasinoBoard } from '../../shared/casino/bank';

/** signup: a guest tried to play (the casino plays for Wobux, which live on an account) */
export type CasinoPanel = { k: 'slots'; i: number } | { k: 'plinko'; i: number } | { k: 'mines'; i: number } | { k: 'cashier' } | { k: 'signup' };

export interface CasinoState {
    panel: CasinoPanel | null;
    /** the machine someone is playing right now, as the town shows it (its screen and lights): machine index -> until when (ms) */
    busy: Record<string, number>;
    /** the last spin on each slot machine, so its 3D screen shows the same reels: machine index -> stops */
    stops: Record<number, number[]>;
    /** I'm in the casino building (the HUD shows my credits) */
    inside: boolean;
    /** the board above the cashier (today's biggest wins and totals), as the server last said; null before the first read */
    board: CasinoBoard | null;
}

export const casinoStore = createStore<CasinoState>(() => ({ panel: null, busy: {}, stops: {}, inside: false, board: null }));

/** a guest gets the signup panel instead of a machine or a table */
export function casinoGate(): boolean {
    if (accountStore.getState().acct) return true;
    casinoStore.setState({ panel: { k: 'signup' } });
    return false;
}
export const openCasino = (p: CasinoPanel): void => { if (casinoGate()) casinoStore.setState({ panel: p }); };
export const closeCasino = (): void => casinoStore.setState({ panel: null });

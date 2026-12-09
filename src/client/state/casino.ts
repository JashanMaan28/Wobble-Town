// Which casino machine's screen is open (a slot machine, a Plinko cabinet, the cashier), for the UI. The town's
// machines open it; the UI draws it and closes it. While one is open the town takes no keys (ui/wiring.ts).

import { createStore } from 'zustand/vanilla';

export type CasinoPanel = { k: 'slots'; i: number } | { k: 'plinko'; i: number } | { k: 'cashier' };

export interface CasinoState {
    panel: CasinoPanel | null;
    /** the machine someone is playing right now, as the town shows it (its screen and lights): machine index -> until when (ms) */
    busy: Record<string, number>;
    /** the last spin on each slot machine, so its 3D screen shows the same reels: machine index -> stops */
    stops: Record<number, number[]>;
}

export const casinoStore = createStore<CasinoState>(() => ({ panel: null, busy: {}, stops: {} }));

export const openCasino = (p: CasinoPanel): void => casinoStore.setState({ panel: p });
export const closeCasino = (): void => casinoStore.setState({ panel: null });

// What the admins put on for everyone, as the World last said: the town events (the hologram over the Community
// Center shows them) and a Wobux rain (its banner, and the coins falling in town: town/wobuxRain.ts). Wobux the admins
// hand me pop up here too.

import { createStore } from 'zustand/vanilla';
import type { NetClient, Off } from '../net/types';
import type { RainCoin, RainView, TownEvent } from '../../shared/townEvents';
import { toast } from './hud';

export interface TownLive {
    events: TownEvent[];
    /** a rain still dropping coins (its banner shows), or null */
    rain: RainView | null;
    /** the rain coins dropped and not yet picked up, by id */
    coins: ReadonlyMap<number, RainCoin>;
    /** coins just taken: by me (with what it paid) or someone else, for the pop where it was */
    gone: { id: number; mine: boolean }[];
    /** "+N" pops for Wobux I got from a coin (seq so the same amount twice still pops twice) */
    pops: { seq: number; n: number }[];
}

export const liveStore = createStore<TownLive>(() => ({ events: [], rain: null, coins: new Map(), gone: [], pops: [] }));

let popSeq = 0;

export function bindTownLive(net: NetClient): Off {
    liveStore.setState({ events: net.townEvents, rain: net.rain.r, coins: new Map(net.rain.coins.map((c) => [c.id, c])) });
    // my Wobux balance: the account view is the server's, so ask for it again (once, after a burst of coins)
    let refreshT: ReturnType<typeof setTimeout> | null = null;
    const refresh = (): void => {
        if (refreshT) clearTimeout(refreshT);
        refreshT = setTimeout(() => { refreshT = null; void (net.accounts as { refresh?: () => Promise<void> }).refresh?.(); }, 900);
    };
    const offs = [
        net.on('tevs', (l) => liveStore.setState({ events: l })),
        net.on('live', (m) => {
            const s = liveStore.getState();
            switch (m.t) {
                case 'wbx':
                    if (m.why === 'pay') toast(`The admins gave everyone ${m.n.toLocaleString('en-US')} Wobux!`, 3200);
                    else liveStore.setState({ pops: [...s.pops.slice(-5), { seq: ++popSeq, n: m.n }] });
                    refresh();
                    return;
                case 'rain':
                    liveStore.setState({ rain: m.r });
                    return;
                case 'coin': {
                    const coins = new Map(s.coins);
                    for (const c of m.c) coins.set(c.id, c);
                    liveStore.setState({ coins });
                    return;
                }
                case 'coinx': {
                    if (!s.coins.has(m.id)) return;
                    const coins = new Map(s.coins);
                    coins.delete(m.id);
                    liveStore.setState({ coins, gone: [...s.gone.slice(-20), { id: m.id, mine: !!m.by && m.by === net.id }] });
                    return;
                }
            }
        }),
        // a new connection hears the rain again (and its coins): start from nothing
        net.on('welcome', () => liveStore.setState({ rain: null, coins: new Map(), gone: [] })),
    ];
    return () => { for (const f of offs) f(); if (refreshT) clearTimeout(refreshT); };
}

/** a pop has been shown: take it out */
export function dropPop(seq: number): void {
    liveStore.setState((s) => ({ pops: s.pops.filter((p) => p.seq !== seq) }));
}

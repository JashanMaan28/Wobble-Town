// The Wobble Arena (the casino's betting room) as the client sees it: what the big screen shows, my bet, and whether
// I'm in the room. The server runs the matches and holds the bets (server/arena.ts); shared/arena.ts has the rules.
//
// Walking into the room tells the server ('in'), which starts sending the screen's state and the match; walking out
// stops it. The screen (town/casino/arena.ts) takes the match frames from `arenaFeed`; the betting panel
// (ui/casino/Arena.tsx) reads the store and bets through `arenaBet`.

import { createStore } from 'zustand/vanilla';
import type { ArenaMine, ArenaPub, Fighter } from '../../shared/arena';
import type { Json } from '../../shared/protocol';
import type { NetClient } from '../net/types';
import { reloadCredits } from './credits';
import { toast } from './hud';

export interface ArenaState {
    /** I'm standing in the betting room */
    inside: boolean;
    /** the screen's state, as the server last sent it; null before the first */
    pub: ArenaPub | null;
    /** when the phase's countdown ends (performance.now() ms) */
    endsAt: number;
    /** my bet on the match now (f null: none) */
    mine: ArenaMine | null;
    /** the last bet of mine that was settled: what came back */
    paid: ArenaMine | null;
    /** a bet on its way to the server */
    sending: boolean;
}

export const arenaStore = createStore<ArenaState>(() => ({ inside: false, pub: null, endsAt: 0, mine: null, paid: null, sending: false }));

/** the match as it streams in, for the screen: frames (Wobbly Soccer's spectator frames) and reliable events */
export interface ArenaFeed {
    frame: Set<(b: Uint8Array) => void>;
    event: Set<(at: number, e: Json) => void>;
}
export const arenaFeed: ArenaFeed = { frame: new Set(), event: new Set() };

let net: NetClient | null = null;

function unb64(s: string): Uint8Array {
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
}

/** app.ts: listen to the server's arena messages (and tell it again where I am after a reconnect) */
export function bindArena(n: NetClient): void {
    net = n;
    n.on('welcome', () => { if (arenaStore.getState().inside) n.arena({ k: 'in' }); });
    n.on('arena', (m) => {
        const st = arenaStore.getState();
        if (m.k === 'pub') {
            const p = m.s;
            // a new match: last match's bet is history
            const mine = st.mine && st.mine.m === p.m ? st.mine : null;
            arenaStore.setState({ pub: p, endsAt: performance.now() + p.left, mine });
            return;
        }
        if (m.k === 'f') { const b = unb64(m.b); for (const f of arenaFeed.frame) f(b); return; }
        if (m.k === 'ev') { for (const f of arenaFeed.event) f(m.at, m.e); return; }
        // my own bet
        const d = m.d;
        if (d.err) {
            arenaStore.setState({ sending: false, mine: d.f !== null ? d : st.mine });
            toast(d.err, 2600);
            return;
        }
        if (d.paid !== undefined) {
            arenaStore.setState({ paid: d, mine: st.mine?.m === d.m ? { ...d } : st.mine });
            void reloadCredits();
            return;
        }
        arenaStore.setState({ mine: d, sending: false });
        void reloadCredits();
    });
}

/** the town: I walked into the betting room, or out of it */
export function arenaInside(on: boolean): void {
    if (on === arenaStore.getState().inside) return;
    arenaStore.setState({ inside: on, ...(on ? {} : { pub: null, mine: null, sending: false }) });
    net?.arena({ k: on ? 'in' : 'out' });
}

/** back fighter `f` with `cents` more (the server checks everything: the phase, the limit, my credits) */
export function arenaBet(f: Fighter, cents: number): void {
    if (!net || arenaStore.getState().sending) return;
    arenaStore.setState({ sending: true });
    net.arena({ k: 'bet', f, c: cents });
    // no answer (a dropped connection): let the button work again
    setTimeout(() => { if (arenaStore.getState().sending) arenaStore.setState({ sending: false }); }, 6000);
}

/** seconds left on the phase's countdown */
export const arenaSecsLeft = (s: ArenaState, now = performance.now()): number => Math.max(0, Math.ceil((s.endsAt - now) / 1000));

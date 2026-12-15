// Wobble Hold'em's dealer (casinokit/host.ts): the PokerSim, as the server (online) or this browser (alone) runs it.

import { isNum, type HostEnv, type Msg, type RigResult, type SeatMoney, type TableHost } from '../casinokit/host';
import { BUYS, PokerSim, type Hello, type Pub } from './sim';
import { BLINDS } from './consts';

export interface PokerHostOpts {
    /** the big blind (one of BLINDS; anything else is 10) */
    bb: number;
    /** the bots from the roster */
    bots: { id: string; nm: string }[];
    /** a chair to keep for someone until their hello arrives (alone: mine) */
    keep?: { id: string; seat: number };
}

export const blindOf = (v: unknown): number => (BLINDS as readonly number[]).includes(Number(v)) ? Number(v) : 10;

export class PokerHost implements TableHost<Pub> {
    readonly sim: PokerSim;

    constructor(o: PokerHostOpts, private env: HostEnv) {
        const bb = blindOf(o.bb);
        this.sim = new PokerSim({ sb: Math.max(1, Math.floor(bb / 2)), bb, bots: o.bots, rng: env.rng, taken: env.blocked, keep: o.keep });
    }

    hello(id: string, d: Msg): void {
        const h: Hello = {
            w: isNum(d.w) ? Math.max(0, Math.floor(d.w)) : 0,
            want: isNum(d.want) ? Math.trunc(d.want) : -1,
            nm: typeof d.nm === 'string' && d.nm.trim() ? d.nm.trim().slice(0, 24) : this.env.nameOf(id),
            buy: isNum(d.buy) && (BUYS as readonly number[]).includes(d.buy) ? d.buy : 100,
        };
        this.sim.hello(id, h);
    }

    act(id: string, a: Msg): void { this.sim.act(id, a); }
    gone(id: string): void { this.sim.gone(id); }
    step(now: number): void { this.sim.step(now); }
    takePub(): Pub | null { return this.sim.dirty ? this.sim.pub() : null; }

    takeTells(): { id: string; d: Msg }[] {
        const out = this.sim.tells.map((t) => ({ id: t.id, d: { k: 'hole', hand: t.hn, cards: t.cards } as Msg }));
        this.sim.tells.length = 0;
        return out;
    }

    money(pub: Pub): SeatMoney[] {
        return pub.seats.flatMap((q) => (q && !q.bot ? [{ id: q.id, sit: q.sit, stack: q.stack }] : []));
    }

    rig(r: Msg): RigResult {
        if (r.clear) { this.sim.rigWin = null; return { ok: true, note: 'Hold\'em: the deck decides again' }; }
        const p = typeof r.win === 'string' ? this.sim.T.seats.find((q) => q?.id === r.win) : undefined;
        if (!p) return { ok: false, note: 'They aren\'t sitting at the Hold\'em table' };
        this.sim.rigWin = p.id;
        return { ok: true, note: `Hold'em: ${p.nm} gets a royal flush next hand (as long as they don't fold)` };
    }
}

// Wobble Roulette's dealer (casinokit/host.ts): the RouletteTable, as the server (online) or this browser (alone) runs it.

import { isNum, isObj, type HostEnv, type Msg, type RigResult, type SeatMoney, type TableHost } from '../casinokit/host';
import { isTutVote } from '../casinokit/tutorial';
import { DEFAULT_MAX, isTableMax, type Bets } from './rules';
import { RouletteTable, type ActError, type RoulettePub } from './sim';

export const tableMaxOf = (v: unknown): number => isTableMax(Number(v)) ? Number(v) : DEFAULT_MAX;

export class RouletteHost implements TableHost<RoulettePub> {
    readonly T: RouletteTable;
    private tells: { id: string; d: Msg }[] = [];

    constructor(max: unknown, private env: HostEnv) {
        this.T = new RouletteTable(tableMaxOf(max), env.rng);
    }

    hello(id: string, d: Msg, now: number): void {
        const w = isNum(d.w) ? d.w : 0, want = isNum(d.want) ? Math.trunc(d.want) : -1;
        const nm = typeof d.nm === 'string' && d.nm.trim() ? d.nm.trim() : this.env.nameOf(id);
        this.T.seat(id, nm, w, want, (i) => !!this.T.s.seats[i] || !!this.env.blocked?.(i));
        this.T.tick(now);
    }

    act(id: string, a: Msg, now: number): void {
        const T = this.T;
        let err: ActError | null = null;
        if (a.a === 'put' && isObj(a.b)) {
            const b: Bets = {};
            for (const [k, c] of Object.entries(a.b)) { if (!isNum(c)) { err = 'bad-amount'; break; } b[k] = c; }
            if (!err) err = T.place(id, b);
        } else if (a.a === 'take' && typeof a.k === 'string') err = T.take(id, a.k, isNum(a.c) ? a.c : undefined);
        else if (a.a === 'clear') err = T.clear(id);
        else if (a.a === 'go') err = T.go(id, now);
        else if (a.a === 'tut' && isTutVote(a.v)) err = T.tutVote(id, a.v, now);
        T.tick(now);
        if (err) this.tells.push({ id, d: { err } });
    }

    gone(id: string): void { this.T.leave(id); }
    step(now: number): void { this.T.tick(now); }
    takePub(): RoulettePub | null { return this.T.dirty ? this.T.pub() : null; }
    takeTells(): { id: string; d: Msg }[] { const t = this.tells; this.tells = []; return t; }

    money(pub: RoulettePub): SeatMoney[] {
        return pub.seats.flatMap((s) => (s ? [{ id: s.id, sit: s.sit, stack: s.stack }] : []));
    }

    rig(r: Msg): RigResult {
        if (r.clear) { this.T.rigN = null; return { ok: true, note: 'Roulette: the wheel decides again' }; }
        const n = r.n;
        if (!isNum(n) || !Number.isInteger(n) || n < 0 || n > 36) return { ok: false, note: 'Pick a number from 0 to 36' };
        this.T.rigN = n;
        return { ok: true, note: `Roulette: the next spin lands on ${n}` };
    }
}

// The table's network, the same for every casino table. The dealer (a TableHost: casinokit/host.ts) holds the truth
// and publishes a public state (`Pub`, plain JSON with a version `v`); players send it their actions; it can tell one
// player something only they may know (a poker hand).
//
// Online the dealer is the server (server/tables.ts, in the World): stacks are real credits, so no player's browser
// deals, shuffles or decides anyone's chips, and a public state is only ever taken from the server. Alone there's no
// network: this browser runs the same host itself and every call comes straight back, so a game is written once.
//
//   everyone: onPub(pub)               a newer public state: draw from this
//             onPrivate(d)             something only I may see (my cards, an error)
//             link.act(a)              send the dealer an action
//             link.hello(d)            sit down (sent again every 1.5 s until the first state arrives)
//
// Times in a pub are on the shared clock (link.now(): the server's clock online), so a countdown is the same for a
// player who drops in halfway through it.

import type { Json } from '../../../shared/protocol';
import type { GameId } from '../../../shared/games';
import type { Off } from '../../net/types';
import type { MatchContext } from '../types';
import { isObj, type Msg, type PubBase, type TableHost } from './host';

export type { Msg, PubBase } from './host';

export interface LinkHooks<Pub extends PubBase> {
    onPub(pub: Pub, from: string): void;
    onPrivate?(d: Msg, from: string): void;
    /** check a public state from the network (anything else is dropped) */
    isPub(d: unknown): d is Pub;
    /** the credits the server holds for me at this table changed (online only) */
    onBalance?(cents: number): void;
}

/** who a server message comes from, for the hooks */
export const SERVER = 'server';

export class TableLink<Pub extends PubBase> {
    /** the newest public state */
    last: Pub | null = null;
    private offs: Off[] = [];
    private helloT = 0;
    private helloD: Msg = {};
    private t0 = performance.now();
    private disposed = false;
    /** alone: the dealer, run here */
    private host: TableHost<Pub> | null = null;
    private v = 0;
    /** online: the server's table run whose versions we're following */
    private epoch = -1;

    /**
     * `g`: which table. `makeHost`: the dealer, for playing alone. `clock`: the table's time alone (a paused menu
     * stops it); online it's always the server's.
     */
    constructor(readonly ctx: MatchContext, readonly g: GameId, private h: LinkHooks<Pub>, makeHost: () => TableHost<Pub>, private clock?: () => number) {
        if (this.online) {
            const net = ctx.net!;
            this.offs.push(net.on('table', (m) => this.onServer(m)));
        } else this.host = makeHost();
    }

    /** the server deals (I'm at a table in a room); alone, this browser does */
    get online(): boolean { return !!this.ctx.mesh && !!this.ctx.net; }
    get me(): string { return this.ctx.me; }

    /** the shared clock in ms (the server's online; this browser's alone) */
    now(): number { return this.ctx.net ? this.ctx.net.serverNow() : performance.now() - this.t0 + 1e6; }
    private hostNow(): number { return this.clock ? this.clock() : this.now(); }

    /** send the dealer an action */
    act(a: Msg): void {
        if (this.disposed || this.ctx.watching) return;
        if (this.host) { const H = this.host; queueMicrotask(() => { if (!this.disposed) { H.act(this.me, a, this.hostNow()); this.flush(); } }); return; }
        this.ctx.net?.table('act', a as Json);
    }

    /** sit down (who I am, which seat I want, my credits alone): sent now and again until the first pub arrives */
    hello(d: Msg = {}): void {
        this.helloD = d;
        this.helloT = 0;
        this.sendHello();
    }

    private sendHello(): void {
        if (this.disposed || this.ctx.watching) return;
        if (this.host) { const H = this.host, d = this.helloD; queueMicrotask(() => { if (!this.disposed) { H.hello(this.me, d, this.hostNow()); this.flush(); } }); return; }
        this.ctx.net?.table('hi', this.helloD as Json);
    }

    /** every frame: alone, run the dealer; online, say hello again until the table answers */
    frame(dt: number): void {
        if (this.disposed) return;
        if (this.host) { this.host.step(this.hostNow()); this.flush(); return; }
        if (!this.last && !this.ctx.watching) {
            this.helloT += dt;
            if (this.helloT > 1.5) { this.helloT = 0; this.sendHello(); }
        }
    }

    /** alone: hand on what the dealer published and told me */
    private flush(): void {
        const H = this.host;
        if (!H || this.disposed) return;
        const pub = H.takePub();
        if (pub) { pub.v = ++this.v; this.last = pub; this.h.onPub(pub, this.me); }
        for (const t of H.takeTells()) if (t.id === this.me) this.h.onPrivate?.(t.d, this.me);
    }

    /** the server dealer said something */
    private onServer(m: { g: GameId; e: number; k: string; s?: unknown; d?: unknown; c?: number }): void {
        if (this.disposed || m.g !== this.g) return;
        if (m.k === 'pub') {
            if (!this.h.isPub(m.s)) return;
            const s = m.s;
            // versions count up within one run of the table; a new run (the server restarted it) starts again
            if (this.last && m.e === this.epoch && s.v <= this.last.v) return;
            this.epoch = m.e;
            this.last = s;
            this.h.onPub(s, SERVER);
        } else if (m.k === 'priv') {
            if (isObj(m.d)) this.h.onPrivate?.(m.d as Msg, SERVER);
        } else if (m.k === 'bal') {
            if (typeof m.c === 'number' && Number.isFinite(m.c) && m.c >= 0) this.h.onBalance?.(m.c);
        }
    }

    dispose(): void {
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
    }
}

// The table's network, the same for every casino table. One player (the sim) holds the truth and publishes a public
// state (`Pub`, plain JSON with a version `v`) to everyone; players send the sim their actions; the sim can tell one
// player something only they may know (a poker hand). Alone there's no network and every call goes straight back to
// this browser, so a game is written once.
//
//   sim:      link.publish(pub)        everyone (me too, through onPub) gets it; sent again every few seconds
//             onAct(from, act)         an action from a player (alone: from me)
//             link.tell(id, d)         a private message (to me: through onPrivate)
//             onHello(from, d)         someone arrived (drop-in) or asked for the state again; they get the newest pub
//   everyone: onPub(pub, from)         a newer public state (the sim's own too): draw from this
//             link.act(a)              send the sim an action
//             link.hello(d)            done for you at start (and again every 1.5 s until the first pub arrives)
//   sim change: the new sim gets onBecomeSim(lastPub) and rebuilds its truth from it.
//
// Times in a pub are on the shared clock (link.now(): the server's clock online), so a countdown is the same for a
// player who drops in halfway through it.

import type { Json } from '../../../shared/protocol';
import type { Off } from '../../net/types';
import type { MatchContext } from '../types';

export type Msg = Record<string, Json>;
export interface PubBase { v: number }

export interface LinkHooks<Pub extends PubBase> {
    onPub(pub: Pub, from: string): void;
    /** sim only */
    onAct(from: string, act: Msg): void;
    /** sim only: someone said hello (`d` is what they sent with it) */
    onHello?(from: string, d: Msg): void;
    onPrivate?(d: Msg, from: string): void;
    /** I just became the sim mid-game: rebuild the truth from the newest public state (null = none seen) */
    onBecomeSim?(last: Pub | null): void;
    /** check a public state from the network (anything else is dropped) */
    isPub(d: unknown): d is Pub;
}

const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d) && !(d instanceof Uint8Array);

export class TableLink<Pub extends PubBase> {
    /** the newest public state */
    last: Pub | null = null;
    private lastFrom = '';
    private offs: Off[] = [];
    private helloT = 0;
    private helloD: Msg = {};
    private resendT = 0;
    private t0 = performance.now();
    private disposed = false;

    constructor(readonly ctx: MatchContext, private h: LinkHooks<Pub>) {
        if (ctx.mesh) this.offs.push(ctx.mesh.on('message', (from, d) => this.onMessage(from, d)));
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get isSim(): boolean { return !this.ctx.watching && this.ctx.isSim(); }
    get me(): string { return this.ctx.me; }

    /** the shared clock in ms (the server's online; this browser's alone) */
    now(): number { return this.ctx.net ? this.ctx.net.serverNow() : performance.now() - this.t0 + 1e6; }

    /** sim: publish a new public state (give it v one higher than the last; publish() sets it for you) */
    publish(pub: Pub): void {
        if (this.disposed) return;
        pub.v = (this.last?.v ?? 0) + 1;
        this.last = pub; this.lastFrom = this.me;
        this.resendT = 0;
        if (this.ctx.mesh) this.ctx.mesh.send({ k: 'pub', s: pub as unknown as Json });
        this.h.onPub(pub, this.me);
    }

    /** send the sim an action (alone, or when I'm the sim: handled here, right after this call) */
    act(a: Msg): void {
        if (this.disposed || this.ctx.watching) return;
        if (!this.ctx.mesh || this.isSim) { queueMicrotask(() => { if (!this.disposed && this.isSim) this.h.onAct(this.me, a); }); return; }
        this.ctx.mesh.send({ k: 'act', a }, { to: this.ctx.simId() });
    }

    /** sim: something only `id` should see */
    tell(id: string, d: Msg): void {
        if (this.disposed) return;
        if (id === this.me) { queueMicrotask(() => { if (!this.disposed) this.h.onPrivate?.(d, this.me); }); return; }
        this.ctx.mesh?.send({ k: 'priv', d }, { to: id });
    }

    /** say hello to the sim (who I am, which seat I want, my credits): sent now and again until the first pub arrives */
    hello(d: Msg = {}): void {
        this.helloD = d;
        this.helloT = 0;
        this.sendHello();
    }

    private sendHello(): void {
        if (this.disposed || this.ctx.watching) return;
        if (!this.ctx.mesh || this.isSim) { const d = this.helloD; queueMicrotask(() => { if (!this.disposed && this.isSim) this.h.onHello?.(this.me, d); }); return; }
        this.ctx.mesh.send({ k: 'hi', d: this.helloD }, { to: this.ctx.simId() });
    }

    /** every frame: hellos until answered, and the sim sends its state again now and then */
    frame(dt: number): void {
        if (this.disposed) return;
        if (this.isSim) {
            this.resendT += dt;
            if (this.resendT > 4 && this.last && this.ctx.mesh) { this.resendT = 0; this.ctx.mesh.send({ k: 'pub', s: this.last as unknown as Json }); }
        } else if (!this.last && !this.ctx.watching) {
            this.helloT += dt;
            if (this.helloT > 1.5) { this.helloT = 0; this.sendHello(); }
        }
    }

    /** the runner's onSimChange: pass it on */
    simChanged(_sim: string, mine: boolean): void {
        if (mine && !this.ctx.watching) this.h.onBecomeSim?.(this.last);
        else if (!mine && !this.ctx.watching) this.sendHello();   // so the new sim knows I'm here (and seats me again if it must)
    }

    private onMessage(from: string, d: unknown): void {
        if (this.disposed || !isObj(d) || from === this.me) return;
        if (d.k === 'pub') {
            if (!this.h.isPub(d.s)) return;
            const s = d.s;
            // versions count up on one sim's table; a new sim's first state always counts (it may be a step behind)
            if (this.last && from === this.lastFrom && s.v <= this.last.v) return;
            if (this.isSim && from !== this.ctx.simId()) return;   // an old sim's last word, after I took over
            this.last = s; this.lastFrom = from;
            this.h.onPub(s, from);
        } else if (d.k === 'act') {
            if (this.isSim && isObj(d.a)) this.h.onAct(from, d.a as Msg);
        } else if (d.k === 'hi') {
            if (!this.isSim) return;
            if (this.last) this.ctx.mesh?.send({ k: 'pub', s: this.last as unknown as Json }, { to: from });
            this.h.onHello?.(from, isObj(d.d) ? d.d as Msg : {});
        } else if (d.k === 'priv') {
            if (from === this.ctx.simId() && isObj(d.d)) this.h.onPrivate?.(d.d as Msg, from);
        }
    }

    dispose(): void {
        this.disposed = true;
        for (const off of this.offs) off();
        this.offs = [];
    }
}

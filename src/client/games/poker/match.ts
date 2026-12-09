// A Wobble Hold'em table, played inside the town: you sit in your chair, the camera looks over your shoulder at the
// felt, and people walking by see everyone sitting there.
//
// Who does what (the casino kit's TableLink):
//   the sim     runs the table (sim.ts): seats whoever says hello, deals, runs the bots and the clock, publishes the
//               public state, and tells each player their own two cards ({ k: 'hole' }, to them alone).
//   a player    draws the public state, holds only their own cards, sends their actions to the sim.
//   watching    draws the public state; sends nothing.
//   alone       the same with no network: I'm the sim and every call comes straight back.
// The sim leaving mid-hand: the new sim calls the hand off (everyone gets back what they put in) and deals again.
// Your chips are your credits: StackSync turns every change to your stack into a change to your wallet.
// The dealer's tutorial: seated people vote ({k:'tut', v}); the sim runs it between hands and the dealer says each step
// as it comes up (casinokit/tutorial.ts, the steps in lesson.ts).

import type { Input } from '../../engine/input';
import { toast } from '../../state/hud';
import { balance, fmtC } from '../../state/credits';
import type { Json } from '../../../shared/protocol';
import type { MatchContext } from '../types';
import { cardText, isCard, type Card } from '../casinokit/cards';
import { TableLink, type Msg } from '../casinokit/link';
import { dealerOf } from '../casinokit/people';
import { SeatControl } from '../casinokit/seat';
import { casinoSound, type CasinoSound } from '../casinokit/sound';
import { isTutPub, newStep, tutEnded, tutOn, tutView, type TutVote } from '../casinokit/tutorial';
import { StackSync } from '../casinokit/stack';
import { seatTaken, WANT } from '../casinokit/table';
import { handName, rate, ranksName } from './eval';
import { BLINDS, GEO, N_SEATS, TURN_SECS } from './geo';
import { LESSON } from './lesson';
import { legalOf, live, type PubSeat } from './rules';
import { BUYS, PokerSim, type Hello, type Pub, type PubEv, type SimOpts } from './sim';
import { pokerActions, pokerClock, pokerLive, pokerStore, resetPokerHud, type SeatRow } from './store';
import { addTable } from './table';
import { PokerView } from './view';

const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d);
const isPub = (d: unknown): d is Pub =>
    isObj(d) && typeof d.v === 'number' && typeof d.ph === 'string' && typeof d.hn === 'number' && Array.isArray(d.seats) && d.seats.length === N_SEATS
    && Array.isArray(d.board) && Array.isArray(d.pots) && Array.isArray(d.ev) && Array.isArray(d.shown) && Array.isArray(d.wins) && Array.isArray(d.bl)
    && isTutPub(d.tut);

/** "a Flush", "Two Pair", "a Pair" */
const withHand = (h: string): string => (/^(Two Pair|Three of a Kind|Four of a Kind|High Card)$/.test(h) ? h : `a ${h}`);
const ACT_WORD: Record<string, string> = { fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to', allin: 'is all in' };
const MY_WORD: Record<string, string> = { fold: 'fold', check: 'check', call: 'call', bet: 'bet', raise: 'raise to', allin: 'are all in' };

export class PokerMatch {
    readonly link: TableLink<Pub>;
    readonly seat: SeatControl;
    private bank = new StackSync();
    private view: PokerView | null = null;
    private sim: PokerSim | null = null;
    /** the newest public state */
    P: Pub | null = null;
    /** my two cards, and which hand they're for */
    private hole: { hn: number; cards: Card[] } | null = null;
    private mySeat = -1;
    /** the newest event shown (-1 = none yet: the first state's old news isn't told again) */
    private lastEv = -1;
    private gone = new Set<string>();
    private hello: Hello;
    private bb: number;
    private bots: { id: string; nm: string }[];
    /** alone, time stands still while a menu is open: the table's clock runs this far behind the real one */
    private paused = 0;
    private standAt = 0;
    private allAt = 0;
    private bannerT = 0;
    private bannerKey = 0;
    private logId = 0;
    private startedAt = 0;
    private started = false;
    private disposed = false;
    private offs: (() => void)[] = [];
    private lastTurnKey = '';

    constructor(readonly ctx: MatchContext) {
        const bbRaw = Number(ctx.cfg.blinds);
        this.bb = (BLINDS as readonly number[]).includes(bbRaw) ? bbRaw : 10;
        this.bots = ctx.roster.filter((e) => e.bot).map((e) => ({ id: e.id, nm: e.name }));
        // which chair: the one pressed (or the nearest to where I stand), then forget it
        let want = WANT.poker ?? -1;
        WANT.poker = -1;
        if (want < 0 && ctx.town.me) want = nearestSeat(ctx.town.me.x, ctx.town.me.z);
        const mine = ctx.roster.find((e) => e.id === ctx.me), pick = isObj(mine?.pick) ? mine.pick : isObj(ctx.room?.picks[ctx.me]) ? ctx.room!.picks[ctx.me] as Record<string, unknown> : {};
        const buyRaw = Number((pick as Record<string, unknown>).buy);
        const buy = (BUYS as readonly number[]).includes(buyRaw) ? buyRaw : 100;
        this.hello = { w: balance(), want, nm: ctx.myAvatar.name || ctx.nameOf(ctx.me), buy };
        this.link = new TableLink<Pub>(ctx, {
            isPub,
            onPub: (p) => this.onPub(p),
            onAct: (from, a) => { this.sim?.act(from, a); this.flush(); },
            onHello: (from, d) => this.onHello(from, d),
            onPrivate: (d) => this.onPrivate(d),
            onBecomeSim: (last) => this.becomeSim(last),
        });
        this.seat = new SeatControl(ctx, GEO, {
            bindings: { pkFold: ['KeyF'], pkCall: ['KeyC'], pkRaise: ['KeyR'], pkAll: ['KeyA'], pkTeach: ['KeyT'], pkNext: ['KeyN'] },
            back: [3.2, 9], up: [7.4, 13],
            step: (dt, input) => this.step(dt, input),
        });
        this.seat.onStand = () => this.stand();
        pokerActions.fold = () => this.send({ k: 'fold' });
        pokerActions.checkCall = () => this.checkCall();
        pokerActions.raise = (to) => this.raise(to);
        pokerActions.allIn = () => this.allIn(true);
        pokerActions.setRaise = (to) => pokerStore.setState({ raiseTo: Math.round(to) });
        pokerActions.rebuy = () => this.rebuy();
        pokerActions.stand = () => this.stand();
        pokerActions.tut = (v) => this.tutVote(v);
        pokerClock.now = () => this.now();
    }

    get online(): boolean { return !!this.ctx.mesh; }
    get watching(): boolean { return this.ctx.watching; }
    /** the table's clock (the shared one, less any time paused alone) */
    now(): number { return this.link.now() - this.paused; }

    private simOpts(): SimOpts {
        const town = this.ctx.town;
        return {
            sb: Math.max(1, Math.floor(this.bb / 2)), bb: this.bb, bots: this.bots, rng: Math.random,
            // a chair someone in town is already sitting in (not me, not a bot of this table)
            taken: (i) => seatTaken(town, GEO, i) && !this.P?.seats[i],
        };
    }

    // start and stop
    start(): void {
        if (this.started) return;
        this.started = true;
        this.startedAt = performance.now();
        addTable(this.ctx.town);
        this.seat.start();
        this.view = new PokerView(this.ctx.town, { sound: (k) => this.sound(k), low: () => this.ctx.engine.quality === 'low' });
        this.offs.push(this.ctx.engine.onFrame((dt) => this.frame(dt)));
        pokerStore.setState({ open: true, watching: this.watching, blinds: [Math.max(1, Math.floor(this.bb / 2)), this.bb] });
        if (this.link.isSim) {
            this.sim = new PokerSim({ ...this.simOpts(), keep: { id: this.ctx.me, seat: this.hello.want } });
            this.flush();
        }
        if (!this.watching) this.link.hello({ ...this.hello, w: balance() } as unknown as Msg);
        this.log(this.watching ? 'Watching Wobble Hold\'em' : `You sat down at Wobble Hold'em · blinds ${fmtC(Math.max(1, Math.floor(this.bb / 2)))} / ${fmtC(this.bb)}`);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const mins = Math.floor((performance.now() - this.startedAt) / 60000);
        if (this.started && !this.watching && mins > 0) this.ctx.stats({ mins });
        for (const off of this.offs) off();
        this.offs = [];
        this.link.dispose();
        this.seat.dispose();
        this.view?.dispose(); this.view = null;
        resetPokerHud();
        for (const k of Object.keys(pokerActions) as (keyof typeof pokerActions)[]) pokerActions[k] = () => {};
    }

    // the sim
    private onHello(from: string, d: Msg): void {
        if (!this.sim) return;
        const h: Hello = {
            w: typeof d.w === 'number' ? d.w : 0, want: typeof d.want === 'number' ? d.want | 0 : -1,
            nm: typeof d.nm === 'string' ? d.nm : this.ctx.nameOf(from), buy: typeof d.buy === 'number' && (BUYS as readonly number[]).includes(d.buy) ? d.buy : 100,
        };
        if (this.gone.has(from)) return;
        this.sim.hello(from, h);
        this.flush();
    }

    /** the old sim left: I run the table now, from the last public state */
    private becomeSim(last: Pub | null): void {
        // anyone not in the room any more is gone
        const members = this.ctx.net?.rooms.current?.members;
        const gone = new Set(this.gone);
        if (last && members) for (const q of last.seats) if (q && !q.bot && !members.includes(q.id) && q.id !== this.ctx.me) gone.add(q.id);
        this.sim = last ? PokerSim.fromPub(last, this.simOpts(), gone, this.now()) : new PokerSim(this.simOpts());
        if (!this.watching && this.sim.seatOf(this.ctx.me) < 0) this.sim.hello(this.ctx.me, { ...this.hello, w: balance() });
        pokerStore.setState({ wait: false });
        this.flush();
    }

    /** send what changed: the public state to everyone, the cards to their owners */
    private flush(): void {
        const S = this.sim;
        if (!S || this.disposed) return;
        if (S.dirty) this.link.publish(S.pub());
        while (S.tells.length) { const t = S.tells.shift()!; this.link.tell(t.id, { k: 'hole', hand: t.hn, cards: t.cards }); }
    }

    onPeerLeft(id: string): void {
        this.gone.add(id);
        if (this.sim) { this.sim.gone(id); this.flush(); }
    }

    /** sim: a watcher arrived; send them the table now rather than at the next resend (the link's own message shape) */
    onWatcher(id: string): void {
        if (this.sim && this.link.last && this.ctx.mesh) this.ctx.mesh.send({ k: 'pub', s: this.link.last as unknown as Json }, { to: id });
    }

    onSimChange(sim: string, mine: boolean): void {
        if (mine && !this.watching) pokerStore.setState({ wait: true });
        this.link.simChanged(sim, mine);
    }

    // everyone
    private onPub(P: Pub): void {
        if (this.disposed) return;
        const prev = this.P;
        this.P = P;
        // the tutorial: the dealer says each step as it comes up
        const k = newStep(prev?.tut, P.tut);
        if (k >= 0) { const S = LESSON[k]; if (S) dealerOf('poker')?.say(S.say, Math.min(8, Math.max(4, P.tut.len / 1000))); }
        else if (tutEnded(prev?.tut, P.tut)) this.dealer('Back to the game. Next hand coming up!');
        const i = P.seats.findIndex((q) => q?.id === this.ctx.me), me = i >= 0 ? P.seats[i]! : null;
        this.bank.see(me ? me.stack : null, me?.sit ?? 0);
        // the 3D table first: a bot leaving my new chair gets up before I sit down in it
        this.view?.sync(P);
        if (!this.watching && i !== this.mySeat) {
            if (i >= 0) this.seat.sitAt(i); else this.seat.unseat();
            this.mySeat = i;
        }
        if (this.hole && this.hole.hn < P.hn) this.hole = null;
        // what happened since the last state
        const fresh = this.lastEv < 0 ? [] : P.ev.filter((e) => e.i > this.lastEv);
        if (P.ev.length) this.lastEv = Math.max(this.lastEv, ...P.ev.map((e) => e.i));
        for (const e of fresh) this.present(e, P);
        if (P.ph === 'done' && prev?.ph !== 'done' && prev?.hn === P.hn) this.results(P);
        const tk = `${P.hn}/${P.st}/${P.turn}/${P.ph}`;
        if (tk !== this.lastTurnKey) {
            this.lastTurnKey = tk;
            if (this.myTurn()) {
                this.sound('turn');
                const L = legalOf(P.seats, this.mySeat, P.cur, P.minR);
                pokerStore.setState({ raiseTo: L.minTo });
            }
        }
        this.refresh();
    }

    private onPrivate(d: Msg): void {
        if (d.k !== 'hole' || typeof d.hand !== 'number' || !Array.isArray(d.cards) || d.cards.length !== 2 || !d.cards.every(isCard)) return;
        this.hole = { hn: d.hand, cards: (d.cards as number[]).slice() };
        this.refresh();
    }

    myTurn(): boolean {
        const P = this.P;
        return !!P && !this.watching && this.mySeat >= 0 && P.ph === 'bet' && P.turn === this.mySeat;
    }

    private send(a: Msg): void {
        if (this.watching) return;
        this.link.act(a);
    }

    private checkCall(): void {
        const P = this.P;
        if (!this.myTurn() || !P) return;
        const L = legalOf(P.seats, this.mySeat, P.cur, P.minR);
        this.send({ k: L.canCheck ? 'check' : 'call' });
    }

    private raise(to: number): void {
        const P = this.P;
        if (!this.myTurn() || !P) return;
        const L = legalOf(P.seats, this.mySeat, P.cur, P.minR);
        if (!L.canRaise) return;
        const t = Math.max(L.minTo, Math.min(L.maxTo, Math.round(to)));
        this.send(t >= L.maxTo ? { k: 'allin' } : { k: 'raise', to: t });
    }

    /** all in: the button goes at once; the A key asks for a second press */
    private allIn(sure: boolean): void {
        const P = this.P;
        if (!this.myTurn() || !P) return;
        if (!sure && performance.now() - this.allAt > 2500) {
            this.allAt = performance.now();
            const q = P.seats[this.mySeat]!;
            toast(`Press A again to go all in (${fmtC(q.stack + q.bet)})`, 2400);
            return;
        }
        this.allAt = 0;
        this.send({ k: 'allin' });
    }

    /** a vote on the dealer's tutorial: Teach me (T) before one, Next (N) / Back / Stop during it */
    private tutVote(v: TutVote): void {
        const P = this.P;
        if (!P || this.watching || this.mySeat < 0) return;
        if ((v === 'want') === tutOn(P.tut)) return;
        this.ctx.engine.sound.click();
        this.send({ k: 'tut', v });
    }

    private rebuy(): void {
        const q = this.P?.seats[this.mySeat];
        if (!q || q.stack > 0) return;
        if (balance() <= 0) { toast('No credits left: swap some Wobux for credits at the cashier', 2600); return; }
        this.send({ k: 'rebuy', w: balance() });
    }

    /** Space / Stand up: with chips in the middle of a hand it asks first, because they stay there */
    private stand(): void {
        const P = this.P, q = P?.seats[this.mySeat];
        if (!this.watching && P && q && live(P) && q.dealt && !q.fold && q.in > 0 && performance.now() - this.standAt > 3000) {
            this.standAt = performance.now();
            toast(`Press Space again to stand up: the ${fmtC(q.in)} you've put in stays in the pot`, 3000);
            return;
        }
        this.ctx.leave();
    }

    // every step (60 a second) and every frame
    private step(dt: number, input: Input): void {
        if (this.disposed) return;
        if (!this.online && !input.enabled) this.paused += dt * 1000;
        if (!this.watching && this.mySeat >= 0) {
            if (input.pressed('pkFold')) this.send({ k: 'fold' });
            if (input.pressed('pkCall')) this.checkCall();
            if (input.pressed('pkRaise')) this.raise(pokerStore.getState().raiseTo);
            if (input.pressed('pkAll')) this.allIn(false);
            if (input.pressed('pkTeach')) this.tutVote('want');
            if (input.pressed('pkNext')) this.tutVote('next');
        }
        if (this.sim && (this.online || input.enabled)) {
            this.sim.step(this.now());
            this.flush();
        }
    }

    private frame(dt: number): void {
        if (this.disposed) return;
        this.link.frame(dt);
        this.view?.update(dt);
        const P = this.P;
        pokerLive.turn = P && P.ph === 'bet' ? P.turn : -1;
        pokerLive.total = TURN_SECS;
        pokerLive.left = P && P.dl ? Math.max(0, (P.dl - this.now()) / 1000) : 0;
        if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) pokerStore.setState({ banner: null }); }
        // the "next hand in" line counts down
        if (P && (P.ph === 'done' || P.ph === 'wait')) {
            const st = this.status(P);
            if (st !== pokerStore.getState().status) pokerStore.setState({ status: st });
        }
    }

    // telling what happened
    private nm(s: number): string {
        const q = this.P?.seats[s];
        return s === this.mySeat && !this.watching ? 'You' : q?.nm ?? 'Someone';
    }
    private isMe(s: number): boolean { return s === this.mySeat && !this.watching; }

    sound(k: CasinoSound): void { casinoSound(this.ctx.engine.sound, k); }

    private log(text: string): void {
        const log = [...pokerStore.getState().log, { id: ++this.logId, text }];
        pokerStore.setState({ log: log.slice(-6) });
    }

    private banner(text: string, sub: string, tone: 'sun' | 'leaf' | 'berry' | 'grape' | 'sky', secs = 3.2): void {
        this.bannerT = secs;
        pokerStore.setState({ banner: { text, sub, tone, key: ++this.bannerKey } });
    }

    private dealer(text: string): void { dealerOf('poker')?.say(text, 3.5); }

    private present(e: PubEv, P: Pub): void {
        switch (e.e) {
            case 'hand':
                this.log(`Hand #${e.n} · ${this.nm(e.btn)} ${this.isMe(e.btn) ? 'have' : 'has'} the button`);
                if (e.n % 4 === 1) this.dealer(`Blinds ${fmtC(P.bl[0])} / ${fmtC(P.bl[1])}. Good luck!`);
                break;
            case 'blind': break;
            case 'act': {
                const me = this.isMe(e.s), word = (me ? MY_WORD : ACT_WORD)[e.a] ?? e.a;
                const amt = e.a === 'raise' || e.a === 'bet' ? ` ${fmtC(e.to)}` : e.a === 'call' ? ` ${fmtC(e.to)}` : e.a === 'allin' ? ` (${fmtC(e.to)})` : '';
                this.log(`${this.nm(e.s)} ${word}${amt}`);
                if (e.say) this.view?.bots.say(e.s, e.say, 2.6);
                if (e.a === 'allin') this.sound('chips');
                break;
            }
            case 'street': {
                const name = e.st === 1 ? 'The flop' : e.st === 2 ? 'The turn' : 'The river';
                this.log(`${name}: ${e.cards.map(cardText).join(' ')}`);
                this.dealer(`${name}.`);
                break;
            }
            case 'back': if (this.isMe(e.s)) this.log(`${fmtC(e.a)} nobody called comes back to you`); break;
            case 'show': this.sound('flip'); break;
            case 'win':
                this.log(`${this.nm(e.s)} ${this.isMe(e.s) ? 'win' : 'wins'} ${fmtC(e.a)}${e.h ? ` with ${withHand(e.h)}` : ''}${e.pots > 1 ? (e.pot === 0 ? ' (main pot)' : ' (side pot)') : ''}${e.split ? ', split' : ''}`);
                break;
            case 'bust': if (this.isMe(e.s)) this.log('You\'re out of chips: rebuy to keep playing'); break;
            case 'sit': if (!this.isMe(e.s)) this.log(`${e.nm} sat down`); break;
            case 'leave': this.log(`${e.nm} left the table`); break;
            case 'rebuy': this.log(`${this.nm(e.s)} ${this.isMe(e.s) ? 'buy' : 'buys'} in again for ${fmtC(e.a)}`); break;
            case 'off':
                this.log('New dealer: that hand is off, everyone got their chips back');
                this.dealer('Sorry folks, that hand is off. Chips back to everyone!');
                this.banner('Hand off', 'Everyone got their chips back', 'sky', 2.4);
                break;
        }
    }

    /** the hand is over: who won, in a banner */
    private results(P: Pub): void {
        const by = new Map<number, { a: number; h: string }>();
        for (const w of P.wins) { const x = by.get(w.s) ?? { a: 0, h: w.h }; x.a += w.a; by.set(w.s, x); }
        if (!by.size) return;
        const mine = this.mySeat >= 0 && !this.watching ? by.get(this.mySeat) : undefined;
        const top = [...by.entries()].sort((a, b) => b[1].a - a[1].a)[0]!;
        const [ws, w] = top;
        if (mine) {
            this.banner('You win!', `${fmtC(mine.a)}${mine.h ? ` with ${withHand(mine.h)}` : ''}`, 'sun');
            this.sound(mine.a >= P.bl[1] * 40 ? 'bigwin' : 'win');
        } else {
            const nm = P.seats[ws]?.nm ?? 'Someone';
            this.banner(by.size > 1 ? 'Split pot' : `${nm} wins`, `${fmtC(w.a)}${w.h ? ` with ${withHand(w.h)}` : ''}`, by.size > 1 ? 'sky' : 'grape', 2.8);
            const q = P.seats[this.mySeat];
            if (q && q.dealt && !this.watching) this.sound('lose');
        }
        this.sound('chips');
        this.dealer(w.h ? `${P.seats[ws]?.nm ?? 'The winner'} takes it with ${withHand(w.h)}!` : `${P.seats[ws]?.nm ?? 'The winner'} takes the pot.`);
    }

    private status(P: Pub): string {
        const left = P.at ? Math.max(0, Math.ceil((P.at - this.now()) / 1000)) : 0;
        const q = P.seats[this.mySeat];
        if (tutOn(P.tut)) return 'Lesson time! The next hand waits';
        if (P.ph === 'wait') {
            const n = P.seats.filter((x) => x && !x.out && x.stack > 0).length;
            return n < 2 ? 'Waiting for players…' : P.at ? `First hand in ${left}` : 'Shuffling up…';
        }
        if (P.ph === 'done') return `Next hand in ${left}`;
        if (P.ph === 'bet') {
            if (this.myTurn()) return 'Your turn';
            const t = P.seats[P.turn];
            return t ? `${t.nm} is thinking…` : '';
        }
        if (P.ph === 'show') return 'Showdown';
        if (q && !q.dealt) return 'You\'re in from the next hand';
        return P.st === 0 ? 'Dealing the flop…' : P.st === 1 ? 'Dealing the turn…' : 'Dealing the river…';
    }

    // the HUD
    refresh(): void {
        if (this.disposed) return;
        const P = this.P;
        if (!P) return;
        const winOf = new Map<number, number>();
        if (P.ph === 'done') for (const w of P.wins) winOf.set(w.s, (winOf.get(w.s) ?? 0) + w.a);
        const seats: SeatRow[] = [];
        P.seats.forEach((q: PubSeat | null, s) => {
            if (!q) return;
            seats.push({
                s, nm: q.nm, bot: q.bot, me: this.isMe(s), stack: q.stack, bet: q.bet, last: q.last, btn: P.btn === s && P.ph !== 'wait',
                turn: P.ph === 'bet' && P.turn === s, fold: q.fold && q.dealt, allIn: q.allIn && q.dealt, waiting: !q.dealt && P.ph !== 'wait', out: q.out, won: winOf.get(s) ?? 0,
            });
        });
        const my = this.mySeat >= 0 && !this.watching ? P.seats[this.mySeat] : null;
        const hole = my && my.dealt && this.hole && this.hole.hn === P.hn ? this.hole.cards : [];
        let handNm = '', best: number[] = [];
        if (hole.length === 2) {
            if (P.board.length >= 3) { const r = rate([...hole, ...P.board]); handNm = handName(r); best = r.five; }
            else if (hole[0]! % 13 === hole[1]! % 13) handNm = `Pocket ${ranksName(hole[0]! % 13)}`;
        }
        const pot = P.pots.reduce((t, p) => t + p.a, 0) + P.seats.reduce((t, q) => t + (q?.bet ?? 0), 0);
        let turn = null;
        if (this.myTurn() && my) {
            const L = legalOf(P.seats, this.mySeat, P.cur, P.minR);
            turn = { ...L, cur: P.cur, bet: my.bet, pot };
        }
        const rebuy = my && my.stack <= 0 && !(live(P) && my.dealt && !my.fold) ? (balance() > 0 ? 'can' as const : 'broke' as const) : null;
        pokerStore.setState({
            seated: !!my, seats, board: P.board.slice(), pots: P.pots.map((p) => p.a), hole: hole.slice(), handName: handNm, best,
            turn, status: this.status(P), rebuy, blinds: [P.bl[0], P.bl[1]],
            tut: tutView(P.tut, LESSON, P.seats.flatMap((q) => (q && !q.bot ? [q.id] : [])), this.ctx.me),
        });
    }
}

/** the chair nearest to a spot (when nobody said which) */
export function nearestSeat(x: number, z: number): number {
    let best = -1, bd = 15;
    for (const S of GEO.seats) { const d = Math.hypot(S.x - x, S.z - z); if (d < bd) { bd = d; best = S.i; } }
    return best;
}

// A game of Wobble Blackjack at the casino table, played inside the town: you sit in a chair (SeatControl), the
// camera looks over your shoulder at the felt, and people walking by see everyone sitting there.
//
// Who does what (casinokit's TableLink):
//   the sim (alone: me)  holds the Table (rules.ts): seats whoever says hello, checks every bet and move, runs the
//                        clock and the bots, and publishes the public state after each change.
//   a player             says hello, draws the public state, sends bets and moves ({k:'bet', c} / {k:'hit'} ...).
//   watching             draws the public state; sends nothing.
// Stacks are credits: StackSync turns every change the sim makes to my stack into a change to my wallet.
// When the sim leaves, the new one rebuilds the Table from the last public state (a fresh shoe, a new hole card).
// The dealer's tutorial: seated people vote ({k:'tut', v}); the Table runs it between rounds and the dealer says each
// step as it comes up (casinokit/tutorial.ts, the steps in lesson.ts).

import { seatTaken, seatLikes, WANT } from '../casinokit/table';
import { TableLink, type Msg } from '../casinokit/link';
import { StackSync } from '../casinokit/stack';
import { SeatControl } from '../casinokit/seat';
import { dealerOf, TableBots } from '../casinokit/people';
import { casinoSound, type CasinoSound } from '../casinokit/sound';
import { isTutVote, newStep, tutEnded, tutOn, tutView, type TutVote } from '../casinokit/tutorial';
import type { Engine } from '../../engine';
import type { Input } from '../../engine/input';
import type { TownScene } from '../../town/town';
import type { Off } from '../../net/types';
import { toast } from '../../state/hud';
import { balance, fmtC, MAX_CENTS } from '../../state/credits';
import { BOT_NAMES } from '../botNames';
import type { MatchContext } from '../types';
import { GEO, N_SEATS } from './geo';
import {
    BOT_STACK, MOVES, TIMES, Table, basicMove, botBet, canDouble, canSplit, handTotal, isBlackjack, isBust, isNatural, isPub, pickSeat, totalOf, totalText,
    type Move, type Pub, type Seat,
} from './rules';
import { LESSON } from './lesson';
import { bjActions, bjStore, resetBjHud, type HandView, type SeatView, type Tone } from './store';
import { addTable } from './table';
import { BjView } from './view';

/** the table limits the lobby offers (cents) */
const LIMITS = [10_000, 100_000, 1_000_000, 10_000_000];
const BANNER_FOR = 2.6;
const BOT_LINES: Record<Move, string[]> = {
    hit: ['Hit me.', 'One more.', 'Card!'],
    stand: ['I\'m good.', 'Stay.', 'Stand.'],
    double: ['Double down!', 'Feeling lucky. Double!'],
    split: ['Split \'em!', 'Two hands, please.'],
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export class BlackjackMatch {
    readonly engine: Engine;
    readonly town: TownScene;
    readonly link: TableLink<Pub>;
    readonly seat: SeatControl;
    readonly bank = new StackSync();
    readonly view: BjView;
    readonly bots: TableBots;
    /** the whole truth, when I'm the sim */
    T: Table | null = null;
    /** the public state as last seen */
    P: Pub | null = null;
    /** who sent it (the sim at the time) */
    private pubFrom = '';
    /** the chair the sim gave me (-1 = none) */
    mySeat = -1;
    private readonly cfgBots: number;
    private readonly cfgMax: number;
    private readonly rng = Math.random;
    /** my hello, kept in case I take over as the sim before I'm seated */
    private helloD: Msg = {};
    /** who left the match (a new sim frees their seats) */
    private gone = new Set<string>();
    /** sim: when each bot acts next, and on what */
    private botWait = new Map<number, { key: string; at: number }>();
    /** time the table stood still while paused alone (ms) */
    private paused = 0;
    private rehello = 0;
    private standAt = -1e9;
    /** the sitting and round the bet box was last filled in for */
    private amtRd = '';
    private bannerT = 0;
    private bannerKey = 0;
    /** one-off lines, banners and sounds already done (by round) */
    private done = new Set<string>();
    private offs: Off[] = [];
    private startedAt = 0;
    private started = false;
    private disposed = false;

    constructor(readonly ctx: MatchContext) {
        this.engine = ctx.engine;
        this.town = ctx.town;
        addTable(this.town);
        this.cfgBots = Math.max(0, Math.min(2, Math.round(Number(ctx.cfg.bots ?? 1)) || 0));
        const max = Number(ctx.cfg.max);
        this.cfgMax = LIMITS.includes(max) ? max : 1_000_000;
        this.link = new TableLink<Pub>(ctx, {
            isPub,
            onPub: (p, from) => this.onPub(p, from),
            onAct: (from, a) => this.onAct(from, a),
            onHello: (from, d) => this.onHello(from, d),
            onBecomeSim: (last) => this.becomeSim(last),
        });
        this.seat = new SeatControl(ctx, GEO, {
            bindings: { bjHit: ['KeyH'], bjStand: ['KeyS'], bjDouble: ['KeyD'], bjSplit: ['KeyP'], bjBet: ['Enter', 'NumpadEnter'], bjTeach: ['KeyT'], bjNext: ['KeyN'] },
            capture: ['Enter', 'NumpadEnter'],
            back: [2.4, 8], up: [8, 13],
            step: (dt, input) => this.step(dt, input),
        });
        this.seat.onStand = () => this.standUp();
        this.view = new BjView(this.town, { sound: (k) => this.sound(k), low: this.engine.quality === 'low' });
        this.bots = new TableBots(this.town, seatLikes(GEO));
        bjActions.bet = (c) => this.bet(c);
        bjActions.repeat = () => this.repeat();
        bjActions.move = (m) => this.move(m);
        bjActions.stand = () => this.standUp();
        bjActions.setAmt = (c) => bjStore.setState({ amt: Math.max(0, Math.round(c)) });
        bjActions.tut = (v) => this.tutVote(v);
        bjActions.now = () => this.clock();
    }

    get online(): boolean { return !!this.ctx.mesh; }

    /** the table's clock: the shared one, less any time spent paused alone */
    clock(): number { return this.link.now() - this.paused; }

    // ---------- start and stop ----------
    start(): void {
        if (this.started) return;
        this.started = true;
        this.startedAt = performance.now();
        this.seat.start();
        this.offs.push(this.engine.onFrame((dt) => this.frame(dt)));
        bjStore.setState({ open: true, watching: this.ctx.watching, tableMax: this.cfgMax, status: this.ctx.watching ? 'Watching the table' : 'Finding you a seat…' });
        if (this.link.isSim) {
            // the bots sit down after me (fillBots, in the betting), so I get the chair I pressed E on
            this.T = new Table({ max: this.cfgMax, rng: this.rng });
            this.publish();
        }
        if (!this.ctx.watching) {
            const want = WANT.blackjack ?? -1;
            delete WANT.blackjack;
            this.helloD = { w: balance(), want, nm: this.ctx.nameOf(this.ctx.me) };
            this.link.hello(this.helloD);
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const mins = Math.floor((performance.now() - this.startedAt) / 60000);
        if (this.started && !this.ctx.watching && mins > 0) this.ctx.stats({ mins });
        for (const off of this.offs) off();
        this.offs = [];
        this.link.dispose();
        this.seat.dispose();
        this.view.dispose();
        this.bots.dispose();
        bjActions.bet = () => {}; bjActions.repeat = () => {}; bjActions.move = () => {}; bjActions.stand = () => {}; bjActions.setAmt = () => {}; bjActions.tut = () => {}; bjActions.now = () => 0;
        resetBjHud();
    }

    onPeerLeft(id: string): void {
        this.gone.add(id);
        const T = this.T;
        if (!this.link.isSim || !T) return;
        const i = T.seatOf(id);
        if (i >= 0) { T.leave(i, this.clock()); this.publish(); }
    }

    onSimChange(sim: string, mine: boolean): void { this.link.simChanged(sim, mine); }

    // ---------- every step and frame ----------
    private step(dt: number, input: Input): void {
        if (this.disposed) return;
        // alone, the pause menu stops the table's clock
        if (!this.online && !this.engine.input.enabled) this.paused += dt * 1000;
        if (!this.ctx.watching) {
            if (input.pressed('bjHit')) this.move('hit');
            if (input.pressed('bjStand')) this.move('stand');
            if (input.pressed('bjDouble')) this.move('double');
            if (input.pressed('bjSplit')) this.move('split');
            if (input.pressed('bjBet')) this.enter();
            if (input.pressed('bjTeach')) this.tutVote('want');
            if (input.pressed('bjNext')) this.tutVote('next');
        }
        if (this.link.isSim && this.T) this.simStep();
    }

    private frame(dt: number): void {
        if (this.disposed) return;
        this.link.frame(dt);
        this.view.update(dt);
        this.bots.update(dt);
        // no chair yet (the table was full): ask again now and then while one is free
        if (!this.ctx.watching && this.P && this.mySeat < 0 && this.P.s.some((s) => !s)) {
            this.rehello += dt;
            if (this.rehello > 2) { this.rehello = 0; this.helloD = { ...this.helloD, w: balance() }; this.link.hello(this.helloD); }
        } else this.rehello = 0;
        if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) bjStore.setState({ banner: null }); }
        if (bjStore.getState().standWarn && performance.now() - this.standAt > 2600) bjStore.setState({ standWarn: false });
    }

    // ---------- the sim ----------
    private publish(): void { if (this.T) this.link.publish(this.T.pub()); }

    private simStep(): void {
        const T = this.T!, now = this.clock();
        let ch = T.tick(now);
        if (this.driveBots(now)) ch = true;
        if (T.ph === 'bet' && this.fillBots()) ch = true;
        if (ch) this.publish();
    }

    /** someone sat down (or asked for the state again) */
    private onHello(from: string, d: Msg): void {
        const T = this.T;
        this.gone.delete(from);   // back again
        if (!T || T.seatOf(from) >= 0) return;
        const w = isNum(d.w) ? Math.max(0, Math.min(MAX_CENTS, Math.round(d.w))) : 0;
        const want = isNum(d.want) ? Math.round(d.want) : -1;
        const nm = typeof d.nm === 'string' && d.nm.trim() ? d.nm.trim().slice(0, 24) : this.ctx.nameOf(from);
        const i = pickSeat(T.seats.map((s) => !!s), T.seats.map((s) => !!s?.bot), want, (k) => seatTaken(this.town, GEO, k));
        if (i < 0) return;   // the table is full: they watch until a seat is free (their hellos keep coming)
        if (T.seats[i]) T.leave(i, this.clock());   // a bot makes way
        T.sitDown(i, from, nm, w);
        this.publish();
    }

    private onAct(from: string, a: Msg): void {
        const T = this.T;
        if (!T) return;
        const i = T.seatOf(from);
        if (i < 0) return;
        const now = this.clock();
        let ok = false;
        if (a.k === 'bet' && isNum(a.c)) ok = T.placeBet(i, Math.round(a.c), now);
        else if (a.k === 'tut' && isTutVote(a.v)) ok = T.tutVote(i, a.v, now);
        else if (typeof a.k === 'string' && (MOVES as readonly string[]).includes(a.k)) ok = T.move(i, a.k as Move, now);
        if (ok) this.publish();
    }

    /** I'm the sim now: carry on from the last public state */
    private becomeSim(last: Pub | null): void {
        const T = this.T = last ? Table.fromPub(last, this.rng) : new Table({ max: this.cfgMax, rng: this.rng });
        const now = this.clock();
        // whoever left (the old sim among them) loses their seat
        for (const id of [...this.gone, this.pubFrom]) {
            if (!id || id === this.ctx.me) continue;
            const i = T.seatOf(id);
            if (i >= 0) T.leave(i, now);
        }
        this.botWait.clear();
        this.publish();
        if (!this.ctx.watching && T.seatOf(this.ctx.me) < 0) this.onHello(this.ctx.me, this.helloD);
    }

    /** bots take empty chairs (from the far end) up to the host's number, between rounds */
    private fillBots(): boolean {
        const T = this.T!;
        let n = T.seats.filter((s) => s?.bot).length, changed = false;
        if (n >= this.cfgBots || !T.seats.some((s) => s && !s.bot)) return false;   // bots only keep people company
        const used = new Set(T.seats.map((s) => s?.nm));
        const names = BOT_NAMES.map(([nm]) => nm).filter((nm) => !used.has(nm));
        for (let i = N_SEATS - 1; i >= 0 && n < this.cfgBots; i--) {
            if (T.seats[i] || seatTaken(this.town, GEO, i)) continue;
            const nm = names.splice(Math.floor(this.rng() * names.length), 1)[0] ?? `Bot ${i + 1}`;
            T.sitDown(i, `bot-${T.ns}`, nm, BOT_STACK, true);
            n++; changed = true;
        }
        return changed;
    }

    /** bots bet once someone has, and play basic strategy on their turn, after a moment's thought */
    private driveBots(now: number): boolean {
        const T = this.T!;
        let ch = false;
        const humanBet = T.seats.some((s) => s && !s.bot && s.bet > 0), cur = T.current();
        for (let i = 0; i < N_SEATS; i++) {
            const S = T.seats[i];
            if (!S?.bot) { this.botWait.delete(i); continue; }
            const betting = T.ph === 'bet' && S.bet === 0 && humanBet;
            const key = betting ? `b${T.rd}` : cur && cur.i === i ? `t${T.rd}:${T.turn![1]}:${cur.h.c.length}` : '';
            if (!key) { this.botWait.delete(i); continue; }
            const w = this.botWait.get(i);
            if (!w || w.key !== key) { this.botWait.set(i, { key, at: now + (betting ? 600 + this.rng() * 1800 : 900 + this.rng() * 1100) }); continue; }
            if (now < w.at) continue;
            this.botWait.delete(i);
            if (betting) {
                const amt = botBet(this.rng, S.stack, T.max);
                if (amt > 0 && T.placeBet(i, amt, now)) ch = true;
            } else if (cur) {
                const m = basicMove(cur.h.c, T.dealer[0]!, T.can(i, 'double'), T.can(i, 'split'));
                if (T.move(i, m, now) || T.move(i, 'stand', now)) ch = true;
            }
        }
        return ch;
    }

    // ---------- my actions ----------
    private mine(): Seat | null { return this.P && this.mySeat >= 0 ? this.P.s[this.mySeat] ?? null : null; }

    private bet(c: number): void {
        const S = this.mine(), max = bjStore.getState().betMax;
        c = Math.round(c);
        if (!S || this.ctx.watching || max < 1) return;
        if (c < 1) { toast('Put some chips in the bet box first', 1600); return; }
        if (c > max) { toast(`The most you can bet is ${fmtC(max)}`, 1800); return; }
        this.sound('chips');
        this.link.act({ k: 'bet', c });
    }

    private repeat(): void {
        const S = this.mine(), max = bjStore.getState().betMax;
        if (!S || !S.last || max < 1) return;
        this.bet(Math.min(S.last, max));
    }

    /** Enter: bet what's in the box (it starts each round as the last bet) */
    private enter(): void {
        const st = bjStore.getState();
        if (st.ph !== 'bet' || st.betMax < 1) return;
        this.bet(st.amt > 0 ? st.amt : st.last);
    }

    /** a vote on the dealer's tutorial: Teach me (T) before one, Next (N) / Back / Stop during it */
    private tutVote(v: TutVote): void {
        const P = this.P;
        if (!P || !this.mine() || this.ctx.watching) return;
        if ((v === 'want') === tutOn(P.tut)) return;
        this.engine.sound.click();
        this.link.act({ k: 'tut', v });
    }

    private move(m: Move): void {
        if (!bjStore.getState().can[m]) return;
        this.engine.sound.click();
        this.link.act({ k: m });
    }

    /** Space or Stand up: leave the table. With chips out, press again (the bet is lost). */
    private standUp(): void {
        const P = this.P, S = this.mine();
        if (this.ctx.watching || !P || !S) { this.ctx.leave(); return; }
        const atRisk = (P.ph === 'bet' && S.bet > 0) || (P.ph !== 'bet' && P.ph !== 'settle' && S.hands.length > 0);
        if (atRisk && performance.now() - this.standAt > 2600) {
            this.standAt = performance.now();
            toast('Press Space again to stand up. Your bet on the table will be lost.', 2600);
            bjStore.setState({ standWarn: true });
            return;
        }
        this.ctx.leave();
    }

    // ---------- drawing a public state ----------
    private onPub(p: Pub, from: string): void {
        if (this.disposed) return;
        this.pubFrom = from;
        const prev = this.P;
        this.P = p;
        // bots first: a bot leaving a chair frees it (Character.dispose), so it must go before I sit in it
        this.bots.sync(new Map(p.s.flatMap((s, i): [number, string][] => (s?.bot ? [[i, s.nm]] : []))));
        const me = p.s.findIndex((s) => s?.id === this.ctx.me);
        if (me >= 0) this.seat.sitAt(me);
        else if (this.mySeat >= 0) this.seat.unseat();
        this.mySeat = me;
        const S = me >= 0 ? p.s[me]! : null;
        this.bank.see(S ? S.stack : null, S?.sit ?? 0);
        this.view.draw(p);
        this.events(prev, p);
        this.refresh();
    }

    private once(key: string): boolean {
        if (this.done.has(key)) return false;
        this.done.add(key);
        if (this.done.size > 300) this.done = new Set([...this.done].slice(-100));
        return true;
    }

    private banner(text: string, sub: string, tone: Tone): void {
        bjStore.setState({ banner: { text, sub, tone, key: ++this.bannerKey } });
        this.bannerT = BANNER_FOR;
    }

    sound(k: CasinoSound): void { casinoSound(this.engine.sound, k); }

    /** what changed: the dealer's lines, the bots' chatter, my banners and sounds */
    private events(prev: Pub | null, p: Pub): void {
        const D = dealerOf('blackjack'), rd = p.rd, me = this.mySeat;
        // the tutorial: the dealer says each step as it comes up
        const k = newStep(prev?.tut, p.tut);
        if (k >= 0) { const S = LESSON[k]; if (S) D?.say(S.say, Math.min(8, Math.max(4, p.tut.len / 1000))); }
        else if (tutEnded(prev?.tut, p.tut)) D?.say('Back to the game. Place your bets!', 3);
        if (p.ph === 'bet' && p.s.some(Boolean) && this.once(`bet${rd}`)) D?.say(p.shuf === rd && rd > 1 ? 'Fresh shoe! Place your bets.' : 'Place your bets!', 3);
        if (p.ph === 'deal' && this.once(`deal${rd}`) && this.rng() < 0.4) D?.say('Good luck, everyone.', 2.5);
        // blackjacks show once the cards are down
        if (p.ph !== 'bet' && p.ph !== 'deal') {
            p.s.forEach((S, i) => S?.hands.forEach((h, hi) => {
                if (!isNatural(h) || !this.once(`bj${rd}:${i}:${hi}`)) return;
                D?.say(i === me ? 'Blackjack!' : `Blackjack for ${S.nm}!`, 2.5);
                if (i === me) { this.banner('Blackjack!', 'Pays 3 to 2', 'sun'); this.sound('bigwin'); }
            }));
        }
        // the bots say what they did
        if (prev && prev.rd === rd && p.ph !== 'deal') {
            p.s.forEach((S, i) => {
                const was = prev.s[i];
                if (!S?.bot || !was || was.id !== S.id) return;
                let m: Move | null = null;
                if (S.hands.length > was.hands.length && was.hands.length) m = 'split';
                else if (S.hands.some((h, k) => h.dbl && !was.hands[k]?.dbl)) m = 'double';
                else if (S.hands.some((h, k) => h.c.length > (was.hands[k]?.c.length ?? 9))) m = 'hit';
                else if (prev.t?.[0] === i && p.t?.[0] !== i && S.hands.every((h) => !isBust(h.c))) m = 'stand';
                if (m && (m === 'split' || m === 'double' || this.rng() < 0.3)) { const l = BOT_LINES[m]; this.bots.say(i, l[Math.floor(this.rng() * l.length)]!, 2.5); }
                if (S.hands.some((h, k) => isBust(h.c) && !isBust(was.hands[k]?.c ?? [])) && this.rng() < 0.6) this.bots.say(i, 'Bust! Oh well.', 2.5);
            });
        }
        // my turn, my busts
        const S = me >= 0 ? p.s[me] : null;
        if (S && p.ph === 'play' && p.t?.[0] === me && this.once(`turn${rd}:${p.t[1]}`)) this.sound('turn');
        if (S && p.ph !== 'settle') S.hands.forEach((h, hi) => {
            if (isBust(h.c) && this.once(`bust${rd}:${hi}`)) { this.banner('Bust', `${totalOf(h.c)}: too many`, 'berry'); this.sound('lose'); }
        });
        // the round's over: the dealer's word and mine
        if (p.ph === 'settle' && this.once(`settle${rd}`)) {
            const dc = p.d.filter((c): c is number => c !== null), dt = totalOf(dc), dbj = isBlackjack(dc);
            const live = p.s.some((s) => s?.hands.some((h) => !isBust(h.c) && !isNatural(h)));
            if (dbj) D?.say('Dealer has blackjack.', 3);
            else if (dt > 21) D?.say('Dealer busts!', 3);
            else if (live) D?.say(`Dealer stands on ${dt}.`, 3);
            if (S && S.hands.length) {
                const bet = S.hands.reduce((a, h) => a + h.b, 0), back = S.hands.reduce((a, h) => a + (h.w ?? 0), 0), net = back - bet;
                const sub = fmtC(net, { sign: true });
                if (S.hands.some((h) => h.r === 'bj')) { this.banner('Blackjack!', sub, 'sun'); this.sound('bigwin'); }
                else if (net > 0) { this.banner(dt > 21 ? 'Dealer busts!' : 'You win!', sub, 'leaf'); this.sound('win'); }
                else if (net === 0 && S.hands.every((h) => h.r === 'push')) { this.banner('Push', 'Your bet comes back', 'sky'); this.sound('push'); }
                else if (net === 0) { this.banner('Even', 'You broke even', 'sky'); this.sound('push'); }
                else if (!S.hands.every((h) => h.r === 'bust')) { this.banner(dbj ? 'Dealer blackjack' : 'Dealer wins', sub, 'berry'); this.sound('lose'); }
            }
        }
    }

    /** the HUD's picture of the table */
    private refresh(): void {
        const p = this.P;
        if (!p) return;
        const me = this.mySeat;
        const handView = (S: Seat, i: number) => S.hands.map((h, hi): HandView => ({
            cards: h.c.slice(), total: totalText(h.c, !h.spl), bet: h.b, dbl: !!h.dbl, res: h.r ?? null, win: h.w ?? 0,
            turn: p.ph === 'play' && !!p.t && p.t[0] === i && p.t[1] === hi, bust: isBust(h.c),
        }));
        const seats: SeatView[] = [];
        p.s.forEach((S, i) => {
            if (!S) return;
            seats.push({ s: i, nm: S.nm, bot: S.bot, me: i === me, bet: S.hands.length ? S.hands.reduce((a, h) => a + h.b, 0) : S.bet, stack: S.stack, hands: handView(S, i), turn: p.ph === 'play' && p.t?.[0] === i });
        });
        const S = me >= 0 ? p.s[me]! : null, cur = S && p.ph === 'play' && p.t && p.t[0] === me ? S.hands[p.t[1]] ?? null : null;
        const can = { hit: !!cur && !cur.done, stand: !!cur && !cur.done, double: !!cur && !!S && canDouble(S, cur), split: !!cur && !!S && canSplit(S, cur) };
        const lesson = tutOn(p.tut);
        const betMax = p.ph === 'bet' && S && S.bet === 0 && !lesson ? Math.min(p.max, S.stack) : 0;
        const turnName = p.t ? p.s[p.t[0]]?.nm ?? '' : '';
        const full = !this.ctx.watching && me < 0 && p.s.every(Boolean);
        let status = '';
        if (this.ctx.watching) status = 'Watching the table';
        else if (me < 0) status = full ? 'The table is full. Watching until a chair is free.' : 'Finding you a seat…';
        else if (lesson) status = 'Lesson time! The cards wait until it\'s over.';
        else if (p.ph === 'bet') status = S!.bet > 0 ? 'Bet placed. Waiting for the others…' : betMax >= 1 ? 'Place your bet' : 'You\'re out of credits. The cashier can help.';
        else if (!S!.hands.length) status = 'Sitting this one out. Bet in the next round.';
        else if (p.ph === 'deal') status = 'Dealing…';
        else if (p.ph === 'play') status = cur ? (S!.hands.length > 1 ? `Your turn: hand ${p.t![1] + 1} of 2` : 'Your turn') : `${turnName}'s turn`;
        else if (p.ph === 'dealer') status = 'The dealer plays';
        else status = 'Round over';
        const dc = p.d, dk = dc.filter((c): c is number => c !== null);
        const st = bjStore.getState();
        // a new betting round: the bet box starts at my last bet (Enter repeats it)
        let amt = st.amt;
        if (S && p.ph === 'bet' && this.amtRd !== `${S.sit}:${p.rd}`) {
            this.amtRd = `${S.sit}:${p.rd}`;
            if (S.last > 0) amt = S.last;
            if (betMax >= 1) amt = Math.min(amt, betMax);
        }
        bjStore.setState({
            seated: me >= 0, full, ph: p.ph, rd: p.rd,
            dealer: { cards: dc.slice(), total: dk.length ? (dk.length < dc.length ? `${handTotal(dk).total}` : totalText(dk)) : '', bust: totalOf(dk) > 21 },
            mine: seats.find((s) => s.me) ?? null, others: seats.filter((s) => !s.me),
            can, myTurn: !!cur, betMax, tableMax: p.max, last: S?.last ?? 0, amt, status,
            dl: (p.ph === 'bet' && !lesson) || p.ph === 'play' || p.ph === 'settle' ? p.dl : 0,
            dlTotal: p.ph === 'bet' ? TIMES.bet : p.ph === 'play' ? TIMES.turn : TIMES.settle,
            shuffled: p.shuf === p.rd && p.rd > 1,
            tut: tutView(p.tut, LESSON, p.s.flatMap((x) => (x && !x.bot ? [x.id] : [])), this.ctx.me),
        });
    }
}

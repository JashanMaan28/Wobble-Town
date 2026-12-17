// A game of Wobble Blackjack at the casino table, played inside the town: you sit in a chair (SeatControl), the
// camera looks over your shoulder at the felt, and people walking by see everyone sitting there.
//
// Who does what (casinokit's TableLink):
//   the dealer           host.ts holds the Table (rules.ts): seats whoever says hello, checks every bet and move, runs
//                        the clock and the bots, and publishes the public state after each change. Online that's the
//                        server (server/tables.ts): stacks are credits, so no browser deals or decides them.
//   a player             says hello, draws the public state, sends bets and moves ({k:'bet', c} / {k:'hit'} ...).
//   watching             draws the public state; sends nothing.
// Stacks are credits: online the server tells me what it holds for me; alone StackSync follows my stack.
// The dealer's tutorial: seated people vote ({k:'tut', v}); the Table runs it between rounds and the dealer says each
// step as it comes up (casinokit/tutorial.ts, the steps in lesson.ts).

import { seatTaken, seatLikes, WANT } from '../casinokit/table';
import { BlackjackHost, limitOf } from './host';
import { TableLink, type Msg } from '../casinokit/link';
import { StackSync } from '../casinokit/stack';
import { SeatControl } from '../casinokit/seat';
import { dealerOf, TableBots } from '../casinokit/people';
import { casinoSound, type CasinoSound } from '../casinokit/sound';
import { newStep, tutEnded, tutOn, tutView, type TutVote } from '../casinokit/tutorial';
import type { Engine } from '../../engine';
import type { Input } from '../../engine/input';
import type { TownScene } from '../../town/town';
import type { Off } from '../../net/types';
import { toast } from '../../state/hud';
import { balance, fmtC, setTableCredits } from '../../state/credits';
import type { MatchContext } from '../types';
import { GEO } from './geo';
import {
    TIMES, canDouble, canSplit, handTotal, isBlackjack, isBust, isNatural, isPub, totalOf, totalText,
    type Move, type Pub, type Seat,
} from './rules';
import { LESSON } from './lesson';
import { bjActions, bjStore, resetBjHud, type HandView, type SeatView, type Tone } from './store';
import { addTable } from './table';
import { BjView } from './view';

/** the table limits the lobby offers (cents) */
const BANNER_FOR = 2.6;
const BOT_LINES: Record<Move, string[]> = {
    hit: ['Hit me.', 'One more.', 'Card!'],
    stand: ['I\'m good.', 'Stay.', 'Stand.'],
    double: ['Double down!', 'Feeling lucky. Double!'],
    split: ['Split \'em!', 'Two hands, please.'],
};

export class BlackjackMatch {
    readonly engine: Engine;
    readonly town: TownScene;
    readonly link: TableLink<Pub>;
    readonly seat: SeatControl;
    readonly bank = new StackSync();
    readonly view: BjView;
    readonly bots: TableBots;
    /** the public state as last seen */
    P: Pub | null = null;
    /** the chair the sim gave me (-1 = none) */
    mySeat = -1;
    private readonly cfgMax: number;
    private readonly rng = Math.random;
    /** my hello (sent again while the table is full) */
    private helloD: Msg = {};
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
        this.cfgMax = limitOf(ctx.cfg.max);
        this.link = new TableLink<Pub>(ctx, 'blackjack', {
            isPub,
            onPub: (p) => this.onPub(p),
            onBalance: (c) => setTableCredits(c),
        }, () => new BlackjackHost({ bots: ctx.cfg.bots, max: ctx.cfg.max }, {
            rng: Math.random, nameOf: (id) => ctx.nameOf(id), blocked: (k) => seatTaken(this.town, GEO, k),
        }), () => this.clock());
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
    private onPub(p: Pub): void {
        if (this.disposed) return;
        const prev = this.P;
        this.P = p;
        // bots first: a bot leaving a chair frees it (Character.dispose), so it must go before I sit in it
        this.bots.sync(new Map(p.s.flatMap((s, i): [number, string][] => (s?.bot ? [[i, s.nm]] : []))));
        const me = p.s.findIndex((s) => s?.id === this.ctx.me);
        if (me >= 0) this.seat.sitAt(me);
        else if (this.mySeat >= 0) this.seat.unseat();
        this.mySeat = me;
        const S = me >= 0 ? p.s[me]! : null;
        if (!this.link.online) this.bank.see(S ? S.stack : null, S?.sit ?? 0);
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
        else if (p.ph === 'bet') status = S!.bet > 0 ? 'Bet placed. Waiting for the others…' : betMax >= 1 ? 'Place your bet' : 'You\'re out of chips. Work a job around town for more.';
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

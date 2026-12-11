// A game of Wobble Roulette at the casino's centrepiece table, played inside the town: you sit in your chair, the
// camera looks over your shoulder at the felt (and at the wheel while it spins), and people walking by see everyone
// sitting there.
//
// Who does what (the casino kit's TableLink):
//   the dealer  host.ts holds the table (sim.ts): seats whoever says hello, takes and checks every bet, runs the clock,
//               spins, pays. Publishes the public state; everything about roulette is public. Online that's the server
//               (server/tables.ts), with crypto randomness: stacks are credits, so no browser spins the wheel.
//   a player    says hello, sends bets (put / take / clear / go) and draws the public state. Online the server tells
//               me the credits it holds for me; alone StackSync follows my stack.
//   watching    draws the public state, sends nothing.
//   alone       the same with no network: this browser runs the dealer.
// The croupier's tutorial: seated people vote ({a:'tut', v}); the dealer runs it in the betting and Marco says each step
// as it comes up (casinokit/tutorial.ts, the steps in lesson.ts).

import * as THREE from 'three';
import type { Input } from '../../engine/input';
import type { Off } from '../../net/types';
import { toast } from '../../state/hud';
import { balance, fmtC, setTableCredits } from '../../state/credits';
import { casinoSound, type CasinoSound } from '../casinokit/sound';
import { dealerOf } from '../casinokit/people';
import { SeatControl } from '../casinokit/seat';
import { StackSync } from '../casinokit/stack';
import { seatTaken, WANT } from '../casinokit/table';
import { TableLink, type Msg } from '../casinokit/link';
import { newStep, tutEnded, tutOn, tutView, type TutVote } from '../casinokit/tutorial';
import type { MatchContext } from '../types';
import { GEO } from './geo';
import { LESSON } from './lesson';
import { callOf, DEFAULT_MAX, isBetKey, isTableMax, scaled, totalOf, type Bets } from './rules';
import { BET_SECS, isRoulettePub, type ActError, type RoulettePub } from './sim';
import { RouletteHost } from './host';
import { resetRouletteHud, rouletteActions, rouletteClock, rouletteLive, rouletteStore, type BoardChip, type SeatTag } from './store';
import { RouletteView } from './view';


/** what to tell a player whose bet was refused */
const WHY: Record<ActError, string> = {
    'bad-bet': 'That isn\'t a bet on this layout',
    'bad-amount': 'Bets are whole cents, CR 0.01 and up',
    'too-small': 'The smallest bet is CR 0.01',
    'no-money': 'Not enough credits for that',
    'over-max': 'That would go over the table maximum',
    'closed': 'No more bets: wait for the next round',
    'no-seat': 'Sit down first',
    'lesson': 'Lesson time! Bets open again when it\'s over',
};

/** how long after a press of Space a second one stands you up (losing your chips) */
const STAND_AGAIN = 3000;

export class RouletteMatch {
    readonly link: TableLink<RoulettePub>;
    readonly seat: SeatControl;
    readonly view: RouletteView;
    private bank = new StackSync();
    /** the newest public state */
    P: RoulettePub | null = null;
    mySeat = -1;
    /** my chips put down this round, newest last (Undo takes the last off) */
    private placed: { key: string; c: number }[] = [];
    private placedRd = -1;
    /** my bets in the last round I bet in (Rebet and Double) */
    private last: Bets = {};
    private offs: Off[] = [];
    private standAt = 0;
    private helloAt = 0;
    private startedAt = 0;
    private lookUntil = 0;
    private tickSec = -1;
    private noteKey = 0;
    private resKey = 0;
    private soundAt = new Map<string, number>();
    private wheelV = new THREE.Vector3();
    private started = false;
    private disposed = false;
    private readonly maxCfg: number;

    constructor(readonly ctx: MatchContext) {
        const m = Number(ctx.cfg.max);
        this.maxCfg = isTableMax(m) ? m : DEFAULT_MAX;
        this.link = new TableLink<RoulettePub>(ctx, 'roulette', {
            onPub: (p) => this.onPub(p),
            onPrivate: (d) => this.onPrivate(d),
            onBalance: (c) => setTableCredits(c),
            isPub: isRoulettePub,
        }, () => new RouletteHost(this.maxCfg, {
            rng: Math.random, nameOf: (id) => ctx.nameOf(id),
            // someone in town sitting on that chair who isn't at the table
            blocked: (i) => seatTaken(ctx.town, GEO, i),
        }));
        this.seat = new SeatControl(ctx, GEO, {
            bindings: {
                rUndo: ['KeyZ', 'Backspace'], rClear: ['KeyC'], rRebet: ['KeyR'], rDouble: ['KeyX'], rSpin: ['Enter', 'NumpadEnter'], rBoard: ['KeyB'],
                rTeach: ['KeyT'], rNext: ['KeyN'],
            },
            capture: ['Enter', 'NumpadEnter'],
            back: [3, 9], up: [6.5, 13],
            step: (dt, input) => this.step(dt, input),
        });
        this.seat.onStand = () => this.stand();
        this.view = new RouletteView(ctx.town, (k) => this.sound(k));
        const saved = Number(ctx.load('chip'));
        rouletteStore.setState({ chip: Number.isSafeInteger(saved) && saved >= 1 ? saved : 100 });
        rouletteActions.place = (k) => { const c = rouletteStore.getState().chip; if (c >= 1) this.place({ [k]: c }, true); else this.note('Pick an amount for your chips first'); };
        rouletteActions.take = (k) => this.take(k);
        rouletteActions.undo = () => this.undo();
        rouletteActions.clear = () => this.act({ a: 'clear' });
        rouletteActions.rebet = () => this.repeat(1);
        rouletteActions.double = () => this.repeat(2);
        rouletteActions.spin = () => this.act({ a: 'go' });
        rouletteActions.stand = () => this.stand();
        rouletteActions.setChip = (c) => rouletteStore.setState({ chip: Math.max(0, Math.round(c)) });
        rouletteActions.toggleRemove = () => rouletteStore.setState((s) => ({ remove: !s.remove }));
        rouletteActions.toggleBoard = () => rouletteStore.setState((s) => ({ hidden: !s.hidden }));
        rouletteActions.tut = (v) => this.tutVote(v);
        rouletteClock.now = () => this.link.now();
    }

    get watching(): boolean { return this.ctx.watching; }

    // ---------- start and stop ----------
    start(): void {
        if (this.started) return;
        this.started = true;
        this.startedAt = performance.now();
        this.seat.start();
        this.offs.push(this.ctx.engine.onFrame((dt) => this.frame(dt)));
        rouletteStore.setState({ open: true, watching: this.watching, max: this.maxCfg });
        this.sayHello();
        delete WANT.roulette;
    }

    private sayHello(): void {
        if (this.watching) return;
        this.helloAt = performance.now();
        this.link.hello({ w: balance(), want: WANT.roulette ?? -1, nm: this.ctx.nameOf(this.ctx.me) || 'Player' });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        const mins = Math.floor((performance.now() - this.startedAt) / 60000);
        if (this.started && !this.watching && mins > 0) this.ctx.stats({ mins });
        const chip = rouletteStore.getState().chip;
        if (chip >= 1) this.ctx.save('chip', String(chip));
        for (const off of this.offs) off();
        this.offs = [];
        this.view.dispose(this.P?.sp?.n ?? this.P?.hist[0] ?? 0);
        this.seat.dispose();
        this.link.dispose();
        resetRouletteHud();
        for (const k of Object.keys(rouletteActions) as (keyof typeof rouletteActions)[]) rouletteActions[k] = () => {};
    }

    private act(a: Msg): void {
        if (this.watching || this.mySeat < 0) return;
        this.link.act(a);
    }

    /** a vote on the croupier's tutorial: Teach me (T) before one, Next (N) / Back / Stop during it */
    private tutVote(v: TutVote): void {
        const P = this.P;
        if (!P || this.watching || this.mySeat < 0) return;
        if ((v === 'want') === tutOn(P.tut)) return;
        this.sound('click');
        this.act({ a: 'tut', v });
    }

    private onPrivate(d: Msg): void {
        const e = d.err;
        if (typeof e === 'string' && e in WHY) this.note(WHY[e as ActError]);
    }

    private note(text: string): void {
        rouletteStore.setState({ note: { text, key: ++this.noteKey } });
        this.sound('click');
    }

    /** my bets now */
    private mine(): Bets { return this.P && this.mySeat >= 0 ? this.P.bets[this.mySeat]! : {}; }
    private myStack(): number { return this.P && this.mySeat >= 0 ? this.P.seats[this.mySeat]!.stack : 0; }

    /** check here first (the sim checks again), so a refused click says why at once */
    private place(add: Bets, undoable: boolean): void {
        const P = this.P;
        if (!P || this.mySeat < 0 || this.watching) return;
        if (P.ph !== 'bet') { this.note(WHY.closed); return; }
        if (tutOn(P.tut)) { this.note(WHY.lesson); return; }
        const sum = totalOf(add);
        if (sum > this.myStack()) { this.note(`${WHY['no-money']} (you have ${fmtC(this.myStack())})`); return; }
        if (totalOf(this.mine()) + sum > P.max) { this.note(`${WHY['over-max']} (${fmtC(P.max)} a spin)`); return; }
        for (const k of Object.keys(add)) if (!isBetKey(k)) return;
        if (undoable) for (const [key, c] of Object.entries(add)) this.placed.push({ key, c });
        this.act({ a: 'put', b: add });
    }

    private take(key: string): void {
        if (!this.P || this.P.ph !== 'bet' || !this.mine()[key]) return;
        this.placed = this.placed.filter((p) => p.key !== key);
        this.act({ a: 'take', k: key });
    }

    private undo(): void {
        if (!this.P || this.P.ph !== 'bet') return;
        const mine = this.mine();
        while (this.placed.length) {
            const p = this.placed.pop()!;
            if (mine[p.key]) { this.act({ a: 'take', k: p.key, c: p.c }); return; }
        }
    }

    private repeat(x: number): void {
        const b = scaled(this.last, x);
        if (!totalOf(b)) { this.note('No bets from last round to repeat'); return; }
        this.place(b, true);
    }

    private stand(): void {
        if (this.disposed) return;
        const P = this.P, now = performance.now();
        const at = P && this.mySeat >= 0 && P.ph !== 'res' ? totalOf(this.mine()) : 0;
        if (at > 0 && now - this.standAt > STAND_AGAIN) {
            this.standAt = now;
            toast(`Your ${fmtC(at)} on the layout will be lost. Press again to stand up.`, STAND_AGAIN);
            return;
        }
        this.ctx.leave();
    }

    private sound(k: CasinoSound): void {
        const now = performance.now(), gap = k === 'tick' ? 35 : k === 'chip' ? 60 : 30;
        if (now - (this.soundAt.get(k) ?? 0) < gap) return;
        this.soundAt.set(k, now);
        casinoSound(this.ctx.engine.sound, k);
    }

    // ---------- the public state ----------
    private onPub(p: RoulettePub): void {
        if (this.disposed) return;
        const prev = this.P, me = this.ctx.me, now = this.link.now();
        this.P = p;
        const s = this.watching ? -1 : p.seats.findIndex((x) => x?.id === me);
        if (s !== this.mySeat) {
            if (s >= 0) this.seat.sitAt(s); else this.seat.unseat();
            if (s >= 0 && this.mySeat < 0 && p.ph === 'bet') dealerOf('roulette')?.say(`Welcome, ${p.seats[s]!.nm}! Place your bets.`, 4);
            this.mySeat = s;
        }
        if (!this.link.online) this.bank.see(s >= 0 ? p.seats[s]!.stack : null, s >= 0 ? p.seats[s]!.sit : 0);
        if (p.rd !== this.placedRd) { this.placed = []; this.placedRd = p.rd; }
        // the round's bets, for Rebet and Double
        if (s >= 0 && p.ph === 'spin' && prev?.ph !== 'spin') {
            const b = p.bets[s]!;
            if (totalOf(b) > 0) this.last = { ...b };
        }
        this.view.sync(p, now);
        // what happens as the phase changes: the croupier speaks, the camera turns to the wheel and back
        const dealer = dealerOf('roulette');
        // the tutorial: the croupier says each step as it comes up
        const k = newStep(prev?.tut, p.tut);
        if (k >= 0) { const S = LESSON[k]; if (S) dealer?.say(S.say, Math.min(8, Math.max(4, p.tut.len / 1000))); }
        else if (tutEnded(prev?.tut, p.tut)) dealer?.say('Back to the game. Place your bets!', 3);
        if (prev && prev.ph !== p.ph) {
            if (p.ph === 'spin') {
                dealer?.say('No more bets!', 3);
                this.lookUntil = Infinity;
            } else if (p.ph === 'res' && p.res) {
                dealer?.say(callOf(p.res.n), 4);
                this.lookUntil = performance.now() + 1600;
                this.resultSound(p);
            } else if (p.ph === 'bet') {
                dealer?.say('Place your bets!', 3);
            }
        } else if (!prev && p.ph === 'spin') this.lookUntil = Infinity;
        this.refresh();
    }

    private resultSound(p: RoulettePub): void {
        if (this.mySeat < 0 || !p.res) return;
        const ret = p.res.ret[this.mySeat]!, bet = p.res.bet[this.mySeat]!;
        if (!bet) return;
        this.sound(ret >= bet * 10 ? 'bigwin' : ret > 0 ? 'win' : 'lose');
    }

    /** what the HUD shows */
    private refresh(): void {
        const p = this.P;
        if (!p) return;
        const s = this.mySeat, chips: BoardChip[] = [], seats: SeatTag[] = [];
        p.bets.forEach((b, i) => { for (const [key, c] of Object.entries(b)) chips.push({ key, s: i, c, me: i === s }); });
        p.seats.forEach((S, i) => { if (S) seats.push({ s: i, nm: S.nm, stack: S.stack, on: totalOf(p.bets[i]!), me: i === s, go: S.go }); });
        const mine = s >= 0 ? totalOf(p.bets[s]!) : 0, stack = s >= 0 ? p.seats[s]!.stack : 0;
        const st = rouletteStore.getState();
        const res = p.ph === 'res' && p.res ? p.res : null;
        const keepRes = res && st.result && st.result.n === res.n && st.result.key === this.resKey;
        if (res && !keepRes) this.resKey++;
        const full = !this.watching && s < 0 && p.seats.every((x) => !!x);
        const lesson = tutOn(p.tut);
        rouletteStore.setState({
            seat: s, full, ph: p.ph, timer: p.ph === 'bet' && p.dl > 0, chips, seats, mine, stack, max: p.max,
            table: p.bets.reduce((a, b) => a + totalOf(b), 0),
            canBet: s >= 0 && p.ph === 'bet' && !lesson, canUndo: s >= 0 && p.ph === 'bet' && this.placed.some((x) => !!p.bets[s]![x.key]),
            rebet: s >= 0 ? totalOf(this.last) : 0,
            went: s >= 0 && !!p.seats[s]!.go, ready: seats.filter((x) => x.go).length, seated: seats.length,
            hist: p.hist,
            result: res ? { n: res.n, ret: s >= 0 ? res.ret[s]! : 0, bet: s >= 0 ? res.bet[s]! : 0, key: this.resKey } : null,
            win: res ? res.n : null,
            away: p.ph !== 'bet',
            tut: tutView(p.tut, LESSON, p.seats.flatMap((x) => (x ? [x.id] : [])), this.ctx.me),
        });
    }

    // ---------- the clock ----------
    private step(_dt: number, input: Input): void {
        if (this.disposed) return;
        if (input.pressed('rUndo')) this.undo();
        if (input.pressed('rClear')) rouletteActions.clear();
        if (input.pressed('rRebet')) this.repeat(1);
        if (input.pressed('rDouble')) this.repeat(2);
        if (input.pressed('rSpin')) rouletteActions.spin();
        if (input.pressed('rBoard')) rouletteActions.toggleBoard();
        if (input.pressed('rTeach')) this.tutVote('want');
        if (input.pressed('rNext')) this.tutVote('next');
    }

    private frame(dt: number): void {
        if (this.disposed) return;
        this.link.frame(dt);
        const now = this.link.now(), P = this.P;
        this.view.update(dt, now);
        // the camera looks at the wheel while it spins and just after
        this.seat.look = performance.now() < this.lookUntil && P && P.ph !== 'bet' ? this.view.wheelPoint(this.wheelV) : null;
        if (P && P.ph === 'bet' && P.dl > 0) {
            const left = Math.max(0, (P.dl - now) / 1000);
            rouletteLive.left = left; rouletteLive.total = BET_SECS;
            const sec = Math.ceil(left);
            if (sec !== this.tickSec) { this.tickSec = sec; if (sec <= 5 && sec > 0 && this.mySeat >= 0) this.sound('tick'); }
        } else { rouletteLive.left = 0; this.tickSec = -1; }
        // not seated yet: say hello again now and then (a seat may have come free, or the first hello was missed)
        if (!this.watching && this.mySeat < 0 && performance.now() - this.helloAt > 3000 && (!P || P.seats.some((x) => !x))) this.sayHello();
    }
}

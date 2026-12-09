// The rules of Wobble Bluff, as the sim runs them. Pure: no three.js, no DOM, no network; randomness comes in.
//
// 3 ranks (Sun, Moon, Star, 6 of each) + 2 wild Wobble cards. Each round everyone still in gets 5 cards and the
// table shows a rank. Take turns playing 1-3 cards face down, claiming they're all that rank. The next player plays
// on (accepting the claim) or calls Bluff!: the cards flip. If any of them isn't the rank (or wild), the one who
// played them takes the penalty; otherwise the caller does. Out of cards = safe for the round; if only one player
// still has cards, they must call. The penalty is the Jelly Dial: 1 in 6 the first time, then 2 in 6... If it hits,
// a jelly drops on you and you're out. The last one standing wins.
//
// The sim holds the whole truth (every hand, the pile) in a Table. Everyone else sees the public state (pub()) and
// the events since the last flush; each player is also sent their own hand.
//
// The host's tutorial (casinokit/tutorial.ts, the steps in lesson.ts) is part of the Table too: a passed vote starts it
// while a round is being dealt (or before the first one), before anyone's turn; while it runs the timeline stands still.
// Its times are on the Table's own clock (`ms`, the time it has run), sent in the public state as `ck`.

import type { Rng } from '../../engine/math';
import { copyTut, isTutVote, noTut, tutCancel, tutOn, tutTick, tutVote, type TutPub } from '../casinokit/tutorial';
import { CS_TURN } from './consts';
import { botMove } from './bots';
import { LESSON } from './lesson';

export const N_SEATS = 4;
export const DECK = 20;
export const HAND = 5;
export const RANKS = [
    { n: 'Sun', pl: 'Suns' },
    { n: 'Moon', pl: 'Moons' },
    { n: 'Star', pl: 'Stars' },
    { n: 'Wobble', pl: 'Wobbles' },
] as const;

/** card ids 0..19: 0-5 Sun, 6-11 Moon, 12-17 Star, 18-19 Wobble (wild) */
export const rankOf = (c: number): number => (c >= 18 ? 3 : (c / 6) | 0);
/** does this card count as the table rank? */
export const isOk = (c: number, rank: number): boolean => rankOf(c) === rank || rankOf(c) === 3;
/** "Two Moons" */
export const claimWords = (n: number, r: number): string => `${['', 'One', 'Two', 'Three'][n] ?? n} ${n === 1 ? RANKS[r]!.n : RANKS[r]!.pl}`;
/** a hand sorted the way it's shown: by rank, then id */
export const sortHand = (h: readonly number[]): number[] => h.slice().sort((a, b) => rankOf(a) - rankOf(b) || a - b);

/** how long each part of the timeline lasts (seconds), as in the old game */
export const TIMES = { start: 0.9, deal: 1.7, reveal: 3.0, spin: 3.7, dunk: 3.4, safe: 1.6, over: 5.5 } as const;

export type Phase = 'start' | 'deal' | 'turn' | 'reveal' | 'spin' | 'dunk' | 'over' | 'res';

/** a spin of the Jelly Dial: whose, k in 6, did it hit, which slice it stops on */
export interface Spin { s: number; k: number; hit: 0 | 1; slot: number }

export type Ev =
    | { e: 'start' }
    | { e: 'round'; rd: number; rank: number; s: number }
    | { e: 'play'; s: number; n: number; emp: 0 | 1 }
    | { e: 'call'; s: number; t: number; c: number[]; liar: 0 | 1; rank: number }
    | { e: 'spin'; s: number; k: number; hit: 0 | 1; slot: number }
    | { e: 'dunk'; s: number }
    | { e: 'safe'; s: number }
    | { e: 'left'; s: number }
    | { e: 'auto'; s: number }
    | { e: 'host'; id: string }
    | { e: 'over'; s: number };

export interface PubPlayer {
    s: number;
    /** a player's connection id, or the bot's roster id */
    id: string;
    nm: string;
    user: string;
    bot: 0 | 1;
    /** cards in hand */
    n: number;
    /** times on the Jelly Dial so far */
    dk: number;
    out: 0 | 1;
    left: 0 | 1;
}

/** what everyone may know about the table */
export interface PubState {
    v: number;
    gid: number;
    ph: Phase;
    /** seconds left in this part of the timeline (-1 = no limit) */
    tl: number;
    rd: number;
    rank: number;
    turn: number;
    must: 0 | 1;
    /** cards on the pile */
    pile: number;
    last: { s: number; n: number } | null;
    /** every play this round: [seat, how many] */
    claims: [number, number][];
    /** the winner's seat once it's over (-1 = none) */
    win: number;
    /** who spins next (the loser of the last call), -1 = nobody */
    lo: number;
    sp: Spin | null;
    pl: (PubPlayer | null)[];
    /** the order people went out in, first out first */
    order: string[];
    /** the host's tutorial, and the table's clock (ms) when this state was made: the tutorial's times are on it */
    tut: TutPub;
    ck: number;
}

export interface SeatIn { s: number; id: string; nm: string; user?: string; bot: boolean }

export interface Player {
    s: number; id: string; nm: string; user: string; bot: boolean;
    hand: number[];
    dk: number; out: 0 | 1; left: 0 | 1;
    /** cards of the table rank (or wild) I played this round: a bot knows they aren't in anyone else's claims */
    played: number;
    /** a bot's temper: how quick to call */
    mood: number;
    /** a bot's thinking time left */
    botT: number;
}

export interface PileEntry { s: number; cards: number[] }

/** the whole truth, as plain data (so a new sim can rebuild it) */
export interface TableData {
    gid: number; v: number; rd: number; rank: number; turn: number; must: boolean;
    pile: PileEntry[]; ph: Phase; tl: number; lo: number; sp: Spin | null; winner: number; order: string[];
    pl: (Player | null)[];
    /** the host's tutorial, and how long the table has run (ms): the tutorial's clock */
    tut: TutPub;
    ms: number;
}

export function newPlayer(r: SeatIn, rng: Rng): Player {
    return { s: r.s, id: r.id, nm: r.nm, user: r.user ?? '', bot: r.bot, hand: [], dk: 0, out: 0, left: 0, played: 0, mood: rng(), botT: 0 };
}

export function shuffled(rng: Rng, n = DECK): number[] {
    const d = [...Array(n).keys()];
    for (let i = d.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [d[i], d[j]] = [d[j]!, d[i]!]; }
    return d;
}

export class Table {
    d: TableData;
    /** events since the last flush */
    evs: Ev[] = [];
    dirty = true;
    /** human seats whose hand should be sent again */
    handDirty = new Set<number>();
    /** how long the results stay up before the match closes (Infinity = until someone decides) */
    resultsFor: number;
    /** the results have been up long enough */
    finished = false;
    /** admin powers (match.ts sets them): a seat whose Jelly Dial never hits (-1 = nobody), and bots that never call bluff unless they must */
    cheat = { lucky: -1, trusting: false };

    constructor(roster: SeatIn[], private rng: Rng, opts: { resultsFor?: number; gid?: number } = {}) {
        const pl: (Player | null)[] = [null, null, null, null];
        for (const r of roster) if (r.s >= 0 && r.s < N_SEATS && !pl[r.s]) pl[r.s] = newPlayer(r, rng);
        this.d = {
            gid: opts.gid ?? ((rng() * 1e6) | 0), v: 0, rd: 0, rank: 0, turn: 0, must: false, pile: [], ph: 'start', tl: TIMES.start, lo: -1, sp: null, winner: -1, order: [], pl,
            tut: noTut(), ms: 0,
        };
        this.resultsFor = opts.resultsFor ?? Infinity;
    }

    /** a table rebuilt from data (a new sim taking over) */
    static from(d: TableData, rng: Rng, resultsFor = Infinity): Table {
        const t = new Table([], rng, { resultsFor, gid: d.gid });
        t.d = d;
        return t;
    }

    private ev(e: Ev): void { this.evs.push(e); this.dirty = true; }
    get players(): Player[] { return this.d.pl.filter((p): p is Player => !!p); }
    alive(): Player[] { return this.players.filter((p) => !p.out); }
    seatOf(id: string): number { return this.players.find((p) => p.id === id)?.s ?? -1; }

    /** the next seat after `from` still in (and holding cards, unless cards = false); -1 = none */
    nextSeat(from: number, cards = true): number {
        for (let k = 1; k <= N_SEATS; k++) {
            const s = (from + k) % N_SEATS, p = this.d.pl[s];
            if (p && !p.out && (!cards || p.hand.length)) return s;
        }
        return -1;
    }

    start(): void {
        this.ev({ e: 'start' });
        this.d.ph = 'start'; this.d.tl = TIMES.start;
    }

    private round(starter: number): void {
        const D = this.d;
        D.rd++; D.rank = (this.rng() * 3) | 0;
        const deck = shuffled(this.rng);
        for (const p of this.players) { p.hand = p.out ? [] : deck.splice(0, HAND); p.played = 0; }
        D.pile = []; D.must = false; D.lo = -1; D.sp = null;
        const sp = D.pl[starter];
        if (!sp || sp.out) starter = this.nextSeat(starter, false);
        this.ev({ e: 'round', rd: D.rd, rank: D.rank, s: starter });
        for (const p of this.players) this.handChanged(p);
        D.ph = 'deal'; D.tl = TIMES.deal; D.turn = starter;
    }

    get last(): PileEntry | null { return this.d.pile[this.d.pile.length - 1] ?? null; }

    private turnAt(s: number): void {
        const D = this.d, p = D.pl[s];
        if (!p || p.out || !p.hand.length) {
            const n = this.nextSeat(s);
            if (n < 0) { this.round(this.nextSeat(s, false)); return; }
            s = n;
        }
        D.turn = s; D.ph = 'turn'; D.tl = CS_TURN;
        D.must = !!this.last && !this.players.some((q) => !q.out && q.s !== s && q.hand.length);
        D.pl[s]!.botT = 1.2 + this.rng() * 1.9;
        this.dirty = true;
    }

    /** seat s plays these cards (ids from their hand); false = not allowed */
    play(s: number, ids: unknown): boolean {
        const D = this.d, p = D.pl[s];
        if (!p || D.ph !== 'turn' || D.turn !== s || D.must || !Array.isArray(ids)) return false;
        const pick = [...new Set(ids)].filter((c): c is number => typeof c === 'number' && p.hand.includes(c));
        if (pick.length < 1 || pick.length > 3) return false;
        p.hand = p.hand.filter((c) => !pick.includes(c));
        p.played += pick.filter((c) => isOk(c, D.rank)).length;
        D.pile.push({ s, cards: pick });
        this.ev({ e: 'play', s, n: pick.length, emp: p.hand.length ? 0 : 1 });
        this.handChanged(p);
        const nx = this.nextSeat(s);
        if (nx < 0 || nx === s) this.round(this.nextSeat(s, false)); else this.turnAt(nx);
        return true;
    }

    /** seat s calls bluff on the last play */
    call(s: number): boolean {
        const D = this.d, L = this.last;
        if (D.ph !== 'turn' || D.turn !== s || !L || L.s === s) return false;
        const liar = L.cards.some((c) => !isOk(c, D.rank)), loser = liar ? L.s : s;
        this.ev({ e: 'call', s, t: L.s, c: L.cards.slice(), liar: liar ? 1 : 0, rank: D.rank });
        D.ph = 'reveal'; D.tl = TIMES.reveal; D.lo = loser;
        for (const p of this.players) if (p.bot) p.mood = Math.max(0, Math.min(1, p.mood + (this.rng() - 0.5) * 0.2));
        return true;
    }

    /** the loser spins their Jelly Dial: 1 in 6 the first time, 2 in 6 the next... */
    private spin(s: number): void {
        const D = this.d, p = D.pl[s];
        if (!p || p.out) { this.after(s); return; }   // they left during the reveal
        p.dk++;
        const k = Math.min(6, p.dk), hit = this.rng() < k / 6 && s !== this.cheat.lucky, slot = hit ? (this.rng() * k) | 0 : k + ((this.rng() * (6 - k)) | 0);
        const sp: Spin = { s, k, hit: hit ? 1 : 0, slot };
        this.ev({ e: 'spin', ...sp });
        D.sp = sp; D.lo = s;
        D.ph = 'spin'; D.tl = TIMES.spin;
    }

    /** the dial stopped: SPLAT (out) or SAFE */
    private landed(): void {
        const D = this.d, sp = D.sp, p = sp ? D.pl[sp.s] : null;
        if (!sp) { this.after(D.lo); return; }
        if (sp.hit && p && !p.out) { p.out = 1; D.order.push(p.nm); this.ev({ e: 'dunk', s: sp.s }); D.ph = 'dunk'; D.tl = TIMES.dunk; }
        else { this.ev({ e: 'safe', s: sp.s }); D.ph = 'dunk'; D.tl = TIMES.safe; }
    }

    private after(s: number): void {
        if (this.alive().length <= 1) { this.over(); return; }
        const p = this.d.pl[s];
        this.round(p && !p.out ? s : this.nextSeat(s, false));
    }

    private over(): void {
        const D = this.d, alive = this.alive(), w = alive.length === 1 ? alive[0]! : null;
        if (w) D.order.push(w.nm);
        D.winner = w ? w.s : -1;
        this.ev({ e: 'over', s: D.winner });
        D.ph = 'over'; D.tl = TIMES.over;
    }

    /** someone left the table: they're out (a fresh round if it was going on) */
    leave(s: number): void {
        const D = this.d, p = D.pl[s];
        if (!p || p.left) return;
        const was = p.out;
        p.left = 1; p.hand = [];
        if (!was) { p.out = 1; D.order.push(p.nm); }
        this.ev({ e: 'left', s });
        if (D.ph === 'over' || D.ph === 'res') return;
        if (this.alive().length <= 1) { this.over(); return; }
        if (!was && (D.ph === 'turn' || D.ph === 'deal')) this.round(this.nextSeat(s, false));
    }

    /** a human ran out of time: they call if they must, else play one card (a good one if they have it) */
    private auto(p: Player): void {
        this.ev({ e: 'auto', s: p.s });
        if (this.d.must) { this.call(p.s); return; }
        const good = p.hand.filter((c) => isOk(c, this.d.rank));
        this.play(p.s, [good.length ? good[0]! : p.hand[0]!]);
    }

    /** a player (by connection id) asks to play or call; false = refused (their hand is sent again) */
    act(from: string, a: { a?: unknown; c?: unknown; v?: unknown }): boolean {
        const p = this.players.find((q) => !q.bot && q.id === from && !q.left);
        if (!p) return false;
        if (a.a === 'tut') {
            if (!isTutVote(a.v)) return false;
            if (tutVote(this.d.tut, LESSON, from, a.v, this.humans(), this.d.ms)) this.dirty = true;
            return true;
        }
        const ok = a.a === 'play' ? this.play(p.s, a.c) : a.a === 'call' ? this.call(p.s) : false;
        if (!ok) this.handChanged(p);
        return ok;
    }

    private handChanged(p: Player): void { if (!p.bot && !p.left) this.handDirty.add(p.s); }

    /** the people at the table (bots don't vote; whoever left is gone) */
    humans(): string[] { return this.players.filter((p) => !p.bot && !p.left).map((p) => p.id); }

    /** run the timeline: bots think, the clock runs out, the next part starts */
    step(dt: number): void {
        const D = this.d;
        D.ms += dt * 1000;
        // the tutorial starts while a round is dealt (before anyone's turn), and the timeline waits for it
        const deal = D.ph === 'start' || D.ph === 'deal';
        if (tutOn(D.tut) && !deal) { if (tutCancel(D.tut)) this.dirty = true; }   // the game moved on under it (an admin's power)
        if (tutTick(D.tut, LESSON, this.humans(), D.ms, deal)) this.dirty = true;
        if (tutOn(D.tut)) return;
        if (D.ph === 'res') {
            if (Number.isFinite(D.tl)) { D.tl -= dt; if (D.tl <= 0 && !this.finished) { this.finished = true; this.dirty = true; } }
            return;
        }
        D.tl -= dt;
        if (D.ph === 'turn') {
            const p = D.pl[D.turn];
            if (p && p.bot) { p.botT -= dt; if (p.botT <= 0) this.botTurn(p); }
            else if (D.tl <= 0 && p) this.auto(p);
            return;
        }
        if (D.tl > 0) return;
        switch (D.ph) {
            case 'start': { const seats = this.players.filter((p) => !p.out).map((p) => p.s); this.round(seats[(this.rng() * seats.length) | 0] ?? 0); break; }
            case 'deal': this.turnAt(D.turn); break;
            case 'reveal': this.spin(D.lo); break;
            case 'spin': this.landed(); break;
            case 'dunk': this.after(D.lo); break;
            case 'over': D.ph = 'res'; D.tl = this.resultsFor; this.dirty = true; break;
        }
    }

    private botTurn(p: Player): void {
        const m = botMove(this, p, this.rng);
        if (m.a === 'call' && this.cheat.trusting && !this.d.must) {
            // admin power: bots believe everyone, so they play a card instead (a good one if they have it)
            const good = p.hand.filter((c) => isOk(c, this.d.rank));
            this.play(p.s, [good[0] ?? p.hand[0]!]);
        } else if (m.a === 'call') this.call(p.s); else this.play(p.s, m.c);
    }

    // ---------- admin powers (match.ts cheats) ----------

    /** the player whose turn it is passes without playing; false = nobody else can take the turn */
    skipTurn(): boolean {
        const D = this.d;
        if (D.ph !== 'turn') return false;
        const nx = this.nextSeat(D.turn);
        if (nx < 0 || nx === D.turn) return false;
        this.turnAt(nx);
        return true;
    }

    /**
     * Seat s swaps its off-rank cards for table-rank (or wild) ones: first from the cards nobody was dealt, then from
     * the other hands (who get the off-rank card back), so the deck stays whole. False = nothing to swap.
     */
    stackHand(s: number): boolean {
        const D = this.d, me = D.pl[s];
        if (!me || me.out || !me.hand.length || (D.ph !== 'turn' && D.ph !== 'deal')) return false;
        const used = new Set([...this.players.flatMap((p) => p.hand), ...D.pile.flatMap((q) => q.cards)]);
        const spare = [...Array(DECK).keys()].filter((c) => !used.has(c) && isOk(c, D.rank));
        let changed = false;
        for (let i = 0; i < me.hand.length; i++) {
            const c = me.hand[i]!;
            if (isOk(c, D.rank)) continue;
            const free = spare.pop();
            if (free !== undefined) { me.hand[i] = free; changed = true; continue; }
            const from = this.players.find((q) => q.s !== s && q.hand.some((x) => isOk(x, D.rank)));
            if (!from) break;
            const j = from.hand.findIndex((x) => isOk(x, D.rank));
            me.hand[i] = from.hand[j]!; from.hand[j] = c;
            this.handChanged(from);
            changed = true;
        }
        if (changed) this.handChanged(me);
        return changed;
    }

    /** everyone but seat s gets jellied at once, and s wins */
    forceWin(s: number): boolean {
        const D = this.d, w = D.pl[s];
        if (!w || w.out || D.ph === 'over' || D.ph === 'res') return false;
        for (const p of this.alive()) {
            if (p.s === s) continue;
            p.out = 1; p.hand = []; D.order.push(p.nm);
            this.handChanged(p);
            this.ev({ e: 'dunk', s: p.s });
        }
        this.over();
        return true;
    }

    /** what everyone may see */
    pub(): PubState {
        const D = this.d;
        return {
            v: D.v, gid: D.gid, ph: D.ph, tl: Number.isFinite(D.tl) ? Math.max(0, Math.round(D.tl * 10) / 10) : -1, rd: D.rd, rank: D.rank, turn: D.turn, must: D.must ? 1 : 0,
            pile: D.pile.reduce((a, q) => a + q.cards.length, 0), last: this.last ? { s: this.last.s, n: this.last.cards.length } : null,
            claims: D.pile.map((q) => [q.s, q.cards.length] as [number, number]), win: D.winner, lo: D.lo, sp: D.sp ? { ...D.sp } : null,
            pl: D.pl.map((p) => p && { s: p.s, id: p.id, nm: p.nm, user: p.user, bot: p.bot ? 1 : 0, n: p.hand.length, dk: p.dk, out: p.out, left: p.left }),
            order: D.order.slice(), tut: copyTut(D.tut), ck: Math.round(D.ms),
        };
    }

    /** the public state and the events since last time, if anything changed */
    flush(): { s: PubState; e: Ev[] } | null {
        if (!this.dirty) return null;
        this.dirty = false;
        this.d.v++;
        const out = { s: this.pub(), e: this.evs };
        this.evs = [];
        return out;
    }

    /** the cards seat s put on the pile this round, in order */
    pileOf(s: number): number[] { return this.d.pile.filter((q) => q.s === s).flatMap((q) => q.cards); }

    /** the results everyone sees at the end */
    result(): { w: string | null; ws: number; order: string[] } {
        const w = this.d.pl[this.d.winner];
        return { w: w ? w.nm : null, ws: this.d.winner, order: this.d.order.slice().reverse().slice(0, 4) };
    }
}

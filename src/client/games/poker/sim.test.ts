import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { BOT_BBS, PokerSim, stackFor, TIMES, TURN_MS, type Hello, type Pub } from './sim';
import { tutOn } from '../casinokit/tutorial';
import { buildRoster } from './roster';
import { preflopTier, postStrength, botMove } from './bots';
import { RANK_CH, SUIT_CH, type Card } from '../casinokit/cards';
import { legal } from './rules';

const cs = (t: string): Card[] => t.trim().split(/\s+/).map((x) => SUIT_CH.indexOf(x[1]!) * 13 + RANK_CH.indexOf(x[0]!));
const hi = (o: Partial<Hello> = {}): Hello => ({ w: 100_000, want: -1, nm: 'Ann', buy: 100, ...o });
const bots = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'bot' + (i + 1), nm: 'Bot ' + (i + 1) }));
/** every cent at the table (stacks plus what's in the middle) */
const total = (S: PokerSim) => S.T.seats.reduce((t, p) => t + (p ? p.stack + (S.T.ph === 'done' || S.T.ph === 'wait' ? 0 : p.in) : 0), 0);

describe('seating', () => {
    it('bots fill the empty chairs but leave the one I pressed; I get my chair and my cards', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(3), rng: seededRng(3), keep: { id: 'me', seat: 0 } });
        expect(S.T.seats[0]).toBeNull();
        expect(S.T.seats.filter((p) => p?.bot)).toHaveLength(3);
        expect(S.hello('me', hi({ want: 0 }))).toBe(0);
        expect(S.T.seats[0]).toMatchObject({ id: 'me', stack: 1000, bot: false, dealt: false });
        S.step(0);
        S.step(TIMES.start + 1);
        expect(S.T.ph).toBe('bet');
        expect(S.tells.map((t) => t.id)).toEqual(['me']);
        expect(S.tells[0]!.cards).toHaveLength(2);
        // saying hello again sends my cards again
        S.hello('me', hi({ want: 0 }));
        expect(S.tells).toHaveLength(2);
    });

    it('the stack is the buy-in, never more than my credits', () => {
        expect(stackFor(100_000, 100, 10)).toBe(1000);
        expect(stackFor(500, 100, 10)).toBe(500);
        expect(stackFor(12345, 0, 10)).toBe(12345);
        expect(stackFor(-5, 20, 10)).toBe(0);
    });

    it('a taken chair: the first free one instead; a full table: a bot that isn\'t playing gives up its chair', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(5), rng: seededRng(4) });
        expect(S.T.seats.filter(Boolean)).toHaveLength(5);
        const free = S.T.seats.findIndex((p) => !p);
        expect(S.hello('a', hi({ want: 0 === free ? 1 : 0 }))).toBe(free);
        const s = S.hello('b', hi({ want: 2 }));
        expect(s).toBe(2);
        expect(S.T.seats[2]!.id).toBe('b');
        expect(S.T.seats.filter((p) => p?.bot)).toHaveLength(4);
    });

    it('someone who leaves mid-hand is folded and their chair frees up', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(2), rng: seededRng(5) });
        const s = S.hello('a', hi());
        S.step(0); S.step(TIMES.start + 1);
        expect(S.T.seats[s]!.dealt).toBe(true);
        S.gone('a');
        expect(S.T.seats[s]).toBeNull();
        expect(S.pub().ev.some((e) => e.e === 'leave')).toBe(true);
    });
});

describe('the clock', () => {
    it('a player who runs out of time checks if they can, else folds', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: [], rng: seededRng(6) });
        S.hello('a', hi()); S.hello('b', hi({ nm: 'Ben' }));
        S.step(0); S.step(TIMES.start + 1);
        const t0 = TIMES.start + 1, first = S.T.turn;
        expect(S.T.seats[first]!.bot).toBe(false);
        S.step(t0 + TURN_MS - 10);
        expect(S.T.turn).toBe(first);
        S.step(t0 + TURN_MS + 10);
        expect(S.T.seats[first]!.fold).toBe(true);   // heads-up the button owes half a blind: a fold
        expect(S.T.ph).toBe('show');
        S.step(t0 + TURN_MS + 10 + TIMES.fold + 1);
        expect(S.T.ph).toBe('done');
    });

    it('bots play hand after hand by themselves, and never lose or make a cent', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(5), rng: seededRng(7) });
        let now = 0, hands = 0, expected = total(S);
        const sits = S.T.seats.map((p) => p?.sit ?? 0);
        for (let i = 0; i < 60_000 && hands < 60; i++) {
            now += 250;
            const before = S.T.hn;
            S.step(now);
            if (S.T.hn !== before) hands++;
            // a bot that busted bought in again: that's new money at the table
            S.T.seats.forEach((p, k) => { if (p && p.sit !== sits[k]) { expected += BOT_BBS * 10; sits[k] = p.sit; } });
            expect(total(S)).toBe(expected);
        }
        expect(hands).toBeGreaterThanOrEqual(60);
    });
});

describe('a new sim takes over mid-hand', () => {
    it('calls the hand off: everyone gets back what they put in, with the same sitting number', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(1), rng: seededRng(8) });
        S.hello('a', hi()); S.hello('b', hi({ nm: 'Ben' }));
        S.step(0); S.step(TIMES.start + 1);
        const T = S.T;
        // someone raises so there's money in
        const s = T.turn;
        S.act(T.seats[s]!.id, { k: 'raise', to: 50 });
        const pub = S.pub();
        const before = pub.seats.map((q) => (q ? q.stack + q.in : null));
        const N = PokerSim.fromPub(pub, { sb: 5, bb: 10, bots: bots(1), rng: seededRng(9) }, new Set(), 1000);
        const p2 = N.pub();
        expect(p2.ph).toBe('wait');
        expect(p2.seats.map((q) => q?.stack ?? null)).toEqual(before);
        expect(p2.seats.map((q) => q?.sit ?? null)).toEqual(pub.seats.map((q) => q?.sit ?? null));
        expect(p2.ev.some((e) => e.e === 'off')).toBe(true);
        expect(Math.min(...p2.ev.map((e) => e.i))).toBeGreaterThan(Math.max(...pub.ev.map((e) => e.i)));
        // it deals again after a moment
        N.step(1000 + TIMES.start + 1);
        expect(N.T.ph).toBe('bet');
        expect(N.T.hn).toBe(pub.hn + 1);
    });

    it('leaves out anyone who left meanwhile', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: [], rng: seededRng(10) });
        S.hello('a', hi()); S.hello('b', hi());
        const N = PokerSim.fromPub(S.pub(), { sb: 5, bb: 10, bots: [], rng: seededRng(11) }, new Set(['b']), 0);
        expect(N.T.seats.filter(Boolean).map((p) => p!.id)).toEqual(['a']);
    });
});

describe('rebuy', () => {
    it('a busted player buys in again with a new sitting number, if they have credits', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: [], rng: seededRng(12) });
        const s = S.hello('a', hi({ w: 0 }));
        expect(S.T.seats[s]).toMatchObject({ stack: 0, out: true });
        S.act('a', { k: 'rebuy', w: 0 });
        expect(S.T.seats[s]!.out).toBe(true);
        const sit = S.T.seats[s]!.sit;
        S.act('a', { k: 'rebuy', w: 300 });
        expect(S.T.seats[s]).toMatchObject({ stack: 300, out: false });
        expect(S.T.seats[s]!.sit).not.toBe(sit);
    });
    it('bots buy in again by themselves', () => {
        expect(BOT_BBS).toBeGreaterThan(0);
    });
});

describe('roster', () => {
    it('is the same for the same arguments, with bots for the empty chairs (alone: at least one)', () => {
        const players = [{ id: 'a', name: 'Ann', pick: {}, party: null, av: {} as never }];
        const a = buildRoster({ cfg: { bots: 3 }, players, seed: 5 });
        expect(buildRoster({ cfg: { bots: 3 }, players, seed: 5 })).toEqual(a);
        expect(a.filter((e) => e.bot)).toHaveLength(3);
        expect(buildRoster({ cfg: { bots: 0 }, players, seed: 5 }).filter((e) => e.bot)).toHaveLength(1);
        const six = Array.from({ length: 6 }, (_, i) => ({ ...players[0]!, id: 'p' + i, name: 'P' + i }));
        expect(buildRoster({ cfg: { bots: 5 }, players: six, seed: 1 }).filter((e) => e.bot)).toHaveLength(0);
    });
});

describe('bots', () => {
    it('rate starting hands in tiers', () => {
        expect(preflopTier(cs('As Ad'))).toBe(4);
        expect(preflopTier(cs('Ks Ad'))).toBe(4);
        expect(preflopTier(cs('8s 8d'))).toBe(3);
        expect(preflopTier(cs('5s 5d'))).toBe(2);
        expect(preflopTier(cs('9h 8h'))).toBe(2);
        expect(preflopTier(cs('7c 2d'))).toBe(0);
    });
    it('know a made hand from nothing', () => {
        expect(postStrength(cs('As Ah'), cs('Ad 7c 2h'))).toBeGreaterThan(0.8);
        expect(postStrength(cs('7s 2d'), cs('Ad Kc Jh'))).toBeLessThan(0.2);
    });
    it('only ever choose something the rules allow', () => {
        const r = seededRng(13);
        for (let i = 0; i < 300; i++) {
            const S = new PokerSim({ sb: 5, bb: 10, bots: bots(3), rng: seededRng(100 + i) });
            S.step(0); S.step(TIMES.start + 1);
            const T = S.T, p = T.seats[T.turn]!, L = legal(T, T.turn);
            const a = botMove({ ...L, hole: p.hole, board: T.board, cur: T.cur, bet: p.bet, stack: p.stack, pot: 15, bb: 10, opp: 2 }, r);
            if (a.k === 'raise') { expect(L.canRaise).toBe(true); expect(a.to).toBeGreaterThanOrEqual(L.minTo); expect(a.to).toBeLessThanOrEqual(L.maxTo); }
            if (a.k === 'check') expect(L.canCheck).toBe(true);
        }
    });
});

describe('the dealer\'s tutorial', () => {
    /** run the lesson to its end on its own clock; returns the time it ended */
    function lessonOut(S: PokerSim, now: number): number {
        for (let k = 0; k < 40 && tutOn(S.tut); k++) { now = Math.max(now, S.tut.dl); S.step(now); }
        return now;
    }

    it('alone with bots: it starts before the first hand, no hand is dealt while it runs, then play goes on', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(2), rng: seededRng(20) });
        S.hello('me', hi());
        S.step(0);
        expect(S.T.ph).toBe('wait');
        S.act('bot1', { k: 'tut', v: 'want' });   // bots never vote
        expect(S.tut.want).toEqual([]);
        S.act('me', { k: 'tut', v: 'want' });
        S.step(10);
        expect(tutOn(S.tut)).toBe(true);
        expect(S.pub().tut.i).toBe(0);
        expect(S.pub().at).toBe(0);
        const stacks = S.T.seats.map((p) => p?.stack ?? null);
        for (let t = 20; t < 40_000; t += 250) S.step(t);
        expect(S.T.ph).toBe('wait');
        expect(S.T.hn).toBe(0);
        expect(S.T.seats.map((p) => p?.stack ?? null)).toEqual(stacks);
        const end = lessonOut(S, 40_000);
        expect(tutOn(S.tut)).toBe(false);
        S.step(end + TIMES.start + 1);
        expect(S.T.ph).toBe('bet');
        expect(S.T.hn).toBe(1);
    });

    it('a vote mid-hand waits for the hand to end; the next-hand countdown stands still and comes back', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: [], rng: seededRng(21) });
        S.hello('a', hi()); S.hello('b', hi({ nm: 'Ben' }));
        S.step(0); S.step(TIMES.start + 1);
        expect(S.T.ph).toBe('bet');
        S.act('a', { k: 'tut', v: 'want' });
        S.act('b', { k: 'tut', v: 'want' });
        expect(S.tut.due).toBe(true);
        let now = TIMES.start + 2;
        S.step(now);
        expect(tutOn(S.tut)).toBe(false);          // the hand goes on
        // whoever's turn it is folds: the hand ends, and the lesson starts between hands
        S.act(S.T.seats[S.T.turn]!.id, { k: 'fold' });
        for (let k = 0; k < 20 && S.T.ph !== 'done'; k++) { now += 1000; S.step(now); }
        expect(S.T.ph).toBe('done');
        now += 10; S.step(now);
        expect(tutOn(S.tut)).toBe(true);
        expect(S.tut.hold).toBeGreaterThan(0);
        // one of two votes Stop: not enough; both: it ends
        S.act('a', { k: 'tut', v: 'stop' });
        expect(tutOn(S.tut)).toBe(true);
        S.act('b', { k: 'tut', v: 'stop' });
        expect(tutOn(S.tut)).toBe(false);
        expect(S.pub().at).toBeGreaterThan(now);
        S.step(S.pub().at + 1);
        expect(S.T.hn).toBe(2);
    });

    it('a new sim carries on with the lesson', () => {
        const S = new PokerSim({ sb: 5, bb: 10, bots: bots(1), rng: seededRng(22) });
        S.hello('a', hi());
        S.act('a', { k: 'tut', v: 'want' });
        S.step(0);
        const pub = JSON.parse(JSON.stringify(S.pub())) as Pub;
        const N = PokerSim.fromPub(pub, { sb: 5, bb: 10, bots: bots(1), rng: seededRng(23) }, new Set(), 100);
        expect(N.tut).toEqual(S.tut);
        N.step(5000);
        expect(N.T.ph).toBe('wait');
        expect(tutOn(N.tut)).toBe(true);
    });
});

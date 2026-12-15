// An admin's rigs at the casino tables (TableHost.rig, the server's admin power): each decides exactly the next round.

import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { DECK } from './cards';
import { RouletteTable } from '../roulette/sim';
import { RouletteHost } from '../roulette/host';
import { BlackjackHost } from '../blackjack/host';
import { RIG_CARDS, Table as BjTable, isBlackjack, totalOf } from '../blackjack/rules';
import { act, award, legal, newTable, nextStreet, rigWinner, sitDown, startHand, RIG_FLOP, RIG_HOLE } from '../poker/rules';

const env = { rng: seededRng(7), nameOf: (id: string) => id.toUpperCase() };

describe('roulette rig', () => {
    it('lands the next spin on the number, once', () => {
        const T = new RouletteTable(undefined, seededRng(3));
        T.rigN = 7;
        T.spin(0);
        expect(T.s.sp!.n).toBe(7);
        expect(T.rigN).toBeNull();
    });

    it('refuses a number that isn\'t on the wheel, and can be taken back', () => {
        const H = new RouletteHost(undefined, env);
        expect(H.rig({ n: 37 }).ok).toBe(false);
        expect(H.rig({ n: 0 })).toEqual({ ok: true, note: 'Roulette: the next spin lands on 0' });
        H.rig({ clear: true });
        expect(H.T.rigN).toBeNull();
    });
});

describe('blackjack rig', () => {
    const table = () => { const T = new BjTable({ max: 1_000_000, rng: seededRng(5) }); T.sitDown(0, 'p1', 'P1', 100_000); return T; };
    /** run the clock until the round is settled, standing on every turn */
    const play = (T: BjTable) => { let t = 1; for (let k = 0; k < 60 && T.ph !== 'settle'; k++) { t += 10_000; if (T.ph === 'play') T.move(0, 'stand', t); T.tick(t); } };

    it('deals the player blackjack and the dealer a bust', () => {
        const T = table();
        T.rigNext = { bj: 'p1', dealer: 'bust' };
        T.placeBet(0, 1000, 0);
        expect(T.seats[0]!.hands[0]!.c).toEqual([RIG_CARDS.aceS, RIG_CARDS.kingH]);
        expect(T.dealer).toEqual([RIG_CARDS.sixH, RIG_CARDS.tenS]);
        expect(T.rigNext).toBeNull();
    });

    it('makes the dealer bust when someone is still in', () => {
        const T = table();
        T.rigNext = { dealer: 'bust' };
        T.placeBet(0, 1000, 0);
        play(T);
        expect(totalOf(T.dealer)).toBeGreaterThan(21);
        expect(T.seats[0]!.stack).toBeGreaterThan(100_000 - 1000);
    });

    it('gives the dealer blackjack', () => {
        const T = table();
        T.rigNext = { dealer: 'blackjack' };
        T.placeBet(0, 1000, 0);
        expect(isBlackjack(T.dealer)).toBe(true);
        play(T);
        expect(T.seats[0]!.stack).toBe(100_000 - 1000);
    });

    it('only rigs for someone seated', () => {
        const H = new BlackjackHost({ bots: 0 }, env);
        expect(H.rig({ bj: 'nobody' }).ok).toBe(false);
        H.hello('p1', { w: 100_000 }, 0);
        expect(H.rig({ bj: 'p1' }).note).toBe('Blackjack, next deal: P1 gets blackjack');
    });
});

describe('Hold\'em rig', () => {
    it('gives the rigged seat a royal flush that wins, with every card still dealt once', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const T = newTable(5, 10, 4);
            for (let i = 0; i < 4; i++) sitDown(T, i, { id: 'p' + i, nm: 'P' + i, bot: false, stack: 1000, sit: i + 1, buy: 1000 });
            expect(startHand(T, seededRng(seed))).toBe(true);
            expect(rigWinner(T, 2)).toBe(true);
            expect(T.seats[2]!.hole).toEqual([...RIG_HOLE]);
            // everyone checks or calls every street to the showdown
            const round = () => { for (let k = 0; k < 20 && T.ph === 'bet'; k++) act(T, T.turn, legal(T, T.turn).toCall ? { k: 'call' } : { k: 'check' }); };
            round();
            nextStreet(T);
            expect(T.board).toEqual([...RIG_FLOP]);
            for (let k = 0; k < 10 && (T.ph === 'bet' || T.ph === 'deal'); k++) { round(); if (T.ph === 'deal') nextStreet(T); }
            expect(T.ph).toBe('show');
            const seen = [...T.board, ...T.deck, ...T.seats.flatMap((p) => p?.hole ?? [])];
            expect(new Set(seen).size).toBe(seen.length);
            expect(seen.length).toBeLessThanOrEqual(DECK);
            award(T);
            expect(T.wins.map((w) => w.s)).toEqual([2]);
        }
    });

    it('won\'t rig someone who isn\'t dealt in', () => {
        const T = newTable(5, 10, 4);
        for (let i = 0; i < 2; i++) sitDown(T, i, { id: 'p' + i, nm: 'P' + i, bot: false, stack: 1000, sit: i + 1, buy: 1000 });
        startHand(T, seededRng(1));
        expect(rigWinner(T, 3)).toBe(false);
    });
});

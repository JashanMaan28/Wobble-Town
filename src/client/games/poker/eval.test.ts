import { describe, expect, it } from 'vitest';
import { RANK_CH, SUIT_CH, type Card } from '../casinokit/cards';
import { catName, FLUSH, FULL, HIGH, handName, PAIR, QUADS, rate, STRAIGHT, STRAIGHT_FLUSH, TRIPS, TWO_PAIR } from './eval';

/** "As Kh 7d" -> cards */
const cs = (t: string): Card[] => t.trim().split(/\s+/).map((x) => SUIT_CH.indexOf(x[1]!) * 13 + RANK_CH.indexOf(x[0]!));
const r = (t: string) => rate(cs(t));
const beats = (a: string, b: string) => expect(r(a).score).toBeGreaterThan(r(b).score);
const ties = (a: string, b: string) => expect(r(a).score).toBe(r(b).score);

describe('rate: categories', () => {
    it('finds every category from seven cards', () => {
        expect(r('As Ks Qs Js Ts 2d 3c').cat).toBe(STRAIGHT_FLUSH);
        expect(r('9h 9d 9s 9c Kd 2c 3c').cat).toBe(QUADS);
        expect(r('9h 9d 9s Kc Kd 2c 3c').cat).toBe(FULL);
        expect(r('2h 7h 9h Jh Kh Ad Ac').cat).toBe(FLUSH);
        expect(r('5d 6c 7h 8s 9d Kc Kd').cat).toBe(STRAIGHT);
        expect(r('7d 7c 7h As 9d Kc 2d').cat).toBe(TRIPS);
        expect(r('7d 7c 9h 9s Ad Kc 2d').cat).toBe(TWO_PAIR);
        expect(r('7d 7c 9h Js Ad Kc 2d').cat).toBe(PAIR);
        expect(r('7d 3c 9h Js Ad Kc 2d').cat).toBe(HIGH);
    });

    it('ranks the categories in order', () => {
        const order = ['7d 3c 9h Js Ad', '7d 7c 9h Js Ad', '7d 7c 9h 9s Ad', '7d 7c 7h Js Ad', '5d 6c 7h 8s 9d', '2h 7h 9h Jh Kh', '9h 9d 9s Kc Kd', '9h 9d 9s 9c Kd', '5s 6s 7s 8s 9s'];
        for (let i = 1; i < order.length; i++) beats(order[i]!, order[i - 1]!);
    });

    it('works with five and six cards', () => {
        expect(r('As Ad Kc Kd 2h').cat).toBe(TWO_PAIR);
        expect(r('As Ad Kc Kd 2h 2c').cat).toBe(TWO_PAIR);
    });
});

describe('rate: straights', () => {
    it('counts the wheel A-2-3-4-5 as a Five-high straight, the lowest', () => {
        const w = r('Ad 2c 3h 4s 5d Kc 9d');
        expect(w.cat).toBe(STRAIGHT);
        expect(handName(w)).toBe('Straight, Five high');
        beats('2d 3c 4h 5s 6d Kc 9d', 'Ad 2c 3h 4s 5d Kc 9d');
    });
    it('takes the highest straight of a long run', () => {
        expect(handName(r('4d 5c 6h 7s 8d 9c 2d'))).toBe('Straight, Nine high');
    });
    it('does not wrap round past the ace', () => {
        expect(r('Qd Kc Ah 2s 3d 8c 9d').cat).toBe(HIGH);
    });
    it('finds a steel wheel and a royal flush', () => {
        expect(handName(r('Ah 2h 3h 4h 5h Kd Qd'))).toBe('Straight Flush, Five high');
        expect(handName(r('Ah Kh Qh Jh Th 9h 8h'))).toBe('Royal Flush');
        expect(catName(r('Ah Kh Qh Jh Th 9h 8h'))).toBe('Royal Flush');
    });
    it('prefers a straight flush over a bigger plain straight', () => {
        const x = r('5h 6h 7h 8h 9h Td Jc');
        expect(x.cat).toBe(STRAIGHT_FLUSH);
        expect(handName(x)).toBe('Straight Flush, Nine high');
    });
});

describe('rate: kickers and ties', () => {
    it('compares pairs by kickers', () => {
        beats('Kd Kc Ah 7s 3d', 'Kh Ks Qh Js Td');
        beats('Kd Kc Ah 7s 4d', 'Kh Ks Ad 7c 3d');
        ties('Kd Kc Ah 7s 4d 2c 3h', 'Kh Ks Ad 7c 4h 2d 3s');
    });
    it('uses only the best five: a sixth or seventh card never counts', () => {
        ties('Ad Ac Kh Qs Jd 3c 2h', 'Ah As Kd Qc Jh 4c 5h');
    });
    it('two pair: top pair, then second pair, then the kicker (a third pair can be the kicker)', () => {
        beats('Ad Ac 3h 3s 5d', 'Kd Kc Qh Qs Ad');
        beats('Kd Kc 9h 9s 2d', 'Kh Ks 8h 8s Ad');
        const x = r('Kd Kc 9h 9s 7d 7c 2h');
        expect(handName(x)).toBe('Two Pair, Kings and Nines');
        expect(x.score).toBe(r('Kd Kc 9h 9s 7d').score);
        beats('Kd Kc 9h 9s Qd 7c 7h', 'Kh Ks 9d 9c Jh 7d 7s');
    });
    it('trips and quads kickers', () => {
        beats('7d 7c 7h As 2d', '7d 7c 7h Ks Qd');
        beats('9h 9d 9s 9c Ad', '9h 9d 9s 9c Kd');
    });
    it('full houses compare the three first, then the pair; two sets make a full house', () => {
        beats('9h 9d 9s 2c 2d', '8h 8d 8s Ac Ad');
        beats('9h 9d 9s Kc Kd', '9h 9d 9s Qc Qd');
        const x = r('9h 9d 9s 5c 5d 5s 2c');
        expect(x.cat).toBe(FULL);
        expect(handName(x)).toBe('Full House, Nines full of Fives');
    });
    it('flushes compare all five cards', () => {
        beats('Ah Kh 9h 5h 3h', 'Ah Kh 9h 5h 2h');
        ties('Ah Kh 9h 5h 3h', 'Ad Kd 9d 5d 3d');
        const x = r('Ah Kh 9h 5h 3h 2h 4c');
        expect(x.five).toHaveLength(5);
        expect(handName(x)).toBe('Flush, Ace high');
    });
    it('a board that plays splits', () => {
        // both play the board's straight
        ties('2c 3d Td Jc Qh Kd As', '2h 4d Td Jc Qh Kd As');
    });
});

describe('handName', () => {
    it('names hands in words', () => {
        expect(handName(r('Kd Kc 7h 7s 2d'))).toBe('Two Pair, Kings and Sevens');
        expect(handName(r('Kd Kc 7h 8s 2d'))).toBe('Pair of Kings');
        expect(handName(r('Kd 3c 7h 8s 2d'))).toBe('High Card, King');
        expect(handName(r('6d 6c 6h 8s 2d'))).toBe('Three of a Kind, Sixes');
        expect(handName(r('Qd Qc Qh Qs 2d'))).toBe('Four of a Kind, Queens');
        expect(handName(r('Th Jh 2h 4h 8h'))).toBe('Flush, Jack high');
    });
    it('gives the five cards that make the hand', () => {
        const x = r('Kd Kc 7h 7s 2d Ac 3c');
        expect(new Set(x.five)).toEqual(new Set(cs('Kd Kc 7h 7s Ac')));
        const w = r('Ad 2c 3h 4s 5d Kc 9d');
        expect(new Set(w.five)).toEqual(new Set(cs('Ad 2c 3h 4s 5d')));
    });
});

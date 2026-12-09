// The poker hand evaluator: the best five cards out of five to seven, as one number that compares (bigger wins,
// equal = a split), with the hand's name ("Two Pair, Kings and Sevens"). Cards are the kit's 0..51 (rank = c % 13,
// 0 = 2 ... 12 = A; suit = c / 13). Pure: no DOM, no three.js.

import { rankOf, suitOf, type Card } from '../casinokit/cards';

/** hand categories, weakest first */
export const CATS = ['High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'] as const;
export const HIGH = 0, PAIR = 1, TWO_PAIR = 2, TRIPS = 3, STRAIGHT = 4, FLUSH = 5, FULL = 6, QUADS = 7, STRAIGHT_FLUSH = 8;

const ONE = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'] as const;
const MANY = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'] as const;

export interface Rated {
    /** compare these: higher is better, equal is a tie */
    score: number;
    cat: number;
    /** the five cards that make it, the ones that count first */
    five: Card[];
}

/** pack a category and up to five ranks (most important first) into one number */
const pack = (cat: number, ranks: number[]): number => {
    let s = cat;
    for (let i = 0; i < 5; i++) s = s * 16 + (ranks[i] ?? 0);
    return s;
};

/** the top card of the highest straight in a set of ranks (bit r = rank r is there), or -1. A-2-3-4-5 is Five high. */
function straightTop(mask: number): number {
    for (let top = 12; top >= 4; top--) {
        const need = 0b11111 << (top - 4);
        if ((mask & need) === need) return top;
    }
    // the wheel: A 2 3 4 5
    const wheel = (1 << 12) | 0b1111;
    return (mask & wheel) === wheel ? 3 : -1;
}

/** the cards of a straight that tops at `top`, picked from `cards` */
function straightCards(cards: Card[], top: number): Card[] {
    const out: Card[] = [];
    for (let k = 0; k < 5; k++) {
        const r = top - k < 0 ? 12 : top - k;   // the wheel's ace counts as the one
        out.push(cards.find((c) => rankOf(c) === r)!);
    }
    return out;
}

/** the best five-card hand from 5 to 7 cards */
export function rate(cards: readonly Card[]): Rated {
    const all = cards.slice().sort((a, b) => rankOf(b) - rankOf(a));
    // a flush (with 7 cards there can only be one suit with five or more)
    const bySuit: Card[][] = [[], [], [], []];
    for (const c of all) bySuit[suitOf(c)]!.push(c);
    const fl = bySuit.find((s) => s.length >= 5) ?? null;
    if (fl) {
        let m = 0;
        for (const c of fl) m |= 1 << rankOf(c);
        const top = straightTop(m);
        if (top >= 0) return { score: pack(STRAIGHT_FLUSH, [top]), cat: STRAIGHT_FLUSH, five: straightCards(fl, top) };
    }
    // groups of the same rank: biggest group first, then the higher rank
    const byRank = new Map<number, Card[]>();
    for (const c of all) { const r = rankOf(c); const g = byRank.get(r); if (g) g.push(c); else byRank.set(r, [c]); }
    const groups = [...byRank.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);
    const g0 = groups[0]!, g1 = groups[1];
    /** the highest cards not already used, as kickers */
    const kick = (used: Card[], n: number): Card[] => all.filter((c) => !used.includes(c)).slice(0, n);
    if (g0[1].length === 4) {
        const k = kick(g0[1], 1);
        return { score: pack(QUADS, [g0[0], rankOf(k[0]!)]), cat: QUADS, five: [...g0[1], ...k] };
    }
    if (g0[1].length === 3 && g1 && g1[1].length >= 2) {
        return { score: pack(FULL, [g0[0], g1[0]]), cat: FULL, five: [...g0[1], ...g1[1].slice(0, 2)] };
    }
    if (fl) {
        const five = fl.slice(0, 5);
        return { score: pack(FLUSH, five.map(rankOf)), cat: FLUSH, five };
    }
    let m = 0;
    for (const c of all) m |= 1 << rankOf(c);
    const top = straightTop(m);
    if (top >= 0) return { score: pack(STRAIGHT, [top]), cat: STRAIGHT, five: straightCards(all, top) };
    if (g0[1].length === 3) {
        const k = kick(g0[1], 2);
        return { score: pack(TRIPS, [g0[0], ...k.map(rankOf)]), cat: TRIPS, five: [...g0[1], ...k] };
    }
    if (g0[1].length === 2 && g1 && g1[1].length === 2) {
        const used = [...g0[1], ...g1[1]], k = kick(used, 1);
        return { score: pack(TWO_PAIR, [g0[0], g1[0], ...k.map(rankOf)]), cat: TWO_PAIR, five: [...used, ...k] };
    }
    if (g0[1].length === 2) {
        const k = kick(g0[1], 3);
        return { score: pack(PAIR, [g0[0], ...k.map(rankOf)]), cat: PAIR, five: [...g0[1], ...k] };
    }
    const five = all.slice(0, 5);
    return { score: pack(HIGH, five.map(rankOf)), cat: HIGH, five };
}

/** the ranks packed in a score, most important first */
const ranksOf = (score: number): number[] => {
    const out: number[] = [];
    for (let i = 4; i >= 0; i--) out.push(Math.floor(score / 16 ** i) % 16);
    return out;
};

/** a rank in the plural: "Kings" */
export const ranksName = (r: number): string => MANY[r] ?? '';

/** "Two Pair, Kings and Sevens", "Flush, Ace high", "Straight, Five high", "Royal Flush" */
export function handName(r: Pick<Rated, 'score' | 'cat'>): string {
    const [a = 0, b = 0] = ranksOf(r.score);
    switch (r.cat) {
        case STRAIGHT_FLUSH: return a === 12 ? 'Royal Flush' : `Straight Flush, ${ONE[a]} high`;
        case QUADS: return `Four of a Kind, ${MANY[a]}`;
        case FULL: return `Full House, ${MANY[a]} full of ${MANY[b]}`;
        case FLUSH: return `Flush, ${ONE[a]} high`;
        case STRAIGHT: return `Straight, ${ONE[a]} high`;
        case TRIPS: return `Three of a Kind, ${MANY[a]}`;
        case TWO_PAIR: return `Two Pair, ${MANY[a]} and ${MANY[b]}`;
        case PAIR: return `Pair of ${MANY[a]}`;
        default: return `High Card, ${ONE[a]}`;
    }
}

/** the category's short name ("Flush"; a royal flush says so) */
export const catName = (r: Pick<Rated, 'score' | 'cat'>): string => (r.cat === STRAIGHT_FLUSH && ranksOf(r.score)[0] === 12 ? 'Royal Flush' : CATS[r.cat]!);

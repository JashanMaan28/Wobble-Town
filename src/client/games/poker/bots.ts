// The bots' poker: simple but believable. Before the flop they play by how good their two cards are (five tiers);
// after it by what they've made with the board (and their draws), with some randomness, a bluff now and then, and
// bets of half the pot to the whole pot. Pure: the rng comes in, so tests can pin it.

import { rankOf, suitOf, type Card } from '../casinokit/cards';
import type { Rng } from '../../engine/math';
import { FLUSH, HIGH, PAIR, rate, STRAIGHT, TRIPS, TWO_PAIR } from './eval';
import type { Act, Legal } from './rules';

export interface BotView extends Legal {
    hole: Card[];
    board: Card[];
    /** the bet to match and what I've put in on this street */
    cur: number;
    bet: number;
    stack: number;
    /** everything in the middle, bets included */
    pot: number;
    bb: number;
    /** how many others are still in */
    opp: number;
}

/** two cards before the flop: 4 premium (AA, KK, QQ, JJ, AK) ... 0 trash */
export function preflopTier(hole: readonly Card[]): number {
    const [a, b] = [rankOf(hole[0]!), rankOf(hole[1]!)].sort((x, y) => y - x) as [number, number];
    const suited = suitOf(hole[0]!) === suitOf(hole[1]!), gap = a - b;
    const A = 12, K = 11, Q = 10, J = 9, T = 8;
    if (a === b) return a >= J ? 4 : a >= 6 ? 3 : 2;
    if (a === A && b === K) return 4;
    if (a === A && (b === Q || (b === J && suited))) return 3;
    if (a === K && b === Q && suited) return 3;
    if (a === A && (b >= T || suited)) return 2;
    if (a >= Q && b >= T) return 2;
    if (suited && gap === 1 && b >= 4) return 2;
    if (a >= T && b >= T) return 1;
    if (suited && (gap <= 2 || a === K)) return 1;
    if (gap === 1 && b >= 5) return 1;
    return 0;
}

/** what my cards make with the board, 0 (nothing) to 1 (the nuts or near it); draws count a little */
export function postStrength(hole: readonly Card[], board: readonly Card[]): number {
    const mine = rate([...hole, ...board]), table = rate(board);
    const boardTop = Math.max(...board.map(rankOf));
    let s: number;
    if (mine.cat >= STRAIGHT && mine.cat > table.cat) s = mine.cat >= FLUSH ? 0.95 : 0.88;
    else if (mine.cat === TRIPS && table.cat < TRIPS) s = 0.82;
    else if (mine.cat === TWO_PAIR && table.cat < TWO_PAIR) s = 0.72;
    else if (mine.cat === PAIR && table.cat < PAIR) {
        const pr = rankOf(mine.five[0]!);
        const pocket = rankOf(hole[0]!) === rankOf(hole[1]!);
        if (pocket && pr > boardTop) s = 0.66;
        else if (pr >= boardTop) s = 0.5 + Math.max(...hole.map(rankOf)) / 120;
        else s = pr >= 6 ? 0.38 : 0.3;
    } else if (mine.cat > table.cat) s = 0.6;
    else s = mine.cat === HIGH ? 0.08 + (Math.max(...hole.map(rankOf)) === 12 ? 0.08 : 0) : 0.18;
    // draws, while there are cards to come
    if (board.length < 5) {
        const all = [...hole, ...board];
        for (let su = 0; su < 4; su++) {
            const n = all.filter((c) => suitOf(c) === su).length, mineN = hole.filter((c) => suitOf(c) === su).length;
            if (n === 4 && mineN > 0) s += 0.14;
        }
        let m = 0;
        for (const c of all) m |= 1 << rankOf(c);
        // four in a row: bit 0 is the ace counting low, bit r + 1 is rank r
        const bits = (m << 1) | ((m >> 12) & 1);
        for (let lo = 0; lo <= 10; lo++) if (((bits >> lo) & 0b1111) === 0b1111) { s += 0.08; break; }
    }
    return Math.min(1, s);
}

/** a bet of about `frac` of the pot, as a raise-to amount the rules allow */
function sized(v: BotView, frac: number): number {
    const call = Math.max(0, v.cur - v.bet);
    const to = v.cur + Math.round((v.pot + call) * frac);
    return Math.max(v.minTo, Math.min(v.maxTo, to));
}

const raise = (v: BotView, to: number): Act => (to >= v.maxTo * 0.92 ? { k: 'allin' } : { k: 'raise', to });
const passive = (v: BotView): Act => (v.canCheck ? { k: 'check' } : { k: 'call' });

/** what a bot does */
export function botMove(v: BotView, rng: Rng): Act {
    const call = v.toCall, odds = call > 0 ? call / (v.pot + call) : 0;
    const bigCall = call >= v.stack * 0.45;
    if (v.board.length === 0) {
        const t = preflopTier(v.hole), raised = v.cur > v.bb, toBB = v.cur / v.bb;
        if (t === 4) {
            if (!v.canRaise) return passive(v);
            if (bigCall || rng() < 0.15) return { k: 'allin' };
            return raise(v, raised ? Math.max(v.minTo, v.cur * 3) : Math.max(v.minTo, v.bb * (2.5 + rng())));
        }
        if (t === 3) {
            if (!raised && v.canRaise && rng() < 0.75) return raise(v, Math.max(v.minTo, Math.round(v.bb * (2.5 + rng()))));
            if (bigCall) return rng() < 0.4 ? passive(v) : v.canCheck ? { k: 'check' } : { k: 'fold' };
            return toBB <= 12 || rng() < 0.3 ? passive(v) : { k: 'fold' };
        }
        if (t === 2) {
            if (!raised && v.canRaise && rng() < 0.25) return raise(v, Math.max(v.minTo, v.bb * 3));
            if (v.canCheck) return { k: 'check' };
            return toBB <= 4 && !bigCall ? { k: 'call' } : rng() < 0.12 ? { k: 'call' } : { k: 'fold' };
        }
        if (t === 1) {
            if (v.canCheck) return { k: 'check' };
            return toBB <= 1 || (toBB <= 3 && rng() < 0.3) ? { k: 'call' } : { k: 'fold' };
        }
        if (v.canCheck) return rng() < 0.05 && v.canRaise ? raise(v, Math.max(v.minTo, v.bb * 3)) : { k: 'check' };
        return toBB <= 1 && rng() < 0.25 ? { k: 'call' } : { k: 'fold' };
    }
    // after the flop: what we have, a little noise, fewer bluffs into a crowd
    const s = postStrength(v.hole, v.board) + (rng() - 0.5) * 0.16;
    const bluff = rng() < 0.08 / Math.max(1, v.opp);
    if (v.canCheck) {
        if (v.canRaise && (s > 0.6 || bluff)) return raise(v, sized(v, s > 0.85 ? 0.75 + rng() * 0.25 : 0.5 + rng() * 0.3));
        if (v.canRaise && s > 0.45 && rng() < 0.3) return raise(v, sized(v, 0.5));
        return { k: 'check' };
    }
    if (s > 0.84 && v.canRaise && rng() < 0.7) return raise(v, sized(v, 0.8 + rng() * 0.4));
    if (bigCall) return s > 0.7 || (s > 0.55 && odds < 0.35) ? { k: 'call' } : { k: 'fold' };
    if (s > odds + 0.2) return { k: 'call' };
    if (s > odds && rng() < 0.55) return { k: 'call' };
    if (bluff && v.canRaise && v.opp === 1) return raise(v, sized(v, 1));
    return { k: 'fold' };
}

/** what a bot says when it does something */
export function botLine(a: string, rng: Rng): string {
    const pick = (xs: string[]) => xs[(rng() * xs.length) | 0]!;
    switch (a) {
        case 'fold': return pick(['I fold.', 'Fold.', 'Not this time.', 'Too rich for me.']);
        case 'check': return pick(['Check.', 'Check.', 'I\'ll check.']);
        case 'call': return pick(['Call.', 'I call.', 'I\'ll see that.']);
        case 'bet': return pick(['Bet.', 'I bet.', 'Let\'s make it interesting.']);
        case 'raise': return pick(['Raise!', 'Raise!', 'I raise.', 'Make it more!']);
        case 'allin': return pick(['All in!', 'All in!', 'Everything!']);
        default: return '';
    }
}

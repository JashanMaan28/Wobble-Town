// The bots: bluff sometimes, call based on what they hold and what's been claimed. The old game's numbers.

import type { Rng } from '../../engine/math';
import { isOk, type Player, type Table } from './rules';

export type BotMove = { a: 'call' } | { a: 'play'; c: number[] };

/** how suspicious a bot is of the last play (0..1, 1 = it can't be true) */
export function suspicion(T: Table, p: Player): number {
    const D = T.d, L = T.last!;
    const good = p.hand.filter((c) => isOk(c, D.rank));
    const known = good.length + p.played;                                              // rank/wild cards I know aren't in anyone else's claims
    const claimed = D.pile.filter((q) => q.s !== p.s).reduce((a, q) => a + q.cards.length, 0);
    const room = 8 - known;                                                            // 6 of the rank + 2 wilds in the deck
    if (claimed > room) return 1;
    let susp = 0.06 + 0.1 * (L.cards.length - 1) + 0.5 * Math.pow(claimed / Math.max(1, room), 2);
    if (!D.pl[L.s]?.hand.length) susp += 0.18;                                        // they just got rid of their last cards
    if (!good.length) susp += 0.15;                                                    // I'd have to lie myself
    susp += (p.mood - 0.5) * 0.16;
    return susp;
}

export function botMove(T: Table, p: Player, rng: Rng): BotMove {
    const D = T.d, R = D.rank, good = p.hand.filter((c) => isOk(c, R)), bad = p.hand.filter((c) => !isOk(c, R));
    const L = T.last, canCall = !!L && L.s !== p.s;
    if (D.must) return { a: 'call' };
    if (canCall) {
        const susp = suspicion(T, p);
        if (rng() < Math.max(0, Math.min(0.97, susp))) return { a: 'call' };
    }
    let ids: number[];
    if (good.length) {
        const n = p.hand.length <= 3 && !bad.length ? p.hand.length : Math.min(good.length, rng() < 0.55 ? 1 : 2 + (rng() < 0.3 ? 1 : 0));
        ids = good.slice(0, Math.max(1, n));
        if (bad.length && ids.length < 3 && rng() < 0.18 + p.mood * 0.12) ids.push(bad[0]!);   // sneak one in
    } else ids = bad.slice(0, rng() < 0.7 || bad.length < 2 ? 1 : 2);
    return { a: 'play', c: ids };
}

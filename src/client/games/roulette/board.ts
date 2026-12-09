// The betting layout's shape, in board units, shared by the HUD's clickable board and the felt printed on the 3D
// table (so a chip lands on the same spot in both). Pure: no DOM, no three.js.
//
// Seen from the players' side (south), as the standard picture: zero on the left spanning the three rows, then twelve
// streets of three numbers (3, 6 ... 36 along the top row, 1, 4 ... 34 along the bottom), the three 2:1 column boxes
// on the right, the dozens under the numbers and the even-money bets under those. One number is 1 x 1.
//
//   u  0     1                                                     13     14
//   v 0 +-----+----+----+----+-- ... --+----+------+
//       |     |  3 |  6 |  9 |         | 36 | 2:1  |
//     1 |  0  +----+----+----+-- ... --+----+------+
//       |     |  2 |  5 |  8 |         | 35 | 2:1  |
//     2 |     +----+----+----+-- ... --+----+------+
//       |     |  1 |  4 |  7 |         | 34 | 2:1  |
//     3 +-----+----+----+----+-- ... --+----+------+
//             |   1st 12     |   2nd 12  |  3rd 12 |
//  3.75       +----+----+----+-- ... --+-+---------+
//             |1-18| EVEN|RED|BLACK|ODD|19-36|
//   4.5       +-----------------------------------+

import { betDef, cornerKey, lineKey, REDS, rowOf, splitKey, straightKey, streetKey, streetOf } from './rules';

export const BOARD_W = 14, BOARD_H = 4.5;
/** where the numbers end, and the dozens */
export const GRID_V = 3, DOZEN_V = 3.75;
/** how close (in units) to a line a click must be to bet on the line (a split, corner, street) rather than the number */
export const EDGE = 0.28;
/** how far into the dozens box a click still counts as the street edge above it */
const EDGE_DOWN = 0.15;

/** the even-money boxes, left to right */
export const OUTSIDE = ['low', 'even', 'red', 'black', 'odd', 'high'] as const;

export interface Spot { u: number; v: number }

/** the middle of number n's box */
function numSpot(n: number): Spot {
    if (n === 0) return { u: 0.5, v: 1.5 };
    return { u: 1.5 + streetOf(n), v: 2.5 - rowOf(n) };
}

/** where the chips of a bet go (the middle of a box, the middle of a line, a crossing) */
export function spotOf(key: string): Spot | null {
    const b = betDef(key);
    if (!b) return null;
    const ns = b.nums, a = ns[0]!;
    switch (b.kind) {
        case 'straight': return numSpot(a);
        case 'split': {
            const c = ns[1]!;
            if (a === 0) return { u: 1, v: 2.5 - rowOf(c) };
            if (c - a === 3) return { u: 2 + streetOf(a), v: 2.5 - rowOf(a) };
            return { u: 1.5 + streetOf(a), v: 2 - rowOf(a) };
        }
        case 'street':
            if (a === 0) return { u: 1, v: ns[1] === 1 ? 2 : 1 };
            return { u: 1.5 + streetOf(a), v: GRID_V };
        case 'corner':
            if (a === 0) return { u: 1, v: GRID_V };
            return { u: 2 + streetOf(a), v: 2 - rowOf(a) };
        case 'line': return { u: 2 + streetOf(a), v: GRID_V };
        case 'column': return { u: 13.5, v: 3.5 - Number(key.slice(3)) };
        case 'dozen': return { u: 4 * Number(key.slice(3)) - 1, v: (GRID_V + DOZEN_V) / 2 };
        default: return { u: 2 + 2 * OUTSIDE.indexOf(b.kind as typeof OUTSIDE[number]), v: (DOZEN_V + BOARD_H) / 2 };
    }
}

/**
 * The bet at a point on the board (null = none there). Near a line between two numbers it's the split, near a
 * crossing the corner, along the bottom edge of the numbers the street (and at a crossing there the six line); against
 * zero the same with zero (0/1 split, 0-1-2 trio, first four).
 */
export function hitTest(u: number, v: number, edge = EDGE): string | null {
    if (!(u >= 0 && u <= BOARD_W && v >= 0 && v <= BOARD_H)) return null;
    if (v > GRID_V + EDGE_DOWN) {
        if (u < 1 || u >= 13) return null;
        if (v <= DOZEN_V) return 'doz' + Math.min(3, Math.floor((u - 1) / 4) + 1);
        return OUTSIDE[Math.min(5, Math.floor((u - 1) / 2))]!;
    }
    if (u >= 13) return v <= GRID_V ? 'col' + Math.min(3, 3 - Math.floor(Math.min(v, 2.999))) : null;
    if (u < 1 - edge) return v <= GRID_V ? straightKey(0) : null;
    // the nearest line each way, if close enough: vertical lines 1..12 (1 = against zero), horizontal 1..3 (3 = the street edge)
    const lu = Math.round(u), lv = Math.round(v);
    const nu = Math.abs(u - lu) < edge && lu >= 1 && lu <= 12 ? lu : 0;
    const nv = (Math.abs(v - lv) < edge || v > GRID_V) && lv >= 1 && lv <= 3 ? lv : 0;
    const vv = Math.min(v, 2.999), uu = Math.max(1, Math.min(u, 12.999));
    const s = Math.floor(uu - 1), r = 2 - Math.floor(vv);
    if (!nu && !nv) return straightKey(3 * s + r + 1);
    if (nu && !nv) return nu === 1 ? splitKey(0, r + 1) : splitKey(3 * (nu - 2) + r + 1, 3 * (nu - 1) + r + 1);
    if (!nu) return nv === 3 ? streetKey(3 * s + 1) : splitKey(3 * s + (2 - nv) + 1, 3 * s + (2 - nv) + 2);
    if (nv === 3) return nu === 1 ? 'c0-1-2-3' : lineKey(3 * (nu - 2) + 1);
    if (nu === 1) return nv === 2 ? 't0-1-2' : 't0-2-3';
    return cornerKey(3 * (nu - 2) + (2 - nv) + 1);
}

/** a box printed on the layout, for drawing it */
export interface Box {
    key: string;
    u0: number; v0: number; u1: number; v1: number;
    text: string;
    /** what colour the box (or its text) is */
    tone: 'red' | 'black' | 'green' | 'plain';
}

/** every box on the layout */
export const BOXES: readonly Box[] = (() => {
    const out: Box[] = [{ key: 'n0', u0: 0, v0: 0, u1: 1, v1: GRID_V, text: '0', tone: 'green' }];
    for (let n = 1; n <= 36; n++) {
        const s = streetOf(n), r = rowOf(n);
        out.push({ key: 'n' + n, u0: 1 + s, v0: 2 - r, u1: 2 + s, v1: 3 - r, text: String(n), tone: REDS.has(n) ? 'red' : 'black' });
    }
    for (let c = 1; c <= 3; c++) out.push({ key: 'col' + c, u0: 13, v0: 3 - c, u1: 14, v1: 4 - c, text: '2:1', tone: 'plain' });
    ['1st 12', '2nd 12', '3rd 12'].forEach((t, d) => out.push({ key: 'doz' + (d + 1), u0: 1 + 4 * d, v0: GRID_V, u1: 5 + 4 * d, v1: DOZEN_V, text: t, tone: 'plain' }));
    const words: Record<string, string> = { low: '1-18', even: 'EVEN', red: '', black: '', odd: 'ODD', high: '19-36' };
    OUTSIDE.forEach((k, i) => out.push({ key: k, u0: 1 + 2 * i, v0: DOZEN_V, u1: 3 + 2 * i, v1: BOARD_H, text: words[k]!, tone: k === 'red' ? 'red' : k === 'black' ? 'black' : 'plain' }));
    return out;
})();

/**
 * Where each player's pile goes on a spot when several bet on it: spread round a little circle so every pile shows.
 * `k` of `n` players on the spot; r in board units.
 */
export function spread(k: number, n: number, r = 0.2): Spot {
    if (n <= 1) return { u: 0, v: 0 };
    const a = (k / n) * Math.PI * 2 - Math.PI / 2;
    return { u: Math.cos(a) * r, v: Math.sin(a) * r };
}

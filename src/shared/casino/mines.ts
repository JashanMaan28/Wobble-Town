// Wobble Mines' rules, with no DOM: 25 tiles in a 5 by 5 grid, some of them hiding mines (you pick how many, 1 to 24).
// You bet, then turn tiles over one at a time. Every gem raises the multiplier; a mine loses the bet. Cash out
// whenever you like after the first gem.
//
// The multiplier after k gems is the edge divided by the chance of finding k gems in a row, so whatever you do (how
// many mines, when you cash out) the long-run payback is EDGE, 99%, the same as Plinko. Pays are rounded down to the
// cent, which only ever takes a little more. The server rolls the mines and keeps them until the round ends (server/casino.ts).

/** a random number in [0, 1) */
export type Rng = () => number;

export const SIDE = 5;
export const TILES = SIDE * SIDE;
export const MIN_MINES = 1, MAX_MINES = TILES - 1;
/** what the game pays back in the long run, whatever you do */
export const EDGE = 0.99;
/** the most one round may bet (W$1,000) */
export const MINES_MAX = 100_000;
/** the most one round may pay (CR 100,000) */
export const MINES_MAX_WIN = 10_000_000;

/** the chance of finding `k` gems in a row with `mines` mines on the board */
export function survive(mines: number, k: number): number {
    let p = 1;
    for (let i = 0; i < k; i++) p *= (TILES - mines - i) / (TILES - i);
    return p;
}

/** the multiplier after `k` gems (1 before the first; 0 if there aren't that many gems) */
export function mult(mines: number, k: number): number {
    if (k <= 0) return 1;
    if (k > TILES - mines) return 0;
    return EDGE / survive(mines, k);
}

/** the multiplier as shown: two decimals, rounded down (1.0625 -> 1.06) */
export const multShown = (mines: number, k: number): number => Math.floor(mult(mines, k) * 100 + 1e-9) / 100;

/** what cashing out after `k` gems pays (cents, rounded down, never more than MINES_MAX_WIN) */
export const payOf = (bet: number, mines: number, k: number): number =>
    k <= 0 ? 0 : Math.min(MINES_MAX_WIN, Math.floor(bet * mult(mines, k) + 1e-9));

/** where the mines are: a bitmask of `mines` tiles out of TILES */
export function layout(mines: number, rng: Rng): number {
    const t = Array.from({ length: TILES }, (_, i) => i);
    let m = 0;
    for (let i = 0; i < mines; i++) {
        const j = i + Math.floor(rng() * (TILES - i));
        [t[i], t[j]] = [t[j]!, t[i]!];
        m |= 1 << t[i]!;
    }
    return m;
}

/** how many tiles a bitmask holds */
export function count(mask: number): number {
    let n = 0;
    for (let m = mask >>> 0; m; m &= m - 1) n++;
    return n;
}

export const has = (mask: number, i: number): boolean => ((mask >>> i) & 1) === 1;
export const validMines = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= MIN_MINES && n <= MAX_MINES;

/** a round as a browser sees it: never where the mines are until it's over */
export interface MinesRound {
    bet: number;
    mines: number;
    /** the gems found so far (bitmask) */
    picks: number;
}

/** how a round ended: where the mines were, the tile that blew up (-1: cashed out) and what it paid */
export interface MinesEnd {
    layout: number;
    hit: number;
    pay: number;
    picks: number;
}

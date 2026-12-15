// Wobble Plinko's rules, with no DOM: a ball drops through rows of pegs, going left or right at each (half and half),
// and lands in one of the bins along the bottom, each paying a multiple of the bet. The edges pay big and are rare;
// the middle pays little and is common. Three risk levels spread the same payback (about 97%, plinko.test.ts works
// it out exactly) differently.

/** a random number in [0, 1) */
export type Rng = () => number;

export const ROWS = 12;
export type Risk = 'low' | 'mid' | 'high';
export const RISKS: readonly Risk[] = ['low', 'mid', 'high'];
export const RISK_NAMES: Record<Risk, string> = { low: 'Chill', mid: 'Spicy', high: 'Wild' };

/** what each of the 13 bins pays, as a multiple of the bet (the middle one is index 6) */
export const BINS: Record<Risk, readonly number[]> = {
    low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
    mid: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
    high: [170, 24, 8, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8, 24, 170],
};

/** n choose k */
function choose(n: number, k: number): number {
    let r = 1;
    for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return r;
}

/** the chance of landing in each bin */
export const binChance = (k: number): number => choose(ROWS, k) / 2 ** ROWS;

/** the exact long-run payback for a risk level */
export const rtp = (risk: Risk): number => BINS[risk].reduce((a, m, k) => a + m * binChance(k), 0);

export interface Drop {
    /** at each row: 0 = went left, 1 = went right */
    path: number[];
    bin: number;
    mult: number;
    /** the win in cents (rounded down) */
    pay: number;
}

export function drop(bet: number, risk: Risk, rng: Rng): Drop {
    const path = Array.from({ length: ROWS }, () => (rng() < 0.5 ? 0 : 1));
    const bin = path.reduce<number>((a, b) => a + b, 0);
    const mult = BINS[risk][bin]!;
    return { path, bin, mult, pay: Math.floor(bet * mult + 1e-9) };
}

/** a ball that lands in bin `bin` (the server's admin rig): its lefts and rights are shuffled, so it still bounces */
export function rigDrop(bet: number, risk: Risk, bin: number, rng: Rng): Drop {
    const k = Math.max(0, Math.min(ROWS, Math.round(bin)));
    const path: number[] = Array.from({ length: ROWS }, (_, i) => (i < k ? 1 : 0));
    for (let i = path.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [path[i], path[j]] = [path[j]!, path[i]!]; }
    const mult = BINS[risk][k]!;
    return { path, bin: k, mult, pay: Math.floor(bet * mult + 1e-9) };
}
export const isPlinkoBin = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= ROWS;

/** the most one ball can carry (W$1,000) */
export const PLINKO_MAX = 100_000;

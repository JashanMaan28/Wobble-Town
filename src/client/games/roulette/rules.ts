// The rules of European (single-zero) roulette, pure: the wheel, the colours, every bet on the layout and what it
// covers, what it pays, and the table limits. Amounts are whole cents (CR 0.01 = 1). No DOM, no three.js.
//
// A bet is named by a short key, the same on every screen and in the network messages:
//   n17               straight up on 17 (n0 = zero)
//   s16-17            a split (two numbers next to each other on the layout, or 0 with 1, 2 or 3)
//   t1-2-3            a street (a row of three across), or a trio with zero (t0-1-2, t0-2-3)
//   c1-2-4-5          a corner (four numbers round a crossing), or the first four (c0-1-2-3)
//   l1-2-3-4-5-6      a six line (two streets side by side)
//   col1 col2 col3    a column (col1 = 1, 4, 7 ... 34)
//   doz1 doz2 doz3    a dozen (1-12, 13-24, 25-36)
//   red black odd even low high      the even-money bets (low = 1-18, high = 19-36)

/** the numbers round the wheel, clockwise from zero, as on every European wheel */
export const WHEEL: readonly number[] = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const POCKETS = 37;

/** the red numbers (the rest of 1-36 are black, 0 is green) */
export const REDS: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type Colour = 'red' | 'black' | 'green';
export const colourOf = (n: number): Colour => (n === 0 ? 'green' : REDS.has(n) ? 'red' : 'black');
export const isNumber = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 36;
/** where a number sits round the wheel (0..36) */
export const pocketOf = (n: number): number => WHEEL.indexOf(n);

/** the street (0..11, the column of three across the layout) and the row (0 = 1, 4, 7 ..., 2 = 3, 6, 9 ...) of 1-36 */
export const streetOf = (n: number): number => Math.floor((n - 1) / 3);
export const rowOf = (n: number): number => (n - 1) % 3;

export type BetKind = 'straight' | 'split' | 'street' | 'corner' | 'line' | 'column' | 'dozen' | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high';

/** what each kind pays to one (a win also gives the stake back) */
export const PAYS: Readonly<Record<BetKind, number>> = {
    straight: 35, split: 17, street: 11, corner: 8, line: 5, column: 2, dozen: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1,
};

/** inside bets go on the numbers; outside bets lose on zero */
export const isInside = (k: BetKind): boolean => k === 'straight' || k === 'split' || k === 'street' || k === 'corner' || k === 'line';

export interface BetDef {
    key: string;
    kind: BetKind;
    /** the numbers it wins on, smallest first */
    nums: readonly number[];
    /** what it pays to one */
    pays: number;
}

const INSIDE_LETTER: Partial<Record<BetKind, string>> = { straight: 'n', split: 's', street: 't', corner: 'c', line: 'l' };
const keyOfNums = (kind: BetKind, nums: number[]): string => INSIDE_LETTER[kind]! + [...nums].sort((a, b) => a - b).join('-');

export const straightKey = (n: number): string => 'n' + n;
export const splitKey = (a: number, b: number): string => keyOfNums('split', [a, b]);
/** the street starting at `first` (1, 4 ... 34) */
export const streetKey = (first: number): string => keyOfNums('street', [first, first + 1, first + 2]);
/** the corner whose smallest number is a (a, a+1, a+3, a+4) */
export const cornerKey = (a: number): string => keyOfNums('corner', [a, a + 1, a + 3, a + 4]);
/** the six line starting at `first` (1, 4 ... 31) */
export const lineKey = (first: number): string => keyOfNums('line', [first, first + 1, first + 2, first + 3, first + 4, first + 5]);

/** every bet the layout takes, by key */
export const BETS: ReadonlyMap<string, BetDef> = (() => {
    const m = new Map<string, BetDef>();
    const add = (kind: BetKind, nums: number[], key = keyOfNums(kind, nums)) => m.set(key, { key, kind, nums: [...nums].sort((a, b) => a - b), pays: PAYS[kind] });
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    for (let n = 0; n <= 36; n++) add('straight', [n]);
    // splits: up and down the street, across to the next street, and zero with 1, 2, 3
    for (let n = 1; n <= 36; n++) {
        if (rowOf(n) < 2) add('split', [n, n + 1]);
        if (n <= 33) add('split', [n, n + 3]);
    }
    for (const n of [1, 2, 3]) add('split', [0, n]);
    for (let f = 1; f <= 34; f += 3) add('street', [f, f + 1, f + 2]);
    add('street', [0, 1, 2]); add('street', [0, 2, 3]);
    for (let a = 1; a <= 32; a++) if (rowOf(a) < 2) add('corner', [a, a + 1, a + 3, a + 4]);
    add('corner', [0, 1, 2, 3]);
    for (let f = 1; f <= 31; f += 3) add('line', range(f, f + 5));
    for (let c = 1; c <= 3; c++) add('column', range(1, 36).filter((n) => rowOf(n) === c - 1), 'col' + c);
    for (let d = 1; d <= 3; d++) add('dozen', range(d * 12 - 11, d * 12), 'doz' + d);
    add('red', range(1, 36).filter((n) => REDS.has(n)), 'red');
    add('black', range(1, 36).filter((n) => !REDS.has(n)), 'black');
    add('odd', range(1, 36).filter((n) => n % 2 === 1), 'odd');
    add('even', range(1, 36).filter((n) => n % 2 === 0), 'even');
    add('low', range(1, 18), 'low');
    add('high', range(19, 36), 'high');
    return m;
})();

export const betDef = (key: string): BetDef | null => BETS.get(key) ?? null;
export const isBetKey = (key: unknown): key is string => typeof key === 'string' && BETS.has(key);

/** the bet that covers exactly these numbers (inside bets only), or null when the layout has no such bet */
export function insideBet(nums: readonly number[]): BetDef | null {
    const kind: BetKind | undefined = (['straight', 'split', 'street', 'corner', null, 'line'] as const)[nums.length - 1] ?? undefined;
    if (!kind || !nums.every(isNumber) || new Set(nums).size !== nums.length) return null;
    return BETS.get(keyOfNums(kind, [...nums])) ?? null;
}

/** does this bet win on n? */
export const wins = (key: string, n: number): boolean => !!BETS.get(key)?.nums.includes(n);

/** what a bet gives back when n comes up: the stake and the win, or 0 when it loses */
export function returnOf(key: string, stake: number, n: number): number {
    const b = BETS.get(key);
    if (!b || stake <= 0 || !b.nums.includes(n)) return 0;
    return stake * (b.pays + 1);
}

/** one player's bets on the layout: key -> cents */
export type Bets = Record<string, number>;

export const totalOf = (bets: Bets): number => Object.values(bets).reduce((a, c) => a + c, 0);

/** what all of one player's bets give back when n comes up (stakes of the winners included) */
export const settle = (bets: Bets, n: number): number => Object.entries(bets).reduce((a, [k, c]) => a + returnOf(k, c, n), 0);

/** the smallest bet anywhere (CR 0.01) */
export const MIN_BET = 1;
/** the table maximums the host can pick (cents, per player per spin): CR 100, CR 1,000, CR 10,000, CR 100,000 */
export const TABLE_MAXES = [10_000, 100_000, 1_000_000, 10_000_000] as const;
export const DEFAULT_MAX = 1_000_000;
export const isTableMax = (v: unknown): v is number => (TABLE_MAXES as readonly unknown[]).includes(v);

export type BetError = 'bad-bet' | 'bad-amount' | 'too-small' | 'no-money' | 'over-max';

/**
 * Can `add` (key -> cents) go on the layout on top of `cur`? `stack` is what the player still has (chips already on the
 * layout are off it), `max` the table's limit for one player's total per spin. null = yes.
 */
export function checkAdd(cur: Bets, add: Bets, stack: number, max: number): BetError | null {
    let sum = 0;
    for (const [k, c] of Object.entries(add)) {
        if (!isBetKey(k)) return 'bad-bet';
        if (!Number.isSafeInteger(c) || c <= 0) return 'bad-amount';
        if (c < MIN_BET) return 'too-small';
        sum += c;
    }
    if (sum > stack) return 'no-money';
    if (totalOf(cur) + sum > max) return 'over-max';
    return null;
}

/** last round's bets again, times `x` (Rebet = 1, Double = 2) */
export function scaled(bets: Bets, x: number): Bets {
    const out: Bets = {};
    for (const [k, c] of Object.entries(bets)) if (isBetKey(k) && c > 0) out[k] = Math.round(c * x);
    return out;
}

/** add bets together (a copy) */
export function merged(a: Bets, b: Bets): Bets {
    const out: Bets = { ...a };
    for (const [k, c] of Object.entries(b)) out[k] = (out[k] ?? 0) + c;
    return out;
}

/** "17, red!" */
export const callOf = (n: number): string => n === 0 ? 'Zero, green!' : `${n}, ${colourOf(n)}!`;

/** the words for a bet, for the HUD ("Split 16/17", "Red") */
export function betName(key: string): string {
    const b = BETS.get(key);
    if (!b) return key;
    const ns = b.nums.join('/');
    switch (b.kind) {
        case 'straight': return `Straight ${ns}`;
        case 'split': return `Split ${ns}`;
        case 'street': return b.nums[0] === 0 ? `Trio ${ns}` : `Street ${b.nums[0]}-${b.nums[2]}`;
        case 'corner': return b.nums[0] === 0 ? 'First four 0-3' : `Corner ${ns}`;
        case 'line': return `Six line ${b.nums[0]}-${b.nums[5]}`;
        case 'column': return `Column ${key.slice(3)}`;
        case 'dozen': return `${['1st', '2nd', '3rd'][Number(key.slice(3)) - 1]} dozen`;
        case 'low': return '1 to 18';
        case 'high': return '19 to 36';
        default: return b.kind[0]!.toUpperCase() + b.kind.slice(1);
    }
}

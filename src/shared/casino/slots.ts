// Wobble Slots' rules, with no DOM: three reels, three rows showing, one pay line across the middle. Each reel is a
// strip of symbols; a spin stops each reel at a random place. Wins are a multiple of the bet, paid in whole cents
// (rounded down). The strips and the pay table are tuned so the machine pays back about 95% over time
// (slots.test.ts works it out exactly over every stop).

/** a random number in [0, 1) */
export type Rng = () => number;

export const SYMBOLS = ['cherry', 'lemon', 'grape', 'bell', 'bar', 'diamond', 'seven', 'wobble'] as const;
export type Sym = (typeof SYMBOLS)[number];
export const SYM_NAMES: Record<Sym, string> = { cherry: 'Cherry', lemon: 'Lemon', grape: 'Grapes', bell: 'Bell', bar: 'BAR', diamond: 'Diamond', seven: 'Lucky 7', wobble: 'Wobble Jelly' };

/** how many of each symbol on every reel (the strip is these, spread out) */
const COUNT: Record<Sym, number> = { cherry: 7, lemon: 7, grape: 6, bell: 5, bar: 4, diamond: 3, seven: 2, wobble: 1 };

/** the reel strip: the symbols spread round evenly (the same strip on all three reels, each starting elsewhere) */
export const STRIP: readonly Sym[] = (() => {
    const out: Sym[] = [];
    const left = { ...COUNT };
    const total = Object.values(COUNT).reduce((a, b) => a + b, 0);
    // deal the rarest first into evenly spaced gaps
    const slots: (Sym | null)[] = new Array(total).fill(null);
    for (const s of [...SYMBOLS].sort((a, b) => COUNT[a] - COUNT[b])) {
        const n = left[s];
        for (let k = 0; k < n; k++) {
            let at = Math.floor((k + 0.5) * total / n + SYMBOLS.indexOf(s) * 3) % total;
            while (slots[at] !== null) at = (at + 1) % total;
            slots[at] = s;
        }
    }
    for (const s of slots) out.push(s!);
    return out;
})();

export const REELS = 3;
export const STRIP_LEN = STRIP.length;

/** three of a kind on the line: how many times the bet */
export const PAY3: Record<Sym, number> = { wobble: 2000, seven: 300, diamond: 100, bar: 50, bell: 36, grape: 24, lemon: 16, cherry: 10 };
/** cherries anywhere on the line, counted from the left: two pay this, one pays this */
export const CHERRY2 = 3, CHERRY1 = 1;
/** two Wobble Jellies on the line (not three) */
export const WOBBLE2 = 10;

/** the symbol showing on a reel stopped at `stop`, row -1 (top), 0 (the line) or 1 (bottom) */
export const symAt = (stop: number, row: number): Sym => STRIP[((stop + row) % STRIP_LEN + STRIP_LEN) % STRIP_LEN]!;

export interface SlotWin { mult: number; kind: 'none' | 'three' | 'cherry' | 'wobble2'; sym: Sym | null }

/** what the line pays, as a multiple of the bet */
export function lineWin(line: readonly Sym[]): SlotWin {
    const [a, b, c] = line;
    if (a === b && b === c) return { mult: PAY3[a!], kind: 'three', sym: a! };
    const wob = line.filter((s) => s === 'wobble').length;
    if (wob === 2) return { mult: WOBBLE2, kind: 'wobble2', sym: 'wobble' };
    if (a === 'cherry') return { mult: b === 'cherry' ? CHERRY2 : CHERRY1, kind: 'cherry', sym: 'cherry' };
    return { mult: 0, kind: 'none', sym: null };
}

/** the win in cents for a bet in cents (rounded down to the cent) */
export const payOf = (bet: number, mult: number): number => Math.floor(bet * mult + 1e-9);

export interface Spin { stops: number[]; line: Sym[]; win: SlotWin; pay: number }

export function spin(bet: number, rng: Rng): Spin {
    const stops = Array.from({ length: REELS }, () => Math.floor(rng() * STRIP_LEN));
    const line = stops.map((s) => symAt(s, 0));
    const win = lineWin(line);
    return { stops, line, win, pay: payOf(bet, win.mult) };
}

/** what an admin can rig the next spins to: three of a symbol on the line, or a spin that pays nothing */
export const SLOT_RIGS = [...SYMBOLS, 'lose'] as const;
export type SlotRig = (typeof SLOT_RIGS)[number];
export const isSlotRig = (v: unknown): v is SlotRig => typeof v === 'string' && (SLOT_RIGS as readonly string[]).includes(v);

/** a spin that comes out as `want` (the server's admin rig): the reels still stop at real places on the strip */
export function rigSpin(bet: number, want: SlotRig, rng: Rng): Spin {
    let stops: number[];
    if (want === 'lose') {
        stops = [];
        for (let k = 0; k < 200; k++) {
            const s = Array.from({ length: REELS }, () => Math.floor(rng() * STRIP_LEN));
            if (!lineWin(s.map((x) => symAt(x, 0))).mult) { stops = s; break; }
        }
        if (!stops.length) stops = LOSE_STOPS;
    } else {
        const at = STRIP.flatMap((s, i) => (s === want ? [i] : []));
        stops = Array.from({ length: REELS }, () => at[Math.floor(rng() * at.length)]!);
    }
    const line = stops.map((s) => symAt(s, 0));
    const win = lineWin(line);
    return { stops, line, win, pay: payOf(bet, win.mult) };
}

/** a losing spin, for when random tries all win (they practically never do) */
const LOSE_STOPS: number[] = (() => {
    for (let a = 0; a < STRIP_LEN; a++) for (let b = 0; b < STRIP_LEN; b++) for (let c = 0; c < STRIP_LEN; c++) {
        if (!lineWin([STRIP[a]!, STRIP[b]!, STRIP[c]!]).mult) return [a, b, c];
    }
    return [0, 0, 0];
})();

/** the exact long-run payback (1 = all of it back), over every combination of stops */
export function rtp(): number {
    let sum = 0;
    for (let a = 0; a < STRIP_LEN; a++) for (let b = 0; b < STRIP_LEN; b++) for (let c = 0; c < STRIP_LEN; c++) sum += lineWin([STRIP[a]!, STRIP[b]!, STRIP[c]!]).mult;
    return sum / STRIP_LEN ** 3;
}

/** the most a machine takes on one spin (W$1,000) */
export const SLOT_MAX = 100_000;

/** each machine's name and colour (machine i has theme i % 7), on its topper and its screen */
export const SLOT_THEMES = [
    { name: 'LUCKY 7s', col: '#ff3b5c' }, { name: 'JELLY JACKPOT', col: '#3dffa0' }, { name: 'DIAMOND RUSH', col: '#5fd0ff' },
    { name: 'CHERRY BOMB', col: '#ff5fa2' }, { name: 'GOLDEN BELLS', col: '#ffd24a' }, { name: 'GRAPE ESCAPE', col: '#b07cff' }, { name: 'BAR NONE', col: '#ff9a3c' },
] as const;

// Seeded random numbers: the same seed gives the same match, so the sim, the tests and the balance bot agree.

/** a small, fast generator (mulberry32). Its whole state is one number, so it can be saved and sent. */
export class Rng {
    constructor(public s: number) { this.s = s >>> 0; }
    /** a number in [0, 1) */
    next(): number {
        let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    /** a whole number in [0, n) */
    int(n: number): number { return Math.floor(this.next() * n); }
    /** one of `items`, chosen by weight */
    pick<T>(items: readonly T[], weight: (t: T) => number): T {
        let sum = 0;
        for (const it of items) sum += Math.max(0, weight(it));
        let r = this.next() * sum;
        for (const it of items) { r -= Math.max(0, weight(it)); if (r < 0) return it; }
        return items[items.length - 1]!;
    }
}

/** a seed made from text and numbers, so "act w1a3, wave 7" always gives the same seed */
export function hashSeed(...parts: (string | number)[]): number {
    let h = 2166136261;
    for (const p of parts) {
        const s = String(p);
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        h ^= 0x9e; h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

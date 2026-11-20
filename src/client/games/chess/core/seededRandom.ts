const MASK64 = (1n << 64n) - 1n;

/**
 * SplitMix64. Core's only source of randomness: the same seed gives the same sequence as the C# game, bit for bit,
 * so a seed alone reproduces a generated stadium or a CPU army. The state is a 64-bit unsigned integer held in a
 * bigint.
 */
export class SeededRandom {
    private state: bigint;

    /** A number seed is read like a C# `(ulong)` cast of a long: negative values wrap around to 2^64 - n. */
    constructor(seed: number | bigint) {
        if (typeof seed === 'number' && !Number.isSafeInteger(seed)) throw new RangeError(`Seed must be an integer, got ${seed}.`);
        this.state = BigInt.asUintN(64, BigInt(seed));
    }

    nextULong(): bigint {
        this.state = (this.state + 0x9e3779b97f4a7c15n) & MASK64;
        let z = this.state;
        z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
        z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
        return z ^ (z >> 31n);
    }

    /** Uniform-enough int in [min, maxExclusive); modulo bias is negligible at these ranges. */
    next(min: number, maxExclusive: number): number {
        if (maxExclusive <= min) return min;
        return min + Number(this.nextULong() % BigInt(maxExclusive - min));
    }

    pick<T>(items: readonly T[]): T {
        const i = this.next(0, items.length);
        if (i >= items.length) throw new RangeError('Cannot pick from an empty list.');
        return items[i]!;
    }
}

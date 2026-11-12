// Small number helpers shared by the engine, the town and the minigames.

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
/** smoothstep from a to b */
export const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** the shortest way round from angle a to angle b */
export const angDiff = (a: number, b: number): number => { const d = b - a; return Math.atan2(Math.sin(d), Math.cos(d)); };
export const angLerp = (a: number, b: number, k: number): number => a + angDiff(a, b) * k;
/**
 * The old game eased things with a fixed fraction per frame at 60 fps (`x = lerp(x, target, k)`).
 * This gives the same feel at any frame rate.
 */
export const ease = (k: number, dt: number): number => 1 - Math.pow(1 - k, dt * 60);

export type Rng = () => number;

/** a small seeded random generator (mulberry32), so the town comes out the same for everyone */
export function seededRng(seed: number): Rng {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const pick = <T>(arr: readonly T[], rng: Rng = Math.random): T => arr[(rng() * arr.length) | 0]!;

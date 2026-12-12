// The sound engine's bookkeeping, kept free of WebAudio so it can be tested in Node: how many voices may play at
// once, which sounds are duplicates, the soft wave shapes, the boardwalk echo and the festival scale.

/** how crowded the mix may get */
export interface MixConfig {
    /** past this many voices, quiet sounds are skipped (and nothing plays past 1.5 times it) */
    maxVoices: number;
    /** past this many voices, new sounds start a little quieter so a pile-up doesn't get louder and louder */
    softVoices: number;
    /** a phone or a small laptop: fewer voices, no echo, fewer partials */
    lowEnd: boolean;
}

interface NavLike { hardwareConcurrency?: number; deviceMemory?: number; userAgent?: string }

/** pick the mix size from the device (a guess: few cores or little memory = low end) */
export function deviceMix(nav: NavLike | undefined = typeof navigator !== 'undefined' ? navigator as NavLike : undefined): MixConfig {
    const cores = nav?.hardwareConcurrency ?? 8, mem = nav?.deviceMemory ?? 8;
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(nav?.userAgent ?? '');
    const lowEnd = cores <= 4 || mem <= 4 || (mobile && cores <= 6);
    return lowEnd ? { maxVoices: 24, softVoices: 8, lowEnd } : { maxVoices: 48, softVoices: 14, lowEnd };
}

/** what the gate says about a new sound: how loud to play it, and whether it repeats one that just played */
export interface Admit { gain: number; repeat: boolean }

/**
 * Keeps the mix from piling up. Each sound has a key (its recipe); the same key twice within `window` seconds is a
 * duplicate and skipped (two identical tones at once are just louder, never richer). Too many voices at once and the
 * quiet ones are skipped, then everything; a crowded mix starts new sounds a bit quieter.
 */
export class VoiceGate {
    private ends: number[] = [];
    private last = new Map<string, number>();
    constructor(public cfg: MixConfig) {}

    /** voices still sounding at `now` */
    active(now: number): number {
        if (this.ends.length) this.ends = this.ends.filter((e) => e > now);
        return this.ends.length;
    }

    /** may a sound with this key start at `start`? null = skip it */
    admit(now: number, key: string, start: number, vol: number, window = 0.03): Admit | null {
        const act = this.active(now), { maxVoices: max, softVoices: soft } = this.cfg;
        const prev = this.last.get(key);
        if (prev !== undefined && Math.abs(start - prev) < window) return null;
        if (act >= max * 1.5 || (act >= max && vol < 0.05)) return null;
        this.last.set(key, start);
        if (this.last.size > 256) for (const [k, t] of this.last) if (t < now - 2) this.last.delete(k);
        const repeat = prev !== undefined && Math.abs(start - prev) < 0.35;
        const gain = act > soft ? Math.max(0.55, 1 - (act - soft) / Math.max(1, max - soft) * 0.45) : 1;
        return { gain, repeat };
    }

    /** count `n` voices that stop sounding at `end` */
    add(end: number, n = 1): void { for (let i = 0; i < n; i++) this.ends.push(end); }

    reset(): void { this.ends = []; this.last.clear(); }
}

/**
 * Where a placed sound comes from, as a suffix for its VoiceGate key: the same recipe from another direction (pan, in
 * eighths) or from much nearer or farther (its level, in steps of about 3 dB) is a different sound, and both play.
 * Unplaced sounds (pan undefined) get no suffix, so their keys and duplicate-dropping stay as they were.
 */
export function placeKey(pan: number | undefined, vol: number): string {
    if (pan === undefined || !Number.isFinite(pan)) return '';
    return `@${Math.round(Math.max(-1, Math.min(1, pan)) * 8)}:${Math.round(Math.log2(vol) * 2)}`;
}

/** a pitch ratio from cents (100 cents = a semitone) */
export const cents = (c: number): number => Math.pow(2, c / 1200);

/** a random spread in cents, as a pitch ratio */
export const jitter = (spread: number, rand: () => number = Math.random): number => cents((rand() * 2 - 1) * spread);

/**
 * Ears are most sensitive around 2 to 5 kHz, so a high beep sounds louder than its level says. This trims tones
 * above 1.8 kHz a little (never below 0.7 of their level).
 */
export function loudnessComp(f: number): number {
    if (!(f > 1800)) return 1;
    return Math.max(0.7, Math.sqrt(1800 / f));
}

/**
 * The festival's soft waves, as Fourier series [real, imag] for createPeriodicWave. A true square or saw has
 * harmonics falling as 1/n, which is what makes it buzz; these fall faster and stop early, so a 'square' sounds like
 * a reed (an accordion on the pier) and a 'sawtooth' like a mellow brass horn.
 */
export function softWave(kind: 'square' | 'sawtooth'): [Float32Array, Float32Array] {
    const n = kind === 'square' ? 16 : 14, real = new Float32Array(n), imag = new Float32Array(n);
    for (let h = 1; h < n; h++) {
        if (kind === 'square' && h % 2 === 0) continue;
        const roll = kind === 'square' ? Math.pow(h, -1.6) : Math.pow(h, -1.45);
        // a gentle top-end taper so the last partials fade instead of stopping dead
        imag[h] = roll * (1 - Math.pow((h - 1) / n, 3));
    }
    return [real, imag];
}

/**
 * The echo off the boardwalk: a short stereo tail of decaying noise that gets darker as it fades (high frequencies
 * die first, like open air). Returns the two channels.
 */
export function boardwalkImpulse(rate: number, seconds = 0.9, rand: () => number = Math.random): [Float32Array, Float32Array] {
    const n = Math.max(1, Math.floor(rate * seconds)), ch: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
    for (const d of ch) {
        let lp = 0;
        for (let i = 0; i < n; i++) {
            const x = i / n, env = Math.pow(1 - x, 2.2) * Math.exp(-x * 3);
            // the smoothing grows with time: a bright first bounce, a soft tail
            const k = 0.85 - x * 0.7;
            lp += (rand() * 2 - 1 - lp) * k;
            d[i] = lp * env * (i < rate * 0.006 ? i / (rate * 0.006) : 1);
        }
    }
    return ch;
}

/** G major pentatonic, from G3 up: the festival's notes (rewards and chimes stay in it, so they always agree) */
export const FESTIVAL: readonly number[] = (() => {
    const steps = [0, 2, 4, 7, 9], out: number[] = [];
    for (let oct = 0; oct < 4; oct++) for (const s of steps) out.push(196 * Math.pow(2, oct + s / 12));
    return out;
})();

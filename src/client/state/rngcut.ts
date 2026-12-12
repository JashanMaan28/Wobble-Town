// The timing of a rare roll's moment (ui/rng/RngCut.tsx draws it; town/rng/rngtown.ts swings the camera round you
// for the biggest ones; state/rng.ts holds the reel until it's over).
//
// Every one goes the same way, longer and darker the rarer it is: the screen dims, a luck orb charges up and climbs
// through the tiers' colours (Common grey, Uncommon green, Rare blue …) one step at a time, slowing as it goes, and
// stops on the roll's tier. It bursts, and the aura's name lands. Celestial and Divine orbs sputter as if they're
// failing before they surge. An Impossible orb climbs past Divine, then implodes: the screen goes black and quiet, the
// screen cracks, and it breaks open. Common and Uncommon rolls get no moment, only a line on the roll bar.

import { TIER_ORDER, tierRank, type Tier } from '../../shared/rng/auras';

export interface CutPlan {
    tier: Tier;
    /** how long it lasts, ms */
    ms: number;
    /** when the orb bursts and the name lands, ms from the start */
    burst: number;
    /** how dark the screen gets, 0..1 */
    dark: number;
    /** each colour the orb takes on its way up, and when */
    steps: readonly { t: number; tier: Tier }[];
    /** the orb sputters (as if it's failing) in this window, then surges */
    fizzle: readonly [number, number] | null;
    /** Impossible: black and quiet in this window, then the screen cracks until the burst */
    blackout: readonly [number, number] | null;
    /** the camera swings round you, already wearing it, after the burst */
    orbit: boolean;
}

/** length, the time the orb takes to climb, and the darkness, by tier */
const SHAPE: Partial<Record<Tier, { ms: number; climb: number; dark: number }>> = {
    rare: { ms: 4000, climb: 650, dark: 0.32 },
    epic: { ms: 5200, climb: 1250, dark: 0.48 },
    legendary: { ms: 6600, climb: 2000, dark: 0.62 },
    mythic: { ms: 8400, climb: 2700, dark: 0.72 },
    celestial: { ms: 9800, climb: 3300, dark: 0.8 },
    divine: { ms: 11_200, climb: 3900, dark: 0.82 },
    impossible: { ms: 15_500, climb: 3600, dark: 0.9 },
};

/** the dim fades in this long before the orb appears */
const LEAD = 250;
/** the orb holds its final colour this long before it bursts */
const HOLD = 380;

/** the moment for a tier; null for Common and Uncommon (no moment) */
export function cutPlan(tier: Tier): CutPlan | null {
    const sh = SHAPE[tier];
    if (!sh) return null;
    const rank = tierRank(tier);
    const imp = tier === 'impossible';
    // Impossible climbs only to Divine, then goes dark: its own colour comes with the burst
    const top = imp ? rank - 1 : rank;
    const steps: { t: number; tier: Tier }[] = [];
    for (let i = 0; i <= top; i++) steps.push({ t: LEAD + sh.climb * Math.pow(i / top, 1.5), tier: TIER_ORDER[i]! });
    let end = LEAD + sh.climb;
    let fizzle: [number, number] | null = null;
    if (tier === 'celestial' || tier === 'divine') {
        // it seems to give up on the second-to-last step, then catches
        const at = steps[top - 1]!.t + 220;
        fizzle = [at, at + 700];
        for (let i = top; i < steps.length; i++) steps[i]!.t += 760;
        end += 760;
    }
    let blackout: [number, number] | null = null;
    if (imp) {
        // implode, 2.4 s of black, then 1.3 s of the screen cracking
        blackout = [end + 500, end + 2900];
        end = blackout[1] + 1300;
        steps.push({ t: end, tier });
    }
    const burst = end + HOLD;
    return { tier, ms: sh.ms + (fizzle ? 760 : 0), burst, dark: sh.dark, steps, fizzle, blackout, orbit: rank >= tierRank('mythic') };
}

/** the step the orb is on at time t (ms from the start): its index in plan.steps, or -1 before the first */
export function stepAt(plan: CutPlan, t: number): number {
    let k = -1;
    for (let i = 0; i < plan.steps.length; i++) if (t >= plan.steps[i]!.t) k = i;
    return k;
}

// The timing of a rare roll's moment (ui/rng/RngCut.tsx draws it; town/rng/rngtown.ts moves the camera round you
// after the burst; state/rng.ts holds the reel until it's over).
//
// Every one goes the same way, and each tier up adds more on top: the screen dims, a luck orb charges up and climbs
// through the tiers' colours (Common grey, Uncommon green, Rare blue …) one step at a time, slowing as it goes, and
// stops on the roll's tier. It draws in on itself (longer and quieter the rarer it is), bursts, and the aura's name
// lands while the camera moves in on you wearing it. Celestial and Divine orbs sputter as if they're failing before
// they surge, then turn into a scene of their own aura's (a flower blooming, an hourglass stopping time...). An
// Impossible orb climbs past Divine, then implodes: the screen goes black and quiet, its scene rises out of the dark,
// the screen cracks, and it breaks open. Common and Uncommon rolls get no moment, only a line on the roll bar.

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
    /** how the camera moves in on you after the burst: a push in (Rare), a sweep (Epic), a low hero angle
     *  (Legendary), or all the way round (Mythic and up) */
    cam: CutCam;
    /** Celestial and up: the orb becomes a scene of the aura's own in this window (it runs on to the burst, or for
     *  Impossible to the crack) */
    scene: readonly [number, number] | null;
    /** Impossible: the screen cracks from here to the burst */
    crack: number | null;
    /** the orb draws in on itself, and the sound drops away, from here to the burst */
    inhale: number;
}

export type CutCam = 'push' | 'sweep' | 'hero' | 'orbit';

/**
 * by tier: how long the orb takes to climb, the darkness, how long it draws in before the burst, how long its own
 * scene runs (Celestial and up), and how long the name stays up after the burst
 */
const SHAPE: Partial<Record<Tier, { climb: number; dark: number; hold: number; scene: number; read: number }>> = {
    rare: { climb: 650, dark: 0.32, hold: 420, scene: 0, read: 4200 },
    epic: { climb: 1250, dark: 0.48, hold: 560, scene: 0, read: 4800 },
    legendary: { climb: 2000, dark: 0.62, hold: 760, scene: 0, read: 5600 },
    mythic: { climb: 2700, dark: 0.72, hold: 1000, scene: 0, read: 6400 },
    celestial: { climb: 3300, dark: 0.8, hold: 450, scene: 3400, read: 7000 },
    divine: { climb: 3900, dark: 0.82, hold: 450, scene: 3800, read: 7600 },
    impossible: { climb: 3600, dark: 0.9, hold: 380, scene: 4400, read: 9000 },
};

const CAM: Partial<Record<Tier, CutCam>> = { rare: 'push', epic: 'sweep', legendary: 'hero' };

/** the dim fades in this long before the orb appears */
const LEAD = 250;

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
    let blackout: [number, number] | null = null, scene: [number, number] | null = null, crack: number | null = null;
    if (imp) {
        // implode, 2.4 s of black, its scene rising out of the dark, then 1.3 s of the screen cracking
        blackout = [end + 500, end + 2900];
        scene = [blackout[1], blackout[1] + sh.scene];
        crack = scene[1];
        end = crack + 1300;
        steps.push({ t: end, tier });
    } else if (sh.scene) {
        // the orb, at its colour, becomes the aura's scene, which runs on to the burst
        scene = [end + 300, end + 300 + sh.scene + sh.hold];
        end = scene[0] + sh.scene;
    }
    // (it shows its final colour for a beat before it draws in)
    if (!scene) end += 160;
    const burst = end + sh.hold;
    return {
        tier, ms: burst + sh.read, burst, dark: sh.dark, steps, fizzle, blackout, orbit: rank >= tierRank('mythic'),
        cam: CAM[tier] ?? 'orbit', scene, crack, inhale: burst - sh.hold,
    };
}

/** the step the orb is on at time t (ms from the start): its index in plan.steps, or -1 before the first */
export function stepAt(plan: CutPlan, t: number): number {
    let k = -1;
    for (let i = 0; i < plan.steps.length; i++) if (t >= plan.steps[i]!.t) k = i;
    return k;
}

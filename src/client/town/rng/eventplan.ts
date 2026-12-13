// The lobby events: when someone rolls a Legendary aura or rarer, something happens to the whole town that fits the
// aura (a black hole opens over the plaza for Zero Point, meteors rain for a Solar Flare...), so everyone nearby
// knows something huge just happened. events.ts draws them; ui/rng/sfx.ts sounds them. Both read the timings
// here, so the sound lands on the picture.
//
// An event starts the moment the roller's orb bursts (their own screen: the cutscene's burst; everyone else: when
// the town hears of the roll). `cues` are the moments the picture changes: events.ts calls the sound for each one as
// its time comes (`EventSfx.cue`). Repeating things inside an event (each meteor landing, each lightning strike) are
// `hits`, called as they happen.

import { AURA, tierRank, type Tier } from '../../../shared/rng/auras';

/** how long each tier's event lasts (ms) */
export const EVENT_MS: Partial<Record<Tier, number>> = {
    legendary: 14_000, mythic: 18_000, celestial: 22_000, divine: 26_000, impossible: 32_000,
};

/** the repeating sounds inside an event: one call each time one happens, where it happens */
export type HitKind = 'meteor' | 'thunder' | 'splash' | 'shock' | 'chime' | 'glitch' | 'ice' | 'strike' | 'bloom' | 'coin';

/** where a sound is, from the listener: metres away, and -1 (left) .. 1 (right) */
export interface Where { dist: number; pan: number }
/** the sound of one running event (ui/rng/sfx.ts makes them) */
export interface EventSfx {
    cue(name: string, w: Where): void;
    hit(kind: HitKind, w: Where, size?: number): void;
    move(w: Where): void;
    stop(): void;
}

export interface EventPlan {
    /** what happens, in a few words (also for tests and the dev preview) */
    what: string;
    ms: number;
    /** the named moments (ms from the start); 'start' at 0 and 'end' at ms are always there */
    cues: readonly (readonly [at: number, cue: string])[];
    /** the hits it throws */
    hits: readonly HitKind[];
}

type Row = [what: string, cues: [number, string][], hits: HitKind[]];

/** cue times are fractions of the event's length (so a tier's length can change without the cues drifting) */
const ROWS: Record<string, Row> = {
    // ---- legendary ----
    leviathan: ['A sea serpent of light bursts out of the ground, arcs over the plaza and dives back in', [[0.08, 'rumble'], [0.2, 'breach'], [0.62, 'dive'], [0.68, 'splash']], ['splash']],
    solarflare: ['The sky burns orange and meteors rain on the town', [[0.04, 'flare'], [0.1, 'meteors'], [0.82, 'last']], ['meteor']],
    monarch: ['A giant crown comes down out of the sky onto the roller, and gold rains on the town', [[0.05, 'descend'], [0.32, 'crowned'], [0.36, 'coins']], ['coin']],
    nebula: ['The sky goes dark and a nebula swirls overhead, shooting stars streaking out of it', [[0.05, 'dusk'], [0.2, 'swirl'], [0.75, 'fade']], ['chime']],
    frostcrown: ['A blizzard blows in and spires of ice erupt in rings round the roller', [[0.05, 'chill'], [0.2, 'spikes'], [0.45, 'spikes'], [0.7, 'spikes']], ['ice']],
    riftwalker: ['The ground cracks open in glitching lines and Rift cubes rise out of it', [[0.05, 'crack'], [0.2, 'cubes'], [0.8, 'seal']], ['glitch']],
    // ---- mythic ----
    starforge: ['A giant anvil in the sky; a hammer strikes it four times, flinging new stars across the town', [[0.08, 'forge'], [0.25, 'blow'], [0.4, 'blow'], [0.55, 'blow'], [0.7, 'blow'], [0.72, 'stars']], ['meteor', 'strike']],
    eventide: ['Day turns to dusk at once and a huge moon rises behind the roller', [[0.05, 'dusk'], [0.15, 'moonrise'], [0.5, 'stars']], ['chime']],
    clockwork: ['A great clock face fills the sky, gears turning; it races round and strikes twelve', [[0.06, 'clock'], [0.2, 'tick'], [0.72, 'race'], [0.84, 'strike']], ['chime']],
    constellation: ['Night falls, and the stars join up into constellations over the town before bursting', [[0.05, 'night'], [0.15, 'draw'], [0.75, 'burst']], ['chime']],
    bloodtide: ['The sky turns red under a crimson moon and blood-red waves roll out across the ground', [[0.05, 'redsky'], [0.15, 'moon'], [0.3, 'waves']], ['splash']],
    // ---- celestial ----
    genesis: ['A great tree grows out of the ground beside the roller and blossoms, petals storming through the town', [[0.04, 'sprout'], [0.12, 'grow'], [0.42, 'bloom'], [0.5, 'petals']], ['bloom']],
    cosmic: ['The sky becomes space: planets wheel overhead round a rainbow sun', [[0.05, 'space'], [0.18, 'planets'], [0.8, 'fade']], ['chime']],
    paradox: ['A giant eye opens in the sky and stares at the roller as the town glitches', [[0.06, 'glitch'], [0.18, 'open'], [0.5, 'stare'], [0.82, 'close']], ['glitch']],
    // ---- divine ----
    lastwobble: ['A giant hourglass hangs in the sky; time stops, everything hangs in the air, then it turns over and the world lurches on', [[0.05, 'hourglass'], [0.25, 'freeze'], [0.6, 'turn'], [0.66, 'release']], ['shock']],
    halcyon: ['The clouds part, great wings of light spread over the town and pillars of light come down all round it', [[0.05, 'part'], [0.18, 'wings'], [0.3, 'pillars'], [0.85, 'fade']], ['chime']],
    // ---- impossible ----
    everything: ['Every event at once: meteors, lightning, petals and a rainbow sky, ending in a white flash', [[0.03, 'begin'], [0.15, 'meteors'], [0.32, 'lightning'], [0.5, 'petals'], [0.68, 'rainbow'], [0.86, 'flash']], ['meteor', 'thunder', 'bloom']],
    zeropoint: ['A black hole opens over the plaza and drags the light out of the town, collapses to a point, then bangs', [[0.04, 'open'], [0.12, 'pull'], [0.7, 'collapse'], [0.78, 'bang']], ['shock']],
    wobbleverse: ['The sky turns into deep space, a galaxy turns overhead, stars warp past, then it all falls into the roller', [[0.04, 'space'], [0.15, 'galaxy'], [0.55, 'warp'], [0.8, 'fall']], ['chime']],
    tear: ['The sky tears open in a jagged rainbow crack, the town glitches and shakes, then it seals', [[0.05, 'rip'], [0.2, 'pour'], [0.75, 'seal']], ['glitch', 'shock']],
};

const PLANS = new Map<string, EventPlan>();
for (const [id, [what, cues, hits]] of Object.entries(ROWS)) {
    const a = AURA.get(id);
    const ms = a ? EVENT_MS[a.tier] : undefined;
    if (!ms) continue;
    PLANS.set(id, { what, ms, hits, cues: [[0, 'start'], ...cues.map(([f, c]) => [Math.round(f * ms), c] as const), [ms, 'end']] });
}

/** the lobby event for an aura (Legendary and up), or null */
export const eventPlan = (id: string): EventPlan | null => PLANS.get(id) ?? null;

/** auras with a lobby event */
export const EVENT_IDS: readonly string[] = [...PLANS.keys()];

/** does a roll of this aura set off a lobby event? */
export const hasEvent = (id: string): boolean => {
    const a = AURA.get(id);
    return !!a && tierRank(a.tier) >= tierRank('legendary') && PLANS.has(id);
};

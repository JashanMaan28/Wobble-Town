// Wobble RNG's auras: what you can roll at the Lucky Shrine, how rare each is ("1 in n"), and how it looks.
// Pure data, shared by the server (which rolls them: server/rng.ts) and the client (which draws them: town/rng/).
//
// Every aura has a tier, worked out from its odds. The tier decides how loud a roll is (a cutscene, a line for
// everyone online) and where the aura shows: inside the shrine's grounds every aura shows; out in the rest of the
// town only rare ones and up (TOWN_TIER).
//
// Biome auras can only be rolled while their biome is on (biomes.ts), except during The Big Wobble (id `rift`), which lets them all through.

export type Tier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'celestial' | 'divine' | 'impossible';

export interface TierInfo {
    name: string;
    /** the tier's colour (text, ribbons, the reel) */
    col: string;
    /** the least "1 in n" that's in this tier */
    min: number;
    /**
     * how big the moment is when you roll one: 0 nothing but the reel, 1 a flash, 2 a short cutscene,
     * 3 a long one with a star, 4 the screen cracks, 5 the whole town hears about it
     */
    cut: 0 | 1 | 2 | 3 | 4 | 5;
}

export const TIER_ORDER: readonly Tier[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'celestial', 'divine', 'impossible'];

export const TIERS: Record<Tier, TierInfo> = {
    common: { name: 'Common', col: '#c9ced6', min: 1, cut: 0 },
    uncommon: { name: 'Uncommon', col: '#69db7c', min: 100, cut: 0 },
    rare: { name: 'Rare', col: '#4dabf7', min: 1_000, cut: 1 },
    epic: { name: 'Epic', col: '#b77cff', min: 10_000, cut: 2 },
    legendary: { name: 'Legendary', col: '#ffc233', min: 100_000, cut: 3 },
    mythic: { name: 'Mythic', col: '#ff5fa2', min: 1_000_000, cut: 4 },
    celestial: { name: 'Celestial', col: '#7ff6ff', min: 10_000_000, cut: 5 },
    divine: { name: 'Divine', col: '#fff3b0', min: 100_000_000, cut: 5 },
    // one in a billion and up: at the base roll speed and luck that's about seventy years of rolling without a break
    impossible: { name: 'Impossible', col: '#ffffff', min: 1_000_000_000, cut: 5 },
};

/** auras of this tier and up show out in the town (the "lobby"); the rest only inside the shrine's grounds */
export const TOWN_TIER: Tier = 'rare';
/** rolls of this tier and up get a line for everyone online */
export const ANNOUNCE_TIER: Tier = 'epic';
/** rolls of this tier and up get the big banner for everyone online */
export const BANNER_TIER: Tier = 'legendary';

export const tierOf = (n: number): Tier => {
    for (let i = TIER_ORDER.length - 1; i >= 0; i--) if (n >= TIERS[TIER_ORDER[i]!].min) return TIER_ORDER[i]!;
    return 'common';
};
export const tierRank = (t: Tier): number => TIER_ORDER.indexOf(t);

/** how its sparks move round the wearer */
export type Motion = 'rise' | 'fall' | 'orbit' | 'swirl' | 'spiral' | 'pulse' | 'burst';
/** what each spark looks like */
export type Spark = 'dot' | 'spark' | 'star' | 'square' | 'heart' | 'flake' | 'bubble' | 'petal' | 'ring';
/**
 * a centrepiece of its own (legendary and up, and a few others): drawn from shapes in town/rng/sigs.ts.
 * Every tier also adds its own layers on top (a ring, a beam, wings...), so rarer always looks bigger.
 */
export type Sig = 'beam' | 'carousel' | 'fireworks' | 'serpent' | 'sun' | 'crown' | 'nebula' | 'anvil' | 'moon' | 'gears'
    | 'flower' | 'galaxy' | 'eye' | 'hourglass' | 'blackhole' | 'cube' | 'fang' | 'clouds' | 'snowflake' | 'comet' | 'tesseract' | 'shards'
    | 'orrery' | 'angel' | 'tear' | 'ribbon' | 'storm' | 'stardust' | 'flames' | 'whirlpool' | 'tesla' | 'tree';

export type BiomeId = 'calm' | 'breezy' | 'shower' | 'snowfall' | 'heatwave' | 'starfall' | 'crimson' | 'rift';

export interface Aura {
    id: string;
    name: string;
    /** "1 in n" before luck */
    n: number;
    tier: Tier;
    /** its two colours: the main one, and the one it fades or flickers to */
    col: string; col2: string;
    motion: Motion;
    spark: Spark;
    /** cycles through every colour */
    rainbow?: boolean;
    /** only while this weather is on (or The Big Wobble) */
    biome?: BiomeId;
    /** its centrepiece */
    sig?: Sig;
    /** one line under its name on the reveal card */
    line: string;
}

type Row = [id: string, name: string, n: number, col: string, col2: string, motion: Motion, spark: Spark, line: string, extra?: { rainbow?: boolean; biome?: BiomeId; sig?: Sig }];

const ROWS: Row[] = [
    // ---- common ----
    ['fizz', 'Fizz', 2, '#cfe8ff', '#ffffff', 'rise', 'dot', 'A few bubbles. Everyone starts somewhere.'],
    ['pebble', 'Pebble', 4, '#b8a99a', '#efe7dc', 'pulse', 'square', 'Solid. Dependable. Grey.'],
    ['seafoam', 'Seafoam', 6, '#8ef0dc', '#ffffff', 'rise', 'bubble', 'Fresh off the waves.'],
    ['jelly', 'Jelly', 8, '#ff8fcf', '#ffd1ec', 'pulse', 'dot', 'Wobbles when you walk.'],
    ['sprinkle', 'Sprinkles', 12, '#ff6b9d', '#6bd1ff', 'fall', 'square', 'Hundreds and thousands.'],
    ['ember', 'Ember', 16, '#ff7a3d', '#ffd166', 'rise', 'spark', 'A little warm round the edges.'],
    ['clover', 'Clover', 32, '#4fcf63', '#c9f7b4', 'orbit', 'petal', 'Three leaves. Close enough.'],
    ['glowworm', 'Glow Worm', 48, '#d4ff5a', '#88ff9a', 'swirl', 'dot', 'Tiny lights that follow you home.'],
    ['lantern', 'Paper Lantern', 64, '#ffb347', '#ff5e5e', 'orbit', 'square', 'Borrowed from the festival.'],
    ['bubblegum', 'Bubblegum', 80, '#ff9ad5', '#ffffff', 'rise', 'bubble', 'Pop.'],
    // ---- uncommon ----
    ['sherbet', 'Sherbet', 128, '#ffb3a7', '#fff3b0', 'swirl', 'dot', 'Fizzes on the tongue.'],
    ['tidepool', 'Tide Pool', 160, '#3bc9db', '#a5f3fc', 'orbit', 'bubble', 'Something small lives in here.'],
    ['kite', 'Kite Tail', 200, '#ff5f6d', '#ffc371', 'spiral', 'petal', 'Caught a gust off the pier.'],
    ['cinder', 'Cinder', 256, '#ff4d1a', '#ffb199', 'rise', 'spark', 'Still glowing.'],
    ['frostbite', 'Frostbite', 333, '#a5d8ff', '#ffffff', 'fall', 'flake', 'Mind your fingers.'],
    ['honeycomb', 'Honeycomb', 444, '#ffc61a', '#ff9f1a', 'orbit', 'square', 'Sweet, sticky, buzzing.'],
    ['neon', 'Neon Sign', 512, '#ff2bd6', '#2bf3ff', 'pulse', 'ring', 'OPEN ALL NIGHT.'],
    ['thunderclap', 'Thunderclap', 777, '#fff35c', '#7c5cff', 'burst', 'spark', 'You heard that, right?', { sig: 'storm' }],
    // ---- rare ----
    ['lighthouse', 'Lighthouse', 1_024, '#fff4c2', '#ffb000', 'orbit', 'star', 'Guides the boats home.', { sig: 'beam' }],
    ['carousel', 'Carousel', 1_500, '#ff7eb6', '#7afcff', 'orbit', 'star', 'Round and round it goes.', { sig: 'carousel' }],
    ['stardust', 'Stardust', 2_048, '#c8b6ff', '#ffffff', 'swirl', 'star', 'Fell off something bright.', { sig: 'stardust' }],
    ['riptide', 'Riptide', 3_000, '#1c7ed6', '#74c0fc', 'spiral', 'bubble', 'Pulls you under. Gently.', { sig: 'whirlpool' }],
    ['wildfire', 'Wildfire', 4_096, '#ff3b1f', '#ffbe0b', 'rise', 'spark', 'Spreads faster than gossip.', { sig: 'flames' }],
    ['moonjelly', 'Moon Jelly', 6_000, '#d0bfff', '#e7f5ff', 'fall', 'dot', 'Drifts in on the night tide.'],
    ['prism', 'Prism', 8_192, '#ffffff', '#ff8cc6', 'swirl', 'square', 'All the colours at once.', { rainbow: true }],
    // ---- epic ----
    ['finale', 'Grand Finale', 12_500, '#ff4d6d', '#ffd60a', 'burst', 'star', 'The fireworks saved the best for you.', { sig: 'fireworks' }],
    ['aurora', 'Aurora Veil', 20_000, '#2bff88', '#8a5cff', 'swirl', 'dot', 'The northern lights came south.', { sig: 'ribbon' }],
    ['glacier', 'Polar Lullaby', 32_768, '#74c0fc', '#e3fafc', 'orbit', 'flake', 'Hums the icebergs to sleep.', { sig: 'shards' }],
    ['voltage', 'High Voltage', 50_000, '#4dd4ff', '#fff35c', 'burst', 'spark', 'Do not touch.', { sig: 'tesla' }],
    ['petalstorm', 'Petal Storm', 77_777, '#ffafcc', '#ffffff', 'spiral', 'petal', 'Spring, all at once.', { sig: 'tree' }],
    // ---- legendary ----
    ['leviathan', 'Deep Leviathan', 128_000, '#0b3d91', '#22d3ee', 'spiral', 'bubble', 'Something enormous stirred below the pier.', { sig: 'serpent' }],
    ['solarflare', 'Solar Flare', 250_000, '#ff9500', '#fff3b0', 'burst', 'spark', 'The sun sneezed.', { sig: 'sun' }],
    ['monarch', 'Wobble Monarch', 500_000, '#ffd43b', '#a855f7', 'orbit', 'star', 'Long may you wobble.', { sig: 'crown' }],
    ['nebula', 'Nebula Crown', 777_777, '#7048e8', '#ff8cc6', 'swirl', 'star', 'Born in a cloud of stars.', { sig: 'nebula' }],
    // ---- mythic ----
    ['starforge', 'Starforge', 1_250_000, '#ffb703', '#fb5607', 'spiral', 'star', 'Where the sky hammers out new stars.', { sig: 'anvil' }],
    ['eventide', 'Eventide', 2_500_000, '#3a2f8f', '#ff6b9d', 'fall', 'star', 'The last light of the longest day.', { sig: 'moon' }],
    ['clockwork', 'Clockwork Tide', 5_000_000, '#d4a72c', '#4cc9f0', 'orbit', 'ring', 'Every wave, right on time.', { sig: 'gears' }],
    // ---- celestial ----
    ['genesis', 'Genesis Bloom', 12_000_000, '#80ffdb', '#ffd6ff', 'spiral', 'petal', 'The first flower that ever opened.', { sig: 'flower' }],
    ['cosmic', 'Cosmic Wobble', 50_000_000, '#ffffff', '#7ff6ff', 'swirl', 'star', 'The whole universe jiggled.', { rainbow: true, sig: 'orrery' }],
    // ---- divine ----
    ['lastwobble', 'The Last Wobble', 250_000_000, '#fff8d6', '#ffd700', 'burst', 'star', 'After this, everything stands still.', { rainbow: true, sig: 'hourglass' }],
    ['halcyon', 'Halcyon', 500_000_000, '#bde0fe', '#ffafcc', 'swirl', 'petal', 'The calmest sea there ever was.', { sig: 'angel' }],
    // ---- impossible: nobody is meant to roll these ----
    ['everything', 'Everything At Once', 1_000_000_000, '#ffffff', '#ff00aa', 'burst', 'star', 'Every aura, all at the same time.', { rainbow: true, sig: 'tesseract' }],
    ['zeropoint', 'Zero Point', 3_333_333_333, '#9d4edd', '#ffffff', 'swirl', 'spark', 'Where all the wobbles began.', { sig: 'blackhole' }],
    ['wobbleverse', 'The Wobbleverse', 7_777_777_777, '#1b0042', '#7ff6ff', 'spiral', 'star', 'You are the universe now.', { rainbow: true, sig: 'galaxy' }],
    // ---- biome auras ----
    ['puddle', 'Puddle Jumper', 400, '#74c0fc', '#d0ebff', 'fall', 'bubble', 'Splashed in from the Rain Shower.', { biome: 'shower' }],
    ['galerider', 'Gale Rider', 600, '#c3fae8', '#ffffff', 'spiral', 'petal', 'Rode in on a Breezy afternoon.', { biome: 'breezy' }],
    ['snowglobe', 'Snow Globe', 1_500, '#e7f5ff', '#a5d8ff', 'fall', 'flake', 'Shake it. Go on.', { biome: 'snowfall', sig: 'snowflake' }],
    ['mirage', 'Mirage', 3_333, '#ffd8a8', '#ff922b', 'pulse', 'ring', 'Is it really there?', { biome: 'heatwave' }],
    ['wish', 'Shooting Wish', 8_888, '#fff3bf', '#91a7ff', 'fall', 'star', 'Make one. Quick.', { biome: 'starfall', sig: 'comet' }],
    ['pinwheel', 'Pinwheel', 9_000, '#ff8787', '#74c0fc', 'orbit', 'petal', 'Spins on its own.', { biome: 'breezy' }],
    ['moonfang', 'Moon Fang', 25_000, '#c92a2a', '#ffc9c9', 'orbit', 'spark', 'Bitten by the Crimson Moon.', { biome: 'crimson', sig: 'fang' }],
    ['monsoon', 'Monsoon', 40_000, '#1864ab', '#a5d8ff', 'fall', 'bubble', 'It never really stops raining.', { biome: 'shower', sig: 'clouds' }],
    ['sunburst', 'Sunburst', 66_666, '#ffd43b', '#ff6b6b', 'burst', 'ring', 'Too bright to look at.', { biome: 'heatwave', sig: 'sun' }],
    ['frostcrown', 'Frost Sovereign', 150_000, '#d0ebff', '#4dabf7', 'orbit', 'flake', 'Rules the Snowfall.', { biome: 'snowfall', sig: 'crown' }],
    ['riftwalker', 'Rift Walker', 404_040, '#00ffa3', '#ff00e5', 'pulse', 'square', 'Stepped through a crack in the town.', { biome: 'rift', sig: 'cube' }],
    ['constellation', 'Constellation', 1_000_000, '#dbe4ff', '#ffe066', 'orbit', 'star', 'Joined the dots on a Meteor Night.', { biome: 'starfall', sig: 'nebula' }],
    ['bloodtide', 'Crimson Tide', 3_000_000, '#8b0000', '#ff4d4d', 'spiral', 'spark', 'The sea turned red under the moon.', { biome: 'crimson', sig: 'moon' }],
    ['paradox', 'Paradox', 30_000_000, '#00ffd5', '#ff00e5', 'burst', 'square', 'It was always going to be you.', { biome: 'rift', rainbow: true, sig: 'eye' }],
    ['tear', 'The Tear', 12_000_000_000, '#00ffd5', '#ff00e5', 'burst', 'square', 'The Big Wobble shook it loose. Just for you.', { biome: 'rift', rainbow: true, sig: 'tear' }],
];

export const AURAS: readonly Aura[] = ROWS.map(([id, name, n, col, col2, motion, spark, line, extra]) => ({
    id, name, n, tier: tierOf(n), col, col2, motion, spark, line, ...(extra ?? {}),
}));

export const AURA: ReadonlyMap<string, Aura> = new Map(AURAS.map((a) => [a.id, a]));

/** rarest first: a roll checks them in this order */
export const RAREST_FIRST: readonly Aura[] = [...AURAS].sort((a, b) => b.n - a.n);

export const isAura = (v: unknown): v is string => typeof v === 'string' && AURA.has(v);

/** does this aura show out in the town (not only in the shrine's grounds)? */
export const showsInTown = (id: string): boolean => { const a = AURA.get(id); return !!a && tierRank(a.tier) >= tierRank(TOWN_TIER); };

/** "1 in 12,500" */
export const oddsText = (n: number): string => '1 in ' + Math.round(n).toLocaleString('en-US');
/** the short form for tight spots: 12.5K, 1.25M, 250M */
export const shortOdds = (n: number): string =>
    n >= 1e9 ? `${+(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${+(n / 1e3).toFixed(1)}K` : Math.round(n).toLocaleString('en-US');

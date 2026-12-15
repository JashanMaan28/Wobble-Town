// The weather over the Lucky Shrine. The World picks one for each BIOME_MS slot of the clock (with crypto
// randomness, when the slot is first needed: server/rng.ts), so nobody can work out far ahead when a rare one
// comes. It picks the next slot's at the same time, so the town gets a five-minute warning of a rare one. Each
// weather (a "biome" in the code) lifts everyone's luck a little and lets its own auras be rolled (auras.ts `biome`);
// The Big Wobble (id `rift`) lets every weather's auras through at once.

import type { BiomeId } from './auras';

export type { BiomeId };

export interface Biome {
    id: BiomeId;
    name: string;
    /** luck is multiplied by this while it's on */
    luck: number;
    /** how often a slot comes up as this biome (weights, out of the total) */
    w: number;
    /** sky tint and spark colour over the shrine */
    col: string;
    /** what the weather does over the shrine (town/rng/weather.ts) */
    fx: 'none' | 'wind' | 'rain' | 'snow' | 'heat' | 'stars' | 'moon' | 'glitch';
    line: string;
}

/** one biome lasts this long */
export const BIOME_MS = 5 * 60 * 1000;

export const BIOMES: Record<BiomeId, Biome> = {
    calm: { id: 'calm', name: 'Calm', luck: 1, w: 52, col: '#ffffff', fx: 'none', line: 'A quiet day by the sea.' },
    breezy: { id: 'breezy', name: 'Breezy', luck: 1.1, w: 14, col: '#c3fae8', fx: 'wind', line: 'The kites are out. Gale Rider and Pinwheel can be rolled.' },
    shower: { id: 'shower', name: 'Rain Shower', luck: 1.15, w: 12, col: '#74c0fc', fx: 'rain', line: 'Puddles everywhere. Puddle Jumper and Monsoon can be rolled.' },
    snowfall: { id: 'snowfall', name: 'Snowfall', luck: 1.2, w: 7, col: '#e7f5ff', fx: 'snow', line: 'Snow on the beach! Snow Globe and Frost Sovereign can be rolled.' },
    heatwave: { id: 'heatwave', name: 'Heatwave', luck: 1.2, w: 7, col: '#ffc078', fx: 'heat', line: 'The air shimmers. Mirage and Sunburst can be rolled.' },
    starfall: { id: 'starfall', name: 'Meteor Night', luck: 1.5, w: 4, col: '#91a7ff', fx: 'stars', line: 'Meteors streak over the shrine. Shooting Wish and Constellation can be rolled.' },
    crimson: { id: 'crimson', name: 'Crimson Moon', luck: 1.4, w: 3, col: '#ff6b6b', fx: 'moon', line: 'A red moon rises. Moon Fang and Crimson Tide can be rolled.' },
    rift: { id: 'rift', name: 'The Big Wobble', luck: 2, w: 1, col: '#00ffd5', fx: 'glitch', line: 'The whole town is wobbling. Every weather aura can be rolled, and Rift Walker and Paradox too.' },
};

export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[];
export const isBiome = (v: unknown): v is BiomeId => typeof v === 'string' && Object.hasOwn(BIOMES, v);
/** biomes rare enough that the town hears when one is coming */
export const RARE_BIOMES: ReadonlySet<BiomeId> = new Set<BiomeId>(['starfall', 'crimson', 'rift']);

/** which slot of the clock a time is in */
export const biomeSlot = (now: number): number => Math.floor(now / BIOME_MS);
/** when a slot ends */
export const slotEnd = (slot: number): number => (slot + 1) * BIOME_MS;

/** a biome for a new slot, by weight (`rng` gives [0, 1)) */
export function pickBiome(rng: () => number): BiomeId {
    const total = BIOME_IDS.reduce((s, id) => s + BIOMES[id].w, 0);
    let r = rng() * total;
    for (const id of BIOME_IDS) { r -= BIOMES[id].w; if (r < 0) return id; }
    return 'calm';
}

/** can an aura that belongs to `native` be rolled while `now` is the biome? */
export const nativeOk = (native: BiomeId | undefined, now: BiomeId): boolean => !native || native === now || now === 'rift';

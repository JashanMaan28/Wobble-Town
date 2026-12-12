// What the World sends a player about their Wobble RNG rolling (S2C 'rng'), and the limits both sides agree on.
// Rolling goes over the WebSocket, not HTTP: 20 incoming messages cost one request on the free plan, and the
// World already knows who each connection is.

import type { BiomeId } from './biomes';
import type { RngState } from './roll';

export interface RngView {
    /** my rolling: auras, potions, charms, what I'm wearing */
    s: RngState;
    /** a guest: rolls are kept only while connected, no potions, no drops */
    guest: boolean;
    /** the biome over the shrine, when it ends (server clock, ms), and the one after it */
    biome: BiomeId;
    until: number;
    nx: BiomeId;
    /** the server clock when this was sent */
    now: number;
}

/**
 * Rolls are earned by time, on the server's clock: one per roll time (boosts.ts rollMs), banked up to ROLL_BANK.
 * Auto-roll asks for several at once (at most ROLL_BANK) so it sends one message every few rolls, not every roll.
 */
export const ROLL_BANK = 6;

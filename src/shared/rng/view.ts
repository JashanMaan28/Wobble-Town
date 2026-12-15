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
    /** my admin cheats, when any are on (only an admin's connection ever gets this) */
    cheat?: RngCheat;
}

/**
 * An admin's Wobble RNG cheats (Powers tab). The World keeps them for that one connection, so they end when the
 * admin logs out or leaves. Rolls made with any cheat on aren't told to the town unless `loud` is on.
 */
export interface RngCheat {
    /** every roll's luck is multiplied by this (1 = off) */
    luck: number;
    /** rolls bank every FAST_ROLL_MS instead of every couple of seconds */
    fast: boolean;
    /** the next roll lands on this aura ('' = off), then it switches itself off */
    rig: string;
    /** tell the town about cheated rolls, like anyone's rare roll */
    loud: boolean;
}

export const NO_CHEAT: RngCheat = { luck: 1, fast: false, rig: '', loud: false };
/** an admin's luck cheat goes no higher than this */
export const MAX_CHEAT_LUCK = 1_000_000_000;
/** with the fast cheat on, a roll banks this often */
export const FAST_ROLL_MS = 250;

/**
 * Rolls are earned by time, on the server's clock: one per roll time (boosts.ts rollMs), banked up to ROLL_BANK.
 * Auto-roll asks for several at once (at most ROLL_BANK) so it sends one message every few rolls, not every roll.
 */
export const ROLL_BANK = 6;

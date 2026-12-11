// Where everything in the Wobble Casino is. The casino stands where the Bluff Café was, at the east end of the shop
// row, and runs east nearly to the coast: one huge hall with its doors on the pink promenade (south, +z). No three.js
// here: the games' def.ts files (main bundle) read it for their seats and prompts.
//
// Seen from the doors, looking north (-z):
//
//   z -79  +------------------------------------------------------------------------------------------+
//          |  WOBBLE TV lounge   [plinko]   ===== CASHIER =====   [plinko]        BLUFF table          |
//          |                                                                       (jelly rigs)        |
//          |  BLACKJACK                        ROULETTE                                                |
//          |  (half-moon, dealer north)       (centrepiece)                                            |
//          |  slots island 2 (two rows)                                            HOLD'EM (oval)      |
//          |  slots island 1 (two rows)         red carpet                                             |
//   z -22  +---------------------------------------[  DOORS  ]-----------------------------------------+
//         x 130                                      x 180                                          x 230

/** the building: outer walls, floor height, ceiling height */
export const CASINO = { x0: 130, x1: 230, z0: -80, z1: -22, floor: 0.5, ceil: 32, wall: 1 } as const;
/** the doors in the middle of the front wall */
export const DOORS = { x: 180, half: 8, h: 15 } as const;

/** the middle of each table, and the box it may fill (furniture, seats, dealer, a clear ring to walk round it) */
export interface Zone { x: number; z: number; x0: number; x1: number; z0: number; z1: number }
const zone = (x: number, z: number, hx: number, hz: number): Zone => ({ x, z, x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });

export const ZONES = {
    /** Wobble Blackjack: a half-moon table, the dealer on the north side facing the players (south) */
    blackjack: zone(152, -57, 10, 8),
    /** Wobble Roulette: the centrepiece under the big chandelier */
    roulette: zone(180, -52, 11, 8),
    /** Wobble Hold'em: an oval table, the dealer on the north side */
    poker: zone(211, -38, 11, 9),
    /** Wobble Bluff: the old café table with its four jelly rigs */
    bluff: zone(212, -63, 11, 11),
    /** the cashier's cage at the back, in the middle */
    cashier: zone(180, -75.5, 10, 3.5),
    /** the slot machines: two islands, each a row of machines back to back */
    slots: zone(150, -35, 16, 10),
    /** Wobble TV and its sofa, back left */
    tv: zone(146, -73, 11, 6),
} as const;

/** the slot islands: their middle line (z), and the machines along it (x of each machine's middle) */
export const SLOT_ISLANDS = [-29, -41] as const;
export const SLOT_XS = [137, 141, 145, 149, 153, 157, 161] as const;
/** a machine is this wide and deep (each side of an island), and you stand this far in front of it */
export const SLOT_W = 3.2, SLOT_D = 1.6, SLOT_STAND = 2.6;

/** the two Wobble Plinko cabinets, either side of the cashier, facing the hall (+z) */
export const PLINKO_AT = [{ x: 163, z: -77 }, { x: 197, z: -77 }] as const;

/** a slot machine: which island, which side (1 = faces the doors, +z; -1 = faces the back), which place along it */
export interface SlotSpot { i: number; x: number; z: number; face: 1 | -1 }
export const SLOTS: readonly SlotSpot[] = SLOT_ISLANDS.flatMap((zc) => ([1, -1] as const).flatMap((face) => SLOT_XS.map((x) => ({ x, z: zc + face * SLOT_D, face }))))
    .map((s, i) => ({ ...s, i }));

/**
 * Wobble Arena, the betting room: an annex off the hall's east wall (behind the Bluff table), its floor level with
 * the hall's and a lower ceiling. One big screen on its far (east) wall shows the CPU soccer everyone in the room bets
 * on; the betting windows are along its north wall. North of it is the coast, south of it the Paint & Seek pavilion.
 *
 *   x 229 (hall wall)        x 250
 *   z -71 +------------------+
 *         | [BETS] [BETS]    |
 *    door |   benches     [SCREEN]
 *         |   benches        |
 *   z -52 +------------------+
 */
export const ARENA = { x0: 230, x1: 251, z0: -71, z1: -52, floor: 0.5, ceil: 18, wall: 1 } as const;
/** the doorway from the hall into the annex, through the hall's east wall */
export const ARENA_DOOR = { z: -61.5, half: 4, h: 11 } as const;
/** the big screen: its middle, size (16:9), on the east wall facing west into the room */
export const ARENA_SCREEN = { x: ARENA.x1 - ARENA.wall - 0.25, y: 9.4, z: -61.5, w: 14.4, h: 8.1 } as const;
/** the betting windows along the north wall (x of each window's middle), and where you stand to use one */
export const ARENA_WINDOWS = [235.5, 241.5] as const;
export const ARENA_COUNTER_Z = ARENA.z0 + ARENA.wall + 1.4;
/** inside the annex (the floor, between its walls; the doorway counts as the hall) */
export const inArena = (x: number, z: number): boolean => x > ARENA.x0 && x < ARENA.x1 - ARENA.wall && z > ARENA.z0 + ARENA.wall && z < ARENA.z1 - ARENA.wall;

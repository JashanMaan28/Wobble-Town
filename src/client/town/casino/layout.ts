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
//          |                          [mines]                 [mines]                                  |
//   z -22  +---------------------------------------[  DOORS  ]-----------------------------------------+
//         x 130                                      x 180                                          x 230

/** the building: outer walls, floor height, ceiling height */
export const CASINO = { x0: 130, x1: 230, z0: -80, z1: -22, floor: 0.5, ceil: 32, wall: 1 } as const;
/** the doors in the middle of the front wall */
export const DOORS = { x: 180, half: 8, h: 15 } as const;
/**
 * The WOBBLE CASINO sign over the portico: its middle (x, y), size, and the z its face is at. It stands out from the
 * front wall on a gold box, in front of the pilasters and their capitals (they stand 1.35 proud of the wall), and
 * between the canopy's top (20.1) and the cornice (31.4).
 */
export const CASINO_SIGN = { x: DOORS.x, y: CASINO.floor + 25.3, w: 46, h: 9.6, z: CASINO.z1 + 1.7 } as const;
/** the velvet ropes either side of the red carpet: x off the doors' middle, and the posts' z, front to back */
export const ROPES = { dx: 4.75, z0: CASINO.z1 + 1.5, z1: -4, gap: 3.6 } as const;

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

/** the two Wobble Mines cabinets against the front wall, either side of the doors, facing into the hall (-z) */
export const MINES_AT = [{ x: 168.5, z: -23.3 }, { x: 193, z: -23.3 }] as const;

/** a slot machine: which island, which side (1 = faces the doors, +z; -1 = faces the back), which place along it */
export interface SlotSpot { i: number; x: number; z: number; face: 1 | -1 }
export const SLOTS: readonly SlotSpot[] = SLOT_ISLANDS.flatMap((zc) => ([1, -1] as const).flatMap((face) => SLOT_XS.map((x) => ({ x, z: zc + face * SLOT_D, face }))))
    .map((s, i) => ({ ...s, i }));

// Where the Wobble Hold'em table stands in the casino and its shape: an oval with six chairs round it and the dealer
// on the north side facing the players. No three.js here: def.ts (main bundle) uses it for the chairs' prompts.

import { seatRound, type TableGeo } from '../casinokit/table';
import { CASINO, ZONES } from '../../town/casino/layout';

/** the table's middle and the floor round it */
export const PX = ZONES.poker.x, PZ = ZONES.poker.z, FLOOR = CASINO.floor;
/** the seat tops and the felt (Bluff's proportions: 1.7 and 2.7 over the floor) */
export const SEAT_Y = FLOOR + 1.7, TOP = FLOOR + 2.7;
/** the felt oval (half widths across x and z), the padded rail's outer edge, the wooden body */
export const FELT_RX = 5.15, FELT_RZ = 3.25;
export const RAIL_RX = 5.95, RAIL_RZ = 4.05;
/** the chairs stand on this oval round the table */
export const CHAIR_RX = 7.25, CHAIR_RZ = 5.35;
export const N_SEATS = 6;
/** the blinds the host can pick: the big blind in cents (the small blind is half) */
export const BLINDS = [2, 10, 50, 200, 1000, 5000] as const;
/** seconds to act */
export const TURN_SECS = 25;

/**
 * Where each chair is round the oval, as an angle (0 = south, +z). Seat numbers go clockwise seen from above (each
 * player's left), starting at the dealer's left: north-east, east, south-east, south-west, west, north-west. The
 * dealer has the gap at the north.
 */
export const SEAT_TH = [2.28, 1.42, 0.5, -0.5, -1.42, -2.28] as const;

/** a point on an oval round the table's middle at angle th (0 = south) */
export const onOval = (th: number, rx: number, rz: number): { x: number; z: number } => ({ x: PX + Math.sin(th) * rx, z: PZ + Math.cos(th) * rz });

export const GEO: TableGeo = {
    g: 'poker', cx: PX, cz: PZ, top: TOP, floor: FLOOR,
    seats: SEAT_TH.map((th, i) => {
        const p = onOval(th, CHAIR_RX, CHAIR_RZ), dx = p.x - PX, dz = p.z - PZ;
        return seatRound(i, PX, PZ, Math.hypot(dx, dz), Math.atan2(dx, dz), SEAT_Y);
    }),
};

/** the dealer stands behind the north rail, facing south */
export const DEALER_AT = { x: PX, y: FLOOR, z: PZ - RAIL_RZ - 1.15, yaw: 0 } as const;

/** the green inside the wooden race-track (where cards and chips go) */
export const PLAY_RX = FELT_RX - 0.35, PLAY_RZ = FELT_RZ - 0.35;
/** a point on the felt toward seat i: k = 0 the middle, 1 the race-track; `side` moves it to the seat's right */
export function feltSpot(i: number, k: number, side = 0): { x: number; z: number } {
    const th = SEAT_TH[i]!, p = onOval(th, PLAY_RX * k, PLAY_RZ * k), S = GEO.seats[i]!;
    // the seat's right hand, looking at the table: yaw 0 faces +z, so right is -x
    const rx = -Math.cos(S.yaw), rz = Math.sin(S.yaw);
    return { x: p.x + rx * side, z: p.z + rz * side };
}
/** the board cards: in a line across the middle; the pots: between the board and the dealer */
export const BOARD_Z = PZ + 0.05, BOARD_DX = 1.05, POT_Z = PZ - 1.3;
/** card sizes on the felt (across, along): the board's, and the smaller face-down ones in front of each seat */
export const BOARD_CARD = [0.95, 1.33] as const, HOLE_CARD = [0.8, 1.12] as const;
/** where each seat's things go (feltSpot's k and side): cards near the rail, the bet nearer the middle, the button */
export const HOLE_K = 0.84, BET_K = 0.6, PUCK_K = 0.7, PUCK_SIDE = 1.1;

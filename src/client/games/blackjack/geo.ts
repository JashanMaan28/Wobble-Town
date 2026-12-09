// Where the Wobble Blackjack table stands in the casino and where everything on it goes. No three.js: def.ts (main
// bundle) reads the seats for the chairs' prompts.
//
// A half-moon table: the flat edge runs east-west on the north side, the dealer stands behind it facing the doors
// (+z), and the five seats go round the curve. Seat 0 is the dealer's left (east, "first base"), dealt to first.

import { CASINO, ZONES } from '../../town/casino/layout';
import { seatRound, type TableGeo } from '../casinokit/table';

export const FLOOR = CASINO.floor;
/** the felt and the seats' tops */
export const TOP = FLOOR + 2.7, SEAT_Y = FLOOR + 1.7;
/** the middle of the flat edge (the centre of the half-moon) */
export const CX = ZONES.blackjack.x, CZ = ZONES.blackjack.z - 2.5;
/** the table's outer edge, the felt inside the rail, and how far out the chairs are */
export const TABLE_R = 5.6, FELT_R = 5.0, SEAT_R = 7.0;
/** the seats go from this angle east of south to as far west */
export const SPREAD = 62 * Math.PI / 180;
export const N_SEATS = 5;

/** seat i's angle round the half-moon (0 = straight south, positive = east) */
export const seatAngle = (i: number): number => SPREAD * (1 - i / 2);

export const GEO: TableGeo = {
    g: 'blackjack', cx: CX, cz: CZ, top: TOP, floor: FLOOR,
    seats: Array.from({ length: N_SEATS }, (_, i) => seatRound(i, CX, CZ, SEAT_R, seatAngle(i), SEAT_Y)),
};

/** where the dealer stands, facing the players */
export const DEALER_AT = { x: CX, y: FLOOR, z: CZ - 1.35, yaw: 0 } as const;
export const DEALER_NAME = 'Rosa';

/** on the felt: the bet circles, the players' cards, the dealer's cards; the shoe, the discards and the chip rack */
export const BET_R = 4.2, WIN_R = 4.62, CARD_R = 3.2;
export const DEALER_CARDS = { x: CX - 0.3, z: CZ + 1.45, step: 0.6 } as const;
export const SHOE_AT = { x: CX + 4.0, z: CZ + 0.75 } as const;
export const DISCARD_AT = { x: CX - 4.0, z: CZ + 0.75 } as const;
export const RACK_AT = { x: CX, z: CZ + 0.5 } as const;
/** the playing cards on the felt */
export const CARD_W = 0.72, CARD_H = 1.0;

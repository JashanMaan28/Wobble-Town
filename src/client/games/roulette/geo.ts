// Where the roulette table stands in the casino and the size of its parts: the table, the wheel, the layout printed on
// the felt, the six chairs and the croupier's spot. No three.js: def.ts (main bundle) uses it for the chairs' prompts.
//
// A long table along x in ZONES.roulette (the hall's centrepiece). The wheel is set into the east end; the layout runs
// along the rest, read from the south side like the standard picture (zero to the west, 2:1 to the east, the dozens
// and the even-money bets nearest the players). Five chairs along the south side, one at the west end; the croupier
// stands on the north side by the wheel.

import type { TableGeo } from '../casinokit/table';
import { CASINO, ZONES } from '../../town/casino/layout';

const Z = ZONES.roulette;
/** the floor, the felt (floor + 2.7) and the seats' tops (floor + 1.7) */
export const FLOOR = CASINO.floor, TOP = FLOOR + 2.7, SEAT_Y = FLOOR + 1.7;

/** the table top: x0..x1 (west..east), z0..z1 (north..south) */
export const TABLE = { x0: Z.x - 6.5, x1: Z.x + 10.75, z0: Z.z - 3.6, z1: Z.z + 3.6 } as const;
/** how wide the padded rail round the top is */
export const RAIL = 0.55;

/** the wheel's middle and its bowl's outer radius */
export const WHEEL_AT = { x: Z.x + 7.3, z: Z.z, r: 2.95 } as const;
/** how far out the ball runs round its track, and where it lies in a pocket */
export const TRACK_R = 2.68, POCKET_R = 1.56, BALL_R = 0.085;

/** the layout printed on the felt: board unit (u, v) -> world x = LAY.x + u * LAY.cu, z = LAY.z + v * LAY.cv */
export const LAY = { x: Z.x - 5.85, z: Z.z - 2.2, cu: 0.68, cv: 0.9 } as const;
export const layX = (u: number): number => LAY.x + u * LAY.cu;
export const layZ = (v: number): number => LAY.z + v * LAY.cv;

/** the croupier, between the layout and the wheel on the north side, facing the players */
export const DEALER = { x: Z.x + 4, y: FLOOR, z: TABLE.z0 - 1.05, yaw: 0 } as const;
/** where lost chips go (the croupier's float) */
export const RACK = { x: Z.x + 4, y: TOP + 0.1, z: TABLE.z0 + 0.55 } as const;

/** each seat's colour (their chips are marked with it), and its name */
export const SEAT_COLS = ['#2f9bff', '#ff6fb5', '#7ed957', '#ff9a2e', '#9b6bff', '#27c4b4'] as const;
export const SEAT_NAMES = ['Blue', 'Pink', 'Green', 'Orange', 'Purple', 'Teal'] as const;

const SOUTH_Z = TABLE.z1 + 1.25;
/** seats 0..4 along the south side (west to east), facing north; seat 5 at the west end, facing east */
export const GEO: TableGeo = {
    g: 'roulette', cx: (TABLE.x0 + TABLE.x1) / 2, cz: Z.z, top: TOP, floor: FLOOR,
    seats: [
        ...[-4.6, -1.8, 1, 3.8, 6.6].map((dx, i) => ({ i, x: Z.x + dx, y: SEAT_Y, z: SOUTH_Z, yaw: Math.PI })),
        { i: 5, x: TABLE.x0 - 1.25, y: SEAT_Y, z: Z.z, yaw: Math.PI / 2 },
    ],
};

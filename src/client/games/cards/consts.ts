// Where the Bluff table is (in the Wobble Casino) and the old game's hand-tuned numbers. No three.js here: def.ts (in the main
// bundle) uses it for the chairs' prompts.

/** the table's centre, the casino floor's height, the table top, the seat height, how far the seats are from the centre */
export const CSX = 212, CSZ = -63, CSY = 0.5, CS_TOP = 3.2, CS_SEATY = 2.2, CS_R = 4.6;
/** seconds you get for your turn */
export const CS_TURN = 25;
/** the chairs' colours (pink, teal, yellow, purple) */
export const CHAIR_COLS = ['#ff5f7e', '#27c4b4', '#ffc93c', '#9b6bff'] as const;
export const CHAIR_NAMES = ['Pink', 'Teal', 'Yellow', 'Purple'] as const;

export interface SeatGeo {
    i: number;
    x: number; y: number; z: number;
    /** which way you face sitting there (toward the table) */
    yaw: number;
    /** out from the table through the seat */
    ox: number; oz: number;
    /** sideways (the seat's right hand, looking at the table it's the left) */
    px: number; pz: number;
}

/** the four seats round the table: south, east, north, west */
export const SEATS: readonly SeatGeo[] = ([[0, 1], [1, 0], [0, -1], [-1, 0]] as const).map(([ox, oz], i) => ({
    i, x: CSX + ox * CS_R, y: CS_SEATY, z: CSZ + oz * CS_R, yaw: Math.atan2(-ox, -oz), ox, oz, px: oz, pz: -ox,
}));

/** where you stand after getting up: behind the chair and off to its side (out of the table's way) */
export function standSpot(s: number): { x: number; y: number; z: number; yaw: number } {
    const S = SEATS[s]!;
    return { x: S.x + S.ox * 2.4 - S.px * 1.6, y: CSY, z: S.z + S.oz * 2.4 - S.pz * 1.6, yaw: Math.atan2(S.ox, S.oz) };
}

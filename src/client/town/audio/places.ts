// Where the town's sounds come from: what the ground under your feet is made of, which shop you're in or standing
// in front of, how far the sea is and how leafy a spot is. Plain functions of a position, so they're cheap enough to
// ask every footstep and easy to test.
//
// The numbers mirror build.ts (the shop row, the plaza's rings and gardens, the paths, the obby, the pond, the race
// track, the sports park, the airfield) and the casino and Community Center beside it; if a place moves there, move it
// here too. Nothing here has to be exact: a footstep that sounds like paving half a stud onto the lawn is fine.

import { COAST, PLAZA, RING } from '../layout';
import { CASINO } from '../casino/layout';

/** what you're walking on */
export type Surface = 'stone' | 'tile' | 'wood' | 'carpet' | 'grass' | 'sand' | 'asphalt' | 'water' | 'metal' | 'plastic' | 'rock';

/** the places with a sound of their own inside (the six shops, the Community Center, the casino, the Soccer Arcade) */
export type Venue = 'icecream' | 'salon' | 'cafe' | 'hall' | 'arcade' | 'pizza' | 'books' | 'casino' | 'soccer';

/** the shop row (build.ts): slot k runs from X0 + k * UW, from the shop fronts at ZF back to ZB */
const X0 = -120, UW = 30, ZF = -20, ZB = -56;
/** each slot's venue and floor, west to east (slots 3 and 4 are the Community Center's pale tiled hall) */
const SLOTS: readonly { venue: Venue; floor: Surface }[] = [
    { venue: 'icecream', floor: 'tile' }, { venue: 'salon', floor: 'tile' }, { venue: 'cafe', floor: 'wood' },
    { venue: 'hall', floor: 'tile' }, { venue: 'hall', floor: 'tile' },
    { venue: 'arcade', floor: 'carpet' }, { venue: 'pizza', floor: 'tile' }, { venue: 'books', floor: 'wood' },
];
/** the Soccer Arcade in the sports park (build.ts: SPOTS.soccer ± 22 by ± 13, door to the north) */
const SOCCER = { x0: -17, x1: 27, z0: 269, z1: 295, doorX: 5 } as const;
/** the obby's lava pit and its blocks (build.ts: OX = -152) */
const OBBY = { x0: -186, x1: -122, z0: 88, z1: 244 } as const;
/** the pond and the waterfall's foot (build.ts) */
export const POND = { x: -168, z: 60, r: 15 } as const;
export const WATERFALL = { x: -186, z: 60 } as const;
/** the control tower at the airfield */
export const TOWER = { x: 200, z: 32 } as const;
/** the sandy paths out to everything (build.ts PATHS) */
const PATHS: readonly (readonly [number, number, number, number])[] = [
    [-118, 124, PLAZA.x - RING.walk, 136], [-118, 136, -106, 242], [-144, 230, -118, 242],
    [PLAZA.x + RING.walk, 124, 165, 136],
    [PLAZA.x - 6, PLAZA.z + RING.walk, PLAZA.x + 6, 256],
    [-76, 235, -64, 256], [-104, 256, -64, 262],
    [-156, 28, -83, 40], [-156, -10, -144, 28], [-192, -10, -156, -2], [-196, -58, -184, -10],
    [-144, -4, -128, 6],
];
/** the race track's middle line (build.ts), 13 studs wide; its curve is close enough to these straight pieces */
const TRACK: readonly (readonly [number, number])[] = [[-66, 280], [-110, 272], [-160, 274], [-200, 288], [-212, 318], [-195, 345], [-165, 348], [-145, 328], [-120, 322], [-100, 342], [-110, 366], [-80, 375], [-62, 352], [-60, 318]];
/** the four parking bays at the plaza's corners */
const BAYS: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
/** the kart pit garage's concrete floor beside the track (build.ts: gx -200, gz 252, ± 15 by ± 8) */
const PIT = { x0: -215, x1: -185, z0: 244, z1: 260 } as const;
/** the five-a-side pitch's turf in the sports park's corner (build.ts: 58..128 by 314..350, plus its 2-stud margin) */
const PITCH = { x0: 56, x1: 130, z0: 312, z1: 352 } as const;

const inRect = (x: number, z: number, x0: number, z0: number, x1: number, z1: number): boolean => x > Math.min(x0, x1) && x < Math.max(x0, x1) && z > Math.min(z0, z1) && z < Math.max(z0, z1);

/** squared distance from (x, z) to the segment a-b */
function segDist2(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const px = ax + dx * t - x, pz = az + dz * t - z;
    return px * px + pz * pz;
}

/** whether (x, z) is on a lawn in one of the plaza's four garden quarters */
function inGarden(r: number, x: number, z: number): boolean {
    if (r < 34 || r > 76) return false;
    // build.ts lays each quarter from q·90° + 0.2 rad, 90° - 0.4 rad wide, with x = cos t and z = -sin t
    const t = Math.atan2(-(z - PLAZA.z), x - PLAZA.x), q = Math.PI / 2;
    const u = ((t % q) + q) % q;
    return u > 0.2 && u < q - 0.2;
}

/**
 * What's underfoot at (x, y, z): y is the height of your feet (0 on the ground, 0.5 on the promenade and in the shops,
 * higher on a bench, a block or a roof).
 */
export function surfaceAt(x: number, y: number, z: number): Surface {
    // the shop row: each shop's own floor, and the roofs over it
    if (inRect(x, z, X0, ZB, X0 + SLOTS.length * UW, ZF)) {
        if (y > 20) return 'stone';
        if (y > 1.3) return 'wood';
        return SLOTS[Math.max(0, Math.min(SLOTS.length - 1, Math.floor((x - X0) / UW)))]!.floor;
    }
    if (inRect(x, z, CASINO.x0, CASINO.z0, CASINO.x1, CASINO.z1)) return y > CASINO.ceil - 4 ? 'stone' : 'carpet';
    if (inRect(x, z, SOCCER.x0, SOCCER.z0, SOCCER.x1, SOCCER.z1)) return y > 12 ? 'metal' : 'carpet';
    // the pink tiled promenade, with wooden planters and benches on it, and its strip on past the casino's corner
    if (inRect(x, z, -128, -20, 236, 14) || inRect(x, z, 230, -30, 236, -20) || inRect(x, z, 236, -24, 262, -20)) return y > 1.3 ? 'wood' : 'tile';
    // the paint pavilion at its east end (games/camo/def.ts: 236..262 by -50..-24), a painted hard floor
    if (inRect(x, z, 236, -50, 262, -24)) return y > 14 ? 'stone' : 'tile';
    // the pond, its stone rim, and the waterfall's rocks
    const pd = Math.hypot(x - POND.x, z - POND.z);
    if (pd < POND.r && y < 1) return 'water';
    if (pd < POND.r + 2.5) return 'stone';
    if (inRect(x, z, -206, 40, -186, 80)) return y > 21 ? 'grass' : 'rock';
    // the obby: neon blocks over the lava, a gold finish pad at the top; the cliff behind it is grass on rock
    if (inRect(x, z, -206, 84, -188, 236)) return y > 5 ? 'grass' : 'rock';
    if (inRect(x, z, OBBY.x0, OBBY.z0, OBBY.x1, OBBY.z1) && y > 0.5) return y > 14 && z < 112 ? 'metal' : 'plastic';
    // the plaza: paving, the festival tiles and the fountain, four lawns, then the ring road and its pavement
    const r = Math.hypot(x - PLAZA.x, z - PLAZA.z);
    if (r < RING.inner) {
        if (y > 1.3) return r < 12 ? 'stone' : 'wood';
        return inGarden(r, x, z) ? 'grass' : 'stone';
    }
    if (r < RING.outer) return 'asphalt';
    if (r < RING.walk) return 'stone';
    for (const [sx, sz] of BAYS) {
        const bx = PLAZA.x + sx * 95, bz = PLAZA.z + sz * 95;
        if (Math.abs(x - bx) < 16 && Math.abs(z - bz) < 10) return y > 1.5 ? 'metal' : 'asphalt';
        // and the lane from the bay in to the ring road
        if (inRect(x, z, bx - sx * 12, bz - sz * 5, bx - sx * 26, bz - sz * 19)) return 'asphalt';
    }
    for (const [x0, z0, x1, z1] of PATHS) if (inRect(x, z, x0, z0, x1, z1)) return 'sand';
    // the race track (13 studs of tarmac and its red-and-white kerbs, 8.2 either side of the middle), and the pit
    // garage's concrete beside it
    if (inRect(x, z, -222, 262, -50, 386)) {
        for (let i = 0; i < TRACK.length; i++) {
            const a = TRACK[i]!, b = TRACK[(i + 1) % TRACK.length]!;
            if (segDist2(x, z, a[0], a[1], b[0], b[1]) < 8.2 * 8.2) return 'asphalt';
        }
    }
    if (inRect(x, z, PIT.x0, PIT.z0, PIT.x1, PIT.z1)) return y > 8 ? 'metal' : 'stone';
    // the sports park's blue tiles (its little pitch is turf); the airfield's concrete apron, its tower, and the
    // grass runway
    if (inRect(x, z, PITCH.x0, PITCH.z0, PITCH.x1, PITCH.z1)) return y > 1.3 ? 'metal' : 'grass';
    if (inRect(x, z, -45, 256, 135, 356)) return 'tile';
    if (Math.abs(x - TOWER.x) < 7.5 && Math.abs(z - TOWER.z) < 7.5) return y > 18 ? 'metal' : 'stone';
    if (inRect(x, z, 165, -5, 226, 275)) return 'stone';
    // anywhere else: the island's grass (a bench or a rock if you're standing up on something)
    if (y > 1.3) return y > 6 ? 'rock' : 'wood';
    return 'grass';
}

/** where you are as far as a venue's sounds go: inside one, or out front of its door */
export interface VenueAt {
    venue: Venue;
    /** inside (true) or out on the promenade in front of its door */
    inside: boolean;
    /** its door, which the sound comes out of when you're outside */
    x: number;
    z: number;
}

/** how far out from a door you still hear what's going on inside (studs) */
export const FRONT_R = 13;

/** the venue you're in (or by), or null; `out` is filled in and returned so a caller can reuse one object */
export function venueAt(x: number, y: number, z: number, out: VenueAt = { venue: 'icecream', inside: false, x: 0, z: 0 }): VenueAt | null {
    if (y > 18) return null;
    // the shop row: inside, or on the promenade in front of a door
    if (x > X0 && x < X0 + SLOTS.length * UW && z > ZB && z < ZF + FRONT_R) {
        const k = Math.max(0, Math.min(SLOTS.length - 1, Math.floor((x - X0) / UW)));
        const venue = SLOTS[k]!.venue;
        // the Community Center's door is the middle of its two slots
        const doorX = venue === 'hall' ? X0 + 4 * UW : X0 + k * UW + UW / 2;
        const inside = z < ZF;
        if (!inside && Math.hypot(x - doorX, z - ZF) > FRONT_R) return null;
        out.venue = venue; out.inside = inside; out.x = doorX; out.z = ZF;
        return out;
    }
    if (x > CASINO.x0 && x < CASINO.x1 && z > CASINO.z0 && z < CASINO.z1 + FRONT_R) {
        const doorX = (CASINO.x0 + CASINO.x1) / 2, inside = z < CASINO.z1;
        if (!inside && Math.hypot(x - doorX, z - CASINO.z1) > FRONT_R) return null;
        out.venue = 'casino'; out.inside = inside; out.x = doorX; out.z = CASINO.z1;
        return out;
    }
    if (x > SOCCER.x0 && x < SOCCER.x1 && z > SOCCER.z0 - FRONT_R && z < SOCCER.z1) {
        const inside = z > SOCCER.z0;
        if (!inside && Math.hypot(x - SOCCER.doorX, z - SOCCER.z0) > FRONT_R) return null;
        out.venue = 'soccer'; out.inside = inside; out.x = SOCCER.doorX; out.z = SOCCER.z0;
        return out;
    }
    return null;
}

/** the nearest point of the coast, and how far it is */
export interface CoastNear { d: number; x: number; z: number }

/** the coast as straight pieces between layout.ts's points (the builder smooths them; a few studs off is fine) */
export function coastNear(x: number, z: number, out: CoastNear = { d: 0, x: 0, z: 0 }): CoastNear {
    let best = Infinity, bx = 0, bz = 0;
    for (let i = 0; i < COAST.length; i++) {
        const a = COAST[i]!, b = COAST[(i + 1) % COAST.length]!;
        const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
        const px = a[0] + dx * t, pz = a[1] + dz * t, d2 = (px - x) ** 2 + (pz - z) ** 2;
        if (d2 < best) { best = d2; bx = px; bz = pz; }
    }
    out.d = Math.sqrt(best); out.x = bx; out.z = bz;
    return out;
}

/** the solid buildings along the north shore, and how tall they are: the shop row, the casino, the paint pavilion */
const SEA_WALLS: readonly { x0: number; x1: number; z0: number; z1: number; h: number }[] = [
    { x0: X0, x1: X0 + SLOTS.length * UW, z0: ZB, z1: ZF, h: 26 },
    { x0: CASINO.x0, x1: CASINO.x1, z0: CASINO.z0, z1: CASINO.z1, h: CASINO.ceil },
    { x0: 236, x1: 262, z0: -50, z1: -24, h: 14 },
];

/** whether the segment (ax, az)-(bx, bz) passes through the box (a slab test) */
function crossesBox(ax: number, az: number, bx: number, bz: number, w: { x0: number; x1: number; z0: number; z1: number }): boolean {
    let t0 = 0, t1 = 1;
    for (const [a, d, lo, hi] of [[ax, bx - ax, w.x0, w.x1], [az, bz - az, w.z0, w.z1]] as const) {
        if (Math.abs(d) < 1e-9) { if (a <= lo || a >= hi) return false; continue; }
        let u = (lo - a) / d, v = (hi - a) / d;
        if (u > v) [u, v] = [v, u];
        t0 = Math.max(t0, u); t1 = Math.min(t1, v);
        if (t0 > t1) return false;
    }
    return true;
}

/** how far either side of the straight line to the sea the shelter test looks, so a building's end fades the surf in */
const SHELTER_FAN = [-20, -10, 0, 10, 20] as const;

/**
 * How much the buildings between you and the nearest sea block the surf, 0..1: 1 on the promenade in front of the
 * shops (and inside them), 0 out in the open or on the shore behind them. A few lines fanned out toward the coast,
 * the share of them a building stops, so walking past a row's end brings the waves back gradually. Up on a roof,
 * nothing's in the way.
 */
export function seaShelter(x: number, y: number, z: number, c: CoastNear): number {
    const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz);
    if (d < 1) return 0;
    // sideways to the line to the sea
    const sx = -dz / d, sz = dx / d;
    let blocked = 0;
    for (const o of SHELTER_FAN) {
        const bx = c.x + sx * o, bz = c.z + sz * o;
        if (SEA_WALLS.some((w) => y < w.h && crossesBox(x, z, bx, bz, w))) blocked++;
    }
    return blocked / SHELTER_FAN.length;
}

/**
 * How leafy it is round (x, z), 0..1: where songbirds (and crickets at night) are. The plaza's gardens and the
 * island's trees are the most; the paved plaza, the road and the promenade a little (birds in the gardens nearby);
 * the sports park and the airfield's concrete less.
 */
export function leafiness(x: number, z: number): number {
    const r = Math.hypot(x - PLAZA.x, z - PLAZA.z);
    if (r < RING.inner) return inGarden(r, x, z) ? 1 : r > 30 ? 0.75 : 0.5;
    if (r < RING.walk + 9) return 0.45;
    if (inRect(x, z, -135, -92, 266, 22)) return 0.2;
    if (inRect(x, z, -50, 250, 140, 360) || inRect(x, z, 156, -36, 306, 282)) return 0.3;
    if (inRect(x, z, OBBY.x0, OBBY.z0, OBBY.x1, OBBY.z1)) return 0.15;
    return 0.85;
}

/** how near the obby's lava pit you are, as a distance (0 over it) */
export function lavaDist(x: number, z: number): number {
    // the pit runs from the cliff's foot to the obby's start pad (build.ts: z 88 to PZ0 = 228)
    const dx = Math.max(OBBY.x0 - x, 0, x - OBBY.x1), dz = Math.max(OBBY.z0 - z, 0, z - 228);
    return Math.hypot(dx, dz);
}

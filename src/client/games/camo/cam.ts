// The third-person camera's boom: how far behind its target it sits, and when it looks through a wall instead of
// zooming right in. No three.js, so it can be unit tested.
//
// Standing against a wall used to pull the camera in to almost nothing. Now the camera only comes in to `minD`;
// past that it stays put on the far side of the wall, and match.ts cuts away (with a clipping plane) everything
// of the map between it and the wall's face, so you keep seeing yourself and the room. The floor is the one thing
// it never goes through. The distance eases in and out so walking along a wall doesn't make it jitter.

/** the first box a ray from the target towards the camera hits: how far, and the axis of the face it went in through (0 x, 1 y, 2 z) */
export interface BoomHit { t: number; ax: number }

/** how far back the camera wants to be (`want`, eased towards) and how far it may be at most right now (`hard`, the floor) */
export interface BoomWant { want: number; hard: number; floor: boolean }

/** a gap kept between the camera and what it stops at */
export const BOOM_GAP = 0.5;

/**
 * cd = the distance the player chose, minD = the closest a wall may pull it in, hit = the first thing behind the
 * target (null = nothing within reach), downward = the camera looks up from below (the ray goes down).
 */
export function boomWant(cd: number, minD: number, hit: BoomHit | null, downward: boolean): BoomWant {
    if (!hit) return { want: cd, hard: Infinity, floor: false };
    if (hit.ax === 1 && downward) return { want: cd, hard: Math.max(0.8, hit.t - 0.4), floor: true };   // the floor (or a table top): never go under it
    return { want: Math.max(Math.min(cd, minD), Math.min(cd, hit.t - BOOM_GAP)), hard: Infinity, floor: false };
}

/** ease the boom from `cur` towards `want` over dt seconds: in fairly quickly, out slowly; never past `hard` */
export function easeBoom(cur: number, w: BoomWant, dt: number): number {
    const rate = w.want < cur ? 9 : 2.5;
    const d = cur + (w.want - cur) * (1 - Math.exp(-rate * dt));
    return Math.min(d, w.hard);
}

/** does the camera at distance d sit beyond the hit, so the map in between has to be cut away? */
export const boomThrough = (d: number, w: BoomWant, hit: BoomHit | null): boolean => !!hit && !w.floor && hit.t < d - 0.05;

// What another player may ask of this game. Every message comes from a peer we can name but not trust: a modified
// client can send anything. These are the limits honest play never comes near (a little over the game's own
// numbers, with room for lag), and token buckets for things that only happen so often.

import { B, BLOCKS, placeable } from './blocks';
import { REACH } from './physics';

/** a block change this far (blocks) from where we last saw the sender is out of reach, lag included */
export const EDIT_REACH = REACH + 5;
/** block changes one person can make: a burst, then each second (creative breaks ~4.5/s, building ~4.5/s) */
export const EDIT_BURST = 48, EDIT_RATE = 16;
/** a hit on a creature from further than this (blocks, from where we last saw them) is refused */
export const HIT_REACH = 8;
/** hits one person can land: a burst, then each second (the game's own cooldown allows 2.5/s) */
export const HIT_BURST = 6, HIT_RATE = 4;
/** the hardest one hit can be: a wobblite sword */
export const MAX_HIT = 8;
/** someone can ask for the whole world again this often (ms): it's the biggest thing we send */
export const HI_GAP = 3000;
/** the fastest anyone crosses the ground (blocks/s): sprint-flying is 19.8 */
export const MAX_RUN = 22;
/** the fastest anyone goes up or down (blocks/s): a fall tops out at 50 */
export const MAX_CLIMB = 52;
/** the most movement (blocks) one position may make at once: the budget a quarter second of top speed refills,
 *  a little more, which covers states that arrive bunched */
export const MOVE_SLACK = 3, RUN_CAP = MAX_RUN / 4 + MOVE_SLACK, CLIMB_CAP = MAX_CLIMB / 4 + MOVE_SLACK;
/** position states one person can send: a burst, then each second (an honest game sends 20) */
export const STATE_BURST = 20, STATE_RATE = 30;
/** after an impossible move, that player's edits and hits are refused for this long (ms) */
export const JUMP_BAN = 2000;

/**
 * Where each player says they are, checked against how fast anyone can move. We only have their word for their
 * position, so a client that claims to be next to every block it touches is stopped here: a jump across the island
 * is seen, and for a moment after it nothing they send counts. (Waking up at home is a real jump: the same short
 * pause, which nobody notices.) Each player has a budget of distance that refills at top speed and holds only a
 * quarter second's worth, so lots of small steps sent quickly add up to no more than one honest run.
 * Times are our own clock (ms), so a sender can't stretch them.
 */
export class MoveGuard {
    private last = new Map<string, { t: number; x: number; y: number; z: number; run: number; climb: number }>();
    private jumpAt = new Map<string, number>();

    /** player `id` reported standing at x,y,z; it arrived at my time `now` */
    seen(id: string, now: number, x: number, y: number, z: number): void {
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
        const p = this.last.get(id);
        if (!p) { this.last.set(id, { t: now, x, y, z, run: RUN_CAP, climb: CLIMB_CAP }); return; }
        const dt = Math.max(0, now - p.t) / 1000;
        p.run = Math.min(RUN_CAP, p.run + MAX_RUN * dt); p.climb = Math.min(CLIMB_CAP, p.climb + MAX_CLIMB * dt);
        const run = Math.hypot(x - p.x, z - p.z), climb = Math.abs(y - p.y);
        if (run > p.run || climb > p.climb) {
            // too far: they start again from here with a full budget once the pause is over
            this.jumpAt.set(id, now); p.run = RUN_CAP; p.climb = CLIMB_CAP;
        } else { p.run -= run; p.climb -= climb; }
        p.t = now; p.x = x; p.y = y; p.z = z;
    }

    /** may what player `id` sent at `now` count? (never before we've seen where they are) */
    settled(id: string, now: number): boolean {
        if (!this.last.has(id)) return false;
        const j = this.jumpAt.get(id);
        return j === undefined || now - j >= JUMP_BAN;
    }

    /** they left */
    drop(id: string): void { this.last.delete(id); this.jumpAt.delete(id); }
}

/** token buckets by key: `take` says whether one more is allowed now */
export class Buckets {
    private m = new Map<string, { n: number; t: number }>();
    constructor(private cap: number, private perSec: number) {}
    take(key: string, now: number, n = 1): boolean {
        let b = this.m.get(key);
        if (!b) { b = { n: this.cap, t: now }; this.m.set(key, b); }
        b.n = Math.min(this.cap, b.n + Math.max(0, now - b.t) / 1000 * this.perSec); b.t = now;
        if (b.n < n) return false;
        b.n -= n;
        return true;
    }
}

/** may a player standing at `at` turn cell (i, j, k), now holding `was`, into `id`? */
export function editOk(at: { x: number; y: number; z: number } | null, i: number, j: number, k: number, was: number, id: number): boolean {
    if (!at) return false;
    if (was === B.CORE || id === B.CORE || id === B.WATER) return false;
    if (id && !placeable(id) && BLOCKS[id]?.shape !== 'plant') return false;
    // breaking water is a no-op; building only into air, water or plants
    if (id && was && was !== B.WATER && BLOCKS[was]?.shape !== 'plant') return false;
    return Math.hypot(i + 0.5 - at.x, j + 0.5 - (at.y + 1.6), k + 0.5 - at.z) <= EDIT_REACH;
}

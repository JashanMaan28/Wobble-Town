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

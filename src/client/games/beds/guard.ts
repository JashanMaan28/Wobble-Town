// What another game may ask of this one. Every message comes from a peer we can name but not trust: a modified
// client can send anything. These are the limits honest play never comes near (a little over the game's own
// numbers, with room for lag), and a token bucket for things that only happen so often.

import { HIT_REACH, REACH, RESPAWN } from './constants';
import { SWORD_DMG } from './rules';

/** the most one hit from another game can do, by kind; only melee and arrows ever travel ('h') */
export const PEER_HIT = {
    /** a diamond sword with Sharp Blades, falling (a critical); the bonk stick pushes hardest */
    melee: { d: (SWORD_DMG[SWORD_DMG.length - 1]! + 1) * 1.5, kb: 17, up: 8.5 },
    /** a full draw */
    arrow: { d: 7, kb: 3, up: 3.5 },
} as const;
/** how far apart (blocks) an attacker and the one they hit can be on the target's screen: reach plus lag and knockback */
export const PEER_MELEE = HIT_REACH + 8.5;
/** an arrow that hits you is one of theirs, in flight somewhere near you on your screen (yours runs behind theirs) */
export const PEER_ARROW = 20;
/** the fastest each projectile is thrown (blocks a second), with a little room for rounding */
export const PROJ_V = { arrow: (18 + 34) * 1.02 + 0.5, fire: 17 * 1.02 + 0.5, pearl: 26 * 1.02 + 0.5 } as const;
/** a projectile or TNT starts this close to whoever threw or placed it (as we last saw them) */
export const PEER_FROM = 16;
/** live projectiles and TNT one character can have at once (a bow spammed with 64 arrows stays well under) */
export const MAX_PROJ = 96, MAX_TNT = 12;
/** the sim: a block change this far (blocks) from the asker's eye is out of reach, lag included */
export const BQ_REACH = REACH + 4.5;
/** the sim: block changes a person can ask for, as a burst and then each second (placing ~6/s, mining ~5/s) */
export const BQ_BURST = 24, BQ_RATE = 15;
/** a character that died can't be back sooner than this (ms): the respawn time less room for jitter */
export const RESPAWN_GATE = (RESPAWN - 1.5) * 1000;
/** a kill counts for whoever hurt them in this long (ms; the game's own window is 12 s) */
export const HIT_WINDOW = 15000;
/** an explosion's broken blocks reach the sim this soon after the explosion (ms) */
export const BLAST_WINDOW = 3000;

/** token buckets by key: `take` says whether one more is allowed now */
export class Buckets {
    private m = new Map<string | number, { n: number; t: number }>();
    constructor(private cap: number, private perSec: number) {}
    take(key: string | number, now: number, n = 1): boolean {
        let b = this.m.get(key);
        if (!b) { b = { n: this.cap, t: now }; this.m.set(key, b); }
        b.n = Math.min(this.cap, b.n + Math.max(0, now - b.t) / 1000 * this.perSec); b.t = now;
        if (b.n < n) return false;
        b.n -= n;
        return true;
    }
}

/** a finite number from the network, kept inside [lo, hi] */
export const clampNum = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

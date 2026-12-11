// What other games send can't be trusted (anyone can run a modified client), so the messages that change a fighter
// this game runs go through here first: every number is clamped to what a real move can do, and how often a peer
// may hit, push, cast or be knocked out is held to what the game itself allows. Honest games never get near the
// limits. sim.ts uses these in `got`.

import * as THREE from 'three';
import type { Json } from '../../../shared/protocol';
import type { HitSpec } from './model';

/**
 * The biggest value of each hit number any real move uses (champs.ts and the punch combo in sim.ts; brawl.test.ts
 * scans those files so this stays in step). Admin "mega hits" go past these, so across the network they're cut back.
 */
export const HIT_MAX = { dmg: 28, kb: 30, g: 0.75, ang: 1.4, stun: 0.7, freeze: 1.15, slow: 1.6, pull: 2.6 } as const;
/** the hardest push a move gives (Tornado: about 66 sideways) and its longest stun */
export const PUSH_MAX_V = 70, PUSH_MAX_STUN = 0.35;
/**
 * How far apart (as this screen sees them) an attacker and its target can be for a hit or push to count: the
 * longest shot (a fireball, about 110) plus how far the attacker can move while it flies, plus lag.
 */
export const NET_REACH = 180;
/** Storm Call hits everyone on the stage: for this long after an ultimate, any distance counts (ms) */
export const ULT_FAR_MS = 5000;
/** an ultimate can't come back sooner than this (it locks its own meter for 4.5 s) (ms) */
export const ULT_GAP_MS = 4000;
/** cooldowns may look this much shorter across the network (a late message, then one on time) (ms) */
export const CD_SLACK_MS = 600;
/** a fighter is knocked out at most once this often (respawning alone takes 2.2 s) (ms) */
export const KO_GAP_MS = 2000;

/** a finite number from the wire, clamped; anything else is `d` */
export const fin = (v: Json | undefined, lo: number, hi: number, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** a hit's numbers from the wire: only the known keys, each clamped to what a real move does */
export function specIn(s: Record<string, Json>): HitSpec {
    const out: HitSpec = { dmg: fin(s.dmg, 0, HIT_MAX.dmg) };
    for (const k of ['kb', 'g', 'ang', 'stun', 'freeze', 'slow', 'pull'] as const) if (s[k] !== undefined) out[k] = fin(s[k], 0, HIT_MAX[k]);
    if (s.unblock !== undefined) out.unblock = s.unblock === true;
    return out;
}

/** a flat push direction from the wire ([x, z]), as a unit vector; null when there's none */
export function dirIn(d: Json | undefined): THREE.Vector3 | null {
    if (!Array.isArray(d)) return null;
    const x = fin(d[0], -1, 1), z = fin(d[1], -1, 1), l = Math.hypot(x, z);
    return l > 1e-4 ? new THREE.Vector3(x / l, 0, z / l) : null;
}

/** a velocity from the wire, no longer than `max` */
export function vecIn(v: Json | undefined, max: number): THREE.Vector3 {
    const a = Array.isArray(v) ? v : [];
    const out = new THREE.Vector3(fin(a[0], -max, max), fin(a[1], -max, max), fin(a[2], -max, max));
    if (out.length() > max) out.setLength(max);
    return out;
}

/** an angle from the wire, wrapped to -π..π (0 if it isn't a number) */
export const angIn = (v: Json | undefined): number => { const a = fin(v, -1e6, 1e6); return Math.atan2(Math.sin(a), Math.cos(a)); };

export const finiteVec = (v: { x: number; y: number; z: number }): boolean => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

/** a token bucket per key: `cap` at once, refilling `perSec` a second (clock in ms) */
export class Bucket {
    private m = new Map<string, { n: number; t: number }>();
    constructor(readonly cap: number, readonly perSec: number) {}
    take(key: string, now: number): boolean {
        let b = this.m.get(key);
        if (!b) { b = { n: this.cap, t: now }; this.m.set(key, b); }
        b.n = Math.min(this.cap, b.n + Math.max(0, now - b.t) / 1000 * this.perSec); b.t = now;
        if (b.n < 1) return false;
        b.n -= 1;
        return true;
    }
}

/** how often peers may do things to the fighters this game runs (one per match) */
export class BrawlGate {
    /** hits from one attacker on one target: multi-hit ultimates and the punch combo stay well under this */
    private hits = new Bucket(12, 12);
    /** pushes: the sender sends at most one every 80 ms per target */
    private pushes = new Bucket(8, 15);
    /** moves replayed from one fighter (each makes effects and timers here) */
    private moves = new Bucket(8, 8);
    private fxs = new Bucket(8, 8);
    private lastMove = new Map<string, number>();
    private lastUlt = new Map<number, number>();
    private lastKo = new Map<number, number>();

    hit(a: number, t: number, now: number): boolean { return this.hits.take(`${a}>${t}`, now); }
    push(a: number, t: number, now: number): boolean { return this.pushes.take(`${a}>${t}`, now); }
    fx(i: number, now: number): boolean { return this.fxs.take(String(i), now); }

    /** fighter i used move n (0-3 abilities with cooldown `cd` s, 4 the ultimate, 5 a punch): is that possible yet? */
    move(i: number, n: number, cd: number, now: number): boolean {
        if (n === 4) {
            const last = this.lastUlt.get(i);
            if (last !== undefined && now - last < ULT_GAP_MS) return false;
        } else if (n < 4 && cd > 0) {
            const last = this.lastMove.get(`${i}:${n}`);
            if (last !== undefined && now - last < cd * 1000 - CD_SLACK_MS) return false;
        }
        if (!this.moves.take(String(i), now)) return false;
        if (n === 4) this.lastUlt.set(i, now); else if (n < 4) this.lastMove.set(`${i}:${n}`, now);
        return true;
    }

    /** did fighter i fire its ultimate a moment ago (so its hits may land anywhere on the stage)? */
    ultRecent(i: number, now: number): boolean { const t = this.lastUlt.get(i); return t !== undefined && now - t < ULT_FAR_MS; }

    /** fighter i was knocked out: not twice in one life */
    ko(i: number, now: number): boolean {
        const last = this.lastKo.get(i);
        if (last !== undefined && now - last < KO_GAP_MS) return false;
        this.lastKo.set(i, now);
        return true;
    }
}

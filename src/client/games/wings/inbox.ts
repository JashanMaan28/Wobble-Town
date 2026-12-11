// The events other screens send (net.ts has checked their shape), checked again against the match before they
// change anything: anyone can run a modified client. Each one must come from whoever flies the plane it's about
// (a player their own, the sim the bots) and be something that plane could really do: gun hits no faster than the
// guns fire and from within range, missiles on their cooldown and from the plane, a respawn only after the wait,
// rings only flown through by a plane that's there. match.ts hands every event here; the effects it adds itself
// (sounds, catching a late missile up) use what comes back.

import * as THREE from 'three';
import { RING_R, WG_BOOST, WG_BUL_LIFE, WG_BUL_V, WG_FIRE, WG_FLARE_CD, WG_GUN_DMG, WG_MIS_CD, WG_RESPAWN } from './constants';
import type { Plane } from './flight';
import type { WingsMsg } from './net';
import type { Dogfight, Missile } from './rules';

/** a gun hit counts from at most this far (a bullet's flight plus the shooter's own speed, and lag) */
export const GUN_REACH = WG_BUL_V * WG_BUL_LIFE + WG_BOOST * WG_BUL_LIFE + 400;
/** a missile starts this close to the plane that fired it (it's drawn a little behind where it is) */
export const MIS_NEAR = 250;
/** the fastest a missile leaves the plane (boost speed + 60) with some room */
export const MIS_V_MAX = WG_BOOST + 60 + 40;
/** missiles in the air at once: one plane (7 s flights, 5 s apart), everyone */
export const MIS_PER_PLANE = 3, MIS_TOTAL = 64;
/** cooldowns and the respawn wait may look this much shorter across the network (s) */
export const NET_SLACK = 1;
/** a ring counts as flown through by a plane this close to it (where this screen draws the plane) */
export const RING_NEAR = RING_R + 150;

/** a token bucket per key: `cap` at once, refilling `perSec` a second (clock in s) */
export class Bucket {
    private m = new Map<string, { n: number; t: number }>();
    constructor(readonly cap: number, readonly perSec: number) {}
    take(key: string, now: number): boolean {
        let b = this.m.get(key);
        if (!b) { b = { n: this.cap, t: now }; this.m.set(key, b); }
        b.n = Math.min(this.cap, b.n + Math.max(0, now - b.t) * this.perSec); b.t = now;
        if (b.n < 1) return false;
        b.n -= 1;
        return true;
    }
}

export interface InboxCtx {
    /** who runs the bots and the end right now */
    simId(): string;
    /** a wall clock in seconds (not the match's: a tab in the background stops stepping but still gets messages) */
    now(): number;
}

/** what match.ts adds on top: a missile to catch up, a plane whose flares to hear */
export interface InboxOut { missile?: Missile; flare?: Plane }

export class WingsInbox {
    /** gun hits per shooter: the guns fire every WG_FIRE s, each bullet hits once */
    private hits = new Bucket(10, 1.25 / WG_FIRE);
    private flares = new Bucket(2, 1 / WG_FLARE_CD);
    private lastMis = new Map<number, number>();
    private deadAt = new Map<number, number>();

    constructor(readonly R: Dogfight, private c: InboxCtx) {}

    /** does `from` fly plane p (a player their own, the sim the bots)? Only the current sim: a past one has no say. */
    owns(p: Plane, from: string): boolean { return p.human ? p.id === from : from === this.c.simId(); }

    /** may `from` end the match or tell a watcher how it stands? */
    isSim(from: string): boolean { return from === this.c.simId(); }

    event(from: string, m: WingsMsg): InboxOut | null {
        const R = this.R, P = (i: number): Plane | undefined => R.planes[i], now = this.c.now();
        switch (m.k) {
            case 'h': {
                // only gun hits travel this way (a missile's hit is decided by its target's screen)
                const t = P(m.t), by = P(m.by);
                if (!t || !by || by.left || by.local || m.d !== WG_GUN_DMG || !this.owns(by, from) || !R.enemy(by, t)) return null;
                if (by.pos.distanceTo(t.pos) > GUN_REACH || !this.hits.take(String(by.i), now)) return null;
                R.noteHit(t, by.i);
                if (t.local) R.applyDamage(t, m.d, by.i);
                return null;
            }
            case 'x': {
                const e = P(m.i);
                if (!e || e.local || !e.alive || !this.owns(e, from)) return null;
                this.deadAt.set(e.i, now);
                R.onDeath(m.i, m.by, m.p, true);
                return null;
            }
            case 'r': {
                // back in the air only after the real wait (on this screen's own count, or the clock since it went down)
                const e = P(m.i);
                if (!e || e.local || e.alive || e.left || !this.owns(e, from)) return null;
                const d = this.deadAt.get(e.i);
                if (e.respawnT > NET_SLACK && (d === undefined || now - d < WG_RESPAWN - NET_SLACK)) return null;
                R.onRespawn(m.i);
                return null;
            }
            case 'm': {
                const e = P(m.i), t = P(m.t);
                if (!e || e.local || e.left || !t || !this.owns(e, from) || !R.enemy(e, t)) return null;
                // ids are "<plane>:<the firing screen's id>:<n>", so nobody can take another screen's ids
                if (!m.id.startsWith(`${e.i}:${from.slice(0, 8)}:`) || R.missiles.some((x) => x.id === m.id)) return null;
                const last = this.lastMis.get(e.i);
                if (last !== undefined && now - last < WG_MIS_CD - NET_SLACK) return null;
                const p = new THREE.Vector3(...m.p), v = new THREE.Vector3(...m.v);
                if (p.distanceTo(e.pos) > MIS_NEAR || v.length() > MIS_V_MAX) return null;
                if (R.missiles.length >= MIS_TOTAL || R.missiles.filter((x) => x.by === e).length >= MIS_PER_PLANE) return null;
                this.lastMis.set(e.i, now);
                R.noteHit(t, e.i);
                const ms = R.addMissile(m.id, e, t, p, v);
                return ms ? { missile: ms } : null;
            }
            case 'md': { const ms = R.missiles.find((x) => x.id === m.id); if (ms?.t && this.owns(ms.t, from)) R.missileDumb(m.id); return null; }
            case 'mx': { const ms = R.missiles.find((x) => x.id === m.id); if (ms?.t && this.owns(ms.t, from)) R.missileHit(m.id, m.p); return null; }
            case 'fl': {
                const e = P(m.i);
                if (!e || e.local || !this.owns(e, from) || !this.flares.take(String(e.i), now)) return null;
                e.flaresT = 2;
                return { flare: e };
            }
            case 'rg': {
                // a ring is taken by a plane flying through it: one that `from` flies, and that's there
                const r = R.rings[m.r];
                if (r && R.planes.some((p) => !p.local && p.alive && !p.left && this.owns(p, from) && p.pos.distanceTo(r.p) < RING_NEAR)) R.takeRing(m.r);
                return null;
            }
            case 'over': if (this.isSim(from)) R.finish(m.rows, m.sc); return null;
            default: return null;
        }
    }
}

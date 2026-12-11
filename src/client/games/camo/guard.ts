// The sim's check on a seeker's tag. The seeker's own game saw the hit and the sim only has their word for where they
// stand, so it keeps a short track of each player's reported positions: a tag counts only when the seeker's tag
// cooldown is up and they haven't just jumped across the map (moved faster than anyone can, even with the admin's
// double speed). Times are the sim's own clock (ms), so a sender can't stretch them.

import { MISS_CD, TAG_CD } from './constants';

/** the fastest anyone moves across the ground (studs/s): walking is 16, the admin's fast cheat doubles it */
export const MAX_SPEED = 40;
/** how much further (studs) a position may be than MAX_SPEED allows (states arrive bunched, rounding) */
export const MOVE_SLACK = 6;
/** after an impossible move, that seeker can't tag for this long (ms) */
export const JUMP_BAN = 2000;
/** a tag this early (ms) before the cooldown is up still counts (it was sent on time and arrived bunched) */
export const CD_JITTER = 250;
/** positions kept per player */
const KEEP = 8;

interface Pos { t: number; x: number; z: number }

export class TagGuard {
    private tracks = new Map<number, Pos[]>();
    private jumpAt = new Map<number, number>();
    private next = new Map<number, number>();

    /** a new round: everyone was put somewhere new */
    reset(): void { this.tracks.clear(); this.jumpAt.clear(); this.next.clear(); }

    /** player i reported standing at x,z; it arrived at my time `now` */
    seen(i: number, now: number, x: number, z: number): void {
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        let tr = this.tracks.get(i);
        if (!tr) { tr = []; this.tracks.set(i, tr); }
        const prev = tr[tr.length - 1];
        if (prev) {
            const dt = Math.max(0, now - prev.t) / 1000;
            if (Math.hypot(x - prev.x, z - prev.z) > MAX_SPEED * dt + MOVE_SLACK) this.jumpAt.set(i, now);
        }
        tr.push({ t: now, x, z });
        if (tr.length > KEEP) tr.shift();
    }

    /** may seeker i's tag that arrived at `now` count? */
    canTag(i: number, now: number): boolean {
        if (now < (this.next.get(i) ?? -Infinity)) return false;
        const j = this.jumpAt.get(i);
        return j === undefined || now - j >= JUMP_BAN;
    }

    /** seeker i's tag counted: the next one waits the tag cooldown */
    tagged(i: number, now: number): void { this.next.set(i, now + TAG_CD * 1000 - CD_JITTER); }

    /** seeker i missed: the next tag waits the miss cooldown */
    missed(i: number, now: number): void { this.next.set(i, Math.max(this.next.get(i) ?? -Infinity, now + MISS_CD * 1000 - CD_JITTER)); }
}

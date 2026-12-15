// The humanoid controller's physics, ported from the old game: move toward the wished velocity, gravity,
// step up small ledges, stick to stairs going down, bump your head. Pure numbers and a World; no meshes.

import { GRAV, HGT, JUMP, RAD, STEP, WALK } from './constants';
import { circleHits, pushOutOriented, type OrientedSolid } from './oriented';
import type { Solid, World } from './world';

/** what happened during one step (reused every step, read it right after) */
export interface StepEvents {
    jumped: boolean;
    /** landed this step after falling (the downward speed, positive), 0 = didn't land */
    landed: number;
    /** the box landed on this step (checkpoints, the obby finish) */
    touched: Solid | null;
    /** touched a kill box or fell out of the world */
    killed: boolean;
}

export class Body {
    x = 0; y = 0; z = 0;
    vx = 0; vy = 0; vz = 0;
    grounded = true;
    /** the jump that's still going up (so stepping down stairs doesn't eat it) */
    jumped = false;
    /** below this height you die and respawn */
    killY = -60;
    /** admin powers (see state/powers.ts): fly (no gravity; `up` in step() climbs), go through walls, gravity and jump scales */
    fly = false;
    noclip = false;
    gravMul = 1;
    jumpMul = 1;
    /** how well your feet hold (1; ice is much less: you slide on) */
    grip = 1;
    readonly ev: StepEvents = { jumped: false, landed: 0, touched: null, killed: false };
    /** the turned, moving box (a car roof, see oriented.ts) it stood on after the last step, or null */
    support: OrientedSolid | null = null;
    private ql: Solid[] = [];
    private oq: Solid[] = [];

    constructor(public world: World) {}

    set(x: number, y: number, z: number): void { this.x = x; this.y = y; this.z = z; this.vx = this.vy = this.vz = 0; this.support = null; }

    /** out of any turned, moving box that moved into it (to a free spot beside it, else up on top); true when it moved */
    depenetrate(): boolean { return !this.noclip && pushOutOriented(this.world, this, this.oq); }

    /** one fixed step. (wishX, wishZ) is the wanted direction, length 0..1; spd the top speed. `up` (-1..1) climbs or sinks while flying. */
    step(dt: number, wishX: number, wishZ: number, jump: boolean, spd = WALK, up = 0): StepEvents {
        const ev = this.ev;
        ev.jumped = false; ev.landed = 0; ev.touched = null; ev.killed = false;
        const wantX = wishX * spd, wantZ = wishZ * spd, acc = 160 * dt * (this.grounded ? this.grip : 1);
        const dvx = wantX - this.vx, dvz = wantZ - this.vz, dl = Math.hypot(dvx, dvz);
        if (dl > acc) { this.vx += dvx / dl * acc; this.vz += dvz / dl * acc; } else { this.vx = wantX; this.vz = wantZ; }
        if (this.fly) {   // no gravity: ease toward the climb speed
            const want = up * spd, dv = want - this.vy;
            this.vy = Math.abs(dv) > acc ? this.vy + Math.sign(dv) * acc : want;
            if (up > 0) this.grounded = false;
        } else {
            if (jump && this.grounded) { this.vy = JUMP * this.jumpMul; this.grounded = false; this.jumped = true; ev.jumped = true; }
            this.vy = Math.max(-220, this.vy - GRAV * this.gravMul * dt);
        }
        const wasG = this.grounded, fallSpeed = this.vy;
        this.moveX(this.vx * dt);
        this.moveZ(this.vz * dt);
        const OB = this.world.oriented, ob = OB.length > 0 && !this.noclip;
        if (ob) pushOutOriented(this.world, this, this.oq);
        const prevY = this.y;
        this.y += this.vy * dt;
        // vertical
        this.grounded = false;
        const QL = this.world.query(this.x - RAD, this.z - RAD, this.x + RAD, this.z + RAD, this.ql);
        let land: Solid | null = null;
        const r9 = RAD * 0.9;
        if (!this.noclip) for (const s of QL) {
            if (this.x + r9 <= s.x0 || this.x - r9 >= s.x1 || this.z + r9 <= s.z0 || this.z - r9 >= s.z1) continue;
            if (this.vy <= 0 && prevY >= s.y1 - 0.05 && this.y <= s.y1) { if (!land || s.y1 > land.y1) land = s; }
            else if (this.vy > 0 && prevY + HGT <= s.y0 + 0.05 && this.y + HGT > s.y0) { this.y = s.y0 - HGT; this.vy = 0; }
        }
        // the tops and undersides of turned boxes (cars)
        let landO: OrientedSolid | null = null;
        if (ob) for (const o of OB) {
            if (!o.on || !circleHits(o, this.x, this.z, r9)) continue;
            if (this.vy <= 0 && prevY >= o.y1 - 0.05 && this.y <= o.y1) { if (!landO || o.y1 > landO.y1) landO = o; }
            else if (this.vy > 0 && prevY + HGT <= o.y0 + 0.05 && this.y + HGT > o.y0) { this.y = o.y0 - HGT; this.vy = 0; }
        }
        this.support = null;
        const gy = this.world.groundY;
        if (landO && (!land || landO.y1 > land.y1)) { this.y = landO.y1; this.grounded = true; this.support = landO; }
        else if (land) { this.y = land.y1; this.grounded = true; ev.touched = land; }
        else if (gy !== null && this.y <= gy) { this.y = gy; this.grounded = true; }
        // stick to the ground going down steps and curbs
        if (!this.grounded && wasG && this.vy <= 0 && !this.jumped && !this.fly && !this.noclip) {
            let best = gy ?? -Infinity, bestO: OrientedSolid | null = null;
            for (const s of QL) {
                if (this.x + r9 <= s.x0 || this.x - r9 >= s.x1 || this.z + r9 <= s.z0 || this.z - r9 >= s.z1) continue;
                if (s.y1 <= this.y + 0.01 && s.y1 > best) best = s.y1;
            }
            if (ob) for (const o of OB) if (o.on && o.y1 <= this.y + 0.01 && o.y1 > best && circleHits(o, this.x, this.z, r9)) { best = o.y1; bestO = o; }
            if (this.y - best < STEP) { this.y = best; this.grounded = true; this.support = bestO; }
        }
        if (this.grounded) {
            if (!wasG && fallSpeed < -40) ev.landed = -fallSpeed;
            this.vy = 0; this.jumped = false;
        }
        if (this.y < this.killY) ev.killed = true;
        // inside a kill brick?
        if (!this.noclip) for (const s of QL) {
            if (s.kill && this.x > s.x0 - 0.6 && this.x < s.x1 + 0.6 && this.z > s.z0 - 0.6 && this.z < s.z1 + 0.6 && this.y <= s.y1 + 0.15 && this.y + HGT > s.y0) { ev.killed = true; break; }
        }
        return ev;
    }

    private moveX(d: number): void {
        if (!d) return;
        this.x += d;
        if (this.noclip) return;
        const QL = this.world.query(this.x - RAD, this.z - RAD, this.x + RAD, this.z + RAD, this.ql);
        for (const s of QL) {
            if (!this.overlaps(s)) continue;
            if (this.stepUp(s)) continue;
            // only push back what this move pushed in (never teleport out of something you were already inside)
            const pen = d > 0 ? this.x + RAD - s.x0 : s.x1 - (this.x - RAD);
            if (pen > Math.abs(d) + 0.05) continue;
            this.x = d > 0 ? s.x0 - RAD - 0.001 : s.x1 + RAD + 0.001;
            this.vx = 0;
        }
    }

    private moveZ(d: number): void {
        if (!d) return;
        this.z += d;
        if (this.noclip) return;
        const QL = this.world.query(this.x - RAD, this.z - RAD, this.x + RAD, this.z + RAD, this.ql);
        for (const s of QL) {
            if (!this.overlaps(s)) continue;
            if (this.stepUp(s)) continue;
            const pen = d > 0 ? this.z + RAD - s.z0 : s.z1 - (this.z - RAD);
            if (pen > Math.abs(d) + 0.05) continue;
            this.z = d > 0 ? s.z0 - RAD - 0.001 : s.z1 + RAD + 0.001;
            this.vz = 0;
        }
    }

    private overlaps(s: Solid): boolean {
        if (this.y >= s.y1 - 0.02 || this.y + HGT <= s.y0 + 0.02) return false;
        return !(this.x + RAD <= s.x0 || this.x - RAD >= s.x1 || this.z + RAD <= s.z0 || this.z - RAD >= s.z1);
    }

    /** step up onto low things (curbs, stairs) when there's room for your head */
    private stepUp(s: Solid): boolean {
        if (s.y1 - this.y <= STEP && this.vy <= 0.5 && !s.kill && this.headroom(s.y1)) { this.y = s.y1; return true; }
        return false;
    }

    private headroom(y: number): boolean {
        for (const s of this.ql) {
            if (this.x + RAD <= s.x0 || this.x - RAD >= s.x1 || this.z + RAD <= s.z0 || this.z - RAD >= s.z1) continue;
            if (s.y0 < y + HGT && s.y1 > y + 0.05) return false;
        }
        return true;
    }
}

// Moving a hider of any size, and climbing. A small or oddly shaped hider has its own collision box (the engine's
// Body is the normal humanoid), so this is the old game's box physics with the radius and height as arguments.
// Climbing: jump into a wall to grab it, climb up onto the ceiling and walk about upside down, Space lets go.
// Works on the engine's World and Body; no meshes.

import { GRAV, JUMP, STEP, WALK } from '../../engine/constants';
import type { Solid, World } from '../../engine/world';

/** the parts of the engine's Body this moves */
export interface PBody { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean; jumped: boolean }

const QL: Solid[] = [];

/** one fixed step for a box hx x hgt x hz (half widths); returns whether it jumped and how hard it landed */
export function stepBox(b: PBody, world: World, dt: number, wishX: number, wishZ: number, jump: boolean, hx: number, hz: number, hgt: number, spd = WALK): { jumped: boolean; landed: number } {
    const wantX = wishX * spd, wantZ = wishZ * spd, acc = 160 * dt;
    const dvx = wantX - b.vx, dvz = wantZ - b.vz, dl = Math.hypot(dvx, dvz);
    if (dl > acc) { b.vx += dvx / dl * acc; b.vz += dvz / dl * acc; } else { b.vx = wantX; b.vz = wantZ; }
    let jumped = false, landed = 0;
    if (jump && b.grounded) { b.vy = JUMP * 0.92; b.grounded = false; b.jumped = true; jumped = true; }
    b.vy = Math.max(-220, b.vy - GRAV * dt);
    const wasG = b.grounded, fall = b.vy;
    axis(b, world, 'x', b.vx * dt, hx, hz, hgt); axis(b, world, 'z', b.vz * dt, hx, hz, hgt);
    const prevY = b.y; b.y += b.vy * dt;
    b.grounded = false;
    world.query(b.x - hx, b.z - hz, b.x + hx, b.z + hz, QL);
    const ix = hx * 0.9, iz = hz * 0.9, out = (s: Solid) => b.x + ix <= s.x0 || b.x - ix >= s.x1 || b.z + iz <= s.z0 || b.z - iz >= s.z1;
    let land: Solid | null = null;
    for (const s of QL) {
        if (out(s)) continue;
        if (b.vy <= 0 && prevY >= s.y1 - 0.05 && b.y <= s.y1) { if (!land || s.y1 > land.y1) land = s; }
        else if (b.vy > 0 && prevY + hgt <= s.y0 + 0.05 && b.y + hgt > s.y0) { b.y = s.y0 - hgt; b.vy = 0; }
    }
    const gy = world.groundY ?? -Infinity;
    if (land) { b.y = land.y1; b.grounded = true; }
    else if (b.y <= gy) { b.y = gy; b.grounded = true; }
    if (!b.grounded && wasG && b.vy <= 0 && !b.jumped) {
        let best = Math.max(0, gy);
        for (const s of QL) { if (out(s)) continue; if (s.y1 <= b.y + 0.01 && s.y1 > best) best = s.y1; }
        if (b.y - best < STEP) { b.y = best; b.grounded = true; }
    }
    if (b.grounded) { if (!wasG && fall < -40) landed = -fall; b.vy = 0; b.jumped = false; }
    return { jumped, landed };
}

function axis(b: PBody, world: World, ax: 'x' | 'z', d: number, hx: number, hz: number, hgt: number): void {
    if (!d) return;
    if (ax === 'x') b.x += d; else b.z += d;
    world.query(b.x - hx, b.z - hz, b.x + hx, b.z + hz, QL);
    const h = ax === 'x' ? hx : hz;
    for (const s of QL) {
        if (b.y >= s.y1 - 0.02 || b.y + hgt <= s.y0 + 0.02) continue;
        if (b.x + hx <= s.x0 || b.x - hx >= s.x1 || b.z + hz <= s.z0 || b.z - hz >= s.z1) continue;
        if (s.y1 - b.y <= STEP && b.vy <= 0.5 && headroom(b, s.y1, hx, hz, hgt)) { b.y = s.y1; continue; }
        const p = ax === 'x' ? b.x : b.z, lo = ax === 'x' ? s.x0 : s.z0, hi = ax === 'x' ? s.x1 : s.z1;
        const pen = d > 0 ? p + h - lo : hi - (p - h);
        if (pen > Math.abs(d) + 0.05) continue;
        const np = d > 0 ? lo - h - 0.001 : hi + h + 0.001;
        if (ax === 'x') { b.x = np; b.vx = 0; } else { b.z = np; b.vz = 0; }
    }
}

function headroom(b: PBody, y: number, hx: number, hz: number, hgt: number): boolean {
    for (const s of QL) {
        if (b.x + hx <= s.x0 || b.x - hx >= s.x1 || b.z + hz <= s.z0 || b.z - hz >= s.z1) continue;
        if (s.y0 < y + hgt && s.y1 > y + 0.05) return false;
    }
    return true;
}

// ---------- climbing ----------
export type Climb = { m: 'wall'; nx: number; nz: number } | { m: 'ceil'; y: number };

const QB: Solid[] = [];
/** the first solid overlapping a box */
export function boxHit(world: World, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid | null {
    world.query(x0, z0, x1, z1, QB);
    for (const s of QB) if (!(x1 <= s.x0 || x0 >= s.x1 || z1 <= s.z0 || z0 >= s.z1 || y1 <= s.y0 || y0 >= s.y1)) return s;
    return null;
}

export interface ClimbInput { x: number; y: number; jump: boolean }
export interface ClimbHooks { grab?(): void; ceiling?(): void }

/** a climber of radius R and height H in a world (yours: the old game only let you climb, never the bots) */
export class Climber {
    c: Climb | null = null;
    cd = 0;
    jumpHeld = false;
    constructor(private world: World, public R: number, public H: number, private hooks: ClimbHooks = {}) {}

    /** the body (or, upside down, the body hanging below y) overlaps something */
    bodyHit(x: number, y: number, z: number, inverted = false): Solid | null {
        const r = this.R * 0.85, H = this.H;
        return inverted ? boxHit(this.world, x - r, y - H + 0.05, z - r, x + r, y - 0.05, z + r) : boxHit(this.world, x - r, y + 0.05, z - r, x + r, y + H - 0.05, z + r);
    }

    /** is there wall right behind a climber at this spot (toward -n)? */
    wallAt(x: number, y: number, z: number, nx: number, nz: number): Solid | null {
        const px = x - nx * (this.R + 0.2), pz = z - nz * (this.R + 0.2), h = this.H;
        return boxHit(this.world, px - 0.12, y + h * 0.25, pz - 0.12, px + 0.12, y + h * 0.8, pz + 0.12);
    }

    /** in the air, pushing into a wall: grab it */
    tryGrab(b: PBody, wx: number, wz: number): boolean {
        if (this.cd > 0) return false;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            if (wx * dx + wz * dz < 0.5) continue;
            const w = this.wallAt(b.x, b.y, b.z, -dx, -dz); if (!w) continue;
            this.c = { m: 'wall', nx: -dx, nz: -dz };
            if (dx > 0) b.x = w.x0 - this.R - 0.02; else if (dx < 0) b.x = w.x1 + this.R + 0.02;
            if (dz > 0) b.z = w.z0 - this.R - 0.02; else if (dz < 0) b.z = w.z1 + this.R + 0.02;
            b.vx = b.vy = b.vz = 0;
            this.hooks.grab?.();
            return true;
        }
        return false;
    }

    letGo(b: PBody, jump: boolean): void {
        const C = this.c; this.c = null; this.cd = 0.35; b.grounded = false; b.jumped = true;
        if (C && C.m === 'ceil') { b.y = C.y - this.H - 0.05; b.vx = 0; b.vy = -2; b.vz = 0; }
        else if (C && jump) { b.vx = C.nx * 22; b.vy = 32; b.vz = C.nz * 22; }
        else { b.vx = b.vy = b.vz = 0; }
    }

    /** one step on a wall or a ceiling; `yaw` is the camera's (for which way is right); returns the yaw to face, or null to keep it */
    step(b: PBody, dt: number, inp: ClimbInput, camYaw: number, frozen: boolean, myYaw: number): number | null {
        const C = this.c!, v = 11 * dt;
        b.vx = b.vy = b.vz = 0; b.grounded = true;
        if (frozen) return null;
        if (inp.jump && !this.jumpHeld) { this.jumpHeld = true; this.letGo(b, true); return null; }
        if (!inp.jump) this.jumpHeld = false;
        const rx = Math.cos(camYaw), rz = -Math.sin(camYaw), fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
        const R = this.R, H = this.H, r = R * 0.85;
        if (C.m === 'wall') {
            const tx = -C.nz, tz = C.nx, side = inp.x * (rx * tx + rz * tz >= 0 ? 1 : -1);
            const yaw = Math.atan2(-C.nx, -C.nz);
            // along the wall
            if (side) {
                const nx = b.x + tx * side * v, nz = b.z + tz * side * v;
                if (!this.bodyHit(nx, b.y, nz) && this.wallAt(nx, b.y, nz, C.nx, C.nz)) { b.x = nx; b.z = nz; }
            }
            // up and down
            if (inp.y > 0.1) {
                const ny = b.y + v * inp.y;
                const above = boxHit(this.world, b.x - r, b.y + H - 0.05, b.z - r, b.x + r, ny + H + 0.2, b.z + r);
                if (above) {   // something over the head: a ceiling to hang from, or just a ledge in the way
                    const wide = above.x1 - above.x0 > 6 && above.z1 - above.z0 > 6;
                    if (wide) { this.c = { m: 'ceil', y: above.y0 }; b.x += C.nx * 1.2; b.z += C.nz * 1.2; b.y = above.y0; this.hooks.ceiling?.(); return yaw; }
                } else if (this.wallAt(b.x, ny, b.z, C.nx, C.nz)) b.y = ny;
                else {   // over the top of the wall: pull yourself up onto it
                    const top = this.wallAt(b.x, b.y, b.z, C.nx, C.nz);
                    const ty = top ? top.y1 : b.y + 1;
                    const sx = b.x - C.nx * (R + 0.6), sz = b.z - C.nz * (R + 0.6);
                    if (!this.bodyHit(sx, ty + 0.05, sz)) { b.x = sx; b.y = ty + 0.05; b.z = sz; this.c = null; this.cd = 0.3; return yaw; }
                    this.letGo(b, false); return yaw;
                }
            } else if (inp.y < -0.1) {
                const ny = b.y + v * inp.y;
                if (ny <= 0.02 || boxHit(this.world, b.x - r, ny, b.z - r, b.x + r, b.y + 0.05, b.z + r)) { this.c = null; this.cd = 0.3; b.grounded = true; return yaw; }
                if (this.wallAt(b.x, ny, b.z, C.nx, C.nz)) b.y = ny; else { this.letGo(b, false); return yaw; }
            }
            if (!this.wallAt(b.x, b.y, b.z, C.nx, C.nz)) this.letGo(b, false);
            return yaw;
        }
        // hanging from a ceiling, upside down: walk around on it
        let wx = fx * inp.y + rx * inp.x, wz = fz * inp.y + rz * inp.x;
        const l = Math.hypot(wx, wz); if (l > 1) { wx /= l; wz /= l; }
        let yaw: number | null = null;
        if (wx * wx + wz * wz > 0.01) {
            const want = Math.atan2(wx, wz), d = Math.atan2(Math.sin(want - myYaw), Math.cos(want - myYaw));
            yaw = myYaw + d * Math.min(1, dt * 12);
            for (const ax of ['x', 'z'] as const) {
                const nx = b.x + (ax === 'x' ? wx * v : 0), nz = b.z + (ax === 'z' ? wz * v : 0);
                const roof = boxHit(this.world, nx - 0.4, C.y + 0.01, nz - 0.4, nx + 0.4, C.y + 0.3, nz + 0.4);
                if (roof && !this.bodyHit(nx, C.y, nz, true)) { b.x = nx; b.z = nz; }
            }
        }
        b.y = C.y;
        if (!boxHit(this.world, b.x - 0.4, C.y + 0.01, b.z - 0.4, b.x + 0.4, C.y + 0.3, b.z + 0.4)) this.letGo(b, false);
        return yaw;
    }
}

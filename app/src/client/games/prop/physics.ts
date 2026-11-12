// Moving as a prop: like the humanoid controller (engine/body.ts), but the box is the prop's footprint and height.
// Plus "is there room for this prop here?" for turning into one. Ported from the old game.

import type { Body } from '../../engine/body';
import { GRAV, JUMP, STEP } from '../../engine/constants';
import type { Solid, World } from '../../engine/world';

const QL: Solid[] = [];

/** one fixed step of a prop with half sizes hx, hz and height hgt; returns true when it jumped */
export function propStep(b: Body, world: World, dt: number, wishX: number, wishZ: number, jump: boolean, hx: number, hz: number, hgt: number, spd: number): { jumped: boolean; landed: number } {
    const wantX = wishX * spd, wantZ = wishZ * spd, acc = 160 * dt;
    const dvx = wantX - b.vx, dvz = wantZ - b.vz, dl = Math.hypot(dvx, dvz);
    if (dl > acc) { b.vx += dvx / dl * acc; b.vz += dvz / dl * acc; } else { b.vx = wantX; b.vz = wantZ; }
    let jumped = false, landed = 0;
    if (jump && b.grounded) { b.vy = JUMP * 0.92; b.grounded = false; b.jumped = true; jumped = true; }
    b.vy = Math.max(-220, b.vy - GRAV * dt);
    const wasG = b.grounded, fall = b.vy;
    axis(b, world, 'x', b.vx * dt, hx, hz, hgt);
    axis(b, world, 'z', b.vz * dt, hx, hz, hgt);
    const prevY = b.y; b.y += b.vy * dt;
    b.grounded = false;
    world.query(b.x - hx, b.z - hz, b.x + hx, b.z + hz, QL);
    const ix = hx * 0.9, iz = hz * 0.9;
    const out = (s: Solid) => b.x + ix <= s.x0 || b.x - ix >= s.x1 || b.z + iz <= s.z0 || b.z - iz >= s.z1;
    let land: Solid | null = null;
    for (const s of QL) {
        if (out(s)) continue;
        if (b.vy <= 0 && prevY >= s.y1 - 0.05 && b.y <= s.y1) { if (!land || s.y1 > land.y1) land = s; }
        else if (b.vy > 0 && prevY + hgt <= s.y0 + 0.05 && b.y + hgt > s.y0) { b.y = s.y0 - hgt; b.vy = 0; }
    }
    if (land) { b.y = land.y1; b.grounded = true; }
    else if (b.y <= 0) { b.y = 0; b.grounded = true; }
    if (!b.grounded && wasG && b.vy <= 0 && !b.jumped) {
        let best = 0;
        for (const s of QL) { if (out(s)) continue; if (s.y1 <= b.y + 0.01 && s.y1 > best) best = s.y1; }
        if (b.y - best < STEP) { b.y = best; b.grounded = true; }
    }
    if (b.grounded) { if (!wasG && fall < -40) landed = -fall; b.vy = 0; b.jumped = false; }
    return { jumped, landed };
}

function axis(b: Body, world: World, ax: 'x' | 'z', d: number, hx: number, hz: number, hgt: number): void {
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

function headroom(b: Body, y: number, hx: number, hz: number, hgt: number): boolean {
    for (const s of QL) {
        if (b.x + hx <= s.x0 || b.x - hx >= s.x1 || b.z + hz <= s.z0 || b.z - hz >= s.z1) continue;
        if (s.y0 < y + hgt && s.y1 > y + 0.05) return false;
    }
    return true;
}

const FQ: Solid[] = [];
/** is there room for a box of half sizes hx, hz and height hgt standing at (x, y, z)? */
export function fits(world: World, x: number, y: number, z: number, hx: number, hz: number, hgt: number): boolean {
    world.query(x - hx, z - hz, x + hx, z + hz, FQ);
    for (const s of FQ) {
        if (x + hx <= s.x0 || x - hx >= s.x1 || z + hz <= s.z0 || z - hz >= s.z1) continue;
        if (s.y0 < y + hgt - 0.05 && s.y1 > y + 0.3) return false;
    }
    return true;
}

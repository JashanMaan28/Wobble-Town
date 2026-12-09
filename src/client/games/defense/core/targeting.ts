// Who a unit shoots at, and who else its attack reaches.

import type { Shape } from './defs';
import { curveWorld, distToCurve } from './curve';
import type { Enemy, Placed, State } from './state';

/** a unit hits flyers only if it stands on a hill or is Hybrid */
export const canHit = (u: Placed, e: Enemy): boolean => !e.dead && e.hp > 0 && (!e.flying || u.stats.hybrid);

const d2 = (ax: number, az: number, bx: number, bz: number): number => (ax - bx) ** 2 + (az - bz) ** 2;

export const inRange = (u: Placed, e: Enemy): boolean => d2(u.x, u.z, e.x, e.z) <= u.stats.range * u.stats.range;

/** how far it still has to go to the gate: "first" is the one with least left */
const left = (s: State, e: Enemy): number => s.paths[e.path]!.length - e.dist;

/** the enemies this unit could aim at, best first by its targeting mode */
export function candidates(s: State, u: Placed): Enemy[] {
    const out: Enemy[] = [];
    for (const e of s.enemies) if (canHit(u, e) && inRange(u, e)) out.push(e);
    if (out.length < 2) return out;
    switch (u.mode) {
        case 'first': out.sort((a, b) => left(s, a) - left(s, b)); break;
        case 'last': out.sort((a, b) => left(s, b) - left(s, a)); break;
        case 'strongest': out.sort((a, b) => b.hp - a.hp || left(s, a) - left(s, b)); break;
        case 'weakest': out.sort((a, b) => a.hp - b.hp || left(s, a) - left(s, b)); break;
        case 'closest': out.sort((a, b) => d2(u.x, u.z, a.x, a.z) - d2(u.x, u.z, b.x, b.z)); break;
    }
    return out;
}

/** everything an attack aimed at `t` reaches (the target first) */
export function reached(s: State, u: Placed, t: Enemy, shape: Shape): Enemy[] {
    const out: Enemy[] = [t];
    if (shape.kind === 'single') return out;
    const r = u.stats.range, r2 = r * r;
    const dx = t.x - u.x, dz = t.z - u.z, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
    const arc = shape.kind === 'curve' ? curveWorld(shape, r, u.x, u.z, t.x, t.z) : null;
    const cosHalf = shape.kind === 'cone' ? Math.cos((shape.angle * Math.PI) / 360) : 0;
    for (const e of s.enemies) {
        if (e === t || !canHit(u, e)) continue;
        switch (shape.kind) {
            case 'circle':
                if (d2(e.x, e.z, t.x, t.z) <= shape.radius * shape.radius) out.push(e);
                break;
            case 'full':
                if (d2(e.x, e.z, u.x, u.z) <= r2) out.push(e);
                break;
            case 'cone': {
                const ex = e.x - u.x, ez = e.z - u.z, el = Math.hypot(ex, ez);
                if (el <= r && el > 0 && (ex * ux + ez * uz) / el >= cosHalf) out.push(e);
                break;
            }
            case 'curve':
                if (arc && d2(e.x, e.z, u.x, u.z) <= r2 && distToCurve(arc, e.x, e.z) <= shape.width) out.push(e);
                break;
            case 'line': {
                const ex = e.x - u.x, ez = e.z - u.z, along = ex * ux + ez * uz;
                if (along >= 0 && along <= r && Math.abs(ex * uz - ez * ux) <= shape.width) out.push(e);
                break;
            }
        }
    }
    return out;
}

/** the nearest enemies to (x, z) within `radius`, not counting `not` (for arcs) */
export function nearest(s: State, x: number, z: number, radius: number, n: number, not: Enemy): Enemy[] {
    const out: { e: Enemy; d: number }[] = [];
    for (const e of s.enemies) {
        if (e === not || e.dead) continue;
        const d = d2(x, z, e.x, e.z);
        if (d <= radius * radius) out.push({ e, d });
    }
    out.sort((a, b) => a.d - b.d);
    return out.slice(0, n).map((o) => o.e);
}

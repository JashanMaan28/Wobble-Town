// Bots (the sim flies them; the old wgBotThink): pick the nearest enemy (whoever shot you last counts as half as
// far), lead them, keep away from the ground and the edge, throttle to stay at a fighting distance, fire bursts when
// the nose is on them, a missile once locked, and flares when one is coming.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import { WG_BUL_V, WG_R } from './constants';
import { fwd, type Plane } from './flight';
import type { Dogfight } from './rules';

const V3 = THREE.Vector3;

/** what a bot wants this step, worked out before it flies (exported for tests) */
export interface BotPlan { turn: number; pitch: number; thr: number; boost: boolean; danger: boolean; want: THREE.Vector3; dist: number }

export function botPlan(w: Dogfight, e: Plane, dt: number): BotPlan {
    const D = w.diff, B = e.bot, R = w.rnd;
    B.t -= dt;
    if (B.t <= 0 || !B.target || !B.target.alive || B.target.left) {
        B.t = D.react + R() * 0.5;
        let best: Plane | null = null, bd = 1e9;
        for (const o of w.planes) { if (!o.alive || o.left || !w.enemy(e, o)) continue; let d = o.pos.distanceTo(e.pos); if (o.i === e.lastHitBy) d *= 0.5; if (d < bd) { bd = d; best = o; } }
        B.target = best;
    }
    const t = B.target;
    let want: THREE.Vector3;
    if (t) { const tt = t.pos.distanceTo(e.pos) / WG_BUL_V; want = t.pos.clone().addScaledVector(t.vel, tt).sub(e.pos); }
    else want = new V3(-e.pos.x, 0, -e.pos.z);
    // stay away from the ground and the edge: look ahead along where the plane is really going
    let danger = false;
    for (const k of [0.6, 1.2, 2, 3]) {
        const p = e.pos.clone().addScaledVector(e.vel, k), g = w.height(p.x, p.z);
        if (p.y < g + 90 + e.speed * 0.25) { danger = true; break; }
    }
    if (e.pos.y < w.height(e.pos.x, e.pos.z) + 110) danger = true;
    if (Math.hypot(e.pos.x, e.pos.z) > WG_R * 0.88) want = new V3(-e.pos.x, 0, -e.pos.z);
    if (want.y < 0) want.y *= 0.6;   // don't dive straight at someone
    const wy = Math.atan2(want.x, want.z), wp = clamp(Math.atan2(want.y, Math.hypot(want.x, want.z)), -0.6, 0.9);
    const dy = Math.atan2(Math.sin(wy - e.yaw), Math.cos(wy - e.yaw));
    let turn = clamp(-dy * 2.2, -1, 1) * D.turn, pitch = clamp((wp - e.pitch) * 2.2, -1, 1) * D.turn;
    if (danger) {   // pull up, and turn toward whichever side has lower ground; everything else can wait
        const side = (sgn: number) => { const a = e.yaw + sgn * 0.7; return w.height(e.pos.x + Math.sin(a) * e.speed * 1.5, e.pos.z + Math.cos(a) * e.speed * 1.5); };
        pitch = 1.5; turn = side(1) < side(-1) ? -1 : 1;
    }
    const dist = t ? t.pos.distanceTo(e.pos) : 9999;
    return { turn, pitch, thr: danger ? -1 : dist > 700 ? 1 : dist < 250 ? -1 : 0, boost: !danger && dist > 900 && e.boost > 0.4, danger, want, dist };
}

/** a bot's whole step: plan, fly, then guns, missile and flares */
export function botThink(w: Dogfight, e: Plane, dt: number): void {
    const D = w.diff, B = e.bot, R = w.rnd;
    const P = botPlan(w, e, dt);
    w.flyPlane(e, dt, P.turn, P.pitch, P.thr, P.boost);
    if (!e.alive) return;
    const t = B.target, f = fwd(e.yaw, e.pitch);
    // guns in bursts when the nose is on them
    const aligned = !!t && P.want.clone().normalize().dot(f) > Math.cos(0.09) && P.dist < 950;
    if (aligned && R() < D.fire * 0.08) B.burst = 0.6 + R() * 0.8;
    B.burst -= dt; e.firing = B.burst > 0 && !e.overheat;
    // missiles once locked; flares when one is coming
    if (e.lockC && e.lockT >= 1 && e.misCd <= 0 && R() < 0.02 + D.fire * 0.03) w.fireMissile(e);
    if (e.flareCd <= 0 && w.incoming(e, 450) && R() < D.flare * 0.2) w.flares(e);
}

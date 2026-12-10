// How a bot drives: aim at a point ahead on its lane, change lanes now and then, dodge oil and karts just
// ahead, keep off rough patches when there's a clean line past them, lift for tight bends, drift through the big
// ones, and use items when they'd help. Lanes scale with the road's width, so narrow tracks keep them on it.
// Only the screen that simulates bots runs this (the sim, or you alone).

import { clamp, lerp } from '../../engine/math';
import type { KartInput, Race, Racer } from './race';
import { wrap } from './track';

export function botInput(race: Race, k: Racer, dt: number): KartInput {
    const T = race.track, R = race.racers;
    const spd = Math.max(12, k.speed);
    const ahead = Math.round((spd * 0.45 + 12) / T.seg), ti = wrap(k.idx + ahead), tp = T.p[ti], tr = T.r[ti];
    // how far either side of the middle a bot may drive here (the old tracks: 11, as before)
    const room = Math.max(1.5, Math.min(T.rw[k.idx], T.rw[ti]) - 7);
    k.laneT -= dt;
    if (k.laneT <= 0) { k.laneT = 2 + Math.random() * 4; k.laneTarget = (Math.random() - 0.5) * 2 * room; }
    // a rough patch coming up: aim for the clean side, if there is one (a car built for the rough doesn't mind)
    if (k.stats.offroad < 0.5) for (const pt of T.patches) {
        const di = wrap(pt.i0 - k.idx);
        if (di * T.seg > 90 && wrap(k.idx - pt.i0) >= pt.n) continue;
        const rw = T.rw[wrap(pt.i0)], a = pt.l0 * rw, b = pt.l1 * rw;
        if (k.laneTarget < a - 2.5 || k.laneTarget > b + 2.5) continue;
        const left = a - 3, right = b + 3;
        if (left > -rw + 2) k.laneTarget = Math.max(-rw + 3, Math.min(left, (left - rw) / 2));
        else if (right < rw - 2) k.laneTarget = Math.min(rw - 3, Math.max(right, (right + rw) / 2));
    }
    for (const o of race.oils) {
        const di = wrap(o.idx - k.idx);
        if (di > 0 && di * T.seg < 70) { const ol = T.lateral(o.p, o.idx); if (Math.abs(ol - k.laneTarget) < 5) k.laneTarget = ol + (ol > 0 ? -9 : 9); }
    }
    // pass karts just ahead instead of rear-ending them
    for (const o of R) { if (o === k || o.left) continue; const dp = o.progress - k.progress; if (dp > 2 && dp < 14 && Math.abs(o.lat - k.lane) < 5) k.laneTarget = o.lat + (o.lat > 0 ? -9 : 9); }
    k.laneTarget = clamp(k.laneTarget, -T.rw[ti] + 3, T.rw[ti] - 3);
    k.lane = lerp(k.lane, k.laneTarget, Math.min(1, dt * 1.0));
    const tx = tp.x + tr.x * k.lane, tz = tp.z + tr.z * k.lane;
    const want = Math.atan2(tx - k.pos.x, tz - k.pos.z), d = Math.atan2(Math.sin(want - k.h), Math.cos(want - k.h));
    let steer = clamp(-d * 2.4, -1, 1);
    const c = T.curve(k.idx, 20, 80);
    let drift = k.drifting, driftDown = false, brake = Math.abs(d) > 1.1 && k.speed > 30;
    // too fast for the bend coming up? lift and brake a little
    const bend = Math.abs(T.curve(k.idx, 10, 70));
    const maxV = bend > 0.05 ? (60 / bend) * 1.95 * Math.sqrt(race.mult) * (k.drifting ? 1.3 : 1) * k.stats.handling : 1e9;
    if (k.speed > maxV * 1.12 && !k.boostT) brake = true;
    if (!k.drifting && Math.abs(c) > 0.5 && k.speed > 34 && Math.random() < dt * 4) { drift = true; driftDown = true; steer = Math.sign(c); }
    if (k.drifting && (Math.abs(T.curve(k.idx, 6, 45)) < 0.15 || k.charge > (k.maxCharge || 1.8))) drift = false;
    let use = false;
    if (k.item) {
        const sk = k.itemSkill || 0.8;
        if (k.item === 'turbo') use = bend < 0.2 && Math.random() < dt * 2 * sk;
        else if (k.item === 'shield') use = true;
        else if (k.item === 'orb') use = R.some((o) => o !== k && !o.left && o.progress > k.progress && o.progress - k.progress < 110 && Math.abs(Math.atan2(Math.sin(Math.atan2(o.pos.x - k.pos.x, o.pos.z - k.pos.z) - k.h), Math.cos(Math.atan2(o.pos.x - k.pos.x, o.pos.z - k.pos.z) - k.h))) < 0.2) && Math.random() < dt * 3 * sk;
        else if (k.item === 'oil') use = R.some((o) => o !== k && !o.left && k.progress > o.progress && k.progress - o.progress < 50) && Math.random() < dt * 2 * sk;
        if (k.itemHeld > 9) use = true;
    }
    return { gas: !brake, brake, steer, drift, driftDown, use };
}

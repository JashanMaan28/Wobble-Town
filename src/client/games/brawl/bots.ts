// How the bots fight (the old game's AI, unchanged): pick a target, keep fighting distance and circle, punch up
// close, use powers in their range, block when someone close winds up, chase launched enemies but never off the
// edge, and when knocked off the stage, jump, use their recovery move and dash back.

import * as THREE from 'three';
import { airDashCost, airJumpCost } from './rules';
import { edgeDist, home, platUnder } from './stagedata';
import { chest, flat } from './geom';
import type { Fighter, Inp } from './model';
import type { Brawl } from './sim';

const V = THREE.Vector3;

export function botInput(B: Brawl, f: Fighter, dt: number): Inp {
    const A = f.ai, I: Inp = { wish: new V(), jump: false, dash: false, m1: false, ab: -1, ult: false, block: false, sprint: false, aim: () => B.aimAt(f, A.tgt, (1 - f.skill) * 0.5) };
    if (B.phase !== 'fight' || f.stun > 0 || f.freezeT > 0) return I;
    A.t -= dt; A.blockT -= dt; A.wander -= dt;
    const en = B.enemies(f);
    if (A.t <= 0 || !A.tgt || A.tgt.dead) {
        A.t = 0.8 + Math.random() * 1.2; let bs = 1e9; A.tgt = null;
        for (const o of en) { const s = o.pos.distanceTo(f.pos) - o.pct * 0.06 * f.skill + (o === A.tgt ? -8 : 0) + (o.me ? -2 : 0) + Math.random() * 6; if (s < bs) { bs = s; A.tgt = o; } }
        A.strafe = Math.random() < 0.5 ? -1 : 1;
    }
    // off the stage: get back!
    const H = home(B.S, f.pos.x, f.pos.y, f.pos.z), onStage = H && H.hd < 0.5 && f.pos.y > H.P.top - 1;
    if (!onStage && H) {
        const to = new V(H.cx - f.pos.x, 0, H.cz - f.pos.z).normalize(); I.wish.copy(to); A.face = to;
        const below = f.pos.y < H.P.top + 4;
        if (f.vel.y < 6 && below) {
            if (!f.ground && f.jumpCD <= 0 && f.en >= airJumpCost(f.jumps) && (f.jumps < 2 || f.pos.y < H.P.top - 2)) I.jump = true;
            else if (f.cds[f.C.rec] <= 0 && Math.random() < 0.5 + f.skill * 0.5) {
                I.ab = f.C.rec;
                const tgtP = new V(H.cx, H.P.top + 8, H.cz);
                I.aim = () => { const from = chest(f, 3), d = tgtP.clone().sub(from).normalize(); return { dir: d, flat: flat(d), tgt: null, point: new V(H.cx, H.P.top, H.cz) }; };
            } else if (f.dashCD <= 0 && f.en >= airDashCost(f.ground, f.airDashes) + 10 && Math.hypot(H.cx - f.pos.x, H.cz - f.pos.z) > 20) I.dash = true;
        }
        return I;
    }
    const T = A.tgt;
    if (!T) { const a = A.wander; I.wish.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.4); return I; }
    const v = T.pos.clone().sub(f.pos), d = Math.hypot(v.x, v.z), dy = T.pos.y - f.pos.y, dirT = flat(v);
    A.face = dirT;
    // keep fighting distance and circle a bit
    const want = f.C.speed > 24 || T.pct > 80 ? 2.6 : 3.2;
    if (d > want) I.wish.copy(dirT); else if (d < want - 1.2) I.wish.copy(dirT).negate().multiplyScalar(0.5);
    I.wish.add(new V(-dirT.z, 0, dirT.x).multiplyScalar(A.strafe * (d < 10 ? 0.45 : 0.2)));
    // don't walk off the edge
    if (H) { const ed = edgeDist(H.P, f.pos.x, f.pos.z); if (ed < 7) { const inward = new V(H.cx - f.pos.x, 0, H.cz - f.pos.z).normalize(); if (I.wish.dot(inward) < 0.2) I.wish.addScaledVector(inward, 1.2 * (1 - ed / 7)); } }
    if (I.wish.lengthSq() > 1) I.wish.normalize();
    // attack
    if (d < 4.6 && Math.abs(dy) < 4.5 && Math.random() < dt * 10 * f.skill) I.m1 = true;
    const tOn = T.ground || !!platUnder(B.S, T.pos.x, T.pos.y, T.pos.z);   // never rush after someone who's already off the stage
    for (let i = 0; i < 4; i++) { const m = f.C.moves[i]; if (m.mob && !tOn) continue; if (f.cds[i] <= 0 && d >= m.ai[0] && d <= m.ai[1] && Math.abs(dy) < 14 && Math.random() < dt * 1.0 * f.skill) { I.ab = i; break; } }
    if (f.ult >= 100 && d <= f.C.ult.ai[1] && Math.random() < dt * 2) I.ult = true;
    // block when someone close is winding up
    if (A.blockT <= 0 && Math.random() < dt * 4 * f.skill) {
        const thr = en.find((o) => o.act && !o.act.m1 && o.pos.distanceTo(f.pos) < 10);
        if (thr && Math.random() < 0.45 * f.skill) A.blockT = 0.35 + Math.random() * 0.35;
        else if (T.act && T.act.m1 && d < 5 && Math.random() < 0.18 * f.skill) A.blockT = 0.3;
    }
    I.block = A.blockT > 0 && f.en > 25;
    if (I.block) { I.m1 = false; I.ab = -1; }
    // jumping: reach targets above, dodge, follow up into the air
    if (f.ground && ((dy > 4 && d < 16) || Math.random() < dt * 0.35)) I.jump = true;
    else if (!f.ground && f.vel.y < 0 && dy > 2 && f.jumps < 1 && f.en > 40 && Math.random() < dt * 4) I.jump = true;
    if (d > 18 && d < 40 && f.ground && tOn && f.en > 50 && Math.random() < dt * 0.6 * f.skill) I.dash = true;
    I.sprint = d > 14 && f.en > 45 && f.ground;
    if (T.tumble && d < 30 && !T.ground && tOn && Math.random() < dt * 2 * f.skill) I.wish.copy(dirT);   // chase launched enemies (but not off the edge)
    return I;
}

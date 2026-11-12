// The bots (the sim runs them). Hiders walk to a hiding spot, pick a body and a pose that suit it, work out a
// camouflage by looking at what's behind each paint cell from where a seeker would stand, and paint it on a
// little at a time. Seekers wander from spot to spot, glance around, notice hiders that stand out from what's
// behind them (or move), close in and tag them, sometimes missing. Numbers from the old game.

import * as THREE from 'three';
import type { Character } from '../../engine/character';
import { WALK } from '../../engine/constants';
import { angLerp, pick } from '../../engine/math';
import type { World } from '../../engine/world';
import type { ColorBoxes } from './boxes';
import { dist, mix } from './colors';
import { ACC, DIFF, G, NC, PC, FC, RB, S, type BodyId, type Diff, type PoseId } from './constants';
import { roomAt } from './map';
import { nearNode, navPath, type Nav, type Spot } from './nav';
import { white } from './paint';
import type { Player } from './rules';
import { applyBody, applyPose, needsWall, wallOff, type PaintSkin } from './skin';

export interface HiderAI { kind: 'hide'; st: 'go' | 'paint' | 'hid'; spot: Spot; path: { x: number; z: number }[]; pi: number; pose: PoseId; delay: number; goT: number; target?: string[]; order?: number[]; pk: number; pt: number; stuck: number; stuckT: number; lastX: number; lastZ: number }
export interface SeekerAI { kind: 'seek'; st: 'wander' | 'chase'; path: { x: number; z: number }[]; pi: number; chk: number; cool: number; look: number; lookDir: number; tgt: number; react: number; stuck: number; stuckT: number; lastX: number; lastZ: number }
export type BotAI = HiderAI | SeekerAI;

/** what a bot needs to know about someone in the match */
export interface BotEnt {
    p: Player;
    ch: Character;
    skin: PaintSkin | null;
    paint: string[];
    pose: PoseId;
    poseW: number;
    spd: number;
    body: BodyId;
    ai: BotAI | null;
}

export interface BotHost {
    world: World;
    boxes: ColorBoxes;
    nav: Nav;
    spots(): Spot[];
    ents(): BotEnt[];
    phase(): string;
    diff: Diff;
    /** seconds of hiding (bots stop walking at 3/4 of it) */
    hideT: number;
    /** the bot's coat changed (redraw and send) */
    painted(e: BotEnt): void;
    /** a bot seeker tagged a hider */
    find(h: number, by: number): void;
    /** a bot seeker clicked next to one */
    miss(by: number, x: number, y: number, z: number): void;
}

const P_ = new THREE.Vector3(), N_ = new THREE.Vector3(), V_ = new THREE.Vector3(), D_ = new THREE.Vector3();

/** walk toward (tx, tz); true when there. Jumps when stuck. */
function steer(e: BotEnt, A: { stuck: number; stuckT: number; lastX: number; lastZ: number }, tx: number, tz: number, dt: number, spd: number): boolean {
    const ch = e.ch, dx = tx - ch.x, dz = tz - ch.z, d = Math.hypot(dx, dz);
    if (d < 0.8) { ch.walk(dt, 0, 0, false); return true; }
    const wx = dx / d, wz = dz / d;
    A.stuck += dt;
    let jump = false;
    if (A.stuck > 0.6) {
        if (Math.hypot(ch.x - A.lastX, ch.z - A.lastZ) < 1.2) { jump = true; A.stuckT += A.stuck; } else A.stuckT = 0;
        A.stuck = 0; A.lastX = ch.x; A.lastZ = ch.z;
    }
    ch.walk(dt, wx, wz, jump, WALK * spd);
    ch.yaw = angLerp(ch.yaw, Math.atan2(wx, wz), Math.min(1, dt * 10));
    return false;
}

const stop = (e: BotEnt, dt: number) => { e.ch.walk(dt, 0, 0, false); };

export class Bots {
    constructor(private h: BotHost) {}
    private get D() { return DIFF[this.h.diff]; }

    // ---------- hiders ----------
    private pickSpot(e: BotEnt): Spot | null {
        const spots = this.h.spots(); if (!spots.length) return null;
        const taken = this.h.ents().filter((o) => o !== e && o.ai && o.ai.kind === 'hide').map((o) => (o.ai as HiderAI).spot);
        let best: Spot | null = null, bs = -1e9;
        for (let k = 0; k < 40; k++) {
            const s = spots[(Math.random() * spots.length) | 0]!;
            let sc = Math.random() * 3 + (s.kind === 'wall' ? 2.5 : s.kind === 'low' ? 1.5 : 0) - (s.room === 4 ? 2.5 : 0);
            for (const p of taken) { const d = Math.hypot(p.x - s.x, p.z - s.z); if (d < 12) sc -= (12 - d); }
            if (sc > bs) { bs = sc; best = s; }
        }
        return best;
    }

    /** the hide phase began: pick a spot and set off (after a moment) */
    hideStart(e: BotEnt): void {
        const spot = this.pickSpot(e); if (!spot) return;
        const nav = this.h.nav, from = nearNode(this.h.world, nav, e.ch.x, e.ch.z);
        const path = navPath(nav, from, spot.node).map((i) => ({ x: nav.N[i]!.x, z: nav.N[i]!.z }));
        path.push({ x: spot.x, z: spot.z });
        const pose: PoseId = spot.kind === 'wall' ? pick(['wall', 'wall', 'wall', 'stand', 'tpose', 'up', 'star'] as const) : spot.kind === 'low' ? pick(['kneel', 'ball', 'sit', 'sit'] as const) : pick(['lie', 'lie', 'lieF', 'ball', 'kneel', 'sit'] as const);
        e.ai = { kind: 'hide', st: 'go', spot, path, pi: 0, pose, delay: 1 + Math.random() * 3, goT: 0, pk: 0, pt: 0, stuck: 0, stuckT: 0, lastX: e.ch.x, lastZ: e.ch.z };
    }

    /** the hunt began: anyone still on the way is put in place, fully painted */
    hideFinish(e: BotEnt): void {
        if (!e.ai || e.ai.kind !== 'hide') { this.hideStart(e); if (!e.ai) return; }
        const A = e.ai as HiderAI;
        if (A.st === 'hid') return;
        e.ch.place(A.spot.x, 0, A.spot.z, e.ch.yaw);
        if (A.st !== 'paint') this.startPaint(e);
        for (let i = 0; i < NC; i++) e.paint[i] = A.target![i]!;
        A.st = 'hid';
        this.h.painted(e);
    }

    /** work out a camouflage: for each cell, the colour of what's behind it as a seeker in front would see it */
    camoFor(e: BotEnt, A: HiderAI): string[] {
        const D = this.D, ch = e.ch, av = ch.av, lie = A.pose === 'lie' || A.pose === 'lieF', out = white();
        if (!e.skin) return out;
        ch.render(1);
        applyPose(av, A.pose, 1, needsWall(A.pose) ? wallOff(this.h.boxes, ch.x, ch.y, ch.z, ch.yaw, av.root.scale.x, A.pose) : 0);
        av.root.updateMatrixWorld(true);
        const fx = Math.sin(ch.yaw), fz = Math.cos(ch.yaw);
        const V = V_.set(ch.x + fx * (lie ? 6 : 14), ch.y + (lie ? 14 : 4.7), ch.z + fz * (lie ? 6 : 14));
        const sample = (idx: number) => {
            e.skin!.cellWorld(idx, P_, N_);
            D_.subVectors(P_, V);
            if (N_.dot(D_) < 0 || idx === ACC) D_.normalize(); else D_.copy(N_).multiplyScalar(-1);   // hair and hats are seen from the side
            const h = this.h.boxes.ray(P_, D_, 40, 0.02);
            let c = h ? h.hex : '#cfe8fb';
            if (Math.random() < D.err) c = mix(c, Math.random() < 0.5 ? '#ffffff' : pick(RB), 0.35 + Math.random() * 0.4);
            return c;
        };
        const gg = D.gran * (G / 4);
        for (let p = 0; p < 6; p++) for (let f = 0; f < 6; f++) for (let bj = 0; bj < G; bj += gg) for (let bi = 0; bi < G; bi += gg) {
            const ci = Math.min(G - 1, bi + (gg >> 1)), cj = Math.min(G - 1, bj + (gg >> 1)), c = sample(p * PC + f * FC + cj * G + ci);
            for (let j = bj; j < bj + gg && j < G; j++) for (let i = bi; i < bi + gg && i < G; i++) out[p * PC + f * FC + j * G + i] = c;
        }
        out[ACC] = sample(ACC);
        return out;
    }

    private startPaint(e: BotEnt): void {
        const A = e.ai as HiderAI;
        e.ch.yaw = A.spot.yaw; e.ch.snap(); e.pose = A.pose; e.poseW = 1;
        e.body = pick(A.spot.kind === 'wall' ? ['flat', 'slim', 'small'] as const : A.spot.kind === 'low' ? ['tiny', 'round', 'small'] as const : ['boxy', 'round', 'small', 'tiny'] as const);
        applyBody(e.ch.av, e.body);
        A.target = this.camoFor(e, A);
        A.order = Array.from({ length: NC }, (_, i) => i).sort(() => Math.random() - 0.5);
        A.st = 'paint'; A.pk = 0; A.pt = 0;
    }

    private hider(e: BotEnt, dt: number): void {
        const A = e.ai as HiderAI | null, ch = e.ch;
        if (!A || A.kind !== 'hide' || this.h.phase() === 'intro' || A.st === 'hid') { stop(e, dt); return; }
        if (A.delay > 0) { A.delay -= dt; stop(e, dt); return; }
        if (A.st === 'go') {
            A.goT += dt;
            const p = A.path[A.pi];
            if (!p || A.stuckT > 3 || A.goT > this.h.hideT * 0.75) { ch.place(A.spot.x, 0, A.spot.z, ch.yaw); this.startPaint(e); return; }
            if (steer(e, A, p.x, p.z, dt, 0.9)) { A.pi++; A.stuck = 0; if (A.pi >= A.path.length) { ch.body.x = A.spot.x; ch.body.z = A.spot.z; this.startPaint(e); } }
            return;
        }
        stop(e, dt);
        ch.yaw = A.spot.yaw;
        if (A.st === 'paint') {
            A.pt -= dt; if (A.pt > 0) return; A.pt = 0.07;
            const nk = Math.ceil(14 * NC / 577), idxs = A.order!.slice(A.pk, A.pk + nk); A.pk += nk;
            for (const i of idxs) e.paint[i] = A.target![i]!;
            this.h.painted(e);
            if (A.pk >= NC) A.st = 'hid';
        }
    }

    // ---------- seekers ----------
    /** how likely seeker s notices hider h this check: can it see them, and how much do they stand out from what's behind? */
    notice(s: BotEnt, h: BotEnt, eye: THREE.Vector3): number {
        const lie = h.pose === 'lie' || h.pose === 'lieF', moving = h.spd > 2, hc = h.ch;
        const c = new THREE.Vector3(hc.x, hc.y + (lie && h.poseW > 0.5 ? 0.6 : 2.8), hc.z), d = Math.hypot(c.x - eye.x, c.z - eye.z);
        if (d > 44) return 0;
        const dir = c.clone().sub(eye), dl = dir.length(); dir.normalize();
        const fy = s.ch.yaw, fwd = Math.sin(fy) * dir.x + Math.cos(fy) * dir.z;
        if (d > 6 && fwd < 0.25) return 0;                                         // behind the seeker
        const block = this.h.boxes.ray(eye, dir, dl);
        if (block && block.t < dl - 1.6) return 0;                                  // a wall in the way
        let sum = 0, n = 0;
        if (h.skin) {
            h.ch.av.root.updateMatrixWorld(true);
            for (let k = 0; k < 12; k++) {
                const idx = k === 11 ? ACC : ((Math.random() * ACC) | 0);
                h.skin.cellWorld(idx, P_, N_); D_.subVectors(P_, eye);
                if (N_.dot(D_) >= 0) continue;
                D_.normalize();
                const b = this.h.boxes.ray(P_, D_, 40, 0.03);
                sum += b ? dist(h.paint[idx]!, b.hex) : 0.6; n++;
            }
        }
        let m = n ? sum / n : 0.25;
        if (moving) m += 0.35;
        const near = Math.max(0, Math.min(1, (44 - d) / 36));
        let rate = (0.012 + m * m * 4 + m * 0.5) * near * near * this.D.notice;
        if (d < 5) rate *= 2.5;
        if (moving) rate *= 3;
        return rate;
    }

    private seeker(e: BotEnt, dt: number): void {
        const ch = e.ch, D = this.D, ents = this.h.ents();
        if (this.h.phase() !== 'hunt') { stop(e, dt); return; }
        if (!e.ai || e.ai.kind !== 'seek') e.ai = { kind: 'seek', st: 'wander', path: [], pi: 0, chk: 0.5, cool: 0, look: 0, lookDir: 1, tgt: -1, react: 0, stuck: 0, stuckT: 0, lastX: ch.x, lastZ: ch.z };
        const A = e.ai, eye = new THREE.Vector3(ch.x, ch.y + 4.6, ch.z);
        A.cool -= dt; A.chk -= dt;
        if (A.st !== 'chase' && A.chk <= 0) {
            A.chk = 0.2;
            for (const h of ents) {
                if (h.p.role !== 'hider' || h.p.found || h.p.gone) continue;
                const r = this.notice(e, h, eye);
                if (r > 0 && Math.random() < 1 - Math.exp(-r * 0.2)) { A.st = 'chase'; A.tgt = h.p.i; A.react = 0.35 + Math.random() * 0.5; A.stuck = 0; A.stuckT = 0; break; }
            }
        }
        if (A.st === 'chase') {
            const h = ents[A.tgt];
            if (!h || h.p.found || h.p.gone || h.p.role !== 'hider') { A.st = 'wander'; A.path = []; A.pi = 0; return; }
            const face = () => Math.atan2(h.ch.x - ch.x, h.ch.z - ch.z);
            if (A.react > 0) { A.react -= dt; stop(e, dt); ch.yaw = angLerp(ch.yaw, face(), Math.min(1, dt * 6)); return; }
            const d = Math.hypot(h.ch.x - ch.x, h.ch.z - ch.z);
            if (d < 5.5) {
                stop(e, dt); ch.yaw = angLerp(ch.yaw, face(), Math.min(1, dt * 10));
                if (A.cool <= 0) {
                    if (Math.random() < D.miss) {
                        A.cool = 2;
                        this.h.miss(e.p.i, h.ch.x + (Math.random() - 0.5) * 5, 0.04, h.ch.z + (Math.random() - 0.5) * 5);
                    } else { this.h.find(h.p.i, e.p.i); A.st = 'wander'; A.path = []; A.pi = 0; }
                }
                return;
            }
            steer(e, A, h.ch.x, h.ch.z, dt, D.speed + 0.1);
            if (A.stuckT > 2) { A.st = 'wander'; A.path = []; A.pi = 0; A.stuckT = 0; }
            return;
        }
        if (A.look > 0) { A.look -= dt; stop(e, dt); ch.yaw += dt * 2.4 * A.lookDir; return; }
        if (A.pi >= A.path.length) {
            const spots = this.h.spots(); if (!spots.length) { stop(e, dt); return; }
            const s = spots[(Math.random() * spots.length) | 0]!, bx = ch.x / S, bz = ch.z / S, inBooth = bx > -7 && bx < 7 && bz > -3.5 && bz < 8.5;
            const nav = this.h.nav;
            // out of the booth through its door first
            const pre = inBooth ? [{ x: Math.max(-1, Math.min(1, bx)) * S, z: 5 * S }, { x: 0, z: 13 * S }] : [];
            const from = inBooth ? nav.rn[4]![2]! : nearNode(this.h.world, nav, ch.x, ch.z);
            A.path = [...pre, ...navPath(nav, from, s.node).map((i) => ({ x: nav.N[i]!.x, z: nav.N[i]!.z })), { x: s.x, z: s.z }]; A.pi = 0; A.stuck = 0; A.stuckT = 0;
        }
        const p = A.path[A.pi]!;
        if (steer(e, A, p.x, p.z, dt, D.speed)) { A.pi++; A.stuck = 0; if (Math.random() < 0.35) { A.look = 0.8 + Math.random() * 1.4; A.lookDir = Math.random() < 0.5 ? -1 : 1; } }
        if (A.stuckT > 2.5) { A.path = []; A.pi = 0; A.stuckT = 0; }
    }

    step(e: BotEnt, dt: number): void {
        if (e.p.spect) { stop(e, dt); return; }
        if (e.p.role === 'hider') this.hider(e, dt); else this.seeker(e, dt);
    }

    /** I just became the sim: carry on with a bot the old sim was running (it keeps its spot and paint) */
    adopt(e: BotEnt, phase: string): void {
        if (e.p.role === 'hider' && !e.p.found) {
            const spot: Spot = { x: e.ch.x, z: e.ch.z, yaw: e.ch.yaw, node: -1, room: roomAt(e.ch.x, e.ch.z), kind: 'open' };
            e.ai = { kind: 'hide', st: 'hid', spot, path: [], pi: 0, pose: e.pose, delay: 0, goT: 0, pk: 0, pt: 0, stuck: 0, stuckT: 0, lastX: e.ch.x, lastZ: e.ch.z };
            if (phase === 'hide' && e.paint.every((c) => c === '#ffffff')) this.hideStart(e);
        } else e.ai = null;
    }
}

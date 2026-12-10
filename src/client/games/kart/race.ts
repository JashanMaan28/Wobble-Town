// One race as data: the racers, their driving physics, laps and places, item boxes, oil and orbs, kart vs kart
// bumps, the countdown and finishes. No drawing, no sound, no network: what happens comes out through `hooks`
// (the scene turns it into sparks, sounds and messages). Every screen runs the same code; a racer is `local`
// when this screen drives it (my kart, and the bots on the sim's screen) and is moved by its owner's updates
// otherwise.

import * as THREE from 'three';
import { angLerp, clamp, lerp, pick } from '../../engine/math';
import { carById, type CarId, type CarStats } from './cars';
import { COUNTDOWN, KN, SPEEDS, type ItemId, type SpeedId } from './constants';
import { ITEM, pickItem } from './items';
import { wrap, type Track } from './track';
import type { RemoteKart } from './remote';

const V3 = THREE.Vector3;

export interface KartInput { gas: boolean; brake: boolean; steer: number; drift: boolean; driftDown: boolean; use?: boolean }
export const NO_INPUT: KartInput = { gas: false, brake: false, steer: 0, drift: false, driftDown: false };

export interface Racer {
    ridx: number;
    /** roster id: a player's id or 'bot3' */
    id: string;
    name: string;
    color: string;
    human: boolean;
    /** my own kart */
    mine: boolean;
    /** this screen simulates it */
    local: boolean;
    baseSkill: number; skill: number;
    /** bots: how long they hold a drift before letting go, how keen they are on items */
    maxCharge: number; itemSkill: number;
    /** the car it drives, and that car's stats (see cars.ts) */
    car: CarId; stats: CarStats;
    pos: THREE.Vector3; vel: THREE.Vector3; h: number; speed: number; vy: number; gvy: number; air: boolean;
    idx: number; prevIdx: number; lat: number;
    lap: number; half: boolean; finished: boolean; finishT: number; finishOrder: number; lapStart: number; laps: number[]; progress: number;
    drifting: boolean; driftDir: number; charge: number; tier: number;
    boostT: number; spin: number; shieldT: number; inv: number; slideT: number; wob: number;
    item: ItemId | null; rollT: number; itemHeld: number;
    lane: number; laneTarget: number; laneT: number; wrongT: number; place: number; squash: number; padCD: number;
    /** countdown time when gas went down (a rocket start if it's held from the second light) */
    gasHeldFrom: number | null;
    /** left the match */
    left: boolean;
    /** other screens' karts: their updates */
    remote: RemoteKart | null;
}

export interface Oil { id: string; p: THREE.Vector3; idx: number; life: number }
export interface Orb { id: string; p: THREE.Vector3; v: THREE.Vector3; idx: number; life: number; owner: number; age: number }

export type RaceSound = 'boost' | 'tier' | 'bump' | 'land' | 'box' | 'tick' | 'hit' | 'pop' | 'drop' | 'shoot' | 'wallTick';

/** what the race tells the scene (and the network) */
export interface RaceHooks {
    fx(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, color: string, grav?: number, grow?: number): void;
    /** a sound for kart k (the scene decides whether it's near enough to hear); v = loudness or tier, or 1 = play it for anyone's kart */
    sound(s: RaceSound, k: Racer | null, v?: number): void;
    shake(k: Racer, amount: number): void;
    punch(k: Racer): void;
    lap(k: Racer): void;
    finished(k: Racer): void;
    boxTaken(b: number, k: Racer): void;
    oil(o: Oil): void;
    orb(o: Orb): void;
    hazardGone(id: string): void;
    go(): void;
    countdownLight(n: number): void;
}

export interface RacerSpec {
    id: string; name: string; color: string; human: boolean; mine: boolean; local: boolean;
    skill: number; charge: number; items: number;
    /** the car (default the Wobble Kart) */
    car?: CarId;
}

let hzN = 0;

export class Race {
    readonly racers: Racer[] = [];
    readonly oils: Oil[] = [];
    readonly orbs: Orb[] = [];
    readonly boxActive: boolean[];
    readonly boxT: number[];
    phase: 'countdown' | 'race' | 'done' = 'countdown';
    cd = COUNTDOWN;
    raceT = 0;
    readonly mult: number;
    readonly top: number;
    /** my kart, if I'm racing */
    me: Racer | null = null;
    /** a prefix for my hazard ids, so they're unique across screens */
    hzPrefix = 'x';
    /** whose karts count as "near" for sounds and rubber banding: mine, else the one being watched */
    focus: Racer | null = null;
    /** admin power: my kart drives through the others without bumping */
    ghost = false;
    private lastLight = 4;

    constructor(readonly track: Track, readonly laps: number, speed: SpeedId, readonly hooks: RaceHooks) {
        this.mult = SPEEDS[speed] ?? 1.25;
        this.top = 78 * this.mult;
        this.boxActive = track.boxes.map(() => true);
        this.boxT = track.boxes.map(() => 0);
    }

    /** put a racer on the grid at slot s (two by two, behind the line) */
    addRacer(spec: RacerSpec): Racer {
        const s = this.racers.length, T = this.track;
        const row = Math.floor(s / 2), idx = wrap(-Math.round((14 + row * 10) / T.seg)), p = T.p[idx], r = T.r[idx];
        const lat = (s % 2 ? 7 : -7) * Math.min(1, T.rw[idx] / 14);
        const k: Racer = {
            ridx: s, id: spec.id, name: spec.name, color: spec.color, human: spec.human, mine: spec.mine, local: spec.local,
            // a bot gets only half of its car's extra top speed, so a field of bots in fancy cars stays catchable in the starter
            baseSkill: botSkill(spec), skill: botSkill(spec), maxCharge: spec.charge, itemSkill: spec.items,
            car: carById(spec.car).id, stats: carById(spec.car).stats,
            pos: new V3(p.x + r.x * lat, p.y, p.z + r.z * lat), vel: new V3(), h: T.heading(idx), speed: 0, vy: 0, gvy: 0, air: false,
            idx, prevIdx: idx, lat,
            lap: -1, half: true, finished: false, finishT: 0, finishOrder: 0, lapStart: 0, laps: [], progress: 0,
            drifting: false, driftDir: 0, charge: 0, tier: 0, boostT: 0, spin: 0, shieldT: 0, inv: 0, slideT: 0, wob: 0,
            item: null, rollT: 0, itemHeld: 0, lane: lat, laneTarget: lat, laneT: 0, wrongT: 0, place: s + 1, squash: 0, padCD: 0,
            gasHeldFrom: null, left: false, remote: null,
        };
        k.progress = k.lap * T.len + T.d[k.idx];
        this.racers.push(k);
        if (spec.mine) this.me = k;
        return k;
    }

    newHazardId(): string { return this.hzPrefix + ':' + (++hzN); }

    // ---------- one simulation step ----------
    /** `mine` = my controls this step (ignored when I have no kart); `now` (s) is for the other screens' karts */
    step(dt: number, mine: KartInput, now: number, bot: (k: Racer, dt: number) => KartInput): void {
        for (let i = 0; i < this.boxActive.length; i++) if (!this.boxActive[i]) { this.boxT[i] -= dt; if (this.boxT[i] <= 0) this.boxActive[i] = true; }
        if (this.phase === 'countdown') {
            this.cd -= dt;
            const lightsOn = this.cd > 3 ? 0 : this.cd > 2 ? 1 : this.cd > 1 ? 2 : this.cd > 0 ? 3 : 4;
            if (lightsOn !== this.lastLight) { this.lastLight = lightsOn; this.hooks.countdownLight(lightsOn); }
            const P = this.me;
            if (P) { if (mine.gas && P.gasHeldFrom === null) P.gasHeldFrom = this.cd; if (!mine.gas) P.gasHeldFrom = null; }
            for (const k of this.racers) if (!k.local && k.remote) k.remote.apply(k, this.track, now);
            if (this.cd <= 0) this.go();
            return;
        }
        this.raceT += dt;
        this.rank();
        const ref = this.focus;
        for (const k of this.racers) {
            if (k.left) continue;
            if (!k.local) { if (k.remote) k.remote.apply(k, this.track, now); continue; }
            let inp: KartInput;
            if (k.mine && this.phase === 'race') { inp = mine; if (mine.use && k.item && k.spin <= 0) this.useItem(k); }
            else { inp = bot(k, dt); if (inp.use && k.spin <= 0) this.useItem(k); }
            if (!k.human && ref) { const diff = k.progress - ref.progress; k.skill = k.baseSkill * (diff < -100 ? 1.08 : diff < -40 ? 1.03 : diff > 150 ? 0.95 : 1); }
            this.physics(k, inp, dt);
            if (k.mine) { const t = this.track.t[k.idx], fd = Math.sin(k.h) * t.x + Math.cos(k.h) * t.z; k.wrongT = fd < -0.35 && Math.abs(k.speed) > 6 ? k.wrongT + dt : 0; }
        }
        const R = this.racers;
        for (let a = 0; a < R.length; a++) for (let b = a + 1; b < R.length; b++) { const A = R[a], B = R[b]; if (A.left || B.left) continue; if (this.ghost && (A.mine || B.mine)) continue; if (A.local || B.local) this.collide(A, B); }
        this.updateHazards(dt);
    }

    /** the lights went green */
    go(): void {
        this.phase = 'race'; this.cd = 0;
        this.hooks.go();
        const P = this.me;
        if (P && P.gasHeldFrom !== null && P.gasHeldFrom <= 1.9 && P.gasHeldFrom >= 0.15) { P.boostT = 1.3; this.hooks.sound('boost', P); this.hooks.punch(P); this.rocket = true; }
        for (const k of this.racers) if (k.local && !k.human && Math.random() < 0.5) k.boostT = 0.4 + Math.random() * 0.6;
        for (const k of this.racers) k.lapStart = 0;
    }
    /** I got a rocket start (the scene shows it with GO!) */
    rocket = false;

    /** places: finishers by finish order, then by how far round they are */
    rank(): Racer[] {
        const order = rankRacers(this.racers);
        order.forEach((k, i) => { k.place = i + 1; });
        return order;
    }

    // ---------- driving physics (shared by you and the bots) ----------
    physics(k: Racer, inp: KartInput, dt: number): void {
        const T = this.track, H = this.hooks, mult = this.mult, sm = Math.sqrt(mult), kTop = this.top, C = k.stats;
        k.boostT = Math.max(0, k.boostT - dt); k.shieldT = Math.max(0, k.shieldT - dt); k.inv = Math.max(0, k.inv - dt); k.padCD = Math.max(0, k.padCD - dt); k.slideT = Math.max(0, k.slideT - dt);
        let { gas, brake, steer } = inp;
        if (k.spin > 0) { k.spin -= dt; gas = brake = false; steer = 0; }
        // the ground: off the road (or on mud, sand, gravel...) slows you and makes you slide, less so in a car built for it
        const [slow, slip] = T.drag(k.idx, k.lat, C.offroad);
        const top = kTop * k.skill * C.top * (k.boostT <= 0 ? slow : 1), boostTop = kTop * 1.45 * C.boost;
        if (k.boostT > 0) k.speed = Math.min(k.speed + 120 * mult * dt, Math.max(top, boostTop));
        else if (gas) { if (k.speed < top) k.speed += (k.speed < 0 ? 80 : 58 * mult * C.accel * (1 - 0.5 * Math.max(0, k.speed) / top)) * dt; else k.speed = lerp(k.speed, top, Math.min(1, 2.2 * dt)); }
        else if (brake) k.speed -= (k.speed > 0 ? 90 * mult : 30) * dt;
        else k.speed = Math.sign(k.speed) * Math.max(0, Math.abs(k.speed) - 18 * dt);
        if (k.spin > 0) k.speed *= Math.max(0, 1 - 2.4 * dt);
        k.speed = clamp(k.speed, -24, boostTop * 1.05);
        // drift: hop into it, steer to tighten or widen, sparks charge a boost
        if (inp.driftDown && !k.air && Math.abs(steer) > 0.25 && k.speed > 26 && !k.drifting && k.spin <= 0) { k.drifting = true; k.driftDir = Math.sign(steer); k.charge = 0; k.tier = 0; k.air = true; k.vy = 7.5; }
        if (k.drifting && (!inp.drift || k.speed < 18 || k.spin > 0)) {
            if (k.tier > 0 && k.spin <= 0) { k.boostT = Math.max(k.boostT, [0, 0.6, 1.0, 1.5][k.tier]); H.sound('boost', k); H.punch(k); }
            k.drifting = false; k.charge = 0; k.tier = 0;
        }
        let turn: number;
        const sf = clamp(Math.abs(k.speed) / 14, 0, 1) * (k.speed >= 0 ? 1 : -1);
        if (k.drifting) {
            const t = steer * k.driftDir;
            turn = k.driftDir * (1.15 + 0.72 * t) * sm * (0.5 + 0.5 * C.handling);
            k.charge += dt * (0.75 + 0.55 * Math.max(0, t));
            const tier = k.charge > 2.7 ? 3 : k.charge > 1.6 ? 2 : k.charge > 0.75 ? 1 : 0;
            if (tier > k.tier) H.sound('tier', k, tier);
            k.tier = tier;
        } else turn = steer * 2.05 * sm * sf * C.handling * (1 - 0.28 * clamp(k.speed / (kTop * 1.4), 0, 1));
        if (k.air && !k.drifting) turn *= 0.6;
        k.h -= turn * dt;
        const grip = k.slideT > 0 ? 2.2 : k.drifting ? 2.6 * C.grip : 9.5 * C.grip * slip;
        const dx = Math.sin(k.h) * k.speed, dz = Math.cos(k.h) * k.speed;
        k.vel.x = lerp(k.vel.x, dx, Math.min(1, grip * dt)); k.vel.z = lerp(k.vel.z, dz, Math.min(1, grip * dt));
        k.pos.x += k.vel.x * dt; k.pos.z += k.vel.z * dt;
        k.prevIdx = k.idx; k.idx = T.nearest(k.pos, k.idx);
        const p = T.p[k.idx], r = T.r[k.idx];
        k.lat = (k.pos.x - p.x) * r.x + (k.pos.z - p.z) * r.z;
        // walls
        const lim = T.ww[k.idx] - 2.4;
        if (Math.abs(k.lat) > lim) {
            const s = Math.sign(k.lat), over = Math.abs(k.lat) - lim;
            k.pos.x -= r.x * s * over; k.pos.z -= r.z * s * over; k.lat = s * lim;
            const vn = k.vel.x * r.x * s + k.vel.z * r.z * s;
            if (vn > 0) {
                k.vel.x -= r.x * s * vn * 1.5; k.vel.z -= r.z * s * vn * 1.5;
                k.speed *= vn > 16 ? 0.74 : 0.96;
                const along = Math.atan2(T.t[k.idx].x, T.t[k.idx].z), fwdDot = Math.sin(k.h) * T.t[k.idx].x + Math.cos(k.h) * T.t[k.idx].z;
                k.h = angLerp(k.h, fwdDot >= 0 ? along : along + Math.PI, 0.14);
                if (vn > 8) {
                    for (let i = 0; i < 8; i++) H.fx(k.pos.clone().add(new V3(r.x * s * 2, 1, r.z * s * 2)), new V3((Math.random() - 0.5) * 14, 4 + Math.random() * 6, (Math.random() - 0.5) * 14), 0.4, 0.3, '#ffd27a', 25);
                    H.sound('bump', k, clamp(vn / 30, 0.4, 1.2)); H.shake(k, clamp(vn / 40, 0.3, 1));
                }
            }
        }
        // ground: follow the road, fly off crests, land with a squash
        const gy = T.groundY(k.pos, k.idx);
        if (k.air) {
            k.vy -= 58 * dt; k.pos.y += k.vy * dt;
            if (k.pos.y <= gy) {
                const impact = -k.vy; k.pos.y = gy; k.air = false; k.vy = 0; k.gvy = 0;
                if (impact > 10) {
                    k.squash = Math.min(1, impact / 28); H.sound('land', k); H.shake(k, impact / 50);
                    for (let i = 0; i < 6; i++) H.fx(k.pos.clone().add(new V3((Math.random() - 0.5) * 4, 0.4, (Math.random() - 0.5) * 4)), new V3((Math.random() - 0.5) * 6, 2, (Math.random() - 0.5) * 6), 0.6, 0.6, '#d9d2c4', 0, 1.2);
                }
            }
        } else {
            const vyG = (gy - k.pos.y) / dt;
            if (k.gvy > 5 && vyG < k.gvy - 16 && k.speed > 40) { k.air = true; k.vy = k.gvy * 0.85; k.pos.y += k.vy * dt; }
            else { k.pos.y = gy; k.gvy = lerp(k.gvy, vyG, 0.5); }
        }
        this.countLaps(k);
        // boost pads
        for (const pd of T.pads) { const di = wrap(k.idx - pd.i0); if (di <= pd.i1 - pd.i0 && Math.abs(k.lat - pd.lat) < 4.5 && !k.air && k.padCD <= 0) { k.boostT = Math.max(k.boostT, 1.0); k.padCD = 0.5; H.sound('boost', k); H.punch(k); } }
        // item boxes
        for (let b = 0; b < T.boxes.length; b++) if (this.boxActive[b] && k.pos.distanceTo(this.boxPos(b)) < ITEM.boxR) {
            this.takeBox(b);
            H.boxTaken(b, k);
            if (!k.item && k.rollT <= 0) { k.rollT = ITEM.roll; H.sound('box', k); }
        }
        if (k.rollT > 0) {
            k.rollT -= dt;
            if (Math.floor(k.rollT * 12) !== Math.floor((k.rollT + dt) * 12)) H.sound('tick', k);
            if (k.rollT <= 0) { k.item = pickItem(k.place, this.racers.length); k.itemHeld = 0; }
        }
        if (k.item) k.itemHeld += dt;
    }

    /** laps: the line is at index 0; you must pass halfway for a lap to count */
    countLaps(k: Racer): void {
        if (k.prevIdx > KN * 0.85 && k.idx < KN * 0.15) { if (k.half) { k.lap++; k.half = false; this.lap(k); } }
        else if (k.prevIdx < KN * 0.15 && k.idx > KN * 0.85) { k.lap--; k.half = true; }
        if (k.idx > KN * 0.4 && k.idx < KN * 0.6) k.half = true;
        k.progress = k.lap * this.track.len + this.track.d[k.idx];
    }

    private lap(k: Racer): void {
        if (k.lap >= 1) k.laps.push(this.raceT - k.lapStart);
        k.lapStart = this.raceT;
        if (k.lap >= this.laps && !k.finished) this.finish(k, this.raceT);
        this.hooks.lap(k);
    }

    /** k crossed the line for the last time (or another screen said so) */
    finish(k: Racer, t: number): void {
        if (k.finished) return;
        k.finished = true; k.finishT = t;
        this.orderFinishes();
        this.hooks.finished(k);
    }

    /** finish order by finish time, the same on every screen whatever order the news arrived in */
    orderFinishes(): void {
        const done = this.racers.filter((k) => k.finished && !k.left).sort((a, b) => a.finishT - b.finishT || a.ridx - b.ridx);
        done.forEach((k, i) => { k.finishOrder = i + 1; });
        for (const k of this.racers) if (k.left) { k.finishOrder = 99; }
    }

    /** a player left: their kart goes, and counts as last */
    remove(k: Racer): void {
        if (k.left) return;
        k.left = true;
        if (!k.finished) { k.finished = true; k.finishT = 9999; }
        this.orderFinishes();
    }

    boxPos(b: number): THREE.Vector3 { return this.track.boxes[b]; }
    takeBox(b: number): void { if (!this.boxActive[b]) return; this.boxActive[b] = false; this.boxT[b] = ITEM.boxBack; }

    // ---------- items + hazards ----------
    useItem(k: Racer): void {
        const it = k.item; if (!it) return; k.item = null; k.itemHeld = 0;
        const T = this.track, f = new V3(Math.sin(k.h), 0, Math.cos(k.h));
        const near = k.mine || !this.focus ? 1 : clamp(1 - k.pos.distanceTo(this.focus.pos) / 150, 0.05, 1);
        if (it === 'turbo') { k.boostT = Math.max(k.boostT, ITEM.turbo); if (k.mine || near > 0.3) this.hooks.sound('boost', k, 1); }
        else if (it === 'shield') { k.shieldT = ITEM.shield; if (k.mine) this.hooks.sound('pop', k); }
        else if (it === 'oil') {
            const p = k.pos.clone().addScaledVector(f, -6), i = T.nearest(p, k.idx); p.y = T.groundY(p, i) + 0.1;
            const o: Oil = { id: this.newHazardId(), p, idx: i, life: ITEM.oilLife };
            this.oils.push(o); if (k.mine) this.hooks.sound('drop', k);
            this.hooks.oil(o);
        } else if (it === 'orb') {
            const p = k.pos.clone().addScaledVector(f, 5.5); p.y += 1.2;
            const o: Orb = { id: this.newHazardId(), p, v: f.clone().multiplyScalar(Math.max(this.top * 1.6, k.speed + 55)), idx: k.idx, life: ITEM.orbLife, owner: k.ridx, age: 0 };
            this.orbs.push(o); this.hooks.sound('shoot', k);
            this.hooks.orb(o);
        }
    }

    /** spin a kart out (only karts this screen drives: the others' own screens spin them) */
    hit(k: Racer): void {
        if (!k.local) return;
        if (k.inv > 0 || k.spin > 0) return;
        if (k.shieldT > 0) { k.shieldT = 0; k.inv = 0.6; this.hooks.sound('pop', k, 1); return; }
        k.spin = ITEM.spin; k.inv = ITEM.inv; k.boostT = 0; k.drifting = false; k.charge = 0; k.tier = 0;
        for (let i = 0; i < 10; i++) this.hooks.fx(k.pos.clone().add(new V3(0, 4, 0)), new V3((Math.random() - 0.5) * 10, 8 + Math.random() * 6, (Math.random() - 0.5) * 10), 0.8, 0.5, pick(['#ffd23f', '#ffffff', '#ff6b6b']), 20);
        this.hooks.sound('hit', k);
        this.hooks.shake(k, 0.9);
    }

    addOil(id: string, p: THREE.Vector3, idx: number, life: number = ITEM.oilLife): void {
        if (this.oils.some((o) => o.id === id)) return;
        this.oils.push({ id, p, idx, life });
    }
    addOrb(id: string, p: THREE.Vector3, v: THREE.Vector3, idx: number, owner: number): void {
        if (this.orbs.some((o) => o.id === id)) return;
        this.orbs.push({ id, p, v, idx, life: ITEM.orbLife, owner, age: 0 });
        if (this.focus && p.distanceTo(this.focus.pos) < 80) this.hooks.sound('shoot', null);
    }
    removeHazard(id: string): void {
        for (const list of [this.oils, this.orbs] as { id: string }[][]) { const i = list.findIndex((o) => o.id === id); if (i >= 0) list.splice(i, 1); }
    }

    updateHazards(dt: number): void {
        const T = this.track;
        for (let i = this.oils.length - 1; i >= 0; i--) {
            const o = this.oils[i]; o.life -= dt;
            let hit = false;
            for (const k of this.racers) if (k.local && !k.left && Math.hypot(k.pos.x - o.p.x, k.pos.z - o.p.z) < ITEM.oilR && Math.abs(k.pos.y - o.p.y) < 3 && !k.air) { this.hit(k); hit = true; break; }
            if (hit) this.hooks.hazardGone(o.id);
            if (hit || o.life <= 0) this.oils.splice(i, 1);
        }
        for (let i = this.orbs.length - 1; i >= 0; i--) {
            const o = this.orbs[i]; o.life -= dt; o.age += dt;
            o.p.addScaledVector(o.v, dt);
            o.idx = T.nearest(o.p, o.idx);
            const p = T.p[o.idx], r = T.r[o.idx], lat = (o.p.x - p.x) * r.x + (o.p.z - p.z) * r.z;
            const wl = T.ww[o.idx] - 1.2;
            if (Math.abs(lat) > wl) {
                const s = Math.sign(lat), vn = o.v.x * r.x * s + o.v.z * r.z * s;
                if (vn > 0) { o.v.x -= 2 * vn * r.x * s; o.v.z -= 2 * vn * r.z * s; }
                o.p.x -= r.x * s * (Math.abs(lat) - wl); o.p.z -= r.z * s * (Math.abs(lat) - wl);
                this.hooks.sound('wallTick', null);
            }
            o.p.y = T.groundY(o.p, o.idx) + 1.2;
            if (Math.random() < 0.5) this.hooks.fx(o.p, new V3((Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2), 0.35, 0.5, '#7fd4ff');
            let hit = false;
            for (const k of this.racers) { if (!k.local || k.left || (k.ridx === o.owner && o.age < 0.6)) continue; if (k.pos.distanceTo(o.p) < ITEM.orbR) { this.hit(k); hit = true; break; } }
            if (hit) this.hooks.hazardGone(o.id);
            if (hit || o.life <= 0) this.orbs.splice(i, 1);
        }
    }

    // ---------- kart vs kart collisions: two circles per kart (nose + tail), momentum bounces ----------
    collide(A: Racer, B: Racer): void {
        if (Math.abs(A.pos.y - B.pos.y) > 3.2) return;
        if ((A.pos.x - B.pos.x) ** 2 + (A.pos.z - B.pos.z) ** 2 > 81) return;
        const ca = circles(A), cb = circles(B);
        for (const [ax, az] of ca) for (const [bx, bz] of cb) {
            const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
            if (d >= KR * 2 || d < 1e-4) continue;
            const nx = dx / d, nz = dz / d, pen = KR * 2 - d;
            // the heavier car is shoved less (two Wobble Karts split everything evenly, as before)
            const mA = A.stats.weight, mB = B.stats.weight, fA = mB / (mA + mB), fB = mA / (mA + mB);
            A.pos.x -= nx * pen * fA; A.pos.z -= nz * pen * fA; B.pos.x += nx * pen * fB; B.pos.z += nz * pen * fB;
            const rel = (B.vel.x - A.vel.x) * nx + (B.vel.z - A.vel.z) * nz;
            if (rel >= 0) continue;
            const j = -(1 + 0.55) * rel, jA = j * fA, jB = j * fB;
            A.vel.x -= nx * jA; A.vel.z -= nz * jA; B.vel.x += nx * jB; B.vel.z += nz * jB;
            // speed changes along each kart's nose: rear-ending slows you and shoves them
            A.speed -= (nx * Math.sin(A.h) + nz * Math.cos(A.h)) * jA; B.speed += (nx * Math.sin(B.h) + nz * Math.cos(B.h)) * jB;
            A.slideT = B.slideT = 0.35; A.wob = B.wob = Math.min(1, -rel / 25);
            if (-rel > 8) {
                const cx = (ax + bx) / 2, cz = (az + bz) / 2, cy = (A.pos.y + B.pos.y) / 2 + 1.2;
                for (let i = 0; i < Math.min(14, -rel / 2); i++) this.hooks.fx(new V3(cx, cy, cz), new V3((Math.random() - 0.5) * 16, 3 + Math.random() * 7, (Math.random() - 0.5) * 16), 0.35, 0.3, pick(['#ffd27a', '#ffffff', '#ff9f1c']), 25);
                const who = A.mine ? A : B.mine ? B : null;
                if (who) { this.hooks.sound('bump', who, clamp(-rel / 30, 0.4, 1.4)); this.hooks.shake(who, clamp(-rel / 35, 0.25, 1.1)); }
            }
            // a shield, or a really hard ram, spins the other kart out
            if (A.shieldT > 0 && B.shieldT <= 0) this.hit(B); else if (B.shieldT > 0 && A.shieldT <= 0) this.hit(A);
            else if (-rel > 55) this.hit(Math.abs(A.speed) < Math.abs(B.speed) ? A : B);
            return;
        }
    }

    /** put my kart back on the road (R) */
    reset(k: Racer): void {
        const i = k.idx, p = this.track.p[i];
        k.pos.set(p.x, p.y + 0.5, p.z); k.h = this.track.heading(i); k.speed = 0; k.vel.set(0, 0, 0); k.drifting = false; k.spin = 0; k.inv = 1.2; k.air = false; k.vy = 0; k.lat = 0;
    }

    /** when a racer who hasn't finished would finish, at their pace so far (for the results) */
    estimate(k: Racer): number {
        if (k.finished) return k.finishT;
        const left = this.laps * this.track.len - k.progress;
        return this.raceT + Math.max(0, left) / (this.top * 0.85 * (k.skill || 1) * k.stats.top);
    }

    /** the results table: everyone by (estimated) finish time */
    results(): Racer[] { return [...this.racers].sort((a, b) => this.estimate(a) - this.estimate(b)); }

    /** change the car a racer drives (my garage pick, or what its own screen says it is) */
    setCar(k: Racer, id: CarId): void {
        const c = carById(id);
        k.car = c.id; k.stats = c.stats;
    }

    /** a bot or a kart I take over (the sim changed): pick up where its last update left it */
    adopt(k: Racer): void {
        k.local = true; k.remote = null;
        k.half = k.idx > KN * 0.4; k.gasHeldFrom = null;
        k.lane = k.laneTarget = k.lat; k.laneT = 0;
    }
}

const KR = 2.35;
function circles(k: Racer): [number, number][] { const fx = Math.sin(k.h), fz = Math.cos(k.h); return [[k.pos.x + fx * 1.9, k.pos.z + fz * 1.9], [k.pos.x - fx * 1.9, k.pos.z - fz * 1.9]]; }

/** finishers first (by finish order), then by progress round the track */
export function rankRacers<T extends { finished: boolean; finishOrder: number; progress: number }>(racers: readonly T[]): T[] {
    return [...racers].sort((a, b) => (a.finished && b.finished) ? a.finishOrder - b.finishOrder : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
}


/** a racer's skill, with a bot's car's extra top speed halved */
function botSkill(spec: RacerSpec): number {
    return spec.human ? spec.skill : spec.skill * (1 - (carById(spec.car ?? 'kart').stats.top - 1) * 0.5);
}

// A track as data: KN evenly spaced points round a closed curve, with the direction (t), the right-hand
// side (r) and the distance from the start line (d) at each one. Everything that drives, races or draws
// asks the track where things are: the nearest point, the ground height, the bend coming up.
// No drawing here (scenery.ts builds the meshes), so it can be tested.

import * as THREE from 'three';
import { clamp, lerp } from '../../engine/math';
import { KN, KX, KZ, TRACKS, type TrackDef, type TrackId } from './constants';

const V3 = THREE.Vector3;

export interface Pad { i0: number; i1: number; lat: number }

export class Track {
    readonly id: TrackId;
    readonly def: TrackDef;
    readonly p: THREE.Vector3[] = [];
    readonly t: THREE.Vector3[] = [];
    readonly r: THREE.Vector3[] = [];
    readonly d: number[] = [];
    len = 0;
    seg = 1;
    /** the point at the top of the canyon's kicker, if the track has one */
    jumpIdx: number | undefined;
    /** boost pads: from index, to index, across offset */
    readonly pads: Pad[] = [];
    /** where the item boxes sit (they're the same on every screen: their index is their name on the network) */
    readonly boxes: THREE.Vector3[] = [];

    constructor(id: TrackId) {
        this.id = id;
        this.def = TRACKS[id];
        this.sample();
        for (const [f, lat] of [[0.1, 0], [0.3, -8], [0.5, 8], [0.7, -6], [0.88, 6]] as const) {
            const i0 = Math.round(KN * f), i1 = i0 + Math.round(10 / this.seg);
            this.pads.push({ i0, i1, lat });
        }
        for (const f of [0.18, 0.42, 0.62, 0.82]) {
            const i = Math.round(KN * f), p = this.p[i], r = this.r[i];
            for (const lat of [-13, -6.5, 0, 6.5, 13]) this.boxes.push(new V3(p.x + r.x * lat, p.y + 2.3, p.z + r.z * lat));
        }
    }

    // ---------- sampling a track into KN evenly spaced points ----------
    private controlPoints(T: TrackDef): THREE.Vector3[] {
        if (T.cps) return T.cps.map(([x, y, z]) => new V3(KX + x * T.scale!, y * T.yScale!, KZ + z * T.scale!));
        const S = T.star!, out: THREE.Vector3[] = [], n = 56;
        for (let i = 0; i < n; i++) {
            const th = i / n * Math.PI * 2;
            let r = 1; for (const [k, a, ph] of S.a) r += a * Math.sin(k * th + ph);
            let y = 0; for (const [k, b, ph] of S.b) y += b * Math.sin(k * th + ph);
            y += 18;
            out.push(new V3(KX + Math.cos(th) * S.Rx * r, y, KZ + Math.sin(th) * S.Rz * r));
        }
        return out;
    }

    private sample(): void {
        const T = this.def;
        const curve = new THREE.CatmullRomCurve3(this.controlPoints(T), true, 'centripetal');
        const raw = curve.getSpacedPoints(KN);
        if (T.star?.jump) {   // a sharp crest you launch off
            const J = T.star.jump, c = new V3(KX + Math.cos(J.th) * T.star.Rx, 0, KZ + Math.sin(J.th) * T.star.Rz);
            let bi = 0, bd = 1e9; raw.forEach((p, i) => { const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2; if (d < bd) { bd = d; bi = i; } });
            const L = 24; for (let o = -L; o <= 8; o++) { const i = ((bi + o) % KN + KN) % KN; raw[i].y += J.h * (o <= 0 ? Math.pow((o + L) / L, 1.6) : Math.max(0, 1 - o / 8)); }   // kicker: steady climb, sharp lip
            this.jumpIdx = bi;
        }
        // put the start line on the straightest stretch (hand-drawn tracks: the middle of the main straight)
        let s0 = 0;
        if (T.cps) { const st = new V3(KX - 15 * T.scale!, 0, KZ + 140 * T.scale!); let bd = 1e9; for (let i = 0; i < KN; i++) { const d = raw[i].distanceToSquared(st); if (d < bd) { bd = d; s0 = i; } } }
        else {
            const hd = (i: number) => { const a = raw[(i + 1) % KN], b = raw[(i - 1 + KN) % KN]; return Math.atan2(a.x - b.x, a.z - b.z); };
            let best = 1e9;
            for (let i = 0; i < KN; i += 10) {
                let tot = 0;
                for (let o = -60; o <= 60; o += 10) { const d = hd((i + o + KN) % KN) - hd((i + o + 10 + KN) % KN); tot += Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); }
                if (this.jumpIdx !== undefined && Math.abs(i - this.jumpIdx) < 200) tot += 10;
                if (tot < best) { best = tot; s0 = i; }
            }
        }
        for (let i = 0; i < KN; i++) this.p.push(raw[(i + s0) % KN].clone().add(new V3(0, 0.12, 0)));
        if (this.jumpIdx !== undefined) this.jumpIdx = ((this.jumpIdx - s0) % KN + KN) % KN;
        let acc = 0;
        for (let i = 0; i < KN; i++) {
            const a = this.p[(i - 1 + KN) % KN], b = this.p[(i + 1) % KN];
            const t = new V3(b.x - a.x, 0, b.z - a.z).normalize();
            this.t.push(t); this.r.push(new V3(-t.z, 0, t.x));
            this.d.push(acc); acc += this.p[i].distanceTo(this.p[(i + 1) % KN]);
        }
        this.len = acc; this.seg = acc / KN;
    }

    // ---------- asking the track ----------
    /** the nearest point to pos, searching a little behind and further ahead of the last guess */
    nearest(pos: { x: number; y: number; z: number }, guess: number): number {
        let best = guess, bd = Infinity;
        for (let o = -30; o <= 60; o++) { const i = wrap(guess + o), p = this.p[i]; const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 + ((p.y - pos.y) * 1.5) ** 2; if (d < bd) { bd = d; best = i; } }
        return best;
    }

    /** the nearest point anywhere (slow: for scenery placement) */
    nearestAll(pos: { x: number; z: number }): number {
        let best = 0, bd = Infinity;
        for (let i = 0; i < KN; i += 2) { const p = this.p[i], d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2; if (d < bd) { bd = d; best = i; } }
        return best;
    }

    groundY(pos: { x: number; z: number }, i: number): number {
        const p = this.p[i], t = this.t[i], along = (pos.x - p.x) * t.x + (pos.z - p.z) * t.z;
        const j = wrap(i + (along >= 0 ? 1 : -1));
        return lerp(p.y, this.p[j].y, clamp(Math.abs(along) / this.seg, 0, 1));
    }

    heading(i: number): number { return Math.atan2(this.t[i].x, this.t[i].z); }

    /** signed bend between two distances ahead (+ = right-hand bend) */
    curve(i: number, d0 = 20, d1 = 80): number {
        const a = wrap(i + Math.round(d0 / this.seg)), b = wrap(i + Math.round(d1 / this.seg));
        const ha = this.heading(a), hb = this.heading(b);
        return -Math.atan2(Math.sin(hb - ha), Math.cos(hb - ha));
    }

    /** how far across the track pos is at point i (+ = right) */
    lateral(pos: { x: number; z: number }, i: number): number {
        const p = this.p[i], r = this.r[i];
        return (pos.x - p.x) * r.x + (pos.z - p.z) * r.z;
    }
}

export const wrap = (i: number): number => ((i % KN) + KN) % KN;

/** tracks are built once per page and kept (they're the same for everyone) */
const cache = new Map<TrackId, Track>();
export function getTrack(id: TrackId): Track {
    let t = cache.get(id);
    if (!t) { t = new Track(id); cache.set(id, t); }
    return t;
}

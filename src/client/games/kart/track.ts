// A track as data: KN evenly spaced points round a closed curve, with the direction (t), the right-hand
// side (r) and the distance from the start line (d) at each one, and how wide the road, kerb and verge are there.
// Everything that drives, races or draws asks the track where things are: the nearest point, the ground height,
// the bend coming up, what the ground is made of. No drawing here (scenery.ts builds the meshes), so it can be tested.

import * as THREE from 'three';
import { clamp, lerp } from '../../engine/math';
import { CURB, KN, KX, KZ, ROAD, SURFACE, TRACKS, WALL, type SurfaceId, type TrackDef, type TrackId } from './constants';

const V3 = THREE.Vector3;

export interface Pad { i0: number; i1: number; lat: number }
/** a rough patch in track points: from i0 for n points, across from l0 to l1 (metres) */
export interface PatchAt { i0: number; n: number; l0: number; l1: number; kind: SurfaceId }

export class Track {
    readonly id: TrackId;
    readonly def: TrackDef;
    readonly p: THREE.Vector3[] = [];
    readonly t: THREE.Vector3[] = [];
    readonly r: THREE.Vector3[] = [];
    readonly d: number[] = [];
    /** half widths at each point: the road, the kerb's outer edge, the wall */
    readonly rw: number[] = [];
    readonly cw: number[] = [];
    readonly ww: number[] = [];
    len = 0;
    seg = 1;
    /** the point at the top of the first kicker, if the track has one */
    jumpIdx: number | undefined;
    /** every kicker's lip */
    readonly jumpIdxs: number[] = [];
    /** boost pads: from index, to index, across offset */
    readonly pads: Pad[] = [];
    /** where the item boxes sit (they're the same on every screen: their index is their name on the network) */
    readonly boxes: THREE.Vector3[] = [];
    readonly patches: PatchAt[] = [];
    readonly surface: SurfaceId;
    readonly vergeKind: SurfaceId;

    constructor(id: TrackId) {
        this.id = id;
        this.def = TRACKS[id];
        this.surface = this.def.surface ?? 'asphalt';
        this.vergeKind = this.def.vergeKind ?? 'grass';
        this.sample();
        this.widths();
        for (const pt of this.def.patches ?? []) {
            const i0 = Math.round(pt.from * KN), n = Math.max(1, Math.round(((pt.to - pt.from + 1) % 1) * KN));
            this.patches.push({ i0: wrap(i0), n, l0: pt.l0, l1: pt.l1, kind: pt.kind });
        }
        const pads = this.def.pads ?? [[0.1, 0], [0.3, -8 / ROAD], [0.5, 8 / ROAD], [0.7, -6 / ROAD], [0.88, 6 / ROAD]];
        for (const [f, lf] of pads) {
            const i0 = Math.round(KN * f), i1 = i0 + Math.round(10 / this.seg);
            this.pads.push({ i0, i1, lat: lf * this.rw[wrap(i0)] });
        }
        for (const f of this.def.boxes ?? [0.18, 0.42, 0.62, 0.82]) {
            const i = wrap(Math.round(KN * f)), p = this.p[i], r = this.r[i], k = this.rw[i] / ROAD;
            for (const lat of [-13, -6.5, 0, 6.5, 13]) this.boxes.push(new V3(p.x + r.x * lat * k, p.y + 2.3, p.z + r.z * lat * k));
        }
    }

    // ---------- sampling a track into KN evenly spaced points ----------
    private controlPoints(T: TrackDef): THREE.Vector3[] {
        if (T.cps) { const s = T.scale ?? 1, ys = T.yScale ?? 1; return T.cps.map(([x, y, z]) => new V3(KX + x * s, y * ys, KZ + z * s)); }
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
        const T = this.def, cps = this.controlPoints(T);
        const curve = new THREE.CatmullRomCurve3(cps, true, 'centripetal');
        const raw = curve.getSpacedPoints(KN);
        let jumpRaw: number | undefined;
        if (T.star?.jump) {   // a sharp crest you launch off
            const J = T.star.jump, c = new V3(KX + Math.cos(J.th) * T.star.Rx, 0, KZ + Math.sin(J.th) * T.star.Rz);
            let bi = 0, bd = 1e9; raw.forEach((p, i) => { const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2; if (d < bd) { bd = d; bi = i; } });
            const L = 24; for (let o = -L; o <= 8; o++) { const i = ((bi + o) % KN + KN) % KN; raw[i].y += J.h * (o <= 0 ? Math.pow((o + L) / L, 1.6) : Math.max(0, 1 - o / 8)); }   // kicker: steady climb, sharp lip
            jumpRaw = bi;
        }
        // put the start line on the straightest stretch (hand-drawn tracks: on their start point, or the middle of Sunset's main straight)
        let s0 = 0;
        if (T.cps) {
            const st = T.start !== undefined ? cps[T.start] : new V3(KX - 15 * T.scale!, 0, KZ + 140 * T.scale!);
            let bd = 1e9; for (let i = 0; i < KN; i++) { const d = (raw[i].x - st.x) ** 2 + (raw[i].z - st.z) ** 2; if (d < bd) { bd = d; s0 = i; } }
        } else {
            const hd = (i: number) => { const a = raw[(i + 1) % KN], b = raw[(i - 1 + KN) % KN]; return Math.atan2(a.x - b.x, a.z - b.z); };
            let best = 1e9;
            for (let i = 0; i < KN; i += 10) {
                let tot = 0;
                for (let o = -60; o <= 60; o += 10) { const d = hd((i + o + KN) % KN) - hd((i + o + 10 + KN) % KN); tot += Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); }
                if (jumpRaw !== undefined && Math.abs(i - jumpRaw) < 200) tot += 10;
                if (tot < best) { best = tot; s0 = i; }
            }
        }
        for (let i = 0; i < KN; i++) this.p.push(raw[(i + s0) % KN].clone().add(new V3(0, 0.12, 0)));
        if (jumpRaw !== undefined) { this.jumpIdx = ((jumpRaw - s0) % KN + KN) % KN; this.jumpIdxs.push(this.jumpIdx); }
        // kickers on hand-drawn tracks: a steady climb over `len` metres, then a sharp lip
        if (T.jumps?.length) {
            let total = 0; for (let i = 0; i < KN; i++) total += this.p[i].distanceTo(this.p[(i + 1) % KN]);
            const seg = total / KN;
            for (const J of T.jumps) {
                const bi = wrap(Math.round(J.at * KN)), L = Math.max(4, Math.round(J.len / seg)), lip = Math.max(3, Math.round(12 / seg));
                for (let o = -L; o <= lip; o++) this.p[wrap(bi + o)].y += J.h * (o <= 0 ? Math.pow((o + L) / L, 1.6) : Math.max(0, 1 - o / lip));
                this.jumpIdxs.push(bi);
            }
            this.jumpIdx ??= this.jumpIdxs[0];
        }
        let acc = 0;
        for (let i = 0; i < KN; i++) {
            const a = this.p[(i - 1 + KN) % KN], b = this.p[(i + 1) % KN];
            const t = new V3(b.x - a.x, 0, b.z - a.z).normalize();
            this.t.push(t); this.r.push(new V3(-t.z, 0, t.x));
            this.d.push(acc); acc += this.p[i].distanceTo(this.p[(i + 1) % KN]);
        }
        this.len = acc; this.seg = acc / KN;
    }

    /** the road, kerb and wall half widths round the lap (keys eased into each other) */
    private widths(): void {
        const W = this.def.width, verge = this.def.verge ?? WALL - CURB, kerb = CURB - ROAD;
        const keys = W?.length ? [...W].sort((a, b) => a[0] - b[0]) : [[0, ROAD] as [number, number]];
        for (let i = 0; i < KN; i++) {
            const f = i / KN;
            // the key at or before f, and the one after it (both wrap round the lap)
            let ai = -1; for (let k = 0; k < keys.length; k++) if (keys[k][0] <= f) ai = k;
            const a = keys[ai < 0 ? keys.length - 1 : ai], fa = ai < 0 ? a[0] - 1 : a[0];
            const b = keys[((ai < 0 ? keys.length - 1 : ai) + 1) % keys.length];
            const fb = b[0] <= fa ? b[0] + 1 : b[0];
            const u = fb > fa ? clamp((f - fa) / (fb - fa), 0, 1) : 0, e = u * u * (3 - 2 * u);
            const rw = lerp(a[1], b[1], e);
            this.rw.push(rw); this.cw.push(rw + kerb); this.ww.push(rw + kerb + verge);
        }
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

    /** the rough patch at point i, `lat` across, if there is one */
    patchAt(i: number, lat: number): PatchAt | null {
        for (const pt of this.patches) {
            if (wrap(i - pt.i0) >= pt.n) continue;
            const rw = this.rw[i];
            if (lat >= pt.l0 * rw && lat <= pt.l1 * rw) return pt;
        }
        return null;
    }

    /** what the ground is at point i, `lat` across: the verge past the kerb, else a patch, else the road */
    surfaceAt(i: number, lat: number): SurfaceId {
        if (Math.abs(lat) > this.cw[i]) return this.vergeKind;
        return this.patchAt(i, lat)?.kind ?? this.surface;
    }

    /** how hard the ground slows and slides a car with this off-road stat: [top speed factor, grip factor] */
    drag(i: number, lat: number, offroad: number): [number, number] {
        const S = SURFACE[this.surfaceAt(i, lat)], off = clamp(offroad, 0, 1);
        return [1 - S.slow * (1 - off), 1 - S.slip * (1 - 0.7 * off)];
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

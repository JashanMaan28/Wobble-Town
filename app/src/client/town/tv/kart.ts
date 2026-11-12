// CH 3: Wobble Kart on a TV circuit: six CPU racers (the kart game's own kart models, with their drivers) on a
// looping track with curbs, trees and a start arch, three laps, a chase cam, trackside and overhead shots that
// switch every few seconds. The old TV's own little race, ported as it was.

import * as THREE from 'three';
import { randomAvatar } from '../../engine/avatar';
import { clamp } from '../../engine/math';
import { KART_COLORS } from '../../games/kart/info';
import { buildKartModel, disposeKartModel, type KartModel } from '../../games/kart/models';
import { OH, OW, type ChannelEnv, type Kit, type TvChannel } from './channel';
import { TV_NAMES, shuffled } from './names';
import { icon, panel, shout, text } from './paint';
import flagIcon from '@phosphor-icons/core/fill/flag-checkered-fill.svg?raw';
import { Studio } from './studio';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const N = 700, LAPS = 3;

interface Racer { n: string; col: string; m: KartModel; s: number; v: number; skill: number; lane: number; laneT: number; laneTo: number; boost: number; lap: number; done: number; drift: number }

export function make(env: ChannelEnv): TvChannel { return new KartChannel(env); }

class KartChannel implements TvChannel {
    private S: Studio;
    private P: THREE.Vector3[];
    private Tn: THREE.Vector3[] = [];
    private Nr: THREE.Vector3[] = [];
    private len: number;
    private K: Racer[];
    private order: Racer[];
    private state: 'grid' | 'race' | 'finish' | 'done' = 'grid';
    private t = 0;
    private ft = 0;
    private winner: Racer | null = null;
    private cam = 0;
    private camT = 0;
    private focus = 0;
    private side = 1;
    private fixS: number | null = null;
    private camPos = new THREE.Vector3(0, 60, 200);
    private camLook = new THREE.Vector3();
    private drawDt = 0;
    // scratch
    private aP = new THREE.Vector3(); private aT = new THREE.Vector3(); private bP = new THREE.Vector3(); private bT = new THREE.Vector3();
    private want = new THREE.Vector3(); private look = new THREE.Vector3();
    private byPlace = (a: Racer, b: Racer) => b.s - a.s;

    constructor(private env: ChannelEnv) {
        const S = this.S = new Studio(env, '#8fc7f2', '#b9dcf5', 260, 900);
        const G = S.scene;
        const cps: THREE.Vector3[] = [];
        for (let n = 0; n < 14; n++) { const a = n / 14 * Math.PI * 2, r = 1 + 0.22 * Math.sin(a * 2 + 0.6) + 0.12 * Math.sin(a * 3 + 1.9); cps.push(new THREE.Vector3(Math.cos(a) * 230 * r, 0, Math.sin(a) * 150 * r)); }
        const curve = new THREE.CatmullRomCurve3(cps, true, 'centripetal');
        const P = this.P = curve.getSpacedPoints(N).slice(0, N);
        for (let n = 0; n < N; n++) { const t = P[(n + 1) % N]!.clone().sub(P[(n - 1 + N) % N]!).normalize(); this.Tn.push(t); this.Nr.push(new THREE.Vector3(-t.z, 0, t.x)); }
        this.len = curve.getLength();
        // the road, curbs and grass
        const vmat = S.std('#ffffff', { vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
        const strip = (w0: number, w1: number, y: number, colFn: (n: number) => string) => {
            const pos: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color();
            for (let n = 0; n <= N; n++) {
                const i = n % N, p = P[i]!, q = this.Nr[i]!;
                pos.push(p.x + q.x * w0, y, p.z + q.z * w0, p.x + q.x * w1, y, p.z + q.z * w1);
                c.set(colFn(n)); col.push(c.r, c.g, c.b, c.r, c.g, c.b);
                if (n < N) { const b = n * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
            }
            const g = S.geo(new THREE.BufferGeometry());
            g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
            G.add(new THREE.Mesh(g, vmat));
        };
        strip(-9, 9, 0.05, (n) => n < 4 ? (Math.floor(n * 4) % 2 ? '#ffffff' : '#111111') : (Math.floor(n / 6) % 2 ? '#3a3d44' : '#40434b'));
        strip(9, 11, 0.07, (n) => Math.floor(n / 3) % 2 ? '#ffffff' : '#e53935'); strip(-11, -9, 0.07, (n) => Math.floor(n / 3) % 2 ? '#ffffff' : '#e53935');
        strip(-0.4, 0.4, 0.06, (n) => Math.floor(n / 5) % 2 ? '#3a3d44' : '#f5f5f5');
        const grass = new THREE.Mesh(S.geo(new THREE.PlaneGeometry(1400, 1100)), S.std('#5aa845', { roughness: 1 })); grass.rotation.x = -Math.PI / 2; G.add(grass);
        // trees (two instanced meshes) and a start arch
        const spots: [number, number, number, number][] = [];
        for (let n = 0; n < 90; n++) {
            const x = rand(-420, 420), z = rand(-320, 320);
            let near = 1e9; for (let i = 0; i < N; i += 10) near = Math.min(near, (P[i]!.x - x) ** 2 + (P[i]!.z - z) ** 2);
            if (near < 26 * 26) continue;
            spots.push([x, z, rand(5, 7.5), rand(12, 17)]);
        }
        const trunks = new THREE.InstancedMesh(S.geo(new THREE.CylinderGeometry(1, 1.4, 6, 6)), S.std('#6b4426', { roughness: 0.9 }), spots.length);
        const leaves = new THREE.InstancedMesh(S.geo(new THREE.ConeGeometry(1, 1, 7)), S.std('#2f8a3b', { roughness: 0.9 }), spots.length);
        const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
        spots.forEach(([x, z, r, h], i) => {
            trunks.setMatrixAt(i, mx.compose(v.set(x, 3, z), q, sc.set(1, 1, 1)));
            leaves.setMatrixAt(i, mx.compose(v.set(x, 11, z), q, sc.set(r, h, r)));
        });
        G.add(trunks, leaves);
        const s0 = P[0]!, q0 = this.Nr[0]!, arch = S.std('#e53935'), postG = S.geo(new THREE.BoxGeometry(1.4, 14, 1.4));
        for (const sd of [-1, 1]) { const p = new THREE.Mesh(postG, arch); p.position.set(s0.x + q0.x * 12 * sd, 7, s0.z + q0.z * 12 * sd); G.add(p); }
        const ban = new THREE.Mesh(S.geo(new THREE.BoxGeometry(26, 3, 1)), S.std('#111111', { emissive: '#330000' })); ban.position.set(s0.x, 13.5, s0.z); ban.rotation.y = Math.atan2(q0.x, q0.z); G.add(ban);
        // the racers
        const names = shuffled(TV_NAMES);
        this.K = KART_COLORS.slice(0, 6).map(([, col], n) => ({
            n: names[n]!, col, m: buildKartModel(col, randomAvatar(names[n]), String(n + 1), G),
            s: -n * 9 - 6, v: 0, skill: rand(0.93, 1.03), lane: n % 2 ? 3.5 : -3.5, laneT: 0, laneTo: n % 2 ? 3.5 : -3.5, boost: 0, lap: 0, done: 0, drift: 0,
        }));
        this.order = this.K.slice();
    }

    get texture(): THREE.Texture { return this.S.texture; }

    /** where distance s along the track is: the point and the direction (into out vectors); returns the segment */
    private at(s: number, outP: THREE.Vector3, outT: THREE.Vector3): number {
        const u = ((s % this.len) + this.len) % this.len / this.len * N, i = Math.floor(u) % N, j = (i + 1) % N, f = u - Math.floor(u);
        outP.copy(this.P[i]!).lerp(this.P[j]!, f);
        outT.copy(this.Tn[i]!).lerp(this.Tn[j]!, f).normalize();
        return i;
    }
    private curv(s: number, ahead: number): number {
        this.at(s, this.aP, this.aT); this.at(s + ahead, this.bP, this.bT);
        const a = this.aT, b = this.bT;
        return Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
    }

    step(dt: number): void {
        let n = 0;
        for (let rem = Math.min(dt, 0.25); rem > 1e-4; rem -= 0.05) { this.sub(Math.min(0.05, rem)); n++; }
        this.env.tv.stats.steps += n;
        this.drawDt += dt;
    }

    private sub(dt: number): void {
        this.t += dt;
        if (this.state === 'grid') { if (this.t > 3) { this.state = 'race'; this.t = 0; } }
        else if (this.state === 'done') { if (this.t > 7) { this.restart(); this.state = 'grid'; this.t = 0; return; } }
        for (const k of this.K) {
            if (this.state === 'grid') { k.v = 0; continue; }
            const cv = this.curv(k.s, 40), curv = Math.abs(cv);
            let top = 64 * k.skill * (1 - Math.min(0.42, curv * 0.55));
            if (k.boost > 0) { k.boost -= dt; top *= 1.28; } else if (Math.random() < dt * 0.06) k.boost = 1.4;   // mushroom!
            // slipstream: a little faster right behind someone
            for (const o of this.K) if (o !== k) { const gap = o.s - k.s; if (gap > 2 && gap < 14 && Math.abs(o.lane - k.lane) < 3.5) { top *= 1.04; if (gap < 7 && Math.abs(k.laneTo - o.lane) < 3) k.laneTo = o.lane > 0 ? rand(-6.5, -2) : rand(2, 6.5); } }
            if (k.done) top *= 0.5;
            k.v += (top - k.v) * Math.min(1, dt * 0.9);
            k.s += k.v * dt;
            k.laneT -= dt; if (k.laneT <= 0) { k.laneT = rand(2, 5); k.laneTo = clamp(k.laneTo + rand(-3, 3), -6.5, 6.5); }
            k.lane += (k.laneTo - k.lane) * Math.min(1, dt * 1.2);
            k.drift = curv > 0.35 ? Math.sign(cv) * Math.min(0.5, curv * 0.6) : k.drift * (1 - dt * 3);
            const lap = Math.floor(k.s / this.len);
            if (lap > k.lap) { k.lap = lap; if (lap >= LAPS && !k.done) { k.done = this.t + 0.001; if (this.state === 'race') { this.state = 'finish'; this.winner = k; this.ft = 0; } } }
        }
        if (this.state === 'finish') { this.ft += dt; if (this.ft > 6 || this.K.every((k) => k.done)) { this.state = 'done'; this.t = 0; } }
        this.order.sort(this.byPlace);
    }

    private restart(): void {
        const K = shuffled(this.K);
        K.forEach((k, n) => { k.s = -n * 9 - 6; k.v = 0; k.lap = 0; k.done = 0; k.boost = 0; k.lane = k.laneTo = n % 2 ? 3.5 : -3.5; k.skill = rand(0.93, 1.03); });
        this.winner = null;
        this.order.sort(this.byPlace);
    }

    draw(): void {
        const dt = Math.min(0.25, this.drawDt); this.drawDt = 0;
        const P = this.aP, T = this.aT;
        for (const k of this.K) {
            const i = this.at(k.s, P, T); P.addScaledVector(this.Nr[i]!, k.lane);
            k.m.root.position.set(P.x, 0.15, P.z);
            k.m.root.rotation.y = Math.atan2(T.x, T.z) + k.drift * 0.6;
            k.m.body.rotation.z = -k.drift * 0.25;
            for (const w of k.m.wheels) { w.spin.rotation.x += k.v * dt / w.r; if (w.front) w.piv.rotation.y = k.drift * 0.8; }
            for (const f of k.m.flames) { f.visible = k.boost > 0; if (f.visible) f.scale.set(1, 0.7 + Math.random() * 0.6, 1); }
        }
        // camera: chase cam, trackside, overhead, switching every few seconds
        this.camT -= dt;
        if (this.camT <= 0) { this.camT = rand(5, 8); this.cam = (this.cam + 1 + Math.floor(Math.random() * 2)) % 3; this.focus = Math.random() < 0.5 ? 0 : Math.floor(Math.random() * 4); this.side = Math.random() < 0.5 ? -1 : 1; this.fixS = null; }
        const k = this.order[Math.min(this.focus, this.order.length - 1)] ?? this.K[0]!;
        const i = this.at(k.s, P, T); P.addScaledVector(this.Nr[i]!, k.lane);
        const want = this.want, look = this.look;
        look.set(P.x, P.y + 2.5, P.z);
        if (this.state === 'grid' || this.cam === 2) { want.set(P.x * 0.6, 120, P.z * 0.6 + 140); look.copy(P); }
        else if (this.cam === 0) want.copy(P).addScaledVector(T, -22).addScaledVector(this.Nr[i]!, 3).setY(P.y + 8);
        else {
            if (this.fixS === null) this.fixS = k.s + 60;
            const j = this.at(this.fixS, this.bP, this.bT);
            want.copy(this.bP).addScaledVector(this.Nr[j]!, this.side * 20); want.y += 6;
            if (k.s > this.fixS + 30) this.fixS = k.s + 70;
        }
        const kk = this.cam === 1 && this.camPos.distanceTo(want) > 60 ? 1 : 1 - Math.pow(0.05, dt);
        this.camPos.lerp(want, kk); this.camLook.lerp(look, 1 - Math.pow(0.02, dt));
        this.S.cam.position.copy(this.camPos); this.S.cam.lookAt(this.camLook);
        this.S.render(this.env.renderer);
    }

    resize(w: number, h: number, samples: number): void { this.S.resize(w, h, samples); }

    /** the standings, the lap, the countdown and the winner */
    overlay(g: CanvasRenderingContext2D, k: Kit): void {
        const W = OW, H = OH, R = this.order;
        panel(g, k, 24, 90, 262, 24 + R.length * 36, k.plate, 18);
        R.forEach((r, n) => {
            const y = 114 + n * 36;
            // the place in a glossy round badge (gold for the leader), the kart's colour, the name
            g.fillStyle = n === 0 ? k.sun : k.white; g.beginPath(); g.arc(52, y, 14, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = k.ink; g.stroke();
            text(g, k, `${n + 1}`, 52, y + 1, 18, k.ink, 'center', 700, false);
            g.fillStyle = r.col; g.beginPath(); g.roundRect(76, y - 11, 10, 22, 4); g.fill(); g.lineWidth = 2.5; g.stroke();
            text(g, k, r.n.slice(0, 14), 96, y + 1, 19, k.white);
        });
        const lead = R[0], lap = lead ? Math.min(LAPS, Math.max(1, lead.lap + 1)) : 1;
        panel(g, k, W - 214, 90, 190, 48, this.state === 'grid' ? k.tang : k.plate);
        text(g, k, this.state === 'grid' ? 'GET READY' : `LAP ${lap}/${LAPS}`, W - 119, 115, 25, k.white, 'center');
        if (this.state === 'grid') text(g, k, String(Math.max(1, Math.ceil(3 - this.t))), W / 2, H / 2, 110, k.sun, 'center');
        if (this.winner && (this.state === 'finish' || this.state === 'done')) {
            shout(g, k, `${this.winner.n.toUpperCase()} WINS!`, W / 2, H / 2 - 40, 60, k.sun);
            icon(g, k, flagIcon, W / 2, H / 2 + 34, 56);
        }
    }

    dispose(): void {
        for (const k of this.K) disposeKartModel(k.m);
        this.S.dispose();
    }
}

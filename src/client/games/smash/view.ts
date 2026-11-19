// One player on screen: their avatar (a Character) with a racket in the right hand, a team ring at the feet, a
// marker over the head, an ice block when frozen, a gold ring while charging, and an outline in team colour.
//
// The badminton moves (the old smPose): a pose is a set of joint targets and the limbs ease toward it. One-shot
// moves (smash, forehand, lift, set, serve) play from e.act; everything else (ready stance, sprint, shuffle,
// backpedal, dash lunge, jump, spike prep, wind-up, celebrate / slump) comes from what the player is doing now.

import * as THREE from 'three';
import { Character, type AvatarConfig } from '../../engine';
import { clamp, lerp } from '../../engine/math';
import type { World } from '../../engine/world';
import { outline, type CourtFx } from './fx';
import type { Ent, SmashGame } from './game';
import { CHARGE_T, COL, SMS, SPEED } from './rules';
import { std } from './arena';

const POSE0 = { aLx: 0, aLz: 0, aRx: 0, aRz: 0, lLx: 0, lLz: 0, lRx: 0, lRz: 0, bY: 0, bX: 0, bYaw: 0, bZ: 0, hX: 0, hY: 0 };
type Pose = typeof POSE0;
const KEYS = Object.keys(POSE0) as (keyof Pose)[];
const ease = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
/** 0 → 1 between a and b */
const ph = (p: number, a: number, b: number) => ease((p - a) / (b - a));
const V = new THREE.Vector3();

export class PlayerView {
    readonly ch: Character;
    private racket = new THREE.Group();
    private fm: THREE.MeshStandardMaterial;
    private rGlow: THREE.Sprite;
    private head: THREE.Mesh;
    private ringM: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    private glow: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
    private marker: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
    private ice: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
    private outlineMat: THREE.MeshBasicMaterial | null = null;
    private owned: (THREE.BufferGeometry | THREE.Material)[] = [];
    private A: Pose & { ph: number; lx: number; lz: number; vx: number; vz: number; air: boolean; landT: number };
    private fullFx = false;

    constructor(readonly e: Ent, av: AvatarConfig, scene: THREE.Scene, world: World, private G: THREE.Group, private fx: CourtFx, outlineColor: string | null) {
        this.ch = new Character({ parent: scene, world, avatar: av, name: e.mine ? '' : e.name });
        const own = <T extends THREE.BufferGeometry | THREE.Material>(x: T): T => { this.owned.push(x); return x; };
        // the racket (in the arm's space: studs, hanging down from the shoulder)
        const g = this.racket;
        const handle = new THREE.Mesh(own(new THREE.CylinderGeometry(0.16, 0.19, 1.3, 8)), own(std('#222833'))); handle.position.y = -2.2; g.add(handle);
        const shaft = new THREE.Mesh(own(new THREE.CylinderGeometry(0.07, 0.07, 1.0, 6)), own(std('#c8d0da', { metalness: 0.7 }))); shaft.position.y = -3.3; g.add(shaft);
        this.fm = own(std(e.team === 0 ? '#f1c40f' : '#ffffff', { metalness: 0.3, roughness: 0.35 }));
        this.head = new THREE.Mesh(own(new THREE.TorusGeometry(0.75, 0.1, 8, 24)), this.fm); this.head.scale.set(0.8, 1, 1); this.head.position.y = -4.5; g.add(this.head);
        const str = new THREE.Mesh(own(new THREE.CircleGeometry(0.75, 20)), own(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })));
        str.scale.set(0.8, 1, 1); str.position.y = -4.5; g.add(str);
        g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
        // a glow on the head while charging
        this.rGlow = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: fx.dot, color: '#f1c40f', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 })));
        this.rGlow.position.y = -4.5; this.rGlow.scale.setScalar(0.1); g.add(this.rGlow);
        // team ring at the feet, marker over the head, ice block, charge glow (in the stadium group, metres)
        this.ringM = new THREE.Mesh(own(new THREE.RingGeometry(0.38, 0.5, 28)), own(new THREE.MeshBasicMaterial({ color: COL[e.team], transparent: true, opacity: 0.85, depthWrite: false })));
        this.ringM.rotation.x = -Math.PI / 2; G.add(this.ringM);
        this.glow = new THREE.Mesh(own(new THREE.TorusGeometry(0.75, 0.05, 8, 40)), own(new THREE.MeshBasicMaterial({ color: '#f1c40f', transparent: true, opacity: 0 }))); this.glow.rotation.x = Math.PI / 2; G.add(this.glow);
        this.marker = new THREE.Mesh(own(new THREE.ConeGeometry(0.12, 0.2, 3)), own(new THREE.MeshBasicMaterial({ color: COL[e.team] }))); this.marker.rotation.x = Math.PI; G.add(this.marker);
        this.ice = new THREE.Mesh(own(new THREE.BoxGeometry(1.0, 2.1, 1.0)), own(new THREE.MeshStandardMaterial({ color: '#bfefff', transparent: true, opacity: 0.55, roughness: 0.05, emissive: '#5fc8ff', emissiveIntensity: 0.25 })));
        this.ice.visible = false; G.add(this.ice);
        this.A = { ...POSE0, ph: 0, lx: e.body.x, lz: e.body.z, vx: 0, vz: 0, air: false, landT: 0 };
        this.attach(outlineColor);
    }

    private attach(outlineColor: string | null): void {
        this.ch.av.armR.add(this.racket);
        if (outlineColor) this.outlineMat = outline(this.ch.av.root, outlineColor);
        this.ch.av.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.smOut) o.castShadow = true; });
    }

    /** every frame */
    draw(dt: number, t: number, alpha: number, g: SmashGame, aimMate: Ent | null): void {
        const e = this.e, ch = this.ch, r = ch.av.root;
        r.visible = !e.gone;
        if (e.gone) { this.ringM.visible = this.glow.visible = this.marker.visible = this.ice.visible = false; return; }
        r.position.set(lerp(e.prev.x, e.body.x, alpha), lerp(e.prev.y, e.body.y, alpha), lerp(e.prev.z, e.body.z, alpha));
        r.rotation.y = e.prev.yaw + Math.atan2(Math.sin(e.yaw - e.prev.yaw), Math.cos(e.yaw - e.prev.yaw)) * alpha;
        if (ch.bubble) { ch.bubbleT -= dt; }
        this.pose(dt, t, g);
        this.racketFx(dt, t);
        const px = r.position.x / SMS, py = r.position.y / SMS, pz = r.position.z / SMS, chg = e.chargeT || 0;
        this.ringM.visible = this.marker.visible = true;
        this.ringM.position.set(px, 0.02, pz); this.ringM.scale.setScalar((aimMate === e ? 1.5 : 1) / (1 + py * 0.4)); this.ringM.material.color.set(aimMate === e ? '#f1c40f' : COL[e.team]);
        this.marker.position.set(px, py + 2.55 + Math.sin(t * 4 + e.i) * 0.05, pz); this.marker.visible = !e.mine;
        const full = (e.charging && chg >= CHARGE_T) || e.overdrive;
        this.glow.position.set(px, 0.05, pz); this.glow.material.opacity = full ? 0.6 + Math.sin(t * 20) * 0.3 : e.charging ? Math.min(1, chg / CHARGE_T) * 0.35 : 0;
        this.glow.material.color.set(e.overdrive ? '#ff9f43' : '#f1c40f');
        this.ice.visible = e.frozenT > 0; this.ice.position.set(px, py + 1.0, pz);
    }

    private pose(dt: number, t0: number, g: SmashGame): void {
        const e = this.e, av = this.ch.av, A = this.A, S = g.sh, root = av.root;
        // velocity from how the player actually moved (the same for remote players)
        const ivx = dt > 0 ? (root.position.x - A.lx) / dt : 0, ivz = dt > 0 ? (root.position.z - A.lz) / dt : 0; A.lx = root.position.x; A.lz = root.position.z;
        const kv = Math.min(1, dt * 12); A.vx = lerp(A.vx, clamp(ivx, -90, 90), kv); A.vz = lerp(A.vz, clamp(ivz, -90, 90), kv);
        const yaw = root.rotation.y, sp = Math.hypot(A.vx, A.vz) / SMS, fy = Math.sin(yaw), fz = Math.cos(yaw);
        const fwd = (A.vx * fy + A.vz * fz) / SMS, side = (A.vx * fz - A.vz * fy) / SMS;   // m/s ahead / to the left
        const air = root.position.y > 0.3;
        if (A.air && !air) A.landT = 0.18; A.air = air; A.landT = Math.max(0, A.landT - dt);
        const t = t0 + e.i * 0.7, T: Pose = { ...POSE0 }, ws = g.phase, show = ws === 'point' || ws === 'ending' || g.over;
        let k = 14;   // how quickly the limbs follow (per second)
        const ready = () => { T.bY = -0.22 + Math.sin(t * 5) * 0.05; T.lLx = -0.35; T.lRx = 0.3; T.lLz = 0.12; T.lRz = -0.12; T.bX = 0.12; T.aRx = -1.25; T.aRz = -0.25; T.aLx = -0.75; T.aLz = 0.35; };
        if (e.act) { e.act.t += dt; if (e.act.t > e.act.dur) e.act = null; }
        if (e.frozenT > 0) k = 0;   // stuck in the ice, exactly as you were
        else if (e.act) {
            const a = e.act, p = a.t / a.dur;
            k = 30; ready();
            if (a.k === 'smash' || a.k === 'over') {   // overhead: cocked behind the head, whip through, follow down
                const hit = ph(p, 0.05, 0.3), rec = ph(p, 0.55, 1);
                T.aRx = lerp(lerp(-3.6, -0.5, hit), -1.2, rec); T.aRz = lerp(-0.2, 0.35, hit);
                T.aLx = lerp(-2.8, 0.3, hit); T.aLz = 0.3;
                T.bX = lerp(-0.25, a.k === 'smash' ? 0.45 : 0.25, hit) * (1 - rec) + 0.12 * rec;
                T.bYaw = lerp(-0.5, 0.45, hit) * (1 - rec);
                T.lLx = lerp(-0.5, 0.2, hit); T.lRx = lerp(0.4, -0.3, hit);
                if (air) { T.lLx = -0.9; T.lRx = 0.5; }
            } else if (a.k === 'side') {   // forehand: arm out, body unwinds across
                const hit = ph(p, 0.05, 0.35), rec = ph(p, 0.6, 1);
                T.aRx = -1.45; T.aRz = lerp(lerp(-1.3, 0.5, hit), -0.25, rec);
                T.bYaw = lerp(-0.7, 0.6, hit) * (1 - rec);
                T.aLx = -0.9; T.aLz = lerp(0.9, 0.2, hit);
                T.lLx = -0.6; T.lRx = 0.5; T.bY = -0.42; T.bZ = lerp(0.12, -0.1, hit) * (1 - rec);
            } else if (a.k === 'low') {   // lift: low lunge, scoop it up
                const hit = ph(p, 0.08, 0.4);
                T.aRx = lerp(0.9, -2.3, hit); if (p > 0.6) T.aRx = lerp(-2.3, -1.25, ph(p, 0.6, 1)); T.aRz = -0.15;
                T.bY = lerp(-0.85, -0.3, hit); T.bX = lerp(0.45, 0.05, hit);
                T.lLx = -0.95; T.lRx = 0.75; T.aLx = lerp(0.6, -1.2, hit); T.aLz = 0.4;
            } else if (a.k === 'set') {   // two-handed push up, knees then extend
                const up = ph(p, 0.08, 0.35), rec = ph(p, 0.65, 1);
                T.aRx = T.aLx = lerp(lerp(-2.4, -3.05, up), -1.2, rec); T.aRz = 0.25 * (1 - rec); T.aLz = -0.25 * (1 - rec);
                T.bY = lerp(-0.6, 0.15, up) * (1 - rec) - 0.25 * rec; T.bX = lerp(0.1, -0.15, up) * (1 - rec);
                T.hX = -0.45 * (1 - rec); T.lLx = -0.2; T.lRx = 0.2;
            } else if (a.k === 'serve') {   // drop the shuttle, underhand flick
                const hit = ph(p, 0.1, 0.4), rec = ph(p, 0.6, 1);
                T.aRx = lerp(lerp(0.9, -2.0, hit), -1.25, rec); T.aRz = -0.2;
                T.aLx = lerp(-1.4, -0.2, ph(p, 0, 0.15)); T.aLz = 0.2;
                T.bX = lerp(0.25, -0.05, hit); T.bYaw = lerp(-0.35, 0.2, hit) * (1 - rec);
                T.lLx = -0.45; T.lRx = 0.35;
            }
        } else if (show) {   // between points: the winners celebrate, the others slump
            if (e.team === g.ptWinner) { k = 12; T.bY = Math.abs(Math.sin(t * 7)) * 0.5; T.aLz = 2.7 + Math.sin(t * 9) * 0.25; T.aRz = -2.5 - Math.sin(t * 9) * 0.25; T.lLx = Math.sin(t * 7) * 0.3; T.lRx = -T.lLx; if (g.over) T.bYaw = Math.sin(t * 3) * 0.7; T.hX = -0.2; }
            else { k = 5; T.hX = 0.55; T.bX = 0.25; T.aLx = 0.15; T.aRx = -0.3; T.aLz = 0.05; T.aRz = -0.05; T.bY = -0.15; }
        } else if (air) {
            k = 16;
            const prep = e.charging || (S.py > e.p.y + 2 && Math.hypot(S.px - e.p.x, S.pz - e.p.z) < 3.5);
            if (prep) { T.aRx = -3.6; T.aRz = -0.2; T.aLx = -2.9; T.aLz = 0.25; T.bX = -0.22; T.bYaw = -0.45; T.lLx = -0.9; T.lRx = 0.45; T.hX = -0.35; }   // spike prep: off-arm points up at it
            else { const up = e.body.vy > 0; T.aRx = up ? -2.4 : -1.6; T.aLx = up ? -2.2 : -1.2; T.aLz = 0.6; T.aRz = -0.5; T.lLx = -0.8; T.lRx = up ? 0.2 : -0.4; T.bX = 0.1; }
        } else if (sp > SPEED * 1.6) {   // dash: a low lunge, arms trailing
            k = 25;
            const ahead = fwd >= Math.abs(side) * 0.6;
            T.bY = -0.6; T.bX = ahead ? 0.55 : 0.2; T.lLx = -1.05; T.lRx = 0.9; T.aLx = 0.9; T.aRx = 0.6; T.aRz = -0.4; T.aLz = 0.3;
            if (!ahead) { T.bZ = side > 0 ? -0.35 : 0.35; T.lLz = side > 0 ? 0.6 : 0.1; T.lRz = side > 0 ? -0.1 : -0.6; }
        } else if (e.charging) {   // winding up: wide base, racket back, off-arm aiming
            k = 10; const c = clamp(e.chargeT / CHARGE_T, 0, 1);
            T.bY = -0.5 + Math.sin(t * 30) * 0.02 * c; T.lLx = -0.55; T.lRx = 0.5; T.lLz = 0.2; T.lRz = -0.2;
            T.aRx = lerp(-1.6, -3.5, c); T.aRz = -0.2; T.aLx = -2.0; T.aLz = 0.3; T.bYaw = -0.5 * c; T.bX = -0.12 * c; T.hX = -0.25;
        } else if (S.held === e && ws === 'serve') {   // serving: shuttle held out, racket back
            ready(); T.aLx = -1.35; T.aLz = 0.15; T.aRx = 0.6; T.aRz = -0.35; T.bX = 0.2; T.bYaw = -0.25;
        } else if (sp > 1.2) {
            const runK = clamp(sp / SPEED, 0.3, 1.3);
            k = 18;
            if (Math.abs(side) > Math.abs(fwd) * 1.2) {   // side shuffle
                A.ph += dt * (6 + sp * 1.4);
                const s = Math.sin(A.ph);
                ready(); T.lLx = T.lRx = 0; T.lLz = 0.15 + Math.max(0, s) * 0.45; T.lRz = -0.15 - Math.max(0, -s) * 0.45;
                T.bY = -0.4 + Math.abs(Math.cos(A.ph)) * 0.18; T.bZ = (side > 0 ? -1 : 1) * 0.12;
            } else if (fwd < -1) {   // backpedal
                A.ph += dt * (5 + sp * 1.2);
                const s = Math.sin(A.ph);
                ready(); T.lLx = s * 0.55; T.lRx = -s * 0.55; T.bX = -0.12; T.bY = -0.25 + Math.abs(s) * 0.12; T.aLx = -0.9 + s * 0.3;
            } else {   // sprint: lean in, big strides, off-arm pumping, racket held up
                A.ph += dt * (4 + sp * 1.25);
                const s = Math.sin(A.ph);
                T.lLx = s * 1.05 * runK; T.lRx = -s * 1.05 * runK;
                T.aLx = -s * 1.2 * runK - 0.3; T.aLz = 0.15; T.aRx = -1.1 + s * 0.35 * runK; T.aRz = -0.3;
                T.bX = 0.28 * runK; T.bY = Math.abs(Math.cos(A.ph)) * 0.3 * runK - 0.1; T.bZ = Math.sin(A.ph) * 0.04; T.hX = -0.15;
            }
        } else ready();
        if (k > 0) {
            if (A.landT > 0) T.bY -= 0.45 * (A.landT / 0.18);   // landing dip
            if (e.slowT > 3.3) { T.aLz = 1.3 + Math.sin(t * 25) * 0.5; T.aRz = -1.3 - Math.sin(t * 25) * 0.5; T.bZ = Math.sin(t * 15) * 0.15; }   // rattled by a Tremor
            if (!show) {   // eyes on the shuttle
                const dx = S.px - e.p.x, dz = S.pz - e.p.z, rel = Math.atan2(dx, dz) - yaw - T.bYaw;
                T.hY = clamp(Math.atan2(Math.sin(rel), Math.cos(rel)), -0.9, 0.9);
                T.hX -= clamp(Math.atan2(S.py - e.p.y - 1.6, Math.hypot(dx, dz) + 0.5), -0.5, 0.7) * 0.8;
            }
            const f = 1 - Math.exp(-k * dt);
            for (const key of KEYS) A[key] = lerp(A[key], T[key], f);
        }
        av.armL.rotation.x = A.aLx; av.armL.rotation.z = A.aLz; av.armR.rotation.x = A.aRx; av.armR.rotation.z = A.aRz;
        av.legL.rotation.x = A.lLx; av.legL.rotation.z = A.lLz; av.legR.rotation.x = A.lRx; av.legR.rotation.z = A.lRz;
        av.body.position.y = A.bY; av.body.rotation.set(A.bX, A.bYaw, A.bZ);
        av.headPivot.rotation.x = A.hX; av.headPivot.rotation.y = A.hY; av.headPivot.rotation.z = 0;
    }

    /** charging: the racket head glows brighter, sparks fly and it starts to shake; full charge pulses gold with sparkles */
    private racketFx(dt: number, t: number): void {
        const e = this.e, c = e.charging ? clamp(e.chargeT / CHARGE_T, 0, 1) : 0, full = (e.charging && c >= 1) || e.overdrive;
        this.fm.emissive.set(full ? '#f1c40f' : c > 0 ? '#ffd76a' : e.curveShots > 0 ? '#9b59ff' : '#000000');
        this.fm.emissiveIntensity = full ? 1.4 + Math.sin(t * 22) * 0.6 : c > 0 ? 0.3 + c * 1.1 : 0.9;
        const gm = this.rGlow.material;
        gm.opacity = full ? 0.75 + Math.sin(t * 22) * 0.25 : c * 0.6;
        gm.color.set(e.overdrive ? '#ff9f43' : full ? '#ffe680' : '#f1c40f');
        this.rGlow.scale.setScalar(full ? 3.4 + Math.sin(t * 22) * 0.5 : 0.6 + c * 2.4);
        this.head.scale.set(0.8, 1, 1).multiplyScalar(full ? 1.06 + Math.sin(t * 22) * 0.04 : 1);
        if (c > 0 || e.overdrive) {
            if (c > 0.3 && !full) this.A.aRx += (Math.random() - 0.5) * 0.04 * c;   // a little shake while it builds
            const rate = full ? 0.9 : c * 0.45;
            if (Math.random() < rate) {
                this.headPoint();
                this.fx.burst(V.x, V.y, V.z, full ? 3 : 1, full ? (Math.random() < 0.5 ? '#f1c40f' : '#ffffff') : '#ffd76a', full ? 2.2 : 1.2, full ? 1.5 : 0.8, full ? 0.45 : 0.3, 1);
            }
        }
        if (full && !this.fullFx) { this.fullFx = true; this.headPoint(); this.fx.burst(V.x, V.y, V.z, 18, '#f1c40f', 3, 2, 0.5, 1); }
        if (!full) this.fullFx = false;
        void dt;
    }

    /** the racket head, in the stadium group's metres (into V) */
    private headPoint(): void { this.head.getWorldPosition(V); this.G.worldToLocal(V); }

    dispose(): void {
        this.racket.removeFromParent();
        for (const o of [this.ringM, this.glow, this.marker, this.ice]) o.removeFromParent();
        for (const x of this.owned) x.dispose();
        this.outlineMat?.dispose();
        this.ch.dispose();
    }
}

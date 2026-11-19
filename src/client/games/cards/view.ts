// The table in 3D, drawn from the public state for everyone (players and watchers alike): the bots in their
// chairs, every hand face down in front of its owner, the pile, the called cards flipping up, the rank plate, the
// turn ring, the Jelly Dials spinning, buckets tipping, the jelly dropping on whoever lost, and the goo.

import * as THREE from 'three';
import { Character } from '../../engine/character';
import { Effects } from '../../engine/fx';
import { clamp, lerp, seededRng } from '../../engine/math';
import { fixAvatar, randomAvatar } from '../../engine/avatar/items';
import type { TownScene } from '../../town/town';
import { backCanvas, drawDial, faceCanvas, markCanvas, plateCanvas } from './art';
import { addCafe, cafeOf, type CafeProps } from './cafe';
import { CSX, CSY, CSZ, CS_TOP, SEATS } from './consts';
import { isOk, rankOf, type PubState } from './rules';
import type { CardSound } from './sound';
import { CAFE } from './spot';

const ease3 = (k: number): number => 1 - Math.pow(1 - k, 3);
const V = new THREE.Vector3();

interface Anim { from: THREE.Vector3; ry: number; t: number; dur: number }
interface Reveal { cards: number[]; rank: number; t: number; ft: number; fade: boolean; sprites: THREE.Sprite[]; marks: THREE.Sprite[] }
export interface SpinAnim { s: number; k: number; hit: 0 | 1; slot: number; t: number; dur: number; a0: number; a1: number }
interface JelState { on: boolean; landed: boolean; y: number; vy: number; t: number }
interface Goo { m: THREE.Mesh; v: THREE.Vector3; t: number; stuck: boolean }
interface BucketState { tip: number }

export interface ViewHooks {
    sound(k: CardSound): void;
    /** the character in seat s right now (me, another player, or one of this view's bots) */
    charOf(s: number): Character | null;
    /** fewer bits on low quality */
    low(): boolean;
    /** no shaking and swooping */
    reduced: boolean;
    /** a jelly just landed on seat s */
    onSplat(s: number): void;
}

/** a bot's look: the same on every screen, from its name */
export function botAvatar(name: string, user: string) {
    let h = 2166136261;
    for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const av = fixAvatar(randomAvatar(name, seededRng(h >>> 0)));
    if (user) av.user = user;
    return av;
}

export class TableView {
    cafe: CafeProps | null = null;
    /** the bots sitting at the table (by seat) */
    readonly bots: (Character | null)[] = [null, null, null, null];
    spin: SpinAnim | null = null;
    readonly jel: JelState[] = [0, 1, 2, 3].map(() => ({ on: false, landed: false, y: 0, vy: 0, t: 0 }));
    private hand3d: THREE.Mesh[][] = [[], [], [], []];
    private pile3d: THREE.Mesh[] = [];
    private prevN = [0, 0, 0, 0];
    private prevPile = 0;
    private rev: Reveal | null = null;
    private goo: Goo[] = [];
    private buckets: BucketState[] = [0, 1, 2, 3].map(() => ({ tip: 0 }));
    private slumped = new Set<Character>();
    private t = 0;
    private plateRank = -1;
    private root = new THREE.Group();
    private fx: Effects;
    // art, made once per match
    private cardGeo = new THREE.BoxGeometry(0.92, 0.035, 1.28);
    private faceTex: THREE.CanvasTexture[];
    private backTex: THREE.CanvasTexture;
    private markTex: THREE.CanvasTexture[];
    private plateTex: THREE.CanvasTexture[];
    private cardMats: THREE.Material[];
    private edgeMat: THREE.MeshStandardMaterial;
    private backMat: THREE.MeshStandardMaterial;
    private gooGeo = [0.18, 0.24, 0.3].map((r) => new THREE.SphereGeometry(r, 7, 5));
    private tmp = new THREE.Object3D();

    constructor(private town: TownScene, private h: ViewHooks) {
        addCafe(town);
        this.cafe = cafeOf(town);
        town.scene.add(this.root);
        this.fx = new Effects(this.root);
        const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
        this.faceTex = [0, 1, 2, 3].map((r) => tex(faceCanvas(r)));
        this.backTex = tex(backCanvas());
        this.markTex = [tex(markCanvas(false)), tex(markCanvas(true))];
        this.plateTex = [0, 1, 2].map((r) => tex(plateCanvas(r)));
        this.edgeMat = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.6 });
        this.backMat = new THREE.MeshStandardMaterial({ map: this.backTex, roughness: 0.55 });
        const e = this.edgeMat;
        this.cardMats = [e, e, this.backMat, e, e, e];
    }

    private card(): THREE.Mesh {
        const m = new THREE.Mesh(this.cardGeo, this.cardMats);
        m.castShadow = !this.h.low(); m.visible = false;
        this.root.add(m);
        return m;
    }

    private handPose(s: number, j: number, n: number, m: THREE.Object3D): void {
        const S = SEATS[s]!, off = (j - (n - 1) / 2) * 0.6;
        m.position.set(CSX + S.ox * 2.2 + S.px * off, CS_TOP + 0.03 + j * 0.004, CSZ + S.oz * 2.2 + S.pz * off);
        m.rotation.set(0, S.yaw + (j - (n - 1) / 2) * 0.14, 0);
    }

    private pilePose(k: number, m: THREE.Object3D): void {
        const a = k * 2.39996, r = 0.15 + ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.6;
        m.position.set(CSX + Math.cos(a) * r, CS_TOP + 0.03 + k * 0.036, CSZ + Math.sin(a) * r);
        m.rotation.set(0, k * 1.7, 0);
    }

    /** move toward the pose, flying from where the card came from in a little arc */
    private animTo(m: THREE.Mesh, dt: number, pose: (m: THREE.Object3D) => void): void {
        pose(m);
        const a = m.userData.a as Anim | null | undefined;
        if (!a) return;
        a.t += dt;
        if (a.t < 0) { m.visible = false; return; }
        const k = clamp(a.t / a.dur, 0, 1), e = ease3(k);
        m.position.set(lerp(a.from.x, m.position.x, e), lerp(a.from.y, m.position.y, e) + Math.sin(k * Math.PI) * 0.9, lerp(a.from.z, m.position.z, e));
        m.rotation.y = lerp(a.ry, m.rotation.y, e);
        if (k >= 1) m.userData.a = null;
    }

    // ---------- things that happen ----------
    /** the called cards fly up and flip so everyone can read them */
    startReveal(cards: number[], rank: number): void {
        this.endReveal();
        this.rev = { cards: cards.slice(0, 3), rank, t: 0, ft: 0, fade: false, sprites: [], marks: [] };
    }
    fadeReveal(): void { if (this.rev) this.rev.fade = true; }
    private endReveal(): void {
        const R = this.rev; if (!R) return;
        for (const sp of [...R.sprites, ...R.marks]) { sp.removeFromParent(); sp.material.dispose(); }
        this.rev = null;
    }

    startSpin(s: number, k: number, hit: 0 | 1, slot: number): void {
        const D = this.cafe?.dial[s]; if (!D) return;
        const a0 = D.ang % (Math.PI * 2), target = (slot + 0.5 + (Math.random() - 0.5) * 0.6) * Math.PI / 3;
        this.spin = { s, k, hit, slot, t: 0, dur: 3.0, a0, a1: target + Math.PI * 2 * 4 + (target < a0 ? Math.PI * 2 : 0) };
        D.ang = a0;
    }

    dropJelly(s: number): void {
        const J = this.jel[s]!, G = this.cafe?.jel[s];
        if (!G || J.on) return;
        J.on = true; J.landed = false; J.t = 0; J.vy = 0; J.y = 10.3;
        G.g.visible = true; G.g.position.set(SEATS[s]!.x, J.y, SEATS[s]!.z); G.g.scale.set(0.8, 0.8, 0.8);
        this.buckets[s]!.tip = 1.2;
        this.h.sound('whistle');
    }

    confetti(s: number): void {
        const ch = this.h.charOf(s);
        const p = ch ? ch.focus(V) : V.set(SEATS[s]!.x, SEATS[s]!.y + 4, SEATS[s]!.z);
        this.fx.confetti(p.x, p.y, p.z);
    }

    private splat(s: number, at: THREE.Vector3): void {
        this.h.sound('splat');
        this.h.onSplat(s);
        const mat = this.cafe?.jel[s]?.mat; if (!mat) return;
        const n = this.h.low() ? 8 : 22;
        for (let i = 0; i < n; i++) {
            const m = new THREE.Mesh(this.gooGeo[i % 3]!, mat);
            m.position.copy(at);
            const a = Math.random() * Math.PI * 2, sp = 6 + Math.random() * 10;
            this.root.add(m);
            this.goo.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, 8 + Math.random() * 12, Math.sin(a) * sp), t: Math.random() * 2, stuck: false });
        }
        while (this.goo.length > 70) this.goo.shift()!.m.removeFromParent();
    }

    // ---------- every frame ----------
    /** `hideSeat`: my own seat's rig, dial, bucket and jelly aren't drawn (they'd fill my seat's camera) */
    update(dt: number, P: PubState | null, camera: THREE.Camera, hideSeat: number): void {
        if (!this.cafe) { addCafe(this.town); this.cafe = cafeOf(this.town); if (!this.cafe) return; }
        this.t += dt;
        const on = !!P && P.ph !== 'res';
        for (let s = 0; s < 4; s++) CAFE.busy[s] = !!P?.pl[s] && !P.pl[s]!.left;
        this.syncBots(P, dt);
        this.syncCards(P, on, dt);
        this.syncDials(P, dt, hideSeat);
        this.syncJelly(P, dt, hideSeat);
        this.syncReveal(on, dt, camera);
        const C = this.cafe;
        // the rank plate over the table, and the ring at the seat whose turn it is
        C.plate.visible = on && hideSeat < 0;   // seated players have the rank in the HUD
        if (on && P) {
            if (this.plateRank !== P.rank) { this.plateRank = P.rank; (C.plate.material as THREE.SpriteMaterial).map = this.plateTex[P.rank] ?? this.plateTex[0]!; C.plate.material.needsUpdate = true; }
            C.plate.position.set(CSX, CS_TOP + 5.3 + (this.h.reduced ? 0 : Math.sin(this.t * 1.6) * 0.15), CSZ);
        }
        const ringOn = on && P!.ph === 'turn' && !!P!.pl[P!.turn];
        C.ring.visible = ringOn;
        if (ringOn) { const S = SEATS[P!.turn]!, k = 1 + (this.h.reduced ? 0 : Math.sin(this.t * 6) * 0.08); C.ring.position.set(CSX + S.ox * 2.2, CS_TOP + 0.02, CSZ + S.oz * 2.2); C.ring.scale.set(k, k, 1); }
        // goo
        for (let i = this.goo.length - 1; i >= 0; i--) {
            const g = this.goo[i]!; g.t += dt;
            if (!g.stuck) {
                g.v.y -= 40 * dt; g.m.position.addScaledVector(g.v, dt);
                const onTable = Math.hypot(g.m.position.x - CSX, g.m.position.z - CSZ) < 3.3, floor = onTable ? CS_TOP + 0.04 : CSY + 0.04;
                if (g.m.position.y <= floor) { g.m.position.y = floor; g.stuck = true; g.m.scale.set(1.6, 0.25, 1.6); }
            }
            if (g.t > 9) { g.m.scale.multiplyScalar(1 - dt * 2); if (g.t > 11) { g.m.removeFromParent(); this.goo.splice(i, 1); } }
        }
        this.fx.update(dt);
    }

    private syncBots(P: PubState | null, dt: number): void {
        for (let s = 0; s < 4; s++) {
            const q = P?.pl[s] && P.pl[s]!.bot && !P.pl[s]!.left ? P.pl[s]! : null;
            let ch = this.bots[s] ?? null;
            if (ch && (!q || ch.name !== q.nm)) { this.slumped.delete(ch); ch.dispose(); this.bots[s] = ch = null; }
            if (q && !ch) {
                ch = new Character({ parent: this.root, world: this.town.world, avatar: botAvatar(q.nm, q.user) });
                const seat = CAFE.seats[s]!;
                if (seat.by && seat.by !== ch) seat.by = null;
                ch.sit(seat);
                ch.snap();
                this.bots[s] = ch;
            }
            if (ch) ch.animate(dt, this.t, 1);
        }
    }

    private syncCards(P: PubState | null, on: boolean, dt: number): void {
        const pile = on ? P!.pile : 0;
        // a new round: the old pile is swept away
        if (pile < this.prevPile) for (const m of this.pile3d) m.userData.a = null;
        for (let s = 0; s < 4; s++) {
            const q = on ? P!.pl[s] : null, n = q && !q.out ? q.n : 0, arr = this.hand3d[s]!;
            while (arr.length < n) arr.push(this.card());
            if (n > this.prevN[s]!) for (let j = this.prevN[s]!; j < n; j++) arr[j]!.userData.a = { from: new THREE.Vector3(CSX, CS_TOP + 0.3, CSZ), ry: 0, t: -(j * 0.09 + s * 0.04), dur: 0.38 } satisfies Anim;
            for (let j = 0; j < arr.length; j++) { const m = arr[j]!; m.visible = j < n; if (j < n) this.animTo(m, dt, (mm) => this.handPose(s, j, n, mm)); }
            this.prevN[s] = n;
        }
        while (this.pile3d.length < pile) this.pile3d.push(this.card());
        if (pile > this.prevPile && P?.last) {
            const S = P.last.s, n0 = this.prevPile, hn = (P.pl[S]?.n ?? 0) + (pile - n0);
            for (let k = n0; k < pile; k++) {
                this.handPose(S, Math.min(hn - 1, hn - 1 - (k - n0)), Math.max(1, hn), this.tmp);
                this.pile3d[k]!.userData.a = { from: this.tmp.position.clone(), ry: this.tmp.rotation.y, t: -(k - n0) * 0.07, dur: 0.42 } satisfies Anim;
            }
        }
        // the cards flipped up for a call are drawn by the reveal instead
        const hideTop = this.rev && !this.rev.fade ? this.rev.cards.length : 0;
        for (let k = 0; k < this.pile3d.length; k++) { const m = this.pile3d[k]!; m.visible = k < pile - hideTop; if (k < pile) this.animTo(m, dt, (mm) => this.pilePose(k, mm)); }
        this.prevPile = pile;
    }

    private syncDials(P: PubState | null, dt: number, hideSeat: number): void {
        const C = this.cafe!;
        for (let s = 0; s < 4; s++) {
            const D = C.dial[s]!, q = P?.pl[s];
            const sp = this.spin && this.spin.s === s ? this.spin : null;
            const k = sp ? sp.k : q ? Math.min(6, q.dk + (q.out ? 0 : 1)) : 1;
            if (k !== D.k) { D.k = k; drawDial(D.ctx, k); D.tex.needsUpdate = true; }
            if (sp) {
                sp.t += dt;
                const a = lerp(sp.a0, sp.a1, ease3(clamp(sp.t / sp.dur, 0, 1)));
                if (Math.floor(a / (Math.PI / 3)) !== Math.floor(D.ang / (Math.PI / 3)) && sp.t < sp.dur) this.h.sound('tick');
                D.ang = a;
                if (sp.t > sp.dur + 2.6) this.spin = null;
            }
            D.disc.rotation.z = D.ang;
            // the bucket shakes while its dial spins, and tips over on a dunk
            const B = this.buckets[s]!, S = SEATS[s]!;
            B.tip = Math.max(0, B.tip - dt);
            const shake = sp && sp.t < sp.dur && !this.h.reduced ? Math.sin(this.t * 40) * 0.05 : 0;
            const tipA = B.tip > 0 ? Math.sin(Math.min(1, (1.2 - B.tip) / 0.25) * Math.PI / 2) * 1.9 : 0;
            const bk = C.bucket[s]!;
            bk.g.rotation.set(-S.pz * (tipA + shake), 0, S.px * (tipA + shake));
            bk.lid.visible = !this.jel[s]!.on;
            const show = s !== hideSeat;
            C.rig[s]!.visible = show; D.g.visible = show; bk.g.visible = show;
        }
    }

    private syncJelly(P: PubState | null, dt: number, hideSeat: number): void {
        const C = this.cafe!;
        for (let s = 0; s < 4; s++) {
            const J = this.jel[s]!, G = C.jel[s]!, q = P?.pl[s], ch = this.h.charOf(s);
            const dunked = !!(q && q.out && !q.left && ch);
            if (dunked && !J.on) { J.on = true; J.landed = true; J.t = 5; }   // came in late: it's already there
            if (!dunked && J.on) J.on = false;
            G.g.visible = J.on && s !== hideSeat;
            if (ch) {   // slump in your seat while you're jellied
                const want = dunked && J.landed ? 0.55 : 0;
                ch.av.body.rotation.x = lerp(ch.av.body.rotation.x, want, 1 - Math.pow(0.02, dt));
                if (want) this.slumped.add(ch);
            }
            if (!J.on) continue;
            const head = ch ? ch.av.headPivot.getWorldPosition(V).add(new THREE.Vector3(0, 0.95, 0)) : V.set(SEATS[s]!.x, SEATS[s]!.y + 3.6, SEATS[s]!.z);
            J.t += dt;
            if (!J.landed) {
                J.vy -= 60 * dt; J.y += J.vy * dt;
                G.g.position.set(head.x, J.y, head.z);
                if (J.y <= head.y) { J.landed = true; J.t = 0; this.splat(s, head.clone()); }
            } else {
                const w = this.h.reduced ? 0 : Math.exp(-J.t * 3.2) * Math.cos(J.t * 15), idle = this.h.reduced ? 0 : Math.sin(this.t * 3 + s) * 0.03;
                G.g.position.copy(head);
                G.g.scale.set(1 + w * 0.4 + idle, 1 - w * 0.45 - idle, 1 + w * 0.4 + idle);
            }
        }
        for (const ch of this.slumped) {
            let still = false;
            for (let s = 0; s < 4; s++) if (this.h.charOf(s) === ch && this.jel[s]!.on) still = true;
            if (!still) { ch.av.body.rotation.x = lerp(ch.av.body.rotation.x, 0, 0.2); if (Math.abs(ch.av.body.rotation.x) < 0.01) { ch.av.body.rotation.x = 0; this.slumped.delete(ch); } }
        }
    }

    private syncReveal(on: boolean, dt: number, camera: THREE.Camera): void {
        const R = this.rev;
        if (!R) return;
        if (!on) R.fade = true;
        R.t += dt;
        if (!R.sprites.length) {
            R.sprites = R.cards.map(() => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.backTex, transparent: true })); sp.scale.set(1.25, 1.75, 1); this.root.add(sp); return sp; });
            R.marks = R.cards.map((c) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.markTex[isOk(c, R.rank) ? 1 : 0], transparent: true, depthTest: false })); sp.scale.set(0.6, 0.6, 1); sp.renderOrder = 5; sp.visible = false; this.root.add(sp); return sp; });
        }
        if (R.fade) R.ft += dt;
        const n = R.cards.length, right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0); right.y = 0; right.normalize();
        const rise = ease3(clamp(R.t / 0.5, 0, 1)), alpha = R.fade ? 1 - clamp(R.ft / 0.4, 0, 1) : 1;
        R.sprites.forEach((sp, j) => {
            const fk = clamp((R.t - 0.55 - j * 0.18) / 0.3, 0, 1), sx = Math.abs(Math.cos(fk * Math.PI));
            const mat = sp.material;
            if (fk >= 0.5 && mat.map === this.backTex) { mat.map = this.faceTex[rankOf(R.cards[j]!)]!; mat.needsUpdate = true; this.h.sound('flip'); }
            const off = (j - (n - 1) / 2) * 1.45;
            sp.position.set(CSX + right.x * off, CS_TOP + 0.4 + rise * 2.0, CSZ + right.z * off);
            sp.scale.set(1.25 * Math.max(0.04, sx), 1.75, 1); mat.opacity = alpha;
            const mk = R.marks[j]!;
            mk.visible = fk >= 1 && R.t > 1.3; mk.position.copy(sp.position).add(new THREE.Vector3(right.x * 0.5, -0.75, right.z * 0.5)); mk.material.opacity = alpha;
        });
        if (R.fade && R.ft > 0.45) this.endReveal();
    }

    /** the spin or dunk the camera should look at */
    drama(): { s: number; t: number; dur: number } | null { return this.spin; }

    dispose(): void {
        this.endReveal();
        for (const ch of this.slumped) ch.av.body.rotation.x = 0;
        this.slumped.clear();
        for (let s = 0; s < 4; s++) { const b = this.bots[s]; if (b) b.dispose(); this.bots[s] = null; CAFE.busy[s] = false; }
        for (const g of this.goo) g.m.removeFromParent();
        this.goo = [];
        this.fx.dispose();
        this.root.removeFromParent();
        const C = this.cafe;
        if (C) {
            for (let s = 0; s < 4; s++) {
                const D = C.dial[s]!; D.k = 1; D.ang = 0; drawDial(D.ctx, 1); D.tex.needsUpdate = true; D.disc.rotation.z = 0;
                C.bucket[s]!.g.rotation.set(0, 0, 0); C.bucket[s]!.lid.visible = true;
                C.jel[s]!.g.visible = false;
                C.rig[s]!.visible = true; D.g.visible = true; C.bucket[s]!.g.visible = true;
            }
            C.plate.visible = false; (C.plate.material as THREE.SpriteMaterial).map = null; C.ring.visible = false;
        }
        for (const t of [...this.faceTex, this.backTex, ...this.markTex, ...this.plateTex]) t.dispose();
        this.edgeMat.dispose(); this.backMat.dispose(); this.cardGeo.dispose();
        for (const g of this.gooGeo) g.dispose();
    }
}

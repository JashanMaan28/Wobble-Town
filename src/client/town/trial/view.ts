// What the Festival Dash looks like in the town: the start and finish arch (model.ts; it has colliders, like any
// post) and, only while you race, the guidance: the gate you're heading for as a tangerine hoop with its number and a
// beam of light over it, the gate after it as a faint cream hoop, and chevrons on the ground from the last gate to
// the next. None of the guidance is solid and none of it casts a shadow; when you're not racing it's all hidden, so
// the plaza looks as it always does apart from the arch.

import * as THREE from 'three';
import type { TownBuildContext } from '../build';
import { guidePath, type Course, type Gate } from './course';
import { archMaterial, loadFootrace } from './model';

/** the hoops' posts are this tall; the arc on top has the gate's half width as its radius */
const POLE_H = 4.5;
const MAX_CHEVRONS = 48;
const CHEVRON_STEP = 4.2;
/** just above the lawn (0.25) and the paving */
const GROUND_Y = 0.3;

const TANG = new THREE.Color('#ff7b2e'), CREAM = new THREE.Color('#fff3dc'), SUN = new THREE.Color('#ffc23d'), DIM = new THREE.Color('#5a3a22');

/** how high a gate's number badge floats (the finish's flag disc floats over the arch) */
export const badgeY = (g: Gate): number => POLE_H + g.half + 2.2;
export const BADGE_FINISH_Y = 11.6;

interface GateFx { root: THREE.Group; badge: THREE.Sprite | null; badgeMat: THREE.SpriteMaterial | null; hoop: THREE.Object3D[] }

/** the yaw that turns a model's -z (its forward) to point along (nx, nz) */
export const yawFor = (nx: number, nz: number): number => Math.atan2(-nx, -nz);

export class TrialView {
    readonly root = new THREE.Group();
    private gates: GateFx[] = [];
    private beacon!: THREE.Mesh;
    private beaconMat!: THREE.MeshBasicMaterial;
    private chev!: THREE.InstancedMesh;
    private chevCount = 0;
    private hoopNext!: THREE.MeshBasicMaterial;
    private hoopDeck!: THREE.MeshBasicMaterial;
    private curtainNext!: THREE.MeshBasicMaterial;
    private curtainDeck!: THREE.MeshBasicMaterial;
    private target = -1;
    private deck = -1;
    private time = 0;
    private tmpColor = new THREE.Color();
    private archModel: THREE.Group | null = null;

    constructor(readonly course: Course) {
        this.root.name = 'festival-dash';
    }

    /** build the arch (with its colliders) and the hidden guidance; once, when the town is built */
    build(c: TownBuildContext): void {
        const own = <T extends { dispose(): void }>(x: T) => c.lib.own(x);
        c.root.add(this.root);
        this.buildArch(c, own);
        // the guidance's looks (unlit: they read the same by day and by night)
        this.hoopNext = own(new THREE.MeshBasicMaterial({ color: TANG }));
        this.hoopDeck = own(new THREE.MeshBasicMaterial({ color: CREAM, transparent: true, opacity: 0.5, depthWrite: false }));
        const fade = own(gradientTexture());
        this.curtainNext = own(new THREE.MeshBasicMaterial({ color: TANG, alphaMap: fade, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
        this.curtainDeck = own(new THREE.MeshBasicMaterial({ color: CREAM, alphaMap: fade, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
        const pole = own(new THREE.CylinderGeometry(0.16, 0.22, POLE_H, 10).translate(0, POLE_H / 2, 0));
        this.course.gates.forEach((g, i) => this.gates.push(this.buildGate(g, i, pole, own)));
        // the beam over the next gate: an open tube fading upward, added on top of the scene
        const beamTex = own(gradientTexture(true));
        this.beaconMat = own(new THREE.MeshBasicMaterial({ color: TANG, alphaMap: beamTex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
        this.beacon = new THREE.Mesh(own(new THREE.CylinderGeometry(1.2, 1.2, 70, 20, 1, true).translate(0, 35, 0)), this.beaconMat);
        this.beacon.visible = false; this.beacon.renderOrder = 3;
        this.root.add(this.beacon);
        // the chevrons on the ground, pointing the way
        const chevMat = own(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetUnits: -40 }));
        this.chev = new THREE.InstancedMesh(own(chevronGeometry()), chevMat, MAX_CHEVRONS);
        this.chev.count = 0; this.chev.visible = false; this.chev.frustumCulled = false; this.chev.renderOrder = 2;
        for (let i = 0; i < MAX_CHEVRONS; i++) this.chev.setColorAt(i, TANG);
        this.root.add(this.chev);
        for (const o of [this.beacon, this.chev]) { o.castShadow = false; o.receiveShadow = false; }
        this.root.traverse((o) => { o.castShadow = false; });
    }

    private buildArch(c: TownBuildContext, own: <T extends { dispose(): void }>(x: T) => T): void {
        const g = this.course.gates[0]!, yaw = yawFor(g.nx, g.nz);
        const arch = new THREE.Group();
        arch.position.set(g.x, 0.06, g.z); arch.rotation.y = yaw;
        this.root.add(arch);
        // the posts are solid: a box round each plinth (the line between them is open)
        const rx = Math.cos(yaw), rz = -Math.sin(yaw);
        for (const s of [-1, 1]) {
            const x = g.x + rx * 5 * s, z = g.z + rz * 5 * s;
            c.world.solid(x - 0.75, 0, z - 0.75, x + 0.75, 10.2, z + 0.75, null);
        }
        // plain posts and a bar until the model is here
        const simple = new THREE.Group();
        const post = own(new THREE.CylinderGeometry(0.3, 0.45, 9.4, 10).translate(0, 4.7, 0));
        const postM = own(new THREE.MeshStandardMaterial({ color: '#f5e4c8', roughness: 0.6 }));
        const barM = own(new THREE.MeshStandardMaterial({ color: '#13586a', roughness: 0.4 }));
        for (const s of [-1, 1]) { const m = new THREE.Mesh(post, postM); m.position.x = 5 * s; simple.add(m); }
        const bar = new THREE.Mesh(own(new THREE.BoxGeometry(10.2, 2.4, 0.5)), barM); bar.position.y = 7.9; simple.add(bar);
        arch.add(simple);
        void loadFootrace().then((parts) => {
            if (!parts) return;
            const model = new THREE.Group();
            for (const [name, geo] of parts) {
                const m = new THREE.Mesh(own(geo.clone()), own(archMaterial(name)));
                // the little bright bits cast no shadow (they'd only speckle the paving)
                m.castShadow = !(name === 'string' || name === 'coral' || name === 'sun' || name === 'foam' || name === 'sea');
                m.receiveShadow = true;
                model.add(m);
            }
            arch.add(model);
            simple.removeFromParent();
            this.archModel = model;
        });
    }

    private buildGate(g: Gate, i: number, pole: THREE.BufferGeometry, own: <T extends { dispose(): void }>(x: T) => T): GateFx {
        const root = new THREE.Group();
        root.position.set(g.x, 0, g.z); root.rotation.y = yawFor(g.nx, g.nz);
        root.visible = false;
        const hoop: THREE.Object3D[] = [];
        const finish = i === 0;
        if (!finish) {
            // two posts and an arc over them (local x runs across the gate)
            for (const s of [-1, 1]) { const m = new THREE.Mesh(pole, this.hoopNext); m.position.x = g.half * s; root.add(m); hoop.push(m); }
            const arc = new THREE.Mesh(own(new THREE.TorusGeometry(g.half, 0.24, 8, 40, Math.PI)), this.hoopNext);
            arc.position.y = POLE_H; root.add(arc); hoop.push(arc);
        }
        // a curtain of light across the opening (the finish fills the arch's opening instead)
        const h = finish ? 6.2 : POLE_H + g.half * 0.85;
        const curtain = new THREE.Mesh(own(new THREE.PlaneGeometry(g.half * 2, h).translate(0, h / 2, 0)), this.curtainNext);
        curtain.renderOrder = 2; root.add(curtain); hoop.push(curtain);
        // the gate's number (the finish gets a chequered flag disc)
        let badge: THREE.Sprite | null = null, badgeMat: THREE.SpriteMaterial | null = null;
        badgeMat = own(new THREE.SpriteMaterial({ map: own(badgeTexture(finish ? null : i)), depthWrite: false, fog: false }));
        badge = new THREE.Sprite(badgeMat);
        badge.scale.setScalar(finish ? 3 : 2.6);
        badge.position.y = finish ? BADGE_FINISH_Y : badgeY(g);
        badge.renderOrder = 4;
        root.add(badge);
        this.root.add(root);
        return { root, badge, badgeMat, hoop };
    }

    /**
     * Show the guidance for a run: `target` is the gate you're heading for (null: hide it all), `deck` the one after
     * it (or null), `from` the gate the chevrons start at (the one you passed last; the start line at first).
     */
    show(target: number | null, deck: number | null, from: number | null): void {
        const t = target ?? -1, d = deck ?? -1;
        if (t === this.target && d === this.deck) return;
        this.target = t; this.deck = d;
        this.gates.forEach((fx, i) => {
            const isT = i === t, isD = i === d;
            fx.root.visible = isT || isD;
            if (!fx.root.visible) return;
            for (const o of fx.hoop) {
                const m = o as THREE.Mesh;
                const curtain = m.geometry.type === 'PlaneGeometry';
                m.material = curtain ? (isT ? this.curtainNext : this.curtainDeck) : (isT ? this.hoopNext : this.hoopDeck);
            }
            if (fx.badgeMat) { fx.badgeMat.color.copy(isT ? (i === 0 ? SUN : TANG) : CREAM); fx.badgeMat.opacity = isT ? 1 : 0.7; fx.badgeMat.transparent = true; }
            if (fx.badge) fx.badge.scale.setScalar((i === 0 ? 3 : 2.6) * (isT ? 1 : 0.75));
        });
        const g = t >= 0 ? this.course.gates[t]! : null;
        this.beacon.visible = !!g;
        this.chev.visible = !!g && from !== null;
        if (!g) return;
        this.beacon.position.set(g.x, 0, g.z);
        this.beaconMat.color.copy(t === 0 ? SUN : TANG);
        if (from !== null) this.layChevrons(guidePath(this.course, from, t));
    }

    /** chevrons every few studs along a line of points, each pointing along its stretch of the line */
    private layChevrons(pts: readonly { x: number; z: number }[]): void {
        let total = 0;
        for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
        const d = new THREE.Object3D();
        let n = 0, seg = 1, segStart = 0;
        for (let s = 3.5; s < total - 4.5 && n < MAX_CHEVRONS; s += CHEVRON_STEP) {
            // find the stretch of the line this distance falls on
            while (seg < pts.length - 1 && segStart + Math.hypot(pts[seg]!.x - pts[seg - 1]!.x, pts[seg]!.z - pts[seg - 1]!.z) < s) {
                segStart += Math.hypot(pts[seg]!.x - pts[seg - 1]!.x, pts[seg]!.z - pts[seg - 1]!.z); seg++;
            }
            const a = pts[seg - 1]!, b = pts[seg]!, len = Math.hypot(b.x - a.x, b.z - a.z) || 1, k = Math.min(1, (s - segStart) / len);
            d.position.set(a.x + (b.x - a.x) * k, GROUND_Y, a.z + (b.z - a.z) * k);
            d.rotation.set(0, yawFor((b.x - a.x) / len, (b.z - a.z) / len), 0); d.updateMatrix();
            this.chev.setMatrixAt(n++, d.matrix);
        }
        this.chev.count = this.chevCount = n;
        this.chev.instanceMatrix.needsUpdate = true;
    }

    /** each frame: the next gate breathes, the chevrons ripple toward it */
    frame(dt: number): void {
        this.time += dt;
        const t = this.time;
        if (this.target >= 0) {
            const k = 0.5 + 0.5 * Math.sin(t * 6);
            this.curtainNext.opacity = 0.2 + 0.18 * k;
            this.beaconMat.opacity = 0.42 + 0.2 * k;
            const fx = this.gates[this.target];
            if (fx?.badge) fx.badge.position.y = (this.target === 0 ? BADGE_FINISH_Y : badgeY(this.course.gates[this.target]!)) + Math.sin(t * 3) * 0.25;
        }
        if (this.chev.visible && this.chevCount) {
            const n = this.chevCount, c = this.tmpColor;
            for (let i = 0; i < n; i++) {
                // a bright band running from the near end to the far end about once a second
                const u = ((t * 1.1 - i / Math.max(6, n)) % 1 + 1) % 1, b = Math.pow(1 - u, 3);
                c.copy(DIM).lerp(TANG, 0.35 + 0.65 * b).lerp(CREAM, b * 0.35);
                this.chev.setColorAt(i, c);
            }
            if (this.chev.instanceColor) this.chev.instanceColor.needsUpdate = true;
        }
    }

    /** the arch's model, once loaded (tests and screenshots look for it) */
    get archLoaded(): boolean { return !!this.archModel; }
}

/** a bold white chevron lying flat, pointing along -z, 3.2 studs across */
function chevronGeometry(): THREE.BufferGeometry {
    const s = new THREE.Shape();
    s.moveTo(-1.6, -0.5); s.lineTo(0, 1.1); s.lineTo(1.6, -0.5); s.lineTo(1.6, -1.55); s.lineTo(0, 0.05); s.lineTo(-1.6, -1.55); s.closePath();
    const g = new THREE.ShapeGeometry(s);
    // the shape is drawn in x-y with its point at +y: lay it flat so +y becomes -z
    g.rotateX(-Math.PI / 2);
    return g;
}

/** a vertical fade (opaque at the bottom); `beam`: soft at the very bottom too, fading out high up */
function gradientTexture(beam = false): THREE.Texture {
    const cv = document.createElement('canvas');
    cv.width = 4; cv.height = 128;
    const x = cv.getContext('2d')!;
    const gr = x.createLinearGradient(0, 128, 0, 0);
    if (beam) { gr.addColorStop(0, '#000'); gr.addColorStop(0.04, '#fff'); gr.addColorStop(0.35, '#888'); gr.addColorStop(1, '#000'); }
    else { gr.addColorStop(0, '#fff'); gr.addColorStop(0.7, '#666'); gr.addColorStop(1, '#111'); }
    x.fillStyle = gr; x.fillRect(0, 0, 4, 128);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.NoColorSpace;
    return t;
}

/** a round badge: white with an ink rim and the gate's number in ink (tinted per gate), or a chequered flag disc */
function badgeTexture(n: number | null): THREE.Texture {
    const S = 128, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const x = cv.getContext('2d')!;
    x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
    x.fillStyle = '#ffffff'; x.fill();
    x.lineWidth = 9; x.strokeStyle = '#0d3b42'; x.stroke();
    if (n === null) {
        // a chequered disc for the finish
        x.save(); x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 14, 0, Math.PI * 2); x.clip();
        const q = 16;
        x.fillStyle = '#0d3b42';
        for (let r = 0; r < S / q; r++) for (let c = 0; c < S / q; c++) if ((r + c) % 2) x.fillRect(c * q, r * q, q, q);
        x.restore();
    } else {
        x.fillStyle = '#0d3b42';
        x.font = `${n > 9 ? 62 : 76}px "Lilita One", "Arial Black", sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(String(n), S / 2, S / 2 + 5);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

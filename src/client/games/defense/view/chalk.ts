// Mr. Sigma's shot, drawn: a trail of chalk dust that runs out along the graph (curveWorld, the exact points the
// rules hit with), then the function's formula written in chalk where it ends, fading in and out. View only: the
// rules don't know it exists. Everything comes from pools, so a shot makes nothing new.

import * as THREE from 'three';
import { makeCanvas } from '../../../engine';
import { CURVES, curveWorld, type CurveShape } from '../core/curve';
import type { CurveFn } from '../core/defs';

const DRAW = 0.22;        // seconds for the chalk to run the length of the graph
const DUST_LIFE = 0.55;   // a puff's life once it is down
const SAMPLES_PER_STUD = 2.6;   // points along the graph (a puff or two at each), so a long reach stays a line
const MAX_DUST = 900;
const MAX_WORDS = 10;
const WORD_IN = 0.12, WORD_HOLD = 0.45, WORD_OUT = 0.3;
const CHALK_FONT = '"Fredoka Variable", "Fredoka", "Trebuchet MS", Arial, sans-serif';

interface Puff { m: THREE.Mesh; wait: number; life: number; size: number; vx: number; vy: number; vz: number; spin: number }
interface Word { s: THREE.Sprite; mat: THREE.SpriteMaterial; t: number }

export class ChalkFx {
    private geo = new THREE.BoxGeometry(1, 1, 1);
    private dustMat = new THREE.MeshBasicMaterial({ color: '#f4f1e8' });
    private dust: Puff[] = [];
    private free: Puff[] = [];
    private words: Word[] = [];
    private tex = new Map<CurveFn, THREE.CanvasTexture>();

    constructor(private parent: THREE.Object3D) {}

    /** a shot along `shape` from (x0, z0) through (tx, tz), at height y */
    shot(shape: CurveShape, reach: number, x0: number, z0: number, tx: number, tz: number, y: number): void {
        const n = Math.round(Math.min(64, Math.max(24, reach * SAMPLES_PER_STUD)));
        const pts = curveWorld(shape, reach, x0, z0, tx, tz, n);
        for (let i = 1; i < pts.length; i++) {
            const [x, z] = pts[i]!, wait = (DRAW * i) / (pts.length - 1);
            for (let k = 0; k < (i === pts.length - 1 ? 5 : 2); k++) this.puff(x, y, z, wait, k === 0 ? 0.34 : 0.22);
        }
        const [ex, ez] = pts[pts.length - 1]!;
        this.word(shape.fn, ex, y + 1.8, ez);
    }

    private puff(x: number, y: number, z: number, wait: number, size: number): void {
        let p = this.free.pop();
        if (!p) {
            if (this.dust.length >= MAX_DUST) return;
            p = { m: new THREE.Mesh(this.geo, this.dustMat), wait: 0, life: 0, size: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
            p.m.castShadow = false;
            p.m.matrixAutoUpdate = true;
        }
        const j = (): number => (Math.random() - 0.5) * 0.35;
        p.m.position.set(x + j(), y + j(), z + j());
        p.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        p.m.scale.setScalar(0.001);
        p.m.visible = false;
        p.wait = wait; p.life = DUST_LIFE * (0.8 + Math.random() * 0.4); p.size = size * (0.8 + Math.random() * 0.5);
        p.vx = (Math.random() - 0.5) * 1.2; p.vy = 0.6 + Math.random() * 0.8; p.vz = (Math.random() - 0.5) * 1.2;
        p.spin = (Math.random() - 0.5) * 8;
        this.parent.add(p.m);
        this.dust.push(p);
    }

    private word(fn: CurveFn, x: number, y: number, z: number): void {
        let w = this.words.find((q) => q.t <= 0);
        if (!w) {
            if (this.words.length >= MAX_WORDS) return;
            const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, opacity: 0 });
            const s = new THREE.Sprite(mat);
            s.renderOrder = 6;
            s.visible = false;
            this.parent.add(s);
            w = { s, mat, t: 0 };
            this.words.push(w);
        }
        w.mat.map = this.formula(fn);
        w.mat.needsUpdate = true;
        w.s.position.set(x, y, z);
        w.s.scale.set(8, 2, 1);
        w.t = DRAW + WORD_IN + WORD_HOLD + WORD_OUT;
    }

    /** the formula in chalk: hand-ish white letters with a dark edge, so it reads on any ground */
    private formula(fn: CurveFn): THREE.CanvasTexture {
        let t = this.tex.get(fn);
        if (!t) {
            const c = makeCanvas(512, 128), g = c.getContext('2d')!;
            g.font = `600 64px ${CHALK_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = 'rgba(29, 48, 38, 0.9)';
            g.strokeText(CURVES[fn].formula, 256, 66);
            g.fillStyle = '#f7f4ea';
            g.fillText(CURVES[fn].formula, 256, 66);
            t = new THREE.CanvasTexture(c);
            t.colorSpace = THREE.SRGBColorSpace;
            this.tex.set(fn, t);
        }
        return t;
    }

    update(dt: number): void {
        for (let i = this.dust.length - 1; i >= 0; i--) {
            const p = this.dust[i]!;
            if (p.wait > 0) {
                p.wait -= dt;
                if (p.wait > 0) continue;
                p.m.visible = true;
            }
            p.life -= dt;
            if (p.life <= 0) {
                p.m.visible = false;
                p.m.removeFromParent();
                this.dust[i] = this.dust[this.dust.length - 1]!; this.dust.pop();
                this.free.push(p);
                continue;
            }
            // pops out, then drifts up and shrinks away
            const k = p.life / DUST_LIFE, grow = Math.min(1, (1 - k) * 6);
            p.m.scale.setScalar(Math.max(0.001, p.size * grow * Math.min(1, k * 1.6)));
            p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
            p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * 0.7 * dt;
        }
        for (const w of this.words) {
            if (w.t <= 0) continue;
            w.t -= dt;
            const age = DRAW + WORD_IN + WORD_HOLD + WORD_OUT - w.t;
            const a = age < DRAW ? 0 : age < DRAW + WORD_IN ? (age - DRAW) / WORD_IN : w.t < WORD_OUT ? Math.max(0, w.t / WORD_OUT) : 1;
            w.mat.opacity = a;
            w.s.visible = w.t > 0 && a > 0;
            w.s.position.y += dt * 0.5;
        }
    }

    /** drop every live puff and word (the match ended) */
    clear(): void {
        for (const p of this.dust) { p.m.visible = false; p.m.removeFromParent(); this.free.push(p); }
        this.dust = [];
        for (const w of this.words) { w.t = 0; w.s.visible = false; }
    }

    dispose(): void {
        this.clear();
        for (const w of this.words) { w.s.removeFromParent(); w.mat.dispose(); }
        this.words = []; this.free = [];
        for (const t of this.tex.values()) t.dispose();
        this.tex.clear();
        this.geo.dispose(); this.dustMat.dispose();
    }
}

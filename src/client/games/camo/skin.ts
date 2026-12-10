// How a hider looks: the body types (limbs move with the torso, so nothing floats or overlaps), the poses
// (blended in over the walk animation when you stand still), and the paint skin: every side of every body part
// gets a little canvas with one square per paint cell, and hair, hats and back things one colour.

import * as THREE from 'three';
import { avatarGeo, type AvatarMesh } from '../../engine/avatar';
import { lerp } from '../../engine/math';
import type { ColorBoxes } from './boxes';
import { dist } from './colors';
import { ACC, BODY, DIM, FC, FN, G, NC, PC, PT, type BodyId, type PoseId } from './constants';
import { cellLocal } from './paint';

// ---------- body types ----------
/** reshape an avatar (its root scale and its parts) */
export function applyBody(av: AvatarMesh, type: BodyId): void {
    const B = BODY[type] ?? BODY.normal, t = B.t, a = B.a, l = B.l, h = B.h;
    av.root.scale.setScalar(B.s);
    const hip = 2 * l[1], sh = hip + 2 * t[1];
    av.torso.scale.set(...t); av.torso.position.y = hip + t[1];
    av.headPivot.position.y = sh; av.headPivot.scale.set(...h);
    for (const [piv, sg] of [[av.armL, 1], [av.armR, -1]] as const) { piv.position.set(sg * (t[0] + 0.5 * a[0]), sh, 0); const m = piv.children[0]!; m.scale.set(...a); m.position.y = -a[1]; }
    for (const [piv, sg] of [[av.legL, 1], [av.legR, -1]] as const) { piv.position.set(sg * 0.5 * t[0], hip, 0); const m = piv.children[0]!; m.scale.set(...l); m.position.y = -l[1]; }
    av.root.userData.caBody = type; av.root.userData.caLegK = l[1];
}
export const bodyOf = (av: AvatarMesh): BodyId => (av.root.userData.caBody as BodyId | undefined) ?? 'normal';

// ---------- poses ----------
/** blend pose `pose` in by w (0..1) over whatever the animation did; wallOff slides the body to touch what's behind */
export function applyPose(av: AvatarMesh, pose: PoseId, w: number, wallOff = 0): void {
    const T = PT[pose] ?? PT.stand, L = (o: THREE.Object3D, ax: 'x' | 'z', v: number) => { o.rotation[ax] = lerp(o.rotation[ax], v, w); };
    wallOff /= av.root.scale.x || 1;
    L(av.armL, 'x', T.aLx ?? 0); L(av.armL, 'z', T.aLz ?? 0); L(av.armR, 'x', T.aRx ?? 0); L(av.armR, 'z', T.aRz ?? 0);
    L(av.legL, 'x', T.lLx ?? 0); L(av.legR, 'x', T.lRx ?? 0); L(av.headPivot, 'x', T.hx ?? 0); L(av.headPivot, 'z', 0);
    av.legL.rotation.z = (T.lLz ?? 0) * w; av.legR.rotation.z = (T.lRz ?? 0) * w;
    av.body.rotation.x = (T.bx ?? 0) * w; av.body.rotation.y = lerp(av.body.rotation.y, 0, w); av.body.rotation.z = 0;
    const by = T.by ?? 0, legK = (av.root.userData.caLegK as number | undefined) ?? 1;
    av.body.position.y = lerp(av.body.position.y, by * (by < 0 ? legK : 1), w);
    const bz = T.bz ?? 0;
    av.body.position.z = (pose === 'ball' ? bz + wallOff : Math.min(bz, pose === 'lie' || pose === 'lieF' ? wallOff : 99) + (pose === 'wall' ? wallOff : 0)) * w;
}
export const needsWall = (p: PoseId): boolean => p === 'wall' || p === 'lie' || p === 'lieF' || p === 'ball';

const tmpO = { x: 0, y: 0, z: 0 }, tmpD = { x: 0, y: 0, z: 0 };
/** how far the body has to slide back so its back touches the wall behind it (or forward, lying down) */
export function wallOff(boxes: ColorBoxes, x: number, y: number, z: number, yaw: number, k: number, pose: PoseId): number {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    if (pose === 'ball') {   // nudge the ball away from anything right in front or behind
        tmpO.x = x; tmpO.y = y + 1 * k; tmpO.z = z;
        tmpD.x = fx; tmpD.y = 0; tmpD.z = fz; const f = boxes.ray(tmpO, tmpD, 3);
        tmpD.x = -fx; tmpD.z = -fz; const b = boxes.ray(tmpO, tmpD, 3);
        let adj = 0; const m = 1.55 * k;
        if (f && f.t < m) adj -= m - f.t; if (b && b.t < m) adj += m - b.t;
        return adj;
    }
    if (pose === 'lie' || pose === 'lieF') {   // how far forward the body can lie before it would go into something
        tmpO.x = x; tmpO.y = y + 0.6; tmpO.z = z; tmpD.x = fx; tmpD.y = 0; tmpD.z = fz;
        const h = boxes.ray(tmpO, tmpD, 9);
        return h ? Math.max(0, h.t - 2.9 * k) : 99;
    }
    tmpO.x = x; tmpO.y = y + 3 * k; tmpO.z = z; tmpD.x = -fx; tmpD.y = 0; tmpD.z = -fz;
    const h = boxes.ray(tmpO, tmpD, 2.4);
    return h ? -Math.max(0, h.t - 0.53 * k) : 0;
}

// ---------- the paint skin ----------
export interface SkinMeshes { main: THREE.Mesh[]; acc: THREE.Mesh[]; face: THREE.Mesh | null }

export function skinMeshes(av: AvatarMesh): SkinMeshes {
    const Gm = avatarGeo();
    const head = av.headPivot.children.find((o) => (o as THREE.Mesh).geometry === Gm.head) as THREE.Mesh;
    const face = (av.headPivot.children.find((o) => (o as THREE.Mesh).geometry === Gm.face) as THREE.Mesh | undefined) ?? null;
    const main = [head, av.torso, av.armL.children[0] as THREE.Mesh, av.armR.children[0] as THREE.Mesh, av.legL.children[0] as THREE.Mesh, av.legR.children[0] as THREE.Mesh];
    const acc = av.parts.filter((o) => !main.includes(o) && o !== face);
    return { main, acc, face };
}

const P_ = new THREE.Vector3(), N_ = new THREE.Vector3(), C_ = new THREE.Vector3(), L_ = { x: 0, y: 0, z: 0 };

/** a painted avatar: one canvas per side of each body part (cs pixels per cell) */
export class PaintSkin {
    readonly M: SkinMeshes;
    private ctx: CanvasRenderingContext2D[] = [];
    private tex: THREE.CanvasTexture[] = [];
    private mats: THREE.Material[] = [];
    private accMat: THREE.MeshStandardMaterial;
    /** what each cell shows right now (a colour, or a colour and '*' under the brush), so draw() only redraws what changed */
    private shown: string[] = new Array<string>(NC).fill('');

    constructor(readonly av: AvatarMesh, paint: readonly string[], private cs = 8) {
        const M = this.M = skinMeshes(av), Gm = avatarGeo();
        // the full six-sided boxes (the shared ones merge sides by material)
        M.main[1]!.geometry = Gm.torsoFull;
        for (let p = 2; p < 6; p++) M.main[p]!.geometry = Gm.limbFull;
        const px = G * cs;
        for (let p = 0; p < 6; p++) {
            const arr: THREE.Material[] = [];
            for (let f = 0; f < 6; f++) {
                const cv = document.createElement('canvas'); cv.width = cv.height = px;
                const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
                const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.65 });
                arr.push(m); this.ctx.push(cv.getContext('2d')!); this.tex.push(t); this.mats.push(m);
            }
            M.main[p]!.material = arr; M.main[p]!.receiveShadow = true;
        }
        this.accMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65, side: THREE.DoubleSide }); this.mats.push(this.accMat);
        for (const o of M.acc) { o.material = this.accMat; o.receiveShadow = true; }
        if (M.face) M.face.visible = false;
        this.draw(paint);
    }

    /**
     * Draw the cells that look different from last time; `hov` (with `col`) shows where the brush would paint.
     * Only the sides that changed are sent to the GPU again, so moving the brush about stays cheap on weak devices.
     */
    draw(paint: readonly string[], hov?: ReadonlySet<number> | null, col = '#ffffff'): void {
        const cs = this.cs, sh = this.shown, mark = col + '*';
        let dot = '', d = 0;
        for (let p = 0; p < 6; p++) for (let f = 0; f < 6; f++) {
            const k = p * 6 + f, g = this.ctx[k]; if (!g) return;
            const base = p * PC + f * FC;
            let dirty = false;
            for (let c = 0; c < FC; c++) {
                const idx = base + c, on = !!hov && hov.has(idx), want = on ? mark : paint[idx]!;
                if (sh[idx] === want) continue;
                sh[idx] = want; dirty = true;
                const x = (c % G) * cs, y = (G - 1 - ((c / G) | 0)) * cs;
                if (on) {
                    if (!dot) { dot = dist(col, '#000000') > 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.5)'; d = Math.max(1, cs / 4); }
                    g.fillStyle = col; g.fillRect(x, y, cs, cs); g.fillStyle = dot; g.fillRect(x + cs / 2 - d / 2, y + cs / 2 - d / 2, d, d);
                } else { g.fillStyle = want; g.fillRect(x, y, cs, cs); }
            }
            if (dirty) this.tex[k]!.needsUpdate = true;
        }
        const acc = hov && hov.has(ACC) ? col : paint[ACC]!;
        if (sh[ACC] !== acc) { sh[ACC] = acc; this.accMat.color.set(acc); }
    }

    /** where a paint cell is in the world and which way it faces (matrices must be up to date) */
    cellWorld(idx: number, P: THREE.Vector3, N: THREE.Vector3): void {
        const M = this.M;
        if (idx === ACC) { const m = M.main[0]!; P.set(0, 0.85, 0).applyMatrix4(m.matrixWorld); N.set(0, 1, 0).transformDirection(m.matrixWorld); return; }
        const p = (idx / PC) | 0, r = idx % PC, f = (r / FC) | 0, c = r % FC, m = M.main[p]!;
        cellLocal(p, f, c % G, (c / G) | 0, L_);
        P.set(L_.x, L_.y, L_.z).applyMatrix4(m.matrixWorld);
        const n = FN[f]!; N.set(n[0], n[1], n[2]).transformDirection(m.matrixWorld);
    }

    /** the cells a round brush of radius r covers: everything on your surface within r of the spot, facing the same way */
    brushCells(hit: { idx: number; p: THREE.Vector3; n: THREE.Vector3 }, r: number): number[] {
        if (hit.idx === ACC) return [ACC];
        r *= this.av.root.scale.x;
        this.av.root.updateMatrixWorld(true);
        const out: number[] = [];
        for (let p = 0; p < 6; p++) {
            // skip parts that are nowhere near the brush (most of them), instead of testing all their cells
            const m = this.M.main[p]!, [W, H, D] = DIM[p]!;
            C_.setFromMatrixPosition(m.matrixWorld);
            if (C_.distanceTo(hit.p) > r + 0.5 * Math.hypot(W, H, D) * m.matrixWorld.getMaxScaleOnAxis()) continue;
            for (let i = p * PC; i < (p + 1) * PC; i++) { this.cellWorld(i, P_, N_); if (P_.distanceTo(hit.p) < r && N_.dot(hit.n) > -0.15) out.push(i); }
        }
        if (!out.length) out.push(hit.idx);
        return out;
    }

    /** every mesh a ray can hit (to find a hider, or the cell under the brush) */
    meshes(): THREE.Mesh[] { return [...this.M.main, ...this.M.acc]; }

    /** the cell a raycast hit (null when it hit something else) */
    cellOf(h: THREE.Intersection): { idx: number; p: THREE.Vector3; n: THREE.Vector3 } | null {
        const p = this.M.main.indexOf(h.object as THREE.Mesh);
        if (p < 0) return this.M.acc.includes(h.object as THREE.Mesh) ? { idx: ACC, p: h.point.clone(), n: new THREE.Vector3(0, 1, 0) } : null;
        if (!h.face || !h.uv) return null;
        const f = h.face.materialIndex, i = Math.max(0, Math.min(G - 1, Math.floor(h.uv.x * G))), j = Math.max(0, Math.min(G - 1, Math.floor(h.uv.y * G)));
        const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
        return { idx: p * PC + f * FC + j * G + i, p: h.point.clone(), n };
    }

    dispose(): void {
        for (const m of this.mats) m.dispose();
        for (const t of this.tex) t.dispose();
        this.mats = []; this.tex = []; this.ctx = [];
    }
}

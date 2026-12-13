// Who wears which Wobble RNG aura in the town, and drawing them. In the Lucky Shrine's grounds every aura shows;
// out in the rest of the town only the rare ones (shared/rng/auras.ts TOWN_TIER) do. The server decides who wears
// what (PublicPlayer.aura, and 'paura' when it changes), so nobody can show an aura they never rolled.
//
// Auras cost GPU time, so only the nearest few are drawn in full: the quality setting decides how many and how
// detailed, and far ones get fewer sparks and layers (AuraFx.setDetail). One out of the camera's view isn't moved or
// drawn at all. Mine is always drawn (unless the camera is inside my head).

import * as THREE from 'three';
import { AURA, showsInTown } from '../../../shared/rng/auras';
import type { PlayerId } from '../../../shared/protocol';
import type { QualityTier } from '../../engine/quality';
import type { Character } from '../../engine/character';
import { AuraFx } from './fx';

/** how many auras are drawn at once (mine included), and how detailed, for each quality */
const BUDGET: Record<QualityTier, { n: number; detail: number }> = { low: { n: 3, detail: 0.4 }, medium: { n: 8, detail: 0.7 }, high: { n: 14, detail: 1 } };
/** titles over heads only this close to the camera */
const TITLE_D = 38;

export interface Wearer {
    id: PlayerId | 'me';
    ch: Character;
    aura: string;
    /** drawn at all (in town, not hidden) */
    shown: boolean;
}

interface Slot { fx: AuraFx; old: AuraFx[]; ch: Character }

export class AuraLayer {
    private slots = new Map<PlayerId | 'me', Slot>();
    private quality: QualityTier = 'high';
    /** the camera's view as of the last update (the shrine's showcase uses it too) */
    readonly view = new THREE.Frustum();

    constructor(private root: THREE.Object3D, private inGrounds: (x: number, z: number) => boolean) {}

    setQuality(q: QualityTier): void {
        if (q === this.quality) return;
        this.quality = q;
        // rebuild at the new detail
        for (const [id, s] of this.slots) { s.fx.dispose(); for (const o of s.old) o.dispose(); this.slots.delete(id); }
    }

    /** draw these wearers this frame */
    update(list: Wearer[], camera: THREE.PerspectiveCamera, px: number, t: number, dt: number): void {
        const B = BUDGET[this.quality];
        const cam = camera.position;
        camera.updateMatrixWorld();
        this.view.setFromProjectionMatrix(viewM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        // who could show an aura here, nearest first (mine first of all)
        const want: { w: Wearer; d: number }[] = [];
        for (const w of list) {
            if (!w.aura || !w.shown || !AURA.has(w.aura)) continue;
            const p = w.ch.av.root.position;
            if (!showsInTown(w.aura) && !this.inGrounds(p.x, p.z)) continue;
            want.push({ w, d: w.id === 'me' ? -1 : p.distanceTo(cam) });
        }
        want.sort((a, b) => a.d - b.d);
        const keep = new Set<PlayerId | 'me'>();
        for (const { w, d } of want.slice(0, B.n)) {
            keep.add(w.id);
            let s = this.slots.get(w.id);
            if (s && s.fx.aura.id !== w.aura) { s.fx.target = 0; s.old.push(s.fx); s = { ...s, fx: this.make(w, B.detail) }; this.slots.set(w.id, s); }
            if (!s) { s = { fx: this.make(w, B.detail), old: [], ch: w.ch }; this.slots.set(w.id, s); }
            s.ch = w.ch;
            s.fx.target = 1;
            s.fx.setDetail(d < 40 ? 1 : d < 90 ? 0.5 : 0.25);
            s.fx.setTitle(d < TITLE_D);
            s.fx.setTagY(w.ch.tagY);
        }
        for (const [id, s] of this.slots) {
            if (!keep.has(id)) s.fx.target = 0;
            for (const fx of [s.fx, ...s.old]) {
                fx.setPx(px);
                this.place(fx, s.ch);
                fx.update(t, dt, fx.seen(this.view));
                if (!s.ch.av.root.visible) fx.group.visible = false;
            }
            s.old = s.old.filter((o) => { if (o.gone) { o.dispose(); return false; } return true; });
            if (!keep.has(id) && s.fx.gone && !s.old.length) { s.fx.dispose(); this.slots.delete(id); }
        }
    }

    private make(w: Wearer, detail: number): AuraFx {
        const fx = new AuraFx(w.aura, { detail, tagY: w.ch.tagY, title: true });
        this.place(fx, w.ch);
        this.root.add(fx.group);
        return fx;
    }

    private place(fx: AuraFx, ch: Character): void {
        const r = ch.av.root;
        fx.group.position.copy(r.position);
        fx.group.rotation.y = r.rotation.y;
        // a character drawn bigger or smaller (admin size) takes its aura with it
        fx.group.scale.setScalar(r.scale.y || 1);
    }

    /** the screen's pixels per world unit at one unit away (point sizes) */
    static px(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): number {
        return renderer.getDrawingBufferSize(pxV).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    }

    dispose(): void {
        for (const s of this.slots.values()) { s.fx.dispose(); for (const o of s.old) o.dispose(); }
        this.slots.clear();
    }
}
const pxV = new THREE.Vector2(), viewM = new THREE.Matrix4();

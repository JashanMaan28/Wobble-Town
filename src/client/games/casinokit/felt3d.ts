// Cards and chips on the felt, drawn from the public state. Both are declarative: every time the picture changes
// (or every frame), say what should be on the table, and they fly, flip and fade to match.
//
//   cards.begin();
//   cards.put('p2-0', 37, { x, y, z, yaw });      // a card face up (key = anything stable)
//   cards.put('dealer-1', null, pose);           // face down; it flips when the same key later gets a card
//   cards.end();                                 // cards not put since begin() slide to the discard and vanish
//   cards.update(dt);                            // every frame
//
//   chips.begin(); chips.put('bet-2', 1250, { x, y, z }); chips.end(); chips.update(dt);
//
// New cards fly in from `from` (the shoe); new chips drop in from `from` too (a player's stack).

import * as THREE from 'three';
import { backCanvas, CHIPS, chipCanvas, chipsFor, faceCanvas } from './cardart';
import type { Card } from './cards';

export interface Pose { x: number; y: number; z: number; yaw?: number }

interface Live {
    m: THREE.Mesh;
    card: Card | null;
    /** flight: from -> to over dur, t counts up (negative = waiting its turn) */
    from: THREE.Vector3; to: THREE.Vector3; yaw0: number; yaw1: number; t: number; dur: number;
    /** 0 = face down, 1 = face up (animated) */
    up: number; upT: number;
    seen: boolean;
    gone: number;
    dealt: boolean;
}

const ease = (k: number): number => 1 - Math.pow(1 - k, 3);
const texOf = (c: HTMLCanvasElement): THREE.CanvasTexture => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

export class Cards3D {
    readonly root = new THREE.Group();
    /** where new cards come from and old ones go */
    from = new THREE.Vector3();
    discard = new THREE.Vector3();
    /** seconds between cards dealt in one go */
    stagger = 0.12;
    onDeal: () => void = () => {};
    onFlip: () => void = () => {};
    private live = new Map<string, Live>();
    private geo: THREE.BoxGeometry;
    private edge = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.6 });
    private back: THREE.MeshStandardMaterial;
    private faces = new Map<Card, THREE.MeshStandardMaterial>();
    private pending = 0;
    private shadows: boolean;

    constructor(parent: THREE.Object3D, o: { w?: number; h?: number; shadows?: boolean } = {}) {
        const w = o.w ?? 1.1, h = o.h ?? 1.54;
        this.geo = new THREE.BoxGeometry(w, 0.03, h);
        this.back = new THREE.MeshStandardMaterial({ map: texOf(backCanvas()), roughness: 0.55 });
        this.shadows = o.shadows ?? true;
        parent.add(this.root);
    }

    private face(c: Card): THREE.MeshStandardMaterial {
        let m = this.faces.get(c);
        if (!m) { m = new THREE.MeshStandardMaterial({ map: texOf(faceCanvas(c)), roughness: 0.5 }); this.faces.set(c, m); }
        return m;
    }

    /** box faces: +x -x +y -y +z -z. +y is the face, -y the back (a card lies face up when not flipped) */
    private mats(card: Card | null): THREE.Material[] {
        const e = this.edge, top = card === null ? this.back : this.face(card);
        return [e, e, top, this.back, e, e];
    }

    begin(): void { for (const l of this.live.values()) l.seen = false; this.pending = 0; }

    put(key: string, card: Card | null, p: Pose): void {
        let l = this.live.get(key);
        const yaw = p.yaw ?? 0;
        if (!l || l.gone > 0) {
            if (l) { l.m.removeFromParent(); }
            const m = new THREE.Mesh(this.geo, this.mats(card));
            m.castShadow = this.shadows; m.receiveShadow = true;
            this.root.add(m);
            l = {
                m, card, from: this.from.clone(), to: new THREE.Vector3(p.x, p.y, p.z), yaw0: yaw + Math.PI * 0.5, yaw1: yaw,
                t: -this.pending * this.stagger, dur: 0.42, up: card === null ? 0 : 1, upT: card === null ? 0 : 1, seen: true, gone: 0, dealt: false,
            };
            this.pending++;
            m.position.copy(l.from); m.visible = false;
            this.live.set(key, l);
            return;
        }
        l.seen = true;
        if (card !== l.card) {
            // turned over (or a different card in the same place): show the new face, flip it up
            if (card !== null) { l.m.material = this.mats(card); if (l.card === null) { l.up = 0; l.upT = 1; this.onFlip(); } }
            else { l.upT = 0; }
            l.card = card;
        }
        if (l.to.x !== p.x || l.to.y !== p.y || l.to.z !== p.z || l.yaw1 !== yaw) {
            l.from.copy(l.m.position); l.yaw0 = l.m.rotation.y; l.to.set(p.x, p.y, p.z); l.yaw1 = yaw; l.t = 0; l.dur = 0.3; l.dealt = true;
        }
    }

    end(): void {
        for (const l of this.live.values()) if (!l.seen && l.gone === 0) { l.gone = 0.0001; l.from.copy(l.m.position); }
    }

    update(dt: number): void {
        for (const [k, l] of this.live) {
            const m = l.m;
            if (l.gone > 0) {
                l.gone += dt;
                const g = Math.min(1, l.gone / 0.45);
                m.position.lerpVectors(l.from, this.discard, ease(g)); m.position.y += Math.sin(g * Math.PI) * 0.6;
                if (g >= 1) { m.removeFromParent(); this.live.delete(k); }
                continue;
            }
            if (l.t < l.dur) {
                l.t += dt;
                if (l.t < 0) { m.visible = false; continue; }
                if (!l.dealt) { l.dealt = true; this.onDeal(); }
                const g = ease(Math.min(1, l.t / l.dur));
                m.visible = true;
                m.position.lerpVectors(l.from, l.to, g); m.position.y += Math.sin(g * Math.PI) * 0.7;
                m.rotation.y = l.yaw0 + (l.yaw1 - l.yaw0) * g;
            } else { m.visible = true; m.position.copy(l.to); m.rotation.y = l.yaw1; }
            // flipping: rotate round the card's long axis
            l.up += Math.sign(l.upT - l.up) * Math.min(Math.abs(l.upT - l.up), dt * 4);
            m.rotation.z = (1 - l.up) * Math.PI;
            if (l.up > 0 && l.up < 1) m.position.y += Math.sin(l.up * Math.PI) * 0.5;
        }
    }

    dispose(): void {
        this.root.removeFromParent();
        this.geo.dispose(); this.edge.dispose(); this.back.map?.dispose(); this.back.dispose();
        for (const m of this.faces.values()) { m.map?.dispose(); m.dispose(); }
        this.faces.clear(); this.live.clear();
    }
}

interface Pile { g: THREE.Group; cents: number; to: THREE.Vector3; from: THREE.Vector3; t: number; seen: boolean; gone: number; goTo: THREE.Vector3 | null }

export class Chips3D {
    readonly root = new THREE.Group();
    from = new THREE.Vector3();
    /** where a pile goes when it's taken away (the dealer's rack); per pile with take() */
    rack = new THREE.Vector3();
    onChip: () => void = () => {};
    private piles = new Map<string, Pile>();
    private geo: THREE.CylinderGeometry;
    private mats: THREE.Material[][];
    private r: number;

    constructor(parent: THREE.Object3D, o: { r?: number } = {}) {
        this.r = o.r ?? 0.32;
        this.geo = new THREE.CylinderGeometry(this.r, this.r, this.r * 0.24, 20);
        this.mats = CHIPS.map((_, k) => {
            const top = new THREE.MeshStandardMaterial({ map: texOf(chipCanvas(k, 96)), roughness: 0.45 });
            const side = new THREE.MeshStandardMaterial({ color: CHIPS[k]!.face, roughness: 0.5 });
            return [side, top, top];
        });
        parent.add(this.root);
    }

    begin(): void { for (const p of this.piles.values()) p.seen = false; }

    /** a pile worth `cents` at p (0 or less = no pile) */
    put(key: string, cents: number, p: Pose, from?: Pose): void {
        cents = Math.round(cents);
        if (cents <= 0) return;
        let pile = this.piles.get(key);
        if (pile && pile.gone > 0) { pile.g.removeFromParent(); this.piles.delete(key); pile = undefined; }
        if (!pile) {
            pile = { g: new THREE.Group(), cents: -1, to: new THREE.Vector3(p.x, p.y, p.z), from: from ? new THREE.Vector3(from.x, from.y, from.z) : this.from.clone(), t: 0, seen: true, gone: 0, goTo: null };
            this.root.add(pile.g);
            this.piles.set(key, pile);
            this.onChip();
        }
        pile.seen = true;
        if (pile.to.x !== p.x || pile.to.z !== p.z || pile.to.y !== p.y) { pile.from.copy(pile.g.position); pile.to.set(p.x, p.y, p.z); pile.t = 0; }
        if (pile.cents !== cents) { this.build(pile, cents); if (pile.cents >= 0) this.onChip(); pile.cents = cents; }
    }

    /** the piles not put since begin() go to `to` (a winner: their seat; lost: the rack), else to the rack */
    end(to?: (key: string) => Pose | null): void {
        for (const [k, p] of this.piles) if (!p.seen && p.gone === 0) {
            p.gone = 0.0001; p.from.copy(p.g.position);
            const d = to?.(k);
            p.goTo = d ? new THREE.Vector3(d.x, d.y, d.z) : this.rack.clone();
        }
    }

    private build(p: Pile, cents: number): void {
        p.g.clear();
        const h = this.r * 0.24, cols = chipsFor(cents, 30);
        // up to three columns side by side, biggest chips on the left
        cols.slice(0, 3).forEach(([k, n], ci) => {
            for (let j = 0; j < Math.min(n, 12); j++) {
                const m = new THREE.Mesh(this.geo, this.mats[k]!);
                m.position.set((ci - (Math.min(cols.length, 3) - 1) / 2) * this.r * 2.1, h / 2 + j * h, 0);
                m.rotation.y = j * 0.7; m.castShadow = j === 0;
                p.g.add(m);
            }
        });
    }

    update(dt: number): void {
        for (const [k, p] of this.piles) {
            if (p.gone > 0) {
                p.gone += dt;
                const g = Math.min(1, p.gone / 0.5);
                p.g.position.lerpVectors(p.from, p.goTo!, ease(g)); p.g.position.y += Math.sin(g * Math.PI) * 0.8;
                if (g >= 1) { p.g.removeFromParent(); this.piles.delete(k); }
                continue;
            }
            p.t = Math.min(1, p.t + dt / 0.35);
            p.g.position.lerpVectors(p.from, p.to, ease(p.t)); p.g.position.y += Math.sin(p.t * Math.PI) * 0.5;
        }
    }

    dispose(): void {
        this.root.removeFromParent();
        this.geo.dispose();
        for (const ms of this.mats) { const top = ms[1] as THREE.MeshStandardMaterial; top.map?.dispose(); top.dispose(); ms[0]!.dispose(); }
        this.piles.clear();
    }
}

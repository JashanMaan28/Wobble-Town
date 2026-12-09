// What's on the blackjack felt, drawn from each public state: the cards (Cards3D, dealt from the shoe, the hole card
// turned over when the dealer plays), the chips (Chips3D: a bet flies in from the player; a win is paid from the rack
// beside it and both go back to the player; a lost bet goes to the rack) and a gold ring round the hand whose turn it is.

import * as THREE from 'three';
import type { TownScene } from '../../town/town';
import { Cards3D, Chips3D, type Pose } from '../casinokit/felt3d';
import type { CasinoSound } from '../casinokit/sound';
import { BET_R, CARD_H, CARD_R, CARD_W, CX, CZ, DEALER_CARDS, DISCARD_AT, GEO, RACK_AT, SEAT_R, SHOE_AT, TOP, WIN_R, seatAngle } from './geo';
import { isBust, type Pub } from './rules';

/** out from the middle through seat i, and that player's right hand (looking at the dealer) */
function axes(i: number): { ux: number; uz: number; rx: number; rz: number } {
    const a = seatAngle(i);
    return { ux: Math.sin(a), uz: Math.cos(a), rx: Math.cos(a), rz: -Math.sin(a) };
}
/** a spot on the felt in front of seat i: r out from the middle, `side` to the player's right */
function spot(i: number, r: number, side: number, y = TOP + 0.02): Pose {
    const A = axes(i);
    return { x: CX + A.ux * r + A.rx * side, y, z: CZ + A.uz * r + A.rz * side };
}
/** hands side by side after a split */
const handSide = (h: number, n: number, w: number): number => (h - (n - 1) / 2) * w;

/** where card k of hand h (of n) at seat i lies: fanned to the player's right and up the table, readable from the seat */
export function cardPose(i: number, h: number, n: number, k: number): Pose {
    const A = axes(i), side = handSide(h, n, 1.3) + k * 0.2, r = CARD_R - k * 0.09;
    return { x: CX + A.ux * r + A.rx * side, y: TOP + 0.03 + k * 0.012, z: CZ + A.uz * r + A.rz * side, yaw: GEO.seats[i]!.yaw + Math.PI };
}
export const dealerCardPose = (k: number): Pose => ({ x: DEALER_CARDS.x + k * DEALER_CARDS.step, y: TOP + 0.03 + k * 0.012, z: DEALER_CARDS.z, yaw: 0 });
export const betPose = (i: number, h: number, n: number): Pose => spot(i, BET_R, handSide(h, n, 1.05));
const winPose = (i: number, h: number, n: number): Pose => spot(i, WIN_R, handSide(h, n, 1.05));
/** a player's chips come from (and go back to) in front of them */
const seatPose = (i: number): Pose => spot(i, SEAT_R - 1.2, 0, TOP + 0.8);
const RACK: Pose = { x: RACK_AT.x, y: TOP + 0.4, z: RACK_AT.z };

/**
 * A card's key: stable while it's on the table, so it moves instead of being dealt again. When a pair is split the
 * second card becomes the first card of the second hand, so it keeps its key.
 */
function cardKey(rd: number, i: number, h: number, n: number, k: number): string {
    if (n === 1) return `${rd}:${i}:${k}`;
    return k === 0 ? `${rd}:${i}:${h}` : `${rd}:${i}:${h ? 'b' : 'a'}${k}`;
}

export class BjView {
    readonly cards: Cards3D;
    readonly chips: Chips3D;
    private ring: THREE.Mesh;
    private ringMat: THREE.MeshBasicMaterial;
    private t = 0;
    /** chip piles that go to the player when they leave the felt (won or pushed), with their seat */
    private payTo = new Map<string, number>();

    constructor(town: TownScene, o: { sound(k: CasinoSound): void; low: boolean }) {
        const parent = town.scene;
        this.cards = new Cards3D(parent, { w: CARD_W, h: CARD_H, shadows: !o.low });
        this.cards.from.set(SHOE_AT.x - 0.75, TOP + 0.4, SHOE_AT.z);
        this.cards.discard.set(DISCARD_AT.x, TOP + 0.3, DISCARD_AT.z);
        this.cards.stagger = 0.14;
        this.cards.onDeal = () => o.sound('deal');
        this.cards.onFlip = () => o.sound('flip');
        this.chips = new Chips3D(parent, { r: 0.17 });
        this.chips.rack.set(RACK.x, RACK.y, RACK.z);
        this.chips.from.set(RACK.x, RACK.y, RACK.z);
        this.chips.onChip = () => o.sound('chip');
        this.ringMat = new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.8, depthWrite: false });
        this.ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.9, 40), this.ringMat);
        this.ring.rotation.x = -Math.PI / 2;
        this.ring.visible = false;
        parent.add(this.ring);
    }

    draw(p: Pub): void {
        // the cards, put in dealing order (round the table, then the dealer) so a fresh deal goes out one by one
        this.cards.begin();
        let most = p.d.length;
        for (const S of p.s) for (const h of S?.hands ?? []) most = Math.max(most, h.c.length);
        for (let k = 0; k < most; k++) {
            p.s.forEach((S, i) => {
                const n = S?.hands.length ?? 0;
                S?.hands.forEach((h, hi) => { if (k < h.c.length) this.cards.put(cardKey(p.rd, i, hi, n, k), h.c[k]!, cardPose(i, hi, n, k)); });
            });
            if (k < p.d.length) this.cards.put(`${p.rd}:d${k}`, p.d[k] ?? null, dealerCardPose(k));
        }
        this.cards.end();

        // the chips
        if (p.ph === 'deal') this.payTo.clear();
        this.chips.begin();
        p.s.forEach((S, i) => {
            if (!S) return;
            const base = `${S.sit}:${p.rd}:${i}`;
            if (p.ph === 'bet') { if (S.bet > 0) this.chips.put(`b${base}:0`, S.bet, betPose(i, 0, 1), seatPose(i)); return; }
            const n = S.hands.length;
            S.hands.forEach((h, hi) => {
                const bk = `b${base}:${hi}`, wk = `w${base}:${hi}`;
                const lost = h.r ? h.r === 'lose' || h.r === 'bust' : isBust(h.c);
                if (!lost) this.chips.put(bk, h.b, betPose(i, hi, n), seatPose(i));
                if (h.r && !lost) {
                    this.payTo.set(bk, i);
                    if ((h.w ?? 0) > h.b) { this.chips.put(wk, h.w! - h.b, winPose(i, hi, n), RACK); this.payTo.set(wk, i); }
                }
            });
        });
        this.chips.end((key) => { const i = this.payTo.get(key); return i === undefined ? null : seatPose(i); });

        // the ring round the hand whose turn it is
        const t = p.ph === 'play' ? p.t : null, S = t ? p.s[t[0]] : null;
        if (t && S) {
            const n = S.hands.length, c = spot(t[0], CARD_R - 0.1, handSide(t[1], n, 1.3) + 0.15, TOP + 0.015);
            this.ring.position.set(c.x, c.y, c.z);
            this.ring.visible = true;
        } else this.ring.visible = false;
    }

    update(dt: number): void {
        this.t += dt;
        this.cards.update(dt);
        this.chips.update(dt);
        if (this.ring.visible) this.ringMat.opacity = 0.55 + Math.sin(this.t * 5) * 0.3;
    }

    dispose(): void {
        this.cards.dispose();
        this.chips.dispose();
        this.ring.removeFromParent();
        this.ring.geometry.dispose();
        this.ringMat.dispose();
    }
}

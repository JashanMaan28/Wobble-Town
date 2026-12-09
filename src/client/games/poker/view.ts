// The table in 3D, drawn from the public state: everyone's two cards face down in front of them (turned over at the
// showdown), the board dealt across the middle, chips for each stack, each bet and each pot (bets sweep into the pot at
// the end of a street, pots go to whoever won them), the dealer button, a gold ring at whoever's turn it is, and the
// bots in their chairs. Your own cards are face down here too: you see them in the HUD.

import * as THREE from 'three';
import type { TownScene } from '../../town/town';
import { Cards3D, Chips3D, type Pose } from '../casinokit/felt3d';
import { TableBots } from '../casinokit/people';
import { seatLikes } from '../casinokit/table';
import { canvasTex } from '../../engine/textures';
import { BET_K, BOARD_CARD, BOARD_DX, BOARD_Z, DEALER_AT, GEO, HOLE_CARD, HOLE_K, N_SEATS, POT_Z, PUCK_K, PUCK_SIDE, PX, TOP, feltSpot } from './geo';
import type { Pub } from './sim';

const CY = TOP + 0.03, CHIP_Y = TOP + 0.01;

export interface ViewHooks {
    sound(k: 'deal' | 'flip' | 'chip'): void;
    low(): boolean;
}

export class PokerView {
    readonly root = new THREE.Group();
    /** the board's cards and everyone's own (smaller) */
    readonly cards: Cards3D;
    readonly holes: Cards3D;
    readonly chips: Chips3D;
    readonly bots: TableBots;
    private puck: THREE.Mesh;
    private ring: THREE.Mesh;
    private puckTo = new THREE.Vector3();
    private ringOn = false;
    private t = 0;
    private chipT = 0;
    private own: { dispose(): void }[] = [];

    constructor(town: TownScene, h: ViewHooks) {
        town.scene.add(this.root);
        this.cards = new Cards3D(this.root, { w: BOARD_CARD[0], h: BOARD_CARD[1], shadows: !h.low() });
        this.holes = new Cards3D(this.root, { w: HOLE_CARD[0], h: HOLE_CARD[1], shadows: !h.low() });
        this.chips = new Chips3D(this.root, { r: 0.26 });
        for (const c of [this.cards, this.holes]) {
            c.from.set(PX + 1.2, TOP + 0.8, DEALER_AT.z + 2.2);
            c.discard.set(PX - 2.2, TOP + 0.2, DEALER_AT.z + 2.5);
        }
        this.chips.from.set(PX, TOP + 0.3, POT_Z);
        this.chips.rack.set(PX, TOP + 0.3, DEALER_AT.z + 2.6);
        this.cards.onDeal = this.holes.onDeal = () => h.sound('deal');
        this.cards.onFlip = this.holes.onFlip = () => h.sound('flip');
        // many piles change at once (a pot pushed, stacks growing): one click is enough
        this.chips.onChip = () => { if (this.t - this.chipT > 0.08) { this.chipT = this.t; h.sound('chip'); } };
        this.bots = new TableBots(town, seatLikes(GEO));
        // the dealer button: a white puck with a black D
        const tex = canvasTex(128, 128, (g, w) => {
            g.fillStyle = '#fbf8ef'; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.fill();
            g.strokeStyle = '#c9a23e'; g.lineWidth = 8; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 8, 0, Math.PI * 2); g.stroke();
            g.fillStyle = '#1b1b22'; g.font = '78px "Lilita One", "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('D', w / 2, w / 2 + 4);
        }, false);
        const side = new THREE.MeshStandardMaterial({ color: '#efe9da', roughness: 0.4 }), top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
        const pg = new THREE.CylinderGeometry(0.36, 0.36, 0.12, 28);
        this.puck = new THREE.Mesh(pg, [side, top, side]);
        this.puck.castShadow = true; this.puck.visible = false;
        this.root.add(this.puck);
        // the turn ring under the cards of whoever's turn it is
        const rg = new THREE.RingGeometry(0.82, 0.98, 40), rm = new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.8, depthWrite: false });
        this.ring = new THREE.Mesh(rg, rm);
        this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false;
        this.root.add(this.ring);
        this.own.push(tex, side, top, pg, rg, rm);
    }

    /** where seat i's things go on the felt */
    private spot(i: number, k: number, side = 0, y = CHIP_Y): Pose {
        const p = feltSpot(i, k, side);
        return { x: p.x, y, z: p.z, yaw: GEO.seats[i]!.yaw };
    }
    /** in front of the chair, at the rail: where a player's chips come from and a won pot goes */
    private stackAt(i: number): Pose { return this.spot(i, 1.02, 0, TOP + 0.35); }
    private potAt(j: number, n: number): Pose { return { x: PX + (j - (n - 1) / 2) * 1.15, y: CHIP_Y, z: POT_Z }; }

    /** draw this public state */
    sync(P: Pub): void {
        // cards: two in front of everyone dealt in (face up once shown), the board in the middle
        this.cards.begin(); this.holes.begin();
        if (P.ph !== 'wait') {
            for (let s = 0; s < N_SEATS; s++) {
                const q = P.seats[s];
                if (!q || !q.dealt || q.fold) continue;
                const shown = P.shown.find((x) => x.s === s);
                for (let k = 0; k < 2; k++) this.holes.put(`h${P.hn}-${s}-${k}`, shown ? shown.c[k]! : null, this.spot(s, HOLE_K, (k - 0.5) * 0.5, CY + k * 0.012));
            }
            P.board.forEach((c, k) => this.cards.put(`b${P.hn}-${k}`, c, { x: PX + (k - 2) * BOARD_DX, y: CY, z: BOARD_Z, yaw: 0 }));
        }
        this.cards.end(); this.holes.end();
        // chips: bets and pots
        const n = P.pots.length;
        this.chips.begin();
        for (let s = 0; s < N_SEATS; s++) {
            const q = P.seats[s];
            if (!q) continue;
            if (q.bet > 0) this.chips.put(`bt-${s}`, q.bet, this.spot(s, BET_K), this.stackAt(s));
        }
        P.pots.forEach((p, j) => this.chips.put(`pot-${j}`, p.a, this.potAt(j, n)));
        const winOf = new Map<number, number>();
        for (const w of P.wins) if (!winOf.has(w.pot)) winOf.set(w.pot, w.s);
        this.chips.end((key) => {
            if (key.startsWith('bt-')) return this.potAt(0, Math.max(1, n));
            if (key.startsWith('pot-')) { const s = winOf.get(Number(key.slice(4))); return s !== undefined ? this.stackAt(s) : null; }
            return null;
        });
        // the button and the turn ring
        if (P.btn >= 0 && P.seats[P.btn]) {
            const b = this.spot(P.btn, PUCK_K, PUCK_SIDE, TOP + 0.07);
            this.puckTo.set(b.x, b.y, b.z);
            if (!this.puck.visible) { this.puck.position.copy(this.puckTo); this.puck.visible = true; }
        }
        this.ringOn = P.ph === 'bet' && P.turn >= 0;
        if (this.ringOn) { const r = this.spot(P.turn, HOLE_K, 0, TOP + 0.012); this.ring.position.set(r.x, r.y, r.z); }
        // the bots in their chairs
        const want = new Map<number, string>();
        P.seats.forEach((q, s) => { if (q?.bot) want.set(s, q.nm); });
        this.bots.sync(want);
    }

    update(dt: number): void {
        this.t += dt;
        this.cards.update(dt);
        this.holes.update(dt);
        this.chips.update(dt);
        this.bots.update(dt);
        this.puck.position.lerp(this.puckTo, 1 - Math.pow(0.002, dt));
        this.ring.visible = this.ringOn;
        if (this.ringOn) (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(this.t * 5) * 0.3;
    }

    dispose(): void {
        this.cards.dispose();
        this.holes.dispose();
        this.chips.dispose();
        this.bots.dispose();
        for (const o of this.own) o.dispose();
        this.root.removeFromParent();
    }
}

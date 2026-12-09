// The Wobble Blackjack table, built into the casino: a half-moon of polished mahogany with a padded burgundy leather
// rail, green felt printed in gold (BLACKJACK PAYS 3 TO 2, DEALER STANDS ON ALL 17s, a betting circle per seat), the
// card shoe, the discard holder and the chip rack on the dealer's side, five red velvet chairs on gold stands, a
// brass three-shade lamp over the felt and the table's sign behind the dealer. The dealer stands there too, always.
// Fetched by def.ts once the town is up (and by the match, in case it loads first).

import * as THREE from 'three';
import { roundedBox } from '../../engine';
import { canvasTex } from '../../engine/textures';
import type { TownBuildContext, TownScene } from '../../town/town';
import { CASINO } from '../../town/casino/layout';
import { CHIPS, drawSuit } from '../casinokit/cardart';
import { addDealer } from '../casinokit/people';
import {
    BET_R, CX, CZ, DEALER_AT, DEALER_NAME, DISCARD_AT, FELT_R, FLOOR, GEO, RACK_AT, SEAT_Y, SHOE_AT, TABLE_R, TOP, seatAngle,
} from './geo';

const asked = new WeakSet<TownScene>();

/** build the table into the town (once) */
export function addTable(town: TownScene): void {
    if (asked.has(town)) return;
    asked.add(town);
    town.addBuilder((c) => {
        buildTable(c, town.engine?.quality === 'low');
        addDealer(town, 'blackjack', DEALER_AT, DEALER_NAME);
    });
}

const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';
const GOLD = '#e9c45a';

/** the felt, seen from above: the top edge of the canvas is the table's flat edge, its middle the half-moon's centre */
function drawFelt(g: CanvasRenderingContext2D, W: number, H: number): void {
    const k = W / 2 / FELT_R, ox = W / 2;
    const P = (a: number, r: number): [number, number] => [ox + Math.sin(a) * r * k, Math.cos(a) * r * k];
    const gr = g.createRadialGradient(ox, 0, W * 0.02, ox, 0, W / 2);
    gr.addColorStop(0, '#18905f'); gr.addColorStop(0.65, '#0f6b47'); gr.addColorStop(1, '#09482f');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // a fine weave
    g.globalAlpha = 0.05; g.fillStyle = '#000';
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    g.globalAlpha = 1;
    const arc = (r: number, w: number, col: string, dash: number[] = []) => {
        g.save(); g.strokeStyle = col; g.lineWidth = w * k; g.setLineDash(dash.map((d) => d * k));
        g.beginPath(); g.arc(ox, 0, r * k, 0, Math.PI); g.stroke(); g.restore();
    };
    // gold lines inside the rail, and round the printed band
    arc(FELT_R - 0.14, 0.05, GOLD); arc(FELT_R - 0.24, 0.015, 'rgba(233, 196, 90, 0.6)');
    arc(2.33, 0.02, 'rgba(233, 196, 90, 0.75)'); arc(2.92, 0.02, 'rgba(233, 196, 90, 0.75)');
    // writing round the curve, read from the players' side: each letter's top points at the dealer
    const arcText = (text: string, r: number, size: number, col: string) => {
        g.save(); g.font = `${Math.round(size * k)}px ${FONT}`; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
        const ws = [...text].map((ch) => g.measureText(ch).width + size * k * 0.06), span = ws.reduce((a, b) => a + b, 0) / (r * k);
        let a = -span / 2;
        [...text].forEach((ch, i) => {
            const da = ws[i]! / (r * k), [x, y] = P(a + da / 2, r);
            g.save(); g.translate(x, y); g.rotate(-(a + da / 2)); g.fillText(ch, 0, 0); g.restore();
            a += da;
        });
        g.restore();
    };
    arcText('BLACKJACK PAYS 3 TO 2', 2.62, 0.36, GOLD);
    arcText('DEALER STANDS ON ALL 17s', 2.08, 0.19, 'rgba(255, 241, 176, 0.85)');
    arcText('WOBBLE CASINO', 3.95, 0.16, 'rgba(255, 241, 176, 0.32)');
    // a betting circle in front of every seat, a spade in it
    for (let i = 0; i < GEO.seats.length; i++) {
        const [x, y] = P(seatAngle(i), BET_R);
        g.save(); g.translate(x, y);
        g.fillStyle = 'rgba(0, 30, 18, 0.28)'; g.beginPath(); g.arc(0, 0, 0.52 * k, 0, Math.PI * 2); g.fill();
        g.strokeStyle = GOLD; g.lineWidth = 0.05 * k; g.beginPath(); g.arc(0, 0, 0.52 * k, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 0.015 * k; g.beginPath(); g.arc(0, 0, 0.44 * k, 0, Math.PI * 2); g.stroke();
        g.rotate(-seatAngle(i)); g.globalAlpha = 0.3; drawSuit(g, 0, 0, 0, 0.45 * k, GOLD);
        g.restore();
    }
    // where the dealer's cards go
    g.save(); g.strokeStyle = 'rgba(233, 196, 90, 0.4)'; g.lineWidth = 0.02 * k; g.setLineDash([0.08 * k, 0.06 * k]);
    g.strokeRect(ox - 0.78 * k, 0.88 * k, 1.56 * k, 1.14 * k); g.restore();
}

/** the sign behind the dealer */
function drawSign(g: CanvasRenderingContext2D, w: number, h: number): void {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#5c0a1f'); gr.addColorStop(1, '#2e0410');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = GOLD; g.lineWidth = 10; g.strokeRect(10, 10, w - 20, h - 20);
    g.lineWidth = 3; g.strokeRect(26, 26, w - 52, h - 52);
    g.fillStyle = GOLD; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `128px ${FONT}`; g.fillText('BLACKJACK', w / 2, h * 0.44);
    g.font = `40px ${FONT}`; g.fillStyle = '#fff1b0'; g.fillText('PAYS 3 TO 2  ·  DEALER STANDS ON ALL 17s', w / 2, h * 0.8);
    drawSuit(g, 0, 90, h * 0.44, 90, GOLD); drawSuit(g, 1, w - 90, h * 0.44, 90, '#ff5f7e');
}

function buildTable(c: TownBuildContext, low: boolean): void {
    const W = c.world, lib = c.lib;
    const geo = <G extends THREE.BufferGeometry>(g: G): G => lib.own(g);
    const std = (col: string, o: THREE.MeshStandardMaterialParameters = {}) => lib.own(new THREE.MeshStandardMaterial({ color: col, ...o }));
    const wood = std('#4a2210', { roughness: 0.38, metalness: 0.05 });
    const woodD = std('#2c140a', { roughness: 0.5 });
    const leather = std('#6e1024', { roughness: 0.4 });
    const gold = std('#d9a93a', { roughness: 0.26, metalness: 0.85, emissive: '#3a2600', emissiveIntensity: 0.3 });
    const velvet = std('#a8122f', { roughness: 0.92 });
    const velvetD = std('#7c0c23', { roughness: 0.95 });
    const segs = low ? 24 : 56;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, o: { rx?: number; ry?: number; sy?: number; sz?: number; shadow?: boolean } = {}) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(x, y, z);
        mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, 0);
        if (o.sy !== undefined || o.sz !== undefined) mesh.scale.set(1, o.sy ?? 1, o.sz ?? 1);
        mesh.castShadow = mesh.receiveShadow = o.shadow ?? true;
        c.addMesh(mesh);
        return mesh;
    };
    const half = (r0: number, r1: number, h: number) => geo(new THREE.CylinderGeometry(r0, r1, h, segs, 1, false, -Math.PI / 2, Math.PI));
    const box = (w: number, h: number, d: number) => geo(new THREE.BoxGeometry(w, h, d));

    // the table you can't walk through: the half-moon in strips
    const strips: [number, number][] = [[-0.15, 1.8], [1.8, 3.2], [3.2, 4.2], [4.2, 4.9], [4.9, TABLE_R]];
    for (const [z0, z1] of strips) {
        const hw = Math.sqrt(Math.max(0, TABLE_R * TABLE_R - Math.max(0, z0) ** 2));
        W.solid(CX - hw, FLOOR, CZ + z0, CX + hw, TOP, CZ + z1, null);
    }

    // the top: a mahogany apron with a gold band, the felt, the leather rail, the dealer's straight edge
    add(half(TABLE_R, TABLE_R - 0.12, 0.5), wood, CX, TOP - 0.25, CZ);
    add(box(TABLE_R * 2, 0.5, 0.1), wood, CX, TOP - 0.25, CZ + 0.05);
    add(geo(new THREE.TorusGeometry(TABLE_R - 0.08, 0.05, 6, segs, Math.PI)), gold, CX, TOP - 0.47, CZ, { rx: Math.PI / 2, shadow: false });
    // the body under it and its plinth
    add(half(4.1, 4.35, TOP - 0.5 - FLOOR - 0.3), woodD, CX, FLOOR + 0.3 + (TOP - 0.5 - FLOOR - 0.3) / 2, CZ);
    add(box(8.7, TOP - 0.5 - FLOOR - 0.3, 0.1), woodD, CX, FLOOR + 0.3 + (TOP - 0.5 - FLOOR - 0.3) / 2, CZ + 0.05);
    add(half(4.45, 4.55, 0.3), wood, CX, FLOOR + 0.15, CZ);
    add(geo(new THREE.TorusGeometry(4.36, 0.04, 6, segs, Math.PI)), gold, CX, FLOOR + 0.33, CZ, { rx: Math.PI / 2, shadow: false });
    // gold pinstripes down the body
    if (!low) for (let k = 1; k < 8; k++) {
        const a = -Math.PI / 2 + k * Math.PI / 8, h = TOP - 0.5 - FLOOR - 0.3;
        add(box(0.06, h * 0.86, 0.06), gold, CX + Math.sin(a) * 4.22, FLOOR + 0.3 + h / 2, CZ + Math.cos(a) * 4.22, { ry: a, shadow: false });
    }
    // the felt
    const S = low ? 1024 : 2048;
    const feltTex = lib.own(canvasTex(S, S / 2, drawFelt, false));
    feltTex.repeat.set(1, 2);
    feltTex.anisotropy = low ? 1 : 8;
    const felt = add(geo(new THREE.CircleGeometry(FELT_R, segs, Math.PI, Math.PI)), lib.own(new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95, polygonOffset: true, polygonOffsetUnits: -4 })),
        CX, TOP + 0.005, CZ, { rx: -Math.PI / 2, shadow: false });
    felt.receiveShadow = true;
    // the padded rail, a little flattened, with round ends at the dealer's edge
    add(geo(new THREE.TorusGeometry(TABLE_R - 0.3, 0.3, low ? 8 : 14, segs, Math.PI)), leather, CX, TOP + 0.1, CZ, { rx: Math.PI / 2, sz: 0.72 });
    add(geo(new THREE.TorusGeometry(FELT_R + 0.02, 0.035, 6, segs, Math.PI)), gold, CX, TOP + 0.03, CZ, { rx: Math.PI / 2, shadow: false });
    const endG = geo(new THREE.SphereGeometry(0.3, 14, 10));
    for (const s of [-1, 1]) add(endG, leather, CX + s * (TABLE_R - 0.3), TOP + 0.1, CZ, { sy: 0.72 });
    add(box(TABLE_R * 2 - 1.1, 0.14, 0.3), wood, CX, TOP + 0.05, CZ - 0.1);
    add(box(TABLE_R * 2 - 1.1, 0.03, 0.06), gold, CX, TOP + 0.135, CZ - 0.2, { shadow: false });

    // the shoe on the dealer's left, its mouth toward the dealer's hands
    const shoe = new THREE.Group(); shoe.position.set(SHOE_AT.x, TOP, SHOE_AT.z); shoe.rotation.y = -Math.PI / 2; c.addMesh(shoe);
    const sm = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; shoe.add(o); };
    sm(box(0.8, 0.42, 1.3), woodD, 0, 0.21, 0);
    sm(box(0.82, 0.05, 1.32), gold, 0, 0.44, 0);
    sm(box(0.84, 0.46, 0.05), gold, 0, 0.23, 0.66);
    sm(box(0.62, 0.03, 0.9), lib.own(new THREE.MeshStandardMaterial({ color: '#8c1029', roughness: 0.6 })), 0, 0.36, 0.25, -0.35);
    // the discard holder on the dealer's right: clear, with the used cards in it
    add(box(0.82, 0.36, 1.12), lib.own(new THREE.MeshStandardMaterial({ color: '#d8ecff', transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false })), DISCARD_AT.x, TOP + 0.18, DISCARD_AT.z, { shadow: false });
    add(box(0.72, 0.16, 1.0), lib.own(new THREE.MeshStandardMaterial({ color: '#8c1029', roughness: 0.6 })), DISCARD_AT.x, TOP + 0.08, DISCARD_AT.z);
    // the chip rack: a row of chip tubes in front of the dealer
    add(box(3.3, 0.18, 0.8), woodD, RACK_AT.x, TOP + 0.09, RACK_AT.z);
    add(box(3.34, 0.04, 0.84), gold, RACK_AT.x, TOP + 0.2, RACK_AT.z, { shadow: false });
    const tubeG = geo(new THREE.CylinderGeometry(0.15, 0.15, 0.7, 14));
    const order = [7, 6, 5, 4, 3, 2, 4, 5, 6];
    order.forEach((ci, k) => {
        add(tubeG, lib.own(new THREE.MeshStandardMaterial({ color: CHIPS[ci]!.face, roughness: 0.5 })), RACK_AT.x + (k - (order.length - 1) / 2) * 0.34, TOP + 0.3, RACK_AT.z, { rx: Math.PI / 2 });
    });

    // five chairs: a gold stand, a red velvet seat and back in a gold frame; solid, so nobody walks through
    const sh = SEAT_Y - FLOOR;
    const cushG = geo(roundedBox(1.78, 0.4, 1.7, 0.16, low ? 2 : 4)), backG = geo(roundedBox(1.6, 1.75, 0.3, 0.13, low ? 2 : 4));
    const baseG = geo(new THREE.CylinderGeometry(0.62, 0.72, 0.12, 24)), colG = geo(new THREE.CylinderGeometry(0.15, 0.2, sh - 0.62, 12));
    const plateG = box(1.82, 0.08, 1.74), postG = box(0.09, 2.0, 0.34), railG = box(1.78, 0.1, 0.34), knobG = geo(new THREE.SphereGeometry(0.07, 8, 6));
    for (const s of GEO.seats) {
        W.solid(s.x - 0.9, FLOOR, s.z - 0.9, s.x + 0.9, SEAT_Y, s.z + 0.9, null);
        const ch = new THREE.Group(); ch.position.set(s.x, FLOOR, s.z); ch.rotation.y = s.yaw; c.addMesh(ch);
        const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; ch.add(o); };
        put(baseG, gold, 0, 0.06, 0);
        put(colG, gold, 0, 0.12 + (sh - 0.62) / 2, 0);
        put(plateG, gold, 0, sh - 0.44, 0);
        put(cushG, velvet, 0, sh - 0.2, 0);
        put(backG, velvetD, 0, sh + 0.95, -1.05);
        for (const sx of [-0.84, 0.84]) put(postG, gold, sx, sh + 0.9, -1.05);
        put(railG, gold, 0, sh + 1.88, -1.05);
        if (!low) for (const [bx, by] of [[-0.4, 0.6], [0.4, 0.6], [0, 1.0], [-0.4, 1.4], [0.4, 1.4]] as const) put(knobG, gold, bx, sh + by, -0.89);
    }

    // behind the dealer: a low mahogany credenza, brass posts and the sign between them
    const cm = c.cmat('#3a1a0c', { rough: 0.45 }), cg = c.cmat('#d9a93a', { rough: 0.3, metal: 0.8 });
    W.solid(CX - 4.6, FLOOR, CZ - 3.7, CX + 4.6, FLOOR + 2.6, CZ - 2.9, cm);
    W.deco(CX - 4.7, FLOOR + 2.6, CZ - 3.8, CX + 4.7, FLOOR + 2.75, CZ - 2.8, cg);
    W.deco(CX - 4.62, FLOOR + 0.2, CZ - 2.9, CX + 4.62, FLOOR + 0.3, CZ - 2.86, cg);
    const postH = 12.6;
    const postGeo = geo(new THREE.CylinderGeometry(0.13, 0.16, postH - 2.75, 12));
    for (const s of [-1, 1]) {
        add(postGeo, gold, CX + s * 4.25, FLOOR + 2.75 + (postH - 2.75) / 2, CZ - 3.3);
        add(knobG, gold, CX + s * 4.25, FLOOR + postH + 0.05, CZ - 3.3, { sy: 2.4 });
    }
    const signTex = lib.own(canvasTex(1024, 300, drawSign, false));
    c.addSign(CX, FLOOR + 10.4, CZ - 3.28, 8.0, 2.35, signTex, 0);
    add(box(8.3, 0.12, 0.14), gold, CX, FLOOR + 11.64, CZ - 3.3, { shadow: false });
    add(box(8.3, 0.12, 0.14), gold, CX, FLOOR + 9.16, CZ - 3.3, { shadow: false });

    // a brass lamp with three shades hanging over the felt
    const lampY = FLOOR + 14.2, lampZ = CZ + 2.5;
    add(geo(new THREE.CylinderGeometry(0.08, 0.08, 7.4, 10)), gold, CX, lampY, lampZ, { rx: 0, shadow: false }).rotation.z = Math.PI / 2;
    const rodH = CASINO.ceil - lampY;
    const rodG = geo(new THREE.CylinderGeometry(0.04, 0.04, rodH, 6));
    for (const s of [-1, 1]) add(rodG, gold, CX + s * 3.2, lampY + rodH / 2, lampZ, { shadow: false });
    const shadeG = geo(new THREE.CylinderGeometry(0.35, 1.05, 0.85, low ? 12 : 24, 1, true));
    const shadeOut = lib.own(new THREE.MeshStandardMaterial({ color: '#1d5c3c', roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide }));
    const bulb = lib.own(new THREE.MeshBasicMaterial({ color: '#fff3c8' }));
    const bulbG = geo(new THREE.SphereGeometry(0.26, 12, 8)), capG = geo(new THREE.CylinderGeometry(0.2, 0.36, 0.18, 16));
    for (const dx of [-2.5, 0, 2.5]) {
        add(shadeG, shadeOut, CX + dx, lampY - 0.55, lampZ, { shadow: false });
        add(capG, gold, CX + dx, lampY - 0.1, lampZ, { shadow: false });
        add(geo(new THREE.TorusGeometry(1.05, 0.04, 6, 24)), gold, CX + dx, lampY - 0.97, lampZ, { rx: Math.PI / 2, shadow: false });
        add(bulbG, bulb, CX + dx, lampY - 0.78, lampZ, { shadow: false });
    }
}

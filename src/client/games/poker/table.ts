// The Wobble Hold'em table, built into the casino: a dark lacquered oval with a padded burgundy leather rail, a
// wooden race-track and deep green felt printed in gold (the name, the line of five board-card boxes, suit marks), two
// turned pedestals, the dealer's chip rack and card shoe, six red velvet chairs with gold frames, a brass lamp hanging
// over it all, and the dealer behind the north rail. Fetched by def.ts after the town is up.

import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';
import { roundedBox } from '../../engine/avatar/build';
import type { TownBuildContext, TownScene } from '../../town/town';
import { addDealer } from '../casinokit/people';
import { CHIPS, drawSuit } from '../casinokit/cardart';
import { CASINO } from '../../town/casino/layout';
import { BOARD_CARD, BOARD_DX, BOARD_Z, DEALER_AT, FELT_RX, FELT_RZ, FLOOR, GEO, PLAY_RX, PLAY_RZ, POT_Z, PX, PZ, RAIL_RX, RAIL_RZ, SEAT_Y, TOP } from './geo';

const asked = new WeakSet<TownScene>();

/** build the table into the town (once) */
export function addTable(town: TownScene): void {
    if (asked.has(town)) return;
    asked.add(town);
    town.addBuilder((c) => {
        buildTable(c, town.engine?.quality === 'low');
        addDealer(town, 'poker', DEALER_AT, 'Vivienne');
    });
}

/** an oval, as a shape in the x/z plane (shape y = -z after laying it flat) */
function oval(rx: number, rz: number): THREE.Shape {
    const s = new THREE.Shape();
    s.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
    return s;
}

/** an oval ring */
function ring(rx0: number, rz0: number, rx1: number, rz1: number): THREE.Shape {
    const s = oval(rx1, rz1), h = new THREE.Path();
    h.absellipse(0, 0, rx0, rz0, 0, Math.PI * 2, true, 0);
    s.holes.push(h);
    return s;
}

function buildTable(c: TownBuildContext, low: boolean): void {
    const W = c.world, lib = c.lib;
    const own = <T extends { dispose(): void }>(x: T): T => lib.own(x);
    const std = (o: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial(o));
    const seg = low ? 40 : 72;
    const wood = std({ color: '#3a1a0e', roughness: 0.32, metalness: 0.12 });
    const woodL = std({ color: '#6a3418', roughness: 0.38, metalness: 0.1 });
    const gold = std({ color: '#d9a93e', roughness: 0.28, metalness: 0.85, emissive: '#3a2400', emissiveIntensity: 0.35 });
    const leather = std({ color: '#5e0b1d', roughness: 0.48, metalness: 0.05 });
    const velvet = std({ color: '#9a0f2c', roughness: 0.92 });
    const root = new THREE.Group();
    root.position.set(PX, 0, PZ);
    c.addMesh(root);
    /** a flat extruded shape lying on the table, from y up by `depth` */
    const slab = (shape: THREE.Shape, y: number, depth: number, m: THREE.Material, bevel = 0, shadow = true) => {
        const g = own(new THREE.ExtrudeGeometry(shape, { depth, curveSegments: seg, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: low ? 2 : 4 }));
        const o = new THREE.Mesh(g, m);
        o.rotation.x = -Math.PI / 2; o.position.y = y;
        o.castShadow = shadow; o.receiveShadow = true;
        root.add(o);
        return o;
    };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
        const o = new THREE.Mesh(own(g), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = shadow; root.add(o); return o;
    };

    // the body: lacquered wood under the rail, a gold band round it
    slab(oval(RAIL_RX + 0.02, RAIL_RZ + 0.02), TOP - 0.82, 0.58, wood, 0.06);
    slab(ring(RAIL_RX - 0.4, RAIL_RZ - 0.4, RAIL_RX + 0.09, RAIL_RZ + 0.09), TOP - 0.26, 0.06, gold, 0, false);
    // the felt's bed and the wooden race-track inside the rail
    slab(oval(FELT_RX + 0.1, FELT_RZ + 0.1), TOP - 0.22, 0.2, std({ color: '#0a3d26', roughness: 1 }), 0, false);
    slab(ring(PLAY_RX, PLAY_RZ, FELT_RX + 0.05, FELT_RZ + 0.05), TOP - 0.02, 0.05, woodL, 0.015, false);
    // the padded rail
    slab(ring(FELT_RX, FELT_RZ, RAIL_RX, RAIL_RZ), TOP - 0.06, 0.18, leather, 0.15);
    // the felt, printed in gold
    const tex = own(feltTexture(low));
    const fg = own(new THREE.ShapeGeometry(oval(PLAY_RX + 0.02, PLAY_RZ + 0.02), seg));
    const uv = fg.attributes.uv as THREE.BufferAttribute, pos = fg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) / (PLAY_RX + 0.02) + 1) / 2, (pos.getY(i) / (PLAY_RZ + 0.02) + 1) / 2);
    const felt = new THREE.Mesh(fg, std({ map: tex, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
    felt.rotation.x = -Math.PI / 2; felt.position.y = TOP + 0.004; felt.receiveShadow = true;
    root.add(felt);

    // two turned pedestals with gold collars on round feet
    for (const dx of [-2.7, 2.7]) {
        const h = TOP - 0.82 - FLOOR - 0.35;
        mesh(new THREE.CylinderGeometry(0.42, 0.62, h, 20), wood, dx, FLOOR + 0.35 + h / 2, 0);
        mesh(new THREE.CylinderGeometry(1.25, 1.4, 0.35, 28), wood, dx, FLOOR + 0.175, 0);
        mesh(new THREE.TorusGeometry(0.56, 0.07, 8, 24), gold, dx, FLOOR + 0.62, 0).rotation.x = Math.PI / 2;
        mesh(new THREE.TorusGeometry(0.47, 0.06, 8, 24), gold, dx, FLOOR + 0.35 + h * 0.62, 0).rotation.x = Math.PI / 2;
        mesh(new THREE.TorusGeometry(1.3, 0.05, 8, 32), gold, dx, FLOOR + 0.35, 0).rotation.x = Math.PI / 2;
    }
    mesh(new THREE.BoxGeometry(5.4, 0.3, 0.5), wood, 0, FLOOR + 0.9, 0);

    // the dealer's chip rack on the north side, a roll of chips in every colour
    const rz = -(PLAY_RZ - 0.45);
    mesh(new THREE.BoxGeometry(3.1, 0.16, 0.62), wood, 0, TOP + 0.08, rz);
    mesh(new THREE.BoxGeometry(3.16, 0.04, 0.68), gold, 0, TOP + 0.165, rz, false);
    const chipG = own(new THREE.CylinderGeometry(0.17, 0.17, 0.5, 16));
    CHIPS.slice(0, 7).forEach((k, i) => {
        const m = std({ color: k.face, roughness: 0.45 });
        const o = new THREE.Mesh(chipG, m); o.rotation.z = Math.PI / 2; o.position.set(-1.25 + i * 0.42, TOP + 0.3, rz); o.castShadow = true; root.add(o);
    });

    // something to bump into: the oval as three boxes
    for (const [hx, hz] of [[5.6, 1.6], [4.4, 2.9], [2.6, 3.85]] as const) W.solid(PX - hx, FLOOR, PZ - hz, PX + hx, TOP + 0.3, PZ + hz, null);

    // six red velvet chairs on gold frames, facing the table
    const cushG = own(roundedBox(1.9, 0.5, 1.8, 0.2, low ? 2 : 4)), backG = own(roundedBox(1.85, 2.0, 0.36, 0.17, low ? 2 : 4));
    const frameG = own(new THREE.BoxGeometry(2.06, 2.26, 0.16)), railG = own(new THREE.BoxGeometry(2.06, 0.16, 1.96));
    const legG = own(new THREE.CylinderGeometry(0.07, 0.09, SEAT_Y - 0.55 - FLOOR, 10)), knobG = own(new THREE.SphereGeometry(0.13, 12, 8));
    for (const S of GEO.seats) {
        const g = new THREE.Group();
        g.position.set(S.x, 0, S.z); g.rotation.y = S.yaw;
        c.addMesh(g);
        const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
            const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o;
        };
        put(cushG, velvet, 0, SEAT_Y - 0.25, 0);
        put(railG, gold, 0, SEAT_Y - 0.55, 0);
        for (const [lx, lz] of [[-0.85, -0.8], [0.85, -0.8], [-0.85, 0.8], [0.85, 0.8]] as const) put(legG, gold, lx, FLOOR + (SEAT_Y - 0.55 - FLOOR) / 2, lz);
        put(frameG, gold, 0, SEAT_Y + 1.02, -1.0);
        put(backG, velvet, 0, SEAT_Y + 1.02, -0.86);
        put(knobG, gold, -0.98, SEAT_Y + 2.18, -1.0); put(knobG, gold, 0.98, SEAT_Y + 2.18, -1.0);
        // solid: the seat, and the back behind it
        W.solid(S.x - 0.85, FLOOR, S.z - 0.85, S.x + 0.85, SEAT_Y, S.z + 0.85, null);
        const bx = S.x - Math.sin(S.yaw) * 0.95, bz = S.z - Math.cos(S.yaw) * 0.95;
        W.solid(bx - 0.45, FLOOR, bz - 0.45, bx + 0.45, SEAT_Y + 2.2, bz + 0.45, null);
    }

    // a brass lamp with a green glass shade hanging low over the felt
    const ly = TOP + 8.2;
    const lamp = new THREE.Group(); lamp.position.set(0, ly, 0); lamp.scale.set(1.55, 1, 1); root.add(lamp);
    const shade = new THREE.Mesh(own(new THREE.CylinderGeometry(1.5, 2.6, 1.1, 40, 1, true)), std({ color: '#0d4a2e', roughness: 0.3, metalness: 0.4, side: THREE.DoubleSide }));
    lamp.add(shade);
    const rim = new THREE.Mesh(own(new THREE.TorusGeometry(2.6, 0.08, 8, 48)), gold); rim.rotation.x = Math.PI / 2; rim.position.y = -0.55; lamp.add(rim);
    const rim2 = new THREE.Mesh(own(new THREE.TorusGeometry(1.5, 0.07, 8, 40)), gold); rim2.rotation.x = Math.PI / 2; rim2.position.y = 0.55; lamp.add(rim2);
    const glow = new THREE.Mesh(own(new THREE.CircleGeometry(2.5, 40)), std({ color: '#fff4d2', emissive: '#ffe2a0', emissiveIntensity: 1.4, roughness: 1 }));
    glow.rotation.x = Math.PI / 2; glow.position.y = -0.3; lamp.add(glow);
    const cap = new THREE.Mesh(own(new THREE.CylinderGeometry(0.35, 0.5, 0.5, 16)), gold); cap.position.y = 0.8; lamp.add(cap);
    // the rods up to the ceiling
    const rodG = own(new THREE.CylinderGeometry(0.06, 0.06, 1, 6));
    for (const dx of [-2.2, 2.2]) {
        const top = CASINO.ceil - 0.5, h = top - (ly + 0.8);
        const rod = new THREE.Mesh(rodG, gold); rod.scale.y = h; rod.position.set(dx, ly + 0.8 + h / 2, 0); root.add(rod);
    }
    const bar = new THREE.Mesh(own(new THREE.BoxGeometry(4.6, 0.12, 0.12)), gold); bar.position.set(0, ly + 0.85, 0); root.add(bar);
    // a soft pool of light on the felt (a glow decal: no real light, so it costs nothing)
    if (!low) {
        const pool = canvasTex(256, 256, (g2, w, h) => {
            const gr = g2.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
            gr.addColorStop(0, 'rgba(255, 236, 180, 0.22)'); gr.addColorStop(0.6, 'rgba(255, 230, 170, 0.08)'); gr.addColorStop(1, 'rgba(255, 230, 170, 0)');
            g2.fillStyle = gr; g2.fillRect(0, 0, w, h);
        }, false);
        own(pool);
        const pm = own(new THREE.MeshBasicMaterial({ map: pool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
        const pd = new THREE.Mesh(own(new THREE.PlaneGeometry(PLAY_RX * 2.1, PLAY_RZ * 2.3)), pm);
        pd.rotation.x = -Math.PI / 2; pd.position.y = TOP + 0.01; root.add(pd);
    }
}

/** the felt: deep green with a fine weave, a gold line, the five board boxes, the name and suit marks */
function feltTexture(low: boolean): THREE.CanvasTexture {
    const Wp = low ? 1024 : 2048, Hp = Math.round(Wp * (PLAY_RZ / PLAY_RX));
    /** world units (from the middle) to pixels */
    const px = (x: number) => Wp / 2 + (x / PLAY_RX) * (Wp / 2), pz = (z: number) => Hp / 2 + (z / PLAY_RZ) * (Hp / 2);
    const sx = Wp / 2 / PLAY_RX;
    return canvasTex(Wp, Hp, (g, w, h) => {
        const gr = g.createRadialGradient(w / 2, h / 2, 30, w / 2, h / 2, w * 0.55);
        gr.addColorStop(0, '#15774c'); gr.addColorStop(0.65, '#0d5b39'); gr.addColorStop(1, '#073a24');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.globalAlpha = 0.05; g.fillStyle = '#000';
        for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 2);
        for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 2, h);
        g.globalAlpha = 1;
        const goldA = (a: number) => `rgba(236, 196, 92, ${a})`;
        // the betting line: an oval two thirds of the way out
        g.strokeStyle = goldA(0.55); g.lineWidth = 6;
        g.beginPath(); g.ellipse(w / 2, h / 2, w / 2 * 0.62, h / 2 * 0.62, 0, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 2; g.beginPath(); g.ellipse(w / 2, h / 2, w / 2 * 0.6, h / 2 * 0.6, 0, 0, Math.PI * 2); g.stroke();
        // the board line: five boxes for the cards, across the middle
        const cw = (BOARD_CARD[0] + 0.08) * sx, ch = (BOARD_CARD[1] + 0.08) * sx, cy = pz(BOARD_Z - PZ);
        g.strokeStyle = goldA(0.45); g.lineWidth = 5;
        for (let k = 0; k < 5; k++) {
            const x = px((k - 2) * BOARD_DX) - cw / 2, y = cy - ch / 2, r = 14;
            g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + cw, y, x + cw, y + ch, r); g.arcTo(x + cw, y + ch, x, y + ch, r); g.arcTo(x, y + ch, x, y, r); g.arcTo(x, y, x + cw, y, r); g.closePath(); g.stroke();
        }
        // the name, on the players' side of the board, readable from the south
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `${Math.round(0.62 * sx)}px "Lilita One", "Segoe UI", Arial, sans-serif`;
        const ny = cy + ch / 2 + 0.72 * sx;
        g.lineWidth = 10; g.strokeStyle = 'rgba(4, 40, 24, 0.8)'; g.strokeText('WOBBLE HOLD\'EM', w / 2, ny);
        g.fillStyle = goldA(0.92); g.fillText('WOBBLE HOLD\'EM', w / 2, ny);
        g.font = `${Math.round(0.24 * sx)}px "Lilita One", "Segoe UI", Arial, sans-serif`;
        g.fillStyle = goldA(0.7); g.fillText('NO LIMIT  ·  TEXAS HOLD\'EM  ·  WOBBLE CASINO', w / 2, ny + 0.5 * sx);
        // the four suits either side of the name
        const s = 0.42 * sx;
        drawSuit(g, 0, w / 2 - 3.0 * sx, ny, s, goldA(0.8)); drawSuit(g, 1, w / 2 - 2.45 * sx, ny, s, goldA(0.8));
        drawSuit(g, 2, w / 2 + 2.45 * sx, ny, s, goldA(0.8)); drawSuit(g, 3, w / 2 + 3.0 * sx, ny, s, goldA(0.8));
        // "POT" where the dealer pushes the chips
        g.font = `${Math.round(0.26 * sx)}px "Lilita One", "Segoe UI", Arial, sans-serif`;
        g.fillStyle = goldA(0.4); g.fillText('POT', w / 2, pz(POT_Z - PZ) - 0.55 * sx);
    }, false);
}

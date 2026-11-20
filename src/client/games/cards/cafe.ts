// The Bluff Café at the east end of the shop row, as the old game built it: a wooden deck with a low fence and
// planters, the entrance arch with its sign, the rules chalkboard, the Jelly Bar coffee cart, side tables to watch
// from, a pergola with string lights, and the card table with its four chairs. Each chair has its own jelly rig: a
// post behind it, an arm over it with a jelly bucket, and the Jelly Dial on the post facing the table.
// The rigs, dials, buckets, jellies, the rank plate and the turn ring are kept (cafeOf) for the match to move.

import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';
import { lerp } from '../../engine/math';
import type { TownBuildContext, TownScene } from '../../town/town';
import { CHAIR_COLS, CSX, CSY, CSZ, CS_R, CS_SEATY, CS_TOP, SEATS } from './consts';
import { drawDial } from './art';

export interface Dial { g: THREE.Group; disc: THREE.Mesh; tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D; k: number; ang: number }
export interface Bucket { g: THREE.Group; lid: THREE.Mesh }
export interface Jelly { g: THREE.Group; blob: THREE.Mesh; mat: THREE.MeshStandardMaterial }

/** the moving parts of the café */
export interface CafeProps {
    root: THREE.Object3D;
    rig: THREE.Group[];
    dial: Dial[];
    bucket: Bucket[];
    jel: Jelly[];
    /** the rank sprite over the table and the ring at the seat whose turn it is (inside a group, so it can move) */
    plate: THREE.Sprite;
    ring: THREE.Mesh;
}

const built = new WeakMap<TownScene, CafeProps>();
const asked = new WeakSet<TownScene>();

/** build the café into the town (once) */
export function addCafe(town: TownScene): void {
    if (asked.has(town)) return;
    asked.add(town);
    town.addBuilder((c) => built.set(town, buildCafe(c, town.engine?.quality === 'low')));
}

export const cafeOf = (town: TownScene): CafeProps | null => built.get(town) ?? null;

function buildCafe(c: TownBuildContext, low: boolean): CafeProps {
    const W = c.world, solid = W.solid.bind(W), deco = W.deco.bind(W), cmat = c.cmat, lib = c.lib;
    const deckM = c.M.wood, trim = cmat('#3a2a55'), cream = cmat('#fff4dc');
    const std = (col: string, o: THREE.MeshStandardMaterialParameters = {}) => lib.own(new THREE.MeshStandardMaterial({ color: col, ...o }));
    const geo = <G extends THREE.BufferGeometry>(g: G) => lib.own(g);
    // deck, flush with the sidewalk, a low fence on three sides and planters by the entrance
    solid(136, 0, -56, 176, CSY, -20, deckM);
    solid(135.4, CSY, -56.6, 136, CSY + 1.6, -20.6, trim); solid(176, CSY, -56.6, 176.6, CSY + 1.6, -20.6, trim); solid(135.4, CSY, -56.6, 176.6, CSY + 1.6, -56, trim);
    for (const x of [136, 172]) {
        solid(x, CSY, -22.6, x + 4, CSY + 1.8, -20.6, cmat('#8a5a3c')); deco(x + 0.3, CSY + 1.8, -22.3, x + 3.7, CSY + 2.1, -20.9, cmat('#4caf50'));
        for (let k = 0; k < 5; k++) deco(x + 0.5 + k * 0.7, CSY + 2.1, -21.9 + (k % 2) * 0.5, x + 0.9 + k * 0.7, CSY + 2.6, -21.5 + (k % 2) * 0.5, cmat(['#ff6fa5', '#ffd84a', '#ffffff'][k % 3]!));
    }
    // entrance arch with the sign
    solid(145.4, CSY, -21.4, 146.4, 14.4, -20.4, trim); solid(165.6, CSY, -21.4, 166.6, 14.4, -20.4, trim);
    deco(145, 13.8, -21.6, 167, 14.8, -20.2, trim);
    c.addSign(156, 16.3, -20.05, 15, 2.8, c.signTex('BLUFF CAFÉ', 'WOBBLE BLUFF · SIT AT THE TABLE TO PLAY', '#3a1c6e', '#ffd84a'));
    // chalkboard with the rules, facing the street
    const board = canvasTex(512, 400, (g, w, h) => {
        g.fillStyle = '#5b3a1e'; g.fillRect(0, 0, w, h); g.fillStyle = '#1f3b2e'; g.fillRect(14, 14, w - 28, h - 28);
        g.fillStyle = '#ffd84a'; g.textAlign = 'center'; g.font = '900 44px "Segoe UI", Arial, sans-serif'; g.fillText('WOBBLE BLUFF', w / 2, 66);
        g.textAlign = 'left'; g.fillStyle = '#f2f2e8'; g.font = '600 25px "Segoe UI", Arial, sans-serif';
        ['1. Sit down at the table (E)', '2. Play 1-3 cards face down and', '    say they\'re the table rank', '3. Think it\'s a lie? Call BLUFF!', '4. Wrong? Spin the Jelly Dial...', '5. Last one not jellied wins!'].forEach((l, i) => g.fillText(l, 36, 118 + i * 44));
    }, false);
    deco(169.8, CSY, -24.3, 170.1, 6.5, -24, cmat('#5b3a1e')); deco(173.9, CSY, -24.3, 174.2, 6.5, -24, cmat('#5b3a1e'));
    c.addSign(172, 5.2, -23.85, 5.2, 4.06, board);
    // coffee cart at the back: the Jelly Bar
    solid(164, CSY, -54.5, 174, CSY + 3.2, -50.5, cmat('#8a5a3c')); deco(163.8, CSY + 3.2, -54.7, 174.2, CSY + 3.6, -50.3, cream);
    solid(164.2, CSY + 3.6, -54.5, 164.8, 9.5, -53.9, trim); solid(173.2, CSY + 3.6, -54.5, 173.8, 9.5, -53.9, trim);
    for (let k = 0; k < 8; k++) deco(163.6 + k * 1.35, 9.5, -55.2, 164.95 + k * 1.35, 10.1, -50.6 + (k % 2) * 0.2, cmat(k % 2 ? '#ffffff' : '#ff5f7e'));
    c.addSign(169, 7.8, -53.85, 7, 1.4, c.signTex('JELLY BAR', 'WOBBLE LATTES', '#ff5f7e', '#ffffff'));
    // tables for watching on the side
    for (const [x, z] of [[141, -30], [141, -46], [171, -40]] as const) { solid(x - 1.4, CSY, z - 1.4, x + 1.4, 2.9, z + 1.4, null); deco(x - 1.6, 2.6, z - 1.6, x + 1.6, 2.9, z + 1.6, cream); deco(x - 0.2, CSY, z - 0.2, x + 0.2, 2.6, z + 0.2, trim); }
    // pergola with string lights
    for (const [x, z] of [[137.5, -22.5], [174.5, -22.5], [137.5, -54.5], [174.5, -54.5]] as const) solid(x - 0.4, CSY, z - 0.4, x + 0.4, 15, z + 0.4, trim);
    deco(137.1, 14.6, -22.9, 174.9, 15.2, -22.1, trim); deco(137.1, 14.6, -54.9, 174.9, 15.2, -54.1, trim);
    deco(137.1, 14.6, -54.9, 137.9, 15.2, -22.1, trim); deco(174.1, 14.6, -54.9, 174.9, 15.2, -22.1, trim);
    if (!low) {
        const pts: THREE.Vector3[] = [], wire: THREE.Vector3[] = [];
        for (const [x, z] of [[137.5, -22.5], [174.5, -22.5], [174.5, -54.5], [137.5, -54.5]] as const) for (let k = 0; k <= 14; k++) {
            const t = k / 14, px = lerp(x, CSX, t), pz = lerp(z, CSZ, t), py = lerp(14.6, 15.4, t) - Math.sin(t * Math.PI) * 1.6;
            wire.push(new THREE.Vector3(px, py + 0.25, pz)); if (k > 0 && k < 14) pts.push(new THREE.Vector3(px, py, pz));
        }
        const bulbs = new THREE.InstancedMesh(geo(new THREE.SphereGeometry(0.22, 8, 6)), c.M.lamp, pts.length), mx = new THREE.Matrix4();
        pts.forEach((p, i) => { mx.makeTranslation(p.x, p.y, p.z); bulbs.setMatrixAt(i, mx); });
        c.addMesh(bulbs);
        const lineM = lib.own(new THREE.LineBasicMaterial({ color: '#222' }));
        for (let k = 0; k < 4; k++) c.addMesh(new THREE.Line(geo(new THREE.BufferGeometry().setFromPoints(wire.slice(k * 15, k * 15 + 15))), lineM));
    }
    // the table: a collision box and a round top with green felt
    solid(CSX - 2.5, CSY, CSZ - 2.5, CSX + 2.5, CS_TOP, CSZ + 2.5, null);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
        const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = shadow; return o;
    };
    c.addMesh(mesh(geo(new THREE.CylinderGeometry(3.35, 3.35, 0.32, 48)), std('#6b4426'), CSX, CS_TOP - 0.17, CSZ));
    const feltTex = lib.own(canvasTex(512, 512, (g, w, h) => {
        const gr = g.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w / 2); gr.addColorStop(0, '#2fae8a'); gr.addColorStop(1, '#16705a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,216,74,0.55)'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, h / 2, 120, 0, 7); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.font = '900 30px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const s = '· WOBBLE BLUFF · BLUFF CAFÉ ';
        for (let i = 0; i < 2; i++) for (let k = 0; k < s.length; k++) { const a = (i * s.length + k) / (s.length * 2) * Math.PI * 2; g.save(); g.translate(w / 2 + Math.cos(a) * 205, h / 2 + Math.sin(a) * 205); g.rotate(a + Math.PI / 2); g.fillText(s[k]!, 0, 0); g.restore(); }
    }, false));
    const felt = mesh(geo(new THREE.CircleGeometry(3.05, 48)), lib.own(new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95, polygonOffset: true, polygonOffsetUnits: -4 })), CSX, CS_TOP + 0.005, CSZ, false);
    felt.rotation.x = -Math.PI / 2; felt.receiveShadow = true; c.addMesh(felt);
    const legM = std('#2b1f3a');
    c.addMesh(mesh(geo(new THREE.CylinderGeometry(0.45, 0.6, CS_TOP - CSY - 0.4, 12)), legM, CSX, (CS_TOP + CSY - 0.4) / 2, CSZ));
    c.addMesh(mesh(geo(new THREE.CylinderGeometry(1.5, 1.7, 0.25, 24)), legM, CSX, CSY + 0.12, CSZ));

    const props: CafeProps = { root: c.root, rig: [], dial: [], bucket: [], jel: [], plate: null!, ring: null! };
    const boxGeo = geo(new THREE.BoxGeometry(1, 1, 1));
    // four chairs, each with its own jelly rig
    for (const S of SEATS) {
        const { i, ox, oz, px: pdx, pz: pdz, x: sx, z: sz, yaw } = S;
        const col = cmat(CHAIR_COLS[i]!);
        solid(sx - 0.95, CSY, sz - 0.95, sx + 0.95, CS_SEATY, sz + 0.95, col);
        const b0 = 0.95, b1 = 1.3, bx0 = sx + ox * b0 + (ox ? 0 : -0.95), bx1 = sx + ox * b1 + (ox ? 0 : 0.95), bz0 = sz + oz * b0 + (oz ? 0 : -0.95), bz1 = sz + oz * b1 + (oz ? 0 : 0.95);
        solid(bx0, CS_SEATY, bz0, bx1, 4.7, bz1, col);
        // the rig: a post (off to the seat's right so you can stand up behind the chair), an arm, a rope. Its own meshes,
        // so your own rig can be hidden from your seat's camera.
        const px = CSX + ox * 7.3 + pdx * 1.6, pz = CSZ + oz * 7.3 + pdz * 1.6;
        solid(px - 0.35, CSY, pz - 0.35, px + 0.35, 13.6, pz + 0.35, null);
        const rig = new THREE.Group(); c.root.add(rig);
        const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: THREE.Material) => {
            const b = new THREE.Mesh(boxGeo, m); b.scale.set(Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0)); b.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); b.castShadow = b.receiveShadow = true; rig.add(b);
        };
        box(px - 0.35, CSY, pz - 0.35, px + 0.35, 13.6, pz + 0.35, trim);
        const ax = CSX + ox * CS_R + pdx * 1.6, az = CSZ + oz * CS_R + pdz * 1.6;
        box(Math.min(px, ax) - 0.3, 13.0, Math.min(pz, az) - 0.3, Math.max(px, ax) + 0.3, 13.6, Math.max(pz, az) + 0.3, trim);
        const ex = sx + pdx * 1.6, ez = sz + pdz * 1.6;   // the arm's end: a short crossbar over the seat
        box(Math.min(ex, sx) - 0.2, 13.0, Math.min(ez, sz) - 0.2, Math.max(ex, sx) + 0.2, 13.4, Math.max(ez, sz) + 0.2, trim);
        box(sx - 0.06, 11.7, sz - 0.06, sx + 0.06, 13.0, sz + 0.06, cmat('#d8c8a8'));
        props.rig.push(rig);
        // the bucket (tips over on a dunk)
        const bk = new THREE.Group(); bk.position.set(sx, 11.7, sz); c.root.add(bk);
        const pail = mesh(geo(new THREE.CylinderGeometry(1.15, 0.85, 1.4, 16, 1, true)), std(CHAIR_COLS[i]!, { roughness: 0.5, side: THREE.DoubleSide }), 0, -0.75, 0);
        pail.receiveShadow = false; bk.add(pail);
        const lid = mesh(geo(new THREE.CircleGeometry(0.85, 16)), std('#5dff9a', { roughness: 0.2, emissive: '#0c5a2a', emissiveIntensity: 0.4 }), 0, -1.42, 0, false);
        lid.rotation.x = Math.PI / 2; bk.add(lid);
        const rim = mesh(geo(new THREE.TorusGeometry(1.15, 0.08, 6, 20)), std('#ffffff'), 0, -0.05, 0, false);
        rim.rotation.x = Math.PI / 2; bk.add(rim);
        props.bucket.push({ g: bk, lid });
        // the dial on the post, facing the table
        const dc = document.createElement('canvas'); dc.width = dc.height = 256;
        const dctx = dc.getContext('2d')!; drawDial(dctx, 1);
        const dtex = lib.own(new THREE.CanvasTexture(dc)); dtex.colorSpace = THREE.SRGBColorSpace;
        const dg = new THREE.Group(); dg.position.set(px - ox * 0.42, 8.6, pz - oz * 0.42); dg.rotation.y = yaw; c.root.add(dg);
        const disc = mesh(geo(new THREE.CircleGeometry(1.15, 36)), std('#ffffff', { map: dtex, roughness: 0.5, emissive: '#ffffff', emissiveMap: dtex, emissiveIntensity: 0.12 }), 0, 0, 0.02, false);
        dg.add(disc);
        const backD = mesh(geo(new THREE.CircleGeometry(1.25, 36)), std('#2b1640'), 0, 0, 0, false); backD.rotation.y = Math.PI; dg.add(backD);
        const ptr = mesh(geo(new THREE.ConeGeometry(0.22, 0.5, 3)), std('#ffd84a'), 0, 1.28, 0.08, false); ptr.rotation.z = Math.PI; dg.add(ptr);
        props.dial.push({ g: dg, disc, tex: dtex, ctx: dctx, k: 1, ang: 0 });
        // the jelly that lands on you
        const jg = new THREE.Group(); jg.visible = false; c.root.add(jg);
        const jm = std('#46f08a', { transparent: true, opacity: 0.78, roughness: 0.08, metalness: 0.05, emissive: '#0b6b34', emissiveIntensity: 0.45 });
        const blob = new THREE.Mesh(geo(new THREE.SphereGeometry(1.25, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)), jm); blob.scale.set(1.25, 1.35, 1.25); blob.position.y = -0.2; jg.add(blob);
        const dropG = geo(new THREE.SphereGeometry(0.28, 8, 6));
        for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, d = new THREE.Mesh(dropG, jm); d.position.set(Math.cos(a) * 1.25, -0.75 - (k % 3) * 0.25, Math.sin(a) * 1.25); d.scale.y = 1.8; jg.add(d); }
        const shine = new THREE.Mesh(geo(new THREE.SphereGeometry(0.22, 8, 6)), lib.own(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }))); shine.position.set(-0.55, 0.85, 0.55); jg.add(shine);
        props.jel.push({ g: jg, blob, mat: jm });
    }
    // the rank plate over the table and the turn ring (the match sets their pictures and moves them)
    const plate = new THREE.Sprite(lib.own(new THREE.SpriteMaterial({ transparent: true }))); plate.scale.set(2.3, 2.7, 1); plate.visible = false; c.root.add(plate);
    const ringG = new THREE.Group(); c.root.add(ringG);
    const ring = new THREE.Mesh(geo(new THREE.RingGeometry(1.05, 1.35, 36)), lib.own(new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, opacity: 0.85, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2; ring.visible = false; ringG.add(ring);
    props.plate = plate; props.ring = ring;
    return props;
}

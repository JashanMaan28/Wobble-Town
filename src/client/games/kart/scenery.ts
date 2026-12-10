// Everything you see of a track: road, kerbs, verges, walls, reflector posts, terrain, water, the start
// gantry with its countdown lights, the grandstand and crowd, boost pads, item boxes, billboards, and each
// theme's scenery (trees and balloons, palms and a lighthouse, cacti and mesas, a neon city; the newer tracks plant
// Sculta props: farms, woods, city blocks, beaches and mountains, see props.ts and themed.ts). Roads, kerbs and walls
// follow the track's own widths, and rough patches (mud, sand, gravel, snow) are drawn on the road. It all goes in
// one group, freed together (except the shared props). `lite` (low quality) plants less and uses a coarser terrain.

import * as THREE from 'three';
import { clamp, pick, smooth } from '../../engine/math';
import { canvasTex, signTex, speckle } from '../../engine/textures';
import type { MaterialLib } from '../../engine/materials';
import { KCP, KN, KTHEME, KX, KZ, SURFACE, WALL, type SurfaceId } from './constants';
import { plantThemed, themeHeight, themeColor } from './themed';
import { roundedBox, shade } from './models';
import { wrap, type Track } from './track';

const V3 = THREE.Vector3;

export interface Scenery {
    group: THREE.Group;
    boxes: { m: THREE.Mesh; base: number }[];
    lights: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[];
    balloons: { g: THREE.Group; a: number; r: number; y: number; sp: number }[];
    neon: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>[];
    padMat: THREE.MeshStandardMaterial;
    boxMat: THREE.MeshStandardMaterial;
    /** the minimap's background (420 × 420) and where a world point lands on it */
    map: HTMLCanvasElement;
    mp: (p: { x: number; z: number }) => [number, number];
    dispose(): void;
}

const NEON_COLS = ['#ff2bd6', '#00e5ff', '#ffb347', '#8a5cff', '#ff4b6b', '#3bffb0', '#4d7cff'];
const kMat = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });
const kTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, rep = true) => canvasTex(w, h, draw, rep);

export function buildScenery(T: Track, lib: MaterialLib, lite: boolean): Scenery {
    const group = new THREE.Group();
    const KG = <O extends THREE.Object3D>(o: O): O => { group.add(o); return o; };
    const cmat = (c: string) => lib.get(c);
    const TH = KTHEME[T.def.theme], theme = T.def.theme;
    let props: { dispose(): void } | null = null;
    const out: Omit<Scenery, 'map' | 'mp' | 'dispose' | 'padMat' | 'boxMat'> = { group, boxes: [], lights: [], balloons: [], neon: [] };
    const heading = (i: number) => T.heading(i);

    /** a band along the track from l0 to l1 across (numbers, or per track point), or a wall standing at l0 */
    type Across = number | ((i: number) => number);
    function strip(l0: Across, l1: Across, y0: number, m: THREE.Material, uLen: number, opts: { from?: number; to?: number; wall?: number } = {}) {
        const pos: number[] = [], uv: number[] = [], idx: number[] = [];
        const from = opts.from ?? 0, to = opts.to ?? KN;
        const A = typeof l0 === 'number' ? () => l0 : l0, B = typeof l1 === 'number' ? () => l1 : l1;
        for (let s = from; s <= to; s++) {
            const i = wrap(s), p = T.p[i], r = T.r[i], u = (s >= KN ? T.d[i] + T.len : T.d[i]) / uLen, a = A(i), b = B(i);
            if (opts.wall) { pos.push(p.x + r.x * a, p.y + y0, p.z + r.z * a, p.x + r.x * a, p.y + y0 + opts.wall, p.z + r.z * a); uv.push(u, 0, u, 1); }
            else { pos.push(p.x + r.x * a, p.y + y0, p.z + r.z * a, p.x + r.x * b, p.y + y0, p.z + r.z * b); uv.push(u, 0, u, 1); }
        }
        for (let k = 0; k < to - from; k++) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
        g.computeVertexNormals();
        if (!opts.wall && g.attributes.normal.getY(0) < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
        const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.castShadow = !!opts.wall;
        return KG(mesh);
    }

    // ---- road, curbs, verges, walls ----
    const rw = (i: number) => T.rw[i], cw = (i: number) => T.cw[i], ww = (i: number) => T.ww[i];
    const neg = (f: (i: number) => number) => (i: number) => -f(i);
    const dirt = T.surface !== 'asphalt';
    const asphalt = dirt ? groundTex(T.surface, true) : kTex(256, 256, (g, w, h) => {
        g.fillStyle = TH.asphalt; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 4000, TH.glow ? ['#1b1c24', '#111218', '#202130'] : ['rgba(255,255,255,0.06)', 'rgba(0,0,0,0.12)', 'rgba(255,255,255,0.03)'], 2);
        g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(w * 0.18, 0, w * 0.07, h); g.fillRect(w * 0.75, 0, w * 0.07, h);
        g.fillStyle = TH.glow ? '#ff2bd6' : '#f2f2f2'; g.fillRect(0, 0, w, 5); g.fillRect(0, h - 5, w, 5);
        g.fillStyle = TH.glow ? 'rgba(0,229,255,0.85)' : 'rgba(255,255,255,0.75)';
        for (const v of [1 / 3, 2 / 3]) g.fillRect(0, h * v - 2, w * 0.45, 4);   // dashed lane lines: they rush past at speed
    });
    const curb = kTex(128, 32, (g, w, h) => { g.fillStyle = TH.curbA; g.fillRect(0, 0, w / 2, h); g.fillStyle = TH.curbB; g.fillRect(w / 2, 0, w / 2, h); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, h - 4, w, 4); });
    const verge = kTex(128, 128, (g, w, h) => { g.fillStyle = T.vergeKind === 'grass' ? TH.verge : SURFACE[T.vergeKind].color; g.fillRect(0, 0, w, h); speckle(g, w, h, 1500, ['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.1)'], 3); });
    const wallT = kTex(256, 64, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? TH.wallB : TH.wallA; g.fillRect(i * 32, 0, 32, h); } g.fillStyle = TH.wallTop; g.fillRect(0, 0, w, 10); if (TH.glow) { g.fillStyle = '#ff2bd6'; g.fillRect(0, h - 10, w, 6); } g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h - 4, w, 4); });
    strip(neg(rw), rw, 0, kMat({ map: asphalt, roughness: TH.glow ? 0.5 : 0.85, metalness: TH.glow ? 0.2 : 0 }), dirt ? 18 : 26);
    const curbM = TH.glow ? kMat({ map: curb, emissive: '#ffffff', emissiveMap: curb, emissiveIntensity: 0.6, toneMapped: false }) : kMat({ map: curb, roughness: 0.7 });
    strip(rw, cw, 0.06, curbM, 8); strip(neg(cw), neg(rw), 0.06, curbM, 8);
    const vergeM = kMat({ map: verge, roughness: 0.95 });
    strip(cw, ww, -0.05, vergeM, 14); strip(neg(ww), neg(cw), -0.05, vergeM, 14);
    const wallM = TH.glow ? kMat({ map: wallT, emissive: '#ffffff', emissiveMap: wallT, emissiveIntensity: 0.9, side: THREE.DoubleSide, toneMapped: false }) : kMat({ map: wallT, roughness: 0.6, side: THREE.DoubleSide });
    const wallH = theme === 'alpine' || theme === 'farm' || theme === 'woods' ? 1.9 : 2.8;
    strip(ww, ww, -0.4, wallM, 9, { wall: wallH }); strip(neg(ww), neg(ww), -0.4, wallM, 9, { wall: wallH });
    const checker = kTex(128, 128, (g) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fafafa'; g.fillRect(x * 32, y * 32, 32, 32); } });
    strip(neg(rw), rw, 0.04, kMat({ map: checker, roughness: 0.6 }), 8, { from: 0, to: 3 });
    // rough patches on the road: mud, sand, gravel, snow
    const patchMats = new Map<SurfaceId, THREE.Material>();
    for (const pt of T.patches) {
        let pm = patchMats.get(pt.kind);
        if (!pm) { pm = kMat({ map: groundTex(pt.kind, false), roughness: pt.kind === 'mud' ? 0.35 : 0.95, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); patchMats.set(pt.kind, pm); }
        strip((i) => pt.l0 * T.rw[i], (i) => pt.l1 * T.rw[i], 0.05, pm, 12, { from: pt.i0, to: pt.i0 + pt.n }).castShadow = false;
    }
    // reflector posts on top of the walls every few metres: lots of things flicking past = speed
    {
        const posts: [number, number][] = [], step = Math.max(1, Math.round(18 / T.seg));
        for (let i = 0; i < KN; i += step) for (const s of [-1, 1]) posts.push([i, s]);
        const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.6, 0.5), kMat({ color: '#ffffff', emissive: TH.glow ? '#00e5ff' : '#ffb300', emissiveIntensity: TH.glow ? 2 : 0.5, toneMapped: !TH.glow }), posts.length);
        const dm = new THREE.Object3D();
        posts.forEach(([i, s], n) => { const p = T.p[i], r = T.r[i]; dm.position.set(p.x + r.x * s * T.ww[i], p.y + wallH + 0.3, p.z + r.z * s * T.ww[i]); dm.rotation.y = heading(i); dm.updateMatrix(); pm.setMatrixAt(n, dm.matrix); });
        KG(pm);
    }
    // ---- terrain ----
    const coarse: THREE.Vector3[] = [], coarseI: number[] = []; for (let i = 0; i < KN; i += 6) { coarse.push(T.p[i]); coarseI.push(i); }
    let ext = 0; for (const p of T.p) ext = Math.max(ext, Math.abs(p.x - KX), Math.abs(p.z - KZ));
    const GS = (ext + 380) * 2, GN = lite ? 110 : 180;
    let lake: { c: THREE.Vector3; r: number } | null = null;
    if (theme === 'sunset') {
        for (const [lx, lz] of [[0, 20], [20, 40], [-40, 40], [60, 10], [-20, -40]]) {
            const c = new V3(KX + lx * T.def.scale!, 0, KZ + lz * T.def.scale!); let md = 1e9; for (const p of coarse) md = Math.min(md, Math.hypot(p.x - c.x, p.z - c.z));
            if (md > 110) { lake = { c, r: Math.min(95, md - 45) }; break; }
        }
    }
    /** the nearest track point to (x, z) (coarsely): distance, its height, its index */
    const nearInfo = (x: number, z: number): [number, number, number] => { let md = 1e9, ty = 0, ni = 0; for (let k = 0; k < coarse.length; k++) { const p = coarse[k], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < md) { md = d; ty = p.y; ni = coarseI[k]; } } return [Math.sqrt(md), ty, ni]; };
    const heightAt = (x: number, z: number): [number, number] => {
        const [md, ty, ni] = nearInfo(x, z), far = Math.hypot(x - KX, z - KZ);
        const themed = themeHeight(T, theme, x, z, md, ty, ni, ext);
        if (themed !== null) return [themed, md];
        const roll = (Math.sin(x * 0.021) + Math.sin(z * 0.017 + 1.3) + Math.sin((x - z) * 0.011)) * 2.2;
        let y: number;
        if (theme === 'coast') y = ty * (1 - smooth(WALL + 6, 140, md)) + roll * 0.8 * smooth(40, 120, md) - 9 * smooth(70, 190, md);
        else if (theme === 'canyon') { const n = Math.sin(x * 0.013) * Math.sin(z * 0.011) * 12 + Math.sin(x * 0.031 + z * 0.02) * 5; y = ty * (1 - smooth(WALL + 4, 70, md)) + (ty + 38 + n) * smooth(WALL + 14, 95, md); }
        else if (theme === 'neon') y = ty - 0.7;
        else y = ty * (1 - smooth(WALL + 4, 150, md)) + roll * smooth(40, 170, md) + smooth(ext * 0.8 + 120, ext + 360, far) * 75 - 0.4;
        if (md < WALL + 3) y = ty - 0.6;
        if (lake) { const ld = Math.hypot(x - lake.c.x, z - lake.c.z); y -= 7 * (1 - smooth(lake.r * 0.6, lake.r * 1.15, ld)); }
        return [y, md];
    };
    {
        const pos: number[] = [], col: number[] = [], idx: number[] = [], cc = new THREE.Color();
        const sand1 = new THREE.Color('#d7c189'), canyonHi = new THREE.Color('#e3b07a'), neonHi = new THREE.Color('#22223a'), snow = new THREE.Color('#e9eef2');
        for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) {
            const x = KX - GS / 2 + i * GS / GN, z = KZ - GS / 2 + j * GS / GN, [y] = heightAt(x, z);
            pos.push(x, y, z);
            const n = (Math.sin(x * 0.13) * Math.sin(z * 0.11) + 1) * 0.5;
            const tc = themeColor(theme, x, z, y, n, cc);
            if (tc) { /* the newer themes colour their own ground */ }
            else if (theme === 'coast') { if (y < -1.2) cc.set('#e9d6a0').lerp(sand1, clamp(-y / 9, 0, 1)); else cc.setHSL(0.27 + n * 0.04, 0.5, 0.4 + n * 0.06); }
            else if (theme === 'canyon') { const band = Math.floor((y + 50) / 6) % 3; cc.set(['#c1683c', '#d98a52', '#a9512e'][((band % 3) + 3) % 3]).lerp(canyonHi, n * 0.25); }
            else if (theme === 'neon') cc.set('#16161f').lerp(neonHi, n * 0.5);
            else if (lake && Math.hypot(x - lake.c.x, z - lake.c.z) < lake.r * 1.2) cc.set('#e8d39a');
            else if (y > 30) cc.set('#8a9a6a').lerp(snow, smooth(48, 62, y));
            else cc.setHSL(0.27 + n * 0.04, 0.48, 0.38 + n * 0.07);
            col.push(cc.r, cc.g, cc.b);
        }
        for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const a = j * (GN + 1) + i, b = a + 1, c = a + GN + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
        const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); tg.setIndex(idx); tg.computeVertexNormals();
        const terrain = KG(new THREE.Mesh(tg, kMat({ vertexColors: true, roughness: 0.95 }))); terrain.receiveShadow = true;
    }
    if (theme === 'coast') { const sea = KG(new THREE.Mesh(new THREE.PlaneGeometry(GS * 3, GS * 3), kMat({ color: '#2a8fd4', roughness: 0.1, metalness: 0.25, transparent: true, opacity: 0.9 }))); sea.rotation.x = -Math.PI / 2; sea.position.set(KX, -2.4, KZ); }
    if (lake) { const w = KG(new THREE.Mesh(new THREE.CircleGeometry(lake.r * 1.2, 48), kMat({ color: '#2f95d6', roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.85 }))); w.rotation.x = -Math.PI / 2; w.position.set(lake.c.x, -2.6, lake.c.z); }
    // ---- start gantry with countdown lights ----
    const s0 = T.p[0], r0 = T.r[0], h0 = heading(0);
    const W0 = T.ww[0];
    for (const sgn of [-1, 1]) { const post = KG(new THREE.Mesh(new THREE.BoxGeometry(1.8, 17, 1.8), cmat('#2b2e35'))); post.position.set(s0.x + r0.x * sgn * (W0 + 1.5), s0.y + 8.5, s0.z + r0.z * sgn * (W0 + 1.5)); post.castShadow = true; }
    const beamG = KG(new THREE.Group()); beamG.position.set(s0.x, s0.y + 16, s0.z); beamG.rotation.y = h0 + Math.PI / 2;
    const beamM = new THREE.Mesh(new THREE.BoxGeometry((W0 + 2.5) * 2, 3.6, 1.4), cmat('#2b2e35')); beamM.castShadow = true; beamG.add(beamM);
    const ban = signTex('WOBBLE KART', T.def.name.toUpperCase(), '#ff4b2b');
    for (const sgn of [-1, 1]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(30, W0 * 2 - 2), 3.2), kMat({ map: ban, emissive: '#ffffff', emissiveMap: ban, emissiveIntensity: 0.3 })); pl.position.set(0, 0, sgn * 0.75); pl.rotation.y = sgn > 0 ? 0 : Math.PI; beamG.add(pl); }
    for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), kMat({ color: '#3a1010', emissive: '#ff1a1a', emissiveIntensity: 0 })); l.position.set(-7 + i * 7, -2.8, 0); beamG.add(l); out.lights.push(l); }
    // ---- grandstand + crowd along the start straight ----
    const dm = new THREE.Object3D(), c2 = new THREE.Color();
    {
        const tiers = 5, crowdPos: { x: number; y: number; z: number; h: number }[] = [], stepI = Math.max(1, Math.round(4 / T.seg)), from = -Math.round(90 / T.seg), to = Math.round(110 / T.seg);
        const standM = cmat('#8d99ae'), seat = [cmat('#e63946'), cmat('#1d3557')];
        // the stand's blocks: one instanced mesh per colour (the old game made each block its own mesh)
        const blocks: THREE.Matrix4[][] = [[], [], []];
        for (let s = from; s < to; s += stepI) {
            const i = wrap(s), p = T.p[i], r = T.r[i], h = heading(i);
            for (let tI = 0; tI < tiers; tI++) {
                const l = T.ww[i] + 6 + tI * 3.2, y = p.y + 0.6 + tI * 1.8;
                dm.position.set(p.x + r.x * l, (p.y + y) / 2 + 0.5, p.z + r.z * l); dm.rotation.set(0, h, 0); dm.scale.set(4.4, 1.8 + tI * 1.8, 3.2); dm.updateMatrix();
                blocks[tI % 2 ? 2 : (Math.floor(s / stepI) & 1)].push(dm.matrix.clone());
                for (const off of [-1, 1]) crowdPos.push({ x: p.x + r.x * l + T.t[i].x * off, y: y + 1.6, z: p.z + r.z * l + T.t[i].z * off, h });
            }
        }
        dm.scale.set(1, 1, 1);
        const unit = new THREE.BoxGeometry(1, 1, 1);
        [seat[0], seat[1], standM].forEach((m, n) => { const im = KG(new THREE.InstancedMesh(unit, m, blocks[n].length)); blocks[n].forEach((mx, j) => im.setMatrixAt(j, mx)); im.receiveShadow = true; });
        const crowdM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.5, 0.8), kMat({}), crowdPos.length);
        crowdPos.forEach((c, n) => { dm.position.set(c.x, c.y, c.z); dm.rotation.set(0, c.h + Math.PI / 2, 0); dm.updateMatrix(); crowdM.setMatrixAt(n, dm.matrix); c2.set(pick(['#e74c3c', '#3498db', '#f1c40f', '#2ecc71', '#9b59b6', '#ffffff', '#e67e22', '#ff6fae'])); crowdM.setColorAt(n, c2); });
        crowdM.castShadow = true; KG(crowdM);
        const a = wrap(from), b = wrap(to), pa = T.p[a], pb = T.p[b], mid = pa.clone().lerp(pb, 0.5), len = pa.distanceTo(pb) + 6, rr = T.r[0];
        const roof = KG(new THREE.Mesh(new THREE.BoxGeometry(len, 0.6, tiers * 3.2 + 6), cmat(theme === 'neon' ? '#22223a' : '#f1faee'))); roof.position.set(mid.x + rr.x * (W0 + 6 + tiers * 1.6), pa.y + 16, mid.z + rr.z * (W0 + 6 + tiers * 1.6)); roof.rotation.y = h0 + Math.PI / 2; roof.castShadow = true;
    }
    // ---- boost pads + item boxes ----
    const chev = kTex(128, 128, (g, w, h) => { g.fillStyle = '#ff9f1c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffe14d'; for (let k = 0; k < 2; k++) { g.beginPath(); const y = k * 64; g.moveTo(10, y + 56); g.lineTo(64, y + 10); g.lineTo(118, y + 56); g.lineTo(118, y + 34); g.lineTo(64, y - 12); g.lineTo(10, y + 34); g.closePath(); g.fill(); } });
    const padMat = kMat({ map: chev, emissive: '#ff9f1c', emissiveMap: chev, emissiveIntensity: 0.9, roughness: 0.4 });
    for (const pd of T.pads) strip(pd.lat - 4, pd.lat + 4, 0.08, padMat, 8, { from: pd.i0, to: pd.i1 }).castShadow = false;
    const qTex = kTex(128, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#ff5ea8'); gr.addColorStop(0.5, '#ffd23f'); gr.addColorStop(1, '#3bd1ff'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(8, 8, w - 16, h - 16); g.font = '900 92px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = '#ffffff'; g.strokeText('?', w / 2, h / 2 + 6); g.fillStyle = '#ff4b2b'; g.fillText('?', w / 2, h / 2 + 6); }, false);
    const boxMat = kMat({ map: qTex, transparent: true, opacity: 0.88, emissive: '#ffffff', emissiveMap: qTex, emissiveIntensity: 0.35, roughness: 0.2 });
    const boxGeo = roundedBox(2.8, 2.8, 2.8, 0.5, 3);
    for (const bp of T.boxes) { const m = KG(new THREE.Mesh(boxGeo, boxMat)); m.position.copy(bp); m.castShadow = true; out.boxes.push({ m, base: bp.y }); }
    // ---- billboards ----
    const ads: [string, string, string][] = [['SCOOPS', 'ICE CREAM', '#ff5fa2'], ['SLICE', 'PIZZA', '#e74c3c'], ['PIXEL ARCADE', 'STRIKE · SOCCER', '#7b2ff7'], ['DRIFT!', 'HOLD SPACE', '#1e88e5'], ['BEAN THERE', 'CAFÉ', '#6f4e37'], ['WOBBLE KART', T.def.name.toUpperCase(), '#ff4b2b'], ['COMMUNITY CENTER', 'VOTE ON IDEAS', '#6a5d50'], ['BOOK NOOK', 'BOOKS', '#2e7d32'], ['GO FASTER', 'BOOST PADS AHEAD', '#ff9f1c'], ['WOBBLE TOWN', 'WELCOMES YOU', '#2e86de']];
    const postGeo = new THREE.BoxGeometry(0.6, 10, 0.6), boardGeo = new THREE.PlaneGeometry(18, 4), backGeo = new THREE.BoxGeometry(18.4, 4.4, 0.4);
    ads.forEach(([a, b, c], n) => {
        const i = Math.round(KN * (0.06 + n * 0.093)), p = T.p[i], side = n % 2 ? 1 : -1, r = T.r[i], l = (T.ww[i] + 8) * side;
        const g = KG(new THREE.Group()); g.position.set(p.x + r.x * l, p.y, p.z + r.z * l); g.rotation.y = heading(i) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        for (const dx of [-7, 7]) { const post = new THREE.Mesh(postGeo, cmat('#2b2e35')); post.position.set(dx, 5, -0.3); post.castShadow = true; g.add(post); }
        const t = signTex(a, b, c); const board = new THREE.Mesh(boardGeo, kMat({ map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: theme === 'neon' ? 0.9 : 0.2 })); board.position.y = 9; g.add(board);
        const back = new THREE.Mesh(backGeo, cmat('#2b2e35')); back.position.set(0, 9, -0.25); back.castShadow = true; g.add(back);
    });
    // ---- theme scenery ----
    const less = (n: number) => (lite ? Math.round(n * 0.5) : n);
    const spots = (n: number, minD: number, maxFar: number, check?: (x: number, z: number, y: number) => boolean) => {
        const o: [number, number, number][] = [];
        for (let k = 0; k < n * 8 && o.length < n; k++) { const x = KX + (Math.random() - 0.5) * GS * 0.95, z = KZ + (Math.random() - 0.5) * GS * 0.95; const [y, md] = heightAt(x, z); if (md < minD || md > maxFar) continue; if (check && !check(x, z, y)) continue; o.push([x, y, z]); }
        return o;
    };
    if (theme === 'sunset') {
        const sp = spots(less(420), WALL + 10, 700, (x, z) => !lake || Math.hypot(x - lake.c.x, z - lake.c.z) > lake.r * 1.25);
        trees(sp, 0.3);
        balloons(ext);
        tunnel(T.nearestAll(new V3(KX + KCP[7][0] * T.def.scale!, 0, KZ + KCP[7][2] * T.def.scale!)), 70, 40, '#a38b6d');
    } else if (theme === 'coast') {
        const sp = spots(less(260), WALL + 8, 140, (_x, _z, y) => y > -0.8);
        palms(sp);
        {
            const [x, y, z] = spots(1, 70, 130, (_x, _z, yy) => yy > 0)[0] ?? [KX, 0, KZ]; const lh = KG(new THREE.Group()); lh.position.set(x, y, z);
            for (let k = 0; k < 6; k++) { const seg = new THREE.Mesh(new THREE.CylinderGeometry(4 - k * 0.35, 4.3 - k * 0.35, 6, 16), cmat(k % 2 ? '#ffffff' : '#e53935')); seg.position.y = 3 + k * 6; seg.castShadow = true; lh.add(seg); }
            const top = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 3, 12), kMat({ color: '#fff7c4', emissive: '#ffe066', emissiveIntensity: 1.2 })); top.position.y = 38; lh.add(top);
        }
        for (let k = 0; k < 9; k++) {
            const a = Math.random() * 6.28, rr = ext + 120 + Math.random() * 200; const b = KG(new THREE.Group()); b.position.set(KX + Math.cos(a) * rr, -2.2, KZ + Math.sin(a) * rr); b.rotation.y = Math.random() * 6;
            const hull = new THREE.Mesh(new THREE.BoxGeometry(4, 1.4, 11), cmat('#ffffff')); hull.position.y = 0.6; b.add(hull); const mast = new THREE.Mesh(new THREE.BoxGeometry(0.3, 10, 0.3), cmat('#6d4528')); mast.position.y = 6; b.add(mast);
            const sail = new THREE.Mesh(new THREE.ConeGeometry(3.5, 8, 3), cmat(pick(['#e53935', '#fdd835', '#1e88e5', '#ffffff']))); sail.position.set(0, 6, 1.5); sail.scale.z = 0.1; b.add(sail);
        }
        balloons(ext);
    } else if (theme === 'canyon') {
        const cact = spots(less(160), WALL + 6, 60);
        const cm = cmat('#3f8f3a'), cg = new THREE.CylinderGeometry(0.7, 0.8, 7, 8), ag = new THREE.CylinderGeometry(0.5, 0.5, 3, 8);
        const trunks = KG(new THREE.InstancedMesh(cg, cm, cact.length)), arms = KG(new THREE.InstancedMesh(ag, cm, cact.length * 2));
        cact.forEach(([x, y, z], n) => {
            dm.position.set(x, y + 3.5, z); dm.rotation.set(0, Math.random() * 6, 0); dm.scale.setScalar(1); dm.updateMatrix(); trunks.setMatrixAt(n, dm.matrix);
            for (const s of [0, 1]) { dm.position.set(x + (s ? 1.3 : -1.3), y + 4 + s, z); dm.rotation.set(0, 0, s ? -0.4 : 0.4); dm.updateMatrix(); arms.setMatrixAt(n * 2 + s, dm.matrix); }
        });
        trunks.castShadow = arms.castShadow = true;
        const mes = spots(40, 120, 900); const mg = new THREE.CylinderGeometry(1, 1.15, 1, 7);
        const mesas = KG(new THREE.InstancedMesh(mg, cmat('#b65a33'), mes.length));
        mes.forEach(([x, y, z], n) => { const h = 30 + Math.random() * 60, rr = 25 + Math.random() * 45; dm.position.set(x, y + h / 2 - 4, z); dm.rotation.set(0, Math.random() * 6, 0); dm.scale.set(rr, h, rr); dm.updateMatrix(); mesas.setMatrixAt(n, dm.matrix); });
        mesas.castShadow = true;
        tunnel(Math.round(KN * 0.56), 90, 60, '#9a4a2a');
        if (T.jumpIdx !== undefined) {
            const i = T.jumpIdx; const sign = signTex('JUMP!', 'HOLD THE GAS', '#ff7a00');
            for (const s of [-1, 1]) { const g = KG(new THREE.Mesh(new THREE.PlaneGeometry(10, 2.4), kMat({ map: sign, emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: 0.3, side: THREE.DoubleSide }))); const j = wrap(i - Math.round(40 / T.seg)), q = T.p[j], r = T.r[j]; g.position.set(q.x + r.x * s * (WALL + 1), q.y + 6, q.z + r.z * s * (WALL + 1)); g.rotation.y = heading(j) + Math.PI; }
        }
    } else if (theme !== 'neon') {
        // the newer tracks: Sculta props, planted when their files arrive (see themed.ts)
        props = plantThemed({ T, theme, group, lite, heightAt, nearInfo, extent: GS });
    } else {
        // city blocks with glowing windows
        const winTex = kTex(64, 128, (g, w, h) => { g.fillStyle = '#0d0d18'; g.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 10) for (let x = 4; x < w; x += 10) if (Math.random() < 0.55) { g.fillStyle = pick(['#ffd56b', '#7df9ff', '#ff6bd5', '#ffffff']); g.fillRect(x, y, 5, 6); } });
        const bm = kMat({ map: winTex, emissive: '#ffffff', emissiveMap: winTex, emissiveIntensity: 0.85, roughness: 0.6 });
        const bl = spots(less(320), WALL + 18, 420);
        const blocks = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bm, bl.length));
        bl.forEach(([x, y, z], n) => { const h = 20 + Math.random() * (Math.random() < 0.2 ? 140 : 60), w = 12 + Math.random() * 18; dm.position.set(x, y + h / 2, z); dm.rotation.set(0, Math.random() * 6, 0); dm.scale.set(w, h, w); dm.updateMatrix(); blocks.setMatrixAt(n, dm.matrix); });
        // glowing arches over the track: they whoosh past
        const step = Math.round(140 / T.seg), am = kMat({ color: '#000', emissive: '#ff2bd6', emissiveIntensity: 2.2, toneMapped: false }), am2 = kMat({ color: '#000', emissive: '#00e5ff', emissiveIntensity: 2.2, toneMapped: false });
        const archGeo = new THREE.TorusGeometry(WALL + 1, 0.55, 8, 40, Math.PI);
        for (let i = Math.round(60 / T.seg); i < KN - 40; i += step) { const p = T.p[i]; const a = KG(new THREE.Mesh(archGeo, (i / step) % 2 < 1 ? am : am2)); a.position.set(p.x, p.y - 0.4, p.z); a.rotation.y = heading(i) + Math.PI / 2; a.scale.set(1, 0.62, 1); out.neon.push(a); }
        neonCity(blocks, bm);
    }
    // ---- minimap ----
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of T.p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const S = 360 / Math.max(x1 - x0, z1 - z0), ox = (420 - (x1 - x0) * S) / 2, oz = (420 - (z1 - z0) * S) / 2;
    const mc = document.createElement('canvas'); mc.width = mc.height = 420; const g = mc.getContext('2d')!;
    const mp = (p: { x: number; z: number }): [number, number] => [ox + (p.x - x0) * S, oz + (p.z - z0) * S];
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const [w, c] of [[30, 'rgba(0,0,0,0.45)'], [22, '#f2f4f5'], [14, '#5d6470']] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); T.p.forEach((p, i) => { if (i % 4) return; const [x, y] = mp(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.stroke(); }
    // rough patches in their own colour
    g.lineWidth = 10;
    for (const pt of T.patches) { g.strokeStyle = SURFACE[pt.kind].color; g.beginPath(); for (let k = 0; k <= pt.n; k += 4) { const [x, y] = mp(T.p[wrap(pt.i0 + k)]); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
    { const [sx, sy] = mp(T.p[0]); g.fillStyle = '#ffffff'; g.fillRect(sx - 4, sy - 12, 8, 24); }

    function tunnel(ti: number, back: number, fwd: number, color: string) {
        const from = ti - Math.round(back / T.seg), to = ti + Math.round(fwd / T.seg), M = 14, R = WALL + 1.5, pos2: number[] = [], id2: number[] = [];
        for (let s = from; s <= to; s++) { const i = wrap(s), p = T.p[i], r = T.r[i]; for (let k = 0; k <= M; k++) { const a = k / M * Math.PI; pos2.push(p.x + r.x * Math.cos(a) * R, p.y - 0.4 + Math.sin(a) * 17, p.z + r.z * Math.cos(a) * R); } }
        for (let s = 0; s < to - from; s++) for (let k = 0; k < M; k++) { const a = s * (M + 1) + k, b = a + M + 1; id2.push(a, b, a + 1, a + 1, b, b + 1); }
        const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(pos2, 3)); tg.setIndex(id2); tg.computeVertexNormals();
        const tun = KG(new THREE.Mesh(tg, kMat({ color, roughness: 0.9, side: THREE.DoubleSide }))); tun.castShadow = true; tun.receiveShadow = true;
        const lampStep = Math.max(1, Math.round(10 / T.seg)), lm = kMat({ color: '#fff3c4', emissive: '#ffd56b', emissiveIntensity: 1.6 }), lg = new THREE.BoxGeometry(7, 0.3, 1.4);
        for (let s = from + 2; s < to; s += lampStep) { const i = wrap(s), p = T.p[i]; const lamp = KG(new THREE.Mesh(lg, lm)); lamp.position.set(p.x, p.y + 16.4, p.z); lamp.rotation.y = heading(i); }
        const ringGeo = new THREE.TorusGeometry(R + 0.8, 1.6, 8, 24, Math.PI);
        for (const s of [from, to]) { const i = wrap(s), p = T.p[i]; const ring = KG(new THREE.Mesh(ringGeo, cmat(shade(color, 0.7)))); ring.position.set(p.x, p.y - 0.4, p.z); ring.rotation.y = heading(i) + Math.PI / 2; ring.scale.set(1, 17 / R, 1); ring.castShadow = true; }
    }
    function trees(sp: [number, number, number][], roundFrac: number) {
        const d = new THREE.Object3D(), cc = new THREE.Color();
        const trunks = KG(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.8, 5, 6), cmat('#6d4528'), sp.length));
        const pines = KG(new THREE.InstancedMesh(new THREE.ConeGeometry(4, 9, 7), cmat('#2f7d3a'), sp.length)), rounds = KG(new THREE.InstancedMesh(new THREE.IcosahedronGeometry(4.5, 1), cmat('#4a9d3c'), sp.length));
        let np = 0, nr = 0;
        sp.forEach(([x, y, z]) => {
            const s = 0.9 + Math.random() * 0.9, round = Math.random() < roundFrac;
            d.position.set(x, y + 2.5 * s, z); d.rotation.set(0, Math.random() * 6, 0); d.scale.setScalar(s); d.updateMatrix(); trunks.setMatrixAt(np + nr, d.matrix);
            d.position.set(x, y + (round ? 8 : 9) * s, z); d.updateMatrix(); cc.setHSL(0.28 + Math.random() * 0.06, 0.5, 0.3 + Math.random() * 0.1);
            if (round) { rounds.setMatrixAt(nr, d.matrix); rounds.setColorAt(nr++, cc); } else { pines.setMatrixAt(np, d.matrix); pines.setColorAt(np++, cc); }
        });
        trunks.count = np + nr; pines.count = np; rounds.count = nr;
        for (const m of [trunks, pines, rounds]) { m.castShadow = true; m.receiveShadow = true; }
    }
    function palms(sp: [number, number, number][]) {
        const d = new THREE.Object3D();
        const trunks = KG(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.7, 10, 7), cmat('#9c7a4c'), sp.length));
        const fr = new THREE.BoxGeometry(1.4, 0.2, 7); fr.translate(0, 0, 3.4);
        const fronds = KG(new THREE.InstancedMesh(fr, cmat('#2e9e4f'), sp.length * 6));
        sp.forEach(([x, y, z], n) => {
            const s = 0.9 + Math.random() * 0.5, lean = (Math.random() - 0.5) * 0.3;
            d.position.set(x, y + 5 * s, z); d.rotation.set(lean, 0, lean); d.scale.setScalar(s); d.updateMatrix(); trunks.setMatrixAt(n, d.matrix);
            for (let k = 0; k < 6; k++) { d.position.set(x + lean * 10 * s, y + 10 * s, z + lean * 10 * s); d.rotation.set(0.45, k / 6 * Math.PI * 2 + n, 0, 'YXZ'); d.scale.setScalar(s); d.updateMatrix(); fronds.setMatrixAt(n * 6 + k, d.matrix); }
        });
        trunks.castShadow = fronds.castShadow = true;
    }
    function balloons(e: number) {
        const stripeTex = (a: string, b: string) => kTex(256, 64, (gg) => { for (let i = 0; i < 8; i++) { gg.fillStyle = i % 2 ? a : b; gg.fillRect(i * 32, 0, 32, 64); } }, true);
        const cols: [string, string][] = [['#e63946', '#ffd166'], ['#118ab2', '#ffffff'], ['#06d6a0', '#ef476f'], ['#ff9f1c', '#7b2ff7'], ['#ffd23f', '#1e88e5']];
        for (let n = 0; n < 5; n++) {
            const bg = KG(new THREE.Group());
            const env = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 18), kMat({ map: stripeTex(...cols[n]), roughness: 0.6 })); env.scale.y = 1.15; bg.add(env);
            const basket = new THREE.Mesh(new THREE.BoxGeometry(3, 2.4, 3), cmat('#8a5a35')); basket.position.y = -15; bg.add(basket);
            out.balloons.push({ g: bg, a: n / 5 * Math.PI * 2, r: e * 0.55 + n * 30, y: 95 + n * 14, sp: 0.01 + n * 0.003 });
        }
    }
    function neonCity(blocks: THREE.InstancedMesh, winMat: THREE.MeshStandardMaterial) {
        const d = new THREE.Object3D(), c = new THREE.Color();
        // street lamps on both sides, each throwing a coloured pool of light onto the road
        const lampStep = Math.max(1, Math.round(46 / T.seg)), lamps: [number, number, string][] = [];
        for (let i = 0, n = 0; i < KN; i += lampStep, n++) for (const side of [-1, 1]) if ((n + (side > 0 ? 1 : 0)) % 2 === 0 || n % 3 === 0) lamps.push([i, side, NEON_COLS[(n * 3 + (side > 0 ? 2 : 0)) % NEON_COLS.length]]);
        const metal = kMat({ color: '#1a1a26', roughness: 0.35, metalness: 0.8 });
        const poles = KG(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.38, 12, 8), metal, lamps.length));
        const arms = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(5, 0.35, 0.35), metal, lamps.length));
        const heads = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.45, 1.3), new THREE.MeshBasicMaterial({ color: '#ffffff' }), lamps.length));
        const poolTex = canvasTex(128, 128, (gg, w, h) => { const gr = gg.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, w, h); }, false);
        const pools = KG(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), lamps.length));
        pools.renderOrder = 1;
        lamps.forEach(([i, side, col], n) => {
            const p = T.p[i], r = T.r[i], h = heading(i);
            const at = (lat: number, y: number) => d.position.set(p.x + r.x * lat * side, p.y + y, p.z + r.z * lat * side);
            at(WALL + 2.2, 6); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.updateMatrix(); poles.setMatrixAt(n, d.matrix);
            at(WALL - 0.2, 11.9); d.rotation.set(0, h, 0); d.updateMatrix(); arms.setMatrixAt(n, d.matrix);
            at(WALL - 2.4, 11.6); d.updateMatrix(); heads.setMatrixAt(n, d.matrix);
            c.set(col).multiplyScalar(6); heads.setColorAt(n, c);
            at(WALL - 11, 0.06); d.rotation.set(-Math.PI / 2, 0, -h); d.scale.set(30, 30, 1); d.updateMatrix(); pools.setMatrixAt(n, d.matrix);
            c.set(col).multiplyScalar(0.28); pools.setColorAt(n, c);
        });
        poles.castShadow = true;
        // neon signs and glowing bands on the buildings
        const signs: { x: number; y: number; z: number; ry: number; sx: number; sy: number; sz: number; col: string }[] = [], bands: typeof signs = [];
        const mtx = new THREE.Matrix4(), pos = new V3(), q = new THREE.Quaternion(), sc = new V3();
        for (let n = 0; n < blocks.count; n++) {
            blocks.getMatrixAt(n, mtx); mtx.decompose(pos, q, sc);
            const ry = new THREE.Euler().setFromQuaternion(q, 'YXZ').y, w = sc.x, h = sc.y, base = pos.y - h / 2;
            const col = NEON_COLS[(n * 5) % NEON_COLS.length];
            if (n % 4 !== 3) { const face = (n % 2 ? 1 : -1), sh = Math.min(h * 0.45, 26); signs.push({ x: pos.x + Math.cos(ry) * (w / 2 + 0.35) * face, y: base + h * 0.35 + sh / 2, z: pos.z - Math.sin(ry) * (w / 2 + 0.35) * face, ry, sx: 0.5, sy: sh, sz: Math.min(3.2, w * 0.3), col }); }
            if (n % 3 === 0) bands.push({ x: pos.x, y: base + h * (0.55 + (n % 5) * 0.08), z: pos.z, ry, sx: w + 0.7, sy: 0.7, sz: w + 0.7, col: NEON_COLS[(n * 7 + 3) % NEON_COLS.length] });
            if (h > 70) bands.push({ x: pos.x, y: base + h + 0.2, z: pos.z, ry, sx: w + 0.5, sy: 0.5, sz: w + 0.5, col });
        }
        const all = signs.concat(bands), neonM = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff' }), all.length));
        all.forEach((o, n) => { d.position.set(o.x, o.y, o.z); d.rotation.set(0, o.ry, 0); d.scale.set(o.sx, o.sy, o.sz); d.updateMatrix(); neonM.setMatrixAt(n, d.matrix); c.set(o.col).multiplyScalar(3.2 + (n % 3)); neonM.setColorAt(n, c); });
        // far skyline that fades into the purple haze
        let cx = 0, cz = 0; for (let i = 0; i < KN; i += 20) { cx += T.p[i].x; cz += T.p[i].z; } cx /= KN / 20; cz /= KN / 20;
        const SK = less(150), sky = KG(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), kMat({ color: '#0c0b18', map: winMat.map, emissive: '#ffffff', emissiveMap: winMat.map, emissiveIntensity: 0.8, roughness: 0.7 }), SK));
        for (let n = 0; n < SK; n++) { const a = n / SK * Math.PI * 2 + Math.random() * 0.03, R = 820 + Math.random() * 260, h = 60 + Math.random() * Math.random() * 280, w = 30 + Math.random() * 40; d.position.set(cx + Math.cos(a) * R, h / 2 - 2, cz + Math.sin(a) * R); d.rotation.set(0, Math.random() * 3, 0); d.scale.set(w, h, w); d.updateMatrix(); sky.setMatrixAt(n, d.matrix); }
    }

    const dispose = () => {
        props?.dispose();
        group.removeFromParent();
        const seenG = new Set<THREE.BufferGeometry>(), seenM = new Set<THREE.Material>(), seenT = new Set<THREE.Texture>();
        group.traverse((o) => {
            const m = o as THREE.Mesh;
            if (o.userData.shared) return;   // a Sculta prop: its geometry and materials are kept for the page
            if (m.geometry) seenG.add(m.geometry);
            const ms = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
            for (const x of ms) { seenM.add(x); const sm = x as THREE.MeshStandardMaterial; if (sm.map) seenT.add(sm.map); if (sm.emissiveMap) seenT.add(sm.emissiveMap); }
        });
        for (const x of seenG) x.dispose();
        for (const x of seenM) x.dispose();
        for (const x of seenT) x.dispose();
    };
    return { ...out, padMat, boxMat, map: mc, mp, dispose };
}

/** a ground texture: dirt, gravel, sand, mud or snow, speckled; `ruts` adds two darker wheel tracks (a dirt road) */
function groundTex(kind: SurfaceId, ruts: boolean): THREE.CanvasTexture {
    const S = SURFACE[kind];
    return canvasTex(128, 128, (g, w, h) => {
        g.fillStyle = S.color; g.fillRect(0, 0, w, h);
        const dark = shade(S.color, 0.78), light = shade(S.color, 1.18);
        if (kind === 'gravel') speckle(g, w, h, 900, [dark, light, '#6d665c', '#c9c2b5'], 3);
        else if (kind === 'mud') { speckle(g, w, h, 500, [dark, shade(S.color, 0.6), light], 4); g.fillStyle = 'rgba(255,255,255,0.12)'; for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 14, 4 + Math.random() * 5, 0, 0, 7); g.fill(); } }
        else if (kind === 'snow') speckle(g, w, h, 500, ['#ffffff', '#dbe6f2', '#c7d6e6'], 3);
        else speckle(g, w, h, 1200, [dark, light, shade(S.color, 0.9)], 2);
        if (ruts) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(w * 0.22, 0, w * 0.1, h); g.fillRect(w * 0.68, 0, w * 0.1, h); }
        // soft edges across the band (rough patches fade into the road)
        if (!ruts) { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.12, 'rgba(0,0,0,0)'); gr.addColorStop(0.88, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over'; }
    }, true);
}

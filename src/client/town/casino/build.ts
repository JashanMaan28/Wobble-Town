// The Wobble Casino, built into the town (layout.ts says where everything is). Outside: a cream and gold palace as
// tall as the shop row and then some, a columned portico over a red carpet, the WOBBLE CASINO sign in a frame of
// chasing bulbs, a marquee, a crown on the roof with a giant chip spinning over it and two searchlights sweeping the
// sky at night. Inside: patterned carpet, damask walls with wood panelling, marble pillars, a dark coffered ceiling
// lined with green light, crystal chandeliers, neon signs over every game, the cashier's cage, the slot machines and
// the Plinko cabinets (machines.ts). The tables themselves are each game's own (games/<id>/table.ts).
//
// The shell casts no shadows (the sun lights the hall as if through skylights); bulbs, neon and crystals are drawn
// brighter than white so the glow pass makes them shine. live.ts animates what moves.

import * as THREE from 'three';
import type { TownBuildContext } from '../build';
import type { TownScene } from '../town';
import { bigChipTex, bigSignTex, carpetTex, ceilingTex, damaskTex, marbleTex, marqueeTex, neonTex, runnerTex } from './art';
import { ARENA, ARENA_COUNTER_Z, ARENA_DOOR, ARENA_SCREEN, ARENA_WINDOWS, CASINO, DOORS, ZONES } from './layout';
import { openCasino } from '../../state/casino';
import { buildMachines, type MachinesLive } from './machines';

/** a lit-up colour: brighter than white so it glows */
export const glow = (col: string, k = 2.2): THREE.Color => new THREE.Color(col).multiplyScalar(k);

/** the parts that move or blink, for live.ts */
export interface CasinoLive {
    /** strings of bulbs that chase: the instanced mesh and each bulb's place along its string */
    bulbs: { m: THREE.InstancedMesh; phase: number[]; on: THREE.Color; off: THREE.Color }[];
    /** the giant chip on the roof */
    chip: THREE.Object3D;
    /** searchlight beams (their material fades in at night) */
    beams: { m: THREE.Mesh; base: number; mat: THREE.MeshBasicMaterial }[];
    /** neon signs: their material and a flicker seed */
    neon: { mat: THREE.MeshBasicMaterial; col: THREE.Color; seed: number }[];
    /** chandeliers' crystals turn slowly */
    spin: THREE.Object3D[];
    /** lights inside (only on medium and high quality) */
    lamps: THREE.PointLight[];
    machines: MachinesLive;
    /** where the middle of the hall is, for "am I near?" */
    centre: THREE.Vector3;
    /** the betting room's big screen: its material (arenaScreen.ts draws the match into it) and the box it fills */
    arenaScreen: THREE.MeshBasicMaterial;
    arenaBox: THREE.Box3;
}

export function buildCasino(c: TownBuildContext, town: TownScene): CasinoLive {
    const W = c.world, solid = W.solid.bind(W), deco = W.deco.bind(W), lib = c.lib, cmat = c.cmat;
    const low = town.engine?.quality === 'low';
    const { x0, x1, z0, z1, floor: F, ceil: H } = CASINO;
    const own = <T extends { dispose(): void }>(x: T): T => lib.own(x);
    const shell = (col: string, o: Parameters<typeof cmat>[1] = {}) => cmat(col, { ...o, noShadow: true });
    const add = <T extends THREE.Object3D>(o: T): T => c.addMesh(o);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = false): THREE.Mesh => {
        const o = add(new THREE.Mesh(own(g), m)); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; return o;
    };
    const basic = (col: THREE.Color | string, o: THREE.MeshBasicMaterialParameters = {}) => own(new THREE.MeshBasicMaterial({ color: col, ...o }));

    // materials
    const marble = shell('#f4ecd9', { map: own(marbleTex()), tile: 14, rough: 0.35 });
    const cream = shell('#efe2c4', { rough: 0.6 });
    const gold = shell('#ffcf4a', { rough: 0.28, metal: 0.75, emissive: '#6b4a00', ei: 0.45 });
    const wine = shell('#6a0d22', { rough: 0.7 });
    const wood = shell('#4a2614', { rough: 0.5 });
    const carpet = shell('#ffffff', { map: own(carpetTex()), tile: 10, rough: 0.95 });
    const runner = shell('#ffffff', { map: own(runnerTex()), tile: 10, rough: 0.9 });
    const damask = shell('#ffffff', { map: own(damaskTex()), tile: 7, rough: 0.85 });
    const ceiling = shell('#ffffff', { map: own(ceilingTex()), tile: 7, rough: 0.9 });
    const greenGlow = shell('#0dff8a', { emissive: '#0dff8a', ei: 2.4 });
    const live: CasinoLive = { bulbs: [], chip: new THREE.Object3D(), beams: [], neon: [], spin: [], lamps: [], machines: null!, centre: new THREE.Vector3((x0 + x1) / 2, 10, (z0 + z1) / 2), arenaScreen: null!, arenaBox: new THREE.Box3() };
    // the east wall has the doorway to the betting room in it: things along that wall go either side of it
    const dz0 = ARENA_DOOR.z - ARENA_DOOR.half, dz1 = ARENA_DOOR.z + ARENA_DOOR.half;
    const eastSplit = (za: number, zb: number, f: (a: number, b: number) => void) => { f(za, dz0); f(dz1, zb); };

    // bulbs along a string of points: one instanced mesh, chasing
    const bulbGeo = own(new THREE.SphereGeometry(0.26, 8, 6));
    const bulbs = (pts: THREE.Vector3[], col = '#fff1c4', r = 1, gap = 3) => {
        if (!pts.length) return;
        const m = new THREE.InstancedMesh(bulbGeo, basic('#ffffff'), pts.length), mx = new THREE.Matrix4(), on = glow(col, 2.6), off = new THREE.Color(col).multiplyScalar(0.35);
        pts.forEach((p, i) => { mx.makeScale(r, r, r).setPosition(p); m.setMatrixAt(i, mx); m.setColorAt(i, on); });
        m.frustumCulled = false;
        add(m);
        live.bulbs.push({ m, phase: pts.map((_, i) => i % gap), on, off });
    };
    const line = (a: THREE.Vector3, b: THREE.Vector3, step: number): THREE.Vector3[] => {
        const n = Math.max(1, Math.round(a.distanceTo(b) / step)), out: THREE.Vector3[] = [];
        for (let i = 0; i < n; i++) out.push(a.clone().lerp(b, i / n));
        return out;
    };
    const rect = (xa: number, ya: number, xb: number, yb: number, z: number, step: number): THREE.Vector3[] => {
        const A = new THREE.Vector3(xa, ya, z), B = new THREE.Vector3(xb, ya, z), C = new THREE.Vector3(xb, yb, z), D = new THREE.Vector3(xa, yb, z);
        return [...line(A, B, step), ...line(B, C, step), ...line(C, D, step), ...line(D, A, step)];
    };
    const neon = (text: string, col: string, x: number, y: number, z: number, w: number, rotY = 0, sub = '') => {
        const t = own(neonTex(text, col, sub));
        const mat = basic(glow(col, 1.6), { map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const p = mesh(new THREE.PlaneGeometry(w, w * (sub ? 160 : 128) / 512), mat, x, y, z);
        p.rotation.y = rotY; p.renderOrder = 3;
        live.neon.push({ mat, col: glow(col, 1.6), seed: Math.random() * 100 });
        return p;
    };

    // ---------- the floor, the walls and the roof ----------
    solid(x0, 0, z0, x1, F, z1, marble);
    // walls (the front has the doors in it)
    solid(x0, F, z0, x1, H, z0 + 1, cream);
    solid(x0, F, z0, x0 + 1, H, z1, cream);
    eastSplit(z0, z1, (a, b) => solid(x1 - 1, F, a, x1, H, b, cream));
    solid(x1 - 1, ARENA_DOOR.h, dz0, x1, H, dz1, cream);
    solid(x0, F, z1 - 1, DOORS.x - DOORS.half, H, z1, cream);
    solid(DOORS.x + DOORS.half, F, z1 - 1, x1, H, z1, cream);
    solid(DOORS.x - DOORS.half, DOORS.h, z1 - 1, DOORS.x + DOORS.half, H, z1, cream);
    // the roof, and a parapet round it
    solid(x0 - 0.5, H, z0 - 0.5, x1 + 0.5, H + 1, z1 + 0.5, cream);
    for (const [a, b, cc, d] of [[x0 - 0.5, z0 - 0.5, x1 + 0.5, z0 + 0.5], [x0 - 0.5, z1 - 0.5, x1 + 0.5, z1 + 0.5], [x0 - 0.5, z0, x0 + 0.5, z1], [x1 - 0.5, z0, x1 + 0.5, z1]] as const) solid(a, H + 1, b, cc, H + 3, d, marble);
    deco(x0 - 0.7, H - 0.6, z0 - 0.7, x1 + 0.7, H + 0.2, z1 + 0.7, gold);

    // ---------- outside ----------
    // pilasters with gold capitals along the front and the sides, and gold bands
    const pil = (x: number, z: number, nx: number, nz: number) => {
        deco(x - 0.9 + (nx ? 0 : 0), F, z - 0.9, x + 0.9, H - 1, z + 0.9, marble);
        deco(x - 1.15, H - 3, z - 1.15, x + 1.15, H - 1, z + 1.15, gold);
        deco(x - 1.15, F, z - 1.15, x + 1.15, F + 1.2, z + 1.15, gold);
        void nx; void nz;
    };
    for (const x of [134, 144, 154, 164, 196, 206, 216, 226]) pil(x, z1 + 0.2, 0, 1);
    for (const z of [-30, -42, -54, -66, -76]) { pil(x0 - 0.2, z, -1, 0); if (z < ARENA.z0 - 1 || z > ARENA.z1 + 1) pil(x1 + 0.2, z, 1, 0); }
    for (const y of [8, 16.4]) {
        deco(x0 - 0.35, y, z1 - 0.2, DOORS.x - DOORS.half, y + 0.5, z1 + 0.35, gold);
        deco(DOORS.x + DOORS.half, y, z1 - 0.2, x1 + 0.35, y + 0.5, z1 + 0.35, gold);
        deco(x0 - 0.35, y, z0 - 0.35, x0 + 0.2, y + 0.5, z1 + 0.35, gold);
        if (y < ARENA_DOOR.h) eastSplit(z0 - 0.35, z1 + 0.35, (a, b) => deco(x1 - 0.2, y, a, x1 + 0.35, y + 0.5, b, gold));
        else deco(x1 - 0.2, y, z0 - 0.35, x1 + 0.35, y + 0.5, z1 + 0.35, gold);
        deco(x0 - 0.35, y, z0 - 0.35, x1 + 0.35, y + 0.5, z0 + 0.2, gold);
    }
    // the doorway: a gold frame, a glowing transom, glass doors folded open
    deco(DOORS.x - DOORS.half - 1, F, z1 - 1.2, DOORS.x - DOORS.half, DOORS.h + 1, z1 + 0.4, gold);
    deco(DOORS.x + DOORS.half, F, z1 - 1.2, DOORS.x + DOORS.half + 1, DOORS.h + 1, z1 + 0.4, gold);
    deco(DOORS.x - DOORS.half - 1, DOORS.h, z1 - 1.2, DOORS.x + DOORS.half + 1, DOORS.h + 1, z1 + 0.4, gold);
    const transom = mesh(new THREE.PlaneGeometry(DOORS.half * 2, 1.6), basic(glow('#ffd88a', 1.4)), DOORS.x, DOORS.h - 0.9, z1 + 0.05);
    void transom;
    const glass = own(new THREE.MeshStandardMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }));
    for (const s of [-1, 1]) {
        const d = mesh(new THREE.PlaneGeometry(4, DOORS.h - 2.4), glass, DOORS.x + s * (DOORS.half - 0.4), F + (DOORS.h - 2.4) / 2, z1 - 3);
        d.rotation.y = Math.PI / 2;
    }

    // the portico: four great columns holding up a canopy lined with bulbs, the marquee round its front
    const PZ = -12.5, PX0 = DOORS.x - 15, PX1 = DOORS.x + 15;
    for (const x of [PX0 + 2, PX0 + 8.5, PX1 - 8.5, PX1 - 2]) {
        mesh(new THREE.CylinderGeometry(1.05, 1.2, 17, 20), marble, x, F + 8.5, PZ + 1.5, true);
        mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.2, 20), gold, x, F + 0.6, PZ + 1.5);
        mesh(new THREE.CylinderGeometry(1.7, 1.15, 1.4, 20), gold, x, F + 16.6, PZ + 1.5);
        solid(x - 1.1, F, PZ + 0.4, x + 1.1, F + 17.4, PZ + 2.6, null);
    }
    solid(PX0, F + 17.4, PZ, PX1, F + 19.2, z1, cream);
    deco(PX0 - 0.3, F + 17.2, PZ - 0.3, PX1 + 0.3, F + 17.6, z1, gold);
    deco(PX0 - 0.3, F + 19.2, PZ - 0.3, PX1 + 0.3, F + 19.6, z1, gold);
    const mq = mesh(new THREE.PlaneGeometry(PX1 - PX0 - 1, 1.5), basic(glow('#ffffff', 1.25), { map: own(marqueeTex()) }), DOORS.x, F + 18.3, PZ - 0.35);
    void mq;
    // bulbs under the canopy (rows) and round its edge
    {
        const under: THREE.Vector3[] = [];
        for (let x = PX0 + 1.5; x <= PX1 - 1.5; x += 2.4) for (let z = PZ + 1.2; z <= z1 - 1; z += 2.4) under.push(new THREE.Vector3(x, F + 17.05, z));
        bulbs(under, '#fff4d0', 1.1, 4);
        bulbs([...line(new THREE.Vector3(PX0, F + 17.3, PZ - 0.35), new THREE.Vector3(PX1, F + 17.3, PZ - 0.35), 1.2), ...line(new THREE.Vector3(PX0, F + 19.4, PZ - 0.35), new THREE.Vector3(PX1, F + 19.4, PZ - 0.35), 1.2)], '#ffd24a', 1, 3);
    }
    // the red carpet out to the promenade, with gold posts and velvet ropes
    deco(DOORS.x - 4.5, 0.5, z1, DOORS.x + 4.5, 0.56, -3, runner);
    const postM = gold, ropeM = shell('#b0102e', { rough: 0.5 });
    for (const s of [-1, 1]) {
        let prev: THREE.Vector3 | null = null;
        for (let z = z1 + 1.5; z <= -4; z += 3.6) {
            const x = DOORS.x + s * 5.6;
            mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.6, 8), postM, x, 0.5 + 1.3, z);
            mesh(new THREE.SphereGeometry(0.3, 10, 8), postM, x, 0.5 + 2.7, z);
            mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.25, 12), postM, x, 0.62, z);
            const p = new THREE.Vector3(x, 0.5 + 2.4, z);
            if (prev) {
                const mid = prev.clone().lerp(p, 0.5); mid.y -= 0.5;
                for (const [a, b] of [[prev, mid], [mid, p]] as const) {
                    const len = a.distanceTo(b), r = mesh(new THREE.CylinderGeometry(0.11, 0.11, len, 6), ropeM, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
                    r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
                }
            }
            prev = p;
        }
    }
    // topiary in gold pots either side of the portico
    for (const x of [PX0 - 3, PX1 + 3]) for (const z of [-20, -14]) {
        solid(x - 1.2, 0.5, z - 1.2, x + 1.2, 2.6, z + 1.2, gold);
        mesh(new THREE.SphereGeometry(1.7, 14, 10), shell('#2f8a3a', { rough: 0.9 }), x, 4.1, z, true);
        mesh(new THREE.SphereGeometry(1.1, 12, 8), shell('#37a046', { rough: 0.9 }), x, 6.3, z, true);
    }

    // the WOBBLE CASINO sign over the portico, in a frame of bulbs
    {
        const sx = DOORS.x, sy = F + 25.5, sw = 46, sh = 9.6, sz = z1 + 0.25;
        deco(sx - sw / 2 - 0.8, sy - sh / 2 - 0.8, z1 - 0.2, sx + sw / 2 + 0.8, sy + sh / 2 + 0.8, z1 + 0.2, gold);
        mesh(new THREE.PlaneGeometry(sw, sh), basic(new THREE.Color('#ffffff').multiplyScalar(1.35), { map: own(bigSignTex()) }), sx, sy, sz);
        bulbs(rect(sx - sw / 2 - 0.4, sy - sh / 2 - 0.4, sx + sw / 2 + 0.4, sy + sh / 2 + 0.4, sz + 0.2, 1.05), '#fff1c4', 1.05, 3);
    }
    // a tall blade sign on each front corner
    for (const x of [x0 - 1.4, x1 + 1.4]) {
        deco(x - 0.4, 6, z1 - 5, x + 0.4, H - 1, z1 - 2, wine);
        neon('CASINO', '#ff3b8d', x + (x < DOORS.x ? -0.45 : 0.45), (6 + H - 1) / 2, z1 - 3.5, 22, x < DOORS.x ? -Math.PI / 2 : Math.PI / 2).rotation.z = Math.PI / 2;
        bulbs(line(new THREE.Vector3(x, 6, z1 - 1.8), new THREE.Vector3(x, H - 1, z1 - 1.8), 1.1), '#ff7ab8', 0.9, 2);
    }

    // the crown on the roof: a drum, a gold dome, and a giant chip spinning on a mast
    {
        const cx = DOORS.x, cz = -36;
        solid(cx - 12, H + 1, cz - 9, cx + 12, H + 10, cz + 9, marble);
        deco(cx - 12.3, H + 9, cz - 9.3, cx + 12.3, H + 10.4, cz + 9.3, gold);
        for (const x of [cx - 9, cx - 3, cx + 3, cx + 9]) neon('♦', '#ffd24a', x, H + 5.5, cz + 9.15, 3);
        const dome = mesh(new THREE.SphereGeometry(8.5, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), gold, cx, H + 10.4, cz, true);
        void dome;
        mesh(new THREE.CylinderGeometry(0.4, 0.5, 12, 10), gold, cx, H + 24, cz);
        const chip = new THREE.Group(); chip.position.set(cx, H + 33, cz); add(chip);
        const face = own(bigChipTex());
        const coin = new THREE.Mesh(own(new THREE.CylinderGeometry(5.5, 5.5, 1, 40)), [shell('#c8102e', { emissive: '#7a0010', ei: 0.6 }), basic(new THREE.Color('#ffffff').multiplyScalar(1.15), { map: face }), basic(new THREE.Color('#ffffff').multiplyScalar(1.15), { map: face })]);
        coin.rotation.x = Math.PI / 2; chip.add(coin);
        const rim = new THREE.Mesh(own(new THREE.TorusGeometry(5.6, 0.25, 8, 48)), basic(glow('#ffd24a', 2.2))); chip.add(rim);
        live.chip = chip;
        bulbs(line(new THREE.Vector3(cx - 12, H + 10.6, cz + 9.4), new THREE.Vector3(cx + 12, H + 10.6, cz + 9.4), 1.1), '#fff1c4', 1, 3);
    }
    // searchlights at the front corners of the roof (seen at night)
    if (!low) {
        for (const [x, z, base] of [[x0 + 4, z1 - 4, 0], [x1 - 4, z1 - 4, Math.PI]] as const) {
            mesh(new THREE.CylinderGeometry(1.2, 1.5, 1.6, 14), shell('#2a2a30', { metal: 0.6, rough: 0.4 }), x, H + 1.8, z);
            const len = 150, g = own(new THREE.ConeGeometry(9, len, 24, 1, true));
            g.translate(0, -len / 2, 0); g.rotateX(Math.PI);   // apex at the lamp, opening upwards
            const mat = own(new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
            const beam = mesh(g, mat, x, H + 2.6, z);
            beam.renderOrder = 4;
            live.beams.push({ m: beam, base, mat });
        }
    }

    // ---------- inside ----------
    const ix0 = x0 + 1, ix1 = x1 - 1, iz0 = z0 + 1, iz1 = z1 - 1;
    deco(ix0, F, iz0, ix1, F + 0.02, iz1, carpet);
    // the runner from the doors to the roulette table, and on to the cashier
    deco(DOORS.x - 4, F + 0.02, ZONES.roulette.z1 + 1, DOORS.x + 4, F + 0.045, iz1 + 0.4, runner);
    deco(DOORS.x - 3, F + 0.02, ZONES.cashier.z1 + 0.5, DOORS.x + 3, F + 0.045, ZONES.roulette.z0 - 1, runner);
    // damask walls over wood panelling with a gold rail
    const lineWall = (a: number, b: number, cc: number, d: number) => {
        deco(a, F, b, cc, H - 0.5, d, damask);
    };
    lineWall(ix0, iz0, ix0 + 0.06, iz1); eastSplit(iz0, iz1, (a, b) => lineWall(ix1 - 0.06, a, ix1, b)); lineWall(ix0, iz0, ix1, iz0 + 0.06);
    deco(ix1 - 0.06, ARENA_DOOR.h, dz0, ix1, H - 0.5, dz1, damask);
    lineWall(ix0, iz1 - 0.06, DOORS.x - DOORS.half, iz1); lineWall(DOORS.x + DOORS.half, iz1 - 0.06, ix1, iz1);
    const panel = (a: number, b: number, cc: number, d: number) => { deco(a, F, b, cc, F + 4, d, wood); };
    panel(ix0, iz0, ix0 + 0.25, iz1); eastSplit(iz0, iz1, (a, b) => panel(ix1 - 0.25, a, ix1, b)); panel(ix0, iz0, ix1, iz0 + 0.25);
    panel(ix0, iz1 - 0.25, DOORS.x - DOORS.half, iz1); panel(DOORS.x + DOORS.half, iz1 - 0.25, ix1, iz1);
    for (const y of [F + 4, H - 4]) {
        deco(ix0, y, iz0, ix0 + 0.32, y + 0.35, iz1, gold); eastSplit(iz0, iz1, (a, b) => deco(ix1 - 0.32, y, a, ix1, y + 0.35, b, gold)); deco(ix0, y, iz0, ix1, y + 0.35, iz0 + 0.32, gold);
        deco(ix0, y, iz1 - 0.32, DOORS.x - DOORS.half, y + 0.35, iz1, gold); deco(DOORS.x + DOORS.half, y, iz1 - 0.32, ix1, y + 0.35, iz1, gold);
    }
    // wall sconces
    const sconce = (x: number, z: number, nx: number, nz: number) => {
        deco(x - 0.4 - Math.abs(nz) * 0.2, 11, z - 0.4 - Math.abs(nx) * 0.2, x + 0.4 + Math.abs(nz) * 0.2, 12.4, z + 0.4 + Math.abs(nx) * 0.2, gold);
        mesh(new THREE.SphereGeometry(0.55, 10, 8), basic(glow('#ffe1a0', 2.4)), x + nx * 0.5, 12.9, z + nz * 0.5);
    };
    for (let z = -28; z >= -76; z -= 8) { sconce(ix0 + 0.4, z, 1, 0); if (z < dz0 - 1 || z > dz1 + 1) sconce(ix1 - 0.4, z, -1, 0); }
    for (let x = 136; x <= 224; x += 8) if (Math.abs(x - 180) > 12 && !(x > 140 && x < 152)) sconce(x, iz0 + 0.4, 0, 1);
    // the ceiling: dark coffers edged in green light
    deco(ix0, H - 0.6, iz0, ix1, H, iz1, ceiling);
    for (let x = ix0 + 7; x < ix1 - 1; x += 7) deco(x - 0.15, H - 0.8, iz0, x + 0.15, H - 0.6, iz1, greenGlow);
    for (let z = iz0 + 7; z < iz1 - 1; z += 7) deco(ix0, H - 0.8, z - 0.15, ix1, H - 0.6, z + 0.15, greenGlow);
    deco(ix0, H - 1.4, iz0, ix1, H - 0.8, iz0 + 0.6, gold); deco(ix0, H - 1.4, iz1 - 0.6, ix1, H - 0.8, iz1, gold);
    deco(ix0, H - 1.4, iz0, ix0 + 0.6, H - 0.8, iz1, gold); deco(ix1 - 0.6, H - 1.4, iz0, ix1, H - 0.8, iz1, gold);

    // marble pillars either side of the aisle
    for (const [x, z] of [[167, -32], [193, -32], [167, -66], [193, -66]] as const) {
        solid(x - 1.3, F, z - 1.3, x + 1.3, H - 0.6, z + 1.3, marble);
        deco(x - 1.6, F, z - 1.6, x + 1.6, F + 1.4, z + 1.6, gold);
        deco(x - 1.55, F + 4, z - 1.55, x + 1.55, F + 4.35, z + 1.55, gold);
        deco(x - 1.7, H - 3.4, z - 1.7, x + 1.7, H - 0.6, z + 1.7, gold);
        for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) mesh(new THREE.SphereGeometry(0.5, 10, 8), basic(glow('#ffe1a0', 2.4)), x + nx * 1.7, 13, z + nz * 1.7);
    }

    // crystal chandeliers
    const crystal = basic(glow('#fff6e0', 2.1)), crystalGeo = own(new THREE.OctahedronGeometry(0.32, 0)), chainGeo = own(new THREE.CylinderGeometry(0.12, 0.12, 1, 6));
    const chandelier = (x: number, z: number, top: number, s: number) => {
        const g = new THREE.Group(); g.position.set(x, top, z); add(g);
        const drop = 4 * s;
        const ch = new THREE.Mesh(chainGeo, gold); ch.scale.y = drop; ch.position.y = -drop / 2; g.add(ch);
        const body = new THREE.Group(); body.position.y = -drop; g.add(body);
        const tiers = [[4.4, 0], [3.2, -1.6], [2, -3.1], [0.9, -4.4]] as const;
        const pts: THREE.Vector3[] = [];
        for (const [r0, y0] of tiers) {
            const r = r0 * s, y = y0 * s;
            const ring = new THREE.Mesh(own(new THREE.TorusGeometry(r, 0.14 * s, 6, 36)), gold); ring.rotation.x = Math.PI / 2; ring.position.y = y; body.add(ring);
            const n = Math.max(8, Math.round(r * 5));
            for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, y - 0.5 * s, Math.sin(a) * r)); pts.push(new THREE.Vector3(Math.cos(a) * r, y - 1.05 * s, Math.sin(a) * r)); }
        }
        pts.push(new THREE.Vector3(0, -5.6 * s, 0));
        const inst = new THREE.InstancedMesh(crystalGeo, crystal, pts.length), mx = new THREE.Matrix4();
        pts.forEach((p, i) => { mx.makeScale(s, s * 1.6, s).setPosition(p); inst.setMatrixAt(i, mx); });
        body.add(inst);
        const core = new THREE.Mesh(own(new THREE.SphereGeometry(1.1 * s, 14, 10)), basic(glow('#ffe6b0', 2.6))); core.position.y = -1.8 * s; body.add(core);
        live.spin.push(body);
    };
    chandelier(ZONES.roulette.x, ZONES.roulette.z, H - 0.8, 1.45);
    chandelier(ZONES.blackjack.x, ZONES.blackjack.z, H - 0.8, 1);
    chandelier(ZONES.poker.x, ZONES.poker.z, H - 0.8, 1);
    chandelier(ZONES.bluff.x, ZONES.bluff.z, H - 0.8, 0.9);
    chandelier(DOORS.x, -30, H - 0.8, 0.85);
    chandelier(ZONES.slots.x, ZONES.slots.z, H - 0.8, 0.85);

    // neon signs over every game, hanging from the ceiling and facing the doors
    const hang = (text: string, col: string, x: number, y: number, z: number, w: number, sub = '') => {
        neon(text, col, x, y, z, w, 0, sub);
        for (const dx of [-w * 0.35, w * 0.35]) { const r = mesh(new THREE.CylinderGeometry(0.06, 0.06, H - 0.8 - y - 1.5, 5), gold, x + dx, (H - 0.8 + y + 1.5) / 2, z); void r; }
    };
    hang('BLACKJACK', '#3dffa0', ZONES.blackjack.x, 17, ZONES.blackjack.z0 - 0.5, 14, 'PAYS 3 TO 2');
    hang("HOLD'EM", '#4fc3ff', ZONES.poker.x, 17, ZONES.poker.z0 - 0.5, 12, 'NO LIMIT');
    hang('ROULETTE', '#ff4f8b', ZONES.roulette.x, 16, ZONES.roulette.z0 - 1, 15);
    hang('WOBBLE BLUFF', '#c08cff', ZONES.bluff.x, 20, ZONES.bluff.z0 + 0.4, 15, 'DON\'T GET JELLIED');
    hang('SLOTS', '#ffd24a', ZONES.slots.x, 15, -35, 12, 'BET FROM CR 0.01');
    // over the cashier's cage, on the back wall
    neon('CASHIER', '#ffd24a', ZONES.cashier.x, 13.4, iz0 + 0.12, 12, 0, 'WOBUX ⇄ CREDITS');
    neon('WOBBLE TV', '#4fc3ff', ZONES.tv.x, 17, iz0 + 0.12, 10);

    // a long bar of light over the doors inside, and the casino's name on the wall above them
    neon('WOBBLE CASINO', '#ffd24a', DOORS.x, DOORS.h + 5, iz1 - 0.12, 20, Math.PI);
    bulbs(line(new THREE.Vector3(DOORS.x - DOORS.half - 1, DOORS.h + 1.4, iz1 - 0.3), new THREE.Vector3(DOORS.x + DOORS.half + 1, DOORS.h + 1.4, iz1 - 0.3), 1), '#fff1c4', 1, 3);

    // ---------- the cashier's cage ----------
    {
        const Z = ZONES.cashier, cz0 = Z.z0 + 0.2, front = Z.z1 - 0.8;
        solid(Z.x0, F, front - 1.6, Z.x1, F + 3.4, front, wood);
        deco(Z.x0 - 0.2, F + 3.4, front - 1.8, Z.x1 + 0.2, F + 3.7, front + 0.2, marble);
        deco(Z.x0 - 0.3, F, front - 0.05, Z.x1 + 0.3, F + 0.6, front + 0.15, gold);
        // brass bars, with three windows
        const barG = own(new THREE.CylinderGeometry(0.07, 0.07, 6, 6)), pts: [number, number][] = [];
        for (let x = Z.x0 + 0.3; x < Z.x1; x += 0.55) if (![174, 180, 186].some((w) => Math.abs(x - w) < 1.3)) pts.push([x, front - 0.8]);
        const bars = new THREE.InstancedMesh(barG, gold, pts.length), mx = new THREE.Matrix4();
        pts.forEach(([x, z], i) => { mx.makeTranslation(x, F + 3.7 + 3, z); bars.setMatrixAt(i, mx); });
        add(bars);
        solid(Z.x0, F + 3.7, front - 0.9, Z.x1, F + 9.7, front - 0.7, null);
        deco(Z.x0 - 0.3, F + 9.7, front - 1.2, Z.x1 + 0.3, F + 11, front - 0.3, gold);
        // the sides of the cage, to the back wall
        solid(Z.x0 - 0.5, F, cz0 - 0.2, Z.x0, F + 11, front, wood);
        solid(Z.x1, F, cz0 - 0.2, Z.x1 + 0.5, F + 11, front, wood);
        // stacks of gold bars and chips on the shelves behind
        for (let k = 0; k < 6; k++) deco(Z.x0 + 2 + k * 3, F, cz0 - 0.2, Z.x0 + 3.4 + k * 3, F + 1 + (k % 3) * 0.5, cz0 + 1.2, gold);
    }

    // ---------- Wobble Arena: the betting room off the east wall (layout.ts: ARENA) ----------
    {
        const A = ARENA, AH = A.ceil, ax0 = A.x0, ax1 = A.x1 - A.wall, az0 = A.z0 + A.wall, az1 = A.z1 - A.wall;
        const dark = shell('#0c0d12', { rough: 0.4 });
        // the floor, the walls (the hall's wall is the fourth) and the roof
        solid(A.x0, 0, A.z0, A.x1, F, A.z1, marble);
        solid(A.x0, F, A.z0, A.x1, AH, az0, cream);
        solid(A.x0, F, az1, A.x1, AH, A.z1, cream);
        solid(ax1, F, A.z0, A.x1, AH, A.z1, cream);
        solid(A.x0, AH, A.z0 - 0.5, A.x1 + 0.5, AH + 1, A.z1 + 0.5, cream);
        deco(A.x0, AH - 0.6, A.z0 - 0.7, A.x1 + 0.7, AH + 0.2, A.z1 + 0.7, gold);
        for (const y of [8, AH - 2]) {
            deco(A.x0, y, A.z0 - 0.35, A.x1 + 0.35, y + 0.5, A.z0 + 0.2, gold);
            deco(A.x0, y, A.z1 - 0.2, A.x1 + 0.35, y + 0.5, A.z1 + 0.35, gold);
            deco(A.x1 - 0.2, y, A.z0 - 0.35, A.x1 + 0.35, y + 0.5, A.z1 + 0.35, gold);
        }
        // the doorway: a gold frame on both sides, the room's name over it in the hall
        for (const [xa, xb] of [[x1 - 1.3, x1 - 0.95], [x1 - 0.05, x1 + 0.3]] as const) {
            deco(xa, F, dz0 - 1, xb, ARENA_DOOR.h + 1, dz0, gold);
            deco(xa, F, dz1, xb, ARENA_DOOR.h + 1, dz1 + 1, gold);
            deco(xa, ARENA_DOOR.h, dz0 - 1, xb, ARENA_DOOR.h + 1, dz1 + 1, gold);
        }
        neon('WOBBLE ARENA', '#3dffa0', ix1 - 0.14, ARENA_DOOR.h + 3.4, ARENA_DOOR.z, 11, -Math.PI / 2, 'LIVE CPU SOCCER · BETS PAY 2:1');
        bulbs(line(new THREE.Vector3(ix1 - 0.3, ARENA_DOOR.h + 1.5, dz0 - 1), new THREE.Vector3(ix1 - 0.3, ARENA_DOOR.h + 1.5, dz1 + 1), 1), '#9dffcf', 1, 3);
        // inside: a dark carpet, damask over wood, a coffered ceiling
        deco(ax0, F, az0, ax1, F + 0.02, az1, carpet);
        deco(ax0 + 2, F + 0.02, ARENA_DOOR.z - 2.5, ax1 - 2, F + 0.045, ARENA_DOOR.z + 2.5, runner);
        for (const [a, b, cc, d] of [[ax0, az0, ax1, az0 + 0.06], [ax0, az1 - 0.06, ax1, az1], [ax1 - 0.06, az0, ax1, az1]] as const) {
            deco(a, F, b, cc, AH - 0.5, d, damask);
            deco(a, F, b, cc, F + 4, d, wood);
            deco(a, F + 4, b, cc, F + 4.35, d, gold);
        }
        // the hall's wall seen from inside the room
        eastSplit(az0, az1, (a, b) => { deco(x1, F, a, x1 + 0.06, AH - 0.5, b, damask); deco(x1, F, a, x1 + 0.25, F + 4, b, wood); });
        deco(x1, ARENA_DOOR.h, dz0, x1 + 0.06, AH - 0.5, dz1, damask);
        deco(ax0, AH - 0.6, az0, ax1, AH, az1, ceiling);
        for (let x = ax0 + 5; x < ax1 - 1; x += 5) deco(x - 0.15, AH - 0.8, az0, x + 0.15, AH - 0.6, az1, greenGlow);
        // the big screen on the east wall, in a black bezel with chasing bulbs round it
        const S = ARENA_SCREEN;
        deco(S.x - 0.2, S.y - S.h / 2 - 0.6, S.z - S.w / 2 - 0.6, ax1, S.y + S.h / 2 + 0.6, S.z + S.w / 2 + 0.6, dark);
        live.arenaScreen = basic('#0b0e1a');
        const scr = mesh(new THREE.PlaneGeometry(S.w, S.h), live.arenaScreen, S.x - 0.25, S.y, S.z);
        scr.rotation.y = -Math.PI / 2;
        live.arenaBox.set(new THREE.Vector3(S.x - 0.3, S.y - S.h / 2, S.z - S.w / 2), new THREE.Vector3(S.x, S.y + S.h / 2, S.z + S.w / 2));
        {
            const bx = S.x - 0.3, ya = S.y - S.h / 2 - 0.35, yb = S.y + S.h / 2 + 0.35, za = S.z - S.w / 2 - 0.35, zb = S.z + S.w / 2 + 0.35;
            const A0 = new THREE.Vector3(bx, ya, za), B0 = new THREE.Vector3(bx, ya, zb), C0 = new THREE.Vector3(bx, yb, zb), D0 = new THREE.Vector3(bx, yb, za);
            bulbs([...line(A0, B0, 1), ...line(B0, C0, 1), ...line(C0, D0, 1), ...line(D0, A0, 1)], '#fff1c4', 0.9, 3);
        }
        neon('WOBBLE ARENA', '#ffd24a', S.x - 0.3, S.y + S.h / 2 + 2.4, S.z, 10, -Math.PI / 2, 'HARD CPU · FIRST TO 3');
        // the betting windows along the north wall
        const cz0 = az0, cz1 = ARENA_COUNTER_Z;
        solid(ax0 + 2, F, cz0, ax1 - 4, F + 3.4, cz1, wood);
        deco(ax0 + 1.8, F + 3.4, cz0, ax1 - 3.8, F + 3.7, cz1 + 0.2, marble);
        deco(ax0 + 1.8, F, cz1 - 0.05, ax1 - 3.8, F + 0.6, cz1 + 0.15, gold);
        for (const wx of ARENA_WINDOWS) {
            deco(wx - 2, F + 3.7, cz0, wx - 1.8, F + 8.5, cz0 + 1, gold);
            deco(wx + 1.8, F + 3.7, cz0, wx + 2, F + 8.5, cz0 + 1, gold);
            deco(wx - 2, F + 8.5, cz0, wx + 2, F + 9, cz0 + 1, gold);
            neon('BETS', '#ffd24a', wx, F + 10.4, cz0 + 0.12, 4.2, 0, 'PAY 2:1');
            c.addInteractable({ x: wx, y: F, z: cz1 + 2.2, r: 3.2, h: 4, text: 'Place a bet', obj: 'Wobble Arena · CPU soccer · pays 2:1', act: () => openCasino({ k: 'arena' }) });
        }
        // two rows of benches facing the screen
        const bench = shell('#7a1430', { rough: 0.7 });
        for (const bx of [ax0 + 7, ax0 + 12.5]) {
            solid(bx - 0.9, F, ARENA_DOOR.z - 3.6, bx + 0.9, F + 1.6, ARENA_DOOR.z + 3.6, bench);
            deco(bx - 1.15, F + 1.6, ARENA_DOOR.z - 3.6, bx - 0.85, F + 3.6, ARENA_DOOR.z + 3.6, bench);
            deco(bx - 1.2, F, ARENA_DOOR.z - 3.7, bx + 1, F + 0.3, ARENA_DOOR.z + 3.7, gold);
            for (const dz of [-2.4, 0, 2.4]) c.addSeat(bx, F + 1.6, ARENA_DOOR.z + dz, Math.PI / 2, 'Arena bench');
        }
    }

    live.machines = buildMachines(c, town, { mesh, bulbs, basic, gold, wood, marble, own });

    // a few warm lights inside on better quality (each costs a little everywhere, so only a few)
    if (!low && town.engine?.quality === 'high') {
        for (const [x, z] of [[150, -40], [180, -52], [212, -50], [180, -72]] as const) {
            const l = new THREE.PointLight('#ffd9a0', 60, 55, 1.2); l.position.set(x, 22, z); add(l); live.lamps.push(l);
        }
    }
    return live;
}

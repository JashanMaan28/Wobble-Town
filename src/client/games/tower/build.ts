// Turns a tower layout into meshes and collision boxes. Each section is its own group (so far-off ones can be hidden)
// whose still boxes are merged into one mesh per material; only the moving, blinking and turning things get meshes of
// their own. Materials are shared by every section and every round (the match's MaterialLib owns them).

import * as THREE from 'three';
import { canvasTex, signTex, type MaterialLib, type Solid, type StdMat, type World } from '../../engine';
import { ROOM, TIER_NAMES, exitHatch, type Box, type Kind, type Part, type Tier } from './sections';
import { SUMMIT_H, WALL, floorPieces, rot, turnBox, wallBoxes, type Placed, type TowerLayout } from './tower';

export const TIER_COL: Record<Tier, string> = { 1: '#3ddc97', 2: '#4cc9f0', 3: '#b388ff', 4: '#ffc83d' };
export const KILL_COL = '#ff1744';

/** a part that moves or blinks: its box is a mover the match places every step */
export interface Dyn {
    part: Part;
    solid: Solid;
    mesh: THREE.Mesh;
    /** where it is at rest (tower frame) and how far it slides */
    b: Box;
    d: [number, number, number];
    /** its offset now and a step ago (riders move with the difference) */
    o: [number, number, number];
    po: [number, number, number];
    on: boolean;
}

export interface Spin { g: THREE.Group; cx: number; cz: number; y0: number; y1: number; r: number; w: number; arms: number; ph: number; th: number }
export interface Turn { g: THREE.Group; cx: number; cz: number; w: number }
export interface WindZone { k: 'wind' | 'lowg'; b: Box; dir: [number, number]; s: number; p: number }

/** what a box is, for the ones that do something when you stand on or touch them */
export interface SolidInfo { k: Kind; conv?: [number, number]; v?: number; turn?: Turn; sec: number }

export interface SecBuilt {
    group: THREE.Group;
    base: number;
    top: number;
    dyn: Dyn[];
    spins: Spin[];
    turns: Turn[];
    zones: WindZone[];
    trusses: Box[];
}

export interface BuiltTower {
    layout: TowerLayout;
    secs: SecBuilt[];
    summit: THREE.Group;
    info: Map<Solid, SolidInfo>;
    /** where everyone starts (the bottom room's floor, round its entry pad) */
    spawn: { x: number; y: number; z: number; yaw: number };
    /** things to free with the tower (sign textures, sparkle geometry) */
    own: { dispose(): void }[];
}

/** the shared looks: made once per match */
export class TowerLooks {
    readonly unit = new THREE.BoxGeometry(1, 1, 1);
    readonly cyl = new THREE.CylinderGeometry(1, 1, 1, 28);
    readonly arm: THREE.CylinderGeometry;
    readonly slab: StdMat;
    readonly trim: StdMat;
    readonly wall: StdMat;
    readonly seam: StdMat;
    readonly seamRed: StdMat;
    readonly kill: StdMat;
    readonly lava: StdMat;
    readonly bounce: StdMat;
    readonly ice: StdMat;
    readonly truss: StdMat;
    readonly gold: StdMat;
    readonly hub: StdMat;
    readonly belts: Record<'px' | 'nx' | 'pz' | 'nz', StdMat>;
    readonly beltTex: THREE.Texture[];
    readonly sparkle: THREE.PointsMaterial;
    private tiers = new Map<string, StdMat>();

    constructor(private lib: MaterialLib) {
        const L = lib, ns = { noShadow: true };
        this.slab = L.get('#2b2734', { rough: 0.92, ...ns });
        this.trim = L.get('#17141d', { rough: 0.8, ...ns });
        this.wall = L.get('#221f2a', { rough: 0.95, ...ns });
        this.seam = L.get('#9d4dff', { emissive: '#9d4dff', ei: 1.6, ...ns });
        this.seamRed = L.get('#ff2d55', { emissive: '#ff2d55', ei: 1.4, ...ns });
        this.kill = L.get(KILL_COL, { emissive: KILL_COL, ei: 1.5, rough: 0.4, ...ns });
        this.lava = L.get('#ff2a1a', { emissive: '#ff3b1f', ei: 1.1, rough: 0.6, ...ns });
        this.bounce = L.get('#c6ff00', { emissive: '#8bd400', ei: 0.7, rough: 0.4, ...ns });
        this.ice = L.get('#c9f3ff', { rough: 0.08, metal: 0.15, emissive: '#5fd8ff', ei: 0.18, ...ns });
        this.gold = L.get('#ffcf3f', { emissive: '#ffb300', ei: 0.9, rough: 0.3, metal: 0.5, ...ns });
        this.hub = L.get('#3c3846', { rough: 0.6, metal: 0.4, ...ns });
        const rungs = L.own(canvasTex(64, 64, (g, w, h) => {
            g.fillStyle = '#3a3744'; g.fillRect(0, 0, w, h);
            g.fillStyle = '#c9c4d6'; g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h); g.fillRect(0, h * 0.42, w, 12);
        }));
        this.truss = L.get('#ffffff', { map: rungs, tile: 1.4, rough: 0.5, metal: 0.3, ...ns });
        // belts: yellow chevrons on dark rubber, one texture per way they run (their offsets slide every frame)
        const chev = (ang: number) => L.own(canvasTex(64, 64, (g, w, h) => {
            g.fillStyle = '#2f333d'; g.fillRect(0, 0, w, h);
            g.translate(w / 2, h / 2); g.rotate(ang); g.translate(-w / 2, -h / 2);
            g.strokeStyle = '#ffd23f'; g.lineWidth = 9; g.lineCap = 'round';
            g.beginPath(); g.moveTo(18, 12); g.moveTo(22, 10); g.lineTo(42, 32); g.lineTo(22, 54); g.stroke();
        }));
        // world UVs on a box top: u runs along +x, v along -z
        this.beltTex = [chev(0), chev(Math.PI), chev(-Math.PI / 2), chev(Math.PI / 2)];
        this.belts = {
            px: L.get('#ffffff', { map: this.beltTex[0]!, tile: 2, rough: 0.8, ...ns }),
            nx: L.get('#ffffff', { map: this.beltTex[1]!, tile: 2, rough: 0.8, ...ns }),
            pz: L.get('#ffffff', { map: this.beltTex[3]!, tile: 2, rough: 0.8, ...ns }),
            nz: L.get('#ffffff', { map: this.beltTex[2]!, tile: 2, rough: 0.8, ...ns }),
        };
        const ag = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
        ag.rotateZ(Math.PI / 2); ag.translate(0.5, 0, 0);
        this.arm = L.own(ag);
        L.own(this.unit); L.own(this.cyl);
        this.sparkle = L.own(new THREE.PointsMaterial({ color: '#d7b8ff', size: 0.45, transparent: true, opacity: 0.8, depthWrite: false }));
    }

    tier(t: Tier, glow = 0.12): StdMat {
        const k = t + ':' + glow;
        let m = this.tiers.get(k);
        if (!m) this.tiers.set(k, m = this.lib.get(TIER_COL[t], { emissive: TIER_COL[t], ei: glow, rough: 0.55, noShadow: true }));
        return m;
    }

    /** the belt look for a push direction (tower frame) */
    belt(v: readonly number[]): StdMat {
        const [x, z] = [v[0]!, v[1]!];
        if (Math.abs(x) >= Math.abs(z)) return x >= 0 ? this.belts.px : this.belts.nx;
        return z >= 0 ? this.belts.pz : this.belts.nz;
    }

    /** slide the belts' chevrons along (call every frame) */
    animate(t: number): void {
        const k = (t * 0.9) % 1;
        this.beltTex[0]!.offset.x = -k; this.beltTex[1]!.offset.x = k;
        this.beltTex[2]!.offset.y = -k; this.beltTex[3]!.offset.y = k;
    }
}

/** a mesh for one box (a mover, a blinker) */
function boxMesh(L: TowerLooks, m: THREE.Material, b: Box): THREE.Mesh {
    const mesh = new THREE.Mesh(L.unit, m);
    mesh.scale.set(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
    mesh.position.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2);
    mesh.receiveShadow = true;
    return mesh;
}

function partMat(L: TowerLooks, p: Part, tier: Tier, q: number): StdMat {
    switch (p.k) {
        case 'kill': case 'spin': return L.kill;
        case 'wall': return L.hub;
        case 'truss': return L.truss;
        case 'bounce': return L.bounce;
        case 'ice': return L.ice;
        case 'conv': return L.belt(rot(q, p.conv![0], p.conv![1]));
        default: return L.tier(tier);
    }
}

export function buildTower(world: World, scene: THREE.Object3D, L: TowerLooks, layout: TowerLayout, detail: 'low' | 'medium' | 'high'): BuiltTower {
    const info = new Map<Solid, SolidInfo>(), own: { dispose(): void }[] = [], secs: SecBuilt[] = [];
    layout.sections.forEach((p, i) => secs.push(buildSection(world, scene, L, p, i, info, own, detail)));

    // the roof: its floor (the finish pad is its entry pad), a low fence, a crown of gold and a beacon
    const summit = new THREE.Group();
    scene.add(summit);
    const top = layout.top, q = layout.topQ;
    for (const f of floorPieces('normal')) {
        const s = world.solid(...turnBox(f.b, q, top), f.pad ? L.gold : L.slab);
        info.set(s, { k: f.pad ? 'plat' : 'wall', sec: layout.sections.length });
    }
    for (const b of wallBoxes(SUMMIT_H)) {
        const w = turnBox(b, q, top);
        world.solid(w[0], top, w[2], w[3], top + SUMMIT_H, w[5], null);
        world.deco(w[0], top - 1, w[2], w[3], top + 1.4, w[5], L.wall);
        world.deco(w[0], top + 1.4, w[2], w[3], top + 1.7, w[5], L.seam);
    }
    for (const [x, z] of [[-ROOM, -ROOM], [ROOM, -ROOM], [-ROOM, ROOM], [ROOM, ROOM]] as const) {
        world.solid(x - 1.6, top, z - 1.6, x + 1.6, top + 7, z + 1.6, L.wall);
        world.deco(x - 0.6, top + 7, z - 0.6, x + 0.6, top + 10, z + 0.6, L.seamRed);
    }
    // a big gold crown on a plinth where the finish pad isn't
    const [cx, cz] = rot(q, 0, -8);
    world.solid(cx - 3, top, cz - 3, cx + 3, top + 2, cz + 3, L.wall);
    for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2, x = cx + Math.cos(a) * 2.2, z = cz + Math.sin(a) * 2.2;
        world.deco(x - 0.45, top + 2, z - 0.45, x + 0.45, top + 5 + (k % 2) * 1.2, z + 0.45, L.gold);
    }
    world.deco(cx - 2.6, top + 2, cz - 2.6, cx + 2.6, top + 3, cz + 2.6, L.gold);
    world.flush(summit);

    const [sx, sz] = rot(layout.sections[0]?.q ?? 0, 0, 17);
    return { layout, secs, summit, info, spawn: { x: sx, y: 0.05, z: sz, yaw: Math.atan2(-sx, -sz) }, own };
}

function buildSection(world: World, scene: THREE.Object3D, L: TowerLooks, P: Placed, i: number, info: Map<Solid, SolidInfo>, own: { dispose(): void }[], detail: 'low' | 'medium' | 'high'): SecBuilt {
    const { def, base, q } = P, h = def.h, tier = def.tier;
    const group = new THREE.Group();
    scene.add(group);
    const sec: SecBuilt = { group, base, top: base + h, dyn: [], spins: [], turns: [], zones: [], trusses: [] };
    const T = (b: Box | readonly number[]): Box => turnBox(b, q, base);

    // ---- the floor: plain, or lava; the bottom one has no hatch ----
    const kind = i === 0 ? 'ground' : def.lava ? 'lava' : 'normal';
    for (const f of floorPieces(kind)) {
        const s = world.solid(...T(f.b), f.pad ? L.tier(tier, 0.45) : f.kill ? L.lava : L.slab, f.kill ? { kill: true } : {});
        info.set(s, { k: f.kill ? 'kill' : 'plat', sec: i });
    }
    if (kind !== 'ground') {
        // a glowing rim round the hatch you came up through
        const y = def.lava ? -0.5 : 0, r = 0.35;
        for (const b of [[-10 - r, 3 - r, 10 + r, 3], [-10 - r, 14, 10 + r, 14 + r], [-10 - r, 3, -10, 14], [10, 3, 10 + r, 14]] as const) {
            world.deco(...T([b[0], y - 0.3, b[1], b[2], y + 0.06, b[3]]), L.seam);
        }
    }
    // the way out: the ceiling's hatch glows from underneath
    {
        const [x0, z0, x1, z1] = exitHatch(def.exit), r = 0.4, y = h - 1.08;
        for (const b of [[x0 - r, z0 - r, x1 + r, z0], [x0 - r, z1, x1 + r, z1 + r], [x0 - r, z0, x0, z1], [x1, z0, x1 + r, z1]] as const) {
            world.deco(...T([b[0], y, b[1], b[2], y + 0.1, b[3]]), L.seamRed);
        }
    }

    // ---- the walls: invisible to the body, drawn as a dark frame round big windows with neon seams ----
    for (const b of wallBoxes(h)) world.solid(...T(b), null);
    const R = ROOM, W = WALL;
    for (let side = 0; side < 4; side++) {
        // the north wall, turned to each side
        const S = (b: readonly number[]): Box => T(turnBox(b, side));
        const z0 = -R - W, z1 = -R;
        world.deco(...S([-R - W, -1, z0, R + W, 2.5, z1]), L.wall);
        world.deco(...S([-R - W, h - 4.5, z0, R + W, h - 1, z1]), L.wall);
        for (const [a, c] of [[-R - W, -R + 1.2], [-1.6, 1.6], [R - 1.2, R + W]] as const) world.deco(...S([a, 2.5, z0, c, h - 4.5, z1]), L.wall);
        if (detail !== 'low') {
            world.deco(...S([-R, 2.3, z1, R, 2.65, z1 + 0.12]), L.seam);
            world.deco(...S([-R, h - 4.7, z1, R, h - 4.35, z1 + 0.12]), L.seam);
            for (const x of [-R + 1.2, 1.6]) world.deco(...S([x, 2.5, z1, x + 0.25, h - 4.5, z1 + 0.12]), tier >= 3 ? L.seamRed : L.seam);
            // jagged teeth on the outside, for the look from far below
            for (let k = 0; k < 3; k++) {
                const x = -R + 6 + k * 14;
                world.deco(...S([x - 1, h - 3.5, z0 - 1.2, x + 1, h - 2, z0]), L.trim);
            }
        }
    }

    // ---- a sign on the wall by the entry pad ----
    {
        const tex = signTex(def.name.toUpperCase(), `SECTION ${i + 1} · ${TIER_NAMES[tier].toUpperCase()}`, TIER_COL[tier], '#16121c');
        own.push(tex);
        const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        own.push(mat);
        const sign = new THREE.Mesh(L.unit, mat);
        sign.scale.set(12, 2.25, 0.05);
        const [x, z] = rot(q, 0, R - 0.1);
        sign.position.set(x, base + 5.8, z);
        sign.rotation.y = -q * Math.PI / 2 + Math.PI;
        group.add(sign);
    }

    // ---- the parts ----
    for (const p of def.parts) {
        if (p.k === 'mark') continue;
        const wb = T(p.b), mat = partMat(L, p, tier, q);
        if (p.k === 'spin') {
            const g = new THREE.Group(), r = (p.b[3] - p.b[0]) / 2, s = p.spin!, cx = (wb[0] + wb[3]) / 2, cz = (wb[2] + wb[5]) / 2;
            g.position.set(cx, (wb[1] + wb[4]) / 2, cz);
            for (let a = 0; a < s.arms; a++) {
                const arm = new THREE.Mesh(L.arm, L.kill);
                arm.scale.set(r, wb[4] - wb[1], s.th);
                arm.rotation.y = -a * 2 * Math.PI / s.arms;
                g.add(arm);
            }
            const hub = new THREE.Mesh(L.cyl, L.hub);
            hub.scale.set(0.9, wb[4] - wb[1] + 0.6, 0.9);
            g.add(hub);
            group.add(g);
            sec.spins.push({ g, cx, cz, y0: wb[1], y1: wb[4], r, w: s.w, arms: s.arms, ph: s.ph * Math.PI * 2 + q * Math.PI / 2, th: s.th });
            continue;
        }
        if (p.k === 'turn') {
            // the slab is drawn exactly where you can stand (it doesn't move); only the glowing cross on top turns, and
            // it stays inside the slab at every angle (within the circle that fits in it)
            const s = world.solid(...wb, L.tier(tier)), cx = (wb[0] + wb[3]) / 2, cz = (wb[2] + wb[5]) / 2;
            const inR = Math.min(wb[3] - wb[0], wb[5] - wb[2]) / 2 - 0.15;
            const g = new THREE.Group();
            g.position.set(cx, wb[4], cz);
            const stripe = new THREE.Mesh(L.unit, L.seam);
            stripe.scale.set(inR * 2, 0.06, 0.5); stripe.position.y = 0.03;
            const stripe2 = stripe.clone(); stripe2.rotation.y = Math.PI / 2;
            const hub = new THREE.Mesh(L.cyl, L.hub);
            hub.scale.set(0.8, 0.1, 0.8); hub.position.y = 0.05;
            g.add(stripe, stripe2, hub);
            group.add(g);
            const turn: Turn = { g, cx, cz, w: p.turn ?? 1 };
            sec.turns.push(turn);
            info.set(s, { k: 'turn', turn, sec: i });
            continue;
        }
        if (p.move || p.blink) {
            const solid = world.mover(p.k === 'kill' ? { kill: true } : {});
            const mesh = boxMesh(L, mat, wb);
            group.add(mesh);
            const [dx, dz] = p.move ? rot(q, p.move.d[0], p.move.d[2]) : [0, 0];
            sec.dyn.push({ part: p, solid, mesh, b: wb, d: [dx, p.move?.d[1] ?? 0, dz], o: [0, 0, 0], po: [0, 0, 0], on: true });
            info.set(solid, { k: p.k, sec: i });
            continue;
        }
        const s = world.solid(...wb, mat, p.k === 'kill' ? { kill: true } : {});
        const si: SolidInfo = { k: p.k, sec: i };
        if (p.conv) si.conv = rot(q, p.conv[0], p.conv[1]);
        if (p.v) si.v = p.v;
        info.set(s, si);
        if (p.k === 'truss') sec.trusses.push(wb);
        if (p.k === 'bounce') world.deco(wb[0] + 0.3, wb[4], wb[2] + 0.3, wb[3] - 0.3, wb[4] + 0.08, wb[5] - 0.3, L.seam);
    }

    // ---- zones: wind and low gravity, with sparkles hanging in the low gravity ----
    for (const z of def.zones ?? []) {
        const b = T(z.b), dir = z.dir ? rot(q, z.dir[0], z.dir[1]) : [0, 0] as [number, number];
        sec.zones.push({ k: z.k, b, dir, s: z.s ?? 0, p: z.p ?? 5 });
        if (z.k === 'lowg') {
            const n = detail === 'low' ? 60 : 160, pts = new Float32Array(n * 3);
            let seed = (i + 1) * 7919;
            const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
            for (let k = 0; k < n; k++) { pts[k * 3] = b[0] + r() * (b[3] - b[0]); pts[k * 3 + 1] = b[1] + r() * (b[4] - b[1]); pts[k * 3 + 2] = b[2] + r() * (b[5] - b[2]); }
            const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
            own.push(geo);
            group.add(new THREE.Points(geo, L.sparkle));
        } else {
            // big fans on the wall the wind comes from
            const [fx, fz] = [-(dir[0]), -(dir[1])];
            for (const off of [-10, 0, 10]) {
                const along = Math.abs(fx) > 0.5 ? [0, off] : [off, 0];
                const x = fx * (ROOM - 0.6) + along[0]!, z = fz * (ROOM - 0.6) + along[1]!;
                const [wx, wz] = [x, z];
                world.deco(wx - 1.6, base + 6, wz - 1.6, wx + 1.6, base + 9.2, wz + 1.6, L.hub);
                world.deco(wx - 1.2, base + 6.4, wz - 1.2, wx + 1.2, base + 8.8, wz + 1.2, L.seam);
            }
        }
    }

    world.flush(group);
    return sec;
}

/** free a tower's meshes and everything it owned (the World's boxes go with world.dispose()) */
export function disposeTower(T: BuiltTower): void {
    for (const s of T.secs) s.group.removeFromParent();
    T.summit.removeFromParent();
    for (const o of T.own) o.dispose();
    T.own.length = 0;
}

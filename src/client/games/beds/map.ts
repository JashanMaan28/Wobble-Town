// The maps, built straight into the grid. Every map has its team islands on the four straight lines out of the
// middle (two of them with two teams), so the bots' lanes work everywhere; what changes is how far out the islands
// are (how long the bridges get), their size and outline, the middle island, where the diamond and emerald
// generators are and how many, and the blocks and lighting.
//
//   Sky Meadow, Frost Isles, Sunset Mesa   the classic layout: four diamond islands on the diagonals, two emeralds
//   Ember Depths     4 teams, short bridges, an octagon of netherrack with magma veins and basalt pillars
//   Sky Citadel      long bridges to a big marble plaza with four emeralds and towers, islands on clouds
//   Mushroom Jungle  a cross-shaped middle whose arms shorten the bridges, one emerald in the centre, giant mushrooms
//   Pharaoh's Oasis  2 teams, a long duel; a temple strip across the middle with step pyramids, diamonds on the sides
//
// The layout says where the beds, spawns, generators and shopkeepers are. The same map and team count always give
// the same world. What each map is made for (team counts, its backdrop model) is in mapinfo.ts.

import { B, Y0 } from './constants';
import { Grid, idx } from './grid';
import { isTheme, MAP_INFO, THEME_IDS, type ThemeId } from './mapinfo';

export { isTheme, THEME_IDS, type ThemeId };

export interface Light {
    top: string; bot: string; gnd: string; fog: string; near: number; far: number;
    sun: string; sunInt: number; elev: number; az: number; hemiSky: string; hemiGnd: string; hemi: number;
    exposure: number; bloom: readonly [number, number] | null;
}
export interface Theme { n: string; top: number; mid: number; low: number; leaf: number | null; rock: number; light: Light }

export const THEMES: Record<ThemeId, Theme> = {
    meadow: { n: MAP_INFO.meadow.n, top: B.GRASS, mid: B.DIRT, low: B.STONE, leaf: B.LEAVES, rock: B.STONE,
        light: { top: '#3a8ef0', bot: '#cfe8ff', gnd: '#6aa7e8', fog: '#bfdcf7', near: 260, far: 1100, sun: '#fff6e0', sunInt: 2.5, elev: 0.95, az: 0.7, hemiSky: '#e8f4ff', hemiGnd: '#5d7f4a', hemi: 1.1, exposure: 1.0, bloom: null } },
    frost: { n: MAP_INFO.frost.n, top: B.SNOW, mid: B.DIRT, low: B.STONE, leaf: B.PINE, rock: B.ICE,
        light: { top: '#5f8fd8', bot: '#eaf3ff', gnd: '#c8d6e5', fog: '#dce9f7', near: 240, far: 1000, sun: '#ffffff', sunInt: 2.2, elev: 0.7, az: 2.2, hemiSky: '#f2f8ff', hemiGnd: '#8fa3b8', hemi: 1.15, exposure: 1.0, bloom: null } },
    mesa: { n: MAP_INFO.mesa.n, top: B.SAND, mid: B.SANDSTONE, low: B.CLAY, leaf: null, rock: B.CLAY,
        light: { top: '#5b6fc8', bot: '#ffcf9e', gnd: '#c07a4a', fog: '#f4c9a0', near: 240, far: 1050, sun: '#ffcf96', sunInt: 2.7, elev: 0.42, az: -0.8, hemiSky: '#ffe2c4', hemiGnd: '#8a4a26', hemi: 0.95, exposure: 1.05, bloom: [0.25, 0.8] } },
    ember: { n: MAP_INFO.ember.n, top: B.NETHERRACK, mid: B.NETHERRACK, low: B.BASALT, leaf: null, rock: B.BASALT,
        light: { top: '#2a0806', bot: '#9c2e16', gnd: '#5a160c', fog: '#7a2414', near: 170, far: 760, sun: '#ffb070', sunInt: 1.7, elev: 0.6, az: 1.1, hemiSky: '#ff8a5a', hemiGnd: '#3a0a06', hemi: 1.05, exposure: 1.1, bloom: [0.55, 0.72] } },
    citadel: { n: MAP_INFO.citadel.n, top: B.MARBLE, mid: B.MARBLE, low: B.CLOUD, leaf: null, rock: B.MARBLE,
        light: { top: '#2f7de8', bot: '#e4f2ff', gnd: '#f4f8ff', fog: '#d4e8fb', near: 280, far: 1200, sun: '#fff8e8', sunInt: 2.6, elev: 1.05, az: 0.3, hemiSky: '#f0f7ff', hemiGnd: '#9aa8bc', hemi: 1.15, exposure: 1.02, bloom: [0.2, 0.85] } },
    jungle: { n: MAP_INFO.jungle.n, top: B.JGRASS, mid: B.DIRT, low: B.MOSSY, leaf: B.LEAVES, rock: B.MOSSY,
        light: { top: '#3f8f72', bot: '#d4efc4', gnd: '#5a8a4a', fog: '#a9cf9c', near: 190, far: 820, sun: '#fff1c8', sunInt: 2.3, elev: 0.8, az: -1.6, hemiSky: '#e4ffd8', hemiGnd: '#3d5a2a', hemi: 1.1, exposure: 1.0, bloom: [0.3, 0.8] } },
    oasis: { n: MAP_INFO.oasis.n, top: B.SAND, mid: B.SANDSTONE, low: B.SANDSTONE, leaf: B.LEAVES, rock: B.SANDSTONE,
        light: { top: '#2f74d8', bot: '#ffeec4', gnd: '#e0c084', fog: '#f3dfb0', near: 260, far: 1150, sun: '#fff0cc', sunInt: 2.9, elev: 1.1, az: 2.6, hemiSky: '#fff4dc', hemiGnd: '#a07a40', hemi: 1.0, exposure: 1.04, bloom: [0.22, 0.82] } },
};

export const MID = 64, TEAM_R = 46, DIA_R = 27;

export interface P2 { x: number; z: number }
export interface P3 { x: number; y: number; z: number }
export interface TeamLayout {
    t: number;
    /** from the middle out to the island */
    dir: P2;
    /** sideways across the island */
    lat: P2;
    center: P2;
    /** the bed's two cells */
    bed: [number, number];
    bedPos: P3;
    spawn: P3 & { yaw: number };
    gen: P3;
    shop: P3;
    upg: P3;
    edge: P2;
    /** how far the island's centre is from the middle */
    reach: number;
    /** the island's half-length (out from the middle) and half-width (across) */
    hu: number; hv: number;
    /** the middle island's half-size along x and z */
    mid: P2;
    /** how many blocks of void the lane crosses between the middle and this island */
    gap: number;
}
export interface GenLayout { kind: 'dia' | 'em'; x: number; y: number; z: number }
export interface Layout { teams: TeamLayout[]; gens: GenLayout[] }

export const teamDirs = (n: number): [number, number][] => n === 2 ? [[0, 1], [0, -1]] : [[0, 1], [1, 0], [0, -1], [-1, 0]];

type Rnd = () => number;
/** where a map's team islands are: `arm` = how far the middle reaches out along the lanes (its half-size if left out) */
interface Shape { reach: number; hu: number; hv: number; mid: P2; arm?: number }

/** a team's layout on an island centred at (cx, cz): bed toward the middle, spawn in the middle, generator at the back */
function teamLayout(t: number, dx: number, dz: number, cx: number, cz: number, s: Shape): TeamLayout {
    const lx = dz, lz = -dx;
    const b1 = [cx - dx * 4, cz - dz * 4] as const, b2 = [cx - dx * 5, cz - dz * 5] as const, gx = cx + dx * 5, gz = cz + dz * 5;
    return {
        t, dir: { x: dx, z: dz }, lat: { x: lx, z: lz }, center: { x: cx + 0.5, z: cz + 0.5 },
        bed: [idx(b1[0], Y0, b1[1]), idx(b2[0], Y0, b2[1])],
        bedPos: { x: (b1[0] + b2[0]) / 2 + 0.5, y: Y0, z: (b1[1] + b2[1]) / 2 + 0.5 },
        spawn: { x: cx + dx * 1 + 0.5, y: Y0, z: cz + dz * 1 + 0.5, yaw: Math.atan2(-dx, -dz) },
        gen: { x: gx + 0.5, y: Y0, z: gz + 0.5 },
        shop: { x: cx + dx * 2 - lx * 5 + 0.5, y: Y0, z: cz + dz * 2 - lz * 5 + 0.5 },
        upg: { x: cx + dx * 2 + lx * 5 + 0.5, y: Y0, z: cz + dz * 2 + lz * 5 + 0.5 },
        edge: { x: cx - dx * s.hu + 0.5, z: cz - dz * s.hu + 0.5 },
        reach: s.reach, hu: s.hu, hv: s.hv, mid: { ...s.mid }, gap: s.reach - s.hu - (s.arm ?? (dx ? s.mid.x : s.mid.z)),
    };
}

/** the pad, the bed and the team-coloured rim every team island gets */
function teamKit(g: Grid, T: TeamLayout, rim: (x: number, z: number) => boolean): void {
    const cx = Math.floor(T.center.x), cz = Math.floor(T.center.z), r = Math.max(T.hu, T.hv);
    for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) if (rim(x, z) && g.get(x, 29, z)) g.set(x, 29, z, B.RIM + T.t, true);
    const gx = Math.floor(T.gen.x), gz = Math.floor(T.gen.z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) g.set(gx + a, 29, gz + b, B.METAL, true);
    for (const c of T.bed) g.v[c] = B.BED + T.t;
}

// ---------- the classic layout (Sky Meadow, Frost Isles, Sunset Mesa) ----------

/** a slab of island: top layer, two layers of filler, then a rocky underside that narrows as it goes down */
function island(g: Grid, x0: number, z0: number, x1: number, z1: number, depth: number, th: Theme, rnd: Rnd): void {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2 + 0.5, hz = (z1 - z0) / 2 + 0.5;
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
        if (corner) { g.set(x, 28, z, th.mid, true); g.set(x, 27, z, th.low, true); continue; }
        g.set(x, 29, z, th.top, true); g.set(x, 28, z, th.mid, true); g.set(x, 27, z, th.mid, true);
        // underside: how far in from the edge decides how deep it hangs
        const inX = hx - Math.abs(x + 0.5 - cx - 0.5), inZ = hz - Math.abs(z + 0.5 - cz - 0.5), inn = Math.min(inX, inZ);
        const d = Math.min(depth, Math.floor(inn * 1.1 + rnd() * 1.6));
        for (let y = 26; y > 26 - d; y--) g.set(x, y, z, th.low, true);
    }
}

function tree(g: Grid, x: number, z: number, th: Theme, rnd: Rnd): void {
    if (!th.leaf) {   // the mesa gets little rock pillars instead
        const h = 2 + Math.floor(rnd() * 2);
        for (let y = 30; y < 30 + h; y++) g.set(x, y, z, B.SANDSTONE, true);
        g.set(x, 30 + h, z, B.CLAY, true);
        return;
    }
    const h = 4 + Math.floor(rnd() * 2);
    for (let y = 30; y < 30 + h; y++) g.set(x, y, z, B.LOG, true);
    if (th.leaf === B.PINE) {
        const rs = [2, 2, 1, 1, 0];
        rs.forEach((r, L) => {
            const y = 30 + h - 3 + L;
            for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
                if (r === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
                if (dx === 0 && dz === 0 && y < 30 + h) continue;
                g.set(x + dx, y, z + dz, B.PINE, true);
            }
        });
    } else {
        for (let y = 30 + h - 2; y <= 30 + h + 1; y++) {
            const r = y >= 30 + h ? 1 : 2;
            for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
                if (Math.abs(dx) === r && Math.abs(dz) === r && (r === 2 || y === 30 + h + 1)) continue;
                if (dx === 0 && dz === 0 && y < 30 + h) continue;
                g.set(x + dx, y, z + dz, B.LEAVES, true);
            }
        }
    }
}

function classic(g: Grid, th: Theme, nTeams: number, rnd: Rnd): Layout {
    const L: Layout = { teams: [], gens: [] }, M = MID;
    // the middle: emeralds, trees and a bit of cover (the straight lines through the middle stay clear)
    island(g, M - 8, M - 8, M + 8, M + 8, 7, th, rnd);
    for (const [ex, ez] of [[-3, -3], [3, 3]] as const) { g.set(M + ex, 29, M + ez, B.EMB, true); L.gens.push({ kind: 'em', x: M + ex + 0.5, y: Y0, z: M + ez + 0.5 }); }
    for (const [tx, tz] of [[-6, -6], [6, 6], [-6, 6], [6, -6]] as const) tree(g, M + tx, M + tz, th, rnd);
    for (const [rx, rz] of [[4, -5], [-5, 4]] as const) { for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) g.set(M + rx + a, 30, M + rz + b, th.rock, true); g.set(M + rx, 31, M + rz, th.rock, true); }
    // diamond islands on the diagonals
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const cx = M + sx * DIA_R, cz = M + sz * DIA_R;
        island(g, cx - 3, cz - 3, cx + 3, cz + 3, 5, th, rnd);
        g.set(cx, 29, cz, B.DIAB, true);
        tree(g, cx + sx * 2, cz - sz * 2, th, rnd);
        L.gens.push({ kind: 'dia', x: cx + 0.5, y: Y0, z: cz + 0.5 });
    }
    // team islands: generator at the back, spawn in the middle, the bed facing the middle island
    const shape: Shape = { reach: TEAM_R, hu: 7, hv: 6, mid: { x: 8, z: 8 } };
    teamDirs(nTeams).forEach(([dx, dz], t) => {
        const cx = M + dx * TEAM_R, cz = M + dz * TEAM_R, lx = dz, lz = -dx;   // lateral axis
        const hu = 7, hv = 6;
        const x0 = cx - Math.abs(dx) * hu - Math.abs(lx) * hv, x1 = cx + Math.abs(dx) * hu + Math.abs(lx) * hv;
        const z0 = cz - Math.abs(dz) * hu - Math.abs(lz) * hv, z1 = cz + Math.abs(dz) * hu + Math.abs(lz) * hv;
        island(g, x0, z0, x1, z1, 8, th, rnd);
        const T = teamLayout(t, dx, dz, cx, cz, shape);
        teamKit(g, T, (x, z) => x === x0 || x === x1 || z === z0 || z === z1);
        L.teams.push(T);
    });
    return L;
}

// ---------- building blocks for the newer maps ----------

type Mask = (x: number, z: number) => boolean;
interface Pal { top: number | ((x: number, z: number) => number); mid: number; low: number }

/** how many whole rings of cells round (x, z) are on the island (0 at the edge) */
function depthIn(mask: Mask, x: number, z: number, max: number): number {
    for (let r = 1; r <= max; r++) {
        for (let a = -r; a <= r; a++) if (!mask(x + a, z - r) || !mask(x + a, z + r) || !mask(x - r, z + a) || !mask(x + r, z + a)) return r - 1;
    }
    return max;
}

/** an island of any outline: the top layer, two layers of filler, then an underside that hangs deeper further in */
function blob(g: Grid, mask: Mask, x0: number, z0: number, x1: number, z1: number, depth: number, p: Pal, rnd: Rnd): void {
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        if (!mask(x, z)) continue;
        g.set(x, 29, z, typeof p.top === 'number' ? p.top : p.top(x, z), true); g.set(x, 28, z, p.mid, true); g.set(x, 27, z, p.mid, true);
        const inn = depthIn(mask, x, z, depth + 1);
        const d = Math.min(depth, Math.floor((inn + 0.5) * 1.1 + rnd() * 1.6));
        for (let y = 26; y > 26 - d; y--) g.set(x, y, z, p.low, true);
    }
}

/** cells of an outline that touch the outside (the rim) */
const onEdge = (mask: Mask) => (x: number, z: number): boolean => mask(x, z) && (!mask(x + 1, z) || !mask(x - 1, z) || !mask(x, z + 1) || !mask(x, z - 1));

/** a rectangle with its corners cut off diagonally by `cut` cells */
const cutRect = (hx: number, hz: number, cut: number) => (x: number, z: number): boolean => {
    const ax = Math.abs(x), az = Math.abs(z);
    return ax <= hx && az <= hz && (ax - (hx - cut)) + (az - (hz - cut)) <= cut;
};

interface IsleSpec { hu: number; hv: number; cut: number; depth: number; pal: Pal }

/** a team island in the newer maps' style, with its pad, bed and rim; `at(a, l)` gives a cell on it */
function teamIsle(g: Grid, t: number, dx: number, dz: number, s: Shape, o: IsleSpec, rnd: Rnd): { T: TeamLayout; at: (a: number, l: number) => [number, number] } {
    const cx = MID + dx * s.reach, cz = MID + dz * s.reach, lx = dz, lz = -dx, r = Math.max(o.hu, o.hv);
    const inA = cutRect(o.hu, o.hv, o.cut);
    const mask: Mask = (x, z) => inA((x - cx) * dx + (z - cz) * dz, (x - cx) * lx + (z - cz) * lz);
    blob(g, mask, cx - r, cz - r, cx + r, cz + r, o.depth, o.pal, rnd);
    const T = teamLayout(t, dx, dz, cx, cz, s);
    teamKit(g, T, onEdge(mask));
    return { T, at: (a, l) => [cx + dx * a + lx * l, cz + dz * a + lz * l] };
}

/** a little island with a diamond generator in the middle */
function diaIsle(g: Grid, L: Layout, cx: number, cz: number, half: number, cut: number, depth: number, p: Pal, rnd: Rnd): void {
    const m = cutRect(half, half, cut);
    blob(g, (x, z) => m(x - cx, z - cz), cx - half, cz - half, cx + half, cz + half, depth, p, rnd);
    g.set(cx, 29, cz, B.DIAB, true);
    L.gens.push({ kind: 'dia', x: cx + 0.5, y: Y0, z: cz + 0.5 });
}

function emerald(g: Grid, L: Layout, x: number, z: number): void { g.set(x, 29, z, B.EMB, true); L.gens.push({ kind: 'em', x: x + 0.5, y: Y0, z: z + 0.5 }); }

/** a column of one block from y up, h tall */
function column(g: Grid, x: number, z: number, y: number, h: number, id: number): void { for (let j = y; j < y + h; j++) g.set(x, j, z, id, true); }

/** a flat square layer at height y (corners left out when `round`) */
function layer(g: Grid, x: number, z: number, y: number, r: number, id: number, round = false): void {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (!round || r === 0 || Math.abs(a) !== r || Math.abs(b) !== r) g.set(x + a, y, z + b, id, true);
}

/** a jungle tree: a tall trunk and a wide, flat crown */
function jungleTree(g: Grid, x: number, z: number, h: number): void {
    column(g, x, z, 30, h, B.LOG);
    const top = 30 + h;
    layer(g, x, z, top - 2, 3, B.LEAVES, true); layer(g, x, z, top - 1, 3, B.LEAVES, true);
    layer(g, x, z, top, 2, B.LEAVES, true); layer(g, x, z, top + 1, 1, B.LEAVES, true);
    g.set(x, top - 2, z, B.LOG, true); g.set(x, top - 1, z, B.LOG, true);
}

/** a giant mushroom: red ones have a dome, brown ones a wide flat cap */
function giantShroom(g: Grid, x: number, z: number, h: number, red: boolean): void {
    column(g, x, z, 30, h, B.STEM);
    const y = 30 + h;
    if (red) {
        layer(g, x, z, y, 2, B.CAP_RED, true); layer(g, x, z, y + 1, 1, B.CAP_RED);
        for (let a = -2; a <= 2; a++) for (const b of [-3, 3]) { g.set(x + a, y - 1, z + b, B.CAP_RED, true); g.set(x + b, y - 1, z + a, B.CAP_RED, true); }
    } else layer(g, x, z, y, 3, B.CAP_BROWN, true);
}

/** a palm: a trunk and four drooping fronds */
function palm(g: Grid, x: number, z: number, h: number): void {
    column(g, x, z, 30, h, B.LOG);
    const y = 30 + h;
    g.set(x, y, z, B.LEAVES, true);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { g.set(x + a, y, z + b, B.LEAVES, true); g.set(x + 2 * a, y, z + 2 * b, B.LEAVES, true); g.set(x + 3 * a, y - 1, z + 3 * b, B.LEAVES, true); }
}

// ---------- Ember Depths: short bridges over the lava ----------
function ember(g: Grid, nTeams: number, rnd: Rnd): Layout {
    const L: Layout = { teams: [], gens: [] }, M = MID, R = 7, reach = 38;
    const rack = (chance: number) => (): number => rnd() < chance ? B.MAGMA : B.NETHERRACK;
    // the middle: an octagon of netherrack with magma veins, two emeralds, basalt pillars topped with glowstone
    const mid = cutRect(R, R, 3);
    blob(g, (x, z) => mid(x - M, z - M), M - R, M - R, M + R, M + R, 9, { top: rack(0.14), mid: B.NETHERRACK, low: B.BASALT }, rnd);
    emerald(g, L, M - 3, M - 3); emerald(g, L, M + 3, M + 3);
    for (const [sx, sz] of [[5, 5], [-5, -5], [5, -5], [-5, 5]] as const) { column(g, M + sx, M + sz, 30, 4, B.BASALT); g.set(M + sx, 34, M + sz, B.GLOWSTONE, true); }
    // diamond islands of basalt on the diagonals, close in
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const cx = M + sx * 22, cz = M + sz * 22;
        diaIsle(g, L, cx, cz, 3, 1, 6, { top: B.BASALT, mid: B.NETHERRACK, low: B.BASALT }, rnd);
        g.set(cx + sx * 2, 29, cz + sz * 2, B.GLOWSTONE, true);
    }
    const shape: Shape = { reach, hu: 7, hv: 6, mid: { x: R, z: R } };
    teamDirs(nTeams).forEach(([dx, dz], t) => {
        const { T, at } = teamIsle(g, t, dx, dz, shape, { hu: 7, hv: 6, cut: 2, depth: 9, pal: { top: rack(0.07), mid: B.NETHERRACK, low: B.BASALT } }, rnd);
        // basalt pillars with glowstone at the back corners, glowstone set in the floor at the front
        for (const s of [-1, 1]) { const [x, z] = at(6, 5 * s); column(g, x, z, 30, 3, B.BASALT); g.set(x, 33, z, B.GLOWSTONE, true); }
        for (const s of [-1, 1]) { const [x, z] = at(-5, 4 * s); g.set(x, 29, z, B.GLOWSTONE, true); }
        L.teams.push(T);
    });
    return L;
}

// ---------- Sky Citadel: long bridges to a marble plaza ----------
function citadel(g: Grid, nTeams: number, rnd: Rnd): Layout {
    const L: Layout = { teams: [], gens: [] }, M = MID, R = 11, reach = 52;
    // the plaza: marble with a gold ring, four emeralds on the cross and a tower on each corner
    const mid = cutRect(R, R, 3);
    const plaza = (x: number, z: number): number => { const d = Math.max(Math.abs(x - M), Math.abs(z - M)); return d === 9 || d === 0 ? B.GOLDB : d === 4 ? B.LAPIS : B.MARBLE; };
    blob(g, (x, z) => mid(x - M, z - M), M - R, M - R, M + R, M + R, 6, { top: plaza, mid: B.MARBLE, low: B.CLOUD }, rnd);
    for (const [ex, ez] of [[7, 0], [-7, 0], [0, 7], [0, -7]] as const) emerald(g, L, M + ex, M + ez);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const x = M + sx * 8, z = M + sz * 8;
        column(g, x, z, 30, 5, B.MARBLE); g.set(x, 35, z, B.GOLDB, true); g.set(x, 36, z, B.GLOWSTONE, true);
    }
    // diamond islands far out on the diagonals
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) diaIsle(g, L, M + sx * 32, M + sz * 32, 3, 1, 5, { top: B.MARBLE, mid: B.MARBLE, low: B.CLOUD }, rnd);
    const shape: Shape = { reach, hu: 8, hv: 7, mid: { x: R, z: R } };
    teamDirs(nTeams).forEach(([dx, dz], t) => {
        const { T, at } = teamIsle(g, t, dx, dz, shape, { hu: 8, hv: 7, cut: 1, depth: 6, pal: { top: B.MARBLE, mid: B.MARBLE, low: B.CLOUD } }, rnd);
        // a low wall along the back, gold posts with lanterns at its ends, lanterns in the floor at the front
        for (let l = -5; l <= 5; l++) { const [x, z] = at(8, l); g.set(x, 30, z, B.MARBLE, true); }
        for (const s of [-1, 1]) { const [x, z] = at(8, 6 * s); column(g, x, z, 30, 3, B.GOLDB); g.set(x, 33, z, B.GLOWSTONE, true); }
        for (const s of [-1, 1]) { const [x, z] = at(-6, 5 * s); g.set(x, 29, z, B.GLOWSTONE, true); }
        L.teams.push(T);
    });
    return L;
}

// ---------- Mushroom Jungle: a cross in the middle, giant mushrooms ----------
function jungle(g: Grid, nTeams: number, rnd: Rnd): Layout {
    const L: Layout = { teams: [], gens: [] }, M = MID, C = 6, ARM = 14, AW = 4, reach = 44;
    const pal: Pal = { top: B.JGRASS, mid: B.DIRT, low: B.MOSSY };
    // the middle: a square with four arms along the lanes (they make every bridge shorter), one emerald in the centre
    const cross: Mask = (x, z) => { const ax = Math.abs(x - M), az = Math.abs(z - M); return (ax <= C && az <= C) || (ax <= ARM && az <= AW) || (ax <= AW && az <= ARM); };
    blob(g, cross, M - ARM, M - ARM, M + ARM, M + ARM, 8, pal, rnd);
    const edge = onEdge(cross);
    for (let x = M - ARM; x <= M + ARM; x++) for (let z = M - ARM; z <= M + ARM; z++) if (edge(x, z) && rnd() < 0.5) g.set(x, 29, z, B.MOSSY, true);
    emerald(g, L, M, M);
    giantShroom(g, M + 5, M + 5, 5, true); giantShroom(g, M - 5, M - 5, 5, true);
    giantShroom(g, M + 5, M - 5, 4, false); giantShroom(g, M - 5, M + 5, 4, false);
    // diamond islands on the diagonals, each with a little mushroom
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const cx = M + sx * 24, cz = M + sz * 24;
        diaIsle(g, L, cx, cz, 3, 2, 6, pal, rnd);
        const mx = cx + sx * 2, mz = cz - sz * 2;
        g.set(mx, 30, mz, B.STEM, true); g.set(mx, 31, mz, B.CAP_RED, true);
    }
    const shape: Shape = { reach, hu: 7, hv: 7, mid: { x: C, z: C }, arm: ARM };
    teamDirs(nTeams).forEach(([dx, dz], t) => {
        const { T, at } = teamIsle(g, t, dx, dz, shape, { hu: 7, hv: 7, cut: 3, depth: 8, pal }, rnd);
        // jungle trees at the back corners, little brown mushrooms at the front ones
        for (const s of [-1, 1]) { const [x, z] = at(5, 5 * s); jungleTree(g, x, z, 6); }
        for (const s of [-1, 1]) { const [x, z] = at(-5, 5 * s); column(g, x, z, 30, 2, B.STEM); layer(g, x, z, 32, 1, B.CAP_BROWN); }
        L.teams.push(T);
    });
    return L;
}

// ---------- Pharaoh's Oasis: a long duel across a temple strip ----------
function oasis(g: Grid, nTeams: number, rnd: Rnd): Layout {
    const L: Layout = { teams: [], gens: [] }, M = MID, SX = 15, SZ = 6, reach = 50;
    // the strip: sand edged in chiseled sandstone, a lapis cross in the middle, step pyramids and palms at the ends
    const strip = cutRect(SX, SZ, 1);
    const floor = (x: number, z: number): number => {
        const ax = Math.abs(x - M), az = Math.abs(z - M);
        if (ax === SX || az === SZ || ax + az >= SX + SZ - 1) return B.CHISELED;
        if ((ax === 0 && az <= 4) || (az === 0 && ax <= 4)) return B.LAPIS;
        return B.SAND;
    };
    blob(g, (x, z) => strip(x - M, z - M), M - SX, M - SZ, M + SX, M + SZ, 7, { top: floor, mid: B.SANDSTONE, low: B.SANDSTONE }, rnd);
    emerald(g, L, M - 7, M); emerald(g, L, M + 7, M);
    for (const s of [-1, 1]) {
        const px = M + s * 11;
        layer(g, px, M, 30, 2, B.SANDSTONE); layer(g, px, M, 31, 1, B.CHISELED); g.set(px, 32, M, B.GOLDB, true);
        palm(g, M + s * 14, M + 5, 4); palm(g, M + s * 14, M - 5, 5);
    }
    // two diamond islands, close in on the sides
    const sand: Pal = { top: B.SAND, mid: B.SANDSTONE, low: B.SANDSTONE };
    for (const s of [-1, 1]) { diaIsle(g, L, M + s * 30, M, 3, 1, 5, sand, rnd); palm(g, M + s * 32, M + 2, 4); }
    const shape: Shape = { reach, hu: 7, hv: 7, mid: { x: SX, z: SZ } };
    teamDirs(nTeams).forEach(([dx, dz], t) => {
        const { T, at } = teamIsle(g, t, dx, dz, shape, { hu: 7, hv: 7, cut: 0, depth: 7, pal: sand }, rnd);
        // obelisks at the back corners, lapis tiles at the front ones
        for (const s of [-1, 1]) { const [x, z] = at(6, 6 * s); column(g, x, z, 30, 3, B.CHISELED); g.set(x, 33, z, B.GOLDB, true); }
        for (const s of [-1, 1]) for (const [a, l] of [[-6, 5], [-6, 6], [-5, 5], [-5, 6]] as const) { const [x, z] = at(a, l * s); g.set(x, 29, z, B.LAPIS, true); }
        L.teams.push(T);
    });
    return L;
}

/** builds the map into the grid (wiping it first) and returns its layout */
export function genMap(g: Grid, themeId: ThemeId, nTeams: number): Layout {
    g.v.fill(0);
    let seed = 777 + nTeams * 31 + themeId.length;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    switch (themeId) {
        case 'ember': return ember(g, nTeams, rnd);
        case 'citadel': return citadel(g, nTeams, rnd);
        case 'jungle': return jungle(g, nTeams, rnd);
        case 'oasis': return oasis(g, nTeams, rnd);
        default: return classic(g, THEMES[themeId], nTeams, rnd);
    }
}

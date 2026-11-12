// The maps: four (or two) team islands, four diamond islands on the diagonals and a big middle with the
// emeralds. Three themes share one layout. Built straight into the grid; the layout says where the beds,
// spawns, generators and shopkeepers are. The same theme and team count always give the same map.

import { B, Y0 } from './constants';
import { Grid, idx } from './grid';

export interface Light {
    top: string; bot: string; gnd: string; fog: string; near: number; far: number;
    sun: string; sunInt: number; elev: number; az: number; hemiSky: string; hemiGnd: string; hemi: number;
    exposure: number; bloom: readonly [number, number] | null;
}
export interface Theme { n: string; top: number; mid: number; low: number; leaf: number | null; rock: number; light: Light }

export type ThemeId = 'meadow' | 'frost' | 'mesa';
export const THEME_IDS: readonly ThemeId[] = ['meadow', 'frost', 'mesa'];
export const THEMES: Record<ThemeId, Theme> = {
    meadow: { n: 'Sky Meadow', top: B.GRASS, mid: B.DIRT, low: B.STONE, leaf: B.LEAVES, rock: B.STONE,
        light: { top: '#3a8ef0', bot: '#cfe8ff', gnd: '#6aa7e8', fog: '#bfdcf7', near: 260, far: 1100, sun: '#fff6e0', sunInt: 2.5, elev: 0.95, az: 0.7, hemiSky: '#e8f4ff', hemiGnd: '#5d7f4a', hemi: 1.1, exposure: 1.0, bloom: null } },
    frost: { n: 'Frost Isles', top: B.SNOW, mid: B.DIRT, low: B.STONE, leaf: B.PINE, rock: B.ICE,
        light: { top: '#5f8fd8', bot: '#eaf3ff', gnd: '#c8d6e5', fog: '#dce9f7', near: 240, far: 1000, sun: '#ffffff', sunInt: 2.2, elev: 0.7, az: 2.2, hemiSky: '#f2f8ff', hemiGnd: '#8fa3b8', hemi: 1.15, exposure: 1.0, bloom: null } },
    mesa: { n: 'Sunset Mesa', top: B.SAND, mid: B.SANDSTONE, low: B.CLAY, leaf: null, rock: B.CLAY,
        light: { top: '#5b6fc8', bot: '#ffcf9e', gnd: '#c07a4a', fog: '#f4c9a0', near: 240, far: 1050, sun: '#ffcf96', sunInt: 2.7, elev: 0.42, az: -0.8, hemiSky: '#ffe2c4', hemiGnd: '#8a4a26', hemi: 0.95, exposure: 1.05, bloom: [0.25, 0.8] } },
};
export const isTheme = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v);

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
}
export interface GenLayout { kind: 'dia' | 'em'; x: number; y: number; z: number }
export interface Layout { teams: TeamLayout[]; gens: GenLayout[] }

export const teamDirs = (n: number): [number, number][] => n === 2 ? [[0, 1], [0, -1]] : [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** a slab of island: top layer, two layers of filler, then a rocky underside that narrows as it goes down */
function island(g: Grid, x0: number, z0: number, x1: number, z1: number, depth: number, th: Theme, rnd: () => number): void {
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

function tree(g: Grid, x: number, z: number, th: Theme, rnd: () => number): void {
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

/** builds the map into the grid (wiping it first) and returns its layout */
export function genMap(g: Grid, themeId: ThemeId, nTeams: number): Layout {
    const th = THEMES[themeId]; g.v.fill(0);
    let seed = 777 + nTeams * 31 + themeId.length;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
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
    teamDirs(nTeams).forEach(([dx, dz], t) => {
        const cx = M + dx * TEAM_R, cz = M + dz * TEAM_R, lx = dz, lz = -dx;   // lateral axis
        const hu = 7, hv = 6;
        const x0 = cx - Math.abs(dx) * hu - Math.abs(lx) * hv, x1 = cx + Math.abs(dx) * hu + Math.abs(lx) * hv;
        const z0 = cz - Math.abs(dz) * hu - Math.abs(lz) * hv, z1 = cz + Math.abs(dz) * hu + Math.abs(lz) * hv;
        island(g, x0, z0, x1, z1, 8, th, rnd);
        // a team-coloured rim
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if ((x === x0 || x === x1 || z === z0 || z === z1) && g.get(x, 29, z)) g.set(x, 29, z, B.RIM + t, true);
        const gx = cx + dx * 5, gz = cz + dz * 5;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) g.set(gx + a, 29, gz + b, B.METAL, true);
        const b1 = [cx - dx * 4, cz - dz * 4] as const, b2 = [cx - dx * 5, cz - dz * 5] as const;
        g.set(b1[0], Y0, b1[1], B.BED + t, true); g.set(b2[0], Y0, b2[1], B.BED + t, true);
        L.teams.push({
            t, dir: { x: dx, z: dz }, lat: { x: lx, z: lz }, center: { x: cx + 0.5, z: cz + 0.5 },
            bed: [idx(b1[0], Y0, b1[1]), idx(b2[0], Y0, b2[1])],
            bedPos: { x: (b1[0] + b2[0]) / 2 + 0.5, y: Y0, z: (b1[1] + b2[1]) / 2 + 0.5 },
            spawn: { x: cx + dx * 1 + 0.5, y: Y0, z: cz + dz * 1 + 0.5, yaw: Math.atan2(-dx, -dz) },
            gen: { x: gx + 0.5, y: Y0, z: gz + 0.5 },
            shop: { x: cx + dx * 2 - lx * 5 + 0.5, y: Y0, z: cz + dz * 2 - lz * 5 + 0.5 },
            upg: { x: cx + dx * 2 + lx * 5 + 0.5, y: Y0, z: cz + dz * 2 + lz * 5 + 0.5 },
            edge: { x: cx - dx * 7 + 0.5, z: cz - dz * 7 + 0.5 },
        });
    });
    return L;
}

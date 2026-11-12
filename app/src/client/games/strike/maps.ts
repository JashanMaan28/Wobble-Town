// The two maps as plain data, and the bots' navigation graphs. No meshes here (mapbuild.ts makes those).
//
// Ridgepoint is a two-site map built from a grid of 8-stud cells (mapgen2.py checked its sight lines):
//   # wall  . floor  A/B site  d/a defender/attacker spawn  -/= spawn barriers  c low crate  k tall crate
// Sandstone is the old Laser Arena's walled desert town (deathmatch only). Both are centred on the origin.

import * as THREE from 'three';
import type { World } from '../../engine/world';
import type { MapId } from './info';

const V = THREE.Vector3;

export const TCS = 8;
export const TMAP: readonly string[] = [
    '################################',
    '#AAAAcAAAA##dddddddd##BBBBBBBBB#',
    '#AAAAAAAcA##dddddddd##BBBBBBBcB#',
    '#AAkAAAAAA##--------##BBBBcBBBB#',
    '#AAAAAAAAA............BBBBBBBBB#',
    '#AAAAAAAAA#...########BcBBBBBBB#',
    '#AAAAAcAAA#...########BBBBBBkBB#',
    '#AAAAAAAAA#.c.########BBBBBBBBB#',
    '#AcAAAAAAA....##......BBcBBBBBB#',
    '#AAAAAAAAA.........c..BBBBBBBBB#',
    '###....#####........#####....###',
    '###....#####......c.#####....###',
    '###....#####...kk...#####....###',
    '###....#####........#####..c.###',
    '###.c..#####.c......#####....###',
    '###....#####........#####....###',
    '###....##########...#####....###',
    '###....##########...#####....###',
    '###......c...................###',
    '###...................c......###',
    '############========############',
    '##########aaaaaaaaaaaa##########',
    '##########aaaaaaaaaaaa##########',
    '##########aaaaaaaaaaaa##########',
    '##########aaaaaaaaaaaa##########',
    '################################',
];
export const TW = 32, TH = 26;
/** the wall height on Ridgepoint */
export const WALL_H = 16;

export const tCell = (cx: number, cy: number): string => (cy >= 0 && cy < TH && cx >= 0 && cx < TW) ? TMAP[cy]![cx]! : '#';
/** the middle of a cell, in the world */
export const cellWorld = (cx: number, cy: number): THREE.Vector3 => new V((cx - TW / 2 + 0.5) * TCS, 0, (cy - TH / 2 + 0.5) * TCS);
export const cellOf = (x: number, z: number): [number, number] => [Math.floor(x / TCS + TW / 2), Math.floor(z / TCS + TH / 2)];

/** the site a point is on (Ridgepoint only) */
export function siteAt(map: MapId, x: number, z: number): 'A' | 'B' | null {
    if (map !== 'ridge') return null;
    const [cx, cy] = cellOf(x, z), c = tCell(cx, cy);
    return c === 'A' || c === 'B' ? c : null;
}

/** crates inside a site get the site's floor: look at the neighbours */
export function cellInSite(cx: number, cy: number): 'A' | 'B' | null {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const c = tCell(cx + dx, cy + dy); if (c === 'A' || c === 'B') return c; }
    return null;
}

export interface Bounds { name: string; x0: number; z0: number; x1: number; z1: number }
export const BOUNDS: Record<MapId, Bounds> = {
    ridge: { name: 'Ridgepoint', x0: -TW * TCS / 2, z0: -TH * TCS / 2, x1: TW * TCS / 2, z1: TH * TCS / 2 },
    sand: { name: 'Sandstone', x0: -86, z0: -86, x1: 86, z1: 86 },
};

/** a spawn barrier: the row of cells it spans (it drops when the buy phase ends) */
export interface BarrierSpec { x0: number; x1: number; z: number; side: 'atk' | 'def' }
export function barrierSpecs(): BarrierSpec[] {
    const out: BarrierSpec[] = [];
    for (const ch of ['=', '-']) {
        let a = -1, b = -1, row = -1;
        for (let cy = 0; cy < TH; cy++) for (let cx = 0; cx < TW; cx++) if (TMAP[cy]![cx] === ch) { if (a < 0) a = cx; b = cx; row = cy; }
        const x0 = BOUNDS.ridge.x0, z0 = BOUNDS.ridge.z0;
        out.push({ x0: x0 + a * TCS, x1: x0 + (b + 1) * TCS, z: z0 + row * TCS + TCS / 2, side: ch === '=' ? 'atk' : 'def' });
    }
    return out;
}

// ---------- navigation ----------
export interface NavNode { p: THREE.Vector3; n: number[]; i: number; j: number; c?: string; ok: boolean }

/** Ridgepoint: one node per open cell, joined to its eight neighbours (no cutting corners) */
export function buildRidgeNav(): NavNode[] {
    const N: NavNode[] = [], idx = new Map<string, number>(), open = (cx: number, cy: number) => !'#ck'.includes(tCell(cx, cy));
    for (let cy = 0; cy < TH; cy++) for (let cx = 0; cx < TW; cx++) if (open(cx, cy)) { idx.set(cx + ',' + cy, N.length); N.push({ p: cellWorld(cx, cy), n: [], i: cx, j: cy, c: TMAP[cy]![cx], ok: true }); }
    for (const nd of N) for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        if (!open(nd.i + dx, nd.j + dy)) continue;
        if (dx && dy && (!open(nd.i + dx, nd.j) || !open(nd.i, nd.j + dy))) continue;
        nd.n.push(idx.get((nd.i + dx) + ',' + (nd.j + dy))!);
    }
    return N;
}

/** Sandstone: a node every 6 studs over the open ground, joined where nothing is in the way; only the biggest connected part counts */
export function buildSandNav(world: World): NavNode[] {
    const N: NavNode[] = [], idx = new Map<string, number>(), STEPN = 6, QL: import('../../engine/world').Solid[] = [];
    const free = (x: number, z: number) => { world.query(x - 1.3, z - 1.3, x + 1.3, z + 1.3, QL); return !QL.some((s) => s.y1 > 0.6 && s.y0 < 5 && x + 1.3 > s.x0 && x - 1.3 < s.x1 && z + 1.3 > s.z0 && z - 1.3 < s.z1); };
    for (let i = -13; i <= 13; i++) for (let j = -13; j <= 13; j++) {
        const x = i * STEPN, z = j * STEPN;
        if (!free(x, z)) continue;
        idx.set(i + ',' + j, N.length); N.push({ p: new V(x, 0, z), n: [], i, j, ok: true });
    }
    const clear = (a: THREE.Vector3, b: THREE.Vector3) => {
        const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
        for (const h of [1, 3.5]) if (world.rayCast(a.x, h, a.z, dx / L, 0, dz / L, L) < L - 0.05) return false;
        return true;
    };
    N.forEach((nd, ni) => {
        for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
            const k = idx.get((nd.i + di) + ',' + (nd.j + dj)); if (k === undefined) continue;
            if (clear(nd.p, N[k]!.p)) { nd.n.push(k); N[k]!.n.push(ni); }
        }
    });
    const comp = new Array<number>(N.length).fill(-1); let best = -1, bestN = 0;
    for (let s = 0; s < N.length; s++) {
        if (comp[s]! >= 0) continue;
        const q = [s]; comp[s] = s; let c = 0;
        while (q.length) { const u = q.pop()!; c++; for (const v of N[u]!.n) if (comp[v]! < 0) { comp[v] = s; q.push(v); } }
        if (c > bestN) { bestN = c; best = s; }
    }
    N.forEach((nd, i) => { nd.ok = comp[i] === best; });
    return N;
}

export function nearestNode(nav: readonly NavNode[], p: { x: number; z: number }): number {
    let b = -1, bd = 1e9;
    nav.forEach((n, i) => { if (!n.ok) return; const d = (n.p.x - p.x) ** 2 + (n.p.z - p.z) ** 2; if (d < bd) { bd = d; b = i; } });
    return b;
}

/** breadth-first path from node a to node b (node indices), or [] */
export function navPath(nav: readonly NavNode[], a: number, b: number): number[] {
    if (a < 0 || b < 0) return [];
    const prev = new Map<number, number>([[a, -1]]), q = [a];
    let h = 0;
    while (h < q.length) { const u = q[h++]!; if (u === b) break; for (const v of nav[u]!.n) if (!prev.has(v)) { prev.set(v, u); q.push(v); } }
    if (!prev.has(b)) return [];
    const out: number[] = [];
    for (let u = b; u !== -1; u = prev.get(u)!) out.unshift(u);
    return out;
}

// ---------- where defenders hold and attackers go (grid cells on Ridgepoint) ----------
export interface Hold { c: [number, number]; w: [number, number] }
export const HOLDS: Record<'A' | 'B' | 'M', Hold[]> = {
    A: [{ c: [5, 6], w: [5, 10] }, { c: [8, 7], w: [10.5, 8.5] }, { c: [2, 4], w: [5, 10] }],
    B: [{ c: [26, 6], w: [26.5, 10] }, { c: [23, 7], w: [21, 9] }, { c: [29, 4], w: [26.5, 10] }],
    M: [{ c: [12, 6], w: [12.5, 11] }, { c: [13, 4], w: [12, 9] }],
};
export const PLANT: Record<'A' | 'B', [number, number][]> = { A: [[4, 4], [6, 3], [3, 6]], B: [[26, 4], [27, 5], [24, 3]] };
export const ENTRY: Record<'A' | 'B', [number, number][]> = { A: [[5, 11], [11, 10]], B: [[26, 11], [18, 10]] };
/** the order defenders are sent to their holds */
export const HOLD_ORDER: Hold[] = [HOLDS.A[0]!, HOLDS.B[0]!, HOLDS.M[0]!, HOLDS.A[1]!, HOLDS.B[1]!, HOLDS.A[2]!, HOLDS.B[2]!, HOLDS.M[1]!];

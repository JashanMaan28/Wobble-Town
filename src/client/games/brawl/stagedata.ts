// The stages as the fighters feel them: the platforms you stand on, where people spawn, and how far out the
// blast zone is. No meshes here (stages.ts draws them). The stage centre is the origin; Big maps are the same
// stages stretched sideways by 1.55.

import { BSIZE } from './rules';
import type { Size, StageId } from './info';

/** a platform: a cylinder (x, z, r) or a box (x0..x1, z0..z1); thin ones can be jumped up through */
export interface Plat {
    cyl?: boolean;
    x: number; z: number; r: number;
    x0: number; x1: number; z0: number; z1: number;
    top: number; bot: number;
    thin?: boolean;
}

export interface StageData {
    id: StageId;
    plats: Plat[];
    spawns: [number, number][];
    /** how far the main platform reaches (the blast zone is 150 past it) */
    R: number;
    /** how much it was stretched (1 or 1.55) */
    k: number;
}

const cyl = (x: number, z: number, r: number, top: number, bot: number, thin = false): Plat => ({ cyl: true, x, z, r, x0: 0, x1: 0, z0: 0, z1: 0, top, bot, thin });
const box = (x0: number, x1: number, z0: number, z1: number, top: number, bot: number, thin = false): Plat => ({ x: 0, z: 0, r: 0, x0, x1, z0, z1, top, bot, thin });

function base(id: StageId): Omit<StageData, 'k'> {
    switch (id) {
        case 'temple': {
            const plats = [cyl(0, 0, 36, 0, -8)];
            for (const [x, z, w, d, y] of [[-21, 0, 13, 10, 12], [21, 0, 13, 10, 12], [0, 0, 12, 8, 21]]) plats.push(box(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y, y - 1.4, true));
            return { id, plats, spawns: [[-16, 0], [16, 0], [0, -16], [0, 16], [-11, 11], [11, -11]], R: 36 };
        }
        case 'twin':
            return {
                id,
                plats: [box(-46, -10, -18, 18, 0, -8), box(10, 46, -18, 18, 0, -8), box(-10, 10, -4, 4, 0, -2), box(-7, 7, -5, 5, 14, 12.6, true)],
                spawns: [[-36, -8], [36, 8], [-24, 8], [24, -8], [-36, 10], [36, -10]], R: 46,
            };
        case 'roof':
            return {
                id,
                plats: [box(-36, 36, -28, 28, 0, -220), box(-23.5, -16.5, -17.5, -12.5, 4, 0), box(18.5, 25.5, 11.5, 16.5, 4, 0), cyl(22, -15, 9, 10, 9.2, true)],
                spawns: [[-22, 4], [22, -2], [0, -14], [0, 14], [-10, 20], [10, -20]], R: 36,
            };
    }
}

export function stageData(id: StageId, size: Size): StageData {
    const k = BSIZE[size] || 1, S = base(id);
    return {
        id, k, R: S.R * k,
        plats: S.plats.map((P) => P.cyl ? { ...P, x: P.x * k, z: P.z * k, r: P.r * k } : { ...P, x0: P.x0 * k, x1: P.x1 * k, z0: P.z0 * k, z1: P.z1 * k }),
        spawns: S.spawns.map(([x, z]) => [x * k, z * k] as [number, number]),
    };
}

/** (x, z) is over the platform, `pad` studs past its edge counting */
export const inPlat = (P: Plat, x: number, z: number, pad: number): boolean => P.cyl ? Math.hypot(x - P.x, z - P.z) <= P.r + pad : (x >= P.x0 - pad && x <= P.x1 + pad && z >= P.z0 - pad && z <= P.z1 + pad);

/** the highest platform under a point (its top no more than 2 above it) */
export function platUnder(S: StageData, x: number, y: number, z: number): Plat | null {
    let best: Plat | null = null;
    for (const P of S.plats) if (inPlat(P, x, z, 0) && P.top <= y + 2 && (!best || P.top > best.top)) best = P;
    return best;
}

/** how far inside the edge (negative: past it) */
export const edgeDist = (P: Plat, x: number, z: number): number => P.cyl ? P.r - Math.hypot(x - P.x, z - P.z) : Math.min(x - P.x0, P.x1 - x, z - P.z0, P.z1 - z);

/** where's solid ground for a bot to aim for: the platform that's closest, counting climbing as dearer, thin ones last */
export function home(S: StageData, x: number, y: number, z: number): { P: Plat; cx: number; cz: number; hd: number } | null {
    let best: { P: Plat; cx: number; cz: number; hd: number } | null = null, bs = 1e9;
    for (const P of S.plats) {
        const cx = P.cyl ? P.x : (P.x0 + P.x1) / 2, cz = P.cyl ? P.z : (P.z0 + P.z1) / 2;
        const hd = P.cyl ? Math.max(0, Math.hypot(x - P.x, z - P.z) - P.r) : Math.hypot(Math.max(P.x0 - x, 0, x - P.x1), Math.max(P.z0 - z, 0, z - P.z1));
        const s = hd + Math.max(0, P.top - y) * 2.2 + (P.thin ? 8 : 0);
        if (s < bs) { bs = s; best = { P, cx, cz, hd }; }
    }
    return best;
}

/** where a team fighter starts: their team's side, the k-th of their team */
export function teamSpawn(S: StageData, team: number, k: number): [number, number] {
    const side = team === 0 ? -1 : 1;
    return S.id === 'twin' ? [side * (24 + k * 6) * S.k, (k - 1) * 9 * S.k] : [side * (14 + (k % 2) * 6) * S.k, (k - 1) * 10 * S.k];
}

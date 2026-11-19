// The maps as plain data: low-poly islands, mesas or mountains over a huge floor, clouds and rings. The ground's
// height is a list of shapes (cones and flat-topped mesas). Generated from a fixed seed per map, drawing the random
// numbers in exactly the old game's order, so every map comes out where it always was. No three.js here:
// mapbuild.ts turns this into meshes, and the rules ask height() what's under a plane.

import { seededRng } from '../../engine/math';
import { WG_MAPS, WG_R } from './constants';
import type { MapId } from './info';

export interface Shape { k: 'cone' | 'mesa'; x: number; z: number; r: number; h: number; y0: number }
/** something to draw: a cone, a mesa (a slightly tapered cylinder), a rock, a snow cap, the lava pool */
export interface Piece { g: 'cone' | 'mesa' | 'rock' | 'disc'; x: number; y: number; z: number; r: number; h: number; seg: number; rot: number; color: string; lava?: boolean; deco?: boolean }
export interface RingSpot { x: number; y: number; z: number; rot: number; kind: 'boost' | 'fix' }
export interface CloudSpot { x: number; y: number; z: number; v: number; blobs: { r: number; x: number; y: number; z: number }[] }

export interface MapData {
    id: MapId;
    shapes: Shape[];
    pieces: Piece[];
    rings: RingSpot[];
    clouds: CloudSpot[];
    ground: string;
    /** the ground's height under (x, z) */
    height(x: number, z: number): number;
}

const CELL = 200;

export function buildMapData(id: MapId): MapData {
    const R = seededRng(id === 'isles' ? 101 : id === 'canyon' ? 202 : 303), rr = (a: number, b: number) => a + R() * (b - a);
    const shapes: Shape[] = [], pieces: Piece[] = [], rings: RingSpot[] = [], clouds: CloudSpot[] = [];
    const cone = (x: number, z: number, r: number, h: number, color: string, y0 = 0, seg = 8) => {
        pieces.push({ g: 'cone', x, y: y0 + h / 2, z, r, h, seg, rot: R() * 6, color });
        shapes.push({ k: 'cone', x, z, r, h, y0 });
    };
    const mesa = (x: number, z: number, r: number, h: number, color: string, y0 = 0, seg = 9) => {
        pieces.push({ g: 'mesa', x, y: y0 + h / 2, z, r, h, seg, rot: R() * 6, color });
        shapes.push({ k: 'mesa', x, z, r, h, y0 });
    };
    const spot = (minD = 250): [number, number] => { const a = R() * Math.PI * 2, d = rr(minD, WG_R * 0.95); return [Math.cos(a) * d, Math.sin(a) * d]; };
    if (id === 'isles') {
        // a volcano in the middle, islands all around
        cone(0, 0, 420, 520, '#5b4a42'); cone(0, 0, 150, 560, '#3a2f2a', 0, 9);
        pieces.push({ g: 'disc', x: 0, y: 520, z: 0, r: 70, h: 4, seg: 16, rot: 0, color: '#ff5a1a', lava: true });
        for (let i = 0; i < 34; i++) {
            const [x, z] = spot(520), r = rr(70, 190);
            mesa(x, z, r, 7, '#f0d79a', 0, 12);
            for (let k = 0, n = 1 + ((R() * 3) | 0); k < n; k++) {
                const cx = x + rr(-r, r) * 0.5, cz = z + rr(-r, r) * 0.5, cr = rr(r * 0.45, r * 0.8), ch = rr(70, 330), col = R() < 0.5 ? '#4f9d4a' : '#3d8a46';
                cone(cx, cz, cr, ch, col, 6);
            }
            if (R() < 0.5) for (let k = 0; k < 5; k++) { const tx = x + rr(-r, r) * 0.6, tz = z + rr(-r, r) * 0.6; pieces.push({ g: 'cone', x: tx, y: 7 + 13, z: tz, r: 9, h: 26, seg: 6, rot: 0, color: '#2d6a4f', deco: true }); }
        }
        for (let i = 0; i < 10; i++) { const [x, z] = spot(400); const r = rr(18, 34), h = rr(180, 420); mesa(x, z, r, h, '#7a6a5a', 0, 7); }   // sea stacks to weave through
    } else if (id === 'canyon') {
        const bands = ['#c4562b', '#d9733a', '#b8452a', '#e08a4c'];
        for (let i = 0; i < 70; i++) { const [x, z] = spot(180), r = rr(50, 170), h = rr(90, 300); mesa(x, z, r, h, bands[i % 4]!); mesa(x, z, r * 0.94, 12, '#f2c38f', h - 6); }
        // two long ridges with a canyon to fly down
        for (const side of [-1, 1]) for (let k = -14; k <= 14; k++) { const x = side * 230 + rr(-30, 30), r = rr(90, 130), h = rr(220, 340); mesa(x, k * 120, r, h, bands[(k + 20) % 4]!); }
        for (let i = 0; i < 16; i++) { const [x, z] = spot(300); const r = rr(14, 26), h = rr(240, 460); mesa(x, z, r, h, '#a34224', 0, 6); }   // hoodoos
        for (let i = 0; i < 40; i++) { const [x, z] = spot(100); pieces.push({ g: 'rock', x, y: 6, z, r: rr(8, 20), h: 0, seg: 0, rot: 0, color: '#9c5a3c', deco: true }); }
    } else {
        for (let i = 0; i < 46; i++) {
            const [x, z] = spot(260), r = rr(170, 420), h = rr(320, 900);
            cone(x, z, r, h, '#7d8794', 0, 7);
            pieces.push({ g: 'cone', x, y: h * 0.81, z, r: r * 0.38, h: h * 0.38, seg: 7, rot: 0, color: '#ffffff' });
        }
        cone(0, 0, 360, 1100, '#6b7684', 0, 8);
        pieces.push({ g: 'cone', x: 0, y: 885, z: 0, r: 140, h: 430, seg: 8, rot: 0, color: '#ffffff' });
        for (let i = 0; i < 18; i++) { const [x, z] = spot(300); const r = rr(12, 22), h = rr(200, 420); mesa(x, z, r, h, '#a8d8ff', 0, 6); }   // ice spires
    }
    // clouds
    for (let i = 0; i < 46; i++) {
        const [x, z] = spot(0), y = rr(420, 1050), blobs: CloudSpot['blobs'] = [];
        for (let k = 0; k < 6; k++) { const r = rr(30, 70), bx = rr(-80, 80), by = rr(-15, 20), bz = rr(-40, 40); blobs.push({ r, x: bx, y: by, z: bz }); }
        clouds.push({ x, y, z, blobs, v: rr(4, 10) });
    }
    // the ground lookup: shapes sorted into a grid so height() only checks the few nearby
    const grid = new Map<number, Shape[]>(), key = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);
    for (const s of shapes) {
        for (let cx = Math.floor((s.x - s.r) / CELL); cx <= Math.floor((s.x + s.r) / CELL); cx++) for (let cz = Math.floor((s.z - s.r) / CELL); cz <= Math.floor((s.z + s.r) / CELL); cz++) {
            const k = key(cx, cz); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(s);
        }
    }
    const height = (x: number, z: number): number => {
        const l = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
        return l ? heightOf(l, x, z) : 0;
    };
    // rings: boost (blue) and repair (green), each rebuilt a few seconds after someone uses it
    for (let i = 0; i < 16; i++) {
        const [x, z] = spot(300), y = height(x, z) + rr(110, 360), kind = i % 3 === 2 ? 'fix' as const : 'boost' as const;
        rings.push({ x, y, z, kind, rot: R() * Math.PI });
    }
    return { id, shapes, pieces, rings, clouds, ground: WG_MAPS[id].ground, height };
}

/** the old game's height: the highest shape over (x, z), or 0 (the floor / the sea) */
export function heightOf(shapes: readonly Shape[], x: number, z: number): number {
    let h = 0;
    for (const s of shapes) {
        const dx = x - s.x, dz = z - s.z; if (Math.abs(dx) > s.r || Math.abs(dz) > s.r) continue;
        const d = Math.hypot(dx, dz); if (d >= s.r) continue;
        const v = s.k === 'cone' ? s.y0 + s.h * (1 - d / s.r) : s.y0 + s.h;
        if (v > h) h = v;
    }
    return h;
}

const cache = new Map<MapId, MapData>();
/** a map's data (made once; it never changes) */
export function getMap(id: MapId): MapData {
    let m = cache.get(id);
    if (!m) cache.set(id, m = buildMapData(id));
    return m;
}

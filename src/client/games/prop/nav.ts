// How the bots find their way round a map: a walkable grid (floors, stairs, mezzanines, decks; each cell can have a
// few floors), A* over it, and straightening the path where a straight line is walkable.
// Built from the collision world the first time a screen runs bots (the sim, or whoever takes over). Ported from the
// old game.

import { STEP } from '../../engine/constants';
import type { Solid, World } from '../../engine/world';

export interface NavNode { x: number; y: number; z: number; n: number[] }
export interface P3 { x: number; y: number; z: number }

export class Nav {
    readonly C = 1.5;
    readonly X0: number;
    readonly Z0: number;
    readonly nodes: NavNode[] = [];
    /** grid cell -> the nodes in it (one per floor) */
    readonly col = new Map<number, number[]>();
    /** connected part of each node, so "can I get there?" is a lookup */
    comp: Int32Array = new Int32Array(0);
    private stamp = 0;
    private g: Float32Array = new Float32Array(0);
    private from: Int32Array = new Int32Array(0);
    private seen: Int32Array = new Int32Array(0);
    private closed: Int32Array = new Int32Array(0);

    /**
     * `door` is the seekers' shutter: the grid is planned with it open. `area` is the map's edges, `top` the highest
     * floor to look for (the depot's: its whole floor, and its mezzanine at 12)
     */
    constructor(world: World, door: Solid, area: { x0: number; x1: number; z0: number; z1: number } = { x0: -90, x1: 150, z0: -70, z1: 70 }, top = 13) {
        this.X0 = Math.floor(area.x0); this.Z0 = Math.floor(area.z0);
        const C = this.C, NX = Math.ceil((area.x1 - this.X0) / C), NZ = Math.ceil((area.z1 - this.Z0) / C), nodes = this.nodes, col = this.col, out: Solid[] = [];
        const y0 = door.y0, y1 = door.y1; door.y0 = 60; door.y1 = 61;
        for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
            const x = this.X0 + (i + 0.5) * C, z = this.Z0 + (j + 0.5) * C;
            world.query(x - 0.9, z - 0.9, x + 0.9, z + 0.9, out);
            const cands = [0], hs: number[] = [];
            for (const s of out) if (s.tag !== 'prop' && s.y1 >= 0.4 && s.y1 <= top && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) cands.push(s.y1);
            for (const h of cands) {
                if (hs.some((v) => Math.abs(v - h) < 0.3)) continue;
                let ok = true;
                // room to stand: nothing in the way from knee height to the head (a ledge low enough to step onto, like the
                // next stair, doesn't count)
                for (const s of out) { if (x + 0.85 <= s.x0 || x - 0.85 >= s.x1 || z + 0.85 <= s.z0 || z - 0.85 >= s.z1) continue; if (s.y0 < h + 4.8 && s.y1 > h + STEP + 0.05) { ok = false; break; } }
                if (ok) hs.push(h);
            }
            if (hs.length) col.set(i * 1000 + j, hs.map((h) => { nodes.push({ x, y: h, z, n: [] }); return nodes.length - 1; }));
        }
        door.y0 = y0; door.y1 = y1;
        const near = (l: number[] | undefined, y: number) => !!l && l.some((c) => Math.abs(nodes[c]!.y - y) <= 1.3);
        for (const [k, list] of col) {
            const i = Math.floor(k / 1000), j = k % 1000;
            for (const a of list) {
                const A = nodes[a]!;
                for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
                    if (!di && !dj) continue;
                    const l2 = col.get((i + di) * 1000 + j + dj); if (!l2) continue;
                    if (di && dj && !(near(col.get((i + di) * 1000 + j), A.y) && near(col.get(i * 1000 + j + dj), A.y))) continue;
                    for (const b of l2) if (Math.abs(nodes[b]!.y - A.y) <= 1.3) A.n.push(b);
                }
            }
        }
        const comp = new Int32Array(nodes.length).fill(-1);
        let nc = 0;
        for (let s0 = 0; s0 < nodes.length; s0++) {
            if (comp[s0]! >= 0) continue;
            const st = [s0]; comp[s0] = nc;
            while (st.length) { const u = st.pop()!; for (const v of nodes[u]!.n) if (comp[v]! < 0) { comp[v] = nc; st.push(v); } }
            nc++;
        }
        this.comp = comp;
        const N = nodes.length;
        this.g = new Float32Array(N); this.from = new Int32Array(N); this.seen = new Int32Array(N); this.closed = new Int32Array(N);
    }

    /**
     * the node nearest p within maxR cells (only in connected part `comp` if given), or -1. A node on p's own floor
     * wins over one right above or below it (another storey).
     */
    nodeAt(p: P3, maxR = 4, comp = -1): number {
        const i = Math.floor((p.x - this.X0) / this.C), j = Math.floor((p.z - this.Z0) / this.C);
        let best = -1, bd = 1e9;
        for (let r = 0; r <= maxR && (best < 0 || Math.abs(this.nodes[best]!.y - p.y) > 1.5); r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
            if (Math.max(Math.abs(di), Math.abs(dj)) !== r || i + di < 0 || j + dj < 0 || j + dj >= 1000) continue;
            const l = this.col.get((i + di) * 1000 + j + dj); if (!l) continue;
            for (const a of l) {
                if (comp >= 0 && this.comp[a] !== comp) continue;
                const n = this.nodes[a]!, d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2 + ((n.y - p.y) * 3) ** 2;
                if (d < bd) { bd = d; best = a; }
            }
        }
        return best;
    }

    /** A* from node a to node b: the nodes on the way, or null */
    path(a: number, b: number): number[] | null {
        const nodes = this.nodes;
        if (a < 0 || b < 0) return null;
        if (a === b) return [a];
        const { g, from, seen, closed } = this, stamp = ++this.stamp, B = nodes[b]!;
        const hf = (n: NavNode) => Math.hypot(n.x - B.x, n.z - B.z) + Math.abs(n.y - B.y) * 2;
        const heap: [number, number][] = [];
        const push = (f: number, v: number) => { heap.push([f, v]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; } };
        const pop = () => {
            const top = heap[0]!, last = heap.pop()!;
            if (heap.length) {
                heap[0] = last; let i = 0;
                for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l; if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i]!, heap[m]!]; i = m; }
            }
            return top;
        };
        seen[a] = stamp; g[a] = 0; from[a] = -1; push(hf(nodes[a]!), a);
        let it = 0;
        while (heap.length && it++ < 30000) {
            const u = pop()[1];
            if (u === b) { const p: number[] = []; for (let v = b; v >= 0; v = from[v]!) p.push(v); return p.reverse(); }
            if (closed[u] === stamp) continue; closed[u] = stamp;
            const U = nodes[u]!;
            for (const v of U.n) {
                const V = nodes[v]!, ng = g[u]! + Math.hypot(V.x - U.x, V.z - U.z) + Math.abs(V.y - U.y);
                if (seen[v] !== stamp || ng < g[v]!) { seen[v] = stamp; g[v] = ng; from[v] = u; push(ng + hf(V), v); }
            }
        }
        return null;
    }

    /** a straight walkable line on the grid (the same floor all the way)? */
    clearLine(a: P3, b: P3): boolean {
        const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / 0.7);
        for (let k = 1; k < n; k++) {
            const t = k / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
            const l = this.col.get(Math.floor((x - this.X0) / this.C) * 1000 + Math.floor((z - this.Z0) / this.C));
            if (!l || !l.some((c) => Math.abs(this.nodes[c]!.y - y) <= 1.0)) return false;
        }
        return true;
    }

    /** cut corners where a straight line is walkable */
    smooth(pts: P3[]): P3[] {
        const out = [pts[0]!]; let k = 0;
        while (k < pts.length - 1) { let j = Math.min(pts.length - 1, k + 10); while (j > k + 1 && !this.clearLine(pts[k]!, pts[j]!)) j--; out.push(pts[j]!); k = j; }
        return out;
    }
}

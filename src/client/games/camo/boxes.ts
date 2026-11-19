// Every coloured box of the map is also kept here, so the eyedropper, the seekers' clicks and the bots can find
// the colour of whatever a ray hits. Boxes are in world coordinates, hashed into an 8-stud grid. No three.js.

export interface CBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; hex: string; s: number }
export interface RayHit { hex: string; t: number; /** the axis of the face it went in through: 0 x, 1 y, 2 z */ ax: number }
export interface P3 { x: number; y: number; z: number }

const CELL = 8;

export class ColorBoxes {
    readonly list: CBox[] = [];
    private grid = new Map<number, CBox[]>();
    private stamp = 0;

    add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: string): CBox {
        const b: CBox = { x0, y0, z0, x1, y1, z1, hex, s: 0 };
        this.list.push(b);
        for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
            const k = i * 4099 + j; let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(b);
        }
        return b;
    }

    /** the first coloured box along the ray from o in direction d (need not be unit), between minT and maxT */
    ray(o: P3, d: P3, maxT = 90, minT = 0): RayHit | null {
        const dx = Math.abs(d.x) < 1e-9 ? 1e-9 : d.x, dy = Math.abs(d.y) < 1e-9 ? 1e-9 : d.y, dz = Math.abs(d.z) < 1e-9 ? 1e-9 : d.z;
        const ex = o.x + dx * maxT, ez = o.z + dz * maxT, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
        const i0 = Math.floor(Math.min(o.x, ex) / CELL), i1 = Math.floor(Math.max(o.x, ex) / CELL), j0 = Math.floor(Math.min(o.z, ez) / CELL), j1 = Math.floor(Math.max(o.z, ez) / CELL);
        const st = ++this.stamp;
        let best: CBox | null = null, bt = maxT, bax = 0;
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const a = this.grid.get(i * 4099 + j); if (!a) continue;
            for (const b of a) {
                if (b.s === st) continue; b.s = st;
                let t0 = -1e9, t1 = 1e9, ax = 0, ta: number, tb: number, q: number;
                ta = (b.x0 - o.x) * ix; tb = (b.x1 - o.x) * ix; if (ta > tb) { q = ta; ta = tb; tb = q; } if (ta > t0) { t0 = ta; ax = 0; } if (tb < t1) t1 = tb;
                ta = (b.y0 - o.y) * iy; tb = (b.y1 - o.y) * iy; if (ta > tb) { q = ta; ta = tb; tb = q; } if (ta > t0) { t0 = ta; ax = 1; } if (tb < t1) t1 = tb;
                ta = (b.z0 - o.z) * iz; tb = (b.z1 - o.z) * iz; if (ta > tb) { q = ta; ta = tb; tb = q; } if (ta > t0) { t0 = ta; ax = 2; } if (tb < t1) t1 = tb;
                if (t1 < t0 || t1 < minT) continue;
                const th = t0 < minT ? minT : t0;          // a ray that starts inside a box hits it right away
                if (th < bt) { bt = th; best = b; bax = ax; }
            }
        }
        return best ? { hex: best.hex, t: bt, ax: bax } : null;
    }

    clear(): void { this.list.length = 0; this.grid.clear(); }
}

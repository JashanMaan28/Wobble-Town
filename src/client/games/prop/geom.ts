// Small pure geometry for Prop Hunt: a prop's footprint when turned, and a ray against a turned box.

export interface Dims { w: number; h: number; d: number }
export interface P3 { x: number; y: number; z: number }

/** half extents of a type's footprint turned by yaw (an axis-aligned box around the turned prop), scaled by k */
export function ext(T: Dims, yaw: number, k = 0.92): [number, number] {
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    return [(c * T.w / 2 + s * T.d / 2) * k, (s * T.w / 2 + c * T.d / 2) * k];
}

/**
 * Distance along the unit ray (o, d) to a box standing at (x, y, z) (its base), turned by yaw, half sizes hx, hz and
 * height h; -1 when it misses.
 */
export function rayObb(o: P3, d: P3, x: number, y: number, z: number, yaw: number, hx: number, h: number, hz: number): number {
    const c = Math.cos(yaw), s = Math.sin(yaw), ox = o.x - x, oy = o.y - y - h / 2, oz = o.z - z;
    const lo = [ox * c - oz * s, oy, ox * s + oz * c], ld = [d.x * c - d.z * s, d.y, d.x * s + d.z * c], he = [hx, h / 2, hz];
    let t0 = 0, t1 = 1e9;
    for (let k = 0; k < 3; k++) {
        const L = ld[k]!, O = lo[k]!, H = he[k]!;
        if (Math.abs(L) < 1e-9) { if (Math.abs(O) > H) return -1; continue; }
        let ta = (-H - O) / L, tb = (H - O) / L; if (ta > tb) { const q = ta; ta = tb; tb = q; }
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return -1;
    }
    return t0;
}

export const wrapAng = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

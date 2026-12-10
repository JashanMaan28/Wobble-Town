// The newer tracks' surroundings: the shape and colour of the ground (rolling farmland in patchwork fields, wooded
// hills with a creek, a flat city, a beach between the sea and a canyon, snowy mountains) and where their Sculta props
// go (props.ts). Placing is worked out when the track is built; the props are planted as instanced meshes when their
// files arrive. If a file can't be loaded the track simply has less scenery (trees fall back to simple cones).

import * as THREE from 'three';
import { clamp, smooth } from '../../engine/math';
import { KN, type ThemeId } from './constants';
import { loadPropSet, plant, prop, type Placing, type PropSet } from './props';
import { wrap, type Track } from './track';

const NEW_THEMES: ThemeId[] = ['farm', 'woods', 'city', 'beach', 'alpine'];
export const isNewTheme = (t: ThemeId): boolean => NEW_THEMES.includes(t);

/** gentle hills that don't depend on the track */
const roll = (x: number, z: number) => (Math.sin(x * 0.021) + Math.sin(z * 0.017 + 1.3) + Math.sin((x - z) * 0.011)) * 2.2;

/** the middle of the track (for the sea and the canyon side of Sunburn Shores) */
const centre = new Map<string, { x: number; z: number }>();
function middle(T: Track): { x: number; z: number } {
    let c = centre.get(T.id);
    if (!c) { let x = 0, z = 0; for (let i = 0; i < KN; i += 10) { x += T.p[i].x; z += T.p[i].z; } c = { x: x / (KN / 10), z: z / (KN / 10) }; centre.set(T.id, c); }
    return c;
}

/** where a creek crosses under a bridge: the point, and the track's direction there */
function creek(T: Track): { i: number; p: THREE.Vector3; t: THREE.Vector3 } | null {
    const b = T.def.bridges?.[0];
    if (!b) return null;
    const i = wrap(Math.round((b[0] + b[1]) / 2 * KN));
    return { i, p: T.p[i], t: T.t[i] };
}

/**
 * The ground's height at (x, z) for the newer themes (null for the classic ones). md, ty, ni: the distance to the
 * nearest track point, its height and its index.
 */
export function themeHeight(T: Track, theme: ThemeId, x: number, z: number, md: number, ty: number, ni: number, ext: number): number | null {
    if (!isNewTheme(theme)) return null;
    const W = T.ww[ni], far = Math.hypot(x - middle(T).x, z - middle(T).z), r = roll(x, z);
    let y: number;
    if (theme === 'farm') y = ty * (1 - smooth(W + 4, 160, md)) + r * 0.8 * smooth(30, 160, md) + smooth(ext * 0.8 + 100, ext + 340, far) * 60 - 0.4;
    else if (theme === 'woods') y = ty * (1 - smooth(W + 4, 120, md)) + (r * 2.2 + 6) * smooth(20, 140, md) + smooth(ext * 0.6 + 80, ext + 300, far) * 90 - 0.4;
    else if (theme === 'city') y = ty * (1 - smooth(W + 30, 180, md)) - 0.3;
    else if (theme === 'beach') {
        const c = middle(T), sea = smooth(c.z + 80, c.z + 260, z) * smooth(50, 170, md), cliff = (1 - smooth(c.z - 420, c.z - 160, z)) * smooth(W + 14, 100, md);
        const n = Math.sin(x * 0.013) * Math.sin(z * 0.011) * 10 + Math.sin(x * 0.031 + z * 0.02) * 4;
        y = ty * (1 - smooth(W + 6, 140, md)) + r * 0.5 * smooth(30, 120, md) - 10 * sea + (34 + n) * cliff;
    } else {
        // alpine: the mountain rises away from the road, with peaks further out
        const n = Math.sin(x * 0.009 + 0.7) * Math.sin(z * 0.008) * 30 + Math.sin(x * 0.023 - z * 0.017) * 10;
        y = ty * (1 - smooth(W + 3, 80, md)) + (ty + 14 + n * 0.5) * smooth(W + 6, 80, md) + smooth(120, 500, md) * 90 + smooth(ext * 0.7, ext + 300, far) * 120;
    }
    if (md < W + 3) y = ty - 0.6;
    const ck = creek(T);
    if (ck) {
        // a creek crosses the track at the bridge, running across it
        const along = Math.abs((x - ck.p.x) * ck.t.x + (z - ck.p.z) * ck.t.z), across = Math.abs((x - ck.p.x) * ck.t.z - (z - ck.p.z) * ck.t.x);
        if (across < 260) y = Math.min(y, lerpTo(y, ck.p.y - 8, 1 - smooth(9, 26, along)));
    }
    return y;
}
const lerpTo = (a: number, b: number, k: number) => a + (b - a) * clamp(k, 0, 1);

/** the ground's colour for the newer themes (false for the classic ones, which colour their own) */
export function themeColor(theme: ThemeId, x: number, z: number, y: number, n: number, cc: THREE.Color): boolean {
    if (!isNewTheme(theme)) return false;
    if (theme === 'farm') {
        // a patchwork of fields: wheat, green, pale green, ploughed earth
        const fx = Math.floor((x + 3000) / 110), fz = Math.floor((z * 0.9 + x * 0.25 + 3000) / 90), h = ((fx * 73856093) ^ (fz * 19349663)) >>> 0;
        const F = ['#e6c35a', '#76c043', '#9bd468', '#8a5a36', '#5aa845', '#d9b54a'];
        cc.set(F[h % F.length]);
        const stripe = Math.sin((x * 0.7 + z * 0.3) * 0.9) * 0.05; cc.offsetHSL(0, 0, stripe + (n - 0.5) * 0.05);
    } else if (theme === 'woods') { cc.setHSL(0.27 + n * 0.05, 0.45, 0.28 + n * 0.08); if (y < -3) cc.set('#6e5a3e'); }
    else if (theme === 'city') { cc.set(n > 0.5 ? '#8c8c92' : '#7d7f86'); }
    else if (theme === 'beach') {
        if (y < -1.4) cc.set('#e9d6a0');
        else if (y > 8) { const band = Math.floor((y + 50) / 6) % 3; cc.set(['#c1683c', '#d98a52', '#a9512e'][((band % 3) + 3) % 3]); }
        else cc.set('#e3c98c').offsetHSL(0, 0, (n - 0.5) * 0.06);
    } else {
        cc.set('#f1f5fa').lerp(new THREE.Color('#c6d2de'), n * 0.6);
        if (n > 0.82) cc.set('#8d939b');
    }
    return true;
}

interface Ctx {
    T: Track;
    theme: ThemeId;
    group: THREE.Group;
    lite: boolean;
    heightAt: (x: number, z: number) => [number, number];
    nearInfo: (x: number, z: number) => [number, number, number];
    /** the terrain's size (metres across) */
    extent: number;
}

/** the props each theme uses, by set */
const SETS: Record<string, PropSet[]> = { farm: ['common', 'farm'], woods: ['common', 'woods'], city: ['common', 'city'], beach: ['common', 'beach'], alpine: ['common', 'alpine'] };

/** work out where every prop goes, then plant them when their files arrive. Returns something to call when the track goes away. */
export function plantThemed(c: Ctx): { dispose(): void } {
    const { T, theme, lite } = c;
    const want = new Map<string, Placing[]>();
    const put = (id: string, x: number, z: number, ry: number, s = 1, y?: number) => {
        let l = want.get(id); if (!l) want.set(id, l = []);
        l.push({ x, y: y ?? c.heightAt(x, z)[0], z, ry, s });
    };
    const less = (n: number) => Math.round(lite ? n * 0.5 : n);
    const rnd = Math.random, pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
    /** how far (x, z) is outside the nearest wall */
    const gap = (x: number, z: number) => { const [md, , ni] = c.nearInfo(x, z); return md - T.ww[ni]; };
    /** turn a prop at (x, z) so its front faces the nearest bit of track */
    const faceTrack = (x: number, z: number) => { const ni = T.nearestAll({ x, z }), p = T.p[ni]; return Math.atan2(p.x - x, p.z - z); };
    /** turn to face across the road from `side` at point i (front toward the road) */
    const faceIn = (i: number, side: number) => Math.atan2(-side * T.r[i].x, -side * T.r[i].z);
    /** lay a long piece (6 along X) along the road at point i */
    const alongRoad = (i: number) => Math.atan2(-T.t[i].z, T.t[i].x);
    const at = (i: number, lat: number): [number, number] => [T.p[i].x + T.r[i].x * lat, T.p[i].z + T.r[i].z * lat];
    /** the start area: the grandstand on the right, the gantry posts */
    const startZone = (i: number, side: number) => { const d = Math.min(T.d[i], T.len - T.d[i]); return (side > 0 && (T.d[i] < 120 || T.len - T.d[i] < 100)) || d < 12; };
    const onBridge = (i: number) => (T.def.bridges ?? []).some(([a, b]) => i >= a * KN - 8 && i <= b * KN + 8);
    const scatter = (ids: readonly string[], n: number, min: number, max: number, opts: { face?: boolean; s?: [number, number]; check?: (x: number, z: number, y: number) => boolean } = {}) => {
        const E = c.extent * 0.48, cx = middle(T).x, cz = middle(T).z;
        for (let k = 0, got = 0; k < n * 10 && got < n; k++) {
            const x = cx + (rnd() * 2 - 1) * E, z = cz + (rnd() * 2 - 1) * E, g = gap(x, z);
            if (g < min || g > max) continue;
            const y = c.heightAt(x, z)[0];
            if (opts.check && !opts.check(x, z, y)) continue;
            const [a, b] = opts.s ?? [0.85, 1.25];
            put(pick(ids), x, z, opts.face ? faceTrack(x, z) : rnd() * Math.PI * 2, a + rnd() * (b - a), y);
            got++;
        }
    };
    /** every `step` metres along the road, both sides */
    const along = (step: number, fn: (i: number, side: number) => void) => {
        const st = Math.max(1, Math.round(step / T.seg));
        for (let i = 0; i < KN; i += st) for (const side of [-1, 1]) if (!startZone(i, side)) fn(i, side);
    };
    // warning chevrons on the outside of every tight bend, facing the karts coming in
    {
        let last = -1e9;
        const st = Math.max(1, Math.round(10 / T.seg));
        for (let i = 0; i < KN; i += st) {
            const cv = T.curve(i, 0, 45);
            if (Math.abs(cv) < 0.65 || T.d[i] - last < 70) continue;
            last = T.d[i];
            const j = wrap(i + Math.round(28 / T.seg)), side = cv > 0 ? -1 : 1, [x, z] = at(j, side * (T.ww[j] + 3));
            if (gap(x, z) < 1) continue;
            const t = T.t[i], ry = Math.atan2(-t.x, -t.z);
            // the board's arrows point along its +X: flip it so they point the way the road turns
            const ax = Math.cos(ry), az = -Math.sin(ry), turn = Math.sign(cv), dot = (ax * T.r[i].x + az * T.r[i].z) * turn;
            put(dot >= 0 ? 'chevron' : 'chevron:m', x, z, ry);
            if (theme !== 'city') { const [x2, z2] = at(j, side * (T.ww[j] + 7)); if (gap(x2, z2) > 3) put('tires', x2, z2, rnd() * 6); }
        }
    }
    // cones where the road narrows
    for (let i = 0; i < KN; i += 4) {
        const a = T.rw[i], b = T.rw[wrap(i + 4)];
        if (a - b > 0.25 && T.rw[wrap(i - 8)] - a <= 0.25) for (const side of [-1, 1]) for (let k = 0; k < 3; k++) { const j = wrap(i + k * Math.round(6 / T.seg)); const [x, z] = at(j, side * (T.rw[j] + 1)); put('cone', x, z, rnd() * 6, 1, T.p[j].y); }
    }
    if (theme === 'farm') {
        along(6, (i, side) => { if (onBridge(i)) return; const [x, z] = at(i, side * (T.ww[i] + 1.6)); if (gap(x, z) > 0.5) put('fence', x, z, alongRoad(i), 1, c.heightAt(x, z)[0]); });
        along(48, (i, side) => { if (rnd() < 0.45) { const [x, z] = at(i, side * (T.ww[i] + 4 + rnd() * 10)); if (gap(x, z) > 3) put('haybale', x, z, rnd() * 6, 0.9 + rnd() * 0.3); } });
        scatter(['oak'], less(150), 10, 480, { s: [0.8, 1.3] });
        scatter(['bush'], less(110), 5, 300);
        scatter(['barn'], 3, 30, 140, { face: true, s: [1, 1] });
        scatter(['silo'], 4, 30, 160, { s: [0.9, 1.1] });
        scatter(['windmill'], 2, 25, 180, { face: true, s: [1, 1] });
        scatter(['tractor', 'scarecrow'], 6, 8, 60, { face: true, s: [1, 1] });
        scatter(['rock'], less(30), 6, 300);
    } else if (theme === 'woods') {
        scatter(['pine', 'pine', 'fir'], less(380), 5, 300, { s: [0.8, 1.35] });
        scatter(['birch'], less(110), 5, 200, { s: [0.85, 1.2] });
        along(32, (i, side) => { if (rnd() < 0.5 && !onBridge(i)) { const [x, z] = at(i, side * (T.ww[i] + 3 + rnd() * 9)); if (gap(x, z) > 2) put(pick(['log', 'stump', 'toadstool', 'mossrock', 'toadstool']), x, z, rnd() * 6, 0.85 + rnd() * 0.4); } });
        scatter(['cabin'], 3, 25, 120, { face: true, s: [1, 1] });
        // the bridge: rails along both edges
        for (const [a, b] of T.def.bridges ?? []) for (let i = Math.round(a * KN); i <= Math.round(b * KN); i += Math.max(1, Math.round(6 / T.seg))) for (const side of [-1, 1]) { const j = wrap(i), [x, z] = at(j, side * T.ww[j]); put('rail', x, z, alongRoad(j), 1, T.p[j].y + 1.4); }
    } else if (theme === 'city') {
        // buildings along both sides, facing the street; a lamp every so often; things on the pavement
        const sizes: Record<string, number> = { shop: 9, flat: 10, tower: 13 };
        along(25, (i, side) => {
            const id = rnd() < 0.45 ? 'shop' : rnd() < 0.55 ? 'flat' : 'tower', rad = sizes[id];
            const [x, z] = at(i, side * (T.ww[i] + 4 + rad * 0.75));
            if (gap(x, z) < rad * 0.8 + 2) return;
            put(id, x, z, faceIn(i, side), 1, T.p[i].y - 0.3);
        });
        along(44, (i, side) => { if ((Math.round(T.d[i] / 44) + (side > 0 ? 1 : 0)) % 2) return; const [x, z] = at(i, side * (T.ww[i] + 1)); put('lamp', x, z, faceIn(i, side), 1, T.p[i].y - 0.3); });
        along(30, (i, side) => { if (rnd() < 0.4) { const [x, z] = at(i, side * (T.ww[i] + 2.6)); put(pick(['planter', 'hydrant', 'planter', 'busstop', 'kiosk']), x, z, faceIn(i, side), 1, T.p[i].y - 0.3); } });
        // traffic lights before the corners
        for (let i = 0, last = -1e9; i < KN; i += 6) { if (Math.abs(T.curve(i, 30, 70)) > 0.9 && T.d[i] - last > 120) { last = T.d[i]; for (const side of [-1, 1]) { const [x, z] = at(i, side * (T.ww[i] + 1.2)); put('signal', x, z, faceIn(i, side), 1, T.p[i].y - 0.3); } } }
        scatter(['tower', 'flat'], less(140), 30, 520, { s: [0.9, 1.4] });
    } else if (theme === 'beach') {
        const cz = middle(T).z;
        scatter(['palm'], less(150), 6, 260, { check: (_x, z, y) => y > -1.2 && z > cz - 150, s: [0.85, 1.3] });
        scatter(['umbrella', 'umbrella', 'surfboards', 'hut', 'boat'], less(70), 6, 160, { check: (_x, _z, y) => y < 0.5 && y > -2.2, face: true });
        scatter(['lifeguard'], 5, 15, 120, { check: (_x, _z, y) => y < 0 && y > -2.2, face: true, s: [1, 1] });
        scatter(['dunegrass'], less(160), 3, 200, { check: (_x, _z, y) => y > -1.6 && y < 4 });
        scatter(['sandrock', 'cactus', 'cactus'], less(120), 5, 260, { check: (_x, z) => z < cz - 60 });
        scatter(['arch'], 4, 18, 90, { check: (_x, z) => z < cz - 120, face: true, s: [1, 1.3] });
        scatter(['palm'], less(40), 8, 120, { check: (_x, z, y) => y > -1 && z < cz - 60 });
        along(90, (i, side) => { if (rnd() < 0.5) { const [x, z] = at(i, side * (T.ww[i] + 5)); if (gap(x, z) > 3) put('flag', x, z, alongRoad(i)); } });
    } else if (theme === 'alpine') {
        scatter(['snowpine'], less(420), 5, 420, { s: [0.75, 1.35] });
        scatter(['boulder', 'rock'], less(90), 5, 300, { s: [0.7, 1.6] });
        scatter(['chalet'], 5, 22, 140, { face: true, s: [1, 1] });
        scatter(['snowman'], 6, 4, 40, { face: true, s: [1, 1] });
        along(26, (i, side) => { if (rnd() < 0.35) { const [x, z] = at(i, side * (T.ww[i] + 2.5)); if (gap(x, z) > 1) put('snowbank', x, z, alongRoad(i), 0.8 + rnd() * 0.4); } });
        // flags round the summit, and a ski lift marching up the mountain beside it
        let top = 0; for (let i = 0; i < KN; i++) if (T.p[i].y > T.p[top].y) top = i;
        for (let k = -3; k <= 3; k++) { const j = wrap(top + k * Math.round(14 / T.seg)); for (const side of [-1, 1]) { const [x, z] = at(j, side * (T.ww[j] + 2)); put('flag', x, z, alongRoad(j)); } }
        for (let k = 1; k <= 8; k++) { const j = top, [x, z] = at(j, -(T.ww[j] + 30 + k * 45)); if (gap(x, z) > 8) put('cabinlift', x, z, alongRoad(j) + Math.PI / 2); }
    }
    // water: the sea beside the beach, the creek under the bridge (with the bridge's legs)
    const water = (w: number, l: number, x: number, y: number, z: number, ry: number, color: string) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.25, transparent: true, opacity: 0.88 }));
        m.rotation.set(-Math.PI / 2, 0, ry, 'YXZ'); m.position.set(x, y, z); m.receiveShadow = true; c.group.add(m);
    };
    if (theme === 'beach') water(c.extent * 3, c.extent * 3, middle(T).x, -2.4, middle(T).z, 0, '#25a3e0');
    const ck = creek(T);
    if (ck) {
        water(26, 520, ck.p.x, ck.p.y - 4.5, ck.p.z, Math.atan2(ck.t.x, ck.t.z), '#3a9bd6');
        const legM = new THREE.MeshStandardMaterial({ color: '#7a5232', roughness: 0.9 }), legG = new THREE.BoxGeometry(1.4, 9, 1.4);
        for (const along of [-8, 8]) for (const side of [-1, 1]) {
            const j = wrap(ck.i + Math.round(along / T.seg)), [x, z] = at(j, side * (T.cw[j] + 1));
            const leg = new THREE.Mesh(legG, legM); leg.position.set(x, T.p[j].y - 4.6, z); leg.castShadow = true; c.group.add(leg);
        }
        const deck = new THREE.Mesh(new THREE.BoxGeometry(T.ww[ck.i] * 2 + 1, 1.2, 30), legM);
        deck.position.set(ck.p.x, ck.p.y - 0.75, ck.p.z); deck.rotation.y = Math.atan2(ck.t.x, ck.t.z); deck.receiveShadow = true; c.group.add(deck);
    }
    // plant them when their files are here
    let dead = false;
    const sets = SETS[theme] ?? ['common'];
    const shadows = !lite;
    Promise.all(sets.map((s) => loadPropSet(s))).then((ok) => {
        if (dead) return;
        for (const [id, list] of want) {
            if (prop(id)) plant(id, list, c.group, shadows && !['cone', 'dunegrass', 'snowbank', 'fence', 'rail', 'hydrant'].includes(id));
        }
        // the theme's own file didn't come: plain cone trees instead of its trees
        if (!ok[ok.length - 1]) fallbackTrees(c.group, [...(want.get('oak') ?? []), ...(want.get('pine') ?? []), ...(want.get('fir') ?? []), ...(want.get('snowpine') ?? []), ...(want.get('palm') ?? [])]);
    });
    return { dispose: () => { dead = true; } };
}

function fallbackTrees(group: THREE.Group, at: Placing[]): void {
    if (!at.length) return;
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.8, 5, 6), new THREE.MeshStandardMaterial({ color: '#6d4528', roughness: 0.9 }), at.length);
    const tops = new THREE.InstancedMesh(new THREE.ConeGeometry(4, 9, 7), new THREE.MeshStandardMaterial({ color: '#2f7d3a', roughness: 0.9 }), at.length);
    const d = new THREE.Object3D();
    at.forEach((p, n) => {
        d.position.set(p.x, p.y + 2.5 * p.s, p.z); d.rotation.set(0, p.ry, 0); d.scale.setScalar(p.s); d.updateMatrix(); trunks.setMatrixAt(n, d.matrix);
        d.position.y = p.y + 9 * p.s; d.updateMatrix(); tops.setMatrixAt(n, d.matrix);
    });
    group.add(trunks, tops);
}

// Checks World 2's island colliders in public/gum/isles.glb (or, with -w3, World 3's in public/gum/isles3.glb): every bit of an island's model that stands in the way of a
// walking player (between a step and a head above the pad below it) should be inside a collider ("<id>__col<n>") or a
// pad's own block (the game makes a pad's sides solid to anyone walking or falling, see collide.ts). Prints, per island, its colliders and the places where
// something solid-looking is left uncovered, and exits 1 if any island has some.
//
//   node art/sculta/gum/check_cols.mjs [isles.glb] [-v] [-w3]
//
// An island with no nodes in the file is skipped, so one island's own GLB (from build.mjs's temp folder) can be checked
// on its own.
//
// Thin things you can walk through on purpose (flat decals, grass tufts, flowers, flags up a pole) are left out by
// name (SOFT) or because they are too small to matter.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPlain } from './draco.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const verbose = args.includes('-v');
const w3 = args.includes('-w3');
const file = args.find((a) => !a.startsWith('-')) ?? join(HERE, '..', '..', '..', 'public', 'gum', w3 ? 'isles3.glb' : 'isles.glb');
const PADS = JSON.parse(readFileSync(join(HERE, w3 ? 'isles3' : 'isles', 'pads.json'), 'utf8'));

/** the game's humanoid: a step it walks up, its height, its radius */
const STEP = 1.2, HGT = 5.3, RAD = 1.0;
/** parts you are meant to walk through, by the name after "__" */
const SOFT = /^(cracks|glowcracks|rays|pits|inlays|stars|starfish|shells|spots|drifts|tufts|icecracks|wetsand|water|swirls|flag|flags|flaggreen|flagwhite|flagyellow|flagstar|spores|bubbles|orbs|orbring|orbits|coconut|palmleaf|sails|clockface|clockmarks|hubbolts|padswirl|smallspots|pinesnow|snowmanhat|snowmannose|snowmanscarf|towerfaces|towerhands|iglooseams|rodglow|landerdish|swirl|leaves|fronds|rimglow|grass|coraltips|glowshrooms)$/;
/** an uncovered patch smaller than this many vertices is noise (a pebble, a bit of trim) */
const MIN_VERTS = 6;

/** the file's JSON and binary chunks (a Draco-compressed file is decoded first: the served files are) */
async function readGlb(path) {
    const b = await readPlain(path);
    let o = 12, json = null, bin = null;
    while (o < b.length) {
        const len = b.readUInt32LE(o), type = b.readUInt32LE(o + 4), data = b.subarray(o + 8, o + 8 + len);
        if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8')); else if (type === 0x004e4942) bin = data;
        o += 8 + len;
    }
    return { json, bin };
}

/** a node's matrix (column-major, like glTF) from its translation, rotation and scale */
function trs(n) {
    if (n.matrix) return n.matrix;
    const [tx, ty, tz] = n.translation ?? [0, 0, 0], [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1];
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    return [
        (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
        2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
        2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
        tx, ty, tz, 1,
    ];
}
const apply = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

/** every vertex of a node, in the file's frame (three.js: x = u, y up, z = v) */
function verts(J, bin, n) {
    const m = trs(n), out = [];
    for (const p of J.meshes[n.mesh].primitives) {
        const a = J.accessors[p.attributes.POSITION], bv = J.bufferViews[a.bufferView];
        const off = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = bv.byteStride ?? 12;
        for (let k = 0; k < a.count; k++) {
            const q = off + k * stride;
            out.push(apply(m, bin.readFloatLE(q), bin.readFloatLE(q + 4), bin.readFloatLE(q + 8)));
        }
    }
    return out;
}

function inRing(pts, u, v) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ui, vi] = pts[i], [uj, vj] = pts[j];
        if ((vi > v) !== (vj > v) && u < (uj - ui) * (v - vi) / (vj - vi) + ui) inside = !inside;
    }
    return inside;
}
const onPad = (p, u, v) => inRing(p.pts, u, v) && !(p.hole && inRing(p.hole, u, v));
/** the height of the floor a walker stands on at (u, v): the highest pad top there, or null off the island */
function floorAt(isle, u, v) {
    let best = null;
    for (const p of isle.pads) if (onPad(p, u, v) && (best === null || p.y > best)) best = p.y;
    return best;
}
/** is (u, v) near enough a pad that a walker standing on it would bump into what's there? */
function nearFloor(isle, u, v) {
    for (const [du, dv] of [[0, 0], [RAD, 0], [-RAD, 0], [0, RAD], [0, -RAD]]) { const f = floorAt(isle, u + du, v + dv); if (f !== null) return f; }
    return null;
}

export async function check(path = file) {
    const { json: J, bin } = await readGlb(path);
    const byIsle = new Map();
    for (const n of J.nodes) {
        if (n.mesh === undefined || !n.name?.includes('__')) continue;
        const cut = n.name.indexOf('__'), id = n.name.slice(0, cut), part = n.name.slice(cut + 2);
        if (!byIsle.has(id)) byIsle.set(id, { cols: [], parts: [] });
        const e = byIsle.get(id), vs = verts(J, bin, n);
        if (part.startsWith('col')) {
            const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
            for (const v of vs) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
            e.cols.push({ name: part, lo, hi });
        } else e.parts.push({ name: part, vs });
    }
    const report = [];
    for (const isle of PADS.islands) {
        const e = byIsle.get(isle.id);
        if (!e) continue;
        const near = [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]];
        const covered = (x, y, z) => e.cols.some((c) => x >= c.lo[0] - 0.35 && x <= c.hi[0] + 0.35 && y >= c.lo[1] - 0.35 && y <= c.hi[1] + 0.35 && z >= c.lo[2] - 0.35 && z <= c.hi[2] + 0.35)
            || isle.pads.some((p) => y <= p.y + 0.35 && y >= p.y - p.depth - 0.35 && near.some(([a, b]) => onPad(p, x + a, z + b)));
        // uncovered vertices, bucketed into 2-stud cells
        const cells = new Map();
        for (const part of e.parts) {
            if (SOFT.test(part.name)) continue;
            for (const [x, y, z] of part.vs) {
                const f = nearFloor(isle, x, z);
                if (f === null || y < f + STEP || y > f + HGT) continue;
                if (covered(x, y, z)) continue;
                const k = `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
                let c = cells.get(k);
                if (!c) cells.set(k, c = { n: 0, parts: new Set(), x: 0, z: 0, top: -Infinity });
                c.n++; c.parts.add(part.name); c.x += x; c.z += z; c.top = Math.max(c.top, y);
            }
        }
        // join touching cells into patches
        const seen = new Set(), patches = [];
        for (const k of cells.keys()) {
            if (seen.has(k)) continue;
            const stack = [k], p = { n: 0, parts: new Set(), x: 0, z: 0, top: -Infinity, lo: [Infinity, Infinity], hi: [-Infinity, -Infinity] };
            seen.add(k);
            while (stack.length) {
                const kk = stack.pop(), c = cells.get(kk), [i, j] = kk.split(',').map(Number);
                p.n += c.n; p.x += c.x; p.z += c.z; p.top = Math.max(p.top, c.top); for (const n of c.parts) p.parts.add(n);
                p.lo = [Math.min(p.lo[0], i * 2), Math.min(p.lo[1], j * 2)]; p.hi = [Math.max(p.hi[0], i * 2 + 2), Math.max(p.hi[1], j * 2 + 2)];
                for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nk = `${i + a},${j + b}`; if (cells.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); } }
            }
            if (p.n >= MIN_VERTS) patches.push(p);
        }
        // colliders must keep clear of where the game puts its stands (the README asks for 5; the stands themselves reach
        // about 4), and of the launch lane
        const blocked = [];
        const reach = isle.launchReach ?? 20;
        for (const c of e.cols) {
            if (c.lo[1] > HGT + 2) continue;
            const du = (u) => Math.max(c.lo[0] - u, 0, u - c.hi[0]), dv = (v) => Math.max(c.lo[2] - v, 0, v - c.hi[2]);
            for (const [what, [u, v]] of Object.entries(PADS.spots)) {
                if (what === 'launch' && isle.last) continue;
                if (what === 'egg' && !isle.egg) continue;
                { const d = Math.hypot(du(u), dv(v)); if (d < 4.5) blocked.push(`${c.name} is ${d.toFixed(1)} from the ${what}`); }
            }
            if (!isle.last && c.hi[0] > 10 && c.lo[0] < reach && c.lo[2] < 6 && c.hi[2] > -6) blocked.push(`${c.name} is in the launch lane`);
        }
        report.push({ id: isle.id, cols: e.cols, patches, blocked });
    }
    return report;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    let bad = 0;
    for (const r of await check()) {
        const tag = r.patches.length ? 'UNCOVERED' : r.blocked.length ? 'IN THE WAY' : 'ok';
        console.log(`${r.id}: ${r.cols.length} colliders, ${tag}${r.patches.length ? ` (${r.patches.length} patch${r.patches.length > 1 ? 'es' : ''})` : ''}`);
        if (verbose) for (const c of r.cols) console.log(`    ${c.name}: u ${c.lo[0].toFixed(1)}..${c.hi[0].toFixed(1)}, y ${c.lo[1].toFixed(1)}..${c.hi[1].toFixed(1)}, v ${c.lo[2].toFixed(1)}..${c.hi[2].toFixed(1)}`);
        for (const p of r.patches) {
            console.log(`    at u ${(p.x / p.n).toFixed(1)}, v ${(p.z / p.n).toFixed(1)} (u ${p.lo[0]}..${p.hi[0]}, v ${p.lo[1]}..${p.hi[1]}), up to y ${p.top.toFixed(1)}: ${[...p.parts].join(', ')} (${p.n} vertices)`);
        }
        for (const b of r.blocked) console.log('    ' + b);
        if (r.patches.length || r.blocked.length) bad++;
    }
    if (bad) { console.log(`${bad} island(s) with uncovered solid parts, or colliders in the way`); process.exit(1); }
    console.log('every island is covered, and its spots and launch lane are clear');
}

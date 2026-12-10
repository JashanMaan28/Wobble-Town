// Builds Wobble Beds' map backdrops: every art/sculta/beds/<map>.sculta is run through the Sculta CLI and saved as
// public/beds/<map>.glb (through the avatar pipeline's merge.mjs, which keeps only the nodes named "<map>__<part>", so a
// stand-in left in a file for previews never ships). The game loads the played map's file in
// src/client/games/beds/decor.ts.
//
//   node art/sculta/beds/build.mjs                 # every map
//   node art/sculta/beds/build.mjs ember oasis     # just these
//   node art/sculta/beds/build.mjs -preview ember  # also render a preview PNG (into $WT_TMP/beds)
//
// Frame: 1 m = 1 block, Z up, the origin where people stand in the middle of the arena (grid x = 64 + X, y = 30 + Z,
// z = 64 - Y). The playable space is |X|, |Y| <= 64 above Z = -26 (below that you've fallen out); the backdrop must stay
// out of it, and this script fails a file with a triangle inside it. Keep each file to a few thousand triangles: it
// is drawn on Chromebooks.
//
// SCULTA = the sculta CLI (default: sculta on the PATH, else ~/src/sculta/target/release/sculta.exe).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const OUT = join(ROOT, 'public', 'beds');
const TMP = join(process.env.WT_TMP || join(tmpdir(), 'wt_sculta'), 'beds');
const local = join(homedir(), 'src', 'sculta', 'target', 'release', process.platform === 'win32' ? 'sculta.exe' : 'sculta');
const SCULTA = process.env.SCULTA || (existsSync(local) ? local : 'sculta');
const MERGE = join(HERE, '..', 'avatar', 'merge.mjs');
/** the playable box: half-width and the lowest height, in blocks */
const PLAY = 66, FLOOR = -27;

const args = process.argv.slice(2);
const preview = args.includes('-preview');
const ids = new Set(args.filter((a) => !a.startsWith('-')));
mkdirSync(OUT, { recursive: true }); mkdirSync(TMP, { recursive: true });

/** triangles of a GLB (three.js frame: y up) that come into the playable box */
function intrusions(path) {
    const b = readFileSync(path);
    let o = 12, json = null, bin = null;
    while (o < b.length) {
        const len = b.readUInt32LE(o), type = b.readUInt32LE(o + 4), data = b.subarray(o + 8, o + 8 + len);
        if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8')); else if (type === 0x004e4942) bin = data;
        o += 8 + len;
    }
    const bad = [];
    const read = (acc) => {
        const a = json.accessors[acc], v = json.bufferViews[a.bufferView], n = a.count * (a.type === 'VEC3' ? 3 : 1);
        const off = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
        const T = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array;
        return new T(bin.buffer.slice(off, off + n * T.BYTES_PER_ELEMENT));
    };
    for (const node of json.nodes) {
        if (node.mesh === undefined) continue;
        for (const p of json.meshes[node.mesh].primitives) {
            const pos = read(p.attributes.POSITION), idx = p.indices !== undefined ? read(p.indices) : null;
            const tri = idx ? idx.length / 3 : pos.length / 9;
            for (let t = 0; t < tri; t++) {
                let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
                for (let k = 0; k < 3; k++) {
                    const i = idx ? idx[t * 3 + k] : t * 3 + k, x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
                    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
                }
                if (x1 > -PLAY && x0 < PLAY && z1 > -PLAY && z0 < PLAY && y1 > FLOOR) { bad.push(`${node.name} near (${x0.toFixed(0)}, ${y0.toFixed(0)}, ${z0.toFixed(0)})`); break; }
            }
        }
    }
    return bad;
}

let failed = 0;
const files = readdirSync(HERE).filter((f) => f.endsWith('.sculta') && !f.startsWith('_')).sort();
for (const f of files) {
    const id = f.replace(/\.sculta$/, '');
    if (ids.size && !ids.has(id)) continue;
    const glb = join(TMP, id + '.glb'), out = join(OUT, id + '.glb');
    const cmd = ['eval', '--scene', '--no-strict', '--out', glb];
    if (preview) cmd.push('--render', join(TMP, `${id}.png`), '--view', 'quad', '--size', '640');
    cmd.push(join(HERE, f));
    try {
        const log = execFileSync(SCULTA, cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: HERE });
        const tris = [...log.matchAll(/^- (\S+): V=\d+ F=(\d+)/gm)].filter((m) => m[1].includes('__')).reduce((s, m) => s + Number(m[2]), 0);
        execFileSync(process.execPath, [MERGE, out, glb], { stdio: 'inherit' });
        const bad = intrusions(out);
        if (bad.length) { failed++; console.error(`${id}: inside the playable space:\n  ${bad.join('\n  ')}`); continue; }
        console.log(`${id}: ${tris} triangles`);
    } catch (e) {
        failed++;
        console.error(`${id} FAILED\n${(e.stdout || '') + (e.stderr || '') || e.message}`.split('\n').filter((l) => /ERR|error|FAIL|line/i.test(l)).join('\n'));
    }
}
if (failed) { console.error(`${failed} file(s) failed`); process.exit(1); }

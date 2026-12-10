// Builds the Prop Hunt models: every art/sculta/prop/<cat>/<id>.sculta is run through the Sculta CLI, then each
// category is joined into public/prop/<cat>.glb (with the avatar pipeline's merge.mjs, which keeps only the nodes
// named "<id>__<part>", so stand-ins left in a scene for previews never ship). The game loads a category's file only
// when a map that uses it is played (src/client/games/prop/models.ts).
//
//   node art/sculta/prop/build.mjs                       # everything
//   node art/sculta/prop/build.mjs kitchen               # one category
//   node art/sculta/prop/build.mjs kitchen fridge stove  # one category, rebuilding just these (the rest are reused)
//   node art/sculta/prop/build.mjs -preview kitchen      # also render a quad preview PNG of each (into $WT_TMP/prop)
//
// SCULTA = the sculta CLI (default: sculta on the PATH, else ~/src/sculta/target/release/sculta.exe).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const OUT = join(ROOT, 'public', 'prop');
const TMP = join(process.env.WT_TMP || join(tmpdir(), 'wt_sculta'), 'prop');
// the categories, as in src/client/games/prop/catalog.ts (PROP_CATS)
const CATS = ['kitchen', 'spooky', 'market', 'camp', 'pirate', 'school', 'office'];
const local = join(homedir(), 'src', 'sculta', 'target', 'release', process.platform === 'win32' ? 'sculta.exe' : 'sculta');
const SCULTA = process.env.SCULTA || (existsSync(local) ? local : 'sculta');
const MERGE = join(HERE, '..', 'avatar', 'merge.mjs');
const MAX_TRIS = 600;

const args = process.argv.slice(2);
const preview = args.includes('-preview');
const words = args.filter((a) => !a.startsWith('-'));
const cats = words.filter((w) => CATS.includes(w));
const ids = new Set(words.filter((w) => !CATS.includes(w)));
mkdirSync(OUT, { recursive: true });

/** triangles per model id in a GLB (nodes "<id>__<part>") */
function trianglesById(file) {
    const b = readFileSync(file), len = b.readUInt32LE(12), J = JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
    const out = new Map();
    for (const n of J.nodes) {
        if (n.mesh === undefined || !n.name?.includes('__')) continue;
        const id = n.name.slice(0, n.name.indexOf('__'));
        let t = 0;
        for (const p of J.meshes[n.mesh].primitives) t += (p.indices !== undefined ? J.accessors[p.indices].count : J.accessors[p.attributes.POSITION].count) / 3;
        out.set(id, (out.get(id) ?? 0) + t);
    }
    return out;
}

let failed = 0;
for (const cat of cats.length ? cats : CATS) {
    const dir = join(HERE, cat);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).filter((f) => f.endsWith('.sculta') && !f.startsWith('_')).sort();
    const tmp = join(TMP, cat); mkdirSync(tmp, { recursive: true });
    const glbs = [];
    for (const f of files) {
        const id = f.replace(/\.sculta$/, ''), glb = join(tmp, id + '.glb');
        if (!ids.size || ids.has(id) || !existsSync(glb)) {
            const cmd = ['eval', '--scene', '--no-strict', '--out', glb];
            if (preview) cmd.push('--render', join(TMP, `${cat}_${id}.png`), '--view', 'quad', '--size', '520');
            cmd.push(join(dir, f));
            try {
                execFileSync(SCULTA, cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: dir });
            } catch (e) {
                failed++;
                console.error(`${cat}/${id} FAILED\n${(e.stdout || '') + (e.stderr || '')}`.split('\n').filter((l) => /ERR|error|FAIL|line/i.test(l)).join('\n'));
                continue;
            }
        }
        if (existsSync(glb)) glbs.push(glb);
    }
    if (!glbs.length) continue;
    const file = join(OUT, cat + '.glb');
    execFileSync(process.execPath, [MERGE, file, ...glbs], { stdio: 'inherit' });
    const tris = trianglesById(file);
    for (const [id, t] of [...tris].sort()) {
        const over = t >= MAX_TRIS;
        if (over) failed++;
        if (over || ids.size) console.log(`  ${cat}/${id}: ${t} triangles${over ? ` (over ${MAX_TRIS})` : ''}`);
    }
    const all = [...tris.values()];
    console.log(`${cat}: ${tris.size} models, ${(statSync(file).size / 1024).toFixed(1)} KB, ${Math.min(...all)}-${Math.max(...all)} triangles each`);
}
if (failed) { console.error(`${failed} problem(s)`); process.exit(1); }

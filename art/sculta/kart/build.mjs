// Builds Wobble Kart's models: every art/sculta/kart/<cat>/<id>.sculta is run through the Sculta CLI, then each
// category is joined into public/kart/<cat>.glb (with the avatar pipeline's merge.mjs, which keeps only the nodes named
// "<id>__<part>", so stand-ins left in a scene for previews, like the driver, never ship).
//
//   node art/sculta/kart/build.mjs                   # everything
//   node art/sculta/kart/build.mjs cars              # one category
//   node art/sculta/kart/build.mjs cars buggy pip    # one category, rebuilding just these (the rest are reused)
//   node art/sculta/kart/build.mjs -preview farm     # also render a quad preview PNG of each (into $WT_TMP/kart)
//
// SCULTA = the sculta CLI (default: ~/src/sculta/target/release/sculta.exe if it's there, else sculta on the PATH).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const OUT = join(ROOT, 'public', 'kart');
const TMP = join(process.env.WT_TMP || join(tmpdir(), 'wt_sculta'), 'kart');
/** cars, then the scenery sets: common props every track can use, and one set per theme */
const CATS = ['cars', 'common', 'farm', 'woods', 'city', 'beach', 'alpine'];
const local = join(homedir(), 'src', 'sculta', 'target', 'release', process.platform === 'win32' ? 'sculta.exe' : 'sculta');
const SCULTA = process.env.SCULTA || (existsSync(local) ? local : 'sculta');
const MERGE = join(HERE, '..', 'avatar', 'merge.mjs');

const args = process.argv.slice(2);
const preview = args.includes('-preview');
const words = args.filter((a) => !a.startsWith('-'));
const cats = words.filter((w) => CATS.includes(w));
const ids = new Set(words.filter((w) => !CATS.includes(w)));
mkdirSync(OUT, { recursive: true });

let failed = 0;
for (const cat of cats.length ? cats : CATS) {
    const dir = join(HERE, cat);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).filter((f) => f.endsWith('.sculta') && !f.startsWith('_')).sort();
    const tmp = join(TMP, cat); mkdirSync(tmp, { recursive: true });
    const glbs = [];
    let total = 0;
    for (const f of files) {
        const id = f.replace(/\.sculta$/, ''), glb = join(tmp, id + '.glb');
        // rebuild what was asked for, what's missing, and anything edited since its last build
        const stale = !existsSync(glb) || statSync(glb).mtimeMs < statSync(join(dir, f)).mtimeMs;
        if (!ids.size ? stale || preview : ids.has(id) || !existsSync(glb)) {
            const cmd = ['eval', '--scene', '--no-strict', '--out', glb];
            if (preview) cmd.push('--render', join(TMP, `${cat}_${id}.png`), '--view', 'quad', '--size', '520');
            cmd.push(join(dir, f));
            try {
                const out = execFileSync(SCULTA, cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: dir });
                const tris = [...out.matchAll(/^- (\S+): V=\d+ F=(\d+)/gm)].filter((m) => m[1].includes('__')).reduce((s, m) => s + Number(m[2]), 0);
                console.log(`${cat}/${id}: ${tris} triangles`);
                total += tris;
            } catch (e) {
                failed++;
                console.error(`${cat}/${id} FAILED\n${(e.stdout || '') + (e.stderr || '')}`.split('\n').filter((l) => /ERR|error|FAIL|line/i.test(l)).join('\n'));
                continue;
            }
        }
        if (existsSync(glb)) glbs.push(glb);
    }
    if (total) console.log(`${cat}: ${total} triangles built`);
    if (glbs.length) execFileSync(process.execPath, [MERGE, join(OUT, cat + '.glb'), ...glbs], { stdio: 'inherit' });
}
if (failed) { console.error(`${failed} model(s) failed`); process.exit(1); }

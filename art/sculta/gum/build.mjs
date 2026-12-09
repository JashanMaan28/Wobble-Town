// Builds Wobble Gum's World 2 models: every art/sculta/gum/<cat>/<id>.sculta is run through the Sculta CLI, then each
// category is joined into public/gum/<cat>.glb (with the avatar pipeline's merge.mjs, which keeps only the nodes named
// "<id>__<part>", so stand-ins left in a scene for previews never ship).
//
//   node art/sculta/gum/build.mjs                    # everything
//   node art/sculta/gum/build.mjs pets               # one category
//   node art/sculta/gum/build.mjs pets hermit otter  # one category, rebuilding just these (the rest are reused)
//   node art/sculta/gum/build.mjs -preview pets      # also render a quad preview PNG of each (into $WT_TMP/gum)
//
// SCULTA = the sculta CLI (default: sculta on the PATH, else ~/src/sculta/target/release/sculta.exe).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const OUT = join(ROOT, 'public', 'gum');
const TMP = join(process.env.WT_TMP || join(tmpdir(), 'wt_sculta'), 'gum');
const CATS = ['pets', 'isles'];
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
    for (const f of files) {
        const id = f.replace(/\.sculta$/, ''), glb = join(tmp, id + '.glb');
        if (!ids.size || ids.has(id) || !existsSync(glb)) {
            const cmd = ['eval', '--scene', '--no-strict', '--out', glb];
            if (preview) cmd.push('--render', join(TMP, `${cat}_${id}.png`), '--view', 'quad', '--size', '520');
            cmd.push(join(dir, f));
            try {
                const out = execFileSync(SCULTA, cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: dir });
                const tris = [...out.matchAll(/^- (\S+): V=\d+ F=(\d+)/gm)].filter((m) => m[1].includes('__')).reduce((s, m) => s + Number(m[2]), 0);
                console.log(`${cat}/${id}: ${tris} triangles`);
            } catch (e) {
                failed++;
                console.error(`${cat}/${id} FAILED\n${(e.stdout || '') + (e.stderr || '')}`.split('\n').filter((l) => /ERR|error|FAIL|line/i.test(l)).join('\n'));
                continue;
            }
        }
        if (existsSync(glb)) glbs.push(glb);
    }
    if (glbs.length) execFileSync(process.execPath, [MERGE, join(OUT, cat + '.glb'), ...glbs], { stdio: 'inherit' });
}
if (failed) { console.error(`${failed} model(s) failed`); process.exit(1); }

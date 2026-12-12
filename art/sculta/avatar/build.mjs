// Builds the Sculta avatar items: every art/sculta/avatar/<cat>/<id>.sculta is run through the Sculta CLI, then each
// category's items are joined into public/avatar/plus/<cat>.glb (merge.mjs).
//
//   node art/sculta/avatar/build.mjs                 # everything
//   node art/sculta/avatar/build.mjs hat back        # just these categories
//   node art/sculta/avatar/build.mjs -preview hat    # also render a quad preview PNG of each item (into $WT_TMP)
//
// SCULTA = the sculta CLI (default: sculta on the PATH, else ~/src/sculta/target/release/sculta.exe).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const OUT = join(ROOT, 'public', 'avatar', 'plus');
const TMP = process.env.WT_TMP || join(tmpdir(), 'wt_sculta');
const CATS = ['hat', 'face', 'neck', 'shoulder', 'back', 'pkg'];
const local = join(homedir(), 'src', 'sculta', 'target', 'release', process.platform === 'win32' ? 'sculta.exe' : 'sculta');
const SCULTA = process.env.SCULTA || (existsSync(local) ? local : 'sculta');

const args = process.argv.slice(2);
const preview = args.includes('-preview');
const only = new Set(args.filter((a) => !a.startsWith('-')));
mkdirSync(OUT, { recursive: true });

let failed = 0;
for (const cat of CATS) {
    const dir = join(HERE, cat);
    if (!existsSync(dir) || (only.size && !only.has(cat) && ![...only].some((o) => existsSync(join(dir, o + '.sculta'))))) continue;
    const files = readdirSync(dir).filter((f) => f.endsWith('.sculta')).sort();
    const tmp = join(TMP, cat); mkdirSync(tmp, { recursive: true });
    const glbs = [];
    for (const f of files) {
        const id = f.replace(/\.sculta$/, ''), glb = join(tmp, id + '.glb');
        const want = !only.size || only.has(cat) || only.has(id) || !existsSync(glb);
        if (want) {
            const cmd = ['eval', '--scene', '--no-strict', '--out', glb];
            if (preview) cmd.push('--render', join(TMP, `${cat}_${id}.png`), '--view', 'quad', '--size', '480');
            cmd.push(join(dir, f));
            try {
                const out = execFileSync(SCULTA, cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
                const tris = [...out.matchAll(/^- (\S+): V=\d+ F=(\d+)/gm)].filter((m) => m[1].includes('__')).reduce((s, m) => s + Number(m[2]), 0);
                console.log(`${cat}/${id}: ${tris} triangles`);
            } catch (e) {
                failed++;
                console.error(`${cat}/${id} FAILED\n${(e.stdout || '') + (e.stderr || '')}`.split('\n').filter((l) => /ERR|error|FAIL/i.test(l)).join('\n'));
                continue;
            }
        }
        if (existsSync(glb)) glbs.push(glb);
    }
    if (glbs.length && glbs.length === files.length) execFileSync(process.execPath, [join(HERE, 'merge.mjs'), join(OUT, cat + '.glb'), ...glbs], { stdio: 'inherit' });
}
if (failed) { console.error(`${failed} item(s) failed`); process.exit(1); }

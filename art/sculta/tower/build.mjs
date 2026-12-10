// Builds Wobble Tower's models: every art/sculta/tower/<cat>/<id>.sculta is run through the Sculta CLI, then each
// category is joined into public/tower/<cat>.glb (with the avatar pipeline's merge.mjs, which keeps only the nodes named
// "<id>__<part>", so stand-ins left in a scene for previews never ship). Files starting with _ are skipped.
//
//   node art/sculta/tower/build.mjs            # everything
//   node art/sculta/tower/build.mjs -preview   # also render a quad preview PNG of each (into $WT_TMP/tower)
//   node art/sculta/tower/build.mjs -card      # also render the games-menu card, public/art/tower.webp
//
// SCULTA = the sculta CLI (default: sculta on the PATH, else ~/src/sculta/target/release/sculta.exe).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const OUT = join(ROOT, 'public', 'tower');
const TMP = join(process.env.WT_TMP || join(tmpdir(), 'wt_sculta'), 'tower');
const CATS = ['town'];
const local = join(homedir(), 'src', 'sculta', 'target', 'release', process.platform === 'win32' ? 'sculta.exe' : 'sculta');
const SCULTA = process.env.SCULTA || (existsSync(local) ? local : 'sculta');
const MERGE = join(HERE, '..', 'avatar', 'merge.mjs');

const args = process.argv.slice(2);
const preview = args.includes('-preview');
mkdirSync(OUT, { recursive: true });

let failed = 0;
for (const cat of CATS) {
    const dir = join(HERE, cat);
    const files = readdirSync(dir).filter((f) => f.endsWith('.sculta') && !f.startsWith('_')).sort();
    const tmp = join(TMP, cat); mkdirSync(tmp, { recursive: true });
    const glbs = [];
    for (const f of files) {
        const id = f.replace(/\.sculta$/, ''), glb = join(tmp, id + '.glb');
        const cmd = ['eval', '--scene', '--no-strict', '--out', glb];
        if (preview) cmd.push('--render', join(TMP, `${cat}_${id}.png`), '--view', 'quad', '--size', '520');
        cmd.push(join(dir, f));
        try {
            const out = execFileSync(SCULTA, cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: dir });
            const tris = [...out.matchAll(/^- (\S+): V=\d+ F=(\d+)/gm)].filter((m) => m[1].includes('__')).reduce((s, m) => s + Number(m[2]), 0);
            console.log(`${cat}/${id}: ${tris} triangles`);
            glbs.push(glb);
        } catch (e) {
            failed++;
            console.error(`${cat}/${id} FAILED\n${(e.stdout || '') + (e.stderr || '')}`.split('\n').filter((l) => /ERR|error|FAIL|line/i.test(l)).join('\n'));
        }
    }
    if (glbs.length) execFileSync(process.execPath, [MERGE, join(OUT, cat + '.glb'), ...glbs], { stdio: 'inherit' });
}

// the card: the tower in its storm, seen from low down off its south-west corner, its gate glowing
if (args.includes('-card')) {
    const dir = join(HERE, 'town'), src = join(TMP, 'card.sculta'), png = join(TMP, 'card.png'), cam = join(TMP, 'card.json');
    mkdirSync(TMP, { recursive: true });
    writeFileSync(src, readFileSync(join(dir, 'tower.sculta'), 'utf8') + '\n' + readFileSync(join(dir, '_card.sculta'), 'utf8'));
    writeFileSync(cam, JSON.stringify({ eye: [-24, -84, 4], target: [3, 0, 50], up: [0, 0, 1], width: 1280, height: 960, fov_y_degrees: 64 }));
    execFileSync(SCULTA, ['render', '--scene', '--camera', cam, '--out', png, src], { stdio: ['ignore', 'pipe', 'inherit'], cwd: dir });
    const { default: sharp } = await import('sharp');
    await sharp(png).resize(640, 480).webp({ quality: 82 }).toFile(join(ROOT, 'public', 'art', 'tower.webp'));
    console.log('card: public/art/tower.webp');
}
if (failed) { console.error(`${failed} model(s) failed`); process.exit(1); }

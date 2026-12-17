// Writes the pads the island models must match, from the game's own tables (src/client/games/gum/data.ts):
// isles/pads.json for World 2 and isles3/pads.json for World 3. Run it after changing an island's pads or spots.
//
//   node art/sculta/gum/pads.mjs
//
// It bundles data.ts with esbuild (a dependency of Vite) into a temporary module and reads the tables from it.

import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const tmp = join(tmpdir(), 'wt_pads_' + process.pid);
mkdirSync(tmp, { recursive: true });
const out = join(tmp, 'data.mjs');
await build({
    entryPoints: [join(ROOT, 'src/client/games/gum/data.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
    define: { 'import.meta.env': '{}' },
});
const D = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const { ZONES, SPOTS, W2, W3, lastOf, reach } = D;
const isleId = (i) => ZONES[i].name.toLowerCase().replace(/^the /, '').replace(/[^a-z]+/g, '_');
const eggZones = new Set((await eggTable()).map((e) => e.zone));

async function eggTable() {
    // pets.ts goes into data.ts's bundle, but isn't exported from it: bundle it on its own
    const o = join(tmpdir(), 'wt_pets_' + process.pid + '.mjs');
    await build({ entryPoints: [join(ROOT, 'src/client/games/gum/pets.ts')], bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error' });
    const m = await import(pathToFileURL(o).href);
    rmSync(o, { force: true });
    return m.EGGS;
}

function world(first, last, note) {
    return {
        note,
        spots: SPOTS,
        islands: ZONES.slice(first, last + 1).map((Z, k) => {
            const i = first + k;
            return {
                id: isleId(i), zone: i, name: Z.name, colors: { top: Z.top, side: Z.side, soil: Z.soil, sign: Z.sign }, path: Z.path,
                launchReach: reach(i), last: i === last, egg: eggZones.has(i), pads: Z.pads,
            };
        }),
    };
}
const NOTE = 'u = along the way up (Sculta +X), v = across (Sculta -Y). y = top of the pad above the lawn (Sculta Z). Walkable tops must match these polygons exactly.';
writeFileSync(join(HERE, 'isles', 'pads.json'), JSON.stringify(world(W2, lastOf(2), `Generated from src/client/games/gum/data.ts (World 2 islands). ${NOTE}`), null, 1) + '\n');
mkdirSync(join(HERE, 'isles3'), { recursive: true });
writeFileSync(join(HERE, 'isles3', 'pads.json'), JSON.stringify(world(W3, lastOf(3), `Generated from src/client/games/gum/data.ts (World 3 islands) by art/sculta/gum/pads.mjs. ${NOTE}`), null, 1) + '\n');
console.log('wrote isles/pads.json and isles3/pads.json');

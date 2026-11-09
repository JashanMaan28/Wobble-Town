"""Builds wobbly-rooftops.html from rooftops_template.html with the cosmetics (registry + packs)
taken from a Wobbly game file. --test adds window.__wr for automated play-testing (never ship it).
Usage: python3 -I build_rooftops.py <wobbly-soccer.html> <out.html> [--test]"""
import sys, os
here = os.path.dirname(os.path.abspath(__file__))
game = open(sys.argv[1], encoding='utf-8').read()
tpl = open(os.path.join(here, 'rooftops_template.html'), encoding='utf-8').read()
cosmetics = game[game.index('    <!-- COSMETIC PACKS'):game.index('    <script>\n    (() => {')].rstrip() + '\n'
hook = ''
if '--test' in sys.argv:
    hook = """window.__wr = {
            get state() { return state; }, get scores() { return scores; }, get round() { return round; }, get weapon() { return weaponId; }, get arena() { return arenaId; },
            players, bullets, settings, startMatch, log: [], get crate() { return crate; }, get pops() { return popTexts; }, get cam() { return cam; }, get arenaObj() { return arena; }, spawnCrate,
            cpuVsCpu(level) { bots.push(new Bot(p1, level)); p1.isBot = true; },
        };
        """
for m in ['<!--COSMETICS-->', '/*TEST_HOOK*/']:
    if tpl.count(m) != 1: raise SystemExit('marker ' + m)
out = tpl.replace('<!--COSMETICS-->', cosmetics).replace('/*TEST_HOOK*/\n', hook)
open(sys.argv[2], 'w', encoding='utf-8').write(out)
print(f'built -> {sys.argv[2]} ({len(out)//1024} KB)')

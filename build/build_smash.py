"""Builds wobbly-smash.html: smash_template.html with three.js (r160, MIT) inlined so it runs offline.
Usage: python3 -I build_smash.py <three.min.js> <out.html> [--test]"""
import sys, os, re
here = os.path.dirname(os.path.abspath(__file__))
three = open(sys.argv[1], encoding='utf-8').read()
three = re.sub(r"^console\.warn\('Scripts \"build/three\.js\".*?\),", "void 0,", three, count=1, flags=re.S)
assert not three.startswith('console.warn'), 'deprecation warning not stripped'
assert '</script' not in three
tpl = open(os.path.join(here, 'smash_template.html'), encoding='utf-8').read()
hook = ''
if '--test' in sys.argv:
    hook = """window.__ws = { match, players, shuttle, pred, settings, step, startMatch, toMenu, solveShot, simLand, renderer, scene, camera, cam, input, keys, aimPt,
            setAuto(b) { testAuto = b; }, get ui() { return ui; }, tick(n) { for (let i = 0; i < n; i++) step(STEP); } };
        """
for m in ['/*THREE*/', '/*TEST_HOOK*/']:
    assert tpl.count(m) == 1, m
out = tpl.replace('/*THREE*/', three).replace('/*TEST_HOOK*/\n', hook)
open(sys.argv[2], 'w', encoding='utf-8').write(out)
print(f'built -> {sys.argv[2]} ({len(out)//1024} KB)')

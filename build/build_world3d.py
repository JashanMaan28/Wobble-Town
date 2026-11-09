"""Builds wobble-world-3d.html: world3d_template.html with three.js (r160, MIT) inlined so it runs offline.
Usage: python3 -I build_world3d.py <three.min.js> <out.html> [--test]"""
import sys, os, re
here = os.path.dirname(os.path.abspath(__file__))
three = open(sys.argv[1], encoding='utf-8').read()
three = re.sub(r"^console\.warn\('Scripts \"build/three\.js\".*?\),", "void 0,", three, count=1, flags=re.S)
assert not three.startswith('console.warn'), 'deprecation warning not stripped'
assert '</script' not in three
tpl = open(os.path.join(here, 'world3d_template.html'), encoding='utf-8').read()
hook = ''
if '--test' in sys.argv:
    hook = """window.__w3 = { STONES, updateVisuals, renderer, scene, camera, P, cam, stars, boxes, lift, tower, heightAt, step, startPlay, keys, get got() { return got; }, mushrooms, TOWER };
        """
for m in ['/*THREE*/', '/*TEST_HOOK*/']:
    assert tpl.count(m) == 1, m
out = tpl.replace('/*THREE*/', three).replace('/*TEST_HOOK*/\n', hook)
open(sys.argv[2], 'w', encoding='utf-8').write(out)
print(f'built -> {sys.argv[2]} ({len(out)//1024} KB)')

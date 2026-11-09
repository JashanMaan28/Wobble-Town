"""Builds wobbly-hub.html from hub_template.html, taking the cosmetics (registry + packs) and the
Supabase settings from a Wobbly game file, so the hub always matches the games.
Usage: python3 -I build_hub.py <wobbly-soccer.html> <out.html>"""
import sys, os, re
here = os.path.dirname(os.path.abspath(__file__))
game = open(sys.argv[1], encoding='utf-8').read()
tpl = open(os.path.join(here, 'hub_template.html'), encoding='utf-8').read()

start = game.index('    <!-- COSMETIC PACKS')
end = game.index('    <script>\n    (() => {')
cosmetics = game[start:end].rstrip() + '\n'

lines = []
for name in ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_JS', 'SUPABASE_JS_SRI']:
    m = re.search(r'^\s*const ' + name + r' = [^\n]*$', game, re.M)
    if not m: raise SystemExit('missing ' + name)
    lines.append('        ' + m.group(0).strip())

for marker in ['<!--COSMETICS-->', '/*SUPABASE*/']:
    if tpl.count(marker) != 1: raise SystemExit('template marker ' + marker)
out = tpl.replace('<!--COSMETICS-->', cosmetics).replace('        /*SUPABASE*/', '\n'.join(lines))
open(sys.argv[2], 'w', encoding='utf-8').write(out)
print(f'hub built -> {sys.argv[2]} ({len(out)//1024} KB)')

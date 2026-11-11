"""Wobble Town: Wobble Beds (beds1..5_js.txt, beds_css.txt, beds_html.txt), island bed defence on a block grid.
Plugs into the minigame registry (games_js.txt); draws its first-person hand after the world (vmRender)."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:120])
    s = s.replace(a, b)

A_HELP = "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],"
js = ''.join(rd(f'beds{n}_js.txt') for n in range(1, 6))
sub("        /* title + loading */", rd('beds_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('beds_html.txt') + '<div id="toast"></div>')
sub("// =====================================================================\n//  MAIN LOOP", js + "\n// =====================================================================\n//  MAIN LOOP")
sub("    if (arena.active && !me.dead) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }",
    "    if (arena.active && !me.dead) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }\n    if (MG.cur && MG.cur.vmRender) MG.cur.vmRender();")
sub(A_HELP, A_HELP + " ['Wobble Beds', 'East lawn → <kbd>E</kbd> · <kbd>Click</kbd> hit / hold to mine · <kbd>Right click</kbd> place · <kbd>Shift</kbd> sneak (no falling off) · <kbd>Ctrl</kbd> + <kbd>W</kbd> sprint · <kbd>1</kbd>-<kbd>9</kbd> items · <kbd>E</kbd> shop · <kbd>V</kbd> third person'],")
open(p, 'w', encoding='utf-8').write(s)
print('patched wobble beds', len(s))

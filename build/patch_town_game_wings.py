"""Wobble Town: Wobble Wings (wings_js.txt, wings_css.txt, wings_html.txt), a dogfight over huge maps.
Needs the plane (plane_js.txt) for the plane model. Plugs into the minigame registry (games_js.txt)."""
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

assert 'function plMesh(' in s, 'the plane patch must run first'
A_HELP = "['Friends & parties', 'Esc \u2192 Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],"
sub("        /* title + loading */", rd('wings_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('wings_html.txt') + '<div id="toast"></div>')
sub("// =====================================================================\n//  MAIN LOOP", rd('wings_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
sub(A_HELP, A_HELP + " ['Wobble Wings', 'Hangar at the airfield → <kbd>E</kbd> · <kbd>Mouse</kbd> steer · <kbd>W</kbd>/<kbd>S</kbd> throttle · <kbd>Shift</kbd> boost · <kbd>Click</kbd> guns · lock on, then <kbd>Right click</kbd> missile · <kbd>E</kbd> flares'],")
open(p, 'w', encoding='utf-8').write(s)
print('patched wobble wings', len(s))

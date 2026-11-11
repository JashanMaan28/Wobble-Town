"""Wobble Town: Paint & Seek (game id 'camo'), a paint-yourself hide-and-seek minigame.
Plugs into the minigame registry (games_js.txt): adds its styles, HUD + lobby + results markup, the game module
and a help line. Only inserts next to the shared anchors, leaving them in place."""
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

sub("        /* title + loading */", rd('camo_css.txt').rstrip('\n') + "\n        /* title + loading */")
sub('<div id="toast"></div>', rd('camo_html.txt').rstrip('\n') + '\n<div id="toast"></div>')
sub("// =====================================================================\n//  MAIN LOOP", rd('camo_js.txt').rstrip('\n') + "\n\n// =====================================================================\n//  MAIN LOOP")
sub("['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],",
    "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'], ['Paint & Seek', 'Paint pavilion at the east end of Main Street → <kbd>E</kbd> · <kbd>Q</kbd> mirror: paint yourself with the brush · <kbd>B</kbd> body type · jump into a wall to climb, up onto the ceiling · <kbd>V</kbd> watch the others while you hide'],")

open(p, 'w', encoding='utf-8').write(s)
print('patched paint & seek', len(s))

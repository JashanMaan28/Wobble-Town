"""Wobble Town: Wobbly Smash (smash_js.txt, smash_css.txt, smash_html.txt), arena badminton.
Plugs into the minigame registry (games_js.txt); only inserts next to the shared anchors."""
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

A_CSS = "        /* title + loading */"
A_HTML = '<div id="toast"></div>'
A_JS = "// =====================================================================\n//  MAIN LOOP"
A_HELP = "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],"

sub(A_CSS, rd('smash_css.txt') + A_CSS)
sub(A_HTML, rd('smash_html.txt') + A_HTML)
sub(A_JS, rd('smash_js.txt') + "\n" + A_JS)
sub(A_HELP, A_HELP + " ['Wobbly Smash', 'Little court at the west end of Main Street → <kbd>E</kbd> · <kbd>F</kbd> / click swing (hold to smash) · <kbd>E</kbd> set · <kbd>Q</kbd> dash · <kbd>1</kbd> power · <kbd>2</kbd> ultimate'],")

open(p, 'w', encoding='utf-8').write(s)
print('patched wobbly smash', len(s))

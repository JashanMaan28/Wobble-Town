"""Wobble Town: Prop Hunt (prop_js.txt, prop_css.txt, prop_html.txt). Hiders turn into props, seekers hunt them.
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

sub(A_CSS, rd('prop_css.txt') + A_CSS)
sub(A_HTML, rd('prop_html.txt') + A_HTML)
sub(A_JS, rd('prop_js.txt') + "\n" + A_JS)
sub(A_HELP, A_HELP + " ['Prop Hunt', 'Striped stall on the lawn west of the shops → <kbd>E</kbd> · hiders: <kbd>V</kbd> watch the others while you stay hidden'],")

open(p, 'w', encoding='utf-8').write(s)
print('patched prop hunt', len(s))

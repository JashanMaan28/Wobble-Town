"""Wobble Town: Wobble Bluff (game id 'cards'), a bluffing card game at the Bluff Café at the east end of Main Street.
Played in town through the minigame registry (games_js.txt): sit at the table to join.
Only inserts next to the shared anchors, leaving them in place."""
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

# styles
sub("        /* title + loading */", rd('cards_css.txt') + "        /* title + loading */")
# HUD markup
sub('<div id="toast"></div>', rd('cards_html.txt') + '<div id="toast"></div>')
# the game
sub("// =====================================================================\n//  MAIN LOOP", rd('cards_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
# help tab
sub("['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],",
    "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'], ['Wobble Bluff', 'Bluff Café at the east end of Main Street → sit at the table (<kbd>E</kbd>) · <kbd>1</kbd>–<kbd>5</kbd> pick cards · <kbd>Enter</kbd> play · <kbd>B</kbd> call bluff · <kbd>Space</kbd> stand up'],")

open(p, 'w', encoding='utf-8').write(s)
print('patched Wobble Bluff', len(s))

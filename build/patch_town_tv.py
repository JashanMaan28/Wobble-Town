"""Wobble Town: Wobble TV (tv_js.txt), a TV at the Jelly Bar in the Bluff Café with CPU vs CPU channels
(Wobbly Soccer, Wobble Brawl, Wobble Kart). Needs the soccer cabinet (SOCCER_SRC), the kart models and the
brawl champions, so it runs after everything else."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:140])
    s = s.replace(a, b)

for need in ('const SOCCER_SRC', 'function buildKartModel(', 'const CHAMPS = {', 'function tourStart('):
    assert need in s, need
sub("    plRemotesPost();\n", "    plRemotesPost();\n    tvFrame(dt);\n")
sub("    if (me.seat) return null;\n", "    if (me.seat) return me.seat.tv ? tvPrompt() : null;\n")
A_HELP = "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],"
sub(A_HELP, A_HELP + " ['Wobble TV', 'Jelly Bar at the back of the Bluff Café · <kbd>E</kbd> changes the channel · sit on the sofa to watch'],")
sub("// =====================================================================\n//  MAIN LOOP", rd('tv_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
open(p, 'w', encoding='utf-8').write(s)
print('patched wobble tv', len(s))

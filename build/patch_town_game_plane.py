"""Wobble Town: the plane (plane_js.txt) at the airfield north of the shops. Flies through the minigame
registry as an in-town 'game' (you stay visible, the HUD stays); other people's planes are drawn from
their presence state ('plane|pitch|roll')."""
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

sub("        /* title + loading */", """        #plHud { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 14; background: rgba(10,12,20,0.72); color: #fff; border-radius: 14px; padding: 8px 16px; display: flex; gap: 14px; align-items: center; font-weight: 800; pointer-events: none; white-space: nowrap; }
        #plHud span { color: #c9d1d9; font-size: 0.85rem; }
        #plHud i { display: block; width: 90px; height: 8px; border-radius: 4px; background: linear-gradient(90deg, #ffd23f var(--t), rgba(255,255,255,0.15) var(--t)); }
        #plHud small { color: #9fe8ff; font-size: 0.75rem; font-weight: 700; }
        /* title + loading */""")
sub('<div id="toast"></div>', '<div id="plHud" class="hidden"></div>\n<div id="toast"></div>')
sub("// =====================================================================\n//  MAIN LOOP", rd('plane_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
# while you fly, your presence says so (everyone else draws a plane around you)
sub("me.ride && !me.dead ? 'sit' : st, c ? carKey(c) : -1,", "PL.on ? plSt() : me.ride && !me.dead ? 'sit' : st, c ? carKey(c) : -1,")
sub("    netRender(dt); netTick(dt);\n    for (const p of people) p.animate(dt, simT);\n",
    "    netRender(dt); netTick(dt); plRemotesPre(dt);\n    for (const p of people) p.animate(dt, simT);\n    plRemotesPost();\n")
sub("['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],",
    "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'], ['Plane', 'Airfield north of the shops → <kbd>E</kbd> by the plane · <kbd>W</kbd>/<kbd>S</kbd> throttle · <kbd>A</kbd>/<kbd>D</kbd> turn · <kbd>Space</kbd> climb · <kbd>Shift</kbd> dive · mouse steers · <kbd>E</kbd> get out'],")
open(p, 'w', encoding='utf-8').write(s)
print('patched plane', len(s))

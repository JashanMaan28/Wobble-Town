"""Wobble Town: watch a Wobble Strike match you're not in (spectator mode). The code is in watch_strike_js.txt
(+ watch_strike_css.txt, watch_strike_html.txt); it builds on the watch protocol in extras_js.txt ("WATCHING").
Runs after patch_town_extras.py (rebuild.sh runs every patch_town_watch_*.py)."""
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

# new code next to the anchors (the anchors stay: other patches use them)
sub("        /* title + loading */", rd('watch_strike_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('watch_strike_html.txt') + '<div id="toast"></div>')
banner = "// =====================================================================\n//  MAIN LOOP"
sub(banner, rd('watch_strike_js.txt') + "\n" + banner)

# while you watch, the watch code draws the HUD and the gun of whoever you follow (the players' HUD reads your own fighter)
sub("        if (arena.active) { updateVM(dt); updateArenaHud(dt); }", "        if (arena.active && !arena.watch) { updateVM(dt); updateArenaHud(dt); }")

open(p, 'w', encoding='utf-8').write(s)
print('patched watch strike', len(s))

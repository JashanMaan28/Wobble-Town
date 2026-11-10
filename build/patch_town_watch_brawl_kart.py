"""Wobble Town: watching Wobble Brawl and Wobble Kart (spectator mode) from outside the match.
The module is watch_brawl_kart_js.txt (+ _css, _html). Runs after patch_town_extras.py (rebuild.sh runs every
patch_town_watch_*.py), on top of the watch protocol in extras_js.txt. The few edits to existing code below only
change what happens when there is no fighter / kart of your own, which only a watcher has."""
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

# ---------- styles, markup, module ----------
sub("        /* title + loading */", rd('watch_brawl_kart_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('watch_brawl_kart_html.txt') + '<div id="toast"></div>')
banner = "// =====================================================================\n//  MAIN LOOP"
sub(banner, rd('watch_brawl_kart_js.txt') + "\n" + banner)

# ---------- a watcher keeps the mouse pointer (clicks switch who you follow) ----------
sub("function lockPointer() {\n", "function lockPointer() {\n    if (wNoLock()) return;   // watching a match (watch_brawl_kart)\n")

# ---------- Brawl with no fighter of your own ----------
sub("    const P = brawl.player, C = P.C, el = BEL[C.el];\n    $('bAbil').innerHTML",
    "    const P = brawl.player; if (!P) { wBrawlHudBuilt(); return; }   // watching\n    const C = P.C, el = BEL[C.el];\n    $('bAbil').innerHTML")
sub("function bShowResults() {\n", "function bShowResults() {\n    if (!brawl.player) { wBrawlResults(); return; }   // watching\n")
sub("function leaveBrawl(keepLobby) {\n    if (!brawl.active) return;\n", "function leaveBrawl(keepLobby) {\n    if (!brawl.active) return;\n    if (wIntercept('brawl')) return;   // watching: leave watch mode instead\n")

# ---------- Kart with no kart of your own: the camera and HUD follow someone else's ----------
sub("    kart.net = net ? { host: net.host, sendT: 0 } : null;\n", "    if (!kart.player) kart.player = kart.racers[0];   // watching: the kart the camera follows\n    kart.net = net ? { host: net.host, sendT: 0 } : null;\n")
sub("function leaveKart(keepLobby) {\n    if (!kart.active) return;\n", "function leaveKart(keepLobby) {\n    if (!kart.active) return;\n    if (wIntercept('kart')) return;   // watching: leave watch mode instead\n")

open(p, 'w', encoding='utf-8').write(s)
print('patched watch brawl + kart', len(s))

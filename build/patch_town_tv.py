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
sub(A_HELP, A_HELP + " ['Wobble TV', 'Jelly Bar at the back of the Bluff Café · <kbd>E</kbd> watches it up close · <kbd>A</kbd>/<kbd>D</kbd> change the channel · channel 4 shows live matches you can spectate'],")
sub("// =====================================================================\n//  MAIN LOOP", rd('tv_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
# watching up close
sub("        else if (TOUR.on) tourCamera(dt);", "        else if (TOUR.on) tourCamera(dt);\n        else if (TV.zoom) tvZoomCam(dt);")
sub("!(this.isPlayer && (kart.active || brawl.active || (MG.cur && MG.cur.hideMe)))", "!(this.isPlayer && (kart.active || brawl.active || (MG.cur && MG.cur.hideMe) || TV.zoom))")
sub('<div id="roomPick"', '''<div id="tvZoom" class="hidden"><div class="tvzbar"><button class="obtn" id="tvzPrev" title="Previous channel (A)">◀</button><div id="tvzName"></div><button class="obtn" id="tvzNext" title="Next channel (D)">▶</button><button class="obtn" id="tvzClose">Close <small>Esc</small></button></div><div id="tvzLive" class="hidden"></div></div>
<div id="roomPick"''')
sub("</style>", """        #tvZoom { position: fixed; left: 0; right: 0; bottom: 14px; z-index: 40; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
        #tvZoom.hidden { display: none; }
        body.tvZoomed #hud, body.tvZoomed #side, body.tvZoomed #chat, body.tvZoomed #plist { opacity: 0 !important; pointer-events: none !important; }
        #tvZoom .tvzbar, #tvzLive { pointer-events: auto; }
        #tvZoom .tvzbar { display: flex; align-items: center; gap: 8px; background: rgba(10,14,24,0.82); border: 1px solid rgba(255,255,255,0.12); border-radius: 999px; padding: 6px 8px; backdrop-filter: blur(6px); }
        #tvzName { min-width: 210px; text-align: center; font-weight: 800; color: #fff; }
        #tvzName b { margin-right: 6px; }
        #tvzLive { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; max-width: min(900px, calc(100vw - 32px)); }
        #tvzLive.hidden { display: none; }
        #tvzLive .obtn small { margin-left: 6px; opacity: 0.85; }
        .tvznone { background: rgba(10,14,24,0.82); color: #c8d6e5; border-radius: 12px; padding: 8px 14px; font-weight: 700; }
</style>""", 1)
open(p, 'w', encoding='utf-8').write(s)
print('patched wobble tv', len(s))

"""Wobble Town: online Wobble Brawl (glue between the brawl module and the multiplayer connection)."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:100]); s = s.replace(a, b)
sub("// =====================================================================\n//  MAIN LOOP", rd('brawl_mp_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
sub("        if (!$('brawlLobby').classList.contains('hidden') || !$('brawlResults').classList.contains('hidden')) { startBrawl(); return; }",
    "        if (!$('brawlLobby').classList.contains('hidden') || !$('brawlResults').classList.contains('hidden')) { bLobbyStart(); return; }")
sub("    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) { $('brawlLobby').classList.add('hidden'); recalcUi(); return; }",
    "    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) { bLobbyClose(); return; }")
open(p, 'w', encoding='utf-8').write(s)
print('patched mp brawl')

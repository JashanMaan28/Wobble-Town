"""Wobble Town: Wobble Strike, a tactical team shooter that replaces Laser Arena (applied first, on the pre-brawl base)."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, 'tac', n), encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:110]); s = s.replace(a, b)
def between(a, b, new):
    global s
    i = s.index(a); j = s.index(b, i); assert s.count(a) == 1
    s = s[:i] + new + s[j:]

js = ''.join(rd(f) for f in ['tac1_core.txt', 'tac2_player.txt', 'tac3_abil.txt', 'tac4_bots.txt', 'tac5_flow.txt', 'tac6_hud.txt', 'tac7_net.txt'])
between("// =====================================================================\n//  LASER ARENA", "// =====================================================================\n//  WOBBLE KART", js + "\n")
between("<!-- Laser Arena HUD -->", "<!-- Wobble Kart HUD -->", rd('tac_html.txt'))
between("        /* ---------- Laser Arena ---------- */", "        /* ---------- Wobble Kart ---------- */", rd('tac_css.txt'))
sub("    buildArena();\n", "    buildArena();\n    buildTacMap();\n")
# respawning is handled by the match (tOnRespawn)
sub(" if (arena.active && arena.pw) { const pw = arena.pw; for (const k of SLOTS) pw.ammo[k] = WEAPONS[k].mag || 0; pw.nades = 2; pw.reloadT = 0; pw.ads = 0; pw.swingT = 0; this.ff = 1.5; }", "")
sub("if (arena.active && !me.dead) { me.adeaths++; centerMsg('You reset', 'Respawning…', 3); } me.die(); });", "if (arena.active) { tResetPressed(); return; } me.die(); });")
# buy menu: B / Esc close it even though it counts as an open menu
sub("    if (e.repeat) return;\n", "    if (e.repeat) return;\n    if (arena.active && arena.buyOpen && (e.code === 'Escape' || e.code === 'KeyB')) { tToggleBuy(false); return; }\n")
# other players' fighters animate too
sub("    if (arena.active) for (const b of arena.bots) b.ch.animate(dt, simT);", "    if (arena.active) { for (const b of arena.bots) b.ch.animate(dt, simT); for (const ch of arena.proxies) if (!ch.gone) ch.animate(dt, simT); }")
# the wheel skips an empty primary slot (switchWeapon handles it)
sub("function switchWeapon(slot) {\n    const pw = arena.pw;\n    if (!pw || me.dead || slot === pw.cur) return;",
    "function switchWeapon(slot) {\n    const pw = arena.pw;\n    if (pw && slot === 'primary' && !me.lo.primary) slot = pw.cur === 'secondary' ? 'melee' : 'secondary';\n    if (!pw || me.dead || slot === pw.cur) return;")
open(p, 'w', encoding='utf-8').write(s)
print('patched tactical', len(s))

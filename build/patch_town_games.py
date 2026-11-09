"""Wobble Town: the minigame registry (games_js.txt). Hooks the town's loop, input, menus, lighting, lobbies,
online zones and party-follow into MG, so the newer minigames (patch_town_game_*.py) never patch those spots
themselves. Runs after patch_town_social.py and before the patch_town_game_*.py files."""
import os, re
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:120])
    s = s.replace(a, b)

# ---------- styles: a game hides the town HUD unless it asks to keep it ----------
sub("        /* title + loading */", """        /* ---------- minigame registry ---------- */
        .inMG:not(.mgHud) #side, .inMG:not(.mgHud) #players, .inMG:not(.mgHud) #clock, .inMG:not(.mgHud) #placeName, .inMG #prompt, .inMG #carHint, .inMG #speedo, .inMG .pop { display: none !important; }
        /* title + loading */""")

# ---------- the module ----------
sub("// =====================================================================\n//  MAIN LOOP", rd('games_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")

# ---------- menus count as open ----------
s, n = re.subn(r"(function recalcUi\(\) \{\n    uiOpen = arena\.buyOpen \|\|[^\n]*?);\n\}", r"\1 || mgUiOpen();\n}", s)
assert n == 1, n

# ---------- keyboard ----------
sub("if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash'].includes(e.code) || (arena.active",
    "if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash'].includes(e.code) || (MG.cur && MG.cur.preventKeys && MG.cur.preventKeys.includes(e.code)) || (arena.active")
sub("    if (e.code === 'Enter') {   // keyboard-only: Enter starts",
    "    if (e.code === 'Enter' && mgEnter(e)) return;\n    if (e.code === 'Escape' && mgEscape(e)) return;\n    if (e.code === 'Enter') {   // keyboard-only: Enter starts")
sub("    if (!gameActive || uiOpen) return;\n    if (brawl.active) { brawlKey(e); return; }",
    "    if (!gameActive || uiOpen) return;\n    if (MG.cur) { if (MG.cur.key && MG.cur.key(e)) return; if (!MG.cur.inTown && e.code !== 'Slash') return; }\n    if (brawl.active) { brawlKey(e); return; }")

# ---------- mouse ----------
sub("    canvas.focus();\n    if (!gameActive || uiOpen) return;\n    if (brawl.active) {",
    """    canvas.focus();
    if (!gameActive || uiOpen) return;
    if (MG.cur && (MG.cur.mouseDown || MG.cur.pointerLock)) {
        if (MG.cur.pointerLock && document.pointerLockElement !== canvas && !(MG.cur.lockPaused && MG.cur.lockPaused())) { if (!isTouch) lockPointer(); return; }
        if (MG.cur.mouseDown && MG.cur.mouseDown(e) !== false) return;
    }
    if (brawl.active) {""")
sub("addEventListener('mouseup', (e) => {\n    if (brawl.active)", "addEventListener('mouseup', (e) => {\n    if (MG.cur && MG.cur.mouseUp && MG.cur.mouseUp(e) !== false) return;\n    if (brawl.active)")
sub("    if (brawl.active) {\n        if (!locked) return;\n        if (!brawl.lock)", "    if (MG.cur && MG.cur.mouseMove && MG.cur.mouseMove(e, locked) !== false) return;\n    if (brawl.active) {\n        if (!locked) return;\n        if (!brawl.lock)")
sub("e.preventDefault(); if (brawl.active) return;", "e.preventDefault(); if (MG.cur && MG.cur.wheel) { MG.cur.wheel(e); return; } if (brawl.active) return;")
sub("document.addEventListener('pointerlockchange', () => {\n",
    "document.addEventListener('pointerlockchange', () => {\n    if (MG.cur && MG.cur.pointerLock && !document.pointerLockElement && !uiOpen && !chatFocused() && !isTouch && !(MG.cur.lockPaused && MG.cur.lockPaused())) toggleMenu(true);\n")

# ---------- Esc menu ----------
sub("    $('btnLeave').textContent = brawl.active ?", "    $('btnLeave').textContent = MG.cur ? (MG.cur.leaveLabel || 'Leave Game') : brawl.active ?")
sub("    else if ((arena.active || (brawl.active && brawl.phase !== 'over')) && !isTouch && gameActive) lockPointer();",
    "    else if ((arena.active || (brawl.active && brawl.phase !== 'over') || (MG.cur && MG.cur.pointerLock && !(MG.cur.lockPaused && MG.cur.lockPaused()))) && !isTouch && gameActive) lockPointer();")
sub("$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (brawl.active) leaveBrawl();",
    "$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (MG.cur) { if (MG.cur.leave) MG.cur.leave(); } else if (brawl.active) leaveBrawl();")
sub("$('btnReset').addEventListener('click', () => { if (brawl.active) {", "$('btnReset').addEventListener('click', () => { if (MG.cur) { toggleMenu(false); if (MG.cur.reset) MG.cur.reset(); return; } if (brawl.active) {")

# ---------- the sim: a game replaces your movement; the town walk becomes townWalk() so games can reuse it ----------
a = s.index("        else {\n            const fwd = new V3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw))")
b = s.index("\n    }\n    for (const c of cars) if (c.driver !== me", a)
block = s[a:b]
body = block[len("        else {\n"):block.rindex("        }")]
body = "\n".join(l[8:] if l.startswith("        ") else l for l in body.split("\n"))
s = s[:a] + "        else townWalk(dt, inp);" + s[b:]
sub("function stepSim(dt) {", "// your character walking around (the town, or a minigame map that walks the same way)\nfunction townWalk(dt, inp) {\n" + body + "}\nfunction stepSim(dt) {")
sub("        if (brawl.active) brawlStep(dt);\n", "        if (MG.cur && MG.cur.step) MG.cur.step(dt, inp);\n        else if (brawl.active) brawlStep(dt);\n")

# ---------- each frame: camera + HUD, extra characters, prompts ----------
sub("        if (brawl.active) { brawlVisual(dt); updateBrawlCamera(dt); updateBrawlHud(dt); }", "        if (MG.cur && MG.cur.frame) MG.cur.frame(dt);\n        else if (brawl.active) { brawlVisual(dt); updateBrawlCamera(dt); updateBrawlHud(dt); }")
sub("    for (const p of people) p.animate(dt, simT);\n", "    for (const p of people) p.animate(dt, simT);\n    if (MG.cur && MG.cur.animate) MG.cur.animate(dt);\n")
sub("    if (me.dead || arena.active || kart.active || brawl.active) return null;", "    if (MG.cur) return MG.cur.prompt ? MG.cur.prompt(me) : null;\n    if (me.dead || arena.active || kart.active || brawl.active) return null;")
sub("&& !(this.isPlayer && (kart.active || brawl.active))", "&& !(this.isPlayer && (kart.active || brawl.active || (MG.cur && MG.cur.hideMe)))")

# ---------- lighting ----------
sub("    if (brawl.active) { applyTrackLight(", "    if (MG.cur && MG.cur.light && MG.cur.light()) { updateClockText(); return; }\n    if (brawl.active) { applyTrackLight(")
sub("    if (settings.quality === 'low' || !bloomOK()) return null;\n", "    if (settings.quality === 'low' || !bloomOK()) return null;\n    if (MG.cur && MG.cur.bloom) return MG.cur.bloom();\n")

# ---------- building the town ----------
sub("    buildBrawlDome();\n    flushBatches();", "    buildBrawlDome();\n    for (const d of Object.values(MG.list)) if (d.buildTown) d.buildTown();\n    flushBatches();")

# ---------- online: where you are, what people are playing, party-follow ----------
sub("function myZone() { return ", "function myZone() { return MG.cur && !MG.cur.inTown ? MG.cur.id : ")
sub("soccer: 'Wobbly Soccer' }[p.netZone] || p.netZone)", "soccer: 'Wobbly Soccer' }[p.netZone] || (MG.list[p.netZone] || {}).name || p.netZone)")
sub("const busy = brawl.active || kart.active || arena.active || soc.active;", "const busy = mgBusy();")
sub("    if (brawl.active || kart.active || arena.active || soc.active) { toast(`🎉 ${nm} went to", "    if (mgBusy()) { toast(`🎉 ${nm} went to")
sub("    if (brawl.active || kart.active || arena.active || soc.active) return;", "    if (mgBusy()) return;")
sub("    for (const id of ['arenaLobby', 'kartLobby', 'brawlLobby', 'socLobby', 'arenaResults', 'kartResults', 'brawlResults']) { const el = $(id); if (el) el.classList.add('hidden'); }",
    "    for (const id of ['arenaLobby', 'kartLobby', 'brawlLobby', 'socLobby', 'arenaResults', 'kartResults', 'brawlResults']) { const el = $(id); if (el) el.classList.add('hidden'); }\n    mgCloseLobbies();")
sub("({ brawl: () => openBrawlLobby(), kart: () => openKartLobby(), arena: () => openLobby(), soccer: () => socPlayOnline() })[g]();",
    "(({ brawl: () => openBrawlLobby(), kart: () => openKartLobby(), arena: () => openLobby(), soccer: () => socPlayOnline() })[g] || (() => MG.list[g].openLobby()))();")

open(p, 'w', encoding='utf-8').write(s)
print('patched games registry', len(s))

"""Wobble Town: Wobble Kart racing (start arch by the parking lot), Follow camera mode, typed sensitivity."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:90])
    s = s.replace(a, b)

# ---------- markup + styles ----------
sub("        /* title + loading */", rd('kart_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('kart_html.txt') + '<div id="toast"></div>')

# ---------- kart module (before the main loop) + town kiosk ----------
kiosk = """
// The start arch for Wobble Kart, just south of the parking lot
function buildKartKiosk() {
    const cx = 130, cz = 114;
    deco(cx - 15, 0, cz - 7, cx + 15, 0.05, cz + 9, M.checker);
    for (const dx of [-16, 16]) solid(cx + dx - 1, 0, cz - 1, cx + dx + 1, 13.5, cz + 1, cmat('#ff4b2b'));
    deco(cx - 17, 13, cz - 1.3, cx + 17, 15.6, cz + 1.3, cmat('#2b2e35'));
    const t = signTex('WOBBLE KART', 'PRESS E TO RACE', '#ff4b2b');
    addSign(cx, 14.3, cz - 1.35, 26, 2.3, t, Math.PI); addSign(cx, 14.3, cz + 1.35, 26, 2.3, t, 0);
    const disp = buildKartModel('#fdd835', randomAvatar('Mechanic'), '1'); disp.root.position.set(cx, 0.05, cz + 4); disp.root.rotation.y = Math.PI * 0.82;
    solid(cx - 2.6, 0, cz + 0.6, cx + 2.6, 2.4, cz + 7.4, null);
    for (const [dx, dz] of [[-10, -4], [-7, -5], [7, -5], [10, -4]]) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.8, 12), cmat('#ff7a00')); c.position.set(cx + dx, 0.9, cz + dz); c.castShadow = true; scene.add(c); }
    interacts.push({ pos: new V3(cx, 0, cz - 3), r: 11, h: 6, text: 'Race', obj: 'Wobble Kart', act: () => openKartLobby() });
}
"""
sub("// =====================================================================\n//  MAIN LOOP", rd('kart_js.txt') + kiosk + "\n// =====================================================================\n//  MAIN LOOP")
sub("    buildArena();\n    flushBatches();", "    buildArena();\n    buildKartKiosk();\n    flushBatches();")

# ---------- hooks into the town ----------
sub("    if (me.dead || arena.active) return null;", "    if (me.dead || arena.active || kart.active) return null;")
sub("        this.av.root.visible = !this.blocked && !(this.isPlayer && cam.first && !this.car);", "        this.av.root.visible = !this.blocked && !(this.isPlayer && cam.first && !this.car) && !(this.isPlayer && kart.active);")
sub("    const lightMin = arena.active ? 14 * 60 : clockMin;   // the arena is always sunny", "    const lightMin = kart.active ? 17 * 60 + 10 : arena.active ? 14 * 60 : clockMin;   // the arena is always sunny, the kart track always golden hour")
sub("    const focus = me ? me.pos : new V3();", "    const focus = kart.active && kart.player ? kart.player.pos : me ? me.pos : new V3();")
sub("    if (arena.active && e.code !== 'Slash') { arenaKey(e); return; }", "    if (kart.active) { kartKey(e); return; }\n    if (arena.active && e.code !== 'Slash') { arenaKey(e); return; }")
sub("    if (e.code === 'Escape') { if (!$('arenaLobby').classList.contains('hidden')) { $('arenaLobby').classList.add('hidden'); recalcUi(); }",
    """    if (e.code === 'Enter') {   // keyboard-only: Enter starts / restarts a race or match from its lobby
        if (!$('kartLobby').classList.contains('hidden') || !$('kartResults').classList.contains('hidden')) { startKart(); return; }
        if (!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden')) { startArena(); return; }
    }
    if (e.code === 'Escape' && !$('kartLobby').classList.contains('hidden')) { $('kartLobby').classList.add('hidden'); recalcUi(); return; }
    if (e.code === 'Escape' && !$('kartResults').classList.contains('hidden')) { leaveKart(); return; }
    if (e.code === 'Escape' && !$('arenaResults').classList.contains('hidden')) { leaveArena(); return; }
    if (e.code === 'Escape') { if (!$('arenaLobby').classList.contains('hidden')) { $('arenaLobby').classList.add('hidden'); recalcUi(); }""")
sub("!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden');",
    "!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden') || !$('kartLobby').classList.contains('hidden') || !$('kartResults').classList.contains('hidden');")
sub("    $('btnLeave').textContent = arena.active ? 'Leave Arena' : 'Leave';", "    $('btnLeave').textContent = kart.active ? 'Leave Race' : arena.active ? 'Leave Arena' : 'Leave';")
sub("$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (arena.active) leaveArena(); else leaveGame(); });",
    "$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (kart.active) leaveKart(); else if (arena.active) leaveArena(); else leaveGame(); });")
sub("$('btnReset').addEventListener('click', () => { toggleMenu(false);", "$('btnReset').addEventListener('click', () => { if (kart.active) { toggleMenu(false); if (kart.player) kResetKart(kart.player); return; } toggleMenu(false);")
sub("        if (arena.active) arenaStep(dt, inp);", "        if (kart.active) kartStep(dt);\n        else if (arena.active) arenaStep(dt, inp);")
sub("        updateCamera(dt);\n        if (arena.active) { updateVM(dt); updateArenaHud(dt); }",
    "        if (kart.active) { updateKartCamera(dt); updateKartHud(dt); }\n        else updateCamera(dt);\n        if (arena.active) { updateVM(dt); updateArenaHud(dt); }")
sub("    updateArenaFx(dt);\n    renderer.clear();", "    updateArenaFx(dt);\n    kfxUpdate(dt);\n    renderer.clear();")

# ---------- Follow camera ----------
sub("const settings = { sens: 1, shiftLock: true,", "const settings = { sens: 1, camMode: 'classic', shiftLock: true,")
sub("            else if (wish.lengthSq() > 0.01) me.yaw = angLerp(me.yaw, Math.atan2(wish.x, wish.z), Math.min(1, dt * 14));",
    """            else if (wish.lengthSq() > 0.01) me.yaw = angLerp(me.yaw, Math.atan2(wish.x, wish.z), Math.min(1, dt * 14));
            // Follow camera: swing in behind you while you walk (pauses for a moment after you turn the camera yourself)
            if (settings.camMode === 'follow' && !cam.shiftLock && !cam.first && cam.user <= 0) {
                const hs = Math.hypot(me.vel.x, me.vel.z);
                if (hs > 1 && inp.y > -0.2) cam.yaw = angLerp(cam.yaw, me.yaw + Math.PI, Math.min(1, dt * 2.4 * Math.min(1, hs / WALK) * (Math.abs(inp.y) > 0.3 ? 1 : 0.45)));
            }""")
sub("        if (!me.car) { if (keys.ArrowLeft) cam.yaw += 0.045; if (keys.ArrowRight) cam.yaw -= 0.045; }",
    "        if (!me.car) { if (keys.ArrowLeft) { cam.yaw += 0.045 * settings.sens; cam.user = 0.8; } if (keys.ArrowRight) { cam.yaw -= 0.045 * settings.sens; cam.user = 0.8; } }")
sub("    cam.first = arena.active ? !me.dead : (cam.distT < 1.2 && !me.car);", "    if (!me.car) cam.user -= dt;\n    cam.first = arena.active ? !me.dead : (cam.distT < 1.2 && !me.car);")

# ---------- sensitivity: slider + exact number ----------
sub("""        <div class="setrow"><div>Camera Sensitivity<small>How fast the camera turns</small></div><input type="range" id="sSens" min="0.2" max="3" step="0.1" value="${settings.sens}"></div>""",
    """        <div class="setrow"><div>Camera Sensitivity<small>Mouse, arrow keys, first person and the Laser Arena all use this</small></div><div style="display:flex;gap:10px;align-items:center"><input type="range" id="sSens" min="0.1" max="5" step="0.01" value="${settings.sens}"><input type="number" id="sSensN" class="namein" min="0.01" max="10" step="0.01" value="${settings.sens}" style="width:86px;padding:6px 8px"></div></div>
        <div class="setrow"><div>Camera Mode<small>Follow swings the camera behind you as you walk (handy without a mouse)</small></div>${seg('camMode', [['classic', 'Classic'], ['follow', 'Follow']])}</div>""")
sub("    $('sSens').addEventListener('input', (e) => { settings.sens = +e.target.value; saveSettings(); });",
    """    $('sSens').addEventListener('input', (e) => { settings.sens = +e.target.value; $('sSensN').value = settings.sens; saveSettings(); });
    const sn = $('sSensN');
    sn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') sn.blur(); });
    sn.addEventListener('input', () => { const v = parseFloat(sn.value); if (isFinite(v) && v >= 0.01 && v <= 10) { settings.sens = Math.round(v * 1000) / 1000; $('sSens').value = Math.min(5, Math.max(0.1, settings.sens)); saveSettings(); } });
    sn.addEventListener('change', () => { const v = parseFloat(sn.value); settings.sens = isFinite(v) ? clamp(Math.round(v * 1000) / 1000, 0.01, 10) : settings.sens; sn.value = settings.sens; $('sSens').value = Math.min(5, Math.max(0.1, settings.sens)); saveSettings(); });""")
sub("['People list', '<kbd>Tab</kbd>'],", "['People list', '<kbd>Tab</kbd>'], ['Wobble Kart', 'Start arch south of the parking lot → <kbd>E</kbd>'],")

open(p, 'w', encoding='utf-8').write(s)
print('patched')

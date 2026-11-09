"""Wobble Town: Wobble Brawl, a 3D platform fighter (Brawl Dome east of the parking lot)."""
import os, shutil
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
# (rebuild.sh keeps the base file; this patch no longer copies it, since other patches now run before it)
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:90])
    s = s.replace(a, b)

# ---------- markup + styles ----------
sub("        /* title + loading */", rd('brawl_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('brawl_html.txt') + '<div id="toast"></div>')

# ---------- lighting: presets for the three brawl stages; the light setup takes any preset ----------
sub("    neon:   { top: '#05030f',", """    b_day:  { top: '#2a74d8', bot: '#a6d4f4', gnd: '#7a8ea6', fog: '#b8daf2', near: 300, far: 1300, sun: '#fff1d8', sunInt: 2.7, elev: 0.8, az: 0.8, hemiSky: '#d8ecff', hemiGnd: '#7d8a9c', hemi: 0.5, env: 0.8, exposure: 0.95, bloom: [0.35, 1.1], stars: 0, disc: 'sun' },
    b_sunset: { top: '#4f68b8', bot: '#ff9a55', gnd: '#6a4a3a', fog: '#f2a877', near: 260, far: 1100, sun: '#ffcf9a', sunInt: 2.8, elev: 0.38, az: 2.6, hemiSky: '#ffd9b8', hemiGnd: '#6b5040', hemi: 0.55, env: 0.85, exposure: 1.05, bloom: [0.45, 1.0], stars: 0, disc: 'sun' },
    b_night: { top: '#070417', bot: '#3a1260', gnd: '#12081f', fog: '#1c0d36', near: 220, far: 1100, sun: '#a9b8ff', sunInt: 1.4, elev: 0.95, az: 1.4, hemiSky: '#6a5cff', hemiGnd: '#ff3fc8', hemi: 1.0, env: 1.1, exposure: 1.25, bloom: [0.85, 0.85], stars: 0.9, disc: 'moon', blobs: true },
    neon:   { top: '#05030f',""")
sub("""function applyTrackLight() {
    const L = TRACK_LIGHT[TRACKS[KT.id].theme], P = kart.player;""", """function applyTrackLight(L, focus) {""")
sub("    const focus = P ? P.pos : new V3(KX, 0, KZ);\n", "")
sub("    if (theme === 'neon') {\n        const cols = ['#ff2bd6',", "    if (theme === 'neon' || L.blobs) {\n        const cols = ['#ff2bd6',")
sub("    if (kart.active && KT.id) { applyTrackLight(); updateClockText(); return; }",
    """    if (brawl.active) { applyTrackLight(TRACK_LIGHT[BSTAGES[brawl.cfg.stage].light], new V3(BX, BY, BZ)); updateClockText(); return; }
    if (kart.active && KT.id) { applyTrackLight(TRACK_LIGHT[TRACKS[KT.id].theme], kart.player ? kart.player.pos : new V3(KX, 0, KZ)); updateClockText(); return; }""")
sub("    if (kart.active && KT.id) return TRACK_LIGHT[TRACKS[KT.id].theme].bloom;",
    "    if (brawl.active) return TRACK_LIGHT[BSTAGES[brawl.cfg.stage].light].bloom;\n    if (kart.active && KT.id) return TRACK_LIGHT[TRACKS[KT.id].theme].bloom;")

# ---------- the module + the Brawl Dome in town ----------
dome = """
// The Brawl Dome, east of the parking lot
function buildBrawlDome() {
    const cx = 196, cz = 72;
    solid(cx - 12, 0, cz - 12, cx + 12, 10, cz + 12, cmat('#3b2a5a'));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(17, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#6a3cc8', roughness: 0.25, metalness: 0.4 }));
    dome.scale.y = 0.62; dome.position.set(cx, 10, cz); dome.castShadow = true; scene.add(dome);
    const ringM = new THREE.MeshStandardMaterial({ color: '#b56cff', emissive: '#b56cff', emissiveIntensity: 1.2 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(17, 0.35, 8, 64), ringM); ring.rotation.x = Math.PI / 2; ring.position.set(cx, 10.1, cz); scene.add(ring);
    deco(cx - 12.2, 0, cz - 4, cx - 11.9, 7, cz + 4, cmat('#120a20'));
    for (const dz of [-4.6, 4.6]) { const pil = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8, 0.8), ringM); pil.position.set(cx - 12.3, 4, cz + dz); scene.add(pil); }
    const t = signTex('WOBBLE BRAWL', 'PRESS E TO FIGHT', '#7a3cff');
    addSign(cx - 12.35, 8.6, cz, 18, 2.2, t, -Math.PI / 2);
    // a champion statue by the door, fists glowing
    const av = buildAvatar(randomAvatar('Champion')); av.root.position.set(cx - 18, 2.2, cz + 9); av.root.rotation.y = -Math.PI / 2; scene.add(av.root);
    for (let i = 0; i < 20; i++) animateAvatar(av, 'cheer', 0.1, 0, 0, 0.3);
    const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6a2b').multiplyScalar(2.4) });
    for (const arm of [av.armL, av.armR]) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), fm); s.position.y = -2.1; arm.add(s); }
    solid(cx - 19.6, 0, cz + 7.4, cx - 16.4, 2.2, cz + 10.6, cmat('#9aa0ab'));
    interacts.push({ pos: new V3(cx - 16, 0, cz), r: 9, h: 6, text: 'Fight', obj: 'Wobble Brawl', act: () => openBrawlLobby() });
}
"""
sub("// =====================================================================\n//  MAIN LOOP", rd('brawl_js.txt') + dome + "\n// =====================================================================\n//  MAIN LOOP")
sub("    buildKartKiosk();\n    flushBatches();", "    buildKartKiosk();\n    buildBrawlDome();\n    flushBatches();")

# ---------- hooks into the town ----------
sub("    if (me.dead || arena.active || kart.active) return null;", "    if (me.dead || arena.active || kart.active || brawl.active) return null;")
sub("&& !(this.isPlayer && kart.active);", "&& !(this.isPlayer && (kart.active || brawl.active));")
sub("""        if (!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden')) { startArena(); return; }
    }""", """        if (!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden')) { startArena(); return; }
        if (!$('brawlLobby').classList.contains('hidden') || !$('brawlResults').classList.contains('hidden')) { startBrawl(); return; }
    }
    if (!$('brawlLobby').classList.contains('hidden') && brawlLobbyKey(e)) return;
    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) { $('brawlLobby').classList.add('hidden'); recalcUi(); return; }
    if (e.code === 'Escape' && !$('brawlResults').classList.contains('hidden')) { leaveBrawl(); return; }""")
sub("    if (kart.active) { kartKey(e); return; }\n", "    if (brawl.active) { brawlKey(e); return; }\n    if (kart.active) { kartKey(e); return; }\n")
sub("(arena.active && ['KeyC', 'ControlLeft', 'KeyQ', 'KeyG', 'KeyR'].includes(e.code))", "(arena.active && ['KeyC', 'ControlLeft', 'KeyQ', 'KeyG', 'KeyR'].includes(e.code)) || (brawl.active && ['KeyQ', 'KeyG', 'KeyF', 'KeyR', 'KeyJ', 'KeyK', 'KeyL', 'ShiftLeft'].includes(e.code))")
# mouse
sub("""    if (arena.active) {
        if (document.pointerLockElement !== canvas) { if (!isTouch) lockPointer(); return; }""", """    if (brawl.active) {
        if (document.pointerLockElement !== canvas) { if (!isTouch) lockPointer(); return; }
        if (e.button === 0) { brawl.q.m1 = true; brawl.m1Held = true; } else if (e.button === 2) brawl.blockMouse = true;
        return;
    }
    if (arena.active) {
        if (document.pointerLockElement !== canvas) { if (!isTouch) lockPointer(); return; }""")
sub("    if (arena.active && arena.pw) { if (e.button === 0) arena.pw.firing = false;", "    if (brawl.active) { if (e.button === 0) brawl.m1Held = false; else if (e.button === 2) brawl.blockMouse = false; return; }\n    if (arena.active && arena.pw) { if (e.button === 0) arena.pw.firing = false;")
sub("""    if (arena.active) {
        if (!locked) return;
        const zs""", """    if (brawl.active) {
        if (!locked) return;
        if (!brawl.lock) cam.yaw -= e.movementX * 0.0045 * settings.sens; cam.pitch = clamp(cam.pitch + e.movementY * 0.0035 * settings.sens, -0.75, 1.25);
        return;
    }
    if (arena.active) {
        if (!locked) return;
        const zs""")
sub("canvas.addEventListener('wheel', (e) => { if (!gameActive || uiOpen) return; e.preventDefault();", "canvas.addEventListener('wheel', (e) => { if (!gameActive || uiOpen) return; e.preventDefault(); if (brawl.active) return;")
sub("    if (arena.active && !document.pointerLockElement && !uiOpen && !arena.over && !chatFocused() && !isTouch) toggleMenu(true);",
    "    if (arena.active && !document.pointerLockElement && !uiOpen && !arena.over && !chatFocused() && !isTouch) toggleMenu(true);\n    if (brawl.active && !document.pointerLockElement && !uiOpen && brawl.phase !== 'over' && !isTouch) toggleMenu(true);\n    if (brawl.active && !document.pointerLockElement) { brawl.m1Held = false; brawl.blockMouse = false; }")
# menus
sub("|| !$('kartLobby').classList.contains('hidden') || !$('kartResults').classList.contains('hidden');",
    "|| !$('kartLobby').classList.contains('hidden') || !$('kartResults').classList.contains('hidden') || !$('brawlLobby').classList.contains('hidden') || !$('brawlResults').classList.contains('hidden');")
sub("    $('btnLeave').textContent = kart.active ? 'Leave Race' : arena.active ? 'Leave Arena' : 'Leave';", "    $('btnLeave').textContent = brawl.active ? 'Leave Brawl' : kart.active ? 'Leave Race' : arena.active ? 'Leave Arena' : 'Leave';")
sub("    else if (arena.active && !isTouch && gameActive) lockPointer();", "    else if ((arena.active || (brawl.active && brawl.phase !== 'over')) && !isTouch && gameActive) lockPointer();")
sub("$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (kart.active) leaveKart();", "$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (brawl.active) leaveBrawl(); else if (kart.active) leaveKart();")
sub("$('btnReset').addEventListener('click', () => { if (kart.active) {", "$('btnReset').addEventListener('click', () => { if (brawl.active) { toggleMenu(false); return; } if (kart.active) {")
sub("['Wobble Kart', 'Start arch south of the parking lot → <kbd>E</kbd>'],", "['Wobble Kart', 'Start arch south of the parking lot → <kbd>E</kbd>'], ['Wobble Brawl', 'Purple dome east of the parking lot → <kbd>E</kbd>'],")
sub(".inKart #chat { display: none !important; }", ".inKart #chat, .inBrawl #chat { display: none !important; }")
# loop
sub("        if (kart.active) kartStep(dt);\n        else if (arena.active)", "        if (brawl.active) brawlStep(dt);\n        else if (kart.active) kartStep(dt);\n        else if (arena.active)")
sub("        if (kart.active) { updateKartCamera(dt); updateKartHud(dt); }\n        else updateCamera(dt);",
    "        if (brawl.active) { brawlVisual(dt); updateBrawlCamera(dt); updateBrawlHud(dt); }\n        else if (kart.active) { updateKartCamera(dt); updateKartHud(dt); }\n        else updateCamera(dt);")

open(p, 'w', encoding='utf-8').write(s)
print('patched', len(s))

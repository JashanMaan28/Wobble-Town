"""Wobble Town: Laser Arena FPS minigame (arcade cabinet) + editable username."""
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

# ---------- styles + markup ----------
sub("        /* title + loading */", rd('arena_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('arena_html.txt') + '<div id="toast"></div>')
sub("renderer.toneMappingExposure = 1.0;", "renderer.toneMappingExposure = 1.0;\nrenderer.autoClear = false;")

# ---------- map + arcade cabinet ----------
sub("const seats = [];", "const seats = [];\nconst interacts = [];      // { pos, r, h, text, obj, act } things you can press E on")
sub("function bench(x, z, yaw) {", rd('arena_map.txt') + "function bench(x, z, yaw) {")
sub("    flushBatches();\n    buildGrid();\n}", "    buildArena();\n    flushBatches();\n    buildGrid();\n}")
sub("            deco(xc - 2.6, 3.4, -41.6, xc + 2.6, 3.5, -34.4, cmat('#ffffff'));",
    """            deco(xc - 2.6, 3.4, -41.6, xc + 2.6, 3.5, -34.4, cmat('#ffffff'));
            // the Laser Arena cabinet against the back wall
            solid(xc - 4.5, 0.5, ZB + 1, xc + 4.5, 11, ZB + 4.5, cmat('#15151c'));
            deco(xc - 3.6, 3.6, ZB + 4.5, xc + 3.6, 9.4, ZB + 4.62, cmat('#000000', { emissive: '#ff4b2b', ei: 0.9 }));
            deco(xc - 4.7, 11, ZB + 0.9, xc + 4.7, 11.5, ZB + 4.7, cmat('#ff4b2b', { emissive: '#ff4b2b', ei: 0.7 }));
            deco(xc - 3.4, 0.5, ZB + 4.6, xc + 3.4, 0.56, ZB + 10, cmat('#ff4b2b', { emissive: '#ff4b2b', ei: 0.5, noShadow: true }));
            addSign(xc, 6.5, ZB + 4.66, 6.8, 1.4, signTex('LASER ARENA', 'PRESS E TO PLAY', '#ff4b2b'));
            addSign(xc, 12.6, ZB + 4.75, 9, 1.6, signTex('LASER ARENA', '', '#15151c', '#ff4b2b'));
            interacts.push({ pos: new V3(xc, 0.5, ZB + 8.5), r: 7.5, h: 6.5, text: 'Play', obj: 'Laser Arena', act: () => openLobby() });""")

# ---------- prompts ----------
sub("    if (me.dead) return null;", "    if (me.dead || arena.active) return null;")
sub("    for (const s of seats) { if (s.by) continue;",
    "    for (const it of interacts) { const d = it.pos.distanceTo(me.pos); if (d < it.r && d < bd) { bd = d; best = { text: it.text, obj: it.obj, act: it.act, anchor: it.pos.clone().add(new V3(0, it.h || 4, 0)) }; } }\n    for (const s of seats) { if (s.by) continue;")

# ---------- Character hooks: hp, arena spawns, gun pose ----------
sub("        this.av = null; this.tag = null; this.rebuild();\n        people.push(this);",
    "        this.hp = 100; this.akills = 0; this.adeaths = 0; this.crouch = false; this.armed = false; this.aimPitch = 0; this.swingT = 0;\n        this.av = null; this.tag = null; this.rebuild();\n        if (!opts.noList) people.push(this);")
sub("        this.thumb = null;\n        this.sync();\n    }", "        this.thumb = null;\n        this.sync();\n        if (this.onRebuild) this.onRebuild();\n    }")
sub("    physics(dt, wish, jump) {", "    physics(dt, wish, jump, spd = WALK) {")
sub("const want = wish.clone().multiplyScalar(WALK);", "const want = wish.clone().multiplyScalar(spd);")
sub("    spawnPos() {\n", "    spawnPos() {\n        if (this.spawnFn) return this.spawnFn(this);\n")
sub("        if (this.isPlayer) { Sound.spawn(); cam.yaw = Math.PI; }",
    """        this.hp = 100; this.lastDmgT = -99;
        if (this.isPlayer) { Sound.spawn(); cam.yaw = this.spawnFn ? this.spawnYaw : Math.PI; if (arena.active && arena.pw) { const pw = arena.pw; for (const k of SLOTS) pw.ammo[k] = WEAPONS[k].mag || 0; pw.nades = 2; pw.reloadT = 0; pw.ads = 0; pw.swingT = 0; this.ff = 1.5; } }
        if (this.onRespawn) this.onRespawn();""")
sub("        this.tag.visible = false;\n        if (this.isPlayer) Sound.die();", "        this.tag.visible = false; this.av.root.visible = false;\n        if (this.isPlayer) Sound.die();")
sub("        animateAvatar(this.av, st, dt, this.phase, hs, t);",
    """        animateAvatar(this.av, st, dt, this.phase, hs, t);
        if (this.armed) {   // holding a laser: right arm aims, left arm supports
            const pch = this.aimPitch || 0;
            if (this.swingT > 0) { this.av.armR.rotation.x = -2.8 + (1 - this.swingT / 0.35) * 2.4; this.av.armR.rotation.z = 0; }
            else { this.av.armR.rotation.x = -1.57 + pch; this.av.armR.rotation.z = 0; }
            this.av.armL.rotation.x = -1.45 + pch; this.av.armL.rotation.z = -0.55;
        }""")
sub("if (this.chatT <= 0) { this.chatT = 20 + Math.random() * 40; const line = pick(BOT_LINES); ch.say(line); if (!ch.blocked) chatMsg(ch, line); }",
    "if (this.chatT <= 0) { this.chatT = 20 + Math.random() * 40; if (!arena.active) { const line = pick(BOT_LINES); ch.say(line); if (!ch.blocked) chatMsg(ch, line); } }")

# ---------- keyboard ----------
sub("    if (e.code === 'Escape') { if (!$('editor').classList.contains('hidden')) closeEditor();",
    "    if (e.code === 'Escape') { if (!$('arenaLobby').classList.contains('hidden')) { $('arenaLobby').classList.add('hidden'); recalcUi(); } else if (!$('editor').classList.contains('hidden')) closeEditor();")
sub("    if (!gameActive || uiOpen) return;\n    if (e.code === 'Slash')", "    if (!gameActive || uiOpen) return;\n    if (arena.active && e.code !== 'Slash') { arenaKey(e); return; }\n    if (e.code === 'Slash')")
sub("if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash'].includes(e.code)) e.preventDefault();",
    "if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash'].includes(e.code) || (arena.active && ['KeyC', 'ControlLeft', 'KeyQ', 'KeyG', 'KeyR'].includes(e.code))) e.preventDefault();")

# ---------- mouse ----------
sub("    canvas.focus();\n    if (!gameActive || uiOpen) return;\n    if (e.button === 2 ||",
    """    canvas.focus();
    if (!gameActive || uiOpen) return;
    if (arena.active) {
        if (document.pointerLockElement !== canvas) { if (!isTouch) lockPointer(); return; }
        if (e.button === 0) { arena.pw.firing = true; arena.pw.clicked = 6; } else if (e.button === 2) arena.pw.adsHeld = true;
        return;
    }
    if (e.button === 2 ||""")
sub("addEventListener('mouseup', (e) => {\n    if (e.button !== dragBtn) return;",
    "addEventListener('mouseup', (e) => {\n    if (arena.active && arena.pw) { if (e.button === 0) arena.pw.firing = false; else if (e.button === 2) arena.pw.adsHeld = false; return; }\n    if (e.button !== dragBtn) return;")
sub("    if (locked || dragBtn >= 0) { cam.yaw -= e.movementX * 0.0045 * settings.sens; cam.pitch = clamp(cam.pitch + e.movementY * 0.0035 * settings.sens, -1.3, 1.4); cam.user = 1.5; }",
    """    if (arena.active) {
        if (!locked) return;
        const zs = camera.fov / 70 * settings.sens;
        cam.yaw -= e.movementX * 0.0032 * zs; cam.pitch = clamp(cam.pitch + e.movementY * 0.0032 * zs, -1.45, 1.45);
        vm.swayX = clamp(vm.swayX - e.movementX * 0.00022, -0.05, 0.05); vm.swayY = clamp(vm.swayY + e.movementY * 0.00022, -0.05, 0.05);
        return;
    }
    if (locked || dragBtn >= 0) { cam.yaw -= e.movementX * 0.0045 * settings.sens; cam.pitch = clamp(cam.pitch + e.movementY * 0.0035 * settings.sens, -1.3, 1.4); cam.user = 1.5; }""")
sub("canvas.addEventListener('wheel', (e) => { if (!gameActive || uiOpen) return; e.preventDefault();",
    "canvas.addEventListener('wheel', (e) => { if (!gameActive || uiOpen) return; e.preventDefault(); if (arena.active) { if (arena.pw) { const i = SLOTS.indexOf(arena.pw.cur); switchWeapon(SLOTS[(i + (e.deltaY > 0 ? 1 : -1) + SLOTS.length) % SLOTS.length]); } return; }")

# ---------- camera ----------
sub("    cam.first = cam.distT < 1.2 && !me.car;", "    cam.first = arena.active ? !me.dead : (cam.distT < 1.2 && !me.car);")
sub("        camera.position.copy(me.pos).add(new V3(0, 4.7, 0));",
    "        cam.eye = lerp(cam.eye || 4.7, arena.active ? (me.crouch ? 3.1 : 4.55) : 4.7, 0.25);\n        camera.position.copy(me.pos).add(new V3(0, cam.eye, 0));")
sub("        let d = me.car ? Math.max(cam.dist, 16) : cam.dist;", "        let d = me.car ? Math.max(cam.dist, 16) : arena.active ? 16 : cam.dist;")
sub("    const wantLock = (cam.first || (cam.shiftLock && !me.car) || dragLocked) && gameActive && !uiOpen;",
    "    const wantLock = (arena.active || cam.first || (cam.shiftLock && !me.car) || dragLocked) && gameActive && !uiOpen;")
sub("    const phi = (clockMin - 360) / 1440 * Math.PI * 2, el = Math.sin(phi);",
    "    const lightMin = arena.active ? 14 * 60 : clockMin;   // the arena is always sunny\n    const phi = (lightMin - 360) / 1440 * Math.PI * 2, el = Math.sin(phi);")

# ---------- menu ----------
sub("    uiOpen = open || !$('editor').classList.contains('hidden') || !$('inspect').classList.contains('hidden');\n    if (open) { if (document.pointerLockElement) document.exitPointerLock(); showTab('people'); Sound.click(); }",
    "    recalcUi();\n    $('btnLeave').textContent = arena.active ? 'Leave Arena' : 'Leave';\n    if (open) { if (document.pointerLockElement) document.exitPointerLock(); showTab('people'); Sound.click(); }\n    else if (arena.active && !isTouch && gameActive) lockPointer();")
sub("$('btnLeave').addEventListener('click', () => { toggleMenu(false); leaveGame(); });",
    "$('btnLeave').addEventListener('click', () => { toggleMenu(false); if (arena.active) leaveArena(); else leaveGame(); });")
sub("$('btnReset').addEventListener('click', () => { toggleMenu(false); if (me.car) me.car.exit(); if (me.seat) standUp(me); me.die(); });",
    "$('btnReset').addEventListener('click', () => { toggleMenu(false); if (me.car) me.car.exit(); if (me.seat) standUp(me); if (arena.active && !me.dead) { me.adeaths++; centerMsg('You reset', 'Respawning…', 3); } me.die(); });")

# ---------- username ----------
sub("const DEFAULT_AVATAR = { name: 'Wobbler', ", "const DEFAULT_AVATAR = { name: 'Wobbler', user: '', ")
sub("    out.name = String(out.name || 'Wobbler').slice(0, 20);",
    "    out.name = String(out.name || 'Wobbler').slice(0, 20);\n    if (!/^[A-Za-z0-9_]{3,20}$/.test(out.user || '')) out.user = 'Wobbler' + Math.floor(1000 + Math.random() * 9000);")
sub("const saveAvatar = () => { try { localStorage.setItem(AKEY, JSON.stringify(myAvatar)); } catch (e) { /* ignore */ } };",
    "const saveAvatar = () => { try { localStorage.setItem(AKEY, JSON.stringify(myAvatar)); } catch (e) { /* ignore */ } };\nsaveAvatar();")
sub("""        w.innerHTML = `<div class="clabel">Display name</div><input class="namein" id="nameIn" maxlength="20" value="${esc(A.name)}" style="margin-top:8px"><p style="color:var(--sub);font-size:.82rem;margin-top:8px">Shown above your head and in chat.</p>`;""",
    """        w.innerHTML = `<div class="clabel">Display name</div><input class="namein" id="nameIn" maxlength="20" value="${esc(A.name)}" style="margin-top:8px"><p style="color:var(--sub);font-size:.82rem;margin-top:8px">Shown above your head and in chat.</p>
            <div class="clabel" style="margin-top:16px">Username</div><input class="namein" id="userIn" maxlength="20" value="${esc(A.user)}" style="margin-top:8px"><p id="userMsg" style="color:var(--sub);font-size:.82rem;margin-top:8px">Shown as @${esc(A.user)} in the people list · 3–20 letters, numbers or _</p>`;""")
sub("        inp.addEventListener('keydown', (e) => e.stopPropagation());\n    }",
    """        inp.addEventListener('keydown', (e) => e.stopPropagation());
        const uin = w.querySelector('#userIn'), msg = w.querySelector('#userMsg');
        uin.addEventListener('keydown', (e) => e.stopPropagation());
        uin.addEventListener('input', () => {
            const v = uin.value.trim();
            const taken = [...BOT_NAMES, ...ARENA_NAMES].some(([, u]) => u.toLowerCase() === v.toLowerCase());
            if (!/^[A-Za-z0-9_]{3,20}$/.test(v)) { msg.style.color = '#ff7b7b'; msg.textContent = 'Usernames need 3–20 letters, numbers or _ (no spaces)'; return; }
            if (taken) { msg.style.color = '#ff7b7b'; msg.textContent = 'That username is taken'; return; }
            A.user = v; saveAvatar(); if (me) me.user = v;
            msg.style.color = '#7dff9a'; msg.textContent = `Saved · you are @${v}`;
        });
    }""")
sub("    if (me) { me.cfg = myAvatar; me.rebuild(); }", "    if (me) { me.cfg = myAvatar; me.user = myAvatar.user; me.rebuild(); }")
sub("    const nm = myAvatar.name; myAvatar = fixAvatar(JSON.parse(JSON.stringify(inspecting.cfg))); myAvatar.name = nm; saveAvatar();",
    "    const nm = myAvatar.name, un = myAvatar.user; myAvatar = fixAvatar(JSON.parse(JSON.stringify(inspecting.cfg))); myAvatar.name = nm; myAvatar.user = un; saveAvatar();")
sub("$('edRandom').addEventListener('click', () => { const nm = myAvatar.name; myAvatar = randomAvatar(nm); edChanged(true); Sound.pop(); });",
    "$('edRandom').addEventListener('click', () => { const nm = myAvatar.name, un = myAvatar.user; myAvatar = randomAvatar(nm); myAvatar.user = un; edChanged(true); Sound.pop(); });")
sub("        me = new Character(myAvatar, { player: true, user: 'you' });", "        me = new Character(myAvatar, { player: true, user: myAvatar.user });")
sub("['People list', '<kbd>Tab</kbd>'],", "['People list', '<kbd>Tab</kbd>'], ['Laser Arena', 'Pixel Arcade → cabinet at the back → <kbd>E</kbd>'],")

# ---------- arena module + loop ----------
sub("// =====================================================================\n//  MAIN LOOP", rd('arena_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
sub("    if (me && gameActive) {\n        if (me.dead) me.updateDead(dt);", "    if (me && gameActive) {\n        if (arena.active) arenaStep(dt, inp);\n        else if (me.dead) me.updateDead(dt);")
sub("    for (const p of people) p.animate(dt, simT);", "    for (const p of people) p.animate(dt, simT);\n    if (arena.active) for (const b of arena.bots) b.ch.animate(dt, simT);")
sub("        updateCamera(dt);\n        curPrompt", "        updateCamera(dt);\n        if (arena.active) { updateVM(dt); updateArenaHud(dt); }\n        curPrompt")
sub("    renderer.render(scene, camera);\n    fpsN++;",
    "    updateArenaFx(dt);\n    renderer.clear();\n    renderer.render(scene, camera);\n    if (arena.active && !me.dead) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }\n    fpsN++;")

open(p, 'w', encoding='utf-8').write(s)
print('patched')

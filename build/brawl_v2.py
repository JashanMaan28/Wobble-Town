"""Brawl v2: energy bar, team outlines, readable damage tags, Small/Big maps, keyboard-only play with lock-on."""
import os
here = os.path.dirname(os.path.abspath(__file__))
def edit(name, pairs):
    p = os.path.join(here, name); s = open(p, encoding='utf-8').read()
    for a, b in pairs:
        c = s.count(a)
        assert c == 1, (name, c, a[:100])
        s = s.replace(a, b)
    open(p, 'w', encoding='utf-8').write(s)

# ======================= JS =======================
edit('brawl_js.txt', [
    # config gets a map size
    ("cfg: { champ: 'blaze', mode: 'solo', count: 4, stage: 'temple', diff: 'normal' }", "cfg: { champ: 'blaze', mode: 'solo', count: 4, stage: 'temple', diff: 'normal', size: 'small' }, lock: null"),
    # energy constants + spend helper
    ("const BDIFF = {", """// Energy: one bar that pays for sprinting, dashing, jumping and blocking. It refills on the ground (slowly in the air).
const EN = { regen: 32, airRegen: 6, delay: 0.55, jump: 5, airJump: 14, airJumpUp: 6, dash: 20, airDashUp: 6, sprint: 16, block: 12, blockHit: 2.6, jumpGap: 0.35, dashGap: 0.5 };
function bSpend(f, n) { if (f.en < n) { f.enFail = 0.35; return false; } f.en -= n; f.enT = 0; return true; }
const BSIZE = { small: 1, big: 1.55 };
const BDIFF = {"""),
    # blocking now drains energy
    ("""    // blocking (facing the hit) soaks most of it but chips the guard
    if (t.block && !s.unblock && fwdOf(t.yaw).dot(dir) < -0.1) {
        t.guard -= s.dmg * 3.4; t.pct += s.dmg * 0.15; t.vel.addScaledVector(dir, 6 + (s.kb || 0) * 0.15);
        bburst(hp.addScaledVector(dir, -1.4), '#7fd4ff', 8, 14, 0.4, 0.3); bsnd('block', t.pos);
        if (t.guard <= 0) { t.guard = 0; t.block = false; t.gbreak = 1.4; t.stun = 1.3; bCancel(t); t.act = null; bburst(hp, '#ffffff', 22, 22, 0.6, 0.6); bsnd('heavy', t.pos); if (t.isPlayer) brawlMsg('GUARD BREAK', '', 1); }
        return true;
    }""", """    // blocking (facing the hit) soaks most of it, but every blocked hit costs energy
    if (t.block && !s.unblock && fwdOf(t.yaw).dot(dir) < -0.1) {
        t.en -= s.dmg * EN.blockHit; t.enT = 0; t.pct += s.dmg * 0.15; t.vel.addScaledVector(dir, 6 + (s.kb || 0) * 0.15);
        bburst(hp.addScaledVector(dir, -1.4), '#7fd4ff', 8, 14, 0.4, 0.3); bsnd('block', t.pos);
        if (t.en <= 0) bGuardBreak(t);
        return true;
    }"""),
    ("function bApplyHit(a, t, s, from) {", """function bGuardBreak(t) {
    t.en = 0; t.block = false; t.gbreak = 1.3; t.stun = 1.2; bCancel(t); t.act = null;
    bburst(chest(t, 3), '#ffffff', 22, 22, 0.6, 0.6); bsnd('heavy', t.pos); if (t.isPlayer) brawlMsg('GUARD BREAK', 'out of energy', 1);
}
function bApplyHit(a, t, s, from) {"""),
    # fighters: outline, team tags, energy fields
    ("    let tag = null;\n    if (!o.isPlayer) { tag = document.createElement('div'); tag.className = 'btag' + (brawl.cfg.mode !== 'solo' ? ' t' + o.team : ''); tag.innerHTML = `<span>${esc(o.name)}</span><b>0%</b>`; $('bTags').appendChild(tag); }",
     """    const olM = o.outline ? bOutline(av, o.outline) : null;
    let tag = null;
    if (!o.isPlayer) { tag = document.createElement('div'); tag.className = 'btag ' + (o.ally ? 'ally' : 'enemy'); tag.innerHTML = `<span>${o.ally ? '🛡 ' : ''}${esc(o.name)}</span><b>0%</b>`; $('bTags').appendChild(tag); }"""),
    ("return { ...o, C, el, av, fistM, ringM, auraM, aura, shieldM, shield, iceM, ice, tag, pos: new V3(), vel: new V3(), yaw: 0, ground: false, jumps: 0, airDash: false,",
     "return { ...o, C, el, av, fistM, ringM, auraM, aura, shieldM, shield, iceM, ice, olM, tag, pos: new V3(), vel: new V3(), yaw: 0, ground: false, jumps: 0, airDashes: 0, en: 100, enT: 9, enFail: 0, jumpCD: 0, sprinting: false,"),
    ("block: false, guard: 100, gbreak: 0,", "block: false, gbreak: 0,"),
    ("    [f.fistM, f.ringM, f.auraM, f.shieldM, f.iceM].forEach(m => m.dispose());", "    [f.fistM, f.ringM, f.auraM, f.shieldM, f.iceM, f.olM].forEach(m => m && m.dispose());"),
    ("function disposeFighter(f) {", """// cartoon outline: a slightly bigger back-faced copy of every body part (red = enemy, blue = teammate)
function bOutline(av, col) {
    const m = new THREE.MeshBasicMaterial({ color: hdr(col, 1.4), side: THREE.BackSide }), sz = new V3(), c = new V3(), T = 0.17;
    for (const p of av.parts) {
        const ms = Array.isArray(p.material) ? p.material : [p.material];
        if (!p.geometry || ms.some(x => x.transparent)) continue;
        const g = p.geometry; if (!g.boundingBox) g.computeBoundingBox(); g.boundingBox.getSize(sz); g.boundingBox.getCenter(c);
        const o = new THREE.Mesh(g, m), k = (v, s) => 1 + 2 * T / Math.max(0.05, v * Math.abs(s));
        o.scale.set(k(sz.x, p.scale.x), k(sz.y, p.scale.y), k(sz.z, p.scale.z));
        o.position.set(c.x * (1 - o.scale.x), c.y * (1 - o.scale.y), c.z * (1 - o.scale.z));
        p.add(o);
    }
    return m;
}
function disposeFighter(f) {"""),
    # jumps + dashes cost energy and can repeat
    ("""function bJump(f) {
    if (f.ground) { f.vel.y = 40 * (f.C.jump || 1); f.ground = false; bsnd('jump', f.pos); }
    else if (f.jumps < 1) { f.jumps++; f.vel.y = 37 * (f.C.jump || 1); bRing(f.pos, '#ffffff', 4, 0.3, 1.4); bsnd('jump', f.pos); }
}
function bDash(f, wish) {
    if (f.dashCD > 0 || f.act || (!f.ground && f.airDash)) return;
    const d = wish.lengthSq() > 0.01 ? flat(wish) : fwdOf(f.yaw);
    f.dashDir.copy(d); f.dashT = 0.17; f.dashCD = 1.3; f.inv = Math.max(f.inv, 0.17); if (!f.ground) { f.airDash = true; f.vel.y = Math.max(f.vel.y, 4); }""",
     """// air jumps get pricier each time (14, 20, 26...) so recovering is possible but not endless
const bAirJumpCost = (f) => EN.airJump + EN.airJumpUp * f.jumps;
const bAirDashCost = (f) => EN.dash + (f.ground ? 0 : EN.airDashUp * f.airDashes);
function bJump(f) {
    if (f.jumpCD > 0) return;
    if (f.ground) { if (!bSpend(f, EN.jump)) return; f.vel.y = 40 * (f.C.jump || 1); f.ground = false; f.jumpCD = 0.2; bsnd('jump', f.pos); }
    else { if (!bSpend(f, bAirJumpCost(f))) return; f.jumps++; f.jumpCD = EN.jumpGap; f.vel.y = Math.max(f.vel.y, 37 * (f.C.jump || 1) * Math.max(0.72, 1 - 0.07 * (f.jumps - 1))); bRing(f.pos, '#ffffff', 4, 0.3, 1.4); bsnd('jump', f.pos); }
}
function bDash(f, wish) {
    if (f.dashCD > 0 || f.act) return;
    if (!bSpend(f, bAirDashCost(f))) return;
    const d = wish.lengthSq() > 0.01 ? flat(wish) : fwdOf(f.yaw);
    f.dashDir.copy(d); f.dashT = 0.17; f.dashCD = EN.dashGap; f.inv = Math.max(f.inv, 0.17); if (!f.ground) { f.airDashes++; f.vel.y = Math.max(f.vel.y, 4); }"""),
    ("if (ground && !f.ground) { f.jumps = 0; f.airDash = false; f.tumble = 0;", "if (ground && !f.ground) { f.jumps = 0; f.airDashes = 0; f.tumble = 0;"),
    # step: energy regen, sprint, block drain
    ("    f.gbreak = Math.max(0, f.gbreak - dt); f.comboT = Math.max(0, f.comboT - dt); f.hitT = Math.max(0, f.hitT - dt);",
     "    f.gbreak = Math.max(0, f.gbreak - dt); f.comboT = Math.max(0, f.comboT - dt); f.hitT = Math.max(0, f.hitT - dt); f.jumpCD = Math.max(0, f.jumpCD - dt); f.enFail = Math.max(0, f.enFail - dt);"),
    ("""    f.block = free && I.block && !f.act && f.gbreak <= 0 && f.guard > 0 && f.dashT <= 0 && f.ground;
    if (!f.block) f.guard = Math.min(100, f.guard + dt * 20);""",
     """    f.block = free && I.block && !f.act && f.gbreak <= 0 && f.en > 0 && f.dashT <= 0 && f.ground;
    f.sprinting = free && !!I.sprint && I.wish.lengthSq() > 0.01 && !f.block && !f.act && f.en > 0;
    if (f.block) { f.en -= EN.block * dt; f.enT = 0; if (f.en <= 0) bGuardBreak(f); }
    else if (f.sprinting) { f.en = Math.max(0, f.en - EN.sprint * dt); f.enT = 0; if (f.ground && Math.random() < 0.35) bfx(f.pos.clone().add(new V3(0, 0.4, 0)), new V3((Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4), 0.35, 0.5, hdr('#ffffff', 0.6), 0, 1); }
    f.enT += dt; if (f.enT > EN.delay && !f.block && !f.sprinting) f.en = Math.min(100, f.en + dt * (f.ground ? EN.regen : EN.airRegen));"""),
    ("    const spd = f.C.speed * (f.slowT > 0 ? 0.55 : 1) * (f.fadeT > 0 ? 1.35 : 1) * (f.block ? 0.25 : 1) * (f.act ? f.act.mv : 1);",
     "    const spd = f.C.speed * (f.slowT > 0 ? 0.55 : 1) * (f.fadeT > 0 ? 1.35 : 1) * (f.block ? 0.25 : 1) * (f.act ? f.act.mv : 1) * (f.sprinting ? 1.45 : 1);"),
    ("        if (f.isPlayer && !brawl.auto) f.yaw = cam.yaw + Math.PI;", "        if (f.isPlayer && !brawl.auto) f.yaw = cam.yaw + Math.PI;"),
    ("    if (ry < -70 || ry > 150 || Math.hypot(rx, rz) > 185) bKO(f);", "    if (ry < -70 || ry > 150 || Math.hypot(rx, rz) > brawl.S.R + 150) bKO(f);"),
    ("f.slowT = 0; f.guard = 100; f.tumble = 0;", "f.slowT = 0; f.en = 100; f.enT = 9; f.tumble = 0;"),
    ("    f.pos.set(BX + sp[0], BY + 24, BZ + sp[1]); f.vel.set(0, -8, 0);", "    f.pos.set(BX + sp[0], BY + 24, BZ + sp[1]); f.vel.set(0, -8, 0); if (f.isPlayer && brawl.lock === null) brawl.lockWas = null;"),
    # aiming: lock-on target first; without a mouse, aim assist is much wider
    ("""function bPlayerAim(f) {
    const cf = new V3(); camera.getWorldDirection(cf); const cp = camera.position;
    let best = null, ba = 0.2;""", """function bPlayerAim(f) {
    if (brawl.lock && !brawl.lock.dead) return bAim(f, brawl.lock);
    const cf = new V3(); camera.getWorldDirection(cf); const cp = camera.position;
    let best = null, ba = document.pointerLockElement === canvas ? 0.2 : 0.9;"""),
    # player input: no mouse lock needed; arrows are the camera, WASD moves; J/K for punch/block
    ("""    const k = keys, on = !uiOpen && document.pointerLockElement === canvas;
    const x = on ? (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) : 0, y = on ? (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) : 0;""",
     """    const k = keys, on = !uiOpen;
    const x = on ? (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) : 0, y = on ? (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) : 0;"""),
    ("    if (!on) return { wish, jump: false, dash: false, m1: false, ab: -1, ult: false, block: false, aim: () => bPlayerAim(f) };\n    return { wish, jump: !!q.jump, dash: !!q.dash, m1: !!q.m1 || brawl.m1Held, ab: B && brawl.buf ? B.ab : -1, ult: !!(B && brawl.buf && B.ult), block: !!(k.KeyF || brawl.blockMouse), aim: () => bPlayerAim(f) };",
     "    if (!on) return { wish, jump: false, dash: false, m1: false, ab: -1, ult: false, block: false, sprint: false, aim: () => bPlayerAim(f) };\n    return { wish, jump: !!q.jump, dash: !!q.dash, m1: !!q.m1 || brawl.m1Held || !!k.KeyJ, ab: B && brawl.buf ? B.ab : -1, ult: !!(B && brawl.buf && B.ult), block: !!(k.KeyF || k.KeyK || brawl.blockMouse), sprint: !!(k.ShiftLeft || k.ShiftRight), aim: () => bPlayerAim(f) };"),
    # bots play by the same energy rules
    ("    const A = f.ai, I = { wish: new V3(), jump: false, dash: false, m1: false, ab: -1, ult: false, block: false, aim: null };",
     "    const A = f.ai, I = { wish: new V3(), jump: false, dash: false, m1: false, ab: -1, ult: false, block: false, sprint: false, aim: null };"),
    ("""            if (f.jumps < 1 && !f.ground) I.jump = true;
            else if (f.cds[f.C.rec] <= 0""", """            if (!f.ground && f.jumpCD <= 0 && f.en >= bAirJumpCost(f) && (f.jumps < 2 || f.pos.y < H.P.top - 2)) I.jump = true;
            else if (f.cds[f.C.rec] <= 0"""),
    ("            else if (!f.airDash && f.dashCD <= 0) I.dash = true;", "            else if (f.dashCD <= 0 && f.en >= bAirDashCost(f) + 10 && Math.hypot(H.cx - f.pos.x, H.cz - f.pos.z) > 20) I.dash = true;"),
    ("    I.block = A.blockT > 0 && f.guard > 25;", "    I.block = A.blockT > 0 && f.en > 25;"),
    ("    else if (!f.ground && f.vel.y < 0 && dy > 2 && f.jumps < 1 && Math.random() < dt * 4) I.jump = true;\n    if (d > 18 && d < 40 && f.ground && Math.random() < dt * 0.6 * f.skill) I.dash = true;",
     "    else if (!f.ground && f.vel.y < 0 && dy > 2 && f.jumps < 1 && f.en > 40 && Math.random() < dt * 4) I.jump = true;\n    if (d > 18 && d < 40 && f.ground && f.en > 50 && Math.random() < dt * 0.6 * f.skill) I.dash = true;\n    I.sprint = d > 14 && f.en > 45 && f.ground;"),
    # outline hides while faded
    ("    f.av.mats.forEach((m, i) => { m.transparent = on || f.matT[i]; m.opacity = on ? 0.22 : 1; m.needsUpdate = true; });",
     "    f.av.mats.forEach((m, i) => { m.transparent = on || f.matT[i]; m.opacity = on ? 0.22 : 1; m.needsUpdate = true; });\n    if (f.olM) f.olM.visible = !on;"),
    ("f.shield.visible = f.block; f.shieldM.opacity = 0.15 + 0.4 * f.guard / 100;", "f.shield.visible = f.block; f.shieldM.opacity = 0.15 + 0.4 * f.en / 100;"),
    # sprint animation: legs/arms pump faster
    ("    f.walkPh += dt * hs * 0.55;", "    f.walkPh += dt * hs * (f.sprinting ? 0.48 : 0.55);"),
    # camera: arrow keys turn it, lock-on swings it behind you toward the target
    ("""    cam.target.lerp(focus, 1 - Math.pow(1e-6, dt));
    const off = new V3(Math.sin(cam.yaw) * Math.cos(cam.pitch),""", """    cam.target.lerp(focus, 1 - Math.pow(1e-6, dt));
    if (!uiOpen) {
        const ks = 2.4 * Math.min(2, settings.sens);
        if (keys.ArrowUp) cam.pitch = clamp(cam.pitch - dt * ks * 0.55, -0.75, 1.25);
        if (keys.ArrowDown) cam.pitch = clamp(cam.pitch + dt * ks * 0.55, -0.75, 1.25);
        if (brawl.lock && (brawl.lock.dead || P.dead)) { const was = brawl.lock; brawl.lock = null; if (!P.dead) bLockNext(was); }
        if (brawl.lock) { const T = brawl.lock, want = Math.atan2(P.pos.x - T.pos.x, P.pos.z - T.pos.z); cam.yaw = angLerp(cam.yaw, want, 1 - Math.pow(0.004, dt)); if (cam.pitch < 0.15) cam.pitch = lerp(cam.pitch, 0.2, dt * 3); }
        else { if (keys.ArrowLeft) cam.yaw += dt * ks; if (keys.ArrowRight) cam.yaw -= dt * ks; }
    }
    const off = new V3(Math.sin(cam.yaw) * Math.cos(cam.pitch),"""),
    ("function updateBrawlCamera(dt) {", """// lock-on (R): the camera keeps your target in front of you and every attack aims at them
function bLockNext(prev) {
    const P = brawl.player; if (!P) return;
    const en = bEnemies(P).filter(t => !t.dead).sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos));
    if (!en.length) { brawl.lock = null; return; }
    const i = prev ? en.indexOf(prev) : -1;
    brawl.lock = en[(i + 1) % en.length];
}
function bToggleLock() {
    const P = brawl.player; if (!P || P.dead) return;
    if (brawl.lock) { brawl.lock = null; Sound.click(); return; }
    const cf = new V3(); camera.getWorldDirection(cf);
    let best = null, bs = 1e9;
    for (const t of bEnemies(P)) { if (t.dead) continue; const v = t.pos.clone().sub(P.pos), s = v.length() * (1.6 - flat(v).dot(flat(cf))); if (s < bs) { bs = s; best = t; } }
    brawl.lock = best; if (best) Sound.pop();
}
function updateBrawlCamera(dt) {"""),
    # HUD: energy bar, team cards, readable tags, lock reticle
    ("""    $('bCards').innerHTML = brawl.fighters.map((f, i) => `<div class="bcard ${f.isPlayer ? 'me' : ''} ${solo ? '' : 't' + f.team}" id="bc${i}" style="--c:${f.color}"><img src="${thumbnail(f.cfg, 'head')}" alt=""><div class="el" style="color:${f.el}">${f.C.icon}</div><div class="nm">${esc(f.name)}</div><div class="pc">0<small>%</small></div><div class="st"></div></div>`).join('');""",
     """    const card = (f) => `<div class="bcard ${f.isPlayer ? 'me' : ''} ${solo ? '' : f.ally || f.isPlayer ? 'ally' : 'enemy'}" id="bc${brawl.fighters.indexOf(f)}" style="--c:${f.color}"><img src="${thumbnail(f.cfg, 'head')}" alt=""><div class="el" style="color:${f.el}">${f.C.icon}</div><div class="tg">${f.isPlayer ? 'YOU' : solo ? '' : f.ally ? 'ALLY' : 'ENEMY'}</div><div class="nm">${esc(f.name)}</div><div class="pc">0<small>%</small></div><div class="st"></div></div>`;
    const mine = brawl.fighters.filter(f => f.isPlayer || f.ally), others = brawl.fighters.filter(f => !(f.isPlayer || f.ally));
    $('bCards').innerHTML = solo ? brawl.fighters.map(card).join('') : `<div class="bside ally"><div class="bsl">YOUR TEAM</div>${mine.map(card).join('')}</div><div class="bvs">VS</div><div class="bside enemy"><div class="bsl">ENEMY TEAM</div>${others.map(card).join('')}</div>`;"""),
    ("""else { f.tag.style.display = ''; f.tag.style.left = ((_bp.x + 1) / 2 * innerWidth) + 'px'; f.tag.style.top = ((1 - _bp.y) / 2 * innerHeight) + 'px'; const b = f.tag.querySelector('b'); if (b.dataset.p !== String(p)) { b.dataset.p = p; b.textContent = p + '%'; b.style.color = pctCol(p); } }""",
     """else {
                f.tag.style.display = ''; f.tag.style.left = ((_bp.x + 1) / 2 * innerWidth) + 'px'; f.tag.style.top = ((1 - _bp.y) / 2 * innerHeight) + 'px';
                const dist = camera.position.distanceTo(f.pos); f.tag.style.setProperty('--s', clamp(1.35 - dist / 110, 0.7, 1.15).toFixed(2));
                const b = f.tag.querySelector('b'); if (b.dataset.p !== String(p)) { const up = p > +(b.dataset.p || 0); b.dataset.p = p; b.textContent = p + '%'; b.style.color = pctCol(p); b.classList.toggle('hot', p >= 110); if (up) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); } }
                f.tag.classList.toggle('locked', brawl.lock === f);
            }"""),
    ("""    $('bGuard').style.width = P.guard + '%'; $('bGuard').style.background = P.gbreak > 0 ? '#ff4b4b' : '#7fd4ff';
    $('bDash').style.width = (100 - P.dashCD / 1.3 * 100) + '%';""",
     """    $('bEn').style.width = P.en + '%'; $('bEnN').textContent = Math.floor(P.en);
    const eb = $('bEnBar'); eb.classList.toggle('low', P.en < 25); eb.classList.toggle('fail', P.enFail > 0); eb.classList.toggle('use', P.enT < 0.3);
    const lk = $('bLockR'), L = brawl.lock;
    if (L && !L.dead) { _bp.copy(L.pos); _bp.y += 3; _bp.project(camera); if (_bp.z < 1) { lk.style.display = ''; lk.style.left = ((_bp.x + 1) / 2 * innerWidth) + 'px'; lk.style.top = ((1 - _bp.y) / 2 * innerHeight) + 'px'; } else lk.style.display = 'none'; } else lk.style.display = 'none';"""),
    ("    $('bClick').classList.toggle('hidden', document.pointerLockElement === canvas || uiOpen || brawl.phase === 'over' || isTouch);",
     "    $('bClick').classList.toggle('hidden', document.pointerLockElement === canvas || uiOpen || brawl.phase === 'over' || isTouch || brawl.kbUsed);"),
    # percent colours: white -> yellow -> orange -> blood red by 110%
    ("const pctCol = (p) => p < 1 ? '#ffffff' : `hsl(${Math.max(0, 55 - p * 0.42)}, ${Math.min(100, 40 + p)}%, ${lerp(88, 55, Math.min(1, p / 140))}%)`;",
     "const pctCol = (p) => p < 1 ? '#ffffff' : p >= 110 ? '#ff1a1a' : `hsl(${Math.max(0, 58 - p * 0.55)}, 100%, ${lerp(92, 52, Math.min(1, p / 110))}%)`;"),
    # map size: stages are built at 1x and stretched sideways for Big
    ("""function bUseStage(id) {
    for (const [k, S] of Object.entries(brawl.stages)) S.group.visible = k === id;
    if (!brawl.stages[id]) { const g = new THREE.Group(); scene.add(g); const S = BSTAGES[id].build(g); S.group = g; brawl.stages[id] = S; }
    brawl.S = brawl.stages[id]; brawl.S.group.visible = true;
}""", """function bUseStage(id, size) {
    const key = id + ':' + size, k = BSIZE[size] || 1;
    for (const [n, S] of Object.entries(brawl.stages)) S.group.visible = n === key;
    if (!brawl.stages[key]) {
        // outer group sits on the stage center and stretches x/z; the inner one undoes the offset
        const outer = new THREE.Group(), g = new THREE.Group(); outer.position.set(BX, 0, BZ); outer.scale.set(k, 1, k); g.position.set(-BX, 0, -BZ); outer.add(g); scene.add(outer);
        const S = BSTAGES[id].build(g), tx = (x) => BX + (x - BX) * k, tz = (z) => BZ + (z - BZ) * k;
        S.plats = S.plats.map(P => P.cyl ? { ...P, x: tx(P.x), z: tz(P.z), r: P.r * k } : { ...P, x0: tx(P.x0), x1: tx(P.x1), z0: tz(P.z0), z1: tz(P.z1) });
        S.spawns = S.spawns.map(([x, z]) => [x * k, z * k]); S.R *= k; S.k = k; S.group = outer;
        brawl.stages[key] = S;
    }
    brawl.S = brawl.stages[key]; brawl.S.group.visible = true;
}"""),
    ("    const cf = brawl.cfg; bUseStage(cf.stage); bfxInit();", "    const cf = brawl.cfg; bUseStage(cf.stage, cf.size); bfxInit();"),
    ("sp = S === brawl.stages.twin ? [side * (24 + k * 6), (k - 1) * 9] : [side * (14 + (k % 2) * 6), (k - 1) * 10]; }",
     "sp = cf.stage === 'twin' ? [side * (24 + k * 6) * S.k, (k - 1) * 9 * S.k] : [side * (14 + (k % 2) * 6) * S.k, (k - 1) * 10 * S.k]; }"),
    # outline colours + ally flag when making fighters
    ("const f = makeFighter({ id: i, cfg: isPlayer ? myAvatar : randomAvatar(disp), champ, team, isPlayer, name: disp, user,",
     "const ally = !isPlayer && cf.mode !== 'solo' && team === 0;\n        const f = makeFighter({ id: i, cfg: isPlayer ? myAvatar : randomAvatar(disp), champ, team, isPlayer, ally, outline: isPlayer ? null : ally ? '#3b8cff' : '#ff2b2b', name: disp, user,"),
    ("    brawlMsg('GET READY', `${P.C.icon} ${P.C.name} · ${BSTAGES[cf.stage].name}`, 1.2);",
     "    brawl.lock = null; brawl.kbUsed = false;\n    brawlMsg('GET READY', cf.mode === 'solo' ? `${P.C.icon} ${P.C.name} · everyone outlined in red is an enemy` : `${P.C.icon} ${P.C.name} · you're on <span style=\"color:#6aa8ff\">BLUE</span> · enemies are outlined <span style=\"color:#ff4b4b\">RED</span>`, 1.8);"),
    ("brawl.timers = []; BFX.list.length = 0; brawl.q = {}; brawl.buf = null;", "brawl.timers = []; BFX.list.length = 0; brawl.q = {}; brawl.buf = null; brawl.lock = null;"),
    # lobby: map size + arrow keys pick a champion
    ("    bSeg($('bbDiff'), 'diff', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]);",
     "    bSeg($('bbDiff'), 'diff', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]);\n    bSeg($('bbSize'), 'size', [['small', 'Small'], ['big', 'Big']]);"),
    ("C.moves.map((m, i) => `<kbd>${i + 1}</kbd> <b>${m.icon} ${m.name}</b> · ${m.desc}`).join('<br>')", "C.moves.map((m, i) => `<kbd>${i + 1}</kbd> <b>${m.icon} ${m.name}</b> · ${m.desc}`).join('<br>')"),
    ("<br><kbd>Click</kbd> <b>Combo</b>: 4 hits, the last one launches<br>`", "<br><kbd>Click</kbd>/<kbd>J</kbd> <b>Combo</b>: 4 hits, the last one launches<br>`"),
    # keys
    ("""function brawlKey(e) {
    const c = e.code, q = brawl.q;
    if (c === 'Space') q.jump = true;
    else if (c === 'KeyQ' || c === 'ShiftLeft' || c === 'ShiftRight') q.dash = true;""", """function brawlKey(e) {
    const c = e.code, q = brawl.q;
    if (c !== 'Space' && document.pointerLockElement !== canvas) brawl.kbUsed = true;
    if (c === 'Space') q.jump = true;
    else if (c === 'KeyQ' || c === 'KeyL') q.dash = true;
    else if (c === 'KeyR') bToggleLock();
    else if (c === 'Tab') { if (brawl.lock) bLockNext(brawl.lock); else bToggleLock(); }"""),
    ("$('bClick').addEventListener('click', () => lockPointer());", """$('bClick').addEventListener('click', () => lockPointer());
function brawlLobbyKey(e) {
    if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return false;
    const i = CHAMP_ORDER.indexOf(brawl.cfg.champ), n = CHAMP_ORDER.length;
    brawl.cfg.champ = CHAMP_ORDER[(i + (e.code === 'ArrowRight' ? 1 : n - 1)) % n]; saveBrawlCfg(); Sound.click(); renderBrawlLobby(); return true;
}"""),
    ("const bAirJumpCost", "const bAirJumpCost"),
])
# results table: team colours read better too
edit('brawl_js.txt', [("rows.map((f, i) => `<div class=\"atrow ${f.isPlayer ? 'me' : ''} ${solo ? '' : 't' + f.team}\">", "rows.map((f, i) => `<div class=\"atrow ${f.isPlayer ? 'me' : ''} ${solo ? '' : 't' + (f.team === 0 ? 0 : 1)}\">")])

# ======================= HTML =======================
edit('brawl_html.txt', [
    ("""    <div id="bLeft">
        <div>GUARD</div><div class="bar"><div id="bGuard"></div></div>
        <div>DASH</div><div class="bar"><div id="bDash"></div></div>
        <div id="bHint"><kbd>WASD</kbd> move · <kbd>Space</kbd> jump ×2 · <kbd>Click</kbd> punch combo<br><kbd>1</kbd>–<kbd>4</kbd> powers · <kbd>G</kbd> ultimate · <kbd>Q</kbd> dash · hold <kbd>F</kbd> block</div>
    </div>""", """    <div id="bLockR"></div>
    <div id="bLeft">
        <div class="enl"><span>⚡ ENERGY</span><b id="bEnN">100</b></div>
        <div class="enbar" id="bEnBar"><div id="bEn"></div><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i></div>
        <div id="bHint"><kbd>WASD</kbd> move · <kbd>Space</kbd> jump (again in the air) · hold <kbd>Shift</kbd> sprint · <kbd>Q</kbd> dash<br><kbd>1</kbd>–<kbd>4</kbd> powers · <kbd>G</kbd> ultimate · <kbd>R</kbd> lock on · <kbd>Tab</kbd> next target<br>Mouse: <kbd>Click</kbd> punch · hold <kbd>Right-click</kbd> block<br>Keyboard: <kbd>J</kbd> punch · hold <kbd>K</kbd> block · <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> camera</div>
    </div>"""),
    ('<div id="bClick" class="hidden">Click to fight</div>', '<div id="bClick" class="hidden">Click to aim with the mouse<small>No mouse? Just play: <kbd>J</kbd> punch · <kbd>R</kbd> lock on · arrow keys turn the camera</small></div>'),
    ("""        <div class="setrow"><div>Stage</div><div class="seg" id="bbStage"></div></div>""", """        <div class="setrow"><div>Stage</div><div class="seg" id="bbStage"></div></div>
        <div class="setrow"><div>Map size<small>Big gives more room to run and recover</small></div><div class="seg" id="bbSize"></div></div>"""),
    ("<p>Knock everyone off the floating stage. The more damage % someone has, the farther they fly. 3 lives each.</p>", "<p>Knock everyone off the floating stage. The more damage % someone has, the farther they fly. 3 lives each. <kbd>←</kbd> <kbd>→</kbd> pick a champion · works with just a keyboard.</p>"),
])

# ======================= CSS =======================
edit('brawl_css.txt', [
    ("""        #bLeft .bar { height: 10px; border-radius: 5px; background: rgba(0,0,0,0.5); overflow: hidden; margin: 3px 0 8px; border: 1.5px solid rgba(255,255,255,0.4); }
        #bLeft .bar div { height: 100%; background: #7fd4ff; }""", """        #bLeft { width: 300px; }
        .enl { display: flex; justify-content: space-between; align-items: baseline; font-size: 0.85rem; letter-spacing: 1px; font-style: italic; }
        .enl b { font-size: 1.3rem; }
        .enbar { position: relative; height: 18px; border-radius: 9px; background: rgba(0,0,0,0.55); overflow: hidden; margin: 3px 0 8px; border: 2px solid rgba(255,255,255,0.55); }
        .enbar #bEn { height: 100%; background: linear-gradient(90deg, #3bffb0, #ffe24a); box-shadow: 0 0 12px rgba(255,226,74,0.6); transition: width 0.08s linear; }
        .enbar i { position: absolute; top: 0; bottom: 0; width: 2px; background: rgba(0,0,0,0.35); }
        .enbar.use #bEn { filter: brightness(1.25); }
        .enbar.low #bEn { background: linear-gradient(90deg, #ff3b3b, #ff9a3c); animation: elow 0.5s infinite alternate; }
        .enbar.fail { animation: efail 0.3s; border-color: #ff4b4b; }
        @keyframes elow { to { opacity: 0.55; } }
        @keyframes efail { 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } }"""),
    ("""        .btag { position: absolute; transform: translate(-50%, -100%); text-align: center; white-space: nowrap; font-size: 0.78rem; text-shadow: 0 1px 3px #000, 0 0 2px #000; }
        .btag b { display: block; font-size: 1.15rem; font-style: italic; }
        .btag.t0 span { color: #8cc0ff; } .btag.t1 span { color: #ff9a9a; }""", """        .btag { position: absolute; transform: translate(-50%, -100%) scale(var(--s, 1)); transform-origin: 50% 100%; text-align: center; white-space: nowrap; }
        .btag span { display: inline-block; font-size: 0.74rem; font-weight: 800; padding: 1px 8px; border-radius: 7px; background: rgba(0,0,0,0.55); }
        .btag.enemy span { background: rgba(215,25,25,0.9); } .btag.ally span { background: rgba(40,110,255,0.9); }
        .btag b { display: block; font-size: 2rem; line-height: 1.05; font-style: italic; font-weight: 900; -webkit-text-stroke: 1.6px #000; paint-order: stroke fill; text-shadow: 0 3px 0 rgba(0,0,0,0.75); }
        .btag b.bump { animation: bbump 0.22s ease-out; }
        .btag b.hot { color: #ff1a1a; text-shadow: 0 0 10px #ff0000, 0 0 24px rgba(255,0,0,0.85), 0 3px 0 #000; animation: bhot 0.45s ease-in-out infinite alternate; }
        @keyframes bbump { 40% { transform: scale(1.35); } }
        @keyframes bhot { to { transform: scale(1.14); } }
        .btag.locked span { outline: 2px solid #fff; }
        #bLockR { position: absolute; width: 58px; height: 58px; margin: -29px 0 0 -29px; border: 3px dashed #ff3b3b; border-radius: 50%; box-shadow: 0 0 12px #ff3b3b; animation: bspin 2s linear infinite; display: none; }
        @keyframes bspin { to { transform: rotate(360deg); } }"""),
    ("        .bcard.t0 { box-shadow: inset 0 -4px 0 #3b8cff; } .bcard.t1 { box-shadow: inset 0 -4px 0 #ff4b4b; }", """        .bcard.ally { background: rgba(30,80,210,0.7); border-color: rgba(140,185,255,0.8); }
        .bcard.enemy { background: rgba(185,25,25,0.68); border-color: rgba(255,140,140,0.75); }
        .bcard.me { border-color: #ffd23f; box-shadow: 0 0 0 2px #ffd23f; }
        .bcard .tg { position: absolute; right: 6px; top: 3px; font-size: 0.55rem; letter-spacing: 1px; opacity: 0.9; }
        .bside { display: flex; gap: 8px; padding: 18px 8px 6px; border-radius: 16px; position: relative; }
        .bside.ally { background: rgba(40,110,255,0.22); } .bside.enemy { background: rgba(255,40,40,0.22); }
        .bsl { position: absolute; top: 2px; left: 0; right: 0; text-align: center; font-size: 0.62rem; letter-spacing: 2px; }
        .bvs { align-self: center; font-size: 1.5rem; font-style: italic; font-weight: 900; text-shadow: 0 3px 0 #000; }"""),
    ("        #bClick { position: absolute; left: 50%; top: 58%; transform: translateX(-50%); background: rgba(10,12,20,0.75); padding: 10px 18px; border-radius: 12px; font-size: 1rem; pointer-events: auto; cursor: pointer; }",
     "        #bClick { position: absolute; left: 50%; top: 64%; transform: translateX(-50%); background: rgba(10,12,20,0.7); padding: 8px 16px; border-radius: 12px; font-size: 0.95rem; pointer-events: auto; cursor: pointer; text-align: center; }\n        #bClick small { display: block; font-weight: 600; font-size: 0.75rem; margin-top: 3px; opacity: 0.85; } #bClick kbd { background: #f2f4f5; color: #111; border-radius: 4px; padding: 0 4px; font-size: 0.7rem; }"),
    (".bcard { width: 132px;", ".bcard { width: 128px;"),
])

# ======================= town patch =======================
edit('patch_town_brawl.py', [
    ("    if (brawl.active) { if (e.code !== 'Tab') brawlKey(e); return; }\\n", "    if (brawl.active) { brawlKey(e); return; }\\n"),
    ("(brawl.active && ['KeyQ', 'KeyG', 'KeyF', 'ShiftLeft'].includes(e.code))", "(brawl.active && ['KeyQ', 'KeyG', 'KeyF', 'KeyR', 'KeyJ', 'KeyK', 'KeyL', 'ShiftLeft'].includes(e.code))"),
    ("""    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) { $('brawlLobby').classList.add('hidden'); recalcUi(); return; }""",
     """    if (!$('brawlLobby').classList.contains('hidden') && brawlLobbyKey(e)) return;
    if (e.code === 'Escape' && !$('brawlLobby').classList.contains('hidden')) { $('brawlLobby').classList.add('hidden'); recalcUi(); return; }"""),
    # mouse look while locked on only tilts the camera
    ("        cam.yaw -= e.movementX * 0.0045 * settings.sens; cam.pitch = clamp(cam.pitch + e.movementY * 0.0035 * settings.sens, -0.75, 1.25);",
     "        if (!brawl.lock) cam.yaw -= e.movementX * 0.0045 * settings.sens; cam.pitch = clamp(cam.pitch + e.movementY * 0.0035 * settings.sens, -0.75, 1.25);"),
])
print('brawl v2 edits applied')

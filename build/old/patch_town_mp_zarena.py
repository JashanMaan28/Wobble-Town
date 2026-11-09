"""Wobble Town: online Laser Arena (named 'zarena' so it's applied after the brawl/kart glue it reuses)."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:110]); s = s.replace(a, b)

sub("// =====================================================================\n//  MAIN LOOP", rd('arena_mp_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
sub('        <div class="edfoot"><button class="obtn" id="lbBack">', '        <div id="lbOnline" class="mpPanel hidden"></div>\n        <div class="edfoot"><button class="obtn" id="lbBack">')
sub("        .mp-guest #kbTrack,", "        .mp-guest #lbBots, .mp-guest #lbDiff, .mp-guest #lbGoal,\n        .mp-guest #kbTrack,")
# lobby
sub("    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { arena.cfg[key] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v; Sound.click(); try { localStorage.setItem('wobbleTown.arena.v1', JSON.stringify(arena.cfg)); } catch (e) { /* ignore */ } segChips(el, key, opts); }));",
    "    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { if (aOnline() && !Net.isHost('arena')) return; arena.cfg[key] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v; Sound.click(); try { localStorage.setItem('wobbleTown.arena.v1', JSON.stringify(arena.cfg)); } catch (e) { /* ignore */ } if (aOnline()) Net.mcfg('arena', aShared()); segChips(el, key, opts); aRenderOnline(); }));")
sub("function openLobby() {", "function openLobby(rerender) {")
sub("    segChips($('lbGoal'), 'goal', [[10, '10'], [20, '20'], [30, '30']]);\n    $('arenaLobby').classList.remove('hidden'); recalcUi(); Sound.pop();\n}",
    "    segChips($('lbGoal'), 'goal', [[10, '10'], [20, '20'], [30, '30']]);\n    $('arenaLobby').classList.remove('hidden'); recalcUi();\n    if (rerender !== true) { Sound.pop(); if (Net.on) Net.mjoin('arena', {}); }\n    aRenderOnline();\n}")
# start from a roster
sub("function startArena() {\n    $('arenaLobby').classList.add('hidden'); $('arenaResults').classList.add('hidden');",
    "function startArena(net) {\n    if (!net || !net.roster) net = null;\n    if (net && net.cfg) for (const k of ['bots', 'diff', 'goal']) if (net.cfg[k] !== undefined) arena.cfg[k] = net.cfg[k];\n    $('arenaLobby').classList.add('hidden'); $('arenaResults').classList.add('hidden');")
sub("""    const names = [...ARENA_NAMES].sort(() => Math.random() - 0.5).slice(0, arena.cfg.bots);
    arena.fighters = [me];
    me.akills = 0; me.adeaths = 0; me.hp = 100;
    for (const [disp, user] of names) {
        const ch = new Character(randomAvatar(disp), { user, noList: true });
        ch.akills = 0; ch.adeaths = 0; ch.armed = true; ch.spawnFn = arenaSpawn;
        const bot = new ArenaBot(ch);
        ch.onRebuild = () => { const g = botGun(bot.wid); ch.av.armR.add(g); ch.gunMesh = g; };
        ch.onRespawn = () => { bot.newLife(); ch.rebuild(); };
        ch.onRebuild();
        arena.bots.push(bot); arena.fighters.push(ch);
    }""", """    arena.fighters = []; arena.proxies = []; arena.net = net ? { host: net.host, sendT: 0 } : null;
    me.akills = 0; me.adeaths = 0; me.hp = 100; me.local = true; me.human = true; me.owner = Net.id;
    const addBot = (disp, user, i, av) => {
        const ch = new Character(av || randomAvatar(disp), { user, noList: true });
        ch.akills = 0; ch.adeaths = 0; ch.armed = true; ch.spawnFn = arenaSpawn; ch.aidx = i; ch.local = true; ch.owner = net ? net.host : null;
        const bot = new ArenaBot(ch);
        ch.onRebuild = () => { const g = botGun(bot.wid); ch.av.armR.add(g); ch.gunMesh = g; };
        ch.onRespawn = () => { bot.newLife(); ch.rebuild(); };
        ch.onRebuild();
        arena.bots.push(bot); arena.fighters.push(ch);
    };
    if (net) {
        net.roster.forEach((r, i) => {
            if (r.human && r.id === Net.id) { me.aidx = i; arena.fighters.push(me); }
            else if (!r.human && net.host === Net.id) { const av = fixAvatar(JSON.parse(JSON.stringify(r.av || randomAvatar(r.name)))); av.name = String(r.name).slice(0, 24); addBot(av.name, r.user, i, av); }
            else { const ch = aMakeProxy(r, i, net.host); arena.proxies.push(ch); arena.fighters.push(ch); }
        });
    } else {
        me.aidx = 0; arena.fighters.push(me);
        [...ARENA_NAMES].sort(() => Math.random() - 0.5).slice(0, arena.cfg.bots).forEach(([disp, user], i) => addBot(disp, user, i + 1));
    }""")
sub("    arena.bots = [];\n    for (const g of arena.nades) { scene.remove(g.m); g.m.material.dispose(); } arena.nades = [];",
    "    arena.bots = [];\n    for (const ch of arena.proxies || []) { for (const d of ch.debris) scene.remove(d.m); scene.remove(ch.av.root); disposeAvatar(ch.av); if (ch.tag) { ch.tag.material.map.dispose(); ch.tag.material.dispose(); } }\n    arena.proxies = [];\n    for (const g of arena.nades) { scene.remove(g.m); g.m.material.dispose(); } arena.nades = [];")
sub("function leaveArena() {\n    if (!arena.active) return;\n    arena.active = false; arena.over = false;",
    "function leaveArena(keepLobby) {\n    if (!arena.active) return;\n    const wasNet = arena.net; arena.net = null;\n    if (wasNet && keepLobby !== true) Net.mleave('arena');\n    arena.active = false; arena.over = false;")
sub("    if (document.pointerLockElement) document.exitPointerLock();\n    recalcUi();\n    toast('Back in Wobble Town');\n}",
    "    if (document.pointerLockElement) document.exitPointerLock();\n    recalcUi();\n    if (keepLobby === true) { openLobby(); return; }\n    toast('Back in Wobble Town');\n}")
# damage: the victim's game applies it
sub("function damage(target, amount, attacker, head, wid) {\n    if (!arena.active || arena.over || target.dead || target.ff > 0) return;",
    """function damage(target, amount, attacker, head, wid) {
    if (arena.net && target.local === false) { if (wid !== 'grenade' && (!attacker || attacker.local !== false)) aSendDmg(target, amount, attacker, head, wid); return; }
    if (!arena.active || arena.over || target.dead || target.ff > 0) return;""")
sub("        target.die();\n        checkWin();", "        target.die();\n        if (arena.net) aNetSend({ k: 'kill', ti: target.aidx, ai: attacker ? attacker.aidx : -1, h: head ? 1 : 0, w: wid });\n        checkWin();")
sub("function checkWin() {\n    if (arena.over) return;", "function checkWin() {\n    if (arena.over) return;\n    if (arena.net && !Net.isHost('arena')) return;")
sub("function endMatch(winner) {\n    arena.over = true;", "function endMatch(winner) {\n    if (arena.net && Net.isHost('arena') && !arena.over) aNetSend({ k: 'end', w: winner ? winner.aidx : -1 });\n    arena.over = true;")
sub("    setTimeout(() => { if (!arena.active || !arena.over) return; if (document.pointerLockElement) document.exitPointerLock(); $('arenaResults').classList.remove('hidden'); recalcUi(); }, 1600);",
    "    setTimeout(() => { if (!arena.active || !arena.over) return; if (document.pointerLockElement) document.exitPointerLock(); $('arenaResults').classList.remove('hidden'); recalcUi(); $('resAgain').textContent = arena.net ? 'Back to lobby' : 'Play Again'; if (arena.net && Net.isHost('arena')) Net.mend('arena', {}); }, 1600);")
sub("    if (!arena.over) { arena.timeLeft -= dt; if (arena.timeLeft <= 0) { arena.timeLeft = 0; endMatch([...arena.fighters].sort((a, b) => b.akills - a.akills)[0]); } }",
    "    if (!arena.over) { arena.timeLeft -= dt; if (arena.timeLeft <= 0) { arena.timeLeft = 0; if (!arena.net || Net.isHost('arena')) endMatch([...arena.fighters].sort((a, b) => b.akills - a.akills)[0]); } }")
sub("    updateNades(dt);\n}", "    updateNades(dt);\n    if (arena.net) { for (const ch of arena.proxies) aProxyStep(ch, dt); aNetTick(dt); }\n}")
# shots + grenades are announced
sub("function fireWeapon(sh, wid, eye, dir, spread, beamFrom) {\n    const w = WEAPONS[wid];", "function fireWeapon(sh, wid, eye, dir, spread, beamFrom) {\n    const w = WEAPONS[wid], pts = [];")
sub("        beam(beamFrom, hit.point, w.color, wid === 'sniper' ? 0.12 : wid === 'shotgun' ? 0.04 : 0.07);", "        beam(beamFrom, hit.point, w.color, wid === 'sniper' ? 0.12 : wid === 'shotgun' ? 0.04 : 0.07);\n        pts.push([nr2(hit.point.x), nr2(hit.point.y), nr2(hit.point.z)]);")
sub("    if (sh === me) Sound.laser(wid); else Sound.laser(wid, distVol(sh.pos));\n}", "    if (sh === me) Sound.laser(wid); else Sound.laser(wid, distVol(sh.pos));\n    if (arena.net && sh.local !== false) aNetSend({ k: 'shot', i: sh.aidx, w: wid, f: [nr2(beamFrom.x), nr2(beamFrom.y), nr2(beamFrom.z)], p: pts });\n}")
sub("    arena.nades.push({ m, v: vel, owner, fuse: 2.0, beep: 0 });", "    arena.nades.push({ m, v: vel, owner, fuse: 2.0, beep: 0 });\n    if (arena.net && owner.local !== false) aNetSend({ k: 'nade', i: owner.aidx, f: [nr2(from.x), nr2(from.y), nr2(from.z)], v: [nr2(vel.x), nr2(vel.y), nr2(vel.z)] });")
sub("            for (const f of arena.fighters) {\n                if (f.dead) continue;", "            for (const f of arena.fighters) {\n                if (f.dead || (arena.net && f.local === false)) continue;   // each game only blasts its own players")
sub("    if (arena.active) for (const b of arena.bots) b.ch.animate(dt, simT);", "    if (arena.active) { for (const b of arena.bots) b.ch.animate(dt, simT); for (const ch of arena.proxies || []) if (!ch.gone) ch.animate(dt, simT); }")
# buttons + keys
sub("$('lbStart').addEventListener('click', startArena);\n$('lbBack').addEventListener('click', () => { $('arenaLobby').classList.add('hidden'); recalcUi(); });\n$('resAgain').addEventListener('click', startArena);",
    "$('lbStart').addEventListener('click', () => aLobbyStart());\n$('lbBack').addEventListener('click', () => aLobbyClose());\n$('resAgain').addEventListener('click', () => aLobbyStart());")
sub("        if (!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden')) { startArena(); return; }",
    "        if (!$('arenaLobby').classList.contains('hidden') || !$('arenaResults').classList.contains('hidden')) { aLobbyStart(); return; }")
sub("    if (e.code === 'Escape') { if (!$('arenaLobby').classList.contains('hidden')) { $('arenaLobby').classList.add('hidden'); recalcUi(); }",
    "    if (e.code === 'Escape') { if (!$('arenaLobby').classList.contains('hidden')) { aLobbyClose(); }")
open(p, 'w', encoding='utf-8').write(s)
print('patched mp arena')

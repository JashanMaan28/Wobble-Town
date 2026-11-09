"""Wobble Town: online Wobble Kart."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:110]); s = s.replace(a, b)

sub("// =====================================================================\n//  MAIN LOOP", rd('kart_mp_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
# lobby markup + guest lock
sub('        <div class="edfoot"><button class="obtn" id="kbBack">', '        <div id="kbOnline" class="mpPanel hidden"></div>\n        <div class="edfoot"><button class="obtn" id="kbBack">')
sub("        .mp-guest #bbMode,", "        .mp-guest #kbTrack, .mp-guest #kbSpeed, .mp-guest #kbRacers, .mp-guest #kbDiff, .mp-guest #kbLaps,\n        .mp-guest #bbMode,")

# start from an online roster
sub("function startKart() {\n    $('kartLobby').classList.add('hidden'); $('kartResults').classList.add('hidden');\n    Sound.init();",
    "function startKart(net) {\n    if (!net || !net.roster) net = null;\n    $('kartLobby').classList.add('hidden'); $('kartResults').classList.add('hidden');\n    Sound.init();\n    if (net && net.cfg) for (const k of ['track', 'speed', 'racers', 'diff', 'laps']) if (net.cfg[k] !== undefined) kart.cfg[k] = net.cfg[k];")
sub("    const D = KDIFF[kart.cfg.diff] || KDIFF.normal, n = kart.cfg.racers;", "    const D = KDIFF[kart.cfg.diff] || KDIFF.normal, n = net ? net.roster.length : kart.cfg.racers;")
sub("        if (s === playerSlot) { k = makeRacer(myAvatar, KART_COLORS[kart.cfg.color][1], true, myAvatar.name, myAvatar.user, 1, s + 1); kart.player = k; }",
    """        const rr = net ? net.roster[s] : null;
        if (rr) {
            const mine = !!rr.human && rr.id === Net.id;
            k = makeRacer(mine ? myAvatar : fixAvatar(JSON.parse(JSON.stringify(rr.av || randomAvatar(rr.name)))), rr.color || '#888', mine, String(rr.name || 'Racer').slice(0, 24), String(rr.user || rr.name || '').slice(0, 24), mine || rr.human ? 1 : (+rr.skill || 1), s + 1);
            if (!rr.human) { k.maxCharge = +rr.charge || 1.8; k.itemSkill = +rr.items || 0.8; }
            k.human = !!rr.human; k.owner = rr.human ? rr.id : net.host; k.local = k.owner === Net.id;
            if (mine) kart.player = k;
        }
        else if (s === playerSlot) { k = makeRacer(myAvatar, KART_COLORS[kart.cfg.color][1], true, myAvatar.name, myAvatar.user, 1, s + 1); kart.player = k; }""")
sub("        k.idx = k.prevIdx = idx; k.pos.set(p.x + r.x * lat, p.y, p.z + r.z * lat); k.h = kHeading(idx); k.lat = lat; k.lane = k.laneTarget = lat;",
    "        k.idx = k.prevIdx = idx; k.pos.set(p.x + r.x * lat, p.y, p.z + r.z * lat); k.h = kHeading(idx); k.lat = lat; k.lane = k.laneTarget = lat;\n        k.ridx = s; if (k.local === undefined) k.local = true;")
sub("    if (TRACKS[kart.cfg.track].theme === 'neon') {\n        // real headlights", "    kart.net = net ? { host: net.host, sendT: 0 } : null;\n    if (TRACKS[kart.cfg.track].theme === 'neon') {\n        // real headlights")
# simulate only our own karts; the others follow their owners
sub("    for (const k of kart.racers) {\n        let inp;\n        if (k.isPlayer && kart.phase === 'race')", "    for (const k of kart.racers) {\n        if (k.local === false) { kRemoteStep(k, dt); continue; }\n        let inp;\n        if (k.isPlayer && kart.phase === 'race')")
sub("    for (let a = 0; a < kart.racers.length; a++) for (let b = a + 1; b < kart.racers.length; b++) kCollide(kart.racers[a], kart.racers[b]);\n    kUpdateHazards(dt);",
    "    for (let a = 0; a < kart.racers.length; a++) for (let b = a + 1; b < kart.racers.length; b++) { const A = kart.racers[a], B = kart.racers[b]; if (A.local !== false || B.local !== false) kCollide(A, B); }\n    kUpdateHazards(dt);\n    if (kart.net) kNetTick(dt);")
sub("function kHit(k) {\n    if (k.inv > 0 || k.spin > 0) return;", "function kHit(k) {\n    if (kart.net && k.local === false) return;   // their own game spins them out\n    if (k.inv > 0 || k.spin > 0) return;")
# items: tell everyone
sub("        kart.oils.push({ m, p, idx: i, life: 30 }); if (k.isPlayer) Sound.kDrop();",
    "        const id = kHzId(); kart.oils.push({ m, p, idx: i, life: 30, id }); if (k.isPlayer) Sound.kDrop();\n        if (kart.net) kNetSend({ k: 'oil', id, p: [nr2(p.x), nr2(p.y), nr2(p.z)], idx: i });")
sub("        kart.orbs.push({ m, p, v: f.clone().multiplyScalar(Math.max(kTop() * 1.6, k.speed + 55)), idx: k.idx, life: 5, owner: k, age: 0 }); Sound.kShoot();",
    "        const ob = { m, p, v: f.clone().multiplyScalar(Math.max(kTop() * 1.6, k.speed + 55)), idx: k.idx, life: 5, owner: k, age: 0, id: kHzId() }; kart.orbs.push(ob); Sound.kShoot();\n        if (kart.net) kNetSend({ k: 'orb', id: ob.id, p: [nr2(p.x), nr2(p.y), nr2(p.z)], v: [nr2(ob.v.x), nr2(ob.v.y), nr2(ob.v.z)], idx: k.idx, o: k.ridx });")
sub("        for (const k of kart.racers) if (Math.hypot(k.pos.x - o.p.x, k.pos.z - o.p.z) < 3.1 && Math.abs(k.pos.y - o.p.y) < 3 && !k.air) { kHit(k); hit = true; break; }",
    "        for (const k of kart.racers) if (k.local !== false && Math.hypot(k.pos.x - o.p.x, k.pos.z - o.p.z) < 3.1 && Math.abs(k.pos.y - o.p.y) < 3 && !k.air) { kHit(k); hit = true; break; }\n        if (hit && kart.net) kNetSend({ k: 'hz', id: o.id });")
sub("        for (const k of kart.racers) { if (k === o.owner && o.age < 0.6) continue; if (k.pos.distanceTo(o.p) < 3.8) { kHit(k); hit = true; break; } }",
    "        for (const k of kart.racers) { if (k.local === false || (k === o.owner && o.age < 0.6)) continue; if (k.pos.distanceTo(o.p) < 3.8) { kHit(k); hit = true; break; } }\n        if (hit && kart.net) kNetSend({ k: 'hz', id: o.id });")
sub("        b.active = false; b.t = 2.5; b.m.visible = false;\n", "        b.active = false; b.t = 2.5; b.m.visible = false;\n        if (kart.net) kNetSend({ k: 'box', b: KT.boxes.indexOf(b) });\n")
sub("        k.finished = true; k.finishT = kart.raceT; k.finishOrder = ++kart.finishCount;", "        k.finished = true; k.finishT = kart.raceT; k.finishOrder = ++kart.finishCount;\n        if (kart.net && k.local !== false) kNetSend({ k: 'fin', i: k.ridx, t: nr3(k.finishT) });")
sub("    $('kartResults').classList.remove('hidden'); recalcUi();\n}\nfunction leaveKart() {\n    if (!kart.active) return;\n    kart.active = false; kart.phase = 'idle';",
    "    $('kartResults').classList.remove('hidden'); recalcUi();\n    $('krAgain').innerHTML = kart.net ? 'Back to lobby <small>Enter</small>' : 'Race Again <small>Enter</small>';\n}\nfunction leaveKart(keepLobby) {\n    if (!kart.active) return;\n    const wasNet = kart.net; kart.net = null;\n    if (wasNet && keepLobby !== true) Net.mleave('kart');\n    kart.active = false; kart.phase = 'idle';")
sub("    camera.fov = 70; camera.updateProjectionMatrix();\n    recalcUi(); toast('Back in Wobble Town');\n}\n$('kbStart')",
    "    camera.fov = 70; camera.updateProjectionMatrix();\n    recalcUi();\n    if (keepLobby === true) { openKartLobby(); return; }\n    toast('Back in Wobble Town');\n}\n$('kbStart')")
# lobby: join online, shared settings, picks
sub("function openKartLobby() {", "function openKartLobby(rerender) {")
sub("    cb.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { kart.cfg.color = +b.dataset.i; saveKartCfg(); Sound.click(); openKartLobby(); }));\n    $('kartLobby').classList.remove('hidden'); recalcUi(); Sound.pop();",
    "    cb.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { kart.cfg.color = +b.dataset.i; saveKartCfg(); Sound.click(); if (kOnline()) Net.mpick('kart', { color: kart.cfg.color }); openKartLobby(true); }));\n    $('kartLobby').classList.remove('hidden'); recalcUi();\n    if (rerender !== true) { Sound.pop(); if (Net.on) Net.mjoin('kart', { color: kart.cfg.color }); }\n    kRenderOnline();")
sub("    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const v = b.dataset.v; kart.cfg[key] = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; Sound.click(); saveKartCfg(); kSeg(el, key, opts); }));",
    "    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const sh = K_SHARED.includes(key) && kOnline(); if (sh && !Net.isHost('kart')) return; const v = b.dataset.v; kart.cfg[key] = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; Sound.click(); saveKartCfg(); if (sh) Net.mcfg('kart', kShared()); kSeg(el, key, opts); kRenderOnline(); }));")
sub("$('kbStart').addEventListener('click', startKart);\n$('kbBack').addEventListener('click', () => { $('kartLobby').classList.add('hidden'); recalcUi(); });\n$('krAgain').addEventListener('click', startKart);",
    "$('kbStart').addEventListener('click', () => kLobbyStart());\n$('kbBack').addEventListener('click', () => kLobbyClose());\n$('krAgain').addEventListener('click', () => kLobbyStart());")
sub("        if (!$('kartLobby').classList.contains('hidden') || !$('kartResults').classList.contains('hidden')) { startKart(); return; }",
    "        if (!$('kartLobby').classList.contains('hidden') || !$('kartResults').classList.contains('hidden')) { kLobbyStart(); return; }")
sub("    if (e.code === 'Escape' && !$('kartLobby').classList.contains('hidden')) { $('kartLobby').classList.add('hidden'); recalcUi(); return; }",
    "    if (e.code === 'Escape' && !$('kartLobby').classList.contains('hidden')) { kLobbyClose(); return; }")
open(p, 'w', encoding='utf-8').write(s)
print('patched mp kart')

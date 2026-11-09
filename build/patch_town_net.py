"""Wobble Town: optional multiplayer (Cloudflare server): connection, settings, real players in town, chat, cars."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:100])
    s = s.replace(a, b)

# ---------- markup + styles ----------
sub("        /* title + loading */", """        /* ---------- multiplayer ---------- */
        #netChip { position: fixed; top: 18px; left: 118px; z-index: 15; display: flex; align-items: center; gap: 7px; padding: 6px 12px; border-radius: 10px; background: rgba(25,27,29,0.75); font-size: 0.8rem; font-weight: 700; cursor: pointer; color: #fff; }
        #netChip i { width: 9px; height: 9px; border-radius: 50%; background: #9ea3aa; }
        #netChip.net-on i { background: #3bd97a; box-shadow: 0 0 8px #3bd97a; }
        #netChip.net-connecting i, #netChip.net-retry i { background: #ffd23f; animation: netblink 0.6s infinite alternate; }
        #netChip.net-error i { background: #ff4b4b; }
        @keyframes netblink { to { opacity: 0.3; } }
        .netbadge { font-size: 0.7rem; margin-left: 4px; }
        .overlay .lobby { max-height: 96vh; overflow-y: auto; }
        /* title + loading */""")
sub('    <div id="clock">', '    <div id="netChip" class="net-off"><i></i>single player</div>\n    <div id="clock">')

# ---------- the module ----------
sub("// =====================================================================\n//  MAIN LOOP", rd('net_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")

# ---------- hooks ----------
sub("const saveAvatar = () => { try { localStorage.setItem(AKEY, JSON.stringify(myAvatar)); } catch (e) { /* ignore */ } };",
    "const saveAvatar = () => { try { localStorage.setItem(AKEY, JSON.stringify(myAvatar)); } catch (e) { /* ignore */ } onAvatarSaved(); };")
# remote players are hidden while they're off playing a minigame
sub("&& !(this.isPlayer && (kart.active || brawl.active));", "&& !(this.isPlayer && (kart.active || brawl.active)) && !this.netHidden;")
# chat goes to everyone online
sub("    me.say(text); chatMsg(me, text); Sound.pop();", "    me.say(text); chatMsg(me, text); Sound.pop();\n    if (Net.on) Net.send({ t: 'chat', text: text.slice(0, 200) });")
# connect when entering the world, disconnect on the title screen
sub("    renderPlayerList();\n    canvas.focus();\n}", "    renderPlayerList();\n    canvas.focus();\n    if (MP.url && MP.on && !Net.ws) Net.connect();\n}")
sub("    $('hud').classList.add('hidden'); $('title').classList.remove('hidden');", "    $('hud').classList.add('hidden'); $('title').classList.remove('hidden');\n    Net.disconnect();")
# cars driven by someone online are moved by their game, not ours
sub("    for (const c of cars) if (c.driver !== me) c.update(dt, { x: 0, y: 0 });", "    for (const c of cars) if (c.driver !== me && !c.net) c.update(dt, { x: 0, y: 0 });")
sub("    enter(ch) { if (this.driver) return;", "    enter(ch) { if (this.driver || this.net) return;")
# render loop
sub("    for (const p of people) p.animate(dt, simT);", "    netRender(dt); netTick(dt);\n    for (const p of people) p.animate(dt, simT);")
# people lists show who's a real player (and where they are)
sub("""row.innerHTML = `<img src="${p.thumb}" alt=""><div class="nm"><b>${esc(p.cfg.name)}${p.isPlayer ? ' (you)' : ''}</b><span>@${esc(p.user)}</span></div>`;""",
    """row.innerHTML = `<img src="${p.thumb}" alt=""><div class="nm"><b>${esc(p.cfg.name)}${p.isPlayer ? ' (you)' : ''}${p.isRemote ? ' <span class="netbadge">🌐 online</span>' : ''}</b><span>@${esc(p.user)}${p.isRemote && p.netZone && p.netZone !== 'town' ? ' · playing ' + ({ brawl: 'Wobble Brawl', kart: 'Wobble Kart', arena: 'Laser Arena' }[p.netZone] || p.netZone) : ''}</span></div>`;""")
sub("        if (!p.isPlayer) {\n            const ins = document.createElement('button');", "        if (!p.isPlayer) {\n            const ins = document.createElement('button');")
sub("            row.append(ins, blk, fr);", "            if (p.isRemote) row.append(ins, blk); else row.append(ins, blk, fr);")
sub("""function renderPlayerList() { $('plist').innerHTML = [...people].sort((a, b) => (b.isPlayer ? 1 : 0) - (a.isPlayer ? 1 : 0)).map(p => `<div class="${p.isPlayer ? 'me' : ''}"><span>${esc(p.cfg.name)}</span>""",
    """function renderPlayerList() { $('plist').innerHTML = [...people].sort((a, b) => (b.isPlayer ? 2 : b.isRemote ? 1 : 0) - (a.isPlayer ? 2 : a.isRemote ? 1 : 0)).map(p => `<div class="${p.isPlayer ? 'me' : ''}"><span>${p.isRemote ? '🌐 ' : ''}${esc(p.cfg.name)}</span>""")
sub("        ch.netHidden = r.zone !== 'town' || !r.buf.length || r.st === 'dead';", "        ch.netHidden = r.zone !== 'town' || !r.buf.length || r.st === 'dead'; ch.netZone = r.zone;") if "ch.netZone" not in s else None
# settings: server address + on/off
sub("""        <div class="setrow"><div>Show FPS</div>${seg('fps', [[true, 'On'], [false, 'Off']])}</div>`;""",
    """        <div class="setrow"><div>Show FPS</div>${seg('fps', [[true, 'On'], [false, 'Off']])}</div>
        ${mpSettingsHtml()}`;""")
sub("    P.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {\n        const k = b.dataset.k,", "    P.querySelectorAll('.seg button[data-k]').forEach(b => b.addEventListener('click', () => {\n        const k = b.dataset.k,")
sub("    $('sVol').addEventListener('input', (e) => { settings.volume = +e.target.value; saveSettings(); if (Sound.out) Sound.out.gain.value = settings.volume; });\n}",
    "    $('sVol').addEventListener('input', (e) => { settings.volume = +e.target.value; saveSettings(); if (Sound.out) Sound.out.gain.value = settings.volume; });\n    mpSettingsBind();\n}")
sub("['Wobble Brawl', 'Purple dome east of the parking lot → <kbd>E</kbd>'],", "['Wobble Brawl', 'Purple dome east of the parking lot → <kbd>E</kbd>'], ['Multiplayer', 'Settings → Multiplayer server · the chip at the top shows who\\'s online'],")

open(p, 'w', encoding='utf-8').write(s)
print('patched net', len(s))

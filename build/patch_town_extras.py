"""Wobble Town extras: the word filter (server/src/filter.js, shared with the server), party chat, the Games menu,
announcements and moderation notices (extras_js.txt), and the admin panel (admin_js.txt). Runs last."""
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

# ---------- styles + markup ----------
sub("        /* title + loading */", rd('extras_css.txt') + "        /* title + loading */")
sub('<div id="toast"></div>', rd('extras_html.txt') + '<div id="toast"></div>')
sub('    <div id="side">\n        <button class="sidebtn" id="sbAvatar">', '''    <div id="side">
        <button class="sidebtn" id="sbGames" title="All games (G)"><svg viewBox="0 0 24 24" fill="#333"><path d="M7 7h10a5 5 0 015 5v2.5a3.5 3.5 0 01-6.3 2.1L14.5 15h-5l-1.2 1.6A3.5 3.5 0 012 14.5V12a5 5 0 015-5zm-.5 3v1.5H5V13h1.5v1.5H8V13h1.5v-1.5H8V10zm9.8.2a1.1 1.1 0 100 2.2 1.1 1.1 0 000-2.2zm-2.2 2.3a1.1 1.1 0 100 2.2 1.1 1.1 0 000-2.2z"/></svg>Games</button>
        <button class="sidebtn" id="sbAvatar">''')
sub('<input id="chatIn" maxlength="120" placeholder="To chat click here or press / key"></div>', '<input id="chatIn" maxlength="120" placeholder="To chat click here or press / key"><button id="chatChan" class="hidden">All</button><button id="chatNew" class="hidden">↓ New messages</button></div>')
sub('<div id="netChip" class="net-off"><i></i>single player</div>', '<div id="netChip" class="net-off"><i></i>single player</div><button id="admChip" class="hidden" title="Admin panel">🛡️ Admin</button>')

# ---------- the modules: filter (shared with the server), admin, extras ----------
flt = open(os.path.join(here, '..', 'server', 'src', 'filter.js'), encoding='utf-8').read()
flt = re.sub(r'^export ', '', flt, flags=re.M)
assert 'export' not in flt
banner = "// =====================================================================\n//  MAIN LOOP"
sub(banner, "// =====================================================================\n//  WORD FILTER (copied from server/src/filter.js)\n// =====================================================================\n" + flt + "\n" + rd('admin_js.txt') + "\n" + rd('extras_js.txt') + "\n" + banner)

# ---------- chat: filter, commands, party channel ----------
sub("""    text = text.trim(); if (!text) return;
    const m = text.match(/^\\/e\\s+(\\w+)/i);""", """    text = text.trim(); if (!text) return;
    const xr = xChatRoute(text); if (xr === true) return; text = xr;
    const m = text.match(/^\\/e\\s+(\\w+)/i);""")
sub("""systemMsg('Commands: /e wave · /e dance · /e cheer · /e point · /e laugh'); return; }
    me.say(text); chatMsg(me, text);""", """systemMsg('Commands: /e wave · /e dance · /e cheer · /e point · /e laugh · /p message (party chat) · /games'); return; }
    text = cleanText(text);
    me.say(text); chatMsg(me, text);""")
sub("function chatMsg(ch, text) { chatLine(`<b style=\"color:${nameColor(ch.user)}\">${esc(ch.cfg.name)}:</b> ${esc(text)}`); }",
    "function chatMsg(ch, text) { const mn = ch !== me && ch.isRemote && xMentions(text); chatLine(`<b style=\"color:${nameColor(ch.user)}\">${esc(ch.cfg.name)}:</b> ${esc(cleanText(text))}`, mn ? 'mention' : ''); if (mn) Sound.pop(); }")
# chat: timestamps, 200 lines, don't yank the view down while you're reading back
sub("""function chatLine(html) {
    const log = $('chatLog'), p = document.createElement('p'); p.innerHTML = html; log.appendChild(p);
    while (log.children.length > 80) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;""", """function chatLine(html, cls) {
    const log = $('chatLog'), p = document.createElement('p'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    if (cls) p.className = cls;
    p.innerHTML = `<time>${xTime()}</time>` + html; log.appendChild(p);
    while (log.children.length > 200) log.removeChild(log.firstChild);
    if (atEnd) log.scrollTop = log.scrollHeight; else $('chatNew').classList.remove('hidden');""")
sub("    say(text) {\n        if (this.bubble)", "    say(text) {\n        text = cleanText(String(text));\n        if (this.bubble)")
sub("""    if (chatFocused()) {
        if (e.key === 'Enter') { sendChat($('chatIn').value);""", """    if (chatFocused()) {
        if (e.key === 'Tab') { e.preventDefault(); if (xInParty()) xSetChan(X.chan === 'party' ? 'all' : 'party'); return; }
        if (xChatHist(e)) return;
        if (e.key === 'Enter') { xRemember($('chatIn').value); sendChat($('chatIn').value);""")

# ---------- names in the avatar editor go through the filter ----------
sub('<p style="color:var(--sub);font-size:.82rem;margin-top:8px">Shown above your head and in chat.</p>', '<p id="nameMsg" style="color:var(--sub);font-size:.82rem;margin-top:8px">Shown above your head and in chat.</p>')
sub("inp.addEventListener('input', () => { A.name = inp.value.replace(/[<>]/g, '').slice(0, 20) || 'Wobbler'; saveAvatar(); });",
    "inp.addEventListener('input', () => { const v = inp.value.replace(/[<>]/g, '').slice(0, 20), nm = w.querySelector('#nameMsg'); if (nameIsBad(v)) { nm.style.color = '#ff7b7b'; nm.textContent = 'That name isn\\'t allowed'; return; } nm.style.color = ''; nm.textContent = 'Shown above your head and in chat.'; A.name = v || 'Wobbler'; saveAvatar(); });")
sub("            if (taken) { msg.style.color = '#ff7b7b'; msg.textContent = 'That username is taken'; return; }",
    "            if (taken) { msg.style.color = '#ff7b7b'; msg.textContent = 'That username is taken'; return; }\n            if (nameIsBad(v)) { msg.style.color = '#ff7b7b'; msg.textContent = 'That username isn\\'t allowed'; return; }")

# ---------- multiplayer: new messages ----------
sub("                socOnWelcome();\n", "                socOnWelcome(); xOnWelcome(m);\n")
sub("            case 'dm': case 'party': case 'pinv': case 'pdecline': case 'perr': case 'pfollow': socHandle(m); break;",
    "            case 'dm': case 'party': case 'pinv': case 'pdecline': case 'perr': case 'pfollow': socHandle(m); break;\n            case 'pchat': case 'announce': case 'clearchat': case 'sys': case 'rename': case 'tp': case 'kicked': case 'banned': case 'admin': xHandle(m); break;")
# watching, ready-up, AFK (the protocol: see extras_js.txt "WATCHING")
sub("h: { match: {}, mstart: {}, g: {}, mleft: {}, mend: {} },", "h: { match: {}, mstart: {}, g: {}, mleft: {}, mend: {}, mwatch: {}, mwatcher: {} },")
sub("            case 'pchat': case 'announce':", "            case 'mwatch': xWatchGot(m); break;\n            case 'mwatcher': this.fire('mwatcher', m.g, m.id); break;\n            case 'afk': case 'afkout': xHandle(m); break;\n            case 'pchat': case 'announce':")
sub("        const r = { id: p.id, pid: typeof p.pid === 'string' ? p.pid : null, name: p.name,", "        const r = { id: p.id, afk: !!p.afk, pid: typeof p.pid === 'string' ? p.pid : null, name: p.name,")
sub("        if (!MP.on || !MP.url) return;\n        const wait", "        if (!MP.on || !MP.url || this.blocked) return;\n        const wait")
sub("this.setStatus(MP.on && MP.url ? 'retry' : 'off');", "this.setStatus(MP.on && MP.url && !this.blocked ? 'retry' : 'off');")

# ---------- help ----------
sub("['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],",
    "['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'], ['Party chat', '/p message, or Tab in the chat box to switch between everyone and your party'], ['Games menu', 'G or the Games button · every game in town, who\\'s playing, and a ride there'],")

# ---------- sprint (hold Shift), Shift Lock moves to Ctrl ----------
sub("    me.physics(dt, wish, inp.jump);\n    if (cam.shiftLock || cam.first)", "    me.physics(dt, wish, inp.jump, xSprintSpeed(dt, wish));\n    if (cam.shiftLock || cam.first)")
sub("else if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && settings.shiftLock && !me.car) setShiftLock(!cam.shiftLock);", "else if ((e.code === 'ControlLeft' || e.code === 'ControlRight') && !e.repeat && settings.shiftLock && !me.car) setShiftLock(!cam.shiftLock);")
sub("<small>Shift locks the mouse and keeps you facing forward</small>", "<small>Tap Ctrl to lock the mouse and keep facing forward · hold Shift to sprint</small>")
sub("['Shift Lock', '<kbd>Shift</kbd>'],", "['Sprint', 'hold <kbd>Shift</kbd>'], ['Shift Lock', 'tap <kbd>Ctrl</kbd>'],")

# ---------- lobbies: ✅ next to everyone who's ready ----------
sub("const socChipMark = (id) =>", "const socChipMark = (id) => xReadyMark(id) + socChipMark0(id);\nconst socChipMark0 = (id) =>")

# ---------- where everyone is ----------
sub("<span>${p.isRemote ? '🌐 ' : ''}${esc(p.cfg.name)}</span>", "<span title=\"${p.isRemote ? esc(xWhereTxt(p.netId)) : ''}\">${p.isRemote ? xIcon(p.netId) + ' ' : p.isPlayer && X.afk ? '💤 ' : ''}${esc(p.cfg.name)}</span>")
sub("<span>@${esc(p.user)}${p.isRemote && p.netZone && p.netZone !== 'town' ? ' · playing ' + ({ brawl: 'Wobble Brawl', kart: 'Wobble Kart', arena: 'Wobble Strike', soccer: 'Wobbly Soccer' }[p.netZone] || (MG.list[p.netZone] || {}).name || p.netZone) : ''}</span>",
    "<span>@${esc(p.user)}${p.isRemote && Net.on ? ' · ' + xWhereTxt(p.netId) : ''}</span>")
sub("            if (p.isRemote) row.append(ins, blk, ...socPeopleBtns(p));", "            if (p.isRemote) row.append(ins, blk, ...xPeopleBtns(p), ...socPeopleBtns(p));")
sub("            case 'match': this.matches[m.g] = m.m; this.fire('match', m.g, m.m); updateNetChip(); break;", "            case 'match': this.matches[m.g] = m.m; this.fire('match', m.g, m.m); updateNetChip(); xPresenceDirty(); break;")
# ask to join rides on the friend-request channel (a dm)
sub("            case 'dm': case 'party':", "            case 'dm': if (m.d && typeof m.d.k === 'string' && m.d.k.startsWith('ask')) { xAskGot(m); break; } // falls through\n            case 'party':")
sub("['Games menu', 'G or the Games button · every game in town, who\\'s playing, and a ride there'],", "['Games menu', 'G or the Games button · every game in town, who\\'s playing, and a ride there · 👁 Watch a match that\\'s on'], ['Where people are', 'Esc → People shows where everyone is: in town, in a lobby, playing or watching · Go to, Join, Watch or Ask to join them'], ['Ready up', 'In an online lobby press R or click Ready · when everyone is ready the game starts'], ['Away', 'After 3 minutes without input you\\'re marked 💤 away and leave lobbies that haven\\'t started'], ['Chat', '↑/↓ in the chat box: your last messages · your name in someone\\'s message is highlighted'],")

# ---------- Settings → Bot chat: hide the bots' small talk (chat lines and speech bubbles) ----------
sub("leftDrag: true };", "leftDrag: true, botChat: true };")
sub("const line = pick(BOT_LINES); ch.say(line); if (!ch.blocked) chatMsg(ch, line);", "const line = pick(BOT_LINES); if (settings.botChat) { ch.say(line); if (!ch.blocked) chatMsg(ch, line); }")
sub("setTimeout(() => { b.ch.say(reply); chatMsg(b.ch, reply); }, 900 + Math.random() * 1800);", "setTimeout(() => { if (!settings.botChat) return; b.ch.say(reply); chatMsg(b.ch, reply); }, 900 + Math.random() * 1800);")
sub("p.say(pick(['yay friends!', 'accepted :)', 'hi friend!']));", "if (settings.botChat) p.say(pick(['yay friends!', 'accepted :)', 'hi friend!']));")
sub("target.say(l); chatMsg(target, l);", "if (settings.botChat) { target.say(l); chatMsg(target, l); }")
sub("""        <div class="setrow"><div>Show FPS</div>${seg('fps', [[true, 'On'], [false, 'Off']])}</div>""",
    """        <div class="setrow"><div>Show FPS</div>${seg('fps', [[true, 'On'], [false, 'Off']])}</div>
        <div class="setrow"><div>Bot chat<small>Off hides the bots' chat messages and speech bubbles · real players are never hidden</small></div>${seg('botChat', [[true, 'On'], [false, 'Off']])}</div>""")
open(p, 'w', encoding='utf-8').write(s)
print('patched extras', len(s))

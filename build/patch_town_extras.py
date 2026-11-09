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
sub('<input id="chatIn" maxlength="120" placeholder="To chat click here or press / key"></div>', '<input id="chatIn" maxlength="120" placeholder="To chat click here or press / key"><button id="chatChan" class="hidden">All</button></div>')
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
    "function chatMsg(ch, text) { chatLine(`<b style=\"color:${nameColor(ch.user)}\">${esc(ch.cfg.name)}:</b> ${esc(cleanText(text))}`); }")
sub("    say(text) {\n        if (this.bubble)", "    say(text) {\n        text = cleanText(String(text));\n        if (this.bubble)")
sub("""    if (chatFocused()) {
        if (e.key === 'Enter')""", """    if (chatFocused()) {
        if (e.key === 'Tab') { e.preventDefault(); if (xInParty()) xSetChan(X.chan === 'party' ? 'all' : 'party'); return; }
        if (e.key === 'Enter')""")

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

open(p, 'w', encoding='utf-8').write(s)
print('patched extras', len(s))

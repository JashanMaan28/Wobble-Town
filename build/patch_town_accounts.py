"""Wobble Town: accounts (accounts_js.txt, accounts_css.txt), leaderboards, a nicer Esc menu, guest rules and the
town tour (tour_js.txt). Runs after every game and the extras, because it hooks into all of them:
the title screen gets a log in / sign up card, the menu gets Leaderboards and Account tabs, each game reports wins
to the leaderboards, and guests (Wobbler####) can't chat, pick a name, add friends or invite people."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:140])
    s = s.replace(a, b)

# ---------- styles and markup ----------
sub("        /* title + loading */", rd('accounts_css.txt') + "        /* title + loading */")
sub("""    <div class="tbtns"><button class="bigbtn" id="tPlay">Play</button><button class="bigbtn dark" id="tAvatar">Customize Avatar</button></div>
</div>""", """    <div id="tAuth" class="tcard"><div id="tForm"></div><div class="tor"><span>or</span></div><button class="bigbtn dark" id="tGuest">Play as a guest</button><p class="acsub tguestnote">Guests are Wobbler and a number, can't chat and don't save</p></div>
    <div id="tReady" class="hidden"><div class="tbtns"><button class="bigbtn" id="tPlay">Play</button><button class="bigbtn dark" id="tAvatar">Customize Avatar</button></div><p class="twho" id="tWho"></p></div>
</div>
<div id="tourBox" class="hidden"></div>""")
TROPHY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 01-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 007.5 11M17 6h3v1.5a3.5 3.5 0 01-3.5 3.5M12 14v3M8.5 20h7l-.8-3H9.3z"/></svg>'
USER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.2 4-6.5 8-6.5s7.2 2.3 8 6.5"/></svg>'
sub('        <div class="sheet">\n            <div class="tabs">', '        <div class="sheet">\n            <div class="mhead" id="mHead"></div>\n            <div class="tabs">')
sub('Friends</button>\n                <button class="tab" data-tab="settings">',
    f'Friends</button>\n                <button class="tab" data-tab="lb">{TROPHY}<span class="tl">Leaderboards</span></button>\n                <button class="tab" data-tab="account">{USER}<span class="tl">Account</span></button>\n                <button class="tab" data-tab="settings">')
sub('            <div class="pane hidden" id="pane-friends"></div>', '            <div class="pane hidden" id="pane-friends"></div>\n            <div class="pane hidden" id="pane-lb"></div>\n            <div class="pane hidden" id="pane-account"></div>')
sub('        <div class="admsec"><h4>👥 Players <small id="admOnline"></small>',
    '        <div class="admsec"><h4>🔑 Accounts <small>look someone up, or give them a new password</small></h4>\n            <div class="admline"><input id="admAcU" maxlength="16" placeholder="Username"><button class="obtn" id="admAcInfo">Look up</button><input id="admAcP" type="password" maxlength="72" placeholder="New password"><button class="obtn solid" id="admAcSet">Set password</button></div></div>\n        <div class="admsec"><h4>👥 Players <small id="admOnline"></small>')
sub("@${esc(p.user)} · ${zoneName(p.zone)}", "@${esc(p.user)}${p.acct ? '' : ' · <i>guest</i>'} · ${zoneName(p.zone)}")

# ---------- the menu ----------
sub("""    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    for (const p of ['people', 'friends', 'settings', 'help']) $('pane-' + p).classList.toggle('hidden', p !== t);
    if (t === 'people') renderPeople(); else if (t === 'friends') renderFriends(); else if (t === 'settings') renderSettings(); else renderHelp();""",
"""    document.querySelectorAll('#menu .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    for (const p of ['people', 'friends', 'lb', 'account', 'settings', 'help']) $('pane-' + p).classList.toggle('hidden', p !== t);
    if (t === 'people') renderPeople(); else if (t === 'friends') renderFriends(); else if (t === 'lb') renderLb(); else if (t === 'account') renderAccountPane(); else if (t === 'settings') renderSettings(); else { renderHelp(); tourHelpBtn(); }""")
sub("document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { Sound.click(); showTab(b.dataset.tab); }));",
    "document.querySelectorAll('#menu .tab').forEach(b => b.addEventListener('click', () => { Sound.click(); showTab(b.dataset.tab); }));")
sub("    if (open) { if (document.pointerLockElement) document.exitPointerLock(); showTab('people'); Sound.click(); }",
    "    if (open) { if (document.pointerLockElement) document.exitPointerLock(); showTab('people'); acctHead(); Sound.click(); }")

# ---------- guests ----------
sub("function sendChat(text) {\n    text = text.trim(); if (!text) return;",
    "function sendChat(text) {\n    text = text.trim(); if (!text) return;\n    if (!acctIn() && !/^\\/(e\\s|help\\b|\\?|games\\b)/i.test(text)) { acctNeedAccount('chat'); return; }")
sub("    else if (edCat === 'name') {\n        items.style.display = 'none';",
    """    else if (edCat === 'name') {
        items.style.display = 'none';
        if (!acctIn()) {   // guests don't pick a name
            const w0 = document.createElement('div');
            w0.innerHTML = `<div class="clabel">Name</div><p style="color:var(--sub);font-size:.9rem;margin:8px 0 14px;line-height:1.45">You're playing as a guest, so you're <b style="color:#fff">${esc(GUEST_NAME)}</b>. Make a free account to pick your own name.</p><button class="obtn solid" id="edJoin">Make an account</button>`;
            colors.appendChild(w0);
            w0.querySelector('#edJoin').onclick = () => { closeEditor(); if (gameActive) { toggleMenu(true); showTab('account'); } else { TITLE.mode = 'auth'; TITLE.form = 'signup'; acctTitle(); } };
            return;
        }""")
sub('<input class="namein" id="userIn" maxlength="20" value="${esc(A.user)}" style="margin-top:8px">',
    '<input class="namein" id="userIn" maxlength="20" value="${esc(A.user)}" style="margin-top:8px" readonly>')
sub("Shown as @${esc(A.user)} in the people list · 3–20 letters, numbers or _</p>", "Your account\\'s username · it can\\'t be changed</p>")
sub("function socPeopleBtns(p) {", "function socPeopleBtns(p) {\n    if (!acctIn() || (p.isRemote && Net.remotes.get(p.netId) && Net.remotes.get(p.netId).guest)) return [];")
sub("function xPeopleBtns(p) {", "function xPeopleBtns(p) {\n    if (!acctIn()) return [];")
sub("function renderFriends() {", "function renderFriends() {\n    if (!acctIn()) { $('pane-friends').innerHTML = `<div class=\"acguest\"><div class=\"acgi\">🔒</div><div><h3>Friends are for accounts</h3><p>Guests can't add friends or make parties. Make a free account in the Account tab, then add the people you play with.</p></div></div>`; return; }")
sub("            if (p.isRemote) row.append(ins, blk, ...xPeopleBtns(p), ...socPeopleBtns(p)); else row.append(ins, blk, fr);",
    "            if (p.isRemote) row.append(ins, blk, ...xPeopleBtns(p), ...socPeopleBtns(p)); else if (acctIn()) row.append(ins, blk, fr); else row.append(ins, blk);")

# ---------- online: log in with the session, learn what the server decided ----------
sub("build: BUILD, pid: Social.pid }); };", "build: BUILD, pid: Social.pid, tok: ACCT.tok || undefined }); };")
sub("            case 'welcome':\n                this.id = m.id; this.retry = 0; this.err = '';",
    "            case 'welcome':\n                this.id = m.id; this.retry = 0; this.err = '';\n                if (typeof acctOnWelcome === 'function') acctOnWelcome(m);")
sub("        const r = { id: p.id, afk: !!p.afk, pid: typeof p.pid === 'string' ? p.pid : null, name: p.name,",
    "        const r = { id: p.id, afk: !!p.afk, guest: !!p.guest, pid: typeof p.pid === 'string' ? p.pid : null, name: p.name,")

# ---------- the tour ----------
sub("    if (MP.url && MP.on && !Net.ws) Net.connect();\n}", "    if (MP.url && MP.on && !Net.ws) Net.connect();\n    setTimeout(tourMaybe, 900);\n}")
sub("        else updateCamera(dt);", "        else if (TOUR.on) tourCamera(dt);\n        else updateCamera(dt);")

# ---------- wins and kills for the leaderboards ----------
sub("    const won = solo ? brawl.winner === P : brawl.winTeam === P.team;", "    const won = solo ? brawl.winner === P : brawl.winTeam === P.team;\n    acctGame('brawl', won);")
sub("    $('krTitle').innerHTML = place === 1 ?", "    acctGame('kart', place === 1);\n    $('krTitle').innerHTML = place === 1 ?")
sub("won = mine && top && mine.sc === top.sc;", "won = mine && top && mine.sc === top.sc;\n    acctGame('prop', !!won);")
sub("    $('carTitle').innerHTML = top === meE ?", "    acctGame('camo', top === meE);\n    $('carTitle').innerHTML = top === meE ?")
sub("    smTask('play'); if (won) smTask('win');", "    smTask('play'); if (won) smTask('win');\n    acctGame('smash', won);")
sub("            csBig(w ? (e.s === CS.my ? 'YOU WIN!'", "            if (w && typeof CS.my === 'number' && CS.my >= 0) acctGame('cards', e.s === CS.my);\n            csBig(w ? (e.s === CS.my ? 'YOU WIN!'")
sub("    $('resTitle').innerHTML = title; $('resSub').textContent = sub;", "    acctGame('arena', !!iWon, { kills: (me && me.akills) || 0 });\n    $('resTitle').innerHTML = title; $('resSub').textContent = sub;")
sub("    $('wrTitle').textContent = won ? '🏆 VICTORY' : 'GAME OVER';", "    acctGame('wings', won, { kills: meR ? meR.k : 0 });\n    $('wrTitle').textContent = won ? '🏆 VICTORY' : 'GAME OVER';")
sub("    const won = W >= 0 && BW.me && BW.me.team === W;", "    const won = W >= 0 && BW.me && BW.me.team === W;\n    acctGame('beds', won, { kills: BW.me ? BW.me.kills + BW.me.finals : 0, beds: BW.me ? BW.me.beds : 0 });")

# ---------- the code ----------
WELCOME = """
// the server says who we are: a guest (maybe the login ran out), or the account
function acctOnWelcome(m) {
    if (acctIn() && m.guest) { acctExpired(); return; }
    if (!acctIn() && m.name && m.name !== myAvatar.name) { myAvatar.name = m.name; myAvatar.user = m.user || m.name; saveAvatar(); if (me) { me.cfg = myAvatar; me.user = myAvatar.user; me.rebuild(); } }
}
"""
sub("// =====================================================================\n//  MAIN LOOP", rd('accounts_js.txt') + WELCOME + rd('tour_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
open(p, 'w', encoding='utf-8').write(s)
print('patched accounts + tour', len(s))

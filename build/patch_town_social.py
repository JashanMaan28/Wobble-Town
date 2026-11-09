"""Wobble Town: friends and parties (online). The module is social_js.txt; this wires it into the town,
the multiplayer connection, the Esc menu, name tags and every minigame's online lobby. Runs after the mp patches."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()

def sub(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:120])
    s = s.replace(a, b)

# ---------- styles ----------
sub("        /* title + loading */", """        /* ---------- friends + parties ---------- */
        .mpchip.friend { outline: 2px solid #7cff8a; } .mpchip.party { outline: 2px solid #5ee6ff; background: rgba(94,230,255,0.16); }
        .socmk { font-weight: 800; margin-right: 2px; } .socmk.friend { color: #7cff8a; } .socmk.party { color: #5ee6ff; }
        #plist > div.friend span:first-child { color: #7cff8a; } #plist > div.party span:first-child { color: #5ee6ff; }
        #partyBox { border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 4px; padding-bottom: 4px; }
        #partyBox h5, #players h5 { margin: 0; } #partyBox > div { padding: 2px 12px; color: #5ee6ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } #partyBox > div.me { font-weight: 700; }
        #socNotes { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 40; display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; }
        .socnote { pointer-events: auto; background: rgba(18,18,21,0.92); border: 2px solid #5ee6ff; border-radius: 12px; padding: 10px 14px; display: flex; gap: 14px; align-items: center; font-size: 0.92rem; box-shadow: 0 6px 20px rgba(0,0,0,0.4); animation: socin 0.25s ease-out; max-width: 92vw; }
        .socnote .snb { display: flex; gap: 6px; } .socnote button { padding: 6px 12px; border-radius: 8px; background: #4b4d52; color: #fff; font-weight: 700; } .socnote button.on { background: #2e9e5b; }
        @keyframes socin { from { transform: translateY(-10px); opacity: 0; } }
        #pane-friends .sh { margin: 6px 0 8px; font-size: 1rem; } #pane-friends .sh small { color: var(--sub); font-weight: 500; margin-left: 6px; }
        #pane-friends .snote { color: var(--sub); background: var(--card); border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; font-size: 0.9rem; }
        .srow { padding: 8px 12px; } .srow img, .srow .sph { width: 42px; height: 42px; } .srow .sph { border-radius: 8px; background: #3a3c41; display: flex; align-items: center; justify-content: center; color: var(--sub); }
        .srow.party { box-shadow: inset 3px 0 0 #5ee6ff; } .srow.friend { box-shadow: inset 3px 0 0 #7cff8a; } .srow.off { opacity: 0.6; }
        .sbtn { padding: 8px 12px; border-radius: 9px; background: #4b4d52; color: #fff; font-weight: 700; font-size: 0.85rem; white-space: nowrap; } .sbtn:hover { background: #5a5c62; }
        .sbtn.on { background: #2e9e5b; } .sbtn.on:hover { background: #36b368; } .sbtn.warn:hover { background: #b03a3a; }
        .sdot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: #6b6f76; margin-right: 7px; vertical-align: middle; } .sdot.on { background: #3bd97a; box-shadow: 0 0 6px #3bd97a; }
        .sfoot { display: flex; gap: 8px; align-items: center; margin: 2px 0 14px; color: var(--sub); font-size: 0.85rem; } .sfoot span { flex: 1; }
        .fbtn.party { background: #1d6f80; }
        /* title + loading */""")

# ---------- markup ----------
sub('''People</button>
                <button class="tab" data-tab="settings">''', '''People</button>
                <button class="tab" data-tab="friends"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.5l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/></svg>Friends</button>
                <button class="tab" data-tab="settings">''')
sub('''            <div class="pane hidden" id="pane-settings"></div>''', '''            <div class="pane hidden" id="pane-friends"></div>
            <div class="pane hidden" id="pane-settings"></div>''')
sub('''<div id="players"><h5>People</h5>''', '''<div id="players"><div id="partyBox" class="hidden"></div><h5>People</h5>''')
sub('<div id="toast"></div>', '<div id="toast"></div>\n<div id="socNotes"></div>')

# ---------- the Friends tab ----------
sub("    for (const p of ['people', 'settings', 'help']) $('pane-' + p).classList.toggle('hidden', p !== t);\n    if (t === 'people') renderPeople(); else if (t === 'settings')",
    "    for (const p of ['people', 'friends', 'settings', 'help']) $('pane-' + p).classList.toggle('hidden', p !== t);\n    if (t === 'people') renderPeople(); else if (t === 'friends') renderFriends(); else if (t === 'settings')")

# ---------- the module ----------
sub("// =====================================================================\n//  MAIN LOOP", rd('social_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")

# ---------- multiplayer connection ----------
sub("this.send({ t: 'hello', name: myAvatar.name, user: myAvatar.user, av: myAvatar, build: BUILD });", "this.send({ t: 'hello', name: myAvatar.name, user: myAvatar.user, av: myAvatar, build: BUILD, pid: Social.pid });")
sub("const r = { id: p.id, name: p.name, user: p.user, av, buf: [],", "const r = { id: p.id, pid: typeof p.pid === 'string' ? p.pid : null, name: p.name, user: p.user, av, buf: [],")
sub("                systemMsg(`Connected to the multiplayer server · ${this.remotes.size + 1} online`);",
    "                systemMsg(`Connected to the multiplayer server · ${this.remotes.size + 1} online`);\n                socOnWelcome();")
sub("            case 'join': this.addRemote(m.p); systemMsg(`${m.p.name} joined the game`); updateNetChip(); break;",
    "            case 'join': this.addRemote(m.p); systemMsg(`${m.p.name} joined the game`); updateNetChip(); socOnJoin(m.p.id); break;")
sub("if (r) { systemMsg(`${r.name} left the game`); this.removeRemote(m.id); } updateNetChip(); break; }",
    "if (r) { systemMsg(`${r.name} left the game`); this.removeRemote(m.id); } updateNetChip(); socOnLeave(m.id); break; }")
sub("if (r.ch) { r.ch.cfg = r.av; r.ch.user = r.user; r.ch.rebuild(); } renderPlayerList(); } break; }",
    "if (r.ch) { r.ch.cfg = r.av; r.ch.user = r.user; r.ch.rebuild(); } socRefresh(); } break; }")
sub("            case 'mend': this.fire('mend', m.g, m.res); break;",
    "            case 'mend': this.fire('mend', m.g, m.res); break;\n            case 'dm': case 'party': case 'pinv': case 'pdecline': case 'perr': case 'pfollow': socHandle(m); break;")
sub("    dropAll() { for (const id of [...this.remotes.keys()]) this.removeRemote(id); }",
    "    dropAll() { for (const id of [...this.remotes.keys()]) this.removeRemote(id); socReset(); }")

# ---------- name tags: friends in green with a star, party in blue ----------
sub("function nameTag(name) {", "function nameTag(name, col = '#ffffff') {")
sub("g.strokeText(name, w / 2, h / 2); g.fillStyle = '#ffffff'; g.fillText(name, w / 2, h / 2);", "g.strokeText(name, w / 2, h / 2); g.fillStyle = col; g.fillText(name, w / 2, h / 2);")
sub("        this.tag = nameTag(this.cfg.name);\n", "        this.tag = nameTag((this.tagMark || '') + this.cfg.name, this.tagCol || '#ffffff');\n")

# ---------- people lists ----------
sub("""(a.isPlayer ? 2 : a.isRemote ? 1 : 0)).map(p => `<div class="${p.isPlayer ? 'me' : ''}"><span>${p.isRemote ? '🌐 ' : ''}${esc(p.cfg.name)}</span>${p.friend === 2 ? '<span>★</span>' : ''}</div>`).join(''); }""",
    """(a.isPlayer ? 2 : a.isRemote ? 1 : 0)).map(p => { const pt = p.isRemote && socInParty(p.netId); return `<div class="${p.isPlayer ? 'me' : pt ? 'party' : p.friend === 2 ? 'friend' : ''}"><span>${p.isRemote ? '🌐 ' : ''}${esc(p.cfg.name)}</span>${pt ? '<span style="color:#5ee6ff">🎉</span>' : p.friend === 2 ? '<span style="color:#7cff8a">★</span>' : ''}</div>`; }).join(''); }""")
sub("            if (p.isRemote) row.append(ins, blk); else row.append(ins, blk, fr);", "            if (p.isRemote) row.append(ins, blk, ...socPeopleBtns(p)); else row.append(ins, blk, fr);")
sub("                setTimeout(() => { p.friend = 2; systemMsg(", "                setTimeout(() => { p.friend = 2; socRefresh(); systemMsg(")
sub("['Multiplayer', 'Settings → Multiplayer server · the chip at the top shows who\\'s online'],",
    "['Multiplayer', 'Settings → Multiplayer server · the chip at the top shows who\\'s online'], ['Friends & parties', 'Esc → Friends · add friends, invite them to a party · when the leader opens a minigame the party follows'],")

# ---------- every online lobby highlights friends and your party ----------
n = s.count("class=\"mpchip${id === Net.id ? ' me' : ''}")
assert n >= 3, n
s = s.replace("class=\"mpchip${id === Net.id ? ' me' : ''}", "class=\"mpchip${id === Net.id ? ' me' : ''}${socChipCls(id)}")
n = s.count("${esc(Net.nameOf(id))}${id === Net.id ? ' (you)' : ''}")
assert n >= 3, n
s = s.replace("${esc(Net.nameOf(id))}${id === Net.id ? ' (you)' : ''}", "${socChipMark(id)}${esc(Net.nameOf(id))}${id === Net.id ? ' (you)' : ''}")
sub("${m.members.map(id => esc(Net.nameOf(id))).join(', ')}", "${m.members.map(id => socChipMark(id) + esc(Net.nameOf(id))).join(', ')}")

# ---------- team games put a party on the same team ----------
# Wobble Strike
sub("""    humans.forEach((id, i) => {
        const team = !M.teams ? i : arena.cfg.coop ? (teams[0].length < per ? 0 : 1) : (teams[0].length <= teams[1].length ? 0 : 1);""",
    """    const pSplit = socTeamSplit(humans, m, per);
    humans.forEach((id, i) => {
        const team = !M.teams ? i : arena.cfg.coop ? (teams[0].length < per ? 0 : 1) : pSplit[id];""")
# Wobble Brawl
sub("""    const D = BDIFF[cf.diff] || BDIFF.normal;
    const roster = teams.map((team, i) => {
        if (i < humans.length) { const id = humans[i];""", """    const D = BDIFF[cf.diff] || BDIFF.normal;
    const hslot = socBrawlSlots(humans, m, teams, mode !== 'solo'); let bi = 0;
    const roster = teams.map((team, i) => {
        if (hslot[i]) { const id = hslot[i];""")
sub("champ: pool[(i - humans.length) % Math.max(1, pool.length)] || pick(CHAMP_ORDER)", "champ: pool[(bi++) % Math.max(1, pool.length)] || pick(CHAMP_ORDER)")

open(p, 'w', encoding='utf-8').write(s)
print('patched social', len(s))

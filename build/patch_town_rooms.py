"""Wobble Town: rooms (rooms_js.txt). Several matches of the same game at once: the server keeps rooms per game, the
client keeps the room list, and walking up to a game that others are playing shows a picker (watch / join / new / offline)."""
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

CSS = """        /* ---------- rooms: what's on in a game ---------- */
        #roomPick .lobby { width: min(620px, 95vw); }
        #roomPick h2 span { color: #ffd23f; }
        #xrList { display: grid; gap: 8px; margin: 10px 0 14px; max-height: 52vh; overflow-y: auto; }
        .xrrow { display: flex; align-items: center; gap: 12px; background: rgba(255,255,255,0.06); border-radius: 14px; padding: 10px 12px; }
        .xrrow.on { background: linear-gradient(90deg, rgba(94,230,255,0.12), rgba(255,255,255,0.05)); }
        .xri { font-size: 1.5rem; } .xrn { flex: 1; min-width: 0; } .xrn b { display: block; } .xrn span { color: var(--sub); font-size: 0.82rem; }
        .xrb { display: flex; gap: 6px; } .xrb .obtn { flex: 0 0 auto; padding: 8px 12px; font-size: 0.85rem; }
        .xrnone { color: var(--sub); text-align: center; padding: 18px; }
        .xrfoot { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; } .xrfoot .obtn { padding: 10px; }
"""
HTML = """<div id="roomPick" class="overlay hidden">
    <div class="lobby">
        <h2 id="xrTitle">GAMES</h2>
        <p>Others are playing this right now. Watch a game that's going, join a lobby, or start your own.</p>
        <div id="xrList"></div>
        <div class="xrfoot"><button class="obtn" id="xrBack">Back <small style="color:var(--sub)">Esc</small></button><button class="obtn" id="xrSolo">Play offline vs bots</button><button class="obtn solid" id="xrNew">Start a new lobby <small>Enter</small></button></div>
    </div>
</div>
"""
sub("        /* title + loading */", CSS + "        /* title + loading */")
sub('<div id="toast"></div>', HTML + '<div id="toast"></div>')
# the network layer: the room list, and where the next join goes
sub("    mjoin(g, pick) { this.send({ t: 'mjoin', g, pick }); },",
    "    mjoin(g, pick) { const r = (this.wantRoom || {})[g]; if (r === 'none') return; if (this.wantRoom) delete this.wantRoom[g]; this.send(r ? { t: 'mjoin', g, pick, room: r } : { t: 'mjoin', g, pick }); },")
sub("                this.matches = m.matches || {};", "                this.matches = m.matches || {}; this.rooms = m.rooms || {};")
sub("            case 'match': this.matches[m.g] = m.m;", "            case 'rooms': this.rooms[m.g] = m.list || []; if (typeof xrChanged === 'function') xrChanged(m.g); break;\n            case 'match': this.matches[m.g] = m.m;")
# watching a particular room
sub("Net.mwatch = (g) => Net.send({ t: 'mwatch', g });", "Net.mwatch = (g, room) => Net.send(room ? { t: 'mwatch', g, room } : { t: 'mwatch', g });")
sub("function xWatch(g) {", """function xWatch(g, room) {
    // several games on: pick which one to watch
    if (!room && XR_GAMES[g] && Net.on) { const on = xrList(g).filter(r => r.state === 'playing' && !r.members.includes(Net.id)); if (on.length > 1) { const S = xGameSpot(XG.find(x => x.id === g)); xGamesClose(); xrOpen(g, S && S.act ? S.act : () => {}); return; } if (on.length) room = on[0].id; }""")
sub("    xGamesClose(); X.watchReq = g; Net.mwatch(g);", "    xGamesClose(); X.watchReq = g; Net.mwatch(g, room);")
# where people are, now that games have several rooms
sub("""    for (const g in Net.matches) {
        const m = Net.matches[g]; if (!m) continue;
        if (m.members.includes(id)) return { kind: m.state === 'playing' || g === 'soccer' ? 'play' : 'lobby', g, afk };""",
"""    for (const g in Net.rooms) for (const r of Net.rooms[g] || []) {
        if (r.members.includes(id)) return { kind: r.state === 'playing' || g === 'soccer' ? 'play' : 'lobby', g, afk };
        if (r.waiting.includes(id)) return { kind: 'wait', g, afk };
    }
    for (const g in Net.matches) {
        const m = Net.matches[g]; if (!m) continue;
        if (m.members.includes(id)) return { kind: m.state === 'playing' || g === 'soccer' ? 'play' : 'lobby', g, afk };""")
sub("    const m = Net.match(g.id), lob = m ? m.members.length + m.waiting.length : 0;",
    "    const lob = (Net.rooms[g.id] || []).filter(r => r.state === 'lobby').reduce((n, r) => n + r.members.length + r.waiting.length, 0);")
sub("function xWatchable(g) { const m = Net.on && Net.matches[g]; return !!m && m.state === 'playing' && g !== 'soccer' && xCanWatch(g) && !m.members.includes(Net.id); }",
    "function xWatchable(g) { return Net.on && g !== 'soccer' && xCanWatch(g) && (Net.rooms[g] || []).some(r => r.state === 'playing' && !r.members.includes(Net.id)); }")
sub("    for (const g of Object.keys(SOC_GAMES)) { const m = Net.match(g); if (m && (m.members.includes(r.id) || m.waiting.includes(r.id)))",
    "    for (const g of Object.keys(SOC_GAMES)) { const m = (Net.rooms[g] || []).find(x => x.members.includes(r.id) || x.waiting.includes(r.id)); if (m && (m.members.includes(r.id) || m.waiting.includes(r.id)))")
# following your party leader: into their room, whatever you picked before
sub("function socFollow(g, from) {", "function socFollow(g, from) {\n    if (Net.wantRoom) delete Net.wantRoom[g];")
sub("// =====================================================================\n//  MAIN LOOP", rd('rooms_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
open(p, 'w', encoding='utf-8').write(s)
print('patched rooms', len(s))

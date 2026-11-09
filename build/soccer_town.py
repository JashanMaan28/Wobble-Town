"""Makes the Wobble Town edition of Wobbly Soccer (played on the arcade cabinet, inside an iframe).

When the page has window.__WT__ (set by Wobble Town before the game loads):
  - online play goes through Wobble Town's multiplayer server: each Realtime channel becomes a
    TownChannel that posts {wtsoc, topic, data} to the town, which relays it to the other players
  - everyone online shares one room, "TOWN"; the town tells the game whether it hosts it
  - the main menu's Play Online asks the town to join the shared room
Without window.__WT__ the game is unchanged.
Usage: python3 -I soccer_town.py <wobbly-soccer.html> <out.html>
"""
import sys
s = open(sys.argv[1], encoding='utf-8').read()
def sub(a, b):
    global s
    c = s.count(a); assert c == 1, (c, a[:90]); s = s.replace(a, b)

# our player id is the town's id
sub("            id: (() => { try { const a = new Uint32Array(3);", "            id: window.__WT__ && window.__WT__.id ? String(window.__WT__.id) : (() => { try { const a = new Uint32Array(3);")
sub("        const LOCAL_TEST = /[?&]nettest\\b/.test(location.search);",
    """        const TOWN = !!window.__WT__;   // running on the Wobble Town arcade cabinet
        const LOCAL_TEST = /[?&]nettest\\b/.test(location.search) || TOWN;""")
# channels ride on the town's connection
sub("        // Signs in (anonymously) so every message carries a verified user id, and creates the client.",
    """        // Wobble Town: a channel whose messages go through the town's multiplayer server
        const townChans = new Set();
        window.addEventListener('message', (e) => {
            const d = e.data;
            if (!TOWN || !d || !d.wtsoc || e.source !== window.parent) return;
            for (const c of [...townChans]) if (d.topic === '*' || d.topic === c.topic) c.recv(d.data);
        });
        class TownChannel extends LocalChannel {
            constructor(topic) {
                super('wt-' + Math.random());
                try { this.bc.close(); } catch (e) { /* ignore */ }
                this.topic = topic; townChans.add(this);
                this.bc = { postMessage: (data) => { try { window.parent.postMessage({ wtsoc: 1, topic, data }, '*'); } catch (e) { /* town gone */ } }, close: () => townChans.delete(this) };
            }
        }

        // Signs in (anonymously) so every message carries a verified user id, and creates the client.""")
sub("            if (LOCAL_TEST) return new LocalChannel(topic);", "            if (TOWN) return new TownChannel(topic);\n            if (LOCAL_TEST) return new LocalChannel(topic);")
sub("            olStatus(LOCAL_TEST ? 'Test mode: rooms only connect tabs in this browser.' : '');", "            olStatus(TOWN ? '' : LOCAL_TEST ? 'Test mode: rooms only connect tabs in this browser.' : '');")
# Play Online on the main menu = join the town's shared room
sub("        $('online-btn').addEventListener('click', () => { Sound.init(); Sound.click(); openOnline(); });",
    "        $('online-btn').addEventListener('click', () => { Sound.init(); Sound.click(); if (TOWN) { try { window.parent.postMessage({ wobbly: 1, type: 'wantOnline' }, '*'); } catch (e) { /* ignore */ } return; } openOnline(); });")
# the town passes its settings in directly (an embedded page has no address bar to read them from)
sub("        const HUB = (() => { try { const q = new URLSearchParams(location.search); return q.get('hub') ? q : null; } catch (e) { return null; } })();",
    "        const HUB = (() => { try { const q = new URLSearchParams(window.__WT__ || location.search); return q.get('hub') ? q : null; } catch (e) { return null; } })();")
sub("                await netOpen(code.length === 4 ? code : randomCode(), code.length !== 4);",
    "                if (TOWN) await netOpen('TOWN', HUB.get('host') === '1');\n                else await netOpen(code.length === 4 ? code : randomCode(), code.length !== 4);")
open(sys.argv[2], 'w', encoding='utf-8').write(s)
print('soccer town edition ->', sys.argv[2], len(s) // 1024, 'KB')

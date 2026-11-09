"""Lets a Wobbly game run inside Wobbly Hub (wobbly-hub.html), in an iframe.

URL: <game>.html?hub=1&name=..&skin=..&hat=..&boots=..&acc=..&join=CODE   (or &create=1)
The game opens online play straight away, creates or joins the room, reports the room to the
hub every second ({wobbly:1, type:'room', ...}) and tells it when the player leaves ({type:'left'}).
"""

def apply_hub_link(P):
    # Leaving a room from inside the hub goes back to the hub
    P.sub("""            setOlBusy(false);
            showOlView();
            olStatus(msg || '', err);
        }""",
"""            setOlBusy(false);
            showOlView();
            olStatus(msg || '', err);
            hubPost({ type: 'left', msg: msg || '' });
        }""")
    P.sub("""            if (net.active) { netLeave(net.isHost ? 'Room closed.' : 'You left the room.'); return; }
            onlineScreen.classList.add('hidden');""",
"""            if (net.active) { netLeave(net.isHost ? 'Room closed.' : 'You left the room.'); return; }
            if (inHub) { hubPost({ type: 'left', msg: '' }); return; }
            onlineScreen.classList.add('hidden');""")
    P.sub("""        requestAnimationFrame(frame);
    })();""",
"""        requestAnimationFrame(frame);

        // =====================================================================
        //  HUB LINK: launched from Wobbly Hub (wobbly-hub.html) inside an iframe
        //  ?hub=1&name=..&skin=..&hat=..&boots=..&acc=..&join=CODE (or &create=1)
        // =====================================================================
        const HUB = (() => { try { const q = new URLSearchParams(location.search); return q.get('hub') ? q : null; } catch (e) { return null; } })();
        const inHub = !!HUB && window.parent !== window;
        function hubPost(m) {
            if (!inHub) return;
            try { window.parent.postMessage({ wobbly: 1, ...m }, '*'); } catch (e) { /* hub gone */ }
        }
        if (inHub) {
            // The hub's look and name become Player 1's for this visit
            for (const k of ['skin', 'hat', 'boots', 'acc']) {
                const v = HUB.get(k);
                if (v) settings['p1' + k[0].toUpperCase() + k.slice(1)] = Cosmetics.resolve(k, v);
            }
            netStore.name = String(HUB.get('name') || netStore.name || 'Player').replace(/[\\u0000-\\u001f\\u007f]/g, '').trim().slice(0, 12) || 'Player';
            saveNetStore();
            refreshMenu();
            openOnline();
            const code = String(HUB.get('join') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
            setTimeout(async () => {
                await netOpen(code.length === 4 ? code : randomCode(), code.length !== 4);
                if (!net.active) hubPost({ type: 'left', msg: $('ol-status').textContent });
            }, 50);
            setInterval(() => hubPost({
                type: 'room', game: GAME_ID, active: net.active, code: net.code, host: net.isHost,
                players: Object.keys(net.roster).length, seated: Object.keys(net.seats).length,
                max: settings.teams === 2 ? 4 : 2, inMatch: net.inMatch
            }), 1000);
        }
    })();""")

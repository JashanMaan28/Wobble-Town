"""Lobby team picking for the online room code. Shared by soccer and volleyball builds."""

def apply_team_picking(P, game_id):
    # ---------- CSS: seat buttons, team headers, bench ----------
    P.sub("""        .ol-players { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .ol-seat {
            padding: 6px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.06); color: #dfe6e9;
            font-size: 0.85rem; font-weight: 700; border-left: 4px solid; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .ol-seat.t1 { border-color: var(--neon-blue); }
        .ol-seat.t2 { border-color: var(--neon-red); }
        .ol-seat.empty { color: #6c7a86; font-weight: 600; }""",
"""        .ol-players { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .ol-team-head { font-size: 0.68rem; font-weight: 800; letter-spacing: 2px; text-transform: uppercase; text-align: center; }
        .ol-team-head.t1 { color: var(--neon-blue); }
        .ol-team-head.t2 { color: var(--neon-red); }
        .ol-seat {
            padding: 6px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.06); color: #dfe6e9;
            font-size: 0.85rem; font-weight: 700; border-left: 4px solid; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            width: 100%; text-align: left; cursor: default; transition: background 0.15s;
        }
        .ol-seat.t1 { border-color: var(--neon-blue); }
        .ol-seat.t2 { border-color: var(--neon-red); }
        .ol-seat.empty { color: #8a98a5; font-weight: 600; background: rgba(255, 255, 255, 0.03); }
        .ol-seat.can { cursor: pointer; }
        .ol-seat.can:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
        .ol-seat.mine { box-shadow: inset 0 0 0 2px var(--gold); }
        .ol-bench { grid-column: 1 / -1; color: #a4b0be; font-size: 0.76rem; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ol-bench b { color: #fff; }""")

    # ---------- Which game a room belongs to (soccer and volleyball share the rooms table) ----------
    P.sub("""        const NET_STORE = 'wobblySoccer.online.v1';""",
f"""        const NET_STORE = 'wobblySoccer.online.v1';
        const GAME_ID = '{game_id}';   // rooms are shared between the Wobbly games; lobby/hello messages carry this so they don't mix""")

    # ---------- Nobody gets a seat automatically ----------
    P.sub("""                hostId: asHost ? net.id : hostId, roster: {}, seats: asHost ? { 1: net.id } : {},
                inputs: {}, snaps: [], mySeat: asHost ? 1 : 0, fx: [], gch: null, gchs: {}, helloInfo: {}, pred: null""",
"""                hostId: asHost ? net.id : hostId, roster: {}, seats: {}, wantSeq: 0,
                inputs: {}, snaps: [], mySeat: 0, fx: [], gch: null, gchs: {}, helloInfo: {}, pred: null""")
    P.sub("""                        olStatus('Share the room code with your friends.'); netHostSync();""",
"""                        netHostSync(); netLobbyStatus();""")

    # Guest hello: one builder, so seat requests carry the same look
    P.sub("""                        netSend('hello', { name, skin: settings.p1Skin, hat: settings.p1Hat, boots: settings.p1Boots, acc: settings.p1Acc });""",
"""                        netSend('hello', netHello());""")
    P.sub("""        // Host: listen on one guest's line.""",
"""        function netHello(extra) {
            return { game: GAME_ID, name: netStore.name || 'Player', skin: settings.p1Skin, hat: settings.p1Hat, boots: settings.p1Boots, acc: settings.p1Acc, ...extra };
        }

        // Host: listen on one guest's line.""")

    # Host: accept seat requests that ride on the guest's hello
    P.sub("""        function netOnHello(uid, m) {
            if (!net.isHost || !m || typeof m !== 'object') return;
            const prev = net.helloInfo[uid];
            net.helloInfo[uid] = { name: String(m.name || 'Player').slice(0, 12), skin: Cosmetics.resolve('skin', m.skin), hat: Cosmetics.resolve('hat', m.hat), boots: Cosmetics.resolve('boots', m.boots), acc: Cosmetics.resolve('acc', m.acc), t: prev ? prev.t : Date.now() };
            netHostSync();
        }""",
"""        function netOnHello(uid, m) {
            if (!net.isHost || !m || typeof m !== 'object') return;
            if ((m.game || 'soccer') !== GAME_ID) return;   // someone opened this code in a different Wobbly game
            const prev = net.helloInfo[uid];
            // Seat requests ride on hello (guests have no other message to the host in the lobby).
            // wq counts the guest's requests, so a resent or stale hello never repeats an old one.
            const wq = Math.max(0, +m.wq || 0), lastWq = prev ? prev.wq : 0;
            net.helloInfo[uid] = { name: String(m.name || 'Player').slice(0, 12), skin: Cosmetics.resolve('skin', m.skin), hat: Cosmetics.resolve('hat', m.hat), boots: Cosmetics.resolve('boots', m.boots), acc: Cosmetics.resolve('acc', m.acc), t: prev ? prev.t : Date.now(), wq: Math.max(wq, lastWq) };
            if (wq > lastWq) netSetSeat(uid, m.want);
            netHostSync();
        }

        // Host: put a player in a seat (0 = no seat, they watch). Only in the lobby, and only into an empty seat.
        function netSetSeat(id, s) {
            if (!net.isHost || net.inMatch) return false;
            const max = settings.teams === 2 ? 4 : 2;
            s = s | 0;
            if (s < 0 || s > max || (s && net.seats[s] && net.seats[s] !== id)) return false;
            for (const k of Object.keys(net.seats)) if (net.seats[k] === id) delete net.seats[k];
            if (s) net.seats[s] = id;
            return true;
        }

        // Anyone: click an empty seat to take it, your own seat to get up. The host can also clear someone else's seat.
        function netSeatClick(s) {
            if (!net.active || net.inMatch) return;
            Sound.init(); Sound.click();
            const id = net.seats[s];
            let want;
            if (id === net.id) want = 0;
            else if (!id) want = s;
            else if (net.isHost) { delete net.seats[s]; netHostSync(); return; }
            else return;
            if (net.isHost) { netSetSeat(net.id, want); netHostSync(); netLobbyStatus(); return; }
            net.wantSeq = (net.wantSeq || 0) + 1;
            netSend('hello', netHello({ want, wq: net.wantSeq }));
            olStatus(want ? `Joining ${s % 2 ? 'Blue' : 'Red'}…` : 'Leaving your seat…');
        }

        function netLobbyStatus() {
            if (!net.active || net.inMatch) return;
            const team = net.mySeat ? (net.mySeat % 2 ? 'Blue' : 'Red') : '';
            if (net.isHost) olStatus(team ? `You're on ${team}. Share the room code, then kick off when everyone has a seat.` : 'Share the room code. Everyone clicks a seat on Blue or Red.');
            else olStatus(team ? `You're on ${team}. Waiting for the host to kick off…` : 'Click a seat on Blue or Red to play. Without a seat you watch.');
        }""")

    P.sub("""        function netLobbyPayload() { return { host: net.id, seats: net.seats, roster: net.roster, inMatch: net.inMatch, s: pickSettings() }; }""",
"""        function netLobbyPayload() { return { game: GAME_ID, host: net.id, seats: net.seats, roster: net.roster, inMatch: net.inMatch, s: pickSettings() }; }""")

    # ---------- Host sync: keep chosen seats, no auto-fill ----------
    P.sub("""        // Host: rebuild the roster from presence and hand out seats.
        // Seats 1 and 3 are Blue, 2 and 4 are Red. Extra people watch.""",
"""        // Host: rebuild the roster from presence and drop seats whose player left.
        // Seats 1 and 3 are Blue, 2 and 4 are Red. Players pick their own seat; anyone without one watches.""")
    P.sub("""                const h = net.helloInfo[id];
                if (h) roster[id] = { ...h };""",
"""                const h = net.helloInfo[id];
                if (h) { const { wq, ...pub } = h; roster[id] = pub; }""")
    P.sub("""            for (const s of [2, 3, 4]) {
                const id = net.seats[s];
                if (!id) continue;
                if (!roster[id] || (!net.inMatch && s > max)) {
                    delete net.seats[s];
                    if (net.inMatch) netSeatToBot(s);
                }
            }
            if (!net.inMatch) {
                const seated = new Set(Object.values(net.seats));
                const waiting = Object.keys(roster).filter(id => !seated.has(id)).sort((a, b) => roster[a].t - roster[b].t);
                for (let s = 2; s <= max && waiting.length; s++) if (!net.seats[s]) net.seats[s] = waiting.shift();
            }
            netSend('lobby', netLobbyPayload());""",
"""            for (const s of [1, 2, 3, 4]) {
                const id = net.seats[s];
                if (!id) continue;
                if (!roster[id] || (!net.inMatch && s > max)) {
                    delete net.seats[s];
                    if (net.inMatch) netSeatToBot(s);
                }
            }
            net.mySeat = 0;
            for (const s in net.seats) if (net.seats[s] === net.id) net.mySeat = +s;
            netSend('lobby', netLobbyPayload());""")

    P.sub("""            if (fromLobby && Object.keys(net.seats).length < 2) { olStatus('Waiting for at least one more player.', true); return; }""",
"""            if (fromLobby && Object.keys(net.seats).length < 2) { olStatus('Pick teams first: at least two players need a seat.', true); return; }""")
    P.sub("""            olStatus('Back in the lobby. Kick off when everyone is ready.');
            netHostSync();""",
"""            netHostSync();
            olStatus('Back in the lobby. Change seats if you like, then kick off.');""")
    P.sub("""            netEnterLobbyUI();
            olStatus(net.mySeat ? 'Waiting for the host to kick off…' : 'You are watching this room.');""",
"""            netEnterLobbyUI();
            netLobbyStatus();""")

    # ---------- Guest: reject rooms from a different Wobbly game ----------
    P.sub("""            if (!m || typeof m !== 'object' || typeof m.host !== 'string') return false;
            if (net.hostId && m.host !== net.hostId) return false;""",
"""            if (!m || typeof m !== 'object' || typeof m.host !== 'string') return false;
            if (net.hostId && m.host !== net.hostId) return false;
            const game = m.game || 'soccer';
            if (game !== GAME_ID) {
                // Only trust this from the room's real host (known from the rooms table, or announced as host in presence)
                const pm = !net.hostId && net.channel && net.channel.presenceState ? (net.channel.presenceState() || {})[m.host] : null;
                if (net.hostId || (pm && pm[0] && pm[0].host === true)) netLeave(`Room ${net.code} is a Wobbly ${String(game)[0].toUpperCase() + String(game).slice(1)} room. Open that game to join it.`, true);
                return false;
            }""")
    P.sub("""            if (m.inMatch) { netOnStart(m); return; }   // joined mid-match: watch it
            olStatus(net.mySeat ? 'Waiting for the host to kick off…' : 'The room is full, so you are watching.');
            renderLobby();""",
"""            if (m.inMatch) { netOnStart(m); return; }   // joined mid-match: watch it
            renderLobby();
            netLobbyStatus();""")

    # ---------- Lobby: clickable seats by team ----------
    P.sub("""            const box = $('ol-players');
            box.innerHTML = '';
            for (let s = 1; s <= max; s++) {
                const id = net.seats[s], who = id && net.roster[id];
                const d = document.createElement('div');
                d.className = `ol-seat t${s % 2 ? 1 : 2}` + (who ? '' : ' empty');
                d.textContent = who
                    ? who.name + (id === net.id ? ' (you)' : '') + (id === net.hostId ? ' ★' : '')
                    : (two ? 'Open · a bot plays here' : 'Waiting for a player…');
                box.appendChild(d);
            }""",
"""            const box = $('ol-players');
            box.innerHTML = '';
            for (const t of [1, 2]) {
                const h = document.createElement('div');
                h.className = `ol-team-head t${t}`;
                h.textContent = t === 1 ? 'Blue' : 'Red';
                box.appendChild(h);
            }
            // Grid order 1,2,3,4 puts Blue (odd seats) on the left and Red (even seats) on the right
            for (let s = 1; s <= max; s++) {
                const id = net.seats[s], who = id && net.roster[id], mine = id === net.id, t = s % 2 ? 1 : 2;
                const teamName = t === 1 ? 'Blue' : 'Red';
                const b = document.createElement('button');
                let can = false;
                if (who) {
                    b.textContent = who.name + (mine ? ' (you)' : '') + (id === net.hostId ? ' ★' : '');
                    if (mine) { can = true; b.title = 'Click to leave this seat'; }
                    else if (net.isHost) { can = true; b.title = `Take ${who.name} off ${teamName}`; }
                } else {
                    b.textContent = `+ Join ${teamName}`;
                    b.title = two ? `Sit on ${teamName}. Seats nobody takes are played by a bot.` : `Sit on ${teamName}`;
                    can = true;
                }
                b.className = `ol-seat t${t}` + (who ? '' : ' empty') + (mine ? ' mine' : '') + (can ? ' can' : '');
                if (can) b.addEventListener('click', () => { netSeatClick(s); b.blur(); });
                box.appendChild(b);
            }
            const seatedIds = new Set(Object.values(net.seats));
            const bench = Object.keys(net.roster).filter(id => !seatedIds.has(id));
            if (bench.length) {
                const d = document.createElement('div');
                d.className = 'ol-bench';
                d.append('No team yet: ');
                bench.forEach((id, i) => {
                    const nm = document.createElement('b');
                    nm.textContent = net.roster[id].name + (id === net.id ? ' (you)' : '');
                    d.append(i ? ', ' : '', nm);
                });
                box.appendChild(d);
            }""")
    P.sub("""                watchers ? `${watchers} watching` : ''].filter(Boolean).join(' · ');""",
"""                two ? 'empty seats get bots' : '', watchers ? `${watchers} without a team` : ''].filter(Boolean).join(' · ');""")

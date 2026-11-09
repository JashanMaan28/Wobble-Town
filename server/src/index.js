// Wobble Town multiplayer server: one Cloudflare Worker + one Durable Object ("the world").
//
// Every player opens a WebSocket to /ws. The World object:
//   - keeps the list of who's online (name, avatar, where they are in town)
//   - relays town movement, chat and emotes to everyone else
//   - runs one lobby per minigame (brawl, kart, arena) and one open room for Wobbly Soccer: who's in it, who hosts it, the host's settings,
//     each player's pick (champion, kart colour...), and starting / ending matches
//   - relays in-match game messages between the players of that match
//   - parties: friends group up, and when the party leader opens a minigame lobby the rest follow
//   - passes friend requests between two players (the friend list itself lives in each player's browser)
//
// Each player's own game simulates their own character and sends its state. The host of a match also
// simulates the bots. The server only checks who may do what (only the host can change settings or
// start), caps message sizes and rates, and passes messages along.
//
// It uses the WebSocket Hibernation API, so an idle world costs nothing while players are AFK.
//
// The same address also serves the game: / and /wobble-town.html are the newest build and
// /version.json says which build that is (bundled from ./public). Downloaded copies
// of the game check version.json and update themselves.

import { DurableObject } from 'cloudflare:workers';
import GAME_HTML from '../public/wobble-town.html';   // the newest build of the game (publish.sh puts it there)
import VERSION from '../public/version.json';

const PROTO = 1;
const GAMES = ['brawl', 'kart', 'arena', 'soccer', 'prop', 'camo', 'cards'];
// 'room' games run their own lobby inside the game: anyone can join any time and messages always flow
const ROOM_GAMES = ['soccer'];
const MAX_MSG = 16 * 1024;       // bytes per message
const MAX_RATE = 150;            // messages per second per player before we start dropping (normal play is ~35)
const MAX_PLAYERS = 40;
const MAX_PARTY = 8;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

const newMatch = () => ({ state: 'lobby', host: null, members: [], waiting: [], cfg: {}, picks: {}, roster: null, at: 0 });
const str = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });

export default {
    async fetch(req, env) {
        const url = new URL(req.url);
        if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
        const world = env.WORLD.get(env.WORLD.idFromName('world'));
        if (url.pathname === '/ws') {
            if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket upgrade', { status: 426, headers: CORS });
            return world.fetch(req);
        }
        if (url.pathname === '/status') return world.fetch(new Request(new URL('/status', url), { method: 'GET' }));
        // the game: open the address in a browser to play, or let downloaded copies update themselves from it
        if (['/', '/index.html', '/wobble-town', '/wobble-town.html'].includes(url.pathname))
            return new Response(GAME_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', ...CORS } });
        if (url.pathname === '/version.json') return json(VERSION);
        return new Response('Not found', { status: 404, headers: CORS });
    }
};

export class World extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.matches = {};
        for (const g of GAMES) this.matches[g] = newMatch();
        this.parties = {};               // party id -> { id, leader, members: [ids], invited: [ids] }
        this.rates = new Map();          // ws -> { t, n } (lost on hibernation, which is fine)
        // match lobbies survive the object going to sleep
        ctx.blockConcurrencyWhile(async () => {
            const saved = await ctx.storage.get('matches');
            if (saved) for (const g of GAMES) if (saved[g]) this.matches[g] = { ...newMatch(), ...saved[g] };
            this.parties = (await ctx.storage.get('parties')) || {};
            this.pruneMatches(); this.pruneParties();
        });
        // "ping" -> "pong" without waking the object (keeps connections alive, lets clients measure latency)
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }

    async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/status') {
            const players = this.players().map(p => ({ name: p.name, zone: p.zone }));
            const games = Object.fromEntries(GAMES.map(g => [g, { state: this.matches[g].state, players: this.matches[g].members.length }]));
            return json({ ok: true, server: 'wobble-town', proto: PROTO, online: players.length, players, games });
        }
        if (this.players().length >= MAX_PLAYERS) return new Response('Server full', { status: 503, headers: CORS });
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({ id: crypto.randomUUID().slice(0, 8), hello: false });
        return new Response(null, { status: 101, webSocket: client });
    }

    // ---------- helpers ----------
    info(ws) { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } }
    save(ws, info) { try { ws.serializeAttachment(info); } catch (e) { /* attachment too big: keep the old one */ } }
    sockets() { return this.ctx.getWebSockets(); }
    players() { return this.sockets().map(ws => this.info(ws)).filter(p => p.hello); }
    byId(id) { return this.sockets().find(ws => this.info(ws).id === id); }
    send(ws, msg) { try { ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch (e) { /* socket closing */ } }
    broadcast(msg, except = null, only = null) {
        const s = JSON.stringify(msg);
        for (const ws of this.sockets()) {
            if (ws === except) continue;
            const p = this.info(ws); if (!p.hello) continue;
            if (only && !only.includes(p.id)) continue;
            this.send(ws, s);
        }
    }
    public(p) { return { id: p.id, pid: p.pid || null, name: p.name, user: p.user, av: p.av, st: p.st || null, zone: p.zone || 'town' }; }
    matchView(g) {
        const m = this.matches[g], parties = {};
        for (const id of [...m.members, ...m.waiting]) { const P = this.partyOf(id); if (P) parties[id] = P.id; }
        return { state: m.state, host: m.host, members: m.members, waiting: m.waiting, cfg: m.cfg, picks: m.picks, parties };
    }
    sendMatch(g) { this.broadcast({ t: 'match', g, m: this.matchView(g) }); }
    persist() { this.ctx.storage.put('matches', this.matches); }
    pruneMatches() {
        const live = new Set(this.players().map(p => p.id));
        for (const g of GAMES) {
            const m = this.matches[g];
            m.members = m.members.filter(id => live.has(id)); m.waiting = m.waiting.filter(id => live.has(id));
            for (const id of Object.keys(m.picks)) if (!live.has(id)) delete m.picks[id];
            if (!m.members.length && !m.waiting.length) this.matches[g] = newMatch();
            else if (!m.members.includes(m.host)) m.host = m.members[0] || m.waiting[0] || null;
        }
    }
    leaveMatch(id, g, quiet = false) {
        const m = this.matches[g];
        const was = m.members.includes(id) || m.waiting.includes(id);
        if (!was) return;
        m.members = m.members.filter(x => x !== id); m.waiting = m.waiting.filter(x => x !== id); delete m.picks[id];
        if (m.state === 'playing' || ROOM_GAMES.includes(g)) this.broadcast({ t: 'mleft', g, id }, null, m.members);
        if (!m.members.length) {
            const waiting = m.waiting;
            this.matches[g] = newMatch();
            if (waiting.length) { this.matches[g].members = waiting; this.matches[g].host = waiting[0]; }
        } else if (m.host === id) m.host = m.members[0];
        this.persist();
        if (!quiet) this.sendMatch(g);
    }
    // ---------- parties ----------
    partyOf(id) { for (const P of Object.values(this.parties)) if (P.members.includes(id)) return P; return null; }
    saveParties() { this.ctx.storage.put('parties', this.parties); }
    sendParty(P, extra = []) {
        const view = P ? { id: P.id, leader: P.leader, members: P.members } : null;
        const to = [...(P ? P.members : []), ...extra];
        for (const id of to) { const w = this.byId(id); if (w) this.send(w, { t: 'party', p: P && P.members.includes(id) ? view : null }); }
    }
    leaveParty(id, quiet = false) {
        const P = this.partyOf(id); if (!P) return;
        P.members = P.members.filter(x => x !== id);
        if (P.members.length <= 1 && !P.invited.length) { delete this.parties[P.id]; if (!quiet) this.sendParty(null, [id, ...P.members]); }
        else { if (P.leader === id) P.leader = P.members[0] || null; if (!P.members.length) delete this.parties[P.id]; if (!quiet) this.sendParty(P, [id]); }
        this.saveParties();
    }
    pruneParties() {
        const live = new Set(this.players().map(p => p.id));
        for (const P of Object.values(this.parties)) {
            P.members = P.members.filter(id => live.has(id)); P.invited = (P.invited || []).filter(id => live.has(id));
            if (!P.members.length) delete this.parties[P.id];
            else if (!P.members.includes(P.leader)) P.leader = P.members[0];
        }
    }
    rateOk(ws) {
        const now = Date.now(); let r = this.rates.get(ws);
        if (!r || now - r.t > 1000) { r = { t: now, n: 0 }; this.rates.set(ws, r); }
        return ++r.n <= MAX_RATE;
    }

    // ---------- messages ----------
    async webSocketMessage(ws, raw) {
        if (typeof raw !== 'string' || raw.length > MAX_MSG) return;
        if (!this.rateOk(ws)) return;
        let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
        if (!msg || typeof msg !== 'object') return;
        const me = this.info(ws);

        if (msg.t === 'hello') {
            if (me.hello) return;
            me.hello = true; me.name = str(msg.name, 24) || 'Player'; me.user = str(msg.user, 24) || me.name; me.pid = str(msg.pid, 40) || null;
            me.av = msg.av && typeof msg.av === 'object' && JSON.stringify(msg.av).length < 4000 ? msg.av : null;
            me.zone = 'town'; me.st = null; me.chatT = 0;
            this.save(ws, me);
            const others = this.players().filter(p => p.id !== me.id).map(p => this.public(p));
            this.send(ws, { t: 'welcome', id: me.id, proto: PROTO, players: others, matches: Object.fromEntries(GAMES.map(g => [g, this.matchView(g)])) });
            this.broadcast({ t: 'join', p: this.public(me) }, ws);
            return;
        }
        if (!me.hello) return;

        switch (msg.t) {
            case 'st': {   // town movement: [x, y, z, yaw, anim, extra...]
                if (!Array.isArray(msg.s) || msg.s.length > 16 || !msg.s.every(v => typeof v === 'number' || typeof v === 'string')) return;
                me.st = msg.s; if (msg.z) me.zone = str(msg.z, 12);
                this.save(ws, me);
                this.broadcast({ t: 'st', id: me.id, s: msg.s, z: me.zone }, ws);
                return;
            }
            case 'chat': {
                const text = str(msg.text, 200); if (!text) return;
                const now = Date.now(); if (now - (me.chatT || 0) < 400) return;
                me.chatT = now; this.save(ws, me);
                this.broadcast({ t: 'chat', id: me.id, text }, ws);
                return;
            }
            case 'emote': this.broadcast({ t: 'emote', id: me.id, e: str(msg.e, 12) }, ws); return;
            case 'dm': {   // a small private message to one player (friend requests)
                const w = typeof msg.to === 'string' && msg.to !== me.id ? this.byId(msg.to) : null;
                if (!w || !this.info(w).hello || !msg.d || typeof msg.d !== 'object' || JSON.stringify(msg.d).length > 1000) return;
                this.send(w, { t: 'dm', f: me.id, d: msg.d });
                return;
            }
            case 'pinv': {   // invite someone to my party (makes one if I'm not in one yet)
                const w = typeof msg.to === 'string' && msg.to !== me.id ? this.byId(msg.to) : null;
                if (!w || !this.info(w).hello) return;
                let P = this.partyOf(me.id);
                if (!P) { const id = 'p' + crypto.randomUUID().slice(0, 8); P = this.parties[id] = { id, leader: me.id, members: [me.id], invited: [] }; }
                if (P.members.includes(msg.to)) return;
                if (P.members.length >= MAX_PARTY) { this.send(ws, { t: 'perr', e: 'Your party is full' }); return; }
                P.invited = [...P.invited.filter(x => x !== msg.to), msg.to].slice(-16);
                this.saveParties(); this.sendParty(P);
                this.send(w, { t: 'pinv', f: me.id, party: P.id, n: P.members.length });
                return;
            }
            case 'pjoin': {   // accept an invite
                const P = this.parties[msg.party];
                if (!P || !P.invited.includes(me.id)) { this.send(ws, { t: 'perr', e: 'That party is gone' }); return; }
                if (P.members.length >= MAX_PARTY) { this.send(ws, { t: 'perr', e: 'That party is full' }); return; }
                if (this.partyOf(me.id) !== P) this.leaveParty(me.id);
                P.invited = P.invited.filter(x => x !== me.id);
                if (!P.members.includes(me.id)) P.members.push(me.id);
                this.saveParties(); this.sendParty(P);
                return;
            }
            case 'pdecline': {
                const P = this.parties[msg.party]; if (!P) return;
                P.invited = P.invited.filter(x => x !== me.id);
                if (P.members.length <= 1 && !P.invited.length) { delete this.parties[P.id]; this.sendParty(null, P.members); } else this.sendParty(P);
                const w = this.byId(P.leader); if (w) this.send(w, { t: 'pdecline', f: me.id });
                this.saveParties();
                return;
            }
            case 'pleave': this.leaveParty(me.id); return;
            case 'pkick': case 'plead': {
                const P = this.partyOf(me.id);
                if (!P || P.leader !== me.id || msg.id === me.id || !P.members.includes(msg.id)) return;
                if (msg.t === 'pkick') this.leaveParty(msg.id); else { P.leader = msg.id; this.saveParties(); this.sendParty(P); }
                return;
            }
            case 'av': {
                if (!msg.av || typeof msg.av !== 'object' || JSON.stringify(msg.av).length > 4000) return;
                me.av = msg.av; me.name = str(msg.av.name, 24) || me.name; me.user = str(msg.av.user, 24) || me.user;
                this.save(ws, me);
                this.broadcast({ t: 'av', id: me.id, av: me.av, name: me.name, user: me.user }, ws);
                return;
            }
        }

        // ---------- minigame lobbies ----------
        const g = msg.g; if (!GAMES.includes(g)) return;
        const m = this.matches[g];
        switch (msg.t) {
            case 'mjoin': {
                for (const o of GAMES) if (o !== g) this.leaveMatch(me.id, o);
                if (m.members.includes(me.id) || m.waiting.includes(me.id)) { this.sendMatch(g); return; }
                if (m.state === 'lobby' || ROOM_GAMES.includes(g)) m.members.push(me.id); else m.waiting.push(me.id);
                if (!m.host) m.host = me.id;
                if (msg.pick && JSON.stringify(msg.pick).length < 1000) m.picks[me.id] = msg.pick;
                this.persist(); this.sendMatch(g);
                // the party leader went in: everyone else in the party follows
                const P = this.partyOf(me.id);
                if (P && P.leader === me.id) for (const id of P.members) {
                    if (id === me.id || m.members.includes(id) || m.waiting.includes(id)) continue;
                    const w = this.byId(id); if (w) this.send(w, { t: 'pfollow', g, f: me.id });
                }
                return;
            }
            case 'mleave': this.leaveMatch(me.id, g); return;
            case 'mcfg': {
                if (m.host !== me.id || m.state !== 'lobby' || !msg.cfg || JSON.stringify(msg.cfg).length > 2000) return;
                m.cfg = msg.cfg; this.persist(); this.sendMatch(g);
                return;
            }
            case 'mpick': {
                if (!m.members.includes(me.id) && !m.waiting.includes(me.id)) return;
                if (!msg.pick || JSON.stringify(msg.pick).length > 1000) return;
                m.picks[me.id] = msg.pick; this.persist(); this.sendMatch(g);
                return;
            }
            case 'mstart': {
                if (m.host !== me.id || m.state !== 'lobby' || !Array.isArray(msg.roster) || msg.roster.length > 12) return;
                m.state = 'playing'; m.roster = msg.roster; m.cfg = msg.cfg && typeof msg.cfg === 'object' ? msg.cfg : m.cfg; m.at = Date.now();
                this.persist();
                this.broadcast({ t: 'mstart', g, roster: m.roster, cfg: m.cfg, host: m.host, members: m.members, seed: (Math.random() * 1e9) | 0 }, null, m.members);
                this.sendMatch(g);
                return;
            }
            case 'g': {   // in-match relay: to everyone else in the match, or to one player
                if ((m.state !== 'playing' && !ROOM_GAMES.includes(g)) || !m.members.includes(me.id)) return;
                const out = JSON.stringify({ t: 'g', g, f: me.id, d: msg.d });
                if (msg.to) { if (m.members.includes(msg.to)) { const w = this.byId(msg.to); if (w) this.send(w, out); } return; }
                for (const ws2 of this.sockets()) { if (ws2 === ws) continue; const p = this.info(ws2); if (p.hello && m.members.includes(p.id)) this.send(ws2, out); }
                return;
            }
            case 'mend': {
                if (m.host !== me.id || m.state !== 'playing') return;
                this.broadcast({ t: 'mend', g, res: msg.res || null }, null, m.members);
                m.state = 'lobby'; m.members = [...m.members, ...m.waiting]; m.waiting = []; m.roster = null;
                this.persist(); this.sendMatch(g);
                return;
            }
        }
    }

    async webSocketClose(ws) { this.drop(ws); }
    async webSocketError(ws) { this.drop(ws); }
    drop(ws) {
        const me = this.info(ws);
        this.rates.delete(ws);
        if (!me.hello || me.gone) return;
        me.gone = true; me.hello = false; this.save(ws, me);
        for (const g of GAMES) this.leaveMatch(me.id, g);
        this.leaveParty(me.id);
        for (const P of Object.values(this.parties)) if (P.invited.includes(me.id)) { P.invited = P.invited.filter(x => x !== me.id); if (P.members.length <= 1 && !P.invited.length) { delete this.parties[P.id]; this.sendParty(null, P.members); } }
        this.saveParties();
        this.broadcast({ t: 'leave', id: me.id });
        try { ws.close(1000, 'bye'); } catch (e) { /* already closed */ }
    }
}

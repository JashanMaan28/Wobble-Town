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
//   - watching: anyone can watch a match that's on (they get its messages but can't send any)
//   - ready-up in lobbies, and AFK: away players are marked and moved out of lobbies
//   - party chat: messages only the party sees
//   - a word filter on chat and names (filter.js)
//   - an admin login (the ADMIN_PASSWORD secret): announcements, a message of the day, kick, mute, ban, rename, bring
//   - accounts (accounts.js, /api/...): log in, saved progress, stats, leaderboards, Gmail recovery.
//     Guests play as Wobbler#### and can't chat, pick a name, add friends or invite people.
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
import { cleanText, cleanName, nameIsBad } from './filter.js';
import { handleApi, acctFromToken, adminAccount, adminResetPassword } from './accounts.js';

const PROTO = 1;
const GAMES = ['brawl', 'kart', 'arena', 'soccer', 'prop', 'camo', 'cards', 'smash', 'wings', 'beds'];
// 'room' games run their own lobby inside the game: anyone can join any time and messages always flow
const ROOM_GAMES = ['soccer'];
const MAX_MSG = 16 * 1024;       // bytes per message
const MAX_RATE = 150;            // messages per second per player before we start dropping (normal play is ~35)
const MAX_PLAYERS = 40;
const MAX_PARTY = 8;
const ADMIN_TRIES = 5, ADMIN_LOCK = 10 * 60 * 1000;   // wrong admin passwords per address before a 10 minute lock
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

const newMatch = () => ({ state: 'lobby', host: null, members: [], waiting: [], watchers: [], ready: [], cfg: {}, picks: {}, roster: null, at: 0, seed: 0 });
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
        if (url.pathname.startsWith('/api/')) return world.fetch(req);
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
        this.afails = new Map();         // address -> { n, t }: wrong admin passwords
        this.bans = []; this.mutes = {}; this.motd = '';
        // match lobbies survive the object going to sleep
        ctx.blockConcurrencyWhile(async () => {
            const saved = await ctx.storage.get('matches');
            if (saved) for (const g of GAMES) if (saved[g]) { this.matches[g] = { ...newMatch(), ...saved[g] }; this.matches[g].watchers = this.matches[g].watchers || []; this.matches[g].ready = this.matches[g].ready || []; }
            this.parties = (await ctx.storage.get('parties')) || {};
            this.bans = (await ctx.storage.get('bans')) || []; this.mutes = (await ctx.storage.get('mutes')) || {}; this.motd = (await ctx.storage.get('motd')) || '';
            this.pruneMatches(); this.pruneParties();
        });
        // "ping" -> "pong" without waking the object (keeps connections alive, lets clients measure latency)
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }

    async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname.startsWith('/api/')) return handleApi(this, req, url, json);
        if (url.pathname === '/status') {
            const players = this.players().map(p => ({ name: p.name, zone: p.zone }));
            const games = Object.fromEntries(GAMES.map(g => [g, { state: this.matches[g].state, players: this.matches[g].members.length }]));
            return json({ ok: true, server: 'wobble-town', proto: PROTO, online: players.length, players, games });
        }
        if (this.players().length >= MAX_PLAYERS) return new Response('Server full', { status: 503, headers: CORS });
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({ id: crypto.randomUUID().slice(0, 8), hello: false, ip: req.headers.get('CF-Connecting-IP') || 'local' });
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
    public(p) { return { id: p.id, pid: p.pid || null, name: p.name, user: p.user, av: p.av, st: p.st || null, zone: p.zone || 'town', afk: !!p.afk, guest: !!p.guest }; }
    matchView(g) {
        const m = this.matches[g], parties = {};
        for (const id of [...m.members, ...m.waiting]) { const P = this.partyOf(id); if (P) parties[id] = P.id; }
        return { state: m.state, host: m.host, members: m.members, waiting: m.waiting, watchers: m.watchers, ready: m.ready, cfg: m.cfg, picks: m.picks, parties };
    }
    sendMatch(g) { this.broadcast({ t: 'match', g, m: this.matchView(g) }); }
    persist() { this.ctx.storage.put('matches', this.matches); }
    pruneMatches() {
        const live = new Set(this.players().map(p => p.id));
        for (const g of GAMES) {
            const m = this.matches[g];
            m.watchers = (m.watchers || []).filter(id => live.has(id)); m.ready = (m.ready || []).filter(id => live.has(id) && m.members.includes(id));
            m.members = m.members.filter(id => live.has(id)); m.waiting = m.waiting.filter(id => live.has(id));
            for (const id of Object.keys(m.picks)) if (!live.has(id)) delete m.picks[id];
            if (!m.members.length && !m.waiting.length) this.matches[g] = newMatch();
            else if (!m.members.includes(m.host)) m.host = m.members[0] || m.waiting[0] || null;
        }
    }
    leaveMatch(id, g, quiet = false) {
        const m = this.matches[g];
        if (m.watchers.includes(id)) { m.watchers = m.watchers.filter(x => x !== id); this.persist(); if (!quiet) this.sendMatch(g); return; }
        const was = m.members.includes(id) || m.waiting.includes(id);
        if (!was) return;
        m.members = m.members.filter(x => x !== id); m.waiting = m.waiting.filter(x => x !== id); m.ready = m.ready.filter(x => x !== id); delete m.picks[id];
        if (m.state === 'playing' || ROOM_GAMES.includes(g)) this.broadcast({ t: 'mleft', g, id }, null, [...m.members, ...m.watchers]);
        if (!m.members.length) {
            const waiting = m.waiting;
            if (m.watchers.length) this.broadcast({ t: 'mend', g, res: null }, null, m.watchers);   // nothing left to watch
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
    // ---------- moderation ----------
    banFor(p) {
        const now = Date.now();
        this.bans = this.bans.filter(b => !b.until || b.until > now);
        return this.bans.find(b => (b.pid && b.pid === p.pid) || (b.ip && b.ip === p.ip)) || null;
    }
    mutedFor(p) { const u = p.pid && this.mutes[p.pid]; if (!u) return 0; if (u < Date.now()) { delete this.mutes[p.pid]; return 0; } return u; }
    // tell a muted player (at most every few seconds)
    muteCheck(ws, me) {
        const u = this.mutedFor(me); if (!u) return false;
        const now = Date.now(); if (now - (me.muteNote || 0) > 3000) { me.muteNote = now; this.save(ws, me); this.send(ws, { t: 'sys', text: `You're muted for ${Math.ceil((u - now) / 60000)} more minute${u - now > 60000 ? 's' : ''}` }); }
        return true;
    }
    adminState() {
        const now = Date.now();
        this.bans = this.bans.filter(b => !b.until || b.until > now);   // drop the ones that ran out
        return {
            motd: this.motd, online: this.players().length,
            bans: this.bans.map(b => ({ k: b.k, name: b.name, until: b.until, reason: b.reason, at: b.at, net: !!b.ip, kick: !!b.kick })),
            players: this.players().map(p => ({ id: p.id, name: p.name, user: p.user, zone: p.zone || 'town', muted: this.mutedFor(p) || 0, admin: !!p.admin, acct: p.acct || '' }))
        };
    }
    async checkPassword(pw) {
        const want = this.env.ADMIN_PASSWORD; if (!want || typeof pw !== 'string' || !pw) return false;
        const enc = new TextEncoder(), [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(pw)), crypto.subtle.digest('SHA-256', enc.encode(want))]);
        return crypto.subtle.timingSafeEqual(a, b);
    }
    async adminLogin(ws, me, pw) {
        if (!this.env.ADMIN_PASSWORD) { this.send(ws, { t: 'admin', ok: false, e: 'Admin isn\'t set up on this server yet' }); return; }
        const now = Date.now(), key = me.ip || 'local';
        let f = this.afails.get(key); if (f && now - f.t > ADMIN_LOCK) { f = null; this.afails.delete(key); }
        if (f && f.n >= ADMIN_TRIES) { this.send(ws, { t: 'admin', ok: false, e: `Too many wrong passwords · try again in ${Math.ceil((ADMIN_LOCK - (now - f.t)) / 60000)} minutes` }); return; }
        if (await this.checkPassword(pw)) {
            this.afails.delete(key);
            me = this.info(ws); me.admin = true; this.save(ws, me);
            this.send(ws, { t: 'admin', ok: true, state: this.adminState() });
            return;
        }
        f = f || { n: 0, t: now }; f.n++; f.t = now; this.afails.set(key, f);
        this.send(ws, { t: 'admin', ok: false, e: f.n >= ADMIN_TRIES ? 'Wrong password · locked for 10 minutes' : `Wrong password (${ADMIN_TRIES - f.n} tr${ADMIN_TRIES - f.n === 1 ? 'y' : 'ies'} left)` });
    }
    // an admin action: only for a connection that logged in with the password
    adminAct(ws, me, msg) {
        const now = Date.now(), tw = typeof msg.id === 'string' ? this.byId(msg.id) : null, tp = tw ? this.info(tw) : null;
        const reply = (text) => this.send(ws, { t: 'admin', ok: true, note: text, state: this.adminState() });
        switch (msg.a) {
            case 'state': reply(''); return;
            case 'announce': {
                const text = str(msg.text, 240); if (!text) return;
                this.broadcast({ t: 'announce', text, secs: Math.max(3, Math.min(30, +msg.secs || 8)) });
                reply('Announcement sent'); return;
            }
            case 'motd': this.motd = str(msg.text, 240); this.ctx.storage.put('motd', this.motd); reply(this.motd ? 'Message of the day saved' : 'Message of the day cleared'); return;
            case 'clear': this.broadcast({ t: 'clearchat' }); reply('Chat cleared for everyone'); return;
            case 'kick': case 'ban': {
                if (!tp || !tp.hello || tw === ws) return;
                const reason = str(msg.reason, 120), mins = Math.max(0, Math.min(60 * 24 * 365, +msg.mins || 0));
                const ban = { k: 'b' + crypto.randomUUID().slice(0, 8), pid: tp.pid || null, ip: msg.a === 'ban' && msg.net ? tp.ip : null, name: tp.name, reason, at: now,
                    until: msg.a === 'kick' ? now + 2 * 60000 : mins ? now + mins * 60000 : 0, kick: msg.a === 'kick' };
                if (ban.pid || ban.ip) { this.bans.push(ban); this.ctx.storage.put('bans', this.bans); }
                this.send(tw, { t: msg.a === 'kick' ? 'kicked' : 'banned', reason, until: ban.until });
                this.drop(tw);
                reply(msg.a === 'kick' ? `Kicked ${tp.name}` : `Banned ${tp.name}${ban.until ? ` for ${mins} minutes` : ' for good'}`); return;
            }
            case 'unban': this.bans = this.bans.filter(b => b.k !== msg.k); this.ctx.storage.put('bans', this.bans); reply('Unbanned'); return;
            case 'mute': {
                if (!tp || !tp.hello || !tp.pid) return;
                const mins = Math.max(1, Math.min(60 * 24 * 7, +msg.mins || 10));
                this.mutes[tp.pid] = now + mins * 60000; this.ctx.storage.put('mutes', this.mutes);
                this.send(tw, { t: 'sys', text: `An admin muted you for ${mins} minute${mins === 1 ? '' : 's'}` });
                reply(`Muted ${tp.name} for ${mins} minutes`); return;
            }
            case 'unmute': if (tp && tp.pid) { delete this.mutes[tp.pid]; this.ctx.storage.put('mutes', this.mutes); this.send(tw, { t: 'sys', text: 'An admin unmuted you' }); } reply('Unmuted'); return;
            case 'rename': {
                if (!tp || !tp.hello) return;
                const name = cleanName(str(msg.name, 20)) ; if (!name) return;
                tp.name = name; tp.forcedName = name; if (tp.av) tp.av = { ...tp.av, name };
                this.save(tw, tp);
                this.send(tw, { t: 'rename', name });
                this.broadcast({ t: 'av', id: tp.id, av: tp.av, name: tp.name, user: tp.user }, tw);
                reply(`Renamed to ${name}`); return;
            }
            case 'bring': {   // pull a player to where the admin is standing in town
                if (!tp || !tp.hello || !Array.isArray(me.st)) return;
                this.send(tw, { t: 'tp', x: +me.st[0] || 0, y: +me.st[1] || 0, z: +me.st[2] || 0, by: me.name });
                reply(`Brought ${tp.name} to you`); return;
            }
            case 'apw': adminResetPassword(this, str(msg.u, 16), typeof msg.p === 'string' ? msg.p : '').then(e => reply(e || `New password set for ${str(msg.u, 16)}`)); return;
            case 'ainfo': adminAccount(this, str(msg.u, 16)).then(a => reply(a ? `@${a.u} · Gmail: ${a.em || 'none'}${a.em ? (a.emv ? ' (verified)' : ' (not verified)') : ''} · joined ${new Date(a.created).toISOString().slice(0, 10)} · last seen ${new Date(a.last || a.created).toISOString().slice(0, 10)}${a.locked ? ' · locked' : ''}` : 'No account called that')); return;
            case 'logout': me.admin = false; this.save(ws, me); this.send(ws, { t: 'admin', ok: false, out: true }); return;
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
        let me = this.info(ws);

        if (msg.t === 'hello') {
            if (me.hello) return;
            // logged in: the account decides your username and player key · otherwise you're a guest
            const acct = msg.tok ? await acctFromToken(this, msg.tok) : null;
            me = this.info(ws); if (me.hello) return;
            me.acct = acct ? acct.u : ''; me.guest = !acct;
            me.pid = acct ? acct.pid : (str(msg.pid, 40) || null);
            const ban = this.banFor(me);
            if (ban) { this.send(ws, { t: ban.kick ? 'kicked' : 'banned', reason: ban.reason || '', until: ban.until }); try { ws.close(4003, 'banned'); } catch (e) { /* closed */ } return; }
            me.hello = true; me.name = str(msg.name, 24) || 'Player'; me.user = str(msg.user, 24) || me.name;
            me.av = msg.av && typeof msg.av === 'object' && JSON.stringify(msg.av).length < 4000 ? msg.av : null;
            // names go through the word filter: a bad one is swapped and the player is told
            let renamed = nameIsBad(me.name), reuser = nameIsBad(me.user);
            if (renamed) me.name = cleanName(me.name);
            if (reuser) me.user = 'wobbler' + (1000 + Math.floor(Math.random() * 9000));
            if (me.guest) {   // guests are Wobbler and a number, nothing else
                const gn = /^Wobbler\d{4}$/.test(str(msg.name, 24)) ? str(msg.name, 24) : 'Wobbler' + (1000 + Math.floor(Math.random() * 9000));
                renamed = renamed || gn !== str(msg.name, 24) || str(msg.user, 24) !== gn; me.name = gn; me.user = gn; reuser = false;
            } else if (me.user !== me.acct) { me.user = me.acct; reuser = true; }
            if (me.av && (renamed || reuser || me.av.name !== me.name || me.av.user !== me.user)) me.av = { ...me.av, name: me.name, user: me.user };
            me.zone = 'town'; me.st = null; me.chatT = 0;
            this.save(ws, me);
            const others = this.players().filter(p => p.id !== me.id).map(p => this.public(p));
            this.send(ws, { t: 'welcome', id: me.id, proto: PROTO, players: others, matches: Object.fromEntries(GAMES.map(g => [g, this.matchView(g)])), motd: this.motd || '', acct: me.acct || '', guest: !!me.guest, name: me.name, user: me.user, pid: me.pid });
            if ((renamed || reuser) && !me.guest) this.send(ws, { t: 'rename', name: me.name, user: me.user, filter: 1 });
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
            case 'chat': case 'pchat': {
                if (me.guest) { const now = Date.now(); if (now - (me.muteNote || 0) > 3000) { me.muteNote = now; this.save(ws, me); this.send(ws, { t: 'sys', text: 'Guests can\'t chat · make a free account to talk' }); } return; }
                const text = cleanText(str(msg.text, 200)); if (!text) return;
                const now = Date.now(); if (now - (me.chatT || 0) < 400) return;
                if (this.muteCheck(ws, me)) return;
                me.chatT = now; this.save(ws, me);
                if (msg.t === 'chat') { this.broadcast({ t: 'chat', id: me.id, text }, ws); return; }
                // party chat: only the party sees it
                const P = this.partyOf(me.id);
                if (!P) { this.send(ws, { t: 'perr', e: 'You\'re not in a party' }); return; }
                this.broadcast({ t: 'pchat', id: me.id, name: me.name, text }, ws, P.members);
                return;
            }
            case 'alogin': {
                const now = Date.now(); if (now - (me.aloginT || 0) < 1500) return;   // one try every 1.5 s
                me.aloginT = now; this.save(ws, me);
                await this.adminLogin(ws, me, msg.pw);
                return;
            }
            case 'a': if (me.admin) this.adminAct(ws, me, msg); return;
            case 'emote': this.broadcast({ t: 'emote', id: me.id, e: str(msg.e, 12) }, ws); return;
            case 'afk': {   // away from keyboard: marked for everyone, and moved out of any lobby that hasn't started
                const on = !!msg.on; if (on === !!me.afk) return;
                me.afk = on; this.save(ws, me);
                this.broadcast({ t: 'afk', id: me.id, on }, ws);
                if (on) for (const g of GAMES) {
                    const m = this.matches[g];
                    if (!ROOM_GAMES.includes(g) && ((m.state === 'lobby' && m.members.includes(me.id)) || m.waiting.includes(me.id))) { this.leaveMatch(me.id, g); this.send(ws, { t: 'afkout', g }); }
                }
                return;
            }
            case 'dm': {   // a small private message to one player (friend requests)
                const w = typeof msg.to === 'string' && msg.to !== me.id ? this.byId(msg.to) : null;
                if (!w || !this.info(w).hello || !msg.d || typeof msg.d !== 'object' || JSON.stringify(msg.d).length > 1000) return;
                // guests can't send anything to anyone, and nobody can friend a guest
                if (me.guest || (this.info(w).guest && /^f/.test(String(msg.d.k || '')))) return;
                this.send(w, { t: 'dm', f: me.id, d: msg.d });
                return;
            }
            case 'pinv': {   // invite someone to my party (makes one if I'm not in one yet)
                if (me.guest) { this.send(ws, { t: 'perr', e: 'Guests can\'t invite people · make a free account' }); return; }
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
                const nn = str(msg.av.name, 24);
                me.av = msg.av; me.name = me.forcedName || (nn && !nameIsBad(nn) ? nn : me.name); me.user = nameIsBad(msg.av.user) ? me.user : str(msg.av.user, 24) || me.user;   // a bad new name keeps the old one
                if (me.guest) { me.name = me.forcedName || (/^Wobbler\d{4}$/.test(me.name) ? me.name : this.info(ws).name); me.user = me.name; }   // guests keep their number
                else me.user = me.acct;
                if (me.av.name !== me.name || me.av.user !== me.user) me.av = { ...me.av, name: me.name, user: me.user };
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
                if (m.watchers.includes(me.id)) m.watchers = m.watchers.filter(x => x !== me.id);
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
            case 'mwatch': {   // watch the match that's on: you get its messages, you can't send any
                if (m.members.includes(me.id) || m.waiting.includes(me.id)) return;
                if (m.state !== 'playing' || ROOM_GAMES.includes(g)) { this.send(ws, { t: 'mwatch', g, ok: false, e: 'There\'s no game on to watch right now' }); return; }
                for (const o of GAMES) if (o !== g) this.leaveMatch(me.id, o);
                if (!m.watchers.includes(me.id)) m.watchers.push(me.id);
                this.persist(); this.sendMatch(g);
                this.send(ws, { t: 'mwatch', g, ok: true, roster: m.roster, cfg: m.cfg, host: m.host, members: m.members, at: m.at, seed: m.seed });
                // the host can send the newcomer a full picture of the game (to: their id)
                const hw = this.byId(m.host); if (hw) this.send(hw, { t: 'mwatcher', g, id: me.id });
                return;
            }
            case 'munwatch': if (m.watchers.includes(me.id)) this.leaveMatch(me.id, g); return;
            case 'mready': {
                if (m.state !== 'lobby' || !m.members.includes(me.id)) return;
                m.ready = m.ready.filter(x => x !== me.id); if (msg.on) m.ready.push(me.id);
                this.persist(); this.sendMatch(g);
                return;
            }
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
                m.state = 'playing'; m.roster = msg.roster; m.cfg = msg.cfg && typeof msg.cfg === 'object' ? msg.cfg : m.cfg; m.at = Date.now(); m.ready = []; m.seed = (Math.random() * 1e9) | 0;
                this.persist();
                this.broadcast({ t: 'mstart', g, roster: m.roster, cfg: m.cfg, host: m.host, members: m.members, seed: m.seed }, null, m.members);
                this.sendMatch(g);
                return;
            }
            case 'g': {   // in-match relay: to everyone else in the match, or to one player
                if ((m.state !== 'playing' && !ROOM_GAMES.includes(g)) || !m.members.includes(me.id)) return;
                const out = JSON.stringify({ t: 'g', g, f: me.id, d: msg.d });
                if (msg.to) { if (m.members.includes(msg.to) || m.watchers.includes(msg.to)) { const w = this.byId(msg.to); if (w) this.send(w, out); } return; }
                for (const ws2 of this.sockets()) { if (ws2 === ws) continue; const p = this.info(ws2); if (p.hello && (m.members.includes(p.id) || m.watchers.includes(p.id))) this.send(ws2, out); }
                return;
            }
            case 'mend': {
                if (m.host !== me.id || m.state !== 'playing') return;
                this.broadcast({ t: 'mend', g, res: msg.res || null }, null, [...m.members, ...m.watchers]);
                m.state = 'lobby'; m.members = [...m.members, ...m.waiting]; m.waiting = []; m.watchers = []; m.ready = []; m.roster = null;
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

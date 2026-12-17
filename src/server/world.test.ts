import { describe, expect, it } from 'vitest';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { decodeMoveDown } from '../shared/frames';
import { GAMES } from '../shared/games';
import { PROTO } from '../shared/protocol';
import { Client, account, api, freshIp, freshWorld, sleep, worldStub } from './testkit';
import type { World } from './world';

const payloadsOf = (frame: Uint8Array): Record<number, number[]> =>
    Object.fromEntries(decodeMoveDown(frame).map(e => [e.n, [...e.payload]]));

describe('hello and welcome', () => {
    it('greets a guest as Wobbler####', async () => {
        const w = freshWorld();
        const [a, wa] = await Client.join(w, { name: 'Bob', pid: 'dev-a', tier: 2 });
        expect(wa.v).toBe(PROTO);
        expect(wa.id).toMatch(/^[0-9a-f]{8}$/);
        expect(wa.n).toBeGreaterThan(0);
        expect(wa.you.guest).toBe(true);
        expect(wa.you.name).toMatch(/^Wobbler\d{4}$/);
        expect(wa.you.user).toBe(wa.you.name);
        expect(wa.you.pid).toBe('dev-a');
        expect(wa.players).toEqual([]);
        expect(wa.room).toBeNull();
        expect(wa.party).toBeNull();
        expect(wa.ice).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
        // the town snapshot follows the welcome (empty here)
        expect(decodeMoveDown(await a.nextBin())).toEqual([]);
        // a guest who already has a Wobbler name keeps it
        const [, wb] = await Client.join(w, { name: 'Wobbler4242' });
        expect(wb.you.name).toBe('Wobbler4242');
        expect(wb.n).not.toBe(wa.n);
    });

    it('greets a logged-in player with their account, and filters a bad name', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [a, wa] = await Client.join(w, { tok, name: 'Sunny', av: { name: 'x', user: 'y', hat: 3 }, tier: 1 });
        expect(wa.you).toMatchObject({ guest: false, acct: u, user: u, name: 'Sunny' });
        expect(wa.you.pid).toMatch(/^[0-9a-f]{20}$/);
        const [b, wb] = await Client.join(w, { tok, name: 'shithead' });
        expect(wb.you.name).toBe(u);
        expect(await b.next('rename')).toMatchObject({ name: u, user: u, filter: true });
        // the other player sees the newcomer with the right names, the avatar fixed to match
        const j = await a.next('join');
        expect(j.p).toMatchObject({ id: wb.id, name: u, user: u, guest: false, zone: 'town', afk: false });
        expect(wb.players.find(p => p.id === wa.id)).toMatchObject({ name: 'Sunny', user: u, tier: 1, av: { name: 'Sunny', user: u, hat: 3 } });
        // a bad token is a guest
        const [, wc] = await Client.join(w, { tok: 'f'.repeat(48) });
        expect(wc.you.guest).toBe(true);
    });

    it('closes an old client', async () => {
        const c = await Client.open(freshWorld());
        c.send({ t: 'hello', v: 1, av: null, tier: 0 });
        expect((await c.waitClosed()).code).toBe(4001);
    });

    it('goes through the Worker at /ws, and /api/status counts players', async () => {
        const res = await exports.default.fetch(new Request('http://wt/ws', { headers: { Upgrade: 'websocket' } }));
        expect(res.status).toBe(101);
        const c = new Client(res.webSocket!); res.webSocket!.accept();
        c.send({ t: 'hello', v: PROTO, av: null, tier: 0 });
        await c.next('welcome');
        const s = await (await exports.default.fetch('http://wt/api/status')).json<{ ok: boolean; online: number; games: Record<string, { rooms: number }> }>();
        expect(s.ok).toBe(true);
        expect(s.online).toBeGreaterThanOrEqual(1);
        expect(s.games.brawl).toEqual({ rooms: 0, playing: 0, players: 0 });
        expect((await exports.default.fetch('http://wt/nope')).status).toBe(404);
        expect((await exports.default.fetch('http://wt/ws')).status).toBe(426);
        c.close();
    });
});

describe('presence', () => {
    it('sends join, leave, avatar, zone and afk to the others', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [a] = await Client.join(w);
        const [b, wb] = await Client.join(w, { tok });
        expect((await a.next('join')).p.id).toBe(wb.id);
        b.send({ t: 'av', av: { name: 'Pip', user: 'whatever', col: 'red' } });
        const pav = await a.next('pav');
        expect(pav).toMatchObject({ id: wb.id, name: 'Pip', user: wb.you.user, av: { name: 'Pip', user: wb.you.user, col: 'red' } });
        b.send({ t: 'av', av: { name: 'dickhead', user: 'x' } });
        expect((await a.next('pav')).name).toBe('Pip');   // a bad new name keeps the old one
        b.send({ t: 'zone', z: 'kart' });
        expect(await a.next('pzone')).toMatchObject({ id: wb.id, z: 'kart' });
        b.send({ t: 'zone', z: 'moon' });
        b.send({ t: 'afk', on: true });
        expect(await a.next('afk')).toMatchObject({ id: wb.id, on: true });
        await a.none('pzone', 50);
        b.close();
        expect((await a.next('leave')).id).toBe(wb.id);
    });

    it('passes tev to everyone else and dm to one player', async () => {
        const w = freshWorld();
        const [a, wa] = await Client.join(w);
        const { tok } = await account();
        const [b, wb] = await Client.join(w, { tok });
        const [c] = await Client.join(w);
        a.send({ t: 'tev', d: { car: 3 } });
        expect(await b.next('tev')).toEqual({ t: 'tev', f: wa.id, d: { car: 3 } });
        expect(await c.next('tev')).toEqual({ t: 'tev', f: wa.id, d: { car: 3 } });
        await a.none('tev', 50);
        b.send({ t: 'dm', to: wa.id, d: { k: 'hi' } });
        expect(await a.next('dm')).toEqual({ t: 'dm', f: wb.id, d: { k: 'hi' } });
        await c.none('dm', 50);
        // guests send no dms, and nobody can friend a guest
        a.send({ t: 'dm', to: wb.id, d: { k: 'x' } });
        b.send({ t: 'dm', to: wa.id, d: { k: 'freq' } });
        await b.none('dm'); await a.none('dm', 10);
    });
});

describe('town movement', () => {
    it('sends each town player one combined frame per flush, and the newest payloads to a newcomer', async () => {
        const w = freshWorld();
        const [a] = await Client.join(w); await a.nextBin();
        const [b] = await Client.join(w); await b.nextBin();
        const [c] = await Client.join(w); await c.nextBin();
        const [k] = await Client.join(w); await k.nextBin();
        k.send({ t: 'zone', z: 'kart' });
        await a.next('pzone');
        a.move([1, 1, 1]);
        a.move([1, 1, 2]);   // the newest payload wins
        b.move([2, 2, 2]);
        await sleep(250);
        expect(c.bins.length).toBe(1);
        expect(payloadsOf(c.bins[0]!)).toEqual({ [a.n]: [1, 1, 2], [b.n]: [2, 2, 2] });
        expect(a.bins.length).toBe(1);
        expect(payloadsOf(a.bins[0]!)).toEqual({ [b.n]: [2, 2, 2] });
        expect(payloadsOf(b.bins[0]!)).toEqual({ [a.n]: [1, 1, 2] });
        expect(k.bins.length).toBe(0);   // not in town
        k.move([9, 9]);   // ignored outside town
        // nothing pending: no timer left, so the object can hibernate
        expect(await runInDurableObject(worldStub(w), (o: World) => (o as unknown as { flushTimer: unknown }).flushTimer)).toBeNull();
        a.move([7, 7, 7], true);
        await sleep(250);
        a.clear(); b.clear(); c.clear();
        // the resting payload survives the object hibernating
        await evictDurableObject(worldStub(w));
        const [d] = await Client.join(w);
        expect(payloadsOf(await d.nextBin())).toEqual({ [a.n]: [7, 7, 7], [b.n]: [2, 2, 2] });
        // and the old connections still work after the wake
        b.move([3, 3, 3]);
        await sleep(250);
        expect(payloadsOf(await a.nextBin())).toEqual({ [b.n]: [3, 3, 3] });
    });
});

describe('chat', () => {
    it('filters words, keeps guests quiet, and limits how fast you can chat', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [a, wa] = await Client.join(w, { tok });
        const [g] = await Client.join(w);
        a.send({ t: 'chat', text: 'hello shit world' });
        expect(await g.next('chat')).toEqual({ t: 'chat', id: wa.id, text: 'hello #### world' });
        await a.none('chat', 10);   // the sender shows their own line
        a.send({ t: 'chat', text: 'too fast' });
        await g.none('chat', 100);
        g.send({ t: 'chat', text: 'hi' });
        expect((await g.next('sys')).text).toMatch(/Guests can't chat/);
        await a.none('chat', 50);
        await sleep(400);
        a.send({ t: 'pchat', text: 'party?' });
        expect((await a.next('perr')).e).toBe('You\'re not in a party');
        a.send({ t: 'emote', e: 'wave' });
        expect(await g.next('emote')).toEqual({ t: 'emote', id: wa.id, e: 'wave' });
    });
});

describe('parties', () => {
    it('invite, join, party chat, lead, follow into a room, kick', async () => {
        const w = freshWorld();
        const A = await account(), B = await account(), C = await account();
        const [a, wa] = await Client.join(w, { tok: A.tok });
        const [b, wb] = await Client.join(w, { tok: B.tok });
        const [c, wc] = await Client.join(w, { tok: C.tok });
        const [g] = await Client.join(w);
        g.send({ t: 'pinv', to: wa.id });
        expect((await g.next('perr')).e).toMatch(/Guests can't invite/);

        a.send({ t: 'pinv', to: wb.id });
        const pa = await a.next('party');
        expect(pa.p).toMatchObject({ leader: wa.id, members: [wa.id], invited: [wb.id] });
        const inv = await b.next('pinv');
        expect(inv).toMatchObject({ f: wa.id, party: pa.p!.id, n: 1 });
        b.send({ t: 'pjoin', party: inv.party });
        expect((await b.next('party')).p).toMatchObject({ members: [wa.id, wb.id], invited: [] });
        expect((await a.next('party')).p!.members).toEqual([wa.id, wb.id]);

        a.send({ t: 'pinv', to: wc.id });
        await a.next('party'); await b.next('party');
        const ic = await c.next('pinv');
        c.send({ t: 'pdecline', party: ic.party });
        expect((await a.next('pdecline')).f).toBe(wc.id);

        b.send({ t: 'pchat', text: 'yo team' });
        expect(await a.next('pchat')).toMatchObject({ id: wb.id, text: 'yo team' });
        await c.none('pchat', 50);

        a.send({ t: 'plead', id: wb.id });
        expect((await a.next('party', m => m.p?.leader === wb.id)).p!.leader).toBe(wb.id);

        // the leader goes into a room: the others are told to follow, and following lands them in that room
        b.send({ t: 'rjoin', g: 'smash', room: 'new' });
        const rb = await b.next('room');
        expect(await a.next('pfollow')).toMatchObject({ g: 'smash', f: wb.id, room: rb.r!.id });
        a.send({ t: 'rjoin', g: 'smash' });
        const ra = await a.next('room', m => !!m.r?.members.includes(wa.id));
        expect(ra.r!.id).toBe(rb.r!.id);
        expect(ra.r!.parties).toEqual({ [wa.id]: pa.p!.id, [wb.id]: pa.p!.id });

        b.send({ t: 'pkick', id: wa.id });
        expect((await a.next('party', m => m.p === null)).p).toBeNull();
        expect((await b.next('party', m => m.p === null)).p).toBeNull();   // a party of one is no party
    });
});

describe('rooms', () => {
    it('full flow: join, cfg, pick, ready, start picks the sim, sig/rel stay inside, watch, handovers, end', async () => {
        const w = freshWorld();
        const [a, wa] = await Client.join(w, { tier: 0 });
        const [b, wb] = await Client.join(w, { tier: 2 });
        const [d, wd] = await Client.join(w, { tier: 1 });
        const [x, wx] = await Client.join(w, { tier: 2 });   // never joins: must hear nothing of the match

        a.send({ t: 'rjoin', g: 'smash', room: 'new', pick: { champ: 'bonk' } });
        const r1 = (await a.next('room')).r!;
        expect(r1).toMatchObject({ g: 'smash', state: 'lobby', host: wa.id, sim: wa.id, members: [wa.id], picks: { [wa.id]: { champ: 'bonk' } } });
        expect((await x.next('rooms')).list).toEqual([expect.objectContaining({ id: r1.id, g: 'smash', host: wa.id, members: [wa.id], watchers: 0 })]);

        b.send({ t: 'rjoin', g: 'smash' });   // no room given: any open lobby
        expect((await b.next('room')).r!.members).toEqual([wa.id, wb.id]);
        d.send({ t: 'rjoin', g: 'smash', room: r1.id });
        expect((await d.next('room')).r!.members).toEqual([wa.id, wb.id, wd.id]);
        a.clear(); b.clear(); d.clear();

        b.send({ t: 'rcfg', cfg: { mode: 'b' } });   // not the host
        await a.none('room', 100);
        a.send({ t: 'rcfg', cfg: { mode: 'ffa' } });
        expect((await b.next('room')).r!.cfg).toEqual({ mode: 'ffa' });
        b.send({ t: 'rpick', pick: { champ: 'zap' } });
        expect((await a.next('room', m => !!m.r?.picks[wb.id])).r!.picks[wb.id]).toEqual({ champ: 'zap' });
        b.send({ t: 'rready', on: true });
        expect((await a.next('room', m => !!m.r?.ready.includes(wb.id))).r!.ready).toEqual([wb.id]);
        b.send({ t: 'rstart', roster: [] });   // not the host
        await a.none('rstart', 100);

        a.send({ t: 'rstart', roster: [{ id: wa.id }, { id: wb.id }, { id: wd.id }, { bot: 1 }], cfg: { mode: 'ffa', bots: 1 } });
        const st = await d.next('rstart');
        expect(st.r).toMatchObject({ state: 'playing', host: wa.id, sim: wb.id, ready: [], cfg: { mode: 'ffa', bots: 1 } });
        expect(st.r.roster).toHaveLength(4);
        expect(st.r.at).toBeGreaterThan(0);
        expect((await a.next('room', m => m.r?.state === 'playing')).r!.sim).toBe(wb.id);
        await x.none('rstart', 10);
        expect((await x.next('rooms', m => m.list[0]?.state === 'playing')).list[0]!.state).toBe('playing');

        // signaling and relay: only inside the room
        a.send({ t: 'sig', to: wb.id, d: { sdp: 1 } });
        expect(await b.next('sig')).toEqual({ t: 'sig', f: wa.id, d: { sdp: 1 } });
        a.send({ t: 'sig', to: wx.id, d: { sdp: 2 } });
        x.send({ t: 'sig', to: wa.id, d: { sdp: 3 } });
        a.send({ t: 'rel', to: [wd.id], d: 'only d' });
        expect(await d.next('rel')).toEqual({ t: 'rel', f: wa.id, d: 'only d' });
        b.send({ t: 'rel', d: 'all' });
        expect((await a.next('rel')).d).toBe('all');
        expect((await d.next('rel')).d).toBe('all');
        a.send({ t: 'rel', to: [wx.id], d: 'leak' });
        x.send({ t: 'rel', d: 'outsider' });
        await x.none('sig', 100); await x.none('rel', 10);
        await a.none('sig', 10); await b.none('rel', 10);

        // a watcher: the sim is asked for a snapshot, and room traffic reaches them
        x.send({ t: 'rwatch', g: 'smash' });
        expect((await x.next('room')).r).toMatchObject({ id: r1.id, watchers: [wx.id], state: 'playing', sim: wb.id });
        expect((await b.next('rwatcher')).id).toBe(wx.id);
        b.send({ t: 'rel', to: [wx.id], d: 'snapshot' });
        expect((await x.next('rel')).d).toBe('snapshot');
        a.send({ t: 'rel', d: 'tick' });
        expect((await x.next('rel')).d).toBe('tick');

        // the sim leaves mid-match: the next strongest device takes over, and everyone is told
        b.send({ t: 'rleave' });
        expect((await b.next('room', m => m.r === null)).r).toBeNull();
        expect((await a.next('rleft')).id).toBe(wb.id);
        expect((await a.next('room', m => m.r?.sim === wd.id)).r!.members).toEqual([wa.id, wd.id]);
        // the host leaves: the next member hosts
        a.send({ t: 'rleave' });
        const rd = await d.next('room', m => m.r?.host === wd.id);
        expect(rd.r).toMatchObject({ host: wd.id, sim: wd.id, members: [wd.id] });

        // only the host or the sim may end it; the watcher goes back to nothing
        x.send({ t: 'rend', res: { w: 'x' } });
        await d.none('rend', 100);
        d.clear();
        d.send({ t: 'rend', res: { winner: wd.id } });
        expect((await d.next('rend')).res).toEqual({ winner: wd.id });
        expect((await x.next('rend')).res).toEqual({ winner: wd.id });
        expect((await x.next('room', m => m.r === null)).r).toBeNull();
        expect((await d.next('room', m => m.r?.state === 'lobby')).r).toMatchObject({ state: 'lobby', watchers: [], roster: null, sim: wd.id });

        // in one room at a time: joining another game leaves this one
        d.send({ t: 'rjoin', g: 'kart', room: 'new' });
        expect((await d.next('room', m => m.r?.g === 'kart')).r!.members).toEqual([wd.id]);
        const list = (await x.next('rooms', m => m.list.some(r => r.g === 'kart'))).list;
        expect(list.map(r => r.g)).toEqual(['kart']);   // the empty smash room is gone
    });

    it('errors: finished room, nothing to watch, too many rooms', async () => {
        const w = freshWorld();
        const [a] = await Client.join(w);
        a.send({ t: 'rjoin', g: 'smash', room: 'rnope' });
        expect((await a.next('rerr')).e).toBe('That game has finished');
        a.send({ t: 'rwatch', g: 'smash' });
        expect((await a.next('rerr')).e).toBe('There\'s no game on to watch right now');
        a.send({ t: 'rjoin', g: 'brawl', room: 'new' });   // shelved: no rooms for it
        expect((await a.next('rerr')).e).toBe('That game is not available right now');
        const cs: Client[] = [];
        for (let i = 0; i < 8; i++) { const [c] = await Client.join(w); c.send({ t: 'rjoin', g: 'prop', room: 'new' }); await c.next('room'); cs.push(c); }
        a.send({ t: 'rjoin', g: 'prop', room: 'new' });
        expect((await a.next('rerr')).e).toMatch(/Too many games/);
    });

    it('single rooms are "main"; drop-in games take players while playing, others make them wait', async () => {
        const w = freshWorld();
        const [a, wa] = await Client.join(w);
        const [b, wb] = await Client.join(w);
        // no game is a single drop-in room any more: soccer plays one here (the World shares this module's GAMES)
        const dropIn = GAMES.soccer;
        Object.assign(dropIn, { single: true, dropIn: true });
        try {
        a.send({ t: 'rjoin', g: 'soccer', room: 'new' });
        expect((await a.next('room')).r).toMatchObject({ id: 'main', g: 'soccer', members: [wa.id] });
        a.send({ t: 'rstart', roster: [] });
        await a.next('rstart');
        b.send({ t: 'rjoin', g: 'soccer' });
        expect((await b.next('room')).r).toMatchObject({ id: 'main', state: 'playing', members: [wa.id, wb.id], waiting: [] });
        b.send({ t: 'rwatch', g: 'soccer' });   // can't watch a drop-in game: join it
        expect((await b.next('rerr')).e).toMatch(/no game on/);
        b.send({ t: 'rleave' });
        expect((await a.next('rleft')).id).toBe(wb.id);
        a.send({ t: 'rleave' });
        await a.next('room', m => m.r === null);
        } finally { delete dropIn.single; delete dropIn.dropIn; }

        a.send({ t: 'rjoin', g: 'cards' });
        expect((await a.next('room')).r!.id).toBe('main');
        a.send({ t: 'rstart', roster: [] });
        await a.next('rstart');
        b.send({ t: 'rjoin', g: 'cards' });
        expect((await b.next('room', m => m.r?.g === 'cards')).r).toMatchObject({ id: 'main', members: [wa.id], waiting: [wb.id] });
        a.send({ t: 'rend' });
        expect((await b.next('room', m => m.r?.state === 'lobby')).r).toMatchObject({ members: [wa.id, wb.id], waiting: [] });
        // the last member leaves while someone waits: the waiting player gets a fresh lobby
        a.send({ t: 'rstart', roster: [] });
        await b.next('room', m => m.r?.state === 'playing');
        const [c, wc] = await Client.join(w);
        c.send({ t: 'rjoin', g: 'cards' });
        await c.next('room');
        a.send({ t: 'rleave' }); b.send({ t: 'rleave' });
        expect((await c.next('room', m => m.r?.state === 'lobby')).r).toMatchObject({ id: 'main', state: 'lobby', host: wc.id, sim: wc.id, members: [wc.id] });
    });

    it('away players are moved out of lobbies, and closing a socket leaves the room', async () => {
        const w = freshWorld();
        const [a, wa] = await Client.join(w);
        const [b] = await Client.join(w);
        b.send({ t: 'rjoin', g: 'kart', room: 'new' });
        const r = (await b.next('room')).r!;
        a.send({ t: 'rjoin', g: 'kart', room: r.id });
        await b.next('room', m => m.r!.members.length === 2);
        a.send({ t: 'afk', on: true });
        await a.next('afkout');
        expect((await b.next('room', m => m.r!.members.length === 1)).r!.members).not.toContain(wa.id);
        b.close();
        expect((await a.next('rooms', m => m.list.length === 0)).list).toEqual([]);
    });
});

describe('admin', () => {
    it('locks out after wrong passwords, logs in, and moderates', async () => {
        const w = freshWorld();
        const ip = freshIp();
        for (let i = 0; i < 5; i++) {
            const [c] = await Client.join(w, {}, ip);
            c.send({ t: 'alogin', pw: 'nope' });
            const r = await c.next('admin');
            expect(r.ok).toBe(false);
            expect(r.e).toBe(i < 4 ? `Wrong password (${4 - i} tr${4 - i === 1 ? 'y' : 'ies'} left)` : 'Wrong password · locked for 10 minutes');
            c.close();
        }
        const [locked] = await Client.join(w, {}, ip);
        locked.send({ t: 'alogin', pw: 'test-admin-pw' });
        expect((await locked.next('admin')).e).toMatch(/^Too many wrong passwords · try again in \d+ minutes$/);

        const { tok } = await account();
        const [adm, wadm] = await Client.join(w, { tok });
        const T = await account();
        const [t, wt] = await Client.join(w, { tok: T.tok, pid: 'ignored' });
        adm.send({ t: 'a', a: 'state' });   // not logged in yet: ignored
        await adm.none('admin', 100);
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        const ok = await adm.next('admin');
        expect(ok.ok).toBe(true);
        expect(ok.state!.players.map(p => p.id)).toEqual(expect.arrayContaining([wadm.id, wt.id]));

        adm.send({ t: 'a', a: 'announce', text: 'Hello all', secs: 5 });
        expect(await t.next('announce')).toEqual({ t: 'announce', text: 'Hello all', secs: 5 });
        adm.send({ t: 'a', a: 'motd', text: 'Be nice' });
        expect((await adm.next('admin', m => m.note === 'Message of the day saved')).state!.motd).toBe('Be nice');
        adm.send({ t: 'a', a: 'mute', id: wt.id, mins: 5 });
        expect((await t.next('sys')).text).toBe('An admin muted you for 5 minutes');
        t.send({ t: 'chat', text: 'hi' });
        expect((await t.next('sys')).text).toMatch(/You're muted for 5 more minutes/);
        adm.send({ t: 'a', a: 'unmute', id: wt.id });
        expect((await t.next('sys')).text).toBe('An admin unmuted you');
        adm.send({ t: 'a', a: 'rename', id: wt.id, name: 'Nice' });
        expect(await t.next('rename')).toMatchObject({ name: 'Nice' });
        expect((await adm.next('pav')).name).toBe('Nice');
        adm.send({ t: 'a', a: 'bring', id: wt.id, x: 1, y: 2, z: 3 });
        expect(await t.next('tp')).toEqual({ t: 'tp', x: 1, y: 2, z: 3, by: wadm.you.name });
        adm.send({ t: 'a', a: 'ainfo', u: T.u });
        expect((await adm.next('admin', m => !!m.note?.startsWith('@'))).note).toMatch(new RegExp(`^@${T.u} · Gmail: none · joined `));
        adm.send({ t: 'a', a: 'apw', u: T.u, p: 'newpass1' });
        expect((await adm.next('admin', m => !!m.note?.startsWith('New password'))).note).toBe(`New password set for ${T.u}`);
        expect((await api('login', { u: T.u, p: 'newpass1' })).ok).toBe(true);

        adm.send({ t: 'a', a: 'ban', id: wt.id, mins: 60, reason: 'rude' });
        expect(await t.next('banned')).toMatchObject({ reason: 'rude' });
        expect((await t.waitClosed()).code).toBe(4003);
        const ban = (await adm.next('admin', m => !!m.note?.startsWith('Banned'))).state!.bans[0]!;
        expect(ban).toMatchObject({ name: 'Nice', reason: 'rude', kick: false, net: false });
        // the ban holds for the account's player key
        const t2 = await Client.open(w);
        t2.send({ t: 'hello', v: PROTO, tok: T.tok, av: null, tier: 0 });
        expect((await t2.next('banned')).reason).toBe('rude');
        adm.send({ t: 'a', a: 'unban', k: ban.k });
        expect((await adm.next('admin', m => m.note === 'Unbanned')).state!.bans).toEqual([]);
        const [, back] = await Client.join(w, { tok: T.tok });
        expect(back.you.guest).toBe(false);
        expect(back.motd).toBe('Be nice');

        adm.send({ t: 'a', a: 'logout' });
        expect(await adm.next('admin', m => !!m.out)).toMatchObject({ ok: false, out: true });
    });

    it('admin powers: Wobux, freeze, launch, bring everyone, the clock, world events, vanish and the badge, rooms', async () => {
        const w = freshWorld();
        const A = await account(), T = await account();
        const [adm, wadm] = await Client.join(w, { tok: A.tok });
        const [t, wt] = await Client.join(w, { tok: T.tok });
        const [g] = await Client.join(w, {});
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        const ok = await adm.next('admin');
        // the admin badge goes on as they log in, and everyone else hears
        expect(ok.state!.you).toEqual({ hid: false, badge: true });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: false, adm: true });
        expect(ok.state!.world).toEqual({ grav: 1, speed: 1, jump: 1 });
        expect(ok.state!.clock).toBeNull();

        // Wobux: to an online player (they hear), by username, and never below 0
        adm.send({ t: 'a', a: 'wobux', id: wt.id, n: 250 });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'wobux', n: 250, delta: 250 });
        expect((await adm.next('admin', m => !!m.note?.startsWith('Gave'))).note).toBe(`Gave 250 Wobux to @${T.u} · they have 250 now`);
        adm.send({ t: 'a', a: 'wobux', u: T.u.toUpperCase(), n: -1000 });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'wobux', n: 0, delta: -1000 });
        adm.send({ t: 'a', a: 'wobux', u: 'nobody_here_x', n: 5 });
        expect((await adm.next('admin', m => m.note === 'No account called that')).ok).toBe(true);

        // freeze one, then everyone (admins never), and it shows in the player list
        adm.send({ t: 'a', a: 'freeze', id: wt.id, on: true });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'freeze', on: true });
        expect((await adm.next('admin', m => !!m.note?.startsWith('Froze'))).state!.players.find(p => p.id === wt.id)!.frozen).toBe(true);
        adm.send({ t: 'a', a: 'freeze', id: '*', on: false });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'freeze', on: false });
        expect((await g.next('afx')).k).toBe('freeze');
        await adm.none('afx', 100);

        adm.send({ t: 'a', a: 'launch', id: wt.id, power: 9 });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'launch', power: 4 });
        adm.send({ t: 'a', a: 'slay', id: '*' });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'slay' });
        adm.send({ t: 'a', a: 'whisper', id: wt.id, text: 'hi there' });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'note', text: 'hi there', by: wadm.you.name });
        adm.send({ t: 'a', a: 'bringall', x: 10, y: 1, z: 20 });
        const tp = await t.next('tp');
        expect(Math.hypot(tp.x - 10, tp.z - 20)).toBeCloseTo(5);
        await adm.none('tp', 100);

        // the clock and a world event reach everyone, and newcomers get them too
        adm.send({ t: 'a', a: 'time', min: 1500, stop: true });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'time', min: 60, stop: true });
        adm.send({ t: 'a', a: 'world', grav: 0.25, speed: 99, jump: 2 });
        expect(await t.next('afx')).toEqual({ t: 'afx', k: 'world', grav: 0.25, speed: 5, jump: 2 });
        const [late] = await Client.join(w, {});
        expect(await late.next('afx')).toEqual({ t: 'afx', k: 'world', grav: 0.25, speed: 5, jump: 2 });
        expect(await late.next('afx')).toEqual({ t: 'afx', k: 'time', min: 60, stop: true });

        // vanish: others hear, my movement stops reaching them, newcomers see the flag; the badge too
        adm.send({ t: 'a', a: 'vanish', on: true });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: true, adm: true });
        adm.send({ t: 'a', a: 'badge', on: false });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: true, adm: false });
        adm.send({ t: 'a', a: 'badge', on: true });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: true, adm: true });
        const [, wl2] = await Client.join(w, {});
        expect(wl2.players.find(p => p.id === wadm.id)).toMatchObject({ hid: true, adm: true });
        expect((await adm.next('admin', m => m.note === 'Admin badge on')).state!.you).toEqual({ hid: true, badge: true });

        // rooms: end a match, close a room
        t.send({ t: 'rjoin', g: 'kart' });
        const r = (await t.next('room')).r!;
        t.send({ t: 'rstart', roster: [] });
        await t.next('rstart');
        adm.send({ t: 'a', a: 'endroom', g: 'kart', room: r.id });
        expect(await t.next('rend')).toEqual({ t: 'rend', res: null });
        adm.send({ t: 'a', a: 'closeroom', g: 'kart', room: r.id });
        expect(await t.next('room', m => m.r === null)).toEqual({ t: 'room', r: null });
        expect((await adm.next('admin', m => !!m.note?.startsWith('Closed'))).ok).toBe(true);

        // logging out drops the vanish and the badge
        adm.send({ t: 'a', a: 'logout' });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: false, adm: false });
    });

    it('the admin badge: on when an admin logs in, and kept off next time once they turn it off', async () => {
        const w = freshWorld();
        const A = await account(), T = await account();
        const [t] = await Client.join(w, { tok: T.tok });
        const [adm, wadm] = await Client.join(w, { tok: A.tok });
        expect((await t.next('join')).p.adm).toBeUndefined();   // not an admin yet
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        expect((await adm.next('admin')).state!.you.badge).toBe(true);
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: false, adm: true });
        adm.send({ t: 'a', a: 'badge', on: false });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm.id, hid: false, adm: false });
        await adm.next('admin', m => m.note === 'Admin badge off');
        adm.close();
        await t.next('leave');

        // a new connection, the password again: the badge stays off, and nobody hears a thing
        const [adm2, wadm2] = await Client.join(w, { tok: A.tok });
        adm2.send({ t: 'alogin', pw: 'test-admin-pw' });
        expect((await adm2.next('admin')).state!.you.badge).toBe(false);
        await t.none('pflag', 200);
        // switched back on: it's on again the time after
        adm2.send({ t: 'a', a: 'badge', on: true });
        expect(await t.next('pflag')).toEqual({ t: 'pflag', id: wadm2.id, hid: false, adm: true });
        await adm2.next('admin', m => m.note === 'Admin badge on');
        adm2.close();
        await t.next('leave');
        const [adm3] = await Client.join(w, { tok: A.tok });
        adm3.send({ t: 'alogin', pw: 'test-admin-pw' });
        expect((await adm3.next('admin')).state!.you.badge).toBe(true);
        adm3.close(); t.close();
    });
});

describe('taking over the old game\'s storage', () => {
    it('starts on what the old World left behind: keeps the message of the day, bans and mutes, drops old rooms', async () => {
        const w = freshWorld();
        // what the old game kept (same Worker name, so the same Durable Object storage)
        await runInDurableObject(worldStub(w), async (_o: World, state) => {
            await state.storage.put({
                rooms: { brawl: { r1: { id: 'r1', state: 'playing', host: 'aaaa', members: ['aaaa'], waiting: [], watchers: [] } }, soccer: {} },
                parties: { p1: { id: 'p1', leader: 'aaaa', members: ['aaaa', 'bbbb'], invited: [] } },
                bans: [{ k: 'b1', pid: 'oldpid', ip: null, name: 'Rude', reason: 'rude', at: Date.now(), until: 0, kick: false }],
                mutes: { quiet: Date.now() + 60_000 },
                motd: 'Welcome back',
                'acct:someone': { u: 'Someone', pid: 'x' },
                lb: { wins: [['Someone', 3]] },
            });
        });
        await evictDurableObject(worldStub(w));
        const [, wa] = await Client.join(w, { name: 'Bob', pid: 'dev-new' });
        expect(wa.motd).toBe('Welcome back');
        expect(wa.rooms).toEqual([]);
        expect(wa.party).toBeNull();
        // the old ban still holds for that player key
        const b = await Client.open(w);
        b.send({ t: 'hello', v: PROTO, pid: 'oldpid', av: null, tier: 0 });
        expect((await b.next('banned')).reason).toBe('rude');
    });
});

describe('admin analytics', () => {
    it('counts today\'s players, accounts, messages and matches, and says which TURN secrets are missing', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok, pid: 'dev-adm' });
        const [, wg] = await Client.join(w, { name: 'Wobbler1234', pid: 'dev-guest' });
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        expect((await adm.next('admin')).ok).toBe(true);
        adm.send({ t: 'a', a: 'stats' });
        const s = (await adm.next('admin', m => !!m.stats)).stats!;
        expect(s.online).toBe(2);
        expect(s.zones).toEqual({ town: 2 });
        expect(s.days).toHaveLength(30);
        const today = s.days.at(-1)!;
        expect(today.day).toBe(new Date().toISOString().slice(0, 10));
        expect(today.s).toMatchObject({ peak: 2, players: 2, accounts: 1, joins: 2 });
        expect(today.s.msgs).toBeGreaterThanOrEqual(3);   // two hellos and the admin login, at least
        expect(today.s.hours[new Date().getUTCHours()]).toBe(2);
        expect(s.accounts!.total).toBeGreaterThanOrEqual(1);
        expect(s.accounts!.newByDay).toHaveLength(14);
        expect(s.accounts!.newByDay.at(-1)!.n).toBeGreaterThanOrEqual(1);
        expect(s.turn).toMatchObject({ key: false, counting: false, on: false, missing: ['TURN_KEY_ID', 'TURN_KEY_API_TOKEN', 'CF_ACCOUNT_ID', 'CF_ANALYTICS_TOKEN'] });
        expect(wg.you.guest).toBe(true);
        // a guest can't ask for it
        const [g] = await Client.join(w, {});
        g.send({ t: 'a', a: 'stats' });
        await g.none('admin', 100);
    });

    it('counts visits once per device, new players, phones, countries, chat and time played', async () => {
        const w = freshWorld(), dev = 'dev-' + Math.random().toString(36).slice(2, 10);
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok, pid: 'dev-' + Math.random().toString(36).slice(2, 10) });
        // a new player on a phone in Canada
        const phone = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', 'X-WT-Country': 'ca' };
        const [a] = await Client.join(w, { pid: dev }, undefined, phone);
        a.ws.close(); await sleep(50);
        // the same device straight back (a reload): the same visit
        const [b] = await Client.join(w, { pid: dev }, undefined, phone);
        // a bad country header is ignored
        await Client.join(w, {}, undefined, { 'X-WT-Country': 'Narnia' });
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        expect((await adm.next('admin')).ok).toBe(true);
        adm.send({ t: 'chat', text: 'hello town' });
        await b.next('chat');
        adm.send({ t: 'a', a: 'stats' });
        const s = (await adm.next('admin', m => !!m.stats)).stats!;
        const today = s.days.at(-1)!.s;
        // the admin's visit and the phone's; the third client sent no device key, so it isn't a visitor
        expect(today).toMatchObject({ visits: 2, newPlayers: 2, mobile: 1, countries: { CA: 1, '': 1 }, chat: 1, joins: 4 });
        expect(today.playSecs).toBeGreaterThanOrEqual(0);
        expect(s.all).toMatchObject({ since: s.days.at(-1)!.day, exactFrom: s.days.at(-1)!.day, visits: 2, chat: 1, peak: 3 });
        expect(s.visitors!.total).toBeGreaterThanOrEqual(2);
        expect(s.visitors!.active1d).toBeGreaterThanOrEqual(2);
    });

    it('splits time between town, game lobbies, matches and watching', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok });
        const [a] = await Client.join(w, {});
        const [b] = await Client.join(w, {});
        await sleep(700);                                  // everyone in town
        a.send({ t: 'rjoin', g: 'smash', room: 'new' });
        const r = (await a.next('room')).r!;
        await sleep(700);                                  // a waits in the brawl lobby
        a.send({ t: 'rstart', roster: [{ id: a.id }, { bot: 1 }] });
        await a.next('rstart');
        b.send({ t: 'rwatch', g: 'smash', room: r.id });
        await b.next('room');
        await sleep(700);                                  // a plays, b watches
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        await adm.next('admin');
        adm.send({ t: 'a', a: 'stats' });
        const s = (await adm.next('admin', m => !!m.stats)).stats!;
        const where = s.days.at(-1)!.s.where;
        expect(Object.keys(where).sort()).toEqual(['lobby:smash', 'play:smash', 'town', 'watch:smash']);
        expect(where['town']).toBeGreaterThanOrEqual(3);   // three players for at least 0.7 s, plus b until watching
        expect(where['lobby:smash']).toBeGreaterThanOrEqual(1);
        expect(where['play:smash']).toBeGreaterThanOrEqual(1);
        expect(where['watch:smash']).toBeGreaterThanOrEqual(1);
        expect(s.all.where).toEqual(where);
        // leaving counts the rest
        a.ws.close(); await sleep(600);
        adm.send({ t: 'a', a: 'stats' });
        const after = (await adm.next('admin', m => !!m.stats)).stats!.days.at(-1)!.s.where;
        expect(after['play:smash']).toBeGreaterThanOrEqual(where['play:smash']!);
    });

    it('keeps the counts when the object goes to sleep and wakes up', async () => {
        const w = freshWorld();
        const [a] = await Client.join(w, { pid: 'dev-1' });
        a.ws.close();
        await sleep(50);
        await evictDurableObject(worldStub(w));
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok, pid: 'dev-2' });
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        await adm.next('admin');
        adm.send({ t: 'a', a: 'stats' });
        const today = (await adm.next('admin', m => !!m.stats)).stats!.days.at(-1)!.s;
        expect(today.players).toBe(2);
        expect(today.joins).toBe(2);
    });
});

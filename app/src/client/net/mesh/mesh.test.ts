import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Json, PlayerId } from '../../../shared/protocol';
import { createMesh, type MeshControl } from './mesh';
import { FakeNet } from './fakeRtc';
import { decodeDirect, encodeDirect, toUnits, Assembler, MAX_TEXT_BYTES } from './wire';

type Got = { from: PlayerId; data: Json | Uint8Array };

/** a few meshes joined through a pretend server that passes `sig` and `rel` along */
function setup(ids: PlayerId[], fake = new FakeNet()) {
    const meshes = new Map<PlayerId, MeshControl>();
    const got = new Map<PlayerId, Got[]>();
    const sigs: { from: PlayerId; to: PlayerId; d: Json }[] = [];
    const rels: { from: PlayerId; to: PlayerId[]; d: Json; size: number }[] = [];
    let hold = false;
    const held: (() => void)[] = [];
    for (const me of ids) {
        const m = createMesh({
            room: 'r1', me, iceServers: [], RTCPeerConnection: fake.ctor(),
            signal: {
                sig: (to, d) => { sigs.push({ from: me, to, d }); setTimeout(() => meshes.get(to)?.handleSig(me, d), 3); },
                rel: (to, d) => {
                    const size = JSON.stringify({ t: 'rel', to, d }).length;
                    rels.push({ from: me, to: [...to], d, size });
                    const go = () => { for (const t of to) meshes.get(t)?.handleRel(me, JSON.parse(JSON.stringify(d)) as Json); };
                    if (hold) held.push(go); else setTimeout(go, 3);
                },
            },
        });
        got.set(me, []);
        m.on('message', (from, data) => got.get(me)!.push({ from, data }));
        meshes.set(me, m);
    }
    for (const m of meshes.values()) m.setPeers(ids);
    return {
        fake, meshes, got, sigs, rels,
        m: (id: PlayerId) => meshes.get(id)!,
        holdRelay(on: boolean) { hold = on; if (!on) { const h = held.splice(0); for (const f of h) f(); } },
    };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('wire', () => {
    it('splits big messages and puts them back together', () => {
        const big = { s: 'x'.repeat(30000), n: [1, 2, 3], e: '\u{1F600}'.repeat(3000) };
        const units = toUnits(big);
        expect(units.length).toBeGreaterThan(5);
        const asm = new Assembler();
        let out: unknown;
        for (const [i, u] of units.entries()) {
            const enc = encodeDirect(i, u) as string;
            expect(new TextEncoder().encode(enc).length).toBeLessThan(MAX_TEXT_BYTES + 100);
            const d = decodeDirect(enc);
            if (d?.k !== 'rel') throw new Error('bad');
            const r = asm.take(d.u);
            if (r) out = r.data;
        }
        expect(out).toEqual(big);
        const bin = new Uint8Array(40000).map((_, i) => i & 255);
        const bu = toUnits(bin);
        expect(bu.length).toBe(5);
        let ob: unknown;
        for (const [i, u] of bu.entries()) { const d = decodeDirect(encodeDirect(i, u)); if (d?.k === 'rel') { const r = asm.take(d.u); if (r) ob = r.data; } }
        expect(ob).toEqual(bin);
    });
});

describe('mesh', () => {
    it('comes up direct and delivers reliable, unreliable and binary messages', async () => {
        const t = setup(['aa', 'bb']);
        const ready = vi.fn();
        void t.m('aa').ready().then(ready);
        await tick(200);
        expect(ready).toHaveBeenCalled();
        expect(t.m('aa').links.get('bb')).toBe('direct');
        expect(t.m('bb').links.get('aa')).toBe('direct');
        // the larger id offered; candidates went in one batch per side
        const offers = t.sigs.filter(s => (s.d as { sdp?: { type: string } }).sdp?.type === 'offer');
        expect(offers.map(s => s.from)).toEqual(['bb']);
        expect(t.sigs.filter(s => s.from === 'bb' && Array.isArray((s.d as { c?: unknown }).c))).toHaveLength(1);
        t.m('aa').send({ hi: 1 });
        t.m('aa').send({ pos: 2 }, { reliable: false });
        t.m('aa').send(new Uint8Array([1, 2, 3]), { to: 'bb' });
        t.m('aa').send(new Uint8Array([9]), { reliable: false });
        await tick(50);
        const got = t.got.get('bb')!.map(g => g.data);
        expect(got).toContainEqual({ hi: 1 });
        expect(got).toContainEqual({ pos: 2 });
        expect(got).toContainEqual(new Uint8Array([1, 2, 3]));
        expect(got).toContainEqual(new Uint8Array([9]));
        expect(t.rels).toHaveLength(0);
        // round trip over the reliable channel
        await tick(2500);
        expect(t.m('aa').ping('bb')).toBeGreaterThanOrEqual(0);
        expect(t.m('aa').links.get('bb')).toBe('direct');
    });

    it('falls back to relay after about 5 s and still delivers', async () => {
        const fake = new FakeNet(); fake.ok = false;
        const t = setup(['aa', 'bb'], fake);
        const ready = vi.fn();
        void t.m('aa').ready().then(ready);
        t.m('aa').send({ early: true });          // queued while connecting
        await tick(4000);
        expect(ready).not.toHaveBeenCalled();
        expect(t.m('aa').links.get('bb')).toBe('connecting');
        await tick(1100);
        expect(ready).toHaveBeenCalled();
        expect(t.m('aa').links.get('bb')).toBe('relay');
        t.m('aa').send({ late: true });
        t.m('aa').send(new Uint8Array([5, 6, 7]));
        await tick(50);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ early: true }, { late: true }, new Uint8Array([5, 6, 7])]);
        // the two sends in one go became one `rel`
        expect(t.rels.filter(r => r.from === 'aa')).toHaveLength(2);
    });

    it('sends one rel to several relay peers', async () => {
        const fake = new FakeNet(); fake.ok = false;
        const t = setup(['aa', 'bb', 'cc'], fake);
        await tick(5200);
        const before = t.rels.length;
        t.m('cc').send({ hit: 'x' });
        await tick(20);
        const mine = t.rels.slice(before);
        expect(mine).toHaveLength(1);
        expect(mine[0]!.to.sort()).toEqual(['aa', 'bb']);
        expect(t.got.get('aa')!.map(g => g.data)).toEqual([{ hit: 'x' }]);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ hit: 'x' }]);
    });

    it('thins out relayed unreliable messages: newest only, at most every 100 ms', async () => {
        const fake = new FakeNet(); fake.ok = false;
        const t = setup(['aa', 'bb'], fake);
        await tick(5200);
        const before = t.rels.length;
        for (let i = 0; i < 30; i++) { t.m('aa').send({ x: i }, { reliable: false }); await tick(10); }
        await tick(200);
        const mine = t.rels.slice(before).filter(r => r.from === 'aa');
        // 300 ms of sending at 100 Hz: about 4 messages, not 30
        expect(mine.length).toBeGreaterThanOrEqual(3);
        expect(mine.length).toBeLessThanOrEqual(5);
        const got = t.got.get('bb')!.map(g => (g.data as { x: number }).x);
        expect(got[got.length - 1]).toBe(29);
    });

    it('keeps reliable messages in order across a relay to direct switch', async () => {
        const fake = new FakeNet(); fake.ok = false;
        const t = setup(['aa', 'bb'], fake);
        await tick(5200);
        expect(t.m('aa').links.get('bb')).toBe('relay');
        t.holdRelay(true);                       // the relay is slow
        t.m('aa').send({ n: 1 });
        t.m('aa').send({ n: 2 });
        await tick(5);
        fake.heal();                             // the direct connection comes up after all
        await tick(50);
        expect(t.m('aa').links.get('bb')).toBe('direct');
        t.m('aa').send({ n: 3 });
        await tick(20);
        expect(t.got.get('bb')).toHaveLength(0); // 3 waits for 1 and 2
        t.holdRelay(false);
        await tick(10);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    });

    it('turns a dropped direct link into relay, resends what was lost, and tries an ICE restart', async () => {
        const t = setup(['aa', 'bb']);
        await tick(200);
        expect(t.m('aa').links.get('bb')).toBe('direct');
        t.m('aa').send({ n: 1 });
        await tick(100);
        const pcB = t.fake.all.find(p => p.offers > 0)!;   // bb offers
        const offersBefore = pcB.offers;
        t.fake.cut = true;                        // the path dies without closing
        t.m('aa').send({ n: 2 });
        t.m('aa').send({ n: 3 }, { reliable: false });
        await tick(4500);
        expect(t.m('aa').links.get('bb')).toBe('relay');
        expect(t.m('bb').links.get('aa')).toBe('relay');
        expect(pcB.offers).toBe(offersBefore + 1);  // one ICE restart
        t.m('aa').send({ n: 4 });
        await tick(50);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ n: 1 }, { n: 2 }, { n: 4 }]);
        // the path comes back: direct again, nothing doubled
        t.fake.heal();
        await tick(3000);
        expect(t.m('aa').links.get('bb')).toBe('direct');
        t.m('aa').send({ n: 5 });
        await tick(50);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ n: 1 }, { n: 2 }, { n: 4 }, { n: 5 }]);
    });

    it('switches to relay when the channel closes', async () => {
        const t = setup(['aa', 'bb']);
        await tick(200);
        const states: string[] = [];
        t.m('aa').on('link', (_id, s) => states.push(s));
        const pcA = t.fake.all.find(p => p.offers === 0)!;
        pcA.dcs[0]!.peer!.shut();   // bb's side goes away
        pcA.dcs[0]!.shut();
        expect(states).toEqual(['relay']);
        t.m('aa').send({ still: 'here' });
        await tick(20);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ still: 'here' }]);
        // the offerer makes a new connection a few seconds later
        await tick(6000);
        expect(states).toEqual(['relay', 'direct']);
        expect(t.m('bb').links.get('aa')).toBe('direct');
        t.m('aa').send({ and: 'back' });
        await tick(20);
        expect(t.got.get('bb')!.map(g => g.data)).toEqual([{ still: 'here' }, { and: 'back' }]);
    });

    it('splits big reliable messages on both paths', async () => {
        const big = { snap: 'y'.repeat(50000), list: Array.from({ length: 500 }, (_, i) => ({ i, s: 'é"\\' })) };
        const bin = new Uint8Array(70000).map((_, i) => (i * 7) & 255);
        const d = setup(['aa', 'bb']);
        await tick(200);
        d.m('aa').send(big);
        d.m('aa').send(bin);
        await tick(100);
        expect(d.got.get('bb')!.map(g => g.data)).toEqual([big, bin]);

        const fake = new FakeNet(); fake.ok = false;
        const r = setup(['aa', 'bb'], fake);
        await tick(5200);
        r.m('aa').send(big);
        r.m('aa').send(bin);
        await tick(100);
        expect(r.got.get('bb')!.map(g => g.data)).toEqual([big, bin]);
        // every relayed message fits in what the server takes from a client
        for (const x of r.rels) expect(x.size).toBeLessThan(16 * 1024);
    });

    it('follows the room: new peers connect, gone peers close', async () => {
        const t = setup(['aa', 'bb', 'cc']);
        await tick(200);
        const events: [string, string][] = [];
        t.m('aa').on('link', (id, s) => events.push([id, s]));
        t.m('aa').setPeers(['aa', 'bb']);
        expect(events).toEqual([['cc', 'closed']]);
        expect([...t.m('aa').links.keys()]).toEqual(['bb']);
        t.m('aa').send({ to: 'all' });
        await tick(20);
        expect(t.got.get('cc')).toHaveLength(0);
        t.m('aa').close();
        expect(t.m('aa').links.size).toBe(0);
        await t.m('aa').ready();
    });

    it('starts over with a peer that left and came back', async () => {
        const t = setup(['aa', 'bb']);
        await tick(200);
        t.m('bb').send({ n: 1 });
        await tick(20);
        // aa leaves and joins again: a new mesh with fresh numbering
        t.m('aa').close();
        const fresh = createMesh({
            room: 'r1', me: 'aa', iceServers: [], RTCPeerConnection: t.fake.ctor(),
            signal: {
                sig: (to, d) => setTimeout(() => t.meshes.get(to)?.handleSig('aa', d), 3),
                rel: (to, d) => setTimeout(() => { for (const x of to) t.meshes.get(x)?.handleRel('aa', d); }, 3),
            },
        });
        t.meshes.set('aa', fresh);
        const got: unknown[] = [];
        fresh.on('message', (_f, d) => got.push(d));
        fresh.setPeers(['aa', 'bb']);
        t.m('bb').setPeers(['bb']);
        t.m('bb').setPeers(['bb', 'aa']);
        await tick(300);
        expect(fresh.links.get('bb')).toBe('direct');
        t.m('bb').send({ n: 2 });
        await tick(20);
        expect(got).toEqual([{ n: 2 }]);
    });
});

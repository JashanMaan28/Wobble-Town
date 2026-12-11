// How the one World holds up with many people: everyone walking round town (each sending its movement every 250 ms,
// like the real client), and some of them playing at the casino tables the server now deals. Prints, for each crowd
// size, how late town movement reaches everyone else (send -> arrival) and how late a table answers a bet.
//
//   npx vitest run --config vitest.load.config.ts
//
// Everything runs in one local workerd process on this machine (the clients too), so the numbers are an upper bound
// on the server's own delay: on Cloudflare the World has its machine to itself.

import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { MAX_PLAYERS, TOWN_SEND_MS } from '../../src/shared/games';
import { FRAME_MOVE } from '../../src/shared/frames';
import { Client, api, freshUser, freshWorld, sleep } from '../../src/server/testkit';

const RUN_MS = 8000;

const pct = (xs: number[], p: number): number => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]!; };

/** a movement payload carrying the time it was sent (ms, low 32 bits) */
function payload(): number[] {
    const t = Date.now() >>> 0, out = new Array(40).fill(7);
    out[0] = t & 255; out[1] = (t >>> 8) & 255; out[2] = (t >>> 16) & 255; out[3] = (t >>> 24) & 255;
    return out;
}
/** the send times in a town frame */
function times(frame: Uint8Array): number[] {
    if (frame[0] !== FRAME_MOVE) return [];
    const out: number[] = [];
    for (let o = 1; o + 3 <= frame.length;) {
        const len = frame[o + 2]!, p = frame.subarray(o + 3, o + 3 + len);
        if (len >= 4) out.push((p[0]! | (p[1]! << 8) | (p[2]! << 16) | (p[3]! << 24)) >>> 0);
        o += 3 + len;
    }
    return out;
}

async function crowd(n: number, tablePlayers: number): Promise<Record<string, number>> {
    const w = freshWorld();
    const cs: Client[] = [];
    for (let i = 0; i < n; i++) cs.push((await Client.join(w))[0]);
    // town movement: everyone sends every 250 ms, staggered
    const lat: number[] = [];
    let frames = 0;
    const timers = cs.map((c, i) => {
        let stop = false;
        const t0 = setTimeout(function go() {
            if (stop) return;
            c.move(payload());
            setTimeout(go, TOWN_SEND_MS);
        }, (i * TOWN_SEND_MS) / n);
        return () => { stop = true; clearTimeout(t0); };
    });
    const reader = setInterval(() => {
        const now = Date.now() >>> 0;
        for (const c of cs) { for (const b of c.bins.splice(0)) { frames++; for (const t of times(b)) lat.push((now - t) >>> 0); } c.msgs.length = 0; }
    }, 20);
    await sleep(RUN_MS);
    timers.forEach((f) => f());
    clearInterval(reader);
    const r = { players: n, tablePlayers, framesPerPlayerPerSec: +(frames / n / (RUN_MS / 1000)).toFixed(1), townP50: pct(lat, 0.5), townP95: pct(lat, 0.95), townMax: Math.max(...lat) };
    for (const c of cs) c.close();
    await sleep(300);
    return r;
}

/** the same crowd, with `k` of them also betting at roulette in the shared 'world' (where the casino's API lives) */
async function tables(k: number): Promise<Record<string, number>> {
    const players: { tok: string; c: Client }[] = [];
    for (let i = 0; i < k; i++) {
        const u = freshUser('ld');
        const s = await api('signup', { u, p: 'secret123' });
        if (!s.ok) throw new Error(s.e);
        await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, 100)').bind(u.toLowerCase()).run();
        await api('czx', { tok: s.tok, dir: 'in', n: 100 });
        await api('czsit', { tok: s.tok, g: 'roulette' });
        const [c] = await Client.join('world', { tok: s.tok });
        c.send({ t: 'rjoin', g: 'roulette' });
        await c.next('room', (m) => !!m.r);
        if (i === 0) { c.send({ t: 'rstart', roster: [] }); await c.next('rstart'); }
        c.send({ t: 'tbl', k: 'hi', d: { want: i } });
        await c.next('tbl', (m) => m.k === 'bal', 5000);
        players.push({ tok: s.tok, c });
    }
    // each puts a chip down and takes it back, over and over: how long until the server's new balance arrives
    const lat: number[] = [];
    const end = Date.now() + RUN_MS;
    let up = true;
    while (Date.now() < end) {
        for (const p of players) {
            const t = Date.now();
            p.c.send({ t: 'tbl', k: 'act', d: up ? { a: 'put', b: { red: 100 } } : { a: 'take', k: 'red' } });
            await p.c.next('tbl', (m) => m.k === 'bal', 5000).then(() => lat.push(Date.now() - t), () => {});
        }
        up = !up;
    }
    for (const p of players) { await api('czstand', { tok: p.tok, g: 'roulette' }); p.c.close(); }
    return { tablePlayers: k, actions: lat.length, tableP50: pct(lat, 0.5), tableP95: pct(lat, 0.95), tableMax: Math.max(...lat) };
}

describe('load', () => {
    it('town movement and the casino tables, at growing crowds', async () => {
        const out: Record<string, number>[] = [];
        for (const n of [10, 30, MAX_PLAYERS]) out.push(await crowd(n, 0));
        out.push(await tables(6));
        // a full World: 54 walking round town while 6 play roulette, at once
        const [town, casino] = await Promise.all([crowd(MAX_PLAYERS - 6, 6), tables(6)]);
        out.push({ ...town, ...casino });
        console.log('LOAD RESULTS ' + JSON.stringify(out));
        expect(out.length).toBe(5);
    });
});

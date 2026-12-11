// How much of one CPU core the World's busiest work takes as the crowd grows, run in Node on this machine:
// town movement (every player sends 4 frames a second; every 100 ms each town player gets one frame of everyone
// else who moved) and the casino dealers (each table's clock 4 times a second, plus each seated player's actions).
//
//   npx esbuild scripts/load/cpu.bench.ts --bundle --platform=node --format=esm --outfile=<tmp>/cpu.mjs && node <tmp>/cpu.mjs

import { encodeMoveDown, decodeMoveUp, encodeMoveUp } from '../../src/shared/frames';
import { RouletteHost } from '../../src/client/games/roulette/host';
import { BlackjackHost } from '../../src/client/games/blackjack/host';
import { PokerHost } from '../../src/client/games/poker/host';

const env = { rng: Math.random, nameOf: (id: string) => id };

/** ms of CPU for one simulated second of town movement with n players all moving */
function townSecond(n: number): number {
    const payloads = Array.from({ length: n }, (_, i) => encodeMoveUp(new Uint8Array(40).fill(i & 255), false));
    const t = performance.now();
    // 4 incoming frames a second each
    for (let k = 0; k < 4; k++) for (const p of payloads) decodeMoveUp(p)!.payload.slice();
    // 10 flushes a second: everyone gets everyone else
    for (let f = 0; f < 10; f++) {
        const moved = payloads.map((p, i) => ({ n: i, payload: p.subarray(2) }));
        const all = encodeMoveDown(moved);
        let bytes = all.length;
        for (let q = 0; q < n; q++) bytes += encodeMoveDown(moved.filter((_, i) => i !== q)).length;
        if (bytes < 0) throw new Error('x');
    }
    return performance.now() - t;
}

/** ms of CPU for one simulated second of `tables` tables, each with 5 people betting once a second */
function tablesSecond(tables: number): number {
    const hosts = Array.from({ length: tables }, (_, i) => (i % 3 === 0 ? new RouletteHost(undefined, env) : i % 3 === 1 ? new BlackjackHost({ bots: 1 }, env) : new PokerHost({ bb: 10, bots: [] }, env)));
    let now = 1e6;
    hosts.forEach((h) => { for (let p = 0; p < 5; p++) h.hello('p' + p, { w: 100_000, want: p }, now); h.takePub(); });
    const t = performance.now();
    for (let tick = 0; tick < 4; tick++) {
        now += 250;
        for (const h of hosts) {
            h.step(now);
            for (let p = 0; p < 5; p++) if (tick === p % 4) h.act('p' + p, h instanceof RouletteHost ? { a: 'put', b: { red: 100 } } : h instanceof BlackjackHost ? { k: 'bet', c: 100 } : { k: 'call' }, now);
            const pub = h.takePub();
            if (pub) { JSON.stringify(pub); h.money(pub as never); }
            h.takeTells();
        }
    }
    return performance.now() - t;
}

const avg = (f: () => number, k = 20): number => { f(); let s = 0; for (let i = 0; i < k; i++) s += f(); return s / k; };
const rows: Record<string, number>[] = [];
for (const n of [60, 120, 250, 500]) rows.push({ players: n, townCpuMsPerSec: +avg(() => townSecond(n)).toFixed(2) });
for (const t of [3, 30, 300]) rows.push({ tables: t, tableCpuMsPerSec: +avg(() => tablesSecond(t)).toFixed(2) });
console.log('CPU RESULTS ' + JSON.stringify(rows));

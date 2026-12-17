import { describe, expect, it } from 'vitest';
import {
    AIR_SPEED, BASE_JUMP, FIRSTS, FLAVORS, GUMS, ISLE, SPOTS, W2, W2_REBIRTHS, W2_X, W3, W3_REBIRTHS, W3_X, ZONES, bubbleFor, canEnterW2, canEnterW3, cloudPose, cloudsOf, eggPrice, gustAt, jumpArc, jumpHeight,
    firstOf, lastOf, openWorld, readSave, reach, rebirthCoins, rebirthCost, rebirthZone, sellValue, short, worldOf, zonePos, type CloudPose,
} from './data';
import { onPad, padArea, padStrips } from './isles';
import { EGGS } from './pets';

describe('wobble gum numbers', () => {
    it('a plain jump is the ordinary jump', () => {
        expect(jumpHeight(0)).toBeCloseTo(BASE_JUMP, 5);
        const a = jumpArc(0);
        expect(a.v * a.v / (2 * a.g)).toBeCloseTo(BASE_JUMP, 5);
    });

    it('the arc reaches the height it promises, in both worlds and off a bounce pad', () => {
        for (const b of [1, 25, 400, 15000, 4000000]) { const a = jumpArc(b); expect(a.v * a.v / (2 * a.g)).toBeCloseTo(a.h, 3); }
        for (const b of [1e7, 4e10]) { const a = jumpArc(b, 2); expect(a.v * a.v / (2 * a.g)).toBeCloseTo(a.h, 3); }
        for (const b of [1e11, 1.6e15]) { const a = jumpArc(b, 3); expect(a.v * a.v / (2 * a.g)).toBeCloseTo(a.h, 3); }
        expect(jumpArc(400, 1, 2).h).toBeCloseTo(jumpHeight(400) * 2, 5);
    });

    it('there are as many flavors and gums as islands, each dearer than the last', () => {
        expect(FLAVORS.length).toBe(ZONES.length);
        expect(GUMS.length).toBe(ZONES.length);
        for (let i = 1; i < FLAVORS.length; i++) {
            expect(FLAVORS[i]!.cap).toBeGreaterThan(FLAVORS[i - 1]!.cap);
            if (FIRSTS.has(i)) { expect(FLAVORS[i]!.price).toBe(0); expect(GUMS[i]!.price).toBe(0); continue; }
            expect(FLAVORS[i]!.price).toBeGreaterThan(FLAVORS[i - 1]!.price);
            expect(GUMS[i]!.price).toBeLessThan(FLAVORS[i]!.price);
            if (worldOf(i) === worldOf(i - 1)) expect(ZONES[i]!.y).toBeGreaterThan(ZONES[i - 1]!.y);
        }
        expect(ZONES[W2]!.y).toBe(0);
        expect(ZONES[W3]!.y).toBe(0);
        expect(new Set(FLAVORS.map((f) => f.name)).size).toBe(FLAVORS.length);
    });

    it('every island\'s flavor can make the hops up, and a plain jump cannot', () => {
        for (let i = 0; i < ZONES.length; i++) {
            const Z = ZONES[i]!, w = worldOf(i);
            if (i === lastOf(w)) { expect(Z.clouds).toBe(0); continue; }
            // off a bounce pad a jump goes twice as high, so the bubble needs to make half of each hop
            const hop = Z.path === 'bounce' ? Z.rise / 2 : Z.rise, need = bubbleFor(hop, w);
            expect(need, `hops from ${Z.name}`).toBeLessThanOrEqual(FLAVORS[i]!.cap);
            expect(need).toBeGreaterThan(FLAVORS[i]!.cap * 0.4);
            expect(jumpHeight(need, w)).toBeGreaterThan(hop + 2);
            expect(BASE_JUMP).toBeLessThan(hop);
            if (i > 0 && !FIRSTS.has(i)) expect(need, 'the flavor before must not be enough').toBeGreaterThan(FLAVORS[i - 1]!.cap);
        }
    });

    it('the way up climbs evenly from one island to the next, with a checkpoint that keeps still', () => {
        const pose: CloudPose = { dx: 0, dy: 0, dz: 0, half: 0, on: true, warn: false };
        for (let i = 0; i < ZONES.length; i++) {
            const Z = ZONES[i]!, w = worldOf(i);
            if (i === lastOf(w)) { expect(cloudsOf(i)).toEqual([]); continue; }
            const cl = cloudsOf(i), a = zonePos(i), b = zonePos(i + 1);
            expect(cl.length).toBe(Z.clouds);
            expect(cl.filter((c) => c.rest).length).toBe(1);
            for (const c of cl) if (c.rest) expect(c.kind).toBe('clouds');
            cl.forEach((c, k) => expect(c.y).toBe(a.y + Z.rise * (k + 1)));
            expect(b.y - cl[cl.length - 1]!.y).toBe(Z.rise);
            // each hop, at the worst moment of the platforms' cycle: there is time over the next one to drift across to it
            const hop = Z.path === 'bounce' ? Z.rise / 2 : Z.rise;
            const arc = jumpArc(bubbleFor(hop, w), w, Z.path === 'bounce' ? 2 : 1), over = 2 * Math.sqrt(2 * Math.max(0, arc.h - Z.rise) / arc.g);
            const far = w === 1 ? ISLE : reach(i) - 2;
            const pts = [{ x: a.x, z: a.z, half: far, kind: 'clouds' }, ...cl, { x: b.x, z: b.z, half: w === 1 ? ISLE : 19, kind: 'clouds' }];
            for (let k = 0; k < pts.length - 1; k++) {
                const p = pts[k]!, q = pts[k + 1]!;
                let worst = -Infinity, best = Infinity;
                for (let t = 0; t < 30; t += 0.25) {
                    let qx = q.x, qz = q.z, qh = q.half;
                    if ('rest' in q) { cloudPose(q, Z.rise, t, pose); qx += pose.dx; qz += pose.dz; qh = pose.half; }
                    const gap = Math.max(Math.abs(p.x - qx) - p.half - qh, Math.abs(p.z - qz) - p.half - qh);
                    worst = Math.max(worst, gap); best = Math.min(best, gap);
                }
                // moving ones: you can wait for the right moment, so it's the best moment that must be in reach
                const moves = q.kind === 'slide' || q.kind === 'spin' || q.kind === 'pulse' || q.kind === 'drift' || q.kind === 'orbit';
                expect(moves ? best : worst, `hop ${k} from ${Z.name}`).toBeLessThan(over * AIR_SPEED - 3);
                expect(best).toBeGreaterThan(-6);
            }
        }
    });

    it('blinking platforms come back, and the gusts blow both ways and stop between', () => {
        const pose: CloudPose = { dx: 0, dy: 0, dz: 0, half: 0, on: true, warn: false };
        const c = { ...cloudsOf(W2 + 1).find((q) => !q.rest)! };
        expect(c.kind).toBe('blink');
        let on = 0, off = 0;
        for (let t = 0; t < 48; t += 0.1) { cloudPose(c, 30, t, pose); if (pose.on) on++; else off++; }
        expect(on).toBeGreaterThan(off * 1.5); expect(off).toBeGreaterThan(0);
        const g = Array.from({ length: 80 }, (_, k) => gustAt(k * 0.1));
        expect(Math.max(...g)).toBeGreaterThan(0.9); expect(Math.min(...g)).toBeLessThan(-0.9); expect(g.filter((x) => x === 0).length).toBeGreaterThan(5);
    });

    it('each world is far from the others, and the islands of Worlds 2 and 3 are all different shapes', () => {
        for (let i = 0; i < W2; i++) expect(Math.abs(zonePos(i).x)).toBeLessThan(400);
        for (let i = W2; i < W3; i++) expect(Math.abs(zonePos(i).x - W2_X)).toBeLessThan(400);
        for (let i = W3; i < ZONES.length; i++) expect(Math.abs(zonePos(i).x - W3_X)).toBeLessThan(400);
        const looks = new Set(ZONES.slice(W2).map((z) => JSON.stringify(z.pads)));
        expect(looks.size).toBe(ZONES.length - W2);
        // World 2 has a different way up from every island; World 3 uses each at most twice, and brings two new ones
        const paths = ZONES.slice(W2, W3 - 1).map((z) => z.path);
        expect(new Set(paths).size).toBe(paths.length);
        const p3 = ZONES.slice(W3, ZONES.length - 1).map((z) => z.path);
        for (const p of new Set(p3)) expect(p3.filter((q) => q === p).length, p).toBeLessThanOrEqual(2);
        expect(p3).toContain('drift'); expect(p3).toContain('orbit');
        expect(firstOf(3)).toBe(W3); expect(lastOf(3)).toBe(ZONES.length - 1); expect(lastOf(2)).toBe(W3 - 1);
    });

    it('every World 2 and 3 island has room for its spawn, sign, stall, egg and launch on its lawn', () => {
        for (let i = W2; i < ZONES.length; i++) {
            const Z = ZONES[i]!, lawn = Z.pads[0]!;
            for (const [name, [u, v]] of Object.entries(SPOTS)) {
                if (name === 'launch' && i === ZONES.length - 1) continue;
                // the thing and a little room round it
                for (const [du, dv] of [[0, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]]) expect(onPad(lawn, u + du!, v + dv!), `${Z.name} ${name}`).toBe(true);
                // nothing raised on top of it
                for (const p of Z.pads.slice(1)) if (p.y > 0) expect(onPad(p, u, v), `${Z.name} ${name} is clear`).toBe(false);
            }
            expect(reach(i)).toBeGreaterThan(SPOTS.launch[0] + 2);
        }
    });

    it('the strips to walk on stay inside each pad and cover nearly all of it', () => {
        for (let i = 0; i < ZONES.length; i++) for (const pad of ZONES[i]!.pads) {
            const st = padStrips(pad);
            let area = 0;
            for (const s of st) {
                area += (s.u1 - s.u0) * (s.v1 - s.v0);
                for (const [u, v] of [[s.u0, s.v0], [s.u1, s.v0], [s.u0, s.v1], [s.u1, s.v1], [(s.u0 + s.u1) / 2, (s.v0 + s.v1) / 2]]) {
                    const iu = u! + Math.sign((s.u0 + s.u1) / 2 - u!) * 0.01, iv = v! + Math.sign((s.v0 + s.v1) / 2 - v!) * 0.01;
                    expect(onPad(pad, iu, iv), `${ZONES[i]!.name}`).toBe(true);
                }
            }
            expect(area / padArea(pad), ZONES[i]!.name).toBeGreaterThan(0.8);
            expect(st.length).toBeLessThan(60);
        }
        // World 1's squares are one box each
        expect(padStrips(ZONES[0]!.pads[0]!).length).toBe(1);
    });

    it('rebirths ask for more each time, in the world you are in', () => {
        expect(rebirthZone(0)).toBe(6);
        expect(rebirthZone(99)).toBe(W2 - 1);
        expect(rebirthZone(W2_REBIRTHS, true)).toBeGreaterThan(W2);
        expect(rebirthZone(99, true)).toBe(W3 - 1);
        expect(rebirthZone(99, 2)).toBe(W3 - 1);
        expect(rebirthZone(W3_REBIRTHS, 3)).toBeGreaterThan(W3);
        expect(rebirthZone(99, 3)).toBe(ZONES.length - 1);
        const wOf = (r: number): 1 | 2 | 3 => r >= W3_REBIRTHS ? 3 : r >= W2_REBIRTHS ? 2 : 1;
        for (let r = 1; r < 50; r++) expect(rebirthCost(r, wOf(r))).toBeGreaterThan(rebirthCost(r - 1, wOf(r - 1)));
        expect(canEnterW3({ top: W3 - 1, rebirths: W3_REBIRTHS, w2: 1, w3: 0 })).toBe(true);
        expect(canEnterW3({ top: W3 - 1, rebirths: W3_REBIRTHS - 1, w2: 1, w3: 0 })).toBe(false);
        expect(canEnterW3({ top: W3 - 1, rebirths: 99, w2: 0, w3: 0 })).toBe(false);
        expect(openWorld({ w2: 1, w3: 1 })).toBe(3); expect(openWorld({ w2: 1, w3: 0 })).toBe(2); expect(openWorld({ w2: 0, w3: 0 })).toBe(1);
        expect(rebirthCoins(2)).toBe(2);
        expect(canEnterW2({ top: W2 - 1, rebirths: W2_REBIRTHS, w2: 0 })).toBe(true);
        expect(canEnterW2({ top: W2 - 1, rebirths: W2_REBIRTHS - 1, w2: 0 })).toBe(false);
        expect(canEnterW2({ top: 3, rebirths: 0, w2: 1 })).toBe(true);
    });

    it('eggs cost more further up, and selling pays more there', () => {
        for (let t = 1; t < EGGS.length; t++) expect(eggPrice(t)).toBeGreaterThan(eggPrice(t - 1));
        expect(eggPrice(0)).toBe(130);
        expect(sellValue(10, 2, 1.5)).toBe(45);
    });

    it('reads saves safely, old ones too', () => {
        expect(readSave(null).coins).toBe(0);
        expect(readSave('nonsense').flavor).toBe(0);
        const s = readSave(JSON.stringify({ coins: 12.7, flavor: 99, gum: -3, top: 4, at: 7, bubble: 1e15 }));
        expect(s.coins).toBe(12); expect(s.flavor).toBe(W2 - 1); expect(s.gum).toBe(0); expect(s.at).toBe(4); expect(s.bubble).toBe(FLAVORS[W2 - 1]!.cap);
        // World 2 only once it's open
        expect(readSave(JSON.stringify({ top: 20, at: 20, flavor: 20 })).top).toBe(W2 - 1);
        const w2 = readSave(JSON.stringify({ w2: 1, top: 20, at: 18, flavor: 20, gum: 16 }));
        expect([w2.top, w2.at, w2.flavor, w2.gum]).toEqual([20, 18, 20, 16]);
        // World 3 only once it's open, and only after World 2
        expect(readSave(JSON.stringify({ w2: 1, top: 30, at: 30, flavor: 30 })).top).toBe(W3 - 1);
        expect(readSave(JSON.stringify({ w3: 1, top: 30 })).w3).toBe(0);
        const w3 = readSave(JSON.stringify({ w2: 1, w3: 1, top: 30, at: 28, flavor: 30, gum: 29, gems: 41.9 }));
        expect([w3.top, w3.at, w3.flavor, w3.gum, w3.gems]).toEqual([30, 28, 30, 29, 41]);
        expect(readSave(JSON.stringify({ gems: -5 })).gems).toBe(0);
        // levels and enchants keep; odd ones go
        const lv = readSave(JSON.stringify({ inv: [{ id: 1, k: 'fox', s: 0, lv: 12, xp: 30, e: 'c2' }, { id: 2, k: 'fox', s: 0, lv: 500, e: 'z9' }] }));
        expect(lv.inv[0]).toEqual({ id: 1, k: 'fox', s: 0, lv: 12, xp: 30, e: 'c2' });
        expect(lv.inv[1]!.lv ?? 0).toBeLessThanOrEqual(100); expect(lv.inv[1]!.e).toBeUndefined();
        // the first version kept pets as counts, and the ones taken along by kind
        const old = readSave(JSON.stringify({ pets: { pup: 3, nope: 2, cat: 1 }, eq: ['cat', 'pup', 'pup', 'fox'], rolls: 9 }));
        expect(old.inv.map((p) => p.k)).toEqual(['pup', 'pup', 'pup', 'cat']);
        expect(new Set(old.inv.map((p) => p.id)).size).toBe(4);
        expect(old.eq.map((id) => old.inv.find((p) => p.id === id)!.k)).toEqual(['cat', 'pup', 'pup']);
        expect(old.seen.sort()).toEqual(['cat', 'pup']);
        expect(old.rolls).toBe(9);
        const now = readSave(JSON.stringify({ inv: [{ id: 5, k: 'fox', s: 1 }, { id: 5, k: 'pup', s: 0 }, { id: 9, k: 'zzz', s: 0 }], eq: [5, 77], next: 2, rebirths: 2, slots: 1 }));
        expect(now.inv.length).toBe(2);
        expect(now.inv[0]).toEqual({ id: 5, k: 'fox', s: 1 });
        expect(now.inv[1]!.id).not.toBe(5);
        expect(now.eq).toEqual([5]);
        expect(now.next).toBeGreaterThan(Math.max(...now.inv.map((p) => p.id)));
        expect(now.rebirths).toBe(2);
        // variants: a shiny from before the rainbows is still a shiny; rainbows and cosmics keep; anything odd is plain
        const v = readSave(JSON.stringify({ inv: [{ id: 1, k: 'fox', s: 1 }, { id: 2, k: 'fox', s: 2 }, { id: 3, k: 'fox', s: 3 }, { id: 4, k: 'fox', s: 9 }, { id: 5, k: 'fox', s: '2' }, { id: 6, k: 'fox' }] }));
        expect(v.inv.map((p) => p.s)).toEqual([1, 2, 3, 0, 0, 0]);
    });

    it('keeps what the leaderboards were told, and never more than there is', () => {
        const fresh = readSave(JSON.stringify({ rolls: 40, coins: 900, rebirths: 3 }));
        expect(fresh.told).toEqual({ eggs: 0, coins: 0, reb: 0 });
        expect(fresh.earned).toBe(900);
        const s = readSave(JSON.stringify({ rolls: 40, earned: 5000, rebirths: 3, told: { eggs: 99, coins: 4000, reb: 1 }, trash: ['pup', 'pup', 'king', 'nope'] }));
        expect(s.told).toEqual({ eggs: 40, coins: 4000, reb: 1 });
        expect(s.trash).toEqual(['pup']);
    });

    it('shortens big numbers', () => {
        expect(short(950)).toBe('950');
        expect(short(12500)).toBe('12.5K');
        expect(short(5000000)).toBe('5M');
        expect(short(120000)).toBe('120K');
        expect(short(1250000)).toBe('1.25M');
        expect(short(4.5e9)).toBe('4.5B');
        expect(short(2e15)).toBe('2Qa');
        expect(short(3e30)).toBe('3No');
    });
});

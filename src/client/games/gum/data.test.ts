import { describe, expect, it } from 'vitest';
import {
    AIR_SPEED, BASE_JUMP, FLAVORS, GUMS, ISLE, PUFF, ZONES, bubbleFor, cloudsOf, jumpArc, jumpHeight, readSave, rebirthCost, rebirthZone, sellValue, short, zonePos,
} from './data';

describe('wobble gum numbers', () => {
    it('a plain jump is the ordinary jump', () => {
        expect(jumpHeight(0)).toBeCloseTo(BASE_JUMP, 5);
        const a = jumpArc(0);
        expect(a.v * a.v / (2 * a.g)).toBeCloseTo(BASE_JUMP, 5);
    });

    it('the arc reaches the height it promises', () => {
        for (const b of [1, 25, 400, 15000, 4000000]) { const a = jumpArc(b); expect(a.v * a.v / (2 * a.g)).toBeCloseTo(a.h, 3); }
    });

    it('there are as many flavours and gums as islands, each dearer than the last', () => {
        expect(FLAVORS.length).toBe(ZONES.length);
        expect(GUMS.length).toBe(ZONES.length);
        for (let i = 1; i < FLAVORS.length; i++) {
            expect(FLAVORS[i]!.cap).toBeGreaterThan(FLAVORS[i - 1]!.cap);
            expect(FLAVORS[i]!.price).toBeGreaterThan(FLAVORS[i - 1]!.price);
            expect(GUMS[i]!.price).toBeLessThan(FLAVORS[i]!.price);
            expect(ZONES[i]!.y).toBeGreaterThan(ZONES[i - 1]!.y);
        }
    });

    it('every island\'s flavour can make the cloud hops up, and a plain jump cannot', () => {
        for (let i = 0; i < ZONES.length - 1; i++) {
            const Z = ZONES[i]!, need = bubbleFor(Z.rise);
            expect(need, `hops from ${Z.name}`).toBeLessThanOrEqual(FLAVORS[i]!.cap);
            expect(need).toBeGreaterThan(FLAVORS[i]!.cap * 0.4);
            expect(jumpHeight(need)).toBeGreaterThan(Z.rise + 2);
            expect(BASE_JUMP).toBeLessThan(Z.rise);
            if (i > 0) expect(need, 'the flavour before must not be enough').toBeGreaterThan(FLAVORS[i - 1]!.cap);
        }
    });

    it('the clouds climb evenly from one island to the next, with a checkpoint on the way', () => {
        for (let i = 0; i < ZONES.length - 1; i++) {
            const Z = ZONES[i]!, cl = cloudsOf(i), a = zonePos(i), b = zonePos(i + 1);
            expect(cl.length).toBe(Z.clouds);
            expect(cl.filter((c) => c.rest).length).toBe(1);
            cl.forEach((c, k) => expect(c.y).toBe(a.y + Z.rise * (k + 1)));
            expect(b.y - cl[cl.length - 1]!.y).toBe(Z.rise);
            // each hop: there is time over the next cloud to drift across to it
            const arc = jumpArc(bubbleFor(Z.rise)), over = 2 * Math.sqrt(2 * (arc.h - Z.rise) / arc.g);
            const pts = [{ x: a.x, z: a.z, half: ISLE }, ...cl, { x: b.x, z: b.z, half: ISLE }];
            for (let k = 0; k < pts.length - 1; k++) {
                const p = pts[k]!, q = pts[k + 1]!;
                const gap = Math.max(Math.abs(p.x - q.x) - p.half - q.half, Math.abs(p.z - q.z) - p.half - q.half);
                expect(gap, `hop ${k} from ${Z.name}`).toBeLessThan(over * AIR_SPEED - 3);
                expect(gap).toBeGreaterThan(-2);
            }
        }
        expect(cloudsOf(ZONES.length - 1)).toEqual([]);
    });

    it('everything can be afforded, but it takes a while', () => {
        for (let i = 1; i < FLAVORS.length; i++) {
            const perSale = sellValue(FLAVORS[i - 1]!.cap, i - 1), fill = FLAVORS[i - 1]!.cap / GUMS[i - 1]!.power * PUFF;
            const secs = (FLAVORS[i]!.price + GUMS[i]!.price) / perSale * (fill + 8);
            expect(secs, FLAVORS[i]!.name).toBeGreaterThan(240);
            expect(secs, FLAVORS[i]!.name).toBeLessThan(900);
        }
    });

    it('rebirths ask for more each time', () => {
        expect(rebirthZone(0)).toBe(5);
        expect(rebirthZone(99)).toBe(ZONES.length - 1);
        expect(rebirthCost(1)).toBeGreaterThan(rebirthCost(0));
    });

    it('reads saves safely, old ones too', () => {
        expect(readSave(null).coins).toBe(0);
        expect(readSave('nonsense').flavor).toBe(0);
        const s = readSave(JSON.stringify({ coins: 12.7, flavor: 99, gum: -3, top: 4, at: 7, bubble: 1e15 }));
        expect(s.coins).toBe(12); expect(s.flavor).toBe(FLAVORS.length - 1); expect(s.gum).toBe(0); expect(s.at).toBe(4); expect(s.bubble).toBe(FLAVORS[FLAVORS.length - 1]!.cap);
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
    });

    it('shortens big numbers', () => {
        expect(short(950)).toBe('950');
        expect(short(12500)).toBe('12.5K');
        expect(short(5000000)).toBe('5M');
        expect(short(120000)).toBe('120K');
        expect(short(1250000)).toBe('1.25M');
        expect(short(4.5e9)).toBe('4.5B');
    });
});

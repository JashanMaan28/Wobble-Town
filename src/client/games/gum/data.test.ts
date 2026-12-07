import { describe, expect, it } from 'vitest';
import { BASE_JUMP, FLAVORS, GUMS, ISLE, ZONES, bubbleFor, jumpArc, jumpHeight, readSave, sellValue, short, zonePos, AIR_SPEED, PUFF } from './data';

describe('wobble gum numbers', () => {
    it('a plain jump is the ordinary jump', () => {
        expect(jumpHeight(0)).toBeCloseTo(BASE_JUMP, 5);
        const a = jumpArc(0);
        expect(a.v * a.v / (2 * a.g)).toBeCloseTo(BASE_JUMP, 5);
    });

    it('the arc reaches the height it promises', () => {
        for (const b of [1, 25, 400, 15000]) { const a = jumpArc(b); expect(a.v * a.v / (2 * a.g)).toBeCloseTo(a.h, 3); }
    });

    it('every flavour reaches the next island from the one below, and not the one after', () => {
        for (let i = 0; i < ZONES.length - 1; i++) {
            const step = ZONES[i + 1]!.y - ZONES[i]!.y, f = FLAVORS[i]!;
            expect(jumpHeight(f.cap), `${f.name} to ${ZONES[i + 1]!.name}`).toBeGreaterThan(step * 1.04 + 2);
            expect(bubbleFor(step)).toBeLessThanOrEqual(f.cap);
            if (i > 0) expect(jumpHeight(FLAVORS[i - 1]!.cap), `${FLAVORS[i - 1]!.name} must not reach ${ZONES[i + 1]!.name}`).toBeLessThan(step);
        }
    });

    it('there is time to drift across to the next island', () => {
        for (let i = 0; i < ZONES.length - 1; i++) {
            const a = zonePos(i), b = zonePos(i + 1), step = b.y - a.y;
            // the gap between the two lawns, along the way you'd fly
            const gap = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) - ISLE * 2;
            expect(gap).toBeGreaterThan(1);
            const arc = jumpArc(FLAVORS[i]!.cap);
            // seconds spent above the next lawn
            const over = 2 * Math.sqrt(2 * (arc.h - step) / arc.g);
            expect(over * AIR_SPEED, `to ${ZONES[i + 1]!.name}`).toBeGreaterThan(gap + 4);
        }
    });

    it('islands never hang over each other', () => {
        for (let i = 0; i < ZONES.length; i++) for (let j = i + 1; j < ZONES.length; j++) {
            const a = zonePos(i), b = zonePos(j);
            expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))).toBeGreaterThan(ISLE * 2);
        }
    });

    it('everything can be afforded in a sensible time', () => {
        // selling full bubbles on the highest island each flavour reaches
        for (let i = 1; i < FLAVORS.length; i++) {
            const have = FLAVORS[i - 1]!, perSale = sellValue(have.cap, i), fill = have.cap / GUMS[Math.max(0, i - 1)]!.power * PUFF;
            const sales = FLAVORS[i]!.price / perSale;
            expect(sales * (fill + 6), `${FLAVORS[i]!.name}`).toBeLessThan(600);
            expect(GUMS[i]!.price).toBeLessThan(FLAVORS[i]!.price);
        }
    });

    it('reads saves safely', () => {
        expect(readSave(null).coins).toBe(0);
        expect(readSave('nonsense').flavor).toBe(0);
        const s = readSave(JSON.stringify({ coins: 12.7, flavor: 99, gum: -3, top: 4, at: 7, bubble: 1e12 }));
        expect(s).toEqual({ coins: 12, flavor: FLAVORS.length - 1, gum: 0, top: 4, at: 4, bubble: FLAVORS[FLAVORS.length - 1]!.cap, pets: {}, eq: [], rolls: 0 });
        const t = readSave(JSON.stringify({ pets: { pup: 3, nope: 2, cat: 0 }, eq: ['pup', 'pup', 'cat', 'fox'], rolls: 9 }));
        expect(t.pets).toEqual({ pup: 3 });
        expect(t.eq).toEqual(['pup']);
        expect(t.rolls).toBe(9);
    });

    it('shortens big numbers', () => {
        expect(short(950)).toBe('950');
        expect(short(12500)).toBe('12.5K');
        expect(short(5000000)).toBe('5M');
        expect(short(120000)).toBe('120K');
        expect(short(1250000)).toBe('1.25M');
    });
});

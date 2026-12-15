import { describe, expect, it } from 'vitest';
import { PREMIUM_BASE, PREMIUM_EGGS, PREMIUM_ORDER, premiumLocked, readGumProgress, rollPremium, rollVariantOf } from './premium';
import { EVENTS, eventById, eventLive, eventWindow, leftText } from './events';

describe('premium eggs', () => {
    it('odds add up to one, each egg has one pet per rarity, and every egg belongs to an event', () => {
        for (const E of PREMIUM_EGGS) {
            expect(PREMIUM_ORDER.reduce((a, k) => a + E.odds[k], 0)).toBeCloseTo(1, 9);
            for (const k of PREMIUM_ORDER) expect(E.pets.filter((p) => p.rarity === k)).toHaveLength(1);
            expect(eventById(E.event)).toBeDefined();
            expect(E.price).toBe(50);
        }
        const ids = PREMIUM_EGGS.flatMap((E) => E.pets.map((p) => p.id));
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('rolls land where the odds say', () => {
        const E = PREMIUM_EGGS[0]!;
        expect(rollPremium(E, 0).rarity).toBe('secret');
        expect(rollPremium(E, 0.0004).rarity).toBe('secret');
        expect(rollPremium(E, 0.001).rarity).toBe('mythic');
        expect(rollPremium(E, 0.02).rarity).toBe('legendary');
        expect(rollPremium(E, 0.1).rarity).toBe('epic');
        expect(rollPremium(E, 0.4).rarity).toBe('rare');
        expect(rollPremium(E, 0.9999).rarity).toBe('uncommon');
        expect(rollVariantOf(0)).toBe(3);
        expect(rollVariantOf(0.5)).toBe(0);
        expect(rollVariantOf(0.005)).toBe(1);
    });

    it('locks: the World 2 egg wants World 2 open; others can lock by island and rebirths', () => {
        const [w1, w2] = PREMIUM_EGGS;
        const fresh = readGumProgress(null);
        expect(premiumLocked(w1!, fresh)).toBeNull();
        expect(premiumLocked(w2!, fresh)).toMatch(/World 2/);
        expect(premiumLocked(w2!, readGumProgress(JSON.stringify({ w2: 1, top: 14, rebirths: 5 })))).toBeNull();
        expect(premiumLocked({ ...w1!, lock: { zone: 3 } }, readGumProgress('{"top":2}'))).toMatch(/island 4/);
        expect(premiumLocked({ ...w1!, lock: { rebirths: 2 } }, readGumProgress('{"rebirths":1}'))).toMatch(/rebirth 2/);
        expect(readGumProgress('not json')).toEqual(fresh);
    });

    it('the base bonuses match a normal egg\'s', () => {
        expect(PREMIUM_BASE).toEqual({ uncommon: 0.1, rare: 0.25, epic: 0.55, legendary: 1.2, mythic: 3 });
    });
});

describe('events', () => {
    it('run their days from their start', () => {
        const E = EVENTS[0]!, v = eventWindow(E, 1000);
        expect(eventLive(v, 999)).toBe(false);
        expect(eventLive(v, 1000)).toBe(true);
        expect(eventLive(v, v.end)).toBe(false);
        expect(eventLive(null, 5)).toBe(false);
    });
    it('say how long is left', () => {
        expect(leftText(6 * 86_400_000 + 4 * 3_600_000)).toBe('6d 4h');
        expect(leftText(3 * 3_600_000 + 12 * 60_000)).toBe('3h 12m');
        expect(leftText(5)).toBe('1m');
    });
});

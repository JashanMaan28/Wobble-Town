import { describe, expect, it } from 'vitest';
import { CAPSULES, PETS, RARITY, RARITY_ORDER, SECRET, bestPets, multText, oneIn, petMult, rollPet } from './pets';

describe('wobble gum pets', () => {
    it('the chances add up to one, and the secret is 0.01%', () => {
        expect(RARITY_ORDER.reduce((a, k) => a + RARITY[k].p, 0)).toBeCloseTo(1, 9);
        expect(RARITY.secret.p).toBe(0.0001);
        expect(oneIn('secret')).toBe('1 in 10,000');
        expect(oneIn('common')).toBe('60%');
    });

    it('every capsule has one pet of every rarity, and ids are unique', () => {
        for (let t = 0; t < CAPSULES.length; t++) for (const k of RARITY_ORDER) if (k !== 'secret') expect(PETS.filter((p) => p.tier === t && p.rarity === k).length, `${t} ${k}`).toBe(1);
        expect(new Set(PETS.map((p) => p.id)).size).toBe(PETS.length);
    });

    it('rolls land where the chances say', () => {
        expect(rollPet(0, 0)).toBe(SECRET);
        expect(rollPet(2, 0.00009)).toBe(SECRET);
        expect(rollPet(0, 0.0001).rarity).toBe('mythic');
        expect(rollPet(1, 0.0007).rarity).toBe('legendary');
        expect(rollPet(1, 0.39).rarity).toBe('uncommon');
        expect(rollPet(2, 0.41).rarity).toBe('common');
        expect(rollPet(2, 0.999999).tier).toBe(2);
        let s = 7; const n = 200000, got: Record<string, number> = {};
        for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; const r = rollPet(0, s / 4294967296).rarity; got[r] = (got[r] ?? 0) + 1; }
        expect(got.common! / n).toBeCloseTo(0.6, 1);
        expect(got.rare! / n).toBeCloseTo(0.105, 2);
    });

    it('the secret is the best pet, and better capsules give better pets', () => {
        for (const p of PETS) if (p !== SECRET) expect(SECRET.bonus).toBeGreaterThan(p.bonus);
        expect(PETS.find((p) => p.id === 'sheep')!.bonus).toBeGreaterThan(PETS.find((p) => p.id === 'pup')!.bonus);
    });

    it('multiplies coins by the pets taken along', () => {
        expect(petMult([])).toBe(1);
        expect(petMult(['pup', 'cat'])).toBeCloseTo(1.4, 5);
        expect(bestPets({ pup: 2, fox: 1, cat: 1, bunny: 1 })).toEqual(['fox', 'bunny', 'cat']);
        expect(multText(1.4)).toBe('×1.4');
        expect(multText(5001)).toBe('×5001');
        expect(multText(12000)).toBe('×12K');
    });
});

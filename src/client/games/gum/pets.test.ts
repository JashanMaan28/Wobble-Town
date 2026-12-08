import { describe, expect, it } from 'vitest';
import { EGGS, PETS, RARITY, RARITY_ORDER, SECRET, SHINY_BONUS, bestPets, fusable, instBonus, maxPets, multText, oneIn, petCode, petMult, readCode, rollPet, type PetInst } from './pets';

const inv = (...ks: string[]): PetInst[] => ks.map((k, i) => ({ id: i + 1, k: k.replace('*', ''), s: k.endsWith('*') ? 1 : 0 }));

describe('wobble gum pets', () => {
    it('the chances add up to one, and the secret is 0.01%', () => {
        expect(RARITY_ORDER.reduce((a, k) => a + RARITY[k].p, 0)).toBeCloseTo(1, 9);
        expect(RARITY.secret.p).toBe(0.0001);
        expect(oneIn('secret')).toBe('1 in 10,000');
        expect(oneIn('common')).toBe('60%');
    });

    it('every egg has one pet of every rarity, and ids are unique', () => {
        for (let t = 0; t < EGGS.length; t++) for (const k of RARITY_ORDER) if (k !== 'secret') expect(PETS.filter((p) => p.tier === t && p.rarity === k).length, `${t} ${k}`).toBe(1);
        expect(new Set(PETS.map((p) => p.id)).size).toBe(PETS.length);
        expect(PETS.length).toBe(EGGS.length * 6 + 1);
    });

    it('rolls land where the chances say', () => {
        expect(rollPet(0, 0)).toBe(SECRET);
        expect(rollPet(4, 0.00009)).toBe(SECRET);
        expect(rollPet(0, 0.0001).rarity).toBe('mythic');
        expect(rollPet(1, 0.0007).rarity).toBe('legendary');
        expect(rollPet(1, 0.39).rarity).toBe('uncommon');
        expect(rollPet(2, 0.41).rarity).toBe('common');
        expect(rollPet(4, 0.999999).tier).toBe(4);
        let s = 7; const n = 200000, got: Record<string, number> = {};
        for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; const r = rollPet(0, s / 4294967296).rarity; got[r] = (got[r] ?? 0) + 1; }
        expect(got.common! / n).toBeCloseTo(0.6, 1);
        expect(got.rare! / n).toBeCloseTo(0.105, 2);
    });

    it('the secret is the best pet, and later eggs give better pets', () => {
        for (const p of PETS) if (p !== SECRET) expect(SECRET.bonus).toBeGreaterThan(p.bonus * SHINY_BONUS);
        for (let t = 1; t < EGGS.length; t++) {
            expect(EGGS[t]!.price).toBeGreaterThan(EGGS[t - 1]!.price);
            expect(PETS.find((p) => p.tier === t && p.rarity === 'common')!.bonus).toBeGreaterThan(PETS.find((p) => p.tier === t - 1 && p.rarity === 'common')!.bonus);
        }
    });

    it('multiplies coins by the pets taken along; shinies count three times', () => {
        const I = inv('pup', 'cat', 'pup*', 'fox');
        expect(petMult(I, [])).toBe(1);
        expect(petMult(I, [1, 2])).toBeCloseTo(1.4, 5);
        expect(instBonus(I[2]!)).toBeCloseTo(0.3, 5);
        expect(bestPets(I)).toEqual([4, 3, 2]);
        expect(multText(1.4)).toBe('×1.4');
        expect(multText(12000)).toBe('×12K');
    });

    it('five plain pets of a kind can be fused; shinies do not count', () => {
        expect(fusable(inv('pup', 'pup', 'pup', 'pup', 'pup*', 'cat'))).toEqual([]);
        expect(fusable(inv('pup', 'pup', 'pup', 'pup', 'pup', 'cat'))).toEqual(['pup']);
    });

    it('pets travel as codes', () => {
        expect(petCode({ k: 'fox', s: 1 })).toBe('fox*');
        expect(readCode('fox*')).toEqual({ k: 'fox', s: 1 });
        expect(readCode('fox')).toEqual({ k: 'fox', s: 0 });
        expect(readCode('nope')).toBeNull();
        expect(readCode(5)).toBeNull();
    });

    it('storage grows by ten a time, to a limit', () => {
        expect(maxPets(0)).toBe(30);
        expect(maxPets(2)).toBe(50);
        expect(maxPets(99)).toBe(100);
    });
});

import { describe, expect, it } from 'vitest';
import {
    EGGS, LUCK, PETS, RARITY, RARITY_ORDER, SECRET, SECRETS, SHINY_BONUS, bestPets, chances, eggPets, fusable, instBubble, instCoins, maxPets, multText, oneIn, pct, petCode, petMult, petPuff, readCode, rollPet, type PetInst,
} from './pets';

const inv = (...ks: string[]): PetInst[] => ks.map((k, i) => ({ id: i + 1, k: k.replace('*', ''), s: k.endsWith('*') ? 1 : 0 }));

describe('wobble gum pets', () => {
    it('the chances add up to one, with or without luck, and the secret is one in 100,000', () => {
        expect(RARITY_ORDER.reduce((a, k) => a + RARITY[k].p, 0)).toBeCloseTo(1, 9);
        for (const luck of [false, true]) expect(RARITY_ORDER.reduce((a, k) => a + chances(luck)[k], 0)).toBeCloseTo(1, 9);
        expect(oneIn('secret')).toBe('1 in 100,000');
        expect(oneIn('common')).toBe('62%');
        expect(chances(true).legendary).toBeCloseTo(RARITY.legendary.p * LUCK, 9);
        expect(chances(true).uncommon).toBe(RARITY.uncommon.p);
        expect(chances(true).common).toBeLessThan(RARITY.common.p);
        expect(pct(0.388)).toBe('38.8%'); expect(pct(0.0265)).toBe('2.65%'); expect(pct(0.0033)).toBe('0.33%'); expect(pct(0.1)).toBe('10%');
    });

    it('every egg has one pet of every rarity, and ids are unique', () => {
        for (let t = 0; t < EGGS.length; t++) for (const k of RARITY_ORDER) if (k !== 'secret') expect(PETS.filter((p) => p.tier === t && p.rarity === k).length, `${t} ${k}`).toBe(1);
        expect(new Set(PETS.map((p) => p.id)).size).toBe(PETS.length);
        expect(PETS.length).toBe(EGGS.length * 6 + SECRETS.length);
        for (let t = 0; t < EGGS.length; t++) expect(eggPets(t).map((p) => p.rarity)).toEqual(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']);
    });

    it('rolls land where the chances say', () => {
        expect(rollPet(0, 0)).toBe(SECRET);
        expect(rollPet(4, 0.000009)).toBe(SECRET);
        expect(rollPet(6, 0)).toBe(SECRETS[1]);
        expect(rollPet(0, 0.00002).rarity).toBe('mythic');
        expect(rollPet(1, 0.0007).rarity).toBe('legendary');
        expect(rollPet(1, 0.37).rarity).toBe('uncommon');
        expect(rollPet(2, 0.39).rarity).toBe('common');
        // luck makes rare and better likelier
        expect(rollPet(1, 0.004).rarity).toBe('epic');
        expect(rollPet(1, 0.004, true).rarity).toBe('legendary');
        expect(rollPet(4, 0.999999).tier).toBe(4);
        let s = 7; const n = 200000, got: Record<string, number> = {};
        for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; const r = rollPet(0, s / 4294967296).rarity; got[r] = (got[r] ?? 0) + 1; }
        expect(got.common! / n).toBeCloseTo(0.62, 1);
        expect(got.rare! / n).toBeCloseTo(0.1, 2);
    });

    it('the secret is the best pet, and later eggs give better pets', () => {
        for (const S of SECRETS) for (const p of PETS) if (p.world === S.world && p !== S) expect(S.coins).toBeGreaterThan(p.coins * SHINY_BONUS);
        for (let t = 1; t < EGGS.length; t++) {
            expect(EGGS[t]!.zone).toBeGreaterThan(EGGS[t - 1]!.zone);
            expect(EGGS[t]!.scale).toBeGreaterThan(EGGS[t - 1]!.scale);
            expect(PETS.find((p) => p.tier === t && p.rarity === 'common')!.coins).toBeGreaterThan(PETS.find((p) => p.tier === t - 1 && p.rarity === 'common')!.coins);
        }
        // every pet also grows the bubble, by a bit less than it grows the coins
        for (const p of PETS) { expect(p.bubble).toBeGreaterThan(0); expect(p.bubble).toBeLessThan(p.coins); }
    });

    it('multiplies coins by the pets taken along; shinies count three times', () => {
        const I = inv('pup', 'cat', 'pup*', 'fox');
        expect(petMult(I, [])).toBe(1);
        expect(petMult(I, [1, 2])).toBeCloseTo(1.14, 5);
        expect(petPuff(I, [1, 2])).toBeCloseTo(1 + 0.02 + 0.06, 5);
        expect(instCoins(I[2]!)).toBeCloseTo(0.12, 5);
        expect(instBubble(I[2]!)).toBeCloseTo(0.06, 5);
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
        expect(maxPets(99)).toBe(130);
    });
});

import { describe, expect, it } from 'vitest';
import {
    EGGS, FUSE, LUCK, PETS, PREMIUM_PETS, premiumPets, RARITY, RARITY_ORDER, SECRET, SECRETS, SHINY_BONUS, SHINY_CHANCE, TOP_VARIANT, VARIANTS, asVariant, bestPets, chances, eggPets, fusable, instBubble, instCoins, maxPets, multText,
    MAX_LEVEL, addXp, enchantCoinMult, enchantCost, enchantName, levelMult, readEnchant, rollEnchant, xpToNext,
    oneIn, pct, petCode, petMult, petPuff, readCode, rollPet, rollVariant, variantName, variantOdds, type PetInst,
} from './pets';

/** pets from codes: 'pup' plain, 'pup*' shiny, 'pup**' rainbow, 'pup***' cosmic */
const inv = (...ks: string[]): PetInst[] => ks.map((k, i) => ({ id: i + 1, ...readCode(k)! }));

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
        expect(PETS.length).toBe(EGGS.length * 6 + SECRETS.length + PREMIUM_PETS.length);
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
        // (the premium eggs' pets are meant to beat the normal eggs': see below)
        for (const S of SECRETS) for (const p of PETS) if (p.world === S.world && p !== S && !p.premium) expect(S.coins).toBeGreaterThan(p.coins * SHINY_BONUS);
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

    it('five of a kind in one variant fuse into the next; mixed variants do not add up', () => {
        expect(fusable(inv('pup', 'pup', 'pup', 'pup', 'pup*', 'cat'))).toEqual([]);
        expect(fusable(inv('pup', 'pup', 'pup', 'pup', 'pup', 'cat'))).toEqual([{ k: 'pup', s: 0 }]);
        expect(fusable(inv('pup*', 'pup*', 'pup*', 'pup*', 'pup*', 'cat**', 'cat**', 'cat**', 'cat**', 'cat**'))).toEqual([{ k: 'cat', s: 2 }, { k: 'pup', s: 1 }]);
        // past cosmic there are three more that only fusing makes, and divine is the top: five of those fuse into nothing
        expect(fusable(inv('pup***', 'pup***', 'pup***', 'pup***', 'pup***'))).toEqual([{ k: 'pup', s: 3 }]);
        expect(fusable(inv('pup*****', 'pup*****', 'pup*****', 'pup*****', 'pup*****'))).toEqual([{ k: 'pup', s: 5 }]);
        expect(fusable(inv('pup******', 'pup******', 'pup******', 'pup******', 'pup******'))).toEqual([]);
        // levels and enchants don't stop a fuse
        expect(fusable(inv('pup@4', 'pup~c1', 'pup@99~g5', 'pup', 'pup'))).toEqual([{ k: 'pup', s: 0 }]);
        // pets on the trading table are not to hand
        expect(fusable(inv('pup', 'pup', 'pup', 'pup', 'pup'), [3])).toEqual([]);
    });

    it('pets travel as codes, a star for each step of variant', () => {
        expect(petCode({ k: 'fox', s: 1 })).toBe('fox*');
        expect(petCode({ k: 'fox', s: 3 })).toBe('fox***');
        expect(readCode('fox*')).toEqual({ k: 'fox', s: 1 });
        expect(readCode('fox**')).toEqual({ k: 'fox', s: 2 });
        expect(readCode('fox***')).toEqual({ k: 'fox', s: 3 });
        expect(readCode('fox')).toEqual({ k: 'fox', s: 0 });
        expect(readCode('fox******')).toEqual({ k: 'fox', s: 6 });
        expect(readCode('fox*******')).toBeNull();
        // a level and an enchant ride along
        expect(petCode({ k: 'fox', s: 2, lv: 37, e: 'b3' })).toBe('fox**@37~b3');
        expect(petCode({ k: 'fox', s: 0, lv: 0 })).toBe('fox');
        expect(readCode('fox**@37~b3')).toEqual({ k: 'fox', s: 2, lv: 37, e: 'b3' });
        expect(readCode('fox@100')).toEqual({ k: 'fox', s: 0, lv: 100 });
        expect(readCode('fox@101')).toBeNull();
        expect(readCode('fox~q3')).toBeNull();
        expect(readCode('fox~c6')).toBeNull();
        expect(readCode('*fox')).toBeNull();
        expect(readCode('nope')).toBeNull();
        expect(readCode(5)).toBeNull();
        for (const p of PETS) for (const s of [0, 1, 2, 3, 4, 5, 6] as const) expect(readCode(petCode({ k: p.id, s }))).toEqual({ k: p.id, s });
    });

    it('variants: each step far rarer and much stronger than the last', () => {
        expect(SHINY_CHANCE).toBe(0.01); expect(SHINY_BONUS).toBe(3);
        for (let v = 2; v <= TOP_VARIANT; v++) {
            expect(VARIANTS[v]!.p).toBeLessThanOrEqual(VARIANTS[v - 1]!.p / 20);
            expect(VARIANTS[v]!.bonus).toBeGreaterThanOrEqual(VARIANTS[v - 1]!.bonus * 3);
            // fusing up loses a little in total (only three walk with you, so one strong pet is still worth it)
            expect(VARIANTS[v]!.bonus).toBeLessThan(VARIANTS[v - 1]!.bonus * FUSE);
        }
        expect(variantOdds(2)).toBe('1 in 2,500');
        expect(variantOdds(3)).toBe('1 in 100,000');
        expect(variantName(0, 'Gum Pup')).toBe('Gum Pup');
        expect(variantName(3, 'Gum Pup')).toBe('Cosmic Gum Pup');
        expect([asVariant(2), asVariant(4), asVariant(6), asVariant(7), asVariant('3'), asVariant(undefined), asVariant(-1)]).toEqual([2, 4, 6, 0, 0, 0, 0]);
        expect(variantOdds(4)).toBe('fuse only');
        expect(VARIANTS[TOP_VARIANT]!.name).toBe('Divine');
    });

    it('rolls variants where the chances say, the rarest first', () => {
        expect(rollVariant(0)).toBe(3);
        expect(rollVariant(0.000009)).toBe(3);
        expect(rollVariant(0.00002)).toBe(2);
        expect(rollVariant(0.0004)).toBe(2);
        expect(rollVariant(0.005)).toBe(1);
        expect(rollVariant(0.0105)).toBe(0);
        expect(rollVariant(0.99)).toBe(0);
        let s = 11; const n = 400000, got = [0, 0, 0, 0];
        for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; got[rollVariant(s / 4294967296)]!++; }
        expect(got[1]! / n).toBeCloseTo(0.01, 2);
        expect(got[2]! / n).toBeGreaterThan(0.0002); expect(got[2]! / n).toBeLessThan(0.0007);
        // on average a hatch is barely stronger for them: they are prizes, not the pace
        const mean = VARIANTS.reduce((a, v) => a + v.p * (v.bonus - 1), 1);
        expect(mean).toBeLessThan(1.03);
    });

    it('a variant multiplies everything its kind gives, and the best pets are picked by it', () => {
        const I = inv('fox', 'fox*', 'fox**', 'fox***', 'unicorn');
        [0.55, 1.65, 5.5, 22, 3].forEach((v, i) => expect(instCoins(I[i]!)).toBeCloseTo(v, 5));
        expect(instBubble(I[3]!)).toBeCloseTo(instBubble(I[0]!) * 40, 5);
        expect(bestPets(I)).toEqual([4, 3, 5]);
        expect(petMult(I, [4])).toBeCloseTo(23, 5);
    });

    it('storage grows by ten a time, to a limit', () => {
        expect(maxPets(0)).toBe(30);
        expect(maxPets(2)).toBe(50);
        expect(maxPets(99)).toBe(180);
    });

    describe('premium eggs', () => {
        const best = (world: number, rarity: string, premium: boolean): number => Math.max(...PETS.filter((p) => p.world === world && p.rarity === rarity && !!p.premium === premium).map((p) => p.coins));
        it('each has one pet of every rarity from uncommon up, with new ids', () => {
            for (const egg of ['cyber1', 'cyber2']) expect(premiumPets(egg).map((p) => p.rarity)).toEqual(['uncommon', 'rare', 'epic', 'legendary', 'mythic', 'secret']);
        });
        it('beat the best normal pet of the same rarity in their world, by a little', () => {
            for (const w of [1, 2]) for (const r of ['uncommon', 'rare', 'epic', 'legendary', 'mythic']) {
                const n = best(w, r, false), p = best(w, r, true);
                expect(p, `world ${w} ${r}`).toBeGreaterThan(n);
                expect(p, `world ${w} ${r}`).toBeLessThan(n * 1.5);
            }
        });
        it('their secrets are the best pets of Worlds 1 and 2: World 2\'s first, then World 1\'s', () => {
            const [w1, w2] = [premiumPets('cyber1').at(-1)!, premiumPets('cyber2').at(-1)!], old = PETS.filter((p) => p.world < 3);
            for (const p of old) if (p !== w2) expect(w2.coins, p.id).toBeGreaterThan(p.coins);
            for (const p of old) if (p !== w1 && p !== w2) expect(w1.coins, p.id).toBeGreaterThan(p.coins);
            for (const p of [w1, w2]) expect(p.bubble).toBeLessThan(p.coins);
        });
        it('the shared tables agree with these', () => {
            expect(VARIANTS.slice(1).filter((v) => v.p).map((v) => v.p)).toEqual([1 / 100, 1 / 2500, 1 / 100000]);
        });
    });

    describe('levels and enchants', () => {
        it('pets level from 0 to 100, each level a little more to learn, about 120 thousand puffs in all', () => {
            let all = 0;
            for (let lv = 0; lv < MAX_LEVEL; lv++) { expect(xpToNext(lv + 1)).toBeGreaterThan(xpToNext(lv)); all += xpToNext(lv); }
            expect(all).toBeGreaterThan(90000); expect(all).toBeLessThan(160000);
            expect(levelMult(0)).toBe(1); expect(levelMult(MAX_LEVEL)).toBeCloseTo(3, 5);
        });
        it('xp goes into levels, and stops at the top', () => {
            const p: PetInst = { id: 1, k: 'pup', s: 0 };
            expect(addXp(p, xpToNext(0) - 1)).toBe(0); expect(p.lv ?? 0).toBe(0);
            expect(addXp(p, 1)).toBe(1); expect(p.lv).toBe(1); expect(p.xp ?? 0).toBe(0);
            addXp(p, 1e9);
            expect(p.lv).toBe(MAX_LEVEL); expect(p.xp ?? 0).toBe(0);
            expect(addXp(p, 50)).toBe(0);
        });
        it('a level and an enchant make a pet stronger, by what they say', () => {
            const plain = inv('fox')[0]!, lv50: PetInst = { ...plain, lv: 50 }, ench: PetInst = { ...plain, e: 'c3' };
            expect(instCoins(lv50)).toBeCloseTo(instCoins(plain) * levelMult(50), 5);
            expect(instCoins(ench)).toBeCloseTo(instCoins(plain) * enchantCoinMult(3), 5);
            expect(instBubble(ench)).toBeCloseTo(instBubble(plain), 5);
            expect(enchantName('b2')).toBe('Big Lungs II'); expect(enchantName(undefined)).toBe('');
            expect(readEnchant('x5')).toEqual({ kind: 'x', tier: 5 });
            expect(readEnchant('x6')).toBeNull(); expect(readEnchant('c0')).toBeNull(); expect(readEnchant(3)).toBeNull();
        });
        it('enchant rolls land on every kind and tier, the top tiers rarely, and cost more for later worlds', () => {
            const tiers = [0, 0, 0, 0, 0, 0], kinds = new Set<string>();
            let s = 3;
            const r = (): number => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
            for (let i = 0; i < 100000; i++) { const e = readEnchant(rollEnchant(r(), r()))!; tiers[e.tier]!++; kinds.add(e.kind); }
            expect(kinds.size).toBe(4);
            for (let t = 2; t <= 5; t++) expect(tiers[t]!).toBeLessThan(tiers[t - 1]!);
            expect(tiers[5]! / 100000).toBeLessThan(0.05); expect(tiers[5]!).toBeGreaterThan(0);
            expect(enchantCost('pup')).toBeLessThan(enchantCost(PETS.find((p) => p.world === 2)!.id));
            expect(enchantCost(PETS.find((p) => p.world === 2)!.id)).toBeLessThan(enchantCost(PETS.find((p) => p.world === 3)!.id));
        });
    });
});

import { describe, expect, it } from 'vitest';
import { AURA, AURAS, RAREST_FIRST, TIERS, TIER_ORDER, oddsText, shortOdds, showsInTown, tierOf } from './auras';
import { BIOMES, BIOME_IDS, nativeOk, pickBiome } from './biomes';
import { CHARMS, MAX_POTION_MS, POTIONS, boostsOf, isBonusRoll, rollMs } from './boosts';
import { DROPS, FINDABLE, FIND_MAX_PRICE, rollDrop } from './drops';
import { addPotions, canCraft, craft, drink, equip, fixState, newState, pickAura, rollOnce } from './roll';
import { SHOP } from '../shop';

/** a seeded random source, so the tests come out the same every time */
function seeded(seed: number): () => number {
    return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('the aura table', () => {
    it('has unique ids and names, sensible odds and a tier for each', () => {
        expect(AURA.size).toBe(AURAS.length);
        expect(new Set(AURAS.map((a) => a.name)).size).toBe(AURAS.length);
        for (const a of AURAS) {
            expect(a.n).toBeGreaterThanOrEqual(2);
            expect(a.tier).toBe(tierOf(a.n));
            expect(a.col).toMatch(/^#[0-9a-f]{6}$/i);
            expect(a.col2).toMatch(/^#[0-9a-f]{6}$/i);
            if (a.biome) expect(BIOME_IDS).toContain(a.biome);
        }
        // every tier has at least one aura
        for (const t of TIER_ORDER) expect(AURAS.some((a) => a.tier === t)).toBe(true);
        expect(RAREST_FIRST[0]!.n).toBeGreaterThanOrEqual(RAREST_FIRST[1]!.n);
    });
    it('puts tiers at powers of ten, and only rare and up show in town', () => {
        expect(tierOf(999)).toBe('uncommon');
        expect(tierOf(1000)).toBe('rare');
        expect(tierOf(250_000_000)).toBe('divine');
        expect(tierOf(7_777_777_777)).toBe('impossible');
        expect(AURAS.filter((a) => a.tier === 'impossible').length).toBeGreaterThanOrEqual(3);
        expect(showsInTown('fizz')).toBe(false);
        expect(showsInTown('thunderclap')).toBe(false);
        expect(showsInTown('lighthouse')).toBe(true);
        expect(showsInTown('nope')).toBe(false);
        expect(TIERS.rare.cut).toBeGreaterThan(TIERS.uncommon.cut);
    });
    it('writes odds for people', () => {
        expect(oddsText(12500)).toBe('1 in 12,500');
        expect(shortOdds(12500)).toBe('12.5K');
        expect(shortOdds(1_250_000)).toBe('1.25M');
        expect(shortOdds(250_000_000)).toBe('250M');
        expect(shortOdds(777)).toBe('777');
    });
});

describe('picking an aura', () => {
    it('gives rare auras at about their odds, rarest first', () => {
        const rng = seeded(7), N = 400_000, got = new Map<string, number>();
        for (let i = 0; i < N; i++) { const a = pickAura(1, 'calm', rng).id; got.set(a, (got.get(a) ?? 0) + 1); }
        // 1 in 1,024 over 400,000 rolls: about 390
        const lh = got.get('lighthouse') ?? 0;
        expect(lh).toBeGreaterThan(300);
        expect(lh).toBeLessThan(480);
        // Clover is 1 in 32, give or take what rarer auras took first
        const cl = (got.get('clover') ?? 0) / N;
        expect(cl).toBeGreaterThan(1 / 32 * 0.85);
        expect(cl).toBeLessThan(1 / 32 * 1.05);
        // no biome aura in calm weather
        for (const id of got.keys()) expect(AURA.get(id)!.biome).toBeUndefined();
    });
    it('lets luck push the commonest auras out of the way', () => {
        const rng = seeded(11);
        for (let i = 0; i < 5000; i++) {
            const a = pickAura(10, 'calm', rng);
            expect(a.n).toBeGreaterThanOrEqual(8);   // Fizz (2), Pebble (4) and Seafoam (6) are gone at luck 10; Jelly (8) is the fallback
        }
        // endless luck gives the rarest aura that can be rolled in that weather
        expect(pickAura(1e13, 'calm', rng).id).toBe('wobbleverse');
        expect(pickAura(1e13, 'rift', rng).id).toBe('tear');
        expect(pickAura(1e13, 'starfall', rng).id).toBe('wobbleverse');
    });
    it('only rolls biome auras in their biome, and all of them in The Big Wobble', () => {
        const rng = seeded(3), seen = new Set<string>();
        for (let i = 0; i < 200_000; i++) { const a = pickAura(50, 'shower', rng); if (a.biome) seen.add(a.biome); }
        expect([...seen]).toEqual(['shower']);
        expect(nativeOk('snowfall', 'rift')).toBe(true);
        expect(nativeOk('snowfall', 'calm')).toBe(false);
        expect(nativeOk(undefined, 'calm')).toBe(true);
    });
});

describe('a roll', () => {
    it('counts the aura, makes every 7th a bonus roll and remembers the best', () => {
        const s = newState(), rng = seeded(5);
        for (let i = 0; i < 6; i++) expect(rollOnce(s, 'calm', 0, rng, null).bonus).toBeUndefined();
        const r = rollOnce(s, 'calm', 0, rng, null);
        expect(r).toMatchObject({ k: 7, bonus: true, luck: 1.7 });
        expect(s.rolls).toBe(7);
        expect(Object.values(s.a).reduce((x, y) => x + y, 0)).toBe(7);
        expect(AURA.has(s.best)).toBe(true);
        expect(isBonusRoll(14)).toBe(true);
        expect(isBonusRoll(15)).toBe(false);
    });
    it('marks the first of an aura, and multiplies luck by the biome and a Starburst once', () => {
        const s = newState(), rng = () => 0.999999;
        s.fx.star = 1;
        const r = rollOnce(s, 'starfall', 0, rng, null);
        expect(r.star).toBe(true);
        expect(r.luck).toBe(POTIONS.starburst.once! * BIOMES.starfall.luck);
        expect(r.first).toBe(true);
        expect(s.fx.star).toBeUndefined();
        // the same luck lands on the same aura again: not a first any more
        s.fx.star = 1;
        expect(rollOnce(s, 'starfall', 0, rng, null)).toMatchObject({ a: r.a, star: true });
        expect(s.a[r.a]).toBe(2);
        s.fx.star = 1;
        expect(rollOnce(s, 'starfall', 0, rng, null).first).toBeUndefined();
    });
    it('hands the luck to the drop check and keeps what dropped', () => {
        const s = newState();
        let asked = 0;
        const r = rollOnce(s, 'calm', 0, seeded(1), (luck) => { asked = luck; return 'rng_halo'; });
        expect(asked).toBe(1);
        expect(r.drop).toBe('rng_halo');
        // a Starburst lifts the aura's luck, not the drop's
        s.fx.star = 1;
        const r2 = rollOnce(s, 'starfall', 0, seeded(2), (luck) => { asked = luck; return null; });
        expect(r2.luck).toBe(POTIONS.starburst.once! * BIOMES.starfall.luck);
        expect(asked).toBe(BIOMES.starfall.luck);
    });
    it('gives a free Clover Tonic every 500th roll', () => {
        const s = newState(), rng = seeded(3);
        s.rolls = 498;
        expect(rollOnce(s, 'calm', 0, rng, null).gift).toBeUndefined();
        expect(rollOnce(s, 'calm', 0, rng, null).gift).toBe('lucky');
        expect(s.p.lucky).toBe(1);
    });
});

describe('potions, charms and equipping', () => {
    it('stacks a timed potion by time, up to an hour, and a Starburst one at a time', () => {
        const s = newState(), t = 1_000_000;
        expect(addPotions(s, 'lucky', 10)).toBe(true);
        expect(addPotions(s, 'lucky', 95)).toBe(false);
        expect(drink(s, 'lucky', t)).toBe('');
        expect(s.fx.lucky).toBe(t + POTIONS.lucky.ms!);
        for (let i = 0; i < 5; i++) expect(drink(s, 'lucky', t)).toBe('');
        expect(s.fx.lucky).toBe(t + MAX_POTION_MS);
        expect(drink(s, 'lucky', t)).toMatch(/as long as it can/);
        expect(s.p.lucky).toBe(4);
        expect(boostsOf(s.fx, [], t).luck).toBe(1.5);
        expect(boostsOf(s.fx, [], t + MAX_POTION_MS).luck).toBe(1);
        expect(drink(s, 'starburst', t)).toMatch(/none/);
        addPotions(s, 'starburst', 2);
        expect(drink(s, 'starburst', t)).toBe('');
        expect(drink(s, 'starburst', t)).toMatch(/already waiting/);
    });
    it('makes charms from spare auras, in order, and keeps the worn one', () => {
        const s = newState();
        expect(canCraft(s, 'star')).toMatch(/Clover Charm first/);
        Object.assign(s.a, { clover: 25, sherbet: 10, cinder: 3 });
        s.eq = 'cinder';
        expect(canCraft(s, 'clover')).toMatch(/3 Cinder/);
        s.a.cinder = 4;
        expect(craft(s, 'clover')).toBe('');
        expect(s.a).toMatchObject({ clover: 0, sherbet: 0, cinder: 1 });
        expect(s.ch).toEqual(['clover']);
        expect(craft(s, 'clover')).toMatch(/already/);
        expect(boostsOf({}, s.ch, 0).luck).toBeCloseTo(1.1);
        // every charm's auras exist
        for (const c of CHARMS) for (const id of Object.keys(c.need)) expect(AURA.has(id)).toBe(true);
    });
    it('only wears auras it has', () => {
        const s = newState();
        expect(equip(s, 'fizz')).toMatch(/don't have/);
        s.a.fizz = 1;
        expect(equip(s, 'fizz')).toBe('');
        expect(s.eq).toBe('fizz');
        expect(equip(s, '')).toBe('');
        expect(equip(s, 'nothing')).toMatch(/no such/);
    });
    it('rolls faster with speed, never below the floor', () => {
        expect(rollMs(1)).toBe(2200);
        expect(rollMs(1.3)).toBeLessThan(2200);
        expect(rollMs(100)).toBe(900);
    });
});

describe('fixState', () => {
    it('keeps what is valid and drops the rest', () => {
        const s = fixState({ rolls: 12.7, a: { fizz: 3, bogus: 9, jelly: -2 }, eq: 'jelly', p: { lucky: 2, wine: 4 }, fx: { haste: 99, star: 'x' }, ch: ['clover', 'clover', 'nah'], best: 'fizz' });
        expect(s).toEqual({ rolls: 12, a: { fizz: 3, jelly: 0 }, eq: '', p: { lucky: 2 }, fx: { haste: 99 }, ch: ['clover'], best: 'fizz' });
        const t = fixState({ fx: { star: 40, toString: 5 }, p: { constructor: 3 } });
        expect(t.fx).toEqual({ star: 1 });
        expect(t.p).toEqual({});
        expect(fixState(null)).toEqual(newState());
        expect(fixState('junk')).toEqual(newState());
    });
});

describe('drops', () => {
    it('are all real items that are never sold', () => {
        for (const d of DROPS) expect(SHOP.get(d.id)?.drop).toBe(true);
        for (const i of FINDABLE) expect(i.drop).toBeUndefined();
        expect(FINDABLE.some((i) => i.slot === 'gumpass')).toBe(false);
    });
    it('give the rarest exclusive not owned yet, then a Lucky Find, and mostly nothing', () => {
        expect(rollDrop(1, () => false, () => 0)).toBe('rng_starchild');
        expect(rollDrop(1, (id) => id === 'rng_starchild', () => 0)).toBe('rng_golden');
        const ownAllDrops = (id: string) => DROPS.some((d) => d.id === id);
        const found = rollDrop(1, ownAllDrops, () => 0);
        expect(found && FINDABLE.some((i) => i.id === found)).toBeTruthy();
        expect(rollDrop(1, () => true, () => 0)).toBeNull();
        expect(rollDrop(1, () => false, () => 0.5)).toBeNull();
    });
    it('checks every exclusive at its advertised threshold and only in its weather', () => {
        expect(DROPS.map(drop => drop.id).sort()).toEqual([...SHOP.values()].filter(item => item.drop).map(item => item.id).sort());
        expect(DROPS.map(drop => drop.n)).toEqual(DROPS.map(drop => drop.n).sort((left, right) => right - left));
        expect(DROPS.filter(drop => drop.biome)).toHaveLength(5);
        for (const drop of DROPS) {
            const ownsOthers = (id: string) => id !== drop.id;
            for (const weather of BIOME_IDS) {
                const eligible = !drop.biome || drop.biome === weather;
                expect(rollDrop(1, ownsOthers, () => 0.999 / drop.n, weather)).toBe(eligible ? drop.id : null);
                expect(rollDrop(1, ownsOthers, () => 1 / drop.n, weather)).toBeNull();
                expect(rollDrop(4, ownsOthers, () => 1.99 / drop.n, weather)).toBe(eligible ? drop.id : null);
            }
        }
    });
    it('only finds cheaper shop items', () => {
        expect(FINDABLE.length).toBeGreaterThan(5);
        for (const i of FINDABLE) expect(i.price).toBeLessThanOrEqual(FIND_MAX_PRICE);
    });
});

describe('biomes', () => {
    it('come up by weight, mostly calm', () => {
        const rng = seeded(2), got: Record<string, number> = {};
        for (let i = 0; i < 100_000; i++) { const b = pickBiome(rng); got[b] = (got[b] ?? 0) + 1; }
        expect(got.calm! / 100_000).toBeGreaterThan(0.48);
        expect(got.calm! / 100_000).toBeLessThan(0.56);
        expect(got.rift!).toBeGreaterThan(500);
        expect(got.rift!).toBeLessThan(1500);
        for (const id of BIOME_IDS) expect(BIOMES[id].luck).toBeGreaterThanOrEqual(1);
    });
});

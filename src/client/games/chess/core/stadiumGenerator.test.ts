import { describe, expect, it } from 'vitest';
import { Coord } from './board/coord';
import { CoordSet } from './board/coordCollections';
import { Perk } from './board/perk';
import type { Stadium } from './board/stadium';
import { StadiumGenerator } from './board/stadiumGenerator';
import { Side } from './side';

describe('StadiumGeneratorTests', () => {
    const seeds = Array.from({ length: 300 }, (_, i) => i * 7919 - 1000);
    const stadiums = new Map(seeds.map((s) => [s, StadiumGenerator.generate(s)]));
    const gen = (seed: number): Stadium => stadiums.get(seed)!;

    const all = (s: Stadium): Coord[] => {
        const out: Coord[] = [];
        for (let x = 0; x < s.width; x++) for (let y = 0; y < s.height; y++) out.push(new Coord(x, y));
        return out;
    };
    const mirror = (s: Stadium, c: Coord): Coord => new Coord(s.width - 1 - c.x, s.height - 1 - c.y);
    const sorted = (cs: Iterable<Coord>): Coord[] => [...cs].sort((a, b) => a.x - b.x || a.y - b.y);

    it('SameSeedSameStadium', () => {
        const a = StadiumGenerator.generate(42);
        const b = StadiumGenerator.generate(42);
        expect([a.width, a.height]).toEqual([b.width, b.height]);
        expect(a.voids.setEquals(b.voids)).toBe(true);
        expect(a.obstacles.setEquals(b.obstacles)).toBe(true);
        expect([...a.perks].sort(([p], [q]) => p.x - q.x || p.y - q.y)).toEqual([...b.perks].sort(([p], [q]) => p.x - q.x || p.y - q.y));
    });

    it('SeedsProduceVariety', () =>
        expect(new Set(seeds.map((s) => sorted(gen(s).obstacles).join(';'))).size).toBeGreaterThan(100));

    it('EveryLayoutIsRotationallySymmetric', () => {
        for (const seed of seeds) {
            const s = gen(seed);
            for (const c of s.voids) expect(s.voids.has(mirror(s, c))).toBe(true);
            for (const c of s.obstacles) expect(s.obstacles.has(mirror(s, c))).toBe(true);
            for (const [c, perk] of s.perks) expect(s.perks.get(mirror(s, c))).toBe(perk);
        }
    });

    it('PlacementZonesStayClearAndFeaturesHaveASide', () => {
        for (const seed of seeds) {
            const s = gen(seed);
            const featured = [...s.voids, ...s.obstacles, ...s.perks.keys()];
            for (const c of featured) {
                expect(c.y).toBeGreaterThanOrEqual(s.zoneDepth);
                expect(c.y).toBeLessThanOrEqual(s.height - s.zoneDepth - 1);
            }
            for (const c of s.perks.keys()) expect(c.y).not.toBe(mirror(s, c).y); // never on the middle row
            expect(s.zone(Side.White).length).toBe(s.width * s.zoneDepth);
        }
    });

    it('OpenTilesAreAllConnected', () => {
        for (const seed of seeds) {
            const s = gen(seed);
            const open = new CoordSet(all(s).filter((c) => s.isOpen(c)));
            const first = open.toArray()[0]!;
            const seen = new CoordSet([first]);
            const queue = [first];
            for (let i = 0; i < queue.length; i++) {
                const c = queue[i]!;
                for (const n of [new Coord(c.x + 1, c.y), new Coord(c.x - 1, c.y), new Coord(c.x, c.y + 1), new Coord(c.x, c.y - 1)])
                    if (open.has(n) && seen.add(n)) queue.push(n);
            }
            expect(seen.size).toBe(open.size);
        }
    });

    it('VoidsAreShapesNotScatteredHoles', () => {
        for (const seed of seeds) {
            const s = gen(seed);
            for (const c of s.voids) expect(s.voids.toArray().some((v) => Math.abs(v.x - c.x) + Math.abs(v.y - c.y) === 1)).toBe(true);
            expect(s.voids.size, `seed ${seed}: ${s.voids.size} voids`).toBeLessThanOrEqual(Math.trunc(s.width * s.height / 8));
        }
    });

    it('GeneratesAllFeatureKindsAcrossSeeds', () => {
        const list = seeds.map(gen);
        expect(list.some((s) => s.voids.size > 0)).toBe(true);
        expect(list.some((s) => s.voids.size === 0)).toBe(true);
        for (const s of list) expect(s.perks.size).toBeGreaterThan(0);
        expect(list.some((s) => [...s.perks.values()].includes(Perk.ManaShrine))).toBe(true);
        expect(list.some((s) => [...s.perks.values()].includes(Perk.HealingSpring))).toBe(true);
        const sizes = [...new Set(list.map((s) => s.width))].sort((a, b) => a - b);
        expect(sizes).toEqual(Array.from({ length: StadiumGenerator.maxSize - StadiumGenerator.minSize + 1 }, (_, i) => StadiumGenerator.minSize + i));
    });

    it('ExtraPerksJoinTheMixAndDefaultsNeverIncludeThem', () => {
        expect(seeds.some((seed) => [...gen(seed).perks.values()].includes(Perk.Heartwood))).toBe(false);
        expect(seeds.some((seed) => [...StadiumGenerator.generate(seed, [Perk.Heartwood]).perks.values()].includes(Perk.Heartwood))).toBe(true);
    });
});

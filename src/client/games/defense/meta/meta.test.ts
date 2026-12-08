import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { UNITS, WORLDS } from '../content/index';
import { FEAT_GEMS } from '../content/feats';
import { MASTERY_GEMS } from '../content/mastery';
import { DAILY, WEEKLY } from '../content/quests';
import { actOpen, challengesOpen, infiniteOpen } from './progress';
import { applyMatch, FIRST_CLEAR, type MatchSummary } from './rewards';
import { challenges, featured, hotUnits } from './rotation';
import { newSave, readSave, writeSave, START_GEMS } from './save';
import { PITY_LEGENDARY, PITY_MYTHIC, summon, TEN_COST } from './summon';
import { addXp, awaken, AWAKEN_GOLD, AWAKEN_MATS, bonusesOf, loadoutOf, rerollTrait, setTeam, xpToNext } from './units';

const NOW = Date.UTC(2026, 11, 7, 12);
const rand = (seed = 1) => { const r = new Rng(seed); return () => r.next(); };

describe('save', () => {
    it('starts with the starters on the team and one 10-pull of gems', () => {
        const s = newSave();
        expect(Object.keys(s.units).sort()).toEqual(['aya', 'bo', 'kenji']);
        expect(s.team.slice(0, 3)).toEqual(['kenji', 'aya', 'bo']);
        expect(s.gems).toBe(START_GEMS);
    });

    it('round-trips, and turns junk into a valid save', () => {
        const s = newSave();
        s.gems = 1234; s.units.zero = { ...s.units.kenji!, lv: 30 };
        expect(readSave(writeSave(s))).toEqual(s);
        for (const junk of [null, '', '{', '[]', '{"gems":-5,"units":{"nobody":{}},"team":["zero","kenji","kenji"]}']) {
            const r = readSave(junk);
            expect(r.gems).toBeGreaterThanOrEqual(0);
            expect(r.units.kenji).toBeDefined();
            expect(r.units.nobody).toBeUndefined();
            expect(new Set(r.team.filter(Boolean)).size).toBe(r.team.filter(Boolean).length);
        }
    });

    it('stays well under the account save limit with everything owned', () => {
        const s = newSave();
        for (const id of UNITS.keys()) s.units[id] = { ...s.units.kenji!, lv: 50, xp: 9999, td: 99999, st: 5, tr: 'loneStar' };
        for (const w of WORLDS) for (const a of w.acts) { s.clears[a.id] = 3; s.feats[a.id] = 7; s.heat[a.id] = 4; }
        expect(writeSave(s).length).toBeLessThan(8000);
    });
});

describe('summon', () => {
    it('costs gems and gives an Epic or better in every 10-pull', () => {
        for (let seed = 1; seed < 40; seed++) {
            const s = newSave(); s.gems = TEN_COST;
            const pulls = summon(s, 10, NOW, rand(seed))!;
            expect(pulls.length).toBe(10);
            expect(pulls.some((p) => p.rarity !== 'rare')).toBe(true);
            expect(s.gems).toBe(0);
        }
        expect(summon(newSave(), 10, NOW, rand())).not.toBeNull();
        const poor = newSave(); poor.gems = 10;
        expect(summon(poor, 1, NOW, rand())).toBeNull();
    });

    it('guarantees a Legendary by 60 pulls and a Mythic by 200', () => {
        const s = newSave(); s.gems = 1e7;
        const always = () => 0.999; // the worst luck there is
        let sinceLeg = 0, sinceMyth = 0;
        for (let i = 0; i < 600; i++) {
            const [p] = summon(s, 1, NOW, always)!;
            sinceLeg = p!.rarity === 'legendary' || p!.rarity === 'mythic' ? 0 : sinceLeg + 1;
            sinceMyth = p!.rarity === 'mythic' ? 0 : sinceMyth + 1;
            expect(sinceLeg).toBeLessThan(PITY_LEGENDARY);
            expect(sinceMyth).toBeLessThan(PITY_MYTHIC);
        }
    });

    it('turns duplicates into stars, then Echoes', () => {
        const s = newSave(); s.gems = 1e6;
        for (let i = 0; i < 100; i++) summon(s, 10, NOW, rand(i));
        expect(s.units.kenji!.st).toBe(5);
        expect(s.echoes).toBeGreaterThan(0);
    });

    it('rates come out about right over many pulls', () => {
        const s = newSave(); s.gems = 1e8;
        const count: Record<string, number> = {};
        const r = rand(9);
        for (let i = 0; i < 20000; i++) for (const p of summon(s, 1, NOW, r)!) count[p.rarity] = (count[p.rarity] ?? 0) + 1;
        expect(count.rare! / 20000).toBeGreaterThan(0.68);
        expect(count.epic! / 20000).toBeGreaterThan(0.21);
        expect((count.legendary ?? 0) / 20000).toBeGreaterThan(0.03);
    });
});

describe('units', () => {
    it('levels up with XP and reads bonuses from trait and mastery', () => {
        const s = newSave(), u = s.units.kenji!;
        addXp(u, xpToNext(1) + xpToNext(2));
        expect(u.lv).toBe(3);
        u.tr = 'keen3'; u.td = 99999; u.pk = [0, 0, 0];
        expect(bonusesOf(u).damage).toBeCloseTo(0.12 + 0.06 + 0.08);
        expect(loadoutOf(s)[0]!.level).toBe(3);
    });

    it('rerolls traits with crystals and gold', () => {
        const s = newSave();
        expect(rerollTrait(s, 'kenji', rand())).toBeNull();
        s.crystals = 1; s.gold = 500;
        expect(rerollTrait(s, 'kenji', rand())).not.toBeNull();
        expect(s.crystals).toBe(0);
    });

    it('awakens only Rares at 5 stars and level 40 with materials', () => {
        const s = newSave(); s.gold = AWAKEN_GOLD; s.mats.petal = AWAKEN_MATS;
        expect(awaken(s, 'kenji')).toBe(false);
        s.units.kenji!.st = 5; s.units.kenji!.lv = 40;
        expect(awaken(s, 'kenji')).toBe(true);
        expect(loadoutOf(s)[0]!.awakened).toBe(true);
        s.units.rei = { ...s.units.kenji!, aw: false };
        expect(awaken(s, 'rei')).toBe(false);
    });

    it('swaps team slots', () => {
        const s = newSave();
        setTeam(s, 0, 'bo');
        expect(s.team.slice(0, 3)).toEqual(['bo', 'aya', 'kenji']);
    });
});

describe('progress and rewards', () => {
    const summary = (act: string, won: boolean, extra: Partial<MatchSummary> = {}): MatchSummary => ({
        mode: 'story', world: act.split('-')[0]!, act, hard: false, curses: [], challenge: null, me: 'me', waves: 10, players: 1,
        team: ['kenji', 'aya', 'bo'], now: NOW,
        report: { won, waves: 10, leaks: 0, kills: 100, bossKills: 0, skips: 0, seconds: 400, effects: {}, players: { me: { units: ['kenji', 'aya'], maxPlaced: 6, farms: 0, kills: 80, takedowns: { kenji: 200 } } } },
        ...extra,
    });

    it('opens acts in order', () => {
        const s = newSave();
        expect(actOpen(s, 'blossom-1', false)).toBe(true);
        expect(actOpen(s, 'blossom-2', false)).toBe(false);
        expect(actOpen(s, 'blossom-1', true)).toBe(false);
        applyMatch(s, summary('blossom-1', true));
        expect(actOpen(s, 'blossom-2', false)).toBe(true);
        expect(actOpen(s, 'blossom-1', true)).toBe(true);
        expect(challengesOpen(s)).toBe(false);
        expect(infiniteOpen(s, 'blossom')).toBe(false);
        expect(actOpen(s, 'neon-1', false)).toBe(false);
    });

    it('pays first clears once, feats once each, and mastery tier 1 once', () => {
        const s = newSave(), g0 = s.gems;
        const r = applyMatch(s, summary('blossom-1', true));
        // blossom-1 feats: no leaks, only Rares, at most 2 units: all three here
        expect(r.feats.length).toBe(3);
        const questGems = [...DAILY, ...WEEKLY].filter((q) => r.quests.includes(q.text)).reduce((a, q) => a + q.gems, 0);
        expect(r.gems).toBe(FIRST_CLEAR.normal + 3 * FEAT_GEMS + MASTERY_GEMS + questGems);
        expect(s.gems - g0).toBe(r.gems);
        const again = applyMatch(s, summary('blossom-1', true));
        expect(again.firstClear).toBe(false);
        expect(again.feats.length).toBe(0);
        expect(again.gems).toBe([...DAILY, ...WEEKLY].filter((q) => again.quests.includes(q.text)).reduce((a, q) => a + q.gems, 0));
        expect(again.gold).toBeGreaterThan(0);
    });

    it('a loss still pays gold and XP but no clears', () => {
        const s = newSave();
        const r = applyMatch(s, summary('blossom-1', false));
        expect(r.gold).toBeGreaterThan(0);
        expect(s.clears['blossom-1']).toBeUndefined();
    });

    it('the one-time gem budget is in the planned range', () => {
        let total = 0;
        for (const w of WORLDS) for (const a of w.acts) total += FIRST_CLEAR.normal + FIRST_CLEAR.hard + a.feats.length * FEAT_GEMS;
        total += UNITS.size * MASTERY_GEMS;
        expect(total).toBeGreaterThan(4000);
        expect(total).toBeLessThan(5500);
    });

    it('rotations are the same for everyone at the same time', () => {
        expect(featured(NOW)).toEqual(featured(NOW + 1000));
        expect(challenges(NOW).length).toBe(WORLDS.length);
        expect(hotUnits(NOW).length).toBe(3);
        expect(new Set(hotUnits(NOW)).size).toBe(3);
    });
});

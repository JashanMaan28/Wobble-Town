import { describe, expect, it } from 'vitest';
import type { EnemyTrait, UnitDef } from '../core/defs';
import { PATH_CLEAR } from '../core/placement';
import { Path } from '../core/path';
import { ALL_VARS, MECHANICS } from '../core/mechanics/index';
import { BUDGET_SLACK, payback, power } from '../sim/power';
import { featOf } from './feats';
import { CATALOG, ENEMIES, UNITS, WORLDS, unitsOf } from './index';
import { CHALLENGES, CURSES, MODIFIERS } from './modifiers';
import { TRAITS } from './traits';

const units = [...UNITS.values()];

describe('units', () => {
    it('has the 15 launch units, 5 / 5 / 3 / 2 by rarity', () => {
        expect(units.length).toBeGreaterThanOrEqual(15);
        expect(unitsOf('rare').length).toBeGreaterThanOrEqual(5);
        expect(unitsOf('epic').length).toBeGreaterThanOrEqual(5);
        expect(unitsOf('legendary').length).toBeGreaterThanOrEqual(3);
        expect(unitsOf('mythic').length).toBeGreaterThanOrEqual(2);
    });

    it.each(units.map((u) => [u.id, u] as const))('%s has 7 levels with rising upgrade costs', (_id, u) => {
        expect(u.levels.length).toBe(7);
        for (let i = 2; i < u.levels.length; i++) expect(u.levels[i]!.cost).toBeGreaterThan(u.levels[i - 1]!.cost);
        expect(u.levels[0]!.damage).toBeDefined();
        expect(u.cap).toBeGreaterThanOrEqual(1);
    });

    it('awakenings use a material a world drops', () => {
        const mats = new Set(WORLDS.map((w) => w.material.id));
        for (const u of units) if (u.awaken) expect(mats.has(u.awaken.mat), u.id).toBe(true);
    });

    it('mechanics have unique keys and never share a var name', () => {
        expect(new Set(MECHANICS.map((m) => m.key)).size).toBe(MECHANICS.length);
        const seen = new Map<string, string>();
        for (const m of MECHANICS) for (const v of Object.keys(m.vars ?? {})) {
            expect(seen.get(v), `${m.key}.${v} is also ${seen.get(v)}'s`).toBeUndefined();
            seen.set(v, m.key);
        }
        expect(ALL_VARS.size).toBe(seen.size);
    });

    it.each(units.filter((u) => !u.kind || u.kind === 'damage' || u.kind === 'stash').map((u) => [u.id, u] as const))('%s is within its power budget', (_id, u: UnitDef) => {
        // awakened units are priced at the next rarity's budget
        for (const awakened of u.awaken ? [false, true] : [false]) {
            const p = power(u, awakened);
            expect(p.ratio, `${u.id} awakened=${awakened}`).toBeGreaterThan(1 - BUDGET_SLACK);
            expect(p.ratio, `${u.id} awakened=${awakened}`).toBeLessThan(1 + BUDGET_SLACK);
        }
    });

    it.each(units.filter((u) => u.kind === 'stash').map((u) => [u.id, u] as const))('%s pays back slower than a farm and has fruit for every level', (_id, u: UnitDef) => {
        for (const w of payback(u).slice(0, 7)) { expect(w).toBeGreaterThan(4.5); expect(w).toBeLessThan(8.5); }
        expect(u.levels[0]!.stash).toBeTruthy();
        expect(u.fruit?.length).toBe(u.levels.length + (u.awaken ? 1 : 0));
    });

    it('farms pay back in about 3 waves early and about 6 at the end', () => {
        for (const u of units.filter((x) => x.kind === 'farm')) {
            const p = payback(u);
            for (let i = 1; i <= 3; i++) expect(p[i]).toBeLessThan(4);
            expect(p[6]).toBeGreaterThan(4.5);
            expect(p[6]).toBeLessThan(7);
        }
    });
});

describe('enemies', () => {
    it('refer only to enemies that exist', () => {
        for (const e of ENEMIES.values()) {
            if (e.split) expect(ENEMIES.has(e.split.enemy)).toBe(true);
            for (const ph of e.phases ?? []) if (ph.summon) expect(ENEMIES.has(ph.summon.enemy)).toBe(true);
            expect(e.threat).toBeGreaterThan(0);
        }
    });

    // which units answer which trait: kept by hand next to the plan's table, checked against the unit data
    const answers: Record<EnemyTrait, (u: UnitDef) => boolean> = {
        fast: (u) => u.levels.some((l) => l.applies?.some((f) => f.kind === 'chill' || f.kind === 'knockback')) || (u.levels[0]!.range ?? 0) >= 13,
        tank: (u) => u.levels.some((l) => l.applies?.some((f) => f.kind === 'armorBreak' || f.kind === 'bleed')) || u.levels[0]!.shape?.kind === 'single',
        regen: (u) => u.levels.some((l) => l.applies?.some((f) => f.kind === 'bleed')) || (u.levels.at(-1)!.damage ?? 0) >= 150,
        splitter: (u) => u.levels.some((l) => l.shape?.kind === 'circle' || l.shape?.kind === 'cone'),
        shielded: (u) => u.levels.some((l) => (l.hits ?? 1) >= 3 || (l.targets ?? 0) >= 3),
        armored: (u) => u.levels.some((l) => l.shape?.kind === 'single' || l.shape?.kind === 'line'),
        fireborn: (u) => u.element !== 'fire' && u.element !== 'frost' && u.school !== 'none' && (u.levels.at(-1)!.damage ?? 0) > 0,
        flying: (u) => u.terrain === 'hill' || u.levels.some((l) => l.hybrid),
        frostborn: (u) => u.element === 'fire',
        healer: (u) => u.levels.some((l) => l.applies?.some((f) => f.kind === 'bleed' || f.kind === 'knockback')),
        boss: (u) => u.levels.some((l) => l.payoffs?.some((p) => p.kind === 'vsTrait' && p.trait === 'boss') || l.applies?.some((f) => f.kind === 'voidMark' || f.kind === 'armorBreak')),
    };
    it.each(Object.keys(answers) as EnemyTrait[])('trait %s has at least two answering units', (t) => {
        expect(units.filter(answers[t]).length).toBeGreaterThanOrEqual(2);
    });
});

describe('worlds', () => {
    it('has 3 worlds of 6 acts, each act longer than the last, the last with a boss', () => {
        expect(WORLDS.length).toBe(3);
        for (const w of WORLDS) {
            expect(w.acts.length).toBe(6);
            for (let i = 1; i < 6; i++) expect(w.acts[i]!.waves).toBeGreaterThan(w.acts[i - 1]!.waves);
            expect(w.acts[5]!.boss).toBeDefined();
            if (w.rule) expect(MODIFIERS[w.rule]).toBeDefined();
        }
    });

    it('acts refer only to enemies and feats that exist', () => {
        for (const w of WORLDS) for (const a of [...w.acts, { pool: w.infinite.pool, boss: w.infinite.bosses[0], feats: [] as string[] }]) {
            for (const p of a.pool) expect(CATALOG.enemy(p.enemy), p.enemy).toBeDefined();
            if (a.boss) expect(CATALOG.enemy(a.boss)?.traits).toContain('boss');
            for (const f of a.feats) expect(() => featOf(f)).not.toThrow();
            for (const f of a.feats) { const m = /^withUnit:(.+)$/.exec(f); if (m) expect(UNITS.has(m[1]!)).toBe(true); }
        }
    });

    it('every act has a feat a starter team can earn', () => {
        const starter = ['noLeaks', 'onlyRares', 'onlyPhys', 'noFarms', 'skips', 'maxUnits', 'withUnit:aya'];
        for (const w of WORLDS) for (const a of w.acts) expect(a.feats.some((f) => starter.some((s) => f.startsWith(s)))).toBe(true);
    });

    it('maps keep hills clear of paths, inside the bounds and apart from blocked ground', () => {
        for (const w of WORLDS) {
            const m = w.map;
            const paths = m.paths.map((p) => new Path(p));
            for (const h of m.hills) {
                expect(h.x0).toBeGreaterThanOrEqual(m.bounds.x0);
                expect(h.x1).toBeLessThanOrEqual(m.bounds.x1);
                for (const [x, z] of [[h.x0, h.z0], [h.x1, h.z0], [h.x0, h.z1], [h.x1, h.z1], [(h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2]] as const) {
                    for (const p of paths) expect(p.distTo(x, z), `${w.id} hill ${JSON.stringify(h)}`).toBeGreaterThanOrEqual(m.pathHalf + PATH_CLEAR - 1e-6);
                }
            }
            for (const p of m.paths) for (const [x, z] of p) {
                expect(x).toBeGreaterThanOrEqual(m.bounds.x0 - 5);
                expect(x).toBeLessThanOrEqual(m.bounds.x1 + 5);
                expect(z).toBeGreaterThanOrEqual(m.bounds.z0);
                expect(z).toBeLessThanOrEqual(m.bounds.z1);
            }
            // every path ends at the same gate
            const ends = m.paths.map((p) => p.at(-1)!.join());
            expect(new Set(ends).size).toBe(1);
        }
    });
});

describe('modifiers and traits', () => {
    it('lists only modifiers that exist', () => {
        for (const id of [...CHALLENGES, ...CURSES]) expect(MODIFIERS[id], id).toBeDefined();
    });
    it('trait rates add to 100', () => {
        expect(TRAITS.reduce((a, t) => a + t.rate, 0)).toBeCloseTo(100, 5);
    });
});

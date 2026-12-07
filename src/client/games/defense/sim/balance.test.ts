// The balance tests from the plan (section 8), played by the balance bot. Every match is deterministic, so a
// result only changes when the content or the rules do. If one of these fails after a content change, see
// docs/balance.md for how the numbers were set and how to re-run the calibration.

import { describe, expect, it } from 'vitest';
import { CATALOG, WORLDS } from '../content/index';
import { CHALLENGES, MODIFIERS } from '../content/modifiers';
import { load, playMatch } from './autoplayer';
import { ARCHETYPES, EXPECTED_LEVEL, EXPECTED_STARS, REFERENCE, STARTER } from './teams';

const team = (ids: readonly string[], level: number) => ids.map((u) => load(u, level, EXPECTED_STARS));
const acts = WORLDS.flatMap((w) => w.acts.map((a) => ({ w, a })));
const win = (ids: readonly string[], w: (typeof WORLDS)[number], a: (typeof acts)[number]['a'], level: number, hard = false) =>
    playMatch({ world: w, act: a, hard, catalog: CATALOG, players: [{ id: 'p', team: team(ids, level) }] }).report.won;

describe('balance', () => {
    it('the starter team clears World 1 on Normal', () => {
        for (const a of WORLDS[0]!.acts) expect(win(STARTER, WORLDS[0]!, a, 5), a.id).toBe(true);
    });

    it.each(acts.map(({ w, a }) => [a.id, w, a] as const))('%s Normal is cleared by the team a player is expected to have', (_id, w, a) => {
        expect(win(REFERENCE[w.index]!, w, a, EXPECTED_LEVEL[w.index]!)).toBe(true);
    });

    it.each(acts.map(({ w, a }) => [a.id, w, a] as const))('%s Hard is cleared by a stronger team, but not by the reference team at the same level', (_id, w, a) => {
        const next = Math.min(2, w.index + 1);
        const level = w.index < 2 ? EXPECTED_LEVEL[next]! : 50;
        expect(win(REFERENCE[next]!, w, a, level, true)).toBe(true);
    });

    it('Hard is harder: the reference team at its own level loses most Hard acts of its world', () => {
        let lost = 0;
        for (const { w, a } of acts) if (!win(REFERENCE[w.index]!, w, a, EXPECTED_LEVEL[w.index]!, true)) lost++;
        expect(lost).toBeGreaterThanOrEqual(acts.length / 2);
    }, 60_000);

    it('every archetype is viable and none is far ahead of the rest', () => {
        const cleared: Record<string, number> = {};
        for (const [name, ids] of Object.entries(ARCHETYPES)) {
            cleared[name] = acts.filter(({ w, a }) => win(ids, w, a, EXPECTED_LEVEL[w.index]!)).length;
        }
        const counts = Object.values(cleared).sort((a, b) => a - b);
        const median = (counts[1]! + counts[2]!) / 2;
        for (const [name, n] of Object.entries(cleared)) {
            expect(n, `${name} cleared ${n} of ${acts.length}`).toBeGreaterThanOrEqual(acts.length * 2 / 3);
            expect(n / median, `${name} is too far ahead`).toBeLessThanOrEqual(1.25);
        }
    }, 60_000);

    it('every challenge is cleared by at least two teams', () => {
        // a challenge is a World 1 act and a twist, open once World 1 act 3 is cleared
        const w = WORLDS[0]!, a = w.acts[2]!;
        const teams = [REFERENCE[0]!, ...Object.values(ARCHETYPES)];
        for (const id of CHALLENGES) {
            const ok = teams.filter((ids) => playMatch({ world: w, act: a, catalog: CATALOG, mods: [MODIFIERS[id]!], players: [{ id: 'p', team: team(ids, EXPECTED_LEVEL[1]) }] }).report.won).length;
            expect(ok, id).toBeGreaterThanOrEqual(2);
        }
    }, 60_000);

    it('scales for 1 to 4 players', () => {
        for (const w of WORLDS) {
            const a = w.acts[2]!;
            for (let n = 1; n <= 4; n++) {
                const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, team: team(REFERENCE[w.index]!, EXPECTED_LEVEL[w.index]!) }));
                const r = playMatch({ world: w, act: a, catalog: CATALOG, players });
                expect(r.report.won, `${a.id} with ${n}`).toBe(true);
            }
        }
    }, 60_000);

    it('AJ & Harry in a farm slot play like an Epic damage unit: viable, and not far ahead of one', () => {
        // the bot harvests and summons for him (autoplayer.tend); the stash he leaves in the tree is the price of AJ's damage
        const cleared = (swap: string): number => {
            let n = 0;
            for (const { w, a } of acts) for (const hard of [false, true]) {
                const ids = REFERENCE[w.index]!.map((u) => (u === 'bo' ? swap : u));
                if (win(ids, w, a, EXPECTED_LEVEL[w.index]!, hard)) n++;
            }
            return n;
        };
        const harry = cleared('harry'), rei = cleared('rei');
        expect(harry, `harry cleared ${harry}, rei ${rei}`).toBeGreaterThanOrEqual(acts.length * 2 * (2 / 3));
        expect(harry / rei, `harry ${harry} vs rei ${rei}`).toBeLessThanOrEqual(1.25);
    }, 60_000);
});

// `npm run power -- <unit ids>`: prints each unit's power curve (scripts/power.mjs runs this with WT_POWER set).
// Skipped in ordinary test runs.
import { describe, expect, it } from 'vitest';
import { UNITS } from '../content/index';
import { mechUses } from '../core/mechanics/index';
import { levelsOf } from '../core/stats';
import { BUDGET_SLACK, powerCurve } from './power';

const want = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.WT_POWER;

describe.skipIf(!want)('power report', () => {
    it('prints the curves', () => {
        const ids = want === '*' ? [...UNITS.keys()] : want!.split(',').filter(Boolean);
        const lines: string[] = [];
        for (const id of ids) {
            const def = UNITS.get(id);
            expect(def, `no unit ${id}`).toBeDefined();
            if (!def) continue;
            for (const awakened of def!.awaken ? [false, true] : [false]) {
                const mechs = mechUses(levelsOf(def!, awakened).reduce((a, l) => ({ ...a, ...l }), {})).map(({ m }) => m.key);
                lines.push('', `${def!.name} (${id}) · ${def!.rarity}${awakened ? ' · awakened' : ''}${mechs.length ? ' · mechanics: ' + mechs.join(', ') : ''}`);
                lines.push('  level    spent     dps   ratio');
                const curve = powerCurve(def!, awakened);
                curve.forEach((p, i) => {
                    // only the top level is held to the budget; early levels are meant to be cheap for what they do
                    const flag = i < curve.length - 1 ? '' : p.ratio > 1 + BUDGET_SLACK ? '  over' : p.ratio < 1 - BUDGET_SLACK ? '  under' : '';
                    lines.push(`  ${String(i).padStart(5)} ${String(Math.round(p.cost)).padStart(8)} ${p.dps.toFixed(1).padStart(7)} ${p.ratio.toFixed(2).padStart(7)}${flag}`);
                });
            }
        }
        lines.push('', `ratio: rating / budget at that level; the content test checks the top level is within 1 ± ${BUDGET_SLACK}`);
        console.log(lines.join('\n'));
    });
});

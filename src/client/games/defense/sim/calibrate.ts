// How the acts' HP numbers were set: for each act, find the HP multiplier at which the reference team (at the
// level a player is expected to have there) only just wins, then take a share of it. The share rises through a
// world, so early acts are comfortable and the last one is close. Run it after a change that moves balance:
//
//   CALIBRATE=1 npx vitest run -c vitest.unit.config.ts src/client/games/defense/sim/calibrate.test.ts
//
// and copy the suggested `hp` numbers from calibration.txt into content/worlds/*.ts. See docs/balance.md.

import type { ActDef, WorldDef } from '../core/defs';
import { CATALOG } from '../content/index';
import { load, playMatch } from './autoplayer';
import { EXPECTED_LEVEL, EXPECTED_STARS, REFERENCE } from './teams';

/** the share of the only-just-winnable HP each act of a world gets, by act */
export const MARGIN = [0.5, 0.58, 0.66, 0.72, 0.78, 0.82] as const;

/** does the reference team win this act with its HP set to `hp`? */
export function wins(w: WorldDef, a: ActDef, hp: number): boolean {
    const team = REFERENCE[w.index]!.map((u) => load(u, EXPECTED_LEVEL[w.index]!, EXPECTED_STARS));
    return playMatch({ world: w, act: { ...a, hp }, catalog: CATALOG, players: [{ id: 'p', team }] }).report.won;
}

/** the highest HP multiplier the reference team still beats, to within `tol` */
export function threshold(w: WorldDef, a: ActDef, tol = 0.05): number {
    let lo = 0.25, hi = 1;
    while (wins(w, a, hi)) { lo = hi; hi *= 2; if (hi > 64) return hi; }
    if (!wins(w, a, lo)) return lo;
    while (hi - lo > tol * lo) { const mid = (lo + hi) / 2; if (wins(w, a, mid)) lo = mid; else hi = mid; }
    return lo;
}

/** the `hp` an act should have */
export function calibrate(w: WorldDef, i: number): number {
    const t = threshold(w, w.acts[i]!);
    return Math.round(t * MARGIN[Math.min(i, MARGIN.length - 1)]! * 100) / 100;
}

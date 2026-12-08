// Keeping a unit's model up with the unit, the same in the match and the anim viewer (e2e/harness/anim-viewer):
// its level (pips and level parts), its looping state and the clips that start and end it (from its
// mechanics' `states`), its mechanics' views (view/mechanics.ts), and its actors' animations.

import type { MaterialLib } from '../../../engine';
import { mechanicKeys } from '../core/units';
import type { MechanicState } from '../core/mechanics/index';
import type { Placed } from '../core/state';
import { maxLevel } from '../core/stats';
import { VIEW_MECHANICS } from './mechanics';
import { playClip, setLevelParts, setPips, setUnitState, type UnitModel } from './models';

/** the clip a mechanic plays for one of its events (an action or a transition), or null */
export function clipForAct(u: Placed, act: string): string | null {
    for (const { m } of u.stats.mechs) { const c = m.clips?.[act]; if (c) return c; }
    return null;
}

/** the looping state the unit is in now: the first of its mechanics' states that holds */
export function stateOf(u: Placed): { state: string; enter?: string; exit?: string; pose?: (u: Placed) => void } {
    for (const { m } of u.stats.mechs) for (const st of m.states ?? []) if (st.when(u)) return st;
    return { state: 'idle' };
}

/** every state a unit's mechanics can put it in (at any level) */
export function statesOf(u: Placed): MechanicState[] {
    return u.stats.mechs.flatMap(({ m }) => m.states ?? []);
}

/** bring a unit's model up to the unit; `dt` and `t` in seconds */
export function syncUnitView(lib: MaterialLib, v: UnitModel, u: Placed, dt: number, t: number): void {
    if (v.level !== u.level) {
        v.level = u.level;
        setPips(lib, v, u.level, maxLevel(u.def, u.load.awakened));
        setLevelParts(v, u.level, u.def.levels.length - 1);
    }
    const now = stateOf(u);
    if (now.state !== v.state) {
        const was = statesOf(u).find((x) => x.state === v.state);
        if (was?.exit) playClip(v, was.exit);
        if (now.enter) playClip(v, now.enter);
        setUnitState(v, now.state);
        v.state = now.state;
    }
    for (const k of mechanicKeys(u.def)) VIEW_MECHANICS.get(k)?.sync?.(lib, v, u, (u.stats.mech as Record<string, unknown>)[k], t);
    v.swing = Math.max(0, v.swing - dt * 5);
    v.arm.rotation.x = -v.swing * 1.6;
    for (const a of v.anims.values()) a.update(dt);
}

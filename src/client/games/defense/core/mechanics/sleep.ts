// Sleep: after each attack the unit may fall asleep for a while and do nothing (Ajit). The one roll a unit makes:
// seeded from the match, the unit and its attack count (util.ts: roll), so every client agrees.

import type { Mechanic } from './types';
import { emit, pct, roll } from './util';

export interface SleepSpec {
    /** the chance (0..1) of falling asleep after an attack */
    chance: number;
    /** seconds asleep */
    dur: number;
}
declare module './types' { interface MechanicSpecs { sleep: SleepSpec } }

export const sleep: Mechanic<'sleep'> = {
    key: 'sleep',
    vars: { sleep: { init: 0 } },
    tick: (s, u, _spec, dt) => {
        if ((u.vars.sleep ?? 0) <= 0) return;
        u.vars.sleep = Math.max(0, u.vars.sleep! - dt);
        if (u.vars.sleep <= 0) emit(s, u, 'wake');
    },
    ready: (u) => (u.vars.sleep ?? 0) <= 0,
    attacked: (s, u, spec) => {
        if (spec.chance > 0 && roll(s, u, 'zz') < spec.chance) {
            u.vars.sleep = spec.dur;
            emit(s, u, 'sleep');
        }
    },
    card: (u, spec) => [
        `Naps: ${pct(spec.chance)}% a hit, ${spec.dur} s`,
        ...((u.vars.sleep ?? 0) > 0 ? [`Asleep! (${Math.ceil(u.vars.sleep!)} s)`] : []),
    ],
    describe: (spec) => `Naps ${pct(spec.chance)}% of hits for ${spec.dur} s`,
    states: [{ state: 'asleep', when: (u) => (u.vars.sleep ?? 0) > 0, enter: 'doze', exit: 'wake', pose: (u) => { u.vars.sleep = 1e9; } }],
    power: { downtime: (spec) => spec.chance * spec.dur },
};

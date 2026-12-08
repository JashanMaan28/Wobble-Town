// Summon: the unit only fights while its summoned fighter is out (AJ). The owner calls it out from the unit card;
// it stays `duration` seconds, and can be called again `cooldown` seconds after the call.

import type { Mechanic } from './types';
import { emit } from './util';

export interface SummonSpec {
    cooldown: number;
    duration: number;
    /** what the card calls the fighter ("Call AJ") */
    name?: string;
}
declare module './types' { interface MechanicSpecs { summon: SummonSpec } }

export const summon: Mechanic<'summon'> = {
    key: 'summon',
    vars: { summonCd: { init: 0 }, summonOut: { init: 0 } },
    tick: (s, u, _spec, dt) => {
        u.vars.summonCd = Math.max(0, (u.vars.summonCd ?? 0) - dt);
        if ((u.vars.summonOut ?? 0) > 0) {
            u.vars.summonOut = Math.max(0, u.vars.summonOut! - dt);
            if (u.vars.summonOut <= 0) emit(s, u, 'dismiss');
        }
    },
    ready: (u) => (u.vars.summonOut ?? 0) > 0,
    actions: {
        summon: {
            label: (u, spec) => {
                const n = spec.name ?? 'Fighter', out = u.vars.summonOut ?? 0, cd = u.vars.summonCd ?? 0;
                return out > 0 ? `${n} out · ${Math.ceil(out)}s` : cd <= 0 ? `Call ${n}` : `${n} · ${Math.ceil(cd)}s`;
            },
            ready: (u, _spec, s) => s.phase === 'run' && (u.vars.summonCd ?? 0) <= 0 && (u.vars.summonOut ?? 0) <= 0,
            run: (s, u, spec) => {
                if (s.phase !== 'run') return { ok: false, why: 'Wait for a wave' };
                if ((u.vars.summonCd ?? 0) > 0) return { ok: false, why: `Ready in ${Math.ceil(u.vars.summonCd!)} s` };
                u.vars.summonCd = spec.cooldown; u.vars.summonOut = spec.duration; u.cd = 0;
                return { ok: true };
            },
            tone: 'leaf', icon: 'fast',
        },
    },
    describe: (spec) => `${spec.name ?? 'Fighter'} out ${spec.duration} s every ${spec.cooldown} s`,
    states: [{ state: 'summoned', when: (u) => (u.vars.summonOut ?? 0) > 0, enter: 'summon', exit: 'dismiss', pose: (u) => { u.vars.summonOut = 1e9; } }],
    power: { share: (spec) => spec.duration / spec.cooldown },
    bot: (s, u, _spec, b) => {
        if (!b.quiet && (u.vars.summonCd ?? 0) <= 0 && (u.vars.summonOut ?? 0) <= 0 && s.enemies.some((e) => !e.dead)) b.act(u, 'summon');
    },
};

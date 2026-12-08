// A unit on its own against one enemy that never dies or moves: the quickest way to test a unit or a mechanic.
// Used by the tests, the anim viewer's live mode (anim.html) and `npm run power`.
//
//   const d = duel('ajit', { level: 6, seconds: 120 });
//   d.acts.sleep        // naps it took
//   d.time.sleep        // seconds its `sleep` var was above zero
//   d.u.attacks         // attacks it made

import { CATALOG, worldOf } from '../content/index';
import { applyCommand } from '../core/commands';
import { canPlace } from '../core/placement';
import { resolveRules } from '../core/rules';
import { createState, step } from '../core/sim';
import type { Enemy, MatchEvent, Placed, State } from '../core/state';
import { load, SIM_DT } from './autoplayer';

export interface DuelOptions {
    level?: number;
    awakened?: boolean;
    /** how long to run; 0 sets up without stepping */
    seconds?: number;
    /** the enemy kind to stand in front of it */
    enemy?: string;
    seed?: number;
    /** called every step after the sim moved (to use actions, as a player would) */
    each?: (d: Duel) => void;
    /** every event of the step, before it is counted and cleared (the anim viewer plays them) */
    events?: (e: MatchEvent) => void;
}

export interface Duel {
    s: State;
    u: Placed;
    e: Enemy;
    /** `act` events by name (mechanic actions and transitions: 'sleep', 'wake', 'summon', 'dismiss', ...) */
    acts: Record<string, number>;
    /** seconds each of the unit's vars spent above zero */
    time: Record<string, number>;
    /** damage the enemy took */
    dealt: number;
    /** run on for more seconds */
    run: (seconds: number) => Duel;
    /** use one of the unit's mechanic actions */
    act: (name: string) => boolean;
}

/** the first free ground (or hill, for hill units) spot beside the road */
function spot(s: State): [number, number] {
    for (let x = -45; x < 45; x += 1) for (let z = -28; z < 28; z += 1) if (canPlace(s, s.players[0]!, 0, x, z).ok) return [x, z];
    throw new Error('no spot');
}

export function duel(unitId: string, o: DuelOptions = {}): Duel {
    if (!CATALOG.unit(unitId)) throw new Error(`no unit ${unitId}`);
    const world = worldOf('blossom')!;
    const s = createState({
        world, act: world.acts[0]!, hard: false, seed: o.seed ?? 7, catalog: CATALOG, rules: resolveRules([]),
        players: [{ id: 'a', name: 'A', team: [load(unitId, 1, 1, o.awakened ?? false)] }],
    });
    s.players[0]!.cash = 1e9;
    const [x, z] = spot(s);
    const r = applyCommand(s, { c: 'place', p: 'a', slot: 0, x, z });
    if (!r.ok) throw new Error(r.why);
    const u = s.byUid.get(r.uid!)!;
    for (let i = 0; i < (o.level ?? 0); i++) if (!applyCommand(s, { c: 'upgrade', p: 'a', uid: u.uid }).ok) break;
    s.phase = 'run'; s.nextAt = Infinity; s.spawned = true; s.spawns.length = 0;
    const def = CATALOG.enemy(o.enemy ?? 'grunt')!;
    const e: Enemy = {
        id: 1, def, path: 0, dist: 1, hp: 1e12, max: 1e12, shield: 0, flying: false, regen: 0, speed: 0, traits: new Set(def.traits),
        boss: def.traits.includes('boss'), phase: -1, summonT: 0,
        st: { chillN: 0, chillWin: 0, slowT: 0, slow: 0, frozenT: 0, freezeCd: 0, stunT: 0, stunCd: 0, knockCd: 0, knockedT: 0, burns: [], bleeds: [], shockT: 0, detCd: 0, breakT: 0, breakAmt: 0, markT: 0, markAmt: 0 },
        x: u.x, z: u.z + 1, hitBy: [], lastBy: -1, scale: 1, wave: 1, dead: false,
    };
    s.enemies.push(e);
    const d: Duel = {
        s, u, e, acts: {}, time: {}, dealt: 0,
        run(seconds) {
            for (let t = 0; t < Math.round(seconds / SIM_DT); t++) {
                // keep the enemy parked in front, alive and unhurt by the road
                e.x = u.x; e.z = u.z + 1; e.dist = 1; e.speed = 0; e.dead = false;
                if (!s.enemies.includes(e)) s.enemies.push(e);
                const hp = e.hp;
                step(s, SIM_DT);
                d.dealt += Math.max(0, hp - e.hp);
                for (const v of s.events) {
                    o.events?.(v);
                    if (v.k === 'act' && v.uid === u.uid) d.acts[v.act] = (d.acts[v.act] ?? 0) + 1;
                }
                s.events.length = 0;
                for (const [k, v] of Object.entries(u.vars)) if (v > 0) d.time[k] = (d.time[k] ?? 0) + SIM_DT;
                o.each?.(d);
            }
            return d;
        },
        act(name) {
            // its 'act' event is counted with the next step's
            return applyCommand(s, { c: 'act', p: 'a', uid: u.uid, act: name }).ok;
        },
    };
    return o.seconds ? d.run(o.seconds) : d;
}

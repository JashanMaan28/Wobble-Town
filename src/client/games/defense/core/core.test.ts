import { describe, expect, it } from 'vitest';
import { CATALOG, WORLDS, worldOf } from '../content/index';
import { MODIFIERS } from '../content/modifiers';
import { load } from '../sim/autoplayer';
import { applyCommand, isCommand } from './commands';
import { MAX_AMP, MAX_BUFF, hitDamage } from './damage';
import { payWave } from './economy';
import { stash, STASH_WAVE_SECONDS } from './mechanics/stash';
import { applyEffect, BOSS_CONTROL, inState } from './effects';
import { Path } from './path';
import { canPlace } from './placement';
import { resolveRules, MAX_BONUS } from './rules';
import { createState, step } from './sim';
import type { Enemy, State } from './state';
import { actWave } from './waves';
import { duel } from '../sim/testkit';

const world = worldOf('blossom')!;
function match(team = ['kenji', 'mina', 'taro', 'yuki', 'hana', 'bo'], mods: string[] = []): State {
    return createState({
        world, act: world.acts[0]!, hard: false, seed: 7, catalog: CATALOG, rules: resolveRules(mods.map((m) => MODIFIERS[m]!)),
        players: [{ id: 'a', name: 'A', team: team.map((u) => load(u)) }],
    });
}
function enemy(s: State, id = 'grunt'): Enemy {
    // walk the sim until an enemy of this kind exists, or make one through a split
    const def = CATALOG.enemy(id)!;
    const e = { id: 999, def, path: 0, dist: 10, hp: 100, max: 100, shield: 0, flying: false, regen: 0, speed: def.speed, traits: new Set(def.traits), boss: def.traits.includes('boss'), phase: -1, summonT: 0, st: { chillN: 0, chillWin: 0, slowT: 0, slow: 0, frozenT: 0, freezeCd: 0, stunT: 0, stunCd: 0, knockCd: 0, knockedT: 0, burns: [], bleeds: [], shockT: 0, detCd: 0, breakT: 0, breakAmt: 0, markT: 0, markAmt: 0 }, x: 0, z: 0, hitBy: [], lastBy: -1, scale: 1, wave: 1, dead: false } as Enemy;
    s.enemies.push(e);
    return e;
}
/** a ground spot beside the first path that is free */
function spot(s: State, slot: number): [number, number] {
    for (let x = -45; x < 45; x += 1) for (let z = -28; z < 28; z += 1) if (canPlace(s, s.players[0]!, slot, x, z).ok) return [x, z];
    throw new Error('no spot');
}

describe('path', () => {
    it('measures and walks a polyline', () => {
        const p = new Path([[0, 0], [10, 0], [10, 5]]);
        expect(p.length).toBe(15);
        expect(p.pos(12, [0, 0])).toEqual([10, 2]);
        expect(p.distTo(5, 3)).toBeCloseTo(3);
    });
});

describe('effects', () => {
    it('the third chill in a row freezes, then not again until the cooldown ends', () => {
        const s = match(), e = enemy(s);
        const chill = { kind: 'chill' as const, slow: 0.25, dur: 3, freezeAt: 3, freezeDur: 2 };
        expect(applyEffect(s, e, chill, 1, 'mina', 10)).toBe(null);
        expect(applyEffect(s, e, chill, 1, 'mina', 10)).toBe(null);
        expect(applyEffect(s, e, chill, 1, 'mina', 10)).toBe('freeze');
        expect(inState(e, 'frozen')).toBe(true);
        for (let i = 0; i < 3; i++) expect(applyEffect(s, e, chill, 1, 'mina', 10)).toBe(null);
    });

    it('bosses take control at reduced strength and ignore knockback', () => {
        const s = match(), e = enemy(s, 'oni');
        applyEffect(s, e, { kind: 'stun', dur: 2 }, 1, 'taro', 10);
        expect(e.st.stunT).toBeCloseTo(2 * BOSS_CONTROL);
        expect(applyEffect(s, e, { kind: 'knockback', dist: 4 }, 1, 'taro', 10)).toBe(null);
    });

    it('fireborn enemies shrug off chill and burn', () => {
        const s = match(), e = enemy(s, 'flare');
        applyEffect(s, e, { kind: 'chill', slow: 0.3, dur: 3, freezeAt: 1, freezeDur: 2 }, 1, 'mina', 10);
        applyEffect(s, e, { kind: 'burn', mult: 1.2, dur: 6 }, 1, 'hana', 10);
        expect(e.st.slowT).toBe(0);
        expect(e.st.burns.length).toBe(0);
    });

    it('a second burn from the same kind of unit refreshes, from another kind stacks', () => {
        const s = match(), e = enemy(s);
        applyEffect(s, e, { kind: 'burn', mult: 1.2, dur: 6 }, 1, 'hana', 10);
        applyEffect(s, e, { kind: 'burn', mult: 1.2, dur: 6 }, 2, 'hana', 20);
        expect(e.st.burns.length).toBe(1);
        expect(e.st.burns[0]!.dps).toBeCloseTo(4);
        applyEffect(s, e, { kind: 'burn', mult: 1.4, dur: 6 }, 3, 'akari', 10);
        expect(e.st.burns.length).toBe(2);
    });

    it('Unshaken switches control off', () => {
        const s = match(undefined, ['unshaken']), e = enemy(s);
        expect(applyEffect(s, e, { kind: 'stun', dur: 2 }, 1, 'taro', 10)).toBe(null);
    });
});

describe('damage', () => {
    it('caps amplifiers and ally buffs', () => {
        const s = match();
        const [x, z] = spot(s, 0);
        const r = applyCommand(s, { c: 'place', p: 'a', slot: 0, x, z });
        const u = s.byUid.get(r.ok ? r.uid! : -1)!;
        const e = enemy(s);
        const base = hitDamage(u, e, { kind: 'single' });
        e.st.stunT = 1; e.st.breakT = 5; e.st.breakAmt = 0.3; e.st.markT = 5; e.st.markAmt = 0.25;
        u.buff.damage = 2;
        // stunned: Kenji's +40% pay-off applies on top of the capped buckets
        expect(hitDamage(u, e, { kind: 'single' })).toBeCloseTo(base * (1 + MAX_BUFF) * (1 + MAX_AMP) * 1.4);
    });

    it('armoured enemies take half from circles', () => {
        const s = match();
        const [x, z] = spot(s, 2);
        const r = applyCommand(s, { c: 'place', p: 'a', slot: 2, x, z });
        const u = s.byUid.get(r.ok ? r.uid! : -1)!;
        const plain = hitDamage(u, enemy(s, 'grunt'), u.stats.shape);
        expect(hitDamage(u, enemy(s, 'mech'), u.stats.shape)).toBeCloseTo(plain / 2);
    });
});

describe('rules and commands', () => {
    it('folds modifiers and caps the reward bonus', () => {
        const r = resolveRules(['thinWallet', 'thickHides', 'hurried', 'fragileGate', 'shortArms', 'noFarms', 'unshaken', 'smallSquad', 'trueBoss'].map((m) => MODIFIERS[m]!));
        expect(r.bonus).toBe(MAX_BONUS);
        expect(r.slots).toBe(3);
        expect(r.enemyHp).toBeCloseTo(1.25);
    });

    it('rejects bad commands and placements', () => {
        expect(isCommand({ c: 'place', p: 'a', slot: 0, x: 1 })).toBe(false);
        expect(isCommand({ c: 'nuke', p: 'a' })).toBe(false);
        const s = match();
        // on the path
        const [px, pz] = world.map.paths[0]![1]!;
        expect(applyCommand(s, { c: 'place', p: 'a', slot: 0, x: px, z: pz }).ok).toBe(false);
        // a hill unit on the ground
        expect(canPlace(s, s.players[0]!, 4, 40, -15).ok).toBe(false);
    });

    it('places, upgrades with a discount, and sells for half', () => {
        const s = match(['bo', 'kenji']);
        s.players[0]!.cash = 99999;
        const [bx, bz] = spot(s, 0);
        const bo = applyCommand(s, { c: 'place', p: 'a', slot: 0, x: bx, z: bz });
        const bu = s.byUid.get(bo.ok ? bo.uid! : -1)!;
        for (let i = 0; i < 3; i++) applyCommand(s, { c: 'upgrade', p: 'a', uid: bu.uid });
        let k: [number, number] | null = null;
        for (let dx = -6; dx <= 6 && !k; dx++) for (let dz = -6; dz <= 6 && !k; dz++) if (canPlace(s, s.players[0]!, 1, bx + dx, bz + dz).ok) k = [bx + dx, bz + dz];
        const kr = applyCommand(s, { c: 'place', p: 'a', slot: 1, x: k![0], z: k![1] });
        const ku = s.byUid.get(kr.ok ? kr.uid! : -1)!;
        const before = s.players[0]!.cash;
        applyCommand(s, { c: 'upgrade', p: 'a', uid: ku.uid });
        expect(before - s.players[0]!.cash).toBe(Math.round(150 * 0.9));
        const cash = s.players[0]!.cash;
        applyCommand(s, { c: 'sell', p: 'a', uid: ku.uid });
        expect(s.players[0]!.cash - cash).toBe(Math.round(ku.spent * 0.5));
        expect(s.units.includes(ku)).toBe(false);
    });
});

describe('waves and the match', () => {
    it('makes the same waves every time', () => {
        for (const w of WORLDS) for (const a of w.acts) expect(actWave(w, a, 5, CATALOG)).toEqual(actWave(w, a, 5, CATALOG));
    });

    it('starts after the countdown, and is lost with nothing placed', () => {
        const s = match();
        for (let i = 0; i < 30 * 21; i++) step(s, 1 / 30);
        expect(s.phase).toBe('run');
        expect(s.wave).toBe(1);
        for (let i = 0; i < 30 * 60 * 20 && s.phase === 'run'; i++) step(s, 1 / 30);
        expect(s.phase).toBe('lost');
        expect(s.report.leaks).toBeGreaterThan(0);
    });

    it('two runs with the same commands end the same', () => {
        const run = () => {
            const s = match(['kenji', 'taro']);
            s.players[0]!.cash = 5000;
            const spots: [number, number][] = [];
            for (let i = 0; i < 4; i++) { const p = spot(s, i % 2); spots.push(p); applyCommand(s, { c: 'place', p: 'a', slot: i % 2, x: p[0], z: p[1] }); }
            for (let i = 0; i < 30 * 200; i++) step(s, 1 / 30);
            return JSON.stringify({ hp: s.enemies.map((e) => e.hp), base: s.base, cash: s.players[0]!.cash, wave: s.wave });
        };
        expect(run()).toBe(run());
    });
});

describe('stash units (AJ & Harry)', () => {
    const team = ['harry', 'kenji'];
    const put = (s: State, level = 0): number => {
        s.players[0]!.cash = 99999;
        const [x, z] = spot(s, 0);
        const r = applyCommand(s, { c: 'place', p: 'a', slot: 0, x, z });
        if (!r.ok) throw new Error(r.why);
        const u = s.byUid.get(r.uid!)!;
        for (let i = 0; i < level; i++) applyCommand(s, { c: 'upgrade', p: 'a', uid: u.uid });
        return u.uid;
    };

    it('grows income into the tree, not the wallet, and stops at the cap', () => {
        const s = match(team), uid = put(s, 6), u = s.byUid.get(uid)!;
        const cash = s.players[0]!.cash;
        payWave(s, 1);
        expect(u.vars.stash).toBe(900);
        expect(s.players[0]!.cash - cash).toBe(Math.round(s.o.world.cash.wave[0]));
        for (let i = 0; i < 6; i++) payWave(s, 1);
        expect(u.vars.stash).toBe(2700);
    });

    it('harvests all of it at once, for the owner only', () => {
        const s = createState({
            world, act: world.acts[0]!, hard: false, seed: 7, catalog: CATALOG, rules: resolveRules([]),
            players: [{ id: 'a', name: 'A', team: team.map((t) => load(t)) }, { id: 'b', name: 'B', team: [load('kenji')] }],
        });
        const uid = put(s, 3), u = s.byUid.get(uid)!;
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'collect' }).ok).toBe(false);
        payWave(s, 1); payWave(s, 1);
        const stash = u.vars.stash;
        expect(stash).toBe(600);
        expect(applyCommand(s, { c: 'act', p: 'b', uid, act: 'collect' }).ok).toBe(false);
        expect(u.vars.stash).toBe(stash);
        const before = s.players[0]!.cash;
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'collect' }).ok).toBe(true);
        expect(s.players[0]!.cash - before).toBe(stash);
        expect(u.vars.stash).toBe(0);
    });

    it('selling pays out the stash too', () => {
        const s = match(team), uid = put(s, 3), u = s.byUid.get(uid)!;
        payWave(s, 1);
        const stash = u.vars.stash, spent = u.spent, before = s.players[0]!.cash;
        applyCommand(s, { c: 'sell', p: 'a', uid });
        expect(s.players[0]!.cash - before).toBe(stash + Math.round(spent * 0.25));
    });

    it('grows every second while a wave runs, not during prep', () => {
        const s = match(team), uid = put(s, 6), u = s.byUid.get(uid)!;
        const spec = u.stats.mechs.find((x) => x.m === stash)!.spec as never;
        for (let i = 0; i < 30 * 5; i++) stash.tick!(s, u, spec, 1 / 30);
        expect(u.vars.stash).toBe(0); // prep
        s.phase = 'run';
        for (let i = 0; i < 30 * 10; i++) stash.tick!(s, u, spec, 1 / 30);
        expect(u.vars.stash).toBeCloseTo((900 / STASH_WAVE_SECONDS) * 10, 3);
    });

    it('tops a short wave up to one wave of income, and keeps the extra from a long one', () => {
        const s = match(team), uid = put(s, 6), u = s.byUid.get(uid)!;
        const spec = u.stats.mechs.find((x) => x.m === stash)!.spec as never;
        s.phase = 'run';
        for (let i = 0; i < 30 * 10; i++) stash.tick!(s, u, spec, 1 / 30); // skipped after 10 s
        payWave(s, 1);
        expect(u.vars.stash).toBeCloseTo(900, 3);
        u.vars.stash = 0;
        for (let i = 0; i < 30 * 74; i++) stash.tick!(s, u, spec, 1 / 30); // a long wave: two waves' worth
        payWave(s, 1);
        expect(u.vars.stash).toBeCloseTo(1800, 3);
        for (let i = 0; i < 30 * 200; i++) stash.tick!(s, u, spec, 1 / 30);
        expect(u.vars.stash).toBe(2700); // the cap
    });

    it('AJ is out only after a summon, for its time, then waits out the cooldown from the cast', () => {
        const s = match(team), uid = put(s), u = s.byUid.get(uid)!;
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'summon' }).ok).toBe(false); // not during prep
        s.phase = 'run';
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'summon' }).ok).toBe(true);
        expect(u.vars.summonOut).toBe(10); expect(u.vars.summonCd).toBe(25);
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'summon' }).ok).toBe(false);
        for (let i = 0; i < 30 * 11; i++) step(s, 1 / 30);
        expect(u.vars.summonOut).toBe(0);
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'summon' }).ok).toBe(false);
        for (let i = 0; i < 30 * 15; i++) step(s, 1 / 30);
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'summon' }).ok).toBe(true);
    });

    it('AJ shoots only while out, and hits harder with a fuller tree (read live)', () => {
        const s = match(team), uid = put(s, 6), u = s.byUid.get(uid)!;
        s.phase = 'run';
        const e = enemy(s); e.hp = e.max = 1e9; e.x = u.x + 2; e.z = u.z;
        const before = e.hp;
        for (let i = 0; i < 30; i++) step(s, 1 / 30);
        expect(e.hp).toBe(before);
        const dmg = (): number => hitDamage(u, e, u.stats.shape);
        u.vars.stash = 0; // it grew while the wave ran
        const empty = dmg();
        u.vars.stash = 2700;
        expect(dmg()).toBeCloseTo(empty + 108, 5);
        u.vars.stash = 1350; // harvesting mid-summon drops it
        expect(dmg()).toBeCloseTo(empty + 54, 5);
        applyCommand(s, { c: 'act', p: 'a', uid, act: 'summon' });
        s.phase = 'run';
        for (let i = 0; i < 30; i++) step(s, 1 / 30);
        expect(e.hp).toBeLessThan(before);
    });

    it('mechanic actions pass the network check', () => {
        expect(isCommand({ c: 'act', p: 'a', uid: 3, act: 'collect' })).toBe(true);
        expect(isCommand({ c: 'act', p: 'a', uid: 3 })).toBe(false);
        expect(isCommand({ c: 'act', p: 'a', act: 'summon' })).toBe(false);
    });

    it('a unit without the mechanic cannot use its action', () => {
        const s = match(['kenji']);
        s.players[0]!.cash = 99999;
        const [x, z] = spot(s, 0);
        const r = applyCommand(s, { c: 'place', p: 'a', slot: 0, x, z });
        if (!r.ok) throw new Error(r.why);
        const uid = r.uid!;
        expect(applyCommand(s, { c: 'act', p: 'a', uid, act: 'collect' }).ok).toBe(false);
    });

    it("an action name only finds the mechanic's own actions (never Object's)", () => {
        const d = duel('harry');
        for (const act of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
            expect(() => applyCommand(d.s, { c: 'act', p: 'a', uid: d.u.uid, act }), act).not.toThrow();
            expect(applyCommand(d.s, { c: 'act', p: 'a', uid: d.u.uid, act }).ok, act).toBe(false);
        }
    });

    it('an action is refused while it is not ready, even if its run would allow it', () => {
        const d = duel('harry');
        const summon = d.u.stats.mechs.find(({ m }) => m.key === 'summon')!.m.actions!.summon!;
        const run = summon.run;
        let ran = 0;
        summon.run = (...a) => { ran++; return run(...a); };
        try {
            d.s.phase = 'run';
            d.u.vars.summonCd = 5;   // cooling down: not ready
            expect(applyCommand(d.s, { c: 'act', p: 'a', uid: d.u.uid, act: 'summon' })).toEqual({ ok: false, why: 'Not ready yet' });
            expect(ran).toBe(0);
            d.u.vars.summonCd = 0;
            expect(applyCommand(d.s, { c: 'act', p: 'a', uid: d.u.uid, act: 'summon' }).ok).toBe(true);
            expect(ran).toBe(1);
        } finally { summon.run = run; }
    });
});

describe('dozers', () => {
    /** Ajit with an enemy parked in front of him; what he did over `seconds` */
    function nap(seconds: number, level = 0): { attacks: number; naps: number; asleep: number; s: State } {
        const d = duel('ajit', { level, seconds });
        return { attacks: d.u.attacks, naps: d.acts.sleep ?? 0, asleep: d.time.sleep ?? 0, s: d.s };
    }

    it('fall asleep now and then, doing nothing while asleep', () => {
        const r = nap(300);
        expect(r.naps).toBeGreaterThan(0);
        // a nap per ~35% of attacks, 7 s each: well over half the time asleep at level 0
        expect(r.naps / r.attacks).toBeGreaterThan(0.2);
        expect(r.naps / r.attacks).toBeLessThan(0.5);
        expect(r.asleep).toBeGreaterThan(150);
    });

    it('nap less as they are upgraded, with the same damage', () => {
        const low = nap(300, 0), high = nap(300, 6);
        expect(high.attacks).toBeGreaterThan(low.attacks * 2);
        expect(high.asleep).toBeLessThan(low.asleep / 5);
        expect(low.s.units[0]!.stats.damage).toBe(high.s.units[0]!.stats.damage);
    });

    it('nap the same way every run of the same match (the roll is seeded)', () => {
        expect(nap(120).naps).toBe(nap(120).naps);
    });
});

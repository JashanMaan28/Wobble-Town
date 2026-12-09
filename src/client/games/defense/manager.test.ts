import { describe, expect, it } from 'vitest';
import { CATALOG, worldOf } from './content/index';
import { load } from './sim/autoplayer';
import { applyCommand, statsFor } from './core/commands';
import { payWave } from './core/economy';
import { canPlace, upgradeCost } from './core/placement';
import { resolveRules } from './core/rules';
import { createState } from './core/sim';
import type { Enemy, Placed, State } from './core/state';
import { abilityDue, autoOff, skipDue, newFlags, pickUpgrade, readAuto, rowOf, treeFull, upgradesWithin, type AutoSettings } from './manager';

const world = worldOf('blossom')!;
function match(team: string[]): State {
    return createState({
        world, act: world.acts[0]!, hard: false, seed: 7, catalog: CATALOG, rules: resolveRules([]),
        players: [{ id: 'a', name: 'A', team: team.map((u) => load(u)) }, { id: 'b', name: 'B', team: team.map((u) => load(u)) }],
    });
}
function put(s: State, slot: number, p = 'a', level = 0): Placed {
    const pl = s.players.find((x) => x.id === p)!;
    pl.cash = 1e6;
    for (let x = -45; x < 45; x++) for (let z = -28; z < 28; z++) {
        if (!canPlace(s, pl, slot, x, z).ok) continue;
        const r = applyCommand(s, { c: 'place', p, slot, x, z });
        if (!r.ok) throw new Error(r.why);
        const u = s.byUid.get(r.uid!)!;
        for (let i = 0; i < level; i++) applyCommand(s, { c: 'upgrade', p, uid: u.uid });
        return u;
    }
    throw new Error('no spot');
}
const statsAt = (s: State) => (u: Placed, level: number) => statsFor(s, { def: u.def, level, load: u.load });
const auto = (o: Partial<AutoSettings> = {}): AutoSettings => ({ ...autoOff(), upgrade: true, ...o });

describe('autopilot settings', () => {
    it('reads what it saved and ignores junk', () => {
        expect(readAuto(null)).toEqual(autoOff());
        expect(readAuto('not json')).toEqual(autoOff());
        expect(readAuto(JSON.stringify({ upgrade: true, plan: 'power', reserve: 500, skip: 'yes' }))).toEqual({ ...autoOff(), upgrade: true, plan: 'power', reserve: 500 });
        expect(readAuto(JSON.stringify({ plan: 'nope', reserve: 123 }))).toEqual(autoOff());
    });
});

describe('the unit manager', () => {
    it('counts how many upgrades the cash buys', () => {
        const s = match(['kenji', 'mina']), u = put(s, 0);
        const c1 = upgradeCost(s, u)!;
        expect(upgradesWithin(s, u, 0)).toEqual({ n: 0, cost: 0 });
        expect(upgradesWithin(s, u, c1)).toEqual({ n: 1, cost: c1 });
        const all = upgradesWithin(s, u, 1e9);
        let n = 0, cost = 0;
        while (upgradeCost(s, u) !== null) { cost += upgradeCost(s, u)!; applyCommand(s, { c: 'upgrade', p: 'a', uid: u.uid }); n++; }
        expect(all).toEqual({ n, cost });
    });

    it('picks the cheapest affordable upgrade, keeps the reserve, and skips held units', () => {
        const s = match(['kenji', 'mina']), a = put(s, 0, 'a', 2), b = put(s, 1);
        put(s, 0, 'b');   // someone else's: never mine to upgrade
        const f = newFlags();
        // units start held: nothing to upgrade until they are put in auto-upgrade
        expect(pickUpgrade(s, 'a', 1e6, auto(), f, statsAt(s))).toBe(null);
        f.auto.add(a.uid); f.auto.add(b.uid);
        const cheap = [a, b].sort((x, y) => upgradeCost(s, x)! - upgradeCost(s, y)!)[0]!;
        expect(pickUpgrade(s, 'a', 1e6, auto(), f, statsAt(s))).toBe(cheap);
        expect(pickUpgrade(s, 'a', upgradeCost(s, cheap)! - 1, auto(), f, statsAt(s))).toBe(null);
        expect(pickUpgrade(s, 'a', upgradeCost(s, cheap)! + 100, auto({ reserve: 250 }), f, statsAt(s))).toBe(null);
        f.auto.delete(cheap.uid);
        expect(pickUpgrade(s, 'a', 1e6, auto(), f, statsAt(s))).toBe(cheap === a ? b : a);
        f.auto.clear();
        expect(pickUpgrade(s, 'a', 1e6, auto(), f, statsAt(s))).toBe(null);
    });

    it('evens levels out, and saves up for a focused unit', () => {
        const s = match(['kenji', 'mina']), a = put(s, 0, 'a', 3), b = put(s, 1);
        const f = newFlags();
        f.auto.add(a.uid); f.auto.add(b.uid);
        expect(pickUpgrade(s, 'a', 1e6, auto({ plan: 'even' }), f, statsAt(s))).toBe(b);
        f.focus.add(a.uid);
        expect(pickUpgrade(s, 'a', 1e6, auto({ plan: 'even' }), f, statsAt(s))).toBe(a);
        // can't afford the focused one: wait for it instead of spending on the other
        expect(pickUpgrade(s, 'a', upgradeCost(s, a)! - 1, auto({ plan: 'even' }), f, statsAt(s))).toBe(null);
    });

    it('the power plan prefers damage over farms', () => {
        const s = match(['kenji', 'bo']);
        const fighter = put(s, 0), farm = put(s, 1);
        expect(farm.def.kind).toBe('farm');
        const f = newFlags();
        f.auto.add(fighter.uid); f.auto.add(farm.uid);
        expect(pickUpgrade(s, 'a', 1e6, auto({ plan: 'power' }), f, statsAt(s))).toBe(fighter);
    });

    it('knows when a tree is full and an ability is due', () => {
        const s = match(['harry', 'kenji']), u = put(s, 0, 'a', 3);
        expect(treeFull(u)).toBe(false);
        for (let i = 0; i < 20; i++) payWave(s, 1);
        expect(treeFull(u)).toBe(true);
        applyCommand(s, { c: 'collect', p: 'a', uid: u.uid });
        expect(treeFull(u)).toBe(false);

        expect(abilityDue(s, u)).toBe(false);   // prep: no wave on
        s.phase = 'run';
        expect(abilityDue(s, u)).toBe(false);   // nothing to hit
        s.enemies.push({ dead: false } as Enemy);
        expect(abilityDue(s, u)).toBe(true);
        applyCommand(s, { c: 'summon', p: 'a', uid: u.uid });
        expect(abilityDue(s, u)).toBe(false);
    });

    it('auto-skip votes once a wave, even while the vote has not shown up yet', () => {
        const s = match(['kenji']);
        expect(s.phase).toBe('prep');
        expect(skipDue(s, false, -1)).toBe(true);      // the countdown before wave 1
        expect(skipDue(s, false, s.wave)).toBe(false); // voted; the mirror hasn't seen it: don't take it back
        expect(skipDue(s, true, -1)).toBe(false);      // already counted
        const voted = s.wave;
        s.phase = 'run'; s.wave = 1;                   // a new wave: votes were reset
        expect(skipDue(s, false, voted)).toBe(true);
        s.phase = 'won';
        expect(skipDue(s, false, voted)).toBe(false);
    });

    it('a row shows what the card shows, and only my rows can be upgraded', () => {
        const s = match(['harry', 'kenji']), mine = put(s, 1, 'a', 1), tree = put(s, 0), theirs = put(s, 1, 'b');
        const f = newFlags();
        f.focus.add(mine.uid); f.auto.add(mine.uid);
        expect(rowOf(s, tree, 'a', 0, f, 0).auto).toBe(false);   // held until added
        const r = rowOf(s, mine, 'a', 1e6, f, 10);
        expect(r).toMatchObject({ uid: mine.uid, mine: true, level: 1, focus: true, auto: true, targets: true, sell: 10, ability: null, tree: null });
        expect(r.dps).toBeGreaterThan(0);
        expect(r.max.n).toBeGreaterThan(0);
        const t = rowOf(s, tree, 'a', 0, f, 0);
        expect(t.targets).toBe(false);
        expect(t.tree).not.toBe(null);
        expect(t.ability).toMatchObject({ ready: true, wait: 0 });
        expect(rowOf(s, theirs, 'a', 1e6, f, 0)).toMatchObject({ mine: false, owner: 'B', max: { n: 0, cost: 0 } });
    });
});

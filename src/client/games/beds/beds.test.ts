// Wobble Beds without a screen: the block rules, the world snapshot, generators and the shop, damage, knockback
// and the void, beds and eliminations, who wins, teams with parties and the roster, the state frames, the sim's
// ordering of block changes (two players in the same cell at once), the sim leaving, the bots' decisions, and
// the chunk mesher.

import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar/items';
import type { LobbyPlayer } from '../types';
import { bedSide, botBlockKey, defCells, islePt, lanePt, planPath, rushBlocks, shopPick, toolFor, whereIs } from './bots';
import { B, BLOCKS, HP, INTRO, MAXB, MINB, N, RESPAWN, VOID_Y, Y0 } from './constants';
import { BedsGame, noInput, type Hooks } from './game';
import { applyWorld, cellOf, encodeWorld, Grid, idx, isWorldSnap } from './grid';
import { genMap, MID, THEME_IDS, THEMES, type Layout, type TeamLayout } from './map';
import { fitTeams, MAP_INFO, mapsFor } from './mapinfo';
import { meshChunk } from './mesher';
import { decodeState, emptyState, encodeState, FL, InterpBuffer, isState } from './netcode';
import { phys } from './physics';
import { buildRoster, formTeams, normCfg, themeOf } from './roster';
import {
    afterDeath, armorRed, breakTime, buy, buyUpg, genRate, GEN_CAP, meleeHit, newInv, newRes, newUps, price, SHOP_BY, takeDamage, winnerAtTime, winnerNow, type Holder,
} from './rules';

let now = 1000;
function hooks(o: Partial<Hooks> = {}): Hooks {
    const f = () => {};
    return { send: null, isSim: () => true, simId: () => 'me', tone: f, noise: f, sfx: f, bits: f, burst: f, part: f, boom: f, feed: f, msg: f, toast: f, shake: f, hurt: f, myDeath: f, ended: f, now: () => now, ...o };
}
const roster4 = (me = 'me') => [0, 1, 2, 3].map((t) => ({ id: t === 0 ? me : 'bot' + t, name: t === 0 ? 'Me' : 'Bot ' + t, bot: t !== 0, team: t }));
function solo(h: Partial<Hooks> = {}) {
    const g = new BedsGame({ theme: 'meadow', nTeams: 4, diff: 'normal', roster: roster4(), me: 'me', watching: false }, hooks(h));
    for (const e of g.ents) if (e.bot) e.bot = null;   // the bots stand still unless a test wants them
    return g;
}
const play = (g: BedsGame) => { g.clock = INTRO + 0.01; g.step(1 / 60, noInput()); };
const same = (a: Uint8Array, b: Uint8Array) => { expect(a.length).toBe(b.length); let d = -1; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { d = i; break; } expect(d).toBe(-1); };
const holder = (o: Partial<Holder> = {}): Holder => ({ alive: true, inv: newInv(), res: newRes(), armor: 0, held: 'sword', team: 0, ...o });

/** every map with every team count it's made for (and the other count too: the grid must still be sound) */
const ALL_MAPS = THEME_IDS.flatMap((th) => [2, 4].map((n) => ({ th, n, made: MAP_INFO[th].teams.includes(n as 2 | 4) })));
const fl = Math.floor;
/** somewhere a person can stand: a solid floor and two free cells above it */
const standable = (g: Grid, x: number, z: number): boolean => g.solidH(x, Y0 - 1, z) >= 1 && !g.get(x, Y0, z) && !g.get(x, Y0 + 1, z);
/** every cell you can walk to from (x, z) without building, on the island's top */
function walkable(g: Grid, x: number, z: number): Set<number> {
    const seen = new Set<number>(), todo = [[x, z]];
    while (todo.length) {
        const [i, k] = todo.pop()!;
        if (i! < 0 || k! < 0 || i! >= N || k! >= N || seen.has(i! + N * k!) || !standable(g, i!, k!)) continue;
        seen.add(i! + N * k!);
        todo.push([i! + 1, k!], [i! - 1, k!], [i!, k! + 1], [i!, k! - 1]);
    }
    return seen;
}
const reaches = (s: Set<number>, x: number, z: number) => s.has(fl(x) + N * fl(z));

describe('the map', () => {
    it('builds islands, beds and generators the same way every time', () => {
        for (const { th, n } of ALL_MAPS) {
            const a = new Grid(), b = new Grid();
            const L = genMap(a, th, n); genMap(b, th, n);
            same(a.v, b.v);
            expect(L.teams.length).toBe(n);
            expect(L.gens.filter((x) => x.kind === 'dia').length).toBeGreaterThanOrEqual(2);
            expect(L.gens.filter((x) => x.kind === 'em').length).toBeGreaterThanOrEqual(1);
            for (const T of L.teams) {
                for (const c of T.bed) expect(BLOCKS[a.v[c]!]!.kind).toBe('bed');
                // you stand on the island at the spawn
                expect(a.get(Math.floor(T.spawn.x), Y0 - 1, Math.floor(T.spawn.z))).not.toBe(0);
            }
        }
        // the classic three keep their layout: four diamond islands, two emeralds
        for (const th of ['meadow', 'frost', 'mesa'] as const) {
            const L = genMap(new Grid(), th, 4);
            expect([L.gens.filter((x) => x.kind === 'dia').length, L.gens.filter((x) => x.kind === 'em').length]).toEqual([4, 2]);
        }
    });

    it('every map puts beds, spawns, shopkeepers and generators on solid ground you can walk between', () => {
        for (const { th, n } of ALL_MAPS) {
            const g = new Grid(), L = genMap(g, th, n), where = `${th} with ${n} teams`;
            for (const T of L.teams) {
                for (const p of [T.spawn, T.shop, T.upg, T.gen, T.bedPos]) {
                    expect(p.x > 1 && p.x < N - 1 && p.z > 1 && p.z < N - 1, where).toBe(true);
                    expect(p.y, where).toBe(Y0);
                }
                // the bed lies on the floor, the long way out from the middle
                for (const c of T.bed) { const [i, j, k] = cellOf(c); expect(j).toBe(Y0); expect(g.solidH(i, Y0 - 1, k), where).toBe(1); }
                expect(T.bedPos.x - T.center.x + T.dir.x * 4.5, where).toBeCloseTo(0);
                expect(T.bedPos.z - T.center.z + T.dir.z * 4.5, where).toBeCloseTo(0);
                // spawn, shopkeepers, generator pad: standing room, all joined up on foot, the bed reachable
                const on = walkable(g, fl(T.spawn.x), fl(T.spawn.z));
                expect(on.size, where).toBeGreaterThan(80);
                for (const p of [T.shop, T.upg, T.gen, T.edge]) expect(reaches(on, p.x, p.z), `${where}: team ${T.t} at ${p.x},${p.z}`).toBe(true);
                expect(T.bed.some((c) => { const [i, , k] = cellOf(c); return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => reaches(on, i + a!, k + b!)); }), where).toBe(true);
                expect(g.get(fl(T.gen.x), Y0 - 1, fl(T.gen.z))).toBe(B.METAL);
                // nothing in the way where the bots walk round their bed and out to the lane
                for (let a = -6.5; a <= 1.5; a += 1) for (const l of [-3, 3]) { const p = islePt(T, a, l); expect(reaches(on, p.x, p.z), `${where}: team ${T.t} path ${a},${l}`).toBe(true); }
                for (const s of [T.reach - 3, T.reach - 2, T.reach - 4.5]) { const p = lanePt(T, s); expect(reaches(on, p.x, p.z), `${where}: team ${T.t} lane at ${s}`).toBe(true); }
                // the island is inside the grid with room to build round it
                expect(T.reach + T.hu, where).toBeLessThanOrEqual(N / 2 - 3);
            }
            // generators sit on their block, in the floor
            for (const G of L.gens) expect(g.get(fl(G.x), Y0 - 1, fl(G.z)), where).toBe(G.kind === 'dia' ? B.DIAB : B.EMB);
            // nothing stands higher than you can build or lower than you fall
            for (let c = 0; c < g.v.length; c++) if (g.v[c]) { const [, j] = cellOf(c); expect(j >= VOID_Y && j < MAXB, where).toBe(true); }
        }
    });

    it('keeps the lanes and the middle clear, so bots can bridge out and cross', () => {
        for (const { th, n, made } of ALL_MAPS) {
            const g = new Grid(), L: Layout = genMap(g, th, n), where = `${th} with ${n} teams`;
            // the middle's centre is open ground (the bots cross it between the lanes' ends)
            const mid = walkable(g, MID, MID);
            for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) expect(reaches(mid, MID + x + 0.5, MID + z + 0.5), `${where}: middle ${x},${z}`).toBe(true);
            for (const T of L.teams) {
                // the lane from the middle to the island: never blocked at body height, solid or bridgeable all the way
                for (let s = 3; s <= T.reach - 3; s++) {
                    const p = lanePt(T, s), i = fl(p.x), k = fl(p.z);
                    expect(!g.get(i, Y0, k) && !g.get(i, Y0 + 1, k), `${where}: team ${T.t} lane at ${s}`).toBe(true);
                    expect(!g.get(i, Y0 - 1, k) || g.solidH(i, Y0 - 1, k) >= 1).toBe(true);
                }
                // the lane's start is on the middle island, and the gap the bots plan for is about what they'll cross
                expect(reaches(mid, lanePt(T, 3).x, lanePt(T, 3).z), where).toBe(true);
                let gap = 0; for (let s = 3; s <= T.reach - 3; s++) { const p = lanePt(T, s); if (!g.get(fl(p.x), Y0 - 1, fl(p.z))) gap++; }
                if (made) expect(Math.abs(gap - T.gap), where).toBeLessThanOrEqual(2);
                expect(rushBlocks(T)).toBeGreaterThan(T.gap);
                // where the bots say things are
                expect(whereIs(L.teams, T.center), where).toEqual({ k: 'island', t: T.t });
                expect(whereIs(L.teams, lanePt(T, T.reach - T.hu - T.gap / 2)), where).toEqual({ k: 'lane', t: T.t });
                expect(whereIs(L.teams, bedSide(T)), where).toEqual({ k: 'island', t: T.t });
            }
            expect(whereIs(L.teams, { x: MID + 0.5, z: MID + 0.5 }), where).toEqual({ k: 'mid' });
        }
    });

    it('offers each map with the team counts it is made for', () => {
        for (const th of THEME_IDS) {
            const info = MAP_INFO[th];
            expect(info.teams.length).toBeGreaterThan(0);
            expect(THEMES[th].n).toBe(info.n);
            for (const n of [2, 4] as const) {
                const cfg = normCfg({ map: th, teams: n });
                expect(info.teams).toContain(cfg.teams);
                expect(cfg.teams).toBe(fitTeams(th, n));
                if (info.teams.includes(n)) expect(cfg.teams).toBe(n);
            }
        }
        expect(normCfg({ map: 'ember', teams: 2 }).teams).toBe(4);
        expect(normCfg({ map: 'oasis', teams: 4 }).teams).toBe(2);
        expect(normCfg({ map: 'random', teams: 2 }).teams).toBe(2);
        // random only picks maps made for the team count
        for (let seed = 0; seed < 40; seed++) {
            expect(mapsFor(2)).toContain(themeOf(normCfg({ map: 'random', teams: 2 }), seed));
            expect(mapsFor(4)).toContain(themeOf(normCfg({ map: 'random', teams: 4 }), seed));
        }
        expect(mapsFor(2)).not.toContain('ember');
        expect(mapsFor(4)).not.toContain('oasis');
        expect(new Set(Array.from({ length: 40 }, (_, s) => themeOf(normCfg({ map: 'random', teams: 4 }), s))).size).toBe(mapsFor(4).length);
        // the roster follows the map's team count
        expect(new Set(buildRoster({ cfg: { map: 'oasis', teams: 4, size: 1 }, players: [], seed: 3 }).map((e) => e.team)).size).toBe(2);
    });

    it('uses only blocks that exist, and the new ones can never be broken', () => {
        for (const id of [B.NETHERRACK, B.MAGMA, B.BASALT, B.GLOWSTONE, B.MARBLE, B.JGRASS, B.MOSSY, B.CAP_RED, B.CAP_BROWN, B.STEM, B.CHISELED, B.LAPIS, B.CLOUD]) {
            expect(BLOCKS[id]!.kind).toBe('map');
            expect(BLOCKS[id]!.tex.every((t) => t >= 0 && t < 64)).toBe(true);
            expect(breakTime(holder({ held: 'pick', inv: { ...newInv(), pick: 4 } }), id, newUps())).toBe(Infinity);
        }
        for (const { th, n } of ALL_MAPS) { const g = new Grid(); genMap(g, th, n); for (const id of new Set(g.v)) if (id) expect(BLOCKS[id], `${th}: block ${id}`).toBeTruthy(); }
    });
});

describe('blocks', () => {
    it('places only next to something, inside the height limits, never on a generator or a spawn or a person', () => {
        const g = solo(), T = g.teams[0]!, me = g.me!;
        // floating in the void: nothing to stick to
        expect(g.canPlace(2, 30, 2)).toBe(false);
        // on top of the middle island
        expect(g.canPlace(MID, Y0, MID)).toBe(true);
        expect(g.canPlace(MID, 52, MID)).toBe(false);
        // the generator pad and the spawn are kept clear
        expect(g.canPlace(Math.floor(T.gen.x), Y0, Math.floor(T.gen.z))).toBe(false);
        expect(g.canPlace(Math.floor(T.spawn.x), Y0, Math.floor(T.spawn.z))).toBe(false);
        // not inside someone
        me.pos.set(MID + 0.5, Y0, MID + 0.5);
        expect(g.canPlace(MID, Y0, MID)).toBe(false);
        expect(g.canPlace(MID, Y0 + 2, MID)).toBe(true === g.grid.hasNeighbor(MID, Y0 + 2, MID));
    });

    it('placing spends a block of your team colour; breaking takes the right time with the right tool', () => {
        const g = solo(), me = g.me!;
        me.inv.wool = 2;
        expect(g.place(me, MID, Y0, MID, 'wool')).toBe(true);
        expect(g.grid.get(MID, Y0, MID)).toBe(B.WOOL + me.team);
        expect(me.inv.wool).toBe(1);
        expect(g.place(me, MID, Y0, MID, 'wool')).toBe(false);
        const ups = newUps(), e = holder();
        expect(breakTime(e, B.WOOL + 1, ups)).toBe(0.6);   // a sword cuts wool
        e.held = 'shears'; e.inv.shears = 1; expect(breakTime(e, B.WOOL + 1, ups)).toBe(0.22);
        e.held = 'pick'; expect(breakTime(e, B.BRICK, ups)).toBe(7.5);
        e.inv.pick = 4; expect(breakTime(e, B.BRICK, ups)).toBe(0.45);
        expect(breakTime(e, B.OBSIDIAN, ups)).toBe(9);
        ups.haste = 2; expect(breakTime(e, B.OBSIDIAN, ups)).toBeCloseTo(9 / 1.5);
        expect(breakTime(e, B.GRASS, ups)).toBe(Infinity);
        expect(breakTime(e, B.BED + 0, ups)).toBe(Infinity);   // your own bed
        expect(breakTime(e, B.BED + 1, ups)).toBeCloseTo(0.8 / 1.5);
        // mining until it gives
        g.place(me, MID + 1, Y0, MID, 'wool');
        const c = idx(MID + 1, Y0, MID);
        for (let n = 0; n < 40; n++) g.mineStep(me, 1 / 60, { i: MID + 1, j: Y0, k: MID, c, id: B.WOOL });
        expect(g.grid.get(MID + 1, Y0, MID)).toBe(0);
    });

    it('explosions break wool and planks (TNT: brick too) but not what blast glass shields', () => {
        const g = solo();
        for (let i = 0; i < 4; i++) g.grid.set(MID + i, Y0, MID, B.WOOL);
        g.grid.set(MID + 5, Y0, MID, B.BRICK);
        let cells = g.blastCells(MID + 0.5, Y0 + 0.5, MID + 0.5, 'fire');
        expect(cells).toContain(idx(MID, Y0, MID));
        expect(cells).not.toContain(idx(MID + 5, Y0, MID));
        g.grid.set(MID + 1, Y0, MID, B.GLASS);
        cells = g.blastCells(MID + 0.5, Y0 + 0.5, MID + 0.5, 'tnt');
        expect(cells).not.toContain(idx(MID + 2, Y0, MID));   // behind the glass
        expect(cells).not.toContain(idx(MID + 1, Y0, MID));   // the glass itself
    });
});

describe('the world snapshot', () => {
    it('sends only what changed and rebuilds the same world', () => {
        const base = new Grid(), cur = new Grid(), out = new Grid();
        genMap(base, 'frost', 4); genMap(cur, 'frost', 4); genMap(out, 'frost', 4);
        cur.set(10, 30, 11, B.WOOL + 2); cur.set(MID, 29, MID, 0); cur.set(127, 63, 127, B.OBSIDIAN);
        for (let i = 0; i < 500; i++) cur.set(20 + (i % 40), 31 + (i % 7), 60, B.PLANKS);
        const b = encodeWorld(cur.v, base.v);
        expect(isWorldSnap(b)).toBe(true);
        expect(b.length).toBeLessThan(5 + 504 * 4 + 1);
        expect(applyWorld(b, out)).toBe(true);
        same(out.v, cur.v);
        // the meshes that changed are marked
        expect(out.dirty.size).toBeGreaterThan(0);
        expect(applyWorld(b.slice(0, 7), new Grid())).toBe(false);
        // sent again later onto a grid that has moved on: cells the snapshot doesn't list go back to the map
        out.set(5, 40, 5, B.WOOL); out.set(10, 30, 11, 0);
        expect(applyWorld(b, out, base.v)).toBe(true);
        same(out.v, cur.v);
    });
});

describe('generators and the shop', () => {
    it('make iron and gold on islands, diamonds and emeralds faster as the match goes on, up to a cap', () => {
        expect(genRate('team', 'iron', 0, 0)).toBe(1);
        expect(genRate('team', 'gold', 0, 3)).toBeCloseTo(5.5 / 2.6);
        expect([0, 200, 600].map((t) => genRate('dia', 'dia', t, 0))).toEqual([28, 21, 14]);
        expect([0, 400, 800].map((t) => genRate('em', 'em', t, 0))).toEqual([52, 40, 28]);
        const g = solo(), G = g.gens[0]!;
        play(g);
        for (let n = 0; n < 60 * 10; n++) g.step(1 / 60, noInput());
        expect(G.r.iron).toBeGreaterThanOrEqual(9);
        expect(G.r.gold).toBe(1);
        for (let n = 0; n < 60 * 60; n++) g.step(1 / 60, noInput());
        expect(G.r.iron).toBe(GEN_CAP.iron);
        // walk onto the pad and take the pile
        const me = g.me!; me.pos.set(G.x, G.y, G.z);
        g.step(1 / 60, noInput());
        expect(me.res.iron).toBeGreaterThanOrEqual(GEN_CAP.iron);
        expect(G.r.iron).toBe(0);
    });

    it('buys blocks, swords, armour, tools by tier and team upgrades', () => {
        const e = holder({ res: { iron: 30, gold: 10, dia: 5, em: 6 } });
        expect(buy(e, 'wool')).toBe('');
        expect(e.inv.wool).toBe(16); expect(e.res.iron).toBe(26);
        expect(buy(e, 'sword2')).toBe('');
        expect(price(e, SHOP_BY.sword1!)).toBeNull();
        expect(buy(e, 'sword1')).toBe('You already have that');
        expect(buy(e, 'pick')).toBe(''); expect(e.inv.pick).toBe(1);
        expect(buy(e, 'pick')).toBe(''); expect(e.inv.pick).toBe(2);
        expect(price(e, SHOP_BY.pick!)).toEqual(['gold', 3]);
        expect(buy(e, 'armor3')).toBe(''); expect(e.armor).toBe(3);
        expect(buy(e, 'obsidian')).toMatch(/more emerald/);
        const ups = newUps();
        expect(buyUpg(e, ups, 'sharp')).toBe(''); expect(ups.sharp).toBe(1);
        expect(buyUpg(e, ups, 'sharp')).toBe('Already maxed');
        expect(buyUpg(e, ups, 'prot')).toMatch(/1 more diamond$/);
        // dying keeps armour, shears and one tier less of each tool
        e.inv.axe = 1; e.inv.shears = 1;
        const kept = afterDeath(e.inv);
        expect(kept).toMatchObject({ pick: 1, axe: 1, shears: 1, wool: 0, sword: 0 });
    });
});

describe('fighting', () => {
    it('armour and extra health soak damage; falls and the void ignore armour', () => {
        const ups = newUps();
        expect(armorRed(0, ups)).toBe(0.2);
        ups.prot = 3; expect(armorRed(3, ups)).toBe(0.85);
        const t = { hp: 20, abs: 4, armor: 0 };
        takeDamage(t, 10, 'melee', newUps());
        expect(t.abs).toBe(0); expect(t.hp).toBe(16);
        const f = { hp: 20, abs: 0, armor: 3 };
        takeDamage(f, 5, 'fall', newUps()); expect(f.hp).toBe(15);
    });

    it('a hit pushes them away, harder when sprinting, much harder with the bonk stick; falling hits are critical', () => {
        const a = meleeHit({ held: 'sword', sprint: false, grounded: true, vy: 0 }, 4, 1, 0);
        expect(a).toMatchObject({ dmg: 4, crit: false, kx: 7, ky: 6.2, kz: 0 });
        expect(meleeHit({ held: 'sword', sprint: true, grounded: true, vy: 0 }, 4, 0, -2).kz).toBeCloseTo(-9.6);
        expect(meleeHit({ held: 'stick', sprint: false, grounded: true, vy: 0 }, 1, 1, 0)).toMatchObject({ kx: 17, ky: 8.5 });
        expect(meleeHit({ held: 'sword', sprint: false, grounded: false, vy: -3 }, 4, 1, 0)).toMatchObject({ dmg: 6, crit: true });
    });

    it('hits hurt, knock back and can\'t land twice in a blink; the void kills; the killer takes your resources', () => {
        const g = solo(), me = g.me!, bot = g.ents[1]!;
        play(g);
        me.pos.set(MID + 0.5, Y0, MID + 0.5); bot.pos.set(MID + 2, Y0, MID + 0.5); bot.spawnT = 0;
        expect(g.attack(me, bot)).toBe(true);
        expect(bot.hp).toBeCloseTo(HP - 4 * 0.8);
        expect(bot.vel.x).toBeGreaterThan(5);
        me.swingCD = 0;
        g.attack(me, bot);
        expect(bot.hp).toBeCloseTo(HP - 4 * 0.8);   // still flinching
        // knocked off the edge: the killer gets the credit and whatever they carried
        bot.res.iron = 7; bot.pos.set(MID + 0.5, VOID_Y - 1, 10); bot.vel.set(0, 0, 0);
        g.step(1 / 60, noInput());
        expect(bot.alive).toBe(false);
        expect(me.kills).toBe(1);
        expect(me.res.iron).toBe(7);
        expect(bot.res.iron).toBe(0);
        expect(bot.out).toBe(false);
        expect(bot.respawnT).toBeCloseTo(RESPAWN, 0);
        for (let n = 0; n < 60 * 6; n++) g.step(1 / 60, noInput());
        expect(bot.alive).toBe(true);
    });

    it('walking, jumping and landing on the grid; a long fall hurts', () => {
        const g = solo(), me = g.me!;
        me.pos.set(MID + 0.5, Y0 + 10, MID + 0.5); me.vel.set(0, 0, 0); me.grounded = false; me.fallTop = me.pos.y;
        let fell = 0;
        for (let n = 0; n < 120 && !fell; n++) fell = phys(g.grid, me, 1 / 60, 0, 0, false, false, false);
        expect(me.pos.y).toBeCloseTo(Y0, 3);
        expect(fell).toBeGreaterThan(9);
        // sneaking doesn't walk off the edge
        const T = g.teams[0]!; me.pos.set(T.edge.x, Y0, T.edge.z); me.grounded = true;
        const dx = T.edge.x - T.center.x, dz = T.edge.z - T.center.z, l = Math.hypot(dx, dz);
        for (let n = 0; n < 120; n++) phys(g.grid, me, 1 / 60, dx / l, dz / l, false, true, false);
        expect(me.pos.y).toBeCloseTo(Y0, 3);
    });
});

describe('beds and the end', () => {
    it('a broken bed means the next death is final; the last team standing wins', () => {
        const ended: number[] = [];
        const g = solo({ ended: (w) => ended.push(w) });
        play(g);
        const me = g.me!;
        g.bedBroken(1, me.i);
        expect(g.teams[1]!.bedAlive).toBe(false);
        expect(me.beds).toBe(1);
        for (const c of g.teams[1]!.bed) expect(g.grid.v[c]).toBe(0);
        const b1 = g.ents[1]!; b1.pos.y = 0; g.step(1 / 60, noInput());
        expect(b1.out).toBe(true);
        expect(g.teams[1]!.elim).toBe(true);
        expect(ended).toEqual([]);
        for (const t of [2, 3]) { g.bedBroken(t, -1); const e = g.ents[t]!; e.pos.y = 0; }
        g.step(1 / 60, noInput());
        expect(ended).toEqual([0]);
        expect(g.over).toBe(true);
    });

    it('breaking an enemy bed by mining it', () => {
        const g = solo(), me = g.me!, T = g.teams[1]!;
        play(g);
        const [i, j, k] = cellOf(T.bed[0]);
        for (let n = 0; n < 60; n++) g.mineStep(me, 1 / 60, { i, j, k, c: T.bed[0], id: B.BED + 1 });
        expect(T.bedAlive).toBe(false);
    });

    it('who wins', () => {
        const teams = [0, 1, 2].map((t) => ({ t, bedAlive: false, elim: t === 2 }));
        expect(winnerNow(teams)).toBeNull();
        teams[1]!.elim = true; expect(winnerNow(teams)).toBe(0);
        teams[0]!.elim = true; expect(winnerNow(teams)).toBe(-1);
        const T2 = [{ t: 0, bedAlive: true, elim: false }, { t: 1, bedAlive: false, elim: false }];
        const ents = [{ team: 0, alive: true, out: false, gone: false }, { team: 1, alive: true, out: false, gone: false }, { team: 1, alive: true, out: false, gone: false }];
        expect(winnerAtTime(T2, ents)).toBe(1);
        ents[2]!.alive = false; expect(winnerAtTime(T2, ents)).toBe(-1);
    });

    it('the beds break and the game ends on the clock', () => {
        const ended: number[] = [];
        const g = solo({ ended: (w) => ended.push(w) });
        play(g);
        g.clock = INTRO + 1080.5; for (let n = 0; n < 8; n++) g.step(1 / 60, noInput());   // one event a step
        expect(g.teams.every((T) => !T.bedAlive)).toBe(true);
        g.clock = INTRO + 1440.5; for (let n = 0; n < 3; n++) g.step(1 / 60, noInput());
        expect(ended).toEqual([-1]);
    });
});

describe('teams and the roster', () => {
    const p = (id: string, party: string | null = null): LobbyPlayer => ({ id, name: 'P' + id, pick: {}, party, av: randomAvatar(id, () => 0.5) });
    it('keeps parties together while there is room', () => {
        const t = formTeams(['a', 'b', 'c', 'd'], { a: null, b: 'x', c: null, d: 'x' }, 2, 2);
        expect(t.b).toBe(t.d);
        expect(t.a).not.toBe(t.b);
        const big = formTeams(['a', 'b', 'c'], { a: 'x', b: 'x', c: 'x' }, 2, 2);
        expect(Object.values(big).sort()).toEqual([0, 0, 1]);
    });
    it('fills every team with bots, the same for everyone', () => {
        const cfg = { map: 'random', teams: 4, size: 3, diff: 'hard' } as Record<string, Json>;
        const players = [p('a'), p('b', 'q'), p('c', 'q')];
        const r1 = buildRoster({ cfg, players, seed: 42 }), r2 = buildRoster({ cfg, players, seed: 42 });
        expect(r1).toEqual(r2);
        expect(r1.length).toBe(12);
        expect(r1.filter((e) => e.bot).length).toBe(9);
        expect(r1.find((e) => e.id === 'b')!.team).toBe(r1.find((e) => e.id === 'c')!.team);
        for (let t = 0; t < 4; t++) expect(r1.filter((e) => e.team === t).length).toBe(3);
        expect(new Set(r1.map((e) => e.id)).size).toBe(12);
        expect(normCfg({ teams: 3, size: 9, diff: 'x', map: 'moon' })).toEqual({ map: 'meadow', teams: 4, size: 1, diff: 'normal' });
        expect(THEME_IDS).toContain(themeOf(normCfg(cfg), 7));
        expect(buildRoster({ cfg: { teams: 2, size: 1 }, players: [p('a'), p('b'), p('c')], seed: 1 }).length).toBe(2);
    });
});

describe('state frames', () => {
    it('round trip', () => {
        const s = { ...emptyState(), i: 7, x: 64.25, y: 30.5, z: 12.75, vx: -3.2, vy: 8.7, vz: 0.1, yaw: 2.5, pitch: -1.1, fl: FL.sneak | FL.alive, held: 'pick' as const, tier: 3, armor: 2, hp: 13.5, abs: 3.2, sw: 300 };
        const b = encodeState(12345, [s, { ...s, i: 2, held: 'wool' as const }]);
        expect(isState(b)).toBe(true);
        const d = decodeState(b)!;
        expect(d.t).toBe(12345);
        expect(d.list[0]).toMatchObject({ i: 7, held: 'pick', tier: 3, armor: 2, fl: FL.sneak | FL.alive, sw: 300 & 255 });
        expect(d.list[0]!.x).toBeCloseTo(64.25, 2); expect(d.list[0]!.pitch).toBeCloseTo(-1.1, 3); expect(d.list[0]!.hp).toBeCloseTo(13.5, 1);
        expect(d.list[1]!.held).toBe('wool');
        expect(decodeState(b.slice(0, 10))).toBeNull();
        const ib = new InterpBuffer(), out = emptyState();
        ib.push('p', 0, 1000, { ...s, x: 0 }); ib.push('p', 50, 1050, { ...s, x: 1 }); ib.push('p', 100, 1100, { ...s, x: 2 });
        expect(ib.sample(1100 + ib.delay - 25, out)).toBe(true);
        expect(out.x).toBeGreaterThan(1.2); expect(out.x).toBeLessThan(1.8);
    });
});

// three games joined by a message hub: the sim 's', and players 'a' and 'b'
function trio() {
    const ids = ['s', 'a', 'b'];
    const roster = [{ id: 's', name: 'S', bot: false, team: 0 }, { id: 'a', name: 'A', bot: false, team: 1 }, { id: 'b', name: 'B', bot: false, team: 2 }, { id: 'bot1', name: 'Bot', bot: true, team: 3 }];
    const q: { from: string; to: string; d: Json }[] = [];
    let sim = 's';
    const games: Record<string, BedsGame> = {};
    for (const id of ids) {
        games[id] = new BedsGame({ theme: 'meadow', nTeams: 4, diff: 'normal', roster, me: id, watching: false }, hooks({
            send: (d, to) => { for (const t of ids) if (t !== id && (!to || to === t)) q.push({ from: id, to: t, d: JSON.parse(JSON.stringify(d)) }); },
            isSim: () => id === sim, simId: () => sim,
        }));
        games[id]!.clock = INTRO + 1;
        for (const e of games[id]!.ents) if (e.bot) e.bot = null;
    }
    /** deliver what's queued, messages from `first` before the others */
    const deliver = (first?: string) => {
        for (let round = 0; round < 6 && q.length; round++) {
            const now = q.splice(0, q.length).sort((x, y) => (x.from === first ? -1 : 0) - (y.from === first ? -1 : 0));
            for (const m of now) if (games[m.to]) games[m.to]!.got(m.from, m.d as Record<string, Json>);
            for (const id of ids) games[id]?.step(1 / 60, noInput());
        }
    };
    /** every game sends the states of the characters it runs (the scene does it 20 times a second) */
    let st = 0;
    const sync = () => {
        st += 50;
        for (const id of ids) {
            const g = games[id]; if (!g) continue;
            const list = g.ents.filter((e) => e.local).map((e) => g.stateOf(e));
            for (const t of ids) if (t !== id) games[t]?.gotStates(id, st, now, list);
        }
    };
    /** someone moves (on their own game) and everyone hears where they are */
    const put = (id: string, x: number, y: number, z: number) => { games[id]!.me!.pos.set(x, y, z); sync(); };
    return { games, deliver, setSim: (s: string) => { sim = s; }, q, sync, put };
}

describe('online: block changes go through the sim', () => {
    it('two players putting a block in the same cell at once: the first to reach the sim wins on every screen', () => {
        const { games, deliver, put } = trio();
        const A = games.a!, Bg = games.b!, S = games.s!;
        const ea = A.me!, eb = Bg.me!;
        put('a', MID + 0.5, Y0, MID + 2.5); put('b', MID + 0.5, Y0, MID - 1.5);   // both in reach of the cell
        ea.inv.wool = 5; eb.inv.wool = 5;
        expect(A.place(ea, MID, Y0, MID, 'wool')).toBe(true);
        expect(Bg.place(eb, MID, Y0, MID, 'wool')).toBe(true);
        // each sees their own block straight away
        expect(A.grid.get(MID, Y0, MID)).toBe(B.WOOL + 1);
        expect(Bg.grid.get(MID, Y0, MID)).toBe(B.WOOL + 2);
        A.step(1 / 60, noInput()); Bg.step(1 / 60, noInput());
        deliver('a');
        for (const g of [S, A, Bg]) expect(g.grid.get(MID, Y0, MID)).toBe(B.WOOL + 1);
        expect(A.me!.inv.wool).toBe(4);
        expect(Bg.me!.inv.wool).toBe(5);   // refunded
        expect(A.pending.size + Bg.pending.size).toBe(0);
        // and breaking it shows for everyone
        Bg.breakBlock(Bg.me!, MID, Y0, MID); Bg.step(1 / 60, noInput()); deliver();
        for (const g of [S, A, Bg]) expect(g.grid.get(MID, Y0, MID)).toBe(0);
    });

    it('the sim says no to blocks that can\'t go there, and the cell goes back', () => {
        const { games, deliver, put } = trio();
        const A = games.a!, S = games.s!;
        A.me!.inv.wool = 1;
        put('a', 11.5, 38.5, 12.5);
        // A's own grid thinks there's a neighbour (it doesn't on the sim's)
        A.grid.set(10, 40, 10, B.WOOL + 1);
        A.place(A.me!, 11, 40, 10, 'wool'); A.step(1 / 60, noInput());
        deliver();
        expect(S.grid.get(11, 40, 10)).toBe(0);
        expect(A.grid.get(11, 40, 10)).toBe(0);
        expect(A.me!.inv.wool).toBe(1);
    });

    it('beds break through the sim, and everyone sees it', () => {
        const { games, deliver, put } = trio();
        const A = games.a!, T = A.teams[2]!, [bi, , bk] = cellOf(T.bed[0]!);
        put('a', bi + 0.5, Y0, bk + 2.5);
        A.breakBlock(A.me!, ...cellOf(T.bed[0]));
        A.step(1 / 60, noInput()); deliver();
        for (const g of Object.values(games)) expect(g.teams[2]!.bedAlive).toBe(false);
        expect(games.s!.ents.find((e) => e.id === 'a')!.beds).toBe(1);
    });

    it('the sim leaves: the new sim decides the changes it was waiting on and takes over the bots', () => {
        const { games, deliver, setSim } = trio();
        const A = games.a!;
        A.me!.inv.wool = 3;
        A.place(A.me!, MID, Y0, MID + 2, 'wool');
        // the sim goes before answering
        delete (games as Record<string, BedsGame>).s;
        setSim('a');
        A.simChanged(true);
        expect(A.pending.size).toBe(0);
        expect(A.grid.get(MID, Y0, MID + 2)).toBe(B.WOOL + 1);
        expect(A.ents.find((e) => e.id === 'bot1')!.local).toBe(true);
        // B's view of the bot starts over: the new sim's states run on another clock
        const botOnB = games.b!.ents.find((e) => e.id === 'bot1')!;
        botOnB.buf.push('s', 1e9, now, { ...emptyState(), i: botOnB.i });
        games.b!.simChanged(false);
        expect(botOnB.buf.size).toBe(0);
        A.step(1 / 60, noInput()); deliver();
        expect(games.b!.grid.get(MID, Y0, MID + 2)).toBe(B.WOOL + 1);
    });

    it('hits go to the player who was hit; their death shows everywhere', () => {
        const { games, deliver, put, sync } = trio();
        const A = games.a!, Bg = games.b!;
        const bOnA = A.ents.find((e) => e.id === 'b')!, aOnA = A.me!;
        put('a', MID + 0.5, Y0, MID + 0.5); put('b', MID + 2, Y0, MID + 0.5);
        bOnA.pos.set(MID + 2, Y0, MID + 0.5); bOnA.alive = true;
        Bg.me!.spawnT = 0;
        A.attack(aOnA, bOnA);
        sync();   // the swing shows in A's states
        deliver();
        expect(Bg.me!.hp).toBeCloseTo(HP - 3.2);
        Bg.me!.pos.y = 0; Bg.step(1 / 60, noInput()); deliver();
        expect(A.ents.find((e) => e.id === 'b')!.alive).toBe(false);
        expect(games.s!.ents.find((e) => e.id === 'a')!.kills).toBe(1);
    });

    it('a watcher gets the world and the scores', () => {
        const { games } = trio();
        const S = games.s!;
        S.me!.inv.wool = 1; S.place(S.me!, MID, Y0, MID, 'wool'); S.bedBroken(3, S.me!.i);
        const w = new BedsGame({ theme: 'meadow', nTeams: 4, diff: 'normal', roster: roster4('x').map((r) => ({ ...r, id: r.id })), me: 'zz', watching: true }, hooks({ isSim: () => false, simId: () => 's' }));
        expect(w.me).toBeNull();
        applyWorld(S.worldSnapshot(), w.grid);
        w.got('s', JSON.parse(JSON.stringify(S.snapshot())));
        same(w.grid.v, S.grid.v);
        expect(w.teams[3]!.bedAlive).toBe(false);
        expect(w.ents[0]!.beds).toBe(1);
    });
});

describe('bots', () => {
    it('know where they are and plan along the lanes', () => {
        const g = solo(), T = g.teams;
        expect(whereIs(T, T[0]!.center)).toEqual({ k: 'island', t: 0 });
        expect(whereIs(T, { x: MID + 0.5, z: MID + 0.5 })).toEqual({ k: 'mid' });
        expect(whereIs(T, lanePt(T[1]!, 20))).toEqual({ k: 'lane', t: 1 });
        const path = planPath(T, 0, T[0]!.center, 2, { ...lanePt(T[2]!, 41.5), lane: 1 });
        expect(path.at(-1)).toEqual({ ...lanePt(T[2]!, 41.5), lane: 1 });
        expect(path).toContainEqual(lanePt(T[0]!, 3));
        expect(path).toContainEqual(lanePt(T[2]!, 3));
        // the bed cover: cells next to the bed, lowest first
        const cells = defCells(g.grid, T[0]!, 1, (i, j, k) => g.protectedCell(i, j, k));
        expect(cells.length).toBeGreaterThan(3);
        expect(cells[0]![1]).toBe(Y0);
    });

    it('buy the most useful thing first and use the right tool', () => {
        const inv = newInv(), res = { iron: 30, gold: 0, dia: 0, em: 0 };
        expect(shopPick('solo', inv, res, 0, newUps())).toEqual({ item: 'wool' });
        inv.wool = 20; expect(shopPick('solo', inv, res, 0, newUps())).toEqual({ item: 'sword1' });
        expect(shopPick('solo', inv, { ...res, dia: 4 }, 0, newUps())).toEqual({ up: 'sharp' });
        expect(shopPick('solo', inv, { iron: 0, gold: 0, dia: 0, em: 0 }, 0, newUps())).toBeNull();
        expect(toolFor({ ...newInv(), shears: 1 }, B.WOOL)).toBe('shears');
        expect(toolFor({ ...newInv(), axe: 1 }, B.PLANKS)).toBe('axe');
        expect(toolFor(newInv(), B.BRICK)).toBe('sword');
        expect(botBlockKey({ ...newInv(), planks: 3 })).toBe('planks');
    });

    it('play a match by themselves: they collect, buy, bridge out and fight', () => {
        const roster = [0, 1].map((t) => ({ id: 'bot' + t, name: 'Bot ' + t, bot: true, team: t }));
        const g = new BedsGame({ theme: 'meadow', nTeams: 2, diff: 'hard', roster, me: 'nobody', watching: false }, hooks());
        for (const e of g.ents) e.bot!.rushAt = 20;
        g.clock = INTRO;
        let wool = 0;
        for (let n = 0; n < 60 * 150; n++) {
            g.step(1 / 60, null);
            if (n % 600 === 0) { wool = 0; for (let c = 0; c < g.grid.v.length; c++) if (BLOCKS[g.grid.v[c]!]?.kind === 'wool') wool++; }
        }
        for (let c = 0; c < g.grid.v.length; c++) if (BLOCKS[g.grid.v[c]!]?.kind === 'wool') wool++;
        expect(wool).toBeGreaterThan(5);
        expect(g.ents.some((e) => e.inv.sword > 0 || e.res.iron > 0 || e.inv.wool > 0)).toBe(true);
        // someone left their island
        expect(g.ents.some((e) => Math.hypot(e.pos.x - g.teams[e.team]!.center.x, e.pos.z - g.teams[e.team]!.center.z) > 9 || e.deaths > 0)).toBe(true);
    });

    it('find their way on every new map: they bridge out along their lane to the middle', () => {
        for (const th of ['ember', 'citadel', 'jungle', 'oasis'] as const) {
            const n = MAP_INFO[th].teams[0]!;
            const roster = Array.from({ length: n }, (_, t) => ({ id: 'bot' + t, name: 'Bot ' + t, bot: true, team: t }));
            const g = new BedsGame({ theme: th, nTeams: n, diff: 'hard', roster, me: 'nobody', watching: false }, hooks());
            for (const e of g.ents) e.bot!.rushAt = 20;
            g.clock = INTRO;
            let far = 0, onLane = false;
            for (let s = 0; s < 60 * 150; s++) {
                g.step(1 / 60, null);
                if (s % 30) continue;
                for (const e of g.ents) {
                    if (!e.alive) continue;
                    const T: TeamLayout = g.teams[e.team]!;
                    far = Math.max(far, Math.hypot(e.pos.x - T.center.x, e.pos.z - T.center.z) - T.hu);
                    if (whereIs(g.teams, e.pos).k === 'lane' && Math.abs(e.pos.y - Y0) < 1) onLane = true;
                }
            }
            let wool = 0; for (let c = 0; c < g.grid.v.length; c++) if (BLOCKS[g.grid.v[c]!]?.kind === 'wool') wool++;
            expect(wool, th).toBeGreaterThan(5);
            expect(onLane, th).toBe(true);
            expect(far, th).toBeGreaterThan(g.teams[0]!.gap / 2);
        }
    });
});

describe('the mesher', () => {
    it('draws only the faces you can see', () => {
        const g = new Grid();
        g.set(1, 1, 1, B.STONE); g.set(2, 1, 1, B.STONE);
        const [solid, glass] = meshChunk(g, 0);
        expect(solid.ix.length / 6).toBe(10);   // two cubes touching: 12 faces minus the 2 between them
        expect(glass.ix.length).toBe(0);
        g.set(5, 5, 5, B.GLASS);
        expect(meshChunk(g, 0)[1].ix.length / 6).toBe(6);
        g.set(8, 8, 8, B.BED);   // beds have their own model
        expect(meshChunk(g, 0)[0].ix.length / 6).toBe(10);
    });
});

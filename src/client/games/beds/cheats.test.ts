// The admin cheats' hooks in the game rules: god mode, flying, speed and instant mining act on my own player only.

import { describe, expect, it } from 'vitest';
import { B, HP, INTRO, VOID_Y } from './constants';
import { BedsGame, noInput, type Hooks } from './game';
import { idx } from './grid';

function hooks(): Hooks {
    const f = () => {};
    return { send: null, isSim: () => true, simId: () => 'me', tone: f, noise: f, sfx: f, bits: f, burst: f, part: f, boom: f, feed: f, msg: f, toast: f, shake: f, hurt: f, myDeath: f, ended: f, now: () => 1000 };
}
function solo(): BedsGame {
    const roster = [0, 1, 2, 3].map((t) => ({ id: t === 0 ? 'me' : 'bot' + t, name: t === 0 ? 'Me' : 'Bot ' + t, bot: t !== 0, team: t }));
    const g = new BedsGame({ theme: 'meadow', nTeams: 4, diff: 'normal', roster, me: 'me', watching: false }, hooks());
    for (const e of g.ents) if (e.bot) e.bot = null;
    g.clock = INTRO + 0.01; g.step(1 / 60, noInput());
    return g;
}

describe('cheats', () => {
    it('god mode: nothing hurts me, and the void puts me back on my island', () => {
        const g = solo(), me = g.me!, bot = g.ents[1]!;
        me.spawnT = 0; g.cheat.god = true;
        g.hurt(me, 50, bot.i, 'melee', 0, 0, 0);
        expect(me.hp).toBe(HP);
        me.pos.y = VOID_Y - 1;
        g.step(1 / 60, noInput());
        expect(me.alive).toBe(true);
        expect(me.pos.y).toBeGreaterThan(VOID_Y + 10);
        // bots aren't covered
        bot.spawnT = 0; g.hurt(bot, 5, me.i, 'arrow', 0, 0, 0);
        expect(bot.hp).toBeLessThan(HP);
        g.cheat.god = false; me.hurtT = 0;
        g.hurt(me, 5, bot.i, 'arrow', 0, 0, 0);
        expect(me.hp).toBeLessThan(HP);
    });

    it('fly: Space takes me up and nothing falls', () => {
        const g = solo(), me = g.me!, y0 = me.pos.y;
        g.cheat.fly = true;
        for (let n = 0; n < 60; n++) g.step(1 / 60, { ...noInput(), jump: true });
        expect(me.pos.y).toBeGreaterThan(y0 + 5);
        const y1 = me.pos.y;
        for (let n = 0; n < 60; n++) g.step(1 / 60, noInput());
        expect(Math.abs(me.pos.y - y1)).toBeLessThan(0.5);
    });

    it('super speed: twice as far in the same time', () => {
        const run = (fast: boolean) => {
            const g = solo(), me = g.me!, x0 = me.pos.x, z0 = me.pos.z;
            g.cheat.fast = fast;
            for (let n = 0; n < 30; n++) g.step(1 / 60, { ...noInput(), my: 1, yaw: me.yaw });
            return Math.hypot(me.pos.x - x0, me.pos.z - z0);
        };
        expect(run(true)).toBeGreaterThan(run(false) * 1.6);
    });

    it('instant mining: a block goes in a few steps', () => {
        const g = solo(), me = g.me!, i = Math.floor(me.pos.x) + 2, j = Math.floor(me.pos.y), k = Math.floor(me.pos.z);
        g.grid.set(i, j, k, B.PLANKS);
        const r = { i, j, k, c: idx(i, j, k), id: B.PLANKS };
        g.cheat.quick = true;
        for (let n = 0; n < 5; n++) g.mineStep(me, 1 / 60, r);
        expect(g.grid.get(i, j, k)).toBe(0);
    });
});

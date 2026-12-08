// Admin powers in Wobble Beds (the admin panel's Powers tab lists them; see Match.cheats in ../types.ts).
// They act on my own player: gear, resources and the toggles in BedsGame.cheat work everywhere. Breaking
// beds and defeating enemies go the usual way (a bed request to the sim, a hit sent to whoever runs the
// target), so they work as a player too. Winning and skipping time belong to whoever runs the match.

import type { Cheat } from '../types';
import { HP, INTRO } from './constants';
import { cellOf } from './grid';
import { EVENTS, UPG, type Inv, type Ups } from './rules';
import type { BedsMatch } from './scene';

/** everything there is, in big piles */
const KIT: Inv = {
    sword: 3, stick: 1, pick: 4, axe: 4, shears: 1, bow: 1, arrows: 64,
    wool: 64, planks: 64, brick: 64, glass: 64, obsidian: 64, fireball: 16, tnt: 16, apple: 16, pearl: 16,
};

export function bedsCheats(m: BedsMatch): Cheat[] {
    const ctx = m.ctx, G = m.game, me = G.me;
    if (ctx.watching || !me) return [];
    const sim = ctx.isSim(), C = m.cheat;
    const toggle = (id: string, label: string, hint: string, k: keyof typeof C): Cheat => ({
        id, label, hint, on: () => C[k], act: () => { C[k] = !C[k]; m.toast(`${label} ${C[k] ? 'on' : 'off'}`); },
    });
    const list: Cheat[] = [
        toggle('god', 'God mode', 'Nothing hurts you, and falling into the void puts you back on your island', 'god'),
        toggle('fly', 'Fly', 'Space goes up, Shift goes down, no fall damage', 'fly'),
        toggle('speed', 'Super speed', 'Walk and run twice as fast', 'fast'),
        toggle('mine', 'Instant mining', 'Every block you can break breaks at once (not your own bed or the map)', 'quick'),
        {
            id: 'rich', label: 'Give 500 of each resource', hint: 'Iron, gold, diamonds and emeralds for the shop and upgrades',
            act: () => { for (const r of ['iron', 'gold', 'dia', 'em'] as const) me.res[r] += 500; m.toast('+500 of everything'); },
        },
        {
            id: 'kit', label: 'Give every item', hint: 'Diamond sword, tools and armour, a bow, 64 of each block and a stack of every utility',
            act: () => {
                for (const k of Object.keys(KIT) as (keyof Inv)[]) me.inv[k] = Math.max(me.inv[k], KIT[k]);
                me.armor = 3;
                m.toast('Every item, maxed');
            },
        },
        {
            id: 'heal', label: 'Full health', hint: 'Heal all the way and get 10 extra health',
            act: () => { if (me.alive) { me.hp = HP; me.abs = 10; } },
        },
        {
            id: 'ups', label: 'Max team upgrades', hint: 'Every team upgrade at its top level, for your whole team',
            act: () => {
                const T = G.teams[me.team]!;
                for (const u of UPG) {
                    const k = u.k as keyof Ups;
                    if (T.up[k] >= u.max) continue;
                    T.up[k] = u.max;
                    G.h.send?.({ k: 'up', t: me.team, u: k, l: u.max, by: me.i });
                }
                m.toast('Team upgrades maxed');
            },
        },
        {
            id: 'beds', label: 'Break every enemy bed', hint: sim ? 'Every other team\'s bed goes, as if you broke it' : 'Asks the sim to break every other team\'s bed, as if you broke it',
            act: () => {
                for (const T of G.teams) {
                    if (T.t === me.team || !T.bedAlive || !T.bed.length) continue;
                    const [i, j, k] = cellOf(T.bed[0]!);
                    G.breakBlock(me, i, j, k);
                }
            },
        },
        {
            id: 'kill', label: 'Defeat every enemy', hint: 'A deadly hit on everyone on the other teams (anyone just back from a respawn is safe for a moment)',
            act: () => {
                for (const t of G.ents) {
                    if (!G.enemy(me, t) || !t.alive || t.gone) continue;
                    if (t.local) t.spawnT = 0;
                    G.hit(t, 1000, me.i, 'arrow', 0, 4, 0);
                }
            },
        },
    ];
    if (!me.alive && !me.out && !G.over) list.push({ id: 'respawn', label: 'Respawn now', hint: 'Back on your island without waiting', act: () => { me.respawnT = 0; } });
    // what only the sim decides
    if (sim && !G.over && G.state === 'play') {
        list.push({ id: 'win', label: 'Win now', hint: 'Your team wins the match right away', act: () => G.finish(me.team) });
        // the clock comes from the server online, so only alone can it jump
        const nx = EVENTS[G.evI];
        if (!ctx.mesh && nx) list.push({ id: 'skip', label: `Skip to ${nx.n}`, hint: 'Jump the match clock to the next event', act: () => { G.clock = INTRO + nx.t; } });
    }
    return list;
}

// Admin powers for a Wobble Strike match (the admin panel's Powers tab, see Match.cheats in ../types.ts).
// The toggles live in `S.cheat` and are read by the sim where they matter: damage, the gun, moving, every step.
// Powers over things the sim owns (the bots, the rounds, the end) are only listed on the sim's game.

import type { Cheat } from '../types';
import type { Fighter } from './model';
import { curWid, ECON } from './rules';
import type { Strike, StrikeCheats } from './sim';
import { isEnemy } from './trace';

export function strikeCheats(S: Strike, isSim: boolean): Cheat[] {
    const me = S.me, C = S.cheat, M = S.M;
    if (!me || S.watching || S.over) return [];
    const flip = (id: keyof StrikeCheats, label: string, hint: string): Cheat => ({ id, label, hint, on: () => C[id], act: () => { C[id] = !C[id]; } });
    const list: Cheat[] = [
        flip('god', 'God mode', 'Nothing hurts you. Falling off the map still respawns you.'),
        flip('oneHit', 'One-hit kills', 'Every hit you land is a kill, shields and all'),
        flip('ammo', 'Infinite ammo', 'Your gun never runs dry and never reloads'),
        flip('fast', 'Super speed', 'Run 60% faster'),
        flip('jump', 'Super jump', 'Jump almost twice as high'),
        {
            id: 'wall', label: 'Reveal enemies', hint: 'Every enemy is marked through walls and on the minimap',
            on: () => C.wall,
            act: () => { C.wall = !C.wall; if (!C.wall) for (const f of S.fighters) if (isEnemy(me, f)) f.revealT = 0; },
        },
        {
            id: 'heal', label: 'Full health', hint: me.dead ? 'You are down right now' : 'Back to 100 health and 50 shield',
            act: () => { if (!me.dead) { me.hp = 100; me.shield = 50; } },
        },
    ];
    if (M.abil) {
        list.push(flip('abil', 'Unlimited abilities', 'Every ability charge and the ultimate stay ready'));
        list.push({ id: 'ult', label: 'Fill abilities', hint: 'All ability charges and the ultimate, once', act: () => S.refillAbilities(me) });
    }
    if (M.econ) list.push({ id: 'cash', label: 'Max credits', hint: `Set your credits to ${ECON.max}`, act: () => { me.credits = ECON.max; } });
    if (!isSim) return list;

    // the sim's game runs the bots and decides the rounds and the end
    const enemyBots = (): Fighter[] => S.fighters.filter((f) => !f.human && f.local && !f.dead && !f.gone && isEnemy(me, f));
    if (S.bots.some((b) => !b.f.me)) {
        list.push(flip('freeze', 'Freeze bots', 'Bots stand still and stop shooting'));
        list.push({
            id: 'killBots', label: 'Eliminate enemy bots', hint: 'Every enemy bot goes down, the kills count as yours',
            act: () => { for (const f of enemyBots()) S.kill(f, me, 1, curWid(me), true); },
        });
    }
    const R = S.rd;
    if (M.rounds && R) {
        if (R.phase === 'buy') list.push({ id: 'skip', label: 'End the buy phase', hint: 'Start the round now', act: () => { if (S.rd && S.rd.phase === 'buy') S.rd.t = 0; } });
        if (R.phase === 'end') list.push({ id: 'skip', label: 'Next round now', hint: 'Skip the wait after the round', act: () => { if (S.rd && S.rd.phase === 'end') S.rd.t = 0; } });
        if (R.phase !== 'end') list.push({ id: 'winRound', label: 'Win this round', hint: 'Your team takes the round', act: () => S.endRound(me.team, 'elim') });
    }
    if (!M.rounds && !S.net) list.push({ id: 'kills', label: 'Add 5 kills', hint: 'Five more kills on the board for you', act: () => { me.akills += 5; S.checkRound(); } });
    list.push({ id: 'winMatch', label: 'Win the match', hint: M.teams ? 'Your team wins right now' : 'You win right now', act: () => S.sendEnd(M.teams ? me.team : me.idx) });
    return list;
}

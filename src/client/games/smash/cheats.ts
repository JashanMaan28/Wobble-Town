// Admin powers for a Wobbly Smash match (the admin panel's Powers tab, see Match.cheats in ../types.ts).
// The toggles live in `g.cheat` and are read by the game where they matter: cooldowns, speed, the swing's charge,
// freezes and tremors. Powers over things the sim owns (the bots, the points, the end) are only listed on the sim's game.

import type { Cheat } from '../types';
import type { SmashCheats, SmashGame } from './game';

export function smashCheats(g: SmashGame, isSim: boolean): Cheat[] {
    const me = g.me, C = g.cheat;
    if (!me || g.over || g.phase === 'over') return [];
    const flip = (id: keyof SmashCheats, label: string, hint: string): Cheat => ({ id, label, hint, on: () => C[id], act: () => { C[id] = !C[id]; } });
    const list: Cheat[] = [
        flip('noCd', 'No cooldowns', 'Swing, set, dash and your power are always ready'),
        flip('fast', 'Super speed', 'Run 60% faster'),
        flip('charge', 'Always full power', 'Every swing is fully charged: a smash when the shuttle is high'),
        flip('immune', 'Freeze immunity', 'Freeze and Tremor from the other side miss you'),
        { id: 'ult', label: 'Fill ultimate', hint: 'Your ultimate meter to 100%', act: () => { me.meter = 100; } },
    ];
    if (g.phase === 'countdown') {
        list.push({ id: 'skip', label: 'Skip the countdown', hint: isSim ? 'Serve now' : 'Starts the match on your screen only', act: () => { if (g.phase === 'countdown') g.stateT = 3; } });
    }
    if (!isSim) return list;

    // the sim's game runs the bots and decides the points and the end
    if (g.ents.some((e) => e.local && !e.mine && e.team !== me.team)) list.push(flip('freeze', 'Freeze opponents', 'The other side\'s bots stand frozen and can\'t return anything'));
    const live = g.phase === 'serve' || g.phase === 'rally';
    if (live) {
        const t = me.team;
        list.push({ id: 'point', label: 'Win this point', hint: 'Your side scores the point', act: () => g.award(t, null) });
        list.push({
            id: 'win', label: 'Win the match', hint: 'Your side takes the winning point now',
            act: () => {
                if (g.phase !== 'serve' && g.phase !== 'rally') return;
                // one point short of the win (and two clear), then the point itself
                g.score[t] = Math.max(g.score[t], g.cfg.target - 1, g.score[1 - t] + 1);
                g.award(t, null);
            },
        });
    }
    return list;
}

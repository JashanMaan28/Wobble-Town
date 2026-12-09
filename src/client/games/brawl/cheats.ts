// Admin powers for a Wobble Brawl match (the admin panel's Powers tab, see Match.cheats in ../types.ts).
// The toggles live in `B.cheat` and are read by the sim where they matter: hits, knockouts, energy, cooldowns,
// speed. Powers over things the sim owns (the bots and the end) are only listed on the sim's game.

import type { Cheat } from '../types';
import type { Fighter } from './model';
import type { Brawl, BrawlCheats } from './sim';

export function brawlCheats(B: Brawl, isSim: boolean): Cheat[] {
    const me = B.me, C = B.cheat;
    if (!me || B.phase === 'over') return [];
    const flip = (id: keyof BrawlCheats, label: string, hint: string): Cheat => ({ id, label, hint, on: () => C[id], act: () => { C[id] = !C[id]; } });
    const list: Cheat[] = [
        flip('god', 'God mode', 'Hits and pushes pass you by, and falling off puts you back on the stage with no life lost'),
        flip('mega', 'Mega hits', 'Every hit you land does triple damage, goes through blocks and launches hard'),
        flip('energy', 'Infinite energy', 'Sprint, block, dash and air-jump as much as you like'),
        flip('noCd', 'No cooldowns', 'Abilities, dash and the punch combo are always ready'),
        flip('fast', 'Super speed', 'Run 60% faster'),
    ];
    if (!me.out) {
        list.push({ id: 'ult', label: 'Fill ultimate', hint: 'Your ultimate meter to 100%', act: () => { me.ult = 100; } });
        list.push({ id: 'heal', label: 'Reset damage', hint: 'Your damage back to 0%', act: () => { me.pct = 0; } });
        list.push({ id: 'life', label: 'Extra life', hint: 'One more life', act: () => { if (!me.out) me.stocks++; } });
    }
    if (B.phase === 'countdown') {
        list.push({ id: 'skip', label: 'Skip the countdown', hint: B.net ? 'Starts the fight on your screen only' : 'Start the fight now', act: () => { if (B.phase === 'countdown') B.cd = 0; } });
    }
    if (!isSim) return list;

    // the sim's game runs the bots and decides the end
    const bots = B.fighters.filter((f) => f.local && !f.human && !f.me);
    if (bots.length) {
        const enemy = (f: Fighter): boolean => f !== me && (B.solo || f.team !== me.team);
        list.push(flip('freeze', 'Freeze bots', 'Bots are frozen in place (you can still knock them off)'));
        list.push({
            id: 'koBots', label: 'KO enemy bots', hint: 'Every enemy bot loses a life, the KOs count as yours',
            act: () => {
                if (B.phase !== 'fight') return;
                for (const f of B.fighters) if (f.local && !f.human && !f.dead && enemy(f)) { f.lastHit = me; f.lastHitT = B.t; B.ko(f); }
            },
        });
    }
    list.push({ id: 'win', label: 'Win the match', hint: B.solo ? 'You win right now' : 'Your team wins right now', act: () => B.win(me) });
    return list;
}

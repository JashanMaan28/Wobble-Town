// Admin powers in Prop Hunt (the admin panel's Powers tab lists them; see Match.cheats in ../types.ts).
// Seeing every hider, the speed and no waits are my own and work everywhere. Health, finds, the clock,
// roles and the bots are the sim's to decide, so those are only listed while I run the match.

import type { Cheat } from '../types';
import type { PropMatch } from './match';
import type { Phase } from './rules';

/** what skipping the current phase is called (none = nothing to skip) */
const SKIP: Partial<Record<Phase, [string, string]>> = {
    hide: ['Start the hunt', 'The seekers come out now'],
    hunt: ['End the round', 'Time runs out now: the hiders still hidden win it'],
    post: ['Next round', 'Start the next round now'],
};

export function propCheats(m: PropMatch): Cheat[] {
    const ctx = m.ctx, me = m.me;
    if (ctx.watching || !me) return [];
    const C = m.cheat, R = m.rules, ph = R.phase, sim = m.isSim();
    const toggle = (id: string, label: string, hint: string, k: keyof typeof C): Cheat => ({ id, label, hint, on: () => C[k], act: () => { C[k] = !C[k]; } });
    const list: Cheat[] = [
        toggle('xray', 'Show every hider', 'Names over every hider, seen through walls', 'xray'),
        toggle('speed', 'Super speed', 'Walk and run twice as fast', 'fast'),
        toggle('nocd', 'No waiting', 'Taunt and change prop as often as you like', 'nocd'),
    ];
    if (!sim || ph === 'over') return list;
    list.push(
        toggle('god', 'God mode', 'Shots don\'t hurt you as a hider, and real props cost you nothing as a seeker', 'god'),
        toggle('freeze', 'Freeze bots', 'Every bot stands still where it is', 'freeze'),
    );
    if (ph === 'hunt' && me.role === 'seeker' && !me.gone) {
        list.push({
            id: 'findall', label: 'Find every hider', hint: 'Every hider still hidden counts as found by you',
            act: () => { for (const h of m.ents) { if (R.phase !== 'hunt') break; if (h !== me && !h.gone && h.role === 'hider') R.found(h, me); } },
        });
    }
    if (ph === 'hide' || ph === 'hunt') {
        list.push({ id: 'time', label: 'Add 30 seconds', hint: 'More time on this phase\'s clock', act: () => { R.t += 30; R.dirty = true; R.syncT = 0; } });
    }
    const skip = SKIP[ph];
    if (skip) list.push({ id: 'skip', label: skip[0], hint: skip[1], act: () => { R.t = 0; } });
    if (ph !== 'idle') list.push({ id: 'end', label: 'End the match', hint: 'Straight to the results', act: () => R.endGame() });
    if (ph !== 'idle' && !me.gone) {
        list.push({ id: 'role', label: me.role === 'seeker' ? 'Switch to hider' : 'Switch to seeker', hint: 'Swap sides in the middle of this round', act: () => m.switchRole() });
    }
    return list;
}

// Admin powers in Paint & Seek (the admin panel's Powers tab lists them; see Match.cheats in ../types.ts).
// The x-ray markers and the speed are my own and work everywhere. The rest is the sim's to decide (finds,
// the clock, the phases, the bots), so it's only listed while I run the match. Swapping roles is only
// offered alone: online the others would never hear of it.

import type { Cheat } from '../types';
import type { CamoMatch } from './match';
import type { Phase } from './rules';

/** what skipping the current phase is called (none = nothing to skip) */
const SKIP: Partial<Record<Phase, string>> = { intro: 'Skip the intro', hide: 'Skip hiding', hunt: 'End the hunt', reveal: 'Next round' };

export function camoCheats(m: CamoMatch): Cheat[] {
    const ctx = m.ctx, me = m.me;
    if (ctx.watching || !me) return [];
    const C = m.cheat, R = m.rules, ph = R.phase, sim = m.sim, live = ph !== 'pre' && ph !== 'over';
    const toggle = (id: string, label: string, hint: string, k: keyof typeof C): Cheat => ({ id, label, hint, on: () => C[k], act: () => { C[k] = !C[k]; } });
    const list: Cheat[] = [
        toggle('xray', 'Show every hider', 'A marker over each hider still hidden, seen through walls', 'xray'),
        toggle('speed', 'Super speed', 'Walk twice as fast', 'fast'),
    ];
    if (!sim) return list;
    list.push(
        toggle('safe', 'Can\'t be found', 'Tags on you don\'t count, from bots or people', 'safe'),
        toggle('freeze', 'Freeze bots', 'Every bot stands still where it is', 'freeze'),
    );
    if (ph === 'hunt' && me.p.role === 'seeker' && !me.p.gone) {
        list.push({
            id: 'tagall', label: 'Tag every hider', hint: 'Every hider still hidden counts as found by you',
            act: () => { for (const h of R.hiders()) if (h !== me.p) R.find(h.i, me.i); },
        });
    }
    if (ph === 'intro' || ph === 'hide' || ph === 'hunt') {
        list.push({ id: 'time', label: 'Add 30 seconds', hint: 'More time on this phase\'s clock', act: () => { R.t += 30; R.hooks.sync?.(); } });
    }
    const skip = SKIP[ph];
    if (skip) list.push({ id: 'skip', label: skip, hint: 'Run this phase\'s clock out now', act: () => { R.t = 0; } });
    if (live) list.push({ id: 'end', label: 'End the match', hint: 'Straight to the results', act: () => { if (R.phase !== 'over') R.hostPhase('over'); } });
    if (!m.online && live && !me.p.gone) {
        const seeker = me.p.role === 'seeker';
        list.push({ id: 'role', label: seeker ? 'Switch to hider' : 'Switch to seeker', hint: 'Swap sides in the middle of this round', act: () => m.switchRole() });
    }
    return list;
}

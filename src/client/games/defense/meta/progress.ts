// What is open to a player: acts in order, Hard after Normal, Infinite after a world's last act, challenges
// after World 1 act 3, Heat on any act cleared on Normal.

import { WORLDS, actOf } from '../content/index';
import type { Save } from './save';

export const NORMAL = 1, HARD = 2;

export function actOpen(s: Save, actId: string, hard: boolean): boolean {
    const a = actOf(actId);
    if (!a) return false;
    if (hard) return ((s.clears[actId] ?? 0) & NORMAL) !== 0;
    if (a.index > 0) return ((s.clears[a.world.acts[a.index - 1]!.id] ?? 0) & NORMAL) !== 0;
    const prev = WORLDS[a.world.index - 1];
    return !prev || ((s.clears[prev.acts.at(-1)!.id] ?? 0) & NORMAL) !== 0;
}

export const infiniteOpen = (s: Save, worldId: string): boolean => {
    const w = WORLDS.find((x) => x.id === worldId);
    return !!w && ((s.clears[w.acts.at(-1)!.id] ?? 0) & NORMAL) !== 0;
};

export const challengesOpen = (s: Save): boolean => ((s.clears[WORLDS[0]!.acts[2]!.id] ?? 0) & NORMAL) !== 0;
export const heatOpen = (s: Save, actId: string): boolean => ((s.clears[actId] ?? 0) & NORMAL) !== 0;

/** the furthest open Normal act, to suggest */
export function nextAct(s: Save): string {
    let last = WORLDS[0]!.acts[0]!.id;
    for (const w of WORLDS) for (const a of w.acts) if (actOpen(s, a.id, false)) last = a.id;
    return last;
}

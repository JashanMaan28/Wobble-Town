// Wobbly Soccer's modes and match lengths, as the old game had them. Tiny: def.ts (in the main bundle) imports it.

export type ModeId = 'classic' | 'timed' | 'golden' | 'multi' | 'moon' | 'infinite';
export type ModeKind = 'goals' | 'time' | 'none' | 'endless';

export interface ModeDef { name: string; kind: ModeKind; desc: string; balls?: number; gravity?: number; tag?: string }

export const MODES: Record<ModeId, ModeDef> = {
    classic: { name: 'Classic', kind: 'goals', desc: 'First to the target score wins.' },
    timed: { name: 'Timed', kind: 'time', desc: 'Most goals when the clock hits zero. Ties go to golden goal.' },
    golden: { name: 'Golden Goal', kind: 'none', desc: 'One goal. Winner takes all.' },
    multi: { name: 'Multi-Ball', kind: 'goals', desc: 'Three balls in play at once. Pure chaos.', balls: 3, tag: 'MULTI-BALL' },
    moon: { name: 'Moon Ball', kind: 'goals', desc: 'Low gravity. Huge, floaty jumps.', gravity: 0.3, tag: 'MOON BALL' },
    infinite: { name: 'Infinite', kind: 'endless', desc: 'No score limit, no clock. Play forever.' },
};
export const MODE_ORDER: ModeId[] = ['classic', 'timed', 'golden', 'multi', 'moon', 'infinite'];
export const TARGETS = [3, 5, 7];
export const TIMES = [60, 90, 120];

/** the clock as the old game wrote it: 1:30 */
export function fmtClock(sec: number): string {
    const s = Math.max(0, sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// A supporter's rank as the town draws it (shared/support.ts has the ranks): the pill on their name tag, the colour
// of their name, and the colours of their fireworks.

import type { TagBadge } from '../engine/sprites';
import { FW_BURSTS, RANK_DEFS, glowById, levelOf, shownRank, tagColors, type SupTag } from '../../shared/support';

/** the pill on a supporter's name tag (undefined for everyone else) */
export function badgeOf(t: SupTag | null | undefined): TagBadge | undefined {
    const r = shownRank(t), c = tagColors(t);
    if (!r || !c) return undefined;
    const lv = levelOf(t);
    return { text: r.tag, bg: c.bg, bg2: c.bg2, ink: c.ink, glow: c.glow, glowAmt: lv >= 2 ? lv - 1 : 0, star: lv >= 4, shine: lv >= 3 };
}

/** a supporter's name colour on their tag: white for a Sparkler, their glow from Lantern up */
export function tagNameColor(t: SupTag | null | undefined): string {
    if (levelOf(t) < 2) return '#ffffff';
    return tagColors(t)?.name ?? '#ffffff';
}

/** a key that changes whenever the tag should be drawn again */
export const tagKey = (t: SupTag | null | undefined): string => (t ? `${t.r ?? ''}.${t.s ?? ''}.${t.g ?? ''}` : '');

/** a supporter's fireworks: their colours, how many bursts and how big */
export function fireworkOf(t: SupTag | null | undefined): { cols: string[]; bursts: number; scale: number } {
    const lv = levelOf(t);
    const g = glowById(t?.g);
    if (lv >= 4 && (!g || g.id === 'gold')) return { cols: ['#ffe680', '#ffd23f', '#ffffff', '#ffae00'], bursts: FW_BURSTS[4], scale: 1.25 };
    const r = shownRank(t) ?? RANK_DEFS.sparkler;
    const cols = g && lv >= g.min ? [g.col, g.col2, '#ffffff'] : [r.bg, r.bg2, r.glow, '#ffffff'];
    return { cols, bursts: Math.max(1, FW_BURSTS[lv]), scale: lv >= 3 ? 1.15 : 1 };
}

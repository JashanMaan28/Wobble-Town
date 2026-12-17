// A supporter's rank as a little pill (chat, the Wall of Thanks, the Supporters screen): the same colours as the pill
// on their name tag in town (town/suptag.ts). Admins showing the admin badge get an ADMIN pill of their own.

import type { CSSProperties } from 'react';
import { RANK_DEFS, levelOf, shownRank, tagColors, type SupRank, type SupTag } from '../../../shared/support';
import { cx } from '../kit';

/** a star drawn in the pill's lettering colour (never an emoji) */
export function StarMark({ className }: { className?: string }) {
    return (
        <svg className={cx('sup-star', className)} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5 1.4-7.1-5.3-5 7.2-.9z" fill="currentColor" />
        </svg>
    );
}

/** the colours a pill is drawn in, as CSS variables */
export function pillVars(t: SupTag | null | undefined): CSSProperties {
    const c = tagColors(t);
    if (!c) return {};
    return { '--sp-a': c.bg, '--sp-b': c.bg2, '--sp-ink': c.ink, '--sp-glow': c.glow } as CSSProperties;
}

export function SupPill({ tag, size = 'sm', className }: { tag: SupTag | null | undefined; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }) {
    const r = shownRank(tag);
    if (!r) return null;
    const lv = levelOf(tag);
    return (
        <span className={cx('sup-pill', `sup-pill--${size}`, `sup-pill--l${lv}`, className)} style={pillVars(tag)} title={`${r.name} supporter`}>
            {lv >= 4 && <StarMark />}{r.tag}
        </span>
    );
}

/** a shield drawn in the pill's lettering colour (the admin pill's mark) */
function ShieldMark() {
    return (
        <svg className="sup-star" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 1.6l8.6 3.2v6.3c0 5.3-3.6 9.8-8.6 11.3-5-1.5-8.6-6-8.6-11.3V4.8z" fill="currentColor" />
        </svg>
    );
}

/** an admin's pill, next to (in front of) any rank pill: shown while the admin badge is on (the admin panel's Powers).
 *  compact: the shield alone, for the narrow player list when a rank pill sits beside it */
export function AdminPill({ size = 'sm', compact = false, className }: { size?: 'xs' | 'sm' | 'md' | 'lg'; compact?: boolean; className?: string }) {
    return (
        <span className={cx('sup-pill', `sup-pill--${size}`, 'sup-pill--admin', compact && 'sup-pill--icon', className)} title="Admin" {...(compact ? { role: 'img', 'aria-label': 'Admin' } : {})}>
            <ShieldMark />{!compact && 'ADMIN'}
        </span>
    );
}

/** a rank's pill on its own (the rank cards), from its id */
export function RankPill({ r, size = 'md' }: { r: SupRank | 'star'; size?: 'sm' | 'md' | 'lg' }) {
    const tag: SupTag = r === 'star' ? { s: 1 } : { r };
    return <SupPill tag={tag} size={size} />;
}

/** a supporter's name colour in chat and lists: their glow from VIP+ up ('' = the usual colour) */
export function supNameColor(t: SupTag | null | undefined): string {
    if (levelOf(t) < 2) return '';
    return tagColors(t)?.name ?? '';
}

/** a supporter's card or row in a list: a glow round the whole box in their colour (brighter the higher the rank) */
export function supGlow(t: SupTag | null | undefined): { className: string; style: CSSProperties } | null {
    const c = tagColors(t), lv = levelOf(t);
    if (!c || lv < 1) return null;
    return { className: `sup-glow sup-glow--${lv}`, style: { '--sup-glow': c.glow, '--sup-glow2': c.bg2 } as CSSProperties };
}

export const RANK_ORDER = ['sparkler', 'lantern', 'beacon', 'star'] as const;
export const rankDef = (r: (typeof RANK_ORDER)[number]) => RANK_DEFS[r];

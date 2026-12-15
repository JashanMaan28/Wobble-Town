// An aura's name in its colours, and the little formatters the roll bar, the panel and the cutscenes share.

import type { CSSProperties } from 'react';
import { TIERS, type Aura } from '../../../shared/rng/auras';
import { cx } from '../kit/cx';

/** an aura's name in its colours (rainbow ones cycle) */
export function AuraName({ a, big, className }: { a: Aura; big?: boolean; className?: string }) {
    return <span className={cx('rng-name', big && 'rng-name--big', a.rainbow && 'is-rainbow', className)} style={auraVars(a)}>{a.name}</span>;
}

/** the CSS colours for an aura: the brighter of its two for text on the dark HUD */
export function auraVars(a: Aura): CSSProperties {
    const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); };
    const c = lum(a.col) >= 70 ? a.col : a.col2;
    return { '--c': c, '--c2': a.col2, '--t': TIERS[a.tier].col } as CSSProperties;
}

export const fmtLuck = (l: number): string => `×${l >= 100 ? Math.round(l).toLocaleString('en-US') : (Math.round(l * 100) / 100).toString()}`;
export const fmtLeft = (ms: number): string => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

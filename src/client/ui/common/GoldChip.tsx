// Gold Chips, the casino's currency (earned working jobs, never bought): its chip, drawn to sit beside the Wobux gem
// (common/Wobux.tsx) as a premium pair, and the balance chip next to the Wobux in the town HUD. The styles are in
// styles/ui-hud.css (the chip in the HUD) and ui-community.css (.gc-ico).

import { useEffect, useId, useState } from 'react';
import { useStore } from 'zustand';
import { creditStore, fmtC } from '../../state/credits';
import { cx } from '../kit';

/** the eight inlays round the chip's edge, as rotations */
const INLAYS = [0, 45, 90, 135, 180, 225, 270, 315];

export function GoldChipIcon({ className, sparkle = true }: { className?: string; sparkle?: boolean }) {
    // gradient ids must be unique on the page (and useId's colons don't belong in url(#...))
    const k = 'gc' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
    return (
        <svg className={cx('gc-ico', className)} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <defs>
                <linearGradient id={k + 'g'} x1="0" y1="0" x2="0.35" y2="1">
                    <stop offset="0" stopColor="#fff7c2" /><stop offset="0.35" stopColor="#ffd437" /><stop offset="0.72" stopColor="#f59a00" /><stop offset="1" stopColor="#b85c00" />
                </linearGradient>
                <radialGradient id={k + 'r'} cx="0.38" cy="0.3" r="0.85">
                    <stop offset="0" stopColor="#ff8a7a" /><stop offset="0.4" stopColor="#e0283c" /><stop offset="0.8" stopColor="#a10f2c" /><stop offset="1" stopColor="#5e0619" />
                </radialGradient>
                <linearGradient id={k + 'w'} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#ffe27a" />
                </linearGradient>
                <clipPath id={k + 'c'}><circle cx="32" cy="32" r="27" /></clipPath>
            </defs>
            {/* the drop under it, then the gold rim with its ink outline */}
            <circle cx="32" cy="34.5" r="27" fill="#1d2350" stroke="#1d2350" strokeWidth="5" />
            <circle cx="32" cy="32" r="27" fill={`url(#${k}g)`} stroke="#1d2350" strokeWidth="5" />
            {/* cream inlays round the edge, like a casino chip's */}
            {INLAYS.map((a) => <rect key={a} x="29" y="5.5" width="6" height="8" rx="1.4" fill="#fff4d6" stroke="#8a4b00" strokeWidth="1.2" transform={`rotate(${a} 32 32)`} />)}
            {/* the red middle, its gold ring, a gleam across the whole chip, and the G */}
            <circle cx="32" cy="32" r="15.5" fill={`url(#${k}r)`} stroke="#5a1200" strokeWidth="1.6" />
            <circle cx="32" cy="32" r="12.2" fill="none" stroke="#ffd437" strokeWidth="1.4" strokeDasharray="2.6 2.2" strokeOpacity="0.9" />
            <g clipPath={`url(#${k}c)`}>
                <polygon className="gc-ico__gleam" points="8,48 30,4 38,4 16,48" fill="#ffffff" fillOpacity="0.3" />
            </g>
            <path d="M37.6 26.4 A7.6 7.6 0 1 0 39.4 33 L32.6 33" fill="none" stroke="#3a0410" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" transform="translate(0 1.4)" />
            <path d="M37.6 26.4 A7.6 7.6 0 1 0 39.4 33 L32.6 33" fill="none" stroke={`url(#${k}w)`} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            {/* a glint on the rim */}
            <path d="M13 22 A21 21 0 0 1 24 10.5" fill="none" stroke="#ffffff" strokeOpacity="0.9" strokeWidth="2.6" strokeLinecap="round" />
            {sparkle && <path className="gc-ico__spark" d="M54 3 L55.8 8.2 L61 10 L55.8 11.8 L54 17 L52.2 11.8 L47 10 L52.2 8.2 Z" fill="#ffffff" stroke="#1d2350" strokeWidth="1.8" strokeLinejoin="round" />}
        </svg>
    );
}

/** my Gold Chips, beside my Wobux in the town HUD (signed in only), with a "+75" when a shift pays */
export function GoldChipsChip({ id }: { id?: string }) {
    const cents = useStore(creditStore, (s) => s.cents), ready = useStore(creditStore, (s) => s.ready), flash = useStore(creditStore, (s) => s.flash);
    const [shown, setShown] = useState<{ d: number; n: number } | null>(null);
    useEffect(() => {
        if (!flash.n || !flash.d) return;
        setShown(flash);
        const t = setTimeout(() => setShown(null), 1800);
        return () => clearTimeout(t);
    }, [flash]);
    if (!ready) return null;
    return (
        <div id={id} className="gc-chip wt-pill" aria-label={`${fmtC(cents)} Gold Chips`} title="Gold Chips: the casino's money. Earn them working jobs around town">
            <GoldChipIcon />
            <b className="gc-chip__n">{fmtC(cents, { short: true }).replace('GC ', '')}</b>
            <span className="gc-chip__unit">GC</span>
            {shown && <span key={shown.n} className={cx('wt-wobux__d', shown.d > 0 ? 'is-pos' : 'is-neg')}>{fmtC(shown.d, { sign: true, short: true })}</span>}
        </div>
    );
}

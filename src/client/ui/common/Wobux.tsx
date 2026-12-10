// Wobux: Wobble Town's premium currency, one wallet for every game in town (separate from each game's own coins).
// The server keeps the balance on the account (shared/api.ts AccountView.wobux); guests have none. Daily challenges
// (ui/menu/Daily.tsx) and the daily login reward (the phone's Rewards app) pay them. This has the gem icon, the chip
// on the HUD and the main menu, and the little panel the chip opens.

import { useId } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { ui, uiStore } from '../store';
import { Button, Dialog, Note, cx } from '../kit';

/** my balance (0 for guests, and for an account view saved before Wobux existed) */
export function useWobux(): number {
    return useStore(accountStore, (s) => Math.max(0, Math.floor(s.acct?.wobux ?? 0)));
}

export const fmtWobux = (n: number): string => n.toLocaleString('en-US');

// a pointy-topped hexagon about (32, 32)
const hex = (r: number, cy = 32): string => [0, 1, 2, 3, 4, 5].map((i) => {
    const a = (i * 60 - 90) * Math.PI / 180;
    return `${(32 + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
}).join(' ');
const OUTER = hex(27), INNER = hex(17.5);
// the six bevel facets between the gold rim and the jewel, lit from the top left
const FACETS = [0, 1, 2, 3, 4, 5].map((i) => {
    const o = OUTER.split(' '), n = INNER.split(' '), j = (i + 1) % 6;
    return { pts: `${o[i]} ${o[j]} ${n[j]} ${n[i]}`, light: [0.3, -0.12, -0.28, -0.18, 0.15, 0.5][i]! };
});

/** the Wobux gem: a faceted gold hexagon holding a violet jewel with a W on it, and a sparkle */
export function WobuxIcon({ className, sparkle = true }: { className?: string; sparkle?: boolean }) {
    // gradient ids must be unique on the page (and useId's colons don't belong in url(#...))
    const k = 'wbx' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
    return (
        <svg className={cx('wbx-ico', className)} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
            <defs>
                <linearGradient id={k + 'g'} x1="0" y1="0" x2="0.35" y2="1">
                    <stop offset="0" stopColor="#fff7c2" /><stop offset="0.35" stopColor="#ffd437" /><stop offset="0.72" stopColor="#f59a00" /><stop offset="1" stopColor="#b85c00" />
                </linearGradient>
                <radialGradient id={k + 'j'} cx="0.38" cy="0.3" r="0.85">
                    <stop offset="0" stopColor="#e7a6ff" /><stop offset="0.35" stopColor="#a64dff" /><stop offset="0.75" stopColor="#6420d8" /><stop offset="1" stopColor="#35118f" />
                </radialGradient>
                <linearGradient id={k + 'w'} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#ffe27a" />
                </linearGradient>
                <clipPath id={k + 'c'}><polygon points={INNER} /></clipPath>
            </defs>
            {/* the drop under it, then the rim with its ink outline */}
            <polygon points={hex(27, 34.5)} fill="#1d2350" stroke="#1d2350" strokeWidth="5" strokeLinejoin="round" />
            <polygon points={OUTER} fill={`url(#${k}g)`} stroke="#1d2350" strokeWidth="5" strokeLinejoin="round" />
            {FACETS.map((f, i) => <polygon key={i} points={f.pts} fill={f.light > 0 ? '#ffffff' : '#5a2a00'} fillOpacity={Math.abs(f.light)} />)}
            {/* the jewel, a gleam across it, and the W */}
            <polygon points={INNER} fill={`url(#${k}j)`} stroke="#2a0d70" strokeWidth="1.6" strokeLinejoin="round" />
            <g clipPath={`url(#${k}c)`}>
                <polygon className="wbx-ico__gleam" points="8,44 30,8 38,8 16,44" fill="#ffffff" fillOpacity="0.28" />
            </g>
            <polyline points="21.5,25 26,40 32,30.5 38,40 42.5,25" fill="none" stroke="#1d0a5c" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" transform="translate(0 1.6)" />
            <polyline points="21.5,25 26,40 32,30.5 38,40 42.5,25" fill="none" stroke={`url(#${k}w)`} strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
            {/* a glint on the rim */}
            <path d="M14.5 18.5 L28 10.6" stroke="#ffffff" strokeOpacity="0.9" strokeWidth="2.6" strokeLinecap="round" />
            {sparkle && <path className="wbx-ico__spark" d="M54 3 L55.8 8.2 L61 10 L55.8 11.8 L54 17 L52.2 11.8 L47 10 L52.2 8.2 Z" fill="#ffffff" stroke="#1d2350" strokeWidth="1.8" strokeLinejoin="round" />}
        </svg>
    );
}

/** the balance: the gem and the number. Press it for what Wobux are. */
export function WobuxChip({ id, className }: { id?: string; className?: string }) {
    const n = useWobux();
    return (
        <button type="button" id={id} className={cx('wbx-chip wt-pill wt-pill--btn', className)} onClick={() => uiStore.setState({ wobux: true })}
            title="Wobux" aria-label={`${fmtWobux(n)} Wobux`}>
            <WobuxIcon />
            <b className="wbx-chip__n">{fmtWobux(n)}</b>
        </button>
    );
}

/** what Wobux are, and how many I have */
export function WobuxInfo() {
    const n = useWobux();
    const acct = useStore(accountStore, (s) => s.acct);
    const close = () => uiStore.setState({ wobux: false });
    return (
        <Dialog id="wobuxInfo" className="wbx-info" label="Wobux" title="Wobux" icon={<WobuxIcon sparkle={false} />} tone="grape" onClose={close}>
            <div className="wbx-info__hero">
                <WobuxIcon className="wbx-info__gem" />
                <div>
                    <b className="wbx-info__n">{fmtWobux(n)}</b>
                    <span className="wbx-info__unit">Wobux</span>
                </div>
            </div>
            <p className="wbx-info__text">Wobux are Wobble Town's premium currency: one wallet that works in every game in town, apart from the coins you earn inside each game.</p>
            <Note icon="target" tone="sun">Earn Wobux with Daily Challenges: three new ones every day, and more for every day in a row you play.</Note>
            {acct && <Button tone="sun" wide icon="target" className="wbx-info__daily" onClick={() => { close(); ui.openMenu('daily'); }}>Daily challenges</Button>}
            <Note icon="star" tone="grape">And collect free Wobux every day from the Rewards app on your phone: 10 a day, 50 on day 7 of your streak.</Note>
            {!acct && (
                <p className="wbx-info__guest">
                    Wobux live on your account, so guests can't keep any. <Button size="sm" tone="sun" onClick={() => { close(); ui.openMenu('account'); }}>Make an account</Button>
                </p>
            )}
            <Button tone="grape" size="lg" wide onClick={close} autoFocus>OK</Button>
        </Dialog>
    );
}

// The casino's HUD pieces, shared by every table and machine: amounts, your credits, the bet box (type any amount down
// to CR 0.01, or build it from chips), playing cards and chips as pictures. Built on the Wobble kit (styles/kit.css);
// the casino's own touches (gold, felt) are in casino.css.

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { Button } from '../../ui/kit/Button';
import { Icon } from '../../icons/Icon';
import { fmtC, parseC, creditStore } from '../../state/credits';
import { CHIPS, cardUrl, chipUrl } from './cardart';
import { cardName, type Card } from './cards';
import './casino.css';

/** an amount: CR 12.50 */
export function Money({ c, sign, short, className }: { c: number; sign?: boolean; short?: boolean; className?: string }) {
    return <span className={'cz-money' + (c < 0 ? ' is-neg' : sign && c > 0 ? ' is-pos' : '') + (className ? ' ' + className : '')}>{fmtC(c, { sign, short })}</span>;
}

/** your casino credits, flashing the last change */
export function Wallet({ label = 'Credits', className }: { label?: string; className?: string }) {
    const cents = useStore(creditStore, (s) => s.cents), flash = useStore(creditStore, (s) => s.flash);
    const [shown, setShown] = useState<{ d: number; n: number } | null>(null);
    useEffect(() => {
        if (!flash.n || !flash.d) return;
        setShown(flash);
        const t = setTimeout(() => setShown(null), 1600);
        return () => clearTimeout(t);
    }, [flash]);
    return (
        <div className={'cz-wallet wk-plate' + (className ? ' ' + className : '')}>
            <span className="cz-coin" aria-hidden="true"><Icon name="coins" /></span>
            <span className="cz-wallet__txt"><span className="wk-label">{label}</span><b className="cz-wallet__n">{fmtC(cents)}</b></span>
            {shown && <span key={shown.n} className={'cz-wallet__d ' + (shown.d > 0 ? 'is-pos' : 'is-neg')}>{fmtC(shown.d, { sign: true })}</span>}
        </div>
    );
}

/** the chips you can add to a bet with one press (cents) */
export const QUICK = [1, 10, 100, 500, 2500, 10000, 100000] as const;

/**
 * The bet box: type an amount (CR 0.01 and up, two decimals at most) or press chips to add to it; ½, ×2 and Max.
 * `value` and `onChange` are in cents. `max` is what you can bet (your stack, or the table's limit).
 */
export function BetBox({ value, onChange, min = 1, max, disabled, label = 'Bet', chips = QUICK, compact }: {
    value: number; onChange: (c: number) => void; min?: number; max: number; disabled?: boolean; label?: string; chips?: readonly number[]; compact?: boolean;
}) {
    const [text, setText] = useState(() => (value / 100).toFixed(2));
    const [bad, setBad] = useState(false);
    // someone else (a chip, ×2) changed it: show it
    useEffect(() => { const p = parseC(text); if (p !== value) { setText((value / 100).toFixed(2)); setBad(false); } }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
    const clampC = (c: number) => Math.max(0, Math.min(max, Math.round(c)));
    const type = (t: string) => {
        setText(t);
        const c = parseC(t);
        if (c === null) { setBad(true); return; }
        setBad(c > max || (c > 0 && c < min));
        onChange(Math.min(c, max));
    };
    const set = (c: number) => { const v = clampC(c); onChange(v); setText((v / 100).toFixed(2)); setBad(false); };
    return (
        <div className={'cz-bet' + (compact ? ' cz-bet--compact' : '') + (disabled ? ' is-off' : '')}>
            <label className="cz-bet__row">
                <span className="wk-label">{label}</span>
                <span className="cz-bet__field">
                    <span className="cz-bet__w" aria-hidden="true">CR</span>
                    <input className={'wk-input cz-bet__input' + (bad ? ' is-bad' : '')} inputMode="decimal" value={text} disabled={disabled} aria-label={`${label} in credits`}
                        onChange={(e) => type(e.target.value)} onBlur={() => { if (!bad) setText((value / 100).toFixed(2)); }}
                        onKeyDown={(e) => e.stopPropagation()} />
                </span>
            </label>
            <div className="cz-bet__chips">
                {chips.map((c) => {
                    const k = CHIPS.findIndex((x) => x.c === c);
                    return (
                        <button key={c} type="button" className="cz-chipbtn" disabled={disabled || value + c > max} onClick={() => set(value + c)} aria-label={`Add ${fmtC(c)}`} title={`+${fmtC(c)}`}>
                            {k >= 0 ? <img src={chipUrl(k)} alt="" draggable={false} /> : <span>+{fmtC(c)}</span>}
                        </button>
                    );
                })}
            </div>
            <div className="cz-bet__ops">
                <Button size="sm" tone="plate" disabled={disabled} onClick={() => set(Math.max(min, Math.floor(value / 2)))}>½</Button>
                <Button size="sm" tone="plate" disabled={disabled} onClick={() => set(value * 2)}>×2</Button>
                <Button size="sm" tone="plate" disabled={disabled} onClick={() => set(min)}>Min</Button>
                <Button size="sm" tone="plate" disabled={disabled} onClick={() => set(max)}>Max</Button>
                <Button size="sm" tone="plate" disabled={disabled} onClick={() => set(0)}>Clear</Button>
            </div>
        </div>
    );
}

/** a playing card picture (null = face down) */
export function PlayingCard({ c, size = 'md', className, dim }: { c: Card | null; size?: 'sm' | 'md' | 'lg'; className?: string; dim?: boolean }) {
    return <img className={`cz-card cz-card--${size}${dim ? ' is-dim' : ''}${className ? ' ' + className : ''}`} src={cardUrl(c)} alt={c === null ? 'Face-down card' : cardName(c)} draggable={false} />;
}

/** a row of cards, overlapping a little */
export function Hand({ cards, size = 'md', label, total }: { cards: (Card | null)[]; size?: 'sm' | 'md' | 'lg'; label?: ReactNode; total?: ReactNode }) {
    return (
        <div className="cz-hand">
            {label != null && <div className="cz-hand__label">{label}</div>}
            <div className="cz-hand__cards">{cards.map((c, i) => <PlayingCard key={i} c={c} size={size} />)}</div>
            {total != null && <div className="cz-hand__total">{total}</div>}
        </div>
    );
}

/** one chip picture */
export const Chip = ({ k }: { k: number }) => <img className="cz-chip" src={chipUrl(k)} alt={CHIPS[k]?.label ?? ''} draggable={false} />;

/** a big word in the middle of the screen (WIN!, BLACKJACK!) */
export function Banner({ text, sub, tone = 'sun' }: { text: string; sub?: ReactNode; tone?: 'sun' | 'leaf' | 'berry' | 'grape' | 'sky' }) {
    return (
        <div className={`cz-banner cz-banner--${tone}`} role="status">
            <b className="cz-banner__t">{text}</b>
            {sub != null && <span className="cz-banner__s">{sub}</span>}
        </div>
    );
}

/** a countdown bar: `left` of `total` seconds */
export function Timer({ left, total }: { left: number; total: number }) {
    const k = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    return <div className={'wk-bar wk-bar--sm cz-timer' + (k < 0.25 ? ' wk-bar--berry' : ' wk-bar--sun')} style={{ '--v': k } as CSSProperties} />;
}

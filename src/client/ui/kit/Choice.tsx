// Picking things: a segmented bar, a row of chips, an on/off switch, a slider, colour swatches, big pick cards.
// All keyboard-friendly: the groups are radiogroups, the switch is a switch.

import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../../icons/Icon';
import { cx } from './cx';

export interface Opt<T> { value: T; label: ReactNode; title?: string }

type Val = string | number | boolean;

/** one of a few, side by side */
export function Seg<T extends Val>({ value, options, onChange, disabled, label }: { value: T; options: Opt<T>[]; onChange?: (v: T) => void; disabled?: boolean; label: string }) {
    return (
        <div className="wk-seg" role="radiogroup" aria-label={label}>
            {options.map((o) => (
                <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={cx('wk-seg__opt', o.value === value && 'is-on')}
                    title={o.title} disabled={disabled && o.value !== value} onClick={() => { if (o.value !== value) onChange?.(o.value); }}>{o.label}</button>
            ))}
        </div>
    );
}

/** one of many, as a wrapping row of pills */
export function Chips<T extends Val>({ value, options, onChange, disabled, label, labelledBy }: { value: T; options: Opt<T>[]; onChange?: (v: T) => void; disabled?: boolean; label?: string; labelledBy?: string }) {
    return (
        <div className="wk-row wk-row--wrap wt-chips" role="radiogroup" aria-label={label} aria-labelledby={labelledBy}>
            {options.map((o) => (
                <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={cx('wk-chip', o.value === value && 'is-on')}
                    title={o.title} disabled={disabled && o.value !== value} onClick={() => { if (o.value !== value) onChange?.(o.value); }}>{o.label}</button>
            ))}
        </div>
    );
}

/** one of many, as big cards with a picture (champions, agents, tracks). A `locked` card (not yours yet) shows its `badge`. */
export function PickCards<T extends Val>({ value, options, onChange, disabled, labelledBy }: { value: T; options: (Opt<T> & { icon: ReactNode; locked?: boolean; badge?: ReactNode })[]; onChange?: (v: T) => void; disabled?: boolean; labelledBy?: string }) {
    return (
        <div className="wt-picks" role="radiogroup" aria-labelledby={labelledBy}>
            {options.map((o) => (
                <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={cx('wk-card wt-pick', o.value === value && 'is-on', disabled && o.value !== value && 'is-off', o.locked && 'is-locked')}
                    title={o.title} disabled={disabled && o.value !== value} onClick={() => { if (o.value !== value) onChange?.(o.value); }}>
                    <span className="wt-pick__icon" aria-hidden="true">{o.icon}</span>
                    <span className="wt-pick__name">{o.label}</span>
                    {o.badge != null && <span className="wt-pick__badge">{o.badge}</span>}
                    {o.value === value && <span className="wt-pick__tick" aria-hidden="true"><Icon name="check" /></span>}
                </button>
            ))}
        </div>
    );
}

export function Switch({ on, onChange, label, labelledBy, disabled, id }: { on: boolean; onChange?: (v: boolean) => void; label?: string; labelledBy?: string; disabled?: boolean; id?: string }) {
    return (
        <button id={id} type="button" role="switch" aria-checked={on} aria-label={label} aria-labelledby={labelledBy} disabled={disabled}
            className={cx('wk-switch', on && 'is-on')} onClick={() => onChange?.(!on)} />
    );
}

/** a slider with its value in a tag beside it */
export function Slider({ value, min, max, step, onChange, label, labelledBy, disabled, show }: {
    value: number; min: number; max: number; step: number; onChange?: (v: number) => void; label?: string; labelledBy?: string; disabled?: boolean;
    /** how the value reads ("70%"); false for none */
    show?: ((v: number) => ReactNode) | false;
}) {
    const v = max > min ? (value - min) / (max - min) : 0;
    return (
        <div className="wt-slider">
            <input type="range" className="wk-range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} aria-labelledby={labelledBy}
                style={{ '--v': v } as CSSProperties} onChange={(e) => onChange?.(Number(e.currentTarget.value))} />
            {show !== false && <b className="wk-tag wt-slider__v">{show ? show(value) : value}</b>}
        </div>
    );
}

export function Swatches({ list, value, onPick, label }: { list: readonly string[]; value: string; onPick: (c: string) => void; label: string }) {
    const cur = value.toLowerCase();
    return (
        <div className="wt-swatches" role="radiogroup" aria-label={label}>
            {list.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={c.toLowerCase() === cur} aria-label={c} className={cx('wk-swatch', c.toLowerCase() === cur && 'is-on')}
                    style={{ background: c }} onClick={() => onPick(c)} />
            ))}
        </div>
    );
}

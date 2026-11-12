// A labelled text field (.wk-input) with an optional hint under the label.

import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from './cx';

export function Field({ label, hint, bad, className, ...p }: { label: ReactNode; hint?: ReactNode; bad?: boolean } & ComponentPropsWithRef<'input'>) {
    return (
        <label className="wt-field">
            <span className="wt-field__label">{label}{hint && <small> {hint}</small>}</span>
            <input {...p} className={cx('wk-input', bad && 'is-bad', className)} />
        </label>
    );
}

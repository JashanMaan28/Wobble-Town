// The festival ticket (styles/festival.css): the one big thing to press on a games screen. A tangerine ticket with
// notched ends, its label big, and a marigold stub with two short words and the key that presses it.

import type { ReactNode } from 'react';
import type { IconName } from '../../icons/core';
import { Icon, cx } from '../kit';

export function Ticket({ id, className, label, icon, stub, keyHint, disabled, onClick, title, 'aria-label': ariaLabel }: {
    id?: string; className?: string; label: ReactNode; icon?: IconName;
    /** the stub's two words: small on top, big below */
    stub: [string, string]; keyHint?: string; disabled?: boolean; onClick: () => void; title?: string; 'aria-label'?: string;
}) {
    return (
        <button type="button" id={id} className={cx('fx-ticket gx-ticket', className)} onClick={onClick} disabled={disabled} title={title} aria-label={ariaLabel}
            aria-keyshortcuts={keyHint}>
            <span className="fx-ticket__body">
                <span className="fx-ticket__main">
                    {icon && <Icon name={icon} className="gx-ticket__icon" />}
                    <span className="fx-ticket__label">{label}</span>
                </span>
                <span className="fx-ticket__stub" aria-hidden="true">
                    <small>{stub[0]}</small><b>{stub[1]}</b>
                    {keyHint && <kbd className="wk-key wk-key--sm wt-keyhint">{keyHint}</kbd>}
                </span>
            </span>
        </button>
    );
}

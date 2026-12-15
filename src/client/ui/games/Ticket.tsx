// The one thing to press on a games screen (Afterglow, styles/ui-games.css): a wide mint button with a play mark,
// its label big, a short line under it and the key that presses it. (Still called Ticket: the lobbies and Game
// Select import it by that name, and the tests find it by its id and class.)

import type { ReactNode } from 'react';
import type { IconName } from '../../icons/core';
import { Icon, cx } from '../kit';

export function Ticket({ id, className, label, icon, stub, keyHint, disabled, onClick, title, 'aria-label': ariaLabel }: {
    id?: string; className?: string; label: ReactNode; icon?: IconName;
    /** two short words under the label ("vs", "Bots"), read together */
    stub: [string, string]; keyHint?: string; disabled?: boolean; onClick: () => void; title?: string; 'aria-label'?: string;
}) {
    return (
        <button type="button" id={id} className={cx('ag-play gx-ticket', className)} onClick={onClick} disabled={disabled} title={title} aria-label={ariaLabel}
            aria-keyshortcuts={keyHint}>
            <span className="ag-play__mark" aria-hidden="true"><Icon name={icon ?? 'play'} /></span>
            <span className="ag-play__text">
                <span className="ag-play__label">{label}</span>
                <span className="ag-play__sub" aria-hidden="true">{stub[0]} {stub[1]}</span>
            </span>
            {keyHint && <kbd className="ag-play__key wt-keyhint" aria-hidden="true">{keyHint}</kbd>}
        </button>
    );
}

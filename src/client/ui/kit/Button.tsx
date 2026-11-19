// The chunky button (.wk-btn): a colour, a size, an optional sticker icon and a badge.

import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Icon } from '../../icons/Icon';
import { ICONS, type IconName } from '../../icons/core';
import { cx } from './cx';

export type Tone = 'white' | 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang' | 'paper' | 'plate';
export type Size = 'sm' | 'md' | 'lg' | 'xl';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
    tone?: Tone;
    size?: Size;
    /** an icon from the set by name ('play'), or any element, before the label */
    icon?: IconName | ReactNode;
    /** a small key hint after the label (Esc, Enter), hidden on touch screens */
    keyHint?: string;
    /** fill the width */
    wide?: boolean;
    /** a square icon-only button (give it an aria-label) */
    square?: boolean;
    /** a round icon-only button */
    round?: boolean;
    /** the big icon with its name under it */
    tile?: boolean;
    /** the red number on the corner */
    badge?: number | string | null;
    on?: boolean;
}

/** an icon given by name, or the element as it is */
export const iconNode = (icon: IconName | ReactNode): ReactNode => (typeof icon === 'string' && icon in ICONS ? <Icon name={icon as IconName} /> : icon);

export function Button({ tone = 'white', size = 'md', icon, keyHint, wide, square, round, tile, badge, on, className, children, type = 'button', ...rest }: ButtonProps) {
    return (
        <button type={type} {...rest} className={cx('wk-btn', tone !== 'white' && `wk-btn--${tone}`, size !== 'md' && `wk-btn--${size}`,
            wide && 'wk-btn--wide', (square || round) && 'wk-btn--icon', round && 'wk-btn--round', tile && 'wk-btn--tile', on && 'is-down', className)}>
            {icon != null && <span className="wk-btn__icon" aria-hidden="true">{iconNode(icon)}</span>}
            {children}
            {keyHint && <span className="wk-btn__key wt-keyhint" aria-hidden="true">{keyHint}</span>}
            {badge != null && badge !== 0 && badge !== '' && <span className="wk-badge">{badge}</span>}
        </button>
    );
}

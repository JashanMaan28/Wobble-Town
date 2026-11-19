// Surfaces: the cream menu panel with its coloured ribbon, the dark HUD plate, a card.

import type { ComponentPropsWithRef, ReactNode } from 'react';
import type { IconName } from '../../icons/core';
import { iconNode } from './Button';
import { Sash } from './Art';
import { cx } from './cx';

type RibbonTone = 'sky' | 'sun' | 'leaf' | 'berry' | 'grape' | 'tang';

export function Ribbon({ tone = 'sky', icon, children, right }: { tone?: RibbonTone; icon?: IconName | ReactNode; children: ReactNode; right?: ReactNode }) {
    return (
        <div className={cx('wk-ribbon', tone !== 'sky' && `wk-ribbon--${tone}`)}>
            {icon != null && <span className="wt-ribbon__icon" aria-hidden="true">{iconNode(icon)}</span>}
            <div className="wk-ribbon__text">{children}</div>
            {right != null && <span className="wk-ribbon__right">{right}</span>}
        </div>
    );
}

export interface PanelProps extends ComponentPropsWithRef<'div'> {
    /** the ribbon across the top: its text */
    ribbon?: ReactNode;
    tone?: RibbonTone;
    icon?: IconName | ReactNode;
    /** something on the right end of the ribbon (a count, a button) */
    right?: ReactNode;
    /** or a folded sash hanging over the top edge, holding the panel's name */
    sash?: ReactNode;
    inset?: boolean;
    flat?: boolean;
}

export function Panel({ ribbon, tone, icon, right, sash, inset, flat, className, children, ...rest }: PanelProps) {
    return (
        <div {...rest} className={cx('wk-panel', inset && 'wk-panel--inset', flat && 'wk-panel--flat', sash != null && 'wt-sashed', className)}>
            {sash != null && <Sash tone={tone}>{sash}</Sash>}
            {ribbon != null && <Ribbon tone={tone} icon={icon} right={right}>{ribbon}</Ribbon>}
            {children}
        </div>
    );
}

export function Plate({ pill, light, className, ...rest }: ComponentPropsWithRef<'div'> & { pill?: boolean; light?: boolean }) {
    return <div {...rest} className={cx('wk-plate', pill && 'wk-plate--pill', light && 'wk-plate--light', className)} />;
}

export interface CardProps extends ComponentPropsWithRef<'button'> {
    on?: boolean;
    off?: boolean;
}

/** a tile you press (a game, an item, a choice) */
export function Card({ on, off, className, type = 'button', ...rest }: CardProps) {
    return <button type={type} {...rest} className={cx('wk-card', on && 'is-on', off && 'is-off', className)} />;
}

/** a card that holds other buttons: it lifts on hover but isn't one itself */
export function Box({ slot, locked, still, className, ...rest }: ComponentPropsWithRef<'div'> & { slot?: boolean; locked?: boolean; still?: boolean }) {
    return <div {...rest} className={cx('wk-card', still ? 'wk-card--static' : 'wk-card--box', slot && 'wk-card--slot', locked && 'wk-card--locked', className)} />;
}

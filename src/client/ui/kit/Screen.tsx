// A full-screen menu (.wk-screen): rays behind, Back and the name in big lettering at the top, a body that scrolls,
// big buttons at the foot. And a Dialog: a small panel in the middle of the screen. Both take focus when they open,
// so the keyboard starts inside.

import { useEffect, useRef, type ReactNode } from 'react';
import type { IconName } from '../../icons/core';
import { Icon } from '../../icons/Icon';
import { cx } from './cx';
import { Button, iconNode } from './Button';
import { Panel } from './Panel';
import { Sparks } from './Art';
import { Title } from './bits';

function useFocusIn<T extends HTMLElement>() {
    const box = useRef<T>(null);
    useEffect(() => {
        const el = box.current;
        if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    }, []);
    return box;
}

export interface ScreenProps {
    id?: string;
    className?: string;
    /** the screen's name: big outlined letters in the header */
    title: ReactNode;
    /** the name for screen readers when the title isn't plain text */
    label: string;
    icon?: IconName | ReactNode;
    /** spark marks either side of the name (the screens you reach first: Game Select, Paused) */
    sparks?: boolean;
    /** Back (top left); omit for no Back button */
    onBack?: () => void;
    backLabel?: string;
    backId?: string;
    /** things on the right of the header */
    right?: ReactNode;
    /** the bar of big buttons along the bottom */
    foot?: ReactNode;
    bodyClass?: string;
    children: ReactNode;
}

export function Screen({ id, className, title, label, icon, sparks, onBack, backLabel = 'Back', backId, right, foot, bodyClass, children }: ScreenProps) {
    const box = useFocusIn<HTMLDivElement>();
    return (
        <div ref={box} id={id} className={cx('wk wk-screen', className)} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
            <header className="wk-screen__head">
                {onBack && <Button id={backId} tone="paper" size="lg" icon="back" keyHint="Esc" onClick={onBack} className="wt-back">{backLabel}</Button>}
                <div className={cx('wk-screen__name', sparks && 'wt-screen__name--sparks')}>
                    {sparks && <Sparks side="l" />}
                    {icon != null && !sparks && <span className="wk-screen__icon" aria-hidden="true">{iconNode(icon)}</span>}
                    <Title>{title}</Title>
                    {sparks && <Sparks side="r" />}
                </div>
                {right != null && <div className="wt-screen__right">{right}</div>}
            </header>
            <div className={cx('wk-screen__body', bodyClass)}>{children}</div>
            {foot != null && <footer className="wk-screen__foot">{foot}</footer>}
        </div>
    );
}

export interface DialogProps {
    id?: string;
    className?: string;
    label: string;
    title?: ReactNode;
    tone?: 'sky' | 'sun' | 'leaf' | 'berry' | 'grape' | 'tang';
    icon?: IconName | ReactNode;
    /** a click on the dim part, or the close button */
    onClose?: () => void;
    children: ReactNode;
}

export function Dialog({ id, className, label, title, tone, icon, onClose, children }: DialogProps) {
    const box = useFocusIn<HTMLDivElement>();
    const close = onClose && <Button size="sm" square tone="paper" onClick={onClose} aria-label="Close" title="Close (Esc)" className="wt-close"><Icon name="close" /></Button>;
    return (
        <div className="wk wk-dialog" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
            <Panel ref={box} id={id} className={className} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ribbon={title} tone={tone} icon={icon} right={close}>
                {children}
            </Panel>
        </div>
    );
}

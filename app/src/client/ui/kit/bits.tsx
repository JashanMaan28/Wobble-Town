// Small kit pieces: outlined titles, tags, key caps, bars, notes, headings, the waiting spinner, a player's head.

import type { CSSProperties, ReactNode } from 'react';
import type { AvatarConfig } from '../../engine';
import type { Avatar } from '../../../shared/protocol';
import type { IconName } from '../../icons/core';
import { useHeadshot } from '../common/thumbs';
import { iconNode } from './Button';
import { cx } from './cx';

type Hue = 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang';

/** big outlined lettering; `accent` colours the words after the first ("WOBBLE <sun>KART</sun>") */
export function Title({ children, size, tone, accent, className, as: As = 'h2' }: { children: ReactNode; size?: 'md' | 'sm'; tone?: Hue; accent?: Hue; className?: string; as?: 'h1' | 'h2' | 'h3' | 'div' }) {
    let body = children;
    if (accent && typeof children === 'string') {
        const [a, ...b] = children.split(' ');
        body = <>{a}{b.length > 0 && <> <span className={`wk-title--${accent}`}>{b.join(' ')}</span></>}</>;
    }
    return <As className={cx('wk-title', size && `wk-title--${size}`, tone && `wk-title--${tone}`, className)}>{body}</As>;
}

export function Tag({ tone, children, className, title }: { tone?: Hue; children: ReactNode; className?: string; title?: string }) {
    return <span className={cx('wk-tag', tone && `wk-tag--${tone}`, className)} title={title}>{children}</span>;
}

export function Key({ children, lg, wide }: { children: ReactNode; lg?: boolean; wide?: boolean }) {
    return <kbd className={cx('wk-key', lg && 'wk-key--lg', wide && 'wk-key--wide')}>{children}</kbd>;
}

/** a bar that fills from 0 to 1 */
export function Bar({ value, tone, size, label, className }: { value: number; tone?: Exclude<Hue, 'leaf'> | 'leaf'; size?: 'sm' | 'lg'; label?: string; className?: string }) {
    const v = Math.max(0, Math.min(1, value));
    return <div className={cx('wk-bar', tone && tone !== 'leaf' && `wk-bar--${tone}`, size && `wk-bar--${size}`, className)} style={{ '--v': v } as CSSProperties}
        role={label ? 'progressbar' : undefined} aria-label={label} aria-valuenow={label ? Math.round(v * 100) : undefined} aria-hidden={label ? undefined : true} />;
}

export function Dot({ tone }: { tone?: 'leaf' | 'sun' | 'berry' }) {
    return <i className={cx('wk-dot', tone && `wk-dot--${tone}`)} aria-hidden="true" />;
}

export function Note({ icon, tone, children, className }: { icon?: IconName | ReactNode; tone?: 'sun' | 'berry' | 'leaf' | 'grape'; children: ReactNode; className?: string }) {
    return (
        <div className={cx('wk-note', tone && `wk-note--${tone}`, className)}>
            {icon != null && <span className="wk-note__icon" aria-hidden="true">{iconNode(icon)}</span>}
            <div>{children}</div>
        </div>
    );
}

/** a section name inside a screen; `count` is a tag after it */
export function Heading({ children, icon, count, className, right }: { children: ReactNode; icon?: IconName; count?: ReactNode; className?: string; right?: ReactNode }) {
    return (
        <h3 className={cx('wk-heading', className)}>
            {icon && iconNode(icon)}
            <span>{children}</span>
            {count != null && <Tag>{count}</Tag>}
            {right != null && <span className="wk-heading__right">{right}</span>}
        </h3>
    );
}

export const Spinner = () => <div className="wk-spin" aria-hidden="true" />;

/** a headshot of any avatar, in the kit's outlined square */
export function Head({ av, size = 64, lg, sm, className }: { av: Avatar | AvatarConfig | null | undefined; size?: number; lg?: boolean; sm?: boolean; className?: string }) {
    const url = useHeadshot(av, size);
    const cls = cx('wk-head', lg && 'wk-head--lg', sm && 'wk-head--sm', className);
    return url ? <img className={cls} src={url} alt="" draggable={false} /> : <span className={cx(cls, 'is-empty')} aria-hidden="true" />;
}

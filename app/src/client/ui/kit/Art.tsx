// The kit's picture pieces: spark marks, the folded sash, a game card, and the icon of a lobby choice
// (an icon's SVG text, a picture, or a colour swatch: never text).

import type { CSSProperties, ComponentPropsWithRef, ReactNode } from 'react';
import { Icon } from '../../icons/Icon';
import { isSvg } from '../../icons/svg';
import { cx } from './cx';

export type Hue = 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang';

/** three little marks beside something important; `side` says which side of it they sit on */
export function Sparks({ side = 'l', tone, className, style }: { side?: 'l' | 'r'; tone?: 'white' | 'berry' | 'sky'; className?: string; style?: CSSProperties }) {
    return (
        <svg className={cx('wk-spark', side === 'r' && 'wk-spark--r', tone && `wk-spark--${tone}`, className)} style={style} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
            <rect x="2" y="17" width="20" height="7" rx="3.5" />
            <rect x="6" y="3" width="17" height="7" rx="3.5" transform="rotate(32 22 6)" />
            <rect x="6" y="30" width="17" height="7" rx="3.5" transform="rotate(-32 22 34)" />
        </svg>
    );
}

/** something with a spark on each side */
export function Sparked({ children, tone, className }: { children: ReactNode; tone?: 'white' | 'berry' | 'sky'; className?: string }) {
    return <span className={cx('wt-sparked', className)}><Sparks side="l" tone={tone} />{children}<Sparks side="r" tone={tone} /></span>;
}

/** the folded ribbon over the top of a panel, holding its name */
export function Sash({ tone, children, className }: { tone?: Hue; children: ReactNode; className?: string }) {
    return <div className={cx('wk-sash', tone && `wk-sash--${tone}`, className)}><span className="wt-sash__text">{children}</span></div>;
}

export interface GameCardProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
    name: string;
    art: string;
    tone: Hue;
    /** the player count in the corner, "1-8" */
    count?: string;
    live?: boolean;
    on?: boolean;
    off?: boolean;
    /** something over the picture (a lock) */
    children?: ReactNode;
}

/** a game's card: its picture, a glossy name band, the player count, LIVE when a match is on */
export function GameCard({ name, art, tone, count, live, on, off, className, style, children, type = 'button', ...rest }: GameCardProps) {
    return (
        <button type={type} {...rest} className={cx('wk-gamecard', `wk-gamecard--${tone}`, on && 'is-on', off && 'is-off', className)}
            style={{ backgroundImage: `url(${art})`, ...style }} aria-pressed={on}>
            {count && <span className="wk-gamecard__badge"><Icon name="friends" />{count}</span>}
            {live && <span className="wk-gamecard__badge wk-gamecard__badge--live"><i className="wt-livedot" aria-hidden="true" />LIVE</span>}
            {children}
            <span className="wk-gamecard__name">{name}</span>
        </button>
    );
}

const isPic = (s: string) => /^(\/|data:|https?:|\.\/)/.test(s);
const isColor = (s: string) => /^#[0-9a-f]{3,8}$/i.test(s);

/** a lobby choice's icon: the SVG sticker, the picture, or the colour as a round swatch. Anything else draws `fallback`. */
export function ChoiceIcon({ icon, fallback = null, className }: { icon: string | undefined; fallback?: ReactNode; className?: string }) {
    if (!icon) return <>{fallback}</>;
    if (isSvg(icon)) return <Icon raw={icon} className={className} />;
    if (isColor(icon)) return <span className={cx('wt-chswatch', className)} style={{ background: icon }} aria-hidden="true" />;
    if (isPic(icon)) return <img className={cx('wt-chimg', className)} src={icon} alt="" draggable={false} />;
    return <>{fallback}</>;
}

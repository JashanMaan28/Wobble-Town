// An icon in React: <Icon name="play" /> from the shared set, or <Icon raw={sword} /> for one a
// game imported itself. `tone` picks the fill ('sun', 'ink', 'flat'...), `size` the kit size.

import type { CSSProperties, ReactElement } from 'react';
import { ICONS, type IconName } from './core';
import { iconInner } from './svg';

export type IconTone = 'ink' | 'flat' | 'sun' | 'sky' | 'leaf' | 'berry' | 'grape' | 'tang' | 'blue' | 'red';

export interface IconProps {
    /** an icon from the shared set */
    name?: IconName;
    /** or the raw SVG text of any icon */
    raw?: string;
    /** the fill: white with a dark edge when left out; 'ink' and 'flat' have no edge */
    tone?: IconTone;
    size?: 'sm' | 'lg' | 'xl';
    className?: string;
    style?: CSSProperties;
    /** say what it means when the icon stands alone (a button with no words) */
    label?: string;
}

export function Icon({ name, raw, tone, size, className, style, label }: IconProps): ReactElement | null {
    const src = raw ?? (name ? ICONS[name] : '');
    if (!src) return null;
    const cls = 'wk-ico' + (tone ? ` wk-ico--${tone}` : '') + (size ? ` wk-ico--${size}` : '') + (className ? ' ' + className : '');
    return (
        <svg className={cls} style={style} viewBox="0 0 256 256" focusable="false" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
            dangerouslySetInnerHTML={{ __html: iconInner(src) }} />
    );
}

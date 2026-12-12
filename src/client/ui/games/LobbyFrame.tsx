// The frame both kinds of lobby sit in, and a section of lobby options.

import type { ReactNode } from 'react';
import { GAMES, type GameId } from '../../../shared/games';
import type { Json } from '../../../shared/protocol';
import type { OptionDef } from '../../games/types';
import type { IconName } from '../../icons/core';
import { Icon, Screen, cx, type Hue } from '../kit';
import { OptionField, visibleOptions } from './OptionField';
import { gameIcon, gameTone } from './meta';

/** the frame both kinds of lobby sit in: the game's name at the top, Back or Leave, the action bar at the foot.
 *  .ag puts it in the Afterglow look (styles/ui-games.css), like Game Select it opens from. */
export function LobbyFrame({ g, back, backId, backLabel, right, foot, children }: {
    g: GameId; back: () => void; backId?: string; backLabel: string; right?: ReactNode; foot?: ReactNode; children: ReactNode;
}) {
    const info = GAMES[g];
    const tone = gameTone(g);
    return (
        <Screen className={cx('panel lobby ag', `gm--${tone}`)} label={info.name + ' lobby'} title={info.name}
            icon={<span className={cx('lobby__icon', `ag-hue--${tone}`)}><Icon raw={gameIcon(g)} /></span>}
            onBack={back} backId={backId} backLabel={backLabel} right={right} foot={foot} bodyClass="lobby__body">
            {children}
        </Screen>
    );
}

/** a section of the lobby: a small name with an icon, something on the right of it, and what's in it */
export function Section({ title, icon, right, className, children }: { title: string; icon: IconName; right?: ReactNode; className?: string; children: ReactNode }) {
    return (
        <section className={cx('ag-sect', className)} aria-label={title}>
            <header className="ag-sect__head">
                <Icon name={icon} />
                <h3 className="ag-sect__name">{title}</h3>
                {right != null && <span className="ag-sect__right">{right}</span>}
            </header>
            {children}
        </section>
    );
}

/** a section of options (the host's settings, or my picks) */
export function Options({ title, icon, opts, values, value, readOnly, onChange, note }: {
    title: string; icon: IconName; tone?: Hue; opts: OptionDef[]; values: Record<string, Json>; value: Record<string, Json>;
    readOnly?: boolean; onChange: (k: string, v: Json) => void; note?: ReactNode;
}) {
    const shown = visibleOptions(opts, values);
    if (!shown.length) return null;
    return (
        <Section className={cx('optpanel', readOnly && 'is-readonly')} title={title} icon={icon} right={note}>
            {shown.map((o) => <OptionField key={o.key} o={o} value={value[o.key]} readOnly={readOnly} onChange={(v) => onChange(o.key, v)} />)}
        </Section>
    );
}

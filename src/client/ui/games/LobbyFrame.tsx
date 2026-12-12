// The frame both kinds of lobby sit in, and a panel of lobby options.

import type { ReactNode } from 'react';
import { GAMES, type GameId } from '../../../shared/games';
import type { Json } from '../../../shared/protocol';
import type { OptionDef } from '../../games/types';
import type { IconName } from '../../icons/core';
import { Icon, Panel, Screen, cx, type Hue } from '../kit';
import { OptionField, visibleOptions } from './OptionField';
import { gameIcon, gameTone } from './meta';
import './games.css';

/** the frame both kinds of lobby sit in: the game's name big at the top, Back or Leave, the action bar at the foot.
 *  .gx puts it in the seaside festival look (games.css), like the menus it opens from. */
export function LobbyFrame({ g, back, backId, backLabel, right, foot, children }: {
    g: GameId; back: () => void; backId?: string; backLabel: string; right?: ReactNode; foot?: ReactNode; children: ReactNode;
}) {
    const info = GAMES[g];
    const tone = gameTone(g);
    const [first, ...rest] = info.name.split(' ');
    const title = <>{first}{rest.length > 0 && <> <span className={`wk-title--${tone === 'sun' ? 'sky' : 'sun'}`}>{rest.join(' ')}</span></>}</>;
    return (
        <Screen className={cx('panel lobby gx', `gm--${tone}`)} label={info.name + ' lobby'} title={title}
            icon={<span className={cx('lobby__icon', `wk-tone--${tone}`)}><Icon raw={gameIcon(g)} /></span>}
            onBack={back} backId={backId} backLabel={backLabel} right={right} foot={foot} bodyClass="lobby__body">
            {children}
        </Screen>
    );
}

/** a panel of options (the host's settings, or my picks) */
export function Options({ title, icon, tone, opts, values, value, readOnly, onChange, note }: {
    title: string; icon: IconName; tone: Hue; opts: OptionDef[]; values: Record<string, Json>; value: Record<string, Json>;
    readOnly?: boolean; onChange: (k: string, v: Json) => void; note?: ReactNode;
}) {
    const shown = visibleOptions(opts, values);
    if (!shown.length) return null;
    return (
        <Panel className="optpanel" ribbon={title} icon={icon} tone={tone} right={note}>
            {shown.map((o) => <OptionField key={o.key} o={o} value={value[o.key]} readOnly={readOnly} onChange={(v) => onChange(o.key, v)} />)}
        </Panel>
    );
}

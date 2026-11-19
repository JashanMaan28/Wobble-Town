// The Wobbly Soccer HUD in the Wobble kit's glossy toy look (art/refs/ui-hud.png): the score pill at the top (blue on
// the left, red on the right, the clock or goal target in a cream pill between them), mute in the corner, the controls
// hint during the first countdown, a watching tag, and the full-time card (a cream panel with a sash and the two
// scores in glossy boxes). The stage itself (pitch, blobs, ball, banners) is the old game's art, drawn on the 2D
// canvas by draw.ts. Icons come from the icon set, never emoji.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { Icon } from '../../icons/Icon';
import type { IconName } from '../../icons';
import i_eye from '@phosphor-icons/core/fill/eye-fill.svg?raw';
import i_ball from '@phosphor-icons/core/fill/soccer-ball-fill.svg?raw';
import { soccerActions, soccerStore, type SoccerHud } from './store';
import './hud.css';

const use = <T,>(f: (s: SoccerHud) => T): T => useStore(soccerStore, f);
const useTouch = (): boolean => useStore(hudStore, (s) => s.touch);
/** which icon goes on a results button */
const btnIcon = (label: string): IconName => /rematch/i.test(label) ? 'repeat' : /town/i.test(label) ? 'home' : /lobby/i.test(label) ? 'people' : 'leave';

function Num({ v, pop, team }: { v: number; pop: number; team: 'blue' | 'red' }) {
    const [on, setOn] = useState(false);
    useEffect(() => { if (!pop) return; setOn(true); const t = setTimeout(() => setOn(false), 260); return () => clearTimeout(t); }, [pop]);
    return <b className={`soccer-num wk-num is-${team}` + (on ? ' is-pop' : '')} data-team={team}>{v}</b>;
}

function Score() {
    const sc = use((s) => s.sc), pop = use((s) => s.pop), tags = use((s) => s.tags), info = use((s) => s.info), low = use((s) => s.low);
    return <div className="soccer-top">
        <div className="soccer-score">
            <div className="soccer-half is-blue"><span className="soccer-tag wk-cap" title={tags[0]}>{tags[0]}</span><Num v={sc[0]} pop={pop[0]} team="blue" /></div>
            <div className={'soccer-mid' + (low ? ' is-low' : '')}><Icon name="timer" tone={low ? 'tang' : 'ink'} /><span className="soccer-info">{info}</span></div>
            <div className="soccer-half is-red"><Num v={sc[1]} pop={pop[1]} team="red" /><span className="soccer-tag wk-cap" title={tags[1]}>{tags[1]}</span></div>
        </div>
    </div>;
}

function Hint() {
    const on = use((s) => s.hint), touch = useTouch();
    if (!on) return null;
    return <div className="soccer-hint wk-plate wk-drop-in">
        {touch
            ? <>Hold <b>JUMP</b> to charge · <b><Icon name="caretLeft" tone="flat" /><Icon name="caretRight" tone="flat" /></b> lean to aim · let go to launch · <b>DIG</b> scoops the ball</>
            : <>Hold <kbd className="wk-key">W</kbd> to charge · <kbd className="wk-key">A</kbd><kbd className="wk-key">D</kbd> lean · let go to launch · <kbd className="wk-key">S</kbd> dig</>}
    </div>;
}

function Corner() {
    const muted = use((s) => s.muted), watching = use((s) => s.watching);
    return <div className="soccer-corner">
        {watching && <span className="soccer-watch wk-tag wk-tag--sun"><Icon raw={i_eye} />Watching</span>}
        <button type="button" className="wk-btn wk-btn--plate wk-btn--icon wk-btn--sm" title="Mute (M)" aria-label={muted ? 'Sound on' : 'Mute'} onClick={() => soccerActions.mute()}><Icon name={muted ? 'mute' : 'sound'} /></button>
        {watching && <button type="button" className="wk-btn wk-btn--berry wk-btn--sm" onClick={() => soccerActions.leave()}>Stop watching</button>}
    </div>;
}

function Results() {
    const r = use((s) => s.results), touch = useTouch();
    if (!r) return null;
    const team = r.team === 1 ? 'blue' : 'red';
    return <div className="soccer-overlay">
        <div className="soccer-card wk-panel wk-pop-in" role="dialog" aria-label="Full time">
            <div className={'wk-sash soccer-sash is-' + team}><Icon raw={i_ball} />Full time</div>
            {r.won !== null && <span className={'soccer-won wk-tag ' + (r.won ? 'wk-tag--leaf' : 'wk-tag--berry')}>{r.won ? <Icon name="trophy" /> : null}{r.won ? 'You win' : 'You lose'}</span>}
            <h2 className={`wk-title wk-title--md soccer-winner is-${team}`}>{r.title}</h2>
            <div className="soccer-final">
                <span className={'soccer-box is-blue' + (r.sc[0] > r.sc[1] ? ' is-win' : '')}><b className="wk-num">{r.sc[0]}</b></span>
                <span className="soccer-dash">–</span>
                <span className={'soccer-box is-red' + (r.sc[1] > r.sc[0] ? ' is-win' : '')}><b className="wk-num">{r.sc[1]}</b></span>
            </div>
            <p className="wk-muted soccer-sub">{r.sub}</p>
            {r.left !== null && <p className="soccer-back wk-label">Back to the lobby in {r.left}…</p>}
            <div className="soccer-btns">
                <button type="button" className="wk-btn wk-btn--sun wk-btn--lg" onClick={() => soccerActions.main()}><Icon name={btnIcon(r.main)} />{r.main}{!touch && <span className="wk-btn__key">Enter</span>}</button>
                {r.alt && <button type="button" className="wk-btn wk-btn--paper wk-btn--lg" onClick={() => soccerActions.alt()}><Icon name={btnIcon(r.alt)} tone="sky" />{r.alt}{!touch && <span className="wk-btn__key">Esc</span>}</button>}
            </div>
        </div>
    </div>;
}

export function Hud() {
    const open = use((s) => s.open);
    if (!open) return null;
    return <div className="soccer-hud wk">
        <Score />
        <Corner />
        <Hint />
        <Results />
    </div>;
}

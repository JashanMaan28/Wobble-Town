// The Wobble Tower HUD: the clock and round up top, the section plate, the height board down the left with a tall
// progress bar (a dot for everyone, the roof at the top), a red flash when you're sent back to the bottom, big
// messages, the countdown, the finish order after each round, and the watching bar. Reads only the tower store.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../icons/Icon';
import { TIER_NAMES, type Tier } from './sections';
import { TIER_COL } from './build';
import { towerHud, type TowerHudState } from './store';
import './hud.css';

const use = <T,>(f: (s: TowerHudState) => T): T => useStore(towerHud, f);

function Top() {
    const clock = use((s) => s.clock), low = use((s) => s.low), round = use((s) => s.round), phase = use((s) => s.phase), best = use((s) => s.best), hint = use((s) => s.hint);
    return (
        <div className="tower-top">
            <span className="wk-plate wk-plate--pill tower-round">Round <b className="wk-num">{round}</b></span>
            <span className={'wk-plate wk-plate--pill tower-clock' + (low ? ' tower-low' : '')}><Icon name="timer" tone="ink" /><b className="wk-num">{phase === 'post' ? '0:00' : clock}</b></span>
            {best && <span className="wk-plate wk-plate--pill tower-best"><Icon name="trophy" tone="sun" />{best}</span>}
            {hint && <span className="wk-tag tower-hint" key={hint}>{hint}</span>}
        </div>
    );
}

function Section() {
    const n = use((s) => s.section), of = use((s) => s.sections), name = use((s) => s.secName), tier = use((s) => s.tier) as Tier;
    const roof = n > of;
    return (
        <div className="wk-plate tower-sec" style={{ '--tier': roof ? '#ffcf3f' : TIER_COL[tier] } as React.CSSProperties}>
            <small>{roof ? 'THE ROOF' : `SECTION ${n} / ${of}`}</small>
            <b>{name}</b>
            {!roof && <i>{TIER_NAMES[tier]}</i>}
        </div>
    );
}

/** the height board: a tall bar with everyone's dot, and the names beside it, highest first */
function Board() {
    const board = use((s) => s.board), of = use((s) => s.sections);
    if (!board.length) return null;
    return (
        <div className="tower-board">
            <div className="tower-bar" aria-hidden="true">
                {Array.from({ length: of - 1 }, (_, k) => <span key={k} className="tower-tick" style={{ bottom: `${(k + 1) / of * 100}%` }} />)}
                <Icon name="crown" tone="sun" className="tower-crown" />
                {board.map((c) => (
                    <span key={c.id} className={'tower-dot' + (c.me ? ' is-me' : '') + (c.follow ? ' is-follow' : '')} style={{ bottom: `${c.h * 100}%`, background: c.color }} />
                ))}
            </div>
            <ol className="wk-panel wk-panel--flat tower-list">
                {board.slice(0, 8).map((c, k) => (
                    <li key={c.id} className={(c.me ? 'is-me' : '') + (c.follow ? ' is-follow' : '')}>
                        <span className="tower-pos wk-num">{c.place ? <Icon name={c.place === 1 ? 'crown' : 'check'} tone={c.place === 1 ? 'sun' : 'leaf'} size="sm" /> : k + 1}</span>
                        <span className="tower-sw" style={{ background: c.color }} />
                        <span className="tower-name">{c.name}</span>
                        <span className="tower-h wk-num">{c.place ? `#${c.place}` : `${Math.round(c.h * 100)}%`}</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

/** a red flash and a skull when you're sent back down */
function Died() {
    const died = use((s) => s.died);
    const [k, setK] = useState(0);
    useEffect(() => { if (died) setK(died); }, [died]);
    if (!k) return null;
    return <div key={k} className="tower-died" aria-hidden="true"><Icon name="skull" size="xl" /><b>YOU DIED</b></div>;
}

function Banner() {
    const b = use((s) => s.banner);
    if (!b) return null;
    return (
        <div key={b.id} className={`tower-banner wk-tone--${b.tone}`}>
            <b className="wk-title">{b.text}</b>
            {b.sub && <span>{b.sub}</span>}
        </div>
    );
}

function Count() {
    const c = use((s) => s.count), phase = use((s) => s.phase);
    if (phase !== 'wait' || c <= 0) return null;
    return <div key={c} className="tower-count wk-num">{c}</div>;
}

function Results() {
    const r = use((s) => s.results);
    if (!r) return null;
    return (
        <div className="wk-panel tower-res wk-drop-in" role="dialog" aria-label="Finish order">
            <div className="wk-sash wk-sash--grape"><Icon name="trophy" />{r.title}</div>
            {r.rows.length ? (
                <ol className="tower-rows">
                    {r.rows.map((row) => (
                        <li key={row.n} className={row.me ? 'is-me' : ''}>
                            <span className="wk-num tower-n">{row.n === 1 ? <Icon name="crown" tone="sun" /> : row.n}</span>
                            <span className="tower-name">{row.name}</span>
                            <span className="wk-num">{row.time}</span>
                        </li>
                    ))}
                </ol>
            ) : <p className="tower-none">The tower won this time.</p>}
            <p className="tower-next">A new tower in <b className="wk-num">{r.next}</b></p>
        </div>
    );
}

function Watching() {
    const w = use((s) => s.watching), f = use((s) => s.follow), next = use((s) => s.onNext), touch = use((s) => s.touch);
    if (!w) return null;
    return (
        <div className="tower-watch">
            <button type="button" className="wk-btn wk-btn--icon" onClick={() => next?.(-1)} aria-label="Previous climber"><Icon name="left" /></button>
            <span className="wk-plate wk-plate--pill"><Icon name="watch" />{f ? `Watching ${f}` : 'Waiting for climbers'}{!touch && <small> · ← →</small>}</span>
            <button type="button" className="wk-btn wk-btn--icon" onClick={() => next?.(1)} aria-label="Next climber"><Icon name="right" /></button>
        </div>
    );
}

export function Hud() {
    const on = use((s) => s.on);
    if (!on) return null;
    return (
        <div className="tower-hud">
            <Died />
            <Top />
            <Section />
            <Board />
            <Count />
            <Banner />
            <Results />
            <Watching />
        </div>
    );
}

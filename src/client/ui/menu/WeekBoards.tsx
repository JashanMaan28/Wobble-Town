// The showdown on the leaderboard screen (a season every 3 days): this season's three featured games, each with its
// own board that started from zero, the Wobux the top five win, how long is left, how far I am from a prize, and who
// won last season.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { GAMES } from '../../../shared/games';
import { LB_SEASON_DAYS, WEEK_ALSO, WEEK_PRIZES, ordinal, untilText, type WeekBoard } from '../../../shared/weekly';
import { useApp } from '../app';
import { ui } from '../store';
import { Button, Icon, Note, Spinner, cx } from '../kit';
import { gameIcon } from '../games/meta';
import { gameDef } from '../../games/registry';
import { gameStore, openLobby } from '../../state/game';
import { WobuxIcon } from '../common/Wobux';
import { checkPrizes, loadWeek, weekStore } from './weekly';
import './weekly.css';

const MEDAL = ['gold', 'silver', 'bronze', 'plain', 'plain'] as const;

/** "Ends in 2d 5h", ticking */
function useCountdown(to: number): string {
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
    return untilText(to - now);
}

function Prize({ n, place }: { n: number; place: number }) {
    return <span className={cx('wkb-prize', `wkb-prize--${MEDAL[place - 1] ?? 'plain'}`)}><WobuxIcon sparkle={false} />{n}</span>;
}

/** what I'm told under a board: my place, and how far off a prize I am */
function MyLine({ b, signedIn }: { b: WeekBoard; signedIn: boolean }) {
    if (!signedIn) return <div className="wkb-me"><Icon name="lock" tone="sun" /> Make an account to get on the board</div>;
    const m = b.mine;
    const unit = b.unit.toLowerCase();
    if (!m || !m.rank) return <div className="wkb-me"><Icon name="run" tone="sun" /> Get on the board: anyone on it wins <b>{WEEK_ALSO}</b> or more</div>;
    if (m.rank <= WEEK_PRIZES.length) return <div className="wkb-me wkb-me--top"><Icon name="crown" tone="sun" /> You're <b>{ordinal(m.rank)}</b> · on track for <Prize n={WEEK_PRIZES[m.rank - 1]!} place={m.rank} /></div>;
    const fifth = b.list[WEEK_PRIZES.length - 1];
    const gap = fifth ? fifth[1] - m.v + 1 : 1;
    return <div className="wkb-me"><Icon name="star" tone="sun" /> You're <b>{ordinal(m.rank)}</b> · <b>{gap}</b> more {gap === 1 ? unit.replace(/s$/, '') : unit} for 5th place</div>;
}

function Board({ b, i, me, signedIn }: { b: WeekBoard; i: number; me: string; signedIn: boolean }) {
    const phase = useStore(gameStore, (s) => s.phase);
    const canPlay = !!gameDef(b.g) && phase === 'town';
    return (
        <section className="wkb-card" style={{ animationDelay: `${i * 90}ms` }}>
            <header className="wkb-card__head">
                <span className="wkb-card__icon"><Icon raw={gameIcon(b.g)} /></span>
                <div><b>{GAMES[b.g].name}</b><small>Most {b.unit.toLowerCase()} this season · {b.n} on the board</small></div>
                {canPlay && <Button size="sm" tone="leaf" icon="play" onClick={() => { ui.closeMenu(); openLobby(b.g); }}>Play</Button>}
            </header>
            <ol className="wkb-list">
                {Array.from({ length: Math.max(WEEK_PRIZES.length, b.list.length) }, (_, j) => {
                    const row = b.list[j], place = j + 1;
                    return (
                        <li key={j} className={cx('wkb-row', place <= WEEK_PRIZES.length && `wkb-row--${MEDAL[j]}`, !row && 'is-open', row && row[0].toLowerCase() === me && 'me')}>
                            <span className="wkb-row__n">{place <= 3 ? <Icon name={place === 1 ? 'crown' : 'medal'} /> : place}</span>
                            <span className="wkb-row__u">{row ? row[0] : 'Up for grabs'}</span>
                            <em>{row ? row[1].toLocaleString('en-US') : ''}</em>
                            {place <= WEEK_PRIZES.length ? <Prize n={WEEK_PRIZES[j]!} place={place} /> : <span className="wkb-prize wkb-prize--plain"><WobuxIcon sparkle={false} />{WEEK_ALSO}</span>}
                        </li>
                    );
                })}
            </ol>
            <MyLine b={b} signedIn={signedIn} />
        </section>
    );
}

export function WeekBoards() {
    const app = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const { v, err } = useStore(weekStore, (s) => s);
    useEffect(() => { void loadWeek(app); void checkPrizes(app); }, [app, acct?.u]);
    const left = useCountdown(v?.ends ?? Date.now());
    if (!v) return err ? <Note icon="warning" tone="berry">{err}</Note> : <div className="lbnote"><Spinner /></div>;
    const me = acct?.u.toLowerCase() ?? '';
    return (
        <div className="wkb">
            <div className="wkb-hero">
                <div className="wkb-hero__glow" aria-hidden="true" />
                <div className="wkb-hero__text">
                    <span className="wkb-kicker"><Icon name="shootingStar" /> {LB_SEASON_DAYS}-day showdown</span>
                    <h3>Top 5 win Wobux</h3>
                    <p>Three games are featured each season, every {LB_SEASON_DAYS} days, each with its own board that starts from zero. When the season ends the top five on each win big, and everyone else on a board gets <b>{WEEK_ALSO}</b>.</p>
                </div>
                <div className="wkb-hero__side">
                    <div className="wkb-clock"><Icon name="timer" /><span>Ends in</span><b>{left}</b></div>
                    <div className="wkb-ladder" aria-label="Prizes">
                        {WEEK_PRIZES.map((n, j) => <div key={j} className={cx('wkb-step', `wkb-step--${MEDAL[j]}`)}><span>{ordinal(j + 1)}</span><Prize n={n} place={j + 1} /></div>)}
                    </div>
                </div>
            </div>
            {v.boards.length === 0 ? <Note icon="info">No games are featured this season.</Note>
                : <div className="wkb-grid">{v.boards.map((b, i) => <Board key={b.g} b={b} i={i} me={me} signedIn={!!acct} />)}</div>}
            {v.last && v.last.boards.some((b) => b.top.length) && (
                <div className="wkb-last">
                    <div className="wkb-last__h"><Icon name="trophy" tone="sun" /> Last season's winners</div>
                    <div className="wkb-last__grid">
                        {v.last.boards.map((b) => (
                            <div key={b.g} className="wkb-last__card">
                                <div className="wkb-last__g"><Icon raw={gameIcon(b.g)} />{GAMES[b.g].name}</div>
                                {b.top.length ? b.top.slice(0, 3).map((w) => (
                                    <div key={w.place} className={cx('wkb-last__row', `wkb-row--${MEDAL[w.place - 1]}`)}>
                                        <span className="wkb-row__n">{w.place === 1 ? <Icon name="crown" /> : w.place}</span>
                                        <span>{w.u}</span><Prize n={w.n} place={w.place} />
                                    </div>
                                )) : <div className="wkb-last__none">Nobody played it</div>}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

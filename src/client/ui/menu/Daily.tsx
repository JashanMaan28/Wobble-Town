// Daily challenges: today's three goals with their progress and what each pays, my streak, and how the bonuses
// work. A challenge for one game has a Play button that opens its lobby. The rules are in shared/challenges.ts.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { dailyStore, loadDaily } from '../../state/daily';
import { gameStore, openLobby } from '../../state/game';
import { MILESTONE_BONUS, STREAK_MILESTONE, STREAK_STEP, STREAK_STEPS_MAX, SWEEP_BONUS, CHALLENGE_REWARD, describe, type ChallengeView } from '../../../shared/challenges';
import type { IconName } from '../../icons/core';
import { useApp } from '../app';
import { ui } from '../store';
import { Bar, Button, Icon, Note, Panel, Spinner, Tag, cx } from '../kit';
import { gameIcon } from '../games/meta';
import { WobuxIcon, fmtWobux } from '../common/Wobux';
import { SubScreen } from './SubScreen';

const KIND_ICON: Record<string, [IconName, 'sun' | 'berry' | 'sky' | 'grape' | 'leaf']> = {
    variety: ['shuffle', 'grape'], wins: ['trophy', 'sun'], kills: ['fist', 'berry'], mins: ['clock', 'sky'],
};

/** 7h 12m, or 12m */
function left(ms: number): string {
    const m = Math.max(1, Math.ceil(ms / 60_000)), h = Math.floor(m / 60);
    return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** an amount with the gem in front */
export function Wbx({ n, plus }: { n: number; plus?: boolean }) {
    return <span className="dc-wbx"><WobuxIcon sparkle={false} />{plus ? '+' : ''}{fmtWobux(n)}</span>;
}

function Row({ v, pay }: { v: ChallengeView; pay: number }) {
    const phase = useStore(gameStore, (s) => s.phase);
    const c = v.c, g = 'g' in c ? c.g : null;
    const icon = g ? <Icon raw={gameIcon(g)} /> : <Icon name={KIND_ICON[c.k]![0]} tone={KIND_ICON[c.k]![1]} />;
    return (
        <div className={cx('dc-row', v.done && 'is-done')} data-kind={c.k}>
            <span className="dc-row__icon" aria-hidden="true">{icon}</span>
            <div className="dc-row__main">
                <b className="dc-row__what">{describe(c)}</b>
                <div className="dc-row__prog">
                    <Bar value={v.have / c.n} tone={v.done ? 'leaf' : 'sun'} label={`${v.have} of ${c.n}`} />
                    <span className="dc-row__n">{v.have}/{c.n}</span>
                </div>
            </div>
            <div className="dc-row__side">
                {v.done ? <Tag tone="leaf"><Icon name="check" />Done</Tag> : <Wbx n={pay} plus />}
                {!v.done && g && phase === 'town' && (
                    <Button size="sm" tone="sun" icon="play" onClick={() => { ui.closeMenu(); openLobby(g); }}>Play</Button>
                )}
            </div>
        </div>
    );
}

function Body() {
    const { net } = useApp();
    const { d, error } = useStore(dailyStore);
    const [now, setNow] = useState(Date.now());
    useEffect(() => { void loadDaily(net); }, [net]);
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
    // a new day while the screen is open: fetch the new set
    useEffect(() => { if (d && now >= d.resets) void loadDaily(net); }, [d, now, net]);
    if (!d) return error ? <Note icon="warning" tone="berry">{error}</Note> : <div className="dc-wait"><Spinner /></div>;
    const done = d.list.filter((x) => x.done).length;
    return (
        <div className="dc">
            <div className="dc-main">
                <Panel ribbon="Today's challenges" icon="target" tone="sun" right={<Tag tone="sun">{done}/{d.list.length}</Tag>}>
                    <div className="dc-list">
                        {d.list.map((v, i) => <Row key={d.day + i} v={v} pay={d.next} />)}
                    </div>
                    <div className="dc-foot">
                        {done === d.list.length
                            ? <span><Icon name="cheer" tone="leaf" /> All done! New challenges in {left(d.resets - now)}</span>
                            : <span><Icon name="sparkle" tone="grape" /> Finish all three for <Wbx n={SWEEP_BONUS} plus /> more</span>}
                        <span className="dc-foot__reset"><Icon name="hourglass" /> New set in {left(d.resets - now)}</span>
                    </div>
                </Panel>
            </div>
            <div className="dc-side">
                <Panel className="dc-streak" ribbon="Streak" icon="fire" tone="tang">
                    <div className="dc-streak__big">
                        <Icon name="fire" tone="tang" className={cx('dc-flame', d.streak > 0 && 'is-lit')} />
                        <div><b className="wk-num wk-num--sun">{d.streak}</b><span>{d.streak === 1 ? 'day' : 'days'} in a row</span></div>
                    </div>
                    <p className="dc-streak__note">
                        {d.today ? 'Today counts! Come back tomorrow to keep it going.'
                            : d.streak > 0 ? 'Finish a challenge today to keep your streak.'
                            : 'Finish a challenge to start a streak.'}
                    </p>
                    <div className="dc-streak__row"><span>Each challenge pays</span><Wbx n={d.next} /></div>
                    <div className="dc-streak__row"><span>Earned today</span><Wbx n={d.earned} /></div>
                    <div className="dc-streak__row"><span>Best streak</span><b>{d.best} {d.best === 1 ? 'day' : 'days'}</b></div>
                </Panel>
                <Panel className="dc-how" ribbon="How it works" icon="info" tone="grape" flat>
                    <ul>
                        <li>Every challenge pays <Wbx n={CHALLENGE_REWARD} />.</li>
                        <li>Each day in a row adds <Wbx n={STREAK_STEP} plus /> a challenge, up to <Wbx n={CHALLENGE_REWARD + STREAK_STEP * STREAK_STEPS_MAX} />.</li>
                        <li>Finish all three in a day for <Wbx n={SWEEP_BONUS} plus />.</li>
                        <li>Every {STREAK_MILESTONE} days in a row: <Wbx n={MILESTONE_BONUS} plus />.</li>
                        <li>New games are featured every day, so try something new!</li>
                    </ul>
                </Panel>
            </div>
        </div>
    );
}

export function DailyScreen() {
    const acct = useStore(accountStore, (s) => s.acct);
    return (
        <SubScreen tab="daily">
            {acct ? <Body /> : (
                <div className="dc-guest">
                    <Note icon="lock" tone="sun">Daily challenges pay Wobux, and Wobux live on your account, so you need one to take part.</Note>
                    <Button tone="sun" size="lg" icon="save" onClick={() => ui.go('account')}>Make an account</Button>
                </div>
            )}
        </SubScreen>
    );
}

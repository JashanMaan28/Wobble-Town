// The pause screen (Esc in town). One loud thing, RESUME; then the menu: three big cards for where people go most
// (Games, the Locker, Friends & Party), a quieter list for the rest, and Reset and Leave at the bottom. Your card is on
// the right: your level and stats, today's challenges, or, for a guest, why an account is worth it.

import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { profileStore } from '../../state/profile';
import { gameStore } from '../../state/game';
import { sessionStore } from '../../state/session';
import { MAX_PARTY } from '../../../shared/games';
import { useApp } from '../app';
import { uiStore, ui, type Tab } from '../store';
import { socialStore } from '../social/friends';
import { dailyStore } from '../../state/daily';
import { levelOf } from '../common/level';
import { Bar, Button, Head, Icon, Screen, Tag } from '../kit';
import { fmtStat } from './Account';
import { SCREENS } from './screens';
import { supportStore } from '../../state/support';
import { SupPill } from '../support/SupPill';
import { FUND_TITLE, fmtCents } from '../../../shared/support';

const FEATURED: Tab[] = ['games', 'avatar', 'friends'];
const LISTED: Tab[] = ['people', 'lb', 'settings', 'help', 'account'];

/** who I am: portrait, name, username or GUEST, my level and stats (or a nudge to make an account) */
function Me() {
    const av = useStore(profileStore, (s) => s.avatar);
    const acct = useStore(accountStore, (s) => s.acct);
    const myName = useStore(sessionStore, (s) => s.me.name);
    const party = useStore(sessionStore, (s) => s.party);
    const s = acct?.stats ?? {};
    const lv = levelOf(acct?.stats);
    return (
        <section className="mhead ps-me" aria-label="You">
            <div className="ps-me__top">
                <span className="ps-me__frame"><Head av={av} size={160} lg className="ps-me__head" /></span>
                <div className="mhn">
                    <b>{myName}</b>
                    {acct ? <Tag tone="leaf">@{acct.u}</Tag> : <Tag tone="sun">Guest</Tag>}
                </div>
            </div>
            {acct ? (
                <>
                    <div className="ps-lv">
                        <div className="ps-lv__top"><span className="ps-lv__n">Level {lv.level}</span><small>{Math.round(lv.frac * 100)}% to {lv.level + 1}</small></div>
                        <Bar value={lv.frac} label={`Level ${lv.level}`} />
                    </div>
                    <div className="ps-stats">
                        <div><Icon name="trophy" tone="sun" /><b>{s.wins ?? 0}</b><span>wins</span></div>
                        <div><Icon name="fist" tone="berry" /><b>{s.kills ?? 0}</b><span>KOs</span></div>
                        <div><Icon name="clock" tone="sky" /><b>{fmtStat('mins', s.mins ?? 0)}</b><span>played</span></div>
                    </div>
                    <DailyButton />
                </>
            ) : (
                <>
                    <ul className="ps-perks">
                        <li><Icon name="chat" tone="sky" />Chat with everyone</li>
                        <li><Icon name="friends" tone="berry" />Add friends, make parties</li>
                        <li><Icon name="save" tone="leaf" />Save your look and progress</li>
                    </ul>
                    <p className="ps-me__note">Guests can't chat, add friends or save anything.</p>
                    <Button tone="sun" wide icon="sparkle" onClick={() => ui.openFromPause('account')}>Make a free account</Button>
                </>
            )}
            {party && party.members.length > 1 && <p className="ps-me__party"><Tag tone="grape"><Icon name="party" />Party {party.members.length}/{MAX_PARTY}</Tag></p>}
        </section>
    );
}

/** today's challenges at a glance (how many are done, and the streak); opens the Challenges screen */
function DailyButton() {
    const d = useStore(dailyStore, (s) => s.d);
    const done = d ? d.list.filter((x) => x.done).length : null;
    return (
        <button type="button" id="btnDaily" className="ps-daily" onClick={() => ui.openFromPause('daily')}>
            <span className="ps-daily__icon" aria-hidden="true"><Icon name="target" /></span>
            <span className="ps-daily__text"><b>Daily challenges</b><small>{done === null ? 'Earn Wobux every day' : done === d!.list.length ? 'All done for today' : `${d!.list.length - done} left today`}</small></span>
            {done !== null && <Tag tone={done === d!.list.length ? 'leaf' : 'sun'}>{done}/{d!.list.length}</Tag>}
            {d && d.streak > 0 && <Tag tone="tang"><Icon name="fire" />{d.streak}</Tag>}
            <Icon name="caretRight" className="ps-chev" />
        </button>
    );
}

/** the way into the Supporters screen: the New Server Fund's progress, and my rank if I have one */
function SupportCard() {
    const fund = useStore(supportStore, (s) => s.fund);
    const mine = useStore(supportStore, (s) => s.mine);
    const pct = fund && fund.goal > 0 ? Math.min(100, Math.floor((fund.raised / fund.goal) * 100)) : null;
    return (
        <button type="button" id="btnSupport" data-screen="support" className="ps-sup" onClick={() => ui.openFromPause('support')}>
            <span className="ps-sup__icon" aria-hidden="true"><Icon name="handHeart" /></span>
            <span className="ps-sup__text">
                <b>{mine ? 'Thank you for supporting!' : 'Support Wobble Town'}</b>
                <small>{pct === null ? 'Help us save up for a new server' : `${FUND_TITLE}: ${fmtCents(fund!.raised)} of ${fmtCents(fund!.goal)}`}</small>
                {pct !== null && <span className="ps-sup__bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>}
            </span>
            {mine ? <SupPill tag={mine} size="md" /> : <span className="ps-sup__go">Perks</span>}
            <Icon name="caretRight" className="ps-chev" />
        </button>
    );
}

/** back to the main menu (out of any car or seat); the town keeps going behind it */
function leaveTown(app: ReturnType<typeof useApp>): void {
    app.town.freeMe();
    if (document.pointerLockElement) document.exitPointerLock();
    uiStore.setState({ menu: null, menuBack: false, title: true });
}

/** a number on a menu entry: requests waiting, people online */
function Count({ n, live }: { n: number | string | null; live?: boolean }) {
    if (n == null || n === 0 || n === '') return null;
    return <span className={live ? 'ps-count ps-count--live' : 'wk-badge ps-count'}>{n}</span>;
}

export function PauseScreen() {
    const app = useApp();
    const title = useStore(uiStore, (s) => s.title);
    const phase = useStore(gameStore, (s) => s.phase);
    const online = useStore(sessionStore, (s) => s.players.length + 1);
    const status = useStore(sessionStore, (s) => s.status);
    const asks = useStore(socialStore, (s) => Object.keys(s.reqIn).length);
    const invites = useStore(sessionStore, (s) => s.invites.length);
    const close = () => ui.closeMenu();
    const inTown = !title && phase === 'town';
    const right = (
        <span className={'ps-status' + (status === 'on' ? ' is-on' : '')} role="status">
            <i aria-hidden="true" />{status === 'on' ? `${online} in town` : status === 'off' ? 'Offline' : 'Connecting…'}
        </span>
    );
    return (
        <Screen id="menu" className="scr scr-pause" title="Paused" label="Paused" icon="pause" bodyClass="pane pane-pause" right={right}>
            <div className="ps">
                <div className="ps-main">
                    {/* the one loud thing on the screen */}
                    <button type="button" id="btnResume" className="ps-resume" onClick={close} autoFocus aria-label="Resume" aria-keyshortcuts="Escape">
                        <span className="ps-resume__icon" aria-hidden="true"><Icon name="play" /></span>
                        <span className="ps-resume__text" aria-hidden="true"><b>Resume</b><small>{inTown ? 'Back to Wobble Town' : 'Back to where you were'}</small></span>
                        <kbd className="ps-resume__key wt-keyhint" aria-hidden="true">Esc</kbd>
                    </button>
                    <nav className="ps-nav" aria-label="Menu">
                        <div className="ps-feature">
                            {FEATURED.map((t) => (
                                <button key={t} type="button" data-screen={t} className={`ps-card ps-card--${t}`} onClick={() => ui.openFromPause(t)}>
                                    <span className="ps-card__art" aria-hidden="true"><Icon name={SCREENS[t].icon} /></span>
                                    <span className="ps-card__icon" aria-hidden="true"><Icon name={SCREENS[t].icon} /></span>
                                    <span className="ps-card__text"><b>{SCREENS[t].name}</b><small>{SCREENS[t].hint}</small></span>
                                    {t === 'friends' && <Count n={asks + invites || null} />}
                                </button>
                            ))}
                        </div>
                        <div className="ps-list">
                            {LISTED.map((t) => (
                                <button key={t} type="button" data-screen={t} className={`ps-item ps-item--${t}`} onClick={() => ui.openFromPause(t)}>
                                    <span className="ps-item__icon" aria-hidden="true"><Icon name={SCREENS[t].icon} /></span>
                                    <span className="ps-item__text"><b>{t === 'lb' ? <>Leader<wbr />boards</> : SCREENS[t].name}</b><small>{SCREENS[t].hint}</small></span>
                                    {t === 'people' && status === 'on' && <Count n={online} live />}
                                    <Icon name="caretRight" className="ps-chev" />
                                </button>
                            ))}
                        </div>
                    </nav>
                    <SupportCard />
                    {inTown && (
                        <div className="ps-row">
                            <Button id="btnReset" tone="paper" icon="reset" onClick={() => { close(); app.engine.commands.resetCharacter(); }}>Reset character</Button>
                            <Button id="btnLeave" tone="berry" icon="leave" title="Back to the main menu" onClick={() => leaveTown(app)}>Leave town</Button>
                        </div>
                    )}
                </div>
                <Me />
            </div>
        </Screen>
    );
}

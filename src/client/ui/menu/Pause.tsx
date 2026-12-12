// The pause screen (Esc in town): the RESUME ticket, then cream tiles for every other screen, Reset and Leave,
// and your pass on the right with your level and stats (or, for a guest, why an account is worth it).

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
import { Bar, Button, Head, Icon, Panel, Screen, Tag } from '../kit';
import { fmtStat } from './Account';
import { SCREENS } from './screens';

const TILES: Tab[] = ['games', 'avatar', 'friends', 'people', 'lb', 'settings', 'help', 'account'];

/** who I am: portrait, name, username or GUEST, my level and stats (or a nudge to make an account) */
function Me() {
    const av = useStore(profileStore, (s) => s.avatar);
    const acct = useStore(accountStore, (s) => s.acct);
    const myName = useStore(sessionStore, (s) => s.me.name);
    const party = useStore(sessionStore, (s) => s.party);
    const s = acct?.stats ?? {};
    const lv = levelOf(acct?.stats);
    return (
        <Panel className="mhead ps-me">
            <div className="ps-me__top">
                <Head av={av} size={160} lg className="ps-me__head" />
                <div className="mhn">
                    <b>{myName}</b>
                    {acct ? <Tag tone="leaf">@{acct.u}</Tag> : <Tag tone="sun">Guest</Tag>}
                </div>
            </div>
            {acct ? (
                <>
                    <div className="ps-lv">
                        <span className="wk-num wk-num--sun">LV {lv.level}</span>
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
                    <p className="ps-me__note">Guests can't chat, add friends or save anything.</p>
                    <Button tone="sun" wide icon="save" onClick={() => ui.openFromPause('account')}>Make an account</Button>
                </>
            )}
            {party && party.members.length > 1 && <p className="ps-me__party"><Tag tone="grape"><Icon name="party" />Party {party.members.length}/{MAX_PARTY}</Tag></p>}
        </Panel>
    );
}

/** today's challenges at a glance (how many are done, and the streak); opens the Challenges screen */
function DailyButton() {
    const d = useStore(dailyStore, (s) => s.d);
    const done = d ? d.list.filter((x) => x.done).length : null;
    return (
        <Button id="btnDaily" tone="sun" wide icon="target" className="ps-daily" onClick={() => ui.openFromPause('daily')}>
            <span>Daily challenges</span>
            {done !== null && <Tag tone={done === d!.list.length ? 'leaf' : 'sun'}>{done}/{d!.list.length}</Tag>}
            {d && d.streak > 0 && <Tag tone="tang"><Icon name="fire" />{d.streak}</Tag>}
        </Button>
    );
}

/** back to the main menu (out of any car or seat); the town keeps going behind it */
function leaveTown(app: ReturnType<typeof useApp>): void {
    app.town.freeMe();
    if (document.pointerLockElement) document.exitPointerLock();
    uiStore.setState({ menu: null, menuBack: false, title: true });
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
    const badge = (t: Tab): number | string | null => (t === 'friends' ? asks + invites || null : t === 'people' && status === 'on' ? online : null);
    return (
        <Screen id="menu" className="scr scr-pause" title="Paused" label="Paused" icon="pause" sparks bodyClass="pane pane-pause">
            <div className="ps">
                <div className="ps-main">
                    {/* the ticket back into town (festival.css): the one loud thing here */}
                    <button type="button" id="btnResume" className="fx-ticket ps-resume" onClick={close} autoFocus aria-label="Resume" aria-keyshortcuts="Escape">
                        <span className="fx-ticket__body">
                            <span className="fx-ticket__main"><Icon name="play" className="ps-resume__icon" /><span className="fx-ticket__label">Resume</span></span>
                            <span className="fx-ticket__stub" aria-hidden="true"><small>Keep</small><b>Going</b><kbd className="wk-key wk-key--sm wt-keyhint">Esc</kbd></span>
                        </span>
                    </button>
                    {/* cream tiles, each screen's colour in its round badge */}
                    <div className="ps-grid">
                        {TILES.map((t) => (
                            <Button key={t} tone="paper" tile icon={SCREENS[t].icon} data-screen={t} className={`ps-tile ps-tile--${SCREENS[t].tone}`} badge={badge(t)} onClick={() => ui.openFromPause(t)}>
                                <span className="ps-tile__label">{SCREENS[t].name}</span>
                            </Button>
                        ))}
                    </div>
                    {!title && phase === 'town' && (
                        <div className="ps-row">
                            <Button id="btnReset" tone="paper" icon="reset" onClick={() => { close(); app.engine.commands.resetCharacter(); }}>Reset character</Button>
                            <Button id="btnLeave" tone="berry" icon="leave" title="Back to the main menu" onClick={() => leaveTown(app)}>Leave</Button>
                        </div>
                    )}
                </div>
                <Me />
            </div>
        </Screen>
    );
}

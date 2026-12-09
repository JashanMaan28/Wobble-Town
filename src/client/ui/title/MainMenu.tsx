// The main menu over the live town, in three parts: on the left the logo, one enormous PLAY and the big buttons
// under it (Locker, Friends, Settings; Log in for guests); you waving in the middle; on the right your player
// card, your Wobux and who's online, and What's New (the changelog). On a narrow screen What's New is a button.
// Guests first see a friendly log in / sign up panel; "Play as a guest" puts it away.

import { useState } from 'react';
import { useStore } from 'zustand';
import { accountStore } from '../../state/account';
import { profileStore } from '../../state/profile';
import { sessionStore } from '../../state/session';
import { useApp } from '../app';
import { ui, uiStore } from '../store';
import { play } from '../flow';
import { AuthForm, GUEST_RULES } from '../account/AuthForm';
import { Preview } from '../common/Preview';
import { levelOf } from '../common/level';
import { WobuxChip, WobuxInfo } from '../common/Wobux';
import { Bar, Button, Dialog, Head, Icon, Sparks, Tag } from '../kit';
import { Changelog } from './Changelog';

function Logo() {
    return (
        <h1 className="mm-logo" aria-label="Wobble Town">
            <span className="wk-title mm-logo__a">WOBBLE</span>
            <span className="mm-logo__row">
                <Sparks side="l" tone="berry" className="mm-logo__spark" />
                <span className="wk-title wk-title--sun mm-logo__b">TOWN</span>
                <Sparks side="r" tone="berry" className="mm-logo__spark" />
            </span>
        </h1>
    );
}

/** who you are: your portrait, your name, your level (or GUEST and a nudge). Press it for your account. */
function PlayerCard({ onGuest }: { onGuest: () => void }) {
    const av = useStore(profileStore, (s) => s.avatar);
    const myName = useStore(sessionStore, (s) => s.me.name);
    const acct = useStore(accountStore, (s) => s.acct);
    const lv = levelOf(acct?.stats);
    return (
        <button type="button" id={acct ? 'tAccount' : undefined} className="mm-card wk-panel" onClick={() => (acct ? ui.openMenu('account') : onGuest())}
            title={acct ? 'Your account' : 'Log in or make an account'}>
            <Head av={av} size={128} lg className="mm-card__head" />
            <span className="mm-card__text">
                <b className="mm-card__name">{myName}</b>
                {acct ? (
                    <span className="mm-card__lv">
                        <span className="wk-num wk-num--sun mm-card__lvn">LV {lv.level}</span>
                        <Bar value={lv.frac} label={`Level ${lv.level}, ${Math.round(lv.frac * 100)}% to the next`} />
                    </span>
                ) : (
                    <span className="mm-card__guest"><Tag tone="sun">Guest</Tag><small>Make an account to save</small></span>
                )}
            </span>
        </button>
    );
}

function OnlinePill() {
    const status = useStore(sessionStore, (s) => s.status);
    const n = useStore(sessionStore, (s) => s.players.length);
    return (
        <p className="mm-net wt-pill" role="status">
            {status === 'on' ? <Icon name="friends" tone="leaf" /> : <Icon name={status === 'off' ? 'wifiOff' : 'wifi'} tone={status === 'off' ? 'berry' : 'sun'} />}
            <span>{status === 'on' ? `${n + 1} online` : status === 'off' ? 'Offline' : 'Connecting'}</span>
        </p>
    );
}

function AuthPanel({ done }: { done: () => void }) {
    return (
        <Dialog id="tAuth" className="mm-auth" label="Log in or sign up" title="Save your stuff!" icon="save" tone="sun" onClose={done}>
            <AuthForm onDone={done} />
            <div className="mm-or" aria-hidden="true"><span>or</span></div>
            <Button id="tGuest" tone="paper" size="lg" wide icon="user" onClick={done}>Play as a guest</Button>
            <p className="mm-rules">{GUEST_RULES}</p>
        </Dialog>
    );
}

/** the log-in panel was put away this visit (going to the Locker and back keeps it away) */
let authDismissed = false;

export function MainMenu() {
    const app = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const av = useStore(profileStore, (s) => s.avatar);
    const [auth, setAuthState] = useState(!acct && !authDismissed);
    const [news, setNews] = useState(false);
    const wobux = useStore(uiStore, (s) => s.wobux);
    const setAuth = (on: boolean) => { authDismissed = !on; setAuthState(on); };
    return (
        <div id="title" className="wk">
            <div className="mm-hero"><Preview cfg={av} label="You, drag to spin" waveEvery={7} hint={false} /></div>
            <div className="mm-left">
                <Logo />
                <div className="mm-main">
                    <Button id="tPlay" tone="sun" size="xl" className="mm-play" onClick={() => play(app)} autoFocus={!auth} aria-label="Play">
                        <Sparks side="l" tone="white" className="mm-play__spark" />
                        <span className="mm-play__text">PLAY</span>
                        <Sparks side="r" tone="white" className="mm-play__spark" />
                    </Button>
                    <div className="mm-row">
                        <Button id="tAvatar" tone="leaf" size="lg" icon="locker" onClick={() => ui.openMenu('avatar')}>Locker</Button>
                        <Button id="tFriends" tone="berry" size="lg" icon="friends" onClick={() => ui.openMenu('friends')}>Friends</Button>
                        <Button id="tSettings" tone="grape" size="lg" icon="settings" onClick={() => ui.openMenu('settings')}>Settings</Button>
                        {!acct && <Button id="tAccount" tone="sky" size="lg" icon="login" onClick={() => setAuth(true)}>Log in</Button>}
                    </div>
                </div>
            </div>
            <div className="mm-right">
                <PlayerCard onGuest={() => setAuth(true)} />
                <div className="mm-corner__row">
                    {acct && <Button size="sm" tone="paper" icon="logout" className="mm-out" onClick={() => { void app.net.accounts.logout(); setAuth(true); }}>Log out</Button>}
                    <WobuxChip id="tWobux" />
                    <OnlinePill />
                    <Button id="tNewsBtn" size="sm" tone="sky" icon="megaphone" className="mm-newsbtn" onClick={() => setNews(true)}>What's new</Button>
                </div>
                <Changelog id="tNews" className="mm-news" />
            </div>
            {news && (
                <Dialog id="tNewsDialog" className="mm-newsdlg" label="What's new" title="What's New" icon="megaphone" tone="sky" onClose={() => setNews(false)}>
                    <Changelog bare />
                </Dialog>
            )}
            {auth && !acct && <AuthPanel done={() => setAuth(false)} />}
            {/* here and not in Root: a dialog there would sit under the main menu */}
            {wobux && <WobuxInfo />}
        </div>
    );
}

// The main menu over the live town, as a festival poster at golden hour (styles/ui-title.css, festival.css).
// On the left the poster (WOBBLE TOWN on a marquee sign) and the PLAY ticket with Locker, Friends, Settings (and
// Log in for guests) under it; you waving in the middle; on the right your pass (portrait, name, level), your Wobux
// and who's online, and the latest news as a stub that opens What's New.
// A guest first sees the log-in panel docked on the right instead of the pass. PLAY stays live beside it and keeps
// the keyboard's focus, so Enter plays straight away; "Play as a guest" or the close button puts the panel away.

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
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
import { Bar, Button, Dialog, Head, Icon, Panel, Tag } from '../kit';
import { Changelog, NewsStub } from './Changelog';

function Logo() {
    return (
        <h1 className="fx-logo" aria-label="Wobble Town">
            <span className="fx-logo__kicker" aria-hidden="true"><i />An island full of games<i /></span>
            <span className="fx-logo__wobble" aria-hidden="true">
                {'WOBBLE'.split('').map((c, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{c}</span>)}
            </span>
            <span className="fx-logo__town" aria-hidden="true"><span>TOWN</span></span>
        </h1>
    );
}

/** the PLAY ticket: the main part says PLAY, the stub says Admit one (and Enter, with a keyboard) */
function PlayTicket({ onPlay, focus, btn }: { onPlay: () => void; focus: boolean; btn: RefObject<HTMLButtonElement | null> }) {
    return (
        <button ref={btn} type="button" id="tPlay" className="fx-ticket mm-play" onClick={onPlay} autoFocus={focus} aria-label="Play">
            <span className="fx-ticket__body">
                <span className="fx-ticket__main"><span className="fx-ticket__label">Play</span></span>
                <span className="fx-ticket__stub" aria-hidden="true">
                    <small>Admit</small>
                    <b>One</b>
                    <kbd className="wk-key wk-key--sm wt-keyhint">Enter</kbd>
                </span>
            </span>
        </button>
    );
}

/** who you are: your portrait, your name, your level (or GUEST and a nudge). Press it for your account. */
function PlayerCard({ onGuest }: { onGuest: () => void }) {
    const av = useStore(profileStore, (s) => s.avatar);
    const myName = useStore(sessionStore, (s) => s.me.name);
    const acct = useStore(accountStore, (s) => s.acct);
    const lv = levelOf(acct?.stats);
    return (
        <button type="button" id={acct ? 'tAccount' : undefined} className="mm-card" onClick={() => (acct ? ui.openMenu('account') : onGuest())}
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

/** log in / sign up, docked where the pass goes. `grab` moves the keyboard into it (when Log in opened it). */
function AuthPanel({ done, grab }: { done: () => void; grab: boolean }) {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (grab) box.current?.querySelector<HTMLElement>('input, [role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    }, [grab]);
    const close = <Button size="sm" square tone="paper" onClick={done} aria-label="Close" title="Close (Esc)" className="wt-close"><Icon name="close" /></Button>;
    return (
        <Panel ref={box} id="tAuth" className="mm-auth" role="region" aria-label="Log in or sign up" ribbon="Save your stuff!" icon="save" tone="tang" right={close}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } }}>
            <AuthForm onDone={done} />
            <div className="mm-or" aria-hidden="true"><span>or</span></div>
            <Button id="tGuest" tone="paper" size="lg" wide icon="user" onClick={done}>Play as a guest</Button>
            <p className="mm-rules">{GUEST_RULES}</p>
        </Panel>
    );
}

/** the log-in panel was put away this visit (going to the Locker and back keeps it away) */
let authDismissed = false;

export function MainMenu() {
    const app = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const av = useStore(profileStore, (s) => s.avatar);
    const [auth, setAuthState] = useState(!acct && !authDismissed);
    const [grab, setGrab] = useState(false);
    const [news, setNews] = useState(false);
    const wobux = useStore(uiStore, (s) => s.wobux);
    const playBtn = useRef<HTMLButtonElement>(null);
    const openAuth = () => { authDismissed = false; setGrab(true); setAuthState(true); };
    const closeAuth = () => { authDismissed = true; setGrab(false); setAuthState(false); playBtn.current?.focus({ preventScroll: true }); };
    return (
        <div id="title" className="wk">
            <div className="fx-title__grade" aria-hidden="true" />
            <div className="mm-hero"><Preview cfg={av} label="You, drag to spin" waveEvery={7} hint={false} /></div>
            <header className="fx-title__logo">
                <span className="fx-rays" aria-hidden="true" />
                <Logo />
            </header>
            <nav className="fx-title__act" aria-label="Main menu">
                <PlayTicket btn={playBtn} onPlay={() => play(app)} focus={!(auth && grab)} />
                <div className="mm-row">
                    <Button id="tAvatar" tone="paper" icon="locker" onClick={() => ui.openMenu('avatar')}>Locker</Button>
                    <Button id="tFriends" tone="paper" icon="friends" onClick={() => ui.openMenu('friends')}>Friends</Button>
                    <Button id="tSettings" tone="paper" icon="settings" onClick={() => ui.openMenu('settings')}>Settings</Button>
                    {!acct && <Button id="tAccount" tone="paper" icon="login" onClick={openAuth} aria-expanded={auth}>Log in</Button>}
                </div>
            </nav>
            {auth && !acct ? <AuthPanel done={closeAuth} grab={grab} /> : (
                <aside className="fx-title__side" aria-label="You">
                    <PlayerCard onGuest={openAuth} />
                    <div className="mm-corner__row">
                        {acct && <Button size="sm" tone="paper" icon="logout" className="mm-out" onClick={() => { void app.net.accounts.logout(); openAuth(); }}>Log out</Button>}
                        <WobuxChip id="tWobux" />
                        <OnlinePill />
                    </div>
                    <NewsStub id="tNews" onOpen={() => setNews(true)} />
                </aside>
            )}
            {news && (
                <Dialog id="tNewsDialog" className="mm-newsdlg" label="What's new" title="What's New" icon="megaphone" tone="sky" onClose={() => setNews(false)}>
                    <Changelog bare />
                </Dialog>
            )}
            {/* here and not in Root: a dialog there would sit under the main menu */}
            {wobux && <WobuxInfo />}
        </div>
    );
}

// The main menu over the live town, in the Afterglow Arcade look (styles/ui-title.css): the town and you are the
// picture; the menu keeps to the edges and leaves the middle empty.
//   top left      the Wobble Town wordmark (WOBBLE in white on a periwinkle extrusion, TOWN on a mint tab)
//   bottom left   PLAY (the one mint thing on the screen) and a quiet row: Locker, Friends, Settings (and Log in for guests)
//   middle        you, waving (drag to spin)
//   top right     who's online, your Wobux, and you (portrait, name, level, or Guest); press it for your account
//   bottom right  the latest update, one line, which opens What's New
// The log-in form is never in the way: a guest opens it with Log in (or their card), and it comes in as a panel on
// the right (a sheet from the bottom on a phone). PLAY stays live beside it; "Play as a guest", ✕ or Esc put it away.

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
import { Dialog, Head, Icon, cx } from '../kit';
import type { IconName } from '../../icons/core';
import { Changelog, NewsStub } from './Changelog';

/** the wordmark: WOBBLE with each letter on its own baseline, TOWN on a mint tab tucked under its end */
function Wordmark() {
    return (
        <h1 className="aa-mark" aria-label="Wobble Town">
            <span className="aa-mark__wobble" aria-hidden="true">
                {'WOBBLE'.split('').map((c, i) => <span key={i} className="aa-mark__l" style={{ '--i': i } as CSSProperties}>{c}</span>)}
            </span>
            <span className="aa-mark__town" aria-hidden="true">Town</span>
        </h1>
    );
}

/** PLAY: mint, dark lettering, a play mark, and the Enter key with a keyboard */
function PlayButton({ onPlay, focus, btn }: { onPlay: () => void; focus: boolean; btn: RefObject<HTMLButtonElement | null> }) {
    return (
        <button ref={btn} type="button" id="tPlay" className="aa-play mm-play" onClick={onPlay} autoFocus={focus} aria-label="Play">
            <span className="aa-play__mark" aria-hidden="true"><Icon name="play" tone="flat" /></span>
            <span className="aa-play__label">Play</span>
            <kbd className="aa-play__key wt-keyhint" aria-hidden="true">Enter</kbd>
        </button>
    );
}

/** a quiet button in the row under PLAY: an icon over (or beside) its name */
function MenuBtn({ id, icon, label, onClick, expanded }: { id: string; icon: IconName; label: string; onClick: () => void; expanded?: boolean }) {
    return (
        <button type="button" id={id} className="aa-btn" onClick={onClick} aria-expanded={expanded}>
            <Icon name={icon} tone="flat" />
            <span>{label}</span>
        </button>
    );
}

/** who you are: your portrait, name and level (or Guest). Press it for your account, or to log in as a guest. */
function PlayerCard({ onGuest }: { onGuest: () => void }) {
    const av = useStore(profileStore, (s) => s.avatar);
    const myName = useStore(sessionStore, (s) => s.me.name);
    const acct = useStore(accountStore, (s) => s.acct);
    const lv = levelOf(acct?.stats);
    const pct = Math.round(lv.frac * 100);
    return (
        <button type="button" id={acct ? 'tAccount' : 'tProfile'} className="aa-me mm-card" onClick={() => (acct ? ui.openMenu('account') : onGuest())}
            title={acct ? 'Your account' : 'Log in or make an account'}>
            <Head av={av} size={128} className="aa-me__head" />
            <span className="aa-me__text">
                <b className="aa-me__name">{myName}</b>
                {acct ? (
                    <span className="aa-me__lv">
                        <span className="aa-me__lvn">Lv {lv.level}</span>
                        <span className="aa-me__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Level ${lv.level}, ${pct}% to the next`}
                            style={{ '--v': lv.frac } as CSSProperties} />
                    </span>
                ) : (
                    <span className="aa-me__guest">Guest · progress isn&rsquo;t saved</span>
                )}
            </span>
        </button>
    );
}

function OnlinePill() {
    const status = useStore(sessionStore, (s) => s.status);
    const n = useStore(sessionStore, (s) => s.players.length);
    return (
        <p className={cx('aa-net mm-net', 'is-' + status)} role="status">
            <i className="aa-net__dot" aria-hidden="true" />
            <span>{status === 'on' ? `${n + 1} online` : status === 'off' ? 'Offline' : 'Connecting'}</span>
        </p>
    );
}

/** log in / sign up, opened on purpose. `grab` moves the keyboard into it. */
function AuthPanel({ done, grab }: { done: () => void; grab: boolean }) {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (grab) box.current?.querySelector<HTMLElement>('input, [role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    }, [grab]);
    return (
        <div ref={box} id="tAuth" className="aa-auth mm-auth" role="region" aria-label="Log in or sign up"
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } }}>
            <header className="aa-auth__head">
                <div>
                    <h2 className="aa-auth__title">Save your stuff</h2>
                    <p className="aa-auth__sub">Keep your look, Wobux and friends on any device.</p>
                </div>
                <button type="button" className="aa-auth__close wt-close" onClick={done} aria-label="Close" title="Close (Esc)"><Icon name="close" tone="flat" /></button>
            </header>
            <AuthForm onDone={done} />
            <div className="aa-or mm-or" aria-hidden="true"><span>or</span></div>
            <button type="button" id="tGuest" className="aa-guest" onClick={done}><Icon name="user" tone="flat" />Play as a guest</button>
            <p className="aa-rules mm-rules">{GUEST_RULES}</p>
        </div>
    );
}

export function MainMenu() {
    const app = useApp();
    const acct = useStore(accountStore, (s) => s.acct);
    const av = useStore(profileStore, (s) => s.avatar);
    const [auth, setAuthState] = useState(false);
    const [grab, setGrab] = useState(false);
    const [news, setNews] = useState(false);
    const wobux = useStore(uiStore, (s) => s.wobux);
    const playBtn = useRef<HTMLButtonElement>(null);
    const openAuth = () => { setGrab(true); setAuthState(true); };
    const closeAuth = () => { setGrab(false); setAuthState(false); playBtn.current?.focus({ preventScroll: true }); };
    const authOpen = auth && !acct;
    return (
        <div id="title" className={cx('wk aa-title', authOpen && 'has-auth')}>
            <div className="aa-title__grade" aria-hidden="true" />
            <div className="aa-title__hero mm-hero"><Preview cfg={av} label="You, drag to spin" waveEvery={7} hint={false} /></div>
            <header className="aa-title__brand">
                <Wordmark />
                <p className="aa-tagline">An island full of games</p>
            </header>
            <nav className="aa-title__act" aria-label="Main menu">
                <PlayButton btn={playBtn} onPlay={() => play(app)} focus={!(authOpen && grab)} />
                <div className="aa-row mm-row">
                    <MenuBtn id="tAvatar" icon="locker" label="Locker" onClick={() => ui.openMenu('avatar')} />
                    <MenuBtn id="tFriends" icon="friends" label="Friends" onClick={() => ui.openMenu('friends')} />
                    <MenuBtn id="tSettings" icon="settings" label="Settings" onClick={() => ui.openMenu('settings')} />
                    {!acct && <MenuBtn id="tAccount" icon="login" label="Log in" onClick={() => (authOpen ? closeAuth() : openAuth())} expanded={authOpen} />}
                </div>
            </nav>
            <aside className="aa-title__top" aria-label="You">
                <div className="aa-status">
                    <OnlinePill />
                    <WobuxChip id="tWobux" className="aa-wbx" />
                </div>
                <PlayerCard onGuest={openAuth} />
                {acct && (
                    <button type="button" className="aa-link mm-out" onClick={() => { void app.net.accounts.logout(); openAuth(); }}>
                        <Icon name="logout" tone="flat" />Log out
                    </button>
                )}
            </aside>
            <div className="aa-title__news"><NewsStub id="tNews" onOpen={() => setNews(true)} /></div>
            {authOpen && <AuthPanel done={closeAuth} grab={grab} />}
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

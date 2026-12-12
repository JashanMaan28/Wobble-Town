// The town HUD's small pieces: the clock, your Wobux, the use prompt, toasts, stamina, FPS, the online pill, banners.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { hudStore } from '../../state/hud';
import { sessionStore } from '../../state/session';
import { fmtC, creditStore } from '../../state/credits';
import { uiStore, ui } from '../store';
import { useApp } from '../app';
import { Bar, Icon, Sparks, cx } from '../kit';

const isNight = (time: string): boolean => {
    const h = Number(time.slice(0, 2)) % 12;
    return /PM/.test(time) ? h >= 7 : h < 6;
};

/** your Wobux under the clock, with the last change floating up from it */
/** my casino credits, while I'm in the casino (under the Wobux chip), flashing each change */
export function CreditsPill() {
    const cents = useStore(creditStore, (s) => s.cents), flash = useStore(creditStore, (s) => s.flash);
    const [shown, setShown] = useState<{ d: number; n: number } | null>(null);
    useEffect(() => {
        if (!flash.n || !flash.d) return;
        setShown(flash);
        const t = setTimeout(() => setShown(null), 1800);
        return () => clearTimeout(t);
    }, [flash]);
    return (
        <div className="wt-wobux wt-pill" aria-label={`${fmtC(cents)} casino credits`} title="Casino credits: swap Wobux for them at the cashier">
            <span className="wt-wobux__coin" aria-hidden="true"><Icon name="coins" /></span>
            <b>{fmtC(cents, { short: true })}</b>
            {shown && <span key={shown.n} className={cx('wt-wobux__d', shown.d > 0 ? 'is-pos' : 'is-neg')}>{fmtC(shown.d, { sign: true, short: true })}</span>}
        </div>
    );
}

/** the town's time of day in a slim pill at the top (the day too, where there's room) */
export function Clock() {
    const clock = useStore(hudStore, (s) => s.clock);
    const night = isNight(clock.time);
    return (
        <div className={cx('wt-clock', night && 'night')} aria-label={`${clock.time}, ${clock.day}`}>
            <div className="wt-clock__pill wt-pill">
                <Icon name={night ? 'moon' : 'sun'} tone={night ? 'sky' : 'sun'} className="wt-clock__icon" />
                <b>{clock.time}</b>
                <span className="wt-clock__day">{clock.day}</span>
            </div>
        </div>
    );
}

/** what you can use right now: a key cap and what it does in a coloured pill (press E, or tap it) */
export function Prompt() {
    const { town } = useApp();
    const p = useStore(hudStore, (s) => s.prompt);
    if (!p) return null;
    return (
        <button type="button" className="wt-prompt" style={{ left: p.x, top: p.y }} tabIndex={-1} data-sfx="off"
            onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); town.usePrompt(); }}>
            <span className="obj">{p.obj}</span>
            <span className="wt-prompt__row">
                <Sparks side="l" />
                <span className={cx('key wk-key wk-key--lg', !p.key && 'tap')}>{p.key || <Icon name="tap" tone="ink" />}</span>
                <span className="act">{p.text}</span>
                <Sparks side="r" />
            </span>
        </button>
    );
}

export function Toasts() {
    const toasts = useStore(hudStore, (s) => s.toasts);
    const t = toasts[toasts.length - 1];
    return t ? <div className="wt-toasts"><div key={t.id} className="wt-toast wk-toast" role="status">{t.text}</div></div> : null;
}

export function Stamina() {
    const stamina = useStore(hudStore, (s) => s.stamina);
    if (stamina >= 0.995) return null;
    const low = stamina < 0.25;
    return (
        <div className={cx('wt-stam', low && 'low')} aria-hidden="true">
            <Icon name="bolt" tone="sun" className="wt-stam__icon" />
            <Bar value={stamina} tone={low ? 'tang' : 'sky'} />
        </div>
    );
}

export function Fps() {
    const fps = useStore(hudStore, (s) => s.fps);
    const res = useStore(hudStore, (s) => s.res);
    return fps > 0 ? <div className="wt-fps wt-pill">{fps} FPS{res < 0.99 ? ` · ${Math.round(res * 100)}% res` : ''}</div> : null;
}

/** the ping is only worth showing when it's slow (it's always in the tooltip) */
const SLOW_PING = 200;

/** online count (and the ping when it's slow), or offline / reconnecting; a tap opens People */
export function NetChip() {
    const status = useStore(sessionStore, (s) => s.status);
    const n = useStore(sessionStore, (s) => s.players.length);
    const ping = useStore(sessionStore, (s) => s.ping);
    const text = status === 'on' ? `${n + 1} online` : status === 'connecting' ? 'Connecting…' : status === 'retry' ? 'Reconnecting…' : 'Offline';
    // on a narrow screen only the number shows (the word hides in CSS), so it stays out of the clock's way
    return (
        <button type="button" id="netChip" className={cx('wt-pill wt-pill--btn', 'net-' + status)} onClick={() => ui.openMenu('people')} aria-label={`${text}, open People`} title={status === 'on' && ping ? `People online · ${ping} ms` : 'People online'}>
            {status === 'on' ? <Icon name="friends" tone="leaf" /> : <Icon name={status === 'off' ? 'wifiOff' : 'wifi'} tone={status === 'off' ? 'berry' : 'sun'} />}
            <span className="wt-pill__text">{status === 'on' ? <>{n + 1}<span className="wt-pill__unit"> online</span></> : text}</span>
            {status === 'on' && ping >= SLOW_PING ? <small className="wt-ping">{ping} ms</small> : null}
        </button>
    );
}

/** an admin's announcement, or the message of the day: a banner that drops in */
export function Banners() {
    const ann = useStore(sessionStore, (s) => s.announce);
    const banner = useStore(uiStore, (s) => s.banner);
    const [hidden, setHidden] = useState<string>('');
    const [, tick] = useState(0);
    useEffect(() => {
        if (!banner) return;
        const t = setTimeout(() => { uiStore.setState({ banner: null }); tick((x) => x + 1); }, Math.max(0, banner.until - Date.now()));
        return () => clearTimeout(t);
    }, [banner]);
    const show = ann && hidden !== ann.text + ann.until ? { head: 'Announcement', icon: 'megaphone' as const, text: ann.text, key: ann.text + ann.until, tone: '' }
        : banner ? { head: banner.head, icon: 'pin' as const, text: banner.text, key: 'b' + banner.until, tone: 'wk-banner--sun' } : null;
    if (!show) return null;
    return (
        <div className="wt-banners">
            <button type="button" id="xAnn" className={cx('wk-banner', show.tone)} key={show.key} onClick={() => { if (ann) setHidden(ann.text + ann.until); uiStore.setState({ banner: null }); }} title="Tap to hide">
                <small className="wk-banner__head"><Icon name={show.icon} />{show.head}</small>{show.text}
            </button>
        </div>
    );
}

// The chat: lines as little glass bubbles with coloured names, and the input (/ or Enter opens it, Esc closes it,
// Tab switches everyone / party). Over the town in the HUD, or docked in the online lobby.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { sessionStore, type ChatLine } from '../../state/session';
import { accountStore } from '../../state/account';
import { hudStore } from '../../state/hud';
import { socialStore } from '../social/friends';
import { uiStore, ui } from '../store';
import { useApp } from '../app';
import { GUEST_CHAT, inParty, sendChat, setChan } from './send';
import { MAX_CHAT } from '../../../shared/games';
import { Icon, cx } from '../kit';
import { AdminPill, SupPill, supNameColor } from '../support/SupPill';
import { adminStore } from '../admin/admin';
import { useKeyCap } from '../common/keys';

const time = (t: number) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const history: string[] = [];

/** one of eight name colours per name, so you can tell people apart at a glance. The colours themselves are in
 *  styles/ui-hud.css (.nc0 … .nc7): light ones on the town's dark glass, deeper ones in a lobby's light chat. */
function nameColor(name: string): string {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
    return 'nc' + (Math.abs(h) % 8);
}

function Line({ l, mine, mention, adm }: { l: ChatLine; mine: boolean; mention: boolean; adm: boolean }) {
    if (l.kind === 'system') return <p className="sys"><Icon name="info" tone="flat" className="sys__icon" /><span className="sys__text">{l.text}</span><time>{time(l.at)}</time></p>;
    // a supporter moment: a gold line
    if (l.kind === 'support') return <p className="sys sup-line"><Icon name="starFour" tone="flat" className="sys__icon" /><span className="sys__text">{l.text}</span><time>{time(l.at)}</time></p>;
    const col = supNameColor(l.sup);
    return (
        <p className={cx(l.kind === 'party' && 'pchat', mention && 'mention', mine && 'mine')}>
            {l.kind === 'party' && <span className="chat-party"><Icon name="party" tone="flat" />Party</span>}
            {adm && <AdminPill size="xs" className="chat-sup" />}
            {l.sup && <SupPill tag={l.sup} size="xs" className="chat-sup" />}
            <b className={col ? 'chat-name--sup' : nameColor(l.name)} style={col ? { color: col } : undefined}>{l.name}:</b> <span className="chat-text">{l.text}</span>
            <time>{time(l.at)}</time>
        </p>
    );
}

/** docked: inside a screen (the online lobby) rather than over the town, with the log always shown */
export function Chat({ docked = false }: { docked?: boolean }) {
    const app = useApp();
    const chat = useStore(sessionStore, (s) => s.chat);
    const players = useStore(sessionStore, (s) => s.players);
    const party = useStore(sessionStore, (s) => s.party);
    const myId = useStore(sessionStore, (s) => s.id);
    // my own lines: the ADMIN pill while my admin badge is on (others' lines say whether theirs was on when they spoke)
    const myAdm = useStore(adminStore, (s) => s.on && !!s.state?.you.badge);
    const me = useStore(sessionStore, (s) => s.me);
    const guest = useStore(accountStore, (s) => s.guest);
    const blocked = useStore(socialStore, (s) => s.blocked);
    const open = useStore(uiStore, (s) => s.chatOpen);
    const shown = useStore(uiStore, (s) => s.chatShown);
    const chan = useStore(uiStore, (s) => s.chan);
    const touch = useStore(hudStore, (s) => s.touch);
    const input = useRef<HTMLInputElement>(null);
    const log = useRef<HTMLDivElement>(null);
    const [stuck, setStuck] = useState(true);
    const [fresh, setFresh] = useState(false);
    const histI = useRef(-1);

    const lines = useMemo(() => {
        if (!blocked.length) return chat;
        const byId = new Map(players.map((p) => [p.id, p])), bl = new Set(blocked);
        return chat.filter((l) => !l.from || !bl.has((byId.get(l.from)?.user ?? '').toLowerCase()));
    }, [chat, players, blocked]);
    const partyOn = !!party && party.members.length > 1;
    useEffect(() => { if (!partyOn && chan === 'party') uiStore.setState({ chan: 'all' }); }, [partyOn, chan]);

    const myName = me.name.toLowerCase(), myUser = me.user.toLowerCase();
    const mentions = (l: ChatLine) => {
        if (l.kind === 'system' || l.from === myId) return false;
        const t = l.text.toLowerCase();
        return (myName.length >= 3 && new RegExp(`(^|[^a-z0-9])${myName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(t)) || (myUser.length >= 3 && t.includes('@' + myUser));
    };

    // keep the newest line in view, unless the player scrolled up to read
    useLayoutEffect(() => {
        const el = log.current;
        if (!el) return;
        if (stuck) el.scrollTop = el.scrollHeight; else setFresh(true);
    }, [lines.length]);

    useEffect(() => {
        if (open) { input.current?.focus({ preventScroll: true }); if (document.pointerLockElement) document.exitPointerLock(); }
        else if (document.activeElement === input.current) input.current?.blur();
    }, [open]);

    const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
        e.stopPropagation();
        const el = e.currentTarget;
        if (e.key === 'Enter') {
            const t = el.value;
            el.value = '';
            if (t.trim()) { if (history[history.length - 1] !== t) history.push(t); if (history.length > 30) history.shift(); }
            histI.current = -1;
            sendChat(app, t);
            ui.closeChat();
            app.engine.canvas.focus({ preventScroll: true });
        } else if (e.key === 'Escape') {
            e.preventDefault();
            ui.closeChat();
            app.engine.canvas.focus({ preventScroll: true });
        } else if (e.key === 'Tab') {
            e.preventDefault();
            if (inParty()) setChan(chan === 'party' ? 'all' : 'party');
        } else if (e.key === 'ArrowUp' && history.length) {
            e.preventDefault();
            histI.current = Math.min(history.length - 1, histI.current + 1);
            el.value = history[history.length - 1 - histI.current]!;
        } else if (e.key === 'ArrowDown' && histI.current >= 0) {
            e.preventDefault();
            histI.current--;
            el.value = histI.current >= 0 ? history[history.length - 1 - histI.current]! : '';
        }
    };

    const chatKey = useKeyCap('chat');
    const placeholder = chan === 'party' ? 'Message your party · Tab: everyone'
        : guest ? 'Log in to chat'
        : partyOn ? 'Chat · Tab: party chat'
        : touch ? 'Say something' : chatKey === '—' ? 'Click to chat' : `Press ${chatKey} to chat`;
    const showInput = open || !touch || docked;
    if (!shown && !open && !docked) return null;
    return (
        <div id="chat" className={cx('wk', open && 'open', chan === 'party' && 'party', docked && 'docked')}>
            <div id="chatLog" ref={log} role="log" aria-live="polite" aria-label="Chat"
                onScroll={(e) => { const el = e.currentTarget; const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 24; setStuck(atEnd); if (atEnd) setFresh(false); }}>
                {lines.map((l) => { const mine = l.from === myId; return <Line key={l.id} l={l} mine={mine} mention={mentions(l)} adm={mine ? myAdm : !!l.adm} />; })}
            </div>
            {fresh && !stuck && <button type="button" id="chatNew" className="wk-btn wk-btn--sky wk-btn--sm" onClick={() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; setStuck(true); setFresh(false); }}><Icon name="down" tone="flat" />New messages</button>}
            {showInput && (
                <div className="chatrow">
                    {partyOn && (
                        <button type="button" id="chatChan" className={cx('wk-chip', chan === 'party' && 'party')} onPointerDown={(e) => e.preventDefault()}
                            onClick={() => { setChan(chan === 'party' ? 'all' : 'party'); input.current?.focus(); }}
                            title={chan === 'party' ? 'Talking to your party · Tab: everyone' : 'Talking to everyone · Tab: your party'}>{chan === 'party' ? <><Icon name="party" tone="flat" />Party</> : 'All'}</button>
                    )}
                    <input id="chatIn" ref={input} maxLength={MAX_CHAT} placeholder={placeholder} aria-label="Chat message" autoComplete="off" enterKeyHint="send"
                        title={guest && chan !== 'party' ? GUEST_CHAT : undefined}
                        className={cx(guest && 'guest')} onKeyDown={onKey} onFocus={() => { if (!uiStore.getState().chatOpen) ui.openChat(); }}
                        onBlur={() => { if (uiStore.getState().chatOpen) ui.closeChat(); }} />
                    {(open || !touch || docked) && (
                        <button type="button" className="chatsend wk-btn wk-btn--sky wk-btn--sm wk-btn--icon wk-btn--round" aria-label="Send" title="Send (Enter)" onPointerDown={(e) => e.preventDefault()}
                            onClick={() => { const el = input.current; if (!el) return; const t = el.value; el.value = ''; if (t.trim()) { sendChat(app, t); ui.closeChat(); } else el.focus(); }}>
                            <Icon name="send" tone="flat" />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

// The online lobby: everyone in the room as player rows (portrait, host crown, READY tag, party and friend marks,
// link quality), empty seats, the host's settings, my picks, chat, and one huge READY (and START for the host).
// As in the old game: everyone can Ready up (R), and when everyone is ready the match starts by itself after a countdown.

import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { sessionStore, nameOf } from '../../state/session';
import { gameStore } from '../../state/game';
import type { Json, PlayerId, RoomView } from '../../../shared/protocol';
import type { LinkState } from '../../net/types';
import { defaults } from '../../games/registry';
import type { MinigameDef, OptionDef } from '../../games/types';
import { useApp } from '../app';
import { socialStore, isFriendUser } from '../social/friends';
import { leaveLobby, myCfg, saveChoice } from '../flow';
import { Button, Head, Icon, Panel, Tag, cx } from '../kit';
import { Controls, useEnter } from './bits';
import { LobbyFrame, Options } from './LobbyFrame';
import { gameShort, gameTone } from './meta';
import { Ticket } from './Ticket';
import { plural } from '../common/text';
import { Chat } from '../chat/Chat';

/** everyone ready for this long, then the host's game starts the match */
export const READY_WAIT = 3500;

const rec = (v: Json | undefined): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function pickText(picks: OptionDef[], pick: Record<string, Json>): string {
    return picks.map((o) => {
        const v = pick[o.key] ?? o.default;
        if (o.type === 'select') return o.choices?.find((x) => x.value === v)?.label ?? '';
        if (o.type === 'toggle') return v ? o.label : '';
        return `${o.label} ${v}`;
    }).filter(Boolean).join(' · ');
}

/** connection quality to another player, as signal bars */
function Link({ id, state }: { id: PlayerId; state: LinkState | undefined }) {
    const { net } = useApp();
    if (!state) return null;
    const ping = net.rooms.mesh?.ping(id) ?? 0;
    const q = state === 'connecting' ? 'wait' : state === 'relay' || ping > 180 ? 'meh' : 'good';
    const text = state === 'connecting' ? 'connecting' : `${state === 'relay' ? 'relay' : 'direct'}${ping ? ` · ${Math.round(ping)} ms` : ''}`;
    return (
        <span className={cx('link', q)} title={state === 'relay' ? 'Your games talk through the server (a bit slower)' : state === 'direct' ? 'Connected directly' : 'Connecting…'}>
            <Icon name={q === 'good' ? 'signal' : q === 'meh' ? 'signalMid' : 'signalLow'} tone={q === 'good' ? 'leaf' : q === 'meh' ? 'sun' : 'tang'} />{text}
        </span>
    );
}

function Member({ id, r, def, wait }: { id: PlayerId; r: RoomView; def: MinigameDef; wait?: boolean }) {
    const { net } = useApp();
    const myId = useStore(sessionStore, (s) => s.id);
    const name = useStore(sessionStore, (s) => nameOf(id, s));
    const players = useStore(sessionStore, (s) => s.players);
    const party = useStore(sessionStore, (s) => s.party);
    const links = useStore(sessionStore, (s) => s.links);
    const fr = useStore(socialStore, (s) => isFriendUser(s, players.find((p) => p.id === id)?.user));
    const me = id === myId;
    const pt = !me && !!party && party.members.length > 1 && party.members.includes(id);
    const ready = r.ready.includes(id) && r.state === 'lobby';
    const picks = pickText(def.picks, { ...defaults(def.picks), ...rec(r.picks[id]) });
    return (
        <div className={cx('mpchip', me && 'me', wait && 'wait', pt ? 'party' : fr && !me && 'friend', ready && 'ready')} data-member={id}>
            <Head av={net.avatarOf(id)} size={96} className="mpchip__head" />
            <span className="mpn">
                <span className="mpchip__name">
                    {id === r.host && <span className="crown" title="Host" aria-label="Host"><Icon name="crown" tone="sun" /></span>}
                    <b>{name}{me ? ' (you)' : ''}</b>
                </span>
                <span className="mpchip__marks">
                    {pt && <Tag tone="grape" title="In your party"><Icon name="party" />Party</Tag>}
                    {fr && !me && <Tag tone="leaf" title="Friend"><Icon name="star" />Friend</Tag>}
                    {!me && <Link id={id} state={links[id]} />}
                    <span className="mpchip__pick">{wait ? 'waiting for the next match' : picks}</span>
                </span>
            </span>
            {!wait && r.state === 'lobby' && (
                <span className={cx('rdy', ready && 'on')} aria-label={ready ? 'Ready' : 'Not ready'} title={ready ? 'Ready' : 'Not ready yet'}>
                    {ready ? <><Icon name="check" />Ready</> : <><Icon name="hourglass" tone="flat" />Picking</>}
                </span>
            )}
        </div>
    );
}

export function OnlineLobby({ def }: { def: MinigameDef }) {
    const app = useApp();
    const g = def.info.id;
    const r = useStore(sessionStore, (s) => s.room)!;
    const myId = useStore(sessionStore, (s) => s.id)!;
    const isHost = useStore(sessionStore, (s) => s.isHost);
    const hostName = useStore(sessionStore, (s) => nameOf(s.room?.host, s));
    const phase = useStore(gameStore, (s) => s.phase);
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 250); return () => clearInterval(t); }, []);

    const cfg = { ...defaults(def.settings), ...rec(r.cfg) };
    const myPickNow = { ...defaults(def.picks), ...rec(r.picks[myId]) };
    const values = { ...cfg, ...myPickNow };
    const member = r.members.includes(myId), waiting = r.waiting.includes(myId), watching = r.watchers.includes(myId);
    const lobby = r.state === 'lobby';
    const readyIds = r.ready.filter((id) => r.members.includes(id));
    const amReady = readyIds.includes(myId);
    const allReady = lobby && r.members.length >= 2 && readyIds.length === r.members.length;

    // a new lobby: the host brings the settings they used last time
    const pushed = useRef('');
    useEffect(() => {
        if (!isHost || !lobby || pushed.current === r.id) return;
        pushed.current = r.id;
        if (Object.keys(rec(r.cfg)).length === 0) app.net.rooms.setCfg(myCfg(g));
    }, [isHost, lobby, r.id, r.cfg, g, app]);

    // everyone ready: count down, then the host starts it
    const readySince = useRef(0);
    if (allReady && !readySince.current) readySince.current = Date.now();
    if (!allReady) readySince.current = 0;
    const left = readySince.current ? Math.max(0, READY_WAIT - (Date.now() - readySince.current)) : 0;
    const secs = Math.max(1, Math.ceil(left / 1000));
    useEffect(() => {
        if (!allReady || !isHost) return;
        const t = setTimeout(() => {
            const now = app.net.rooms.current;
            if (now && now.state === 'lobby' && app.net.rooms.isHost && now.members.length >= 2 && now.members.every((id) => now.ready.includes(id))) void app.games.startOnline();
        }, Math.max(0, READY_WAIT - (Date.now() - readySince.current)));
        return () => clearTimeout(t);
    }, [allReady, isHost, app]);
    // each second of the countdown ticks
    useEffect(() => { if (allReady) app.engine.sound.tone(secs === 1 ? 880 : 660, 0.12, 'triangle', 0.06); }, [allReady, secs, app]);

    const toggleReady = () => { if (member && lobby) app.net.rooms.ready(!amReady); };
    useEffect(() => {
        const on = (e: KeyboardEvent) => {
            if (e.code !== 'KeyR' || e.repeat) return;
            const a = document.activeElement as HTMLElement | null;
            if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
            e.preventDefault(); toggleReady();
        };
        addEventListener('keydown', on);
        return () => removeEventListener('keydown', on);
    });
    const start = () => { if (isHost && lobby && phase === 'town') void app.games.startOnline(); };
    useEnter(() => { if (isHost) start(); else toggleReady(); });

    const setC = (k: string, v: Json) => { const n = { ...cfg, [k]: v }; app.net.rooms.setCfg(n); saveChoice(g, 'cfg', n); };
    const setP = (k: string, v: Json) => { const n = { ...myPickNow, [k]: v }; app.net.rooms.setPick(n); saveChoice(g, 'pick', n); };

    const max = def.info.maxPlayers;
    const empty = Math.max(0, max - r.members.length - r.waiting.length);
    const status = watching ? <><Icon name="watch" tone="sky" /> You're watching this room.</>
        : waiting ? <><Icon name="hourglass" tone="sun" /> A match is on right now. You'll be in the next one.</>
        : !lobby ? <><Icon name="games" tone="berry" /> The match is on.</>
        : isHost ? <><Icon name="crown" tone="sun" /> You're the host: pick the settings, then start. Bots fill the empty seats.</>
        : <>Waiting for <b>{hostName}</b> to start · the settings are theirs</>;
    const foot = member && lobby ? (
        <div id="xRdy" className={cx(allReady && 'go')}>
            <span className="xrdy__say">{r.members.length < 2 ? 'Waiting for more players · the host can start any time'
                : allReady ? <>Everyone's ready · starting in <b>{secs}</b></>
                : <><b>{readyIds.length}/{r.members.length}</b> ready · it starts by itself when everyone is</>}</span>
            <Button id="xRdyB" tone={amReady ? 'paper' : 'leaf'} size="xl" icon={amReady ? <Icon name="check" tone="leaf" /> : undefined} keyHint="R" on={amReady} onClick={toggleReady} aria-pressed={amReady}>{amReady ? 'Ready!' : 'Ready'}</Button>
            {isHost && <Ticket id="lbStart" className="lb-go" label="Start" icon="play" stub={['Let\'s', 'Go']} keyHint="Enter" onClick={start} aria-label="Start the match" />}
        </div>
    ) : <span className="lobby__say">{status}</span>;
    const seats = def.solo === false ? `${plural(empty, 'open seat')}` : `${plural(empty, 'seat')} left · bots fill them`;
    return (
        <LobbyFrame g={g} back={() => leaveLobby(app)} backId="lbLeave" backLabel="Leave" foot={foot}
            right={<span className="wk-row"><Tag tone="leaf"><Icon name="globe" />Online</Tag>{r.watchers.length > 0 && <Tag><Icon name="watch" />{r.watchers.length}</Tag>}{!lobby && <Tag tone="berry"><i className="wt-livedot" aria-hidden="true" />Live</Tag>}</span>}>
            <div className="lb lb--online">
                <div className="lb-col">
                    <Panel className="mpPanel" ribbon={`${gameShort(g, def.info.name)} · players`} icon="friends" tone={gameTone(g)}
                        right={<span className="wk-tag mpPanel__count" aria-label={`${r.members.length} of ${max} players`}>{r.members.length}/{max}</span>}>
                        {lobby && empty > 0 && <p className="mpPanel__seats">{seats}</p>}
                        <div className="mpl">
                            {r.members.map((id) => <Member key={id} id={id} r={r} def={def} />)}
                            {r.waiting.map((id) => <Member key={id} id={id} r={r} def={def} wait />)}
                            {Array.from({ length: Math.min(empty, 3) }, (_, i) => (
                                <div key={'e' + i} className="mpslot"><span className="mpslot__icon" aria-hidden="true"><Icon name={def.solo === false ? 'chair' : 'robot'} tone="ink" /></span>{def.solo === false ? 'Open seat' : 'A bot fills in'}</div>
                            ))}
                            {empty > 3 && <div className="mpslot mpslot--more">+{empty - 3} more seats</div>}
                        </div>
                        {member && lobby && <p className="mpn lobby__status">{status}</p>}
                    </Panel>
                    {(member || waiting) && <Options title="You" icon="user" tone="sun" opts={def.picks} values={values} value={myPickNow} onChange={setP} />}
                </div>
                <div className="lb-col">
                    <Options title="Settings" icon="settings" tone="sky" opts={def.settings} values={values} value={cfg} readOnly={!isHost || !lobby} onChange={setC}
                        note={!isHost ? <span className="wk-tag"><Icon name="crown" />host picks</span> : undefined} />
                    <Panel className="lobby__chat" ribbon="Chat" icon="chat" tone="grape"><Chat docked /></Panel>
                    <Controls def={def} />
                </div>
            </div>
            {allReady && <div className="lobby__count" aria-hidden="true"><span key={secs} className="wk-count">{secs}</span></div>}
        </LobbyFrame>
    );
}

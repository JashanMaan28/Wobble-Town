// A game's lobby, full screen (gameStore.lobby). Games don't draw lobbies: their MinigameDef lists the host's
// settings and each player's picks, and this draws them.
//   Not in a room of this game: the game's card, rooms that are on, your picks and the settings, then New online
//   lobby or PLAY SOLO.
//   In a room (OnlineLobby): everyone as player rows, the host's settings, my picks, READY, START.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { gameStore } from '../../state/game';
import { sessionStore } from '../../state/session';
import { GAMES } from '../../../shared/games';
import type { Json } from '../../../shared/protocol';
import { gameDef } from '../../games/registry';
import type { MinigameDef } from '../../games/types';
import { useApp } from '../app';
import { leaveLobby, myCfg, myPick, saveChoice } from '../flow';
import { Button, Icon, Note, Panel, Tag } from '../kit';
import { RoomRow, SOON } from './GameList';
import { Controls, useEnter } from './bits';
import { LobbyFrame, Options } from './LobbyFrame';
import { OnlineLobby } from './OnlineLobby';
import { gameArt, gameCount, gameShort, gameTone } from './meta';

function Setup({ def }: { def: MinigameDef }) {
    const app = useApp();
    const g = def.info.id;
    const status = useStore(sessionStore, (s) => s.status);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const err = useStore(sessionStore, (s) => s.error);
    const [cfg, setCfg] = useState(() => myCfg(g));
    const [pick, setPick] = useState(() => myPick(g));
    const [joining, setJoining] = useState(0);
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    // a room request that failed: let them try again
    useEffect(() => { if (err && err.at > joining) setJoining(0); }, [err, joining]);
    useEffect(() => { if (joining && now - joining > 8000) setJoining(0); }, [now, joining]);
    const open = rooms.filter((r) => r.g === g && (r.members.length || r.waiting.length));
    const solo = def.solo !== false;
    const online = status === 'on';
    const values = { ...cfg, ...pick };
    const setC = (k: string, v: Json) => { const n = { ...cfg, [k]: v }; setCfg(n); saveChoice(g, 'cfg', n); };
    const setP = (k: string, v: Json) => { const n = { ...pick, [k]: v }; setPick(n); saveChoice(g, 'pick', n); };
    const goOnline = () => { setJoining(Date.now()); app.net.rooms.join(g, 'new', pick); };
    const goSolo = () => { void app.games.playSolo(g, cfg, pick); };
    useEnter(() => { if (solo) goSolo(); else if (online && !joining) goOnline(); });
    const say = !solo && !online ? `${def.info.name} needs other players · you're offline right now`
        : online ? (solo ? 'Play solo against bots, or open a lobby your friends can join.' : `${def.info.name} needs other players: open a lobby and invite people.`)
        : 'You\'re offline: play solo against bots.';
    const foot = (
        <>
            <span className="lobby__say">{say}</span>
            {online && <Button id="lbOnline" tone="sky" size="lg" icon="globe" disabled={!!joining} onClick={goOnline}>{joining ? 'Opening…' : 'New online lobby'}</Button>}
            {solo && <Button id="lbSolo" tone="sun" size="xl" icon="play" keyHint="Enter" onClick={goSolo}>Play solo</Button>}
        </>
    );
    return (
        <LobbyFrame g={g} back={() => leaveLobby(app)} backLabel="Back" foot={foot} right={<Tag><Icon name="friends" />{gameCount(g, def.info.maxPlayers)} players</Tag>}>
            <div className="lobby__grid lobby__grid--setup">
                <div className="lobby__main">
                    <Panel className="lb-card" sash={gameShort(g, def.info.name)} tone={gameTone(g)}>
                        <div className="lb-card__art" style={{ backgroundImage: `url(${gameArt(g)})` }} role="img" aria-label={def.info.name} />
                        <p className="lobby__blurb">{def.blurb}</p>
                        {online && open.length > 0 && (
                            <>
                                <div className="wk-rule">On right now · {open.length}</div>
                                <div className="xrlist">{open.map((r) => <RoomRow key={r.id} g={g} r={r} now={now} />)}</div>
                            </>
                        )}
                    </Panel>
                </div>
                <div className="lobby__side">
                    <Options title="You" icon="user" tone="sun" opts={def.picks} values={values} value={pick} onChange={setP} />
                    <Options title="Settings" icon="settings" tone="sky" opts={def.settings} values={values} value={cfg} onChange={setC} />
                    <Controls def={def} />
                </div>
            </div>
        </LobbyFrame>
    );
}

export function Lobby() {
    const app = useApp();
    const g = useStore(gameStore, (s) => s.lobby)!;
    const inRoom = useStore(sessionStore, (s) => s.room?.g === g);
    const def = gameDef(g);
    if (!def) {
        return (
            <LobbyFrame g={g} back={() => leaveLobby(app)} backLabel="Back">
                <Note icon="lock" tone="sun">{GAMES[g].name} isn't in this version of Wobble Town yet · coming soon! {SOON[g] ?? ''}</Note>
            </LobbyFrame>
        );
    }
    return inRoom ? <OnlineLobby def={def} /> : <Setup def={def} />;
}

// A game's lobby, full screen (gameStore.lobby). Games don't draw lobbies: their MinigameDef lists the host's
// settings and each player's picks, and this draws them.
//   Not in a room of this game (Setup): the game's picture, who can play, rooms that are on and how to play on the
//   left; your picks and the settings on the right; then New online lobby, or the PLAY SOLO ticket (Enter).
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
import { Button, Icon, Tag } from '../kit';
import { Fact, PartyNote, RoomRow, SOON, useIsFriend, useParty } from './GameList';
import { Controls, useEnter } from './bits';
import { LobbyFrame, Options, Section } from './LobbyFrame';
import { OnlineLobby } from './OnlineLobby';
import { visibleOptions } from './OptionField';
import { countText, gameFacts, roomsOf, sortRooms } from './facts';
import { Ticket } from './Ticket';
import { gameArt } from './meta';
import { lockedFor, supportStore } from '../../state/support';
import { adminStore } from '../admin/admin';
import { LEVEL_NAMES, rankOfLevel } from '../../../shared/support';
import { RankPill } from '../support/SupPill';
import { ui } from '../store';

function Setup({ def }: { def: MinigameDef }) {
    const app = useApp();
    const g = def.info.id;
    const status = useStore(sessionStore, (s) => s.status);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const err = useStore(sessionStore, (s) => s.error);
    const isFriend = useIsFriend();
    const { others, lead } = useParty();
    const [cfg, setCfg] = useState(() => myCfg(g));
    const [pick, setPick] = useState(() => myPick(g));
    const [joining, setJoining] = useState(0);
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    // a room request that failed: let them try again
    useEffect(() => { if (err && err.at > joining) setJoining(0); }, [err, joining]);
    useEffect(() => { if (joining && now - joining > 8000) setJoining(0); }, [now, joining]);
    const online = status === 'on';
    const facts = gameFacts(def.info, def, online ? rooms : [], isFriend);
    const open = sortRooms(roomsOf(rooms, g), { max: def.info.maxPlayers, mine: null, isFriend, party: others });
    const solo = def.solo !== false;
    const values = { ...cfg, ...pick };
    const setC = (k: string, v: Json) => { const n = { ...cfg, [k]: v }; setCfg(n); saveChoice(g, 'cfg', n); };
    const setP = (k: string, v: Json) => { const n = { ...pick, [k]: v }; setPick(n); saveChoice(g, 'pick', n); };
    const goOnline = () => { if (joining) return; setJoining(Date.now()); app.net.rooms.join(g, 'new', pick); };
    const goSolo = () => { void app.games.playSolo(g, cfg, pick); };
    useEnter(() => { if (solo) goSolo(); else if (online) goOnline(); });
    const nothingToSet = !visibleOptions(def.picks, values).length && !visibleOptions(def.settings, values).length;
    const say = !solo && !online ? `${def.info.name} needs other players · you're offline right now`
        : online ? (solo ? (lead ? 'Bots fill the empty seats. An online lobby brings your party along.' : 'Bots fill the empty seats. Or open a lobby friends can join.')
            : `${def.info.name} needs other players: open a lobby and invite people.`)
        : 'You\'re offline: play solo against bots.';
    const foot = (
        <>
            <span className="lobby__say">{say}</span>
            {online && (solo
                ? <Button id="lbOnline" tone="paper" size="lg" icon="globe" disabled={!!joining} onClick={goOnline}>{joining ? 'Opening…' : 'New online lobby'}</Button>
                : <Ticket id="lbOnline" className="lb-go" label={joining ? 'Opening…' : 'Open lobby'} icon="globe" stub={['Invite', 'friends']} keyHint="Enter" disabled={!!joining} onClick={goOnline} />)}
            {solo && <Ticket id="lbSolo" className="lb-go" label="Play solo" icon="play" stub={['Against', 'bots']} keyHint="Enter" onClick={goSolo} aria-label="Play solo against bots" />}
        </>
    );
    return (
        <LobbyFrame g={g} back={() => leaveLobby(app)} backLabel="Back" foot={foot} right={<Tag className="lb-count"><Icon name="friends" />{countText(facts)} players</Tag>}>
            <div className="lb lb--setup">
                <div className="lb-col">
                    <section className="lb-hero" aria-label={def.info.name}>
                        <div className="lb-hero__art" style={{ backgroundImage: `url(${gameArt(g)})` }} role="img" aria-label={`${def.info.name} picture`} />
                        <div className="lb-hero__text">
                            <ul className="gp-facts" aria-label="Who can play">
                                <Fact icon="friends">{countText(facts)} players</Fact>
                                {facts.bots ? <Fact icon="robot" tone="leaf">Bots fill seats</Fact> : <Fact icon="people" tone="tang">Needs {facts.min}+ people</Fact>}
                                {facts.dropIn && <Fact icon="run">Drop in any time</Fact>}
                                {facts.inTown && <Fact icon="house">Played in town</Fact>}
                            </ul>
                            <p className="lobby__blurb">{def.blurb}</p>
                            {online && <PartyNote />}
                        </div>
                    </section>
                    {online && open.length > 0 && (
                        <Section className="lb-rooms" title="On right now" icon="globe" right={<span className="ag-count">{open.length}</span>}>
                            <div className="xrlist">{open.map((r) => <RoomRow key={r.id} g={g} r={r} now={now} />)}</div>
                        </Section>
                    )}
                    <Controls def={def} />
                </div>
                <div className="lb-col">
                    <Options title="You" icon="user" opts={def.picks} values={values} value={pick} onChange={setP} />
                    <Options title="Settings" icon="settings" opts={def.settings} values={values} value={cfg} onChange={setC} />
                    {nothingToSet && (
                        <p className="lb-nothing"><Icon name="check" /><span><b>Nothing to set up.</b> {solo ? 'Press Play solo, or Enter, and you\'re in.' : 'Open a lobby and you\'re ready.'}</span></p>
                    )}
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
    // a game locked to a rank I don't have: what it needs and where to get it (the server refuses the room anyway)
    const need = useStore(supportStore, (s) => lockedFor(g, s));
    useStore(adminStore, (s) => s.on);
    if (need && !inRoom) {
        const r = rankOfLevel(need);
        return (
            <LobbyFrame g={g} back={() => leaveLobby(app)} backLabel="Back">
                <div className="lb-rank">
                    <Icon name="lock" className="lb-rank__lock" />
                    <RankPill r={r} size="lg" />
                    <b>{GAMES[g].name} is a supporter game</b>
                    <span>It's for {LEVEL_NAMES[need]}{need < 4 ? ' and up' : ''}. Supporting chips in to the New Server Fund, and you get this game and every other supporter perk.</span>
                    <Button tone="sun" icon="handHeart" onClick={() => { leaveLobby(app); ui.openMenu('support'); }}>See supporter ranks</Button>
                </div>
            </LobbyFrame>
        );
    }
    if (!def) {
        return (
            <LobbyFrame g={g} back={() => leaveLobby(app)} backLabel="Back">
                <p className="gp-soon lb-soon"><Icon name="lock" /><span><b>{GAMES[g].name} isn't in this version of Wobble Town yet.</b> {SOON[g] ? `${SOON[g]}. ` : ''}Coming soon.</span></p>
            </LobbyFrame>
        );
    }
    return inRoom ? <OnlineLobby def={def} /> : <Setup def={def} />;
}

// Game Select (G), in the Afterglow look (styles/ui-games.css). Quick filters over a shelf of game tiles (the
// picture, the name and who can play under it, LIVE when a match is on, a star when friends are playing) and,
// beside it, the spotlight for the picked game: its picture, what it is, PLAY (its lobby, with settings and picks),
// Solo now (straight into a match against bots), New lobby, the rooms that are on (friends and my party first) and a
// hop to it in town. Games that aren't in this version yet show dimmed with a lock. On a phone the spotlight is a
// short sheet along the bottom. Pick a tile to see it in the spotlight; pick it again (or press PLAY) to open its lobby.

import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { supportStore } from '../../state/support';
import { LEVEL_NAMES, levelOf, needFor, rankOfLevel } from '../../../shared/support';
import { RankPill } from '../support/SupPill';
import { sessionStore } from '../../state/session';
import { gameStore } from '../../state/game';
import { CASINO_TABLES, GAME_IDS, GAMES, type GameId } from '../../../shared/games';
import type { PlayerId, RoomSummary } from '../../../shared/protocol';
import type { IconName } from '../../icons/core';
import { gameDef } from '../../games/registry';
import { useApp } from '../app';
import { socialStore, isFriendUser } from '../social/friends';
import { gameSpot, hopTo, joinRoom, myCfg, myPick, openLobby, watchRoom } from '../flow';
import { ui } from '../store';
import { plural } from '../common/text';
import { Button, Icon, Note, Tag, cx, type Hue } from '../kit';
import { SubScreen } from '../menu/SubScreen';
import { gameArt, gameIcon, gameShort, gameTone } from './meta';
import { cardLabel, countText, gameFacts, isFull, passes, roomsOf, sortRooms, type Filter, type GameFacts } from './facts';
import { Ticket } from './Ticket';
import { EventRibbon, EventStrip } from './EventBits';
import { DOORS, CASINO } from '../../town/casino/layout';
import chipIcon from '@phosphor-icons/core/fill/poker-chip-fill.svg?raw';

/** what the old game said about the games that aren't in this version yet */
export const SOON: Partial<Record<GameId, string>> = {
    soccer: 'Physics soccer: charge your jump, head the ball', kart: 'Kart racing with drifts and boosts',
    prop: 'Hide as a prop, or blast the ones that aren\'t real', smash: 'Arena badminton: set it up, jump and smash',
    camo: 'Paint yourself to blend in, then don\'t move', cards: 'Bluffing card game: sit at the table to join',
    beds: 'Bridge to their island, break their bed, guard yours', tower: 'Race everyone up a huge obby tower',
};

/** a tile on the shelf: one game, or the Wobble Casino (its three tables on one tile) */
type Pick = GameId | 'casino';
const isTable = (g: GameId): boolean => (CASINO_TABLES as readonly GameId[]).includes(g);
/** the tiles, in menu order: shelved games left out, the casino's tables folded into one tile where the first one was */
function cards(): Pick[] {
    const out: Pick[] = [];
    for (const g of GAME_IDS) {
        if (GAMES[g].shelved) continue;
        if (isTable(g)) { if (!out.includes('casino')) out.push('casino'); continue; }
        out.push(g);
    }
    return out;
}

const age = (at: number, now: number) => { const s = Math.max(0, Math.floor((now - at) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** who's a friend, by connection id (friends are kept by account name) */
export function useIsFriend(): (id: PlayerId) => boolean {
    const players = useStore(sessionStore, (s) => s.players);
    const social = useStore(socialStore, (s) => s);
    const byId = new Map(players.map((p) => [p.id, p.user]));
    return (id) => isFriendUser(social, byId.get(id));
}

/** the people in my party besides me (empty when I'm not in one) */
export function useParty(): { others: PlayerId[]; leader: PlayerId | null; lead: boolean } {
    const party = useStore(sessionStore, (s) => s.party);
    const myId = useStore(sessionStore, (s) => s.id);
    const others = party && party.members.length > 1 ? party.members.filter((id) => id !== myId) : [];
    return { others, leader: others.length ? party!.leader : null, lead: others.length > 0 && party!.leader === myId };
}

/** a room that's on: who's in it, friends and party marked, and a way in */
export function RoomRow({ g, r, now }: { g: GameId; r: RoomSummary; now: number }) {
    const app = useApp();
    const players = useStore(sessionStore, (s) => s.players);
    const myId = useStore(sessionStore, (s) => s.id);
    const mine = useStore(sessionStore, (s) => s.room?.id === r.id && s.room?.g === g);
    const isFriend = useIsFriend();
    const { others } = useParty();
    const byId = new Map(players.map((p) => [p.id, p]));
    const name = (id: string) => (id === myId ? 'you' : byId.get(id)?.name ?? 'Player');
    const friends = r.members.filter(isFriend).length + r.waiting.filter(isFriend).length;
    const party = r.members.some((id) => others.includes(id));
    const who = r.members.slice(0, 4).map(name).join(', ') + (r.members.length > 4 ? ` +${r.members.length - 4}` : '');
    const max = GAMES[g].maxPlayers;
    const playing = r.state === 'playing', n = r.members.length, full = isFull(r, max);
    return (
        <div className={cx('xrrow', playing && 'on', (friends > 0 || party) && 'known', mine && 'mine')}>
            <span className="xri" aria-hidden="true"><Icon name={playing ? 'games' : 'hourglass'} /></span>
            <div className="xrn">
                <b><span className="xrn__state">{playing ? 'Playing' : 'Lobby'}</span> {n}/{max} players{playing ? <span className="xrn__age"> · {age(r.at, now)}</span> : null}</b>
                <span className="xrn__who">
                    {party && <Tag tone="grape" className="xrn__tag"><Icon name="party" />Party</Tag>}
                    {friends > 0 && <Tag tone="leaf" className="xrn__tag"><Icon name="star" />{friends > 1 ? `${friends} friends` : 'Friend'}</Tag>}
                    <span className="xrn__names">{who || 'empty'}{r.waiting.length ? ` · ${r.waiting.length} waiting` : ''}{r.watchers ? ` · ${r.watchers} watching` : ''}</span>
                </span>
            </div>
            <div className="xrb">
                {mine ? <Button size="sm" tone="leaf" onClick={() => { ui.closeMenu(); openLobby(g); }}>Open</Button> : <>
                    {playing && <Button size="sm" tone="paper" icon="watch" onClick={() => watchRoom(app, g, r.id)}>Watch</Button>}
                    <Button size="sm" tone={playing ? 'paper' : 'leaf'} disabled={full} onClick={() => joinRoom(app, g, r.id)}>{full ? 'Full' : playing ? 'Join next' : 'Join'}</Button>
                </>}
            </div>
        </div>
    );
}

/** one fact about a game: a small icon and a few words */
export function Fact({ icon, tone, children }: { icon: IconName; tone?: Hue; children: ReactNode }) {
    return <li className={cx('gp-fact', tone && `gp-fact--${tone}`)}><Icon name={icon} />{children}</li>;
}

/** the spotlight's top: the game's picture, its icon and name over the foot of it, a hop to it in town in the corner */
function BoothArt({ art, icon, tone, name, hop, busy }: { art: string; icon: string; tone: Hue; name: string; hop?: (() => void) | null; busy?: boolean }) {
    return (
        <div className={cx('gp-booth__art', `ag-hue--${tone}`)}>
            <span className="gp-booth__pic" style={{ backgroundImage: `url(${art})` }} aria-hidden="true" />
            <div className="gp-booth__title">
                <span className="gp-booth__icon" aria-hidden="true"><Icon raw={icon} /></span>
                <h3 className="gp-booth__name">{name}</h3>
            </div>
            {hop && (
                <button type="button" className="gp-hop" disabled={busy} onClick={hop} aria-label={`Go to ${name} in town`} title="Walk there in town">
                    <Icon name="pin" /><span>In town</span>
                </button>
            )}
        </div>
    );
}

/** the rooms of a game that are on, or what to do when there are none */
function Rooms({ g, list, now }: { g: GameId; list: RoomSummary[]; now: number }) {
    return (
        <section className="gp-rooms" aria-label="Rooms on right now">
            <div className="gp-rooms__head"><span className="gp-label">On right now</span>{list.length > 0 && <span className="gp-count">{list.length}</span>}</div>
            {list.length ? <div className="xrlist">{list.map((r) => <RoomRow key={r.id} g={g} r={r} now={now} />)}</div>
                : <p className="gp-empty">No rooms open yet. A lobby you open shows up here for everyone in town.</p>}
        </section>
    );
}

/** what my party means here: the leader takes everyone into the lobby they open or join */
export function PartyNote() {
    const { others, leader, lead } = useParty();
    const leaderName = useStore(sessionStore, (s) => (leader ? s.players.find((p) => p.id === leader)?.name ?? 'your leader' : ''));
    if (!others.length) return null;
    return (
        <p className="gp-party"><Icon name="party" />
            {lead ? <span>Your party of <b>{others.length + 1}</b> follows you into any lobby you open or join.</span>
                : <span><b>{leaderName}</b> leads your party: you'll follow them into their lobby.</span>}
        </p>
    );
}

/** the spotlight beside the shelf: the picked game */
function GamePanel({ g, now, facts }: { g: GameId; now: number; facts: GameFacts }) {
    const app = useApp();
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const status = useStore(sessionStore, (s) => s.status);
    const myRoom = useStore(sessionStore, (s) => s.room?.id ?? null);
    const phase = useStore(gameStore, (s) => s.phase);
    const isFriend = useIsFriend();
    const { others, lead } = useParty();
    const def = gameDef(g);
    const info = GAMES[g];
    const online = status === 'on';
    const list = sortRooms(roomsOf(rooms, g), { max: info.maxPlayers, mine: myRoom, isFriend, party: others });
    const spot = def ? gameSpot(app, g) : null;
    const busy = phase !== 'town';
    const solo = def?.solo !== false;
    const lobby = () => { ui.closeMenu(); openLobby(g); };
    const quick = () => { ui.closeMenu(); void app.games.playSolo(g, myCfg(g), myPick(g)); };
    return (
        <div id="gmSide" className="gp-booth" data-game={g} key={g} role="region" aria-label={info.name}>
            <BoothArt art={gameArt(g)} icon={gameIcon(g)} tone={gameTone(g)} name={info.name} busy={busy}
                hop={spot && (() => hopTo(app, spot.x, spot.y, spot.z + 4, info.name))} />
            <div className="gp-booth__body">
                <ul className="gp-facts" aria-label="Who can play">
                    <Fact icon="friends">{countText(facts)} players</Fact>
                    {def && (facts.bots ? <Fact icon="robot" tone="leaf">Bots fill seats</Fact> : <Fact icon="people" tone="tang">Needs {facts.min}+ people</Fact>)}
                    {def && facts.dropIn && <Fact icon="run">Drop in any time</Fact>}
                    {def && facts.inTown && <Fact icon="house">Played in town</Fact>}
                    {!def && <Fact icon="lock" tone="tang">Coming soon</Fact>}
                </ul>
                <p className="gp-booth__blurb">{def?.blurb ?? SOON[g] ?? ''}</p>
                {def && <EventStrip game={g} />}
                {def && online && <PartyNote />}
                {def ? (
                    <div className="gp-go">
                        <Ticket className="gs-play" label="Play" stub={['Lobby', 'and settings']} disabled={busy} onClick={lobby}
                            aria-label={`Play ${info.name}`} title="Pick your settings and see how to play, then start" />
                        <div className="gp-go__row">
                            {solo && <Button tone="paper" icon="robot" className="gp-act" disabled={busy} onClick={quick} title="Start now against bots, with your last settings">
                                <span className="gp-act__t"><b>Solo now</b><small>vs bots</small></span></Button>}
                            {online && <Button tone="paper" icon="globe" className="gp-act" disabled={busy} onClick={() => joinRoom(app, g, 'new')} title="Open a lobby anyone can join">
                                <span className="gp-act__t"><b>New lobby</b><small>{lead ? 'party follows' : 'friends can join'}</small></span></Button>}
                        </div>
                    </div>
                ) : <p className="gp-soon"><Icon name="lock" /><span>{info.name} isn't in this version of Wobble Town yet. Coming soon.</span></p>}
                {def && online && <Rooms g={g} list={list} now={now} />}
            </div>
        </div>
    );
}

/** the Wobble Casino's spotlight: each table with its seats and players, a way in, and a hop to the doors */
function CasinoPanel({ now }: { now: number }) {
    const app = useApp();
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const status = useStore(sessionStore, (s) => s.status);
    const myRoom = useStore(sessionStore, (s) => s.room?.id ?? null);
    const phase = useStore(gameStore, (s) => s.phase);
    const isFriend = useIsFriend();
    const { others } = useParty();
    const busy = phase !== 'town';
    const doorZ = CASINO.z1 - 6;
    return (
        <div id="gmSide" className="gp-booth" data-game="casino" key="casino" role="region" aria-label="Wobble Casino">
            <BoothArt art={gameArt('roulette')} icon={chipIcon} tone="berry" name="Wobble Casino" />
            <div className="gp-booth__body">
                <ul className="gp-facts" aria-label="What's inside">
                    <Fact icon="cards">3 tables</Fact>
                    <Fact icon="star">Slots, Plinko and Mines</Fact>
                    <Fact icon="run">Sit down any time</Fact>
                    <Fact icon="account" tone="tang">Account needed</Fact>
                </ul>
                <p className="gp-booth__blurb">Blackjack, Hold'em and roulette tables, slot machines, Plinko and Mines, all in one grand hall. You play with Gold Chips, earned working jobs around town.</p>
                <div className="gp-go">
                    <Ticket className="gs-play gp-casino-go" label="Go there" icon="pin" stub={['Walk to', 'the doors']} disabled={busy}
                        onClick={() => hopTo(app, DOORS.x, CASINO.floor, doorZ, 'Wobble Casino')} aria-label="Go to the casino" />
                </div>
                <div className="gp-tables">
                    <span className="gp-label">Tables</span>
                    {CASINO_TABLES.map((g) => {
                        const def = gameDef(g), info = GAMES[g], spot = def ? gameSpot(app, g) : null;
                        const list = sortRooms(roomsOf(rooms, g), { max: info.maxPlayers, mine: myRoom, isFriend, party: others });
                        const seated = list.reduce((n, r) => n + r.members.length, 0);
                        return (
                            <div key={g} className="gp-table" data-table={g}>
                                <div className="gp-table__head">
                                    <span className={cx('gp-table__icon', `ag-hue--${gameTone(g)}`)} aria-hidden="true"><Icon raw={gameIcon(g)} /></span>
                                    <span className="gp-table__name"><b>{info.name.replace(/^Wobble\s+/, '')}</b>
                                        <small>{status === 'on' && seated > 0 ? `${seated}/${info.maxPlayers} seated` : `${info.maxPlayers} seats`}</small></span>
                                    <Button tone="paper" size="sm" disabled={busy || !def} onClick={() => { ui.closeMenu(); openLobby(g); }}>Open table</Button>
                                    {spot && <Button size="sm" square tone="paper" disabled={busy} aria-label={`Go to the ${info.name} table`} title="Go there in town"
                                        onClick={() => hopTo(app, spot.x, spot.y, spot.z + 3, info.name)}><Icon name="pin" /></Button>}
                                </div>
                                {status === 'on' && list.length > 0 && <div className="xrlist">{list.map((r) => <RoomRow key={r.id} g={g} r={r} now={now} />)}</div>}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

/** the facts for a tile: a game's own, or the casino's tables added together */
function pickFacts(p: Pick, rooms: readonly RoomSummary[], isFriend: (id: PlayerId) => boolean): GameFacts {
    if (p !== 'casino') return gameFacts(GAMES[p], gameDef(p), rooms, isFriend);
    const all = CASINO_TABLES.map((t) => gameFacts(GAMES[t], gameDef(t), rooms, isFriend));
    const sum = (k: 'live' | 'open' | 'people' | 'friends') => all.reduce((n, f) => n + f[k], 0);
    return { min: 1, max: Math.max(...all.map((f) => f.max)), bots: true, dropIn: true, inTown: true, single: true, live: sum('live'), open: sum('open'), people: sum('people'), friends: sum('friends') };
}

const FILTERS: { id: Filter; icon: IconName; label: (n: number) => string }[] = [
    { id: 'all', icon: 'games', label: () => 'All games' },
    { id: 'live', icon: 'bolt', label: () => 'On now' },
    { id: 'friends', icon: 'star', label: () => 'Friends playing' },
    { id: 'party', icon: 'party', label: (n) => `Fits party of ${n}` },
];
const EMPTY: Record<Exclude<Filter, 'all'>, { icon: IconName; title: string; text: string }> = {
    live: { icon: 'hourglass', title: 'Nothing on right now', text: 'Open a lobby and you\'ll be the first: everyone in town sees it here. Or play solo; bots fill every seat.' },
    friends: { icon: 'star', title: 'No friends in a game', text: 'When a friend joins a lobby or a match, their game shows up here with a star.' },
    party: { icon: 'party', title: 'No game fits your party', text: 'Every game is too small for a party this size.' },
};

/** the tile picked, and the filter used, last time the screen was open */
let lastPick: Pick | null = null;
let lastFilter: Filter = 'all';

export function GamesScreen() {
    const phase = useStore(gameStore, (s) => s.phase);
    const status = useStore(sessionStore, (s) => s.status);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const isFriend = useIsFriend();
    const { others } = useParty();
    const partySize = others.length + 1;
    const online = status === 'on';
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    // games you can play first (a game with no def yet shows dimmed at the end)
    const has = (p: Pick) => p === 'casino' || !!gameDef(p);
    const ids = cards().sort((a, b) => Number(has(b)) - Number(has(a)));
    const facts = new Map(ids.map((p) => [p, pickFacts(p, online ? rooms : [], isFriend)]));
    const [pick, setPickState] = useState<Pick>(() => (lastPick && ids.includes(lastPick) ? lastPick : ids[0]!));
    const setPick = (g: Pick) => { lastPick = g; setPickState(g); };
    // the filters that mean something right now (rooms only when online, the party one only in a party)
    const filters = FILTERS.filter((f) => f.id === 'all' || (f.id === 'party' ? partySize > 1 : online));
    const [filterState, setFilterState] = useState<Filter>(() => (filters.some((f) => f.id === lastFilter) ? lastFilter : 'all'));
    const filter = filters.some((f) => f.id === filterState) ? filterState : 'all';
    const setFilter = (f: Filter) => { lastFilter = f; setFilterState(f); };
    const count = (f: Filter) => ids.filter((p) => has(p) && passes(facts.get(p)!, f, partySize)).length;
    const shown = ids.filter((p) => filter === 'all' || (has(p) && passes(facts.get(p)!, filter, partySize)));
    const live = rooms.filter((r) => r.state === 'playing' && r.members.length).length;
    const open = (g: GameId) => { ui.closeMenu(); openLobby(g); };
    const locks = useStore(supportStore, (s) => s.locks);
    const myLevel = useStore(supportStore, (s) => levelOf(s.mine));
    return (
        <SubScreen tab="games" title="Game Select" right={online && live > 0 ? <Tag tone="berry" className="gp-livetag"><i className="wt-livedot" aria-hidden="true" />{plural(live, 'match', 'matches')} on</Tag> : undefined}>
            {phase !== 'town' ? <Note icon="warning" tone="sun" className="gs-note">You're in a game right now: leave it first (Esc, then Leave) to start another.</Note>
                : !online ? <Note icon="wifiOff" className="gs-note">You're offline: every game here still plays solo against bots.</Note> : null}
            <div className="gp ag">
                <div className="gp-browse">
                    {filters.length > 1 && (
                        <div className="gp-filters" role="group" aria-label="Show games">
                            {filters.map((f) => {
                                const n = f.id === 'all' ? ids.length : count(f.id);
                                return (
                                    <button key={f.id} type="button" className={cx('gp-filter', filter === f.id && 'on')} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                                        {f.label(partySize)}<span className="gp-filter__n">{n}</span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    {shown.length ? (
                        <div id="gmList" className="gp-grid">
                            {shown.map((p) => {
                                const f = facts.get(p)!;
                                const isCasino = p === 'casino';
                                const def = isCasino ? null : gameDef(p);
                                const locked = !isCasino && !def;
                                const name = isCasino ? 'Wobble Casino' : GAMES[p].name;
                                const tone = isCasino ? 'berry' : gameTone(p);
                                const marks = online && !locked && (f.friends > 0 || (f.open > 0 && !f.live));
                                const liveNow = online && f.live > 0;
                                const duo = !locked && !f.bots;
                                return (
                                    <div key={p} className={cx('gmcard', locked && 'soon')} data-game={p}>
                                        <button type="button" className={cx('ag-tile', `ag-hue--${tone}`, p === pick && 'is-on', locked && 'is-off')} aria-pressed={p === pick}
                                            aria-label={cardLabel(name, f, { online, locked })}
                                            onClick={() => { if (!isCasino && p === pick && def && phase === 'town') open(p); else setPick(p); }}>
                                            <span className="ag-tile__art" style={{ backgroundImage: `url(${isCasino ? gameArt('roulette') : gameArt(p)})` }}>
                                                {locked && <span className="gmcard__lock" aria-hidden="true"><Icon name="lock" /></span>}
                                                {!isCasino && needFor(locks, p) > 0 && (
                                                    <span className="gp-rank" title={`For ${LEVEL_NAMES[needFor(locks, p)]}${needFor(locks, p) < 4 ? ' and up' : ''}`}>
                                                        {myLevel < needFor(locks, p) && <Icon name="lock" />}
                                                        <RankPill r={rankOfLevel(needFor(locks, p))} size="sm" />
                                                    </span>
                                                )}
                                                {p !== 'casino' && def && <EventRibbon game={p} />}
                                                {(liveNow || marks || duo) && (
                                                    <span className="gp-marks" aria-hidden="true">
                                                        {liveNow && <span className="gp-mark gp-mark--live"><i className="wt-livedot" />Live</span>}
                                                        {marks && f.friends > 0 && <span className="gp-mark gp-mark--friend"><Icon name="star" />{f.friends}</span>}
                                                        {marks && f.open > 0 && !f.live && <span className="gp-mark gp-mark--open">{f.open === 1 ? 'Lobby open' : `${f.open} lobbies`}</span>}
                                                        {duo && <span className="gp-mark gp-mark--duo"><Icon name="people" />{f.min}+</span>}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="ag-tile__foot">
                                                <span className="ag-tile__name">{isCasino ? 'Casino' : gameShort(p, GAMES[p].name)}</span>
                                                <span className="ag-tile__count">{locked ? 'Soon' : <><Icon name="friends" />{countText(f)}</>}</span>
                                            </span>
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    ) : filter !== 'all' && (
                        <div className="gp-none" role="status">
                            <span className="gp-none__icon" aria-hidden="true"><Icon name={EMPTY[filter].icon} /></span>
                            <b>{EMPTY[filter].title}</b>
                            <p>{EMPTY[filter].text}</p>
                            <Button tone="paper" size="sm" onClick={() => setFilter('all')}>Show all games</Button>
                        </div>
                    )}
                </div>
                {pick === 'casino' ? <CasinoPanel now={now} /> : <GamePanel g={pick} now={now} facts={facts.get(pick)!} />}
            </div>
        </SubScreen>
    );
}

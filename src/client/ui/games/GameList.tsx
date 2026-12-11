// Game Select (G): a grid of illustrated game cards (picture, name band, player count, LIVE when a match is on) and,
// beside it, a panel about the picked game: its blurb, the rooms that are on (Join / Watch), PLAY (its lobby, with
// settings and picks), New lobby and Play solo. Games that aren't in this version yet show greyed out with a lock.
// Pick a card to see it in the panel; pick it again (or press PLAY) to open its lobby.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { sessionStore } from '../../state/session';
import { gameStore } from '../../state/game';
import { CASINO_TABLES, GAME_IDS, GAMES, type GameId } from '../../../shared/games';
import type { RoomSummary } from '../../../shared/protocol';
import { gameDef } from '../../games/registry';
import { useApp } from '../app';
import { socialStore, isFriendUser } from '../social/friends';
import { gameSpot, hopTo, joinRoom, myCfg, myPick, openLobby, watchRoom } from '../flow';
import { ui } from '../store';
import { plural } from '../common/text';
import { Button, GameCard, Icon, Note, Panel, Tag, cx } from '../kit';
import { SubScreen } from '../menu/SubScreen';
import { gameArt, gameCount, gameIcon, gameShort, gameTone } from './meta';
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

/** a card in the grid: one game, or the Wobble Casino (its three tables on one card) */
type Pick = GameId | 'casino';
const isTable = (g: GameId): boolean => (CASINO_TABLES as readonly GameId[]).includes(g);
/** the cards, in menu order: shelved games left out, the casino's tables folded into one card where the first one was */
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

/** a room that's on: who's in it, and a way in */
export function RoomRow({ g, r, now }: { g: GameId; r: RoomSummary; now: number }) {
    const app = useApp();
    const players = useStore(sessionStore, (s) => s.players);
    const myId = useStore(sessionStore, (s) => s.id);
    const mine = useStore(sessionStore, (s) => s.room?.id === r.id);
    const social = useStore(socialStore, (s) => s);
    const byId = new Map(players.map((p) => [p.id, p]));
    const name = (id: string) => (id === myId ? 'you' : byId.get(id)?.name ?? 'Player');
    const friends = r.members.filter((id) => isFriendUser(social, byId.get(id)?.user ?? '')).length;
    const who = r.members.slice(0, 4).map(name).join(', ') + (r.members.length > 4 ? ` +${r.members.length - 4}` : '');
    const playing = r.state === 'playing', n = r.members.length, full = n + r.waiting.length >= GAMES[g].maxPlayers;
    return (
        <div className={cx('xrrow', playing && 'on')}>
            <span className={cx('xri', playing ? 'wk-tone--berry' : 'wk-tone--sky')} aria-hidden="true"><Icon name={playing ? 'games' : 'hourglass'} /></span>
            <div className="xrn">
                <b>{playing ? 'Playing' : 'Lobby'} · {plural(n, 'player')}{playing ? ` · ${age(r.at, now)}` : ''}</b>
                <span>{friends > 0 && <Icon name="star" tone="sun" />}{who || 'empty'}{r.waiting.length ? ` · ${r.waiting.length} waiting` : ''}{r.watchers ? ` · ${r.watchers} watching` : ''}</span>
            </div>
            <div className="xrb">
                {mine ? <Button size="sm" tone="sun" onClick={() => { ui.closeMenu(); openLobby(g); }}>Open</Button> : <>
                    {playing && <Button size="sm" tone="paper" icon="watch" onClick={() => watchRoom(app, g, r.id)}>Watch</Button>}
                    <Button size="sm" tone={playing ? 'paper' : 'sun'} disabled={full} onClick={() => joinRoom(app, g, r.id)}>{full ? 'Full' : playing ? 'Join next' : 'Join'}</Button>
                </>}
            </div>
        </div>
    );
}

/** the rooms of a game that have someone in them */
const openRooms = (rooms: RoomSummary[], g: GameId) => rooms.filter((r) => r.g === g && (r.members.length || r.waiting.length));

/** the panel beside the grid: the picked game */
function GamePanel({ g, now }: { g: GameId; now: number }) {
    const app = useApp();
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const status = useStore(sessionStore, (s) => s.status);
    const phase = useStore(gameStore, (s) => s.phase);
    const def = gameDef(g);
    const info = GAMES[g];
    const mine = openRooms(rooms, g);
    const online = status === 'on';
    const spot = def ? gameSpot(app, g) : null;
    const busy = phase !== 'town';
    const solo = def?.solo !== false;
    const lobby = () => { ui.closeMenu(); openLobby(g); };
    return (
        <Panel id="gmSide" className="gs-side" sash={gameShort(g, info.name)} tone={gameTone(g)} data-game={g} key={g}>
            <div className="gs-side__head">
                <span className={cx('gs-side__icon', `wk-tone--${gameTone(g)}`)} aria-hidden="true"><Icon raw={gameIcon(g)} /></span>
                <div>
                    <h3 className="gs-side__name">{info.name}</h3>
                    <div className="wk-row wk-row--wrap gs-side__tags">
                        <Tag><Icon name="friends" />{gameCount(g, info.maxPlayers)} players</Tag>
                        {def && solo && <Tag><Icon name="robot" />bots</Tag>}
                        {!def && <Tag tone="tang"><Icon name="lock" />coming soon</Tag>}
                    </div>
                </div>
            </div>
            <p className="gs-side__blurb">{def?.blurb ?? SOON[g] ?? ''}</p>
            {def && <EventStrip game={g} />}
            {def && online && (
                <>
                    <div className="wk-rule">{mine.length ? 'On right now' : 'Rooms'}</div>
                    {mine.length ? <div className="xrlist">{mine.map((r) => <RoomRow key={r.id} g={g} r={r} now={now} />)}</div>
                        : <p className="gs-side__none">No rooms open · start one!</p>}
                </>
            )}
            {def ? (
                <div className="gs-side__go">
                    <Button tone="sun" size="xl" wide className="gs-play" disabled={busy} onClick={lobby} title="Pick your settings, then play">Play</Button>
                    <div className="gs-side__row">
                        {online && <Button tone="sky" size="lg" icon="globe" disabled={busy} onClick={() => joinRoom(app, g, 'new')}>New lobby</Button>}
                        {solo && <Button tone="leaf" size="lg" icon="robot" disabled={busy} onClick={() => { ui.closeMenu(); void app.games.playSolo(g, myCfg(g), myPick(g)); }}>Play solo</Button>}
                        {spot && <Button size="lg" square tone="paper" disabled={busy} aria-label={`Go to ${info.name} in town`} title="Go there in town"
                            onClick={() => hopTo(app, spot.x, spot.y, spot.z + 4, info.name)}><Icon name="pin" tone="berry" /></Button>}
                    </div>
                </div>
            ) : <Note icon="lock" tone="sun">{info.name} isn't in this version of Wobble Town yet · coming soon!</Note>}
        </Panel>
    );
}

/** the Wobble Casino's panel: each table with its players, a way in, and a hop to the doors */
function CasinoPanel({ now }: { now: number }) {
    const app = useApp();
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const status = useStore(sessionStore, (s) => s.status);
    const phase = useStore(gameStore, (s) => s.phase);
    const busy = phase !== 'town';
    const doorZ = CASINO.z1 - 6;
    return (
        <Panel id="gmSide" className="gs-side" sash="Casino" tone="berry" data-game="casino" key="casino">
            <div className="gs-side__head">
                <span className="gs-side__icon wk-tone--berry" aria-hidden="true"><Icon raw={chipIcon} /></span>
                <div>
                    <h3 className="gs-side__name">Wobble Casino</h3>
                    <div className="wk-row wk-row--wrap gs-side__tags">
                        <Tag><Icon name="friends" />3 tables</Tag>
                        <Tag><Icon name="star" />slots & Plinko</Tag>
                    </div>
                </div>
            </div>
            <p className="gs-side__blurb">Blackjack, Hold'em and roulette tables, slot machines and Plinko, all in one grand hall. Swap Wobux for credits with the cashier; you need an account to play.</p>
            {CASINO_TABLES.map((g) => {
                const def = gameDef(g), open = openRooms(rooms, g), spot = def ? gameSpot(app, g) : null;
                return (
                    <div key={g}>
                        <div className="wk-rule">{GAMES[g].name.replace(/^Wobble\s+/, '')}</div>
                        {status === 'on' && open.length > 0 && <div className="xrlist">{open.map((r) => <RoomRow key={r.id} g={g} r={r} now={now} />)}</div>}
                        <div className="gs-side__row">
                            <Button tone="sun" size="lg" disabled={busy || !def} onClick={() => { ui.closeMenu(); openLobby(g); }}>Open table</Button>
                            {spot && <Button size="lg" square tone="paper" disabled={busy} aria-label={`Go to the ${GAMES[g].name} table`} title="Go there in town"
                                onClick={() => hopTo(app, spot.x, spot.y, spot.z + 3, GAMES[g].name)}><Icon name="pin" tone="berry" /></Button>}
                        </div>
                    </div>
                );
            })}
            <div className="gs-side__go">
                <Button tone="berry" size="lg" wide icon="pin" disabled={busy} onClick={() => hopTo(app, DOORS.x, CASINO.floor, doorZ, 'Wobble Casino')}>Go to the casino</Button>
            </div>
        </Panel>
    );
}

/** the card picked last time the screen was open */
let lastPick: Pick | null = null;

export function GamesScreen() {
    const phase = useStore(gameStore, (s) => s.phase);
    const status = useStore(sessionStore, (s) => s.status);
    const rooms = useStore(sessionStore, (s) => s.rooms);
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
    // games you can play first (a game with no def yet shows greyed out at the end)
    const has = (p: Pick) => p === 'casino' || !!gameDef(p);
    const ids = cards().sort((a, b) => Number(has(b)) - Number(has(a)));
    const [pick, setPickState] = useState<Pick>(() => (lastPick && ids.includes(lastPick) ? lastPick : ids[0]!));
    const setPick = (g: Pick) => { lastPick = g; setPickState(g); };
    const live = rooms.filter((r) => r.state === 'playing' && r.members.length).length;
    return (
        <SubScreen tab="games" title="Game Select" sparks right={status === 'on' && live > 0 ? <Tag tone="berry"><i className="wt-livedot" aria-hidden="true" />{plural(live, 'match', 'matches')} on</Tag> : undefined}>
            {phase !== 'town' ? <Note icon="warning" tone="sun" className="gs-note">You're in a game right now: leave it first (Esc, then Leave) to start another.</Note>
                : status !== 'on' ? <Note icon="wifiOff" className="gs-note">You're offline: you can still play solo against bots.</Note> : null}
            <div className="gs">
                <div id="gmList" className="gs-grid">
                    {ids.map((g) => {
                        if (g === 'casino') {
                            const live = CASINO_TABLES.some((t) => openRooms(rooms, t).some((r) => r.state === 'playing' && r.members.length > 0));
                            return (
                                <div key="casino" className="gmcard" data-game="casino">
                                    <GameCard name="Casino" art={gameArt('roulette')} tone="berry" count="1-6" live={status === 'on' && live} on={pick === 'casino'} aria-label="Wobble Casino"
                                        onClick={() => setPick('casino')} />
                                </div>
                            );
                        }
                        const def = gameDef(g);
                        const playing = openRooms(rooms, g).some((r) => r.state === 'playing' && r.members.length > 0);
                        return (
                            <div key={g} className={cx('gmcard', !def && 'soon')} data-game={g}>
                                <GameCard name={gameShort(g, GAMES[g].name)} art={gameArt(g)} tone={gameTone(g)} count={gameCount(g, GAMES[g].maxPlayers)}
                                    live={status === 'on' && playing} on={g === pick} off={!def} aria-label={GAMES[g].name}
                                    onClick={() => { if (g === pick && def && phase === 'town') { ui.closeMenu(); openLobby(g); } else setPick(g); }}>
                                    {!def && <span className="gmcard__lock" aria-hidden="true"><Icon name="lock" size="lg" /></span>}
                                    {def && <EventRibbon game={g} />}
                                </GameCard>
                            </div>
                        );
                    })}
                </div>
                {pick === 'casino' ? <CasinoPanel now={now} /> : <GamePanel g={pick} now={now} />}
            </div>
        </SubScreen>
    );
}

// What Game Select says about each game, worked out from real data only: who can play (the game's GameInfo and its
// def), and what's on right now (the room list, with who's a friend and who's in my party). No React here, so the
// picker's cards, its filters and the side panel all agree, and the tests can check it.

import type { GameInfo } from '../../../shared/games';
import type { PlayerId, RoomSummary } from '../../../shared/protocol';

export interface GameFacts {
    /** fewest people a match needs: 1 when bots can fill in, else 2 */
    min: number;
    max: number;
    /** bots fill the empty seats, so it can be played alone */
    bots: boolean;
    /** people can join a match that's already running */
    dropIn: boolean;
    /** played inside the town (bystanders see it) */
    inTown: boolean;
    /** one shared table everyone sits at, not separate rooms */
    single: boolean;
    /** matches being played now */
    live: number;
    /** lobbies waiting to start that still have a seat */
    open: number;
    /** people in its rooms (members and those waiting for the next match) */
    people: number;
    /** of those, friends of mine */
    friends: number;
}

/** the rooms of a game that have someone in them */
export const roomsOf = (rooms: readonly RoomSummary[], g: GameInfo['id']): RoomSummary[] =>
    rooms.filter((r) => r.g === g && (r.members.length > 0 || r.waiting.length > 0));

/** a room's seats are all taken (members and those waiting both count) */
export const isFull = (r: RoomSummary, max: number): boolean => r.members.length + r.waiting.length >= max;

/** the people in a room who play (members, then those waiting for the next match) */
const peopleIn = (r: RoomSummary): PlayerId[] => [...r.members, ...r.waiting];

export function gameFacts(info: GameInfo, def: { solo?: boolean; inTown?: boolean } | null, rooms: readonly RoomSummary[], isFriend: (id: PlayerId) => boolean): GameFacts {
    const bots = !!def && def.solo !== false;
    const mine = roomsOf(rooms, info.id);
    let live = 0, open = 0, people = 0, friends = 0;
    for (const r of mine) {
        if (r.state === 'playing' && r.members.length > 0) live++;
        if (r.state === 'lobby' && !isFull(r, info.maxPlayers)) open++;
        const who = peopleIn(r);
        people += who.length;
        friends += who.filter(isFriend).length;
    }
    return { min: bots ? 1 : 2, max: info.maxPlayers, bots, dropIn: !!info.dropIn, inTown: !!def?.inTown, single: !!info.single, live, open, people, friends };
}

/** "1-8", or just "2" when the range is one number */
export const countText = (f: Pick<GameFacts, 'min' | 'max'>): string => (f.min >= f.max ? String(f.max) : `${f.min}-${f.max}`);

/** what the screen reader hears for a card: the name, then the facts the picture shows */
export function cardLabel(name: string, f: GameFacts, opts: { online: boolean; locked: boolean }): string {
    if (opts.locked) return `${name}, coming soon`;
    const out = [name, f.min >= f.max ? `${f.max} players` : `${f.min} to ${f.max} players`];
    if (f.bots) out.push('bots fill empty seats');
    else out.push('needs other players');
    if (opts.online) {
        if (f.live) out.push(f.live === 1 ? '1 match on' : `${f.live} matches on`);
        if (f.open) out.push(f.open === 1 ? '1 lobby open' : `${f.open} lobbies open`);
        if (f.friends) out.push(f.friends === 1 ? '1 friend playing' : `${f.friends} friends playing`);
    }
    return out.join(', ');
}

/**
 * the order to list a game's rooms in: the one I'm in, then ones with friends or my party, then lobbies I can join
 * (fullest first, so people end up together), then matches being played, then full ones
 */
export function sortRooms(list: readonly RoomSummary[], o: { max: number; mine: string | null; isFriend: (id: PlayerId) => boolean; party: readonly PlayerId[] }): RoomSummary[] {
    const rank = (r: RoomSummary): number => {
        if (r.id === o.mine) return -1;
        const known = peopleIn(r).some((id) => o.party.includes(id) || o.isFriend(id));
        const way = isFull(r, o.max) ? 2 : r.state === 'lobby' ? 0 : 1;
        return (known ? 0 : 3) + way;
    };
    return [...list].sort((a, b) => rank(a) - rank(b) || peopleIn(b).length - peopleIn(a).length || a.at - b.at);
}

/** the quick filters over the cards */
export type Filter = 'all' | 'live' | 'friends' | 'party';

export function passes(f: GameFacts, filter: Filter, partySize: number): boolean {
    switch (filter) {
        case 'live': return f.live > 0 || f.open > 0;
        case 'friends': return f.friends > 0;
        case 'party': return partySize <= f.max;
        default: return true;
    }
}

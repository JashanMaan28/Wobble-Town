// Where someone online is: in town, in a lobby, playing, waiting for the next match, or watching.

import { GAMES, type GameId } from '../../../shared/games';
import type { PlayerId, PublicPlayer, RoomSummary } from '../../../shared/protocol';
import type { IconName } from '../../icons/core';

export type WhereKind = 'town' | 'lobby' | 'play' | 'wait' | 'watch';
export interface Where { kind: WhereKind; g: GameId | null; room: string | null; afk: boolean }

export function whereOf(id: PlayerId, p: PublicPlayer | null, rooms: readonly RoomSummary[]): Where {
    const afk = !!p?.afk;
    for (const r of rooms) {
        if (r.members.includes(id)) return { kind: r.state === 'playing' ? 'play' : 'lobby', g: r.g, room: r.id, afk };
        if (r.waiting.includes(id)) return { kind: 'wait', g: r.g, room: r.id, afk };
    }
    // in a game's zone but not a member of any room: watching one (or playing alone)
    const z = p?.zone;
    if (z && z !== 'town') {
        const on = rooms.find((r) => r.g === z && r.state === 'playing' && r.watchers > 0);
        return { kind: on ? 'watch' : 'play', g: z, room: on?.id ?? null, afk };
    }
    return { kind: 'town', g: null, room: null, afk };
}

/** the icon for where someone is */
export const WHERE_ICON: Record<WhereKind, IconName> = { town: 'house', lobby: 'hourglass', play: 'games', wait: 'hourglass', watch: 'watch' };

export function whereText(w: Where): string {
    const n = w.g ? GAMES[w.g].name : '';
    const t = { town: 'In town', lobby: `In the ${n} lobby`, play: `Playing ${n}`, wait: `Waiting for the next ${n}`, watch: `Watching ${n}` }[w.kind];
    return `${t}${w.afk ? ' · away' : ''}`;
}

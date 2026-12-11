// Who plays in a match: the roster entries and the lobby players a game's buildRoster reads. Types only, and nothing
// from the DOM or the engine, so a game's pure rules (which the server may run, as it does Wobbly Soccer's for the
// casino's betting room) can import them. games/types.ts re-exports both.

import type { AvatarConfig } from '../engine/avatar/items';
import type { Json, PlayerId } from '../../shared/protocol';

export interface RosterEntry {
    /** a player's connection id, or 'bot1', 'bot2'... */
    id: string;
    name: string;
    bot: boolean;
    team?: number;
    pick?: Json;
    av?: Json;
    [k: string]: Json | undefined;
}

export interface LobbyPlayer {
    id: PlayerId;
    name: string;
    pick: Record<string, Json>;
    /** people with the same party id want to be on the same team */
    party: string | null;
    av: AvatarConfig;
}

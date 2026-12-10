// Who climbs: every player in the lobby, in the order they joined. No bots (it's a race against the clock).
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';

export function buildTowerRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    return a.players.map((p) => ({ id: p.id, name: p.name, bot: false, av: p.av as unknown as Json }));
}

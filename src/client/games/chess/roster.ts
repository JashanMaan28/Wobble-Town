// Who plays which side. The first two people in the room play White (the first, who is also the host) and Black.
// One person alone online gets the CPU as Black. Watchers aren't in the roster.

import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';

export type SideName = 'White' | 'Black';

export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const out: RosterEntry[] = a.players.slice(0, 2).map((p, i) => ({ id: p.id, name: p.name, bot: false, side: i === 0 ? 'White' : 'Black' }));
    if (out.length < 2) out.push({ id: 'bot1', name: 'CPU', bot: true, side: out.length === 0 ? 'White' : 'Black' });
    return out;
}

export function sideOf(e: RosterEntry | undefined): SideName | null {
    return e && (e.side === 'White' || e.side === 'Black') ? e.side : null;
}

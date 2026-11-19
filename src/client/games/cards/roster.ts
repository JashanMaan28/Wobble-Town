// Who sits where. Humans take chairs in the order they joined, spread round the table (south, north, east, west);
// bots take the empty chairs, as many as the host's setting says (playing alone, at least one).

import { seededRng, type Rng } from '../../engine/math';
import { BOT_NAMES } from '../../town/bots';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import { N_SEATS } from './rules';

/** the order humans fill the chairs in */
export const SEAT_ORDER = [0, 2, 1, 3] as const;

export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const rng: Rng = seededRng(a.seed);
    const humans = a.players.slice(0, N_SEATS);
    const out: RosterEntry[] = humans.map((p, k) => ({ id: p.id, name: p.name, bot: false, seat: SEAT_ORDER[k]! }));
    let bots = Math.max(0, Math.min(3, Number(a.cfg.bots ?? 3) | 0));
    if (humans.length + bots < 2) bots = 2 - humans.length;
    const taken = new Set(humans.map((p) => p.name));
    const names = BOT_NAMES.filter(([n]) => !taken.has(n)).map((x) => x.slice() as [string, string]);
    for (let i = names.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [names[i], names[j]] = [names[j]!, names[i]!]; }
    for (let k = humans.length, b = 0; k < N_SEATS && b < bots; k++, b++) {
        const [name, user] = names[b] ?? [`Bot ${b + 1}`, `bot${b + 1}`];
        out.push({ id: 'bot' + (b + 1), name, bot: true, seat: SEAT_ORDER[k]!, user });
    }
    return out.sort((x, y) => (x.seat as number) - (y.seat as number));
}

/** the seat a roster entry sits in */
export const seatOf = (e: RosterEntry): number => (typeof e.seat === 'number' ? e.seat : -1);

/** playing alone: turn the whole table so I sit in the chair I picked */
export function turnTable(roster: RosterEntry[], me: string, want: number): RosterEntry[] {
    const mine = roster.find((e) => e.id === me);
    if (!mine || want < 0 || want >= N_SEATS) return roster;
    const d = (want - seatOf(mine) + N_SEATS) % N_SEATS;
    return roster.map((e) => ({ ...e, seat: (seatOf(e) + d) % N_SEATS })).sort((x, y) => seatOf(x) - seatOf(y));
}

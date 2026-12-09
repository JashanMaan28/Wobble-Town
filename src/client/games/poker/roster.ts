// Who plays: the humans in the lobby and bots for the empty chairs (as many as the host's setting, at least one when
// you're alone). The sim seats people as they say hello, so the roster gives no seats; it's used for the bots.

import { seededRng } from '../../engine/math';
import { BOT_NAMES } from '../botNames';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import { N_SEATS } from './geo';

export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const rng = seededRng(a.seed);
    const humans = a.players.slice(0, N_SEATS);
    const out: RosterEntry[] = humans.map((p) => ({ id: p.id, name: p.name, bot: false, pick: p.pick }));
    let bots = Math.max(0, Math.min(N_SEATS - 1, Number(a.cfg.bots ?? 3) | 0));
    bots = Math.min(bots, N_SEATS - humans.length);
    if (humans.length + bots < 2) bots = 2 - humans.length;
    const taken = new Set(humans.map((p) => p.name));
    const names = BOT_NAMES.filter(([n]) => !taken.has(n)).map((x) => x.slice() as [string, string]);
    for (let i = names.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [names[i], names[j]] = [names[j]!, names[i]!]; }
    for (let b = 0; b < bots; b++) {
        const [name, user] = names[b] ?? [`Bot ${b + 1}`, `bot${b + 1}`];
        out.push({ id: 'bot' + (b + 1), name, bot: true, user });
    }
    return out;
}

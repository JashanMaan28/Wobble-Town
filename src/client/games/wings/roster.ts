// Who flies: every player (parties on the same team, otherwise teams kept even), then bots fill the empty spots up to
// the number of pilots, on whichever team is shorter. Uses only its arguments and the seed, so it's the same anywhere.

import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar';
import { seededRng } from '../../engine/math';
import type { LobbyPlayer, RosterEntry } from '../types';
import { WG_NAMES } from './constants';
import type { DiffId, MapId, ModeId } from './info';
import { isMap, MAP_ORDER } from './info';

export interface WingsCfg { mode: ModeId; map: MapId | 'random'; kills: number; n: number; diff: DiffId }

export function readCfg(cfg: Record<string, Json>): WingsCfg {
    return {
        mode: cfg.mode === 'teams' ? 'teams' : 'ffa',
        map: isMap(cfg.map) || cfg.map === 'random' ? cfg.map : 'isles',
        kills: [10, 15, 25].includes(Number(cfg.kills)) ? Number(cfg.kills) : 15,
        n: [4, 6, 8].includes(Number(cfg.n)) ? Number(cfg.n) : 6,
        diff: cfg.diff === 'easy' || cfg.diff === 'hard' ? cfg.diff : 'normal',
    };
}

/** the map a match is played on: 'random' is picked from the seed, so every screen agrees */
export function mapOf(cfg: WingsCfg, seed: number): MapId {
    return cfg.map === 'random' ? MAP_ORDER[(seed >>> 0) % MAP_ORDER.length]! : cfg.map;
}

function shuffle<T>(a: T[], rnd: () => number): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    return a;
}

export function buildWingsRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const cfg = readCfg(a.cfg), rnd = seededRng(a.seed >>> 0 || 1);
    const humans = a.players.slice(0, 8), out: RosterEntry[] = [], cnt = [0, 0];
    if (cfg.mode === 'teams') {
        // parties stay together: the biggest groups first, each onto the team with fewer pilots
        const groups = new Map<string, LobbyPlayer[]>();
        for (const p of humans) { const g = p.party ?? 'solo:' + p.id; const l = groups.get(g) ?? []; l.push(p); groups.set(g, l); }
        const list = [...groups.values()].sort((x, y) => y.length - x.length);
        for (const g of list) { const t = cnt[0]! <= cnt[1]! ? 0 : 1; for (const p of g) { out.push({ id: p.id, name: p.name, bot: false, team: t }); cnt[t]!++; } }
    } else humans.forEach((p, i) => { out.push({ id: p.id, name: p.name, bot: false, team: i % 2 }); cnt[i % 2]!++; });
    const names = shuffle(WG_NAMES.filter(([nm]) => !out.some((r) => r.name === nm)).map(([nm, u]) => [nm, u] as [string, string]), rnd);
    for (let b = 1; out.length < Math.max(cfg.n, humans.length); b++) {
        const [name, user] = names.pop() ?? ['Pilot', 'pilot'];
        const t = cfg.mode === 'teams' ? (cnt[0]! <= cnt[1]! ? 0 : 1) : out.length % 2;
        cnt[t]!++;
        out.push({ id: 'bot' + b, name, user, bot: true, team: t, av: randomAvatar(name, rnd) as unknown as Json });
    }
    return out;
}

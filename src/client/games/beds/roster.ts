// The host's settings and who plays where: teams formed from the lobby (parties kept together while there's
// room), bots filling every empty spot. Only uses its arguments, so every game builds the same roster.

import { randomAvatar } from '../../engine/avatar/items';
import { seededRng } from '../../engine/math';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import { BOT_NAMES, DIFF, type Diff } from './constants';
import { fitTeams, isTheme, mapsFor, type ThemeId } from './mapinfo';

export interface BedsCfg { map: ThemeId | 'random'; teams: 2 | 4; size: 1 | 2 | 3; diff: Diff }

export function normCfg(c: Record<string, Json>): BedsCfg {
    const map = c.map === 'random' || isTheme(c.map) ? c.map : 'meadow';
    // a map made for one team count only is always played with it
    const asked = Number(c.teams) === 2 ? 2 : 4, teams = map === 'random' ? asked : fitTeams(map, asked);
    const s = Number(c.size), size = s === 2 || s === 3 ? s : 1;
    const diff = typeof c.diff === 'string' && c.diff in DIFF ? c.diff as Diff : 'normal';
    return { map, teams, size, diff };
}

/** the map everyone plays on: 'random' picks one made for the team count, from the match's shared seed */
export function themeOf(cfg: BedsCfg, seed: number): ThemeId {
    if (cfg.map !== 'random') return cfg.map;
    const pool = mapsFor(cfg.teams);
    return pool[Math.abs(seed) % pool.length]!;
}

/** which team each player goes on: a party stays together while its team has room, everyone else fills the emptiest team */
export function formTeams(ids: readonly string[], parties: Record<string, string | null>, nTeams: number, size: number): Record<string, number> {
    const groups = new Map<string, string[]>();
    for (const id of ids) { const g = parties[id] ?? id; const l = groups.get(g) ?? []; l.push(id); groups.set(g, l); }
    const teams: string[][] = Array.from({ length: nTeams }, () => []);
    // biggest parties first; ties keep lobby order (a stable sort)
    for (const g of [...groups.values()].sort((a, b) => b.length - a.length)) for (const id of g) {
        const mates = teams.findIndex((t) => t.some((x) => g.includes(x)) && t.length < size);
        let t = mates;
        if (t < 0) { let best = -1; teams.forEach((tm, n) => { if (tm.length < size && (best < 0 || tm.length < teams[best]!.length)) best = n; }); t = best; }
        if (t < 0) continue;
        teams[t]!.push(id);
    }
    const out: Record<string, number> = {};
    teams.forEach((tm, n) => { for (const id of tm) out[id] = n; });
    return out;
}

function shuffle<T>(a: T[], rnd: () => number): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    return a;
}

export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const cfg = normCfg(a.cfg), rng = seededRng(a.seed), slots = cfg.teams * cfg.size;
    const humans = a.players.slice(0, slots);
    const parties: Record<string, string | null> = {};
    for (const h of humans) parties[h.id] = h.party;
    const split = formTeams(humans.map((h) => h.id), parties, cfg.teams, cfg.size);
    const names = shuffle(BOT_NAMES.filter(([n]) => !humans.some((h) => h.name === n)).map((x) => [...x] as [string, string]), rng);
    const out: RosterEntry[] = [];
    let bn = 0;
    for (let t = 0; t < cfg.teams; t++) {
        for (const h of humans) if (split[h.id] === t) out.push({ id: h.id, name: h.name, bot: false, team: t, pick: h.pick, av: h.av as unknown as Json });
        while (out.filter((e) => e.team === t).length < cfg.size) {
            const [name, user] = names.pop() ?? ['Sleepy', 'sleepy'];
            out.push({ id: 'bot' + (++bn), name, bot: true, team: t, av: { ...randomAvatar(name, rng), user } as unknown as Json });
        }
    }
    return out;
}

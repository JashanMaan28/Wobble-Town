// Who races: the players start mid-pack (as you did alone in the old game), bots fill the rest of the grid
// with the colours nobody picked, a car and a skill from the difficulty (the race gives bots only half of a better car's top
// speed, so a field of fancy cars stays beatable in the starter kart). Uses only its arguments and the seed, so
// every screen would build the same grid. A player's car here is only what they picked in the lobby: their own
// screen swaps in what their garage really holds, and their state frames tell everyone else.

import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar';
import { seededRng } from '../../engine/math';
import { BOT_NAMES } from '../botNames';
import type { LobbyPlayer, RosterEntry } from '../types';
import { CARS, STARTER, carById, isCarId, type CarId } from './cars';
import { ARENA_NAMES, KART_COLORS, KDIFF, type DiffId } from './constants';

export interface KartEntry extends RosterEntry {
    /** the kart's paint */
    color: string;
    user: string;
    /** bots: top speed factor, how long they hold drifts, how keen they are on items */
    skill: number;
    charge: number;
    items: number;
    /** the car it races in */
    car: CarId;
}

/** which cars bots may drive at each difficulty (indexes into CARS) */
export const BOT_CARS: Record<DiffId, number> = { easy: 3, normal: 5, hard: CARS.length };

const r2 = (v: number) => Math.round(v * 100) / 100;

function shuffle<T>(a: T[], rnd: () => number): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}

export const colorIndex = (pick: Record<string, Json> | undefined): number => {
    const c = Number(pick?.color);
    return Number.isInteger(c) && c >= 0 && c < KART_COLORS.length ? c : 0;
};

export function buildKartRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): KartEntry[] {
    const rnd = seededRng(a.seed >>> 0 || 1);
    const humans = a.players.slice(0, 8);
    const racers = Number(a.cfg.racers) || 8;
    const n = Math.min(8, Math.max(racers, humans.length));
    const D = KDIFF[a.cfg.diff as DiffId] ?? KDIFF.normal;
    const names = shuffle([...BOT_NAMES, ...ARENA_NAMES].filter(([nm]) => !humans.some((h) => h.name === nm)).map(([nm, u]) => [nm, u] as [string, string]), rnd);
    const used = humans.map((h) => colorIndex(h.pick));
    const colors = shuffle(KART_COLORS.map((c) => c[1]).filter((_, i) => !used.includes(i)), rnd);
    const first = Math.max(0, Math.min(4, n - humans.length));   // humans start mid-pack, like single player
    const out: KartEntry[] = [];
    for (let s = 0, b = 0; s < n; s++) {
        const h = s - first;
        if (h >= 0 && h < humans.length) {
            const p = humans[h];
            out.push({ id: p.id, name: p.name, bot: false, pick: p.pick, user: p.name, color: KART_COLORS[colorIndex(p.pick)][1], skill: 1, charge: 1.8, items: 0.8, car: isCarId(p.pick?.car) ? p.pick.car : STARTER });
        } else {
            const [name, user] = names.pop() ?? ['Bot', 'bot'];
            const av = randomAvatar(name, rnd) as unknown as Json;
            const color = colors[b % Math.max(1, colors.length)] ?? '#888888';
            const skill = D.skill[0] + rnd() * (D.skill[1] - D.skill[0]), charge = r2(D.charge * (0.8 + rnd() * 0.4));
            const pool = BOT_CARS[(a.cfg.diff as DiffId) in KDIFF ? a.cfg.diff as DiffId : 'normal'], car = CARS[Math.floor(rnd() * pool)].id;
            out.push({
                id: 'bot' + (b + 1), name, user, bot: true, pick: {}, av, color,
                skill: r2(skill), charge, items: D.items, car,
            });
            b++;
        }
    }
    return out;
}

/** read a roster entry back (it may have come over the network) */
export function readEntry(e: RosterEntry): KartEntry {
    const num = (v: Json | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    return {
        ...e,
        color: typeof e.color === 'string' && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#888888',
        user: typeof e.user === 'string' ? e.user.slice(0, 24) : e.name,
        skill: num(e.skill, 1), charge: num(e.charge, 1.8), items: num(e.items, 0.8),
        car: isCarId(e.car) ? e.car : STARTER,
    };
}

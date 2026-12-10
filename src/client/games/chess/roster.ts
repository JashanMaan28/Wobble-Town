// Who plays which colour. The first two people in the room play; the host's `side` setting says which colour
// the first one gets (random uses the seed, so everyone agrees). One person alone gets the CPU, which the sim runs.
// Watchers aren't in the roster.

import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import type { Level } from './bot';
import type { Color } from './rules';

export const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

export const levelOf = (cfg: Record<string, Json>): Level => (cfg.bot === 'easy' || cfg.bot === 'hard' ? cfg.bot : 'normal');
/** minutes on each clock, or 0 for no clock */
export const clockOf = (cfg: Record<string, Json>): number => (cfg.clock === 5 || cfg.clock === 10 ? cfg.clock : 0);

export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const first: Color = a.cfg.side === 'black' ? 'b' : a.cfg.side === 'random' ? ((a.seed & 1) ? 'b' : 'w') : 'w';
    const second: Color = first === 'w' ? 'b' : 'w';
    const out: RosterEntry[] = a.players.slice(0, 2).map((p, i) => ({ id: p.id, name: p.name, bot: false, color: i === 0 ? first : second }));
    if (out.length < 2) out.push({ id: 'bot1', name: `CPU · ${LEVEL_NAMES[levelOf(a.cfg)]}`, bot: true, color: out.length ? second : 'b' });
    if (out.length < 2) out.unshift({ id: 'bot0', name: `CPU · ${LEVEL_NAMES[levelOf(a.cfg)]}`, bot: true, color: 'w' });
    return out;
}

/** the colour a roster entry plays */
export const colorOfEntry = (e: RosterEntry | undefined): Color | null => (e && (e.color === 'w' || e.color === 'b') ? e.color : null);

// Wobbly Soccer's fixed numbers, the host's settings, and who plays where. Pure: no DOM, no engine.
//
// Seats follow the old game: seat 1 is Blue's front player, 2 Red's front, 3 Blue's back, 4 Red's back. The roster is
// in seat order, so a player's index in the roster is their index in the match.

import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../roster';
import Cosmetics from './cosmetics/registry';
import { MODES, TARGETS, TIMES, type ModeDef, type ModeId } from './info';

/** the stage */
export const W = 1024, H = 576;
/** the old game's CORE CONFIG, unchanged */
export const BASE_GRAVITY = 0.45;
export const AIR = 0.99;
export const GROUND = 480;
export const GOAL_W = 90;
export const GOAL_H = 180;
export const P1_SPAWN = 250, P2_SPAWN = 774;
export const PLAYER_R = 32, BALL_R = 18;
/** team colours inside the stage (the HUD uses the kit's --wk-blue / --wk-red) */
export const TEAM: Record<1 | 2, string> = { 1: '#00d2ff', 2: '#ff3838' };
export const GOLD = '#f1c40f';
/** online results stay up this long before the sim takes everyone back to the lobby (seconds) */
export const RESULTS_FOR = 20;

export type Team = 1 | 2;
export type Diff = 'easy' | 'normal' | 'hard';
export type Couch = 'off' | 'vs' | 'with' | 'four';
/** which keys a player on this keyboard uses (solo, "same keyboard") */
export type Keys = 'p1' | 'arrows' | 'tfhg' | 'ijkl';

export interface SoccerCfg {
    mode: ModeId;
    target: number;
    time: number;
    size: 1 | 2;
    field: 'standard' | 'long';
    diff: Diff;
    couch: Couch;
    arena: string;
    ball: string;
}

export interface Look { skin: string; hat: string; boots: string; acc: string }

const pickOf = <T extends Json>(v: Json | undefined, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);

export function normCfg(c: Record<string, Json>): SoccerCfg {
    return {
        mode: pickOf(c.mode, Object.keys(MODES) as ModeId[], 'classic'),
        target: pickOf(c.target, TARGETS, 5),
        time: pickOf(c.time, TIMES, 90),
        size: pickOf(c.size, [1, 2] as const, 1),
        field: pickOf(c.field, ['standard', 'long'] as const, 'standard'),
        diff: pickOf(c.diff, ['easy', 'normal', 'hard'] as const, 'normal'),
        couch: pickOf(c.couch, ['off', 'vs', 'with', 'four'] as const, 'off'),
        arena: Cosmetics.resolve('arena', c.arena),
        ball: Cosmetics.resolve('ball', c.ball),
    };
}

export const modeOf = (cfg: SoccerCfg): ModeDef => MODES[cfg.mode];
export const fieldWidth = (cfg: SoccerCfg): number => (cfg.field === 'long' ? 2048 : 1024);
export const targetGoals = (cfg: SoccerCfg): number => (modeOf(cfg).kind === 'none' ? 1 : cfg.target);

/** a player's look from anything (a lobby pick, the network): unknown ids become the defaults */
export function lookOf(v: Json | undefined): Look {
    const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    return { skin: Cosmetics.resolve('skin', o.skin), hat: Cosmetics.resolve('hat', o.hat), boots: Cosmetics.resolve('boots', o.boots), acc: Cosmetics.resolve('acc', o.acc) };
}

export function mulberry32(a: number): () => number {
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** bots wear the classic team-coloured body and, sometimes, one of the original hats */
const BOT_HATS = ['none', 'none', 'crown', 'cap', 'party', 'viking', 'tophat', 'halo', 'hat_beanie', 'hat_headband', 'hat_propeller', 'hat_wizard'];

/** the roster entry's own fields */
export interface SoccerEntry extends RosterEntry { team: Team; lvl?: Diff; keys?: Keys }

/**
 * Who plays, in seat order. Humans are spread over the two teams keeping parties together; empty seats get bots.
 * Three or four people make it 2v2. Alone, "same keyboard" adds friends on this keyboard (the old 2 Players and
 * 2v2 Humans). Same arguments, same answer.
 */
export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): SoccerEntry[] {
    const cfg = normCfg(a.cfg), rnd = mulberry32(a.seed ^ 0x5eed);
    const players = a.players.slice(0, 4);
    const alone = players.length === 1, couch: Couch = alone ? cfg.couch : 'off';
    const size = couch === 'with' || couch === 'four' || players.length > 2 ? 2 : cfg.size;
    const blue: SoccerEntry[] = [], red: SoccerEntry[] = [];
    const human = (p: LobbyPlayer, team: Team, keys?: Keys): SoccerEntry => ({ id: p.id, name: p.name, bot: false, team, pick: lookOf(p.pick) as unknown as Json, ...(keys ? { keys } : {}) });
    const friend = (n: number, team: Team, keys: Keys): SoccerEntry => ({ id: `p${n}`, name: `Player ${n}`, bot: false, team, keys, pick: lookOf(null) as unknown as Json });
    if (alone) {
        blue.push(human(players[0], 1, 'p1'));
        if (couch === 'vs') red.push(friend(2, 2, 'arrows'));
        if (couch === 'with') blue.push(friend(3, 1, 'arrows'));
        if (couch === 'four') { red.push(friend(2, 2, 'arrows')); blue.push(friend(3, 1, 'tfhg')); red.push(friend(4, 2, 'ijkl')); }
    } else {
        // parties first (biggest first), each onto the team with fewer people
        const groups = new Map<string, LobbyPlayer[]>();
        for (const p of players) { const k = p.party ?? 'solo:' + p.id; const g = groups.get(k); if (g) g.push(p); else groups.set(k, [p]); }
        const list = [...groups.values()].sort((x, y) => y.length - x.length);
        for (const g of list) {
            let t = blue.length <= red.length ? blue : red;
            for (const p of g) {
                if (t.length >= size) t = t === blue ? red : blue;
                t.push(human(p, t === blue ? 1 : 2));
            }
        }
    }
    // bots in the empty seats: alone, the other team plays at the chosen skill and your teammate is "normal" (as the
    // old game did; with a friend as the opponent every bot is "normal"); online every bot plays at the chosen skill
    let n = 0;
    const bot = (team: Team): SoccerEntry => {
        n++;
        const lvl: Diff = !alone ? cfg.diff : couch === 'vs' || team === 1 ? 'normal' : cfg.diff;
        return { id: `bot${n}`, name: 'Bot', bot: true, team, lvl, pick: { skin: 'classic', hat: BOT_HATS[Math.floor(rnd() * BOT_HATS.length)], boots: 'none', acc: 'none' } };
    };
    while (blue.length < size) blue.push(bot(1));
    while (red.length < size) red.push(bot(2));
    const out: SoccerEntry[] = [];
    for (let i = 0; i < size; i++) out.push(blue[i], red[i]);
    return out;
}

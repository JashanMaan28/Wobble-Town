// A casino table's shape: its middle, the felt's height and the seats round it. Tiny and free of three.js, so a game's
// def.ts (main bundle) can use it for the chairs' prompts.

import type { SeatLike } from '../../engine/character';
import type { TownScene } from '../../town/town';
import type { GameId } from '../../../shared/games';
import { GAMES } from '../../../shared/games';

export interface SeatGeo {
    i: number;
    /** where you sit (y = the seat's top) */
    x: number; y: number; z: number;
    /** which way you face sitting there (toward the table; 0 = +z) */
    yaw: number;
}

export interface TableGeo {
    g: GameId;
    /** the table's middle and the felt's height */
    cx: number; cz: number; top: number;
    /** the floor round it */
    floor: number;
    seats: readonly SeatGeo[];
}

/** a seat at angle `a` round (cx, cz) at radius r, facing the middle. a = 0 is south (+z), going round anticlockwise seen from above. */
export function seatRound(i: number, cx: number, cz: number, r: number, a: number, y: number): SeatGeo {
    const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
    return { i, x, y, z, yaw: Math.atan2(cx - x, cz - z) };
}

const likes = new Map<GameId, SeatLike[]>();

/** the seats as characters sit on them (one list per table, shared by the town's prompts, the match and its bots) */
export function seatLikes(t: TableGeo): SeatLike[] {
    let l = likes.get(t.g);
    if (!l) { l = t.seats.map((S) => ({ x: S.x, y: S.y, z: S.z, yaw: S.yaw, label: GAMES[t.g].name + ' seat', by: null })); likes.set(t.g, l); }
    return l;
}

/** where you stand after getting up: a little behind the chair */
export function standSpot(t: TableGeo, i: number): { x: number; y: number; z: number; yaw: number } {
    const S = t.seats[i]!, ox = S.x - t.cx, oz = S.z - t.cz, d = Math.hypot(ox, oz) || 1;
    return { x: S.x + ox / d * 3, y: t.floor, z: S.z + oz / d * 3, yaw: Math.atan2(ox, oz) };
}

/** someone (me, a bot, a player online) sits on seat i right now */
export function seatTaken(town: TownScene, t: TableGeo, i: number): boolean {
    const s = seatLikes(t)[i]!;
    if (s.by) return true;
    for (const r of town.remotes.list.values()) {
        const ch = r.ch;
        if (!ch.hidden && (ch.netState === 'sit' || ch.state === 'sit') && Math.abs(ch.x - s.x) < 1 && Math.abs(ch.z - s.z) < 1) return true;
    }
    return false;
}

/** the seat the town asked for (pressed E on), -1 = none: the match takes it at start */
export const WANT: Partial<Record<GameId, number>> = {};

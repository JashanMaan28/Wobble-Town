// The Bluff table's chairs as the town and the match share them: the seats themselves, the chair you picked, and which
// chairs a running match is using. Tiny: def.ts (main bundle) uses it.

import type { SeatLike } from '../../engine/character';
import type { TownScene } from '../../town/town';
import { SEATS } from './consts';

export const CAFE = {
    /** the chair you pressed E on (-1 = none: the game picks the one nearest you) */
    want: -1,
    /** a match is using this chair (a player or a bot sits there) */
    busy: [false, false, false, false],
    /** stops the passers-by view of the table (passby.ts), so a match can take the table over */
    street: null as null | (() => void),
    /** the seats themselves (not the town's benches: the town's bots don't sit on them) */
    seats: SEATS.map((S): SeatLike => ({ x: S.x, y: S.y, z: S.z, yaw: S.yaw, label: 'Bluff seat', by: null })),
};

/** nobody sits on chair i: no match uses it, and no one online is sitting there */
export function chairFree(town: TownScene, i: number): boolean {
    const s = CAFE.seats[i]!;
    if (CAFE.busy[i] || s.by) return false;
    for (const r of town.remotes.list.values()) {
        const ch = r.ch;
        if (!ch.hidden && (ch.netState === 'sit' || ch.state === 'sit') && Math.abs(ch.x - s.x) < 1 && Math.abs(ch.z - s.z) < 1) return false;
    }
    return true;
}

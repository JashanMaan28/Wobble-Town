// A player's level, worked out from their account's stats (the server keeps no level of its own).
//
//   xp    = 30 per win + 2 per minute played + 1 per KO + 10 per bed broken
//   level = 1 + floor(sqrt(xp / 40))     so level 2 at 40 xp, 3 at 160, 5 at 640, 10 at 3240
//
// Each level needs a little more than the one before, so the first few come quickly (a couple of wins) and the
// bar keeps moving for people who play a lot. Guests have no stats and no level.

export interface Level { level: number; xp: number; /** how far to the next level, 0 to 1 */ frac: number }

const STEP = 40;
const need = (level: number) => STEP * (level - 1) * (level - 1);

export function levelOf(stats: Record<string, number> | null | undefined): Level {
    const s = stats ?? {};
    const xp = Math.max(0, (s.wins ?? 0) * 30 + (s.mins ?? 0) * 2 + (s.kills ?? 0) + (s.beds ?? 0) * 10);
    const level = 1 + Math.floor(Math.sqrt(xp / STEP));
    const a = need(level), b = need(level + 1);
    return { level, xp, frac: b > a ? (xp - a) / (b - a) : 0 };
}

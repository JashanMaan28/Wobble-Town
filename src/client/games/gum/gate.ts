// Limits on what other players' messages may make my screen do.

/** "X got a SECRET pet!" from one player at most this often (ms) */
export const SHOUT_GAP = 10_000;

/** at most one message per peer every `gap` (the map keeps the last time each peer got through) */
export function rateOk(last: Map<string, number>, from: string, now: number, gap: number): boolean {
    const t = last.get(from);
    if (t !== undefined && now - t < gap) return false;
    if (t === undefined && last.size >= 64) last.clear();
    last.set(from, now);
    return true;
}

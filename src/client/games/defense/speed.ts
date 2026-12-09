// Match speed: how many times faster than real time the sim runs. 1x, 1.5x and 2x are free for everyone;
// 3x to 5x need the Wobble Defense speed pass, bought with Wobux in the shop (src/shared/shop.ts, slot 'defpass').
// Only the sim (the host, or you alone) runs the clock, so only the sim's speed counts.

/** the stops on the speed slider */
export const SPEEDS: readonly number[] = [1, 1.5, 2, 3, 4, 5];
/** the shop id of the pass that opens 3x to 5x */
export const SPEED_PASS = 'def_speed';
/** the fastest speed without the pass */
export const FREE_MAX = 2;

/** the nearest stop to v that the player may use */
export function allowedSpeed(v: number, pass: boolean): number {
    const top = pass ? SPEEDS[SPEEDS.length - 1]! : FREE_MAX;
    let best = 1;
    for (const s of SPEEDS) if (s <= top && Math.abs(s - v) < Math.abs(best - v)) best = s;
    return best;
}

export const speedLabel = (v: number): string => `${v}x`;

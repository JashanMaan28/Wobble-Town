// The silly line under a roll: a few for every tier, picked at random each time (never the same one twice in a row),
// with an extra one for a bonus roll, a Starburst, a drop or a first find. Only for show: the server never sees them.

import type { Tier } from '../../../shared/rng/auras';
import type { RollResult } from '../../../shared/rng/roll';

export const QUIPS: Record<Tier, readonly string[]> = {
    common: [
        'Truly the aura of champions.',
        'The RNG gods are on their lunch break.',
        "Well, it's an aura. Technically.",
        'Rolled it. Saw it. Forgot it.',
        'Your luck is buffering…',
        'Everyone starts somewhere. Usually right here.',
        'RNGesus left you on read.',
        'Not your roll. Maybe the next one. Maybe.',
    ],
    uncommon: [
        'Ooh, a little bit special!',
        'Slightly less common. Progress!',
        'RNGesus glanced your way. Briefly.',
        'Not bad! Tell your mom.',
        'Uncommon, like a good wifi signal.',
        'The dice gave you a little nod.',
        'Better than Fizz. Every time.',
    ],
    rare: [
        'Now we\'re rolling!',
        'Rare! Screenshot it before it leaves.',
        'RNGesus gave you a thumbs up.',
        'The odds blinked first.',
        'A real one. Frame it.',
        'Your luck just levelled up.',
        'The shrine says: nice.',
    ],
    epic: [
        'EPIC! Your mouse deserves a raise.',
        'Blessed by RNGesus (a little bit).',
        'Okay, that\'s actually sick.',
        'The shrine is impressed. It doesn\'t do that often.',
        'Somebody call the Wobble News.',
        'Certified lucky moment.',
        'The dice are telling their friends about you.',
    ],
    legendary: [
        'Blessed by RNGesus!',
        'LEGENDARY. Touch grass? Never.',
        'The whole town just felt that.',
        'Your ancestors are cheering.',
        'That one\'s going on the fridge.',
        'The odds tried to stop you. They failed.',
        'Clover farmers hate this one trick.',
    ],
    mythic: [
        'RNGesus personally signed this one.',
        'Mythic?! Somebody check the dice.',
        'Your luck has its own luck now.',
        'Legends will be told. Probably by you. Loudly.',
        'The shrine needs a moment to recover.',
        'Is this… allowed?',
        'One in a million, and it picked you.',
    ],
    celestial: [
        'The stars rearranged themselves for you.',
        'RNGesus came down from the clouds for this.',
        'Astronomers are very confused right now.',
        'You rolled so hard the sky noticed.',
        'Ten million to one. You. Yes, you.',
        'The universe owes you nothing now.',
    ],
    divine: [
        'Holy rolls! RNGesus has chosen you.',
        'The angels are filing a report.',
        'This is the luck people write songs about.',
        'The heavens opened. For a roll. Incredible.',
        'Somewhere, a four-leaf clover just fainted.',
        'You may now ascend.',
    ],
    impossible: [
        'That wasn\'t supposed to happen.',
        'The odds have left the chat.',
        'RNGesus is asking how you did that.',
        'reality.exe has stopped wobbling.',
        'Error 404: bad luck not found.',
        'Screenshot it. Nobody will believe you.',
        'The developers are checking the logs on this one.',
    ],
};

/** the extra line for something special about the roll (one at most, the best one) */
const EXTRA = {
    drop: ['…and it dropped loot! RNGesus said "and take this."', '…and a cosmetic fell out of the sky!', '…plus free drip. Check your Locker!'],
    first: ['A brand new one for your Index!', 'First time ever. Write it down!', 'New aura unlocked!'],
    star: ['Starburst-powered. Worth every Wobux.', 'The Starburst did its thing!'],
    bonus: ['The bonus roll came through!', 'Lucky number seven delivers!'],
} as const;

const lastPick = new Map<string, string>();
/** one line from a list, never the one picked from it last time */
function pick(key: string, list: readonly string[], rand: () => number): string {
    const was = lastPick.get(key);
    const pool = list.length > 1 && was ? list.filter((q) => q !== was) : list;
    const q = pool[Math.floor(rand() * pool.length) % pool.length]!;
    lastPick.set(key, q);
    return q;
}

/** the line for a roll: its tier's, and maybe an extra for what made it special */
export function quipFor(r: RollResult, tier: Tier, rand: () => number = Math.random): { line: string; extra: string | null } {
    const line = pick(tier, QUIPS[tier], rand);
    const why = r.drop ? 'drop' : r.first && tier !== 'common' ? 'first' : r.star ? 'star' : r.bonus ? 'bonus' : null;
    return { line, extra: why ? pick('x' + why, EXTRA[why], rand) : null };
}

const said = new WeakMap<RollResult, { line: string; extra: string | null }>();
/** the line for a roll, the same one every time it's asked for (the roll bar and the moment show the same line) */
export function quipOf(r: RollResult, tier: Tier): { line: string; extra: string | null } {
    let q = said.get(r);
    if (!q) { q = quipFor(r, tier); said.set(r, q); }
    return q;
}

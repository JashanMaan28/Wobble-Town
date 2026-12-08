// Small helpers the mechanic modules share.

import { hashSeed } from '../rng';
import type { Placed, State } from '../state';

/** a mechanic's event (sounds, effects and clips in the view; `act` is free-form: 'collect', 'sleep') */
export function emit(s: State, u: Placed, act: string): void {
    s.events.push({ k: 'act', uid: u.uid, owner: u.owner, act });
}

/**
 * A unit's roll in [0, 1): from the match seed, a salt, the unit and its attack count. The same on every client
 * and in the balance bot, and it doesn't move the match's own Rng (so the waves don't change with who is placed).
 */
export const roll = (s: State, u: Placed, salt: string): number => hashSeed(s.o.seed, salt, u.uid, u.attacks) / 4294967296;

/** a share as a whole percentage */
export const pct = (x: number): number => Math.round(x * 100);

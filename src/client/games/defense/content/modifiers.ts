// Every modifier in the game: challenge twists, Heat curses and the worlds' own map rules. They are all the
// same shape (core/defs ModifierDef) and fold into one Rules object (core/rules). Add one here and list it
// in CHALLENGES or CURSES to use it.

import type { ModifierDef } from '../core/defs';

const list = [
    // challenges
    { id: 'towerLimit', name: 'Tower Limit', desc: 'At most 5 units placed per player.', bonus: 0, maxPlaced: 5 },
    { id: 'skyborne', name: 'Skyborne', desc: 'Every enemy flies.', bonus: 0, allFlying: true },
    { id: 'glassGate', name: 'Glass Gate', desc: 'The gate has 1 HP; enemies have half as much.', bonus: 0, baseHp: 0.01, enemyHp: 0.5 },
    { id: 'rush', name: 'Rush', desc: 'Enemies are 40% faster.', bonus: 0, enemySpeed: 1.4 },
    { id: 'pricey', name: 'Pricey', desc: 'Everything costs 40% more.', bonus: 0, cost: 1.4 },
    { id: 'nearsighted', name: 'Nearsighted', desc: 'Every range is a quarter shorter.', bonus: 0, range: 0.75 },
    { id: 'unshaken', name: 'Unshaken', desc: 'No stuns, slows, freezes or knockbacks.', bonus: 0.3, noControl: true },
    { id: 'basics', name: 'Back to Basics', desc: 'Levels, stars, traits and mastery are off.', bonus: 0, basics: true },
    // Heat curses (unshaken above doubles as one)
    { id: 'thinWallet', name: 'Thin Wallet', desc: '20% less cash each wave.', bonus: 0.2, waveCash: 0.8 },
    { id: 'thickHides', name: 'Thick Hides', desc: 'Enemies have 25% more HP.', bonus: 0.25, enemyHp: 1.25 },
    { id: 'hurried', name: 'Hurried', desc: 'Enemies are 20% faster.', bonus: 0.2, enemySpeed: 1.2 },
    { id: 'fragileGate', name: 'Fragile Gate', desc: 'The gate has a quarter of its HP.', bonus: 0.2, baseHp: 0.25 },
    { id: 'shortArms', name: 'Short Arms', desc: 'Every range is 20% shorter.', bonus: 0.25, range: 0.8 },
    { id: 'noFarms', name: 'No Farms', desc: 'Farm units can\'t be placed.', bonus: 0.3, noFarms: true },
    { id: 'smallSquad', name: 'Small Squad', desc: 'Only the first 3 of your 6 team slots.', bonus: 0.35, slots: 3 },
    { id: 'trueBoss', name: 'True Boss', desc: 'Bosses have three times the HP.', bonus: 0.4, bossHp: 3 },
    // world rules
    { id: 'lowCeiling', name: 'Low Ceiling', desc: 'Half the hill pads are closed.', bonus: 0, hillsKept: 0.5 },
    { id: 'updraft', name: 'Updraft', desc: 'Hill units have 15% more range.', bonus: 0, hillRange: 1.15 },
] as const satisfies readonly ModifierDef[];

export const MODIFIERS: Readonly<Record<string, ModifierDef>> = Object.fromEntries(list.map((m) => [m.id, m]));

/** challenge twists, one picked per world slot each rotation */
export const CHALLENGES: readonly string[] = ['towerLimit', 'skyborne', 'glassGate', 'rush', 'pricey', 'nearsighted', 'unshaken', 'basics'];
/** Heat curses: choose up to MAX_CURSES */
export const CURSES: readonly string[] = ['thinWallet', 'thickHides', 'hurried', 'fragileGate', 'shortArms', 'noFarms', 'unshaken', 'smallSquad', 'trueBoss'];
export const MAX_CURSES = 4;

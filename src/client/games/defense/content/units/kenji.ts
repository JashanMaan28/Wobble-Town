import type { UnitDef } from '../../core/defs';

// The starter pay-off: cheap, many copies, and hits hard on anything someone else has stopped.
// Looks (art/blender/units/kenji/): a young ronin in a navy kimono holding his katana up. The blade grows with his
// reach, glows pale at level 6 (the wind slash) and violet when awakened; a red headband from level 2, a cream
// haori from level 4 (white with a moon crest when awakened). Each cut flashes a crescent in front of him.
export default {
    id: 'kenji', name: 'Kenji', title: 'Wandering Blade',
    rarity: 'rare', school: 'phys', element: 'none', terrain: 'ground', cap: 5,
    role: 'Starter damage', blurb: 'A quick blade that punishes anything stunned or frozen.',
    levels: [
        { cost: 200, damage: 14, cooldown: 1, range: 7, shape: { kind: 'single' }, payoffs: [{ kind: 'vsState', states: ['stunned', 'frozen'], bonus: 0.4 }] },
        { cost: 150, damage: 19 },
        { cost: 250, damage: 26 },
        { cost: 400, damage: 36, range: 9, note: 'Longer reach' },
        { cost: 600, damage: 48 },
        { cost: 850, damage: 63 },
        { cost: 1250, damage: 84, cooldown: 0.9, hybrid: true, note: 'Wind slash: hits flyers' },
    ],
    awaken: {
        name: 'Moonlit Edge', mat: 'petal', cost: 1800, damage: 130, cooldown: 0.85,
        payoffs: [{ kind: 'vsState', states: ['stunned', 'frozen', 'knocked'], bonus: 0.6 }],
        note: '+60% against stunned, frozen or knocked back',
    },
    look: { col: '#3b4a6b', col2: '#d9d2c0', hair: '#1d1b22', weapon: 'katana', model: 'kenji.glb' },
} satisfies UnitDef;

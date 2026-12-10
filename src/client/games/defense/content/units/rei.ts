import type { UnitDef } from '../../core/defs';

// Single-target damage that answers regeneration: her bleed stops it, and she hits bleeding enemies harder.
// Looks (art/blender/units/rei/): a masked ninja in near-black with a crimson scarf and a high ponytail, a kunai in
// reverse grip; a crimson ribbon on it at 3, a glowing shadow blade at 6. Shuriken on her belt from 2, longer scarf tails
// from 3, a shoulder guard from 4. Each throw leaves a crimson streak.
export default {
    id: 'rei', name: 'Rei', title: 'Shadow Ninja',
    rarity: 'epic', school: 'phys', element: 'shadow', terrain: 'ground', cap: 4,
    role: 'Single target', blurb: 'Bleeds her target, which stops it healing.',
    levels: [
        { cost: 350, damage: 17, cooldown: 1.1, range: 8, shape: { kind: 'single' }, applies: [{ kind: 'bleed', mult: 1.4, dur: 6 }], payoffs: [{ kind: 'vsState', states: ['bleeding'], bonus: 0.5 }] },
        { cost: 250, damage: 23 },
        { cost: 400, damage: 32 },
        { cost: 600, damage: 42, hybrid: true, range: 9, note: 'Shuriken: hits flyers' },
        { cost: 850, damage: 56 },
        { cost: 1200, damage: 74 },
        { cost: 1700, damage: 72, hits: 2, note: 'Hits twice' },
    ],
    look: { col: '#26222e', col2: '#7a2a3a', hair: '#0e0c12', weapon: 'kunai', model: 'rei.glb' },
} satisfies UnitDef;

import type { UnitDef } from '../../core/defs';

// The boss killer: a lance thrust that breaks armour for every Physical unit behind it.
// Looks (art/blender/units/ryuu/): a dragon knight in crimson lacquered armour trimmed with gold, a long lance
// levelled before him (gold with a dragon socket at 3, a glowing dragon fang at 6). A horned dragon helm from 2
// (bigger horns from 5), a crimson cape from 4. Each thrust flashes at the lance tip.
export default {
    id: 'ryuu', name: 'Ryuu', title: 'Dragon Lancer',
    rarity: 'legendary', school: 'phys', element: 'none', terrain: 'ground', cap: 3,
    role: 'Boss killer', blurb: 'Breaks armour down a line; hits bosses harder.',
    levels: [
        { cost: 600, damage: 35, cooldown: 1.6, range: 10, shape: { kind: 'line', width: 1.2 }, applies: [{ kind: 'armorBreak', amount: 0.2, dur: 8 }], payoffs: [{ kind: 'vsTrait', trait: 'boss', bonus: 0.3 }] },
        { cost: 450, damage: 48 },
        { cost: 650, damage: 66 },
        { cost: 950, damage: 88, hybrid: true, note: 'Hits flyers' },
        { cost: 1300, damage: 119, range: 11 },
        { cost: 1800, damage: 158 },
        { cost: 2500, damage: 207, applies: [{ kind: 'armorBreak', amount: 0.3, dur: 8 }], note: 'Breaks 30%' },
    ],
    look: { col: '#8a1f2a', col2: '#d9b04a', hair: '#2a2a2a', weapon: 'lance', aura: '#ffcf6a', model: 'ryuu.glb' },
} satisfies UnitDef;

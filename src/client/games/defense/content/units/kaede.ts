import type { UnitDef } from '../../core/defs';

// Bolts anywhere in her huge range: shocks a crowd for Gorou, strips shields, ignores range penalties.
// Looks (art/blender/units/kaede/): a storm sorceress with waist-length lilac hair in a purple gown with trailing
// sleeves, an upright staff topped with a storm orb (gold crescent at 3, leaping bolts at 6). A tiara from 2 (a
// lightning crown from 5), a storm cloud over her from 4. Each cast bursts into lightning at the staff.
export default {
    id: 'kaede', name: 'Kaede', title: 'Storm Empress',
    rarity: 'legendary', school: 'magic', element: 'storm', terrain: 'hill', cap: 2,
    role: 'Map-wide', blurb: 'Lightning on several enemies anywhere in range.',
    levels: [
        { cost: 700, damage: 30, cooldown: 2, range: 24, shape: { kind: 'full' }, targets: 3, applies: [{ kind: 'shock', dur: 5 }], payoffs: [{ kind: 'detonate', bonus: 0.6, arcs: 0 }] },
        { cost: 500, damage: 41 },
        { cost: 750, damage: 56 },
        { cost: 1050, damage: 59, targets: 4, note: '4 bolts' },
        { cost: 1450, damage: 81 },
        { cost: 2000, damage: 107 },
        { cost: 2800, damage: 96, targets: 6, note: '6 bolts' },
    ],
    look: { col: '#4b2a8a', col2: '#e8e0ff', hair: '#b8a8ff', weapon: 'staff', aura: '#a890ff', model: 'kaede.glb' },
} satisfies UnitDef;

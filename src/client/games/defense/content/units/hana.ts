import type { UnitDef } from '../../core/defs';

// Splash from the hills that leaves burns; the answer to Frostborn and to crowds.
// Looks (art/blender/units/hana/): a fiery mage with orange twin tails and a red robe, her staff holding a fireball in a
// cage; brass at 3, gold with a blazing ring at 6. A red mage hat from 2 (flame-tipped from 5), a cape from 4. Each cast
// bursts into flame at the staff's head.
export default {
    id: 'hana', name: 'Hana', title: 'Ember Mage',
    rarity: 'epic', school: 'magic', element: 'fire', terrain: 'hill', cap: 4,
    role: 'Splash', blurb: 'Fireballs that leave everything in the circle burning.',
    levels: [
        { cost: 400, damage: 25, cooldown: 2, range: 13, shape: { kind: 'circle', radius: 3 }, applies: [{ kind: 'burn', mult: 1.2, dur: 6 }] },
        { cost: 300, damage: 34 },
        { cost: 450, damage: 47 },
        { cost: 650, damage: 61, shape: { kind: 'circle', radius: 4 }, note: 'Bigger circle' },
        { cost: 900, damage: 81, range: 14 },
        { cost: 1250, damage: 106 },
        { cost: 1750, damage: 136, applies: [{ kind: 'burn', mult: 1.6, dur: 6 }], note: 'Burns 1.6×' },
    ],
    look: { col: '#d8432a', col2: '#ffcf6a', hair: '#ff7a3a', weapon: 'orb', model: 'hana.glb' },
} satisfies UnitDef;

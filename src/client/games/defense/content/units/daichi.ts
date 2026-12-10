import type { UnitDef } from '../../core/defs';

// The Physical support who also fights: slams knock back, his aura lifts every Physical unit nearby.
// Looks (art/blender/units/daichi/): an old giant of a king with a long white beard, a leather breastplate over a
// brown tunic, and a great stone maul hanging from his fist (iron-banded at 3, glowing runes at 6). A stone crown
// from 2, a bear-fur mantle from 4. Each slam sends a ring of dust across the ground.
export default {
    id: 'daichi', name: 'Daichi', title: 'Mountain King',
    rarity: 'legendary', school: 'phys', element: 'none', terrain: 'ground', cap: 2,
    role: 'Physical support', blurb: 'Slams knock enemies back; Physical units nearby hit harder.',
    levels: [
        { cost: 700, damage: 50, cooldown: 2.2, range: 7, shape: { kind: 'circle', radius: 3 }, applies: [{ kind: 'knockback', dist: 4, every: 2 }] },
        { cost: 500, damage: 67 },
        { cost: 750, damage: 90 },
        { cost: 1050, damage: 110, range: 9, auras: [{ kind: 'buff', school: 'phys', damage: 0.2 }], note: 'Physical units nearby +20% damage' },
        { cost: 1450, damage: 147 },
        { cost: 2000, damage: 194, auras: [{ kind: 'buff', school: 'phys', damage: 0.24 }] },
        { cost: 2800, damage: 234, applies: [{ kind: 'knockback', dist: 4, every: 2 }, { kind: 'stun', dur: 1, every: 2 }], note: 'Slams stun too' },
    ],
    look: { col: '#5a4a32', col2: '#b8b0a0', hair: '#e0e0e0', weapon: 'hammer', aura: '#d0b080', model: 'daichi.glb' },
} satisfies UnitDef;

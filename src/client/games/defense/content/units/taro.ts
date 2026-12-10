import type { UnitDef } from '../../core/defs';

// The cheapest Stun. A melee circle that also breaks up groups of splitters.
// Looks (art/blender/units/taro/): a broad fighting monk with a shaven head, an orange robe over one shoulder and
// wrapped fists. The wraps turn to iron bracers at 3 and gold at 6; prayer beads from 2; a stone mantle and gold circlet
// when awakened. Each punch bursts in front of him.
export default {
    id: 'taro', name: 'Taro', title: 'Iron Monk',
    rarity: 'rare', school: 'phys', element: 'none', terrain: 'ground', cap: 4,
    role: 'Control, splash', blurb: 'Punches a circle; every few hits stun.',
    levels: [
        { cost: 250, damage: 12, cooldown: 1.3, range: 6, shape: { kind: 'circle', radius: 2.5 }, applies: [{ kind: 'stun', dur: 1.2, every: 3 }] },
        { cost: 200, damage: 18 },
        { cost: 300, damage: 24 },
        { cost: 450, damage: 31, applies: [{ kind: 'stun', dur: 1.2, every: 2 }], note: 'Stuns every 2nd hit' },
        { cost: 650, damage: 41 },
        { cost: 900, damage: 54 },
        { cost: 1250, damage: 70, applies: [{ kind: 'stun', dur: 1.2, every: 2 }, { kind: 'knockback', dist: 4, every: 2 }], note: 'Stuns knock back too' },
    ],
    awaken: {
        name: 'Unmoving Mountain', mat: 'petal', cost: 1800, damage: 90, cooldown: 1.15, shape: { kind: 'circle', radius: 3.2 },
        applies: [{ kind: 'stun', dur: 1.6, every: 2 }, { kind: 'knockback', dist: 5, every: 2 }],
        note: 'Longer stun, bigger circle',
    },
    look: { col: '#c46b2a', col2: '#f0c878', hair: '#2b2b2b', weapon: 'fists', model: 'taro.glb' },
} satisfies UnitDef;

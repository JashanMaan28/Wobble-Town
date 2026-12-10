import type { UnitDef } from '../../core/defs';

// The cheapest Freeze in the game. Low damage; her job is to stop things for the pay-off units.
// Looks (art/blender/units/mina/): a young ice mage in a pale blue robe and fur capelet with an upright staff. The staff
// goes from wood with an ice shard to silver, crystal with a ring of snowflakes at 6, and an ice flower when awakened; a
// blue scarf from 2, a white beret from 4, an ice tiara when awakened. Each cast bursts frost off the staff's head.
export default {
    id: 'mina', name: 'Mina', title: 'Frost Apprentice',
    rarity: 'rare', school: 'magic', element: 'frost', terrain: 'ground', cap: 4,
    role: 'Control', blurb: 'Chills a group; the third Chill in a row freezes.',
    levels: [
        { cost: 250, damage: 7, cooldown: 1.6, range: 9, shape: { kind: 'circle', radius: 2.5 }, applies: [{ kind: 'chill', slow: 0.25, dur: 3, freezeAt: 3, freezeDur: 2 }] },
        { cost: 200, damage: 10 },
        { cost: 300, damage: 13 },
        { cost: 450, damage: 17, shape: { kind: 'circle', radius: 3.5 }, note: 'Bigger circle' },
        { cost: 650, damage: 22, range: 10 },
        { cost: 900, damage: 29 },
        { cost: 1250, damage: 37, applies: [{ kind: 'chill', slow: 0.3, dur: 3, freezeAt: 3, freezeDur: 3 }], note: 'Freeze lasts 3 s' },
    ],
    awaken: {
        name: 'Winter Bloom', mat: 'feather', cost: 1800, damage: 47, shape: { kind: 'circle', radius: 4.5 },
        applies: [{ kind: 'chill', slow: 0.35, dur: 3, freezeAt: 2, freezeDur: 2.5 }],
        note: 'Freezes on the 2nd Chill',
    },
    look: { col: '#a9d8f0', col2: '#f4fbff', hair: '#e8f4ff', weapon: 'staff', model: 'mina.glb' },
} satisfies UnitDef;

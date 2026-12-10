import type { UnitDef } from '../../core/defs';

// The only Rare that hits flyers: long range from the hills, and it pierces and volleys later.
// Looks (art/blender/units/aya/): a shrine maiden in white and red with long dark hair and a quiver, her bow held up
// before her. The bow grows from plain wood to lacquered red, a great bow with a glowing string at 6 and the white and gold
// Sacred Volley bow when awakened; a red ribbon from 2, gold hairpins from 4, a feathered capelet when awakened.
export default {
    id: 'aya', name: 'Aya', title: 'Shrine Archer',
    rarity: 'rare', school: 'phys', element: 'none', terrain: 'hill', cap: 4,
    role: 'Anti-air, range', blurb: 'Shoots from the hills; better against flyers.',
    levels: [
        { cost: 250, damage: 12, cooldown: 1.4, range: 15, shape: { kind: 'single' }, payoffs: [{ kind: 'vsTrait', trait: 'flying', bonus: 0.25 }] },
        { cost: 200, damage: 16 },
        { cost: 300, damage: 22, range: 16 },
        { cost: 450, damage: 28, shape: { kind: 'line', width: 1.2 }, note: 'Arrows pierce' },
        { cost: 650, damage: 37, range: 17 },
        { cost: 900, damage: 47 },
        { cost: 1300, damage: 53, shape: { kind: 'full' }, targets: 3, note: 'Volley: 3 arrows' },
    ],
    awaken: {
        name: 'Sacred Volley', mat: 'feather', cost: 1900, damage: 66, targets: 4, range: 19,
        payoffs: [{ kind: 'vsTrait', trait: 'flying', bonus: 0.5 }],
        note: '4 arrows, +50% against flyers',
    },
    look: { col: '#f2f0ea', col2: '#c8323c', hair: '#2a1a14', weapon: 'bow', model: 'aya.glb' },
} satisfies UnitDef;

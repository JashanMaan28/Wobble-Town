import type { UnitDef } from '../../core/defs';

// The Fire support: burns of her own, and every burn in her range does a third more.
// Looks (art/blender/units/akari/): a dawn celestial with knee-length golden hair in a cream and gold robe, a halo
// behind her head (rays from 3) and an upright sun scepter (ringed at 3, blazing at 6). Wings of light from 4, larger
// at 6. Each cast flares at the scepter head.
export default {
    id: 'akari', name: 'Akari', title: 'Dawn Celestial',
    rarity: 'mythic', school: 'magic', element: 'fire', terrain: 'any', cap: 1,
    role: 'Fire support', blurb: 'Every burn near her burns hotter.',
    levels: [
        { cost: 900, damage: 48, cooldown: 2, range: 12, shape: { kind: 'circle', radius: 3.5 }, applies: [{ kind: 'burn', mult: 1.4, dur: 6 }], auras: [{ kind: 'burnAmp', amount: 0.35 }] },
        { cost: 650, damage: 68 },
        { cost: 950, damage: 93 },
        { cost: 1350, damage: 122, auras: [{ kind: 'burnAmp', amount: 0.35 }, { kind: 'buff', school: 'all', speed: 0.1 }], note: 'Everything nearby attacks 10% faster' },
        { cost: 1850, damage: 161 },
        { cost: 2500, damage: 213, range: 13 },
        { cost: 3400, damage: 274, heal: 5, note: 'Gate heals 5 a wave' },
    ],
    look: { col: '#fff4d8', col2: '#ff9a3a', hair: '#ffd86a', weapon: 'halo', aura: '#ffd86a', model: 'akari.glb' },
} satisfies UnitDef;

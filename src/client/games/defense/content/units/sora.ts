import type { UnitDef } from '../../core/defs';

// Pellets in a cone from the hills: many hits, so shields melt; better still against flyers.
// Looks (art/blender/units/sora/): a young aviator with a flying cap and goggles, a blue bomber jacket and a pellet gun
// at his hip: a blunderbuss, a bigger one with a drum at 3, a twin brass sky cannon at 6. A white scarf from 2, glider
// wings on his back from 4. Each shot flashes at the muzzle.
export default {
    id: 'sora', name: 'Sora', title: 'Sky Gunner',
    rarity: 'epic', school: 'phys', element: 'none', terrain: 'hill', cap: 4,
    role: 'Anti-air, shields', blurb: 'A spread of pellets; tears through shields and flyers.',
    levels: [
        { cost: 400, damage: 8, cooldown: 1.6, range: 11, shape: { kind: 'cone', angle: 30 }, hits: 3, payoffs: [{ kind: 'vsTrait', trait: 'flying', bonus: 0.5 }] },
        { cost: 300, damage: 11 },
        { cost: 450, damage: 15 },
        { cost: 650, damage: 15, hits: 4, note: '4 pellets' },
        { cost: 900, damage: 21, range: 12 },
        { cost: 1250, damage: 28 },
        { cost: 1750, damage: 29, hits: 5, shape: { kind: 'cone', angle: 45 }, note: '5 pellets, wider spread' },
    ],
    look: { col: '#4aa0d8', col2: '#f4f4f4', hair: '#f0c040', weapon: 'cannon', model: 'sora.glb' },
} satisfies UnitDef;

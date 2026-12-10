import type { UnitDef } from '../../core/defs';

// Many hits in a line: strips shields, shocks, and sets off shocks that others left.
// Looks (art/blender/units/gorou/): a storm brawler with white static-spiked hair, a sleeveless blue gi and big
// gauntlets with yellow bolts; they grow copper coils at 3 and crackle with light at 6. A bolt headband from 2, storm-cloud
// shoulder pads from 4. Each punch bursts into yellow sparks.
export default {
    id: 'gorou', name: 'Gorou', title: 'Thunder Fist',
    rarity: 'epic', school: 'magic', element: 'storm', terrain: 'ground', cap: 3,
    role: 'Shields, chain', blurb: 'A punch down the line that shocks and detonates shocks.',
    levels: [
        { cost: 400, damage: 9, cooldown: 1.5, range: 9, shape: { kind: 'line', width: 1.4 }, hits: 2, applies: [{ kind: 'shock', dur: 5 }], payoffs: [{ kind: 'detonate', bonus: 0.8, arcs: 1 }] },
        { cost: 300, damage: 11 },
        { cost: 450, damage: 15 },
        { cost: 650, damage: 15, hits: 3, note: '3 hits' },
        { cost: 900, damage: 21, range: 10 },
        { cost: 1250, damage: 28 },
        { cost: 1750, damage: 35, payoffs: [{ kind: 'detonate', bonus: 0.8, arcs: 2 }], note: 'Detonations arc to 2' },
    ],
    look: { col: '#3a4fb0', col2: '#ffe24a', hair: '#f6f6f6', weapon: 'gauntlets', model: 'gorou.glb' },
} satisfies UnitDef;

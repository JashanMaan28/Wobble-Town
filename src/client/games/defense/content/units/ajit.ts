import type { UnitDef } from '../../core/defs';

// The dozer. One huge hip-thrust shockwave in a short cone, the same hit at every level, but he keeps falling
// asleep: after any attack there's a chance he nods off for a few seconds. Upgrades never add damage; they keep
// him awake (less often, shorter naps). The `sleep` mechanic (core/mechanics/sleep.ts) does the napping and adds
// chance × nap to each attack in his power rating, so early on he is a big hitter you can't rely on, and fully
// upgraded a reliable one. Naps are rolled from the match seed, the unit and its attack count, so co-op agrees.
// Looks: every upgrade puts him in more white (shoes, drawstrings, joggers, sleeves, hoodie, then the patka) and
// his eyes glow brighter (art/blender/units/ajit/).
export default {
    id: 'ajit', name: 'Ajit', title: 'Bus Nap Champion',
    rarity: 'epic', school: 'phys', element: 'none', terrain: 'ground', cap: 2,
    role: 'Melee burst, naps', blurb: 'A hip thrust that hits like a truck, when he is awake. Upgrades keep him up.',
    levels: [
        { cost: 650, damage: 120, cooldown: 1.2, range: 6, shape: { kind: 'cone', angle: 50 }, sleep: { chance: 0.35, dur: 7 } },
        { cost: 250, sleep: { chance: 0.29, dur: 6 }, note: 'Naps less: 29%, 6 s. White kicks' },
        { cost: 350, sleep: { chance: 0.23, dur: 5 }, note: 'Naps less: 23%, 5 s. White drawstrings' },
        { cost: 450, sleep: { chance: 0.17, dur: 4 }, note: 'Naps less: 17%, 4 s. White joggers' },
        { cost: 600, sleep: { chance: 0.12, dur: 3 }, note: 'Naps less: 12%, 3 s. White sleeves' },
        { cost: 750, sleep: { chance: 0.08, dur: 2.2 }, note: 'Naps less: 8%, 2.2 s. All-white hoodie' },
        { cost: 950, sleep: { chance: 0.05, dur: 1.5 }, note: 'Wide awake: 5%, 1.5 s. White patka' },
    ],
    look: { col: '#2b2b30', col2: '#f2efe6', hair: '#141214', weapon: 'fists', model: 'ajit.glb' },
} satisfies UnitDef;

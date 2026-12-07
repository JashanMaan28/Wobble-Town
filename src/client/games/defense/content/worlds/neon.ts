import type { WorldDef } from '../../core/defs';

// World 2. Rain and neon: two roads that merge, and Low Ceiling (half the hill pads are closed).
// Shields want many hits, armour wants single targets, fireborn wants anything but Frost and Fire.
export default {
    id: 'neon', index: 1, name: 'Neon Undercity',
    blurb: 'Rain-soaked streets where two roads become one.',
    rule: 'lowCeiling',
    map: {
        id: 'neon',
        paths: [
            [[-48, -26], [-20, -26], [-20, -4], [10, -4], [10, 8], [48, 8]],
            [[-48, 22], [-20, 22], [-20, -4], [10, -4], [10, 8], [48, 8]],
        ],
        pathHalf: 2.5,
        hills: [
            { x0: -38, z0: -16, x1: -30, z1: -8 },
            { x0: -38, z0: 6, x1: -30, z1: 14 },
            { x0: -6, z0: 4, x1: 2, z1: 12 },
            { x0: 18, z0: -14, x1: 26, z1: -6 },
            { x0: 28, z0: 14, x1: 36, z1: 20 },
            { x0: -8, z0: -20, x1: 0, z1: -12 },
        ],
        blocked: [
            { x0: -14, z0: 16, x1: 2, z1: 28 },
            { x0: 20, z0: -30, x1: 44, z1: -18 },
        ],
        bounds: { x0: -50, z0: -32, x1: 50, z1: 30 },
        spawn: [0, -24],
    },
    acts: [
        {
            id: 'neon-1', name: 'Rain Alley', waves: 15, hp: 2.81, budget: [7, 0.79], intro: 'guard',
            pool: [{ enemy: 'grunt', weight: 2 }, { enemy: 'guard', weight: 2 }, { enemy: 'biker', weight: 1, from: 4 }],
            feats: ['noLeaks', 'onlyRares', 'maxUnits:3'],
        },
        {
            id: 'neon-2', name: 'Signal Yard', waves: 17, hp: 2.14, budget: [7.5, 0.78], intro: 'mech',
            pool: [{ enemy: 'guard', weight: 2 }, { enemy: 'biker', weight: 1.5 }, { enemy: 'mech', weight: 1.5, from: 2 }],
            feats: ['noLeaks', 'noFarms', 'withUnit:sora'],
        },
        {
            id: 'neon-3', name: 'Night Market', waves: 19, hp: 2.17, budget: [8, 0.78],
            pool: [{ enemy: 'guard', weight: 2 }, { enemy: 'biker', weight: 2 }, { enemy: 'mech', weight: 1.5 }, { enemy: 'brute', weight: 1 }],
            feats: ['noLeaks', 'onlyPhys', 'skips:5'],
        },
        {
            id: 'neon-4', name: 'Furnace Line', waves: 21, hp: 2.42, budget: [8.5, 0.78], intro: 'flare',
            pool: [{ enemy: 'guard', weight: 1.5 }, { enemy: 'biker', weight: 1.5 }, { enemy: 'mech', weight: 1 }, { enemy: 'flare', weight: 2.5 }],
            feats: ['noLeaks', 'onlyMagic', 'maxPlaced:10'],
        },
        {
            id: 'neon-5', name: 'Overpass', waves: 23, hp: 2.71, budget: [9, 0.77],
            pool: [{ enemy: 'guard', weight: 1.5 }, { enemy: 'biker', weight: 1.5 }, { enemy: 'mech', weight: 1.5 }, { enemy: 'flare', weight: 1.5 }, { enemy: 'twin', weight: 1 }],
            feats: ['noLeaks', 'maxUnits:4', 'heat:2'],
        },
        {
            id: 'neon-6', name: 'Chrome Keep', waves: 25, hp: 2.26, budget: [9.5, 0.77], boss: 'shogun', intro: 'shogun',
            pool: [{ enemy: 'guard', weight: 1.5 }, { enemy: 'biker', weight: 1.5 }, { enemy: 'mech', weight: 1.5 }, { enemy: 'flare', weight: 1.5 }, { enemy: 'troll', weight: 1 }],
            feats: ['noLeaks', 'onlyRares', 'heat:3'],
        },
    ],
    infinite: {
        pool: [{ enemy: 'guard', weight: 2 }, { enemy: 'biker', weight: 2 }, { enemy: 'mech', weight: 1.5, from: 3 }, { enemy: 'flare', weight: 1.5, from: 6 }, { enemy: 'twin', weight: 1, from: 8 }],
        bosses: ['shogun', 'oni'],
    },
    material: { id: 'circuit', name: 'Neon Circuit', col: '#40e0ff' },
    look: { ground: '#2a2c3a', ground2: '#34364a', path: '#4a4a58', hill: '#5a4a6a', sky: ['#1a1030', '#40205a'], fog: '#2a1840', accent: '#ff40c0' },
    cash: { start: 900, wave: [200, 35] },
} satisfies WorldDef;

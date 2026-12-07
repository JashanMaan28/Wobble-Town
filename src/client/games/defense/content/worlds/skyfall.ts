import type { WorldDef } from '../../core/defs';

// World 3. Floating islands with two separate roads to one gate, and Updraft (Hill units +15% range).
// Flyers, frostborn and healers: hills, Fire and focus fire. The Eclipse Dragon takes to the air.
export default {
    id: 'skyfall', index: 2, name: 'Skyfall Shrine',
    blurb: 'Floating shrine islands, two roads and a wide sky.',
    rule: 'updraft',
    map: {
        id: 'skyfall',
        paths: [
            [[-48, 24], [-10, 24], [-10, 10], [20, 10], [20, 0], [48, 0]],
            [[-48, -24], [-10, -24], [-10, -10], [20, -10], [20, 0], [48, 0]],
        ],
        pathHalf: 2.5,
        hills: [
            { x0: -30, z0: -4, x1: -22, z1: 4 },
            { x0: -4, z0: -3, x1: 4, z1: 3 },
            { x0: -34, z0: 12, x1: -26, z1: 18 },
            { x0: -34, z0: -18, x1: -26, z1: -12 },
            { x0: 28, z0: 6, x1: 36, z1: 12 },
            { x0: 28, z0: -12, x1: 36, z1: -6 },
            { x0: 2, z0: 16, x1: 10, z1: 22 },
            { x0: 2, z0: -22, x1: 10, z1: -16 },
        ],
        blocked: [],
        bounds: { x0: -50, z0: -30, x1: 50, z1: 30 },
        spawn: [-42, 0],
    },
    acts: [
        {
            id: 'skyfall-1', name: 'Cloud Steps', waves: 20, hp: 2.28, budget: [10, 0.74], intro: 'kite',
            pool: [{ enemy: 'grunt', weight: 2 }, { enemy: 'kite', weight: 2 }, { enemy: 'biker', weight: 1, from: 3 }],
            feats: ['noLeaks', 'maxUnits:3', 'withUnit:aya'],
        },
        {
            id: 'skyfall-2', name: 'Frozen Gate', waves: 22, hp: 2.17, budget: [10.5, 0.74], intro: 'wisp',
            pool: [{ enemy: 'kite', weight: 1.5 }, { enemy: 'wisp', weight: 2.5, from: 1 }, { enemy: 'golem', weight: 1, from: 6 }],
            feats: ['noLeaks', 'withUnit:hana', 'noFarms'],
        },
        {
            id: 'skyfall-3', name: 'Wind Terrace', waves: 24, hp: 2.6, budget: [11, 0.74], intro: 'drone',
            pool: [{ enemy: 'kite', weight: 1.5 }, { enemy: 'wisp', weight: 1.5 }, { enemy: 'drone', weight: 2 }, { enemy: 'guard', weight: 1 }],
            feats: ['noLeaks', 'onlyPhys', 'skips:5'],
        },
        {
            id: 'skyfall-4', name: 'Hall of Monks', waves: 26, hp: 3.18, budget: [11.5, 0.74], intro: 'monk',
            pool: [{ enemy: 'kite', weight: 1 }, { enemy: 'wisp', weight: 1.5 }, { enemy: 'monk', weight: 2 }, { enemy: 'golem', weight: 1 }, { enemy: 'troll', weight: 1 }],
            feats: ['noLeaks', 'onlyMagic', 'maxPlaced:10'],
        },
        {
            id: 'skyfall-5', name: 'Sky Bridge', waves: 28, hp: 3.16, budget: [12, 0.74],
            pool: [{ enemy: 'kite', weight: 1.5 }, { enemy: 'drone', weight: 1.5 }, { enemy: 'wisp', weight: 1 }, { enemy: 'monk', weight: 1.5 }, { enemy: 'mech', weight: 1 }],
            feats: ['noLeaks', 'maxUnits:4', 'heat:3'],
        },
        {
            id: 'skyfall-6', name: 'Eclipse Peak', waves: 30, hp: 3.04, budget: [12.5, 0.74], boss: 'dragon', intro: 'dragon',
            pool: [{ enemy: 'kite', weight: 1.5 }, { enemy: 'drone', weight: 1.5 }, { enemy: 'wisp', weight: 1 }, { enemy: 'monk', weight: 1 }, { enemy: 'golem', weight: 1 }, { enemy: 'flare', weight: 1 }],
            feats: ['noLeaks', 'onlyRares', 'heat:4'],
        },
    ],
    infinite: {
        pool: [{ enemy: 'kite', weight: 2 }, { enemy: 'wisp', weight: 2 }, { enemy: 'drone', weight: 1.5, from: 3 }, { enemy: 'monk', weight: 1.5, from: 6 }, { enemy: 'golem', weight: 1, from: 8 }],
        bosses: ['dragon', 'shogun', 'oni'],
    },
    material: { id: 'feather', name: 'Sky Feather', col: '#ffe8a0' },
    look: { ground: '#b8d8a0', ground2: '#cce4b4', path: '#e8e0d0', hill: '#d8c8a8', sky: ['#bfe4ff', '#fff4e0'], fog: '#e8f4ff', accent: '#ffc040' },
    cash: { start: 1100, wave: [250, 40] },
} satisfies WorldDef;

import type { WorldDef } from '../../core/defs';

// World 1. One winding path through a cherry-blossom village. Teaches the basics: fast, tanky,
// regenerating and splitting enemies, one new kind an act, then the Oni Warlord.
export default {
    id: 'blossom', index: 0, name: 'Blossom Vale',
    blurb: 'A cherry-blossom village on one winding road.',
    map: {
        id: 'blossom',
        paths: [[[-48, -24], [-28, -24], [-28, 8], [-6, 8], [-6, -16], [16, -16], [16, 12], [48, 12]]],
        pathHalf: 2.5,
        hills: [
            { x0: -22, z0: -6, x1: -16, z1: 0 },
            { x0: 0, z0: -6, x1: 8, z1: 2 },
            { x0: 22, z0: -6, x1: 30, z1: 2 },
            { x0: -40, z0: -14, x1: -34, z1: -6 },
            { x0: -2, z0: 16, x1: 6, z1: 22 },
            { x0: 30, z0: 18, x1: 38, z1: 24 },
        ],
        blocked: [
            { x0: 24, z0: -30, x1: 40, z1: -22 },
            { x0: -46, z0: 14, x1: -36, z1: 24 },
        ],
        bounds: { x0: -50, z0: -32, x1: 50, z1: 30 },
        spawn: [0, 26],
    },
    acts: [
        {
            id: 'blossom-1', name: 'Petal Road', waves: 10, hp: 3.97, budget: [4, 0.67], intro: 'grunt',
            pool: [{ enemy: 'grunt', weight: 3 }, { enemy: 'dasher', weight: 2, from: 3 }],
            feats: ['noLeaks', 'onlyRares', 'maxUnits:2'],
        },
        {
            id: 'blossom-2', name: 'Stone Steps', waves: 12, hp: 3.84, budget: [4.5, 0.68], intro: 'brute',
            pool: [{ enemy: 'grunt', weight: 3 }, { enemy: 'dasher', weight: 2 }, { enemy: 'brute', weight: 1, from: 2 }],
            feats: ['noLeaks', 'noFarms', 'skips:3'],
        },
        {
            id: 'blossom-3', name: 'Lantern Bridge', waves: 14, hp: 4.11, budget: [5, 0.69],
            pool: [{ enemy: 'grunt', weight: 2 }, { enemy: 'dasher', weight: 2 }, { enemy: 'brute', weight: 1.5 }],
            feats: ['noLeaks', 'onlyPhys', 'maxPlaced:8'],
        },
        {
            id: 'blossom-4', name: 'Mossy Hollow', waves: 16, hp: 2.46, budget: [5.5, 0.7], intro: 'troll',
            pool: [{ enemy: 'grunt', weight: 2 }, { enemy: 'dasher', weight: 1.5 }, { enemy: 'brute', weight: 1 }, { enemy: 'troll', weight: 2 }],
            feats: ['noLeaks', 'withUnit:rei', 'maxUnits:3'],
        },
        {
            id: 'blossom-5', name: 'Twin Gate', waves: 18, hp: 2.8, budget: [6, 0.71], intro: 'twin',
            pool: [{ enemy: 'grunt', weight: 1.5 }, { enemy: 'dasher', weight: 1.5 }, { enemy: 'brute', weight: 1 }, { enemy: 'troll', weight: 1.5 }, { enemy: 'twin', weight: 2 }],
            feats: ['noLeaks', 'onlyMagic', 'heat:1'],
        },
        {
            id: 'blossom-6', name: "Oni's Hall", waves: 20, hp: 2.95, budget: [6.5, 0.71], boss: 'oni', intro: 'oni',
            pool: [{ enemy: 'grunt', weight: 1 }, { enemy: 'dasher', weight: 1.5 }, { enemy: 'brute', weight: 1.5 }, { enemy: 'troll', weight: 1.5 }, { enemy: 'twin', weight: 1.5 }],
            feats: ['noLeaks', 'onlyRares', 'heat:2'],
        },
    ],
    infinite: {
        pool: [{ enemy: 'grunt', weight: 2 }, { enemy: 'dasher', weight: 2 }, { enemy: 'brute', weight: 1.5, from: 3 }, { enemy: 'troll', weight: 1.5, from: 6 }, { enemy: 'twin', weight: 1.5, from: 8 }],
        bosses: ['oni'],
    },
    material: { id: 'petal', name: 'Blossom Petal', col: '#ffb0c8' },
    look: { ground: '#8fc46a', ground2: '#a8d47e', path: '#d8c49a', hill: '#b89a78', sky: ['#ffd8e4', '#a8d0ff'], fog: '#ffe4ee', accent: '#ff8fb0' },
    cash: { start: 700, wave: [150, 30] },
} satisfies WorldDef;

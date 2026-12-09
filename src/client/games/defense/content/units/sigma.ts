import type { UnitDef } from '../../core/defs';

// The Function Teacher. His attack is a graph: a bolt that follows y = f(x) from his hand and is turned to pass
// through its target (core/curve.ts). Every upgrade lengthens his reach and swaps in a harder function, so the
// bolt starts as a straight line and ends as a chirp that sweeps the road. Cheap early (one target, no area),
// strongest late, where the wiggles cross the road and clip a crowd.
// Looks (art/blender/units/sigma/): a big teacher with a chalk-tipped pointer and his blackboard beside him, which
// shows each level's formula. Every upgrade grows his beard; his polo goes light blue, red, black, and at the top
// it is his Boise State polo, with the shoes to match. His pointer gets longer with his range. Each shot is drawn as
// chalk dust along the graph with the formula written at its end (view/chalk.ts).
export default {
    id: 'sigma', name: 'Mr. Sigma', title: 'Function Teacher',
    rarity: 'epic', school: 'magic', element: 'none', terrain: 'ground', cap: 3,
    role: 'Ranged, graph attacks', blurb: 'His chalk bolts follow a function. Each lesson stretches his reach and bends the graph more.',
    levels: [
        { cost: 380, damage: 27, cooldown: 1.2, range: 10, shape: { kind: 'curve', fn: 'linear', width: 1.2, amp: 0 }, note: 'Linear: y = mx' },
        { cost: 260, damage: 32, range: 12, shape: { kind: 'curve', fn: 'quadratic', width: 1.3, amp: 3 }, note: 'Quadratic: the bolt curves' },
        { cost: 380, damage: 38, range: 14, shape: { kind: 'curve', fn: 'cubic', width: 1.4, amp: 3.5 }, note: 'Cubic: an S-bend' },
        { cost: 520, damage: 43, range: 16, hybrid: true, shape: { kind: 'curve', fn: 'quartic', width: 1.5, amp: 4 }, note: 'Quartic: a double bend. Hits flyers' },
        { cost: 700, damage: 48, range: 18, shape: { kind: 'curve', fn: 'sine', width: 1.6, amp: 4 }, note: 'Sine: a wave across the road' },
        { cost: 950, damage: 54, range: 20, shape: { kind: 'curve', fn: 'xsine', width: 1.7, amp: 4.5 }, note: 'x sin x: a wave that grows' },
        { cost: 1300, damage: 60, range: 23, shape: { kind: 'curve', fn: 'chirp', width: 1.8, amp: 5 }, note: 'Chirp: sin x², a sweeping spiral of chalk' },
    ],
    look: { col: '#3b5b7a', col2: '#f2efe6', hair: '#3a2a22', weapon: 'chalk', aura: '#ffffff', model: 'sigma.glb' },
} satisfies UnitDef;

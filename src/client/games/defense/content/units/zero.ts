import type { UnitDef } from '../../core/defs';

// The late carry: marks everything in its cone, and tears apart whatever the team has stopped.
// Looks (art/blender/units/zero/): a void sovereign with swept-back white hair in a long black coat trimmed with
// violet, a great scythe held upright (violet-edged at 3, glowing void at 6). Black horns from 2, a tattered cape
// from 4, void orbs circling from 5. Each reap sweeps a violet crescent in front of them.
export default {
    id: 'zero', name: 'Zero', title: 'Void Sovereign',
    rarity: 'mythic', school: 'magic', element: 'void', terrain: 'ground', cap: 1,
    role: 'Late carry', blurb: 'Void sweeps that mark; far stronger on stopped enemies.',
    levels: [
        { cost: 1000, damage: 72, cooldown: 2, range: 10, shape: { kind: 'cone', angle: 40 }, applies: [{ kind: 'voidMark', amount: 0.15, dur: 6 }], payoffs: [{ kind: 'vsState', states: ['stunned', 'frozen', 'knocked'], bonus: 0.6 }] },
        { cost: 700, damage: 100 },
        { cost: 1000, damage: 136 },
        { cost: 1400, damage: 179, hybrid: true, note: 'Hits flyers' },
        { cost: 1900, damage: 236 },
        { cost: 2600, damage: 307 },
        { cost: 3500, damage: 386, shape: { kind: 'cone', angle: 60 }, applies: [{ kind: 'voidMark', amount: 0.25, dur: 6 }], note: 'Wider sweep, marks 25%' },
    ],
    look: { col: '#121018', col2: '#8a3aff', hair: '#f0f0f0', weapon: 'scythe', aura: '#8a3aff', model: 'zero.glb' },
} satisfies UnitDef;

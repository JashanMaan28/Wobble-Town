import type { UnitDef } from '../../core/defs';

// The Magic support: no attack, an aura that grows into the biggest Magic buff in the game.
export default {
    id: 'yuki', name: 'Yuki', title: 'Spirit Caller',
    rarity: 'epic', school: 'magic', element: 'none', terrain: 'any', cap: 2, kind: 'support',
    role: 'Magic support', blurb: 'Magic units near her do more damage.',
    levels: [
        { cost: 400, damage: 0, range: 10, shape: { kind: 'single' }, auras: [{ kind: 'buff', school: 'magic', damage: 0.06 }] },
        { cost: 350, auras: [{ kind: 'buff', school: 'magic', damage: 0.09 }] },
        { cost: 500, auras: [{ kind: 'buff', school: 'magic', damage: 0.12 }] },
        { cost: 750, range: 12, auras: [{ kind: 'buff', school: 'magic', damage: 0.2 }], note: 'Magic units +20% damage' },
        { cost: 950, auras: [{ kind: 'buff', school: 'magic', damage: 0.23 }] },
        { cost: 1200, auras: [{ kind: 'buff', school: 'magic', damage: 0.26 }] },
        { cost: 1600, range: 13, auras: [{ kind: 'buff', school: 'magic', damage: 0.28, speed: 0.12 }], note: 'And 12% faster attacks' },
    ],
    look: { col: '#e9e4ff', col2: '#8a7cf0', hair: '#c8c0ff', weapon: 'fan' },
} satisfies UnitDef;

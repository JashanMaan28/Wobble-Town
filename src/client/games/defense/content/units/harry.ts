import type { UnitDef } from '../../core/defs';

// The stash farm. Harry's tree grows cash into itself every second (at least `income` a wave); nothing reaches the
// wallet until the owner harvests it, and AJ (called out on a cooldown) hits harder the fuller the tree is. So the
// cash in the tree is either spending power or damage, never both. Priced half as a farm (about 60% of Bo's income) and half as
// damage (the stash mechanic's power hook, core/mechanics/stash.ts).
const STASH = { waves: 3, scale: 0.04 };
const AJ = { cooldown: 25, duration: 10, name: 'AJ' };

export default {
    id: 'harry', name: 'AJ & Harry', title: 'Orchard Duo',
    rarity: 'epic', school: 'phys', element: 'none', terrain: 'ground', cap: 2, kind: 'stash',
    role: 'Stash farm', blurb: "Harry's tree grows cash you harvest by hand; AJ hits harder the fuller it is.",
    fruit: ['Strawberry', 'Blueberry', 'Tomato', 'Apple', 'Coconut', 'Mango', 'Dragon Fruit', 'Cacao'],
    levels: [
        { cost: 300, damage: 12, cooldown: 0.6, range: 12, shape: { kind: 'single' }, income: 50, stash: STASH, summon: AJ, note: 'AJ: a gun that grows with the stash' },
        { cost: 300, damage: 19, income: 100, note: 'Blueberries' },
        { cost: 450, damage: 27, income: 190, note: 'Tomatoes' },
        { cost: 650, damage: 37, income: 300, hybrid: true, note: 'AJ hits flyers' },
        { cost: 900, damage: 49, income: 440, note: 'Coconuts' },
        { cost: 1200, damage: 63, income: 620, note: 'Mangoes' },
        { cost: 2200, damage: 85, income: 900, note: 'Dragon fruit' },
    ],
    awaken: {
        name: 'Tiramisu & Ajolt', mat: 'petal', cost: 3500, damage: 120, income: 1300, stash: { waves: 4, scale: 0.06 },
        note: 'Cacao: the tree holds 4 waves and AJ takes 6% of it',
    },
    look: { col: '#4f9d4a', col2: '#6b4a2a', hair: '#1d1b22', weapon: 'sapling', aura: '#ff9a6b', model: 'harry.glb' },
} satisfies UnitDef;

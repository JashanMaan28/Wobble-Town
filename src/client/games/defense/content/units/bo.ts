import type { UnitDef } from '../../core/defs';

// The farm. Early upgrades pay back in about 3 waves, the last in about 6, so it only pays on long acts.
// Looks (art/blender/units/bo/): a round merchant in a mustard coat and brown apron, an abacus held out before him. A
// cap from 3 and a top hat from 6, a fatter coin pouch from 4, a gold abacus from 6, and the Golden Ledger under his arm
// (with gold trim) when awakened. A farm: no attack clip.
export default {
    id: 'bo', name: 'Bo', title: 'Market Merchant',
    rarity: 'rare', school: 'none', element: 'none', terrain: 'any', cap: 3, kind: 'farm',
    role: 'Farm', blurb: 'Earns cash at the end of every wave.',
    levels: [
        { cost: 250, damage: 0, range: 10, shape: { kind: 'single' }, income: 50 },
        { cost: 300, income: 150 },
        { cost: 450, income: 300 },
        { cost: 650, income: 480, auras: [{ kind: 'discount', amount: 0.1 }], note: 'Units nearby: upgrades 10% cheaper' },
        { cost: 900, income: 700 },
        { cost: 1200, income: 1000 },
        { cost: 2400, income: 1500, note: 'Income +50%' },
    ],
    awaken: {
        name: 'Golden Ledger', mat: 'circuit', cost: 3000, income: 2000, auras: [{ kind: 'discount', amount: 0.15 }],
        note: 'More income; upgrades nearby 15% cheaper',
    },
    look: { col: '#d8a23a', col2: '#6b3f1f', hair: '#4a3020', weapon: 'abacus', model: 'bo.glb' },
} satisfies UnitDef;

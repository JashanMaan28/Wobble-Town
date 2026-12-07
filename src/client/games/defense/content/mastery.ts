// Mastery: takedowns (killing blows and assists) by a unit raise its mastery through three tiers. Each tier
// offers a choice of two perks; the choice can be changed any time. The first tier of each unit pays gems
// once, so trying every unit is rewarded.

import type { Bonuses } from '../core/stats';

export interface PerkDef { id: string; name: string; desc: string; bonus: Partial<Bonuses> }
export interface TierDef { takedowns: number; perks: [PerkDef, PerkDef] }

export const MASTERY: readonly TierDef[] = [
    {
        takedowns: 150, perks: [
            { id: 'edge', name: 'Edge', desc: '+6% damage', bonus: { damage: 0.06 } },
            { id: 'tempo', name: 'Tempo', desc: '5% faster attacks', bonus: { speed: 0.05 } },
        ],
    },
    {
        takedowns: 600, perks: [
            { id: 'reach', name: 'Reach', desc: '+8% range', bonus: { range: 0.08 } },
            { id: 'thrift', name: 'Thrift', desc: '6% cheaper', bonus: { cost: 0.06 } },
        ],
    },
    {
        takedowns: 2000, perks: [
            { id: 'might', name: 'Might', desc: '+8% damage', bonus: { damage: 0.08 } },
            { id: 'bounty', name: 'Bounty', desc: '+10% kill cash; farms +10% income', bonus: { killCash: 0.1, income: 0.1 } },
        ],
    },
];

/** gems for reaching tier 1 with a unit, once */
export const MASTERY_GEMS = 40;

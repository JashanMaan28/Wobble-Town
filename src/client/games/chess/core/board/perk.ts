/**
 * One-use tile bonus, taken by the first piece to end a move on it (deploying onto it doesn't count).
 * Rules: docs/GAME_DESIGN.md section 7 in the CAG repo.
 */
export const Perk = {
    /** The piece's side gains PerkRules.shrineMana mana. */
    ManaShrine: 'ManaShrine',
    /** The piece regains 1 HP, up to its maximum. Consumed even if it was at full HP. */
    HealingSpring: 'HealingSpring',
    /** The piece gains 1 max HP and 1 HP, for the rest of its life. */
    Heartwood: 'Heartwood',
    /** Posts a bounty for the piece's side: its next capture pays PerkRules.bountyMana extra mana. Stacks (one cashed per capture). */
    BountyNotice: 'BountyNotice',
} as const;
export type Perk = (typeof Perk)[keyof typeof Perk];

/** In C# enum order. */
export const PERKS: readonly Perk[] = [Perk.ManaShrine, Perk.HealingSpring, Perk.Heartwood, Perk.BountyNotice];

export function isPerk(value: unknown): value is Perk {
    return typeof value === 'string' && (PERKS as readonly string[]).includes(value);
}

export const PerkRules = {
    shrineMana: 2,
    bountyMana: 2,
} as const;

import type { MovePattern } from './movePattern';

/** Static data for a piece type, loaded from data/pieces/<id>.json. See docs/PIECE_FORMAT.md in the CAG repo. */
export class PieceDefinition {
    /** Ability ids (see Ability), in trigger order. */
    readonly abilities: readonly string[];

    constructor(
        readonly id: string,
        readonly name: string,
        readonly description: string,
        readonly tier: number,
        readonly cost: number,
        readonly royal: boolean,
        readonly moves: readonly MovePattern[],
        readonly hp: number = 1,
        abilities: readonly string[] | null = null,
        /** Promotes when it reaches the far end of the stadium (the Pawn). */
        readonly promotes: boolean = false,
    ) {
        this.abilities = abilities ?? [];
    }
}

export const Tiers = {
    min: 1,
    max: 4,

    /** 1 Basic, 2 Standard, 3 Advanced, 4 Elite (docs/PIECE_FORMAT.md, Tiers). */
    name(tier: number): string {
        switch (tier) {
            case 1: return 'Basic';
            case 2: return 'Standard';
            case 3: return 'Advanced';
            case 4: return 'Elite';
            default: return `Tier ${tier}`;
        }
    },
} as const;

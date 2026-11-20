import type { Stadium } from '../board/stadium';

/**
 * Stadium + mana rules for a match. openingSpend = minimum mana each side must spend before turn 1.
 * promotionPieces = what a promoting pawn may become (null = defaultPromotions; later: from each player's own deck).
 */
export class MatchSetup {
    static readonly defaultPromotions: readonly string[] = ['rook', 'bishop', 'knight'];

    constructor(
        readonly stadium: Stadium,
        readonly startingMana: number,
        readonly openingSpend: number = 0,
        readonly promotionPieces: readonly string[] | null = null,
    ) {}

    get promotions(): readonly string[] {
        return this.promotionPieces ?? MatchSetup.defaultPromotions;
    }

    static hotseat(stadium: Stadium): MatchSetup {
        return new MatchSetup(stadium, 39, 20);
    }
}

import { describe, expect, it } from 'vitest';
import { Stadium } from './board/stadium';
import { Move } from './commands/move';
import { ArgumentError, ArgumentOutOfRangeError, InvalidOperationError, KeyNotFoundError } from './errors';
import { ManaChanged, MatchEnded, PieceCaptured, PieceMoved } from './events/matchEvents';
import { MatchState } from './rules/matchState';
import { Side } from './side';
import { B, c, classic, Library, match, matchWithMana, W } from './testData';

describe('MatchTests', () => {
    it('ClassicOpeningHasTwentyMoves', () => expect(classic().legalMoves().length).toBe(20));

    it('TurnsAlternate', () => {
        const state = classic();
        state.applyMove(new Move(c(4, 1), c(4, 3)));
        expect(state.toMove).toBe(Side.Black);
        expect(() => state.applyMove(new Move(c(3, 1), c(3, 3)))).toThrow(InvalidOperationError);
    });

    it('IllegalMoveThrowsAndChangesNothing', () => {
        const state = classic();
        expect(() => state.applyMove(new Move(c(0, 0), c(0, 5)))).toThrow(InvalidOperationError);
        expect(state.toMove).toBe(Side.White);
        expect(state.at(c(0, 0))!.definition.id).toBe('rook');
    });

    it('CaptureRemovesPieceAndEmitsEvents', () => {
        const state = match(8, 8, W('king', 0, 0), W('rook', 3, 0), B('king', 7, 7), B('knight', 3, 5));
        const events = state.applyMove(new Move(c(3, 0), c(3, 5)));

        expect(events).toHaveLength(3);
        expect(events[0]).toBeInstanceOf(PieceMoved);
        expect(events[1]).toBeInstanceOf(PieceCaptured);
        expect((events[1] as PieceCaptured).at).toEqual(c(3, 5));
        expect(events[2]).toBeInstanceOf(ManaChanged);
        expect((events[2] as ManaChanged).mana).toBe(1); // knight 3 / 2
        expect(state.pieces.length).toBe(3);
        expect(state.at(c(3, 5))!.definition.id).toBe('rook');
    });

    it('CapturingTheKingWinsAndEndsTheMatch', () => {
        const state = match(8, 8, W('king', 0, 0), W('queen', 7, 0), B('king', 7, 7));
        const events = state.applyMove(new Move(c(7, 0), c(7, 7)));

        expect(state.result!.winner).toBe(Side.White);
        expect(events[events.length - 1]).toBeInstanceOf(MatchEnded);
        expect(state.legalMoves()).toEqual([]);
        expect(() => state.applyMove(new Move(c(0, 0), c(0, 1)))).toThrow(InvalidOperationError);
    });

    it('NoLegalMovesIsADraw', () => {
        // Black's only piece is a pawn blocked by White's pawn.
        const state = match(8, 8, W('king', 0, 0), W('pawn', 5, 3), B('pawn', 5, 5));
        state.applyMove(new Move(c(5, 3), c(5, 4)));
        expect(state.result).not.toBeNull();
        expect(state.result!.winner).toBeNull();
    });

    it('PlacementsAreValidated', () => {
        expect(() => match(8, 8, W('king', 8, 0))).toThrow(ArgumentError);
        expect(() => match(8, 8, W('king', 1, 1), B('king', 1, 1))).toThrow(ArgumentError);
        expect(() => match(8, 8, W('wyvern', 1, 1))).toThrow(KeyNotFoundError);
    });

    it.each([[5, 8], [8, 19]])('StadiumSizeIsBounded(%i, %i)', (w, h) =>
        expect(() => new Stadium(w, h)).toThrow(ArgumentOutOfRangeError));
});

describe('CloneTests', () => {
    it('CloneIsIndependentAndEquivalent', () => {
        const original = matchWithMana(5, W('king', 4, 0), W('rook', 0, 0), B('king', 4, 7), B('pawn', 0, 6));
        const copy = original.clone();
        expect(copy.legalMoves()).toEqual(original.legalMoves());

        copy.applyMove(new Move(c(0, 0), c(0, 6))); // rook takes pawn in the copy only
        expect(original.at(c(0, 6))!.definition.id).toBe('pawn');
        expect(original.at(c(0, 0))!.definition.id).toBe('rook');
        expect(original.toMove).toBe(Side.White);
        expect(copy.toMove).toBe(Side.Black);
        expect(original.pieces.length).toBe(4);
        expect(original.mana(Side.White)).toBe(5);
        expect(original.at(c(0, 0))!.hasMoved).toBe(false);
    });
});

describe('DrawRuleTests', () => {
    // Kings far apart, one rook each that shuffle harmlessly.
    const shuffle = (): MatchState => match(8, 8, W('king', 0, 0), W('rook', 0, 1), B('king', 7, 7), B('rook', 7, 6));

    const cycle = (s: MatchState): void => {
        const lap = [new Move(c(0, 1), c(1, 1)), new Move(c(7, 6), c(6, 6)), new Move(c(1, 1), c(0, 1)), new Move(c(6, 6), c(7, 6))];
        for (const m of lap) if (s.result === null) s.applyMove(m);
    };

    it('ThirdOccurrenceOfAPositionIsADraw', () => {
        const s = shuffle();
        cycle(s);
        cycle(s); // 8 plies; nothing has occurred three times yet
        expect(s.result).toBeNull();
        cycle(s); // third lap: the draw lands mid-lap
    });

    it('CaptureResetsTheRepetitionCount', () => {
        const s = match(8, 8, W('king', 0, 0), W('rook', 0, 1), B('king', 7, 7), B('rook', 7, 6), B('pawn', 4, 4));
        cycle(s); cycle(s);
        s.applyMove(new Move(c(0, 1), c(0, 4)));   // quiet
        s.applyMove(new Move(c(7, 6), c(7, 5)));
        s.applyMove(new Move(c(0, 4), c(4, 4)));   // captures the pawn: history cleared
        expect(s.result).toBeNull();
    });

    it('FiftyMoveRuleEndsALongShuffle', () => {
        // A wide board so the rooks can keep making new non-repeating moves for 100 plies.
        const s = MatchState.create(new Stadium(18, 18), Library, [W('king', 0, 0), W('rook', 0, 1), B('king', 17, 17), B('rook', 17, 16)]);
        let plies = 0;
        while (s.result === null && plies < 400) {
            // walk each rook along its rank/file so no position ever repeats three times
            const a = Math.trunc(plies / 2) % 34;
            const side = s.toMove;
            const rook = s.pieces.find((p) => p.side === side && p.definition.id === 'rook')!;
            const order = (m: Move): number => (m.to.x * 31 + m.to.y * 17 + a) % 97;
            const target = s.movesFor(rook).slice().sort((x, y) => order(x) - order(y))[0]!;
            s.applyMove(target);
            plies++;
        }
        expect(s.result).not.toBeNull();
        expect(s.result!.reason).toBe('50-move rule');
    });

    it('CloneKeepsTheHistory', () => {
        const s = shuffle();
        cycle(s); cycle(s);
        const copy = s.clone();
        cycle(copy);
        expect(copy.result!.reason).toBe('repetition');
        expect(s.result).toBeNull();
    });
});

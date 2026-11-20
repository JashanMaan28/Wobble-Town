import { describe, expect, it } from 'vitest';
import { Perk } from './board/perk';
import { cpuChooseAction, cpuPlanArmy, handleCpuRequest } from './cpuTasks';
import { InvalidOperationError } from './errors';
import { PlayStarted } from './events/matchEvents';
import {
    applyCommand, commandError, openingCommand, parseCommand, parseMatchLog, replay, setupFromJson, setupToJson, startMatch,
    stadiumFromJson, stadiumToJson, type MatchCommand, type MatchLog, type MatchSetupJson,
} from './matchCommands';
import { MatchPhase } from './rules/matchPhase';
import type { MatchState } from './rules/matchState';
import { Side } from './side';
import { Library } from './testData';

// Not ported: the JSON commands and match logs Wobble Town adds for online play.

const SETUP: MatchSetupJson = { stadium: { kind: 'generated', seed: 31, extraPerks: [Perk.Heartwood] }, startingMana: 39, openingSpend: 20 };

/** Everything that decides the future of a match, for comparing two machines' states. */
function fingerprint(s: MatchState): unknown {
    return {
        phase: s.phase, toMove: s.toMove, result: s.result,
        mana: [s.mana(Side.White), s.mana(Side.Black)], bounties: [s.bounties(Side.White), s.bounties(Side.Black)],
        perks: [...s.perks].map(([c, p]) => `${c}${p}`),
        pieces: s.pieces.map((p) => [p.id, p.definition.id, p.side, p.position.x, p.position.y, p.hp, p.hpBonus, p.hasMoved, p.stone, p.risen]),
        legal: s.legalMoves().map(String),
    };
}

function opening(): MatchCommand {
    const white = cpuPlanArmy(SETUP, Side.White, 11, Library);
    const black = cpuPlanArmy(SETUP, Side.Black, 12, Library);
    return openingCommand(white.deploys, black.deploys);
}

describe('MatchCommands', () => {
    it('OpeningAppliesWhiteThenBlackAndStartsPlay', () => {
        const s = startMatch({ setup: SETUP }, Library);
        const cmd = opening();
        const events = applyCommand(s, cmd);
        expect(events.some((e) => e instanceof PlayStarted)).toBe(true);
        expect(s.phase).toBe(MatchPhase.Play);
        const whiteCount = cmd.type === 'opening' ? cmd.white.length : 0;
        expect(s.pieces.slice(0, whiteCount).every((p) => p.side === Side.White)).toBe(true);
        expect(s.pieces.slice(whiteCount).every((p) => p.side === Side.Black)).toBe(true);
    });

    it('AnArmyCommandPerSideInEitherOrderNeedsTheCanonicalOrderForIds', () => {
        const white = cpuPlanArmy(SETUP, Side.White, 11, Library);
        const black = cpuPlanArmy(SETUP, Side.Black, 12, Library);
        const a = startMatch({ setup: SETUP }, Library);
        applyCommand(a, openingCommand(white.deploys, black.deploys));
        const b = startMatch({ setup: SETUP }, Library);
        applyCommand(b, white);
        applyCommand(b, black);
        expect(fingerprint(b)).toEqual(fingerprint(a));
    });

    it('ABadArmyIsRejectedAndChangesNothing', () => {
        const s = startMatch({ setup: SETUP }, Library);
        const before = fingerprint(s);
        const noKing: MatchCommand = { type: 'army', side: Side.White, deploys: [{ pieceId: 'pawn', at: [0, 0] }] };
        expect(commandError(s, noKing)).not.toBeNull();
        expect(() => applyCommand(s, noKing)).toThrow(InvalidOperationError);
        expect(fingerprint(s)).toEqual(before);
    });

    it('MovesAreCheckedForTheSideToMove', () => {
        const s = startMatch({ setup: SETUP }, Library);
        applyCommand(s, opening());
        const move = s.legalMoves()[0]!;
        const asBlack: MatchCommand = { type: 'move', side: Side.Black, from: [move.from.x, move.from.y], to: [move.to.x, move.to.y] };
        expect(commandError(s, asBlack)).not.toBeNull();
        expect(commandError(s, { ...asBlack, side: Side.White })).toBeNull();
    });

    it('ReplayingTheLogRebuildsTheSameMatchAfterAJsonRoundTrip', () => {
        const live = startMatch({ setup: SETUP }, Library);
        const commands: MatchCommand[] = [opening()];
        applyCommand(live, commands[0]!);
        for (let ply = 0; ply < 30 && live.result === null; ply++) {
            const log: MatchLog = { setup: SETUP, commands };
            const { command } = cpuChooseAction(log, live.toMove, { budgetMs: 1e9, maxDepth: 1 }, Library);
            applyCommand(live, command);
            commands.push(command);
        }
        const wire = parseMatchLog(JSON.parse(JSON.stringify({ setup: SETUP, commands })));
        expect(wire).not.toBeNull();
        const seen: number[] = [];
        const rebuilt = replay(wire!, Library, (_e, _c, i) => seen.push(i));
        expect(fingerprint(rebuilt)).toEqual(fingerprint(live));
        expect(seen).toHaveLength(commands.length);
    });

    it('PlacedLogsSkipDeployment', () => {
        const log: MatchLog = {
            setup: { stadium: { kind: 'layout', width: 8, height: 8 }, startingMana: 3 },
            placements: [{ pieceId: 'king', side: Side.White, at: [4, 0] }, { pieceId: 'king', side: Side.Black, at: [4, 7] }],
            commands: [{ type: 'deploy', side: Side.White, pieceId: 'knight', at: [1, 0] }],
        };
        const s = replay(log, Library);
        expect(s.phase).toBe(MatchPhase.Play);
        expect(s.toMove).toBe(Side.Black);
        expect(s.mana(Side.White)).toBe(0);
    });

    it('StadiumJsonRoundTripsKeepTheLayout', () => {
        const generated = stadiumFromJson(SETUP.stadium);
        const spelled = stadiumFromJson(stadiumToJson(generated));
        expect(stadiumToJson(spelled)).toEqual(stadiumToJson(generated));
        const setup = setupFromJson(SETUP);
        expect(setupToJson(setup, SETUP.stadium).stadium).toEqual(SETUP.stadium);
    });

    it('MalformedCommandsAreRefused', () => {
        expect(parseCommand(null)).toBeNull();
        expect(parseCommand({ type: 'move', side: 'White', from: [0, 0] })).toBeNull();
        expect(parseCommand({ type: 'move', side: 'Red', from: [0, 0], to: [0, 1] })).toBeNull();
        expect(parseCommand({ type: 'deploy', side: 'White', pieceId: 5, at: [0, 0] })).toBeNull();
        expect(parseCommand({ type: 'army', side: 'White', deploys: [{ pieceId: 'king', at: [0.5, 0] }] })).toBeNull();
        expect(parseCommand({ type: 'nuke' })).toBeNull();
        expect(parseCommand({ type: 'move', side: 'White', from: [0, 0], to: [0, 1], promotion: 'rook' }))
            .toEqual({ type: 'move', side: 'White', from: [0, 0], to: [0, 1], promotion: 'rook' });
        expect(parseCommand({ type: 'ready', side: 'Black' })).toEqual({ type: 'ready', side: 'Black' });
    });
});

describe('CpuTasks', () => {
    it('AnswersArmyActionAndBadRequests', () => {
        const army = handleCpuRequest({ id: 1, kind: 'army', setup: SETUP, side: Side.Black, seed: 12 }, Library);
        expect(army).toEqual({ id: 1, kind: 'army', command: cpuPlanArmy(SETUP, Side.Black, 12, Library) });

        const log: MatchLog = { setup: SETUP, commands: [opening()] };
        const action = handleCpuRequest({ id: 2, kind: 'action', log, side: Side.White, budgetMs: 1e9, maxDepth: 2 }, Library);
        expect(action.kind).toBe('action');
        if (action.kind === 'action') {
            expect(action.depth).toBe(2);
            expect(commandError(replay(log, Library), action.command)).toBeNull();
        }

        const wrongSide = handleCpuRequest({ id: 3, kind: 'action', log, side: Side.Black }, Library);
        expect(wrongSide.kind).toBe('error');
        expect(wrongSide.id).toBe(3);
    });
});

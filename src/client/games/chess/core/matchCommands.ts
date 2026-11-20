import type { CpuAction } from './ai/cpuAction';
import { Coord } from './board/coord';
import { isPerk, type Perk } from './board/perk';
import { Stadium } from './board/stadium';
import { StadiumGenerator } from './board/stadiumGenerator';
import { Deploy } from './commands/deploy';
import { Move } from './commands/move';
import { InvalidOperationError } from './errors';
import type { MatchEvent } from './events/matchEvents';
import type { PieceLibrary } from './pieces/pieceLibrary';
import { MatchPhase } from './rules/matchPhase';
import { MatchSetup } from './rules/matchSetup';
import { MatchState } from './rules/matchState';
import { Placement } from './rules/placement';
import { isSide, Side } from './side';

// Online play: every player action as a plain JSON command, applied the same way on every machine, and a match
// rebuilt from its setup plus the commands so far (for watchers and late joiners). Not in the C# game.

/** A tile as [x, y]. */
export type CoordJson = readonly [number, number];

/** One piece of an opening army. */
export interface ArmyEntryJson {
    readonly pieceId: string;
    readonly at: CoordJson;
}

/** MatchState.applyMove. `promotion` is required on a promoting move (see MatchState.movesFor). */
export interface MoveCommand {
    readonly type: 'move';
    readonly side: Side;
    readonly from: CoordJson;
    readonly to: CoordJson;
    readonly promotion?: string | null;
}

/** MatchState.applyDeploy: during opening deployment (either side not yet ready) or as a turn in play. */
export interface DeployCommand {
    readonly type: 'deploy';
    readonly side: Side;
    readonly pieceId: string;
    readonly at: CoordJson;
}

/** MatchState.recall: opening deployment only. */
export interface RecallCommand {
    readonly type: 'recall';
    readonly side: Side;
    readonly at: CoordJson;
}

/** MatchState.ready. */
export interface ReadyCommand {
    readonly type: 'ready';
    readonly side: Side;
}

/** One side's whole opening army, deployed in order and then readied. All or nothing. */
export interface ArmyCommand {
    readonly type: 'army';
    readonly side: Side;
    readonly deploys: readonly ArmyEntryJson[];
}

/**
 * Both hidden opening armies at once: White's deployed and readied, then Black's, which starts play. Piece ids
 * follow that order, so every machine that applies it ends up with the same match. All or nothing.
 */
export interface OpeningCommand {
    readonly type: 'opening';
    readonly white: readonly ArmyEntryJson[];
    readonly black: readonly ArmyEntryJson[];
}

export type MatchCommand = MoveCommand | DeployCommand | RecallCommand | ReadyCommand | ArmyCommand | OpeningCommand;

/** A stadium from a seed (StadiumGenerator) or spelled out tile by tile. */
export type StadiumJson =
    | { readonly kind: 'generated'; readonly seed: number; readonly extraPerks?: readonly Perk[] }
    | {
        readonly kind: 'layout';
        readonly width: number;
        readonly height: number;
        readonly voids?: readonly CoordJson[];
        readonly obstacles?: readonly CoordJson[];
        readonly perks?: readonly { readonly at: CoordJson; readonly perk: Perk }[];
    };

/** MatchSetup as JSON. */
export interface MatchSetupJson {
    readonly stadium: StadiumJson;
    readonly startingMana: number;
    readonly openingSpend?: number;
    readonly promotionPieces?: readonly string[] | null;
}

export interface PlacementJson {
    readonly pieceId: string;
    readonly side: Side;
    readonly at: CoordJson;
}

/**
 * Everything needed to rebuild a match. With `placements` the match skips deployment (MatchState.createPlaced,
 * mana = setup.startingMana); without, it starts in opening deployment.
 */
export interface MatchLog {
    readonly setup: MatchSetupJson;
    readonly placements?: readonly PlacementJson[];
    readonly commands: readonly MatchCommand[];
}

export function coordFromJson(c: CoordJson): Coord {
    return new Coord(c[0], c[1]);
}

export function coordToJson(c: Coord): CoordJson {
    return [c.x, c.y];
}

export function stadiumFromJson(json: StadiumJson): Stadium {
    if (json.kind === 'generated') return StadiumGenerator.generate(json.seed, json.extraPerks ?? null);
    return new Stadium(json.width, json.height, (json.voids ?? []).map(coordFromJson), (json.obstacles ?? []).map(coordFromJson),
        (json.perks ?? []).map((p) => [coordFromJson(p.at), p.perk] as const));
}

/** Spells the stadium out tile by tile (any stadium, generated or not). */
export function stadiumToJson(stadium: Stadium): StadiumJson {
    return {
        kind: 'layout',
        width: stadium.width,
        height: stadium.height,
        voids: stadium.voids.toArray().map(coordToJson),
        obstacles: stadium.obstacles.toArray().map(coordToJson),
        perks: [...stadium.perks].map(([at, perk]) => ({ at: coordToJson(at), perk })),
    };
}

export function setupFromJson(json: MatchSetupJson): MatchSetup {
    return new MatchSetup(stadiumFromJson(json.stadium), json.startingMana, json.openingSpend ?? 0, json.promotionPieces ?? null);
}

/** `stadium` lets a caller keep the short seed form; by default the stadium is spelled out. */
export function setupToJson(setup: MatchSetup, stadium?: StadiumJson): MatchSetupJson {
    return {
        stadium: stadium ?? stadiumToJson(setup.stadium),
        startingMana: setup.startingMana,
        openingSpend: setup.openingSpend,
        promotionPieces: setup.promotionPieces,
    };
}

export function moveCommand(side: Side, move: Move): MoveCommand {
    return { type: 'move', side, from: coordToJson(move.from), to: coordToJson(move.to), promotion: move.promotion };
}

export function deployCommand(deploy: Deploy): DeployCommand {
    return { type: 'deploy', side: deploy.side, pieceId: deploy.pieceId, at: coordToJson(deploy.at) };
}

export function armyEntries(deploys: readonly Deploy[]): ArmyEntryJson[] {
    return deploys.map((d) => ({ pieceId: d.pieceId, at: coordToJson(d.at) }));
}

export function armyCommand(side: Side, deploys: readonly Deploy[]): ArmyCommand {
    return { type: 'army', side, deploys: armyEntries(deploys) };
}

export function openingCommand(white: readonly ArmyEntryJson[], black: readonly ArmyEntryJson[]): OpeningCommand {
    return { type: 'opening', white, black };
}

/** The CPU's choice as a command for `side` (the side to move). */
export function actionToCommand(action: CpuAction, side: Side): MatchCommand {
    return action.move !== null ? moveCommand(side, action.move) : deployCommand(action.deploy!);
}

export function commandToMove(cmd: MoveCommand): Move {
    return new Move(coordFromJson(cmd.from), coordFromJson(cmd.to), cmd.promotion ?? null);
}

export function commandToDeploy(cmd: DeployCommand): Deploy {
    return new Deploy(cmd.side, cmd.pieceId, coordFromJson(cmd.at));
}

/** Null if the command is legal right now, otherwise why not. Never changes the state. */
export function commandError(state: MatchState, cmd: MatchCommand): string | null {
    switch (cmd.type) {
        case 'move': {
            if (state.result !== null) return 'The match is over.';
            if (state.phase !== MatchPhase.Play) return 'Opening deployment is not finished.';
            if (cmd.side !== state.toMove) return `It is ${state.toMove}'s turn.`;
            const move = commandToMove(cmd);
            const piece = state.at(move.from);
            if (!piece) return `No piece at ${move.from}.`;
            if (piece.side !== cmd.side) return `It is ${state.toMove}'s turn.`;
            if (!state.movesFor(piece).some((m) => m.equals(move)))
                return `Illegal move ${move.from}→${move.to}` + (move.promotion === null ? '.' : ` promoting to ${move.promotion}.`);
            return null;
        }
        case 'deploy':
            return state.deployError(commandToDeploy(cmd));
        case 'recall': {
            if (state.phase !== MatchPhase.Deployment) return 'Pieces can only be recalled during opening deployment.';
            if (state.isReady(cmd.side)) return `${cmd.side} is already ready.`;
            const piece = state.at(coordFromJson(cmd.at));
            if (piece === null || piece.side !== cmd.side) return `No ${cmd.side} piece at ${coordFromJson(cmd.at)}.`;
            return null;
        }
        case 'ready':
            return state.readyError(cmd.side);
        case 'army':
        case 'opening': {
            if (state.phase !== MatchPhase.Deployment) return 'Opening deployment is over.';
            try {
                applyUnchecked(state.clone(), cmd);
                return null;
            } catch (e) {
                return e instanceof Error ? e.message : String(e);
            }
        }
    }
}

/** Validates and applies the command, returning its events. Throws InvalidOperationError (state unchanged) if it is illegal. */
export function applyCommand(state: MatchState, cmd: MatchCommand): MatchEvent[] {
    const error = commandError(state, cmd);
    if (error !== null) throw new InvalidOperationError(error);
    return applyUnchecked(state, cmd);
}

function applyUnchecked(state: MatchState, cmd: MatchCommand): MatchEvent[] {
    switch (cmd.type) {
        case 'move': return state.applyMove(commandToMove(cmd));
        case 'deploy': return state.applyDeploy(commandToDeploy(cmd));
        case 'recall': return state.recall(cmd.side, coordFromJson(cmd.at));
        case 'ready': return state.ready(cmd.side);
        case 'army': return applyArmy(state, cmd.side, cmd.deploys);
        case 'opening': return [...applyArmy(state, Side.White, cmd.white), ...applyArmy(state, Side.Black, cmd.black)];
    }
}

function applyArmy(state: MatchState, side: Side, deploys: readonly ArmyEntryJson[]): MatchEvent[] {
    const events: MatchEvent[] = [];
    for (const d of deploys) events.push(...state.applyDeploy(new Deploy(side, d.pieceId, coordFromJson(d.at))));
    events.push(...state.ready(side));
    return events;
}

/** The match as it stands before any command of the log. */
export function startMatch(log: Pick<MatchLog, 'setup' | 'placements'>, library: PieceLibrary): MatchState {
    const setup = setupFromJson(log.setup);
    if (log.placements)
        return MatchState.createPlaced(setup.stadium, library,
            log.placements.map((p) => new Placement(p.pieceId, p.side, coordFromJson(p.at))), setup.startingMana);
    return MatchState.create(setup, library);
}

/**
 * Rebuilds a match from its log: the same state on every machine. `onEvents` sees each command's events, for a
 * watcher that wants to play them back. Throws if a command in the log is illegal.
 */
export function replay(log: MatchLog, library: PieceLibrary, onEvents?: (events: MatchEvent[], cmd: MatchCommand, index: number) => void): MatchState {
    const state = startMatch(log, library);
    log.commands.forEach((cmd, i) => {
        const events = applyCommand(state, cmd);
        onEvents?.(events, cmd, i);
    });
    return state;
}

const MAX_ARMY = 400;
const MAX_ID = 64;

function coordJson(v: unknown): CoordJson | null {
    if (!Array.isArray(v) || v.length !== 2) return null;
    const [x, y] = v as unknown[];
    return isTileNumber(x) && isTileNumber(y) ? [x, y] : null;
}

function isTileNumber(v: unknown): v is number {
    return typeof v === 'number' && Number.isInteger(v) && v >= -64 && v <= 64;
}

function pieceId(v: unknown): v is string {
    return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;
}

function army(v: unknown): ArmyEntryJson[] | null {
    if (!Array.isArray(v) || v.length > MAX_ARMY) return null;
    const out: ArmyEntryJson[] = [];
    for (const e of v as unknown[]) {
        if (typeof e !== 'object' || e === null) return null;
        const r = e as Record<string, unknown>;
        const at = coordJson(r['at']);
        if (!pieceId(r['pieceId']) || !at) return null;
        out.push({ pieceId: r['pieceId'], at });
    }
    return out;
}

/** Checks the shape of a command that came over the network. Null if it is malformed (legality is commandError's job). */
export function parseCommand(value: unknown): MatchCommand | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const r = value as Record<string, unknown>;
    const side = r['side'];
    switch (r['type']) {
        case 'move': {
            const from = coordJson(r['from']), to = coordJson(r['to']);
            const promotion = r['promotion'];
            if (!isSide(side) || !from || !to) return null;
            if (promotion !== undefined && promotion !== null && !pieceId(promotion)) return null;
            return { type: 'move', side, from, to, promotion: promotion ?? null };
        }
        case 'deploy': {
            const at = coordJson(r['at']);
            if (!isSide(side) || !pieceId(r['pieceId']) || !at) return null;
            return { type: 'deploy', side, pieceId: r['pieceId'], at };
        }
        case 'recall': {
            const at = coordJson(r['at']);
            if (!isSide(side) || !at) return null;
            return { type: 'recall', side, at };
        }
        case 'ready':
            return isSide(side) ? { type: 'ready', side } : null;
        case 'army': {
            const deploys = army(r['deploys']);
            return isSide(side) && deploys ? { type: 'army', side, deploys } : null;
        }
        case 'opening': {
            const white = army(r['white']), black = army(r['black']);
            return white && black ? { type: 'opening', white, black } : null;
        }
        default:
            return null;
    }
}

/** Checks the shape of a setup that came over the network. Null if it is malformed. */
export function parseSetup(value: unknown): MatchSetupJson | null {
    if (typeof value !== 'object' || value === null) return null;
    const r = value as Record<string, unknown>;
    const st = r['stadium'] as Record<string, unknown> | null | undefined;
    if (typeof st !== 'object' || st === null) return null;
    let stadium: StadiumJson;
    if (st['kind'] === 'generated') {
        const seed = st['seed'], extra = st['extraPerks'];
        if (typeof seed !== 'number' || !Number.isSafeInteger(seed)) return null;
        if (extra !== undefined && (!Array.isArray(extra) || !extra.every(isPerk))) return null;
        stadium = { kind: 'generated', seed, extraPerks: extra as Perk[] | undefined };
    } else if (st['kind'] === 'layout') {
        const w = st['width'], h = st['height'];
        if (!isTileNumber(w) || !isTileNumber(h)) return null;
        const list = (v: unknown): CoordJson[] | null => {
            if (v === undefined) return [];
            if (!Array.isArray(v) || v.length > 400) return null;
            const out = (v as unknown[]).map(coordJson);
            return out.every((c) => c !== null) ? (out as CoordJson[]) : null;
        };
        const voids = list(st['voids']), obstacles = list(st['obstacles']);
        const perksRaw = st['perks'] ?? [];
        if (!voids || !obstacles || !Array.isArray(perksRaw)) return null;
        const perks: { at: CoordJson; perk: Perk }[] = [];
        for (const p of perksRaw as unknown[]) {
            const pr = p as Record<string, unknown> | null;
            const at = pr ? coordJson(pr['at']) : null;
            if (!pr || !at || !isPerk(pr['perk'])) return null;
            perks.push({ at, perk: pr['perk'] });
        }
        stadium = { kind: 'layout', width: w, height: h, voids, obstacles, perks };
    } else return null;
    const mana = r['startingMana'], spend = r['openingSpend'] ?? 0, promos = r['promotionPieces'] ?? null;
    if (typeof mana !== 'number' || !Number.isInteger(mana) || typeof spend !== 'number' || !Number.isInteger(spend)) return null;
    if (promos !== null && (!Array.isArray(promos) || !promos.every(pieceId))) return null;
    return { stadium, startingMana: mana, openingSpend: spend, promotionPieces: promos as string[] | null };
}

/** Checks the shape of a whole log (setup, optional placements, commands). Null if any part is malformed. */
export function parseMatchLog(value: unknown): MatchLog | null {
    if (typeof value !== 'object' || value === null) return null;
    const r = value as Record<string, unknown>;
    const setup = parseSetup(r['setup']);
    if (!setup || !Array.isArray(r['commands'])) return null;
    const commands: MatchCommand[] = [];
    for (const c of r['commands'] as unknown[]) {
        const cmd = parseCommand(c);
        if (!cmd) return null;
        commands.push(cmd);
    }
    let placements: PlacementJson[] | undefined;
    if (r['placements'] !== undefined) {
        if (!Array.isArray(r['placements'])) return null;
        placements = [];
        for (const p of r['placements'] as unknown[]) {
            const pr = p as Record<string, unknown> | null;
            const at = pr ? coordJson(pr['at']) : null;
            if (!pr || !at || !pieceId(pr['pieceId']) || !isSide(pr['side'])) return null;
            placements.push({ pieceId: pr['pieceId'], side: pr['side'], at });
        }
    }
    return { setup, placements, commands };
}

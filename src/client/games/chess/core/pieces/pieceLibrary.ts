import { Ability } from '../abilities';
import { Coord } from '../board/coord';
import { InvalidDataError, JsonError, KeyNotFoundError } from '../errors';
import { JsonReader, parseLenientJson, toInt } from '../json';
import { MOVE_MODES, MoveMode, MovePattern, SYMMETRIES, Symmetry } from './movePattern';
import { PieceDefinition, Tiers } from './pieceDefinition';

/**
 * All known piece definitions. Built from JSON text or from already-parsed objects (static imports), never from
 * files, so it runs the same in the browser, a worker and tests. Data is checked as strictly as the C# loader:
 * property names in any case, comments and trailing commas allowed, unknown properties rejected.
 */
export class PieceLibrary {
    private readonly list: readonly PieceDefinition[];

    private constructor(private readonly definitions: Map<string, PieceDefinition>) {
        this.list = [...definitions.values()];
    }

    /** Every definition, in the order they were given. */
    get all(): readonly PieceDefinition[] {
        return this.list;
    }

    /** C# TryGet: the definition, or undefined. */
    tryGet(id: string): PieceDefinition | undefined {
        return this.definitions.get(id);
    }

    get(id: string): PieceDefinition {
        const def = this.definitions.get(id);
        if (!def) throw new KeyNotFoundError(`Unknown piece '${id}'.`);
        return def;
    }

    static fromJson(jsonDocuments: Iterable<string>): PieceLibrary {
        return PieceLibrary.fromDefinitions([...jsonDocuments].map((json) => PieceLibrary.parse(json)));
    }

    /** From objects already parsed (e.g. `import pawn from '../data/pieces/pawn.json'`), checked the same way. */
    static fromObjects(objects: Iterable<unknown>): PieceLibrary {
        return PieceLibrary.fromDefinitions([...objects].map((o) => PieceLibrary.parseObject(o)));
    }

    private static fromDefinitions(defs: PieceDefinition[]): PieceLibrary {
        const definitions = new Map<string, PieceDefinition>();
        for (const def of defs) {
            if (definitions.has(def.id)) throw new InvalidDataError(`Duplicate piece id '${def.id}'.`);
            definitions.set(def.id, def);
        }
        return new PieceLibrary(definitions);
    }

    static parse(json: string): PieceDefinition {
        const value = parseLenientJson(json);
        if (value === null) throw new InvalidDataError('Piece JSON is empty.');
        return PieceLibrary.parseObject(value);
    }

    static parseObject(value: unknown): PieceDefinition {
        if (value === null || value === undefined) throw new InvalidDataError('Piece JSON is empty.');
        const r = new JsonReader(value, 'Piece', true);
        const dto = {
            id: r.string('id'),
            name: r.string('name'),
            description: r.string('description'),
            tier: r.nullableInt('tier'),
            cost: r.int('cost', 0),
            royal: r.bool('royal', false),
            promotes: r.bool('promotes', false),
            hp: r.int('hp', 1),
            moves: r.array('moves')?.map((m, i) => readMove(m, i)) ?? null,
            abilities: r.array('abilities')?.map((a) => {
                if (a !== null && typeof a !== 'string') throw new JsonError('Piece: abilities must be strings.');
                return a;
            }) ?? null,
        };
        r.done();

        if (dto.id === null || dto.id.trim() === '') throw new InvalidDataError("Piece is missing 'id'.");
        const where = `Piece '${dto.id}'`;
        if (dto.name === null || dto.name.trim() === '') throw new InvalidDataError(`${where}: missing 'name'.`);
        if (dto.tier === null) throw new InvalidDataError(`${where}: missing 'tier' (${Tiers.min}-${Tiers.max}).`);
        if (dto.tier < Tiers.min || dto.tier > Tiers.max) throw new InvalidDataError(`${where}: 'tier' must be ${Tiers.min}-${Tiers.max}.`);
        if (dto.cost < 0) throw new InvalidDataError(`${where}: 'cost' must be >= 0.`);
        if (dto.hp < 1 || dto.hp > 3) throw new InvalidDataError(`${where}: 'hp' must be 1-3.`);
        if (dto.moves === null || dto.moves.length === 0) throw new InvalidDataError(`${where}: needs at least one entry in 'moves'.`);

        const abilities = dto.abilities ?? [];
        for (const a of abilities)
            if (a === null || !Ability.exists(a)) throw new InvalidDataError(`${where}: unknown ability '${a ?? ''}'.`);

        return new PieceDefinition(dto.id, dto.name, dto.description ?? '', dto.tier, dto.cost, dto.royal,
            dto.moves.map((m, i) => toPattern(m, `${where}, moves[${i}]`)), dto.hp, abilities as string[], dto.promotes);
    }
}

interface MoveDto {
    offsets: (readonly number[] | null)[] | null;
    symmetry: Symmetry;
    mode: MoveMode;
    slide: boolean;
    range: number | null;
    firstMoveOnly: boolean;
    damage: number;
    phase: boolean;
}

function readMove(value: unknown, i: number): MoveDto {
    const r = new JsonReader(value, `Piece, moves[${i}]`, true);
    const offsets = r.array('offsets')?.map((o) => {
        if (o === null) return null;
        if (!Array.isArray(o)) throw new JsonError(`Piece, moves[${i}]: each offset must be an array of numbers.`);
        return o.map((n) => toInt(n, `Piece, moves[${i}]: offset`));
    }) ?? null;
    const dto: MoveDto = {
        offsets,
        symmetry: r.enumValue('symmetry', SYMMETRIES, Symmetry.None),
        mode: r.enumValue('mode', MOVE_MODES, MoveMode.Any),
        slide: r.bool('slide', false),
        range: r.nullableInt('range'),
        firstMoveOnly: r.bool('firstMoveOnly', false),
        damage: r.int('damage', 1),
        phase: r.bool('phase', false),
    };
    r.done();
    return dto;
}

function toPattern(dto: MoveDto, where: string): MovePattern {
    if (dto.offsets === null || dto.offsets.length === 0) throw new InvalidDataError(`${where}: needs at least one offset.`);
    const offsets = dto.offsets.map((o) => {
        if (o !== null && o.length === 2 && !(o[0] === 0 && o[1] === 0))
            return new Coord(o[0]!, o[1]!);
        throw new InvalidDataError(`${where}: each offset must be [x, y] and not [0, 0].`);
    });

    if (dto.slide && dto.range !== null) throw new InvalidDataError(`${where}: use 'slide' or 'range', not both.`);
    if (dto.range !== null && dto.range < 1) throw new InvalidDataError(`${where}: 'range' must be >= 1.`);
    if (dto.phase && (dto.mode === MoveMode.Ranged || dto.mode === MoveMode.Pull))
        throw new InvalidDataError(`${where}: 'phase' can't be used with '${dto.mode.toLowerCase()}'.`);
    if (dto.mode === MoveMode.Pull && offsets.some((o) => Math.abs(o.x) > 1 || Math.abs(o.y) > 1))
        throw new InvalidDataError(`${where}: 'pull' offsets must be single steps (each of x, y in -1..1).`);
    if (dto.damage < 1) throw new InvalidDataError(`${where}: 'damage' must be >= 1.`);

    const range = dto.slide ? MovePattern.unlimited : dto.range ?? 1;
    return new MovePattern(offsets, dto.symmetry, dto.mode, range, dto.firstMoveOnly, dto.damage, dto.phase);
}

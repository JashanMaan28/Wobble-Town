import { ArgumentError, InvalidDataError, JsonError } from '../errors';
import { JsonReader, parseLenientJson } from '../json';
import type { MatchResult } from '../rules/matchResult';
import type { Side } from '../side';
import { MedalRoad } from './medalRoad';
import { RoadStep } from './roadStep';

/**
 * How many medals a vs-CPU match is worth, and the road they lead along. Loaded from data/medals.json.
 * `loss` is the number of medals taken away (a positive number). Medals never drop below 0.
 */
export class MedalRules {
    constructor(readonly win: number, readonly loss: number, readonly draw: number, readonly road: MedalRoad) {}

    /** Medal change for `player` from a finished match (a draw has no winner). */
    change(result: MatchResult, player: Side): number {
        return result.winner === null ? this.draw : result.winner === player ? this.win : -this.loss;
    }

    after(medals: number, result: MatchResult, player: Side): number {
        return Math.max(0, medals + this.change(result, player));
    }

    /** Reads the medals file (comments and trailing commas allowed, unknown fields rejected). Throws InvalidDataError. */
    static parse(json: string): MedalRules {
        let dto;
        try {
            const value = parseLenientJson(json);
            if (value === null) throw new InvalidDataError('Medal rules JSON is empty.');
            const r = new JsonReader(value, 'Medal rules', true);
            dto = {
                win: r.nullableInt('win'),
                loss: r.nullableInt('loss'),
                draw: r.nullableInt('draw'),
                road: r.array('road')?.map((s, i) => {
                    const sr = new JsonReader(s, `Medal rules: road[${i}]`, true);
                    const step = { realm: sr.string('realm'), name: sr.string('name'), medals: sr.nullableInt('medals') };
                    sr.done();
                    return step;
                }) ?? null,
            };
            r.done();
        } catch (e) {
            if (e instanceof JsonError) throw new InvalidDataError(`Medal rules: ${e.message}`);
            throw e;
        }
        if (dto.win === null || dto.win < 0) throw new InvalidDataError("Medal rules: 'win' must be 0 or more.");
        if (dto.loss === null || dto.loss < 0) throw new InvalidDataError("Medal rules: 'loss' must be 0 or more (medals taken away).");
        if (dto.road === null || dto.road.length === 0) throw new InvalidDataError("Medal rules: missing 'road'.");
        try {
            return new MedalRules(dto.win, dto.loss, dto.draw ?? 0,
                new MedalRoad(dto.road.map((s) => new RoadStep(s.realm ?? '', s.name ?? '', s.medals ?? -1))));
        } catch (e) {
            if (e instanceof ArgumentError) throw new InvalidDataError(`Medal rules: ${e.message}`);
            throw e;
        }
    }
}

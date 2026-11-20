import { InvalidDataError, JsonError } from '../errors';
import { JsonReader, parseLenientJson } from '../json';
import type { MatchResult } from '../rules/matchResult';
import type { Side } from '../side';
import type { MedalRules } from './medalRules';

export interface PlayerProfileFields {
    readonly name: string;
    readonly medals: number;
    readonly cpuWins: number;
    readonly cpuLosses: number;
    readonly cpuDraws: number;
    /** Last mode picked on the main page: vs CPU (true) or hotseat. */
    readonly vsCpu: boolean;
    /** Realm picked on the medal road (matches are played there); used only while it's open on the road. */
    readonly realm: string;
}

/**
 * The local player's saved progress and last menu choices. Takes and returns JSON text; the client decides where it
 * lives. Lenient on load: a save file from a newer build may carry fields this one doesn't know.
 */
export class PlayerProfile implements PlayerProfileFields {
    readonly name: string;
    readonly medals: number;
    readonly cpuWins: number;
    readonly cpuLosses: number;
    readonly cpuDraws: number;
    readonly vsCpu: boolean;
    readonly realm: string;

    constructor(fields: Partial<PlayerProfileFields> = {}) {
        this.name = fields.name ?? 'Player';
        this.medals = fields.medals ?? 0;
        this.cpuWins = fields.cpuWins ?? 0;
        this.cpuLosses = fields.cpuLosses ?? 0;
        this.cpuDraws = fields.cpuDraws ?? 0;
        this.vsCpu = fields.vsCpu ?? true;
        this.realm = fields.realm ?? 'meadow';
    }

    /** C# `this with { ... }`. */
    with(changes: Partial<PlayerProfileFields>): PlayerProfile {
        return new PlayerProfile({ ...this.fields(), ...changes });
    }

    /** Records a finished match against the CPU, played as `player`. */
    afterCpuMatch(result: MatchResult, player: Side, rules: MedalRules): PlayerProfile {
        return this.with({
            medals: rules.after(this.medals, result, player),
            cpuWins: this.cpuWins + (result.winner === player ? 1 : 0),
            cpuLosses: this.cpuLosses + (result.winner !== null && result.winner !== player ? 1 : 0),
            cpuDraws: this.cpuDraws + (result.winner === null ? 1 : 0),
        });
    }

    fields(): PlayerProfileFields {
        return {
            name: this.name, medals: this.medals, cpuWins: this.cpuWins, cpuLosses: this.cpuLosses,
            cpuDraws: this.cpuDraws, vsCpu: this.vsCpu, realm: this.realm,
        };
    }

    /** Indented JSON with camelCase names, as the C# profile writes it. */
    toJson(): string {
        return JSON.stringify(this.fields(), null, 2);
    }

    /** Throws InvalidDataError if the text isn't a profile at all; fixes negative counts. */
    static parse(json: string): PlayerProfile {
        let profile: PlayerProfile;
        try {
            const value = parseLenientJson(json);
            if (value === null) throw new InvalidDataError('Profile JSON is empty.');
            const r = new JsonReader(value, 'Profile', false);
            const d = new PlayerProfile();
            profile = new PlayerProfile({
                // a null string stays null here and is fixed below, as in C#
                name: r.has('name') ? (r.string('name') ?? '') : d.name,
                medals: r.int('medals', d.medals),
                cpuWins: r.int('cpuWins', d.cpuWins),
                cpuLosses: r.int('cpuLosses', d.cpuLosses),
                cpuDraws: r.int('cpuDraws', d.cpuDraws),
                vsCpu: r.bool('vsCpu', d.vsCpu),
                realm: r.has('realm') ? (r.string('realm') ?? '') : d.realm,
            });
        } catch (e) {
            if (e instanceof JsonError) throw new InvalidDataError(`Profile is not valid JSON: ${e.message}`);
            throw e;
        }
        return profile.with({
            name: profile.name.trim() === '' ? 'Player' : profile.name,
            medals: Math.max(0, profile.medals),
            cpuWins: Math.max(0, profile.cpuWins),
            cpuLosses: Math.max(0, profile.cpuLosses),
            cpuDraws: Math.max(0, profile.cpuDraws),
            realm: profile.realm.trim() === '' ? 'meadow' : profile.realm,
        });
    }
}

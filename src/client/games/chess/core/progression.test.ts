import { describe, expect, it } from 'vitest';
import { MEDALS_JSON } from './data';
import { InvalidDataError } from './errors';
import { MedalRoad } from './progression/medalRoad';
import { MedalRules } from './progression/medalRules';
import { PlayerProfile } from './progression/playerProfile';
import { RoadStep } from './progression/roadStep';
import { MatchResult } from './rules/matchResult';
import { Side } from './side';

describe('ProgressionTests', () => {
    const rules = MedalRules.parse(MEDALS_JSON);
    const road = new MedalRoad([new RoadStep('meadow', 'Meadow', 0), new RoadStep('barrow', 'Barrow', 300), new RoadStep('forge', 'Forge', 700)]);
    const custom = (body: string): MedalRules => MedalRules.parse(body);
    const validRoad = '[{ "realm": "meadow", "name": "Meadow", "medals": 0 }]';

    it('GameDataLoads', () => {
        expect(rules.win).toBeGreaterThan(0);
        expect(rules.loss).toBeGreaterThan(0);
        expect(rules.road.steps[0]!.realm).toBe('meadow');
        expect(rules.road.steps[0]!.medals).toBe(0);
    });

    it('WinAddsLossTakesAwayDrawUsesItsOwnValue', () => {
        const r = new MedalRules(30, 15, 2, road);
        expect(r.after(100, new MatchResult(Side.White), Side.White)).toBe(130);
        expect(r.after(100, new MatchResult(Side.Black), Side.White)).toBe(85);
        expect(r.after(100, new MatchResult(null, 'threefold repetition'), Side.White)).toBe(102);
        expect(r.after(100, new MatchResult(Side.Black), Side.Black)).toBe(130); // as Black
    });

    it('MedalsNeverDropBelowZero', () => {
        const r = new MedalRules(30, 15, -5, road);
        expect(r.after(10, new MatchResult(Side.Black), Side.White)).toBe(0);
        expect(r.after(0, new MatchResult(null), Side.White)).toBe(0);
    });

    it('ParseRejectsTyposAndBadNumbers', () => {
        expect(() => custom(`{ "win": 30, "loss": 15, "wins": 1, "road": ${validRoad} }`)).toThrow(InvalidDataError);
        expect(() => custom(`{ "win": -1, "loss": 15, "road": ${validRoad} }`)).toThrow(InvalidDataError);
        expect(() => custom(`{ "win": 30, "loss": -15, "road": ${validRoad} }`)).toThrow(InvalidDataError);
        expect(() => custom('{ "win": 30, "loss": 15 }')).toThrow(InvalidDataError);
        expect(() => custom('{ "win": 30, "loss": 15, "road": [{ "realm": "meadow", "name": "Meadow", "medals": 50 }] }')).toThrow(InvalidDataError);
        expect(() => custom(`
            { "win": 30, "loss": 15, "road": [
              { "realm": "meadow", "name": "Meadow", "medals": 0 },
              { "realm": "forge", "name": "Forge", "medals": 0 } ] }
            `)).toThrow(InvalidDataError);
        expect(() => custom(`
            { "win": 30, "loss": 15, "road": [
              { "realm": "meadow", "name": "Meadow", "medals": 0 },
              { "realm": "meadow", "name": "Again", "medals": 10 } ] }
            `)).toThrow(InvalidDataError);
        expect(() => custom('{ "win": 30, "loss": 15, "road": [{ "realm": "meadow", "medals": 0 }] }')).toThrow(InvalidDataError);
    });

    it.each([[0, 0], [299, 0], [300, 1], [699, 1], [700, 2], [99999, 2]])('StepIndexIsTheFurthestThresholdReached(%i, %i)', (medals, expected) =>
        expect(road.stepIndex(medals)).toBe(expected));

    it('ProgressAndPositionMeasureTheWayToTheNextRealm', () => {
        expect(road.progress(150)).toBeCloseTo(0.5, 6);
        expect(road.position(150)).toBeCloseTo(0.5, 6);
        expect(road.position(400)).toBeCloseTo(1.25, 6); // a quarter of the way from 300 to 700
        expect(road.next(0)!.realm).toBe('barrow');
        expect(road.next(700)).toBeNull();
        expect(road.progress(5000)).toBe(1);
        expect(road.position(5000)).toBe(2);      // clamped to the last realm
        expect(road.isOpen(1, 300)).toBe(true);
        expect(road.isOpen(2, 699)).toBe(false);
    });

    it('ProfileRecordsCpuMatches', () => {
        const r = new MedalRules(30, 15, 0, road);
        const p = new PlayerProfile()
            .afterCpuMatch(new MatchResult(Side.White), Side.White, r)
            .afterCpuMatch(new MatchResult(Side.White), Side.White, r)
            .afterCpuMatch(new MatchResult(Side.Black), Side.White, r)
            .afterCpuMatch(new MatchResult(null, '50-move rule'), Side.White, r);
        expect(p.medals).toBe(45);
        expect([p.cpuWins, p.cpuLosses, p.cpuDraws]).toEqual([2, 1, 1]);
    });

    it('ProfileRoundTripsThroughJson', () => {
        const p = new PlayerProfile({ name: 'Ajax', medals: 412, cpuWins: 20, cpuLosses: 9, cpuDraws: 1, vsCpu: false, realm: 'gallows' });
        expect(PlayerProfile.parse(p.toJson())).toEqual(p);
    });

    it('ProfileLoadIsLenientButFixesNonsense', () => {
        // "stadium": an old save from before matches were always generated; "realm": "" is nonsense.
        const p = PlayerProfile.parse('{ "medals": -40, "cpuWins": 3, "futureField": { "x": 1 }, "stadium": "classic", "realm": "" }');
        expect(p.medals).toBe(0);
        expect(p.cpuWins).toBe(3);
        expect(p.realm).toBe('meadow');
        expect(p.name).toBe('Player');
        expect(() => PlayerProfile.parse('{ not json')).toThrow(InvalidDataError);
        expect(() => PlayerProfile.parse('null')).toThrow(InvalidDataError);
    });
});

import { ArgumentError } from '../errors';
import type { RoadStep } from './roadStep';

/**
 * The medal road: realms in order, each opened at a medal threshold. The first step is always open (0 medals) and
 * thresholds strictly increase. Pure lookups; the client draws it (docs/GAME_DESIGN.md section 8 in the CAG repo).
 */
export class MedalRoad {
    readonly steps: readonly RoadStep[];

    constructor(steps: Iterable<RoadStep>) {
        const list = [...steps];
        this.steps = list;
        if (list.length === 0) throw new ArgumentError('The medal road needs at least one step.');
        if (list[0]!.medals !== 0) throw new ArgumentError(`The first road step ('${list[0]!.realm}') must open at 0 medals.`);
        for (let i = 0; i < list.length; i++) {
            const step = list[i]!;
            if (step.realm.trim() === '') throw new ArgumentError(`Road step ${i} is missing 'realm'.`);
            if (step.name.trim() === '') throw new ArgumentError(`Road step '${step.realm}' is missing 'name'.`);
            if (i > 0 && step.medals <= list[i - 1]!.medals)
                throw new ArgumentError(`Road step '${step.realm}' (${step.medals}) must need more medals than '${list[i - 1]!.realm}' (${list[i - 1]!.medals}).`);
        }
        if (new Set(list.map((s) => s.realm)).size !== list.length) throw new ArgumentError('Each realm may appear on the road only once.');
    }

    /** Index of the furthest step the player has reached. */
    stepIndex(medals: number): number {
        let index = 0;
        for (let i = 1; i < this.steps.length && this.steps[i]!.medals <= medals; i++) index = i;
        return index;
    }

    current(medals: number): RoadStep {
        return this.steps[this.stepIndex(medals)]!;
    }

    /** The next step still to reach, or null at the end of the road. */
    next(medals: number): RoadStep | null {
        const i = this.stepIndex(medals) + 1;
        return i < this.steps.length ? this.steps[i]! : null;
    }

    /** How far the player is from the current step to the next, 0..1 (1 at the end of the road). */
    progress(medals: number): number {
        const next = this.next(medals);
        if (next === null) return 1;
        const from = this.current(medals).medals;
        return Math.min(1, Math.max(0, (medals - from) / (next.medals - from)));
    }

    /** Where the player stands on the road in steps: 1.5 = halfway from the second realm to the third. */
    position(medals: number): number {
        return this.next(medals) === null ? this.steps.length - 1 : this.stepIndex(medals) + this.progress(medals);
    }

    isOpen(stepIndex: number, medals: number): boolean {
        return this.steps[stepIndex]!.medals <= medals;
    }
}

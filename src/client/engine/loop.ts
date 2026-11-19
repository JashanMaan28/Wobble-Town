// The fixed-step clock: the simulation always moves in 1/60 s steps, whatever the screen's frame rate.

import { MAX_STEPS, STEP_DT } from './constants';

export class FixedStep {
    /** leftover time not yet simulated, in seconds */
    acc = 0;
    /** the fraction of a step the leftover is, for drawing between the last two steps */
    alpha = 0;

    constructor(readonly step = STEP_DT, readonly maxSteps = MAX_STEPS, readonly maxFrame = 0.1) {}

    /** add one frame's time; returns how many steps to run now */
    advance(frameDt: number): number {
        this.acc += Math.min(this.maxFrame, Math.max(0, frameDt));
        let n = Math.floor(this.acc / this.step + 1e-9);
        if (n > this.maxSteps) { n = this.maxSteps; this.acc = 0; }   // too far behind: drop the rest instead of spiralling
        else this.acc -= n * this.step;
        if (this.acc < 0) this.acc = 0;
        this.alpha = this.acc / this.step;
        return n;
    }

    reset(): void { this.acc = 0; this.alpha = 0; }
}

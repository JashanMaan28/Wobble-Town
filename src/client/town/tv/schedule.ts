// How often the TV's picture and graphics are redrawn and how big they are on each quality tier (bigger up close).
// No three.js and no DOM, so it can be tested. Used by the drawing side (./runtime), not the main bundle.

import type { QualityTier } from '../../state/settings';

/** something to do every `period` seconds, at most once a frame, without drifting or catching up in bursts */
export class Every {
    private t = 0;
    constructor(public period: number) {}
    due(dt: number): boolean {
        this.t -= dt;
        if (this.t > 0) return false;
        // late by more than a period (a slow frame, or just woken up): start again from now
        this.t = this.t < -this.period ? this.period : this.t + this.period;
        return true;
    }
    /** due on the next call */
    now(): void { this.t = 0; }
}

/** how big the pictures are and how often they're redrawn, per quality tier (up close: bigger) */
export interface ScreenSpec {
    /** the channel's picture (render target or canvas) */
    w: number; h: number;
    /** the broadcast graphics on top */
    ow: number; oh: number;
    /** multisampling of the studios' render target */
    samples: number;
    /** redraws of the picture and of the graphics a second */
    fps: number; ofps: number;
}

export function screenSpec(tier: QualityTier, zoom: boolean): ScreenSpec {
    if (tier === 'low') return zoom ? { w: 768, h: 432, ow: 768, oh: 432, samples: 0, fps: 20, ofps: 8 } : { w: 384, h: 216, ow: 512, oh: 288, samples: 0, fps: 15, ofps: 6 };
    if (tier === 'medium') return zoom ? { w: 1024, h: 576, ow: 1024, oh: 576, samples: 2, fps: 24, ofps: 10 } : { w: 512, h: 288, ow: 768, oh: 432, samples: 2, fps: 24, ofps: 10 };
    return zoom ? { w: 1280, h: 720, ow: 1024, oh: 576, samples: 2, fps: 30, ofps: 10 } : { w: 768, h: 432, ow: 1024, oh: 576, samples: 2, fps: 24, ofps: 10 };
}

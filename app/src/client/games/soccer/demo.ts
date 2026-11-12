// A Wobbly Soccer match that plays itself: bots against bots, forever, with no input, no network and no sound.
// For a TV in the town (or a menu backdrop): step it at 60 Hz and draw it onto any canvas.
//
//   const demo = createDemo({ size: 2, arena: 'sunset' });
//   setInterval(() => demo.step(), 1000 / 60);                       // or from a fixed-step loop
//   demo.draw(ctx, { w: canvas.width, h: canvas.height });          // in requestAnimationFrame

import type { Json } from '../../../shared/protocol';
import { drawSoccer, type SoccerView, type StageRect } from './draw';
import { applyEvent, stepFx, type FxOpts } from './fx';
import type { ModeId } from './info';
import { normCfg, type Diff, type SoccerCfg } from './rules';
import { botRoster, createSim, stepSim, type SoccerState } from './sim';

export interface DemoOptions {
    /** players a side (default 1) */
    size?: 1 | 2;
    mode?: ModeId;
    target?: number;
    field?: 'standard' | 'long';
    diff?: Diff;
    arena?: string;
    ball?: string;
    seed?: number;
    /** steps the full-time picture stays before the next match (default 240: 4 s) */
    pause?: number;
    /** sounds, names (default silent, "Blue Team" / "Red Team") */
    fx?: FxOpts;
}

export interface SoccerDemo {
    /** the match now (read it for the score: state.score, state.phase) */
    readonly state: SoccerState;
    readonly cfg: SoccerCfg;
    /** matches finished so far */
    readonly matches: number;
    /** one 60 Hz step */
    step(): void;
    /** draw it into the area { w, h } of `ctx` (see SoccerView: dpr, x, y, labels) */
    draw(ctx: CanvasRenderingContext2D, view: SoccerView): StageRect;
    /** a fresh match */
    reset(): void;
}

export function createDemo(o: DemoOptions = {}): SoccerDemo {
    const cfg = normCfg({ mode: o.mode ?? 'classic', target: o.target ?? 5, field: o.field ?? 'standard', size: o.size ?? 1, diff: o.diff ?? 'normal', arena: o.arena ?? 'night', ball: o.ball ?? 'classic' } as Record<string, Json>);
    let seed = (o.seed ?? 7) | 0, wait = 0, matches = 0;
    const fresh = () => createSim(cfg, botRoster(cfg.size, cfg.diff), seed++);
    let s = fresh();
    const fxo: FxOpts = o.fx ?? {};
    return {
        get state() { return s; },
        cfg,
        get matches() { return matches; },
        step() {
            if (s.phase === 'over') {
                stepFx(s, fxo);
                if (++wait >= (o.pause ?? 240)) { wait = 0; s = fresh(); }
                return;
            }
            stepSim(s);
            for (const e of s.ev.splice(0)) { applyEvent(s, e, fxo); if (e.k === 'over') matches++; }
            stepFx(s, fxo);
        },
        draw(ctx, view) { return drawSoccer(ctx, s, { labels: s.players.map(() => 'CPU'), showLabels: false, ...view }); },
        reset() { wait = 0; s = fresh(); },
    };
}

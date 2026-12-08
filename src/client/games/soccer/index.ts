// Wobbly Soccer's code chunk: the roster, the match and its HUD. Also, for use outside a match (a TV in the town):
// createDemo() plays bots against bots forever, and drawSoccer() draws any match onto any 2D canvas.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { SoccerMatch } from './match';
import { buildRoster as soccerRoster } from './rules';

export { createDemo, type DemoOptions, type SoccerDemo } from './demo';
export { drawSoccer, stageRect, type SoccerView, type StageRect } from './draw';

type Wt = { __soccer: SoccerMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => soccerRoster(a),
    create(ctx) {
        const m = new SoccerMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as Wt).__soccer = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as Wt; if (w.__soccer === m) w.__soccer = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

// Wobble Beds' code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { bedsCheats } from './cheats';
import { Hud } from './hud';
import { buildRoster as bedsRoster } from './roster';
import { BedsMatch } from './scene';

type W = { __beds: BedsMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => bedsRoster(a),
    create(ctx) {
        const m = new BedsMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__beds = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => bedsCheats(m),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__beds === m) w.__beds = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

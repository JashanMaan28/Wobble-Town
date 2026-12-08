// Paint & Seek's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { camoCheats } from './cheats';
import { Hud } from './hud';
import { CamoMatch } from './match';
import { buildRoster as camoRoster } from './rules';

type W = { __camo: CamoMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => camoRoster(a),
    create(ctx) {
        const m = new CamoMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__camo = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => camoCheats(m),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__camo === m) w.__camo = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

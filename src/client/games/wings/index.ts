// Wobble Wings' code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { WingsMatch } from './match';
import { buildWingsRoster } from './roster';

const mod: MinigameModule = {
    buildRoster: (a) => buildWingsRoster(a),
    create(ctx) {
        const m = new WingsMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as { __wings: WingsMatch | null }).__wings = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as { __wings: WingsMatch | null }; if (w.__wings === m) w.__wings = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

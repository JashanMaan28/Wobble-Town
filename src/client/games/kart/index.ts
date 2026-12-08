// Wobble Kart's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { KartMatch } from './match';
import { buildKartRoster } from './roster';

const mod: MinigameModule = {
    buildRoster: (a) => buildKartRoster(a),
    create(ctx) {
        const m = new KartMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as { __kart: KartMatch | null }).__kart = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as { __kart: KartMatch | null }; if (w.__kart === m) w.__kart = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

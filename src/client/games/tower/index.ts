// Wobble Tower's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { TowerMatch } from './match';
import { buildTowerRoster } from './roster';

const mod: MinigameModule = {
    buildRoster: (a) => buildTowerRoster(a),
    create(ctx) {
        const m = new TowerMatch(ctx);
        if (import.meta.env.DEV) (window as unknown as { __tower: TowerMatch | null }).__tower = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as { __tower: TowerMatch | null }; if (w.__tower === m) w.__tower = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

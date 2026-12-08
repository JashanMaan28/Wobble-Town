// Wobble Bluff's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { CardsMatch } from './match';
import { buildRoster as cardsRoster } from './roster';

type W = { __cards: CardsMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => cardsRoster(a),
    create(ctx) {
        const m = new CardsMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__cards = m;
        return {
            scene: null,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__cards === m) w.__cards = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

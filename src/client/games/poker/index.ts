// Wobble Hold'em's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { PokerMatch } from './match';
import { buildRoster as pokerRoster } from './roster';

type W = { __poker: PokerMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => pokerRoster(a),
    create(ctx) {
        const m = new PokerMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__poker = m;
        return {
            scene: null,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__poker === m) w.__poker = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

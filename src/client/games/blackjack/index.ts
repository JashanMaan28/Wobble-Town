// Wobble Blackjack's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { BlackjackMatch } from './match';

type W = { __blackjack: BlackjackMatch | null };

const mod: MinigameModule = {
    // the humans in the lobby; the sim seats whoever says hello and brings its own bots (cfg.bots)
    buildRoster: ({ players }) => players.map((p) => ({ id: p.id, name: p.name, bot: false })),
    create(ctx) {
        const m = new BlackjackMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__blackjack = m;
        return {
            scene: null,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__blackjack === m) w.__blackjack = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

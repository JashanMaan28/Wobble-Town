// Wobble Chess's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { ChessMatch } from './match';
import { buildRoster as chessRoster } from './roster';
import { resetChessHud } from './store';

type W = { __chess: ChessMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => chessRoster(a),
    create(ctx) {
        const m = new ChessMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__chess = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                resetChessHud();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__chess === m) w.__chess = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

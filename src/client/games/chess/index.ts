// Wobble Chess's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { ChessGame } from './match';
import { buildRoster as chessRoster } from './roster';
import { resetChessHud } from './store';

type W = { __chess: ChessGame | null };

const mod: MinigameModule = {
    buildRoster: (a) => chessRoster(a),
    create(ctx) {
        const g = new ChessGame(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__chess = g;
        return {
            scene: g,
            start: () => g.start(),
            onPeerLeft: (id) => g.onPeerLeft(id),
            onSimChange: () => g.onSimChange(),
            onWatcher: (id) => g.onWatcher(id),
            cheats: () => g.cheats(),
            dispose: () => {
                g.dispose();
                resetChessHud();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__chess === g) w.__chess = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

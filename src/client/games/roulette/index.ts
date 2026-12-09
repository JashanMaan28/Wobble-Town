// Wobble Roulette's code chunk: the roster, the match and its HUD.
import type { MinigameModule, RosterEntry } from '../types';
import { Hud } from './hud';
import { RouletteMatch } from './match';

type W = { __roulette: RouletteMatch | null };

const mod: MinigameModule = {
    // the people in the lobby; the sim seats whoever says hello (people drop in and out), so the order doesn't matter
    buildRoster: ({ players }) => players.map((p): RosterEntry => ({ id: p.id, name: p.name, bot: false })),
    create(ctx) {
        const m = new RouletteMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__roulette = m;
        return {
            scene: null,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__roulette === m) w.__roulette = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

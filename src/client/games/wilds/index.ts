// Wobble Wilds' code chunk: the roster, the match and its HUD.
import type { MinigameModule, RosterEntry } from '../types';
import { Hud } from './hud';
import { WildsMatch } from './match';

type W = { __wilds: WildsMatch | null };

const mod: MinigameModule = {
    // everyone who's in the lobby; no bots in the wilds
    buildRoster: (a) => a.players.map((p): RosterEntry => ({ id: p.id, name: p.name, bot: false, pick: p.pick, av: p.av as unknown as RosterEntry['av'] })),
    create(ctx) {
        const m = new WildsMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__wilds = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__wilds === m) w.__wilds = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

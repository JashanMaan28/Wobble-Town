// Wobble Defense's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { DefenseMatch } from './match';

const mod: MinigameModule = {
    // everyone who is there plays; nobody is a bot
    buildRoster: ({ players }) => players.map((p) => ({ id: p.id, name: p.name, bot: false, pick: p.pick })),
    create(ctx) {
        const m = new DefenseMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as { __defense: DefenseMatch | null }).__defense = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as { __defense: DefenseMatch | null }; if (w.__defense === m) w.__defense = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

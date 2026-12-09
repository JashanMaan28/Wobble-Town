// Wobble Gum's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { GumMatch } from './match';

const mod: MinigameModule = {
    // everyone who is there plays; nobody is a bot
    buildRoster: ({ players }) => players.map((p) => ({ id: p.id, name: p.name, bot: false, pick: p.pick })),
    create(ctx) {
        const m = new GumMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as { __gum: GumMatch | null }).__gum = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            cheats: () => m.cheats(),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as { __gum: GumMatch | null }; if (w.__gum === m) w.__gum = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

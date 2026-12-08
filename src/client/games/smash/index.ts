// Wobbly Smash's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { SmashMatch } from './match';
import { buildRoster as smashRoster } from './rules';
import { smashCheats } from './cheats';

type W = { __smash: SmashMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => smashRoster(a),
    create(ctx) {
        const m = new SmashMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__smash = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => ctx.watching ? [] : smashCheats(m.game, ctx.isSim()),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__smash === m) w.__smash = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

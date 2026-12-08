// Wobble Strike's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { strikeCheats } from './cheats';
import { buildRoster as strikeRoster } from './rules';
import { StrikeMatch } from './scene';

type W = { __strike: StrikeMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => strikeRoster(a),
    create(ctx) {
        const m = new StrikeMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__strike = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => ctx.watching ? [] : strikeCheats(m.sim, ctx.isSim()),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__strike === m) w.__strike = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

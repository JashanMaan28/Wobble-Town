// Wobble Brawl's code chunk: the roster, the match and its HUD.
import type { MinigameModule } from '../types';
import { Hud } from './hud';
import { brawlCheats } from './cheats';
import { buildRoster as brawlRoster } from './rules';
import { BrawlMatch } from './scene';

type W = { __brawl: BrawlMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => brawlRoster(a),
    create(ctx) {
        const m = new BrawlMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__brawl = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => ctx.watching ? [] : brawlCheats(m.sim, ctx.isSim()),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__brawl === m) w.__brawl = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

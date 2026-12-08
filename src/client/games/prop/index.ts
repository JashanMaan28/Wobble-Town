// Prop Hunt's code chunk: the roster, the match and its HUD.
import { randomAvatar } from '../../engine/avatar';
import type { Json } from '../../../shared/protocol';
import type { MinigameModule } from '../types';
import { propCheats } from './cheats';
import { Hud } from './hud';
import { PropMatch } from './match';
import { buildRoster as propRoster } from './rules';

type W = { __prop: PropMatch | null };

const mod: MinigameModule = {
    buildRoster: (a) => propRoster(a, (name, rnd) => randomAvatar(name, rnd) as unknown as Json),
    create(ctx) {
        const m = new PropMatch(ctx);
        // a handle for the browser tests
        if (import.meta.env.DEV) (window as unknown as W).__prop = m;
        return {
            scene: m,
            start: () => m.start(),
            onPeerLeft: (id) => m.onPeerLeft(id),
            onSimChange: (sim, mine) => m.onSimChange(sim, mine),
            onWatcher: (id) => m.onWatcher(id),
            cheats: () => propCheats(m),
            dispose: () => {
                m.dispose();
                if (import.meta.env.DEV) { const w = window as unknown as W; if (w.__prop === m) w.__prop = null; }
            },
        };
    },
    Hud,
};

export const { buildRoster, create } = mod;
export { Hud };
export default mod;

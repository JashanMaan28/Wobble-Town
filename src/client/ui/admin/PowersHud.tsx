// A small chip at the top of the screen: for an admin, the powers that are on (and where you are, if asked);
// for anyone, that an admin froze them or started a world event. Clicking an admin's chip opens the panel.

import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { gameStore } from '../../state/game';
import { powerNames, powersStore } from '../../state/powers';
import { useApp } from '../app';
import { Icon } from '../kit';
import { openAdmin } from './admin';

export function PowersHud() {
    const app = useApp();
    const s = useStore(powersStore, (p) => p);
    const phase = useStore(gameStore, (g) => g.phase);
    const [, tick] = useState(0);
    const showPos = s.on && s.coords && phase === 'town';
    useEffect(() => {
        if (!showPos) return;
        const t = setInterval(() => tick((n) => n + 1), 200);
        return () => clearInterval(t);
    }, [showPos]);
    const names = s.on ? powerNames(s) : [];
    const ev = s.event, event = ev.grav !== 1 || ev.speed !== 1 || ev.jump !== 1;
    if (!names.length && !showPos && !s.frozen && !event) return null;
    const me = app.town.me;
    return (
        <div className="pwhud wk" aria-live="polite">
            {s.frozen && <span className="pwhud__chip pwhud__chip--ice"><Icon name="snow" /> An admin froze you</span>}
            {event && <span className="pwhud__chip pwhud__chip--ev"><Icon name="globe" /> World event · gravity {ev.grav}x · speed {ev.speed}x · jump {ev.jump}x</span>}
            {(names.length > 0 || showPos) && (
                <button type="button" className="pwhud__chip pwhud__chip--adm" onClick={openAdmin} title="Admin powers · ` opens the panel">
                    <Icon name="bolt" /> {names.join(' · ') || 'Admin'}
                    {showPos && <b className="pwhud__pos">{me.x.toFixed(1)}, {me.y.toFixed(1)}, {me.z.toFixed(1)}</b>}
                </button>
            )}
        </div>
    );
}

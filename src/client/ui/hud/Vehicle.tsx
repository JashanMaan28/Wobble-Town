// In a car or the plane: a big speedometer with the controls under it, or the plane HUD (speed, altitude, throttle).
// On a phone the hints name the on-screen buttons instead of keys.

import type { CSSProperties, ReactNode } from 'react';
import { useStore } from 'zustand';
import { hudStore, type HudVehicle } from '../../state/hud';
import { Icon } from '../kit';
import { rekey } from '../common/keys';

const WARN = String.fromCharCode(0x26a0);
/** the town's hints (keys) and what they say on a phone (the on-screen buttons) */
const TOUCH_HINTS: Record<string, ReactNode> = {
    'W/S drive · A/D steer · H horn · E get out': <>Stick to drive and steer · <Icon name="megaphone" /> horn · <Icon name="leave" /> get out</>,
    'Riding along · E or Space to get out': <>Riding along · <Icon name="leave" /> to get out</>,
    'Space to lift off!': 'Jump to lift off!',
    'W to speed up · take off at 70 mph': 'Stick up to speed up · take off at 70 mph',
    [`${WARN} STALL · W for more speed`]: 'STALL · stick up for more speed',
    'A/D turn · Space climb · Shift dive · E get out': <>Stick to turn · jump climbs · <Icon name="down" /> dives · <Icon name="leave" /> get out</>,
};

/** a hint, with a warning sticker in place of the town's warning sign */
function hintFor(v: HudVehicle, touch: boolean): ReactNode {
    const h = touch ? TOUCH_HINTS[v.hint] ?? v.hint : rekey(v.hint);
    if (typeof h === 'string' && h.startsWith(WARN)) return <><Icon name="warning" tone="tang" />{h.slice(1).trim()}</>;
    if (touch && v.hint.startsWith(WARN)) return <><Icon name="warning" tone="tang" />{h}</>;
    return h;
}

export function VehicleHud() {
    const v = useStore(hudStore, (s) => s.vehicle);
    const touch = useStore(hudStore, (s) => s.touch);
    if (!v) return null;
    const hint = hintFor(v, touch);
    if (v.kind === 'plane') {
        const thr = Math.round(v.thr * 100);
        return (
            <div id="plHud" className="wt-panel-pill" role="status">
                <Icon name="plane" tone="flat" />
                <b>{v.speed} mph</b>
                <span>altitude {v.alt}</span>
                <i style={{ '--t': `${thr}%` } as CSSProperties} title={`Throttle ${thr}%`} aria-label={`throttle ${thr}%`} />
                <small>{hint}</small>
            </div>
        );
    }
    return (
        <div id="vehHud">
            {v.kind === 'car' && <div id="speedo" role="status"><b className="wt-speed">{v.speed}</b> <small>mph</small></div>}
            <div id="carHint" className="wt-pill">{hint}</div>
        </div>
    );
}

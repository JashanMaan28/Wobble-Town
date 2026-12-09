// Admin powers: what an admin has switched on for themselves (fly, noclip, speed...), and what an admin did to
// everyone (frozen, a world event like low gravity). The admin panel writes it; the engine and the town read it.
// Powers only count while `on` (logged in as admin); logging out turns them all off.

import { createStore } from 'zustand/vanilla';

export interface PowerFlags {
    fly: boolean;
    /** walk and fly through walls */
    noclip: boolean;
    /** kill bricks and the void can't hurt you */
    god: boolean;
    /** sprint forever */
    stamina: boolean;
    /** jump again in mid-air */
    airJump: boolean;
    /** walking (and flying) speed, times normal */
    speed: number;
    /** jump height, times normal */
    jump: number;
    /** gravity, times normal */
    grav: number;
    /** how big you are (only your screen) */
    size: number;
    /** how fast the whole game runs on your screen (slow motion below 1) */
    timeScale: number;
    /** the free camera: fly the view around, leaving your character where it is */
    freecam: boolean;
    /** hide every HUD (screenshots, trailers) */
    hideHud: boolean;
    /** show where you are in the corner */
    coords: boolean;
    /** draw the town's collision boxes */
    boxes: boolean;
    /** admin keys: F fly, N noclip, T teleport to the cursor (town); ` the panel, F2 free camera, F4 HUD (anywhere) */
    hotkeys: boolean;
}

export const NO_POWERS: PowerFlags = {
    fly: false, noclip: false, god: false, stamina: false, airJump: false,
    speed: 1, jump: 1, grav: 1, size: 1, timeScale: 1,
    freecam: false, hideHud: false, coords: false, boxes: false, hotkeys: true,
};

/** what an admin set for everyone (World tab of the powers) */
export interface WorldEvent { grav: number; speed: number; jump: number }
export const NO_EVENT: WorldEvent = { grav: 1, speed: 1, jump: 1 };

export interface PowersState extends PowerFlags {
    /** logged in as admin: the powers above count */
    on: boolean;
    /** an admin froze me in place */
    frozen: boolean;
    event: WorldEvent;
}

export const powersStore = createStore<PowersState>(() => ({ ...NO_POWERS, on: false, frozen: false, event: { ...NO_EVENT } }));

export function setPowers(p: Partial<PowerFlags>): void { powersStore.setState(p); }

/** the powers that count right now (all off unless logged in as admin) */
export function activePowers(): PowerFlags {
    const s = powersStore.getState();
    return s.on ? s : NO_POWERS;
}

/** names of the powers that are on, for the HUD chip */
export function powerNames(s: PowerFlags): string[] {
    const out: string[] = [];
    if (s.fly) out.push('Fly');
    if (s.noclip) out.push('Noclip');
    if (s.god) out.push('God');
    if (s.stamina) out.push('Stamina');
    if (s.airJump) out.push('Air jump');
    if (s.speed !== 1) out.push(`Speed ${s.speed}x`);
    if (s.jump !== 1) out.push(`Jump ${s.jump}x`);
    if (s.grav !== 1) out.push(`Gravity ${s.grav}x`);
    if (s.size !== 1) out.push(`Size ${s.size}x`);
    if (s.timeScale !== 1) out.push(`Game speed ${s.timeScale}x`);
    if (s.freecam) out.push('Free camera');
    if (s.boxes) out.push('Boxes');
    return out;
}

/** saved teleport spots (this browser only) */
export interface Waypoint { name: string; x: number; y: number; z: number }
const WP_KEY = 'wobbleTown.admin.waypoints';
export function loadWaypoints(): Waypoint[] {
    try {
        const v = JSON.parse(localStorage.getItem(WP_KEY) ?? '[]') as unknown;
        return Array.isArray(v) ? v.filter((w): w is Waypoint => !!w && typeof w === 'object' && typeof (w as Waypoint).name === 'string' && [(w as Waypoint).x, (w as Waypoint).y, (w as Waypoint).z].every(Number.isFinite)).slice(0, 40) : [];
    } catch { return []; }
}
export function saveWaypoints(list: Waypoint[]): void {
    try { localStorage.setItem(WP_KEY, JSON.stringify(list.slice(0, 40))); } catch { /* storage blocked */ }
}

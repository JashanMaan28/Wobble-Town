// What the HUD must draw right now. The engine and the town write it; the UI only reads it.

import { createStore } from 'zustand/vanilla';

export interface HudPrompt {
    /** the action ("Sit", "Play") */
    text: string;
    /** what it's on ("Bench", "Wobble Kart") */
    obj: string;
    /** where to draw it, in CSS pixels from the top left of the game canvas */
    x: number;
    y: number;
    /** the key to show: 'E' with a keyboard, '' on touch (tap the prompt or the use button) */
    key: string;
}

export interface HudToast { id: number; text: string; until: number }

/** what to show while you're in a car or a plane (the old car hint, speedometer and plane HUD) */
export interface HudVehicle {
    /** driving a car, riding along in one, or flying the plane */
    kind: 'car' | 'ride' | 'plane';
    /** the controls line ("W/S drive · A/D steer · H horn · E get out") */
    hint: string;
    /** mph (0 while riding along) */
    speed: number;
    /** the plane: altitude in studs above the ground, and the throttle 0..1 */
    alt: number;
    thr: number;
}

export interface Hud {
    prompt: HudPrompt | null;
    clock: { time: string; day: string };
    /** the mouse is locked to the game (first person, shift lock or a camera drag) */
    pointerLocked: boolean;
    /** the on-screen touch controls are showing */
    touch: boolean;
    shiftLock: boolean;
    /** sprint stamina 0..1 (1 = full, the bar hides) */
    stamina: number;
    /** frames a second, when Settings → Show FPS is on (0 otherwise) */
    fps: number;
    /** how much of the full resolution is drawn (auto resolution), 1 = all of it */
    res: number;
    toasts: HudToast[];
    /** in a vehicle (null on foot) */
    vehicle: HudVehicle | null;
}

export const hudStore = createStore<Hud>(() => ({
    prompt: null, clock: { time: '08:00 AM', day: 'Monday' }, pointerLocked: false, touch: false, shiftLock: false, stamina: 1, fps: 0, res: 1, toasts: [], vehicle: null,
}));

let toastId = 0;
/** show a short message in the middle of the screen */
export function toast(text: string, ms = 1800): void {
    const id = ++toastId, until = Date.now() + ms;
    hudStore.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.until > Date.now()), { id, text, until }].slice(-4) }));
    setTimeout(() => hudStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}

/** set some fields, but only touch the store when one of them really changed */
export function setHud(patch: Partial<Hud>): void {
    const s = hudStore.getState();
    for (const k in patch) {
        const key = k as keyof Hud;
        if (!sameValue(s[key], patch[key])) { hudStore.setState(patch); return; }
    }
}

function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if ((a as Record<string, unknown>)[k] !== (b as Record<string, unknown>)[k]) return false;
    return true;
}

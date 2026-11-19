// What the Wobbly Smash HUD draws. The match writes it; hud.tsx reads it with useStore. Things that change every
// frame (cooldown sweeps, the ultimate bar, the charge bar, the flash) are in `smashLive`, a plain object the HUD
// reads in its own animation frame, so React only re-renders when something you'd see as a change happens.

import { createStore } from 'zustand/vanilla';

export interface TaskView { text: string; n: number; goal: number }
export interface ResultRow { i: number; name: string; t: number; h: number; s: number; st: number; w: number; me: boolean; gone: boolean }
export interface Results {
    title: string; color: string; sc: [number, number]; sub: string; rows: ResultRow[];
    /** the main button, the other one (null = none) */
    main: string; alt: string | null;
    /** seconds until everyone goes back (null = waits for you) */
    left: number | null;
}

export interface SmashHud {
    open: boolean;
    watching: boolean;
    target: number;
    sc: [number, number];
    /** goes up when a side scores (the number pops) */
    pop: [number, number];
    clock: string;
    power: { id: string; name: string } | null;
    ult: string;
    msg: { text: string; sub: string } | null;
    banner: { big: string; small: string; color: string; dur: number; key: number } | null;
    /** touches my side has used (null = don't show) */
    touches: number | null;
    frozen: boolean;
    /** "Click to aim with the mouse" */
    click: boolean;
    swingLit: boolean; setLit: boolean; powerLit: boolean; ultReady: boolean;
    tasks: TaskView[]; lvl: number; xp: number; need: number;
    results: Results | null;
    /** watching: who I follow */
    watch: { name: string; color: string } | null;
}

export interface SmashLive {
    /** cooldown left as a fraction: power, dash, swing, set */
    cd: [number, number, number, number];
    /** whole seconds of power cooldown ('' when ready) */
    powerSecs: string;
    ult: number;
    charge: number;
    charging: boolean;
    flash: number;
}

export interface SmashActions { lockMouse(): void; main(): void; alt(): void; leave(): void; watchNext(dir: number): void; press(action: string, down: boolean): void }

const none = (): SmashHud => ({
    open: false, watching: false, target: 11, sc: [0, 0], pop: [0, 0], clock: '00:00', power: null, ult: '', msg: null, banner: null, touches: null, frozen: false, click: false,
    swingLit: false, setLit: false, powerLit: false, ultReady: false, tasks: [], lvl: 1, xp: 0, need: 500, results: null, watch: null,
});

export const smashStore = createStore<SmashHud>(none);
export const smashLive: SmashLive = { cd: [0, 0, 0, 0], powerSecs: '', ult: 0, charge: 0, charging: false, flash: 0 };
export const smashActions: SmashActions = { lockMouse() {}, main() {}, alt() {}, leave() {}, watchNext() {}, press() {} };

export function resetSmashHud(): void {
    smashStore.setState(none(), true);
    Object.assign(smashLive, { cd: [0, 0, 0, 0], powerSecs: '', ult: 0, charge: 0, charging: false, flash: 0 });
}

// What the Wobbly Soccer HUD shows. The match writes it when something you'd see changes; hud.tsx reads it.

import { createStore } from 'zustand/vanilla';

export interface SoccerResults {
    /** "Blue Team Wins!" */
    title: string;
    /** 1 = blue, 2 = red */
    team: 1 | 2;
    sc: [number, number];
    sub: string;
    /** did my team win (null = watching) */
    won: boolean | null;
    main: string;
    alt: string | null;
    /** seconds until everyone goes back (null = waits for you) */
    left: number | null;
}

export interface SoccerHud {
    open: boolean;
    watching: boolean;
    sc: [number, number];
    /** goes up when a side scores (the number pops) */
    pop: [number, number];
    tags: [string, string];
    info: string;
    low: boolean;
    muted: boolean;
    /** how to play, shown during the first countdown */
    hint: boolean;
    results: SoccerResults | null;
}

export interface SoccerActions { main(): void; alt(): void; mute(): void; leave(): void }

const none = (): SoccerHud => ({ open: false, watching: false, sc: [0, 0], pop: [0, 0], tags: ['', ''], info: '', low: false, muted: false, hint: false, results: null });

export const soccerStore = createStore<SoccerHud>(none);
export const soccerActions: SoccerActions = { main() {}, alt() {}, mute() {}, leave() {} };

export function resetSoccerHud(): void { soccerStore.setState(none(), true); }

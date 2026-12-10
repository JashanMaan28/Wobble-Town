// What the Wobble Tower HUD draws. The match writes it about ten times a second; hud.tsx reads it. No React here.
import { createStore } from 'zustand/vanilla';

/** one climber on the height board */
export interface Climber {
    id: string;
    name: string;
    color: string;
    /** how far up (0..1) */
    h: number;
    /** finished in this place (0 = still climbing) */
    place: number;
    me: boolean;
    /** the one the camera follows (watching) */
    follow: boolean;
}

export interface ResultRow { n: number; name: string; time: string; me: boolean }

export interface TowerHudState {
    on: boolean;
    watching: boolean;
    phase: 'wait' | 'climb' | 'post';
    /** the countdown's number (0 = none) */
    count: number;
    /** the clock (m:ss) and whether it's nearly out */
    clock: string;
    low: boolean;
    round: number;
    /** the section I'm in (1-based; sections + 1 = the roof) and how many there are */
    section: number;
    sections: number;
    secName: string;
    tier: number;
    board: Climber[];
    /** goes up every time I fall to the bottom (the HUD flashes) */
    died: number;
    /** a big message for a moment */
    banner: { id: number; text: string; sub: string; tone: 'sun' | 'berry' | 'grape' | 'leaf' | 'sky' } | null;
    /** a hint under the clock (wind, low gravity) */
    hint: string;
    results: { title: string; rows: ResultRow[]; next: number } | null;
    /** my best ever (from the save) */
    best: string;
    /** watching: who's followed */
    follow: string;
    touch: boolean;
    onNext: ((dir: number) => void) | null;
}

export const initialHud = (): TowerHudState => ({
    on: false, watching: false, phase: 'wait', count: 0, clock: '0:00', low: false, round: 0, section: 1, sections: 1, secName: '', tier: 1,
    board: [], died: 0, banner: null, hint: '', results: null, best: '', follow: '', touch: false, onNext: null,
});

export const towerHud = createStore<TowerHudState>(initialHud);

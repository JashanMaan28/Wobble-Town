// What the kart HUD draws. The match writes it every frame; hud.tsx reads it. No React here.
import { createStore } from 'zustand/vanilla';

export interface ResultRow { n: number; img: string; name: string; time: string; me: boolean; human: boolean; color: string }

export interface KartResults {
    title: string;
    sub: string;
    rows: ResultRow[];
    /** solo: Race Again is offered */
    again: boolean;
    /** online: seconds until everyone goes back (null = not decided yet) */
    back: number | null;
    /** watching: the spectator's card */
    watch: boolean;
}

export interface MapDot { x: number; y: number; color: string; me: boolean; follow: boolean }

export interface KartHud {
    on: boolean;
    watching: boolean;
    trackName: string;
    /** countdown lights: -1 = hidden, 0..3 red, 4 = green */
    lights: number;
    place: number;
    lap: string;
    cur: string;
    laps: string[];
    item: string;
    rolling: boolean;
    mph: number;
    boosting: boolean;
    drift: number;
    driftCol: string;
    wrong: boolean;
    lines: number;
    vig: number;
    msg: { id: number; text: string; sub: string } | null;
    /** the minimap's background and dots (drawn on a canvas) */
    map: HTMLCanvasElement | null;
    dots: MapDot[];
    results: KartResults | null;
    /** watching: who you follow, and the camera */
    who: { place: number; name: string; color: string; human: boolean; status: string } | null;
    cam: string;
    /** the keyboard hint and item key, or the touch layout */
    touch: boolean;
    onAgain: (() => void) | null;
    onTown: (() => void) | null;
    onNext: ((dir: number) => void) | null;
}

export const initialHud = (): KartHud => ({
    on: false, watching: false, trackName: '', lights: -1, place: 1, lap: 'LAP 1/3', cur: '0:00.000', laps: [], item: '', rolling: false,
    mph: 0, boosting: false, drift: 0, driftCol: '#4fc3ff', wrong: false, lines: 0, vig: 0, msg: null, map: null, dots: [], results: null,
    who: null, cam: 'Chase', touch: false, onAgain: null, onTown: null, onNext: null,
});

export const kartHud = createStore<KartHud>(initialHud);

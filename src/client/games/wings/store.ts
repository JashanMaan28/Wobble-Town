// What the Wobble Wings HUD draws. The match writes it; hud.tsx reads it. No React here.
// Things that change every frame (meters, marks on planes, the radar) go in `wingsFrame`, a plain object the HUD reads
// in requestAnimationFrame; everything else is in the zustand store.

import { createStore } from 'zustand/vanilla';

/** a pilot's name and colour (a CSS colour: a team's --wk variable, or a plane's paint) */
export interface Who { name: string; col: string }

export interface FeedLine { id: number; killer: Who | null; victim: Who }

export interface BoardRow { n: number; name: string; col: string; team: number; k: number; d: number; me: boolean; bot: boolean; left: boolean; img: string }

export interface WingsResults {
    title: string;
    /** sun = you won, sky = otherwise */
    tone: 'sun' | 'sky' | 'berry';
    sub: string;
    rows: BoardRow[];
    /** alone: Rematch is offered */
    again: boolean;
    /** online: seconds until everyone goes back (null = not online) */
    back: number | null;
    watch: boolean;
}

export interface WingsHud {
    on: boolean;
    watching: boolean;
    touch: boolean;
    teams: boolean;
    mapName: string;
    /** the strip along the top */
    top: { who: string; mine: number; clock: string; leader: string; lead: number; target: number; sc: [number, number]; low: boolean };
    feed: FeedLine[];
    msg: { id: number; big: string; small: string } | null;
    warn: boolean;
    /** shot down: by whom and seconds until you're back */
    dead: { by: string | null; t: number } | null;
    /** "click to fly with the mouse" */
    click: boolean;
    watch: { name: string; col: string; alive: boolean } | null;
    /** the scoreboard is held open */
    board: boolean;
    rows: BoardRow[];
    results: WingsResults | null;
}

export const initialHud = (): WingsHud => ({
    on: false, watching: false, touch: false, teams: false, mapName: '',
    top: { who: 'You', mine: 0, clock: '6:00', leader: '-', lead: 0, target: 15, sc: [0, 0], low: false },
    feed: [], msg: null, warn: false, dead: null, click: false, watch: null, board: false, rows: [], results: null,
});

export const wingsHud = createStore<WingsHud>(initialHud);

export interface Mark {
    x: number; y: number;
    /** enemy, team-mate, or an arrow at the screen edge pointing at an enemy off screen */
    kind: 'enemy' | 'mate' | 'edge';
    /** 0 = no lock, 0..1 building, 1 = locked */
    lock: number;
    lockOn: boolean;
    hp: number;
    label: string;
    ang: number;
}

export interface RadarDot { x: number; y: number; kind: 'enemy' | 'mate' | 'lock' | 'boost' | 'fix' }

/** per-frame HUD data (not in the store: it changes every frame) */
export const wingsFrame = {
    stamp: 0,
    alive: false,
    hp: 1, boost: 1, heat: 0, overheat: false,
    mph: 0, alt: 0, thr: 0.5,
    misReady: false, misCd: 0, locked: false,
    flareReady: true, flareCd: 0,
    /** the hit marker is showing (0..1) */
    hit: 0,
    /** white flash from a close explosion (0..1) */
    flash: 0,
    cross: false,
    marks: [] as Mark[],
    radar: [] as RadarDot[],
};

/** buttons on the HUD call these (set by the match) */
export const wingsActions = {
    again: null as (() => void) | null,
    town: null as (() => void) | null,
    next: null as ((dir: number) => void) | null,
    lock: null as (() => void) | null,
};

export function resetWingsHud(): void {
    wingsHud.setState(initialHud());
    Object.assign(wingsFrame, { stamp: 0, alive: false, hp: 1, boost: 1, heat: 0, overheat: false, mph: 0, alt: 0, thr: 0.5, misReady: false, misCd: 0, locked: false, flareReady: true, flareCd: 0, hit: 0, flash: 0, cross: false, marks: [], radar: [] });
    wingsActions.again = wingsActions.town = wingsActions.next = wingsActions.lock = null;
}

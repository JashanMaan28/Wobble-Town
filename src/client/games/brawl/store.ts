// What Brawl's HUD draws. The match writes it; hud.tsx reads it with useStore. Things that change every frame
// (where the name tags are, the energy bar, cooldown sweeps) are in `live`, a plain object the HUD reads in its
// own animation frame, so React only re-renders when something you'd see as a change happens.

import { createStore } from 'zustand/vanilla';
import type { Seg } from './model';

export interface CardView {
    idx: number; name: string; champ: string; icon: string; el: string; color: string;
    /** 'me' | 'ally' | 'enemy' | '' (free for all) */
    side: string;
    /** the corner label: YOU / ALLY / ENEMY */
    tag: string;
    thumb: string;
    human: boolean;
    /** on the left in team modes (my team, or blue when watching) */
    left: boolean;
}

export interface CardLive { pct: number; stocks: number; out: boolean; dead: boolean; hits: number }

/** `icon` is raw SVG from the icon set; `cd` the power's cooldown in seconds (none for the ultimate) */
export interface MoveView { name: string; icon: string; key: string; cd?: number }

export interface ResultRow {
    idx: number; thumb: string; name: string; champ: string; icon: string; el: string;
    kos: number; falls: number; dmg: number;
    me: boolean; team: 0 | 1 | null; win: boolean; human: boolean;
}

export interface Results {
    cls: string; title: string; sub: string; rows: ResultRow[];
    /** the main button and the other one (null = none) */
    main: string; alt: string | null;
    /** seconds until everyone goes back (null = waits for you) */
    left: number | null;
}

export interface Msg { text: string; sub: Seg[]; key: number }
export interface FeedLine { id: number; segs: Seg[] }

export interface BrawlHud {
    open: boolean;
    top: string;
    solo: boolean;
    watching: boolean;
    /** side labels in team modes */
    sides: [string, string];
    cards: CardView[];
    live: CardLive[];
    /** my four powers and my ultimate (null when watching) */
    moves: MoveView[] | null;
    el: string;
    /** whole seconds of cooldown left, per power */
    cdn: number[];
    ultReady: boolean;
    enLow: boolean; enFail: boolean; enUse: boolean;
    msg: Msg | null;
    feed: FeedLine[];
    dead: boolean;
    /** "Click to aim with the mouse" */
    click: boolean;
    /** the fighter I'm locked on to (-1 = none) */
    lock: number;
    results: Results | null;
    /** watching: who I follow, and the camera mode */
    watch: { who: Seg[]; cam: string; i: number; lives?: number } | null;
}

export interface TagPos { x: number; y: number; s: number; show: boolean }

/** changes every frame: read in the HUD's own animation frame, never through React state */
export interface BrawlLive {
    tags: TagPos[];
    lockAt: TagPos;
    en: number;
    /** cooldown left as a fraction, per power */
    cd: number[];
    ult: number;
    /** the red flash when you're hit (opacity) */
    dmg: number;
}

export interface BrawlActions {
    lockMouse(): void;
    main(): void;
    alt(): void;
    leave(): void;
    watchNext(dir: number): void;
    watchCam(): void;
}

const none = (): BrawlHud => ({
    open: false, top: '', solo: true, watching: false, sides: ['', ''], cards: [], live: [], moves: null, el: '#fff', cdn: [0, 0, 0, 0], ultReady: false,
    enLow: false, enFail: false, enUse: false, msg: null, feed: [], dead: false, click: false, lock: -1, results: null, watch: null,
});

export const brawlStore = createStore<BrawlHud>(none);
export const brawlLive: BrawlLive = { tags: [], lockAt: { x: 0, y: 0, s: 1, show: false }, en: 100, cd: [0, 0, 0, 0], ult: 0, dmg: 0 };
export const brawlActions: BrawlActions = { lockMouse() {}, main() {}, alt() {}, leave() {}, watchNext() {}, watchCam() {} };

export function resetBrawlHud(): void { brawlStore.setState(none(), true); brawlLive.tags = []; brawlLive.lockAt.show = false; brawlLive.dmg = 0; }

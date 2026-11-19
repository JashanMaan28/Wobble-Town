// What Prop Hunt's HUD draws. The match writes it; hud.tsx reads it with useStore. Things that move every frame
// (name tags over fellow hiders, the aim-lock box, taunt markers, the hit and hurt flashes) are in `propLive`, a
// plain object the HUD reads in its own animation frame, so React only re-renders when something changes.

import { createStore } from 'zustand/vanilla';
import { PI, type PropIcon } from './icons';
import type { Phase } from './rules';

/** a bit of text: k = a key cap, b = bold, c = a colour, ic = an icon before it (raw SVG) */
export interface Seg { t: string; k?: boolean; b?: boolean; c?: string; ic?: string }

export interface BoardRow { i: number; img: string; name: string; role: string; finds: number; score: number; me: boolean; gone: boolean }
export interface ResultRow { i: number; img: string; name: string; finds: number; surv: number; taunts: number; score: number; me: boolean; gone: boolean }

export interface PropResults {
    title: string;
    sub: string;
    rows: ResultRow[];
    /** the main button (Rematch / Back to lobby / Leave / Back to town) and the other one (null = none) */
    main: string;
    alt: string | null;
    /** seconds until everyone goes back (null = waits for you) */
    left: number | null;
}

export interface PropHud {
    on: boolean;
    watching: boolean;
    touch: boolean;
    round: string;
    phase: Phase;
    time: string;
    hiding: string;
    /** the role badge: hider, seeker, spec (spectating or watching) */
    role: 'hider' | 'seeker' | 'spec' | '';
    roleText: string;
    /** what you are (your prop) or who you watch */
    as: Seg[];
    asWarn: boolean;
    dizzy: boolean;
    hp: number;
    hpMax: number;
    /** show the heart before the number (seekers) */
    heart: boolean;
    score: number;
    hint: Seg[];
    /** auto taunt countdown (null = none) */
    auto: number | null;
    cross: '' | 'seek' | 'seek locked' | 'hide';
    /** the prop you'd become */
    aim: Seg[];
    msg: { big: Seg[]; small: Seg[]; key: number } | null;
    /** seekers wait blind while the hiders hide: seconds left (null = not blind) */
    blind: number | null;
    feed: { id: number; segs: Seg[] }[];
    floats: { id: number; text: string; color: string; ic?: string }[];
    /** the scoreboard (Tab) */
    board: BoardRow[] | null;
    /** "Click to look around" */
    click: boolean;
    results: PropResults | null;
}

export interface TagPos { x: number; y: number; text: string; cls: string }
export interface MarkPos { x: number; y: number; text: string; auto: boolean; edge: boolean; o: number }

/** changes every frame: read in the HUD's own animation frame, never through React state */
export interface PropLive {
    tags: TagPos[];
    lock: { x: number; y: number; size: number } | null;
    marks: MarkPos[];
    /** the hit marker and the red edge (opacity) */
    hit: number;
    dmg: number;
}

export interface PropActions {
    lockMouse(): void;
    main(): void;
    alt(): void;
    leave(): void;
    watchNext(dir: number): void;
}

export const initialHud = (): PropHud => ({
    on: false, watching: false, touch: false, round: '', phase: 'idle', time: '', hiding: '', role: '', roleText: '', as: [], asWarn: false, dizzy: false,
    hp: 100, hpMax: 100, heart: true, score: 0, hint: [], auto: null, cross: '', aim: [], msg: null, blind: null, feed: [], floats: [], board: null, click: false, results: null,
});

export const propHud = createStore<PropHud>(initialHud);
export const propLive: PropLive = { tags: [], lock: null, marks: [], hit: 0, dmg: 0 };
export const propActions: PropActions = { lockMouse() {}, main() {}, alt() {}, leave() {}, watchNext() {} };

export function resetPropHud(): void {
    propHud.setState(initialHud(), true);
    propLive.tags = []; propLive.lock = null; propLive.marks = []; propLive.hit = 0; propLive.dmg = 0;
    propActions.lockMouse = propActions.main = propActions.alt = propActions.leave = () => {};
    propActions.watchNext = () => {};
}

/** text with [K] key caps, *bold* parts and {icon} icons (names from ./icons, like {become}); names go in as plain segments */
export function md(s: string): Seg[] {
    const out: Seg[] = [], re = /\[([^\]]+)\]|\*([^*]+)\*|\{([a-z]+)\}/g;
    let last = 0, m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
        if (m.index > last) out.push({ t: s.slice(last, m.index) });
        if (m[1] !== undefined) out.push({ t: m[1], k: true });
        else if (m[2] !== undefined) out.push({ t: m[2], b: true });
        else out.push({ t: '', ic: PI[m[3] as PropIcon] ?? '' });
        last = re.lastIndex;
    }
    if (last < s.length) out.push({ t: s.slice(last) });
    return out;
}

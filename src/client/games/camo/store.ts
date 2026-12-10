// What Paint & Seek's HUD draws. The match writes it; hud.tsx reads it with useStore. The tip that follows the
// mouse in mirror mode moves every mouse move, so its position is in `camoLive`, read in an animation frame.
//
// Text with markup: [[Q]] is a key, **x** bold, ##x## red, %%x%% green, $$x$$ yellow (the HUD turns them into spans).

import { createStore } from 'zustand/vanilla';
import type { BodyId, PoseId } from './constants';

export interface ListRow { i: number; thumb: string; name: string; status: string; score: number; me: boolean; gone: boolean; seeker: boolean }
export interface PaintPanel {
    /** the colour on the brush */
    col: string;
    /** colours picked lately */
    sw: string[];
    /** the tool in the mirror (TOOLS in constants: three brushes, then a side, then a whole part) */
    bsize: number;
    /** there's a stroke or a fill to undo */
    canUndo: boolean;
    body: BodyId;
    /** body types can change (until the hunt starts) */
    canBody: boolean;
    pose: PoseId;
    /** mirror mode (the panel takes clicks) */
    mode: boolean;
}
export interface ResultRow { n: number; thumb: string; name: string; bot: boolean; finds: number; hidden: string; misses: number; score: number; me: boolean; gone: boolean }
export interface Results {
    title: string;
    sub: string;
    rows: ResultRow[];
    /** the main button (Rematch / Back to lobby / Back to town) and the other (null = none) */
    main: string;
    alt: string | null;
    /** online: seconds until everyone goes back */
    left: number | null;
}

export interface CamoHud {
    on: boolean;
    watching: boolean;
    top: { round: string; time: string; low: boolean; phase: string };
    role: { cls: 'sk' | 'hd' | 'sp'; title: string; sub: string };
    list: ListRow[];
    showList: boolean;
    feed: { id: number; text: string }[];
    msg: { key: number; big: string; small: string } | null;
    /** a seeker waiting with eyes shut: the time left (null = not blind) */
    blind: string | null;
    cross: boolean;
    crossCd: boolean;
    /** the colour under the crosshair (hiders walking about) */
    aim: string | null;
    /** a seeker's miss wait, 0..100 (null = none) */
    cd: number | null;
    paint: PaintPanel | null;
    hint: string;
    /** the tip next to the mouse in mirror mode */
    tip: { col: string; text: string; sub: string } | null;
    /** "click to look around" (mouse not locked yet) */
    click: boolean;
    results: Results | null;
}

export interface CamoLive { tipX: number; tipY: number }

export interface CamoActions {
    /** a colour button: add = a preset (it goes into the recent colours too) */
    color(hex: string, add?: boolean): void;
    /** the picker: hue / saturation / value; done = the finger or button came up (add it to the recent colours) */
    hsv(h: number, s: number, v: number, done: boolean): void;
    /** pick a tool (TOOLS in constants) */
    brush(i: number): void;
    /** paint a group of body parts (GROUPS in constants) with the brush colour */
    group(g: number): void;
    /** take back the last stroke or fill */
    undo(): void;
    /** copy the colour of what I'm standing next to (the wall at my back, else beside me, else the floor) */
    near(): void;
    body(b: BodyId): void;
    pose(p: PoseId): void;
    toggleList(): void;
    lockMouse(): void;
    main(): void;
    alt(): void;
    leave(): void;
}

export const initialHud = (): CamoHud => ({
    on: false, watching: false, top: { round: '', time: '', low: false, phase: '' }, role: { cls: 'hd', title: '', sub: '' }, list: [], showList: true, feed: [], msg: null,
    blind: null, cross: false, crossCd: false, aim: null, cd: null, paint: null, hint: '', tip: null, click: false, results: null,
});

export const camoHud = createStore<CamoHud>(initialHud);
export const camoLive: CamoLive = { tipX: 0, tipY: 0 };
const noop = () => {};
export const camoActions: CamoActions = { color: noop, hsv: noop, brush: noop, group: noop, undo: noop, near: noop, body: noop, pose: noop, toggleList: noop, lockMouse: noop, main: noop, alt: noop, leave: noop };
export function resetCamoHud(): void {
    camoHud.setState(initialHud(), true);
    for (const k of Object.keys(camoActions) as (keyof CamoActions)[]) camoActions[k] = noop;
}

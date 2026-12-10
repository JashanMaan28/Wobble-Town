// Wobble TV's rules with no three.js and no DOM, so they can be tested: where the TV is, the channels and the one
// you last watched, when it counts as watched (near, in front of it and on screen) and when it switches itself off.
// In the main bundle (the town uses it every frame); the drawing side's rules are in ./schedule and ./board.


/** the screen's centre and size: on the back wall of the Wobble Casino, in its lounge corner (town/casino/layout.ts ZONES.tv) */
export const TV = { x: 146, y: 10.35, z: -77.4, w: 12.8, h: 7.2 } as const;
/** the sofa facing it: its middle (z) and the three places to sit (x offsets) */
export const SOFA_Z = TV.z + 8.6;
export const SOFA_SEATS = [-4.2, 0, 4.2] as const;

export type ChannelId = 'soccer' | 'brawl' | 'kart' | 'live';
/** the channels in order: CH 1 to CH 3 (colours are the kit's: sun, tang, leaf). The Wobble Brawl studio ('brawl',
 * colour --wk-grape) is off the air while Brawl is shelved; its code is kept in ./brawl. */
export const CHANNELS: readonly { id: ChannelId; name: string; col: string }[] = [
    { id: 'soccer', name: 'Wobbly Soccer', col: '--wk-sun' },
    { id: 'kart', name: 'Wobble Kart', col: '--wk-tang' },
    { id: 'live', name: 'Live: Players', col: '--wk-leaf' },
];

/** where the channel you watched last is kept (the old game's key) */
export const TV_KEY = 'wobbleTown.tv.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** the channel to start on: the one you watched last, else CH 1 */
export function loadChannel(store: Store | null): number {
    try {
        const v = store?.getItem(TV_KEY);
        const n = v == null || v === '' ? NaN : Number(v);
        return Number.isInteger(n) && n >= 0 && n < CHANNELS.length ? n : 0;
    } catch { return 0; }
}

export function saveChannel(store: Store | null, ch: number): void {
    try { store?.setItem(TV_KEY, String(ch)); } catch { /* private window */ }
}

/** the next channel up (dir 1) or down (dir -1), round the dial */
export const stepChannel = (ch: number, dir: number): number => ((ch + dir) % CHANNELS.length + CHANNELS.length) % CHANNELS.length;

/** what the gate looks at */
export interface GateInput {
    /** a minigame has you (a match, a lobby game, the card table), not counting the TV's own up-close view */
    busy: boolean;
    /** you, relative to the screen */
    dx: number; dz: number; y: number;
    /** the camera's z (the screen faces +z: from behind the wall you can't see it) */
    camZ: number;
    /** the screen is inside the camera's view */
    inView: boolean;
}

/** how near (in studs, flat) you must be for the TV to run, and how high you may be (not from the plane) */
export const NEAR = 95, MAX_Y = 40;

/** the TV runs only while someone can see it: near, in front of it, and on screen */
export function watched(g: GateInput): boolean {
    return !g.busy && g.y < MAX_Y && g.dx * g.dx + g.dz * g.dz < NEAR * NEAR && g.camZ > TV.z && g.inView;
}

/** after this long unwatched, everything is switched off and freed (studios, the soccer match, pictures) */
export const IDLE_OFF = 25;

/** counts unwatched time: 'off' once (when it has been away for IDLE_OFF seconds) */
export class Idle {
    t = 0;
    private off = true;
    constructor(public limit = IDLE_OFF) {}
    /** 'on' while watched, 'idle' while away, 'off' the moment it should switch off */
    tick(seen: boolean, dt: number): 'on' | 'idle' | 'off' {
        if (seen) { this.t = 0; this.off = false; return 'on'; }
        this.t += dt;
        if (!this.off && this.t > this.limit) { this.off = true; return 'off'; }
        return 'idle';
    }
}

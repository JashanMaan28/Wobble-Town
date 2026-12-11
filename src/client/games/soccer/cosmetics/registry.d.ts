// Types for ./registry.js: the old game's cosmetics registry and every pack, brought over unchanged.
// Only what the port uses is typed.

export type CosCategory = 'skin' | 'hat' | 'boots' | 'acc' | 'ball' | 'arena';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

/** what every draw function gets: the radius, time (ms), facing (1 right, -1 left), team colour and number, the hat (for skin extras) */
export interface CosCtx {
    r: number;
    t: number;
    look: number;
    team: string;
    teamNum: number;
    hat: CosItem | null;
    zoom?: number;
}

export interface FxSpec {
    color?: string | string[] | null;
    speed?: number; life?: number; size?: number; gravity?: number; drag?: number;
    every?: number; minSpeed?: number; spread?: number; angle?: number;
}

export interface CosItem {
    readonly id: string;
    readonly name: string;
    readonly rarity: Rarity;
    readonly tags: readonly string[];
    readonly anim: boolean;
    readonly category: CosCategory;
    readonly pack: string;
    readonly index: number;
    readonly hidden?: boolean;
    readonly clearTop?: boolean;
    /** skins: false when the skin draws its own face (a photo), so the game draws no eye on it */
    readonly eyes?: boolean;
    // balls
    readonly trail?: string;
    readonly goal?: readonly string[];
    readonly fx?: string | FxSpec;
    // arenas
    readonly sky?: readonly string[];
    readonly ground?: 'grass' | 'neon' | 'sand';
    readonly grass?: readonly [string, string];
    readonly line?: string;
    readonly net?: string;
    readonly post?: string;
}

export interface CosProblem { level: 'error' | 'warn'; pack: string; category: string; id: string; msg: string }

export interface CosmeticsApi {
    readonly CATEGORIES: Record<CosCategory, { label: string; def: string; layers: Record<string, number[]> }>;
    get(cat: CosCategory, id: unknown): CosItem;
    has(cat: CosCategory, id: string): boolean;
    list(cat: CosCategory, opts?: { all?: boolean }): readonly CosItem[];
    /** any id, or an old save's index, to a valid id (the default when unknown) */
    resolve(cat: CosCategory, v: unknown): string;
    step(cat: CosCategory, id: string, dir: number): string;
    count(cat?: CosCategory): number;
    search(cat: CosCategory, q: string): readonly CosItem[];
    defaultItem(cat: CosCategory): CosItem | null;
    /** draw one layer of an item at the context's origin (static items come from a sprite cache) */
    draw(cat: CosCategory, layer: string, g: CanvasRenderingContext2D, it: CosItem | null, c: CosCtx): void;
    /** how far the charge arc and name tag rise above the head for this hat */
    hatLift(it: CosItem | null, r: number): number;
    zoomOf(g: CanvasRenderingContext2D): number;
    /** resolves once every picture an item asked for (util.image) has loaded or failed */
    imagesReady(): Promise<void>;
    summary(): { total: number; byCategory: Record<CosCategory, number>; errors: number; warnings: number };
    readonly problems: readonly CosProblem[];
    readonly cache: { readonly stats: { hits: number; misses: number; uncached: number }; clear(): void; enabled: boolean };
}

declare const Cosmetics: CosmeticsApi;
export default Cosmetics;

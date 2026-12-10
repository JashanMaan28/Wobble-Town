// Wobble Beds' hand-tuned numbers and its block kinds, carried over unchanged from the old game.
// Everything in the game works in blocks; the scene draws one block as BS world units (the town's scale,
// so the standard character is the old 1.8-block player).

/** the grid: N x N blocks across, H high, in chunks of C (meshed and dirtied a chunk at a time) */
export const N = 128, H = 64, C = 16, CN = N / C, CH = H / C;
/** world units per block when drawn */
export const BS = 3;
/** everyone stands at y 30 on the islands (the top blocks are at y 29) */
export const Y0 = 30;
/** blocks can go from y 8 up to y 51 */
export const MINB = 8, MAXB = 52;
/** fall below this and you're gone */
export const VOID_Y = 4;
export const PW = 0.3, PH = 1.8, EYE = 1.62, SNEAK_DY = 0.18;
export const GRAV = 30, JUMP = 8.7, WALK = 4.5, SPRINT = 5.9, SNEAK_V = 1.7;
export const REACH = 4.8, HIT_REACH = 3.5, HP = 20, RESPAWN = 5;
export const SWING_CD = 0.22, HURT_T = 0.42, PLACE_CD = 0.16;
/** the countdown before a match */
export const INTRO = 3;

export interface TeamInfo { n: string; col: string; dark: string }
export const TEAMS: readonly TeamInfo[] = [
    { n: 'Red', col: '#ff4d4d', dark: '#b3261e' }, { n: 'Blue', col: '#3d8bff', dark: '#1f4fb3' },
    { n: 'Green', col: '#3ddc5c', dark: '#1e8a35' }, { n: 'Yellow', col: '#ffd23f', dark: '#b38a00' },
];

export type Diff = 'easy' | 'normal' | 'hard';
export interface DiffInfo { aim: number; cd: number; react: number; place: number; rush: number; defend: number; mine: number }
export const DIFF: Record<Diff, DiffInfo> = {
    easy: { aim: 0.35, cd: 0.62, react: 0.75, place: 0.42, rush: 150, defend: 0.5, mine: 1.5 },
    normal: { aim: 0.18, cd: 0.42, react: 0.45, place: 0.28, rush: 100, defend: 0.8, mine: 1.15 },
    hard: { aim: 0.07, cd: 0.3, react: 0.25, place: 0.19, rush: 60, defend: 1, mine: 1 },
};

export const BOT_NAMES: readonly (readonly [string, string])[] = [['Pillow Fighter', 'pillowfight'], ['Bed Bug', 'bedbug'], ['Sir Sleepsalot', 'sleepsalot'], ['Duvet Dan', 'duvetdan'], ['Snooze Button', 'snoozebtn'],
    ['Bridge Builder', 'bridgebob'], ['Wool Wizard', 'woolwiz'], ['Nap Queen', 'napqueen'], ['Blanket Bandit', 'blanketb'], ['Mattress Max', 'mattmax'],
    ['Lullaby Lou', 'lullabylou'], ['Dream Team Tim', 'dreamtim'], ['Sheep Counter', 'sheepcount'], ['Bunk Buddy', 'bunkbuddy'], ['Comfy Carl', 'comfycarl'],
    ['Pajama Pam', 'pajamapam'], ['Midnight Mo', 'midnightmo'], ['Quilt Quinn', 'quiltquinn']];

// ---------- blocks ----------
export const B = {
    AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, LOG: 4, LEAVES: 5, SAND: 6, SNOW: 7, ICE: 8, SANDSTONE: 9, CLAY: 10, METAL: 11, GOLDB: 12, DIAB: 13, EMB: 14, PINE: 15,
    WOOL: 20, PLANKS: 24, BRICK: 25, GLASS: 26, OBSIDIAN: 27, BED: 30, RIM: 34,
    // the newer maps' blocks (map blocks: nobody can break them)
    NETHERRACK: 40, MAGMA: 41, BASALT: 42, GLOWSTONE: 43, MARBLE: 44, JGRASS: 45, MOSSY: 46, CAP_RED: 47, CAP_BROWN: 48, STEM: 49,
    CHISELED: 50, LAPIS: 51, CLOUD: 52,
} as const;

export type BlockKind = 'map' | 'wool' | 'planks' | 'brick' | 'glass' | 'obsidian' | 'bed';
export interface BlockDef {
    id: number; n: string;
    /** atlas tiles: top, side, bottom */
    tex: readonly [number, number, number];
    /** what can break it (map blocks can't be broken) */
    kind: BlockKind;
    opaque: boolean;
    /** height for collisions (a bed is a little over half a block) */
    h: number;
    tint: string | null;
    team?: number;
    /** not meshed (the bed has its own model) */
    hidden?: boolean;
    glass?: boolean;
}

export const BLOCKS: (BlockDef | undefined)[] = [];
const def = (id: number, n: string, tex: [number, number, number], kind: BlockKind, o: Partial<BlockDef> = {}): void => { BLOCKS[id] = { id, n, tex, kind, opaque: true, h: 1, tint: null, ...o }; };
def(1, 'Grass', [0, 1, 2], 'map'); def(2, 'Dirt', [2, 2, 2], 'map'); def(3, 'Stone', [3, 3, 3], 'map');
def(4, 'Log', [5, 4, 5], 'map'); def(5, 'Leaves', [6, 6, 6], 'map'); def(6, 'Sand', [7, 7, 7], 'map');
def(7, 'Snow', [8, 9, 2], 'map'); def(8, 'Ice', [10, 10, 10], 'map'); def(9, 'Sandstone', [11, 11, 11], 'map');
def(10, 'Clay', [12, 12, 12], 'map'); def(11, 'Metal', [13, 13, 13], 'map'); def(12, 'Gold Block', [14, 14, 14], 'map');
def(13, 'Diamond Block', [15, 15, 15], 'map'); def(14, 'Emerald Block', [16, 16, 16], 'map'); def(15, 'Pine Leaves', [17, 17, 17], 'map');
for (let t = 0; t < 4; t++) {
    def(B.WOOL + t, TEAMS[t]!.n + ' Wool', [18, 18, 18], 'wool', { tint: TEAMS[t]!.col, team: t });
    def(B.BED + t, TEAMS[t]!.n + ' Bed', [19, 19, 19], 'bed', { opaque: false, h: 0.5625, team: t, hidden: true });
    def(B.RIM + t, TEAMS[t]!.n + ' Stone', [23, 23, 23], 'map', { tint: TEAMS[t]!.col });
}
def(B.PLANKS, 'Planks', [19, 19, 19], 'planks'); def(B.BRICK, 'Stone Brick', [20, 20, 20], 'brick');
def(B.GLASS, 'Blast Glass', [21, 21, 21], 'glass', { opaque: false, glass: true }); def(B.OBSIDIAN, 'Obsidian', [22, 22, 22], 'obsidian');
def(B.NETHERRACK, 'Netherrack', [24, 24, 24], 'map'); def(B.MAGMA, 'Magma', [25, 25, 25], 'map'); def(B.BASALT, 'Basalt', [26, 27, 26], 'map');
def(B.GLOWSTONE, 'Glowstone', [28, 28, 28], 'map'); def(B.MARBLE, 'Marble Brick', [29, 29, 29], 'map'); def(B.JGRASS, 'Jungle Grass', [30, 31, 2], 'map');
def(B.MOSSY, 'Mossy Stone', [32, 32, 32], 'map'); def(B.CAP_RED, 'Red Mushroom', [33, 33, 35], 'map'); def(B.CAP_BROWN, 'Brown Mushroom', [34, 34, 35], 'map');
def(B.STEM, 'Mushroom Stem', [35, 35, 35], 'map'); def(B.CHISELED, 'Chiseled Sandstone', [11, 36, 11], 'map'); def(B.LAPIS, 'Lapis Tile', [37, 37, 37], 'map');
def(B.CLOUD, 'Cloud', [38, 38, 38], 'map');

export const blockOf = (id: number): BlockDef | undefined => BLOCKS[id];

/** the block items you can hold and place */
export type BlockItem = 'wool' | 'planks' | 'brick' | 'glass' | 'obsidian';
export const ITEM_BLOCK: Record<BlockItem, number> = { wool: B.WOOL, planks: B.PLANKS, brick: B.BRICK, glass: B.GLASS, obsidian: B.OBSIDIAN };
export const isBlockItem = (k: string): k is BlockItem => k in ITEM_BLOCK;
/** the block a held item puts down (wool takes your team colour) */
export const blockFor = (k: BlockItem, team: number): number => k === 'wool' ? B.WOOL + team : ITEM_BLOCK[k];
/** the item a placed block came from (refunds when the sim says no) */
export function itemOf(id: number): BlockItem | null {
    const d = BLOCKS[id]; if (!d) return null;
    return d.kind === 'wool' || d.kind === 'planks' || d.kind === 'brick' || d.kind === 'glass' || d.kind === 'obsidian' ? d.kind : null;
}

/** how long (seconds) breaking a block takes: by hand, or with the right tool (tiers 1-4) */
export interface BreakInfo { hand: number; sword?: number; tool?: 'shears' | 'axe' | 'pick'; t?: readonly number[] }
export const BREAK: Record<Exclude<BlockKind, 'map'>, BreakInfo> = {
    wool: { hand: 1.0, sword: 0.6, tool: 'shears', t: [0.22, 0.22, 0.22, 0.22] },
    planks: { hand: 2.6, tool: 'axe', t: [1.2, 0.85, 0.55, 0.35] },
    brick: { hand: 7.5, tool: 'pick', t: [1.6, 1.05, 0.7, 0.45] },
    glass: { hand: 0.45 },
    obsidian: { hand: 60, tool: 'pick', t: [30, 22, 16, 9] },
    bed: { hand: 0.8 },
};
export const FIREBALL_BREAKS: Partial<Record<BlockKind, true>> = { wool: true, planks: true };
export const TNT_BREAKS: Partial<Record<BlockKind, true>> = { wool: true, planks: true, brick: true };

// ---------- resources ----------
export type Res = 'iron' | 'gold' | 'dia' | 'em';
export const RES_KEYS: readonly Res[] = ['iron', 'gold', 'dia', 'em'];
export const RES: Record<Res, { n: string; col: string; tile: number }> = {
    iron: { n: 'Iron', col: '#e6e8eb', tile: 13 }, gold: { n: 'Gold', col: '#ffd23f', tile: 14 }, dia: { n: 'Diamond', col: '#5ce1e6', tile: 15 }, em: { n: 'Emerald', col: '#3ddc5c', tile: 16 },
};

/** sword: wood, stone, iron, diamond */
export const TIER_COL = ['#a5793e', '#9a9a9a', '#e8eaee', '#5ce1e6'];
/** pickaxe: wood, iron, gold, diamond */
export const TOOL_COL = ['', '#a5793e', '#e8eaee', '#ffd23f', '#5ce1e6'];
/** axe: wood, stone, iron, diamond */
export const AXE_COL = ['', '#a5793e', '#9a9a9a', '#e8eaee', '#5ce1e6'];
/** chain, iron, diamond (leather is your team colour) */
export const ARMOR_COL = ['', '#8d949c', '#e3e6ea', '#5ce1e6'];

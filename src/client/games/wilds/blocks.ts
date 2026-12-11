// Wobble Wilds' blocks, items, tools and recipes. Pure data and a few helpers: no three.js, no DOM.
//
// Block ids are below 128 and every block is also an item (the same id). Other items start at 128.
// Everything here is Wobble Wilds' own: soft candy-coloured blocks, ores of copper, gold and wobblite,
// jelly that bounces you, lanterns, and the kiln. Recipes are a list you pick from, not a grid.

export const B = {
    AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, GRAVEL: 5, WATER: 6, LOG: 7, LEAVES: 8, PLANKS: 9,
    RUBBLE: 10, GLASS: 11, BRICK: 12, SNOW: 13, ICE: 14, PINE_LOG: 15, PINE_LEAVES: 16, CACTUS: 17, SANDSTONE: 18,
    COAL_ORE: 19, COPPER_ORE: 20, GOLD_ORE: 21, GEM_ORE: 22, CORE: 23, BENCH: 24, KILN: 25, LANTERN: 26, JELLY: 27,
    WOOL_W: 28, WOOL_P: 29, WOOL_M: 30, WOOL_S: 31, COPPER_BLOCK: 32, GOLD_BLOCK: 33, GEM_BLOCK: 34, CLAY: 35, TERRACOTTA: 36,
    SNOWY_GRASS: 37, PINE_PLANKS: 38,
    FLOWER_Y: 40, FLOWER_P: 41, TALLGRASS: 42, MUSHROOM: 43, BUSH: 44,
} as const;

/** how a block is drawn and how you collide with it */
export type Shape = 'cube' | 'plant' | 'water' | 'glass';
export type ToolKind = 'pick' | 'axe' | 'shovel' | 'sword';

export interface BlockDef {
    id: number; n: string;
    /** atlas tiles: top, side, bottom */
    tex: readonly [number, number, number];
    shape: Shape;
    /** stops you walking through it */
    solid: boolean;
    /** hides the faces of the blocks next to it */
    opaque: boolean;
    /** seconds to break by hand; -1 = can't be broken */
    hard: number;
    /** the tool that breaks it fast */
    tool: ToolKind | null;
    /** pick tier needed to get anything from it (0 wood, 1 stone, 2 copper, 3 wobblite); -1 = anything works */
    tier: number;
    /** what you get: [item, count]; null = itself; [] = nothing */
    drop: readonly (readonly [number, number])[] | null;
    /** lights itself up */
    glow?: boolean;
    /** bounces you back up */
    bounce?: boolean;
    /** hurts you to touch */
    prickly?: boolean;
}

export const BLOCKS: (BlockDef | undefined)[] = [];
function blk(id: number, n: string, tex: [number, number, number], hard: number, tool: ToolKind | null, o: Partial<BlockDef> = {}): void {
    BLOCKS[id] = { id, n, tex, shape: 'cube', solid: true, opaque: true, hard, tool, tier: -1, drop: null, ...o };
}
const plant = (id: number, n: string, t: number, o: Partial<BlockDef> = {}) => blk(id, n, [t, t, t], 0, null, { shape: 'plant', solid: false, opaque: false, ...o });

blk(B.GRASS, 'Turf', [0, 1, 2], 0.9, 'shovel', { drop: [[B.DIRT, 1]] });
blk(B.DIRT, 'Dirt', [2, 2, 2], 0.75, 'shovel');
blk(B.STONE, 'Stone', [3, 3, 3], 6, 'pick', { tier: 0, drop: [[B.RUBBLE, 1]] });
blk(B.SAND, 'Sand', [4, 4, 4], 0.75, 'shovel');
blk(B.GRAVEL, 'Gravel', [5, 5, 5], 0.9, 'shovel');
blk(B.WATER, 'Water', [6, 6, 6], -1, null, { shape: 'water', solid: false, opaque: false });
blk(B.LOG, 'Log', [8, 7, 8], 3, 'axe');
blk(B.LEAVES, 'Leaves', [9, 9, 9], 0.35, null, { drop: [] });
blk(B.PLANKS, 'Planks', [10, 10, 10], 3, 'axe');
blk(B.RUBBLE, 'Rubble', [11, 11, 11], 6.5, 'pick', { tier: 0 });
blk(B.GLASS, 'Glass', [12, 12, 12], 0.4, null, { shape: 'glass', opaque: false, drop: [] });
blk(B.BRICK, 'Stone Brick', [13, 13, 13], 7, 'pick', { tier: 0 });
blk(B.SNOW, 'Snow', [14, 14, 14], 0.4, 'shovel');
blk(B.ICE, 'Ice', [16, 16, 16], 0.7, 'pick', { shape: 'glass', opaque: false, drop: [] });
blk(B.PINE_LOG, 'Pine Log', [8, 17, 8], 3, 'axe');
blk(B.PINE_LEAVES, 'Pine Needles', [18, 18, 18], 0.35, null, { drop: [] });
blk(B.CACTUS, 'Cactus', [20, 19, 20], 0.6, null, { prickly: true });
blk(B.SANDSTONE, 'Sandstone', [48, 21, 48], 4, 'pick', { tier: 0 });
blk(B.COAL_ORE, 'Coal Ore', [22, 22, 22], 8, 'pick', { tier: 0 });
blk(B.COPPER_ORE, 'Copper Ore', [23, 23, 23], 9, 'pick', { tier: 1 });
blk(B.GOLD_ORE, 'Gold Ore', [24, 24, 24], 10, 'pick', { tier: 2 });
blk(B.GEM_ORE, 'Wobblite Ore', [25, 25, 25], 11, 'pick', { tier: 2 });
blk(B.CORE, 'Corestone', [26, 26, 26], -1, null);
blk(B.BENCH, 'Workbench', [27, 28, 10], 3.5, 'axe');
blk(B.KILN, 'Kiln', [47, 29, 47], 8, 'pick', { tier: 0 });
blk(B.LANTERN, 'Lantern', [31, 31, 31], 0.3, null, { glow: true });
blk(B.JELLY, 'Jelly', [32, 32, 32], 0.6, null, { bounce: true });
blk(B.WOOL_W, 'Cream Fluff', [33, 33, 33], 1.2, null);
blk(B.WOOL_P, 'Pink Fluff', [34, 34, 34], 1.2, null);
blk(B.WOOL_M, 'Mint Fluff', [35, 35, 35], 1.2, null);
blk(B.WOOL_S, 'Sky Fluff', [36, 36, 36], 1.2, null);
blk(B.COPPER_BLOCK, 'Copper Block', [37, 37, 37], 9, 'pick', { tier: 1 });
blk(B.GOLD_BLOCK, 'Gold Block', [38, 38, 38], 9, 'pick', { tier: 2 });
blk(B.GEM_BLOCK, 'Wobblite Block', [39, 39, 39], 10, 'pick', { tier: 2, glow: true });
blk(B.CLAY, 'Clay', [40, 40, 40], 0.9, 'shovel');
blk(B.TERRACOTTA, 'Terracotta', [41, 41, 41], 5, 'pick', { tier: 0 });
blk(B.SNOWY_GRASS, 'Snowy Turf', [14, 15, 2], 0.9, 'shovel', { drop: [[B.DIRT, 1]] });
blk(B.PINE_PLANKS, 'Pine Planks', [30, 30, 30], 3, 'axe');
plant(B.FLOWER_Y, 'Buttercup', 42);
plant(B.FLOWER_P, 'Pinkbell', 43);
plant(B.TALLGRASS, 'Tall Grass', 44, { drop: [] });
plant(B.MUSHROOM, 'Glowcap', 45, { glow: true });
plant(B.BUSH, 'Berry Bush', 46, { drop: [[129 /* berries */, 2]] });

export const blockOf = (id: number): BlockDef | undefined => BLOCKS[id];
export const isSolid = (id: number): boolean => !!id && !!BLOCKS[id]?.solid;
export const isOpaque = (id: number): boolean => !!id && !!BLOCKS[id]?.opaque;
/** can a block go into this cell (air, water and plants get replaced) */
export const replaceable = (id: number): boolean => !id || id === B.WATER || BLOCKS[id]?.shape === 'plant';

// ---------- items ----------
export const I = {
    STICK: 128, BERRIES: 129, JAM: 130, COAL: 131, COPPER: 132, GOLD: 133, GEM: 134, GOO: 135, STEW: 136,
} as const;

/** tool tiers: wood, stone, copper, wobblite */
export const TIERS = ['Wooden', 'Stone', 'Copper', 'Wobblite'] as const;
export const TIER_COL = ['#c08a4a', '#9aa0a8', '#e07a3c', '#c86bff'] as const;
/** how much faster the right tool digs, by tier */
export const TIER_SPEED = [2, 4, 6.5, 10] as const;
const TOOL_KINDS: readonly ToolKind[] = ['pick', 'axe', 'shovel', 'sword'];
const TOOL_NAME: Record<ToolKind, string> = { pick: 'Pickaxe', axe: 'Axe', shovel: 'Shovel', sword: 'Sword' };
/** sword damage by tier (a fist does 1) */
export const SWORD_DMG = [4, 5, 6, 8] as const;
/** uses before a tool breaks, by tier */
export const TOOL_USES = [60, 130, 250, 1500] as const;

export const toolId = (kind: ToolKind, tier: number): number => 160 + TOOL_KINDS.indexOf(kind) * 4 + tier;
export function toolOf(id: number): { kind: ToolKind; tier: number } | null {
    if (id < 160 || id >= 176) return null;
    return { kind: TOOL_KINDS[Math.floor((id - 160) / 4)]!, tier: (id - 160) % 4 };
}

export interface ItemDef {
    id: number; n: string;
    /** how many fit in one slot */
    stack: number;
    /** food points it gives back */
    food?: number;
}

export const ITEMS: (ItemDef | undefined)[] = [];
for (const b of BLOCKS) if (b) ITEMS[b.id] = { id: b.id, n: b.n, stack: 64 };
const item = (id: number, n: string, o: Partial<ItemDef> = {}) => { ITEMS[id] = { id, n, stack: 64, ...o }; };
item(I.STICK, 'Stick'); item(I.BERRIES, 'Berries', { food: 3 }); item(I.JAM, 'Berry Jam', { food: 8, stack: 16 });
item(I.COAL, 'Coal'); item(I.COPPER, 'Copper Bar'); item(I.GOLD, 'Gold Bar'); item(I.GEM, 'Wobblite');
item(I.GOO, 'Gloom Goo'); item(I.STEW, 'Glowcap Stew', { food: 7, stack: 8 });
for (const k of TOOL_KINDS) for (let t = 0; t < 4; t++) item(toolId(k, t), `${TIERS[t]} ${TOOL_NAME[k]}`, { stack: 1 });

export const itemOf = (id: number): ItemDef | undefined => ITEMS[id];
export const itemName = (id: number): string => ITEMS[id]?.n ?? '?';
export const isBlock = (id: number): boolean => id > 0 && id < 128 && !!BLOCKS[id];
/** blocks you can't hold (water, corestone) */
export const placeable = (id: number): boolean => isBlock(id) && id !== B.WATER && id !== B.CORE;

// ---------- breaking ----------
/** seconds to break `id` holding `held` (0 = at once, Infinity = can't) */
export function breakTime(id: number, held: number): number {
    const b = BLOCKS[id]; if (!b || b.hard < 0) return Infinity;
    if (b.hard === 0) return 0;
    const t = toolOf(held);
    let s = b.hard;
    if (t && b.tool && t.kind === b.tool) s /= TIER_SPEED[t.tier]!;
    else if (t?.kind === 'sword' && (id === B.LEAVES || id === B.PINE_LEAVES || id === B.CACTUS)) s /= 2;
    if (b.tier >= 0 && !canHarvest(id, held)) s *= 3;
    return s;
}

/** does breaking it with `held` give you anything */
export function canHarvest(id: number, held: number): boolean {
    const b = BLOCKS[id]; if (!b) return false;
    if (b.tier < 0) return true;
    const t = toolOf(held);
    return !!t && t.kind === 'pick' && t.tier >= b.tier;
}

/** what breaking it gives; `roll` (0..1) decides the chancy drops (leaves give berries sometimes) */
export function dropsOf(id: number, held: number, roll: number): [number, number][] {
    const b = BLOCKS[id]; if (!b || !canHarvest(id, held)) return [];
    if ((id === B.LEAVES) && roll < 0.08) return [[I.BERRIES, 1]];
    if ((id === B.LEAVES || id === B.PINE_LEAVES) && roll > 0.94) return [[I.STICK, 1]];
    if (id === B.COAL_ORE) return [[I.COAL, 1 + (roll > 0.7 ? 1 : 0)]];
    if (id === B.GEM_ORE) return [[I.GEM, 1]];
    if (b.drop) return b.drop.map(([a, n]) => [a, n]);
    return [[id, 1]];
}

// ---------- recipes ----------
/** where you have to be: anywhere, next to a workbench, or next to a kiln */
export type Station = 'hand' | 'bench' | 'kiln';
export interface Recipe { id: string; out: readonly [number, number]; need: readonly (readonly [number, number])[]; at: Station }

const R: Recipe[] = [];
const rec = (out: [number, number], need: [number, number][], at: Station = 'hand') => R.push({ id: `${out[0]}:${need.map((x) => x.join('x')).join('+')}`, out, need, at });

rec([B.PLANKS, 4], [[B.LOG, 1]]);
rec([B.PINE_PLANKS, 4], [[B.PINE_LOG, 1]]);
rec([I.STICK, 4], [[B.PLANKS, 2]]);
rec([I.STICK, 4], [[B.PINE_PLANKS, 2]]);
rec([B.BENCH, 1], [[B.PLANKS, 4]]);
rec([B.BENCH, 1], [[B.PINE_PLANKS, 4]]);
rec([B.LANTERN, 2], [[I.COAL, 1], [I.STICK, 1]]);
rec([I.STEW, 1], [[B.MUSHROOM, 3]]);
// tools at the workbench: wood, stone (rubble), copper and wobblite
const MAT: readonly number[] = [B.PLANKS, B.RUBBLE, I.COPPER, I.GEM];
for (let t = 0; t < 4; t++) {
    const m = MAT[t]!;
    rec([toolId('pick', t), 1], [[m, 3], [I.STICK, 2]], 'bench');
    rec([toolId('axe', t), 1], [[m, 3], [I.STICK, 2]], 'bench');
    rec([toolId('shovel', t), 1], [[m, 1], [I.STICK, 2]], 'bench');
    rec([toolId('sword', t), 1], [[m, 2], [I.STICK, 1]], 'bench');
}
rec([B.KILN, 1], [[B.RUBBLE, 8]], 'bench');
rec([B.BRICK, 4], [[B.STONE, 4]], 'bench');
rec([B.SANDSTONE, 4], [[B.SAND, 4]], 'bench');
rec([B.JELLY, 2], [[I.GOO, 4]], 'bench');
rec([B.COPPER_BLOCK, 1], [[I.COPPER, 9]], 'bench');
rec([B.GOLD_BLOCK, 1], [[I.GOLD, 9]], 'bench');
rec([B.GEM_BLOCK, 1], [[I.GEM, 9]], 'bench');
rec([B.WOOL_P, 1], [[B.WOOL_W, 1], [B.FLOWER_P, 1]], 'bench');
rec([B.WOOL_S, 1], [[B.WOOL_W, 1], [I.BERRIES, 1]], 'bench');
rec([B.WOOL_M, 1], [[B.WOOL_W, 1], [B.FLOWER_Y, 1]], 'bench');
// the kiln: ores need a lump of coal
rec([I.COPPER, 1], [[B.COPPER_ORE, 1], [I.COAL, 1]], 'kiln');
rec([I.GOLD, 1], [[B.GOLD_ORE, 1], [I.COAL, 1]], 'kiln');
rec([B.GLASS, 1], [[B.SAND, 1]], 'kiln');
rec([B.STONE, 1], [[B.RUBBLE, 1]], 'kiln');
rec([B.TERRACOTTA, 1], [[B.CLAY, 1]], 'kiln');
rec([I.JAM, 1], [[I.BERRIES, 3]], 'kiln');
rec([I.COAL, 1], [[B.LOG, 2]], 'kiln');

export const RECIPES: readonly Recipe[] = R;
export const recipe = (id: string): Recipe | undefined => R.find((r) => r.id === id);

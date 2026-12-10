// What content is made of: the shapes of units, enemies, maps, acts, worlds and modifiers.
// Content files in ../content fill these in; the rules in this folder read them. Pure types and a few helpers.

export type Rarity = 'rare' | 'epic' | 'legendary' | 'mythic';
/** Physical or Magic: buffs, debuffs and resistances refer to schools. 'none' for farms. */
export type School = 'phys' | 'magic' | 'none';
/** decides which status effects a unit applies, and matters against enemies that carry an element */
export type Element = 'fire' | 'frost' | 'storm' | 'shadow' | 'light' | 'void' | 'none';
/** ground: beside the path. hill: on raised pads. any: either. */
export type Terrain = 'ground' | 'hill' | 'any';
export type TargetMode = 'first' | 'last' | 'strongest' | 'weakest' | 'closest';
export const TARGET_MODES: readonly TargetMode[] = ['first', 'last', 'strongest', 'weakest', 'closest'];

// ---------- attacks ----------
/**
 * Where an attack lands, from the unit toward its target.
 * single: the target. circle: everything within `radius` of the target. cone: everything in range within
 * `angle` degrees of the line to the target. line: everything in range within `width` of that line.
 * full: everything in range (or `targets` separate targets, if set).
 * curve: a bolt that follows the graph of a function (see curve.ts), turned to pass through the target;
 * everything within `width` of the graph and within range is hit. `amp` is how far sideways it swings, in studs.
 */
export type Shape =
    | { kind: 'single' }
    | { kind: 'circle'; radius: number }
    | { kind: 'cone'; angle: number }
    | { kind: 'line'; width: number }
    | { kind: 'full' }
    | { kind: 'curve'; fn: CurveFn; width: number; amp: number };

/** the functions a curve attack can follow, from a straight line up (see curve.ts) */
export type CurveFn = 'linear' | 'quadratic' | 'cubic' | 'quartic' | 'sine' | 'xsine' | 'chirp';

// ---------- status effects (set-ups) ----------
/** `every`: applied on every Nth attack (1 or missing = every attack). Deterministic on purpose: no dice (a dozer's `sleep` is the one seeded roll). */
export type EffectSpec =
    | { kind: 'chill'; slow: number; dur: number; freezeAt: number; freezeDur: number; every?: number }
    | { kind: 'stun'; dur: number; every?: number }
    | { kind: 'burn'; mult: number; dur: number; every?: number }
    | { kind: 'bleed'; mult: number; dur: number; every?: number }
    | { kind: 'shock'; dur: number; every?: number }
    | { kind: 'armorBreak'; amount: number; dur: number; every?: number }
    | { kind: 'voidMark'; amount: number; dur: number; every?: number }
    | { kind: 'knockback'; dist: number; every?: number };
export type EffectKind = EffectSpec['kind'];

/** states an enemy can be in, that pay-offs look for */
export type EnemyState = 'stunned' | 'frozen' | 'knocked' | 'chilled' | 'burning' | 'bleeding' | 'shocked' | 'broken' | 'marked';

// ---------- pay-offs ----------
export type PayoffSpec =
    /** more damage against enemies in any of these states */
    | { kind: 'vsState'; states: EnemyState[]; bonus: number }
    /** more damage against enemies with this trait */
    | { kind: 'vsTrait'; trait: EnemyTrait; bonus: number }
    /** a hit on a Shocked enemy sets it off: `bonus` × the hit again, to it and to `arcs` enemies nearby */
    | { kind: 'detonate'; bonus: number; arcs: number };

// ---------- auras (supports) ----------
export type AuraSpec =
    /** units of a school (or all) within range: more damage, faster attacks */
    | { kind: 'buff'; school: School | 'all'; damage?: number; speed?: number }
    /** burns on enemies within range do more */
    | { kind: 'burnAmp'; amount: number }
    /** upgrades of units within range cost less */
    | { kind: 'discount'; amount: number };

/** one level of a unit: index 0 is placing it, 1..6 its upgrades, 7 (Rares only) its awakening. Missing fields carry over from the level before. */
export interface UnitLevel {
    /** cash to reach this level (index 0: to place) */
    cost: number;
    damage?: number;
    /** seconds between attacks */
    cooldown?: number;
    range?: number;
    shape?: Shape;
    /** hits per attack on each enemy it reaches (pellets, combos): shields lose one point per hit */
    hits?: number;
    /** with shape 'full': how many separate targets (bolts) */
    targets?: number;
    /** can hit flying enemies (Hill units always can) */
    hybrid?: boolean;
    /** replaces the effects of the level before */
    applies?: EffectSpec[];
    payoffs?: PayoffSpec[];
    auras?: AuraSpec[];
    /** cash at the end of every wave (farms) */
    income?: number;
    /** base HP restored at the end of every wave */
    heal?: number;
    /**
     * stash units: `income` goes into a stash on the unit instead of the wallet (the owner harvests it),
     * which holds `waves` waves of income; every hit gets `scale` × the stash added to its damage
     */
    stash?: { waves: number; scale: number };
    /** a summoned fighter: out for `duration` seconds, then `cooldown` seconds from the cast until the next cast */
    ability?: { cooldown: number; duration: number };
    /**
     * dozers: after each attack, a `chance` (0..1) of falling asleep for `dur` seconds, doing nothing meanwhile.
     * The one roll in a unit: seeded by the match, the unit and its attack count, so every client agrees.
     */
    sleep?: { chance: number; dur: number };
    /** what this level adds, in a few words, for the upgrade card */
    note?: string;
}

/** how a unit is drawn: the view reads this, the rules don't */
export interface UnitLook {
    /** main and second colour of the outfit */
    col: string;
    col2: string;
    hair: string;
    weapon: 'katana' | 'bow' | 'sapling' | 'abacus' | 'staff' | 'fists' | 'kunai' | 'orb' | 'gauntlets' | 'fan' | 'cannon' | 'lance' | 'parasol' | 'hammer' | 'halo' | 'scythe' | 'chalk';
    /** a glow round the unit, for the rarer ones */
    aura?: string;
    /** a modelled unit: its file in public/defense/units/ (see docs/adding-a-unit.md), drawn instead of boxes */
    model?: string;
}

export interface UnitDef {
    id: string;
    name: string;
    /** the epithet after the name: "Wandering Blade" */
    title: string;
    rarity: Rarity;
    school: School;
    element: Element;
    terrain: Terrain;
    /** copies one player may place */
    cap: number;
    role: string;
    /** one line for the unit card */
    blurb: string;
    levels: UnitLevel[];
    /** the 8th level unlocked by awakening (Rares only) */
    awaken?: UnitLevel & {
        name: string;
        /** the world material awakening takes (a world's `material.id`), so the unit sends players to that world */
        mat: string;
    };
    look: UnitLook;
    /** 'farm', 'stash' and 'support' units are balanced by their own rules, not by damage */
    kind?: 'damage' | 'farm' | 'support' | 'stash';
    /** the fruit the tree grows at each level (cosmetic; stash units) */
    fruit?: readonly string[];
}

// ---------- enemies ----------
export type EnemyTrait = 'fast' | 'tank' | 'regen' | 'splitter' | 'shielded' | 'armored' | 'fireborn' | 'frostborn' | 'flying' | 'healer' | 'boss';

export interface EnemyPhase {
    /** starts when HP falls to this fraction */
    at: number;
    say?: string;
    regen?: number;
    shield?: number;
    flying?: boolean;
    speed?: number;
    /** summons `count` of `enemy` every `every` seconds while this phase lasts */
    summon?: { enemy: string; count: number; every: number };
}

export interface EnemyLook {
    body: 'grunt' | 'runner' | 'brute' | 'troll' | 'imp' | 'guard' | 'mech' | 'biker' | 'drone' | 'wisp' | 'spirit' | 'monk' | 'kite' | 'oni' | 'shogun' | 'dragon';
    col: string;
    col2: string;
    /** drawn bigger or smaller than its kind */
    scale?: number;
    /** a modelled enemy: its file in public/defense/enemies/ (see docs/adding-an-enemy.md), drawn instead of boxes */
    model?: string;
}

export interface EnemyDef {
    id: string;
    name: string;
    hp: number;
    /** studs a second */
    speed: number;
    /** base HP it takes when it gets through */
    leak: number;
    /** cash for killing it */
    cash: number;
    /** how much of a wave's budget it uses (waves are filled up to a budget) */
    threat: number;
    traits: EnemyTrait[];
    /** HP a second as a fraction of max HP */
    regen?: number;
    /** shield points: each hit takes one and does no damage */
    shield?: number;
    /** heals enemies within `radius`: `rate` of their max HP a second */
    heals?: { rate: number; radius: number };
    /** on death */
    split?: { enemy: string; count: number };
    phases?: EnemyPhase[];
    look: EnemyLook;
}

// ---------- maps ----------
export type Pt = readonly [number, number];
export interface Rect { x0: number; z0: number; x1: number; z1: number }

export interface MapDef {
    id: string;
    /** each path runs from where enemies come in to the gate. Points are [x, z]. */
    paths: Pt[][];
    /** half the width of a path: no units on it */
    pathHalf: number;
    /** raised pads where Hill units go */
    hills: Rect[];
    /** where nothing may be placed (water, houses) */
    blocked: Rect[];
    /** the playable area */
    bounds: Rect;
    /** where players appear */
    spawn: Pt;
}

// ---------- acts and worlds ----------
export interface WaveGroup { enemy: string; count: number; gap: number; delay: number; path?: number }
export interface WaveDef { groups: WaveGroup[] }

/** the enemies an act draws its waves from */
export interface PoolEntry { enemy: string; weight: number; from?: number }

export interface ActDef {
    id: string;
    name: string;
    waves: number;
    /** the enemies waves are made of, from wave `from` on */
    pool: PoolEntry[];
    /** the final wave's boss */
    boss?: string;
    /** a new kind of enemy this act introduces, shown at the start */
    intro?: string;
    /** HP multiplier for every enemy in this act */
    hp: number;
    /** wave budget: first wave, and growth per wave */
    budget: [number, number];
    /** written-out waves instead of generated ones (optional) */
    script?: WaveDef[];
    /** feat ids from content/feats */
    feats: string[];
}

export interface WorldDef {
    id: string;
    index: number;
    name: string;
    blurb: string;
    map: MapDef;
    acts: ActDef[];
    /** a rule on every match in this world (a modifier id), e.g. Updraft */
    rule?: string;
    /** what Infinite draws from, and its bosses every 10 waves */
    infinite: { pool: PoolEntry[]; bosses: string[] };
    /** the material act 6 and this world's challenges drop, for awakening */
    material: { id: string; name: string; col: string };
    look: { ground: string; ground2: string; path: string; hill: string; sky: [string, string]; fog: string; accent: string };
    /** cash: at the start, and after each wave (grows by the second number each wave) */
    cash: { start: number; wave: [number, number] };
}

// ---------- modifiers (challenges, Heat curses, world rules) ----------
export interface ModifierDef {
    id: string;
    name: string;
    desc: string;
    /** added to the reward bonus */
    bonus: number;
    enemyHp?: number;
    enemySpeed?: number;
    bossHp?: number;
    cost?: number;
    range?: number;
    hillRange?: number;
    waveCash?: number;
    /** base HP multiplier */
    baseHp?: number;
    noFarms?: boolean;
    noControl?: boolean;
    allFlying?: boolean;
    /** team slots usable (of 6) */
    slots?: number;
    /** placements per player at once */
    maxPlaced?: number;
    /** levels, stars, traits and mastery switched off */
    basics?: boolean;
    /** fewer hill pads (a share of them kept) */
    hillsKept?: number;
}

export const RARITY_ORDER: readonly Rarity[] = ['rare', 'epic', 'legendary', 'mythic'];
export const rarityRank = (r: Rarity): number => RARITY_ORDER.indexOf(r);

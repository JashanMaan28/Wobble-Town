// The match state: everything the rules read and change. Plain data plus references to content definitions.
// Every client in a co-op match runs the same state from the same commands (see ../net); the sim corrects
// drift now and then. No three.js, no DOM.

import type { ActDef, EnemyDef, MapDef, UnitDef, WorldDef, EnemyTrait, TargetMode } from './defs';
import type { Path } from './path';
import type { Rng } from './rng';
import type { Rules } from './rules';
import type { Loadout, UnitStats } from './stats';

/** where the rules find content: units and enemies by id */
export interface Catalog {
    unit(id: string): UnitDef | undefined;
    enemy(id: string): EnemyDef | undefined;
}

export interface PlayerState {
    id: string;
    name: string;
    cash: number;
    /** the team slots this player brought (already cut to the rules' slot count) */
    team: Loadout[];
    /** voted to skip to the next wave */
    skip: boolean;
}

export interface Placed {
    uid: number;
    owner: string;
    slot: number;
    def: UnitDef;
    load: Loadout;
    x: number;
    z: number;
    /** upgrade level: 0 = just placed */
    level: number;
    /** everything paid for it so far (for selling) */
    spent: number;
    /** seconds until it attacks again */
    cd: number;
    mode: TargetMode;
    /** attacks so far (effects with `every` count these) */
    attacks: number;
    stats: UnitStats;
    /** from supports in range, worked out when units change */
    buff: { damage: number; speed: number };
    /** the best upgrade discount from a support in range */
    discount: number;
    kills: number;
    takedowns: number;
    dealt: number;
    /** facing angle, for drawing */
    face: number;
    /** stash units: cash grown in the tree, not yet harvested */
    stash: number;
    /** stash units: seconds until the summon can be cast again */
    abil: number;
    /** stash units: seconds the summoned fighter stays out */
    active: number;
    /** dozers: seconds left asleep (0 = awake) */
    sleep: number;
}

export interface Dot { uid: number; src: string; dps: number; t: number }

export interface Status {
    chillN: number; chillWin: number; slowT: number; slow: number;
    frozenT: number; freezeCd: number;
    stunT: number; stunCd: number;
    knockCd: number; knockedT: number;
    burns: Dot[]; bleeds: Dot[];
    shockT: number; detCd: number;
    breakT: number; breakAmt: number;
    markT: number; markAmt: number;
}

export interface Enemy {
    id: number;
    def: EnemyDef;
    path: number;
    dist: number;
    hp: number;
    max: number;
    shield: number;
    flying: boolean;
    regen: number;
    /** studs a second before slows */
    speed: number;
    traits: ReadonlySet<EnemyTrait>;
    boss: boolean;
    /** boss phase reached (index into def.phases, -1 = none yet) */
    phase: number;
    summonT: number;
    st: Status;
    x: number;
    z: number;
    /** units that have hit it (uids), for takedowns */
    hitBy: number[];
    /** the last unit that hurt it: the kill is theirs */
    lastBy: number;
    /** the HP multiplier it was spawned with (its children get the same) */
    scale: number;
    wave: number;
    dead: boolean;
}

export interface Spawn { at: number; enemy: string; path: number; hp: number; boss: boolean; wave: number }

/** what happened, for the view and the sound: drained by whoever draws the match */
export type MatchEvent =
    | { k: 'hit'; uid: number; eid: number; x: number; z: number; tx: number; tz: number; shape: string }
    | { k: 'die'; eid: number; x: number; z: number; boss: boolean; by: string | null }
    | { k: 'leak'; eid: number; dmg: number }
    | { k: 'place' | 'upgrade' | 'sell' | 'summon' | 'collect' | 'sleep' | 'wake'; uid: number; owner: string }
    | { k: 'fx'; what: 'freeze' | 'stun' | 'detonate' | 'knock' | 'shield' | 'phase'; eid: number; x: number; z: number }
    | { k: 'wave'; wave: number; boss: boolean; intro: string | null }
    | { k: 'cash'; owner: string; amount: number; why: 'wave' | 'skip' | 'kill' | 'farm' }
    | { k: 'end'; won: boolean };

/** what a match did, for rewards, feats and quests */
export interface MatchReport {
    won: boolean;
    waves: number;
    leaks: number;
    kills: number;
    bossKills: number;
    skips: number;
    seconds: number;
    /** per player: unit ids placed, most placed at once, farms placed */
    players: Record<string, { units: string[]; maxPlaced: number; farms: number; kills: number; takedowns: Record<string, number> }>;
    /** effects applied, by kind */
    effects: Record<string, number>;
}

export interface MatchOpts {
    world: WorldDef;
    /** null = Infinite */
    act: ActDef | null;
    hard: boolean;
    seed: number;
    players: { id: string; name: string; team: Loadout[] }[];
    rules: Rules;
    catalog: Catalog;
}

export interface State {
    readonly o: MatchOpts;
    readonly rules: Rules;
    readonly map: MapDef;
    readonly paths: Path[];
    /** the hill pads in play (some may be closed by a rule) */
    readonly hills: MapDef['hills'];
    rng: Rng;
    t: number;
    tick: number;
    phase: 'prep' | 'run' | 'won' | 'lost';
    /** the wave running now (1-based; 0 before the first) */
    wave: number;
    /** waves in the act, or 0 for Infinite */
    waves: number;
    /** when the next wave starts by itself */
    nextAt: number;
    /** the current wave has finished spawning */
    spawned: boolean;
    spawns: Spawn[];
    enemies: Enemy[];
    units: Placed[];
    /** the same units by uid */
    byUid: Map<number, Placed>;
    players: PlayerState[];
    base: number;
    baseMax: number;
    nextId: number;
    events: MatchEvent[];
    report: MatchReport;
    /** units changed since supports were last worked out */
    dirty: boolean;
}

export const PREP_TIME = 20;
/** seconds after a wave is cleared before the next one starts */
export const BREATHER = 4;
/** the longest a wave waits for the last one to be cleared, after it finished spawning */
export const WAVE_TIMEOUT = 30;
export const BASE_HP = 100;
/** enemy HP grows with each extra player */
export const PER_PLAYER_HP = 0.65;

// What the lobby and the menus need to know about Wobble Strike without loading the game: the agents' names and
// looks, the modes and the maps. Small on purpose (def.ts imports it, so it's in the main bundle).

// Each agent's and map's icon is the raw SVG text of one icon (src/client/icons), never an emoji. This file is in the
// main bundle (def.ts uses it for the lobby's picks), so only these eight small icons come along.
import i_jolt from '@phosphor-icons/core/fill/lightning-fill.svg?raw';
import i_nyx from '@phosphor-icons/core/fill/moon-stars-fill.svg?raw';
import i_mira from '@phosphor-icons/core/fill/leaf-fill.svg?raw';
import i_hawk from '@phosphor-icons/core/fill/bird-fill.svg?raw';
import i_ember from '@phosphor-icons/core/fill/fire-fill.svg?raw';
import i_grit from '@phosphor-icons/core/fill/wrench-fill.svg?raw';
import i_ridge from '@phosphor-icons/core/fill/buildings-fill.svg?raw';
import i_sand from '@phosphor-icons/core/fill/cactus-fill.svg?raw';

export type AgentId = 'jolt' | 'nyx' | 'mira' | 'hawk' | 'ember' | 'grit';
export type ModeId = 'std' | 'quick' | 'tdm' | 'dm';
export type MapId = 'ridge' | 'sand';
export type Diff = 'easy' | 'normal' | 'hard';

export const AGENT_IDS: readonly AgentId[] = ['jolt', 'nyx', 'mira', 'hawk', 'ember', 'grit'];

export interface AgentInfo { name: string; role: string; /** raw SVG of its icon */ icon: string; color: string; blurb: string; abil: string }

export const AGENT_INFO: Record<AgentId, AgentInfo> = {
    jolt: { name: 'Jolt', role: 'Duelist', icon: i_jolt, color: '#ffd23f', blurb: 'Fast and slippery. Takes the first fight.', abil: 'C Hop Coil · Q Flare · E Surge · X Overdrive' },
    nyx: { name: 'Nyx', role: 'Controller', icon: i_nyx, color: '#9b7bff', blurb: 'Blocks sight lines with smoke and slows.', abil: 'C Slow Pool · Q Night Vial · E Dusk Orb · X Eclipse' },
    mira: { name: 'Mira', role: 'Sentinel', icon: i_mira, color: '#3bd97a', blurb: 'Holds a site with walls and alarms. Heals.', abil: 'C Rampart · Q Alarm · E Mend · X Sanctuary' },
    hawk: { name: 'Hawk', role: 'Initiator', icon: i_hawk, color: '#ff9f43', blurb: 'Finds enemies before the fight starts.', abil: 'C Static Dart · Q Glint Drone · E Scout Dart · X Sweep' },
    ember: { name: 'Ember', role: 'Duelist', icon: i_ember, color: '#ff5a3c', blurb: 'Burns enemies out of their corners.', abil: 'C Heatwave · Q Firebomb · E Smoke Puff · X Inferno' },
    grit: { name: 'Grit', role: 'Sentinel', icon: i_grit, color: '#5fb8ff', blurb: 'Gadgets that guard a site for you.', abil: 'C Stun Charge · Q Snare Mine · E Auto-Gun · X Gridlock' },
};

export interface ModeInfo {
    name: string; short: string; desc: string;
    /** plays in rounds (buy phase, sides, the Core) */
    rounds: boolean;
    core: boolean;
    /** credits and buying */
    econ: boolean;
    /** agents' abilities */
    abil: boolean;
    teams: boolean;
    /** rounds to win (Quick Plant) */
    first?: number;
    /** kills to win, and the time limit in seconds (no-round modes) */
    goal?: number;
    time?: number;
}

export const MODES: Record<ModeId, ModeInfo> = {
    std: { name: 'Standard', short: 'Standard', desc: 'Attack or defend the Core: attackers plant it on site A or B, defenders stop them or defuse it. Buy guns, shields and abilities every round. Sides swap at halftime.', rounds: true, core: true, econ: true, abil: true, teams: true },
    quick: { name: 'Quick Plant', short: 'Quick Plant', desc: 'A short plant/defuse match, first to 4. No buying: everyone gets the same random gun and full abilities every round.', rounds: true, core: true, econ: false, abil: true, teams: true, first: 4 },
    tdm: { name: 'Team Deathmatch', short: 'Team DM', desc: 'Two teams, instant respawns, free guns. First team to 80 kills wins. Abilities recharge over time.', rounds: false, core: false, econ: false, abil: true, teams: true, goal: 80, time: 600 },
    dm: { name: 'Deathmatch', short: 'Deathmatch', desc: 'Everyone for themselves, instant respawns, free guns, no abilities. First to 30 kills wins.', rounds: false, core: false, econ: false, abil: false, teams: false, goal: 30, time: 480 },
};

export const MAP_INFO: Record<MapId, { name: string; icon: string }> = {
    ridge: { name: 'Ridgepoint', icon: i_ridge },
    sand: { name: 'Sandstone', icon: i_sand },
};

export const isAgent = (v: unknown): v is AgentId => typeof v === 'string' && (AGENT_IDS as readonly string[]).includes(v);
export const isMode = (v: unknown): v is ModeId => v === 'std' || v === 'quick' || v === 'tdm' || v === 'dm';
export const isMap = (v: unknown): v is MapId => v === 'ridge' || v === 'sand';

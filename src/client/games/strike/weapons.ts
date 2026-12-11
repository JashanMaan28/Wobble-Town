// The guns, shields and agents' abilities, with the old game's hand-tuned numbers.
// dmg = [head, body, leg] up close; fall = [range in studs, multiplier past it]; spread / run / air in radians.

import { AGENT_INFO, type AgentId } from './info';
// the abilities' icons: raw SVG text, drawn with the kit's .wk-ico (never emoji)
import a_hopcoil from '@phosphor-icons/core/fill/arrow-fat-lines-up-fill.svg?raw';
import a_flare from '@phosphor-icons/core/fill/sparkle-fill.svg?raw';
import a_surge from '@phosphor-icons/core/fill/sneaker-move-fill.svg?raw';
import a_overdrive from '@phosphor-icons/core/fill/cloud-lightning-fill.svg?raw';
import a_slowpool from '@phosphor-icons/core/fill/drop-half-fill.svg?raw';
import a_nightvial from '@phosphor-icons/core/fill/flask-fill.svg?raw';
import a_duskorb from '@phosphor-icons/core/fill/cloud-fog-fill.svg?raw';
import a_eclipse from '@phosphor-icons/core/fill/eye-closed-fill.svg?raw';
import a_rampart from '@phosphor-icons/core/fill/wall-fill.svg?raw';
import a_alarm from '@phosphor-icons/core/fill/bell-ringing-fill.svg?raw';
import a_mend from '@phosphor-icons/core/fill/first-aid-fill.svg?raw';
import a_sanctuary from '@phosphor-icons/core/fill/shield-plus-fill.svg?raw';
import a_staticdart from '@phosphor-icons/core/fill/lightning-a-fill.svg?raw';
import a_glintdrone from '@phosphor-icons/core/fill/drone-fill.svg?raw';
import a_scoutdart from '@phosphor-icons/core/fill/target-fill.svg?raw';
import a_sweep from '@phosphor-icons/core/fill/broadcast-fill.svg?raw';
import a_heatwave from '@phosphor-icons/core/fill/flame-fill.svg?raw';
import a_firebomb from '@phosphor-icons/core/fill/bomb-fill.svg?raw';
import a_smokepuff from '@phosphor-icons/core/fill/cloud-fill.svg?raw';
import a_inferno from '@phosphor-icons/core/fill/meteor-fill.svg?raw';
import a_stuncharge from '@phosphor-icons/core/fill/star-four-fill.svg?raw';
import a_snaremine from '@phosphor-icons/core/fill/warning-diamond-fill.svg?raw';
import a_autogun from '@phosphor-icons/core/fill/security-camera-fill.svg?raw';
import a_gridlock from '@phosphor-icons/core/fill/lock-fill.svg?raw';

export type GunClass = 'melee' | 'side' | 'smg' | 'shot' | 'rifle' | 'snip' | 'heavy';
export type Slot = 'primary' | 'secondary' | 'melee';

export interface Weapon {
    id: string;
    name: string;
    cls: GunClass;
    slot: Slot | 'none';
    cost: number;
    melee?: boolean;
    dmg: [number, number, number];
    rate: number;
    range?: number;
    mag: number;
    res: number;
    reload: number;
    fall?: [number, number];
    spread: number;
    run: number;
    kick?: number;
    bloom?: number;
    cap?: number;
    auto?: boolean;
    pellets?: number;
    zoom?: number;
    scope?: boolean;
    scoped?: number;
    slow?: number;
    spin?: number;
    silent?: boolean;
    hidden?: boolean;
    color: string;
}

type W = Omit<Weapon, 'id' | 'mag' | 'res' | 'reload' | 'spread' | 'run'> & Partial<Pick<Weapon, 'mag' | 'res' | 'reload' | 'spread' | 'run'>>;
const RAW: Record<string, W> = {
    knife: { name: 'Knife', cls: 'melee', slot: 'melee', cost: 0, melee: true, dmg: [50, 50, 50], rate: 2.2, range: 7.5, color: '#9fe8ff' },
    pip: { name: 'Pip', cls: 'side', slot: 'secondary', cost: 0, rate: 6.5, mag: 12, res: 36, reload: 1.75, dmg: [78, 26, 22], fall: [90, 0.85], spread: 0.005, run: 0.045, kick: 0.9, bloom: 0.007, cap: 8, color: '#b7c3d0' },
    stub: { name: 'Stub', cls: 'side', slot: 'secondary', cost: 150, rate: 3.3, mag: 2, res: 6, reload: 1.75, pellets: 12, dmg: [22, 11, 9], fall: [27, 0.45], spread: 0.075, run: 0.02, kick: 1.6, color: '#ffb347' },
    buzz: { name: 'Buzz', cls: 'side', slot: 'secondary', cost: 450, auto: true, rate: 10, mag: 13, res: 39, reload: 1.5, dmg: [78, 26, 22], fall: [60, 0.8], spread: 0.007, run: 0.03, kick: 0.7, bloom: 0.006, cap: 13, color: '#ff6fb5' },
    hush: { name: 'Hush', cls: 'side', slot: 'secondary', cost: 500, rate: 6.75, mag: 15, res: 45, reload: 1.5, dmg: [105, 30, 26], fall: [90, 0.85], spread: 0.003, run: 0.035, kick: 0.7, bloom: 0.006, cap: 8, silent: true, color: '#7ce0c3' },
    magnum: { name: 'Magnum', cls: 'side', slot: 'secondary', cost: 800, rate: 4, mag: 6, res: 24, reload: 2.25, dmg: [159, 55, 47], fall: [90, 0.85], spread: 0.0025, run: 0.04, kick: 2.4, bloom: 0.012, cap: 4, color: '#ffd23f' },
    wasp: { name: 'Wasp', cls: 'smg', slot: 'primary', cost: 950, auto: true, rate: 16, mag: 20, res: 60, reload: 2.25, dmg: [67, 27, 23], fall: [45, 0.85], spread: 0.008, run: 0.012, kick: 0.55, bloom: 0.005, cap: 20, color: '#ffe14d' },
    viper: { name: 'Viper', cls: 'smg', slot: 'primary', cost: 1600, auto: true, rate: 13.3, mag: 30, res: 90, reload: 2.25, dmg: [78, 26, 22], fall: [60, 0.85], spread: 0.005, run: 0.01, kick: 0.5, bloom: 0.0035, cap: 22, silent: true, color: '#62ff7a' },
    mule: { name: 'Mule', cls: 'shot', slot: 'primary', cost: 850, rate: 1.1, mag: 5, res: 10, reload: 2.5, pellets: 15, dmg: [40, 20, 17], fall: [24, 0.4], spread: 0.065, run: 0.015, kick: 2.2, color: '#ff8a3d' },
    hound: { name: 'Hound', cls: 'shot', slot: 'primary', cost: 1850, auto: true, rate: 3.5, mag: 7, res: 21, reload: 2.2, pellets: 12, dmg: [34, 17, 14], fall: [30, 0.45], spread: 0.06, run: 0.015, kick: 1.4, color: '#ff5a3c' },
    verdict: { name: 'Verdict', cls: 'rifle', slot: 'primary', cost: 2050, auto: true, rate: 9.5, mag: 24, res: 72, reload: 2.5, dmg: [115, 35, 30], fall: [150, 0.9], spread: 0.003, run: 0.05, kick: 0.9, bloom: 0.004, cap: 18, zoom: 1.25, color: '#5fb8ff' },
    sentry: { name: 'Sentry', cls: 'rifle', slot: 'primary', cost: 2250, rate: 5.25, mag: 12, res: 36, reload: 2.5, dmg: [195, 65, 49], spread: 0.0012, run: 0.06, kick: 1.1, bloom: 0.006, cap: 5, zoom: 1.5, color: '#c45cff' },
    halo: { name: 'Halo', cls: 'rifle', slot: 'primary', cost: 2900, auto: true, rate: 11, mag: 30, res: 90, reload: 2.5, dmg: [156, 39, 33], fall: [45, 0.9], spread: 0.002, run: 0.055, kick: 0.85, bloom: 0.0032, cap: 20, zoom: 1.25, silent: true, color: '#9fe8ff' },
    reaper: { name: 'Reaper', cls: 'rifle', slot: 'primary', cost: 2900, auto: true, rate: 9.75, mag: 25, res: 75, reload: 2.5, dmg: [160, 40, 34], spread: 0.0025, run: 0.06, kick: 1.0, bloom: 0.0038, cap: 20, zoom: 1.25, color: '#ff4b2b' },
    pike: { name: 'Pike', cls: 'snip', slot: 'primary', cost: 950, rate: 1.5, mag: 5, res: 10, reload: 2.5, dmg: [202, 101, 85], spread: 0.05, scoped: 0.0006, run: 0.1, kick: 2.2, scope: true, zoom: 2.6, color: '#7fd1ff' },
    longshot: { name: 'Longshot', cls: 'snip', slot: 'primary', cost: 4700, rate: 0.75, mag: 5, res: 10, reload: 3.7, dmg: [255, 150, 127], spread: 0.12, scoped: 0, run: 0.15, kick: 3, scope: true, zoom: 4, slow: 0.85, color: '#c45cff' },
    brute: { name: 'Brute', cls: 'heavy', slot: 'primary', cost: 3200, auto: true, rate: 12, spin: 15.6, mag: 100, res: 200, reload: 5, dmg: [95, 38, 32], fall: [90, 0.85], spread: 0.01, run: 0.06, kick: 0.45, bloom: 0.0018, cap: 40, slow: 0.92, color: '#ffb347' },
    // Grit's turret shoots with this
    autogun: { name: 'Auto-Gun', cls: 'side', slot: 'none', hidden: true, cost: 0, rate: 6.5, dmg: [20, 12, 10], color: '#5fb8ff' },
};

export const WEAPONS: Record<string, Weapon> = Object.fromEntries(Object.entries(RAW).map(([id, w]) => [id, { mag: 0, res: 0, reload: 1, spread: 0, run: 0, ...w, id }]));
/** every weapon in a fixed order: their index is how they travel over the network */
export const WEAPON_IDS: readonly string[] = Object.keys(RAW);
export const weaponIndex = (id: string | null | undefined): number => (id ? WEAPON_IDS.indexOf(id) : -1);
export const weaponAt = (i: number): string | null => WEAPON_IDS[i] ?? null;

export const SLOTS: readonly Slot[] = ['primary', 'secondary', 'melee'];
export const GUN_CLS: Record<Exclude<GunClass, 'melee'>, string> = { side: 'Sidearms', smg: 'SMGs', shot: 'Shotguns', rifle: 'Rifles', snip: 'Snipers', heavy: 'Heavy' };
export const SHIELDS = { light: { name: 'Light Shield', cost: 400, amt: 25 }, heavy: { name: 'Heavy Shield', cost: 1000, amt: 50 } } as const;
export type ShieldId = keyof typeof SHIELDS;

/** the guns bots get for free in deathmatch, and the one random gun everyone gets in Quick Plant */
export const DM_GUNS = ['reaper', 'reaper', 'halo', 'halo', 'viper', 'verdict', 'sentry', 'pike', 'mule', 'wasp'];
export const QUICK_GUNS = ['reaper', 'halo', 'viper', 'verdict', 'sentry', 'hound', 'pike', 'longshot', 'brute', 'wasp'];

// ---------- agents' abilities ----------
// C and Q are bought each round (cost, max charges); E is free every round (and recharges); X needs ult points
export type AbKey = 'C' | 'Q' | 'E' | 'X';
export const AB_KEYS: readonly AbKey[] = ['C', 'Q', 'E', 'X'];

export interface Ability { name: string; icon: string; info: string; cost?: number; max?: number; free?: number; cd?: number; pts?: number }
export interface Agent { name: string; role: string; icon: string; color: string; blurb: string; ab: { C: Ability & { cost: number; max: number }; Q: Ability & { cost: number; max: number }; E: Ability & { free: number; cd: number }; X: Ability & { pts: number } } }

export const AGENTS: Record<AgentId, Agent> = {
    jolt: { name: 'Jolt', role: 'Duelist', icon: AGENT_INFO.jolt.icon, color: '#ffd23f', blurb: 'Fast and slippery. Takes the first fight.', ab: {
        C: { name: 'Hop Coil', icon: a_hopcoil, cost: 200, max: 2, info: 'Spring high into the air.' },
        Q: { name: 'Flare', icon: a_flare, cost: 250, max: 2, info: 'Throw a flash that blinds anyone looking at it.' },
        E: { name: 'Surge', icon: a_surge, free: 1, cd: 20, info: 'Dash quickly where you are moving.' },
        X: { name: 'Overdrive', icon: a_overdrive, pts: 7, info: '12 s: faster moving, shooting and reloading. Kills heal you.' } } },
    nyx: { name: 'Nyx', role: 'Controller', icon: AGENT_INFO.nyx.icon, color: '#9b7bff', blurb: 'Blocks sight lines with smoke and slows.', ab: {
        C: { name: 'Slow Pool', icon: a_slowpool, cost: 150, max: 2, info: 'Throw an orb that leaves a pool slowing everyone in it.' },
        Q: { name: 'Night Vial', icon: a_nightvial, cost: 250, max: 1, info: 'Throw a vial that burns the ground for 6 s.' },
        E: { name: 'Dusk Orb', icon: a_duskorb, free: 2, cd: 30, info: 'Put a smoke where you aim (2 per round).' },
        X: { name: 'Eclipse', icon: a_eclipse, pts: 7, info: 'Every enemy is nearly blind for 8 s.' } } },
    mira: { name: 'Mira', role: 'Sentinel', icon: AGENT_INFO.mira.icon, color: '#3bd97a', blurb: 'Holds a site with walls and alarms. Heals.', ab: {
        C: { name: 'Rampart', icon: a_rampart, cost: 300, max: 1, info: 'Raise a wall you can shoot down.' },
        Q: { name: 'Alarm', icon: a_alarm, cost: 200, max: 2, info: 'A hidden trap that reveals and slows an enemy who walks by.' },
        E: { name: 'Mend', icon: a_mend, free: 1, cd: 40, info: 'Heal yourself 60 HP over 3 s.' },
        X: { name: 'Sanctuary', icon: a_sanctuary, pts: 7, info: 'A dome that heals your team and gives them shields.' } } },
    hawk: { name: 'Hawk', role: 'Initiator', icon: AGENT_INFO.hawk.icon, color: '#ff9f43', blurb: 'Finds enemies before the fight starts.', ab: {
        C: { name: 'Static Dart', icon: a_staticdart, cost: 200, max: 2, info: 'A bouncing dart that zaps the area it lands in.' },
        Q: { name: 'Glint Drone', icon: a_glintdrone, cost: 250, max: 2, info: 'A drone that flies ahead and pops into a flash.' },
        E: { name: 'Scout Dart', icon: a_scoutdart, free: 1, cd: 40, info: 'A dart that sticks and reveals enemies near it twice.' },
        X: { name: 'Sweep', icon: a_sweep, pts: 7, info: 'Reveal every enemy on the map three times.' } } },
    ember: { name: 'Ember', role: 'Duelist', icon: AGENT_INFO.ember.icon, color: '#ff5a3c', blurb: 'Burns enemies out of their corners.', ab: {
        C: { name: 'Heatwave', icon: a_heatwave, cost: 200, max: 1, info: 'A wall of fire that blocks sight and burns.' },
        Q: { name: 'Firebomb', icon: a_firebomb, cost: 250, max: 1, info: 'Throw a bomb that sets the ground on fire.' },
        E: { name: 'Smoke Puff', icon: a_smokepuff, free: 1, cd: 30, info: 'Throw a quick, small smoke.' },
        X: { name: 'Inferno', icon: a_inferno, pts: 7, info: 'Hurl a fireball that sets a huge area on fire.' } } },
    grit: { name: 'Grit', role: 'Sentinel', icon: AGENT_INFO.grit.icon, color: '#5fb8ff', blurb: 'Gadgets that guard a site for you.', ab: {
        C: { name: 'Stun Charge', icon: a_stuncharge, cost: 200, max: 2, info: 'A charge that stuns and slows everyone near it.' },
        Q: { name: 'Snare Mine', icon: a_snaremine, cost: 200, max: 2, info: 'A hidden mine that blows up when an enemy gets close.' },
        E: { name: 'Auto-Gun', icon: a_autogun, free: 1, cd: 45, info: 'A small turret that shoots enemies it sees.' },
        X: { name: 'Gridlock', icon: a_gridlock, pts: 8, info: 'After a short wind-up, everyone inside is locked in place.' } } },
};

/** what killed someone, for the kill feed: a gun's name, an ability's name, the Core or a fall */
export function killLabel(w: string | null | undefined): string {
    if (!w) return '';
    if (Object.hasOwn(WEAPONS, w)) return WEAPONS[w]!.name;
    const [ag, key] = String(w).split(':');
    const A = ag && Object.hasOwn(AGENTS, ag) ? AGENTS[ag as AgentId] : null;
    if (A && key && Object.hasOwn(A.ab, key)) return A.ab[key as AbKey].name;
    return w === 'core' ? 'Core' : w === 'fall' ? 'Fall' : String(w);
}

/** the buy menu's line under a gun */
export const gunLine = (w: Weapon): string => `${w.dmg[0]}/${w.dmg[1]}${w.pellets ? '×' + w.pellets : ''} · ${w.auto ? 'auto' : 'semi'} · ${w.mag} rds`;
